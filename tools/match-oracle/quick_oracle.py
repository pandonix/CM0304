#!/usr/bin/env python3
"""P7-Q: the original's quick-result mode (MATCH +8, docs/quick-result.md)
run in Unicorn on real kick-off states.

The game resolves a match it does not show through play_fixture 0061a7e0:
when the build left MATCH +8 set it calls MATCH::start(0, 1) and then
008ddcf0 (the quick driver) instead of the 2D loop. No archive of such a
match exists (the game packs only the matches it plays in 2D), so the
worlds here are real archives (and P6-N1's composed ones) unpacked as
replay_pkm does, with MATCH +8 set before start, which is the only input the
quick path adds.

Per match, in copy/quick/<key>/ (exe-derived, never committed):

  kick.json.gz   the whole state before MATCH::start (whole_js state
                 format: heap, sizes, globals as changes against the
                 pristine image, the stand-in area, the replay's list maps),
                 MATCH +8 already set
  orig.json.gz   start: what MATCH::start(0, 1) changed (heap and globals
                 runs, heap end, allocation sizes after);
                 end: what the quick driver 008ddcf0 then changed (same form);
                 draws: every random_below call of the driver, [return
                 address, n]; result: score, half time, the result codes,
                 minute +0x6b4, state +0x6c8, the RNG index; rules +0x38 etc.

  copy/venv-oracle/bin/python -I tools/match-oracle/quick_oracle.py run --save 222 --ids 1050 1051
  copy/venv-oracle/bin/python -I tools/match-oracle/quick_oracle.py run --members copy/new-matches/new-1/members --ids 900001 --key new-1
  copy/venv-oracle/bin/python -I tools/match-oracle/quick_oracle.py run --picks <file of 'save id' lines> [--limit N]

Take the Unicorn lock (copy/locks/unicorn) around a run.
"""
import argparse
import base64
import gzip
import json
import os
import struct
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from unicorn import UC_HOOK_CODE                       # noqa: E402
from unicorn.x86_const import UC_X86_REG_ESP           # noqa: E402

import oracle_lib                                      # noqa: E402
from machine import ROOT, HEAP                         # noqa: E402

OUT = os.path.join(ROOT, 'copy', 'quick')
START = 0x008e01d0          # MATCH::start (4.1.5)
QUICK = 0x008ddcf0          # the quick driver
RANDOM_BELOW = 0x00982790


def b64gz(data):
    return base64.b64encode(gzip.compress(bytes(data), 6)).decode()


def dump_json(path, doc):
    tmp = path + '.tmp'
    with gzip.open(tmp, 'wt') as f:
        json.dump(doc, f, separators=(',', ':'))
    os.replace(tmp, path)


class Snap:
    """Heap (to its end), globals and stand-in area of a machine, to diff."""

    def __init__(self, rp):
        import replay_pkm
        mc = rp.mc
        self.brk = mc.brk
        self.heap = mc.read(HEAP, mc.brk - HEAP)
        self.image = mc.read(oracle_lib.IMAGE_LO, oracle_lib.IMAGE_HI - oracle_lib.IMAGE_LO)
        self.sb_brk = rp.db.brk
        self.standin = mc.read(replay_pkm.STANDIN, rp.db.brk - replay_pkm.STANDIN)
        self.sizes = dict(mc.sizes)


def changes(a, b):
    """What changed from snap a to snap b: heap runs (b's heap against a's,
    zero past a's end), globals, stand-in area, heap end and new sizes."""
    import replay_pkm
    ha = a.heap + bytes(len(b.heap) - len(a.heap)) if len(b.heap) > len(a.heap) else a.heap[:len(b.heap)]
    sa = a.standin + bytes(max(0, len(b.standin) - len(a.standin)))
    return {
        'brk': b.brk,
        'heap': oracle_lib.diff(ha, b.heap, HEAP),
        'image': oracle_lib.diff(a.image, b.image, oracle_lib.IMAGE_LO),
        'standin': oracle_lib.diff(sa[:len(b.standin)], b.standin, replay_pkm.STANDIN),
        'sizes_added': sorted([k, n] for k, n in b.sizes.items() if a.sizes.get(k) != n),
    }


def kick_doc(rp, m, key, pristine):
    import whole_js
    rec = whole_js.Recorder.__new__(whole_js.Recorder)
    rec.a = argparse.Namespace(save=key, id=0, restore='auto')
    rec.rp, rec.mc, rec.pristine = rp, rp.mc, pristine
    doc = rec.state_doc(rp.mc, m, 'kick')
    doc['format'] = 'quick-kick-1'
    doc['tactic_library'] = rec.tactic_library()
    doc['is_away_restored'] = rp.is_away_restored
    # the kits the replay's club stand-ins serve (Replay._fill_team), by
    # stand-in address: MATCH::start asks kit 0 of each club (start.js
    # input.kitColour)
    doc['kits'] = {str(o): kits for o, (_uid, kits) in rp.kit_lists.items()}
    return doc


