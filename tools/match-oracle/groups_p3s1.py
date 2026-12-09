"""P3-S1 fixture groups: the shared functions brought to fn-verified in
stream S1, on cm0304.exe 4.1.5.

  m4-p3s1-ball-*   the ball's point and last tick (009581a0 point_at,
                   00958020 point_now, 00958740 last_tick), called on their
                   own in real match states (the M5 samples of groups_p3m1),
                   with and without a ball player, his action on and around
                   0x1c2 / 0x1c3, his +0x9c4 / +0x8ad, MATCH+0x6d8 odd and
                   negative, the path's first / last tick and the asked tick
                   on both sides of each, and out-pointers that alias
                   MATCH fields (callers pass MATCH+0x6d0..+0x6dc).

  m4-p3s1-clear-*  pass or clear (00920200) by an outfield player whose arc
                   for the clearance closes on itself: the arc's width 150
                   (+0xbd0 -1, MATCH+0x6d8 0, the ball's y in his own box
                   band but wide of it) and the shift |sV| = |20 - +0xc54|
                   also 150, so the arc's end meets its start (0092100x:
                   the whole circle, 36 steps of 10).

  m4-p3s1-air-*    the air challenge (0091f280) on P3-C2's cases with
                   thresholds its sampled mutants found unchecked: MATCH
                   +0x42414 small but not 0, the ball's +0x3f10 around 300 /
                   316 / 317, and the spot out of reach (reach 0) beyond the
                   player with the half-way height over 15 and the x
                   shortfall about 10.

P3-S2 added (same file):

  m4-p3s1-face-*   pass or clear (00920200): an unflipped player near his
                   own goal whose heading to (x, 0) and to (x, -1) differ
                   by the angle table's rounding, his own heading 90 off
                   one of them (the far end in view for one only: the 0x80
                   flag of path_risk).

  m4-p3s1-qgoal-*, -p351-*, -reachaim-*, -out50-*, -boxstop-*
                   choose challenge (0091cd80) on groups_p3d's root world:
                   the near opponent at his goal (0091ef68), the press
                   figure on 350 / 351 / 352 (0091f0be), the long reach's
                   bound press / 10 against 600 - cost - draw (0091de4f),
                   the score on 50 at 0091e8e4, and the box attack's draw
                   one under the stop figure (0091d78d / 0091d8c4). The
                   last four aim one draw of the call (aim(): run the call
                   once, find the draw made at a call site, read the
                   registers at a later address, rewrite that draw's state
                   cell).

  m4-p3s1-rk-*     restart move (00928d20) by kind: kind 7 order bits and
                   clamps, the nudged spot near the goal centre, kind 8's
                   second point and the man beside the picked-up one, kind
                   11's watched man, the wall test at 450, even pitch
                   lengths, kind 3's last role test, kind 4's runner and
                   side pick.

P3-S3 added (same file, m4-p3s1-rk-*): restart move's last open branch
directions: low57, along, nudge0, k7free, k4run, k1mark, wideclamp,
k2line, short, scatter, k12, k11o, k14link (see each rk_* docstring).
Several place a man or a field from a value read in a first, unrecorded
run of the original (peek(): the call is run once, a register or local
is read at an address, the machine is put back), as aim() does for draws.

  groups_p3s1.py cover <fn415> [n] [prefix]   branch-direction coverage

Functions are named by 4.1.0 address (oracle_lib.A maps them to 4.1.5).
"""
import collections
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p2l as L                                # noqa: E402
import groups_p3m1 as M1                              # noqa: E402
import groups_p3b2 as B2                              # noqa: E402
import groups_p3c2 as C2                              # noqa: E402
import groups_p3g2 as G2                              # noqa: E402
import groups_p3k1 as K1                              # noqa: E402
import groups_p3d as D                                # noqa: E402
import groups_p3g3 as G3                              # noqa: E402
import groups_p3g4 as G4                              # noqa: E402

# 4.1.5 -> (4.1.0, size, return kind)
FNS = {
    0x009581a0: (0x0094bf40, 306, None),
    0x00958020: (0x0094bdc0, 375, None),
    0x00958740: (0x0094c4e0, 32, 'u32'),
    0x00920200: (0x009160f0, 4878, None),
    0x0091f280: (0x00913bb0, 3886, 'i32'),
}
RETURNS = dict(M1.RETURNS)
RETURNS.update(B2.RETURNS)
RETURNS.update(C2.RETURNS)
RETURNS.update(G2.RETURNS)
for _f, (_a, _n, _k) in FNS.items():
    RETURNS[_a] = _k


def P_(r, q):
    return r.random() < q


# -- the ball's point and last tick ---------------------------------------------------

