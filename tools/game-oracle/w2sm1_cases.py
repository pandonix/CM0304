"""W2-SM1: the original's calls of the functions of src/game/game-day-sm1.js
(the small stops of the day: messages, injuries, media, records kept in
files, what a match leaves behind), for src/test/game-day-sm1.test.js
(docs/game-day.md, section 49). The recorder is w2trn_cases.py's, with this
stream's functions; the calls go to copy/game-oracle/w2sm1/SAVE.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2sm1_cases.py SAVE STEP,STEP,...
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
    0x004011f0: 6, 0x004064a0: 50, 0x00418370: 264, 0x0041b670: 52, 0x0041c5b0: 8, 0x0041c5c0: 630, 0x0041c840: 211, 0x00420ef0:
    100, 0x00420f80: 28, 0x0042bbf0: 167, 0x0042bca0: 167, 0x0042c050: 157, 0x0042c0f0: 157, 0x0042c3e0: 157, 0x0042c480: 157,
    0x0042c6f0: 8, 0x0042cb10: 39, 0x0042cb40: 8, 0x0042ce90: 39, 0x0042cec0: 16, 0x0042ced0: 101, 0x0042cfb0: 97, 0x0042df30: 19,
    0x0042df50: 92, 0x0042e010: 28, 0x0042f0d0: 6403, 0x004352f0: 30, 0x00435a00: 7, 0x00436b10: 127, 0x00455170: 82, 0x00457390:
    56, 0x004685b0: 10, 0x00492510: 427, 0x004aebb0: 51, 0x004b33e0: 88, 0x004b7920: 264, 0x004b9ca0: 50, 0x004c47d0: 42,
    0x004d4a90: 26, 0x004f0060: 53, 0x0050b260: 53, 0x00548160: 264, 0x0054e8c0: 45, 0x00552870: 264, 0x0055ce10: 581, 0x0055d060:
    442, 0x0055d220: 81, 0x0055db10: 23, 0x00576590: 21, 0x005768a0: 39, 0x00577370: 163, 0x00577dd0: 208, 0x005783a0: 251,
    0x0057a8d0: 1209, 0x0058ea80: 37, 0x00607e70: 61, 0x00607eb0: 61, 0x00607ef0: 61, 0x00607f80: 101, 0x00608060: 43, 0x00608570:
    118, 0x006085f0: 118, 0x006092c0: 30, 0x006092e0: 18, 0x00609300: 96, 0x0060ae40: 2274, 0x0060b730: 229, 0x0060c130: 624,
    0x0060c3e0: 411, 0x0060cdc0: 557, 0x0060d050: 1195, 0x0060d500: 2786, 0x0060e920: 384, 0x0060eba0: 2466, 0x0060f590: 1191,
    0x0060fe50: 1190, 0x00610700: 402, 0x00611140: 1660, 0x00618f10: 868, 0x00621880: 5, 0x00623ad0: 1881, 0x00624d70: 627,
    0x006272f0: 127, 0x00629040: 767, 0x0063b980: 266, 0x0063e2b0: 107, 0x00640790: 1846, 0x006491b0: 41, 0x006491e0: 5,
    0x00649480: 1116, 0x0064a300: 132, 0x0064ffd0: 109, 0x00650700: 489, 0x00650b30: 573, 0x0065cc00: 248, 0x0065f7e0: 257,
    0x0065fad0: 475, 0x00660260: 119, 0x00664a20: 455, 0x00664bf0: 491, 0x0066ba30: 734, 0x0066cf90: 405, 0x0066e6a0: 30,
    0x0066f1a0: 80, 0x006a1dc0: 354, 0x006a9f20: 355, 0x006ac030: 121, 0x006b6260: 282, 0x006b68f0: 409, 0x006b7270: 136,
    0x006b7d40: 245, 0x006b80b0: 744, 0x006b8770: 607, 0x006b8ea0: 1148, 0x006ba760: 182, 0x006bacd0: 139, 0x006bec60: 85,
    0x006becc0: 281, 0x006c96e0: 62, 0x006ce120: 850, 0x0071a7b0: 20, 0x0071b580: 25, 0x0071b5a0: 47, 0x0071b6d0: 25, 0x0071c2e0:
    40, 0x0071c360: 122, 0x0071c690: 160, 0x0071c7a0: 240, 0x00726bc0: 13, 0x007383a0: 1102, 0x00754670: 193, 0x00756250: 387,
    0x0075cfa0: 1025, 0x0075dd20: 107, 0x00769040: 111, 0x007690b0: 33, 0x00769180: 39, 0x007691b0: 31, 0x0076a8c0: 180,
    0x0076d460: 8, 0x0076d480: 8, 0x0076deb0: 14, 0x00771270: 7, 0x00771320: 8, 0x00771330: 8, 0x00771370: 8, 0x00771380: 8,
    0x00771390: 8, 0x00772030: 54, 0x00775000: 26, 0x00785170: 89, 0x00785260: 11, 0x00785280: 4, 0x007854e0: 43, 0x0078c6e0: 199,
    0x0078c910: 29, 0x00796ef0: 25, 0x00797350: 120, 0x007976e0: 31, 0x00798ce0: 66, 0x00798d30: 385, 0x00798ec0: 44, 0x00798ef0:
    48, 0x00798f20: 294, 0x00799220: 35, 0x00799450: 336, 0x007995c0: 514, 0x007997d0: 510, 0x00799a60: 138, 0x0079a580: 11,
    0x007a7420: 60, 0x007b2010: 263, 0x007b2290: 192, 0x007b4910: 14, 0x007bb6f0: 30, 0x007cce40: 420, 0x007ce5d0: 7, 0x007ce620:
    7, 0x007db090: 24, 0x007dd830: 149, 0x007dd8f0: 372, 0x007dddc0: 611, 0x007de2d0: 56, 0x007de3e0: 2269, 0x007df460: 384,
    0x007dff10: 1190, 0x007e04a0: 292, 0x007f1c50: 140, 0x007f8680: 14, 0x007fc020: 548, 0x007fc250: 533, 0x008050c0: 273,
    0x00807e60: 73, 0x00808560: 329, 0x0080b700: 308, 0x0080b9a0: 248, 0x0080c220: 978, 0x0080dcf0: 1218, 0x0080e380: 439,
    0x0080e540: 305, 0x0081dce0: 4, 0x0081dcf0: 8, 0x008b24f0: 24, 0x008b33a0: 184, 0x008b94c0: 187, 0x008c1bc0: 39, 0x00976400:
    2859, 0x00977a60: 187, 0x0097b1d0: 184, 0x0097b9b0: 85, 0x0097bb30: 22, 0x0097bdb0: 45, 0x0097e9a0: 732, 0x00982fb0: 23,
    0x00982fd0: 16, 0x00982fe0: 38, 0x00983230: 26, 0x00983680: 94, 0x009837a0: 565, 0x00983b40: 6, 0x00983b90: 27, 0x00983bb0:
    27, 0x00983dd0: 26, 0x00984660: 9, 0x00984760: 28, 0x00984cf0: 97, 0x00984d80: 24, 0x00985240: 20, 0x009852a0: 20, 0x00985700:
    17, 0x00985910: 406, 0x00985d40: 111, 0x00985fe0: 102, 0x00986050: 39, 0x00986080: 8, 0x00986090: 157, 0x00986130: 81,
    0x009863a0: 89, 0x00986430: 30, 0x009957f0: 562, 0x00995df0: 104, 0x00995ed0: 87, 0x00732030: 255, 0x007a7360: 83, 0x007a73c0:
    84, 0x0080e680: 293}
T.SIZES = SIZES
T.TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
# functions of W2-MOV and W2-CDY that these call -> stack arguments: kept
# with their states, so that the test can put them in
T.FRONTIER = {
    0x00411d90: 1, 0x0044de60: 1, 0x00643390: 0, 0x00657b40: 2, 0x0066ddd0: 0, 0x00679590: 2, 0x006a6a40: 2, 0x006a6e90: 3,
    0x006b8db0: 2, 0x007535d0: 3, 0x00753760: 3, 0x0075ef70: 1, 0x007cad40: 0, 0x007cca30: 3, 0x007cda50: 9, 0x007ce600: 0,
    0x007dafe0: 3}
T.LIGHT = set()
T.MORE = []


def main():
    save, steps = sys.argv[1], [int(a) for a in sys.argv[2].split(',')]
    stepd = os.path.join(gamevm.OUT, 'w2steps', save)
    outd = os.path.join(gamevm.OUT, 'w2sm1', save)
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
