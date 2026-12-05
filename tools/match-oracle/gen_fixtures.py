#!/usr/bin/env python3
"""Generate function-level fixtures by running original cm0304.exe functions.

For each case: start from a fixed world (a heap with a MATCH, two
MATCH_TEAMs, 22 MATCH_PLAYERs and some CURVE objects), apply randomized
writes, run one or more original functions in Unicorn, and record what
they return and every heap byte they change. src/test/oracle.test.js
replays the same cases on the JS port and requires identical results.

Usage:
    copy/venv-oracle/bin/python -I tools/match-oracle/gen_fixtures.py [--n 2000] [--seed 1] [--only group]

Output: copy/fixtures/match/m1-<group>.json (copyrighted-derived data, never committed).
"""
import argparse
import base64
import hashlib
import json
import os
import random
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from machine import Machine, HEAP, ROOT, EXE, OracleError, s32  # noqa: E402
from unicorn import UC_HOOK_MEM_WRITE  # noqa: E402

OUT = os.path.join(ROOT, 'copy', 'fixtures', 'match')

MATCH_SIZE = 0xa1000
TEAM_SIZE = 0x600
TACTICS_SIZE = 0x1000
PLAYER_SIZE = 0xd00
CURVE_SIZE = 0x4c
RANDOM_AT = 0x427b8
TEAM_SLOTS = 16

# Functions under test (address -> return kind).
RET = {
    0x009748f0: None, 0x00974850: 'i32', 0x008bca20: 'i32', 0x008bca50: 'i32',
    0x008ee0b0: 'i32', 0x008ee170: 'i32', 0x008edf90: 'i32',
    0x008e9960: 'i32', 0x008e9970: 'i32', 0x008e9980: 'i32', 0x008e99d0: 'i32', 0x008c3470: 'i32',
    0x008c6560: 'u32', 0x008c64d0: 'u32',
    0x0094c500: None, 0x0094bb80: None, 0x0094bc60: None, 0x0094c7b0: None,
}

# Every flag bit attribute_with_modifiers tests, plus combinations the
# original passes from refresh_cached_attributes.
FLAG_BITS = [1 << b for b in range(27)]
FLAG_COMBOS = [0x504029, 0x51c029, 0x50c029, 0x404029, 0x200008, 10, 0x20a, 0x5000000, 0x100200,
               0x180200, 0x91c029, 0x404021, 0x20501, 0x210c028, 0x2444020, 0x1004020, 0x2804020,
               0x4001, 0x404001, 0x804029, 0xa04020, 0x404060, 0x2004020, 0x4021, 0x1004000,
               0x2404020, 0x2404000, 0x804002, 0, 0x100000, 0x291c028, 0x504068, 0x50c068,
               0x2804028, 0x1000008, 0x444021, 0x4060, 0x804020]


class World:
    """The fixed heap every case starts from."""

    def __init__(self, mc, seed):
        self.mc = mc
        mc.reset_data()
        self.match = mc.alloc(MATCH_SIZE)
        mc.w16(self.match + 6, 0xda)
        mc.call(0x009748f0, [seed], ecx=self.match + RANDOM_AT + 4)
        self.teams, self.tactics, self.players = [], [], []
        for t in range(2):
            team = mc.alloc(TEAM_SIZE)
            tac = mc.alloc(TACTICS_SIZE)
            mc.w32(team + 0x444, tac)
            mc.w8(tac + 0x8e0, 0xff)
            self.teams.append(team)
            self.tactics.append(tac)
        for t in range(2):
            for j in range(11):
                p = mc.alloc(PLAYER_SIZE)
                mc.w32(p + 0x68, self.match)
                mc.w32(p + 0x6c, self.teams[t])
                mc.w32(self.teams[t] + 0x4cc + j * 4, p)
                self.players.append(p)
        self.curves = [mc.alloc(CURVE_SIZE) for _ in range(4)]
        self.end = mc.brk
        self.bytes = mc.read(HEAP, self.end - HEAP)

    def restore(self):
        self.mc.write(HEAP, self.bytes)


