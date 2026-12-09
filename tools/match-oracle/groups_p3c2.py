"""P3-C2 fixture groups: the 4c cycle (00921510 / 00932250 / 0094a690) and
0091f280 below it, on cm0304.exe 4.1.5, ported to src/core/fourc-cycle.js.

Worlds are real match states just before the 4a call samples of each
function (groups_p3g2.snap_any). Cases change the fields the function
branches on, with values on the thresholds it compares against, reseed the
MATCH's RANDOM and put some draws on thresholds.

  groups_p3c2.py samples [fn415 ...]          real samples -> fixtures m4-p3c2-real-*
  groups_p3c2.py cover <fn415> [groups] [n]   branch-direction coverage (union over the groups)

Functions are named by 4.1.0 address (oracle_lib.A maps them).
"""
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p2l as L                                # noqa: E402
import groups_p3g2 as G2                              # noqa: E402
import groups_p3d as PD                               # noqa: E402
from groups_p2l import reseed, scripted_draws, MATCH_RANDOM  # noqa: E402

# 4.1.5 -> (4.1.0, size, return kind)
FNS = {
    0x0091f280: (0x00913bb0, 3886, 'i32'),
    0x00932250: (0x00914b30, 5951, None),
}
F410 = {k: v[0] for k, v in FNS.items()}
RETURNS = dict(L.RETURNS)
RETURNS.update(PD.RETURNS)
for _k, (_a, _n, _ret) in FNS.items():
    RETURNS[_a] = _ret

LATE5 = [0x1c4, 0x19e, 0x19f, 0x190, 0x191]
WINNING = PD.WINNING
VERSIONS = [0xd1, 0xd2, 0xd3, 0xd5, 0xdb, 0xdc, 0xe0]


def third(v):
    return int(v / 3)


def i32(rec, a):
    return rec.mc.i32(a)


def u32(rec, a):
    return rec.mc.u32(a)


# -- the CRT's _CIpow ------------------------------------------------------------
#
# The fixture machine traps every import; 0091f280 squares a tick gap with
# _CIpow (thunk 00a40170). As the shadow does (wholematch_probe), the call
# runs the real msvcr71.dll code that ships with the game, mapped next to
# the exe.

CIPOW_THUNK = 0x00a40170


def real_pow(mc):
    if getattr(mc, 'c2_pow', False) or hasattr(mc, 'real_crt'):
        return                       # done, or a replay machine that runs msvcr71 already
    from unicorn import UC_HOOK_CODE
    from unicorn.x86_const import UC_X86_REG_EIP
    import machine
    import wholematch_probe as WP
    from pe import PE
    crt = PE(WP.MSVCR)
    img = crt.image()
    mc.uc.mem_map(crt.image_base, machine.align(len(img)))
    mc.uc.mem_write(crt.image_base, bytes(img))
    target = WP.dll_exports(crt)['_CIpow']

    def hook(uc, addr, size, _):
        uc.reg_write(UC_X86_REG_EIP, target)
    mc.uc.hook_add(UC_HOOK_CODE, hook, begin=CIPOW_THUNK, end=CIPOW_THUNK)
    # D4: the DLL's x87 path returns the real-x87 result, not Unicorn's
    # (groups_p3p.py has the model and the evidence).
    import groups_p3p
    groups_p3p.install(mc.uc)
    mc.c2_pow = True


# -- 0091f280 (4.1.0 00913bb0): a ball in the air in the attacked box --------------

def air_path(rec, r, p, now):
    """Points of the ball's path around now (now - 2 .. now + 2): heights on
    the thresholds (15, 18, 19, 25, 28, the +0xbb0 limits), points near the
    player or the spot, y off the pitch now and then."""
    mc, m = rec.mc, rec.w.match
    b = mc.u32(m + 0x68)
    base, end = mc.i32(b + 4), mc.i32(b + 8)
    lim = third(mc.i32(p + 0xbb0) + 2)
    hs = [0, 5, 10, 15, 16, 18, 19, 24, 25, 26, 27, 28, 29, 30, 36, 37, 38, 40, 56, 57, 58,
          lim + 0x1b, lim + 0x1c, 2 * (lim + 0x1b) - mc.i32(m + 0x6d8), 2 * (lim + 0x1b) + 1 - mc.i32(m + 0x6d8)]
    px, py = mc.i32(p + 0x48), mc.i32(p + 0x4c)
    sx, sy = mc.i32(m + 0x6d0), mc.i32(m + 0x6d4)
    L_ = mc.i32(p + 0x78)
    for t in range(now - 2, now + 3):
        if t < base or t > end or t - base >= 1000 or r.random() < 0.3:
            continue
        e = b + 0x58 + (t - base) * 16
        if r.random() < 0.7:
            rec.i32(e + 8, r.choice(hs))
        k = r.random()
        if k < 0.35:
            rec.i32(e, px + r.randint(-12, 12))
            rec.i32(e + 4, py + r.randint(-12, 12))
        elif k < 0.6:
            rec.i32(e, sx + r.randint(-20, 20))
            rec.i32(e + 4, sy + r.randint(-20, 20))
        elif k < 0.7:
            rec.i32(e + 4, r.choice([-1, 0, L_, L_ + 1, -5]))


