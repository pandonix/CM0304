"""P3-K1 fixture groups: 00933990 MATCH_PLAYER::kick_plan (src/core/kick-plan.js)
from ported to verified: the branch directions, version gates and mutants the
p3b / p3b2 groups leave open.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import groups_p3b2 as B2                              # noqa: E402

RETURNS = B2.RETURNS
GROUPS = {}

import groups_p3b as PB                               # noqa: E402
from oracle_lib import rand_i32                       # noqa: E402,F401


class Fr:
    """The resume dump of a probe case: frame bytes (offsets as the
    original's esp offsets) and the entry registers."""
    REG = {'ebx': 0, 'ebp': 1, 'edi': 2, 'eax': 3, 'ecx': 4, 'edx': 5}

    def __init__(self, rec):
        self.rec, self.d = rec, rec.w.dump

    def i32(self, o, v):
        self.rec.i32(self.d + o, v)

    def i8(self, o, v):
        self.rec.i8(self.d + o, v)

    def get(self, o):
        return self.rec.mc.i32(self.d + o)

    def reg(self, name, v):
        self.rec.i32(self.d + 0xe4 + 4 * self.REG[name], v)


def resume(label, setup, regs=(None, None, None, None, None)):
    """B2's resume probe at label, then setup(rec, r, p, fr) narrows it. A
    label B2 does not resume at gets its entry registers (frame offsets or
    None, as B2.RESUME_AT) added to that table (B2's own groups are made
    at its import and do not change)."""
    B2.RESUME_AT.setdefault(label, regs)
    base = B2.gen_resume(label)

    def gen(rec, r):
        out = base(rec, r)
        setup(rec, r, out[-1][1], Fr(rec))
        return out
    return gen


def team_of(rec, p, own=True):
    mc = rec.mc
    t = mc.u32(p + (0x6c if own else 0x70))
    q = [mc.u32(t + 0x534 + 4 * k) for k in range(mc.i32(t + 0x568))]
    return [x for x in q if x and x != p]


def side_of(rec, p):
    mc, m = rec.mc, rec.w.match
    sb = mc.u8(p + 0x74)
    sb = sb - 256 if sb & 0x80 else sb
    return m + 4 * (0x108fb - sb)


VERS = [0xc8, 0xc9, 0xca, 0xd0, 0xd1, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xdb, 0xdc,
        0xdd, 0xde, 0xdf, 0xe0]


def set_ver(rec, r, vs=None):
    rec.i16(rec.w.match + 6, r.choice(vs or VERS))


# -- 009388bf: run into space or dribble on --------------------------------------

def s_9388bf(rec, r, p, fr):
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    set_ver(rec, r, [0xd0, 0xd1, 0xd0, 0xd1, 0xd2] if r.random() < 0.5 else None)
    fr.i8(0x8f, 1 if r.random() < 0.15 else 0)
    if r.random() < 0.5:
        rec.i32(side_of(rec, p), 0)
    fr.i8(0x49, 0)
    rec.i32(p + 0x9bc, r.randint(0, 600))
    rec.i8(p + 0x8de, 0xff if r.random() < 0.8 else r.randint(0, 0xfe))
    mates = team_of(rec, p)
    for o in (0xab0, 0x8b4):
        q = pick(mates + [0])
        rec.i32(p + o, q)
        if q:
            rec.i32(q + 0x64, pick([0, 10, 0x4f, 0x50, 0x51, r.randint(0, 200)]))
            rec.i8(q + 0x9ba, pick([0, 0, 1]))
    if r.random() < 0.3:
        rec.i32(p + 0x8b4, mc.u32(p + 0xab0))
    if r.random() < 0.6:
        # the target just ahead of him: far more from the end point than from him
        fr.i32(0x50, mc.i32(p + 0x48) + r.randint(-100, 100))
        fr.i32(0x4c, mc.i32(p + 0x4c) + r.randint(-100, 100))
        fr.reg('ebp', fr.get(0x50))
    ebp = fr.get(0x50)
    fr.i32(0xb8, ebp + pick([-11, -10, -9, 0, 9, 10, 11, r.randint(-30, 30)]))
    fr.i32(0xbc, fr.get(0x4c) + pick([-11, -10, -9, 0, 9, 10, 11, r.randint(-30, 30)]))
    rec.i8(mc.u32(p + 0x6c) + 0x570, pick([0, 0, 1]))
    rec.i8(p + 0x9c1, pick([0, 0, 1]))
    rec.i32(p + 0x54, pick([0, r.randint(0, 200), r.randint(0, 2000)]))
    if r.random() < 0.7:
        # towards the tail: no run-up, a big +0x348 roll, room ahead
        fr.i32(0x1c, 0)
        rec.i32(p + 0x348, r.randint(10, 40))
        fr.i32(0x40, pick([0, 0x14, 0x15, r.randint(0, 40)]))
        fr.i32(0x30, r.randint(0xc9, 900))
        fr.i32(0x54, 0)
        fr.i32(0x18, r.randint(0, 359))


GROUPS['m4-p3k1-r9388bf'] = (PB.plan_world(5), resume(0x9388bf, s_9388bf), 1.0)


# -- 00938df1: dribble on (the pace choice) --------------------------------------

def s_938df1(rec, r, p, fr):
    mc = rec.mc
    pick = r.choice
    set_ver(rec, r)
    team = mc.u32(p + 0x6c)
    mgr = mc.u32(team + 0x444)
    rec.i8(mgr + 0x890, pick([0, 1]))
    rec.i8(mgr + 0x880, pick([0, 1]))
    rec.i8(team + 0x570, pick([0, 0, 0, 1]))
    rec.i8(p + 0x9c1, pick([0, 0, 0, 1]))
    rec.i8(p + 0x882, mc.u8(p + 0x882) & ~1 if r.random() < 0.7 else mc.u8(p + 0x882) | 1)
    Lh = mc.i32(p + 0x78)
    y = pick([r.randint(0, 460), Lh - r.randint(0, 460), r.randint(0, Lh)])
    rec.i32(p + 0x4c, y)
    rec.i32(p + 0x84, pick([y + r.randint(-300, 300), r.randint(0, Lh)]))
    rec.i8(p + 0x5b, pick([0, 1]))
    fr.i32(0x1c, pick([0, 0, r.randint(0, 20)]))
    rec.i32(p + 0x9bc, pick([-0xc9, -0xc8, -0xc7, r.randint(-600, 600)]))
    fr.i32(0x40, pick([0xa, 0xb, r.randint(0, 40)]))


GROUPS['m4-p3k1-r938df1'] = (PB.plan_world(7), resume(0x938df1, s_938df1), 0.5)


# -- 00939057: a pass into his own path ------------------------------------------

def s_939057(rec, r, p, fr):
    mc = rec.mc
    pick = r.choice
    s_938df1(rec, r, p, fr)
    set_ver(rec, r, [0xd0, 0xd1, 0xd2] if r.random() < 0.5 else None)
    fr.reg('ebx', pick([0, 0, 0, 1]))
    rec.i8(p + 0x882, mc.u8(p + 0x882) | 1 if r.random() < 0.6 else mc.u8(p + 0x882) & ~1)
    fr.i8(0x21, pick([0, 1]))
    if r.random() < 0.4:
        rec.i32(p + 0x54, r.randint(100, 2000))
        rec.i32(p + 0x9bc, -r.randint(100, 900))
    fr.i32(0x54, pick([0, 0, 1]))
    fr.i32(0xcc, pick([0, 1, r.randint(0, 20)]))
    rec.i8(p + 0x8de, 0xff if r.random() < 0.8 else 3)
    mates = team_of(rec, p)
    q = pick(mates + [0])
    rec.i32(p + 0xab0, q)
    if q:
        rec.i32(q + 0x64, pick([0, 10, 0x4f, 0x50, r.randint(0, 200)]))
        rec.i8(q + 0x9ba, pick([0, 0, 1]))
    if r.random() < 0.3:
        rec.i32(p + 0x8b0, 0)


GROUPS['m4-p3k1-r939057'] = (PB.plan_world(9), resume(0x939057, s_939057), 0.5)


# -- 0093930c: play the pass on? -------------------------------------------------

def s_93930c(rec, r, p, fr):
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    set_ver(rec, r)
    fr.i8(0x4b, 0)
    f38 = pick([1, r.randint(1, 0x1f3), 0x1f3, 0x1f4, r.randint(1, 900)])
    fr.i32(0x38, f38)
    fr.reg('ecx', f38)
    fr.i32(0x2c, pick([0, -1, f38]))
    fr.reg('edx', fr.get(0x2c))
    fr.i32(0x78, pick([0, 0, 1]))
    v = mc.u32(m + 0x6c8) | 0x200
    v = v | 0x8000 if r.random() < 0.4 else v & ~0x8000
    rec.i32(m + 0x6c8, v)
    rec.i32(m + 0x15c, pick([0, 1, 0x7c, 0x73, 0x74, r.randint(0, 0x80)]))
    rec.i8(m + 0x1fc, pick([0, 1]))
    rec.i8(p + 0x882, mc.u8(p + 0x882) | 1 if r.random() < 0.7 else mc.u8(p + 0x882) & ~1)
    fr.i32(0x54, pick([0, 1, 1]))


GROUPS['m4-p3k1-r93930c'] = (PB.plan_world(11), resume(0x93930c, s_93930c), 0.3)


# -- 00939d32: a heading past the wrap (an out-of-range +0x50) ------------------------

def s_939d32(rec, r, p, fr):
    fr.i8(0x5e, 1)
    rec.i16(p + 0x50, r.choice([r.randint(0xff00, 0xffff), r.randint(0, 359), 0xff4b, 0xff4c, 0xff1e]))


GROUPS['m4-p3k1-r939d32'] = (PB.plan_world(13), resume(0x939d32, s_939d32), 0.1)


# -- 00939f1b / 0093a05c: keep the ball, or run with it ------------------------------

def s_939f1b(rec, r, p, fr):
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    set_ver(rec, r, [0xdb, 0xdc, 0xdd] if r.random() < 0.5 else None)
    rec.i8(p + 0x8af, 0)
    rec.i8(p + 0x882, mc.u8(p + 0x882) & ~1 if r.random() < 0.6 else mc.u8(p + 0x882) | 1)
    Lh = mc.i32(p + 0x78)
    rec.i32(p + 0x4c, pick([r.randint(301, Lh - 301), r.randint(0, Lh)]))
    fr.i8(0x21, pick([0, 1, 1]))
    team = mc.u32(p + 0x6c)
    rec.i8(team + 0x570, pick([0, 1]))
    if r.random() < 0.5:
        rec.i32(team + 0x530, p)
    rec.i32(p + 0x9c4, 1 if r.random() < 0.8 else mc.u32(p + 0x9c4))
    f98 = r.randint(0, 9)
    fr.i32(0x98, f98)
    rec.i32(m + 0x6d8, f98 + pick([-1, 0, 1, 2]))


def s_93a05c(rec, r, p, fr):
    mc = rec.mc
    pick = r.choice
    fr.i8(0x3e, pick([0, 1, 1]))
    rec.i32(p + 0x8f4, 0xcb if r.random() < 0.8 else pick([0xca, 0xcc]))
    rec.i8(p + 0x882, mc.u8(p + 0x882) & ~1 if r.random() < 0.6 else mc.u8(p + 0x882) | 1)
    fr.i32(0x1c, pick([0, 0, 1, r.randint(0, 40)]))
    Lh = mc.i32(p + 0x78)
    rec.i32(p + 0x4c, pick([r.randint(301, Lh - 301), r.randint(0, Lh)]))
    rec.i32(0xdbf11c, pick([0, 1, r.randint(0, 40)]))
    if r.random() < 0.3:
        rec.i32(p + 0x8b0, 0)


GROUPS['m4-p3k1-r939f1b'] = (PB.plan_world(15), resume(0x939f1b, s_939f1b), 0.3)
GROUPS['m4-p3k1-r93a05c'] = (PB.plan_world(17), resume(0x93a05c, s_93a05c), 0.4)


# -- 0093a37e: a cross from the far end (both sides of the goal) --------------------

def s_93a37e(rec, r, p, fr):
    mc = rec.mc
    pick = r.choice
    rec.i8(p + 0x5b, pick([0, 1]))
    Lh = mc.i32(p + 0x78)
    rec.i32(p + 0x4c, pick([r.randint(0, 299), Lh - r.randint(0, 299)]))
    x80 = mc.i32(p + 0x80)
    rec.i32(p + 0x48, x80 + pick([-1, 0, 1, r.randint(-300, 300)]))
    rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) | pick([0x40, 0x40, 0x80, 0xc0]))
    v = r.randint(0, 20)
    rec.i32(p + 0xc4c, v)
    rec.i32(p + 0xc50, v + pick([-1, 0, 1]))
    rec.i32(p + 0xbd0, pick([r.randint(6, 30), r.randint(0, 10)]))