def rand_i32(r):
    return r.choice([r.randint(-2**31, 2**31 - 1), r.randint(-1000, 1000), r.randint(-100000, 100000), 0])


class Recorder:
    def __init__(self, world):
        self.w = world
        self.mc = world.mc
        self.writes = []
        self.global_writes = []
        lo, hi = self.mc.base, self.mc.base + len(self.mc.pristine)
        self.mc.uc.hook_add(UC_HOOK_MEM_WRITE, self._gw, begin=lo, end=hi - 1)
        # Track heap pages the original writes, so a case diffs and restores
        # only those instead of the whole ~1 MB world.
        self.dirty = set()
        self.mc.uc.hook_add(UC_HOOK_MEM_WRITE, self._hw, begin=HEAP, end=world.end - 1)

    def _hw(self, uc, access, addr, size, value, _):
        self.dirty.add((addr - HEAP) >> 12)
        self.dirty.add((addr + size - 1 - HEAP) >> 12)

    def _gw(self, uc, access, addr, size, value, _):
        self.global_writes.append(addr)

    def put(self, addr, data):
        self.writes.append([addr, data.hex()])
        self.mc.write(addr, data)
        self.dirty.add((addr - HEAP) >> 12)
        self.dirty.add((addr + len(data) - 1 - HEAP) >> 12)

    def i8(self, a, v): self.put(a, (v & 0xff).to_bytes(1, 'little'))
    def i16(self, a, v): self.put(a, (v & 0xffff).to_bytes(2, 'little'))
    def i32(self, a, v): self.put(a, (v & 0xffffffff).to_bytes(4, 'little'))

    def run(self, calls):
        """calls: list of (fn, ecx, args). Returns the case dict."""
        before = self.w.bytes
        out = []
        for fn, ecx, args in calls:
            self.global_writes = []
            try:
                eax, _ = self.mc.call(fn, args, ecx=ecx)
            except OracleError as e:
                return None, str(e)
            if self.global_writes:
                raise OracleError(f'{fn:#x} wrote image globals at {self.global_writes[:4]}')
            kind = RET[fn]
            val = None if kind is None else (s32(eax) if kind == 'i32' else eax & 0xffffffff)
            out.append({'fn': f'{fn:08x}', 'ecx': ecx, 'args': [a & 0xffffffff for a in args], 'ret': val})
        writes_applied = {}
        for addr, hx in self.writes:
            b = bytes.fromhex(hx)
            for k, v in enumerate(b):
                writes_applied[addr - HEAP + k] = v
        changes = []
        for page in sorted(self.dirty):
            o = page << 12
            n = min(0x1000, len(before) - o)
            ref = bytearray(before[o:o + n])
            for k in range(n):
                v = writes_applied.get(o + k)
                if v is not None:
                    ref[k] = v
            changes += diff(bytes(ref), self.mc.read(HEAP + o, n), HEAP + o)
        case = {'writes': self.writes, 'calls': out, 'changes': merge(changes)}
        self.reset()
        return case, None

    def reset(self):
        for page in self.dirty:
            o = page << 12
            self.mc.write(HEAP + o, self.w.bytes[o:o + 0x1000])
        self.dirty = set()
        self.writes = []


def merge(runs):
    """Join runs that continue across a page boundary."""
    out = []
    for addr, hx in runs:
        if out and out[-1][0] + len(out[-1][1]) // 2 == addr:
            out[-1][1] += hx
        else:
            out.append([addr, hx])
    return out


def diff(a, b, base):
    out = []
    i, n = 0, len(a)
    while i < n:
        if a[i] != b[i]:
            j = i
            while j < n and (a[j] != b[j] or (j + 1 < n and a[j + 1] != b[j + 1])):
                j += 1
            out.append([base + i, b[i:j].hex()])
            i = j
        else:
            i += 1
    return out


