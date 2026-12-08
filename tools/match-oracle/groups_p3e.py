"""P3-E fixture groups: the 4d subtrees that wait on no other stream, on
cm0304.exe 4.1.5 (batch-p3.tsv, stream E).

Worlds:
  * WorldSort (groups_p1m): a pool of bare players and an array, for the
    qsort comparators called directly on two elements.
  * Snap4d: the real match state just before call sample K of a function
    (copy/fixtures/match-samples/4d), as groups_p2l.WorldSnap does for 4a.
    Cases change the fields the function branches on and call it again.

  groups_p3e.py samples [fn415 ...]              real 4d samples -> fixtures
  groups_p3e.py cover <fn415> <size> <group>[,<group>] [n]   branch coverage

Functions are named by 4.1.0 address (oracle_lib.A maps them); 008c1320 is
new in 4.1.5 and is named by its own address (mapped to itself).
"""
import base64
import collections
import functools
import glob
import gzip
import json
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p2l as L                                # noqa: E402
import groups_p1m as P1M                              # noqa: E402
import groups_p2l4 as L4                              # noqa: E402
from machine import HEAP, STACK, STACK_SIZE          # noqa: E402

SAMPLES = L.SAMPLES

# 4.1.5 -> 4.1.0 of this stream's functions (batch-p3.tsv a410)
P3E = {
    0x0096a1e0: 0x0095dbb0, 0x0096a2f0: 0x0095dcc0, 0x0096a390: 0x0095dd60, 0x0096a3f0: 0x0095ddc0,
    0x0096a4a0: 0x0095de70, 0x0096a530: 0x0095df00, 0x0096a590: 0x0095df60, 0x0096a660: 0x0095e030,
    0x0096beb0: 0x0095f750, 0x0096c070: 0x0095f910, 0x008bcf00: 0x008b3360,
    0x008bd070: 0x008b34d0, 0x008c12f0: 0x008b34e0, 0x008c1320: 0x008c1320, 0x008c1240: 0x008b75a0,
    0x008bccb0: 0x008b3110, 0x008bce80: 0x008b32e0, 0x008c0340: 0x008b66a0,
    0x008f7490: 0x008ecdd0, 0x008d22c0: 0x008c7d70, 0x008f8530: 0x008edde0, 0x008f8570: 0x008ede20,
    0x009682b0: 0x0095bde0, 0x008f4360: 0x008e9ca0, 0x009674d0: 0x0095b090, 0x00966a40: 0x0095a660,
    0x008c8340: 0x008be410, 0x008d2120: 0x008c7bd0, 0x008d20c0: 0x008c7b70,
    0x008f9510: 0x008eed60, 0x00909040: 0x008fe4e0,
    0x0097acb0: 0x0096d990, 0x0047f480: 0x0047f2f0, 0x00966470: 0x0095a150, 0x009be530: 0x009afc80,
    0x008fd920: 0x008f3170, 0x008f74d0: 0x008ece10,
    0x0095d880: 0x00951550,
    0x008bed90: 0x008b51c0, 0x008c15d0: 0x008b78c0,
    0x008c0880: 0x008b6be0, 0x008bc720: 0x008b2bb0,
    0x00903be0: 0x008f9350,
}
NEW_415 = {0x008c1320}

RETURNS = dict(L.RETURNS)
RETURNS[P1M.QSORT] = None
_KIND = {
    0x008bd070: 'u16', 0x008c12f0: 'u8', 0x008c1320: 'u8', 0x008c1240: None, 0x008bccb0: None,
    0x008bce80: 'u32', 0x008c0340: 'u8', 0x008bcf00: 'i32',
    0x008f7490: None, 0x008d22c0: 'i32', 0x008f8530: None, 0x008f8570: None, 0x009682b0: 'i32',
    0x008f4360: 'i32', 0x009674d0: None, 0x00966a40: None, 0x008c8340: 'i32', 0x008d2120: 'u8',
    0x008d20c0: 'u8', 0x008f9510: 'i32', 0x00909040: 'u8',
    0x0097acb0: None, 0x0047f480: 'u32', 0x00966470: None, 0x009be530: None, 0x008fd920: None, 0x008f74d0: 'u32', 0x0095d880: None, 0x008bed90: 'u8', 0x008c15d0: 'u8', 0x008c0880: None, 0x008bc720: 'u32', 0x00903be0: 'u8',
}
for _f in P3E:
    RETURNS[P3E[_f]] = _KIND.get(_f, 'i32')


def F(fn415):
    """The name of a 4.1.5 function in a case (its 4.1.0 address; a
    function new in 4.1.5 maps to itself)."""
    if fn415 in NEW_415:
        oracle_lib._MAP.setdefault(fn415, fn415)
    return P3E[fn415]


# -- worlds from real 4d call samples ----------------------------------------------

@functools.lru_cache(maxsize=None)
def sample_cases(fn415, batch='4d'):
    out = []
    want = f'{fn415:08x}'
    for f in sorted(glob.glob(os.path.join(SAMPLES, batch, '*.json'))):
        doc = json.load(open(f))
        for c in doc['cases']:
            if c['calls'][0]['fn'] == want:
                out.append((doc, c))
    return out


class Snap4d(L.WorldSnap):
    """groups_p2l.WorldSnap on the 4d samples; a scratch block for
    pointer arguments (`buf`, 0x400 bytes)."""

    def build(self):
        mc = self.mc
        doc, case = sample_cases(self.FN)[self.K]
        w = json.load(open(os.path.join(SAMPLES, doc['world_ref'])))
        heap = gzip.decompress(base64.b64decode(w['world']))
        for a, hx in w['image_changes']:
            mc.write(a, bytes.fromhex(hx))
        mc.write(HEAP, heap)
        top = case.get('brk', HEAP + len(heap))
        if top > HEAP + len(heap):
            mc.write(HEAP + len(heap), bytes(top - HEAP - len(heap)))
        for a, hx in case['writes']:
            if not (STACK <= a < STACK + STACK_SIZE):
                mc.write(a, bytes.fromhex(hx))
        mc.brk = top
        mc.sizes = {a: n for a, n in w['sizes']}
        mc.sizes.update({a: n for a, n in case.get('sizes', [])})
        self.call = case['calls'][0]
        self.match = m = self.find_match(case)
        self.teams = [mc.u32(m + 0x88), mc.u32(m + 0x8c)]
        self.players = []
        for t in self.teams:
            for j in range(mc.i32(t + 0x568)):
                p = mc.u32(t + 0x534 + 4 * j)
                if p:
                    self.players.append(p)
        if not self.players:            # before the line-up: the squad lists
            for t in self.teams:
                for j in range(mc.i8(t + 0x564)):
                    p = mc.u32(t + 0x4cc + 4 * j)
                    if p:
                        self.players.append(p)
        self.managers = [mc.u32(t + 0x444) for t in self.teams]
        self.tactics = [g + 0x8f0 for g in self.managers if g]
        self.cells = mc.alloc(0x40)
        self.buf = mc.alloc(0x400)

    def find_match(self, case):
        mc, ecx = self.mc, case['calls'][0]['ecx']
        for m in (mc.u32(ecx + 0x68), ecx, mc.u32(ecx + 0x62c), mc.u32(ecx - 0x8f0 + 0x68)):
            try:
                if HEAP <= m < HEAP + 0x04000000 and mc.u32(mc.u32(m + 0x88) + 0x62c) == m:
                    return m
            except Exception:
                pass
        raise oracle_lib.OracleError(f'no MATCH found from {ecx:#x}')


def snap(fn415, k):
    return type(f'Snap4d_{fn415:08x}_{k}', (Snap4d,), {'FN': fn415, 'K': k})


def edge(r, *vals):
    """One of vals, or one off it."""
    return r.choice(vals) + r.choice([-1, 0, 0, 1])


# -- the qsort comparators, called directly ---------------------------------------

CMP = [0x0096a1e0, 0x0096a2f0, 0x0096a390, 0x0096a3f0, 0x0096a4a0, 0x0096a530, 0x0096a590, 0x0096a660,
       0x0096beb0, 0x0096c070]
