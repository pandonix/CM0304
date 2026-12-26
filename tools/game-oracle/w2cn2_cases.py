"""W2C-N2: the original's calls of the functions of src/game/game-new-n2.js
(the new game: people read, contracts, agreed transfers, the records of teams
and people), for src/test/game-new-n2.test.js (docs/game-w2c.md, section 14).
The recorder is w2trn_cases.py's; the steps are the inner calls of the new
game's recording (copy/game-oracle/w2c/steps/setup), in ascending order; the
calls go to copy/game-oracle/w2cn2/SAVE.

    MallocLargeCache=0 heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2cn2_cases.py setup STEP,STEP,... [TAG]
(a TAG goes behind SAVE in the folder's name: another part of the same recording)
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
    0x00401430: 14, 0x00435870: 7, 0x00435950: 7, 0x00522d80: 8, 0x00522d90: 4, 0x005d9d20: 2347,
    0x00654340: 37, 0x00656e30: 336, 0x0065ee40: 7, 0x006b3a50: 1519, 0x006bfcd0: 40, 0x006c07d0: 70,
    0x006c5340: 902, 0x006c8080: 557, 0x006c82b0: 755, 0x006c85b0: 67, 0x006c9d70: 549, 0x006d9140: 635,
    0x006db350: 67, 0x006dba50: 30, 0x006dc730: 32, 0x0071d1b0: 47, 0x007231a0: 32, 0x007231c0: 87,
    0x00725390: 170, 0x007255b0: 71, 0x00725730: 164, 0x00728670: 483, 0x0072bf00: 558, 0x0072c130: 609,
    0x0072ca10: 13, 0x0072cd40: 32, 0x0072ce30: 18, 0x0072ce50: 32, 0x0072ce70: 32, 0x0072ce90: 14,
    0x0072cec0: 330, 0x0072d010: 242, 0x0072d110: 3442, 0x0072e3b0: 32, 0x0072ead0: 30, 0x0072eaf0: 33,
    0x0072f710: 184, 0x0072f980: 69, 0x00731670: 107, 0x007418f0: 249, 0x00741ed0: 1573, 0x00742500: 249,
    0x0074aa70: 741, 0x0075d580: 154, 0x00762330: 327, 0x00769fe0: 61, 0x0076b720: 202, 0x0076ce50: 170,
    0x0076cff0: 164, 0x0076d1c0: 330, 0x0076d7c0: 8, 0x0076e790: 67, 0x00776ac0: 95, 0x00785770: 136,
    0x0078fe00: 184, 0x00790a70: 8, 0x00790ba0: 59, 0x007967a0: 30, 0x007967c0: 106, 0x00798120: 8,
    0x007982d0: 11, 0x00798310: 11, 0x00798330: 11, 0x00798360: 11, 0x00798740: 56, 0x00798780: 8,
    0x00798cd0: 12, 0x0079a420: 8, 0x0079a5b0: 65, 0x0079a600: 88, 0x0079cbf0: 45, 0x0079cd40: 140,
    0x0079d1e0: 67, 0x0079d760: 18, 0x007a1760: 37, 0x007e4b40: 3}
EDITED = {}
# W2CN2_ONLY=address,...: only these functions
ONLY = {int(x, 16) for x in os.environ.get('W2CN2_ONLY', '').split(',') if x}
T.SIZES = SIZES = {a: n for a, n in {**OWN, **EDITED}.items() if not ONLY or a in ONLY}
T.TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
# W2CN2_SPLICE=address:arguments,...: calls of functions nobody has ported (or
# not whole), recorded for the test to put in their place; these must not
# touch the allocator or the generator (all but the first two of a recorded
# call are kept without their states)
T.FRONTIER = {int(a, 16): int(n) for a, n in (x.split(':') for x in os.environ.get('W2CN2_SPLICE', '').split(',') if x)}
T.LIGHT = set(T.FRONTIER)
T.FULL = 2
T.MORE = [a for a in OWN if a not in T.TARGETS] if T.FRONTIER else []

# a frame aligned to 8, down to its lowest saved register: w2trn_cases.py leaves
# out the 12 bytes of the exception record above the locals
_frame = T.frame


def frame(mc, fn, last):
    new = last not in T._depth
    n = _frame(mc, fn, last)
    if new and isinstance(n, list):
        n[0] += 12
    return n


T.frame = frame


def choose(calls, seen, froms):
    """few calls for all the branches: per function, again and again the one
    with the most edges not seen yet (the people's file makes millions of
    calls, and a record there is about 1 MB); only their edges count as seen"""
    want = {}
    for fn, lst in calls.items():
        s = seen.setdefault(fn, set())
        w = want[fn] = {}
        first = {}
        for i, c in enumerate(lst):
            if c is not None:
                first.setdefault(frozenset(c[1]), i)
        left = [(e, i, lst[i][2]) for e, i in first.items()]
        while left:
            left = [x for x in left if not x[0] <= s]
            if not left:
                break
            e, i, last = max(left, key=lambda x: (len(x[0] - s), -x[1]))
            s |= e
            w[i] = [True, last]
        if not s and lst and lst[0] is not None and (fn, None) not in froms:
            w[0] = [False, lst[0][2]]    # one block only
        if w:
            froms.add((fn, None))
        want[fn] = dict(sorted(w.items()))
    return want


T.choose = choose

# a day with matches takes more than the 4e9 instructions w2trn_cases.py allows
_emu = unicorn.Uc.emu_start
unicorn.Uc.emu_start = lambda uc, a, b, timeout=0, count=0: _emu(uc, a, b, timeout, 0 if count == 4_000_000_000 else count)


def main():
    save, steps = sys.argv[1], [int(a) for a in sys.argv[2].split(',')]
    stepd = os.path.join(gamevm.OUT, 'w2c', 'steps', save)
    outd = os.path.join(gamevm.OUT, 'w2cn2', save + ''.join(sys.argv[3:]))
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
