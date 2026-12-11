"""P3-FX3 fixture groups: kill cases for the mutants P3-AU1 found alive in
isolation (timeout "kills" of earlier harnesses), cm0304.exe 4.1.5.

  m4-p3fx3-take-*      009274e0 take_ball: the ball's +0x3ef0 clear and the
                       byte below it (+0x3eef) set, the pass pair +0x42414 /
                       +0x42418 set (a dword read one byte low sees it).
  m4-p3fx3-instruct-*  0096cb00 instruct_players: 13 or more outfield men on
                       the pitch, the set-piece order keys and ids tied (a
                       sort one element longer orders ties differently).
  m4-p3fx3-kp-*        00933990 kick_plan resumed at 0x93cf94: F+0x30 20..29
                       (the divisor of p's offset from the middle is 2) and
                       p a few units off the middle.
  m4-p3fx3-giant-*     00921510 move_4c_giant: the folded heading difference
                       of 0x922e92 exactly 0x2d (groups_p3c4.k1373 alone).
  m4-p3fx3-pick*       00926620 pick_man: the pressure fields on 30 / 50 / 80,
                       the watched man (+0xac4) and his +0x9c0, men at exact
                       distances from the point the scores measure from
                       (pickx), tie searches (pickt), the halved sums below
                       zero (pickd, pickf), a final score on 200 / 201
                       (pick201), the watched man's first-pick pull against
                       a later man's window (pick683).
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import groups_p2l as L                                # noqa: E402
import groups_p2l5d as L5D                            # noqa: E402
import groups_p3e as E                                # noqa: E402
import groups_p3e3 as E3                              # noqa: E402
import groups_p3b as PB                               # noqa: E402
import groups_p3b2 as B2                              # noqa: E402
import groups_p3k1 as K1                              # noqa: E402
import groups_p3c4 as C4                              # noqa: E402
import groups_p3g2 as G2                              # noqa: E402

RETURNS = {}
for _mod in (L, L5D, E3, B2, K1, C4, G2):
    for _k, _v in _mod.RETURNS.items():
        RETURNS.setdefault(_k, _v)
GROUPS = {}


# -- 009274e0 take_ball: +0x3ef0 read one byte low ---------------------------------

def gen_take_owner(rec, r):
    calls = L5D.gen_take(rec, r, r.choice([None, None, 'pass', 'back', 'bonus', 'run', 'box', 'chance']))
    w, m, mc = rec.w, rec.w.match, rec.mc
    p = calls[-1][1]
    ball = mc.u32(m + 0x68)
    if r.random() < 0.85:
        rec.i32(ball + 0x3ef0, 0)
    rec.i8(ball + 0x3eef, r.choice([1, 0x80, 0xff, r.randint(1, 255), 0]))
    if r.random() < 0.85:
        rec.i32(m + 0x42414, r.choice(w.players))
    if r.random() < 0.85:
        rec.i32(m + 0x42418, r.choice(w.players))
    rec.i8(p + 0x8ad, r.choice([0, 0, 1]))
    return calls


for _k in (0, 12, 22):
    GROUPS[f'm4-p3fx3-take-{_k:02d}'] = (L5D.snap(_k), L.with_boundaries(gen_take_owner), 0.3)


# -- 0096cb00 instruct_players: the corner-taker sort over ties -----------------------

def gen_instruct_ties(rec, r):
    w, mc, pick = rec.w, rec.mc, r.choice
    g = w.call['ecx'] if r.random() < 0.7 else pick([x for x in w.managers if x])
    match, team = mc.u32(g + 0x68), mc.u32(g + 0x6c)
    rec.i8(match + 8, 0)
    rec.i32(g + 0x878, mc.u32(g + 0x878) & ~3)
    squad = [mc.u32(team + 0x4cc + 4 * j) for j in range(mc.u8(team + 0x528))]
    squad = [p for p in squad if p]
    r.shuffle(squad)
    k = min(len(squad), r.randint(13, 18))
    on, off = squad[:k], squad[k:]
    key = (r.randint(0, 20), r.randint(0, 100), r.randint(0, 20))
    pid = mc.i32(on[0] + 0xc) if on else 0
    tie = r.random()
    for i, p in enumerate(on):
        rec.i8(p + 0x8a6, 1)
        if i == 0 and r.random() < 0.5:
            rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~0x700) | 1)      # a keeper
        else:
            rec.i16(p + 0x882, pick([0x210, 0x88, 0x108, 0x408, 0x808, 0x220, 0x90, mc.u16(p + 0x882) & ~1]) & ~1)
        if tie < 0.8 or r.random() < 0.7:
            rec.i32(p + 0xbb0, key[0])
            rec.i32(p + 0x348, key[1])
            rec.i32(p + 0xbe8, key[2])
            if tie < 0.6 or r.random() < 0.5:
                rec.i32(p + 0xc, pid)
        if r.random() < 0.5:
            for f in (0xc0c, 0xbc0, 0xbf0, 0xb8c):
                rec.i32(p + f, pick([0, 10, 50, 99, r.randint(0, 100)]))
    for p in off:
        rec.i8(p + 0x8a6, pick([0, 2, 4]))
    return [(E3.F(0x0096cb00), g, [])]


for _k in (0, 4, 9, 13):
    GROUPS[f'm4-p3fx3-instruct-{_k:02d}'] = (E.snap_qsort(0x0096cb00, _k), gen_instruct_ties, 0.15)


# -- 00933990 kick_plan at 0x93cf94: the divisor 2 ------------------------------------

def s_cf94_q2(rec, r, p, fr):
    K1.s_93cf94(rec, r, p, fr)
    mc = rec.mc
    fr.i32(0x30, r.randint(20, 29))
    x80 = mc.i32(p + 0x80)
    rec.i32(p + 0x48, x80 + r.choice([r.randint(-8, 8), r.randint(-40, 40), r.randint(-120, 120)]))


for _k in (29, 3, 17):
    GROUPS[f'm4-p3fx3-kp-r93cf94-{_k:02d}'] = (PB.plan_world(_k), K1.resume(0x93cf94, s_cf94_q2), 0.6)


# -- 00921510 move_4c_giant: the heading difference 0x2d ------------------------------

for _k in (1, 13, 25):
    GROUPS[f'm4-p3fx3-giant-{_k:02d}'] = (C4.giant_world(_k), C4.k1373, 0.4)


# -- 00926620 pick_man: the thresholds of the scoring tail ----------------------------

PF = [29, 30, 31, 49, 50, 51, 52, 79, 80, 81, 82]


def gen_pick_edges(rec, r):
    calls = G2.gen_pick(rec, r)
    w, mc, m = rec.w, rec.mc, rec.w.match
    fn, p, args = calls[-1]
    team = mc.u32(p + 0x6c)
    opp = [q for q in w.players if mc.u32(q + 0x6c) != team]
    pick = r.choice
    if r.random() < 0.5:
        calls[-1] = (fn, p, [pick([0, 0, 0x100])])
    for q in opp:
        if r.random() < 0.6:
            rec.i8(q + 0x9bb, 1)
            rec.i32(q + 0x8b0, pick(PF))
        if r.random() < 0.3:
            rec.i8(q + 0x9c0, pick([0, 1, 2]))
            rec.i8(q + 0x9c1, pick([0, 1]))
            rec.i8(q + 0x9bf, pick([0, 1]))
    if opp and r.random() < 0.7:
        q = pick(opp)
        rec.i32(p + 0xac4, q)
        rec.i16(q + 0x882, mc.u16(q + 0x882) & ~1)
        rec.i8(p + 0x9ba, 0)
        rec.i8(q + 0x9c0, pick([0, 1, 1, 2, 0xff]))
        rec.i8(q + 0x9c1, pick([0, 1]))
        rec.i8(q + 0x9bf, pick([0, 1]))
        rec.i32(q + 0xac0, pick([0, 1, 1, 2]))
        if r.random() < 0.5:
            d = pick([59, 60, 61, 62, r.randint(0, 200)])
            rec.i32(q + 0x4c, mc.i32(p + 0x4c) + pick([-d, d]))
        if r.random() < 0.3:
            rec.i32(p + 0x8f4, pick([0, 0x457, 0x51b]))
        # neighbours of +0xac4 (a dword read a byte off)
        if r.random() < 0.3:
            rec.i8(p + 0xac3, pick([0, 1]))
    if r.random() < 0.4:
        rec.i16(p + 0x882, pick([0x81 | 2, 0x81 | 4, 0x802, 0x804, 0x82, 0x84, 3, 5, 0x803]))
    if r.random() < 0.3:
        # a man exactly level with or a step either side of p's x
        q = pick(opp) if opp else 0
        if q:
            rec.i32(q + 0x48, mc.i32(p + 0x48) + pick([-1, 0, 1, 2, -2]))
    if r.random() < 0.3:
        # a man at toGoal 149 / 150: straight out from his goal's centre
        q = pick(opp) if opp else 0
        if q:
            # toGoal(q, false) measures to y = +0x78 when +0x5b is set, else to 0
            gy = mc.i32(q + 0x78) if mc.u8(q + 0x5b) else 0
            rec.i32(q + 0x48, mc.i32(q + 0x80))
            d = pick([148, 149, 150, 151])
            for y in (gy + d, gy - d):
                if 0 <= y <= mc.i32(q + 0x78):
                    rec.i32(q + 0x4c, y)
                    break
            rec.i8(q + 0x9bb, 1)
            rec.i32(q + 0x8b0, pick([0, 10, 29]))
    return calls


for _k in (0, 5):
    GROUPS[f'm4-p3fx3-pick-{_k}'] = (G2.snap_any(0x00926620, _k), gen_pick_edges, 1.0)


PICK415 = 0x00926620
AT_XY = 0x009268ca        # X in ecx, Y in edi (the point the scores measure from)
FEET = 0x00dbf120         # ball-at-feet offsets, 0x3c bytes a degree
PF2 = PF + [0, 10, 100, 120, 150, -400, -1000]


def tap(rec, calls, addr, regs):
    """Run the case in the original once, read registers at the first visit
    of addr, then put memory back and replay the case's writes."""
    from unicorn import UC_HOOK_CODE
    from unicorn import x86_const as X
    import oracle_lib
    mc = rec.mc
    seen = []

    def hook(uc, a, size, _):
        if not seen:
            seen.append([uc.reg_read(getattr(X, 'UC_X86_REG_' + g.upper())) for g in regs])
    h = mc.uc.hook_add(UC_HOOK_CODE, hook, begin=addr, end=addr)
    keep = list(rec.writes)
    try:
        for fn, ecx, args in calls:
            mc.call(fn if getattr(mc, 'maps_calls', False) else oracle_lib.A(fn), args, ecx=ecx)
    except oracle_lib.OracleError:
        pass
    finally:
        mc.uc.hook_del(h)
    rec.reset()
    for a, hx in keep:
        rec.put(a, bytes.fromhex(hx))
    return [v - (1 << 32) if v & 0x80000000 else v for v in seen[0]] if seen else None


