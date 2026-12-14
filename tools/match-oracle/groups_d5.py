"""P9-D5 fixture groups: 008fc320 (MATCH_PLAYER after the match) on the
path where msvcr71's _CIpow sees a negative base (user review item D5).

At 008fd0e9 the player's age (+0x384), capped at 19, minus 9 is loaded
with fild and raised to the double 3.0 at 00adb608 by _CIpow (thunk
00a40170), then halved and truncated (_ftol, 00a40030). The block runs only
when the player's club has +0x630 clear and the competition weight L
(computed at the top of 008fc320) is above 10. An age under 9 gives a
negative base: msvcr71 takes its x < 0 branch (7c34426b; y = 3.0 is an odd
integer), works out |n| ** 3 with the same x87 steps and negates it.

The worlds are groups_pm1's full-time states; the D4 real-x87 hook
(groups_p3p.install, through groups_p3c2.real_pow) now also covers the
negative base (groups_p3p.ci_pow_signed). Old emulation and the real PC
differ at n = -6 (age 3: Unicorn 215.99999999999994, ftol -107; real PC
-216, ftol -108) among others: see docs/d5-negative-pow.md.

The generator is groups_pm1.k_young (club's pull on a young player's first
reputation) with the age drawn from: 0..8 (every negative n of a real
age), 9 and 10 (n = 0, 1), negative ages, the wrap at INT_MIN (age - 9
overflows to a large positive n), |n| around 208063 (|n| ** 3 past 2 ** 53)
and around 2642245 (|n| ** 3 / 2 past 2 ** 63: _ftol's integer indefinite,
low half 0). The club's reputation (+0x24) is often negative and large so
that a negative f gives a positive pull that wins (nA < v).

  groups_d5.py gen [n] [prefix]      fixtures copy/fixtures/match/m5-d5-*.json (gen_fixtures.py
                                     --only m5-d5- writes the same, given a 64 MB heap)
  groups_d5.py control OUT_DIR [n]   the same groups with the D4 hook as it
                                     was before D5 (negative base left to
                                     Unicorn): the reverse control
  groups_d5.py cover [n]             branch directions of 008fc320 over the groups
"""
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import groups_pm1 as P                                # noqa: E402

PLAYER = P.PLAYER
RETURNS = P.RETURNS
INT_MIN = -2 ** 31


def age_choice(r):
    k = r.random()
    if k < 0.55:
        return r.randint(0, 8)                       # n = -9 .. -1
    if k < 0.62:
        return r.choice([9, 10, 19, 20])             # n = 0, 1, 10 (cap)
    if k < 0.75:
        return r.randint(-60, -1)                    # n = -69 .. -10
    if k < 0.82:
        return r.randint(INT_MIN, INT_MIN + 12)      # age - 9 wraps
    if k < 0.88:
        return -208063 + 9 + r.randint(-3, 3)        # |n| ** 3 near 2 ** 53
    if k < 0.94:
        return -2642245 + 9 + r.randint(-3, 3)       # |n| ** 3 / 2 near 2 ** 63
    return r.randint(INT_MIN, -61)


def gen_neg(rec, r):
    w, mc = rec.w, rec.mc
    m = w.match
    p = r.choice(w.players)
    own, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    P.fuzz_player(rec, r, p)
    P.has_comp(rec)
    rec.i8(own + 0x630, 0 if P.P_(r, 0.95) else 1)
    rec.i8(m + 0x3d, 0)
    rec.i32(m + 0x44, 2)
    rec.i32(m + 0x34, r.choice(P.CUP_KINDS + [0x11, 0x12, 0x14] * 4))
    rec.i16(m + 0x3e, r.choice([r.randint(11, 20), 10, 11, r.randint(21, 40)]))
    if P.P_(r, 0.5):
        rec.i16(opp + 0x24, r.randint(20000, 0x7fff))
        rec.i32(p + 0xa8c, r.randint(100000, 250000))
    rec.i32(m + 0x40, r.randint(1, 20))
    rec.i16(p + 0x808, r.choice([r.randint(-3000, -700), r.randint(-8000, 0), r.randint(0, 10000)]))
    rec.i16(p + 0x80e, r.randint(-10, 40))
    rec.i8(p + 0x833, r.choice([-1, 0, 6, 7, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5, -128, 127]))
    rec.i32(p + 0x384, age_choice(r))
    rec.i8(p + 0xaa2, 0)
    rec.i8(p + 0xaa3, 0)
    k = r.random()
    if k < 0.5:
        rec.i16(own + 0x24, r.randint(-0x8000, -10000))
    elif k < 0.8:
        rec.i16(own + 0x24, r.randint(-2000, 0x7fff))
    return P.draws(rec, r, (PLAYER, p, []), p=0.3)


