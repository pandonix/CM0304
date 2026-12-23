"""W2-MDX: the original's calls of the functions of src/game/game-day-mdx.js
(what a match day does after its matches: group tables, seeding, injuries,
the players due) and of the earlier ports whose left-out blocks this stream put
in (EDITED), for src/test/game-day-mdx.test.js (docs/game-day.md, section
55). The recorder is w2trn_cases.py's; the steps are the W2b samples' (copy/
game-oracle/w2b/steps); the calls go to copy/game-oracle/w2mdx/SAVE.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2mdx_cases.py SAVE STEP,STEP,...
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
    0x00401670: 3, 0x004018b0: 48, 0x00405e40: 71, 0x0040d3b0: 42, 0x0040f610: 56, 0x00410300: 19, 0x00413f50: 22, 0x00418480:
    1859, 0x00419a40: 2297, 0x004216c0: 72, 0x00421760: 72, 0x004217b0: 72, 0x00421850: 344, 0x00425470: 268, 0x0042a5e0: 47,
    0x004684b0: 71, 0x0046def0: 7, 0x0046df00: 12, 0x004ca3c0: 160, 0x00528490: 4, 0x0055d300: 212, 0x0055d3e0: 257, 0x0056c100:
    402, 0x0056c2a0: 293, 0x0056eaa0: 471, 0x0056ec80: 380, 0x00574600: 62, 0x005747b0: 17, 0x00578350: 73, 0x005852f0: 99,
    0x005ed580: 83, 0x00613a80: 91, 0x0061ffc0: 118, 0x00620130: 19, 0x00620150: 36, 0x00620bb0: 116, 0x006224c0: 236, 0x006225b0:
    132, 0x00622730: 144, 0x006278e0: 5, 0x00627900: 64, 0x00627a10: 5, 0x00627a30: 53, 0x0062a230: 751, 0x0062c790: 22,
    0x0062c7f0: 22, 0x0062e860: 2014, 0x0062f040: 594, 0x0062fcb0: 510, 0x00638110: 4795, 0x00643410: 1263, 0x00649180: 32,
    0x006492a0: 25, 0x00649f00: 65, 0x00654100: 372, 0x00654370: 120, 0x006556e0: 36, 0x0065e870: 12, 0x0065e8c0: 233, 0x0065ecc0:
    78, 0x0065ede0: 46, 0x0065f0b0: 28, 0x00660140: 288, 0x006602e0: 169, 0x00661680: 1221, 0x00662a80: 888, 0x00665e10: 5978,
    0x006682a0: 1196, 0x0066b9d0: 39, 0x0066edd0: 120, 0x0066efe0: 260, 0x00673fc0: 167, 0x006745d0: 157, 0x006748d0: 157,
    0x00675400: 994, 0x006757f0: 175, 0x00675a10: 342, 0x00676bc0: 30, 0x00676be0: 74, 0x00685840: 366, 0x00691ed0: 36,
    0x006b77a0: 141, 0x006b7cd0: 101, 0x006cacf0: 603, 0x006cceb0: 95, 0x006d2bb0: 120, 0x0071b630: 70, 0x0072e590: 1071,
    0x0074ec80: 13, 0x0074ec90: 13, 0x0074eca0: 23, 0x0074f170: 40, 0x0074fcc0: 75, 0x0075b950: 35, 0x0075ce60: 245, 0x0075cf70:
    40, 0x0075e880: 6, 0x0075fb70: 328, 0x00763680: 91, 0x00765810: 285, 0x00765930: 285, 0x00765a50: 285, 0x00765b70: 359,
    0x0076a060: 883, 0x0076a580: 122, 0x0076bfb0: 465, 0x0076d7b0: 7, 0x00785590: 6, 0x00785930: 131, 0x00790ad0: 8, 0x007935e0:
    25, 0x00796da0: 143, 0x0079b4d0: 35, 0x0079b500: 718, 0x0079b8e0: 24, 0x007a6220: 343, 0x007a6380: 386, 0x007a6630: 71,
    0x007a6db0: 852, 0x007b16a0: 36, 0x007b2120: 42, 0x007b4c00: 30, 0x007b4e00: 222, 0x007b9f80: 171, 0x007bd1c0: 535,
    0x007bd520: 119, 0x007c8650: 35, 0x007c87f0: 52, 0x007ca360: 113, 0x007cb160: 143, 0x007ce610: 7, 0x007d5730: 119, 0x007d57b0:
    157, 0x007d6030: 851, 0x007d6390: 227, 0x007d6e50: 187, 0x007d79c0: 310, 0x007d7dd0: 904, 0x007d8a20: 329, 0x007d90c0: 587,
    0x007da4a0: 1311, 0x007e0a20: 119, 0x007e0ae0: 127, 0x007e0c20: 87, 0x007e0e30: 10, 0x007e0fe0: 609, 0x007e1420: 19,
    0x007e20d0: 243, 0x007e22d0: 518, 0x007e2a80: 278, 0x007e3a20: 481, 0x007e4070: 648, 0x007e6910: 1115, 0x007e7a90: 616,
    0x007e8de0: 3, 0x007e9ea0: 2519, 0x007f1430: 487, 0x007f1790: 24, 0x007f1d50: 175, 0x007ff190: 53, 0x007ff580: 254,
    0x007ff680: 208, 0x007ff750: 968, 0x008005b0: 716, 0x00800890: 750, 0x00803840: 606, 0x008042a0: 440, 0x00804b60: 1081,
    0x0080b5a0: 264, 0x0080b840: 99, 0x0080bb60: 376, 0x0080bce0: 408, 0x0080d2c0: 482, 0x00810f80: 1179, 0x00811420: 63,
    0x00811670: 94, 0x00811b40: 286, 0x00812240: 31, 0x00814360: 1346, 0x008153d0: 82, 0x008171a0: 160, 0x008184a0: 943,
    0x00818850: 262, 0x00819840: 314, 0x0081ac40: 146, 0x0081ace0: 72, 0x0081bcf0: 198, 0x008b2680: 23, 0x008b26a0: 127,
    0x008b2720: 104, 0x008b2da0: 95, 0x008b3940: 633, 0x008b41e0: 612, 0x008b77b0: 70, 0x008b7800: 229, 0x008b7b50: 375,
    0x008b9ac0: 49, 0x00982870: 116}
EDITED = {
    0x00404d00: 32, 0x005e7960: 2555, 0x0060ae40: 2274, 0x0060d500: 2786, 0x00623ad0: 1881, 0x0066ba30: 734, 0x0066cf90: 405,
    0x006cf400: 1090, 0x0074de80: 2950, 0x0075dd20: 107, 0x007c97a0: 2885, 0x007cce40: 420, 0x008050c0: 273, 0x0080c220: 978,
    0x0080e380: 439}
T.SIZES = SIZES = {**OWN, **EDITED}
T.TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
T.FRONTIER = {0x00468630: 1}
T.LIGHT = set()
T.MORE = []


def main():
    save, steps = sys.argv[1], [int(a) for a in sys.argv[2].split(',')]
    stepd = os.path.join(gamevm.OUT, 'w2b', 'steps', save)
    outd = os.path.join(gamevm.OUT, 'w2mdx', save)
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