def gen_ball(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    b = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    if P_(r, 0.3):
        now += r.choice([-1, 1, 5, -5, r.randint(-50, 50)])
        rec.i32(m + 0xb0, now)
    # the holder
    h = 0 if P_(r, 0.35) else r.choice(w.players)
    rec.i32(m + 0x423f8, h)
    if h:
        act = mc.i32(h + 0x8f4)
        rec.i32(h + 0x8f4, r.choice([0x1c1, 0x1c2, 0x1c2, 0x1c3, 0x1c3, 0x1c4, act, act, 0x19b, 0]))
        f = mc.u32(h + 0x9c4)
        rec.i32(h + 0x9c4, r.choice([f & ~0x100, f | 0x100, 0xff, 0x200, 0x100, 0xfffffeff, 0]))
        rec.i8(h + 0x8ad, r.choice([0, 0, 1, 0x80, mc.u8(h + 0x8ad)]))
        if P_(r, 0.4):
            rec.i32(h + 0x34, r.choice([now, now + 1, now - 1, now + r.randint(2, 60), -1, -0x80000000]))
    rec.i32(m + 0x6d8, r.choice([-3, -1, 0, 1, 2, 3, 41, r.randint(-200, 200), mc.i32(m + 0x6d8)]))
    if P_(r, 0.5):
        rec.i32(m + 0x6e0, r.randint(-50, 1000))
        rec.i32(m + 0x6e4, r.randint(-50, 1500))
    # the path: first / last tick and entries that differ per index
    first = now - r.randint(0, 30)
    n = r.choice([0, 1, 2, r.randint(3, 40)])
    last = first + n
    if P_(r, 0.1):
        last = first - r.randint(1, 3)          # an empty path (last before first)
    rec.i32(b + 4, first)
    rec.i32(b + 8, last)
    for i in range(min(max(n, 0), 40) + 1):
        e = b + 0x58 + 16 * i
        rec.i32(e, r.randint(-100, 1000))
        rec.i32(e + 4, r.randint(-100, 1500))
        rec.i32(e + 8, r.randint(-10, 300))
        rec.i32(e + 12, r.getrandbits(32))
    cells = w.cells
    for k in range(8):
        rec.i32(cells + 4 * k, r.getrandbits(32))

    def outs():
        x = r.random()
        if x < 0.5:
            return [cells, cells + 4, cells + 8, cells + 12]
        if x < 0.8:
            # MATCH fields, as the callers pass them (the height at +0x6d8)
            return [m + 0x6d0, m + 0x6d4, m + 0x6d8, m + 0x6dc]
        o = [cells + 4 * k for k in range(4)]
        if x < 0.9:
            o[2] = m + 0x6d8
        else:
            # two outs on one cell, never x with y: ball_at_feet (008d1310)
            # reads *y only after writing *x, which its port does not
            # follow, and no caller passes x == y
            i, j = r.choice([(0, 2), (2, 0), (0, 3), (3, 0), (1, 2), (2, 1), (1, 3), (3, 1), (2, 3), (3, 2)])
            o[i] = o[j]
        return o

    calls = []
    for _ in range(r.randint(1, 4)):
        k = r.randrange(5)
        if k < 2:
            t = r.choice([first - 1, first, first + 1, last - 1, last, last + 1, now,
                          r.randint(first - 5, last + 5), -1, 0x7fffffff])
            calls.append((0x0094bf40, b, outs() + [t]))
        elif k < 4:
            calls.append((0x0094bdc0, b, outs()))
        else:
            if P_(r, 0.5):
                rec.i32(b + 8, r.choice([-1, -2, -0x80000000, 0, 1, 0x7fffffff, last]))
            calls.append((0x0094c4e0, b, []))
    return calls


# -- pass or clear: an arc that closes on itself ---------------------------------------

def gen_clear_circle(rec, r):
    calls = B2.gen_clear(rec, r)
    mc, m = rec.mc, rec.w.match
    p = calls[-1][1]
    Lh, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    rec.i8(p + 0x8af, 0)
    rec.i32(p + 0xbd0, -1)
    rec.i32(m + 0x6d8, 0)
    own = r.random() < 0.5
    rec.i32(m + 0x5ebc, team if own else opp)
    y = r.randint(0, 59)
    rec.i32(m + 0x6d4, y if own else Lh - y)
    rec.i32(m + 0x6d0, cx + r.choice([-1, 1]) * r.randint(101, 250))
    rec.i32(p + 0xc54, r.choice([-130, 170]) if r.random() < 0.85 else r.choice([-129, -131, 169, 171]))
    v = r.randint(0, 20)
    rec.i32(p + 0xc4c, v)
    rec.i32(p + 0xc50, r.choice([v - 1, v, v + 1]))
    return calls


# -- the air challenge: unchecked thresholds --------------------------------------------

def gen_air_edges(rec, r):
    calls = C2.GEN[0x0091f280](rec, r)
    mc, m = rec.mc, rec.w.match
    p = calls[-1][1]
    b = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    if r.random() < 0.3:
        rec.i32(m + 0x42414, r.choice([1, 2, 0x80, 0xff]))
    if r.random() < 0.4:
        rec.i32(b + 0x3f10, r.choice([299, 300, 301, 316, 317, 318]))
        rec.i32(m + 0x6d8, r.choice([15, 16, 20, 30]))
    if r.random() < 0.5:
        # out of reach, the spot beyond the player (0091f855)
        px, py = mc.i32(p + 0x48), mc.i32(p + 0x4c)
        rec.i32(m + 0xa0f38, 0)
        rec.i8(p + 0x5b, 0)
        rec.i32(p + 0x64, r.choice([1, 5, 11, 20]))
        dx = r.choice([8, 9, 10, 11, 12, r.randint(0, 20)])
        sx = px + r.choice([-dx, dx])
        rec.i32(m + 0x6d0, sx)
        rec.i32(m + 0x6d4, py + r.choice([10, 11, 15, 30, r.randint(1, 40)]))
        hs = r.choice([0, 8, 16, 20, 24, 28, 30])
        rec.i32(m + 0x6d8, hs + r.choice([0, 1, 2]))
        base, end = mc.i32(b + 4), mc.i32(b + 8)
        t = now - 1
        if base <= t <= end and t - base < 1000:
            e = b + 0x58 + (t - base) * 16
            rec.i32(e, sx)
            rec.i32(e + 8, hs + r.choice([0, 1, 2, 3]))
        if r.random() < 0.6:
            # keep *out to the end: a high spot (MATCH+0x6d8 over +0xbb0's
            # third + 19) sends it to 0091fc9c, where a player who played
            # 0x322 / 0x323 last tick returns 0 with *out as it stands
            # (and not over its third + 27, nor a free ball with MATCH
            # +0x42414 clear: those leave at 0091f4xx)
            rec.i32(p + 0xbb0, 10)
            rec.i32(m + 0x6d8, r.randint(24, 31))
            rec.i32(m + 0x42414, p)
            rec.i32(p + 0x8fc, now - 1)
            rec.i32(p + 0x8f4, r.choice([0x322, 0x323]))
            rec.i32(m + 0xa0f38, r.choice([0, 20, 40, 60]))
            rec.i32(p + 0xbe0, r.choice([10, 20, 30]))
            rec.i32(m + 0x6d4, py + r.choice([10, 11, 12, 13, 14, 20]))
            if base <= t <= end and t - base < 1000:
                rec.i32(b + 0x58 + (t - base) * 16 + 8, r.randint(8, 25))
    return calls


# -- pass or clear: facing the far end within a degree of the edge ---------------------

def _s16(v):
    v &= 0xffff
    return v - 0x10000 if v & 0x8000 else v


def _facing(h, t):
    d = abs(_s16(h - t))
    if d > 180:
        d = _s16(360 - d)
    return d <= 90


def gen_clear_face(rec, r):
    """gen_clear with an unflipped player (+0x5b 0) within 60 of his own
    goal (x +0x80, y +0x78) whose heading to the far end's centre (x, 0)
    and to (x, -1) differ by the angle table's rounding (y ending in 4),
    and his own heading +0x50 90 off one of them: the far end is in view
    for one and not the other, which decides path_risk's 0x80 flag."""
    calls = B2.gen_clear(rec, r)
    mc = rec.mc
    p = calls[-1][1]
    Lh, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
    rec.i8(p + 0x5b, 0)
    rec.i8(p + 0x8af, r.choice([0, 0, 1]))
    for _ in range(200):
        py = Lh + r.randint(-5, 5) * 10 + (4 - Lh % 10)
        dx = r.randint(-55, 55)
        if dx * dx + (py - Lh) ** 2 >= 55 * 55:
            continue
        rec.i32(p + 0x48, cx + dx)
        rec.i32(p + 0x4c, py)
        h0, h1 = K1.heading_to(mc, p, cx, 0), K1.heading_to(mc, p, cx, -1)
        if h0 == h1:
            continue
        hs = [(t + s) % 360 for t in (h0, h1) for s in (-91, -90, 90, 91)]
        hs = [h for h in hs if _facing(h, h0) != _facing(h, h1)]
        if hs:
            rec.i16(p + 0x50, r.choice(hs))
            break
    return calls


# -- choose challenge: the near opponent at his goal ------------------------------------

def f_q_goal(rec, r, p):
    """After groups_p3d's f_box and f_ac4: the opponent p goes for (+0xac4)
    stands at the goal he attacks (00905080 small, so the 0091ef68 bound
    (00905080 - 20) * 20 is at or under 0) and the player himself away
    from his own goal (00905040 over +0x8c8 / 8 + 120)."""
    mc = rec.mc
    q = mc.u32(p + 0xac4)
    if not q:
        return
    Lq, cq = mc.i32(q + 0x78), mc.i32(q + 0x80)
    gy = Lq if mc.u8(q + 0x5b) else 0
    d = r.choice([0, 5, 10, 19, 20, 21, 25, r.randint(0, 60)])
    rec.i32(q + 0x48, cq + r.randint(-d, d))
    rec.i32(q + 0x4c, gy - d if gy else d)
    if r.random() < 0.8:
        Lp = mc.i32(p + 0x78)
        own = Lp if mc.u8(p + 0x5b) == 0 else 0
        y = r.randint(400, Lp // 2 + 300)
        rec.i32(p + 0x4c, Lp - y if own else y)
        rec.i32(p + 0x48, mc.i32(p + 0x80) + r.randint(-200, 200))
    if r.random() < 0.5:
        rec.i16(p + 0x882, mc.u16(p + 0x882) & ~1)


def _plain_press(rec, r, p, v):
    """The spot's distance +0x6dc as the frame's press figure (+0x14) to the
    end: the ball's last bounce not after +0x3f20 and its first tick +4 eight
    or more before now (no B0 additions)."""
    mc, m = rec.mc, rec.w.match
    ball = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    rec.i32(m + 0x6dc, v)
    rec.i32(ball + 0x3f20, mc.i32(ball + 8) + r.choice([0, 1, 5]))
    rec.i32(ball + 4, now - r.choice([8, 9, 12, 20]))


def f_p351(rec, r, p):
    """Nobody to go for (no holder, +0xac4 0) and the press figure on 350 /
    351 / 352, a large cost and small +0xbd0 / +0xbd4 (the score -cost^2
    under -150), the player near his own end: 0091f0be's bound."""
    mc, m = rec.mc, rec.w.match
    rec.i32(m + 0x423f8, 0)
    rec.i32(p + 0xac4, 0)
    rec.i8(p + 0x8a2, 0)
    rec.i32(m + 0x6d8, r.choice([0, 1, 2, 5]))
    _plain_press(rec, r, p, r.choice([350, 351, 351, 352]))
    rec.i32(p + 0x64, r.choice([5, 7, 8, 9, 9]))
    for o in (0xbd0, 0xbd4):
        rec.i32(p + o, r.choice([-1, -1, 0, 1]))
    rec.i16(p + 0x882, mc.u16(p + 0x882) | r.choice([0, 1]))
    gy = mc.i32(p + 0x78) if mc.u8(p + 0x5b) == 0 else 0
    rec.i32(p + 0x4c, abs(gy - r.randint(0, 299)))


def f_reach600(rec, r, p):
    """An opponent holds the ball, no lunge, the press figure just over 700
    (the lateness penalty small: +0xbd4 large) and a large pressure: the
    long reach (0091dde3) and its bound press / 10 against 600 - cost -
    draw (gen_reach_aimed aims the draw)."""
    mc, m, w = rec.mc, rec.w.match, rec.w
    team = mc.u32(p + 0x6c)
    rec.i32(m + 0x423f8, r.choice([q for q in w.players if mc.u32(q + 0x6c) != team]))
    rec.i8(p + 0x8a2, 0)
    rec.i16(p + 0x882, mc.u16(p + 0x882) & ~1)
    rec.i32(m + 0x6d8, r.choice([0, 1, 2]))
    rec.i8(p + 0x9bb, 1)
    rec.i32(p + 0x8b0, r.choice([600, 1000, 2000]))
    rec.i32(p + 0x64, r.choice([0, 0, 1, 2]))
    rec.i32(p + 0xbd4, r.choice([100, 1000]))
    _plain_press(rec, r, p, r.randint(701, 900))


# -- aiming one draw of a call at a bound ------------------------------------------------

CHALLENGE = 0x0091cd80
FEET = 0x00dbf120               # Mv FEET: the foot offsets per heading (0x3c bytes each)


def _regs(uc):
    from unicorn.x86_const import (UC_X86_REG_EAX, UC_X86_REG_EBX, UC_X86_REG_ECX, UC_X86_REG_EDX,
                                   UC_X86_REG_ESI, UC_X86_REG_EDI, UC_X86_REG_EBP, UC_X86_REG_ESP)
    names = {'eax': UC_X86_REG_EAX, 'ebx': UC_X86_REG_EBX, 'ecx': UC_X86_REG_ECX, 'edx': UC_X86_REG_EDX,
             'esi': UC_X86_REG_ESI, 'edi': UC_X86_REG_EDI, 'ebp': UC_X86_REG_EBP, 'esp': UC_X86_REG_ESP}
    out = {}
    for k, v in names.items():
        x = uc.reg_read(v)
        out[k] = x - (1 << 32) if x & 0x80000000 else x
    return out


def aim(rec, call, site, at, want, fn=CHALLENGE, size=9438):
    """Run the call once in the original without recording it (as
    groups_p2l.probe_draws), find the first draw of the match RANDOM made
    from the call instruction `site` of fn, and the registers at `at` after
    it; want(regs, r0, n) gives the tempered value that draw should read
    (r0 its present result, n its range) or None. That state cell is then
    written, so only this one draw changes. Returns True when aimed."""
    from unicorn import UC_HOOK_CODE
    from unicorn.x86_const import UC_X86_REG_ECX, UC_X86_REG_ESP
    mc = rec.mc
    st0 = rec.w.match + L.MATCH_RANDOM + 4
    s = {'last': None, 'draw': None, 'regs': None}

    def h_fn(uc, addr, sz, _):
        s['last'] = addr
        if addr == at and s['draw'] is not None and s['regs'] is None:
            s['regs'] = _regs(uc)

    def h_get(uc, addr, sz, _):
        if s['draw'] is not None or s['last'] != site:
            return
        st = uc.reg_read(UC_X86_REG_ECX)
        if st != st0:
            return
        n = int.from_bytes(uc.mem_read(uc.reg_read(UC_X86_REG_ESP) + 4, 4), 'little', signed=True)
        idx = int.from_bytes(uc.mem_read(st + 0x9c0, 4), 'little')
        s['draw'] = (idx - 1, n) if idx else (None, n)
    hs = [mc.uc.hook_add(UC_HOOK_CODE, h_fn, begin=fn, end=fn + size),
          mc.uc.hook_add(UC_HOOK_CODE, h_get, begin=L.RANDOM_GET_415, end=L.RANDOM_GET_415)]
    try:
        mc.call(call[0], call[2], ecx=call[1])
    except oracle_lib.OracleError:
        pass
    finally:
        for h in hs:
            mc.uc.hook_del(h)
    for page in rec.dirty:
        mc.write(page << 12, bytes(rec.reference(page)))
    for a, hx in rec.writes:
        mc.write(a, bytes.fromhex(hx))
    mc.brk = rec.w.end
    mc.sizes = dict(rec.w.sizes)
    if s['draw'] is None or s['regs'] is None or s['draw'][0] is None:
        return False
    cell, n = s['draw']
    if n <= 0:
        return False
    r0 = L._draw(L._temper(mc.u32(st0 + 4 * cell)), n)
    y = want(s['regs'], r0, n)
    if y is None or not 0 <= y <= 0x7fffffff:
        return False
    rec.i32(st0 + 4 * cell, L._untemper(y))
    return True


def y_for(v, n):
    """The smallest tempered value that draws v below n."""
    return -((-v << 31) // n)


def gen_reach_aimed(rec, r):
    """f_reach600's cases with the pressure draw at 0091de10 aimed so that
    600 - cost - draw lands on press / 10 - 1 (an even one now and then:
    the |1 mutant), on it or one over."""
    calls = D.root_call(rec, r, force=f_reach600)
    d = r.choice([-1, -1, 0, 1])

    def want(g, r0, n):
        v = r0 + g['ecx'] - g['eax'] - d
        return y_for(v, n) if 0 <= v < n else None
    aim(rec, calls[-1], 0x0091de10, 0x0091de4d, want)
    return calls


def gen_out50(rec, r):
    """An opponent holds the ball (B10, 0091e518), the restart spot in the
    box p attacks but not one he may attack (+0x882 bit 0 clear), the
    holder's own draws 0 (+0xbb8 -1) and his +0x9bc low: the score is
    roll(+0xbdc) * draw(+0x344) * cost, aimed at 50 (draw(+0x344) at 1,
    roll(+0xbdc) at 50 / cost), so 0091e8e4's bound (score < 50) is met
    exactly; the holder far from his goal (the bound after it)."""
    def force(rec, r, p):
        mc, m, w = rec.mc, rec.w.match, rec.w
        team = mc.u32(p + 0x6c)
        h = r.choice([q for q in w.players if mc.u32(q + 0x6c) != team])
        rec.i32(m + 0x423f8, h)
        rec.i32(p + 0xac4, r.choice([0, h]))
        rec.i8(p + 0x8a2, 0)
        rec.i16(p + 0x882, mc.u16(p + 0x882) & ~1 & ~r.choice([0, 6]))
        rec.i32(m + 0x6d8, r.choice([0, 1, 2]))
        rec.i32(m + 0x6dc, r.choice([50, 100, 200, 300]))
        x, y, _ = D.box_point(mc, m, p, r, 1.0)
        rec.i32(m + 0x6d0, x)
        rec.i32(m + 0x6d4, y)
        rec.i32(h + 0xbb8, -1)
        rec.i32(h + 0x9bc, r.choice([-300, -250, -201]))
        rec.i32(p + 0x344, 2)
        rec.i32(p + 0xbdc, 60)
        rec.i32(p + 0x64, r.choice([0, 1, 2, 5]))
        rec.i32(p + 0xb90, r.choice([5, 20, 100]))
        rec.i32(p + 0xbb4, r.choice([-1, 0, 5]))
        Lp, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
        own = Lp if mc.u8(p + 0x5b) == 0 else 0
        py = r.randint(200, Lp - 200)
        rec.i32(p + 0x4c, py)
        rec.i32(p + 0x48, cx + r.randint(-200, 200))
        rec.i32(h + 0x4c, py + r.choice([-1, 1]) * r.randint(30, 200))
        rec.i32(h + 0x48, mc.i32(p + 0x48) + r.randint(-50, 50))
    calls = D.root_call(rec, r, force=force)
    aim(rec, calls[-1], 0x0091e552, 0x0091e557, lambda g, r0, n: y_for(1, n))

    def want(g, r0, n):
        e = g['edi']
        return y_for(50 // e, n) if e > 0 and 50 % e == 0 and 50 // e < n else None
    aim(rec, calls[-1], 0x0091e541, 0x0091e546, want)
    return calls


def gen_box_stop(rec, r):
    """The box attack (B5: groups_p3d's f_box), no +0x8a2, every roll of
    +0xb90 0 (+0xb90 -4), and either an opponent holding the ball or (from
    0xd2) the man p goes for (+0xac4) close by, who is also p's +0x998 (the
    stop figure's first formula). The draw below 40 before the stop figure
    (0091d78d / 0091d8c4) is aimed one under it: for the holder, at a value
    that a range of 41 would draw one higher (on the figure itself)."""
    side = r.choice(['holder', 'ac4'])

    def force(rec, r, p):
        mc, m, w = rec.mc, rec.w.match, rec.w
        D.f_box(rec, r, p)
        team = mc.u32(p + 0x6c)
        q = r.choice([x for x in w.players if mc.u32(x + 0x6c) != team])
        rec.i8(p + 0x8a2, 0)
        rec.i32(p + 0xb90, -4)
        rec.i32(m + 0x6dc, r.choice([50, 100, 200, 300]))
        rec.i32(m + 0x6d8, r.choice([0, 1, 2]))
        rec.i32(p + 0x64, r.choice([0, 1, 2, 5]))
        rec.i32(p + 0xbcc, r.choice([0, 25, 50, 100]))
        if side == 'holder':
            rec.i32(m + 0x423f8, q)
            if r.random() < 0.3:
                rec.i32(p + 0x998, q)
        else:
            rec.i32(m + 0x423f8, 0)
            rec.i16(m + 6, r.choice([0xd2, 0xdb, 0xe0]))
            rec.i32(p + 0xac4, q)
            rec.i32(q + 0x64, r.choice([0, 1, 5]))
            # at his feet (0x8cd4f0 with 1 measures from the heading's foot offset)
            o = FEET + _s16(mc.u16(p + 0x50)) * 0x3c
            rec.i32(q + 0x48, mc.i32(p + 0x48) + mc.i32(o) + r.choice([0, 3, 5, -4]))
            rec.i32(q + 0x4c, mc.i32(p + 0x4c) + mc.i32(o + 4) + r.choice([0, 3, -5]))
            rec.i32(p + 0x998, q if r.random() < 0.8 else 0)
    calls = D.root_call(rec, r, force=force)
    if side == 'holder':
        def want(g, r0, n):
            sf = g['eax']
            if not 1 <= sf <= n:
                return None
            y = y_for(sf, n + 1)
            return y if L._draw(y, n) == sf - 1 else None
        aim(rec, calls[-1], 0x0091d78d, 0x0091d7a8, want)
    else:
        def want(g, r0, n):
            sf = g['eax']
            return y_for(sf - 1, n) if 1 <= sf <= n else None
        aim(rec, calls[-1], 0x0091d8c4, 0x0091d8dc, want)
    return calls


# -- restart_move (00928d20): cases for its sampled mutants ------------------------------

def _rk_parts(rec, calls):
    w, mc, m = rec.w, rec.mc, rec.w.match
    p = calls[-1][1]
    team = mc.u32(p + 0x6c)
    mates = [q for q in w.players if mc.u32(q + 0x6c) == team and q != p]
    opp = [q for q in w.players if mc.u32(q + 0x6c) != team]
    return mc, m, p, team, mates, opp


def rk_k7(rec, r):
    """Kind 7 for p's side (+0xaa7): +0xc70 bit 0 with and without bit 11
    (0092e5fe tests bit 11 only), and bit 12 for a flipped p with the other
    side's +0x52c man at and around his end less 50 (the y clamp)."""
    calls = G3.gen_k7812(rec, r)
    mc, m, p, team, mates, opp = _rk_parts(rec, calls)
    rec.i32(m + 0x5ec4, 7)
    rec.i8(p + 0xaa7, 1)
    if r.random() < 0.5:
        rec.i32(p + 0xc70, r.choice([1, 1, 0x801, 0x101, 0x201, 0x401, 0x4001]))
    else:
        rec.i32(p + 0xc70, 0x1000)
        rec.i8(p + 0x5b, r.choice([1, 1, 0]))
        k = mc.u32(mc.u32(p + 0x70) + 0x52c)
        if k:
            Lp = mc.i32(p + 0x78)
            y = r.choice([Lp - 51, Lp - 50, Lp - 49, Lp - 20, Lp, 49, 50, 51, 20])
            rec.i32(k + 0x4c, y)
    return calls


def rk_nudge(rec, r):
    """Kind 7 for the other side with +0xc70 bit 4 and +0xafc 1..3 (the
    nudged spot, 0092efb0), the spot within 100 of the goal centre at p's
    unflipped end (the step is that distance, at most 100)."""
    calls = G3.gen_k7812(rec, r)
    mc, m, p, team, mates, opp = _rk_parts(rec, calls)
    rec.i32(m + 0x5ec4, 7)
    rec.i8(p + 0xaa7, 0)
    rec.i32(p + 0xc70, 0x10)
    rec.i32(p + 0xafc, r.choice([1, 2, 3]))
    Lp, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
    e = Lp if mc.u8(p + 0x5b) == 0 else 0
    d = r.choice([0, 20, 50, 70, 99, 100, 101])
    rec.i32(m + 0x6e0, cx + r.randint(-d, d))
    rec.i32(m + 0x6e4, e - d if e else d)
    if r.random() < 0.5:
        rec.i8(p + 0x84, r.choice([0, 1, 0x10]))
    return calls


def rk_k8(rec, r):
    """Kind 8 for the other side with the spot on or left of the goal
    centre (the second point from x 0, 0092ec6x) and no order bits, so the
    end point is halfway between the spot and that second point."""
    calls = G3.gen_k7812(rec, r)
    mc, m, p, team, mates, opp = _rk_parts(rec, calls)
    rec.i32(m + 0x5ec4, 8)
    rec.i8(p + 0xaa7, 0)
    rec.i32(p + 0xc70, r.choice([0, 0, 8, 0x10]))
    cx = mc.i32(p + 0x80)
    rec.i32(m + 0x6e0, cx - r.choice([0, 1, 2, 50, 200, 370]))
    if r.random() < 0.7:
        rec.i32(p + 0xaac, 0)
    if r.random() < 0.6:
        # the second point's target (00919f20 for x 0 / the touchline) on
        # its path that measures x against it: bits 1-2 of +0x882 without a
        # line bit, MATCH+0x6c8 bits 14 and 17, the manager's counts in
        # order and no +0x880 (0091a0xx: x less the ball's x, into the
        # scratch global)
        rec.i16(p + 0x882, r.choice([2, 4, 6, 0x42, 0x24]))
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x24000)
        g = mc.u32(team + 0x444)
        if g:
            rec.i8(g + 0x880, 0)
            n = r.choice([0, 1, 2])
            rec.i32(g + 0x8c4, n)
            rec.i32(g + 0x8c8, n + r.choice([0, 1]))
    return calls


def rk_k11(rec, r):
    """Kind 11 for p's side: the watched man (+0xac4) with no partner, his
    +0x882 bit 0 with a line bit but not bits 1-2 (008f3df0 with mask 6
    clear, with mask 7 set), or bits 1-2 and a line bit, p's own clear."""
    calls = G3.gen_k111314(rec, r)
    mc, m, p, team, mates, opp = _rk_parts(rec, calls)
    rec.i32(m + 0x5ec4, 11)
    rec.i8(p + 0xaa7, 1)
    w_ = r.choice(mates + opp[:2]) if mates else 0
    if w_:
        rec.i32(p + 0xac4, w_)
        rec.i32(w_ + 0x894, 0)
        rec.i16(w_ + 0x882, r.choice([0x101, 0x201, 0x401, 0x102, 0x204, 0x406, 0x1, 0x2]))
        rec.i16(p + 0x882, mc.u16(p + 0x882) & ~0x707)
        if mates and r.random() < 0.6:
            # w linked to a taker (+0x890): his point's role byte comes from
            # that man unless the own flag of 00919f20 is set
            k = r.choice([q for q in mates + opp if q != w_])
            rec.i32(w_ + 0x890, k)
            rec.i8(k + 0x8a6, r.choice([1, 4, 7, 0, 2]))
            rec.i8(k + 0x831, r.randint(0, 15))
            rec.i8(w_ + 0x831, r.randint(0, 15))
    return calls


def rk_wall(rec, r):
    """Kinds 13 / 14 for the other side with the spot's y on 449 .. 451 from
    either end (the 450 test of wallOrMark, 0x1c2)."""
    calls = G3.gen_k111314(rec, r)
    mc, m, p, team, mates, opp = _rk_parts(rec, calls)
    rec.i32(m + 0x5ec4, r.choice([13, 14, 11]))
    rec.i8(p + 0xaa7, 0)
    Lp = mc.i32(p + 0x78)
    y = r.choice([449, 450, 451, 452])
    rec.i32(m + 0x6e4, r.choice([y, Lp - y]))
    rec.i32(p + 0xb90, r.choice([0, 5, 10]))
    rec.i32(m + 0x42428, 0)
    rec.i32(m + 0x42424, 0)
    return calls


def rk_even(rec, r):
    """Kinds 2 and 4 with an even pitch length +0x78 for p (the |1 of
    L - 400 and L - 300 shows only on even lengths)."""
    calls = G4.GEN[r.choice(['k2', 'k4'])](rec, r)
    mc, m, p, team, mates, opp = _rk_parts(rec, calls)
    rec.i32(p + 0x78, mc.i32(p + 0x78) + r.choice([1, -1]))
    if r.random() < 0.5:
        rec.i8(p + 0x5b, r.choice([0, 1]))
    if r.random() < 0.5:
        rec.i8(p + 0xaa7, 0)
    return calls


def rk_k3(rec, r):
    """Kind 3 with +0x882 0x140 / 0x240 / 0x440 (+0x100): the last role test
    of the run (008f3ee0 with 0x100 / 0x400) after the others fail."""
    calls = G4.GEN['k3'](rec, r)
    mc, m, p, team, mates, opp = _rk_parts(rec, calls)
    rec.i16(p + 0x882, r.choice([0x140, 0x140, 0x340, 0x540, 0x440, 0x640]))
    return calls


def rk_k4(rec, r):
    """Kind 4 for the other side: the team's runner (+0x59c) free and p
    about 250 / 350 from his target point (the partner test of
    otherSide4), and opponents on 0x70d / 0x6a9 for the side pick with
    p's +0x882 bits 1-2 and a line bit."""
    calls = G4.GEN['k4'](rec, r)
    mc, m, p, team, mates, opp = _rk_parts(rec, calls)
    if r.random() < 0.5:
        for q in opp:
            rec.i32(q + 0x8f4, r.choice([0x70d, 0x6a9, 0x70d, mc.i32(q + 0x8f4)]))
        rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~1) | r.choice([0x102, 0x204, 0x406]))
    if mates and r.random() < 0.6:
        q = r.choice(mates)
        rec.i32(team + 0x59c, q)
        rec.i32(q + 0x894, 0)
        rec.i32(p + 0x890, 0)
        rec.i32(p + 0xbf4, r.choice([5, 10]))
        rec.i32(p + 0x8f4, r.choice([0x4b5, 0x1c4, mc.i32(p + 0x8f4)]))
        d = r.choice([240, 249, 250, 251, 260, 340, 349, 350, 351, 360])
        rec.i32(p + 0x48, mc.i32(q + 0x48) + r.choice([-d, d, 0]))
        rec.i32(p + 0x4c, mc.i32(q + 0x4c) + r.choice([0, r.randint(-30, 30)]))
    return calls


def rk_beside(rec, r):
    """Kind 8 for the other side ending beside the man p picks up (0092f80c,
    besideKept): the opponents fresh (+0x24 at or after the period start)
    with their +0x4c 20 .. 60 beyond their +0x3c towards p's end, so the
    point beside the man lands within 10 of his +0x3c (the clamp to it);
    now and then a flipped p with the man's +0x3c at 191 and the spot at
    y 381 (the clamp to 181 against the edge 200 short of the spot)."""
    calls = G3.gen_k7812(rec, r)
    mc, m, p, team, mates, opp = _rk_parts(rec, calls)
    rec.i32(m + 0x5ec4, r.choice([8, 8, 12]))
    rec.i8(p + 0xaa7, 0)
    rec.i32(p + 0xc70, r.choice([0, 0, 0x10, 0x20]))
    up = r.random() < 0.6
    rec.i8(p + 0x5b, 1 if up else 0)
    per = mc.u32(m + 0x78)
    edge = up and r.random() < 0.4
    if edge:
        rec.i32(m + 0x6e4, 381)
    for q in opp:
        if per:
            rec.i32(q + 0x24, mc.i32(per + 0xa0) + r.choice([0, 1, 5]))
        y3 = 191 if edge else r.randint(150, mc.i32(p + 0x78) - 150)
        k = r.choice([20, 30, 40, 60, 5])
        rec.i32(q + 0x3c, y3)
        rec.i32(q + 0x4c, y3 + (k if up else -k))
    return calls


def rk_tail(rec, r):
    """groups_p3g2's tail cases with one of MATCH+0x100 .. +0x10c (ticks of
    recent stoppages) at or after now (00932185 ..: the speed figure's
    draw is then not weighed against p's distance)."""
    calls = G2.GROUPS['m4-p3g2-00928d20-tail-0'][1](rec, r)
    m = rec.w.match
    now = rec.mc.i32(m + 0xb0)
    for o in (0x100, 0x104, 0x108, 0x10c):
        rec.i32(m + o, now - r.choice([1, 5, 100]))
    o = r.choice([0x100, 0x104, 0x108, 0x10c, None])
    if o is not None:
        rec.i32(m + o, now + r.choice([0, 1, 5]))
    if r.random() < 0.5:
        rec.i32(m + 0x423f8, 0)
    return calls


def rk_k3wrap(rec, r):
    """Kind 3's run at base 340 (+0x882 0x830: the 0x800 test of 008f3e90 on
    the far side of the spot, a flipped p) turned again by the fresh
    MATCH+0x423f8 man's draw (from 0xd2: his +0x988 more than 16 ticks
    old): 340 + 9 + 19 passes 359 (0092c6a7)."""
    calls = G4.GEN['k3'](rec, r)
    mc, m, p, team, mates, opp = _rk_parts(rec, calls)
    rec.i16(p + 0x882, r.choice([0x830, 0x830, 0x810, 0x820]))
    rec.i8(p + 0x5b, r.choice([1, 1, 0]))
    k = r.choice(rec.w.players)
    rec.i32(m + 0x423f8, k)
    rec.i32(k + 0x988, mc.i32(m + 0xb0) - r.choice([17, 20, 100]))
    rec.i16(m + 6, r.choice([0xd2, 0xdc, 0xe0]))
    return calls


RK = {'k7': rk_k7, 'nudge': rk_nudge, 'k8': rk_k8, 'k11': rk_k11, 'wall': rk_wall,
      'even': rk_even, 'k3': rk_k3, 'k4': rk_k4, 'beside': rk_beside, 'tail': rk_tail, 'k3wrap': rk_k3wrap}


# -- P3-S3: restart_move's last open branch directions ------------------------------------

ROOT = 0x00928d20
ROOT_SIZE = 0x932208 - 0x928d20


def peek(rec, call, at, grab, nth=1, arm=None):
    """Run the call once in the original without recording it (as aim()),
    and return grab(uc, regs) at the nth arrival at `at` (counted after the
    first arrival at `arm` when given; None when the run never gets
    there). The machine is put back as the recorder left it."""
    from unicorn import UC_HOOK_CODE
    mc = rec.mc
    s = {'n': 0, 'out': None, 'armed': arm is None}

    def h(uc, addr, sz, _):
        if not s['armed']:
            return
        s['n'] += 1
        if s['n'] == nth:
            s['out'] = grab(uc, _regs(uc))

    def ha(uc, addr, sz, _):
        s['armed'] = True
    hks = [mc.uc.hook_add(UC_HOOK_CODE, h, begin=at, end=at)]
    if arm is not None:
        hks.append(mc.uc.hook_add(UC_HOOK_CODE, ha, begin=arm, end=arm))
    try:
        mc.call(call[0], call[2], ecx=call[1])
    except oracle_lib.OracleError:
        pass
    finally:
        for hk in hks:
            mc.uc.hook_del(hk)
    for page in rec.dirty:
        mc.write(page << 12, bytes(rec.reference(page)))
    for a, hx in rec.writes:
        mc.write(a, bytes.fromhex(hx))
    mc.brk = rec.w.end
    mc.sizes = dict(rec.w.sizes)
    return s['out']


def _rd(uc, a):
    return int.from_bytes(uc.mem_read(a & 0xffffffff, 4), 'little', signed=True)


def figure_one(rec, r, mc, team, v=1):
    """B0 sets the team's restart figure +0x57c from 009673b0 handed the
    manager; with the manager's +0x890 set it is that figure (at least 1
    with more than 10 minutes left): make it v (as groups_p3g4's kind-4
    case does), so +0x57c ends on 1 and the figure-1 tests go the other
    way."""
    g = mc.u32(team + 0x444)
    if not g:
        return
    rec.i8(g + 0x890, 1)
    mg = mc.u32(g + 0x68)
    if not mg:
        return
    k = mc.i32(mg + 0x5ec4)
    if k == 4:
        t = mc.u32(mc.u32(g + 0x6c) + 0x444) if mc.u32(g + 0x6c) else 0
        tgt = t + 0x8c4 if t else 0
    else:
        t = mc.u32(mc.u32(g + 0x70) + 0x444) if mc.u32(g + 0x70) else 0
        tgt = (t + (0x8b0 if k in (1, 9, 10) else 0x8b8)) if t else 0
    if tgt:
        rec.i32(tgt, v)


def rk_low57(rec, r):
    """The goal orders (goalOrders) of kinds 1 / 10, 9, 7, 8 and 12 for
    p's side with p's figure (00904d70: +0xb00, else +0xb04) 1 and the
    team's +0x57c 1 (figure_one): the opponents' line is not taken
    (0092a5 / 0092ea0b / 0092f3de / 0092fc24 / 009307d5 fall through);
    now and then nobody the chaser search (00908c00) accepts (every
    opponent with +0xac0), the period old (0092f4a0)."""
    kind = r.choice([1, 10, 9, 7, 8, 12])
    calls = (G3.gen_k19 if kind in (1, 9, 10) else G3.gen_k7812)(rec, r)
    mc, m, p, team, mates, opp = _rk_parts(rec, calls)
    rec.i32(m + 0x5ec4, kind)
    rec.i8(p + 0xaa7, 1)
    rec.i16(p + 0x882, mc.u16(p + 0x882) & ~1)
    if kind in (1, 9, 10):
        rec.i32(p + 0xc70, r.choice([0x2000000, 0x4000000, 0x6000000]))
    else:
        rec.i32(p + 0xc70, r.choice([0x100, 0x200, 0x300]))
    rec.i32(p + 0xac4, 0)
    mark = r.choice([1, 1, 1, 0, 2])
    rec.i32(p + 0xb00, mark)
    rec.i32(p + 0xb04, mark)
    figure_one(rec, r, mc, team, r.choice([1, 1, 1, 0, 2]))
    if r.random() < 0.4:
        for q in opp:
            rec.i32(q + 0xac0, 1)
        per = mc.u32(m + 0x78)
        if per:
            rec.i32(per + 0xa0, mc.i32(m + 0xb0) - r.choice([17, 50, 500]))
    return calls


def rk_along(rec, r):
    """Kind 7 for p's side, order bits 8-9 with p's figure (+0xb04) over
    the team's (goalOrders' far end, 0092eb90): the point between the goal centre and p's target (alongSpot, 0092ebb2)
    with the spot moved next to it (peeked at 0092ebcc: x0 in edi) and
    within 200 of p's far end, so the point starts within 100 of the spot
    and on the goal's heading: the walk of 30 a step (0092ec40..0092ecd9)
    runs, both ways of the spot."""
    calls = G3.gen_k7812(rec, r)
    mc, m, p, team, mates, opp = _rk_parts(rec, calls)
    rec.i32(m + 0x5ec4, 7)
    rec.i8(p + 0xaa7, 1)
    rec.i32(p + 0xc70, r.choice([0x100, 0x200, 0x300]))
    rec.i16(p + 0x882, mc.u16(p + 0x882) & ~1)
    rec.i32(p + 0xb04, r.choice([50, 1000]))
    L_ = mc.i32(p + 0x78)
    up = mc.u8(p + 0x5b) != 0
    end = L_ if up else 0
    for _ in range(3):
        x0 = peek(rec, calls[-1], 0x0092ebcc, lambda uc, g: g['edi'])
        if x0 is None:
            break
        h = r.choice([10, 30, 60, 90, 120, 150, 190])
        rec.i32(m + 0x6e4, end - h if up else h)
        rec.i32(m + 0x6e0, x0 + r.choice([-45, -25, -10, -1, 0, 1, 10, 25, 45]))
    return calls


def rk_nudge0(rec, r):
    """rk_nudge's case with the spot on the goal centre a goal depth behind
    p's end (008c6240): the nudged heading (008d0750) from it to that very
    point leaves its second answer untouched (0092efee)."""
    calls = rk_nudge(rec, r)
    mc, m, p, team, mates, opp = _rk_parts(rec, calls)
    depth = mc.i32(m + 0xa0da0)
    L_ = mc.i32(p + 0x78)
    y = depth + L_ if mc.u8(p + 0x5b) == 0 else -depth
    if r.random() < 0.7:
        rec.i32(m + 0x6e0, mc.i32(p + 0x80))
        rec.i32(m + 0x6e4, y)
    return calls


def rk_k7free(rec, r):
    """Kind 7 for the other side ending beside the man p picks up
    (kind7Free, 0092f195): that man's y moved (peeked: p's point y in esi,
    the second point's y in edx at 0092f1a3) so p's point is more than 40
    short of the second point, or within 40 of it (the clamps at 0092f1bc
    / 0092f1e5)."""
    calls = rk_beside(rec, r)
    mc, m, p, team, mates, opp = _rk_parts(rec, calls)
    rec.i32(m + 0x5ec4, 7)
    rec.i32(p + 0xc70, r.choice([0, 0, 8]))
    got = peek(rec, calls[-1], 0x0092f1a3, lambda uc, g: (g['esi'], g['edx'], _rd(uc, g['ebp'] + 0xaac)))
    if got:
        y, y2, q = got
        up = mc.u8(p + 0x5b) != 0
        want = y2 + (-r.choice([41, 45, 60, 100]) if up else r.choice([39, 30, 10, 0]))
        d = want - y
        rec.i32(q + 0x4c, mc.i32(q + 0x4c) + d)
        rec.i32(q + 0x3c, mc.i32(q + 0x3c) + d)
    return calls


def rk_k4run(rec, r):
    """Kind 4 for the other side (MATCH+0x5ec0 not p's team), the manager's
    side men not p, no team runner: p follows +0xaa8 on his 0x19b run
    (fresh, MATCH+0x6c8 bit 14, in his far box by +0x3c, no +0xac0) with a
    line role (008f3df0), so 00928c40 measures the man against p's target
    point for the spot (peeked at 00928c71 after the call at 0092de8c): the
    man put within 200 of it (0092de96 falls through) or far; for the far
    ones now and then p linked (+0x890) to a man not on the pitch with
    +0x89c and the new taker's +0x89c clear, so 00910860 inside 00928c40
    drops the link and +0xaa8 ends 0 (0092df4c)."""
    calls = G4.GEN['k4'](rec, r)
    mc, m, p, team, mates, opp = _rk_parts(rec, calls)
    rec.i32(m + 0x5ec4, 4)
    rec.i32(m + 0x5ec0, mc.u32(p + 0x70))
    g = mc.u32(team + 0x444)
    if g:
        rec.i32(g + 0x8dc, 0)
        rec.i32(g + 0x8e0, 0)
    rec.i32(team + 0x59c, 0)
    w = r.choice(opp)
    rec.i32(p + 0xaa8, w)
    rec.i32(p + 0xac4, 0)
    rec.i8(w + 0x8a6, 1)
    rec.i32(w + 0x8f4, 0x19b)
    rec.i32(w + 0xac0, 0)
    rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x4000)
    per = mc.u32(m + 0x78)
    if per:
        rec.i32(w + 0x24, mc.i32(per + 0xa0) + r.choice([0, 1, 5]))
    rec.i16(p + 0x882, r.choice([0x102, 0x204, 0x406, 0x146]))
    L_ = mc.i32(w + 0x78)
    d = r.randint(0, 170)
    rec.i32(w + 0x3c, L_ - d if G4.own_end(mc, m, w) else d)
    clear = r.random() < 0.4 and bool(mates)
    if clear:
        # the team runner (+0x59c, not on the pitch) taken as p's partner
        # at 0092ddc8 (p within 250 of the runner's point, peeked at
        # 0092dd75), so the link 00910860 drops is made after the first
        # target point of the block (0092c96e) and before 00928c40's
        k = r.choice(mates)
        rec.i32(team + 0x59c, k)
        rec.i32(k + 0x894, 0)
        rec.i8(k + 0x8a6, r.choice([0, 2, 3]))
        rec.i32(p + 0x890, 0)
        rec.i32(p + 0x89c, 0)
        rec.i32(p + 0x8f4, r.choice([0x4b5, 0x1c4]))
        rec.i32(p + 0xbf4, 0)
        # the pairing hands p the runner's +0x898 (a line role) and +0x89c
        # (the man p follows, so +0xaa8 holds until 00928c40)
        rec.i16(k + 0x898, r.choice([0x102, 0x204, 0x406, 0x146]))
        rec.i32(k + 0x89c, w)
        for _ in range(2):
            pt = peek(rec, calls[-1], 0x0092dd75, lambda uc, g: (_rd(uc, g['esp'] + 0x18), _rd(uc, g['esp'] + 0x14)))
            if not pt:
                break
            rec.i32(p + 0x48, pt[0] + r.randint(-30, 30))
            rec.i32(p + 0x4c, pt[1] + r.randint(-30, 30))
    got = peek(rec, calls[-1], 0x00928c71, lambda uc, g: (_rd(uc, g['esp'] + 4), _rd(uc, g['esp'])), arm=0x0092de8c)
    if got:
        tx, ty = got
        if clear or r.random() < 0.3:
            dx, dy = r.choice([(250, 0), (0, 300), (-400, 100), (600, 0), (0, -600)])
        else:
            dx, dy = r.choice([(0, 0), (100, 100), (-150, 50), (10, -190), (199, 0), (0, 200)])
        rec.i32(w + 0x48, tx + dx)
        rec.i32(w + 0x4c, ty + dy)
    if clear:
        # the taker 0090f140 picks inside 00928c40 (00908ce0's answer)
        q = peek(rec, calls[-1], 0x0090f154, lambda uc, g: g['eax'] & 0xffffffff, arm=0x0092de8c)
        if q and q != mc.u32(team + 0x59c):
            rec.i32(q + 0x89c, 0)
    return calls


