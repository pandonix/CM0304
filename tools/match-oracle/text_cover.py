#!/usr/bin/env python3
"""P7-T3: branch coverage of 008ecb60 (text builder) and 00969b70 (formation
text) over the Unicorn runs of text_cases.py (copy/p7t3/cases/*.json.gz):
every conditional jump in both directions and every target of their four
jump tables. Prints what was never seen; the reasons a direction cannot be
reached are kept in UNREACHABLE (address -> why), checked against the
disassembly by hand.

  copy/venv-oracle/bin/python -I tools/match-oracle/text_cover.py [files...]
"""
import glob
import gzip
import json
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from machine import ROOT                       # noqa: E402

# jump site -> (index byte table, pointer table, number of indexes)
TABLES = {0x008ecd2d: (0x008eeb10, 0x008eeb04, 0xaf + 1), 0x008ecd53: (0x008eebc8, 0x008eebc0, 0xf + 1),
          0x00969c02: (0x0096a0d4, 0x0096a0b8, 0x6c + 1), 0x00969c95: (0x0096a15c, 0x0096a144, 0x75 + 1)}

# (site, direction 0 fall-through / 1 taken) -> why it is never seen
UNREACHABLE = {
    (0x008ece58, 1): 'loop body: i < length is the loop condition (008ecf96 jl) and the entry test (008ece4c jbe), '
                     'so the bounds check of the character read (i > length) never holds',
    (0x008ecca1, 1): 'lea ecx, [eax + 0x1c] of the variant (from the list get at 008ecc74, dereferenced before): never 0',
    (0x008ecd67, 1): 'the text pointer is the variant plus 0x10 (008ecc83), 4 (008ecd34) or 0x1c (008ecc98): never 0',
    (0x008ece4c, 1): 'the same STRING ([esp+0x20] -> ebp) was found non-empty at 008ecd70 and nothing writes it between',
    (0x00969ebe, 0): '00969eb7 is reached with al & 0x20 only when ah & 7 == 0: with al & 0x20 set, al & 0x30 is '
                     'nonzero and 00969ea2 sends ah & 7 != 0 to 00969ea7',
    (0x00969fe9, 0): 'bl is 0 from 00969e40 and only 00969ec0 (behind the unreachable fall-through of 00969ebe) '
                     'increments it; 00969f87 reloads the same byte (stored at 00969e56 / 00969ecf)',
}
# a STRING constructor on a stack object (lea ecx, [esp + N]; call; test eax,
# eax; je): 0097ef40 and 0058c670 return this (mov eax, esi at 0097ef8a /
# 0058c683), never 0
for a in (0x008ecf6f, 0x008ed2d1, 0x008ed49b, 0x008ed66f, 0x008ed786, 0x008ed89d, 0x008ed992, 0x008eda83,
          0x008edb36, 0x008edcbe, 0x008eddb8, 0x008edead, 0x008edf95, 0x008ee038, 0x008ee0d3, 0x008ee177, 0x008ee2ab):
    UNREACHABLE[(a, 1)] = 'constructor result of a stack STRING (returns this, not 0)'
# the C++ clean-up flags of temporaries ([esp+0x14], ebp at the end): the
# bit tested is set by an 'or' on every path from (or, test] (every jump
# into that range comes from inside it) and no 'and' between clears it
# (checked from the disassembly: scratch classify step of P7-T3)
for a, (setat, bit) in {0x008ecf20: (0x008ece8e, 1), 0x008ed282: (0x008ed1e7, 4), 0x008ed44c: (0x008ed3b1, 0x10),
                        0x008ed620: (0x008ed580, 0x40), 0x008edc71: (0x008edbce, 0x100), 0x008ee39d: (0x008ee2fb, 0x400),
                        0x008ee4f3: (0x008ee451, 0x1000), 0x008ee5fe: (0x008ee560, 0x4000),
                        0x008ee889: (0x008ee7ef, 0x10000)}.items():
    UNREACHABLE[(a, 1)] = f'clean-up flag {bit:#x} set at {setat:08x} on every path to the test'


def targets(img, base, site):
    idx, ptr, n = TABLES[site]
    out = set()
    for k in range(n):
        j = img[idx - base + k]
        out.add(struct.unpack_from('<I', img, ptr - base + 4 * j)[0])
    return out


def main(argv):
    from oracle_lib import EXES
    from pe import PE
    pe = PE(EXES['4.1.5']['exe'])
    img, base = pe.image(), pe.image_base
    files = argv or sorted(glob.glob(os.path.join(ROOT, 'copy', 'p7t3', 'cases', '*.json.gz')))
    sites, seen = {}, set()
    for f in files:
        d = json.load(gzip.open(f, 'rt'))
        for k, v in d['cover']['sites'].items():
            sites[int(k, 16)] = v
        for s, x in d['cover']['seen']:
            seen.add((int(s, 16), x if isinstance(x, int) else int(x, 16)))
    missing, argued = [], []
    for a in sorted(sites):
        for dirn in (0, 1):
            if (a, dirn) not in seen:
                (argued if (a, dirn) in UNREACHABLE else missing).append((a, dirn))
    tmiss = []
    for site in TABLES:
        for t in sorted(targets(img, base, site)):
            if (site, t) not in seen:
                tmiss.append((site, t))
    fn = lambda a: '008ecb60' if a < 0x00969b70 else '00969b70'
    n_dirs = 2 * len(sites)
    print(f'files {len(files)}; conditional jumps {len(sites)} ({n_dirs} directions): seen {n_dirs - len(missing) - len(argued)}, '
          f'argued unreachable {len(argued)}, missing {len(missing)}; jump-table targets missing {len(tmiss)}')
    for a, dirn in argued:
        print(f'  argued {fn(a)} {a:08x} {"taken" if dirn else "fall-through"}: {UNREACHABLE[(a, dirn)]}')
    for a, dirn in missing:
        print(f'  MISSING {fn(a)} {a:08x} {"taken" if dirn else "fall-through"} (goes to {sites[a][dirn]:#x})')
    for site, t in tmiss:
        print(f'  MISSING table {fn(site)} {site:08x} -> {t:08x}')
    return 1 if missing or tmiss else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
