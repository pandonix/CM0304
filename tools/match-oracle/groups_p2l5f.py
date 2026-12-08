"""P2-L5f fixture groups: the last four small functions of batch 4a on
cm0304.exe 4.1.5, in dependency order:

  009260a0 (4.1.0 00917400)  a player's target point for the tick
  00927200 (4.1.0 00918460)  whether he becomes his team's runner (+0x59c)
  00928c90 (4.1.0 00919ef0)  his next decision tick, then 00927200
  0093e250 (4.1.0 0092d8d0)  a player goes down hurt, the match stops

Worlds are real match states (call samples of copy/fixtures/match-samples/4a,
as in groups_p2l.py). Cases start from the randomisation of groups_p2l5c.py
(the inputs of 00919f20, which 009260a0 calls) and then change the fields
each function branches on, with thresholds placed on purpose.

  groups_p2l5f.py samples          real samples of the four -> fixtures
  groups_p2l5f.py cover <fn415> <group>[,<group>] [n]   branch coverage (union)

Functions are named by 4.1.0 address (oracle_lib.A maps them).
"""
import collections
import glob
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p2l as L                                # noqa: E402
import groups_p2l5c as L5C                            # noqa: E402
from oracle_lib import rand_i32                       # noqa: E402
from groups_p2l import snap, reseed, scripted_draws, boundary_draws, MATCH_RANDOM  # noqa: E402

POINT, CLAIM, SCHED, DOWN = 0x009260a0, 0x00927200, 0x00928c90, 0x0093e250
P410 = {POINT: 0x00917400, CLAIM: 0x00918460, SCHED: 0x00919ef0, DOWN: 0x0092d8d0}
SIZES = {POINT: 1408, CLAIM: 730, SCHED: 136, DOWN: 1523}

RETURNS = dict(L5C.RETURNS)
for a in P410.values():
    RETURNS[a] = None

WINNING = [0xcd, 0xd2, 0xd3, 0xc8, 0xd5, 0xd6, 0xc9]
SET_PIECE = [0x1c4, 0x19e, 0x19f, 0x190, 0x191]
ACTIONS = [0x197, 0x198, 0x199, 0x19a, 0x1a0, 0x1a2, 0x1a6, 0x1aa, 0x457, 0x4b2, 0x4b3, 0x4b4,
           0x51b, 0x57a, 0x5df, 0x643, 0x6aa, 0x70e]


def near(r, v, spread=3):
    return v + r.randint(-spread, spread)


# -- 009260a0: the target point ---------------------------------------------------