def gen_pick_exact(rec, r):
    """gen_pick, then one to three opponents put at exact distances from the
    point the scores measure from (read from the original), the rest out of
    range, with their pressure fields, +0xac0 and the watched man's +0x9c0
    on the values the scoring tail compares."""
    calls = G2.gen_pick(rec, r)
    w, mc, m = rec.w, rec.mc, rec.w.match
    fn, p, args = calls[-1]
    pick = r.choice
    keep = r.random() < 0.4
    calls[-1] = (fn, p, [pick([1, 0x101]) if keep else 0])
    team = mc.u32(p + 0x6c)
    opp_t = mc.u32(p + 0x70)
    opp = [mc.u32(opp_t + 0x534 + 4 * i) for i in range(mc.i32(opp_t + 0x568))]
    opp = [q for q in opp if q]
    if not opp:
        return calls
    if r.random() < 0.7:
        rec.i8(opp_t + 0x570, 1)                    # no line to hold: plain distances
    if r.random() < 0.5:
        rec.i16(p + 0x882, pick([2, 4, 6, 0x82, 0x84, 0x802, 0x804, 0x83, 0x803, 0x80, 0x800, 0]))
    rec.i8(p + 0x5b, pick([0, 1]))
    if keep:
        X, Y = mc.i32(p + 0x48), mc.i32(p + 0x4c)
    else:
        xy = tap(rec, calls, AT_XY, ('ecx', 'edi'))
        if xy is None:
            return calls
        X, Y = xy
    k = pick([1, 1, 2, 2, 3])
    chosen = r.sample(opp, min(k, len(opp)))
    if r.random() < 0.8:
        for q in opp:
            if q not in chosen:
                rec.i32(q + 0x48, X + pick([-1, 1]) * r.randint(420, 600))
                rec.i32(q + 0x4c, Y + pick([-1, 1]) * r.randint(420, 600))
    if r.random() < 0.6:
        rec.i32(p + 0xac4, pick(chosen))
    if r.random() < 0.5:
        rec.i32(p + 0xaac, pick(chosen + [0, 0]))
    if r.random() < 0.6:
        rec.i32(p + 0xaa8, pick([0, 0, pick(opp)]))
    if r.random() < 0.3:
        g = mc.u32(team + 0x444)
        if g:
            rec.i32(g + 0x8c4, mc.i32(g + 0x8c8) + pick([1, 5]))      # the coach's line
    if r.random() < 0.3:
        rec.i16(m + 6, pick([0xdb, 0xdc, 0xdd, 0xda]))
    d0 = pick([199, 200, 201, 202, 150, 160, 249, 250, 251, 220, 280, 290, 299, 300, r.randint(0, 300)])
    for q in chosen:
        rec.i16(q + 0x882, mc.u16(q + 0x882) & ~1)
        if mc.i32(q + 0x8f4) == 0x1df:
            rec.i32(q + 0x8f4, 0)
        rec.i8(q + 0x9bb, 1)
        rec.i32(q + 0x8b0, pick(PF2))
        rec.i32(q + 0xac0, pick([0, 0, 1, -1, -2, 2]))
        rec.i8(q + 0x9c0, pick([0, 1, 2]))
        rec.i8(q + 0x9c1, pick([0, 1]))
        rec.i8(q + 0x9bf, pick([0, 1]))
        if r.random() < 0.7:
            rec.i8(q + 0x8a1, 0)
            rec.i8(q + 0x8a2, 0)
        if r.random() < 0.3:
            # the 'minus' path: no line test (+0xac0 0 and far from his goal), +0x8a2
            rec.i32(q + 0xac0, 0)
            rec.i8(q + 0x8a2, 1)
        if r.random() < 0.2:
            rec.i8(q + 0x883, mc.u8(q + 0x883) | 2)
        d = d0 + pick([0, 0, 1, -1, 2, r.randint(-20, 20)])
        if r.random() < 0.7:
            # his feet exactly d along an axis from the point
            h = mc.u16(q + 0x50) % 360
            fx, fy = mc.i32(FEET + h * 0x3c), mc.i32(FEET + h * 0x3c + 4)
            dx, dy = pick([(d, 0), (-d, 0), (0, d), (0, -d)])
            rec.i32(q + 0x48, X - fx - dx)
            rec.i32(q + 0x4c, Y - fy - dy)
        else:
            # level with the point's x (or a step off), d up or down
            rec.i32(q + 0x48, X + pick([0, 0, -1, 1, -2, 2]))
            rec.i32(q + 0x4c, Y + pick([-d, d]))
    return calls


