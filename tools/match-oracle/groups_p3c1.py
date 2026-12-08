"""P3-C1 fixture groups: the C-stream functions below the 4c cycle (C-1, C-2
and C-2L of tools/match-oracle/batch-p3.tsv) on cm0304.exe 4.1.5: the
leaves in src/core/fourc-leaves.js, 008f7250 (ball-nearest.js), 0090f5c0
(feet-distance.js) and 0090f900 (intercept-point.js).

Worlds are real match states (the 4a call samples of each function, as in
groups_p3g2.py). Cases change the fields each function branches on, with
values put on the thresholds it compares against, and reseed the MATCH's
RANDOM (some draws placed on thresholds too).

  groups_p3c1.py samples [fn415 ...]              real samples -> fixtures m4-p3c1-real-*
  groups_p3c1.py cover <fn415> [groups] [n]       branch-direction coverage (union over the groups)

Functions are named by 4.1.0 address (oracle_lib.A maps them).
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
from oracle_lib import rand_i32                       # noqa: E402
import groups_p2l as L                                # noqa: E402
import groups_p3g2 as G2                              # noqa: E402
from groups_p2l import reseed, MATCH_RANDOM           # noqa: E402

# 4.1.5 -> (4.1.0, size, return kind)
FNS = {
    0x008f40b0: (0x008e99f0, 13, 'i32'), 0x008f40c0: (0x008e9a00, 13, 'i32'),
    0x008f4420: (0x008e9d60, 20, 'u32'), 0x008cda60: (0x008c37d0, 21, None),
    0x008ca350: (0x008c0420, 35, 'i32'), 0x008cda30: (0x008c37a0, 35, None),
    0x008f8f30: (0x008ee780, 270, 'u32'), 0x008f7250: (0x008ecb90, 149, 'u32'),
    0x0090f5c0: (0x00904500, 311, 'i32'), 0x0090f900: (0x00904840, 3931, 'i32'),
}
F410 = {k: v[0] for k, v in FNS.items()}
RETURNS = dict(L.RETURNS)
for _k, (_a, _n, _ret) in FNS.items():
    RETURNS[_a] = _ret

person = G2.person
LATE = [0x1c4, 0x19e, 0x19f, 0x190, 0x191, 0x196, 0x1df, 0]
VERSIONS = [0xd3, 0xd4, 0xd5, 0xd7, 0xd8, 0xd9, 0xdb, 0xdc, 0xdd, 0xe0]


def u32(rec, a):
    return rec.mc.u32(a)


def i32(rec, a):
    return rec.mc.i32(a)


def third(v):
    return int(v / 3)


def set_version(rec, r, p=0.6):
    if r.random() < p:
        rec.i16(rec.w.match + 6, r.choice(VERSIONS))


# -- the leaves ------------------------------------------------------------------------

def gen_roll(fn, off):
    def gen(rec, r):
        out = reseed(rec, r, MATCH_RANDOM)
        p = person(rec, r)
        if r.random() < 0.8:
            rec.i32(p + off, r.choice([-1, 0, 1, 2, 3, 10, 20, 100, r.randint(0, 200), r.randint(-100000, 100000)]))
        return out + [(F410[fn], p, [])]
    return gen


def gen_pending(rec, r):
    m = rec.w.match
    team = r.choice(rec.w.teams)
    v = r.choice([team, 0, rec.w.teams[0], rec.w.teams[1], rand_i32(r) & 0xffffffff])
    if r.random() < 0.6:
        rec.i32(m + 0x42684, r.choice([v, v, team, 0, v + 1]))
    return [(F410[0x008f4420], m, [v & 0xffffffff])]


def gen_clear_pending(rec, r):
    m = rec.w.match
    rec.i32(m + 0x42684, r.choice([0, rand_i32(r), rec.w.teams[0]]))
    rec.i32(m + 0x42688, r.choice([-1, 0, 3, rand_i32(r)]))
    return [(F410[0x008cda60], m, [])]


def gen_forget(rec, r):
    m = rec.w.match
    rec.i32(m + 0x42408, r.choice([0, 0] + rec.w.players))
    rec.i32(m + 0x1ec, r.choice([-1, 0, 5, rand_i32(r)]))
    return [(F410[0x008cda30], m, [])]


def spot(rec, r, p):
    mc = rec.mc
    b = mc.u32(rec.w.match + 0x68)
    W_, L_ = mc.i32(p + 0x7c), mc.i32(p + 0x78)
    k = r.random()
    if k < 0.3:
        return mc.i32(p + 0x48) + r.randint(-60, 60), mc.i32(p + 0x4c) + r.randint(-60, 60)
    if k < 0.6:
        return mc.i32(b + 0x30) + r.randint(-80, 80), mc.i32(b + 0x34) + r.randint(-80, 80)
    if k < 0.7:
        return mc.i32(p + 0x48), mc.i32(p + 0x4c)
    return r.randint(-20, W_ + 20), r.randint(-20, L_ + 20)


def paces(rec, r, p):
    return r.choice([0, 1, 5, 10, 20, 30, 31, 40, 60, r.randint(-5, 120), rand_i32(r)])


PATH_FLAGS = [0, 1, 2, 4, 0x10, 0x20, 0x40, 0x80, 0x100, 0x180, 0x200, 0x400, 0x800, 0x1000, 0x2000]


def gen_arrival(rec, r):
    out = reseed(rec, r, MATCH_RANDOM)
    p = person(rec, r)
    x, y = spot(rec, r, p)
    fl = 0
    for _ in range(r.choice([0, 1, 1, 2, 3])):
        fl |= r.choice(PATH_FLAGS)
    if r.random() < 0.1:
        fl = r.getrandbits(32)
    if r.random() < 0.2:
        fl |= 8
    set_version(rec, r, 0.3)
    return out + [(F410[0x008ca350], p, [x & 0xffffffff, y & 0xffffffff, paces(rec, r, p) & 0xffffffff, fl])]


def gen_past_line(rec, r):
    """008f8f30: the side (argument vs MATCH +0x88 / +0x8c / +0x5ebc), the
    0x20000 bit and +0x4268c, the ball's resting y against p's +0x84, the
    +0xb90 window (10 - b90 / 3 around 1 and 0), and the tick figures on
    the -2 edge."""
    w, mc = rec.w, rec.mc
    m = w.match
    p = person(rec, r)
    b = mc.u32(m + 0x68)
    t0, t1 = mc.u32(m + 0x88), mc.u32(m + 0x8c)
    if r.random() < 0.5:
        rec.i32(m + 0x5ebc, r.choice([t0, t1, t0, t1, 0]))
    if r.random() < 0.5:
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) ^ r.choice([0x20000, 0x20000, 1, 0x10000, 0x40000, 0x20001,
                                                          r.getrandbits(32)]))
    if r.random() < 0.5:
        rec.i8(m + 0x4268c, r.choice([0, 1, 0x80]))
    team = r.choice([t0, t1, t0, t1, mc.u32(p + 0x6c), 0])
    y84 = mc.i32(p + 0x84)
    if r.random() < 0.7:
        rec.i32(b + 0x40, r.choice([y84, y84 + 1, y84 - 1, y84 + r.randint(-300, 300), r.randint(-20, 1120)]))
    b90 = r.choice([0, 1, 2, 3, 24, 25, 26, 27, 28, 29, 30, 31, 33, -1, -3, -4, 100, r.randint(-30, 60)])
    if r.random() < 0.8:
        rec.i32(p + 0xb90, b90)
    b90 = mc.i32(p + 0xb90)
    span = 10 - third(b90)
    d = max(span, 1)
    half = int(span / 2)
    k = r.random()
    if k < 0.6:
        f08 = r.choice([r.randint(0, 50), r.randint(-50, 0), r.randint(-100000, 100000), rand_i32(r)])
        rec.i32(b + 0x3f08, f08)
        rem = int(f08 - d * int(f08 / d))
        # rem + ef4 - half on -3 .. 0
        rec.i32(b + 0x3ef4, half - rem + r.choice([-3, -2, -2, -1, -1, 0, 1]))
    elif k < 0.8:
        rec.i32(b + 0x3ef4, r.choice([-1000, -2, -1, 0, 1, rand_i32(r)]))
    return [(F410[0x008f8f30], p, [team & 0xffffffff])]


def gen_nearest_ball(rec, r):
    """008f7250: the side's cell (0, p, another man), the side byte, the
    tick +0xd0, the men of p's team (G2.nearest_setup)."""
    w, mc = rec.w, rec.mc
    m = w.match
    p = person(rec, r)
    team = mc.u32(p + 0x6c)
    men = G2.nearest_setup(rec, r, team)
    side = mc.i8(p + 0x74)
    if r.random() < 0.2:
        rec.i8(p + 0x74, r.choice([0, 1]))
        side = mc.i8(p + 0x74)
    cell = m + 0x423f0 + 4 * side
    rec.i32(cell, r.choice([0, 0, 0, p, r.choice(w.players)]))
    if r.random() < 0.5:
        rec.i32(m + 0x423f0 + 4 * (1 - side if side in (0, 1) else 0), r.choice([0, p, r.choice(w.players)]))
    now = mc.i32(m + 0xb0)
    b = mc.u32(m + 0x68)
    if r.random() < 0.7:
        rec.i32(m + 0xd0, r.choice([now, now + 1, now + r.randint(0, 30), mc.i32(b + 8), mc.i32(b + 4),
                                    now - r.randint(1, 5)]))
    if men and r.random() < 0.3:
        # p on the ball's point at +0xd0 (he wins), or level with another man
        q = r.choice(men)
        for o in (0x38, 0x3c, 0x48, 0x4c, 0x34):
            rec.i32(p + o, mc.i32(q + o))
    return [(F410[0x008f7250], p, [])]


