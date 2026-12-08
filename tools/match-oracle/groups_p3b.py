"""P3-B fixture groups: the kick code's helpers (batch 4b, most shared with
4a) on cm0304.exe 4.1.5, and later the kick code 00933990 itself.

Worlds are real match states (call samples of copy/fixtures/match-samples/4a,
as in groups_p2l.py). Cases pick a player, change the fields the function
branches on (thresholds on purpose) and reseed the RANDOM.

  groups_p3b.py samples                        real samples -> m4-p3b-real-*
  groups_p3b.py cover <fn415> <group>[,<group>] [n]   branch coverage (union)

Functions are named by 4.1.0 address (oracle_lib.A maps them).
"""
import collections
import functools
import glob
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
from oracle_lib import rand_i32                       # noqa: E402
import groups_p2l as L                                # noqa: E402
from groups_p2l import snap, reseed, scripted_draws, MATCH_RANDOM  # noqa: E402

# 4.1.5 entry -> (4.1.0 partner, size, return kind)
FNS = {
    0x008f4100: (0x008e9a40, 14, 'i32'),
    0x00901b00: (0x008f7350, 14, 'u8'),
    0x008f4310: (0x008e9c50, 15, None),      # result in edx (see EDX)
    0x008f4320: (0x008e9c60, 15, None),
    0x008f40a0: (0x008e99e0, 16, 'i32'),
    0x005ac620: (0x005ab230, 26, 'u8'),
    0x008f9130: (0x008ee980, 31, 'i32'),
    0x008c99c0: (0x008bfa90, 85, 'i32'),
    0x008f8ea0: (0x008ee6f0, 133, 'i32'),
    0x008f85b0: (0x008ede60, 298, 'i32'),
    0x00909910: (0x008fedb0, 384, 'i32'),
    0x00904050: (0x008f97c0, 1216, 'u8'),
}
SIZE = {f: n for f, (_, n, _) in FNS.items()}
TO410 = {f: a for f, (a, _, _) in FNS.items()}

RETURNS = dict(L.RETURNS)
for f, (a, _, k) in FNS.items():
    RETURNS[a] = k

# 008f4310 / 008f4320 test a 64-bit field and return it in edx:eax, eax
# always 0. The shadow and the generic harness compare eax only (kind None
# above: nothing to compare); their fixtures record edx instead, through
# these return kinds and a machine whose call hands edx back as eax.
EDX = {0x008f4310, 0x008f4320}
EDX410 = {TO410[f] for f in EDX}
RETURNS_EDX = dict(RETURNS)
for f in EDX:
    RETURNS_EDX[TO410[f]] = 'u32'


def edx_world(base):
    class W(base):
        def build(self):
            super().build()
            mc = self.mc
            call = mc.call

            def call_edx(addr, *a, **k):
                eax, edx = call(addr, *a, **k)
                return (edx, edx) if addr in EDX or addr in EDX410 else (eax, edx)
            mc.call = call_edx
    W.__name__ = base.__name__ + '_edx'
    return W


def players(w, mc):
    if not hasattr(w, 'pool'):
        w.pool = list(w.players) or [w.call['ecx']]
    return w.pool


def start(rec, r):
    if r.random() < 0.7:
        return reseed(rec, r, MATCH_RANDOM)
    return scripted_draws(rec, r, MATCH_RANDOM, k=24, zero=0.4)


def edge(r, t, spread=2):
    return t + r.randint(-spread, spread)


# -- the one-liners -----------------------------------------------------------

