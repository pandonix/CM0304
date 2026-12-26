"""W2C-BR: the original's calls of the functions of src/game/game-new-br.js and
of the ones of other files that got new branches from the new game (EDITED),
for src/test/game-new-br.test.js (docs/game-w2c.md, section 10). The recorder is
w2trn_cases.py's; the steps are of the samples of copy/game-oracle/w2c/steps;
the calls go to copy/game-oracle/w2cbr/SAMPLE. The functions nobody had ported
when this was written, called on those branches, are FRONTIER: their calls are
kept too and put in place of a port's.

    MallocLargeCache=0 heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2cbr_cases.py SAMPLE STEP,STEP,... [TAG]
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
    0x007d7030: 138, 0x008a9b60: 11, 0x008ab5e0: 15, 0x008ac1c0: 159,
    0x007b9c50: 117, 0x007bab30: 323, 0x0089e340: 44}
EDITED = {
    0x004252a0: 459, 0x00559810: 69, 0x005e7960: 2555, 0x005ed6a0: 214, 0x0060d050: 1195, 0x00615d60: 2090,
    0x0061edb0: 1156, 0x0062c070: 1516, 0x00659c20: 2794, 0x0065ae50: 1708, 0x006aaed0: 60, 0x006bae60: 15333,
    0x006c7790: 379, 0x006d6700: 1771, 0x0071c7a0: 240, 0x0075ce60: 245, 0x0075cfa0: 1025, 0x0075d3b0: 463,
    0x007680e0: 100, 0x0076bbc0: 112, 0x007990b0: 144, 0x007a80a0: 131, 0x007baf40: 146, 0x007d6390: 227,
    0x007d79c0: 310, 0x007d7dd0: 904, 0x007d8a20: 329, 0x007da4a0: 1311, 0x007dad20: 675, 0x007e2900: 383,
    0x007e2ba0: 1326, 0x007e4860: 219, 0x007e6550: 388, 0x007e67c0: 334, 0x007e8e20: 448, 0x007e93d0: 1391,
    0x007ed3e0: 550, 0x007ed610: 596, 0x007ed960: 275, 0x007f1d50: 175, 0x007f73d0: 962, 0x007f7810: 637,
    0x007fe2e0: 810, 0x007ff750: 968, 0x007ffd30: 324, 0x008017b0: 457, 0x00803630: 464, 0x00803840: 606,
    0x008042a0: 440, 0x008055d0: 2365, 0x0080b700: 308, 0x0080bce0: 408, 0x0080dcf0: 1218, 0x00811b40: 286,
    0x008184a0: 943, 0x0081dbe0: 254, 0x0081e730: 688, 0x0088f710: 1357, 0x008b37b0: 287, 0x008b3940: 633,
    0x008b41e0: 612, 0x008b5760: 878, 0x008b5ad0: 896, 0x008b9ac0: 49,
    0x006096f0: 1003, 0x006de250: 246, 0x00732280: 1057, 0x00796d00: 155, 0x0097c380: 878, 0x007a7150: 77, 0x007af180: 263,
    0x007d71c0: 555, 0x007f6190: 158, 0x0089e390: 243}
# not ported (batches N5, N9 to N12) -> stack arguments
FRONTIER = {
    0x008a79d0: 2, 0x00509110: 1, 0x00611990: 0, 0x0074f450: 0, 0x007b7ba0: 1, 0x007b89c0: 2, 0x007e16f0: 0, 0x007e1920: 1,
    0x007e19c0: 2, 0x007e1fc0: 6, 0x007e46a0: 4, 0x007e4780: 4, 0x007e4c10: 3, 0x007e8150: 8, 0x007e82d0: 0,
    0x007e8aa0: 6, 0x007e8fe0: 1, 0x007eb340: 2, 0x007f1a50: 3, 0x007f1e00: 3, 0x007f4880: 5, 0x007f4dd0: 5,
    0x007f4f90: 0, 0x007f7130: 6, 0x007f77a0: 5, 0x008026e0: 1, 0x00802990: 0, 0x0080a260: 2, 0x0080d210: 0,
    0x008152d0: 3, 0x00815370: 4, 0x00819ee0: 0, 0x0081b9a0: 1, 0x00822830: 0, 0x008b2510: 2, 0x008b4de0: 3,
    0x008b54b0: 3, 0x0097a4f0: 1, 0x00985720: 0}
T.SIZES = SIZES = {**OWN, **EDITED}
if os.environ.get('W2CBR_ONLY'):              # only the calls of these: addresses with commas
    T.SIZES = SIZES = {a: n for a, n in SIZES.items() if a in {int(x, 16) for x in os.environ['W2CBR_ONLY'].split(',')}}
T.TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
T.FRONTIER = FRONTIER
T.LIGHT = set()
T.MORE = []

# a day with matches takes more than the 4e9 instructions w2trn_cases.py allows
_emu = unicorn.Uc.emu_start
unicorn.Uc.emu_start = lambda uc, a, b, timeout=0, count=0: _emu(uc, a, b, timeout, 0 if count == 4_000_000_000 else count)


def main():
    save, steps = sys.argv[1], [int(a) for a in sys.argv[2].split(',')]
    stepd = os.path.join(gamevm.OUT, 'w2c', 'steps', save)
    outd = os.path.join(os.environ.get('W2CBR_OUT') or os.path.join(gamevm.OUT, 'w2cbr'), save + ''.join(sys.argv[3:]))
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
        if os.environ.get('W2CBR_ONLY'):      # and of those only the ones on new paths
            want = {a: {i: x for i, x in w.items() if x[0]} for a, w in want.items()}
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