GROUPS['m4-p3k1-r93a37e'] = (PB.plan_world(19), resume(0x93a37e, s_93a37e), 0.2)


# -- 0093b81d: the aim beside the goal centre ----------------------------------------

def s_93b81d(rec, r, p, fr):
    pick = r.choice
    fr.i32(0x28, pick([r.randint(20, 60), r.randint(0, 60)]))
    fr.i32(0x1c, r.randint(0, 20))
    rec.i32(p + 0xc54, pick([r.randint(15, 40), r.randint(0, 20), 20, 21]))


GROUPS['m4-p3k1-r93b81d'] = (PB.plan_world(21), resume(0x93b81d, s_93b81d), 0.3)


# -- the shot kinds and the shot record (0093bf84 ... 0093de4c) ---------------------
# Some of these directions need frame values the code before the label does
# not leave (a negative run-up, distance or spread); the resume probe gives
# them, so the port is held to the original's arithmetic there too.

def s_93bf84(rec, r, p, fr):
    mc = rec.mc
    pick = r.choice
    fr.i8(0x96, 0)
    fr.i8(0x97, 0)
    fr.i32(0x54, pick([1, 1, 0]))
    fr.i32(0x70, pick([0, 0, r.randint(0, 100)]))
    q = mc.u32(side_of(rec, p))
    if q:
        x80 = mc.i32(p + 0x80)
        rec.i32(q + 0x48, x80 + pick([-1, 0, 1, -r.randint(0, 200), r.randint(0, 200)]))