def air_fuzz(rec, r, p):
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P_ = lambda q: r.random() < q
    team = mc.u32(p + 0x6c)
    mates = [q for q in w.players if q != p and mc.u32(q + 0x6c) == team]
    opps = [q for q in w.players if mc.u32(q + 0x6c) != team]
    ball = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    if P_(0.4):
        rec.i16(m + 6, pick(VERSIONS))
    # the spot in the attacked box, the player near it and allowed there
    if P_(0.85):
        x, y, far = PD.box_point(mc, m, p, r, inside=0.9)
        rec.i32(m + 0x6d0, x)
        rec.i32(m + 0x6d4, y)
        rec.i16(p + 0x882, mc.u16(p + 0x882) | 1)
        rec.i8(p + 0x8ae, 0)
        if P_(0.7):
            dx = pick([0, 1, 4, 5, 6, -4, -5, -6, r.randint(-30, 30), r.randint(-8, 8)])
            dy = pick([0, 1, -1, 14, 15, 16, -14, -15, -16, r.randint(-40, 40), r.randint(-10, 10)])
            rec.i32(p + 0x48, x - dx)
            rec.i32(p + 0x4c, y - dy)
    if P_(0.6):
        rec.i32(p + 0x8f4, pick(LATE5 + [0, 0, 0x1f4, 0x322, 0x323, 0x2bc, 0x196] + WINNING[:2]))
    if P_(0.3):
        rec.i32(p + 0x8fc, now - pick([1, 1, 0, 2]))
    if P_(0.4):
        rec.i8(p + 0x8a2, pick([0, 0, 1]))
    # the ball's flight
    if P_(0.7):
        rec.i32(ball + 0x3ef8, pick([-1, -1, -1, -2, now, now + 1, now + 5, now - 1, 0]))
    if P_(0.4):
        rec.i32(ball + 4, now + pick([-6, -5, -4, -3, -1, 0, 1, r.randint(-30, 5)]))
    if P_(0.4):
        rec.i32(ball + 0x3f20, mc.i32(ball + 8) + pick([-1, 0, 1, -10]))
    if P_(0.3):
        rec.i32(ball + 0x3f10, pick([299, 300, 301, 316, 317, 0x96, r.randint(0, 400)]))
    # the spot's figures
    if P_(0.8):
        lim = third(mc.i32(p + 0xbb0) + 2)
        rec.i32(m + 0x6d8, pick([0, 4, 5, 9, 10, 11, 14, 15, 16, 17, 18, 19, 20, 24, 25, 27, 28,
                                 lim + 0x13, lim + 0x14, lim + 0x18, lim + 0x19, lim + 0x1b, lim + 0x1c,
                                 r.randint(0, 45)]))
    if P_(0.7):
        rec.i32(m + 0x6dc, pick([0, 99, 100, 101, 150, 199, 200, 201, 250, 299, 300, 349, 350, 351, 399, 400,
                                 401, 499, 500, 501, 600, 900, 1500, r.randint(0, 2000)]))
    if P_(0.5):
        rec.i32(m + 0x42688, pick([-1, -1, 0, now - 4, now - 5, now - 3, now - 20, now - 200, now - 2000,
                                   r.randint(0, max(1, now))]))
    if P_(0.4):
        rec.i32(m + 0xa0f38, pick([100, 100, 50, 80, 120, 200, 0, 1000]))
    if P_(0.4):
        rec.i8(m + 0x59, pick([0, 1, 2, 3, 4, 5, 6, 7, 0xff]))
    # who has played the ball
    if P_(0.4):
        rec.i32(m + 0x423f8, pick([0, 0, 0] + opps[:3] + mates[:2] + [p]))
    if P_(0.4):
        rec.i32(m + 0x42414, pick([0, 0, p] + opps[:2] + mates[:2]))
    if P_(0.4):
        rec.i32(m + 0x42420, pick([0, 0, p] + opps[:2] + mates[:2]))
    q = mc.u32(m + 0x42420)
    if q and P_(0.6):
        rec.i32(q + 0x8f4, pick(WINNING + [0, 0x1f4]))
        if P_(0.5):
            rec.i32(q + 0xac4, q)
    if P_(0.3):
        rec.i32(m + 0x1f0, pick([now, now - 1, -1]))
    if P_(0.3):
        rec.i32(m + 0x423dc, pick([p, 0] + opps[:1]))
        rec.i32(m + 0x423e0, pick([now, now - 1]))
    if P_(0.3):
        rec.i32(m + 0x42408, pick([p, 0] + opps[:1]))
        rec.i32(m + 0x1ec, pick([now, now - 1]))
    # the player
    if P_(0.6):
        rec.i32(p + 0x64, pick([0, 0, 0, 1, 5, 9, 10, 11, 12, 20, 30, r.randint(0, 40)]))
    if P_(0.4):
        rec.i32(p + 0xac4, pick([0, p] + opps[:3] + mates[:2]))
    q = mc.u32(p + 0xac4)
    if q and P_(0.6):
        rec.i32(q + 0x64, mc.i32(p + 0x64) + pick([-1, 0, 1, -5]))
        rec.i32(q + 0x8f4, pick(WINNING + [0]))
        rec.i32(q + 0xac4, pick([q, 0]))
    if P_(0.4):
        rec.i8(p + 0x5b, pick([0, 1]))
    for o in (0x344, 0xbb0, 0xbe4, 0xbe0, 0xbf8):
        if P_(0.3):
            rec.i32(p + o, pick([0, 1, 2, 5, 10, 15, 19, 20, r.randint(0, 20)]))
    if P_(0.3):
        rec.i8(p + 0x7bc, pick([0, 1, 5, 10, 20, -1, -5, 0x7f, -0x80, r.randint(-20, 20)]))
    if P_(0.3):
        rec.i32(p + 0xb90, pick([-5, -4, -3, 0, 5, r.randint(-5, 20)]))
    if P_(0.3):
        rec.i8(p + 0x9bb, pick([0, 1, 1]))
        rec.i32(p + 0x8b0, pick([0, 0, 1, 49, 50, 51, 100, r.randint(0, 200)]))
        rec.i8(p + 0x8b8, pick([0, 1, 2, 3, 0xff]))
    if P_(0.7):
        air_path(rec, r, p, now)


