#!/usr/bin/env python3
"""P3-J1: the original's side of the first whole match run by the JS port
alone (src/io/match-run.js).

One Unicorn replay of an archive (replay_pkm.Replay with the save's
database stand-ins, MATCH::unpack, MATCH::start, then the driver, as
tools/match-oracle/stats_corpus.py replays it, the +0x27 restore mode
included) writes:

  snap.json.gz   the whole state at the first match-loop head (008e3142),
                 after MATCH::start: the heap to its end with the allocation
                 sizes, the globals as changes against the pristine image
                 (copy/fixtures/match/image-4.1.5.bin), the database
                 stand-in area (traps and stand-in objects) and the model of
                 the replay's tactic library lists. From here the JS port
                 plays the match with no Unicorn at all.
  orig.json.gz   the original's fingerprints at every loop head:
                   ticks: [tick, clock, state bits +0x6c8, home goals, away
                          goals, heap end, crc32 of the match objects]
                          (MATCH, ball, officials, teams, MATCH_STATS and
                          every person in a team list, each over its
                          allocation size, in a fixed order: matchObjects)
                   full:  at every --every-th tick, at the first loop head
                          after an event (a goal, a record, a change of the
                          period, restart bits or restart kind) and at the
                          end: the heap end, crc32 of the whole heap with the
                          history padding masked (the stack leftovers the
                          path code stores, see src/io/shadow-run.js), crc32
                          per 64 KB of it, of the globals and of the
                          stand-in area as far as the snapshot holds it
                 the end state's fingerprint after the driver returns, the
                 result, the original's own MATCH_STATS pack at full time,
                 its pack after the post-match step (0061a120's MATCH method
                 008ddb30 and add_match's archive id, replay_pkm.after_match)
                 and the save's match_stats_dt record.
  state-<tick>.json.gz (--dump-at) the whole state at those loop heads, and
  state-end.json.gz (--dump-end), for match-run.js --diff-state.

  pre.json.gz (the pre subcommand, Stage B) the replay machine just before
                 the MATCH is allocated: no match code has run; the port
                 builds the kick-off from the .pkm in it (match-run.js --pkm).

  copy/venv-oracle/bin/python -I tools/match-oracle/whole_js.py run --save 222 --id 1051 \\
      [--restore auto|on|off] [--every 500] [--dump-at T,T] [--dump-end]
  copy/venv-oracle/bin/python -I tools/match-oracle/whole_js.py pre --save 222 --id 1051 [--restore ...]
  node src/io/match-run.js copy/wholejs/222-1051-auto [--pkm]

Output (exe-derived) stays in copy/wholejs/<save>-<id>-<restore>/. Runs one
match at a time and waits while another stream's shadow.py runs.
"""
import argparse
import base64
import gzip
import json
import os
import shutil
import struct
import sys
import time
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from unicorn import UC_HOOK_CODE                       # noqa: E402

import oracle_lib                                      # noqa: E402
from machine import ROOT, HEAP                         # noqa: E402

OUT = os.path.join(ROOT, 'copy', 'wholejs')
LOOP = 0x008e3142
MIN_FREE_GB = 6
CHUNK = 0x10000
# History padding (src/io/shadow-run.js PAD_OFFSETS): bytes of each 28-byte
# record of a person's position history (array at person +0x14) that the
# original fills with stack leftovers.
HIST_SIZE, HIST_REC, PAD = 0x10680, 0x1c, (9, 10, 11, 0x12, 0x13)


def b64gz(data):
    return base64.b64encode(gzip.compress(bytes(data), 6)).decode()


def dump_json(path, doc):
    tmp = path + '.tmp'
    with gzip.open(tmp, 'wt') as f:
        json.dump(doc, f, separators=(',', ':'))
    os.replace(tmp, path)


# -- the match objects (match-world.js matchObjects / persons: same order) ----------
def persons(mc, mt):
    """Every person the match moves: per team its own list (+0x4cc, count
    byte +0x528), squad (+0x534, count +0x568), bench (+0x44c, count byte
    +0x564) and physio (+0x448); the officials and doctors (MATCH +0x70,
    +0x74, +0x78, +0x80, +0x84). In order, without repeats or nulls."""
    out = []
    for o in (0x88, 0x8c):
        t = mc.u32(mt + o)
        if not t:
            continue
        sq = mc.u32(t + 0x568)
        for off, n in ((0x4cc, mc.u8(t + 0x528)), (0x534, min(sq, 64)), (0x44c, mc.u8(t + 0x564))):
            if n >= 0x80:
                continue
            for j in range(n):
                out.append(mc.u32(t + off + 4 * j))
        out.append(mc.u32(t + 0x448))
    for o in (0x70, 0x74, 0x78, 0x80, 0x84):
        out.append(mc.u32(mt + o))
    seen, res = set(), []
    for q in out:
        if q and q not in seen:
            seen.add(q)
            res.append(q)
    return res


