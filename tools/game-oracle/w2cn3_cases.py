"""W2C-N3: the original's calls of the functions of src/game/game-new-n3.js
(the new game: people's missing values, the managers, the regens, the
injuries), for src/test/game-new-n3.test.js (docs/game-w2c.md, section 11).
The recorder is w2trn_cases.py's; the steps are the inner calls of the new
game's recording (copy/game-oracle/w2c/steps/setup), whose own functions the
port has; the calls go to copy/game-oracle/w2cn3/SAVE.

    MallocLargeCache=0 heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2cn3_cases.py setup STEP,STEP,... [TAG]
(a TAG goes behind SAVE in the folder's name: another part of the same recording)
B: 0072ea00 whole (W2CN3_ONLY=0x0072ea00, step 273). C: 00612a40 and 00425d50 with the two functions
they stop at put in: W2CN3_ONLY=0x00612a40,0x00425d50 W2CN3_SPLICE=0x00776ac0:0,0x004252a0:0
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
    0x004219b0: 2134, 0x00425d50: 663, 0x0060bda0: 896, 0x0060cb60: 603, 0x0060eab0: 229, 0x00612a40: 205,
    0x00660bd0: 291, 0x006b6ba0: 913, 0x0071e840: 70, 0x0071e890: 22, 0x0071e8b0: 242, 0x0071eee0: 4249,
    0x0072ea00: 199, 0x007559d0: 33, 0x00768150: 3236, 0x00772170: 304, 0x00788720: 70, 0x00788770: 139,
    0x00788820: 569, 0x00788b10: 1489, 0x00790300: 1560, 0x00797e00: 466, 0x00798160: 11, 0x007986f0: 11,
    0x00798710: 11}
EDITED = {}
# W2CN3_ONLY=address,...: only these functions
ONLY = {int(x, 16) for x in os.environ.get('W2CN3_ONLY', '').split(',') if x}
T.SIZES = SIZES = {a: n for a, n in {**OWN, **EDITED}.items() if not ONLY or a in ONLY}
T.TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
# W2CN3_SPLICE=address:arguments,...: calls of functions nobody has ported (or
# not whole), recorded for the test to put in their place; these must not
# touch the allocator or the generator (all but the first two of a recorded
# call are kept without their states)
T.FRONTIER = {int(a, 16): int(n) for a, n in (x.split(':') for x in os.environ.get('W2CN3_SPLICE', '').split(',') if x)}
T.LIGHT = set(T.FRONTIER)
T.FULL = 2
T.MORE = [a for a in OWN if a not in T.TARGETS] if T.FRONTIER else []

# a day with matches takes more than the 4e9 instructions w2trn_cases.py allows
_emu = unicorn.Uc.emu_start
unicorn.Uc.emu_start = lambda uc, a, b, timeout=0, count=0: _emu(uc, a, b, timeout, 0 if count == 4_000_000_000 else count)


def main():
    save, steps = sys.argv[1], [int(a) for a in sys.argv[2].split(',')]
    stepd = os.path.join(gamevm.OUT, 'w2c', 'steps', save)
    outd = os.path.join(gamevm.OUT, 'w2cn3', save + ''.join(sys.argv[3:]))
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