def s_93c374(rec, r, p, fr):
    fr.i32(0x28, r.choice([0, 0, -1, -2, r.randint(-10, 2)]))


def s_93cf94(rec, r, p, fr):
    # F+0x28 at 20: the pace is 200 plus a draw 150..300; the cap
    # (0x36 or 0x32 less F+0x6c) times ten lands in that range
    fr.i32(0x28, r.choice([0x14, 0x14, r.randint(0, 0x14)]))
    rec.i8(p + 0x8af, r.choice([0, 1]))
    fr.i32(0x6c, r.randint(0, 0x14) & 0xffff)
    fr.i32(0x30, r.randint(0, 900))


def s_93d651(rec, r, p, fr):
    pick = r.choice
    fr.i32(0x28, pick([0, 1, -1, 2]))
    fr.i32(0x1c, pick([-r.randint(1, 200), r.randint(0, 40)]))
    fr.i32(0x30, pick([r.randint(0, 60), r.randint(0, 900)]))


def s_93dd62(rec, r, p, fr):
    pick = r.choice
    fr.i32(0x9c, pick([1, 2, r.randint(1, 20), 0]))
    fr.i32(0x68, pick([-r.randint(1, 30), r.randint(0, 20)]))
    rec.i32(rec.w.match + 0x1b0, pick([r.randint(0, 900), -r.randint(1, 300)]))


def s_93de4c(rec, r, p, fr):
    pick = r.choice
    fr.i32(0x30, pick([0x12c, 0x12d, r.randint(0x12d, 900), r.randint(0, 900)]))
    fr.i32(0xc8, pick([-r.randint(1, 600), -1, 0, 1, r.randint(0, 300)]))