def gen_small(rec, r):
    w, m, mc = rec.w, rec.w.match, rec.mc
    out = start(rec, r)
    p = r.choice(players(w, mc))
    pick = r.choice
    rec.i8(p + 0x818, pick([0, 1, 2, -1, -5, r.randint(0, 25), r.randint(-128, 127)]))
    rec.i32(p + 0xc10, pick([-3, -2, -1, 0, 1, r.randint(0, 30), rand_i32(r)]))
    rec.i32(p + 0xbec, pick([edge(r, 70), edge(r, 70, 30), 0, -5, r.randint(0, 200)]))
    rec.i32(p + 0xc0, pick([edge(r, 1600), edge(r, 1620), edge(r, 1619), edge(r, 1800), edge(r, 1799),
                            edge(r, 1820), r.randint(0, 4000), rand_i32(r), 0x640 + 214748364 + r.randint(-1, 1), edge(r, 1600 + 20 * r.randint(-5, 15))]))
    # the box tests of the crossing point
    L_ = mc.i32(p + 0x78)
    up = r.randint(0, 1)
    rec.i8(p + 0x5b, up)
    rec.i32(p + 0x48, pick([r.randint(0, 680), mc.i32(p + 0x80) + r.randint(-260, 260)]))
    rec.i32(p + 0x4c, pick([r.randint(0, L_), r.randint(0, 320), L_ - r.randint(0, 320), edge(r, 300), edge(r, L_ - 300)]))
    if r.random() < 0.3:
        rec.i32(m + 0x5ebc, pick([mc.u32(p + 0x6c), mc.u32(p + 0x70)]))
    fn = pick([0x008f4100, 0x00901b00, 0x008f40a0, 0x005ac620, 0x008f9130, 0x008c99c0])
    if fn == 0x005ac620:
        q = pick([0, 0, p, r.choice(players(w, mc))])
        rec.i32(m + 0x423f8, q)
        if q:
            rec.i8(q + 0x8ad, pick([0, 0, 1, r.randint(0, 255)]))
        return out + [(TO410[fn], m, [])]
    return out + [(TO410[fn], p, [])]


def gen_edx(rec, r):
    rec.returns = RETURNS_EDX
    w, mc = rec.w, rec.mc
    p = r.choice(players(w, mc))
    rec.i32(p + 0xc6c, r.choice([0, 0x80, 0x800, 0x880, 0xffffffff, 0x7f, 0x7ff & ~0x80, rand_i32(r)]))
    rec.i32(p + 0xc68, rand_i32(r))
    return [(TO410[r.choice(sorted(EDX))], p, [])]


# -- 008f8ea0: team-mates near a spot ----------------------------------------------

def gen_mates(rec, r):
    w, m, mc = rec.w, rec.w.match, rec.mc
    out = start(rec, r)
    p = r.choice(players(w, mc))
    t = mc.u32(p + 0x6c)
    x, y = r.randint(0, 680), r.randint(0, 1050)
    n = mc.i32(t + 0x568)
    if r.random() < 0.1:
        rec.i32(t + 0x568, r.choice([0, 1, max(n - 1, 0)]))
    for j in range(n):
        q = mc.u32(t + 0x534 + 4 * j)
        if not q:
            continue
        k = r.random()
        if k < 0.5:
            d = r.choice([118, 119, 120, 121, 122, 125, 130, r.randint(0, 200)])
            a = r.random()
            if a < 0.4:
                qx, qy = x + r.choice([-d, d]), y
            elif a < 0.8:
                qx, qy = x, y + r.choice([-d, d])
            else:
                qx, qy = x + r.choice([-d, d]) * 7 // 10, y + r.choice([-d, d]) * 7 // 10
            rec.i32(q + 0x48, qx)
            rec.i32(q + 0x4c, qy)
        if r.random() < 0.15:
            rec.i32(q + 0x8f4, 0x1df)
        elif r.random() < 0.1:
            rec.i32(q + 0x8f4, r.choice([0x1de, 0x1e0, 0]))
        if r.random() < 0.15:
            rec.i8(q + 0x882, mc.u8(q + 0x882) | 1)
        elif r.random() < 0.3:
            rec.i8(q + 0x882, mc.u8(q + 0x882) & ~1)
    return out + [(TO410[0x008f8ea0], p, [x, y])]


# -- 008f85b0: the rating by distance ----------------------------------------------

def gen_rating(rec, r):
    w, m, mc = rec.w, rec.w.match, rec.mc
    out = start(rec, r)
    p = r.choice(players(w, mc))
    pick = r.choice
    f = mc.u32(p + 0x9c4)
    f &= ~0x280
    f |= pick([0, 0, 0, 0x200, 0x80, 0x280])
    rec.i32(p + 0x9c4, f)
    rec.i8(p + 0x8af, pick([0, 0, 1, 0x80]))
    for o in (0xc14, 0xbe8, 0xbc4, 0xc0c, 0xc10):
        rec.i32(p + o, pick([0, 1, 2, 3, r.randint(0, 40), r.randint(0, 200), -1, -3, -2, -4, -6,
                             30000000, -30000000]))
    d = pick([edge(r, 180), edge(r, 181), edge(r, 220), edge(r, 221), r.randint(180, 221), r.randint(-50, 600),
              rand_i32(r)])
    draw = pick([0, 1, 0x100, 0x101, 0x80])
    return out + [(TO410[0x008f85b0], p, [d, draw])]


