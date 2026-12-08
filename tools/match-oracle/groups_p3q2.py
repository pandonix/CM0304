"""P3-Q2 fixture groups: edge cases for 008dca40 (4.1.0 008d2330), the risk
that opponents cut out a kick (src/core/path-risk.js), on top of the
real-snapshot worlds and the random setup of groups_p3f.risk_gen.

Each case takes risk_gen's state and then puts one family of inputs exactly
on a threshold of the function: the receiver on the 300 / 450 end lines,
the kick's target 150 beyond the kicker's own distance to goal, the kick
length and pace where the reach clamps, an opponent's +0x64 exactly at his
limit, an opponent at a 44 / 45 / 46 degree turn near the far end, the
pressure opponent 149 / 150 / 151 from the kicker's feet, the kicker on the
450 line. For the tests on plotted points the call is first run once in the
original (and memory put back) to read the plot; a pitch length, a goal
centre or an opponent is then moved so a plotted point (or the landing
point) sits on the 300 / 450 line, 300 from goal, or an exact distance from
an opponent's feet.

The geometry helpers below mirror Mv.headingTo and K.length so turns and
distances can be set exactly. Nothing here is read from the exe except the
angle and feet tables, at run time.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p2l as L                                # noqa: E402
import groups_p3f as F                                # noqa: E402

RETURNS = dict(F.RETURNS)
RETURNS[0x008d2330] = 'i32'
GROUPS = {}

ANGLE_TABLE = 0x00dc4588
FEET = 0x00dbf120


def i16(v):
    v &= 0xffff
    return v - 0x10000 if v & 0x8000 else v


def cdiv(a, b):
    q = abs(a) // abs(b)
    return q if (a >= 0) == (b >= 0) else -q


def length(dx, dy):
    """K.length: the rounded integer root of dx^2 + dy^2 (32-bit wrap)."""
    rem = (dy * dy + dx * dx) & 0xffffffff
    root = 0 if rem < 0x400000 else 0x1000
    rem = rem if rem < 0x400000 else rem - 0x400000
    for k in range(10, 0, -1):
        bit = 1 << k
        trial = (bit * 2) | root
        sq = ((bit | root) << k) & 0xffffffff
        if rem >= sq:
            root = trial
            rem -= sq
    r = root if rem < root + 1 else root + 2
    return r >> 1


def tenths(v):
    if v < 0:
        return cdiv(v - 5, 10)
    return cdiv(v + 5, 10) if v != 0 else 0


def heading(mc, p, x, y):
    """Mv.headingTo."""
    px, py = mc.i32(p + 0x48), mc.i32(p + 0x4c)
    if x == px and y == py:
        return mc.u16(p + 0x50)
    a, b = tenths(x - px), tenths(y - py)
    scale = search = False
    if a != 0:
        if b == 0 and y != py and abs(a) < 20:
            scale = True
    elif b == 0:
        search = True
    elif x != px and abs(b) < 20:
        scale = True
    if scale:
        a, b = tenths((x - px) * 5), tenths((y - py) * 5)
    elif search:
        k = 0
        while True:
            k += 5
            a, b = tenths((x - px) * k), tenths((y - py) * k)
            if a or b:
                break
    a = min(max(a + 150, 0), 300)
    b = min(max(b + 200, 0), 400)
    return mc.u16(ANGLE_TABLE + (a * 400 + b) * 2)


def turn_to(hdg, h):
    """pathRisk's turnTo on two shorts."""
    d = abs(hdg - h)
    if i16(d) > 0xb4:
        d = 0x168 - d
    return i16(d)


def feet(mc, p):
    o = FEET + i16(mc.u16(p + 0x50)) * 0x3c
    return mc.i32(o), mc.i32(o + 4)


def own(mc, x):
    return mc.u32(mc.u32(x + 0x68) + 0x5ebc) == mc.u32(x + 0x6c)


def own_edge(mc, x, d, e):
    """A y on the edge of nearOwnEnd(x, y, d) (own: y < d, else y > L - d)."""
    return d + e if own(mc, x) else mc.i32(x + 0x78) - d + e


def far_edge(mc, x, d, e):
    """A y on the edge of nearFarEnd(x, y, d) (own: y > L - d, else y < d)."""
    return mc.i32(x + 0x78) - d + e if own(mc, x) else d + e