FIELDS = P1M.FIELDS + [0xc08]


def set_sort_player(rec, r, p, spread, ids):
    for f in FIELDS:
        rec.i32(p + f, r.choice([r.randint(0, spread), r.randint(-spread, spread), 0, 1, -1])
                if r.random() < 0.93 else r.choice([0x7fffffff, -0x80000000, r.getrandbits(32)]))
    rec.i32(p + 0xc, r.randint(0, ids - 1) if r.random() < 0.95 else r.getrandbits(32))
    rec.i16(p + 0x882, r.choice([0, 0, 1, 2, 4, 6, 8, 0x10, 0x20, 0x40, 0x38, 0x60, 0x100, 0x140, 0x206,
                                 0x240, 0x400, 0x61, r.randint(0, 0xffff)]))
    rec.i8(p + 0x884, r.choice([0, 0, 0x20, 0x40, r.randint(0, 255)]))
    rec.i8(p + 0x8a6, r.choice([0, 0, 0, 4, 4, 3, 5]))
    rec.i8(p + 0x8a7, r.choice([0, 3, 4, 1, 2, 5]))
    rec.i8(p + 0x7bc, r.choice([25, 25, 19, 20, 21, r.randint(-128, 127)]))


def gen_compare(rec, r):
    """One comparator on two elements: either may hold a null player, the
    two may be the same player, or carry equal keys (all fields copied:
    the person ids then decide, and are often equal too)."""
    w, mc = rec.w, rec.mc
    a, b = w.array, w.array + 4
    pa, pb = r.sample(w.players, 2)
    spread, ids = r.choice([1, 3, 20, 1000]), r.choice([1, 2, 1000])
    for p in (pa, pb):
        set_sort_player(rec, r, p, spread, ids)
    k = r.random()
    if k < 0.3:
        for f in FIELDS + [0x882, 0x884, 0x8a6, 0x8a7, 0x7bc]:
            n = 2 if f == 0x882 else 1 if f in (0x884, 0x8a6, 0x8a7, 0x7bc) else 4
            rec.put(pb + f, mc.read(pa + f, n))
        if r.random() < 0.5:
            rec.put(pb + 0xc, mc.read(pa + 0xc, 4))
    elif k < 0.45:
        # one field apart by one
        f = r.choice(FIELDS)
        for g in FIELDS + [0x882, 0x884, 0x8a6, 0x8a7, 0x7bc]:
            n = 2 if g == 0x882 else 1 if g in (0x884, 0x8a6, 0x8a7, 0x7bc) else 4
            rec.put(pb + g, mc.read(pa + g, n))
        rec.i32(pb + f, mc.i32(pa + f) + r.choice([-1, 1, 2, -2]))
    k = r.random()
    rec.put(a, struct.pack('<I', 0 if k < 0.04 else pa))
    rec.put(b, struct.pack('<I', 0 if 0.02 <= k < 0.06 else pb if r.random() < 0.95 else pa))
    fn = r.choice(CMP)
    return [(F(fn), 0, [a, b] if r.random() < 0.9 else [b, a])]


def gen_role_cmp(rec, r):
    """008bcf00 on two role records (their u16 +0x34), or a null one."""
    w = rec.w
    a, b = w.array, w.array + 0x60
    lines = [1, 2, 4, 8, 0x10, 0x20, 0x40, 0, 3, 0x7f]
    sides = [0x80, 0x100, 0x200, 0x400, 0x800, 0, 0x180, 0xf80, 0x1000]
    fa = r.choice(lines) | r.choice(sides)
    fb = r.choice(lines) | r.choice(sides) if r.random() < 0.5 else (fa & 0x7f) | r.choice(sides)
    if r.random() < 0.1:
        fa, fb = r.getrandbits(16), r.getrandbits(16)
    if r.random() < 0.1:
        fb = fa
    rec.i16(a + 0x34, fa | (r.choice([0, 0, 0x1000, 0x8000]) if r.random() < 0.2 else 0))
    rec.i16(b + 0x34, fb)
    k = r.random()
    x = 0 if k < 0.05 else a
    y = 0 if 0.03 <= k < 0.08 else b
    return [(F(0x008bcf00), 0, [x, y])]


# -- TACTICS slots -------------------------------------------------------------------

POS_LINE = [1, 2, 4, 8, 0x10, 0x20, 0x40]
POS_SIDE = [0x80, 0x100, 0x200, 0x400, 0x800]


def pos_flags(r):
    k = r.random()
    if k < 0.1:
        return 0
    if k < 0.15:
        return r.getrandbits(16)
    v = r.choice(POS_LINE) | r.choice(POS_SIDE)
    if r.random() < 0.2:
        v |= r.choice(POS_LINE + POS_SIDE)
    return v


def tactics_of(rec, r):
    """One of the two managers' TACTICS, made current (+0x2f at least 10:
    older tactics take the 008c0880 conversion, which is ported apart)."""
    t = r.choice(rec.w.tactics)
    mc = rec.mc
    if mc.i8(t + 0x2f) < 10 or r.random() < 0.2:
        rec.i8(t + 0x2f, r.choice([10, 10, 11, 0x7f]))
    if r.random() < 0.3:
        rec.i16(t + 4, r.choice([0xd0, 0xd1, 0xd2, 0xd3, 0xd4, 0xd5, mc.u16(t + 4)]))
    return t


def shake_slots(rec, r, t, p=0.4):
    for i in range(11):
        e = t + 0x64 + 0x52 * i
        if r.random() < p:
            rec.i16(e, pos_flags(r))
        if r.random() < p:
            rec.i16(e + 2, r.choice([0, 0, pos_flags(r), rec.mc.u16(e)]))
        if r.random() < p * 0.5:
            rec.i16(e + 4, r.choice([0, 0, pos_flags(r)]))
            rec.i8(e + 6, r.choice([0, 1]))


def gen_slot(rec, r):
    return gen_tactics(rec, r, 0.6 + 0.25 * r.random())


def gen_tactics(rec, r, k=None):
    t = tactics_of(rec, r)
    shake_slots(rec, r, t)
    k = r.random() if k is None else k
    i = r.choice([r.randint(0, 10)] * 6 + [-1, 11, 12, -128, 127, 0, 10])
    v = pos_flags(r)
    if k < 0.2:
        return [(F(0x008bd070), t, [i & 0xffffffff])]
    if k < 0.45:
        return [(F(0x008c12f0), t, [(i & 0xff) | (r.choice([0, 0, 0xabcd00]) if r.random() < 0.1 else 0), v])]
    if k < 0.6:
        return [(F(0x008c1320), t, [i & 0xff, v])]
    if k < 0.85:
        # a slot by its flags: often the flags of a slot, or of a slot's line
        # with another side
        main = [rec.mc.u16(t + 0x64 + 0x52 * j) for j in range(11)]
        f = r.choice([r.choice(main), r.choice(main) ^ r.choice([0x80, 0x100, 0x200, 0x400, 0x800, 0x880]),
                       pos_flags(r), r.getrandbits(16), 1, 0x201, 0])
        if r.random() < 0.15:
            f |= r.getrandbits(32) & 0xffff0000
        if r.random() < 0.25:
            # a fitting word just past the eleven slots (the search stops at 11)
            rec.i16(t + 0x64 + 0x52 * 11, f & 0xffff)
            for j in range(11):
                if r.random() < 0.8:
                    rec.i16(t + 0x64 + 0x52 * j, r.choice([0x10, 0x20, 0x40, 0x2]))
        if r.random() < 0.3:
            return [(F(0x008bed90), t, [f])]
        return [(F(0x008c15d0), t, [f, v | (r.getrandbits(32) & 0xffff0000 if r.random() < 0.1 else 0)])]
    # the words just outside the eleven slots, as a slot whose second
    # position is further up (the loop must stop at 11)
    for a in (t + 0x64 - 0x52, t + 0x64 + 0x52 * 11):
        if r.random() < 0.5:
            rec.i16(a, r.choice([1, 2, 4]))
            rec.i16(a + 2, r.choice([0x10, 0x20, 0x40, 0]))
    return [(F(0x008c1240), t, [])]