def rk_k1mark(rec, r):
    """Kinds 1 / 10 for the other side. Mostly the marking orders (+0xc70
    bits 16, 18, 21, 22, markOrders) with the opponents fresh and free for
    the pick (00926620), p's own end (by +0x5b) at the end they attack:
    one of them with his point +0x38 / +0x3c in his far box (0092966x, the
    pick kept), or wide of it but deep (the second pick and the clamp
    within 160 of p's end, 00929793 / 009297b0); +0xaac clear or that
    man. Else the 0x800000 order with the spot within 120 of p's end y 0
    (the wall place's y under 30, 00929960)."""
    calls = G3.gen_k19(rec, r)
    mc, m, p, team, mates, opp = _rk_parts(rec, calls)
    rec.i32(m + 0x5ec4, r.choice([1, 10]))
    rec.i8(p + 0xaa7, 0)
    rec.i16(p + 0x882, mc.u16(p + 0x882) & ~1)
    cx = mc.i32(p + 0x80)
    if r.random() < 0.25:
        rec.i32(p + 0xc70, 0x800000)
        rec.i8(p + 0x5b, 1)
        rec.i32(m + 0x6e4, r.choice([0, 10, 50, 69, 70, 71, 100, 120]))
        rec.i32(m + 0x6e0, cx + r.randint(-60, 60))
        return calls
    rec.i32(p + 0xc70, r.choice([0x10000, 0x40000, 0x200000, 0x400000]))
    per = mc.u32(m + 0x78)
    q = r.choice(opp)
    own_q = G4.own_end(mc, m, q)
    L_ = mc.i32(q + 0x78)
    rec.i8(p + 0x5b, 0 if own_q else 1)
    deep = (lambda d: L_ - d) if own_q else (lambda d: d)
    for k in opp:
        if per:
            rec.i32(k + 0x24, mc.i32(per + 0xa0) + r.choice([0, 1, 5]))
        rec.i16(k + 0x882, mc.u16(k + 0x882) & ~1)
        rec.i32(k + 0xac0, 0)
    near = r.random() < 0.5
    x = cx + (r.randint(-200, 200) if near else r.choice([-1, 1]) * r.randint(225, 400))
    y = deep(r.choice([0, 20, 60, 100, 150, 179]) if near else r.choice([0, 20, 60, 100, 140]))
    rec.i32(q + 0x38, x)
    rec.i32(q + 0x3c, y)
    rec.i32(q + 0x48, x + r.randint(-20, 20))
    rec.i32(q + 0x4c, deep(r.choice([0, 10, 30])) if not near else y)
    rec.i32(p + 0xaac, r.choice([0, q]))
    return calls


