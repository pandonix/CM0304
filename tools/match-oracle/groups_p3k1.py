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


# == P3-K2: the sampled mutants K1 left open ==========================================
# Stop probes: a resume case may also name up to three labels (dump+4/+8/+0xc)
# where both sides stop at the first one reached and hand over the whole
# frame (0x10..0xd3), the label (dump+0xe0) and, by the mask in dump+0xfc's
# low bits (1 ebx, 2 ebp, 4 edi), those registers (dump+0xe4..). This holds
# the port to the original's frame and live registers at a block boundary,
# not only to what later reaches memory (kick-plan.js resumePlan).

STOP_ON = 0x80000000


def install_stop(rec, label):
    from unicorn import UC_HOOK_CODE
    from unicorn.x86_const import UC_X86_REG_ESP, UC_X86_REG_EIP, UC_X86_REG_EBX, UC_X86_REG_EBP, UC_X86_REG_EDI
    w, mc = rec.w, rec.mc
    have = w.__dict__.setdefault('k2_stops', set())
    if label in have:
        return
    have.add(label)
    regs = (UC_X86_REG_EBX, UC_X86_REG_EBP, UC_X86_REG_EDI)

    def code(uc, addr, size, _):
        d = w.dump
        rd = lambda o: int.from_bytes(uc.mem_read(d + o, 4), 'little')
        flags = rd(0xfc)
        if not flags & STOP_ON or rd(0) != B2.RESUME or addr not in (rd(4), rd(8), rd(0xc)):
            return
        b = uc.reg_read(UC_X86_REG_ESP)
        uc.mem_write(d + 0x10, bytes(uc.mem_read(b + 0x10, 0xc4)))
        uc.mem_write(d + 0xe0, addr.to_bytes(4, 'little'))
        for k, reg in enumerate(regs):
            if flags & (1 << k):
                uc.mem_write(d + 0xe4 + 4 * k, uc.reg_read(reg).to_bytes(4, 'little'))
        rec.dirty.add(d >> 12)
        rec.dirty.add((d + 0xff) >> 12)
        uc.reg_write(UC_X86_REG_ESP, b + PB.FRAME)
        uc.reg_write(UC_X86_REG_EIP, 0x00933c3a)          # ret 4
    mc.uc.hook_add(UC_HOOK_CODE, code, begin=label, end=label)


def stopping(gen, stops, mask=0):
    """A resume generator that also stops at the labels `stops` (at most 3)."""
    stops = list(stops)
    assert len(stops) <= 3

    def g(rec, r):
        out = gen(rec, r)
        add_stops(rec, stops, mask)
        return out
    return g


def add_stops(rec, stops, mask=0):
    """The stop labels and register mask written to the dump (after any trial
    run: a trial that stops would copy its frame over the dump's)."""
    for s in stops:
        install_stop(rec, s)
    d = rec.w.dump
    for k, o in enumerate((4, 8, 0xc)):
        rec.i32(d + o, stops[k] if k < len(stops) else 0)
    rec.i32(d + 0xfc, STOP_ON | mask)


# -- trial runs: the case run once to see values at an address -----------------------

def _watch(rec, addrs):
    """Code hooks (once per world) noting, at the first reach of each
    address while w.k2_seen is a dict, the registers, esp and the match
    RANDOM's read index."""
    from unicorn import UC_HOOK_CODE
    from unicorn.x86_const import (UC_X86_REG_EAX, UC_X86_REG_EBX, UC_X86_REG_ECX, UC_X86_REG_EDX,
                                   UC_X86_REG_ESI, UC_X86_REG_EDI, UC_X86_REG_EBP, UC_X86_REG_ESP)
    w, mc = rec.w, rec.mc
    have = w.__dict__.setdefault('k2_watch', set())
    names = (('eax', UC_X86_REG_EAX), ('ebx', UC_X86_REG_EBX), ('ecx', UC_X86_REG_ECX), ('edx', UC_X86_REG_EDX),
             ('esi', UC_X86_REG_ESI), ('edi', UC_X86_REG_EDI), ('ebp', UC_X86_REG_EBP), ('esp', UC_X86_REG_ESP))
    st = w.match + MATCH_RANDOM + 4

    def hook(uc, addr, size, _):
        seen = getattr(w, 'k2_seen', None)
        if seen is None or addr in seen:
            return
        regs = {n: uc.reg_read(k) for n, k in names}
        rd = lambda a: int.from_bytes(uc.mem_read(a, 4), 'little')
        regs['idx'] = rd(st + 0x9c0)
        regs['arg0'] = rd(regs['esp'])
        regs['frame'] = bytes(uc.mem_read(regs['esp'], 0xdc))
        seen[addr] = regs
    for a in addrs:
        if a not in have:
            have.add(a)
            mc.uc.hook_add(UC_HOOK_CODE, hook, begin=a, end=a)


def trial(rec, calls, addrs):
    """Run the case as it stands and give what _watch saw at addrs; the
    case's own writes are put back afterwards."""
    w = rec.w
    _watch(rec, addrs)
    saved = list(rec.writes)
    w.k2_seen = {}
    try:
        rec.run(calls)
    finally:
        seen, w.k2_seen = w.k2_seen, None
        for addr, hx in saved:
            rec.put(addr, bytes.fromhex(hx))
    return seen


MATCH_RANDOM = 0x427b8


def _temper(c):
    y = c ^ (c >> 11)
    y ^= ((y & 0xff3a58ad) << 7) & 0xffffffff
    y ^= ((y & 0xffffdf8c) << 15) & 0xffffffff
    return ((y >> 18) ^ y) & 0x7fffffff


