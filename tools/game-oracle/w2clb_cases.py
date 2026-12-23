"""W2-CLB: the original's calls of the functions of src/game/game-day-clb.js
(the managers' day, the round of matches the computer plays by itself, what
a match leaves in the persons' figures), for src/test/game-day-clb.test.js
(docs/game-day.md, section 52). The recorder is w2trn_cases.py's, with this
stream's functions; the calls go to copy/game-oracle/w2clb/SAVE.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2clb_cases.py SAVE STEP,STEP,...
"""
import gc
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamevm  # noqa: E402
import gstate  # noqa: E402
import w2trn_cases as T  # noqa: E402

# function -> its size in bytes
SIZES = {
    0x004041f0: 49, 0x00404d40: 1365, 0x004052a0: 535, 0x004093c0: 26, 0x00428000: 27, 0x00428080: 22, 0x004c46b0: 149,
    0x005268c0: 144, 0x005d13a0: 72, 0x005d1870: 797, 0x005d1de0: 506, 0x005d70a0: 1868, 0x005dfcb0: 552, 0x005e5a80: 864,
    0x005ea500: 634, 0x00615b30: 422, 0x0066ec60: 98, 0x00673000: 1842, 0x006764b0: 1794, 0x00676e40: 220, 0x006a4030: 2675,
    0x006cf400: 1090, 0x0072a700: 15, 0x0072a880: 15, 0x0072a970: 15, 0x0074be30: 42, 0x007680e0: 100, 0x0076bbc0: 112,
    0x007826b0: 161, 0x007b1d30: 26, 0x007c8680: 37, 0x007ca3e0: 113, 0x007ca970: 77, 0x007caa60: 77, 0x007caab0: 77, 0x007cb000:
    220, 0x007cb650: 618, 0x007cba20: 1420, 0x008c3d00: 39, 0x009c9670: 127}
T.SIZES = SIZES
T.TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
# a match: made (0096f380 is under it), played, filed -> stack arguments:
# kept with their states, so that the test can put them in
T.FRONTIER = {0x008e97c0: 4, 0x008e01d0: 2, 0x008ddcf0: 0}
T.LIGHT = set()
T.MORE = []


# the leaves that only run inside those: SAVE STEP,... leaves records them,
# into SAVE-leaves
LEAVES = [0x00428000, 0x00428080, 0x0072a700, 0x0072a880, 0x0072a970, 0x007ca970, 0x007caa60, 0x007caab0, 0x007c8680]


def main():
    save, steps = sys.argv[1], [int(a) for a in sys.argv[2].split(',')]
    stepd = os.path.join(gamevm.OUT, 'w2steps', save)
    outd = os.path.join(gamevm.OUT, 'w2clb', save)
    if sys.argv[3:] == ['leaves']:
        T.SIZES = {a: SIZES[a] for a in LEAVES}
        T.TARGETS = {a: a + n - 1 for a, n in T.SIZES.items()}
        T.FRONTIER = {}
        outd += '-leaves'
    os.makedirs(outd, exist_ok=True)
    out = {'cases': {}, 'edges': {}, 'counts': {}}
    seen, froms = {}, set()
    files = sorted(x for x in os.listdir(stepd) if x.endswith('.cmgs'))
    st = gstate.empty()
    upto = -1
    for k in steps:
        for i in range(upto + 1, k + 1):
            h, pay = gstate.read(os.path.join(stepd, files[i]))
            gstate.apply(st, h, pay)
        upto = k
        assert st['meta'].get('kind') == 'pre', st['meta']
        # (008ddcf0 has no arguments: the calls after it are entered lower, and
        # would count as made inside it; 008e97c0's entry is below them)
        front = T.FRONTIER
        T.FRONTIER = {a: n for a, n in front.items() if a == 0x008e97c0}
        calls = T.survey(st)
        T.FRONTIER = front
        want = T.choose(calls, seen, froms)
        out['counts'][k] = {f'{a:08x}': len(v) for a, v in calls.items() if v}
        del calls
        gc.collect()                  # the machines sit in cycles with their hooks
        T.record(st, k, want, outd, out)
        out['edges'] = {f'{fn:08x}': sorted(f'{a:08x}-{b:08x}' for a, b in s) for fn, s in seen.items()}
        gc.collect()
        print(k, 'done', {f'{a:08x}': len(v) for a, v in want.items() if v}, flush=True)
        with open(os.path.join(outd, 'index.json'), 'w') as f:
            json.dump(out, f, indent=1)


if __name__ == '__main__':
    main()
