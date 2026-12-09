"""P3-M2 fixture groups: more of the M5 batch (the match's outer layer) on
cm0304.exe 4.1.5, continuing groups_p3m1.py.

Part 1 adds cases that close the mutation gaps of P3-M1's ports: the
neighbouring bytes of the fields a function clears are made non-zero, so a
write one byte off shows.

  groups_p3m2.py samples [fn415 ...]          real samples -> fixtures m4-p3m2-real-*
  groups_p3m2.py cover <fn415> [n] [prefix]   branch-direction coverage of the groups
"""
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p2l as L                                # noqa: E402
import groups_p3m1 as M1                              # noqa: E402

P_ = M1.P_
# 4.1.5 -> 4.1.0 (closure-4.1.5.tsv a410), size, return kind
FNS = {
    0x008d1e30: (0x008c78e0, 361, None),
    0x00963b40: (0x009577e0, 469, None),
    0x00963d20: (0x009579c0, 627, None),
    0x00972850: (0x00965f10, 618, None),
    0x00972ad0: (0x00966190, 685, None),
    0x008ce980: (0x008c4430, 654, 'u16'),
    0x008cff50: (0x008c5a00, 735, 'u32'),
    0x00901600: (0x008f6e50, 878, None),
}
PADDED = {'00972850', '00972ad0', '008cff50'}     # they plan paths (008c6ef0): history padding masked
RETURNS = dict(M1.RETURNS)
for _f, (_a, _n, _k) in FNS.items():
    RETURNS[_a] = _k


def F(fn415):
    return (M1.FNS.get(fn415) or FNS[fn415])[0]


def rnd_bytes(rec, r, a, n, zero=0.2):
    rec.put(a, bytes(0 if r.random() < zero else r.randint(1, 255) for _ in range(n)))


# -- part 1: P3-M1 mutation gaps ---------------------------------------------------------

def gen_queue_bare_slot(rec, r):
    """008d2560 with the record it fills full of non-zero bytes (a dword
    write one byte off then leaves a byte behind)."""
    mc, m = rec.mc, rec.w.match
    n = r.choice([0, 1, 2, 3, 4, 4, 5])
    rec.i8(m + 0x41e24, n)
    if n < 5:
        rnd_bytes(rec, r, m + 0x41dac + 0x18 * n - 4, 0x18 + 8, 0.05)
    return [(F(0x008d2560), m, [r.choice([0x216c, r.getrandbits(16), r.getrandbits(32)])])]


def gen_stop_edges(rec, r):
    """008d0b70: the clear length on and around its cap 0x1e0, the event
    slots around the cap and the fields the stop resets (and their
    neighbours) non-zero, and the pressing commentary of the first team
    made to fire on its +0x584 check (event switch on, last comment long
    ago, +0x584 a multiple of every 7..11 draw, the MATCH point in the
    team's end)."""
    mc, m = rec.mc, rec.w.match
    tick = mc.i32(m + 0xb0)
    left = r.choice([0x1df, 0x1e0, 0x1e1, 0x1e2, 0x1e0, 0x1e1, 0, 1, 0x300, r.randint(0, 0x400)])
    rec.i32(m + 0xa0f3c, tick + 1 + left)
    at = m + 0x43190 + 4 * tick
    if 0 <= tick < 0x400:
        rnd_bytes(rec, r, at + 0x1d8, 0x10, 0.1)
        if P_(r, 0.3):
            rnd_bytes(rec, r, at, 0x20, 0.3)
    teams = [mc.u32(m + 0x88), mc.u32(m + 0x8c)]
    for t in teams:
        rnd_bytes(rec, r, t + 0x56c, 0x8, 0.1)
        rnd_bytes(rec, r, t + 0x57c, 0x10, 0.1)
    rnd_bytes(rec, r, m + 0x1f0, 0x8, 0.1)
    rnd_bytes(rec, r, m + 0x44, 0x8, 0.1)
    rnd_bytes(rec, r, m + 0xc8, 0x8, 0.1)
    rnd_bytes(rec, r, m + 0x4269a, 0x8, 0.1)
    rnd_bytes(rec, r, m + 0x42426, 0x8, 0.1)
    if P_(r, 0.7):
        rec.i8(m + 0x41da8, 1)
        rec.i32(m + 0xfc, tick - r.choice([0x3c1, 0x3c2, 0x1000]))
        t0 = teams[0]
        rec.i32(t0 + 0x584, r.choice([0, 27720, 27720 * 2, 7, r.randint(0, 50)]))
        ball = mc.u32(m + 0x68)
        n = mc.i32(ball + 0x20)
        rec.i32(m + 0x6d4, r.choice([0, 100, 299, 300, n - 300, n - 299, n - 1, r.randint(0, n)]))
    flags = r.choice([0x400, 0x4000, 0x401, 0x200, 0, r.getrandbits(18)])
    L.reseed(rec, r, L.MATCH_RANDOM)
    L.reseed(rec, r, 0x413d4)
    return [(F(0x008d0b70), m, [flags])]