def _untemper(y):
    def un_right(v, k):
        out = v
        for _ in range(32 // k + 1):
            out = v ^ (out >> k)
        return out & 0xffffffff

    def un_left(v, k, mask):
        out = v
        for _ in range(32 // k + 1):
            out = v ^ ((out << k) & mask)
        return out & 0xffffffff
    y = un_right(y, 18)
    y = un_left(y, 15, 0xefc60000)
    y = un_left(y, 7, 0x9d2c5680)
    return un_right(y, 11)


def draw(y, n):
    """RANDOM::get(n) on a tempered value y (the high dword of y * 2n)."""
    return (y * 2 * n) >> 32


def set_draw(rec, idx, y):
    """The draw read at index idx (as _watch notes it) tempers to y."""
    c = _untemper(y)
    assert _temper(c) == y
    rec.i32(rec.w.match + MATCH_RANDOM + 4 + 4 * (idx - 1), c)


def y_for(n, v):
    """The smallest tempered value whose draw below n is v (None if none)."""
    if n == 0:
        return None
    y = -((-v << 31) // n) if n > 0 else None
    if n < 0:
        # draws below a negative n run n..-1: y * 2n >> 32 = v
        for y in range(0, 1 << 31, 1 << 16):
            if draw(y, n) == v:
                return y
        return None
    return y if 0 <= y < (1 << 31) and draw(y, n) == v else None


def room_for_draws(rec, r, k=40):
    """The RANDOM's read index well away from a twist (k draws ahead)."""
    st = rec.w.match + MATCH_RANDOM + 4
    if rec.mc.u32(st + 0x9c0) < k + 2:
        rec.i32(st + 0x9c0, r.randint(k + 2, 624))


# -- pitch helpers (the tables the original reads) ----------------------------------

ANGLE_TABLE = 0x00dc4588


def _cdiv(a, b):
    q = abs(a) // abs(b)
    return q if (a >= 0) == (b >= 0) else -q


def _tenths(v):
    if v < 0:
        return _cdiv(v - 5, 10)
    return _cdiv(v + 5, 10) if v != 0 else 0


def heading_to(mc, p, x, y):
    """Mv.headingTo."""
    px, py = mc.i32(p + 0x48), mc.i32(p + 0x4c)
    if x == px and y == py:
        return mc.u16(p + 0x50)
    a, b = _tenths(x - px), _tenths(y - py)
    scale = search = False
    if a != 0:
        if b == 0 and y != py and abs(a) < 20:
            scale = True
    elif b == 0:
        search = True
    elif x != px and abs(b) < 20:
        scale = True
    if scale:
        a, b = _tenths((x - px) * 5), _tenths((y - py) * 5)
    elif search:
        k = 0
        while True:
            k += 5
            a, b = _tenths((x - px) * k), _tenths((y - py) * k)
            if a or b:
                break
    a = min(max(a + 150, 0), 300)
    b = min(max(b + 200, 0), 400)
    return mc.u16(ANGLE_TABLE + (a * 400 + b) * 2)


def hdiff(a, b):
    """B.headingDifference (the absolute turn, 0..180)."""
    def s16(v):
        v &= 0xffff
        return v - 0x10000 if v & 0x8000 else v
    d = abs(s16(a) - s16(b))
    return s16(360 - d) if s16(d) > 180 else s16(d)


def own_end(mc, p):
    """008f6d40 & co: the own end is y = 0 when MATCH+0x5ebc is his team."""
    return mc.u32(mc.u32(p + 0x68) + 0x5ebc) == mc.u32(p + 0x6c)


def near_own_y(mc, p, d, inside):
    """A y on nearOwnEnd(d)'s boundary: just inside (inside) or just out."""
    L = mc.i32(p + 0x78)
    if own_end(mc, p):
        return d - 1 if inside else d
    return L - d + 1 if inside else L - d


def near_far_y(mc, p, d, inside):
    L = mc.i32(p + 0x78)
    if own_end(mc, p):
        return L - d + 1 if inside else L - d
    return d - 1 if inside else d


# -- 0093b81d with a stop at 0093ba47: the full eax of 008d05d0 in F+0x18 -----------
# The side player a few units from the ball: offsets where the tenths
# rounding, the small-offset search and its exit decide the high word of
# the angle (tenthsHigh), and F+0xa4 kept when the minus side comes first.

ODD_OFFSETS = ([(195, -k) for k in range(1, 5)] + [(dx, dy) for dx in range(-4, 5) for dy in range(-4, 0)] +
               [(dx, 0) for dx in (-4, -3, -2, 1, 2, 3, 4)] + [(205, -2), (194, -3), (-195, -2), (5, -3)])


def s_k2_93b81d(rec, r, p, fr):
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    fr.i32(0x28, pick([60, 40, r.randint(0, 60)]))
    fr.i32(0x1c, pick([0, 0, r.randint(0, 20)]))
    q = mc.u32(side_of(rec, p))
    if q and r.random() < 0.85:
        dx, dy = pick(ODD_OFFSETS)
        bx, by = mc.i32(m + 0x6d0), mc.i32(m + 0x6d4)
        if r.random() < 0.5:
            bx, by = mc.i32(p + 0x80) + r.randint(-200, 200), r.randint(50, mc.i32(p + 0x78) - 50)
            rec.i32(m + 0x6d0, bx)
            rec.i32(m + 0x6d4, by)
        rec.i32(q + 0x48, bx + dx)
        rec.i32(q + 0x4c, by + dy)


GROUPS['m4-p3k1-k2-93b81d'] = (PB.plan_world(37), stopping(resume(0x93b81d, s_k2_93b81d), [0x93ba47, 0x93d38b]), 0.5)


def win_ball(rec, r, p):
    """A.winningBall true: a winning order +0x8f4 and MATCH+0x42420 him."""
    rec.i32(p + 0x8f4, r.choice([0xc8, 0xc9, 0xcd, 0xd2]))
    rec.i32(rec.w.match + 0x42420, p)


def pressed(rec, p, f8b8=None, f8b9=None, opp=None, them=True):
    """The pressure fields as worked out (+0x9bb): +0x8b8, +0x8b9 and the
    nearest opponent +0x8b4 (his +0x64 = opp)."""
    mc = rec.mc
    rec.i8(p + 0x9bb, 1)
    if f8b8 is not None:
        rec.i8(p + 0x8b8, f8b8)
    if f8b9 is not None:
        rec.i8(p + 0x8b9, f8b9)
    if opp is not None:
        q = team_of(rec, p, own=False)
        if q:
            o = q[0]
            rec.i32(p + 0x8b4, o)
            rec.i32(o + 0x64, opp)


# -- 00933c3d with the team-mate's run (+0x1f8): the two draws forced so the
# figure's limit decides (one more or one less flips the compare) ----------------

DRAW_T, DRAW_E = 0x934520, 0x93452d


def force_pair(rec, r, calls, site_t, site_v, cmp_gt=True):
    """Draw site_v below n compared (>) with draw site_t: site_t forced to 0
    and site_v to the edge of n (1 at the lowest value that gives 1, or 0 at
    the highest that gives 0), so a limit one lower (or higher) flips it."""
    seen = trial(rec, calls, [site_t, site_v])
    if site_t not in seen or site_v not in seen:
        return
    it, iv, n = seen[site_t]['idx'], seen[site_v]['idx'], seen[site_v]['arg0']
    n = n - (1 << 32) if n & 0x80000000 else n
    if it < 2 or iv < 1 or n <= 0 or n > 40000:
        return
    y = y_for(n, 1)
    if r.random() < 0.5:
        y -= 1
    set_draw(rec, it, 0)
    set_draw(rec, iv, y)


def gen_k2_1f8(rec, r):
    out = resume(0x933c3d, s_k2_1f8)(rec, r)
    force_pair(rec, r, out, DRAW_T, DRAW_E)
    return out


def s_k2_1f8(rec, r, p, fr):
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    fr.reg('ebx', 0)
    room_for_draws(rec, r)
    rec.i32(p + 0x9c4, (mc.u32(p + 0x9c4) | 1) & ~0x4fc0)
    rec.i8(p + 0x9c0, 0)
    rec.i8(p + 0x9c1, 0)
    rec.i8(p + 0x8ad, 0)
    mates = team_of(rec, p)
    if not mates:
        return
    q = pick(mates)
    rec.i32(m + 0x1f8, q)
    if mc.u32(side_of(rec, p)) == q:
        rec.i32(side_of(rec, p), 0)
    Lh, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
    up = mc.u8(p + 0x5b)
    # his own half, well away from both ends (no far box, no far end)
    y = pick([r.randint(500, Lh - 500), r.randint(300, Lh - 300)])
    rec.i32(p + 0x4c, y)
    rec.i32(p + 0x48, cx + r.randint(-300, 300))
    rec.i32(q + 0x48, mc.i32(p + 0x48) + r.randint(-150, 150))
    rec.i32(q + 0x4c, y + r.randint(-150, 150))
    rec.i16(p + 0x50, heading_to(mc, p, mc.i32(q + 0x48), mc.i32(q + 0x4c)))
    # the ball away from his goal: the range F+0x30 over 250
    rec.i32(m + 0x6d0, mc.i32(p + 0x48))
    rec.i32(m + 0x6d4, mc.i32(p + 0x4c))
    rec.i8(q + 0x8a7, pick([0, 1, 1, 2, 3, 4]))
    rec.i32(p + 0xc38, pick([0, 5, 10, 20, r.randint(0, 20)]))
    now = mc.i32(m + 0xb0)
    rec.i32(q + 0x9c8, now + r.randint(-100, 100))
    rec.i32(p + 0x94c, now)


GROUPS['m4-p3k1-k2-1f8'] = (PB.plan_world(2), gen_k2_1f8, 0.5)


# -- 009348fa: the run-on tests at their edges (F+0x30 350, +0x9bc not over 0) ------

def s_k2_9348fa(rec, r, p, fr):
    pick = r.choice
    s_9348fa(rec, r, p, fr)
    e = pick([0, 1, 2, 5])
    fr.i32(0x54, e)
    fr.reg('edi', e)
    if r.random() < 0.5:
        fr.i32(0x30, pick([0x15e, 0x15e, 0x15f, 0x15d]))
        rec.i32(p + 0x54, r.randint(100, 2000))
        rec.i32(p + 0x9bc, -r.randint(500, 900))
        fr.reg('edi', pick([1, 2, 5]))
    else:
        rec.i32(p + 0x54, r.randint(0, 40))
        rec.i32(p + 0x9bc, pick([0, -1, -r.randint(1, 200)]))
        f1c = pick([0, 0, r.randint(1, 30)])
        fr.i32(0x1c, f1c)
        fr.i32(0x40, max(f1c + 1, fr.get(0x40)))


GROUPS['m4-p3k1-k2-9348fa'] = (PB.plan_world(6), stopping(resume(0x9348fa, s_k2_9348fa, (None, None, 0x54, None, None)),
                                                           [0x934acf, 0x935c3f, 0x934ad3]), 0.4)


# -- 00934f24: the open-cell figure's corrections at their edges ---------------------

def s_k2_934f24(rec, r, p, fr):
    mc = rec.mc
    pick = r.choice
    s_934f24(rec, r, p, fr)
    e = pick([r.randint(1, 3000), r.randint(100, 9000)])
    fr.i32(0x10, e)
    fr.reg('edi', e)
    rec.i8(p + 0x9c1, 0)
    rec.i32(p + 0x890, 0)
    rec.i32(p + 0xc6c, mc.u32(p + 0xc6c) & ~0x80 if r.random() < 0.7 else mc.u32(p + 0xc6c) | 0x80)
    up = own_end(mc, p)
    Lh = mc.i32(p + 0x78)
    k = r.randint(0, 4)
    if k == 0:
        # +0x9bc 0 or below, not past +0x84, flags 2/4, pressed (+0x8b8)
        rec.i32(p + 0x9bc, pick([0, 0, -r.randint(1, 300)]))
        rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~1) | pick([2, 4, 6]))
        y = pick([r.randint(0, 449) if up else Lh - r.randint(0, 449), r.randint(0, Lh)])
        rec.i32(p + 0x4c, y)
        rec.i32(p + 0x84, y + (r.randint(0, 300) if up else -r.randint(0, 300)))
        pressed(rec, p, f8b8=pick([1, 2, 3, -1]), opp=pick([r.randint(0, 0x1e), 0x1e, 0x1f]))
        fr.i32(0x54, pick([0, 1, 3]))
    elif k == 1:
        # nearOwnEnd(450)'s edge with the target ahead
        y = near_own_y(mc, p, 0x1c2, r.random() < 0.6)
        rec.i32(p + 0x4c, y)
        fl = mc.u8(p + 0x5b) != 0
        ahead = r.random() < 0.8
        fr.i32(0x4c, y + (-1 if fl == ahead else 1) * r.randint(1, 200))
        fr.reg('ebx', pick([0, 0, r.randint(1, 30)]))
        fr.i32(0x1c, pick([0, 0, r.randint(0, 20)]))
    elif k == 2:
        # the pass-ahead sum: F+0xd0 / F+0xcc / F+0x54 zero, F+0xc8 negative
        fr.i8(0x21, 1)
        pressed(rec, p, f8b9=1)
        for o in (0xd0, 0xcc, 0x54):
            fr.i32(o, 0)
        fr.i32(0xc8, -r.randint(1, 900) if r.random() < 0.8 else r.randint(0, 900))
        rec.i8(p + 0x818, 0)
        rec.i32(p + 0xba0, r.randint(0, 8))
    else:
        fr.i32(0x1c, r.randint(0, 40))
        fr.i32(0x40, r.randint(0, 40))
        rec.i32(p + 0x4c, pick([r.randint(Lh // 3, 2 * Lh // 3), r.randint(0, Lh)]))


GROUPS['m4-p3k1-k2-934f24'] = (PB.plan_world(8), stopping(resume(0x934f24, s_k2_934f24),
                                                          [0x935af4, 0x935694, 0x935c3f]), 0.6)


# -- 00935af4: the cap by the target's turn, on nearFarEnd(300)'s edge and with
# the turn from the goal exactly 60 --------------------------------------------------

def s_k2_935af4(rec, r, p, fr):
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    win_ball(rec, r, p)
    rec.i32(p + 0xc6c, mc.u32(p + 0xc6c) & ~0x80 if r.random() < 0.8 else mc.u32(p + 0xc6c) | 0x80)
    fr.i32(0x10, pick([r.randint(100, 9000), 100, 101, 99, 1, 2]))
    fr.i8(0x21, pick([0, 0, 1]))
    exact = r.random() < 0.5
    y = near_far_y(mc, p, 300, not exact if r.random() < 0.8 else exact)
    if exact:
        y = near_far_y(mc, p, 300, True) - (1 if own_end(mc, p) else -1) * r.randint(0, 120)
    rec.i32(p + 0x4c, y)
    cx = mc.i32(p + 0x80)
    rec.i32(p + 0x48, cx + r.randint(-250, 250))
    fl = mc.u8(p + 0x5b) != 0
    fwd = 0 if fl else 0xb4
    toG = heading_to(mc, p, cx, mc.i32(p + 0x78) if fl else 0)
    px, py = mc.i32(p + 0x48), y
    best = None
    for _ in range(400):
        tx, ty = px + r.randint(-400, 400), py + r.randint(-400, 400)
        hT = heading_to(mc, p, tx, ty)
        bp, di = hdiff(hT, fwd), hdiff(hT, toG)
        if exact:
            if di == 60 and bp > 60:
                best = (tx, ty)
                break
        elif bp > 60 and di > 60 and bp + di >= 180 and not (bp > 90 and di > 90):
            best = (tx, ty)
            break
    if best:
        fr.i32(0x50, best[0])
        fr.i32(0x4c, best[1])


GROUPS['m4-p3k1-k2-935af4'] = (PB.plan_world(10), stopping(resume(0x935af4, s_k2_935af4), [0x935c3f]), 0.5)


def to_goal_spot(mc, p, far, d):
    """A spot straight out from the goal A.toGoal(p, far) measures to, d
    away (on the pitch side)."""
    atL = (mc.u8(p + 0x5b) == 0) == far
    L = mc.i32(p + 0x78)
    return mc.i32(p + 0x80), (L - d if atL else d)


# -- 00935c3f: the side player's run (F+0x22) with the two distances to goal 30 / 31
# apart (version 0xd5 on) -------------------------------------------------------

def s_k2_935c3f(rec, r, p, fr):
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    set_ver(rec, r, [0xd4, 0xd5, 0xd6, 0xe0])
    fr.i8(0x23, 0)
    fr.i8(0x22, 0)
    fr.i8(0x48, 1)
    rec.i32(p + 0x9c4, (mc.u32(p + 0x9c4) | pick([1, 4, 0x20, 0x2000])))
    rec.i8(p + 0x882, mc.u8(p + 0x882) & ~1)
    q = mc.u32(side_of(rec, p))
    if not q:
        return
    d = pick([r.randint(0x79, 500), 0x78, 0x79, 0x7a])
    x, y = to_goal_spot(mc, q, True, d)
    rec.i32(q + 0x48, x)
    rec.i32(q + 0x4c, y)
    x, y = to_goal_spot(mc, p, False, max(0, d - pick([31, 31, 30, 32])))
    rec.i32(p + 0x48, x)
    rec.i32(p + 0x4c, y)


GROUPS['m4-p3k1-k2-935c3f'] = (PB.plan_world(12), stopping(resume(0x935c3f, s_k2_935c3f), [0x936240]), 0.3)


# -- 00935f64: a defender's shot rating (+0x9c1), MATCH+0xb0 even and +0x948 at
# the tick less 15 -----------------------------------------------------------------

def s_k2_935f64(rec, r, p, fr):
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    s_935f64(rec, r, p, fr)
    rec.i8(p + 0x9c1, 1 if r.random() < 0.8 else 0)
    rec.i32(p + 0xc68, mc.u32(p + 0xc68) & ~0x40 if r.random() < 0.8 else mc.u32(p + 0xc68) | 0x40)
    now = mc.i32(m + 0xb0) & ~1
    if r.random() < 0.3:
        now |= 1
    rec.i32(m + 0xb0, now)
    rec.i32(p + 0x948, now - pick([15, 15, 16, 14, 17]))


GROUPS['m4-p3k1-k2-935f64'] = (PB.plan_world(14), stopping(resume(0x935f64, s_k2_935f64), [0x936240, 0x936245]), 0.4)


# -- 00936245: F+0x10 at 2999 / 3000 with the side mate close -----------------------

def s_k2_936245(rec, r, p, fr):
    mc = rec.mc
    pick = r.choice
    e = pick([r.randint(300, 900), r.randint(0, 900)])
    fr.i32(0x30, e)
    fr.reg('ebp', e)
    fr.i32(0x10, pick([2999, 2999, 3000, 3001, 2998]))
    q = mc.u32(side_of(rec, p))
    if q and r.random() < 0.8:
        rec.i32(q + 0x48, mc.i32(p + 0x48) + r.randint(-120, 120))
        rec.i32(q + 0x4c, mc.i32(p + 0x4c) + r.randint(-120, 120))


GROUPS['m4-p3k1-k2-936245'] = (PB.plan_world(16), stopping(resume(0x936245, s_k2_936245), [0x93727f, 0x936327]), 0.3)


# -- 00936327: the long ball's figure moves (a defender, and the far-post run) ------

def s_k2_936327(rec, r, p, fr):
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    s_936327(rec, r, p, fr)
    rec.i32(0xdbf11c, pick([0, 1, 5]))
    e = pick([r.randint(60, 0xb4), 0xb4, 0x69, r.randint(60, 300)])
    fr.i32(0x30, e)
    fr.reg('ebp', e)
    fr.i32(0x10, pick([r.randint(2000, 9000), r.randint(2000, 9000) | 1, r.randint(2000, 9000) & ~1]))
    fr.reg('ebx', r.randint(200, 1000))
    f1c = pick([0, 0, r.randint(0, 20)])
    fr.i32(0x1c, f1c)
    fr.reg('edi', f1c)
    pressed(rec, p, f8b8=pick([0, 0, 1]))
    if r.random() < 0.6:
        # the run at the far post: the keeper of the other side beyond him
        rec.i8(p + 0x9c1, 0)
        up = mc.u8(p + 0x5b) != 0
        Lh, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
        rec.i32(p + 0x48, cx + r.randint(-60, 60))
        y = Lh - r.randint(150, 400) if up else r.randint(150, 400)
        rec.i32(p + 0x4c, y)
        k = mc.u32(mc.u32(p + 0x70) + 0x52c)
        if k:
            rec.i32(k + 0x4c, y + (-1 if up else 1) * r.randint(-200, 50))
            rec.i32(k + 0x348, r.randint(0, 5))
        fr.i32(0xb4, r.randint(10, 60))


GROUPS['m4-p3k1-k2-936327'] = (PB.plan_world(18), stopping(resume(0x936327, s_k2_936327),
                                                           [0x9366a2, 0x936691, 0x93726d]), 0.4)


# -- 0093698c .. 00937176: the long ball's power and figure at their edges ---------

def s_k2_93698c(rec, r, p, fr):
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    s_93698c(rec, r, p, fr)
    set_ver(rec, r, [0xd1, 0xd2, 0xd3, 0xe0])
    rec.i8(p + 0x8af, pick([0, 0, 0, 1]))
    fr.i32(0x30, pick([r.randint(1, 0xb3), 0xb3, 0xb4, r.randint(0, 600)]))
    rec.i32(m + 0x6d8, pick([7, 8, 9, 10, 6, r.randint(0, 9)]))
    fr.i8(0x22, pick([0, 1, 1]))
    rec.i8(p + 0x9c0, pick([0, 0, 1]))
    rec.i8(p + 0x9c1, pick([0, 1, 1]))
    rec.i32(p + 0xba8, pick([r.randint(10, 40), r.randint(0, 20)]))
    rec.i32(p + 0xba0, r.randint(0, 20))
    fr.i32(0x28, pick([0, r.randint(0, 60)]))


def s_k2_936bf4(rec, r, p, fr):
    mc = rec.mc
    pick = r.choice
    f28 = r.randint(0, 20)
    fr.i32(0x28, f28)
    lim = (f28 * 5 + 0x5a) * 2
    ebx = pick([lim + r.randint(1, 300), r.randint(0, lim)])
    fr.i32(0x30, ebx)
    fr.reg('ebx', ebx)
    fr.i32(0x80, pick([r.randint(10, 249), r.randint(0, 400)]))
    f1c = r.randint(0, 40)
    fr.i32(0x1c, f1c)
    rec.i32(p + 0x9bc, pick([f1c, f1c - 1, r.randint(-300, 300)]))
    e = pick([r.randint(-3000, 3000), r.randint(0, 600), -25 * f1c])
    fr.i32(0x2c, e)
    fr.reg('edi', e)
    rec.i8(p + 0x9c0, pick([0, 0, 1]))
    rec.i8(p + 0x9c1, pick([0, 0, 1]))


def s_k2_936d72(rec, r, p, fr):
    mc = rec.mc
    pick = r.choice
    s_936d72(rec, r, p, fr)
    e = pick([r.randint(0, 99), 99, 100, 101, r.randint(0, 20000)])
    fr.i32(0x2c, e)
    fr.reg('edi', e)
    b = pick([r.randint(0, 0xc7), r.randint(0, 600)])
    fr.i32(0x30, b)
    fr.reg('ebx', b)
    rec.i8(p + 0x8af, pick([0, 1]))
    rec.i8(p + 0x8ae, pick([0, 1, 2]))
    rec.i32(p + 0xc54, r.randint(0, 19))
    mgr = mc.u32(mc.u32(p + 0x6c) + 0x444)
    rec.i8(mgr + 0x890, pick([0, 1, 1]))
    rec.i32(p + 0xbf4, pick([-4, -3, r.randint(0, 10)]))


def s_k2_936eab(rec, r, p, fr):
    pick = r.choice
    fr.i32(0x1c, pick([0, r.randint(1, 30)]))
    fr.i32(0x10, pick([0x7d0, 0x7d0, 0x7cf, 0x7d1]))
    rec.i8(p + 0x9c1, pick([0, 0, 1]))
    rec.i32(p + 0x988, rec.mc.i32(rec.w.match + 0xb0))


def s_k2_9370f0(rec, r, p, fr):
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    rec.i32(p + 0x948, mc.i32(m + 0xb0) - pick([0, 1, 15]))
    b = pick([0x12c, 0x12c, 0x12b, 0x12d, r.randint(0, 0x12c)])
    fr.reg('ebx', b)
    fr.reg('edi', pick([1, r.randint(1, 20), 0]))
    fr.reg('ebp', r.randint(-500, 3000))
    fr.i32(0x10, pick([r.randint(0x7d0, 9000), r.randint(0, 2000), 0x7d0]))
    fr.i32(0x2c, pick([r.randint(0, 3000), r.randint(0, 100)]))
    rec.i32(0xdbf11c, pick([-5, 0, r.randint(-5, 40)]))


GROUPS['m4-p3k1-k2-93698c'] = (PB.plan_world(20), stopping(resume(0x93698c, s_k2_93698c), [0x936bf4, 0x936cf2]), 0.5)
GROUPS['m4-p3k1-k2-936bf4'] = (PB.plan_world(22), stopping(resume(0x936bf4, s_k2_936bf4), [0x936cf2]), 0.4)
GROUPS['m4-p3k1-k2-936d72'] = (PB.plan_world(24), stopping(resume(0x936d72, s_k2_936d72),
                                                           [0x936eab, 0x937041, 0x93706e]), 0.4)
GROUPS['m4-p3k1-k2-936eab'] = (PB.plan_world(26), stopping(resume(0x936eab, s_k2_936eab), [0x937176, 0x9370f0]), 0.3)
GROUPS['m4-p3k1-k2-9370f0'] = (PB.plan_world(28), stopping(resume(0x9370f0, s_k2_9370f0, (0x30, 0x70, 0x2c, None, None)),
                                                           [0x937176]), 0.3)


# -- 0093727f: the dribble figure against the pass (F+0x10 at -1, or over 4000) -----

def s_k2_93727f(rec, r, p, fr):
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) & ~0x2200)
    rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x20000)
    fr.i32(0x1c, pick([r.randint(1, 30), 0]))
    fr.i32(0x10, pick([-1, -1, 0, r.randint(4002, 9000), 0x3e8, 0x3e9]))
    rec.i32(p + 0xc6c, mc.u32(p + 0xc6c) | 0x80 if r.random() < 0.5 else mc.u32(p + 0xc6c) & ~0x80)
    rec.i8(mc.u32(p + 0x6c) + 0x570, pick([0, 1, 1]))
    rec.i8(m + 0x188, pick([0, 1, 1]))
    rec.i8(p + 0x9c0, pick([0, 0, 1]))
    rec.i8(p + 0x9c1, pick([0, 0, 1]))
    rec.i32(p + 0xbf4, r.randint(5, 20))


GROUPS['m4-p3k1-k2-93727f'] = (PB.plan_world(30), stopping(resume(0x93727f, s_k2_93727f),
                                                           [0x937732, 0x937540, 0x937544]), 0.6)


# -- 00937544: the through ball on a draw (F+0x80 from MATCH+0x16c) ---------------

def s_k2_937544(rec, r, p, fr):
    mc, m = rec.mc, rec.w.match
    s_937544(rec, r, p, fr)
    rec.i8(m + 0x189, 1)
    rec.i8(p + 0x818, r.randint(10, 20))
    rec.i32(p + 0xba0, r.randint(10, 20))
    rec.i32(p + 0xba8, r.randint(10, 20))
    rec.i32(m + 0x16c, r.randint(0, 0x7fffffff))


GROUPS['m4-p3k1-k2-937544'] = (PB.plan_world(32), stopping(resume(0x937544, s_k2_937544), [0x937732]), 0.3)


# -- 00937732: the hold figure F+0x58 (instructions 0x800, no run-up) ----------------

def s_k2_937732(rec, r, p, fr):
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    for o in (0x8ad, 0x8af, 0x9c1):
        rec.i8(p + o, 0)
    rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x20000)
    rec.i8(p + 0x882, mc.u8(p + 0x882) & ~1)
    fr.i8(0x77, 0)
    rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) | 1)
    rec.i32(p + 0x54, r.randint(0, 100))
    rec.i32(p + 0x9bc, pick([r.randint(-300, 600), r.randint(0, 300) & ~1]))
    fr.i32(0x1c, pick([0, 0, r.randint(0, 20)]))
    fr.i32(0x58, pick([r.randint(-500, 3000), r.randint(0, 3000) & ~1]))
    rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~0x741) | pick([0x140, 0x240, 0x440, 0]))
    up = own_end(mc, p)
    Lh = mc.i32(p + 0x78)
    y = r.randint(310, Lh - 310)
    rec.i32(p + 0x4c, y)
    rec.i32(p + 0x84, y + (-1 if up else 1) * r.randint(1, 300) * pick([1, 1, -1]))
    gy = Lh if mc.u8(p + 0x5b) else 0
    h = heading_to(mc, p, mc.i32(p + 0x80), gy)
    rec.i16(p + 0x50, (h + 180 + r.randint(-40, 40)) % 360 if r.random() < 0.8 else r.randint(0, 359))
    rec.i32(p + 0xbf4, r.randint(5, 20))
    rec.i32(p + 0xc6c, mc.u32(p + 0xc6c) | 0x800 if r.random() < 0.8 else mc.u32(p + 0xc6c) & ~0x800)
    rec.i8(mc.u32(mc.u32(p + 0x6c) + 0x444) + 0x890, pick([0, 0, 1]))
    pressed(rec, p)
    rec.i32(p + 0x8b0, 0)