def rk_wideclamp(rec, r):
    """Kinds 2 / 3 for p's side, p flipped and wide (+0x882 0x88, no line
    role), the period old, every opponent stale (no man to stand beside),
    the manager's side men not p: the clamp of the run 200 towards p's end
    (wideClamp, 0092a4c5 / 0092b90f) with the man p marks (+0xaa8, not on
    the 0x19b run, stale) put 60 beyond a y between the start and the
    moved point (peeked at 0092a4f7 / 0092b941: y in eax, the start in
    esi, x at esp+0x18) and 250 to the side (more than 200 off): the
    point stops 60 short of him (0092a51b / 0092b96c fall through)."""
    kind = r.choice([2, 3])
    calls = G4.GEN['k%d' % kind](rec, r)
    mc, m, p, team, mates, opp = _rk_parts(rec, calls)
    rec.i32(m + 0x5ec4, kind)
    rec.i8(p + 0xaa7, 0)
    rec.i8(p + 0x5b, r.choice([1, 1, 1, 0]))
    rec.i16(p + 0x882, r.choice([0x88, 0x88, 0x808, 0x888]))
    per = mc.u32(m + 0x78)
    if per:
        rec.i32(per + 0xa0, mc.i32(m + 0xb0) - r.choice([17, 50, 500]))
        for k in opp:
            rec.i32(k + 0x24, mc.i32(per + 0xa0) - r.choice([1, 50]))
    g = mc.u32(team + 0x444)
    if g:
        rec.i32(g + 0x8dc, 0)
        rec.i32(g + 0x8e0, 0)
    w = r.choice(opp)
    rec.i32(p + 0xaa8, w)
    rec.i32(w + 0x8f4, r.choice([0x197, 0x1c4, 0x4b5]))
    at = 0x0092a4f7 if kind == 2 else 0x0092b941
    got = peek(rec, calls[-1], at, lambda uc, g: (g['eax'], g['esi'], _rd(uc, g['esp'] + 0x18)))
    if got:
        y1, y0, x = got
        lo, hi = sorted((y0, y1))
        y = r.choice([lo, hi, r.randint(lo, hi), lo - 1, hi + 1])
        rec.i32(w + 0x4c, y + 60)
        rec.i32(w + 0x48, x + r.choice([-1, 1]) * r.randint(230, 300))
    return calls


