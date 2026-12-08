"""P3-G2 fixture groups: the helpers only the 4c roots call (sub-batches A-1,
A-1L and A-2 of tools/match-oracle/batch-p3.tsv), ported to
src/core/fourc-helpers.js, on cm0304.exe 4.1.5.

Worlds are real match states (call samples of copy/fixtures/match-samples/4a,
as in groups_p2l.py). Cases change the fields each function branches on,
with values put on the thresholds it compares against, and reseed the
MATCH's RANDOM.

  groups_p3g2.py samples [fn415 ...]           real samples -> fixtures m4-p3g2-real-*
  groups_p3g2.py cover <fn415> <group>[,<group>] [n]   branch coverage (union over the groups)

Functions are named by 4.1.0 address (oracle_lib.A maps them); 00907160 is
new in 4.1.5 and is named by its own address.
"""
import collections
import glob
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
from oracle_lib import rand_i32                       # noqa: E402
import groups_p2l as L                                # noqa: E402
from groups_p2l import snap, reseed, scripted_draws, MATCH_RANDOM  # noqa: E402

NEW415 = 0x00907160


def fix_map():
    """00907160 has no 4.1.0 partner: let it name itself."""
    if oracle_lib.TARGET == '4.1.5':
        oracle_lib._MAP.setdefault(NEW415, NEW415)


fix_map()

# 4.1.5 -> (4.1.0, size, return kind)
FNS = {
    0x008f42f0: (0x008e9c30, 12, 'u32'), 0x008f4300: (0x008e9c40, 12, 'u32'),
    0x008f4350: (0x008e9c90, 14, 'u32'), 0x008f3f30: (0x008e9870, 14, 'u32'),
    0x008cd620: (0x008c33a0, 15, 'u32'), 0x008f3f40: (0x008e9880, 15, 'u32'),
    0x00901b10: (0x008f7360, 25, 'i32'), 0x008f3e10: (0x008e9750, 40, 'i32'),
    0x008f40f0: (0x008e9a30, 13, 'i32'), 0x008cd680: (0x008c3400, 16, 'i32'),
    0x008f4050: (0x008e9990, 16, 'i32'), 0x008cd9a0: (0x008c3710, 21, None),
    0x008cd710: (0x008c3490, 23, 'i32'), NEW415: (NEW415, 26, 'u8'),
    0x008f66b0: (0x008ebfc0, 63, None), 0x008f7060: (0x008ec9a0, 68, 'i32'),
    0x008f6660: (0x008ebf70, 73, 'u8'), 0x00904ff0: (0x008fa750, 76, 'u8'),
    0x009673b0: (0x0095af70, 77, 'u32'), 0x00907180: (0x008fc780, 143, 'i32'),
    0x0095e0e0: (0x00951db0, 170, 'i32'), 0x00908c00: (0x008fe0a0, 209, 'u32'),
    0x0095def0: (0x00951bc0, 210, 'u32'), 0x00928bc0: (0x00919e20, 59, 'i32'),
    0x00928c00: (0x00919e60, 61, 'i32'), 0x008ccfc0: (0x008c2d30, 1272, 'i32'),
    0x00904510: (0x008f9c80, 2131, None), 0x00926620: (0x00917980, 3029, 'u32'),
    0x0093dff0: (0x0092d670, 603, 'u32'),
    # the gates of 00928d20 (src/core/fourc-gates.js) and 008f72f0
    0x008f40e0: (0x008e9a20, 13, 'i32'), 0x008c9990: (0x008bfa60, 33, 'i32'),
    0x009201d0: (0x00914b00, 44, None), 0x00928c40: (0x00919ea0, 79, 'i32'),
    0x0095de10: (0x00951ae0, 217, 'u32'), 0x008f72f0: (0x008ecc30, 44, 'u32'),
    # the 4c root, block by block (src/core/fourc-root.js)
    0x00928d20: (0x00919f80, 0x932208 - 0x928d20, None),
}
F410 = {k: v[0] for k, v in FNS.items()}
RETURNS = dict(L.RETURNS)
for _k, (_a, _n, _ret) in FNS.items():
    RETURNS[_a] = _ret


# -- value pools -------------------------------------------------------------------

def near(r, vals, spread=1):
    """One of vals, sometimes moved by up to `spread`."""
    v = r.choice(vals)
    return v + r.choice([0, 0, 0, -spread, spread]) if spread else v


def bits(r, pool, p=0.4):
    v = 0
    for bt in pool:
        if r.random() < p:
            v |= bt
    if r.random() < 0.1:
        v |= r.getrandbits(32)
    return v & 0xffffffff


def person(rec, r):
    w = rec.w
    return r.choice(w.players) if r.random() < 0.85 else w.call['ecx']


def is_own(mc, p):
    return mc.u32(mc.u32(p + 0x68) + 0x5ebc) == mc.u32(p + 0x6c)


def flip_end(rec, r, p):
    """Make p's team the one kicking towards y = 0 this half, or not."""
    m, mc = rec.w.match, rec.mc
    if r.random() < 0.5:
        other = [t for t in rec.w.teams if t != mc.u32(p + 0x6c)]
        rec.i32(m + 0x5ebc, mc.u32(p + 0x6c) if r.random() < 0.5 else (other or rec.w.teams)[0])


W882 = [0, 2, 4, 6, 0x100, 0x200, 0x400, 0x700, 0x800, 0x80, 0x106, 0x702, 0x804, 0x886, 0xffff, 1, 8, 0x880]


# -- generators ----------------------------------------------------------------------

def gen_flags(fn):
    def gen(rec, r):
        p = person(rec, r)
        rec.i32(p + 0xc6c, bits(r, [8, 0x20, 1, 0x10]))
        rec.i32(p + 0xc68, bits(r, [0x20000, 0x10000, 0x400, 0x200, 0x80]))
        rec.i16(p + 0x882, r.choice(W882) if r.random() < 0.8 else r.getrandbits(16))
        args = []
        if fn == 0x008f3e10:
            args = [r.choice([1, 0x80, 0x800, 0x100, 6, 0x10000, 0x10080, 0xffff, rand_i32(r) & 0xffffffff])]
        return [(F410[fn], p, args)]
    return gen


def gen_roll(off, add):
    def gen(rec, r):
        out = reseed(rec, r, MATCH_RANDOM)
        p = person(rec, r)
        if r.random() < 0.7:
            rec.i32(p + off, r.choice([-add - 1, -add, -add + 1, 0, 1, 2, 5, 20, r.randint(0, 200),
                                       r.randint(-100000, 100000)]))
        return out + [(F410[{0xc40: 0x008f40f0, 0xb9c: 0x008cd680, 0xbf0: 0x008f4050}[off]], p, [])]
    return gen


def gen_clear(rec, r):
    m = rec.w.match
    rec.i32(m + 0x423e0, rand_i32(r))
    rec.i32(m + 0x423dc, rand_i32(r))
    return [(F410[0x008cd9a0], m, [])]


def gen_bytesum(rec, r):
    p = r.choice(rec.w.teams)          # a MATCH_TEAM (+0x4ac and +4: signed bytes)
    rec.i8(p + 0x4ac, r.choice([0, 1, -1, 127, -128, r.randint(-128, 127)]))
    rec.i8(p + 4, r.choice([0, 1, -1, 127, -128, r.randint(-128, 127)]))
    v = r.choice([0, 1, 0xff, 0x80, 0x7f, rand_i32(r) & 0xffffffff, 0x12345680])
    return [(F410[0x008cd710], p, [v])]


def gen_pressure(rec, r):
    out = reseed(rec, r, MATCH_RANDOM)
    p = person(rec, r)
    rec.i8(p + 0x9bb, r.choice([0, 0, 1, 2]))
    rec.i8(p + 0x8ba, r.randint(0, 255))
    return out + [(NEW415, p, [])]


def gen_pair(rec, r):
    w = rec.w
    p = person(rec, r)
    q = p if r.random() < 0.1 else r.choice(w.players)
    for o in (p, q):
        rec.i16(o + 0x898, r.getrandbits(16))
        rec.i32(o + 0x89c, r.choice(w.players + [0]))
        rec.i32(o + 0xaa8, r.choice(w.players + [0]))
    return [(F410[0x008f66b0], p, [q])]


