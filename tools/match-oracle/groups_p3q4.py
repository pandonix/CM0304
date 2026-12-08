"""P3-Q4 fixture groups: the last branch directions of 00912020 (choose_pass,
4.1.0 00906ed0, src/core/pass-choice.js) that the P3-F2 and P3-Q3 groups
(groups_p3f2.py, groups_p3q3.py) leave unreached. Same snapshot worlds and
the same base fuzz; each mode then forces the inputs of one region.

    groups_p3q4.py cover [n] [group,...]          branch-direction coverage (union)
    groups_p3q4.py diag [n] [group,...] a,b,...   how often each address runs, with
                                                  the registers of the first few visits
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p3f2 as F2                              # noqa: E402
import groups_p3q3 as Q3                              # noqa: E402
import groups_p3q2 as Q2                              # noqa: E402

PASS415, PASS410 = F2.PASS415, F2.PASS410
RETURNS = F2.RETURNS

def attack_y(mc, p):
    """Mv.endYFlipped: the goal line the passer attacks."""
    return mc.i32(p + 0x78) if mc.u8(p + 0x5b) else 0


def towards(mc, p, d):
    """A y d in from the attacked goal line."""
    return attack_y(mc, p) - d if mc.u8(p + 0x5b) else d


def face(rec, r, p, x, y, spread):
    """Turn the passer towards (x, y), give or take `spread` degrees."""
    h = Q2.heading(rec.mc, p, x, y)
    rec.i16(p + 0x50, (h + r.randint(-spread, spread)) % 360)


def open_play(rec, p):
    """No restart under way and no set-piece instruction: the path through
    0x912ae0 to the open-play kicks (0x912e36 on)."""
    mc, m = rec.mc, rec.w.match
    rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) & ~0xf000)
    rec.i32(m + 0x5ec4, 0)
    rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) & ~0x1c0)
    rec.i16(p + 0x882, mc.u16(p + 0x882) & ~1)
    for o in (0x9c0, 0x8af, 0x8ad):
        rec.i8(p + o, 0)


def place_mates(rec, r, p, ys, xs, k):
    mc, m = rec.mc, rec.w.match
    rec.i32(m + 0x5eb0, mc.i32(m + 0xb0) - 1)      # the zone grid recounted this call
    for q in r.sample(Q3.mates(rec, p), min(k, len(Q3.mates(rec, p)))):
        rec.i32(q + 0x48, r.choice(xs))
        rec.i32(q + 0x4c, r.choice(ys))


def f_cross(rec, r, p):
    """The ball on a crossing point (wide, in the last 300) in open play: the
    cross from the wing (0x913108, kind 0x6a) and its prologue clamps."""
    mc, m = rec.mc, rec.w.match
    open_play(rec, p)
    Lh, W, cx = mc.i32(p + 0x78), mc.i32(p + 0x7c), mc.i32(p + 0x80)
    rec.i8(p + 0x5b, r.choice([0, 1]))
    wing = r.choice([r.randint(10, 150), W - r.randint(10, 150)])
    by = towards(mc, p, r.randint(20, 290))
    rec.i32(m + 0x6d0, wing)
    rec.i32(m + 0x6d4, by)
    rec.i32(p + 0x48, wing + r.randint(-20, 20))
    rec.i32(p + 0x4c, r.choice([by, by, towards(mc, p, r.randint(200, 700))]))
    face(rec, r, p, cx, attack_y(mc, p), r.choice([0, 10, 30, 60]))
    if r.random() < 0.4:
        rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) | 0x1000)
    if r.random() < 0.3:
        rec.i32(p + 0xb90, r.choice([-4, -5]))
    st = mc.u32(p + 0xc60)
    if st and r.random() < 0.5:
        rec.i8(st + 0x30, r.choice([6, 10, 20]))
        rec.i8(st + 0x31, r.choice([0, 1, 2]))
    t4 = mc.u32(mc.u32(p + 0x6c) + 0x444)
    rec.i8(t4 + 0x890, r.choice([0, 0, 1]))
    if r.random() < 0.4:
        rec.i8(m + 8, 1)
        rec.i32(m + 0x6b4, 0)
        rec.i32(m + 0x6b8, r.choice([0, 1, 5, 13, 14, 15, 20]))
    if r.random() < 0.5:
        rec.i32(p + 0xc68, r.choice([0x8000000, 0x10000000, 0x2000000, 0x2000000 | 0x8000000, 0]))
        rec.i32(p + 0xbf4, r.choice([15, 20, 30]))
    if r.random() < 0.3:
        rec.i32(p + 0xc54, r.choice([0, 1, 5, 9, 10, 20]))
    # team-mates in the wings and the end (wingCount, sideInEnd)
    ys = [towards(mc, p, d) for d in (20, 60, 100, 150, 200, 250, 300, 400)]
    xs = [r.randint(0, 100), W - r.randint(0, 100), cx + r.randint(-250, 250)]
    if r.random() < 0.4:
        xs = [r.randint(0, 60), W - r.randint(0, 60)]
    place_mates(rec, r, p, ys, xs, r.randint(0, 8))
    deep = mc.u32(mc.u32(p + 0x6c) + 0x530)
    if deep and r.random() < 0.5:
        rec.i32(deep + 0x4c, towards(mc, p, r.choice([20, 60, 100, 130, 200])))


def clear_opponents(rec, r, p, k):
    """Most opponents far from the passer's path (low path risk)."""
    mc = rec.mc
    team = mc.u32(p + 0x6c)
    W = mc.i32(p + 0x7c)
    py = mc.i32(p + 0x4c)
    for q in F2.players(rec.w):
        if mc.u32(q + 0x6c) != team and r.random() < k:
            rec.i32(q + 0x48, r.choice([r.randint(0, 40), W - r.randint(0, 40)]))
            rec.i32(q + 0x4c, py + r.randint(-60, 60))