def match_objects(mc, mt):
    out = [mt] + [mc.u32(mt + o) for o in (0x68, 0x70, 0x74, 0x78, 0x7c, 0x80, 0x84, 0x88, 0x8c, 0x90)]
    for o in (0x88, 0x8c):
        t = mc.u32(mt + o)
        if t:
            out.append(mc.u32(t + 0x444))
    out += persons(mc, mt)
    seen, res = set(), []
    for q in out:
        if q and q not in seen:
            seen.add(q)
            res.append(q)
    return res


def objects_crc(mc, mt):
    crc = 0
    for a in match_objects(mc, mt):
        n = mc.sizes.get(a, 0)
        crc = zlib.crc32(struct.pack('<II', a, n), crc)
        if n:
            crc = zlib.crc32(mc.read(a, n), crc)
    return crc


def masked_heap(mc, mt):
    buf = bytearray(mc.read(HEAP, mc.brk - HEAP))
    for q in persons(mc, mt):
        h = mc.u32(q + 0x14)
        if not h:
            continue
        o = h - HEAP
        if o < 0 or o + HIST_SIZE > len(buf):
            continue
        for k in PAD:
            n = len(range(o + k, o + HIST_SIZE, HIST_REC))
            buf[o + k:o + HIST_SIZE:HIST_REC] = bytes(n)
    return buf


