"""P3-M7 fixture groups: more of the M5 batch (the match's outer layer) on
cm0304.exe 4.1.5, alongside groups_p3m1..4.py.

008d6f00 is the goal: worlds are the real match states before its archived
calls (groups_p3m1.EvSnapM5, the event-table stand-in included); cases pick
the scoring side, the retold flag, who scored / touched last / provided,
and move the fields its branches read onto their thresholds. 008ead70 and
00982980 (the event handler's attach and RANDOM seeding) run on the
M2-rest worlds MATCH::start calls them in.

  groups_p3m7.py samples [fn415 ...]          real samples -> fixtures m4-p3m7-real-*
  groups_p3m7.py cover <fn415> [n] [prefix]   branch-direction coverage of the groups
"""
import base64
import collections
import glob
import gzip
import json
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p2l as L                                # noqa: E402
import groups_p2l4 as L4                              # noqa: E402
import groups_p3e as E                                # noqa: E402
import groups_p3e4 as E4                              # noqa: E402
import groups_p3m1 as M1                              # noqa: E402
import groups_p3m3 as M3                              # noqa: E402
from machine import HEAP, STACK, STACK_SIZE          # noqa: E402

P_ = M1.P_
# 4.1.5 -> 4.1.0 (closure-4.1.5.tsv a410), size, return kind, sample batch
FNS = {
    0x008d6f00: (0x008cc7f0, 10581, None, 'M5'),
    0x008db2a0: (0x008d0b90, 2405, None, 'M5'),
    0x008cdd60: (0x008c3ad0, 3091, None, 'M5'),
    0x008ead70: (0x008e0460, 93, None, 'M2-rest'),
    0x00982980: (0x00974ad0, 18, None, 'M2-rest'),
    0x008d9bf0: (0x008cf4e0, 1014, None, 'M5'),
    0x008d9ff0: (0x008cf8e0, 744, None, 'M5'),
    0x008e23c0: (0x008d6e00, 592, None, 'M5'),
    0x008daf30: (0x008d0820, 880, None, 'M5'),
}
RETURNS = dict(M3.RETURNS)
for _f, (_a, _n, _k, _b) in FNS.items():
    RETURNS[_a] = _k
SIZES = {f: v[1] for f, v in FNS.items()}


def F(fn415):
    return FNS[fn415][0]


def sample_cases(fn415):
    return E.sample_cases(fn415, FNS[fn415][3])


class Snap(M1.SnapM5):
    """groups_p3m1.SnapM5 on the samples of this stream's functions (their
    batch directory by FNS)."""

    def build(self):
        saved = M1.sample_cases
        M1.sample_cases = sample_cases
        try:
            super().build()
        finally:
            M1.sample_cases = saved

    def find_match(self, case):
        """The MATCH: from `this` as groups_p3e finds it, or, for the event
        handler's attach, its argument; for the RANDOM seeding, the MATCH
        whose own RANDOM (+0x427b8) or handler's RANDOM (+0x413d4) it is."""
        mc, call = self.mc, case['calls'][0]
        ok = lambda m: HEAP <= m < HEAP + 0x04000000 and mc.u32(mc.u32(m + 0x88) + 0x62c) == m
        for m in [call['args'][0] if call['args'] else 0, call['ecx'] - 0x427b8, call['ecx'] - 0x413d4]:
            try:
                if ok(m):
                    return m
            except Exception:
                pass
        return super().find_match(case)


JUMP_TABLES = (0x008d9858, 0x008d98a7)     # 008d6f00's two switches, past the 0x1000 the guard allows


def guard_code_reads(mc):
    """groups_p2l4.guard_code_reads with 008d6f00's jump tables allowed."""
    from unicorn import UC_HOOK_MEM_READ
    from unicorn.x86_const import UC_X86_REG_EIP

    def hook(uc, access, addr, size, value, _):
        eip = uc.reg_read(UC_X86_REG_EIP)
        if abs(addr - eip) > 0x1000 and not JUMP_TABLES[0] <= addr <= JUMP_TABLES[1]:
            mc.fault = f'reads code memory {addr:#x} as data from eip {eip:#x}'
            uc.emu_stop()
    mc.uc.hook_add(UC_HOOK_MEM_READ, hook, begin=0x00401000, end=oracle_lib.IMAGE_LO - 1)


class EvSnap(L4.EventWorld, Snap):
    """Snap with the event-table stand-in of groups_p2l4 (and the jump
    tables allowed)."""

    def build(self):
        keep = L4.guard_code_reads
        L4.guard_code_reads = guard_code_reads
        try:
            super().build()
        finally:
            L4.guard_code_reads = keep


def snap(fn415, k, events=True):
    base = EvSnap if events else Snap
    return type(f'{base.__name__}_{fn415:08x}_{k}', (base,), {'FN': fn415, 'K': k})


class FullWorld(E4.LibWorld, EvSnap):
    """EvSnap with groups_p3e4's tactic library stand-in and msvcr71's qsort
    (groups_p3d5.TcWorld's way). 008db2a0 starting extra time runs the
    tactical change (009712b0) for both managers, which sorts with qsort
    and may load a tactic (00968f30 -> 006a6660 -> the process registry
    [0xeee4fc]); in the samples the registry is the replay's Python
    stand-in, which a plain machine cannot call."""

    def build(self):
        super().build()
        mc = self.mc
        crt = E.P1M.PE(E.P1M.MSVCR)
        img = crt.image()
        mc.uc.mem_map(crt.image_base, E.P1M.align(len(img)))
        mc.uc.mem_write(crt.image_base, bytes(img))
        mc.write(E.SnapQsort.QSORT_IAT, E.P1M.QSORT.to_bytes(4, 'little'))


def full_world(fn415, k, events=True):
    return type(f'FullWorld_{fn415:08x}_{k}', (FullWorld,), {'FN': fn415, 'K': k})


def nsamples(fn415):
    return len(sample_cases(fn415))


# -- 008d6f00 ------------------------------------------------------------------------------

SHOT_KINDS = list(range(0x12b, 0x13e))
DIST_EDGES = [0x63, 0x64, 0x77, 0x78, 0xb4, 0xb5, 0xc7, 0xc8, 0xfa, 0xfb, 0x12c, 0x12d, 0x15e, 0x15f]


def squads(mc, w):
    return [M1.squad(mc, t) for t in w.teams]


def gen_goal(rec, r):
    """008d6f00: the scoring side, the retold flag, the scorer / last touch /
    own-goal defender / provider among both squads (or none), the shot kind,
    distance and angle fields, the engine version around 0xcc / 0xcd, the
    ball path ticks, the clock, the score, the goal counts of the credited
    player, and the crowd line's fields."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    side = pick([0, 1])
    team, opp = w.teams[side], w.teams[1 - side]
    own, their = squads(mc, w)[side], squads(mc, w)[1 - side]
    allp = own + their
    rep = pick([0, 0, 0, 1, 0x100, 0xff])
    M3.set_logger(rec, r, 0.3)
    if P_(r, 0.6):
        rec.i16(m + 6, pick([0xcb, 0xcc, 0xcd, 0xce, 0xe0]))
    # who
    scorer = pick([0] + own * 3 + their)
    last = pick(own * 3 + their * 2 + ([scorer] * 3 if scorer else []))
    og = pick([0, 0, 0] + their + own + [last])
    prov = pick([0, 0] + own + their)
    rec.i32(m + 0x42414, scorer)
    rec.i32(m + 0x42420, last)
    rec.i32(m + 0x42418, og)
    rec.i32(m + 0x42674, prov)
    rec.i32(m + 0x4241c, pick([0, last, r.choice(allp)]))
    rec.i16(m + 0x42678, pick([-1, 0, 1, -2, 5]))
    for q in {scorer, last, og, prov} - {0}:
        if P_(r, 0.4):
            rec.i16(q + 0x882, r.getrandbits(16) & pick([0xffff, 0x74f, 0x1, 0x40, 0x740, 0x10]))
        if P_(r, 0.3):
            rec.i32(q + 0x8f4, pick([0x2c5, 0x2c4, 0x2c6, r.randint(0, 0x400)]))
        if P_(r, 0.5):
            rec.i32(q + 0x93c, pick([0, 1, 2, 3, 4, -1, 5]))
        if P_(r, 0.5):
            g = mc.u32(q + 0xc60)
            if g:
                rec.i8(g + 0xe, pick([0, 0, 1, 2, 3, 4, 9]))
        if P_(r, 0.5):
            rec.i32(q + 0x848, pick([0, 0, 1, 20]))
            base = pick([0, 0, 1, 9, 10, 19, 49, 50, 99, 100, 199, 4, 5, 14])
            rec.i32(q + 0x838, base)
            rec.i32(q + 0x83c, pick([base, base, base - 1, 49, 50, 99, 0]))
            rec.i32(q + 0x840, pick([0, 0, 1, 99, 100, 199, base]))
            rec.i32(q + 0x850, pick([0, 0, 1, 4, 5, 9, 14, 3]))
    # the shot
    rec.i32(m + 0x1a0, pick(SHOT_KINDS + [0x130, 0x138, 0x132, 0x136]))
    rec.i32(m + 0x1b0, pick(DIST_EDGES + [r.randint(0, 600)]))
    if P_(r, 0.4):
        rec.i32(m + 0x1bc, pick([0x18f, 0x190, 0x191, 0x2bb, 0x2bc, 99, 100, 300, 500, 699, 700, 1000]))
    if P_(r, 0.3):
        rec.i32(m + 0x1ac, pick([0x13, 0x14, 0, 50]))
    tick = mc.i32(m + 0xb0)
    ball = mc.u32(m + 0x68)
    if P_(r, 0.5):
        b4 = mc.i32(ball + 4)
        rec.i32(m + 0xf0, b4 - pick([0, 1, 8, 15, 16, 17, 24, 32, 33, 40, 100]))
        rec.i32(m + 0xf4, pick([b4 - 1, b4, b4 + 1, mc.i32(m + 0xf0) - 1, mc.i32(m + 0xf0) + 1]))
    if P_(r, 0.3):
        rec.i32(ball + 0x3ef8, mc.i32(ball + 4) + pick([-1, 0, 1, 5]))
        rec.i32(ball + 0x3f00, pick([0, 0, 1]))
    if P_(r, 0.3):
        rec.i16(m + 0x1c6, r.randint(0, 359))
        rec.i16(ball + 0x3eec, r.randint(0, 359))
    if P_(r, 0.2):
        rec.i32(m + 0x5ec8, pick([team, opp]))
        rec.i32(m + 0x5ecc, pick([1, 7, 8, 9, 10, 11, 12, 13]))
        rec.i32(m + 0x5ed0, tick - pick([0x4f, 0x50, 0x51, 0]))
    if P_(r, 0.2):
        rec.i32(m + 0x423fc, pick([0] + allp))
        rec.i32(m + 0x42404, tick - pick([0x4f, 0x50, 0x51]))
    if P_(r, 0.15):
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) ^ 0x1000000)
    # the score and the time
    if P_(r, 0.5):
        for t in (team, opp):
            rec.i8(t + 0x4ac, pick([0, 0, 1, 2, 3]))
            rec.i8(t + 4, pick([0, 0, 0, 1]))
    if P_(r, 0.4):
        rec.i32(m + 0xac, pick([300, 14000, 20000, 22000, 24000, 26000, 27000, 28500, 28700]) + r.randint(-200, 200))
    if P_(r, 0.3):
        rec.i8(m + 0x3c, pick([0, 1, 2]))
    if P_(r, 0.3):
        for t in (team, opp):
            rec.i32(t + 0x598, pick([0, 0x7d0, 0x7d1, 3000]))
            rec.i32(t + 0x58c, tick - pick([0, 100, 300, 640, 960, 1280, 1600, 2000]))
            rec.i8(t + 0x594, pick([0, 1]))
            rec.i8(t + 0x595, pick([0, 1]))
        rec.i32(m + 0x427a4, pick([0, 2999, 3000, 7000, 7001, 5000]))
    if P_(r, 0.3):
        rec.i32(team + 0x568, pick([9, 10, 11]))
        rec.i32(opp + 0x568, pick([9, 10, 11]))
    if P_(r, 0.2):
        rec.i8(team + 0x630, pick([0, 1]))
        rec.i8(team + 0x570, pick([0, 1]))
    rec.p2l2_mask = allp
    return M1.draws(rec, r, (F(0x008d6f00), m, [team, rep]), 2)


MILESTONES = [  # (total goals after this one, season, other) aims of the credited player's counts
    'first', 'first840', 'ten', 'fifty', 'hundred', 'season50', 'season100', 'other1', 'other5', 'none']
PERIODS = [  # +0x6c8 period bits (with the clock running, 0x20000) and a clock in the period
    (0x20040, 300, 14000), (0x20080, 14400, 28700), (0x20010 | 0x20080, 14400, 28700),
    (0x20020 | 0x20040, 28800, 33500), (0x20020 | 0x20080, 33600, 38300), (0x20030 | 0x20080, 33600, 38300),
    (0x10 | 0x80, 14400, 28700)]


def chance_inputs(rec, r, team, scorer, prov, tick):
    """008d2980's outputs on their thresholds: the team's base (+0x580,
    +0x584 = 0) for the first, the scorer's +0x938 (being MATCH +0x1dc, his
    shot tick +0x988 = +0x944 = now, foot kind 0) for the second and its
    "big" byte (> 5000 first), the provider's +0x938 (his +0x944 after
    MATCH +0x5ed0) for the third."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    edges = [0, 1000, 1499, 1500, 1501, 2999, 3000, 3001, 4999, 5000, 5001, 5006, 5010, 6000, 9000, 20000, 40000]
    rec.i32(team + 0x584, pick([0, 0, 0, 1, 7]))
    rec.i32(team + 0x580, pick(edges))
    if scorer and P_(r, 0.8):
        rec.i32(m + 0x1dc, scorer)
        rec.i32(scorer + 0x938, pick(edges))
        rec.i32(scorer + 0x988, tick)
        rec.i32(scorer + 0x944, pick([tick, tick, tick - 1]))
        rec.i32(scorer + 0x93c, pick([0, 0, 0, 1, 2, 3, 4]))
        rec.i32(m + 0x1b0, pick([0x63, 0x64, 0x77, 0x78, 0x80, r.randint(0, 0x95)]))
    if prov and P_(r, 0.8):
        rec.i32(m + 0x5ed0, tick - pick([1, 50, 100]))
        rec.i32(prov + 0x944, tick)
        rec.i32(prov + 0x988, tick)
        rec.i32(prov + 0x938, pick(edges))
        rec.i32(prov + 0x93c, pick([0, 0, 1]))