GROUPS['m4-p3k1-k2-937732'] = (PB.plan_world(34), stopping(resume(0x937732, s_k2_937732), [0x937940, 0x93797e]), 0.4)


# -- 0093797e: the dribble floor of 100 at 300 to goal exactly, the figure F+0x78
# read whole, and the dribble figure's limit by the pressure byte +0x8b9 ----------

def s_k2_93797e(rec, r, p, fr):
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    s_93797e(rec, r, p, fr)
    fr.reg('ebp', 0)
    fr.i32(0x1c, 0)
    fr.i32(0x2c, 0)
    rec.i32(p + 0xba8, r.randint(15, 25))
    rec.i8(mc.u32(p + 0x6c) + 0x570, 0)
    k = r.randint(0, 2)
    if k == 0:
        # s0#204: 300 to goal exactly, a pass figure F+0x78, F+0x60 over 100
        x, y = to_goal_spot(mc, p, True, 300)
        rec.i32(p + 0x48, x)
        rec.i32(p + 0x4c, y)
        rec.i16(p + 0x50, r.randint(0, 359))
        pressed(rec, p, opp=r.randint(0x33, 0x95))
        f78 = r.randint(1, 3000)
        fr.i32(0x78, f78)
        fr.reg('edi', f78)
        fr.i32(0x60, r.randint(0x65, 2000))
    elif k == 1:
        # s20#206: F+0x78 in its low byte only
        fr.i32(0x78, r.randint(1, 255))
        fr.reg('edi', r.randint(0, 3))
        fr.i32(0x60, r.randint(0, 2000))
        pressed(rec, p, f8b9=pick([20, 1, 5]))
        fr.i32(0x10, r.randint(0, 9000))
    else:
        # s20#208: F+0x60 between the limits with x10 and x9 (+0x8b9 at 20)
        fr.i32(0x78, 0)
        fr.reg('edi', 0)
        pressed(rec, p, f8b9=20, opp=r.randint(0, 0x32))
        fr.i32(0x10, 9000)
        fr.i32(0x40, 50)
        fr.i32(0x38, 600)
        fr.i32(0x60, r.randint(-31, 204))


