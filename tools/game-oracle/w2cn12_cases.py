r"""W2C-N12: the original's calls of the functions of src/game/game-new-n12.js
(the competitions' rules and stages as the days go by), for
src/test/game-new-n12.test.js (docs/game-w2c.md, section 19). The recorder is
w2trn_cases.py's; the steps are of the new game's recordings (w2c_steps.py,
copy/game-oracle/w2c/steps); the calls go to copy/game-oracle/w2cn12/SAMPLE.

    heavy.sh env MallocLargeCache=0 copy/venv-oracle/bin/python -I \
        tools/game-oracle/w2cn12_cases.py SAMPLE STEP,STEP,... [TAG]
(a TAG goes behind SAMPLE in the folder's name: another part of the same sample)
W2CN12_ONLY=address,...: only these functions; W2CN12_FRONTIER=address:args,...: functions
nobody ported yet, whose calls are recorded to be put in the ports' place; W2CN12_OUT=folder:
where to instead of copy/game-oracle/w2cn12.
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
    0x0042a4a0: 111, 0x0042b150: 58, 0x005dad00: 830, 0x005ee0a0: 451, 0x00611990: 25, 0x00631860: 436, 0x00631a20: 463, 0x00631bf0: 444, 0x0065c0d0: 940, 0x006aa0e0: 850, 0x006aaf10: 499, 0x006ab580: 347, 0x0074fc40: 128,
    0x0075d8a0: 66, 0x0075da50: 109, 0x007a1a90: 32, 0x007a1ab0: 18, 0x007b4ab0: 40, 0x007b6a10: 116, 0x007ce220: 3,
    0x007e4940: 202, 0x007e6e20: 174, 0x007ffce0: 75, 0x007ffe80: 28, 0x008015b0: 501, 0x008026e0: 681, 0x00802990: 1001, 0x00803290: 46, 0x008033d0: 599, 0x00804280: 24, 0x008046b0: 828, 0x0080c690: 113, 0x0080d210: 73,
    0x0080f4e0: 59, 0x008152d0: 97, 0x00815370: 87, 0x0081f450: 352, 0x0081fc00: 128, 0x0081fc80: 366, 0x00820b80: 1854, 0x0088b020: 48, 0x008a32c0: 2052, 0x008a5ea0: 8, 0x008a79d0: 1214, 0x008ab5f0: 297, 0x008ae570: 399,
    0x008af270: 116, 0x008af340: 604, 0x008b2b10: 517, 0x008b2f20: 403, 0x008b3460: 112, 0x008b7760: 69, 0x008b9a90: 47, 0x008b9b60: 39, 0x008b9b90: 18, 0x008b9dc0: 222, 0x008b9ea0: 951, 0x008bafe0: 2358, 0x008bbbd0: 521}
ONLY = {int(x, 16) for x in os.environ.get('W2CN12_ONLY', '').split(',') if x}
T.SIZES = SIZES = {a: n for a, n in OWN.items() if not ONLY or a in ONLY}
T.TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
T.FRONTIER = {int(a, 16): int(n) for a, n in (x.split(':') for x in os.environ.get('W2CN12_FRONTIER', '').split(',') if x)}
T.LIGHT = set()
T.MORE = []

# a step here can take more than the 4e9 instructions w2trn_cases.py allows
_emu = unicorn.Uc.emu_start
unicorn.Uc.emu_start = lambda uc, a, b, timeout=0, count=0: _emu(uc, a, b, timeout, 0 if count == 4_000_000_000 else count)


def main():
    save, steps = sys.argv[1], sys.argv[2].split(',')
    stepd = os.path.join(gamevm.OUT, 'w2c', 'steps', save)
    outd = os.path.join(os.environ.get('W2CN12_OUT') or os.path.join(gamevm.OUT, 'w2cn12'), save + ''.join(sys.argv[3:]))
    os.makedirs(outd, exist_ok=True)
    out = {'cases': {}, 'edges': {}, 'counts': {}}
    seen, froms = {}, set()
    files = sorted(x for x in os.listdir(stepd) if x.endswith('.cmgs'))
    st = gstate.empty()
    upto = -1
    for a in steps:
        k = int(a)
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