def milestone(rec, r, p, pen):
    """The credited player's counts on one of the goal-count lines: his
    record's goals +0xe (0..2 before this goal, so the hat-trick and
    brace lines go both ways), career +0x838, season +0x83c, +0x840 and
    +0x850, games +0x848."""
    mc = rec.mc
    pick = r.choice
    g = mc.u32(p + 0xc60)
    e = pick([0, 0, 1, 1, 2, 2, 3])
    if g:
        rec.i8(g + 0xe, e)
    n = e + 1          # this goal included (counted before a retold goal, or added by it)
    aim = pick(MILESTONES)
    rec.i32(p + 0x848, pick([0, 1, 1, 30]))
    t838 = {'first': 1, 'ten': pick([10, 20, 30, 11, 9]), 'fifty': 50, 'hundred': pick([100, 200, 101, 99]),
            }.get(aim, pick([7, 13, 51, 77, 150]))
    rec.i32(p + 0x838, t838 - n)
    c83c = pick([t838 - n, t838 - n - 1, 49 - n + 1 if aim == 'season50' else 3, 100 - n if aim == 'season100' else 4])
    if aim == 'season50':
        c83c = 50 - n
    elif aim == 'season100':
        c83c = pick([100, 200, 101]) - n
    rec.i32(p + 0x83c, c83c)
    c840 = pick([c83c, c83c + 1, 100 - n, 200 - n, 5])
    if aim == 'first840':
        c840 = 1 - n
    rec.i32(p + 0x840, c840)
    c850 = pick([0, 3, 7])
    if aim == 'other1':
        c850 = 1 - n
    elif aim == 'other5':
        c850 = pick([5, 10, 15, 4, 6]) - n
    rec.i32(p + 0x850, c850)


