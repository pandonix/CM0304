"""P2-L5d fixture groups: 009274e0 (4.1.0 00918740), a player taking the
ball, on cm0304.exe 4.1.5.

Worlds are real match states (call samples of copy/fixtures/match-samples/4a,
as in groups_p2l.py) with the event-table stand-in of groups_p2l4.py. Cases
change the fields the function branches on: the previous holder (MATCH
+0x42420) and the passer (+0x42410) with its pass state (+0x9a4), the
MATCH's playmaker fields (+0x14c, +0x128, +0x144, +0x148), the person's
flags, the ball spot, the teams' possession figures, and reseed the RANDOMs.

  groups_p2l5d.py samples              real samples -> fixtures m4-p2l5d-real-*
  groups_p2l5d.py cover <group>[,<group>] [n]   branch coverage (union over the groups)

Functions are named by 4.1.0 address (oracle_lib.A maps them).
"""
import collections
import glob
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p2l as L                                # noqa: E402
import groups_p2l4 as L4                              # noqa: E402
from groups_p2l import reseed, scripted_draws, MATCH_RANDOM  # noqa: E402

FN415, FN410 = 0x009274e0, 0x00918740
SIZE = 5814
P2L5D = {FN415: FN410}

RETURNS = dict(L.RETURNS)
RETURNS[FN410] = None

WINNING = [0xcd, 0xd2, 0xd3, 0xc8, 0xd5, 0xd6, 0xc9]
KINDS = [0xe, 0x11, 0x13, 0x1a]


JUMP_TABLE = (0x00928b98, 0x00928bb9)     # the pass-state switch's tables, past the 0x1000 the guard allows


def guard_code_reads(mc):
    """groups_p2l4.guard_code_reads, with this function's own jump tables
    allowed (they sit 0x11fd bytes after the jump that reads them)."""
    from unicorn import UC_HOOK_MEM_READ
    from unicorn.x86_const import UC_X86_REG_EIP

    def hook(uc, access, addr, size, value, _):
        eip = uc.reg_read(UC_X86_REG_EIP)
        if abs(addr - eip) > 0x1000 and not JUMP_TABLE[0] <= addr <= JUMP_TABLE[1]:
            mc.fault = f'reads code memory {addr:#x} as data from eip {eip:#x}'
            uc.emu_stop()
    mc.uc.hook_add(UC_HOOK_MEM_READ, hook, begin=0x00401000, end=oracle_lib.IMAGE_LO - 1)


class TakeWorld(L4.EventWorld):
    def build(self):
        keep = L4.guard_code_reads
        L4.guard_code_reads = guard_code_reads
        try:
            super().build()
        finally:
            L4.guard_code_reads = keep


def snap(k):
    return type(f'TakeSnap_{FN415:08x}_{k}', (TakeWorld,), {'FN': FN415, 'K': k})


