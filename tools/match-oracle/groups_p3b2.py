"""P3-B2 fixture groups (batch 4b on cm0304.exe 4.1.5): 00920200 (4.1.0
009160f0), pass or clear, ported to src/core/pass-or-clear.js; later the
blocks of 00933990 after P0 (src/core/kick-plan.js).

Worlds are real match states just before the archived 4a call samples of
00920200. Cases take the sample's player or another one, change the fields
the function branches on (on thresholds on purpose), reseed the match
RANDOM and call it.

    groups_p3b2.py cover <group>[,<group>] [n]    branch-direction coverage (union)
    groups_p3b2.py samples                        real samples that reproduce -> m4-p3b2-real-*
"""
import collections
import glob
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
from oracle_lib import rand_i32                       # noqa: E402
import groups_p2l as L                                # noqa: E402
from groups_p2l import snap, reseed, scripted_draws, MATCH_RANDOM  # noqa: E402

CLEAR415, CLEAR410, CLEAR_SIZE = 0x00920200, 0x009160f0, 4878
RETURNS = dict(L.RETURNS)
RETURNS[CLEAR410] = None


def start(rec, r):
    if r.random() < 0.75:
        return reseed(rec, r, MATCH_RANDOM)
    return scripted_draws(rec, r, MATCH_RANDOM, k=40, zero=0.4)