GROUPS['m4-p3k1-k2-93797e'] = (PB.plan_world(36), stopping(resume(0x93797e, s_k2_93797e),
                                                           [0x937c08, 0x937c7e], 3), 0.4)


# -- 00937c08: the instructions (+0xc68 bits 2 / 1, +0xc78) and the run-up F+0x1c
# read whole; 00937c7e: the cap of 50 a pass weight --------------------------------

def s_k2_937c08(rec, r, p, fr):
    mc = rec.mc
    pick = r.choice
    fr.i32(0x1c, pick([0, 0, 0, r.randint(1, 30)]))
    fr.i32(0x18, pick([r.randint(0, 359), -r.randint(1, 359), r.randint(0, 359) | -0x1000000]))
    rec.i32(p + 0xc68, (mc.u32(p + 0xc68) & ~7) | pick([0, 1, 1, 2, 3, 4]))
    rec.i32(p + 0xc78, (mc.u32(p + 0xc78) & ~3) | pick([0, 0, 1, 2]))
    rec.i8(p + 0x882, mc.u8(p + 0x882) & ~1 if r.random() < 0.8 else mc.u8(p + 0x882) | 1)
    rec.i32(p + 0x4c, near_own_y(mc, p, 300, True) if r.random() < 0.5 else r.randint(0, mc.i32(p + 0x78)))
    fr.i32(0x58, pick([r.randint(1, 3000), 0, r.randint(-50, 50)]))
    b = r.randint(-50, 3000)
    fr.i32(0x60, b)
    fr.reg('ebx', b)
    e = pick([0, 0, r.randint(1, 3000)])
    fr.i32(0x78, e)
    fr.reg('ebp', e)