def point_fields(rec, r, p, mode=None):
    """The inputs of 009260a0 for player p (on top of groups_p2l5c's)."""
    w, m, mc = rec.w, rec.w.match, rec.mc
    pick = r.choice
    pool = L5C.pool_of(w, mc)
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    mgr = mc.u32(team + 0x444)
    ball = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    rec.i8(p + 0xa95, 0 if r.random() < 0.92 else 1)
    rec.i8(p + 0xaa0, 1 if r.random() < 0.85 else 0)       # 00908a50 keeps +0xac4
    mates = [q for q in pool if mc.u32(q + 0x6c) == team and q != p] or [p]
    opps = [q for q in pool if mc.u32(q + 0x6c) == opp] or [p]
    if mode == 'wrap':
        # a tick within 16 of the largest int: now + 0x10 wraps (the pass
        # window's "at most now + 16" then keeps now + 16)
        now = 0x7fffffff - r.randint(8, 15)
        rec.i32(m + 0xb0, now)
    if mode is None:
        mode = pick(['taker', 'taker', 'win', 'air', 'pass', 'pass', 'pass', 'free', 'free'])
    q = 0
    if mode in ('taker', 'win') or r.random() < 0.4:
        q = pick(mates + opps + [p])
    rec.i32(p + 0xac4, q)
    if q:
        k = r.random()
        rec.i8(q + 0x9c0, 1 if (mode == 'taker' and k < 0.4) or r.random() < 0.05 else 0)
        rec.i8(q + 0x9c1, 1 if (mode == 'taker' and k < 0.8) or r.random() < 0.05 else 0)
        rec.i32(q + 0x8f4, pick(WINNING + [0, 0xca, 0xcf, mc.i32(q + 0x8f4)]))
        rec.i32(m + 0x42420, pick([q, 0, mc.u32(m + 0x42420)]))
        rec.i32(q + 0xac4, pick([q, 0, mc.u32(q + 0xac4)]))
        rec.i16(m + 6, pick([0xd0, 0xd1, 0xd2, 0xd3, 0xe0]))
        rec.i8(q + 0x8a6, pick([1, 1, 0]))
        rec.i32(q + 0x38, r.randint(0, 680))
        rec.i32(q + 0x3c, r.randint(0, 1050))
    rec.i32(m + 0x6d0, r.randint(-20, 700))
    rec.i32(m + 0x6d4, pick([r.randint(-20, 1070), -1, -3, 0, 1]))
    rec.i32(p + 0x80, pick([mc.i32(p + 0x80), r.randint(-50, 700), -1, -2]))

    # the manager instruction 008f92c0 and the ball in the air
    rec.i8(mgr + 0x878, pick([0, 1, mc.u8(mgr + 0x878)]))
    rec.i8(mgr + 0x890, pick([0, 1]))
    rec.i32(p + 0xc68, pick([0, 0x400000, 0x800000, 0xc00000, mc.u32(p + 0xc68)]))
    rec.i32(p + 0xc78, pick([0, 0x2000000, mc.u32(p + 0xc78)]))
    rec.i8(p + 0xaa7, pick([0, 1, 1]) if mode == 'air' else pick([0, 1]))
    rec.i32(m + 0x42410, pick([0, r.choice(pool), r.choice(mates), r.choice(opps)]))
    if mode == 'air' and r.random() < 0.3:
        # no passer, its neighbouring pointer fields set
        rec.i32(m + 0x42410, 0)
        rec.i32(m + 0x42414, pick(pool))
        rec.i32(m + 0x4240c, pick(pool))
    b8 = mc.i32(ball + 8)
    rec.i32(ball + 0x3f20, pick([b8 - 1, b8, b8 + 1, b8 - r.randint(1, 50), b8 + r.randint(1, 50)]))
    W, Lh = mc.i32(p + 0x7c), mc.i32(p + 0x78)
    rec.i32(ball + 0x30, pick([r.randint(-30, W + 30), -1, 0, W, W + 1, W - 1]))
    y = pick([r.randint(-30, Lh + 30), -1, 0, 1, Lh, Lh + 1])
    rec.i32(ball + 0x34, y)
    a, c = r.randint(0, Lh), r.randint(0, Lh)
    if r.random() < 0.3:
        c = a + pick([-1, 0, 1])
    if r.random() < 0.4:
        y = pick([a, c]) + pick([-1, 0, 1])
        rec.i32(ball + 0x34, y)
    rec.i32(p + 0x48, a)
    rec.i32(p + 0x84, c)

    # the pass (+0x42408) and the next touch (+0x423dc)
    pc = pick([0, r.choice(mates), r.choice(opps), r.choice(pool)]) if mode not in ('pass', 'held') else pick(mates + opps)
    rec.i32(m + 0x42408, pc)
    e = pick([-1, -2, now - r.randint(0, 6), now + r.randint(0, 12), 0, r.randint(0, now + 20)])
    rec.i32(m + 0x1ec, e)
    d = pick([-1, -1, e + pick([-5, -4, -3, -1, 0, 1, 4]), now + r.randint(-2, 9), now, now + 7, now + 8,
              now - 1, r.randint(-3, now + 20)])
    rec.i32(m + 0x423e0, d)
    if pc:
        rec.i32(pc + 0x34, pick([e, e - 1, e + 1, d, d - 1, d + 1, now + r.randint(0, 20), now + 16, now + 15, now + 17]))
        rec.i32(pc + 0x64, r.randint(0, 60))
    g = pick([0, r.choice(mates), r.choice(opps), r.choice(pool)])
    if mode in ('pass', 'held') and r.random() < 0.5:
        g = pick(mates + opps)
        rec.i32(m + 0x1ec, pick([-1, -1, d + 1, d, d + r.randint(1, 10)]))
    if mode == 'wrap':
        g = pick(mates + opps)
        rec.i32(m + 0x42408, 0)
        d = now + r.randint(0, 7)
        rec.i32(m + 0x423e0, d)
        rec.i32(m + 0x1ec, -1)
    rec.i32(m + 0x423dc, g)
    if g:
        rec.i32(g + 0x34, pick([d, d - 1, d + 1, now + r.randint(-3, 20)]))
        rec.i32(g + 0x64, r.randint(0, 60))
    k = mc.u32(team + 0x534)
    if k:
        other = pc or g
        if other and r.random() < 0.5:
            rec.i32(k + 0x64, mc.i32(other + 0x64) + 0x18 + pick([-1, 0, -5, 1]))
        else:
            rec.i32(k + 0x64, r.randint(0, 90))
    elif r.random() < 0.1:
        rec.i32(team + 0x534, 0)
    rec.i32(m + 0x6dc, pick([0, 50, 99, 100, 101, r.randint(0, 200)]))
    rec.i32(m + 0x5ebc, pick([team, opp]))
    rec.i32(ball + 0xc, pick([now + 8, now + 7, now + 9, mc.i32(ball + 0xc)]))
    rec.i16(p + 0x882, pick([mc.u16(p + 0x882), mc.u16(p + 0x882), 0, 1, 2, 4, 8, 0xf, 0x10]))
    if r.random() < 0.1:
        rec.i32(team + 0x534, 0)
    if mode == 'next':
        # the next touch by the other side, our pass: the end and line tests
        # that decide +0xaa7 (008f6d80, 008f6d10, 008cd5c0, 008fc210)
        rec.i8(p + 0xa95, 0)
        rec.i32(p + 0xac4, 0)
        rec.i32(m + 0x423dc, pick(opps))
        rec.i32(m + 0x42408, pick(mates + [p]))
        rec.i32(m + 0x423e0, now + r.randint(0, 7))
        rec.i32(m + 0x1ec, -1)
        rec.i8(team + 0x570, pick([0, 0, 0, 1]))
        rec.i32(p + 0xc68, pick([0x800000, 0x200000, 0x100000, 0, 0x40000]))
        rec.i32(p + 0xc78, 0)
        rec.i32(mgr + 0x884, pick([14, 15, 16, 17, r.randint(0, 25)]))
    if mode in ('held', 'next') or r.random() < 0.1:
        # a holder on a restart (+0x8f4 0x1c2): point_at gives MATCH +0x6e0 /
        # +0x6e4 exactly, so the end tests of the pass cases sit on their edges
        h = pick(pool)
        rec.i32(m + 0x423f8, h)
        rec.i32(h + 0x8f4, pick([0x1c2, 0x1c3]))
        rec.i32(m + 0x6e0, r.randint(0, W))
        c84 = mc.i32(p + 0x84)
        rec.i32(m + 0x6e4, pick([300, Lh - 300, 450, Lh - 450, c84, 0x1c2, Lh - 0x1c2]) + pick([-1, 0, 1]))
        if mode != 'next':
            rec.i32(p + 0xc68, pick([0, mc.u32(p + 0xc68), 0x80]))
        rec.i32(p + 0xc6c, pick([0, mc.u32(p + 0xc6c)]))
        rec.i16(p + 0x882, pick([0, 1, 2, 4, 8, 0x10, 0x20, 3, 0x101]))
        if mode == 'next' and r.random() < 0.6:
            # past +0x84 towards the far end, so 008f6d10 holds
            y6 = mc.i32(m + 0x6e4)
            fwd = (mc.i32(m + 0x5ebc) == team)
            rec.i32(p + 0x84, y6 + (pick([-1, -5, -50]) if fwd else pick([1, 5, 50])))