# -- one replay ----------------------------------------------------------------------
class Recorder:
    def __init__(self, a):
        self.a = a
        self.rows = []
        self.full = {}
        self.prev_sig = None
        self.snap_done = False
        self.dump_at = {int(x) for x in a.dump_at.split(',')} if a.dump_at else set()
        self.out = os.path.join(OUT, f'{a.save}-{a.id}-{a.restore}')
        os.makedirs(self.out, exist_ok=True)
        self.t_fp = 0.0

    def state_doc(self, mc, mt, tick):
        import replay_pkm
        db = self.rp.db
        img = mc.read(oracle_lib.IMAGE_LO, oracle_lib.IMAGE_HI - oracle_lib.IMAGE_LO)
        return {
            'format': 'wholejs-state-1', 'save': self.a.save, 'id': self.a.id, 'restore': self.a.restore,
            'tick': tick, 'match': mt, 'brk': mc.brk, 'heap_base': HEAP,
            'heap_size': __import__('machine').HEAP_SIZE,
            'sizes': sorted([x, n] for x, n in mc.sizes.items()),
            'heap': b64gz(mc.read(HEAP, mc.brk - HEAP)),
            'image_base': oracle_lib.IMAGE_LO, 'image_file': oracle_lib.IMAGE_FILE,
            'image_changes': oracle_lib.diff(self.pristine, img, oracle_lib.IMAGE_LO),
            'standin': [replay_pkm.STANDIN, b64gz(mc.read(replay_pkm.STANDIN, db.brk - replay_pkm.STANDIN))],
            'database_lists': self.database_lists(),
        }

    def database_lists(self):
        """The people table's two lists (database +0x34: main list *+0,
        added list +0xc) are Python stand-ins in the replay; their get()
        answers the records the archive put (replay_pkm.Database.list_obj,
        missing: 0). The model the port asks (004047b0's virtual get, the
        captain lookup of a touchline roles change), keyed by list address."""
        import replay_pkm
        mc, stored = self.mc, getattr(self.rp.db, 'stored', {})
        t = mc.u32(self.rp.A(replay_pkm.DB) + 0x34)
        if not t:
            return None
        return {'lists': {str(a): {str(i): r for i, r in stored.get(n, {}).items()}
                          for a, n in ((mc.u32(t), 'people'), (t + 0xc, 'people.added'))}}

    def tactic_library(self):
        db = self.rp.db
        stored = getattr(db, 'stored', {})
        if 'processes' not in stored or 'tactic library' not in stored:
            return None
        import replay_pkm
        reg = self.mc.u32(self.rp.A(replay_pkm.PROCESSES))
        lists = {str(reg): {str(i): s for i, s in stored['processes'].items()}}
        for s in stored['processes'].values():
            if s:
                lists[str(s + 8)] = {str(i): t for i, t in stored['tactic library'].items()}
        return {'lists': lists}

    def full_fp(self, mc, mt):
        import replay_pkm
        heap = masked_heap(mc, mt)
        chunks = [zlib.crc32(heap[k:k + CHUNK]) for k in range(0, len(heap), CHUNK)]
        return {'brk': mc.brk, 'heap': zlib.crc32(heap), 'chunks': chunks,
                'image': zlib.crc32(mc.read(oracle_lib.IMAGE_LO, oracle_lib.IMAGE_HI - oracle_lib.IMAGE_LO)),
                'standin': zlib.crc32(mc.read(replay_pkm.STANDIN, self.standin_len)),
                'standin_brk': self.rp.db.brk}

    def head(self, uc, addr, size, _):
        mc, mt = self.mc, self.m
        t0 = time.time()
        t = mc.i32(mt + 0xb0)
        if not self.snap_done:
            doc = self.state_doc(mc, mt, t)
            doc['format'] = 'wholejs-snap-1'
            doc['tactic_library'] = self.tactic_library()
            doc['is_away_restored'] = self.rp.is_away_restored
            doc['session'] = bool(self.rp.session)
            self.standin_len = self.rp.db.brk - __import__('replay_pkm').STANDIN
            dump_json(os.path.join(self.out, 'snap.json.gz'), doc)
            self.snap_done = True
            self.snap_seconds = round(time.time() - self.t_start, 1)
        st = mc.u32(mt + 0x90)
        h, a = mc.u32(mt + 0x88), mc.u32(mt + 0x8c)
        flags = mc.u32(mt + 0x6c8)
        home, away = mc.u8(h + 0x4ac), mc.u8(a + 0x4ac)
        sig = (flags & (0x180000fc | 0xf800 | 0x1c0000), mc.u32(mt + 0x5ec0), mc.i32(mt + 0x5ec4), home, away,
               mc.u8(st + 0x59c) if st else 0)
        self.rows.append([t, mc.i32(mt + 0xac), flags, home, away, mc.brk, objects_crc(mc, mt)])
        if self.prev_sig is None or sig != self.prev_sig or (self.a.every and t % self.a.every == 0):
            self.full[str(t)] = self.full_fp(mc, mt)
        self.prev_sig = sig
        if t in self.dump_at:
            dump_json(os.path.join(self.out, f'state-{t}.json.gz'), self.state_doc(mc, mt, t))
        self.t_fp += time.time() - t0

    def run(self):
        import replay_pkm
        import groups_p3sim2 as S2
        a = self.a
        oracle_lib.set_target('4.1.5')
        self.pristine = S2.pristine_image()
        members = os.path.join(ROOT, 'copy', 'replay', a.save, 'members')
        pkm = os.path.join(members, f'match_{a.id}.pkm')
        mode = {'auto': 'auto', 'on': True, 'off': False}[a.restore]
        self.t_start = time.time()
        self.rp = rp = replay_pkm.Replay(members, '4.1.5', restore_is_away=mode)
        self.mc = mc = rp.mc
        self.m = m = rp.build(pkm)
        mc.uc.hook_add(UC_HOOK_CODE, self.head, begin=LOOP, end=LOOP)
        eax = rp.run(m)
        t_play = time.time() - self.t_start
        res = rp.result(m)
        end = {'row': [mc.i32(m + 0xb0), mc.i32(m + 0xac), mc.u32(m + 0x6c8),
                       mc.u8(mc.u32(m + 0x88) + 0x4ac), mc.u8(mc.u32(m + 0x8c) + 0x4ac), mc.brk, objects_crc(mc, m)],
               'full': self.full_fp(mc, m), 'eax': eax}
        if a.dump_end:
            dump_json(os.path.join(self.out, 'state-end.json.gz'), self.state_doc(mc, m, 'end'))
        pack_ft = rp.stats_record(m)
        rp.after_match(m, a.id)
        pack_post = rp.stats_record(m)
        saved = replay_pkm.stats_records(members).get(a.id)
        doc = {'format': 'wholejs-orig-1', 'save': a.save, 'id': a.id, 'restore': a.restore, 'match': m,
               'every': a.every, 'result': res, 'end': end,
               'fields': ['tick', 'clock', 'flags', 'home', 'away', 'brk', 'objects_crc'],
               'ticks': self.rows, 'full': self.full,
               'pack_full_time': pack_ft.hex(), 'pack_after_post_match': pack_post.hex(),
               'saved': saved.hex() if saved else None,
               'seconds': {'total': round(time.time() - self.t_start, 1), 'to_snapshot': self.snap_seconds,
                           'build_and_play': round(t_play, 1), 'fingerprints': round(self.t_fp, 1)}}
        dump_json(os.path.join(self.out, 'orig.json.gz'), doc)
        return doc