def s_k2_937c7e(rec, r, p, fr):
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    fr.i32(0x78, pick([r.randint(1, 3000), 0]))
    k = r.randint(0, 20)
    rec.i32(m + 0x194, k)
    b = pick([50 * k + 49, 50 * k + 49, 50 * k + 50, r.randint(0, 1100)])
    fr.i32(0x60, b)
    fr.reg('ebx', b)
    fr.i32(0x58, pick([50 * k + 25, 50 * k + 24, r.randint(0, 1100)]))


GROUPS['m4-p3k1-k2-937c08'] = (PB.plan_world(0), stopping(resume(0x937c08, s_k2_937c08),
                                                          [0x937cef, 0x937d4c, 0x937e42], 1), 0.4)
GROUPS['m4-p3k1-k2-937c7e'] = (PB.plan_world(4), stopping(resume(0x937c7e, s_k2_937c7e),
                                                          [0x937d4c, 0x937c08, 0x937cef], 1), 0.3)


def spot_at_heading(mc, p, h, rad=120):
    """An integer spot rad or so from p that Mv.headingTo gives h (None if none
    found)."""
    import math
    px, py = mc.i32(p + 0x48), mc.i32(p + 0x4c)
    for rd in (rad, 2 * rad, 3 * rad, rad + 37, 2 * rad + 53, 4 * rad):
        for t in range(720):
            a = t * math.pi / 360
            x, y = px + round(rd * math.cos(a)), py + round(rd * math.sin(a))
            if heading_to(mc, p, x, y) == h:
                return x, y
    return None


