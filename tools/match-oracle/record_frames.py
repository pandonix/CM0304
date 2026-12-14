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

Commentary and statistics (V7):
  * the engine's own commentary list (MATCH_EVENT_HANDLER at MATCH +0x5eec,
    24-byte records, count at +0x3a980) is mirrored as it grows: code,
    variant, tick, time, the two (slot, side) pairs, value and byte, with the
    people the slots name at that moment. The replay normally plays with a
    one-variant stand-in event table; here the table is filled from the
    shipped events.cfg the way the loader (008ef950) builds it for the
    game's language, so the engine draws the same variants the game would
    (the draws use the handler's own RANDOM at MATCH +0x413d4, never the
    match RANDOM; the check below confirms the match is unchanged);
  * MATCH_STATS (MATCH +0x90): the two team records (+0x5a0, 0x688 apart:
    counts +0x08..+0x19, the four pass/cross/tackle/header pairs +0x1a..
    +0x29) and their 23 player records (+0xc8, 0x40 apart) whenever they
    change; the incident list (+0xec, 24 bytes, count +0x59c) when it
    changes; the action-zone tables (MATCH_STATS +0x78.. and team +0x2c..)
    every 32 ticks;
  * people who have left the pitch (substituted, sent off) while their
    positions differ from the last ones written;
  * after full time the post-match step and MATCH_STATS::pack, compared
    byte for byte with the save's own record of the match.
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
EVENTS_CFG = os.path.join(ROOT, 'copy', 'CM0304-MC', 'data', 'match events', 'events.cfg')
HANDLER, EV_COUNT, EV_SIZE = 0x5eec, 0x3a980, 0x18
TEAM_STATS, TEAM_STATS_SIZE, PLAYER_STATS, PLAYER_STATS_SIZE = 0x5a0, 0x688, 0xc8, 0x40
EVENT_FIELDS = ['id', 'variant', 'tick', 'time', 'slot1', 'side1', 'slot2', 'side2', 'value', 'byte', 'person1', 'person2']


