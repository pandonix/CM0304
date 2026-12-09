"""P3-C4 fixture groups: the 4c giant 00921510 (4.1.0 009468f0), ported
label by label to src/core/fourc-giant.js.

Worlds are real match states just before the 4a call samples of 00921510
(groups_p3g2.snap_any). Every case is a probe case: it passes (PROBE_FRONT
or PROBE_WHOLE, dump).

  - 0094a690 (the 4c root, P3-C3) and 00932250 (chase_ball, P3-C2) run,
    and so does chase_ball's call of 00921510 (no stops since P3-C6).
  - PROBE_FRONT: the original runs until it reaches a label the port has
    no case for (read from fourc-giant.js: jump targets of the run loop
    without a case); there the frame bytes it wrote (offsets 0..0x47 from
    the esp after `sub esp, 0x48`) go to dump + 0x10 + offset, the label
    to dump + 0x80, and the call returns.

    groups_p3c4.py cover [n] [lo hi]      branch directions in [lo, hi) and the frontier stops
    groups_p3c4.py samples [--check]      real samples that reproduce -> m4-p3c4-real-*
"""
import collections
import glob
import json
import os
import re
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p2l as L                                # noqa: E402
import groups_p3g2 as G2                              # noqa: E402
import groups_p3c2 as C2                              # noqa: E402
from groups_p2l import reseed, scripted_draws, MATCH_RANDOM  # noqa: E402

GIANT415, GIANT410, GIANT_SIZE = 0x00921510, 0x009468f0, 19333
ROOT4C = 0x0094a690
RET = 0x00926094                # the plain `ret` at the end
FSIZE = 0x48
MARK = 0x90
PROBE_FRONT = 0x50334334
PROBE_WHOLE = 0x50334335
PROBE_NUDGE = 0x50334336        # (PROBE_NUDGE, dump, x0, y0, x1, y1, out): 008d0750's full eax -> dump
NUDGED415 = 0x008d0750
RETURNS = dict(C2.RETURNS)
RETURNS[GIANT410] = None
JS = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src', 'core', 'fourc-giant.js')
LATE5 = [0x1c4, 0x19e, 0x19f, 0x190, 0x191]
WINNING = [0xcd, 0xd2, 0xd3, 0xc8, 0xd5, 0xd6, 0xc9]
# MATCH+6 gates of the giant (4.1.5 address -> K: the branch splits at
# version K); the fixtures give each gate K-1, K and K+1 on its path.
GATES = {0x921ba7: 0xd9, 0x921cc3: 0xc9, 0x921d86: 0xd9, 0x921d92: 0xdb, 0x921fc8: 0xd9,
         0x922041: 0xdc, 0x9220ce: 0xce, 0x9220e7: 0xdc, 0x922109: 0xcc, 0x922122: 0xdc,
         0x922161: 0xdc, 0x9221a2: 0xdc, 0x9221c2: 0xdc, 0x922b67: 0xd7, 0x922bdc: 0xd7,
         0x922c2f: 0xdb, 0x922d78: 0xcc, 0x922da6: 0xcc, 0x922dd7: 0xd8, 0x922fbf: 0xd2,
         0x923346: 0xdb, 0x92335a: 0xd8, 0x9233ba: 0xdb, 0x923c9a: 0xd8, 0x924dd1: 0xdb,
         0x924e34: 0xda, 0x9252e4: 0xd4, 0x925329: 0xdb}
VERSIONS = sorted({k + d for k in GATES.values() for d in (-1, 0, 1)} | {0xe0})


def frontier():
    src = open(JS).read()
    cases = {int(a, 16) for a in re.findall(r'case 0x([0-9a-f]+):', src)}
    targets = {int(a, 16) for a in re.findall(r'\bat = 0x([0-9a-f]+);', src)}
    return targets - cases


def giant_world(k):
    base = G2.snap_any(GIANT415, k)

    class W(base):
        def build(self):
            super().build()
            self.dump = self.mc.alloc(0x100)
    W.__name__ = f'GiantSnap{k}'
    return W


def install(rec):
    from unicorn import UC_HOOK_CODE, UC_HOOK_MEM_WRITE
    from unicorn.x86_const import UC_X86_REG_ESP, UC_X86_REG_EIP, UC_X86_REG_ECX
    w, mc = rec.w, rec.mc
    C2.real_pow(mc)
    st = getattr(mc, 'c4_state', None)
    if st is not None:
        st['rec'] = rec
        return
    st = {'rec': rec, 'active': False, 'front': False, 'esp': 0, 'mask': set(), 'stops': frontier()}
    mc.c4_state = st

    def ret_now(uc):
        esp = uc.reg_read(UC_X86_REG_ESP)
        uc.reg_write(UC_X86_REG_EIP, struct.unpack('<I', bytes(uc.mem_read(esp, 4)))[0])
        uc.reg_write(UC_X86_REG_ESP, esp + 4)

    def mark(uc, what):
        d = w.dump
        uc.mem_write(d + MARK, struct.pack('<II', what, uc.reg_read(UC_X86_REG_ECX)))
        st['rec'].dirty.add((d + MARK) >> 12)

    def entry(uc, addr, size, _):
        esp = uc.reg_read(UC_X86_REG_ESP)
        a1, a2 = struct.unpack('<II', bytes(uc.mem_read(esp + 4, 8)))
        if a1 == PROBE_NUDGE and a2 == w.dump:
            # run 008d0750 on the next five arguments; it returns (ret 0x14)
            # to the giant's ret, where the hook below takes eax
            uc.mem_write(esp + 8, struct.pack('<I', RET))
            st['nudge'] = (esp, struct.unpack('<I', bytes(uc.mem_read(esp, 4)))[0])
            uc.reg_write(UC_X86_REG_ESP, esp + 8)
            uc.reg_write(UC_X86_REG_EIP, NUDGED415)
            return
        if a1 in (PROBE_FRONT, PROBE_WHOLE) and a2 == w.dump:
            st.update(active=True, front=a1 == PROBE_FRONT, esp=esp, mask=set())
            return
        # (P3-C6) a nested entry (0094a690 -> chase_ball -> here) runs

    def root(uc, addr, size, _):
        pass                        # (P3-C6) 0094a690 runs: fourc-root4c.js

    def write(uc, access, addr, size, value, _):
        if st['front']:
            b = st['esp'] - FSIZE
            if b <= addr < b + FSIZE + 4:
                for k in range(size):
                    if 0 <= addr + k - b < FSIZE:
                        st['mask'].add(addr + k - b)

    def nudge_back(uc, addr, size, _):
        if st.get('nudge') is None:
            return
        from unicorn.x86_const import UC_X86_REG_EAX
        uc.mem_write(w.dump, struct.pack('<I', uc.reg_read(UC_X86_REG_EAX)))
        st['rec'].dirty.add(w.dump >> 12)
        # 008d0750's own frame overwrote the return address below its
        # arguments: return to the saved one
        esp, back = st['nudge']
        st['nudge'] = None
        uc.reg_write(UC_X86_REG_ESP, esp + 4)
        uc.reg_write(UC_X86_REG_EIP, back)

    def code(uc, addr, size, _):
        if not st['front'] or addr not in st['stops']:
            return
        b = st['esp'] - FSIZE
        data = bytes(uc.mem_read(b, FSIZE))
        for o in sorted(st['mask']):
            uc.mem_write(w.dump + 0x10 + o, data[o:o + 1])
        uc.mem_write(w.dump + 0x80, addr.to_bytes(4, 'little'))
        st['rec'].dirty.add(w.dump >> 12)
        st['rec'].dirty.add((w.dump + 0xff) >> 12)
        st['front'] = False
        st['active'] = False
        uc.reg_write(UC_X86_REG_ESP, st['esp'])
        uc.reg_write(UC_X86_REG_EIP, RET)
    mc.uc.hook_add(UC_HOOK_CODE, entry, begin=GIANT415, end=GIANT415)
    mc.uc.hook_add(UC_HOOK_CODE, nudge_back, begin=RET, end=RET)
    mc.uc.hook_add(UC_HOOK_CODE, root, begin=ROOT4C, end=ROOT4C)
    mc.uc.hook_add(UC_HOOK_MEM_WRITE, write)
    mc.uc.hook_add(UC_HOOK_CODE, code, begin=GIANT415 + 1, end=GIANT415 + GIANT_SIZE - 1)


def probe_call(rec, p, front=True):
    w = rec.w
    install(rec)
    rec.put(w.dump, bytes(0x100))
    return (GIANT410, p, [PROBE_FRONT if front else PROBE_WHOLE, w.dump])


def path_points(rec, r, p, ticks, hs=None):
    """Points of the ball's path at `ticks` near the player now and then,
    heights low or high."""
    mc, m = rec.mc, rec.w.match
    b = mc.u32(m + 0x68)
    base, end = mc.i32(b + 4), mc.i32(b + 8)
    hs = hs or [0, 0, 5, 14, 15, 16, 30]
    px, py = mc.i32(p + 0x48), mc.i32(p + 0x4c)
    for t in ticks:
        if t < base or t > end or t - base >= 1000:
            continue
        e = b + 0x58 + (t - base) * 16
        if r.random() < 0.5:
            rec.i32(e + 8, r.choice(hs))
        if r.random() < 0.5:
            rec.i32(e, px + r.randint(-80, 80))
            rec.i32(e + 4, py + r.randint(-80, 80))


