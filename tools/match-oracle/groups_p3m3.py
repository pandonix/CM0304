"""P3-M3 fixture groups: the M5 batch (the match's outer layer) on cm0304.exe
4.1.5, continuing groups_p3m2.py.

Part 1 closes the verification gaps of P3-M2's ports (outer-mid.js) and of
0095d4a0 (player-upkeep.js): a random logger set on the MATCH (a human
manager's match has one, MATCH::start makes it), the chaser's ball path end
far away or behind his arrival, and a moving ball the squad looks ahead to.
Part 2 adds the new ports (outer-flow.js).
Part 5 (P3-M8) aims cases of 008e0f80 at single compares (m4-p3m3-actaim,
m4-p3m3-actnoise); part 6 covers 008d3900 and the STRING functions it
reaches (outer-strings.js; m4-p3m3-mgr, m4-p3m3-str*). The CRT's
_vsnprintf is machine.CRT's (P3-H1).

  groups_p3m3.py samples [fn415 ...]          real samples -> fixtures m4-p3m3-real-*
  groups_p3m3.py cover <fn415> [n] [prefix,...]  branch-direction coverage (union of the groups)
"""
import collections
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p2l as L                                # noqa: E402
import groups_p3m1 as M1                              # noqa: E402
import groups_p3m2 as M2                              # noqa: E402

P_ = M1.P_
# 4.1.5 -> 4.1.0 (closure-4.1.5.tsv a410), size, return kind
FNS = {
    0x0095dc60: (0x00951930, 197, None),
    0x008da2f0: (0x008cfbe0, 2243, None),
    0x008cec10: (0x008c46c0, 3987, None),
    0x008e0f80: (0x008d59c0, 5163, 'u8'),
    # P3-M8: 008d3900 and its STRING subtree (0097c910 and 0097b580 have no
    # partner in the address map: named by their own address)
    0x008d3900: (0x008c9240, 1089, None),
    0x0097ef40: (0x00971370, 90, 'u32'),
    0x0097d840: (0x0096fd50, 88, None),
    0x0097cf80: (0x0096f4a0, 61, None),
    0x0097d810: (0x0096fd20, 46, 'u32'),
    0x0097cb50: (0x0096f170, 96, 'u32'),
    0x0097ac50: (0x0096d930, 90, 'u32'),
    0x0097c910: (0x0097c910, 116, 'u32'),
    0x0097b580: (0x0097b580, 191, 'u32'),
    0x00401290: (0x00401280, 79, None),
}
RETURNS = dict(M2.RETURNS)
for _f, (_a, _n, _k) in FNS.items():
    RETURNS[_a] = _k
ALL_FNS = dict(M1.FNS)
ALL_FNS.update(M2.FNS)
ALL_FNS.update(FNS)

# The random logger MATCH::start makes when a manager is human (+0x878 bit 0):
# a T_STEP_ARRAY of ints (vtable 00be8d68, +4 storage, +8 count, +0xc
# capacity) that every logged draw is appended to.
LOG_VT = 0x00be8d68


def F(fn415):
    a = ALL_FNS[fn415][0]
    if a == fn415:
        oracle_lib._MAP.setdefault(a, a)
    return a


def set_logger(rec, r, p=0.5):
    """Puts a logger on the MATCH (with probability p): the world's spare
    buffer (0x400 bytes) as the step array, room for 0xfc entries, a few
    already used."""
    if not P_(r, p):
        return
    w, m = rec.w, rec.w.match
    buf = w.buf
    rec.i32(buf, LOG_VT)
    rec.i32(buf + 4, buf + 0x10)
    rec.i32(buf + 8, r.choice([0, 0, 1, r.randint(0, 40)]))
    rec.i32(buf + 0xc, 0xfc)
    rec.i32(m + 0x427a8, buf)


# -- part 1: P3-M2's ports ----------------------------------------------------------------

def gen_talk_log(fn415):
    base = M2.gen_talk(fn415)

    def gen(rec, r):
        calls = base(rec, r)
        set_logger(rec, r, 0.7)
        return calls
    gen.__name__ = f'gen_talk_log_{fn415:08x}'
    return gen


