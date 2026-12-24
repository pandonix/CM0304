"""W2-TRE: the original's calls of the functions of src/game/game-day-tre.js
(new players of the regeneration, the matches of a group stage, a division's
season after a match) and of the one earlier port whose left-out block this
stream put in (EDITED), for src/test/game-day-tre.test.js (docs/game-day.md,
section 58). The recorder is w2trn_cases.py's; the steps are the W2b
samples' (copy/game-oracle/w2b/steps); the calls go to copy/game-oracle/w2tre/SAVE.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2tre_cases.py SAVE STEP,STEP,...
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
    0x00461360: 33, 0x0046de90: 14, 0x0046deb0: 17, 0x004c7560: 30, 0x004f6860: 8, 0x005519a0: 189, 0x00551a60: 273, 0x00578110:
    207, 0x005784a0: 1023, 0x005d5d80: 61, 0x005d9040: 169, 0x005e9c60: 37, 0x006256d0: 3398, 0x00628c60: 933, 0x0062c760: 48,
    0x00636df0: 2183, 0x00648aa0: 81, 0x0064c4b0: 79, 0x00654610: 92, 0x00654670: 92, 0x0065b500: 374, 0x0065b680: 182,
    0x0065db50: 61, 0x0065db90: 61, 0x0065dbd0: 61, 0x0065dc10: 61, 0x0065dc90: 61, 0x0065dcd0: 61, 0x0065dd10: 52, 0x0065dd50:
    52, 0x0065dd90: 52, 0x0065ddd0: 52, 0x0065de10: 52, 0x0065de50: 52, 0x0065df10: 52, 0x0065df50: 52, 0x0065dfb0: 58,
    0x0065e9d0: 670, 0x0065ee10: 35, 0x0065ee50: 580, 0x00660b90: 50, 0x006649a0: 50, 0x006649e0: 50, 0x00664df0: 410, 0x00665110:
    3249, 0x00668750: 8142, 0x0066bd10: 226, 0x006cbba0: 395, 0x00722110: 24, 0x00724d70: 72, 0x00728f70: 1226, 0x0072ca90: 22,
    0x0072e3d0: 25, 0x00752790: 42, 0x00754060: 122, 0x00754470: 230, 0x00757180: 201, 0x0075bac0: 71, 0x00760c50: 506,
    0x00762820: 55, 0x00762860: 32, 0x00767540: 2649, 0x0076bf70: 57, 0x0076d550: 8, 0x0076d6d0: 47, 0x0076e7e0: 47, 0x0076e810:
    47, 0x0076e840: 47, 0x0076e870: 47, 0x0076e8a0: 47, 0x00783490: 28, 0x00783670: 68, 0x007836c0: 74, 0x00783710: 53,
    0x00785ba0: 70, 0x00785c10: 848, 0x00785f60: 360, 0x0078f650: 594, 0x00790940: 14, 0x007982e0: 11, 0x00798320: 11, 0x00798850:
    936, 0x00799b60: 330, 0x00799ee0: 223, 0x007b17a0: 62, 0x007b1b90: 43, 0x007b7c20: 120, 0x007b8c60: 17, 0x007b9cd0: 112,
    0x007bb710: 25, 0x007bd040: 93, 0x007c4780: 572, 0x007c50a0: 168, 0x007c5470: 9864, 0x007c8870: 27, 0x007cb630: 20,
    0x007e0e50: 134, 0x007e3d40: 68, 0x007e7190: 2291, 0x007ec0e0: 343, 0x007ec360: 1027, 0x007faff0: 318, 0x007fed20: 40,
    0x007ff310: 64, 0x00800580: 45, 0x00802530: 423, 0x0080e9e0: 43, 0x0080f090: 1095, 0x008101c0: 232, 0x00810aa0: 305,
    0x00811630: 3, 0x00814000: 860, 0x008149e0: 2229, 0x00816940: 2142, 0x0081e6c0: 111, 0x008a1550: 140, 0x008b5f10: 16,
    0x008b5f20: 16, 0x008b89d0: 476, 0x008b8bb0: 166, 0x008b8fb0: 635}
EDITED = {
    0x00404d40: 1365, 0x004052a0: 535, 0x0041c5c0: 630, 0x005d1de0: 506, 0x005db120: 1554, 0x00614700: 3715, 0x00617cd0: 1128,
    0x0062a750: 1679, 0x00640ed0: 3214, 0x00654fa0: 1358, 0x006ada80: 8500, 0x00732130: 258, 0x007b6470: 85, 0x007e9ea0: 2519,
    0x007fbe80: 406, 0x0080c710: 1269}
T.SIZES = SIZES = {**OWN, **EDITED}
T.TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
T.FRONTIER = {}
T.LIGHT = set()
T.MORE = []


def main():
    save, steps = sys.argv[1], [int(a) for a in sys.argv[2].split(',')]
    stepd = os.path.join(gamevm.OUT, 'w2b', 'steps', save)
    outd = os.path.join(gamevm.OUT, 'w2tre', save)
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