def box_spot(rec, r, p):
    mc = rec.mc
    W_, L_ = mc.i32(p + 0x7c), mc.i32(p + 0x78)
    cx = W_ // 2
    depth = r.choice([0, 20, 60, 120, 165, 166, 200])
    y = r.choice([depth, L_ - depth, r.randint(0, L_)])
    x = r.choice([cx + r.randint(-200, 200), cx, r.randint(0, W_)])
    return x, y


def gen_feet(rec, r):
    """0090f5c0: +0x882 bit 1, +0x8a2, the LATE actions, the box rule at the
    restart spot, the ball's height at the tick on 15."""
    w, mc = rec.w, rec.mc
    m = w.match
    p = person(rec, r)
    b = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    base, end = mc.i32(b + 4), mc.i32(b + 8)
    t = r.choice([now, now + 1, r.randint(base, max(base, end)), base, end, end + r.randint(1, 5),
                  now - r.randint(1, 3)])
    if r.random() < 0.6:
        rec.i16(p + 0x882, mc.u16(p + 0x882) ^ r.choice([1, 1, 0x200, 0x100]))
    if r.random() < 0.4:
        rec.i8(p + 0x8a2, r.choice([0, 0, 1]))
    if r.random() < 0.5:
        rec.i32(p + 0x8f4, r.choice(LATE + [mc.i32(p + 0x8f4)]))
    if r.random() < 0.5:
        x, y = box_spot(rec, r, p)
        rec.i32(m + 0x6d0, x)
        rec.i32(m + 0x6d4, y)
    if base <= t <= end and t - base < 990 and r.random() < 0.7:
        e = b + 0x58 + (t - base) * 16
        rec.i32(e + 8, r.choice([0, 1, 13, 14, 15, 16, 30, -1]))
    if r.random() < 0.2:
        rec.i16(p + 0x50, r.choice([0, 90, 180, 270, 359, r.randint(0, 359)]))
    return [(F410[0x0090f5c0], p, [t & 0xffffffff])]


