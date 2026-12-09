"""P3-D5 fixture groups: the rest of batch 4d on cm0304.exe 4.1.5. First the
per-player hub 00957580 (4.1.0 0094b340), ported to src/core/player-hub.js.

Worlds are real match states just before the archived 4d samples of the
hub (groups_p3d2.EvSnap4d: the event-table stand-in, history padding
zeroed). A case picks a player, moves the fields the hub branches on, on
their thresholds now and then, and reseeds the match RANDOM.

Two kinds of hub case:
- stub cases pass (PROBE, dump): the hub's five heavy callees (kick_plan,
  restart_move, chase_ball, the 4c giant, the 4c root) do not run; their
  entry writes (callee, ecx) to the dump and returns. The port does the
  same (ports-p3d5.js). These test the hub's own decisions densely.
- full cases run everything.

    groups_p3d5.py cover <fn415> [n] [prefix]   branch-direction coverage
    groups_p3d5.py samples [fn415 ...]          real samples -> m4-p3d5-real-*
    groups_p3d5.py gates [n] [prefix]           version gates: K-1 / K / K+1 seen

Functions are named by 4.1.0 address (oracle_lib.A maps them to 4.1.5).
"""
import collections
import glob
import json
import os
import random
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p2l as L                                # noqa: E402
import groups_p2l4 as L4                              # noqa: E402
import groups_p3d2 as D2                              # noqa: E402
import groups_p3c3 as C3                              # noqa: E402
import groups_p3e as E                                # noqa: E402
import groups_p3e4 as E4                              # noqa: E402

SAMPLES = L.SAMPLES
HUB, HUB410, HUB_SIZE = 0x00957580, 0x0094b340, 1942
PROBE = 0x50334435                # first argument of a stub case (ports-p3d5.js)

# 4.1.5 -> 4.1.0, size, return kind
RESEL, RESEL410, RESEL_SIZE = 0x0096c760, 0x00960000, 923
TC, TC410, TC_SIZE = 0x009712b0, 0x00964930, 4799
FNS = {
    HUB: (HUB410, HUB_SIZE, None),
    RESEL: (RESEL410, RESEL_SIZE, None),
    TC: (TC410, TC_SIZE, None),
}
RETURNS = dict(D2.RETURNS)
for _f, (_a, _n, _k) in FNS.items():
    RETURNS[_a] = _k

# the hub's heavy callees: address -> bytes of stack arguments
STUBS = {0x00933990: 4, 0x00928d20: 0, 0x00932250: 0, 0x00921510: 0, 0x0094a690: 0}
ACTION_SET = D2.ACTION_SET
TEMP_A, TEMP_B = 0x00dbf118, 0x00dbf11c
STOPS = [0x6b, 0x7d, 0x7c, 0x6e, 0x77, 0x76, 0x72, 0x70, 0x71, 0x66, 0x67, 0x68, 0x6c, 0x6d, 0x6a, 0x7a, 0x73, 0x74]


def P_(r, q):
    return r.random() < q


class HubWorld(D2.EvSnap4d):
    """EvSnap4d on the hub's samples with the code-read guard of
    groups_p3c3 (the restart mover's far jump table) and a dump."""

    def build(self):
        keep = L4.guard_code_reads
        L4.guard_code_reads = C3.guard_code_reads
        try:
            super().build()
        finally:
            L4.guard_code_reads = keep
        self.hdump = self.mc.alloc(0x40)


def hub_world(fn415, k):
    return type(f'HubWorld_{fn415:08x}_{k}', (HubWorld,), {'FN': fn415, 'K': k})


class LibHubWorld(E4.LibWorld, HubWorld):
    """HubWorld with groups_p3e4's tactic library stand-in (00968f30 runs)."""


def lib_world(fn415, k):
    return type(f'LibHubWorld_{fn415:08x}_{k}', (LibHubWorld,), {'FN': fn415, 'K': k})


class TcWorld(LibHubWorld):
    """LibHubWorld with msvcr71.dll mapped and the qsort import slot on the
    DLL's qsort (groups_p3e.SnapQsort's way): 009712b0 sorts its candidates."""

    def build(self):
        super().build()
        mc = self.mc
        crt = E.P1M.PE(E.P1M.MSVCR)
        img = crt.image()
        mc.uc.mem_map(crt.image_base, E.P1M.align(len(img)))
        mc.uc.mem_write(crt.image_base, bytes(img))
        mc.write(E.SnapQsort.QSORT_IAT, E.P1M.QSORT.to_bytes(4, 'little'))


def install_load_stub(rec):
    """In a stub case (9712b0 called with PROBE, dump after its argument)
    load_tactics (00968f30) does not run: its entry writes (00968f30, ecx)
    to the dump and returns. The port does the same (ports-p3d5.js)."""
    from unicorn import UC_HOOK_CODE
    from unicorn.x86_const import UC_X86_REG_ESP, UC_X86_REG_EIP, UC_X86_REG_ECX
    w, mc = rec.w, rec.mc
    if getattr(w, 'load_hooks', False):
        return
    w.load_hooks = True
    st = {'on': False}

    def entry(uc, addr, size, _):
        esp = uc.reg_read(UC_X86_REG_ESP)
        a2, a3 = struct.unpack('<II', bytes(uc.mem_read(esp + 8, 8)))
        st['on'] = a2 == PROBE and a3 == w.hdump

    def stub(uc, addr, size, _):
        if not st['on']:
            return
        esp = uc.reg_read(UC_X86_REG_ESP)
        ret = int.from_bytes(uc.mem_read(esp, 4), 'little')
        if not TC <= ret < TC + TC_SIZE:
            return                       # 0096c760's own call runs
        uc.mem_write(w.hdump, struct.pack('<II', addr, uc.reg_read(UC_X86_REG_ECX)))
        rec.dirty.add(w.hdump >> 12)
        rec.dirty.add((w.hdump + 7) >> 12)
        uc.reg_write(UC_X86_REG_ESP, esp + 8)
        uc.reg_write(UC_X86_REG_EIP, ret)
    mc.uc.hook_add(UC_HOOK_CODE, entry, begin=TC, end=TC)
    mc.uc.hook_add(UC_HOOK_CODE, stub, begin=0x00968f30, end=0x00968f30)


RATE_TAG = 0x52415445             # second argument of a 0096c760 rating-stub case
RATING = 0x008f9510              # the selection rating
RATE_SITES_TC = (0x00971c81,)    # 9712b0's call that picks the best reserve for a place
RATE_SITES_RS = (0x0096c8c9, 0x0096c8e1)   # 0096c760's lowest-rated search


def install_rate_stub(rec):
    """Rating-stub cases: 9712b0 called with (arg, PROBE, dump, 1), or
    0096c760 with (PROBE, RATE_TAG). The rating calls at the sites above
    return the man's word +0xbfc instead of running, so the generator can
    put two men one apart. The port does the same (ports-p3d5.js)."""
    from unicorn import UC_HOOK_CODE
    from unicorn.x86_const import UC_X86_REG_ESP, UC_X86_REG_EIP, UC_X86_REG_ECX, UC_X86_REG_EAX
    w, mc = rec.w, rec.mc
    if getattr(w, 'rate_hooks', False):
        return
    w.rate_hooks = True
    st = {'tc': False, 'rs': False}

    def args(uc, n):
        esp = uc.reg_read(UC_X86_REG_ESP)
        return struct.unpack('<' + 'I' * n, bytes(uc.mem_read(esp + 4, 4 * n)))

    def tc_entry(uc, addr, size, _):
        a = args(uc, 4)
        st['tc'] = a[1] == PROBE and a[2] == w.hdump and a[3] == 1

    def rs_entry(uc, addr, size, _):
        a = args(uc, 2)
        st['rs'] = a[0] == PROBE and a[1] == RATE_TAG

    def stub(uc, addr, size, _):
        esp = uc.reg_read(UC_X86_REG_ESP)
        ret = int.from_bytes(uc.mem_read(esp, 4), 'little')
        if not ((st['tc'] and ret in RATE_SITES_TC) or (st['rs'] and ret in RATE_SITES_RS)):
            return
        p = uc.reg_read(UC_X86_REG_ECX)
        uc.reg_write(UC_X86_REG_EAX, int.from_bytes(uc.mem_read(p + 0xbfc, 4), 'little'))
        uc.reg_write(UC_X86_REG_ESP, esp + 4 + 0x20)
        uc.reg_write(UC_X86_REG_EIP, ret)
    mc.uc.hook_add(UC_HOOK_CODE, tc_entry, begin=TC, end=TC)
    mc.uc.hook_add(UC_HOOK_CODE, rs_entry, begin=RESEL, end=RESEL)
    mc.uc.hook_add(UC_HOOK_CODE, stub, begin=RATING, end=RATING)