def reach_of(k24, ln, long):
    far = 30 - cdiv(k24, 20)
    if not far > 10:
        far = 10
    if long:
        v = cdiv(ln * far * 2, 10)
        return min(v, ln + 200), (11 if ln >= 120 else cdiv(ln, 40) + 8)
    return min(cdiv(ln * far, 10), ln + 100), 7


def probe(rec, call, read):
    """Run the call in the original without recording it, read(mc) after
    it, then put memory back to the case's writes (as groups_p2l.probe_draws)."""
    mc = rec.mc
    fn, ecx, args = call
    out = None
    try:
        mc.call(fn, args, ecx=ecx)
        out = read(mc)
    except oracle_lib.OracleError:
        pass
    for page in rec.dirty:
        mc.write(page << 12, bytes(rec.reference(page)))
    for a, hx in rec.writes:
        mc.write(a, bytes.fromhex(hx))
    mc.brk = rec.w.end
    mc.sizes = dict(rec.w.sizes)
    return out


def plot_of(m):
    def read(mc):
        bl = mc.u32(m + 0x6c)
        b4, b8 = mc.i32(bl + 4), mc.i32(bl + 8)
        pts = []
        for idx in range(b4 + 1, min(b8, b4 + 200) + 1):
            at = bl + 0x58 + (idx - b4) * 0x10
            pts.append((idx, mc.i32(at), mc.i32(at + 4), mc.i32(at + 8)))
        return {'pts': pts, 'land': (mc.i32(bl + 0x3c), mc.i32(bl + 0x40))}
    return read


# -- the modes ---------------------------------------------------------------------

def sides(rec, p):
    mc, w = rec.mc, rec.w
    team = mc.u32(p + 0x6c)
    mates = [q for q in w.players if mc.u32(q + 0x6c) == team and q != p]
    opps = [q for q in w.players if mc.u32(q + 0x6c) != team]
    return team, mates, opps


def at_kicker(rec, p):
    mc, m = rec.mc, rec.w.match
    rec.i32(m + 0x6d0, mc.i32(p + 0x48))
    rec.i32(m + 0x6d4, mc.i32(p + 0x4c))


def m_receiver(rec, r, args):
    """Lines 116 / 177 / 181: the receiver on the 300 / 450 end lines."""
    mc, m = rec.mc, rec.w.match
    k, p = args[0], args[1]
    team, mates, _ = sides(rec, p)
    if not mates:
        return
    q = r.choice(mates)
    rec.i32(k + 0x34, q)
    e = r.choice([-1, 0, 1])
    sub = r.choice(['own300', 'own300', 'far300', 'far450'])
    if sub == 'own300':
        rec.i16(q + 0x882, r.choice([1, 1, 0x21]))
        rec.i32(p + 0x9c4, 0)
        rec.i16(p + 0x882, 0)
        rec.i16(m + 6, r.choice([0xdb, 0xe0, 0xe0]))
        rec.i32(p + 0xba8, r.randint(5, 60))
        rec.i32(q + 0x4c, own_edge(mc, q, 300, e))
    else:
        rec.i32(m + 0x6c8, r.choice([0x4000, 0x4000, 0x4100]))
        if sub == 'far300':
            rec.i16(q + 0x882, r.choice([2, 4, 6]))
            rec.i32(q + 0x4c, far_edge(mc, q, 300, e))
        else:
            rec.i16(q + 0x882, r.choice([0, 1, 0x100]))
            rec.i8(q + 0x884, 0)
            rec.i32(q + 0x4c, far_edge(mc, q, 450, e))
        rec.i32(q + 0x8b0, r.randint(1, 50))
        rec.i8(q + 0x9bb, 1)
        rec.i32(team + 0x578, mc.i32(q + 0x4c) + r.randint(-20, 20))


def m_goal(rec, r, args):
    """Lines 124-126: the target exactly 150 (+-1) further from goal than the kicker."""
    mc = rec.mc
    k, p = args[0], args[1]
    rec.i32(p + 0x9c4, 0)
    rec.i32(p + 0xba8, -1)
    rec.i16(p + 0x882, r.choice([0, 0, 0x100]))
    rec.i8(p + 0x5b, r.choice([0, 1]))
    Lh, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
    gy = 0 if mc.u8(p + 0x5b) else Lh
    s = 1 if gy == 0 else -1
    D = r.randint(10, 400)
    ox = r.choice([0, 0, 90, -90, 120, -120])
    oy = {0: 0, 90: 120, -90: 120, 120: 90, -120: 90}[ox]
    rec.i32(p + 0x48, cx + ox)
    rec.i32(p + 0x4c, gy + s * (D if ox == 0 else oy))
    tg = D if ox == 0 else 150
    e = r.choice([-1, 0, 1, -2, 2])
    want = tg + 150 + e
    kdx = r.choice([0, 0, r.randint(-60, 60)])
    kdy = next((dy for dy in range(max(want - 70, 0), want + 2) if length(kdx, dy) == want), want)
    rec.i32(k + 4, cx + kdx)
    ky = gy + s * kdy
    rec.i32(k + 8, ky)
    rec.i32(p + 0x84, ky + 1 if own(mc, p) else ky - 1)
    at_kicker(rec, p)