# -- case generators ------------------------------------------------------

def gen_rng(rec, r):
    w, mc = rec.w, rec.mc
    st = w.match + RANDOM_AT + 4
    calls = [(0x009748f0, st, [r.randint(0, 2**32 - 1)])]
    for _ in range(r.randint(1, 1400)):
        n = r.choice([r.randint(1, 1000), r.randint(-50, 0), r.randint(1, 2**31 - 1),
                      r.randint(-2**31, -1), 0, 1, 2])
        calls.append((0x00974850, st, [n]))
    return calls


def gen_rand_logged(rec, r):
    w = rec.w
    p = r.choice(w.players)
    calls = []
    for _ in range(r.randint(1, 50)):
        if r.random() < 0.5:
            calls.append((0x008bca20, p, [r.choice([r.randint(1, 200), r.randint(-5, 0), r.randint(1, 2**31 - 1)])]))
        else:
            calls.append((0x008bca50, p, [r.randint(-300, 300), r.randint(-300, 300)]))
    return calls


def randomize_player(rec, r, p, wild):
    """Fill the fields the attribute code reads with plausible or wild values."""
    for i in range(65):
        v = r.randint(1, 20) if not wild or r.random() < 0.7 else r.randint(-128, 127)
        rec.i8(p + 0x7bc + i, v)
    rec.i16(p + 0x80c, r.randint(1, 200) if not wild else r.randint(-32768, 32767))
    rec.i16(p + 0x8a4, r.randint(100, 350) if not wild else r.randint(-32768, 32767))
    for off in range(0xb34, 0xb90, 4):
        rec.i32(p + off, r.randint(-200, 200) if not wild else rand_i32(r))
    rec.i32(p + 0xb4, r.randint(0, 1000000) if not wild else rand_i32(r))
    rec.i32(p + 0xb8, r.randint(0, 1000000) if not wild else rand_i32(r))
    rec.i8(p + 0x882, r.randint(0, 255))
    for off in range(0xbb0, 0xc58, 4):
        rec.i32(p + off, r.randint(0, 60) if not wild else r.randint(-1000, 1000000))
    rec.i32(p + 0xbfc, r.randint(0, 50) if not wild else r.randint(-100, 100))


def setup_captain(rec, r, p):
    w = rec.w
    t = 0 if p in w.players[:11] else 1
    idx = r.choice([-1, r.randint(0, 10), r.randint(11, TEAM_SLOTS - 1), r.randint(0, 10)])
    rec.i8(w.tactics[t] + 0x8e0, idx)
    if 0 <= idx < 11:
        cap = w.players[t * 11 + idx]
        if cap != p:
            randomize_player(rec, r, cap, False)


def flags(r):
    if r.random() < 0.5:
        return r.choice(FLAG_COMBOS)
    v = 0
    for b in FLAG_BITS:
        if r.random() < 0.15:
            v |= b
    return v


def gen_attributes(rec, r):
    w = rec.w
    p = r.choice(w.players)
    wild = r.random() < 0.25
    randomize_player(rec, r, p, wild)
    setup_captain(rec, r, p)
    calls = []
    for _ in range(r.randint(1, 8)):
        idx = r.choice([r.randint(0, 64), r.randint(12, 36), r.randint(-8, 70)])
        which = r.random()
        if which < 0.3:
            calls.append((0x008ee0b0, p, [idx & 0xff, flags(r)]))
        else:
            calls.append((0x008ee170, p, [idx & 0xff, flags(r)]))
    return calls


