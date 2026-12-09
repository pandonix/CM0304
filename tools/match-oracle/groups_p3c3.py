"""P3-C3 fixture groups: the 4c root 0094a690 (4.1.0 00939d40), ported label
by label to src/core/fourc-root4c.js.

Worlds are real match states just before the traced 4c samples of
0094a690. Every case is a frontier probe: it passes (PROBE, dump) with
FRONTIER in the dump's first dword. The original runs until it reaches a
label the port has no case for yet (read from fourc-root4c.js: jump
targets of the run loop without a case); there the frame bytes it wrote
(0x10..0x6f) go to the dump, the label to dump + 0x80, and the call
returns through the epilogue. The port does the same. A case that returns
before the frontier is compared whole.

    groups_p3c3.py cover [n] [lo hi [prefix]]   branch directions in [lo, hi) and the frontier stops
                                                (groups whose name starts with prefix)
    groups_p3c3.py gates [n [prefix]]           the (MATCH+6 gate, K-1 / K / K+1) pairs not seen, and
                                                the gates whose K -1 / +1 no case's result depends on
                                                (n cases a group that ran; 0, the default: as its fixture)
"""
import collections
import functools
import glob
import json
import os
import re
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p2l as L                                # noqa: E402
from groups_p2l import reseed, scripted_draws, MATCH_RANDOM  # noqa: E402

ROOT415, ROOT410, ROOT_SIZE = 0x0094a690, 0x00939d40, 52974
RETURNS = dict(L.RETURNS)
RETURNS[ROOT410] = None
PROBE = 0x50334333              # first argument of a probe case (ports-p3c3.js)
FRONTIER = 0xffffffff
FRAME = 0x70                    # esp with the four registers pushed = entry esp - FRAME
EPILOGUE = 0x00957576           # pop edi / esi / ebp / ebx, add esp 0x60, ret
JS = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src', 'core', 'fourc-root4c.js')
LATE6 = [0x1c4, 0x19e, 0x19f, 0x190, 0x191, 0x196]
WINNING = [0xcd, 0xd2, 0xd3, 0xc8, 0xd5, 0xd6, 0xc9]


def frontier():
    src = open(JS).read()
    cases = {int(a, 16) for a in re.findall(r'case 0x([0-9a-f]+):', src)}
    targets = {int(a, 16) for a in re.findall(r'\bat = 0x([0-9a-f]+);', src)}
    return targets - cases


@functools.lru_cache(maxsize=None)
def root_samples():
    out = []
    for f in sorted(glob.glob(os.path.join(L.SAMPLES, '4c', '*.json'))):
        doc = json.load(open(f))
        for c in doc['cases']:
            if c['calls'][0]['fn'] == f'{ROOT415:08x}':
                out.append((doc, c))
    return out


# (P3-C6) with chase_ball's call of 00921510 running, the root reaches
# 00928d20, whose switch on MATCH +0x5ec4 (0x928fff) reads its jump table
# at 0x932208, further than groups_p2l4's 0x1000 guard allows.
FAR_TABLES_C3 = [(0x00932208, 0x00932243)]


def guard_code_reads(mc):
    import groups_p3a as PA
    from unicorn import UC_HOOK_MEM_READ
    from unicorn.x86_const import UC_X86_REG_EIP
    tables = PA.FAR_TABLES + FAR_TABLES_C3

    def hook(uc, access, addr, size, value, _):
        eip = uc.reg_read(UC_X86_REG_EIP)
        if abs(addr - eip) > 0x1000 and not any(lo <= addr <= hi for lo, hi in tables):
            mc.fault = f'reads code memory {addr:#x} as data from eip {eip:#x}'
            uc.emu_stop()
    mc.uc.hook_add(UC_HOOK_MEM_READ, hook, begin=0x00401000, end=oracle_lib.IMAGE_LO - 1)


def root_world(k, events=False):
    import groups_p2l4 as L4
    class W(L4.EventWorld if events else L.WorldSnap):
        FN, K = ROOT415, k

        def build(self):
            orig, keep = L.sample_cases, L4.guard_code_reads
            L.sample_cases = lambda fn: root_samples()
            L4.guard_code_reads = guard_code_reads
            try:
                super().build()
            finally:
                L.sample_cases, L4.guard_code_reads = orig, keep
            self.dump = self.mc.alloc(0x100)
    W.__name__ = f'Root4c{"Ev" if events else ""}Snap{k}'
    return W


CHASE_STOP = 0x00921510   # 00932250's call of the giant (runs since P3-C6)
CHASE_DUMP = 0x90         # dump + this: (CHASE_STOP, ecx) when reached (fourc-root4c.js)


def install_frontier(rec):
    from unicorn import UC_HOOK_CODE, UC_HOOK_MEM_WRITE
    from unicorn.x86_const import UC_X86_REG_ESP, UC_X86_REG_EIP, UC_X86_REG_ECX
    w, mc = rec.w, rec.mc
    if getattr(w, 'front_hooks', False):
        return
    w.front_hooks = True
    stops = frontier()
    st = {'base': None, 'mask': set()}

    def entry(uc, addr, size, _):
        esp = uc.reg_read(UC_X86_REG_ESP)
        a1 = int.from_bytes(uc.mem_read(esp + 4, 4), 'little')
        a2 = int.from_bytes(uc.mem_read(esp + 8, 4), 'little')
        st['base'] = None
        st['mask'] = set()
        st['chase'] = None
        if a1 != PROBE or a2 != w.dump:
            return
        st['chase'] = w.dump + CHASE_DUMP
        if int.from_bytes(uc.mem_read(w.dump, 4), 'little') == FRONTIER:
            st['base'] = esp - FRAME

    def write(uc, access, addr, size, value, _):
        b = st['base']
        if b is not None and b <= addr < b + FRAME:
            for k in range(size):
                st['mask'].add(addr + k - b)

    def code(uc, addr, size, _):
        b = st['base']
        if b is None or addr not in stops:
            return
        data = bytes(uc.mem_read(b, FRAME))
        for o in sorted(st['mask']):
            if 0x10 <= o < FRAME:
                uc.mem_write(w.dump + o, data[o:o + 1])
        uc.mem_write(w.dump + 0x80, addr.to_bytes(4, 'little'))
        rec.dirty.add(w.dump >> 12)
        rec.dirty.add((w.dump + 0xff) >> 12)
        st['base'] = None
        uc.reg_write(UC_X86_REG_ESP, b)
        uc.reg_write(UC_X86_REG_EIP, EPILOGUE)
    def chase_stop(uc, addr, size, _):
        # 00932250 (chase_ball, called by the root) reached its call of
        # 00921510, not ported yet: note it and return to chase_ball,
        # as fourc-cycle.js does in a probe case.
        d = st['chase']
        if d is None:
            return
        st['chase'] = None
        esp = uc.reg_read(UC_X86_REG_ESP)
        uc.mem_write(d, struct.pack('<II', CHASE_STOP, uc.reg_read(UC_X86_REG_ECX)))
        rec.dirty.add(d >> 12)
        rec.dirty.add((d + 7) >> 12)
        ret = struct.unpack('<I', bytes(uc.mem_read(esp, 4)))[0]
        uc.reg_write(UC_X86_REG_ESP, esp + 4)
        uc.reg_write(UC_X86_REG_EIP, ret)
    mc.uc.hook_add(UC_HOOK_CODE, entry, begin=ROOT415, end=ROOT415)
    # (P3-C6) chase_ball's call of 00921510 runs: the giant is ported
    del chase_stop
    mc.uc.hook_add(UC_HOOK_MEM_WRITE, write)
    mc.uc.hook_add(UC_HOOK_CODE, code, begin=ROOT415, end=ROOT415 + ROOT_SIZE - 1)


def probe_call(rec, p):
    w = rec.w
    install_frontier(rec)
    rec.i32(w.dump, FRONTIER)
    rec.i32(w.dump + 0x80, 0)
    return (ROOT410, p, [PROBE, w.dump])


def fuzz_head(rec, r, p):
    """The fields the head (0094a690..0094aebc) branches on, on their
    thresholds now and then."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    mates = [q for q in w.players if q != p and mc.u32(q + 0x6c) == team]
    them = [q for q in w.players if mc.u32(q + 0x6c) != team]
    ball = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    Lh, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
    side = mc.u8(p + 0x74)
    side = side - 256 if side & 0x80 else side
    if P(0.4):
        rec.i16(m + 6, pick([0xcb, 0xcc, 0xd0, 0xd1, 0xd2, 0xd3, 0xdb, 0xdc, 0xdd, 0xe0]))
    # the opponent +0xaa8 and his state
    if P(0.3):
        q = pick(them + [0])
        rec.i32(p + 0xaa8, q)
        if q:
            rec.i8(q + 0x8a6, pick([0, 1, 2, 3, 4, 5, 7, 8]))
    # the draws: some figures that make a draw 0 always
    for o, zero in ((0xb90, -4), (0xba4, -9), (0xb8c, -1), (0xb9c, -1)):
        if P(0.25):
            rec.i32(p + o, pick([zero, zero, 0, 5, 20]))
    for o in (0xbcc, 0xbac):
        if P(0.2):
            rec.i32(p + o, pick([0, 1, 10, 100]))
    # the ball in flight
    if P(0.6):
        rec.i8(ball + 0x3f06, pick([0, 1, 1]))
        e = mc.i32(ball + 8)
        rec.i32(ball + 0x3f20, e + pick([-5, -1, 0, 1, -50]))
    if P(0.4):
        rec.i32(ball + 0x10, now + pick([-1, 0, 1, 2, 5, 10, 30, 100]))
    if P(0.4):
        rec.i32(m + 0x6dc, pick([0, 19, 20, 21, 40, 100, 400, r.randint(0, 3000)]))
    if P(0.3):
        rec.i32(ball + 4, now + pick([-20, -9, -8, -7, 0, 5, 10, 20]))
    if P(0.3):
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) ^ 0x20000)
    if P(0.3):
        rec.i32(ball + 0x40, mc.i32(p + 0x84) + pick([-1, 0, 1, r.randint(-300, 300)]))
    # who kicked, who has it
    if P(0.5):
        rec.i32(m + 0x42420, pick(them + mates + [p]))
    if P(0.4):
        rec.i32(m + 0x423f8, pick([0, 0, 0] + them[:3] + mates[:2] + [p]))
    if P(0.3):
        q = mc.u32(m + 0x423f8)
        if q:
            rec.i8(q + 0x8ad, pick([0, 1]))
    if P(0.4):
        rec.i32(m + 0x1ec, pick([-1, -1, now, now - 5]))
    if P(0.4):
        q = pick(them + mates + [0])
        rec.i32(m + 0x42408, q)
        if q:
            rec.i32(q + 0x34, mc.i32(ball + 0x10) + pick([0, 1, 2, 3, -5, 10]))
            rec.i8(q + 0x8a6, pick([1, 1, 0]))
    if P(0.4):
        rec.i32(p + 0x8f4, pick(LATE6 + WINNING + [0, 0x1a7, 0x1a8, 0x384, 0x1f4, r.randint(0, 0x300)]))
    if P(0.5):
        rec.i32(p + 0x64, pick([0, 1, 10, 49, 50, 51, 99, 100, 101, r.randint(0, 120)]))
    # the other side's first man (teamList) and the keeper slot +0x423e8
    if P(0.3):
        oth = mc.u32(m + 0x88 + 4 * (1 if side == 0 else 0))
        q = mc.u32(oth + 0x534)
        if q:
            rec.i32(q + 0x64, mc.i32(p + 0x64) + pick([-1, 0, 1, 20]))
    if P(0.3):
        k = mc.u32(m + 0x423e8 + 4 * side)
        if k:
            rec.i32(k + 0x8f4, pick(LATE6[:3] + [0, 0x1f4]))
            rec.i32(k + 0x8f8, mc.i32(k + 0x34) + pick([-3, -2, -1, 0]))
            rec.i32(k + 0x64, pick([0, 49, 50, 51]))
    # pressure and the closing distance
    if P(0.3):
        rec.i8(p + 0x9bb, 1)
        rec.i32(p + 0x8b0, pick([0, 0, 1, 50]))
    if P(0.3):
        rec.i8(team + 0x570, pick([0, 1]))
        rec.i32(p + 0xc68, mc.u32(p + 0xc68) ^ pick([0x40000, 0x80000, 0x100000, 0x200000, 0x800000]))
    # the watched man
    if P(0.4):
        q = pick(them + mates + [p])
        rec.i32(p + 0xac4, q)
        rec.i8(p + 0xaa0, pick([0, 1, 1]))
        rec.i8(q + 0x8a1, pick([0, 0, 1]))
        if P(0.4):
            rec.i32(q + 0x8f4, pick(WINNING))
            rec.i32(q + 0xac4, q)
    if P(0.4):
        rec.i8(p + 0x9ba, pick([0, 1, 1]))
    if P(0.4):
        rec.i32(p + 0xc78, mc.u32(p + 0xc78) ^ 0x10000)
    if P(0.3):
        rec.i8(p + 0x882, mc.u8(p + 0x882) ^ pick([2, 4, 6]))
    if P(0.4):
        rec.i8(p + 0x5b, pick([0, 1]))
    if P(0.3):
        rec.i8(p + 0xaa7, pick([0, 1]))
    # the ball's spot and heading, the player near his line or the box
    if P(0.6):
        k = r.random()
        if k < 0.4:
            by = pick([r.randint(0, 300), Lh - r.randint(0, 300)])
        else:
            by = r.randint(0, Lh)
        rec.i32(ball + 0x34, by)
        rec.i32(ball + 0x30, cx + r.randint(-400, 400))
    if P(0.4):
        rec.i16(ball + 0x3eec, pick([0, 50, 99, 100, 101, 180, 279, 280, 281, r.randint(0, 359)]))
    if P(0.5):
        k = r.random()
        if k < 0.4:
            y = pick([r.randint(0, 200), Lh - r.randint(0, 200)])
            rec.i32(p + 0x48, cx + r.randint(-250, 250))
        elif k < 0.7:
            y = r.randint(0, Lh)
        else:
            y = mc.i32(team + 0x578) + pick([-200, -199, 199, 200, r.randint(-250, 250)])
        rec.i32(p + 0x4c, y)
    if P(0.3):
        rec.i32(team + 0x578, mc.i32(p + 0x4c) + pick([-200, -199, -1, 0, 1, 199, 200, r.randint(-500, 500)]))
    if P(0.3):
        rec.i32(p + 0x84, mc.i32(p + 0x4c) + pick([-1, 0, 1, r.randint(-300, 300)]))
    if P(0.3):
        rec.i32(m + 0x6d4, r.randint(0, Lh))
    if P(0.2):
        rec.i32(m + 0x42680, pick([0, 0, 1]))


def short_of_84(rec, r, p, want=True):
    """Put +0x4c short of (or past) the line +0x84 the way 00904ec0 reads it."""
    mc, m = rec.mc, rec.w.match
    own = mc.u32(m + 0x5ebc) == mc.u32(p + 0x6c)
    y84 = mc.i32(p + 0x84)
    d = r.choice([1, 1, 5, 50, 200])
    rec.i32(p + 0x4c, y84 - d if own == want else y84 + d)


def watch(rec, r, p, them):
    """A man to watch (+0xac4 kept with +0xaa0 set): mostly an opponent."""
    q = r.choice(them) if them and r.random() < 0.85 else r.choice(rec.w.players)
    rec.i32(p + 0xac4, q)
    rec.i8(p + 0xaa0, 1)
    rec.i8(q + 0x8a1, r.choice([0, 1, 1]))
    return q


def f_follow(rec, r, p):
    """0094ace5: follow the watched man (and 0094b04e after it)."""
    mc, m = rec.mc, rec.w.match
    team = mc.u32(p + 0x6c)
    them = [q for q in rec.w.players if mc.u32(q + 0x6c) != team]
    rec.i8(mc.u32(m + 0x68) + 0x3f06, 0)
    short_of_84(rec, r, p, r.random() < 0.9)
    rec.i32(p + 0xc78, mc.u32(p + 0xc78) | (0x10000 if r.random() < 0.85 else 0))
    rec.i32(p + 0xb8c, r.choice([5, 10, 20, -1]))
    rec.i32(p + 0x8f4, r.choice([0, 0, 0x1f4, 0x1a7, 0xcd]))
    rec.i8(p + 0x9ba, 1 if r.random() < 0.9 else 0)
    if r.random() < 0.8:
        rec.i32(m + 0x423f8, 0)
    watch(rec, r, p, them)
    rec.i8(p + 0x882, mc.u8(p + 0x882) & ~6 | r.choice([0, 0, 2, 4]))
    rec.i32(team + 0x578, mc.i32(p + 0x4c) + r.choice([-201, -200, -199, 0, 199, 200, 201, r.randint(-300, 300)]))
    b = mc.u32(m + 0x68)
    rec.i32(b + 0x34, mc.i32(team + 0x578) + r.choice([-301, -300, 300, 301, r.randint(-800, 800)]))
    rec.i32(m + 0x6d4, mc.i32(p + 0x4c) + r.randint(-300, 300))
    rec.i8(p + 0x5b, r.choice([0, 1]))
    rec.i8(p + 0xaa7, r.choice([0, 1, 1]))
    rec.i32(p + 0xba4, r.choice([5, 10, 20, -9]))
    rec.i32(mc.u32(p + 0x70) + 0x578, mc.i32(p + 0x4c) + r.randint(-500, 500))


def f_runon(rec, r, p):
    """0094af3b: running on to the ball (+0x8f4 0x1a7 / 0x1a8)."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    now = mc.i32(m + 0xb0)
    b = mc.u32(m + 0x68)
    rec.i32(p + 0x8f4, pick([0x1a7, 0x1a8, 0x1a8, 0x1a6]))
    if r.random() < 0.5:
        rec.i8(m + 0x1f5, 1)
    else:
        rec.i8(m + 0x1f5, 0)
        rec.i32(m + 0x42420, p)
        rec.i32(p + 0xac4, 0 if r.random() < 0.9 else p)
        for o in (0x42410, 0x42414):
            if mc.u32(m + o) == p and r.random() < 0.9:
                rec.i32(m + o, 0)
    rec.i32(p + 0x64, pick([0, 0, 1, 14, 15, 16, 19, 20, 21, 50, 60, 90, r.randint(0, 99)]))
    lim = int((mc.i32(p + 0xbb0) + 2) / 3) + 0x13
    rec.i32(m + 0x6d8, pick([lim - 1, lim, lim + 1, lim + 5, 0, 40]))
    rec.i32(p + 0x8d0, now + pick([-1, 0, 0, 1, 2, 5]))
    rec.i32(b + 4, now + pick([-5, 0, 3]))
    rec.i32(p + 0x24, mc.i32(b + 4) + pick([-1, 0, 1, 10]))
    rec.i32(m + 0x1ec, pick([-1, -1, now, now + 1, now + 3]))
    q = mc.u32(m + 0x42408)
    if q == 0 or r.random() < 0.3:
        q = pick(rec.w.players)
        rec.i32(m + 0x42408, q)
    rec.i32(q + 0x34, now + pick([-1, 0, 1, 2, 3]))
    rec.i32(p + 0x34, now + pick([-1, 0, 1, 1, 2, 5]))
    rec.i16(p + 0x58, r.randint(0, 359))
    rec.i16(b + 0x3eec, r.randint(0, 359))
    rec.i32(p + 0x9b8, 0)


def f_meet(rec, r, p):
    """0094b35e: a ball in the air to meet (0090f900)."""
    mc, m = rec.mc, rec.w.match
    rec.i8(m + 0x1f5, 1)
    rec.i32(p + 0x8f4, r.choice([0, 0x1a6, 0x190]))
    rec.i8(p + 0x9b8, r.choice([0, 1, 2, 2, 3, -1]))
    rec.i32(p + 0x64, r.choice([0, 15, 16, 30]))
    lim = int((mc.i32(p + 0xbb0) + 2) / 3) + 0x13
    rec.i32(m + 0x6d8, r.choice([lim - 1, lim, lim + 1, 30, 60]))
    rec.i32(p + 0xb8c, r.choice([5, 10, 20, 20, -1]))


def f_pick(rec, r, p):
    """0094b59f: a restart pending (+0x5ec0) and who presses whom."""
    mc, m = rec.mc, rec.w.match
    rec.i32(m + 0x5ec0, r.choice([0, 1, 1, 1]))
    b = mc.u32(m + 0x68)
    rec.i32(b + 0x3f20, mc.i32(b + 8) + r.choice([-1, 0]))
    q = r.choice(rec.w.players + [0])
    rec.i32(m + 0x42408, q)
    if q:
        rec.i8(q + 0x9bb, 1)
        rec.i32(q + 0x8b4, r.choice([p, p, 0, q]))
    rec.i8(p + 0x9b8, r.choice([0, 1, 1, 2]))
    rec.i32(p + 0x64, r.choice([0, 0xb3, 0xb4, 0xb5, 20]))


def f_low(rec, r, p):
    """0094bb7b / 0094bcbb: a low ball coming in to him (after f_pick)."""
    f_pick(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    b = mc.u32(m + 0x68)
    rec.i32(b + 0x3f20, mc.i32(b + 8) - pick([1, 1, 0]))
    q = pick(rec.w.players + [0, 0])
    rec.i32(m + 0x42414, q)
    rec.i32(b + 0x3f10, pick([0x72, 0x69, 0x6a, 0x6b, 0, 0x96]))
    rec.i32(p + 0x64, pick([0, 5, 9, 10, 11, 19, 20, 21, 30, 39, 40, 41, 50]))
    rec.i32(m + 0x6d8, pick([0, 5, 10, 19, 20, 29, 30, 31]))
    e = mc.i32(p + 0x64)
    rec.i32(m + 0x6dc, pick([299, 300, 301, 500, 10 * e - 1, 10 * e, 10 * e + 1, r.randint(0, 900)]))
    if r.random() < 0.5:
        rec.i32(m + 0x6d0, mc.i32(p + 0x48) + r.randint(-6, 6))
        rec.i32(m + 0x6d4, mc.i32(p + 0x4c) + r.randint(-6, 6))
    if r.random() < 0.3:
        rec.i32(p + 0x8f4, pick([0x1c4, 0x190, 0x191, 0]))
    if r.random() < 0.3:
        rec.i32(m + 0x42420, pick([p, 0] + rec.w.players[:2]))
    rec.i8(p + 0xaa7, pick([0, 1]))
    rec.i32(p + 0xbb0, pick([0, 10, 20, 40, 60, 90]))
    rec.i32(p + 0xbf0, pick([0, 5, 10, 20]))


def f_late(rec, r, p):
    """0094bec5 / 0094c017: a late-restart taker or a loose ball nobody holds."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    now = mc.i32(m + 0xb0)
    team = mc.u32(p + 0x6c)
    mates = [q for q in rec.w.players if q != p and mc.u32(q + 0x6c) == team]
    rec.i32(m + 0x5ec0, 0)
    rec.i32(m + 0x423f8, 0 if P(0.9) else p)
    b = mc.u32(m + 0x68)
    if P(0.5):
        rec.i32(b + 0x3f20, mc.i32(b + 8))
    rec.i32(p + 0x8f4, pick([0x1c4, 0x19e, 0x19f, 0x19f, 0, 0x1a6]))
    rec.i32(p + 0x64, pick([0, 0, 5, 9, 10, 10, 11, 30, 0x258, 0x259]))
    third = int((mc.i32(p + 0xbb0) + 2) / 3) + 0x13
    rec.i32(m + 0x6d8, pick([third - 1, third, third + 1, 19, 20, 21, 60]))
    rec.i32(p + 0x8d0, now + pick([-1, 0, 0, 1, 1, 3, 10]))
    rec.i32(b + 4, now + pick([-3, 0, 2]))
    rec.i32(p + 0x24, mc.i32(b + 4) + pick([-1, 0, 1, 20]))
    c = pick(mates + [0, p]) if mates else 0
    rec.i32(m + 0x423dc, c)
    if c:
        rec.i32(c + 0xaac, pick([0, mc.u32(m + 0x42408), pick(rec.w.players)]))
        rec.i32(c + 0x8d0, mc.i32(p + 0x8d0) + pick([-1, 0, 1]))
        rec.i32(c + 0x34, mc.i32(c + 0x8d0) + pick([-1, 0, 1]))
        rec.i32(m + 0x423e0, pick([-1, -2, now, now + 1, mc.i32(c + 0x34), mc.i32(c + 0x34) - 1]))
    rec.i32(p + 0xb90, pick([-4, 0, 5, 20]))
    q = pick(rec.w.players)
    rec.i32(m + 0x42408, q)
    rec.i32(m + 0x1ec, pick([-1, now, now + 1, now + 2]))
    rec.i32(q + 0x34, mc.i32(m + 0x1ec) + pick([-1, 0, 3, 4, 5]))
    rec.i32(p + 0xb8c, pick([-1, 3, 5, 10, 20]))
    if P(0.5):
        k = pick(rec.w.players + [0])
        rec.i32(m + 0x42410, k)
        rec.i32(m + 0x14c, pick([0, 1]))
    rec.i32(m + 0x118, pick([0x72, 0x69, 0x6a, 0x6b, 0]))


def f_go(rec, r, p):
    """0094c0bb..0094c30a: go for a loose ball (after f_late's setup)."""
    f_late(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    now = mc.i32(m + 0xb0)
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    them = [q for q in rec.w.players if mc.u32(q + 0x6c) != team]
    mates = [q for q in rec.w.players if q != p and mc.u32(q + 0x6c) == team]
    rec.i32(p + 0x8f4, pick([0, 0x1a6, 0x1f4, 0x1c4]))
    rec.i32(p + 0x64, pick([11, 20, 40, 100]))
    b = mc.u32(m + 0x68)
    rec.i32(b + 0x3f20, mc.i32(b + 8) - 1)
    k = pick(them) if them else 0
    rec.i32(m + 0x42410, k)
    rec.i32(m + 0x42408, pick(them + [0]))
    rec.i32(m + 0x423f0 + 4 * pick([0, 1]), 0)
    if P(0.5):
        rec.i32(b + 0x3c, mc.i32(p + 0x48) + pick([-179, -100, 0, 100, 179, 180, 181, 300]))
        rec.i32(b + 0x40, mc.i32(p + 0x4c) + r.randint(-50, 50))
    rec.i16(p + 0x50, r.randint(0, 359))
    rec.i32(b + 0x3f10, pick([0x75, 0x76, 0x72, 0x69, 0, 0x96]))
    rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~0x746) | pick([0, 0x100, 0x400, 2, 4, 0x102, 0x40, 0x140, 0x704]))
    rec.i32(p + 0xb90, pick([-4, 5, 20]))
    if P(0.5):
        # in the attacked box (00904de0), near the ball
        Lh, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
        y = pick([r.randint(0, 170), Lh - r.randint(0, 170)])
        rec.i32(p + 0x4c, y)
        rec.i32(p + 0x48, cx + r.randint(-200, 200))
        rec.i32(b + 0x30, cx + r.randint(-200, 200))
        rec.i32(b + 0x34, pick([r.randint(0, 200), Lh - r.randint(0, 200)]))
    rec.i32(m + 0x118, pick([0x72, 0x69, 0x6a, 0x6b, 0]))
    rec.i32(b + 4, now - pick([1, 1, 0, 2]))
    rec.i32(p + 0xbb0, pick([0, 10, 20, 21, 40]))
    c = pick(mates + them + [0, 0])
    rec.i32(m + 0x423dc, c)
    if c:
        rec.i32(c + 0xbb0, mc.i32(p + 0xbb0) + pick([2, 3, 4, 0]))
    q = mc.u32(m + 0x42408)
    rec.i32(p + 0xaac, pick([q, q, 0, pick(rec.w.players)]))
    rec.i32(m + 0x128, pick([0x190, 0x191, 0x300, 0]))
    rec.i16(m + 6, pick([0xdf, 0xe0, 0xe0, 0xdb]))
    if q:
        rec.i32(q + 0xac0, pick([0, 0, 1]))
        rec.i16(q + 0x882, mc.u16(q + 0x882) ^ pick([0, 0x40, 0x140]))
    if P(0.5):
        rec.i32(b + 0x30, mc.i32(p + 0x48) + pick([-119, -120, 0, 119, 120, 199, 200, 201]))
        rec.i32(b + 0x34, mc.i32(p + 0x4c) + r.randint(-20, 20))
    if P(0.6):
        # 0094c23e: a line order near the ball late on, nobody of his own claiming it
        rec.i16(p + 0x882, mc.u16(p + 0x882) | pick([0x104, 0x204, 0x402]))
        rec.i32(m + 0x128, pick([0x191, 0x400]))
        rec.i32(p + 0xaac, 0)
        rec.i32(b + 0x30, mc.i32(p + 0x48) + r.randint(-150, 150))
        rec.i32(b + 0x34, mc.i32(p + 0x4c) + r.randint(-60, 60))
        rec.i32(m + 0x423dc, pick([0, 0] + them[:2] + mates[:1]))
        rec.i16(m + 6, pick([0xe0, 0xe0, 0xe0, 0xdf]))
        rec.i32(p + 0xb90, pick([5, 20, 20, -4]))
        rec.i32(m + 0x423f0 + 4 * (1 if mc.u8(p + 0x74) else 0), pick([p, 1, 0]))
        rec.i32(p + 0x48, mc.i32(p + 0x80) + pick([-300, 300, r.randint(-400, 400)]))


def f_side(rec, r, p):
    """0094c384..0094c5d2: near his last man, which side of the ball."""
    f_go(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    them = [q for q in rec.w.players if mc.u32(q + 0x6c) != team]
    rec.i32(m + 0x128, pick([0, 0x190]))
    k = mc.u32(team + 0x52c)
    if k and k != p and r.random() < 0.7:
        rec.i32(k + 0x4c, mc.i32(p + 0x4c) + pick([-60, -59, 0, 59, 60, r.randint(-100, 100)]))
    elif r.random() < 0.3:
        rec.i32(team + 0x52c, p)
    rec.i32(m + 0x423dc, pick([0, 0, 0] + them[:2]))
    b = mc.u32(m + 0x68)
    rec.i16(b + 0x3eec, r.randint(0, 359))
    rec.i32(p + 0xac4, pick([0, 0, pick(rec.w.players)]))
    rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~0x7c6) | pick([0x80, 0x100, 0x200, 0x400, 0, 0x180, 0x600]))
    rec.i16(p + 0x888, pick([0, 0x80, 0x100, 0x400, 0x800, 0xc00, 0x180]))
    W = mc.i32(p + 0x7c)
    rec.i32(b + 0x30, pick([mc.i32(p + 0x80) + pick([-1, 0, 1, r.randint(-200, 200)]),
                            int(W / 3) + pick([-1, 0, 1]), int(2 * W / 3) + pick([-1, 0, 1]), r.randint(0, W)]))
    rec.i32(p + 0xb90, pick([-4, -4, 5, 20]))
    rec.i8(p + 0x5b, pick([0, 1]))