def opp_on(rec, r, p, o, x, y, reach, steps, hdg, e):
    mc = rec.mc
    rec.i32(o + 0x48, x)
    rec.i32(o + 0x4c, y)
    rec.i8(o + 0x8a6, 1)
    ho = heading(mc, p, x, y)
    d = turn_to(hdg, ho)
    lim = cdiv((100 - d) * reach, 100)
    rec.i32(o + 0x64, max(lim + e, 60))
    return ho, d, lim


def m_reach(rec, r, args):
    """Lines 103 / 133-137 / 165 / 236: far, reach and steps on their clamps,
    an opponent's +0x64 exactly at his limit (reach scaled by the turn)."""
    mc, m = rec.mc, rec.w.match
    k, p = args[0], args[1]
    _, _, opps = sides(rec, p)
    rec.i32(k + 0x34, 0)
    long = r.random() < 0.55
    far = r.choice([10, 10, 11, 12, 15, 20, 30, r.randint(10, 30)])
    k24 = r.choice([399, 400, 401, 379, 380, 381, 419, 420, 421, (30 - far) * 20 + r.randint(0, 19)])
    if long:
        edge = 2000 / max(2 * (30 - cdiv(k24, 20) if 30 - cdiv(k24, 20) > 10 else 10) - 10, 1)
        ln = r.choice([int(edge) + r.randint(-2, 2), 119, 120, 121, 39, 40, 41, 79, 80, 81, r.randint(40, 500)])
        rec.i32(p + 0x9c4, r.choice([0x80, 0x100, 0x180]))
    else:
        f2 = 30 - cdiv(k24, 20)
        f2 = f2 if f2 > 10 else 10
        edge = 1000 / (f2 - 10) if f2 > 10 else 600
        ln = r.choice([int(edge) + r.randint(-2, 2), r.randint(60, 500)])
        rec.i32(p + 0x9c4, 0)
        rec.i32(p + 0xba8, -1)
        rec.i16(p + 0x882, 0)
    ln = max(ln, 20)
    rec.i32(k + 0x24, k24)
    rec.i32(k + 0x10, ln)
    reach, steps = reach_of(k24, ln, long)
    Lh, W = mc.i32(p + 0x78), mc.i32(p + 0x7c)
    px, py = r.randint(100, max(W - 100, 101)), r.randint(150, max(Lh - 150, 151))
    rec.i32(p + 0x48, px)
    rec.i32(p + 0x4c, py)
    at_kicker(rec, p)
    s = r.choice([1, -1])
    tx, ty = px + r.choice([0, 0, r.randint(-60, 60)]), py + s * min(ln, 300)
    rec.i32(k + 4, tx)
    rec.i32(k + 8, ty)
    if not long:
        rec.i32(p + 0x84, ty)                # not short of +0x84: stays short
    hdg = i16(heading(mc, p, tx, ty))
    for o in r.sample(opps, min(len(opps), r.choice([1, 2, 3]))):
        t = r.uniform(0.2, 1.0)
        x = int(px + (tx - px) * t) + r.choice([0, 0, r.randint(-40, 40)])
        y = int(py + (ty - py) * t) + r.choice([0, 0, r.randint(-40, 40)])
        ho, _, _ = opp_on(rec, r, p, o, x, y, reach, steps, hdg, r.choice([-1, 0, 0, 1]))
        if not long:
            rec.i16(p + 0x50, ho)            # the facing test of draw 0 passes
    if r.random() < 0.5:
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x200)


