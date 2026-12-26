r"""W2C-N11: the original's calls of the functions of src/game/game-new-n11.js
(friendlies and tours arranged in the days after a new game is made), for
src/test/game-new-n11.test.js (docs/game-w2c.md, section 13). The recorder is
w2trn_cases.py's; the steps are of the new game's recordings (w2c_steps.py,
copy/game-oracle/w2c/steps); the calls go to copy/game-oracle/w2cn11/SAMPLE.

    heavy.sh env MallocLargeCache=0 copy/venv-oracle/bin/python -I \
        tools/game-oracle/w2cn11_cases.py SAMPLE STEP,STEP,... [TAG]
(a TAG goes behind SAMPLE in the folder's name: another part of the same sample)
W2CN11_ONLY=address,...: only these functions; W2CN11_FRONTIER=address:args,...: functions
nobody ported yet, whose calls are recorded to be put in the ports' place; W2CN11_OUT=folder:
where to instead of copy/game-oracle/w2cn11.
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
    0x004880c0: 168, 0x00488200: 26, 0x00488750: 163, 0x004ee3a0: 97, 0x004fd100: 45, 0x0052a570: 49, 0x0052a5b0: 107,
    0x0052a6a0: 66, 0x005596d0: 160, 0x00559d80: 222, 0x0064a200: 116, 0x0064a2a0: 95, 0x0064ae20: 116, 0x006525b0:
    446, 0x006a5060: 71, 0x0074f450: 56, 0x00781850: 268, 0x00781960: 31, 0x007f19e0: 98, 0x007f1a80: 45, 0x007f1b20:
    21, 0x007f1b40: 13, 0x007f1e00: 585, 0x007f20f0: 252, 0x007f2860: 148, 0x007f2f80: 69, 0x007f2fd0: 140, 0x007f3200:
    61, 0x007f3240: 10, 0x007f32f0: 38, 0x007f34e0: 82, 0x007f35a0: 351, 0x007f3820: 231, 0x007f3910: 512, 0x007f3b10:
    444, 0x007f3ed0: 169, 0x007f4440: 30, 0x007f4460: 82, 0x007f4570: 781, 0x007f4880: 1356, 0x007f4dd0: 438,
    0x007f4f90: 658, 0x007f5230: 473, 0x007f54c0: 158, 0x007f5860: 39, 0x007f5890: 139, 0x007f5920: 495, 0x007f5b10:
    187, 0x007f5be0: 173, 0x007f5c90: 578, 0x007f5f90: 158, 0x007f6240: 30, 0x007f6260: 127, 0x007f6d60: 889,
    0x007f70e0: 78, 0x007f7130: 667, 0x007f77a0: 111, 0x00809e10: 60, 0x00809f50: 122, 0x0080a110: 334, 0x0080a260: 75,
    0x0080a470: 65, 0x0080a5d0: 79, 0x0080a730: 315, 0x0080a980: 79, 0x0080a9d0: 83,
    0x00798250: 11, 0x00798490: 11, 0x007984a0: 11, 0x008b2510: 212}
ONLY = {int(x, 16) for x in os.environ.get('W2CN11_ONLY', '').split(',') if x}
T.SIZES = SIZES = {a: n for a, n in OWN.items() if not ONLY or a in ONLY}
T.TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
T.FRONTIER = {int(a, 16): int(n) for a, n in (x.split(':') for x in os.environ.get('W2CN11_FRONTIER', '').split(',') if x)}
T.LIGHT = set()
T.MORE = []

# frames aligned to 8 that have an exception record too: its three words are
# pushed below the aligned address before the locals
ALIGNED = set()
_frame = T.frame


def frame(mc, fn, last):
    n = _frame(mc, fn, last)
    return [n[0] + 12, n[1]] if fn in ALIGNED and isinstance(n, list) else n


T.frame = frame

# a step here can take more than the 4e9 instructions w2trn_cases.py allows
_emu = unicorn.Uc.emu_start
unicorn.Uc.emu_start = lambda uc, a, b, timeout=0, count=0: _emu(uc, a, b, timeout, 0 if count == 4_000_000_000 else count)


def main():
    save, steps = sys.argv[1], [int(a) for a in sys.argv[2].split(',')]
    stepd = os.path.join(gamevm.OUT, 'w2c', 'steps', save)
    outd = os.path.join(os.environ.get('W2CN11_OUT') or os.path.join(gamevm.OUT, 'w2cn11'), save + ''.join(sys.argv[3:]))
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