# -- 00909910: the drive figure --------------------------------------------------

def gen_drive(rec, r):
    w, m, mc = rec.w, rec.w.match, rec.mc
    out = start(rec, r)
    p = r.choice(players(w, mc))
    pick = r.choice
    t = mc.u32(p + 0x6c)
    rec.i8(p + 0x818, pick([0, 1, 8, r.randint(0, 20), r.randint(-20, 20)]))
    rec.i32(p + 0xba0, pick([0, 7, 8, 9, r.randint(0, 30), r.randint(-10, 20)]))
    rec.i32(p + 0x348, pick([0, 1, r.randint(0, 25), r.randint(0, 200)]))
    rec.i32(p + 0xbf4, pick([-2, -1, 0, r.randint(0, 20)]))
    rec.i32(p + 0xc6c, pick([0, 0x80, 1, 0x7f, 0x101, mc.u32(p + 0xc6c), rand_i32(r)]))
    rec.i32(p + 0xbec, pick([-2, -1, 0, r.randint(0, 20), r.randint(0, 200)]))
    rec.i8(p + 0x9bb, pick([0, 1, 1, 1]))
    rec.i32(p + 0x8b0, pick([0, r.randint(0, 100), r.randint(-50, 300)]))
    rec.i32(p + 0xb90, pick([-5, -4, 0, r.randint(0, 20)]))
    if r.random() < 0.1:
        for o in (0x818,):
            rec.i8(p + o, 127)
        rec.i32(p + 0xba0, 0x7ffff)
        rec.i32(p + 0x348, 0x7fffff)
        rec.i32(p + 0xbec, 0x7fff)
    up = r.randint(0, 1)
    rec.i8(p + 0x5b, up)
    L_ = mc.i32(p + 0x78)
    kp = mc.u32(t + 0x52c)
    ky = mc.i32(kp + 0x4c) if kp else 0
    y = pick([r.randint(0, L_), ky + (150 if up else -150) + r.randint(-2, 2), edge(r, 450), edge(r, L_ - 450),
              L_ - 450 + r.randint(0, 2)])
    if r.random() < 0.3:
        rec.i32(p + 0x78, L_ + r.choice([0, 1]))          # odd and even pitch lengths
        rec.i32(m + 0x5ebc, t)
        rec.i32(p + 0xb90, r.randint(20, 60))             # the cut draw is rarely 0
    rec.i32(p + 0x4c, y)
    if r.random() < 0.5:
        rec.i32(m + 0x5ebc, pick([t, mc.u32(p + 0x70)]))
    return out + [(TO410[0x00909910], p, [])]


# -- 00904050: the corner choice --------------------------------------------------

def gen_corner(rec, r):
    w, m, mc = rec.w, rec.w.match, rec.mc
    out = start(rec, r)
    p = r.choice(players(w, mc))
    pick = r.choice
    up = r.randint(0, 1)
    rec.i8(p + 0x5b, up)
    rec.i8(p + 0x74, pick([0, 1]))
    L_ = mc.i32(p + 0x78)
    cx = mc.i32(p + 0x80)
    gy = L_ if up else 0
    x = pick([r.randint(0, 680), cx + r.randint(-100, 100), edge(r, cx - 40), edge(r, cx + 40)])
    yy = pick([r.randint(0, L_), gy + (-1 if up else 1) * r.randint(1, 300)])
    rec.i32(p + 0x48, x)
    rec.i32(p + 0x4c, yy)
    rec.i16(p + 0x50, pick([r.randint(0, 359), r.randint(0, 359), 0, 90, 180, 270]))
    rec.i32(p + 0xc4c, pick([-1, 0, 1, r.randint(0, 20), r.randint(-5, 30)]))
    rec.i32(p + 0xc50, pick([-1, 0, 1, r.randint(0, 20), r.randint(-5, 30)]))
    if r.random() < 0.2:
        rec.i32(p + 0xc50, mc.i32(p + 0xc4c))
    side = mc.u8(p + 0x74)
    side = side - 256 if side & 0x80 else side
    q = mc.u32(m + 4 * (0x108fb - side))
    if q:
        rec.i32(q + 0x48, pick([cx - 40, cx + 40, edge(r, cx - 40), edge(r, cx + 40), r.randint(0, 680)]))
    c = w.cells
    rec.i32(c, rand_i32(r))
    rec.i8(c + 8, r.randint(0, 255))
    return out + [(TO410[0x00904050], p, [c, c + 8])]