def m_far45(rec, r, args):
    """Lines 239 / 242: an opponent near his far end, the turn 44 / 45 / 46,
    +0x64 at the reach."""
    mc, m = rec.mc, rec.w.match
    k, p = args[0], args[1]
    _, _, opps = sides(rec, p)
    o = r.choice(opps)
    rec.i32(k + 0x34, 0)
    rec.i32(p + 0x9c4, 0x80)
    rec.i16(m + 6, r.choice([0xda, 0xdb, 0xe0, 0xe0]))
    rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x200)
    k24 = r.randint(0, 600)
    ln = r.randint(130, 450)
    rec.i32(k + 0x24, k24)
    rec.i32(k + 0x10, ln)
    reach, steps = reach_of(k24, ln, True)
    oy = far_edge(mc, o, 300, r.choice([-1, 0, 1, -5, 5]))
    s = 1 if own(mc, o) else -1             # towards o's far end
    b = r.randint(60, 220)
    W = mc.i32(p + 0x7c)
    px = r.randint(250, max(W - 250, 251))
    py = oy - s * b
    rec.i32(p + 0x48, px)
    rec.i32(p + 0x4c, py)
    at_kicker(rec, p)
    rec.i32(k + 4, px)
    rec.i32(k + 8, oy + s * r.randint(0, 40))
    hdg = i16(heading(mc, p, px, mc.i32(k + 8)))
    want = r.choice([44, 45, 45, 46])
    side = r.choice([1, -1])
    best = None
    for j in range(-40, 41):
        x = px + side * (b + j)
        d = turn_to(hdg, i16(heading(mc, p, x, oy)))
        if d == want:
            best = x
            break
    x = best if best is not None else px + side * b
    opp_on(rec, r, p, o, x, oy, reach, steps, hdg, 0)
    rec.i32(o + 0x64, max(reach + r.choice([-1, 0, 0, 1]), 60))


def m_close(rec, r, args):
    """Lines 214 / 217: the pressure opponent 149 / 150 / 151 from the kicker's
    feet, the kicker on the 450 line of the far end."""
    mc, m = rec.mc, rec.w.match
    k, p = args[0], args[1]
    team, _, opps = sides(rec, p)
    rec.i16(p + 0x882, r.choice([1, 2, 4, 7, 0x101]))
    rec.i8(p + 0x9bb, 1)
    py = far_edge(mc, p, 450, r.choice([-1, 0, 1])) if r.random() < 0.6 else mc.i32(p + 0x4c)
    rec.i32(p + 0x4c, py)
    if r.random() < 0.8:
        rec.i32(p + 0x84, py + 50 if own(mc, p) else py - 50)
    else:
        rec.i32(team + 0x530, p)
    o1 = r.choice(opps)
    rec.i32(p + 0x8b4, o1)
    fx, fy = feet(mc, p)
    dx, dy = r.choice([(150, 0), (0, 150), (-150, 0), (0, -150), (149, 0), (0, -149), (151, 0), (0, 151),
                       (90, 120), (-120, 90), (120, -90), (90, -119), (0, 148), (152, 0)])
    rec.i32(o1 + 0x48, mc.i32(p + 0x48) + fx + dx)
    rec.i32(o1 + 0x4c, py + fy + dy)
    at_kicker(rec, p)