for _k in (0, 5):
    GROUPS[f'm4-p3fx3-pickx-{_k}'] = (G2.snap_any(0x00926620, _k), gen_pick_exact, 2.0)


def gen_pick_tie2(rec, r):
    """gen_pick_exact, then a further opponent moved along a line through
    the pick's spot until the pick changes (tie_search): the case sits on
    either side of the change, where two final scores are within a point,
    so a score off by one in the scoring tail shows."""
    calls = gen_pick_exact(rec, r)
    mc = rec.mc
    fn, p, args = calls[-1]
    opp_t = mc.u32(p + 0x70)
    opp = [mc.u32(opp_t + 0x534 + 4 * i) for i in range(mc.i32(opp_t + 0x568))]
    first = G2.trial(rec, fn, p, args)
    if not first or first not in opp:
        return calls
    others = [q for q in opp if q and q != first and not mc.u16(q + 0x882) & 1 and mc.i32(q + 0x8f4) != 0x1df]
    if not others:
        return calls
    return tie_search(rec, r, calls, r.choice(others), clone_from=first if r.random() < 0.5 else None)


for _k in (0, 5):
    GROUPS[f'm4-p3fx3-pickt-{_k}'] = (G2.snap_any(0x00926620, _k), gen_pick_tie2, 1.0)


