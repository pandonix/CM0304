#!/usr/bin/env python3
"""Record the 2D frames of a real archived match played by the original
4.1.5 engine in Unicorn, for the match screen (src/ui/frame-driver.js).

The match is rebuilt and played exactly as replay_pkm does it (MATCH::unpack
of the .pkm, MATCH::start(0, 1), the driver to full time). A code hook on
the driver's per-tick loop head reads, once per tick, what the original's
pitch controller update (0059ceb0) would read for its icons: every person's
position at the previous tick (008c5980: the position history before the
last planned tick, else the current target) with the heading and the
height byte, and the ball's point (MATCH_BALL::point_at 009581a0: the path,
or the holder's feet). Nothing is written to the machine, so the run is the
same as an unhooked one (checked: score and RNG index against
copy/replay/<save>/replay-4.1.5.json when that has the match).

A whole match takes several minutes in Unicorn, so the frames go to a file
the screen loads (a <script> that sets window.CM_MATCH_FRAMES):

  copy/venv-oracle/bin/python -I tools/match-oracle/record_frames.py \\
      copy/replay/222/members/match_1051.pkm [--out copy/match-frames/222-1051.js]

The file is derived from the original program and the save: it stays under
copy/ (gitignored).

Per-tick record (ints, FRAME_FIELDS): tick, clock, state bits, score home,
score away, upSide (side whose team is MATCH +0x5ebc), holder (slot 0..21
or -1), ball x, y, height, then for the 22 pitch slots and the referee and
two linesmen: x, y, heading, height byte, name label flag (players only).
Slot owners and the people beside the pitch (unused substitutes, physios,
doctors) are recorded when they change.
"""
import argparse
import json
import os
import re
import struct
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(ROOT, 'tools'))

import replay_pkm                                # noqa: E402
from machine import OracleError                  # noqa: E402
from unicorn import UC_HOOK_CODE                 # noqa: E402

LOOP_OFFSET = 0x42           # the driver's per-tick loop head (4.1.5 008e3142)
HIST = 0x1c                  # position-history entry size
BALL_PATH, BALL_ENTRY = 0x58, 16
FEET = 0x00dbf120            # ball-at-feet offsets, 5 (x, y, -) per degree (4.1.5)
FRAME_FIELDS = ['tick', 'clock', 'state', 'scoreHome', 'scoreAway', 'upSide', 'holder',
                'ballX', 'ballY', 'ballZ']
PERSON_FIELDS = ['x', 'y', 'heading', 'height', 'label']


def tdiv(a, b):
    q = abs(a) // abs(b)
    return q if (a >= 0) == (b > 0) else -q