def m_points(rec, r, args, call):
    """Lines 92 / 296-299 / 325 / 378-387 and the hit arithmetic: a plotted
    point (or the landing point) put on a line or at an exact distance."""
    mc, m = rec.mc, rec.w.match
    k, p = args[0], args[1]
    team, _, opps = sides(rec, p)
    sub = r.choice(['p300', 'p450', 'o300', 'o300', 'ady', 'goal', 'dist', 'dist', 'dist', 'obox'])
    if sub == 'goal':
        args[2] = r.choice([0x82, 0x02, 0x01, 0x83, 0x81, 0x03])
        rec.i8(p + 0x5b, r.choice([0, 0, 1]))
    elif sub == 'p300':
        args[2] = (args[2] | 4) & ~8 if r.random() < 0.6 else args[2]
    elif sub == 'p450':
        args[2] = (args[2] | 8) & ~4 if r.random() < 0.6 else args[2]
    elif sub == 'o300' and r.random() < 0.6:
        args[2] |= r.choice([4, 8, 0xc])
    if r.random() < 0.5:
        args[2] &= ~0x10
    pl = probe(rec, call, plot_of(m))
    if not pl or not pl['pts']:
        return
    pts = pl['pts']
    idx, x, y, z = r.choice(pts[:6] if r.random() < 0.6 else pts)
    e = r.choice([-1, 0, 1])
    if sub == 'goal':
        lx, ly = pl['land']
        want = 300 + r.choice([-1, 0, 1, 2])
        gy = 0 if mc.u8(p + 0x5b) else mc.i32(p + 0x78)
        dy = abs(gy - ly)
        dx = next((d for d in range(0, 400) if length(d, dy) == want), None)
        if dx is None or r.random() < 0.3:
            rec.i8(p + 0x5b, 0)
            rec.i32(p + 0x80, lx + r.choice([0, 0, 1, -1]))
            rec.i32(p + 0x78, ly + want)
        else:
            rec.i32(p + 0x80, lx + r.choice([1, -1]) * dx)
        return
    if sub == 'p300' and not own(mc, p):
        rec.i32(p + 0x78, y + 300 + e)          # nearOwnEnd(p, y, 300): y > L - 300
    elif sub == 'p450' and own(mc, p):
        rec.i32(p + 0x78, y + 450 + e)          # nearFarEnd(p, y, 450): y > L - 450
    elif sub == 'obox':
        cand = [o for o in opps if own(mc, o)]
        if cand:
            o = r.choice(cand)
            rec.i8(o + 0x8a6, 1)
            if r.random() < 0.5:
                rec.i32(o + 0x78, y + 180 + e)          # farBox depth: y > L - 180
                rec.i32(o + 0x80, x + r.choice([-150, 0, 150]))
            else:
                rec.i32(o + 0x78, y + r.randint(181, 300))
                rec.i32(o + 0x80, x + r.choice([1, -1]) * (220 + e))
    elif sub in ('o300', 'p300', 'p450'):
        cand = [o for o in opps if own(mc, o)]
        if cand:
            o = r.choice(cand)
            rec.i32(o + 0x78, y + 300 + e)      # nearFarEnd(o, y, 300): y > L - 300
            rec.i32(o + 0x64, r.choice([99, 100, 100, 150, mc.i32(o + 0x64)]))
            rec.i8(o + 0x8a6, 1)
    elif sub == 'ady':
        kp = mc.u32(team + 0x52c)
        if kp and kp != p and kp not in opps:
            dy = r.choice([99, 100, 101, 199, 200, 201, -99, -100, -101, -199, -200, -201])
            rec.i32(kp + 0x4c, y - dy)
    else:
        # an opponent an exact distance from a point's feet, no heading test
        o = r.choice(opps) if r.random() < 0.6 else last_listed(rec, p)
        if r.random() < 0.4 and len(pts) > 1:
            idx, x, y, z = pts[1]
            rec.i32(o + 0x344, r.choice([0, 0, 1]))
        rec.i8(o + 0x8a6, 1)
        rec.i32(o + 0x64, r.randint(0, 50))
        rec.i8(o + 0x9cc, 1)
        fx, fy = feet(mc, o)
        D = r.randint(9, 46) if r.random() < 0.6 else r.randint(19, 27)
        dx, dy = r.choice([(D, 0), (-D, 0), (0, D), (0, -D)])
        rec.i32(o + 0x48, x - fx - dx)
        rec.i32(o + 0x4c, y - fy - dy)
        if r.random() < 0.5:
            for q in opps:
                if q != o:
                    rec.i8(q + 0x8a6, 0)


def last_listed(rec, p):
    mc = rec.mc
    t = mc.u32(p + 0x70)
    n = mc.i32(t + 0x568)
    return mc.u32(t + 0x534 + 4 * (n - 1)) if n > 0 else mc.u32(t + 0x534)


def misc(rec, r, args):
    """Bit 0 of MATCH +0x6c8 and of the holder's +0x9c4 (next to the tested
    0x4000 / 0x8000 / 0x400), bytes +0x2d / +0x2e of the kick set before the
    call, the last listed opponent on the kick's line."""
    mc, m = rec.mc, rec.w.match
    k, p = args[0], args[1]
    if r.random() < 0.2:
        rec.i32(m + 0x6c8, (mc.u32(m + 0x6c8) & ~0xc000) | 1)
    if r.random() < 0.15:
        rec.i32(m + 0x5ec4, 6)
        rec.i32(m + 0x42424, 0)
        h = r.choice(rec.w.players)
        rec.i32(m + 0x423f8, h)
        rec.i32(h + 0x9c4, r.choice([1, 0x401, 0x400, 0]))
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) & ~0xc000)
    if r.random() < 0.3:
        rec.i8(k + 0x2d, r.choice([1, 0x55]))
        rec.i8(k + 0x2e, r.choice([0, 1, 0x55]))
    if r.random() < 0.15:
        o = last_listed(rec, p)
        sx, sy = mc.i32(m + 0x6d0), mc.i32(m + 0x6d4)
        tx, ty = mc.i32(k + 4), mc.i32(k + 8)
        t = r.random()
        rec.i32(o + 0x48, int(sx + (tx - sx) * t))
        rec.i32(o + 0x4c, int(sy + (ty - sy) * t))
        rec.i8(o + 0x8a6, 1)