def gen_short(rec, r):
    p = person(rec, r)
    mc = rec.mc
    rec.i8(p + 0x5b, r.choice([0, 1, 1, 2]))
    W = r.choice([mc.i32(p + 0x7c), r.randint(0, 1200), -r.randint(1, 50), 0x7fffffff // 2 + r.randint(0, 10)])
    rec.i32(p + 0x7c, W)
    cx = r.choice([mc.i32(p + 0x80), r.randint(-50, 700)])
    rec.i32(p + 0x80, cx)
    lim = (3 * W) & 0xffffffff
    lim = lim - (1 << 32) if lim & 0x80000000 else lim
    lim = int(lim / 4)
    y = r.choice([lim - 1, lim, lim + 1, int(cx / 2) - 1, int(cx / 2), int(cx / 2) + 1, r.randint(-100, 1200)])
    return [(F410[0x008f7060], p, [y & 0xffffffff])]


def gen_myman(rec, r):
    w, mc = rec.w, rec.mc
    p = person(rec, r)
    q = r.choice(w.players) if r.random() < 0.9 else 0
    slot = r.choice([-1, -1, -2, 0, 3, 10, 127, -128, r.randint(0, 15)])
    rec.i8(p + 0x8a0, slot)
    if q:
        rec.i8(q + 0x830, slot if r.random() < 0.4 else r.randint(-2, 15))
        if r.random() < 0.4:
            rec.i32(p + 0xaa8, q)
    rec.i32(p + 0xc68, r.choice([0, 0x20000, 0x20000, mc.u32(p + 0xc68), r.getrandbits(32)]))
    return [(F410[0x008f6660], p, [q])]


def gen_farwide(rec, r):
    mc = rec.mc
    p = person(rec, r)
    flip_end(rec, r, p)
    if r.random() < 0.5:
        rec.i32(p + 0x78, r.randint(900, 1200))
        rec.i32(p + 0x80, r.randint(200, 500))
    L_ = mc.i32(p + 0x78)
    y = r.choice([L_ - 0x15e + r.randint(-1, 1), 0x15e + r.randint(-1, 1), r.randint(0, L_)])
    cx = mc.i32(p + 0x80)
    x = r.choice([cx + 200 + r.randint(-1, 1), cx - 200 + r.randint(-1, 1), r.randint(0, 700), cx])
    rec.i32(p + 0x4c, y)
    rec.i32(p + 0x48, x)
    return [(F410[0x00904ff0], p, [])]


def gen_restart(rec, r):
    p = person(rec, r)
    rec.i32(rec.w.match + 0x5ec4, r.choice(list(range(-1, 13)) + [0x7fffffff, -0x80000000]))
    mc = rec.mc
    for t, offs in ((mc.u32(p + 0x6c), (0x8c4,)), (mc.u32(p + 0x70), (0x8b0, 0x8b8))):
        g = mc.u32(t + 0x444)
        for o in offs:
            rec.i32(g + o, r.randint(0, 1000000))
    return [(F410[0x009673b0], p, [])]


def gen_run(rec, r):
    mc = rec.mc
    p = person(rec, r)
    flip_end(rec, r, p)
    rec.i32(p + 0xc68, bits(r, [0x400, 0x200, 0x80], 0.45))
    rec.i32(p + 0xc6c, rand_i32(r))
    rec.i32(p + 0xc78, bits(r, [0x4000, 0x2000], 0.45))
    line = mc.i32(p + 0x84)
    rec.i32(p + 0x4c, r.choice([line - 1, line, line + 1, r.randint(0, 1050)]))
    return [(F410[0x00907180], p, [])]


def gen_mean(rec, r):
    w, mc = rec.w, rec.mc
    t = r.choice(w.teams)
    n = mc.u8(t + 0x528)
    for i in range(min(n, 30)):
        q = mc.u32(t + 0x4cc + 4 * i)
        if not q:
            continue
        if r.random() < 0.4:
            rec.i8(q + 0x8a6, r.choice([0, 1, 1, 2]))
        if r.random() < 0.3:
            own = is_own(mc, q)
            L_ = mc.i32(q + 0x78)
            rec.i32(q + 0x4c, r.choice([0x1c2 + r.randint(-1, 1), L_ - 0x1c2 + r.randint(-1, 1), r.randint(0, L_)]))
        if r.random() < 0.3:
            rec.i32(q + 0x38, r.choice([r.randint(-1000, 1000), rand_i32(r) // 4, 1, -1]))
            rec.i32(q + 0x48, r.choice([r.randint(-1000, 1000), 0, 1]))
    if r.random() < 0.03:
        rec.i8(t + 0x528, 0)
    if r.random() < 0.2:
        info = mc.u32(mc.u32(t + 0x62c) + 0x7c)
        rec.i32(info + 0x10, r.choice([0, 1, -1, r.randint(-1000, 1000)]))
    return [(F410[0x0095e0e0], t, [])]


def gen_chaser(rec, r):
    w, mc = rec.w, rec.mc
    out = reseed(rec, r, MATCH_RANDOM)
    p = person(rec, r)
    t = mc.u32(p + 0x70)
    opp = [mc.u32(t + 0x534 + 4 * j) for j in range(min(mc.i32(t + 0x568), 30))]
    opp = [q for q in opp if q]
    for q in opp:
        k = r.random()
        if k < 0.1:
            rec.i16(q + 0x882, mc.u16(q + 0x882) ^ 1)
        elif k < 0.15:
            rec.i32(q + 0x8f4, 0x1df)
        elif k < 0.25:
            rec.i32(q + 0xac0, r.choice([0, 1, 2]))
        if r.random() < 0.3:
            if r.random() < 0.5:
                rec.i32(q + 0x78, r.randint(900, 1200))
            L_ = mc.i32(q + 0x78)
            rec.i32(q + 0x4c, r.choice([0x12c + r.randint(-1, 1), L_ - 0x12c + r.randint(-1, 1)]))
    if opp and r.random() < 0.3:
        rec.i32(w.match + 0x42424, r.choice(opp))
    if opp and r.random() < 0.6:
        rec.i32(p + 0xaac, r.choice(opp))
    if r.random() < 0.03:
        rec.i32(t + 0x568, 0)
    x, y = r.randint(-50, 750), r.randint(-50, 1100)
    if opp and r.random() < 0.3:
        q = r.choice(opp)
        x, y = mc.i32(q + 0x48) + r.randint(-60, 60), mc.i32(q + 0x4c) + r.randint(-60, 60)
    if len(opp) >= 2 and r.random() < 0.3:
        # equal distances: two men at the same spot (the first stays), or
        # the picked-up man 49 / 50 / 51 further than another
        a, c = r.sample(opp, 2)
        for q in (a, c):
            rec.i16(q + 0x882, mc.u16(q + 0x882) & ~1)
            rec.i32(q + 0x8f4, 0)
            rec.i32(q + 0xac0, 0)
            rec.i32(q + 0x50, 0)
        x, y = r.randint(200, 500), r.randint(400, 650)
        rec.i32(a + 0x48, x)
        rec.i32(a + 0x4c, y + 100)
        rec.i32(c + 0x48, x)
        rec.i32(c + 0x4c, y + 100 + r.choice([0, 0, 49, 50, 51]))
        rec.i32(p + 0xaac, c)
    return out + [(F410[0x00908c00], p, [rand_i32(r) & 0xffffffff, x & 0xffffffff, y & 0xffffffff])]


def gen_bytarget(rec, r):
    w, mc = rec.w, rec.mc
    out = reseed(rec, r, MATCH_RANDOM)
    t = r.choice(w.teams)
    n = mc.u8(t + 0x528)
    mine = [mc.u32(t + 0x4cc + 4 * i) for i in range(min(n, 30))]
    mine = [q for q in mine if q]
    for q in mine:
        if r.random() < 0.15:
            rec.i8(q + 0x8a6, r.choice([0, 2]))
        if r.random() < 0.2:
            rec.i16(q + 0x882, mc.u16(q + 0x882) ^ 1)
        if r.random() < 0.3:
            rec.i32(q + 0x890, r.choice(w.players))
    if mine and r.random() < 0.3:
        rec.i32(w.match + 0x423f8, r.choice(mine))
    if r.random() < 0.03:
        rec.i8(t + 0x528, 0)
    x, y = r.randint(0, 680), r.randint(0, 1050)
    o = w.cells if r.random() < 0.7 else 0
    return out + [(F410[0x0095def0], t, [x, y, o, r.choice([0, 1]), r.choice([0, 1, 0x100])])]


def gen_tdist(which):
    def gen(rec, r):
        w, mc = rec.w, rec.mc
        out = reseed(rec, r, MATCH_RANDOM)
        p = person(rec, r)
        if which == 0x00928bc0:
            args = [r.randint(-50, 750) & 0xffffffff, r.randint(-50, 1100) & 0xffffffff]
        else:
            args = [r.choice(w.players)]
        return out + [(F410[which], p, args)]
    return gen


def gen_line(rec, r):
    """008ccfc0: p one of the officials (MATCH +0x70 / +0x78 / +0x74) or a
    player; the team the attacking one or not; the line around p's +0x84;
    the ball in flight (+8 vs +0x3f20) with +0x34 on the line."""
    w, mc = rec.w, rec.mc
    m = w.match
    out = reseed(rec, r, MATCH_RANDOM) if r.random() < 0.7 else scripted_draws(rec, r, MATCH_RANDOM, 8, 0.4)
    k = r.random()
    officials = [mc.u32(m + o) for o in (0x70, 0x74, 0x78)]
    officials = [o for o in officials if o]
    p = r.choice(officials) if k < 0.5 and officials else person(rec, r)
    if 0.5 <= k < 0.65:
        p = mc.u32(r.choice(w.teams) + 0x52c) or p       # a keeper
    if r.random() < 0.5:
        rec.i32(m + 0x5ebc, r.choice(w.teams))
    team = r.choice(w.teams + ([mc.u32(p + 0x6c)] if mc.u32(p + 0x6c) else []))
    line_ref = mc.i32(p + 0x84)
    line = r.choice([line_ref - 1, line_ref, line_ref + 1, r.randint(0, 1050), mc.i32(m + 0x6d4)])
    rec.i32(w.cells, line)
    ball = mc.u32(m + 0x68)
    if r.random() < 0.5:
        rec.i32(ball + 8, mc.i32(ball + 0x3f20) + r.choice([-1, 0, 1, 1, 5]))
        rec.i32(ball + 0x34, line + r.choice([-1, 0, 1, r.randint(-200, 200)]))
    for t in w.teams:
        kp = mc.u32(t + 0x52c)
        if kp and r.random() < 0.4:
            rec.i32(kp + 0x4c, mc.i32(m + 0x6d4) + r.choice([-1, 0, 1, r.randint(-300, 300)]))
        if kp and r.random() < 0.15:
            rec.i32(kp + 0x4c, mc.i32(p + 0x4c) + r.choice([0, 0, 1, -1, 7, -7]))
    if r.random() < 0.1:
        t = r.choice(w.teams)
        rec.i32(p + 0x4c, mc.i32(mc.u32(t + 0x52c) + 0x4c))
    roll = r.choice([0, 1, 0x100, 0xff])
    return out + [(F410[0x008ccfc0], p, [team, w.cells, roll])]


def gen_wall(rec, r):
    """00904510: the watched man an opponent or not, the ball in flight or
    not, the wall modes (MATCH+0x42680 bits 0-2), the spot unset (-1) or
    near the kick (around 100 / 50), the free kick kinds 7-9 and the
    distances to the goal centre on their edge, spots in and out of the
    boxes."""
    w, mc = rec.w, rec.mc
    m = w.match
    out = reseed(rec, r, MATCH_RANDOM)
    p = person(rec, r)
    team = mc.u32(p + 0x6c)
    opp = [q for q in w.players if mc.u32(q + 0x6c) != team]
    mates = [q for q in w.players if mc.u32(q + 0x6c) == team]
    k = r.random()
    rec.i32(p + 0xac4, r.choice(opp) if k < 0.6 else (0 if k < 0.75 else r.choice(mates + [p])))
    ball = mc.u32(m + 0x68)
    if r.random() < 0.3:
        rec.i32(ball + 8, mc.i32(ball + 0x3f20) + r.choice([-1, 0, 1, 3]))
    rec.i32(p + 0x8cc, r.choice([0, 0x57b, 0x646, 0x192, mc.i32(p + 0x8cc), 0x57a]))
    rec.i32(m + 0x42680, r.choice([0, 1, 2, 3, 4, 5, 6, 7, 0x10, r.getrandbits(32)]))
    rec.i32(m + 0x5ec4, r.choice([7, 8, 9, 6, 10, 1, r.randint(-1, 12)]))
    rec.i8(p + 0xaa7, r.choice([0, 1, 1]))
    rec.i32(p + 0x8f4, r.choice([0x519, 0x51a, 0x518, mc.i32(p + 0x8f4), 0x192]))
    rec.i8(p + 0x5b, r.choice([0, 1]))
    L_, W_ = mc.i32(p + 0x78), mc.i32(p + 0x7c)
    kx, ky = r.randint(0, W_), r.choice([r.randint(0, L_), r.randint(0, 300), r.randint(L_ - 300, L_)])
    rec.i32(m + 0x6e0, kx)
    rec.i32(m + 0x6e4, ky)
    rad = r.choice([0x64, 0x32])
    d = r.choice([rad - 1, rad, rad - 5, r.randint(0, rad), r.randint(0, 3 * rad)])
    import math
    a = r.random() * 2 * math.pi
    sx, sy = int(kx + d * math.cos(a)), int(ky + d * math.sin(a))
    if r.random() < 0.5:
        rec.i32(p + 0x8c0, -1)
        rec.i32(p + 0x48, sx)
        rec.i32(p + 0x4c, sy)
    else:
        rec.i32(p + 0x8bc, sx)
        rec.i32(p + 0x8c0, sy if r.random() < 0.95 else -1)
        if r.random() < 0.5:
            rec.i32(p + 0x48, kx + r.randint(-150, 150))
            rec.i32(p + 0x4c, ky + r.randint(-150, 150))
    if r.random() < 0.3:          # spots in the boxes
        rec.i32(p + 0x4c, r.choice([r.randint(0, 200), r.randint(L_ - 200, L_)]))
        rec.i32(p + 0x48, r.randint(W_ // 2 - 250, W_ // 2 + 250))
        if mc.i32(p + 0x8c0) != -1 and r.random() < 0.5:
            rec.i32(p + 0x8c0, mc.i32(p + 0x4c))
            rec.i32(p + 0x8bc, mc.i32(p + 0x48))
    if r.random() < 0.2:          # the goal centre at the kick's distance
        rec.i32(p + 0x80, kx + r.randint(-5, 5))
    q = mc.u32(p + 0xac4)
    if q and r.random() < 0.5:
        rec.i8(q + 0x8a1, r.choice([0, 1]))
    if r.random() < 0.3:
        rec.i8(m + 0x42680, mc.u8(m + 0x42680) & ~3)
    if r.random() < 0.25:
        # spots and kicks at the pitch edges: the clamps
        e = r.choice(['x0', 'xW', 'y0', 'yL'])
        x0, y0 = {'x0': (r.randint(0, 40), r.randint(0, L_)), 'xW': (W_ - r.randint(0, 40), r.randint(0, L_)),
                  'y0': (r.randint(0, W_), r.randint(0, 40)), 'yL': (r.randint(0, W_), L_ - r.randint(0, 40))}[e]
        rec.i32(m + 0x6e0, x0)
        rec.i32(m + 0x6e4, y0)
        dd = r.randint(0, 99 if mc.u8(m + 0x42680) & 1 else 49)
        sx = x0 + r.randint(-dd, dd)
        sy = y0 + r.choice([-1, 1]) * (dd - abs(sx - x0)) // 2
        rec.i32(p + 0x48, sx)
        rec.i32(p + 0x4c, sy)
        if mc.i32(p + 0x8c0) != -1:
            rec.i32(p + 0x8bc, sx)
            rec.i32(p + 0x8c0, sy)
    if r.random() < 0.2:
        # the box edges (180 deep, 220 either side of +0x80), an even pitch length
        rec.i32(p + 0x78, r.choice([1048, 1050, 1049, r.randint(950, 1150)]))
        rec.i32(m + 0x42680, mc.u32(m + 0x42680) | 2)
        L2 = mc.i32(p + 0x78)
        cx = mc.i32(p + 0x80)
        ex = cx + r.choice([-1, 1]) * (220 + r.choice([-1, 0, 1])) if r.random() < 0.5 else cx + r.randint(-200, 200)
        ey = r.choice([180, L2 - 180]) + r.choice([-1, 0, 1]) if r.random() < 0.7 else r.randint(0, 170)
        if mc.i32(p + 0x8c0) == -1:
            rec.i32(p + 0x48, ex)
            rec.i32(p + 0x4c, ey)
        else:
            rec.i32(p + 0x8bc, ex)
            rec.i32(p + 0x8c0, ey)
        if r.random() < 0.7:
            rec.i32(p + 0xac4, 0)
            rec.i8(p + 0xaa7, 0)
    if r.random() < 0.1 and mc.i32(p + 0x8c0) != -1:
        rec.i32(p + 0x8c0, mc.i32(m + 0x6e4))      # level with the kick
    if r.random() < 0.3:
        # the free kick wall: no opponent watched, the 008d1cb0 query on
        # (MATCH+0x6c8 bit 12), a free kick, p nearer the goal centre than the kick
        rec.i32(p + 0xac4, 0)
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x1000)
        rec.i32(m + 0x5ec4, r.choice([7, 8, 9]))
        rec.i8(p + 0xaa7, 1)
        rec.i32(p + 0x8f4, mc.i32(p + 0x8f4) if mc.i32(p + 0x8f4) not in (0x519, 0x51a) else 0x192)
        gy = L_ if mc.u8(p + 0x5b) else 0
        rec.i32(p + 0x80, r.randint(0, W_))
        kx, ky = mc.i32(m + 0x6e0), mc.i32(m + 0x6e4)
        if r.random() < 0.5:
            kx, ky = r.choice([r.randint(0, 60), r.randint(W_ - 60, W_)]), r.choice([r.randint(0, L_), gy + r.randint(-150, 150)])
            rec.i32(m + 0x6e0, kx)
            rec.i32(m + 0x6e4, ky)
        sx, sy = kx + (gy and 1 or 1) * r.randint(-60, 60), ky + (r.randint(0, 70) if gy else -r.randint(0, 70))
        if mc.i32(p + 0x8c0) == -1:
            rec.i32(p + 0x48, sx)
            rec.i32(p + 0x4c, sy)
        else:
            rec.i32(p + 0x8bc, sx)
            rec.i32(p + 0x8c0, sy)
    return out + [(F410[0x00904510], p, [])]


def gen_pick(rec, r):
    """00926620: p's position word (wide / forward, with or without a
    line), the ball deep or not, the draws on 0 (scripted), the picked-up
    man (+0xaac) and his +0xac0, the opponents' +0xac0 / +0x8a1 / +0x8a2 /
    +0x9c0 / spots near p's point (scores around 200 and 300)."""
    w, mc = rec.w, rec.mc
    m = w.match
    out = reseed(rec, r, MATCH_RANDOM) if r.random() < 0.6 else scripted_draws(rec, r, MATCH_RANDOM, 6, 0.5)
    p = person(rec, r)
    flip_end(rec, r, p)
    team = mc.u32(p + 0x6c)
    opp = [q for q in w.players if mc.u32(q + 0x6c) != team]
    rec.i16(p + 0x882, r.choice([2, 4, 6, 0x102, 8, 0x88, 0x808, 0x80c, 0, 0x100, 1, r.getrandbits(16)]))
    rec.i8(p + 0x5b, r.choice([0, 1]))
    rec.i8(mc.u32(p + 0x70) + 0x570, r.choice([0, 0, 1]))
    g = mc.u32(team + 0x444)
    if g and r.random() < 0.5:
        v = mc.i32(g + 0x8c8)
        rec.i32(g + 0x8c4, v + r.choice([-1, 0, 1, 5]))
    if r.random() < 0.4:
        rec.i16(m + 6, r.choice([0xda, 0xdb, 0xdc, 0xdd]))
    L_ = mc.i32(p + 0x78)
    if r.random() < 0.4:
        rec.i32(m + 0x6d4, r.choice([0x12c + r.randint(-1, 1), L_ - 0x12c + r.randint(-1, 1), r.randint(0, L_)]))
    if r.random() < 0.3:
        rec.i32(p + 0x4c, r.choice([0x12c + r.randint(-1, 1), L_ - 0x12c + r.randint(-1, 1)]))
    rec.i32(p + 0xb90, r.choice([-5, -4, 0, 5, r.randint(0, 50)]))
    rec.i32(p + 0xb8c, r.choice([-2, -1, 0, 3, r.randint(0, 50)]))
    rec.i32(p + 0xaac, r.choice(opp + [0, 0]))
    rec.i32(p + 0xaa8, r.choice(opp + [0]))
    rec.i32(p + 0xac4, r.choice(opp + [0]))
    rec.i32(p + 0xc68, r.choice([0, 0x20000, mc.u32(p + 0xc68)]))
    rec.i32(p + 0x8f4, r.choice([0x1c4, 0x19e, 0x190, 0x198, 0x199, 0x19a, 0x457, 0x51b, mc.i32(p + 0x8f4)]))
    rec.i8(p + 0x906, r.randint(0, 11))
    now = mc.i32(m + 0xb0)
    rec.i32(p + 0xab8, now - r.choice([3, 4, 5, 7, 8, 9, 100]))
    rec.i8(p + 0x9b8, r.choice([0, 1, 2, 3]))
    rec.i8(p + 0x9b9, r.choice([0, 1, 2, 3]))
    rec.i8(p + 0x9ba, r.choice([0, 1]))
    px, py = mc.i32(p + 0x48), mc.i32(p + 0x4c)
    for q in opp:
        if r.random() < 0.5:
            rec.i32(q + 0xac0, r.choice([0, 0, 1, 2, 3]))
        if r.random() < 0.3:
            rec.i8(q + 0x8a1, r.choice([0, 1]))
            rec.i8(q + 0x8a2, r.choice([0, 1]))
            rec.i8(q + 0x9c0, r.choice([0, 1]))
            rec.i8(q + 0x830, r.randint(0, 11))
        if r.random() < 0.5:
            d = r.choice([r.randint(0, 150), r.randint(150, 320), r.randint(190, 210), r.randint(290, 310)])
            rec.i32(q + 0x48, px + r.randint(-d, d))
            rec.i32(q + 0x4c, py + r.choice([-d, d]))
        if r.random() < 0.2:
            rec.i8(q + 0x9bb, 1)
            rec.i32(q + 0x8b0, r.choice([0, 10, 19, 20, 21, 29, 30, 31, 50, 51, 80, 81, r.randint(0, 120)]))
            rec.i8(q + 0x8b8, r.choice([0, 1, 2, 3]))
        if r.random() < 0.1:
            rec.i16(q + 0x882, mc.u16(q + 0x882) ^ r.choice([1, 0x200]))
    ball = mc.u32(m + 0x68)
    if r.random() < 0.3:
        rec.i32(ball + 8, mc.i32(ball + 0x3f20) + r.choice([1, 2, 0]))
        rec.i32(ball + 0x34, r.choice([r.randint(0, 300), L_ - r.randint(0, 300), r.randint(0, L_)]))
    if r.random() < 0.15:
        rec.i32(p + 0x8f4, r.choice([0x191, 0x190, 0x19f, 0x19e, 0x1c4]))
        rec.i32(p + 0xaac, mc.u32(p + 0xac4) or r.choice(opp))
    if r.random() < 0.02:
        rec.i32(mc.u32(p + 0x70) + 0x568, 0)
    if opp and r.random() < 0.2:
        rec.i32(m + 0x42424, r.choice(opp))
    if opp and r.random() < 0.15:
        rec.i32(r.choice(opp) + 0x8f4, 0x1df)
    if r.random() < 0.3:
        w_ = mc.u32(p + 0xac4)
        if w_:
            rec.i8(w_ + 0x9c0, 1)
        k_ = mc.u32(p + 0xaac)
        if k_:
            rec.i8(k_ + 0x8a2, r.choice([0, 1]))
            rec.i32(k_ + 0xac0, r.choice([0, 1, 2]))
            if r.random() < 0.5:
                rec.i8(k_ + 0x9bb, 1)
                rec.i32(k_ + 0x8b0, r.randint(81, 130))
                d = r.randint(201, 300)
                rec.i32(k_ + 0x48, mc.i32(p + 0x48) + r.randint(-20, 20))
                rec.i32(k_ + 0x4c, mc.i32(p + 0x4c) + r.choice([-d, d]))
    fresh = r.choice([0, 0, 1, 0x100])
    if fresh and r.random() < 0.5:
        # the restart spot near p's own end, the restart pending or not
        rec.i32(m + 0x6e4, r.choice([r.randint(0, 0x1c2), L_ - r.randint(0, 0x1c2), r.randint(0, L_)]))
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) & ~0x200 if r.random() < 0.4 else mc.u32(m + 0x6c8) | 0x200)
        if r.random() < 0.5:
            rec.i32(p + 0xaac, r.choice(opp))
    return out + [(F410[0x00926620], p, [fresh])]



def trial(rec, fn, ecx, args):
    """Run fn in the original on the case as set up so far and put back
    every page it wrote: the generator's own look at the result (eax), or
    None on a fault. The case itself is not changed."""
    from unicorn import UC_HOOK_MEM_WRITE as _W
    mc = rec.mc
    saved = {}

    def hook(uc, access, addr, size, value, _):
        for pg in (addr >> 12, (addr + size - 1) >> 12):
            if pg not in saved:
                saved[pg] = bytes(uc.mem_read(pg << 12, 0x1000))
    brk, sizes = mc.brk, dict(mc.sizes)
    h = mc.uc.hook_add(_W, hook)
    try:
        eax, _ = mc.call(fn if getattr(mc, 'maps_calls', False) else oracle_lib.A(fn), args, ecx=ecx)
    except Exception:
        eax = None
    finally:
        mc.uc.hook_del(h)
        for pg, data in saved.items():
            mc.write(pg << 12, data)
        mc.brk, mc.sizes = brk, sizes
    return None if eax is None else eax & 0xffffffff


TIE_STATS = collections.Counter()
CLONE = ((0xac0, 4), (0x8a1, 1), (0x8a2, 1), (0x9c0, 1), (0x9bb, 1), (0x8b0, 4), (0x8b8, 1),
         (0x882, 2), (0x830, 1), (0x64, 4), (0x50, 4))


def gen_pick_tie(rec, r):
    """00926620 on a tie: gen_pick's set-up, then a second man (q2) is moved
    along a line through the first pick's spot until the pick changes; the
    case is one of the two spots either side of the change, where the two
    final scores are within a point of each other (the +-1 thresholds, the
    0xbe cap of the picked-up man when he is the first pick)."""
    calls = gen_pick(rec, r)
    w, mc = rec.w, rec.mc
    m = w.match
    fn, p, args = calls[-1]
    team = mc.u32(p + 0x6c)
    opp = [q for q in w.players if mc.u32(q + 0x6c) != team]
    if r.random() < 0.4:
        # the cap: the picked-up man counts -100 and is capped at 0xbe
        k_ = mc.u32(p + 0xaac) or (r.choice(opp) if opp else 0)
        if k_:
            rec.i32(p + 0xaac, k_)
            rec.i16(m + 6, r.choice([0xdb, 0xdc, 0xdd]))
            rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~1) | r.choice([2, 4, 6]))
            rec.i32(k_ + 0xac0, 0)
            rec.i16(k_ + 0x882, mc.u16(k_ + 0x882) & ~1)
            rec.i32(k_ + 0x8f4, 0)
            d = r.randint(240, 300)
            rec.i32(k_ + 0x48, mc.i32(p + 0x48) + r.randint(-30, 30))
            rec.i32(k_ + 0x4c, mc.i32(p + 0x4c) + r.choice([-d, d]))
    first = trial(rec, fn, p, args)
    if not first or first not in opp:
        cands = [q for q in opp if not mc.u16(q + 0x882) & 1]
        if not cands:
            return calls
        first = r.choice(cands)
    others = [q for q in opp if q != first]
    if not others:
        return calls
    q2 = r.choice(others)
    rec.i16(q2 + 0x882, mc.u16(q2 + 0x882) & ~1)
    if mc.i32(q2 + 0x8f4) == 0x1df:
        rec.i32(q2 + 0x8f4, 0)
    if r.random() < 0.8:
        for off, n in CLONE:
            v = int.from_bytes(mc.read(first + off, n), 'little')
            rec.put(q2 + off, v.to_bytes(n, 'little'))
        if r.random() < 0.5:
            off, n = r.choice(CLONE[:8])
            v = int.from_bytes(mc.read(q2 + off, n), 'little')
            rec.put(q2 + off, ((v + r.choice([-1, 1])) & ((1 << (8 * n)) - 1)).to_bytes(n, 'little'))
    fx, fy = mc.i32(first + 0x48), mc.i32(first + 0x4c)
    dx, dy = r.choice([(1, 0), (0, 1), (-1, 0), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)])

    def pick_at(k):
        rec.i32(q2 + 0x48, fx + k * dx)
        rec.i32(q2 + 0x4c, fy + k * dy)
        return trial(rec, fn, p, args)
    ks = list(range(-330, 331, 15))
    res = [(k, pick_at(k)) for k in ks]
    flips = [(a, b) for a, b in zip(res, res[1:]) if a[1] != b[1] and q2 in (a[1], b[1])]
    if not flips:
        flips = [(a, b) for a, b in zip(res, res[1:]) if a[1] != b[1]]
    if not flips:
        TIE_STATS['none'] += 1
        pick_at(r.choice(ks))
        return calls
    TIE_STATS['flip'] += 1
    (lo, plo), (hi, phi) = r.choice(flips)
    while hi - lo > 1:
        mid = (lo + hi) // 2
        pm = pick_at(mid)
        if pm == plo:
            lo = mid
        else:
            hi, phi = mid, pm
    pick_at(r.choice([lo, hi]))
    return calls

def gen_mark(rec, r):
    """0093dff0: the manager's instruction (008f92c0), p's position word and
    +0xaa7, the picked-up man within 120 and the restart 80 ticks ago, the
    slot man (+0x8a0), the +0xc68 bits, the marked man (+0xaa8) near or far,
    the draw on 0 (scripted), the ball and p near their ends; then 00926620
    runs on what gen_pick sets up."""
    calls = gen_pick(rec, r)
    w, mc = rec.w, rec.mc
    m = w.match
    p = calls[-1][1]
    fresh = calls[-1][2][0]
    team = mc.u32(p + 0x6c)
    opp = [q for q in w.players if mc.u32(q + 0x6c) != team]
    g = mc.u32(team + 0x444)
    if g and r.random() < 0.5:
        rec.i8(g + 0x878, r.choice([0, 1]))
        rec.i8(g + 0x890, r.choice([0, 0, 1]))
    rec.i32(p + 0xc68, bits(r, [0x10000, 0x20000, 0x400000, 0x2000000], 0.3))
    rec.i8(p + 0xaa7, r.choice([0, 0, 1]))
    rec.i32(p + 0x890, r.choice([0, 0, 0, r.choice(w.players)]))
    rec.i8(p + 0x8a0, r.choice([-1, -1, -1, r.randint(0, 10)]))
    k = mc.i8(p + 0x8a0)
    if k >= 0:
        q = mc.u32(mc.u32(p + 0x70) + 0x4cc + 4 * k)
        if q:
            rec.i8(q + 0x8a6, r.choice([0, 1, 1, 2]))
    now = mc.i32(m + 0xb0)
    rec.i32(m + 0x5ed0, now - r.choice([0, 79, 80, 81, 200]))
    rec.i32(m + 0x5ecc, r.choice([1, 4, 7, 8, 9, 10, 2, 5, 11]))
    rec.i32(m + 0x5ec0, r.choice([0, 0, 1]))
    rec.i32(p + 0x8f4, r.choice([0x70e, 0x6aa, 0x5df, 0x51b, 0x457, 0x192, mc.i32(p + 0x8f4)]))
    aac = mc.u32(p + 0xaac)
    if aac and r.random() < 0.5:
        d = r.choice([119, 120, 121, r.randint(0, 300)])
        rec.i32(aac + 0x48, mc.i32(p + 0x48))
        rec.i32(aac + 0x4c, mc.i32(p + 0x4c) + d)
    if r.random() < 0.3:
        rec.i32(p + 0xaac, mc.u32(p + 0xaa8))
    aa8 = mc.u32(p + 0xaa8)
    if aa8 and r.random() < 0.5:
        d = r.choice([199, 200, 201, r.randint(0, 400)])
        rec.i32(aa8 + 0x48, mc.i32(p + 0x48) + d)
        rec.i32(aa8 + 0x4c, mc.i32(p + 0x4c))
        if r.random() < 0.2:
            rec.i32(mc.u32(aa8 + 0x68) + 0x42410, aa8)
    if r.random() < 0.3:
        rec.i32(p + 0xba4, -10)                    # the draw below 0: always 0
    L_ = mc.i32(p + 0x78)
    if r.random() < 0.4:
        rec.i32(m + 0x6d4, r.choice([r.randint(0, 300), L_ - r.randint(0, 300), r.randint(0, L_)]))
        rec.i32(p + 0x4c, r.choice([r.randint(0, 0x1c2), L_ - r.randint(0, 0x1c2), r.randint(0, L_)]))
    return calls[:-1] + [(F410[0x0093dff0], p, [fresh])]


# -- the gates (src/core/fourc-gates.js) ------------------------------------------

def gen_c30(rec, r):
    out = reseed(rec, r, MATCH_RANDOM)
    p = person(rec, r)
    rec.i32(p + 0xc30, r.choice([0, 1, 2, -1, 20, 99, 100, r.randint(0, 200), r.randint(-50, 5000)]))
    return out + [(F410[0x008f40e0], p, [])]


def gen_paces(rec, r):
    p = person(rec, r)
    m = rec.w.match
    if r.random() < 0.6:
        rec.i32(p + 0x30, r.choice([0, 1, -1, 50, 49, 51, r.randint(-100, 150)]))
    if r.random() < 0.6:
        rec.i32(p + 0x348, r.choice([0, 1, 2, 3, -1, -3, r.randint(-50, 200)]))
    if r.random() < 0.5:
        rec.i32(p + 0xc0, r.choice([0, 0x640, 0x640 + 19, 0x640 + 20, 0x640 + 200, 0x640 + 180, r.randint(0, 4000)]))
    if r.random() < 0.4:
        rec.i16(m + 6, r.choice([0xd5, 0xd6, 0xd7, 0xd8, 0xdc]))
    return [(F410[0x008c9990], p, [])]


def ball_spot(rec, r):
    mc = rec.mc
    ball = mc.u32(rec.w.match + 0x68)
    p0 = rec.w.players[0]
    L_, W_ = mc.i32(p0 + 0x78), mc.i32(p0 + 0x7c)
    if r.random() < 0.5:
        return mc.i32(ball + 0x30) + r.randint(-50, 50), mc.i32(ball + 0x34) + r.randint(-50, 50)
    return r.choice([0, W_, r.randint(-20, W_ + 20)]), r.choice([0, L_, r.randint(-20, L_ + 20)])


def gen_side_target(rec, r):
    out = reseed(rec, r, MATCH_RANDOM)
    p = person(rec, r)
    rec.i8(p + 0xaa7, r.choice([0, 1, 1, 2]))
    if r.random() < 0.3:
        rec.i16(p + 0x882, mc_flip(rec, p, r))
    bx, by = ball_spot(rec, r)
    ox, oy = r.choice([(0xa98, 0xa9c), (0x8bc, 0x8c0)])
    own = r.choice([0, 0, 1, 0x100])
    return out + [(F410[0x009201d0], p, [bx & 0xffffffff, by & 0xffffffff, p + ox, p + oy, own])]


def mc_flip(rec, p, r):
    return rec.mc.u16(p + 0x882) ^ r.choice([1, 2, 4, 0x100, 0x200])


def gen_target_dist(rec, r):
    out = reseed(rec, r, MATCH_RANDOM)
    p = person(rec, r)
    mc = rec.mc
    rec.i8(p + 0xaa7, r.choice([0, 1, 1, 2]))
    if r.random() < 0.3:
        rec.i16(p + 0x882, mc_flip(rec, p, r))
    bx, by = ball_spot(rec, r)
    q = r.choice(rec.w.players)
    x, y = (mc.i32(q + 0x48), mc.i32(q + 0x4c)) if r.random() < 0.6 else ball_spot(rec, r)
    return out + [(F410[0x00928c40], p, [x & 0xffffffff, y & 0xffffffff, bx & 0xffffffff, by & 0xffffffff])]


def nearest_setup(rec, r, team):
    """0095de10: the men of `team` on the pitch or not (+0x8a6), gone
    (+0x8f4 0x1df), the one MATCH+0x423f8 sets aside, the count byte
    +0x528, two men on one spot (equal distances)."""
    w, mc = rec.w, rec.mc
    m = w.match
    n = mc.u8(team + 0x528)
    men = [mc.u32(team + 0x4cc + 4 * i) for i in range(n)]
    for q in men:
        if r.random() < 0.15:
            rec.i8(q + 0x8a6, r.choice([0, 2, 1]))
        if r.random() < 0.08:
            rec.i32(q + 0x8f4, 0x1df)
    if men and r.random() < 0.3:
        rec.i32(m + 0x423f8, r.choice(men))
    if r.random() < 0.1:
        rec.i8(team + 0x528, r.randint(0, n))
    if len(men) >= 2 and r.random() < 0.3:
        a, b = r.sample(men, 2)
        for o in (0x38, 0x3c, 0x48, 0x4c):
            rec.i32(b + o, mc.i32(a + o))
        rec.i32(b + 0x34, mc.i32(a + 0x34))
    return men


def gen_nearest(rec, r):
    w, mc = rec.w, rec.mc
    m = w.match
    team = r.choice(w.teams)
    men = nearest_setup(rec, r, team)
    now = mc.i32(m + 0xb0)
    tick = r.choice([now, now, now - 1, now - r.randint(1, 30), now + 1, now + r.randint(1, 20)])
    q = r.choice(men or w.players)
    x, y = ((mc.i32(q + 0x38), mc.i32(q + 0x3c)) if r.random() < 0.5 else ball_spot(rec, r))
    return [(F410[0x0095de10], team, [x & 0xffffffff, y & 0xffffffff, tick & 0xffffffff])]


def gen_nearest_me(rec, r):
    w, mc = rec.w, rec.mc
    p = person(rec, r)
    team = mc.u32(p + 0x6c)
    men = nearest_setup(rec, r, team)
    q = r.choice([p, p] + (men or [p]))
    x, y = ((mc.i32(q + 0x38) + r.randint(-2, 2), mc.i32(q + 0x3c) + r.randint(-2, 2))
            if r.random() < 0.7 else ball_spot(rec, r))
    return [(F410[0x008f72f0], p, [x & 0xffffffff, y & 0xffffffff])]


# -- the 4c root 00928d20, block by block --------------------------------------------

ROOT415 = 0x00928d20
PROBE = 0x50334732              # first argument of a probe case (ports-p3g2.js)
EPILOGUE = 0x00928f09           # pop edi / esi / ebp / ebx, add esp 0x28, ret
SWITCH = 0x00928fe2


def install_root_probe(rec):
    """A probe case passes (PROBE, stop): when the original reaches `stop`
    with the frame as at the switch (esp = entry esp - 0x38) it is sent to
    its epilogue, so it returns there and its memory can be compared with
    the port's, which stops at the same point."""
    from unicorn import UC_HOOK_CODE
    from unicorn.x86_const import UC_X86_REG_ESP, UC_X86_REG_EIP
    w, mc = rec.w, rec.mc
    if getattr(w, 'root_probe', False):
        return
    w.root_probe = True
    st = {'stop': None, 'esp': None}

    def entry(uc, addr, size, _):
        esp = uc.reg_read(UC_X86_REG_ESP)
        a1 = int.from_bytes(uc.mem_read(esp + 4, 4), 'little')
        st['stop'] = int.from_bytes(uc.mem_read(esp + 8, 4), 'little') if a1 == PROBE else None
        st['esp'] = esp - 0x38

    def code(uc, addr, size, _):
        if st['stop'] is None or addr != st['stop']:
            return
        if uc.reg_read(UC_X86_REG_ESP) != st['esp']:
            return
        st['stop'] = None
        uc.reg_write(UC_X86_REG_EIP, EPILOGUE)
    mc.uc.hook_add(UC_HOOK_CODE, entry, begin=ROOT415, end=ROOT415)
    mc.uc.hook_add(UC_HOOK_CODE, code, begin=SWITCH, end=SWITCH)


def gen_root_b0(rec, r):
    """B0 of 00928d20 (to the switch, or the own-target exit): the manager's
    +0x890 / +0x880, the restart figures (009673b0 reads them through the
    manager), the minutes left, +0xaa7 and the watched man's figure
    (00904d70), +0xaf8 against the MATCH's two set-aside men, bit 0 of
    +0x882, the restart kind, the set-piece order bits of +0xc70 / +0xc74,
    the draw on +0xc30 (scripted), the restart spot either side of +0x80."""
    install_root_probe(rec)
    w, mc = rec.w, rec.mc
    m = w.match
    out = reseed(rec, r, MATCH_RANDOM) if r.random() < 0.6 else scripted_draws(rec, r, MATCH_RANDOM, 8, 0.3)
    p = person(rec, r)
    team = mc.u32(p + 0x6c)
    opp = [q for q in w.players if mc.u32(q + 0x6c) != team]
    g = mc.u32(team + 0x444)
    if g:
        rec.i8(g + 0x890, r.choice([0, 1]))
        rec.i8(g + 0x880, r.choice([0, 1]))
        for o in (0x8b0, 0x8b8, 0x8c4):
            if r.random() < 0.5:
                rec.i32(g + o, r.choice([0, 1, 2, 3, -1, r.randint(-5, 10)]))
    rec.i32(m + 0x5ec4, r.choice([1, 1, 4, 4, 10, 10, 2, 3, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 0, 16, -1]))
    if r.random() < 0.5:
        # the time: MATCH+0xb0 against the length of the match
        rec.i32(m + 0xb0, mc.i32(m + 0xb0) + r.randint(-3000, 3000))
    rec.i32(team + 0x57c, r.choice([0, 1, 2, 3, -1, r.randint(-5, 10)]))
    rec.i8(p + 0xaa7, r.choice([0, 1, 1]))
    ac4 = r.choice(opp + [0])
    rec.i32(p + 0xac4, ac4)
    if ac4 and r.random() < 0.5:
        rec.i32(ac4 + 0x8f4, r.choice([0, 0x1c4, 0x190, 0x19e, mc.i32(ac4 + 0x8f4)]))
    af8 = r.choice(opp + [0, 0])
    rec.i32(p + 0xaf8, af8)
    if af8 and r.random() < 0.3:
        rec.i32(m + r.choice([0x423f8, 0x42424]), af8)
    if af8 and r.random() < 0.15:
        rec.i32(af8 + 0x8f4, 0x1df)
    rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~1) | (1 if r.random() < 0.7 else 0))
    rec.i32(p + 0xc70, bits(r, [0x1000000, 0x2000000, 0x8000000, 0x400]))
    rec.i32(p + 0xc74, bits(r, [0x10, 0x20, 0x800, 0x1000, 0x200, 0x10000]))
    rec.i32(p + 0xc30, r.choice([0, 1, 5, 6, 10, 11, 12, 20, 50, 100, r.randint(0, 200)]))
    rec.i8(p + 0x5b, r.choice([0, 1]))
    cx = mc.i32(p + 0x80)
    rec.i32(m + 0x6e0, cx + r.choice([-1, 0, 1, r.randint(-300, 300)]))
    if r.random() < 0.5:
        rec.i32(m + 0x6e4, r.randint(0, mc.i32(p + 0x78)))
    if r.random() < 0.3:
        # the own-target distance near 300
        rec.i32(p + 0x48, mc.i32(m + 0x6e0) + r.randint(-310, 310))
    if r.random() < 0.6:
        # the score: behind by one (the orders' case), level, behind by two, ahead
        d = r.choice([1, 1, 1, 0, 2, -1])
        rec.i8(team + 0x4ac, 0)
        rec.i8(team + 4, r.randint(0, 2))
        o = mc.u32(p + 0x70)
        rec.i8(o + 0x4ac, 0)
        rec.i8(o + 4, mc.i8(team + 4) + d)
    if r.random() < 0.6:
        # the minutes left, from the +8 pair (0..12, around the tests' 1, 2, 5, 10)
        rec.i8(m + 8, 1)
        rec.i32(m + 0x6b4, 80)
        rec.i32(m + 0x6b8, 80 + r.choice([0, 1, 2, 3, 4, 5, 6, 10, 11, 12, 40]))
    if r.random() < 0.35:
        # the orders' path with every gate open but one or two
        if g:
            rec.i8(g + 0x890, 1 if r.random() < 0.9 else 0)
        rec.i8(p + 0xaa7, 1)
        rec.i16(p + 0x882, mc.u16(p + 0x882) | 1)
        rec.i32(m + 0x5ec4, r.choice([1, 4, 4, 10]))
        rec.i32(p + 0xc70, mc.u32(p + 0xc70) | r.choice([0x1000000, 0x2000000]))
        rec.i32(p + 0xc74, mc.u32(p + 0xc74) | r.choice([0x10, 0x20, 0x800, 0x1000]))
        rec.i8(m + 8, 1)
        rec.i32(m + 0x6b4, 80)
        rec.i32(m + 0x6b8, 80 + r.choice([0, 1, 2, 3, 4, 5, 6]))
    if mc.u32(p + 0xaf8) == 0 and r.random() < 0.5:
        rec.i32(m + 0x423f8, r.choice(w.players))
        rec.i32(m + 0x42424, r.choice(w.players))
    # P3-G4: every kind is ported now, so the case runs the whole function
    # (stop 0) instead of stopping at the switch; it then also replays on
    # a plain machine (readcheck), which has no probe hook.
    return out + [(F410[ROOT415], p, [PROBE, 0])]