for _lab, _s, _k in ((0x93bf84, s_93bf84, 23), (0x93c374, s_93c374, 25), (0x93c55c, s_93c374, 27),
                     (0x93cf94, s_93cf94, 29), (0x93d651, s_93d651, 31), (0x93dd62, s_93dd62, 33),
                     (0x93de4c, s_93de4c, 35)):
    GROUPS[f'm4-p3k1-r{_lab:06x}'] = (PB.plan_world(_k), resume(_lab, _s), 0.2)
GROUPS['m4-p3k1-r93cf94'] = (PB.plan_world(29), resume(0x93cf94, s_93cf94), 1.0)


# -- 00937fc0: stand still on the ball (the hold-up checks) ---------------------------

def s_937fc0(rec, r, p, fr):
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) | 1)
    rec.i32(m + 0x423f8, 0)
    now = mc.i32(m + 0xb0)
    rec.i32(p + 0x988, now - pick([1, 5, 100]))
    for o in (0x2c, 0x10, 0x38):
        fr.i32(o, pick([0, 0, r.randint(0, 100)]))
    rec.i32(p + 0x54, pick([r.randint(150, 400), r.randint(0, 400)]))
    rec.i32(p + 0x35c, pick([0, 0, 1, r.randint(0, 5)]))
    team = mc.u32(p + 0x6c)
    rec.i8(mc.u32(team + 0x444) + 0x890, pick([0, 1, 1]))
    rec.i32(p + 0xc38, pick([0, 1, 4, 5, r.randint(0, 20)]))
    if r.random() < 0.5:
        # his team ahead (goals +4)
        rec.i8(team + 4, r.randint(1, 3))
        rec.i8(mc.u32(team + 0x28) + 4, 0)
    them = team_of(rec, p, own=False)
    if them and r.random() < 0.8:
        q = pick(them)
        rec.i8(p + 0x9bb, 1)
        rec.i32(p + 0x8b4, q)
        rec.i32(q + 0x64, pick([0, 5, 0x13, 0x14, r.randint(0, 40)]))
    fr.i32(0x1c, pick([0, 0, r.randint(0, 100)]))
    rec.i32(p + 0x9bc, pick([r.randint(-300, 300), r.randint(100, 600), -r.randint(1, 100)]))
    Lh = mc.i32(p + 0x78)
    rec.i32(p + 0x4c, pick([r.randint(0, 299), Lh - r.randint(0, 299), r.randint(0, Lh)]))
    rec.i32(p + 0x48, mc.i32(p + 0x80) + r.randint(-250, 250))
    rec.i8(p + 0x5b, pick([0, 1]))


GROUPS['m4-p3k1-r937fc0'] = (PB.plan_world(1), resume(0x937fc0, s_937fc0), 0.5)


# -- 00938230: a defender turns and runs the ball out ------------------------------

def s_938230(rec, r, p, fr):
    mc = rec.mc
    pick = r.choice
    set_ver(rec, r, [0xd9, 0xda, 0xdb] if r.random() < 0.5 else None)
    rec.i8(p + 0x9c1, 1)
    fr.i8(0x23, 0)
    fr.i32(0x1c, pick([0, r.randint(0, 0x3b), 0x3b]))
    rec.i8(p + 0x818, pick([127, 100, r.randint(-128, 127)]))
    rec.i32(p + 0xbd0, r.randint(5, 20))
    rec.i32(p + 0x348, r.randint(5, 20))
    fr.i32(0x6c, pick([0, 0x13, r.randint(0, 0x13)]))
    rec.i8(p + 0x9c0, pick([0, 1]))
    fr.i32(0xa8, pick([0x1e, 0x1f, 0x31, 0x32, 0x33, 0x50, 0x51, r.randint(0x1f, 0x50), r.randint(0, 900)]))
    f2c = pick([r.randint(0, 0xbb6), 0xbb7, 0xbb8, r.randint(0, 9000)])
    fr.i32(0x2c, f2c)
    fr.i32(0x10, pick([r.randint(1, max(1, min(f2c, 0xbb8) + 1)), r.randint(-5, 9000), 0]))
    fr.i32(0xa4, r.randint(0, 359))
    fr.i32(0x9c, r.randint(0, 359))
    rec.i8(p + 0x5b, pick([0, 1]))
    v = r.randint(0, 20)
    rec.i32(p + 0xc4c, v)
    rec.i32(p + 0xc50, pick([v, v + 1, r.randint(0, 20)]))
    fr.i32(0x54, pick([0, 1, 1]))
    if r.random() < 0.4:
        Lh = mc.i32(p + 0x78)
        rec.i32(p + 0x4c, pick([r.randint(0, 80), Lh - r.randint(0, 80)]))


GROUPS['m4-p3k1-r938230'] = (PB.plan_world(3), resume(0x938230, s_938230), 0.5)


# -- 00938553: the dribble figure highest: which way to run -------------------------

def s_938553(rec, r, p, fr):
    mc = rec.mc
    pick = r.choice
    fr.reg('ebx', pick([r.randint(6, 2000), 1000]))
    for o in (0x10, 0x58, 0x2c, 0x38):
        fr.i32(o, pick([0, 0, r.randint(-5, 5)]))
    rec.i8(p + 0x882, mc.u8(p + 0x882) & ~1 if r.random() < 0.85 else mc.u8(p + 0x882) | 1)
    Lh = mc.i32(p + 0x78)
    rec.i32(p + 0x4c, pick([r.randint(460, Lh - 460), r.randint(0, Lh)]))
    rec.i32(p + 0xc6c, mc.u32(p + 0xc6c) ^ pick([0, 0x800]))
    rec.i16(p + 0x50, r.randint(0, 359))
    rec.i8(p + 0xb28, pick([0, 0, 1]))
    team = mc.u32(p + 0x6c)
    rec.i8(mc.u32(team + 0x444) + 0x880, pick([0, 1, 1]))
    rec.i32(p + 0xba0, r.randint(0, 20))


