"""P3-S1 fixture groups: the shared functions brought to fn-verified in
stream S1, on cm0304.exe 4.1.5.

  m4-p3s1-ball-*   the ball's point and last tick (009581a0 point_at,
                   00958020 point_now, 00958740 last_tick), called on their
                   own in real match states (the M5 samples of groups_p3m1),
                   with and without a ball player, his action on and around
                   0x1c2 / 0x1c3, his +0x9c4 / +0x8ad, MATCH+0x6d8 odd and
                   negative, the path's first / last tick and the asked tick
                   on both sides of each, and out-pointers that alias
                   MATCH fields (callers pass MATCH+0x6d0..+0x6dc).

  m4-p3s1-clear-*  pass or clear (00920200) by an outfield player whose arc
                   for the clearance closes on itself: the arc's width 150
                   (+0xbd0 -1, MATCH+0x6d8 0, the ball's y in his own box
                   band but wide of it) and the shift |sV| = |20 - +0xc54|
                   also 150, so the arc's end meets its start (0092100x:
                   the whole circle, 36 steps of 10).

  m4-p3s1-air-*    the air challenge (0091f280) on P3-C2's cases with
                   thresholds its sampled mutants found unchecked: MATCH
                   +0x42414 small but not 0, the ball's +0x3f10 around 300 /
                   316 / 317, and the spot out of reach (reach 0) beyond the
                   player with the half-way height over 15 and the x
                   shortfall about 10.

  groups_p3s1.py cover <fn415> [n] [prefix]   branch-direction coverage

Functions are named by 4.1.0 address (oracle_lib.A maps them to 4.1.5).
"""
import collections
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p2l as L                                # noqa: E402
import groups_p3m1 as M1                              # noqa: E402
import groups_p3b2 as B2                              # noqa: E402
import groups_p3c2 as C2                              # noqa: E402
import groups_p3g2 as G2                              # noqa: E402

# 4.1.5 -> (4.1.0, size, return kind)
FNS = {
    0x009581a0: (0x0094bf40, 306, None),
    0x00958020: (0x0094bdc0, 375, None),
    0x00958740: (0x0094c4e0, 32, 'u32'),
    0x00920200: (0x009160f0, 4878, None),
    0x0091f280: (0x00913bb0, 3886, 'i32'),
}
RETURNS = dict(M1.RETURNS)
RETURNS.update(B2.RETURNS)
RETURNS.update(C2.RETURNS)
for _f, (_a, _n, _k) in FNS.items():
    RETURNS[_a] = _k


def P_(r, q):
    return r.random() < q


# -- the ball's point and last tick ---------------------------------------------------