def fuzz(rec, r, p):
    """The fields the giant branches on, on their thresholds now and then."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    mates = [q for q in w.players if q != p and mc.u32(q + 0x6c) == team]
    them = [q for q in w.players if mc.u32(q + 0x6c) != team]
    ball = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    Lh, W, cx = mc.i32(p + 0x78), mc.i32(p + 0x7c), mc.i32(p + 0x80)
    anyone = [0] + mates[:3] + them[:3] + [p]
    if P(0.8):
        rec.i16(m + 6, pick(VERSIONS))
    # the entry
    if P(0.15):
        rec.i8(p + 0xaa7, pick([0, 1, 1]))
        rec.i8(p + 0x886, pick([0, 1, 2, 3]))
    else:
        rec.i8(p + 0xaa7, 0)
    if P(0.3):
        rec.i32(m + 0x5ebc, pick([team, opp, 0]))
    if P(0.3):
        rec.i32(m + 0x5ec0, pick([team, opp, 0, 0]))
    if P(0.5):
        y = pick([r.randint(0, Lh), 0x1c1, 0x1c2, 0x1c3, Lh - 0x1c2, Lh - 0x1c1, Lh - 0x1c3,
                  r.randint(0, 600), Lh - r.randint(0, 600)])
        rec.i32(p + 0x4c, y)
    if P(0.4):
        rec.i32(p + 0x48, pick([r.randint(0, W), cx + r.randint(-60, 60)]))
    # the action
    if P(0.75):
        rec.i32(p + 0x8f4, pick(LATE5 * 3 + [0x325, 0x325, 3, 0x196, 0x3e9, 0x3e9, 0x3ea, 0, 0, 0x1f4, 0x2bc]
                                + WINNING[:2]))
    if P(0.3):
        rec.i32(p + 0x8fc, now + pick([7, 8, 9, 0, 20]))
    if P(0.7):
        rec.i32(p + 0x64, pick([0, 0, 1, 5, 9, 10, 11, 19, 20, 21, 29, 30, 31, 49, 50, 51, 59, 60, 61, 99, 100,
                                101, 0x18f, 0x190, 0x191, 0x257, 0x258, 0x259, r.randint(0, 120),
                                r.randint(0, 700)]))
    if P(0.4):
        rec.i32(p + 0x34, now + pick([-1, 0, 3, 4, 5, 6, 10, r.randint(-5, 40)]))
    if P(0.4):
        rec.i32(p + 0x8d0, now + pick([-1, 0, 1, 2, 3, 5, 10, r.randint(-5, 60)]))
    if P(0.4):
        rec.i32(p + 0x9c8, now + pick([-1, 0, 1, 5, -20, 100]))
    if P(0.3):
        rec.i32(p + 0x24, mc.i32(ball + 4) + pick([-1, 0, 1, 5]))
    if P(0.3):
        rec.i8(p + 0x5b, pick([0, 1]))
    for o in (0xba4, 0xb8c, 0xb90, 0xbe4, 0xc18, 0xc30, 0xc20, 0xc38):
        if P(0.2):
            rec.i32(p + o, pick([0, 1, 2, 5, 10, 15, 20, r.randint(0, 20)]))
    if P(0.3):
        x, y = pick([(cx + r.randint(-150, 150), r.randint(0, 200)),
                     (cx + r.randint(-150, 150), Lh - r.randint(0, 200)),
                     (r.randint(0, W), r.randint(0, Lh))])
        rec.i32(p + 0x8e4, x)
        rec.i32(p + 0x8e8, y)
    if P(0.3):
        rec.i32(p + 0x8bc, cx + r.randint(-300, 300))
        rec.i32(p + 0x8c0, pick([r.randint(0, Lh), r.randint(0, 300), Lh - r.randint(0, 300)]))
    if P(0.2):
        rec.i32(p + 0x58, pick([0, 45, 90, 135, 180, 225, 270, 315, r.randint(0, 359)]))
    # the keeper of the other side
    k = mc.u32(opp + 0x534)
    if k and P(0.3):
        rec.i32(k + 0x64, pick([0, 10, 11, 20, 21, 50, 99, 100, 101, 200, 300]))
    # the match's men and ticks
    if P(0.5):
        rec.i32(m + 0x42408, pick(anyone))
    if P(0.4):
        rec.i32(m + 0x42420, pick(anyone[1:]))
    if P(0.4):
        rec.i32(m + 0x42414, pick(anyone))
    if P(0.4):
        rec.i32(m + 0x423f8, pick(anyone + [0, 0]))
    if P(0.3):
        rec.i32(m + 0x42410, pick(anyone))
    if P(0.3):
        rec.i32(m + 0x42684, pick([0, p, pick(w.players)]))
    if P(0.4):
        rec.i32(m + 0x1ec, pick([-1, -1, -2, now - 1, now, now + 1, now + 2, now + 3, now + 5, now + 10, now + 30]))
    if P(0.4):
        rec.i32(m + 0x1f0, pick([-1, -1, now - 1, now, now + 1, now + 5, now + 40]))
    if P(0.3):
        rec.i32(m + 0x42688, pick([-1, -1, now - 1, now, now + 1, now + 5]))
    if P(0.3):
        rec.i32(m + 0xd0, now + pick([-20, -16, -15, 0, 5, 50]))
    if P(0.4):
        rec.i32(m + 0x6d8, pick([0, 5, 10, 19, 20, 21, 30, r.randint(0, 40)]))
    if P(0.4):
        rec.i32(m + 0x6dc, pick([0, 100, 499, 500, 501, 700, 1000, r.randint(0, 1500)]))
    if P(0.3):
        rec.i32(m + 0x1a0, pick([0x138, 0x139, 0x13a, 0x13b, 0x13c, 300, 0x137]))
    if P(0.3):
        q = pick(anyone)
        rec.i32(m + 0x423dc, q)
        rec.i32(m + 0x423e0, pick([-1, -2, now - 3, now - 1, now, now + 2, now + 5]))
    if P(0.2):
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) ^ 0x20000)
    if P(0.4):
        x, y = pick([(cx + r.randint(-200, 200), r.randint(0, 250)),
                     (cx + r.randint(-200, 200), Lh - r.randint(0, 250)),
                     (r.randint(0, W), r.randint(0, Lh)),
                     (mc.i32(p + 0x48) + r.randint(-40, 40), mc.i32(p + 0x4c) + r.randint(-40, 40))])
        rec.i32(m + 0x6d0, x)
        rec.i32(m + 0x6d4, y)
    q = mc.u32(m + 0x42408)
    if q and P(0.6):
        rec.i32(q + 0x34, now + pick([-1, 0, 1, 2, 3, 4, 5, 10, 30]))
        if P(0.4):
            rec.i8(q + 0x9c0, pick([0, 1]))
        if P(0.3):
            rec.i32(q + 0x64, pick([0, 30, 31, 100]))
        if P(0.3):
            rec.i32(q + 0x8f4, pick(WINNING + [0, 0x1f4]))
    q = mc.u32(m + 0x423f8)
    if q and P(0.5):
        rec.i32(q + 0x8f4, pick([0x138, 0x139, 0x13a, 0x13b, 0x13c, 0]))
        rec.i32(q + 0x8cc, pick([0x138, 0x139, 0x13a, 0x13b, 0x13c, 0]))
        rec.i32(q + 0x64, pick([0, 1, 5, 20]))
    q = mc.u32(m + 0x42414)
    if q and P(0.3):
        rec.i32(q + 0xc14, pick([0, 1, 5, 10, 20]))
    # the ball
    if P(0.4):
        rec.i8(ball + 0x3f06, pick([0, 1, 1]))
    if P(0.4):
        rec.i32(ball + 0x3ef8, pick([-1, -1, now - 1, now, now - 4, now - 5, now + 1, now + 3]))
    if P(0.3):
        rec.i32(ball + 0x3ef0, pick([0, 0, team, opp]))
    if P(0.3):
        rec.i32(ball + 0x3ef4, pick([-60, -51, -50, -49, -2, -1, 0, 1, 10]))
    if P(0.3):
        rec.i32(ball + 0x10, now + pick([-1, 0, 1, 4, 5, 8, 9, 16, 17, 30]))
    if P(0.3):
        rec.i32(ball + 0xc, now + pick([-1, 0, 1, 10]))
    if P(0.3):
        rec.i32(ball + 4, now + pick([-5, -1, 0, 1]))
    if P(0.3):
        rec.i32(ball + 0x3f20, mc.i32(ball + 8) + pick([-1, 0, 1]))
    if P(0.3):
        rec.i16(ball + 0x3eec, pick([0, 0x27, 0x28, 0x29, 0x8b, 0x8c, 0x8d, 0x13f, 0x140, 0x141, r.randint(0, 359)]))
    if P(0.3):
        rec.i32(ball + 0x30, cx + r.randint(-200, 200))
        rec.i32(ball + 0x34, pick([r.randint(0, 200), Lh - r.randint(0, 200), r.randint(0, Lh)]))
    if P(0.3):
        rec.i32(ball + 0x3f10, pick([0x138, 0x13a, 0x13c, 300]))
    if P(0.5):
        path_points(rec, r, p, [now + d for d in (-1, 0, 1, 2, 3, 5, 8)])


def scenario(rec, r, p, kind):
    """Steer a case towards one region of the giant: the loose ball in his
    own end (0x9244d5), the man he marks (0x924cae on), the last man
    (+0x42408 / +0x1ec), the keeper's +0x64 and the deep side (F+2, +0x570)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    mates = [q for q in w.players if q != p and mc.u32(q + 0x6c) == team]
    them = [q for q in w.players if mc.u32(q + 0x6c) != team]
    ball = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    Lh, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
    own_y = Lh if mc.u8(p + 0x5b) else 0
    if kind in ('loose', 'mark', 'last') and P(0.8):
        rec.i32(p + 0x64, pick([0x1f, 0x20, 0x3c, 0x50, 0x77, 0x78, 0x79, 0xa0, 0xc8, 0xc9, 0x12c, 0x12d,
                                0x14, 0x15, r.randint(0x1f, 0x190)]))
    if kind == 'loose':
        rec.i8(ball + 0x3f06, 0)
        if P(0.8):
            rec.i32(m + 0x42408, 0)
        if P(0.8):
            rec.i32(m + 0x423dc, 0)
        rec.i32(ball + 0x3f20, mc.i32(ball + 8) - pick([1, 1, 5, 0]))
        y = abs(own_y - r.randint(0, 320))
        rec.i32(ball + 0x3c, cx + r.randint(-150, 150))
        rec.i32(ball + 0x40, y)
        k = mc.u32(opp + 0x534)
        if k:
            rec.i32(k + 0x64, pick([0xfa, 0xfb, 300, 500, 0x64]))
        k = mc.u32(team + 0x534)
        if k and P(0.5):
            rec.i32(k + 0x64, pick([0, 0x1e, 0xc8, 0xfb, 500]))
        if P(0.5):
            rec.i32(m + 0x42680, 0)
        if P(0.5):
            rec.i32(p + 0x8f4, pick([0x190, 0x190, 0x19d, 0x19e, 0]))
        if P(0.5):
            rec.i32(m + 0x6d8, pick([0, 10, 0x1d, 0x1e]))
        if P(0.5):
            rec.i32(m + 0x6dc, pick([0, 0xc7, 0xc8, 500]))
        if P(0.5):
            rec.i32(m + 0x1ec, pick([-1, now, now + 2, now + 4]))
        if P(0.5):
            rec.i32(m + 0x6d0, cx + r.randint(-150, 150))
            rec.i32(m + 0x6d4, abs(own_y - r.randint(0, 300)))
        if P(0.5):
            path_points(rec, r, p, [now + d for d in range(0, 8)], hs=[0, 0, 5])
    if kind == 'mark' and them:
        q = pick(them)
        rec.i32(p + 0xac4, q)
        if P(0.8):
            rec.i16(m + 6, pick([0xd3, 0xd4, 0xd4, 0xd4, 0xd5, 0xd9, 0xda, 0xdb, 0xdc]))
        if P(0.6):
            rec.i32(q + 0x8f4, pick(WINNING + [0, 0x1f4]))
        if P(0.4):
            rec.i32(m + 0x42420, pick([q, q, 0, p]))
        if P(0.4):
            rec.i32(q + 0xac4, pick([q, 0, p]))
        rec.i32(q + 0x64, pick([0, 0x1d, 0x1e, 0x1f, 0x3c, 0x64, r.randint(0, 0x190)]))
        for o in (0x9c0, 0x9c1, 0x8a1):
            if P(0.4):
                rec.i8(q + o, pick([0, 1]))
        if P(0.3):
            rec.i32(q + 0x9c4, pick([0, 0x200, 0x10]))
        if P(0.4):
            rec.i32(q + 0xaa8, pick([0, 0] + them[:3]))
        if P(0.7):
            d = r.randint(20, 450)
            if P(0.35):                              # wide by the line: 0x9252e4 on
                rec.i32(q + 0x48, pick([r.randint(0, 60), mc.i32(p + 0x7c) - r.randint(0, 60)]))
                rec.i32(q + 0x4c, abs(pick([own_y, own_y, Lh - own_y]) - r.randint(0, 0x12b)))
                # 0x9252f8 (00901b00): he goal-side on the line from q (0x924ed9)
                rec.i8(q + 0x9c1, 1)
                f = r.uniform(0.2, 0.7)
                rec.i32(p + 0x48, int(mc.i32(q + 0x48) + f * (cx - mc.i32(q + 0x48))))
                rec.i32(p + 0x4c, int(mc.i32(q + 0x4c) + f * (own_y - mc.i32(q + 0x4c))))
            else:
                rec.i32(q + 0x48, cx + r.randint(-200, 200))
                rec.i32(q + 0x4c, abs(own_y - d))
            rec.i32(q + 0x38, mc.i32(q + 0x48))
            rec.i32(q + 0x3c, mc.i32(q + 0x4c))
        if P(0.5):
            rec.i16(q + 0x50, pick([0, 90, 180, 270, r.randint(0, 359)]))
        if P(0.5):
            rec.i32(m + 0x42680, 0)
        if P(0.4):
            rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x20000)
        if P(0.3):
            rec.i32(opp + 0x530, pick([q, 0]))
    if kind == 'last':
        q = pick(mates + them + [p])
        rec.i32(m + 0x42408, q)
        rec.i32(m + 0x1ec, pick([-1, -1, now - 1, now, now + 1, now + 3, now + 4, now + 5, now + 10]))
        rec.i32(q + 0x34, now + pick([-1, 0, 1, 2, 3, 5, 10]))
        rec.i32(q + 0x64, pick([0, 0x14, 0x1e, 0x64, r.randint(0, 0x190)]))
        if P(0.5):
            rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x20000)
        if P(0.5):
            rec.i32(m + 0x423f8, 0)
        if P(0.4):
            rec.i32(ball + 0x3f20, mc.i32(ball + 8) - pick([1, 5]))
        if P(0.4):
            rec.i32(ball + 0x10, pick([-1, now - 1, now + 2, now + 10]))
            rec.i32(m + 0xd0, now + pick([0, 5, 20]))
        if P(0.4):
            rec.i32(q + 0x48, cx + r.randint(-200, 200))
            rec.i32(q + 0x4c, abs(own_y - r.randint(0, 600)))
    if kind == 'keeper':
        for t in (team, opp):
            k = mc.u32(t + 0x534)
            if k:
                rec.i32(k + 0x64, pick([0, 0x1e, 0x1f, 0x64, 0xc8, 0xc9, 0xfa, 0xfb, 300]))
    if kind == 'deep':
        for t in (team, opp):
            rec.i8(t + 0x570, pick([0, 1, 1]))
        if P(0.5):
            rec.i32(p + 0xac4, 0)
        if P(0.5):
            rec.i32(p + 0x8bc, cx + r.randint(-60, 60))
            rec.i32(p + 0x8c0, abs(own_y - r.randint(0, 500)))
        if P(0.5):
            rec.i32(p + 0x64, pick([0x14, 0x15, 0x50, 0xc8, 0xfa, 0x12c]))


    if kind == 'challenge' and them:
        # +0x42408 an opponent racing him to where the ball comes down
        # (0x922c07 on: 0x922ce8, 0x9233d4, 0x924000)
        q = pick(them)
        rec.i32(m + 0x42408, q)
        if P(0.5):
            rec.i16(m + 6, pick([0xda, 0xdb, 0xdc, 0xdd, 0xe0]))
        else:
            rec.i16(m + 6, pick([0xcb, 0xcc, 0xcd, 0xd7, 0xd8, 0xd9, 0xd1, 0xd2, 0xd3, 0xda, 0xdb, 0xdc]))
        if P(0.7):
            rec.i32(q + 0x8f4, pick([0, 0x1f4, 0x190, 0x325] + WINNING[:3]))
        if P(0.3):
            rec.i32(m + 0x42420, q)
        rec.i32(p + 0xb90, pick([0, 10, 30, 60]))
        rec.i32(m + 0x1ec, pick([-1, now, now + 1, now + 3, now + 6, now + 12]))
        rec.i32(q + 0x34, now + pick([0, 1, 2, 4, 8, 15]))
        rec.i32(ball + 0xc, now + pick([1, 3, 6, 10, 20, 0, -1]))
        if P(0.6):
            rec.i32(ball + 0x3f20, mc.i32(ball + 8) - pick([1, 2, 5]))
        if P(0.5):
            rec.i32(ball + 4, now - pick([4, 5, 8, 15]))
        rec.i32(p + 0xb8c, pick([5, 10, 20]))
        for o in (0xc20, 0xc18, 0xc30, 0xb90, 0xba4):
            if P(0.5):
                rec.i32(p + o, pick([0, 2, 5, 10, 15, 20]))
        lx, ly = mc.i32(p + 0x48) + r.randint(-120, 120), mc.i32(p + 0x4c) + r.randint(-150, 150)
        rec.i32(ball + 0x30, lx)
        rec.i32(ball + 0x34, ly)
        d = pick([20, 50, 100, 150, 250])
        rec.i32(q + 0x48, lx + r.randint(-d, d))
        rec.i32(q + 0x4c, ly + r.randint(-d, d))
        rec.i32(q + 0x38, mc.i32(q + 0x48))
        rec.i32(q + 0x3c, mc.i32(q + 0x4c) if P(0.5) else abs((Lh - own_y) - r.randint(0, 320)))
        rec.i32(q + 0x64, pick([0, 0x14, 0x1e, 0x1f, 0x3c, 0x64, 0x78, 0xc8, r.randint(0, 0x190)]))
        rec.i32(p + 0x64, pick([0, 0x14, 0x1e, 0x1f, 0x3c, 0x64, 0x78, 0xc8, r.randint(0, 0x190)]))
        for o in (0x9c0, 0x9c1):
            rec.i8(q + o, pick([0, 0, 1]))
        rec.i16(ball + 0x3eec, pick([0x27, 0x28, 0x8b, 0x8c, 0xb4, 0xdc, 0xdd, 0x140, 0x141, r.randint(0, 359)]))
        if P(0.6):
            rec.i32(p + 0x8d0, now + pick([0, 1, 3, 8, 20]))
            rec.i32(p + 0x8f4, pick(LATE5 + [0, 0x1f4]))
        if P(0.5):
            rec.i32(m + 0x423e0, pick([-1, now, now + 5]))
        if P(0.5):
            for t in mates[:4] + them[:2]:
                if P(0.5):
                    rec.i32(t + 0x48, lx + r.randint(-60, 60))
                    rec.i32(t + 0x4c, ly + r.randint(-60, 60))
    if kind == 'chase' and mates:
        # 0x9225cc: +0x42408 a mate, the ball's spot near the end he attacks,
        # his pressure man (+0x8b4, up to date by +0x9bb) far off: 00932250
        q = pick(mates)
        rec.i32(m + 0x42408, q)
        rec.i32(p + 0x64, pick([0x259, 0x300, 0x191, 0x1c0]))
        if P(0.5):
            rec.i32(m + 0xd0, now)
            rec.i32(ball + 0x10, now + pick([1, 5, 20]))
        end = 0 if mc.u8(p + 0x5b) else Lh
        rec.i32(ball + 0x30, cx + r.randint(-80, 80))
        rec.i32(ball + 0x34, abs(end - r.randint(0, 140)))
        rec.i8(p + 0x9bb, 1)
        far = pick(them or mates)
        rec.i32(p + 0x8b4, far)
        rec.i32(far + 0x48, mc.i32(p + 0x48) + pick([-1, 1]) * r.randint(100, 300))
        rec.i32(far + 0x4c, mc.i32(p + 0x4c) + pick([-1, 1]) * r.randint(100, 300))
        rec.i32(ball + 0x3ef0, pick([opp, opp, team, 0]))
        rec.i32(m + 0x1ec, pick([-1, now, now + 2]))
        rec.i32(q + 0x34, now + pick([0, 3, 10]))


    if kind == 'press':
        # 0x9240cd: nobody (or a mate) last man, the ball's spot short of
        # +0x84, his pressure man (+0x8b4) quicker, the ball ending near him
        rec.i32(m + 0x42408, pick([0, 0] + mates[:2]))
        rec.i32(ball + 0x3f20, mc.i32(ball + 8) - pick([1, 2, 5]))     # loose (008c5510)
        if P(0.7):
            rec.i32(ball + 4, now - pick([4, 5, 8, 15]))           # an old path (0x9238c8)
        short = -1 if mc.u32(m + 0x5ebc) == team else 1          # 008f6ce0's side
        rec.i32(m + 0x6d4, mc.i32(p + 0x84) + (short if P(0.75) else -short) * r.randint(1, 300))
        rec.i32(m + 0x6d0, cx + r.randint(-200, 200))
        rec.i8(p + 0x9bb, 1)
        q = pick(them or mates)
        rec.i32(p + 0x8b4, q)
        rec.i32(p + 0x64, pick([0, 0x14, 0x1e, 0x3c, 0x64, 0xc8, r.randint(0, 0x190)]))
        rec.i32(q + 0x64, pick([0, 0x1e, 0x64, 0xc8, 0x190, 0x258, r.randint(0, 0x258)]) if P(0.4)
                else mc.i32(p + 0x64) * 5 // 4 + pick([0, 1, 30]))
        rec.i32(p + 0xb8c, pick([0, 3, 10, 20, 40, 60]))
        if P(0.7):
            rec.i32(p + 0x8f4, pick(LATE5 + LATE5[:3] + [0, 0x1f4]))
            rec.i32(p + 0x8d0, now + pick([-1, 0, 2, 8, 20]))
        if P(0.5):
            rec.i32(m + 0x423e0, pick([-1, now, now + 5]))
        end, base = mc.i32(ball + 8), mc.i32(ball + 4)
        if 0 <= end - base < 1000:
            e = ball + 0x58 + (end - base) * 16
            d = pick([30, 100, 170, 300])
            rec.i32(e, mc.i32(p + 0x48) + r.randint(-d, d))
            rec.i32(e + 4, mc.i32(p + 0x4c) + r.randint(-d, d))
            rec.i32(e + 8, pick([0, 0, 5, 20]))
        path_points(rec, r, p, [now, now + 1], hs=[0, 0, 5, 20])
        if P(0.5):
            rec.i32(m + 0x1ec, pick([-1, now, now + 3]))


    if kind == 'past':
        # 0x921afe on: the last man still has the ball coming (+0x1ec), the
        # ball past his line (fourc-leaves ballPastLine) and later than 16
        # ticks on, the ball's spot (+0x6d4) in his own end: 0x921ba7
        q = pick(mates + them)
        rec.i32(m + 0x42408, q)
        t = now + pick([-3, -1, 0, 1, 2])
        rec.i32(m + 0x1ec, t)
        rec.i32(q + 0x34, t + pick([1, 2, 5]))
        rec.i32(p + 0x64, pick([0x1f, 0x40, 0x80, 0x100]))
        rec.i32(p + 0xb8c, pick([5, 10, 20]))
        other = mc.u32(m + 0x88)
        if mc.u32(m + 0x5ebc) == other:
            other = mc.u32(m + 0x8c)
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x20000)
        beyond = opp != other
        rec.i32(ball + 0x40, mc.i32(p + 0x84) + (1 if beyond else -1) * r.randint(1, 200))
        rec.i32(ball + 0x3ef4, pick([10, 20]))
        rec.i32(m + 0xd0, now + pick([0, 2]))
        rec.i32(ball + 0x10, now + pick([0x11, 0x14, 0x20, 0x40]))
        own = mc.u32(m + 0x5ebc) == team
        rec.i32(m + 0x6d4, r.randint(0, 0x1c1) if own else Lh - r.randint(0, 0x1c1))
        rec.i16(m + 6, pick([0xd8, 0xd9, 0xda, 0xdb, 0xdc]))
        if P(0.6):
            rec.i32(p + 0x8f4, pick([0x1c4, 0x19e, 0x19f, 0x3e9, 0, 0x190, 0x1f4, 0x196]))
        if P(0.5):
            rec.i32(m + 0x1f0, now + pick([1, 5]))
            rec.i32(p + 0xb90, pick([-4, -5, 0]))


    if kind == 'restart':
        # 0x921f8c on, not late: a restart taker (+0x42414) with the kind
        # 0x13a (+0x1a0) and his +0xc14 draw over F+0x34: 0x922041
        q = pick(w.players)
        rec.i32(m + 0x42414, q)
        rec.i32(q + 0xc14, pick([20, 50, 100]))
        rec.i32(m + 0x1a0, 0x13a if P(0.8) else pick([0x139, 0x13b]))
        rec.i32(m + 0x42688, pick([-1, now - 1]))
        rec.i32(p + 0x8f4, pick([0, 0x1f4, 0x190, 0x325, 0x3e9, 0x3e9]))
        rec.i32(p + 0x9c8, now - pick([0, 1, 5]))
        rec.i32(p + 0xbe4, pick([0, 0, 1]))
        rec.i32(p + 0x64, pick([0x14, 0x15, 0x13, 0x40, 0x80]))
        rec.i16(m + 6, pick([0xdb, 0xdc, 0xdd, 0xcb, 0xcc, 0xcd, 0xce, 0xcf, 0xd8, 0xd9, 0xda]))
        if mc.i32(p + 0x8f4) == 0x3e9 and P(0.7):
            rec.i16(m + 6, pick([0xd8, 0xd9, 0xda]))      # 0x921fc8's gate
        if P(0.7) and them:
            q2 = pick(them + mates[:1])
            rec.i32(m + 0x42408, q2)
            t = now + pick([1, 5, 15, 30, 60])
            rec.i32(m + 0x1ec, t)
            rec.i32(q2 + 0x34, t - pick([0, 1, 3]))
            rec.i32(p + 0x8d0, now + pick([0, 2, 10]))
            rec.i8(q2 + 0x9c0, pick([0, 0, 1]))
            rec.i32(p + 0xb90, pick([0, 5, 15]))
            if mc.i32(p + 0x8f4) != 0x3e9:
                rec.i16(m + 6, pick([0xd1, 0xd2, 0xd3, 0xdb, 0xdc, 0xdd, 0xcc, 0xcd]))
        if P(0.5):
            rec.i32(ball + 0x3f20, mc.i32(ball + 8) - pick([1, 2]))


    if kind == 'race' and them:
        # 0x922ce8 -> 0x922f6e: the ball comes down near him (a path he can
        # meet, 0090f900), the opponent last man +0x42408 due a bit later:
        # 0x922d78 / 0x922dd7 / 0x922fbf
        q = pick(them)
        rec.i32(m + 0x42408, q)
        rec.i32(q + 0x8f4, pick([0, 0x1f4, 0x325]))
        rec.i32(p + 0x8f4, pick([0, 0x1f4, 0x325]))
        rec.i32(p + 0xb8c, pick([20, 40]))
        rec.i32(p + 0xb90, pick([0, 20, 40]))
        rec.i32(p + 0x64, pick([0x14, 0x1e, 0x3c, 0x64]))
        rec.i16(m + 6, pick(VERSIONS + [0xd1, 0xd2, 0xd3, 0xd7, 0xd8, 0xda, 0xdb, 0xdc] * 3))
        rec.i32(ball + 0x3f20, mc.i32(ball + 8) - 1)
        rec.i32(ball + 4, now - pick([4, 6]))
        base = now - 4
        dd = pick([60, 60, 150])                    # beyond 0x78 for 0x922dd7
        if dd > 100:
            rec.i16(m + 6, pick([0xd7, 0xd8, 0xd9]))       # 0x922dd7's gate
            rec.i32(p + 0xb90, pick([20, 40]))
            # both in his own box (0090cbf0, 0090f900's 0x100 rule):
            # he 0x78+ from where it lands, it 0x64+ from his goal
            sgn = 1 if own_y == 0 else -1
            rec.i32(p + 0x48, cx + 90)
            rec.i32(p + 0x4c, own_y + sgn * 130)
            lx, ly = cx - 60, own_y + sgn * pick([105, 120, 140])
        else:
            lx, ly = mc.i32(p + 0x48) + r.randint(-dd, dd), mc.i32(p + 0x4c) + r.randint(-dd, dd)
        land = now + pick([4, 8, 12])
        rec.i32(ball + 0xc, land)
        rec.i32(ball + 0x30, lx)
        rec.i32(ball + 0x34, ly)
        h = pick([0x10, 0x150, 0x100, 0xb4]) if not mc.u8(p + 0x5b) else pick([0x90, 0xb4, 0xd0])
        rec.i16(ball + 0x3eec, h)
        b, e = mc.i32(ball + 4), mc.i32(ball + 8)
        for t in range(now, min(e, now + 30) + 1):
            if 0 <= t - b < 1000:
                k = ball + 0x58 + (t - b) * 16
                f = min(1, (t - now) / max(1, land - now))
                if dd > 100:                        # in the air over his head first
                    sx, sy = mc.i32(p + 0x48), mc.i32(p + 0x4c)
                    rec.i32(k, int(sx + f * (lx - sx)))
                    rec.i32(k + 4, int(sy + f * (ly - sy)))
                    rec.i32(k + 8, 0 if t >= land else pick([5, 11, 13, 20]))
                else:
                    rec.i32(k, int(lx + (1 - f) * 40))
                    rec.i32(k + 4, int(ly + (1 - f) * 40))
                    rec.i32(k + 8, 0 if t >= land else 20)
        t1 = now + pick([1, 2, 3, 8, 12, 20, 30])       # early: 0090f900's 0x2000 end (0x922df5)
        rec.i32(m + 0x1ec, t1)
        rec.i32(q + 0x34, t1 - pick([0, 1, 2]))
        rec.i32(p + 0x8d0, now + pick([0, 1, 4]))
        qd = pick([150, 4, 4])                    # on the ball's spot: 0x922fbf's 0090f5c0
        if dd > 100:                              # further off than he is (0x922d87)
            qd = 150
            rec.i32(q + 0x48, lx + pick([-1, 1]) * r.randint(250, 350))
            rec.i32(q + 0x4c, ly + pick([-1, 1]) * r.randint(250, 350))
            rec.i16(ball + 0x3eec, pick([0x10, 0x150]) if not mc.u8(p + 0x5b) else pick([0x90, 0xb4, 0xd0]))
        else:
            rec.i32(q + 0x48, lx + r.randint(-qd, qd))
            rec.i32(q + 0x4c, ly + r.randint(-qd, qd))
        rec.i32(q + 0x38, mc.i32(q + 0x48))
        rec.i32(q + 0x3c, mc.i32(q + 0x4c))
        rec.i8(q + 0x9c0, pick([0, 0, 1]))
        if qd < 10:
            # his last history tick soon, so positionAt (008c6af0's) gives his
            # destination (+0x38 / +0x3c) with his feet (heading +0x42) on
            # the ball's spot: 0090f5c0 within 0xa at 0x922fef
            rec.i32(q + 0x34, now + 1)
            rec.i16(m + 6, pick([0xd1, 0xd2, 0xd3]))           # 0x922fbf's gate
            rec.i8(q + 0x9c0, 0)
            hq = r.randint(0, 359)
            rec.i16(q + 0x42, hq)
            fx, fy = mc.i32(0xdbf120 + hq * 0x3c), mc.i32(0xdbf124 + hq * 0x3c)
            rec.i32(q + 0x38, lx - fx + r.randint(-4, 4))
            rec.i32(q + 0x3c, ly - fy + r.randint(-4, 4))


    if kind == 'airc':
        air_route(rec, r, p)
    if kind == 'markx':
        mark_more(rec, r, p)
    if kind == 'late':
        late_route(rec, r, p)
    if kind == 'race2':
        race_feet(rec, r, p)
    if kind == 'chal2':
        race_feet(rec, r, p, 'challenge')
    if kind == 'pend':
        pend_route(rec, r, p)
    if kind == 'press2':
        press_more(rec, r, p)
    if kind == 'loose2':
        loose_more(rec, r, p)