def gen_root_tail(rec, r):
    """The common tail (00931d51) from the switch's default (restart kind
    outside 1..15, so B0 goes on: bit 0 of +0x882 clear): the target point
    and the line margin (the period's start +0xa0 of MATCH+0x78 against the
    tick), the distance to the point around 30 / 60 / 100 / 150 / 200 /
    400, MATCH+0x423f8, the version, +0xaa7, the end and line tests, the
    draws on +0xbcc / +0xbac / +0xc40 (scripted to 0), the period clocks
    +0x100..+0x10c."""
    install_root_probe(rec)
    w, mc = rec.w, rec.mc
    m = w.match
    out = reseed(rec, r, MATCH_RANDOM) if r.random() < 0.5 else scripted_draws(rec, r, MATCH_RANDOM, 24, 0.5)
    p = person(rec, r)
    rec.i32(m + 0x5ec4, r.choice([0, 16, -1, 0x7fffffff, 100, -0x80000000]))
    rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~1) | r.choice([0, 2, 4, 6, 0x100, 0x200]) if r.random() < 0.7
            else mc.u16(p + 0x882) & ~1)
    rec.i8(p + 0xaa7, r.choice([0, 0, 1]))
    rec.i8(p + 0x5b, r.choice([0, 1]))
    if r.random() < 0.5:
        rec.i16(m + 6, r.choice([0xdb, 0xdc, 0xdd, 0xda]))
    rec.i32(m + 0x423f8, r.choice(w.players + [0, 0]))
    if r.random() < 0.4:
        per = mc.u32(m + 0x78)
        if per:
            rec.i32(per + 0xa0, mc.i32(m + 0xb0) - r.choice([0, 23, 24, 25, 100]))
    now = mc.i32(m + 0xb0)
    for o in (0x100, 0x104, 0x108, 0x10c):
        if r.random() < 0.15:
            rec.i32(m + o, now + r.choice([1, 0, -1, 50]))
        elif r.random() < 0.5:
            rec.i32(m + o, now - r.randint(0, 500))
    # the restart spot and p: distances around the tests
    L_, W_ = mc.i32(p + 0x78), mc.i32(p + 0x7c)
    sx, sy = r.randint(0, W_), r.randint(0, L_)
    rec.i32(m + 0x6e0, sx)
    rec.i32(m + 0x6e4, sy)
    d = r.choice([0, 20, 31, 59, 61, 99, 101, 149, 151, 199, 201, 399, 401, 600, r.randint(0, 900)])
    rec.i32(p + 0x48, sx + r.choice([-d, d, 0]))
    rec.i32(p + 0x4c, sy + r.choice([-d, d, 0]))
    if r.random() < 0.6:
        rec.i32(p + 0x84, r.choice([0, L_, r.randint(0, L_)]))
    for o, vals in ((0xbcc, [0, 1, 5, 50]), (0xbac, [0, 1, 5, 50]), (0xc40, [0, 1, 2, 50])):
        if r.random() < 0.5:
            rec.i32(p + o, r.choice(vals))
    return out + [(F410[ROOT415], p, [PROBE, 0])]