MODES = [(m_receiver, 2), (m_goal, 2), (m_reach, 3), (m_far45, 2), (m_close, 2), (m_points, 5)]


def gen(rec, r):
    calls = F.risk_gen(rec, r)
    call = calls[0]
    fn, m, args = call
    mode = r.choices([f for f, _ in MODES], [w for _, w in MODES])[0]
    if mode is m_points:
        mode(rec, r, args, call)
    else:
        mode(rec, r, args)
    misc(rec, r, args)
    args[2] &= 0xff
    return [(fn, m, args)]


for _k in F.RISK_SNAPS:
    GROUPS[f'm4-p3q2-008dca40-s{_k}'] = (L.snap(F.RISK, _k), gen, 0.5)


# -- 008ca8c0 (4.1.0 008c0990): judgeOffside, the player's view -------------------

JUDGE = F.GROUPS['m4-p3f-008ca8c0']


def judge_gen(rec, r):
    """groups_p3f's case, then `this` made a player who judges q (no
    official, no holder, the ball not late, q past his +0x84) with one of
    the exact edges: his heading 64 / 65 / 66 degrees off the other team's
    +0x52c (facing width 130) or 36..39 off q (width 75), or the first
    draw (randBa8, the divisor) 3 / 4 / 5, or `this` the +0x52c itself."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    calls = JUDGE[1](rec, r)
    fn, p, args = calls[0]
    q = args[0]
    if r.random() < 0.15:
        return calls
    for off in (0x70, 0x74, 0x78):
        rec.i32(m + off, w.referee)
    rec.i32(m + 0x423f8, 0)
    ball = mc.u32(m + 0x68)
    rec.i32(ball + 8, mc.i32(ball + 0x3f20) - r.choice([0, 1]))
    qy = mc.i32(q + 0x4c)
    rec.i32(q + 0x84, qy)
    sub = r.choice(['keeper', 'q', 'q', 'by', 'self'])
    if sub == 'by':
        rec.i8(p + 0x10, 4)
        rec.i8(p + 0x8a1, 1)
        n = r.choice([5, 6, 12])
        rec.i32(p + 0xba8, n - 2)
        if mc.i32(p + 0x4c) == mc.i32(m + 0x6d4):
            rec.i32(p + 0x4c, mc.i32(p + 0x4c) + r.randint(5, 60))
        F.force_draws(rec, r, [(r.choice([3, 4, 4, 5]), n)])
        return calls
    fwd = mc.u32(m + 0x5ebc)
    qt = mc.u32(q + 0x6c)
    t0, t1 = w.teams
    keeper = (t1 if fwd == t0 else t0) if qt == fwd else fwd
    if sub == 'self':
        rec.i32(keeper + 0x52c, p)             # `this` is the other team's +0x52c
        return calls
    if sub == 'keeper':
        k = mc.u32(keeper + 0x52c)
        if k == p or not k:
            return calls
        x, y, d = mc.i32(k + 0x48), mc.i32(k + 0x4c), r.choice([64, 65, 65, 66])
    else:
        if q == p:
            return calls
        x, y, d = mc.i32(q + 0x48), mc.i32(q + 0x4c), r.choice([36, 37, 37, 38, 38, 39])
    if x == mc.i32(p + 0x48) and y == mc.i32(p + 0x4c):
        return calls
    h = heading(mc, p, x, y)
    rec.i16(p + 0x50, (h + r.choice([1, -1]) * d) % 360)
    return calls


GROUPS['m4-p3q2-008ca8c0'] = (JUDGE[0], judge_gen, 1.0)


def gen_extra(rec, r):
    """The receiver edges with version 0xda / 0xdb (line 114's version test)
    and the goal-mouth bonus (points mode) only."""
    calls = F.risk_gen(rec, r)
    call = calls[0]
    fn, m, args = call
    if r.random() < 0.5:
        m_receiver(rec, r, args)
        rec.i16(m + 6, r.choice([0xda, 0xdb]))
    else:
        m_points(rec, r, args, call)
    args[2] &= 0xff
    return [(fn, m, args)]


for _k in (0, 17):
    GROUPS[f'm4-p3q2-008dca40-x{_k}'] = (L.snap(F.RISK, _k), gen_extra, 0.4)