def fuzz_clear(rec, r, p):
    """The fields 00920200 branches on (and some choose_pass reads, so that
    it finds no pass more often)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    Lh, W, cx = mc.i32(p + 0x78), mc.i32(p + 0x7c), mc.i32(p + 0x80)
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    rec.i8(p + 0x8af, 1 if P(0.45) else 0)
    for o in (0xb90, 0xbe8, 0xbbc, 0xbd0):
        if P(0.4):
            rec.i32(p + o, pick([-5, -4, -3, -2, -1, 0, 0, 1, 2, 5, 10, 20, r.randint(0, 20)]))
    if P(0.5):
        rec.i32(p + 0x9bc, pick([-1000, -800, -500, -300, -100, -40, -41, -39, 0, 40, 41, 100, 200, 201, 199,
                                 r.randint(-1200, 300), rand_i32(r) >> 20]))
    if P(0.4):
        v = r.randint(0, 20)
        rec.i32(p + 0xc4c, v)
        rec.i32(p + 0xc50, pick([v, v - 1, v + 1, r.randint(0, 20)]))
        rec.i32(p + 0xc54, pick([0, 1, 10, 19, 20, 21, r.randint(0, 20), r.randint(-40, 60)]))
    if P(0.3):
        rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) ^ 0x100)
    if P(0.3):
        rec.i32(p + 0x344, pick([0, 1, 5, 10, 20, r.randint(0, 30)]))
    if P(0.4):
        rec.i8(p + 0x5b, pick([0, 1]))
    if P(0.6):
        rec.i16(p + 0x50, pick([r.randint(0, 359), 0, 90, 180, 270, 359, 1, 179, 181]))
    if P(0.7):
        k = r.random()
        if k < 0.3:
            # at a goal line, in or beside the mouth
            y = pick([r.randint(0, 80), 59, 60, 61, r.randint(0, 400), 299, 300, 301])
            y = pick([y, Lh - y])
            x = cx + pick([r.randint(-120, 120), -100, -99, 99, 100, -101, 101])
        elif k < 0.6:
            # near a touch line
            x = pick([r.randint(0, 250), W - r.randint(0, 250)])
            y = r.randint(0, Lh)
        else:
            x, y = r.randint(0, W), r.randint(0, Lh)
        rec.i32(p + 0x48, x)
        rec.i32(p + 0x4c, y)
    if P(0.3):
        rec.i32(p + 0x84, mc.i32(p + 0x4c) + pick([-1, 0, 1, r.randint(-300, 300)]))
    if P(0.3):
        rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~0x740) | pick([0, 0x40, 0x100, 0x140, 0x240, 0x440, 0x700]))
    if P(0.4):
        rec.i32(m + 0x5ebc, pick([team, opp]))
    if P(0.3):
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) ^ pick([0x200, 0x1000, 0x400, 0x1400, 0x20000]))
    if P(0.5):
        rec.i32(m + 0x6d8, pick([0, 1, 2, 3, 5, 8, 10, 12, 15, r.randint(0, 25)]))
    if P(0.5):
        k = r.random()
        if k < 0.35:          # the ball in a box
            gy = pick([r.randint(0, 180), Lh - r.randint(0, 180)])
            bx = cx + r.randint(-220, 220)
        else:
            gy, bx = r.randint(0, Lh), r.randint(0, W)
        rec.i32(m + 0x6d0, bx)
        rec.i32(m + 0x6d4, gy)
    if P(0.3):
        # team-mates far away or marked: fewer passes
        n = mc.i32(team + 0x568)
        for j in range(n):
            q = mc.u32(team + 0x534 + 4 * j)
            if q and q != p and P(0.6):
                rec.i32(q + 0x48, pick([0, W, r.randint(0, W)]))
                rec.i32(q + 0x4c, pick([0, Lh, r.randint(0, Lh)]))


def gen_clear(rec, r):
    w = rec.w
    out = start(rec, r)
    p = w.call['ecx'] if r.random() < 0.4 else r.choice(w.players)
    if r.random() < 0.9:
        fuzz_clear(rec, r, p)
    arg = r.choice([0, 1, 1])
    return out + [(CLEAR410, p, [arg])]


def narrow(rec, r, p):
    """A narrow arc (searches that fail): a large shift sV = 20 - +0xc54
    with c4c > c50. The original does not wrap the arc start (sV - half +
    heading, half >= 60) above 359, so the heading is kept low enough for
    it to stay a heading (beyond, the drift table is read past its end and
    the targets are garbage)."""
    mc = rec.mc
    v = r.randint(0, 20)
    rec.i32(p + 0xc4c, v + 1)
    rec.i32(p + 0xc50, v)
    c = r.randint(-60, -10)
    rec.i32(p + 0xc54, c)
    sv = 20 - c
    h = mc.u16(p + 0x50) % 360
    if h + sv - 60 > 359:
        h = r.randint(0, 419 - sv)
    rec.i16(p + 0x50, h)


def gen_edge(rec, r):
    """gen_clear with an outfield player at a goal line (inside or beyond
    it, the heading along the line now and then), a very poor or no +0x9bc
    error and few draws left: the search fallbacks and the clamps."""
    calls = gen_clear(rec, r)
    w, mc, m = rec.w, rec.mc, rec.w.match
    p = calls[-1][1]
    pick = r.choice
    Lh, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
    rec.i8(p + 0x8af, 1 if r.random() < 0.2 else 0)
    k = r.random()
    if k < 0.5:
        y = pick([r.randint(0, 59), 59, 60, r.randint(-30, -1), 0])
        y = pick([y, Lh - y])
        rec.i32(p + 0x4c, y)
        rec.i32(p + 0x48, cx + pick([r.randint(-99, 99), -100, 100, r.randint(-300, 300)]))
        if y < 0 or y > Lh or r.random() < 0.3:
            rec.i16(p + 0x50, pick([90, 270, 0, 180, r.randint(0, 359)]))
        rec.i32(m + 0x5ebc, pick([mc.u32(p + 0x6c), mc.u32(p + 0x70)]))
    if r.random() < 0.4:
        rec.i32(p + 0x9bc, pick([-1000, -2000, -5000, -1200, r.randint(-3000, -900)]))
    if r.random() < 0.3:
        rec.i32(p + 0xb90, pick([-5, -6, -4]))
    if r.random() < 0.3:
        rec.i16(p + 0x50, pick([340, 345, 350, 355, 359, 5, 10, 15, 175, 185, r.randint(0, 359)]))
    if r.random() < 0.4:
        narrow(rec, r, p)
    return calls


def gen_mouth(rec, r):
    """An outfield player in a goal mouth (within 100 of the centre line,
    60 of a goal line), a narrow arc pointed along an axis: the searches
    that fail and widen up to lim 6."""
    calls = gen_clear(rec, r)
    w, mc, m = rec.w, rec.mc, rec.w.match
    p = calls[-1][1]
    pick = r.choice
    Lh, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
    rec.i8(p + 0x8af, 0)
    y = r.randint(0, 59)
    rec.i32(p + 0x4c, pick([y, Lh - y]))
    rec.i32(p + 0x48, cx + r.randint(-99, 99))
    rec.i32(m + 0x5ebc, pick([mc.u32(p + 0x6c), mc.u32(p + 0x70)]))
    rec.i8(p + 0x5b, pick([0, 1]))
    rec.i16(p + 0x50, (pick([0, 90, 180, 270]) + r.randint(-25, 25)) % 360)
    narrow(rec, r, p)
    if r.random() < 0.7:
        rec.i32(p + 0xb90, r.randint(0, 20))
    return calls


GROUPS = {}
for k in range(1, 14, 2):
    GROUPS[f'm4-p3b2-mouth-{k:02d}'] = (snap(CLEAR415, k), gen_mouth, 0.1)
for k in range(14):
    GROUPS[f'm4-p3b2-clear-{k:02d}'] = (snap(CLEAR415, k), gen_clear, 0.12)
for k in range(0, 14, 2):
    GROUPS[f'm4-p3b2-edge-{k:02d}'] = (snap(CLEAR415, k), gen_edge, 0.1)


# -- 00933990, the kick plan: frontier probes ------------------------------------------
#
# A frontier probe case passes PROBE and the address of a dump area whose
# first dword is FRONTIER (as groups_p3b.py does with a stop address). The
# original runs until it reaches a label the port has not ported yet (the
# frontier, read from kick-plan.js: jump targets of the run loop without a
# case of their own); there the frame bytes it wrote (0x10..0xd3) go to the
# dump, the label to dump + 0xe0, and the call returns. The port does the
# same. A case that returns before reaching the frontier is compared whole.

import re                                             # noqa: E402
import groups_p3b as PB                               # noqa: E402

PLAN415, PLAN410, PLAN_SIZE = PB.PLAN415, PB.PLAN410, 42501
RETURNS[PLAN410] = None
FRONTIER = 0xffffffff
RESUME = 0xfffffffe       # dump + 0xe0: label, then ebx ebp edi eax ecx edx; frame at 0x10..0xd3
KP_JS = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src', 'core', 'kick-plan.js')


def frontier():
    src = open(KP_JS).read()
    cases = {int(a, 16) for a in re.findall(r'case 0x([0-9a-f]+):', src)}
    targets = {int(a, 16) for a in re.findall(r'\bat = 0x([0-9a-f]+);', src)}
    return targets - cases


def install_frontier(rec):
    from unicorn import UC_HOOK_CODE, UC_HOOK_MEM_WRITE
    from unicorn.x86_const import (UC_X86_REG_ESP, UC_X86_REG_EIP, UC_X86_REG_EBX, UC_X86_REG_EBP,
                                   UC_X86_REG_EDI, UC_X86_REG_ESI, UC_X86_REG_EAX, UC_X86_REG_ECX,
                                   UC_X86_REG_EDX)
    RESUME_REGS = [UC_X86_REG_EBX, UC_X86_REG_EBP, UC_X86_REG_EDI, UC_X86_REG_EAX, UC_X86_REG_ECX,
                   UC_X86_REG_EDX]
    w, mc = rec.w, rec.mc
    if getattr(w, 'front_hooks', False):
        return
    w.front_hooks = True
    stops = frontier()
    st = {'base': None, 'mask': set()}

    def entry(uc, addr, size, _):
        esp = uc.reg_read(UC_X86_REG_ESP)
        arg2 = int.from_bytes(uc.mem_read(esp + 8, 4), 'little')
        arg3 = int.from_bytes(uc.mem_read(esp + 12, 4), 'little')
        st['base'] = None
        st['mask'] = set()
        if arg2 != PB.PROBE or arg3 != w.dump:
            return
        mode = int.from_bytes(uc.mem_read(w.dump, 4), 'little')
        if mode == FRONTIER:
            st['base'] = esp - PB.FRAME
        elif mode == RESUME:
            # Enter at a label with the frame and registers from the dump,
            # as if the code before it had run (the prologue's pushes too).
            b = esp - PB.FRAME
            regs = [UC_X86_REG_EDI, UC_X86_REG_ESI, UC_X86_REG_EBP, UC_X86_REG_EBX]
            for k, reg in enumerate(regs):
                uc.mem_write(b + 4 * k, uc.reg_read(reg).to_bytes(4, 'little'))
            uc.mem_write(b + 0x10, bytes(uc.mem_read(w.dump + 0x10, 0xc4)))
            uc.reg_write(UC_X86_REG_ESI, uc.reg_read(UC_X86_REG_ECX))
            d = bytes(uc.mem_read(w.dump + 0xe0, 0x1c))
            val = [int.from_bytes(d[k:k + 4], 'little') for k in range(0, 0x1c, 4)]
            for reg, v in zip(RESUME_REGS, val[1:]):
                uc.reg_write(reg, v)
            st['base'] = b
            uc.reg_write(UC_X86_REG_ESP, b)
            uc.reg_write(UC_X86_REG_EIP, val[0])

    def write(uc, access, addr, size, value, _):
        b = st['base']
        if b is not None and b <= addr < b + 0xdc:
            for k in range(size):
                st['mask'].add(addr + k - b)

    def code(uc, addr, size, _):
        b = st['base']
        if b is None or addr not in stops:
            return
        data = bytes(uc.mem_read(b, 0xdc))
        for o in sorted(st['mask']):
            if 0x10 <= o < 0xd4:
                uc.mem_write(w.dump + o, data[o:o + 1])
        uc.mem_write(w.dump + 0xe0, addr.to_bytes(4, 'little'))
        rec.dirty.add(w.dump >> 12)
        rec.dirty.add((w.dump + 0xff) >> 12)
        st['base'] = None
        uc.reg_write(UC_X86_REG_ESP, b + PB.FRAME)
        uc.reg_write(UC_X86_REG_EIP, 0x00933c3a)          # ret 4
    mc.uc.hook_add(UC_HOOK_CODE, entry, begin=PLAN415, end=PLAN415)
    mc.uc.hook_add(UC_HOOK_MEM_WRITE, write)
    mc.uc.hook_add(UC_HOOK_CODE, code, begin=PLAN415, end=PLAN415 + PLAN_SIZE - 1)


def fuzz_plan(rec, r, p):
    """The fields the ported blocks branch on, on their thresholds now and
    then (P0's own through PB.gen_p0)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    Lh, W, cx = mc.i32(p + 0x78), mc.i32(p + 0x7c), mc.i32(p + 0x80)
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    if P(0.5):
        # the ball near a line or a goal
        k = r.random()
        if k < 0.25:
            bx, by = pick([r.randint(0, 12), W - r.randint(0, 12)]), r.randint(0, Lh)
        elif k < 0.5:
            bx, by = r.randint(0, W), pick([r.randint(0, 12), Lh - r.randint(0, 12)])
        elif k < 0.8:
            bx, by = cx + r.randint(-300, 300), pick([r.randint(0, 400), Lh - r.randint(0, 400)])
        else:
            bx, by = r.randint(0, W), r.randint(0, Lh)
        rec.i32(m + 0x6d0, bx)
        rec.i32(m + 0x6d4, by)
        if P(0.6):
            rec.i32(p + 0x48, bx + r.randint(-5, 5))
            rec.i32(p + 0x4c, by + r.randint(-5, 5))
    if P(0.4):
        rec.i16(p + 0x50, pick([r.randint(0, 359), 0x1d, 0x1e, 0x96, 0x97, 0xd1, 0xd2, 0x14a, 0x14b, 0x77, 0x78,
                                0xf0, 0xf1, 0x3c, 0x3d, 0x12b, 0x12c]))
    for o in (0x9c0, 0x9c1, 0x8ad, 0x8af, 0x9bb):
        if P(0.15):
            rec.i8(p + o, pick([0, 0, 1]))
    if P(0.3):
        rec.i8(p + 0x882, mc.u8(p + 0x882) ^ pick([1, 1, 2, 0xf]))
    if P(0.3):
        rec.i32(p + 0x8b0, pick([0, 1, 2, 5, 9, 10, 11, r.randint(0, 40)]))
    if P(0.3):
        rec.i32(p + 0x94c, mc.i32(m + 0xb0) - pick([0, 79, 80, 81, 200]))
    if P(0.3):
        rec.i32(p + 0x948, mc.i32(m + 0xb0) - pick([0, 7, 8, 9, 50]))
    if P(0.3):
        f = mc.u32(p + 0x9c4)
        rec.i32(p + 0x9c4, f ^ pick([0x200, 0x40, 0x80, 0xfc0, 0x4000, 0x1, 0x100, 0x4001, 0x1000]))
    if P(0.2):
        rec.i32(p + 0x988, mc.i32(m + 0xb0) - pick([0, 1, 2, 3, 10]))
    if P(0.3):
        rec.i16(m + 6, pick([0xc8, 0xd0, 0xd1, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xdb, 0xdc, 0xe0, mc.u16(m + 6)]))
    if P(0.2):
        rec.i32(opp + 0x578, mc.i32(p + 0x4c) + pick([-1, 0, 1, r.randint(-200, 200)]))
    if P(0.3):
        rec.i32(p + 0xbec, pick([0, 9, 10, 11, 12, r.randint(0, 30)]))
    if P(0.3):
        rec.i32(p + 0x9bc, pick([0, 50, -50, 400, r.randint(-500, 500)]))
    if P(0.3):
        rec.i32(m + 0xa0d90, pick([0, 10, 50, 100, r.randint(-50, 200)]))
    if P(0.15):
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) ^ 0x10000)
    if P(0.25):
        sb = mc.u8(p + 0x74)
        sb = sb - 256 if sb & 0x80 else sb
        q = mc.u32(m + 4 * (0x108fb - sb))
        if q:
            rec.i32(q + 0x8f4, 0x19d)
            if P(0.5):
                rec.i32(q + 0x4c, pick([r.randint(0, 80), Lh - r.randint(0, 80), r.randint(0, Lh), 0, Lh]))
                rec.i32(q + 0x48, pick([cx, cx + r.randint(-30, 30), mc.i32(q + 0x48)]))
    if P(0.3):
        rec.i32(p + 0x8f4, pick([0xcd, 0xd2, 0xd3, 0xc8, 0xd5, 0xd6, 0xc9]))
        rec.i32(m + 0x42420, p)
    if P(0.15):
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) ^ 0x20000)
    if P(0.35):
        # the holder's flag +0x8ad (005ac620), a recent hold-up (+0x423d8)
        h = pick([p, p, pick(w.players)])
        rec.i32(m + 0x423f8, h)
        rec.i8(h + 0x8ad, pick([1, 1, 0]))
        rec.i8(p + 0x8ad, 1 if h == p and P(0.3) else 0)
        rec.i32(m + 0x423d8, mc.i32(m + 0xb0) - pick([0, 10, 47, 48, 49, 60, 200]))
        rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) | 1)
        rec.i8(p + 0x882, mc.u8(p + 0x882) | 1)
        rec.i8(team + 0x570, pick([0, 0, 1]))
        rec.i32(p + 0x8b0, pick([0, 0, 1, 5, 20]))
        q = mc.u32(team + 0x538)
        if q:
            rec.i32(q + 0x64, pick([0, 49, 50, 51, 100]))
        if P(0.5):
            rec.i32(p + 0xb90, pick([0, 1, 5, 10, 20]))
        if P(0.5):
            # opponents away (no pressure, +0x8b0 0) or right on him
            close = P(0.3)
            for o in w.players:
                if mc.u32(o + 0x6c) == opp and P(0.8):
                    d = r.randint(5, 25) if close else r.randint(300, 600)
                    rec.i32(o + 0x48, mc.i32(p + 0x48) + pick([-d, d]))
                    rec.i32(o + 0x4c, mc.i32(p + 0x4c) + pick([-d, d]))
            for o in w.players:
                if mc.u32(o + 0x6c) == team and o != p and P(0.2):
                    rec.i32(o + 0x48, mc.i32(p + 0x48) + r.randint(-90, 90))
                    rec.i32(o + 0x4c, mc.i32(p + 0x4c) + r.randint(-90, 90))
        if P(0.3):
            rec.i32(p + 0x8f4, pick([0xc8, 0xc9]))
        if P(0.4):
            # far from goal with +0x1000: choose_pass (or 00920200)
            rec.i32(p + 0x9c4, (mc.u32(p + 0x9c4) | 0x1000) & ~pick([0x8000, 0x8000, 0]))
            rec.i8(team + 0x570, 1)
            y = pick([r.randint(0, Lh // 3), Lh - r.randint(0, Lh // 3)])
            rec.i32(p + 0x4c, y)
            rec.i8(p + 0x5b, pick([0, 1]))
    # a team-mate's run (+0x1f8)
    if P(0.4):
        mates = [q for q in w.players if mc.u32(q + 0x6c) == team and q != p]
        others = [q for q in w.players if mc.u32(q + 0x6c) != team]
        q = pick(mates + others + [0]) if (mates or others) else 0
        rec.i32(m + 0x1f8, q)
        if q:
            rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) | (1 if P(0.7) else 0))
            if P(0.5):
                rec.i32(q + 0x48, mc.i32(p + 0x48) + r.randint(-100, 100))
                rec.i32(q + 0x4c, mc.i32(p + 0x4c) + r.randint(-100, 100))
            rec.i8(q + 0x8a7, pick([0, 1, 2, 3, 4, 5, -1]))
            rec.i16(q + 0x882, mc.u16(q + 0x882) ^ pick([0, 1, 0xf]))
            rec.i32(q + 0x9c8, mc.i32(m + 0xb0) + r.randint(-250, 100))
            rec.i32(p + 0xc38, pick([0, 1, 5, 10, 20, r.randint(0, 20)]))
            if P(0.4):
                y = pick([r.randint(0, 60), Lh - r.randint(0, 60), r.randint(0, Lh)])
                rec.i32(p + 0x4c, y)
    # the instruction bits and foot preferences the later blocks test
    if P(0.3):
        rec.i32(p + 0xc6c, mc.u32(p + 0xc6c) ^ 0x80)
    if P(0.3):
        rec.i32(p + 0xc68, mc.u32(p + 0xc68) ^ 0x40)
    if P(0.3):
        rec.i32(p + 0xc50, pick([0x14, 0x14, 0, 5, 10, 15]))
        rec.i32(p + 0xc4c, pick([0x14, 0x14, 0, 5, 10, 15]))
    if P(0.2):
        rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) ^ pick([0x80, 0x1000, 0x2000, 0x200, 0x3000, 0x20, 0x4]))


