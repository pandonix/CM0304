"""W2-S09: the original's calls of the functions of src/game/game-day-s09.js
(the competitions of a new season set up), for
src/test/game-day-s09.test.js (docs/game-day.md, section 61). The recorder is
w2trn_cases.py's; the steps are of the recordings 222-m04 and 222-m05-r1
(copy/game-oracle/w2b/steps); the calls go to copy/game-oracle/w2s09/SAVE.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2s09_cases.py SAVE STEP,STEP,... [TAG]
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
T.SIZES = SIZES = {
    0x00466f40: 264, 0x004c9d00: 60, 0x0054f200: 117, 0x0054f5b0: 113, 0x00551b80: 214, 0x0057fcf0: 127, 0x0057fd70: 194,
    0x0061e530: 58, 0x0062c070: 1516, 0x00648b50: 5, 0x0064a130: 5, 0x0064bc90: 5, 0x0064bcd0: 86, 0x00651ce0: 82,
    0x00651f90: 412, 0x007a6d70: 63, 0x007b4ae0: 256, 0x007b8520: 91, 0x007baf40: 146, 0x007bb360: 112, 0x007bd1a0: 32,
    0x007c1510: 50, 0x007e06b0: 15, 0x007e0960: 100, 0x007e1540: 35, 0x007e1e20: 194, 0x007e2030: 23, 0x007e2050: 109,
    0x007e2900: 383, 0x007e2ba0: 1326, 0x007e4860: 219, 0x007e4c60: 78, 0x007e4d60: 68, 0x007e4e00: 68, 0x007e6280: 203,
    0x007e6550: 388, 0x007e66e0: 214, 0x007e67c0: 334, 0x007e8d10: 201, 0x007e8e20: 448, 0x007e93d0: 1391, 0x007eb7c0: 169,
    0x007eb870: 170, 0x007ec770: 158, 0x007ec810: 164, 0x007ecb70: 208, 0x007ecef0: 158, 0x007ed030: 279, 0x007ed3e0: 550,
    0x007ed610: 596, 0x007ed960: 275, 0x007f1660: 42, 0x007ff110: 126, 0x00800080: 1270, 0x00801980: 581, 0x008055d0: 2365,
    0x00810620: 294, 0x00811600: 3, 0x00818f30: 22, 0x00818f50: 24, 0x00818f90: 37, 0x00819080: 409, 0x0081a090: 2203,
    0x0081d3d0: 170, 0x0081dbe0: 254, 0x0081e730: 688, 0x0081e9f0: 30, 0x0081ea10: 164, 0x0081eac0: 39, 0x0081eba0: 796,
    0x008b2e00: 61, 0x008b4d40: 35, 0x008b56b0: 132, 0x008b5760: 878, 0x008b5ad0: 896, 0x008b61e0: 47, 0x008b6210: 68,
    0x008b6260: 608, 0x008b7520: 50, 0x008b75a0: 55, 0x008b7710: 26, 0x0097b350: 347, 0x0097ef40: 90, 0x00982910: 98,
    0x00989680: 5100, 0x0098b2c0: 164}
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
    outd = os.path.join(gamevm.OUT, 'w2s09', save + ''.join(sys.argv[3:]))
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
