"""W2-QKM: the original's calls of the functions of src/game/game-day-qkm.js
(the computer picks a line-up; what a match on no screen leaves behind), for
src/test/game-day-qkm.test.js (docs/game-day.md, section 51). The recorder is
w2trn_cases.py's, with this stream's functions; the calls go to
copy/game-oracle/w2qkm/SAVE.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2qkm_cases.py SAVE STEP,STEP,...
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
SIZES = {
    0x00401650: 5, 0x00421710: 72, 0x004222b0: 82, 0x00422320: 82, 0x00428000: 27, 0x00428040: 22, 0x00428060: 22, 0x00428080: 22,
    0x004280c0: 22, 0x004280e0: 22, 0x00428100: 22, 0x00428600: 87, 0x00428660: 1246, 0x00428cf0: 76, 0x004ca340: 56,
    0x005abc80: 69, 0x005db120: 1554, 0x005e2380: 1929, 0x005e38e0: 1244, 0x005ed6a0: 214, 0x00608210: 14, 0x00608220: 14,
    0x00608230: 825, 0x00609100: 17, 0x0060fa40: 262, 0x00614700: 3715, 0x00615cf0: 111, 0x006165e0: 59, 0x00616620: 59,
    0x00616660: 59, 0x00617680: 75, 0x00617cd0: 1128, 0x00619c90: 167, 0x0061acc0: 1723, 0x0062a750: 1679, 0x0062ade0: 1308,
    0x00640ed0: 3214, 0x00654fa0: 1358, 0x0066df80: 384, 0x0066f330: 115, 0x00673870: 1857, 0x00674530: 158, 0x006ada80: 8500,
    0x0072a180: 410, 0x0072a430: 12, 0x0072a470: 12, 0x0072a480: 12, 0x0072a490: 12, 0x0072a680: 15, 0x0072a690: 15,
    0x0072a6a0: 15, 0x0072a6b0: 15, 0x0072a6c0: 15, 0x0072a6d0: 15, 0x0072a6e0: 15, 0x0072a6f0: 15, 0x0072a700: 15,
    0x0072a710: 15, 0x0072a720: 15, 0x0072a730: 15, 0x0072a740: 15, 0x0072a750: 15, 0x0072a760: 15, 0x0072a770: 15,
    0x0072a780: 15, 0x0072a790: 15, 0x0072a7a0: 15, 0x0072a7b0: 15, 0x0072a7d0: 15, 0x0072a7e0: 15, 0x0072a7f0: 15,
    0x0072a800: 15, 0x0072a810: 15, 0x0072a820: 15, 0x0072a830: 15, 0x0072a840: 15, 0x0072a850: 15, 0x0072a860: 15,
    0x0072a870: 15, 0x0072a880: 15, 0x0072a890: 15, 0x0072a8b0: 15, 0x0072a8c0: 15, 0x0072a8d0: 15, 0x0072a8e0: 15,
    0x0072a8f0: 15, 0x0072a900: 15, 0x0072a910: 15, 0x0072a920: 15, 0x0072a930: 15, 0x0072a940: 15, 0x0072a950: 15,
    0x0072a960: 15, 0x0072a970: 15, 0x0072a980: 15, 0x0072a990: 15, 0x0072a9b0: 15, 0x0072a9c0: 15, 0x0072a9d0: 15,
    0x0072a9e0: 15, 0x0074f750: 619, 0x00754f50: 33, 0x007692a0: 15, 0x0076a430: 39, 0x0076a4a0: 41, 0x00776420: 543,
    0x0077a100: 31, 0x0077a290: 31, 0x007852a0: 23, 0x00789c80: 153, 0x00795ed0: 19, 0x007b1c20: 235, 0x007b30f0: 1,
    0x007b60b0: 73, 0x007b63c0: 164, 0x007b6470: 85, 0x007b7690: 62, 0x007ca970: 77, 0x007ca9c0: 77, 0x007caa60: 77,
    0x007caab0: 77, 0x007cab00: 77, 0x007ce230: 114, 0x007ce490: 27, 0x007d5850: 58, 0x007d6f10: 274, 0x007d8160: 132,
    0x007d88b0: 158, 0x007d9df0: 30, 0x007d9e10: 158, 0x007da9c0: 339, 0x007db240: 80, 0x007db830: 247, 0x007e4b70: 3,
    0x007f8690: 836, 0x007f9ec0: 169, 0x007fb8a0: 1497, 0x007fbe80: 406, 0x007fc490: 332, 0x007fc6a0: 261, 0x007fccb0: 28,
    0x0080c710: 1269, 0x008c5680: 169, 0x008cd550: 11, 0x008cd830: 138, 0x008cd8e0: 30, 0x008cd920: 30, 0x008cd940: 11,
    0x008d2650: 59, 0x008e2e90: 169, 0x008e2f40: 169, 0x008e8d60: 166, 0x008e8e10: 158, 0x008e8ff0: 158, 0x008e9330: 226,
    0x008e9420: 30, 0x008f4540: 38, 0x008f4680: 93, 0x00901b60: 30, 0x00901b80: 60, 0x00907210: 1280, 0x0095ceb0: 30,
    0x0095ced0: 11, 0x00964530: 169, 0x00964670: 30, 0x00964690: 111, 0x009652c0: 166, 0x00965470: 135, 0x00965500: 30,
    0x00968f30: 3122, 0x0096af40: 3450, 0x0096f380: 7958, 0x009827a0: 17, 0x00982d70: 5, 0x009d0a50: 133, 0x007fcf30: 491}
T.SIZES = SIZES
T.TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
# functions of W2-CLB that these call -> stack arguments: kept with their
# states, so that the test can put them in
T.FRONTIER = {0x005d1de0: 1, 0x006cf400: 1, 0x007cba20: 1}
T.LIGHT = set()
T.MORE = []


def main():
    save, steps = sys.argv[1], [int(a) for a in sys.argv[2].split(',')]
    stepd = os.path.join(gamevm.OUT, 'w2steps', save)
    outd = os.path.join(gamevm.OUT, 'w2qkm', save)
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