# -- 00938230: the side run's dribble figure 20000, its heading at 0 exactly (+-50
# off the side player) and the side player on his spot with y below 0 ----------

def s_k2_938230(rec, r, p, fr):
    mc = rec.mc
    pick = r.choice
    set_ver(rec, r, [0xd9, 0xda, 0xdb, 0xe0])
    rec.i8(p + 0x9c1, 1)
    rec.i8(p + 0x9c0, 0)
    fr.i8(0x23, 0)
    fr.i32(0x1c, r.randint(0, 0x3b))
    rec.i8(p + 0x818, 127)
    rec.i32(p + 0xbd0, 20)
    rec.i32(p + 0x348, 20)
    rec.i32(p + 0xba0, r.randint(15, 25))
    fr.i32(0x6c, r.randint(0, 0x13))
    fr.i32(0xa8, r.randint(0x1f, 0x32))
    fr.i32(0x54, 0)
    fr.i32(0xa4, r.randint(0, 359))
    fr.i32(0x9c, r.randint(0, 359))
    v = r.randint(0, 20)
    rec.i32(p + 0xc4c, v)
    rec.i32(p + 0xc50, pick([v, v + 1, r.randint(0, 20)]))
    Lh = mc.i32(p + 0x78)
    rec.i32(p + 0x4c, r.randint(Lh // 3, 2 * Lh // 3))
    sp = side_of(rec, p)
    q = mc.u32(sp)
    if not q:
        q = pick(team_of(rec, p) or [0])
        rec.i32(sp, q)
    if not q:
        return
    k = r.randint(0, 2)
    if k == 0:
        # s20#229: the side player at heading 50 or 310 (h + -50 = 0)
        s = spot_at_heading(mc, p, pick([50, 310]))
        if s:
            rec.i32(q + 0x48, s[0])
            rec.i32(q + 0x4c, s[1])
    elif k == 1:
        # s20#9: he and the side player on one spot, y below 0
        y = -r.randint(1, 40)
        rec.i32(p + 0x4c, y)
        rec.i32(q + 0x48, mc.i32(p + 0x48))
        rec.i32(q + 0x4c, y)


GROUPS['m4-p3k1-k2-938230'] = (PB.plan_world(3), stopping(resume(0x938230, s_k2_938230), [0x93854f, 0x938553]), 0.5)


# -- 009388bf: the run's heading to his own spot (y below 0) and 450 from his own
# end exactly; 00938df1: the same 450 for the pace ------------------------------

def s_k2_9388bf(rec, r, p, fr):
    mc = rec.mc
    pick = r.choice
    s_9388bf(rec, r, p, fr)
    fr.i8(0x8f, 0)
    fr.i8(0x49, 0)
    fr.reg('ebx', 0)
    rec.i32(p + 0x9bc, r.randint(0, 600))
    rec.i32(p + 0x54, r.randint(0, 200))
    if r.random() < 0.4:
        # s0#4: the target his own spot, y below 0
        y = -r.randint(1, 40)
        rec.i32(p + 0x4c, y)
        fr.i32(0x50, mc.i32(p + 0x48))
        fr.reg('ebp', mc.i32(p + 0x48))
        fr.i32(0x4c, y)
        return
    # s20#246: 449 / 450 from his own end, facing the goal, the target at his feet
    rec.i32(p + 0x4c, near_own_y(mc, p, 450, r.random() < 0.6))
    gy = mc.i32(p + 0x78) if mc.u8(p + 0x5b) else 0
    rec.i16(p + 0x50, heading_to(mc, p, mc.i32(p + 0x80), gy))
    x, y = mc.i32(p + 0x48) + r.randint(-20, 20), mc.i32(p + 0x4c) + r.randint(-20, 20)
    fr.i32(0x50, x)
    fr.reg('ebp', x)
    fr.i32(0x4c, y)
    fr.i32(0x1c, 0)
    fr.i32(0x40, 0)
    fr.i32(0x30, r.randint(0xc9, 900))
    fr.i32(0x54, pick([1, r.randint(1, 50)]))
    rec.i8(mc.u32(p + 0x6c) + 0x570, 1)
    rec.i8(p + 0x9c1, 0)
    rec.i8(p + 0x882, mc.u8(p + 0x882) & ~0x60)
    rec.i8(p + 0x884, mc.u8(p + 0x884) & ~0x60)
    rec.i32(p + 0x348, r.randint(10, 40))


def s_k2_939057(rec, r, p, fr):
    mc = rec.mc
    pick = r.choice
    s_939057(rec, r, p, fr)
    team = mc.u32(p + 0x6c)
    mgr = mc.u32(team + 0x444)
    rec.i8(mgr + 0x890, 0)
    rec.i8(mgr + 0x880, pick([0, 1]))
    rec.i8(p + 0x9c1, 0)
    rec.i8(p + 0x882, mc.u8(p + 0x882) & ~0x61)
    rec.i8(p + 0x884, mc.u8(p + 0x884) & ~0x60)
    fr.i8(0x21, 0)
    fr.reg('ebx', 0)
    y = near_own_y(mc, p, 450, r.random() < 0.7)
    rec.i32(p + 0x4c, y)
    rec.i32(p + 0x84, y - r.randint(1, 200) if own_end(mc, p) else y + r.randint(1, 200))
    pressed(rec, p)
    rec.i32(p + 0x8b0, pick([0, r.randint(1, 5)]))


GROUPS['m4-p3k1-k2-9388bf'] = (PB.plan_world(5), stopping(resume(0x9388bf, s_k2_9388bf), [0x938df1, 0x939057]), 0.5)
GROUPS['m4-p3k1-k2-939057'] = (PB.plan_world(7), resume(0x939057, s_k2_939057), 0.4)


# -- 009393a4: the play-on draw below (F+0x54 * 5 + 50) * 2 forced to the edge -----

SITE_93A4 = 0x9393d9
K2_FORCE = True


def s_k2_9393a4(rec, r, p, fr):
    pick = r.choice
    room_for_draws(rec, r)
    rec.i8(p + 0x8af, 0)
    fr.i32(0x38, r.randint(0, 0xbb7))
    fr.i8(0x5f, 1)
    fr.i32(0x54, pick([r.randint(0, 20) * 2, r.randint(0, 40)]))


def gen_k2_9393a4(rec, r):
    out = resume(0x9393a4, s_k2_9393a4)(rec, r)
    seen = trial(rec, out, [SITE_93A4])
    if SITE_93A4 in seen and r.random() < 0.8 and K2_FORCE:
        n, idx = seen[SITE_93A4]['arg0'], seen[SITE_93A4]['idx']
        if 0 < n < 40000 and idx >= 1:
            y = y_for(n + 2, 1)
            if y is not None and draw(y, n) == 0:
                set_draw(rec, idx, y)
    return out


GROUPS['m4-p3k1-k2-9393a4'] = (PB.plan_world(9), gen_k2_9393a4, 0.3)


# -- 009394b8: the pass's spread at F+0x90 exactly (the run's figure F+0x84 tuned);
# the target on the ball (no second heading: F+0xac stays) ----------------------

SITE_96E7 = 0x9396e7


def s_k2_9394b8(rec, r, p, fr):
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    s_9394b8(rec, r, p, fr)
    rec.i8(p + 0x8ad, 0)
    rec.i32(m + 0x15c, pick([0x7c, 0x60, 0x70, r.randint(0x60, 0x80)]))
    fr.i32(0x84, r.randint(-20, 40))
    if r.random() < 0.3:
        rec.i32(m + 0x160, mc.i32(m + 0x6d0))
        rec.i32(m + 0x164, mc.i32(m + 0x6d4))


def gen_k2_9394b8(rec, r):
    out = resume(0x9394b8, s_k2_9394b8)(rec, r)
    if r.random() < 0.8:
        fr, mc = Fr(rec), rec.mc
        p = out[-1][1]
        i32 = lambda v: v - (1 << 32) if v & 0x80000000 else v
        for _ in range(4):
            f84, c54 = fr.get(0x84), mc.i32(p + 0xc54)
            seen = trial(rec, out, [SITE_96E7])
            if SITE_96E7 not in seen:
                break
            s = seen[SITE_96E7]
            d = i32(s['ecx']) - i32(s['eax'])
            if d == 0:
                break
            got = int.from_bytes(s['frame'][0x84:0x88], 'little', signed=True)
            if got == f84:
                fr.i32(0x84, f84 + d)
            elif got == c54:
                rec.i32(p + 0xc54, c54 + d)
            else:
                break
    return out


GROUPS['m4-p3k1-k2-9394b8'] = (PB.plan_world(11), gen_k2_9394b8, 0.4)


# -- 0093d38b: the shot heading from the ball nudged (an offset ending in 5) -------

def s_k2_93d38b(rec, r, p, fr):
    mc, m = rec.mc, rec.w.match
    bx, by = mc.i32(m + 0x6d0), mc.i32(m + 0x6d4)
    fr.i32(0x24, bx + r.choice([1, -1]) * (10 * r.randint(0, 30) + 5))
    fr.i32(0x44, by + r.choice([1, -1]) * (10 * r.randint(1, 40) + r.choice([0, 1, 2, 3, 7, 8, 9])))
    fr.i32(0x64, r.choice([-1, r.randint(0, 359)]))


GROUPS['m4-p3k1-k2-93d38b'] = (PB.plan_world(13), stopping(resume(0x93d38b, s_k2_93d38b), [0x93d651]), 0.3)


def _i32(v):
    return v - (1 << 32) if v & 0x80000000 else v


def force_at(rec, out, site, pick_y):
    """Force the draw the call at site makes: pick_y(n) gives the tempered
    value from the call's first argument n (None leaves it)."""
    seen = trial(rec, out, [site])
    if site not in seen or seen[site]['idx'] < 1:
        return None
    y = pick_y(_i32(seen[site]['arg0']))
    if y is not None:
        set_draw(rec, seen[site]['idx'], y)
    return y


# -- 00939d32: the restart draw keyed on MATCH+0x42680 read whole (the byte below
# it set) ------------------------------------------------------------------------

def s_k2_939d32(rec, r, p, fr):
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    s_939d32(rec, r, p, fr)
    fr.i8(0x5e, 0)
    fr.i8(0x5f, pick([0, 1]))
    room_for_draws(rec, r)
    rec.i32(m + 0x42680, pick([0, 0, 0, 1]))
    rec.i8(m + 0x4267f, pick([0, 1, 0x80, 0xff]))
    rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) & ~0x900 | pick([0, 0, 0x800, 0x100]))
    rec.i32(m + 0x423d8, mc.i32(m + 0xb0) - r.randint(0, 0x90))