def gen_root_small(rec, r):
    """Kinds 5, 6 and 15 (K5 0092e543, K6 0092e4dd, K15 00931d2e) and the
    tail entries they jump to: B0 goes on (bit 0 of +0x882 clear); the
    version around 0xd4, +0xaa7, the restart spot near p's end and near
    his line +0x84 (K5's walk), the pitch length for K5's 200 margins."""
    calls = gen_root_tail(rec, r)
    w, mc = rec.w, rec.mc
    m = w.match
    p = calls[-1][1]
    rec.i32(m + 0x5ec4, r.choice([5, 5, 6, 6, 15]))
    rec.i8(p + 0xaa7, r.choice([0, 1, 1]))
    if r.random() < 0.5:
        rec.i16(m + 6, r.choice([0xd3, 0xd4, 0xd5, 0xdc]))
    L_ = mc.i32(p + 0x78)
    if r.random() < 0.5:
        rec.i32(m + 0x6e4, r.choice([r.randint(0, 300), L_ - r.randint(0, 300), r.randint(0, L_)]))
    if r.random() < 0.5:
        sy = mc.i32(m + 0x6e4)
        rec.i32(p + 0x84, sy + r.choice([-1, 1]) * r.randint(121, 400))
    if r.random() < 0.2:
        rec.i32(p + 0x84, r.choice([150, 199, 200, 201, L_ - 201, L_ - 200, L_ - 150]))
    return calls