def probe_regs(rec, call, at):
    """Run the call in the original without recording it; return (ebx, the
    frame dwords 0x10..0x5b) the first time it reaches `at` (None if it does
    not), and put memory back to the case's writes."""
    from unicorn import UC_HOOK_CODE
    from unicorn.x86_const import UC_X86_REG_ESP, UC_X86_REG_EBX
    mc = rec.mc
    fn, ecx, args = call
    got = {}

    def hook(uc, addr, size, _):
        if 'f' not in got:
            esp = uc.reg_read(UC_X86_REG_ESP)
            got['f'] = struct.unpack('<23i', bytes(uc.mem_read(esp + 0x10, 0x5c)))
            got['ebx'] = struct.unpack('<i', struct.pack('<I', uc.reg_read(UC_X86_REG_EBX)))[0]
    h = mc.uc.hook_add(UC_HOOK_CODE, hook, begin=at, end=at)
    try:
        mc.call(fn, args, ecx=ecx)
    except oracle_lib.OracleError:
        pass
    finally:
        mc.uc.hook_del(h)
    for page in rec.dirty:
        mc.write(page << 12, bytes(rec.reference(page)))
    for a, hx in rec.writes:
        mc.write(a, bytes.fromhex(hx))
    mc.brk = rec.w.end
    mc.sizes = dict(rec.w.sizes)
    if 'f' not in got:
        return None
    return got['ebx'], {0x10 + 4 * k: v for k, v in enumerate(got['f'])}


