"""W2C-N5: the original's calls of the functions of src/game/game-new-n5.js
(the new game: the clubs' finances, the training regimes), for
src/test/game-new-n5.test.js (docs/game-w2c.md, section 15). The recorder is
w2trn_cases.py's; the steps are the inner calls of the new game's recording
(copy/game-oracle/w2c/steps/setup), whose own functions the port has; the
calls go to copy/game-oracle/w2cn5/SAVE.

    MallocLargeCache=0 heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2cn5_cases.py setup STEP,STEP,... [TAG]
(a TAG goes behind SAVE in the folder's name: another part of the same recording)
setup: the finances of single clubs, single debts, the regimes' files and
their list (the steps of 00754dc0 and 005e3dc0; 2734, 2748).
B: the two whole steps 2213 (005e5de0) and 2733 (006bf800), with
W2CN5_ONLY= the functions called only there.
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
    0x004384c0: 47, 0x00509110: 158, 0x0050b1f0: 47, 0x005125a0: 21, 0x0054b530: 135, 0x0054cf30: 187,
    0x005e3dc0: 1062, 0x005e5de0: 1809, 0x005e83a0: 3288, 0x006b5d40: 323, 0x006b5fe0: 332, 0x006b6f40: 96,
    0x006b7170: 248, 0x006b78c0: 207, 0x006b7c90: 62, 0x006b8d20: 136, 0x006ba410: 93, 0x006bf120: 579,
    0x006bf370: 782, 0x006bf680: 102, 0x006bf800: 104, 0x006c3370: 138, 0x0071aac0: 230, 0x0071abb0: 151,
    0x0071ac50: 473, 0x0071c0d0: 30, 0x0071c0f0: 25, 0x0071c740: 96, 0x0071cc50: 230, 0x0071cd40: 151, 0x0071cde0: 624,
    0x0072cea0: 32, 0x0072eb20: 33, 0x00753e60: 6, 0x00753ed0: 31, 0x00753e90: 10, 0x00754dc0: 295, 0x00755c90: 91, 0x007766c0: 29,
    0x007766e0: 271, 0x00776800: 47, 0x00776830: 619, 0x00779210: 63, 0x00779250: 115, 0x007792d0: 487,
    0x0077a330: 390, 0x0077c3b0: 1142, 0x0077cd10: 669, 0x0077d610: 567, 0x0077ff70: 475, 0x0078c9a0: 63,
    0x0078ca50: 198, 0x0078cc70: 373, 0x007a55c0: 1077, 0x009776b0: 19, 0x0097a810: 35, 0x0097bca0: 37, 0x009c1e30: 4,
    0x009f3560: 5}
EDITED = {}
# W2CN5_ONLY=address,...: only these functions
ONLY = {int(x, 16) for x in os.environ.get('W2CN5_ONLY', '').split(',') if x}
T.SIZES = SIZES = {a: n for a, n in {**OWN, **EDITED}.items() if not ONLY or a in ONLY}
T.TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
# W2CN5_SPLICE=address:arguments,...: calls of functions nobody has ported (or
# not whole), recorded for the test to put in their place; these must not
# touch the allocator or the generator (all but the first two of a recorded
# call are kept without their states)
T.FRONTIER = {int(a, 16): int(n) for a, n in (x.split(':') for x in os.environ.get('W2CN5_SPLICE', '').split(',') if x)}
T.LIGHT = set(T.FRONTIER)
T.FULL = 2
T.MORE = [a for a in OWN if a not in T.TARGETS] if T.FRONTIER else []

# a day with matches takes more than the 4e9 instructions w2trn_cases.py allows
_emu = unicorn.Uc.emu_start
unicorn.Uc.emu_start = lambda uc, a, b, timeout=0, count=0: _emu(uc, a, b, timeout, 0 if count == 4_000_000_000 else count)


def main():
    save, steps = sys.argv[1], [int(a) for a in sys.argv[2].split(',')]
    stepd = os.path.join(gamevm.OUT, 'w2c', 'steps', save)
    outd = os.path.join(gamevm.OUT, 'w2cn5', save + ''.join(sys.argv[3:]))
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
