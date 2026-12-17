"""W1-G: targeted calls of the original for leg G (the PERSON_NAME tables),
for the branches the real load does not take: the holder for other +8
values, the table's check flag and record count, the constructor on a
dirty slot.

The machinery is W1-E's (w1e_cases.py: a case starts from the state at the
entry to one recorded call in a trace, changes the input, runs the original
in Unicorn and records the change it made), pointed at the W1-G traces and
functions (w1g_trace.py), as w1f_cases.py does for leg F. W1-E's and
W1-F's modules are imported, not edited.

Output (copy/, gitignored): copy/game-oracle/w1g/cases/<key>.cases / .json
(src/test/game-dbg.test.js replays them, src/test/game-dbg-check.js).

  heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w1g_cases.py [key ...]
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import w1g_trace as gt                       # noqa: E402
import w1d_trace as wt                       # noqa: E402
import w1e_cases as ec                       # noqa: E402
import w1f_cases as fc                       # noqa: E402

OUT = os.path.join(gt.OUTD, 'cases')


def setup():
    """Point W1-E's case builder at this leg (w1f_cases.py pointed it at
    leg F when imported; redirect it here)."""
    ec.et = gt
    ec.OUT = OUT


def gen_index(c, mc):
    """00796c00 with its index (argument 5) one past the recorded one: the
    +8 the record read from the stream is then not the index the method
    stores."""
    i = c.meta['w'][5]
    return [([ec.m32(c.meta['esp'] + 0x14, i + 1)], f'index {i + 1} (recorded {i})')]


def gen_occupied(c, mc):
    """00796c00 putting into a slot the holder's array already holds (W1-E3's
    gen_occupied, with the holder 0072c3a0 picks for the table's +8 value)."""
    off = {1: 0x40, 2: 0x44}.get((c.meta['w'][4] - 0xf) & 0xffffffff, 0x3c)
    return ec.gen_occupied(off)(c, mc)


CASES = {
    # the read: another index, and a slot already taken
    '00796c00': ('names1', {'gen': gen_index, 'stream': False}),
    '00796c00-o': ('names2', {'gen': gen_occupied, 'stream': False, 'pick': lambda ins: ins[-1:]}),
    # the holder for +8 values other than 0xf, 0x10, 0x11 (and with upper bytes set)
    '0072c3a0': ('names1', {'stack': [(1, v) for v in (0, 0xe, 0x12, 0x10f, 0x110, 0x111, 0xffffffff)], 'stream': False}),
    # the table: the check flag with its low byte 0, record count 0 and -1. The
    # check flag set (1) deletes the names already in the array (the name's
    # deleting destructor 00606b20, then the pool free 0071d2d0 of leg J2,
    # not ported yet): no case until 0071d2d0 has a port
    '00744e30': ('names3', {'stack': [(4, 0x100)], 'gen': fc.gen_count}),
    # the constructor on a slot holding old bytes
    '00606830-d': ('names1', {'gen': ec.gen_dirty_object(0x20), 'stream': False}),
}


def main(cases=CASES, out=OUT):
    setup()
    os.makedirs(out, exist_ok=True)
    wt.OUTD = gt.OUTD
    want = sys.argv[1:] or sorted(cases)
    for key in want:
        if key not in cases:
            print(key, 'no such case set')
            continue
        f = int(key.split('-')[0], 16)
        name, kinds = cases[key]
        try:
            r = ec.build(f, os.path.join(out, f'{key}.cases'), (name, kinds))
        except Exception as x:          # noqa: BLE001 - report and go on
            print(f'{key} FAILED {type(x).__name__}: {x}')
            sys.stdout.flush()
            continue
        print(key, r['cases'], 'cases', json.dumps(r['log'])[:300])
        sys.stdout.flush()


if __name__ == '__main__':
    main()