GROUPS['m4-p3k1-r938553'] = (PB.plan_world(5), resume(0x938553, s_938553), 0.4)


# -- 009348fa: carry on the run to the target -------------------------------------

def s_9348fa(rec, r, p, fr):
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x20000)
    rec.i8(p + 0x8af, 0)
    rec.i8(p + 0x8ad, 0)
    fr.i8(0x3e, 0)
    fr.i8(0x23, 0)
    rec.i8(p + 0x882, mc.u8(p + 0x882) & ~1)
    fr.i32(0x30, r.randint(0xc8, 900))
    rec.i32(p + 0x9c4, (mc.u32(p + 0x9c4) | 1) & ~0x1000)
    rec.i32(p + 0x8f4, pick([0xc8, 0xc9]))
    them = team_of(rec, p, own=False)
    if them:
        q = pick(them)
        rec.i8(p + 0x9bb, 1)
        rec.i32(p + 0x8b4, q)
        rec.i32(q + 0x64, r.randint(0x1f, 200))
    rec.i32(p + 0x9bc, r.randint(1, 500))
    now = mc.i32(m + 0xb0)
    rec.i32(p + 0x24, now - r.randint(0, 3))
    rec.i32(p + 0x34, now + r.randint(1, 10))
    Lh = mc.i32(p + 0x78)
    rec.i32(p + 0x4c, r.randint(310, Lh - 310))
    f40 = r.randint(0, 30)
    fr.i32(0x40, f40)
    fr.i32(0x1c, pick([f40, f40 - 1, f40 + 1, r.randint(0, 30)]))


GROUPS['m4-p3k1-r9348fa'] = (PB.plan_world(7), resume(0x9348fa, s_9348fa, (None, None, 0x54, None, None)), 0.2)


# -- 00934ad3: the run into the best open cell, or a step aside ----------------------

def s_934ad3(rec, r, p, fr):
    mc = rec.mc
    pick = r.choice
    v = r.randint(0x97, 0xb3) if r.random() < 0.8 else pick([0x96, 0x97, 0xb3, 0xb4])
    fr.i32(0x30, v)
    fr.reg('ebp', v)
    rec.i8(p + 0x8ad, 0)
    rec.i32(p + 0x9bc, r.randint(1, 400))
    rec.i8(p + 0x9c1, pick([0, 1, 1]))
    rec.i8(p + 0x9c0, pick([0, 0, 1]))
    rec.i8(p + 0x818, pick([0, 1, 2, r.randint(0, 20)]))
    rec.i32(p + 0xc54, pick([0, 1, r.randint(0, 20), 19, 20]))
    fr.i32(0x1c, pick([0, r.randint(0, 9), 9, 10, r.randint(0, 40)]))
    rec.i32(p + 0xc50, pick([0x14, r.randint(0, 20)]))
    rec.i32(p + 0xc4c, pick([0x14, r.randint(0, 20)]))
    rec.i8(p + 0x5b, pick([0, 1]))
    Lh = mc.i32(p + 0x78)
    rec.i32(p + 0x4c, pick([r.randint(100, 450), Lh - r.randint(100, 450), r.randint(0, Lh)]))


GROUPS['m4-p3k1-r934ad3'] = (PB.plan_world(9), resume(0x934ad3, s_934ad3), 0.5)


# -- 00934f24: the open-cell figure, then a one-two with the wide mate ---------------

def s_934f24(rec, r, p, fr):
    mc = rec.mc
    pick = r.choice
    set_ver(rec, r, [0xd0, 0xd1] if r.random() < 0.5 else None)
    e = pick([r.randint(1, 3000), 1000])
    fr.i32(0x10, e)
    fr.reg('edi', e)
    rec.i8(p + 0x9c1, pick([0, 0, 1]))
    rec.i32(p + 0x9bc, pick([-r.randint(1, 300), r.randint(0, 300)]))
    rec.i16(p + 0x882, mc.u16(p + 0x882) | pick([2, 4, 6, 0]))
    Lh = mc.i32(p + 0x78)
    rec.i32(p + 0x4c, pick([r.randint(460, Lh - 460), r.randint(0, Lh)]))
    rec.i32(p + 0x84, pick([r.randint(0, Lh), mc.i32(p + 0x4c)]))
    them = team_of(rec, p, own=False)
    mates = team_of(rec, p)
    rec.i8(p + 0x9bb, 1)
    rec.i8(p + 0x8b9, pick([1, 1, 0, 2]))
    if them:
        q = pick(them)
        rec.i32(p + 0x8b4, q)
        rec.i32(q + 0x64, pick([r.randint(0, 0x1e), r.randint(0, 200)]))
    fr.i8(0x21, pick([0, 0, 1]))
    up = pick([0, 1])
    rec.i8(p + 0x5b, up)
    h0 = 0 if up else 0xb4
    rec.i16(p + 0x50, pick([(h0 + r.randint(-30, 30)) % 360, r.randint(0, 359), r.randint(0xff00, 0xffff)]))
    rec.i32(p + 0x350, r.randint(0, 100))
    rec.i32(p + 0x344, r.randint(0, 100))
    fr.i32(0x40, pick([r.randint(6, 40), r.randint(0, 40)]))
    if mates:
        q = pick(mates)
        rec.i32(p + 0xac8, q)
        rec.i32(p + 0x348, r.randint(20, 60))
        rec.i32(q + 0x348, mc.i32(p + 0x348) - pick([40, 39, 41, r.randint(30, 50), r.randint(-20, 20)]))
        if r.random() < 0.2:
            rec.i32(q + 0x48, mc.i32(p + 0x48))
            rec.i32(q + 0x4c, mc.i32(p + 0x4c))


