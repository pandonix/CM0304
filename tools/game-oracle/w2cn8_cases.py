r"""W2C-N8: the original's calls of the functions of src/game/game-new-n8.js
(past hosts, first results, posts, loans), for src/test/game-new-n8.test.js
(docs/game-w2c.md, section 12). The recorder is w2trn_cases.py's; the steps are
of the new game's recordings (w2c_steps.py,
copy/game-oracle/w2c/steps); the calls go to copy/game-oracle/w2cn8/SAMPLE.

    heavy.sh env MallocLargeCache=0 copy/venv-oracle/bin/python -I \
        tools/game-oracle/w2cn8_cases.py SAMPLE STEP,STEP,... [TAG]
(a TAG goes behind SAMPLE in the folder's name: another part of the same sample)
W2CN8_ONLY=address,...: only these functions; W2CN8_FRONTIER=address:args,...: functions
nobody ported yet, whose calls are recorded to be put in the ports' place.
"""
import gc
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import unicorn  # noqa: E402
import gamevm  # noqa: E402
import gstate  # noqa: E402
import w2trn_cases as T  # noqa: E402

# function -> its size in bytes
OWN = {
    0x0074ea10: 170, 0x00753150: 92, 0x00753300: 426, 0x0075b980: 44, 0x007e5aa0: 431, 0x007edf40: 96, 0x007ee030: 106,
    0x007ee0a0: 23, 0x007eec00: 180, 0x007eecc0: 5846, 0x007f05b0: 5, 0x00820220: 403, 0x0089e560: 7319, 0x008b2630: 71,
    0x008b2e40: 222, 0x008b30c0: 252, 0x008b31c0: 276}
ONLY = {int(x, 16) for x in os.environ.get('W2CN8_ONLY', '').split(',') if x}
T.SIZES = SIZES = {a: n for a, n in OWN.items() if not ONLY or a in ONLY}
T.TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
T.FRONTIER = {int(a, 16): int(n) for a, n in (x.split(':') for x in os.environ.get('W2CN8_FRONTIER', '').split(',') if x)}
T.LIGHT = set()
T.MORE = []

# not one call for each return address (007eecc0 and 0089e560 have 260 of
# them for three functions): the calls that take a new branch edge, and the
# first MOST of a function in a step
MOST = 3


def choose(calls, seen, froms):
    want = {}
    for fn, lst in calls.items():
        s = seen.setdefault(fn, set())
        w = want[fn] = {}
        for i, c in enumerate(lst):
            if c is None:
                continue
            new = not c[1] <= s
            s |= c[1]
            if new or len(w) < MOST:
                w[i] = [new, c[2]]
    return want


T.choose = choose

# a step here can take more than the 4e9 instructions w2trn_cases.py allows
_emu = unicorn.Uc.emu_start
unicorn.Uc.emu_start = lambda uc, a, b, timeout=0, count=0: _emu(uc, a, b, timeout, 0 if count == 4_000_000_000 else count)


def main():
    save, steps = sys.argv[1], [int(a) for a in sys.argv[2].split(',')]
    stepd = os.path.join(gamevm.OUT, 'w2c', 'steps', save)
    outd = os.path.join(gamevm.OUT, 'w2cn8', save + ''.join(sys.argv[3:]))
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
        calls = T.survey(st)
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