def gen_corner_face(rec, r):
    """gen_corner with the heading pointed into the arc the corner needs
    (within 15..90 of the heading to a goal-side point)."""
    calls = gen_corner(rec, r)
    p = calls[-1][1]
    mc = rec.mc
    import math
    up = mc.u8(p + 0x5b)
    gy = mc.i32(p + 0x78) if up else 0
    cx = mc.i32(p + 0x80)
    px, py = mc.i32(p + 0x48), mc.i32(p + 0x4c)
    gx = r.choice([cx - 40, cx + 40])
    # a heading near the direction to the goal-side point; the port's own
    # heading convention is not needed, the offsets cover both arcs
    h = int(math.degrees(math.atan2(gx - px, gy - py))) % 360
    off = r.choice([-90, -89, -60, -16, -15, -14, 14, 15, 16, 60, 89, 90, 91, r.randint(-180, 180)])
    rec.i16(p + 0x50, (r.choice([h, (90 - h) % 360, (450 - h) % 360, (h + 180) % 360]) + off) % 360)
    return calls


def gen_corner_close(rec, r):
    """gen_corner with the player close to the attacked goal line between
    the two goal-side points (the headings to them far apart, so a left and
    a right corner can both rate), or standing on the far point with a wild
    heading (headingTo then returns +0x50 itself: the wrap-arounds)."""
    calls = gen_corner(rec, r)
    p = calls[-1][1]
    mc = rec.mc
    up = mc.u8(p + 0x5b)
    gy = mc.i32(p + 0x78) if up else 0
    cx = mc.i32(p + 0x80)
    k = r.random()
    if k < 0.3:
        # about 1500 left of the points: the x offset clamps to the last row
        # of the angle table, which reads past it (heading 0 to the near
        # point), so a left and a right corner can rate together
        rec.i32(p + 0x48, cx - 40 - r.randint(1420, 1600))
        rec.i32(p + 0x4c, gy + r.randint(200, 1900))
        rec.i16(p + 0x50, r.randint(0, 70))
    elif k < 0.45:
        x = cx - 40
        rec.i32(p + 0x48, x)
        rec.i32(p + 0x4c, gy)
        rec.i16(p + 0x50, r.choice([r.randint(360, 600), r.randint(0xff00, 0xffff), r.randint(0, 0xffff)]))
    else:
        rec.i32(p + 0x48, cx + r.randint(-45, 45))
        # in front of the line, or beyond it (then a corner can lie behind
        # the player's back while the other is ahead: a left and a right
        # corner rate together)
        d = r.randint(0, 40) if r.random() < 0.5 else -r.randint(1, 60)
        rec.i32(p + 0x4c, gy - d if up else gy + d)
        rec.i16(p + 0x50, r.randint(0, 359))
    v = r.choice([1, 2, 5, 10, r.randint(1, 20)])
    rec.i32(p + 0xc4c, v)
    rec.i32(p + 0xc50, r.choice([v, v, v - 1, v + 1, r.randint(-1, 20)]))
    return calls


ANGLE_TABLE = 0x00dc4588      # 301 x 400 u16 headings (offsets in tenths, +150 / +200)
ARC_EDGES = [280, 281, 279, 10, 11, 9, 100, 99, 101, 190, 189, 191, 350, 349, 351, 80, 79, 81,
             170, 169, 171, 260, 259, 261]