def on_reach(rec, r, call):
    """Put the spot's shortfalls exactly on the reach (0091f757's tests):
    the x or y distance from the player so that the sum is reach - 1, reach
    or reach + 1."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    got = probe_regs(rec, call, 0x0091f757)
    if got is None:
        return
    ebx, f = got
    reach, s34, s4c = f[0x2c], f[0x34], f[0x4c]
    p = call[1]
    px, py = mc.i32(p + 0x48), mc.i32(p + 0x4c)
    d = r.choice([-1, 0, 0, 1])
    if r.random() < 0.5:
        dx = reach - ebx - s4c - s34 + d
        if dx >= 0:
            rec.i32(m + 0x6d0, px + r.choice([dx, -dx]))
    else:
        dy = reach - ebx - s34 + d
        if dy >= 0:
            rec.i32(m + 0x6d4, py + r.choice([dy, -dy]))


def gen_air(rec, r):
    w = rec.w
    real_pow(rec.mc)
    if r.random() < 0.7:
        reseed(rec, r, MATCH_RANDOM)
    else:
        scripted_draws(rec, r, MATCH_RANDOM, k=30, zero=r.choice([0.2, 0.5, 0.8]))
    p = w.call['ecx'] if r.random() < 0.4 else r.choice(w.players)
    if r.random() < 0.9:
        air_fuzz(rec, r, p)
    rec.i32(w.cells, r.choice([0, 12345, -1]))
    call = (F410[0x0091f280], p, [w.cells])
    if r.random() < 0.35:
        on_reach(rec, r, call)
    return [call]


# -- 00932250 (4.1.0 00914b30): the player's move for the tick ------------------
#
# 00932250 may end in a call of 00921510 (not ported yet). Every generated
# case is a probe case: it passes two extra arguments, PROBE and the address
# of a dump area (the world's cells). When the original enters 00921510
# from there, it writes 0x00921510 and ecx to the dump and returns to
# 00932250 at once; the port (fourc-cycle.js chaseBall) does the same.

CHASE415, CHASE410 = 0x00932250, 0x00914b30
CHASE_STOP = 0x00921510
PROBE = 0x50334332               # first argument of a probe case (ports-p3c2.js)
SET6 = LATE5 + [0x196]


def install_stop(rec):
    from unicorn import UC_HOOK_CODE
    from unicorn.x86_const import UC_X86_REG_ESP, UC_X86_REG_EIP, UC_X86_REG_ECX
    mc = rec.mc
    st = getattr(mc, 'c2_stop', None)
    if st is not None:
        st['rec'] = rec
        return
    st = {'dump': None, 'rec': rec}
    mc.c2_stop = st

    def entry(uc, addr, size, _):
        esp = uc.reg_read(UC_X86_REG_ESP)
        a1, a2 = struct.unpack('<II', bytes(uc.mem_read(esp + 4, 8)))
        st['dump'] = a2 if a1 == PROBE else None

    def stop(uc, addr, size, _):
        d = st['dump']
        if d is None:
            return
        esp = uc.reg_read(UC_X86_REG_ESP)
        uc.mem_write(d, struct.pack('<II', CHASE_STOP, uc.reg_read(UC_X86_REG_ECX)))
        r = st['rec']
        r.dirty.add(d >> 12)
        r.dirty.add((d + 7) >> 12)
        st['dump'] = None
        ret = struct.unpack('<I', bytes(uc.mem_read(esp, 4)))[0]
        uc.reg_write(UC_X86_REG_ESP, esp + 4)
        uc.reg_write(UC_X86_REG_EIP, ret)
    mc.uc.hook_add(UC_HOOK_CODE, entry, begin=CHASE415, end=CHASE415)
    mc.uc.hook_add(UC_HOOK_CODE, stop, begin=CHASE_STOP, end=CHASE_STOP)


def chase_path(rec, r, p, ticks):
    """Heights of the ball's path at `ticks` on the thresholds 0x14 + bbo / 5
    and 15; points now and then near the player."""
    mc, m = rec.mc, rec.w.match
    b = mc.u32(m + 0x68)
    base, end = mc.i32(b + 4), mc.i32(b + 8)
    lim = int(mc.i32(p + 0xbb0) / 5) + 0x14
    hs = [0, 5, 14, 15, 16, lim - 1, lim, lim + 1, lim + 10, 40]
    px, py = mc.i32(p + 0x48), mc.i32(p + 0x4c)
    for t in ticks:
        if t < base or t > end or t - base >= 1000 or r.random() < 0.2:
            continue
        e = b + 0x58 + (t - base) * 16
        rec.i32(e + 8, r.choice(hs))
        if r.random() < 0.3:
            rec.i32(e, px + r.randint(-60, 60))
            rec.i32(e + 4, py + r.randint(-60, 60))


def chase_fuzz(rec, r, p):
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P_ = lambda q: r.random() < q
    team = mc.u32(p + 0x6c)
    mates = [q for q in w.players if q != p and mc.u32(q + 0x6c) == team]
    opps = [q for q in w.players if mc.u32(q + 0x6c) != team]
    ball = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    if P_(0.5):
        rec.i16(m + 6, pick([0xd0, 0xd1, 0xd2, 0xd3, 0xd4, 0xd6, 0xd7, 0xda, 0xdb, 0xdc, 0xe0]))
    # the commentary line
    if P_(0.3):
        rec.i32(p + 0x94c, pick([0, now - 0x50, now - 0x51, now - 0x4f, now]))
    if P_(0.4):
        rec.i8(p + 0x9c0, pick([0, 0, 1]))
    if P_(0.4):
        rec.i8(m + 0x1f5, pick([0, 1, 1]))
    if P_(0.6):
        rec.i32(p + 0x8f4, pick(SET6 + [0, 0, 0x1f4, 0x2bc] + WINNING[:3]))
    if P_(0.3):
        rec.i32(m + 0x42420, pick([0, p, p] + opps[:1] + mates[:1]))
    if P_(0.3):
        rec.i32(p + 0xac4, pick([0, p] + opps[:1]))
    # the loose-ball test
    if P_(0.6):
        rec.i32(m + 0x6d8, pick([0, 5, 9, 10, 11, 20, 29, 30, 31, 40, r.randint(0, 40)]))
    if P_(0.6):
        rec.i32(p + 0x64, pick([0, 0, 5, 9, 10, 11, 19, 20, 24, 25, 59, 60, r.randint(0, 70)]))
    if P_(0.4):
        rec.i32(m + 0x1ec, pick([-1, -1, now - 1, now, now + 1, now + 3, now + 10]))
    if P_(0.5):
        rec.i8(p + 0x8a2, pick([0, 1, 1]))
    if P_(0.5):
        rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~7) | pick([0, 1, 2, 3, 4, 6, 7]))
    if P_(0.3):
        rec.i32(p + 0x24, mc.i32(ball + 4) + pick([-1, 0, 1, 5]))
    if P_(0.5):
        rec.i8(p + 0x9bb, 1)
        rec.i32(p + 0x8b0, pick([0, 0, 1, 10, 11, 12, 49, 50, 51, 99, 100, 101, r.randint(0, 200)]))
        rec.i8(p + 0x8b8, pick([0, 0, 1]))
        rec.i32(p + 0x8b4, pick(opps[:3] + mates[:2] + [p]))
    if P_(0.3):
        rec.i32(p + 0x34, now + pick([-1, 0, 1, 5]))
    # the recent player and his tick
    if P_(0.5):
        q = pick([0] + opps[:3] + mates[:2])
        rec.i32(m + 0x423dc, q)
        rec.i32(m + 0x423e0, pick([-1, -2, now - 3, now - 1, now, now + 2, now + 5]))
        if q and P_(0.5):
            rec.i32(q + 0x34, pick([-1, now - 2, now, now + 4]))
            rec.i32(q + 0x48, mc.i32(p + 0x48) + r.randint(-30, 30))
            rec.i32(q + 0x4c, mc.i32(p + 0x4c) + r.randint(-30, 30))
    for o in (0xb8c, 0xb90, 0xbb0, 0xbf4, 0xbcc, 0xbac):
        if P_(0.2):
            rec.i32(p + o, pick([0, 1, 2, 5, 10, 15, 19, 20, r.randint(0, 20)]))
    # the man the side chases with (slot 0x108fb - p+0x74)
    slot = m + 4 * (0x108fb - mc.i8(p + 0x74))
    if P_(0.4):
        rec.i32(slot, pick(mates[:3] + opps[:2] + [p]))
    q = mc.u32(slot)
    if q and P_(0.5):
        rec.i32(q + 0x8f4, pick(LATE5 + [0, 0x196]))
        rec.i32(q + 0x8d0, pick([now + 1, now + 2, now + 3, now + 6, now, now - 1]))
        rec.i32(q + 0x34, pick([now - 1, now, now + 1, now + 4]))
        rec.i32(q + 0x24, mc.i32(ball + 4) + pick([-1, 0, 1]))
    # the run-in and the move tests
    if P_(0.3):
        rec.i32(p + 0x9c8, now + pick([-1, 0, 1, 5]))
    if P_(0.4):
        rec.i32(m + 0x42408, pick([0, 0, p] + opps[:1] + mates[:1]))
    if P_(0.3):
        rec.i32(m + 0x42410, pick([0, p] + opps[:2] + mates[:2]))
        rec.i32(m + 0x150, pick([0, 0, 1]))
    if P_(0.3):
        rec.i32(m + 0x124, pick([0, 9, 10, 14, 15, 20]))
    if P_(0.2):
        rec.i32(m + 0x14c, pick([p, 0] + mates[:1]))
    if P_(0.3):
        rec.i8(m + 0x144, pick([0, 0, 1]))
    if P_(0.3):
        rec.i32(m + 0x118, pick([0x74, 0x75, 0x76, 0x77, 0x78, 0]))
    if P_(0.3):
        rec.i32(ball + 0xc, now + pick([-1, 0, 1, 10]))
    if P_(0.3):
        rec.i32(ball + 0x3f20, mc.i32(ball + 8) + pick([-1, 0, 1]))
    if P_(0.2):
        rec.i32(m + 0xf8, mc.i32(ball + 4) + pick([0, 0, 1]))
    if P_(0.3):
        rec.i16(ball + 0x3eec, pick([0, 45, 90, 135, 180, 225, 270, 315, r.randint(0, 359)]))
    if P_(0.3):
        rec.i16(p + 0x50, pick([0, 46, 90, 134, 180, 226, 270, 314, r.randint(0, 359)]))
    if P_(0.3):
        rec.i32(p + 0xc4c, pick([0, 3, 7, 8, 20]))
        rec.i32(p + 0xc50, pick([0, 3, 7, 8, 20]))
    if P_(0.3):
        rec.i32(p + 0xba8, pick([0, 1, 10, 50, 100]))
    if P_(0.3):
        rec.i32(p + 0xc6c, mc.u32(p + 0xc6c) ^ 0x800)
    if P_(0.3):
        rec.i32(p + 0xc68, mc.u32(p + 0xc68) ^ pick([0x40000, 0x800000, 0x1]))
    if P_(0.3):
        mgr = mc.u32(team + 0x444)
        rec.i8(mgr + 0x890, pick([0, 1]))
        rec.i8(mgr + 0x878, pick([0, 1]))
    if P_(0.3):
        rec.i8(p + 0xb28, pick([0, 1, 1]))
    if P_(0.2):
        rec.i32(p + 0x348, pick([0, 9, 10, 11, 20, 40]))
    if P_(0.2):
        rec.i8(p + 0x5b, pick([0, 1]))
    if P_(0.3):
        rec.i32(m + 0x5ed4, pick([team, mc.u32(p + 0x70), 0]))
    if P_(0.4):
        # the spot or the man's position on box and end thresholds
        x, y, far = PD.box_point(mc, m, p, r, inside=0.6)
        if P_(0.5):
            rec.i32(m + 0x6d0, x)
            rec.i32(m + 0x6d4, y)
        else:
            rec.i32(p + 0x48, x)
            rec.i32(p + 0x4c, y)
    if P_(0.2):
        rec.i32(m + 0x11c, mc.i32(p + 0x48) + r.randint(-200, 200))
        rec.i32(m + 0x120, pick([0, 100, 0x1c2, mc.i32(p + 0x78) - 0x1c2, mc.i32(p + 0x78) - 100, mc.i32(p + 0x78)]))
    if P_(0.7):
        t0 = mc.i32(m + 0x423e0)
        tq = mc.i32(q + 0x8d0) if q else now
        chase_path(rec, r, p, [t0 - 2, t0 - 1, t0, tq - 2, tq - 1])


def box_path(rec, r, p, low=0.8):
    """The ball's path from now on in (or near) the box p attacks, mostly
    low: the run target then lands where 0090cbf0 can say yes."""
    mc, m = rec.mc, rec.w.match
    b = mc.u32(m + 0x68)
    base, end = mc.i32(b + 4), mc.i32(b + 8)
    now = mc.i32(m + 0xb0)
    x, y, far = PD.box_point(mc, m, p, r, inside=0.9)
    dx, dy = r.choice([-6, -3, 0, 3, 6]), r.choice([-6, -3, 0, 3, 6])
    for t in range(max(now - 3, base), min(now + 40, end + 1)):
        if t - base >= 1000:
            break
        e = b + 0x58 + (t - base) * 16
        k = t - now
        rec.i32(e, x + dx * k)
        rec.i32(e + 4, y + dy * k)
        rec.i32(e + 8, r.choice([0, 2, 5, 10, 14]) if r.random() < low else r.choice([15, 16, 20, 30]))
    return x, y


def near_path(rec, r, p):
    """The ball's path close to the player (a few steps): the step back
    along the heading then turns it by 20 .. 60."""
    mc, m = rec.mc, rec.w.match
    b = mc.u32(m + 0x68)
    base, end = mc.i32(b + 4), mc.i32(b + 8)
    now = mc.i32(m + 0xb0)
    px, py = mc.i32(p + 0x48), mc.i32(p + 0x4c)
    for t in range(max(now - 3, base), min(now + 30, end + 1)):
        if t - base >= 1000:
            break
        e = b + 0x58 + (t - base) * 16
        rec.i32(e, px + r.randint(-14, 14))
        rec.i32(e + 4, py + r.randint(-14, 14))
        rec.i32(e + 8, r.choice([0, 3, 10, 14, 15, 20]))


def focus_attack(rec, r, p):
    """882 bit 0 set, the attacked box open (MATCH+0x42414), the ball's
    path in the box: the 0090cbf0 tests after the run target say yes."""
    mc, m = rec.mc, rec.w.match
    rec.i16(p + 0x882, mc.u16(p + 0x882) | 1)
    rec.i8(p + 0x8ae, 0)
    rec.i32(m + 0x42414, p)
    rec.i32(m + 0x42420, 0)
    rec.i32(p + 0x8f4, r.choice([0, 0x1f4, 0x2bc]))
    rec.i32(m + 0x42408, r.choice([0, p]))
    box_path(rec, r, p)


def focus_past_line(rec, r, p):
    """008f8f30 true: the ball's resting y past p's line +0x84."""
    mc, m = rec.mc, rec.w.match
    b = mc.u32(m + 0x68)
    rec.i8(m + 0x1f5, 0)
    rec.i32(m + 0x42408, r.choice(rec.w.players))
    rec.i16(p + 0x882, mc.u16(p + 0x882) & ~1)
    rec.i32(b + 0x40, mc.i32(p + 0x84) + r.choice([-200, -50, -1, 1, 50, 200]))
    rec.i32(b + 0x3ef4, r.choice([-3, -1, 0, 2, 10]))
    if r.random() < 0.5:
        rec.i16(m + 6, r.choice([0xd0, 0xd2, 0xd3, 0xd4, 0xdb]))


def focus_line(rec, r, p):
    """The commentary line: the player in the far box, his last action one
    of the six, the last line long ago."""
    mc, m = rec.mc, rec.w.match
    now = mc.i32(m + 0xb0)
    rec.i32(p + 0x94c, now - r.choice([0x51, 0x100]))
    rec.i8(p + 0x9c0, r.choice([0, 0, 1]))
    rec.i8(m + 0x1f5, 1)
    rec.i32(p + 0x8f4, r.choice(SET6 + [0]))
    x, y = L.edge_xy(r, mc, p, [0xb4], [0xdc])
    rec.i32(p + 0x48, x)
    rec.i32(p + 0x4c, y)


def focus_open(rec, r, p):
    """MATCH+0x144 set (0x932f27) with no pressure figure but the man
    +0x42410 and +0x150 set: the 0x455a flags and their tests."""
    mc, m = rec.mc, rec.w.match
    rec.i8(m + 0x1f5, 0)
    rec.i32(m + 0x42408, r.choice(rec.w.players))
    rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~7) | r.choice([2, 4, 6, 0]))
    rec.i8(m + 0x144, 1)
    rec.i8(p + 0x9bb, 1)
    rec.i32(p + 0x8b0, r.choice([0, 0, 5]))
    rec.i8(p + 0x8b8, r.choice([0, 1]))
    rec.i32(m + 0x42410, r.choice(rec.w.players))
    rec.i32(m + 0x150, r.choice([1, 1, 0]))
    rec.i32(m + 0x118, r.choice([0x75, 0x76, 0x77, 0x78]))


def focus_draws(rec, r, p):
    """Draws over one value (rand(1) = 0): the arrival-tick nudge."""
    rec.i32(p + 0xb90, r.choice([-4, -4, 0]))
    rec.i32(p + 0xb8c, r.choice([-1, -1, 0]))


def focus_near(rec, r, p):
    near_path(rec, r, p)


def focus_slot(rec, r, p):
    """The side's chaser (slot 0x108fb - p+0x74) late on a ball that comes
    down near the player: the 0x932786 block and its step back."""
    mc, m = rec.mc, rec.w.match
    now = mc.i32(m + 0xb0)
    rec.i8(p + 0x8a2, 1)
    rec.i32(m + 0x1ec, now + r.choice([3, 5, 10]))
    rec.i32(m + 0x423dc, 0)
    rec.i32(p + 0xb8c, r.choice([5, 10, 20]))
    slot = m + 4 * (0x108fb - mc.i8(p + 0x74))
    q = mc.u32(slot)
    if not q:
        q = r.choice(rec.w.players)
        rec.i32(slot, q)
    rec.i32(q + 0x8f4, r.choice(LATE5))
    rec.i32(q + 0x8d0, now + r.choice([1, 2, 3]))
    rec.i32(q + 0x34, now - 1)
    near_path(rec, r, p)


def focus_turn(rec, r, p):
    """The 0x933412 tests with a high ball and the ball heading away: the
    turn count's low-ball conditions."""
    mc, m = rec.mc, rec.w.match
    rec.i16(p + 0x882, mc.u16(p + 0x882) | 1)
    mgr = mc.u32(mc.u32(p + 0x6c) + 0x444)
    rec.i8(mgr + 0x878, 0)
    rec.i8(mgr + 0x890, 1)
    rec.i8(p + 0xb28, 1)
    rec.i8(m + 0x144, 0)
    rec.i8(p + 0x9c0, 0)
    rec.i8(m + 0x1f5, 0)
    rec.i32(m + 0x42408, r.choice(rec.w.players))
    box_path(rec, r, p, low=0.2)
    rec.i16(mc.u32(m + 0x68) + 0x3eec, r.randint(0, 359))