def pre(a):
    """Stage B's world: the replay machine as it is just before the MATCH is
    allocated (the database stand-ins, the event table, the tactic library
    the original TACTICS reader parsed from tactics_man.dat, the static
    constructors' globals), with what the JS build needs from the save:
    the +0x27 restore decision (replay_pkm's rule, from the save's files),
    the kits of every club and nation record by uid (comp_values.json) and
    the tactic library map. No match code has run in it."""
    import replay_pkm
    import groups_p3sim2 as S2
    oracle_lib.set_target('4.1.5')
    members = os.path.join(ROOT, 'copy', 'replay', a.save, 'members')
    mode = {'auto': 'auto', 'on': True, 'off': False}[a.restore]
    rp = replay_pkm.Replay(members, '4.1.5', restore_is_away=mode)
    rec = Recorder.__new__(Recorder)
    rec.a, rec.rp, rec.mc = a, rp, rp.mc
    rec.pristine = S2.pristine_image()
    doc = rec.state_doc(rp.mc, 0, 'pre')
    doc['format'] = 'wholejs-pre-1'
    doc['tactic_library'] = rec.tactic_library()
    restore = mode
    if restore == 'auto':
        restore = not replay_pkm.archive_session(members, a.id)      # P9-R1
    doc['restore_is_away'] = bool(restore)
    kits = {}
    for table in (rp.teams or {}).values():
        for r in table.values():
            u = str(r['uid'])
            if u in kits and kits[u] != r['kits']:
                kits[u] = None                   # uid clash between clubs and nations: not served
            else:
                kits.setdefault(u, r['kits'])
    doc['club_kits'] = {u: k for u, k in kits.items() if k is not None}
    doc['pkm'] = os.path.relpath(os.path.join(members, f'match_{a.id}.pkm'), ROOT)
    out = os.path.join(OUT, f'{a.save}-{a.id}-{a.restore}')
    os.makedirs(out, exist_ok=True)
    dump_json(os.path.join(out, 'pre.json.gz'), doc)
    return doc


def wait_shadow():
    import stats_corpus
    return stats_corpus.wait_shadow()


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    sub = ap.add_subparsers(dest='cmd')
    r = sub.add_parser('run')
    r.add_argument('--save', default='222')
    r.add_argument('--id', type=int, default=1051)
    r.add_argument('--restore', default='auto', choices=('auto', 'on', 'off'))
    r.add_argument('--every', type=int, default=500)
    r.add_argument('--dump-at', default='')
    r.add_argument('--dump-end', action='store_true')
    p = sub.add_parser('pre')
    p.add_argument('--save', default='222')
    p.add_argument('--id', type=int, default=1051)
    p.add_argument('--restore', default='auto', choices=('auto', 'on', 'off'))
    a = ap.parse_args(argv)
    if a.cmd == 'pre':
        d = pre(a)
        print(f"{a.save}/{a.id}: pre-match world, heap end {d['brk']:#x}, restore {d['restore_is_away']}, "
              f"{len(d['club_kits'])} kit records")
        return 0
    if a.cmd != 'run':
        ap.print_help()
        return 2
    if shutil.disk_usage(ROOT).free / 2 ** 30 < MIN_FREE_GB:
        print(f'stopping: less than {MIN_FREE_GB} GB free')
        return 3
    wait_shadow()
    doc = Recorder(a).run()
    res = doc['result']
    saved = bytes.fromhex(doc['saved']) if doc['saved'] else b''
    print(f"{a.save}/{a.id} restore {a.restore}: score {res['score'][0]}-{res['score'][1]}"
          + (f" (save {saved[5]}-{saved[11]})" if saved else '')
          + f", {len(doc['ticks'])} loop heads, {len(doc['full'])} full fingerprints, seconds {doc['seconds']}")
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
