"""W1-A: porting work per load step and per W1 leg, from load-calls.tsv
(heapmap_calls.py; StepCounter attribution).

A function executed under several steps is counted once, under the step
that runs it first (load order: 0043bb30's calls in address order, with
00749ae0, 007b0e80 and 007b0730 expanded in place; "GAME:load" is the
load-game's own code between steps, which runs first). That is the order
the legs port in: a later leg reuses what an earlier one ported.

Prints per step and per leg (docs/game-heap.md 6.2): functions first used,
KB of code; and per leg also all functions it executes.

  copy/venv-oracle/bin/python -I tools/game-oracle/w1a_legs.py
"""
import collections
import os

HERE = os.path.dirname(os.path.abspath(__file__))
HM = os.path.join(os.path.dirname(os.path.dirname(HERE)), 'copy', 'game-oracle', 'heapmap')

LEGS = {
    'C/D': [0x0099b730, 0x00435ec0],
    'E': [0x00749ae0, 0x00740ef0, 0x00742600, 0x00743a20, 0x00743e20, 0x00744220, 0x00744620, 0x00745640,
          0x00745a40, 0x00747a40, 0x00746240, 0x00747e40, 0x00745230, 0x00747630, 0x00747230, 0x00746e40,
          0x00746640, 0x00748a20, 0x00748e10],
    'F': [0x00743220, 0x00745e40, 0x00744a20, 0x00743620, 0x00742e10],
    'G': [0x00744e30],
    'H': [0x00742a00, 0x00746a40],
    'I': [0x007303c0, 0x007856d0, 0x0072fce0, 0x0072e070],
    'J': [0x007b0e80, 0x007aff50, 0x007b0730, 0x007d5000, 0x007a6990, 0x007d0dd0, 0x007aa150, 0x007f9e00],
    'K': [0x008ef950],
    'L': [0x006b4980, 0x006a88d0, 0x006578a0, 0x005d5550, 0x006d5600],
}
NEST = {0x0043bb30: (), 0x00749ae0: (0x0043c34d,), 0x007b0e80: (0x0043c385,), 0x007b0730: (0x0043c385, 0x007b115d)}


def key(lab):
    if lab == 'GAME:load':
        return (0,)
    f, rest = lab.split('@', 1)
    return NEST[int(f, 16)] + (int(rest.split(':')[0], 16),)


def main():
    callee = {}
    for line in open(os.path.join(HM, 'steps.tsv')):
        f = line.rstrip('\n').split('\t')
        if f[0] != 'func':
            callee[(int(f[0], 16), int(f[1], 16))] = int(f[2], 16)
    leg_of_callee = {c: lg for lg, cs in LEGS.items() for c in cs}

    def leg(lab):
        if lab == 'GAME:load':
            return 'C/D'
        f, rest = lab.split('@', 1)
        return leg_of_callee.get(callee.get((int(f, 16), int(rest.split(':')[0], 16))), 'M')
    first = collections.defaultdict(lambda: [0, 0])
    by_leg = collections.defaultdict(lambda: [0, 0])
    all_leg = collections.defaultdict(lambda: [0, 0])
    rows = [x.rstrip('\n').split('\t') for x in open(os.path.join(HM, 'load-calls.tsv'))][1:]
    for _e, _n, b, _c, roots in rows:
        labs = sorted((kv.rsplit('=', 1)[0] for kv in roots.split(';')), key=key)
        first[labs[0]][0] += 1
        first[labs[0]][1] += int(b)
        by_leg[leg(labs[0])][0] += 1
        by_leg[leg(labs[0])][1] += int(b)
        for lg in {leg(x) for x in labs}:
            all_leg[lg][0] += 1
            all_leg[lg][1] += int(b)
    print('step\tfirst_used\tKB')
    for k in sorted(first, key=key):
        print(f'{k}\t{first[k][0]}\t{first[k][1] / 1024:.1f}')
    print('\nleg\tfirst_used\tKB\tall\tall_KB')
    for lg in list(LEGS) + ['M']:
        print(f'{lg}\t{by_leg[lg][0]}\t{by_leg[lg][1] / 1024:.1f}\t{all_leg[lg][0]}\t{all_leg[lg][1] / 1024:.1f}')
    print(f'total\t{len(rows)}\t{sum(int(r[2]) for r in rows) / 1024:.1f}')


if __name__ == '__main__':
    main()