def gen_plan(rec, r):
    out = PB.gen_p0(rec, r)
    fn, p, args = out[-1]
    w = rec.w
    if args[0] == 0 or r.random() < 0.6:
        args = [0] + args[1:]
    rec.i32(w.dump, FRONTIER)
    rec.i32(w.dump + 0xe0, 0)
    install_frontier(rec)
    fuzz_plan(rec, r, p)
    # P0's set-piece wait less often (it returns before the blocks)
    if r.random() < 0.8:
        rec.i32(p + 0x9c4, rec.mc.u32(p + 0x9c4) & ~0x780)
    return out[:-1] + [(fn, p, args)]


for k in range(0, 38, 3):
    GROUPS[f'm4-p3b2-plan-{k:02d}'] = (PB.plan_world(k), gen_plan, 0.1)


# Resume probes: enter at a ported label with a fuzzed frame and registers
# (the dump's first dword RESUME), then run to the frontier as above. They
# reach paths the code before the label rarely leads to; the frame values
# are plausible but not always ones the earlier code could leave.
FRAME_I32 = {0x10: (-3000, 9000), 0x18: (0, 359), 0x1c: (0, 120), 0x28: (0, 40), 0x2c: (0, 8000),
             0x30: (0, 900), 0x40: (0, 30), 0x54: (0, 6), 0x6c: (-100, 300), 0x70: (0, 1000),
             0x80: (0, 900), 0x90: (-200, 200), 0xa0: (0, 40), 0xa8: (0, 900), 0xb0: (0, 8000),
             0xb4: (0, 30), 0xc0: (0, 200), 0xc4: (0, 30)}