def gen_point(rec, r, mode=None):
    calls = L5C.gen_target(rec, r)
    p = calls[-1][1]
    point_fields(rec, r, p, mode)
    w = rec.w
    own = r.choice([0, 0, 1, 0x100])
    return calls[:-1] + [(P410[POINT], p, [w.cells, w.cells + 4, own])]


def gen_point_bound(rec, r):
    calls = gen_point(rec, r)
    boundary_draws(rec, r, calls[-1], 2)
    return calls


# -- 00927200: the team's runner ---------------------------------------------------

def claim_fields(rec, r, p):
    """The inputs of 00927200 for p. The target point is mostly given
    (+0xa95 set, +0xa98 / +0xa9c) so the distances land on the thresholds."""
    w, m, mc = rec.w, rec.w.match, rec.mc
    pick = r.choice
    pool = L5C.pool_of(w, mc)
    team = mc.u32(p + 0x6c)
    mgr = mc.u32(team + 0x444)
    ball = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    rec.i8(p + 0xaa7, 0 if r.random() < 0.9 else 1)
    rec.i32(p + 0x894, 0 if r.random() < 0.92 else pick([1, -1, 0x100]))
    cur = pick([0, 0, 0, p, r.choice(pool)])
    rec.i32(team + 0x59c, cur)
    f = pick([2, 4, 6, 0x102, 0x204, 0x406, 0x8, 0x88, 0x808, 0x888, 0x1, 0, 0x20, 0x40, 0x60,
              0x106, 0x702, 0x30a, 3, 5, 7, 0x83, 0x89, 0x809, 0x189, 0x909, 0x107,
              r.randint(0, 0xffff)])
    if r.random() < 0.7:
        f &= ~0x60
    rec.i16(p + 0x882, f)
    rec.i8(p + 0x883, f >> 8 | (pick([0, 2]) if r.random() < 0.3 else 0))
    rec.i8(p + 0x884, pick([0, 0, 0, 0x20, 0x40, 0x9f]))
    if cur and cur != p:
        rec.i16(cur + 0x882, pick([0, 2, 0x102, 0x106, 0x204, 0x10, 0x101, 0x301, r.randint(0, 0xffff)]))
    # the man he is linked to (+0x890): a player record, with his state and role
    mk = pick([0, 0, r.choice(pool), r.choice(pool)])
    rec.i32(p + 0x890, mk)
    if mk:
        rec.i8(mk + 0x8a6, pick([1, 4, 7, 1]))
        rec.i8(mk + 0x831, r.randint(0, 20))
    rec.i16(p + 0x898, pick([0, 2, 0x102, 0x106, 0x204, 0x206, 4, 0x100, 0x101, 0x501]))
    if r.random() < 0.2:
        rec.i8(team + 0x5a0, r.randint(1, 255))
        rec.i8(team + 0x59b, r.randint(1, 255))
    rec.i32(p + 0x8f4, pick(SET_PIECE + ACTIONS + [0, 0x1c3, 0x192, mc.i32(p + 0x8f4)]))
    rec.i8(p + 0x9ba, pick([0, 1]))
    rec.i32(mgr + 0x8c8, pick([2, 3, 4, 0, r.randint(0, 10)]))
    q = mc.u32(p + 0xac4)
    if r.random() < 0.5:
        q = pick([0, r.choice(pool)])
        rec.i32(p + 0xac4, q)
    if q:
        b = r.randint(0, 255)
        rec.i8(p + 0x906, b)
        rec.i8(q + 0x830, b if r.random() < 0.6 else r.randint(0, 255))
    # the set-piece timing test: +0x34 - now against now - ball +4
    b4 = mc.i32(ball + 4)
    gap = now - b4
    rec.i32(p + 0x34, pick([now + gap, now + gap + 1, now + gap - 1, now + r.randint(-20, 40)]))

    # the target point and the distances
    given = r.random() < 0.75
    rec.i8(p + 0xa95, 1 if given else 0)
    if given:
        x, y = r.randint(0, 680), r.randint(0, 1050)
        rec.i32(p + 0xa98, x)
        rec.i32(p + 0xa9c, y)
        yy = mc.i32(team + 0x578) if mc.u16(p + 0x882) & 6 else y
        dist = pick([0x96, 0x97, 0x95, 0x12c, 0x12d, 0x12b, 0xc8, 0xc9, 0xc7, 0x64, 0x63, 0x65,
                     0xf9, 0xfa, 0xfb, r.randint(0, 400), r.randint(0, 200)])
        if mc.i32(p + 0x890):
            dist += 100
        rec.i32(p + 0x48, x + dist * pick([1, -1]))
        rec.i32(p + 0x4c, yy)
        d2 = pick([0x96, 0x97, 0x12c, 0x12d, 0xc8, 0xc9, 0x64, 0x65, r.randint(0, 600)]) * 2 - dist + pick([0, 1, -1])
        rec.i32(p + 0x38, x + abs(d2) * pick([1, -1]))
        rec.i32(p + 0x3c, mc.i32(team + 0x578) if mc.u16(p + 0x882) & 6 else y)
    if r.random() < 0.25:
        # +0x38 across the width of his own end box (008f6f50)
        rec.i32(p + 0x38, mc.i32(p + 0x80) + r.randint(-250, 250))
    # ticks until the next decision (008f5b50)
    rec.i32(p + 0x9c8, pick([now, now + 1, now + 2, now + r.randint(0, 30), 0]))
    rec.i8(p + 0x9cc, pick([0, 0, 1]))
    # the end box of 009050c0 / 008f6f50
    if r.random() < 0.3:
        up = mc.u8(p + 0x5b)
        Lh = mc.i32(p + 0x78)
        rec.i32(p + 0x48, mc.i32(p + 0x80) + r.randint(-250, 250))
        rec.i32(p + 0x4c, r.randint(0, 200) if up else Lh - r.randint(0, 200))