def gen_edge(rec, r):
    """008fc320 inputs aimed at three edges the mixes miss (mutation
    survivors of P9-D5): the foreign step divisor dB = 5 (L = 20, +0x806 in
    12000..13999), the morale ceiling hi = -9 (now - before = 29 with
    rating / 200 below 40) and a new morale of -19 (now near -19). The
    cases reach all three (809, 280 and 16 times); the three mutants stay
    alive and are argued equivalent (tools/match-oracle/d5-mutants.tsv)."""
    w, mc = rec.w, rec.mc
    m = w.match
    p = r.choice(w.players)
    P.fuzz_player(rec, r, p)
    k = r.random()
    if k < 0.4:
        P.foreign(rec, r, p)
        rec.i8(m + 0x3d, 0)
        rec.i32(m + 0x44, 2)
        rec.i16(m + 0x3e, r.choice([20, 20, 21, r.randint(20, 40)]))
        rec.i16(p + 0x806, r.choice([r.randint(12000, 13999), r.randint(11990, 14010)]))
        rec.i32(p + 0xa8c, r.choice([r.randint(5000, 9000), r.randint(-2000, 20000)]))
    elif k < 0.7:
        now = r.randint(-99, 127)
        rec.i8(p + 0x818, now)
        rec.i8(p + 0x819, now - r.choice([29, 29, 28, 30]))
        rec.i32(p + 0xa8c, r.randint(0, 7999))
        rec.i8(p + 0xaa2, 0)
    else:
        rec.i8(p + 0x818, r.randint(-26, -12))
        rec.i8(p + 0x819, r.randint(-30, 10))
    return P.draws(rec, r, (PLAYER, p, []), p=0.5)


DIRS = ['liverpool-689-auto', 'Roma-50-on', '222-1456-auto', 'Juventus-875-auto']
GROUPS = {'m5-d5-' + P.group_name(d)[len('m5-pm1-'):]: (P.world(d), gen_neg, 0.5) for d in DIRS}
# aimed at the survivors of the first mutation pass (gen_edge)
GROUPS.update({'m5-d5-edge-' + P.group_name(d)[len('m5-pm1-'):]: (P.world(d), gen_edge, 0.25) for d in DIRS})


def gen(n=2000, seed=1, out=None, only=None):
    """gen_fixtures' loop over these groups (same seeds), on groups_pm1's
    64 MB fixture machine."""
    import oracle_lib
    from oracle_lib import Recorder, write_fixture, write_image
    if out:
        oracle_lib.OUT = os.path.abspath(out)
        os.makedirs(out, exist_ok=True)
    write_image(P.machine_for(''))
    for name, (world_cls, g, weight) in GROUPS.items():
        if only and not name.startswith(only):
            continue
        mc = P.machine_for(name)
        r = random.Random(f'{seed}:{name}')
        w = world_cls(mc, r)
        rec = Recorder(w, RETURNS)
        cases = []
        while len(cases) < max(1, int(n * weight)):
            case, _err = rec.run(g(rec, r))
            if case is not None:
                cases.append(case)
        print(name, len(cases), write_fixture(name, w, cases), flush=True)


def control(out, n=2000, seed=1):
    """The groups with the D4 hook's pre-D5 behaviour (ci_pow only: a
    negative base keeps Unicorn's own x87 result)."""
    import groups_p3p
    groups_p3p.ci_pow_signed = groups_p3p.ci_pow
    keep = dict(GROUPS)
    for k in [k for k in GROUPS if k.startswith('m5-d5-edge-')]:
        del GROUPS[k]                              # the edge groups do not reach _CIpow's negative base
    try:
        gen(n, seed, out)
    finally:
        GROUPS.clear()
        GROUPS.update(keep)


def cover(n=2000, seed=1):
    """Branch directions of 008fc320 over exactly the cases gen_fixtures
    writes (same seeds and retries)."""
    from unicorn import UC_HOOK_CODE
    from oracle_lib import Recorder
    import groups_p2l as L
    f415, size = 0x008fc320, P.FNS[0x008fc320][1]
    jumps = L.branches(f415, size)
    seen = set()
    for name, (world_cls, g, weight) in GROUPS.items():
        mc = P.machine_for(name)
        r = random.Random(f'{seed}:{name}')
        w = world_cls(mc, r)
        rec = Recorder(w, RETURNS)
        st = {'prev': None, 'case': set()}

        def hook(uc, addr, sz, _):
            if st['prev'] in jumps:
                st['case'].add((st['prev'], addr))
            st['prev'] = addr
        mc.uc.hook_add(UC_HOOK_CODE, hook, begin=f415, end=f415 + size)
        done = 0
        while done < max(1, int(n * weight)):
            st['prev'], st['case'] = None, set()
            case, _err = rec.run(g(rec, r))
            if case is None:
                continue
            seen |= st['case']
            done += 1
    hit = sorted(f'{a:08x}{"T" if d == t else "F"}' for a, (t, ft) in jumps.items() for d in (t, ft) if (a, d) in seen)
    print(f'{f415:08x}: {len(hit)}/{2 * len(jumps)} directions taken by m5-d5-*')
    print('taken: ' + ' '.join(hit))


if __name__ == '__main__':
    import oracle_lib
    oracle_lib.set_target('4.1.5')
    a = sys.argv[1:]
    if a[:1] == ['gen']:
        gen(int(a[1]) if len(a) > 1 else 2000, only=a[2] if len(a) > 2 else None)
    elif a[:1] == ['control']:
        control(a[1], int(a[2]) if len(a) > 2 else 2000)
    elif a[:1] == ['cover']:
        cover(int(a[1]) if len(a) > 1 else 2000)
    else:
        print(__doc__)