def gen_rolls(rec, r):
    w = rec.w
    p = r.choice(w.players)
    randomize_player(rec, r, p, r.random() < 0.2)
    calls = []
    for _ in range(r.randint(1, 10)):
        k = r.random()
        if k < 0.6:
            action = r.choice([r.randint(0x60, 0x80), 0x6b, 0x74, 0x75, 0x69, 0x6e, 0x72, 0x76])
            calls.append((0x008edf90, p, [r.choice([0, 1, 0x100, 0xff]), action]))
        else:
            calls.append((r.choice([0x008e9960, 0x008e9970, 0x008e9980, 0x008e99d0, 0x008c3470]), p, []))
    return calls


def gen_sqrt(rec, r):
    calls = []
    for _ in range(64):
        if r.random() < 0.5:
            v = r.choice([r.randint(0, 2**32 - 1), r.randint(0, 2**20), r.randint(0x3fff0000, 0x40010000),
                          r.randint(2**32 - 4096, 2**32 - 1), r.randint(0, 100)])
            calls.append((0x008c6560, 0, [v]))
        else:
            a = r.choice([r.randint(-3000, 3000), r.randint(-2**15, 2**15), r.randint(-2**31, 2**31 - 1)])
            b = r.choice([r.randint(-3000, 3000), r.randint(-2**15, 2**15), r.randint(-2**31, 2**31 - 1)])
            calls.append((0x008c64d0, 0, [a, b]))
    return calls


def gen_curve(rec, r):
    w = rec.w
    c = r.choice(w.curves)
    big = r.random() < 0.15
    span = 2000 if not big else 200000
    x0, y0 = r.randint(-span, span), r.randint(-span, span)
    x1, y1 = r.randint(-span, span), r.randint(-span, span)
    if x0 == x1 and y0 == y1:
        x1 += 1
    bend = r.choice([0, r.randint(-400, 400), r.randint(-3000, 3000)])
    steps = r.choice([r.randint(1, 60), r.randint(1, 400), 1, 2, 3])
    calls = [(0x0094c500, c, [x0, y0, x1, y1, bend, steps])]
    for _ in range(r.randint(0, 3 * steps + 2)):
        calls.append((0x0094c7b0, c, []))
    if r.random() < 0.3:
        calls.append((0x0094bc60, c, []))
        calls.append((0x0094bb80, c, []))
    return calls


GROUPS = {
    'rng': (gen_rng, 0.1),
    'rand-logged': (gen_rand_logged, 0.5),
    'attributes': (gen_attributes, 1.0),
    'rolls': (gen_rolls, 1.0),
    'sqrt': (gen_sqrt, 0.2),
    'curve': (gen_curve, 1.0),
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--n', type=int, default=2000, help='cases for a weight-1 group')
    ap.add_argument('--seed', type=int, default=1)
    ap.add_argument('--only')
    a = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    exe_sha = hashlib.sha256(open(EXE, 'rb').read()).hexdigest()
    mc = Machine()
    for name, (gen, weight) in GROUPS.items():
        if a.only and name != a.only:
            continue
        t0 = time.time()
        r = random.Random(f'{a.seed}:{name}')
        world = World(mc, r.randint(0, 2**32 - 1))
        rec = Recorder(world)
        cases, faults = [], 0
        target = max(1, int(a.n * weight))
        while len(cases) < target:
            calls = gen(rec, r)
            case, err = rec.run(calls)
            if case is None:
                # The original faulted (for example a division by zero).
                # Such inputs are counted and left out.
                faults += 1
                rec.reset()
                continue
            cases.append(case)
        doc = {
            'exe': '4.1.0', 'exe_sha256': exe_sha, 'group': name, 'heap_base': HEAP,
            'world': base64.b64encode(world.bytes).decode(),
            'cases': cases,
        }
        path = os.path.join(OUT, f'm1-{name}.json')
        with open(path, 'w') as f:
            json.dump(doc, f, separators=(',', ':'))
        print(f'{name}: {len(cases)} cases, {faults} skipped faults, {time.time() - t0:.1f}s -> {os.path.relpath(path, ROOT)}')


if __name__ == '__main__':
    main()