def table_heading(mc, dx, dy):
    """Heading of an offset (point - player) by the angle table, for offsets
    of 20 tenths or more each way (no small-offset scaling)."""
    t = lambda v: int((v - 5) / 10) if v < 0 else int((v + 5) / 10)
    a = min(max(t(dx) + 150, 0), 300)
    b = min(max(t(dy) + 200, 0), 400)
    return mc.u16(ANGLE_TABLE + 2 * (a * 400 + b))


def gen_corner_arc(rec, r):
    """gen_corner with the heading to a goal-side point exactly on an arc
    edge (searched with the angle table), the player facing into the arc
    the corner needs and both ratings positive."""
    calls = gen_corner(rec, r)
    p = calls[-1][1]
    mc = rec.mc
    up = mc.u8(p + 0x5b)
    gy = mc.i32(p + 0x78) if up else 0
    cx = mc.i32(p + 0x80)
    want = r.choice(ARC_EDGES)
    for _ in range(400):
        px = cx + r.randint(-1300, 1300)
        py = gy + r.choice([-1, 1]) * r.randint(200, 1500)
        if abs(px - (cx - 40)) < 200 or abs(px - (cx + 40)) < 200:
            continue
        far = cx - 40 if px < cx else cx + 40
        near = cx + 40 if cx < px else cx - 40
        tx = r.choice([far, near])
        if table_heading(mc, tx - px, gy - py) == want:
            rec.i32(p + 0x48, px)
            rec.i32(p + 0x4c, py)
            off = r.choice([r.randint(-90, -15), r.randint(15, 90)])
            rec.i16(p + 0x50, (want + off) % 360)
            break
    rec.i32(p + 0xc4c, r.randint(1, 20))
    rec.i32(p + 0xc50, r.randint(1, 20))
    return calls


GROUPS = {
    'm4-p3b-small': (snap(0x008f4100, 0), gen_small, 3.0),
    'm4-p3b-small-b': (snap(0x008f9130, 3), gen_small, 3.0),
    'm4-p3b-edx': (edx_world(snap(0x008f4310, 0)), gen_edx, 2.0),
    'm4-p3b-mates': (snap(0x008f8ea0, 0), gen_mates, 0.5),
    'm4-p3b-mates-b': (snap(0x008f8ea0, 9), gen_mates, 0.5),
    'm4-p3b-rating': (snap(0x008f85b0, 0), L.with_boundaries(gen_rating), 0.7),
    'm4-p3b-rating-b': (snap(0x008f85b0, 17), gen_rating, 0.5),
    'm4-p3b-drive': (snap(0x00909910, 0), L.with_boundaries(gen_drive), 0.7),
    'm4-p3b-drive-b': (snap(0x00909910, 11), gen_drive, 0.5),
    'm4-p3b-corner': (snap(0x00904050, 0), gen_corner, 0.7),
    'm4-p3b-corner-face': (snap(0x00904050, 6), gen_corner_face, 1.0),
    'm4-p3b-corner-close': (snap(0x00904050, 3), gen_corner_close, 1.0),
    'm4-p3b-corner-arc': (snap(0x00904050, 8), gen_corner_arc, 1.0),
}


# -- 00933990, the kick plan: block probes ---------------------------------------------

PLAN415, PLAN410 = 0x00933990, 0x009234a0
RETURNS[PLAN410] = None
PROBE = 0x50334230              # second argument of a probe case (ports-p3b.js)
FRAME = 0xd4                    # esp after the four pushes = entry esp - FRAME


@functools.lru_cache(maxsize=None)
def plan_samples():
    out = []
    for f in sorted(glob.glob(os.path.join(L.SAMPLES, '4b', '*.json'))):
        doc = json.load(open(f))
        for c in doc['cases']:
            if c['calls'][0]['fn'] == f'{PLAN415:08x}':
                out.append((doc, c))
    return out


def plan_world(k):
    class W(L.WorldSnap):
        FN, K = PLAN415, k

        def build(self):
            orig = L.sample_cases
            L.sample_cases = lambda fn: plan_samples()
            try:
                super().build()
            finally:
                L.sample_cases = orig
            self.dump = self.mc.alloc(0x100)
            self.probe_on = False
    W.__name__ = f'PlanSnap{k}'
    return W