class Reader:
    def __init__(self, mc):
        self.mc = mc

    def position(self, p, tick):
        """008c5980 without its side outputs: x, y, heading, height byte."""
        mc = self.mc
        last = mc.i32(p + 0x34)
        hist = mc.u32(p + 0x14)
        if tick < last and hist:
            e = hist + max(0, tick - mc.i32(p + 0x24)) * HIST
            return mc.i32(e), mc.i32(e + 4), mc.u16(e + 0x10), mc.u8(e + 8)
        return mc.i32(p + 0x38), mc.i32(p + 0x3c), mc.u16(p + 0x42), mc.u8(p + 0x40)

    def label(self, p, tick):
        """Name label flag of a person's icon (0059ceb0): shown while the
        person's byte +0xb20 is set. The controller clears that byte (its
        only write into the match) once +0x34 is before the tick and the
        status +0x8a6 is not 1, 4 or 7; read here without writing."""
        mc = self.mc
        if not mc.u8(p + 0xb20):
            return 0
        if mc.i32(p + 0x34) < tick and mc.u8(p + 0x8a6) not in (1, 4, 7):
            return 0
        return 1

    def ball(self, m, tick):
        """MATCH_BALL::point_at(tick) as the pitch controller calls it. With a
        holder: his position, the ball at his feet unless his +0x8ad is set
        (ball_at_feet's in-bounds offset; the pull back onto the pitch for a
        holder outside the lines is left out)."""
        mc = self.mc
        b = mc.u32(m + 0x68)
        h = mc.u32(m + 0x423f8)
        if h:
            act = mc.i32(h + 0x8f4)
            if act in (0x1c2, 0x1c3):
                return mc.i32(m + 0x6e0), mc.i32(m + 0x6e4), 0
            x, y, hd, _ = self.position(h, tick)
            if mc.u8(h + 0x8ad):
                return x, y, 0
            k = 5 - tdiv(mc.i32(h + 0x9bc), 50)
            k = 0 if k < 0 else 4 if k > 4 else k
            scale = max(0, 20 - mc.i32(m + 0x6d8))
            hs = hd - 0x10000 if hd >= 0x8000 else hd
            o = FEET + (k + hs * 5) * 12
            return x + tdiv(mc.i32(o) * scale, 20), y + tdiv(mc.i32(o + 4) * scale, 20), 0
        first, last = mc.i32(b + 4), mc.i32(b + 8)
        lo = first if tick <= first else tick
        at = last
        if lo < last:
            at = first if tick <= first else tick
        e = b + BALL_PATH + (at - first) * BALL_ENTRY
        return mc.i32(e), mc.i32(e + 4), mc.i32(e + 8)


def club_names(save_dir, uids):
    """{club uid: {name, short}} from the save's game_db.dat for the uids
    asked (MATCH_TEAM +0x440 is the club's uid): club records found by their
    name header, as tools/cm0304_db.py scans the shipped database. A uid can
    match a stray header too; the candidate with the shortest name wins."""
    import cm0304_db as D
    p = os.path.join(save_dir, 'members', 'game_db.dat')
    if not os.path.exists(p):
        return {}
    d = open(p, 'rb').read()
    found = {}
    for mt in re.finditer(rb'(?=\x00..[\x01-\x60]\x00\x00\x00)', d, re.S):
        r = D.Reader(d, mt.start() + 3)
        try:
            name, short = r.string(), r.string()
            if not name or not short:
                continue
            r.array(6, 1)
            r.array(4, 1)
            r.array(8, 1)
            _ident, uid = r.i32(), r.i32()
        except (ValueError, UnicodeDecodeError, struct.error, IndexError):
            continue
        if uid in uids:
            found.setdefault(uid, []).append({'name': name, 'short': short})
    return {u: min(c, key=lambda v: len(v['name'])) for u, c in found.items()}