# -- 0090f900 --------------------------------------------------------------------------

SAMPLE_FLAGS = [0x100a, 0x108a, 0x19088, 0x1a, 0x201a, 0x300a, 0x4546, 0x455a, 0x514a, 0x54ca, 0x554a]
BITS = [1, 2, 4, 8, 0x10, 0x20, 0x40, 0x80, 0x100, 0x200, 0x400, 0x800, 0x1000, 0x2000, 0x4000, 0x8000,
        0x10000]
HEIGHTS = [0, 1, 9, 10, 11, 12, 13, 14, 15, 16, 19, 20, 21, 22, 30, -1]


def flags_of(r):
    k = r.random()
    if k < 0.35:
        f = r.choice(SAMPLE_FLAGS)
        for _ in range(r.choice([0, 0, 1, 2])):
            f ^= r.choice(BITS)
        return f
    f = 0
    for bt in BITS:
        if r.random() < 0.3:
            f |= bt
    return f


def path_entries(rec, r, p, lo, hi):
    """Rewrite some points of the ball's path in [lo, hi]: heights on the
    thresholds (15, 20, 10, 12, the +0xbb0 limits), tags on 15 / 16, x on
    p's +0x80 +- 0xdc, y on 0xb4 / L - 0xb4."""
    mc = rec.mc
    b = mc.u32(rec.w.match + 0x68)
    base = mc.i32(b + 4)
    lim = third(mc.i32(p + 0xbb0) + 2)
    hs = HEIGHTS + [lim + k for k in (0x10, 0x11, 0x13, 0x11 - 3, 0x11 - 2, 0x13 - 5, 0x13 - 3, 0x13 - 2)]
    hs += [h + 1 for h in hs[-8:]]
    x80, L_, W_ = mc.i32(p + 0x80), mc.i32(p + 0x78), mc.i32(p + 0x7c)
    xs = [x80 - 0xdc, x80 - 0xdb, x80 + 0xdc, x80 + 0xdb, x80, -1, -6, 0, W_, W_ + 1, W_ + 7]
    ys = [0xb4, 0xb3, L_ - 0xb4, L_ - 0xb3, -1, -4, 0, L_, L_ + 1, L_ + 5]
    end_y = L_ if mc.u8(p + 0x5b) else 0
    p_field = r.choice([0.05, 0.2, 0.5, 1.0])
    for t in range(max(lo, base), min(hi, base + 990) + 1):
        if r.random() > p_field:
            continue
        e = b + 0x58 + (t - base) * 16
        k = r.random()
        if k < 0.5:
            rec.i32(e + 8, r.choice(hs))
        elif k < 0.6:
            rec.i32(e + 8, r.randint(0, 60))
        if r.random() < 0.3:
            rec.i32(e + 0xc, r.choice([14, 15, 16, 17, 0, 100]))
        if r.random() < 0.15:
            rec.i32(e, r.choice(xs))
        if r.random() < 0.15:
            rec.i32(e + 4, r.choice(ys))
        if r.random() < 0.15:
            # a point within 100 of the goal mouth +0x80 / (0 or +0x78)
            rec.i32(e, x80 + r.randint(-75, 75))
            rec.i32(e + 4, end_y + r.choice([-1, 1]) * r.randint(0, 75))
        if r.random() < 0.15:
            # a point next to the player: the score is small
            rec.i32(e, mc.i32(p + 0x48) + r.randint(-3, 3))
            rec.i32(e + 4, mc.i32(p + 0x4c) + r.randint(-3, 3))


