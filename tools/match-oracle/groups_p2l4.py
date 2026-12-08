"""P2-L4 fixture groups: the rest of batch 4a on cm0304.exe 4.1.5 (the
commentary event list, the large 4a functions and the small ones that were
blocked on them).

Worlds are real match states (call samples of copy/fixtures/match-samples/4a,
as in groups_p2l.py). Cases change the fields the functions branch on and
reseed the RANDOMs.

The match-event table. The engine asks a game list object at 0x00eecb9c
(vtable +0x24: get(index), one record per event code - 0x1f40) for an
event's variant count (short +0x10), weight total (int +0x14), variant
weights (a list object at +8, get(k) -> pointer to a short) and two
follow-up lists (+0x1c, +0x28; a short at +4 of each). In a real match the
list holds the game's events.cfg; the archive replays use a stand-in that
answers 1 variant and no follow-ups for every code. These worlds put a
small x86 stand-in there instead, whose records the cases fill:
  list +0 vtable (slot 9: mov eax,[esp+4]; mov edx,[ecx+4]; mov eax,[edx+eax*4]; ret 4)
       +4 pointer array, one record per index, +8 count
  record (0x80 bytes) +8 variant list (vtable slot 9: lea eax,[ecx+2*k+0x30]),
       so weight k is the short at record +0x38 + 2k; +0x10 count; +0x14
       total; +0x1c -> record +0x2c and +0x28 -> record +0x30, so the
       follow-up shorts are at record +0x30 and +0x34.
The JS side reads the same records (src/test/ports-p2l4.js eventTable).

  groups_p2l4.py samples [fn ...]     real samples of these functions -> fixtures
  groups_p2l4.py cover <group>[,<group>] [n] [fn ...]   branch coverage (union over the groups)

Functions are named by 4.1.0 address (oracle_lib.A maps them).
"""
import collections
import glob
import json
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p2l as L                                # noqa: E402
from groups_p2l import snap, reseed, scripted_draws, boundary_draws, COMMENTARY_RANDOM, MATCH_RANDOM  # noqa: E402

EVENTS = 0x00eecb9c
N_EVENTS = 0x2d8
REC = 0x80
COMM = 0x5eec

# 4.1.5 -> 4.1.0
P2L4 = {
    0x008eb510: 0x008e0c70,
    0x008eecc0: 0x008e4420,
    0x008ef170: 0x008e48d0,
    0x0095e260: 0x00951f30,
    0x008fe7c0: 0x008f4010,
    0x008fe830: 0x008f4080,
    0x00961390: 0x00955030,
    0x009058d0: 0x008faef0,
    0x0090c6f0: 0x00901770,
    0x008d3f90: 0x008c98d0,
}

RETURNS = dict(L.RETURNS)
RETURNS.update({
    0x008e0c70: 'i16',
    0x008e4420: 'u8',
    0x008e48d0: 'u8',
    0x00951f30: 'u8',
    0x008f4010: 'u8',
    0x008f4080: 'u8',
    0x00955030: None,
    0x008faef0: None,
    0x00901770: None,
    0x008c98d0: None,
})

STUB_LIST = bytes.fromhex('8b442404' '8b5104' '8b0482' 'c20400')
STUB_VARIANTS = bytes.fromhex('8b442404' '8d444130' 'c20400')


class EventWorld(L.WorldSnap):
    """A real match state with the event-table stand-in above."""

    def find_match(self, case):
        mc, ecx = self.mc, case['calls'][0]['ecx']
        for m in (ecx - COMM, mc.u32(ecx + 0x3b4e4) if ecx else 0, mc.u32(ecx + 0x62c) if ecx else 0):
            try:
                if mc.u32(mc.u32(m + 0x88) + 0x62c) == m:
                    return m
            except Exception:
                pass
        return super().find_match(case)

    def build(self):
        super().build()
        mc = self.mc
        code = mc.alloc(0x20)
        mc.write(code, STUB_LIST)
        mc.write(code + 0x10, STUB_VARIANTS)
        vt, vt2 = mc.alloc(0x40), mc.alloc(0x40)
        mc.w32(vt + 0x24, code)
        mc.w32(vt2 + 0x24, code + 0x10)
        self.ev_ptrs = mc.alloc(4 * N_EVENTS)
        self.ev_recs = mc.alloc(REC * N_EVENTS)
        for i in range(N_EVENTS):
            rec = self.ev_recs + REC * i
            mc.w32(self.ev_ptrs + 4 * i, rec)
            mc.w32(rec + 8, vt2)
            mc.w16(rec + 0x10, 1)
            mc.w32(rec + 0x14, 10)
            mc.w32(rec + 0x1c, rec + 0x2c)
            mc.w32(rec + 0x28, rec + 0x30)
        mc.w32(EVENTS, vt)
        mc.w32(EVENTS + 4, self.ev_ptrs)
        mc.w32(EVENTS + 8, N_EVENTS)
        self.comm = self.match + COMM
        guard_code_reads(mc)
        self.sides = [[mc.u32(t + 0x4cc + 4 * j) for j in range(mc.u8(t + 0x528))] for t in self.teams]