GEN = {
    0x008f42f0: gen_flags(0x008f42f0), 0x008f4300: gen_flags(0x008f4300), 0x008f4350: gen_flags(0x008f4350),
    0x008f3f30: gen_flags(0x008f3f30), 0x008cd620: gen_flags(0x008cd620), 0x008f3f40: gen_flags(0x008f3f40),
    0x00901b10: gen_flags(0x00901b10), 0x008f3e10: gen_flags(0x008f3e10),
    0x008f40f0: gen_roll(0xc40, 0), 0x008cd680: gen_roll(0xb9c, 2), 0x008f4050: gen_roll(0xbf0, 2),
    0x008cd9a0: gen_clear, 0x008cd710: gen_bytesum, NEW415: gen_pressure, 0x008f66b0: gen_pair,
    0x008f7060: gen_short, 0x008f6660: gen_myman, 0x00904ff0: gen_farwide, 0x009673b0: gen_restart,
    0x00907180: gen_run, 0x0095e0e0: gen_mean, 0x00908c00: gen_chaser, 0x0095def0: gen_bytarget,
    0x00928bc0: gen_tdist(0x00928bc0), 0x00928c00: gen_tdist(0x00928c00), 0x008ccfc0: gen_line,
    0x00904510: gen_wall, 0x00926620: gen_pick, 0x0093dff0: gen_mark,
    0x008f40e0: gen_c30, 0x008c9990: gen_paces, 0x009201d0: gen_side_target,
    0x00928c40: gen_target_dist, 0x0095de10: gen_nearest, 0x008f72f0: gen_nearest_me,
}
GEN_BLOCKS = {'b0': gen_root_b0, 'tail': gen_root_tail, 'k5k6k15': gen_root_small}
WEIGHT = {0x0093dff0: 1.0, 0x00904510: 1.0, 0x00926620: 1.5, 0x008ccfc0: 1.0, 0x0095def0: 0.6, 0x00908c00: 0.6, 0x0095e0e0: 0.6, 0x00907180: 0.6,
          0x00928bc0: 0.3, 0x00928c00: 0.3, 0x0095de10: 0.6, 0x008f72f0: 0.6, 0x00928c40: 0.5,
          0x009201d0: 0.5}