def window(rec, r, p, flags):
    """The window's limits: the restart men and ticks (+0x42408 / +0x1ec,
    +0x423dc / +0x423e0, their +0x34), the ball's +8 / +0xc / +0x10 /
    +0x3ef8 / +0x3ef0 and the ticks +0xb0 / +0xd0, around the window."""
    w, mc = rec.w, rec.mc
    m = w.match
    b = mc.u32(m + 0x68)
    base, end = mc.i32(b + 4), mc.i32(b + 8)
    now = mc.i32(m + 0xb0)
    if r.random() < 0.15 and end - base > 3:
        now = r.choice([base, base + 1, end - 1, end, end + 1, r.randint(base, end)])
        rec.i32(m + 0xb0, now)
    if r.random() < 0.2:
        end2 = min(base + 980, end + r.randint(-20, 200))
        rec.i32(b + 8, max(base, end2))
        end = mc.i32(b + 8)
    start = now + (0 if flags & 0x20 else 1)
    ticks = [start - 1, start, start + 1, end, end - 1, end + 1, -1, -2, 0,
             r.randint(start, max(start, end)), r.randint(start, max(start, end))]
    for key, man in ((0x1ec, 0x42408), (0x423e0, 0x423dc)):
        if r.random() < 0.6:
            rec.i32(m + man, r.choice([0, r.choice(w.players), r.choice(w.players)]))
        if r.random() < 0.7:
            rec.i32(m + key, r.choice(ticks))
        q = mc.u32(m + man)
        if q and r.random() < 0.6:
            v = mc.i32(m + key)
            rec.i32(q + 0x34, r.choice([v, v + 1, v - 1, v - 20, v + 20]))
    if r.random() < 0.5:
        rec.i32(b + 0xc, r.choice(ticks))
    if r.random() < 0.5:
        rec.i32(b + 0x10, r.choice(ticks + [start + 2]))
    if r.random() < 0.4:
        rec.i32(b + 0x3ef8, r.choice(ticks + [now, now - 1, now + 1]))
    if r.random() < 0.4:
        rec.i32(b + 0x3ef0, r.choice([mc.u32(p + 0x70), mc.u32(p + 0x70), 0, rand_i32(r)]))
    if r.random() < 0.4:
        rec.i32(m + 0xd0, r.choice([now - 1, now, now + 1, end - 1, end, end + 1]))
    if r.random() < 0.3:
        rec.i32(b + 0x3c, r.choice([-5, 0, 1, mc.i32(p + 0x7c), mc.i32(p + 0x7c) + 1, r.randint(0, 749)]))
        rec.i32(b + 0x40, r.choice([-5, 0, 1, mc.i32(p + 0x78), mc.i32(p + 0x78) + 1, r.randint(0, 1099)]))
    return start, end