def tie_search(rec, r, calls, mover, clone_from=None):
    """Move `mover` along a line through the pick's spot until the pick
    changes, then leave him on one side of the change (gen_pick_tie)."""
    mc = rec.mc
    fn, p, args = calls[-1]
    first = G2.trial(rec, fn, p, args)
    if not first:
        return calls
    if clone_from:
        for off, n in G2.CLONE + ((0x883, 1), (0x8a2, 1), (0x64, 4)):
            v = int.from_bytes(mc.read(clone_from + off, n), 'little')
            rec.put(mover + off, v.to_bytes(n, 'little'))
    fx, fy = mc.i32(first + 0x48), mc.i32(first + 0x4c)
    dx, dy = r.choice([(1, 0), (0, 1), (-1, 0), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)])

    def pick_at(k):
        rec.i32(mover + 0x48, fx + k * dx)
        rec.i32(mover + 0x4c, fy + k * dy)
        return G2.trial(rec, fn, p, args)
    ks = list(range(-330, 331, 15))
    res = [(k, pick_at(k)) for k in ks]
    flips = [(a, b) for a, b in zip(res, res[1:]) if a[1] != b[1]]
    if not flips:
        pick_at(r.choice(ks))
        return calls
    (lo, plo), (hi, phi) = r.choice(flips)
    while hi - lo > 1:
        mid = (lo + hi) // 2
        if pick_at(mid) == plo:
            lo = mid
        else:
            hi = mid
    pick_at(r.choice([lo, hi]))
    return calls