def rate_values(rec, r2, men):
    """Words +0xbfc of men from a few neighbours, so that some differ by one
    (the even one first or second)."""
    base = 2 * r2.randint(5, 9)
    for q in men:
        if not q:
            continue
        rec.i32(q + 0xbfc, base + r2.choice([0, 1, 1, 2, 3]))


def tc_world(fn415, k):
    return type(f'TcWorld_{fn415:08x}_{k}', (TcWorld,), {'FN': fn415, 'K': k})


def install_stubs(rec):
    from unicorn import UC_HOOK_CODE
    from unicorn.x86_const import UC_X86_REG_ESP, UC_X86_REG_EIP, UC_X86_REG_ECX
    w, mc = rec.w, rec.mc
    if getattr(w, 'stub_hooks', False):
        return
    w.stub_hooks = True
    st = {'on': False}

    def entry(uc, addr, size, _):
        esp = uc.reg_read(UC_X86_REG_ESP)
        a1, a2 = struct.unpack('<II', bytes(uc.mem_read(esp + 4, 8)))
        st['on'] = a1 == PROBE and a2 == w.hdump

    def stub(uc, addr, size, _):
        if not st['on']:
            return
        st['on'] = False
        esp = uc.reg_read(UC_X86_REG_ESP)
        n = STUBS[addr]
        uc.mem_write(w.hdump, struct.pack('<II', addr, uc.reg_read(UC_X86_REG_ECX)))
        if n:
            # kick_plan's argument goes after them
            uc.mem_write(w.hdump + 8, bytes(uc.mem_read(esp + 4, 4)))
        rec.dirty.add(w.hdump >> 12)
        rec.dirty.add((w.hdump + 11) >> 12)
        ret = int.from_bytes(uc.mem_read(esp, 4), 'little')
        uc.reg_write(UC_X86_REG_ESP, esp + 4 + n)
        uc.reg_write(UC_X86_REG_EIP, ret)
    mc.uc.hook_add(UC_HOOK_CODE, entry, begin=HUB, end=HUB)
    for a in STUBS:
        mc.uc.hook_add(UC_HOOK_CODE, stub, begin=a, end=a)


# -- field movers ------------------------------------------------------------------

def others(w, p):
    return [q for q in w.players if q != p]


def mates(w, mc, p):
    return [q for q in w.players if q != p and mc.u32(q + 0x6c) == mc.u32(p + 0x6c)]


def foes(w, mc, p):
    return [q for q in w.players if mc.u32(q + 0x6c) != mc.u32(p + 0x6c)]


def near(rec, r, q, x, y, d):
    """q at about distance d (one off now and then) from (x, y)."""
    import math
    a = r.uniform(0, 2 * math.pi)
    dd = d + r.choice([-1, 0, 0, 1, 2, -2])
    rec.i32(q + 0x48, int(round(x + dd * math.cos(a))))
    rec.i32(q + 0x4c, int(round(y + dd * math.sin(a))))


def f_gate(rec, r, p):
    m = rec.w.match
    rec.i16(m + 6, r.choice([0xdc, 0xdd, 0xde, 0xdd, 0xd0, 0xe5]))
    for o in (0x423e8, 0x423ec):
        if P_(r, 0.4):
            rec.i32(m + o, 0)
        elif P_(r, 0.3):
            # a cell whose low byte is set (a misread one byte off sees it)
            rec.i32(m + o, (rec.mc.u32(m + o) | 1) if rec.mc.u32(m + o) else r.choice([1, 0x101, 0x01000001]))


def f_onball(rec, r, p):
    mc, m = rec.mc, rec.w.match
    rec.i8(p + 0x8a1, 1)
    if P_(r, 0.2):
        rec.i32(p + 0x8f4, r.choice([0x1c3, 0x1c2, 0x1c4]))
    rec.i8(p + 0x9cc, r.choice([0, 0, 1]))
    now = mc.i32(m + 0xb0)
    rec.i32(p + 0x9c8, now + r.choice([-1, 0, 1, 5, -20, 100]))
    if P_(r, 0.3):
        rec.i32(p + 0x9bc, r.choice([0, 50, -0x80000000, 0x7fffffff, r.randint(-500, 500)]))


def f_watch(rec, r, p):
    """+0x890 set: a man other than the watch target (+0xac4 kept by +0xaa0),
    the draws, the mate's flags, the distance to him."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    q = r.choice(others(w, p))
    rec.i32(p + 0x890, q)
    rec.i8(p + 0xaa0, 1)
    rec.i32(p + 0xac4, q if P_(r, 0.15) else r.choice([0] + others(w, p)))
    if P_(r, 0.4):
        rec.i32(p + 0xb90, r.choice([-5, -4, -6, 0, 1]))
        rec.i32(p + 0xbf4, r.choice([-2, -1, -3, 0, 1]))
    if P_(r, 0.5):
        rec.i32(q + 0x4c, mc.i32(q + 0x84) + r.choice([-1, 0, 1, -50, 50]))
    if P_(r, 0.3):
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) ^ 0x4000)
    rec.i8(p + 0xaa7, r.choice([0, 0, 1]))
    if P_(r, 0.3):
        rec.i32(q + 0x890, p)
    rec.i16(p + 0x898, r.choice([0, 1, 1, 9, 0x41, 2, 4, 6, 8, 0x10, 0x20, 0x38, 0x3e, r.getrandbits(16)]))
    rec.i16(q + 0x882, r.choice([0, 2, 4, 6, 0x40, 0x140, 0x46, 0x746, r.getrandbits(16)]))
    t = mc.u32(p + 0x6c)
    rec.i32(t + 0x59c, r.choice([q, q, 0, p]))
    if P_(r, 0.7):
        near(rec, r, q, mc.i32(p + 0x48), mc.i32(p + 0x4c), r.choice([0x32, 100, 0x96, 0x31, 0x63, 0x95, 20, 120, 200]))
    if P_(r, 0.4):
        f_box(rec, r, p)
    if P_(r, 0.4):
        f_inbox(rec, r, p)


def f_box(rec, r, p):
    """distance_between(MATCH +0x6d0 / +0x6d4, (+0x80, +0x78 or 0)) on 400;
    the ball in or out of the box."""
    mc, m = rec.mc, rec.w.match
    y = 0 if mc.u8(p + 0x5b) else mc.i32(p + 0x78)
    if P_(r, 0.3):
        rec.i8(p + 0x5b, mc.u8(p + 0x5b) ^ 1)
        y = 0 if mc.u8(p + 0x5b) else mc.i32(p + 0x78)
    d = r.choice([400, 401, 399, 402, 300, 600])
    import math
    a = r.uniform(0, 2 * math.pi)
    rec.i32(m + 0x6d0, int(round(mc.i32(p + 0x80) + d * math.cos(a))))
    rec.i32(m + 0x6d4, int(round(y + d * math.sin(a))))


def f_claim(rec, r, p):
    """team +0x59c = p: the distance to the run target decides."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    t = mc.u32(p + 0x6c)
    rec.i32(t + 0x59c, p)
    rec.i8(p + 0xaa7, r.choice([0, 0, 1]))
    rec.i8(p + 0xa95, r.choice([0, 1, 1]))
    import math
    a = r.uniform(0, 2 * math.pi)
    d = r.choice([0x32, 100, 0x96, 0x31, 0x63, 0x95, 0x33, 0x65, 0x97, 20, 300])
    rec.i32(p + 0xa98, int(round(mc.i32(p + 0x48) + d * math.cos(a))))
    rec.i32(p + 0xa9c, int(round(mc.i32(p + 0x4c) + d * math.sin(a))))
    if P_(r, 0.5):
        f_box(rec, r, p)
    if P_(r, 0.4):
        f_inbox(rec, r, p)


def f_restart(rec, r, p):
    mc, m = rec.mc, rec.w.match
    v = mc.u32(m + 0x6c8)
    v ^= r.choice([0x200, 0x200, 0x1000, 0x400, 0x2000, 0x4000, 0x10000, 0x20000, 0, 1, 1])
    if P_(r, 0.5):
        v = (v & ~0x20200) | r.choice([0, 0x200, 0x20000, 0x20200])
    rec.i32(m + 0x6c8, v)
    if P_(r, 0.4):
        rec.i32(m + 0x5ec4, r.choice([0, 1, 2, 3, 4, 5, 6, 9, 10, 15]))


