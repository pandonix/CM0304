"""W2-D22: the original's calls of the functions of src/game/game-day-d22.js
(messages of offers, squad numbers, cards and bans, days away) and
of the earlier ports whose left-out blocks this stream put
in (EDITED), for src/test/game-day-d22.test.js (docs/game-day.md, section
56). The recorder is w2trn_cases.py's; the steps are the days 222 and 223
of save 222 (copy/game-oracle/w2b/steps); the calls go to copy/game-oracle/w2d22/SAVE.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2d22_cases.py SAVE STEP,STEP,...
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
    0x004064e0: 50, 0x00406520: 50, 0x00420f60: 17, 0x00422390: 1289, 0x0054f830: 43, 0x00557170: 255, 0x005584f0: 38, 0x00558520:
    397, 0x00581dc0: 169, 0x00583720: 218, 0x00583800: 261, 0x00583a30: 142, 0x0062b480: 2076, 0x00648c90: 5, 0x00648d50: 5,
    0x0064a790: 65, 0x006c7cf0: 282, 0x007288e0: 61, 0x00756ed0: 186, 0x007692b0: 116, 0x0076c920: 176, 0x00775530: 276,
    0x007828a0: 28, 0x007828c0: 47, 0x007828f0: 28, 0x00782910: 28, 0x00782d00: 219, 0x00783930: 193, 0x00796f80: 295, 0x007db4e0:
    183, 0x007db660: 21, 0x007db7a0: 138, 0x007dc310: 2180, 0x007f7ea0: 54, 0x007f82f0: 318, 0x007fabf0: 518, 0x0080be80: 142,
    0x0080d670: 548}
EDITED = {
    0x00455170: 82, 0x005e7960: 2555, 0x00614700: 3715, 0x00640790: 1846, 0x006955f0: 3499, 0x006abc30: 257, 0x006d3960: 824,
    0x006da090: 556, 0x00753760: 398, 0x007b2010: 263, 0x007b2290: 192, 0x007fb8a0: 1497, 0x00977a60: 187}
T.SIZES = SIZES = {**OWN, **EDITED}
T.TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
T.FRONTIER = {}
T.LIGHT = set()
T.MORE = []


def main():
    save, steps = sys.argv[1], [int(a) for a in sys.argv[2].split(',')]
    stepd = os.path.join(gamevm.OUT, 'w2b', 'steps', save)
    outd = os.path.join(gamevm.OUT, 'w2d22', save)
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