# 008f3f30 and 008f3f40 never ran in the traced matches: their cases use
# the worlds of 008f4350's samples.
WORLD_OF = {0x008f3f30: 0x008f4350, 0x008f3f40: 0x008f4350}
class SnapAny(L.WorldSnap):
    """WorldSnap whose sample's `this` may also be a MATCH_TEAM (+0x62c) or
    another object of the match (the MATCH is then found from the players
    of the sample's first pointer argument, or from the world's own list)."""
    def find_match(self, case):
        mc, ecx = self.mc, case['calls'][0]['ecx']
        for m in (mc.u32(ecx + 0x62c), mc.u32(ecx + 0x68), ecx):
            try:
                if L.HEAP <= m < L.HEAP + 0x04000000 and mc.u32(mc.u32(m + 0x88) + 0x62c) == m:
                    return m
            except Exception:
                pass
        return super().find_match(case)


def snap_any(fn415, k):
    return type(f'SnapAny_{fn415:08x}_{k}', (SnapAny,), {'FN': fn415, 'K': k})


GROUPS = {}
for _fn, _gen in GEN.items():
    _w = WEIGHT.get(_fn, 0.3)
    for _k in (0, 5):
        GROUPS[f'm4-p3g2-{_fn:08x}-{_k}'] = (snap_any(WORLD_OF.get(_fn, _fn), _k), _gen, _w)