def f_tail1(rec, r, p):
    """MATCH +0x1fc / +0x1f8 / (+0x158)->team: the early clear."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    rec.i8(m + 0x1fc, r.choice([0, 1, 1]))
    rec.i32(m + 0x1f8, r.choice([0, 0, 1, 0x01000000, 0x100]))
    if P_(r, 0.3):
        rec.i8(m + 0x1f7, r.choice([1, 0x80]))
    rec.i32(m + 0x158, r.choice(w.players))


def f_start(rec, r, p):
    mc, m = rec.mc, rec.w.match
    v = (mc.u32(m + 0x6c8) | 0x20000) ^ r.choice([0, 0, 1])
    if P_(r, 0.3):
        v &= ~0x20000
    rec.i32(m + 0x6c8, v & ~0x200 if P_(r, 0.7) else v | 0x200)
    rec.i8(p + 0x8a2, r.choice([0, 0, 0, 1]))


def ball(mc, m):
    return mc.u32(m + 0x68)


def f_loose(rec, r, p):
    """The chase test at 00957900: ball +8 against +0x3f20, its kind +0x3f10,
    MATCH +0x42408 / +0xc0 / +0x42420, the nearest-man cell."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    rec.i32(m + 0x6c8, (mc.u32(m + 0x6c8) | 0x20000) & ~0x200 if P_(r, 0.9) else mc.u32(m + 0x6c8) | 0x20000)
    rec.i8(p + 0x8a2, 0)
    E_ = ball(mc, m)
    b8 = mc.i32(E_ + 8)
    rec.i32(E_ + 0x3f20, b8 + r.choice([-1, 0, 1, -10]))
    rec.i32(E_ + 0x3f10, r.choice([0x75, 0x76, 0x76, 0x74, 0x77, 0]))
    rec.i32(m + 0x42408, r.choice([0, 0] + w.players))
    e4 = mc.i32(E_ + 4)
    rec.i32(m + 0xc0, e4 + r.choice([-1, 0, 1, 50]))
    rec.i32(m + 0x42420, r.choice([0] + w.players + mates(w, mc, p)))
    side = mc.i8(p + 0x74)
    rec.i32(m + 0x423f0 + 4 * side, r.choice([0, p, p, r.choice(w.players)]))


def f_bac(rec, r, p):
    """TEMP_A (+0xb8c + 2) and rollBac on 10; the second chase test."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    rec.i32(p + 0xb8c, r.choice([-2, -1, 0, 1, 2, 5, 50]))
    rec.i32(p + 0xbac, r.choice([-12, -11, -10, -9, -2, -1, 0, 5, 20, 100]))
    rec.i32(p + 0xbcc, r.choice([0, 1, 200, 1000]))
    E_ = ball(mc, m)
    if P_(r, 0.5):
        rec.i32(E_ + 0x3f20, mc.i32(E_ + 8) + r.choice([-1, 0, 1]))
    rec.i16(p + 0x882, r.choice([0, 0x40, 0x140, 0x41, 0x141, 1, 0x100, r.getrandbits(16)]))
    rec.i32(m + 0x42410, r.choice([0, p, p] + mates(w, mc, p) + foes(w, mc, p)[:2]))
    rec.i32(m + 0x42408, r.choice([0, 0, r.choice(w.players)]))
    rec.i32(m + 0x118, r.choice(STOPS + [0x6a, 0x6a, 0x6b, 0x7e, 0x75, 0x73, 0, 0x60]))
    side = mc.i8(p + 0x74)
    rec.i32(m + 0x423f0 + 4 * side, r.choice([0, p, r.choice(w.players)]))


def f_facing(rec, r, p):
    """TEMP_A and TEMP_B 0: the facing test on the ball (+0x30, +0x34)."""
    mc, m = rec.mc, rec.w.match
    rec.i32(p + 0xb8c, -2)
    rec.i32(p + 0xbac, r.choice([-20, -2]))
    rec.i32(p + 0xbcc, r.choice([0, 1000]))
    E_ = ball(mc, m)
    import math
    a = r.uniform(0, 2 * math.pi)
    d = r.choice([10, 50, 100, 300])
    rec.i32(E_ + 0x30, int(mc.i32(p + 0x48) + d * math.cos(a)))
    rec.i32(E_ + 0x34, int(mc.i32(p + 0x4c) + d * math.sin(a)))
    if P_(r, 0.5):
        rec.i16(p + 0x50, r.randint(0, 359))
    elif P_(r, 0.7):
        # the ball straight along an axis, the heading 37 / 38 / 39 off it
        d = r.choice([50, 100, 300])
        ax_ = r.choice([(0, d), (0, -d), (d, 0), (-d, 0)])
        rec.i32(E_ + 0x30, mc.i32(p + 0x48) + ax_[0])
        rec.i32(E_ + 0x34, mc.i32(p + 0x4c) + ax_[1])
        rec.i16(p + 0x50, (r.choice([0, 90, 180, 270]) + r.choice([37, 38, 39, -37, -38, -39])) % 360)


def f_spot(rec, r, p):
    """MATCH +0x118 0x6a: the spot +0x11c / +0x120 on its bounds; +0x128 / 3
    on 100; the distance to it."""
    mc, m = rec.mc, rec.w.match
    rec.i32(m + 0x118, r.choice([0x6a, 0x6a, 0x6b]))
    W_, H_ = mc.i32(p + 0x7c), mc.i32(p + 0x78)
    rec.i32(m + 0x11c, r.choice([-0x1f, -0x1e, -0x1d, W_ + 0x1e, W_ + 0x1f, W_ + 0x1d, r.randint(0, max(1, W_))]))
    rec.i32(m + 0x120, r.choice([-0x1f, -0x1e, -0x1d, H_ + 0x1e, H_ + 0x1f, H_ + 0x1d, r.randint(0, max(1, H_))]))
    rec.i32(m + 0x128, r.choice([297, 298, 299, 300, 301, 302, 303, 0, -300, 600, 900]))
    if P_(r, 0.5):
        x, y = mc.i32(m + 0x11c), mc.i32(m + 0x120)
        lim = max(100, int(mc.i32(m + 0x128) / 3))
        near(rec, r, p, x, y, lim)


def f_far(rec, r, p):
    """The last chase test (00957b6a): near the far end, +0x9b8, +0x423f8,
    the keeper cell against +0x42420, the ball's bounce ticks."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    own = mc.i32(p + 0x78)
    rec.i32(p + 0x4c, r.choice([299, 300, 301, own - 299, own - 300, own - 301, r.randint(0, max(1, own))]))
    rec.i8(p + 0x9b8, r.choice([4, 5, 3, 0, -1, 6]))
    rec.i32(m + 0x423f8, r.choice([0, 0, 0, r.choice(w.players)]))
    side = mc.i8(p + 0x74)
    keeper = mc.u32(m + 4 * (0x108fb - side))
    rec.i32(m + 0x42420, r.choice([keeper, keeper, 0, p] + w.players[:3]))
    rec.i32(m + 0x42410, r.choice([0, 0, r.choice(w.players)]))
    E_ = ball(mc, m)
    now = mc.i32(m + 0xb0)
    e4 = mc.i32(E_ + 4)
    rec.i32(E_ + 0x3ef8, r.choice([e4 - 1, e4, e4 + 1, now - 1, now, now + 1]))
    if P_(r, 0.4):
        rec.i32(m + 0x128, r.choice([299, 300, 302, 303]))


def f_mark(rec, r, p):
    """The marking count at the end: +0x8cc a marking order, the mark +0x8de
    within 0x28 on the player's side (+0x5b), +0xac0."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    rec.i32(p + 0x8cc, r.choice(ACTION_SET + [0x196, 0x19b, 0]))
    opp = mc.u32(p + 0x70)
    n = mc.u8(opp + 0x528)
    if n:
        j = r.randrange(n)
        rec.i8(p + 0x8de, j)
        q = mc.u32(opp + 0x4cc + 4 * j)
        if q:
            rec.i32(q + 0x4c, mc.i32(p + 0x4c) + r.choice([-0x29, -0x28, -0x27, 0x27, 0x28, 0x29, 0, 100, -100]))
            rec.i32(q + 0xac0, r.choice([0, 0, 1, -1, 5]))
    rec.i8(p + 0x5b, r.choice([0, 1]))
    rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) ^ (0x200 if P_(r, 0.5) else 0) ^ (1 if P_(r, 0.3) else 0))


def f_off(rec, r, p):
    rec.i8(p + 0x934, r.choice([1, 1, 0x80]))


def ball_point(mc, m, t):
    """The ball's path point at tick t (no ball player): (x, y)."""
    b = ball(mc, m)
    first, last = mc.i32(b + 4), mc.i32(b + 8)
    at = min(max(t, first), last) if first <= last else first
    e = b + 0x58 + 16 * (at - first)
    return mc.i32(e), mc.i32(e + 4)