def gen_chaser_m3(rec, r):
    """008cff50 (P3-M2's gen_chaser) with: a logger now and then; before
    phase 0xcc, the ball's path end (+8) far ahead (0x800000 and up, its
    bounce +0x3ef8 cutting the interception walk short), so a read of the
    end one byte off shows; or the end just ahead with the players facing
    away, so a chaser may arrive after it."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    calls = M2.gen_chaser(rec, r)
    fn, ecx, args = calls[0]
    set_logger(rec, r, 0.3)
    tick = mc.i32(m + 0xb0)
    ball = mc.u32(m + 0x68)
    k = r.random()
    if k < 0.35:
        rec.i16(m + 6, pick([0xcb, 0xca, 0xc9, 0xcb]))
        rec.i32(ball + 8, pick([0x00800000, 0x00ffffff, 0x00c00000 + r.randint(0, 0xffff)]))
        rec.i32(ball + 0x3ef8, tick + pick([2, 3, 5, 10, 20, 40]))
        args = [1]
    elif k < 0.7:
        rec.i16(m + 6, pick([0xcb, 0xca, 0xc9, 0xcb]))
        rec.i32(ball + 8, tick + pick([0, 1, 1, 2, 2, 3, 4, 6]))
        rec.i32(ball + 0x3ef8, pick([-1, -1, tick + pick([1, 2, 3])]))
        for t in rec.w.teams:
            for q in M1.squad(mc, t):
                if P_(r, 0.6):
                    rec.i16(q + 0x42, r.randint(0, 359))
                if P_(r, 0.3):
                    rec.i32(q + 0x34, tick + pick([-1, 0, 1, 3, 10]))
        args = [1]
    return [(fn, ecx, args)]


def gen_squad_upkeep_moving(rec, r):
    """0095d4a0 with the ball moving on its own (no holder, no winner): its
    path entries for tick+7, +8 and +9 put the ball's y on alternate sides of
    a player on the pitch, the path end (+0xc) around tick+8, so the y the
    squad looks to (and with it the players' +0x9ba) depends on which of the
    three ticks is read; the tick is even half the time ((tick+8)|1 reads
    tick+9 then)."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    calls = M2.gen_squad_upkeep_edges(rec, r)
    t = calls[0][1]
    ball = mc.u32(m + 0x68)
    tick = mc.i32(m + 0xb0)
    if P_(r, 0.5) and tick & 1:
        tick += 1
        rec.i32(m + 0xb0, tick)
    rec.i32(m + 0x423f8, 0)
    if P_(r, 0.8):
        rec.i32(m + 0x42408, 0)
    first = mc.i32(ball + 4)
    if not (tick + 9 - 999 <= first <= tick + 7):
        first = tick - r.randint(0, 20)
        rec.i32(ball + 4, first)
    rec.i32(ball + 8, tick + pick([12, 20, 30, 9, 10]))
    rec.i32(ball + 0x3f20, mc.i32(ball + 8) - pick([1, 5, 100]))
    rec.i32(ball + 0xc, tick + pick([8, 9, 9, 10, 20, 7, 6]))
    on = [q for q in M1.squad(mc, t) if mc.u8(q + 0x8a6) == 1] or M1.squad(mc, t)
    py = mc.i32(pick(on) + 0x4c) if on else r.randint(0, 1000)
    d = pick([1, 2, 5, 50, 500, 2000])
    s = pick([1, -1])
    pat = pick([(-s, s, -s), (s, -s, s), (-s, s, s), (s, s, -s), (s, -s, -s)])
    for j, sg in zip((7, 8, 9), pat):
        e = ball + 0x58 + 16 * (tick + j - first)
        rec.i32(e + 4, py + sg * d * pick([1, 1, 2]))
    return calls


# -- part 2: new ports ----------------------------------------------------------------------

def gen_walk_off(rec, r):
    """0095dc60: the MATCH byte +8 set now and then, players on and off the
    pitch, their +0xb20 non-zero, MATCH +0xbc around the arrival ticks, odd
    and negative pitch lengths (the half is rounded toward 0)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    t = M1.team_of(rec, r)
    rec.i8(m + 8, pick([0, 0, 0, 0, 1, 0x80]))
    rec.i8(m + 7, r.randint(0, 255))
    rec.i8(m + 9, r.randint(0, 255))
    M1.shake_pitch(rec, r, t, 0.3)
    tick = mc.i32(m + 0xb0)
    for q in M1.squad(mc, t):
        rec.i8(q + 0xb20, pick([0, 1, 0xff, r.randint(0, 255)]))
        rec.i8(q + 0xb1f, r.randint(0, 255))
        rec.i8(q + 0xb21, r.randint(0, 255))
        if P_(r, 0.3):
            rec.i32(q + 0xb4, mc.i32(q + 0xb8) + pick([0, 100000, 600000, 1000000]))
    rec.i32(m + 0xbc, pick([0, -1, tick, tick + 100, tick + 300, tick + 1000, 0x7fffffff]))
    pitch = mc.u32(m + 0x7c)
    if P_(r, 0.3):
        n = mc.i32(pitch + 8)
        rec.i32(pitch + 8, pick([n + 1, n - 1, -n - 1, 1, -1, 0, 3]))
    rec.p2l2_mask = M1.squad(mc, t)
    return M1.draws(rec, r, (F(0x0095dc60), t, []), 2)


HIST_BYTES, HIST_REC = 0x10680, 0x1c


def zeroed_padding(data):
    """data (whole history records) with the padding bytes (+9..+0xb,
    +0x12..+0x13 of each record) zeroed."""
    b = bytearray(data)
    for o in range(0, len(b) - HIST_REC + 1, HIST_REC):
        b[o + 9:o + 12] = b'\0\0\0'
        b[o + 0x12:o + 0x14] = b'\0\0'
    return bytes(b)


def treat_persons(mc, m):
    out = []
    for t in (mc.u32(m + 0x88), mc.u32(m + 0x8c)):
        out += M1.squad(mc, t)
        if mc.u32(t + 0x448):
            out.append(mc.u32(t + 0x448))
    for o in (0x70, 0x74, 0x78, 0x7c, 0x80, 0x84):
        if mc.u32(m + o):
            out.append(mc.u32(m + o))
    return out


class TreatSnap(M1.EvSnapM5):
    """EvSnapM5 with the history padding of every person zeroed. 008da2f0
    plans paths (the original leaves stack bytes in the padding, which the
    fixtures mask) and then copies whole records forward (008c5f10), so the
    port copies the padding it finds: with zero padding everywhere the
    copies equal what the masked comparison expects."""

    def build(self):
        super().build()
        mc = self.mc
        for q in treat_persons(mc, self.match):
            h = mc.u32(q + 0x14)
            n = HIST_BYTES
            while h and n > 0:
                try:
                    mc.write(h, zeroed_padding(mc.read(h, n)))
                    break
                except Exception:           # a history cut short by the end of the heap
                    n -= 0x1000


def treat_snap(fn415, k, events=True):
    return type(f'TreatSnap_{fn415:08x}_{k}', (TreatSnap,), {'FN': fn415, 'K': k})


def physios(w):
    mc = w.mc
    return [q for q in (mc.u32(t + 0x448) for t in w.teams) if q]


def gen_treat(rec, r):
    """008da2f0: one to three players of either squad down (+0x8a6 = 4),
    handled or not (+0x8a8), of every kind +0x8a7 (and out of range); MATCH
    +0x42798 set or not; for the treatment on the pitch (kind 3) the player
    on, near and off his touchline y (+0x84, 30 either way), across the
    centre band (140 either side), the physio's bench spot (+0x1c / +0x20)
    off either side and the player's end y beyond either end; the physio
    nudge globals 00d8a648 / 00d8a64c now and then; a logger now and then."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    set_logger(rec, r, 0.25)
    rec.i32(m + 0x42798, pick([0, 0, r.choice(w.players)]))
    rec.i32(m + 0x1f8, r.getrandbits(32))
    rec.i32(m + 0x10c, r.getrandbits(16))
    if P_(r, 0.15):
        rec.i32(0x00d8a648, r.randint(-30, 30))
        rec.i32(0x00d8a64c, r.randint(-30, 30))
    cx = mc.i32(mc.u32(m + 0x7c) + 0x10)
    sq = [q for t in w.teams for q in M1.squad(mc, t)]
    down = r.sample(sq, min(len(sq), pick([1, 1, 1, 2, 3])))
    for q in down:
        rec.i8(q + 0x8a6, pick([4, 4, 4, 4, 1, 3, 5]))
        rec.i8(q + 0x8a8, pick([0, 0, 0, 0, 1]))
        kind = pick([0, 1, 2, 3, 3, 3, 4, 5, -1, 0x7f])
        rec.i8(q + 0x8a7, kind)
        if kind == 3 or P_(r, 0.2):
            ln, wd = mc.i32(q + 0x78), mc.i32(q + 0x7c)
            c84 = mc.i32(q + 0x84)
            rec.i32(q + 0x4c, pick([c84 + d for d in (-31, -30, -29, -1, 0, 1, 29, 30, 31)] + [r.randint(0, max(1, ln))]))
            rec.i32(q + 0x48, pick([cx + d for d in (-141, -140, -139, -1, 0, 1, 139, 140, 141)] + [r.randint(0, max(1, wd))]))
            ph = mc.u32(mc.u32(q + 0x6c) + 0x448)
            if ph:
                x = mc.i32(q + 0x48)
                rec.i32(ph + 0x1c, pick([-50, -1, 0, wd, wd + 1, wd + 50, x - 1, x + 1, r.randint(-100, wd + 100)]))
                rec.i32(ph + 0x20, pick([-50, -1, 0, ln, ln + 1, r.randint(-100, ln + 100), mc.i32(q + 0x78) + 20]))
            if P_(r, 0.3):
                rec.i32(q + 0x80, pick([0, 50, 100, 300, r.randint(-100, 500)]))
            if P_(r, 0.2):
                rec.i32(q + 0x84, pick([0, -1, ln, ln + 1]))
    if P_(r, 0.3):
        # one stretcher bearer far off, so either may arrive last
        q = mc.u32(m + pick([0x80, 0x84]))
        h = mc.u32(q + 0x14) if q else 0
        if h:
            fx, fy = pick([(-600, -600), (3000, 3000), (-300, 2000)])
            i = mc.i32(m + 0xb0) - mc.i32(q + 0x24)
            for o, v in ((0x48, fx), (0x4c, fy), (0x38, fx), (0x3c, fy)):
                rec.i32(q + o, v)
            if 0 <= i < HIST_BYTES // HIST_REC:
                rec.i32(h + i * HIST_REC, fx)
                rec.i32(h + i * HIST_REC + 4, fy)
    if P_(r, 0.05):
        rec.i8(pick(w.teams) + 0x528, 0)
    if P_(r, 0.5):
        # the path cost scale (008c6ef0 multiplies the speed by it)
        rec.i32(m + 0xa0f44, pick([3000, 10000, 100000, r.randint(0, 200000)]))
    for q in down:
        if mc.i8(q + 0x8a7) != 3 or not P_(r, 0.6):
            continue
        # kind 3 on its edges: the pitch length odd or even, the player and
        # the physio's bench on the side lines, the physio's distance on the
        # +0x80 + 100 bound, the player at an end
        ln, wd = mc.i32(q + 0x78), mc.i32(q + 0x7c)
        ln = ln + pick([0, 1])
        rec.i32(q + 0x78, ln)
        ph = mc.u32(mc.u32(q + 0x6c) + 0x448)
        k = r.random()
        if k < 0.4:
            rec.i32(q + 0x48, pick([-1, 0, 1, wd - 1, wd, wd + 1]))
            if ph:
                rec.i32(ph + 0x1c, pick([-1, 0, 1, wd - 1, wd, wd + 1]))
        elif k < 0.7 and ph:
            c84 = mc.i32(q + 0x84)
            rec.i32(q + 0x4c, c84 + r.randint(-29, 29))
            x = mc.i32(q + 0x48)
            j = r.random()
            if j < 0.2:
                # a far bench x (2^23 and up: only its top byte is negative
                # one byte off) and a bound of 0 or 1 (+0x80 = -100 / -99)
                rec.i32(ph + 0x1c, pick([0x800000, 0x80000000 - 1, 0x00ff0000]))
            elif j < 0.35:
                rec.i32(q + 0x80, pick([-100, -99]))
                rec.i32(ph + 0x1c, x + pick([1, -1, 0, 2]))
            else:
                bound = mc.i32(q + 0x80) + 100 + pick([-1, 0, 1])
                rec.i32(ph + 0x1c, x + pick([bound, -bound]))
        else:
            # the draw of -100..99 added to y lands on an end or on the
            # physio's bench y when it is at either extreme (boundary draws)
            y = pick([0, ln, 1, ln - 1, ln + 100, ln - 99, 100, -99])
            rec.i32(q + 0x4c, y)
            rec.i32(q + 0x84, y + r.randint(-29, 29))
            if ph:
                rec.i32(ph + 0x20, y + pick([-100, 99, r.randint(-100, 100)]))
    rec.p2l2_mask = list(sq) + physios(w) + [q for q in (mc.u32(m + 0x80), mc.u32(m + 0x84)) if q] + list(w.officials)
    return M1.draws(rec, r, (F(0x008da2f0), m, []), 2)


# -- part 3 (P3-M5): the contests of 008cec10 ------------------------------------------------

# Action states on and around every edge of the families the contests use
# (outer-duels.js), the beaten states, and a common real one (0x192).
CONTEST_EDGES = [
    0x63, 0x64, 0x65, 0x66, 0x72, 0x73, 0x74, 0x7d, 0x7e, 0xc7, 0xc8, 0xcb, 0xcc, 0xcd,
    0xce, 0xcf, 0xd3, 0xd4, 0xd6, 0xd7, 0x12b, 0x12c, 0x13c, 0x13d,
    0x1f3, 0x1f4, 0x1f5, 0x1ff, 0x200, 0x2bb, 0x2bc, 0x2c4, 0x2c5,
    0x31f, 0x320, 0x321, 0x322, 0x323, 0x324, 0x325, 0x326, 0x327,
    0x383, 0x384, 0x385, 0x386, 0x387, 0x3e7, 0x3e8, 0x3e9,
    0x25a, 0x25b, 0x25c, 0x25d, 0x192, 0, -1,
]
# one state of each family, for cases built around a pair
CONTEST_FAMILIES = [
    [0x64, 0x70, 0x7d, 0xc8, 0xce, 0xd6, 0x12c, 0x13c, 0x100],
    [0x1f4, 0x1f5, 0x1fa, 0x1ff], [0x2bc, 0x2c0, 0x2c4], [0x320, 0x324, 0x325],
    [0x321, 0x322, 0x323], [0x326, 0x384, 0x385, 0x386], [0x3e8],
]


def contest_state(r):
    k = r.random()
    if k < 0.55:
        return r.choice(CONTEST_EDGES)
    if k < 0.85:
        return r.choice(r.choice(CONTEST_FAMILIES))
    return r.choice([r.randint(0x60, 0xd8), r.randint(0x12a, 0x13e), r.randint(0x2ba, 0x328),
                     r.randint(0x382, 0x3ea), r.randint(-5, 0x1000)])


def gen_contest(rec, r):
    """008cec10: the contest list MATCH +0x426a0 (count +0x42768) filled
    with players of both squads (now and then a gap, the same player twice,
    or a count of 0, 1 or a negative byte); their states on the family
    edges, strengths +0x8c8 small and tied, negative or zero, the +0x8a1
    byte, the shirt marks +0x8df / +0x8e0 free (0xff) or used; the engine
    version +6 at 0xcb / 0xcc / 0xcd (the 0x320 family's gate) or as it
    is."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    k = r.random()
    if k < 0.04:
        n = pick([0, 1, -1, -0x80])
    elif k < 0.6:
        n = pick([2, 2, 3, 3, 4])
    else:
        n = r.randint(5, 14)
    rec.i8(m + 0x42768, n)
    rec.i32(m + 0x423e4, pick([0, r.getrandbits(32)]))
    if P_(r, 0.6):
        rec.i16(m + 6, pick([0xcb, 0xcc, 0xcd]))
    pool = list(w.players)
    tie = pick([0, 1, 5, 100, r.randint(-50, 700)])
    lst = []
    for i in range(max(0, n)):
        if lst and P_(r, 0.05):
            p = pick(lst)
        elif P_(r, 0.04):
            p = 0
        else:
            p = pick(pool)
        lst.append(p)
        rec.i32(m + 0x426a0 + 4 * i, p)
    for p in {q for q in lst if q}:
        rec.i32(p + 0x8cc, contest_state(r))
        v = r.random()
        if v < 0.3:
            s = tie
        elif v < 0.5:
            s = tie + pick([-1, 1])
        else:
            s = pick([0, -1, 1, -100, 50, r.randint(-1000, 1000), r.randint(-2 ** 31, 2 ** 31 - 1)])
        rec.i32(p + 0x8c8, s)
        rec.i8(p + 0x8a1, pick([0, 0, 1, 0xff, r.randint(0, 255)]))
        rec.i8(p + 0x8df, pick([0xff, 0xff, 0, r.randint(0, 255)]))
        rec.i8(p + 0x8e0, pick([0xff, 0xff, 0, r.randint(0, 255)]))
        rec.i8(p + 0x830, r.randint(0, 255))
        if P_(r, 0.1):
            # the other team's pointer, or a third one
            rec.i32(p + 0x6c, pick(list(w.teams) + [r.getrandbits(32)]))
    return [(F(0x008cec10), m, [])]


# -- part 4 (P3-M5): the actor pass of 008e0f80 -----------------------------------------------

RUN_ACTS = [0x1c4, 0x19e, 0x19f, 0x190, 0x191]
NEAR_ACTS = [0x192, 0x1ad, 0x1ae, 0x1af, 0x1b0, 0x194, 0x195]
SET_ACTS = [0x197, 0x199, 0x1a6, 0x643, 0x70e]
ACTOR_ACTS = RUN_ACTS + NEAR_ACTS + SET_ACTS + [0x1de, 0x1df, 0x1c2, 0x1c3, 0x1c3, 0x1a9, 0x3eb, 0x193, 0x1c5, 0x18f]


def gen_actors(rec, r):
    """008e0f80: the MATCH's state around the ball (the holders +0x42408 /
    +0x42410 / +0x42414 / +0x42420, the ball's due tick +4 against +0xc0,
    +0x6c8 bit 9, +0x118 / +0x1a0 kinds, +0x1ec, +0xe8, +0xc8, the engine
    version at 0xd0..0xd3, the waiting player +0x423f8 on a tick of either
    remainder mod 6) and, for a few players of both squads, the fields the
    rules read: down/on (+0x8a6/+0x8a7), the action +0x8f4 from every set
    the rules name, arrival ticks (+0x34, +0x24, +0x8f8, +0x8fc, +0x940,
    +0x9c8, +0x8d0, +0xabc) around now, the flag words +0x882, the bytes
    +0x8a1 / +0x8a2 / +0x9cc / +0x9cd, small draw ranges (+0xb8c..+0xbe4)
    so the drawn rules go both ways; the argument byte 0 or 1."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    set_logger(rec, r, 0.3)
    ball = mc.u32(m + 0x68)
    tick = mc.i32(m + 0xb0)
    sq = [q for t in w.teams for q in M1.squad(mc, t)]
    if P_(r, 0.5):
        tick += r.randint(0, 5)
        rec.i32(m + 0xb0, tick)
    if P_(r, 0.25):
        k = pick(sq)
        rec.i32(m + 0x423f8, k)
        rec.i32(k + 0x8f4, pick([0x1c2, 0x1c3, 0x1c2, 0x1c3, 0x1c4]))
        rec.i32(k + 0x34, tick + pick([-1, 0, 1, 5]))
    elif P_(r, 0.3):
        rec.i32(m + 0x423f8, 0)
    if P_(r, 0.6):
        rec.i16(m + 6, pick([0xd0, 0xd1, 0xd2, 0xd3]))
    if P_(r, 0.6):
        rec.i32(m + 0xc0, mc.i32(ball + 4) + pick([0, 0, 0, 1, -1]))
    if P_(r, 0.5):
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) ^ 0x200)
    persons = list(sq)
    for o in (0x42408, 0x42410, 0x42414, 0x42420, 0x423dc):
        if P_(r, 0.5):
            rec.i32(m + o, pick(persons + [0, 0]))
    for o in (0x42408, 0x42420):
        q = mc.u32(m + o)
        if q and P_(r, 0.4):
            # in a ball-winning action (008fc2c0)
            rec.i32(q + 0x8f4, pick([0xcd, 0xd2, 0xc8, 0xc9, 0xd6]))
    if P_(r, 0.4):
        rec.i32(ball + 0x3f10, pick([0x137, 0x138, 0x139, 0x13a, 0x13b, 0x13c]))
    if P_(r, 0.5):
        rec.i32(m + 0x1ec, pick([-1, -2, 0, tick - 1, tick, tick + 1, tick + 2]))
    if P_(r, 0.5):
        rec.i32(m + 0x423e0, pick([-1, -2, tick, tick + 1, tick + 2]))
    if P_(r, 0.5):
        rec.i32(m + 0x118, pick([0x72, 0x69, 0x6a, 0x75, 0x76, 0x77, 0x71, 0x78]))
    if P_(r, 0.5):
        rec.i32(m + 0x1a0, pick([0x137, 0x138, 0x139, 0x13a, 0x13b, 0x12f, 0x12f, 0x130]))
        rec.i32(m + 0x1c0, r.randint(0, 10))
    if P_(r, 0.4):
        rec.i8(m + 0x145, pick([0, 1]))
    off = mc.u32(m + 0x78)
    if off and P_(r, 0.4):
        rec.i32(off + 0x88, pick([0, 0, 1]))
    if P_(r, 0.5):
        rec.i32(ball + 0x3ef0, pick([0, mc.u32(pick(sq) + 0x70), mc.u32(pick(sq) + 0x6c)]))
    if P_(r, 0.4):
        rec.i32(ball + 0x3f20, mc.i32(ball + 8) + pick([-1, 0, 1]))
    if P_(r, 0.5):
        rec.i32(m + 0xe8, tick + pick([-1, -1, 0, 1, -5]))
    if P_(r, 0.5):
        rec.i32(m + 0xc8, pick([0, 0, 1]))
    if P_(r, 0.4):
        rec.i32(m + 0x42680, pick([0, 1]))
    if P_(r, 0.5):
        q = pick(sq)
        d = pick([0, 10, 30, 31, 33, 34, 40, 49, 50, 51, 60, 66, 67, 75, 99, 100, 101, 149, 150, 151, 199,
                  200, 201, 299, 300, 301, 500])
        rec.i32(m + 0x6d0, mc.i32(q + 0x48) + d)
        rec.i32(m + 0x6d4, mc.i32(q + 0x4c))
    elif P_(r, 0.3):
        ln = mc.i32(sq[0] + 0x78)
        rec.i32(m + 0x6d4, pick([10, 200, 299, 300, 301, 449, 450, 451, ln - 300, ln - 450, ln - 10]))
    near = lambda: tick + pick([-41, -40, -39, -9, -8, -7, -2, -1, 0, 1, 2, 3, 4, 8, 16, 20, 40])
    for q in r.sample(sq, min(len(sq), pick([1, 2, 3, 4, 6, len(sq)]))):
        if P_(r, 0.2):
            rec.i8(q + 0x8a6, pick([4, 4, 0, 2, 1]))
            rec.i8(q + 0x8a7, pick([0, 0, 1]))
            rec.i32(q + 0x9c8, tick - pick([0, 1, 100, 479, 480, 481, 1000]))
        if P_(r, 0.7):
            rec.i32(q + 0x8f4, pick(ACTOR_ACTS))
        for o in (0x34, 0x24, 0x8f8, 0x8fc, 0x940, 0x9c8, 0x8d0, 0xabc, 0x8d4):
            if P_(r, 0.3):
                rec.i32(q + o, near())
        if P_(r, 0.5):
            rec.i16(q + 0x882, (mc.u16(q + 0x882) & ~0x747) | r.choice([0, 1, 2, 4, 6, 7, 0x41, 0x140, 0x46]))
        for o in (0x8a1, 0x8a2, 0x9cc, 0x9cd, 0x5b):
            if P_(r, 0.25):
                rec.i8(q + o, pick([0, 0, 1]))
        if P_(r, 0.2):
            rec.i32(q + 0x894, pick([0, 1]))
        if P_(r, 0.15):
            rec.i32(q + 0x8cc, 2000)
        for o in (0xb8c, 0xb90, 0xb94, 0xb9c, 0xbe4, 0xbd0, 0xbbc):
            if P_(r, 0.3):
                rec.i32(q + o, pick([-2, -1, 0, 1, 3, 8, 13, 20]))
        if P_(r, 0.3):
            rec.i32(q + 0x64, pick([99, 100, 101, 200]))
        if P_(r, 0.3):
            rec.i32(q + 0xaf8, pick([0, 1]))
        if P_(r, 0.3):
            a = pick(sq + [0])
            rec.i32(q + 0xaac, a)
            if a:
                rec.i32(a + 0xac0, pick([0, 1, 2]))
                rec.i32(a + 0x24, near())
        if P_(r, 0.2):
            rec.i32(q + 0xaa8, pick([mc.u32(m + 0x42408), pick(sq)]))
        if P_(r, 0.2):
            rec.i32(q + 0x3c, mc.i32(ball + 0x34) + pick([-1, 0, 1]))
    k = r.random()
    if k < 0.12:
        # the assist credit: nobody credited yet, the official's +0x88 clear,
        # the ball's +0x3ef0 clear or a team's
        rec.i32(m + 0x42414, 0)
        if off:
            rec.i32(off + 0x88, pick([0, 0, 0, 1]))
        rec.i32(ball + 0x3ef0, pick([0, 0, mc.u32(pick(sq) + 0x70)]))
        rec.i32(m + 0xc0, mc.i32(ball + 4))
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x200)
        rec.i8(m + 0x145, pick([0, 1, 1]))
        for q in r.sample(sq, 3):
            rec.i16(q + 0x882, mc.u16(q + 0x882) | 1)
            if P_(r, 0.2):
                # no opponent team (+0x70): with the ball's +0x3ef0 clear the
                # credit takes its kind-4 form
                rec.i32(q + 0x70, 0)
                rec.i32(ball + 0x3ef0, 0)
    elif k < 0.2:
        # nearly everybody off the pitch: one or two players left, one of
        # them waiting with +0x8a1 (listed alone, or with one other)
        keep = r.sample(sq, pick([1, 1, 2]))
        for q in sq:
            if q not in keep:
                rec.i8(q + 0x8a6, 0)
        q = keep[0]
        rec.i8(q + 0x8a6, 1)
        rec.i8(q + 0x8a1, 1)
        rec.i8(q + 0x9cc, 0)
        rec.i8(q + 0x9cd, 0)
        rec.i32(q + 0x9c8, tick + pick([1, 5]))
        rec.i32(q + 0x8f4, pick([0x192, 0x1c2, 0x1c4, 0x197]))
        rec.i16(q + 0x882, mc.u16(q + 0x882) & ~1)
        rec.i32(m + 0x423f8, 0)
        rec.i32(m + 0x42420, 0)
    elif k < 0.23:
        rec.i8(pick(w.teams) + 0x528, 0)
    elif k < 0.33:
        # a player at his own keeper's spot (in his own box) with the
        # MATCH's point 31..70 away, still arriving: the distance rule
        # against a third of the limit
        q = pick(sq)
        kp = mc.u32(mc.u32(q + 0x6c) + 0x52c)
        if kp and kp != q:
            x, y = mc.i32(kp + 0x48) + pick([0, 5, -5]), mc.i32(kp + 0x4c) + pick([0, 5, -5])
            rec.i32(q + 0x48, x)
            rec.i32(q + 0x4c, y)
            rec.i32(m + 0x6d0, x + pick([31, 33, 34, 40, 50, 51, 66, 67, 70]))
            rec.i32(m + 0x6d4, y)
            rec.i32(q + 0x34, tick - pick([1, 5]))
            rec.i32(q + 0x940, tick + pick([5, 20]))
            rec.i16(q + 0x882, mc.u16(q + 0x882) & ~1)
            for o in (0x8a1, 0x8a2, 0x9cd):
                rec.i8(q + o, 0)
            rec.i32(m + 0xc8, 0)
    rec.p2l2_mask = list(sq)
    return M1.draws(rec, r, (F(0x008e0f80), m, [pick([0, 0, 0, 1])]), 2)