RK.update({'low57': rk_low57, 'along': rk_along, 'nudge0': rk_nudge0, 'k7free': rk_k7free, 'k4run': rk_k4run,
           'k1mark': rk_k1mark, 'wideclamp': rk_wideclamp})


def rk_k2line(rec, r):
    """Kind 2 for p's side, p unflipped with a role bit 1-2 but not wide,
    the others as rk_wideclamp: the run's y kept within the team's line
    (+0x578) and at least 250 past the spot and 30 past p's line (0092a7bd):
    p's line put so that line + 30 is the largest of the three (peeked at
    0092a7bd: the spot's y in eax, y in esi) and the team's line at or past
    it (0092a803 falls through)."""
    calls = G4.GEN['k2'](rec, r)
    mc, m, p, team, mates, opp = _rk_parts(rec, calls)
    rec.i32(m + 0x5ec4, 2)
    rec.i8(p + 0xaa7, 0)
    rec.i8(p + 0x5b, 0)
    rec.i16(p + 0x882, r.choice([2, 4, 6, 0x42]))
    per = mc.u32(m + 0x78)
    if per:
        rec.i32(per + 0xa0, mc.i32(m + 0xb0) - r.choice([17, 50, 500, 0]))
        for k in opp:
            rec.i32(k + 0x24, mc.i32(per + 0xa0) - r.choice([1, 50]))
    g = mc.u32(team + 0x444)
    if g:
        rec.i32(g + 0x8dc, 0)
        rec.i32(g + 0x8e0, 0)
    if mc.u32(p + 0xaa8):
        rec.i32(mc.u32(p + 0xaa8) + 0x8f4, 0x1c4)
    got = peek(rec, calls[-1], 0x0092a7bd, lambda uc, g: (g['eax'], g['esi']))
    if got:
        sy, y = got
        mx = max(sy + 250, y)
        line = mx - 29 + r.choice([0, 0, 1, 10, 50])
        rec.i32(p + 0x84, line)
        rec.i32(team + 0x578, line + 30 + r.choice([0, 0, 1, 100]))
    return calls


