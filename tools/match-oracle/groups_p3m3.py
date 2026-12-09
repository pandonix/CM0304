"""P3-M3 fixture groups: the M5 batch (the match's outer layer) on cm0304.exe
4.1.5, continuing groups_p3m2.py.

Part 1 closes the verification gaps of P3-M2's ports (outer-mid.js) and of
0095d4a0 (player-upkeep.js): a random logger set on the MATCH (a human
manager's match has one, MATCH::start makes it), the chaser's ball path end
far away or behind his arrival, and a moving ball the squad looks ahead to.
Part 2 adds the new ports (outer-flow.js).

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
    return ALL_FNS[fn415][0]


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
    for fn in sorted(want):
        ok, bad, why = stats[fn]
        print(f'{fn}: {ok} reproduce, {bad} do not' + (f' (first: {why})' if why else ''))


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