def f_inbox(rec, r, p):
    """The ball in p's box (0095a9f0) on its edges: a ball player in action
    0x1c2 puts the ball at MATCH +0x6e0 / +0x6e4."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    h = r.choice([q for q in w.players if q != p] or w.players)
    rec.i32(m + 0x423f8, h)
    rec.i32(h + 0x8f4, 0x1c2)
    b = ball(mc, m)
    low = (mc.i32(m + 0x5ebc) == mc.i32(p + 0x6c))
    if P_(r, 0.3):
        rec.i32(m + 0x5ebc, mc.i32(p + 0x6c) if not low else mc.i32(p + 0x70))
        low = not low
    cx = mc.i32(b + 0x28)
    rec.i32(m + 0x6e0, cx + r.choice([0, 0xdb, -0xdb, 0xdc, -0xdc, 50]))
    y = r.choice([0xb3, 0xb4, 0xb5, 10]) if low else mc.i32(b + 0x20) - 0xb4 + r.choice([0, 1, 2, 50])
    rec.i32(m + 0x6e4, y)


def f_path(rec, r, p):
    """Through to the loose-ball tests: no restart under way (+0x6c8 0x200
    set, 0x1400 and the query flags clear), not on the ball, no early clear."""
    mc, m = rec.mc, rec.w.match
    v = (mc.u32(m + 0x6c8) | 0x20200) & ~(0x1400 | 0x2000 | 0x4000 | 0x10000)
    rec.i32(m + 0x6c8, v)
    rec.i32(m + 0x5ec4, 0)
    rec.i32(m + 0x423f8, 0)
    rec.i8(p + 0x8a1, 0)
    rec.i8(p + 0x8a2, 0)
    rec.i8(p + 0x934, 0)
    rec.i8(m + 0x1fc, 0)
    E_ = ball(mc, m)
    if P_(r, 0.7):
        rec.i32(E_ + 0x3f10, 0)       # the first chase test fails


FEET = 0x00dbf120              # ball-at-feet offsets: (x, y) per degree, 0x3c bytes each


def feet(mc, p):
    o = FEET + 0x3c * (mc.i16(p + 0x50) % 0x10000 if mc.i16(p + 0x50) >= 0 else 0)
    return mc.i32(o), mc.i32(o + 4)


def put_ball_point(rec, t, x, y):
    """Write the ball's path point at tick t (no ball player)."""
    mc, m = rec.mc, rec.w.match
    b = ball(mc, m)
    first, last = mc.i32(b + 4), mc.i32(b + 8)
    at = min(max(t, first), last) if first <= last else first
    e = b + 0x58 + 16 * (at - first)
    rec.i32(e, x)
    rec.i32(e + 4, y)


def lim_edge(rec, r):
    """MATCH +0x128 around 300 (+0x128 / 3 against 100); the limit."""
    mc, m = rec.mc, rec.w.match
    rec.i32(m + 0x128, r.choice([297, 299, 300, 302, 303, 303, 303, 306, 600]))
    return max(100, int(mc.i32(m + 0x128) / 3))


def exact_target(rec, r, p, lim):
    """A point at exactly lim - 1, lim or lim + 1 from p's feet (distance
    008c63b0 with the feet flag), straight along x."""
    mc = rec.mc
    fx, fy = feet(mc, p)
    L = lim + r.choice([-1, -1, 0, 0, 1])
    return mc.i32(p + 0x48) + fx + L * r.choice([1, -1]), mc.i32(p + 0x4c) + fy


def neighbours(rec, r, *offs):
    """Bytes next to pointer cells nonzero: a read one byte off sees them."""
    m = rec.w.match
    for o in offs:
        if P_(r, 0.4):
            rec.i8(m + o - 1, r.choice([1, 0x80]))
            rec.i8(m + o + 4, r.choice([1, 0x40]))


def f_c7a(rec, r, p):
    """To 00957a90: +0x42410 a man of p's side (p himself with TEMP_A on 2),
    +0x42408 clear, +0x882 bit 0 clear, a restart kind that stops play; the
    spot or the ball's point on its bounds."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    f_path(rec, r, p)
    g = r.choice([p, p] + mates(w, mc, p))
    rec.i32(m + 0x42410, g)
    rec.i32(m + 0x42408, 0 if P_(r, 0.85) else r.choice(w.players))
    rec.i16(p + 0x882, mc.u16(p + 0x882) & ~1 if P_(r, 0.85) else mc.u16(p + 0x882) | 1)
    # +0xb8c on 1 or 2: TEMP_A lands on 2 and 3 often (the > 2 test)
    rec.i32(p + 0xb8c, r.choice([0, 1, 1, 2, 2, 3, 50]))
    side = mc.i8(p + 0x74)
    rec.i32(m + 0x423f0 + 4 * side, r.choice([0, p, p, r.choice(w.players)]))
    rec.i32(m + 0x118, r.choice([0x6a, 0x6a, 0x6b, 0x7d, 0x66, 0x73, 0x74, 0x75, 0x60]))
    if mc.i32(m + 0x118) == 0x6a or P_(r, 0.5):
        f_spot(rec, r, p)
        rec.i32(m + 0x118, mc.i32(m + 0x118))
    else:
        rec.i32(m + 0x128, r.choice([297, 299, 300, 302, 303, 900]))
    neighbours(rec, r, 0x42408)
    if P_(r, 0.5):
        lim = lim_edge(rec, r)
        x, y = exact_target(rec, r, p, lim)
        if P_(r, 0.4):
            if P_(r, 0.5):
                # an even bound (the worlds' pitch sizes are odd)
                rec.i32(p + 0x7c, mc.i32(p + 0x7c) ^ 1)
                rec.i32(p + 0x78, mc.i32(p + 0x78) ^ 1)
            W_, H_ = mc.i32(p + 0x7c), mc.i32(p + 0x78)
            x = r.choice([-0x1e, -0x1f, W_ + 0x1e, W_ + 0x1f, x])
            y = r.choice([-0x1e, -0x1f, H_ + 0x1e, H_ + 0x1f, y]) if P_(r, 0.5) else y
            rec.i32(m + 0x423f0 + 4 * mc.i8(p + 0x74), p)        # in bounds he goes
        if mc.i32(m + 0x118) == 0x6a:
            rec.i32(m + 0x11c, x)
            rec.i32(m + 0x120, y)
        else:
            put_ball_point(rec, mc.i32(m + 0xd0), x, y)
        if P_(r, 0.5):
            rec.i32(m + 0x423f0 + 4 * mc.i8(p + 0x74), 0x7fff0000)   # not p: the distance decides


def f_c7b(rec, r, p):
    """To 00957b6a with the far tests on their edges."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    f_path(rec, r, p)
    f_far(rec, r, p)
    if P_(r, 0.5):
        rec.i32(m + 0x42410, 0)
    rec.i32(m + 0x423f8, 0 if P_(r, 0.9) else r.choice(w.players))
    if P_(r, 0.5):
        rec.i8(p + 0x9b8, r.choice([0, 4]))
        own = mc.i32(p + 0x78)
        sidey = r.choice([250, own - 250, 100, own - 100])
        rec.i32(p + 0x4c, sidey)
    if P_(r, 0.5):
        # the player near the ball's point now: the distance on +0x128 / 3
        rec.i32(m + 0x128, r.choice([297, 299, 300, 302, 303, 600]))
        lim = max(100, int(mc.i32(m + 0x128) / 3))
        x, y = ball_point(mc, m, mc.i32(m + 0xd0))
        near(rec, r, p, x, y, lim + r.choice([-3, -1, 0, 1, 3, -40]))
    elif P_(r, 0.6):
        # p on the far-end bound (or near it), the ball's point at exactly
        # the limit from his feet; the other far tests hold
        side = mc.i8(p + 0x74)
        rec.i32(m + 0x423f8, 0)
        rec.i32(m + 0x42410, 0)
        rec.i32(m + 0x42420, mc.u32(m + 4 * (0x108fb - side)))
        own = mc.i32(p + 0x78)
        rec.i32(p + 0x4c, r.choice([299, 300, 301, own - 299, own - 300, own - 301, 150, own - 150]))
        rec.i8(p + 0x9b8, r.choice([4, 5, 5, 6]))
        lim = lim_edge(rec, r)
        x, y = exact_target(rec, r, p, lim)
        put_ball_point(rec, mc.i32(m + 0xd0), x, y)
    neighbours(rec, r, 0x42410)


