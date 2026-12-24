"""W2-S07: the original's calls of the functions of src/game/game-day-s07.js
(the squad numbers of a set day, a cup stage made and drawn on its day, the
board's word to the press, a player's marks after a season) and of the earlier
ports whose left-out blocks this stream put in (EDITED), for
src/test/game-day-s07.test.js (docs/game-day.md, section 59). The recorder is
w2trn_cases.py's; the steps are of the recordings 2007-205-m01, 222-m02, 222-m04
(copy/game-oracle/w2b/steps); the calls go to copy/game-oracle/w2s07/SAVE.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2s07_cases.py SAVE STEP,STEP,...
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
    0x00401620: 5, 0x00421550: 5, 0x0042eca0: 264, 0x0046de80: 15, 0x00549ef0: 201, 0x0054db90: 26, 0x0054f3f0: 80, 0x0054f6a0:
    22, 0x00555a40: 378, 0x0055c220: 31, 0x0055d280: 124, 0x0055ead0: 57, 0x0055f130: 38, 0x0055f2d0: 31, 0x0055f800: 38,
    0x0055fb10: 55, 0x0055fd30: 120, 0x005d5dc0: 60, 0x005d5fd0: 17, 0x005d6070: 843, 0x005e37b0: 61, 0x005e37f0: 28, 0x00608050:
    5, 0x00608840: 2229, 0x00611920: 42, 0x00611960: 25, 0x00611d00: 140, 0x006129c0: 116, 0x006132d0: 206, 0x006133a0: 90,
    0x00614160: 179, 0x00615d60: 2090, 0x0062c070: 1516, 0x00648b80: 5, 0x006498e0: 787, 0x00650040: 122, 0x006500c0: 62,
    0x00659030: 881, 0x0065dc50: 61, 0x00660b60: 44, 0x00679e40: 65, 0x0067d5e0: 2232, 0x006b54e0: 1104, 0x006b5c20: 61,
    0x006b5c60: 61, 0x006b6380: 331, 0x006b64d0: 47, 0x006ba080: 182, 0x006ba820: 440, 0x006bae60: 15333, 0x006d0e90: 7,
    0x0071eb70: 106, 0x0071ebe0: 106, 0x0071eec0: 25, 0x00722e30: 65, 0x0072e3f0: 25, 0x0074eac0: 199, 0x0074f1d0: 54, 0x0075ed20:
    42, 0x0075ed50: 30, 0x00761d10: 57, 0x0076d6a0: 8, 0x0076de10: 14, 0x0076de60: 14, 0x007852c0: 10, 0x007852d0: 10, 0x0079b440:
    43, 0x0079cf40: 157, 0x007a7150: 77, 0x007b4400: 506, 0x007b5170: 100, 0x007b5470: 328, 0x007b5ae0: 148, 0x007b5cb0: 325,
    0x007b5f60: 332, 0x007b7600: 141, 0x007b7ca0: 79, 0x007b8360: 438, 0x007b85f0: 73, 0x007b8c90: 5, 0x007b8cd0: 4, 0x007b98b0:
    693, 0x007b9b70: 218, 0x007b9e10: 355, 0x007bc4b0: 95, 0x007bc880: 64, 0x007bd150: 23, 0x007bd430: 227, 0x007bf3c0: 184,
    0x007c14d0: 54, 0x007c1db0: 156, 0x007c3ee0: 50, 0x007c43b0: 904, 0x007c53c0: 171, 0x007c7b00: 389, 0x007d3bd0: 142,
    0x007d7770: 579, 0x007db5a0: 183, 0x007dd150: 305, 0x007e16e0: 15, 0x007ebf20: 426, 0x007ff0f0: 32, 0x007ff2a0: 98,
    0x007ffc90: 75, 0x008017b0: 457, 0x0080edc0: 55, 0x0080ee00: 81, 0x0080fb60: 19, 0x00810010: 421, 0x00810be0: 190, 0x00810cf0:
    92, 0x00811460: 198, 0x008131a0: 3173, 0x00815cd0: 101, 0x00815e00: 124, 0x0081ada0: 92, 0x00820170: 102, 0x00895aa0: 160,
    0x008a3ad0: 19, 0x008a57a0: 965, 0x008b3330: 109, 0x008b37b0: 287, 0x008b5ee0: 33, 0x008b79d0: 190}
EDITED = {
    0x00587cd0: 413, 0x005d8670: 2276, 0x00614700: 3715, 0x0063e140: 366, 0x00640790: 1846, 0x00645ec0: 1472, 0x006955f0: 3499,
    0x006ab6e0: 768, 0x006b11b0: 384, 0x006b2ef0: 1190, 0x0076bc30: 97, 0x007c4780: 572, 0x007c50a0: 168, 0x007d2c90: 1245,
    0x007d8a20: 329, 0x00811420: 63, 0x00812240: 31, 0x00814360: 1346, 0x00816940: 2142, 0x008b41e0: 612}
T.SIZES = SIZES = {**OWN, **EDITED}
T.TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
T.FRONTIER = {}
T.LIGHT = set()
T.MORE = []


def main():
    save, steps = sys.argv[1], [int(a) for a in sys.argv[2].split(',')]
    stepd = os.path.join(gamevm.OUT, 'w2b', 'steps', save)
    outd = os.path.join(gamevm.OUT, 'w2s07', save)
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