def guard_code_reads(mc):
    """Stop a case whose original reads the exe's code as data through a
    wild pointer (a made-up person slot): the port's memory has no code
    pages. Jump tables next to the code that reads them are fine."""
    from unicorn import UC_HOOK_MEM_READ
    from unicorn.x86_const import UC_X86_REG_EIP

    def hook(uc, access, addr, size, value, _):
        eip = uc.reg_read(UC_X86_REG_EIP)
        if abs(addr - eip) > 0x1000:
            mc.fault = f'reads code memory {addr:#x} as data from eip {eip:#x}'
            uc.emu_stop()
    mc.uc.hook_add(UC_HOOK_MEM_READ, hook, begin=0x00401000, end=oracle_lib.IMAGE_LO - 1)


def ev_snap(fn415, k):
    return type(f'EvSnap_{fn415:08x}_{k}', (EventWorld,), {'FN': fn415, 'K': k})


def set_event(rec, r, index, follow=0.25):
    """Random table record for an event index."""
    w = rec.w
    if not 0 <= index < N_EVENTS:
        return
    a = w.ev_recs + REC * index
    n = r.choice([1, 1, 0, 2, 3, r.randint(2, 12), r.randint(-3, 30), -1])
    rec.i16(a + 0x10, n)
    ws = [r.choice([0, 1, 2, 5, 10, r.randint(0, 40), r.randint(-5, 5)]) for _ in range(36)]
    for k, x in enumerate(ws):
        rec.i16(a + 0x38 + 2 * k, x)
    tot = sum(ws[:max(n, 0)])
    rec.i32(a + 0x14, r.choice([tot, tot, max(tot, 1), tot + r.randint(-3, 3), r.randint(0, 60), 0, 1]))
    rec.i16(a + 0x30, 0 if r.random() > follow else r.choice([1, 2, -1, 0x100]))
    rec.i16(a + 0x34, 0 if r.random() > follow else r.choice([1, 3, -1]))


# Codes compared in 008eb510: (new code, last code) pairs, either side a
# list or a range.
def R_(lo, hi):
    return list(range(lo, hi + 1))


PLAYS = R_(0x2021, 0x20d0)
FK = [0x1f4b, 0x1f4c, 0x1f4e, 0x1f4f, 0x1f50, 0x1f51, 0x1f52, 0x1f53]
PAIRS = [
    ([0x2000, 0x1fff], [0x1f42, 0x1f70, 0x210e, 0x1ffd, 0x1f62, 0x1f63]),
    (None, [0x1f62]),
    ([0x1fdd, 0x1fde, 0x1fdf], [0x1fc6, 0x1fc7, 0x1fc8, 0x1fc9, 0x1fcc]),
    ([0x220f, 0x2210], [0x21ea, 0x1f43, 0x1f44]),
    ([0x1f82, 0x1f83], [0x1f84, 0x1f85]),
    ([0x201e, 0x201f, 0x2020], [0x1fbf, 0x218c, 0x1fc0, 0x1fc1, 0x1fc2]),
    ([0x21ea], [0x1f5e, 0x1f7d, 0x1f6f, 0x2111, 0x210f, 0x1fe6, 0x1fe7, 0x213e, 0x1f71, 0x1f41, 0x1f62, 0x1f63,
                0x2150, 0x21ea, 0x1f80, 0x2131, 0x2130, 0x1f73, 0x20d0, 0x20b9, 0x20c4] + PLAYS[:8]),
    ([0x1fce, 0x20f9, 0x2212, 0x1fd5, 0x2011, 0x201a, 0x201b, 0x21ef], [0x1f81, 0x1fce, 0x20f9]),
    ([0x1f92], [0x1f6c, 0x1f6e, 0x214f]),
    (PLAYS + [0x1f60, 0x1f5e, 0x1f5f], [0x211d, 0x211e]),
    ([0x1f60, 0x1f5e, 0x1f5f, 0x2020, 0x2021, 0x20d0, 0x20d1], [0x211d, 0x211e]),
    ([0x20d8], [0x20d8]),
    ([0x1f4a], [0x1f4d, 0x1f47, 0x1f40, 0x21ea]),
    (R_(0x1f86, 0x1fbe) + [0x1f5f], [0x1f7e, 0x1f40, 0x2113]),
    ([0x1f43, 0x1f44], [0x1f43, 0x1f44, 0x1f47, 0x216e]),
    ([0x1f9d], [0x1f69, 0x1f43, 0x212c, 0x1f40]),
    ([0x2116, 0x2117, 0x2118], PLAYS + [0x1f40]),
    ([0x21ea, 0x213e, 0x1f60, 0x1f5f], PLAYS),
    ([0x1f41], [0x213e]),
    ([0x1f62, 0x2150, 0x1f63], [0x2113, 0x2021]),
    ([0x212c, 0x1f45, 0x20de], [0x1f47]),
    ([0x1f6f], [0x1f5d, 0x1f60]),
    ([0x1f70], [0x21ea, 0x2021, 0x215a, 0x215b, 0x215c, 0x215d, 0x215e, 0x215f] + PLAYS[:4]),
    ([0x1f75], [0x1f84, 0x1f85, 0x213e, 0x1f71, 0x1f72, 0x2150]),
    ([0x1f60, 0x1f5f], [0x2148, 0x214a, 0x214c]),
    (PLAYS + [0x1f47], PLAYS),
    ([8000], [0x1f55]),
    (R_(0x2074, 0x20d1), [0x2113]),
    ([0x1f76], [0x1f70]),
    (FK, FK),
    ([0x1f47], [0x1f73, 0x20b9, 0x20c4, 0x20d0, 0x1f80]),
    ([0x21f6], [0x21e5, 0x21e6]),
]
# codes 008eecc0 treats apart, codes 008ea330 varies, and the goal / end-of-half codes
SPECIAL = [0x1fd4, 0x2002, 0x2003, 0x2004, 0x2001, 0x2005, 0x20f1, 0x20f2, 0x20f3, 0x20f0, 0x20f4]
VARIED = [0x1f41, 0x1f42, 0x1f44, 0x1f48, 0x1f49, 0x1f4a, 0x1f4b, 0x1f86, 0x1fa2, 0x1fe6, 0x1fee, 0x205a,
          0x2150, 0x216f, 0x1f8b, 0x1fa5, 0x1fbf, 0x211f, 0x2112]