RK['k2line'] = rk_k2line


def rk_short(rec, r):
    """The runs of kinds 3 and 4 for p's side with a MATCH+0x423f8 man and
    the version from 0xd2 (chaserAdjust): his +0x988 more than 16 ticks
    old (the distance's second draw of -100..100) or not with his action
    0xcc (the distance less a draw below 100). The distance draw (kind 3
    0092bded, kind 4 0092da20) and the second draw (0092be29 / 0092da5c,
    or 0092be77 / 0092daaa) are aimed low / high so the distance ends at
    or under 60 (0092be8a / 0092dabd fall through: the floor of 60). Kind
    3 now and then with the spot near y 0 (the run's y under 0, 0092beca)."""
    kind = r.choice([3, 4])
    calls = G4.GEN['k%d' % kind](rec, r)
    mc, m, p, team, mates, opp = _rk_parts(rec, calls)
    rec.i32(m + 0x5ec4, kind)
    if kind == 3:
        # after3's second test for the spot's side of the goal centre
        # (008f3e60 with 0x100: a 0x38 bit and a line bit, not wide)
        rec.i8(p + 0xaa7, 1)
        rec.i16(p + 0x882, r.choice([0x110, 0x118, 0x120, 0x130, 0x108]))
        rec.i32(p + 0x8f4, r.choice([0x1c4, 0x4b5]))
        cx = mc.i32(p + 0x80)
        up = mc.u8(p + 0x5b) != 0
        rec.i32(m + 0x6e0, cx + (-1 if up else 1) * r.randint(1, 300))
    else:
        # kind 4's runs of p's side (ownOrders4 to ownShot): the side, the
        # flag of 008d1da0, the order bit of the run, its selector, p's
        # figures over the team's (no orders)
        rec.i32(m + 0x5ec0, team)
        rec.i8(p + 0xaa7, 1)
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x4000)
        rec.i32(p + 0xc74, r.choice([0x40, 0x2000, 0x2040]))
        rec.i32(p + 0xb10, r.choice([1, 2, 3]))
        rec.i32(p + 0xb14, r.choice([1, 2, 3]))
        rec.i32(p + 0xb08, 100)
        rec.i32(p + 0xb0c, 100)
        rec.i32(p + 0x8f4, r.choice([0x1c4, 0x4b5]))
    k = mc.u32(m + 0x423f8) or r.choice(rec.w.players)
    rec.i32(m + 0x423f8, k)
    old = r.random() < 0.6
    now = mc.i32(m + 0xb0)
    rec.i32(k + 0x988, now - (r.choice([17, 20, 100]) if old else r.choice([0, 16, 5])))
    if not old:
        rec.i32(k + 0x8f4, 0xcc)
    rec.i16(m + 6, r.choice([0xd2, 0xd2, 0xdc, 0xe0]))
    if kind == 3 and r.random() < 0.4:
        rec.i32(m + 0x6e4, r.choice([0, 1, 5, 20, 40]))
    first, second = ((0x0092bded, 0x0092bdf2), (0x0092be29, 0x0092be2e) if old else (0x0092be77, 0x0092be7c)) \
        if kind == 3 else ((0x0092da20, 0x0092da25), (0x0092da5c, 0x0092da61) if old else (0x0092daaa, 0x0092daaf))
    lo = r.choice([0, 0, 1, 5, 10])
    aim(rec, calls[-1], first[0], first[1], lambda g, r0, n: y_for(lo, n) if lo < n else None, fn=ROOT, size=ROOT_SIZE)
    aim(rec, calls[-1], second[0], second[1],
        lambda g, r0, n: y_for(0 if old else n - 1 - r.choice([0, 0, 1, 5]), n), fn=ROOT, size=ROOT_SIZE)
    return calls


