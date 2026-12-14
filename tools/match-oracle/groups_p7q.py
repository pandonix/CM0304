#!/usr/bin/env python3
"""P7-Q2 fixture cases: the quick-result path (MATCH +8, docs/quick-result.md)
function by function, on cm0304.exe 4.1.5 in Unicorn.

Worlds are the quick kick-off worlds of tools/match-oracle/quick_oracle.py
(copy/quick/<key>/kick.json.gz: a real or composed archive unpacked as the
replay does it, +8 set). Each world is built once in the replay machine
(replay_pkm.Replay, the stand-ins and event table of the whole runs), then
MATCH::start(0, 1) runs; that state is stage "start". The quick driver
008ddcf0 then plays the match; that state is stage "end". A case goes back
to one stage, writes some fields (the case's writes: the generator's
inputs, often placed on the thresholds the code compares, and the draws of
the MATCH RANDOM placed on chosen values), calls one function and records
what it changed (heap to its end, globals, stand-in area) and returned.
src/io/quick-run.js compareCases does the same on the JS port from the kick
world through its own start (and driver for "end").

Functions (4.1.5; this, arguments):
  008ddcf0 quick driver (MATCH)         0095e6c0 team figures (TEAM)
  00960480 pick a player (TEAM; kind, mode, exclude)
  0095ff40 ratings (TEAM)               008fe8e0 .. 00900010 rating parts (PLAYER)
  00960340 / 00960440 record bytes (TEAM)  0095d000 minute effort (TEAM)
  0095cfb0 one keeper line (TEAM)       008d22f0 minute ticks (MATCH; minute)
  0095e5f0 logged draw (TEAM; n)

  groups_p7q.py gen [--n N] [--only GROUP] [--bases K] [--seed S]
      -> copy/quick-fx/<group>.json.gz (exe-derived, not in git)
  groups_p7q.py hunt --in copy/quick-mut/hunt.json --group q7-hunt-N
      -> the inputs tools/match-oracle/quick_hunt.js found for surviving mutants (P7-Q4), run in the original
  groups_p7q.py reads [--per-group N] [--only GROUP]
      -> copy/quick-fx/reads/<group>.json.gz, the bytes the original read per sampled case
      (tools/match-oracle/quick_readcheck.js checks the port's reads against them)
Take the Unicorn lock (copy/locks/unicorn) around a run.
"""
import argparse
import base64
import gzip
import json
import os
import random
import struct
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import oracle_lib                                      # noqa: E402
from machine import ROOT, HEAP                         # noqa: E402
import quick_oracle as QO                              # noqa: E402

OUT = os.path.join(ROOT, 'copy', 'quick-fx')
QUICK_DIR = os.path.join(ROOT, 'copy', 'quick')
START, DRIVER = 0x008e01d0, 0x008ddcf0
RANDOM_BELOW, RANDOM_GET = 0x00982790, 0x00982720
MATCH_RANDOM = 0x427b8
RST = MATCH_RANDOM + 4                                  # the RANDOM's state words; index at +0x9c0

FN = {  # name: (address, return kind)
    'driver': (0x008ddcf0, None), 'strength': (0x0095e6c0, None), 'pick': (0x00960480, 'u32'),
    'rate_team': (0x0095ff40, None), 'passes': (0x008fe8e0, None), 'tackles': (0x008fef20, None),
    'shots': (0x008ff3f0, None), 'crosses': (0x008ff6e0, None), 'fouls': (0x008ffc50, None),
    'offsides': (0x008ffdf0, None), 'chances': (0x00900010, None), 'byte13': (0x00960340, None),
    'byte15': (0x00960440, None), 'effort': (0x0095d000, None), 'keeper_line': (0x0095cfb0, 'u8'),
    'ticks': (0x008d22f0, 'i32'), 'draw': (0x0095e5f0, 'i32'),
}
# shoot-out draws of 008ddcf0 (return addresses): the taker's, the keeper's
SHOOT_TAKER, SHOOT_KEEPER = 0x008df20f, 0x008df236

BASES = ['222-1051', 'Real Madrid-20221230-685', 'parma-new-322', 'Arsenal-3925', 'chelsea-20221231-1896',
         'Brescia-20230101-117', 'new-1-human-away', 'liverpool-714', 'Juventus-18', 'madeli-4', 'new-9',
         'Roma20241012-54']


def P_(r, p):
    return r.random() < p


def near(r, *ks, spread=1):
    return r.choice(ks) + r.randint(-spread, spread)


# -- the base worlds ------------------------------------------------------------------

class Base:
    """One kick-off world in the replay machine, with its two stages."""

    def __init__(self, key):
        import replay_pkm
        self.key = key
        orig = json.load(gzip.open(os.path.join(QUICK_DIR, key, 'orig.json.gz'), 'rt'))
        pkm = os.path.join(ROOT, orig['pkm'])
        self.rp = rp = replay_pkm.Replay(os.path.dirname(pkm), '4.1.5', restore_is_away='auto')
        self.mc = mc = rp.mc
        self.match = m = rp.build(pkm, start=False)
        if m != orig['match']:
            raise RuntimeError(f'{key}: MATCH at {m:#x}, the kick world has {orig["match"]:#x}')
        mc.w8(m + 8, 1)
        mc.call(START, [0, 1], ecx=m)
        self.snaps = {'start': self.snap()}
        mc.call(DRIVER, [], ecx=m, limit=2_000_000_000)
        self.snaps['end'] = self.snap()
        self.teams = [mc.u32(m + 0x88), mc.u32(m + 0x8c)]
        self.lists = []
        for t in self.teams:
            self.lists.append([mc.u32(t + 0x4cc + 4 * k) for k in range(min(mc.u8(t + 0x528), 0x20))])
        self.flags = sorted({mc.u16(p + 0x882) for ps in self.lists for p in ps})
        self.stage = None

    def snap(self):
        s = QO.Snap(self.rp)
        return s

    def restore(self, stage):
        mc, s = self.mc, self.snaps[stage]
        cur = mc.brk
        mc.write(HEAP, s.heap)
        if cur > s.brk:
            mc.write(s.brk, bytes(cur - s.brk))
        mc.brk = s.brk
        mc.sizes = dict(s.sizes)
        mc.write(oracle_lib.IMAGE_LO, s.image)
        import replay_pkm
        cur_sb = self.rp.db.brk
        mc.write(replay_pkm.STANDIN, s.standin)
        if cur_sb > s.sb_brk:
            mc.write(s.sb_brk, bytes(cur_sb - s.sb_brk))
        self.rp.db.brk = s.sb_brk
        self.stage = stage


class Rec:
    """A case being made: the base at a stage, the writes so far."""

    def __init__(self, base, stage):
        self.b = base
        self.mc = base.mc
        self.m = base.match
        self.stage = stage
        self.writes = []
        base.restore(stage)
        self.teams = [self.mc.u32(self.m + 0x88), self.mc.u32(self.m + 0x8c)]
        self.lists = [[self.mc.u32(t + 0x4cc + 4 * k) for k in range(min(self.mc.u8(t + 0x528), 0x20))]
                      for t in self.teams]

    def put(self, a, data):
        self.writes.append([a, data.hex()])
        self.mc.write(a, data)

    def i8(self, a, v): self.put(a, (v & 0xff).to_bytes(1, 'little'))
    def i16(self, a, v): self.put(a, (v & 0xffff).to_bytes(2, 'little'))
    def i32(self, a, v): self.put(a, (v & 0xffffffff).to_bytes(4, 'little'))

    def replay(self):
        """Back to the stage with the writes made so far."""
        self.b.restore(self.stage)
        for a, hx in self.writes:
            self.mc.write(a, bytes.fromhex(hx))