GOALS = [0x2153, 0x21f6, 0x21f7]


# one entry per listed last code (ranges stay one entry)
PAIRS = [(news, [o]) for news, olds in PAIRS for o in (olds if len(olds) < 30 else [None])] + \
    [(news, olds) for news, olds in PAIRS if len(olds) >= 30]
PAIRS = [(n, o) for n, o in PAIRS if o != [None]]


def pick_pair(r):
    k = r.random()
    if k < 0.8:
        news, olds = r.choice(PAIRS)
        new = r.choice(news) if news else r.randint(0x1f40, 0x2217)
        return new, r.choice(olds)
    if k < 0.87:
        # a listed last code with any new code
        return r.randint(0x1f40, 0x2217), r.choice(r.choice(PAIRS)[1])
    if k < 0.94:
        # a listed new code after any last code
        news = r.choice(PAIRS)[0]
        return (r.choice(news) if news else r.randint(0x1f40, 0x2217)), r.randint(0x1f40, 0x2217)
    return r.randint(0x1f40, 0x2217), r.randint(0x1f40, 0x2217)


def people(r, w):
    """(slot, side) of a real player, or none."""
    k = r.random()
    if k < 0.8:
        side = r.randint(0, 1)
        n = len(w.sides[side])
        return (r.randrange(n) if n else -1), side
    if k < 0.9:
        return -1, r.choice([0, 1, -1])
    return r.choice([-1, 0, 1]), -1


def write_record(rec, r, a, code, w, like=None):
    """An event record at a: code, a real person (or the one of `like`), times."""
    mc = rec.mc
    m = w.match
    rec.i16(a, code)
    rec.i16(a + 2, r.randint(0, 5))
    now = mc.i32(m + 0xb0)
    rec.i32(a + 4, r.choice([now - r.randint(0, 20), now - r.randint(0, 9), now - 8, now - 7, now - 16, now - 15,
                             r.randint(0, 9000)]))
    rec.i32(a + 8, r.choice([mc.i32(m + 0xac) - r.randint(0, 5), r.randint(0, 9000)]))
    if like is not None and r.random() < 0.6:
        for o in range(0xc, 0x10):
            rec.i8(a + o, mc.u8(like + o))
        if r.random() < 0.3:
            rec.i8(a + 0xd, mc.u8(like + 0xd) ^ 1)
    else:
        slot, side = people(r, w)
        rec.i8(a + 0xc, slot)
        rec.i8(a + 0xd, side)
        slot2, side2 = people(r, w)
        rec.i8(a + 0xe, slot2)
        rec.i8(a + 0xf, side2)
    rec.i32(a + 0x10, r.choice([0, r.randint(1, 20), r.randint(0, 25), 21, 22, r.randint(-5, 200)]))
    rec.i8(a + 0x14, r.randint(0, 255))


def match_fields(rec, r):
    """The MATCH fields the event list reads."""
    w, m, mc = rec.w, rec.w.match, rec.mc
    fl = mc.u32(m + 0x6c8)
    k = r.random()
    if k < 0.6:
        fl |= 0x20000
    elif k < 0.75:
        fl &= ~0x20000
    if r.random() < 0.3:
        fl ^= 1
    rec.i32(m + 0x6c8, fl)
    now = mc.i32(m + 0xb0)
    rec.i32(m + 0xb0, r.choice([now, now, r.randint(0, 9000), r.randint(0, 5)]))
    for f in (0xa4, 0xbc, 0xac):
        rec.i32(m + f, r.choice([mc.i32(m + f), r.randint(0, 9000), mc.i32(m + 0xb0) + r.randint(-5, 5)]))
    plen = mc.i32(mc.u32(m + 0x7c) + 8)
    rec.i32(m + 0x6d4, r.choice([r.randint(0, plen), 199, 200, plen - 200, plen - 199, plen - 201, r.randint(0, 150),
                                 r.randint(plen - 150, plen)]))
    st = mc.u32(m + 0x7c)
    rec.i8(st + 0x1c, r.choice([0, 0, 1]))                  # varying on (0) / off
    rec.i16(st + 0x1e, r.choice([0, r.getrandbits(16), 2, 8, 10, 0x20, 1]))
    rec.i8(m + 0x58, r.choice([0, 1, 2, 4, 7]))
    rec.i8(m + 0x41da8, r.choice([1, 1, 1, 0]))
    ball = mc.u32(m + 0x68)
    rec.i32(ball + 0x24, r.randint(-20, 1400))
    rec.i32(m + 0x130, r.randint(-20, 1070))
    for side in (0, 1):
        for p in w.sides[side]:
            if r.random() < 0.3:
                rec.i8(p + 0xaa7, r.choice([0, 0, 1]))
                rec.i32(p + 0xbb8, r.choice([r.randint(1, 20), 21, 22, 23, r.randint(15, 30)]))
                rec.i32(p + 0x348, r.choice([r.randint(1, 20), 21, 22, 23, r.randint(15, 30)]))
                rec.i32(p + 0x48, r.randint(-10, 690))
                rec.i32(p + 0x4c, r.choice([r.randint(-10, 1060), r.randint(0, 200), r.randint(850, 1050)]))