def gen_intercept(rec, r):
    w, mc = rec.w, rec.mc
    m = w.match
    out = reseed(rec, r, MATCH_RANDOM)
    p = person(rec, r)
    flags = flags_of(r)
    set_version(rec, r, 0.6)
    start, end = window(rec, r, p, flags)
    path_entries(rec, r, p, start, mc.i32(mc.u32(m + 0x68) + 8))
    if r.random() < 0.1:
        # high points coming ever nearer the player: each is a new best,
        # the 0x10 rule stops at the second
        flags = 0x10 | r.choice([0, 0x20, 0x200, 0x1000, 0x40]) | r.choice([0, 0, 0x400])
        if flags & 0x400:
            # the first points before the ball's tick +0xc: the score drops to <= 0
            rec.i32(mc.u32(m + 0x68) + 0xc, start + r.choice([0, 0, 1, 3]))
        b = mc.u32(m + 0x68)
        base = mc.i32(b + 4)
        lim = third(mc.i32(p + 0xbb0) + 2) + 0x10
        n = min(end, base + 980) - max(start, base) + 1
        px, py = mc.i32(p + 0x48), mc.i32(p + 0x4c)
        for j, t in enumerate(range(max(start, base), min(end, base + 980) + 1)):
            e = b + 0x58 + (t - base) * 16
            rec.i32(e, px + 3 * (n - j))
            rec.i32(e + 4, py)
            rec.i32(e + 8, lim + r.choice([1, 1, 2, 10, 0]))
            rec.i32(e + 0xc, 100)
    if r.random() < 0.05:
        # nothing on the path qualifies (bit 0x800, every height 0): the
        # 0x40 fallback takes a restart tick inside the path
        flags = 0x40 | 0x800 | r.choice([0x2000, 0x4000, 0x6000]) | r.choice([0, 0x20])
        b = mc.u32(m + 0x68)
        base = mc.i32(b + 4)
        for t in range(max(start, base), min(end, base + 980) + 1):
            rec.i32(b + 0x58 + (t - base) * 16 + 8, 0)
        now = mc.i32(m + 0xb0)
        hi = min(mc.i32(b + 8) - 1, base + 980)
        if hi >= now + 1:
            for key, man in ((0x1ec, 0x42408), (0x423e0, 0x423dc)):
                rec.i32(m + man, r.choice(w.players))
                rec.i32(m + key, r.randint(now + 1, hi))
    if flags & 0x40 and r.random() < 0.5:
        # the fallback's point off the pitch (clamped to 0 .. +0x7c / +0x78)
        b = mc.u32(m + 0x68)
        base = mc.i32(b + 4)
        key = r.choice([0x1ec, 0x423e0, 0xd0])
        t = mc.i32(m + key)
        if base <= t < base + 990:
            e = b + 0x58 + (t - base) * 16
            W_, L_ = mc.i32(p + 0x7c), mc.i32(p + 0x78)
            rec.i32(e, r.choice([-3, -1, 0, W_, W_ + 1, W_ + 20, r.randint(0, W_)]))
            rec.i32(e + 4, r.choice([-3, -1, 0, L_, L_ + 1, L_ + 20, r.randint(0, L_)]))
    if r.random() < 0.6:
        rec.i16(p + 0x882, mc.u16(p + 0x882) ^ r.choice([1, 2, 4, 6, 1, 0x200]))
    if r.random() < 0.3:
        rec.i8(p + 0xaa7, r.choice([0, 0, 1]))
    q = mc.u32(m + 0x42408)
    if q and r.random() < 0.4:
        rec.i8(q + 0x9c1, r.choice([0, 1]))
    if r.random() < 0.4:
        rec.i32(p + 0xbb0, r.choice([-2, 0, 1, 10, 20, 32, 40, 60, r.randint(-10, 100)]))
    if r.random() < 0.4:
        rec.i32(p + 0xb90, r.choice([-5, -4, 0, 1, 19, 21, 50, r.randint(-10, 100)]))
    if r.random() < 0.3:
        rec.i32(p + 0xb8c, r.choice([-2, -1, 0, 10, 32, r.randint(-5, 60)]))
    if r.random() < 0.3:
        rec.i8(p + 0x7be, r.choice([-128, -21, -20, -19, -1, 0, 1, 2, 20, 127]))
    if r.random() < 0.3:
        rec.i32(p + 0xc30, r.choice([0, 1, 10, 11, 12, 20, 100]))
    if r.random() < 0.3:
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) ^ r.choice([0x20000, 0x20000, 1, 0x10000, 0x40000, r.getrandbits(32)]))
    if r.random() < 0.3:
        rec.i8(m + 0x4268c, r.choice([0, 1]))
    if r.random() < 0.3:
        t0, t1 = mc.u32(m + 0x88), mc.u32(m + 0x8c)
        rec.i32(m + 0x5ebc, r.choice([t0, t1]))
    if r.random() < 0.3:
        x, y = box_spot(rec, r, p)
        rec.i32(m + 0x6d0, x)
        rec.i32(m + 0x6d4, y)
    if r.random() < 0.3:
        g = mc.u32(mc.u32(p + 0x6c) + 0x444)
        if g:
            rec.i8(g + 0x890, r.choice([0, 1]))
    if r.random() < 0.2:
        rec.i8(p + 0x5b, r.choice([0, 1]))
    cells = w.cells
    return out + [(F410[0x0090f900], p, [cells, cells + 4, cells + 8, flags])]