def archive_people(pkm):
    """Names of the archive's people (tools/cm0304_pkm.py), by uid, and the
    referee's name. The replay's database stand-ins carry no names."""
    import cm0304_pkm as P
    a = P.read_pkm(open(pkm, 'rb').read())
    names = {}
    for squad in a['squads']:
        for p in squad:
            ref = p['person']['ref']
            if 'uid' in ref:
                first, sur, common = (ref['names'] + ['', '', ''])[:3]
                names[ref['uid']] = {'name': p['person']['full'] or f'{first} {sur}'.strip(),
                                     'surname': p['person']['short'] or sur}
    ref = a['officials'][2]
    return names, ref['full'] or None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('pkm')
    ap.add_argument('--out')
    ap.add_argument('--ticks', type=int, default=-1, help='stop the driver at this tick (default: full time)')
    a = ap.parse_args()
    pkm = os.path.abspath(a.pkm)
    save_dir = os.path.dirname(pkm)
    save = os.path.basename(os.path.dirname(save_dir)) if os.path.basename(save_dir) == 'members' else os.path.basename(save_dir)
    aid = int(os.path.basename(pkm)[6:-4])
    out = a.out or os.path.join(ROOT, 'copy', 'match-frames', f'{save}-{aid}.js')
    t0 = time.time()

    rp = replay_pkm.Replay(save_dir, exe='4.1.5')
    m = rp.build(pkm)
    mc = rp.mc
    R = Reader(mc)
    home, away = mc.u32(m + 0x88), mc.u32(m + 0x8c)
    teams_ptr = [home, away]
    st = mc.u32(m + 0x7c)
    stats = mc.u32(m + 0x90)
    names, referee = archive_people(pkm)
    clubs = club_names(os.path.dirname(save_dir) if os.path.basename(save_dir) == 'members' else save_dir,
                       {mc.i32(t + 0x440) for t in teams_ptr})

    persons = []                       # squad members, side * 23 + squad index
    index_of = {}
    teams = []
    for side, t in enumerate(teams_ptr):
        size = mc.i8(t + 0x564)
        squad = []
        for k in range(23):
            p = mc.u32(t + 0x44c + 4 * k)
            if not p or k >= max(size, 0) and size > 0:
                continue
            uid = mc.i32(p + 0xc)
            nm = names.get(uid, {})
            idx = len(persons)
            index_of[p] = idx
            persons.append(p)
            squad.append({'index': idx, 'squad': k, 'uid': uid, 'name': nm.get('name', ''),
                          'surname': nm.get('surname', ''), 'shirt': mc.i32(p + 0x82c),
                          'slot': mc.i8(p + 0x830), 'keeper': bool(mc.u16(p + 0x882) & 1)})
        cid = mc.i32(t + 0x440)
        club = clubs.get(cid, {})
        teams.append({
            'id': cid, 'name': club.get('name', ''), 'short': club.get('short', ''),
            # Dot colours as the team holds them after create_squad and the
            # kit choice (008d4a40, engine RNG): fill, number, trim.
            'kit': {'fill': mc.u32(t + 0x4b4), 'text': mc.u32(t + 0x4b8), 'outline': mc.u32(t + 0x4bc)},
            'gk': {'fill': mc.u32(t + 0x4c0), 'text': mc.u32(t + 0x4c4), 'outline': mc.u32(t + 0x4c8)},
            'squad': squad,
        })
    officials = [mc.u32(m + 0x78), mc.u32(m + 0x70), mc.u32(m + 0x74)]
    doctors = [mc.u32(m + 0x80), mc.u32(m + 0x84)]
    physios = [mc.u32(t + 0x448) for t in teams_ptr]

    frames, lineup, sideline = [], [], []
    owners = [None] * 22
    last_tick = [None]
    side_key = [None]

    def slot_ptrs():
        """The 22 icon slots: for each team the players on the pitch by their
        tactic role +0x831 (0 = keeper). MATCH_TEAM +0x4cc lists the whole
        squad (+0x528 entries); status +0x8a6 is 1 on the pitch, 8 on the
        bench and 3 once substituted, and the role is -1 off the pitch."""
        out = []
        for t in teams_ptr:
            row = [0] * 11
            for k in range(min(mc.u8(t + 0x528), 23)):
                p = mc.u32(t + 0x4cc + 4 * k)
                if not p or mc.u8(p + 0x8a6) in (3, 8):
                    continue
                role = mc.i8(p + 0x831)
                if 0 <= role < 11:
                    row[role] = p
            out.extend(row)
        return out

    def loop_head(uc, addr, size, _):
        tick = mc.i32(m + 0xb0)
        if tick == last_tick[0]:
            return
        last_tick[0] = tick
        at = max(0, tick - 1)
        ptrs = slot_ptrs()
        for i, p in enumerate(ptrs):
            o = index_of.get(p, -1) if p else -1
            if o != owners[i]:
                owners[i] = o
                lineup.append([tick, i, o])
        h = mc.u32(m + 0x423f8)
        holder = ptrs.index(h) if h and h in ptrs else -1
        bx, by, bz = R.ball(m, at)
        up = 1 if mc.u32(m + 0x5ebc) == away else 0
        row = [tick, mc.i32(m + 0xac), mc.u32(m + 0x6c8), mc.i8(stats + 0x6c), mc.i8(stats + 0x72), up, holder, bx, by, bz]
        for i, p in enumerate(ptrs + officials):
            row.extend(R.position(p, at) if p else (0, 0, 0, 0xfe))
            row.append(R.label(p, tick) if p and i < 22 else 0)
        frames.append(row)
        if tick % 8 == 0:
            people = []
            for side, t in enumerate(teams_ptr):
                for q in teams[side]['squad']:
                    if mc.u8(persons[q['index']] + 0x8a6) != 8:
                        continue
                    people.append(['sub', side, q['index']] + list(R.position(persons[q['index']], at)))
                people.append(['physio', side, -1] + list(R.position(physios[side], at)))
            for d in doctors:
                people.append(['doctor', -1, -1] + list(R.position(d, at)))
            key = json.dumps(people)
            if key != side_key[0]:
                side_key[0] = key
                sideline.append([tick, people])

    driver = rp.A(replay_pkm.MATCH_DRIVER)
    mc.uc.hook_add(UC_HOOK_CODE, loop_head, begin=driver + LOOP_OFFSET, end=driver + LOOP_OFFSET)
    status = 'ok'
    try:
        mc.call(driver, [5, -1, -1, -1, a.ticks], ecx=m, limit=100_000_000_000)
    except OracleError as e:
        status = f'driver stopped: {e}'
    res = rp.result(m)
    res['status'] = status
    check = None
    ref_path = os.path.join(os.path.dirname(save_dir) if os.path.basename(save_dir) == 'members' else save_dir, 'replay-4.1.5.json')
    if os.path.exists(ref_path):
        for r in json.load(open(ref_path)):
            if r.get('id') == aid:
                check = {k: [r.get(k), res.get(k)] for k in ('score', 'tick', 'clock', 'random_index')}
    doc = {
        'source': f'{save} match_{aid}.pkm, original 4.1.5 engine in Unicorn (tools/match-oracle/record_frames.py)',
        'save': save, 'archive': aid, 'result': res, 'check': check,
        'pitch': {'length': mc.i32(st + 8), 'width': mc.i32(st + 0xc)},
        # Turf inputs (00595180 / 009d5120): weather flags (MATCH_STADIUM
        # +0x1e), the stadium flag bit 0 (+0x1c), capacity (+0x30), the
        # match-day temperature (MATCH +0x5a) and the packed date at MATCH +0xc.
        'turf': {'condition': mc.u16(st + 0x1e), 'covered': bool(mc.u8(st + 0x1c) & 1), 'capacity': mc.i32(st + 0x30),
                 'temperature': mc.i8(m + 0x5a)},
        'siDate': {'day': mc.i16(m + 0xc + 4), 'year': mc.i16(m + 0xc + 6), 'flag': mc.i8(m + 0xc + 8)},
        'crowd': mc.i32(st + 0x24),
        'referee': referee,
        'officialsKit': {'fill': mc.u32(m + 0x6c4), 'outline': mc.u32(m + 0x6c0), 'text': mc.u32(m + 0x6c0)},
        'teams': teams,
        'frameFields': FRAME_FIELDS, 'personFields': PERSON_FIELDS,
        'personsPerFrame': ['slot 0..21', 'referee', 'linesman 1', 'linesman 2'],
        'lineup': lineup, 'sideline': sideline, 'frames': frames,
        'seconds': round(time.time() - t0, 1),
    }
    os.makedirs(os.path.dirname(out), exist_ok=True)
    tmp = out + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        f.write('// Generated by tools/match-oracle/record_frames.py from an original save and the\n'
                '// original program: do not commit or publish.\n')
        f.write('window.CM_MATCH_FRAMES = ')
        json.dump(doc, f, ensure_ascii=False, separators=(',', ':'))
        f.write(';\n')
    os.replace(tmp, out)
    print(f'{out}: {len(frames)} frames, {res["score"]}, {status}, check {check}, {doc["seconds"]} s')


if __name__ == '__main__':
    main()