def loose_more(rec, r, p):
    """A ball he can get to first near his own goal (0x9245f7) with a
    holder set after all (+0x423f8, 0x9249bb) or the man he marks dealt
    with (+0x42680, 0x924f77), his team-mates away (0x924899)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    scenario(rec, r, p, pick(['loose', 'mark', 'last']))
    team = mc.u32(p + 0x6c)
    if r.random() < 0.6:
        rec.i32(m + 0x423f8, pick(w.players))
    if r.random() < 0.4:
        rec.i32(m + 0x42680, pick(w.players))
        rec.i32(m + 0x6d8, pick([0, 5, 0x1d]))
    if r.random() < 0.3:
        rec.i32(p + 0x64, pick([0, 5, 0x14]))   # 0x924f3e: slow enough to challenge
    q = mc.u32(p + 0xac4)
    if q and r.random() < 0.7:
        # the man he marks within 0x3c of his own goal point (00905080, 0x92541c)
        rec.i32(q + 0x48, mc.i32(q + 0x80) + r.randint(-20, 20))
        rec.i32(q + 0x4c, (mc.i32(q + 0x78) if mc.u8(q + 0x5b) else 0) + r.randint(-20, 20))
        k = mc.u32(team + 0x52c)
        if k and r.random() < 0.7:
            # his team's +0x52c man nearer still (0x9253a3 on to 0x92540a)
            rec.i32(k + 0x48, mc.i32(k + 0x80))
            rec.i32(k + 0x4c, mc.i32(k + 0x78) if mc.u8(k + 0x5b) == 0 else 0)
    ball = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    b, e = mc.i32(ball + 4), mc.i32(ball + 8)
    if r.random() < 0.6:
        # the ball 0x50..0xc8 from his goal point at now + 4 / +0x1ec (0x924704)
        gy = mc.i32(p + 0x78) if mc.u8(p + 0x5b) == 0 else 0
        for t in (now + 4, mc.i32(m + 0x1ec)):
            if b <= t <= e and t - b < 1000:
                k = ball + 0x58 + (t - b) * 16
                bx = mc.i32(p + 0x80) + pick([0x55, 0x70, 0xa0, -0x60])
                rec.i32(k, bx)
                rec.i32(k + 4, gy)
                if r.random() < 0.5:
                    # standing there already: arrival by +0x8d0 (0x9249af)
                    rec.i32(p + 0x48, bx + r.randint(-6, 6))
                    rec.i32(p + 0x4c, gy + r.randint(-6, 6))
    if r.random() < 0.5:
        # nobody of his near the point (KH.matesNear 0: roll(0) = 0)
        for q in w.players:
            if q != p and mc.u32(q + 0x6c) == team and r.random() < 0.9:
                rec.i32(q + 0x48, mc.i32(q + 0x48) // 4)


def press_more(rec, r, p):
    """The press (0x9240e6 .. 0x9244d5) with a late run still going
    (0x9241be / 0x9241ed), the arrival against the claimer's tick
    (+0x423dc / +0x423e0, 0x9243bd) and the rolls on +0xb8c / +0xb90 /
    +0xc20 at either end (0x923fb8, 0x9242b7, 0x9243a7)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda x: r.random() < x
    scenario(rec, r, p, 'press')
    ball = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    team = mc.u32(p + 0x6c)
    if P(0.5):
        rec.i32(m + 0x42408, 0)
    if P(0.6):
        rec.i32(p + 0x8f4, pick(LATE5[:3]))
        rec.i32(p + 0x8d0, now + pick([1, 2, 5, 10, 30]))
    if P(0.5):
        rec.i32(p + 0x24, mc.i32(ball + 4) + pick([1, 5]))
    if P(0.5):
        rec.i32(m + 0x423dc, pick(w.players))
        rec.i32(m + 0x423e0, pick([-1, now, now + 2, now + 10, now + 60]))
    elif P(0.5):
        rec.i32(m + 0x423dc, 0)
    for o, v in ((0xb8c, [-2, 0, 5, 30]), (0xb90, [-5, -3, -3, -2, 0, 5, 30]), (0xc20, [0, 1, 5, 30])):
        if P(0.4):
            rec.i32(p + o, pick(v))
    if P(0.3):
        rec.i32(p + 0x30, pick([0, 10, 26, 40]))
    fuzz_more(rec, r, p)
    if P(0.6):
        # through 0x9240e6 to 0x924157: +0x6d4 short of his line +0x84, a
        # quicker man in the field, the ball's last point near him
        rec.i32(m + 0x6d4, mc.i32(p + 0x84) + pick([-60, -5, 5, 60]))
        rec.i32(m + 0x6d0, mc.i32(p + 0x48) + r.randint(-200, 200))
        rec.i32(p + 0x64, pick([0, 5, 0x14]))
        if P(0.6):
            # a late run still going (0x9241be -> 0x9241ed)
            rec.i32(p + 0x8f4, pick(LATE5[:3]))
            rec.i32(p + 0x8d0, now + pick([2, 5, 10, 30]))
            rec.i32(m + 0x423e0, pick([-1, -1, now + 40]))
            rec.i32(p + 0x24, mc.i32(ball + 4) + pick([1, 5, -3]))
        if P(0.4):
            rec.i32(p + 0xc20, pick([0, 1]))     # 0x9242b7: the second draw 0
        if P(0.4):
            rec.i32(p + 0xb8c, pick([30, 100]))  # 0x9243a7: a draw above 0
        b, e = mc.i32(ball + 4), mc.i32(ball + 8)
        if 0 <= e - b < 1000:
            k = ball + 0x58 + (e - b) * 16
            rec.i32(k, mc.i32(p + 0x48) + r.randint(-60, 60))
            rec.i32(k + 4, mc.i32(p + 0x4c) + r.randint(-60, 60))


def pend_route(rec, r, p):
    """0x9226b4 -> 0x922854 -> 0x9229ac: late with no holder, his run
    (+0x8d0) still going, the last man (+0x42408) due at +0x1ec within it
    but himself due 8+ ticks later (+0x34), the ball at that man's feet at
    +0x1ec (0090f5c0), and he the pending man (+0x42684, 008f4420)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    race_feet(rec, r, p, pick(['race', 'challenge']))
    q = mc.u32(m + 0x42408)
    if not q:
        return
    ball = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    rec.i32(p + 0x8f4, pick(LATE5[:3]))
    rec.i32(m + 0x423f8, 0)
    rec.i32(p + 0x8d0, now + pick([10, 20, 40]))
    rec.i32(p + 0x34, now + pick([1, 10, 30]))
    b = mc.i32(ball + 4)
    rec.i32(p + 0x24, b + pick([1, 5, 30]))
    t1 = now + pick([1, 2, 3])
    rec.i32(m + 0x1ec, t1)
    rec.i32(q + 0x34, t1 + pick([8, 10, 16, 30]))
    rec.i32(p + 0x64, pick([0x258, 0x320, 0x3e8]))
    if r.random() < 0.7:
        rec.i32(m + 0x42684, p)
    if r.random() < 0.4:
        # his target exactly 0xc7 / 0xc8 / 0xc9 from his goal point (0x92276f)
        gy = mc.i32(p + 0x78) if mc.u8(p + 0x5b) == 0 else 0
        rec.i32(p + 0x8bc, mc.i32(p + 0x80) + pick([0xc7, 0xc8, 0xc9, -0xc8]))
        rec.i32(p + 0x8c0, gy)
    # the ball at his feet at +0x1ec: his history entry there (+0x14, 0x1c
    # a tick from +0x24) gives the place and heading 008c6af0 reads
    hist, start = mc.u32(q + 0x14), mc.i32(q + 0x24)
    if not hist or not (start <= t1 < start + 8):
        return
    e = hist + (t1 - start) * 0x1c
    hq = r.randint(0, 359)
    dx, dy = mc.i32(e), mc.i32(e + 4)
    rec.i16(e + 0x10, hq)
    fx, fy = mc.i32(0xdbf120 + hq * 0x3c), mc.i32(0xdbf124 + hq * 0x3c)
    if 0 <= t1 - b < 1000:
        k = ball + 0x58 + (t1 - b) * 16
        rec.i32(k, dx + fx + r.randint(-5, 5))
        rec.i32(k + 4, dy + fy + r.randint(-5, 5))
        rec.i32(k + 8, pick([0, 0, 5]))


def feet_place(mc, q, t):
    """Where 008c6af0 puts q at tick t (Mv.positionValues): his history
    entry (+0x14, 0x1c a tick from +0x24) before +0x34, else his target
    and heading (+0x38 / +0x3c / +0x42)."""
    if t < mc.i32(q + 0x34):
        e = mc.u32(q + 0x14) + max(0, t - mc.i32(q + 0x24)) * 0x1c
        return mc.i32(e), mc.i32(e + 4), mc.u16(e + 0x10) % 360
    return mc.i32(q + 0x38), mc.i32(q + 0x3c), mc.u16(q + 0x42) % 360


def race_feet(rec, r, p, base='race'):
    """The race (0x922ce8) with the last man due after +0x1ec (+0x34
    later: 0x9230be, 0x923659) and the ball at his feet when he gets
    there or at +0x1ec (0090f5c0 under 0x14): his history ends at +0x34
    on his destination, the path's points at both ticks low on his feet."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    scenario(rec, r, p, base)
    q = mc.u32(m + 0x42408)
    if not q:
        return
    ball = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    t1 = mc.i32(m + 0x1ec)
    if t1 <= now or r.random() < 0.2:
        t1 = now + pick([1, 1, 2, 4])
        rec.i32(m + 0x1ec, t1)
    tq = t1 + pick([1, 2, 3, 0, -1, 9, 12, 16])  # 0 / -1: both due by now + 1 (0x923740);
    # 9..16: he gets there 8+ ticks before the last man (0x922854 -> 0x9229ac)
    if r.random() < 0.4:
        rec.i32(m + 0x42684, p)                 # 008f4420: he is the pending man
    if r.random() < 0.3:
        # entry draw 0 (F+0x10) and roll(+0xb8c + 2) 0: the +-3 spread on
        # the arrival tick (0x922e92)
        rec.i32(p + 0xb90, -5)
        rec.i32(p + 0xb8c, -2)
    if r.random() < 0.25:
        # the last man quick and holding (+0x9c1), he quicker still (0x923418)
        rec.i8(q + 0x9c0, 0)
        rec.i8(q + 0x9c1, 1)
        rec.i32(q + 0x64, pick([0x3e8, 0x320]))
        rec.i32(p + 0x64, pick([0x258, 0x320, 0x3e8]))
    rec.i32(q + 0x34, tq)
    rec.i8(q + 0x9c0, 0)
    hq = r.randint(0, 359)
    rec.i16(q + 0x42, hq)
    fx, fy = mc.i32(0xdbf120 + hq * 0x3c), mc.i32(0xdbf124 + hq * 0x3c)
    dx, dy = mc.i32(q + 0x38), mc.i32(q + 0x3c)
    b, e = mc.i32(ball + 4), mc.i32(ball + 8)
    exact = r.random() < 0.4      # 0090f5c0 exactly 0x13 / 0x14 / 0x15 (0x923659 `< 0x14`)
    for t in (t1, tq):
        if 0 <= t - b < 1000 and t <= e and r.random() < 0.8:
            px, py, ph = feet_place(mc, q, t)
            fx, fy = mc.i32(0xdbf120 + ph * 0x3c), mc.i32(0xdbf124 + ph * 0x3c)
            k = ball + 0x58 + (t - b) * 16
            if exact:
                rec.i32(k, px + fx + pick([0x13, 0x14, 0x15, -0x14]))
                rec.i32(k + 4, py + fy)
                rec.i32(k + 8, 0)
            else:
                rec.i32(k, px + fx + r.randint(-8, 8))
                rec.i32(k + 4, py + fy + r.randint(-8, 8))
                rec.i32(k + 8, pick([0, 0, 5, 20]))
    if r.random() < 0.4:
        rec.i32(m + 0x423dc, pick([q, p] + w.players[:3]))
        rec.i32(m + 0x423e0, pick([-1, now, tq, tq + 5, now + 40]))
    if r.random() < 0.3:
        # his target on his own spot: 008c6410 gives his heading +0x50; the
        # ball's heading +0x3eec 0x2d / 0x69 / 0xa5 / 0xb4 off it, +-1
        # (0x923585 .. 0x9235b0)
        rec.i32(p + 0x8bc, mc.i32(p + 0x48))
        rec.i32(p + 0x8c0, mc.i32(p + 0x4c))
        hp = r.randint(0, 359)
        rec.i16(p + 0x50, hp)
        off = pick([0x2d, 0x69, 0xa5, 0xb4]) + pick([-1, 0, 1])
        rec.i16(ball + 0x3eec, (hp - off * pick([1, -1])) % 360)


def late_route(rec, r, p):
    """0x921834 (P3-C6): one of the three late actions with the ball in
    the air (+0x3f06) and not past his line, his pace 0x3c or more, the
    opponents' first man (+0x534) quicker than him and their man on the
    ball (+0x42420), the last man's tick (+0x1ec) after the ball's landing
    (+0x10) and that a good way off, his spot (+0x8e4) in the box he
    attacks: 0x921872 / 0x92187e / 0x921886."""
    import groups_p3d as D
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    them = [q for q in w.players if mc.u32(q + 0x6c) != team]
    ball = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    rec.i8(p + 0xaa7, 0)
    rec.i32(m + 0x5ec0, 0)
    rec.i32(p + 0x8f4, pick(LATE5[:3]))
    rec.i8(ball + 0x3f06, 1)
    rec.i32(ball + 0x3ef4, pick([-1, -5, 0, 3]))
    rec.i32(p + 0x64, pick([0x3c, 0x40, 0x60, 0x80]))
    rec.i32(p + 0x34, now + pick([6, 10, 20]))
    rec.i32(m + 0x6dc, pick([0, 20, 60]))
    k = mc.u32(opp + 0x534)
    if k:
        rec.i32(k + 0x64, pick([0x190, 0x258]))
    if them:
        rec.i32(m + 0x42420, pick(them))
    t = now + pick([7, 8, 9, 10, 12, 20, 2, 3])   # 2 / 3: at the clamp of 0x921662
    rec.i32(ball + 0x10, t)
    rec.i32(m + 0x1ec, pick([t + 1, t + 3, -1, now + 2, 0, 0]))   # 0: the `<= -1` bound (0x921834)
    rec.i32(m + 0x1f0, pick([-1, now + 3]))
    x, y, _ = D.box_point(mc, m, p, r)
    rec.i32(p + 0x8e4, x)
    rec.i32(p + 0x8e8, y)