def gen_tie(rec, r):
    """0090f900 with scores observable to the unit: the path holds two kinds
    of point at the same distance from the player (offsets (a, b) and
    (b, a)), one kind sitting on a threshold (height 20 / 21 / 0 / 1 / the
    +0xbb0 limits, x on +0x80 +- 0xdc or +- 1, 100 / 101 from the goal
    mouth, distance 25 / 0), in either order: a later point wins only when
    its score is strictly lower, so a change of one in a score shows."""
    w, mc = rec.w, rec.mc
    m = w.match
    out = reseed(rec, r, MATCH_RANDOM)
    p = person(rec, r)
    set_version(rec, r, 0.4)
    flags = r.choice([0, 0, 1, 4, 0x100, 0x200, 0x80, 0x800, 0x400, 0x1000, 0x10, 2, 0x20]) | \
        r.choice([0, 0, 0x20, 1, 4, 0x400, 0x1000, 0x10000])
    if r.random() < 0.2:
        flags |= r.choice(BITS)
    if r.random() < 0.3:
        # the box-edge (0x100) and height (0x80) rules of the 0x200 branch
        flags = 0x200 | r.choice([0x100, 0x80, 0, 0x100 | 0x400])
    start, end = window(rec, r, p, flags)
    b = mc.u32(m + 0x68)
    base = mc.i32(b + 4)
    lo, hi = max(start, base), min(end, base + 980)
    if hi < lo:
        return out + [(F410[0x0090f900], p, [w.cells, w.cells + 4, w.cells + 8, flags])]
    x80, L_ = mc.i32(p + 0x80), mc.i32(p + 0x78)
    endy = L_ if mc.u8(p + 0x5b) else 0
    lim = third(mc.i32(p + 0xbb0) + 2)
    kind = r.choice(['dx', 'edge', 'mouth', 'near', 'h', 'h'])
    a, bb = r.randint(0, 40), r.randint(0, 40)
    if kind == 'dx':                  # the point 1 / 0 / -1 off +0x80 (flag 4)
        X = x80 + r.choice([-1, 0, 1, 2, -2])
        px, py = X - a, r.randint(200, 900)
    elif kind == 'edge':              # x on +0x80 -+ 0xdc / y on 0xb4 (flag 1)
        X = x80 + r.choice([-0xdc, -0xdb, -0xdd, 0xdc, 0xdb, 0xdd])
        px, py = X - a, r.choice([0xb4 - bb, L_ - 0xb4 - bb, r.randint(0, L_)])
    elif kind == 'mouth':             # 100 / 101 from the goal mouth (flag 0x100)
        dd = r.choice([99, 100, 101])
        X, Y = r.choice([(x80 + dd, endy), (x80 - dd, endy), (x80, endy + dd), (x80, endy - dd)])
        px, py = X - a, Y - bb
    elif kind == 'near':              # distance 25 (3s against s + 50), 0, 1
        a, bb = r.choice([(25, 0), (0, 25), (0, 0), (1, 0), (24, 0), (26, 0), (3, 4)])
        px, py = mc.i32(p + 0x48), mc.i32(p + 0x4c)
    else:
        px, py = mc.i32(p + 0x48), mc.i32(p + 0x4c)
    rec.i32(p + 0x48, px)
    rec.i32(p + 0x4c, py)
    hs = [0, 1, 2, 9, 10, 11, 12, 13, 14, 15, 16, 19, 20, 21, 22] + \
        [lim + k for k in (0x10, 0x11, 0x12, 0x13, 0x14, 0xe, 0xf, 0x10 - 1)]
    hA, hB = r.choice(hs), r.choice(hs)
    if kind == 'h' or r.random() < 0.5:
        hA = r.choice([20, 20, 0, 1, 10, 12, 13, 15] + hs)
        hB = hA + r.choice([-1, 1])
    A = (px + a, py + bb, hA)
    B = (px + bb, py + a, hB)
    if r.random() < 0.5:
        A, B = B, A
    n = hi - lo + 1
    kb = r.randrange(n) if r.random() < 0.5 else min(n - 1, r.randint(0, 3))
    for j, t in enumerate(range(lo, hi + 1)):
        e = b + 0x58 + (t - base) * 16
        x, y, h = B if (j == kb or (j > kb and r.random() < 0.1)) else A
        if r.random() < 0.1 and j != kb:
            h = r.choice(hs)
        rec.i32(e, x)
        rec.i32(e + 4, y)
        rec.i32(e + 8, h)
        rec.i32(e + 0xc, 100 if kind == 'h' else r.choice([100, 100, 100, 16, 15]))
    if flags & 0x400 and r.random() < 0.7:
        rec.i32(b + 0xc, lo + r.choice([0, 1, 3, 5, 6, -1]))
    if r.random() < 0.3:
        for off in (0x42404, 0x4240c, 0x423d8):
            rec.i32(m + off, r.choice([0, rand_i32(r), r.choice(w.players)]))
    return out + [(F410[0x0090f900], p, [w.cells, w.cells + 4, w.cells + 8, flags])]


