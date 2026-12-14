#!/usr/bin/env python3
"""P10-SND: the match screen's sound levels, run in the original (4.1.5) in
Unicorn, as cases for src/test/match-sound-oracle.test.js.

    copy/venv-oracle/bin/python -I tools/match-oracle/sound_oracle.py [--out copy/sound-oracle/levels.json]

Functions (addresses of cm0304.exe 4.1.5, the Chinese edition):
  00597040  the home crowd's pan      (controller +0x30 -> MATCH +0x7c -> MATCH_STADIUM)
  00597080  the away crowd's pan
  005970c0  the home crowd's volume
  005971b0  the away crowd's volume
  00994130  a channel's volume (0..100) to DirectSound's hundredths of a dB
  009941f0  a channel's pan (-100..100) to DirectSound's hundredths of a dB
The four level functions read MATCH_STADIUM +0x24 (the crowd), +0x28 (home),
+0x2c (away) and +0x30 (capacity), and return 0 (pans) or 50 (volumes)
without a match. The two DirectSound wrappers end in a jump through the
buffer's vtable (+0x3c SetVolume, +0x40 SetPan): the case's buffer is a stub
object whose method returns the value it was given.

The cases are derived from the exe: they stay in copy/ (not in git).
"""
import argparse
import json
import os
import random
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from machine import ROOT, Machine  # noqa: E402
from oracle_lib import EXES  # noqa: E402

DS_OBJECT = 0x00eef3c4      # the DirectSound object (0: no sound)
SOUND_ON = 0x00d44ae3       # the sound option byte
CHANNELS = 0x00eef390       # channel buffers, [ch * 4] for ch 1..10


def counts(r):
    """Crowd numbers: the boundaries of the volume steps and random ones."""
    edge = [-5, -1, 0, 1, 2, 29, 30, 31, 299, 300, 301, 899, 900, 901, 930, 1400, 5899, 5900, 5901, 6400, 7900,
            25899, 25900, 25901, 27900, 75899, 75900, 75901, 80000, 0x7fffffff // 100, 0x7fffffff, -0x80000000]
    return edge + [r.randint(0, 100000) for _ in range(120)] + [r.randint(-1000, 1000) for _ in range(20)]


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=os.path.join(ROOT, 'copy', 'sound-oracle', 'levels.json'))
    ap.add_argument('--seed', type=int, default=1010)
    a = ap.parse_args(argv)
    r = random.Random(a.seed)
    mc = Machine(EXES['4.1.5']['exe'])
    ctl, match, stad = mc.alloc(0x3000), mc.alloc(0x100), mc.alloc(0x40)
    mc.w32(ctl + 0x30, match)
    mc.w32(match + 0x7c, stad)

    def level(fn, crowd, home, away, cap, has_match=True):
        mc.w32(ctl + 0x30, match if has_match else 0)
        for off, v in ((0x24, crowd), (0x28, home), (0x2c, away), (0x30, cap)):
            mc.w32(stad + off, v)
        eax, _ = mc.call(fn, ecx=ctl)
        return struct.unpack('<i', struct.pack('<I', eax & 0xffffffff))[0]

    cases = []
    C = counts(r)
    for fn in (0x00597040, 0x00597080, 0x005970c0, 0x005971b0):
        rows = []
        for n in C:
            # each count as the side's own and as the total / capacity
            for crowd, home, away, cap in ((max(n, 0) * 2, n, n, max(n, 0) * 2), (n, r.randint(0, 50000), r.randint(0, 50000), n),
                                           (r.randint(0, 90000), n, r.randint(0, 40000), r.randint(0, 90000))):
                rows.append([[crowd, home, away, cap, 1], level(fn, crowd, home, away, cap)])
        rows.append([[1000, 500, 500, 2000, 0], level(fn, 1000, 500, 500, 2000, False)])
        cases.append({'fn': '%08x' % fn, 'rows': rows})

    # the DirectSound wrappers: a stub buffer whose vtable +0x3c / +0x40
    # returns its second argument (mov eax, [esp+8]; ret 8)
    stub = mc.alloc(0x10)
    mc.write(stub, bytes([0x8b, 0x44, 0x24, 0x08, 0xc2, 0x08, 0x00]))
    vt = mc.alloc(0x80)
    mc.w32(vt + 0x3c, stub)
    mc.w32(vt + 0x40, stub)
    obj = mc.alloc(0x10)
    mc.w32(obj, vt)
    mc.w32(DS_OBJECT, mc.alloc(0x10))
    mc.w8(SOUND_ON, 1)
    for ch in range(1, 11):
        mc.w32(CHANNELS + ch * 4, obj)
    values = list(range(-130, 131)) + [-0x80000000, 0x7fffffff, 1000, -1000, 5000] + [r.randint(-100000, 100000) for _ in range(40)]
    for fn in (0x00994130, 0x009941f0):
        rows = []
        for v in values:
            eax, _ = mc.call(fn, args=(r.randint(1, 10), v & 0xffffffff))
            rows.append([v, struct.unpack('<i', struct.pack('<I', eax & 0xffffffff))[0]])
        cases.append({'fn': '%08x' % fn, 'rows': rows})

    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    with open(a.out, 'w') as f:
        json.dump({'source': 'cm0304.exe 4.1.5 in Unicorn (tools/match-oracle/sound_oracle.py)', 'seed': a.seed, 'cases': cases}, f)
    print('wrote %s: %s' % (os.path.relpath(a.out, ROOT), ', '.join('%s %d' % (c['fn'], len(c['rows'])) for c in cases)))


if __name__ == '__main__':
    main(sys.argv[1:])