def list_state(rec, r, new_code=None):
    """The event list: count and the last records."""
    w, mc = rec.w, rec.mc
    t = w.comm
    n0 = mc.i16(t + 0x3a980)
    n = r.choice([n0, n0, r.randint(1, 6), 1, 2, 0, r.randint(1, 400)])
    rec.i16(t + 0x3a980, n)
    prev = None
    for i in range(max(n - 3, 0), n):
        code = r.choice([r.randint(0x1f40, 0x2217), pick_pair(r)[1]])
        a = t + 0x18 * i
        write_record(rec, r, a, code, w)
        prev = a
    return n, prev


def tables_for(rec, r, codes):
    for c in codes:
        set_event(rec, r, c - 0x1f40)


def line_ready(rec, r, p, lines):
    """Make 008fdcb0 likely to allow the lines for player p: a high
    rating, a recent 'V' entry of a fitting kind, form figures, the lines
    not used yet for his side."""
    mc, m = rec.mc, rec.w.match
    rec.i32(p + 0xa8c, r.choice([9500, 9999, 9000, 7000, 0x26ac, 0x2328, 0]))
    rec.i8(p + 0x388, r.choice([0, 0, 1]))
    for i in range(2):
        rec.i8(p + 0x390 + 20 * i, r.choice([0x56, 0x56, 0]))
        rec.i8(p + 0x393 + 20 * i, r.choice([0x1b, 2, 5, 7, 9, 6]))
    rec.i16(p + 0x870, r.choice([0x5a, 0x59, 100, 0]))
    for o in (0xb74, 0xb78, 0xb7c, 0xb80):
        rec.i32(p + o, r.choice([0, 8, 15, 20, r.randint(0, 30)]))
    side = mc.i8(p + 0x74)
    if side in (0, 1):
        for ln in lines:
            if r.random() < 0.8:
                rec.i8(m + 0x2d8 * side + ln + 0x3fee5, 0)


# 008eb510 (4.1.0 008e0c70): combine a new record with the last one.

def gen_combine(rec, r):
    w, mc = rec.w, rec.mc
    t = w.comm
    out = reseed(rec, r, COMMENTARY_RANDOM) if r.random() < 0.7 else scripted_draws(rec, r, COMMENTARY_RANDOM, 12, 0.5)
    match_fields(rec, r)
    n = r.choice([1, 2, 3, mc.i16(t + 0x3a980), r.randint(1, 300)])
    rec.i16(t + 0x3a980, n)
    q = t + 0x18 * (n - 1)
    new, old = pick_pair(r)
    write_record(rec, r, q, old, w)
    p = w.cells
    write_record(rec, r, p, new, w, like=q)
    if r.random() < 0.3:
        # a merge: same player, close ticks, main codes
        mains = [0x1f40, 0x1f43, 0x1f45, 0x1f48, 0x1f4f, 0x1f55, 0x20d1, 0x20de, 0x2133, 0x213f, 0x2152, 0x2158,
                 0x215a, 0x2162, 0x2169, 0x2173, 0x217d, 0x219b]
        rec.i16(p, r.choice(mains + [new]))
        rec.i16(q, r.choice(mains + [old]))
        for o in (0xc, 0xd):
            rec.i8(p + o, mc.u8(q + o))
        rec.i32(p + 4, mc.i32(q + 4) + r.choice([0, 1, 7, 8, 9, -3, -100]))
    if r.random() < 0.3:
        # the second pair of the last record names the new one's player
        rec.i8(q + 0xe, mc.u8(p + 0xc))
        rec.i8(q + 0xf, mc.u8(p + 0xd))
    if r.random() < 0.2:
        # only the slot of the second pair matches
        rec.i8(q + 0xe, mc.u8(p + 0xc))
        rec.i8(q + 0xf, mc.u8(p + 0xd) ^ r.choice([1, 0xff]))
    if r.random() < 0.2:
        # crossed pairs: the new one's second is the last one's first
        rec.i8(p + 0xe, mc.u8(q + 0xc))
        if r.random() < 0.5:
            rec.i8(q + 0xe, mc.u8(p + 0xc))
    if r.random() < 0.1:
        rec.i8(q + 0xe, 0xff)
    if mc.i16(p) == 0x1f4a and mc.i8(p + 0xc) >= 0 and mc.i8(p + 0xd) in (0, 1):
        # the long-shot figures of the new record's player
        now = mc.i32(w.match + 0xb0)
        if r.random() < 0.5:
            rec.i32(w.match + 0xb0, now + (mc.i8(p + 0xc) - now) % 3)
        side = w.sides[mc.i8(p + 0xd)]
        if mc.i8(p + 0xc) < len(side):
            pl = side[mc.i8(p + 0xc)]
            a_ = r.choice([21, 22, 23, r.randint(10, 40)])
            rec.i32(pl + 0xbb8, a_)
            n6 = mc.i32(w.match + 0xb0) % 6
            rec.i32(pl + 0x348, r.choice([21, 22, n6 + a_ - 3, n6 + a_ - 4, n6 + a_ - 2, r.randint(10, 40)]))
    if r.random() < 0.15:
        # a play code, then a clearance-like code by the other side: the
        # last player near the box the ball is in, the new one in his far box
        rec.i16(q, r.choice(PLAYS))
        rec.i16(p, r.choice([0x21ea, 0x213e, 0x1f60, 0x1f5f]))
        sq, sp = r.randint(0, 1), None
        sp = 1 - sq
        if w.sides[sq] and w.sides[sp]:
            jq, jp = r.randrange(len(w.sides[sq])), r.randrange(len(w.sides[sp]))
            for a, (j, sd) in ((q, (jq, sq)), (p, (jp, sp))):
                rec.i8(a + 0xc, j)
                rec.i8(a + 0xd, sd)
            pq, pp = w.sides[sq][jq], w.sides[sp][jp]
            plen = mc.i32(w.match + 0x130) * 0 + mc.i32(pq + 0x78)
            rec.i32(mc.u32(w.match + 0x68) + 0x24, 2 * (mc.i32(pq + 0x80) + r.randint(-200, 200)) + r.randint(0, 1))
            rec.i32(w.match + 0x130, r.choice([r.randint(0, 175), r.randint(plen - 175, plen)]))
            rec.i32(pp + 0x48, mc.i32(pp + 0x80) + r.randint(-215, 215))
            rec.i32(pp + 0x4c, r.choice([r.randint(0, 175), r.randint(plen - 175, plen)]))
    tables_for(rec, r, [0x219b, 0x219c, 0x220d])
    call = (0x008e0c70, t, [p, r.choice([0, 0, 0, 1, 0x100])])
    if r.random() < 0.4:
        boundary_draws(rec, r, call, 2, at=COMMENTARY_RANDOM)
    return out + [call]


