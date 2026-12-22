"""W2-SLT: the original's calls of the functions of src/game/game-day-slt.js
(the second half of 0069de10 and what it runs), and of the functions of other
files that got a branch with it, for src/test/game-day-slt.test.js
(docs/game-day.md, section 46). The recorder is w2trn_cases.py's, with this
stream's functions; the calls go to copy/game-oracle/w2slt/SAVE.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2slt_cases.py SAVE STEP,STEP,...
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
    0x0069de10: 14193,
    0x004018e0: 20, 0x0064f8d0: 187, 0x00678000: 410, 0x006785c0: 164, 0x006786f0: 282, 0x00678f40: 70, 0x006798f0: 297,
    0x0067a040: 339, 0x0067a440: 355, 0x0067c630: 3248, 0x0067e5c0: 368, 0x0068f320: 3414, 0x00690190: 2636,
    0x00690be0: 725, 0x00691b20: 167, 0x00691bd0: 717, 0x00697b00: 6966, 0x00699760: 2135, 0x00699fe0: 1324,
    0x006c6920: 96, 0x006d93d0: 2060, 0x006db2c0: 135, 0x00713a50: 38, 0x0071a030: 220, 0x00753250: 76, 0x00756710: 983,
    0x00756c30: 126, 0x00756cb0: 112, 0x00756d20: 116, 0x00756e50: 126, 0x0075ef80: 85, 0x0075f300: 44, 0x0075f530: 84, 0x0076dae0: 14, 0x00769350: 17,
    0x0076bec0: 14, 0x007722a0: 55, 0x007722e0: 55, 0x00782c60: 44, 0x00782c90: 53, 0x00782cd0: 44, 0x00790be0: 1006,
    0x0079a4f0: 14, 0x007ca920: 77, 0x007f8430: 88, 0x007f9f70: 456, 0x008092f0: 266,
    # with a branch of this stream's in another file
    0x00609ae0: 4895, 0x006c0e30: 957, 0x007155d0: 6343, 0x007723d0: 195, 0x007724a0: 99, 0x007fc850: 906,
    0x0064fed0: 253, 0x00723970: 785}
T.SIZES = SIZES
T.TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
# functions not ported -> stack arguments
T.FRONTIER = {0x006d7270: 2}
T.LIGHT = set()
T.MORE = []


def main():
    save, steps = sys.argv[1], [int(a) for a in sys.argv[2].split(',')]
    stepd = os.path.join(gamevm.OUT, 'w2steps', save)
    outd = os.path.join(gamevm.OUT, 'w2slt', save)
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