GROUPS['m4-p3k1-r934f24'] = (PB.plan_world(11), resume(0x934f24, s_934f24), 0.5)


# -- 00935c3f: the side player's reach and the kind of play -----------------------

def s_935c3f(rec, r, p, fr):
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    fr.i8(0x23, 0)
    fr.i8(0x48, 0)
    fr.i8(0x5e, pick([0, 0, 1]))
    f = (mc.u32(p + 0x9c4) | pick([1, 4, 0x20, 0x2000, 0x21])) & ~0x1000
    rec.i32(p + 0x9c4, f | 0x80 if r.random() < 0.5 else f & ~0x80)
    rec.i32(m + 0x5ec4, pick([7, 7, 6, r.randint(0, 9)]))
    v = pick([r.randint(0xb5, 0x200), r.randint(0, 900)])
    fr.i32(0x30, v)
    fr.reg('ebp', v)
    rec.i8(p + 0x8af, pick([0, 0, 1]))
    fr.i32(0x6c, r.randint(-100, 300) & 0xffff)
    q = mc.u32(side_of(rec, p))
    if q:
        rec.i8(q + 0x8a6, pick([0, 1, 1, 2]))
        if r.random() < 0.5:
            Lq = mc.i32(q + 0x78)
            rec.i32(q + 0x4c, pick([r.randint(0, 150), Lq - r.randint(0, 150)]))
            rec.i32(q + 0x48, mc.i32(q + 0x80) + r.randint(-60, 60))


GROUPS['m4-p3k1-r935c3f'] = (PB.plan_world(13), resume(0x935c3f, s_935c3f), 0.3)


# -- 00936327: the run-or-cross weighing, pressed close by a marker ------------------

def s_936327(rec, r, p, fr):
    mc = rec.mc
    pick = r.choice
    rec.i32(0xdbf11c, 0)
    fr.reg('edx', 0)
    ebp = pick([r.randint(1, 0xb4), 0xb4, 0xb5, r.randint(1, 400)])
    fr.i32(0x30, ebp)
    fr.reg('ebp', ebp)
    for o in (0x5e, 0x22, 0x48):
        fr.i8(o, 0)
    rec.i8(p + 0x8af, 0)
    fr.i32(0x10, r.randint(8300, 9000))
    rec.i8(p + 0x9c1, pick([0, 0, 1]))
    e = pick([0x13, 0x14, 0x15, 0x27, 0x28, 0x29, r.randint(0, 60)])
    fr.i32(0x1c, e)
    fr.reg('edi', e)
    fr.reg('ebx', pick([1000, r.randint(200, 2000)]))
    fr.i32(0xb4, pick([r.randint(50, 200), r.randint(0, 30)]))
    them = team_of(rec, p, own=False)
    rec.i8(p + 0x9bb, 1)
    rec.i8(p + 0x8b8, pick([1, 1, 2, 0]))
    if them:
        q = pick(them)
        rec.i32(p + 0x8b4, q)
        rec.i32(q + 0x64, pick([r.randint(0, 0x1e), 0x1e, 0x1f, r.randint(0, 100)]))
    up = pick([0, 1])
    rec.i8(p + 0x5b, up)
    Lh = mc.i32(p + 0x78)
    rec.i32(p + 0x48, mc.i32(p + 0x80) + r.randint(-150, 150))
    rec.i32(p + 0x4c, Lh - r.randint(150, 900) if up else r.randint(150, 900))


GROUPS['m4-p3k1-r936327'] = (PB.plan_world(15), resume(0x936327, s_936327), 0.5)


# -- 00936d72 / 00937544 / 0093797e: the long-shot figure, the placed kick, the dribble cap

def s_936d72(rec, r, p, fr):
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    set_ver(rec, r, [0xda, 0xdb, 0xdc] if r.random() < 0.6 else None)
    rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) & ~0x80)
    v = r.randint(0xc8, 0x200)
    fr.i32(0x30, v)
    fr.reg('ebx', v)
    fr.i8(0x22, 0)
    rec.i32(p + 0xbf4, r.randint(5, 20))
    c68 = mc.u32(p + 0xc68) & ~0x40
    rec.i32(p + 0xc68, c68 | 0x400000 if r.random() < 0.6 else c68 & ~0x400000)
    rec.i32(p + 0x948, mc.i32(m + 0xb0) - pick([16, 17, 20, 100]))


def s_937544(rec, r, p, fr):
    m = rec.w.match
    pick = r.choice
    fr.i8(0x17, 1)
    f2c = r.randint(0, 2000)
    fr.i32(0x2c, f2c)
    e = f2c + pick([1, r.randint(1, 3000), 0])
    fr.i32(0x10, e)
    fr.reg('edi', e)
    rec.i8(m + 0x189, pick([1, 1, 0]))
    rec.i32(p + 0xba0, r.randint(0, 20))
    rec.i32(p + 0xba8, r.randint(0, 20))