def f_bac2(rec, r, p):
    """rollBac above 10 into the second chase test: +0x882 0x40 | 0x100,
    +0x42410 of p's side, +0x42408, the state code +0x118 in the set."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    f_path(rec, r, p)
    if P_(r, 0.8):
        # the third draw below 12: 11 one time in twelve (rollBac on 10 / 11)
        # (+0xbac 8 / 9: rollBac lands on 10 one time in 10 / 11)
        rec.i32(p + 0xbcc, 0)
        rec.i32(p + 0xbac, r.choice([8, 9, 10]))
    else:
        rec.i32(p + 0xbac, r.choice([20, 50, 100]))
        rec.i32(p + 0xbcc, r.choice([0, 1000]))
    neighbours(rec, r, 0x42408, 0x42408, 0x42410)
    E_ = ball(mc, m)
    rec.i32(E_ + 0x3f20, mc.i32(E_ + 8) - r.choice([1, 1, 0]))
    if P_(r, 0.5):
        rec.i16(p + 0x882, (mc.u16(p + 0x882) | 0x140) & ~1)
    else:
        # nothing after this test chases (bit 0 skips the spot test,
        # +0x9b8 the far one): only the b > 10 test decides
        rec.i16(p + 0x882, mc.u16(p + 0x882) | 0x141)
        rec.i8(p + 0x9b8, 5)
    rec.i32(m + 0x42410, r.choice([p, p] + mates(w, mc, p)))
    rec.i32(m + 0x42408, 0 if P_(r, 0.85) else r.choice(w.players))
    rec.i32(m + 0x118, r.choice([0x6b, 0x7d, 0x7c, 0x6e, 0x74, 0x6d, 0x6a, 0x60]))
    side = mc.i8(p + 0x74)
    rec.i32(m + 0x423f0 + 4 * side, r.choice([0, p, p, r.choice(w.players)]))


def f_loose2(rec, r, p):
    """The first chase test with every term but one true."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    f_path(rec, r, p)
    E_ = ball(mc, m)
    rec.i32(E_ + 0x3f20, mc.i32(E_ + 8) - 1)
    rec.i32(E_ + 0x3f10, r.choice([0x75, 0x76]))
    opp = mc.u32(p + 0x70)
    rec.i32(m + 0x42408, r.choice([0, 0] + w.players))
    rec.i32(m + 0xc0, mc.i32(E_ + 4) + r.choice([0, 1, 5, -1]))
    rec.i32(m + 0x42420, r.choice([0] + mates(w, mc, p) + [p, p]))
    side = mc.i8(p + 0x74)
    rec.i32(m + 0x423f0 + 4 * side, r.choice([0, p, p, r.choice(w.players)]))


def f_bound(rec, r, p):
    """The restart spot on the far bound +0x7c / +0x78 + 0x1e (made even)
    or one past it, the player the side's nearest man (so in bounds he goes)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    f_path(rec, r, p)
    rec.i32(m + 0x42410, r.choice(mates(w, mc, p) or [p]))
    rec.i32(m + 0x42408, 0)
    rec.i16(p + 0x882, mc.u16(p + 0x882) & ~1)
    rec.i32(p + 0xb8c, 50)
    rec.i32(m + 0x118, 0x6a)
    rec.i32(p + 0x7c, mc.i32(p + 0x7c) & ~1)
    rec.i32(p + 0x78, mc.i32(p + 0x78) & ~1)
    W_, H_ = mc.i32(p + 0x7c), mc.i32(p + 0x78)
    x, y = r.randint(0, W_), r.randint(0, H_)
    if P_(r, 0.5):
        x = W_ + r.choice([0x1e, 0x1f, 0x1f, 0x20])
    else:
        y = H_ + r.choice([0x1e, 0x1f, 0x1f, 0x20])
    rec.i32(m + 0x11c, x)
    rec.i32(m + 0x120, y)
    rec.i32(m + 0x423f0 + 4 * mc.i8(p + 0x74), p)


def f_far2(rec, r, p):
    """Straight to the last chase test (00957b6a) with its two ways of
    passing varied: the keeper cell against +0x42420 with +0x42410 clear (or
    its neighbour bytes set), else the bounce ticks and +0x42420 not p; the
    ball's point on the limit."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    f_path(rec, r, p)
    rec.i32(p + 0xb8c, 50)
    rec.i32(m + 0x42408, 0)
    rec.i32(m + 0x42410, r.choice([0, 0, 0] + foes(w, mc, p)[:2]))
    if P_(r, 0.4):
        rec.i8(m + 0x42414, r.choice([1, 0x80]))
        rec.i8(m + 0x4240f, r.choice([1, 0x80]))
    rec.i8(p + 0x9b8, r.choice([0, 3, 4, 4, 5]))
    side = mc.i8(p + 0x74)
    keeper = mc.u32(m + 4 * (0x108fb - side))
    rec.i32(m + 0x42420, r.choice([keeper, keeper, p, p, 0] + mates(w, mc, p)[:2]))
    E_ = ball(mc, m)
    now = mc.i32(m + 0xb0)
    if P_(r, 0.6):
        rec.i32(E_ + 4, now - r.choice([2, 5, 10]))
    e4 = mc.i32(E_ + 4)
    rec.i32(E_ + 0x3ef8, r.choice([e4, e4 + 1, e4 + 1, now - 1, now - 1, now]))
    own = mc.i32(p + 0x78)
    rec.i32(p + 0x4c, r.choice([100, own - 100]))
    lim = lim_edge(rec, r)
    x, y = exact_target(rec, r, p, lim)
    put_ball_point(rec, mc.i32(m + 0xd0), x, y)


def f_facing2(rec, r, p):
    """The facing test on its edge with everything after it set to chase
    (the far tests hold, the ball's point within the limit)."""
    mc, m = rec.mc, rec.w.match
    f_path(rec, r, p)
    rec.i32(m + 0x42410, 0)
    f_facing(rec, r, p)
    side = mc.i8(p + 0x74)
    rec.i32(m + 0x423f8, 0)
    rec.i32(m + 0x42420, mc.u32(m + 4 * (0x108fb - side)))
    rec.i8(p + 0x9b8, 0)
    own = mc.i32(p + 0x78)
    rec.i32(p + 0x4c, r.choice([100, own - 100, 299, 300, 301, own - 299, own - 300, own - 301]))
    fx, fy = feet(mc, p)
    put_ball_point(rec, mc.i32(m + 0xd0), mc.i32(p + 0x48) + fx + 20, mc.i32(p + 0x4c) + fy)


def f_head(rec, r, p):
    """Fields the hub overwrites at once (+0x8df, +0x30) and their
    neighbours not at their usual values."""
    rec.i8(p + 0x8df, r.choice([0, 1, 5]))
    rec.i8(p + 0x8e0, r.choice([0, 1, 5]))
    rec.i32(p + 0x30, r.choice([1, -1, 0x01000000, 0x100]))
    rec.i8(p + 0x2f, r.choice([0, 1, 0x80]))


MOVERS = [(f_gate, 0.1), (f_onball, 0.2), (f_watch, 0.35), (f_claim, 0.3), (f_restart, 0.3),
          (f_tail1, 0.25), (f_start, 0.2), (f_loose, 0.35), (f_bac, 0.4), (f_facing, 0.1),
          (f_spot, 0.25), (f_far, 0.3), (f_mark, 0.4), (f_off, 0.04), (f_head, 0.3)]
# weights pinned: the bac2 and c7a paths carry the b / TEMP_A edge kills
PATHS = [f_c7a, f_c7a, f_c7b, f_bac2, f_bac2, f_bac2, f_loose2, f_facing2, f_facing2, f_bound, f_far2, f_far2]


def gen_hub(stub):
    def gen(rec, r):
        w = rec.w
        p = w.call['ecx'] if P_(r, 0.5) else r.choice(w.players)
        for f, q in MOVERS:
            # full cases leave the man on the ball as the match has him:
            # kick_plan on a moved one reads its angle table out of range
            if (stub or f is not f_onball) and P_(r, q):
                f(rec, r, p)
        if P_(r, 0.5):
            r.choice(PATHS)(rec, r, p)
            if P_(r, 0.4):
                f_mark(rec, r, p)
        D2.mask_all(rec)
        if stub:
            install_stubs(rec)
            call = (HUB410, p, [PROBE, w.hdump])
        else:
            call = (HUB410, p, [])
        return D2.draws(rec, r, call, 2)
    return gen