def crowd(rec, r, p, tx, ty, k):
    """k opponents near the line from the passer to (tx, ty), 15..90 off it
    (path risks of a few points each rather than none or 20)."""
    mc = rec.mc
    team = mc.u32(p + 0x6c)
    px, py = mc.i32(p + 0x48), mc.i32(p + 0x4c)
    opps = [q for q in F2.players(rec.w) if mc.u32(q + 0x6c) != team]
    for q in r.sample(opps, min(k, len(opps))):
        t = r.uniform(0.2, 1.1)
        off = r.choice([-1, 1]) * r.randint(15, 90)
        rec.i32(q + 0x48, int(px + (tx - px) * t) + off)
        rec.i32(q + 0x4c, int(py + (ty - py) * t) + r.randint(-20, 20))


def f_long(rec, r, p):
    """A throw / free kick deep in the own half (+0x8ad): the long ball
    (0x9138ed, kinds 0x73 / 0x74), its instruction scores and clamps."""
    mc, m = rec.mc, rec.w.match
    open_play(rec, p)
    rec.i8(p + 0x8ad, 1)
    if r.random() < 0.3:
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x1000)
    Lh = mc.i32(p + 0x78)
    y = Lh - towards(mc, p, r.randint(50, 600)) if True else 0
    rec.i32(p + 0x4c, y)
    rec.i32(m + 0x6d4, y)
    rec.i32(m + 0x6d0, mc.i32(p + 0x48))
    rec.i8(mc.u32(p + 0x6c) + 0x570, 0)
    rec.i32(p + 0xc68, Q3.bits(r, [4, 8, 0x10, 1, 0x40000, 0x80000, 0x100000, 0x200000, 0x800000], r.randint(1, 3)))
    rec.i32(p + 0xc78, Q3.bits(r, [2, 4, 8, 0x100, 0x20, 0x40, 0x80], r.randint(0, 2)))
    rec.i32(p + 0xbf4, r.choice([0, 15, 20, 30]))
    t4 = mc.u32(mc.u32(p + 0x6c) + 0x444)
    rec.i32(t4 + 0xd58, r.choice([0, 50, 100, 300, 500, 1000]))
    rec.i32(t4 + 0x884, r.choice([0, 1, 5, 10, 20]))
    if r.random() < 0.5:
        clear_opponents(rec, r, p, 0.9)


def f_line(rec, r, p):
    """A player on a line (+0x882 & 1) with +0x8ad: the pass into the space
    ahead (0x9128ea), a negative +0xc28 (the 50 clamp of 0x9129b6)."""
    mc, m = rec.mc, rec.w.match
    open_play(rec, p)
    rec.i16(p + 0x882, mc.u16(p + 0x882) | 1)
    rec.i8(p + 0x8ad, 1)
    rec.i16(m + 6, r.choice([0xd3, 0xd4, 0xd5, 0xd9, 0xda, 0xdb, 0xe0]))
    rec.i32(p + 0x48, mc.i32(p + 0x80) + r.randint(-60, 60))
    face(rec, r, p, mc.i32(p + 0x80), attack_y(mc, p), 20)
    rec.i32(p + 0xc28, r.choice([-1, -3, -6, -7, -11, -12, -20, -40, 0, 5, 20]))


def f_corner(rec, r, p):
    """Crosses from the corner of the box (0x913e00 / 0x91437c, kind 0x67):
    the passer wide of the box in the last 450, facing a corner, team-mates
    in the corner blocks, the risk limit 4 / 5 against risks near 10, the
    instruction scores; now and then +0x48 past L - 280 (the crossY clamps
    read the length against the passer's x)."""
    mc, m = rec.mc, rec.w.match
    open_play(rec, p)
    Lh, W, cx = mc.i32(p + 0x78), mc.i32(p + 0x7c), mc.i32(p + 0x80)
    rec.i8(p + 0x5b, r.choice([0, 1]))
    x = r.choice([r.randint(0, 120), W - r.randint(0, 120)])
    if r.random() < 0.25:
        x = Lh - r.randint(150, 279)
    rec.i32(p + 0x48, x)
    rec.i32(p + 0x4c, towards(mc, p, r.randint(230, 460)))
    rec.i32(m + 0x6d0, x)
    rec.i32(m + 0x6d4, mc.i32(p + 0x4c))
    rec.i32(p + 0x988, mc.i32(m + 0xb0) - r.choice([0, 5, 100, 1000]))
    corner = r.choice([0, W])
    face(rec, r, p, corner, attack_y(mc, p), r.choice([5, 30, 60]))
    rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) | r.choice([0, 0x1000]))
    rec.i8(p + 0xb28, 0)
    t4 = mc.u32(mc.u32(p + 0x6c) + 0x444)
    rec.i8(t4 + 0x890, 0)
    rec.i32(p + 0xc68, r.choice([0, 4, 8, 0x10, 1, 0x10 | 0x2000000, rec.mc.u32(p + 0xc68)]))
    rec.i32(p + 0xc78, r.choice([0, 2, 4, 8, 0x20, 0x60, 0x80, 0xa0]))
    rec.i32(p + 0xbf4, r.choice([0, 20, 20]))
    rec.i32(p + 0xbbc, r.choice([0, 20, 20]))
    rec.i32(p + 0xc54, r.choice([0, 1, 5, 20]))
    ly = mc.u32(mc.u32(p + 0x70) + 0x52c)
    if ly and r.random() < 0.5:
        rec.i32(ly + 0x4c, towards(mc, p, r.choice([0, 50, 100, 150, 200, 300])))
    ys = [towards(mc, p, d) for d in (10, 40, 80, 120, 160, 200)]
    place_mates(rec, r, p, ys, [r.randint(0, 150), W - r.randint(0, 150), cx + r.randint(-150, 150)],
                r.randint(0, 5))
    clear_opponents(rec, r, p, r.choice([0, 0.5, 0.95]))
    if r.random() < 0.6:
        crowd(rec, r, p, r.choice([100, W - 100]), towards(mc, p, r.randint(50, 250)), r.randint(1, 5))