FRAME_X = (0x38, 0x50)
FRAME_Y = (0x4c, 0x88)
FRAME_FLAGS = (0x17, 0x21, 0x22, 0x23, 0x3f, 0x48, 0x49, 0x5e, 0x5f, 0x77)
# label: registers (ebx, ebp, edi, eax, ecx) as frame offsets or None
RESUME_AT = {
    0x934ad3: (0x40, 0x30, 0x54, None, None),
    0x934f24: (0x40, 0x50, 0x10, None, None),
    0x935694: (None, None, None, None, None),
    0x935af4: (None, None, None, None, None),
    0x935c3f: (None, 0x30, None, None, None),
    0x935f64: (None, 0x30, None, None, None),
    0x936245: (None, 0x30, None, None, None),
    0x936327: (0xa8, 0x30, 0x1c, None, None),
    0x9366a2: (None, 0x30, None, None, None),
    0x93692c: (0x28, 0x30, 0x80, None, None),
    0x936bf4: (0x30, 0x70, 0x2c, None, None),
    0x936cf2: (0x30, 0x70, 0x2c, None, None),
    0x936d72: (0x30, 0x70, 0x2c, None, None),
    0x936eab: (0x30, 0x70, 0x2c, None, None),
    0x937176: (0x30, 0x70, 0x2c, None, None),
    0x93727f: (None, None, None, None, None),
    # P3-B3: the run-up, the pass and the no-shot blocks
    0x937544: (None, None, 0x10, None, None),
    0x937fc0: (None, None, None, None, None),
    0x938230: (None, None, None, None, None),
    0x938553: (None, None, None, None, None),
    0x9388bf: (None, 0x50, None, None, None),
    0x938df1: (None, 0x50, None, None, None),
    0x939057: (None, None, None, None, None),
    0x93930c: (None, None, None, None, 0x38),
    0x939f1b: (None, None, None, None, None),
    0x93a05c: (None, None, None, None, None),
    0x93a37e: (None, None, None, None, None),
    0x93a5bf: (None, None, None, None, None),
    0x93a723: (None, None, None, None, None),
    0x93a7ea: (None, 0x1c, 0x54, None, None),
    # P3-B3: the no-shot ends, the shot choice, the kinds of kick
    0x93a8cc: (None, None, None, None, None),
    0x93aa7b: (None, None, None, None, None),
    0x93aaef: (None, None, None, None, None),
    0x93ab8c: (None, None, None, None, None),
    0x93b5ee: (None, None, None, None, None),
}
# Flags the later blocks test (set now and then at their labels).
SHOT_FLAGS = (0x3e, 0x4a, 0x4b, 0x95, 0x96, 0x97)