# 008eecc0 (4.1.0 008e4420): add an event.

def gen_add(rec, r, kind='add'):
    w, mc = rec.w, rec.mc
    t = w.comm
    out = reseed(rec, r, COMMENTARY_RANDOM) if r.random() < 0.7 else scripted_draws(rec, r, COMMENTARY_RANDOM, 12, 0.5)
    match_fields(rec, r)
    n, q = list_state(rec, r)
    k = r.random()
    if k < 0.45:
        new, old = pick_pair(r)
        if q is not None:
            rec.i16(q, old)
    elif k < 0.6:
        new = r.choice(SPECIAL)
    elif k < 0.75:
        new = r.choice(GOALS)
    elif k < 0.9:
        new = r.choice(VARIED)
    else:
        new = r.choice([r.randint(0x1f40, 0x2217), r.randint(0, 0xffff)])
    slot, side = people(r, w)
    slot2, side2 = people(r, w)
    if q is not None and r.random() < 0.4:
        slot, side = mc.i8(q + 0xc), mc.i8(q + 0xd)
    if q is not None and r.random() < 0.15:
        rec.i16(q, new)                         # the same event again
    tick = r.choice([-1, -1, -1, mc.i32(w.match + 0xb0), r.randint(0, 9000)])
    time = r.choice([-1, mc.i32(w.match + 0xac), r.randint(0, 9000)])
    codes = [new, 0x219f, 0x21a0, 0x219b, 0x219c, 0x220d] + [r.randint(0x1f40, 0x2217) for _ in range(3)]
    if q is not None:
        codes.append(mc.i16(q))
        if n >= 2:
            codes.append(mc.i16(q - 0x18))
    for c in VARIED + list(range(0x2140, 0x2180)) + [0x6bb1 - 1]:
        if r.random() < 0.05:
            codes.append(c)
    tables_for(rec, r, codes)
    if new in GOALS or r.random() < 0.1:
        # the commentator: the side's player whose slot is the side byte
        for sd in (0, 1):
            for j in (0, 1):
                if j < len(w.sides[sd]) and r.random() < 0.7:
                    line_ready(rec, r, w.sides[sd][j], [0x219f, 0x21a0])
    args = [new, slot, side, slot2, side2, r.choice([0, r.randint(1, 20), r.randint(-5, 100)]),
            r.randint(0, 255), r.choice([0, 0, 0, 1, 0x100]), tick, time]
    call = (0x008e4420, t, args)
    if r.random() < 0.4:
        boundary_draws(rec, r, call, 2, at=COMMENTARY_RANDOM)
    return out + [call]


# 008ef170 (4.1.0 008e48d0): replace the last record.

def gen_replace(rec, r):
    w, mc = rec.w, rec.mc
    t = w.comm
    out = reseed(rec, r, COMMENTARY_RANDOM)
    match_fields(rec, r)
    n, q = list_state(rec, r)
    if n < 1:
        rec.i16(t + 0x3a980, 1)
        q = t
        write_record(rec, r, q, pick_pair(r)[1], w)
    p = w.cells
    write_record(rec, r, p, r.randint(0x1f40, 0x2217), w, like=q)
    code = r.choice([pick_pair(r)[0], r.randint(0x1f40, 0x2217), 0x2140, 0x213f, 0x21ea])
    codes = [code, mc.i16(q), 0x219f, 0x21a0]
    if n >= 2:
        codes.append(mc.i16(q - 0x18))
    for c in codes:
        set_event(rec, r, c - 0x1f40, follow=0.6)
    return out + [(0x008e48d0, t, [code, p])]


# 0095e260 / 008fe7c0 / 008fe830: the team and player wrappers.