FOCUS = [focus_attack, focus_past_line, focus_line, focus_open, focus_draws, focus_near, focus_slot, focus_turn]


def gen_chase(rec, r):
    w = rec.w
    real_pow(rec.mc)
    install_stop(rec)
    if r.random() < 0.7:
        reseed(rec, r, MATCH_RANDOM)
    else:
        scripted_draws(rec, r, MATCH_RANDOM, k=40, zero=r.choice([0.2, 0.5, 0.8]))
    p = w.call['ecx'] if r.random() < 0.4 else r.choice(w.players)
    if r.random() < 0.9:
        chase_fuzz(rec, r, p)
    if r.random() < 0.6:
        for f in r.sample(FOCUS, r.choice([1, 1, 2])):
            f(rec, r, p)
    rec.put(w.cells, bytes(8))
    return [(CHASE410, p, [PROBE, w.cells])]


GEN = {0x0091f280: L.with_boundaries(gen_air, 3), 0x00932250: L.with_boundaries(gen_chase, 3)}
WEIGHT = {0x0091f280: 2.0, 0x00932250: 2.0}

GROUPS = {}
for _fn, _gen in GEN.items():
    for _k in range(0, 9, 2):
        GROUPS[f'm4-p3c2-{_fn:08x}-{_k}'] = (G2.snap_any(_fn, _k), _gen, WEIGHT[_fn])