def f_cutback(rec, r, p):
    """Cut-backs from the goal line (0x914804, kind 0x71): +0x8af, the passer
    within 450 of the far end outside the far box, either side of the
    centre, facing anywhere (the heading wrap of 0x914911)."""
    mc, m = rec.mc, rec.w.match
    open_play(rec, p)
    rec.i8(p + 0x8af, 1)
    Lh, W, cx = mc.i32(p + 0x78), mc.i32(p + 0x7c), mc.i32(p + 0x80)
    rec.i8(p + 0x5b, r.choice([0, 1]))
    x = r.choice([r.randint(0, 150), W - r.randint(0, 150), cx + r.randint(-300, 300)])
    rec.i32(p + 0x48, x)
    rec.i32(p + 0x4c, towards(mc, p, r.randint(0, 450)))
    rec.i32(p + 0x988, mc.i32(m + 0xb0) - r.choice([0, 100, 1000]))
    rec.i16(p + 0x50, r.randint(0, 359))
    rec.i32(p + 0xbe8, r.choice([5, 10, 20, 40]))
    clear_opponents(rec, r, p, r.choice([0, 0.95]))


def f_run(rec, r, p):
    """A ball to the line player (team +0x530) making a run (0x914c96, kind
    0x68): him within 450 of the far end, the passer further back, his
    +0x64 on the 200 / 750 bounds."""
    mc, m = rec.mc, rec.w.match
    open_play(rec, p)
    Lh, W, cx = mc.i32(p + 0x78), mc.i32(p + 0x7c), mc.i32(p + 0x80)
    rec.i32(p + 0x4c, towards(mc, p, r.randint(451, 900)))
    rec.i32(p + 0x988, mc.i32(m + 0xb0) - r.choice([100, 1000]))
    rec.i8(mc.u32(p + 0x6c) + 0x570, r.choice([0, 0, 1]))
    rec.i8(p + 0xb28, 0)
    face(rec, r, p, cx, attack_y(mc, p), r.choice([10, 60]))
    q = mc.u32(mc.u32(p + 0x6c) + 0x530)
    if q:
        rec.i32(q + 0x4c, towards(rec.mc, q, r.randint(100, 449)) if r.random() < 0.8 else r.randint(0, Lh))
        rec.i32(q + 0x48, cx + r.randint(-200, 200))
        rec.i32(q + 0x64, r.choice([199, 200, 201, 400, 749, 750, 751, 1000]))
    clear_opponents(rec, r, p, r.choice([0, 0.95]))