def gen_split(rec, r):
    w = rec.w
    f = r.choice([r.getrandbits(16), pos_flags(r), 1 << r.randint(0, 15), 0, 1 | (1 << r.randint(0, 15))])
    if r.random() < 0.2:
        f |= r.getrandbits(32) & 0xffff0000
    return [(F(0x008bccb0), 0, [f, w.cells, w.cells + 8])]


def gen_copy_role(rec, r):
    w, mc = rec.w, rec.mc
    t = r.choice(w.tactics)
    if r.random() < 0.6:
        src = t + 0x30 + 0x52 * r.randint(0, 10)
    else:
        src = w.buf + 0x100
        rec.put(src, bytes(r.getrandbits(8) for _ in range(0x58)))
    dst = w.buf + r.choice([0, 4, 0x200])
    rec.put(dst, bytes(r.getrandbits(8) for _ in range(0x58)))
    return [(F(0x008bce80), dst, [src])]


RUNS = [(1, 8), (0x200, 0x800), (0x1000, 0x4000), (0x8000, 0x10000), (0x20000, 0x40000),
        (0x4000000, 0x8000000), (0x80000, 0x100000), (0x200000, 0x2000000), (0x10, 0x100)]


def gen_role_flag(rec, r):
    t = tactics_of(rec, r)
    k = r.random()
    if k < 0.2:
        x = r.getrandbits(32)
    elif k < 0.6:
        x = 0
        for lo, hi in RUNS:
            bits = [lo << j for j in range((hi.bit_length() - lo.bit_length()) + 1)]
            if r.random() < 0.7:
                x |= r.choice(bits)
            if r.random() < 0.2:
                x |= r.choice(bits)
    else:
        x = rec.mc.u32(t + 0x3ba)
    rec.i32(t + 0x3ba, x)
    lo, hi = r.choice(RUNS)
    bits = [lo << j for j in range((hi.bit_length() - lo.bit_length()) + 1)]
    v = r.choice(bits + [0, r.getrandbits(32), 1 << r.randint(0, 31), r.choice(bits) | r.choice(bits)])
    return [(F(0x008c0340), t, [v])]


# -- MATCH / team / player helpers ---------------------------------------------------

def gen_direction(rec, r):
    w, m = rec.w, rec.w.match
    p = r.choice(w.players)
    rec.i32(m + 0x5ebc, r.choice(w.teams + [0, w.match]))
    return [(F(0x008f7490), p, [])]


def gen_flag_stage(rec, r):
    m = rec.w.match
    f = rec.mc.u32(m + 0x6c8)
    for b in (0x20000, 0x10, 0x40):
        if r.random() < 0.5:
            f ^= b
    if r.random() < 0.1:
        f = r.getrandbits(32)
    rec.i32(m + 0x6c8, f)
    return [(F(0x008d22c0), m, [])]


def list_state(rec, r):
    """MATCH list +0x426a0 / count +0x42768: some players in some order."""
    w, m = rec.w, rec.w.match
    n = r.choice([0, 1, 2, 5, 10, 22, r.randint(0, 40)])
    people = [r.choice(w.players + [0]) for _ in range(n)]
    for i, q in enumerate(people):
        rec.i32(m + 0x426a0 + 4 * i, q)
    rec.i8(m + 0x42768, r.choice([n, n, n, -1, -128, 0x7f]) if r.random() < 0.08 else n)
    return people


def gen_list(rec, r):
    w, m = rec.w, rec.w.match
    people = list_state(rec, r)
    live = [q for q in people if q]
    p = r.choice(live) if live and r.random() < 0.6 else r.choice(w.players)
    n = rec.mc.i8(m + 0x42768)
    if r.random() < 0.2:
        # p just outside the counted slots (the loop must stop there)
        rec.i32(m + 0x426a0 + 4 * r.choice([n, -1]), p)
    rec.put(p + 0x930, bytes(r.getrandbits(8) for _ in range(8)))
    if r.random() < 0.5:
        rec.i8(m + 8, r.choice([0, 0, 1, 0x80]))
    rec.i32(m + 0xb0, r.choice([0, 1, r.randint(0, 9000), rec.mc.i32(m + 0xb0)]))
    return [(F(r.choice([0x008f8530, 0x008f8570])), p, [])]


def gen_blend(rec, r):
    w = rec.w
    p = r.choice(w.managers + w.players)
    i = r.choice([r.randint(20, 27), r.randint(0, 40), 19, 20, 27, 28, -1, -128, 127, r.randint(-128, 127)])
    a = (p + 0x7bc + ((i + 128) % 256 - 128))
    if r.random() < 0.8:
        rec.i8(a, r.choice([r.randint(1, 20), r.randint(-128, 127), 0, -1]))
    rec.i16(p + 0x7de, r.choice([r.randint(0, 200), r.randint(-0x8000, 0x7fff), 0, 1, -1, 9, 10, -9, -10]))
    return [(F(0x009682b0), p, [i & 0xff, r.choice([0, 0, r.getrandbits(32)])])]


def gen_tie(rec, r):
    w, mc = rec.w, rec.mc
    t = r.choice(w.teams)
    o = mc.u32(t + 0x28)
    m = mc.u32(t + 0x62c)
    rec.i32(m + 0x38, r.choice([0, 4, 8, 0xc, 1, r.getrandbits(32)]))
    rec.i16(m + 6, r.choice([0xd0, 0xd1, 0xd2, mc.u16(m + 6)]))
    for x in (t, o):
        rec.i8(x + 4, r.randint(0, 4))
        rec.i8(x + 0x4ac, r.randint(0, 4))
        rec.i8(x + 0x26, r.choice([0, 1]))
        rec.i8(x + 0x27, r.choice([0, 1]))
    extra = r.choice([0, 0, 1, -1, 2, r.randint(-128, 127)])
    if r.random() < 0.6:
        # level including `extra`
        rec.i8(o + 4, mc.i8(t + 4) + mc.i8(t + 0x4ac) + extra - mc.i8(o + 0x4ac))
    return [(F(0x008f4360), t, [extra & 0xffffffff])]