# -- real call samples -> fixtures ----------------------------------------------

def write_real(fns):
    """Replay the 4a samples of fns (4.1.5 addresses) in the original; file
    the ones that reproduce as m4-p3c2-real-<fn>-<world>.json."""
    import collections
    import glob
    import json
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
        mc = ck.machine(w, doc['world_ref'])
        if not hasattr(mc, 'c2_hit'):
            from unicorn import UC_HOOK_CODE

            def seen(uc, addr, size, _, mc=mc):
                mc.c2_hit = True
            mc.uc.hook_add(UC_HOOK_CODE, seen, begin=CHASE_STOP, end=CHASE_STOP)
        for c in cases:
            fn = c['calls'][0]['fn']
            mc.c2_hit = False
            try:
                why = ck.run(w, c, doc['world_ref'])
            except check_samples.OracleError as e:
                why = str(e)[:100]
            if why is None and mc.c2_hit and fn == f'{CHASE415:08x}':
                why = 'reaches 00921510 (not ported)'
            st = stats[fn]
            if why is None:
                st[0] += 1
                c = dict(c)
                c['calls'] = [dict(c['calls'][0], ret=oracle_lib.ret_value(FNS[int(fn, 16)][2], c['eax']))]
                out[(fn, doc['world_ref'])].append(c)
            else:
                st[1] += 1
                st[2] = st[2] or f'{os.path.basename(f)}: {why}'
    for fn in want:
        for old in glob.glob(os.path.join(oracle_lib.OUT, f'm4-p3c2-real-{fn}-*.json')):
            os.remove(old)
    for (fn, ref), cases in out.items():
        wname = os.path.basename(ref)[:-5]
        group = f'm4-p3c2-real-{fn}-{wname}'
        doc = {'format': 2, 'exe': '4.1.5', 'group': group, 'world_ref': f'match-samples/{ref}', 'cases': cases}
        with open(os.path.join(oracle_lib.OUT, group + '.json'), 'w') as fh:
            json.dump(doc, fh, separators=(',', ':'))
    for fn in sorted(want):
        ok, bad, why = stats[fn]
        print(f'{fn}: {ok} reproduce, {bad} do not' + (f' (first: {why})' if why else ''))


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['samples']:
        fns = [int(a, 16) for a in argv[1:]] or sorted(FNS)
        write_real(fns)
    elif argv[:1] == ['cover']:
        fn = int(argv[1], 16)
        groups = [g for g in argv[2].split(',') if g] if len(argv) > 2 and argv[2] else \
            [g for g in GROUPS if g.startswith(f'm4-p3c2-{fn:08x}-')]
        n = int(argv[3]) if len(argv) > 3 else 500
        G2.GROUPS.update(GROUPS)
        G2.RETURNS.update(RETURNS)
        G2.cover(fn, FNS[fn][1], groups, n)
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