def receiver(rec, r, p, dmin, dmax):
    """A team-mate made an eligible receiver dmin..dmax ahead of the passer,
    the passer facing him."""
    mc = rec.mc
    qs = Q3.mates(rec, p)
    if not qs:
        return None
    q = r.choice(qs)
    rec.i8(q + 0x8a6, 1)
    rec.i32(q + 0x8f4, 0x194)
    W = mc.i32(p + 0x7c)
    py = mc.i32(p + 0x4c)
    d = r.randint(dmin, dmax)
    sgn = 1 if mc.u8(p + 0x5b) else -1
    rec.i32(q + 0x4c, py + sgn * d)
    rec.i32(q + 0x48, max(0, min(W, mc.i32(p + 0x48) + r.randint(-d // 3, d // 3))))
    face(rec, r, p, mc.i32(q + 0x48), mc.i32(q + 0x4c), r.choice([0, 10, 30]))
    return q


def f_forward(rec, r, p):
    """A ball into the path of a forward on the opponents' line (0x915963,
    kind 0x68): the receiver flagged (+0x882 0x20), on the line (+0x578),
    250 or more ahead; the instruction and post-side scores, the pressure
    floor of 10."""
    mc, m = rec.mc, rec.w.match
    open_play(rec, p)
    rec.i8(p + 0xb28, 0)
    Lh = mc.i32(p + 0x78)
    rec.i32(p + 0x4c, towards(mc, p, r.randint(500, 900)))
    q = receiver(rec, r, p, 250, 590)
    if not q:
        return
    rec.i16(q + 0x882, mc.u16(q + 0x882) | r.choice([0x20, 0x40, 0x60]))
    rec.i32(mc.u32(p + 0x70) + 0x578, mc.i32(q + 0x4c) + r.randint(-99, 99))
    rec.i32(q + 0xbb0, r.choice([20, 30, 50, 100]))
    if r.random() < 0.5:
        rec.i32(q + 0x48, mc.i32(p + 0x80) + r.randint(-150, 150))
        face(rec, r, p, mc.i32(q + 0x48), mc.i32(q + 0x4c), 10)
    rec.i32(p + 0xc68, r.choice([0, 4, 8, 0x10, 1, rec.mc.u32(p + 0xc68)]))
    rec.i32(p + 0xc78, r.choice([0, 2, 4, 8, 0x100, 0x60, 0xa0, 0x120]))
    rec.i32(p + 0xbf4, r.choice([0, 20, 20]))
    rec.i32(p + 0xc54, r.choice([0, 1, 5, 20]))
    rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) | r.choice([0, 0, 0x1000]))
    rec.i8(p + 0x9bb, 1)
    rec.i32(p + 0x8b0, r.choice([0, 30, 31, 60]))
    clear_opponents(rec, r, p, r.choice([0, 0.5, 0.95]))
    if r.random() < 0.35:
        # the passer on a line (+0x882 & 1), wide, either side of his +0x84
        # line: the 4000 off the receiver's value at 0x915d56
        W = mc.i32(p + 0x7c)
        rec.i16(p + 0x882, mc.u16(p + 0x882) | 1)
        rec.i32(p + 0x48, r.choice([r.randint(0, 100), W - r.randint(0, 100)]))
        rec.i32(p + 0x84, mc.i32(p + 0x4c) + r.choice([-50, -1, 0, 1, 50]))
        face(rec, r, p, mc.i32(q + 0x48), mc.i32(q + 0x4c), 10)


def f_wideahead(rec, r, p):
    """A receiver 401..420 wide of the passer and 421..440 ahead of him
    (+0x5b set), the ball near an end (F+0xa7): the run-in value test of
    0x916212 sits on its 0 (5 * (dy + 100) + 4 * |dx| against 0)."""
    mc, m = rec.mc, rec.w.match
    open_play(rec, p)
    rec.i8(p + 0x5b, 1)
    Lh, W = mc.i32(p + 0x78), mc.i32(p + 0x7c)
    qs = Q3.mates(rec, p)
    if not qs:
        return
    q = r.choice(qs)
    rec.i8(q + 0x8a6, 1)
    rec.i32(q + 0x8f4, 0x194)
    rec.i8(q + 0x5b, 1)
    dx = r.randint(401, 420) * r.choice([-1, 1])
    dy = r.randint(419, 440)
    px = r.randint(0, W)
    if not 0 <= px + dx <= W:
        px = px - 2 * dx if 0 <= px - 2 * dx <= W else (W // 2 - dx // 2)
    py = r.randint(100, Lh - 660)
    rec.i32(p + 0x48, px)
    rec.i32(p + 0x4c, py)
    rec.i32(q + 0x48, px + dx)
    rec.i32(q + 0x4c, py + dy)
    rec.i32(m + 0x6d4, r.choice([r.randint(0, 449), Lh - r.randint(0, 449)]))
    face(rec, r, p, px + dx, py + dy, r.choice([0, 10]))


def f_forward2(rec, r, p):
    """f_forward with the MATCH's last kind 0x75 (+0x118) and the receiver
    the passer's +0x99c now and then (the 2000 off at 0x915f8f)."""
    f_forward(rec, r, p)
    mc, m = rec.mc, rec.w.match
    rec.i32(m + 0x118, r.choice([0x75, 0x75, 0x74]))
    qs = Q3.mates(rec, p)
    if qs and r.random() < 0.6:
        rec.i32(p + 0x99c, r.choice(qs))
    rec.i8(p + 0x8a1, r.choice([0, 1]))


def f_ownbox(rec, r, p):
    """The passer on a line (+0x882 & 1) within 200 of the goal at his
    +0x5b end (0x905040), the box test's end flag (MATCH +0x4268c, bit
    0x20000 of +0x6c8 clear) at the other end so 0x9050c0 holds: the 4000
    off at 0x915d56 not taken (0x915d54)."""
    mc, m = rec.mc, rec.w.match
    open_play(rec, p)
    Lh, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
    fl = r.choice([0, 1])
    rec.i8(p + 0x5b, fl)
    end = 0 if fl else Lh
    rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) & ~0x20000)
    rec.i8(m + 0x4268c, 1 if end == 0 else 0)
    y = r.randint(0, 190)
    y = y if end == 0 else Lh - y
    rec.i32(p + 0x48, cx + r.randint(-50, 50))
    rec.i32(p + 0x4c, y)
    rec.i32(p + 0x84, y + r.choice([-30, -1, 1, 30]))
    rec.i16(p + 0x882, mc.u16(p + 0x882) | 1)
    receiver(rec, r, p, 60, 400)


def f_farbox(rec, r, p, i20=False):
    """The ball on a crossing point (F+0x8a), a receiver in the far box
    nearer goal than the passer (F+0x7b set at 0x916e28): the +0xc68 side
    orders against which side of the centre the two are (0x916e4f on)."""
    mc, m = rec.mc, rec.w.match
    f_cross(rec, r, p)
    rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) & ~0x40)
    cx = mc.i32(p + 0x80)
    qs = Q3.mates(rec, p)
    if not qs:
        return
    q = r.choice(qs)
    rec.i8(q + 0x8a6, 1)
    rec.i32(q + 0x8f4, 0x194)
    rec.i32(q + 0x48, cx + r.choice([-21, -20, -19, 0, 19, 20, 21, r.randint(-200, 200)]))
    ey = attack_y(mc, p)
    rec.i32(q + 0x4c, r.choice([towards(mc, p, r.randint(5, 175)), mc.i32(p + 0x78) - ey + r.choice([-1, 1]) * r.randint(5, 175)]))
    face(rec, r, p, mc.i32(q + 0x48), mc.i32(q + 0x4c), r.choice([0, 10]))
    rec.i32(p + 0xbf4, 20)
    c68 = r.choice([0x80000000, 0x40000000, 0x40000000, 0xc0000000, 0])
    rec.i32(p + 0xc68, (mc.u32(p + 0xc68) & ~0xe0000000) | c68)
    c6c = mc.u32(p + 0xc6c)
    rec.i32(p + 0xc6c, (c6c | 1) if i20 else (c6c & ~1))


def f_farbox_i20(rec, r, p):
    f_farbox(rec, r, p, True)


def f_through(rec, r, p):
    """A runner who gets clear of his marker (0x91730b, F+0x27): him beyond
    the opponents' last man, then the receiver value (F+0x14) pulled below
    0 after the 5000 (his pressure squared at a +0x9c4 0x100 restart, a
    low +0xbbc / +0xba8 product): 0x918779 on the clear path."""
    mc, m = rec.mc, rec.w.match
    open_play(rec, p)
    rec.i32(p + 0xba8, r.choice([20, 100, 300]))
    q = receiver(rec, r, p, 120, 500)
    if not q:
        return
    last = mc.u32(mc.u32(p + 0x70) + 0x52c)
    if last:
        rec.i32(last + 0x4c, mc.i32(q + 0x4c) - (r.randint(1, 60) if mc.u8(p + 0x5b) else -r.randint(1, 60)))
    rec.i8(q + 0x5b, mc.u8(p + 0x5b))
    rec.i32(q + 0x348, r.choice([5, 20, 50]))
    rec.i8(q + 0x9bb, 1)
    rec.i32(q + 0x8b0, r.choice([0, 10, 30, 60, 100]))
    rec.i32(q + 0xbbc, r.choice([-20, -5, 0, 10]))
    rec.i32(q + 0xba8, r.choice([0, 10, 20]))
    if r.random() < 0.6:
        rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) | 0x100)
        rec.i16(q + 0x882, (mc.u16(q + 0x882) & ~1) | r.choice([2, 4, 6]))