# -- part 5 (P3-M8): aimed cases for 008e0f80 ---------------------------------------------------
#
# Each scenario puts one player (the first of the first squad, so no other
# player's draws come before his) on a path to one compare of the original
# and places the compared values exactly on its threshold: draws through
# their state cells (the draw just before a probed address is the one the
# compare uses), positions by moving the point compared against until the
# original's own distance lands on the target. The probes run the call in
# the original without recording it (as groups_p2l.probe_draws).

RND_ST = L.MATCH_RANDOM + 4
HOLD_RULE = [0xcd, 0xd2, 0xc8, 0xc9, 0xd6]           # winning-ball actions (008fc2c0)


class Aim:
    def __init__(self, rec, r):
        self.rec, self.r, self.mc, self.w = rec, r, rec.mc, rec.w
        self.m = m = rec.w.match
        self.st = m + RND_ST
        self.hold = 0
        self.sq0 = M1.squad(self.mc, self.w.teams[0])
        self.sq1 = M1.squad(self.mc, self.w.teams[1])
        set_logger(rec, r, 0.2)
        if P_(r, 0.5):
            rec.i32(m + 0xb0, self.mc.i32(m + 0xb0) + r.randint(0, 5))
        self.t = self.mc.i32(m + 0xb0)
        # no twist within the call
        rec.i32(self.st + 0x9c0, r.randint(400, 624))
        rec.i32(m + 0x423f8, 0)

    def call(self):
        return (F(0x008e0f80), self.m, [self.hold])

    def trace(self, addrs):
        """Run the call in the original; return its events: ('d', cell, n)
        for each draw of the MATCH's RANDOM, ('h', addr, regs) for each
        probed address reached. Memory is put back to the case's writes."""
        from unicorn import UC_HOOK_CODE
        from unicorn.x86_const import (UC_X86_REG_EAX, UC_X86_REG_EBX, UC_X86_REG_ECX, UC_X86_REG_EDX,
                                       UC_X86_REG_ESI, UC_X86_REG_EDI, UC_X86_REG_EBP, UC_X86_REG_ESP)
        rec, mc = self.rec, self.mc
        names = (('eax', UC_X86_REG_EAX), ('ebx', UC_X86_REG_EBX), ('ecx', UC_X86_REG_ECX),
                 ('edx', UC_X86_REG_EDX), ('esi', UC_X86_REG_ESI), ('edi', UC_X86_REG_EDI),
                 ('ebp', UC_X86_REG_EBP), ('esp', UC_X86_REG_ESP))
        ev, twist = [], [False]

        def on_draw(uc, addr, size, _):
            st = uc.reg_read(UC_X86_REG_ECX)
            n = int.from_bytes(uc.mem_read(uc.reg_read(UC_X86_REG_ESP) + 4, 4), 'little', signed=True)
            idx = int.from_bytes(uc.mem_read(st + 0x9c0, 4), 'little')
            if idx == 0:
                twist[0] = True
            if st == self.st and not twist[0]:
                ev.append(('d', idx - 1, n))

        def on_hit(uc, addr, size, _):
            ev.append(('h', addr, {k: uc.reg_read(v) for k, v in names}))
        uc = mc.uc
        hs = [uc.hook_add(UC_HOOK_CODE, on_draw, begin=L.RANDOM_GET_415, end=L.RANDOM_GET_415)]
        hs += [uc.hook_add(UC_HOOK_CODE, on_hit, begin=a, end=a) for a in addrs]
        fn, ecx, args = self.call()
        try:
            mc.call(fn, args, ecx=ecx)
        except oracle_lib.OracleError:
            ev.append(('fault',))
        finally:
            for h in hs:
                uc.hook_del(h)
        for page in rec.dirty:
            mc.write(page << 12, bytes(rec.reference(page)))
        for a, hx in rec.writes:
            mc.write(a, bytes.fromhex(hx))
        mc.brk = rec.w.end
        mc.sizes = dict(rec.w.sizes)
        return ev

    def hit(self, addr, p=None, reg='ebp'):
        """(regs, the draw before) at the first visit of addr (with reg == p)."""
        ev = self.trace([addr])
        last = None
        for e in ev:
            if e[0] == 'd':
                last = e
            elif e[0] == 'h' and (p is None or e[2][reg] == p):
                return e[2], last
        return None, None

    def force(self, draw, v):
        """The draw ('d', cell, n) returns v."""
        _, cell, n = draw
        if n <= 0 or not 0 <= v < n:
            return False
        y = -((-v << 31) // n)
        self.rec.i32(self.st + 4 * cell, L._untemper(y))
        return True

    def force_at(self, addr, v, p, reg='ebp'):
        regs, d = self.hit(addr, p, reg)
        return regs is not None and d is not None and self.force(d, v)

    # -- set-ups -----------------------------------------------------------------
    def calm(self, p, act=0x18f):
        """p on the pitch, on his way (+0x34 behind now), no flags, nothing
        pending: every rule of the pass then reads what the scenario sets."""
        rec, mc, m, t = self.rec, self.mc, self.m, self.t
        rec.i8(p + 0x8a6, 1)
        rec.i8(p + 0x8a7, 0)
        rec.i32(p + 0x8f4, act)
        rec.i16(p + 0x882, mc.u16(p + 0x882) & ~0x747)
        for o in (0x8a1, 0x8a2, 0x9cd):
            rec.i8(p + o, 0)
        rec.i8(p + 0x9cc, 1)
        rec.i32(p + 0x9c8, t + 5)
        rec.i32(p + 0x8cc, 0)
        rec.i32(p + 0x34, t - 1)
        rec.i32(p + 0x24, t - 1)
        rec.i32(p + 0x940, t - 1)
        rec.i32(p + 0xaf8, 1)
        rec.i32(p + 0xaac, 0)
        rec.i32(p + 0xaa8, 0)
        rec.i32(p + 0x64, 50)
        rec.i32(p + 0xabc, t - 100)
        rec.i32(p + 0x8fc, t - 100)
        rec.i32(p + 0xb8c, 20)
        for o in (0x42408, 0x42410, 0x42414, 0x42420, 0x423dc):
            if mc.u32(m + o) == p:
                rec.i32(m + o, 0)

    def bystander(self, q):
        """q on the pitch, counted in the means, then left alone (a later
        tick due, +0x9cc clear)."""
        rec = self.rec
        rec.i8(q + 0x8a6, 1)
        rec.i32(q + 0x8f4, 0x18f)
        rec.i16(q + 0x882, self.mc.u16(q + 0x882) & ~0x747)
        rec.i8(q + 0x8a1, 0)
        rec.i8(q + 0x9cd, 0)
        rec.i8(q + 0x9cc, 0)
        rec.i32(q + 0x9c8, self.t + 50)

    def alone(self, p, keep=()):
        """Everyone else off the pitch but one bystander, so `ok` (and the
        list) depend on p alone."""
        others = [q for q in self.sq0 + self.sq1 if q != p and q not in keep]
        for q in others:
            self.rec.i8(q + 0x8a6, 0)
        if others:
            self.bystander(others[-1])

    def chase(self, p, on):
        """mayChase(p) without draws: 0 (MATCH +0x5ed4 not his team) or 1
        (his team's player at +0x42408 winning the ball)."""
        rec, mc, m = self.rec, self.mc, self.m
        rec.i32(m + 0x5ec0, 0)
        if not on:
            rec.i32(m + 0x5ed4, 0)
            return
        team = mc.u32(p + 0x6c)
        rec.i32(m + 0x5ed4, team)
        mate = self.r.choice([q for q in self.sq0 + self.sq1 if q != p and mc.u32(q + 0x6c) == team])
        rec.i32(m + 0x42408, mate)
        rec.i32(mate + 0x8f4, self.r.choice(HOLD_RULE))
        return mate

    def bit9(self, on):
        v = self.mc.u32(self.m + 0x6c8)
        self.rec.i32(self.m + 0x6c8, (v | 0x200) if on else (v & ~0x200))

    def due(self, on):
        b = self.mc.u32(self.m + 0x68)
        self.rec.i32(self.m + 0xc0, self.mc.i32(b + 4) + (0 if on else self.r.choice([1, -1, 7])))

    def own(self, p):
        return self.mc.u32(self.m + 0x5ebc) == self.mc.u32(p + 0x6c)

    def to_drawn(self, p):
        """Past every rule before the drawn ones (008e20c6): bit 9 set (the
        ball not due), MATCH +0xc8 set, nobody on the ball."""
        rec, m, t = self.rec, self.m, self.t
        self.bit9(True)
        self.due(False)
        rec.i32(m + 0xc8, 1)
        rec.i32(m + 0x42408, 0)
        rec.i32(m + 0xe8, t - 5)
        rec.i32(p + 0x940, t - 30)

    def dist_to(self, addr, p, target, move, reg='eax', tries=8):
        """Moves x (move(dx)) until the distance in reg at addr is target."""
        for _ in range(tries):
            regs, _ = self.hit(addr, p)
            if regs is None:
                return False
            d = _s32(regs[reg])
            if d == target:
                return True
            move(target - d)
        regs, _ = self.hit(addr, p)
        return regs is not None and _s32(regs[reg]) == target


def _s32(v):
    v &= 0xffffffff
    return v - 0x100000000 if v & 0x80000000 else v


def _lag(r):
    return 4 if r == 0 else 3 if r < 5 else 2 if r < 10 else 1 if r < 15 else 0


def sc_wait(a, p):
    """008e1c2b .. 008e1d4d: the waiting rules. The holder at +0x42408 is
    p's +0xaac with his +0x24 next to now less the lag of p's draw (every
    lag step), or p is +0x423dc with +0x423e0 at 0."""
    rec, r, mc, m, t = a.rec, a.r, a.mc, a.m, a.t
    a.calm(p)
    a.bit9(False)
    rec.i32(m + 0xc8, 0)
    rec.i32(p + 0x34, t + 5)
    rec.i32(p + 0x64, 200)
    b4 = mc.i32(mc.u32(m + 0x68) + 4)
    rec.i32(m + 0xe8, t)
    rec.i32(p + 0x8fc, max(t, b4) + 100)
    a.chase(p, False)
    if P_(r, 0.6):
        a.alone(p)
    if P_(r, 0.25):
        rec.i32(m + 0x423dc, p)
        rec.i32(m + 0x423e0, r.choice([0, 0, -1, 1]))
        return a.force_at(0x8e12ca, r.randint(0, 21), p)
    rv = r.choice([0, 1, 4, 4, 5, 5, 9, 9, 10, 10, 14, 14, 15, 15, 16, r.randint(0, 21)])
    q = r.choice([q for q in a.sq0 + a.sq1 if q != p])
    rec.i8(q + 0x8a6, 1)
    rec.i32(m + 0x42408, q)
    rec.i32(p + 0xaac, q)
    rec.i32(q + 0x24, t - _lag(rv) + r.choice([0, 1]))
    if P_(r, 0.2):
        rec.i32(p + 0x8f4, r.choice(SET_ACTS))
        rec.i32(p + 0xb9c, -1)
    return a.force_at(0x8e12ca, rv, p)


def sc_tick(a, p):
    """008e1e0d: now less +0x940 against 0x20 (31 / 32), MATCH +0xc8 with
    noise in the byte below it; 008e1e2c: +0x8a1 with +0x42680 clear and
    noise below it."""
    rec, r, mc, m, t = a.rec, a.r, a.mc, a.m, a.t
    a.calm(p)
    a.chase(p, False)
    a.bit9(r.random() < 0.2)
    if P_(r, 0.6):
        a.alone(p)
    rec.i32(p + 0xaf8, 0)
    k = r.random()
    if k < 0.5:
        rec.i32(m + 0xc8, r.choice([1, 1, 0]))
        rec.i32(p + 0x940, t - r.choice([30, 31, 31, 32, 32, 33]))
    else:
        rec.i32(m + 0xc8, 0)
        rec.i32(p + 0x940, t - r.choice([5, 31, 32, 40]))
    if P_(r, 0.6):
        rec.i8(m + 0xc7, r.randint(1, 255))
    if P_(r, 0.4):
        rec.i8(p + 0x8a1, 1)
        rec.i32(m + 0x42680, r.choice([0, 0, 1]))
        rec.i8(m + 0x4267f, r.choice([0, r.randint(1, 255)]))
        rec.i32(p + 0x9c8, t + r.choice([1, 0, 5]))
        rec.i32(p + 0xaf8, 1)
    return True


def sc_near(a, p):
    """008e1e96 .. 008e1ef8: +0xabc + 4 against now (now 3 / 4 ticks after,
    now even), and +0x34 equal to now read one byte off (the low byte of
    now below it, the rest above it)."""
    rec, r, mc, m, t = a.rec, a.r, a.mc, a.m, a.t
    if P_(r, 0.5) and t & 1:
        t = a.t = t + 1
        rec.i32(m + 0xb0, t)
    a.calm(p)
    a.chase(p, False)
    a.bit9(r.random() < 0.5)
    rec.i32(m + 0xc8, 0)
    if P_(r, 0.6):
        a.alone(p)
    # the point far away: no distance rule holds
    rec.i32(m + 0x6d0, mc.i32(p + 0x48) + 2000)
    rec.i32(m + 0x6d4, mc.i32(p + 0x4c))
    if P_(r, 0.6):
        rec.i32(p + 0xabc, t - r.choice([3, 4, 4, 5]))
        return a.force_at(0x8e12ca, r.randint(4, 21), p)
    rec.i32(p + 0x8f4, r.choice(RUN_ACTS))
    rec.i32(p + 0x8d0, t - 50)
    if P_(r, 0.5):
        rec.i32(p + 0x34, (t >> 8) | (r.randint(1, 0x7f) << 24))
        rec.i8(p + 0x33, t & 0xff)
    else:
        rec.i32(p + 0x34, (r.randint(3, 255)) | ((t & 0xffffff) << 8))
        rec.i8(p + 0x38, (t >> 24) & 0xff)
    return True


def sc_point(a, p):
    """The distance rules on the MATCH's point (+0x6d0/+0x6d4): exactly 50
    with p chasing (008e1f76); p in his own box with the point at a third,
    a quarter or a half of the limit (008e204e / 008e2059)."""
    rec, r, mc, m, t = a.rec, a.r, a.mc, a.m, a.t
    a.calm(p)
    a.bit9(r.random() < 0.5)
    rec.i32(m + 0xc8, 0)
    if P_(r, 0.7):
        a.alone(p, keep=[mc.u32(m + 0x42408)])
    px, py = mc.i32(p + 0x48), mc.i32(p + 0x4c)

    def move(dx):
        rec.i32(m + 0x6d0, mc.i32(m + 0x6d0) + dx)
    k = r.random()
    if k < 0.3:
        # chasing, a near action, still arriving (008e1f76 .. 008e1fee)
        a.chase(p, True)
        rec.i32(p + 0x8f4, r.choice(NEAR_ACTS))
        rec.i32(p + 0x34, t + 3)
        rec.i32(p + 0x24, t - 2)
        a.due(False)
        rec.i32(m + 0x6d0, px + 50)
        rec.i32(m + 0x6d4, py)
        return a.dist_to(0x8e1f76, p, r.choice([50, 50, 51, 49]), move, 'edi')
    a.chase(p, P_(r, 0.2))
    a.due(P_(r, 0.3))
    if k < 0.75:
        # in his own box (x at the goal centre, y in the last 60)
        cx, ln = mc.i32(p + 0x80), mc.i32(p + 0x78)
        y = r.randint(5, 50) if a.own(p) else ln - r.randint(5, 50)
        rec.i32(p + 0x48, cx + r.randint(-60, 60))
        rec.i32(p + 0x4c, y)
        rec.i32(p + 0x34, t - 3)
        rec.i32(p + 0x940, t + 10)
        rec.i32(m + 0x6d0, mc.i32(p + 0x48) + 40)
        rec.i32(m + 0x6d4, y)
        regs, _ = a.hit(0x8e204e, p)
        if regs is None:
            return False
        cap = regs['esi']
        want = r.choice([cap // 3, cap // 3, cap // 3 + 1, cap // 4, cap // 4 + 1, cap // 2, cap // 2 + 1])
        if want <= 30:
            want = cap // 3
        return a.force_at(0x8e12ca, r.randint(0, 21), p) and a.dist_to(0x8e204e, p, want, move, 'edi')
    # not far: the half of the limit (008e2059)
    rec.i32(p + 0x940, t - 10)
    rec.i32(m + 0x6d0, px + 50)
    rec.i32(m + 0x6d4, py)
    regs, _ = a.hit(0x8e2052, p)
    if regs is None:
        return False
    cap = regs['esi']
    return a.dist_to(0x8e2052, p, cap // 2 + r.choice([0, 0, 1, -1]), move, 'edi')


def sc_drawn(a, p):
    """The drawn rules (008e20c6 ..): the holder 49 / 50 away (008e2157),
    MATCH +0x42408 clear with noise below it, a draw of 1 (or 31) against
    0x1e (008e21cc), a run action read one byte off (008e2211), the keeper
    at now less 7 (008e2286), p level with the other keeper (008e22e3)."""
    rec, r, mc, m, t = a.rec, a.r, a.mc, a.m, a.t
    a.calm(p)
    a.chase(p, False)
    a.to_drawn(p)
    rec.i32(m + 0x5ed4, 0)
    if P_(r, 0.6):
        a.alone(p, keep=[mc.u32(m + 0x42408)])
    k = r.random()
    if k < 0.2:
        q = r.choice([q for q in a.sq1 if q != p] or [q for q in a.sq0 if q != p])
        rec.i32(m + 0x42408, q)
        rec.i32(p + 0x940, t - 10)
        px = mc.i32(p + 0x48)
        rec.i32(q + 0x48, px + 49)
        rec.i32(q + 0x4c, mc.i32(p + 0x4c))
        if not a.force_at(0x8e12ca, r.randint(0, 21), p):
            return False
        return a.dist_to(0x8e2157, p, r.choice([49, 50, 48]), lambda dx: rec.i32(q + 0x48, mc.i32(q + 0x48) + dx))
    if k < 0.3:
        rec.i8(m + 0x42407, r.randint(1, 255))
        rec.i32(p + 0x940, t - 10)
        return a.force_at(0x8e12ca, r.randint(1, 21), p)
    if k < 0.5:
        # 0x1e / r
        rec.i16(p + 0x882, mc.u16(p + 0x882) | r.choice([2, 4]))
        rec.i32(p + 0x24, mc.i32(mc.u32(m + 0x68) + 4) + 5)
        rv = r.choice([1, 1, 31, 2, 3])
        rec.i32(p + 0xb8c, 40)
        rec.i32(p + 0x940, t - {1: 31, 31: 1, 2: 16, 3: 11}[rv] + r.choice([0, 0, 1]))
        if mc.i32(p + 0x24) <= t - 5:
            rec.i32(m + 0xe8, mc.i32(p + 0x24) - 1)
        return a.force_at(0x8e12ca, rv, p)
    if k < 0.65:
        # a run action with +0x882 bit 0
        rec.i16(p + 0x882, mc.u16(p + 0x882) | 1)
        rec.i32(p + 0x8f4, r.choice(RUN_ACTS + [0x19e, 0x19f, 0x18f]))
        rec.i32(p + 0x34, t + 10)
        rec.i32(m + 0x42410, 0)
        rec.i32(mc.u32(m + 0x68) + 0x3ef0, 0)
        rec.i32(p + 0x8fc, t - 100)
        return a.force_at(0x8e12ca, r.randint(1, 21), p)
    if k < 0.8:
        # the keeper, +0x940 now less 7 (now even)
        kp = mc.u32(mc.u32(p + 0x6c) + 0x52c)
        if not kp:
            return False
        if t & 1:
            t = a.t = t + 1
            rec.i32(m + 0xb0, t)
        a.calm(kp)
        a.to_drawn(kp)
        rec.i32(kp + 0x940, t - r.choice([7, 7, 8, 6]))
        rec.i32(kp + 0x9c8, t + 5)
        if kp != p:
            rec.i8(p + 0x8a6, 0)
        return a.force_at(0x8e12ca, r.randint(1, 21), kp)
    # level with the other side's keeper
    ok_ = mc.u32(mc.u32(p + 0x70) + 0x52c) if mc.u32(p + 0x70) else 0
    if not ok_:
        return False
    rec.i32(p + 0x4c, mc.i32(ok_ + 0x4c) + r.choice([0, 0, 0, 1, -1]))
    rec.i8(p + 0x5b, r.choice([0, 1]))
    rec.i32(p + 0x940, t - 30)
    if not a.force_at(0x8e12ca, r.randint(1, 21), p):
        return False
    return a.force_at(0x8e22ae, r.choice([1, 1, 2]), p)


def sc_due(a, p):
    """The ball's moment with bit 9 set (008e13b0 ..): p on the ball
    (+0x42408) or near the far end at a restart (300 / 299 off it); the
    draws against the reach to +0x42410 (008e19bd) with the distance on
    the draw, the facing width (008e19fe) with the angle on half of it, the
    +0xbbc sum on the draw (008e1a78), and a player in a set action against
    his +0xaac's draw (008e1941) with the sum on it."""
    rec, r, mc, m, t = a.rec, a.r, a.mc, a.m, a.t
    a.calm(p)
    a.chase(p, False)
    a.bit9(True)
    a.due(True)
    if P_(r, 0.6):
        a.alone(p, keep=[mc.u32(m + 0x42410)])
    others = [q for q in a.sq0 + a.sq1 if q != p]
    f = r.choice(others)
    rec.i8(f + 0x8a6, r.choice([1, 0]))
    k = r.random()
    if k < 0.15:
        # near the far end at a restart (00904f50: 300)
        rec.i32(m + 0x42408, 0)
        rec.i32(m + 0x42410, f)
        rec.i32(m + 0x118, r.choice([0x72, 0x69, 0x6a]))
        ln = mc.i32(p + 0x78)
        rec.i32(p + 0x4c, (ln - r.choice([299, 300, 301])) if a.own(p) else r.choice([299, 300, 301]))
        return True
    if k < 0.3:
        # a set action against the draw of his +0xaac (u + r against it)
        rec.i32(m + 0x42408, 0)
        rec.i32(m + 0x42410, 0)
        rec.i32(p + 0x8f4, r.choice(SET_ACTS))
        rec.i32(p + 0xaac, f)
        rec.i32(f + 0x24, t + 5)
        rec.i32(p + 0x940, t)
        rec.i32(f + 0xb94, 60)
        rec.i32(p + 0xb9c, 20)
        rv, u = r.randint(1, 10), r.randint(0, 10)
        g = rv + u + r.choice([0, 0, 1, -1])
        if g < 0:
            g = 0
        return (a.force_at(0x8e12ca, rv, p) and a.force_at(0x8e190f, g, p)
                and a.force_at(0x8e1935, u, p))
    # on the ball
    rec.i32(m + 0x42408, p)
    rec.i32(m + 0x42420, 0)
    rec.i32(m + 0x42410, f)
    rec.i32(p + 0xb94, 10)
    if k < 0.5:
        # reach: flag882 on, the distance to f against the draw 100..299
        rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~0x747) | 0x140)
        dx = r.randint(110, 280)
        rec.i32(f + 0x48, mc.i32(p + 0x48) + r.choice([dx, -dx]))
        rec.i32(f + 0x4c, mc.i32(p + 0x4c) + r.randint(-30, 30))
        if not (a.force_at(0x8e12ca, r.randint(1, 21), p) and a.force_at(0x8e1964, r.randint(1, 11), p)):
            return False
        regs, _ = a.hit(0x8e19bd, p)
        if regs is None:
            return False
        d = regs['eax']
        _, dr = a.hit(0x8e1987, p)
        return dr is not None and a.force(dr, d - 100 + r.choice([0, 1, 1, -1]))
    rv, g = r.randint(0, 21), r.randint(0, 11)
    if not (a.force_at(0x8e12ca, rv, p) and a.force_at(0x8e1964, g, p)):
        return False
    # no go on the draw below 0x14
    if not a.force_at(0x8e19d2, 19, p):
        return False
    if k < 0.75:
        # facing: the angle on half the width
        rec.i32(m + 0x118, 0x71)
        regs, _ = a.hit(0x8c9944, p, 'esi')
        if regs is None:
            return False
        h = regs['eax'] & 0xffff
        w = rv + g + 0x3c
        d = r.choice([w // 2, w // 2, (w + 1) // 2, w // 2 + 1])
        rec.i16(p + 0x50, (h + r.choice([d, -d])) % 360)
        return True
    # the +0xbbc sum against the draw below 0x28 (facing away)
    rec.i32(m + 0x118, r.choice([0x71, 0x78]))
    regs, _ = a.hit(0x8c9944, p, 'esi')
    if regs is None:
        return False
    rec.i16(p + 0x50, ((regs['eax'] & 0xffff) + 180) % 360)
    s = r.randint(0, 19) * 2 + r.choice([0, 0, 1])
    s = min(s, 39)
    rec.i32(f + 0xbbc, s - g)
    return a.force_at(0x8e1a66, s, p)


def sc_side(a, p):
    """Chasing with the 0x1df action, y on the 450 line of the far end
    (008e1276); the 0x1ec sign read one byte off (008e119d)."""
    rec, r, mc, m, t = a.rec, a.r, a.mc, a.m, a.t
    a.calm(p)
    if P_(r, 0.6):
        a.alone(p, keep=[mc.u32(m + 0x42408)])
    if P_(r, 0.6):
        a.chase(p, True)
        rec.i32(p + 0x8f4, 0x1df)
        ln = mc.i32(p + 0x78)
        rec.i32(p + 0x4c, (ln - r.choice([449, 450, 451])) if a.own(p) else r.choice([449, 450, 451]))
        return True
    a.chase(p, False)
    rec.i8(p + 0x9cd, 1)
    rec.i16(m + 6, r.choice([0xd1, 0xd2, 0xd3]))
    rec.i8(p + 0x8a2, 1)
    rec.i32(m + 0x1ec, r.choice([-0x80000000, 0x00800000, 0x00ff0000, -1, 0x7f000000]))
    return True


def sc_credit(a, p):
    """flaggedDue to the assist credit (008e1626 ..): MATCH +0x42414 clear
    with noise above it, the official's +0x88 clear with noise below it,
    the ball's +0x3ef0 clear (p with no opponent team) with noise below."""
    rec, r, mc, m, t = a.rec, a.r, a.mc, a.m, a.t
    a.calm(p)
    a.chase(p, False)
    a.bit9(True)
    a.due(True)
    rec.i16(p + 0x882, mc.u16(p + 0x882) | 1)
    b = mc.u32(m + 0x68)
    rec.i32(m + 0x42408, 0)
    rec.i32(m + 0x42414, 0)
    rec.i8(m + 0x42418, r.choice([0, r.randint(1, 255)]))
    rec.i8(m + 0x145, 1)
    off = mc.u32(m + 0x78)
    if off:
        rec.i32(off + 0x88, 0)
        rec.i8(off + 0x87, r.choice([0, r.randint(1, 255)]))
    if P_(r, 0.4):
        rec.i32(p + 0x70, 0)
        rec.i32(b + 0x3ef0, 0)
        rec.i8(b + 0x3eef, r.choice([0, r.randint(1, 255)]))
    else:
        rec.i32(b + 0x3ef0, mc.u32(p + 0x70))
    opp = [q for q in a.sq0 + a.sq1 if mc.u32(q + 0x6c) != mc.u32(p + 0x6c)]
    c = r.choice(opp)
    rec.i32(m + 0x42420, c)
    rec.i32(c + 0x8f4, 0x18f)
    rec.i32(m + 0x42410, r.choice([0, c]))
    return True


def gen_actors_aim(rec, r):
    for _ in range(4):
        a = Aim(rec, r)
        p = a.sq0[0]
        sc = r.choices([sc_wait, sc_tick, sc_near, sc_point, sc_drawn, sc_due, sc_side, sc_credit],
                       [3, 1.5, 1.5, 3, 3, 3, 1, 1])[0]
        if sc(a, p):
            return [a.call()]
        rec.reset()
    a = Aim(rec, r)
    return [a.call()]


def gen_actors_noise(rec, r):
    """gen_actors with noise next to the fields the pass reads or clears:
    the bytes around the means (+0x4279c / +0x427a0) and the list count
    (+0x42768), below +0x42408 and +0x42680 and +0xc8."""
    calls = gen_actors(rec, r)
    mc, m = rec.mc, rec.w.match
    if P_(r, 0.7):
        rec.i32(m + 0x427a0, r.getrandbits(32))
        rec.i32(m + 0x4279c, r.getrandbits(32))
        rec.i8(m + 0x4279b, r.randint(0, 255))
        rec.i8(m + 0x42767, r.randint(0, 255))
        rec.i8(m + 0x42769, r.randint(0, 255))
    if P_(r, 0.4):
        if P_(r, 0.5):
            rec.i32(m + 0x42408, 0)
        rec.i8(m + 0x42407, r.randint(1, 255))
    if P_(r, 0.3):
        rec.i8(m + 0x4267f, r.randint(1, 255))
    if P_(r, 0.3):
        rec.i8(m + 0xc7, r.randint(1, 255))
    return calls


# -- part 6 (P3-M8): 008d3900 and the STRINGs of ints ------------------------------------------

import struct                                          # noqa: E402
import machine                                         # noqa: E402
import groups_p3h as H                                 # noqa: E402


SMALL_INTS, YEARS, EMPTY_STRING = 0x00eed77c, 0x00eecff8, 0x00eedc3c
FMT_LONG = 0x00aced94


def int_strings(mc):
    """The STRINGs the game makes at start-up and the match snapshots do
    not hold (taken before the replay ran these constructors): the empty
    STRING, -99 .. 99 and 1950 .. 2010, made by the game's own static
    constructors in their start-up order (replay_pkm.run_static_ctors)."""
    import replay_pkm
    replay_pkm.run_static_ctors(mc)


class StrWorld(H.SnapH):
    def build(self):
        super().build()
        int_strings(self.mc)


def mgr_snap(k):
    base = M1.snap(0x008d3900, k, True)

    def build(self):
        base.build(self)
        int_strings(self.mc)
    return type(f'MgrSnap_{k}', (base,), {'build': build})


def int_value(r):
    k = r.random()
    if k < 0.25:
        return r.randint(-99, 99)
    if k < 0.4:
        return r.choice([-100, -99, -98, 98, 99, 100, 0, -1, 1])
    if k < 0.55:
        return r.choice([1949, 1950, 1951, 2009, 2010, 2011])
    if k < 0.85:
        return r.choice([r.randint(100, 99999), r.randint(100000, 0x7fffffff), 433, 44202])
    return r.choice([r.randint(-99999, -100), -0x80000000, 0x7fffffff, -0x7fffffff])


def gen_mgr(rec, r):
    """008d3900: the tick around the limit (2400 over MATCH +0xa0f48), the
    managers' human bit, +0xd30 / +0xd2c equal or not (ints of every
    table range and beyond, sharing their first units or not), the goal
    difference about +-5/6 with +0x884 about 5/6 and 14/15, the recent
    event ticks on the managers' +0x8ec, events on or off (+0x41da8)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    set_logger(rec, r, 0.3)
    if P_(r, 0.4):
        rec.put(m + 0xa0f48, struct.pack('<d', pick([1.0, 1.5, 2.0, 0.75, 3.0, 1.25, 1.1, 0.9, 1.7])))
    elif P_(r, 0.3):
        # a quotient within rounding of a whole tick (every mantissa bit used)
        rec.put(m + 0xa0f48, struct.pack('<d', 2400.0 / r.randint(800, 3200)))
    top = struct.unpack('<d', mc.read(0x00c175e0, 8))[0]
    scale = struct.unpack('<d', mc.read(m + 0xa0f48, 8))[0]
    lim = int(top / scale)
    tick = pick([lim - 1, lim, lim, lim + 1, lim + r.randint(2, 4000), r.randint(0, lim)])
    rec.i32(m + 0xb0, tick)
    rec.i8(m + 0x41da8, pick([1, 1, 1, 0]))
    for t in w.teams:
        g = mc.u32(t + 0x444)
        if not g:
            continue
        rec.i8(g + 0x878, (mc.u8(g + 0x878) & ~1) | (1 if P_(r, 0.2) else 0))
        a = int_value(r)
        k = r.random()
        if k < 0.35:
            b = a
        elif k < 0.55:
            b = a * 10 + r.randint(0, 9) if abs(a) < 0x0ccccccc else a - 1
        elif k < 0.7:
            b = pick([a + 1, a - 1, a + 10, a + 100])
        else:
            b = int_value(r)
        b = machine.s32(b)
        if P_(r, 0.5):
            a, b = b, a
        rec.i32(g + 0xd30, a)
        rec.i32(g + 0xd2c, b)
        diff = pick([-8, -7, -6, -6, -5, -5, -4, 0, 4, 5, 5, 6, 6, 7, 8])
        sc = pick([0, 1, 4, 5, 6, 7, 13, 14, 15, 16, 20])
        rec.i32(g + 0x884, sc)
        rec.i32(g + 0x888, sc - diff)
        since = tick - pick([0, 1, 30, 300, 2000])
        rec.i32(g + 0x8ec, since)
        for code in (0x1ffa, 0x1ffb, 0x1ffc, 0x2217):
            if P_(r, 0.6):
                rec.i32(m + 0x38b70 + 4 * code, since + pick([-1, 0, 1, -500, 500]))
    return [(F(0x008d3900), m, [])]


# -- the STRING functions directly -----------------------------------------------------

def _string(rec, r, sc, node=None):
    mc = rec.mc
    s = sc.string()
    e = mc.u32(H.EMPTY)
    rec.i32(s, H.VT_STRING)
    rec.i32(s + 4, node if node is not None else (e if r.random() < 0.2 else H.fake_node(rec, r, sc)))
    rec.i32(s + 8, 0)
    return s


def _text_string(rec, r, sc):
    """A STRING over a fresh node whose text is a few units."""
    n = H.fake_node(rec, r, sc, idx=r.choice([0, 2, 3, 4]), rc=r.choice([1, 1, 2, 0xffff]),
                    length=None, size=r.choice([0x20, 0x100, 0x800]))
    ln = r.choice([0, 1, 2, 3, 4, 5, r.randint(6, 0x1f)])
    rec.i16(n + 4, ln)
    t = rec.mc.u32(n + 8)
    rec.put(t, bytes(r.randint(1, 0xff) if i % 2 == 0 else r.choice([0, 0, 1]) for i in range(2 * ln)) + b'\0\0')
    return _string(rec, r, sc, n)


def gen_str_int(fn415):
    """0097ef40, 0097d840 and 0097cf80 on ints of every range."""
    def gen(rec, r):
        sc = H.Scratch(rec)
        v = machine.s32(int_value(r)) & 0xffffffff
        if r.random() < 0.15:
            rec.i16(rec.mc.u32(H.EMPTY), r.choice([0xfffe, 0xffff, 1]))
        if fn415 == 0x0097ef40:
            out = sc.string()
            rec.put(out, r.randbytes(16))
            return [(F(0x0097ef40), out, [v])]
        s = _string(rec, r, sc) if r.random() < 0.7 else _text_string(rec, r, sc)
        if fn415 == 0x0097d840:
            return [(F(0x0097d840), s, [v])]
        return [(F(0x0097cf80), 0, [s, FMT_LONG, v])]
    gen.__name__ = f'gen_str_int_{fn415:08x}'
    return gen


def gen_str_part(fn415):
    """0097d810, 0097cb50 (bounds about the length), 0097ac50 and
    0097c910 (units from a buffer, from the empty node's text)."""
    def gen(rec, r):
        mc = rec.mc
        sc = H.Scratch(rec)
        s = _text_string(rec, r, sc)
        ln = mc.u16(mc.u32(s + 4) + 4)
        out = sc.string()
        rec.put(out, r.randbytes(16))
        if fn415 == 0x0097d810:
            n = r.choice([-1, 0, 1, 2, 3, 3, ln - 1, ln, ln + 1, 0x7fffffff, -0x80000000])
            return [(F(0x0097d810), s, [out, n & 0xffffffff])]
        if fn415 == 0x0097cb50:
            a = r.choice([-1, 0, 0, 1, ln - 1, ln, ln + 1, -0x80000000])
            b = r.choice([a - 1, a, a + 1, ln - 1, ln, ln + 1, 0, 0x7fffffff])
            return [(F(0x0097cb50), s, [out, a & 0xffffffff, b & 0xffffffff])]
        if fn415 == 0x0097ac50:
            src = r.choice([s, s, EMPTY_STRING, SMALL_INTS + 12 * r.randint(-99, 99)])
            return [(F(0x0097ac50), out, [src])]
        n = r.choice([0, 1, 2, r.randint(3, 0x40), H.edge(r, 0x7ff, 0x800)])
        if r.random() < 0.15:
            src, n = mc.u32(mc.u32(H.EMPTY) + 8), r.choice([0, 1])
        else:
            src = sc.unit_buf(2 * n + 4)
        return [(F(0x0097c910), out, [src, n])]
    gen.__name__ = f'gen_str_part_{fn415:08x}'
    return gen


def gen_str_units(rec, r):
    """0097b580 on nodes in the real pools (as P3-H's 0097b4b0 group), the
    units from a buffer or from inside the node's own text."""
    mc = rec.mc
    sc = H.Scratch(rec)
    if r.random() < 0.3:
        rec.i8(H.pool(mc, r.choice([0, 4, 2, 3])) + 0xc, r.choice([1, 0x80]))
    if r.random() < 0.1:
        # a node with no text: the empty node's count at its cap or not
        rec.i16(mc.u32(H.EMPTY), r.choice([0xffff, 0xfffe]))
        return [(F(0x0097b580), H.fake_node(rec, r, sc), [sc.unit_buf(4), 0])]
    if r.random() < 0.15:
        n0 = mc.u32(H.EMPTY)
        if r.random() < 0.3:
            rec.i16(n0, r.choice([1, 2, 0xffff]))
    else:
        n0 = H.fake_node(rec, r, sc)
    size, length, text = mc.u16(n0 + 6), mc.u16(n0 + 4), mc.u32(n0 + 8)
    k = r.random()
    if k < 0.3 and size:
        d = r.choice([0, 1, r.randint(0, size - 1), size - 1])
        src = text + 2 * d + r.choice([0, 0, 1, -1])
        n = r.choice([1, 2, length, r.randint(1, max(1, size - d))])
    else:
        n = r.choice([0, 0, 1, 2, H.edge(r, 0x7ff), r.randint(3, 0x40), r.randint(0x41, 0x900), H.edge(r, size)])
        n = max(n, 0)
        src = sc.unit_buf(2 * n + 2) if r.random() < 0.85 else text - 2 * r.randint(1, 0x40)
        if k > 0.95:
            src = text + 2 * size + r.choice([0, 2, 1])
    return [(F(0x0097b580), n0, [src, n & 0xffffffff])]


def gen_str_dtor(rec, r):
    """00401290 on STRINGs over fresh nodes, shared nodes, the empty node,
    with a scratch buffer or not."""
    sc = H.Scratch(rec)
    s = _string(rec, r, sc)
    if r.random() < 0.3:
        rec.i32(s + 8, sc.unit_buf(0x10))
    return [(F(0x00401290), s, [])]


# -- groups -----------------------------------------------------------------------------------

GROUPS = {}


def _add(name, fn415, gen, weight, every=1, events=False, cap=None, snap=None):
    n = M1.nsamples(fn415)
    ks = list(range(0, n, every))[:cap]
    for k in ks:
        GROUPS[f'm4-p3m3-{name}-s{k}'] = ((snap or M1.snap)(fn415, k, events), gen, weight / max(1, len(ks)))


_add('talkuplog', 0x00963b40, gen_talk_log(0x00963b40), 0.8)
_add('talkdownlog', 0x00963d20, gen_talk_log(0x00963d20), 0.8)
_add('chaser', 0x008cff50, gen_chaser_m3, 1.5)
_add('squadmove', 0x0095d4a0, gen_squad_upkeep_moving, 1.5, every=2)
_add('walkoff', 0x0095dc60, gen_walk_off, 1.0)
_add('treat', 0x008da2f0, gen_treat, 1.5, events=True, snap=treat_snap)
_add('contest', 0x008cec10, gen_contest, 2.0, every=3)
_add('actors', 0x008e0f80, gen_actors, 3.0, every=2)
_add('actaim', 0x008e0f80, gen_actors_aim, 3.0, every=2)
_add('actnoise', 0x008e0f80, gen_actors_noise, 1.0, every=4)
for _k in range(0, M1.nsamples(0x008d3900), 2):
    GROUPS[f'm4-p3m3-mgr-s{_k}'] = (mgr_snap(_k), gen_mgr, 2.0 / 7)
for _n, _f in (('fromint', 0x0097ef40), ('setint', 0x0097d840), ('long', 0x0097cf80)):
    GROUPS[f'm4-p3m3-str{_n}'] = (StrWorld, gen_str_int(_f), 1.0)
for _n, _f in (('left', 0x0097d810), ('sub', 0x0097cb50), ('copy', 0x0097ac50), ('fromunits', 0x0097c910)):
    GROUPS[f'm4-p3m3-str{_n}'] = (StrWorld, gen_str_part(_f), 1.0)
GROUPS['m4-p3m3-strunits'] = (StrWorld, gen_str_units, 1.0)
GROUPS['m4-p3m3-strdtor'] = (StrWorld, gen_str_dtor, 1.0)


# -- real samples, coverage ---------------------------------------------------------------------

def write_real(fns):
    """Replay the archived M5 samples of fns (4.1.5) in the original; file
    the ones that reproduce as m4-p3m3-real-<fn>-<world>.json (history
    padding of the squad walking off masked for 0095dc60)."""
    import glob
    import json
    import check_samples
    from check_samples import Checker, world
    want = {f'{f:08x}' for f in fns}
    ck = Checker()
    rerecorded = collections.defaultdict(collections.Counter)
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
                if fn in STATIC_SAMPLES:
                    c, fresh = rerecord(ck, w, c, doc['world_ref'])
                    rerecorded[fn][fresh] += 1
                why = ck.run(w, c, doc['world_ref'])
            except check_samples.OracleError as e:
                why = str(e)[:100]
            st = stats[fn]
            if why is None:
                st[0] += 1
                c = dict(c)
                c['calls'] = [dict(c['calls'][0], ret=oracle_lib.ret_value(FNS[int(fn, 16)][2], c['eax']))]
                if fn == '008da2f0':
                    pre = PreState(w, c)
                    m = c['calls'][0]['ecx']
                    persons, moved = [], []
                    for t in (pre.u32(m + 0x88), pre.u32(m + 0x8c)):
                        sq = [q for q in (pre.u32(t + 0x4cc + 4 * i) for i in range(pre.u8(t + 0x528))) if q]
                        persons += sq + [pre.u32(t + 0x448)]
                        down = [q for q in sq if pre.u8(q + 0x8a6) == 4 and pre.u8(q + 0x8a8) == 0]
                        moved += down + ([pre.u32(t + 0x448)] if down else [])
                    persons += [pre.u32(m + o) for o in (0x70, 0x74, 0x78, 0x7c, 0x80, 0x84)]
                    moved += [pre.u32(m + o) for o in (0x80, 0x84)]
                    persons = [q for q in persons if q]
                    c['writes'] = list(c['writes'])
                    zero_padding_writes(pre, c, [q for q in moved if q], pre.i32(m + 0xb0), 1200)
                    L.mask_padding(ck.machine(w, doc['world_ref']), c, persons)
                if fn in PADDED_OWN_SQUAD:
                    mc = ck.machine(w, doc['world_ref'])
                    t = c['calls'][0]['ecx']
                    L.mask_padding(mc, c, own_squad(mc, t))
                out[(fn, doc['world_ref'])].append(c)
            else:
                st[1] += 1
                st[2] = st[2] or f'{os.path.basename(f)}: {why}'
    for old in glob.glob(os.path.join(oracle_lib.OUT, 'm4-p3m3-real-*.json')):
        if os.path.basename(old).split('-')[3] in want:
            os.remove(old)
    for (fn, ref), cases in out.items():
        group = f'm4-p3m3-real-{fn}-{os.path.basename(ref)[:-5]}'
        doc = {'format': 2, 'exe': '4.1.5', 'group': group, 'world_ref': f'match-samples/{ref}', 'cases': cases}
        with open(os.path.join(oracle_lib.OUT, group + '.json'), 'w') as fh:
            json.dump(doc, fh, separators=(',', ':'))
    for fn, n in sorted(rerecorded.items()):
        print(f'{fn}: with the static STRINGs, {n[False]} as traced, {n[True]} re-recorded')
    for fn in sorted(want):
        ok, bad, why = stats[fn]
        print(f'{fn}: {ok} reproduce, {bad} do not' + (f' (first: {why})' if why else ''))


# Samples traced before the replay ran the static STRING constructors
# (replay_pkm.STATIC_CTORS_415, 2026-12-07): their worlds hold none of the
# STRINGs, and the trace's _vsnprintf was a no-op, so a call that reached
# them recorded garbage. Each case of these functions gets the
# constructors' changes, made by running them on the case's entry state,
# appended to its writes, and is recorded again by the original.
STATIC_SAMPLES = {'008d3900'}


class _Entry(Exception):
    pass


def rerecord(ck, w, c, ref):
    """(case, re-recorded?): c with the static constructors' changes on its
    entry state, and the original's result on that state (return value and
    changes); re-recorded is False when the result equals the traced one."""
    import replay_pkm
    from check_samples import image
    from trace_match import page_diff
    mc = ck.machine(w, ref)
    lo = w['image_base']
    n_img = len(image(w['image_file']))
    snap = lambda: (mc.read(machine.HEAP, mc.brk - machine.HEAP), mc.read(lo, n_img))
    stack = [(a, len(bytes.fromhex(hx))) for a, hx in c['writes'] if machine.STACK <= a < machine.STACK + machine.STACK_SIZE]
    box = {}

    def ctors(addr, *a, **k):
        h0, i0 = snap()
        sizes = dict(mc.sizes)
        replay_pkm.run_static_ctors(mc)
        h1, i1 = snap()
        box['runs'] = page_diff(h0, h1, machine.HEAP) + page_diff(i0, i1, lo)
        # blocks the constructors' pools took from the heap (a pool whose
        # slots are full gets a new block): the case starts above them
        box['brk'] = mc.brk
        box['sizes'] = sorted([a, n] for a, n in mc.sizes.items() if sizes.get(a) != n)
        raise _Entry

    def record(addr, *a, **k):
        h0, i0 = snap()
        s0 = [(sa, mc.read(sa, n)) for sa, n in stack]
        eax, edx = type(mc).call(mc, addr, *a, **k)
        h1, i1 = snap()
        got = page_diff(h0, h1, machine.HEAP) + page_diff(i0, i1, lo)
        for sa, b in s0:
            got += oracle_lib.diff(b, mc.read(sa, len(b)), sa)
        box['eax'], box['got'] = eax, got
        return eax, edx
    for hook in (ctors, record):
        mc.call = hook
        try:
            ck.run(w, c if hook is ctors else c2, ref)
        except _Entry:
            pass
        finally:
            del mc.call
        if hook is ctors:
            c2 = dict(c, writes=list(c['writes']) + [[a, hx] for a, hx in box['runs']], brk=box['brk'],
                      sizes=sorted(list(c.get('sizes', [])) + box['sizes']))
    norm = lambda runs: sorted(oracle_lib.merge(sorted([a, hx] for a, hx in runs)))
    ret = machine.s32(box['eax'])
    fresh = ret != c['calls'][0]['ret'] or norm(box['got']) != norm(c['changes'])
    c2['calls'] = [dict(c['calls'][0], ret=ret)]
    c2['eax'] = box['eax']
    c2['changes'] = norm(box['got'])
    return c2, fresh


PADDED_OWN_SQUAD = {'0095dc60'}


class PreState:
    """Reads of a sample case's memory before its call: the world's heap
    with the case's writes on top."""

    def __init__(self, w, case):
        from machine import HEAP
        self.base, self.heap, self.writes = HEAP, w['heap'], case['writes']

    def read(self, a, n):
        o = a - self.base
        b = bytearray(self.heap[o:o + n])
        b += bytes(n - len(b))
        for wa, hx in self.writes:
            d = bytes.fromhex(hx)
            for k in range(len(d)):
                if a <= wa + k < a + n:
                    b[wa + k - a] = d[k]
        return bytes(b)

    def u32(self, a):
        return int.from_bytes(self.read(a, 4), 'little')

    def i32(self, a):
        return int.from_bytes(self.read(a, 4), 'little', signed=True)

    def u8(self, a):
        return self.read(a, 1)[0]


def zero_padding_writes(pre, case, persons, now, span=1500):
    """Adds to a sample case writes that zero the history padding of each
    person from just before the current tick on (see TreatSnap)."""
    for q in persons:
        h = pre.u32(q + 0x14)
        if not h:
            continue
        # from the current record, and from the first (a person put back on
        # the pitch, 00911410, starts his history again)
        for i0 in sorted({0, max(0, now - pre.i32(q + 0x24) - 2)}):
            i1 = min(HIST_BYTES // HIST_REC, i0 + span)
            if i1 <= i0:
                continue
            a = h + i0 * HIST_REC
            case['writes'].append([a, zeroed_padding(pre.read(a, (i1 - i0) * HIST_REC)).hex()])


def own_squad(mc, t):
    n = mc.u8(t + 0x528)
    return [q for q in (mc.u32(t + 0x4cc + 4 * i) for i in range(n)) if q]


def cover(fn415, n, prefixes):
    """Branch-direction coverage of one function over the groups of M1, M2
    and M3 whose names start with one of prefixes."""
    M1.GROUPS.clear()
    M1.GROUPS.update(M2.GROUPS)
    M1.GROUPS.update(GROUPS)
    M1.FNS.update(ALL_FNS)
    M1.RETURNS.update(RETURNS)
    keep = {g: v for g, v in M1.GROUPS.items() if any(g.startswith(p) for p in prefixes)}
    M1.GROUPS.clear()
    M1.GROUPS.update(keep)
    M1.cover(fn415, n, '')


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['samples']:
        write_real([int(a, 16) for a in argv[1:]] or list(FNS))
    elif argv[:1] == ['cover']:
        n = int(argv[2]) if len(argv) > 2 else 200
        cover(int(argv[1], 16), n, (argv[3] if len(argv) > 3 else 'm4-p3m3-').split(','))
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