def gen_wrappers(rec, r):
    w, mc = rec.w, rec.mc
    calls = gen_add(rec, r)
    fn, t, args = calls[-1]
    code, v, e = args[0], args[5], args[6]
    k = r.random()
    if k < 0.3:
        team = r.choice(w.teams)
        return calls[:-1] + [(0x00951f30, team, [code, v, e])]
    p = r.choice(w.sides[0] + w.sides[1])
    if k < 0.6:
        return calls[:-1] + [(0x008f4010, p, [code, v, e])]
    o = r.choice([0, 0] + w.sides[0] + w.sides[1])
    return calls[:-1] + [(0x008f4080, p, [code, o, v, e])]


# 00961390 (4.1.0 00955030): the "pressing" line of a team.

def gen_pressing(rec, r):
    w, m, mc = rec.w, rec.w.match, rec.mc
    calls = gen_add(rec, r)
    team = r.choice(w.teams)
    other = w.teams[1] if team == w.teams[0] else w.teams[0]
    rec.i8(m + 0x41da8, r.choice([1, 1, 1, 1, 0]))
    now = mc.i32(m + 0xb0)
    if now < 0x400 or r.random() < 0.3:
        now = r.randint(0x3c0, 9000)
        rec.i32(m + 0xb0, now)
    rec.i32(m + 0xfc, r.choice([now - 0x3c0, now - 0x3c1, now - 0x3bf, r.randint(0, now), now]))
    k = r.randint(7, 11)
    rec.i32(team + 0x584, r.choice([k * r.randint(0, 40), r.randint(0, 400), 0, r.randint(-50, 50)]))
    rec.i32(team + 0x580, r.choice([r.randint(0, 4000), r.randint(600, 1400), 700, 701, r.randint(2000, 3500)]))
    rec.i32(other + 0x588, r.choice([r.randint(0, now), now - r.randint(0, 200), now + r.randint(0, 50)]))
    rec.i32(m + 0x5ebc, r.choice(w.teams))
    ball = mc.u32(m + 0x68)
    plen = mc.i32(ball + 0x20)
    rec.i32(m + 0x6d4, r.choice([r.randint(0, 299), 299, 300, plen - 300, plen - 301, plen - 299,
                                 r.randint(plen - 300, plen), r.randint(0, plen)]))
    call = (0x00955030, team, [r.choice([0, 1, 1, 0x100])])
    if r.random() < 0.5:
        boundary_draws(rec, r, call, 2, at=COMMENTARY_RANDOM)
    return calls[:-1] + [call]


# 009058d0 (4.1.0 008faef0): the commentary on a shot.

def gen_shot(rec, r):
    w, m, mc = rec.w, rec.w.match, rec.mc
    calls = gen_add(rec, r)
    fn, team, args = L.gen_chance(rec, r)[-1]
    side = 0 if team == w.teams[0] else 1
    p = r.choice(w.sides[side]) if w.sides[side] else w.call['ecx']
    rec.i32(m + 0x1a0, r.choice([0x130, 0x131, 0x132, 0x133, 0x134, 0x135, 0x136, 0x136, 0x136, 0x137, 0x138,
                                 0x139, 0x13a, 0x13b, 0x12f, 0x13c, r.choice(L.KINDS_1A0)]))
    rec.i32(m + 0x1b0, r.choice([r.randint(0, 400), r.randint(0, 250), 99, 100, 0xb3, 0xb4, 0xb5, 0xb6,
                                 r.randint(-20, 1200)]))
    rec.i32(m + 0x1b8, r.choice([r.randint(-50, 200), r.randint(0, 100), 0, 1, 2]))
    rec.i8(mc.u32(p + 0xc60) + 0xe, r.choice([2, 2, 0, 1, 3]))
    for f in (0xa0f80, 0xa0f74):
        rec.i32(m + f, r.choice([r.randint(-100, 300), mc.i32(m + f)]))
    rec.i8(m + 0x41da8, r.choice([1, 1, 1, 0]))
    if r.random() < 0.25:
        rec.i32(team + 0x580, r.randint(5000, 40000))       # a big chance
    if r.random() < 0.5:
        line_ready(rec, r, p, [0x21fd, 0x201c, 0x201e, 0x201f, 0x2020])
    pl = mc.u32(m + 0x42674)
    if pl and r.random() < 0.5:
        line_ready(rec, r, pl, [0x21fd, 0x201c])
    return calls[:-1] + [(0x008faef0, p, [r.choice([0, 1, 0x100])])]


# 0090c6f0 (4.1.0 00901770): a speculative shot.

def team_shape(rec, r, team, line, up, n=None):
    """Put some players of `team` near the line y (ahead of it when up)."""
    mc = rec.mc
    ps = [mc.u32(team + 0x4cc + 4 * j) for j in range(mc.u8(team + 0x528))]
    for q in ps:
        if r.random() < 0.6:
            d = r.choice([r.randint(-80, 80), r.randint(-20, 20), r.randint(-300, 300)])
            rec.i32(q + 0x4c, line + d)
            rec.i32(q + 0x48, r.randint(0, 680))
        rec.i8(q + 0x8a6, 1 if r.random() < 0.9 else r.choice([0, 2]))
        rec.i8(q + 0x9c1, r.choice([0, 1]))
    return ps