def f_lift(rec, r, p):
    """The passer closed down (F+0x12 by +0x9c4 0x1000) and a weak receiver
    (F+0x14 between -1500 and the best so far): the lift to the best + 100
    and its exceptions (0x9178cb on): him in the attacked box on a set
    piece (+0x8af) to a line player, 4.1.5's 0xdf test (F+0x78, +0xc54 < 10,
    F+0x94 = 0 by +0xb90 = -4), the 2000 penalty receiver (F+0x93)."""
    mc, m = rec.mc, rec.w.match
    open_play(rec, p)
    rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) | 0x1000)
    rec.i32(p + 0xbbc, 20)
    q = receiver(rec, r, p, 40, 300)
    if not q:
        return
    rec.i16(q + 0x882, mc.u16(q + 0x882) | r.choice([1, 1, 3, 0]))
    rec.i32(q + 0xbb0, r.choice([0, 1, 5]))
    rec.i32(q + 0xbbc, r.choice([0, 1, 5]))
    sub = r.randint(0, 2)
    if sub == 0:
        rec.i8(p + 0x8af, 1)
        Lh, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
        rec.i32(p + 0x48, cx + r.randint(-150, 150))
        rec.i32(p + 0x4c, r.choice([r.randint(0, 170), Lh - r.randint(0, 170)]))
        receiver(rec, r, p, 40, 200)
    elif sub == 1:
        rec.i16(m + 6, r.choice([0xdf, 0xe0, 0xe1]))
        rec.i32(p + 0xc54, r.choice([0, 5, 9]))
        rec.i32(p + 0xb90, -4)
    else:
        rec.i32(p + 0x99c, q)
        rec.i8(p + 0x8a1, 0)
        rec.i32(m + 0x118, 0)
        rec.i16(q + 0x882, mc.u16(q + 0x882) | 2)


def f_negpress(rec, r, p):
    """The passer's pressure field negative (+0x9bb set, +0x8b0 < -60) and
    +0xba8 at -1 / -2: the draw below pressure / 3 + 20 is negative and
    0x8c6b20 can give 0 and still beat it (0x917eec, 0x917ef0); the
    receiver pressed (F+0x28 >= 50) so the open-cell run before is skipped."""
    mc, m = rec.mc, rec.w.match
    open_play(rec, p)
    rec.i8(p + 0x9bb, 1)
    rec.i32(p + 0x8b0, r.choice([-61, -63, -64, -100, -300]))
    rec.i32(p + 0xba8, r.choice([-1, -2, -1, 0, 5]))
    q = receiver(rec, r, p, 60, 500)
    if not q:
        return
    rec.i8(q + 0x9bb, 1)
    rec.i32(q + 0x8b0, r.choice([50, 60, 100]))


def edge_spot(rec, r, q, W, Lh):
    """Put q on or just inside a touch / goal line, facing out or along it."""
    side = r.randint(0, 3)
    d = r.choice([0, 1, 3, 5, 8, 10, 12])
    x, y = r.randint(0, W), r.randint(0, Lh)
    if side == 0:
        x, head = d, 270
    elif side == 1:
        x, head = W - d, 90
    elif side == 2:
        y, head = d, 0
    else:
        y, head = Lh - d, 180
    rec.i32(q + 0x48, x)
    rec.i32(q + 0x4c, y)
    h = (head + r.choice([0, 0, 30, -30, 60, -60, 90, 180, r.randint(0, 359)])) % 360
    rec.i16(q + 0x50, h)
    rec.i16(q + 0x58, h)
    rec.i32(q + 0x54, r.choice([0, 50, 100, 200]))
    return side


def f_edgefeet(rec, r, p):
    """The pass to feet (0x917aa9): the receiver's feet point (position +
    the feet table at his heading) beyond a line, so the target clamps to
    10 / W - 10 / L - 10. Either F+0x7b from +0x9c4 0x40 with him in his far
    box (his own +0x80 moved under him for the touch lines; the clamps read
    the passer's width), or the predicted position (F+0x28 = 0: his pressure
    field 0 through +0x9bb)."""
    mc, m = rec.mc, rec.w.match
    open_play(rec, p)
    Lh, W = mc.i32(p + 0x78), mc.i32(p + 0x7c)
    qs = Q3.mates(rec, p)
    if not qs:
        return
    q = r.choice(qs)
    rec.i8(q + 0x8a6, 1)
    rec.i32(q + 0x8f4, 0x194)
    side = edge_spot(rec, r, q, W, Lh)
    rec.i8(q + 0x9bb, 1)
    rec.i32(p + 0xbbc, 20)
    rec.i32(p + 0xbc0, r.choice([0, 20]))
    if r.random() < 0.5:
        rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) | 0x40)
        rec.i32(q + 0x8b0, r.choice([0, 10, 40]))
        if side < 2:
            rec.i32(q + 0x80, mc.i32(q + 0x48) + r.randint(-100, 100))
            rec.i32(q + 0x4c, r.choice([r.randint(0, 170), Lh - r.randint(0, 170)]))
        # his far box at the end he is near (the box test reads MATCH +0x5ebc)
        own = mc.i32(q + 0x4c) > Lh // 2
        team = mc.u32(q + 0x6c)
        rec.i32(m + 0x5ebc, team if own else mc.u32(q + 0x70))
    else:
        rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) & ~0x40)
        rec.i32(q + 0x8b0, 0)
        # his position a few ticks on (0x8c6af0): the target, his history done
        rec.i32(q + 0x34, mc.i32(m + 0xb0) - r.choice([0, 1, 5]))
        rec.i32(q + 0x38, mc.i32(q + 0x48))
        rec.i32(q + 0x3c, mc.i32(q + 0x4c))
        rec.i16(q + 0x42, mc.u16(q + 0x50))
    # the passer 60..500 from him, facing him
    qx, qy = mc.i32(q + 0x48), mc.i32(q + 0x4c)
    for _ in range(8):
        px, py = qx + r.randint(-400, 400), qy + r.randint(-400, 400)
        if 0 <= px <= W and 0 <= py <= Lh and 3600 <= (px - qx) ** 2 + (py - qy) ** 2 <= 250000:
            break
    rec.i32(p + 0x48, px)
    rec.i32(p + 0x4c, py)
    face(rec, r, p, qx, qy, 5)