def gen_upkeep_edges(rec, r):
    """0090af70 (P3-M1's gen_upkeep) plus: the MATCH tables it reads by
    offset full of distinct bytes, the history pointer +0x14 cleared with
    non-zero neighbours, the stamina left on 8999k / 9000k, the closing
    distance (manager +0x884) on 14 / 15, cubes summing to 499 / 500 over
    8000, the condition ceiling y = 9499 / 9500 / 9501 (phase 0xd4..0xda),
    and negative +0xb18 / a high +0xb1c byte."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    calls = M1.gen_upkeep(rec, r)
    p = calls[0][1]
    rnd_bytes(rec, r, m + 0xa0da8, 0x34, 0.05)
    rnd_bytes(rec, r, m + 0xa0f10, 0x2c, 0.05)
    for o in range(0xa0da8, 0xa0ddc, 4):
        if P_(r, 0.5):
            rec.i32(m + o, r.randint(-2000, 2000))
    for o in range(0xa0f10, 0xa0f3c, 4):
        if P_(r, 0.5):
            rec.i32(m + o, r.randint(0, 300))
    k = r.random()
    rc = mc.u32(p + 0xc60)
    ph = mc.u16(m + 6)
    if k < 0.04:
        rec.i32(p + 0x14, 0)
        rec.i8(p + 0x13, r.randint(1, 255))
        rec.i8(p + 0x18, r.randint(1, 255))
    elif k < 0.08:
        rec.i32(m + 0x6c8, pick([1, 0x20001, 0x10001]))
    if P_(r, 0.25):
        kk = 1 if ph < 0xdb else 100
        rec.i32(p + 0xb4, mc.i32(p + 0xb8) + pick([8999 * kk, 9000 * kk - 1, 9000 * kk, 0x2134 * kk - 1, 6000 * kk + 1]))
    if P_(r, 0.2):
        # the closing distance through the manager's +0x884 (role bit 0x800000 only)
        rec.i32(p + 0xc68, 0x800000)
        rec.i32(p + 0xc78, 0)
        mg = mc.u32(mc.u32(p + 0x6c) + 0x444)
        rec.i8(mg + 0x878, 0)
        rec.i8(mg + 0x890, 0)
        rec.i8(mg + 0x880, 0)
        rec.i8(mc.u32(p + 0x6c) + 0x570, 0)
        rec.i32(mg + 0x884, pick([14, 15, 16, 6, 7, 8]))
        rec.i32(p + 0xb4, mc.i32(p + 0xb8) + 1000000)
        rec.i16(p + 0x882, pick([0, 0x10, 0x30]))
    if P_(r, 0.3):
        # record bytes that put the early cube sum or the late ceiling on its bound
        for o in range(0x13, 0x3c):
            rec.i8(rc + o, 0)
        rec.i8(rc + 0xe, 0)
        rec.i8(rc + 0x14, 0)
        rec.i8(rc + 0xf, pick([0, 1, 2, 3]))
        rec.i8(p + 0xaa5, 0)
        rec.i8(p + 0xaa6, 0)
        if ph < 0xd4:
            for o, v in zip((0x15, 0x34, 0x36, 0x37, 0x39), pick([(7, 4, 4, 3, 1), (5, 5, 5, 5, 0), (5, 5, 5, 5, 1)])):
                rec.i8(rc + o, v)
        else:
            rec.i16(m + 6, pick([0xd4, 0xd5, 0xda]))
            e, r14, bs = pick([(0, 1, (10, 3, 3, 1)), (0, 0, (11, 2, 0, 0)), (1, 1, (6, 5, 0, 0)), (0, 0, (11, 2, 0, 1))])
            rec.i8(rc + 0xe, e)
            rec.i8(rc + 0x14, r14)
            for o, v in zip((0x15, 0x31, 0x36, 0x39), bs):
                rec.i8(rc + o, v)
            rec.i8(rc + 0x19, pick([0, 1]))
        rec.i32(p + 0xa8c, pick([9600, 12000, 20000, 9000, r.randint(0, 20000)]))
    if P_(r, 0.15):
        rec.i32(p + 0xb18, pick([-1, -2, -0x100, 0x100]))
        rec.i32(p + 0xb1c, pick([0, 0x1000000, 0x100]))
    if P_(r, 0.2):
        rec.i8(p + 0xaa2, pick([0, 1]))
        rec.i8(p + 0xaa3, pick([0, 1]))
        rec.i8(p + 0xa8c, 0)
        rec.i32(p + 0xa8c, pick([0, 1000, 5000, 7000, 8000]))
    return calls


def gen_squad_upkeep_edges(rec, r):
    """0095d4a0 (P3-M1's gen_squad_upkeep) plus flag words that separate
    the masks it tests, action words one byte off 0x1df, and the team
    words around +0x574 non-zero."""
    mc = rec.mc
    pick = r.choice
    calls = M1.gen_squad_upkeep(rec, r)
    t = calls[0][1]
    rnd_bytes(rec, r, t + 0x570, 0xc, 0.1)
    for q in M1.squad(mc, t):
        if P_(r, 0.3):
            rec.i16(q + 0x882, pick([0x5, 0x101, 0x105, 0x405, 0x104, 0x4, 0x6, 0x204]))
        if P_(r, 0.08):
            k = r.random()
            if k < 0.3:
                rec.i32(q + 0x8f4, 0x1e0)
            elif k < 0.55:
                rec.i32(q + 0x8f4, 1)
                rec.i8(q + 0x8f3, 0xdf)
            elif k < 0.8:
                rec.i32(q + 0x8f4, 0x0001df00 | r.randint(0, 255))
                rec.i8(q + 0x8f8, 0)
            else:
                rec.i32(q - 0x8f4, 0x1df)
    return calls


# -- part 2: shared pieces ------------------------------------------------------------------

def restart_state(rec, r, w):
    """The MATCH flag word bits of the restart queries (0x1000 .. 0x10000),
    the restart kind, the restart-under-way word and the holder's action
    byte."""
    mc, m = rec.mc, w.match
    f = mc.u32(m + 0x6c8) & ~0x1f000
    for bit in (0x1000, 0x2000, 0x4000, 0x8000, 0x10000):
        if P_(r, 0.12):
            f |= bit
    rec.i32(m + 0x6c8, f)
    rec.i32(m + 0x5ec4, r.choice([0, 1, 2, 3, 4, 5, 5, 6, 6, 9, 10, 15, mc.i32(m + 0x5ec4)]))
    rec.i32(m + 0x42424, r.choice([0, 0, 0, 1]))
    h = r.choice([0, 0, r.choice(w.players)])
    rec.i32(m + 0x423f8, h)
    if h:
        rec.i8(h + 0x9c4, r.choice([0, 0x40, 0x80, 0x100 & 0xff, 0x200 & 0xff, 4, 0xc0, r.getrandbits(8)]))
        rec.i8(h + 0x9c5, r.choice([0, 0, 1, 2, 4, r.getrandbits(8)]))
    return h


def draws(rec, r, call, rounds=2):
    return M1.draws(rec, r, call, rounds)


# -- 008d1e30 shown condition ----------------------------------------------------------------

A8C = [1, 2, 499, 500, 1499, 1500, 9499, 9500, 10499, 10500, 0, -1, -500, -501, 7000, 33000]


def gen_shown_condition(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    rec.i8(m + 0x4277c, pick([3, 10, 11, 12, 13, 15, 20, 0, 0xff, mc.u8(m + 0x4277c)]))
    lim = mc.u8(m + 0x4277c) - 10
    # bytes next to fields read whole (a read one off would see them)
    rec.i8(m + 0x4267b, r.choice([0, r.randint(1, 255)]))
    rec.i8(mc.u32(m + 0x90) + 0x564, r.choice([0, 0, 0x80, 1]))
    for t in w.teams:
        g = mc.u32(t + 0x444)
        rec.i8(g + 0xd33, r.choice([0, r.randint(1, 255)]))
        rec.i8(g + 0xd38, r.choice([0, r.randint(1, 255)]))
    rec.i32(m + 0x4267c, pick([0, 0, r.choice(w.players)]))
    low = P_(r, 0.15)          # every condition at most 1: the first compare decides
    o84 = mc.u32(m + 0x84)
    if o84 and P_(r, 0.2):
        rec.i8(o84 + 0x564, pick([0, 1, 2]))
    vals = []
    for t in w.teams:
        sq = M1.squad(mc, t)
        n = len(sq)
        rec.i8(t + 0x564, pick([n, n, n, 0, 1, 11, 12, min(n, 15), r.randint(0, n), -1, 0x80]))
        for q in sq:
            if P_(r, 0.5):
                v = pick(A8C + vals + [r.randint(-2000, 12000)])
                if low:
                    v = pick([0, 1, 1, -1])
                rec.i32(q + 0xa8c, v)
                vals.append(v)
            rc = mc.u32(q + 0xc60)
            if P_(r, 0.5):
                rec.i8(rc + 0x1f, pick([0, 1, 2, 0xff, 0x80, 0x7f, lim, lim + 1, lim - 1, r.getrandbits(8)]))
            if P_(r, 0.3):
                rec.i32(rc + 4, r.getrandbits(32))
    return [(F(0x008d1e30), m, [])]


# -- 00963b40 / 00963d20 half-time talks -------------------------------------------------------

def gen_talk(fn415):
    def gen(rec, r):
        w, mc, m = rec.w, rec.mc, rec.w.match
        pick = r.choice
        t = M1.team_of(rec, r)
        o = mc.u32(t + 0x28)
        M1.shake_pitch(rec, r, t, 0.3)
        for x in (t, o):
            if P_(r, 0.7):
                rec.i8(x + 4, r.randint(0, 3))
                rec.i8(x + 0x4ac, r.randint(0, 4))
        mg = mc.u32(t + 0x444)
        diff = ((mc.i8(t + 0x4ac) - mc.i8(o + 0x4ac) - mc.i8(o + 4) + mc.i8(t + 4) + 128) & 0xff) - 128
        rec.i32(mg + 0x8cc, pick([diff, diff - 1, diff + 1, diff - 3, diff + 3, 0, -1, 1, r.randint(-5, 5)]))
        for q in M1.squad(mc, t):
            if P_(r, 0.6):
                rec.i8(q + 0x818, pick([0, 1, 5, 9, 10, 11, 19, 20, 21, 0x7f, 0x80, 0xff, r.randint(0, 20)]))
            for o2, vs in ((0xc44, [6, 7]), (0x368, [10, 11]), (0xc3c, [0, 5, 10, 20]), (0xc40, [6, 7, 0, 20]),
                           (0x384, [0x16, 0x17])):
                if P_(r, 0.4):
                    rec.i32(q + o2, pick(vs + [r.randint(0, 25)]))
        return draws(rec, r, (F(fn415), t, []), 3)
    gen.__name__ = f'gen_talk_{fn415:08x}'
    return gen


# -- 00972850 linesman, 00972ad0 referee ---------------------------------------------------------

def official_common(rec, r, p):
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    rec.i32(m + 0x5ebc, pick(w.teams))
    now = mc.i32(m + 0xb0)
    if P_(r, 0.3):
        rec.i32(p + 0x34, now + pick([-3, -1, 0, 1, 3]))
    return now


def gen_linesman(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    lm = [q for q in (mc.u32(m + 0x70), mc.u32(m + 0x74)) if q]
    p = pick(lm)
    rec.p2l2_mask = [p]          # history record padding (groups_p2l.mask_padding)
    official_common(rec, r, p)
    restart_state(rec, r, w)
    y = mc.i32(p + 0x4c)
    for t in w.teams:
        f = mc.u32(t + 0x52c)
        if f and P_(r, 0.8):
            base = r.randint(0, 1000)
            rec.i32(f + 0x4c, base + pick([-1, 0, 1, r.randint(-200, 200)]))
            rec.i32(f + 0x3c, base + pick([-1, 0, 1, r.randint(-200, 200)]))
            if P_(r, 0.5):
                rec.i32(p + 0x84, base + pick([-0x3d, -0x3c, -0x3b, 0x3b, 0x3c, 0x3d, 0]))
    if P_(r, 0.4):
        rec.i32(m + 0x6e4, y + pick([0x28 + 0x78, 0x28 + 0x79, 0x28 + 0x50, 0x28 + 0x51, -0x28 - 0x78, -0x28 - 0x79,
                                     -0x28 - 0x50, -0x28 - 0x51, 0x28, r.randint(-300, 300)]))
    return [(F(0x00972850), p, [])]


def gen_referee(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    p = mc.u32(m + 0x78)
    rec.p2l2_mask = [p]          # history record padding (groups_p2l.mask_padding)
    official_common(rec, r, p)
    rec.i8(m + 0xec, pick([0, 0, 0, 0, 0, 1]))
    h = restart_state(rec, r, w)
    if h and P_(r, 0.5):
        rec.i16(h + 0x882, pick([0, 1, 1, 0x41]))
        rec.i32(h + 0x4c, pick([0x1c1, 0x1c2, 0x1c3, r.randint(0, 1000)]))
    rec.i32(m + 0x5ec0, pick([0, r.choice(w.teams), r.choice(w.teams)]))
    for t in w.teams:
        if P_(r, 0.2):
            rec.i32(t + 0x534, pick([0, mc.u32(t + 0x534)]))
    ball = mc.u32(m + 0x68)
    rec.i32(ball + 8, mc.i32(ball + 0x3f20) + pick([-1, 0, 1, 5]))
    rec.i16(m + 6, pick([0xdc, 0xdd, 0xde, mc.u16(m + 6)]))
    rec.i32(m + 0x5ed4, pick([mc.u32(m + 0x5ebc), r.choice(w.teams), 0]))
    if P_(r, 0.3):
        rec.i32(p + 0x78, mc.i32(p + 0x78) + pick([0, 1]))
    if P_(r, 0.15):
        rec.i32(p + 0x80, pick([-1, 0, -2]))
    if P_(r, 0.2):
        # the restart-taker spot (queryDF0 via +0x6c8 bit 0x10000) on a tiny
        # pitch: targets land on the 100-margin clamps exactly
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x10000)
        rec.i32(p + 0x78, pick([298, 299, 300, 301]))
        rec.i32(p + 0x80, pick([-1, 0, -2, 1]))
    if P_(r, 0.15):
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x10000)
        rec.i32(p + 0x7c, pick([298, 299, 300, 301]))
        rec.i32(p + 0x80, pick([198, 199, 200, 201]))
    L_, W_ = mc.i32(p + 0x78), mc.i32(p + 0x7c)
    if P_(r, 0.5):
        rec.i32(p + 0x84, r.randint(0, L_))
    if P_(r, 0.4):
        rec.i32(m + 0x427a0, pick([r.randint(0, L_), mc.i32(p + 0x84) + pick([-1, 0, 1])]))
    if P_(r, 0.4):
        rec.i32(m + 0x6d0, pick([0, 1, 0x95, 0x96, W_ - 0x97, W_ - 0x96, r.randint(-100, W_ + 100)]))
        rec.i32(m + 0x6d4, pick([0, 1, 0x95, 0x96, L_ - 0x97, L_ - 0x96, r.randint(-100, L_ + 100)]))
    if P_(r, 0.3):
        rec.i32(m + 0x4279c, pick([0, W_, -W_, r.randint(-300, W_ + 300)]))
    return [(F(0x00972ad0), p, [])]


# -- 008ce980 shot outcome ---------------------------------------------------------------------

def gen_shot_outcome(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    ball = mc.u32(m + 0x68)
    cx = mc.i32(mc.u32(m + 0x7c) + 0x10)
    rec.i32(ball + 0x3ef8, pick([-2, -1, -1, 0, 1, 5, 0x800000, -0x1000000]))
    rec.i32(ball + 0x3efc, pick([0, 0, 1, 0x1000000, r.choice(w.players)]))
    rec.i32(ball + 0x3f10, pick([0x2bc, 0x2bb, 0x2bd, 0, -1, 0x2bc]))
    rec.i32(ball + 0x3f0c, pick([-2, -1, -1, -1, 0, 3, 0x800000, -0x1000000]))
    h = pick([26, 27, 28, 31, 32, 33, 46, 47, 48, 0, -5, 100, r.randint(-10, 120)])
    rec.i32(ball + 0x50, h)
    if P_(r, 0.4):
        wide = max(0, h - 27 + 40 + pick([-1, 0, 1]))
    else:
        wide = pick([0x27, 0x28, 0x29, 0x31, 0x32, 0x33, 0x63, 0x64, 0x65, 0, r.randint(0, 300)])
    if P_(r, 0.1):
        h, wide = pick([-14, -13, -12]), 1
        rec.i32(ball + 0x50, h)
    rec.i32(ball + 0x48, cx + pick([wide, -wide]))
    rec.i32(m + 0x1a0, pick([0x131, 0x132, 0x133, 0x134, 0x135, 0x136, 0x137, 0x138, mc.i32(m + 0x1a0)]))
    q = pick([0, r.choice(w.players), r.choice(w.players)])
    rec.i32(m + 0x1dc, q)
    for o in (0xa0f54, 0xa0f58, 0xa0f60):
        rec.i32(m + o, pick([0, 1, 5, -3, r.randint(-100, 100)]))
    if q and P_(r, 0.5):
        t = mc.u32(q + 0x6c)
        rec.i32(t + 0x598, pick([0, 1, 2, 3, r.randint(-5, 500)]))
    return [(F(0x008ce980), m, [pick([0, 0, 1, 0x100, 0xff])])]


# -- 008cff50 send the chaser ------------------------------------------------------------------

def gen_chaser(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    rec.p2l2_mask = list(w.players) + [q for t in w.teams for q in M1.squad(mc, t)]
    tick = mc.i32(m + 0xb0)
    rec.i32(m + 0x100, tick + pick([-1, 0, 1, 5]))
    ref = mc.u32(m + 0x78)
    rec.i32(ref + 0x88, pick([0, r.choice(w.players)]))
    rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) ^ (0x400 if P_(r, 0.5) else 0) ^ (1 if P_(r, 0.3) else 0))
    rec.i32(m + 0x42424, pick([0, 0, r.choice(w.players)]))
    rec.i16(m + 6, pick([0xcb, 0xcc, 0xcd, mc.u16(m + 6)]))
    if P_(r, 0.3):
        ball = mc.u32(m + 0x68)
        rec.i32(ball + 8, tick + pick([0, 1, 2, 5, 10, 20]))
    if 0 <= tick < 0x400 and P_(r, 0.5):
        for j in range(0x40):
            if tick + j < 0x400:
                rec.i32(m + 0x43190 + 4 * (tick + j), r.choice([0, 1, 2, 3]))
    for t in w.teams:
        M1.shake_pitch(rec, r, t, 0.1)
        mg = mc.u32(t + 0x444)
        rec.i8(mg + 0x890, pick([0, 0, 1]))
        rec.i8(mg + 0x880, pick([0, 0, 1]))
        if P_(r, 0.5):
            rec.i32(mg + 0x884, pick([0, 5, 10, 15, r.randint(-5, 20)]))
        if P_(r, 0.2):
            rec.i32(t + 0x534, pick([0, r.choice(w.players)]))
        for q in M1.squad(mc, t):
            if P_(r, 0.5):
                rec.i32(q + 0x64, pick([0x3b, 0x3c, 0x3d, 0xc7, 0xc8, 0xc9, 0, r.randint(-50, 2000)]))
            if P_(r, 0.2):
                rec.i32(q + 0x8f4, pick([0x1df, 0x1de, mc.i32(q + 0x8f4)]))
            if P_(r, 0.3):
                rec.i8(q + 0xaa7, pick([0, 1]))
            if P_(r, 0.3):
                rec.i16(q + 0x882, pick([0, 1, 0x41, mc.u16(q + 0x882)]))
            for o, vs in ((0xbcc, [0, 50, 200, 1000]), (0xbac, [0, 1, 10, 20]), (0xc38, [0, 20, 40]),
                          (0xc0, [0, 800, 1000, 2900, 3000, 3100])):
                if P_(r, 0.3):
                    rec.i32(q + o, pick(vs + [r.randint(0, 3000)]))
    return draws(rec, r, (F(0x008cff50), m, [pick([0, 1, 1, 0x100])]), 3)


# -- 00901600 mood shift ------------------------------------------------------------------------

def gen_mood(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    p = M1.player_of(rec, r)
    t, o = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    a = r.randint(-2000, 2000)
    rec.i16(o + 0x24, a)
    rec.i16(t + 0x24, a + pick([0x4e2, 0x4e3, 0x2ee, 0x2ef, -0x2ee, -0x2ed, -0x4e2, -0x4e1, 0, r.randint(-3000, 3000)]))
    rec.i32(m + 0x38, pick([0, 4, 8, 0xc, mc.u32(m + 0x38)]))
    for x in (t, o):
        if P_(r, 0.8):
            rec.i8(x + 4, r.randint(0, 2))
            rec.i8(x + 0x4ac, pick([0, 0, 1, 2, 3]))
        if P_(r, 0.3):
            rec.i8(x + 0x26, pick([0, 1]))
            rec.i8(x + 0x27, pick([0, 1]))
    rc = mc.u32(p + 0xc60)
    rec.i8(rc + 0xe, pick([0, 0, 1, 2, 5]))
    for off, vs in ((0xc44, [0, 5, 10, 15, 20]), (0xc3c, [0, 1, 10]), (0xc40, [0xe, 0xf, 0x10, 0, 5, 20, 25]),
                    (0xc48, [0, 1, 2, 5, 10, 11, 12, 13]), (0xb90, [0x13, 0x14, 0x15, 0, 1, 2]),
                    (0x384, [0x14, 0x15, 0x17, 0x18, 0x19]), (0x368, [5, 9, 10, 11, 12, 20]),
                    (0x854, [0, 10, 20, 21, 22, 30]), (0x850, [0, 5, 10, 11, 15]),
                    (0xbac, [0, 1, 2, 5]), (0xbf4, [0, 1, 2, 5]), (0xb98, [0, 1, 2, 5]), (0xb94, [0, 1, 2, 5]),
                    (0xbc4, [0, 1, 2, 5]), (0xb44, [0, 100, -50])):
        if P_(r, 0.5):
            rec.i32(p + off, pick(vs + [r.randint(-5, 40)]))
    rec.i8(p + 0x882, pick([0, 1, 0x20, 0x40, 0x61, mc.u8(p + 0x882)]))
    rec.i8(p + 0x884, pick([0, 0, 0x20, 0x40, 1, 0x41]))
    return draws(rec, r, (F(0x00901600), p, []), r.choice([3, 6]))


# -- groups ------------------------------------------------------------------------------

GROUPS = {}


def _add(name, fn415, gen, weight, every=1, events=False, cap=None, snap=None):
    n = M1.nsamples(fn415)
    ks = list(range(0, n, every))[:cap]
    for k in ks:
        GROUPS[f'm4-p3m2-{name}-s{k}'] = ((snap or M1.snap)(fn415, k, events), gen, weight / max(1, len(ks)))


_add('queuebare', 0x008d2560, gen_queue_bare_slot, 0.6, every=4)
_add('stop', 0x008d0b70, gen_stop_edges, 1.0, every=3, events=True)
_add('upkeep', 0x0090af70, gen_upkeep_edges, 4.0, every=2)
_add('squadupkeep', 0x0095d4a0, gen_squad_upkeep_edges, 2.0, every=2)
_add('shown', 0x008d1e30, gen_shown_condition, 1.0)
_add('talkup', 0x00963b40, gen_talk(0x00963b40), 1.0)
_add('talkdown', 0x00963d20, gen_talk(0x00963d20), 1.2)
_add('linesman', 0x00972850, gen_linesman, 1.2, every=3)
_add('referee', 0x00972ad0, gen_referee, 1.5, every=3)
_add('shot', 0x008ce980, gen_shot_outcome, 1.2)
_add('chaser', 0x008cff50, gen_chaser, 1.5)
_add('mood', 0x00901600, gen_mood, 1.5)


def write_real(fns):
    """Replay the archived M5 samples of fns (4.1.5) in the original; file
    the ones that reproduce as m4-p3m2-real-<fn>-<world>.json."""
    import collections
    import glob
    import json
    import check_samples
    from check_samples import Checker, world
    want = {f'{f:08x}' for f in fns}
    ck = Checker()
    stats = collections.defaultdict(lambda: [0, 0, None])
    out = collections.defaultdict(list)
    docs = []
    for f in sorted(glob.glob(os.path.join(M1.SAMPLES, 'M5', '*.json'))):
        doc = json.load(open(f))
        if any(c['calls'][0]['fn'] in want for c in doc.get('cases', ())):
            docs.append((f, doc))
    docs.sort(key=lambda d: d[1]['world_ref'])
    for f, doc in docs:
        w = world(doc['world_ref'])
        for c in [c for c in doc['cases'] if c['calls'][0]['fn'] in want]:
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
                if fn in PADDED:                # history records (groups_p2l.mask_padding)
                    # 008cff50 runs on the MATCH and moves the player it returns
                    who = c['eax'] & 0xffffffff if fn == '008cff50' else c['calls'][0]['ecx']
                    if who:
                        L.mask_padding(ck.machine(w, doc['world_ref']), c, [who])
                out[(fn, doc['world_ref'])].append(c)
            else:
                st[1] += 1
                st[2] = st[2] or f'{os.path.basename(f)}: {why}'
    for old in glob.glob(os.path.join(oracle_lib.OUT, 'm4-p3m2-real-*.json')):
        if os.path.basename(old).split('-')[3] in want:
            os.remove(old)
    for (fn, ref), cases in out.items():
        group = f'm4-p3m2-real-{fn}-{os.path.basename(ref)[:-5]}'
        doc = {'format': 2, 'exe': '4.1.5', 'group': group, 'world_ref': f'match-samples/{ref}', 'cases': cases}
        with open(os.path.join(oracle_lib.OUT, group + '.json'), 'w') as fh:
            json.dump(doc, fh, separators=(',', ':'))
    for fn in sorted(want):
        ok, bad, why = stats[fn]
        print(f'{fn}: {ok} reproduce, {bad} do not' + (f' (first: {why})' if why else ''))


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['samples']:
        write_real([int(a, 16) for a in argv[1:]] or list(FNS))
    elif argv[:1] == ['cover']:
        n = int(argv[2]) if len(argv) > 2 else 200
        M1.GROUPS.clear()
        M1.GROUPS.update(GROUPS)
        M1.FNS.update(FNS)
        M1.RETURNS.update(RETURNS)
        M1.cover(int(argv[1], 16), n, argv[3] if len(argv) > 3 else 'm4-p3m2-')
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