# -- 0096c760 reselect ------------------------------------------------------------

def manager_of(w, mc, call):
    return call['ecx']


def gen_resel(rec, r, stub=False):
    """The manager of the sample (or the other side's): statuses +0x8a6 /
    +0x8a7 of the squad so that 9, 10, 11 or 12 may play, the flag +0xd48,
    the place words +0x80c (1 or not), the men's place bytes +0x831, their
    +0x882 bit 0, the replay byte MATCH+8 and +0x6c8 bit 0."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    g = w.call['ecx'] if P_(r, 0.7) else r.choice([x for x in w.managers if x])
    t = mc.u32(g + 0x6c)
    n = mc.u8(t + 0x564)
    sq = [mc.u32(t + 0x44c + 4 * j) for j in range(n if n < 0x80 else 0)]
    want = r.choice([11, 11, 10, 9, 11, 7, 0, 11])
    rec.i8(g + 0xd48, r.choice([0, 0, 1]))
    if P_(r, 0.05):
        rec.i8(t + 0x564, r.choice([0, 0x80, 0xff]))
    elif P_(r, 0.05):
        # a count of 1 or 2: the slots after it hold men who may play
        rec.i8(t + 0x564, r.choice([1, 2]))
    if P_(r, 0.05):
        # the word before the list: a man who may play (a list read from -1 takes him)
        q0 = r.choice([q for q in w.players if q] or [0])
        if q0:
            rec.i32(t + 0x448, q0)
            rec.i8(q0 + 0x8a6, 1)
    if P_(r, 0.7):
        order = list(range(len(sq)))
        r.shuffle(order)
        k = 0
        for j in order:
            q = sq[j]
            if not q:
                continue
            if k < want:
                c = r.choice([1, 1, 1, 7, 4])
                rec.i8(q + 0x8a6, c)
                if c == 4:
                    rec.i8(q + 0x8a7, r.choice([0, 3, 4, 5]) if not mc.u8(g + 0xd48) else r.choice([0, 1, 2, 3]))
                k += 1
            else:
                c = r.choice([0, 2, 3, 5, 6, 8, 4])
                rec.i8(q + 0x8a6, c)
                if c == 4:
                    rec.i8(g + 0xd48, 0)
                    rec.i8(q + 0x8a7, r.choice([1, 2]))
    for k in range(11):
        if P_(r, 0.3):
            rec.i16(g + 0x80c + 2 * k, r.choice([1, 1, 0, 2, 0x101, 3]))
    for q in sq:
        if q and P_(r, 0.3):
            rec.i8(q + 0x831, r.choice([0, 1, 5, 10, 11, 0xff, r.randrange(11)]))
        if q and P_(r, 0.3):
            rec.i16(q + 0x882, mc.u16(q + 0x882) ^ 1)
        if q and P_(r, 0.1):
            rec.i8(q + 0x8a7, r.choice([0, 1, 2, 3, 4]))
    if P_(r, 0.15):
        rec.i8(m + 8, r.choice([1, 0]))
    if P_(r, 0.3):
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) ^ 1)
    if P_(r, 0.3):
        rec.i32(m + 0x5ee4, mc.i32(m + 0xb0) + 0xa0 + r.choice([-1, 0, 1, 100, -100]))
    D2.mask_all(rec)
    if stub:
        r2 = random.Random(repr(r.getstate()[1][:8]))
        rate_values(rec, r2, sq)
        install_rate_stub(rec)
        return D2.draws(rec, r, (RESEL410, g, [PROBE, RATE_TAG]), 2)
    return D2.draws(rec, r, (RESEL410, g, []), 2)


def gen_resels(rec, r):
    return gen_resel(rec, r, True)


# -- 009712b0 the tactical change ----------------------------------------------------

def f64(mc, a):
    return struct.unpack('<d', bytes(mc.uc.mem_read(a, 8)))[0]


def set_minute(rec, r, minute):
    """MATCH +0xac so that the minute byte (+0xac * +0xa0f48 / 480 + 0.5,
    truncated) lands on minute (or one tick either side)."""
    mc, m = rec.mc, rec.w.match
    x = f64(mc, m + 0xa0f48)
    if x <= 0:
        return
    ac = int((minute - 0.5) * 480 / x) + r.choice([0, 1, 2, -1])
    rec.i32(m + 0xac, ac)


def gen_tc(stub):
    def gen(rec, r):
        return _gen_tc(rec, r, stub)
    return gen


def _gen_tc(rec, r, stub):
    """The manager of the sample (or the other side's), the argument bits,
    the gates, the minute on 30 / 31, the change tests' bytes, the counts
    and the squad's statuses, the substitution events' inputs."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    mgrs = [x for x in w.managers if x]
    g = w.call['ecx'] if P_(r, 0.6) or not mgrs else r.choice(mgrs)
    t = mc.u32(g + 0x6c)
    o = mc.u32(g + 0x70)
    arg = r.choice([0, 0, 0, 1, 1, 2, 4, 3, 5, 6, 7, 8, 0x80, 0x81])
    n = mc.u8(t + 0x564)
    sq = [mc.u32(t + 0x44c + 4 * j) for j in range(n if n < 0x80 else 0)]
    sq = [q for q in sq if q]
    # gates
    if P_(r, 0.03):
        rec.i8(g + 0x878, mc.u8(g + 0x878) | 1)
    if P_(r, 0.03):
        rec.i32(m + 0x18, 0)
    now = mc.i32(m + 0xb0)
    rec.i32(m + 0x10c, r.choice([now - 100, now - 1, now, now + 1, now + 100, now - 1000]))
    if P_(r, 0.1):
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) ^ 0x1000000)
        rec.i8(m + 0x6cc, r.choice([0, 1]))
    # who has just gone (+0x1f8)
    if P_(r, 0.4) and sq:
        q = r.choice(sq + [0])
        rec.i32(m + 0x1f8, q)
        if q:
            rec.i8(q + 0x8a7, r.choice([1, 2, 0, 3]))
    rec.i8(g + 0xd48, r.choice([0, 0, 1, 2, 3, 5, 7, 11]))
    rec.i8(g + 0xd49, r.choice([0, 0, 1]))
    rec.i8(g + 0x8a8, r.choice([0, 0, 1]))
    # the change tests
    if P_(r, 0.7):
        set_minute(rec, r, r.choice([30, 31, 31, 45, 60, 85, 89, 88, 90, 91, 95]))
    if P_(r, 0.6):
        a = r.randint(0, 3)
        rec.i32(g + 0x884, a)
        rec.i32(g + 0x888, a + r.choice([5, 6, -5, -6, 0, 1, -1]))
    if P_(r, 0.4):
        k = r.choice([10, 11, 11])
        rec.i32(t + 0x568, k)
        rec.i32(o + 0x568, r.choice([10, 11]))
    if P_(r, 0.5):
        ac = mc.i32(m + 0xac)
        rec.i32(g + 0x8ec, ac - 0x960 + r.choice([-1, 0, 1, -500, 500]))
    for off in (0x880, 0x890):
        if P_(r, 0.4):
            rec.i8(g + off, r.choice([0, 1, 2]))
    if P_(r, 0.3):
        # below 0xdd load_tactics reads from disk (a fault): stub cases only
        rec.i16(m + 6, r.choice([0xda, 0xdb, 0xdc, 0xcd, 0xce, 0xdd, 0xde] if stub else [0xdd, 0xde]))
    if P_(r, 0.15):
        rec.i8(m + 8, 1)
    if P_(r, 0.3):
        rec.i32(m + 0x44, r.choice([3, 3, 1, 2]))
    # the squad
    if P_(r, 0.03):
        rec.i8(t + 0x564, r.choice([0, 0x80]))
    if P_(r, 0.15):
        for q in sq:                     # no bench man may come on
            rec.i8(q + 0x832, 0)
    if P_(r, 0.15):
        for q in sq[:r.choice([4, 6, 11])]:
            # a man hurt (status 4) who must go, not one of the bench
            rec.i8(q + 0x8a6, r.choice([4, 1, 7]))
            rec.i8(q + 0x8a7, r.choice([1, 2, 5, 3, 4, 0]))
    for q in sq:
        if P_(r, 0.3):
            rec.i8(q + 0x8a6, r.choice([1, 1, 4, 7, 8, 8, 2, 3, 5]))
        if P_(r, 0.2):
            rec.i8(q + 0x8a7, r.choice([0, 1, 2, 3, 4, 5]))
        if P_(r, 0.2):
            rec.i16(q + 0x882, mc.u16(q + 0x882) ^ 1)
        if P_(r, 0.2):
            rec.i8(q + 0x832, r.choice([0, 1]))
        if P_(r, 0.5):
            rec.i32(q + 0xa8c, r.choice([9000, 8999, 4500, 4499, 10000, 3000]))
        if P_(r, 0.1):
            rec.i8(mc.u32(q + 0xc60) + 0x2c, mc.u8(mc.u32(q + 0xc60) + 0x2c) ^ 8)
    if P_(r, 0.08):
        # few candidates (five), the rest bench men who may come on, one
        # change: the reserve places hold bench men only
        k = r.choice([2, 3, 5])
        for j, q in enumerate(sq):
            rec.i8(q + 0x8a6, 1 if j < k else 8)
            rec.i8(q + 0x832, 1)
            if P_(r, 0.5):
                # candidates fit for no place, the bench for every one
                rec.i16(q + 0x882, 0 if j < k else 0xffff)
        rec.i8(g + 0xd48, r.choice([1, 2]))
        rec.i8(g + 0xd49, 0)
    if P_(r, 0.02):
        rec.i8(t + 0x564, 0)
        rec.i8(g + 0xd49, 1)
        rec.i8(g + 0x8a8, 1)
    # 0096cb00 needs an outfield man on the pitch (else it reads a stale
    # stack slot the port does not model)
    if sum(1 for q in sq[1:] if mc.u8(q + 0x8a6) == 1) < 3:
        for q in sq[1:4]:
            rec.i8(q + 0x8a6, 1)
    if P_(r, 0.3):
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) ^ r.choice([1, 0x400, 0x20, 0x40]))
    if P_(r, 0.2):
        rec.i8(m + 0x3d, r.choice([0, 1]))
    elif P_(r, 0.5):
        rec.i8(m + 0x3d, 0)
    if P_(r, 0.5):
        rec.i8(t + 0x26, r.choice([0, 0, 0, 1]))
        rec.i8(t + 0x27, r.choice([0, 1, 1, 2]))
        b = mc.u32(m + 0x7c)
        if b:
            rec.i32(b + 0x28, r.choice([10000, 10001, 10001]))
            rec.i32(b + 0x2c, r.choice([10000, 10001, 10001]))
        for q in sq:
            if P_(r, 0.5):
                rec.i32(q + 0xa8c, r.choice([9000, 10000]))
    # Later movers draw from their own generator, seeded from r's state
    # without consuming it, so the cases above stay as they were.
    r2 = random.Random(repr(r.getstate()[1][:8]))
    if P_(r2, 0.1):
        # the instructions keep +0xc70 when +0x878 bit 1 is set
        rec.i8(g + 0x878, (mc.u8(g + 0x878) | 2) & ~1)
    if P_(r2, 0.03):
        # the +0x18 gate with the byte below it set
        rec.i32(m + 0x18, 0)
        rec.i8(m + 0x17, r2.choice([1, 0x80]))
    if P_(r2, 0.15) and mc.u8(m + 8) == 0:
        # minutes left around 5, with and without the extra time at +0xb4
        x = f64(mc, m + 0xa0f48)
        if x > 0:
            b0 = mc.i32(m + 0xb0)
            rec.i32(m + 0xa0, b0 + int(r2.choice([4, 5, 5, 6]) * 480 / x) + r2.choice([0, 1]))
            rec.i32(m + 0xb4, r2.choice([0, b0 + int(480 / x), b0 + int(3 * 480 / x)]))
            rec.i8(g + 0x890, 0)
    if P_(r2, 0.1) and sq:
        # the first man of the list hurt and wanting off, an even argument
        q = sq[0]
        rec.i8(q + 0x8a6, 4)
        rec.i8(q + 0x8a7, 1)
        rec.i16(q + 0x882, mc.u16(q + 0x882) | 1)
        rec.i8(g + 0xd49, 1)
        rec.i8(g + 0x8a8, 1)
        rec.i8(g + 0xd48, r2.choice([2, 3]))
        arg &= ~1
    if P_(r2, 0.03):
        # nobody to bring on; the word before the list (the physio) looks
        # like a hurt man
        rec.i8(g + 0xd48, 0)
        rec.i8(g + 0xd49, 0)
        rec.i8(g + 0x8a8, 1)
        ph = mc.u32(t + 0x448)
        if ph:
            rec.i8(ph + 0x8a6, 4)
            rec.i8(ph + 0x8a7, 1)
    if P_(r2, 0.2):
        rec.i8(g + 0x8a9, r2.choice([1, 2]))
    for q in sq:
        if P_(r2, 0.1):
            c = mc.u32(q + 0xc60)
            rec.i8(c + 0x2c, (mc.u8(c + 0x2c) | 1) & ~8)
    if P_(r2, 0.1):
        rec.i32(m + 0x6c8, (mc.u32(m + 0x6c8) | 0x402) & ~1)
    if stub and P_(r2, 0.15):
        # version 0xcd / 0xce, the bench men's +0x882 bit 0 set and the
        # +0xc70 copy kept (+0x878 bit 1): both sides of the 0xce gate
        rec.i16(m + 6, 0xce)
        rec.i8(m + 8, 0)
        rec.i8(g + 0x878, (mc.u8(g + 0x878) | 2) & ~1)
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) & ~0x401)
        for q in sq:
            if mc.u8(q + 0x8a6) == 8:
                rec.i16(q + 0x882, mc.u16(q + 0x882) | 1)
    if stub and P_(r2, 0.12):
        # version 0xdb exactly with the formation bytes set before the
        # update, nothing else asking for a change: the K side of the 0xdb gate
        rec.i16(m + 6, 0xdb)
        rec.i8(g + 0x890, r2.choice([1, 2]))
        rec.i8(g + 0x880, r2.choice([0, 1]))
        rec.i32(t + 0x568, 11)
        rec.i32(o + 0x568, 11)
        set_minute(rec, r2, r2.choice([45, 60, 75]))
        arg &= ~7
    if stub and P_(r2, 0.1):
        # tired men going off in a multiple change, MATCH+0x6c8 with 0x40
        # and bit 0, without 0x20: subCode's last test
        rec.i32(m + 0x6c8, (mc.u32(m + 0x6c8) | 0x41) & ~0x20)
        rec.i8(m + 8, 0)
        rec.i8(g + 0xd48, r2.choice([2, 3]))
        for q in sq:
            rec.i32(q + 0xa8c, 3000)
    rate = stub and P_(r2, 0.4)
    if rate:
        rate_values(rec, r2, sq)
    r3 = random.Random(repr(r.getstate()[1][8:16]))
    if stub and P_(r3, 0.25):
        # as above, more often and on both sides of the gate
        rec.i16(m + 6, r3.choice([0xcd, 0xce]))
        rec.i8(m + 8, 0)
        rec.i8(g + 0x878, (mc.u8(g + 0x878) | 2) & ~1)
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) & ~0x401)
        for q in sq:
            if mc.u8(q + 0x8a6) == 8:
                rec.i16(q + 0x882, mc.u16(q + 0x882) | 1)
    if stub and P_(r3, 0.05):
        # +0x880 clear before the update, the byte after it set, nothing
        # else asking for a change
        rec.i8(g + 0x880, 0)
        rec.i8(g + 0x881, 1)
        rec.i8(g + 0x890, 0)
        rec.i32(t + 0x568, 11)
        rec.i32(o + 0x568, 11)
        set_minute(rec, r3, r3.choice([45, 60, 75]))
        arg &= ~7
    rec.p2l2_mask = D2.all_persons(w)
    if stub:
        install_load_stub(rec)
        if rate:
            install_rate_stub(rec)
            return D2.draws(rec, r, (TC410, g, [arg, PROBE, w.hdump, 1]), 2)
        return D2.draws(rec, r, (TC410, g, [arg, PROBE, w.hdump]), 2)
    return D2.draws(rec, r, (TC410, g, [arg]), 2)