def gen_claim(rec, r, mode=None):
    calls = L5C.gen_target(rec, r)
    p = calls[-1][1]
    point_fields(rec, r, p)
    claim_fields(rec, r, p)
    if mode == 'act':
        act_fields(rec, r, p)
    return calls[:-1] + [(P410[CLAIM], p, [])]


def act_fields(rec, r, p):
    """The marking claim: a forward in one of the actions of 008f5860, on
    the man he marks (+0x906 = +0x830), outside his own end box, the team
    without a runner, about 100 from his target point."""
    w, m, mc = rec.w, rec.w.match, rec.mc
    pick = r.choice
    pool = L5C.pool_of(w, mc)
    team = mc.u32(p + 0x6c)
    mgr = mc.u32(team + 0x444)
    rec.i8(p + 0xaa7, 0)
    rec.i32(p + 0x894, 0)
    rec.i32(p + 0x890, 0)
    rec.i32(team + 0x59c, 0)
    rec.i16(p + 0x882, pick([0x106, 0x102, 0x204, 0x706, 0x189, 0x909]))
    rec.i8(p + 0x884, 0)
    rec.i32(mgr + 0x8c8, pick([0, 1, 2, 3]))
    rec.i32(p + 0x8f4, pick(ACTIONS))
    q = pick(pool)
    rec.i32(p + 0xac4, q)
    b = r.randint(0, 255)
    rec.i8(p + 0x906, b)
    rec.i8(q + 0x830, b)
    rec.i8(p + 0x9ba, 1)
    rec.i8(p + 0x9cc, 1)
    x, y = r.randint(200, 480), r.randint(400, 650)
    rec.i8(p + 0xa95, 1)
    rec.i32(p + 0xa98, x)
    rec.i32(p + 0xa9c, y)
    yy = mc.i32(team + 0x578)
    rec.i32(p + 0x48, x + pick([99, 100, 101, 0x96, r.randint(50, 200)]) * pick([1, -1]))
    rec.i32(p + 0x4c, yy)