def gen_take(rec, r, mode=None):
    w, m, mc = rec.w, rec.w.match, rec.mc
    out = reseed(rec, r, MATCH_RANDOM) if r.random() < 0.7 else scripted_draws(rec, r, MATCH_RANDOM, 24, 0.4)
    p = r.choice(w.players) if r.random() < 0.8 else w.call['ecx']
    team = mc.u32(p + 0x6c)
    other = mc.u32(p + 0x70)
    mates = [q for q in w.players if mc.u32(q + 0x6c) == team and q != p] or w.players
    opps = [q for q in w.players if mc.u32(q + 0x6c) != team] or w.players
    L_ = mc.i32(p + 0x78)
    W_ = mc.i32(p + 0x7c)
    up = r.randint(0, 1)
    rec.i8(p + 0x5b, up)
    gy = L_ if up else 0                      # the end attacked
    # where the person stands: anywhere, or near the attacked end
    k = r.random()
    if k < 0.45:
        py = gy + (r.randint(-500, 0) if up else r.randint(0, 500))
    elif k < 0.55:
        py = gy + r.choice([-1, 1]) * r.choice([299, 300, 301, 449, 450, 451])
    else:
        py = r.randint(0, L_)
    px = r.choice([r.randint(0, W_), r.randint(W_ // 2 - 150, W_ // 2 + 150), r.randint(0, 60)])
    rec.i32(p + 0x48, px)
    rec.i32(p + 0x4c, py)
    rec.i32(p + 0x80, r.choice([W_ // 2, px + r.randint(-100, 100), r.randint(0, W_)]))
    rec.i16(p + 0x50, r.choice([r.randint(0, 359), 0 if up else 180, 180 if up else 0, r.randint(-30, 30) % 360]))
    sx, sy = mc.i32(m + 0x6e8) or 56, mc.i32(m + 0x6ec) or 58
    rec.i8(p + 0x8aa, max(0, min(11, px // sx)))
    rec.i8(p + 0x8ab, max(0, min(17, py // sy)))
    # the opposing keeper
    kp = mc.u32(other + 0x52c)
    if kp and r.random() < 0.7:
        rec.i32(kp + 0x4c, r.choice([gy + r.randint(-60, 60), py + r.randint(-40, 40), py + r.choice([-21, -20, -19, 19, 20, 21])]))
        rec.i32(kp + 0x48, r.choice([W_ // 2 + r.randint(-40, 40), r.randint(0, W_)]))
    # the person's flags
    rec.i8(p + 0x882, mc.u8(p + 0x882) & ~1 | (1 if r.random() < 0.25 else 0))
    rec.i8(p + 0x8a2, r.choice([0, 0, 1]))
    rec.i8(p + 0x9bb, r.choice([0, 1, 1]))
    rec.i32(p + 0x8b0, r.choice([0, 0, 1, r.randint(0, 200), 179, 180, r.randint(0, 50)]))
    rec.i8(p + 0x9c1, r.choice([0, 1]))
    rec.i8(p + 0x9c0, r.choice([0, 0, 1]))
    rec.i32(p + 0x84, r.choice([mc.i32(p + 0x84), r.randint(0, L_), py + r.randint(-50, 50)]))
    rec.i32(p + 0xb90, r.choice([mc.i32(p + 0xb90), r.randint(-5, 20), -5, -4]))
    rec.i32(p + 0xba8, r.choice([mc.i32(p + 0xba8), -2, -1, r.randint(-2, 20)]))
    rec.i32(p + 0xbd4, r.choice([mc.i32(p + 0xbd4), -2, -1, r.randint(-2, 20)]))
    rec.i32(p + 0xbec, r.choice([mc.i32(p + 0xbec), r.randint(0, 40)]))
    rec.i8(p + 0x818, r.choice([mc.u8(p + 0x818), r.randint(0, 40), r.randint(-20, 20) & 0xff, 0x80, 0x7f]))
    rec.i8(p + 0xb28, r.choice([0, 1]))
    rec.i32(p + 0xc68, r.choice([0, 0x40, mc.u32(p + 0xc68)]))
    rec.i32(p + 0x8f4, r.choice([mc.i32(p + 0x8f4)] * 3 + WINNING))
    rec.i32(p + 0xac4, r.choice([0, p, r.choice(w.players)]))
    rec.i32(p + 0x348, r.choice([mc.i32(p + 0x348), r.randint(1, 20), r.randint(15, 40)]))
    now = mc.i32(m + 0xb0)
    rec.i32(p + 0x944, r.choice([now - r.randint(0, 40), now - 8, now - 9, now - 24, now - 25, now]))
    rec.i32(p + 0x938, r.choice([mc.i32(p + 0x938), r.randint(-5000, 5000), r.randint(0, 10000)]))
    rec.i32(p + 0x77c, r.choice([mc.i32(p + 0x77c), -100, -101, r.randint(-300, 100)]))
    rec.i32(p + 0x94c, r.choice([now - r.randint(0, 200), now - 80, now - 81, 0]))
    rec.i8(p + 0x8ad, r.choice([0, 1]))
    # the MATCH
    rec.i16(m + 6, r.choice([mc.u16(m + 6)] * 2 + [0xc8, 0xc9, 0xcb, 0xcc, 0xd0, 0xd1, 0xd2, 0xd8, 0xd9, 0xe0]))
    rec.i8(m + 0x154, r.choice([0, 1, 1]))
    rec.i8(m + 0x1f5, r.choice([0, 1]))
    rec.i32(m + 0x148, r.choice([1000, 999, 1001, r.randint(0, 2000), r.randint(500, 1500), r.randint(-100, 3000),
                                 r.randint(20000, 40000)]))
    rec.i32(m + 0x128, r.choice([r.randint(0, 600), 200, 201, 0x15e, 0x15f, 399, 400, r.randint(-50, 1000)]))
    rec.i8(m + 0x144, r.choice([0, 1]))
    rec.i32(m + 0x14c, r.choice([p, p, 0, r.choice(w.players)]))
    rec.i32(m + 0x118, r.choice([mc.i32(m + 0x118)] * 3 + [0x6e, 0x6f, 0x70, 0x71, 0x79, 0]))
    rec.i32(m + 0x5ec0, r.choice([0, 1, r.randint(0, 100)]))
    rec.i32(m + 0x5ed4, r.choice([team, other, 0]))
    rec.i32(m + 0x5ebc, r.choice([team, other]))
    rec.i32(m + 0xe4, r.choice([now - r.randint(0, 100), now - 56, now - 57, 0]))
    rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) ^ (0x200 if r.random() < 0.3 else 0) ^ (0x10000 if r.random() < 0.1 else 0))
    for f in (0xa0de0, 0xa0de4, 0xa0de8, 0xa0ee8, 0xa0eec, 0xa0f7c):
        rec.i32(m + f, r.choice([mc.i32(m + f), r.randint(-600, 600), r.randint(0, 3000), r.randint(0, 40)]))
    rec.i32(m + 0x6d0, r.choice([px + r.randint(-20, 20), r.randint(0, W_)]))
    rec.i32(m + 0x6d4, r.choice([py + r.randint(-20, 20), r.randint(0, L_), gy + r.randint(-150, 150)]))
    o78 = mc.u32(m + 0x78)
    if o78:
        rec.i32(o78 + 0x88, r.choice([0, 0, 1, 0x100, r.getrandbits(32)]))
        rec.i32(o78 + 0x90, r.choice([0x200, 0x200, 0, mc.i32(o78 + 0x90)]))
        ball = mc.u32(m + 0x68)
        rec.i32(o78 + 0x9c, r.choice([mc.i32(ball + 4), mc.i32(ball + 4), r.randint(0, 3)]))
    ball = mc.u32(m + 0x68)
    rec.i32(ball + 0x3ef0, r.choice([0, 0, 1, mc.i32(ball + 0x3ef0)]))
    rec.i32(m + 0x423f8, r.choice([0, r.choice(w.players), p]))
    rec.i32(m + 0x42408, r.choice([0, r.choice(w.players)]))
    rec.i32(m + 0x42424, r.choice([0, 0, 0, p, r.choice(w.players)]))
    # fields the function only overwrites: start them non-zero
    for f, n in ((0x1fd, 1), (0x1fc, 1), (0x6ce, 1), (0x1f5, 0), (0x5ec4, 4), (0x42414, 4), (0x42418, 4), (0x42688, 4),
                 (0x42684, 4), (0x1f0, 4), (0x1ec, 4), (0x423e0, 4), (0x423dc, 4), (0x423d8, 4), (0xe8, 4), (0x42674, 4)):
        if n and r.random() < 0.6:
            v = r.choice([1, 0x55, r.getrandbits(8 * n)])
            (rec.i8 if n == 1 else rec.i32)(m + f, v)
    if r.random() < 0.6:
        rec.i16(m + 0x42678, r.getrandbits(16))
    for t in (team, other):
        if r.random() < 0.6:
            rec.i32(t + 0x584, r.choice([1, r.getrandbits(32)]))
            rec.i32(t + 0x588, r.getrandbits(32))
    for f, n in ((0x8ae, 1), (0x99c, 4), (0x948, 4), (0x988, 4), (0x98c, 4), (0x990, 4), (0x93c, 4), (0x9c4, 4), (0x9bc, 4)):
        if r.random() < 0.6:
            (rec.i8 if n == 1 else rec.i32)(p + f, r.choice([1, r.getrandbits(8 * n)]))
    if r.random() < 0.6:
        rec.i32(0x00dbf11c, r.getrandbits(32))     # the scratch global the receiver's distance goes to
    # the previous holder
    k = r.random()
    prev = 0 if k < 0.15 else r.choice(opps) if k < 0.6 else p if k < 0.75 else r.choice(mates)
    rec.i32(m + 0x42420, prev)
    if prev and prev != p:
        rec.i32(prev + 0x8f4, r.choice(WINNING + [mc.i32(prev + 0x8f4), 0]))
        rec.i8(prev + 0x882, mc.u8(prev + 0x882) & ~1 | (1 if r.random() < 0.4 else 0))
        rec.i32(prev + 0xac4, r.choice([prev, 0]))
    # the possession figures of both teams
    for t in (team, other):
        rec.i8(t + 0x570, r.choice([0, 1]))
        rec.i32(t + 0x574, r.choice([r.randint(-5, 10), r.randint(0, 3), 0]))
        rec.i32(t + 0x56c, r.choice([r.randint(0, 12), r.randint(-3, 3)]))
    cap = mc.u32(team + 0x444)
    if cap and r.random() < 0.5:
        rec.i32(cap + 0xcaa, mc.u32(cap + 0xcaa) ^ (0x40000 if r.random() < 0.5 else 0))
    cap2 = mc.u32(other + 0x444)
    if cap2 and r.random() < 0.5:
        rec.i32(cap2 + 0xcaa, mc.u32(cap2 + 0xcaa) ^ 0x10000)
    # the passer
    k = r.random()
    if mode == 'pass' or k < 0.6:
        q = r.choice(mates) if r.random() < 0.8 else r.choice(opps)
    elif k < 0.75:
        q = p
    else:
        q = 0
    rec.i32(m + 0x42410, q)
    if q and q != p:
        rec.i8(q + 0x9a4, r.choice(KINDS * 2 + [1, 0xf, 0x12, 0x14, 0x1b, r.randint(0, 255)]))
        rec.i8(q + 0x9a8, r.randint(0, 70))
        rec.i8(q + 0x9a9, r.randint(0, 110))
        rec.i32(q + 0x48, r.randint(0, W_))
        rec.i32(q + 0x4c, r.choice([r.randint(0, L_), py + r.randint(-300, 300)]))
        rec.i8(q + 0x5b, mc.u8(p + 0x5b) if mc.u32(q + 0x6c) == team else 1 - up)
        rec.i32(q + 0x938, r.choice([mc.i32(q + 0x938), r.randint(-1000, 1000)]))
        if mode == 'pass' and r.random() < 0.5:
            rec.i32(m + 0x42420, q)            # the passer was last on the ball
            rec.i8(m + 0x154, 1)
    if mode in ('pass', 'chance', 'back', 'bonus'):
        # receiver near the attacked end, the playmaker bonus in reach
        rec.i8(m + 0x154, 1)
        if r.random() < 0.6:
            rec.i32(m + 0x14c, p)
        rec.i8(p + 0x8a2, r.choice([0, 1, 1]))
        y = gy + (r.randint(-450, -1) if up else r.randint(1, 450))
        rec.i32(p + 0x4c, y)
        rec.i32(p + 0x48, r.choice([W_ // 2 + r.randint(-200, 200), r.randint(0, W_)]))
        if r.random() < 0.5:                  # in the far box (0xb4 deep, 0xdc either side of +0x80)
            y = gy + (r.randint(-0xb3, -1) if up else r.randint(1, 0xb3))
            rec.i32(p + 0x4c, y)
            rec.i32(p + 0x48, mc.i32(p + 0x80) + r.randint(-0xdb, 0xdb))
        if q and q != p and r.random() < 0.6:
            rec.i32(m + 0x42420, q)
            if r.random() < 0.8:
                rec.i32(q + 0x6c, team)
        if r.random() < 0.3:
            rec.i32(m + 0x118, r.choice([0x6e, 0x6f, 0x70, 0x71]))
    if mode == 'chance' and q and q != p:
        # next to goal, the through-ball cell (+0x9a8 * 10) off the box column
        rec.i8(q + 0x9a4, r.choice([0xe, 0xe, 0x13, 0x1a, 1]))
        cx = mc.i32(p + 0x80)
        rec.i32(p + 0x48, cx + r.randint(-60, 60))
        rec.i32(p + 0x4c, gy + (-r.randint(1, 110) if up else r.randint(1, 110)))
        rec.i8(q + 0x9a8, r.choice([max(0, (cx - 0xdc) // 10 - r.randint(0, 5)), min(255, (cx + 0xdc) // 10 + r.randint(0, 5)),
                                    r.randint(0, 70)]))
    if mode == 'back' and q and q != p:
        # a receiver in a poor spot within 450 of the attacked end (bl == 0)
        rec.i8(q + 0x9a4, r.choice([1, 0x1b, r.randint(0x14, 0x19)]))
        rec.i8(p + 0x8a2, 1)
        rec.i8(p + 0x9c1, 0)
        rec.i8(p + 0x9bb, 1)
        rec.i32(p + 0x8b0, r.choice([0, 0, 1]))
        rec.i32(m + 0x14c, p)
        y = gy - r.randint(300, 449) if up else gy + r.randint(300, 449)
        rec.i32(p + 0x4c, y)
        if kp:
            rec.i32(kp + 0x4c, gy)
        rec.i32(p + 0x84, r.choice([y, gy]))
        rec.i32(q + 0x48, r.randint(0, W_))
        rec.i32(q + 0x4c, r.choice([y + (-1 if up else 1) * r.randint(-50, 400), r.randint(0, L_)]))
        rec.i32(m + 0x128, r.choice([200, 201, 0x15e, 0x15f, r.randint(150, 400)]))
    flags = 0
    for bit, pr in ((1, 0.4), (0x20, 0.3), (0x800, 0.2), (0x1000, 0.3), (0x8000, 0.1), (0x4000, 0.1)):
        if r.random() < pr:
            flags |= bit
    if r.random() < 0.1:
        flags |= r.getrandbits(32)
    tag = r.choice([0, 1, 500, r.randint(-10, 1000)])
    if mode == 'tick':
        # a tick within 0x18 of INT_MIN: now - 0x18 wraps, so +0x944 can be
        # at least now - 8 and below now - 0x18 (the third decay rate)
        t = -0x80000000 + r.randint(0, 0x17)
        rec.i32(m + 0xb0, t)
        rec.i32(p + 0x944, r.choice([0, t, t + r.randint(-8, 100), r.randint(-1000, 1000)]))
        rec.i32(p + 0x94c, r.choice([0, t]))
        rec.i32(m + 0xe4, r.choice([0, t]))
    if mode == 'back':
        flags &= ~0x20
    if mode == 'bonus' and q and q != p:
        # the playmaker bonus: a good spot (+0x9c1), the default pass state,
        # every MATCH figure the amounts depend on
        flags &= ~0x20
        rec.i8(p + 0x9c1, 1)
        rec.i8(p + 0x8a2, 1)
        rec.i8(m + 0x154, 1)
        rec.i32(m + 0x14c, p if r.random() < 0.9 else 0)
        rec.i8(q + 0x9a4, r.choice([1, 0x1b, 0, r.randint(0x14, 0x19)]))
        rec.i8(m + 0x144, r.choice([0, 1]))
        rec.i32(m + 0x128, r.choice([399, 400, r.randint(400, 900), r.randint(0, 400)]))
        rec.i32(m + 0x118, r.choice([0, 0x6e, 0x6f, 0x70, 0x71, mc.i32(m + 0x118)]))
        rec.i16(m + 6, r.choice([0xd8, 0xd9, 0xda, 0xc8, 0xc9, mc.u16(m + 6)]))
        rec.i8(p + 0x9c0, r.choice([0, 1]))
        rec.i32(m + 0x148, r.choice([1000, r.randint(0, 3000), r.randint(19000, 32000), 20999, 21000, 21010, 11000, 11010]))
    if mode == 'run':
        # a free run: none of the early outs
        flags = (flags | r.choice([1, 0x1000])) & ~0x8020
        rec.i8(p + 0x8ad, 0)
        rec.i32(m + 0x42424, 0)
        rec.i32(m + 0x118, 0)
        rec.i32(p + 0x8f4, 0)
        rec.i8(p + 0x882, mc.u8(p + 0x882) & ~1)
        rec.i32(m + 0x6d0, r.randint(0, W_))
        rec.i32(m + 0x6d4, gy + (r.randint(400, 900) if not up else -r.randint(400, 900)))
        y = r.choice([L_ - gy + r.randint(-300, 300), r.randint(0, L_), gy + (r.randint(-500, -150) if up else r.randint(150, 500))])
        rec.i32(p + 0x4c, y)
        rec.i8(p + 0x8ab, max(0, min(17, y // sy)))
        rec.i32(p + 0x8b0, r.choice([0, r.randint(0, 20)]))
        rec.i8(p + 0x9bb, 1)
    if mode == 'box':
        # the box commentary at the end: in the attacked box
        rec.i8(p + 0x9c1, 1)
        y = gy + (r.randint(-170, -1) if up else r.randint(1, 170))
        rec.i32(p + 0x4c, y)
        rec.i32(p + 0x48, W_ // 2 + r.randint(-200, 200))
        rec.i32(m + 0xe4, now - r.randint(57, 400))
        rec.i32(p + 0x8b0, r.choice([0, 0, r.randint(0, 20)]))
        rec.i8(p + 0x9bb, 1)
    return out + [(FN410, p, [tag & 0xffffffff, flags & 0xffffffff])]


GROUPS = {
    'm4-p2l5d-take': (snap(0), gen_take, 0.3),
    'm4-p2l5d-take-b': (snap(8), gen_take, 0.15),
    'm4-p2l5d-take-c': (snap(16), gen_take, 0.15),
    'm4-p2l5d-take-d': (snap(24), gen_take, 0.15),
    'm4-p2l5d-take-e': (snap(32), gen_take, 0.15),
    'm4-p2l5d-pass': (snap(4), lambda rec, r: gen_take(rec, r, 'pass'), 0.3),
    'm4-p2l5d-pass-b': (snap(20), lambda rec, r: gen_take(rec, r, 'pass'), 0.2),
    'm4-p2l5d-run': (snap(12), lambda rec, r: gen_take(rec, r, 'run'), 0.2),
    'm4-p2l5d-run-b': (snap(28), lambda rec, r: gen_take(rec, r, 'run'), 0.15),
    'm4-p2l5d-box': (snap(2), lambda rec, r: gen_take(rec, r, 'box'), 0.15),
    'm4-p2l5d-chance': (snap(6), lambda rec, r: gen_take(rec, r, 'chance'), 0.2),
    'm4-p2l5d-chance-b': (snap(30), lambda rec, r: gen_take(rec, r, 'chance'), 0.15),
    'm4-p2l5d-back': (snap(10), lambda rec, r: gen_take(rec, r, 'back'), 0.2),
    'm4-p2l5d-back-b': (snap(26), lambda rec, r: gen_take(rec, r, 'back'), 0.15),
    'm4-p2l5d-bonus': (snap(14), lambda rec, r: gen_take(rec, r, 'bonus'), 0.2),
    'm4-p2l5d-bonus-b': (snap(34), lambda rec, r: gen_take(rec, r, 'bonus'), 0.15),
    'm4-p2l5d-tick': (snap(18), lambda rec, r: gen_take(rec, r, 'tick'), 0.05),
}


# -- real call samples -> fixtures ----------------------------------------------

def write_real(fns):
    """Replay the 4a samples of fns (4.1.5 addresses) in the original; file
    the ones that reproduce as m4-p2l5d-real-<fn>-<world>.json."""
    import check_samples
    from check_samples import Checker, world
    want = {f'{f:08x}' for f in fns}
    ck = Checker()
    stats = collections.defaultdict(lambda: [0, 0, None])
    out = collections.defaultdict(list)
    files = sorted(glob.glob(os.path.join(L.SAMPLES, '4a', '*.json')))
    docs = [(f, json.load(open(f))) for f in files]
    docs.sort(key=lambda d: d[1]['world_ref'])
    for f, doc in docs:
        cases = [c for c in doc['cases'] if c['calls'][0]['fn'] in want]
        if not cases:
            continue
        w = world(doc['world_ref'])
        for c in cases:
            fn = c['calls'][0]['fn']
            try:
                why = ck.run(w, c, doc['world_ref'])
            except check_samples.OracleError as e:
                why = str(e)[:100]
            st = stats[fn]
            if why is None:
                st[0] += 1
                c = dict(c)
                c['calls'] = [dict(c['calls'][0], ret=oracle_lib.ret_value(RETURNS[P2L5D[int(fn, 16)]], c['eax']))]
                out[(fn, doc['world_ref'])].append(c)
            else:
                st[1] += 1
                st[2] = st[2] or f'{os.path.basename(f)}: {why}'
    for (fn, ref), cases in out.items():
        wname = os.path.basename(ref)[:-5]
        group = f'm4-p2l5d-real-{fn}-{wname}'
        doc = {'format': 2, 'exe': '4.1.5', 'group': group, 'world_ref': f'match-samples/{ref}', 'cases': cases}
        with open(os.path.join(oracle_lib.OUT, group + '.json'), 'w') as fh:
            json.dump(doc, fh, separators=(',', ':'))
    for fn in sorted(want):
        ok, bad, why = stats[fn]
        print(f'{fn}: {ok} reproduce, {bad} do not' + (f' (first: {why})' if why else ''))


# -- branch coverage --------------------------------------------------------------

def cover(groups, n):
    """Conditional-branch coverage of 009274e0 over the groups (n cases
    each, the generators' own seeds), as a union."""
    import random
    from unicorn import UC_HOOK_CODE
    from oracle_lib import Recorder, TargetMachine
    jumps = L.branches(FN415, SIZE)
    seen = set()
    lo, hi = FN415, FN415 + SIZE
    for group in groups:
        world_cls, gen, _ = GROUPS[group]
        mc = TargetMachine()
        r = random.Random(f'1:{group}')
        w = world_cls(mc, r)
        rec = Recorder(w, RETURNS)
        state = {'prev': None}

        def hook(uc, addr, size, _):
            p = state['prev']
            if p in jumps:
                seen.add((p, addr))
            state['prev'] = addr
        mc.uc.hook_add(UC_HOOK_CODE, hook, begin=lo, end=hi)
        faults = 0
        first = None
        for _ in range(n):
            case, err = rec.run(gen(rec, r))
            faults += case is None
            first = first or err
        print(f'{group}: {n} cases, {faults} faults' + (f' (first: {first})' if first else ''))
    total = 2 * len(jumps)
    hit = sum(1 for a, (t, ft) in jumps.items() for d in (t, ft) if (a, d) in seen)
    missing = [f'{a:08x}{"T" if d == t else "F"}' for a, (t, ft) in sorted(jumps.items())
               for d in (t, ft) if (a, d) not in seen]
    print(f'branch directions {hit}/{total}')
    if missing:
        print('  not taken:', ' '.join(missing))


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['samples']:
        write_real([FN415])
    elif argv[:1] == ['cover']:
        groups = [g for g in argv[1].split(',') if g]
        n = int(argv[2]) if len(argv) > 2 else 500
        cover(groups, n)
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