# -- 008d9950 apply_referee_decision ----------------------------------------------

RD, RD410, RD_SIZE = 0x008d9950, 0x008cf240, 664
FNS[RD] = (RD410, RD_SIZE, None)
RETURNS[RD410] = None


def gen_rd(rec, r):
    """The decision record (MATCH+0x78): its kind, code, man, other man and
    reason; the man's +0x882 bit 0 and record byte +0x1a; MATCH+0x5ebc and
    +0x4242c."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    d = mc.u32(m + 0x78)
    on = [q for q in w.players if q and mc.u8(q + 0x8a6) == 1] or [q for q in w.players if q]
    if P_(r, 0.6):
        rec.i32(d + 0x98, r.choice([1, 2, 3, 4, 4, 0, 5]))
    if P_(r, 0.5):
        rec.i32(d + 0x90, r.choice([0x1f4, 0x1f4, 0x1f3, 0x1f5, 0]))
    if P_(r, 0.4):
        rec.i32(d + 0x88, r.choice(on))
    if P_(r, 0.4):
        rec.i32(d + 0x8c, r.choice([0, 0] + on))
    if P_(r, 0.3):
        rec.i8(d + 0xac, r.choice([0, 1, 2, 5, 0x80, 0xff]))
    p = mc.u32(d + 0x88)
    if p:
        if P_(r, 0.4):
            rec.i16(p + 0x882, mc.u16(p + 0x882) ^ 1)
        if P_(r, 0.5):
            rec.i8(mc.u32(p + 0xc60) + 0x1a, r.choice([0, 1]))
    if P_(r, 0.3):
        rec.i32(m + 0x5ebc, r.choice([mc.u32(m + 0x88), mc.u32(m + 0x8c)]))
    if P_(r, 0.3):
        rec.i32(m + 0x4242c, r.choice([0, 1]))
    rec.p2l2_mask = D2.all_persons(w)
    return D2.draws(rec, r, (RD410, m, []), 2)


GROUPS = {}


def _add(name, fn415, gen, weight, every=1, world=hub_world):
    n = len(E.sample_cases(fn415, '4d'))
    ks = range(0, n, every)
    for k in ks:
        GROUPS[f'm4-p3d5-{name}-s{k}'] = (world(fn415, k), gen, weight / max(1, len(ks)))


_add('hub', HUB, gen_hub(True), 3.0, every=2)
_add('hubfull', HUB, gen_hub(False), 0.6, every=4)
_add('resel', RESEL, gen_resel, 1.5, world=lib_world)
_add('resels', RESEL, gen_resels, 1.0, world=lib_world)
_add('tc', TC, gen_tc(False), 1.5, world=tc_world)
_add('tcs', TC, gen_tc(True), 1.5, world=tc_world)
_add('rd', RD, gen_rd, 1.0, world=tc_world)


# -- coverage ----------------------------------------------------------------------

def cover(fn415, n, prefix):
    from unicorn import UC_HOOK_CODE
    from oracle_lib import Recorder, TargetMachine
    size = FNS[fn415][1]
    jumps = L.branches(fn415, size)
    seen = set()
    faults = 0
    first = None
    for group in [g for g in GROUPS if g.startswith(prefix)]:
        world_cls, gen, _ = GROUPS[group]
        mc = TargetMachine()
        r = random.Random(f'1:{group}')
        w = world_cls(mc, r)
        rec = Recorder(w, RETURNS)
        state = {'prev': None}

        def hook(uc, addr, sz, _):
            p = state['prev']
            if p in jumps:
                seen.add((p, addr))
            state['prev'] = addr
        mc.uc.hook_add(UC_HOOK_CODE, hook, begin=fn415, end=fn415 + size)
        for _ in range(n):
            case, err = rec.run(gen(rec, r))
            if case is None:
                faults += 1
                first = first or err
    total = 2 * len(jumps)
    hit = sum(1 for a, (t, ft) in jumps.items() for d in (t, ft) if (a, d) in seen)
    missing = [f'{a:08x}{"T" if d == t else "F"}' for a, (t, ft) in sorted(jumps.items())
               for d in (t, ft) if (a, d) not in seen]
    print(f'{fn415:08x}: branch directions {hit}/{total}, faults {faults}' + (f' (first: {first})' if first else '')
          + (f'; not taken: {" ".join(missing)}' if missing else ''))


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['samples']:
        write_real([int(a, 16) for a in argv[1:]] or list(FNS))
    elif argv[:1] == ['cover']:
        n = int(argv[2]) if len(argv) > 2 else 200
        cover(int(argv[1], 16), n, argv[3] if len(argv) > 3 else 'm4-p3d5-')
    else:
        print(__doc__)


# A sample whose case loads tactics from the library: the archive's library
# is a stand-in the fixtures cannot carry (generated cases use LibWorld).
SKIP_REAL = {('009712b0', 't415-1652-141')}
PADDED = {f'{TC:08x}', f'{RESEL:08x}', '008d9950'}      # they move squad members through the path code


class _HeapReader:
    """u32 reads of a sample world's heap (the state before the call)."""
    def __init__(self, w):
        self.b, self.base = w["heap"], L.HEAP

    def u32(self, a):
        o = a - self.base
        if 0 <= o <= len(self.b) - 4:
            return struct.unpack_from('<I', self.b, o)[0]
        return 0

    def u8(self, a):
        o = a - self.base
        return self.b[o] if 0 <= o < len(self.b) else 0