GROUPS['m4-p3k1-k2-939d32'] = (PB.plan_world(15), resume(0x939d32, s_k2_939d32), 0.3)


# -- 0093ab8c: the shot kind's tests at their edges (F+0x6c against the spread
# times the distance, the side figure c, F+0x30 at the sum exactly) ----------------

def s_k2_93ab8c(rec, r, p, fr):
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) & ~0x280)
    rec.i32(p + 0x8f4, 0)
    fr.i8(0x5e, 0)
    fr.i8(0x23, 0)
    fr.i8(0x22, pick([0, 1]))
    rec.i8(p + 0x8af, 0)
    rec.i8(p + 0x9c0, 0)
    rec.i32(p + 0x9bc, 0)
    fr.i32(0x1c, r.randint(10, 40))
    fr.i32(0xa8, pick([r.randint(100, 300), r.randint(0, 99)]))
    if r.random() < 0.5:
        # s0#320: F+0x30 below 6, F+0x6c 0, F+0x28 well below 0
        set_ver(rec, r, [0xd0, 0xdb, 0xe0])
        rec.i32(p + 0x48, mc.i32(p + 0x80) + pick([-1, 1]) * r.randint(40, 100))
        fr.i32(0x30, r.randint(0, 5))
        fr.i32(0x6c, 0)
        fr.i32(0x28, -r.randint(50, 100))
    else:
        # s20#318: F+0x30 at F+0x6c + c + F+0x28 + 40 exactly, c even
        set_ver(rec, r, [0xdc, 0xdd, 0xe0])
        dx = 2 * r.randint(0, 20)
        rec.i32(p + 0x48, mc.i32(p + 0x80) + pick([-1, 1]) * dx)
        c6c, f28 = r.randint(0, 30), r.randint(0, 30)
        fr.i32(0x6c, c6c)
        fr.i32(0x28, f28)
        fr.i32(0x30, c6c + (40 - dx) + f28 + 40 + pick([0, 0, 1, -1]))


GROUPS['m4-p3k1-k2-93ab8c'] = (PB.plan_world(17), resume(0x93ab8c, s_k2_93ab8c), 0.4)


# -- 0093afa1: the cross-shot's draw from 40 (the side player 40 from both posts,
# the draw forced to its lowest) ---------------------------------------------------

def s_k2_93afa1(rec, r, p, fr):
    mc = rec.mc
    pick = r.choice
    room_for_draws(rec, r)
    for o in (0x4a, 0x4b, 0x23):
        fr.i8(o, 0)
    rec.i8(p + 0x8af, 0)
    rec.i32(p + 0xba8, r.randint(30, 60))
    rec.i8(p + 0x818, 20)
    rec.i32(p + 0xba0, r.randint(20, 40))
    fr.i32(0x30, r.randint(0, 100))
    sp = side_of(rec, p)
    q = mc.u32(sp)
    if not q:
        q = pick(team_of(rec, p) or [0])
        rec.i32(sp, q)
    if q:
        gy = mc.i32(p + 0x78) if mc.u8(p + 0x5b) else 0
        rec.i32(q + 0x48, mc.i32(p + 0x80))
        rec.i32(q + 0x4c, gy + pick([0, 0, 0, 1, -1]))


def gen_k2_93afa1(rec, r):
    out = resume(0x93afa1, s_k2_93afa1)(rec, r)
    if r.random() < 0.8:
        force_at(rec, out, 0x93b0c9, lambda n: 0)
    return out


GROUPS['m4-p3k1-k2-93afa1'] = (PB.plan_world(19), gen_k2_93afa1, 0.3)


# -- 0093be90 / 0093c47b: the shot's pace F+0x34 at 599 and 499 (the hundredths
# draw forced); 0093c870: the aim 31 short of the middle; 0093cbcc: the roll below
# 45 at the edge of the figure --------------------------------------------------

