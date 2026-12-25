"""W2-S10: the original's calls of the functions of src/game/game-day-s10.js
(the last day of the season and the places the monthly samples stopped at)
and of the earlier ports whose left-out blocks this stream put in (EDITED;
eleven of W2-S08 that had no recorded call are among them), for
src/test/game-day-s10.test.js (docs/game-day.md, section 62). The recorder is
w2trn_cases.py's; the steps are of the monthly recordings of saves 222 and
2007-205 (copy/game-oracle/w2b/steps); the calls go to copy/game-oracle/w2s10/SAVE.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2s10_cases.py SAVE STEP,STEP,... [TAG]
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
    0x00401300: 20, 0x00401320: 27, 0x00401340: 17, 0x00402340: 19, 0x004025b0: 25, 0x004054c0: 640, 0x00409380: 18,
    0x004348d0: 168, 0x004349a0: 163, 0x004368c0: 55, 0x00449890: 21, 0x00457280: 260, 0x00457ec0: 102,
    0x004613d0: 41, 0x004c1950: 53, 0x004c4690: 30, 0x00524040: 157, 0x0054f280: 178, 0x0054f5b0: 113,
    0x00550c90: 272, 0x00559810: 69, 0x0055a200: 168, 0x00565cb0: 602, 0x00565f10: 512, 0x0056b910: 109,
    0x0056b980: 98, 0x005d20d0: 441, 0x005d30f0: 341, 0x005d3250: 517, 0x005d4bf0: 39, 0x0061e3c0: 22, 0x0061e3f0: 75,
    0x0061e440: 5, 0x00620200: 57, 0x00620360: 120, 0x006236a0: 1058, 0x0064a5d0: 5, 0x0064ce50: 5, 0x0064f240: 88,
    0x00650290: 1023, 0x0065f0d0: 30, 0x0065f0f0: 14, 0x006aff90: 781, 0x0071d620: 69, 0x00722070: 24,
    0x0074be60: 475, 0x0074c060: 164, 0x0074c6d0: 1074, 0x0074d670: 235, 0x007506c0: 41, 0x007526c0: 56,
    0x007545e0: 138, 0x0076a410: 25, 0x00774b20: 112, 0x00774b90: 123, 0x00782590: 135, 0x00787fa0: 39,
    0x00797a20: 70, 0x0079ad80: 103, 0x007a80a0: 131, 0x007b49f0: 75, 0x007b5aa0: 63, 0x007b5e00: 339,
    0x007b7030: 270, 0x007bac80: 693, 0x007bb860: 22, 0x007bc840: 18, 0x007bf2f0: 201, 0x007c1fb0: 485,
    0x007c3b50: 87, 0x007c4380: 39, 0x007caa10: 77, 0x007dd8d0: 19, 0x007de030: 519, 0x007f18a0: 305, 0x007fd6b0: 188,
    0x007ff060: 31, 0x00802220: 769, 0x00803820: 24, 0x00804030: 472, 0x0080ee60: 222, 0x0080ef80: 166, 0x008115d0: 3,
    0x00815e80: 73, 0x0089c0b0: 30, 0x0089e390: 243, 0x008b2e00: 61, 0x008c5d20: 492, 0x008cd8c0: 18, 0x008e2610: 556,
    0x008e87c0: 1433, 0x008f5490: 962, 0x0095caf0: 70, 0x0095ce30: 126, 0x00964e10: 1190, 0x00965930: 271,
    0x009667d0: 611, 0x009784b0: 87, 0x00980b40: 419, 0x009817d0: 119, 0x00981850: 33, 0x00983a10: 5, 0x009f88e0: 43}
EDITED = {
    0x00423330: 614, 0x0062ff70: 145, 0x0080c220: 978, 0x008b3330: 109, 0x005e7960: 2555, 0x00665e10: 5978,
    0x00659c20: 2794, 0x0041c840: 211, 0x007fe2e0: 810, 0x00757290: 84, 0x00759760: 110, 0x0075a3e0: 28,
    0x007a60e0: 49, 0x007fd7e0: 97, 0x007ffd30: 324, 0x007dd6b0: 27, 0x007db0d0: 272, 0x007dcbb0: 1426,
    0x008b27d0: 93, 0x00404d40: 1365, 0x004052a0: 32, 0x0065a710: 1852, 0x00423680: 5509, 0x00816940: 2142,
    0x007dad20: 675, 0x007da4a0: 1311, 0x00810f80: 1179, 0x008149e0: 2229, 0x007f89e0: 1840, 0x00623650: 69,
    0x008b37b0: 287, 0x0080f090: 1095, 0x006cf400: 1090, 0x005d1de0: 506, 0x008b33a0: 184, 0x00640ed0: 3214,
    0x0062a750: 1679, 0x006256d0: 3398, 0x0080dcf0: 1218, 0x007383a0: 1102, 0x007e3a20: 481, 0x0061e7c0: 478,
    0x006d1dc0: 2499, 0x006477e0: 4417, 0x00782760: 85, 0x007e2510: 507, 0x00626470: 2446, 0x0079a2d0: 16,
    0x007e2200: 206, 0x0063df80: 436, 0x007e7a90: 616, 0x00815fb0: 911, 0x008184a0: 943, 0x00628c60: 993,
    0x006ada80: 8500, 0x007f1430: 487, 0x007ec0e0: 343, 0x007b98b0: 693, 0x00810010: 421, 0x007d7dd0: 904,
    0x007c5150: 50, 0x00817ad0: 1285, 0x00551f60: 302}
# W2S10_ONLY=address,...: only these functions
ONLY = {int(x, 16) for x in os.environ.get('W2S10_ONLY', '').split(',') if x}
T.SIZES = SIZES = {a: n for a, n in {**OWN, **EDITED}.items() if not ONLY or a in ONLY}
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
    outd = os.path.join(gamevm.OUT, 'w2s10', save + ''.join(sys.argv[3:]))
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