def f_loft2(rec, r, p):
    """4.1.0's lofted ball over the top (MATCH +6 below 0xd1, 0x918ec8 on):
    the passer near a touch or goal line, a receiver 300..600 on in the
    attacking direction beyond the opponents' line (+0x578), so the
    stretched target (4 / 3 of the length, at most 600) can leave the pitch
    (the 0 / width / length clamps)."""
    mc, m = rec.mc, rec.w.match
    open_play(rec, p)
    rec.i16(m + 6, r.choice([0xc0, 0xc9, 0xca, 0xd0]))
    Lh, W = mc.i32(p + 0x78), mc.i32(p + 0x7c)
    fl = r.choice([0, 1])
    rec.i8(p + 0x5b, fl)
    rec.i32(p + 0xbbc, 20)
    rec.i8(mc.u32(mc.u32(p + 0x6c) + 0x444) + 0x880, r.choice([0, 1]))
    sgn = 1 if fl else -1
    edge = r.randint(0, 2)
    if edge == 0:       # near the goal line ahead
        py = Lh - r.randint(300, 420) if fl else r.randint(300, 420)
        px = r.randint(50, W - 50)
    else:               # near a touch line
        py = r.randint(200, Lh - 200)
        px = r.randint(5, 120) if edge == 1 else W - r.randint(5, 120)
    rec.i32(p + 0x48, px)
    rec.i32(p + 0x4c, py)
    qs = Q3.mates(rec, p)
    if not qs:
        return
    q = r.choice(qs)
    rec.i8(q + 0x8a6, 1)
    rec.i32(q + 0x8f4, 0x194)
    d = r.randint(220, 450)
    dx = int(d * r.uniform(-0.6, 0.6))
    if edge == 1:
        dx = -abs(dx)
    elif edge == 2:
        dx = abs(dx)
    qx, qy = max(0, min(W, px + dx)), py + sgn * int((d * d - dx * dx) ** 0.5)
    if edge == 0 and r.random() < 0.7:
        qx, qy = px + r.randint(-60, 60), (Lh - r.randint(0, 10)) if fl else r.randint(0, 10)
    elif edge == 2 and r.random() < 0.7:
        qx = W - r.randint(0, 10)
    rec.i32(q + 0x48, qx)
    rec.i32(q + 0x4c, max(0, min(Lh, qy)))
    rec.i32(mc.u32(p + 0x70) + 0x578, py + sgn * r.randint(20, 150))
    face(rec, r, p, qx, qy, 10)
    rec.i8(q + 0x9bb, 1)
    rec.i32(q + 0x8b0, r.choice([0, 20, 30, 60]))
    rec.i32(p + 0xc68, r.choice([0, 0x40000, 0x80000, 0x100000, 0x200000]))
    rec.i8(mc.u32(p + 0x6c) + 0x570, 0)


def f_loft_far(rec, r, p):
    """f_loft2 towards the far goal line with +0x5b set (the length clamp)."""
    mc = rec.mc
    for _ in range(20):
        f_loft2(rec, r, p)
        if mc.u8(p + 0x5b) and mc.i32(p + 0x4c) > mc.i32(p + 0x78) - 430:
            break
    # the forced receiver (the one at the line) the only mate ahead
    py, Lh = mc.i32(p + 0x4c), mc.i32(p + 0x78)
    for q in Q3.mates(rec, p):
        if mc.i32(q + 0x4c) < Lh - 20:
            rec.i32(q + 0x4c, max(0, py - r.randint(250, 500)))


def f_curl(rec, r, p):
    """The cross to the set-piece target (+0x9c4 0x40, 0x9194d6, kind 0x72):
    the curl held to the ball's distance from the attacked line / 30 on
    the passer's side of the centre; the ball (MATCH +0x6d4) on, short of
    and beyond either goal line."""
    mc, m = rec.mc, rec.w.match
    open_play(rec, p)
    rec.i32(p + 0x9c4, (mc.u32(p + 0x9c4) & ~0x100) | 0x40)
    rec.i32(p + 0xc04, r.choice([5, 20, 40]))
    rec.i32(p + 0xbd0, r.choice([20, 40, 100]))
    rec.i32(p + 0xc54, r.choice([20, 20, 5]))
    Lh, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
    rec.i8(p + 0x5b, r.choice([0, 1]))
    rec.i32(p + 0x48, cx + r.choice([-200, -50, -1, 0, 1, 50, 200]))
    ey = r.choice([0, Lh])
    rec.i32(m + 0x6d4, ey + r.choice([-300, -150, -60, -30, -1, 0, 1, 30, 60, 150, 300]))
    rec.i32(m + 0x6d8, r.choice([0, 1, 2]))
    receiver(rec, r, p, 130, 500)


def f_slow(rec, r, p):
    """A short pass with the passer's pressure field well below 0 (+0x9bb,
    +0x8b0): the pace floor min(300, max(+0x8b0 + F+0x28 + 200, 2 * length))
    falls under 200, so the pace (F+0x58) can end under 200 (0x9193d1) and
    a line receiver's height cap under 0 (0x9192a8); a few opponents near
    the path for a risk above 0."""
    mc, m = rec.mc, rec.w.match
    open_play(rec, p)
    rec.i8(p + 0x9bb, 1)
    rec.i32(p + 0x8b0, r.choice([-150, -250, -400]))
    q = receiver(rec, r, p, 30, r.choice([90, 199]))
    if not q:
        return
    rec.i8(q + 0x9bb, 1)
    rec.i32(q + 0x8b0, r.choice([0, 0, 10]))
    if r.random() < 0.5:
        rec.i16(q + 0x882, mc.u16(q + 0x882) | 1)
    rec.i32(p + 0xbbc, r.choice([0, 20]))
    if r.random() < 0.6:
        crowd(rec, r, p, mc.i32(q + 0x48), mc.i32(q + 0x4c), r.randint(1, 4))


