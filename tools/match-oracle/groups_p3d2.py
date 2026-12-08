"""P3-D2 fixture groups: the D-stream chain outside the 4d root (stream D of
tools/match-oracle/batch-p3.tsv, the functions P3-D2 claims), on
cm0304.exe 4.1.5.

Worlds are real match states just before an archived call sample
(groups_p3e.Snap4d for the 4d samples, groups_p2l.WorldSnap for the 4a
ones). Cases pick a player (or team), change the fields the function
branches on, on their thresholds now and then, reseed the match RANDOM and
often put some of the call's draws on thresholds (groups_p2l.boundary_draws).

  groups_p3d2.py samples [fn415 ...]          real samples -> fixtures m4-p3d2-real-*
  groups_p3d2.py cover <fn415> [n] [prefix]   branch-direction coverage of the groups

Functions are named by 4.1.0 address (oracle_lib.A maps them to 4.1.5).
"""
import collections
import glob
import json
import os
import random
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p2l as L                                # noqa: E402
import groups_p3e as E                                # noqa: E402
import groups_p2l4 as L4                              # noqa: E402

SAMPLES = L.SAMPLES

# 4.1.5 -> 4.1.0 (batch-p3.tsv a410), size, return kind
FNS = {
    0x008d19c0: (0x008c7470, 45, 'i32'),
    0x008c6cf0: (0x008bce30, 48, 'u8'),
    0x0093e860: (0x0092dee0, 63, 'i32'),
    0x008f58f0: (0x008eb230, 106, None),
    0x008d03a0: (0x008c5e50, 118, None),
    0x00972d80: (0x00966400, 496, None),
    0x00963090: (0x00956d30, 2313, 'u32'),
    0x00911440: (0x009062f0, 3036, None),
    0x0095dff0: (0x00951cc0, 228, None),
    0x0090c0f0: (0x00901170, 1506, None),
    0x0090f7e0: (0x00904720, 288, None),
}
RETURNS = dict(E.RETURNS)
for _f, (_a, _n, _k) in FNS.items():
    RETURNS[_a] = _k
# moved through 008c6ef0 / 008f5b80 / 008c8340: history record padding
PADDED = {'00911440', '0095dff0', '0090c0f0', '0090f7e0'}

ACTION_SET = [0x197, 0x198, 0x199, 0x19a, 0x1a0, 0x1a2, 0x1a6, 0x1aa, 0x457, 0x4b2, 0x4b3, 0x4b4,
              0x51b, 0x57a, 0x5df, 0x643, 0x6aa, 0x70e]
TEMP_A, TEMP_B = 0x00dbf118, 0x00dbf11c


def F(fn415):
    return FNS[fn415][0]


def P_(r, q):
    return r.random() < q


def officials(w):
    mc, m = w.mc, w.match
    return [q for q in (mc.u32(m + 0x70), mc.u32(m + 0x74), mc.u32(m + 0x78)) if q]


def squad(mc, t):
    return [mc.u32(t + 0x4cc + 4 * j) for j in range(mc.u8(t + 0x528)) if mc.u32(t + 0x4cc + 4 * j)]


def all_persons(w):
    mc = w.mc
    out = list(w.players)
    for t in w.teams:
        out += [q for q in squad(mc, t) if q not in out]
    return out + [q for q in officials(w) if q not in out]


def draws(rec, r, call, rounds=2):
    k = r.random()
    if k < 0.55:
        L.reseed(rec, r, L.MATCH_RANDOM)
    else:
        L.scripted_draws(rec, r, L.MATCH_RANDOM, k=40, zero=r.choice([0.2, 0.5, 0.8]))
    if r.random() < 0.5:
        L.boundary_draws(rec, r, call, rounds)
    return [call]


def mask_all(rec):
    rec.p2l2_mask = all_persons(rec.w)


# -- the leaves ----------------------------------------------------------------------

def gen_state(rec, r):
    w = rec.w
    p = r.choice(all_persons(w))
    rec.i32(p + 0x118, r.choice([0x6b, 0x7d, 0x7c, 0x6e, 0x74, 0x6d, 0x6c, 0x6a, 0x7e, 0x75, 0x73, 0x6f, 0,
                                 0x10000 + 0x6b, -0x6b, r.getrandbits(32)]))
    return [(F(0x008d19c0), p, [])]