def mark_more(rec, r, p):
    """The man he marks (0x924cae on) with the figures that size the run
    (P3-C6): a big +0xc18 (the run length at 0x925389, 0x92548d's cap),
    a long unit +0xa0da0 that takes 008c6240's spot off the pitch
    (0x925645 / 0x92587d clamps), his and the man's headings."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    scenario(rec, r, p, 'mark')
    if r.random() < 0.6:
        rec.i32(p + 0xc18, pick([30, 40, 50, 60, 80, 100]))
    if r.random() < 0.5:
        rec.i32(m + 0xa0da0, pick([40, 80, 150, 300]))
    if r.random() < 0.4:
        rec.i32(p + 0x8f4, pick([0x19d, 0x19d, 0x190, 0]))
    if r.random() < 0.4:
        rec.i16(p + 0x50, r.randint(0, 359))
    q = mc.u32(p + 0xac4)
    if q and r.random() < 0.5:
        rec.i16(q + 0x50, r.randint(0, 359))
    if r.random() < 0.3:
        rec.i32(p + 0x8, r.randint(0, 40))
        rec.i32(p + 0xba4, pick([0, 5, 10, 19, 20]))
    if r.random() < 0.3:
        rec.i32(p + 0x8b0, pick([0, 10, 0x31, 0x32, 100]))
        rec.i8(p + 0x9bb, 1)
    fuzz_more(rec, r, p)


def air_route(rec, r, p):
    """0x921db1 (P3-C6): the late run with no holder, his pace 0x14 or less
    (0x14 itself skips 0x9218d7's other challenge), the ball landed
    earlier (+0x3ef8 before now), so 0091f280 hands over to 0091cd80
    (groups_p3d's fields for it) and the giant tests its answer."""
    import groups_p3d as D
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    ball = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    D.root_fuzz(rec, r, p)
    for f in r.sample(D.FOCUS, r.choice([0, 1, 1, 2])):
        f(rec, r, p)
    if r.random() < 0.6:
        # the spot in the box he attacks: 0091cd80's reach grows with a
        # draw on +0x344, enough to cover his 0x14 (see the pace below)
        D.f_box(rec, r, p)
        rec.i32(p + 0x344, pick([10, 20, 40, 80]))
    rec.i8(p + 0xaa7, 0)
    rec.i32(m + 0x5ec0, 0)
    rec.i32(p + 0x8f4, pick(LATE5))
    rec.i8(ball + 0x3f06, 0)
    rec.i32(p + 0x64, pick([0x14, 0x14, 0x14, 0, 5, 0x13]))
    rec.i32(p + 0x8d0, now + pick([0, -1, -5, 2, 5]))     # later than now: 0x92197c
    rec.i32(m + 0x423f8, 0)
    rec.i32(m + 0x42410, 0)
    rec.i32(ball + 0x3ef8, now - pick([5, 6, 10, 20]))
    rec.i32(m + 0x1f0, now + pick([1, 3, 10]))
    rec.i32(p + 0x24, mc.i32(ball + 4) + pick([1, 5, 30]))
    if r.random() < 0.3:
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) & ~0x10000)
        rec.i32(m + 0x5ec4, 0)
    if r.random() < 0.7:
        # 0091cd80's cost within its reach: low ball, close, little turn
        rec.i32(m + 0x6d8, pick([0, 1, 3, 5, 0x10, 0x14]))
        rec.i32(m + 0x6dc, pick([0, 5, 20, 60, 150]))
        # an old path (+4 eight ticks back or more: no growth of the
        # distance, no lateness), his own tick just after it
        rec.i32(ball + 4, now - pick([8, 9, 12, 2]))
        rec.i32(p + 0x24, mc.i32(ball + 4) + pick([1, 1, 3]))
        rec.i16(ball + 0x3eec, (mc.u16(p + 0x58) + pick([0, 90, 180, 180, 270]) + r.randint(-20, 20)) % 360)
        if r.random() < 0.5:
            rec.i32(p + 0x64, 0)
        if r.random() < 0.6:
            them = [q for q in w.players if mc.u32(q + 0x6c) != mc.u32(p + 0x6c)]
            rec.i32(p + 0xac4, pick(them))
    if r.random() < 0.3:
        # an opponent on the ball: 0x921a3c's way in (+0x1f0 ahead, the
        # path older), 0091cd80's challenges on the holder
        them = [q for q in w.players if mc.u32(q + 0x6c) != mc.u32(p + 0x6c)]
        rec.i32(m + 0x423f8, pick(them))
        if r.random() < 0.5:
            rec.i32(m + 0x42420, mc.u32(m + 0x423f8))
    if r.random() < 0.45:
        # a lower pace with the ball at his feet next tick (0x9218d7:
        # 0090f5c0 within it): his history ends now + 1 at a place whose
        # feet offset for his heading puts the ball there
        pace = pick([0, 0, 1, 3, 5, 8, 10, 0xf, 0x13])
        rec.i32(p + 0x64, pace)
        b, e = mc.i32(ball + 4), mc.i32(ball + 8)
        t = now + 1
        if 0 <= t - b < 1000 and t <= e:
            k = ball + 0x58 + (t - b) * 16
            bx, by = mc.i32(p + 0x48) + r.randint(-30, 30), mc.i32(p + 0x4c) + r.randint(-30, 30)
            rec.i32(k, bx)
            rec.i32(k + 4, by)
            rec.i32(k + 8, pick([0, 0, 3, 10]))
            hq = r.randint(0, 359)
            rec.i32(p + 0x34, t)
            rec.i16(p + 0x42, hq)
            fx, fy = mc.i32(0xdbf120 + hq * 0x3c), mc.i32(0xdbf124 + hq * 0x3c)
            j = pace // 2
            rec.i32(p + 0x38, bx - fx + r.randint(-j, j))
            rec.i32(p + 0x3c, by - fy + r.randint(-j, j))
            if r.random() < 0.35:
                # 0091cd80's long reach on an opponent holder (0x384 /
                # 0x385): the spot just over 0x2bc away and out of his box,
                # no cost (+0x64 0, a low ball, his man +0xac4 set)
                them = [q for q in w.players if mc.u32(q + 0x6c) != mc.u32(p + 0x6c)]
                rec.i32(m + 0x423f8, pick(them))
                rec.i32(p + 0xac4, pick(them))
                rec.i32(m + 0x6dc, r.randint(0x2bd, 0x2f0))
                rec.i32(m + 0x6d8, pick([0, 1, 2]))
                rec.i8(p + 0x8a2, 0)
                rec.i8(p + 0x9bb, 1)                    # +0x8b0 up to date: a heavy press
                rec.i32(p + 0x8b0, pick([0x258, 0x320, 0x3e8]))
                rec.i32(m + 0x6d0, mc.i32(p + 0x80))
                rec.i32(m + 0x6d4, mc.i32(p + 0x78) // 2)
                if pace and r.random() < 0.8:
                    rec.i32(p + 0x64, 0)
                    rec.i32(p + 0x38, bx - fx)
                    rec.i32(p + 0x3c, by - fy)


SCENARIOS = ['loose', 'mark', 'last', 'keeper', 'deep', 'challenge', 'challenge', 'chase', 'press', 'press', 'past', 'restart']


def fuzz_more(rec, r, p):
    """Fields the first fuzz leaves alone (P3-C6): the restart query flags
    of +0x6c8 (008d1df0 and its neighbours), no keeper (+0x534), the man
    being dealt with (+0x42680), the run length unit (+0xa0da0), the man he
    marks (+0xac4) and the bytes and figures of the men the giant reads."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    mates = [q for q in w.players if q != p and mc.u32(q + 0x6c) == team]
    them = [q for q in w.players if mc.u32(q + 0x6c) != team]
    ball = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    if P(0.3):
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) ^ pick([0x2000, 0x4000, 0x8000, 0x10000, 0x10000, 0x20000]))
    if P(0.1):
        rec.i32(m + 0x5ec4, pick([5, 5, 1, 2, 6, 7]))
        rec.i32(m + 0x42424, pick([0, 1]))
    if P(0.08):
        rec.i32(opp + 0x534, 0)
    if P(0.04):
        rec.i32(team + 0x534, 0)
    if P(0.25):
        rec.i32(m + 0x42680, pick(w.players))
    if P(0.2):
        rec.i32(m + 0xa0da0, pick([0, 1, 5, 20, 40, 80, 200]))
    if P(0.3):
        rec.i32(p + 0xac4, pick([0] + them[:4] + mates[:2]))
    if P(0.15):
        rec.i32(p + 0x80, pick([0, 5, 30, mc.i32(p + 0x7c) - 30, mc.i32(p + 0x7c)]))
    for q in (mc.u32(m + 0x42408), mc.u32(p + 0xac4), mc.u32(m + 0x423dc), mc.u32(m + 0x42420)):
        if not q or not P(0.5):
            continue
        for o in (0x9c0, 0x9c1, 0x8a1):
            if P(0.3):
                rec.i8(q + o, pick([0, 1]))
        if P(0.3):
            rec.i32(q + 0x64, pick([0, 0x14, 0x1e, 0x3c, 0x64, 0xc8, 0x12c, 0x190, r.randint(0, 0x258)]))
        if P(0.3):
            rec.i32(q + 0x34, now + pick([-2, -1, 0, 1, 2, 3, 5, 10, 30]))
        if P(0.2):
            rec.i32(q + 0x9c4, pick([0, 0x200, 0x10, 0x480]))
        if P(0.2):
            rec.i32(q + 0xaa8, pick([0] + them[:2] + mates[:2]))
    if P(0.2):
        rec.i32(m + 0x423e0, pick([-1, now - 2, now, now + 1, now + 3, now + 8]))
    if P(0.2):
        rec.i32(ball + 0x10, pick([-1, -1, now, now + 1, now + 8, now + 16, now + 17, now + 40]))
    if P(0.2):
        rec.i32(m + 0xd0, now + pick([-1, 0, 1, 5, 17, 40]))
    if P(0.2):
        rec.i32(p + 0x8f4, pick([0x19d, 0x19d, 0x190, 0x191, 0x325, 0x3e9]))
    if P(0.2):
        rec.i32(p + 0x900, pick([0, 4, 0x10, 0x1400]))
    if P(0.25):
        # paceA under paceB once +0x30 passes 25 (008c6280 / 008c6300)
        rec.i32(p + 0x30, pick([0, 10, 25, 26, 30, 40, 60]))
    if P(0.2):
        rec.i32(p + 0xc18, pick([30, 50, 80]))
    if P(0.2):
        rec.i32(m + 0x6d8, pick([0x1d, 0x1e, 0x1f, 0xe, 0xf, 0x10]))
    if P(0.25):
        import groups_p3d as D
        x, y, _ = D.box_point(mc, m, p, r)
        rec.i32(p + 0x8e4, x)
        rec.i32(p + 0x8e8, y)
    if P(0.1):
        rec.i32(p + 0x8f4, 0x3ea)
    for o, z in ((0xb90, -5), (0xb8c, -2), (0xba4, -10), (0xbe4, -2)):
        # the entry draw on this figure always 0 (a draw below 0): F+0x10,
        # F+0x30, F+8, F+0x34
        if P(0.1):
            rec.i32(p + o, z)
    if P(0.2):
        rec.i8(m + 0x144, pick([0, 1]))
        rec.i32(m + 0x42410, pick([0, p] + mates[:2] + them[:2]))
    if P(0.1):
        rec.i32(m + 0x42684, p)                 # 008f4420: he is the pending man
    if P(0.1) and mc.u32(opp + 0x534):
        # their first man slow, little run left: (6dc + 2 * pace - 500) / 100 + 2
        # under 2 (0x92161c)
        rec.i8(ball + 0x3f06, 1)
        rec.i32(mc.u32(opp + 0x534) + 0x64, pick([0, 0x32, 0x64, 0xc8]))
        rec.i32(m + 0x6dc, pick([0, 1, 50]))
        # its landing tick right at now + 2 (the clamped bound, 0x92166c)
        rec.i32(ball + 0x10, mc.i32(m + 0xb0) + pick([1, 2, 2, 3]))
    if P(0.15) and mates:
        # his own man as the last man (0x9238ac, 0x9240cd)
        rec.i32(m + 0x42408, pick(mates))
        rec.i32(m + 0x1ec, pick([-1, now + 1, now + 3, now + 10]))
    if P(0.15):
        rec.i32(p + 0x64, pick([0, 5, 0x14, 0x1e, 0x200, 0x258]))
    if P(0.12):
        # someone exactly on his goal-side spot (+0x80, 008c6240): 008d0750
        # has no second answer there (0x922962, 0x9250ed)
        gx = mc.i32(p + 0x80)
        gy = -mc.i32(m + 0xa0da0) if mc.u8(p + 0x5b) else mc.i32(p + 0x78) + mc.i32(m + 0xa0da0)
        q = pick([mc.u32(m + 0x42408), mc.u32(p + 0xac4), 0])
        if q:
            rec.i32(q + 0x48, gx)
            rec.i32(q + 0x4c, gy)
            if P(0.5):
                rec.i32(q + 0x38, gx)
                rec.i32(q + 0x3c, gy)
        else:
            rec.i32(m + 0x6d0, gx)
            rec.i32(m + 0x6d4, gy)


def gen_scene(rec, r, kind=None):
    w = rec.w
    if r.random() < 0.7:
        reseed(rec, r, MATCH_RANDOM)
    else:
        scripted_draws(rec, r, MATCH_RANDOM, k=40, zero=r.choice([0.2, 0.5, 0.8]))
    p = w.call['ecx'] if r.random() < 0.3 else r.choice(w.players)
    if r.random() < 0.6:
        fuzz(rec, r, p)
    scenario(rec, r, p, kind or r.choice(SCENARIOS))
    return [probe_call(rec, p, front=True)]


def gen_giant(rec, r):
    w = rec.w
    if r.random() < 0.7:
        reseed(rec, r, MATCH_RANDOM)
    else:
        scripted_draws(rec, r, MATCH_RANDOM, k=40, zero=r.choice([0.2, 0.5, 0.8]))
    p = w.call['ecx'] if r.random() < 0.3 else r.choice(w.players)
    if r.random() < 0.9:
        fuzz(rec, r, p)
    return [probe_call(rec, p, front=True)]


NUDGE_SET = {4, 5, 6, -4, -5, -6}


def nudge_case(r, path):
    """dx, dy for one path of 008d0750, with b (the rounded tenths of dy)
    and a * 400 + b of different signs where the path allows."""
    def plain(lo, hi):
        while True:
            v = r.randint(lo, hi)
            if (abs(v) % 10) * (1 if v >= 0 else -1) not in NUDGE_SET:
                return v
    sx = r.choice([1, -1])
    if path == 'direct':           # a, b both non-zero
        return sx * plain(15, 600), -sx * plain(15, 400)
    if path == 'scale_a':          # b == 0, |a| < 0x14, dy != 0
        return sx * plain(5, 194), r.choice([-4, -3, -2, -1, 1, 2, 3])
    if path == 'scale_b':          # a == 0, |b| < 0x14, dx != 0
        return r.choice([-4, -3, -2, -1, 1, 2, 3]), r.choice([1, -1]) * plain(5, 194)
    if path == 'loop':             # a == b == 0
        return r.choice([-4, -3, -2, -1, 0, 1, 2, 3, 4]), r.choice([-4, -3, -2, -1, 1, 2, 3, 4])
    if path == 'nudged':
        dx = sx * (r.randint(1, 60) * 10 + r.choice([4, 5, 6]))
        return dx, -sx * plain(15, 400)
    return 0, 0                    # equal points


def gen_nudge(rec, r):
    w = rec.w
    install(rec)
    out = []
    for _ in range(6):
        path = r.choice(['direct', 'direct', 'scale_a', 'scale_b', 'loop', 'nudged', 'nudged', 'equal'])
        dx, dy = nudge_case(r, path)
        x0, y0 = r.randint(-40, 700), r.randint(-40, 1080)
        rec.put(w.dump, bytes(0x10))
        out.append((GIANT410, 0, [PROBE_NUDGE, w.dump, x0, y0, x0 + dx, y0 + dy, w.dump + 0x40]))
    return out


GROUPS = {}
for _k in range(1, 35, 3):
    GROUPS[f'm4-p3c4-scene-{_k:02d}'] = (giant_world(_k), gen_scene, 0.15)
# the scenario whose path holds each gate (0x922df5, 0x923342: the 0xdb
# flag picks after 0x922dd7 / 0x92335a)
GATE_SCENE = {0x921ba7: 'past', 0x921cc3: 'past', 0x921d86: 'past', 0x921d92: 'past',
              0x921fc8: 'restart', 0x922041: 'restart', 0x9220ce: 'restart', 0x9220e7: 'restart',
              0x922109: 'restart', 0x922122: 'restart', 0x922161: 'restart', 0x9221a2: 'restart',
              0x9221c2: 'restart', 0x922b67: 'race', 0x922bdc: 'race', 0x922c2f: 'challenge',
              0x922d78: 'race', 0x922da6: 'race', 0x922dd7: 'race', 0x922df5: 'race',
              0x922fbf: 'race', 0x923346: 'challenge', 0x92335a: 'challenge', 0x9233ba: 'challenge',
              0x923c9a: 'challenge', 0x924dd1: 'mark', 0x924e34: 'mark', 0x9252e4: 'mark',
              0x925329: 'mark'}
GATE_K = {**GATES, 0x922df5: 0xdb}


def gen_gate(rec, r):
    """Half the cases: one gate's scenario, then MATCH+6 at K-1, K or K+1
    of that gate; half: the scenarios with their own version picks."""
    if r.random() < 0.5:
        return gen_scene(rec, r, r.choice(['challenge', 'race', 'race', 'race', 'mark', 'restart', 'past']))
    gate = r.choice(sorted(GATE_SCENE))
    out = gen_scene(rec, r, GATE_SCENE[gate])
    rec.i16(rec.w.match + 6, GATE_K[gate] + r.choice([-1, 0, 1]))
    return out


for _k in range(2, 35, 3):
    GROUPS[f'm4-p3c4-gate-{_k:02d}'] = (giant_world(_k), gen_gate, 1.0)


def gen_wide(rec, r, kind=None):
    """A scenario (or none), the first fuzz and the wider one (P3-C6)."""
    w = rec.w
    if r.random() < 0.7:
        reseed(rec, r, MATCH_RANDOM)
    else:
        scripted_draws(rec, r, MATCH_RANDOM, k=40, zero=r.choice([0.2, 0.5, 0.8]))
    p = w.call['ecx'] if r.random() < 0.3 else r.choice(w.players)
    if r.random() < 0.6:
        fuzz(rec, r, p)
    if r.random() < 0.7:
        scenario(rec, r, p, kind or r.choice(SCENARIOS))
    fuzz_more(rec, r, p)
    return [probe_call(rec, p, front=True)]


for _k in range(0, 35, 3):
    GROUPS[f'm4-p3c4-wide-{_k:02d}'] = (giant_world(_k), gen_wide, 1.0)


def gen_markx(rec, r):
    """The man he marks and the run sizes (mark_more)."""
    return gen_scene(rec, r, 'markx')


for _k in range(2, 35, 4):
    GROUPS[f'm4-p3c4-markx-{_k:02d}'] = (giant_world(_k), gen_markx, 1.0)


def gen_late(rec, r):
    """The late actions with the ball in the air (late_route)."""
    return gen_scene(rec, r, 'late')


for _k in range(3, 35, 4):
    GROUPS[f'm4-p3c4-late-{_k:02d}'] = (giant_world(_k), gen_late, 0.5)


def gen_race2(rec, r):
    """The race or the challenge with the last man due late (race_feet)."""
    return gen_scene(rec, r, r.choice(['race2', 'chal2', 'pend']))


for _k in range(0, 35, 4):
    GROUPS[f'm4-p3c4-race-{_k:02d}'] = (giant_world(_k), gen_race2, 0.5)


ALL_KINDS = SCENARIOS + ['markx', 'late', 'race2', 'chal2', 'airc', 'pend', 'press2', 'loose2']


def gen_combo(rec, r):
    """Two scenarios on top of each other and the wide fuzz (P3-C6)."""
    w = rec.w
    if r.random() < 0.7:
        reseed(rec, r, MATCH_RANDOM)
    else:
        scripted_draws(rec, r, MATCH_RANDOM, k=40, zero=r.choice([0.2, 0.5, 0.8]))
    p = w.call['ecx'] if r.random() < 0.3 else r.choice(w.players)
    if r.random() < 0.5:
        fuzz(rec, r, p)
    for kind in r.sample(ALL_KINDS, 2):
        scenario(rec, r, p, kind)
    fuzz_more(rec, r, p)
    return [probe_call(rec, p, front=True)]


for _k in range(1, 35, 3):
    GROUPS[f'm4-p3c4-combo-{_k:02d}'] = (giant_world(_k), gen_combo, 1.0)


def gen_press2(rec, r):
    """The press with a late run and the rolls at both ends (press_more)."""
    return gen_scene(rec, r, 'press2')


for _k in range(2, 35, 4):
    GROUPS[f'm4-p3c4-press-{_k:02d}'] = (giant_world(_k), gen_press2, 0.5)


def gen_loose2(rec, r):
    """The loose ball near his own goal with a holder or a dealt-with man
    (loose_more)."""
    return gen_scene(rec, r, 'loose2')


for _k in range(0, 35, 4):
    GROUPS[f'm4-p3c4-loose-{_k:02d}'] = (giant_world(_k), gen_loose2, 0.5)


def trial(rec, calls, taps):
    """Run the case once to see values at some instructions (taps:
    address -> register name), then put memory back and replay the case's
    writes: a probe-side search for exact bounds (P3-C6)."""
    from unicorn import UC_HOOK_CODE
    from unicorn import x86_const as X
    mc = rec.mc
    seen = {a: [] for a in taps}
    if not hasattr(mc, 'c6_taps'):
        mc.c6_taps = {}

        def tap(uc, addr, size, _):
            t = mc.c6_taps.get(addr)
            if t is not None:
                t[1].append(uc.reg_read(getattr(X, 'UC_X86_REG_' + t[0].upper())))
        mc.uc.hook_add(UC_HOOK_CODE, tap, begin=GIANT415, end=GIANT415 + GIANT_SIZE)
    mc.c6_taps.clear()
    for a, reg in taps.items():
        mc.c6_taps[a] = (reg, seen[a])
    keep = list(rec.writes)
    try:
        for fn, ecx, args in calls:
            mc.call(fn if getattr(mc, 'maps_calls', False) else oracle_lib.A(fn), args, ecx=ecx)
    except oracle_lib.OracleError:
        pass
    mc.c6_taps.clear()
    rec.reset()
    for a, hx in keep:
        rec.put(a, bytes.fromhex(hx))
    return seen


def gen_bound(rec, r):
    """Exact bounds the scenarios only meet by chance (P3-C6): run the case
    once, read the value at the compare, then move one input so the compare
    sees the bound -1 / 0 / +1:
      - 0x9235a9 .. 0x923585: the folded difference of his heading to his
        target (008c6410, read at 0x923572) and the ball's +0x3eec;
      - 0x923424: +0x64 against F+0x34 + 0x5a (F+0x34 + 0x5a at 0x923424)."""
    w, mc = rec.w, rec.mc
    calls = gen_scene(rec, r, r.choice(['chal2', 'race2', 'challenge', 'restart']))
    p = calls[0][1]
    ball = mc.u32(w.match + 0x68)
    seen = trial(rec, calls, {0x923572: 'eax', 0x923424: 'eax'})
    if seen[0x923572] and r.random() < 0.6:
        h = seen[0x923572][0] & 0xffff
        h = h - 0x10000 if h & 0x8000 else h
        off = r.choice([0x2d, 0x69, 0xa5, 0xb4]) + r.choice([-1, 0, 1])
        rec.i16(ball + 0x3eec, h - off * r.choice([1, -1]))
    elif seen[0x923424]:
        rec.i32(p + 0x64, (seen[0x923424][0] + r.choice([-1, 0, 1])) & 0xffffffff)
    return calls


for _k in range(1, 35, 4):
    GROUPS[f'm4-p3c4-bound-{_k:02d}'] = (giant_world(_k), gen_bound, 0.5)


def gen_air(rec, r):
    """0x921db1 and the answers of 0091f280 the giant tests (air_route)."""
    return gen_scene(rec, r, 'airc')


for _k in range(1, 35, 4):
    GROUPS[f'm4-p3c4-air-{_k:02d}'] = (giant_world(_k), gen_air, 1.0)
GROUPS['m4-p3c4-nudge'] = (giant_world(0), gen_nudge, 0.5)
for _k in range(0, 35, 3):
    GROUPS[f'm4-p3c4-giant-{_k:02d}'] = (giant_world(_k), gen_giant, 0.15)


# -- P3-C7: kill groups ---------------------------------------------------------------
# Cases aimed at the mutants of fourc-giant.js the groups above leave alive:
# exact bounds (read once with trial(), then one input moved onto the
# bound, checked with a second trial where the move can change the path)
# and fields next to the ones the giant reads (a dword read one byte off
# sees the neighbour's top byte). gen_kill picks one aim a case.
import math                                           # noqa: E402


def base(rec, r):
    w, mc = rec.w, rec.mc
    reseed(rec, r, MATCH_RANDOM)
    p = w.call['ecx'] if r.random() < 0.3 else r.choice(w.players)
    return p


def flight(rec, r, p, late=True):
    """0x92161c / 0x9216f8 on: a ball in flight (+0x3f06), the opponents'
    keeper (+0x534)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    ball = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    opp = mc.u32(p + 0x70)
    k = mc.u32(opp + 0x534)
    rec.i8(p + 0xaa7, 0)
    rec.i32(m + 0x5ec0, 0)
    rec.i8(ball + 0x3f06, 1)
    rec.i32(p + 0x8f4, r.choice([0x1c4, 0x19e, 0x19f]) if late else r.choice([0, 0x1f4, 0x190]))
    return m, ball, now, opp, k


def k372(rec, r):
    p = base(rec, r)
    m, ball, now, opp, k = flight(rec, r, p)
    mc = rec.mc
    if k:
        rec.i32(k + 0x64, r.choice([0, 1, 2, 0x14, 0x32, 0x62, 0x63, 0x64, 0x65]))
    rec.i32(ball + 0x10, now + r.choice([40, 100, 300]))
    rec.i32(p + 0x64, r.choice([0x3c, 0x3d, 0x64, 0xc8]))
    rec.i32(p + 0x34, now + r.choice([5, 6, 10, 50]))
    return [probe_call(rec, p)]


def k384(rec, r):
    p = base(rec, r)
    m, ball, now, opp, k = flight(rec, r, p, late=r.random() < 0.3)
    mc = rec.mc
    them = [q for q in rec.w.players if mc.u32(q + 0x6c) == opp]
    if them:
        rec.i32(m + 0x42420, r.choice(them))
    rec.i32(p + 0x64, r.choice([0x3c, 0x50]))
    if k:
        rec.i32(k + 0x64, r.choice([0x100, 0x200]))
    rec.i32(ball + 0x10, now + r.choice([40, 100, 300]))
    rec.i32(m + 0x1ec, -1)
    rec.i32(m + 0x1f0, r.choice([0x7fffffff, 0x00ffffff, -1, -1, 5, now + 3]))
    return [probe_call(rec, p)]


def k326(rec, r):
    p = base(rec, r)
    m, ball, now, opp, k = flight(rec, r, p, late=r.random() < 0.5)
    mc = rec.mc
    them = [q for q in rec.w.players if mc.u32(q + 0x6c) == opp]
    if them:
        rec.i32(m + 0x42420, r.choice(them))
    rec.i32(m + 0x6dc, 500)
    e = r.choice([99, 149, 0x15, 0x14, 100])
    if k:
        rec.i32(k + 0x64, e)
    d = (2 * e) // 100 + 2
    rec.i32(ball + 0x10, now + d + r.choice([0, 0, -1, 1]))
    rec.i32(ball + 0x3ef0, 0)
    rec.i32(ball + 0x3ef8, now - r.choice([0, 1]))
    rec.i32(m + 0x42408, 0)
    rec.i32(p + 0x64, r.choice([0x3c, 0x50]))
    return [probe_call(rec, p)]


def k2226(rec, r):
    """0x9244d5: +0x423dc zero with +0x423d8 -1 (its top byte set)."""
    calls = gen_scene(rec, r, 'loose')
    m = rec.w.match
    rec.i32(m + 0x423dc, 0)
    rec.i32(m + 0x423d8, r.choice([-1, -1, 0, rec.mc.i32(m + 0xb0)]))
    rec.i32(m + 0x42408, 0)
    return calls


def to_924899(rec, r, p):
    """0x9245f7 -> 0x924899: +0x64 in (0x1e, 0x78], the ball at +0x1ec
    (now + 1) 0x51..0x78 from his goal centre, +0x6dc 0xc8."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    ball = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    cx, Lh = mc.i32(p + 0x80), mc.i32(p + 0x78)
    rec.i32(p + 0x64, r.choice([0x1f, 0x40, 0x78]))
    rec.i32(m + 0x42410, 0)
    rec.i32(m + 0x42680, 0)
    rec.i32(p + 0x8f4, 0x190)
    rec.i32(p + 0xac4, 0)
    rec.i8(p + 0xaa7, 0)
    rec.i32(m + 0x6d8, r.choice([0, 0x1d]))
    rec.i32(m + 0x6dc, 0xc8)
    t = now + r.choice([0, 1, 2, 3])
    rec.i32(m + 0x1ec, t)
    b, e = mc.i32(ball + 4), mc.i32(ball + 8)
    gy = r.choice([0, Lh])
    if 0 <= t - b < 1000:
        k = ball + 0x58 + (t - b) * 16
        rec.i32(k, cx + r.randint(-20, 20))
        rec.i32(k + 4, abs(gy - r.randint(0x55, 0x75)))
    return t


def k2327(rec, r):
    calls = gen_scene(rec, r, 'loose')
    p = calls[0][1]
    m = rec.w.match
    to_924899(rec, r, p)
    rec.i8(rec.mc.u32(m + 0x68) + 0x3f06, r.choice([0, 1]))
    rec.i32(m + 0x42408, 0)
    rec.i32(m + 0x42404, r.choice([-1, -1, 0]))
    return calls


def k2516(rec, r):
    """0x925060: +0x423f8 zero, +0x423f4 (the other side's cell) set."""
    reseed(rec, r, MATCH_RANDOM)
    p, q = mark_core(rec, r)
    w, mc, m = rec.w, rec.mc, rec.w.match
    rec.i32(m + 0x423f8, 0)
    rec.i32(m + 0x423f4, r.choice(w.players + [-1]))
    if r.random() < 0.7:
        rec.i8(q + 0x9c1, 1)
        rec.i32(q + 0x64, r.choice([0x1e, 0x1f, 0x30]))
        rec.i32(p + 0x64, r.choice([0x40, 0x60]))
    return [probe_call(rec, p)]


def mark_core(rec, r, p=None, d=None):
    """0x924cae -> 0x924fbc: he marks an opponent q who is near his goal,
    he stands goal-side on the line from q to his goal centre."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    if p is None:
        p = base(rec, r)
    team = mc.u32(p + 0x6c)
    them = [q for q in w.players if mc.u32(q + 0x6c) != team]
    q = r.choice(them)
    Lh, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
    own_y = Lh if mc.u8(p + 0x5b) == 0 else 0
    rec.i32(p + 0xac4, q)
    rec.i8(p + 0xaa7, 0)
    rec.i32(p + 0x64, r.choice([0x40, 0x60, 0x100]))
    rec.i32(q + 0x64, r.choice([0, 0x10, 0x1d]))
    rec.i32(m + 0x42680, 0)
    rec.i32(q + 0x8f4, r.choice([0, 0x1f4]))
    rec.i32(q + 0x9c4, 0)
    rec.i8(q + 0x9c1, 1 if r.random() < 0.7 else 0)
    rec.i32(p + 0x8f4, r.choice([0, 0x1f4, 0x190]))
    if d is None:
        d = r.randint(60, 170)
    qx = cx + r.randint(-120, 120)
    qy = abs(own_y - d)
    rec.i32(q + 0x48, qx)
    rec.i32(q + 0x4c, qy)
    rec.i32(q + 0x38, qx)
    rec.i32(q + 0x3c, qy)
    f = r.uniform(0.2, 0.7)
    rec.i32(p + 0x48, int(qx + f * (cx - qx)))
    rec.i32(p + 0x4c, int(qy + f * (own_y - qy)))
    return p, q


def seen1(rec, calls, addr, reg):
    v = trial(rec, calls, {addr: reg})[addr]
    return None if not v else v[0]


def s32(v):
    return v - (1 << 32) if v & 0x80000000 else v


def k1581(rec, r):
    """0x92341a: +0x64 == F+0x34 + 0x5a exactly with a mate next to the
    last man (F+0x20 non-zero)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    calls = gen_scene(rec, r, r.choice(['chal2', 'challenge', 'race2', 'challenge']))
    p = calls[0][1]
    q = mc.u32(m + 0x42408)
    mates = [x for x in w.players if x != p and mc.u32(x + 0x6c) == mc.u32(p + 0x6c)]
    rec.i16(m + 6, r.choice([0xdb, 0xdc, 0xdd, 0xe0]))
    if q:
        rec.i32(q + 0x64, r.choice([0x200, 0x400]))
        rec.i8(q + 0x9c0, 0)
        rec.i8(q + 0x9c1, 0)
    if q and mates:
        for x in r.sample(mates, r.choice([1, 2, 3])):
            for o in (0x48, 0x38):
                rec.i32(x + o, mc.i32(q + o) + r.randint(-6, 6))
            for o in (0x4c, 0x3c):
                rec.i32(x + o, mc.i32(q + o) + r.randint(-6, 6))
    v = seen1(rec, calls, 0x923424, 'eax')
    if v is not None:
        rec.i32(p + 0x64, (s32(v) + r.choice([0, 0, -1, 1])) & 0xffffffff)
    return calls


def k1380(rec, r):
    """0x922e92's +-3 spread on the arrival tick (F+0x10 and the +0xb8c
    roll 0), then +0x1ec / the last man's +0x34 on that tick so the
    compares at 0x922f6e / 0x9230e0 see it."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    reseed(rec, r, MATCH_RANDOM)
    p = w.call['ecx'] if r.random() < 0.3 else r.choice(w.players)
    race_feet(rec, r, p, r.choice(['race', 'challenge']))
    rec.i32(p + 0xb90, -5)
    rec.i32(p + 0xb8c, -2)
    calls = [probe_call(rec, p)]
    q = mc.u32(m + 0x42408)
    v = seen1(rec, calls, 0x922f6e, 'ebx')
    if v is not None and q:
        t = s32(v)
        now = mc.i32(m + 0xb0)
        a = t + r.choice([0, 1, 2, -1, 3])
        if a > now:
            if r.random() < 0.5:
                rec.i32(m + 0x1ec, a)
                rec.i32(q + 0x34, a - r.choice([0, 1, 2]))
            else:
                rec.i32(q + 0x34, a)
                rec.i32(m + 0x1ec, a - r.choice([1, 2]))
    return calls


def k1441(rec, r):
    """0x9230fa: max(+0x1ec, q+0x34) == ebx (F+0x28) with +0x1ec < q+0x34
    (0x9230be)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    reseed(rec, r, MATCH_RANDOM)
    p = w.call['ecx'] if r.random() < 0.3 else r.choice(w.players)
    race_feet(rec, r, p, r.choice(['race', 'challenge']))
    calls = [probe_call(rec, p)]
    q = mc.u32(m + 0x42408)
    v = seen1(rec, calls, 0x922f6e, 'ebx')
    if v is not None and q:
        t = s32(v) + r.choice([0, 0, 0, -1, 1])
        now = mc.i32(m + 0xb0)
        if t - 1 > now:
            rec.i32(q + 0x34, t)
            rec.i32(m + 0x1ec, t - r.choice([1, 2, 3]))
            rec.i32(p + 0x8d0, now + r.choice([0, 1]))
    return calls


def k2143(rec, r):
    """0x9241e9: +0x8d0 == max(+0x423e0, (+0x423dc)+0x34), the ball's
    first tick before his +0x24 (0x9241ed)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    def build(rec, r):
        calls = gen_scene(rec, r, r.choice(['loose', 'press', 'deep', 'late']))
        p = calls[0][1]
        lt = seen1(rec, calls, 0x924162, 'eax')
        if lt is None:
            return calls + [None]
        ball = mc.u32(m + 0x68)
        e = path_entry(mc, ball, s32(lt))
        if e:
            rec.i32(e, mc.i32(p + 0x48) + r.randint(-60, 60))
            rec.i32(e + 4, mc.i32(p + 0x4c) + r.randint(-60, 60))
        now = mc.i32(m + 0xb0)
        rec.i32(p + 0x8f4, r.choice([0x1c4, 0x19e, 0x19f]))
        t = now + r.choice([1, 2, 5, 9])
        rec.i32(p + 0x8d0, t)
        q = r.choice(w.players)
        rec.i32(m + 0x423dc, q)
        if r.random() < 0.5:
            rec.i32(m + 0x423e0, t)
            rec.i32(q + 0x34, t - r.choice([0, 1, 5]))
        else:
            rec.i32(m + 0x423e0, r.choice([-1, t - 3]))
            rec.i32(q + 0x34, t)
        rec.i32(p + 0x24, mc.i32(ball + 4) + r.choice([1, 2, 0]))
        if seen1(rec, calls, 0x9241be, 'eax') is None:
            return calls + [None]
        return calls
    return tries(rec, r, build, 6)


def k2212(rec, r):
    """0x9243e7: max(+0x423e0, (+0x423dc)+0x34) == +0x8d0 (the intercept
    tick of 0x924229)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    calls = k2143(rec, r)
    p = calls[0][1]
    v = seen1(rec, calls, 0x9243e7, 'edx')
    if v is not None:
        t = s32(v)
        q = mc.u32(m + 0x423dc)
        if r.random() < 0.5:
            rec.i32(m + 0x423e0, t)
            rec.i32(q + 0x34, t - r.choice([0, 1, 5]))
        else:
            rec.i32(m + 0x423e0, t - 3)
            rec.i32(q + 0x34, t)
    return calls


def k2181(rec, r):
    """0x9242c3: F+0x28 >= 0xb4 and the two draws equal (scripted zeros)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    calls = k2143(rec, r)
    scripted_draws(rec, r, MATCH_RANDOM, k=40, zero=r.choice([0.8, 0.9, 1.0]))
    return calls


def tries(rec, r, build, n=6):
    """build(rec, r) -> calls or None (None: no hit, try a fresh case)."""
    calls = None
    for _ in range(n):
        rec.reset()
        calls = build(rec, r)
        if calls is not None and calls[-1] is not None:
            return calls
    return calls[:-1] if calls and calls[-1] is None else calls


def path_entry(mc, ball, t):
    b = mc.i32(ball + 4)
    if 0 <= t - b < 1000:
        return ball + 0x58 + (t - b) * 16
    return None


def k1373(rec, r):
    """0x922e92: the folded heading difference exactly 0x2d (ball +0x3eec
    = his heading -+ 0x2d), then +0x1ec / q+0x34 a tick off F+0x28."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    def build(rec, r):
        reseed(rec, r, MATCH_RANDOM)
        p = w.call['ecx'] if r.random() < 0.3 else r.choice(w.players)
        race_feet(rec, r, p, r.choice(['race', 'challenge']))
        calls = [probe_call(rec, p)]
        h = seen1(rec, calls, 0x922ec7, 'eax')
        if h is None:
            return calls + [None]
        h = (h & 0xffff) - (0x10000 if h & 0x8000 else 0)
        ball = mc.u32(m + 0x68)
        rec.i16(ball + 0x3eec, h - r.choice([0x2d, -0x2d, 0x69, 0xa5, 0x2c, 0x2e]))
        q = mc.u32(m + 0x42408)
        v = seen1(rec, calls, 0x922f6e, 'ebx')
        if v is not None and q:
            t = s32(v) + r.choice([-1, -1, 0, -2])
            if t > mc.i32(m + 0xb0) and r.random() < 0.8:
                rec.i32(m + 0x1ec, t)
                rec.i32(q + 0x34, t - r.choice([0, 1]))
        return calls
    return tries(rec, r, build)


def k1798(rec, r):
    """0x92389b: the last man (his side, +0x42408) +0x64 == 0x15, the
    keeper's no lower; +0x42410 and MATCH+0x144 set (0x9238ac)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    calls = gen_wide(rec, r)
    p = calls[0][1]
    mates = [x for x in w.players if mc.u32(x + 0x6c) == mc.u32(p + 0x6c)]
    q = r.choice(mates)
    rec.i32(m + 0x42408, q)
    rec.i32(q + 0x64, r.choice([0x15, 0x15, 0x14, 0x16]))
    k = mc.u32(mc.u32(p + 0x70) + 0x534)
    if k:
        rec.i32(k + 0x64, r.choice([0x15, 0x20, 0x100]))
    rec.i32(m + 0x42410, r.choice(w.players))
    rec.i8(m + 0x144, 1)
    ball = mc.u32(m + 0x68)
    rec.i32(ball + 0x3f20, mc.i32(ball + 8) - 1)
    return calls


def k9258ff(rec, r):
    """0x9258ff -> 0x925bf4 (nearest to the ball): the heading +0x3eec on
    0x10d with +0x5b set, the ball's +0x10 on 0, the height at his tick
    0xf (F+0x38). The ball ends next to him, no last man, no +0x423dc."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    def build(rec, r):
        calls = gen_scene(rec, r, r.choice(['press', 'deep', 'loose', 'late']))
        p = calls[0][1]
        ball = mc.u32(m + 0x68)
        rec.i32(m + 0x42408, 0)
        rec.i32(m + 0x423dc, 0)
        rec.i32(m + 0x423f0 + 4 * mc.u8(p + 0x74), p)
        rec.i32(ball + 0x3c, mc.i32(p + 0x48) + r.randint(-30, 30))
        rec.i32(ball + 0x40, mc.i32(p + 0x4c) + r.randint(-30, 30))
        rec.i32(p + 0x64, r.choice([0x14, 0x40, 0x100]))
        kind = r.choice(['h', 'h', 'z', 'f', 'f', 'feet', 'feet'])
        if kind == 'h':
            rec.i8(p + 0x5b, 1)
            rec.i16(ball + 0x3eec, r.choice([0x10d, 0x10d, 0x10e, 0x5b, 0x5a]))
            rec.i32(ball + 0x3f20, mc.i32(ball + 8) - 1)
        elif kind == 'z':
            rec.i32(ball + 0x10, 0)
        v = seen1(rec, calls, 0x925a79, 'ecx')
        if v is None:
            return calls + [None]
        if kind == 'f':
            e = path_entry(mc, ball, s32(v))
            if e:
                rec.i32(e + 8, r.choice([0xf, 0xf, 0xe, 0x10]))
        if kind == 'feet':
            # 0x925b1a / 0x925bd1: the turn after the step back exactly 0x14
            e = path_entry(mc, ball, s32(v))
            if e is None:
                return calls + [None]
            rec.i32(e + 8, 0)
            px, py = mc.i32(p + 0x48), mc.i32(p + 0x4c)
            for _ in range(12):
                rec.i32(e, px + r.randint(-70, 70))
                rec.i32(e + 4, py + r.randint(-70, 70))
                s = trial(rec, calls, {0x925b1a: 'eax', 0x925bd1: 'eax'})
                hd = [x & 0xffff for x in s[0x925b1a] + s[0x925bd1]]
                if hd and hd[0] in (0x14, 0x15):
                    return calls
            return calls + [None]
        return calls
    return tries(rec, r, build, 4)


def k2127(rec, r):
    """0x924195: his distance (at his feet) to the ball's last point
    exactly 0xb4 (the point straight up or down from him)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    def build(rec, r):
        calls = gen_scene(rec, r, r.choice(['loose', 'press', 'deep', 'late']))
        p = calls[0][1]
        ball = mc.u32(m + 0x68)
        lt = seen1(rec, calls, 0x924162, 'eax')
        if lt is None:
            return calls + [None]
        lt = s32(lt)
        e = path_entry(mc, ball, lt)
        if e is None:
            return calls + [None]
        hp = mc.i16(p + 0x50)
        fx, fy = mc.i32(0xdbf120 + hp * 0x3c), mc.i32(0xdbf124 + hp * 0x3c)
        d = r.choice([0xb4, 0xb4, 0xb3, 0xb5])
        rec.i32(e, mc.i32(p + 0x48) + fx)
        rec.i32(e + 4, mc.i32(p + 0x4c) + fy + d * r.choice([1, -1]))
        return calls
    return tries(rec, r, build, 4)


def k1956(rec, r):
    """0x923c39: the last man's +0x64 0x46 exactly, MATCH+0x6d8 under 0x1e."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    def build(rec, r):
        calls = gen_wide(rec, r)
        if seen1(rec, calls, 0x923c39, 'eax') is None:
            return calls + [None]
        q = mc.u32(m + 0x42408)
        if not q:
            q = r.choice(w.players)
            rec.i32(m + 0x42408, q)
        rec.i32(q + 0x64, r.choice([0x46, 0x46, 0x45, 0x47]))
        rec.i32(m + 0x6d8, r.choice([0, 0x1d, 5]))
        return calls
    return tries(rec, r, build)


def mark_run(rec, r):
    """mark_core onto 0x92507a (his man's +0x64 not under 0x1e, F+8 drawn
    non-zero mostly): the spot is the man's +0x38 / +0x3c."""
    reseed(rec, r, MATCH_RANDOM)
    p, q = mark_core(rec, r)
    rec.i8(q + 0x9c1, 1)
    rec.i32(q + 0x64, r.choice([0x1e, 0x1f, 0x30]))
    rec.i32(p + 0x64, r.choice([0x40, 0x60]))
    rec.i32(p + 0xba4, r.choice([20, 40]))
    return p, q


def k2555(rec, r):
    """0x92512a: the heading from the spot (the man's +0x38 / +0x3c) to
    his goal-side point exactly 0x3c / 0x78 / 0xf0 / 0x12c (the spot turned
    about that point, a few trials)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    def build(rec, r):
        p, q = mark_run(rec, r)
        calls = [probe_call(rec, p)]
        a = seen1(rec, calls, 0x92512a, 'eax')
        if a is None:
            return calls + [None]
        want = r.choice([0x3c, 0x3c, 0x78, 0xf0, 0x12c, 0x3b, 0x79])
        tx = mc.i32(p + 0x80)
        dep = mc.i32(mc.u32(p + 0x68) + 0xa0da0)
        ty = (dep + mc.i32(p + 0x78)) if mc.u8(p + 0x5b) == 0 else -dep
        sx, sy = mc.i32(q + 0x38), mc.i32(q + 0x3c)
        R = math.hypot(sx - tx, sy - ty)
        if R < 1:
            return calls + [None]
        th = math.atan2(sy - ty, sx - tx)
        cur = (a & 0xffff)
        for sign in (1, -1):
            for _ in range(4):
                d = ((want - cur + 180) % 360) - 180
                th2 = th + sign * math.radians(d)
                nx, ny = int(round(tx + R * math.cos(th2))), int(round(ty + R * math.sin(th2)))
                rec.i32(q + 0x38, nx)
                rec.i32(q + 0x3c, ny)
                v = seen1(rec, calls, 0x92512a, 'eax')
                if v is None:
                    break
                v &= 0xffff
                if v == want:
                    return calls
                if abs(((v - want + 180) % 360) - 180) > abs(((cur - want + 180) % 360) - 180):
                    break
                th, cur = th2, v
        return calls + [None]
    return tries(rec, r, build, 3)


def k2657(rec, r):
    """0x9253cf: his man's distance from goal (ebp) == his keeper's
    (+0x52c, toGoal far) distance: the keeper put that far straight out."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    def build(rec, r):
        p, q = mark_run(rec, r)
        calls = [probe_call(rec, p)]
        e = seen1(rec, calls, 0x9253cf, 'ebp')
        if e is None:
            return calls + [None]
        e = s32(e) + r.choice([0, 0, 0, 1, -1])
        k = mc.u32(mc.u32(p + 0x6c) + 0x52c)
        if not k:
            return calls + [None]
        end = mc.i32(k + 0x78) if mc.u8(k + 0x5b) == 0 else 0
        y = end - e if end else e
        rec.i32(k + 0x48, mc.i32(k + 0x80))
        rec.i32(k + 0x4c, y)
        rec.i32(mc.u32(p + 0xac4) + 0xaa8, r.choice([0, 0, k]))
        return calls
    return tries(rec, r, build, 3)


def k2676(rec, r):
    """0x925432: his man exactly 0xb4 from the far end (farBox's depth),
    within 0xdc of its centre; +0x9b8 == 1."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    def build(rec, r):
        p, q = mark_run(rec, r)
        rec.i8(p + 0x9b8, 1)
        own = mc.u32(m + 0x5ebc) == mc.u32(q + 0x6c)
        L = mc.i32(q + 0x78)
        d = r.choice([0xb4, 0xb4, 0xb3, 0xb5])
        y = L - d if own else d
        x = mc.i32(q + 0x80) + r.randint(-100, 100)
        for o in (0x48, 0x38):
            rec.i32(q + o, x)
        for o in (0x4c, 0x3c):
            rec.i32(q + o, y)
        cx = mc.i32(p + 0x80)
        gy = mc.i32(p + 0x78) if mc.u8(p + 0x5b) == 0 else 0
        f = r.uniform(0.2, 0.7)
        rec.i32(p + 0x48, int(x + f * (cx - x)))
        rec.i32(p + 0x4c, int(y + f * (gy - y)))
        k = mc.u32(mc.u32(p + 0x6c) + 0x52c)
        if k:
            rec.i32(k + 0x48, mc.i32(k + 0x80))
            rec.i32(k + 0x4c, L - 20 if own else 20)
        calls = [probe_call(rec, p)]
        if seen1(rec, calls, 0x925443, 'eax') is None:
            return calls + [None]
        return calls
    return tries(rec, r, build, 4)


def k2442(rec, r):
    """0x924e66 / 0x924e90 with MATCH+0x6c8 bit 17 clear and +0x4268c on
    his man's +0x5b (his own-end box test then fails on y whatever x):
    the man 0xd2 from his end straight out (0x924e66's `<= 0xd2`), or
    0xdb off the centre line inside the far box (0x924e90's farBox x
    bound); the man's +0x9c1 clear, +0x9c0 set and F+0x10 drawn non-zero
    to get to 0x924e66."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    def build(rec, r):
        p, q = mark_run(rec, r)
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) & ~(1 << 17))
        rec.i8(m + 0x4268c, mc.u8(q + 0x5b))
        rec.i8(q + 0x9c1, 0)
        rec.i8(q + 0x9c0, 1)
        rec.i8(q + 0x8a1, 1)
        rec.i16(m + 6, r.choice([0xda, 0xdb, 0xdc, 0xe0]))
        rec.i32(p + 0xb90, 40)
        own = mc.u32(m + 0x5ebc) == mc.u32(q + 0x6c)
        L = mc.i32(q + 0x78)
        end = L if mc.u8(q + 0x5b) else 0
        sg = -1 if end else 1
        if r.random() < 0.5:
            x, y = mc.i32(q + 0x80), end + sg * r.choice([0xd2, 0xd2, 0xd1, 0xd3])
        else:
            x = mc.i32(q + 0x80) + r.choice([1, -1]) * r.choice([0xdb, 0xdb, 0xdc, 0xda])
            y = end + sg * r.choice([60, 100, 150])
        for o in (0x48, 0x38):
            rec.i32(q + o, x)
        for o in (0x4c, 0x3c):
            rec.i32(q + o, y)
        cx = mc.i32(p + 0x80)
        gy = mc.i32(p + 0x78) if mc.u8(p + 0x5b) == 0 else 0
        f = r.uniform(0.2, 0.7)
        rec.i32(p + 0x48, int(x + f * (cx - x)))
        rec.i32(p + 0x4c, int(y + f * (gy - y)))
        calls = [probe_call(rec, p)]
        if seen1(rec, calls, 0x924e66, 'eax') is None:
            return calls + [None]
        return calls
    return tries(rec, r, build, 4)


def f3_tail(rec, r, p):
    """Make the end of the mark run (0x92572d) read F+3: his +0xc18 0 (edi
    5 at 0x925389), his own keeper out of goal (0x9253a3 -> 0x9256ab), so
    the run size v = 15 * (his distances) / 100 falls under 0x5a."""
    mc, m = rec.mc, rec.w.match
    rec.i32(p + 0xc18, 0)
    k = mc.u32(mc.u32(p + 0x6c) + 0x52c)
    if k:
        L = mc.i32(k + 0x78)
        rec.i32(k + 0x48, mc.i32(k + 0x80) + r.randint(-50, 50))
        rec.i32(k + 0x4c, L // 2 + r.randint(-100, 100))
    q = mc.u32(p + 0xac4)
    if q:
        rec.i32(q + 0xaa8, 0)
    rec.i32(p + 0x8f4, r.choice([0, 0x1f4]))


def kf3(rec, r):
    """F+3 set by a store of F+4 one byte low (0x922296 / 0x922e92 /
    0x925122's heading bound) and read at 0x92572d."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    kind = r.choice(['restart', 'race', 'head'])
    def build(rec, r):
        if kind == 'head':
            calls = k2555(rec, r)
            p = calls[0][1]
            f3_tail(rec, r, p)
            hit = seen1(rec, calls, 0x92573c, 'ebx')
            return calls if hit is not None else calls + [None]
        reseed(rec, r, MATCH_RANDOM)
        p = w.call['ecx'] if r.random() < 0.3 else r.choice(w.players)
        if kind == 'race':
            race_feet(rec, r, p, r.choice(['race', 'challenge']))
        else:
            scenario(rec, r, p, 'restart')
        mark_core(rec, r, p)
        rec.i32(p + 0x64, r.choice([0x10, 0x14, 0x1e]) if kind == 'restart' else r.choice([0x40, 0x60]))
        f3_tail(rec, r, p)
        calls = [probe_call(rec, p)]
        s = trial(rec, calls, {0x922298: 'eax', 0x922ede: 'eax', 0x92573c: 'ebx'})
        if s[0x92573c] and (s[0x922298] or s[0x922ede]):
            return calls
        return calls + [None]
    return tries(rec, r, build, 8)


def k1961(rec, r):
    """0x923c59: F+0x28 (the ball's point at 0x923b61's tick from his goal
    centre) exactly 0xc8: that point put straight out from his goal; the
    last man +0x9c0 set and strong (+0x64), the ball heading 0."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    def build(rec, r):
        calls = gen_wide(rec, r)
        t = seen1(rec, calls, 0x923b61, 'eax')
        if t is None:
            return calls + [None]
        p = calls[0][1]
        ball = mc.u32(m + 0x68)
        e = path_entry(mc, ball, s32(t))
        if e is None:
            return calls + [None]
        gy = mc.i32(p + 0x78) if mc.u8(p + 0x5b) == 0 else 0
        d = r.choice([0xc8, 0xc8, 0xc9, 0xc7])
        rec.i32(e, mc.i32(p + 0x80))
        rec.i32(e + 4, gy - d if gy else d)
        q = mc.u32(m + 0x42408)
        if not q:
            q = r.choice(w.players)
            rec.i32(m + 0x42408, q)
        rec.i8(q + 0x9c0, 1)
        rec.i32(q + 0x64, r.choice([0x100, 0x200]))
        rec.i16(ball + 0x3eec, r.choice([0, 0xb4, 0x1e]))
        if seen1(rec, calls, 0x923c59, 'eax') is None:
            return calls + [None]
        return calls
    return tries(rec, r, build, 4)


def box_point(mc, r, p):
    """(x, y) inside the box 008f6b80 calls attacked for p."""
    m = mc.u32(p + 0x68)
    if ((mc.u32(m + 0x6c8) >> 17) & 1) == 0:
        far = mc.u8(m + 0x4268c) != 0
    else:
        far = mc.u32(m + 0x5ebc) != mc.u32(p + 0x6c)
    cx, ln = mc.i32(p + 0x80), mc.i32(p + 0x78)
    x = cx + r.randint(-200, 200)
    y = ln - r.randint(10, 170) if far else r.randint(10, 170)
    return x, y


def late_tie(rec, r, p, tie=True):
    """The state 0x92384e .. 0x923979 needs for a late action (+0x8f4) with
    +0x8d0 == max(+0x423e0, (+0x423dc)+0x34): a team-mate at +0x42408 (the
    ball in the attacked box) with +0x1ec and its +0x34 - 2 below +0x8d0,
    the ball's first tick before his +0x24. Returns +0x8d0."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    ball = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    rec.i32(p + 0x8f4, r.choice([0x1c4, 0x19e, 0x19f]))
    t = now + r.choice([1, 2, 5, 9])
    rec.i32(p + 0x8d0, t)
    q = r.choice(w.players)
    rec.i32(m + 0x423dc, q)
    if not tie:
        rec.i32(m + 0x423e0, r.choice([t - 1, t + 1, t]))
        rec.i32(q + 0x34, r.choice([t - 1, t + 1, t - 3]))
    elif r.random() < 0.5:
        rec.i32(m + 0x423e0, t)
        rec.i32(q + 0x34, t - r.choice([0, 1, 5]))
    else:
        rec.i32(m + 0x423e0, r.choice([t - 3, t - 1]))
        rec.i32(q + 0x34, t)
    rec.i32(ball + 4, now - r.choice([5, 8]))
    rec.i32(p + 0x24, now - r.choice([4, 3, 4, 5]))
    mates = [x for x in w.players if x not in (p, q) and mc.u32(x + 0x6c) == mc.u32(p + 0x6c)]
    if mates:
        g = r.choice(mates)
        rec.i32(m + 0x42408, g)
        rec.i32(g + 0x34, t + r.choice([0, 1, 1, 2]))
        rec.i32(g + 0x64, r.choice([0x50, 0x80]))
        rec.i32(m + 0x1ec, r.choice([now, now, t - 1]))
        if not mc.u32(m + 0x42410):
            rec.i32(m + 0x42410, g)
        rec.i8(m + 0x144, 1)
        bx, by = box_point(mc, r, p)
        rec.i32(ball + 0x3c, bx)
        rec.i32(ball + 0x40, by)
        rec.i8(ball + 0x3f06, 0)
    return t


def k2143c(rec, r):
    """0x9241e9 / 0x9241ed: the late tie of late_tie() carried to 0x924157
    (a press scene, the ball's last point next to him)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    def build(rec, r):
        calls = gen_scene(rec, r, r.choice(['press', 'press', 'loose']))
        p = calls[0][1]
        late_tie(rec, r, p, r.random() < 0.85)
        lt = seen1(rec, calls, 0x924162, 'eax')
        if lt is None:
            return calls + [None]
        ball = mc.u32(m + 0x68)
        e = path_entry(mc, ball, s32(lt))
        if e:
            rec.i32(e, mc.i32(p + 0x48) + r.randint(-60, 60))
            rec.i32(e + 4, mc.i32(p + 0x4c) + r.randint(-60, 60))
        if seen1(rec, calls, 0x9241be, 'eax') is None:
            return calls + [None]
        return calls
    return tries(rec, r, build, 8)


def trial_fn(rec, calls, taps):
    """trial with readers: taps address -> fn(uc) -> value (first hit kept
    per address, then memory put back)."""
    from unicorn import UC_HOOK_CODE
    import oracle_lib
    mc = rec.mc
    seen = {}
    if not hasattr(mc, 'c8_taps'):
        mc.c8_taps = {}

        def tap(uc, addr, size, _):
            f = mc.c8_taps.get(addr)
            if f is not None and addr not in mc.c8_seen:
                mc.c8_seen[addr] = f(uc)
        mc.uc.hook_add(UC_HOOK_CODE, tap, begin=GIANT415, end=GIANT415 + GIANT_SIZE)
    mc.c8_taps.clear()
    mc.c8_taps.update(taps)
    mc.c8_seen = seen
    keep = list(rec.writes)
    try:
        for fn, ecx, args in calls:
            mc.call(fn if getattr(mc, 'maps_calls', False) else oracle_lib.A(fn), args, ecx=ecx)
    except oracle_lib.OracleError:
        pass
    mc.c8_taps.clear()
    rec.reset()
    for a, hx in keep:
        rec.put(a, bytes.fromhex(hx))
    return seen


def ureg(uc, name):
    from unicorn import x86_const as UX
    return uc.reg_read(getattr(UX, 'UC_X86_REG_' + name.upper()))


def rnd_index(uc, m):
    st = m + MATCH_RANDOM + 4
    return int.from_bytes(bytes(uc.mem_read(st + 0x9c0, 4)), 'little'), st


def cell_between(r, lo, hi):
    """A state cell whose tempered output is in [lo, hi)."""
    while True:
        c = r.getrandbits(32)
        if lo <= cell_out(c) < hi:
            return c


def cell_out(c):
    """The RANDOM's output step on a state cell (src/core/random.js)."""
    y = c ^ (c >> 11)
    y ^= ((y & 0xff3a58ad) << 7) & 0xffffffff
    y ^= ((y & 0xffffdf8c) << 15) & 0xffffffff
    return ((y >> 18) ^ y) & 0x7fffffff


def k2181b(rec, r):
    """0x9242c3: F+0x28 >= 0xb4, the draw below F+0x28 equal to the draw
    below +0xc30 (both cells 0). The way in is late_tie() without the tie
    (0x9241e9 -> 0x9241fc -> 0x924229); team-mates are put on his new
    target so edi (00908ea0) is not 0, and the cell for the draw below
    2 * edi * edi is one that gives 0 only for the edi one lower."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    def build(rec, r):
        calls = gen_scene(rec, r, r.choice(['press', 'press', 'loose']))
        p = calls[0][1]
        late_tie(rec, r, p, False)
        lt = seen1(rec, calls, 0x924162, 'eax')
        if lt is None:
            return calls + [None]
        ball = mc.u32(m + 0x68)
        e = path_entry(mc, ball, s32(lt))
        if e:
            rec.i32(e, mc.i32(p + 0x48) + r.randint(-60, 60))
            rec.i32(e + 4, mc.i32(p + 0x4c) + r.randint(-60, 60))
        s = trial_fn(rec, calls, {0x92428c: lambda uc: (ureg(uc, 'eax'), mc.i32(p + 0x8bc), mc.i32(p + 0x8c0))})
        if 0x92428c not in s:
            return calls + [None]
        n, tx, ty = s[0x92428c]
        mates = [x for x in w.players if x != p and mc.u32(x + 0x6c) == mc.u32(p + 0x6c)]
        want = r.choice([1, 1, 2, 3])
        if n < want and mates:
            for x in r.sample(mates, min(len(mates), want - n)):
                rec.i32(x + 0x48, tx + r.randint(-15, 15))
                rec.i32(x + 0x4c, ty + r.randint(-15, 15))
        s = trial_fn(rec, calls, {0x9242c3: lambda uc: (ureg(uc, 'edi'),) + rnd_index(uc, m)})
        if 0x9242c3 not in s:
            return calls + [None]
        e, idx, st = s[0x9242c3]
        if idx < 4:
            return calls + [None]
        rec.i32(st + 4 * (idx - 1), 0)
        rec.i32(st + 4 * (idx - 2), 0)
        e2 = e - 1 if e > 0 else 0
        e2 = min(e2, 2)
        a, b = 2 * e * e, 2 * e2 * e2
        if a and r.random() < 0.8:
            lo = -(-(1 << 31) // a)
            hi = (1 << 31) // b if b else (1 << 31)
            if lo < hi:
                rec.i32(st + 4 * (idx - 3), cell_between(r, lo, hi))
        return calls
    return tries(rec, r, build, 8)


def k1380b(rec, r):
    """0x922f5d: the +-3 spread on the arrival tick taken (F+0x30's draw
    not 0, F+0x10's 0, the later draw below +0xb8c + 2 0), the spread's
    cell low (-3 here, -4 for a range of 7) or just above 1/7 (a range of 7
    from -3 gives -2), then max(+0x1ec, last man +0x34) = F+0x28 - 1 or
    F+0x28 at 0x922fab, at or after +0x8d0."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    def build(rec, r):
        reseed(rec, r, MATCH_RANDOM)
        p = w.call['ecx'] if r.random() < 0.3 else r.choice(w.players)
        race_feet(rec, r, p, r.choice(['race', 'challenge', 'race']))
        rec.i32(p + 0xb90, -4)
        rec.i32(p + 0xb8c, r.choice([0, 0, 2, 6]))
        if r.random() < 0.6:
            rec.i32(p + 0x30, r.choice([25, 20, 15]))
            rec.i32(p + 0x348, r.choice([0, 1, 3]))
            rec.i32(p + 0xc0, r.choice([0x640 + 2000, 0x640 + 1000]))
        calls = [probe_call(rec, p)]
        s = trial_fn(rec, calls, {0x921510: lambda uc: rnd_index(uc, m)})
        idx, st = s[0x921510]
        if idx < 3:
            return calls + [None]
        rec.i32(st + 4 * (idx - 2), cell_between(r, 0x60000000, 0x7fffffff))
        s = trial_fn(rec, calls, {0x922f52: lambda uc: rnd_index(uc, m)})
        if 0x922f52 not in s:
            return calls + [None]
        idx, st = s[0x922f52]
        if idx < 3:
            return calls + [None]
        rec.i32(st + 4 * (idx - 1), 0)
        lo, hi = ((0, (1 << 31) // 7) if r.random() < 0.6 else (-(-(1 << 31) // 7), (1 << 31) // 6))
        rec.i32(st + 4 * (idx - 2), cell_between(r, lo, hi))
        s = trial_fn(rec, calls, {0x922f6e: lambda uc: (ureg(uc, 'ebx'), mc.i32(p + 0x8d0))})
        if 0x922f6e not in s:
            return calls + [None]
        a, t8d0 = s[0x922f6e]
        a = s32(a)
        q = mc.u32(m + 0x42408)
        now = mc.i32(m + 0xb0)
        t = a - r.choice([1, 1, 0])
        if not q or t <= now or t < t8d0:
            return calls + [None]
        rec.i32(m + 0x1ec, t)
        if mc.i32(q + 0x34) > t:
            rec.i32(q + 0x34, t - r.choice([0, 1]))
        s = trial_fn(rec, calls, {0x922f6e: lambda uc: ureg(uc, 'ebx')})
        if s.get(0x922f6e) is None or s32(s[0x922f6e]) != a:
            return calls + [None]
        return calls
    return tries(rec, r, build, 14)


def k1612(rec, r):
    """0x923472: F+0x28 (the last man's distance to the goal 00905080
    measures, 0x92324a) exactly 0x3b / 0x3c / 0x3d with edi (00908ea0 on
    him, team-mates near) >= 2: F+0x10 0 (0x922ff8 -> 0x92324a), the last
    man an opponent without +0x9c0, slow against him (0x9233d4)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    def build(rec, r):
        calls = gen_scene(rec, r, r.choice(['chal2', 'challenge', 'race2', 'race']))
        p = calls[0][1]
        q = mc.u32(m + 0x42408)
        if not q or mc.u32(q + 0x6c) == mc.u32(p + 0x6c):
            return calls + [None]
        rec.i32(p + 0xb90, -4)
        rec.i8(q + 0x9c0, 0)
        rec.i32(q + 0x64, r.choice([0x10, 0x1e]))
        rec.i32(p + 0x64, r.choice([0x200, 0x300]))
        d = r.choice([0x3c, 0x3c, 0x3b, 0x3d])
        gx = mc.i32(q + 0x80)
        far = mc.u8(q + 0x5b) != 0
        gy = mc.i32(q + 0x78) if far else 0
        qy = gy - d if far else gy + d
        for o, v in ((0x48, gx), (0x38, gx), (0x4c, qy), (0x3c, qy)):
            rec.i32(q + o, v)
        mates = [x for x in w.players if x != p and mc.u32(x + 0x6c) == mc.u32(p + 0x6c)]
        for x in r.sample(mates, min(len(mates), r.choice([1, 1, 2]))):
            for o, v in ((0x48, gx), (0x38, gx), (0x4c, qy), (0x3c, qy)):
                rec.i32(x + o, v + r.randint(-6, 6))
        s = trial_fn(rec, calls, {0x923472: lambda uc: (ureg(uc, 'eax'), ureg(uc, 'edi'))})
        if 0x923472 not in s:
            return calls + [None]
        return calls
    return tries(rec, r, build, 10)



def k264(rec, r):
    """0x925b1a / 0x925bd1: the turn after the step back (008d1b60) exactly
    0x14 / 0x15 / 0x13. Off his spot the turn never takes 0x14 (headings
    from tenths); it does when the step back lands on his spot: the ball's
    point at his tick is his spot plus the feet offset (0xdbf120) of a
    heading h, and when h is the heading to that point, the new heading is
    his facing +0x50, set to h -+ the turn."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    def build(rec, r):
        calls = gen_scene(rec, r, r.choice(['press', 'deep', 'loose', 'late']))
        p = calls[0][1]
        ball = mc.u32(m + 0x68)
        rec.i32(m + 0x42408, 0)
        rec.i32(m + 0x423dc, 0)
        rec.i32(m + 0x423f0 + 4 * mc.u8(p + 0x74), p)
        rec.i32(ball + 0x3c, mc.i32(p + 0x48) + r.randint(-30, 30))
        rec.i32(ball + 0x40, mc.i32(p + 0x4c) + r.randint(-30, 30))
        rec.i32(p + 0x64, r.choice([0x14, 0x40, 0x100]))
        rd = lambda uc: mc.i32(p + 0x8d0)
        t = trial_fn(rec, calls, {0x925b1a: rd, 0x925bd1: rd})
        if not t:
            return calls + [None]
        e = path_entry(mc, ball, list(t.values())[0])
        if e is None:
            return calls + [None]
        rec.i32(e + 8, 0)
        px, py = mc.i32(p + 0x48), mc.i32(p + 0x4c)
        want = r.choice([0x14, 0x14, 0x15, 0x13])
        sgn = r.choice([1, -1])
        hs = [0, 90, 180, 270, 45, 135, 225, 315] + [r.randrange(360) for _ in range(12)]
        r.shuffle(hs)
        for h in hs[:10]:
            fx, fy = mc.i32(0xdbf120 + h * 0x3c), mc.i32(0xdbf124 + h * 0x3c)
            rec.i32(e, px + fx)
            rec.i32(e + 4, py + fy)
            rec.i16(p + 0x50, (h + sgn * want) % 360)
            s = trial(rec, calls, {0x925b1a: 'eax', 0x925bd1: 'eax'})
            hd = [x & 0xffff for x in s[0x925b1a] + s[0x925bd1]]
            if hd and hd[0] == want:
                return calls
        return calls + [None]
    return tries(rec, r, build, 8)


KILLS = [k326, k372, k384, k2226, k2327, k2516, k2127, k1956, k1581, k1441, k2143, k2212, k2181,
         k1798, k9258ff, k1380, k1373, k2555, k2657, k2676, k2442, k2442, kf3, kf3, k1961, k9258ff, k2143]


def gen_kill(rec, r):
    return r.choice(KILLS)(rec, r)


for _k in range(1, 35, 6):
    GROUPS[f'm4-p3c4-kill-{_k:02d}'] = (giant_world(_k), gen_kill, 1.0)

# P3-C8b: the exact bounds the kills above still missed (0x9241e9,
# 0x9242c3, 0x922f5d, 0x923472, 0x925b1a / 0x925bd1).
KILLS_C8 = [k2143c, k2181b, k1380b, k1380b, k1612, k264, k264]


def gen_kill_c8(rec, r):
    return r.choice(KILLS_C8)(rec, r)


for _k in (4, 16, 28):
    GROUPS[f'm4-p3c4-kill-c8-{_k:02d}'] = (giant_world(_k), gen_kill_c8, 0.5)


# -- P3-C9b: kill groups ----------------------------------------------------------------
# The second 1/20 mutation sample: exact bounds the groups above never put
# a case on (the folded turn at 0x69, a distance of exactly 0x1e / 0x3c /
# 299, a tick at now or now + 1, F+0xf (the height's top byte) under a
# dword read of F+0x10), each found with trial() / trial_fn() and the
# RANDOM cells, then checked with a last trial.
def endy_unflipped(mc, p):
    return mc.i32(p + 0x78) if mc.u8(p + 0x5b) == 0 else 0


def k160(rec, r):
    """0x922784: the last man flagged +0x9c0 on the late run with his
    target within 0xc8 of the goal line centre (0x92276f), the turn
    0x9227ef / 0x922815 near 0 so edi keeps the 3/4 share, the last man's
    +0x34 one below edi + +0x1ec (0x922868)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    def build(rec, r):
        calls = gen_scene(rec, r, r.choice(['press', 'press', 'loose']))
        p = calls[0][1]
        late_tie(rec, r, p, r.random() < 0.5)
        q = mc.u32(m + 0x42408)
        if not q:
            return calls + [None]
        now = mc.i32(m + 0xb0)
        rec.i32(m + 0x1ec, now + r.choice([1, 2, 3]))
        rec.i8(q + 0x9c0, 1)
        rec.i32(p + 0x64, r.choice([0x300, 0x400, 0x7ff]))
        gy = endy_unflipped(mc, p)
        d = r.choice([100, 120, 150, 165, 175, 60])
        tx = mc.i32(p + 0x80) + r.randint(-20, 20)
        ty = gy - d if gy else d
        rec.i32(p + 0x8bc, tx)
        rec.i32(p + 0x8c0, ty)
        rec.i32(q + 0x38, tx)
        rec.i32(q + 0x3c, ty + (r.randint(1, 30) if gy == 0 else -r.randint(1, 30)))
        s = trial_fn(rec, calls, {0x922793: lambda uc: 1,
                                    0x922866: lambda uc: (ureg(uc, 'edi'), ureg(uc, 'eax'))})
        if 0x922793 not in s or 0x922866 not in s:
            return calls + [None]
        e, t1 = s[0x922866]
        e, t1 = s32(e), s32(t1)
        rec.i32(q + 0x34, e + t1 - r.choice([1, 1, 0, 2]))
        return calls
    return tries(rec, r, build, 10)


def race_base(rec, r):
    reseed(rec, r, MATCH_RANDOM)
    w = rec.w
    p = w.call['ecx'] if r.random() < 0.3 else r.choice(w.players)
    race_feet(rec, r, p, r.choice(['race', 'challenge', 'race']))
    return [probe_call(rec, p)], p


def k213(rec, r):
    """0x922f8e: the last man's tick +0x1ec at or before now (0..now), so
    the `<= now` half of the or decides alone."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    def build(rec, r):
        if r.random() < 0.5:
            calls, p = race_base(rec, r)
        else:
            calls = gen_scene(rec, r, r.choice(['race2', 'chal2', 'race']))
            p = calls[0][1]
        now = mc.i32(m + 0xb0)
        if not trial(rec, calls, {0x922f6e: 'eax'})[0x922f6e]:
            return calls + [None]
        rec.i32(m + 0x1ec, r.choice([now, now, now - 1, 0, now - 5]))
        if not trial(rec, calls, {0x922f8e: 'eax'})[0x922f8e]:
            return calls + [None]
        return calls
    return tries(rec, r, build, 10)


def at_feet(rec, r, p, dts, h=0):
    """The ball's path at now + dts at his feet (his heading +0x50)."""
    mc, m = rec.mc, rec.w.match
    ball = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    hp = mc.u16(p + 0x50) % 360
    fx, fy = mc.i32(0xdbf120 + hp * 0x3c), mc.i32(0xdbf124 + hp * 0x3c)
    for dt in dts:
        e = path_entry(mc, ball, now + dt)
        if e is None or now + dt > mc.i32(ball + 8):
            continue
        rec.i32(e, mc.i32(p + 0x48) + fx + r.randint(-2, 2))
        rec.i32(e + 4, mc.i32(p + 0x4c) + fy + r.randint(-2, 2))
        rec.i32(e + 8, h)


def k271(rec, r):
    """0x92373b: F+0x20 set and +0x8d0 at most now + 1, the last man's
    +0x64 in 0x14..0x27 (divided by 1, the clamp, not 2)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    def build(rec, r):
        g = r.choice([k1612, k1373, k1441, k1380b])
        calls = g(rec, r)
        if calls and calls[-1] is None:
            calls = calls[:-1]
        p = calls[0][1]
        at_feet(rec, r, p, [0, 1, 2])
        s = trial_fn(rec, calls, {0x92373b: lambda uc: ureg(uc, 'eax')})
        if 0x92373b not in s:
            return calls + [None]
        q = mc.u32(m + 0x42408)
        if not q:
            return calls + [None]
        rec.i32(q + 0x64, r.choice([0x14, 0x20, 0x27, 0x28, 0x13]))
        s = trial_fn(rec, calls, {0x92373b: lambda uc: ureg(uc, 'eax')})
        if 0x92373b not in s:
            return calls + [None]
        return calls
    return tries(rec, r, build, 12)


def frame32(uc, o):
    """F+o of the giant's frame at a tap inside the body (F = esp + 0x10)."""
    a = (ureg(uc, 'esp') + 0x10 + o) & 0xffffffff
    return int.from_bytes(bytes(uc.mem_read(a, 4)), 'little')


def low_heights(rec, r, lo=-4, hi=80):
    """Heights below the ground on the ball's path: the intercept's height
    out-value (F+0xc) negative, its top byte F+0xf set."""
    mc, m = rec.mc, rec.w.match
    ball = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    v = r.choice([-1, -1, -2, -0x10, -0x100])
    for t in range(now + lo, now + hi):
        e = path_entry(mc, ball, t)
        if e is not None and t <= mc.i32(ball + 8):
            rec.i32(e + 8, v)
    rec.i32(ball + 0x44, v)
    rec.i32(m + 0x6d8, v)


NEG = {0x92334c: [k1612, k1612, 'challenge', 'chal2'],
       0x9232c2: [k1612, k1581, 'challenge', 'chal2']}


def kneg(rec, r, at):
    """F+0x10 zero (the entry draw below +0xb90 + 5 with +0xb90 -4) and
    F+0xc negative at `at`: a dword read of F+0xf (one byte low) sees
    the height's top byte (0x9232c2, 0x92334c, 0x923edd)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    def build(rec, r):
        g = r.choice(NEG[at])
        if isinstance(g, str):
            calls = gen_scene(rec, r, g)
        else:
            calls = g(rec, r)
            if calls and calls[-1] is None:
                calls = calls[:-1]
        p = calls[0][1]
        rec.i32(p + 0xb90, -4)
        low_heights(rec, r)
        if at == 0x9232c2:
            q = mc.u32(m + 0x42408)
            if q:
                rec.i8(q + 0x9c0, 0)
        s = trial_fn(rec, calls, {at: lambda uc: (frame32(uc, 0x10), frame32(uc, 0xc))})
        if at not in s or s[at][0] != 0 or not (s[at][1] >> 24):
            return calls + [None]
        return calls
    return tries(rec, r, build, 12)


def k239(rec, r):
    return kneg(rec, r, 0x92334c)


def k235(rec, r):
    return kneg(rec, r, 0x9232c2)


def base_of(rec, r, gens):
    g = r.choice(gens)
    if isinstance(g, str):
        return gen_scene(rec, r, g)
    calls = g(rec, r)
    if calls and calls[-1] is None:
        calls = calls[:-1]
    return calls


def mates_on(rec, r, p, tx, ty, n):
    mc = rec.mc
    mates = [x for x in rec.w.players if x != p and mc.u32(x + 0x6c) == mc.u32(p + 0x6c)]
    for x in r.sample(mates, min(len(mates), n)):
        for o, v in ((0x48, tx), (0x38, tx), (0x4c, ty), (0x3c, ty)):
            rec.i32(x + o, v + r.randint(-10, 10))


def k205(rec, r):
    """0x922e4f: ebp (his distance at the feet to the landing point
    +0x30/+0x34, less F+0x34) exactly 0x1e / 0x1d / 0x1f with team-mates
    at the intercept point (00908ea0 not 0)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    def build(rec, r):
        calls = base_of(rec, r, [k1612, k1612, k1380b, 'race', 'race2'])
        p = calls[0][1]
        rd = lambda uc: (frame32(uc, 0x34), mc.i32(p + 0x8bc), mc.i32(p + 0x8c0), ureg(uc, 'ebp'))
        s = trial_fn(rec, calls, {0x922e33: rd})
        if 0x922e33 not in s:
            return calls + [None]
        f34, tx, ty, _ = s[0x922e33]
        mates_on(rec, r, p, tx, ty, r.choice([1, 2, 3]))
        ball = mc.u32(m + 0x68)
        hp = mc.i16(p + 0x50)
        fx, fy = mc.i32(0xdbf120 + hp * 0x3c), mc.i32(0xdbf124 + hp * 0x3c)
        sub = s32(f34) if mc.u16(m + 6) >= 0xcc else 0
        want = r.choice([0x1e, 0x1e, 0x1e, 0x1d, 0x1f])
        d = want + sub
        sx = r.choice([1, -1])
        axis = r.random() < 0.5
        for _ in range(5):
            if axis:
                rec.i32(ball + 0x30, mc.i32(p + 0x48) + fx + sx * d)
                rec.i32(ball + 0x34, mc.i32(p + 0x4c) + fy)
            else:
                rec.i32(ball + 0x30, mc.i32(p + 0x48) + fx)
                rec.i32(ball + 0x34, mc.i32(p + 0x4c) + fy + sx * d)
            s = trial_fn(rec, calls, {0x922e4f: lambda uc: ureg(uc, 'ebp')})
            if 0x922e4f not in s:
                return calls + [None]
            e = s32(s[0x922e4f])
            if e == want:
                return calls
            d += want - e
        return calls + [None]
    return tries(rec, r, build, 12)


def k316(rec, r):
    """0x923d26: F+0x28 (the ball's point at 0x923b61 from the goal line
    centre 008c54d0 names) exactly 0x1e / 0x1d / 0x1f, team-mates at the
    intercept point (00908ea0 not 0)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    def build(rec, r):
        calls = base_of(rec, r, [k1373, k1373, 'challenge', 'race', 'race2'])
        p = calls[0][1]
        s = trial_fn(rec, calls, {0x923b61: lambda uc: ureg(uc, 'eax')})
        if 0x923b61 not in s:
            return calls + [None]
        ball = mc.u32(m + 0x68)
        e = path_entry(mc, ball, s32(s[0x923b61]))
        if e is None:
            return calls + [None]
        gy = endy_unflipped(mc, p)
        cx = mc.i32(p + 0x80)
        want = r.choice([0x1e, 0x1e, 0x1e, 0x1d, 0x1f])
        d = want
        sx = r.randint(-3, 3)
        for _ in range(5):
            rec.i32(e, cx + sx)
            rec.i32(e + 4, gy - d if gy else d)
            s = trial_fn(rec, calls, {0x923c07: lambda uc: frame32(uc, 0x28),
                                        0x923d1d: lambda uc: (mc.i32(p + 0x8bc), mc.i32(p + 0x8c0))})
            if 0x923c07 not in s:
                return calls + [None]
            v = s32(s[0x923c07])
            if v == want:
                break
            d += want - v
        else:
            return calls + [None]
        if 0x923d1d not in s:
            return calls + [None]
        tx, ty = s[0x923d1d]
        mates_on(rec, r, p, tx, ty, r.choice([1, 2, 3]))
        s = trial_fn(rec, calls, {0x923d26: lambda uc: ureg(uc, 'ebp')})
        if 0x923d26 not in s:
            return calls + [None]
        return calls
    return tries(rec, r, build, 12)


def corner_path(rec, r, p, lo=-2, hi=60):
    """The ball's path in the corner 008f6ea0 tests for p (within 0x96 of
    that end, 0x78 of a touchline)."""
    mc, m = rec.mc, rec.w.match
    ball = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    own = mc.u32(m + 0x5ebc) == mc.u32(p + 0x6c)
    W, Lp = mc.i32(p + 0x7c), mc.i32(p + 0x78)
    x0 = r.choice([r.randint(5, 0x70), W - r.randint(5, 0x70)])
    y0 = r.randint(5, 0x90) if own else Lp - r.randint(5, 0x90)
    for t in range(now + lo, now + hi):
        e = path_entry(mc, ball, t)
        if e is not None and t <= mc.i32(ball + 8):
            rec.i32(e, x0 + r.randint(-3, 3))
            rec.i32(e + 4, y0 + r.randint(-3, 3))
    return x0, y0


def k325(rec, r):
    """0x923edd: the intercept point in his corner (008f6ea0), F+0x10 0 and
    F+0xc (the ball's height at 0x923b61) negative."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    def build(rec, r):
        calls = base_of(rec, r, [k1373, 'challenge', 'race', 'race2', 'loose'])
        p = calls[0][1]
        rec.i32(p + 0xb90, -4)
        x0, y0 = corner_path(rec, r, p)
        if r.random() < 0.8:
            px, py = x0 + r.randint(-40, 40), y0 + r.randint(-40, 40)
            for o, v in ((0x48, px), (0x4c, py), (0x38, px), (0x3c, py)):
                rec.i32(p + o, v)
        low_heights(rec, r)
        s = trial_fn(rec, calls, {0x923edd: lambda uc: (frame32(uc, 0x10), frame32(uc, 0xc))})
        if 0x923edd not in s or s[0x923edd][0] != 0 or not (s[0x923edd][1] >> 24):
            return calls + [None]
        if r.random() < 0.9 and not trial(rec, calls, {0x923f50: 'eax'})[0x923f50]:
            return calls + [None]
        return calls
    return tries(rec, r, build, 20)


def cell_lo_hi(r, n, v):
    """A cell whose draw below n (RANDOM::get) is v."""
    lo = -(-(v << 31) // n)
    hi = -(-((v + 1) << 31) // n)
    return cell_between(r, lo, min(hi, 1 << 31))


def k346(rec, r):
    """0x9242dc: edi (00908ea0, team-mates at his target) 1 or 2 taken
    down by one: the draw below F+0x28 0, the next one (008f40c0 /
    008f40e0) high, then the draw below 2 * edi * edi 0 for the edi one
    lower and not 0 for edi; the second man (+0x423dc) not before the new
    intercept tick, so the original goes on to the run (0x9243ef)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    def build(rec, r):
        calls = base_of(rec, r, [k2181b, k2181b, k2143c])
        p = calls[0][1]
        s = trial_fn(rec, calls, {0x92428e: lambda uc: (ureg(uc, 'edi'), mc.i32(p + 0x8bc), mc.i32(p + 0x8c0))})
        if 0x92428e not in s:
            return calls + [None]
        n, tx, ty = s[0x92428e]
        want = r.choice([1, 2])
        if n < want:
            mates_on(rec, r, p, tx, ty, want - n)
        s = trial_fn(rec, calls, {0x92428e: lambda uc: (ureg(uc, 'edi'), frame32(uc, 0x28)) + rnd_index(uc, m)})
        if 0x92428e not in s:
            return calls + [None]
        n, f28, idx, st = s[0x92428e]
        if n not in (1, 2) or idx < 4:
            return calls + [None]
        rec.i32(st + 4 * (idx - 1), 0)
        rec.i32(st + 4 * (idx - 2), cell_between(r, 0x7f000000, 0x7fffffff))
        if n == 1:
            rec.i32(st + 4 * (idx - 3), cell_between(r, 1 << 30, 0x7fffffff))
        else:
            rec.i32(st + 4 * (idx - 3), cell_between(r, 1 << 28, 1 << 30))
        s = trial(rec, calls, {0x92428e: 'edi', 0x9242dc: 'edi', 0x924304: 'eax', 0x9243ef: 'eax'})
        if not s[0x9242dc] or not s[0x924304] or s[0x92428e][0] not in (1, 2):
            return calls + [None]
        if not s[0x9243ef]:
            # the second man (+0x423dc) due at or after the new intercept
            # tick (0x9243e9)
            q2 = mc.u32(m + 0x423dc)
            t = trial_fn(rec, calls, {0x9243cb: lambda uc: mc.i32(p + 0x8d0)})
            if q2 and 0x9243cb in t:
                rec.i32(q2 + 0x34, t[0x9243cb] + r.choice([0, 0, 1, 3]))
                s = trial(rec, calls, {0x92428e: 'edi', 0x9242dc: 'edi', 0x924304: 'eax', 0x9243ef: 'eax'})
                if not s[0x9242dc] or not s[0x924304] or s[0x92428e][0] not in (1, 2):
                    return calls + [None]
        if not s[0x9243ef]:
            return calls + [None]
        return calls
    return tries(rec, r, build, 30)


def k390(rec, r):
    """0x924e6e: the man he marks (+0xac4) exactly 299 from the far end
    (00904f50's 300 bound), x in the end box (009050c0 false) so the near
    branch goes to 0x924ed9; the far one (0x924e90) is decided by
    farBox / +0x9c1 / the pressure on him."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    def build(rec, r):
        calls = base_of(rec, r, ['mark', 'last', 'press', 'deep', 'challenge', 'markx'])
        p = calls[0][1]
        if not trial(rec, calls, {0x924e66: 'eax'})[0x924e66]:
            return calls + [None]
        q = mc.u32(p + 0xac4)
        if not q:
            return calls + [None]
        own = mc.u32(m + 0x5ebc) == mc.u32(q + 0x6c)
        d = r.choice([299, 299, 299, 300, 298])
        y = mc.i32(q + 0x78) - d if own else d
        x = mc.i32(q + 0x80) + r.randint(-40, 40)
        for o, v in ((0x48, x), (0x4c, y)):
            rec.i32(q + o, v)
        if r.random() < 0.7:
            rec.i8(q + 0x9c1, 0)
        if r.random() < 0.5:
            them = [z for z in w.players if mc.u32(z + 0x6c) != mc.u32(q + 0x6c)]
            for z in r.sample(them, min(len(them), r.choice([1, 2, 4]))):
                rec.i32(z + 0x48, x + r.randint(-15, 15))
                rec.i32(z + 0x4c, y + r.randint(-15, 15))
        if not trial(rec, calls, {0x924e6e: 'eax'})[0x924e6e]:
            return calls + [None]
        return calls
    return tries(rec, r, build, 12)


SPOT = (0x92480d, 0x92496b, 0x924a76, 0x924c26)


def k21(rec, r):
    """0x92480d / 0x92496b / 0x924a76 / 0x924c26: F+0x10 0 and his
    distance to the goal centre (00905040) exactly 0x3c (or 0x3d): he is
    moved along the line to the goal centre until it is."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    def build(rec, r):
        calls = base_of(rec, r, ['race', 'chal2', 'race2', 'late', 'loose', k1581, k2143c, 'keeper'])
        p = calls[0][1]
        rec.i32(p + 0xb90, -4)
        rd = {a: (lambda uc: ureg(uc, 'eax')) for a in SPOT}
        s = trial_fn(rec, calls, rd)
        if not s:
            return calls + [None]
        a = min(s)
        gx = mc.i32(p + 0x80)
        gy = mc.i32(p + 0x78) if mc.u8(p + 0x5b) == 0 else 0
        want = r.choice([0x3c, 0x3c, 0x3c, 0x3d])
        px, py = mc.i32(p + 0x48), mc.i32(p + 0x4c)
        for _ in range(5):
            dist = s32(s[a])
            if dist == want:
                return calls
            if dist <= 0:
                return calls + [None]
            f = want / dist
            nx = gx + round((px - gx) * f)
            ny = gy + round((py - gy) * f)
            if (nx, ny) == (px, py):
                ny += 1 if want > dist else -1
            dx, dy = nx - px, ny - py
            for o in (0x48, 0x38):
                rec.i32(p + o, mc.i32(p + o) + dx)
            for o in (0x4c, 0x3c):
                rec.i32(p + o, mc.i32(p + o) + dy)
            px, py = nx, ny
            s = trial_fn(rec, calls, {a: rd[a]})
            if a not in s:
                return calls + [None]
        return calls + [None]
    return tries(rec, r, build, 12)


TURN = {
    # ret: after 008c6410 (ax his heading to the target, di the ball's);
    # chk: the compare with 0x69; rng: the 008cd650 call before the -3..3
    # spread; cmp: the compare of the arrival tick with +0x8d0
    '12a': dict(ret=0x923e44, chk=0x923e7b, rng=0x923eb2, cmp=0x923ee9, reg='ebp',
                gens=['race', 'race', k1380b, k1373, k1441]),
    '258': dict(ret=0x923572, chk=0x9235a9, rng=0x9235fb, cmp=0x923611, reg='ebp', last=0x923646,
                gens=[k1612, k1612, 'challenge', 'chal2', k1380b]),
}


def kturn(rec, r, site):
    """The turn steps of 0x922e92-like blocks: the ball's heading +0x3eec
    set so the folded turn is exactly 0x69 (`> 0x69`; '258': 0x168 - d on
    the folded side, so 0x2d / 0x69 / 0xa5 there), then the arrival tick
    one past the bound the steps feed: +0x8d0 + 1 through the -3..3 spread
    (F+0x10 0, the draw below +0xb8c + 2 0), or ('258') the last man's
    tick +0x1ec one below ebx + ebp at 0x923646."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    S = TURN[site]
    def build(rec, r):
        calls = base_of(rec, r, S['gens'])
        p = calls[0][1]
        rec.i32(p + 0xb90, -4)
        ball = mc.u32(m + 0x68)
        s = trial_fn(rec, calls, {S['ret']: lambda uc: ureg(uc, 'eax') & 0xffff})
        if S['ret'] not in s:
            return calls + [None]
        h = s[S['ret']]
        h = h - 0x10000 if h & 0x8000 else h
        if site == '258':
            a = r.choice([0x69, 0x69, 0x2d, 0xa5])
            d = 0x168 - a
        else:
            a = d = 0x69
        opts = [hb for hb in (h - d, h + d) if 0 <= hb < 360]
        if not opts:
            return calls + [None]
        rec.i16(ball + 0x3eec, r.choice(opts))
        s = trial_fn(rec, calls, {S['chk']: lambda uc: ureg(uc, 'eax') & 0xffff})
        if s.get(S['chk']) != a:
            return calls + [None]
        s = trial_fn(rec, calls, {S['rng']: lambda uc: rnd_index(uc, m)})
        if S['rng'] not in s:
            return calls + [None]
        idx, st = s[S['rng']]
        if idx < 3:
            return calls + [None]
        rec.i32(st + 4 * (idx - 1), 0)
        rec.i32(st + 4 * (idx - 2), cell_lo_hi(r, 6, 0))
        rd = lambda uc: (s32(ureg(uc, S['reg'])), mc.i32(p + 0x8d0))
        s = trial_fn(rec, calls, {S['cmp']: rd})
        if S['cmp'] not in s:
            return calls + [None]
        x, t8 = s[S['cmp']]
        k = t8 + 1 - x
        if not 0 <= k < 6:
            return calls + [None]
        rec.i32(st + 4 * (idx - 2), cell_lo_hi(r, 6, k))
        s = trial_fn(rec, calls, {S['cmp']: rd, S['chk']: lambda uc: ureg(uc, 'eax') & 0xffff})
        if S['cmp'] not in s or s[S['cmp']][0] != s[S['cmp']][1] + 1 or s.get(S['chk']) != a:
            return calls + [None]
        if site != '258':
            return calls
        last = S['last']
        sum_ = lambda uc: s32((ureg(uc, 'ebx') + ureg(uc, 'ebp')) & 0xffffffff)
        s = trial_fn(rec, calls, {last: sum_})
        if last not in s:
            return calls + [None]
        t = s[last] - 1
        if t <= mc.i32(m + 0xb0):
            return calls + [None]
        rec.i32(m + 0x1ec, t)
        q = mc.u32(m + 0x42408)
        if mc.i32(q + 0x34) > t:
            rec.i32(q + 0x34, t - r.choice([0, 1, 3]))
        s = trial_fn(rec, calls, {S['chk']: lambda uc: ureg(uc, 'eax') & 0xffff, S['cmp']: rd, last: sum_})
        if s.get(S['chk']) != a or S['cmp'] not in s or s[S['cmp']][0] != s[S['cmp']][1] + 1 or s.get(last) != t + 1:
            return calls + [None]
        return calls
    return tries(rec, r, build, 16)


def k12a(rec, r):
    return kturn(rec, r, '12a')


def k258(rec, r):
    return kturn(rec, r, '258')


KILLS_C9 = [k12a, k21, k160, k205, k213, k235, k239, k258, k271, k316, k325, k346, k390]


def gen_kill_c9(rec, r):
    return r.choice(KILLS_C9)(rec, r)


for _k in (4, 16, 28):
    GROUPS[f'm4-p3c4-kill-c9-{_k:02d}'] = (giant_world(_k), gen_kill_c9, 0.5)


# -- coverage ---------------------------------------------------------------------

def cover(groups, n, lo, hi):
    """Branch directions of 00921510 in [lo, hi) and the frontier stops."""
    import random
    from unicorn import UC_HOOK_CODE
    from oracle_lib import Recorder, TargetMachine
    jumps = {a: v for a, v in L.branches(GIANT415, GIANT_SIZE).items() if lo <= a < hi}
    seen = set()
    stops = collections.Counter()
    marks = collections.Counter()
    front = frontier()
    for group in groups:
        world_cls, gen, _ = GROUPS[group]
        mc = TargetMachine()
        r = random.Random(f'1:{group}')
        w = world_cls(mc, r)
        rec = Recorder(w, RETURNS)
        state = {'prev': None, 'depth': 0}

        def hook(uc, addr, size, _):
            pr = state['prev']
            if pr in jumps:
                seen.add((pr, addr))
            if addr in front:
                state['stop'] = addr
            state['prev'] = addr
        mc.uc.hook_add(UC_HOOK_CODE, hook, begin=GIANT415, end=GIANT415 + GIANT_SIZE)

        def callee(uc, addr, size, _):
            state['mark'] = addr
        for a in (ROOT4C, 0x00932250, 0x0091f280):
            mc.uc.hook_add(UC_HOOK_CODE, callee, begin=a, end=a)
        for _ in range(n):
            state['stop'] = 0
            state['mark'] = 0
            case, err = rec.run(gen(rec, r))
            if case is not None:
                stops[state['stop']] += 1
                marks[state['mark']] += 1
    total = 2 * len(jumps)
    hit = sum(1 for a, (t, ft) in jumps.items() for d in (t, ft) if (a, d) in seen)
    missing = [f'{a:08x}{"T" if d == t else "F"}' for a, (t, ft) in sorted(jumps.items())
               for d in (t, ft) if (a, d) not in seen]
    print(f'{GIANT415:08x} [{lo:x},{hi:x}): branch directions {hit}/{total}')
    print('  stops:', ' '.join(f'{a:x}:{c}' for a, c in sorted(stops.items())))
    print('  calls (last of 0094a690 / 00932250 / 0091f280):', ' '.join(f'{a:x}:{c}' for a, c in sorted(marks.items())))
    if missing:
        print('  not taken:', ' '.join(missing))


def gates(groups, n):
    """The versions each MATCH+6 gate sees on its path: the (gate, K-1 / K /
    K+1) pairs missing."""
    import random
    from unicorn import UC_HOOK_CODE
    from oracle_lib import Recorder, TargetMachine
    seen = collections.defaultdict(set)
    reach = collections.Counter()
    for group in groups:
        world_cls, gen, _ = GROUPS[group]
        mc = TargetMachine()
        r = random.Random(f'1:{group}')
        w = world_cls(mc, r)
        rec = Recorder(w, RETURNS)

        def hook(uc, addr, size, _):
            seen[addr].add(mc.u16(w.match + 6))
            reach[addr] += 1
        for a in GATES:
            mc.uc.hook_add(UC_HOOK_CODE, hook, begin=a, end=a)
        for _ in range(n):
            rec.run(gen(rec, r))
    missing = [f'{a:x}:{k + d:x}' for a, k in sorted(GATES.items()) for d in (-1, 0, 1) if k + d not in seen[a]]
    print(f'gates: {3 * len(GATES) - len(missing)}/{3 * len(GATES)} (gate, version) pairs')
    print('  reached:', ' '.join(f'{a:x}:{reach[a]}' for a in sorted(GATES)))
    if missing:
        print('  missing:', ' '.join(missing))


# -- real-match samples (P3-C6) -------------------------------------------------------

def samples(recheck=False):
    """Every traced sample of 00921510 checked on the oracle (cached in
    match-samples/p3c4-check.json); those that reproduce become the plain
    (no probe) fixtures m4-p3c4-real-*. Without a probe the port throws
    NotPorted where the giant hands over to the 4c root 0094a690."""
    import groups_p3f as PF
    import check_samples as cs
    S = PF.SAMPLES
    check = os.path.join(S, 'p3c4-check.json')
    done = {} if recheck or not os.path.exists(check) else json.load(open(check))
    todo = []
    for f in PF.sample_files():
        doc = json.load(open(f))
        for k, c in enumerate(doc.get('cases', ())):
            key = f'{os.path.relpath(f, S)}:{k}'
            if c['calls'][0]['fn'] == f'{GIANT415:08x}' and key not in done:
                todo.append((doc['world_ref'], f, k, key))
    ck = cs.Checker()
    for ref, f, k, key in sorted(todo):
        doc = json.load(open(f))
        try:
            done[key] = ck.run(cs.world(ref), doc['cases'][k], ref)
        except oracle_lib.OracleError as e:
            done[key] = str(e)[:120]
    json.dump(done, open(check, 'w'))
    out_dir = oracle_lib.OUT
    for old in glob.glob(os.path.join(out_dir, 'm4-p3c4-real-*.json')):
        os.remove(old)
    n = files = 0
    for f in PF.sample_files():
        doc = json.load(open(f))
        keep = [c for k, c in enumerate(doc.get('cases', ()))
                if c['calls'][0]['fn'] == f'{GIANT415:08x}'
                and done.get(f'{os.path.relpath(f, S)}:{k}', 'x') is None]
        if not keep:
            continue
        keep = [dict(c, calls=[dict(x, ret=None) for x in c['calls']]) for c in keep]
        name = 'm4-p3c4-real-' + os.path.relpath(f, S).replace(os.sep, '-')[:-5]
        out = dict(doc, group=name, world_ref='match-samples/' + doc['world_ref'], cases=keep)
        with open(os.path.join(out_dir, name + '.json'), 'w') as fh:
            json.dump(out, fh, separators=(',', ':'))
        n += len(keep)
        files += 1
    bad = collections.Counter(str(v).split(':')[0][:60] for v in done.values() if v is not None)
    print(f'{len(done)} samples of {GIANT415:08x}: {n} reproduce ({files} files); not reproducing: {dict(bad)}')


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['samples']:
        samples('--check' in argv)
        return
    if argv[:1] == ['gates']:
        groups = [g for g in GROUPS if re.search(argv[2] if len(argv) > 2 else 'giant|scene', g)]
        gates(groups, int(argv[1]) if len(argv) > 1 else 150)
        return
    if argv[:1] == ['cover']:
        n = int(argv[1]) if len(argv) > 1 else 200
        lo, hi = (int(argv[2], 16), int(argv[3], 16)) if len(argv) > 3 else (GIANT415, GIANT415 + GIANT_SIZE)
        groups = [g for g in GROUPS if g.startswith('m4-p3c4-')]
        if len(argv) > 4:
            groups = [g for g in groups if re.search(argv[4], g)]
        cover(groups, n, lo, hi)
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
