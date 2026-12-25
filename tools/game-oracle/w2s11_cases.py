"""W2-S11: the original's calls of the functions of src/game/game-day-s11.js
and of what the same days reach in other files (EDITED: a competition put
back to its start, its clubs, a season's marks taken off, a match
moved told), for src/test/game-day-s11.test.js (docs/game-day.md, section 63). The
recorder is w2trn_cases.py's; the steps are of the recordings 2007-205-m02 and
222-m02 (copy/game-oracle/w2b/steps); the calls go to copy/game-oracle/w2s11/SAVE.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2s11_cases.py SAVE STEP,STEP,... [TAG]
(a TAG goes behind SAVE in the folder's name: a second part of the same recording)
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
    0x006179c0: 19, 0x0089e320: 21, 0x0089e370: 23}
EDITED = {
    0x00551f60: 302, 0x00559810: 69, 0x0055a200: 168, 0x0056b910: 109, 0x0056b980: 98, 0x0063b980: 266, 0x006477e0: 4417,
    0x0064a5d0: 5, 0x006d1dc0: 2499, 0x007383a0: 1102, 0x0076a410: 25, 0x0079ad80: 103, 0x007a80a0: 131, 0x007b49f0: 75,
    0x007b5e00: 339, 0x007b98b0: 693, 0x007bac80: 693, 0x007bb860: 22, 0x007bc840: 18, 0x007bf2f0: 201, 0x007c1fb0: 485,
    0x007c3b50: 87, 0x007c4380: 39, 0x007c5150: 50, 0x007d7dd0: 904, 0x007da4a0: 1311, 0x007f18a0: 305, 0x007fd6b0: 188,
    0x007fe2e0: 810, 0x007ffd30: 324, 0x00802220: 769, 0x00803820: 24, 0x00815e80: 73, 0x00815fb0: 911, 0x00817ad0: 1285,
    0x008184a0: 943, 0x0089e390: 243, 0x008b3330: 109, 0x009f88e0: 43}
T.SIZES = SIZES = {**OWN, **EDITED}
T.TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
T.FRONTIER = {}
T.LIGHT = set()
T.MORE = []

# a day with matches takes more than the 4e9 instructions w2trn_cases.py allows
_emu = unicorn.Uc.emu_start
unicorn.Uc.emu_start = lambda uc, a, b, timeout=0, count=0: _emu(uc, a, b, timeout, 0 if count == 4_000_000_000 else count)


def main():
    save, steps = sys.argv[1], [int(a) for a in sys.argv[2].split(',')]
    stepd = os.path.join(gamevm.OUT, 'w2b', 'steps', save)
    outd = os.path.join(gamevm.OUT, 'w2s11', save + ''.join(sys.argv[3:]))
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