def read_event_table(path, lang='CHINESE_SIMPLIFIED'):
    """{event id: (bytes +0..+3, [(weight, duration)])} as MATCH_EVENT_HANDLER::
    load_config (008ef950) builds the table for one language: the '=' line
    gives the id and the bytes +0..+3; every '>' line raises the event's
    running maximum weight whatever its language, but only the variants of
    the game's language are kept. At the end each kept weight w becomes
    trunc(10 * max / w) and the total is their sum (the draw in addEvent
    picks a variant by these)."""
    text = open(path, 'rb').read().decode('utf-16-le').replace('\r', '')
    out = {}
    ev = None
    pending = None
    for line in text.split('\n'):
        if line.startswith('# EVENT_'):
            ev = {'name': line[2:].strip(), 'id': None, 'bytes': [0, 0, 0, 0], 'max': 0, 'variants': []}
            continue
        if ev is None:
            continue
        if line.startswith('='):
            nums = [int(x) for x in re.findall(r'-?\d+', line.split('SOUND_')[0])]
            ev['id'] = nums[0]
            ev['bytes'] = (nums[1:5] + [0, 0, 0, 0])[:4]
            out[ev['id']] = ev
        elif line.startswith('>'):
            nums = [int(x) for x in re.findall(r'-?\d+', line)]
            ev['max'] = max(ev['max'], nums[0])
            pending = (nums[0], nums[1] if len(nums) > 1 else 0)
        elif line.startswith('INGAME ' + lang + ':') and pending is not None:
            ev['variants'].append(pending)
            pending = None
    table = {}
    for i, ev in out.items():
        top = ev['max'] * 10
        ws = [(top // w if w > 0 else 0, d) for w, d in ev['variants']]
        table[i] = {'name': ev['name'], 'bytes': ev['bytes'], 'variants': ws, 'total': sum(w for w, _ in ws)}
    return table


def install_event_table(rp, table):
    """Put the real table records into the replay's event list stand-in
    (replay_pkm.install_events): get(id) returns them before any stand-in.
    A record: bytes +0..+3, the variant list object itself at +8 (get(k) at
    vtable +0x24 returns the variant, its first short the weight, the
    second the duration; the list's count is the short at +0x10), the
    total at +0x14, and the two sound-name strings at +0x18 / +0x24 left
    empty (their text pointers +0x1c / +0x28 at an empty buffer)."""
    mc, db = rp.mc, rp.db
    empty = mc.alloc(0x40)
    vt = db._vtable('event variants', 0x20)
    lists = {}

    def get(mc, this, k):
        return lists[this][k] if 0 <= k < len(lists[this]) else 0
    db.handle(vt, 9, 4, get)
    stored = db.stored.setdefault('events', {})
    for i, ev in table.items():
        rec = mc.alloc(0x40)
        for k, b in enumerate(ev['bytes']):
            mc.w8(rec + k, b & 0xff)
        lst = rec + 8                    # the list object sits inside the record
        mc.w32(lst, vt)
        objs = []
        for w, d in ev['variants']:
            o = mc.alloc(8)
            mc.w16(o, w & 0xffff)
            mc.w16(o + 2, d & 0xffff)
            objs.append(o)
        lists[lst] = objs
        mc.w16(rec + 0x10, len(ev['variants']))
        mc.w32(rec + 0x14, ev['total'])
        for f in (0x1c, 0x20, 0x28):
            mc.w32(rec + f, empty)
        stored[i] = rec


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


# Team names (P3-UI3): the same rules as tools/match-oracle/js_worlds.js
# teamNames, so recordings made here and the page's worlds name the teams
# alike (src/test/ui-names.test.js holds the two to each other). See there
# for the record layouts; in short: club (type byte 0) and nation (1)
# records by their name header, clean names only, the shortest winning;
# both teams clubs, else both nations, else each its own; a uid with
# neither is a club's or nation's other team (TEAM_BASE: kind, nation flag,
# a byte, the parent's row id, its own row id, then the uid), named as the
# game's 0074de80 does from a per-kind phrase translated through the
# language file, with the parent's names put in.
CLEAN_BAD = re.compile('[\u0000-\u001f\ufffd\ue000-\uf8ff]')
LTF = os.path.join(ROOT, 'copy', 'CM0304-MC', 'data', 'languages', 'Chinese (Simplified).ltf')
# kind -> (long-form suffix, short-form suffix) (0074de80), clubs and nations:
# the game's own phrase keys, kept under copy/ with the other original-derived
# data (shared with tools/match-oracle/js_worlds.js).
TEAM_KINDS_FILE = os.path.join(ROOT, 'copy', 'engine-worlds', 'team-kinds.json')
_team_kinds = None


def team_kinds():
    global _team_kinds
    if _team_kinds is None:
        with open(TEAM_KINDS_FILE, encoding='utf-8') as f:
            _team_kinds = {k: {int(n): tuple(v) for n, v in d.items()} for k, d in json.load(f).items()}
    return _team_kinds
LONG_USES_SHORT = {15, 16, 17}
_ltf = None


def clean_text(t):
    return bool(t) and not CLEAN_BAD.search(t)


def ltf_text():
    global _ltf
    if _ltf is None:
        _ltf = {}
        if os.path.exists(LTF):
            key = None
            text = open(LTF, 'rb').read().decode('utf-16-le')
            if text.startswith('\ufeff'):
                text = text[1:]
            for raw in re.split(r'\r?\n', text):
                if raw.startswith('KEY: '):
                    key = raw[5:]
                    continue
                m = re.match(r'^STR-\d+: ?(.*)$', raw)
                if m and key is not None:
                    if m.group(1) != '':
                        _ltf[key] = m.group(1)
                    key = None
    return _ltf


def team_phrase(kind_name, kind, form, parent):
    sfx = team_kinds()[kind_name][kind][0 if form == 'long' else 1]
    whose = 'long' if form == 'long' and not (kind_name == 'club' and kind in LONG_USES_SHORT) else 'short'
    key = f'<%{kind_name}#1-{whose}> {sfx}'
    text = ltf_text().get(key, key)
    text = re.sub(r'<COMMENT[^>]*>|<e\.g\.[^>]*>', '', text)
    text = text.replace(f'<%{kind_name}#1-long>', parent['name']).replace(f'<%{kind_name}#1-short>', parent['short'])
    return text.strip()


def club_names(save_dir, uids):
    """{uid: {name, short}} for the team uids asked (MATCH_TEAM +0x440) from
    the save's game_db.dat; the rules above."""
    p = os.path.join(save_dir, 'members', 'game_db.dat')
    if not os.path.exists(p):
        return {}
    d = open(p, 'rb').read()
    uids = list(uids)
    team_rec = {}
    for u in uids:
        pat = struct.pack('<i', u)
        hits = {}
        q = d.find(pat)
        while q >= 0:
            if q >= 11:
                kind, nation, b25 = d[q - 11], d[q - 10], d[q - 9]
                parent, row = struct.unpack_from('<ii', d, q - 8)
                if nation <= 1 and b25 <= 1 and 0 <= parent < 200000 and 0 <= row < 200000 \
                        and kind in team_kinds()['nation' if nation else 'club']:
                    hits[(kind, nation, parent)] = {'kind': kind, 'nation': nation, 'parent': parent}
            q = d.find(pat, q + 1)
        if len(hits) == 1:
            team_rec[u] = next(iter(hits.values()))
    parents = {0: set(), 1: set()}
    for r in team_rec.values():
        parents[r['nation']].add(r['parent'])
    want = set(uids)
    cand = {0: {}, 1: {}}
    by_ident = {0: {}, 1: {}}

    def string(pos):
        if pos + 4 > len(d):
            return None
        n = struct.unpack_from('<i', d, pos)[0]
        if n < 0 or n > 100000 or pos + 4 + 2 * n + 2 > len(d):
            return None
        text = d[pos + 4:pos + 4 + 2 * n].decode('utf-16-le', errors='replace')
        if n and struct.unpack_from('<H', d, pos + 4 + 2 * n)[0] != 0:
            return None
        return text, pos + 4 + 2 * n + (2 if n else 0)

    # the header test of js_worlds.js (type byte 0 or 1, a name length of
    # 1..0x60 in the low byte), found with a regex rather than byte by byte
    for mt in re.finditer(rb'(?=[\x00\x01]..[\x01-\x60]\x00\x00\x00)', d, re.S):
        pos = mt.start()
        a = string(pos + 3)
        if not a or not a[0]:
            continue
        b = string(a[1])
        if not b or not b[0]:
            continue
        q = b[1]
        for w in (6, 4, 8):
            if q >= len(d):
                q = -1
                break
            q += 1 + d[q] * w
        if q < 0 or q + 8 > len(d):
            continue
        ident, uid = struct.unpack_from('<ii', d, q)
        if ident < 0 or ident >= 200000:
            continue
        kind = d[pos]
        for_uid, for_parent = uid in want, ident in parents[kind]
        if not for_uid and not for_parent:
            continue
        if not clean_text(a[0]) or not clean_text(b[0]) or len(a[0]) < 2:
            continue
        c = {'name': a[0], 'short': b[0]}
        if for_uid:
            prev = cand[kind].get(uid)
            if prev is None or len(c['name']) < len(prev['name']):
                cand[kind][uid] = c
        if for_parent:
            prev = by_ident[kind].get(ident)
            if prev is None or len(c['name']) < len(prev['name']):
                by_ident[kind][ident] = c
    kind = 0 if all(u in cand[0] for u in uids) else 1 if all(u in cand[1] for u in uids) else None
    out = {}
    for u in uids:
        k = kind if kind is not None else 0 if u in cand[0] else 1 if u in cand[1] else None
        if k is not None:
            out[u] = dict(cand[k][u])
            continue
        r = team_rec.get(u)
        parent = r and by_ident[r['nation']].get(r['parent'])
        if not parent:
            continue
        kn = 'nation' if r['nation'] else 'club'
        out[u] = {'name': team_phrase(kn, r['kind'], 'long', parent), 'short': team_phrase(kn, r['kind'], 'short', parent)}
    return out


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


def save_root(save_dir):
    return os.path.dirname(save_dir) if os.path.basename(save_dir) == 'members' else save_dir


def compare_with_save(rp, m, aid, root, team_rows, player_rows, incident_rows, stats_slots):
    """The save's own record of the match (match_stats_dt) against what was
    recorded: the post-match step, then MATCH_STATS::pack byte for byte
    (replay_pkm.compare_stats), and the recorded final counts against the
    record decoded by tools/cm0304_matchstats.py (read only here)."""
    import importlib.util
    members = os.path.join(root, 'members')
    saved = replay_pkm.stats_records(members).get(aid)
    if saved is None:
        return {'summary': 'no saved record'}
    rp.after_match(m, aid)
    runs = replay_pkm.compare_stats(rp.stats_record(m), saved)
    spec = importlib.util.spec_from_file_location('cm0304_matchstats', os.path.join(ROOT, 'tools', 'cm0304_matchstats.py'))
    MS = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(MS)
    rec = MS.read_record(saved, 0)
    diffs = []
    team_names = ['x08', 'goals', 'x0a', 'goals_conceded', 'penalties', 'penalties_scored', 'x0e', 'x0f', 'x10',
                  'shots', 'shots_on_target', 'corners', 'free_kicks', 'throw_ins', 'fouls', 'offsides',
                  'yellow_cards', 'red_cards']
    for side in range(2):
        last = [r for r in team_rows if r[1] == side][-1][2]
        for k, name in enumerate(team_names):
            if name in rec['teams'][side] and rec['teams'][side][name] != last[k]:
                diffs.append(f'team {side} {name}: recorded {last[k]}, save {rec["teams"][side][name]}')
        words = {'pass_attempts': 18 + 2, 'passes_completed': 18 + 3, 'tackles_attempted': 18 + 4,
                 'tackles_won': 18 + 5, 'headers_attempted': 18 + 6, 'headers_won': 18 + 7}
        for name, k in words.items():
            if rec['teams'][side][name] != last[k]:
                diffs.append(f'team {side} {name}: recorded {last[k]}, save {rec["teams"][side][name]}')
        finals = {}
        for r in player_rows:
            if r[1] == side:
                finals[r[2]] = r[3]
        for slot, pr in finals.items():
            sp = rec['teams'][side]['players'][slot]
            for off, (name, _c) in MS.PLAYER_BYTES.items():
                if off == 0x1e:
                    continue        # written by the post-match step, after the last tick
                if sp[name] != pr[off - 0x0c]:
                    diffs.append(f'player {side}/{slot} {name}: recorded {pr[off - 0x0c]}, save {sp[name]}')
            for off, name in MS.PLAYER_TAIL:
                if sp[name] != pr[off - 0x0c]:
                    diffs.append(f'player {side}/{slot} {name}: recorded {pr[off - 0x0c]}, save {sp[name]}')
            if sp['person_id'] != stats_slots[side][slot]:
                diffs.append(f'player {side}/{slot} person: recorded {stats_slots[side][slot]}, save {sp["person_id"]}')
    inc = incident_rows[-1][1] if incident_rows else []
    got = [[i[0], i[1], i[2], i[4]] for i in inc]
    want = [[i['team'], i['slot'], i['type'], i['minute']] for i in rec['incidents']]
    if got != want:
        diffs.append(f'incidents: recorded {got}, save {want}')
    return {'summary': f'pack runs {len(runs)}, field diffs {len(diffs)}', 'packRuns': runs, 'diffs': diffs[:200],
            'saveScore': rec['score']['ft'], 'playerOfMatch': rec['player_of_match']}


def write_meta(a, pkm, save_dir, save, aid):
    """--meta-only: the inputs main() takes from the archive and the save
    rather than from engine memory, computed by the same functions, so a
    recording made from the JS engine (js_frames.js) can carry the same
    names, and its end-of-match check can decode the save's record the same
    way compare_with_save does."""
    import importlib.util
    root = save_root(save_dir)
    names, referee = archive_people(pkm)
    clubs = club_names(root, {int(x) for x in a.clubs.split(',') if x.strip()})
    saved = replay_pkm.stats_records(os.path.join(root, 'members')).get(aid)
    rec = None
    if saved is not None:
        spec = importlib.util.spec_from_file_location('cm0304_matchstats', os.path.join(ROOT, 'tools', 'cm0304_matchstats.py'))
        MS = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(MS)
        rec = MS.read_record(saved, 0)
        player_bytes = [[off, name] for off, (name, _c) in MS.PLAYER_BYTES.items()]
        player_tail = [[off, name] for off, name in MS.PLAYER_TAIL]
    ref = None
    ref_path = os.path.join(root, 'replay-4.1.5.json')
    if os.path.exists(ref_path):
        ref = next((r for r in json.load(open(ref_path)) if r.get('id') == aid), None)
    doc = {'save': save, 'archive': aid, 'names': {str(k): v for k, v in names.items()}, 'referee': referee,
           'clubs': {str(k): v for k, v in clubs.items()},
           'saved': saved.hex() if saved is not None else None,
           'saveRecord': rec, 'playerBytes': player_bytes if rec else None, 'playerTail': player_tail if rec else None,
           'replayReference': ref}
    text = json.dumps(doc, ensure_ascii=False, separators=(',', ':'), default=str)
    if a.out:
        os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
        with open(a.out, 'w', encoding='utf-8') as f:
            f.write(text)
    else:
        sys.stdout.write(text)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('pkm')
    ap.add_argument('--out')
    ap.add_argument('--ticks', type=int, default=-1, help='stop the driver at this tick (default: full time)')
    ap.add_argument('--events', default=EVENTS_CFG, help='events.cfg for the commentary table')
    ap.add_argument('--stand-in-events', action='store_true', help='keep the replay\'s one-variant event table')
    ap.add_argument('--meta-only', action='store_true',
                    help='no engine run: write (JSON, to --out) what a recording takes from outside the engine '
                         '(names, club names, referee, the save\'s record of the match) for the JS frames '
                         '(tools/match-oracle/js_frames.js)')
    ap.add_argument('--clubs', default='', help='--meta-only: club uids (MATCH_TEAM +0x440), comma separated')
    a = ap.parse_args()
    pkm = os.path.abspath(a.pkm)
    save_dir = os.path.dirname(pkm)
    save = os.path.basename(os.path.dirname(save_dir)) if os.path.basename(save_dir) == 'members' else os.path.basename(save_dir)
    aid = int(os.path.basename(pkm)[6:-4])
    if a.meta_only:
        return write_meta(a, pkm, save_dir, save, aid)
    out = a.out or os.path.join(ROOT, 'copy', 'match-frames', f'{save}-{aid}.js')
    t0 = time.time()

    rp = replay_pkm.Replay(save_dir, exe='4.1.5')
    table = None
    if not a.stand_in_events and os.path.exists(a.events):
        table = read_event_table(a.events)
        install_event_table(rp, table)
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
                          'slot': mc.i8(p + 0x830), 'keeper': bool(mc.u16(p + 0x882) & 1),
                          # 008ecb60 names a person in full when +0x784 is set or
                          # (+8 - the event's tick) % 5 == 0, else by surname.
                          'fullName': mc.u8(p + 0x784), 'nameSeed': mc.i32(p + 8)})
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
    events, team_rows, player_rows, incident_rows, zone_rows, gone = [], [], [], [], [], []
    handler = m + HANDLER
    last_team = [None, None]
    last_players = [[None] * 23, [None] * 23]
    last_inc = [None]
    last_gone = [None]
    ev_seen = [0]

    def person_at(side, slot):
        """The person a (slot, side) pair of a commentary record names, as
        008ecb60 resolves it: MATCH_TEAM +0x4cc[slot], a slot below 1 read
        as 0; -1 when the side is not a team."""
        if side not in (0, 1):
            return -1
        p = mc.u32(teams_ptr[side] + 0x4cc + 4 * max(0, slot))
        return index_of.get(p, -1)

    def sync_events():
        n = mc.i16(handler + EV_COUNT)
        start = max(0, min(ev_seen[0], n) - 2)
        del events[n:]
        for k in range(start, n):
            r = handler + EV_SIZE * k
            b = mc.read(r, EV_SIZE)
            code, var = struct.unpack_from('<Hh', b, 0)
            tick, time_, = struct.unpack_from('<ii', b, 4)
            s1, d1, s2, d2 = struct.unpack_from('<bbbb', b, 0xc)
            v, = struct.unpack_from('<i', b, 0x10)
            row = [code - 8000, var, tick, time_, s1, d1, s2, d2, v, b[0x14],
                   person_at(d1, s1), person_at(d2, s2)]
            if k < len(events):
                if events[k][:10] != row[:10]:
                    events[k] = row
            else:
                events.append(row)
        ev_seen[0] = n

    def sync_stats(tick):
        for side in range(2):
            ts = stats + TEAM_STATS + TEAM_STATS_SIZE * side
            raw = mc.read(ts, TEAM_STATS_SIZE)
            counts = list(raw[0x08:0x1a]) + list(struct.unpack_from('<8h', raw, 0x1a))
            if counts != last_team[side]:
                last_team[side] = counts
                team_rows.append([tick, side, counts])
            for slot in range(23):
                o = PLAYER_STATS + PLAYER_STATS_SIZE * slot
                pr = list(raw[o + 0x0c:o + 0x3c])
                if pr != last_players[side][slot]:
                    last_players[side][slot] = pr
                    player_rows.append([tick, side, slot, pr])
        n = mc.u8(stats + 0x59c)
        inc = []
        for k in range(min(n, 50)):
            r = mc.read(stats + 0xec + 0x18 * k, 0x18)
            team, slot, typ = struct.unpack_from('<bbB', r, 4)
            step, = struct.unpack_from('<i', r, 8)
            minute = r[0xc]
            x, y = struct.unpack_from('<ii', r, 0x10)
            inc.append([team, slot, typ, step, minute, x, y])
        if inc != last_inc[0]:
            last_inc[0] = inc
            incident_rows.append([tick, inc])
        if tick % 32 == 0:
            zone_rows.append([tick, [mc.i32(stats + 0x78 + 4 * k) for k in range(20)],
                              [[mc.i32(stats + TEAM_STATS + TEAM_STATS_SIZE * side + 0x2c + 4 * k) for k in range(20)]
                               for side in range(2)]])

    def sync_gone(tick, at, ptrs):
        """Squad members off the pitch who are not waiting on the bench
        (status +0x8a6 is 8 on the bench): substituted or sent off. The
        icon list (00595770) holds every squad member, so they are drawn
        where their position says."""
        on = set(ptrs)
        row = []
        for side in range(2):
            for q in teams[side]['squad']:
                p = persons[q['index']]
                if p in on or mc.u8(p + 0x8a6) == 8:
                    continue
                row.append([q['index'], mc.u8(p + 0x8a6)] + list(R.position(p, at)))
        if row != last_gone[0]:
            last_gone[0] = row
            gone.append([tick, row])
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
        try:
            sync_events()
            sync_stats(tick)
            sync_gone(tick, at, ptrs)
        except Exception:          # a Python error in a hook only shows as a stopped CPU
            import traceback
            traceback.print_exc()
            raise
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
    sync_events()
    sync_stats(mc.i32(m + 0xb0))
    res = rp.result(m)
    # Who each player-stats slot is (+4 the person's uid), for the screen.
    stats_slots = [[mc.i32(stats + TEAM_STATS + TEAM_STATS_SIZE * side + PLAYER_STATS + PLAYER_STATS_SIZE * k + 4)
                    for k in range(23)] for side in range(2)]
    # Each squad member's statistics slot: MATCH_PLAYER +0xc60 points at it.
    for side in range(2):
        base = stats + TEAM_STATS + TEAM_STATS_SIZE * side + PLAYER_STATS
        for q in teams[side]['squad']:
            o = mc.u32(persons[q['index']] + 0xc60) - base
            q['statsSlot'] = o // PLAYER_STATS_SIZE if o >= 0 and o % PLAYER_STATS_SIZE == 0 and o < 23 * PLAYER_STATS_SIZE else -1
    # Commentary colours per side: 008ecb60 gets MATCH_STATS (the caller
    # 0059a880 passes MATCH +0x90) and starts each line in the acting side's
    # pair at +0x61c / +0x624 (home) or +0xca4 / +0xcac (away), i.e. team
    # stats +0x7c (text) and +0x84 (background).
    comm_colours = [{'fg': mc.u32(stats + 0x61c), 'bg': mc.u32(stats + 0x624)},
                    {'fg': mc.u32(stats + 0xca4), 'bg': mc.u32(stats + 0xcac)}]
    player_of_match = mc.i32(stats + 0xd0)
    save_check = None
    if status == 'ok' and a.ticks < 0:
        save_check = compare_with_save(rp, m, aid, save_root(save_dir), team_rows, player_rows, incident_rows, stats_slots)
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
        'pitch': {'length': mc.i32(st + 8), 'width': mc.i32(st + 0xc), 'goalDepth': mc.i32(st + 0x20)},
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
        'eventTable': 'events.cfg (CHINESE_SIMPLIFIED weights)' if table else 'stand-in (one variant each)',
        'eventFields': EVENT_FIELDS, 'events': events, 'commentaryColours': comm_colours,
        'teamStats': team_rows, 'playerStats': player_rows, 'playerStatsBase': 0x0c, 'statsSlots': stats_slots,
        'incidents': incident_rows, 'zones': zone_rows, 'gone': gone, 'playerOfMatch': player_of_match,
        'saveCheck': save_check,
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
    print(f'{out}: {len(frames)} frames, {len(events)} events, {res["score"]}, {status}, check {check}, '
          f'save {save_check and save_check["summary"]}, {doc["seconds"]} s')


if __name__ == '__main__':
    main()