def s_93797e(rec, r, p, fr):
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    fr.reg('ebp', pick([0, 0, r.randint(0, 9)]))
    fr.i8(0x77, 0)
    fr.i8(0x3e, 0)
    rec.i8(p + 0x9c1, 0)
    rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x20000)
    rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) | 1)
    rec.i8(p + 0x882, mc.u8(p + 0x882) & ~1)
    for o in (0x8af, 0x8ad):
        rec.i8(p + o, 0)
    fr.i8(0x21, 0)
    rec.i8(p + 0x9bb, 1)
    rec.i32(p + 0x8b0, 0)
    fr.i32(0x2c, pick([1, 0, r.randint(0, 100)]))
    fr.i32(0x60, pick([0x64, 0x65, r.randint(0, 2000)]))


GROUPS['m4-p3k1-r936d72'] = (PB.plan_world(17), resume(0x936d72, s_936d72), 0.3)
GROUPS['m4-p3k1-r937544'] = (PB.plan_world(19), resume(0x937544, s_937544), 0.3)
GROUPS['m4-p3k1-r93797e'] = (PB.plan_world(21), resume(0x93797e, s_93797e), 0.2)


def s_93698c(rec, r, p, fr):
    # a negative +0xba0 (out of range): the open-run figure's divide goes negative
    pick = r.choice
    fr.reg('eax', r.randint(0, 5000))
    fr.reg('ecx', r.randint(1, 20))
    fr.i8(0x48, 0)
    fr.i8(0x23, 0)
    fr.i32(0xc0, r.randint(0, 50))
    rec.i32(p + 0x54, r.randint(60, 300))
    rec.i32(p + 0xba0, pick([-26, -27, -25, -r.randint(26, 60), r.randint(0, 20)]))


GROUPS['m4-p3k1-r93698c'] = (PB.plan_world(23), resume(0x93698c, s_93698c), 0.3)


# -- 00935f64: the shot-range draw (version gates 0xd2 / 0xd5 / 0xdb) ----------------

def s_935f64(rec, r, p, fr):
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    set_ver(rec, r, [0xd0, 0xd1, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xda, 0xdb, 0xdc])
    rec.i8(p + 0x9c0, 0)
    rec.i8(p + 0x9c1, 0)
    rec.i32(p + 0xc0c, pick([0, 0, 1, r.randint(0, 20)]))
    rec.i8(p + 0x818, pick([0, 1, 2, 5]))
    ebp = pick([r.randint(60, 290), r.randint(201, 290), r.randint(0, 600)])
    fr.i32(0x30, ebp)
    fr.reg('ebp', ebp)
    rec.i32(p + 0xc68, mc.u32(p + 0xc68) & ~0x40 if r.random() < 0.7 else mc.u32(p + 0xc68) | 0x40)
    mgr = mc.u32(mc.u32(p + 0x6c) + 0x444)
    rec.i8(mgr + 0x878, mc.u8(mgr + 0x878) & ~1)
    rec.i8(mgr + 0x890, pick([0, 1, 1]))
    rec.i8(p + 0xb28, pick([0, 0, 1]))
    rec.i32(p + 0x948, mc.i32(m + 0xb0) - pick([16, 17, 30, 0]))
    rec.i32(p + 0xba0, r.randint(0, 20))


GROUPS['m4-p3k1-r935f64'] = (PB.plan_world(25), resume(0x935f64, s_935f64), 0.5)


# -- version gates at K-1, K and K+1 with the other terms true -----------------------

def s_93797e_v(rec, r, p, fr):
    """Line 2047's gate (0xd1): no instruction and +0xb28 set, past the
    figure tests (F+0x2c, F+0x78 zero, F+0x10 high)."""
    mc = rec.mc
    pick = r.choice
    s_93797e(rec, r, p, fr)
    set_ver(rec, r, [0xd0, 0xd1, 0xd2])
    fr.i32(0x2c, 0)
    fr.i32(0x78, 0)
    fr.i32(0x10, r.randint(2000, 9000))
    rec.i8(p + 0x8b9, pick([0, 1, 2]))
    rec.i8(p + 0xb28, pick([1, 1, 0]))
    mgr = mc.u32(mc.u32(p + 0x6c) + 0x444)
    rec.i8(mgr + 0x878, mc.u8(mgr + 0x878) & ~1)
    rec.i8(mgr + 0x890, pick([0, 0, 1]))
    rec.i32(p + 0xc68, mc.u32(p + 0xc68) & ~0x40000)