def gen_spec_shot(rec, r):
    w, m, mc = rec.w, rec.w.match, rec.mc
    out = reseed(rec, r, MATCH_RANDOM) if r.random() < 0.7 else scripted_draws(rec, r, MATCH_RANDOM, 24, 0.3)
    side = r.randint(0, 1)
    if not w.sides[side]:
        side = 1 - side
    p = r.choice(w.sides[side])
    team = w.teams[side]
    other = w.teams[1 - side]
    rec.i32(m + 0x6dc, r.choice([r.randint(0, 200), r.randint(0, 60), 0, 20, 21, r.randint(-50, 400)]))
    rec.i16(p + 0x50, r.randint(0, 359))
    up = r.randint(0, 1)
    rec.i8(p + 0x5b, up)
    L_ = mc.i32(p + 0x78)
    gy = L_ if up else 0
    rec.i32(p + 0x48, r.choice([r.randint(0, 680), mc.i32(p + 0x80) + r.randint(-60, 60)]))
    rec.i32(p + 0x4c, r.choice([gy + r.randint(-150, 150), r.randint(0, L_), gy + r.choice([-121, -120, -119, 119, 120, 121])]))
    ball = mc.u32(m + 0x6c)
    rec.i32(ball + 0x3ef0, r.choice([team, team, other, 0]))
    rec.i8(p + 0x9bb, r.choice([0, 0, 1]))
    rec.i32(m + 0x423f8, r.choice([p, p, p, r.choice(w.players)]))     # the ball holder (none: an error box)
    line = r.choice([r.randint(0, L_), mc.i32(p + 0x4c) + r.randint(-200, 200)])
    rec.i32(m + 0x120, line)
    rec.i32(m + 0x6d4, line + r.randint(-50, 50))
    rec.i32(m + 0x5ebc, team if up else other)
    mates = team_shape(rec, r, team, line + (r.randint(0, 120) if up else -r.randint(0, 120)), up)
    if r.random() < 0.5:
        for q in mates:
            if r.random() < 0.5:
                rec.i32(q + 0x4c, line + (r.randint(1, 299) if up else -r.randint(1, 299)))
    for o in range(0x1a0, 0x1ec, 4):          # the shot record: stale values to overwrite
        if r.random() < 0.7:
            rec.i32(m + o, r.randint(-0x8000, 0x7fffffff))
    rec.i32(m + 0x42680, r.choice([0, 1, r.choice(w.players)]))
    rec.i32(m + 0x42414, r.choice([0, r.choice(w.players)]))
    if r.random() < 0.5:                      # someone just at the 30-yard margin
        for q in mates:
            if r.random() < 0.3:
                d = r.choice([299, 300, 301, r.randint(1, 400)])
                rec.i32(q + 0x4c, line + (d if up else -d))
    if r.random() < 0.15 and mc.i8(p + 0x74) in (0, 1):
        rec.i32(m + (0x108fb - mc.i8(p + 0x74)) * 4, 0)
    call = (0x00901770, p, [])
    if r.random() < 0.5:
        boundary_draws(rec, r, call, 2)
    return out + [call]


# 008d3f90 (4.1.0 008c98d0): the ball runs loose.

def gen_deflect(rec, r):
    w, m, mc = rec.w, rec.w.match, rec.mc
    out = reseed(rec, r, MATCH_RANDOM) if r.random() < 0.7 else scripted_draws(rec, r, MATCH_RANDOM, 40, 0.3)
    ball = mc.u32(m + 0x68)
    L_ = mc.i32(ball + 0x20) or 1050
    p = r.choice([0] * 6 + w.players)
    if p:
        rec.i32(p + 0x48, r.randint(0, 680))
        rec.i32(p + 0x4c, r.randint(0, L_))
        rec.i8(p + 0x5b, r.randint(0, 1))
        rec.i32(p + 0x64, r.choice([0, 0, 1]))
    bx, by = r.randint(0, 680), r.choice([r.randint(0, L_), r.randint(0, 120), L_ - r.randint(0, 120)])
    rec.i32(m + 0x6d0, bx)
    rec.i32(m + 0x6d4, by)
    rec.i32(m + 0x6d8, r.choice([0, 1, r.randint(1, 30), r.randint(1, 200)]))
    rec.i32(m + 0x6dc, r.choice([r.randint(0, 900), r.randint(150, 600), 0, 600, r.randint(-100, 2000)]))
    rec.i16(ball + 0x3eec, r.randint(0, 359))
    rec.i32(m + 0x423f8, r.choice([0, 0, r.choice(w.players)]))
    rec.i32(m + 0x42420, r.choice([0, r.choice(w.players), p]))
    rec.i32(m + 0x42414, r.choice([0, 0, r.choice(w.players), p, mc.u32(m + 0x42420)]))
    rec.i32(m + 0x5ed4, r.choice([0, 1]))
    rec.i32(m + 0x5ec0, r.choice([0, 0, r.choice(w.teams)]))
    rec.i32(m + 0x5ebc, r.choice(w.teams))
    rec.i32(m + 0x42408, r.choice([0, r.choice(w.players)]))
    rec.i8(m + 0x1d8, r.choice([0, 0, 1]))
    rec.i32(m + 0x1a4, r.randint(0, 680))
    rec.i32(m + 0x1a8, r.randint(0, L_))
    rec.i32(m + 0x1b0, r.choice([r.randint(0, 600), r.randint(0, 100)]))
    rec.i32(ball + 0x3ef0, r.choice([0, 0, r.choice(w.teams)]))   # touched before the kick
    ref = mc.u32(m + 0x78)
    if ref and r.random() < 0.2:
        rec.i32(ref + 0x88, 1)
    if p:
        team = mc.u32(p + 0x6c)
        line = r.randint(0, L_)
        rec.i32(m + 0x120, line)
        team_shape(rec, r, team, by + r.randint(-150, 150), mc.u8(p + 0x5b))
        if r.random() < 0.4:                 # standing at the spot
            rec.i32(p + 0x48, bx + r.randint(-40, 40))
            rec.i32(p + 0x4c, by + r.randint(-40, 40))
    args = [p, r.choice([0, 1, 0, 0x100]), r.choice([0, 1, 0x100]), r.choice([0, 0, 0, 1, 3, 0x101])]
    call = (0x008c98d0, m, args)
    if r.random() < 0.5:
        boundary_draws(rec, r, call, 3)
    return out + [call]