# -- draws ----------------------------------------------------------------------------

def _untemper(y):
    def un_r(v, sh):
        out = v
        for _ in range(32 // sh + 1):
            out = v ^ (out >> sh)
        return out & 0xffffffff

    def un_l(v, sh, mask):
        out = v
        for _ in range(32 // sh + 1):
            out = v ^ ((out << sh) & mask)
        return out & 0xffffffff
    y = un_r(y, 18)
    y = un_l(y, 15, 0xefc60000)
    y = un_l(y, 7, 0x9d2c5680)
    return un_r(y, 11)


def cell_for(v, n, top=False):
    """A tempered value that a draw below n (n > 0) turns into v."""
    lo = -((-v << 31) // n)
    if not top:
        return min(lo, 0x7fffffff)
    hi = (-((-(v + 1) << 31) // n)) - 1 if v + 1 < n else 0x7fffffff
    return min(hi, 0x7fffffff)


def reseed(rec, r):
    rec.i32(rec.m + RST + 0x9c0, r.randint(1, 624))


def far_index(rec, r):
    """The MATCH RANDOM far from a twist, so that the draws of a short call
    can be placed."""
    rec.i32(rec.m + RST + 0x9c0, r.randint(400, 624))


def scripted(rec, r, k=30, zero=0.4):
    st = rec.m + RST
    idx = r.randint(k + 1, 624)
    rec.i32(st + 0x9c0, idx)
    for j in range(k):
        rec.i32(st + 4 * (idx - 1 - j), _untemper(0) if r.random() < zero else r.getrandbits(32))


def probe(rec, call):
    """Run the call without keeping it: its draws on the MATCH RANDOM, as
    [(return address, cell, n)] up to the first twist."""
    from unicorn import UC_HOOK_CODE
    from unicorn.x86_const import UC_X86_REG_ECX, UC_X86_REG_ESP
    mc = rec.mc
    st0 = rec.m + RST
    out, pend, twist = [], [None], [False]

    def below(uc, addr, size, _):
        esp = uc.reg_read(UC_X86_REG_ESP)
        pend[0] = struct.unpack('<I', bytes(uc.mem_read(esp, 4)))[0]

    def get(uc, addr, size, _):
        st = uc.reg_read(UC_X86_REG_ECX)
        if st != st0 or twist[0]:
            return
        n = struct.unpack('<i', bytes(uc.mem_read(uc.reg_read(UC_X86_REG_ESP) + 4, 4)))[0]
        idx = struct.unpack('<I', bytes(uc.mem_read(st + 0x9c0, 4)))[0]
        if idx == 0:
            twist[0] = True
            return
        out.append((pend[0], idx - 1, n))
        pend[0] = None
    h1 = mc.uc.hook_add(UC_HOOK_CODE, below, begin=RANDOM_BELOW, end=RANDOM_BELOW)
    h2 = mc.uc.hook_add(UC_HOOK_CODE, get, begin=RANDOM_GET, end=RANDOM_GET)
    fn, ecx, args = call
    try:
        mc.call(fn, args, ecx=ecx, limit=2_000_000_000)
    except oracle_lib.OracleError:
        pass
    finally:
        mc.uc.hook_del(h1)
        mc.uc.hook_del(h2)
    rec.replay()
    return out


def place(rec, cell, v, n, top=False):
    if n <= 0:
        return
    v = max(0, min(v, n - 1))
    rec.i32(rec.m + RST + 4 * cell, _untemper(cell_for(v, n, top)))


def boundary(rec, r, call, rounds=2):
    """Some draws of the call put on a threshold (v = 0, 1 or a random value,
    at the lowest or highest tempered value that gives it)."""
    fixed = set()
    for _ in range(rounds):
        ds = [d for d in probe(rec, call) if d[1] not in fixed and d[2] > 0]
        if not ds:
            return
        if P_(r, 0.3):
            j = r.randrange(len(ds))
            for ret, cell, n in ds[:j]:
                place(rec, cell, 0, n)
                fixed.add(cell)
            picks = [ds[j]]
        else:
            picks = r.sample(ds, min(len(ds), r.choice([1, 2, 3])))
        for ret, cell, n in picks:
            v = r.choice([0, 1, n - 1, r.randrange(n)]) if n > 1 else 0
            place(rec, cell, v, n, top=P_(r, 0.5))
            fixed.add(cell)


def draws(rec, r, call, p=0.8):
    k = r.random()
    if k > p:
        return
    if k < 0.45 * p:
        reseed(rec, r)
    elif k < 0.7 * p:
        scripted(rec, r, zero=r.choice([0.2, 0.5, 0.8]))
    else:
        far_index(rec, r)
        boundary(rec, r, call, rounds=r.choice([1, 2]))


# -- fields -----------------------------------------------------------------------------

# player fields the quick code reads (cached figures, attributes, state)
P_I32 = [0xb4, 0xb8, 0xb0, 0x344, 0x348, 0x34c, 0x350, 0x850, 0x854, 0xb8c, 0xb90, 0xb94, 0xba0, 0xba4, 0xba8,
         0xbac, 0xbb0, 0xbb4, 0xbb8, 0xbbc, 0xbc0, 0xbc4, 0xbc8, 0xbd0, 0xbdc, 0xbe4, 0xbe8, 0xbec, 0xbf4, 0xc00,
         0xc0c, 0xc10, 0xc14, 0xc3c, 0xc40, 0xc44, 0xa8c]
ATTR_K = [5, 6, 9, 10, 11, 12, 13, 14, 15, 16, 17, 19, 20, 21, 24, 25, 26, 28, 29, 30, 35, 36]


def attr_value(r):
    return r.choice([r.randint(1, 20), near(r, *ATTR_K), r.randint(-3, 40), r.randint(1, 20)])


def flag_value(r, b):
    base = r.choice(b.flags) if b.flags and P_(r, 0.5) else 0
    if P_(r, 0.7):
        base = r.choice([1, 2, 4, 6, 8, 0x10, 0x20, 0x30, 0x40, 0x60, 0x48, 0x28, 0x18, 0, 0x880, 0x80, 0x800])
        if P_(r, 0.7):
            base |= r.choice([0x100, 0x200, 0x400, 0x700, 0x300, 0])
        if P_(r, 0.2):
            base |= r.choice([0x80, 0x800, 0x880, 0x1000, 0x8000])
    if P_(r, 0.1):
        base = r.getrandbits(16)
    return base


def fuzz_player(rec, r, p, q=0.3, keep_on=False):
    mc, b = rec.mc, rec.b
    f = lambda x: P_(r, x)
    for o in P_I32:
        if f(q * 0.5):
            if o in (0xb4, 0xb8):
                continue
            if o == 0xa8c:
                rec.i32(p + o, r.choice([r.randint(4000, 10000), near(r, 0x1963, 6000, 0x1a5e, 0x1c52), r.randint(-5000, 20000)]))
            elif o in (0x850, 0x854):
                rec.i32(p + o, r.choice([r.randint(0, 40), r.randint(0, 8), r.randint(0, 120)]))
            elif o == 0xb0:
                rec.i32(p + o, r.choice([r.randint(0, 100), r.randint(-50, 300), near(r, 0, 20, 21, 22)]))
            else:
                rec.i32(p + o, attr_value(r))
    if f(q):
        # fitness: +0xb4 less +0xb8 on the thresholds 8000, 0x222e, 9000, 0x2423
        base = r.randint(0, 3000)
        rec.i32(p + 0xb8, base)
        rec.i32(p + 0xb4, base + r.choice([near(r, 8000, 0x222e, 9000, 0x2423), r.randint(5000, 10000)]))
    if f(q):
        rec.i16(p + 0x80c, r.choice([r.randint(0, 200), near(r, 0x78, 0x77, 100, 150, 200), r.randint(0, 600)]))
    if f(q):
        rec.i16(p + 0x8a4, r.choice([r.randint(0, 200), near(r, 0x78, 0xa1, 0xa0), r.randint(-20, 250)]))
    if f(q):
        rec.i16(p + 0x804, r.choice([r.randint(-1200, 1200), near(r, 0x36b, 0x401, -0x36b, -0x401, spread=3)]))
    if f(q):
        rec.i16(p + 0x860, r.choice([r.randint(-60, 60), r.randint(-300, 300), -1, 0]))
    if f(q):
        rec.i16(p + 0x800, r.choice([r.randint(0, 10000), near(r, 0x2328, 0x2329, 7000, 1000, 1001, spread=1)]))
    if f(q):
        rec.i8(p + 0x7f5, r.choice([r.randint(0, 25), r.randint(-5, 30), 0, 1]))
    if f(q * 0.7):
        rec.i16(p + 0x882, flag_value(r, b))
    if f(q * 0.5):
        rec.i8(p + 0x884, mc.u8(p + 0x884) & ~0x60 | r.choice([0, 0x20, 0x40, 0x60]))
    if f(q * 0.3) and not keep_on:
        rec.i8(p + 0x8a6, r.choice([0, 1, 1, 2, 3]))
    if f(q * 0.5):
        rec.i32(p + 0x788, r.choice([0, mc.u32(p + 0x788) or 1]))
    if f(q):
        for o in (0xbac, 0x344, 0x348, 0x350, 0xb8c, 0xbe4, 0xbb8):        # values that compare to 15, 20, 35
            if f(0.3):
                rec.i32(p + o, r.choice([20, 20, 15, 16, 14, 0xd, 0xe, 0x10, 0x11, 0x23, 0x24]))
    for o in range(0x7bc, 0x7f6):                                           # attributes behind the cached figures
        if f(q * 0.05):
            rec.i8(p + o, r.choice([r.randint(1, 20), r.randint(0, 40)]))
    rr = mc.u32(p + 0xc60)
    if rr and f(q):
        for o in (0xe, 0xf, 0x12, 0x13, 0x14, 0x19):
            if f(0.3):
                rec.i8(rr + o, r.choice([0, 0, 1, 2, 3, r.randint(0, 9)]))
        k = r.random()
        if k < 0.25:
            for o in (0x1d, 0x1f, 0x20, 0x21):
                rec.i8(rr + o, 0)
        elif k < 0.5:
            o = r.choice([0x1d, 0x1f, 0x20, 0x21])
            rec.i8(rr + o, r.choice([r.randint(1, 120), near(r, 5, 8, 10, 11, 0x5a, 0x5b, 0x78), -1, r.randint(-128, 127)]))


def fuzz_team(rec, r, t, q=0.4):
    mc = rec.mc
    f = lambda x: P_(r, x)
    if f(q):
        rec.i8(t + 0x4ac, r.choice([0, 0, 1, 2, 3, r.randint(0, 9), 126, 127]))
    if f(q):
        rec.i16(t + 0x24, r.choice([r.randint(0, 10000), near(r, 0x222e, 0x1e46, 0x1c52, 0xabe, 0x1482, spread=2),
                                    r.randint(-100, 12000)]))
    if f(q * 0.5):
        rec.i8(t + 0x26, r.choice([0, 1]))
    tr = mc.u32(t + 0x628)
    if tr and f(q):
        for o in (9, 0x11, 0x12):
            if f(0.5):
                rec.i8(tr + o, r.choice([0, 1, 2, 3, 5, 6, 7, 10, 11, r.randint(0, 30)]))
    g = mc.u32(t + 0x444)
    if g and f(q * 0.5):
        rec.i16(g + 0x7de, r.choice([r.randint(0, 200), near(r, 0x78, 0x14, 0x28, spread=1), r.randint(-50, 300)]))


def rep_gap(rec, r, a, b):
    """team a's reputation set against b's on the gaps the code compares."""
    mc = rec.mc
    rb = r.randint(1000, 8000)
    d = r.choice([near(r, 0x9c4, 0xabe, 0xabf, 0x6d7, 0x2ee, 0x2ef, 0xfa, -0xfa, 0, 1, -1, 750, -750, -0xabe,
                       spread=1), r.randint(-4000, 4000)])
    rec.i16(b + 0x24, rb)
    rec.i16(a + 0x24, rb + d)


def keeper_lines(rec, r, t, n):
    """n players of t on the keeper line (0x40 with 0x100..0x400)."""
    ps = [p for p in rec.lists[rec.teams.index(t)] if p]
    for p in r.sample(ps, min(n, len(ps))):
        rec.i16(p + 0x882, (rec.mc.u16(p + 0x882) & ~0x7ff) | 0x40 | r.choice([0x100, 0x200, 0x400]))
        rec.i8(p + 0x8a6, 1)


# -- generators: each returns the call (fn, ecx, args) --------------------------------------

def side(rec, r):
    i = r.randrange(2)
    return rec.teams[i], rec.lists[i]


def player(rec, r):
    t, ps = side(rec, r)
    return t, r.choice([p for p in ps if p] or [0])


def g_keeper_line(rec, r):
    t, ps = side(rec, r)
    for p in ps:
        if P_(r, 0.3):
            rec.i8(p + 0x8a6, r.choice([0, 1, 1, 2]))
        if P_(r, 0.2):
            rec.i16(p + 0x882, flag_value(r, rec.b))
    if P_(r, 0.5):
        keeper_lines(rec, r, t, r.choice([1, 2, 3]))
    return (FN['keeper_line'][0], t, [])


def g_effort(rec, r):
    t, ps = side(rec, r)
    for p in ps:
        fuzz_player(rec, r, p, 0.3)
    return (FN['effort'][0], t, [])


def g_byte15(rec, r):
    t, _ = side(rec, r)
    call = (FN['byte15'][0], t, [])
    draws(rec, r, call, 1.0)
    return call


def g_byte13(rec, r):
    mc = rec.mc
    i = r.randrange(2)
    t, o = rec.teams[i], rec.teams[1 - i]
    rec.i8(t + 0x4ac, r.choice([0, 1, 2, 3, r.randint(0, 9), 125, 126, 127, 128, 255]))
    rec.i8(o + 0x4ac, r.choice([0, 0, 1, 2, r.randint(0, 9)]))
    x = r.choice([r.randint(0, 400), r.randint(-50, 2000), 0, r.randint(1, 30)])
    rec.i32(o + 0x5e4, x)
    k = r.choice([1.15, 1.05, 0.85, 0.75, None])
    mine = int(k * x) + r.choice([-1, 0, 1]) if k is not None else r.randint(-10, 2500)
    rec.i32(t + 0x5fc, mine)
    call = (FN['byte13'][0], t, [])
    draws(rec, r, call, 0.8)
    return call


def g_ticks(rec, r):
    mn = r.choice([r.randint(0, 130), near(r, 0, 45, 46, 90, 91, 0x2d, 0x5a, 120, spread=1), r.randint(-20, 300)])
    if P_(r, 0.2):
        rec.put(rec.m + 0xa0f48, struct.pack('<d', r.choice([1.0, 2.0, 0.5, 8.0, 3.0, r.uniform(0.1, 10)])))
    return (FN['ticks'][0], rec.m, [mn & 0xffffffff])


def g_draw(rec, r):
    t, _ = side(rec, r)
    n = r.choice([0, 1, 2, 3, 10, 1000, r.randint(-50, 50), r.randint(1, 100000), -1, 0x7fffffff, r.getrandbits(32)])
    call = (FN['draw'][0], t, [n & 0xffffffff])
    draws(rec, r, call, 0.7)
    return call


def g_strength(rec, r):
    mc = rec.mc
    i = r.randrange(2)
    t, o = rec.teams[i], rec.teams[1 - i]
    fuzz_team(rec, r, t, 0.6)
    fuzz_team(rec, r, o, 0.3)
    if P_(r, 0.5):
        rep_gap(rec, r, t, o)
    if P_(r, 0.3):                           # goal margins: ahead by more than one, level, behind
        g = r.randint(0, 3)
        rec.i8(o + 0x4ac, g)
        rec.i8(t + 0x4ac, g + r.choice([0, 1, 2, 3, -1]))
    for p in rec.lists[i]:
        fuzz_player(rec, r, p, r.choice([0.1, 0.3, 0.6]))
    call = (FN['strength'][0], t, [])
    draws(rec, r, call, 0.8)
    return call


def g_strength_rep(rec, r):
    """0095e6c0 for the home side (+0x26) with its reputation (+0x24) on the
    steps of the home bonus (0x1c52, 0x1e46, 0x222e, one either side) and
    the gap to the opponent's on 0 and 0x9c4."""
    i = r.randrange(2)
    t, o = rec.teams[i], rec.teams[1 - i]
    rec.i8(t + 0x26, 1)
    rep = r.choice([0x1c52, 0x1c53, 0x1e46, 0x1e47, 0x222e, 0x222f, 0x1c51, 0x1e45, 0x222d])
    rec.i16(t + 0x24, rep)
    rec.i16(o + 0x24, rep - r.choice([0, 1, -1, 0x9c4, 0x9c5, 0x9c3, r.randint(-3000, 3000)]))
    call = (FN['strength'][0], t, [])
    draws(rec, r, call, 0.5)
    return call


def g_shots_edge(rec, r):
    """008ff3f0 for a player of the 0x38 positions with no 0x700 bits: the
    on-target figure moved by +0xba4 on 0x14 and 0x1d (one either side)."""
    mc = rec.mc
    i = r.randrange(2)
    p = r.choice([q for q in rec.lists[i] if q])
    rec.i16(p + 0x882, r.choice([8, 0x10, 0x20, 0x18, 0x28]) | r.choice([0, 0, 0x40, 0x800]))
    rec.i8(p + 0x8a6, 1)
    rec.i32(p + 0xba4, r.choice([0x13, 0x14, 0x15, 0x1c, 0x1d, 0x1e]))
    call = (FN['shots'][0], p, [])
    draws(rec, r, call, 0.5)
    return call


def g_strength_margin(rec, r):
    """0095e6c0 two or more goals ahead: the opponent's reputation on the
    edge rep + 500 * record byte 9 + 1250; the condition (+0x800) on 0x2328
    and near the 5000 floor."""
    mc = rec.mc
    i = r.randrange(2)
    t, o = rec.teams[i], rec.teams[1 - i]
    g = r.randint(0, 2)
    rec.i8(o + 0x4ac, g)
    rec.i8(t + 0x4ac, g + r.choice([2, 2, 3, 1]))
    b9 = r.choice([0, 1, 2, 3, r.randint(0, 10)])
    rec.i8(mc.u32(t + 0x628) + 9, b9)
    rep = r.randint(500, 6000)
    rec.i16(t + 0x24, rep)
    rec.i16(o + 0x24, rep + 500 * b9 + 1250 + r.choice([-1, 0, 1, -1, 0]))
    for p in rec.lists[i]:
        if P_(r, 0.4):
            rec.i16(p + 0x800, r.choice([near(r, 0x2328, 0x2329, 1000, 1001, 999, spread=0), r.randint(0, 0x2328)]))
        if P_(r, 0.2):
            fuzz_player(rec, r, p, 0.3)
    call = (FN['strength'][0], t, [])
    draws(rec, r, call, 0.9)
    return call


def g_pick_edges(rec, r):
    """00960480 mode 0 with two players on the keeper line (so one-keeper-line
    is 0): the attribute sums and counts the kinds compare (+0x350 + +0x348
    on 35/36, all four kind-5 tests true, 15 against +0xb8c / +0xbe4)."""
    i = r.randrange(2)
    t = rec.teams[i]
    keeper_lines(rec, r, t, r.choice([2, 2, 3]))
    for p in rec.lists[i]:
        if P_(r, 0.7):
            a = r.choice([20, 16, 15, 17, 18, 19])
            rec.i32(p + 0x348, a)
            rec.i32(p + 0x350, r.choice([35 - a, 36 - a, 37 - a, 20, 20]))
            for o in (0xb8c, 0xbe4, 0x344, 0xbac, 0xbb8, 0xba0, 0xbd0, 0xbf4):
                if P_(r, 0.5):
                    rec.i32(p + o, r.choice([15, 16, 14, 20, 10, 9, 13, 12]))
        if P_(r, 0.2):
            fuzz_player(rec, r, p, 0.2, keep_on=True)
    kind = r.choice([1, 2, 3, 4, 5, 5, 5])
    call = (FN['pick'][0], t, [kind, r.choice([0, 0, 0, 1, 2]), 0])
    draws(rec, r, call, 0.85)
    return call


def g_pick(rec, r):
    i = r.randrange(2)
    t = rec.teams[i]
    ps = rec.lists[i]
    for p in ps:
        fuzz_player(rec, r, p, r.choice([0.1, 0.3, 0.6]))
    fuzz_team(rec, r, rec.teams[1 - i], 0.3)
    if P_(r, 0.4):
        keeper_lines(rec, r, t, r.choice([1, 2, 2, 3]))
    mode = r.choice([0, 0, 0, 1, 1, 2, 2, 3])
    kind = r.choice([1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 0, 6, r.randint(-2, 9)])
    ex = r.choice([0, r.choice(ps) if ps else 0, 0])
    call = (FN['pick'][0], t, [kind & 0xffffffff, mode & 0xffffffff, ex])
    draws(rec, r, call, 0.85)
    return call


def rate_gen(name):
    def g(rec, r):
        mc = rec.mc
        i = r.randrange(2)
        t, o = rec.teams[i], rec.teams[1 - i]
        p = r.choice([q for q in rec.lists[i] if q])
        fuzz_player(rec, r, p, r.choice([0.3, 0.6, 0.9]))
        fuzz_team(rec, r, t, 0.3)
        fuzz_team(rec, r, o, 0.4)
        if P_(r, 0.3):
            rep_gap(rec, r, o, t)
        if P_(r, 0.2):
            keeper_lines(rec, r, t, r.choice([1, 2]))
        call = (FN[name][0], p, [])
        draws(rec, r, call, 0.85)
        return call
    g.__name__ = 'g_' + name
    return g


def g_rate_team(rec, r):
    i = r.randrange(2)
    t, o = rec.teams[i], rec.teams[1 - i]
    for p in rec.lists[i]:
        fuzz_player(rec, r, p, r.choice([0.1, 0.3]))
    fuzz_team(rec, r, t, 0.4)
    fuzz_team(rec, r, o, 0.4)
    call = (FN['rate_team'][0], t, [])
    draws(rec, r, call, 0.7)
    return call


def g_rate_edges(rec, r):
    """The rating parts on their clamps: low figures so that a sum goes
    below 0 (tackles +0x36 base, shots on target), attribute bytes below 0
    (offsides above the table's end), record byte 13's -4 step (the
    opponent's defending figure below 0)."""
    mc = rec.mc
    i = r.randrange(2)
    t, o = rec.teams[i], rec.teams[1 - i]
    p = r.choice([q for q in rec.lists[i] if q])
    k = r.choice(['tackles', 'shots', 'offsides', 'chances', 'byte13'])
    if k == 'byte13':
        x = -r.randint(10, 400)
        rec.i32(o + 0x5e4, x)
        lo, hi = int(0.85 * x), int(0.75 * x)
        rec.i32(t + 0x5fc, r.randint(lo, hi) if lo <= hi else hi)
        rec.i8(t + 0x4ac, r.randint(0, 3))
        call = (FN['byte13'][0], t, [])
        draws(rec, r, call, 0.8)
        return call
    rec.i16(p + 0x882, r.choice([0, 0, 2, 4, 8, 0x40, 0x20, 0x100]) | r.choice([0, 0x100, 0x700]))
    rec.i8(p + 0x884, mc.u8(p + 0x884) & ~0x60 | r.choice([0, 0, 0x20]))
    rec.i8(p + 0x8a6, 1)
    if k == 'tackles':
        rec.i32(p + 0xbdc, r.choice([0, 1, 2, 3, 4, -1, -2]))
        rec.i32(p + 0xba4, r.randint(0, 12))
        tr = mc.u32(o + 0x628)
        rec.i8(tr + 0x11, r.choice([11, 12, 7, 20]))
        rec.i8(tr + 0x12, r.choice([3, 4, 0]))
        rec.i8(o + 0x4ac, r.choice([3, 4, 0, 1]))
    elif k == 'shots':
        rec.i32(p + 0xbc0, r.choice([-25, -24, -26, -28, -22, -30, r.randint(-40, 0)]))
        rec.i32(p + 0xba4, r.choice([5, 10, 15, 16]))
    else:
        o2 = 0xb94 if k == 'offsides' else 0xbec
        rec.i32(p + o2, r.choice([-16, -10, -5, -1, -20, -128, r.randint(-60, 0)]))
        rec.i32(p + 0xbac, r.randint(5, 25))
        rec.i32(p + 0x348, r.randint(5, 25))
    call = (FN[k][0], p, [])
    draws(rec, r, call, 0.8)
    return call


# the driver ---------------------------------------------------------------------------

def late(rec, r):
    """A late minute of the match: few minutes left of a period (state and
    rules bits as the original's periods keep them)."""
    mc, m = rec.mc, rec.m
    k = r.random()
    if k < 0.4:                                 # second half
        end, st = 90, 0x220291
    elif k < 0.55:                              # first half
        end, st = 45, 0x220251
    elif k < 0.8:                               # extra time, second half
        end, st = 120, 0x2202a1
    else:                                       # extra time, first half
        end, st = 105, 0x220261
    rec.i32(m + 0x6b8, end)
    rec.i32(m + 0x6b4, end - r.choice([0, 1, 2, 3, 5, 8, 12, r.randint(0, 20)]))
    rec.i32(m + 0x6c8, st if P_(r, 0.8) else st ^ r.choice([0x20000, 0x200, 0x1, 0x40000]))
    if P_(r, 0.5):
        rec.i32(m + 0x38, mc.u32(m + 0x38) ^ r.choice([0x20, 0x20, 0x1, 0x2]))
    if P_(r, 0.4):
        rec.i8(m + 0x3c, r.choice([0, 1, 2]))
        for t in rec.teams:
            rec.i8(t + 4, r.choice([0, 1, 2, 3]))


def g_driver(rec, r):
    mc, m = rec.mc, rec.m
    late(rec, r) if P_(r, 0.7) else None
    for i, t in enumerate(rec.teams):
        fuzz_team(rec, r, t, 0.4)
        for p in rec.lists[i]:
            fuzz_player(rec, r, p, r.choice([0.05, 0.2]), keep_on=True)
    if P_(r, 0.3):
        rep_gap(rec, r, *r.sample(rec.teams, 2))
    if P_(r, 0.2):
        rec.i32(m + 0x44, r.choice([0, 1, 2, 3, 4, 5]))
    if P_(r, 0.1):
        rec.i8(m + 0x30, r.choice([0x13, 0, 0x12, 0x14]))
    if P_(r, 0.2):
        rec.i16(m + 0x6bc, r.choice([0, 5, -5, r.randint(-30, 30)]))
    if P_(r, 0.15):
        rec.i8(m + 0x1f4, r.choice([0, 1, 2]))
    call = (DRIVER, m, [])
    draws(rec, r, call, 0.9)
    return call


def g_driver_odd(rec, r):
    """008ddcf0 on teams the real ones never are: one side with no outfield
    player to take a chance (all on the keeper bit), base attributes far
    below 0 (negative figures: the chance draws below 0 bounds), forwards
    (flag 0x60) with small +0x850 / +0x854, record bytes 9 at 0."""
    mc, m = rec.mc, rec.m
    late(rec, r)
    i = r.randrange(2)
    t = rec.teams[i]
    k = r.choice(['keepers', 'negative', 'forwards', 'negative'])
    for p in rec.lists[i]:
        if k == 'keepers':
            rec.i16(p + 0x882, mc.u16(p + 0x882) | 1)
        elif k == 'negative':
            for o in range(0x7bc, 0x7f5):
                if P_(r, 0.7):
                    rec.i8(p + o, r.choice([-100, -50, -128, -20, r.randint(-128, 0)]))
        else:
            rec.i16(p + 0x882, r.choice([0x40, 0x20, 0x60, 0x48, 0x68, 0x40 | 0x10, 0x20 | 0x800]) | r.choice([0, 0x100, 0x200]))
            rec.i32(p + 0x850, r.randint(0, 12))
            rec.i32(p + 0x854, r.randint(0, 30))
    for tt in rec.teams:
        if P_(r, 0.6):
            rec.i8(mc.u32(tt + 0x628) + 9, 0)
    if P_(r, 0.5):
        rep_gap(rec, r, *rec.teams)
    call = (DRIVER, m, [])
    draws(rec, r, call, 0.8)
    return call


def g_edges2(rec, r):
    """Paths the mixes above left unentered (P7-Q2 coverage): record byte
    13's -4 step (the opponent's defending figure where 0.85 of it wraps
    a short and 0.75 of it does not), tackles won below 0 (figures at
    their lowest, the draws placed), the chance of a forward whose +0x854
    is below +0x850 (or below 5/3 of it), and both sides with negative
    figures (the chance figures and the shot's two draws below 0)."""
    mc, m = rec.mc, rec.m
    k = r.choice(['byte13', 'tackles', 'forwards', 'negative', 'negative'])
    if k == 'byte13':
        i = r.randrange(2)
        t, o = rec.teams[i], rec.teams[1 - i]
        x = r.randint(38551, 43690)
        rec.i32(o + 0x5e4, x)

        def s16(v):
            v &= 0xffff
            return v - 0x10000 if v & 0x8000 else v
        lo, hi = s16(int(0.85 * x)), min(s16(int(0.75 * x)) - 1, s16(int(1.15 * x)), s16(int(1.05 * x)))
        rec.i32(t + 0x5fc, r.randint(lo, hi) if lo <= hi else r.randint(-32768, 32767))
        rec.i8(t + 0x4ac, r.randint(0, 5))
        call = (FN['byte13'][0], t, [])
        draws(rec, r, call, 0.8)
        return call
    if k == 'tackles':
        i = r.randrange(2)
        t, o = rec.teams[i], rec.teams[1 - i]
        p = r.choice([q for q in rec.lists[i] if q])
        rec.i16(p + 0x882, r.choice([0, 0x40, 0x80, 0x800]))
        rec.i8(p + 0x884, mc.u8(p + 0x884) & ~0x60)
        rec.i8(p + 0x8a6, 1)
        rec.i32(p + 0xbdc, r.choice([0, 1, 2, 3]))
        rec.i32(p + 0xba4, r.randint(0, 10))
        rec.i32(p + 0xbac, r.randint(0, 20))
        tr = mc.u32(o + 0x628)
        rec.i8(tr + 0x11, r.choice([11, 15]))
        rec.i8(tr + 0x12, r.choice([3, 5]))
        rec.i8(o + 0x4ac, r.choice([3, 4]))
        call = (FN['tackles'][0], p, [])
        far_index(rec, r)
        ds = probe(rec, call)
        tens = [d for d in ds if d[2] == 10]
        fives = [d for d in ds if d[2] == 5]
        if tens:
            place(rec, tens[0][1], 9, 10, top=P_(r, 0.5))
        if fives:
            place(rec, fives[0][1], r.choice([0, 0, 1]), 5)
        return call
    late(rec, r)
    if k == 'forwards':
        i = r.randrange(2)
        for p in rec.lists[i]:
            rec.i16(p + 0x882, r.choice([0x40, 0x20, 0x60, 0x40 | 0x10, 0x20 | 0x800, 0x40 | 0x400]))
            x850 = r.randint(3, 15)
            rec.i32(p + 0x850, x850)
            rec.i32(p + 0x854, r.choice([x850 - 1, x850, (5 * x850) // 3 - 1, (5 * x850) // 3, r.randint(0, 2 * x850)]))
    else:
        for i in range(2):
            for p in rec.lists[i]:
                for o in range(0x7bc, 0x7f5):
                    if P_(r, 0.8):
                        rec.i8(p + o, r.choice([-100, -128, -60, r.randint(-128, -1)]))
        for tt in rec.teams:
            rec.i8(mc.u32(tt + 0x628) + 9, 0)
        rb = r.randint(1000, 6000)
        for tt in rec.teams:
            rec.i16(tt + 0x24, rb + r.randint(-100, 100))
    call = (DRIVER, m, [])
    draws(rec, r, call, 0.8)
    return call


def g_byte13_deep(rec, r):
    """00960340 on its -4 step with many goals (+0x4ac 5..40, the
    opponent's 0 or not), so the -4 lands well above 0 and the draw's
    bound differs from its neighbours."""
    i = r.randrange(2)
    t, o = rec.teams[i], rec.teams[1 - i]
    x = r.randint(38551, 43690)
    rec.i32(o + 0x5e4, x)

    def s16(v):
        v &= 0xffff
        return v - 0x10000 if v & 0x8000 else v
    lo, hi = s16(int(0.85 * x)), min(s16(int(0.75 * x)) - 1, s16(int(1.15 * x)), s16(int(1.05 * x)))
    rec.i32(t + 0x5fc, r.randint(lo, hi) if lo <= hi else lo)
    rec.i8(t + 0x4ac, r.randint(5, 40))
    rec.i8(o + 0x4ac, r.choice([0, 0, 1]))
    call = (FN['byte13'][0], t, [])
    draws(rec, r, call, 0.8)
    return call


def g_neg_team(rec, r):
    """008ddcf0 with both managers' +0x7de far below 0, so the teams'
    figures of the minute (0095e6c0) start negative: the chance's attacking
    and defending values (draws below negative bounds) can then pass the
    draw at the end of the five kinds with the attacking value below the
    defending one (the `s2c < s20` side of the scorer's bonus draw)."""
    mc, m = rec.mc, rec.m
    late(rec, r)
    for tt in rec.teams:
        rec.i16(mc.u32(tt + 0x444) + 0x7de, r.choice([-32768, -20000, -8000, r.randint(-32768, -400)]))
        rec.i8(mc.u32(tt + 0x628) + 9, r.choice([0, 0, 1, 2]))
        if P_(r, 0.5):
            rec.i8(tt + 0x4ac, r.choice([0, 1, 2]))
    if P_(r, 0.5):
        rep_gap(rec, r, *rec.teams)
    if P_(r, 0.5):                       # scorers on the keeper line too
        for p in rec.lists[r.randrange(2)]:
            if P_(r, 0.5):
                rec.i16(p + 0x882, mc.u16(p + 0x882) | r.choice([0x40, 0x20, 1]))
    call = (DRIVER, m, [])
    draws(rec, r, call, 0.6)
    return call


def g_shoot(rec, r):
    """Straight into the quick shoot-out: the period's last minute with the
    shoot-out bit set, takers' and keepers' figures moved, one kick's two
    draws placed on the comparisons r1 > 5 and r1 > r2 / 2."""
    mc, m = rec.mc, rec.m
    end = r.choice([120, 90, 120, 45, 105, r.randint(0, 130)])
    rec.i32(m + 0x6b8, end)
    rec.i32(m + 0x6b4, end)
    rec.i32(m + 0x6c8, r.choice([0x260201, 0x260200, 0x240201, 0x40000, 0x2602c1 & ~0xd0]))
    rec.i32(m + 0x42690, r.choice([0, 1]))
    g = r.randint(0, 3)
    for t in rec.teams:
        rec.i8(t + 0x4ac, g)
    for i, t in enumerate(rec.teams):
        for p in rec.lists[i]:
            if P_(r, 0.5):
                rec.i32(p + 0xc14, r.choice([r.randint(0, 20), r.randint(-25, -15), near(r, 0, 5, 10, 15, 20), r.randint(-5, 40)]))
            if P_(r, 0.3):
                rec.i32(p + 0xbe4, r.choice([r.randint(1, 20), r.randint(0, 40), 0, 1]))
            if P_(r, 0.08):
                rec.i8(p + 0x8a6, r.choice([0, 2]))
            if P_(r, 0.1):
                fuzz_player(rec, r, p, 0.3)
    if P_(r, 0.15):                          # a side with no taker: none on the pitch, or all marked taken
        i = r.randrange(2)
        for p in rec.lists[i]:
            if P_(r, 0.5):
                rec.i8(p + 0x8a6, 0)
            else:
                rec.i8(p + 0xa94, 1)
    st = mc.u32(m + 0x90)
    if P_(r, 0.4):
        rec.i8(st + 0x6f, r.choice([-1, 0, 1, 3]))
        rec.i8(st + 0x75, r.choice([-1, 0, 1, 3]))
    call = (DRIVER, m, [])
    k = r.random()
    if k < 0.75:
        far_index(rec, r)
        ds = probe(rec, call)
        kicks = [j for j, d in enumerate(ds) if d[0] == SHOOT_TAKER]
        if kicks:
            for _ in range(r.choice([1, 1, 2, 3])):
                j = r.choice(kicks)
                _, cell, n = ds[j]
                v = r.choice([5, 5, 5, 6, 4, r.randrange(max(n, 1))])
                place(rec, cell, v, n, top=P_(r, 0.5))
                if j + 1 < len(ds) and ds[j + 1][0] == SHOOT_KEEPER:
                    _, c2, n2 = ds[j + 1]
                    vv = min(v, n - 1) if n > 0 else 0
                    place(rec, c2, r.choice([2 * vv - 1, 2 * vv, 2 * vv + 1, 2 * vv + 2, r.randrange(max(n2, 1))]), n2,
                          top=P_(r, 0.5))
    elif k < 0.9:
        reseed(rec, r)
    else:
        scripted(rec, r, k=60, zero=r.choice([0.2, 0.5]))
    return call


def g_strength_k(rec, r):
    """0095e6c0 (P7-Q3) with the condition +0x800 on the steps of the factor
    (0x2328 and one above, below 1000 where the floor of 5000 applies) and
    +0x80c large, so the shares (div(s, 0x14), +0xcbc from div(s - 0x78, 5))
    are big enough for k = 9000 against 9001, or 5000 against 5001, to
    change div(v * k, 10000)."""
    i = r.randrange(2)
    t = rec.teams[i]
    for p in rec.lists[i]:
        if not p:
            continue
        rec.i16(p + 0x800, r.choice([0x2329, 0x2329, 0x2328, 0x232a, r.randint(0, 999), 999, 1000, 0]))
        if P_(r, 0.85):
            rec.i16(p + 0x80c, r.choice([r.randint(10000, 32767), r.randint(25000, 32767), r.randint(-32768, -10000)]))
    call = (FN['strength'][0], t, [])
    draws(rec, r, call, 0.5)
    return call


def g_pick_k1(rec, r):
    """00960480 kind 1 (P7-Q3): mode 0 with two or more players on the
    keeper line (so the keeper-line test applies) and +0x344, +0xbb8,
    +0xb94 on 20 and 10, one either side; mode 2 (the blame pick, its first
    draw put on 0) reading +0xc88."""
    i = r.randrange(2)
    t = rec.teams[i]
    mode = r.choice([0, 0, 0, 2])
    if mode == 0:
        keeper_lines(rec, r, t, r.choice([2, 2, 3]))
    for p in rec.lists[i]:
        if not p:
            continue
        rec.i32(p + 0x344, r.choice([0x13, 0x14, 0x15, 0x14]))
        rec.i32(p + 0xbb8, r.choice([0x13, 0x14, 0x15, 9, 10, 11]))
        rec.i32(p + 0xb94, r.choice([9, 10, 10, 11, r.randint(1, 20)]))
        if mode == 2:
            rec.i32(p + 0xc88, r.choice([r.randint(1, 200), r.randint(256, 5000), r.randint(-50, 0)]))
            rec.i8(p + 0x8a6, 1)
        if P_(r, 0.15):
            fuzz_player(rec, r, p, 0.2, keep_on=True)
    call = (FN['pick'][0], t, [1, mode, 0])
    if mode == 2:
        ds = probe(rec, call)
        if ds:
            place(rec, ds[0][1], 0, ds[0][2])
            if P_(r, 0.5):
                for ret, cell, n in ds[1:]:
                    if n > 1 and P_(r, 0.3):
                        place(rec, cell, r.choice([0, n - 1, r.randrange(n)]), n, top=P_(r, 0.5))
    else:
        draws(rec, r, call, 0.85)
    return call


# gen_fixtures.py imports every groups_*.py and runs its GROUPS: these run here only
GROUPS, RETURNS = {}, {}
QUICK_GROUPS = {   # name: (generator, stages, weight)
    'q7-keeper-line': (g_keeper_line, ('start', 'end'), 0.3),
    'q7-effort': (g_effort, ('start', 'end'), 0.3),
    'q7-byte15': (g_byte15, ('end',), 0.15),
    'q7-byte13': (g_byte13, ('end', 'start'), 0.5),
    'q7-ticks': (g_ticks, ('start',), 0.3),
    'q7-draw': (g_draw, ('start', 'end'), 0.2),
    'q7-strength': (g_strength, ('start', 'end'), 1.5),
    'q7-pick': (g_pick, ('start', 'end'), 2.0),
    'q7-pick-edges': (g_pick_edges, ('start', 'end'), 1.0),
    'q7-strength-margin': (g_strength_margin, ('start', 'end'), 0.6),
    'q7-passes': (rate_gen('passes'), ('end',), 1.0),
    'q7-tackles': (rate_gen('tackles'), ('end',), 1.0),
    'q7-shots': (rate_gen('shots'), ('end',), 0.8),
    'q7-crosses': (rate_gen('crosses'), ('end',), 1.0),
    'q7-fouls': (rate_gen('fouls'), ('end',), 0.5),
    'q7-offsides': (rate_gen('offsides'), ('end',), 0.6),
    'q7-chances': (rate_gen('chances'), ('end',), 0.6),
    'q7-rate-team': (g_rate_team, ('end',), 0.5),
    'q7-shoot': (g_shoot, ('start',), 1.0),
    'q7-driver': (g_driver, ('start',), 0.6),
    'q7-rate-edges': (g_rate_edges, ('end', 'start'), 0.6),
    'q7-driver-odd': (g_driver_odd, ('start',), 0.4),
    'q7-edges2': (g_edges2, ('start', 'end'), 0.6),
    'q7-neg-team': (g_neg_team, ('start',), 0.4),
    'q7-shots-edge': (g_shots_edge, ('end', 'start'), 0.3),
    'q7-strength-rep': (g_strength_rep, ('start', 'end'), 0.3),
    'q7-byte13-deep': (g_byte13_deep, ('start', 'end'), 0.3),
    'q7-strength-k': (g_strength_k, ('start', 'end'), 0.5),
    'q7-pick-k1': (g_pick_k1, ('start', 'end'), 0.6),
}
RET = {a: k for a, k in FN.values()}


def run_case(rec, call):
    mc = rec.mc
    import replay_pkm  # noqa: F401
    before = QO.Snap(rec.b.rp)
    fn, ecx, args = call
    eax, _ = mc.call(fn, args, ecx=ecx, limit=2_000_000_000)
    after = QO.Snap(rec.b.rp)
    return {'ret': oracle_lib.ret_value(RET[fn], eax), 'changes': QO.changes(before, after)}


def generate(a):
    oracle_lib.set_target('4.1.5')
    os.makedirs(OUT, exist_ok=True)
    keys = BASES[:a.bases]
    bases = []
    t0 = time.time()
    for k in keys:
        try:
            bases.append(Base(k))
        except Exception as e:                 # noqa: BLE001
            print(f'base {k}: {type(e).__name__}: {e}', flush=True)
    print(f'{len(bases)} bases in {time.time() - t0:.1f}s', flush=True)
    for name, (gen, stages, weight) in QUICK_GROUPS.items():
        if a.only and not name.startswith(a.only):
            continue
        r = random.Random(f'{a.seed}:{name}')
        target = max(1, int(a.n * weight))
        cases, faults, first = [], 0, None
        t1 = time.time()
        while len(cases) < target:
            b = bases[len(cases) % len(bases)] if P_(r, 0.5) else r.choice(bases)
            stage = r.choice(stages)
            rec = Rec(b, stage)
            try:
                call = gen(rec, r)
                rec.replay()
                res = run_case(rec, call)
            except oracle_lib.OracleError as e:
                faults += 1
                first = first or str(e)
                if faults > 5 * target:
                    sys.exit(f'{name}: too many faults: {first}')
                continue
            fn, ecx, args = call
            cases.append({'base': b.key, 'stage': stage, 'writes': rec.writes, 'fn': f'{fn:08x}', 'ecx': ecx,
                          'args': [x & 0xffffffff for x in args], 'ret': res['ret'], 'changes': res['changes']})
        path = os.path.join(OUT, f'{name}.json.gz')
        QO.dump_json(path, {'format': 'quick-fx-1', 'group': name, 'seed': a.seed, 'cases': cases})
        print(f'{name}: {len(cases)} cases, {faults} faults{", first: " + first if first else ""}, '
              f'{time.time() - t1:.1f}s', flush=True)


def runs_of(addrs):
    out = []
    for a in sorted(addrs):
        if out and out[-1][0] + out[-1][1] == a:
            out[-1][1] += 1
        else:
            out.append([a, 1])
    return out


def reads(a):
    """Read check, part 1: sampled cases of the fixture files replayed in
    the original with a read hook on the heap, the globals and the stand-in
    area (not the stack); the case must reproduce (its changes and return).
    Writes copy/quick-fx/reads/<group>.json.gz: per case its index and the
    bytes read (anywhere but the stack), as runs. Reads the machine's
    Python stand-ins make (realloc's copy, memmove) are not seen: the
    part-2 check leaves out reads inside the port's crt.js realloc/memmove. Part 2: tools/match-oracle/quick_readcheck.js."""
    from unicorn import UC_HOOK_MEM_READ
    from machine import STACK, STACK_SIZE
    oracle_lib.set_target('4.1.5')
    os.makedirs(os.path.join(OUT, 'reads'), exist_ok=True)
    files = sorted(f for f in os.listdir(OUT) if f.endswith('.json.gz') and (not a.only or f.startswith(a.only)))
    bases = {}
    for f in files:
        doc = json.load(gzip.open(os.path.join(OUT, f), 'rt'))
        r = random.Random(f'{a.seed}:{f}')
        idx = list(range(len(doc['cases'])))
        r.shuffle(idx)
        idx = sorted(idx[:a.per_group])
        out, bad = [], 0
        for i in idx:
            c = doc['cases'][i]
            b = bases.get(c['base'])
            if b is None:
                b = bases[c['base']] = Base(c['base'])
                b.read_log, b.reading = set(), False
            rec = Rec(b, c['stage'])
            for ad, hx in c['writes']:
                rec.put(ad, bytes.fromhex(hx))
            seen = b.read_log
            seen.clear()
            mc = b.mc
            if not getattr(b, 'read_hooked', False):
                # one hook per machine; Unicorn instruments only blocks
                # translated after a hook is added, and this machine has
                # run start and the driver already: drop its cached blocks
                def hook(uc, access, addr, size, value, _, log=b.read_log, st=b):
                    if st.reading and not (STACK <= addr < STACK + STACK_SIZE):
                        log.update(range(addr, addr + size))
                mc.uc.hook_add(UC_HOOK_MEM_READ, hook)
                mc.uc.ctl_flush_tb()
                b.read_hooked = True
            b.reading = True
            try:
                res = run_case(rec, (int(c['fn'], 16), c['ecx'], c['args']))
            finally:
                b.reading = False
            if res['ret'] != c['ret'] or res['changes'] != c['changes']:
                bad += 1
                continue
            out.append({'case': i, 'reads': runs_of(seen)})
        QO.dump_json(os.path.join(OUT, 'reads', f), {'group': doc['group'], 'cases': out})
        print(f'{f}: {len(out)} cases with reads, {bad} did not reproduce', flush=True)


def hunt(a):
    """P7-Q4: the inputs tools/match-oracle/quick_hunt.js found (a JSON list
    of {n, base, stage, fn, ecx, args, writes}) run in the original, as a
    case group (copy/quick-fx/<group>.json.gz). An input the original faults
    on is left out."""
    oracle_lib.set_target('4.1.5')
    entries = json.load(open(a.inp))
    bases, cases, faults = {}, [], 0
    t0 = time.time()
    for e in entries:
        b = bases.get(e['base'])
        if b is None:
            b = bases[e['base']] = Base(e['base'])
        rec = Rec(b, e['stage'])
        for ad, hx in e['writes']:
            rec.put(ad, bytes.fromhex(hx))
        call = (int(e['fn'], 16), e['ecx'], e['args'])
        try:
            res = run_case(rec, call)
        except oracle_lib.OracleError:
            faults += 1
            continue
        cases.append({'base': e['base'], 'stage': e['stage'], 'writes': rec.writes, 'fn': e['fn'], 'ecx': e['ecx'],
                      'args': [x & 0xffffffff for x in e['args']], 'ret': res['ret'], 'changes': res['changes'],
                      'mutant': e.get('n')})
    path = os.path.join(OUT, f'{a.group}.json.gz')
    QO.dump_json(path, {'format': 'quick-fx-1', 'group': a.group, 'seed': None, 'cases': cases})
    print(f'{a.group}: {len(cases)} cases from {len(entries)} inputs, {faults} faults, {time.time() - t0:.1f}s', flush=True)


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    sub = ap.add_subparsers(dest='cmd')
    g = sub.add_parser('gen')
    g.add_argument('--n', type=int, default=200)
    g.add_argument('--only')
    g.add_argument('--bases', type=int, default=len(BASES))
    g.add_argument('--seed', type=int, default=1)
    rd = sub.add_parser('reads')
    rd.add_argument('--per-group', type=int, default=40)
    rd.add_argument('--only')
    rd.add_argument('--seed', type=int, default=1)
    hu = sub.add_parser('hunt')
    hu.add_argument('--in', dest='inp', required=True)
    hu.add_argument('--group', required=True)
    a = ap.parse_args(argv)
    if a.cmd == 'hunt':
        hunt(a)
        return 0
    if a.cmd == 'reads':
        reads(a)
        return 0
    if a.cmd == 'gen':
        generate(a)
        return 0
    ap.print_help()
    return 2


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
