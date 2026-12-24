"""W2-S08: the original's calls of the functions of src/game/game-day-s08.js
(a month's end at the clubs, a cup's draw and what its rounds tell, a season's
fixtures moved, contracts, cards) and of the earlier ports whose left-out
blocks this stream put in (EDITED), for
src/test/game-day-s08.test.js (docs/game-day.md, section 60). The recorder is
w2trn_cases.py's; the steps are of the recordings 2007-205-m01, -m03 and 222-m05-r1
(copy/game-oracle/w2b/steps); the calls go to copy/game-oracle/w2s08/SAVE.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2s08_cases.py SAVE STEP,STEP,... [TAG]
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
    0x00418330: 50, 0x0041bcb0: 171, 0x0041df80: 130, 0x0041f1f0: 484, 0x0041f3e0: 858, 0x00420fd0: 5, 0x00421180: 101,
    0x004211f0: 5, 0x00421360: 115, 0x00422a00: 684, 0x00424c20: 1551, 0x004252a0: 459, 0x00425580: 1244, 0x00425ff0: 107,
    0x00426070: 532, 0x00426780: 306, 0x00435290: 17, 0x004b76e0: 66, 0x004c18a0: 52, 0x004d1b50: 17, 0x0051e520: 167,
    0x0054f860: 141, 0x0054fa20: 195, 0x00551e60: 253, 0x00551f60: 302, 0x00552190: 135, 0x0055e170: 180, 0x0055e230: 82,
    0x0055ec80: 64, 0x0055ecc0: 87, 0x0055ed70: 50, 0x005604b0: 162, 0x00574840: 63, 0x005759f0: 337, 0x00575cc0: 187,
    0x005772f0: 57, 0x00577720: 170, 0x00577890: 73, 0x00577aa0: 58, 0x00577b20: 85, 0x005950b0: 15, 0x005ca270: 56,
    0x005d63c0: 244, 0x005dbcc0: 537, 0x005dd560: 20, 0x00609120: 372, 0x0060c630: 314, 0x0060d000: 69, 0x00612f40: 902,
    0x00613400: 1198, 0x00613ae0: 61, 0x00613b20: 61, 0x00613c60: 1202, 0x006155a0: 125, 0x0061e4b0: 72, 0x0061e7c0: 478,
    0x0061edb0: 1156, 0x00620240: 287, 0x00621af0: 708, 0x00623650: 69, 0x006247c0: 272, 0x00626470: 2446, 0x00627f80: 5,
    0x00627fa0: 136, 0x00629340: 783, 0x00648b90: 64, 0x006491f0: 32, 0x0064a150: 30, 0x0064a170: 55, 0x0064a390: 5,
    0x0064bd70: 5, 0x0064c9e0: 86, 0x0064fb60: 265, 0x006557b0: 137, 0x00659c20: 2794, 0x0065a710: 1852, 0x0065ae50: 1708,
    0x0065cb00: 242, 0x0065df90: 17, 0x00660d00: 2419, 0x0066f0f0: 168, 0x00691ea0: 36, 0x006a4bb0: 125, 0x006a70b0: 290,
    0x006b5080: 149, 0x006b5120: 150, 0x006b51c0: 150, 0x006b5440: 156, 0x006b6160: 28, 0x006b6500: 220, 0x006b6ab0: 239,
    0x006ba9e0: 545, 0x006beff0: 189, 0x006bfc20: 4, 0x006bfc30: 4, 0x006bfc40: 4, 0x006bfd90: 129, 0x006c2230: 152,
    0x006c56d0: 78, 0x006c5e70: 494, 0x006c9660: 128, 0x006ca480: 147, 0x006ca5b0: 52, 0x006ccac0: 157, 0x006cd2d0: 1114,
    0x006d1080: 30, 0x006d10a0: 157, 0x006d3580: 122, 0x006d6e40: 1061, 0x00722d90: 155, 0x00725970: 39, 0x007505e0: 137,
    0x00752700: 25, 0x007570b0: 193, 0x00757250: 51, 0x00757290: 84, 0x00759760: 110, 0x0075a3e0: 28, 0x0075d3b0: 463,
    0x0075fd30: 83, 0x00760630: 641, 0x00761cd0: 57, 0x00761d50: 57, 0x00761e00: 61, 0x0076be70: 75, 0x0076c7c0: 344,
    0x0076cd80: 65, 0x0076db50: 14, 0x0076de00: 14, 0x0076de20: 14, 0x0076f530: 195, 0x0076f600: 195, 0x00774ad0: 65,
    0x00776390: 129, 0x00779530: 2852, 0x00782760: 85, 0x00782a20: 30, 0x00785310: 5, 0x007970b0: 124, 0x007990b0: 144,
    0x0079a130: 103, 0x0079a2d0: 16, 0x0079a2e0: 16, 0x0079a5a0: 8, 0x0079af10: 285, 0x0079b030: 285, 0x0079b150: 285,
    0x007a60e0: 49, 0x007a6680: 120, 0x007a7570: 202, 0x007a7830: 33, 0x007b1b20: 15, 0x007b8c70: 24, 0x007c5150: 50,
    0x007c86b0: 101, 0x007c9780: 30, 0x007cb240: 372, 0x007cc1e0: 238, 0x007cce10: 36, 0x007cfb40: 203, 0x007d5890: 91,
    0x007d5b80: 155, 0x007d6770: 203, 0x007d9320: 1661, 0x007d9a70: 147, 0x007d9f60: 203, 0x007da3a0: 255, 0x007dad20: 675,
    0x007db0d0: 272, 0x007dcbb0: 1426, 0x007dd6b0: 27, 0x007dda70: 170, 0x007de310: 203, 0x007df110: 844, 0x007dfdf0: 278,
    0x007e34a0: 207, 0x007e5a00: 79, 0x007e61b0: 33, 0x007f1310: 85, 0x007f84d0: 24, 0x007f89e0: 1840, 0x007faa10: 125,
    0x007fae00: 235, 0x007fb3a0: 1265, 0x007fd7e0: 97, 0x007fe2e0: 810, 0x007ffd30: 324, 0x00803630: 464, 0x0080d610: 86,
    0x0080f9b0: 151, 0x0080fae0: 33, 0x0080fb80: 223, 0x0080fc60: 75, 0x00810ec0: 192, 0x00813e20: 131, 0x00815fb0: 911,
    0x00816810: 169, 0x00817450: 158, 0x00817790: 158, 0x00817ad0: 1285, 0x00818000: 543, 0x00819e10: 59, 0x008ab420: 105,
    0x008b27d0: 93, 0x008bfb50: 76, 0x008bfba0: 83, 0x008c2310: 527, 0x008c2b50: 873, 0x008c2f50: 821, 0x008c3320: 126,
    0x008c5140: 56, 0x009dd450: 5}
EDITED = {
    0x0041c5c0: 630, 0x0041c840: 211, 0x00422390: 1289, 0x004684b0: 71, 0x0055d060: 442, 0x005e5a80: 858, 0x0060ae40: 2274,
    0x00614700: 3715, 0x00615b30: 422, 0x0062a750: 1679, 0x0062b480: 2076, 0x00635ff0: 1092, 0x00636df0: 2183, 0x00640ed0: 3214,
    0x00649480: 1116, 0x00654100: 372, 0x00656bd0: 384, 0x0065e8c0: 233, 0x00665e10: 5978, 0x006682a0: 1196, 0x0066ba30: 734,
    0x00685840: 366, 0x006a6a40: 213, 0x006a6e90: 115, 0x006becc0: 281, 0x006c1a30: 134, 0x006c47f0: 419, 0x006d4ab0: 2315,
    0x0072e590: 1071, 0x00732130: 258, 0x00738930: 638, 0x007530f0: 82, 0x00756570: 143, 0x0075fb70: 328, 0x0076cdd0: 122,
    0x0079acd0: 173, 0x007a6380: 386, 0x007a6db0: 852, 0x007b16a0: 36, 0x007d5730: 119, 0x007d57b0: 157, 0x007d6390: 227,
    0x007d7dd0: 904, 0x007d90c0: 587, 0x007d9ec0: 155, 0x007da4a0: 1311, 0x007e22d0: 518, 0x007e4070: 648, 0x007e7a90: 616,
    0x007ec360: 1027, 0x00810f80: 1179, 0x008149e0: 2229, 0x00816940: 2142, 0x008171a0: 160, 0x008184a0: 943}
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
    outd = os.path.join(gamevm.OUT, 'w2s08', save + ''.join(sys.argv[3:]))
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
