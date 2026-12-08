"""P3-Q3 fixture groups: more cases for 00912020 (choose_pass, 4.1.0
00906ed0, src/core/pass-choice.js), aimed at the branch directions the
P3-F2 groups (groups_p3f2.py) leave unreached. Same snapshot worlds and the
same base fuzz; each group then forces the fields one region of the
function branches on, on their thresholds:

  flags   the passer's and the receivers' instruction / role words
          (+0xc68, +0xc6c, +0xc78, +0xc80, +0xc84) as combinations of the
          bits the function tests (prologue, forward-ball scoring, the
          +0x7b c68 tests)
  end     MATCH+0x6e4 within 60 of the passer's end line, the passer left /
          right of / on the centre line (+0x80), both +0x5b
  far     a far passing target: receivers 600..1400 away (the prologue
          distance clamps 200 / 350)
  edge    receivers on the touch and goal lines, facing out, running
          (the lead-point clamps to 10 .. W-10 / L-10)
  restart the restart kinds 2 / 3 / 4 under way (the set-piece prologue)
  negattr attribute words below 0 (draws below a negative bound)
  loft    the 4.1.0 version gates (MATCH+6 below 0xd3) with the manager's
          +0x880 byte clear, a forward passer facing up / down the pitch
  safe    a close-marked passer near his own end with few options (the
          safe-ball loop: lead and speed clamps)

    groups_p3q3.py cover [n] [group,...]     branch-direction coverage (union)
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
from oracle_lib import rand_i32                       # noqa: E402
import groups_p3f2 as F2                              # noqa: E402

PASS415, PASS410 = F2.PASS415, F2.PASS410
RETURNS = F2.RETURNS

C68_BITS = [1, 2, 4, 8, 0x10, 0x20, 0x40, 0x80, 0x200, 0x8000, 0x800000, 0x2000000,
            0x20000000, 0x40000000, 0x80000000, 0x10000000, 0x8000000]
C78_BITS = [1, 2, 4, 8, 0x10, 0x20, 0x40, 0x80, 0x100, 0x200, 0x400]
C80_BITS = [1, 2, 4, 8, 0x10, 0x20, 0x40, 0x80, 0x100, 0x200, 0x400, 0x8000,
            0x2000000, 0x8000000, 0x10000000, 0x20000000, 0x40000000, 0x80000000]


def bits(r, pool, k):
    v = 0
    for _ in range(k):
        v |= r.choice(pool)
    return v


def mates(rec, p):
    mc = rec.mc
    team = mc.u32(p + 0x6c)
    return [q for q in F2.players(rec.w) if q != p and mc.u32(q + 0x6c) == team]


def f_flags(rec, r, p):
    mc = rec.mc
    for o, pool in ((0xc68, C68_BITS), (0xc6c, C68_BITS), (0xc78, C78_BITS), (0xc80, C80_BITS),
                    (0xc84, C80_BITS)):
        if r.random() < 0.8:
            rec.i32(p + o, r.choice([0, bits(r, pool, r.randint(1, 3)), bits(r, pool, r.randint(1, 3)),
                                     mc.u32(p + o) ^ r.choice(pool)]))
    for q in mates(rec, p):
        if r.random() < 0.4:
            rec.i32(q + 0xc68, bits(r, C68_BITS, r.randint(0, 3)))
        if r.random() < 0.3:
            rec.i32(q + 0xc78, bits(r, C78_BITS, r.randint(0, 3)))
        if r.random() < 0.3:
            rec.i32(q + 0xbb0, r.choice([0, 1, 5, 10, 15, 20, 100, 400, 1000, r.randint(0, 2000)]))
    # the passer on a wing now and then (wideAttacking), with the pressure field busy
    if r.random() < 0.4:
        W = mc.i32(p + 0x7c)
        rec.i32(p + 0x48, r.choice([r.randint(0, 100), W - r.randint(0, 100)]))
    if r.random() < 0.3:
        rec.i8(p + 0x9bb, 1)
        rec.i32(p + 0x8b0, r.choice([0, 29, 30, 31, 40, 100]))


def f_end(rec, r, p):
    mc, m = rec.mc, rec.w.match
    Lh, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
    fwd = r.choice([0, 1])
    rec.i8(p + 0x5b, fwd)
    end = Lh if fwd else 0           # endYFlipped: the end the passer attacks
    if r.random() < 0.5:
        end = Lh - end
    rec.i32(m + 0x6e4, end + r.choice([-59, -30, 0, 30, 59, 60, -60, r.randint(-80, 80)]))
    rec.i32(p + 0x48, r.choice([cx, cx, cx - r.randint(1, 200), cx + r.randint(1, 200)]))
    if r.random() < 0.5:
        rec.i32(p + 0x4c, max(0, min(Lh, end + r.randint(-150, 150))))
    rec.i32(p + 0xc50, r.randint(0, 20))
    rec.i32(p + 0xc4c, r.randint(0, 20))


def f_far(rec, r, p):
    mc = rec.mc
    Lh, W = mc.i32(p + 0x78), mc.i32(p + 0x7c)
    rec.i16(rec.w.match + 6, r.choice([0xc9, 0xd0, 0xd3, 0xd9, 0xda]))
    rec.i32(p + 0xc08, r.choice([10, 15, 20, 25, 30]))
    rec.i32(p + 0x4c, r.choice([r.randint(0, 100), Lh - r.randint(0, 100)]))
    for q in mates(rec, p):
        if r.random() < 0.6:
            rec.i32(q + 0x4c, Lh - mc.i32(p + 0x4c) + r.randint(-100, 100))
            rec.i32(q + 0x48, r.randint(0, W))


def f_edge(rec, r, p):
    mc = rec.mc
    Lh, W = mc.i32(p + 0x78), mc.i32(p + 0x7c)
    for q in mates(rec, p):
        if r.random() < 0.7:
            side = r.randint(0, 3)
            d = r.choice([0, 1, 5, 9, 10, 11, 20, 40])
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
            rec.i16(q + 0x50, (head + r.choice([0, 0, 45, -45, 180, r.randint(0, 359)])) % 360)
            rec.i16(q + 0x58, rec.mc.u16(q + 0x50))
            rec.i32(q + 0x54, r.choice([50, 100, 150, 200]))
            rec.i32(q + 0x64, r.choice([100, 200, 300]))


def f_loft(rec, r, p):
    mc, m = rec.mc, rec.w.match
    rec.i16(m + 6, r.choice([0xc0, 0xc9, 0xca, 0xd0, 0xd1, 0xd2]))
    t4 = mc.u32(mc.u32(p + 0x6c) + 0x444)
    rec.i8(t4 + 0x880, r.choice([0, 0, 1]))
    rec.i8(p + 0x5b, r.choice([0, 1]))
    rec.i16(p + 0x50, r.choice([0, 44, 45, 46, 90, 134, 135, 136, 180, 225, 314, 315, 316, 359,
                                r.randint(0, 359)]))
    opp = mc.u32(p + 0x70)
    rec.i32(opp + 0x578, r.randint(0, mc.i32(p + 0x78)))


def f_safe(rec, r, p):
    mc = rec.mc
    Lh = mc.i32(p + 0x78)
    fwd = mc.u8(p + 0x5b)
    y = r.randint(0, 400)
    rec.i32(p + 0x4c, Lh - y if fwd else y)
    rec.i32(p + 0x9bc, r.choice([0, -1, -100, -400, -600]))
    rec.i8(p + 0x9bb, 1)
    rec.i32(p + 0x8b0, r.choice([0, 30, 31, 60]))
    rec.i32(p + 0x8b4, r.choice([0, 30, 31, 60]))
    for q in mates(rec, p):
        if r.random() < 0.5:
            d = r.choice([30, 60, 99, 100, 101, 150, 199, 200, 201, 300])
            rec.i32(q + 0x48, max(0, min(mc.i32(p + 0x7c), mc.i32(p + 0x48) + r.randint(-d, d))))
            rec.i32(q + 0x4c, max(0, min(Lh, mc.i32(p + 0x4c) + r.randint(-d, d))))


def f_restart(rec, r, p):
    # the restart kinds 2 / 3 / 4 under way (queryDA0: MATCH+0x6c8 bit 0x4000,
    # +0x42424, or the holder's +0x9c4 bit 0x100): the prologue's set-piece paths
    mc, m = rec.mc, rec.w.match
    rec.i32(m + 0x5ec4, r.choice([2, 3, 4, 4]))
    how = r.randint(0, 2)
    if how == 0:
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x4000)
    elif how == 1:
        rec.i32(m + 0x42424, 1)
    else:
        rec.i32(m + 0x423f8, p)
        rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) | 0x100)
    sub = r.choice([f_flags, f_end, f_far, f_edge, None])
    if sub:
        sub(rec, r, p)
    if r.random() < 0.5:
        f_flags(rec, r, p)
    if r.random() < 0.3:
        rec.i16(m + 6, r.choice([0xc9, 0xd0, 0xd3, 0xd9, 0xda, 0xdb, 0xdf, 0xe0, 0xe1]))


def f_negattr(rec, r, p):
    # attribute words out of their 0..20 range (negative draws, or a product
    # past a short): the clamps of ba8Product (<= 100, 00912202) and of the
    # 0xc28 roll (< 50, 009129b6)
    for o in (0xba8, 0xc28, 0xbc0, 0xbd0, 0xbbc, 0xbf4):
        if r.random() < 0.5:
            rec.i32(p + o, r.choice([-1, -2, -3, -5, -6, -7, -20, -100, 180, 1000, 30000]))
    if r.random() < 0.5:
        f_restart(rec, r, p)


FORCES = {'negattr': f_negattr, 'restart': f_restart, 'flags': f_flags, 'end': f_end, 'far': f_far, 'edge': f_edge, 'loft': f_loft, 'safe': f_safe}

GROUPS = {}
for _n, _f in FORCES.items():
    for _k in range(0, F2.NSNAP, 5):
        GROUPS[f'm4-p3q3-{_n}-s{_k}'] = (F2.world(_k), F2.gen_focus(_f), 0.05)


def main(argv):
    oracle_lib.set_target('4.1.5')
    names = [g for g in (argv[2].split(',') if len(argv) > 2 else GROUPS) if g]
    n = int(argv[1]) if len(argv) > 1 else 100
    if argv[:1] == ['cover']:
        F2.GROUPS.update(GROUPS)   # F2's cover looks groups up in its own table (this run only)
        F2.cover(n, names)
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