def s_k2_93be90(rec, r, p, fr):
    room_for_draws(rec, r)
    fr.i32(0x28, r.randint(0, 33))
    fr.i32(0x24, rec.mc.i32(p + 0x80) + r.randint(-60, 60))


def gen_k2_93be90(rec, r):
    out = resume(0x93be90, s_k2_93be90)(rec, r)
    if r.random() < 0.8:
        # the call's argument a: the draw below (750 - a) * 100 plus a * 100 is 59950
        force_at(rec, out, 0x93bf5a, lambda a: y_for((750 - a) * 100, 59950 - a * 100 + r.choice([0, 0, 50, -50]))
                 if 0 < a <= 599 else None)
    return out


def s_k2_93c47b(rec, r, p, fr):
    room_for_draws(rec, r)
    fr.i32(0x28, r.choice([r.randint(-2, 4), r.randint(-10, 20)]))


def gen_k2_93c47b(rec, r):
    out = resume(0x93c47b, s_k2_93c47b)(rec, r)
    f28 = Fr(rec).get(0x28)
    h = 499 - 14 * (f28 + 10) + r.choice([0, 0, 1])
    if 300 <= h < 400 and r.random() < 0.8:
        force_at(rec, out, 0x93c52f, lambda a: y_for(10000, h * 100 - 30000 + 50))
    return out


def s_k2_93c870(rec, r, p, fr):
    fr.i32(0x30, r.randint(0, 400))
    rec.i16(p + 0x50, r.randint(0, 359))


def gen_k2_93c870(rec, r):
    out = resume(0x93c870, s_k2_93c870)(rec, r)
    if r.random() < 0.8:
        p = out[-1][1]
        seen = trial(rec, out, [0x93c8ab])
        if 0x93c8ab in seen:
            s = seen[0x93c8ab]
            d = _i32(s['ecx']) - 1 - _i32(s['edi']) + r.choice([0, 0, 1, -1])
            rec.i32(p + 0x48, rec.mc.i32(p + 0x48) + d)
    return out


def s_k2_93cbcc(rec, r, p, fr):
    room_for_draws(rec, r)
    set_ver(rec, r, [0xd0, 0xd9, 0xda, 0xdb])
    fr.reg('edi', rec.w.match)
    sp = side_of(rec, p)
    if not rec.mc.u32(sp):
        rec.i32(sp, r.choice(team_of(rec, p) or [0]))
    fr.i32(0x28, r.randint(21, 30))
    fr.i32(0x1c, r.randint(10, 25))
    rec.i32(p + 0x9bc, r.choice([300, 300, r.randint(-300, 300)]))


def gen_k2_93cbcc(rec, r):
    out = resume(0x93cbcc, s_k2_93cbcc)(rec, r)
    fr = Fr(rec)
    t = fr.get(0x28) + 2 * (10 - fr.get(0x1c))
    if 0 <= t < 44 and r.random() < 0.8:
        force_at(rec, out, 0x93cbdd, lambda n: y_for(45, t + 1))
    return out


GROUPS['m4-p3k1-k2-93be90'] = (PB.plan_world(21), gen_k2_93be90, 0.3)
GROUPS['m4-p3k1-k2-93c47b'] = (PB.plan_world(23), gen_k2_93c47b, 0.3)
GROUPS['m4-p3k1-k2-93c870'] = (PB.plan_world(25), gen_k2_93c870, 0.3)
GROUPS['m4-p3k1-k2-93cbcc'] = (PB.plan_world(27), gen_k2_93cbcc, 0.3)


# -- 00935694: the one-two with the wide mate +0xac8 at its edges (the turn past
# -180, a heading gap of 10, the nerve draw, the pitch's end and side, the
# fast-run end test at 300) ------------------------------------------------------

def s_k2_935694(rec, r, p, fr):
    mc = rec.mc
    pick = r.choice
    room_for_draws(rec, r)
    q = mc.u32(p + 0xac8)
    mates = team_of(rec, p)
    if not q and mates:
        q = pick(mates)
        rec.i32(p + 0xac8, q)
    rec.w.k2_case = None
    if not q:
        return
    pressed(rec, p)
    Lh = mc.i32(p + 0x78)
    rec.i32(p + 0x4c, r.randint(Lh // 3, 2 * Lh // 3))
    rec.i32(q + 0x48, mc.i32(p + 0x48) + r.randint(-150, 150))
    rec.i32(q + 0x4c, mc.i32(p + 0x4c) + r.randint(-150, 150))
    rec.i16(q + 0x50, heading_to(mc, q, mc.i32(p + 0x48), mc.i32(p + 0x4c)))
    fr.i32(0x40, r.randint(6, 40))
    k = r.choice([0, 1, 2, 2, 2, 3, 4, 5])
    rec.w.k2_case = k
    if k == 0:
        hq = heading_to(mc, p, mc.i32(q + 0x48), mc.i32(q + 0x4c))
        if hq <= 170:
            rec.i16(p + 0x50, hq + r.randint(181, 359 - hq) if hq < 178 else 359)
    elif k == 1:
        set_ver(rec, r, [0xc8, 0xd0, 0xd1])
        rec.i32(q + 0x348, mc.i32(p + 0x348) - 47)
    elif k == 2:
        # the pass point (30 off the mate) out of sight, the plain one (90
        # off) in it: the nerve draw's value reaches the stop
        set_ver(rec, r, [0xc8, 0xd0, 0xd1])
        rec.i32(p + 0xc54, pick([0, 0, 2, 2 * r.randint(0, 9)]))
        rec.i32(q + 0x348, mc.i32(p + 0x348))
        rec.i32(q + 0x48, mc.i32(p + 0x48))
        rec.i32(q + 0x4c, mc.i32(p + 0x4c) + pick([1, -1]) * r.randint(100, 150))
        for o, v in ((0xc4c, 0), (0xc50, 20), (0xbd0, 20)):
            rec.i32(p + o, v)
        if r.random() < 0.7:
            # both points off a narrow pitch: no drive figure overwrites the draw
            rec.i32(p + 0x7c, r.randint(0, 9))
        hq = heading_to(mc, p, mc.i32(q + 0x48), mc.i32(q + 0x4c))
        rec.i16(p + 0x50, (hq + pick([70, -70, 60, -60, 80, -80])) % 360)
    elif k == 4:
        fr.i32(0x40, r.randint(0, 5))
    elif k == 5:
        fr.i8(0x21, 1)
        rec.i8(p + 0x882, mc.u8(p + 0x882) | 0x20)
        y = near_own_y(mc, p, 301, True)
        rec.i32(p + 0x4c, y)
        rec.i32(q + 0x4c, y + pick([1, -1]) * r.randint(0, 150))


def gen_k2_935694(rec, r):
    out = resume(0x935694, s_k2_935694)(rec, r)
    fr, mc = Fr(rec), rec.mc
    p = out[-1][1]
    k = getattr(rec.w, 'k2_case', None)
    rec.w.k2_case = None
    rec.i32(rec.w.dump + 0xfc, 0)
    if k == 0:
        seen = trial(rec, out, [0x93577d])
        if 0x93577d in seen:
            s = seen[0x93577d]
            rec.i32(p + 0xc50, mc.i32(p + 0xc4c) + _i32(s['eax']) + r.choice([0, 0, 1]))
    elif k == 2:
        force_at(rec, out, 0x9358ec, lambda n: y_for(n + 1, n) if 0 < n < 40 else None)
    elif k == 3:
        seen = trial(rec, out, [0x935912])
        if 0x935912 in seen:
            y = _i32(seen[0x935912]['ebx'])
            if y & 1:
                rec.i32(p + 0x78, y + 19)
    elif k == 4:
        seen = trial(rec, out, [0x935a4d])
        if 0x935a4d in seen:
            x = _i32(seen[0x935a4d]['eax'])
            if x & 1:
                rec.i32(p + 0x7c, x + 9)
    add_stops(rec, [0x935af4, 0x935ab0])
    return out


GROUPS['m4-p3k1-k2-935694'] = (PB.plan_world(29), gen_k2_935694, 0.8)