GEN = {
    0x008f40b0: gen_roll(0x008f40b0, 0xc18), 0x008f40c0: gen_roll(0x008f40c0, 0xc20),
    0x008f4420: gen_pending, 0x008cda60: gen_clear_pending, 0x008ca350: gen_arrival,
    0x008cda30: gen_forget, 0x008f8f30: gen_past_line, 0x008f7250: gen_nearest_ball,
    0x0090f5c0: gen_feet, 0x0090f900: L.with_boundaries(gen_intercept, 3),
}
WEIGHT = {0x008f40b0: 0.3, 0x008f40c0: 0.3, 0x008f4420: 0.3, 0x008cda60: 0.2, 0x008cda30: 0.3,
          0x008ca350: 0.5, 0x008f8f30: 0.6, 0x008f7250: 0.5, 0x0090f5c0: 0.6, 0x0090f900: 2.0}

GROUPS = {}
for _fn, _gen in GEN.items():
    for _k in (0, 5):
        GROUPS[f'm4-p3c1-{_fn:08x}-{_k}'] = (G2.snap_any(_fn, _k), _gen, WEIGHT[_fn])
for _k in (0, 5):
    GROUPS[f'm4-p3c1-0090f900-tie{_k}'] = (G2.snap_any(0x0090f900, _k), L.with_boundaries(gen_tie, 2), 1.0)


