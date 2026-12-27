r"""W2C-N7: the original's calls of the functions of src/game/game-new-n7.js
(the days of the draws and the past seasons as a new game is made), for
src/test/game-new-n7.test.js (docs/game-w2c.md, section 21). The recorder is
w2trn_cases.py's; the steps are of the new game's recordings (w2c_steps.py,
copy/game-oracle/w2c/steps); the calls go to copy/game-oracle/w2cn7/SAMPLE.

    heavy.sh env MallocLargeCache=0 copy/venv-oracle/bin/python -I \
        tools/game-oracle/w2cn7_cases.py SAMPLE STEP,STEP,... [TAG]
(a TAG goes behind SAMPLE in the folder's name: another part of the same sample)
STEP+: each function of MORE called instead of that step's own (a competition's
vtable slot 0x88 too: they look at the season +0x89, +0x8a of the object only).
W2CN7_ONLY=address,...: only these functions; W2CN7_FRONTIER=address:args,...: functions
nobody ported yet, whose calls are recorded to be put in the ports' place; W2CN7_OUT=folder:
where to instead of copy/game-oracle/w2cn7.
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
    0x0079d020: 31, 0x007af0a0: 132, 0x007b4c60: 24, 0x007b4d30: 101, 0x007b4da0: 86, 0x007ce320: 202, 0x007d1fa0: 138,
    0x007d3170: 525, 0x007d3c80: 756, 0x007d53b0: 185, 0x007f16f0: 153, 0x007f1ce0: 103, 0x007f3540: 88, 0x007fe820: 840,
    0x007fee60: 510, 0x0088a320: 81, 0x0088a750: 480, 0x0089d440: 213, 0x0089d730: 1071, 0x0089de10: 1038, 0x008a02d0: 543,
    0x008a0630: 675, 0x008a09a0: 1071, 0x008a0ec0: 411, 0x008a1330: 543, 0x008a9bd0: 477, 0x008aa0d0: 675, 0x008aa4d0: 543,
    0x008aad70: 741, 0x008ab1b0: 609, 0x008ab720: 2127}
# the same of the competitions this game does not play
MORE = {
    0x00821640: 246, 0x008237b0: 279, 0x008293a0: 147, 0x00829640: 81, 0x008296e0: 147, 0x0082d3d0: 510, 0x00830ea0: 180,
    0x008311f0: 114, 0x00836790: 213, 0x00837eb0: 246, 0x00838230: 48, 0x00839a70: 180, 0x0083d000: 279, 0x0083e7b0: 345,
    0x0083ea50: 279, 0x008407c0: 312, 0x00842580: 81, 0x008427f0: 114, 0x00852cb0: 312, 0x00855330: 213, 0x00856ac0: 246,
    0x00856ce0: 180, 0x00859550: 180, 0x0085afb0: 378, 0x0085b450: 213, 0x0085edd0: 378, 0x0085f210: 48, 0x00860c30: 48,
    0x00860ca0: 279, 0x00861100: 213, 0x008639d0: 48, 0x00865040: 246, 0x00867ea0: 246, 0x00868260: 48, 0x0086a220: 81,
    0x0086fdb0: 351, 0x008749b0: 213, 0x00876d50: 114, 0x00876e10: 147, 0x00877040: 213, 0x00877160: 114, 0x008772b0: 114,
    0x00879970: 246, 0x0087bcf0: 81, 0x0087bd90: 114, 0x0087bfb0: 114, 0x0087e710: 312, 0x00880180: 345, 0x00880520: 48,
    0x00883730: 279, 0x00885ec0: 411, 0x0088aa30: 510, 0x00890960: 315, 0x00890bd0: 279, 0x008950a0: 633, 0x008957f0: 675,
    0x008991a0: 543, 0x00899540: 411, 0x00899760: 345, 0x0089bd20: 543, 0x008aaa20: 411}
ONLY = {int(x, 16) for x in os.environ.get('W2CN7_ONLY', '').split(',') if x}
T.SIZES = SIZES = {a: n for a, n in OWN.items() if not ONLY or a in ONLY}
T.TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
T.FRONTIER = {int(a, 16): int(n) for a, n in (x.split(':') for x in os.environ.get('W2CN7_FRONTIER', '').split(',') if x)}
T.LIGHT = set()
T.MORE = []

# called from hundreds of places with nothing but other numbers: a few calls
# of each are kept, and those that take a new branch
FEW = {0x0079d020: 3, 0x007b4c60: 3, 0x007b4d30: 8, 0x007ce320: 12}
_choose = T.choose
_kept = {}


def choose(calls, seen, froms):
    want = _choose(calls, seen, froms)
    for fn, w in want.items():
        for i in sorted(w):
            if fn in FEW and not w[i][0] and _kept.get(fn, 0) >= FEW[fn]:
                del w[i]
            else:
                _kept[fn] = _kept.get(fn, 0) + 1
    return want


T.choose = choose

# a step here can take more than the 4e9 instructions w2trn_cases.py allows
_emu = unicorn.Uc.emu_start
unicorn.Uc.emu_start = lambda uc, a, b, timeout=0, count=0: _emu(uc, a, b, timeout, 0 if count == 4_000_000_000 else count)


def one(st, k, seen, froms, outd, out):
    calls = T.survey(st)
    want = T.choose(calls, seen, froms)
    out['counts'].setdefault(k, {}).update({f'{a:08x}': len(v) for a, v in calls.items() if v})
    del calls
    gc.collect()                  # the machines sit in cycles with their hooks
    T.record(st, k, want, outd, out)
    out['edges'] = {f'{fn:08x}': sorted(f'{a:08x}-{b:08x}' for a, b in s) for fn, s in seen.items()}
    gc.collect()
    print(k, 'done', {f'{a:08x}': len(v) for a, v in want.items() if v}, flush=True)
    with open(os.path.join(outd, 'index.json'), 'w') as f:
        json.dump(out, f, indent=1)


def main():
    save, steps = sys.argv[1], sys.argv[2].split(',')
    stepd = os.path.join(gamevm.OUT, 'w2c', 'steps', save)
    outd = os.path.join(os.environ.get('W2CN7_OUT') or os.path.join(gamevm.OUT, 'w2cn7'), save + ''.join(sys.argv[3:]))
    os.makedirs(outd, exist_ok=True)
    out = {'cases': {}, 'edges': {}, 'counts': {}}
    seen, froms = {}, set()
    files = sorted(x for x in os.listdir(stepd) if x.endswith('.cmgs'))
    st = gstate.empty()
    upto = -1
    for a in steps:
        k = int(a.rstrip('+'))
        for i in range(upto + 1, k + 1):
            h, pay = gstate.read(os.path.join(stepd, files[i]))
            gstate.apply(st, h, pay)
        upto = k
        assert st['meta'].get('kind') == 'pre', st['meta']
        if a.endswith('+'):
            own, T.TARGETS = T.TARGETS, {f: f + n - 1 for f, n in MORE.items()}
            for f in MORE:
                one(dict(st, meta=dict(st['meta'], callee=f'{f:08x}')), k, seen, froms, outd, out)
            T.TARGETS = own
        else:
            one(st, k, seen, froms, outd, out)


if __name__ == '__main__':
    main()