def gen_pick_deep(rec, r):
    """With `fresh` (p's own spot is the point): the picked-up man (+0xaac)
    near the goal he attacks with the coach's line, p's line flags and the
    line test all taking points off, so the sum the first pick halves
    (base + score) goes below zero; p a set distance (201..240) from his
    feet; then a second man tie-searched against him."""
    calls = G2.gen_pick(rec, r)
    w, mc, m = rec.w, rec.mc, rec.w.match
    fn, p, args = calls[-1]
    pick = r.choice
    calls[-1] = (fn, p, [1])
    team = mc.u32(p + 0x6c)
    opp_t = mc.u32(p + 0x70)
    opp = [mc.u32(opp_t + 0x534 + 4 * i) for i in range(mc.i32(opp_t + 0x568))]
    opp = [q for q in opp if q and q != mc.u32(m + 0x42424)]
    if len(opp) < 2:
        return calls
    q = pick(opp)
    g = mc.u32(team + 0x444)
    if g:
        rec.i32(g + 0x8c4, mc.i32(g + 0x8c8) + 1)
    rec.i16(m + 6, pick([0xdb, 0xdc, 0xdd]))
    rec.i16(p + 0x882, pick([0x106, 0x206, 0x406, 0x102, 0x104, 0x202]))
    rec.i32(p + 0xaac, q)
    rec.i32(p + 0xaa8, 0)
    rec.i32(p + 0xac4, 0)
    rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x200 if r.random() < 0.5 else mc.u32(m + 0x6c8))
    rec.i16(q + 0x882, mc.u16(q + 0x882) & ~1)
    rec.i32(q + 0x8f4, 0)
    rec.i32(q + 0xac0, 0)
    rec.i8(q + 0x8a2, 0)
    rec.i8(q + 0x8a1, 0)
    rec.i32(q + 0x64, 0)
    rec.i8(q + 0x883, mc.u8(q + 0x883) | 2)
    rec.i8(q + 0x9bb, 1)
    rec.i32(q + 0x8b0, pick([51, 52, 53, 54, 60, 61, 70, 81, 82, 90, 100]))
    gy = mc.i32(q + 0x78) if mc.u8(q + 0x5b) else 0
    toward_goal = -1 if gy else 1
    rec.i32(q + 0x48, mc.i32(q + 0x80) + r.randint(-20, 20))
    rec.i32(q + 0x4c, gy + toward_goal * r.randint(0, 60))
    h = mc.u16(q + 0x50) % 360
    fx, fy = mc.i32(FEET + h * 0x3c), mc.i32(FEET + h * 0x3c + 4)
    d = r.randint(201, 240)
    sx, sy = mc.i32(q + 0x48) + fx, mc.i32(q + 0x4c) + fy
    dx, dy = pick([(d, 0), (-d, 0), (0, toward_goal * d)])
    rec.i32(p + 0x48, sx + dx)
    rec.i32(p + 0x4c, sy + dy)
    others = [x for x in opp if x != q]
    for x in others:
        rec.i32(x + 0x48, mc.i32(p + 0x48) + pick([-1, 1]) * r.randint(420, 600))
        rec.i32(x + 0x4c, mc.i32(p + 0x4c) + pick([-1, 1]) * r.randint(420, 600))
    mover = pick(others)
    rec.i16(mover + 0x882, mc.u16(mover + 0x882) & ~1)
    rec.i32(mover + 0x8f4, 0)
    return tie_search(rec, r, calls, mover, clone_from=q if r.random() < 0.7 else None)