def s_9394b8(rec, r, p, fr):
    """Lines 2626 (0xdf) and 2653 (0xde): the receiver +0x190 a keeper in
    the box he attacks; a long pass (+0x16c over 200)."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    set_ver(rec, r, [0xdd, 0xde, 0xdf, 0xe0])
    fr.i32(0x54, pick([3, r.randint(3, 10), 2]))
    fr.i32(0x1c, pick([0, r.randint(0, 10)]))
    mates = team_of(rec, p)
    if mates:
        q = pick(mates)
        rec.i32(m + 0x190, q)
        rec.i8(q + 0x882, mc.u8(q + 0x882) | 1)
        Lq = mc.i32(q + 0x78)
        rec.i32(q + 0x48, mc.i32(q + 0x80) + r.randint(-150, 150))
        rec.i32(q + 0x4c, pick([r.randint(0, 150), Lq - r.randint(0, 150)]))
    rec.i32(m + 0x15c, pick([0x72, 0x69, 0x6a, 0x7c, r.randint(0x60, 0x80)]))
    rec.i32(m + 0x160, mc.i32(p + 0x48) + r.randint(-400, 400))
    rec.i32(m + 0x164, mc.i32(p + 0x4c) + r.randint(-400, 400))
    rec.i32(m + 0x16c, pick([r.randint(0xc9, 900), 0xc8, 0xc9]))


def s_93ab8c_v(rec, r, p, fr):
    """Line 3020 (0xdc): near the goal's middle the range test widens."""
    mc = rec.mc
    pick = r.choice
    set_ver(rec, r, [0xdb, 0xdc, 0xdd])
    rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) & ~0x280)
    rec.i32(p + 0x8f4, 0)
    fr.i8(0x5e, 0)
    rec.i8(p + 0x8af, 0)
    rec.i8(p + 0x9c0, 0)
    rec.i32(p + 0x48, mc.i32(p + 0x80) + r.randint(-45, 45))
    f6c = r.randint(0, 30)
    fr.i32(0x6c, f6c)
    f28 = r.randint(0, 20)
    fr.i32(0x28, f28)
    fr.i32(0x30, f6c + f28 + 0x28 + r.randint(-10, 70))


def s_93b20c(rec, r, p, fr):
    """Line 3151 (0xdd): the power shot's two reach draws."""
    m = rec.w.match
    pick = r.choice
    set_ver(rec, r, [0xdc, 0xdd, 0xde])
    fr.reg('ebx', 1)
    fr.i32(0x54, 1)
    fr.i8(0x3f, pick([0, 1]))
    fr.i8(0x22, 0)
    rec.i8(p + 0x818, pick([127, 100]))
    rec.i32(p + 0xbd0, r.randint(10, 20))
    rec.i32(p + 0xb8c, r.randint(10, 20))
    rec.i32(p + 0xba0, r.randint(10, 20))
    rec.i32(p + 0x54, r.randint(100, 400))
    fr.i32(0xc0, r.randint(0, 60))
    rec.i32(m + 0x6d8, pick([0, 0, 1]))


def s_93bf84_v(rec, r, p, fr):
    """Line 3411 (0xd3): a quick shot in calm weather caps the swerve."""
    m = rec.w.match
    pick = r.choice
    s_93bf84(rec, r, p, fr)
    set_ver(rec, r, [0xd2, 0xd3, 0xd4])
    rec.i8(p + 0x9c0, pick([1, 0]))
    rec.i8(p + 0x9c1, pick([1, 0]))
    fr.i32(0x1c, 0)
    rec.i32(p + 0xbd0, r.randint(5, 20))
    rec.i32(m + 0x6d8, pick([0, 0, 1]))
    fr.i32(0x98, r.randint(0, 24))


GROUPS['m4-p3k1-v93797e'] = (PB.plan_world(27), resume(0x93797e, s_93797e_v), 0.3)
GROUPS['m4-p3k1-v9394b8'] = (PB.plan_world(29), resume(0x9394b8, s_9394b8), 0.5)
GROUPS['m4-p3k1-v93ab8c'] = (PB.plan_world(31), resume(0x93ab8c, s_93ab8c_v), 0.4)
GROUPS['m4-p3k1-v93b20c'] = (PB.plan_world(33), resume(0x93b20c, s_93b20c), 0.4)
GROUPS['m4-p3k1-v93bf84'] = (PB.plan_world(35), resume(0x93bf84, s_93bf84_v), 0.3)


def gen_c3d(rec, r):
    """The whole function, for the version gates of 00933c3d: line 671
    (0xd2: the side player's reach with the ball near goal) and line 710
    (0xd7: a keeper in his own box with no opponent near)."""
    out = B2.gen_plan(rec, r)
    p = out[-1][1]
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    set_ver(rec, r, [0xd0, 0xd1, 0xd2, 0xd3, 0xd5, 0xd6, 0xd7, 0xd8])
    up = mc.u8(p + 0x5b)
    Lh, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
    gy = Lh if up else 0
    if r.random() < 0.5:
        rec.i32(m + 0x6d0, cx + r.randint(-150, 150))
        rec.i32(m + 0x6d4, gy + (-1 if up else 1) * r.randint(0, 250))
    if r.random() < 0.6:
        rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) & ~0x200)
        rec.i8(p + 0x882, mc.u8(p + 0x882) | 1)
        own = r.random() < 0.5
        team = mc.u32(p + 0x6c)
        if own:
            rec.i32(m + 0x5ebc, team)
        elif mc.u32(m + 0x5ebc) == team:
            rec.i32(m + 0x5ebc, mc.u32(p + 0x70))
        rec.i32(p + 0x48, cx + r.randint(-99, 99))
        rec.i32(p + 0x4c, r.randint(0, 59) if own else Lh - r.randint(0, 59))
        py = mc.i32(p + 0x4c)
        far = pick([0xc8, 0xc9, r.randint(0xc8, 600), r.randint(0, 600)])
        for o in team_of(rec, p, own=False):
            rec.i32(o + 0x4c, Lh // 2 + r.randint(-200, 200) if abs(py - Lh // 2) > 450 else py + 600)
            rec.i32(o + 0x64, far)
    return out


for _k in (4, 16, 28):
    GROUPS[f'm4-p3k1-plan-v{_k:02d}'] = (PB.plan_world(_k), gen_c3d, 0.2)