def f_safe2(rec, r, p):
    """A clear favourite (F+0x20 above 10000) with some risk: the loop that
    tries safer versions of the same ball (0x919854 on): +0xba8 high so it
    goes round, +0xbd0 high for the curl redraws past -15 / 15, short and
    middle lengths for the height caps 6 / 10."""
    mc = rec.mc
    r.choice([f_through, f_farbox, f_forward, f_lift])(rec, r, p)
    rec.i32(p + 0xba8, r.choice([100, 300]))
    rec.i32(p + 0xbd0, r.choice([20, 60, 100]))
    rec.i8(p + 0x9bb, 1)
    rec.i32(p + 0x8b0, r.choice([0, 5, 10]))
    qs = Q3.mates(rec, p)
    if qs and r.random() < 0.5:
        q = r.choice(qs)
        crowd(rec, r, p, mc.i32(q + 0x48), mc.i32(q + 0x4c), r.randint(1, 3))


def f_runbox(rec, r, p):
    """The ball into the box for a runner (0x9197ab, kind 0x69) with +0xbc0
    well below 0: the pace draw's floor 400 + 4 * roll goes under 350, so
    the 350 cap for a lead pass (F+0x60) is not needed (0x919815)."""
    f_farbox(rec, r, p)
    rec.i32(p + 0xbc0, r.choice([-20, -40, -60, -100]))


def frame_byte(v, o):
    return (v['frame'][o & ~3] >> (8 * (o & 3))) & 0xff


def f_short(rec, r, p):
    """A pass of 100..199 with a height already drawn high (F+0x54 10 or
    more, 0x91917f): a loft or a lead ball redrawn short."""
    r.choice([f_slow, f_loft2, f_forward, f_through])(rec, r, p)


def f_retry(rec, r, p):
    """A lead pass (F+0x7a) with the manager's +0x8a0 high: a draw below it
    above the pass's score F+0x8c sends the search round again (0x9181d2)."""
    mc = rec.mc
    r.choice([f_through, f_run, f_forward, f_forward2, f_wideahead])(rec, r, p)
    rec.i32(mc.u32(mc.u32(p + 0x6c) + 0x444) + 0x8a0, r.choice([200, 1000, 5000]))
    for q in Q3.mates(rec, p):      # wingers or forwards (+0x882 0x60) keen to run
        rec.i32(q + 0xbb0, r.choice([60, 100]))
        rec.i16(q + 0x882, mc.u16(q + 0x882) | 0x40)


def f_i20(rec, r, p):
    """The cross from the wing with +0xc6c bit 0 (0x008f4330 tests it with
    +0xc68 0x20000000)."""
    f_cross(rec, r, p)
    mc = rec.mc
    rec.i32(p + 0xc68, mc.u32(p + 0xc68) & ~0xe0000000)
    rec.i32(p + 0xc6c, mc.u32(p + 0xc6c) | 1)
    rec.i32(p + 0xbf4, 20)


REGS = ('eax', 'ecx', 'edx', 'ebx', 'esp', 'ebp', 'esi', 'edi')


def probe_regs(rec, call, addr):
    """Run the call in the original without recording it (memory is put
    back to the case's writes after, as groups_p3q2.probe does) and return
    the registers at each visit of addr, as dicts."""
    from unicorn import UC_HOOK_CODE
    from unicorn.x86_const import (UC_X86_REG_EAX, UC_X86_REG_ECX, UC_X86_REG_EDX, UC_X86_REG_EBX,
                                   UC_X86_REG_ESP, UC_X86_REG_EBP, UC_X86_REG_ESI, UC_X86_REG_EDI)
    ids = (UC_X86_REG_EAX, UC_X86_REG_ECX, UC_X86_REG_EDX, UC_X86_REG_EBX, UC_X86_REG_ESP,
           UC_X86_REG_EBP, UC_X86_REG_ESI, UC_X86_REG_EDI)
    out = []

    def hook(uc, a, size, _):
        v = {k: uc.reg_read(i) & 0xffffffff for k, i in zip(REGS, ids)}
        v['mem'] = lambda o, n=4, esp=v['esp']: int.from_bytes(uc.mem_read(esp + o, n), 'little', signed=True)
        v['frame'] = {o: v['mem'](o) for o in range(0x10, 0xe8, 4)}
        del v['mem']
        # the passer's pitch length and width (ebp is the passer in 00912020)
        v['L'] = int.from_bytes(uc.mem_read(v['ebp'] + 0x78, 4), 'little', signed=True)
        v['W'] = int.from_bytes(uc.mem_read(v['ebp'] + 0x7c, 4), 'little', signed=True)
        out.append(v)
    h = rec.mc.uc.hook_add(UC_HOOK_CODE, hook, begin=addr, end=addr)
    try:
        Q2.probe(rec, call, lambda mc: None)
    finally:
        rec.mc.uc.hook_del(h)
    return out


def gen_search(force, addr, pred, tries=10, flag=None):
    """gen_focus(force), the forced setup redrawn (up to `tries` times) until a
    probe run of the original reaches addr with pred(regs) true; the last
    setup is kept either way."""
    def g(rec, r):
        calls = F2.gen_plain(rec, r)
        fn, p, args = calls[-1]
        if flag is not None:
            calls[-1] = (fn, p, [args[0], flag])
        if not (rec.mc.u32(p + 0x6c) and rec.mc.u32(p + 0x68)):
            return calls
        F2.fuzz_mates(rec, r, p)
        for _ in range(tries):
            force(rec, r, p)
            if any(pred(v) for v in probe_regs(rec, calls[-1], addr)):
                break
        return calls
    g.__name__ = f'gen_search_{force.__name__}'
    return g


def s32(v):
    return v - (1 << 32) if v & 0x80000000 else v


FORCES = {'cross': f_cross, 'long': f_long, 'line': f_line, 'corner': f_corner, 'cutback': f_cutback,
          'run': f_run, 'forward': f_forward, 'forward2': f_forward2, 'wideahead': f_wideahead,
          'ownbox': f_ownbox, 'farbox': f_farbox, 'curl': f_curl,
          'slow': f_slow}