RK['short'] = rk_short


def rk_scatter(rec, r):
    """The scattered point towards p's far end (scatter: x within 100 of
    the goal centre, y a drawn share of the way from p's line +0x84 to that
    end, drawn again while |dx| is more than 5 times |dy| + 1) with p's line
    on or near that end, so the first point is often too wide and the draw
    repeats (0092fb96: kind 9's +0xc70 bit 27; 00930711: kind 12's bit 10;
    00930905: kind 12's far orders, p's figure over the team's), either
    way of +0x5b."""
    v = r.choice(['k9', 'k12b10', 'k12far', 'k8b10'])
    calls = (G3.gen_k19 if v == 'k9' else G3.gen_k7812)(rec, r)
    mc, m, p, team, mates, opp = _rk_parts(rec, calls)
    rec.i32(m + 0x5ec4, {'k9': 9, 'k12b10': 12, 'k12far': 12, 'k8b10': 8}[v])
    rec.i8(p + 0xaa7, 1)
    rec.i16(p + 0x882, mc.u16(p + 0x882) & ~0x61)
    rec.i8(p + 0x884, mc.u8(p + 0x884) & ~0x60)
    if v == 'k9':
        rec.i32(p + 0xc70, 0x8000000)
    elif v == 'k12far':
        rec.i32(p + 0xc70, r.choice([0x100, 0x200, 0x300]))
        rec.i32(p + 0xb04, r.choice([50, 1000]))
    else:
        rec.i32(p + 0xc70, 0x400)
    rec.i8(p + 0x5b, r.choice([0, 1]))
    end = mc.i32(p + 0x78) if mc.u8(p + 0x5b) else 0
    rec.i32(p + 0x84, end + r.choice([0, 0, 1, -1, 10, -10, 30, -30]))
    return calls


RK['scatter'] = rk_scatter