def install_probe(rec):
    """Hooks of a probe case: at entry the frame base is noted, frame bytes
    the original writes are marked, and at the stop address (dump dword 0)
    the marked bytes (0x10..0xd3) and ebx go to the dump, then the call
    returns (ret 4 with esp on the return address)."""
    from unicorn import UC_HOOK_CODE, UC_HOOK_MEM_WRITE
    from unicorn.x86_const import UC_X86_REG_ESP, UC_X86_REG_EIP, UC_X86_REG_EBX
    w, mc = rec.w, rec.mc
    if getattr(w, 'probe_hooks', False):
        return
    w.probe_hooks = True
    st = {'base': None, 'mask': set(), 'stop': None}

    def entry(uc, addr, size, _):
        esp = uc.reg_read(UC_X86_REG_ESP)
        arg2 = int.from_bytes(uc.mem_read(esp + 8, 4), 'little')
        st['base'] = esp - FRAME if arg2 == PROBE else None
        st['mask'] = set()
        if st['base'] is not None:
            st['stop'] = int.from_bytes(uc.mem_read(w.dump, 4), 'little')

    def write(uc, access, addr, size, value, _):
        b = st['base']
        if b is not None and b <= addr < b + 0xdc:
            for k in range(size):
                st['mask'].add(addr + k - b)

    def code(uc, addr, size, _):
        b = st['base']
        if b is None or addr != st['stop']:
            return
        data = bytes(uc.mem_read(b, 0xdc))
        for o in sorted(st['mask']):
            if 0x10 <= o < 0xd4:
                uc.mem_write(w.dump + o, data[o:o + 1])
        uc.mem_write(w.dump + 0xdc, uc.reg_read(UC_X86_REG_EBX).to_bytes(4, 'little'))
        rec.dirty.add(w.dump >> 12)
        rec.dirty.add((w.dump + 0xff) >> 12)
        st['base'] = None
        uc.reg_write(UC_X86_REG_ESP, b + FRAME)
        uc.reg_write(UC_X86_REG_EIP, 0x00933c3a)          # ret 4
    mc.uc.hook_add(UC_HOOK_CODE, entry, begin=PLAN415, end=PLAN415)
    mc.uc.hook_add(UC_HOOK_MEM_WRITE, write)
    mc.uc.hook_add(UC_HOOK_CODE, code, begin=PLAN415, end=PLAN415 + 42501)


def plan_call(rec, r, stop):
    install_probe(rec)
    w = rec.w
    # a non-zero fill, so a zero written at the wrong offset shows
    rec.put(w.dump + 4, bytes([0xa5]) * 0xdc)
    rec.i32(w.dump, stop)
    p = w.call['ecx'] if r.random() < 0.3 else r.choice(players(w, rec.mc))
    return p, [(PLAN410, p, [r.choice([0, 1, w.call['args'][0] if w.call['args'] else 0]), PROBE, w.dump])]


def gen_p0(rec, r):
    """Block P0 (00933990-00933c3d): the figures drawn on, the line
    player's distance test, the late flag, the set-piece wait."""
    w, m, mc = rec.w, rec.w.match, rec.mc
    out = start(rec, r)
    p, calls = plan_call(rec, r, 0x00933c3d)
    pick = r.choice
    for o in (0x348, 0xb90, 0xbd0, 0xbe8, 0xbec, 0xb8c, 0xba8, 0xbf4):
        if r.random() < 0.5:
            rec.i32(p + o, pick([0, 1, -2, -5, r.randint(0, 20), r.randint(0, 200)]))
    rec.i16(m + 6, pick([0xd2, 0xd3, 0xd4, 0xe0, mc.u16(m + 6)]))
    f = mc.u32(p + 0x9c4)
    if r.random() < 0.5:
        f = (f & ~0x2780) | pick([0, 0x2000, 0x80, 0x100, 0x200, 0x400, 0x780, 0x2400])
    rec.i32(p + 0x9c4, f)
    now = mc.i32(m + 0xb0)
    rec.i32(p + 0x9c8, pick([now - 1, now, now + 1, now + r.randint(-50, 50), 0]))
    rec.i32(p + 0x948, pick([now - 9, now - 8, now - 7, r.randint(0, max(now, 1)), now + 5]))
    rec.i8(m + 0x1f5, pick([0, 0, 1]))
    rec.i8(p + 0x5b, r.randint(0, 1))
    side = pick([0, 1])
    rec.i8(p + 0x74, side)
    q = mc.u32(m + 4 * (0x108fb - side))
    if q and r.random() < 0.7:
        gy = mc.i32(p + 0x78) if mc.u8(p + 0x5b) else 0
        rec.i32(q + 0x4c, gy + r.choice([-1, 1]) * r.choice([r.randint(0, 80), r.randint(20, 60), r.randint(0, 600),
                                                             0, 1, 1]))
    if r.random() < 0.15:
        rec.i32(m + 4 * (0x108fb - side), 0)
    rec.i32(p + 0xba0, pick([0, 1, 5, 10, 20, r.randint(-20, 30), 40, 41, 42, r.randint(40, 100)]))
    rec.i32(p + 0x9bc, rand_i32(r) if r.random() < 0.3 else r.randint(0, 300))
    return out + calls