# -- 00928c90: the next decision ---------------------------------------------------

def gen_sched(rec, r, wrap=False):
    calls = gen_claim(rec, r)
    m, mc, p = rec.w.match, rec.mc, calls[-1][1]
    pick = r.choice
    now = mc.i32(m + 0xb0)
    rec.i32(m + 0x1f8, pick([p, p, 0, r.choice(rec.w.players)]))
    rec.i32(p + 0x9c8, pick([now, now + 1, now + 2, now + 3, now - 1, now + r.randint(0, 50),
                             -0x80000000, 0x7fffffff]))
    if wrap or r.random() < 0.05:
        rec.i32(m + 0x1f8, p)
        rec.i8(p + 0x9cc, 0)
        # the tick at the top of the int range: now + 1 wraps
        now = pick([0x7fffffff, 0x7ffffffe])
        rec.i32(m + 0xb0, now)
        rec.i32(p + 0x9c8, pick([now - 1, 1 - now, -0x80000000, 0x7fffffff, now]))
    if not wrap:
        rec.i8(p + 0x9cc, pick([0, 0, 1]))
    ticks = pick([0, 1, 2, 8, 0x3c0, r.randint(-5, 100), rand_i32(r)])
    how = pick([0, 1, 2, 3, r.randint(0, 255)])
    return calls[:-1] + [(P410[SCHED], p, [ticks, how])]


