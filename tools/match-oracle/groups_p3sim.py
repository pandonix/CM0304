"""P3-SIM fixture groups: the callees of the match loop MATCH::simulate
(008e3100) that no other stream took, on cm0304.exe 4.1.5.

Most of them run only in a cup tie that goes to extra time or penalties,
which none of the traced real matches did, so the worlds are the real
match states of the M5 samples (groups_p3m7.full_world: the event-table
stand-in, the tactic library and msvcr71's qsort) steered into those
states: the rules bits, the scores over one or two legs, the shoot-out
lists and counts, incidents-only or the 2D match, a random logger now
and then. 00401270 runs on groups_p3h's STRING world.

  groups_p3sim.py cover <fn415> [n] [prefix]   branch-direction coverage of the groups
"""
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p3m1 as M1                              # noqa: E402
import groups_p3m3 as M3                              # noqa: E402
import groups_p3m7 as M7                              # noqa: E402
import groups_p3h as H                                # noqa: E402

P_ = M1.P_
# 4.1.5 -> 4.1.0, size (to the last instruction), return kind
FNS = {
    0x008cdcf0: (0x008c3a60, 100, 'u32'),
    0x008d2690: (0x008c80f0, 741, None),
    0x008dbc20: (0x008d1510, 0x543, None),
    0x008dc170: (0x008d1a60, 0x671, None),
    0x008dc7f0: (0x008d20e0, 580, None),
    0x0095e450: (0x00952120, 108, None),
    0x009643f0: (0x00958200, 200, None),
    0x00401270: (0x00401260, 25, 'u32'),
}
_R = dict(H.RETURNS)
_R.update(M7.RETURNS)
for _f, (_a, _n, _k) in FNS.items():
    _R[_a] = _k
RETURNS = H._Returns(_R)
SIZES = {f: v[1] for f, v in FNS.items()}
WORLD_FN = 0x008d6f00          # the M5 samples the worlds come from (goal: nine real match states)


def F(fn415):
    return FNS[fn415][0]


def squads(mc, w):
    return [M1.squad(mc, t) for t in w.teams]


def pick_near(r, v, spread=(-1, 0, 1)):
    return (v + r.choice(spread)) & 0xffffffff


def set_mode(rec, r, p_quick=0.5):
    m = rec.w.match
    quick = P_(r, p_quick)
    rec.i8(m + 8, 1 if quick else 0)
    return quick


def set_logger(rec, r, p=0.3):
    M3.set_logger(rec, r, p)


def set_scores(rec, r, level_bias=0.5):
    """Goals this match (+0x4ac), the first leg (+4), the aggregate +8,
    the second-leg flag +0x3c: level now and then on purpose, and on the
    away-goals edge (home's first-leg goals against away's goals here)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    home, away = w.teams
    rec.i8(m + 0x3c, pick([0, 1, 2, 2, 3]))
    a, b = pick([(0, 0), (1, 1), (2, 2), (1, 0), (0, 1), (3, 1), (1, 3), (2, 1), (1, 2), (0x7f, 0x7f), (0x80, 0x7f)])
    c, d = pick([(0, 0), (1, 1), (0, 1), (1, 0), (2, 1), (1, 2), (2, 0), (0, 2)])
    rec.i8(home + 0x4ac, a)
    rec.i8(away + 0x4ac, b)
    rec.i8(home + 4, c)
    rec.i8(away + 4, d)
    if P_(r, level_bias):
        rec.i8(away + 0x4ac, (a + c - d) & 0xff)          # level over the two legs
        if P_(r, 0.4):
            rec.i8(home + 4, (b + d - a + r.choice([-1, 0, 1])) & 0xff)
    agg = pick([0, 1, 2, 5, -1])
    rec.i32(home + 8, agg)
    rec.i32(away + 8, pick([agg, agg, agg + 1, agg - 1]))


def set_rules(rec, r, bits):
    m = rec.w.match
    v = 0
    for b, p in bits:
        if P_(r, p):
            v |= b
    if P_(r, 0.08):
        v = r.getrandbits(32)
    rec.i32(m + 0x38, v)
    return v


def restart_junk(rec, r):
    """The remembered restart players and spots the whistle block clears."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    allp = [q for sq in squads(mc, w) for q in sq]
    for o, flag in ((0x42408, 0x8a2), (0x423f8, 0x8a1)):
        if allp and P_(r, 0.5):
            q = r.choice(allp)
            rec.i32(m + o, q)
            rec.i8(q + flag, r.choice([1, 1, 0xff, 0]))      # the flag the whistle clears is set
        elif P_(r, 0.4):
            rec.i32(m + o, 0)
    if P_(r, 0.5):
        for o in (0x5edc, 0x1ec, 0x42410, 0x42414, 0x42418, 0x42688, 0x42684, 0x423e0, 0x423dc, 0x42420, 0x42424, 0x48):
            if P_(r, 0.6):
                rec.i32(m + o, r.choice([0, 1, 0x7f7f7f7f] + allp[:2]))
        for o in (0xcc, 0x6ce, 0xb8):
            if P_(r, 0.6):
                rec.i8(m + o, r.choice([1, 0x7f, 0xff]))