def gen_pos_now(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    p = r.choice(all_persons(w))
    now = mc.i32(m + 0xb0)
    if P_(r, 0.5):
        rec.i32(m + 0xb0, now + r.choice([-30, -5, -1, 1, 2, 5, r.randint(-100, 20)]))
    if P_(r, 0.3):
        rec.i32(p + 0x34, mc.i32(m + 0xb0) + r.choice([-3, -1, 0, 1, 3, 20]))
    c = w.cells
    for k in range(6):
        rec.i32(c + 4 * k, r.getrandbits(32))
    return [(F(0x008c6cf0), p, [c, c + 4, c + 8, c + 12, c + 16])]


def gen_run_dist(rec, r):
    w, mc = rec.w, rec.mc
    p = w.call['ecx'] if P_(r, 0.5) else r.choice(w.players)
    if P_(r, 0.5):
        rec.i8(p + 0xa95, r.choice([0, 1]))
    if P_(r, 0.4):
        rec.i32(p + 0xa98, mc.i32(p + 0x48) + r.randint(-300, 300))
        rec.i32(p + 0xa9c, mc.i32(p + 0x4c) + r.randint(-300, 300))
    if P_(r, 0.3):
        rec.i32(p + 0x48, mc.i32(p + 0x48) + r.randint(-50, 50))
        rec.i32(p + 0x4c, mc.i32(p + 0x4c) + r.randint(-50, 50))
    L.reseed(rec, r, L.MATCH_RANDOM)
    return [(F(0x0093e860), p, [])]


def gen_drop_mark(rec, r):
    w, mc = rec.w, rec.mc
    p = r.choice(w.players)
    rec.i32(p + 0x8f4, r.choice(ACTION_SET + [0x196, 0x19b, 0x1a1, 0x70f, 0, 0x1dc, mc.i32(p + 0x8f4)]))
    for k in range(10):
        if k != 4 and P_(r, 0.1):
            rec.i32(p + 0x8e4 + 4 * k, r.getrandbits(32))
    q = r.choice([0, 0] + w.players)
    rec.i32(p + 0xab4, q)
    if P_(r, 0.3):
        rec.i8(p + 0xab3, r.choice([0, 1, 0xff]))
    if q:
        rec.i32(q + 0xab0, r.choice([p, p, 0, r.choice(w.players)]))
        rec.i32(q + 0xac0, r.choice([-2, -1, 0, 1, 1, 2, 3, 0x7fffffff, -0x80000000]))
    return [(F(0x008f58f0), p, [])]


def gen_clear_ticks(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    for q in all_persons(w) + [mc.u32(t + 0x444) for t in w.teams]:
        if q and P_(r, 0.5):
            rec.i32(q + 0x88, r.getrandbits(32))
    for t in w.teams:
        n = mc.u8(t + 0x564)
        if P_(r, 0.4):
            rec.i8(t + 0x564, r.choice([0, 1, 2, n - 1 if n else 0, n, 0x80, 0xff]))
    return [(F(0x008d03a0), m, [])]


KNOCK_KINDS = [0xd0, 0x76c, 0x76d, 0x76e, 0x76f, 0x770, 0x771, 0x76b, 0x772, 0xcf, 0]


def gen_knock_list(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    q = r.choice(w.players)
    o = mc.u32(m + 0x78) if P_(r, 0.8) else r.choice(all_persons(w))
    kind = r.choice(KNOCK_KINDS)
    flag = r.choice([0, 0, 0, 1, 0x100, 0xff])
    rec_ = mc.u32(q + 0xc60)
    rec.i8(rec_ + 0x16, r.choice([0, 1, 2, 5, 10, 20, 50, 255, r.randint(0, 255)]))
    rec.i8(rec_ + 0x19, r.choice([0, 0, 1, 2, 3, 0x7f, 0xff]))
    rec.i8(q + 0x8a6, r.choice([1, 1, 1, 0, 2, 5]))
    rec.i8(q + 0xaa1, r.choice([0, 1, 0xff]))
    rec.i16(m + 6, r.choice([0xd4, 0xd5, 0xd6, mc.u16(m + 6)]))
    rec.i32(m + 0x4242c, r.choice([0, 1, 5, 20, 21]))
    if P_(r, 0.3):
        # kind 0x76c with a small first bound: the sum lands on the second
        # bound now and then (the step 7 on its edge)
        kind = 0x76c
        rec.i8(rec_ + 0x16, r.choice([1, 2]))
        rec.i8(rec_ + 0x19, r.choice([0, 1]))
        rec.i8(q + 0x8a6, 1)
        flag = 0
    return draws(rec, r, (F(0x00972d80), o, [q, kind, flag]), 3)


# -- 00963090 pick_restart_taker ----------------------------------------------------

def set_roles(rec, r, mg, ids):
    """Role lists 0..7 of the manager's TACTIC_ROLES (+0xcb8, 12 bytes each:
    +8 array, +0xc count of the list) holding some of `ids`, the arrays in
    the world's scratch block."""
    roles = mg + 0xcb8
    for k in range(8):
        if not P_(r, 0.6):
            continue
        n = r.choice([0, 1, 2, 3, 5])
        arr = rec.w.buf + 0x100 + 0x20 * k
        vals = [r.choice(ids + [r.getrandbits(31)]) for _ in range(n)]
        if P_(r, 0.2) and n > 1:
            vals[1] = vals[0]
        for j, v in enumerate(vals):
            rec.i32(arr + 4 * j, v)
        rec.i32(roles + 12 * k + 8, arr)
        rec.i16(roles + 12 * k + 0xc, n)


def gen_taker(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    t = r.choice(w.teams)
    mg = mc.u32(t + 0x444)
    sq = squad(mc, t)
    st = mc.u32(m + 0x7c)
    pen = r.choice([0, 0, 0, 1, 0x100, 0x101])
    rec.i32(m + 0x5ec4, r.choice(list(range(0, 17)) + [-1, 0x7fffffff]))
    if P_(r, 0.5):
        rec.i32(m + 0x5ec0, r.choice([mc.u32(m + 0x5ebc), t, mc.u32(t + 0x28) if mc.u32(t + 0x28) else t]))
    length = mc.i32(st + 0xc)
    if P_(r, 0.3):
        length = r.choice([length, 1050, 1051, 1052, 900, 3])
        rec.i32(st + 0xc, length)
    if P_(r, 0.3):
        rec.i32(st + 0x10, r.choice([0, length // 2, length // 2 + 1, length // 2 - 1, r.randint(0, length)]))
    third, two = length // 3, (2 * length) // 3
    half = mc.i32(st + 0x10)
    rec.i32(m + 0x6e0, r.choice([third - 1, third, third + 1, two - 1, two, two + 1, half - 1, half, half + 1,
                                 r.randint(-10, length + 10)]))
    rec.i32(m + 0x6e4, r.randint(0, 700))
    rec.i8(mg + 0x878, r.choice([0, 1, 2, 3, 0xfc, r.getrandbits(8)]))
    ids = []
    for p in sq:
        rp = mc.u32(p + 0x788)
        if rp:
            ids.append(mc.i32(rp + 8))
    if P_(r, 0.7):
        set_roles(rec, r, mg, ids)
    tie = P_(r, 0.25)
    base = {o: r.choice([0, 10, 15, 16, 29, 30, 50]) for o in (0xc04, 0xbe8, 0xc08, 0xc10, 0xc14)}
    # 'step': figures from a set ten apart, so that scores of different
    # men meet (the +10 steps on their edges); 'high': figures near 1000,
    # so that scored men meet the listed ones (1000 less the slot)
    mode = r.choice(['', '', 'step', 'high'])
    for p in sq:
        if P_(r, 0.3):
            rec.i8(p + 0x8a6, r.choice([1, 1, 0, 2, 5]))
        if P_(r, 0.1):
            rec.i32(p + 0x788, 0)
        if P_(r, 0.3):
            rec.i8(p + 0xa94, r.choice([0, 0, 1]))
        if P_(r, 0.6):
            rec.i16(p + 0x882, r.choice([0, 1, 2, 4, 6, 8, 0x10, 0x20, 0x30, 0x40, 0x48, 0x41, 0x108, 0x208,
                                         0x806, 0x86, 0x206, 0x46, 0x240, 0x430, 0x830, 0x88, r.getrandbits(16)]))
        for o in (0xc04, 0xbe8, 0xc08, 0xc10, 0xc14):
            if mode == 'step':
                rec.i32(p + o, r.choice([0, 10, 20, 30, 15]))
            elif mode == 'high':
                rec.i32(p + o, r.choice([0, 990, 995, 996, 997, 998, 999, 1000, 1001, 1002, 1005, 1010])
                        if o != 0xbe8 else r.choice([0, 0, 1, 10]))
            elif tie:
                rec.i32(p + o, base[o])
            elif P_(r, 0.5):
                rec.i32(p + o, r.choice([0, 1, 10, 14, 15, 16, 29, 30, 31, 60, 100, -10, r.randint(-50, 200)]))
        if P_(r, 0.3):
            rec.i32(p + 0xc70, r.choice([0, 0x100, 0x200, 0x2000000, 0x4000000, r.getrandbits(32)]))
        if P_(r, 0.3):
            rec.i32(p + 0xc74, r.choice([0, 0x400, 0x20000, 0x20400, r.getrandbits(32)]))
        if P_(r, 0.3):
            c = mc.u32(p + 0xc60)
            rec.i8(c + 0x10, r.choice([0, 5, 10, 200]))
            rec.i8(c + 0x11, r.choice([0, 5, 10, 255]))
    if P_(r, 0.3):
        rec.i16(m + 6, r.choice([0xcd, 0xce, 0xcf, 0xd6]))
    if P_(r, 0.3):
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) ^ r.choice([0x10000, 0x200, 0x10200]))
    if (tie or mode == 'step') and P_(r, 0.6):
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x10000)
    if P_(r, 0.2):
        # set pieces with takers set but none listed: the keeper tests of
        # kinds 7, 8 and 9 (the version and +0xc10 thresholds)
        rec.i32(m + 0x5ec4, r.choice([7, 8, 9]))
        rec.i8(mg + 0x878, 3)
        for k in range(8):
            rec.i16(mg + 0xcb8 + 12 * k + 0xc, 0)
        rec.i16(m + 6, r.choice([0xcd, 0xce]))
        for p in sq:
            rec.i16(p + 0x882, mc.u16(p + 0x882) | 1 if P_(r, 0.7) else mc.u16(p + 0x882) & ~1)
            rec.i32(p + 0xc70, 0)
            rec.i32(p + 0xc10, r.choice([14, 15, 29, 30, 60]))
    if P_(r, 0.1):
        # kind 4 with no takers set: the role bits against the side mask
        rec.i32(m + 0x5ec4, 4)
        rec.i8(mg + 0x878, 0)
        for p in sq:
            rec.i16(p + 0x882, r.choice([0x86, 0x806, 0x206, 0x88, 0x808, 0x30, 0xb0, 0x830, 0x82, 0]))
            rec.i32(p + 0xc74, 0)
    if P_(r, 0.03):
        rec.i8(t + 0x528, 0)
    return draws(rec, r, (F(0x00963090), t, [pen]), 2)


# -- 00911440 / 0095dff0: the knock ---------------------------------------------------

def knock_fields(rec, r, p):
    w, mc, m = rec.w, rec.mc, rec.w.match
    ref = mc.u32(m + 0x78)
    rec.i32(p + 0xbb4, r.choice([19, 20, 21, 5, 6, 7, 0, 30, r.randint(-5, 25)]))
    rec.i32(p + 0xc40, r.choice([0, 5, 6, 10, 11, 15, 20, 21, r.randint(0, 25)]))
    rec.i32(p + 0xbcc, r.choice([0x2d, 0x2e, 0x4b, 0x4c, 0x5f, 0x60, 0x6d, 0x6e, 0x6f, 100, 150, 10,
                                 r.randint(0x20, 0x80)]))
    rec.i32(m + 0xa0d98, r.choice([0, 1, 2, 5, 10, 50, 100, mc.i32(m + 0xa0d98), r.randint(0, 200)]))
    rec.i32(p + 0x64, r.choice([0, 10, 19, 20, 21, mc.i32(p + 0x64)]))
    rec.i32(m + 0x6d8, r.choice([0, 9, 10, 11, mc.i32(m + 0x6d8)]))
    if ref:
        rec.i32(ref + 0x90, r.choice([0x200, 0x200, 0x100, 0, 0x201]))
        if P_(r, 0.5):
            d = r.choice([0, 10, 29, 30, 31, 150, 199, 200, 201, 299, 300, 301, 400])
            rec.i32(ref + 0x48, mc.i32(p + 0x48) + d)
            rec.i32(ref + 0x4c, mc.i32(p + 0x4c) + r.choice([0, 0, 1]))
    if P_(r, 0.3):
        t = mc.u32(p + 0x6c)
        rec.i8(t + 4, r.choice([0, 1, 2]))
        rec.i8(t + 0x4ac, r.choice([0, 1]))
    if P_(r, 0.3):
        # the side's official of 0095dfd0 near too
        for o in (mc.u32(m + 0x70), mc.u32(m + 0x74)):
            if o and P_(r, 0.5):
                d = r.choice([0, 30, 200, 299, 300, 301, 500])
                rec.i32(o + 0x48, mc.i32(p + 0x48) + d)
                rec.i32(o + 0x4c, mc.i32(p + 0x4c))


def knock_band(rec, r, p):
    """Rate 0: every band's draw is 0, so +0xbcc alone picks the band; the
    referee's kind, the side official's distance and the kick tests on
    their edges."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    rec.i32(m + 0xa0d98, 0)
    rec.i32(p + 0xbcc, r.choice([0x60, 0x70, 0x4c, 0x50, 0x5f, 0x2e, 0x40, 0x4b, 0x2d, 0x20]))
    rec.i32(p + 0xc40, 0)
    rec.i32(p + 0x64, r.choice([0, 19, 20]))
    rec.i32(m + 0x6d8, r.choice([0, 9, 10]))
    ref = mc.u32(m + 0x78)
    if ref:
        rec.i32(ref + 0x90, r.choice([0x200, 0x100]))
    for o in (mc.u32(m + 0x70), mc.u32(m + 0x74)):
        if o:
            rec.i32(o + 0x48, mc.i32(p + 0x48) + r.choice([0, 30, 200, 299, 300, 301]))
            rec.i32(o + 0x4c, mc.i32(p + 0x4c))
    if P_(r, 0.8):
        # the heading to the ball point all round: the wrap tests
        rec.i32(m + 0x6d0, mc.i32(p + 0x48) + r.choice([0, 1, -1, r.randint(-100, 100), r.randint(-100, 100)]))
        rec.i32(m + 0x6d4, mc.i32(p + 0x4c) + r.choice([100, -100, 1, -1, r.randint(-100, 100)]))


DIRS = [(0, 100), (70, 70), (100, 0), (70, -70), (0, -100), (-70, -70), (-100, 0), (-70, 70)]


def knock_edges(rec, r, p):
    """Band A (rate 0, +0xbcc 0x60) with the kick: the ball point in one of
    eight directions (the heading wraps on their edges), or the referee at
    exactly 29 / 30 with +0xbb4 6 .. 18 (the first draw on its edge), or a
    rate whose product with the band's factor is near a multiple of
    +0xbcc squared."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    k = r.random()
    ref = mc.u32(m + 0x78)
    if k < 0.4:
        rec.i32(m + 0xa0d98, 0)
        rec.i32(p + 0xbcc, 0x60)
        rec.i32(p + 0xc40, 0)
        rec.i32(p + 0x64, 0)
        rec.i32(m + 0x6d8, 0)
        rec.i32(p + 0xbb4, 0)
        dx, dy = r.choice(DIRS)
        rec.i32(m + 0x6d0, mc.i32(p + 0x48) + dx)
        rec.i32(m + 0x6d4, mc.i32(p + 0x4c) + dy)
    elif k < 0.7 and ref:
        rec.i32(m + 0xa0d98, 0)
        rec.i32(p + 0xbcc, r.choice([0x60, 0x50]))
        rec.i32(p + 0xc40, 0)
        rec.i32(p + 0xbb4, r.randint(6, 18))
        rec.i32(ref + 0x48, mc.i32(p + 0x48) + r.choice([29, 30, 28]))
        rec.i32(ref + 0x4c, mc.i32(p + 0x4c))
        rec.i8(p + 0x831, r.getrandbits(8))
    else:
        bcc = r.choice([0x60, 0x64, 0x70, 0x4c, 0x50, 0x5a, 0x2e, 0x32, 0x40])
        f = 0x2625a00 if bcc > 0x5f else 0x1312d00 if bcc > 0x4b else 0x1e8480
        sq = bcc * bcc
        good = [x for x in range(1, 400) if (x * f) % sq >= sq - x or (x * f) % sq < x]
        rec.i32(p + 0xbcc, bcc)
        rec.i32(m + 0xa0d98, r.choice(good) if good else 1)
        rec.i32(p + 0xc40, 0)


def gen_knock(rec, r):
    w, mc = rec.w, rec.mc
    p = w.call['ecx'] if P_(r, 0.3) else r.choice(w.players)
    knock_fields(rec, r, p)
    if P_(r, 0.4):
        knock_band(rec, r, p)
    elif P_(r, 0.4):
        knock_edges(rec, r, p)
    if P_(r, 0.3):
        m = w.match
        rec.i32(m + 0xa0f44, r.choice([3000, 10000, 100000, r.randint(0, 200000)]))
        rec.i8(p + 0x830, r.getrandbits(8))
        rec.i8(p + 0x831, r.getrandbits(8))
    mask_all(rec)
    flag = r.choice([0, 0, 1, 0x100, 0x101])
    return draws(rec, r, (F(0x00911440), p, [flag]), 3)


def gen_team_knock(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    t = r.choice(w.teams)
    sq = squad(mc, t)
    q = r.choice(sq + [0, r.choice(w.players)])
    rec.i32(m + 0x42420, r.choice(sq + [0, q]))
    for p in sq:
        if P_(r, 0.4):
            rec.i8(p + 0x8a6, r.choice([1, 1, 0, 2]))
        if P_(r, 0.5):
            rec.i32(p + 0x64, r.choice([0, 1, 5, 199, 200, 201, r.randint(0, 300)]))
        if P_(r, 0.3):
            rec.i8(mc.u32(p + 0xc60) + 0x1a, r.choice([0, 1, 0x80]))
        if P_(r, 0.3):
            knock_fields(rec, r, p)
    if P_(r, 0.03):
        rec.i8(t + 0x528, 0)
    mask_all(rec)
    return draws(rec, r, (F(0x0095dff0), t, [q]), 3)


# -- 0090c0f0 / 0090f7e0: leaving the pitch --------------------------------------------

def leave_fields(rec, r, p):
    w, mc, m = rec.w, rec.mc, rec.w.match
    t = mc.u32(p + 0x6c)
    if P_(r, 0.3):
        q = r.choice(w.players)
        rec.i32(p + 0x890, q)
        if q != p:
            # (not his own: +0x893 is the top byte of his +0x890)
            rec.i32(q + 0x894, r.getrandbits(32))
            rec.i8(q + 0x893, r.getrandbits(8))
        rec.i16(p + 0x898, r.getrandbits(16))
        rec.i32(p + 0x89c, r.getrandbits(32))
    elif P_(r, 0.3):
        rec.i32(p + 0x890, 0)
    if P_(r, 0.3):
        rec.i32(t + 0x59c, r.choice([p, 0, r.choice(w.players)]))
    rec.i8(m + 8, r.choice([0, 0, 1, 2]))
    rec.i8(mc.u32(t + 0x444) + 0x880, r.choice([0, 1]))
    c = mc.u32(p + 0xc60)
    rec.i8(c + 0x19, r.choice([0, 0, 1, 2]))
    for o in (0x1d, 0x20, 0x21):
        if P_(r, 0.5):
            rec.i8(c + o, r.choice([0x40, 0x41, 0x42, 0x5a, 0, 0x80]))
    if P_(r, 0.5):
        rec.i16(p + 0x800, r.choice([9500, 9599, 9600, 9699, 9700, 10000, 12000, 0, -100, r.randint(0, 20000)]))
    if P_(r, 0.3):
        rec.i8(p + 0x8aa, r.choice([0xff, 0x80, mc.u8(p + 0x8aa)]))
    if P_(r, 0.2):
        rec.i8(p + 0x8ab, r.choice([0xff, mc.u8(p + 0x8ab)]))
    if P_(r, 0.3):
        rec.i32(m + 0x42424, r.choice([p, p, 0, r.choice(w.players)]))
    if P_(r, 0.3):
        rec.i32(m + 0x423e8 + 4 * (mc.i8(p + 0x74) & 1), r.choice([p, 0]))
    if P_(r, 0.4):
        rec.i32(m + 0x5ee0, mc.i32(p + 0x34) + r.choice([-1, 0, 1, -100, 100]))
    if P_(r, 0.4):
        rec.i32(p + 0xb4, r.choice([0, 9999, 10000, 50000, 999999, 1000000, r.randint(0, 2000000)]))
    if P_(r, 0.4):
        rec.i32(m + 0xa0f40, r.choice([0, 1, 100, 5000, r.randint(0, 100000)]))
    if P_(r, 0.5):
        rec.i32(m + 0x6b4, r.choice([0, 45, 90, 255, 256, 0x40, 0x41, 0x42, 0x41]))
    if P_(r, 0.3):
        rec.i8(p + 0x8ad, r.getrandbits(8))
    if P_(r, 0.4):
        # the run's cost scales with the speed by this factor over pace A
        rec.i32(m + 0xa0f44, r.choice([3000, 10000, 100000, r.randint(0, 200000)]))
    tr = mc.u32(p + 0xc64)
    if tr and P_(r, 0.3):
        rec.i8(tr + 0x19, r.choice([0, 1, 5]))
        rec.i8(tr - 0x19, r.choice([0, 2, 7]))
    ga, gb = mc.i8(p + 0x8aa) if mc.u8(p + 0x8aa) < 0x80 else -1, mc.u8(p + 0x8ab)
    if ga >= 0 and gb < 0x80 and P_(r, 0.3):
        # the count byte of his side in his grid cell: the entry moved into
        # his slot may be empty
        cell = m + 0x6f0 + (gb + 18 * ga) * 0x68
        side = mc.i8(p + 0x74)
        rec.i8(cell + 0x58 + side, r.choice([1, 2, 5, 8, 11]))
        if P_(r, 0.5):
            n = mc.i8(cell + 0x58 + side)
            if n > 0:
                rec.i32(cell + 4 * (n - 1 + 11 * side), 0)


EVENT_CODES = [-1, 0xffff, 0, 0x8000, 0xbfff, 0xc000, 0x1ff7, 0x1ff9, 0x20d8, 0x20da, 0x20db, 0x20e6, 0x21e8]


def gen_leave(rec, r):
    w, mc = rec.w, rec.mc
    p = w.call['ecx'] if P_(r, 0.3) else r.choice(w.players)
    leave_fields(rec, r, p)
    mask_all(rec)
    how = r.choice([2, 2, 3, 3, 4, 5, 5, 6, 6, 0, 1, 7, 0x102, 0xff])
    code = r.choice(EVENT_CODES) & 0xffffffff
    reason = r.choice([0, 0, 1, 3, 0x100, 0xff])
    return draws(rec, r, (F(0x0090c0f0), p, [how, code, reason]), 2)


def gen_book(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    p = w.call['ecx'] if P_(r, 0.3) else r.choice(w.players)
    leave_fields(rec, r, p)
    c = mc.u32(p + 0xc60)
    rec.i8(c + 0x19, r.choice([0, 0, 1, 1, 1, 2, 0xff]))
    if P_(r, 0.5):
        rec.i16(p + 0x882, mc.u16(p + 0x882) ^ 1)
    ref = mc.u32(m + 0x78)
    if ref and P_(r, 0.4):
        rec.i32(ref + 0x8c, r.choice([0] + all_persons(w)))
    out = r.choice([0, w.cells])
    if out:
        rec.i32(w.cells, r.getrandbits(32))
    mask_all(rec)
    return draws(rec, r, (F(0x0090f7e0), p, [r.choice([1, 2, 3, 0x105]), out]), 2)


def snap4a(fn415, k):
    return L.snap(fn415, k)


class EvSnap4d(L4.EventWorld, E.Snap4d):
    """groups_p3e.Snap4d with the event-table stand-in of groups_p2l4 (the
    functions that raise player events through 008fe7c0). The history
    record padding of every person is zeroed in the world: the fixtures
    drop the original's changes to it (stack leftovers, mask_padding), and
    008c5f10 copies whole records, padding too, so equal padding everywhere
    keeps the copies the port makes equal to the world."""

    def build(self):
        super().build()
        mc = self.mc
        for p in all_persons(self):
            h = mc.u32(p + 0x14)
            if not h:
                continue
            b = bytearray(mc.read(h, L.HIST_BYTES))
            for k in range(0, L.HIST_BYTES - 0x1b, 0x1c):
                for o in L.PADDING:
                    b[k + o] = 0
            mc.write(h, bytes(b))


def ev_snap4d(fn415, k):
    return type(f'EvSnap4d_{fn415:08x}_{k}', (EvSnap4d,), {'FN': fn415, 'K': k})


def nsamples(fn415, batch='4d'):
    return len(E.sample_cases(fn415, batch))


GROUPS = {}


def _add(name, fn415, gen, weight, batch='4d', every=1, events=False):
    n = nsamples(fn415, batch)
    for k in range(0, n, every):
        world = (ev_snap4d if events else E.snap)(fn415, k) if batch == '4d' else snap4a(fn415, k)
        GROUPS[f'm4-p3d2-{name}-s{k}'] = (world, gen, weight / max(1, len(range(0, n, every))))


_add('state', 0x008d19c0, gen_state, 0.6, every=4)
_add('posnow', 0x008c6cf0, gen_pos_now, 0.6, every=8)
_add('rundist', 0x0093e860, gen_run_dist, 0.6, batch='4a', every=8)
_add('dropmark', 0x008f58f0, gen_drop_mark, 0.6, every=8)
_add('clearticks', 0x008d03a0, gen_clear_ticks, 0.6, every=3)
_add('knocklist', 0x00972d80, gen_knock_list, 1.0)
_add('taker', 0x00963090, gen_taker, 2.0, every=2)
_add('knock', 0x00911440, gen_knock, 2.0, every=2, events=True)
_add('teamknock', 0x0095dff0, gen_team_knock, 1.0, every=2, events=True)
_add('leave', 0x0090c0f0, gen_leave, 1.5, events=True)
_add('book', 0x0090f7e0, gen_book, 1.0, events=True)


# -- real call samples -> fixtures -----------------------------------------------------

def write_real(fns):
    """Replay the archived samples of fns (4.1.5) in the original; file the
    ones that reproduce as m4-p3d2-real-<fn>-<world>.json."""
    import check_samples
    from check_samples import Checker, world
    want = {f'{f:08x}' for f in fns}
    ck = Checker()
    stats = collections.defaultdict(lambda: [0, 0, None])
    out = collections.defaultdict(list)
    files = sorted(glob.glob(os.path.join(SAMPLES, '*', '*.json')))
    docs = []
    for f in files:
        doc = json.load(open(f))
        if any(c['calls'][0]['fn'] in want for c in doc.get('cases', ())):
            docs.append((f, doc))
    docs.sort(key=lambda d: d[1]['world_ref'])
    for f, doc in docs:
        cases = [c for c in doc['cases'] if c['calls'][0]['fn'] in want]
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
                kind = FNS[int(fn, 16)][2]
                c['calls'] = [dict(c['calls'][0], ret=oracle_lib.ret_value(kind, c['eax']))]
                if fn in PADDED:
                    mc = ck.machine(w, doc['world_ref'])
                    m = mc.u32(c['calls'][0]['ecx'] + (0x62c if fn == '0095dff0' else 0x68))
                    persons = []
                    for t in (mc.u32(m + 0x88), mc.u32(m + 0x8c)):
                        persons += squad(mc, t)
                    persons += [mc.u32(m + o) for o in (0x70, 0x74, 0x78) if mc.u32(m + o)]
                    L.mask_padding(mc, c, persons)
                out[(fn, doc['world_ref'])].append(c)
            else:
                st[1] += 1
                st[2] = st[2] or f'{os.path.basename(f)}: {why}'
    for old in glob.glob(os.path.join(oracle_lib.OUT, 'm4-p3d2-real-*.json')):
        if os.path.basename(old).split('-')[3] in want:
            os.remove(old)
    for (fn, ref), cases in out.items():
        wname = os.path.basename(ref)[:-5]
        group = f'm4-p3d2-real-{fn}-{wname}'
        doc = {'format': 2, 'exe': '4.1.5', 'group': group, 'world_ref': f'match-samples/{ref}', 'cases': cases}
        with open(os.path.join(oracle_lib.OUT, group + '.json'), 'w') as fh:
            json.dump(doc, fh, separators=(',', ':'))
    for fn in sorted(want):
        ok, bad, why = stats[fn]
        print(f'{fn}: {ok} reproduce, {bad} do not' + (f' (first: {why})' if why else ''))


def cover(fn415, n, prefix):
    """Conditional-branch coverage of one function over the groups whose
    name starts with prefix (n cases each), as a union."""
    from unicorn import UC_HOOK_CODE
    from oracle_lib import Recorder, TargetMachine
    size = FNS[fn415][1]
    jumps = L.branches(fn415, size)
    seen = set()
    faults = 0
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
                faults += 1
    total = 2 * len(jumps)
    hit = sum(1 for a, (t, ft) in jumps.items() for d in (t, ft) if (a, d) in seen)
    missing = [f'{a:08x}{"T" if d == t else "F"}' for a, (t, ft) in sorted(jumps.items())
               for d in (t, ft) if (a, d) not in seen]
    print(f'{fn415:08x}: branch directions {hit}/{total}, faults {faults}'
          + (f'; not taken: {" ".join(missing)}' if missing else ''))


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['samples']:
        write_real([int(a, 16) for a in argv[1:]] or list(FNS))
    elif argv[:1] == ['cover']:
        n = int(argv[2]) if len(argv) > 2 else 200
        cover(int(argv[1], 16), n, argv[3] if len(argv) > 3 else 'm4-p3d2-')
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
