"""W2-M22: the original's calls of the functions of src/game/game-day-m22.js
(the draw of a cup and its odds, clauses, television, the set-up of a
match day, what a club makes of a player bought) and
of the earlier ports whose left-out blocks this stream put
in (EDITED), for src/test/game-day-m22.test.js (docs/game-day.md, section
57). The recorder is w2trn_cases.py's; the steps are the month recordings of
save 222 (222-m01 .. m04; copy/game-oracle/w2b/steps); the calls go to
copy/game-oracle/w2m22/SAVE.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2m22_cases.py SAVE STEP,STEP,...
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
    0x0041bc30: 128, 0x00420df0: 49, 0x00421580: 247, 0x00421800: 72, 0x00422980: 120, 0x00423330: 614, 0x00423680: 5509,
    0x0042eca0: 264, 0x00435980: 7, 0x004c6bd0: 110, 0x004ccbd0: 127, 0x004cd300: 31, 0x004cf0e0: 83, 0x004cf500: 5, 0x004cfc50:
    30, 0x004e77c0: 114, 0x0052ba30: 39, 0x0052ba60: 42, 0x0052e390: 167, 0x00551c60: 250, 0x00552b30: 37, 0x005553e0: 468,
    0x00555a40: 378, 0x00570a50: 12, 0x00573580: 591, 0x005737d0: 1031, 0x00573c00: 554, 0x005795b0: 202, 0x00579680: 186,
    0x00580130: 164, 0x005839a0: 131, 0x00583f90: 168, 0x005dc1b0: 5, 0x005ddc70: 383, 0x00607f50: 5, 0x00613990: 67, 0x006159d0:
    76, 0x00616a10: 48, 0x00617380: 298, 0x0061a2a0: 136, 0x0061c970: 619, 0x0061f690: 35, 0x0061f6c0: 711, 0x00620c30: 146,
    0x00622110: 706, 0x00624230: 342, 0x00627b80: 5, 0x00627ba0: 87, 0x00627c00: 30, 0x00627c20: 104, 0x00627c90: 5, 0x00627cb0:
    79, 0x00629650: 1691, 0x00629cf0: 1342, 0x0062c930: 226, 0x0062ca20: 226, 0x0062cb10: 226, 0x0062feb0: 177, 0x0062ff70: 145,
    0x00631680: 467, 0x00648e00: 5, 0x0064a460: 5, 0x0064af50: 80, 0x0064caf0: 30, 0x0064fc70: 216, 0x0065ec70: 78, 0x0065f6e0:
    241, 0x006798a0: 69, 0x0067aa20: 99, 0x006849b0: 1160, 0x00684ee0: 408, 0x00685440: 473, 0x0069c820: 554, 0x006a15d0: 619,
    0x006a6370: 100, 0x006a65b0: 37, 0x006a6b20: 215, 0x006a7060: 71, 0x006c7b90: 110, 0x006d09b0: 89, 0x006d8b50: 169,
    0x006dbf30: 62, 0x00725860: 158, 0x007259a0: 39, 0x00725a70: 158, 0x00725b70: 1745, 0x00752760: 45, 0x00755ab0: 37,
    0x0075c000: 69, 0x0075c230: 21, 0x0075dbe0: 315, 0x0075e360: 58, 0x00761c90: 57, 0x0076cf00: 170, 0x0076d0a0: 164, 0x0076d150:
    30, 0x0076d170: 11, 0x0076ddf0: 14, 0x00774d00: 94, 0x00774d60: 130, 0x00774df0: 183, 0x0079a830: 208, 0x0079a9e0: 81,
    0x0079aa80: 70, 0x0079adf0: 285, 0x007a8870: 152, 0x007af130: 65, 0x007b1b60: 39, 0x007b6240: 126, 0x007b62c0: 126,
    0x007bce60: 338, 0x007bd170: 33, 0x007c21a0: 1591, 0x007cedd0: 97, 0x007cfa30: 206, 0x007cff80: 128, 0x007d0010: 441,
    0x007dd740: 236, 0x007e06c0: 629, 0x007e0cf0: 318, 0x007e33c0: 101, 0x007e3430: 101, 0x007e92e0: 142, 0x007e9940: 601,
    0x007eba30: 1257, 0x007f4130: 169, 0x007f56c0: 158, 0x007f6190: 158, 0x007f73d0: 962, 0x007f7810: 637, 0x0088a130: 134,
    0x0088a930: 210, 0x008b8ea0: 260, 0x008b92b0: 514, 0x008bfb50: 76, 0x008bfba0: 83, 0x008c4fc0: 44, 0x008dabe0: 848, 0x00977310: 68, 0x009c6340: 82}
EDITED = {
    0x00428b70: 380, 0x0054b810: 127, 0x00584300: 55, 0x005e32e0: 1217, 0x005e7960: 2555, 0x0060d050: 1195, 0x00615b30: 422,
    0x006223e0: 213, 0x00622640: 232, 0x00625020: 291, 0x0063fe30: 1309, 0x00649480: 1116, 0x00664a20: 455, 0x00690be0: 725,
    0x006955f0: 3499, 0x006a1dc0: 354, 0x006a6a40: 220, 0x006a6d60: 289, 0x006a6e90: 116, 0x006c1a30: 134, 0x006c47f0: 419, 0x006c7910: 625, 0x006cee80: 346, 0x006cefe0: 306,
    0x006cf120: 722, 0x006dbf70: 723, 0x007141c0: 3262, 0x007155d0: 6343, 0x00723440: 459, 0x00755260: 103, 0x00757530: 249,
    0x00758cc0: 1633, 0x00769960: 1087, 0x0079ac50: 118, 0x007b31a0: 4700, 0x007bb6f0: 30, 0x007dddc0: 611, 0x007de3e0: 2269,
    0x007e04a0: 292, 0x00807c20: 569, 0x0080dcf0: 1218, 0x008b94c0: 187}
T.SIZES = SIZES = {**OWN, **EDITED}
T.TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
T.FRONTIER = {}
T.LIGHT = set()
T.MORE = []


def main():
    save, steps = sys.argv[1], [int(a) for a in sys.argv[2].split(',')]
    stepd = os.path.join(gamevm.OUT, 'w2b', 'steps', save)
    outd = os.path.join(gamevm.OUT, 'w2m22', save)
    os.makedirs(outd, exist_ok=True)
    out = {'cases': {}, 'edges': {}, 'counts': {}}
    seen, froms = {}, set()
    # an index already there is added to: the steps of one save in several runs
    old = os.path.join(outd, 'index.json')
    if os.path.exists(old):
        with open(old) as f:
            out = json.load(f)
        seen = {int(fn, 16): {tuple(int(x, 16) for x in e.split('-')) for e in l} for fn, l in out['edges'].items()}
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