def ball_path(rec, r):
    mc, m = rec.mc, rec.w.match
    ball = mc.u32(m + 0x68)
    if P_(r, 0.6):
        rec.i32(ball + 0x3f20, mc.i32(ball + 8) + r.choice([-1, 0, 1, 50, -50]))


def minute_fields(rec, r):
    """The minute 008d3da0 reads: flags +0x6c8 on entry, kept minute, fixed
    minute and clock."""
    mc, m = rec.mc, rec.w.match
    if P_(r, 0.5):
        rec.i32(m + 0x6c8, r.choice([0, 0x20, 0x40, 0x8, 0x220208, 0x220261, 0x1220261, 0x8220200, r.getrandbits(32)]))
        rec.i8(m + 0x4277c, r.randint(0, 0x80))
        rec.i32(m + 0x6b4, r.randint(0, 0x80))
        scale = struct.unpack('<d', bytes(mc.read(m + 0xa0f48, 8)))[0]
        if 0 < scale < 1e6:
            rec.i32(m + 0xac, int(r.uniform(0, 0x80) * 480 / scale) + r.choice([-1, 0, 1]))


def injured(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    allp = [q for sq in squads(mc, w) for q in sq]
    if P_(r, 0.4) and allp:
        q = r.choice(allp)
        rec.i32(m + 0x1f8, q)
        rec.i8(q + 0x8a8, r.choice([0, 0, 1]))
    elif P_(r, 0.3):
        rec.i32(m + 0x1f8, 0)


def path_cost(rec, r):
    """The path cost factor (+0xa0f44) the walks multiply the speed by:
    large now and then, so a speed off by one shows in the cost."""
    mc, m = rec.mc, rec.w.match
    if P_(r, 0.5):
        rec.i32(m + 0xa0f44, r.choice([mc.i32(m + 0xa0f44) * 7 + 3, 1000, 4000, 30000]))


def empty_events(rec, r, p=0.15):
    """An empty event list: an added event takes its own tick and time."""
    if P_(r, p):
        rec.i16(rec.w.match + 0x5eec + 0x3a980, 0)


def finish(rec, r, fn415):
    m = rec.w.match
    rec.p2l2_mask = M7.padded_persons(rec.mc, m)
    return M1.draws(rec, r, (F(fn415), m, []), 2)


# -- 008cdcf0 / 008d2690 / 009643f0: the shoot-out ------------------------------------------

def taker_list(rec, r, t, players, full=None):
    """A team's taker list: count +0x5d0 (1..11), next +0x5d4 in range and
    on the wrap edge."""
    mc = rec.mc
    if not players:
        return
    n = full if full is not None else r.choice([1, 2, 5, 10, 11, r.randint(1, 11)])
    for j in range(11):
        rec.i32(t + 0x5a4 + 4 * j, r.choice(players) if j < n else r.choice([0, r.choice(players)]))
    rec.i32(t + 0x5d0, n)
    rec.i32(t + 0x5d4, r.choice([0, n - 1, n - 1, max(0, n - 2), r.randint(0, n - 1)]))


def gen_next_taker(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    sq = squads(mc, w)
    rec.i32(m + 0x42690, r.choice([0, 1]))
    for t, s in zip(w.teams, sq):
        taker_list(rec, r, t, s)
    return [(F(0x008cdcf0), m, [])]


def gen_shootout_kick(rec, r):
    """008d2690: no last taker or one (whose keeper walks to a post), the
    side to kick, the lists, the kicks-left bytes, the shoot-out end, the
    latest arrival +0xc4 around what the walks give."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    sq = squads(mc, w)
    allp = [q for s in sq for q in s]
    set_logger(rec, r, 0.3)
    rec.i32(m + 0x42690, pick([0, 1]))
    for t, s in zip(w.teams, sq):
        taker_list(rec, r, t, s)
        rec.i8(t + 0x4b2, pick([0, 0, 1, 3]))
        if P_(r, 0.5):
            rec.i32(t + 0x5d8, mc.i32(mc.u32(m + 0x7c) + 0x10) + r.randint(-200, 200))
            rec.i32(t + 0x5dc, mc.i32(mc.u32(m + 0x7c) + 0x14) + r.randint(-200, 200))
    if P_(r, 0.7) and allp:
        rec.i32(m + 0x42698, pick(allp))
    else:
        rec.i32(m + 0x42698, 0)
    rec.i8(m + 0x4268c, pick([0, 1]))
    rec.i8(m + 0x42694, pick([1, 1, 0]))
    for o in (0x42695, 0x42696, 0x42697):
        if P_(r, 0.3):
            rec.i8(m + o, r.getrandbits(8))
    path_cost(rec, r)
    restart_junk(rec, r)
    if P_(r, 0.5):
        rec.i32(m + 0xc4, mc.i32(m + 0xb0) + r.choice([0, 1, 40, 100, 200, 400, 1000, -5]))
    return finish(rec, r, 0x008d2690)


def gen_lineup(rec, r):
    """009643f0: incidents only or not, the restart-taker marks (+0xa94)
    so the picks run out early or not at all, the list count, +0xc4."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    set_logger(rec, r, 0.3)
    set_mode(rec, r, 0.3)
    t = pick(w.teams)
    s = M1.squad(mc, t)
    k = r.random()
    for p in s:
        if k < 0.15:
            rec.i8(p + 0xa94, 1)
        elif k < 0.5:
            rec.i8(p + 0xa94, 0)
        else:
            rec.i8(p + 0xa94, pick([0, 0, 1]))
    if P_(r, 0.2):
        # more than eleven able to take one: the twelfth is never asked
        for j in range(mc.u8(t + 0x528)):
            p = mc.u32(t + 0x4cc + 4 * j)
            if p and mc.u32(p + 0x788):
                rec.i8(p + 0x8a6, 1)
                rec.i8(p + 0xa94, 0)
    path_cost(rec, r)
    rec.i32(t + 0x5d0, pick([0, 0, 0, 0, 1]))
    if P_(r, 0.5):
        rec.i32(m + 0xc4, mc.i32(m + 0xb0) + r.choice([0, 1, 40, 100, 200, 400, 1000, -5]))
    rec.p2l2_mask = M7.padded_persons(mc, m)
    return M1.draws(rec, r, (F(0x009643f0), t, []), 2)


# -- 008dbc20 / 008dc170 / 008dc7f0 / 0095e450 -----------------------------------------------

def gen_extra_time(rec, r):
    """008dbc20: incidents only or 2D; the rules bits (0x20, 0x80, 0x400),
    a golden goal already in (+0x6cd), a side ahead or not, commentary,
    the injured player, +0x10c either side of the tick, the kick-off
    sides, the time scale."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    home, away = w.teams
    set_logger(rec, r, 0.3)
    set_mode(rec, r, 0.3)
    set_rules(rec, r, ((0x20, 0.4), (0x80, 0.5), (0x400, 0.5), (1, 0.5), (4, 0.3), (0x40, 0.3)))
    rec.i8(m + 0x6cd, 1 if P_(r, 0.2) else 0)
    set_scores(rec, r, 0.5)
    rec.i8(m + 0x41da8, pick([0, 1, 1]))
    empty_events(rec, r)
    injured(rec, r)
    restart_junk(rec, r)
    ball_path(rec, r)
    minute_fields(rec, r)
    if P_(r, 0.3):
        # a time scale whose low word is not zero (the clock arithmetic reads all eight
        # bytes); the last three put an extra-time clock within 2^-25 of a whole tick
        rec.put(m + 0xa0f48, struct.pack('<d', r.choice([1.37, 2.3999999534399996, 2.4000007216800001, 2.4000014666399996])))
    tk = mc.i32(m + 0xb0)
    if P_(r, 0.5):
        rec.i32(m + 0x10c, tk + pick([-1, 0, 1, 100, -100]))
    for o in (0x5eb8, 0x5ebc):
        if P_(r, 0.6):
            rec.i32(m + o, pick([home, away]))
    return finish(rec, r, 0x008dbc20)


def gen_end_extra(rec, r):
    """008dc170: incidents only or 2D; the rules bits (0x20, 8 away goals,
    0x12 penalties, 0x40 / 0x100 aggregate); level or not over one or two
    legs, away goals either way; the aggregate +8; a golden goal; the
    event queue's count."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    set_logger(rec, r, 0.3)
    set_mode(rec, r, 0.4)
    set_rules(rec, r, ((0x20, 0.4), (8, 0.5), (2, 0.3), (0x10, 0.3), (0x40, 0.3), (0x100, 0.3)))
    rec.i8(m + 0x6cd, 1 if P_(r, 0.15) else 0)
    set_scores(rec, r, 0.6)
    rec.i8(m + 0x41da8, pick([0, 1, 1]))
    rec.i8(m + 0x41e24, pick([0, 1, 4, 5, 6, 0x80]))
    empty_events(rec, r)
    restart_junk(rec, r)
    ball_path(rec, r)
    minute_fields(rec, r)
    return finish(rec, r, 0x008dc170)


def gen_shootout_over(rec, r):
    """008dc7f0: incidents only or 2D, the shoot-out goals either way or
    level (and wide values), the record count of MATCH_STATS."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    home, away = w.teams
    set_logger(rec, r, 0.3)
    set_mode(rec, r, 0.5)
    a = pick([0, 1, 3, 4, 5, 0x7f, 0x80, 0xff])
    b = pick([a, a, (a + 1) & 0xff, (a - 1) & 0xff, pick([0, 3, 5, 0x80, 0x7f])])
    rec.i8(home + 0x4b1, a)
    rec.i8(away + 0x4b1, b)
    rec.i8(m + 0x41da8, pick([0, 1, 1]))
    st = mc.u32(m + 0x90)
    if P_(r, 0.3):
        rec.i8(st + 0x59c, pick([0, 1, 0x31, 0x32, 0x33, 0x80]))
    restart_junk(rec, r)
    ball_path(rec, r)
    minute_fields(rec, r)
    return finish(rec, r, 0x008dc7f0)


def gen_unscore(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    t = pick(w.teams)
    rec.i8(t + 0x4ac, pick([0, 1, 2, 0x80, 0xff]))
    if P_(r, 0.5):
        rec.i32(m + 0x6c8, pick([0, 0x20, 0x220261, 0x220241, r.getrandbits(32)]))
    rec.i8(m + 0x3c, pick([0, 1, 2, 2, 3, 0x82]))
    if P_(r, 0.3):
        rec.i8(t + 0x27, pick([0, 1]))
    return [(F(0x0095e450), t, [])]


# -- 00401270: STRING with the keeping vtable --------------------------------------------------

CTOR410 = H.F(0x0097cd70)


def gen_string_keep(rec, r):
    calls = H.gen_ctor(rec, r)
    return [(F(0x00401270), c[1], c[2]) if c[0] == CTOR410 else c for c in calls]


# -- groups ------------------------------------------------------------------------------

GROUPS = {}


def _add(name, gen, weight, world=None):
    n = M7.nsamples(WORLD_FN)
    for k in range(n):
        GROUPS[f'm4-p3sim-{name}-s{k}'] = ((world or M7.full_world)(WORLD_FN, k), gen, weight / n)


_add('taker', gen_next_taker, 2.6)
_add('kick', gen_shootout_kick, 3.0)
_add('lineup', gen_lineup, 3.0)
_add('et', gen_extra_time, 4.0)
_add('endet', gen_end_extra, 4.0)
_add('over', gen_shootout_over, 3.0)
_add('unscore', gen_unscore, 2.6)
GROUPS['m4-p3sim-str'] = (H.SnapH, gen_string_keep, 2.5)


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['cover']:
        n = int(argv[2]) if len(argv) > 2 else 200
        M1.GROUPS.clear()
        M1.GROUPS.update(GROUPS)
        M1.FNS.update({f: (v[0], v[1], v[2]) for f, v in FNS.items()})
        M1.RETURNS.update(RETURNS)
        M1.cover(int(argv[1], 16), n, argv[3] if len(argv) > 3 else 'm4-p3sim-')
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