def gen_goal_edges(rec, r):
    """008d6f00 on its deeper branches: gen_goal, then the three chance
    values on their thresholds, the credited player's goal counts on each
    milestone line, the period and clock (minute lines and the minutes
    left), the lines blocked or commentary off, the keeper's blame fields,
    the crowd-line fields and the actors list; or, now and then, the
    incidents-only match (+8) with every draw 0 (so the penalty-miss draw
    is 0 and 008cdd60 is not reached)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    calls = gen_goal(rec, r)
    fn, mt, (team, rep) = calls[0]
    side = 0 if team == w.teams[0] else 1
    opp = w.teams[1 - side]
    own = M1.squad(mc, team)
    pen = (rep & 0xff) != 0
    tick = mc.i32(m + 0xb0)
    scorer, last = mc.u32(m + 0x42414), mc.u32(m + 0x42420)
    if P_(r, 0.6) and own:
        scorer = pick(own)
        rec.i32(m + 0x42414, scorer)
        last = scorer if P_(r, 0.6) else pick(own)
        rec.i32(m + 0x42420, last)
        rec.i32(m + 0x42418, pick([0, 0, last]))
    prov = mc.u32(m + 0x42674)
    chance_inputs(rec, r, team, scorer, prov, tick)
    if P_(r, 0.15):
        # a retold goal (the byte argument) with both chance figures high
        calls = [(fn, mt, [team, pick([1, 0xff])])]
        pen = True
        if P_(r, 0.6):
            rec.i32(team + 0x580, pick([5001, 9000, 20000]))
            if scorer:
                rec.i32(scorer + 0x938, pick([5001, 9000, 20000]))
    who = last if scorer == 0 or (last != scorer and mc.u32(last + 0x6c) == mc.u32(scorer + 0x6c)) else scorer
    if who and P_(r, 0.7):
        milestone(rec, r, who, pen)
    if P_(r, 0.6):
        f, lo, hi = pick(PERIODS)
        rec.i32(m + 0x6c8, (mc.u32(m + 0x6c8) & ~0x200000f0) | f)
        clk = pick([lo, hi, r.randint(lo, hi), 22400, 22080, 25600, 33920, 35200, 33600])
        rec.i32(m + 0xac, clk)
        rec.i32(m + 0xa0, tick + 320 * pick([3, 4, 5, 6, 9, 10, 11, 19, 20, 21, 29, 30, 31, 40]) + pick([-100, 0, 100]))
        rec.i32(m + 0x38, pick([mc.u32(m + 0x38), 0, 0x81]))
    if P_(r, 0.4):
        # the score around the lines: level, one up, two up, behind by 1 or 2
        a, b = pick([(0, 0), (1, 0), (2, 0), (1, 1), (0, 1), (1, 3), (0, 2), (2, 2), (3, 0), (0, 3), (1, 2)])
        rec.i8(team + 0x4ac, a)
        rec.i8(opp + 0x4ac, b)
        rec.i8(team + 4, 0)
        rec.i8(opp + 4, 0)
        rec.i8(mc.u32(team + 0x628) + 9, pick([a, 0, 1]))
        rec.i8(mc.u32(opp + 0x628) + 9, pick([b, 0, 1]))
    if P_(r, 0.12):
        # late: an equaliser or a one-goal lead (scores before the goal),
        # the scoring side a man down now and then, the minute past 70 or
        # in the second half of extra time
        b = pick([1, 2, 3])
        rec.i8(team + 0x4ac, pick([b - 1, b]))
        rec.i8(opp + 0x4ac, b)
        rec.i8(team + 4, 0)
        rec.i8(opp + 4, 0)
        rec.i8(m + 0x3c, pick([0, 0, 2, mc.u8(m + 0x3c)]))
        f, lo, hi = pick([(0x20080, 24000, 28700), (0x20020 | 0x20080, 35000, 38300), (0x20020 | 0x20080, 38000, 60000)])
        rec.i32(m + 0x6c8, (mc.u32(m + 0x6c8) & ~0x200000f0) | f)
        rec.i32(m + 0xac, r.randint(lo, hi))
        rec.i32(m + 0x38, pick([mc.u32(m + 0x38), 0x81, 1]))
        if P_(r, 0.6):
            n = mc.u32(opp + 0x568)
            if 0 < n <= 64:
                rec.i32(team + 0x568, n - pick([1, 2]))
        if P_(r, 0.4):
            calls = [(fn, mt, [team, pick([1, 0xff])])]
    if P_(r, 0.25):
        # the lines 0x2204 (the credited player) and 0x21fd (the provider)
        # allowed: form, rating and record counts past their bounds
        for q in (mc.u32(m + 0x4241c), scorer, last):
            if q:
                rec.i32(q + 0xa8c, pick([8000, 9999, 0x26ac]))
                rec.i32(q + 0xbac, pick([10, 11, 50]))
                cr = mc.u32(q + 0xc60)
                if cr:
                    rec.i8(cr + 0x1f, pick([0, 0xc4, 0x9c]))
                    rec.i8(cr + 0x14, pick([0, 1, 2]))
                    rec.i8(cr + 0x34, pick([0, 2, 3]))
                    rec.i8(cr + 0x13, pick([0, 1, 3]))
        q = mc.u32(m + 0x42674)
        if q:
            for o in (0xb74, 0xb78, 0xb7c, 0xb80):
                rec.i32(q + o, pick([7, 8, 15, 16]))
            rec.i32(q + 0xa8c, pick([0x2327, 0x2328, 0x26ab, 0x26ac, 9999]))
    if P_(r, 0.2):
        rec.i8(m + 0x41da8, 0)
    if P_(r, 0.3):
        for line in r.sample([0x2204, 0x21fd, 0x2205, 0x21b6, 0x2010], 2):
            for q in (who, prov, mc.u32(m + 0x4241c)):
                if q:
                    rec.i8(m + 0x2d8 * mc.i8(q + 0x74) + line + 0x3fee5, pick([1, 0]))
    if P_(r, 0.3):
        # the keeper's blame
        kp = mc.u32(m + 4 * (0x108fb - side))
        if kp:
            rec.i32(m + 0xd8, tick - pick([0x11, 0x10, 0xf, 100]))
            rec.i32(kp + 0x968, tick - pick([0x29, 0x28, 0x27, 100]))
            rec.i32(kp + 0x960, pick([0x325, 0x324, 0]))
            rec.i8(kp + 0x8a6, pick([1, 1, 4, 0]))
            rec.i32(kp + 0x940, mc.i32(mc.u32(m + 0x68) + 4) + pick([-1, 0, 1]))
            ball = mc.u32(m + 0x68)
            bx, by = mc.i32(ball + 0x14), mc.i32(ball + 0x18)
            rec.i32(m + 0x1e0, bx + pick([0, 5, 20, 29, 30, 31, 59, 60, 61, 100]) * pick([1, -1]))
            rec.i32(m + 0x1e4, by + pick([0, 5, 20, 30, 60, 200]) * pick([1, -1]))
            if P_(r, 0.5):
                # the shot point on the line from the ball through the
                # goal (a small angle), past the goal so that it is farther
                # from the goal than the ball by about 20
                pitch = mc.u32(m + 0x7c)
                gx = mc.i32(pitch + 0x10)
                gy = mc.i32(pitch + 8) if team == mc.u32(m + 0x5ebc) else 0
                dx, dy = gx - bx, gy - by
                n = max(1.0, (dx * dx + dy * dy) ** 0.5)
                k = 2 * n + pick([10, 19, 20, 21, 22, 25, 40, 80])
                rec.i32(m + 0x1e0, bx + int(round(dx * k / n)))
                rec.i32(m + 0x1e4, by + int(round(dy * k / n)))
    if P_(r, 0.4):
        # the crowd line
        bs = m + 0x2d8 * side
        for o in (0x420d6, 0x420d7, 0x420d8, 0x420d9):
            rec.i8(bs + o, pick([0, 0, 1]))
        for t in (team, opp):
            rec.i8(t + 0x418, pick([0, 1, 1]))
            rec.i8(t + 0x26, pick([0, 1]))
            rec.i16(t + 0x24, pick([5999, 6000, 8000, 8001, 3000, 9000]))
            g = mc.u32(t + 0x444)
            if g:
                rec.i32(g + 0x8cc, pick([-1, 0, 1, 2]))
                rec.i8(g + 0x878, pick([0, 1, 2, 3]))
        if P_(r, 0.5):
            rec.i32(m + 0xac, pick([0, 300, 1000, 1500, 2000, 2240, 2560]))
            rec.i32(m + 0x6c8, (mc.u32(m + 0x6c8) & ~0x200000f0) | 0x20040)
        elif P_(r, 0.4):
            # the line for the side whose fans are low while the others
            # are high, past the first minutes
            rec.i8(bs + 0x420d7, 0)
            rec.i16(team + 0x24, pick([3000, 5999]))
            rec.i16(opp + 0x24, pick([8001, 9000]))
            rec.i8(team + 0x418, 1)
            g = mc.u32(team + 0x444)
            if g:
                rec.i32(g + 0x8cc, pick([0, 1, 2]))
            # the minute 7 or 8 (the line's window ends below the draw + 5)
            rec.i32(m + 0x6c8, (mc.u32(m + 0x6c8) & ~0x200000f0) | 0x20040)
            scale = struct.unpack('<d', bytes(mc.read(m + 0xa0f48, 8)))[0]
            if 0 < scale < 1e6:
                rec.i32(m + 0xac, int(pick([6.6, 7.0, 7.4, 8.0, 8.4]) * 480 / scale))
        rec.i32(m + 0x44, pick([0, 3, 1, mc.i32(m + 0x44)]))
    if P_(r, 0.2):
        n = pick([0, 1, 2, 3, -1])
        rec.i8(m + 0x42768, n)
        for k in range(max(0, n)):
            rec.i32(m + 0x426a0 + 4 * k, pick([0] + own))
    if P_(r, 0.06):
        rec.i8(m + 8, 1)
        # an incidents-only match decides its scorer before the goal (the
        # original reads his record without a test)
        if mc.u32(m + 0x42414) == 0 and own:
            rec.i32(m + 0x42414, pick(own))
        rec.i32(m + 0x6b4, r.randint(0, 120))
        if P_(r, 0.5):
            return M1.draws(rec, r, calls[0], 2)
        rec.i32(m + 0x6b4, r.randint(0, 120))
        rec.i32(m + 0x6b8, r.randint(0, 120))
        st0 = m + L.MATCH_RANDOM + 4
        rec.i32(st0 + 0x9c0, r.randint(600, 624))     # no twist within the call's draws (the talk lines draw hundreds)
        for _ in range(3):      # every draw 0 (the cells the call reads, found by a probe run)
            ds = [d for d in L.probe_draws(rec, *calls[0]) if d[0] == st0]
            for st, cell, n in ds:
                rec.i32(st + 4 * cell, L._untemper(0))
        return calls
    return M1.draws(rec, r, calls[0], 2)


def counts_on(n, how, rr):
    """Goal counts that reach the +0x840 hundred line with n goals added
    (this one and the match's before it), every line before it missing,
    and a misread of the test's first compare matching: `how` names the
    misread (the dword at +0x83d, +0x83b, +0x841 or +0x83f, or the two
    dwords below the player, -0x840 / -0x83c). Returns {offset: dword}
    or None."""
    for _ in range(20000):
        out = {}
        if how == 0x83d:
            # bytes 0x83d..0x840 = bytes 0x840..0x843
            d, c, b = rr.randrange(1, 128), rr.randrange(256), rr.randrange(256)
            v = d << 24 | c << 16 | b << 8 | d
            x = c << 24 | b << 16 | d << 8 | rr.randrange(256)
            c838 = rr.randrange(1000, 100000)
        elif how == 0x83b:
            # bytes 0x83b..0x83e = bytes 0x840..0x843
            v = rr.randrange(1 << 24, 1 << 31)
            v -= (v + n) % 100
            x = (rr.randrange(1, 128) << 24) | (v >> 8)
            c838 = ((v & 0xff) << 24) | rr.randrange(1000, 100000)
        elif how == 0x841:
            # bytes 0x841..0x844 = +0x83c: +0x844's low byte set to match
            v = rr.randrange(1 << 8, 1 << 31)
            v -= (v + n) % 100
            b844 = rr.randrange(1, 128)
            x = (v >> 8) | b844 << 24
            out[0x844] = None, b844
            c838 = rr.randrange(1000, 100000)
        elif how == 0x83f:
            # bytes 0x83f..0x842 = +0x83c: its top byte repeats v's byte 2
            v = rr.randrange(1 << 16, 1 << 23)
            v -= (v + n) % 100
            b0, b1, b2 = v & 0xff, v >> 8 & 0xff, v >> 16 & 0xff
            x = b2 << 24 | b1 << 16 | b0 << 8 | b2
            c838 = rr.randrange(1000, 100000)
        else:
            v = 100 * rr.randrange(1, 6) - n
            x = v + rr.choice([3, 7, 11])
            c838 = rr.randrange(1000, 3000)
            out[-0x840] = x, None
            out[-0x83c] = v, None
        if not (0 <= v < 1 << 31 and 0 <= x < 1 << 31 and 0 <= c838 < 1 << 31) or x == v:
            continue
        if (v + n) % 100 or v + n < 100:
            continue
        tot = c838 + n
        if tot in (1, 0x32) or (tot >= 100 and tot % 100 == 0):
            continue
        h2 = x + n
        if x != c838 and (h2 == 0x32 or (h2 >= 100 and h2 % 100 == 0)):
            continue
        out.update({0x838: (c838, None), 0x83c: (x, None), 0x840: (v, None)})
        return out
    return None


def probe_reads(rec, call, outs):
    """Run the call (fn 4.1.0, ecx, args) in the original on the case's
    memory, read the dwords at outs, and put memory back."""
    mc = rec.mc
    fn, ecx, args = call
    try:
        mc.call(fn, args, ecx=ecx)
        got = [mc.i32(a) for a in outs]
    except oracle_lib.OracleError:
        got = None
    for page in rec.dirty:
        mc.write(page << 12, bytes(rec.reference(page)))
    for a, hx in rec.writes:
        mc.write(a, bytes.fromhex(hx))
    mc.brk = rec.w.end
    mc.sizes = dict(rec.w.sizes)
    return got


CHANCE_410 = 0x008c83e0      # 008d2980 (chance value), 4.1.0


KILL_MODES = ['ver238', 'ver257', 'b188', 'dist', 'dist', 'a383', 'a388', 'b402', 'end', 'sum', 'sum', 'sum', 'b453', 'm613', 'm613',
              'recent', 'minute', 'minute', 'blame', 'blame', 'blame']


KILL2_MODES = ['d94', 'b180', 'b201', 'own', 'own', 'p458', 'take', 'take', 'head', 'head', 'feet', 'b464', 'sum2',
               'sum2', 'sum2', 'l2204']


def gen_goal_kill2(rec, r):
    """gen_goal_kill on the second set of edges (the mutants the first
    whole run left)."""
    return gen_goal_kill(rec, r, KILL2_MODES)


KILL3_MODES = ['p631', 'f6c8', 'at', 'at', 'at', 'left', 'left', 'left', 'crowd', 'crowd', 'crowd', 'crowd', 'w598']


def gen_goal_kill3(rec, r):
    """gen_goal_kill on the edges the second whole run left (the scoreline
    lines, the chant lines and the wrap-up)."""
    return gen_goal_kill(rec, r, KILL3_MODES)


def gen_goal_kill(rec, r, modes=None):
    """008d6f00 on the mutants the other groups leave: each case aims at one
    test and sets what it reads on its edge (with the other terms of its
    condition true): a scorer of 0 under a set byte just above the field
    (the misaligned reads), the scorer's or the shot's spot on the edges of
    the box and end tests, the shot's distance and the chance's base on
    their lines, goal counts whose misaligned neighbours match, the recent
    line ticks, the minute by the kept-minute flag, and the keeper's blame
    with the shot point in a cone so its angle passes 25."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    calls = gen_goal(rec, r)
    fn, mt, (team, rep) = calls[0]
    side = 0 if team == w.teams[0] else 1
    opp = w.teams[1 - side]
    own, their = M1.squad(mc, team), M1.squad(mc, opp)
    if not own or not their:
        return calls
    tick = mc.i32(m + 0xb0)
    ball = mc.u32(m + 0x68)
    mode = pick(modes or KILL_MODES)
    rep = pick([0, 0, 0, 1]) if mode not in ('b188', 'minute', 'recent', 'sum2', 'l2204', 'b201') + tuple(KILL3_MODES) \
        else pick([0, 0, 0, 0, 0, 1])
    f64 = lambda a: struct.unpack('<d', bytes(mc.read(a, 8)))[0]
    hl, per480 = f64(m + 0xa0f48), f64(0x00be8b00)

    def ticks_for(want, add=0.0):
        """the middle of the tick counts v with trunc(v * half * 1/480 + add) == want"""
        if not hl:
            return None
        v0 = int((want + 0.5 - add) / (hl * per480))
        vs = [v for v in range(max(0, v0 - 400), v0 + 400) if int(v * hl * per480 + add) == want]
        return vs[len(vs) // 2] if vs else None
    rec.i8(m + 8, 0)
    rec.i16(m + 6, pick([0xe0, mc.u16(m + 6)]))
    s = pick(own)
    nonshot = [0x12d, 0x12e, 0x12f, 0x130, 0x131, 0x136, 0x138, 0x139, 0x13c, 0x12b, 0x12c]
    isown = lambda q: mc.u32(m + 0x5ebc) == mc.u32(q + 0x6c)
    L_ = lambda q: mc.i32(q + 0x78)

    def scorer_path(q):
        """non-taken-over scoring by q: the last on the ball is q himself"""
        rec.i32(m + 0x42414, q)
        rec.i32(m + 0x42420, q)
        rec.i32(m + 0x42418, 0)
    if mode == 'b188':
        rec.i32(m + 0x42414, 0)
        rec.i8(m + 0x42413, r.randint(1, 255))
        rec.i32(m + 0x1a0, 0x130)
        if P_(r, 0.5):
            rec.i32(m + 0x5ec8, team)
            rec.i32(m + 0x5ed0, tick)
            rec.i32(m + 0x5ecc, pick([1, 8, 12]))
    elif mode == 'take':
        a = pick([q for q in own if q != s] or [s])
        rec.i32(m + 0x42414, s)
        rec.i32(m + 0x42420, a)
        rec.i32(m + 0x42418, 0)
        rec.i32(m + 0x1a0, pick(nonshot))
        rec.i32(m + 0x1b0, pick([181, 200, 251, 351, r.randint(181, 400)]))
        if P_(r, 0.5):
            rec.i32(a + 0x48, mc.i32(a + 0x80) + pick([219, 220, 221, -219, -220, -221]))
            dy = pick([100, 179, 1])
        else:
            rec.i32(a + 0x48, mc.i32(a + 0x80) + pick([0, 50, -50]))
            dy = pick([179, 180, 181])
        rec.i32(a + 0x4c, L_(a) - dy if isown(a) else dy)
    elif mode == 'dist':
        scorer_path(s)
        rec.i32(m + 0x1a0, pick(nonshot))
        rec.i32(m + 0x1b0, pick([224, 223, 225, 200, 201, 249, 250, 251, 199]))
        if P_(r, 0.3):
            rec.i32(s + 0x4c, L_(s) // 2)
        else:
            rec.i32(s + 0x48, mc.i32(s + 0x80) + pick([0, 30, 219, 220, 221, -219, -220, -221]))
            dy = pick([100, 179, 180, 181, 1])
            rec.i32(s + 0x4c, L_(s) - dy if isown(s) else dy)
    elif mode in ('a383', 'a388', 'end'):
        scorer_path(s)
        rec.i32(m + 0x1a0, pick(nonshot + [0x132]))
        cx = mc.i32(s + 0x80)
        if mode == 'a388':
            # the shot's distance on 200 with the rest of the test true
            rec.i32(m + 0x1b0, pick([199, 200, 201]))
            rec.i32(m + 0x1bc, pick([700, 701, 699, 1000]))
            rec.i32(m + 0x1ac, pick([20, 21, 19, 50]))
            dx, dy = pick([0, 50, 300]), pick([400, 181, 300])
        else:
            rec.i32(m + 0x1b0, pick([200, 250, 301, 350, 101, 99]))
            rec.i32(m + 0x1bc, pick([700, 701, 399, 500]))
            rec.i32(m + 0x1ac, pick([20, 50]))
            dx = pick([0, 50, 219, 220, 221, -219, -220, -221])
            dy = pick([179, 180, 181, 100])
        rec.i32(m + 0x1cc, cx + dx)
        rec.i32(m + 0x1d0, L_(s) - dy if isown(s) else dy)
        if mode == 'end':
            ty = pick([299, 300, 301, 449, 450, 451])
            rec.i32(s + 0x990, L_(s) - ty if isown(s) else ty)
            rec.i32(s + 0x98c, mc.i32(s + 0x48) + pick([300, -300, 500]))
    elif mode == 'd94':
        # the distance line's value (d + 25) / 50 * 5 where d + 26 is a fifty
        scorer_path(s)
        rec.i32(m + 0x1a0, pick(nonshot))
        rec.i32(m + 0x1b0, pick([274, 324, 374, 424, 273, 275]))
    elif mode == 'b180':
        # incidents only, no provider under a set byte
        rec.i8(m + 8, 1)
        rec.i32(m + 0x42414, s)
        rec.i32(m + 0x42674, 0)
        rec.i8(m + 0x42673, r.randint(1, 255))
    elif mode == 'b201':
        # the opponent remembered at +0x423fc within 80 ticks: his count
        # +0xb1c odd or even, the byte below it set
        q = pick(their)
        rec.i32(m + 0x423fc, q)
        rec.i32(m + 0x42404, tick - pick([0, 1, 79]))
        rec.i32(q + 0xb1c, pick([0, 1, 2, 3, 6, 7]))
        rec.i8(q + 0xb1b, pick([0, 0, r.randint(1, 255)]))
    elif mode == 'own':
        d = pick(their)
        if P_(r, 0.5):
            # the defender last on the ball: an own goal with a scorer or not
            rec.i32(m + 0x42418, d)
            rec.i32(m + 0x42420, d)
            if P_(r, 0.5):
                rec.i32(m + 0x42414, s)
            else:
                rec.i32(m + 0x42414, 0)
                rec.i8(m + 0x42413, r.randint(1, 255))
        else:
            # no scorer (a set byte above), another defender last on the ball
            rec.i16(m + 6, pick([0xcc, 0xe0]))
            rec.i32(m + 0x42418, d)
            rec.i32(m + 0x42420, pick([x for x in their if x != d] or [d]))
            rec.i32(m + 0x42414, 0)
            rec.i8(m + 0x42413, r.randint(1, 255))
        if P_(r, 0.5):
            rec.i32(m + 0x42674, pick([x for x in own if x != s] or [s]))
        else:
            rec.i32(m + 0x42674, 0)
            rec.i8(m + 0x42673, r.randint(1, 255))
        rec.i16(m + 0x42678, pick([0x00ff, -256, -1, 0, 0x7f80]))
    elif mode == 'p458':
        scorer_path(s)
        rec.i32(m + 0x42674, pick([x for x in own if x != s] or [s]))
        rec.i16(m + 0x42678, pick([0x00ff, -256, -1, 0, 0x7f80]))
    elif mode == 'head':
        # the last on the ball a defender, the ball's path inside the window;
        # the heading difference on 45 or the distance on 20 (the other test
        # false), or no scorer under a set byte
        rec.i32(m + 0x42420, pick(their))
        rec.i32(m + 0x42418, 0)
        if P_(r, 0.3):
            rec.i32(m + 0x42414, 0)
            rec.i8(m + 0x42413, r.randint(1, 255))
        else:
            rec.i32(m + 0x42414, s)
        b4 = mc.i32(ball + 4)
        rec.i32(m + 0x1bc, pick([0, 100, 300]))
        rec.i32(m + 0xf0, b4 - pick([0, 1, 8]))
        rec.i32(m + 0xf4, b4)
        h = r.randint(0, 359)
        rec.i16(ball + 0x3eec, h)
        x0, y0 = mc.i32(m + 0x1a4), mc.i32(m + 0x1a8)
        if P_(r, 0.5):
            rec.i16(m + 0x1c6, (h + pick([44, 45, 46, -44, -45, -46])) % 360)
            rec.i32(m + 0x6d0, x0 + 100)
            rec.i32(m + 0x6d4, y0)
        else:
            rec.i16(m + 0x1c6, (h + 90) % 360)
            k = pick([19, 20, 21])
            dx, dy = pick([(k, 0), (0, k), (-k, 0), (0, -k)])
            rec.i32(m + 0x6d0, x0 + dx)
            rec.i32(m + 0x6d4, y0 + dy)
        a = mc.u32(m + 0x42420)
        rec.i16(a + 0x882, mc.u16(a + 0x882) & ~1)
        rec.i32(a + 0x8f4, 0)
    elif mode == 'feet':
        # the run's distance (from his feet) on 200
        scorer_path(s)
        h = mc.i16(s + 0x50)
        if 0 <= h < 360:
            fd = 0x00dbf120 + h * 0x3c
            fx, fy = mc.i32(fd), mc.i32(fd + 4)
            dd = pick([199, 200, 201, 202])
            if P_(r, 0.5):
                rec.i32(s + 0x98c, mc.i32(s + 0x48) + fx + dd)
                rec.i32(s + 0x990, mc.i32(s + 0x4c) + fy)
            else:
                rec.i32(s + 0x98c, mc.i32(s + 0x48) + fx)
                rec.i32(s + 0x990, mc.i32(s + 0x4c) + fy + pick([dd, -dd]))
    elif mode == 'b464':
        rec.i32(ball + 0x3ef8, mc.i32(ball + 4) + pick([1, 5]))
        if P_(r, 0.5):
            rec.i32(ball + 0x3f00, 0)
            rec.i8(ball + 0x3eff, r.randint(1, 255))
        else:
            rec.i32(ball + 0x3f00, pick([0x1000000, 0x7f000000]))
            rec.i8(ball + 0x3eff, 0)
    elif mode == 'l2204':
        # the scorer's first goal of the match with the lines 0x2204 /
        # 0x21fd / 0x2205 allowed (form, rating and record counts past their
        # bounds, the line bytes clear)
        scorer_path(s)
        rec.i8(m + 0x41da8, 1)
        g = mc.u32(s + 0xc60)
        if g:
            rec.i8(g + 0xe, 0)
            rec.i8(g + 0x1f, pick([0, 0xc4, 0x9c]))
            rec.i8(g + 0x14, pick([0, 1, 2]))
            rec.i8(g + 0x34, pick([0, 2, 3]))
            rec.i8(g + 0x13, pick([0, 1, 3]))
        rec.i32(s + 0xa8c, pick([8000, 9999, 0x26ac]))
        rec.i32(s + 0xbac, pick([10, 11, 50]))
        for line in (0x2204, 0x21fd, 0x2205):
            rec.i8(m + 0x2d8 * mc.i8(s + 0x74) + line + 0x3fee5, pick([0, 0, 1]))
    elif mode == 'p631':
        # the provider is the scorer himself: dropped after the chance value
        # (his value over 3000) with the byte below the field set
        scorer_path(s)
        rec.i32(m + 0x42674, s)
        rec.i8(m + 0x42673, r.randint(1, 255))
        rec.i32(m + 0x1dc, 0)
        rec.i32(m + 0x5ed0, tick - 1)
        rec.i32(s + 0x944, tick)
        rec.i32(s + 0x988, tick)
        rec.i32(s + 0x93c, 0)
        rec.i32(s + 0x938, pick([3001, 5000, 9000]))
    elif mode == 'f6c8':
        rec.i32(m + 0x6c8, (mc.u32(m + 0x6c8) & ~0x1000000 & 0xffffffff) | 1)
    elif mode == 'at':
        # the teams' last-goal ticks one past a step tick + e * j (e from
        # the double -480 over the half length), the pressure lines off
        e = int(f64(0x00c42ba0) / hl) if hl else 0
        if tick & 1 and P_(r, 0.8):
            # an even step tick, so that the tick one past it is odd
            tick -= 1
            rec.i32(m + 0xb0, tick)
        rec.i32(opp + 0x598, 0)
        rec.i32(team + 0x598, 0)
        a, b = pick([(0, 1), (1, 2), (1, 0), (2, 0), (0, 0), (1, 1)])
        rec.i8(team + 0x4ac, a)
        rec.i8(opp + 0x4ac, b)
        rec.i8(team + 4, 0)
        rec.i8(opp + 4, 0)
        at = lambda j: tick + e * j
        if a + 1 == b:
            rec.i32(opp + 0x58c, at(3) + pick([1, 1, 0, 2]))
        else:
            rec.i32(opp + 0x58c, pick([tick - 100000, at(5) - 1]))
            rec.i32(team + 0x58c, at(pick([2, 3, 4, 5])) + pick([1, 1, 0, 2]))
    elif mode == 'left':
        # minutes left on 10 / 20 / 30 with one scored against two or three
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) & ~0x1000060 & 0xffffffff)
        rec.i8(m + 0x3c, 0)
        v = ticks_for(pick([21, 20, 22, 21, 11, 10, 31, 30]))
        if v is not None:
            rec.i32(m + 0xa0, tick + v)
        rec.i8(team + 0x4ac, 0)
        rec.i8(opp + 0x4ac, pick([2, 2, 3, 1]))
        rec.i8(team + 4, 0)
        rec.i8(opp + 4, 0)
    elif mode == 'crowd':
        # the chant lines: the records' counts one or two apart, the team
        # ahead, the minute on 6 or early, the manager figure +0x8cc set so
        # that its misaligned read differs in sign
        if mc.i32(m + 0x44) == 3:
            rec.i32(m + 0x44, 0)
        rec.i8(team + 0x4ac, 1)
        rec.i8(opp + 0x4ac, 0)
        rec.i8(team + 4, 0)
        rec.i8(opp + 4, 0)
        ro, rt = mc.u32(opp + 0x628), mc.u32(team + 0x628)
        if ro and rt:
            x, y = pick([(0, 1), (1, 0), (0, 2), (2, 0)])
            rec.i8(ro + 9, x)
            rec.i8(rt + 9, y)
        base = m + side * 0x2d8
        for o in (0x420d6, 0x420d7, 0x420d8, 0x420d9):
            rec.i8(base + o, 0)
        rec.i16(team + 0x24, pick([5999, 3000]))
        rec.i8(team + 0x418, 1)
        rec.i8(opp + 0x418, pick([0, 1]))
        g4, o4 = mc.u32(team + 0x444), mc.u32(opp + 0x444)
        if P_(r, 0.5):
            v = ticks_for(6, f64(0x00ab62b8))
            if v is not None:
                rec.i32(m + 0xac, v)
            rec.i16(opp + 0x24, 8001)
            if g4:
                rec.i32(g4 + 0x8cc, pick([0, 5]))
            if o4:
                rec.i32(o4 + 0x8cc, pick([0, 1]))
        else:
            v = ticks_for(pick([1, 2, 3]), f64(0x00ab62b8))
            if v is not None:
                rec.i32(m + 0xac, v)
            rec.i16(opp + 0x24, pick([100, 8000]))
            if g4:
                rec.i32(g4 + 0x8cc, pick([0x00800000, -0x80000000, 0x00ff0000, 3]))
    elif mode == 'w598':
        # the pressure figures cleared at the end: high bytes and the byte
        # below them set
        for t in (team, opp):
            rec.i32(t + 0x598, pick([0x01000010, 0x7f000000, 0, 2001]))
            rec.i8(t + 0x597, pick([0, r.randint(1, 255)]))
    elif mode == 'b402':
        scorer_path(s)
        if P_(r, 0.5):
            rec.i32(ball + 0x3f00, 0)
            rec.i8(ball + 0x3eff, r.randint(1, 255))
        else:
            rec.i32(ball + 0x3f00, pick([0x1000000, 0x7f000000]))
            rec.i8(ball + 0x3eff, 0)
    elif mode in ('sum', 'sum2'):
        # the chance value b and the sum on 3000: the chance's base c 5000,
        # b set through the scorer's +0x938 (b less its base, found by
        # running 008d2980 first), the provider's value d (his +0x938) so
        # that the sum b + d / 3 lands where wanted
        scorer_path(s)
        q = pick([x for x in own if x != s] or [0])
        rec.i32(m + 0x42674, q)
        rec.i32(team + 0x580, pick([5000, 4000, 3002] if mode == 'sum' else [3001, 3000, 5005, 5000, 5010, 4000]))
        rec.i32(team + 0x584, 0)
        rec.i32(m + 0x1dc, s)
        rec.i32(s + 0x938, 0)
        rec.i32(s + 0x988, tick)
        rec.i32(s + 0x944, tick)
        rec.i32(s + 0x93c, 0)
        if q:
            rec.i32(m + 0x5ed0, tick - 1)
            rec.i32(q + 0x944, tick)
            rec.i32(q + 0x988, tick)
            rec.i32(q + 0x93c, 0)
        if mode == 'sum2':
            # the chance-line thresholds: b on 5000, 3000 and 1500
            rec.i8(m + 0x41da8, 1)
            g = mc.u32(s + 0xc60)
            if g:
                rec.i8(g + 0xe, 0)
            for line in (0x2204, 0x21fd, 0x2205):
                rec.i8(m + 0x2d8 * mc.i8(s + 0x74) + line + 0x3fee5, pick([0, 1]))
        b, want = pick([(5000, 9000), (5001, 9000), (3000, 9000), (3001, 9000), (1500, 9000), (1501, 9000),
                        (5002, 9000), (3002, 9000)]) if mode == 'sum2' else pick([(2999, 3300), (3000, 3300), (3001, 3001), (3002, 3002), (3500, 2999), (3500, 3000),
                        (3500, 3001), (3500, 3002)])
        out = w.buf + 0x3a0

        def value(x):
            rec.i32(s + 0x938, x)
            got = probe_reads(rec, (CHANCE_410, m, [team, out, out + 4, out + 8, out + 0xc, 2]), [out + 4])
            return None if got is None else got[0]
        # b is scaled on the way (the shot kind's factors), so the base is
        # found by secant steps
        x0, x1 = b, 2 * b
        f0, f1 = value(x0), value(x1)
        for _ in range(12):
            if f0 is None or f1 is None or f1 == b:
                break
            if f1 == f0:
                x0, x1 = x1, x1 + (b - f1) + pick([-50, 50])
                f0, f1 = f1, value(x1)
                continue
            x2 = int(round(x1 + (b - f1) * (x1 - x0) / (f1 - f0)))
            x2 = max(-(1 << 30), min(1 << 30, x2))
            if x2 == x1:
                x2 += 1 if b > f1 else -1
            x0, f0, x1, f1 = x1, f1, x2, value(x2)
        if f1 is not None:
            rec.i32(s + 0x938, x1)
            if q:
                d = 3 * (want - b) if want < b else 300
                rec.i32(q + 0x938, d)
                got = probe_reads(rec, (CHANCE_410, m, [team, out, out + 4, out + 8, out + 0xc, 2]), [out + 8])
                if got is not None:
                    rec.i32(q + 0x938, 2 * d - got[0])
    elif mode == 'b453':
        rec.i32(m + 0x42674, 0)
        rec.i8(m + 0x42673, r.randint(1, 255))
    elif mode == 'm613':
        scorer_path(s)
        g = mc.u32(s + 0xc60)
        e = pick([0, 1, 2])
        if g:
            rec.i8(g + 0xe, e)
        n = e + 1          # the goal is counted before the lines, or added by a retold one
        got = counts_on(n, pick([0x83d, 0x83b, 0x841, 0x83f, 0]), r)
        rec.i8(team + 0x630, 0)
        rec.i32(s + 0x848, pick([1, 30]))
        rec.i32(s + 0x850, 3)
        for o, (dw, by) in (got or {}).items():
            if dw is not None:
                rec.i32(s + o, dw)
            else:
                rec.i8(s + o, by)
    elif mode == 'recent':
        # the lines 0x2203 / 0x2202 (pressure on a side late on): the
        # recent-line ticks of 0x2201..0x2204 either way, the pressure
        # figures on 2000, the side's clock figure +0x427a4 on its line
        rec.i8(m + 0x41da8, 1)
        for k in (0x2201, 0x2202, 0x2203, 0x2204):
            rec.i32(m + 0x38b70 + 4 * k, pick([tick, -100000]))
        rec.i32(opp + 0x598, pick([0x7d1, 3000, 0x7d0, 0]))
        rec.i32(team + 0x598, pick([0x7d1, 0x7d2, 0x7d0, 3000]))
        rec.i32(team - 0x598, pick([0, 5000]))
        rec.i8(team + 0x59c, pick([0, 0, 1]))
        home = team == mc.u32(m + 0x88)
        rec.i32(m + 0x427a4, pick([2999, 3000, 2000]) if (home ^ P_(r, 0.3)) else pick([7001, 7000, 9000]))
        rec.i8(team + 0x4ac, pick([0, 1]))
        rec.i8(opp + 0x4ac, pick([0, 1]))
        rec.i8(team + 4, 0)
        rec.i8(opp + 4, 0)
    elif mode == 'minute':
        # the kept minute (+0x4277c, read when flag 8 is set) on the lines,
        # the period stage (0x20000 with 0x10 / 0x40) both ways
        f = (mc.u32(m + 0x6c8) & ~0x10200f0 & 0xffffffff) | 8 | pick([0x20000, 0x20040, 0x20010, 0x20010, 0x20050])
        rec.i32(m + 0x6c8, f)
        # scores before the goal: one up after it, two up, level, or else
        a, b = pick([(0, 0), (1, 1), (0, 0), (1, 0), (2, 1), (0, 1), (1, 2), (3, 1), (0, 2)])
        lines = {1: [79, 80, 81, 109, 110, 111], 2: [69, 70, 71, 105, 106, 107], 0: [69, 70, 71, 100]}
        rec.i8(m + 0x4277c, pick(lines.get(a + 1 - b, [69, 70, 71, 80, 110])))
        rec.i8(m + 0x3c, pick([0, 0, 2]))
        rec.i8(team + 0x4ac, a)
        rec.i8(opp + 0x4ac, b)
        rec.i8(team + 4, 0)
        rec.i8(opp + 4, 0)
    elif mode == 'ver238':
        # the own-goal defender set and not the last on the ball: from
        # 0xcc the goal goes to the scorer
        rec.i16(m + 6, pick([0xcb, 0xcc, 0xcd]))
        a, d = pick(own), pick(their)
        rec.i32(m + 0x42414, pick([s, s, 0]))
        rec.i32(m + 0x42420, a)
        rec.i32(m + 0x42418, d)
    elif mode == 'ver257':
        # the last on the ball a defender, the ball's path within 16 ticks
        # (two steps of 8 from 0xcd, one before) and the heading close
        rec.i16(m + 6, pick([0xcb, 0xcc, 0xcd, 0xce]))
        rec.i32(m + 0x42414, s)
        rec.i32(m + 0x42420, pick(their))
        rec.i32(m + 0x42418, 0)
        rec.i32(m + 0x1bc, pick([500, 600, 699, 450, 550]))
        b4 = mc.i32(ball + 4)
        f0 = b4 - pick([8, 9, 12, 16, 17])
        rec.i32(m + 0xf0, f0)
        rec.i32(m + 0xf4, pick([f0, b4, b4 + 1]))
        h = r.randint(0, 359)
        rec.i16(ball + 0x3eec, h)
        rec.i16(m + 0x1c6, (h + pick([0, 10, -10, 45])) % 360)
    elif mode == 'blame':
        a = pick([q for q in own if q != s] or [s])
        rec.i32(m + 0x42414, s)
        rec.i32(m + 0x42420, a)
        rec.i32(m + 0x42418, 0)
        kp = mc.u32(m + 4 * (0x108fb - side))
        if kp:
            rec.i32(m + 0xd8, tick - 100)
            rec.i32(kp + 0x968, tick - 100)
            rec.i32(kp + 0x960, pick([0x325, 0]))
            bx, by = mc.i32(ball + 0x14), mc.i32(ball + 0x18)
            pitch = mc.u32(m + 0x7c)
            gx = mc.i32(pitch + 0x10)
            gy = mc.i32(pitch + 8) if team == mc.u32(m + 0x5ebc) else 0
            import math
            # the angle e = the cone's angle + (d - 60) (- 10 for +0x960
            # 0x325) aimed at 25 by d
            deg = r.randint(30, 54)
            th = math.atan2(gy - by, gx - bx) + math.radians(deg) * pick([1, -1])
            d = 85 - deg + (10 if mc.i32(kp + 0x960) == 0x325 else 0) + pick([-2, -1, 0, 0, 1, 2])
            d = max(30, min(59, d)) if P_(r, 0.9) else r.randint(1, 29)
            rec.i32(m + 0x1e0, bx + int(round(d * math.cos(th))))
            rec.i32(m + 0x1e4, by + int(round(d * math.sin(th))))
    return M1.draws(rec, r, (fn, mt, [team, rep]), 2)


# -- 008cdd60 ------------------------------------------------------------------------------

IS_FIELDS = (0xba0, 0xba4, 0xba8, 0xbb0, 0xbb8, 0xbc4, 0xbd0, 0xbe8, 0xbec, 0xc0c, 0xc10, 0x344, 0x348, 0x350)


def gen_incident(rec, r):
    """008cdd60 on the goal's worlds: a player (now and then none), his
    rating fields small, typical, negative or on the 5 / 8 thresholds, his
    team's record there or not, the two out-params in the scratch block."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    M3.set_logger(rec, r, 0.3)
    allp = [q for sq in squads(mc, w) for q in sq] or w.players
    p = pick(allp) if P_(r, 0.95) else 0
    if p:
        mode = r.random()
        for o in IS_FIELDS:
            if mode < 0.15:
                v = r.randint(-30, 30)
            elif mode < 0.4:
                v = r.randint(0, 40)
            elif mode < 0.7:
                v = pick([0, 1, 4, 5, 6, 7, 8, 9, 10, 15, 20])
            else:
                v = mc.i32(p + o)
            rec.i32(p + o, v)
        for o in (0xbe8, 0xc10):
            if P_(r, 0.4):
                rec.i32(p + o, pick([4, 5, 6, 8, 9, 40, 100]))
        if P_(r, 0.1):
            rec.i32(p + 0x6c, 0)
        elif P_(r, 0.1):
            rec.i32(mc.u32(p + 0x6c) + 0x628, 0)
        if P_(r, 0.2):
            # one side of the first comparison: the first sum well above or below the second
            k = pick([0, 1])
            for o in (0xba0, 0xbec, 0x348, 0x350):
                rec.i32(p + o, 60 if k else 0)
    # the out-params at the end of the spare buffer: its start may be the
    # random logger's step array (groups_p3m3.set_logger), which the call's
    # own draws extend by a few dozen entries only
    a, b = w.buf + 0x3f0, w.buf + 0x3f8
    rec.i32(a, r.getrandbits(32))
    rec.i32(b, r.getrandbits(32))
    return M1.draws(rec, r, (F(0x008cdd60), m, [p, a, b]), 3)


# -- draws steered one at a time ------------------------------------------------------------
# The draws of a call use the MATCH RANDOM's cells in a fixed order (the
# index counts down), so draw j always reads the same cell whatever the
# path. steer() probes the call in the original, asks plan(j, n, before)
# (before: the sizes of the earlier draws) for the tempered value of the
# first draw it has not set yet, writes that cell and probes again, since
# the path after it may change.

def y_for(n, v, edge=0):
    """A tempered value whose draw below n is v: the middle of v's band
    (edge 0), its top (edge 1: the draw below n + 1 then gives v + 1) or its
    bottom (edge -1: the draw below n - 1 gives v - 1)."""
    k = abs(n)
    if k == 0:
        return 0
    lo = -((-v << 31) // k)
    hi = -((-(v + 1) << 31) // k) - 1
    y = {0: (lo + hi) // 2, 1: hi, -1: lo}[edge]
    return max(0, min(0x7fffffff, y))


def steer(rec, r, call, plan, rounds=24):
    """Set the call's draws on the MATCH RANDOM by plan (see above); the
    state index is put far from a twist first."""
    m = rec.w.match
    st0 = m + L.MATCH_RANDOM + 4
    rec.i32(st0 + 0x9c0, r.randint(500, 624))
    done = set()
    for _ in range(rounds):
        ds = [(cell, n) for st, cell, n in L.probe_draws(rec, *call) if st == st0]
        moved = False
        for j, (cell, n) in enumerate(ds):
            if cell in done:
                continue
            done.add(cell)
            y = plan(j, n, [d[1] for d in ds[:j]])
            if y is not None:
                rec.i32(st0 + 4 * cell, L._untemper(y))
                moved = True
                break
        if not moved:
            break
    return [call]


def nth(before, n):
    """How many earlier draws were below n."""
    return sum(1 for k in before if k == n)


def gen_incident_kill(rec, r):
    """008cdd60 on the mutants the plain cases leave: the team's record
    pointer 0 under a set byte just below it (the save tests), the first
    sum exactly ten above the second with it even, and the big-chance chain
    driven by its draws to the compare against a draw below 100 with the
    value on the edge of that draw."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    allp = [q for sq in squads(mc, w) for q in sq] or w.players
    p = pick(allp)
    for o in IS_FIELDS:
        rec.i32(p + o, 0)
    a, b = w.buf + 0x3f0, w.buf + 0x3f8
    rec.i32(a, r.getrandbits(32))
    rec.i32(b, r.getrandbits(32))
    call = (F(0x008cdd60), m, [p, a, b])
    mode = pick(['rec', 'ten', 'big', 'big'])
    s = 2 * r.randint(3, 45)
    if mode == 'rec':
        t = mc.u32(p + 0x6c)
        rec.i32(t + 0x628, 0)
        rec.i32(t + 0x624, (mc.u32(t + 0x624) & 0xffffff) | (r.randint(1, 255) << 24))
        for o in IS_FIELDS:
            rec.i32(p + o, r.randint(0, 30))
        rec.i32(p + 0xc10, pick([9, 10, 20, 40]))
        rec.i32(p + 0xbe8, pick([6, 8, 20, 40]))
        return M1.draws(rec, r, call, 2)
    rec.i32(p + 0xba0, s // 2)
    rec.i32(p + 0xbec, s - s // 2)
    own = s + (10 if mode == 'ten' else pick([10, 11, 12, 20]))
    rec.i32(p + 0x348, own // 2)
    rec.i32(p + 0x350, own - own // 2)
    if mode == 'ten':
        M1.draws(rec, r, call, 2)
        return steer(rec, r, call, lambda j, n, bf: y_for(5, pick([1, 2, 3])) if j >= 3 and n == 5 and nth(bf[3:], 5) == 0 else None)

    def plan(j, n, bf):
        if j < 3:          # the three sums
            return None
        bf = bf[3:]
        if n == 5 and nth(bf, 5) == 0:
            return y_for(5, pick([1, 2, 3]))
        if n == 0x1e and nth(bf, 0x1e) == 0:
            return y_for(0x1e, 0)
        if n == 0x96 and nth(bf, 0x96) == 0:
            return y_for(0x96, r.randint(s + 1, 0x95))
        if n == 100 and nth(bf, 100) == 0:
            return y_for(100, s + pick([0, 0, -1]), 1)
        return None
    M1.draws(rec, r, call, 1)
    return steer(rec, r, call, plan)


# -- 008db2a0 ------------------------------------------------------------------------------

def padded_persons(mc, m):
    """Whose history padding 008db2a0 may fill with stack leftovers
    (groups_p2l.mask_padding): walk-off moves each team's own list
    (+0x4cc, count byte +0x528); at the start of extra time the restart
    set-up moves both squads (+0x534, count +0x568) and the tactical
    change both squads and benches (+0x44c, count byte +0x564); treating
    the injured moves physios (+0x448) and the officials and physios of
    the MATCH (+0x70..+0x84)."""
    out = []
    for t in (mc.u32(m + 0x88), mc.u32(m + 0x8c)):
        lists = [(0x4cc, mc.u8(t + 0x528)), (0x534, min(mc.u8(t + 0x568), 64)), (0x44c, mc.u8(t + 0x564))]
        for base, n in lists:
            if n >= 0x80:
                continue
            out += [mc.u32(t + base + 4 * j) for j in range(n)]
        out.append(mc.u32(t + 0x448))
    out += [mc.u32(m + o) for o in (0x70, 0x74, 0x78, 0x80, 0x84)]
    seen = []
    for q in out:
        if q and q not in seen:
            seen.append(q)
    return seen


def gen_fulltime(rec, r):
    """008db2a0: incidents only or the 2D match; one or two legs; the
    rules bits (extra time, replay / penalties, aggregate, away goals,
    none, the extra-time state flags, the shorter extra time); the score
    level or not, with the away goals and aggregate both ways; the
    competition kind for the managers' records; commentary on or off;
    the injured player (treated or not); the remembered restart players;
    the ball's path against its tick; the kick-off sides."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    home, away = w.teams
    own, their = squads(mc, w)
    allp = own + their
    M3.set_logger(rec, r, 0.3)
    rec.i8(m + 8, 1 if P_(r, 0.3) else 0)
    rec.i8(m + 0x3c, pick([0, 1, 2, 2]))
    bits = 0
    for b, p in ((1, 0.5), (2, 0.2), (0x10, 0.2), (0x40, 0.35), (0x100, 0.15), (4, 0.4), (0x20, 0.3),
                 (0x400, 0.3), (0x80, 0.4), (8, 0.1)):
        if P_(r, p):
            bits |= b
    if P_(r, 0.5):
        rec.i32(m + 0x38, bits)
    a, b = pick([(0, 0), (1, 1), (2, 2), (1, 0), (0, 1), (3, 1), (1, 3), (2, 1), (1, 2)])
    rec.i8(home + 0x4ac, a)
    rec.i8(away + 0x4ac, b)
    c, d = pick([(0, 0), (1, 1), (0, 1), (1, 0), (2, 1), (1, 2), (2, 0), (0, 2)])
    rec.i8(home + 4, c)
    rec.i8(away + 4, d)
    if P_(r, 0.5):
        rec.i8(away + 0x4ac, (a + c - d) & 0xff)          # level on the two legs
    agg = pick([0, 1, 2, 5])
    rec.i32(home + 8, agg)
    rec.i32(away + 8, pick([agg, agg, agg + 1, max(0, agg - 1)]))
    rec.i8(m + 0x30, pick([0xa, 0xb, 0xc, 0xd, 0xe, 0xf, 3, mc.u8(m + 0x30)]))
    rec.i8(m + 0x41da8, pick([0, 1, 1]))
    if P_(r, 0.4) and allp:
        q = pick(allp)
        rec.i32(m + 0x1f8, q)
        rec.i8(q + 0x8a8, pick([0, 0, 1]))
    elif P_(r, 0.3):
        rec.i32(m + 0x1f8, 0)
    for o in (0x42408, 0x423f8):
        if allp and P_(r, 0.4):
            rec.i32(m + o, pick(allp))
        elif P_(r, 0.3):
            rec.i32(m + o, 0)
    ball = mc.u32(m + 0x68)
    if P_(r, 0.5):
        t = mc.i32(ball + 8)
        rec.i32(ball + 0x3f20, t + pick([-1, 0, 1, 50]))
    tk = mc.i32(m + 0xb0)
    if P_(r, 0.4):
        rec.i32(m + 0x10c, tk + pick([-1, 0, 1, 100, -100]))
    for o in (0x5eb8, 0x5ebc):
        if P_(r, 0.5):
            rec.i32(m + o, pick([home, away]))
    # the minute (008d3da0): its flags +0x6c8 on entry, the kept minute
    # +0x4277c, the fixed minute +0x6b4 and the clock +0xac, so the minute
    # is odd or even and inside or on its clamps
    if P_(r, 0.5):
        rec.i32(m + 0x6c8, pick([0, 0x20, 0x40, 0x60, 0x80, 0xa0, 0x8, 0x8000000, 0x220208, 0x220261, 0x1220261,
                                 0x10220261, 0x8220200, r.getrandbits(32)]))
        rec.i8(m + 0x4277c, r.randint(0, 0x80))
        rec.i32(m + 0x6b4, r.randint(0, 0x80))
        scale = struct.unpack('<d', bytes(mc.read(m + 0xa0f48, 8)))[0]
        if 0 < scale < 1e6:
            rec.i32(m + 0xac, int(r.uniform(0, 0x80) * 480 / scale) + r.choice([-1, 0, 1]))
    # the fields the 2D branch clears hold something first
    if P_(r, 0.5):
        for o, vals in ((0x5edc, [0, 1, 0x10, r.getrandbits(32)]), (0x1ec, [0, 1, 0x1234]), (0x42410, allp or [1]),
                        (0x42414, allp or [1]), (0x42418, allp or [1]), (0x42420, allp or [1]), (0x42424, allp or [1]),
                        (0x42688, [0, 1, 0x7f7f7f7f]), (0x42684, [1, 0x7f7f7f7f]), (0x423e0, [0, 1, 0x7f7f7f7f]),
                        (0x423dc, [1, 0x7f7f7f7f]), (0x48, [1, 0x7f7f7f7f])):
            if P_(r, 0.7):
                rec.i32(m + o, pick(vals))
        for o in (0xcc, 0x6ce, 0xb8, 0x6cc, 0x6cd):
            if P_(r, 0.7):
                rec.i8(m + o, r.choice([1, 0x7f, 0xff]))
    # an empty event list: the event's own tick and time (-1) stand
    if P_(r, 0.15):
        rec.i16(m + 0x5eec + 0x3a980, 0)
    rec.p2l2_mask = padded_persons(mc, m)
    calls = [(F(0x008db2a0), m, [])]
    return M1.draws(rec, r, calls[0], 2)


# -- 008d9bf0 / 008d9ff0 ------------------------------------------------------------------

QUEUES = {True: (0x4242c, 0x42430, 0x424e0, 0x42538, 0x42488), False: (0x42550, 0x42554, 0x42604, 0x4265c, 0x425ac)}


def gen_decisions(first):
    """008d9bf0 (first) / 008d9ff0: both decision queues filled with players
    of both squads (on the pitch by +0x8a6 1 / 4 / 7 or not), some in both
    queues, kinds 0..3 (and junk), reason bytes; the side flag bit +0x882,
    the cautions and sent-off bytes of their records (a second caution
    sends off, queuing more), the teams' record byte +0x19, the advantage
    flags and the restart spot +0x6e4 on its 200 lines for queue A."""
    def gen(rec, r):
        w, mc, m = rec.w, rec.mc, rec.w.match
        pick = r.choice
        # no random logger: the managers' reactions draw past the spare
        # buffer's room and the step array would be reallocated from it
        home, away = w.teams
        allp = [q for sq in squads(mc, w) for q in sq]
        if not allp:
            return [(F(0x008d9bf0 if first else 0x008d9ff0), m, [])]
        both = []
        for side in (True, False):
            n_, pl, kd, rb, xx = QUEUES[side]
            n = pick([0, 1, 1, 2, 3, 4, 6]) if side == first else pick([0, 0, 1, 2, 3])
            rec.i32(m + n_, n)
            for i in range(max(n, 0) + 1):
                q = pick(both) if both and P_(r, 0.35) else pick(allp)
                if i < n:
                    rec.i32(m + pl + 4 * i, q)
                    both.append(q)
                rec.i32(m + kd + 4 * i, pick([0, 1, 2, 2, 3, 3, 4, -1]))
                rec.i8(m + rb + i, r.getrandbits(8))
                rec.i32(m + xx + 4 * i, r.getrandbits(32))
        for q in set(both):
            # the state moved only among the on-pitch ones (1 / 4 / 7): a
            # bench player marked on the pitch makes the managers' re-pick
            # (0096c760) run past its eleven
            if mc.u8(q + 0x8a6) in (1, 4, 7) and P_(r, 0.5):
                rec.i8(q + 0x8a6, pick([1, 1, 4, 7]))
            if P_(r, 0.4):
                rec.i16(q + 0x882, (mc.u16(q + 0x882) & ~1) | pick([0, 1]))
            cr = mc.u32(q + 0xc60)
            if cr:
                rec.i8(cr + 0x19, pick([0, 0, 1]))
                rec.i8(cr + 0x1a, pick([0, 0, 1, 2]))
        for t in (home, away):
            g = mc.u32(t + 0x628)
            if g and P_(r, 0.6):
                rec.i8(g + 0x19, pick([0, 1, 2]))
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) ^ (0x1000 if P_(r, 0.4) else 0) ^ (1 if P_(r, 0.2) else 0))
        # the slot just below each kind array (the last person slot) set,
        # the decision tick +0x104 and the byte past it holding something
        for side in (True, False):
            if P_(r, 0.4):
                rec.i32(m + QUEUES[side][2] - 4, pick([pick(allp), 2, 3, 1]))
        if P_(r, 0.5):
            rec.i32(m + 0x104, pick([0, mc.i32(m + 0xb0) + 50, 0x7fffff00]))
            rec.i8(m + 0x108, pick([0, r.randint(1, 255)]))
        if allp and P_(r, 0.5):
            q = pick(allp)
            rec.i32(m + 0x423f8, q)
            rec.i8(q + 0x9c4, pick([0x80, 0xff, 0, 0x7f]))
        elif P_(r, 0.2):
            rec.i32(m + 0x423f8, 0)
        rec.i32(m + 0x38, mc.u32(m + 0x38) ^ (0x200 if P_(r, 0.5) else 0))
        L_ = mc.i32(mc.u32(m + 0x7c) + 8)
        rec.i32(m + 0x6e4, pick([199, 200, 201, 299, 300, 301, 500, L_ - 199, L_ - 200, L_ - 201, L_ - 299,
                                 L_ - 300, L_ - 301]))
        if P_(r, 0.5):
            rec.i32(m + 0x5ebc, pick([home, away]))
        # the queued players' history padding near now zeroed: the knock
        # check and the walk off copy records forward, so the original's
        # stack leftovers (masked) would otherwise travel into records the
        # port copies from the world's own older bytes
        # (200 records: a walk off writes well ahead of now)
        rec.p2l2_mask = padded_persons(mc, m)
        zero_pad_near(rec, sorted(set(both)), 200)
        return M1.draws(rec, r, (F(0x008d9bf0 if first else 0x008d9ff0), m, []), 2)
    gen.__name__ = f'gen_decisions_{"a" if first else "b"}'
    return gen


# -- 008e23c0 ------------------------------------------------------------------------------

def zero_pad_near(rec, persons, n=64):
    """Zero the history padding of persons from just before now on (n
    records): what the call writes or copies there is then the original's
    stack leftovers (masked) against the port's zeros."""
    mc, m = rec.mc, rec.w.match
    now = mc.i32(m + 0xb0)
    for q in persons:
        h = mc.u32(q + 0x14) if q else 0
        if h:
            # inside the history (0x10680 bytes): a stale base puts now past
            # its end (the history is moved back to its start before writing)
            cap = 0x10680 // 0x1c
            i0 = now - mc.i32(q + 0x24) - 2
            starts = [max(0, min(i0, cap - n))] if 0 <= i0 + 2 < cap else [0]
            for s0 in starts:
                a = h + s0 * 0x1c
                rec.put(a, M3.zeroed_padding(bytes(mc.read(a, min(n, cap - s0) * 0x1c))))


def gen_physio(rec, r):
    """008e23c0: the physio (MATCH +0x78) at his patient (+0x88): the
    injury +0x98 around 1..4, the treatment figure +0x94 on 500 / 512, the
    stopped flag, the restart kind 5 with a taker or a flagged player at
    +0x423f8, the two walking-back spots odd and negative (the halving),
    the two arrival ticks either way."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    M3.set_logger(rec, r, 0.3)
    ph = mc.u32(m + 0x78)
    allp = [q for sq in squads(mc, w) for q in sq]
    pat = mc.u32(ph + 0x88) if ph else 0
    if ph and allp and P_(r, 0.3):
        pat = pick(allp)
        rec.i32(ph + 0x88, pat)
    if ph:
        rec.i32(ph + 0x98, pick([0, 1, 2, 3, 4, 5, -1, 1, 2]))
        rec.i32(ph + 0x94, pick([499, 500, 501, 511, 512, 513, 0, 1000, r.randint(0, 1200)]))
        if P_(r, 0.5):
            rec.i32(ph + 0x48, pick([-1, 1, -3, 3, r.randint(-700, 700)]))
            rec.i32(ph + 0x4c, pick([-1, 1, -3, 3, r.randint(-100, 1200)]))
        if pat and P_(r, 0.5):
            t = mc.i32(ph + 0x34)
            rec.i32(pat + 0x34, t + pick([-1, 0, 1, 50, -50]))
    rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) ^ (0x10000 if P_(r, 0.4) else 0))
    rec.i32(m + 0x5ec4, pick([5, 5, 4, 6, 0, mc.i32(m + 0x5ec4)]))
    rec.i32(m + 0x42424, pick([0, 0, pat or 1]))
    if mc.u32(m + 0x42424) == 0 and P_(r, 0.3):
        rec.i8(m + 0x42428, r.randint(1, 255))     # the byte past the taker field
    if P_(r, 0.2):
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) ^ 1)    # the bit below the stopped flag
    if allp and P_(r, 0.6):
        q = pick(allp)
        rec.i32(m + 0x423f8, q)
        rec.i32(q + 0x9c4, mc.u32(q + 0x9c4) ^ (0x200 if P_(r, 0.5) else 0))
    elif P_(r, 0.3):
        rec.i32(m + 0x423f8, 0)
    if P_(r, 0.5):
        rec.i32(m + 0x6e0, pick([-1, 1, 3, r.randint(-700, 700)]))
        rec.i32(m + 0x6e4, pick([-1, 1, 3, r.randint(-100, 1200)]))
    zero_pad_near(rec, [ph, pat])
    rec.p2l2_mask = list(dict.fromkeys([q for q in (ph, pat) if q] + padded_persons(mc, m)))
    return M1.draws(rec, r, (F(0x008e23c0), m, []), 2)


# -- 008daf30 ------------------------------------------------------------------------------

def gen_halftime(rec, r):
    """008daf30: incidents only or the 2D match; the clock against the
    minute lines (the kept minute by flag 8 now and then), the injured
    player (treated or not), the remembered restart players, the ball's
    path against its tick, the kick-off sides, commentary on or off, the
    tick +0x10c either side of now."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    home, away = w.teams
    allp = [q for sq in squads(mc, w) for q in sq]
    M3.set_logger(rec, r, 0.3)
    rec.i8(m + 8, 1 if P_(r, 0.25) else 0)
    rec.i8(m + 0x41da8, pick([0, 1, 1]))
    if P_(r, 0.4) and allp:
        q = pick(allp)
        rec.i32(m + 0x1f8, q)
        rec.i8(q + 0x8a8, pick([0, 0, 1]))
    elif P_(r, 0.3):
        rec.i32(m + 0x1f8, 0)
    for o in (0x42408, 0x423f8):
        if allp and P_(r, 0.4):
            rec.i32(m + o, pick(allp))
        elif P_(r, 0.3):
            rec.i32(m + o, 0)
    ball = mc.u32(m + 0x68)
    if P_(r, 0.5):
        rec.i32(ball + 0x3f20, mc.i32(ball + 8) + pick([-1, 0, 1, 50]))
    tk = mc.i32(m + 0xb0)
    if P_(r, 0.4):
        rec.i32(m + 0x10c, tk + pick([-1, 0, 1, 100, -100]))
    for o in (0x5eb8, 0x5ebc):
        if P_(r, 0.5):
            rec.i32(m + o, pick([home, away]))
    if P_(r, 0.5):
        rec.i32(m + 0x6c8, pick([0, 0x40, 0x20040, 0x8, 0x8000000, 0x220208, r.getrandbits(32)]))
        rec.i8(m + 0x4277c, r.randint(0, 0x80))
        rec.i32(m + 0x6b4, r.randint(0, 0x80))
        scale = struct.unpack('<d', bytes(mc.read(m + 0xa0f48, 8)))[0]
        if 0 < scale < 1e6:
            rec.i32(m + 0xac, int(r.uniform(0, 0x60) * 480 / scale) + r.choice([-1, 0, 1]))
    for t in (home, away):
        if P_(r, 0.4):
            rec.i8(t + 0x4ac, r.randint(0, 4))
    if P_(r, 0.6):
        # the fields reset here holding something (with their neighbours'
        # bytes set), so a reset one byte off shows: the restart players,
        # the restart words, the flag bytes +0x6cc..+0x6cf, +0x48 and
        # +0x5edc
        pp = lambda: pick(allp + [0]) if allp else 0
        for o in (0x42410, 0x42414, 0x42418, 0x4241c, 0x42424):
            rec.i32(m + o, pp())
        rec.i32(m + 0x42684, pick([0, 1, 0x01000000, 0x100]))
        rec.i32(m + 0x42688, pick([-1, 0, 3, 0x01020304]))
        rec.i8(m + 0x42683, pick([0, r.randint(1, 255)]))
        for o in (0x6cc, 0x6cd, 0x6ce, 0x6cf):
            rec.i8(m + o, pick([0, 0, 1, 0x80]))
        rec.i32(m + 0x48, pick([0, 1, 0x01000001]))
        rec.i8(m + 0x47, pick([0, r.randint(1, 255)]))
        rec.i32(m + 0x5edc, pick([-1, 0, 5]))
        if mc.u8(m + 8):
            o84 = mc.u32(m + 0x84)
            if o84:
                rec.i8(o84 + 0x4ac, r.randint(0, 3))
                rec.i8(o84 + 0x4ad, r.randint(0, 3))
    if P_(r, 0.15):
        rec.i16(m + 0x5eec + 0x3a980, 0)     # the event list empty (its "now" tick)
    rec.p2l2_mask = padded_persons(mc, m)
    return M1.draws(rec, r, (F(0x008daf30), m, []), 2)


# -- 008ead70 / 00982980 -------------------------------------------------------------------

MOD = 0x00d44428


def gen_attach(rec, r):
    """008ead70: the MATCH's seed pair at and around the RANDOM modulus,
    junk in the cleared block and the line count."""
    w, mc = rec.w, rec.mc
    pick = r.choice
    call = w.call
    h, mt = call['ecx'], call['args'][0]
    mod = mc.u32(MOD)
    for o in (0x427b0, 0x427b4):
        rec.i32(mt + o, pick([0, 1, mod - 1, mod, mod + 1, 0xffffffff, r.getrandbits(32), r.randint(0, 1000)]) & 0xffffffff)
    rec.i16(h + 0x3a980, r.getrandbits(16))
    for k in r.sample(range(0x2d8), 6):
        rec.i32(h + 0x3a984 + 4 * k, r.getrandbits(32))
    return [(F(0x008ead70), h, [mt])]


def gen_seed(rec, r):
    """00982980: a and b at and around the modulus."""
    w, mc = rec.w, rec.mc
    pick = r.choice
    call = w.call
    mod = mc.u32(MOD)
    v = lambda: pick([0, 1, mod - 1, mod, mod + 1, 2 * mod, 0xffffffff, 0x80000000, r.getrandbits(32), r.randint(0, 1000)]) & 0xffffffff
    return [(F(0x00982980), call['ecx'], [call['args'][0], v(), v()])]


# -- groups ------------------------------------------------------------------------------

GROUPS = {}


def _add(name, fn415, gen, weight, every=1, events=True, world=snap):
    ks = list(range(0, nsamples(fn415), every))
    for k in ks:
        GROUPS[f'm4-p3m7-{name}-s{k}'] = (world(fn415, k, events), gen, weight / max(1, len(ks)))


_add('goal', 0x008d6f00, gen_goal, 8.0)
_add('edges', 0x008d6f00, gen_goal_edges, 16.0)
_add('edgesb', 0x008d6f00, gen_goal_edges, 16.0)     # a second draw of the same generator (rare branch combinations)
_add('kill', 0x008d6f00, gen_goal_kill, 16.0)       # each case on one test's edge (the mutants the others leave)
_add('killb', 0x008d6f00, gen_goal_kill2, 16.0)     # the same on the edges the first whole run left
_add('killc', 0x008d6f00, gen_goal_kill3, 16.0)     # and on those the second run left
for _k in range(nsamples(0x008d6f00)):
    GROUPS[f'm4-p3m7-shot-s{_k}'] = (snap(0x008d6f00, _k), gen_incident, 8.0 / max(1, nsamples(0x008d6f00)))
    GROUPS[f'm4-p3m7-shotk-s{_k}'] = (snap(0x008d6f00, _k), gen_incident_kill, 8.0 / max(1, nsamples(0x008d6f00)))
_add('full', 0x008db2a0, gen_fulltime, 8.0, world=full_world)
_add('physio', 0x008e23c0, gen_physio, 8.0, world=full_world)
_add('half', 0x008daf30, gen_halftime, 8.0, world=full_world)
for _k in range(nsamples(0x008d6f00)):
    for _f, _n in ((True, 'qa'), (False, 'qb')):
        GROUPS[f'm4-p3m7-{_n}-s{_k}'] = (full_world(0x008d6f00, _k), gen_decisions(_f), 8.0 / max(1, nsamples(0x008d6f00)))
_add('attach', 0x008ead70, gen_attach, 0.3, events=False)
_add('seed', 0x00982980, gen_seed, 0.5, every=2, events=False)


def write_real(fns):
    """Replay the archived samples of fns (4.1.5) in the original; file the
    ones that reproduce as m4-p3m7-real-<fn>-<world>.json."""
    import check_samples
    from check_samples import Checker, world
    want = {f'{f:08x}' for f in fns}
    ck = Checker()
    stats = collections.defaultdict(lambda: [0, 0, None])
    out = collections.defaultdict(list)
    docs = []
    for b in sorted({FNS[f][3] for f in fns}):
        for f in sorted(glob.glob(os.path.join(M1.SAMPLES, b, '*.json'))):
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
                if fn == '008db2a0':
                    mc = ck.machine(w, doc['world_ref'])
                    L.mask_padding(mc, c, padded_persons(mc, c['calls'][0]['ecx']))
                out[(fn, doc['world_ref'])].append(c)
            else:
                st[1] += 1
                st[2] = st[2] or f'{os.path.basename(f)}: {why}'
    for old in glob.glob(os.path.join(oracle_lib.OUT, 'm4-p3m7-real-*.json')):
        if os.path.basename(old).split('-')[3] in want:
            os.remove(old)
    for (fn, ref), cases in out.items():
        group = f'm4-p3m7-real-{fn}-{os.path.basename(ref)[:-5]}'
        doc = {'format': 2, 'exe': '4.1.5', 'group': group, 'world_ref': f'match-samples/{ref}', 'cases': cases}
        with open(os.path.join(oracle_lib.OUT, group + '.json'), 'w') as fh:
            json.dump(doc, fh, separators=(',', ':'))
    for fn in sorted(want):
        ok, bad, why = stats[fn]
        print(f'{fn}: {ok} reproduce, {bad} do not' + (f' (first: {why})' if why else ''))


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['samples']:
        write_real([int(a, 16) for a in argv[1:]] or list(FNS))
    elif argv[:1] == ['cover']:
        n = int(argv[2]) if len(argv) > 2 else 200
        saved = (dict(M1.GROUPS), dict(M1.FNS), dict(M1.RETURNS))
        M1.GROUPS.clear()
        M1.GROUPS.update(GROUPS)
        M1.FNS.update({f: (v[0], v[1], v[2]) for f, v in FNS.items()})
        M1.RETURNS.update(RETURNS)
        M1.cover(int(argv[1], 16), n, argv[3] if len(argv) > 3 else 'm4-p3m7-')
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
