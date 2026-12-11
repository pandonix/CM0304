#!/usr/bin/env python3
"""Review item R2 (stream P5-R2): the original's side of the +0xb20
experiment. One whole-match Unicorn replay of an archive (as whole_js.py
run replays it) with the 2D controller's write applied to the original's
own memory at every match-loop head (008e3142) of the chosen ticks:

  the rule of 0059d904..0059d92e: a MATCH_PLAYER (type byte +0x10 == 4)
  whose +0xb20 is set, whose +0x34 is before MATCH +0xb0 and whose status
  +0x8a6 is not 1, 4 or 7 gets +0xb20 = 0;
  --mode neg (negative control): every player whose +0xb20 is set and whose
  status is 1 gets +0xb20 = 0 instead.

Writes copy/r2/unicorn/<save>-<id>-<mode>.rows.tsv (tick, random index
+0x4317c, crc of the match objects with every person's +0xb20 read as 0,
the same as r2_hook.js --rows-out) and .json (result, MATCH_STATS pack at
full time, clears). Compare with r2_hook.js on the snapshot of the same
replay (copy/wholejs/<save>-<id>-auto).

  copy/venv-oracle/bin/python -I tools/match-oracle/r2_unicorn.py --save 222 --id 1051 --mode every|neg|none [--ticks FILE]
"""
import argparse
import json
import os
import struct
import sys
import time
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from unicorn import UC_HOOK_CODE                       # noqa: E402

import oracle_lib                                      # noqa: E402
from machine import ROOT                               # noqa: E402
import whole_js                                        # noqa: E402

OUT = os.path.join(ROOT, 'copy', 'r2', 'unicorn')


def masked_crc(mc, mt):
    ps = whole_js.persons(mc, mt)
    keep = [mc.u8(q + 0xb20) for q in ps]
    for q in ps:
        mc.w8(q + 0xb20, 0)
    crc = 0
    for a in whole_js.match_objects(mc, mt):
        n = mc.sizes.get(a, 0)
        crc = zlib.crc32(struct.pack('<II', a, n), crc)
        if n:
            crc = zlib.crc32(mc.read(a, n), crc)
    for q, v in zip(ps, keep):
        mc.w8(q + 0xb20, v)
    return crc


def controller_write(mc, mt, neg):
    tick = mc.i32(mt + 0xb0)
    out = []
    for q in whole_js.persons(mc, mt):
        if mc.u8(q + 0x10) != 4 or mc.u8(q + 0xb20) == 0:
            continue
        s = mc.u8(q + 0x8a6)
        hit = (s == 1) if neg else (mc.i32(q + 0x34) < tick and s not in (1, 4, 7))
        if hit:
            mc.w8(q + 0xb20, 0)
            out.append((tick, q, s, mc.i32(q + 0x34)))
    return out


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument('--save', default='222')
    ap.add_argument('--id', type=int, default=1051)
    ap.add_argument('--restore', default='auto', choices=('auto', 'on', 'off'))
    ap.add_argument('--mode', default='every', choices=('every', 'neg', 'none', 'ticks'))
    ap.add_argument('--ticks', default='')
    a = ap.parse_args(argv)
    import replay_pkm
    import stats_corpus
    stats_corpus.wait_shadow()
    os.makedirs(OUT, exist_ok=True)
    oracle_lib.set_target('4.1.5')
    members = os.path.join(ROOT, 'copy', 'replay', a.save, 'members')
    pkm = os.path.join(members, f'match_{a.id}.pkm')
    mode = {'auto': 'auto', 'on': True, 'off': False}[a.restore]
    ticks = None
    if a.mode == 'ticks':
        ticks = {int(x) for x in open(a.ticks).read().split()}
    t0 = time.time()
    rp = replay_pkm.Replay(members, '4.1.5', restore_is_away=mode)
    mc = rp.mc
    m = rp.build(pkm)
    rows, clears = [], []

    def head(uc, addr, size, _):
        t = mc.i32(m + 0xb0)
        if a.mode in ('every', 'neg') or (ticks is not None and t in ticks):
            clears.extend(controller_write(mc, m, a.mode == 'neg'))
        rows.append((t, mc.i32(m + 0x4317c), masked_crc(mc, m)))

    mc.uc.hook_add(UC_HOOK_CODE, head, begin=whole_js.LOOP, end=whole_js.LOOP)
    rp.run(m)
    rows.append(('end', mc.i32(m + 0x4317c), masked_crc(mc, m)))
    res = rp.result(m)
    pack = rp.stats_record(m)
    base = os.path.join(OUT, f'{a.save}-{a.id}-{a.mode}')
    with open(base + '.rows.tsv', 'w') as f:
        for r in rows:
            f.write('\t'.join(str(x) for x in r) + '\n')
    doc = {'save': a.save, 'id': a.id, 'mode': a.mode, 'result': res, 'pack_full_time': pack.hex(),
           'clears': len(clears), 'first_clear_tick': clears[0][0] if clears else None,
           'cleared_players': sorted({hex(c[1]) for c in clears}),
           'random_index_end': mc.i32(m + 0x4317c), 'seconds': round(time.time() - t0, 1)}
    with open(base + '.json', 'w') as f:
        json.dump(doc, f, default=str)
    print(json.dumps(doc, default=str)[:600])
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