def gen_ball(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    b = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    if P_(r, 0.3):
        now += r.choice([-1, 1, 5, -5, r.randint(-50, 50)])
        rec.i32(m + 0xb0, now)
    # the holder
    h = 0 if P_(r, 0.35) else r.choice(w.players)
    rec.i32(m + 0x423f8, h)
    if h:
        act = mc.i32(h + 0x8f4)
        rec.i32(h + 0x8f4, r.choice([0x1c1, 0x1c2, 0x1c2, 0x1c3, 0x1c3, 0x1c4, act, act, 0x19b, 0]))
        f = mc.u32(h + 0x9c4)
        rec.i32(h + 0x9c4, r.choice([f & ~0x100, f | 0x100, 0xff, 0x200, 0x100, 0xfffffeff, 0]))
        rec.i8(h + 0x8ad, r.choice([0, 0, 1, 0x80, mc.u8(h + 0x8ad)]))
        if P_(r, 0.4):
            rec.i32(h + 0x34, r.choice([now, now + 1, now - 1, now + r.randint(2, 60), -1, -0x80000000]))
    rec.i32(m + 0x6d8, r.choice([-3, -1, 0, 1, 2, 3, 41, r.randint(-200, 200), mc.i32(m + 0x6d8)]))
    if P_(r, 0.5):
        rec.i32(m + 0x6e0, r.randint(-50, 1000))
        rec.i32(m + 0x6e4, r.randint(-50, 1500))
    # the path: first / last tick and entries that differ per index
    first = now - r.randint(0, 30)
    n = r.choice([0, 1, 2, r.randint(3, 40)])
    last = first + n
    if P_(r, 0.1):
        last = first - r.randint(1, 3)          # an empty path (last before first)
    rec.i32(b + 4, first)
    rec.i32(b + 8, last)
    for i in range(min(max(n, 0), 40) + 1):
        e = b + 0x58 + 16 * i
        rec.i32(e, r.randint(-100, 1000))
        rec.i32(e + 4, r.randint(-100, 1500))
        rec.i32(e + 8, r.randint(-10, 300))
        rec.i32(e + 12, r.getrandbits(32))
    cells = w.cells
    for k in range(8):
        rec.i32(cells + 4 * k, r.getrandbits(32))

    def outs():
        x = r.random()
        if x < 0.5:
            return [cells, cells + 4, cells + 8, cells + 12]
        if x < 0.8:
            # MATCH fields, as the callers pass them (the height at +0x6d8)
            return [m + 0x6d0, m + 0x6d4, m + 0x6d8, m + 0x6dc]
        o = [cells + 4 * k for k in range(4)]
        if x < 0.9:
            o[2] = m + 0x6d8
        else:
            # two outs on one cell, never x with y: ball_at_feet (008d1310)
            # reads *y only after writing *x, which its port does not
            # follow, and no caller passes x == y
            i, j = r.choice([(0, 2), (2, 0), (0, 3), (3, 0), (1, 2), (2, 1), (1, 3), (3, 1), (2, 3), (3, 2)])
            o[i] = o[j]
        return o

    calls = []
    for _ in range(r.randint(1, 4)):
        k = r.randrange(5)
        if k < 2:
            t = r.choice([first - 1, first, first + 1, last - 1, last, last + 1, now,
                          r.randint(first - 5, last + 5), -1, 0x7fffffff])
            calls.append((0x0094bf40, b, outs() + [t]))
        elif k < 4:
            calls.append((0x0094bdc0, b, outs()))
        else:
            if P_(r, 0.5):
                rec.i32(b + 8, r.choice([-1, -2, -0x80000000, 0, 1, 0x7fffffff, last]))
            calls.append((0x0094c4e0, b, []))
    return calls


# -- pass or clear: an arc that closes on itself ---------------------------------------

def gen_clear_circle(rec, r):
    calls = B2.gen_clear(rec, r)
    mc, m = rec.mc, rec.w.match
    p = calls[-1][1]
    Lh, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    rec.i8(p + 0x8af, 0)
    rec.i32(p + 0xbd0, -1)
    rec.i32(m + 0x6d8, 0)
    own = r.random() < 0.5
    rec.i32(m + 0x5ebc, team if own else opp)
    y = r.randint(0, 59)
    rec.i32(m + 0x6d4, y if own else Lh - y)
    rec.i32(m + 0x6d0, cx + r.choice([-1, 1]) * r.randint(101, 250))
    rec.i32(p + 0xc54, r.choice([-130, 170]) if r.random() < 0.85 else r.choice([-129, -131, 169, 171]))
    v = r.randint(0, 20)
    rec.i32(p + 0xc4c, v)
    rec.i32(p + 0xc50, r.choice([v - 1, v, v + 1]))
    return calls


# -- the air challenge: unchecked thresholds --------------------------------------------

def gen_air_edges(rec, r):
    calls = C2.GEN[0x0091f280](rec, r)
    mc, m = rec.mc, rec.w.match
    p = calls[-1][1]
    b = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    if r.random() < 0.3:
        rec.i32(m + 0x42414, r.choice([1, 2, 0x80, 0xff]))
    if r.random() < 0.4:
        rec.i32(b + 0x3f10, r.choice([299, 300, 301, 316, 317, 318]))
        rec.i32(m + 0x6d8, r.choice([15, 16, 20, 30]))
    if r.random() < 0.5:
        # out of reach, the spot beyond the player (0091f855)
        px, py = mc.i32(p + 0x48), mc.i32(p + 0x4c)
        rec.i32(m + 0xa0f38, 0)
        rec.i8(p + 0x5b, 0)
        rec.i32(p + 0x64, r.choice([1, 5, 11, 20]))
        dx = r.choice([8, 9, 10, 11, 12, r.randint(0, 20)])
        sx = px + r.choice([-dx, dx])
        rec.i32(m + 0x6d0, sx)
        rec.i32(m + 0x6d4, py + r.choice([10, 11, 15, 30, r.randint(1, 40)]))
        hs = r.choice([0, 8, 16, 20, 24, 28, 30])
        rec.i32(m + 0x6d8, hs + r.choice([0, 1, 2]))
        base, end = mc.i32(b + 4), mc.i32(b + 8)
        t = now - 1
        if base <= t <= end and t - base < 1000:
            e = b + 0x58 + (t - base) * 16
            rec.i32(e, sx)
            rec.i32(e + 8, hs + r.choice([0, 1, 2, 3]))
        if r.random() < 0.6:
            # keep *out to the end: a high spot (MATCH+0x6d8 over +0xbb0's
            # third + 19) sends it to 0091fc9c, where a player who played
            # 0x322 / 0x323 last tick returns 0 with *out as it stands
            # (and not over its third + 27, nor a free ball with MATCH
            # +0x42414 clear: those leave at 0091f4xx)
            rec.i32(p + 0xbb0, 10)
            rec.i32(m + 0x6d8, r.randint(24, 31))
            rec.i32(m + 0x42414, p)
            rec.i32(p + 0x8fc, now - 1)
            rec.i32(p + 0x8f4, r.choice([0x322, 0x323]))
            rec.i32(m + 0xa0f38, r.choice([0, 20, 40, 60]))
            rec.i32(p + 0xbe0, r.choice([10, 20, 30]))
            rec.i32(m + 0x6d4, py + r.choice([10, 11, 12, 13, 14, 20]))
            if base <= t <= end and t - base < 1000:
                rec.i32(b + 0x58 + (t - base) * 16 + 8, r.randint(8, 25))
    return calls


GROUPS = {}


def _add(name, fn415, gen, weight, every=1, cap=None):
    ks = list(range(0, M1.nsamples(fn415), every))[:cap]
    for k in ks:
        GROUPS[f'm4-p3s1-{name}-s{k}'] = (M1.snap(fn415, k), gen, weight / max(1, len(ks)))


_add('ball', 0x0090af70, gen_ball, 1.0, every=5)
for _k in range(0, 9, 2):
    GROUPS[f'm4-p3s1-air-{_k}'] = (G2.snap_any(0x0091f280, _k), gen_air_edges, 1.0)
for _k in range(0, 14, 2):
    GROUPS[f'm4-p3s1-clear-{_k:02d}'] = (B2.snap(B2.CLEAR415, _k), gen_clear_circle, 0.15)


def cover(fn415, n, prefix):
    """Conditional-branch coverage of one function over the groups whose
    name starts with prefix (n cases each), as a union."""
    from unicorn import UC_HOOK_CODE
    from oracle_lib import Recorder, TargetMachine
    size = FNS[fn415][1]
    jumps = L.branches(fn415, size)
    seen = set()
    faults = collections.Counter()
    for group in [g for g in GROUPS if g.startswith(prefix)]:
        world_cls, gen, _ = GROUPS[group]
        mc = TargetMachine()
        r = random.Random(f'1:{group}')
        w = world_cls(mc, r)
        rec = Recorder(w, RETURNS)
        state = {'prev': None}

        def hook(uc, addr, sz, _):
            p = state['prev']
            if p in jumps:
                seen.add((p, addr))
            state['prev'] = addr
        mc.uc.hook_add(UC_HOOK_CODE, hook, begin=fn415, end=fn415 + size)
        for _ in range(n):
            case, err = rec.run(gen(rec, r))
            if case is None:
                faults[err[:60]] += 1
    total = 2 * len(jumps)
    hit = sum(1 for a, (t, ft) in jumps.items() for d in (t, ft) if (a, d) in seen)
    missing = [f'{a:08x}{"T" if d == t else "F"}' for a, (t, ft) in sorted(jumps.items())
               for d in (t, ft) if (a, d) not in seen]
    print(f'{fn415:08x}: branch directions {hit}/{total}, faults {sum(faults.values())}'
          + (f'; not taken: {" ".join(missing)}' if missing else ''))
    for k, v in faults.most_common(3):
        print(f'   fault x{v}: {k}')


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['cover']:
        n = int(argv[2]) if len(argv) > 2 else 200
        cover(int(argv[1], 16), n, argv[3] if len(argv) > 3 else 'm4-p3s1-')
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
