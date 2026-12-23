"""W2-FIN: the original's calls of the functions of src/game/game-day-fin.js
(the clubs' month, the small ones of the same day) and of those of the other
files that had blocks left out before, for src/test/game-day-fin.test.js
(docs/game-day.md, section 53). The recorder is w2trn_cases.py's; the calls
go to copy/game-oracle/w2fin/SAVE. SAVE is one of the W2b samples
(copy/game-oracle/w2b/steps) or of w2steps.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2fin_cases.py SAVE STEP,STEP,...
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
    0x00432b00: 10, 0x00518060: 86, 0x00526620: 4, 0x005885d0: 402, 0x005d7d20: 39, 0x005e4520: 2821, 0x005e5a80:
    864, 0x005e7960: 2555, 0x006315f0: 32, 0x00633270: 104, 0x00633640: 108, 0x00635ff0: 1092, 0x00646480: 4960,
    0x006477e0: 4440, 0x00649c00: 8, 0x0065c480: 1629, 0x00677160: 30, 0x006a3270: 478, 0x006bfae0: 18, 0x006c47f0:
    419, 0x006ca520: 142, 0x006cdb60: 735, 0x006ce120: 853, 0x006d1dc0: 2499, 0x006d53e0: 534, 0x006d7270: 944,
    0x006d9be0: 864, 0x00719c40: 200, 0x00724ee0: 312, 0x00752630: 105, 0x00754f30: 28, 0x00756f90: 281, 0x0077a060:
    31, 0x0077a120: 31, 0x0077a140: 31, 0x0077a160: 31, 0x0077a180: 31, 0x0077a1a0: 31, 0x0077a1c0: 31, 0x0077a210:
    31, 0x0077a230: 31, 0x0077a250: 31, 0x0077a270: 31, 0x0077a2b0: 31, 0x0077a2d0: 31, 0x0077a310: 31, 0x0077c030:
    43, 0x0077c060: 38, 0x0077c090: 36, 0x0077c0c0: 582, 0x00780160: 151, 0x00780200: 160, 0x007802a0: 1070,
    0x007814f0: 603, 0x007b5760: 83, 0x007cda50: 798, 0x007d3b70: 36, 0x007d9ec0: 155, 0x007dab20: 500, 0x00807e60:
    73, 0x00808560: 329}
T.SIZES = SIZES
T.TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
T.FRONTIER = {}
T.LIGHT = set()
T.MORE = []


def main():
    save, steps = sys.argv[1], [int(a) for a in sys.argv[2].split(',')]
    stepd = os.path.join(gamevm.OUT, 'w2b', 'steps', save)
    if not os.path.isdir(stepd):
        stepd = os.path.join(gamevm.OUT, 'w2steps', save)
    outd = os.path.join(gamevm.OUT, 'w2fin', save)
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