# -- 0093e250: a player goes down --------------------------------------------------

def gen_down(rec, r, direct=None):
    calls = L5C.gen_target(rec, r)
    w, m, mc = rec.w, rec.w.match, rec.mc
    p = calls[-1][1]
    pick = r.choice
    if r.random() < 0.5:
        point_fields(rec, r, p)
        claim_fields(rec, r, p)
    if r.random() < 0.5:
        scripted_draws(rec, r, MATCH_RANDOM, k=24, zero=0.3)
    rec.i8(p + 0x8a6, 1 if r.random() < 0.93 else pick([0, 2, 4]))
    rec.i32(m + 0x1f8, 0 if r.random() < 0.93 else r.choice(w.players))
    f = mc.u32(m + 0x6c8)
    if r.random() < 0.92:
        # no restart under way (008d68c0 with its check): none of the restart
        # flags, and mostly no holder
        f = (f | 0x200) & ~0x1400
        if r.random() < 0.85:
            f &= ~(0x2000 | 0x4000 | 0x8000 | 0x10000)
            if r.random() < 0.7:
                rec.i32(m + 0x423f8, 0)
    rec.i32(m + 0x6c8, f)
    rec.i8(p + 0x8a7, pick([0, 0, 1, 2, 3, 4, 9]))
    if r.random() < 0.15:
        rec.i8(m + 0x1fc, r.randint(1, 255))
        rec.i8(m + 0x1f7, r.randint(1, 255))
    rec.i8(m + 8, (1 if r.random() < 0.3 else 0) if direct is None else direct)
    rec.i8(p + 0x8a2, pick([0, 0, 0, 1]))
    rec.i32(p + 0x8f4, pick(SET_PIECE + [0, 0, 0, mc.i32(p + 0x8f4)]))
    rec.i32(p + 0x8cc, pick(SET_PIECE + [0, 0, 0, mc.i32(p + 0x8cc)]))
    v808 = pick([r.randint(-40, 40), r.randint(-32768, 32767), 9, -9, 0, 19, -1])
    rec.i16(p + 0x808, v808)
    rem = abs(v808) % 10 * (1 if v808 >= 0 else -1)
    rec.i32(p + 0xbac, pick([rem, rem + 1, rem - 1, r.randint(-10, 10)]))
    rec.i8(p + 0x882, pick([0, 1, mc.u8(p + 0x882)]))
    chance = pick([2, 3, 4, 5, 7, 1, 0, 100, 101, 99, 50, r.randint(0, 120), -1])
    by = pick([0, r.choice(w.players), r.choice(w.players)])
    W, Lh = mc.i32(p + 0x7c), mc.i32(p + 0x78)
    # the area code of 008f6760 (-1, 0, 0x1f6 .. 0x1fd, 0x2be, 900 .. 0x386, others)
    zx = pick([-1, -1, 0, 0x1f6, 0x1f7, 0x1f8, 0x1f9, 0x1fa, 0x1fb, 0x1fc, 0x1fd, 0x2be, 0x2bd, 0x2bf,
               900, 0x385, 0x386, 0x387, r.randint(0, W), W])
    zy = pick([-1, -1, r.randint(0, Lh), 0, Lh, r.randint(-5, Lh + 5)])
    if zx == -1 and zy == -1:
        zy = r.randint(0, Lh)
    if r.random() < 0.2:
        zy |= pick([0x100, 0x7f00, 0x12345600])
    return calls[:-1] + [(P410[DOWN], p, [chance, by, zx, zy])]