for _k in (0, 5):
    GROUPS[f'm4-p3g2-00926620-t{_k}'] = (snap_any(0x00926620, _k), gen_pick_tie, 0.5)
# 00928d20 has no samples of its own: its cases use the worlds of 00926620's.
for _b, _gen in GEN_BLOCKS.items():
    for _k in (0, 5):
        GROUPS[f'm4-p3g2-00928d20-{_b}-{_k}'] = (snap_any(0x00926620, _k), _gen, 1.0)


# -- real call samples -> fixtures ----------------------------------------------

def write_real(fns):
    """Replay the 4a samples of fns (4.1.5 addresses) in the original; file
    the ones that reproduce as m4-p3g2-real-<fn>-<world>.json."""
    import check_samples
    from check_samples import Checker, world
    want = {f'{f:08x}' for f in fns}
    ck = Checker()
    stats = collections.defaultdict(lambda: [0, 0, None])
    out = collections.defaultdict(list)
    files = sorted(glob.glob(os.path.join(L.SAMPLES, '4a', '*.json')))
    docs = [(f, json.load(open(f))) for f in files]
    docs.sort(key=lambda d: d[1]['world_ref'])
    for f, doc in docs:
        cases = [c for c in doc['cases'] if c['calls'][0]['fn'] in want]
        if not cases:
            continue
        w = world(doc['world_ref'])
        for c in cases:
            fn = c['calls'][0]['fn']
            try:
                why = ck.run(w, c, doc['world_ref'])
            except check_samples.OracleError as e:
                why = str(e)[:100]
            st = stats[fn]
            if why is None:
                st[0] += 1
                c = dict(c)
                c['calls'] = [dict(c['calls'][0], ret=oracle_lib.ret_value(FNS[int(fn, 16)][2], c['eax']))]
                out[(fn, doc['world_ref'])].append(c)
            else:
                st[1] += 1
                st[2] = st[2] or f'{os.path.basename(f)}: {why}'
    for (fn, ref), cases in out.items():
        wname = os.path.basename(ref)[:-5]
        group = f'm4-p3g2-real-{fn}-{wname}'
        doc = {'format': 2, 'exe': '4.1.5', 'group': group, 'world_ref': f'match-samples/{ref}', 'cases': cases}
        with open(os.path.join(oracle_lib.OUT, group + '.json'), 'w') as fh:
            json.dump(doc, fh, separators=(',', ':'))
    for fn in sorted(want):
        ok, bad, why = stats[fn]
        print(f'{fn}: {ok} reproduce, {bad} do not' + (f' (first: {why})' if why else ''))