# block sizes for `cover` (a block is named by its start address)
SIZE[PLAN415] = 0x00933c3d - PLAN415

GROUPS.update({
    'm4-p3b-plan-p0': (plan_world(0), L.with_boundaries(gen_p0), 1.0),
    'm4-p3b-plan-p0-b': (plan_world(20), gen_p0, 0.5),
})


# -- real call samples -> fixtures ----------------------------------------------

def write_real(fns):
    """Replay the 4a samples of the functions in the original; file the ones
    that reproduce as m4-p3b-real-<world>.json."""
    import check_samples
    from check_samples import Checker, world
    want = {f'{f:08x}': f for f in fns}
    ck = Checker()
    ok = collections.Counter()
    bad = collections.Counter()
    first = {}
    out = collections.defaultdict(list)
    for f in sorted(glob.glob(os.path.join(L.SAMPLES, '4a', '*.json'))):
        doc = json.load(open(f))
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
            if why is None:
                ok[fn] += 1
                c = dict(c)
                kind = RETURNS[TO410[want[fn]]]
                raw = c['calls'][0].get('ret')
                c['calls'] = [dict(c['calls'][0], ret=None if kind is None or raw is None
                                   else oracle_lib.ret_value(kind, raw))]
                out[doc['world_ref']].append(c)
            else:
                bad[fn] += 1
                first.setdefault(fn, f'{os.path.basename(f)}: {why}')
    for ref, cases in out.items():
        group = f'm4-p3b-real-{os.path.basename(ref)[:-5]}'
        doc = {'format': 2, 'exe': '4.1.5', 'group': group, 'world_ref': f'match-samples/{ref}', 'cases': cases}
        with open(os.path.join(oracle_lib.OUT, group + '.json'), 'w') as fh:
            json.dump(doc, fh, separators=(',', ':'))
    for fn in sorted(want):
        print(f'{fn}: {ok[fn]} reproduce, {bad[fn]} do not' + (f' (first: {first[fn]})' if fn in first else ''))


def cover(fn415, groups, n):
    """Conditional-branch coverage of one function over the groups (n cases
    each, the generators' own seeds), as a union."""
    import random
    from unicorn import UC_HOOK_CODE
    from oracle_lib import Recorder, TargetMachine
    size = SIZE[fn415]
    jumps = L.branches(fn415, size)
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
        mc.uc.hook_add(UC_HOOK_CODE, hook, begin=fn415, end=fn415 + size)
        faults = 0
        for _ in range(n):
            case, err = rec.run(gen(rec, r))
            faults += case is None
        print(f'{group}: {n} cases, {faults} faults')
    total = 2 * len(jumps)
    hit = sum(1 for a, (t, ft) in jumps.items() for d in (t, ft) if (a, d) in seen)
    missing = [f'{a:08x}{"T" if d == t else "F"}' for a, (t, ft) in sorted(jumps.items())
               for d in (t, ft) if (a, d) not in seen]
    print(f'{fn415:08x}: branch directions {hit}/{total}')
    if missing:
        print('  not taken:', ' '.join(missing))


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['samples']:
        write_real(FNS)
    elif argv[:1] == ['cover']:
        fn = int(argv[1], 16)
        groups = [g for g in argv[2].split(',') if g]
        n = int(argv[3]) if len(argv) > 3 else 2000
        cover(fn, groups, n)
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
