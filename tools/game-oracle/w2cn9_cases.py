r"""W2C-N9: the original's calls of the functions of src/game/game-new-n9.js
(the new game's rule core and the building of the league stages), for
src/test/game-new-n9.test.js (docs/game-w2c.md, section 9). The recorder is
w2trn_cases.py's; the steps are of the new game's recordings (w2c_steps.py,
copy/game-oracle/w2c/steps); the calls go to copy/game-oracle/w2cn9/SAMPLE.

    heavy.sh env MallocLargeCache=0 copy/venv-oracle/bin/python -I \
        tools/game-oracle/w2cn9_cases.py SAMPLE STEP,STEP,... [TAG]
(a TAG goes behind SAMPLE in the folder's name: another part of the same sample)
W2CN9_ONLY=address,...: only these functions; W2CN9_FRONTIER=address:args,...: functions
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
    0x004041b0: 50, 0x004357a0: 4, 0x0066dc40: 15, 0x0066dc50: 8, 0x0066dc60: 103, 0x0066dcd0: 16, 0x0073b610: 43,
    0x0086a3e0: 55, 0x00729440: 298,
    0x0074f490: 131, 0x0075db70: 53, 0x0075e150: 143, 0x007a2050: 58, 0x007a6590: 41, 0x007a71e0: 220, 0x007a8400: 130,
    0x007aa2d0: 547, 0x007b1a80: 105, 0x007b2210: 117, 0x007b6d30: 314, 0x007b7ba0: 29, 0x007b89c0: 79, 0x007b8e30: 76,
    0x007b8e80: 555, 0x007cdd70: 486, 0x007cfc90: 749, 0x007dbdc0: 431, 0x007dd290: 117, 0x007dd540: 101, 0x007df790:
    675, 0x007e0c80: 110, 0x007e16f0: 54, 0x007e1860: 185, 0x007e1920: 48, 0x007e19c0: 77, 0x007e1fc0: 101, 0x007e3140:
    221, 0x007e3570: 73, 0x007e4600: 159, 0x007e46a0: 215, 0x007e4780: 213, 0x007e4c10: 68, 0x007e4e50: 63, 0x007e6510:
    61, 0x007e8150: 384, 0x007e82d0: 1670, 0x007e8aa0: 301, 0x007e8fe0: 100, 0x007ea8d0: 646, 0x007eb340: 1149,
    0x007ecc60: 565, 0x007fab00: 5, 0x007fff10: 122, 0x007fff90: 228, 0x008222e0: 170, 0x00822420: 170,
    0x00822510: 31, 0x00822530: 14, 0x00822680: 164, 0x00822730: 164, 0x00822830: 85, 0x008a1bd0: 144, 0x008b4d70: 102,
    0x008b4de0: 938, 0x008b5190: 538, 0x008b53b0: 255, 0x008b54b0: 144, 0x008b5540: 52, 0x008b7380: 34, 0x008b7610: 41,
    0x00977360: 56, 0x009773a0: 57, 0x0097a4f0: 277, 0x0097ab60: 50, 0x0097bc80: 24, 0x00982f70: 25, 0x00983080: 25,
    0x009830a0: 25, 0x00983100: 25, 0x009831e0: 14, 0x00983460: 94, 0x009834c0: 97, 0x00983a50: 14, 0x00983d40: 26,
    0x00985720: 14}
ONLY = {int(x, 16) for x in os.environ.get('W2CN9_ONLY', '').split(',') if x}
T.SIZES = SIZES = {a: n for a, n in OWN.items() if not ONLY or a in ONLY}
T.TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
T.FRONTIER = {int(a, 16): int(n) for a, n in (x.split(':') for x in os.environ.get('W2CN9_FRONTIER', '').split(',') if x)}
T.LIGHT = set()
T.MORE = []

# frames aligned to 8 that have an exception record too: its three words are
# pushed below the aligned address before the locals
ALIGNED = {0x007ea8d0, 0x007eb340}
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
    outd = os.path.join(gamevm.OUT, 'w2cn9', save + ''.join(sys.argv[3:]))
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