# -- real call samples -> fixtures ----------------------------------------------

def write_real(fns):
    """Replay the 4a samples of fns (4.1.5 addresses) in the original; file
    the ones that reproduce as m4-p3c1-real-<fn>-<world>.json."""
    import collections
    import glob
    import json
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
    for old in glob.glob(os.path.join(oracle_lib.OUT, 'm4-p3c1-real-*.json')):
        os.remove(old)
    for (fn, ref), cases in out.items():
        wname = os.path.basename(ref)[:-5]
        group = f'm4-p3c1-real-{fn}-{wname}'
        doc = {'format': 2, 'exe': '4.1.5', 'group': group, 'world_ref': f'match-samples/{ref}', 'cases': cases}
        with open(os.path.join(oracle_lib.OUT, group + '.json'), 'w') as fh:
            json.dump(doc, fh, separators=(',', ':'))
    for fn in sorted(want):
        ok, bad, why = stats[fn]
        print(f'{fn}: {ok} reproduce, {bad} do not' + (f' (first: {why})' if why else ''))


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['samples']:
        fns = [int(a, 16) for a in argv[1:]] or sorted(FNS)
        write_real(fns)
    elif argv[:1] == ['cover']:
        fn = int(argv[1], 16)
        groups = [g for g in argv[2].split(',') if g] if len(argv) > 2 and argv[2] else \
            [g for g in GROUPS if g.startswith(f'm4-p3c1-{fn:08x}-')]
        n = int(argv[3]) if len(argv) > 3 else 500
        G2.GROUPS.update(GROUPS)
        G2.RETURNS.update(RETURNS)
        G2.cover(fn, FNS[fn][1], groups, n)
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