def mask_squads(w, case):
    """Drop the history padding (stack bytes the original copies in) of both
    squads of the manager the case runs on, as the shadow's padding mask does."""
    hr = _HeapReader(w)
    g = case['calls'][0]['ecx']
    persons = []
    teams = (hr.u32(g + 0x6c), hr.u32(g + 0x70))
    if case['calls'][0]['fn'] == f'{RD:08x}':        # on the MATCH
        teams = (hr.u32(g + 0x88), hr.u32(g + 0x8c))
    for t in teams:
        n = hr.u32(t + 0x568)
        for i in range(n if n < 64 else 0):
            q = hr.u32(t + 0x534 + 4 * i)
            if q and q not in persons:
                persons.append(q)
        n = hr.u8(t + 0x564)                 # the whole squad, bench too
        for i in range(n if n < 0x80 else 0):
            q = hr.u32(t + 0x44c + 4 * i)
            if q and q not in persons:
                persons.append(q)
    L.mask_padding(hr, case, persons)


def write_real(fns):
    """The archived samples of fns that reproduce in the original, as
    m4-p3d5-real-<fn>-<world>.json (groups_p3d2.write_real's way)."""
    import check_samples
    from check_samples import Checker, world
    want = {f'{f:08x}' for f in fns}
    ck = Checker()
    stats = collections.defaultdict(lambda: [0, 0, None])
    out = collections.defaultdict(list)
    docs = []
    for f in sorted(glob.glob(os.path.join(SAMPLES, '*', '*.json'))):
        doc = json.load(open(f))
        if any(c['calls'][0]['fn'] in want for c in doc.get('cases', ())):
            docs.append((f, doc))
    docs.sort(key=lambda d: d[1]['world_ref'])
    for f, doc in docs:
        w = world(doc['world_ref'])
        for c in [c for c in doc['cases'] if c['calls'][0]['fn'] in want]:
            fn = c['calls'][0]['fn']
            if (fn, os.path.basename(f)[:-5]) in SKIP_REAL or (fn, os.path.basename(doc['world_ref'])[:-5]) in SKIP_REAL:
                continue
            try:
                why = ck.run(w, c, doc['world_ref'])
            except check_samples.OracleError as e:
                why = str(e)[:100]
            st = stats[fn]
            if why is None:
                st[0] += 1
                c = dict(c)
                if fn in PADDED:
                    mask_squads(w, c)
                c['calls'] = [dict(c['calls'][0], ret=oracle_lib.ret_value(FNS[int(fn, 16)][2], c['eax']))]
                out[(fn, doc['world_ref'])].append(c)
            else:
                st[1] += 1
                st[2] = st[2] or f'{os.path.basename(f)}: {why}'
    for old in glob.glob(os.path.join(oracle_lib.OUT, 'm4-p3d5-real-*.json')):
        if os.path.basename(old).split('-')[3] in want:
            os.remove(old)
    for (fn, ref), cases in out.items():
        group = f'm4-p3d5-real-{fn}-{os.path.basename(ref)[:-5]}'
        doc = {'format': 2, 'exe': '4.1.5', 'group': group, 'world_ref': f'match-samples/{ref}', 'cases': cases}
        with open(os.path.join(oracle_lib.OUT, group + '.json'), 'w') as fh:
            json.dump(doc, fh, separators=(',', ':'))
    for fn in sorted(want):
        ok, bad, why = stats[fn]
        print(f'{fn}: {ok} reproduce, {bad} do not' + (f' (first: {why})' if why else ''))


if __name__ == '__main__':
    main(sys.argv[1:])