# Reproducers kept out of GROUPS (their fixtures fail until the port is
# fixed): the port's two tests of 008f4330 ignore +0xc6c bit 0.
PENDING = {'i20': f_i20, 'farboxi20': f_farbox_i20}

GROUPS = {}


def register_groups():
    FORCES.update(PENDING)  # fixed: pass-choice.js now tests both words
    for n, f in FORCES.items():
        for k in range(0, F2.NSNAP, 5):
            GROUPS[f'm4-p3q4-{n}-s{k}'] = (F2.world(k), F2.gen_focus(f), 0.05)
    for n, args in SEARCHES.items():
        for k in range(0, F2.NSNAP, 5):
            GROUPS[f'm4-p3q4-{n}-s{k}'] = (F2.world(k), gen_search(*args), 0.05)


def risk_between(v):
    # the path risk (eax) above the limit (edi = F+0xa0) but at most 10
    return s32(v['edi']) < s32(v['eax']) <= 10


def f_corner_low(rec, r, p):
    f_corner(rec, r, p)
    rec.i32(p + 0x9c4, rec.mc.u32(p + 0x9c4) & ~0x1000)


def f_corner_f12(rec, r, p):
    """f_corner with the passer closed down (+0x9c4 0x1000: F+0x12) and in
    the attacked box's depth on the centre line (F+0x81: limit 5 when
    flagged), the ball further back."""
    f_corner(rec, r, p)
    mc = rec.mc
    rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) | 0x1000)
    # either end (the box test and the end tests read different sides flags)
    y = r.randint(60, 160)
    rec.i32(p + 0x4c, r.choice([y, mc.i32(p + 0x78) - y]))
    # the ball (MATCH +0x6d4) back from the far end: F+0x88 clear
    rec.i32(rec.w.match + 0x6d4, r.randint(301, mc.i32(p + 0x78) - 301))
    W = mc.i32(p + 0x7c)
    crowd(rec, r, p, r.choice([100, W - 100]), r.choice([y, mc.i32(p + 0x78) - y]), r.randint(2, 6))


SEARCHES = {
    'riska': (f_corner_low, 0x914189, risk_between),
    'riskb': (f_corner_low, 0x914646, risk_between),
    'through': (f_through, 0x918669, lambda v: v['frame'][0x14] < 0, 12),
    'lift': (f_lift, 0x9178ed, lambda v: True, 10),
    'negpress': (f_negpress, 0x917eea, lambda v: True, 10),
    'edgefeet': (f_edgefeet, 0x917aa9, lambda v: True, 6),
    'loft2': (f_loft2, 0x918f6f, lambda v: True, 10),
    'loft4': (f_loft2, 0x918fcc, lambda v: not (0 <= s32(v['ecx']) <= v['L'] and s32(v['edx']) <= v['W']), 30),
    'loft5': (f_loft_far, 0x918fcc, lambda v: s32(v['ecx']) > v['L'], 30),
    'loft3': (f_loft2, 0x918f00, lambda v: frame_byte(v, 0x13) != 0, 10),
    'safe2': (f_safe2, 0x919911, lambda v: True, 25),
    'slow2': (f_slow, 0x9192a6, lambda v: s32(v['ecx']) < 0, 20),
    'runbox': (f_runbox, 0x919810, lambda v: s32(v['eax']) < 0x15e, 20),
    'short10': (f_short, 0x91917f, lambda v: s32(v['frame'][0x54]) >= 10, 30),
    'retry': (f_retry, 0x9181d2, lambda v: s32(v['frame'][0x8c]) < s32(v['eax']), 20),
    'riskc': (f_corner_f12, 0x914646, lambda v: s32(v['edi']) == 5 and risk_between(v), 40, 1),
}


def diag(n, names, addrs):
    from unicorn.x86_const import (UC_X86_REG_EAX, UC_X86_REG_EBX, UC_X86_REG_ECX, UC_X86_REG_EDX,
                                   UC_X86_REG_ESI, UC_X86_REG_EDI, UC_X86_REG_ESP)
    regs = [('eax', UC_X86_REG_EAX), ('ebx', UC_X86_REG_EBX), ('ecx', UC_X86_REG_ECX),
            ('edx', UC_X86_REG_EDX), ('esi', UC_X86_REG_ESI), ('edi', UC_X86_REG_EDI)]
    seen = {a: 0 for a in addrs}
    shown = {a: [] for a in addrs}
    want = set(addrs)

    import collections
    hist = {a: collections.Counter() for a in addrs}
    hreg = dict(regs).get(os.environ.get('HIST', ''))

    def hook(uc, addr, size, _):
        if addr in want:
            seen[addr] += 1
            if hreg is not None:
                hist[addr][uc.reg_read(hreg) & 0xffffffff] += 1
            if len(shown[addr]) < 6:
                shown[addr].append(' '.join(f'{k}={uc.reg_read(r) & 0xffffffff:x}' for k, r in regs))
    f = F2.run_groups(names, n, hook)
    for a in addrs:
        print(f'{a:08x} {seen[a]}')
        for s in shown[a]:
            print('   ', s)
        if hist[a]:
            hs = sorted(hist[a].items())
            print('    hist', ' '.join(f'{k:x}:{v}' for k, v in hs[:20] + hs[-20:]))
    print('faults', f)


def main(argv):
    oracle_lib.set_target('4.1.5')
    F2.GROUPS.update(Q3.GROUPS)
    F2.GROUPS.update(GROUPS)       # F2's tools look groups up in its own table (this run only)
    names = [g for g in (argv[2].split(',') if len(argv) > 2 and argv[2] else GROUPS) if g]
    n = int(argv[1]) if len(argv) > 1 else 100
    if argv[:1] == ['cover']:
        F2.cover(n, names)
    elif argv[:1] == ['diag']:
        diag(n, names, [int(a, 16) for a in argv[3].split(',')])
    else:
        print(__doc__)


register_groups()

if __name__ == '__main__':
    main(sys.argv[1:])