# -- branch coverage --------------------------------------------------------------

def cover(fn415, size, groups, n):
    """Conditional-branch coverage of fn415 over the groups (n cases each,
    the generators' own seeds), as a union."""
    import random
    from unicorn import UC_HOOK_CODE
    from oracle_lib import Recorder, TargetMachine
    jumps = L.branches(fn415, size)
    seen = set()
    lo, hi = fn415, fn415 + size
    for group in groups:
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
        mc.uc.hook_add(UC_HOOK_CODE, hook, begin=lo, end=hi)
        faults = 0
        for _ in range(n):
            case, err = rec.run(gen(rec, r))
            faults += case is None
        print(f'{group}: {n} cases, {faults} faults')
    total = 2 * len(jumps)
    hit = sum(1 for a, (t, ft) in jumps.items() for d in (t, ft) if (a, d) in seen)
    missing = [f'{a:08x}{"T" if d == t else "F"}' for a, (t, ft) in sorted(jumps.items())
               for d in (t, ft) if (a, d) not in seen]
    print(f'{fn415:08x} branch directions {hit}/{total}')
    if missing:
        print('  not taken:', ' '.join(missing))


def main(argv):
    oracle_lib.set_target('4.1.5')
    fix_map()
    if argv[:1] == ['samples']:
        fns = [int(a, 16) for a in argv[1:]] or sorted(FNS)
        write_real(fns)
    elif argv[:1] == ['cover']:
        fn = int(argv[1], 16)
        groups = [g for g in argv[2].split(',') if g] if len(argv) > 2 and argv[2] else \
            [g for g in GROUPS if g.startswith(f'm4-p3g2-{fn:08x}-')]
        n = int(argv[3]) if len(argv) > 3 else 500
        cover(fn, FNS[fn][1], groups, n)
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
