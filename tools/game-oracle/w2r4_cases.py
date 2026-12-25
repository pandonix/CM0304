"""W2b-REC4: the original's calls of the functions of src/game/game-day-r4.js
and of what the same days reach in other files (EDITED: the figures after a
match, a player who plays no more, a talk, a match's ground), for
src/test/game-day-r4.test.js (docs/game-day.md, section 64). The recorder is
w2trn_cases.py's; the steps are of the recordings of W2b-REC4
(copy/game-oracle/w2b/steps); the calls go to copy/game-oracle/w2r4/SAVE.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2r4_cases.py SAVE STEP,STEP,... [TAG]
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
OWN = {
    0x0056ee00: 267, 0x0056ef10: 374, 0x0056fc80: 150, 0x0056fea0: 28, 0x0057f960: 498, 0x0057fb60: 397, 0x00580050: 92,
    0x005800b0: 82, 0x00584ed0: 31, 0x0058bd40: 191, 0x0061e370: 57, 0x0061f240: 716, 0x00620040: 231, 0x00621e20: 363,
    0x006234c0: 388, 0x0062c7b0: 22, 0x0062c7d0: 22, 0x00648e10: 25, 0x00648e30: 5, 0x0064c3b0: 30, 0x0067aee0: 371,
    0x006d80d0: 414, 0x006d8c00: 516, 0x00751a90: 39, 0x00751ac0: 14, 0x0075f900: 611, 0x00790b00: 8, 0x0079a250: 53,
    0x0079a290: 53, 0x0079a540: 11, 0x007d70c0: 138, 0x007e4a70: 3, 0x007ee3c0: 290, 0x007ee740: 396, 0x007f1a50: 41,
    0x00811f10: 407, 0x008a1cb0: 98, 0x008a31b0: 225, 0x008a32a0: 19, 0x008a7540: 1155, 0x008b38d0: 102}
EDITED = {
    0x0041bcb0: 171, 0x0041c840: 211, 0x00422a00: 684, 0x00423680: 5509, 0x004252a0: 459, 0x004b76e0: 66, 0x0054f860: 141,
    0x00565cb0: 602, 0x00575cc0: 187, 0x00609120: 372, 0x00613a80: 91, 0x0061edb0: 1156, 0x0061f6c0: 711, 0x00622110: 706,
    0x00626470: 2446, 0x00628c60: 933, 0x00629340: 783, 0x00629650: 1691, 0x0062a750: 1679, 0x0062b480: 2076, 0x0062feb0: 177,
    0x00635ff0: 1092, 0x00636440: 1596, 0x00636df0: 2183, 0x00640790: 1846, 0x00640ed0: 3214, 0x006477e0: 4417, 0x00660d00: 2419,
    0x00685840: 366, 0x006ada80: 8500, 0x006ce540: 455, 0x006d6700: 1771, 0x006db8b0: 416, 0x0072e590: 1071, 0x00760630: 641,
    0x00765930: 285, 0x00779530: 2852, 0x00782590: 135, 0x007b7030: 270, 0x007cb240: 372, 0x007d9320: 1661, 0x007dab20: 493,
    0x007f1d50: 175, 0x007f89e0: 1840, 0x0080b700: 308, 0x0080dcf0: 1218, 0x00811460: 198, 0x00811b40: 286, 0x008184a0: 943,
    0x008b41e0: 612}
T.SIZES = SIZES = {**OWN, **EDITED}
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
    outd = os.path.join(gamevm.OUT, 'w2r4', save + ''.join(sys.argv[3:]))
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
