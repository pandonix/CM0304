"""W2-TR2: the original's calls of the functions of src/game/game-day-tr2.js
(a contract signed, a player's own terms, a move kept for a later day, the
news of them) and of the earlier ports whose left-out blocks this stream put
in (EDITED), for src/test/game-day-tr2.test.js (docs/game-day.md, section
54). The recorder is w2trn_cases.py's; the steps are the W2b samples' (copy/
game-oracle/w2b/steps); the calls go to copy/game-oracle/w2tr2/SAVE.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2tr2_cases.py SAVE STEP,STEP,...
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
OWN = {
    0x00404d00: 32, 0x00468630: 105, 0x00526620: 4, 0x00554cc0: 51, 0x00554f10: 1146, 0x00583250: 107, 0x00584510: 158,
    0x00584890: 257, 0x00585b20: 79, 0x005889a0: 287, 0x0058be00: 243, 0x00648cd0: 5, 0x00648da0: 40, 0x00648f80: 36, 0x0064c380:
    3, 0x0064c390: 5, 0x0064c3d0: 83, 0x00650100: 193, 0x00676f30: 174, 0x006a6450: 337, 0x006a98d0: 60, 0x006aa090: 69,
    0x006ac3a0: 113, 0x006bfb00: 52, 0x006c2bd0: 116, 0x006c2c80: 50, 0x006c3fc0: 419, 0x006c4170: 340, 0x006c7c90: 94,
    0x006d13f0: 195, 0x006d1640: 854, 0x00760e50: 1955, 0x00761e40: 8, 0x007628e0: 35, 0x007696a0: 432, 0x0076db40: 14,
    0x0078ddf0: 60, 0x00796770: 30, 0x00796790: 7, 0x007e37a0: 470, 0x008084f0: 97, 0x00822390: 132}
EDITED = {
    0x005d8670: 2276, 0x006955f0: 3499, 0x006ab9e0: 583, 0x006ca200: 637, 0x006d4ab0: 2315, 0x006d7270: 944, 0x006d9f40: 335,
    0x006db410: 819, 0x006dba70: 1212, 0x007141c0: 3262, 0x007155d0: 6343, 0x00716ef0: 5034, 0x00807c20: 569, 0x0098af30: 106}
T.SIZES = SIZES = {**OWN, **EDITED}
T.TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
T.FRONTIER = {}
T.LIGHT = set()
T.MORE = []


def main():
    save, steps = sys.argv[1], [int(a) for a in sys.argv[2].split(',')]
    stepd = os.path.join(gamevm.OUT, 'w2b', 'steps', save)
    outd = os.path.join(gamevm.OUT, 'w2tr2', save)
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