def tweak_shot(rec, r, p, label, fr, vals):
    """The shot blocks' own inputs: the kind +0x1a0, the target F+0x24 /
    F+0x44, the headings, the order bits and the match figures."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice

    def put(o, v):
        fr[o - 0x10:o - 0x10 + 4] = (v & 0xffffffff).to_bytes(4, 'little')
    for o in SHOT_FLAGS:
        fr[o - 0x10] = 1 if r.random() < 0.3 else 0
    cx, Lh = mc.i32(p + 0x80), mc.i32(p + 0x78)
    put(0x24, cx + r.randint(-60, 60))
    put(0x44, pick([r.randint(-30, 10), Lh + r.randint(-10, 30), r.randint(0, Lh)]))
    for o in (0x98, 0x9c):
        put(o, r.randint(0, 359))
    put(0x64, pick([-1, r.randint(0, 359)]))
    put(0x6c, r.randint(-20, 120) & 0xffff)
    if r.random() < 0.3:
        rec.i16(m + 6, pick([0xc8, 0xc9, 0xca, 0xd1, 0xd2, 0xd3, 0xda, 0xdb, 0xdc, 0xdd, 0xe0]))
    if label == 0x93b5ee:
        rec.i32(m + 0x1a0, 300 + r.randint(0, 16) if r.random() < 0.95 else pick([299, 317]))
    rec.i8(m + 0x1c5, pick([0, 0, 1]))
    rec.i32(m + 0x6d8, pick([0, 0, 1, 2, 3, 4, r.randint(0, 9)]))
    rec.i32(m + 0x6dc, r.randint(0, 600))
    for o in range(0x160, 0x188, 4):
        rec.i32(m + o, r.randint(-50, 900))
    if r.random() < 0.4:
        rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) ^ pick([0x80, 0x200, 0x400, 1, 0x100]))
    if r.random() < 0.15:
        rec.i32(p + 0x8f4, 0x2c1)
    if r.random() < 0.3:
        rec.i8(p + 0x5b, pick([0, 1]))
    for o in (0xc4c, 0xc50, 0xc54, 0xc10, 0xbd0, 0x9bc):
        if r.random() < 0.2:
            rec.i32(p + o, r.randint(0, 20) if o != 0x9bc else r.randint(-200, 900))


def gen_resume(label):
    def gen(rec, r):
        out = gen_plan(rec, r)
        fn, p, args = out[-1]
        w, mc = rec.w, rec.mc
        fr = bytearray(0xc4)

        def put(o, v):
            fr[o - 0x10:o - 0x10 + 4] = (v & 0xffffffff).to_bytes(4, 'little')
        vals = {}
        for o, (lo, hi) in FRAME_I32.items():
            vals[o] = r.randint(lo, hi) if r.random() < 0.8 else r.choice((lo, hi, 0, 1))
        if label == 0x936327 and r.random() < 0.6:
            # the run-or-cross weighing: a big figure, a short range
            vals.update({0x10: r.randint(4000, 9000), 0x30: r.randint(100, 330),
                         0xa8: r.randint(150, 900), 0x1c: r.randint(0, 45)})
            rec.i8(p + 0x9c1, r.choice((0, 1)))
            rec.i8(p + 0x8af, 0)
        for o in FRAME_X:
            vals[o] = r.randint(-20, mc.i32(p + 0x7c) + 20)
        for o in FRAME_Y:
            vals[o] = r.randint(-20, mc.i32(p + 0x78) + 20)
        for o, v in vals.items():
            put(o, v)
        for o in FRAME_FLAGS:
            fr[o - 0x10] = 1 if r.random() < 0.3 else 0
        if label >= 0x937544:
            tweak_shot(rec, r, p, label, fr, vals)
        rec.put(w.dump + 0x10, bytes(fr))
        if r.random() < 0.5:
            # the pressure fields as already worked out (+0x9bb set)
            team = mc.u32(p + 0x70)
            them = [mc.u32(team + 0x534 + 4 * k) for k in range(mc.i32(team + 0x568))]
            them = [q for q in them if q]
            rec.i8(p + 0x9bb, 1)
            rec.i8(p + 0x8b8, r.choice((0, 0, 1, 2, 3, r.randint(0, 9))))
            rec.i8(p + 0x8b9, r.choice((0, 1, 1, 2)))
            rec.i32(p + 0x8b0, r.randint(-20, 120))
            if them:
                q = r.choice(them)
                rec.i32(p + 0x8b4, q)
                rec.i32(q + 0x64, r.randint(0, 60))
        if mc.u32(p + 0xac8) == 0 or r.random() < 0.3:
            team = mc.u32(p + 0x70)
            mates = [mc.u32(team + 0x534 + 4 * k) for k in range(mc.i32(team + 0x568))]
            mates = [q for q in mates if q and q != p]
            if mates:
                rec.i32(p + 0xac8, r.choice(mates))
        rec.i32(w.dump, RESUME)
        rec.i32(w.dump + 0xe0, label)
        for k, o in enumerate(RESUME_AT[label]):
            rec.i32(w.dump + 0xe4 + 4 * k, vals[o] if o is not None else r.randint(0, 400))
        rec.i32(0xdbf118, r.randint(-5, 40))
        tb = r.randint(-5, 40)
        rec.i32(0xdbf11c, tb)
        rec.i32(w.dump + 0xf8, tb)             # edx: 00936327 has TEMP_B in it
        if label == 0x93930c:
            rec.i32(w.dump + 0xf8, vals[0x2c])  # edx: F+0x2c, ecx F+0x38 (loaded before the jump)
        return out
    return gen


for _k, _label in enumerate(sorted(RESUME_AT)):
    GROUPS[f'm4-p3b2-plan-r{_label:06x}'] = (PB.plan_world(3 * (_k % 13)), gen_resume(_label), 0.4)


def cover_plan(groups, n, lo, hi):
    """Branch directions of 00933990 between lo and hi over the plan groups."""
    import random
    from unicorn import UC_HOOK_CODE
    from oracle_lib import Recorder, TargetMachine
    jumps = {a: v for a, v in L.branches(PLAN415, PLAN_SIZE).items() if lo <= a < hi}
    seen = set()
    stops = collections.Counter()
    for group in groups:
        world_cls, gen, _ = GROUPS[group]
        mc = TargetMachine()
        r = random.Random(f'1:{group}')
        w = world_cls(mc, r)
        rec = Recorder(w, RETURNS)
        state = {'prev': None}

        front = frontier()

        def hook(uc, addr, size, _):
            pr = state['prev']
            if pr in jumps:
                seen.add((pr, addr))
            if addr in front:
                state['stop'] = addr
            state['prev'] = addr
        mc.uc.hook_add(UC_HOOK_CODE, hook, begin=PLAN415, end=PLAN415 + PLAN_SIZE)
        for _ in range(n):
            state['stop'] = 0
            case, err = rec.run(gen(rec, r))
            if case is not None:
                stops[state['stop']] += 1
    total = 2 * len(jumps)
    hit = sum(1 for a, (t, ft) in jumps.items() for d in (t, ft) if (a, d) in seen)
    missing = [f'{a:08x}{"T" if d == t else "F"}' for a, (t, ft) in sorted(jumps.items())
               for d in (t, ft) if (a, d) not in seen]
    print(f'{PLAN415:08x} [{lo:x},{hi:x}): branch directions {hit}/{total}')
    print('  stops:', ' '.join(f'{a:x}:{c}' for a, c in sorted(stops.items())))
    if missing:
        print('  not taken:', ' '.join(missing))


def cover(groups, n):
    """Conditional-branch coverage of 00920200 over the groups (n cases
    each, the generators' own seeds), as a union."""
    import random
    from unicorn import UC_HOOK_CODE
    from oracle_lib import Recorder, TargetMachine
    jumps = L.branches(CLEAR415, CLEAR_SIZE)
    seen = set()
    for group in groups:
        world_cls, gen, _ = GROUPS[group]
        mc = TargetMachine()
        r = random.Random(f'1:{group}')
        w = world_cls(mc, r)
        rec = Recorder(w, RETURNS)
        state = {'prev': None}

        def hook(uc, addr, size, _):
            pr = state['prev']
            if pr in jumps:
                seen.add((pr, addr))
            state['prev'] = addr
        mc.uc.hook_add(UC_HOOK_CODE, hook, begin=CLEAR415, end=CLEAR415 + CLEAR_SIZE)
        faults = 0
        for _ in range(n):
            case, err = rec.run(gen(rec, r))
            faults += case is None
    total = 2 * len(jumps)
    hit = sum(1 for a, (t, ft) in jumps.items() for d in (t, ft) if (a, d) in seen)
    missing = [f'{a:08x}{"T" if d == t else "F"}' for a, (t, ft) in sorted(jumps.items())
               for d in (t, ft) if (a, d) not in seen]
    print(f'{CLEAR415:08x}: branch directions {hit}/{total}')
    if missing:
        print('  not taken:', ' '.join(missing))


def write_real():
    """Replay the 4a samples of 00920200 in the original; file the ones
    that reproduce as m4-p3b2-real-<world>.json."""
    import check_samples
    from check_samples import Checker, world
    want = f'{CLEAR415:08x}'
    ck = Checker()
    ok, bad = 0, 0
    out = collections.defaultdict(list)
    for f in sorted(glob.glob(os.path.join(L.SAMPLES, '4a', '*.json'))):
        doc = json.load(open(f))
        cases = [c for c in doc['cases'] if c['calls'][0]['fn'] == want]
        if not cases:
            continue
        w = world(doc['world_ref'])
        for c in cases:
            try:
                why = ck.run(w, c, doc['world_ref'])
            except check_samples.OracleError as e:
                why = str(e)[:100]
            if why is None:
                ok += 1
                c = dict(c)
                c['calls'] = [dict(c['calls'][0], ret=None)]
                out[doc['world_ref']].append(c)
            else:
                bad += 1
                print(f'{os.path.basename(f)}: {why}')
    for ref, cases in out.items():
        group = f'm4-p3b2-real-{os.path.basename(ref)[:-5]}'
        doc = {'format': 2, 'exe': '4.1.5', 'group': group, 'world_ref': f'match-samples/{ref}', 'cases': cases}
        with open(os.path.join(oracle_lib.OUT, group + '.json'), 'w') as fh:
            json.dump(doc, fh, separators=(',', ':'))
    print(f'{want}: {ok} reproduce, {bad} do not')


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['samples']:
        write_real()
    elif argv[:1] == ['cover-plan']:
        groups = [g for g in GROUPS if g.startswith('m4-p3b2-plan-')]
        n = int(argv[1]) if len(argv) > 1 else 200
        lo, hi = (int(argv[2], 16), int(argv[3], 16)) if len(argv) > 3 else (0x933c3d, 0x93465d)
        cover_plan(groups, n, lo, hi)
    elif argv[:1] == ['cover']:
        groups = [g for g in argv[1].split(",") if g] if len(argv) > 1 else []
        groups = groups or sorted(g for g in GROUPS if not g.startswith('m4-p3b2-plan-'))
        n = int(argv[2]) if len(argv) > 2 else 300
        cover(groups, n)
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