for _k in (0, 5):
    GROUPS[f'm4-p3fx3-pickd-{_k}'] = (G2.snap_any(0x00926620, _k), gen_pick_deep, 0.5)


def gen_pick_flag(rec, r):
    """With `fresh`: one man close to p (his feet under 50 away) in the
    'minus' path (+0x8a2, +0xac0 0, far from the goal he attacks, no line
    bonus before version 0xdb), p's flags for the wide pulls of the first
    pick (bits 6 without 0x700, and 0x80 or 0x800 by his end), the man's x
    left of, level with or right of p's; the sum the pull halves can go below
    zero; then a second man tie-searched against him."""
    calls = G2.gen_pick(rec, r)
    w, mc, m = rec.w, rec.mc, rec.w.match
    fn, p, args = calls[-1]
    pick = r.choice
    calls[-1] = (fn, p, [1])
    opp_t = mc.u32(p + 0x70)
    opp = [mc.u32(opp_t + 0x534 + 4 * i) for i in range(mc.i32(opp_t + 0x568))]
    opp = [q for q in opp if q and q != mc.u32(m + 0x42424)]
    if len(opp) < 2:
        return calls
    q = pick(opp)
    upp = pick([0, 1])
    rec.i8(p + 0x5b, upp)
    rec.i8(opp_t + 0x570, 1)
    rec.i16(p + 0x882, pick([2, 4, 6]) | (0x80 if upp else 0x800) | pick([0, 0, 0x80, 0x800]))
    rec.i16(m + 6, pick([0xda, 0xd9, 0xd5]))
    for o in (0xaac, 0xaa8, 0xac4):
        rec.i32(p + o, 0)
    L_ = mc.i32(p + 0x78)
    rec.i32(m + 0x6e4, L_ // 2 + r.randint(-50, 50))
    rec.i16(q + 0x882, mc.u16(q + 0x882) & ~1)
    rec.i32(q + 0x8f4, 0)
    rec.i32(q + 0xac0, 0)
    rec.i8(q + 0x8a2, 1)
    rec.i32(q + 0x64, 0)
    rec.i8(q + 0x9bb, 1)
    rec.i32(q + 0x8b0, pick([51, 52, 53, 60, 61, 80, 81, 90, 100]))
    gy = mc.i32(q + 0x78) if mc.u8(q + 0x5b) else 0
    inward = -1 if gy else 1
    qx = mc.i32(q + 0x80) + r.randint(-200, 200)
    qy = gy + inward * r.randint(330, 440)
    rec.i32(q + 0x48, qx)
    rec.i32(q + 0x4c, qy)
    x = pick([0, 0, -1, 1, -2, 2, -3, 3, -4, 4, -6, 6, r.randint(-20, 20)])
    rec.i32(p + 0x48, qx - x)
    rec.i32(p + 0x4c, qy + pick([-1, 1]) * r.randint(0, 40))
    others = [o for o in opp if o != q]
    for o in others:
        rec.i32(o + 0x48, mc.i32(p + 0x48) + pick([-1, 1]) * r.randint(420, 600))
        rec.i32(o + 0x4c, mc.i32(p + 0x4c) + pick([-1, 1]) * r.randint(420, 600))
    mover = pick(others)
    rec.i16(mover + 0x882, mc.u16(mover + 0x882) & ~1)
    rec.i32(mover + 0x8f4, 0)
    return tie_search(rec, r, calls, mover, clone_from=q if r.random() < 0.7 else None)


for _k in (0, 5):
    GROUPS[f'm4-p3fx3-pickf-{_k}'] = (G2.snap_any(0x00926620, _k), gen_pick_flag, 0.5)


def gen_pick_201(rec, r):
    """Without `fresh`: the watched man (+0xac4, +0x9c0 set) first in the
    list, kept by his +0x9c0 with a score over 200 (+0xac0 1, 'minus', the
    +0xac4 bonus); a later man in the 'minus' path with the line bonus of
    250 put on the axis from the point (read from the original) at the
    distance where the pick turns from him to the watched man, so his final
    score sits on 200 / 201."""
    calls = G2.gen_pick(rec, r)
    w, mc, m = rec.w, rec.mc, rec.w.match
    fn, p, args = calls[-1]
    pick = r.choice
    calls[-1] = (fn, p, [0])
    team = mc.u32(p + 0x6c)
    opp_t = mc.u32(p + 0x70)
    opp = [mc.u32(opp_t + 0x534 + 4 * i) for i in range(mc.i32(opp_t + 0x568))]
    opp = [q for q in opp if q and q != mc.u32(m + 0x42424)]
    if len(opp) < 2:
        return calls
    i1 = r.randint(0, len(opp) - 2)
    q1, q2 = opp[i1], pick(opp[i1 + 1:])
    rec.i8(opp_t + 0x570, 1)
    rec.i16(p + 0x882, pick([0x106, 0x206, 0x406, 0x102, 0x104]))
    rec.i16(m + 6, pick([0xd5, 0xda, 0xdc, 0xdd]))
    rec.i32(p + 0xaac, 0)
    rec.i32(p + 0xaa8, 0)
    rec.i32(p + 0xac4, q1)
    rec.i8(p + 0x9ba, 0)
    rec.i32(p + 0x8f4, 0)
    L_ = mc.i32(p + 0x78)
    rec.i32(m + 0x6d4, L_ // 2)
    g = mc.u32(team + 0x444)
    if g:
        rec.i32(g + 0x8c4, mc.i32(g + 0x8c8))                     # no coach's line
    for q in (q1, q2):
        rec.i16(q + 0x882, mc.u16(q + 0x882) & ~1)
        rec.i8(q + 0x883, mc.u8(q + 0x883) & ~2)
        rec.i32(q + 0x8f4, 0)
        rec.i8(q + 0x8a2, 1)
        rec.i8(q + 0x8a1, 0)
        rec.i32(q + 0x64, 0)
        rec.i8(q + 0x9bb, 1)
        rec.i32(q + 0x8b0, pick([30, 35, 40, 45, 50]))
    rec.i32(q1 + 0xac0, 1)
    rec.i8(q1 + 0x9c0, pick([1, 2]))
    rec.i32(q2 + 0xac0, pick([0, 1]))
    xy = tap(rec, calls, AT_XY, ('ecx', 'edi'))
    if xy is None:
        return calls
    X, Y = xy
    for o in opp:
        if o not in (q1, q2):
            rec.i32(o + 0x48, X + pick([-1, 1]) * r.randint(420, 600))
            rec.i32(o + 0x4c, Y + pick([-1, 1]) * r.randint(420, 600))

    def put(q, d, axis):
        h = mc.u16(q + 0x50) % 360
        fx, fy = mc.i32(FEET + h * 0x3c), mc.i32(FEET + h * 0x3c + 4)
        dx, dy = axis
        rec.i32(q + 0x48, X - fx - dx * d)
        rec.i32(q + 0x4c, Y - fy - dy * d)
    axes = [(1, 0), (-1, 0), (0, 1), (0, -1)]
    put(q1, r.randint(52, 149), pick(axes))
    ax2 = pick(axes)
    lo, hi = 0, 299
    put(q2, lo, ax2)
    plo = G2.trial(rec, fn, p, args)
    put(q2, hi, ax2)
    phi = G2.trial(rec, fn, p, args)
    if plo == phi:
        put(q2, r.randint(0, 299), ax2)
        return calls
    while hi - lo > 1:
        mid = (lo + hi) // 2
        put(q2, mid, ax2)
        if G2.trial(rec, fn, p, args) == plo:
            lo = mid
        else:
            hi = mid
    put(q2, pick([lo, hi, hi]), ax2)
    return calls


for _k in (0, 5):
    GROUPS[f'm4-p3fx3-pick201-{_k}'] = (G2.snap_any(0x00926620, _k), gen_pick_201, 0.5)


def gen_pick_683(rec, r):
    """Without `fresh`, version 0xdb, p's flags 6 alone (the bonus for men
    without +0x884 bits 0x60, no wide pulls): the watched man first, kept
    by +0x9c0, his score equal to his distance (201..230: 'minus' -100, the
    +0xac4 bonus +100) and his pressure 60..100, so the first pick pulls it
    up by (field - 50) * 1.5; a later man ('minus', +0xac0 1, the bonus of
    250) whose score falls in the 80-wide window above the watched man's
    before that pull or after it, with a pressure field far below zero
    (the next compare lets him in or not)."""
    calls = G2.gen_pick(rec, r)
    w, mc, m = rec.w, rec.mc, rec.w.match
    fn, p, args = calls[-1]
    pick = r.choice
    calls[-1] = (fn, p, [0])
    team = mc.u32(p + 0x6c)
    opp_t = mc.u32(p + 0x70)
    opp = [mc.u32(opp_t + 0x534 + 4 * i) for i in range(mc.i32(opp_t + 0x568))]
    opp = [q for q in opp if q and q != mc.u32(m + 0x42424)]
    if len(opp) < 2:
        return calls
    i1 = r.randint(0, len(opp) - 2)
    q1, q2 = opp[i1], pick(opp[i1 + 1:])
    rec.i8(opp_t + 0x570, 1)
    rec.i16(p + 0x882, 6)
    rec.i16(m + 6, 0xdb)
    rec.i32(p + 0xaac, 0)
    rec.i32(p + 0xaa8, 0)
    rec.i32(p + 0xac4, q1)
    rec.i8(p + 0x9ba, 0)
    rec.i32(p + 0x8f4, 0)
    L_, W_ = mc.i32(p + 0x78), mc.i32(p + 0x7c)
    rec.i32(m + 0x6d0, W_ // 2)
    rec.i32(m + 0x6d4, L_ // 2)
    ball = mc.u32(m + 0x68)
    rec.i32(ball + 8, mc.i32(ball + 0x3f20))
    g = mc.u32(team + 0x444)
    if g:
        rec.i32(g + 0x8c4, mc.i32(g + 0x8c8))
    for q in (q1, q2):
        rec.i16(q + 0x882, mc.u16(q + 0x882) & ~0x61)
        rec.i16(q + 0x884, mc.u16(q + 0x884) & ~0x60)
        rec.i32(q + 0x8f4, 0)
        rec.i8(q + 0x8a2, 1)
        rec.i8(q + 0x8a1, 0)
        rec.i32(q + 0x64, 0)
        rec.i8(q + 0x9bb, 1)
    rec.i16(q1 + 0x884, mc.u16(q1 + 0x884) | 0x20)
    pf1 = r.randint(57, 100)
    rec.i32(q1 + 0x8b0, pf1)
    rec.i32(q1 + 0xac0, 0)
    rec.i8(q1 + 0x9c0, pick([1, 2]))
    rec.i32(q2 + 0xac0, 1)
    rec.i32(q2 + 0x8b0, pick([-1000, -400, -2000]))
    xy = tap(rec, calls, AT_XY, ('ecx', 'edi'))
    if xy is None:
        return calls
    X, Y = xy
    for o in opp:
        if o not in (q1, q2):
            rec.i32(o + 0x48, X + pick([-1, 1]) * r.randint(420, 600))
            rec.i32(o + 0x4c, Y + pick([-1, 1]) * r.randint(420, 600))

    def put(q, d, axis):
        h = mc.u16(q + 0x50) % 360
        fx, fy = mc.i32(FEET + h * 0x3c), mc.i32(FEET + h * 0x3c + 4)
        dx, dy = axis
        rec.i32(q + 0x48, X - fx - dx * d)
        rec.i32(q + 0x4c, Y - fy - dy * d)
    b1 = r.randint(201, 230)
    gap = (pf1 - 50) * 15 // 10
    put(q1, b1, pick([(0, 1), (0, -1), (1, 0), (-1, 0)]))
    put(q2, min(199, b1 - 70 + r.randint(0, gap - 1) + pick([0, 0, 0, -1, 1])), pick([(0, 1), (0, -1), (1, 0), (-1, 0)]))
    return calls


for _k in (0, 5):
    GROUPS[f'm4-p3fx3-pick683-{_k}'] = (G2.snap_any(0x00926620, _k), gen_pick_683, 0.5)