def one(members, aid, key, pristine):
    import replay_pkm
    pkm = os.path.join(members, f'match_{aid}.pkm')
    t0 = time.time()
    rp = replay_pkm.Replay(members, '4.1.5', restore_is_away='auto')
    mc = rp.mc
    m = rp.build(pkm, start=False)
    mc.w8(m + 8, 1)
    kick = kick_doc(rp, m, key, pristine)
    s0 = Snap(rp)
    mc.call(START, [0, 1], ecx=m)
    s1 = Snap(rp)
    draws = []

    def on_draw(uc, addr, size, _):
        esp = uc.reg_read(UC_X86_REG_ESP)
        ret, n = struct.unpack('<Ii', bytes(uc.mem_read(esp, 8)))
        draws.append([ret, n])
    h = mc.uc.hook_add(UC_HOOK_CODE, on_draw, begin=RANDOM_BELOW, end=RANDOM_BELOW)
    mc.call(QUICK, [], ecx=m, limit=2_000_000_000)
    mc.uc.hook_del(h)
    s2 = Snap(rp)
    st = mc.u32(m + 0x90)
    home, away = mc.u32(m + 0x88), mc.u32(m + 0x8c)
    res = {
        'score': [mc.i8(st + 0x6c), mc.i8(st + 0x72)], 'half_time': [mc.i8(st + 0x6d), mc.i8(st + 0x73)],
        'codes': [mc.u8(st + 0x71), mc.u8(st + 0x77)], 'pens': [mc.i8(st + 0x6f), mc.i8(st + 0x75)],
        'goals': [mc.i8(home + 0x4ac), mc.i8(away + 0x4ac)],
        'minute': mc.i32(m + 0x6b4), 'end_minute': mc.i32(m + 0x6b8), 'state': mc.u32(m + 0x6c8),
        'random_index': mc.i32(m + 0x4317c),
    }
    info = {'rules': mc.u32(m + 0x38), 'leg': mc.u8(m + 0x3c), 'kind': mc.i32(m + 0x44),
            'comp_byte30': mc.u8(m + 0x30), 'logger': mc.u32(m + 0x427a8) != 0,
            'first_leg': [mc.i8(home + 4), mc.i8(away + 4)]}
    doc = {'format': 'quick-orig-1', 'key': key, 'id': aid, 'match': m, 'pkm': os.path.relpath(pkm, ROOT),
           'start': changes(s0, s1), 'end': changes(s1, s2), 'draws': draws, 'result': res, 'info': info,
           'seconds': round(time.time() - t0, 1)}
    out = os.path.join(OUT, key)
    os.makedirs(out, exist_ok=True)
    dump_json(os.path.join(out, 'kick.json.gz'), kick)
    dump_json(os.path.join(out, 'orig.json.gz'), doc)
    return doc


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    sub = ap.add_subparsers(dest='cmd')
    r = sub.add_parser('run')
    r.add_argument('--save')
    r.add_argument('--members')
    r.add_argument('--key')
    r.add_argument('--ids', type=int, nargs='*', default=[])
    r.add_argument('--picks', help="lines 'save<TAB>id' or 'members-dir<TAB>id<TAB>key'")
    r.add_argument('--skip-done', action='store_true')
    a = ap.parse_args(argv)
    if a.cmd != 'run':
        ap.print_help()
        return 2
    oracle_lib.set_target('4.1.5')
    import groups_p3sim2 as S2
    pristine = S2.pristine_image()
    jobs = []
    if a.picks:
        for line in open(a.picks):
            f = line.rstrip('\n').split('\t')
            if not f or not f[0] or f[0].startswith('#'):
                continue
            if len(f) >= 3:
                jobs.append((os.path.join(ROOT, f[0]), int(f[1]), f[2]))
            else:
                jobs.append((os.path.join(ROOT, 'copy', 'replay', f[0], 'members'), int(f[1]), f'{f[0]}-{f[1]}'))
    members = a.members and os.path.join(ROOT, a.members)
    if a.save:
        members = os.path.join(ROOT, 'copy', 'replay', a.save, 'members')
    for i in a.ids:
        jobs.append((members, i, a.key if a.key and len(a.ids) == 1 else f'{a.save or a.key}-{i}'))
    bad = 0
    for members, aid, key in jobs:
        if a.skip_done and os.path.exists(os.path.join(OUT, key, 'orig.json.gz')):
            continue
        try:
            d = one(members, aid, key, pristine)
        except Exception as e:                 # noqa: BLE001 (report and go on)
            bad += 1
            print(f'{key}: FAILED {type(e).__name__}: {e}', flush=True)
            continue
        r, i = d['result'], d['info']
        print(f"{key}: {r['score'][0]}-{r['score'][1]} codes {r['codes']} pens {r['pens']} minute {r['minute']} "
              f"state {r['state']:#x} rules {i['rules']:#x} leg {i['leg']} draws {len(d['draws'])} "
              f"end runs {len(d['end']['heap'])} {d['seconds']}s", flush=True)
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