def gen_goal_need(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    p = r.choice(w.players + w.managers)
    t, o = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    rec.i8(t + 0x4ac, r.randint(0, 5))
    rec.i8(o + 0x4ac, r.choice([r.randint(0, 5), mc.i8(t + 0x4ac)]))
    rec.i32(p + 0x8cc, r.choice([0, 1, -1, 2, r.randint(-5, 5), r.randint(-3000000, 3000000)]))
    rec.put(p + 0x8d4, bytes(r.getrandbits(8) for _ in range(12)))
    if r.random() < 0.3:
        # (+0x8cc - d) * 1000 (wrapped) scaled by minute / 30 lands on
        # -1001 .. -999 or 999 .. 1001 (the clamps' edges)
        d = mc.i8(t + 0x4ac) - mc.i8(o + 0x4ac)
        want = r.choice([-1001, -1000, -999, 999, 1000, 1001])
        mb = r.randint(1, 29)
        x = None
        tr = lambda v: abs(v) // 30 * (1 if v >= 0 else -1)
        cands = [W for W in range(want * 30 // mb - 60, want * 30 // mb + 60) if W % 8 == 0 and tr(mb * W) == want]
        if cands:
            W = r.choice(cands)
            x = (W // 8) * pow(125, -1, 1 << 29) % (1 << 29)
        if x is not None:
            rec.i32(p + 0x8cc, (x + d) & 0xffffffff)
            rec.i8(m + 8, 1)
            rec.i8(m + 0x6b4, mb)
            return [(F(0x009674d0), p, [])]
    if r.random() < 0.7:
        rec.i8(m + 8, 1)
        rec.i8(m + 0x6b4, r.choice([19, 20, 21, 29, 30, 31, 0, 1, 45, 90, r.randint(0, 255)]))
    else:
        rec.i8(m + 8, 0)
        rec.i32(m + 0xac, r.choice([r.randint(0, 50000), mc.i32(m + 0xac)]))
    return [(F(0x009674d0), p, [])]


def gen_count_strong(rec, r):
    w, mc = rec.w, rec.mc
    g = r.choice(w.managers)
    t = mc.u32(g + 0x6c)
    n = mc.i8(t + 0x564)
    for j in range(n):
        p = mc.u32(t + 0x4cc + 4 * j)
        if not p:
            continue
        rec.i8(p + 0x8a6, r.choice([1, 1, 8, 8, 0, 2, 4]))
        for a in (2, 4, 6, 0xb):
            if r.random() < 0.7:
                rec.i8(p + 0x7bc + a, r.choice([17, 18, 16, 19, r.randint(1, 20)]))
    rec.i8(g + 0xd48, r.choice([0, 0, 1, 2, 3, 5, -1, r.randint(-128, 127)]))
    rec.put(g + 0x7f8, bytes(r.getrandbits(8) for _ in range(0x14)))
    if r.random() < 0.2:
        rec.i8(t + 0x564, r.randint(0, n))
    return [(F(0x00966a40), g, [])]


def gen_plan_path_at(rec, r):
    w, mc = rec.w, rec.mc
    c = w.call
    p = c['ecx'] if r.random() < 0.5 else r.choice(w.players)
    x, y, sp, fl, b = c['args']
    x = r.choice([x, x + r.randint(-60, 60), mc.i32(p + 0x48) + r.randint(-50, 50)])
    y = r.choice([y, y + r.randint(-60, 60), mc.i32(p + 0x4c) + r.randint(-50, 50)])
    sp = r.choice([sp, r.randint(0, 120)])
    fl = r.choice([fl, 0, 0x10, r.choice([0, 1, 2, 4, 8, 0x10, 0x20, 0x40, 0x80])])
    rec.i32(p + 0x34, r.choice([mc.i32(p + 0x34), mc.i32(p + 0x34), mc.i32(w.match + 0xb0)]))
    L.reseed(rec, r, L.MATCH_RANDOM)
    rec.p2l2_mask = L.persons_of(w) + [p]   # history record padding (groups_p2l.mask_padding)
    return [(F(0x008c8340), p, [x & 0xffffffff, y & 0xffffffff, sp, fl, b])]


def gen_event_wrap(rec, r):
    """The two event wrappers in the event-table world of groups_p2l4 (the
    table records of the codes drawn at random)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    L.reseed(rec, r, L.COMMENTARY_RANDOM)
    L4.match_fields(rec, r)
    rec.i8(m + 0x41da8, r.choice([1, 1, 1, 0, 0x80]))
    code = r.choice([r.randint(0x1f40, 0x2217), 0x1f78, 0x1fcc, 0x20fd, 0x1ff3, 0x2153])
    n, q = L4.list_state(rec, r)
    if q is not None and r.random() < 0.5:
        # a pair the event list combines (the `again` argument then counts)
        code, old = L4.pick_pair(r)
        rec.i16(q, old)
    L4.tables_for(rec, r, [code] + ([mc.i16(q)] if q is not None else []))
    a, b = r.choice(w.players), r.choice(w.players)
    for q in (a, b):
        if r.random() < 0.3:
            rec.i8(q + 0x830, r.choice([0, 1, 10, -1, r.randint(-128, 127)]))
            rec.i8(q + 0x74, r.choice([0, 1, 2, 0xff]))
    v, e = r.choice([0, 1, r.randint(-5, 100)]), r.choice([0, 1, r.randint(0, 255)])
    if r.random() < 0.5:
        return [(F(0x008d2120), m, [code, a, b, v & 0xffffffff, e])]
    return [(F(0x008d20c0), m, [code, a, v & 0xffffffff, e])]


# -- 008f9510: a player's rating for a place -------------------------------------------

POS = [1, 2, 4, 8, 0x10, 0x20, 0x40]
SIDES = [0, 0x80, 0x100, 0x200, 0x400, 0x800, 0x1000, 0x880]
OPT_BITS = [1, 2, 8, 0x10, 0x20, 0x40, 0x80, 0x100, 0x200, 0x400, 0x800, 0x1000, 0x2000, 0x8000, 0x40000,
            0x80000, 0x400000, 0x4000000, 0x8000000]
REAL_OPTS = [0x8800, 0xa80da18b, 0xa805a18b]
I32_FIELDS = [0xb0, 0xb4, 0xb8, 0xb8c, 0xb94, 0xb9c, 0xba0, 0xba4, 0xba8, 0xbac, 0xbb0, 0xbb8, 0xbbc, 0xbc0,
              0xbc4, 0xbd0, 0xbdc, 0xbec, 0xbfc, 0xc0c, 0xc4c, 0xc50, 0x348, 0x350, 0x354, 0x358, 0x36c,
              0x370, 0x374, 0x384, 0xa8c, 0x824, 0x828, 0x81c, 0x820]


def place_flags(r):
    k = r.random()
    if k < 0.08:
        return r.getrandbits(16)
    if k < 0.12:
        return r.choice([0, 8, 0x10, 0x18])
    v = r.choice(POS) | r.choice(SIDES)
    if r.random() < 0.15:
        v |= r.choice(POS + SIDES)
    return v


def rate_fields(rec, r, p, wild=0.1):
    """The player's fields 008f9510 reads, around their thresholds."""
    w, mc = rec.w, rec.mc
    mt = mc.u32(p + 0x68)
    team = mc.u32(p + 0x6c)
    mg = mc.u32(team + 0x444)
    pick = r.choice
    # the twelve position ratings (+0x7bc..), and +0x7fd
    for i in range(12):
        if r.random() < 0.8:
            rec.i8(p + 0x7bc + i, pick([r.randint(1, 20), r.randint(1, 20), 9, 10, 14, 15, 16, 5, 6, 1, 2])
                   if r.random() > wild else r.randint(-128, 127))
    rec.i8(p + 0x7fd, pick([0, 0, 0, 1]))
    rec.i8(p + 0xb29, pick([-1, -1, 0, 1, 5, 30, 31, r.randint(-128, 127)]))
    rec.i8(p + 0x8a6, pick([1, 1, 1, 8, 8, 4, 0, 2]))
    rec.i8(p + 0x8a7, pick([0, 3, 4, 1, 2]))
    rec.i8(team + 0x630, pick([0, 0, 1]))
    rec.i32(mt + 0x6c8, mc.u32(mt + 0x6c8) ^ pick([0, 0x20, 0x40, 0x60, 0]))
    if r.random() < 0.15:
        rec.i8(p + 0x388, pick([-1, 0, 1, 2]))
        for j in range(3):
            rec.i8(p + 0x390 + 0x14 * j, pick([0x50, 1, 2, 0]))
    # the minute and the player's own minute byte (+0xc60 -> +0x1f)
    rec.i8(mt + 8, 1)
    m0 = pick([0, 10, 44, 45, 46, 59, 60, 61, 69, 70, 71, 90, r.randint(0, 120)])
    rec.i8(mt + 0x6b4, m0)
    c60 = mc.u32(p + 0xc60)
    if c60:
        rec.i8(c60 + 0x1f, pick([0, 0, 0, r.randint(0, 30)]))
    rec.i32(mt + 0x40, pick([0, 100, 200, r.randint(0, 3000), r.randint(-100, 100)]))
    rec.i32(mt + 0x44, pick([3, 3, 0, 1, 2]))
    rec.i16(mt + 6, pick([0xd0, 0xd1, 0xd4, 0xd5, 0xd5, mc.u16(mt + 6)]))
    for f in I32_FIELDS:
        if r.random() < 0.5:
            rec.i32(p + f, pick([r.randint(0, 20), r.randint(0, 20), r.randint(-20, 40), r.randint(0, 200),
                                 r.randint(-10000, 10000), 10, 15, 16, 30, 31])
                    if r.random() > wild else r.getrandbits(32))
    # the condition figures +0xb4 - +0xb8 around 3500 / 3750 / 5750 / 9000 (x100)
    if r.random() < 0.6:
        e = pick([3499, 3500, 3501, 3749, 3750, 3751, 5749, 5750, 5751, 8999, 9000, 9001, 9999, 10000, 10001,
                  r.randint(0, 12000), r.randint(-500, 500)])
        b8 = r.randint(0, 1000000)
        rec.i32(p + 0xb8, b8)
        rec.i32(p + 0xb4, b8 + 100 * e + r.choice([0, 0, r.randint(-99, 99)]))
    rec.i8(p + 0x8a9, pick([0, 0, 1]))
    rec.i32(p + 0x36c, pick([-1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, r.randint(-5, 15)]))
    rec.i32(p + 0x370, pick([0, 0, r.randint(1, 100), 70, 71]))
    rec.i32(p + 0x374, pick([0, r.randint(0, 6000), 100]))
    rec.i32(p + 0x384, pick([22, 23, 24, r.randint(0, 40)]))
    for f, lo, hi in ((0x808, -6000, 6000), (0x806, -6000, 6000), (0x80a, -6000, 6000), (0x802, -200, 12000)):
        rec.i16(p + f, pick([r.randint(lo, hi), 0, 49, 50, -50, 100, 9999, 10000]))
    rec.i8(p + 0x830, pick([0, 5, 10, 11, 12, -1, r.randint(-128, 127)]))
    rec.i32(team + 0x568, pick([10, 11, 12, mc.i32(team + 0x568)]))
    rec.i8(p + 0x818, pick([0, 10, 20, r.randint(-128, 127)]))
    rec.i8(p + 0x833, pick([8, 8, 0, 1]))
    rec.i8(p + 0x774, pick([0, 19, 20, -20, r.randint(-128, 127)]))
    rec.i8(p + 0x775, pick([0, 19, 20, -20, r.randint(-128, 127)]))
    # the manager
    for i in (0, 3, 4, 7, 0xa, 0xc, 0x13):
        if r.random() < 0.6:
            rec.i8(mg + 0x7bc + i, pick([r.randint(1, 20), 10, 0, 15, 16, 17, 18]))
    rec.i32(mg + 0x358, pick([r.randint(0, 20), 10, 11]))
    rec.i32(mg + 0x378, pick([14, 14, 13, 15, 0]))
    rec.i32(mg + 0x884, r.randint(0, 19))
    rec.i32(mg + 0x7f8, pick([0, 0, 0, r.randint(1, 30), -r.randint(1, 30)]))
    rec.i32(mg + 0x7e8, pick([mc.i32(p + 0xc), mc.i32(p + 0xc), 0, -1]))
    idv = mc.i32(p + 0xc)
    if (idv % 20 if idv >= 0 else -((-idv) % 20)) == -1:
        rec.i32(p + 0xc, idv + 1)
    # the manager's relationship with p (+0x388 count, entries +0x390)
    if r.random() < 0.3:
        rec.i8(mg + 0x388, pick([0, 1, 2]))
        for j in range(2):
            e = mg + 0x390 + 0x14 * j
            rec.i8(e, pick([1, 2, 3]))
            rec.i8(e + 2, r.randint(-128, 127))
            rec.i32(e + 4, pick([mc.i32(p + 0xc), 0]))
    return mt, team, mg


def gen_rating(rec, r, focus=None):
    w = rec.w
    p = r.choice(w.players) if r.random() < 0.85 else w.call['ecx']
    rate_fields(rec, r, p, wild=r.choice([0.0, 0.05, 0.3]))
    pos = place_flags(r)
    k = r.random()
    if k < 0.25:
        opt = r.choice(REAL_OPTS) ^ (r.choice(OPT_BITS) if r.random() < 0.5 else 0)
    elif k < 0.85:
        opt = 0
        for _ in range(r.randint(0, 8)):
            opt |= r.choice(OPT_BITS)
    else:
        opt = r.getrandbits(32)
    if focus is not None:
        opt = focus(r, opt)
    pos2 = r.choice([pos, pos, 0, place_flags(r)])
    lo = r.choice([0, 0, r.getrandbits(32), 1 << r.randint(0, 20), (1 << r.randint(0, 20)) | 1])
    hi = r.choice([0, 0, r.getrandbits(32), 1 << r.choice([3, 5, 7, 11])])
    d2 = r.choice([0, 0, r.getrandbits(32), 1 << r.choice([1, 2, 3, 14, 26, 27])])
    if r.random() < 0.3:
        rec.i16(p + 0x882, pos)
    if r.random() < 0.3:
        rec.i16(p + 0x834, pos)
    x5, x6 = r.choice([0, r.getrandbits(32)]), r.choice([0, r.getrandbits(32)])
    return [(F(0x008f9510), p, [pos, opt, lo, hi, x5, x6, d2, pos2])]


def focus_bits(*bits):
    def f(r, opt):
        for b in bits:
            if r.random() < 0.7:
                opt |= b
        return opt & ~(0x400 if r.random() < 0.8 else 0)
    return f


def gen_rating_mgr(rec, r):
    return gen_rating(rec, r, focus_bits(0x1000))


def gen_rating_view(rec, r):
    """The manager's view (opt 0x1000) with the place rating at least 100:
    the 0x40 place with a side (0x200) and +0xbec / +0x348 on 30 / 15, or
    a 2 / 4 place whose terms sum to exactly 0."""
    calls = gen_rating(rec, r, focus_bits(0x1000))
    fn, p, args = calls[-1]
    mc = rec.mc
    mg = mc.u32(mc.u32(p + 0x6c) + 0x444)
    args[1] = (args[1] | 0x1000) & ~0x400 & ~0x200
    if r.random() < 0.5:
        args[0] = 0x40 | 0x200 | r.choice([0, 0x800, 0x80])
        rec.i32(p + 0xbec, r.choice([29, 30, 31, r.randint(0, 100)]))
        rec.i32(p + 0x348, r.choice([14, 15, 16, r.randint(0, 40)]))
    else:
        args[0] = r.choice([2, 4]) | 0x200
        for i in (0, 4, 7, 0xa):
            rec.i8(mg + 0x7bc + i, 0)
        rec.i32(mg + 0x358, 0)
        rec.i32(p + 0xbb0, -5 + r.choice([0, 0, 1, -1]))
    args[7] = args[0]
    # a place rating of at least 100: the keeper bit of the player's own
    # ratings (the first place rating is then +0x7bc squared less 300)
    if r.random() < 0.8:
        args[0] |= 0
        rec.i8(p + 0xb29, 0)
        rec.i8(p + 0x8a6, 1)
    return calls


def gen_rating_sum(rec, r):
    return gen_rating(rec, r, focus_bits(0x40, 0x10, 0x20, 1, 0x80, 0x100, 0x40000, 2))


# -- 00909040: may the player go for the ball ----------------------------------------------

def gen_may_chase(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    p = w.call['ecx'] if r.random() < 0.3 else r.choice(w.players)
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    pick = r.choice
    L.reseed(rec, r, L.MATCH_RANDOM)
    rec.i32(m + 0x5ec0, pick([team, opp, mc.u32(m + 0x5ec0)]))
    rec.i32(m + 0x5ed4, pick([team, team, team, opp]))
    f = mc.u32(m + 0x6c8)
    rec.i32(m + 0x6c8, pick([f, f ^ 0x200, (f | 0x200) & ~0x1400, (f | 0x200) & ~0x1400]))
    rec.i8(p + 0x882, pick([1, 0, 2, 4, 0x10, mc.u8(p + 0x882)]))
    mates = [q for q in w.players if mc.u32(q + 0x6c) == team]
    foes = [q for q in w.players if mc.u32(q + 0x6c) == opp]
    who = lambda: pick([0, 0, pick(mates or [0]), pick(foes or [0])])
    for o in (0x42410, 0x42408, 0x423dc, 0x423f8):
        if r.random() < 0.6:
            rec.i32(m + o, who())
    tick = mc.i32(m + 0xb0)
    if r.random() < 0.7:
        rec.i32(m + 0x423f8, pick([0, 0, 0, who()]))
        rec.i32(m + 0x423e0, pick([-1, -2, tick, tick + 1, tick + r.randint(1, 500), tick - 1]))
        rec.i8(p + 0x5b, pick([0, 1]))
        x = mc.i32(mc.u32(m + 0x68) + 0x34)
        rec.i32(opp + 0x578, pick([x, x - 1, x + 1, r.randint(-1000, 1000)]))
        e = mc.i32(m + 0x423e0)
        rec.i32(m + 0x1ec, pick([-1, -1, e, e + 1, e - 1, 0]))
        rec.i32(m + 0x423e8 + 4 * mc.i8(p + 0x74), pick([mc.u32(m + 0x42410), 0, who()]))
        q = pick(foes) if foes and r.random() < 0.8 else who()
        rec.i32(m + 0x423dc, q)
        if q:
            rec.i32(q + 0x34, pick([e, e - 1, e + 1, mc.i32(q + 0x34)]))
    rec.i32(p + 0xb8c, pick([-1, -1, 0, 1, 2, 5, 10, 15, 20, r.randint(-3, 30)]))
    rec.i32(p + 0xb90, pick([-4, -4, 0, 1, 5, 10, 20, r.randint(-6, 30)]))
    ww = mc.u32(m + 0x42408)
    if ww and r.random() < 0.5:
        rec.i32(ww + 0x8f4, pick([0xcd, 0xd2, 0xc8, 0xd5, 0, 0x10, r.randint(0, 300)]))
        rec.i32(m + 0x42420, pick([ww, 0]))
    rec.i32(m + 0x6d4, pick([r.randint(0, 1100), 0x1c1, 0x1c2, mc.i32(m + 0x6d4)]))
    rec.i32(m + 0x6dc, pick([299, 300, 0, r.randint(0, 3000)]))
    rec.i32(m + 0x6d8, pick([10, 11, 0, r.randint(0, 40)]))
    for t in (team, opp):
        l = mc.u32(t + 0x534)
        if l and r.random() < 0.7:
            rec.i32(l + 0x64, pick([29, 30, 0, r.randint(0, 80)]))
        if r.random() < 0.05:
            rec.i32(t + 0x534, 0)
        elif r.random() < 0.6:
            own = [q for q in w.players if mc.u32(q + 0x6c) == t]
            if own:
                rec.i32(t + 0x534, pick(own))
                rec.i32(mc.u32(t + 0x534) + 0x64, pick([29, 30, 0, r.randint(0, 80)]))
    if r.random() < 0.3:
        tl, ol = mc.u32(team + 0x534), mc.u32(opp + 0x534)
        if tl and ol:
            rec.i32(tl + 0x64, mc.i32(ol + 0x64) + pick([19, 20, 21]))
    c = mc.u32(m + 0x423f8)
    if c and r.random() < 0.6:
        rec.i8(c + 0x9bb, 1)
        rec.i32(c + 0x8b0, pick([49, 50, 51, r.randint(0, 200)]))
        rec.i8(c + 0x9c4, pick([0, 1, -1]))
        rec.i8(c + 0x882, pick([1, 1, 0, mc.u8(c + 0x882)]))
        if r.random() < 0.5:
            rec.i32(c + 0xba0, r.randint(0, 20))
            rec.i32(c + 0xbd0, r.randint(0, 20))
    return [(F(0x00909040), p, [])]


# -- the STRING release side: 0097acb0, 0047f480, 00966470 (and 009be530) ----------------

def string_node(rec, r, n):
    """A text node at n in one of the world's pools, linked into a list,
    with text 0x100 bytes on and a block header 0x10 before the text."""
    mc, b = rec.mc, rec.w.buf
    pools = mc.u32(0xd4bd1c)
    idx = r.choice([0, 1, 2, 3, 4, 5, 0xffff, r.randint(0, 5)])
    rec.i16(n, r.choice([0, 1, 1, 1, 2, 3, 0xfffe, 0xffff]))
    rec.i16(n + 2, idx)
    rec.i16(n + 6, r.choice([0, 1, 8, 0x20, r.randint(0, 0xffff)]))
    text = b + 0x110
    rec.i32(n + 8, r.choice([text, text, 0]) if idx == 0xffff else text)
    rec.put(text - 0x10, bytes(r.getrandbits(8) for _ in range(0x20)))
    if r.random() < 0.5:
        rec.i32(text - 0x10 + 8, r.choice([n, n + 4]))
    nxt = r.choice([0, b + 0x60])
    rec.i32(n + 0xc, nxt)
    link = r.choice([b + 0x80, b + 0x60 + 0xc, pools + 4 * (idx & 7) if idx < 6 else b + 0x84])
    link = r.choice([b + 0x80, b + 0x88])
    rec.i32(n + 0x10, link)
    rec.i32(link, n)
    if nxt:
        rec.i32(nxt + 0x10, r.getrandbits(32))
    if idx < 6:
        pool = mc.u32(pools + 4 * idx)
        rec.put(pool + 8, bytes(r.getrandbits(8) for _ in range(4)))
        rec.put(pool + 0x14, bytes(r.getrandbits(8) for _ in range(0x18)))
        if idx == 4:
            rec.put(pool + 0x501c, bytes(r.getrandbits(8) for _ in range(0xc)))
    fp = mc.u32(0xd4bd20)
    rec.i32(fp + 0x20, r.choice([2, 3, 0xc6, mc.i32(fp + 0x20), -5]))
    return idx


def gen_string(rec, r):
    mc, b = rec.mc, rec.w.buf
    n = b
    string_node(rec, r, n)
    s = b + 0x200
    buf2 = r.choice([0, 0, b + 0x300, 1, 0x100, 0x01000000])
    k = r.random()
    if k < 0.4:
        rec.i32(s, r.choice([0xc45cd4, r.getrandbits(32)]))
        rec.i32(s + 4, n)
        rec.i32(s + 8, buf2)
        return [(F(0x0097acb0), s, [])]
    if k < 0.7:
        return [(F(0x0047f480), n, [r.choice([0, 1, 1, 2, 3, r.getrandbits(32)])])]
    if k < 0.9:
        return [(F(0x00966470), r.choice([0, s]), [0xc45cd4, n, buf2])]
    return [(F(0x009be530), mc.u32(0xd4bd20), [n])]


# -- 008fd920: play on hurt ----------------------------------------------------------------

def gen_play_on_hurt(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    p = w.call['ecx'] if r.random() < 0.3 else r.choice(w.players)
    pick = r.choice
    L.reseed(rec, r, L.MATCH_RANDOM)
    k = mc.u32(p + 0xc60)
    if not k:
        k = w.buf + 0x200
        rec.i32(p + 0xc60, k)
    rec.i8(k + 0x1d, pick([0, 1, 10, 29, 30, 31, 74, 75, 76, 90, r.randint(-128, 127)]))
    rec.i8(k + 0x20, pick([0, 0, 0, 1]))
    rec.i32(k + 0x2c, r.getrandbits(32) & ~(8 if r.random() < 0.85 else 0))
    rec.i8(p + 0x833, pick([1, 1, 4, 4, 5, 6, 0, 2, 8]))
    rec.i32(p + 0x384, pick([23, 24, 25, 30, 31, r.randint(15, 40)]))
    for o in (0xc40, 0xc48):
        rec.i32(p + o, pick([0, 1, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, r.randint(-5, 20)]))
    rec.i32(p + 0x868, r.getrandbits(32))
    rec.i32(m + 0x44, pick([3, 3, 0, 1]))
    t = mc.u32(p + 0x6c)
    rec.i8(t + 0x630, pick([0, 1]))
    o = mc.u32(t + 0x28)
    for x in (t, o):
        rec.i8(x + 4, r.randint(0, 3))
        rec.i8(x + 0x4ac, r.randint(0, 3))
    rec.i16(p + 0x860, pick([0, 1, -1, 50, r.randint(-300, 300)]))
    rec.i32(p + 0xb4, pick([r.randint(0, 1000000), 740000, 749999, 750000, 760000, r.randint(-100000, 1200000)]))
    rec.i32(p + 0xa8c, pick([6500, 6499, r.randint(0, 10000), r.randint(-20000, 20000)]))
    mg = mc.u32(t + 0x444)
    other = pick(w.managers + w.players)
    if r.random() < 0.4:
        rec.i8(p + 0x388, pick([1, 2]))
        for j, (typ, who) in enumerate([(pick([1, 2]), pick([mg, other])), (pick([1, 2]), pick([mg, other]))]):
            e = p + 0x390 + 0x14 * j
            rec.i8(e, typ)
            rec.i8(e + 2, r.randint(-128, 127))
            rec.i32(e + 4, mc.i32(who + 0xc))
    return [(F(0x008fd920), p, [other])]


# -- 008f74d0: the opponent to mark --------------------------------------------------------

MARK_POS = [0x84, 0x88, 0x804, 0x808, 0x204, 0x90, 0xa0, 0x810, 0x820, 0x220, 0x110, 0x410, 0xc0, 0x840,
            0x104, 0x404, 0x208, 0x108, 0x408, 0x210, 0x420, 0x440, 0x240, 0x140, 0x1010, 0x1, 0x201, 0, 0x80, 0x1000]


def mark_flags(r):
    k = r.random()
    if k < 0.75:
        return r.choice(MARK_POS)
    if k < 0.9:
        return r.choice([2, 4, 8, 0x10, 0x20, 0x40, 0x1000]) | r.choice([0x80, 0x100, 0x200, 0x400, 0x800, 0])
    return r.getrandbits(16)


def gen_marker(rec, r):
    w, mc = rec.w, rec.mc
    p = w.call['ecx'] if r.random() < 0.3 else r.choice(w.players)
    pick = r.choice
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    mg = mc.u32(team + 0x444)
    rec.i32(mg + 0x8c4, pick([3, 3, 0, 2]))
    rec.i32(mg + 0x8c8, pick([2, 2, 1, 3]))
    rec.i8(mg + 0x880, pick([0, 0, 1]))
    rec.i16(p + 0x882, mark_flags(r))
    n = mc.u8(opp + 0x528)
    if r.random() < 0.1:
        rec.i8(opp + 0x528, pick([0, 1, n]))
    sparse = r.random() < 0.6
    for j in range(n):
        q = mc.u32(opp + 0x4cc + 4 * j)
        if not q:
            continue
        if not sparse or r.random() < 0.4:
            rec.i16(q + 0x882, mark_flags(r))
        else:
            rec.i16(q + 0x882, pick([1, 0x201, 2, 0x1000, 0]))
        rec.i8(q + 0x8a6, pick([1, 1, 4, 7, 0, 2, 8]))
    k = mc.i32(opp + 0x568)
    squad = [mc.u32(opp + 0x4cc + 4 * j) for j in range(mc.u8(opp + 0x528))]
    squad = [q for q in squad if q]
    if squad and any(mc.u32(opp + 0x534 + 4 * j) == 0 for j in range(max(k, 0))):
        k = min(max(k, 1), 18)
        rec.i32(opp + 0x568, pick([k, k, 0, 1]))
        for j in range(k):
            rec.i32(opp + 0x534 + 4 * j, pick(squad))
    rec.i32(p + 0xaa8, r.getrandbits(32))
    return [(F(0x008f74d0), p, [pick([0, 1, 1, 0x100, r.getrandbits(32)])])]


# -- 0095d880: a fresh start for the squad -------------------------------------------------

def gen_reset_squad(rec, r):
    w, mc = rec.w, rec.mc
    t = w.call['ecx'] if r.random() < 0.5 else r.choice(w.teams)
    L.reseed(rec, r, L.MATCH_RANDOM)
    n = mc.u8(t + 0x528)
    if r.random() < 0.1:
        rec.i8(t + 0x528, r.choice([0, 1, n]))
    for j in range(mc.u8(t + 0x528)):
        q = mc.u32(t + 0x4cc + 4 * j)
        if not q:
            continue
        rec.i32(q + 0x890, r.choice([0, 0, 1, -1, r.getrandbits(32)]))
        rec.i16(q + 0x898, r.getrandbits(16))
        rec.i32(q + 0x89c, r.getrandbits(32))
        rec.i32(q + 0xb8c, r.choice([-1, 0, 5, 15, r.randint(0, 20)]))
        for o in (0x894, 0xac0, 0xaac):
            rec.i32(q + o, r.getrandbits(32))
    rec.i32(t + 0x59c, r.getrandbits(32))
    return [(F(0x0095d880), t, [])]


# -- 008c0880: sort the role slots ---------------------------------------------------------

class SnapQsort(Snap4d):
    """A 4d snapshot with msvcr71.dll mapped (groups_p1m.WorldSort) and the
    exe's qsort import slot pointing at the DLL's qsort, so the original's
    own call to qsort runs the real one."""
    QSORT_IAT = 0x00ab51ec

    def build(self):
        super().build()
        mc = self.mc
        crt = P1M.PE(P1M.MSVCR)
        img = crt.image()
        mc.uc.mem_map(crt.image_base, P1M.align(len(img)))
        mc.uc.mem_write(crt.image_base, bytes(img))
        mc.write(self.QSORT_IAT, P1M.QSORT.to_bytes(4, 'little'))


def snap_qsort(fn415, k):
    return type(f'SnapQsort_{fn415:08x}_{k}', (SnapQsort,), {'FN': fn415, 'K': k})


def gen_sort_slots(rec, r):
    t = tactics_of(rec, r)
    shake_slots(rec, r, t)
    mc = rec.mc
    k = r.random()
    for i in range(11):
        e = t + 0x30 + 0x52 * i
        if k < 0.5 and r.random() < 0.7:
            # equal keys (equal lines and sides, or unknown sides) in many slots
            rec.i16(e + 0x34, r.choice([0x10, 0x90, 0x810, 0x1010, 0x210, 0x20, 0x220]))
        elif k < 0.7:
            rec.i16(e + 0x34, r.getrandbits(16))
        if r.random() < 0.5:
            rec.put(e + 4, bytes(r.getrandbits(8) for _ in range(0x30)))
        if r.random() < 0.5:
            # the bytes the assignment leaves alone: +0..+3 and the pad byte +0x51
            rec.put(e, bytes(r.getrandbits(8) for _ in range(4)))
            rec.i8(e + 0x51, r.getrandbits(8))
    if r.random() < 0.15:
        src = t + 0x30 + 0x52 * r.randint(0, 10)
        dst = rec.w.buf + 0x100
        return [(F(0x008bc720), dst, [src])]
    return [(F(0x008c0880), t, [])]


# -- 00903be0: start a run -----------------------------------------------------------------

def gen_start_run(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    p = w.call['ecx'] if r.random() < 0.4 else r.choice(w.players)
    pick = r.choice
    L.reseed(rec, r, L.MATCH_RANDOM)
    team = mc.u32(p + 0x6c)
    mates = [q for q in w.players if mc.u32(q + 0x6c) == team and q != p]
    others = [q for q in w.players if q != p]
    k = r.random()
    t = pick(mates) if k < 0.4 and mates else 0
    rec.i32(p + 0x998, t)
    rec.i32(p + 0xbcc, pick([44, 45, 46, 59, 60, 61, 74, 75, 76, 90, 100, 109, 110, r.randint(30, 120)]))
    rec.i32(m + 0xa0d98, pick([0, 0, -1, 1, 2, 5, 10, 50, 100, mc.i32(m + 0xa0d98), r.randint(-5, 1000)]))
    if r.random() < 0.7:
        o = pick(others)
        rec.i8(p + 0x9bb, 1)
        rec.i32(p + 0x8b4, o)
        if r.random() < 0.6:
            rec.i32(o + 0x48, mc.i32(p + 0x48) + r.randint(-40, 40))
            rec.i32(o + 0x4c, mc.i32(p + 0x4c) + r.randint(-40, 40))
        if r.random() < 0.2:
            rec.i32(p + 0x998, o)
    else:
        rec.i8(p + 0x9bb, 0)
    if t and r.random() < 0.5:
        rec.i32(t + 0x48, mc.i32(p + 0x48) + pick([r.randint(-60, 60), 29, 30, 31]))
        rec.i32(t + 0x4c, mc.i32(p + 0x4c) + r.randint(-20, 20))
    if r.random() < 0.3:
        list_state(rec, r)
    return [(F(0x00903be0), p, [])]


GROUPS = {
    'm4-p3e-cmp': (P1M.WorldSort, gen_compare, 6.0),
    'm4-p3e-rolecmp': (P1M.WorldSort, gen_role_cmp, 1.0),
    'm4-p3e-tactics': (snap(0x008c1240, 0), gen_tactics, 0.6),
    'm4-p3e-tactics-b': (snap(0x008c1320, 0), gen_tactics, 0.6),
    'm4-p3e-split': (snap(0x008c1240, 0), gen_split, 0.6),
    'm4-p3e-copyrole': (snap(0x008c1240, 0), gen_copy_role, 0.6),
    'm4-p3e-roleflag': (snap(0x008c0340, 0), gen_role_flag, 0.8),
    'm4-p3e-direction': (snap(0x008f7490, 0), gen_direction, 0.5),
    'm4-p3e-stage': (snap(0x008d22c0, 0), gen_flag_stage, 0.5),
    'm4-p3e-list': (snap(0x008f8570, 0), gen_list, 0.8),
    'm4-p3e-blend': (snap(0x009682b0, 0), gen_blend, 0.6),
    'm4-p3e-tie': (snap(0x00966a40, 0), gen_tie, 0.6),
    'm4-p3e-goalneed': (snap(0x009674d0, 0), gen_goal_need, 0.6),
    'm4-p3e-strong': (snap(0x00966a40, 0), gen_count_strong, 0.6),
    'm4-p3e-pathat': (snap(0x008c8340, 0), gen_plan_path_at, 0.4),
    'm4-p3e-pathat-b': (snap(0x008c8340, 7), gen_plan_path_at, 0.3),
    'm4-p3e-event': (L4.ev_snap(0x008eecc0, 0), gen_event_wrap, 0.6),
    'm4-p3e-event-b': (L4.ev_snap(0x008eb510, 20), gen_event_wrap, 0.5),
    'm4-p3e-rating': (snap(0x008f9510, 0), gen_rating, 2.0),
    'm4-p3e-rating-b': (snap(0x008f9510, 6), gen_rating, 1.0),
    'm4-p3e-rating-c': (snap(0x008f9510, 11), gen_rating, 1.0),
    'm4-p3e-rating-mgr': (snap(0x008f9510, 3), gen_rating_mgr, 1.5),
    'm4-p3e-rating-sum': (snap(0x008f9510, 9), gen_rating_sum, 1.0),
    'm4-p3e-rating-view': (snap(0x008f9510, 2), gen_rating_view, 1.0),
    'm4-p3e-chase': (snap(0x00909040, 0), gen_may_chase, 1.0),
    'm4-p3e-chase-b': (snap(0x00909040, 17), gen_may_chase, 1.0),
    'm4-p3e-chase-c': (snap(0x00909040, 33), gen_may_chase, 1.0),
    'm4-p3e-string': (snap(0x0096cb00, 0), gen_string, 2.0),
    'm4-p3e-string-b': (snap(0x0096af40, 3), gen_string, 1.0),
    'm4-p3e-hurt': (snap(0x008fd920, 0), gen_play_on_hurt, 1.5),
    'm4-p3e-hurt-b': (snap(0x008fd920, 7), gen_play_on_hurt, 1.0),
    'm4-p3e-marker': (snap(0x008f74d0, 0), gen_marker, 2.0),
    'm4-p3e-marker-b': (snap(0x008f74d0, 8), gen_marker, 1.0),
    'm4-p3e-slot': (snap(0x008c1240, 0), gen_slot, 1.0),
    'm4-p3e-slot-b': (snap(0x008c1320, 0), gen_slot, 1.0),
    'm4-p3e-sortslots': (snap_qsort(0x008c1240, 0), gen_sort_slots, 1.0),
    'm4-p3e-sortslots-b': (snap_qsort(0x008c1320, 0), gen_sort_slots, 1.0),
    'm4-p3e-run': (snap(0x00903be0, 0), gen_start_run, 1.0),
    'm4-p3e-run-b': (snap(0x00903be0, 14), gen_start_run, 1.0),
    'm4-p3e-run-c': (snap(0x00903be0, 27), gen_start_run, 1.0),
    'm4-p3e-reset': (snap(0x0095d880, 0), gen_reset_squad, 1.0),
    'm4-p3e-reset-b': (snap(0x0095d880, 9), gen_reset_squad, 1.0),
}


# -- real call samples -> fixtures -----------------------------------------------------

PADDED = {'008c8340'}


def write_real(fns):
    """Replay the 4d / M5 samples of fns (4.1.5) in the original; file the
    ones that reproduce as m4-p3e-real-<fn>-<world>.json."""
    import check_samples
    from check_samples import Checker, world
    want = {f'{f:08x}' for f in fns}
    ck = Checker()
    stats = collections.defaultdict(lambda: [0, 0, None])
    out = collections.defaultdict(list)
    files = sorted(glob.glob(os.path.join(SAMPLES, '4d', '*.json')) + glob.glob(os.path.join(SAMPLES, 'M5', '*.json')))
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
                c['calls'] = [dict(c['calls'][0], ret=oracle_lib.ret_value(RETURNS[P3E[int(fn, 16)]], c['eax']))]
                if fn in PADDED:                # history records (groups_p2l.mask_padding)
                    L.mask_padding(ck.machine(w, doc['world_ref']), c, [c['calls'][0]['ecx']])
                out[(fn, doc['world_ref'])].append(c)
            else:
                st[1] += 1
                st[2] = st[2] or f'{os.path.basename(f)}: {why}'
    for (fn, ref), cases in out.items():
        wname = os.path.basename(ref)[:-5]
        group = f'm4-p3e-real-{fn}-{wname}'
        doc = {'format': 2, 'exe': '4.1.5', 'group': group, 'world_ref': f'match-samples/{ref}', 'cases': cases}
        with open(os.path.join(oracle_lib.OUT, group + '.json'), 'w') as fh:
            json.dump(doc, fh, separators=(',', ':'))
    for fn in sorted(want):
        ok, bad, why = stats[fn]
        print(f'{fn}: {ok} reproduce, {bad} do not' + (f' (first: {why})' if why else ''))


def cover(fn415, size, groups, n):
    """Conditional-branch coverage of one function (4.1.5 entry, size) over
    the groups (n cases each, the generators' own seeds), as a union."""
    import random
    from unicorn import UC_HOOK_CODE
    from oracle_lib import Recorder, TargetMachine
    jumps = L.branches(fn415, size)
    seen = set()
    for group in groups:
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
            rec.run(gen(rec, r))
    total = 2 * len(jumps)
    hit = sum(1 for a, (t, ft) in jumps.items() for d in (t, ft) if (a, d) in seen)
    missing = [f'{a:08x}{"T" if d == t else "F"}' for a, (t, ft) in sorted(jumps.items())
               for d in (t, ft) if (a, d) not in seen]
    print(f'{fn415:08x}: branch directions {hit}/{total}' + (f'; not taken: {" ".join(missing)}' if missing else ''))


def main(argv):
    oracle_lib.set_target('4.1.5')
    oracle_lib._MAP.update({f: f for f in NEW_415})
    if argv[:1] == ['samples']:
        write_real([int(a, 16) for a in argv[1:]] or list(P3E))
    elif argv[:1] == ['cover']:
        groups = [g for g in argv[3].split(',') if g]
        n = int(argv[4]) if len(argv) > 4 else 500
        cover(int(argv[1], 16), int(argv[2], 0), groups, n)
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