def gen_down_kind(rec, r):
    """The kind d = rand(100) - rand(chance) put on each case boundary
    (0, 1, 2 .. 4, 5 .. 10, 11): the two draws' state cells are written so
    they return chosen values."""
    calls = gen_down(rec, r, 0)
    fn, ecx, args = calls[-1]
    chance = r.choice([1, 2, 3, 4, 5, 7, 10, 30])
    args[0] = chance
    draws = L.probe_draws(rec, fn, ecx, args)
    st0 = rec.w.match + MATCH_RANDOM + 4
    for i in range(len(draws) - 1):
        if draws[i][2] == 100 and draws[i + 1][2] == chance and draws[i][0] == st0:
            d = r.choice([-1, 0, 1, 2, 3, 4, 5, 10, 11, 12, 1, 4, 5, 10, 11])
            y = r.randint(0, chance - 1)
            x = min(99, max(0, d + y))
            for (st, cell, n), v in ((draws[i], x), (draws[i + 1], y)):
                lo = -((-v << 31) // n)
                hi = -((-(v + 1) << 31) // n) - 1
                rec.i32(st + 4 * cell, L._untemper(r.choice([lo, hi, r.randint(lo, max(lo, hi))])))
            break
    return calls


def _bound_after(calls, rec, r):
    """Threshold draws (groups_p2l.threshold_cell) on one or two of the
    draws that follow the two kind draws gen_down_kind fixed."""
    fn, ecx, args = calls[-1]
    draws = L.probe_draws(rec, fn, ecx, args)
    st0 = rec.w.match + MATCH_RANDOM + 4
    first = next((i for i, d in enumerate(draws) if d[0] == st0 and d[2] == 100), None)
    later = [] if first is None else [d for d in draws[first + 2:] if d[0] == st0]
    for st, cell, n in r.sample(later, min(len(later), r.choice([1, 1, 2]))):
        rec.i32(st + 4 * cell, L._untemper(L.threshold_cell(r, n)))
    return calls


def gen_down_bound(rec, r):
    calls = gen_down(rec, r)
    boundary_draws(rec, r, calls[-1], 3)
    return calls


GROUPS = {
    'm4-p2l5f-point': (snap(POINT, 0), gen_point, 1.0),
    'm4-p2l5f-point-b': (snap(POINT, 11), gen_point, 0.5),
    'm4-p2l5f-point-c': (snap(POINT, 23), gen_point, 0.5),
    'm4-p2l5f-point-pass': (snap(POINT, 5), lambda rec, r: gen_point(rec, r, 'pass'), 0.5),
    'm4-p2l5f-point-air': (snap(POINT, 17), lambda rec, r: gen_point(rec, r, 'air'), 0.4),
    'm4-p2l5f-point-taker': (snap(POINT, 29), lambda rec, r: gen_point(rec, r, 'taker'), 0.3),
    'm4-p2l5f-point-bound': (snap(POINT, 8), gen_point_bound, 0.3),
    'm4-p2l5f-point-held': (snap(POINT, 20), lambda rec, r: gen_point(rec, r, 'held'), 0.6),
    'm4-p2l5f-point-held-b': (snap(POINT, 31), lambda rec, r: gen_point(rec, r, 'held'), 0.4),
    'm4-p2l5f-point-next': (snap(POINT, 26), lambda rec, r: gen_point(rec, r, 'next'), 0.6),
    'm4-p2l5f-point-wrap': (snap(POINT, 14), lambda rec, r: gen_point(rec, r, 'wrap'), 0.05),
    'm4-p2l5f-claim': (snap(SCHED, 0), gen_claim, 1.0),
    'm4-p2l5f-claim-b': (snap(POINT, 3), gen_claim, 0.6),
    'm4-p2l5f-claim-c': (snap(SCHED, 13), gen_claim, 0.6),
    'm4-p2l5f-claim-act': (snap(SCHED, 9), lambda rec, r: gen_claim(rec, r, 'act'), 0.6),
    'm4-p2l5f-sched': (snap(SCHED, 5), gen_sched, 0.8),
    'm4-p2l5f-sched-b': (snap(SCHED, 20), gen_sched, 0.5),
    'm4-p2l5f-sched-wrap': (snap(SCHED, 2), lambda rec, r: gen_sched(rec, r, True), 0.05),
    'm4-p2l5f-down': (snap(DOWN, 0), gen_down, 1.0),
    'm4-p2l5f-down-b': (snap(DOWN, 5), gen_down, 0.5),
    'm4-p2l5f-down-direct': (snap(DOWN, 3), lambda rec, r: gen_down(rec, r, 1), 0.4),
    'm4-p2l5f-down-bound': (snap(DOWN, 8), gen_down_bound, 1.0),
    'm4-p2l5f-down-kind': (snap(DOWN, 6), gen_down_kind, 1.0),
    'm4-p2l5f-down-kind-bound': (snap(DOWN, 2), lambda rec, r: _bound_after(gen_down_kind(rec, r), rec, r), 1.0),
}


# -- real call samples -> fixtures ----------------------------------------------

def write_real():
    """Replay the 4a samples of the four functions in the original; file the
    ones that reproduce as m4-p2l5f-real-<fn>-<world>.json."""
    import check_samples
    from check_samples import Checker, world
    ck = Checker()
    for fn in (POINT, CLAIM, SCHED, DOWN):
        want = f'{fn:08x}'
        ok = bad = 0
        first = None
        out = collections.defaultdict(list)
        for f in sorted(glob.glob(os.path.join(L.SAMPLES, '4a', '*.json'))):
            doc = json.load(open(f))
            cases = [c for c in doc['cases'] if c['calls'][0]['fn'] == want]
            if not cases:
                continue
            w = world(doc['world_ref'])
            for c in cases:
                try:
                    why = ck.run(w, c, doc['world_ref'])
                except check_samples.OracleError as e:
                    why = str(e)[:100]
                if why is None:
                    ok += 1
                    c = dict(c)
                    c['calls'] = [dict(c['calls'][0], ret=None)]
                    out[doc['world_ref']].append(c)
                else:
                    bad += 1
                    first = first or f'{os.path.basename(f)}: {why}'
        for ref, cases in out.items():
            group = f'm4-p2l5f-real-{want}-{os.path.basename(ref)[:-5]}'
            doc = {'format': 2, 'exe': '4.1.5', 'group': group, 'world_ref': f'match-samples/{ref}', 'cases': cases}
            with open(os.path.join(oracle_lib.OUT, group + '.json'), 'w') as fh:
                json.dump(doc, fh, separators=(',', ':'))
        print(f'{want}: {ok} reproduce, {bad} do not' + (f' (first: {first})' if first else ''))


def cover(fn, groups, n):
    """Conditional-branch coverage of fn (4.1.5) over the groups (n cases
    each, the generators' own seeds), as a union."""
    import random
    from unicorn import UC_HOOK_CODE
    from oracle_lib import Recorder, TargetMachine
    size = SIZES[fn]
    jumps = L.branches(fn, size)
    seen = set()
    for group in groups:
        world_cls, gen, _ = GROUPS[group]
        mc = TargetMachine()
        r = random.Random(f'1:{group}')
        w = world_cls(mc, r)
        rec = Recorder(w, RETURNS)
        state = {'prev': None}

        def hook(uc, addr, sz, _):
            pr = state['prev']
            if pr in jumps:
                seen.add((pr, addr))
            state['prev'] = addr
        mc.uc.hook_add(UC_HOOK_CODE, hook, begin=fn, end=fn + size)
        faults = 0
        for _ in range(n):
            case, err = rec.run(gen(rec, r))
            faults += case is None
        print(f'{group}: {n} cases, {faults} faults')
    total = 2 * len(jumps)
    hit = sum(1 for a, (t, ft) in jumps.items() for d in (t, ft) if (a, d) in seen)
    missing = [f'{a:08x}{"T" if d == t else "F"}' for a, (t, ft) in sorted(jumps.items())
               for d in (t, ft) if (a, d) not in seen]
    print(f'{fn:08x}: branch directions {hit}/{total}')
    if missing:
        print('  not taken:', ' '.join(missing))


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['samples']:
        write_real()
    elif argv[:1] == ['cover']:
        fn = int(argv[1], 16)
        groups = [g for g in argv[2].split(',') if g]
        n = int(argv[3]) if len(argv) > 3 else 1000
        cover(fn, groups, n)
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