def rk_k12(rec, r):
    """Kind 12 for the other side (rk_beside's men). Mostly p flipped, the
    MATCH's own-end side p's team, the men's +0x3c deep at p's end y 0 and
    the spot 250..380 out: the point beside the man p picks up (besideKept)
    ends at or under 200 short of the spot, which is within 180 of that end
    (00930bf7 jumps); else +0xc70 bit 3 with the 0x140 role of 008c54f0 and
    the manager's +0x8b8 under 2, the men stale (no besideKept) and the
    wall place taken (MATCH+0x42428): bit 3 turns into bit 2 at the end of
    the block (00930db3 falls through)."""
    calls = rk_beside(rec, r)
    mc, m, p, team, mates, opp = _rk_parts(rec, calls)
    rec.i32(m + 0x5ec4, 12)
    rec.i8(p + 0xaa7, 0)
    if r.random() < 0.5:
        rec.i8(p + 0x5b, 1)
        rec.i32(m + 0x5ebc, team)
        rec.i32(p + 0xc70, r.choice([0, 0, 0x10]))
        sy = r.choice([250, 300, 379, 380, 381])
        rec.i32(m + 0x6e4, sy)
        for q in opp:
            y3 = r.randint(10, 160)
            rec.i32(q + 0x3c, y3)
            rec.i32(q + 0x4c, y3 + r.choice([5, 20, 40]))
    else:
        rec.i32(p + 0xc70, 8)
        rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~1) | 0x140)
        g = mc.u32(team + 0x444)
        if g:
            rec.i32(g + 0x8b8, r.choice([0, 1, 1, 2]))
        per = mc.u32(m + 0x78)
        if per:
            for q in opp:
                rec.i32(q + 0x24, mc.i32(per + 0xa0) - r.choice([1, 50]))
        rec.i32(p + 0x8f4, r.choice([0x1c4, 0x4b5]))
        rec.i32(m + 0x42428, r.choice(rec.w.players))
    return calls


RK['k12'] = rk_k12


def rk_k11o(rec, r):
    """Kind 11 for the other side: the period old, p free (not on 0x645 /
    0x646) and within 450 of his own end, the MATCH's own-end side and +0x5b
    agreeing (p's own end y 0 when flipped), the opponents fresh and deep
    at p's end so p picks one up (00926620): his point beside that man, kept
    20 on p's side of the man's +0x3c (nearManY: the man's +0x4c well short
    of his +0x3c moves it, 0093116f) and outside the box between 200 from
    the spot and 180 from p's end (the spot 260..380 from that end on
    either side of 380, 009311c3 / 009311fb / 0093120f / 00931223). Now and
    then p wide with a line role and the man moved so the point beside him
    is within 60 of the second point (peeked at 009310cb: the second point
    at esp+0x24 / esp+0x20, the point at esp+0x18 / esp+0x14; 009310e2)."""
    calls = G3.gen_k111314(rec, r)
    mc, m, p, team, mates, opp = _rk_parts(rec, calls)
    rec.i32(m + 0x5ec4, 11)
    rec.i8(p + 0xaa7, 0)
    rec.i32(p + 0x8f4, r.choice([0x1c4, 0x4b5]))
    # gen_k111314 may clear the other side's +0x538 / +0x53c, which are
    # also entries of the list 00926620 walks (from +0x534): keep them men
    o = mc.u32(p + 0x70)
    for off in (0x538, 0x53c):
        if not mc.u32(o + off):
            rec.i32(o + off, r.choice(opp))
    per = mc.u32(m + 0x78)
    if per:
        rec.i32(per + 0xa0, mc.i32(m + 0xb0) - r.choice([17, 50, 500]))
    up = r.random() < 0.5
    rec.i8(p + 0x5b, 1 if up else 0)
    rec.i32(m + 0x5ebc, team if up else mc.u32(p + 0x70))
    L_ = mc.i32(p + 0x78)
    at = (lambda d: d) if up else (lambda d: L_ - d)
    rec.i32(p + 0x4c, at(r.randint(50, 400)))
    rec.i32(m + 0x6e4, at(r.choice([260, 300, 379, 380, 381, 420, 500])))
    pull = r.random() < 0.3
    for q in opp:
        if per:
            rec.i32(q + 0x24, mc.i32(per + 0xa0) + r.choice([0, 1, 5]))
        rec.i16(q + 0x882, mc.u16(q + 0x882) & ~1)
        rec.i32(q + 0xac0, 0)
        y3 = r.randint(40, 160)
        rec.i32(q + 0x3c, at(y3))
        rec.i32(q + 0x4c, at(y3 + r.choice([-30, -60, -100, 10, 30]) if pull else y3 + r.choice([-10, 10, 40])))
    wide = r.random() < 0.3
    if wide:
        rec.i16(p + 0x882, r.choice([0x102, 0x204, 0x406]))
        got = peek(rec, calls[-1], 0x009310cb, lambda uc, g: (
            _rd(uc, g['esp'] + 0x24), _rd(uc, g['esp'] + 0x20), _rd(uc, g['esp'] + 0x18), _rd(uc, g['esp'] + 0x14),
            _rd(uc, g['ebp'] + 0xaac)))
        if got:
            x2, y2, x, y, q = got
            dx = x2 - x + r.randint(-40, 40)
            dy = y2 - y + r.randint(-40, 40)
            for o, d in ((0x48, dx), (0x38, dx), (0x4c, dy), (0x3c, dy)):
                rec.i32(q + o, mc.i32(q + o) + d)
    elif r.random() < 0.5:
        rec.i16(p + 0x882, mc.u16(p + 0x882) & ~0x707)
    return calls


RK['k11o'] = rk_k11o


def rk_k14link(rec, r):
    """Kind 14 for p's side with p linked (+0x890) to a man not on the
    pitch: p's target point (009201d0 at 00931830, through 00910860) drops
    that link and links p to a taker (0090f140), whose role word +0x898
    becomes p's +0x882. That word given bit 0 without a line bit (or with
    one, or neither): the 120 shift (008cd620 at 00931841) then sees bit 0
    of +0x882 set although B0 needed it clear (the taker peeked at
    0090f154 after 00931830)."""
    calls = G3.gen_k111314(rec, r)
    mc, m, p, team, mates, opp = _rk_parts(rec, calls)
    rec.i32(m + 0x5ec4, 14)
    rec.i8(p + 0xaa7, 1)
    rec.i16(p + 0x882, mc.u16(p + 0x882) & ~1)
    k = r.choice(mates + opp)
    rec.i32(p + 0x890, k)
    rec.i8(k + 0x8a6, r.choice([0, 2, 3]))
    q = peek(rec, calls[-1], 0x0090f154, lambda uc, g: g['eax'] & 0xffffffff, arm=0x00931830)
    if q:
        rec.i16(q + 0x898, r.choice([1, 1, 3, 5, 0x41, 0x81, 0x101, 0, 2]))
    return calls


RK['k14link'] = rk_k14link



GROUPS = {}


def _add(name, fn415, gen, weight, every=1, cap=None):
    ks = list(range(0, M1.nsamples(fn415), every))[:cap]
    for k in ks:
        GROUPS[f'm4-p3s1-{name}-s{k}'] = (M1.snap(fn415, k), gen, weight / max(1, len(ks)))


_add('ball', 0x0090af70, gen_ball, 1.0, every=5)
for _k in range(0, 9, 2):
    GROUPS[f'm4-p3s1-air-{_k}'] = (G2.snap_any(0x0091f280, _k), gen_air_edges, 1.0)
for _k in range(0, 14, 2):
    GROUPS[f'm4-p3s1-clear-{_k:02d}'] = (B2.snap(B2.CLEAR415, _k), gen_clear_circle, 0.15)
for _k in range(0, 14, 2):
    GROUPS[f'm4-p3s1-face-{_k:02d}'] = (B2.snap(B2.CLEAR415, _k), gen_clear_face, 0.15)

for _k in range(0, D.NSNAP, 3):
    GROUPS[f'm4-p3s1-qgoal-s{_k}'] = (D.root_world(_k), D.gen_focus(D.f_box, D.f_ac4, f_q_goal), 0.1)

for _k in range(0, D.NSNAP, 3):
    GROUPS[f'm4-p3s1-p351-s{_k}'] = (D.root_world(_k), D.gen_focus(f_p351), 0.1)

for _k in range(0, D.NSNAP, 3):
    GROUPS[f'm4-p3s1-reachaim-s{_k}'] = (D.root_world(_k), gen_reach_aimed, 0.1)

for _k in range(0, D.NSNAP, 3):
    GROUPS[f'm4-p3s1-out50-s{_k}'] = (D.root_world(_k), gen_out50, 0.1)

for _k in range(0, D.NSNAP, 3):
    GROUPS[f'm4-p3s1-boxstop-s{_k}'] = (D.root_world(_k), gen_box_stop, 0.3)

for _t, _g in RK.items():
    for _k in (0, 5):
        GROUPS[f'm4-p3s1-rk-{_t}-{_k}'] = (G2.snap_any(0x00926620, _k), _g, 0.5)


def cover(fn415, n, prefix):
    """Conditional-branch coverage of one function over the groups whose
    name starts with prefix (n cases each), as a union."""
    from unicorn import UC_HOOK_CODE
    from oracle_lib import Recorder, TargetMachine
    size = FNS[fn415][1]
    jumps = L.branches(fn415, size)
    seen = set()
    faults = collections.Counter()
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
                faults[err[:60]] += 1
    total = 2 * len(jumps)
    hit = sum(1 for a, (t, ft) in jumps.items() for d in (t, ft) if (a, d) in seen)
    missing = [f'{a:08x}{"T" if d == t else "F"}' for a, (t, ft) in sorted(jumps.items())
               for d in (t, ft) if (a, d) not in seen]
    print(f'{fn415:08x}: branch directions {hit}/{total}, faults {sum(faults.values())}'
          + (f'; not taken: {" ".join(missing)}' if missing else ''))
    for k, v in faults.most_common(3):
        print(f'   fault x{v}: {k}')


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['cover']:
        n = int(argv[2]) if len(argv) > 2 else 200
        cover(int(argv[1], 16), n, argv[3] if len(argv) > 3 else 'm4-p3s1-')
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