GROUPS = {
    'm4-p2l4-combine': (ev_snap(0x008eb510, 0), gen_combine, 4.0),
    'm4-p2l4-combine-b': (ev_snap(0x008eb510, 20), gen_combine, 1.0),
    'm4-p2l4-combine-c': (ev_snap(0x008eb510, 30), gen_combine, 1.0),
    'm4-p2l4-add': (ev_snap(0x008eecc0, 0), gen_add, 3.0),
    'm4-p2l4-add-b': (ev_snap(0x008eecc0, 25), gen_add, 1.0),
    'm4-p2l4-replace': (ev_snap(0x008eecc0, 5), gen_replace, 1.0),
    'm4-p2l4-wrap': (ev_snap(0x008eecc0, 10), gen_wrappers, 1.0),
    'm4-p2l4-pressing': (ev_snap(0x00961390, 0), gen_pressing, 1.0),
    'm4-p2l4-pressing-b': (ev_snap(0x00961390, 20), gen_pressing, 0.5),
    'm4-p2l4-shot': (ev_snap(0x009058d0, 0), gen_shot, 1.5),
    'm4-p2l4-shot-b': (ev_snap(0x009058d0, 8), gen_shot, 0.5),
    'm4-p2l4-spec-shot': (ev_snap(0x00909a90, 0), gen_spec_shot, 1.0),
    'm4-p2l4-spec-shot-b': (ev_snap(0x00909a90, 20), gen_spec_shot, 1.0),
    'm4-p2l4-deflect': (ev_snap(0x008d3f90, 0), gen_deflect, 1.0),
    'm4-p2l4-deflect-b': (ev_snap(0x008d3f90, 8), gen_deflect, 1.0),
}


# -- real call samples -> fixtures ----------------------------------------------

def write_real(fns):
    """Replay the 4a samples of fns (4.1.5 addresses) in the original; file
    the ones that reproduce as m4-p2l4-real-<fn>-<world>.json."""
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
                c['calls'] = [dict(c['calls'][0], ret=oracle_lib.ret_value(RETURNS[P2L4[int(fn, 16)]], c['eax']))]
                out[(fn, doc['world_ref'])].append(c)
            else:
                st[1] += 1
                st[2] = st[2] or f'{os.path.basename(f)}: {why}'
    for (fn, ref), cases in out.items():
        wname = os.path.basename(ref)[:-5]
        group = f'm4-p2l4-real-{fn}-{wname}'
        doc = {'format': 2, 'exe': '4.1.5', 'group': group, 'world_ref': f'match-samples/{ref}', 'cases': cases}
        with open(os.path.join(oracle_lib.OUT, group + '.json'), 'w') as fh:
            json.dump(doc, fh, separators=(',', ':'))
    for fn in sorted(want):
        ok, bad, why = stats[fn]
        print(f'{fn}: {ok} reproduce, {bad} do not' + (f' (first: {why})' if why else ''))


SIZES = {
    0x008eb510: 4877, 0x008eecc0: 1188, 0x008ef170: 239,
    0x0095e260: 90, 0x008fe7c0: 98, 0x008fe830: 164,
    0x00961390: 348, 0x009058d0: 1388,
    0x0090c6f0: 1274, 0x008d3f90: 1776,
}


def cover(groups, n, sizes):
    """Conditional-branch coverage of the functions `sizes` over the groups
    (n cases each, the generators' own seeds), as a union."""
    import random
    from unicorn import UC_HOOK_CODE
    from oracle_lib import Recorder, TargetMachine
    jumps = {}
    for f, size in sizes.items():
        jumps.update(L.branches(f, size))
    seen = set()
    lo, hi = min(sizes), max(f + sz for f, sz in sizes.items())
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
        for _ in range(n):
            case, err = rec.run(gen(rec, r))
            faults += case is None
        print(f'{group}: {n} cases, {faults} faults')
    for f, size in sorted(sizes.items()):
        js = {a: v for a, v in jumps.items() if f <= a < f + size}
        total = 2 * len(js)
        hit = sum(1 for a, (t, ft) in js.items() for d in (t, ft) if (a, d) in seen)
        missing = [f'{a:08x}{"T" if d == t else "F"}' for a, (t, ft) in sorted(js.items())
                   for d in (t, ft) if (a, d) not in seen]
        print(f'{f:08x}: branch directions {hit}/{total}')
        if missing:
            print('  not taken:', ' '.join(missing))


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['samples']:
        write_real([int(a, 16) for a in argv[1:]] or list(P2L4))
    elif argv[:1] == ['cover']:
        # cover <group>[,<group>...] [n] [fn ...]
        groups = [g for g in argv[1].split(',') if g]
        n = int(argv[2]) if len(argv) > 2 else 2000
        fns = [int(a, 16) for a in argv[3:]] or list(SIZES)
        cover(groups, n, {f: SIZES[f] for f in fns})
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