def f_chase(rec, r, p):
    """0094c5d2..0094c86e: a chase (+0x8f4 0x190 / 0x191) and the meeting flags."""
    f_side(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    now = mc.i32(m + 0xb0)
    team = mc.u32(p + 0x6c)
    them = [q for q in rec.w.players if mc.u32(q + 0x6c) != team]
    b = mc.u32(m + 0x68)
    rec.i32(p + 0x8f4, pick([0x190, 0x191, 0x191, 0x1a6]))
    rec.i32(p + 0x64, pick([0, 10, 15, 16, 20, 21, 50, 80, 81, 100]))
    third = int((mc.i32(p + 0xbb0) + 2) / 3) + 0x13
    rec.i32(m + 0x6d8, pick([third - 1, third, third + 1, 60]))
    rec.i32(p + 0x8d0, now + pick([-1, 0, 0, 1, 2, 5]))
    rec.i32(b + 4, now + pick([-3, 0]))
    rec.i32(p + 0x24, mc.i32(b + 4) + pick([0, 1, 1, 30]))
    c = pick(them + [0, 0]) if them else 0
    rec.i32(p + 0xac4, c)
    if c:
        rec.i8(c + 0x9c0, pick([0, 0, 1]))
        rec.i32(c + 0x64, mc.i32(p + 0x64) + pick([-21, -20, -19, 0]))
        if r.random() < 0.3:
            rec.i32(m + 0x423f8, c)
    rec.i32(m + 0x1ec, pick([-1, -1, now, now + 2]))
    q = pick(rec.w.players + [0])
    rec.i32(m + 0x42408, q)
    if q:
        rec.i32(q + 0x34, mc.i32(m + 0x1ec) + pick([-2, 0, 2, 3, 30]))
    rec.i32(p + 0x34, now + pick([-1, 0, 1, 1, 2, 5]))
    rec.i16(p + 0x58, r.randint(0, 359))
    rec.i8(p + 0x9bb, 1)
    rec.i32(p + 0x8b0, pick([0, 0, 1, 10, 49, 50]))
    rec.i32(p + 0x8b4, pick(rec.w.players))
    rec.i32(p + 0xaac, pick([q, 0, pick(rec.w.players)]))


def f_restart(rec, r, p):
    """0094b5f5..0094bb88: a restart pending, by kind (MATCH+0x5ec4)."""
    f_pick(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    now = mc.i32(m + 0xb0)
    team = mc.u32(p + 0x6c)
    them = [q for q in rec.w.players if mc.u32(q + 0x6c) != team]
    mates = [q for q in rec.w.players if q != p and mc.u32(q + 0x6c) == team]
    rec.i32(m + 0x5ec0, 1)
    b = mc.u32(m + 0x68)
    rec.i32(b + 0x3f20, mc.i32(b + 8) + pick([0, 0, -1]))
    if r.random() < 0.6:
        rec.i32(m + 0x42408, 0)
    rec.i8(p + 0x9b8, pick([0, 2, 2, 3, 4]))
    rec.i32(m + 0x5ec4, pick([6, 6, 6, 5, 5, 3]))
    rec.i8(p + 0xaa7, pick([0, 0, 0, 1]))
    rec.i8(p + 0x883, (mc.u8(p + 0x883) & ~7) | pick([0, 1, 2, 4]))
    rec.i8(p + 0x882, (mc.u8(p + 0x882) & ~0x66) | pick([0, 2, 4, 0x20, 0x40, 0]))
    rec.i8(p + 0x884, mc.u8(p + 0x884) & ~0x60 if r.random() < 0.8 else mc.u8(p + 0x884) | 0x20)
    rec.i32(p + 0xaa8, pick([0] + them[:3]) if them else 0)
    rec.i8(p + 0x5b, pick([0, 1]))
    rec.i32(m + 0x42424, pick([0, 0, 1]))
    h = pick([0, 0] + them[:3] + mates[:2])
    rec.i32(m + 0x423f8, h)
    if h:
        rec.i32(h + 0x9c4, pick([0, 0x40, 0x80, 0x400, 0x1]))
        if r.random() < 0.5:
            far = mc.i32(h + 0x78)
            rec.i32(h + 0x4c, pick([0x50, far - 0x50, r.randint(0, max(far, 1))]))
    rec.i32(p + 0x64, pick([0, 10, 19, 20, 0x28, 0x29, 0x77, 0x78, 100]))
    rec.i32(p + 0x8f4, pick([0x4b0, 0x57d, 0x57e, 0x19b, 0x19c, 0, 0x190]))
    rec.i32(p + 0xbb0, pick([5, 10, 20, -1]))
    rec.i32(m + 0x1ec, pick([-1, -1, now + 2, now + 10]))
    rec.i32(p + 0x8e4, r.randint(0, 900))
    rec.i32(p + 0xbb0, pick([5, 10, 20, 20, -1]))
    if r.random() < 0.3:
        rec.i32(b + 8, mc.i32(b + 0x3f20) + pick([1, 3, 10, 40, 100]))


def f_meet2(rec, r, p):
    """0094c86e..0094cc82: a meeting point found, give up or take it."""
    f_chase(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    team = mc.u32(p + 0x6c)
    mates = [q for q in rec.w.players if q != p and mc.u32(q + 0x6c) == team]
    rec.i32(p + 0x8f4, pick([0x190, 0x191, 0x1a6, 0]))
    rec.i32(p + 0xb8c, pick([5, 10, 20, -1]))
    rec.i32(p + 0xb90, pick([-4, 5, 20, 20]))
    rec.i8(p + 0x882, (mc.u8(p + 0x882) & ~6) | pick([0, 2, 4]))
    c = pick([0, 0, p] + mates[:3])
    rec.i32(m + 0x423dc, c)
    rec.i32(m + 0x423e0, mc.i32(m + 0xb0) + pick([-5, 0, 5, 50]))
    if c and c != p:
        rec.i32(c + 0xaac, pick([0, mc.u32(m + 0x42408)]))
    rec.i32(m + 0x42410, pick([0, 0, 0, p] + mates[:2]))
    rec.i32(p + 0x64, pick([0, 15, 20, 30, 0x64, 0x65, 120]))
    now = mc.i32(m + 0xb0)
    rec.i32(m + 0x1ec, pick([-1, now, now + 5, now + 20, now + 60]))
    if r.random() < 0.4:
        b = mc.u32(m + 0x68)
        rec.i32(b + 8, mc.i32(b + 0x3f20) + pick([1, 5, 30, 100]))


def f_mate(rec, r, p):
    """0094cdaa..: a team-mate on the ball, leave it to him or chase."""
    f_chase(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    now = mc.i32(m + 0xb0)
    team = mc.u32(p + 0x6c)
    mates = [q for q in rec.w.players if q != p and mc.u32(q + 0x6c) == team]
    rec.i32(p + 0x8f4, pick([0x1a6, 0, 0x190]))
    if mates:
        q = pick(mates)
        rec.i32(m + 0x42408, q)
        rec.i32(q + 0x64, pick([0x1e, 0x1f, 0x64, 0x65, 50]))
        rec.i32(m + 0x14c, pick([q, 0]))
    rec.i32(mc.u32(m + 0x68) + 0x3ef0, pick([0, 0, 1]))
    rec.i32(m + 0x1ec, pick([-1, now, now + 3, now + 10, now + 30]))
    rec.i32(p + 0x64, pick([0, 0x1e, 0x1f, 50]))
    rec.i32(m + 0x42410, pick([0, p]))
    if r.random() < 0.6:
        f_after(rec, r, p)


def f_after(rec, r, p):
    """0094cea4..0094d18c: who is quicker to the mate's ball."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    now = mc.i32(m + 0xb0)
    b = mc.u32(m + 0x68)
    q = mc.u32(m + 0x42408)
    sp = pick([0, 5, 0x13, 0x14, 0x1d, 0x1e, 0x31, 0x32, 0x3b, 0x3c, 80])
    rec.i32(p + 0x64, sp)
    if q:
        rec.i32(q + 0x64, pick([sp + 1, sp + 0xc7, sp + 0xc8, 2 * sp, 2 * sp + 1, 75, 76, 150, 151, sp - 1, 0]))
        rec.i8(q + 0x882, (mc.u8(q + 0x882) & ~1) | pick([0, 1]))
        rec.i32(q + 0x34, now + pick([-1, 0, 2, 5, 40]))
    rec.i32(m + 0x1ec, pick([-1, -1, now + 3, now + 8, now + 9, now + 40]))
    rec.i16(m + 6, pick([0xc8, 0xc9, 0xcb, 0xcc, 0xe0]))
    rec.i32(m + 0x6dc, pick([0, 100, 0x12b, 0x12c, 500, r.randint(0, 800)]))
    rec.i32(b + 4, now - pick([0, 1, 3, 4, 5, 10, 30]))
    rec.i32(b + 0xc, now + pick([-1, 0, 1, 10, 40]))
    rec.i16(p + 0x58, r.randint(0, 359))
    rec.i16(b + 0x3eec, r.randint(0, 359))
    if r.random() < 0.5:
        rec.i32(b + 0x30, mc.i32(p + 0x48) + r.randint(-150, 150))
        rec.i32(b + 0x34, mc.i32(p + 0x4c) + r.randint(-150, 150))
    rec.i32(m + 0x42410, pick([0, 0, p]))


def _temper(c):
    """The RANDOM's output step on a state cell (as src/core/random.js)."""
    y = c ^ (c >> 11)
    y ^= ((y & 0xff3a58ad) << 7) & 0xffffffff
    y ^= ((y & 0xffffdf8c) << 15) & 0xffffffff
    return ((y >> 18) ^ y) & 0x7fffffff


def _cell_for(r, k):
    """A state cell whose draw is k below 0x5a and k + 1 below 0x5b (so a
    compare against k tells the two ranges apart)."""
    while True:
        c = r.getrandbits(32)
        y = _temper(c)
        if (y * 180) >> 32 == k and (y * 182) >> 32 == k + 1:
            return c


@functools.lru_cache(maxsize=None)
def _cells(k):
    import random
    rr = random.Random(f'p3c3-cells-{k}')
    return tuple(_cell_for(rr, k) for _ in range(8))


def f_turn(rec, r, p):
    """0094d043..0094d085: the ball's heading against the mate's line to
    him, compared with a draw below 0x5a. The mate stands on him (heading
    0), the ball heads k, and every draw is one that is k below 0x5a but
    k + 1 below 0x5b."""
    f_mate(rec, r, p)
    f_after(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    q = mc.u32(m + 0x42408)
    if not q:
        return
    b = mc.u32(m + 0x68)
    sp = r.randint(0x32, 0x50)
    rec.i32(p + 0x64, sp)
    rec.i32(q + 0x64, sp + r.randint(max(1, 0x65 - sp), 0xc7))
    rec.i32(m + 0x1ec, -1)
    rec.i16(m + 6, pick([0xc8, 0xc8, 0xcb, 0xe0]))
    rec.i32(m + 0x42410, 0)
    rec.i32(b + 0x3ef0, 0)
    rec.i32(b + 8, mc.i32(b + 0x3f20) + pick([1, 5, 40]))
    rec.i32(q + 0x48, mc.i32(p + 0x48))
    rec.i32(q + 0x4c, mc.i32(p + 0x4c))
    k = r.randint(0, 89)
    rec.i16(b + 0x3eec, k if r.random() < 0.7 else (360 - k) % 360)
    st = m + MATCH_RANDOM + 4
    idx = r.randint(41, 624)
    rec.i32(st + 0x9c0, idx)
    cells = _cells(k)
    for j in range(40):
        rec.i32(st + 4 * (idx - 1 - j), cells[j % len(cells)])


def f_race(rec, r, p):
    """0094d18c..0094d269: first to the ball against his man (+0xac4)."""
    f_mate(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    team = mc.u32(p + 0x6c)
    them = [q for q in rec.w.players if mc.u32(q + 0x6c) != team]
    h = mc.u32(m + 0x423f8)
    if h and r.random() < 0.8:
        rec.i8(h + 0x8ad, 0)
    elif h:
        rec.i8(h + 0x8ad, 1)
    rec.i8(p + 0x9b8, pick([1, 1, 1, 0, 2]))
    c = pick(them + [0]) if them else 0
    rec.i32(p + 0xac4, c)
    b = mc.u32(m + 0x68)
    rec.i32(b + 0x3c, mc.i32(p + 0x48) + r.randint(-200, 200))
    rec.i32(b + 0x40, mc.i32(p + 0x4c) + r.randint(-200, 200))
    rec.i16(p + 0x50, r.randint(0, 359))
    rec.i32(p + 0x348, r.randint(0, 20))
    rec.i32(p + 0x64, r.randint(0, 120))
    if c:
        rec.i32(c + 0x48, mc.i32(p + 0x48) + r.randint(-60, 60))
        rec.i32(c + 0x4c, mc.i32(p + 0x4c) + r.randint(-60, 60))
        rec.i16(c + 0x50, r.randint(0, 359))
        rec.i32(c + 0x348, r.randint(0, 20))
        rec.i32(c + 0x64, r.randint(0, 120))


def f_loose(rec, r, p):
    """0094d269..0094d9b4: after the race: first to it, his man, the
    toucher he marks, and a loose ball near the spot."""
    f_race(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    now = mc.i32(m + 0xb0)
    team = mc.u32(p + 0x6c)
    them = [q for q in rec.w.players if mc.u32(q + 0x6c) != team]
    b = mc.u32(m + 0x68)
    rec.i32(m + 0x1f8, pick([0, 1, 1]))
    rec.i32(b + 8, mc.i32(b + 0x3f20) + pick([0, 0, 1, 10]))
    if r.random() < 0.5:
        rec.i32(p + 0xac4, 0)
    c = mc.u32(p + 0xac4)
    if c:
        rec.i32(c + 0x64, pick([0x3c, 0x3d, 10, 30]))
        rec.i8(c + 0x830, pick([mc.u8(p + 0x906), mc.u8(p + 0x906) ^ 1]))
    rec.i32(p + 0x8f4, pick([0x1c4, 0x19e, 0x19f, 0x190, 0x191, 0, 0x1a6, 0x1a7, 0x1f4, 0x4b3]))
    rec.i32(p + 0x64, pick([0, 9, 0xa, 0xb, 0xf, 0x10, 0x14, 0x1e, 0x1f, 0x3b, 0x3c, 80]))
    q = pick(them[:3] + [0]) if them else 0
    rec.i32(m + 0x42408, pick([q, q, 0]))
    rec.i32(p + 0xaac, pick([q, q, 0]))
    rec.i32(p + 0x34, now + pick([3, 4, 5, 10]))
    rec.i32(m + 0x1ec, pick([-1, -1, now + 5]))
    rec.i32(m + 0x6dc, pick([0, 50, 0x12b - mc.i32(p + 0x64), 0x12c - mc.i32(p + 0x64), 0x12b, 0x12c, 250]))
    rec.i16(b + 0x3eec, pick([0x59, 0x5a, 0x5b, 0x10d, 0x10e, 0x10f, r.randint(0, 359)]))
    rec.i32(b + 0x3c, mc.i32(p + 0x48) + pick([r.randint(-60, 60), r.randint(-200, 200), r.randint(-400, 400)]))
    rec.i32(b + 0x40, mc.i32(p + 0x4c) + pick([r.randint(-60, 60), r.randint(-200, 200), r.randint(-400, 400)]))
    if r.random() < 0.3:
        W, Lh = mc.i32(p + 0x7c), mc.i32(p + 0x78)
        rec.i32(b + 0x3c, pick([0, 10, 40, W - 40, W - 10, W]))
        rec.i32(b + 0x40, pick([0, 10, 60, Lh - 60, Lh - 10, Lh]))
    rec.i32(b + 0x30, mc.i32(b + 0x3c))
    rec.i32(b + 0x34, mc.i32(b + 0x40))
    rec.i32(m + 0x6d0, mc.i32(p + 0x48) + r.randint(-100, 100))
    rec.i32(m + 0x6d4, mc.i32(p + 0x4c) + r.randint(-100, 100))
    rec.i32(b + 0x3f10, pick([0x77, 0]))
    rec.i32(m + 0x5ec0, pick([mc.u32(p + 0x70), 0]))
    rec.i16(m + 6, pick([0xdb, 0xdc, 0xe0]))


def f_pair(rec, r, p):
    """0094d488..0094e1a7: pairing with the team's pair man (+0x59c)."""
    f_loose(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    team = mc.u32(p + 0x6c)
    mates = [q for q in rec.w.players if q != p and mc.u32(q + 0x6c) == team]
    if not mates:
        return
    k = pick(mates + [mates[0], 0, p])
    rec.i32(team + 0x59c, k)
    rec.i32(p + 0x890, pick([0, 0, 0, 1]))
    if k:
        rec.i32(k + 0x894, pick([0, 0, 0, 1]))
        rec.i8(k + 0x882, (mc.u8(k + 0x882) & ~6) | pick([0, 2, 4]))
        a = pick([mc.u32(p + 0xac4), mc.u32(m + 0x42408), 0])
        rec.i32(k + 0xaa8, a)
    rec.i8(p + 0x882, (mc.u8(p + 0x882) & ~0xf) | pick([0, 0, 2, 4, 1, 8]))
    rec.i8(p + 0xaa7, pick([0, 0, 1]))
    rec.i32(p + 0xbf4, pick([-2, 0, 5, 10, 20]))
    rec.i32(team + 0x578, mc.i32(p + 0x4c) + r.randint(-300, 300))
    rec.i8(p + 0x5b, pick([0, 1]))


def f_feet(rec, r, p):
    """0094d77e..0094d8ef: a loose ball across him, at the edges: his
    distance to it at tick + 2 near 0x3c, to where it comes down near
    150 / 200 / 350."""
    f_loose(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    b = mc.u32(m + 0x68)
    sp = r.randint(0xa, 0x3b) if r.random() < 0.7 else pick([0x3c, 80])
    rec.i32(p + 0x64, sp)
    rec.i32(b + 8, mc.i32(b + 0x3f20) + pick([1, 3, 10, 30]))
    rec.i32(m + 0x6dc, pick([0x12c, 400, 0x12c - sp]))
    rec.i32(p + 0x8f4, pick([0, 0x1a6, 0x1f4]))
    rec.i8(p + 0x5b, 0)
    rec.i16(b + 0x3eec, r.randint(0x5a, 0x10e))
    rec.i32(p + 0xac4, 0)
    rec.i8(p + 0x9b8, pick([1, 1, 0, 2]))
    x, y = mc.i32(p + 0x48), mc.i32(p + 0x4c)
    k = r.randint(0x28, 0x50)
    rec.i32(b + 0x30, x + pick([k, -k, 0]))
    rec.i32(b + 0x34, y + pick([k, -k, 0]))
    # (the distance is a table approximation: spread round the bounds)
    first = mc.u8(p + 0x9b8) == 1
    d = pick([200 if first else 150, 200 if first else 150, 350]) + r.randint(-4, 4)
    import math
    th = r.uniform(0, 2 * math.pi)
    rec.i32(b + 0x3c, x + int(round(d * math.cos(th))))
    rec.i32(b + 0x40, y + int(round(d * math.sin(th))))


def f_toucher(rec, r, p):
    """0094d9b4..0094de5b: the toucher and the claimer, then where the
    ball is at the tick he can make (+0x10, MATCH+0xd0)."""
    f_feet(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    now = mc.i32(m + 0xb0)
    b = mc.u32(m + 0x68)
    team = mc.u32(p + 0x6c)
    them = [q for q in rec.w.players if mc.u32(q + 0x6c) != team]
    mates = [q for q in rec.w.players if q != p and mc.u32(q + 0x6c) == team]
    q = pick([0, 0] + them[:2] + mates[:1])
    rec.i32(m + 0x42408, q)
    sp = mc.i32(p + 0x64)
    if q:
        rec.i32(q + 0x64, sp + pick([-1, 0, 1, 0x3b, 0x3c, 0x3d, 100]))
        rec.i32(q + 0x34, now + pick([0, 1, 2, 3, 10]))
    rec.i32(m + 0x1ec, pick([-1, -1, now, now + 1, now + 2]))
    c = pick([0, 0] + them[:2])
    rec.i32(m + 0x423dc, c)
    rec.i32(m + 0x423e0, pick([-1, now + 1, now + 3]))
    if c:
        rec.i32(c + 0x34, now + pick([1, 2, 3, 4, 6]))
    rec.i32(p + 0x8f8, now + pick([0, 2, 5]))
    if r.random() < 0.4:
        rec.i32(p + 0x64, pick([0x3b, 0x3c]))
        rec.i32(p + 0x8f4, pick([0x1c4, 0x19e, 0x19f, 0x190, 0x191]))
        rec.i32(m + 0x423e0, now + 3)
    rec.i32(b + 0x10, pick([-1, -1, now, now + 2, now + 5, now + 40]))
    rec.i32(m + 0xd0, now + pick([0, 3, 10, 30]))
    rec.i16(m + 6, pick([0xda, 0xdb, 0xe0]))
    rec.i32(p + 0xb94, pick([-2, 0, 5, 10]))


def f_his(rec, r, p):
    """0094df9e..0094e1a7: no pair man: pairing with his own man +0xac4."""
    f_pair(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    team = mc.u32(p + 0x6c)
    mates = [q for q in rec.w.players if q != p and mc.u32(q + 0x6c) == team]
    if r.random() < 0.6:
        rec.i32(team + 0x59c, 0)
    c = pick(mates + [0]) if mates else 0
    rec.i32(p + 0xac4, c)
    rec.i32(p + 0x890, pick([0, 0, 0, 1]))
    rec.i8(p + 0x882, (mc.u8(p + 0x882) & ~6) | pick([0, 0, 0, 2]))
    if c:
        rec.i8(c + 0x882, (mc.u8(c + 0x882) & ~1) | pick([0, 0, 0, 1]))
        rec.i32(c + 0x890, pick([0, 0, 1]))
        rec.i32(c + 0x894, pick([0, 0, 1]))
        rec.i32(c + 0x4c, mc.i32(p + 0x4c) + r.randint(-150, 150))
        rec.i32(c + 0x48, mc.i32(p + 0x48) + r.randint(-150, 150))
        rec.i32(c + 0xbf4, pick([-2, 0, 5, 10]))
    rec.i32(p + 0xb94, pick([-2, 0, 5, 10]))
    rec.i32(p + 0xbf4, pick([-2, 0, 5, 10]))
    rec.i16(m + 6, pick([0xda, 0xdb, 0xe0]))


FOCUS = [f_follow, f_runon, f_meet, f_pick, f_low, f_late, f_go, f_side, f_chase,
         f_restart, f_restart, f_meet2, f_meet2, f_mate, f_mate, f_turn, f_turn, f_race, f_race, f_loose, f_loose, f_loose, f_pair, f_pair, f_pair, f_feet, f_feet, f_feet, f_feet, f_feet, f_feet,
         f_toucher, f_toucher, f_toucher, f_his, f_his, f_his]


def gen_root(rec, r):
    w = rec.w
    if r.random() < 0.7:
        reseed(rec, r, MATCH_RANDOM)
    else:
        scripted_draws(rec, r, MATCH_RANDOM, k=20, zero=r.choice([0.2, 0.5]))
    p = w.call['ecx'] if r.random() < 0.3 else r.choice(w.players)
    if r.random() < 0.95:
        fuzz_head(rec, r, p)
    if r.random() < 0.75:
        r.choice(FOCUS)(rec, r, p)
    return [probe_call(rec, p)]


def gen_real(rec, r):
    """The traced call as it was (no change), as a frontier probe."""
    return [probe_call(rec, rec.w.call['ecx'])]


GROUPS = {}
NS = len(root_samples())
for _k in range(0, NS, 3):
    GROUPS[f'm4-p3c3-root-{_k:02d}'] = (root_world(_k), gen_root, 0.3)
for _k in range(NS):
    GROUPS[f'm4-p3c3-real-{_k:02d}'] = (root_world(_k), gen_real, 0.0001)


# ---- P3-C5: 0094e1a7 onwards -------------------------------------------

def _sides(rec, p):
    mc = rec.mc
    team = mc.u32(p + 0x6c)
    mates = [q for q in rec.w.players if q != p and mc.u32(q + 0x6c) == team]
    them = [q for q in rec.w.players if mc.u32(q + 0x6c) != team]
    return mates, them


def _y_near(r, mc, p, far):
    """A y near one end of the pitch (+0x78 long), round the 300 bound."""
    L = mc.i32(p + 0x78)
    d = r.choice([299, 300, 301, r.randint(0, 600)])
    return L - d if far else d


def f_hold(rec, r, p):
    """0094e1a7..0094e3d3: the holder with +0x8ad, and holding the
    offside line past +0x84."""
    f_his(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    mates, them = _sides(rec, p)
    b = mc.u32(m + 0x68)
    h = pick([0, 0, 0] + them[:2] + mates[:1])
    rec.i32(m + 0x423f8, h)
    if h:
        rec.i8(h + 0x8ad, pick([0, 1, 1]))
        rec.i32(h + 0x9c4, pick([0, 0x100, 0x40]))
    late = mc.u8(h + 0x8ad) if h else 0
    rec.i8(p + 0x5b, pick([0, 1]))
    y = mc.i32(p + 0x4c)
    rec.i32(m + 0x6d4, y + pick([-1, 0, 1, r.randint(-400, 400)]))
    rec.i32(p + 0x84, y + pick([-1, 0, 1, r.randint(-300, 300)]))
    if P(0.7):
        rec.i8(p + 0x882, mc.u8(p + 0x882) | pick([0x20, 0x40, 0x60]))
    elif P(0.5):
        rec.i8(p + 0x884, mc.u8(p + 0x884) | 0x20)
    rec.i16(m + 6, pick([0xd0, 0xd1, 0xd2, 0xdb, 0xe0]))
    c = pick(mates[:2] + them[:3] + [0])
    rec.i32(p + 0xac4, c)
    if c:
        if P(0.3):
            rec.i32(c + 0x8f4, pick(WINNING))
            rec.i32(m + 0x42420, c)
        rec.i32(c + 0x4c, y + r.randint(-200, 200))
        rec.i32(c + 0x84, mc.i32(c + 0x4c) + pick([-1, 1, r.randint(-200, 200)]))
    rec.i32(b + 8, mc.i32(b + 0x3f20) + pick([-1, 0, 1, 5]))
    rec.i16(b + 0x3eec, pick([0, 0x3c, 0x3d, 0x3c + 0xb4 - 0x78, 0xb4, 0x78, 0x77, 0xf0, 0xf1, 0x12c, 0x12b,
                             r.randint(0, 359)]))
    rec.i32(p + 0xb94, pick([-2, 0, 5, 10]))
    rec.i8(p + 0xaa7, pick([0, 0, 1]))
    rec.i32(mc.u32(p + 0x70) + 0x578, mc.i32(m + 0x6d4) + r.randint(-100, 100))
    if late:
        # 009573fd: the 0xd4 gate, the distance bounds and near his own end
        rec.i16(m + 6, pick([0xd3, 0xd4, 0xd5]))
        rec.i8(p + 0xaa7, pick([0, 1, 1]))
        rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~0x740) | pick([0, 0x40, 0x140, 0x100]))
        rec.i32(m + 0x6d4, _y_near(r, mc, p, mc.u32(m + 0x5ebc) != mc.u32(p + 0x6c)))
        if r.random() < 0.5:
            # near the target: under 0x78 away, round 0x78, 300 from his end
            rec.i8(p + 0xaa7, 1)
            rec.i16(p + 0x882, mc.u16(p + 0x882) & ~0x740)
            rec.i32(p + 0x48, mc.i32(m + 0x6d0) + r.randint(-60, 60))
            rec.i32(p + 0x4c, mc.i32(m + 0x6d4) + pick([r.randint(-60, 60), 0x77, -0x77, 0x78, -0x78, 0x79, -0x79]))


def f_free(rec, r, p):
    """0094e3d3..0094e4f6: nobody's game: a fast player stops."""
    f_hold(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    mates, them = _sides(rec, p)
    if P(0.7):
        rec.i32(m + 0x423f8, 0)
    if P(0.5):
        rec.i32(p + 0xb94, -2)
    rec.i32(m + 0x6d4, _y_near(r, mc, p, mc.u32(m + 0x5ebc) == mc.u32(p + 0x6c)) if P(0.7) else r.randint(0, mc.i32(p + 0x78)))
    rec.i32(p + 0x64, pick([0x12c, 0x12d, 0x12e, 400, 0x100]))
    rec.i8(mc.u32(p + 0x6c) + 0x570, pick([0, 0, 0, 1]))
    rec.i8(mc.u32(p + 0x70) + 0x570, pick([0, 0, 0, 1]))
    rec.i32(p + 0x54, pick([0, 0, 0, 1]))
    c = mc.u32(p + 0xac4)
    if c and P(0.5):
        rec.i32(c + 0x6c, mc.u32(p + 0x6c))
    rec.i8(p + 0x882, (mc.u8(p + 0x882) & ~0xf) | pick([0, 0, 1, 8]))
    rec.i32(p + 0xaac, pick([0, 0, c, mc.u32(m + 0x42408), pick(them + [0])]))
    rec.i32(p + 0x84, mc.i32(p + 0x4c) + pick([-1, 1, r.randint(-300, 300)]))
    rec.i32(p + 0xbac, pick([-25, -25, 0, 3, 10, 100]))
    rec.i32(p + 0xbcc, pick([0, 10, 100]))
    rec.i32(p + 0xc0, pick([0, 0x320, 0x321, 1000, 2000, 5000, r.randint(0, 9000)]))


def _man(rec, r, p, c):
    """His man c's late order, holding and ticks (manLate / manTick)."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    now = mc.i32(m + 0xb0)
    rec.i16(m + 6, pick([0xc8, 0xc9, 0xca, 0xdb, 0xe0]))
    if r.random() < 0.3:
        rec.i32(c + 0x8f4, pick(WINNING))
        rec.i32(m + 0x42420, pick([c, 0]))
    else:
        rec.i32(c + 0x8f4, pick(LATE6 + [0x1a6, 0]))
    rec.i8(c + 0x8a1, pick([0, 0, 0, 1]))
    rec.i8(c + 0x8a2, pick([0, 1]))
    rec.i32(m + 0x423dc, pick([c, 0]))
    rec.i32(c + 0x34, now + pick([0, 1, 2, 3, 4, 5, 8, 20]))
    rec.i32(m + 0x1ec, now + pick([-1 - now, 2, 3, 4, 6]))
    rec.i32(m + 0x423e0, now + pick([1, 3, 5, 9]))
    rec.i32(c + 0x9c8, now + pick([1, 3, 5, 9]))
    rec.i32(c + 0x48, mc.i32(p + 0x48) + r.randint(-150, 150))
    rec.i32(c + 0x4c, mc.i32(p + 0x4c) + pick([r.randint(-150, 150), 0x13, -0x13, 0x14, -0x14, 0x50, -0x50, 0x51, -0x51]))
    rec.i32(c + 0x54, pick([0, 0x4b, 0x4c, 0x63, 0x64, 200]))
    g = mc.u32(p + 0xc60)
    if g:
        rec.i8(g + 0x19, pick([0, 1, 3, 10]))


def f_meetman(rec, r, p):
    """0094e4f6..0094e8ed: meeting his man (an opponent) on a late order."""
    f_free(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    mates, them = _sides(rec, p)
    now = mc.i32(m + 0xb0)
    if r.random() < 0.8:
        rec.i32(p + 0xb94, -2)
        rec.i8(p + 0xaa7, 0)
        rec.i32(p + 0x64, 0x100)
    rec.i32(m + 0x423f8, pick([0, 0, pick(them + [0])]))
    c = pick(them[:4] + [0]) if them else 0
    rec.i32(p + 0xac4, c)
    rec.i32(p + 0xbac, pick([0, 3, 10, 100, -25]))
    rec.i32(p + 0x8fc, now + pick([-9, -8, -7, 0, 2]))
    rec.i32(p + 0x8f4, pick(LATE6 + [0x25a, 0x25c, 0x25b, 0x1a6]))
    if c:
        rec.i32(c + 0x988, mc.i32(p + 0x8fc) + pick([-1, 0, 1, 10]))
        _man(rec, r, p, c)
        rec.i8(c + 0x830, r.randint(0, 20))
    rec.i32(p + 0xba4, pick([-9, 0, 5, 20]))
    rec.i32(p + 0xb90, pick([-4, 0, 5, 20]))
    rec.i32(p + 0xbdc, pick([0, 1, 5, 20]))
    rec.i32(p + 0xbb4, pick([1, 5, 20]))
    rec.i8(p + 0x5b, pick([0, 1]))
    rec.i32(p + 0x64, pick([0x1d, 0x1e, 0x1f, 0x100]))


def f_sidemeet(rec, r, p):
    """0094e8f2..0094eb04: the other side's man (sidePlayer) is the
    toucher."""
    f_meetman(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    side = mc.u8(p + 0x74)
    side = side - 256 if side & 0x80 else side
    s = mc.u32(m + 4 * (0x108fb - side))
    if r.random() < 0.8 and s:
        rec.i32(m + 0x42408, s)
        rec.i32(p + 0x8f4, pick([0x1a6, 0x1a6, 0, LATE6[0]]))
        rec.i8(s + 0x830, r.randint(0, 3))
        rec.i8(p + 0x906, pick([mc.u8(s + 0x830), r.randint(0, 3)]))
        rec.i8(p + 0x9b8, pick([0, 1, 2, 3, 4]))
        rec.i32(s + 0x64, pick([0, 50, 200, 1000]))
        rec.i32(s + 0x48, mc.i32(p + 0x48) + r.randint(-150, 150))
        rec.i32(s + 0x4c, mc.i32(p + 0x4c) + r.randint(-150, 150))
        rec.i32(p + 0x4c, _y_near(r, mc, p, mc.u32(m + 0x5ebc) == mc.u32(p + 0x6c)))
        rec.i32(p + 0xbac, pick([0, 1, 2, 3, 10, 100]))


def f_mark(rec, r, p):
    """0094eb09..0094f0ed: marking an opponent +0xac4."""
    f_meetman(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    mates, them = _sides(rec, p)
    now = mc.i32(m + 0xb0)
    if P(0.8):
        rec.i32(p + 0xbac, pick([-25, 0, 3, 10]))     # F+0x3c often 0: no meetMan at 0094e4f6
        rec.i32(m + 0x42408, pick([0] + mates[:1]))
    rec.i8(p + 0x9b8, pick([0, 1, 2, 3, 4]))
    rec.i8(p + 0x9b9, pick([0, 1, 2, 3, 4]))
    rec.i8(p + 0x9ba, pick([0, 1]))
    rec.i32(p + 0xaac, pick([0, mc.u32(p + 0xac4), pick(them + [0])]))
    rec.i32(p + 0x8f4, pick([0x1a6, 0x1a6, 0x198, 0x1a2, 0x1a0, 0x19a, 0] + LATE6))
    rec.i32(p + 0x8fc, now + pick([-17, -16, -15, -9, -8, -7, -5, -4, -3, 0]))
    rec.i8(p + 0xaa7, pick([0, 0, 0, 1]))
    rec.i32(p + 0x64, pick([0xe, 0xf, 0x13, 0x14, 0x40, 0x78, 0x79, 0xfa, 0xfb]))
    c = mc.u32(p + 0xac4)
    if c:
        rec.i32(c + 0xac0, pick([0, 1, 2, 3]))
        rec.i32(p + 0xaa8, pick([c, 0]))
        rec.i32(c + 0x64, mc.i32(p + 0x64) + pick([-1, 0, 1, -50]))
        if P(0.3):
            rec.i32(c + 0x64, pick([0x63, 0x64, 0x65]))
        rec.i16(c + 0x58, r.randint(0, 359))
        rec.i32(c + 0x54, pick([0x4b, 0x4c, 0x63, 0x64, 0x65, 200]))
    rec.i32(p + 0xb4, mc.i32(p + 0xb8) + pick([0x51615, 0x51616, 0x60000, 0x70000, 0x80000, 0x90000, 0xa0000]))
    rec.i32(p + 0xc68, pick([0, 0, 0x400, 0x200, 0x80]))
    rec.i32(m + 0x6d8, pick([0, 0xe, 0xf, 0x10]))
    rec.i32(p + 0xc0, pick([0, 50, 100, 200, 400]))
    rec.i32(p + 0xbb4, pick([-1, 0, 1, 5]))
    rec.i32(p + 0x890, pick([0, 0, 0, 1]))
    rec.i8(p + 0x882, (mc.u8(p + 0x882) & ~6) | pick([0, 0, 2]))
    rec.i32(p + 0xbf4, pick([-2, 0, 5]))
    if c and P(0.3):
        # a slow player on 0x1a6 with a holder: the challenge first
        _, them = _sides(rec, p)
        rec.i32(p + 0x64, pick([0xf, 0x10, 0x13]))
        rec.i32(c + 0x64, pick([0, 0xf]))
        rec.i32(p + 0x8f4, 0x1a6)
        rec.i32(p + 0x8fc, now - 3)
        rec.i32(m + 0x423f8, pick(them + [c]))
        rec.i32(m + 0x6d8, 0)


def f_meet9(rec, r, p):
    """0094ed7c..0094f0e3: +0x9b9 1, F+0x3c over a draw of 10: meet him."""
    f_mark(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    c = mc.u32(p + 0xac4)
    rec.i8(p + 0x9b9, 1)
    rec.i32(p + 0xbac, pick([10, 20, 100]))
    rec.i32(p + 0x8f4, pick([0x1a6, 0x1a6, 0x198, 0x1a2, 0x1a0, 0x19a, 0] + LATE6))
    rec.i32(p + 0xaac, pick([0, 0, c]))
    rec.i32(p + 0x64, pick([0x1d, 0x1e, 0x20, 0x40, 0x78]))
    rec.i32(m + 0x6d8, 0)
    if c:
        rec.i32(c + 0x64, pick([0, 0x10]))
        rec.i32(c + 0x54, pick([0, 0x63, 0x64]))
        _man(rec, r, p, c)
        rec.i32(c + 0x54, pick([0, 0x4b, 0x4c, 0x63, 0x64]))


def f_spot(rec, r, p):
    """0094f218..0094f7cc: on 0x1a6 (or his man on the ball) towards
    where the ball is, kept on the pitch."""
    f_mark(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    now = mc.i32(m + 0xb0)
    rec.i32(p + 0x8f4, pick([0x1a6, 0x1a6, 0x1a6, 0]))
    rec.i32(p + 0x8fc, now + pick([-5, -4, -3, 0]))
    rec.i32(p + 0x890, 0)
    rec.i32(p + 0xb4, mc.i32(p + 0xb8) + pick([0x60000, 0x100000, 0x100000]))
    rec.i16(m + 6, pick([0xc8, 0xc9, 0xca, 0xcb, 0xcc, 0xda, 0xdb, 0xdc]))
    if r.random() < 0.7:
        rec.i8(p + 0xaa7, 0)
        rec.i32(p + 0x64, pick([0x20, 0x40]))
        rec.i32(m + 0x6d8, 0)
        rec.i8(p + 0x9b9, pick([0, 2, 3]))
    L, W = mc.i32(p + 0x78), mc.i32(p + 0x7c)
    rec.i32(m + 0x6d0, pick([0, W, r.randint(-200, W + 200)]))
    rec.i32(m + 0x6d4, pick([0, L, r.randint(-200, L + 200)]))
    if r.random() < 0.3:
        rec.i32(m + 0x6d4, mc.i32(p + 0x4c) + pick([0x13, -0x13, 0x14, -0x14, 0x50, -0x50, 0x51, -0x51]))
    c = mc.u32(p + 0xac4)
    if c:
        rec.i8(c + 0x8a1, pick([0, 1]))
        rec.i32(c + 0x988, now + pick([-60, -30, -25, -24, -23, -10, 0]))
        rec.i8(c + 0x9bb, 1)
        rec.i32(c + 0x8b0, pick([0, 5, 10, 20]))
        if r.random() < 0.5:
            # his man on the ball since long enough: 0094f4ca
            rec.i32(p + 0x8f4, pick([0, 0x1a6]))
            rec.i8(c + 0x8a1, 1)
            rec.i32(c + 0xac0, 0)
            rec.i32(c + 0x64, 0)
            rec.i32(c + 0x988, now + pick([-40, -26, -25, -24, -60]))
            rec.i32(c + 0x8b0, pick([0, 0, 5, 6]))
            rec.i32(p + 0xbac, pick([3, 10, 100]))
            rec.i16(m + 6, pick([0xc8, 0xc9, 0xdb]))
            rec.i8(p + 0x9b8, pick([0, 2, 3]))
            rec.i8(p + 0x882, (mc.u8(p + 0x882) & ~6) | pick([0, 2]))
            if r.random() < 0.5:
                _man(rec, r, p, c)
                rec.i8(c + 0x8a1, 0)
        elif r.random() < 0.5:
            # pushed off the pitch from 0xcb: kept on it from 0xdb
            rec.i32(p + 0x8f4, 0x1a6)
            rec.i32(p + 0x8fc, now - 3)
            rec.i16(m + 6, pick([0xca, 0xcb, 0xda, 0xdb, 0xdc]))
            rec.i8(c + 0x8a1, pick([0, 1, 1]))
            rec.i32(c + 0x34, now + pick([1, 2]))
            rec.i32(p + 0xc68, pick([0x400, 0x400, 0]))
            rec.i32(m + 0x6d0, pick([-400, W + 400, mc.i32(m + 0x6d0)]))
            rec.i32(m + 0x6d4, pick([-400, L + 400, mc.i32(m + 0x6d4)]))


def f_far(rec, r, p):
    """0094f7cc..00950100: not on 0x1a6: towards his man by the run
    allowed / draws (0094f7cc, 0094fb0c) or spun (0094fd1d)."""
    f_spot(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    _, them = _sides(rec, p)
    now = mc.i32(m + 0xb0)
    rec.i32(p + 0x8f4, pick([0, 0, 0x198, 0x19a, 0x1a2] + LATE6))
    c = mc.u32(p + 0xac4)
    if c:
        rec.i8(c + 0x8a1, 0)
        if P(0.5):
            _man(rec, r, p, c)
            rec.i8(c + 0x8a1, 0)
        rec.i32(c + 0x34, now + pick([0, 0, 1, 3, 5]))
        rec.i32(c + 0x64, 0)
        rec.i32(c + 0xac0, 0)
        rec.i32(c + 0x4c, mc.i32(p + 0x4c) + pick([r.randint(-100, 100), 0x10, 0x11, 0x1f, 0x20, -0x20]))
    rec.i8(p + 0x9b8, pick([0, 1, 2, 3]))
    rec.i8(p + 0x9b9, pick([0, 1, 2, 3]))
    rec.i32(p + 0xaa8, pick([c, c, 0]))
    rec.i32(p + 0xaac, pick([0, 0, c, pick(them + [0])]))
    rec.i32(p + 0xc68, pick([0, 0x400, 0x400]))
    rec.i32(p + 0x64, pick([0x14, 0x1f, 0x20, 0x3b, 0x3c, 0x40, 0x64, 0xc7, 0xc8, 0xc9]))
    rec.i32(p + 0xbac, pick([-25, 0, 1, 3, 5, 10, 20, 100]))
    rec.i32(p + 0xbf4, pick([-2, 0, 5, 20]))
    rec.i16(m + 6, pick([0xc8, 0xc9, 0xcb, 0xda, 0xdb, 0xdc]))
    W, L = mc.i32(p + 0x7c), mc.i32(p + 0x78)
    rec.i32(m + 0x6d0, mc.i32(p + 0x80) + r.randint(-300, 300))
    rec.i32(m + 0x6d4, pick([r.randint(0, 600), L - r.randint(0, 600), r.randint(0, L)]))
    rec.i8(p + 0x882, (mc.u8(p + 0x882) & ~6) | pick([0, 0, 2]))
    rec.i32(p + 0xba4, pick([-9, 0, 5, 20]))
    if P(0.3):
        # the attacked box with a target
        rec.i32(p + 0x4c, pick([r.randint(0, 200), L - r.randint(0, 200)]))
        rec.i32(p + 0x48, mc.i32(p + 0x80) + r.randint(-150, 150))


def gen_c5(rec, r):
    w = rec.w
    if r.random() < 0.7:
        reseed(rec, r, MATCH_RANDOM)
    else:
        scripted_draws(rec, r, MATCH_RANDOM, k=20, zero=r.choice([0.2, 0.5]))
    p = w.call['ecx'] if r.random() < 0.3 else r.choice(w.players)
    if r.random() < 0.95:
        fuzz_head(rec, r, p)
    r.choice(FOCUS_C5)(rec, r, p)
    return [probe_call(rec, p)]


FOCUS_C5 = [f_hold, f_hold, f_hold, f_hold, f_free, f_meetman, f_meetman, f_sidemeet, f_mark, f_mark, f_meet9, f_meet9, f_spot, f_spot, f_spot,
            f_far, f_far, f_far, f_far]
for _k in range(1, NS, 3):
    GROUPS[f'm4-p3c3-c5-{_k:02d}'] = (root_world(_k), gen_c5, 0.3)


# ---- P3-C7: 00950100 onwards ---------------------------------------------

SET7 = [0x198, 0x1a2, 0x1a6, 0x1a3, 0x19a, 0x1a0, 0x1a1]


def _gate(r, *ks):
    """A version on one of the gates K given: K-1, K or K+1."""
    k = r.choice(ks)
    return k + r.choice([-1, 0, 1])


def f_c7_head(rec, r, p):
    """00950100..00950795: the fast-player check, who he presses, the
    keeper gap, the box checks and the challenge (0091cd80)."""
    f_far(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    mates, them = _sides(rec, p)
    team = mc.u32(p + 0x6c)
    b = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    rec.i16(m + 6, _gate(r, 0xca, 0xcc, 0xd5, 0xd1))
    rec.i32(p + 0x64, pick([0, 0, 0xe, 0xf, 0x10, 0x1e, 0x1f, 0x32, 0x33, 0xc7, 0xc8, 0xc9, 0x100]))
    rec.i8(p + 0x9b8, pick([0, 1, 1, 2, 3, 4]))
    rec.i32(p + 0x8f4, pick(LATE6 + SET7 + [0, 0, 0x4b0, 0x4b1, 0x194, 0x1a6]))
    rec.i32(m + 0x6d8, pick([0, 0xa, 0xb, 0xf, 0x10, 0x13, 0x14, 0x1d, 0x1e, 40]))
    rec.i32(m + 0x6dc, pick([0, 0x12c, 0x12d, 500]))
    if P(0.3):
        rec.i32(p + 0xac4, pick(mates[:3] + [0]))
    if P(0.4):
        rec.i32(p + 0xaac, pick([0, 0, mc.u32(m + 0x42408)] + them[:2] + mates[:1]))
    if P(0.4):
        rec.i32(m + 0x42410, pick([0, p] + mates[:2] + them[:1]))
        rec.i32(m + 0x14c, pick([0, 1]))
    if P(0.3):
        rec.i32(m + 0x42414, pick([0] + mates[:2] + them[:1]))
    if P(0.4):
        q = pick(mates[:2] + them[:2] + [0])
        rec.i32(m + 0x42408, q)
        if q:
            rec.i32(q + 0x8f4, pick([0, 0xcd, 0xcf, 0xce]))
    rec.i8(p + 0xaa7, pick([0, 1, 1]))
    rec.i32(m + 0x42680, 0 if P(0.9) else 1)
    rec.i32(m + 0x5ec0, pick([0, 0, 0, 1]))
    rec.i32(m + 0x423f8, pick([0, 0, 0] + them[:1]))
    k = mc.u32(team + 0x52c)
    if k and P(0.4):
        rec.i32(p + 0x4c, mc.i32(k + 0x4c) + pick([-0xc9, -0xc8, 0xc8, 0xc9, r.randint(-400, 400)]))
        rec.i8(mc.u32(team + 0x444) + 0x890, pick([0, 0, 1]))
    if P(0.4):
        rec.i32(p + 0x8d0, now + pick([-1, 0, 1, 3]))
        rec.i32(b + 4, mc.i32(p + 0x24) + pick([-1, 0, 1]))
        rec.i32(m + 0x1ec, now + pick([-1, 0, 1, 5]))
    if P(0.3):
        rec.i32(b + 0x10, now + pick([0, 8, 9, 10, 0x10, 0x11, 0x12, 30]))
    if P(0.3):
        rec.i16(b + 0x3eec, (mc.u16(p + 0x50) + pick([0x27, 0x28, 0x29, -0x28, 0, 100])) % 360)
    if P(0.3):
        rec.i32(p + 0x84, mc.i32(p + 0x4c) + pick([-1, 1, r.randint(-300, 300)]))
    if P(0.3):
        rec.i8(p + 0x882, (mc.u8(p + 0x882) & ~7) | pick([0, 1, 2, 4, 6]))
    if P(0.3):
        rec.i32(p + 0xb90, pick([-4, -4, 0, 20]))
    if P(0.3):
        rec.i32(p + 0x890, pick([0, 0, 1]))
    if P(0.2):
        # the +0x11c spot in (or out of) the attacked box
        L = mc.i32(p + 0x78)
        own = mc.u32(m + 0x5ebc) == mc.u32(p + 0x6c)
        rec.i32(m + 0x11c, mc.i32(p + 0x80) + r.randint(-100, 100))
        rec.i32(m + 0x120, pick([L - 60, 60, L // 2]) if own else pick([60, L - 60, L // 2]))
        rec.i32(m + 0x6d8, pick([0xf, 0x10, 30]))
    if P(0.25):
        # late, beaten to the ball: the events 0x211d / 0x211e (00950685)
        rec.i32(p + 0x8f4, pick(LATE6[:3]))
        rec.i32(p + 0x64, pick([0x10, 0x11, 0x14, 0x20]))
        rec.i32(p + 0x8d0, now + pick([-1, 0, 0, 1]))
        rec.i32(m + 0x1ec, now + pick([0, 1, 5, 20]))
        q = pick(them[:2] + mates[:1]) if them else 0
        rec.i32(m + 0x42408, q)
        rec.i32(m + 0x6d8, pick([0xf, 0x10, 30]))
        rec.i32(p + 0x48, mc.i32(b + 0x30) + pick([-300, 300, 100, 20]))
        rec.i32(p + 0x4c, mc.i32(b + 0x34) + pick([-300, 300, 100, 20]))
        rec.i32(p + 0xac4, pick([0, 0] + them[:1]))
        rec.i32(m + 0x42680, 0)
        rec.i32(m + 0x42410, 0)
        rec.i32(m + 0x42414, 0)
        rec.i32(m + 0x5ec0, 0)


def f_c7_wing(rec, r, p):
    """00950795..00950cd0: pressing his man, then out to the wing (0x1ad,
    0x1af) by the +0x887 / 0x80 / 0x800 bits and the draws."""
    f_c7_head(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    mates, them = _sides(rec, p)
    if P(0.8):
        c = pick(them[:4]) if them else 0
        rec.i32(p + 0xac4, c)
        rec.i8(p + 0x9b8, pick([2, 3, 4]))
        rec.i32(p + 0x8f4, pick([0, 0, 0x1a6]))
        rec.i32(m + 0x42680, 0)
        rec.i32(p + 0x890, pick([0, 0, 1]))
        rec.i32(p + 0xbf4, pick([-2, 0, 5, 20]))
        rec.i8(p + 0x9bb, 1)
        rec.i32(p + 0x8b0, pick([0, 5, 50]))
        rec.i8(p + 0x882, (mc.u8(p + 0x882) & ~1) | pick([0, 0, 0, 1]))
        a = pick([0, 0, c] + them[:2])
        rec.i32(p + 0xaac, a)
        if a:
            rec.i16(a + 0x808, pick([0, 50, 100, 200]))
            rec.i32(a + 0xa8c, pick([0x1770, 0x1771, 9000, 100]))
            rec.i32(a + 0x48, mc.i32(p + 0x48) + pick([0x96, 0x97, 50, 300]))
            rec.i32(a + 0x4c, mc.i32(p + 0x4c))
        rec.i16(mc.u32(p + 0x6c) + 0x24, pick([50, 100, 150]))
    rec.i16(m + 6, _gate(r, 0xd5, 0xd1, 0xca))
    rec.i8(p + 0xaa7, pick([1, 1, 0]))
    rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~0x8f0) | pick([0, 0x20, 0x40, 0x60, 0x80, 0x800, 0x880, 0x700]))
    rec.i8(p + 0x887, pick([0, 1, 2, 3, 4, 6]))
    rec.i32(p + 0xc6c, pick([0, 8, 0x20, 0x28]))
    rec.i8(p + 0x9ba, pick([0, 1, 1]))
    L = mc.i32(p + 0x78)
    own = mc.u32(m + 0x5ebc) == mc.u32(p + 0x6c)
    line = mc.i32(mc.u32(p + 0x70) + 0x578)
    rec.i32(p + 0x4c, line + pick([-0x79, -0x78, -0x77, 0x77, 0x78, 0x79, r.randint(-300, 300)]))
    rec.i32(m + 0x6d4, line + pick([-0x97, -0x96, -0x95, 0x95, 0x96, 0x97, -400, 400, r.randint(-600, 600)]))
    rec.i32(m + 0x6d0, pick([0x10, 0x78, 0x100, mc.i32(p + 0x7c) - 0x10, r.randint(0, mc.i32(p + 0x7c))]))
    rec.i32(p + 0x48, pick([0x10, 0x60, mc.i32(p + 0x7c) - 0x60, r.randint(0, mc.i32(p + 0x7c))]))
    rec.i32(p + 0xbac, pick([-25, 0, 3, 10]))
    rec.i32(p + 0x348, pick([0, 5, 20, 40]))
    rec.i32(p + 0xb94, pick([-2, 0, 5, 20]))
    rec.i32(p + 0x64, pick([0, 0x14, 0x64, 0xc8, 0xc9]))
    c = mc.u32(p + 0xac4)
    if c:
        rec.i32(c + 0x48, pick([0x30, mc.i32(p + 0x7c) - 0x30, r.randint(0, mc.i32(p + 0x7c))]))
        rec.i32(c + 0x4c, pick([r.randint(0, 300), L - r.randint(0, 300), r.randint(0, L)]))


def f_c7_cell(rec, r, p):
    """00950cd0..00951487: the open-cell flags, his man near the far end,
    the draws towards an open cell (00909a90) and 0x194."""
    f_c7_wing(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    mates, them = _sides(rec, p)
    rec.i16(m + 6, _gate(r, 0xd5, 0xd1, 0xca, 0xd5))
    rec.i8(p + 0x9ba, 0 if P(0.5) else 1)
    L = mc.i32(p + 0x78)
    own = mc.u32(m + 0x5ebc) == mc.u32(p + 0x6c)
    far = lambda d: L - d if own else d
    rec.i32(p + 0x4c, pick([far(299), far(300), far(301), far(0x1c1), far(0x1c2), far(0x1c3), far(100), r.randint(0, L)]))
    if P(0.6):
        c = pick(mates[:3] + them[:2]) if mates else 0
        rec.i32(p + 0xac4, c)
        if c:
            rec.i8(c + 0x9c0, pick([0, 0, 1]))
            rec.i32(c + 0x4c, pick([far(299), far(301), far(50), r.randint(0, L)]))
            rec.i8(c + 0x882, mc.u8(c + 0x882) & ~6 | pick([0, 2]))
    rec.i8(p + 0x882, (mc.u8(p + 0x882) & ~7) | pick([0, 1, 2, 4, 6, 6]))
    rec.i32(p + 0xc6c, pick([0, 8, 0x20, 0x28]))
    rec.i32(p + 0x84, mc.i32(p + 0x4c) + pick([-1, 1, -100, 100]))
    rec.i32(p + 0xbac, pick([-25, 0, 3, 10]))
    rec.i32(p + 0xba0, pick([-5, 0, 5, 20]))
    rec.i32(p + 0xb94, pick([-2, 0, 5, 20]))
    rec.i32(p + 0xbf4, pick([-2, -2, 0, 5]))
    rec.i32(p + 0x9bb, 1)
    rec.i32(p + 0x8b0, pick([0, 20, 50, 100]))
    rec.i32(p + 0x8f4, pick([0x194, 0x194, 0, 0x1a6]))
    rec.i32(p + 0x34, mc.i32(m + 0xb0) + pick([0, 1, 5]))
    rec.i32(p + 0xb90, pick([-4, 0, 20]))
    rec.i32(p + 0xba4, pick([-9, 0, 20]))
    tm = mc.u32(p + 0x6c)
    rec.i8(tm + 0x570, pick([0, 0, 1]))
    rec.i8(mc.u32(tm + 0x444) + 0x890, pick([0, 0, 1]))
    rec.i32(m + 0x423f8, pick([0, them[0] if them else 0]))
    rec.i32(p + 0x64, pick([0, 0x14, 0x64, 0x12c, 0x12d]))


def f_c7_restart(rec, r, p):
    """00951487..00951774: the +0xb8c draw, restarts (+0x5ec0 / 0x5ed0)
    and the marking set; the far-end / attacked-box exits."""
    f_c7_head(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    mates, them = _sides(rec, p)
    now = mc.i32(m + 0xb0)
    rec.i32(p + 0xac4, pick([0, 0, 0] + them[:2] + mates[:1]))
    rec.i32(p + 0xb8c, pick([-1, -1, 0, 5]))
    rec.i32(p + 0xb90, pick([-4, -4, 0, 20]))
    rec.i32(p + 0xba4, pick([-9, -9, 0, 20]))
    rec.i32(p + 0x8f4, pick(SET7 + [0, 0, 0x57b, 0x646, 0x4b6, 0x642, 0x579, 0x57c, 0x644, 0x4b8,
                                     0x70e, 0x6aa, 0x5df, 0x51b, 0x457]))
    s = pick([0, 0] + [mc.u32(p + 0x6c), mc.u32(p + 0x70)])
    rec.i32(m + 0x5ec0, s)
    rec.i32(m + 0x42424, pick([0, 0, 1]))
    rec.i32(m + 0x5ed0, now - pick([0x4f, 0x50, 0x51, 0, 10]))
    rec.i8(p + 0x9ba, pick([0, 1]))
    rec.i8(mc.u32(p + 0x6c) + 0x570, pick([0, 0, 1]))
    q = pick(mates[:2] + them[:2] + [0])
    rec.i32(m + 0x42408, q)
    if q:
        rec.i32(q + 0x8f4, pick([0, 0xcd, 0xcf]))
    a = pick([0, 0] + them[:2] + mates[:1])
    rec.i32(p + 0xaac, a)
    if a:
        rec.i32(a + 0x4c, pick([_y_near(r, mc, a, True), r.randint(0, mc.i32(a + 0x78))]))
        rec.i8(a + 0x882, mc.u8(a + 0x882) & ~6 | pick([0, 2]))
    rec.i32(m + 0x6d4, pick([_y_near(r, mc, p, mc.u32(m + 0x5ebc) != mc.u32(p + 0x6c)), r.randint(0, mc.i32(p + 0x78))]))
    rec.i32(m + 0x6d0, mc.i32(p + 0x80) + r.randint(-200, 200))
    c = pick(mates[:2] + [0])
    rec.i32(m + 0x42410, c)
    if c:
        rec.i8(c + 0x882, mc.u8(c + 0x882) | pick([0, 1]))


def f_c7_man(rec, r, p):
    """00951774..00951ed5: his man an opponent: the marking checks on
    +0x9b8 / +0x9b9 / +0xac0 / +0x9c0 / +0x9c1, the keeper pair and the
    wing posts."""
    f_c7_restart(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    mates, them = _sides(rec, p)
    now = mc.i32(m + 0xb0)
    if not them:
        return
    c = pick(them[:5])
    opp = mc.u32(p + 0x70)
    if P(0.2) and mc.u32(opp + 0x530):
        c = mc.u32(opp + 0x530)
    rec.i32(p + 0xac4, c)
    rec.i32(m + 0x5ec0, 0)
    rec.i32(p + 0xb8c, pick([-1, 5]))
    rec.i16(m + 6, _gate(r, 0xc9, 0xd2, 0xd9, 0xdb, 0xdc))
    rec.i8(p + 0x9b8, pick([0, 1, 2, 3, 4]))
    rec.i8(p + 0x9b9, pick([0, 1, 1, 2, 3]))
    rec.i8(p + 0x9ba, pick([0, 1, 1]))
    rec.i32(p + 0x64, pick([0, 0x32, 0x3b, 0x3c, 0x3d, 0x63, 0x64, 0x65, 0x77, 0x78, 0x79, 0x95, 0x96, 0xb4, 0xb5, 0xc8, 0xf9, 0xfa]))
    rec.i32(c + 0xac0, pick([0, 0, 1, 2, 3]))
    rec.i8(c + 0x9c0, pick([0, 0, 1]))
    rec.i8(c + 0x9c1, pick([0, 0, 1]))
    rec.i8(c + 0x8a2, pick([0, 1]))
    e = pick(them[:3] + mates[:2] + [0, p])
    rec.i32(c + 0xab0, e)
    if e:
        rec.i32(e + 0x64, mc.i32(p + 0x64) + pick([-1, 0, 1]))
    rec.i32(mc.u32(p + 0x6c) + 0x56c, pick([0, 0, 1, 2]))
    a = pick([c, c, 0] + them[:2])
    rec.i32(p + 0xaac, a)
    rec.i32(p + 0xaa8, pick([a, c, 0]))
    rec.i32(c + 0x48, mc.i32(p + 0x48) + pick([-0x65, -0x64, 0x64, 0x65, 0x4b, 0x4c, 0x96, -0x97, 0xc8, -0xc7, r.randint(-300, 300)]))
    rec.i32(c + 0x4c, mc.i32(p + 0x4c) + pick([r.randint(-200, 200), 0x3c, 0x3d, -0x3c]))
    rec.i32(p + 0x8fc, now + pick([-0x11, -0x10, -0xf, 0]))
    rec.i32(p + 0x34, now + pick([0, 1]))
    rec.i8(p + 0x906, pick([mc.u8(c + 0x830), 9]))
    rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~0x886) | pick([0, 0x80, 0x800, 2, 4]))
    rec.i8(p + 0x883, pick([0, 2, 4, 8, 0xc]))
    rec.i16(p + 0x888, pick([0, 0x80, 0x100, 0x200, 0x400, 0x800]))
    rec.i32(p + 0x890, pick([0, 0, 1]))
    rec.i32(p + 0x8b4, pick([c, c, 0, p]))
    rec.i8(p + 0x9bb, pick([1, 1, 0]))
    rec.i8(c + 0x9bb, pick([1, 0]))
    rec.i32(c + 0x8b4, pick([p, 0] + mates[:2]))
    rec.i32(c + 0x8b0, pick([0, 10, 0x14, 0x15, 0x32, 0x33, 60]))
    rec.i32(c + 0x8b8, pick([0, 1]))
    if P(0.4):
        rec.i32(c + 0x3c, _y_near(r, mc, c, True))
    k = mc.u32(mc.u32(p + 0x6c) + 0x52c)
    if k and P(0.4):
        rec.i32(c + 0x4c, mc.i32(k + 0x4c) + pick([-0x64, -0x63, 0x63, 0x64]))
    rec.i32(p + 0x24, 0)
    rec.i32(p + 0xba4, pick([-9, -9, 0, 20]))
    rec.i32(p + 0xb90, pick([-4, 0, 20]))


def f_c7_d9(rec, r, p):
    """00951928: from 0xd9, F+0x2c, another man pressed, an action of the
    set, over 0x3c, +0x9b9 over 1, his man near his goal and pressed."""
    f_c7_man(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    mates, them = _sides(rec, p)
    c = mc.u32(p + 0xac4)
    if not c or len(them) < 2:
        return
    rec.i16(m + 6, pick([0xd8, 0xd9, 0xda]))
    rec.i32(p + 0xb90, 20)
    rec.i32(p + 0xaac, pick([q for q in them if q != c][:3]))
    rec.i32(p + 0x8f4, 0x1a6)
    rec.i32(p + 0x64, pick([0x3d, 0x50, 0x80, 0xc0]))
    rec.i8(p + 0x9b9, pick([2, 3]))
    rec.i8(p + 0x9b8, pick([0, 1]))
    rec.i32(c + 0xac0, 0)
    rec.i8(p + 0xaa7, 0)
    L = mc.i32(p + 0x78)
    own = mc.u32(m + 0x5ebc) == mc.u32(p + 0x6c)
    rec.i32(m + 0x6d4, L // 2)
    # toGoal(c, false): from the goal at y = +0x78 when his +0x5b is set, else 0
    Lc = mc.i32(c + 0x78)
    d = pick([60, 100, 150, 0xb3, 0xb4, 0xb5])
    rec.i32(c + 0x4c, Lc - d if mc.u8(c + 0x5b) else d)
    rec.i32(c + 0x48, mc.i32(c + 0x80))
    rec.i8(c + 0x9bb, 1)
    rec.i32(c + 0x8b0, pick([0x13, 0x14, 0x15, 60]))


def f_c7_posts(rec, r, p):
    """0095208d..00952398: +0x9b9 1, his man wide (beside a post) in mid
    pitch, the 0xd2 gate, +0xac0 against 1 / 2 / 3, the wing bits."""
    f_c7_man(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    mates, them = _sides(rec, p)
    c = mc.u32(p + 0xac4)
    if not c:
        return
    rec.i16(m + 6, pick([0xd1, 0xd2, 0xd3]))
    rec.i32(p + 0xb90, 20)
    rec.i32(p + 0x8f4, 0)
    rec.i32(m + 0x5ec0, 0)
    rec.i8(p + 0xaa7, 0)
    rec.i8(p + 0x9b9, 1)
    rec.i8(p + 0x9b8, 4)
    rec.i8(p + 0x9bb, 0)
    rec.i32(p + 0x64, pick([0x3c, 0x50, 0x80]))
    rec.i32(mc.u32(p + 0x6c) + 0x56c, 0)
    rec.i32(c + 0xac0, pick([0, 0, 1, 2, 3]))
    rec.i8(c + 0x9bb, 0)
    rec.i32(p + 0xaac, pick([0, 0, c] + [q for q in them if q != c][:2]))
    L = mc.i32(p + 0x78)
    rec.i32(m + 0x6d4, L // 2)
    rec.i32(c + 0x4c, L // 2 + r.randint(-100, 100))
    rec.i32(c + 0x3c, L // 2)
    rec.i32(p + 0x48, mc.i32(p + 0x80) + r.randint(-40, 40))
    rec.i32(c + 0x48, mc.i32(c + 0x80) + pick([-1, 1]) * pick([0x100, 0x180, 0x200]))
    rec.i8(p + 0x883, pick([0, 2, 4, 8, 0xc]))
    rec.i8(p + 0x889, pick([0, 2, 4, 8, 0xc]))
    rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~0x186) | pick([0, 0x80, 0x100, 0x180]))
    rec.i16(p + 0x888, pick([0, 0x80, 0x100]))
    rec.i32(p + 0x890, pick([0, 0, 1]))


def gen_c7(rec, r):
    w = rec.w
    if r.random() < 0.7:
        reseed(rec, r, MATCH_RANDOM)
    else:
        scripted_draws(rec, r, MATCH_RANDOM, k=20, zero=r.choice([0.2, 0.5]))
    p = w.call['ecx'] if r.random() < 0.3 else r.choice(w.players)
    if r.random() < 0.95:
        fuzz_head(rec, r, p)
    r.choice(FOCUS_C7)(rec, r, p)
    return [probe_call(rec, p)]


FOCUS_C7 = [f_c7_head, f_c7_head, f_c7_wing, f_c7_wing, f_c7_cell, f_c7_cell, f_c7_restart, f_c7_man, f_c7_man, f_c7_man,
            f_c7_d9, f_c7_posts, f_c7_posts]
for _k in range(2, NS, 3):
    # with the event-table stand-in of groups_p2l4 (00950685 raises events)
    GROUPS[f'm4-p3c3-c7-{_k:02d}'] = (root_world(_k, events=True), gen_c7, 0.3)



# ---- P3-C8: 00952524 onwards ---------------------------------------------

def f_c8_gap(rec, r, p):
    """00951774: the man (an opponent) outside his end box by MATCH+0x6d0,
    team +0x56c, +0x9b8 over 1, no +0x9c1, +0x9b9 to 1, F+0x24, his +0xac0
    and +0xab0, our speed not above his +0xab0's: the 0xdb gate and the
    0x64 bound, each on K-1 / K / K+1."""
    f_c7_man(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    mates, them = _sides(rec, p)
    c = mc.u32(p + 0xac4)
    if not c or mc.u32(c + 0x6c) == mc.u32(p + 0x6c):
        return
    rec.i16(m + 6, pick([0xda, 0xdb, 0xdc]))
    rec.i32(m + 0x6d0, pick([0x10, mc.i32(c + 0x7c) - 0x10]))
    rec.i32(mc.u32(p + 0x6c) + 0x56c, pick([1, 1, 2]))
    rec.i8(p + 0x9b8, pick([2, 3, 4]))
    rec.i8(c + 0x9c1, 0)
    rec.i8(p + 0x9b9, pick([0, 1]))
    rec.i32(p + 0xba4, 20)
    rec.i32(p + 0x8f4, pick([0, 0, 0, 0x1a6]))
    rec.i32(c + 0xac0, pick([1, 1, 2, 3]))
    e = pick([q for q in them + mates if q not in (p, c)] or [c])
    rec.i32(c + 0xab0, e)
    sp = pick([0x63, 0x64, 0x64, 0x65, 0x65, 0x66])
    rec.i32(p + 0x64, sp)
    rec.i32(e + 0x64, sp + pick([0, 0, 1, 20, -1]))
    rec.i8(p + 0x9ba, pick([0, 1, 1]))




def _press_ready(rec, r, p, c):
    """00951774..00951a25 straight through to 00952524: he presses his
    man c (+0xaac = +0xac4), +0x9b8 / +0x9b9 to 1, c without +0xac0."""
    mc, m = rec.mc, rec.w.match
    rec.i32(p + 0xac4, c)
    rec.i32(p + 0xaac, c)
    rec.i32(m + 0x5ec0, 0)
    rec.i8(p + 0x9b8, r.choice([0, 1]))
    rec.i8(p + 0x9b9, r.choice([0, 1]))
    rec.i32(c + 0xac0, 0)


def f_c8_press(rec, r, p):
    """00952524..00953121: pressing his man: the target x tiers, the
    0x12c reach, the turned man, the share (toGoal 0x78, pace +0x348, the
    0xdb gate, the spot, the corner) and the arrival against his +0x34."""
    f_c7_man(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    mates, them = _sides(rec, p)
    c = mc.u32(p + 0xac4)
    if not c or mc.u32(c + 0x6c) == mc.u32(p + 0x6c):
        if not them:
            return
        c = pick(them[:5])
    _press_ready(rec, r, p, c)
    now = mc.i32(m + 0xb0)
    Lc = mc.i32(c + 0x78)
    # the man from his end (008c54c0): the 0x3c..0x12c tiers, near the far end or not
    endc = Lc if mc.u8(c + 0x5b) else 0
    d = pick([0x3c, 0x3d, 0x78, 0x79, 0xb4, 0xb5, 0xf0, 0xf1, 0x12c, 0x12d, 0x1c1, 0x1c2, 0x1c3, r.randint(0, Lc)])
    rec.i32(c + 0x4c, endc - d if endc else d)
    rec.i32(c + 0x48, pick([mc.i32(c + 0x80) + r.randint(-60, 60), r.randint(0, mc.i32(c + 0x7c))]))
    rec.i32(m + 0x6d0, pick([mc.i32(p + 0x80) + r.randint(-300, 300), r.randint(0, mc.i32(p + 0x7c))]))
    rec.i32(m + 0x6d4, pick([r.randint(0, mc.i32(p + 0x78)), _y_near(r, mc, p, P(0.5))]))
    rec.i32(p + 0xba4, pick([-9, 20, 20, 20]))
    rec.i32(p + 0xb90, pick([-4, -4, 20]))
    rec.i32(p + 0xb8c, pick([-1, -1, 5]))
    rec.i8(p + 0x9ba, pick([0, 1, 1]))
    rec.i32(c + 0xc4c, pick([0, 5, 20]))
    rec.i32(c + 0xc50, pick([0, 5, 20]))
    rec.i32(c + 0xc54, pick([0, 0x13, 0x14, 0x15, 40]))
    rec.i16(c + 0x50, r.randint(0, 359))
    rec.i32(c + 0x34, now + pick([0, 1, 2, 3, 5, 8, 9, 20, 40]))
    rec.i32(m + 0x1ec, now + pick([-1, 2, 9, 20]))
    rec.i16(m + 6, _gate(r, 0xdb, 0xd9, 0xd2))
    rec.i32(p + 0x348, pick([0, 5, 10, 20]))
    # (+0x30000000: four times the gap wraps, the only way the share reaches 0x64)
    rec.i32(c + 0x348, mc.i32(p + 0x348) + pick([-1, 0, 1, 4, 5, 6, 30, 0x30000000]))
    rec.i32(p + 0x64, pick([0, 0x3b, 0x3c, 0x3d, 0x50, 0x64, 0x96, 0xc8]))
    rec.i32(c + 0x64, pick([0, 0x3c, 0x64, 0x96]))
    rec.i32(p + 0x54, pick([0, 9, 10, 0x50, 0x64]))
    rec.i32(c + 0x54, pick([0, 9, 10, 0x50, 0x64]))
    rec.i32(p + 0xc68, mc.u32(p + 0xc68) & ~0x20000 | pick([0, 0, 0x20000]))
    rec.i32(p + 0xaa8, pick([0, 0, c]))
    rec.i8(p + 0x8a0, pick([0xff, 0xff, mc.u8(c + 0x830), (mc.u8(c + 0x830) + 1) & 0x7f]))
    rec.i8(p + 0x9bb, 0)
    rec.i32(m + 0x42680, 0)
    # where he is: near our end, in or out of the attacked box, by the man
    Lp = mc.i32(p + 0x78)
    own = 0 if mc.u8(p + 0x5b) else Lp
    k = r.random()
    if k < 0.3:
        rec.i32(p + 0x4c, abs(own - pick([60, 120, 299, 300, 301, r.randint(0, 500)])))
        rec.i32(p + 0x48, mc.i32(p + 0x80) + r.randint(-200, 200))
    elif k < 0.6:
        rec.i32(p + 0x4c, mc.i32(c + 0x4c) + pick([-0x33, -0x32, -0x31, 0x31, 0x32, 0x33, r.randint(-300, 300)]))
        rec.i32(p + 0x48, mc.i32(c + 0x48) + r.randint(-150, 150))
    else:
        rec.i32(p + 0x4c, r.randint(0, Lp))
        rec.i32(p + 0x48, r.randint(0, mc.i32(p + 0x7c)))



def f_c8_wrap(rec, r, p):
    """00952ae0 / 00952b65: four times the pace gap wrapping past 2^31,
    the one way the share reaches 0x64 (0x1a2 against 0x198 at 009530fe)."""
    f_c8_press(rec, r, p)
    mc, m = rec.mc, rec.w.match
    c = mc.u32(p + 0xac4)
    if not c:
        return
    rec.i8(p + 0x9ba, 0)
    rec.i32(p + 0xba4, 20)
    rec.i16(m + 6, r.choice([0xd2, 0xd9, 0xda]))
    rec.i32(p + 0x348, 0)
    rec.i32(c + 0x348, 0x40000000 - r.randint(0, 8))   # 4 * -gap wraps to 4 * (0..8)
    rec.i32(c + 0x34, mc.i32(m + 0xb0) + r.choice([0, 1, 2]))
    rec.i32(p + 0x64, r.choice([0x3d, 0x41, 0x46, 0x50]))


def f_c8_claim(rec, r, p):
    """00953121..0095399d: the claimer MATCH+0x42408 (his man not him):
    who presses whom, the far corner, near the far end, the 100 / 200
    reach; then pressing him (00953340 / 0095337b, F+0x24, 0x19a)."""
    f_c7_restart(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    mates, them = _sides(rec, p)
    if not them:
        return
    now = mc.i32(m + 0xb0)
    # to 00953121: his man a mate (or none)
    rec.i32(p + 0xac4, pick(mates[:3] + [0]) if mates else 0)
    q = pick(them[:5] + mates[:1])
    rec.i32(m + 0x42408, q)
    rec.i8(q + 0x9bb, pick([0, 1, 1]))
    rec.i32(q + 0x8b4, pick([p, p, 0] + mates[:1]))
    rec.i32(q + 0x8b0, pick([0, 0x13, 0x14, 0x15]))
    rec.i32(q + 0xac0, pick([0, 0, 1]))
    rec.i8(q + 0x9c0, pick([0, 1]))
    rec.i32(p + 0xaac, pick([q, q, 0] + them[:1]))
    rec.i32(p + 0xba4, pick([-9, 20, 20]))
    rec.i32(p + 0xb90, pick([-4, 20]))
    rec.i32(p + 0xb8c, pick([-1, 5]))
    rec.i32(p + 0xb9c, pick([-1, -1, 5]))
    rec.i32(p + 0x8f4, pick(SET7 + [0, 0, 0x19a, 0x19a, 0x1a0, 0x1c4, 0x19e, 0x19f, 0x190, 0x191]))
    rec.i8(p + 0x906, pick([mc.u8(q + 0x830), 9]))
    rec.i8(p + 0x9b9, pick([0, 1, 2]))
    rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~0x706) | pick([0, 0, 1, 2, 4, 0x102, 0x204, 0x406]))
    rec.i8(p + 0x9ba, pick([0, 1]))
    rec.i8(mc.u32(p + 0x70) + 0x570, pick([0, 1]))
    rec.i32(p + 0x900, pick([0, 4, 0x10]))
    rec.i32(m + 0x42410, pick([0, p, p]))
    rec.i8(m + 0x144, pick([0, 0, 1]))
    rec.i32(m + 0x118, pick([0, 0x75]))
    rec.i32(p + 0xc68, mc.u32(p + 0xc68) & ~0x20000 | pick([0, 0, 0x20000]))
    rec.i32(p + 0xaa8, pick([0, q]))
    rec.i8(p + 0x8a0, pick([0xff, 0xff, mc.u8(q + 0x830), (mc.u8(q + 0x830) + 1) & 0x7f]))
    rec.i32(p + 0x348, pick([0, 5, 10]))
    rec.i32(q + 0x348, mc.i32(p + 0x348) + pick([-1, 0, 1, 5]))
    b = mc.u32(m + 0x68)
    rec.i32(b + 4, now + pick([0, 5, 10]))
    rec.i32(q + 0x24, mc.i32(b + 4) + pick([-1, 0, 1, 5]))
    rec.i32(m + 0x1ec, now + pick([-1, 7, 8, 9, 20]))
    rec.i32(m + 0x42680, 0)
    Lq = mc.i32(q + 0x78)
    endq = Lq if mc.u8(q + 0x5b) else 0
    d = pick([0x3c, 0x3d, 0x78, 0x79, 0xb4, 0xb5, 0xf0, 0xf1, 0x12c, 0x12d, 299, 300, 301, 0x1c1, 0x1c2, r.randint(0, Lq)])
    rec.i32(q + 0x4c, endq - d if endq else d)
    rec.i32(q + 0x48, pick([mc.i32(q + 0x80) + r.randint(-80, 80), r.randint(0, mc.i32(q + 0x7c))]))
    rec.i32(p + 0x84, mc.i32(q + 0x4c) + pick([-1, 1, -100, 100]))
    k = r.random()
    if k < 0.5:
        a = r.uniform(0, 6.283)
        dd = pick([0x63, 0x64, 0x65, 0x95, 0x96, 0xc7, 0xc8, 0xc9, r.randint(0, 400)])
        import math
        rec.i32(p + 0x48, mc.i32(q + 0x48) + int(dd * math.cos(a)))
        rec.i32(p + 0x4c, mc.i32(q + 0x4c) + int(dd * math.sin(a)))
    else:
        rec.i32(p + 0x4c, r.randint(0, mc.i32(p + 0x78)))
        rec.i32(p + 0x48, r.randint(0, mc.i32(p + 0x7c)))
    if P(0.3):
        # exactly 0x63..0x65 / 0xc7..0xc9 from him, at the feet (008c63b0 with 1)
        h = mc.u16(p + 0x50)
        h = h - 0x10000 if h & 0x8000 else h
        o = (0xdbf120 + h * 0x3c) & 0xffffffff
        fx, fy = mc.i32(o), mc.i32(o + 4)
        dd = pick([0x63, 0x64, 0x65, 0xc7, 0xc8, 0xc9])
        rec.i32(p + 0x48, mc.i32(q + 0x48) - fx - dd)
        rec.i32(p + 0x4c, mc.i32(q + 0x4c) - fy)
    if P(0.3):
        rec.i32(b + 0x34, pick([0xb3, 0xb4, 0xb5, 0xe6, 0xe7, mc.i32(p + 0x78) - 0xb4, mc.i32(p + 0x78) - 0xe6, mc.i32(p + 0x78) - 0xe7]))



def f_c8_mine(rec, r, p):
    """0095399d..009540db: no claimer (to 0095399d), +0x882 bit 1, the man
    he presses (+0xaac) his man or not (slot +0x8a0), the 0xd2 gate with
    the closing distance, where the man is when the ball comes down, the
    0x199 order, the share (0xb4, crossing point) and the 0xc8 / 0x3c /
    0x78 bounds on y."""
    f_c8_claim(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    mates, them = _sides(rec, p)
    if not them:
        return
    now = mc.i32(m + 0xb0)
    rec.i32(m + 0x42408, pick([0, 0, 0, mc.u32(p + 0xac4)]))
    rec.i16(p + 0x882, mc.u16(p + 0x882) & ~1 | (1 if P(0.1) else 0))
    a = pick(them[:5])
    rec.i32(p + 0xaac, a if P(0.95) else 0)
    rec.i8(p + 0x8a0, pick([mc.u8(a + 0x830), mc.u8(a + 0x830), mc.u8(a + 0x830), 0xff]))
    if P(0.6):
        rec.i32(p + 0xac4, pick(them[:5] + them[:5] + mates[:2]))
    rec.i16(m + 6, _gate(r, 0xd2, 0xd2, 0xc9))
    rec.i8(p + 0xaa7, pick([0, 1, 1]))
    rec.i32(a + 0x64, pick([0, 0x14, 0x64, 0x258, 0x259, 0x257, 0x200, r.randint(0, 0x258)]))
    rec.i32(p + 0xb9c, pick([-1, -1, 0, 5]))
    rec.i32(p + 0x8f4, pick(SET7 + [0, 0x199, 0x199, 0x199, 0x1a6]))
    rec.i8(p + 0x906, pick([mc.u8(a + 0x830), mc.u8(a + 0x830), 9]))
    rec.i32(p + 0xba4, pick([-9, 20, 20]))
    rec.i32(p + 0xb90, pick([-4, 20]))
    rec.i32(a + 0x34, now + pick([0, 1, 3, 8, 20]))
    b = mc.u32(m + 0x68)
    rec.i32(b + 0x10, now + pick([0, 2, 5, 10, 30]))
    rec.i8(a + 0x5b, mc.u8(p + 0x5b) ^ pick([0, 1]))
    La = mc.i32(a + 0x78)
    rec.i32(a + 0x4c, pick([r.randint(0, La), _y_near(r, mc, a, True), _y_near(r, mc, a, False),
                            mc.i32(p + 0x4c) + r.randint(-150, 150)]))
    rec.i32(a + 0x48, mc.i32(p + 0x48) + pick([r.randint(-300, 300), r.randint(-60, 60)]))
    rec.i32(m + 0x6d4, pick([0xb3, 0xb4, 0xb5, mc.i32(p + 0x78) - 0xb4, mc.i32(p + 0x78) - 0xb5, r.randint(0, mc.i32(p + 0x78))]))
    rec.i32(m + 0x6d0, pick([mc.i32(p + 0x80) - 1, mc.i32(p + 0x80), mc.i32(p + 0x80) + 1, r.randint(0, mc.i32(p + 0x7c))]))
    rec.i32(p + 0x348, pick([0, 5, 10]))
    rec.i32(a + 0x348, mc.i32(p + 0x348) + pick([-1, 0, 1, 5]))
    rec.i8(mc.u32(p + 0x70) + 0x570, pick([0, 1]))
    rec.i32(p + 0xc78, mc.u32(p + 0xc78) ^ pick([0, 0x10000]))
    rec.i8(a + 0x8a2, pick([0, 0, 1]))
    rec.i32(b + 0x3f20, mc.i32(b + 8) + pick([-1, 0, 1]))
    rec.i32(b + 0x34, mc.i32(m + 0x6d4) + pick([-10, 0, 10, r.randint(-300, 300)]))
    rec.i32(m + 0x42680, 0)
    if P(0.5):
        # the man near the far end, we behind / ahead of him, the spot either side
        Lp = mc.i32(p + 0x78)
        rec.i32(a + 0x4c, _y_near(r, mc, a, bool(mc.u8(a + 0x5b))))
        rec.i32(p + 0x4c, mc.i32(a + 0x4c) + pick([-200, -60, -1, 1, 60, 200]))
        rec.i32(m + 0x6d4, mc.i32(p + 0x4c) + pick([-100, -1, 0, 1, 100]))
        if P(0.5):
            rec.i32(m + 0x6d4, pick([0xb3, 0xb4, 0xb5, Lp - 0xb3, Lp - 0xb4, Lp - 0xb5]))
    if P(0.25):
        # the man 0x63..0x65 from the end 008c54c0 names (00953dd7)
        La = mc.i32(a + 0x78)
        k = pick([0x63, 0x64, 0x65])
        rec.i32(a + 0x4c, La - k if mc.u8(a + 0x5b) else k)
        rec.i32(a + 0x48, mc.i32(a + 0x80) + pick([-0x150, 0x150, -400, 400]))
    if P(0.4):
        # the spot and the ball near an end: the 0xc8 bounds with the 0x3c / 0x78 gap
        Lp = mc.i32(p + 0x78)
        e = pick([0, Lp])
        for o in (m + 0x6d4, b + 0x34):
            rec.i32(o, abs(e - r.randint(0x40, 0x150)))
        rec.i32(p + 0x4c, abs(e - r.randint(0, 0x200)))
        rec.i32(a + 0x8a2, 0)



def f_c8_other(rec, r, p):
    """00954118..00954408: the man he presses not his man (slot +0x8a0
    unset): order 0x194, the F+0x11 draws (pressure 0 / 0x1e / 0x14 / 10),
    F+0x12 (0x64 from our line), F+0x13, our line +0x578 bounds (0x3c)
    and the 0x60-flag exit."""
    f_c8_mine(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    a = mc.u32(p + 0xaac)
    if not a:
        return
    rec.i8(p + 0x8a0, 0xff if P(0.8) else (mc.u8(a + 0x830) + 1) & 0x7f)
    rec.i32(p + 0xc68, mc.u32(p + 0xc68) & ~0x20000 | pick([0, 0x20000]))
    rec.i32(p + 0xaa8, pick([0, 0, a]))
    rec.i32(a + 0x8f4, pick([0, 0, 0x194, 0x1a6]))
    rec.i32(p + 0xbcc, pick([0, 10, 100]))
    rec.i32(p + 0xbac, pick([-25, -21, 0, 10]))
    rec.i8(a + 0x9bb, 1)
    rec.i32(a + 0x8b0, pick([0, 0, 9, 0xa, 0x13, 0x14, 0x1d, 0x1e, 0x40]))
    rec.i8(mc.u32(a + 0x6c) + 0x570, pick([0, 1]))
    rec.i32(a + 0xac0, pick([0, 0, 1]))
    rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~0x707) | pick([0, 2, 4, 0x102, 0x206]))
    tm = mc.u32(p + 0x6c)
    line = mc.i32(tm + 0x578)
    rec.i32(a + 0x4c, line + pick([-0x65, -0x64, -0x63, 0x63, 0x64, 0x65, -200, 200, r.randint(-500, 500)]))
    rec.i32(p + 0x4c, line + pick([-0x3d, -0x3c, -0x3b, 0x3b, 0x3c, 0x3d, r.randint(-300, 300)]))
    c = mc.u32(p + 0xac4)
    if c and c != a:
        rec.i8(c + 0x9c1, pick([0, 0, 1]))
        rec.i32(c + 0x4c, line + pick([-0x3d, -0x3c, -0x3b, 0x3b, 0x3c, 0x3d, r.randint(-300, 300)]))
    rec.i32(p + 0xc78, mc.u32(p + 0xc78) & ~0x10000 | pick([0, 0, 0x10000]))
    rec.i8(p + 0x9ba, pick([0, 1, 1]))
    rec.i8(a + 0x8a2, pick([0, 0, 1]))
    sgn = -1 if mc.u8(p + 0x5b) else 1
    if P(0.3):
        # past his +0x84, mid pitch, pressed 9..0xb (009541f6)
        rec.i8(mc.u32(a + 0x6c) + 0x570, 0)
        rec.i32(a + 0x4c, mc.i32(a + 0x78) // 2)
        rec.i32(a + 0x84, mc.i32(a + 0x4c) + pick([-1, 1]))
        rec.i32(a + 0x8b0, pick([9, 0xa, 0xb]))
        rec.i32(p + 0xb90, 20)
        rec.i32(p + 0xba4, 20)
    elif P(0.4) and c and c != a:
        # past our line, behind it exactly 0x3c..0x3e, his man 0x3d beyond (00954315 / 00954323)
        rec.i32(a + 0x4c, line + sgn * 100)
        rec.i8(p + 0x9ba, 1)
        rec.i32(p + 0xba4, 20)
        rec.i32(p + 0xb90, 20)
        rec.i32(p + 0xc78, mc.u32(p + 0xc78) & ~0x10000)
        rec.i32(p + 0x4c, line + sgn * pick([0x3b, 0x3c, 0x3d]))
        rec.i32(c + 0x4c, line - sgn * pick([0x3b, 0x3c, 0x3d, 0x50]))


def gen_c8(rec, r):
    w = rec.w
    if r.random() < 0.7:
        reseed(rec, r, MATCH_RANDOM)
    else:
        scripted_draws(rec, r, MATCH_RANDOM, k=20, zero=r.choice([0.2, 0.5]))
    p = w.call['ecx'] if r.random() < 0.3 else r.choice(w.players)
    if r.random() < 0.95:
        fuzz_head(rec, r, p)
    r.choice(FOCUS_C8)(rec, r, p)
    return [probe_call(rec, p)]


FOCUS_C8 = [f_c8_gap, f_c8_other, f_c8_other, f_c8_other, f_c8_other, f_c8_wrap, f_c8_wrap, f_c8_wrap, f_c8_mine, f_c8_mine, f_c8_mine, f_c8_mine, f_c8_mine, f_c8_mine, f_c8_press, f_c8_press, f_c8_press, f_c8_claim, f_c8_claim, f_c8_claim]
for _k in range(0, NS, 3):
    GROUPS[f'm4-p3c3-c8-{_k:02d}'] = (root_world(_k, events=True), gen_c8, 0.3)



# ---- P3-C9: 00954408 to 009573fd (the rest of the man he presses) ------

def _c9_ends(rec, r, p, a):
    """The spot, the ball and the clamp inputs: near either end, the ball's
    0x3f20 flag either way, the 0xd5 / 0xd1 / 0xdb / 0xd9 gates."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    b = mc.u32(m + 0x68)
    L = mc.i32(p + 0x78)
    e = pick([0, L])
    for o in (m + 0x6d4, b + 0x34):
        rec.i32(o, pick([abs(e - r.randint(0x40, 0x150)), abs(e - pick([0xb3, 0xb4, 0xb5, 0xc7, 0xc8, 0xc9])), r.randint(0, L)]))
    rec.i32(b + 0x3f20, mc.i32(b + 8) + pick([-1, 0, 1]))
    rec.i16(m + 6, _gate(r, 0xd5, 0xd5, 0xd1, 0xdb, 0xd9))
    rec.i32(p + 0xc78, mc.u32(p + 0xc78) & ~0x10000 | pick([0, 0x10000]))
    if a:
        rec.i8(a + 0x8a2, pick([0, 0, 0, 1]))
    rec.i32(m + 0x6d0, pick([mc.i32(p + 0x80) + r.randint(-0x150, 0x150), r.randint(0, mc.i32(p + 0x7c))]))


def _c9_man(rec, r, p, a):
    """The checks on the man a he presses (00954408..0095491e and their
    twins at 0095620b..009566d1): the half way x against the spot (0x12c),
    the pressure pairs, +0x9b8, the other side's +0x530, +0x56c, the
    restart orders, within 0xb4, our line +-10, 0x192, his +0x3c / +0x58,
    +0x38 against +0x48 (0x78), toGoal over 0xfa."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    mates, them = _sides(rec, p)
    now = mc.i32(m + 0xb0)
    X = pick([mc.i32(p + 0x48) + 2 * r.randint(-30, 30), mc.i32(a + 0x48) & ~1])
    rec.i32(m + 0x6d0, X - pick([-1, 1]) * pick([0x12a, 0x12c, 0x12e, 0x80, 0x200]))
    rec.i32(a + 0x48, X)
    rec.i32(a + 0x38, pick([X, X, X + pick([-0x78, -0x7a, 0x78, 0x7a, 0x100])]))
    rec.i32(a + 0x3c, pick([mc.i32(a + 0x4c), _y_near(r, mc, a, bool(mc.u8(a + 0x5b)))]))
    rec.i16(a + 0x58, r.randint(0, 359))
    rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~7) | pick([0, 2, 4, 6, 6, 1]))
    rec.i32(p + 0xb90, pick([-4, 20, 20]))
    rec.i32(p + 0xba4, pick([-9, 20, 20]))
    rec.i8(a + 0x9bb, 1)
    q = pick(them[:3] + mates[:2] + [p])
    rec.i32(a + 0x8b4, pick([p, q, q]))
    rec.i8(q + 0x9bb, 1)
    rec.i32(q + 0x8b4, pick([a, a, p]))
    rec.i32(a + 0x8b0, pick([0x13, 0x14, 0x15, 0, 40]))
    rec.i8(a + 0x9b8, pick([0, 1, 2, 3]))
    if P(0.4):
        rec.i32(q + 0x48, mc.i32(a + 0x48) + pick([0x13, 0x14, 0x15, 0x30]))
        rec.i32(q + 0x4c, mc.i32(a + 0x4c))
    opp = mc.u32(p + 0x70)
    if P(0.3):
        rec.i32(opp + 0x530, a)
        rec.i32(a + 0x84, mc.i32(a + 0x4c) + pick([-1, 1]))
    rec.i32(mc.u32(p + 0x6c) + 0x56c, pick([4, 5, 6, 0]))
    rec.i32(p + 0x8f4, pick([0, 0, 0x192, 0x192, 0x199, 0x1a6, 0x194, 0x70e, 0x457]))
    rec.i8(p + 0x906, pick([mc.u8(a + 0x830), 9]))
    rec.i32(m + 0x5ec0, pick([0, 0, 0, mc.u32(p + 0x6c)]))
    rec.i8(opp + 0x570, pick([0, 1]))
    rec.i8(mc.u32(p + 0x6c) + 0x570, pick([0, 0, 1]))
    if P(0.4):
        rec.i32(a + 0x4c, mc.i32(p + 0x4c) + pick([-0xb5, -0xb4, 0xb4, 0xb5, r.randint(-0xb4, 0xb4)]))
        rec.i32(a + 0x48, mc.i32(p + 0x48) + r.randint(-60, 60))
    if P(0.3):
        line = mc.i32(mc.u32(p + 0x6c) + 0x578)
        rec.i32(a + 0x4c, line + pick([-0xb, -0xa, -9, 9, 0xa, 0xb]))
    rec.i32(a + 0x34, now + pick([0, 1, 3, 8]))
    rec.i32(p + 0x348, pick([0, 5, 10]))
    rec.i32(a + 0x348, mc.i32(p + 0x348) + pick([-1, 0, 1, 5]))
    if P(0.25):
        # a restart order pending (00954593..009545f6)
        rec.i32(m + 0x5ec0, mc.u32(p + 0x6c))
        rec.i32(m + 0x42424, 0)
        rec.i32(m + 0x5ed0, now - 0x60)
        rec.i8(p + 0x9ba, 0)
        rec.i32(p + 0x8f4, pick([0x70e, 0x6aa, 0x5df, 0x51b, 0x457]))


def f_c9_reach(rec, r, p):
    """00954408..00955208 (his man not the man pressed)."""
    f_c8_other(rec, r, p)
    mc = rec.mc
    a = mc.u32(p + 0xaac)
    if not a or mc.u32(a + 0x6c) == mc.u32(p + 0x6c):
        return
    if r.random() < 0.5:
        _c9_ends(rec, r, p, a)
    _c9_man(rec, r, p, a)


def f_c9_clamp(rec, r, p):
    """00954af5..00955208: the share and the y bounds (clampD5), the 0xdb
    half way."""
    f_c8_other(rec, r, p)
    mc = rec.mc
    pick = r.choice
    a = mc.u32(p + 0xaac)
    if not a or mc.u32(a + 0x6c) == mc.u32(p + 0x6c):
        return
    _c9_man(rec, r, p, a)
    rec.i16(p + 0x882, mc.u16(p + 0x882) & ~6 | pick([0, 0, 6]))
    rec.i32(a + 0x4c, _y_near(r, mc, a, bool(mc.u8(a + 0x5b))))
    rec.i32(p + 0x8f4, pick([0, 0x199, 0x1a6]))
    rec.i32(p + 0xc68, mc.u32(p + 0xc68) & ~0x20000 | pick([0, 0x20000]))
    rec.i32(p + 0xaa8, pick([0, a]))
    rec.i8(p + 0xaa7, pick([0, 1]))
    _c9_ends(rec, r, p, a)


def _c9_pace(rec, r, p):
    """The pace / +0x8d8 / drift inputs of 009552ff..009557ea (and twins)."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    team = mc.u32(p + 0x6c)
    k = mc.u32(team + 0x52c)
    if k and r.random() < 0.5:
        rec.i32(k + 0x4c, mc.i32(p + 0x4c) + pick([-0x33, -0x32, -0x31, 0x31, 0x32, 0x33, 0]))
    if r.random() < 0.2 and k:
        rec.i32(team + 0x52c, p)
    rec.i32(p + 0x84, mc.i32(p + 0x4c) + pick([-1, 1, -0x1e, 0x1e, -200, 200, r.randint(-500, 500)]))
    rec.i8(p + 0x9b9, pick([0, 2, 3, 4]))
    rec.i8(p + 0x9b8, pick([1, 2, 3]))
    rec.i8(p + 0x9ba, pick([0, 1]))
    rec.i8(p + 0xb28, pick([0, 1, 1]))
    rec.i32(p + 0xb94, pick([-2, 0, 5, 20]))
    rec.i8(p + 0xaa7, pick([0, 0, 1]))
    rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~7) | pick([0, 1, 2, 4, 6]))
    rec.i8(team + 0x570, pick([0, 0, 1]))
    rec.i16(m + 6, _gate(r, 0xd1, 0xd1, 0xd5))
    rec.i32(p + 0xc6c, mc.u32(p + 0xc6c) ^ pick([0, 0x40000, 0x400000, 0x2000000]))
    if r.random() < 0.5:
        rec.i32(m + 0x6d4, _y_near(r, mc, p, mc.u32(m + 0x5ebc) != team))
        rec.i32(p + 0x4c, mc.i32(m + 0x6d4) + pick([-0xc9, -0xc8, 0xc8, 0xc9, r.randint(-400, 400)]))


def _c9_keeper(rec, r, p):
    """Our keeper (MATCH+0x423e8 by side, F+0x6c) out of his box, the ball
    (no holder: its path entry now) in our box, the spot near our end."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    team = mc.u32(p + 0x6c)
    side = mc.u8(p + 0x74)
    side = side - 256 if side & 0x80 else side
    slot = m + 0x423e8 + 4 * side
    if r.random() < 0.05:
        rec.i32(slot, 0)
    k = mc.u32(slot)
    L = mc.i32(p + 0x78)
    own = mc.u32(m + 0x5ebc) == team     # (our end at y = 0 then: 008f6e00)
    near = (lambda d: d) if own else (lambda d: L - d)
    if k:
        rec.i32(k + 0x4c, near(pick([0x30, 0x50, 0x100, 0x150, 0x200, 0x300])))
        rec.i32(k + 0x48, mc.i32(k + 0x80) + pick([r.randint(-200, 200), -0x200, 0x200, -0x150, 0x150]))
    b = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    rec.i32(m + 0x423f8, 0)
    rec.i32(b + 4, now)
    rec.i32(b + 8, now + pick([0, 5]))
    rec.i32(b + 0x3f20, mc.i32(b + 8) + pick([-1, 0, 1]))
    rec.i32(b + 0x58, mc.i32(b + 0x28) + r.randint(-0xe0, 0xe0))
    rec.i32(b + 0x5c, pick([near(r.randint(0, 0xc0)), near(r.randint(0, 0xc0)), L - near(r.randint(0, 0xc0))]))
    rec.i32(m + 0x6d4, near(pick([0x50, 0x100, 0x1c1, 0x1c2, 0x1c3])))
    rec.i32(p + 0x4c, near(pick([0x60, 0xc8, 0x12c, 0x190, 0x200, 0x300])))
    rec.i32(p + 0x48, mc.i32(p + 0x80) + r.randint(-200, 200))
    rec.i8(p + 0xaa7, 0)


def f_c9_none(rec, r, p):
    """00955208: no man to press: our keeper (F+0x6c) out with the ball in
    our box (0x1ab), the pace and +0x8d8 choices, the drift off our line."""
    f_c7_restart(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    rec.i32(p + 0xb90, -4)
    rec.i32(p + 0xb8c, -1)
    rec.i32(p + 0x8f4, pick([0, 0x192, 0x1ab, 0x1a6]))
    rec.i32(m + 0x5ec0, 0)
    if r.random() < 0.6:
        _c9_pace(rec, r, p)
    if r.random() < 0.6:
        _c9_keeper(rec, r, p)
    if r.random() < 0.5:
        mates, them = _sides(rec, p)
        c = pick(them[:4] + [0]) if them else 0
        rec.i32(p + 0xac4, c)
        if c:
            Lc = mc.i32(c + 0x78)
            d = pick([0x60, 0x95, 0x96, 0x97, 0x100, 0x200])
            rec.i32(c + 0x4c, Lc - d if mc.u8(c + 0x5b) else d)
            rec.i32(c + 0x48, mc.i32(c + 0x80))


def f_c9_rest(rec, r, p):
    """00955943 (no man of his, a restart order or none) to 009559dc and
    the twin of 009539ad at 00955a0e; 00956d5d with 0x1ab."""
    f_c7_restart(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    mates, them = _sides(rec, p)
    now = mc.i32(m + 0xb0)
    rec.i32(p + 0xac4, 0)
    rec.i32(p + 0xb8c, -1)
    rec.i32(m + 0x42408, 0)
    rec.i32(p + 0x8f4, pick([0x4b6, 0x642, 0x579, 0x57c, 0x644, 0x4b8, 0, 0, 0x199, 0x1ab, 0x192]))
    rec.i32(m + 0x5ec0, pick([0, 0, 0, mc.u32(p + 0x6c)]))
    rec.i32(m + 0x42424, pick([0, 0, 1]))
    rec.i32(m + 0x5ed0, now - pick([0x4f, 0x50, 0x51, 0]))
    rec.i8(mc.u32(p + 0x6c) + 0x570, pick([0, 0, 1]))
    rec.i8(p + 0x9ba, pick([0, 0, 1]))
    rec.i8(p + 0xaa7, pick([0, 0, 0, 1]))
    rec.i32(p + 0xb90, pick([-4, 20, 20, 20]))
    rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~7) | pick([0, 0, 2, 4, 6, 1]))
    rec.i32(p + 0xb9c, pick([-1, -1, 5]))
    if not them:
        return
    a = pick(them[:5])
    rec.i32(p + 0xaac, a if P(0.9) else 0)
    rec.i8(p + 0x8a0, pick([mc.u8(a + 0x830), mc.u8(a + 0x830), 0xff]))
    rec.i32(p + 0xc68, mc.u32(p + 0xc68) & ~0x20000 | pick([0, 0, 0x20000]))
    rec.i32(p + 0xaa8, pick([0, a]))
    rec.i8(p + 0x906, pick([mc.u8(a + 0x830), 9]))
    rec.i32(a + 0x4c, pick([_y_near(r, mc, a, True), _y_near(r, mc, a, False), mc.i32(p + 0x4c) + r.randint(-150, 150)]))
    rec.i32(a + 0x48, mc.i32(p + 0x48) + r.randint(-300, 300))
    rec.i32(a + 0x34, now + pick([0, 1, 3, 8]))
    rec.i32(p + 0x348, pick([0, 5, 10]))
    rec.i32(a + 0x348, mc.i32(p + 0x348) + pick([-1, 0, 1, 5]))
    rec.i32(p + 0xba4, pick([-9, 20, 20]))
    rec.i8(a + 0x8a2, pick([0, 0, 1]))
    if P(0.5):
        _c9_ends(rec, r, p, a)
    if P(0.4):
        # the man near his far end, we either side of him (the y bounds of 00955b04)
        rec.i32(a + 0x4c, _y_near(r, mc, a, bool(mc.u8(a + 0x5b))))
        rec.i32(p + 0x4c, mc.i32(a + 0x4c) + pick([-200, -60, -1, 1, 60, 200]))
        rec.i32(m + 0x6d4, pick([0xb3, 0xb4, 0xb5, mc.i32(p + 0x78) - 0xb4, mc.i32(p + 0x78) - 0xb5, mc.i32(p + 0x4c) + pick([-1, 1])]))
        rec.i32(p + 0xb9c, pick([-1, 5]))
    if P(0.4):
        _c9_pace(rec, r, p)
    if P(0.3):
        rec.i32(p + 0x8f4, 0x1ab)
        rec.i32(p + 0xb90, -4)
        _c9_keeper(rec, r, p)


def f_c9_his(rec, r, p):
    """0095611f..00956d5d: the man pressed not his man (from 009559dc):
    the twins of 00954118 / 00954408.. and the share 0x62 / the +-0x3c
    draw / clampD5 at 009566d1."""
    f_c9_rest(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    a = mc.u32(p + 0xaac)
    if not a:
        return
    rec.i8(p + 0xaa7, 0)
    rec.i32(p + 0xb90, pick([20, 20, -4]))
    rec.i16(p + 0x882, mc.u16(p + 0x882) & ~1)
    rec.i8(p + 0x8a0, 0xff)
    rec.i32(p + 0xc68, mc.u32(p + 0xc68) & ~0x20000)
    rec.i32(a + 0xac0, pick([0, 0, 1]))
    rec.i32(p + 0xaa8, pick([0, a, a]))
    if r.random() < 0.6:
        _c9_ends(rec, r, p, a)
    _c9_man(rec, r, p, a)
    rec.i32(p + 0x8f4, pick([0, 0x199, 0x199, 0x192, 0x1a6]))
    rec.i32(m + 0x5ec0, pick([0, 0, mc.u32(p + 0x6c)]))


def _c9_pass(rec, r, p, a):
    """Make the drop checks (reachOut, stayOn, spotOn, offsideOut, 0x192,
    turnedOut) likely to let him through: no line flag bits, the other
    side's +0x570, the man near his far end, +0x38 at his x."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    rec.i16(p + 0x882, mc.u16(p + 0x882) & ~7)
    rec.i8(mc.u32(p + 0x70) + 0x570, pick([1, 1, 0]))
    rec.i32(a + 0x4c, _y_near(r, mc, a, bool(mc.u8(a + 0x5b))))
    rec.i32(a + 0x48, mc.i32(p + 0x48) + r.randint(-0x60, 0x60))
    rec.i32(a + 0x38, mc.i32(a + 0x48) + pick([0, 0, 0x78, 0x79]))
    rec.i32(a + 0x3c, mc.i32(a + 0x4c))
    rec.i32(m + 0x6d4, pick([mc.i32(p + 0x78) // 2, mc.i32(a + 0x4c) + r.randint(-200, 200)]))
    rec.i8(a + 0x8a2, 0)
    rec.i32(p + 0x8f4, pick([0, 0x199, 0x199, 0x1a6]))
    rec.i32(p + 0xba4, pick([-9, 20, 20]))
    rec.i32(m + 0x5ec0, 0)


def f_c9_keep2(rec, r, p):
    """00956d5d on 0x1ab (no F+0x2c / F+0x40): our keeper out (keeperGo)."""
    f_c9_rest(rec, r, p)
    mc, m = rec.mc, rec.w.match
    rec.i32(m + 0x5ec0, 0)
    rec.i32(p + 0x8f4, 0x1ab)
    rec.i32(p + 0xb90, -4)
    rec.i8(p + 0xaa7, 0)
    _c9_keeper(rec, r, p)


def f_c9_orders(rec, r, p):
    """A restart order pending (0x50 ticks on) through 009559dc to the
    twins of 00954593 (0x70e / 0x6aa / 0x5df / 0x51b / 0x457)."""
    f_c9_his(rec, r, p)
    mc, m = rec.mc, rec.w.match
    now = mc.i32(m + 0xb0)
    rec.i32(m + 0x5ec0, mc.u32(p + 0x6c))
    rec.i32(m + 0x42424, 0)
    rec.i32(m + 0x5ed0, now - 0x60)
    rec.i32(p + 0x8f4, r.choice([0x70e, 0x6aa, 0x5df, 0x51b, 0x457]))
    a = mc.u32(p + 0xaac)
    if a and r.random() < 0.6:
        _c9_pass(rec, r, p, a)
        rec.i32(p + 0x8f4, r.choice([0x70e, 0x6aa, 0x5df, 0x51b, 0x457]))
        rec.i32(m + 0x5ec0, mc.u32(p + 0x6c))
        rec.i8(mc.u32(p + 0x70) + 0x570, 0)
        rec.i32(a + 0x4c, mc.i32(a + 0x78) // 2)


def f_c9_his2(rec, r, p):
    """00956d5d's twin path through to 009566d1..00956cb8 (clampD5)."""
    f_c9_his(rec, r, p)
    a = rec.mc.u32(p + 0xaac)
    if not a:
        return
    _c9_pass(rec, r, p, a)
    if r.random() < 0.7:
        _c9_ends(rec, r, p, a)
        rec.i8(a + 0x8a2, 0)


def f_c9_clamp2(rec, r, p):
    """00954af5..00955208 with the drop checks passed."""
    f_c9_clamp(rec, r, p)
    a = rec.mc.u32(p + 0xaac)
    if not a or rec.mc.u32(a + 0x6c) == rec.mc.u32(p + 0x6c):
        return
    _c9_pass(rec, r, p, a)
    if r.random() < 0.7:
        _c9_ends(rec, r, p, a)
        rec.i8(a + 0x8a2, 0)


def gen_c9(rec, r):
    w = rec.w
    if r.random() < 0.7:
        reseed(rec, r, MATCH_RANDOM)
    else:
        scripted_draws(rec, r, MATCH_RANDOM, k=20, zero=r.choice([0.2, 0.5]))
    p = w.call['ecx'] if r.random() < 0.3 else r.choice(w.players)
    if r.random() < 0.95:
        fuzz_head(rec, r, p)
    r.choice(FOCUS_C9)(rec, r, p)
    if r.random() < 0.3:     # the 00954e6f (0xdb) and 0095607d (0xd9) gates
        m = w.match
        rec.i16(m + 6, _gate(r, 0xdb, 0xd9))
        rec.i8(rec.mc.u32(p + 0x70) + 0x570, r.choice([0, 1, 1]))
    return [probe_call(rec, p)]


FOCUS_C9 = [f_c9_reach, f_c9_reach, f_c9_reach, f_c9_clamp, f_c9_clamp, f_c9_none, f_c9_none,
            f_c9_rest, f_c9_rest, f_c9_rest, f_c9_his, f_c9_his, f_c9_his, f_c9_his,
            f_c9_his2, f_c9_his2, f_c9_his2, f_c9_clamp2, f_c9_clamp2, f_c9_clamp2,
            f_c9_keep2, f_c9_keep2, f_c9_orders, f_c9_orders]
for _k in range(1, NS, 3):
    GROUPS[f'm4-p3c3-c9-{_k:02d}'] = (root_world(_k, events=True), gen_c9, 0.6)


def gen_whole(rec, r):
    """The traced call as it was, the whole function (no probe): the check
    of all labels together on the real samples."""
    return [(ROOT410, rec.w.call['ecx'], [])]


def gen_whole_fuzz(rec, r):
    """A gen_c9 case as a whole call (no probe)."""
    case = gen_c9(rec, r)
    return [(ROOT410, case[0][1], [])]


for _k in range(NS):
    GROUPS[f'm4-p3c3-whole-{_k:02d}'] = (root_world(_k, events=True), gen_whole, 0.0001)
for _k in range(0, NS, 6):
    GROUPS[f'm4-p3c3-wfuzz-{_k:02d}'] = (root_world(_k, events=True), gen_whole_fuzz, 0.15)


def cover(n, lo, hi, only=''):
    """Branch directions of 0094a690 between lo and hi over the root groups,
    and where the cases stopped (0: returned)."""
    import random
    from unicorn import UC_HOOK_CODE
    from oracle_lib import Recorder, TargetMachine
    jumps = {a: v for a, v in L.branches(ROOT415, ROOT_SIZE).items() if lo <= a < hi}
    seen = set()
    stops = collections.Counter()
    front = frontier()
    for group in [g for g in GROUPS if not g.startswith('m4-p3c3-real-') and g.startswith(only)]:
        world_cls, gen, weight = GROUPS[group]
        mc = TargetMachine()
        r = random.Random(f'1:{group}')
        w = world_cls(mc, r)
        rec = Recorder(w, RETURNS)
        state = {'prev': None, 'stop': 0, 'seen': set()}

        def hook(uc, addr, size, _):
            pr = state['prev']
            if pr in jumps:
                state['seen'].add((pr, addr))
            if addr in front and not state['stop']:
                state['stop'] = addr
            state['prev'] = addr
        mc.uc.hook_add(UC_HOOK_CODE, hook, begin=ROOT415, end=ROOT415 + ROOT_SIZE)
        # as gen_fixtures.py: n cases that ran (n = 0: the group's fixture
        # size); a faulting case counts for nothing
        target, ok = n or max(1, int(2000 * weight)), 0
        faults = 0
        while ok < target and faults <= 10 * target:     # gen_fixtures gives up there too
            calls = gen(rec, r)             # (a generator may trial-run the case first)
            state['stop'] = 0
            state['seen'] = set()
            case, err = rec.run(calls)
            if case is None:
                faults += 1
            else:
                ok += 1
                seen.update(state['seen'])
                stops[state['stop']] += 1
    total = 2 * len(jumps)
    hit = sum(1 for a, (t, ft) in jumps.items() for d in (t, ft) if (a, d) in seen)
    missing = [f'{a:08x}{"T" if d == t else "F"}' for a, (t, ft) in sorted(jumps.items())
               for d in (t, ft) if (a, d) not in seen]
    print(f'{ROOT415:08x} [{lo:x},{hi:x}): branch directions {hit}/{total}')
    print('  stops:', ' '.join(f'{a:x}:{c}' for a, c in sorted(stops.items())))
    if missing:
        print('  not taken:', ' '.join(missing))


# ---- P3-C10: every version on every gate, and the directions left ----------

ALL_FOCUS = FOCUS + FOCUS_C5 + FOCUS_C7 + FOCUS_C8 + FOCUS_C9
# the earlier scenarios that reach the rarer gates, then the C10 ones (below);
# drawn four times as often as ALL_FOCUS
C10_FOCUS = [f_pick, f_far, f_far, f_far, f_spot, f_spot, f_spot, f_spot, f_c8_press, f_race, f_race, f_go, f_go,
             f_turn, f_turn, f_meet9, f_restart, f_restart, f_c7_wing, f_c7_wing, f_c8_gap, f_c7_man, f_c7_man,
             f_c8_other, f_c8_mine, f_c8_mine, f_c9_his2, f_late, f_meetman, f_c7_head, f_c7_head, f_low, f_mark]


def gen_c10(rec, r):
    """A case of any earlier focus (or a C10 one) with the match version
    anywhere in 0xc8..0xe1, so each MATCH+6 gate of the root sees K-1, K and
    K + 1 on the paths those cases take."""
    w = rec.w
    if r.random() < 0.7:
        reseed(rec, r, MATCH_RANDOM)
    else:
        scripted_draws(rec, r, MATCH_RANDOM, k=20, zero=r.choice([0.2, 0.5]))
    p = w.call['ecx'] if r.random() < 0.3 else r.choice(w.players)
    if r.random() < 0.95:
        fuzz_head(rec, r, p)
    f = r.choice(C10_FOCUS) if r.random() < 0.8 else r.choice(ALL_FOCUS)
    w.focus = f.__name__
    keep = f(rec, r, p)
    if keep != 'version' and r.random() < 0.85:
        ks = C10_GATES.get(f.__name__)
        rec.i16(w.match + 6, _gate(r, *ks) if ks and r.random() < 0.7 else r.randint(0xc8, 0xe1))
    return [probe_call(rec, p)]


def _side_keeper(rec, p):
    mc, m = rec.mc, rec.w.match
    return mc.u32(m + 0x423e8 + 4 * mc.i8(p + 0x74))


def f_c10_run(rec, r, p):
    """0094b04e..0094b24b: the ball not in flight, no cross, not past the
    line with the +0xc78 bit: the ball-side run (+0xaa7) to the target point
    of a watched mate on a set piece (+0x9c0), kept short of the other
    side's line; it ends in the run 0x1a9 and the version 0xd1 check."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    mates, them = _sides(rec, p)
    b = mc.u32(m + 0x68)
    rec.i32(b + 8, mc.i32(b + 0x3f20) - pick([0, 1]))
    rec.i32(_side_keeper(rec, p) + 0x8f4, 0)
    rec.i32(m + 0x423f8, pick(them[:2] + mates[:1]))
    rec.i8(mc.u32(m + 0x423f8) + 0x8ad, 0)
    rec.i32(p + 0x8f4, pick([0, 0, 0x1a9]))
    if r.random() < 0.8:
        rec.i32(p + 0xc78, mc.u32(p + 0xc78) & ~0x10000)
    rec.i8(p + 0xaa7, 1)
    rec.i8(p + 0x882, mc.u8(p + 0x882) & ~2)
    rec.i32(p + 0xba4, pick([20, 40, 90]))
    rec.i8(p + 0x9ba, 1)
    rec.i8(p + 0xaa0, 1)
    rec.i8(p + 0xa95, 0)
    q = pick(mates) if mates else 0
    rec.i32(p + 0xac4, q)
    if q:
        rec.i8(q + 0x9c0, 1)
        rec.i8(q + 0x9c1, 0)
    L = mc.i32(p + 0x78)
    f = mc.u8(p + 0x5b) != 0
    y = r.randint(L // 4, 3 * L // 4)
    rec.i32(p + 0x4c, y)
    short_of_84(rec, r, p, True)
    y = mc.i32(p + 0x4c)
    d = pick([0x3c, 0x3d, 0xa0, 0xb4, 0xb5, 0xa1 + 0x64, 300, 500])
    rec.i32(m + 0x6d4, y + d if f else y - d)
    opp = mc.u32(p + 0x70)
    e = pick([0x3c + 0x64, 0x3d + 0x64, 0xb4 + 0x64, 0xb5 + 0x64, 400, 700])
    rec.i32(opp + 0x578, y + e if f else y - e)



def f_c10_back(rec, r, p):
    """0094a8f2..0094acdc: a ball in flight heading away from the box he
    attacks, not in the last 30: a defender near his own end (0x1c2) runs
    back to the target point when the ball is far from the line (0094ab81);
    or with the +0xc78 bit, short of +0x84, the F+0x40 draw and a watched
    opponent on +0x8a1 (0094ace5). Both end in the run 0x1a9."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    mates, them = _sides(rec, p)
    b = mc.u32(m + 0x68)
    rec.i8(b + 0x3f06, pick([0, 0, 1]))
    rec.i32(b + 8, mc.i32(b + 0x3f20) + pick([1, 5, 40]))
    rec.i32(_side_keeper(rec, p) + 0x8f4, 0)
    rec.i32(m + 0x423f8, pick(them[:2] + mates[:1]))
    rec.i8(mc.u32(m + 0x423f8) + 0x8ad, 0)
    rec.i32(p + 0x8f4, 0)
    rec.i32(p + 0xba4, pick([20, 90]))
    rec.i32(p + 0xb90, pick([20, 90]))
    rec.i32(p + 0xb8c, pick([20, 90]))
    f = mc.u8(p + 0x5b) != 0
    L = mc.i32(p + 0x78)
    rec.i16(b + 0x3eec, pick([0, 10, 350]) if f else pick([0xb4, 0xaa, 0xbe]))
    rec.i32(b + 0x34, r.randint(L // 3, 2 * L // 3))
    rec.i32(p + 0x4c, pick([r.randint(0x40, 0x1c0), L - r.randint(0x40, 0x1c0)]))
    if r.random() < 0.5:
        rec.i8(p + 0x882, mc.u8(p + 0x882) | pick([2, 4]))
    else:
        rec.i8(p + 0x882, mc.u8(p + 0x882) & ~6)
        rec.i32(mc.u32(p + 0x6c) + 0x578, mc.i32(p + 0x4c) + r.randint(-0xd0, 0xd0))
    rec.i32(p + 0xc78, mc.u32(p + 0xc78) | 0x10000 if r.random() < 0.5 else mc.u32(p + 0xc78) & ~0x10000)
    if r.random() < 0.5:
        # 0094ace5: short of +0x84 and an opponent to watch on +0x8a1
        short_of_84(rec, r, p, True)
        q = pick(them) if them else 0
        rec.i8(p + 0xaa0, 1)
        rec.i32(p + 0xac4, q)
        if q:
            rec.i8(q + 0x8a1, 1)
        rec.i8(p + 0x9ba, 1)
        rec.i32(m + 0x423f8, 0 if r.random() < 0.3 else mc.u32(m + 0x423f8))
        rec.i32(b + 8, mc.i32(b + 0x3f20) - pick([0, 1, 1]))
        rec.i32(p + 0xc78, mc.u32(p + 0xc78) | 0x10000)
        c = mc.i32(mc.u32(p + 0x6c) + 0x578)
        rec.i32(b + 0x34, pick([c - 0x12d, c + 0x12d, c - 0x12c, c + 0x12c, c - 500, c + 500]))



def f_c10_cross(rec, r, p):
    """0094a8f2..0094ab3c: a cross in flight, coming down in the box he
    attacks (in the last 30, he in the box): the run 0x1a9 to the target
    point, x a third of the way to the goal centre."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    mates, them = _sides(rec, p)
    b = mc.u32(m + 0x68)
    rec.i8(b + 0x3f06, pick([0, 0, 1]))
    rec.i32(b + 8, mc.i32(b + 0x3f20) + pick([1, 5, 40]))
    rec.i32(_side_keeper(rec, p) + 0x8f4, 0)
    rec.i32(m + 0x423f8, pick(them[:2] + mates[:1]))
    rec.i32(p + 0x8f4, 0)
    rec.i32(p + 0xba4, pick([20, 90]))
    rec.i32(p + 0xb90, pick([20, 90]))
    L, W = mc.i32(p + 0x78), mc.i32(p + 0x7c)
    end = pick([0, L])
    sg = 1 if end == 0 else -1
    rec.i32(p + 0x4c, end + sg * r.randint(0x10, 0xc0))
    rec.i32(p + 0x80, W // 2 + r.randint(-0x60, 0x60))
    rec.i32(p + 0x48, mc.i32(p + 0x80) + r.randint(-0x40, 0x40))
    rec.i32(b + 0x34, end + sg * r.randint(0x60, 0x200))
    rec.i32(b + 0x30, W // 2 + r.randint(-0x100, 0x100))
    f = mc.u8(p + 0x5b) != 0
    rec.i16(b + 0x3eec, (r.randint(-0x4f, 0x4f) + (0 if f else 0xb4)) % 360)



def f_c10_spun(rec, r, p):
    """0094f7cc..0094fb0c..0094fd1d..0094ffd7 (after f_far): no run
    allowed, a small F+0x3c (+0xbac) so the draw of 0xc8 beats it, +0x9b9
    1, slow, no line flag, the man not due now, no +0xaac: towards where
    the man is, spun 0x32 (the 0xc9 man-late gate at 0094fe0c, the
    0xcb / 0xdb pitch checks at 0094ffad / 0094ffcd)."""
    f_far(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    now = mc.i32(m + 0xb0)
    rec.i32(p + 0x8f4, pick([0, 0x1a3]))
    rec.i8(p + 0xaa7, 0)
    rec.i32(m + 0x6d8, pick([0, 5, 0xe]))
    c = mc.u32(p + 0xac4)
    if c:
        rec.i8(c + 0x8a1, 0)
        rec.i32(c + 0x64, 0)
        rec.i32(c + 0x34, now + pick([1, 2, 5]))
        rec.i32(c + 0x8f4, pick(LATE6) if r.random() < 0.25 else pick([0, 0x1a6, 0xcd]))
        rec.i8(c + 0x8a2, pick([0, 1]))
    rec.i8(p + 0x9b8, 1)
    rec.i8(p + 0x9b9, 1)
    rec.i32(p + 0xc68, 0)
    # a small F+0x3c loses to the draw of 0xc8 (0094fd1d); a big one wins it
    # (0094fb4d, the 0xc9 man-late gate at 0094fb50)
    rec.i32(p + 0xbac, pick([1, 2, 3, 5, 5, 150, 250]))
    rec.i32(p + 0x64, pick([0xf, 0x14, 0x20, 0x3b]))
    rec.i8(p + 0x882, mc.u8(p + 0x882) & ~6)
    rec.i32(p + 0xaac, 0)
    if r.random() < 0.5:
        # the spot off the pitch, so 0094ff27 checks the version
        W, L = mc.i32(p + 0x7c), mc.i32(p + 0x78)
        rec.i32(m + 0x6d0, pick([-50, W + 50, r.randint(0, W)]))
        rec.i32(m + 0x6d4, pick([-50, L + 50, r.randint(0, L)]))



def f_c10_wing(rec, r, p):
    """00950795..00950ad1 (after f_c7_wing): unpaired, pressed, no +0x882
    bit 1, near the other side's line (under 0x78), the ball spot 0x96
    short of it and +0x348 over the draw: out to the wing by the +0x887
    bits (the 0xd5 checks at 0095094f / 00950a4a)."""
    f_c7_wing(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    mates, them = _sides(rec, p)
    rec.i32(p + 0x890, 0)
    if them and not mc.u32(p + 0x8b0):
        rec.i32(p + 0x8b0, pick(them))
    rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~0x701) | 0x40 | pick([2, 4, 6, 0]) | pick([0x100, 0x200, 0x400]))
    rec.i8(p + 0xaa7, 1)
    line = mc.i32(mc.u32(p + 0x70) + 0x578)
    rec.i32(p + 0x4c, line + r.randint(-0x77, 0x77))
    f = mc.u8(p + 0x5b) != 0
    rec.i32(m + 0x6d4, line - 0x97 - r.randint(0, 200) if f else line + 0x97 + r.randint(0, 200))
    rec.i32(p + 0x348, pick([30, 60, 100]))
    rec.i32(p + 0xb94, pick([5, 20, 40]))
    rec.i32(p + 0xbf4, pick([5, 20, 40]))
    rec.i8(p + 0x887, pick([1, 2, 3, 4, 6, 7]))


# the gates each scenario's path meets (its version K-1 / K / K+1 drawn more often)
C10_GATES = {
    'f_c10_run': (0xd1, 0xd5, 0xdc), 'f_c10_back': (0xd1, 0xd5), 'f_c10_cross': (0xd1,),
    'f_c10_spun': (0xc9, 0xcb, 0xcc, 0xdb), 'f_spot': (0xc9, 0xcb, 0xcc, 0xdb), 'f_far': (0xc9, 0xcb, 0xcc, 0xdb),
    'f_restart': (0xca, 0xcc), 'f_c7_man': (0xc9, 0xd5), 'f_c7_posts': (0xc9,), 'f_c7_wing': (0xc9, 0xd1, 0xd5),
    'f_c9_his2': (0xd5,), 'f_c10_wing': (0xd5,), 'f_go': (0xe0,), 'f_c7_head': (0xca, 0xcc), 'f_late': (0xca,), 'f_c8_mine': (0xd9, 0xd2), 'f_c8_other': (0xdb, 0xd5),
}
C10_FOCUS += [f_c10_run] * 4 + [f_c10_back] * 4 + [f_c10_cross] * 4 + [f_c10_spun] * 6 + [f_c10_wing] * 4


for _k in range(0, NS, 3):
    GROUPS[f'm4-p3c3-c10-{_k:02d}'] = (root_world(_k, events=True), gen_c10, 0.6)


# ---- P3-C10: the version gates ---------------------------------------------

def _c10_knobs(rec, r, p):
    """P3-C10: the fields behind the directions still not taken, each now
    and then on or round its bound (after any scenario)."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    mates, them = _sides(rec, p)
    b = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    side = mc.i8(p + 0x74)
    c = mc.u32(p + 0xac4)
    if P(0.2):          # 008f8f30: the ball (+0x40) past his line +0x84
        rec.i32(b + 0x40, mc.i32(p + 0x84) + pick([-50, -5, -1, 0, 1, 5, 50]))
        rec.i32(b + 0x3ef4, pick([0, 0, 2, 5]))
        if P(0.5):
            rec.i32(m + 0x5ebc, pick([mc.u32(m + 0x88), mc.u32(m + 0x8c)]))
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | (0x20000 if P(0.5) else 0))
        rec.i8(m + 0x4268c, pick([0, 0, 1]))
    if P(0.15):         # 008f7250: the cached man nearest the ball
        rec.i32(m + 0x423f0 + 4 * side, pick([p, p, 0] + mates[:1]))
    if P(0.15):
        rec.i32(p + 0x8f4, pick([0x384, 0x385, 0x386, 0x387, 0x1f4, 0x257, 0x258, 0x1a7, 0x1a8, 0x1a6,
                                 0x4b0, 0x57d, 0x57e, 0x25a, 0x25c] + LATE6))
    if P(0.15):
        rec.i32(m + 0x42414, pick([p, 0] + mates[:1]))
    if P(0.15):
        rec.i32(m + 0x42410, pick([p, 0] + mates[:1] + them[:1]))
    if P(0.15):         # the claimer +0x423dc and his tick +0x423e0
        rec.i32(m + 0x423dc, pick([p, c, 0] + mates[:1] + them[:1]))
        rec.i32(m + 0x423e0, mc.i32(p + 0x8d0) + pick([-1, 0, 1, 5]))
    if P(0.15):
        rec.i32(m + 0x42408, pick([0, c, mc.u32(p + 0xaac), p] + them[:1]))
    if P(0.1):
        rec.i32(p + 0xac4, mc.u32(m + 0x423f8))
    if P(0.1):          # 005ac620: a holder with +0x8ad
        h = pick(them[:2] + mates[:1]) if them else 0
        rec.i32(m + 0x423f8, h)
        if h:
            rec.i8(h + 0x8ad, 1)
    c = mc.u32(p + 0xac4)
    if c and P(0.3):    # his man: late orders, the ticks manTick compares
        rec.i32(c + 0x8f4, pick(LATE6 + [0, 0xcd, 0x1a6]))
        rec.i8(c + 0x8a2, pick([0, 1]))
        rec.i8(c + 0x8a1, pick([0, 0, 1]))
        rec.i32(c + 0x34, now + pick([-1, 0, 1, 3, 4, 5, 9]))
        rec.i32(c + 0x9c8, mc.i32(c + 0x34) + pick([-1, 0, 1]))
        rec.i32(c + 0x894, pick([0, 0, 1]))
        rec.i32(c + 0x890, pick([0, 0, 1]))
        if P(0.3):
            rec.i32(m + 0x423dc, c)
    if P(0.2):
        rec.i32(m + 0x1ec, pick([-1, now, now + 1, now + 8, now + 9, now + 20]))
    if P(0.2):
        rec.i32(p + 0x8d0, now + pick([-1, 0, 1, 2, 8]))
    if P(0.15):
        rec.i32(m + 0x6d8, pick([0, 0xe, 0xf, 0x10, 0x13, 0x14, 0x15, 0x1a, 0x1b, 0x1e, 40]))
        rec.i32(m + 0x6dc, pick([0, 0x12b, 0x12c, 0x12d, 500]))
    if P(0.15):
        rec.i16(b + 0x3eec, pick([0, 0x5a, 0x5b, 0x5c, 0xb4, 0x10c, 0x10d, 0x10e, r.randint(0, 359)]))
    if P(0.15):
        rec.i32(p + 0x64, pick([0, 0xa, 0xf, 0x10, 0x14, 0x15, 0x32, 0x3c, 0x50, 0x51, 0x64, 0x65, 0x96, 0xc8, 0xc9, 0x12c, 0x12d]))


def gen_c10b(rec, r):
    """Any scenario, then the C10 knobs (_c10_knobs) and any version."""
    w = rec.w
    if r.random() < 0.7:
        reseed(rec, r, MATCH_RANDOM)
    else:
        scripted_draws(rec, r, MATCH_RANDOM, k=20, zero=r.choice([0.2, 0.5]))
    p = w.call['ecx'] if r.random() < 0.3 else r.choice(w.players)
    if r.random() < 0.95:
        fuzz_head(rec, r, p)
    f = r.choice(C10_FOCUS + ALL_FOCUS)
    w.focus = f.__name__
    f(rec, r, p)
    _c10_knobs(rec, r, p)
    if r.random() < 0.5:
        rec.i16(w.match + 6, r.randint(0xc8, 0xe1))
    return [probe_call(rec, p)]


for _k in range(1, NS, 3):
    GROUPS[f'm4-p3c3-c10b-{_k:02d}'] = (root_world(_k, events=True), gen_c10b, 0.5)


def gen_c10c(rec, r):
    """f_c10_spun with the version on 0xcb / 0xdb (the spot pitch checks of
    0094ff27, reached rarely)."""
    w = rec.w
    reseed(rec, r, MATCH_RANDOM)
    p = w.call['ecx'] if r.random() < 0.3 else r.choice(w.players)
    if r.random() < 0.95:
        fuzz_head(rec, r, p)
    w.focus = 'f_c10_spun'
    f_c10_spun(rec, r, p)
    rec.i16(w.match + 6, _gate(r, 0xcb, 0xdb))
    return [probe_call(rec, p)]


for _k in range(2, NS, 6):
    GROUPS[f'm4-p3c3-c10c-{_k:02d}'] = (root_world(_k, events=True), gen_c10c, 0.15)


# ---- P3-C11: every version gate deciding, and the directions left ---------

def _ver(rec, r, *ks):
    rec.i16(rec.w.match + 6, _gate(r, *ks))


def _start(rec, r, scripted=0.0):
    w = rec.w
    if r.random() < scripted:
        scripted_draws(rec, r, MATCH_RANDOM, k=20, zero=r.choice([0.2, 0.5]))
    else:
        reseed(rec, r, MATCH_RANDOM)
    p = w.call['ecx'] if r.random() < 0.3 else r.choice(w.players)
    fuzz_head(rec, r, p)
    return p


def _any(rec, r, p):
    w = rec.w
    f = r.choice(C10_FOCUS + ALL_FOCUS)
    w.focus = f.__name__
    f(rec, r, p)
    _c10_knobs(rec, r, p)


def _man_var(rec, r, p):
    """His man +0xac4: on the ball (+0x8a1), winning it (a WINNING order
    and MATCH+0x42420), or late (a LATE6 order) with the ticks manTick
    compares on or round each other."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    now = mc.i32(m + 0xb0)
    c = mc.u32(p + 0xac4)
    if not c:
        return
    k = pick([0, 1, 2, 3])
    if k == 1:
        rec.i8(c + 0x8a1, 1)
    elif k == 2:
        rec.i32(c + 0x8f4, pick(WINNING))
        rec.i32(m + 0x42420, c)
    else:
        rec.i32(c + 0x8f4, pick(LATE6))
        rec.i8(c + 0x8a1, 0)
        rec.i8(c + 0x8a2, pick([0, 1]))
        rec.i32(c + 0x34, now + pick([2, 5, 9]))
        rec.i32(m + 0x1ec, mc.i32(c + 0x34) + pick([-1, 0, 1]))
        if r.random() < 0.5:
            rec.i32(m + 0x423dc, c)
            rec.i32(m + 0x423e0, mc.i32(c + 0x34) + pick([-1, 0, 1]))
        rec.i32(c + 0x9c8, mc.i32(c + 0x34) + pick([-1, 0, 1]))


def f_c11_go(rec, r, p):
    """0094c30a (going for it, 0x8a / 0x108a by the 0xcc gate at 0094c369):
    no toucher of theirs, no pressure, slow enough (0x50) that 0094c7a6
    keeps the flag, so 0x1000 (stop at a good enough point) decides the
    meeting point."""
    _any(rec, r, p)
    mc, m = rec.mc, rec.w.match
    rec.i32(m + 0x42408, 0)
    rec.i32(p + 0x8b0, r.choice([0, 1, 5]))
    rec.i8(p + 0x9bb, 1)
    rec.i32(p + 0x64, r.choice([5, 0x20, 0x50]))
    _ver(rec, r, 0xcc)


def f_c11_spun(rec, r, p):
    """f_c10_spun with a big F+0x3c (+0xbac) and slow, so 0094fb0c goes on
    to 0094fb4d: the man-late gate 0xc9 at 0094fb50 and manTick's three
    sources (0094fbc2 / 0094fbd9)."""
    f_c10_spun(rec, r, p)
    mc = rec.mc
    _man_var(rec, r, p)
    rec.i32(p + 0xbac, r.choice([150, 250, 400, 1000]))
    rec.i32(p + 0x64, r.choice([0xf, 0x14, 0x20, 0x3b]))
    rec.i8(p + 0x882, mc.u8(p + 0x882) & ~6)
    _ver(rec, r, 0xc9, 0xcb, 0xdb)


def f_c11_pitch(rec, r, p):
    """0094fd1d -> 0094ff27 with his man on the ball or winning it (so not
    late), due in 1..4 ticks, the spot far off the pitch: the extrapolated
    point goes off it and the 0xcb / 0xdb checks (0094ffad / 0094ffcd)
    decide; with a run allowed (+0xc68 0x400) and no +0xbf4 draw the
    point is clamped to the pitch (0094fffd..0095002c)."""
    f_c10_spun(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    rec.i32(p + 0xbac, pick([1, 2, 3, 5]))
    now = mc.i32(m + 0xb0)
    c = mc.u32(p + 0xac4)
    if c:
        if r.random() < 0.5:
            rec.i8(c + 0x8a1, 1)
        else:
            rec.i32(c + 0x8f4, pick(WINNING))
            rec.i32(m + 0x42420, c)
        rec.i32(c + 0x34, now + pick([1, 2, 3, 3, 4]))
    W, L = mc.i32(p + 0x7c), mc.i32(p + 0x78)
    k = r.random()
    if k < 0.4:
        rec.i32(m + 0x6d0, pick([-3000, W + 3000]))
    elif k < 0.8:
        rec.i32(m + 0x6d4, pick([-3000, L + 3000]))
    else:
        rec.i32(m + 0x6d0, pick([-3000, W + 3000]))
        rec.i32(m + 0x6d4, pick([-3000, L + 3000]))
    if r.random() < 0.6:
        rec.i32(p + 0xc68, 0x400)
        rec.i32(p + 0xbf4, pick([-5, 0, 1]))
    _ver(rec, r, 0xcb, 0xdb)


def f_c11_cells(rec, r, p):
    """00950cd0 with +0xaa7 and the 8 bit of +0xc6c, near the far end: the
    0xd1 gates of the open-cell flags (00950cd7 / 00950d5a)."""
    _any(rec, r, p)
    mc = rec.mc
    rec.i8(p + 0xaa7, 1)
    rec.i32(p + 0xc6c, mc.u32(p + 0xc6c) | 8)
    L = mc.i32(p + 0x78)
    rec.i32(p + 0x4c, (L - r.randint(0, 0x1c0)) if mc.u8(p + 0x5b) else r.randint(0, 0x1c0))
    _ver(rec, r, 0xd1)


def f_c11_570(rec, r, p):
    """00954118 (the man he presses not his man): their +0x570 set, the 6
    bits and the pressed man within 0x64 past our line (F+0x12), he behind
    it by 0x3c or more and his man 0x3c or more the other way, so the 0xdb
    gates at 009542e2 / 00954e6f decide."""
    _any(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    mates, them = _sides(rec, p)
    rec.i8(mc.u32(p + 0x70) + 0x570, pick([1, 1, 0]))
    rec.i8(p + 0x882, (mc.u8(p + 0x882) & ~6) | pick([2, 4, 6]))
    if r.random() < 0.25:         # 008cd5e0's bits without the 6 bits (F+0x12 clear): 009547d0
        rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~0x746) | 0x40 | pick([0x100, 0x200, 0x400]))
    if r.random() < 0.7:
        rec.i32(m + 0x42408, 0)
    c = mc.u32(p + 0xac4)
    a = pick([q for q in them if q != c] or [0])
    rec.i32(p + 0xaac, a)
    rec.i8(p + 0x9ba, 1)
    if a:
        line = mc.i32(mc.u32(p + 0x6c) + 0x578)
        s = -1 if mc.u8(p + 0x5b) else 1
        rec.i32(a + 0x4c, line + s * r.randint(1, 0x63))
        rec.i32(p + 0x4c, line + s * pick([0x3c, 0x3d, 0x80]))
        if c:
            rec.i32(c + 0x4c, line - s * pick([0x3c, 0x3d, 0x80]))
            rec.i8(c + 0x9c1, pick([0, 0, 1]))
    _ver(rec, r, 0xdb)


def _path_h(rec, r, hs):
    """The ball path's heights (entry +8) from now on over 60 ticks."""
    mc, m = rec.mc, rec.w.match
    b = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    h = r.choice(hs)
    for t in range(now, min(mc.i32(b + 8), now + 60) + 1):
        rec.i32(b + 0x58 + ((t - mc.i32(b + 4)) << 4) + 8, h)


def f_c11_fk(rec, r, p):
    """0094b9xx: a free kick order (0x4b0 / 0x57d / 0x57e) with the ball in
    flight, quick, the +0xbb0 draw: the meeting point (00920340) with the
    ball past his line (0094ba09), MATCH+0x1ec, the height over 0xe
    (0094ba31)."""
    f_restart(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    b = mc.u32(m + 0x68)
    rec.i32(m + 0x5ec4, pick([3, 6, 5]))
    rec.i8(p + 0xaa7, pick([0, 1]))
    rec.i32(m + 0x423f8, 0)
    rec.i32(m + 0x42424, 0)
    rec.i32(p + 0x8f4, pick([0x4b0, 0x57d, 0x57e]))
    rec.i32(b + 8, mc.i32(b + 0x3f20) + pick([1, 3, 10, 40]))
    rec.i32(p + 0x64, pick([0x29, 0x50, 100, 150]))
    rec.i32(p + 0xbb0, pick([20, 50, 100]))
    if r.random() < 0.5:
        rec.i32(b + 0x40, mc.i32(p + 0x84) + pick([-300, -50, -1, 0, 1, 50, 300]))
        rec.i32(b + 0x3ef4, pick([2, 5, 10]))
    if r.random() < 0.6:
        _path_h(rec, r, [0xe, 0xf, 0x10, 0x14, 0x30])


def _draw_watch(rec, sites):
    """Code hooks (once per world) on calls of the RANDOM draw 008c68e0:
    when w.draw_seen is a dict, the first reach of each site notes the read
    index and the range pushed."""
    from unicorn import UC_HOOK_CODE
    from unicorn.x86_const import UC_X86_REG_ESP
    w, mc = rec.w, rec.mc
    have = w.__dict__.setdefault('draw_hooks', set())
    st = w.match + MATCH_RANDOM + 4

    def hook(uc, addr, size, _):
        seen = getattr(w, 'draw_seen', None)
        if seen is None or addr in seen:
            return
        esp = uc.reg_read(UC_X86_REG_ESP)
        n = int.from_bytes(uc.mem_read(esp, 4), 'little')
        idx = int.from_bytes(uc.mem_read(st + 0x9c0, 4), 'little')
        seen[addr] = (idx, n)
    for a in sites:
        if a not in have:
            have.add(a)
            mc.uc.hook_add(UC_HOOK_CODE, hook, begin=a, end=a)


def _force_draws(rec, r, calls, sites):
    """Make the draw at each call site (address -> wanted value, or a
    function of the range) come out as wanted: a trial run of the case
    notes the read index there, then that state cell is set to one whose
    draw is the value (cell 0 for 0). Sites are forced in order, each with
    a new trial run (forcing one may change the path to the next). The
    case's own writes are put back after each trial."""
    w = rec.w
    _draw_watch(rec, sites)
    st = w.match + MATCH_RANDOM + 4
    if rec.mc.u32(st + 0x9c0) < 120:
        rec.i32(st + 0x9c0, r.randint(120, 624))
    for a, want in sites.items():
        saved = list(rec.writes)
        w.draw_seen = {}
        try:
            rec.run(calls)
        finally:
            seen, w.draw_seen = w.draw_seen, None
            for addr, hx in saved:
                rec.put(addr, bytes.fromhex(hx))
        if a not in seen:
            continue
        idx, n = seen[a]
        if idx < 1 or n < 1:
            continue
        v = want(n) if callable(want) else want
        if v == 0:
            c = 0
        else:
            for _ in range(20000):
                c = r.getrandbits(32)
                if (_temper(c) * 2 * n) >> 32 == v:
                    break
            else:
                continue
        rec.i32(st + 4 * (idx - 1), c)
    return calls


FOCUS_C11 = [f_c11_go] * 2 + [f_c11_spun] * 3 + [f_c11_pitch] * 4 + [f_c11_cells] * 2 + [f_c11_570] * 3 + \
    [f_c11_fk] * 2


def gen_c11(rec, r):
    """A C11 scenario (each sets the version round its gate's K)."""
    w = rec.w
    p = _start(rec, r)
    f = r.choice(FOCUS_C11)
    w.focus = f.__name__
    f(rec, r, p)
    return [probe_call(rec, p)]


for _k in range(0, NS, 3):
    GROUPS[f'm4-p3c3-c11-{_k:02d}'] = (root_world(_k, events=True), gen_c11, 1.0)


def f_c11_draws(rec, r, p):
    """00950dc8..0095136a, the draws of the open-cell run (+0xaa7, no +0xc6c
    8 bit, our +0x570): each draw on the way forced (_force_draws) to 0 or
    its top, so the zero-draw exits (00950f3e, 00951294 / 009512ad /
    009512cb, 00951336, 00951348..) are taken."""
    _any(rec, r, p)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    team = mc.u32(p + 0x6c)
    rec.i8(p + 0xaa7, 1)
    rec.i32(p + 0xc6c, mc.u32(p + 0xc6c) & ~0x28 | pick([0, 0x20]))
    rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~0x707) | pick([0, 2, 4, 6]) | pick([0, 0, 0x100, 0x200, 0x400]))
    # the closing distance (008cd670): 20 with our +0x570, else by +0xc68
    rec.i8(team + 0x570, pick([0, 0, 1]))
    rec.i8(mc.u32(team + 0x444) + 0x890, pick([0, 1, 1]))
    rec.i32(p + 0xc68, (mc.u32(p + 0xc68) & ~0xbc0000) | pick([0x100000, 0x200000, 0x80000, 0x40000, 0]))
    if mc.u32(team + 0x52c) == p:
        rec.i32(team + 0x52c, 0)
    rec.i32(p + 0x64, pick([0x10, 0x12c, 0x12d, 0x200]))
    if r.random() < 0.5:
        rec.i32(m + 0x423f8, pick([0, p]))
    rec.i32(p + 0x4c, r.randint(0, mc.i32(p + 0x78)))
    if r.random() < 0.6:          # a small +0xb94 * +0xba0 product: 009512d6
        rec.i32(p + 0xb94, pick([0, 1, 2]))
        rec.i32(p + 0xba0, pick([0, 1, 2]))


C11_DRAWS = [0x950dcc, 0x950e42, 0x950e7a, 0x950e88, 0x950ec5, 0x950f0f, 0x95128d, 0x9512a6, 0x9512c4,
             0x951307, 0x95134c, 0x95135d]


def gen_c11d(rec, r):
    """f_c11_draws, the draws forced."""
    w = rec.w
    p = _start(rec, r)
    w.focus = 'f_c11_draws'
    f_c11_draws(rec, r, p)
    calls = [probe_call(rec, p)]
    top = lambda n: n - 1
    sites = {a: r.choice([0, 0, top, lambda n: n // 2]) for a in C11_DRAWS}
    sites[0x950dcc] = 0
    sites[0x950e42] = r.choice([top, 1, 0])
    sites[0x950ec5] = r.choice([top, top, 0])
    return _force_draws(rec, r, calls, sites)


for _k in range(1, NS, 3):
    GROUPS[f'm4-p3c3-c11d-{_k:02d}'] = (root_world(_k, events=True), gen_c11d, 0.5)


# ---- P3-C12: the directions left, as recipes ----------------------------

def gen_c12_chal(rec, r):
    """Slow (+0x64 under 0x10) with MATCH+0x6d8 under 0x1e, through
    0091cd80's fields (groups_p3d): reaches 0095058f, where 009505bd and
    00950678 go their rare ways about once in a thousand."""
    import groups_p3d as PD
    w = rec.w
    reseed(rec, r, MATCH_RANDOM)
    p = w.call['ecx'] if r.random() < 0.3 else r.choice(w.players)
    fuzz_head(rec, r, p)
    f = r.choice(C10_FOCUS + ALL_FOCUS)
    w.focus = f.__name__
    f(rec, r, p)
    mc, m = rec.mc, w.match
    PD.root_fuzz(rec, r, p)
    r.choice([PD.f_far, PD.f_box, PD.f_8a2, PD.f_lunge, PD.f_holder, PD.f_block, PD.f_lunge_more])(rec, r, p)
    rec.i32(p + 0x64, r.choice([0, 1, 5, 10, 15]))
    rec.i32(m + 0x6d8, r.choice([0, 5, 9, 10, 11, 15, 0x1d]))
    rec.i32(m + 0x42410, 0)
    rec.i16(m + 6, r.randint(0xc8, 0xe1))
    return [probe_call(rec, p)]


def gen_c12_chal2(rec, r):
    """gen_c12_chal, then far / +0x8a2 again and MATCH+0x6dc round 0x12c."""
    import groups_p3d as PD
    case = gen_c12_chal(rec, r)
    p = case[0][1]
    mc, m = rec.mc, rec.w.match
    k = r.random()
    if k < 0.4:
        PD.f_far(rec, r, p)
    elif k < 0.7:
        PD.f_8a2(rec, r, p)
    rec.i32(p + 0x64, r.choice([0, 1, 5, 10, 15]))
    rec.i32(m + 0x6d8, r.choice([0, 5, 9, 10, 11, 15, 0x13]))
    rec.i32(m + 0x6dc, r.choice([0x12c, 0x12d, 400, 800]))
    return case


def _c12_knobs(rec, r, p):
    """The fields behind the directions C11 left open, each now and then on
    or round its bound: his man's +0x9c0 / +0x9c1 / +0xac0 and spot (in
    his box or not, 00904df0 / 00904f50), the pressed man +0xaac and
    +0xaa8 as the man, +0x9b8 / +0x9b9, the +0x882 bits, the speeds on the
    bounds the late blocks compare (0x3c, 0x78, 0x96, 0xb4, 0xc8), the
    +0x570 flags."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    c = mc.u32(p + 0xac4)
    if c and P(0.5):
        rec.i8(c + 0x9c0, pick([0, 0, 1]))
        rec.i8(c + 0x9c1, pick([0, 1, 1]))
        rec.i32(c + 0xac0, pick([0, 1, 2, 3, 5, 6]))
        if P(0.5):          # in or round his box (the one 00904df0 tests)
            L = mc.i32(c + 0x78)
            att = mc.u32(m + 0x5ebc) == mc.u32(c + 0x6c)
            d = pick([0x10, 0x60, 0xb3, 0xb4, 0xb5, 0x12b, 0x12c, 0x12d, 0x150])
            rec.i32(c + 0x4c, L - d if att else d)
            rec.i32(c + 0x48, mc.i32(c + 0x80) + pick([-1, 1]) * pick([0, 0x50, 0xdb, 0xdc, 0x100]))
    if c and P(0.25):
        rec.i32(p + 0xaac, c)
        if P(0.6):
            rec.i32(p + 0xaa8, c)
        rec.i8(p + 0x9ba, pick([1, 1, 0]))
    if P(0.3):
        rec.i8(p + 0x9b8, pick([0, 1, 2, 3, 4]))
        rec.i8(p + 0x9b9, pick([0, 1, 2, 3]))
    if P(0.3):
        rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~0x747) | pick([0, 1, 2, 4, 6, 7]) |
                pick([0, 0, 0x40]) | pick([0, 0x100, 0x200, 0x400]))
    if P(0.3):
        rec.i32(p + 0x64, pick([0x3b, 0x3c, 0x77, 0x78, 0x95, 0x96, 0xb3, 0xb4, 0xc7, 0xc8, 0xc9]))
    if P(0.2):
        rec.i8(mc.u32(p + 0x6c) + 0x570, pick([0, 1]))
        rec.i8(mc.u32(p + 0x70) + 0x570, pick([0, 1]))
    if P(0.15):
        rec.i32(p + 0x8f4, pick([0x192, 0x194, 0x199, 0x1ab] + LATE6))
    if P(0.08):         # no keeper of ours in MATCH+0x423e8 (F+0x6c zero at 00955221 / 00956d76)
        rec.i32(m + 0x423e8 + 4 * mc.i8(p + 0x74), 0)


def gen_c12_knobs(rec, r):
    """gen_c10b (any scenario and the C10 knobs), then the C12 knobs."""
    case = gen_c10b(rec, r)
    _c12_knobs(rec, r, case[0][1])
    return case


def gen_c12_neg(rec, r):
    """gen_c12_knobs with the pressed man +0xaac (now and then his man)
    just off the pitch: negative x / y now and at his target (+0x38 /
    +0x3c), so the points taken from his position (F+0x28 / F+0x20)
    have a top byte set."""
    case = gen_c12_knobs(rec, r)
    p = case[0][1]
    mc = rec.mc
    a = mc.u32(p + 0xaac) if r.random() < 0.7 else mc.u32(p + 0xac4)
    if a:
        pick = r.choice
        if r.random() < 0.7:
            x = pick([-1, -2, -5, -30, -100])
            rec.i32(a + 0x48, x)
            rec.i32(a + 0x38, x + pick([0, -1, 1, -20]))
        if r.random() < 0.5:
            y = pick([-1, -2, -5, -30, -100]) if mc.u8(p + 0x5b) == 0 or r.random() < 0.3 else mc.i32(p + 0x78) + 5
            rec.i32(a + 0x4c, y)
            rec.i32(a + 0x3c, y + pick([0, -1, 1, -20]))
    return case


def gen_c12_tie(rec, r):
    """gen_c12_knobs with the spot MATCH+0x6d0 as far across from the goal
    middle +0x80 as the pressed man's half-way x (his +0x48 and +0x38
    halved), give or take one: the tie offsideOut (00956xxx) compares."""
    case = gen_c12_knobs(rec, r)
    p = case[0][1]
    mc, m = rec.mc, rec.w.match
    a = mc.u32(p + 0xaac)
    if a:
        half = lambda v: int(v / 2)
        h1 = half(mc.i32(a + 0x48)) + half(mc.i32(a + 0x38))
        x80 = mc.i32(p + 0x80)
        rec.i32(m + 0x6d0, x80 + r.choice([-1, 1]) * (abs(h1 - x80) + r.choice([-1, 0, 1])))
    return case


# Recipes found by a seeded search over the generators above (search
# scripts of P3-C12, not kept): world -> [(generator, seed, writes)]. A
# recipe replays the generator with random.Random(seed), then makes the
# writes (address, size, value): one case that takes a rare direction of
# 0094a690 (noted after it). They depend on the generators' code: changing
# a generator used here moves its recipes off their directions (the
# fixtures stay valid; `cover` shows what is lost).
C12_RECIPES = {
    4: [
        ('gen_root', '4:gen_root:3513', [], '956a8aF 956a92T'),
        ('gen_c10b', '4:gen_c10b:1393', [], '956bc2F 956bd2T'),
        ('gen_c10b', '4:gen_c10b:2077', [(0x100e74b4, 4, 0x1)], '94e0a6T'),
        ('gen_c11', '4:gen_c11:2235', [], '956577F 956583F 95659bT'),
        ('gen_c10', '4:gen_c10:2388', [(0x1006caa0, 4, 0x55a1)], '94c94aT'),
        ('gen_c10c', '4:gen_c10c:4070', [(0x1006caa0, 4, 0x5595)], '94c94aT'),
        ('gen_c7', '4:gen_c7:976', [], '95234cT'),
        ('gen_c7', '4:gen_c7:1906', [(0x10100a80, 4, 0x2)], '95234cT'),
        ('gen_root', '4:gen_root:1387', [], '956a82T'),
        ('c11:gen_chal', '4:c11:gen_chal:98', [(0x100e67e3, 1, 0x2), (0x10105700, 4, 0x2), (0x100e67e9, 1, 0x2)], '95234cT 952385T'),
        ('gen_root', '4:gen_root:8203', [], '94b291T'),
    ],
    10: [
        ('gen_c12_chal2', '10:gen_c12_chal2:1475', [], '956bceT'),
        ('gen_c12_chal', '10:gen_c12_chal:2074', [], '951a1fF'),
        ('gen_c9', '10:gen_c9:2427', [], '951a1fF'),
        ('gen_c12_knobs', '10:gen_c12_knobs:4242', [], '951d22F 951d27F'),
        ('gen_c12_knobs', '10:gen_c12_knobs:4422', [], '952055F'),
        ('gen_c11', '10:gen_c11:4742', [], '954050T'),
        ('gen_c12_chal', '10:gen_c12_chal:5314', [], '951b61F'),
        ('gen_c12_knobs', '10:gen_c12_knobs:13837', [], '951b61F'),
        ('gen_c12_chal', '10:gen_c12_chal:9454', [], '94bebfT'),
        ('gen_c12_knobs', '10:gen_c12_knobs:96222', [], '94bebfT'),
        ('gen_c12_knobs', '10:gen_c12_knobs:17712', [], '956c15T'),
        ('gen_c12_chal', '10:gen_c12_chal:22216', [], '956c15T'),
        ('gen_c12_knobs', '10:gen_c12_knobs:23563', [], '955b3dF 955b5dF'),
        ('gen_c9', '10:gen_c9:79125', [], '955b3dF 955b5dF'),
        ('gen_c9', '10:gen_c9:23793', [], '953fc3T'),
        ('gen_c12_chal2', '10:gen_c12_chal2:36515', [], '953fc3T'),
        ('gen_c12_chal2', '10:gen_c12_chal2:48077', [], '950c1eT'),
        ('gen_c12_chal', '10:gen_c12_chal:76582', [], '950c1eT'),
        ('gen_c12_knobs', '10:gen_c12_knobs:49170', [], '952392F'),
        ('gen_c12_knobs', '10:gen_c12_knobs:72127', [], '956020F'),
        ('gen_c12_chal2', '10:gen_c12_chal2:80483', [], '95631aT'),
        ('gen_c12_knobs', '10:gen_c12_knobs:108889', [], '95631aT'),
        ('gen_c9', '10:gen_c9:125973', [], '956a82T 956a8aF 956a92F'),
        ('gen_c9', '10:gen_c9:131481', [], '95682cF 956831F'),
        ('gen_c12_chal', '10:gen_c12_chal:135316', [], '950c25T'),
        ('gen_c12_chal2', '10:gen_c12_chal2:135611', [], '956c67F 956c6dT 956c75T'),
        ('gen_c9', '10:gen_c9:229605', [], '956577F 956583F 95659bF'),
        ('gen_c9', '10:gen_c9:234729', [], '956028F 95602cF'),
        ('gen_c9', '10:gen_c9:242673', [], '954cc6T'),
    ],
    17: [
        ('c11:gen_chal2', '17:c11:gen_chal2:1019', [], '950678F'),
        ('gen_c10b', '17:gen_c10b:2677', [], '954050T'),
        ('c11:gen_chal2', '17:c11:gen_chal2:69', [(0x100e5b98, 4, 0x0)], '950678F'),
        ('gen_c9', '17:gen_c9:4633', [], '955f89T 955f99F'),
        ('gen_c12_knobs', '17:gen_c12_knobs:14291', [], '956577F 956583T'),
        ('gen_c12_knobs', '17:gen_c12_knobs:14645', [], '955fcdT'),
        ('gen_c9', '17:gen_c9:35508', [], '955fcdT'),
        ('gen_c9', '17:gen_c9:16238', [], '956bceT'),
        ('gen_c12_knobs', '17:gen_c12_knobs:18850', [], '951b98T'),
        ('gen_c9', '17:gen_c9:23753', [], '956577F 956583F 95659bT'),
        ('gen_c12_knobs', '17:gen_c12_knobs:31240', [], '952055F'),
        ('gen_c12_knobs', '17:gen_c12_knobs:35755', [], '9545e1T'),
    ],
}
C12_GENS = {'c11:gen_chal': 'gen_c12_chal', 'c11:gen_chal2': 'gen_c12_chal2'}


def _c12_replay(rec, gname, seed, writes):
    import random
    gen = globals()[C12_GENS.get(gname, gname)]
    calls = gen(rec, random.Random(seed))
    for a, size, v in writes:
        rec.put(a, (v & ((1 << (8 * size)) - 1)).to_bytes(size, 'little'))
    return calls


def gen_c12(rec, r):
    """The world's recipes in turn (r unused: a recipe is its own seed)."""
    w = rec.w
    todo = C12_RECIPES[w.K]
    i = w.__dict__.get('c12_next', 0)
    w.c12_next = i + 1
    return _c12_replay(rec, *todo[i % len(todo)][:3])


def _c12_groups():
    for k in sorted(C12_RECIPES):
        GROUPS[f'm4-p3c3-c12-{k:02d}'] = (root_world(k, events=True), gen_c12, (len(C12_RECIPES[k]) + 0.5) / 2000)
    for k in range(2, NS, 6):
        GROUPS[f'm4-p3c3-c12n-{k:02d}'] = (root_world(k, events=True), gen_c12_neg, 0.15)
        GROUPS[f'm4-p3c3-c12t-{k:02d}'] = (root_world(k, events=True), gen_c12_tie, 0.15)


_c12_groups()


# ---- P3-C13: hand-made cases for the directions C12 left ------------------

def gen_c13_570n(rec, r):
    """gen_c11d (the open-cell draws) with our +0x570 set: the closing
    distance (008fc210) is then 20 and the 00950ef2 sum (20 - 12)^2 + roll *
    roll stays above any draw unless the +0xb94 roll (008cd670) is negative,
    so +0xb94 is made negative and +0xba0 big, the draw at 00950ec5 forced
    to its top: 009512d6 is reached with +0x570 set (009512f1 falls
    through)."""
    calls = gen_c11d(rec, r)
    p = calls[0][1]
    mc = rec.mc
    team = mc.u32(p + 0x6c)
    rec.i8(team + 0x570, 1)
    rec.i8(mc.u32(team + 0x444) + 0x890, r.choice([0, 0, 1]))
    rec.i32(p + 0xb94, r.choice([-3, -10, -100, -1000]))
    rec.i32(p + 0xba0, r.choice([20, 100]))
    return _force_draws(rec, r, calls, {0x950ec5: lambda n: n - 1})


# Recipes found by P3-C13's scratch searches (as C12_RECIPES: generator,
# seed, writes, the directions taken). The writes put his man / the man
# pressed / the holder where the rare side needs them (+0x890 a player
# while +0x894 is clear, +0xac0 1, a speed of 0 with his man on the goal
# line, +0x8f4 0x192 with +0x882 bits, +0x8a0 not 0xff so 008f6660 says no
# with the +0xc68 0x20000 bit, the pressed man next to him).
C13_RECIPES = {
    4: [
        ('gen_c10b', '4:gen_c10b:2077', [(0x100e74b4, 4, 0x0), (0x100e74b0, 4, 0x100e6c20)], '94e0b4T'),
        ('gen_c12_knobs', '4:gen_c12_knobs:586', [(0x100e6854, 4, 0x192), (0x100d79d0, 1, 0x0), (0x100e67e2, 2, 0x446)],
         '9547d0F 9547e8F'),
        ('gen_c12_knobs', '4:gen_c12_knobs:2707', [(0x100eab88, 4, 0x258288a1), (0x100ea7c0, 1, 0x80)], '9535efT'),
    ],
    10: [
        ('gen_c12_knobs', '10:gen_c12_knobs:4242', [(0x10100a80, 4, 0x1)], '951d27T'),
        ('gen_c12_knobs', '10:gen_c12_knobs:444', [(0x100e5fc4, 4, 0x0), (0x100f8d48, 4, 0x172), (0x100f8d4c, 4, 0x0)],
         '95305fF 95308aF'),
        ('gen_c12_knobs', '10:gen_c12_knobs:3740', [(0x100e8e94, 4, 0x192), (0x100d79d0, 1, 0x0), (0x100e8e22, 2, 0x286)],
         '9547d0F 9547e8T'),
        ('gen_c12_knobs', '10:gen_c12_knobs:164', [(0x1002a8b5, 1, 0x1), (0x100e6854, 4, 0x1a7), (0x100e6830, 4, 0x5573),
                                                  (0x100e5f94, 4, 0x0)], '94b306F'),
        ('gen_c9', '10:gen_c9:131481', [(0x1010660c, 4, 0x257), (0x10106608, 4, 0xfe)], '956831T'),
    ],
    # 00951b93: the distance to his target point (00928bc0) at 0x95 / 0x96 / 0x97,
    # his man's y moved (C12's 951b98T recipe)
    17: [
        ('gen_c12_knobs', '17:gen_c12_knobs:18850', [(0x100e85ec, 4, 0x2e6)], '951b93 0x95'),
        ('gen_c12_knobs', '17:gen_c12_knobs:18850', [(0x100e85ec, 4, 0x2e5)], '951b93 0x96'),
        ('gen_c12_knobs', '17:gen_c12_knobs:18850', [(0x100e85ec, 4, 0x2e3)], '951b93 0x97'),
    ],
}


def gen_c13(rec, r):
    """The world's C13 recipes in turn (r unused)."""
    w = rec.w
    todo = C13_RECIPES[w.K]
    i = w.__dict__.get('c13_next', 0)
    w.c13_next = i + 1
    return _c12_replay(rec, *todo[i % len(todo)][:3])


def _c13_groups():
    for k in sorted(C13_RECIPES):
        GROUPS[f'm4-p3c3-c13-{k:02d}'] = (root_world(k, events=True), gen_c13, (len(C13_RECIPES[k]) + 0.5) / 2000)
    for k in (4, 10, 17):
        GROUPS[f'm4-p3c3-c13n-{k:02d}'] = (root_world(k, events=True), gen_c13_570n, 0.1)


_c13_groups()


# ---- P3-C14: the last directions of 0094a690, as recipes ------------------
# Recipes as C12_RECIPES (generator, seed, writes, what they show), found by
# P3-C14's scratch searches. What each needs, in short:
#  94fea8T   his man +0xac4 on a restart kind (+0x8f4 0x190), +0x8a2 clear,
#            his +0x34 past his +0x9c8 (equal: the F side)
#  950064T   our y 0x14..0x50 past the spot's y (+0x5b clear), his man moved
#            with us so the 0094fd91 gap stays
#  94ca67T   the ball's +0x3ef0 on the other side with its +0x10 two ticks on:
#            0090f900 then takes a point it cannot reach (score over 200), so
#            008c6e10 says no at 0094ca60
#  953d89T 954c8dT 955d93T   a +0xb90 / +0xba4 below zero: the draws come
#            out -1 and 1 (RANDOM::get on a negative n), so F+0x24 + F+0x2c
#            is 0 while F+0x24 is not
#  9552afF   our keeper (+0x5b set) on the goal line 00905040 measures, out of
#            the box 00904e40 tests (the other end), p 0x6d..0x96 from it
#  95602cT 95605aT 956c6dF 956c75F 956c79F/T 956caeT   the y bounds: the
#            ball's +0x34 at / past the spot, his man's target (+0x34 now,
#            +0x3c / +0x4c) far up with the +0xc68 0x20000 bit (no half way)
#  9562b2T 95630aT   his man's x half way in his end box, far from the spot
#            (F+0x2c 0 by +0xb90 -4, F+0x40 -1 by +0xb8c -3); the man
#            pressing him (+0x8b4 kept: +0x9bb set) 19 / 20 from him
#  956974F   +0xa95 clear, so 009260a0 first runs after 009559dc and sets
#            +0xaa7 from MATCH+0x423dc (a man of ours due within 7 ticks)
#  957360F 9573e3F   p on his own point: the distance F+0x44 under the line
#            margin F+0x38
C14_RECIPES = {
    4: [
        ('gen_root', '4:gen_root:2828', [(0x10105948, 4, 61), (0x1010594c, 4, 690)], '957360F'),
    ],
    10: [
        ('gen_c12_knobs', '10:gen_c12_knobs:208', [(0x100fef34, 4, 0x190), (0x100feee2, 1, 0x0), (0x100fe674, 4, 0x5575)],
         '94fea8T'),
        ('gen_c12_knobs', '10:gen_c12_knobs:208', [(0x100fef34, 4, 0x190), (0x100feee2, 1, 0x0), (0x100fe674, 4, 0x5574)],
         '94fea8F (equal)'),
    ] + [
        ('gen_c12_knobs', '10:gen_c12_knobs:160', [(0x100f8d4c, 4, y), (0x100e5fac, 4, y - 0x9c)], f'950064 y {y:#x}')
        for y in (0xc7, 0xc8, 0xe4, 0x104, 0x105)
    ] + [
        ('gen_root', '10:gen_root:971', [(0x100d0800, 4, 0x100d7460), (0x100cc920, 4, 0x5578)], '94ca67T'),
        ('gen_c11', '10:gen_c11:2910', [(0x100d0800, 4, 0x100d6e20), (0x100cc920, 4, 0x5578)], '94ca67T'),
        ('gen_c9', '10:gen_c9:178', [(0x100e77c4, 4, -8), (0x100e77b0, 4, -6)], '954c8dT'),
        ('gen_c12_knobs', '10:gen_c12_knobs:1192', [(0x10100b64, 4, -8), (0x10100b50, 4, -6)], '953d89T'),
        ('gen_c11', '10:gen_c11:1496', [(0x100ec444, 4, -8), (0x100ec430, 4, -6)], '955d93T'),
    ] + [
        ('gen_c9', '10:gen_c9:50', [(0x100fe688, 4, 0x172), (0x100fe68c, 4, y), (0x100f8d5b, 1, 0x1),
                                    (0x100f8d48, 4, 0x172), (0x100f8d4c, 4, 0xa)], f'9552af y {y:#x}')
        for y in (0x6d, 0x6e, 0x78, 0x95, 0x96)
    ] + [
        ('gen_c9', '10:gen_c9:2748', [(0x100fe67c, 4, 1050), (0x100fe68c, 4, 1050)], '95605aT'),
    ] + [
        ('gen_c9', '10:gen_c9:234729', [(0x100cc944, 4, v)], f'95602cT ball +0x34 {v}') for v in (838, 850, 857)
    ] + [
        ('gen_c9', '10:gen_c9:119', [(0x10100008, 4, 0x23a), (0x100ffff8, 4, 0x23a), (0x1002ad90, 4, 0x104),
                                     (0x100e6af0, 4, -4), (0x100e6aec, 4, -3)], '9562b2T'),
    ] + [
        ('gen_c9', '10:gen_c9:3714', [(0x100eb59b, 1, 0x1), (0x100eb494, 4, 0x100e6c20), (0x100eac28, 4, x),
                                      (0x100eac2c, 4, y)], f'95630a at ({x}, {y})')
        for x, y in ((337, 29), (359, 24), (360, 24))
    ] + [
        ('gen_c9', '10:gen_c9:1750', [(0x100ea9b5, 1, 0x0), (0x1006ca9c, 4, 0x100e5f60), (0x1006caa0, 4, 0x5573),
                                      (0x1002a8ac, 4, -1)], '956974F'),
        ('gen_c9', '10:gen_c9:1576', [(0x100ff33c, 4, 1200), (0x100ff34c, 4, 1200), (0x100ff334, 4, 21875),
                                      (0x100e6bc8, 4, 0x20400)], '956caeT'),
        ('gen_c9', '10:gen_c9:1576', [(0x100ff33c, 4, 1200), (0x100ff34c, 4, 1200), (0x100ff334, 4, 21875),
                                      (0x100e6bc8, 4, 0x20400), (0x100d0830, 4, 21901), (0x100cc944, 4, 1000)], '956c79F'),
    ] + [
        ('gen_c12_chal2', '10:gen_c12_chal2:135611', [(0x100cc944, 4, v)], f'956c6dF ball +0x34 {v}') for v in (93, 100, 950)
    ] + [
        ('gen_root', '10:gen_root:1137', [(0x10106608, 4, 694), (0x1010660c, 4, 72)], '9573e3F'),
    ],
}


# Cases for mutants of fourc-root4c.js that the groups above left alive
# (the 1/40 samples of P3-C12 / P3-C13): the decision at the mutated spot
# put on the value where the mutant goes the other way.
C14_KILLS = {
    10: [
        # 00951b93: the distance to his target exactly 0x96 (and 0x95 / 0x97)
        ('gen_c11', '10:gen_c11:2902', [(0x100eb8ec, 4, y)], f'951b93 his man y {y}') for y in (403, 404, 405)
    ] + [
        # 0094cdf3: the ball's +0x3ef0 clear with a byte set just below it
        ('gen_root', f'10:gen_root:{n}', [(0x100d07ff, 1, 0x1)], '94cdf3 ball +0x3eef') for n in (37, 57)
    ] + [
        # 0094d27b: MATCH+0x1f8 clear with a byte set just below it
        ('gen_root', f'10:gen_root:{n}', [(0x1002a8b7, 1, 0x1)], '94d27b MATCH+0x1f7') for n in (60, 67)
    ] + [
        # F+0x44 0 (+0xb9c -1) with F+0x40 -1 (+0xb8c -3): the dword at
        # F+0x43 is not 0 (009559f8, 00954661)
        ('gen_c9', f'10:gen_c9:{n}', [(0x100e6afc, 4, -1), (0x100e6aec, 4, -3)], 'F+0x44 0, F+0x40 -1')
        for n in (19, 179, 260, 287, 348, 702, 37, 697, 790, 937)
    ] + [
        ('gen_c9', f'10:gen_c9:{n}', [(0x100eddbc, 4, -1), (0x100eddac, 4, -3)], 'F+0x44 0, F+0x40 -1') for n in (436, 749)
    ] + [
        # 009533e0: the ball's +0x34 at -1 (kept 0 by the bound)
        (g, f'10:{g}:{n}', [(0x100cc944, 4, -1)], '9533e0 ball +0x34 -1')
        for g, n in (('gen_c12_knobs', 114), ('gen_c12_knobs', 142), ('gen_c12_knobs', 603), ('gen_c12_knobs', 896),
                     ('gen_c8', 319))
    ] + [
        # 0094b10f: his y bound by the spot less 0x64 at 0xb5 (spot 0x119)
        (g, f'10:{g}:{n}', [(0x1002ad94, 4, 0x119)], '94b10f y 0xb5')
        for g, n in (('gen_c12_knobs', 930), ('gen_c10b', 444), ('gen_root', 1122))
    ],
}


def _c14_gen(table):
    def gen(rec, r):
        """The world's recipes in turn (r unused)."""
        w = rec.w
        todo = table[w.K]
        i = w.__dict__.get('c14_next', 0)
        w.c14_next = i + 1
        return _c12_replay(rec, *todo[i % len(todo)][:3])
    return gen


gen_c14 = _c14_gen(C14_RECIPES)
gen_c14k = _c14_gen(C14_KILLS)


def _c14_groups():
    for k in sorted(C14_RECIPES):
        GROUPS[f'm4-p3c3-c14-{k:02d}'] = (root_world(k, events=True), gen_c14, (len(C14_RECIPES[k]) + 0.5) / 2000)
    for k in sorted(C14_KILLS):
        GROUPS[f'm4-p3c3-c14k-{k:02d}'] = (root_world(k, events=True), gen_c14k, (len(C14_KILLS[k]) + 0.5) / 2000)


_c14_groups()


# ---- P3-C15: the last sampled mutants of 0094a690 ---------------------------
# Cases for the 1/40 mutant samples of fourc-root4c.js that P3-C14 left
# alive (sample s1 offset 0, s2 offset 20; the tag names the mutant), as
# C14_KILLS: generator, seed, absolute writes. The writes put the value the
# mutated line decides on exactly where the mutant goes the other way: a
# distance or speed on its bound (positions, +0x84 or a speed moved), a
# draw made exact by setting the RANDOM word it takes (s1-55, s2-225 draw
# F+0x24 = 2^24 with +0xba4 2^29 - 10; s2-307 the 0x14 draw against TEMP_A),
# or the match tick moved so +0x8d0 is odd (s2-226). Each was checked to
# fail its mutant and to pass the port.
C15_KILLS = {
    10: [
        # s1-47: reachOut: his x (+0x48 / +0x38) even and as far from our goal centre as the spot
        ('gen_root', '10:gen_root:2', [(0x10108c48, 4, 520), (0x10108c38, 4, 520), (0x1002ad90, 4, 220)], 's1-47'),
        ('gen_root', '10:gen_root:150', [(0x10100008, 4, 520), (0x100ffff8, 4, 520), (0x1002ad90, 4, 220)], 's1-47'),
        ('gen_root', '10:gen_root:430', [(0x10104c88, 4, 520), (0x10104c78, 4, 520), (0x1002ad90, 4, 220)], 's1-47'),
        # s1-55: turnedOut: F+0x24 drawn as 2^24 (+0xba4 2^29 - 10, the RANDOM word set), its low 3 bytes 0
        ('gen_root', '10:gen_root:172', [(0x101097a4, 4, 0x1ffffff6), (0x1006d2e8, 4, 0x4809112)], 's1-55'),
        # s1-99: 0094af3b: speed 21 / 30 with +0x8d0 now and +0x34 now + 1 (the heading bound)
        ('gen_root', '10:gen_root:3', [(0x100e6854, 4, 424), (0x100e5fc4, 4, 21), (0x100e6830, 4, 21875),
                                       (0x100e5f94, 4, 21876), (0x1002a8ac, 4, -1), (0x100e5f84, 4, 0x7fff0000)], 's1-99'),
        ('gen_c9', '10:gen_c9:23', [(0x100e6854, 4, 423), (0x100e5fc4, 4, 30), (0x100e6830, 4, 21875),
                                    (0x100e5f94, 4, 21876), (0x1002a8ac, 4, -1), (0x100e5f84, 4, 0x7fff0000)], 's1-99'),
        # s1-122: 0094bec5: the claimer 10 from the ball at MATCH+0x423e0 (his history entry moved)
        ('gen_c12_neg', '10:gen_c12_neg:3179', [(0x1040e8cc, 4, 184)], 's1-122'),
        ('gen_c12_neg', '10:gen_c12_neg:3915', [(0x1040e8e8, 4, 142)], 's1-122'),
        # s1-136: 0094c384: the ball x at two thirds of the width (+0x882 0x100, flipped)
        ('gen_root', '10:gen_root:1587', [(0x100cc940, 4, 492), (0x100e74a2, 2, 1280)], 's1-136'),
        ('gen_c5', '10:gen_c5:1790', [(0x100cc940, 4, 492), (0x100e8e22, 2, 296)], 's1-136'),
        ('gen_c7', '10:gen_c7:259', [(0x100cc940, 4, 492), (0x100e67e2, 2, 352)], 's1-136'),
        # s1-247: 0094e8f2: his man exactly his +0x64 + 100 from him
        ('gen_root', '10:gen_root:268', [(0x100f8d64, 4, 42)], 's1-247'),
        ('gen_c11d', '10:gen_c11d:399', [(0x100f8d64, 4, 229)], 's1-247'),
        ('gen_c12_chal', '10:gen_c12_chal:803', [(0x100f8d64, 4, 115)], 's1-247'),
        # s1-289: 0095036b: speed 0 at y 180 (the far box depth) on the goal centre
        ('gen_root', '10:gen_root:110', [(0x1010a5e4, 4, 0), (0x1010a5cc, 4, 180), (0x1010a5c8, 4, 370)], 's1-289'),
        ('gen_root', '10:gen_root:203', [(0x100fe6a4, 4, 0), (0x100fe68c, 4, 180), (0x100fe688, 4, 370)], 's1-289'),
        ('gen_root', '10:gen_root:223', [(0x10100024, 4, 0), (0x1010000c, 4, 180), (0x10100008, 4, 370)], 's1-289'),
        # s1-372: 00951dfc: the man pressed exactly 51 (+0x8b0, +0x9bb kept)
        ('gen_root', '10:gen_root:600', [(0x10106f7b, 1, 1), (0x10106e70, 4, 51)], 's1-372'),
        ('gen_c5', '10:gen_c5:532', [(0x1010097b, 1, 1), (0x10100870, 4, 51)], 's1-372'),
        ('gen_c10b', '10:gen_c10b:540', [(0x10106f7b, 1, 1), (0x10106e70, 4, 51)], 's1-372'),
        # s1-373: 00951ed5: our goal distance even and one short of his
        ('gen_root', '10:gen_root:172', [(0x10108c48, 4, 308)], 's1-373'),
        ('gen_root', '10:gen_root:522', [(0x100e792c, 4, 263)], 's1-373'),
        ('gen_root', '10:gen_root:704', [(0x100e5fa8, 4, 178)], 's1-373'),
        # s1-414: 00952524 (00952f53): base case
        ('gen_c10b', '10:gen_c10b:60', [], 's1-414'),
        # s1-481: 0095607a: +0x890 a man (the formation reads him unless own)
        ('gen_c11', '10:gen_c11:1808', [(0x1002a6c6, 2, 217), (0x100fa250, 4, 0x100e52a0)], 's1-481'),
        ('gen_c11', '10:gen_c11:1808', [(0x1002a6c6, 2, 217), (0x100fa250, 4, 0x100e6c20)], 's1-481'),
        # s2-22: spotExtrap: y pushed on to exactly 0 (the spot y moved)
        ('gen_c10c', '10:gen_c10c:200', [(0x1002ad94, 4, 186)], 's2-22'),
        ('gen_c12_neg', '10:gen_c12_neg:291', [(0x1002ad94, 4, 1075)], 's2-22'),
        # s2-28: postsOut: +0x888 bit 0 only, +0x890 clear
        ('gen_c7', '10:gen_c7:12', [(0x100e67e8, 2, 1), (0x100e67f0, 4, 0)], 's2-28'),
        ('gen_c7', '10:gen_c7:12', [(0x100e67e8, 2, 1), (0x100e67f0, 4, 0), (0x100e67e2, 2, 1089)], 's2-28'),
        ('gen_c7', '10:gen_c7:153', [(0x100feec8, 2, 1025), (0x100feed0, 4, 0)], 's2-28'),
        # s2-51: stayOn: the man exactly 180 from him
        ('gen_c5', '10:gen_c5:79', [(0x100f9a08, 4, 161)], 's2-51'),
        ('gen_c8', '10:gen_c8:184', [(0x100e7928, 4, 407)], 's2-51'),
        ('gen_c9', '10:gen_c9:500', [(0x10108c48, 4, 224)], 's2-51'),
        # s2-57: base cases
        ('gen_c5', '10:gen_c5:239', [], 's2-57'),
        ('gen_c10', '10:gen_c10:1243', [], 's2-57'),
        # s2-151: 0094c86e: the run target 300 from his point (+0x84 moved)
        ('gen_c5', '10:gen_c5:3535', [(0x10108c84, 4, 287)], 's2-151'),
        ('gen_c8', '10:gen_c8:1920', [(0x100ff384, 4, -46)], 's2-151'),
        ('gen_c10b', '10:gen_c10b:2677', [(0x10106644, 4, 355)], 's2-151'),
        # s2-154: 0094c86e: the ball heading 270 / 230 / 190 off his, +0x8d0 at the arrival less k + 1
        ('gen_root', '10:gen_root:138', [(0x100d07fc, 2, 257), (0x100faf50, 4, 21879)], 's2-154'),
        ('gen_root', '10:gen_root:339', [(0x100d07fc, 2, 455), (0x100e6830, 4, 21876)], 's2-154'),
        ('gen_c5', '10:gen_c5:194', [(0x100d07fc, 2, 325), (0x100e6830, 4, 21897)], 's2-154'),
        # s2-196: 0094d3b6: goal distance less 0xc8 one over the ball distance
        ('gen_root', '10:gen_root:400', [(0x100e5fac, 4, 871)], 's2-196'),
        ('gen_c5', '10:gen_c5:143', [(0x100e5fac, 4, 342)], 's2-196'),
        ('gen_c5', '10:gen_c5:641', [(0x100e5fa8, 4, 741)], 's2-196'),
        # s2-225: 0094d9b4: F+0x24 drawn as 2^24 (as s1-55) before 0xdb
        ('gen_c5', '10:gen_c5:407', [(0x10107164, 4, 0x1ffffff6), (0x1006d464, 4, 0x4809112)], 's2-225'),
        ('gen_c10', '10:gen_c10:116', [(0x100e6b04, 4, 0x1ffffff6), (0x1006d338, 4, 0x4809112)], 's2-225'),
        # s2-226: 0094d9b4: an odd +0x8d0 with the arrival two after it (match tick moved)
        ('gen_c10', '10:gen_c10:1829', [(0x1002a770, 4, 21878), (0x100e5fac, 4, 139)], 's2-226'),
        ('gen_c11', '10:gen_c11:1695', [(0x1002a770, 4, 21878), (0x100ff34c, 4, 128)], 's2-226'),
        ('gen_c12_tie', '10:gen_c12_tie:1839', [(0x1002a770, 4, 21878), (0x100e5fac, 4, 130)], 's2-226'),
        # s2-230: 0094df9e: his man 181 from his run target
        ('gen_c5', '10:gen_c5:659', [(0x100ff34c, 4, 1118)], 's2-230'),
        ('gen_c12_knobs', '10:gen_c12_knobs:700', [(0x100e5fac, 4, -10)], 's2-230'),
        ('gen_c12_knobs', '10:gen_c12_knobs:700', [(0x100e5fac, 4, -11)], 's2-230'),
        # s2-231: 0094df9e: base case
        ('gen_c5', '10:gen_c5:659', [], 's2-231'),
        # s2-307: 00950795: the 0x14 draw put on TEMP_A (a RANDOM word set)
        ('gen_c10', '10:gen_c10:574', [(0x1006d1e4, 4, 0xcd1dcf18)], 's2-307'),
        ('gen_c10b', '10:gen_c10b:938', [(0x1006ce9c, 4, 0xe55e0f97)], 's2-307'),
        ('gen_c12_tie', '10:gen_c12_tie:276', [(0x1006d1d8, 4, 0x4fd0627b)], 's2-307'),
        # s2-350: 00951774: speed 249 near his man
        ('gen_c10', '10:gen_c10:286', [(0x100e5fc4, 4, 249)], 's2-350'),
        ('gen_c12_knobs', '10:gen_c12_knobs:247', [(0x100e5fc4, 4, 249), (0x100e5fa8, 4, 626)], 's2-350'),
        ('gen_c12_tie', '10:gen_c12_tie:698', [(0x100e5fc4, 4, 249), (0x100e5fa8, 4, 539)], 's2-350'),
        # s2-368: 00951d2d: both goal distances equal
        ('gen_c12_neg', '10:gen_c12_neg:101', [(0x100fe68c, 4, 961)], 's2-368'),
        # s2-370: 00951dfc: speed one under 0x96 less 40 per +0xac0
        ('gen_root', '10:gen_root:602', [(0x100e5304, 4, 149), (0x100e5c59, 1, 1)], 's2-370'),
        ('gen_root', '10:gen_root:887', [(0x100ed284, 4, 149), (0x100edbd9, 1, 1)], 's2-370'),
        # s2-401: 00952524: F+0x6c even and one under the man's distance + 0x14
        ('gen_root', '10:gen_root:405', [(0x100e5fac, 4, 35)], 's2-401'),
        ('gen_root', '10:gen_root:483', [(0x100ed268, 4, 511)], 's2-401'),
        ('gen_c7', '10:gen_c7:32', [(0x100e5fac, 4, 976)], 's2-401'),
        # s2-412: 00952524: +0x54 where /10 and /11 decide the bound differently
        ('gen_c5', '10:gen_c5:857', [(0x100e5fb4, 4, 981)], 's2-412'),
        ('gen_c8', '10:gen_c8:506', [(0x100e9f74, 4, 831)], 's2-412'),
        ('gen_c8', '10:gen_c8:658', [(0x1010a5d4, 4, 850)], 's2-412'),
    ],
}

gen_c15k = _c14_gen(C15_KILLS)


def _c15_groups():
    for k in sorted(C15_KILLS):
        GROUPS[f'm4-p3c3-c15k-{k:02d}'] = (root_world(k, events=True), gen_c15k, (len(C15_KILLS[k]) + 0.5) / 2000)


_c15_groups()


# Every compare of the match version (MATCH+6) in 0094a690, keyed by the
# compare's address: (K, how). 'm' compares the word at MATCH+6 with K;
# 'm:REG' compares it with REG, which holds K; 'r:REG' compares REG, loaded
# from MATCH+6 before, with K. The gates CLI checks REG and the base at run
# time.
GATES = {
    0x94a7ae: (0xd2, 'r:di'), 0x94a7df: (0xd2, 'r:di'), 0x94a975: (0xdc, 'm'),
    0x94ab2e: (0xd1, 'm'), 0x94acd2: (0xd1, 'm'), 0x94b0b9: (0xdc, 'm'), 0x94b184: (0xd1, 'm'),
    0x94b245: (0xd1, 'm'), 0x94c299: (0xe0, 'm'), 0x94c369: (0xcc, 'm'), 0x94c820: (0xdc, 'm'),
    0x94cfce: (0xc9, 'r:ax'), 0x94cfed: (0xcc, 'r:ax'), 0x94d912: (0xdc, 'm'), 0x94dc53: (0xdb, 'm'),
    0x94dff2: (0xdb, 'm'), 0x94e208: (0xd1, 'm'), 0x94e593: (0xc9, 'm'), 0x94ec2e: (0xdb, 'm'),
    0x94edf3: (0xc9, 'm'), 0x94f23e: (0xc9, 'm'), 0x94f39e: (0xcb, 'r:ax'), 0x94f3be: (0xdb, 'r:ax'),
    0x94f569: (0xc9, 'm'), 0x94f855: (0xdb, 'm'), 0x94f894: (0xc9, 'm'), 0x94fa35: (0xcb, 'r:ax'),
    0x94fa55: (0xdb, 'r:ax'), 0x94fb50: (0xc9, 'm'), 0x94fe0c: (0xc9, 'm'), 0x94ffad: (0xcb, 'r:ax'),
    0x94ffcd: (0xdb, 'r:ax'), 0x95071b: (0xca, 'm'), 0x950771: (0xcc, 'm'), 0x950879: (0xd5, 'm:di'),
    0x95094f: (0xd5, 'm:di'), 0x950a4a: (0xd5, 'm:di'), 0x950ad4: (0xd5, 'm:di'), 0x950cd7: (0xd1, 'r:bx'),
    0x950d1c: (0xd5, 'r:bx'), 0x950d3e: (0xca, 'r:bx'), 0x950d5a: (0xd1, 'r:bx'), 0x950f49: (0xd1, 'r:bx'),
    0x951855: (0xdb, 'm'), 0x95192b: (0xd9, 'm'), 0x951a40: (0xdb, 'r:ax'), 0x951a71: (0xd2, 'r:ax'),
    0x951a9a: (0xdc, 'r:ax'), 0x951ca6: (0xc9, 'm'), 0x952090: (0xd2, 'm'), 0x952215: (0xd2, 'm'),
    0x9524ce: (0xdb, 'm'), 0x952a5a: (0xdb, 'm'), 0x9539f1: (0xd2, 'm'), 0x9542e2: (0xdb, 'm'),
    0x954e6f: (0xdb, 'm'), 0x954f08: (0xd5, 'm'), 0x95552a: (0xd1, 'm:si'), 0x955797: (0xd1, 'm:si'),
    0x95607d: (0xd9, 'm'), 0x956a09: (0xd5, 'm'), 0x95706e: (0xd1, 'm'), 0x9574ce: (0xd4, 'm'),
}


def _gate_mem(md, decoded, uc, addr):
    """The base register of a 'm' / 'm:REG' gate compare (cached)."""
    from unicorn import x86_const as X
    if addr not in decoded:
        x = next(md.disasm(bytes(uc.mem_read(addr, 16)), addr))
        decoded[addr] = (x.reg_name(x.operands[0].mem.base), x.size)
    return uc.reg_read(getattr(X, 'UC_X86_REG_' + decoded[addr][0].upper())), decoded[addr][1]


def gates(n, only=''):
    """The versions each MATCH+6 gate of 0094a690 sees on its path over the
    groups (name prefix only): the (gate, K-1 / K / K+1) pairs missing.

    P3-C11: seeing the version is not enough; it must decide something.
    Each case that reaches a gate with the version v in K-1..K+1 runs again
    with that one compare fed v+1 (what the mutant K -> K-1 computes there)
    and again with v-1 (the mutant K -> K+1). A gate 'decides down' when the
    first of these changed the case's result (calls or bytes) for some case,
    'decides up' for the second; a gate that does not decide both ways has a
    mutant the fixtures cannot kill."""
    import random
    import capstone
    from unicorn import UC_HOOK_CODE
    from unicorn import x86_const as X
    from oracle_lib import Recorder, TargetMachine
    md = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32)
    md.detail = True
    REG = {'ax': X.UC_X86_REG_AX, 'bx': X.UC_X86_REG_BX, 'di': X.UC_X86_REG_DI, 'si': X.UC_X86_REG_SI}
    seen = collections.defaultdict(set)
    reach = collections.Counter()
    by = collections.defaultdict(collections.Counter)
    decides = collections.defaultdict(set)      # gate -> {(-1 | +1, v)}: feeding v+d changed the result
    bad = []
    for group in [g for g in GROUPS if not g.startswith('m4-p3c3-real-') and g.startswith(only)]:
        world_cls, gen, weight = GROUPS[group]
        mc = TargetMachine()
        r = random.Random(f'1:{group}')
        w = world_cls(mc, r)
        rec = Recorder(w, RETURNS)
        decoded = {}
        case_seen = []
        feed = {'gate': None, 'd': 0, 'undo': None}

        def hook(uc, addr, size, _):
            k, how = GATES[addr]
            ver = mc.u16(w.match + 6)
            if how == 'm' or how.startswith('m:'):
                base, isz = _gate_mem(md, decoded, uc, addr)
                if base != w.match:
                    bad.append((addr, 'base'))
                if how.startswith('m:') and uc.reg_read(REG[how[2:]]) != k:
                    bad.append((addr, 'k'))
            else:
                isz = next(md.disasm(bytes(uc.mem_read(addr, 16)), addr)).size
                v = uc.reg_read(REG[how[2:]])
                if v != ver:
                    bad.append((addr, 'reg'))
                ver = v
            case_seen.append((addr, ver))
            if feed['gate'] == addr:
                fed = (ver + feed['d']) & 0xffff
                if how == 'm' or how.startswith('m:'):
                    uc.mem_write(w.match + 6, fed.to_bytes(2, 'little'))
                    feed['undo'] = (addr + isz, 'm', ver)
                else:
                    reg = REG[how[2:]]
                    uc.reg_write(reg, fed)
                    feed['undo'] = (addr + isz, reg, ver)

        def after(uc, addr, size, _):
            u = feed['undo']
            if u is None or u[0] != addr:
                return
            feed['undo'] = None
            if u[1] == 'm':
                uc.mem_write(w.match + 6, u[2].to_bytes(2, 'little'))
            else:
                uc.reg_write(u[1], u[2])
        for a in GATES:
            mc.uc.hook_add(UC_HOOK_CODE, hook, begin=a, end=a)
        nexts = set()
        for a in GATES:
            x = next(md.disasm(bytes(mc.uc.mem_read(a, 16)), a))
            nexts.add(a + x.size)
        for a in nexts:
            mc.uc.hook_add(UC_HOOK_CODE, after, begin=a, end=a)

        def rerun(case, calls, gate, d):
            for addr, hx in case['writes']:
                rec.put(addr, bytes.fromhex(hx))
            feed.update(gate=gate, d=d, undo=None)
            try:
                c2, _ = rec.run(calls)
            finally:
                feed.update(gate=None, d=0, undo=None)
            return c2 is None or c2['calls'] != case['calls'] or c2['changes'] != case['changes']
        # as gen_fixtures.py: n cases that ran (n = 0: the group's fixture
        # size); a faulting case counts for nothing
        target, ok = n or max(1, int(2000 * weight)), 0
        faults = 0
        while ok < target and faults <= 10 * target:     # gen_fixtures gives up there too
            calls = gen(rec, r)             # (a generator may trial-run the case first)
            case_seen.clear()
            case, _ = rec.run(calls)
            if case is None:
                faults += 1
                continue
            ok += 1
            here = list(case_seen)
            for addr, ver in here:
                seen[addr].add(ver)
                reach[addr] += 1
                by[addr][getattr(w, 'focus', '?')] += 1
            for addr in {a for a, _ in here}:
                k = GATES[addr][0]
                vs = {v for a, v in here if a == addr and k - 1 <= v <= k + 1}
                for v in vs:
                    for d in (1, -1):
                        if (d, v) in decides[addr] or (d == 1 and v == k + 1) or (d == -1 and v == k - 1):
                            continue
                        if rerun(case, calls, addr, d):
                            decides[addr].add((d, v))
    merge = os.environ.get('GATES_MERGE')        # a json file: the versions seen by earlier runs, kept
    if merge:
        old = json.load(open(merge)) if os.path.exists(merge) else {}
        for a, vs in old.items():
            seen[int(a)] |= set(vs)
        json.dump({a: sorted(v) for a, v in seen.items()}, open(merge, 'w'))
    missing = [f'{a:x}:{k + d:x}' for a, (k, _) in sorted(GATES.items()) for d in (-1, 0, 1) if k + d not in seen[a]]
    print(f'{ROOT415:08x} gates: {3 * len(GATES) - len(missing)}/{3 * len(GATES)} (gate, version) pairs, {len(GATES)} gates')
    print('  reached:', ' '.join(f'{a:x}:{reach[a]}' for a in sorted(GATES)))
    if bad:
        print('  CHECK FAILED:', sorted(set(bad))[:20])
    if missing:
        print('  missing:', ' '.join(missing))
        for a in sorted({int(x.split(':')[0], 16) for x in missing}):
            print(f'  {a:x} by', ' '.join(f'{f}:{c}' for f, c in by[a].most_common(4)))
    down = [a for a in sorted(GATES) if not any(d == 1 for d, _ in decides[a])]
    up = [a for a in sorted(GATES) if not any(d == -1 for d, _ in decides[a])]
    print(f'  decides: K-1 mutant killed at {len(GATES) - len(down)}/{len(GATES)}, '
          f'K+1 mutant killed at {len(GATES) - len(up)}/{len(GATES)}')
    print('  decides:', ' '.join(f'{a:x}:' + ','.join(f'{"+" if d > 0 else "-"}{v:x}' for d, v in sorted(decides[a]))
                                 for a in sorted(GATES)))
    if down:
        print('  not deciding (K -> K-1 survives):', ' '.join(f'{a:x}' for a in down))
    if up:
        print('  not deciding (K -> K+1 survives):', ' '.join(f'{a:x}' for a in up))


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['cover']:
        n = int(argv[1]) if len(argv) > 1 else 0
        lo, hi = (int(argv[2], 16), int(argv[3], 16)) if len(argv) > 3 else (ROOT415, 0x0094aebc)
        cover(n, lo, hi, argv[4] if len(argv) > 4 else '')
    elif argv[:1] == ['gates']:
        gates(int(argv[1]) if len(argv) > 1 else 0, argv[2] if len(argv) > 2 else '')
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])

