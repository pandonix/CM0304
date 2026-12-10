"""P3-T1 fixture groups: one tick of the match loop MATCH::simulate
(008e3100, 4.1.0 008d88f0) on cm0304.exe 4.1.5, from real match states.

Worlds are snapshots of real replays (shadow.Match, the set-up shadow.py
uses) taken at the loop head 008e3142, the state between two ticks:
the kick-off, the ticks around goals, records (bookings, substitutions),
the period changes (half time, full time), the first ticks of every
restart kind and quiet ticks. On top of a snapshot the world puts the
stand-ins a plain machine needs, as groups_p3m7.FullWorld does: the
event-table stand-in of groups_p2l4, the tactic library of groups_p3e4
and msvcr71's qsort. A code-read guard allows simulate's two switch
tables (8e8798 and 8e87ac, see groups_p3m7.JUMP_TABLES) and every engine
function's own tables (groups_p3m4's wide guard).

A case is one call simulate(MATCH, mode, a3, a4, a5, a6): mostly mode 0
(-1, -1, -1, -1), which plays exactly one tick, and mode 5 with a6 = tick
+ 1, which plays the same tick the way the driver does (the two differ at
a period's end). The generators:
  real    the snapshot as it is, then with other draws (the match RANDOM
          at another index, scripted cells, threshold draws)
  gate    the engine version MATCH+6 at K-1, K and K+1 of every version
          gate of simulate (0xcc, 0xd1, 0xd4, 0xdb, 0xdc, 0xdd), on the
          worlds whose tick reaches that gate (found by a probe run)
  act     the action codes simulate compares (+0x8f4 == 0xd5 of the
          watched player at 8e4478, == 0x1a4 at 8e400f) at K-1, K, K+1,
          on the player the probe finds there
  period  a period's end forced (+0xa0, the referee's queued ticks, the
          pending bits), as first or extra time (+0x6c8 0x10 / 0x20, first
          or second half 0x40 / 0x80), with the rules bits, scores over one
          or two legs and golden goal steered as groups_p3sim does: half
          time, full time, extra time and its end, which no traced real
          match reaches
  shoot   the clock stopped at the stop tick with the shoot-out bits
          (0x40000 start, 0x80000 a kick, 0x100000 the end), taker lists,
          the side to kick, the shoot-out scores
A fixture file is one world, t4-p3sim2-<save>-<id>-t<tick>, with the
cases of every generator mixed (each case keeps its generator in "kind").
Fixture names start with t4- (oracle.test.js runs m* only;
src/test/sim-tick.test.js runs these). GROUPS stays empty so that a plain
gen_fixtures run does not spend its time here; TICK_GROUPS holds them.

  groups_p3sim2.py take [--save 222] [--id 1051] [--max 40]   snapshots -> copy/p3sim2/snaps/<save>-<id>/
  groups_p3sim2.py gen [--n 60] [--only t4-p3sim2-222-1051] [--kinds gate,act] [--seed 1]   fixtures
  groups_p3sim2.py cover [n] [prefix]          branch directions of simulate over the groups
  groups_p3sim2.py gates [n] [prefix]          each gate constant patched to K-1 / K+1 in the
                                               original: the cases whose result changes
"""
import base64
import collections
import glob
import gzip
import json
import os
import random
import struct
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p2l as L                                # noqa: E402
import groups_p2l4 as L4                              # noqa: E402
import groups_p3e as E                                # noqa: E402
import groups_p3e4 as E4                              # noqa: E402
import groups_p3m1 as M1                              # noqa: E402
import groups_p3m4 as M4                              # noqa: E402
import groups_p3m7 as M7                              # noqa: E402
import groups_p3sim as SIM                            # noqa: E402
from machine import ROOT, HEAP                        # noqa: E402

P_ = M1.P_
SIM415, SIM410 = 0x008e3100, 0x008d88f0
SIM_SIZE = 0x5695                     # to the last ret (008e8792), the tables follow
LOOP = 0x008e3142
FNS = {SIM415: (SIM410, SIM_SIZE, 'i32')}
RETURNS = dict(M7.RETURNS)
RETURNS[SIM410] = 'i32'
SIZES = {SIM415: SIM_SIZE}
SNAPS = os.path.join(ROOT, 'copy', 'p3sim2', 'snaps')
PREFIX = 't4-p3sim2-'
VERSION = 6                           # MATCH +6: the engine version (u16)

# simulate's own switch tables: 8e8798 (5 entries) and 8e87ac (6 entries)
JUMP_TABLES = [(0x008e8798, 0x008e87c3), (M7.JUMP_TABLES[0], M7.JUMP_TABLES[1])]

# Version gates of simulate: (address of the compare, K, operand width).
# All but 8e81d3 read "version >= K" (jb skips); 8e81d3 sets a flag when
# version < K. 8e4715 compares cx loaded from MATCH+6 one instruction before;
# 8e4773 compares the same cx again (reached from 8e4715 with no write to cx).
VERSION_GATES = [
    (0x008e39be, 0xd4), (0x008e4715, 0xdb), (0x008e4773, 0xdc), (0x008e4814, 0xdc), (0x008e61e4, 0xcc),
    (0x008e7610, 0xdc), (0x008e7bdb, 0xdc), (0x008e8176, 0xdd), (0x008e81d3, 0xd1), (0x008e81ee, 0xdc),
]
# Action-code compares (dword [eax + 0x8f4] == K): the player the probe
# finds in eax at the compare.
ACT_GATES = [(0x008e4478, 0xd5), (0x008e400f, 0x1a4)]


# -- snapshots ------------------------------------------------------------------------------
def pristine_image():
    path = os.path.join(oracle_lib.OUT, oracle_lib.IMAGE_FILE)
    if not os.path.exists(path):
        oracle_lib.write_image(oracle_lib.TargetMachine())
    return open(path, 'rb').read()


def pick_ticks(d, events, cap, rng, quiet=None):
    """tick -> why: every goal, record and period change, the first two
    ticks of each restart kind, kick-off and last tick, quiet ticks."""
    out = {}
    kinds = collections.Counter()
    for t, why in events:
        if 'restart' in why and not any(k in why for k in ('goal', 'record', 'period', 'shoot')):
            k = why
            kinds[k] += 1
            if kinds[k] > 2:
                continue
        out.setdefault(t, why)
    rows = d['rows']
    nq = quiet if quiet is not None else max(4, cap // 5)
    quiet = quiet_ticks = [r[0] for r in rows if r[0] not in out]
    for t in sorted(rng.sample(quiet_ticks, min(len(quiet_ticks), nq))):
        out.setdefault(t, 'quiet')
    if len(out) > cap:
        keep = [t for t, w in out.items() if w in ('first', 'last') or any(k in w for k in ('goal', 'period', 'record'))]
        rest = [t for t in out if t not in keep]
        keep += rng.sample(rest, max(0, cap - len(keep)))
        out = {t: out[t] for t in sorted(keep)[:max(cap, len(keep))]}
    return out


def take(save, mid, cap=40, seed=1, quiet=None):
    """Snapshots at the loop head of the chosen ticks of one real match."""
    import shadow
    import tick_shadow as TS
    oracle_lib.set_target('4.1.5')
    comp = shadow.DEFAULT_COMPETITION.get(save, {})
    d = TS.scan(save, mid, comp)
    chosen = pick_ticks(d, TS.events(d), cap, random.Random(f'{seed}:{save}:{mid}'), quiet)
    base = pristine_image()
    out_dir = os.path.join(SNAPS, f'{save}-{mid}')
    os.makedirs(out_dir, exist_ok=True)
    mt = shadow.Match(save, mid, comp)
    taken = []

    def head(uc, addr, size, _):
        mc, m = mt.mc, mt.m
        t = mc.i32(m + 0xb0)
        if t not in chosen or t in {x[0] for x in taken}:
            return
        from unicorn.x86_const import UC_X86_REG_ESP
        img = mc.read(oracle_lib.IMAGE_LO, oracle_lib.IMAGE_HI - oracle_lib.IMAGE_LO)
        doc = {'format': 'p3sim2-snap-1', 'save': save, 'id': mid, 'tick': t, 'why': chosen[t],
               'clock': mc.i32(m + 0xac), 'flags': mc.u32(m + 0x6c8), 'match': m,
               'esp': uc.reg_read(UC_X86_REG_ESP), 'brk': mc.brk,
               'sizes': sorted([a, n] for a, n in mc.sizes.items()),
               'heap': oracle_lib.b64gz(mc.read(HEAP, mc.brk - HEAP)),
               'image_changes': oracle_lib.diff(base, img, oracle_lib.IMAGE_LO)}
        path = os.path.join(out_dir, f't{t:06d}.json')
        with open(path + '.tmp', 'w') as f:
            json.dump(doc, f, separators=(',', ':'))
        os.replace(path + '.tmp', path)
        taken.append((t, chosen[t]))
    t0 = time.time()
    res = mt.play(loop_head=head)
    print(f'{save}/{mid}: {len(taken)} snapshots of {len(chosen)} chosen, {time.time() - t0:.0f} s, result {res}')
    return taken


def snap_files():
    return sorted(glob.glob(os.path.join(SNAPS, '*', 't*.json')))


_SNAP_CACHE = {}


def load_snap(path):
    if path not in _SNAP_CACHE:
        d = json.load(open(path))
        d['heap_bytes'] = gzip.decompress(base64.b64decode(d['heap']))
        _SNAP_CACHE.clear()
        _SNAP_CACHE[path] = d
    return _SNAP_CACHE[path]


# -- worlds ---------------------------------------------------------------------------------
def guard_code_reads(mc):
    """groups_p3m4's wide guard (a function's own tables up to 0x1000 past
    its end) with simulate's and 008d6f00's switch tables named."""
    import bisect  # noqa: F401
    from unicorn import UC_HOOK_MEM_READ
    from unicorn.x86_const import UC_X86_REG_EIP
    owner = M4._function_ranges()

    def hook(uc, access, addr, size, value, _):
        eip = uc.reg_read(UC_X86_REG_EIP)
        if abs(addr - eip) <= 0x1000 or any(lo <= addr <= hi for lo, hi in JUMP_TABLES):
            return
        f = owner(eip)
        if f and f[0] <= addr < f[0] + f[1] + 0x1000:
            return
        mc.fault = f'reads code memory {addr:#x} as data from eip {eip:#x}'
        uc.emu_stop()
    mc.uc.hook_add(UC_HOOK_MEM_READ, hook, begin=0x00401000, end=oracle_lib.IMAGE_LO - 1)


class TickBase(M1.SnapM5):
    """The heap and globals of a real match at the loop head of one tick
    (a snapshot of `take`)."""
    SNAP = None

    def build(self):
        mc = self.mc
        s = load_snap(self.SNAP)
        for a, hx in s['image_changes']:
            mc.write(a, bytes.fromhex(hx))
        heap = s['heap_bytes']
        mc.write(HEAP, heap)
        mc.brk = s['brk']
        mc.sizes = {a: n for a, n in s['sizes']}
        self.snap_tick, self.snap_why = s['tick'], s['why']
        self.call = {'fn': f'{SIM415:08x}', 'ecx': s['match'], 'args': [0, -1, -1, -1, -1]}
        self.match = m = s['match']
        self.teams = [mc.u32(m + 0x88), mc.u32(m + 0x8c)]
        self.squads = [M1.squad(mc, t) for t in self.teams]
        self.players = []
        for t in self.teams:
            for j in range(min(mc.i32(t + 0x568), 64)):
                p = mc.u32(t + 0x534 + 4 * j)
                if p:
                    self.players.append(p)
        self.managers = [mc.u32(t + 0x444) for t in self.teams]
        self.tactics = [g + 0x8f0 for g in self.managers if g]
        self.officials = [q for q in (mc.u32(m + 0x70), mc.u32(m + 0x74), mc.u32(m + 0x78)) if q]
        self.cells = mc.alloc(0x40)
        self.buf = mc.alloc(0x400)

    def find_match(self, case):
        return self.match


class TickWorld(E4.LibWorld, L4.EventWorld, TickBase):
    """TickBase with groups_p3m7.FullWorld's stand-ins."""

    def build(self):
        keep = L4.guard_code_reads
        L4.guard_code_reads = guard_code_reads
        try:
            super().build()
        finally:
            L4.guard_code_reads = keep
        mc = self.mc
        crt = E.P1M.PE(E.P1M.MSVCR)
        img = crt.image()
        mc.uc.mem_map(crt.image_base, E.P1M.align(len(img)))
        mc.uc.mem_write(crt.image_base, bytes(img))
        mc.write(E.SnapQsort.QSORT_IAT, E.P1M.QSORT.to_bytes(4, 'little'))
        self.reach = None          # gate addresses the unchanged tick reaches (probe, on demand)


def tick_world(path):
    name = os.path.basename(os.path.dirname(path)) + '-' + os.path.basename(path)[:-5]
    return type(f'TickWorld_{name}', (TickWorld,), {'SNAP': path})


# -- probes ---------------------------------------------------------------------------------
def probe(rec, call, addrs, regs=('eax',)):
    """Run the call in the original without recording it; {address: [values
    of the registers at each pass]} for the given addresses; memory goes
    back to the case's writes (groups_p2l.probe_draws's way)."""
    from unicorn import UC_HOOK_CODE
    from unicorn import x86_const as X
    mc = rec.mc
    seen = collections.defaultdict(list)
    rid = [getattr(X, f'UC_X86_REG_{r.upper()}') for r in regs]

    def hook(uc, addr, size, _):
        if addr in addrs and len(seen[addr]) < 8:
            seen[addr].append(tuple(uc.reg_read(r) for r in rid))
    hs = [mc.uc.hook_add(UC_HOOK_CODE, hook, begin=a, end=a) for a in addrs]
    fn, ecx, args = call
    try:
        mc.call(fn, args, ecx=ecx)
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
    return seen


def reach(rec):
    """Gates and action compares the world's unchanged tick reaches (cached
    per world)."""
    w = rec.w
    if w.reach is None:
        addrs = [a for a, _ in VERSION_GATES] + [a for a, _ in ACT_GATES]
        saved = rec.writes
        rec.writes = []
        try:
            w.reach = set(probe(rec, (SIM410, w.match, [0, -1, -1, -1, -1]), addrs))
        finally:
            rec.writes = saved
    return w.reach


# -- the call ---------------------------------------------------------------------------------
def tick_call(rec, r, p_driver=0.35):
    """simulate's call: mode 0 mostly, else the driver's mode 5 stopped
    after this tick (a6 = tick + 1); now and then another mode stopped the
    same way (1, 2, 3, 4, 6 with a period and a span, 8)."""
    m = rec.w.match
    t = rec.mc.i32(m + 0xb0)
    k = r.random()
    if k < 1 - p_driver - 0.1:
        return (SIM410, m, [0, -1, -1, -1, -1])
    if k < 1 - 0.1:
        return (SIM410, m, [5, -1, -1, -1, t + 1])
    mode = r.choice([1, 2, 3, 4, 6, 6, 7, 8])
    a3, a4, a5 = (r.choice([-1, 0, 1, 2, 3, 4]), r.choice([0, 1, 45, 90]), r.choice([0, 1, 30])) if mode == 6 else (-1, -1, -1)
    return (SIM410, m, [mode, a3, a4, a5, t + 1])


def finish(rec, r, call, p_draws=0.7):
    rec.p2l2_mask = M7.padded_persons(rec.mc, rec.w.match)
    if not P_(r, p_draws):
        return [call]
    k = r.random()
    if k < 0.6:
        L.reseed(rec, r, L.MATCH_RANDOM)
    elif k < 0.9:
        L.scripted_draws(rec, r, L.MATCH_RANDOM, k=24, zero=r.choice([0.2, 0.5, 0.8]))
    else:
        L.boundary_draws(rec, r, call, 1)
    return [call]


# -- generators -------------------------------------------------------------------------------
def gen_real(rec, r):
    return finish(rec, r, tick_call(rec, r), p_draws=0.6)


def gen_gate(rec, r):
    """The version at K-1, K, K+1 of a gate the world's tick reaches (any
    gate if it reaches none)."""
    hit = reach(rec)
    gates = [g for g in VERSION_GATES if g[0] in hit] or VERSION_GATES
    _, k = r.choice(gates)
    rec.i16(rec.w.match + VERSION, k + r.choice([-1, 0, 1]))
    return finish(rec, r, tick_call(rec, r), p_draws=0.5)


def gen_act(rec, r):
    """The action code of the player a compare reads, at K-1, K, K+1."""
    hit = reach(rec)
    gates = [g for g in ACT_GATES if g[0] in hit]
    call = tick_call(rec, r, p_driver=0.3)
    if gates:
        addr, k = r.choice(gates)
        vals = probe(rec, call, [addr])[addr]
        if vals:
            p = vals[0][0]
            rec.i32(p + 0x8f4, k + r.choice([-1, 0, 1]))
    return finish(rec, r, call, p_draws=0.4)


PERIODS = [0x10 | 0x40, 0x10 | 0x80, 0x20 | 0x40, 0x20 | 0x80]


def force_period_end(rec, r):
    """The period's end tick reached: +0xa0 (with +0xb4 the stoppage) at or
    before now, the referee's queued ticks and the restart tick behind,
    stoppage drawn or not; or a pending end bit (0x8000000 / 0x10000000)
    with the stop tick +0xbc either side of now."""
    mc, m = rec.mc, rec.w.match
    t = mc.i32(m + 0xb0)
    pick = r.choice
    rec.i32(m + 0xb4, pick([0, 0, 1, 40, -3]))
    rec.i32(m + 0xa0, t - mc.i32(m + 0xb4) - pick([1, 1, 2, 60, 500, 0, -1]))
    for o in (0x100, 0x104, 0x108, 0x10c):
        if P_(r, 0.8):
            rec.i32(m + o, t - pick([0x31, 0x40, 1, 0x30, 0x2f]))
    rec.i8(m + 0xb8, pick([0, 1, 1]))
    if P_(r, 0.7):
        rec.i32(m + 0x5edc, t - pick([0x29, 0x28, 100, 1]))
        rec.i32(m + 0x5ed0, t - pick([9, 8, 100]))
    if P_(r, 0.6):
        rec.i32(m + 0x1f8, 0)


def gen_period(rec, r):
    """A period's end in first or extra time (half time, full time, the
    start and the end of extra time), with the rules, the scores over one
    or two legs, golden goal and the injured steered as groups_p3sim does."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    f = mc.u32(m + 0x6c8)
    f = (f & ~0x180000f0 & ~0x1c0000) | 0x20000 | pick(PERIODS)
    if P_(r, 0.15):
        f |= pick([0x8000000, 0x10000000])
        rec.i32(m + 0xbc, mc.i32(m + 0xb0) + pick([-1, 0, 1]))
    if P_(r, 0.2):
        f ^= pick([0x200, 0x400, 1, 2, 0x4000000])
    rec.i32(m + 0x6c8, f)
    force_period_end(rec, r)
    SIM.set_rules(rec, r, ((0x20, 0.4), (8, 0.5), (2, 0.3), (0x10, 0.3), (0x40, 0.3), (0x100, 0.3),
                           (0x80, 0.4), (0x400, 0.4), (1, 0.4), (4, 0.3)))
    rec.i8(m + 0x6cd, 1 if P_(r, 0.15) else 0)
    SIM.set_scores(rec, r, 0.6)
    SIM.injured(rec, r)
    SIM.empty_events(rec, r, 0.1)
    if P_(r, 0.3):
        rec.i16(m + VERSION, pick([0xd3, 0xd4, 0xd5, 0xdb, 0xdc, 0xdd, 0xde]))
    return finish(rec, r, tick_call(rec, r, p_driver=0.5), p_draws=0.5)


def gen_shoot(rec, r):
    """The shoot-out: the clock stopped (0x4020000 clear) at the stop tick,
    with 0x40000 (it starts), 0x80000 (a kick) or 0x100000 (it ends);
    taker lists, the side to kick, the last taker, the kicks-left and
    shoot-out score bytes."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    t = mc.i32(m + 0xb0)
    f = mc.u32(m + 0x6c8) & ~(0x4020000 | 0x1c0000 | 0x18000000)
    f |= pick([0x40000, 0x80000, 0x80000, 0x80000, 0x100000])
    if P_(r, 0.2):
        f |= pick([0x40000, 0x80000, 0x100000])
    f = (f & ~0xf0) | pick([0x20 | 0x80, 0x20 | 0x80, 0x10 | 0x80])
    rec.i32(m + 0x6c8, f)
    rec.i32(m + 0xbc, t - pick([0, 0, 1, 5, -1]))
    if mc.i32(m + 0x4318c) == -1 or P_(r, 0.1):
        rec.i32(m + 0x4318c, pick([0, 1, 2]))
    sq = SIM.squads(mc, w)
    allp = [q for s in sq for q in s]
    rec.i32(m + 0x42690, pick([0, 1]))
    for tm, s in zip(w.teams, sq):
        SIM.taker_list(rec, r, tm, s)
        rec.i8(tm + 0x4b2, pick([0, 0, 1, 3, 5]))
        a = pick([0, 1, 2, 3, 4, 5])
        rec.i8(tm + 0x4b1, a)
    if P_(r, 0.4):
        rec.i8(w.teams[1] + 0x4b1, mc.u8(w.teams[0] + 0x4b1) + pick([-1, 0, 1]))
    rec.i32(m + 0x42698, pick(allp) if allp and P_(r, 0.7) else 0)
    rec.i8(m + 0x4268c, pick([0, 1]))
    rec.i8(m + 0x42694, pick([1, 1, 0]))
    for o in (0x42695, 0x42696, 0x42697):
        if P_(r, 0.3):
            rec.i8(m + o, r.getrandbits(8))
    if P_(r, 0.5):
        rec.i32(m + 0xc4, t + pick([0, 1, 40, 100, -5]))
    SIM.set_rules(rec, r, ((0x20, 0.4), (8, 0.3), (2, 0.5), (0x10, 0.5)))
    SIM.set_scores(rec, r, 0.7)
    return finish(rec, r, tick_call(rec, r, p_driver=0.5), p_draws=0.5)


RUNNING = 0x00d2a98f          # global byte: 0 stops the loop at once


def gen_edge(rec, r):
    """The loop's own exits: the state bits 4 / 8 (no tick at all), the
    global run flag off, a tick past 96000 (abandoned), the stand-in
    clock -1 with the clock stopped, the stop tick either side of now."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    k = r.random()
    if k < 0.2:
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | pick([4, 8, 0xc]))
    elif k < 0.35:
        rec.i8(RUNNING, 0)
    elif k < 0.55:
        rec.i32(m + 0xb0, pick([96000, 96001, 96002, 0x7fffffff]))
    else:
        f = mc.u32(m + 0x6c8) & ~0x4020000
        if P_(r, 0.3):
            f |= pick([0x40000, 0x80000, 0x100000])
        rec.i32(m + 0x6c8, f)
        if P_(r, 0.5):
            rec.i32(m + 0x4318c, -1)
        rec.i32(m + 0xbc, mc.i32(m + 0xb0) + pick([-1, 0, 1, 50]))
    return finish(rec, r, tick_call(rec, r), p_draws=0.3)


FUZZ_BITS = [0x1, 0x2, 0x200, 0x400, 0x800, 0x1000, 0x2000, 0x4000, 0x8000, 0x8000000, 0x10000000, 0x4000000, 0x20000]


def gen_fuzz(rec, r):
    """Play-state fields moved together: state bits, the restart's team,
    kind, tick and spot, the side in possession, the next and last step
    ticks, the remembered players (taker, fetcher, last touches), the ball
    kind, golden goal, the injured."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    t = mc.i32(m + 0xb0)
    allp = [q for s in w.squads for q in s] or [0]
    for _ in range(r.randint(1, 4)):
        f = mc.u32(m + 0x6c8) ^ pick(FUZZ_BITS)
        rec.i32(m + 0x6c8, f)
    if P_(r, 0.5):
        rec.i32(m + 0x5ec4, pick(list(range(0, 16)) + [1, 2, 3, 4, 5]))
        rec.i32(m + 0x5ec0, pick(w.teams + [0]))
    if P_(r, 0.4):
        rec.i32(m + 0x5ed4, pick([0, 1, -1]))
    if P_(r, 0.5):
        rec.i32(m + 0xbc, t + pick([-1, 0, 1, 8, 0x50]))
    if P_(r, 0.3):
        rec.i32(m + 0xc0, t - pick([0, 1, 8, 100]))
    if P_(r, 0.4):
        rec.i32(m + 0x5edc, t + pick([-0x29, -0x28, -1, 0, 1, 40]))
    if P_(r, 0.3):
        rec.i32(m + 0x5ed0, t + pick([-9, -8, -7, 0]))
    for o in (0x42424, 0x4269c, 0x42408, 0x423f8, 0x423dc, 0x42420):
        if P_(r, 0.2):
            rec.i32(m + o, pick(allp + [0]))
    if P_(r, 0.2):
        rec.i32(mc.u32(m + 0x68) + 0x3f10, pick([0x137, 0x138, 0x139, 0x13a, 0x13b, 0x13c, 0]))
    if P_(r, 0.15):
        rec.i8(m + 0x6cd, 1)
    if P_(r, 0.2):
        SIM.injured(rec, r)
    if P_(r, 0.2):
        rec.i32(m + 0x48, pick([0, 1]))
    if P_(r, 0.2):
        rec.i16(m + VERSION, pick([0xcb, 0xcc, 0xd0, 0xd1, 0xd3, 0xd4, 0xda, 0xdb, 0xdc, 0xdd, 0xde]))
    return finish(rec, r, tick_call(rec, r), p_draws=0.6)


# -- groups -----------------------------------------------------------------------------------
GROUPS = {}            # gen_fixtures.py: nothing (see the module doc)
TICK_GROUPS = {}
# generator -> share of a world's cases
KINDS = {'real': (gen_real, 2.0), 'gate': (gen_gate, 3.0), 'act': (gen_act, 1.0),
         'period': (gen_period, 3.0), 'shoot': (gen_shoot, 3.0), 'edge': (gen_edge, 0.6),
         'fuzz': (gen_fuzz, 4.0)}
ONLY_KINDS = None      # gen --kinds: a subset


def gen_mix(rec, r):
    """One world, every generator: a kind drawn by its share; the case
    keeps it (case['kind'])."""
    kinds = [k for k in KINDS if ONLY_KINDS is None or k in ONLY_KINDS]
    k = r.choices(kinds, [KINDS[x][1] for x in kinds])[0]
    rec.kind = k
    return KINDS[k][0](rec, r)


# A plain machine's heap is HEAP_SIZE (64 MB) and the recorder tracks only
# that much; a replay's heap only grows (free is a no-op), and the last
# half hour of a long match outgrows it. Those snapshots are left out.
MAX_BRK = HEAP + 0x04000000 - oracle_lib.HEAP_SLACK


def _add_groups():
    for f in snap_files():
        with open(f) as fh:
            head = fh.read(4096)
        at = head.find('"brk":')
        if at >= 0 and int(head[at + 6:head.find(',', at)]) > MAX_BRK:
            continue
        key = os.path.basename(os.path.dirname(f)) + '-' + os.path.basename(f)[:-5]
        TICK_GROUPS[f'{PREFIX}{key}'] = (tick_world(f), gen_mix, 1.0)


_add_groups()


# -- generation, coverage, gate checks ------------------------------------------------------
def track_python_writes(rec):
    """The machine's Python stand-ins (realloc's copy, memmove, ...) write
    with mc.write, which the recorder's write hooks do not see: a page only
    such a stand-in writes (the random logger's array grown by realloc into
    fresh memory) would be left out of the case's changes. Mark those pages
    dirty too."""
    mc = rec.mc
    if getattr(mc, 'p3sim2_tracked', False):
        return rec
    plain = mc.write

    def write(addr, data):
        plain(addr, data)
        n = len(data)
        if n and (HEAP <= addr < HEAP + 0x04000000 or oracle_lib.IMAGE_LO <= addr < oracle_lib.IMAGE_HI):
            for pg in range(addr >> 12, ((addr + n - 1) >> 12) + 1):
                rec.dirty.add(pg)
    mc.write = write
    mc.p3sim2_tracked = True
    return rec


def generate(n, only=None, seed=1, gates=False, limit=None):
    """gen_fixtures' loop over TICK_GROUPS (or, with gates, the mutant
    check of each case instead of writing fixtures)."""
    from oracle_lib import Recorder, TargetMachine, write_fixture, write_image
    write_image(TargetMachine())
    kills = collections.Counter()
    runs = collections.Counter()
    nondet = 0
    names = [g for g in TICK_GROUPS if not only or g.startswith(only)]
    if limit:
        names = names[:limit]
    for name in names:
        world_cls, gen, weight = TICK_GROUPS[name]
        t0 = time.time()
        mc = TargetMachine()
        r = random.Random(f'{seed}:{name}')
        world = world_cls(mc, r)
        rec = track_python_writes(Recorder(world, RETURNS))
        cases, faults, why = [], 0, collections.Counter()
        target = max(1, int(n * weight))
        while len(cases) < target:
            calls = gen(rec, r)
            writes = list(rec.writes)
            case, err = rec.run(calls)
            if case is None:
                faults += 1
                why[err.split(':')[-1].strip()[:60]] += 1
                if faults > 10 * target:
                    print(f'{name}: too many faults, {why.most_common(3)}')
                    break
                continue
            case['kind'] = getattr(rec, 'kind', None)
            cases.append(case)
            if gates:
                nondet += gate_check(rec, writes, calls, case, kills, runs)
        gpath = os.path.join(GUIDED, f'{name}.json')
        if os.path.exists(gpath) and ONLY_KINDS is None:
            # the guided recipes of this world (see guide)
            _sane_setup(rec)
            for recipe in json.load(open(gpath)):
                bad = _bad_recipe(rec, recipe)
                if bad:
                    print(f'{name}: a guided recipe {bad}, left out')
                    continue
                calls = _replay(rec, recipe)
                if not _sane_before(rec):
                    rec.reset()
                    print(f'{name}: a guided recipe changes the padding mask, left out')
                    continue
                world.p3sim2_far[0] = 0
                case, err = _safe_run(rec, calls)
                if case is None or world.p3sim2_far[0]:
                    print(f'{name}: a guided recipe fails or reads past the fixture heap, left out: {(err or "")[:80]}')
                    continue
                case['kind'] = 'guided'
                cases.append(case)
                if gates:
                    nondet += gate_check(rec, recipe['writes'], calls, case, kills, runs)
        if gates:
            continue
        if cases:
            write_fixture(name, world, cases)
        print(f'{name}: {len(cases)} cases, {faults} faults {dict(why.most_common(3)) if why else ""}, '
              f'{time.time() - t0:.1f}s', flush=True)
    if gates:
        print(f'gate mutants (cases whose result changes / cases run); control reruns that differ '
              f'(left out): {nondet} {dict(NONDET)}')
        for (addr, k, v) in sorted(runs):
            print(f'  {addr:08x} K={k:#x} -> {v:#x}: killed by {kills[(addr, k, v)]} of {runs[(addr, k, v)]}')


def _patch_sites():
    """{(addr, K, V): (imm address, bytes for V)} of every gate mutant
    (K -> K-1 and K -> K+1)."""
    from capstone import Cs, CS_ARCH_X86, CS_MODE_32
    from pe import PE
    pe = PE(oracle_lib.TARGET_EXE)
    img = pe.image()
    cs = Cs(CS_ARCH_X86, CS_MODE_32)
    out = {}
    for addr, k in VERSION_GATES + ACT_GATES:
        code = bytes(img[addr - pe.image_base: addr - pe.image_base + 16])
        ins = next(cs.disasm(code, addr))
        raw = bytes(ins.bytes)
        width = 2 if raw[0] == 0x66 else 4
        imm = k.to_bytes(width, 'little')
        off = raw.rfind(imm)
        assert off > 0 and off + width == len(raw), f'{addr:#x}: {ins.mnemonic} {ins.op_str}'
        for v in (k - 1, k + 1):
            out[(addr, k, v)] = (addr + off, v.to_bytes(width, 'little'), imm)
    return out


_SITES = None


NONDET = collections.Counter()


def gate_check(rec, writes, calls, case, kills, runs):
    """Rerun the case once unchanged (control) and once per gate mutant of
    the original (the constant patched in the code)."""
    global _SITES
    if _SITES is None:
        _SITES = _patch_sites()
    mc = rec.mc

    def rerun():
        for a, hx in writes:
            rec.put(a, bytes.fromhex(hx))
        c, _ = rec.run(calls)
        return c

    def same(c):
        return c is not None and c['changes'] == case['changes'] and \
            [x['ret'] for x in c['calls']] == [x['ret'] for x in case['calls']]
    if not same(rerun()):
        # the case does not repeat itself: its mutant reruns would count
        # as kills whatever the gate does, so it is left out
        NONDET[case.get('kind')] += 1
        return 1
    bad = 0
    for key, (at, new, old) in _SITES.items():
        mc.write(at, new)
        mc.uc.ctl_flush_tb()
        try:
            c = rerun()
        finally:
            mc.write(at, old)
            mc.uc.ctl_flush_tb()
        runs[key] += 1
        if not same(c):
            kills[key] += 1
    return bad


def cover(n, prefix):
    saved = (dict(M1.GROUPS), dict(M1.FNS), dict(M1.RETURNS))
    M1.GROUPS.clear()
    M1.GROUPS.update(TICK_GROUPS)
    M1.FNS.update(FNS)
    M1.RETURNS.update(RETURNS)
    try:
        M1.cover(SIM415, n, prefix)
    finally:
        M1.GROUPS.clear()
        M1.GROUPS.update(saved[0])


# -- guided cases and fixture coverage (P3-SIM4) ------------------------------------------
# The generators above leave branch directions and gate mutants of simulate
# that random variation of a snapshot rarely reaches. `guide` searches for
# cases that reach them: starting from a fixture case (or a fresh generated
# one) it rewrites 1..4 fields simulate itself reads in that case (a read
# hook on simulate's own instructions) with values around the constants
# simulate compares against, the tick, the persons and flags, and keeps the
# case when the original takes a branch direction no case took before or
# when a gate mutant (the compare constant moved by one in the original)
# changes its result. Kept cases are stored as recipes (the writes and the
# call) in copy/p3sim2/guided/<group>.json; `gen` appends them to the
# world's fixture (kind 'guided'). `fcover` measures branch directions and
# gate mutant kills over the fixture files themselves.
GUIDED = os.path.join(ROOT, 'copy', 'p3sim2', 'guided')
GATE_AT = {a: (k, 'ver') for a, k in VERSION_GATES}
GATE_AT.update({a: (k, 'act') for a, k in ACT_GATES})
NO_FUZZ = (8,)                        # MATCH +8 quick-result mode (not ported, decision S1)
READ_ONLY_END = 0x00d09000            # .text and .rdata end here: constants are not fuzzed


def _bad_recipe(rec, recipe):
    """Why a stored recipe is left out: a write to the exe's code or
    constants (a NaN constant makes _ftol2 return 0x80000000 where the JS
    ftol throws; no game state does that), or the goal side +0x3ef0 of the
    ball set to 1 (no team: the original reads stack memory through it)."""
    ball = rec.mc.u32(rec.w.match + 0x68)
    for a, hx in recipe['writes']:
        if 0x00400000 <= a < READ_ONLY_END:
            return 'writes read-only data'
        if a == ball + 0x3ef0 and int.from_bytes(bytes.fromhex(hx), 'little') == 1:
            return 'ball +0x3ef0 = 1'
    return None


def _sim_consts():
    from capstone import Cs, CS_ARCH_X86, CS_MODE_32
    from pe import PE
    import re
    pe = PE(oracle_lib.TARGET_EXE)
    img = pe.image()
    code = bytes(img[SIM415 - pe.image_base: SIM415 - pe.image_base + SIM_SIZE])
    out = set()
    for ins in Cs(CS_ARCH_X86, CS_MODE_32).disasm(code, SIM415):
        if ins.mnemonic in ('cmp', 'test', 'sub', 'add', 'and', 'or'):
            mt = re.search(r', (-?0x[0-9a-f]+|-?\d+)$', ins.op_str)
            if mt:
                v = int(mt.group(1), 0)
                if -0x10000 < v < 0x100000:
                    out.add(v)
    return sorted(out)


_CMPS = None


def _cmps():
    """simulate's cmp instructions: {address: (operand, operand)}, each
    operand ('reg', unicorn reg, bytes) / ('mem', base, index, scale, disp,
    bytes) / ('imm', value, bytes)."""
    global _CMPS
    if _CMPS is not None:
        return _CMPS
    from capstone import Cs, CS_ARCH_X86, CS_MODE_32
    from capstone import x86_const as CX
    from unicorn import x86_const as UX
    from pe import PE
    pe = PE(oracle_lib.TARGET_EXE)
    img = pe.image()
    code = bytes(img[SIM415 - pe.image_base: SIM415 - pe.image_base + SIM_SIZE])
    cs = Cs(CS_ARCH_X86, CS_MODE_32)
    cs.detail = True

    def reg(r):
        return getattr(UX, f'UC_X86_REG_{cs.reg_name(r).upper()}') if r else None
    out = {}
    for ins in cs.disasm(code, SIM415):
        if ins.mnemonic != 'cmp':
            continue
        ops = []
        for o in ins.operands:
            if o.type == CX.X86_OP_REG:
                ops.append(('reg', reg(o.reg), o.size))
            elif o.type == CX.X86_OP_IMM:
                ops.append(('imm', o.imm, o.size))
            else:
                ops.append(('mem', reg(o.mem.base), reg(o.mem.index), o.mem.scale, o.mem.disp, o.size))
        out[ins.address] = tuple(ops)
    _CMPS = out
    return out


def _signed(v, n):
    v &= (1 << (8 * n)) - 1
    return v - (1 << (8 * n)) if v >> (8 * n - 1) else v


class SimProbe:
    """Hooks on simulate's own code during runs: branch directions taken,
    the value each gate compares (version gates: MATCH+6; action gates: the
    player's +0x8f4), every cmp whose operands differ by -1, 0 or 1 (a
    boundary: the case can tell < from <= and K from K+-1 there), and,
    when `reads` is set, the memory simulate's own instructions read
    (address, size)."""

    def _val(self, uc, o):
        if o[0] == 'imm':
            return _signed(o[1], o[2])
        if o[0] == 'reg':
            return _signed(uc.reg_read(o[1]), o[2])
        _, b, i, sc, disp, n = o
        a = (uc.reg_read(b) if b else 0) + (uc.reg_read(i) * sc if i else 0) + disp
        return _signed(int.from_bytes(uc.mem_read(a & 0xffffffff, n), 'little'), n)

    def __init__(self, mc, match, jumps):
        from unicorn import UC_HOOK_CODE, UC_HOOK_MEM_READ
        from unicorn.x86_const import UC_X86_REG_EAX, UC_X86_REG_EIP
        self.mc, self.m, self.jumps = mc, match, jumps
        self.dirs, self.gates, self.reads, self.prev = set(), set(), None, None
        self.bounds, self.cmps = set(), _cmps()
        self._eax, self._eip = UC_X86_REG_EAX, UC_X86_REG_EIP
        mc.uc.hook_add(UC_HOOK_CODE, self._code, begin=SIM415, end=SIM415 + SIM_SIZE)
        for lo, hi in ((HEAP, HEAP + 0x04000000 - 1), (oracle_lib.IMAGE_LO, oracle_lib.IMAGE_HI - 1)):
            mc.uc.hook_add(UC_HOOK_MEM_READ, self._read, begin=lo, end=hi)

    def start(self, reads=False):
        self.dirs, self.gates, self.bounds, self.prev = set(), set(), set(), None
        self.reads = {} if reads else None

    def _code(self, uc, addr, size, _):
        p = self.prev
        if p in self.jumps:
            self.dirs.add((p, addr))
        self.prev = addr
        c = self.cmps.get(addr)
        if c:
            try:
                d = self._val(uc, c[0]) - self._val(uc, c[1])
            except Exception:
                d = None
            if d is not None and -1 <= d <= 1:
                self.bounds.add((addr, d))
        g = GATE_AT.get(addr)
        if g:
            k, kind = g
            try:
                if kind == 'ver':
                    v = int.from_bytes(uc.mem_read(self.m + VERSION, 2), 'little')
                else:
                    v = int.from_bytes(uc.mem_read(uc.reg_read(self._eax) + 0x8f4, 4), 'little')
                self.gates.add((addr, v - k))
            except Exception:
                pass

    def _read(self, uc, access, addr, size, value, _):
        if self.reads is not None and SIM415 <= uc.reg_read(self._eip) < SIM415 + SIM_SIZE:
            self.reads.setdefault(addr, size)


def _mutants_for(addr, d):
    """Gate mutants (addr, K, V) whose compare differs from the original's
    for a compared value K + d."""
    k, kind = GATE_AT[addr]
    if kind == 'ver':
        return [(addr, k, k + 1)] if d == 0 else [(addr, k, k - 1)] if d == -1 else []
    return [(addr, k, k + 1), (addr, k, k - 1)] if d == 0 else [(addr, k, k + d)] if d in (-1, 1) else []


def _safe_run(rec, calls):
    """rec.run, with a fuzzed state that breaks the recorder's own reads
    after the call (the padding mask walks the teams) counted as a fault."""
    try:
        return rec.run(calls)
    except Exception as e:          # noqa: BLE001
        try:
            rec.reset()
        except Exception:          # noqa: BLE001  (a write outside tracked memory: the world is spoilt)
            rec.poisoned = True
            rec.dirty, rec.writes = set(), []
        return None, f'recorder: {e}'


def _reset(rec):
    try:
        rec.reset()
    except Exception:          # noqa: BLE001  (a write outside tracked memory: the world is spoilt)
        rec.poisoned = True
        rec.dirty, rec.writes = set(), []


def _same(c, case):
    return c is not None and c['changes'] == case['changes'] and \
        [x['ret'] for x in c['calls']] == [x['ret'] for x in case['calls']]


def _kill_check(rec, writes, calls, case, hits, kills, sites, want=None):
    """Run the case once per gate mutant its compares make differ; the
    mutants (keys) whose result changes."""
    mc = rec.mc
    out = []
    for addr, d in sorted(hits):
        for key in _mutants_for(addr, d):
            if want is not None and kills.get(key, 0) >= want:
                continue
            at, new, old = sites[key]
            mc.write(at, new)
            mc.uc.ctl_flush_tb()
            try:
                for a, hx in writes:
                    rec.put(a, bytes.fromhex(hx))
                c, _ = _safe_run(rec, calls)
            finally:
                mc.write(at, old)
                mc.uc.ctl_flush_tb()
            if not _same(c, case):
                out.append(key)
    return out


def _fixture_cases(name):
    path = os.path.join(oracle_lib.OUT, f'{name}.json')
    if not os.path.exists(path):
        return []
    doc = json.load(open(path))
    return [{'writes': c['writes'], 'calls': [[SIM410, x['ecx'], x['args']] for x in c['calls']],
             'kind': c.get('kind')} for c in doc['cases']]


def _world(name):
    from oracle_lib import Recorder, TargetMachine
    world_cls = TICK_GROUPS[name][0]
    mc = TargetMachine()
    w = world_cls(mc, random.Random(f'1:{name}'))
    return w, track_python_writes(Recorder(w, RETURNS))


def _sane_setup(rec):
    """Install (once per world) a hook counting reads past the heap the
    fixture carries (the world plus HEAP_SLACK; the JS memory ends there),
    and remember whose history padding the unchanged world masks."""
    from unicorn import UC_HOOK_MEM_READ
    w = rec.w
    if getattr(w, 'p3sim2_far', None) is None:
        lo = HEAP + len(w.bytes) + oracle_lib.HEAP_SLACK
        w.p3sim2_far = [0]

        def hook(uc, access, addr, size, value, _):
            w.p3sim2_far[0] += 1
        rec.mc.uc.hook_add(UC_HOOK_MEM_READ, hook, begin=lo, end=HEAP + 0x04000000 - 1)
        w.p3sim2_clean = sorted(M7.padded_persons(rec.mc, w.match))


def _sane_before(rec):
    """A fuzzed state is kept only if the padding mask still covers the same
    persons (a fuzzed team pointer or list count would mask garbage)."""
    try:
        return sorted(M7.padded_persons(rec.mc, rec.w.match)) == rec.w.p3sim2_clean
    except Exception:          # noqa: BLE001
        return False


def _replay(rec, recipe):
    for a, hx in recipe['writes']:
        rec.put(a, bytes.fromhex(hx))
    try:
        rec.p2l2_mask = M7.padded_persons(rec.mc, rec.w.match)
    except Exception:          # noqa: BLE001
        rec.p2l2_mask = None
    return [tuple(c) for c in recipe['calls']]


def fcover(prefix, out=None, kills_too=True):
    """Branch directions of simulate and gate mutant kills over the fixture
    files (every case replayed in the original)."""
    from oracle_lib import TargetMachine, write_image
    write_image(TargetMachine())
    jumps = L.branches(SIM415, SIM_SIZE)
    sites = _patch_sites()
    seen, kills, reached = set(), collections.Counter(), collections.Counter()
    bounds = set()
    per_file = {}
    names = [g for g in TICK_GROUPS if g.startswith(prefix)]
    t0 = time.time()
    for name in names:
        cases = _fixture_cases(name)
        if not cases:
            continue
        w, rec = _world(name)
        pr = SimProbe(rec.mc, w.match, jumps)
        for c in cases:
            calls = _replay(rec, c)
            writes = list(rec.writes)
            pr.start()
            case, err = rec.run(calls)
            if case is None:
                print(f'{name}: case fails in the original: {err[:80]}')
                continue
            seen |= pr.dirs
            bounds |= pr.bounds
            pf = per_file.setdefault(name, set())
            pf |= {f'{a:x}:{d:x}' for a, d in pr.dirs} | {f'b{a:x}:{d}' for a, d in pr.bounds}
            hits = set(pr.gates)
            for addr, d in hits:
                for key in _mutants_for(addr, d):
                    reached[key] += 1
            if kills_too:
                for key in _kill_check(rec, writes, calls, case, hits, kills, sites):
                    kills[key] += 1
                    per_file[name].add('k%x:%x' % (key[0], key[2]))
    total = 2 * len(jumps)
    missing = [f'{a:08x}{"T" if d == t else "F"}' for a, (t, ft) in sorted(jumps.items())
               for d in (t, ft) if (a, d) not in seen]
    print(f'{SIM415:08x}: branch directions {total - len(missing)}/{total} over {len(names)} files '
          f'({time.time() - t0:.0f} s); not taken: {" ".join(missing)}')
    if kills_too:
        print('gate mutants: kills (cases that change) / cases whose compare differs')
        for key in sorted(sites):
            a, k, v = key
            print(f'  {a:08x} K={k:#x} -> {v:#x}: killed by {kills[key]} of {reached[key]}')
    ncmp = len(_cmps())
    print(f'cmp boundaries (operands differ by -1/0/+1): {len({a for a, _ in bounds})} of {ncmp} cmps, '
          f'{len(bounds)} of {3 * ncmp} (cmp, difference) pairs')
    if out:
        json.dump({'seen': sorted(seen), 'kills': [[list(k), n] for k, n in kills.items()],
                   'bounds': sorted(bounds), 'per_file': {k: sorted(v) for k, v in per_file.items()}}, open(out, 'w'))


def _fuzz_value(r, cur, size, tick, consts, ptrs):
    k = r.random()
    if k < 0.12:
        v = r.choice([0, 1, -1, 2])
    elif k < 0.3:
        v = cur + r.choice([1, -1, 2, -2, 8, -8, 0x28, -0x28])
    elif k < 0.45:
        v = cur ^ (1 << r.randrange(8 * size))
    elif k < 0.6 and size == 4:
        v = tick + r.choice([-0x29, -0x28, -0x27, -9, -8, -1, 0, 1, 2, 8, 0x28, 100])
    elif k < 0.85:
        v = r.choice(consts) + r.choice([-1, 0, 0, 1])
    elif size == 4 and ptrs:
        v = r.choice(ptrs)
    else:
        v = r.getrandbits(8 * size)
    return v & ((1 << (8 * size)) - 1)


def gen_skip(rec, r):
    """The skip of quiet ticks in D (008e3f69): MATCH +0xec set, the tick
    short of the ball's end (+0x10) and not a multiple of 5, no record at
    the tick (+0x43190), not the tick of +0x1ec / +0x423e0 / the referee's
    queues, the last receiver +0x42408 (none, or his tick +0x34 past
    +0x1ec) and the last passer +0x423dc (his tick at most +0x423e0) whose
    action +0x8f4 is 0x1a4 or next to it (the gate at 8e400f)."""
    mc, m, w = rec.mc, rec.w.match, rec.w
    pick = r.choice
    t = mc.i32(m + 0xb0)
    if t % 5 == 0:
        t += 1
        rec.i32(m + 0xb0, t)
    b = mc.u32(m + 0x68)
    rec.i32(m + 0x4318c, pick([0, 1, 2]))
    for o in (0x100, 0x104, 0x108):
        if mc.i32(m + o) == t:
            rec.i32(m + o, t - 1)
    rec.i8(m + 0xec, 1)
    rec.i32(b + 0x10, t + pick([2, 2, 1, 3, 50]))
    pl = [p for p in w.players if p] or [0]
    q = pick(pl)
    e0 = mc.i32(q + 0x34) + pick([0, 0, 1, -1])
    rec.i32(m + 0x423dc, q)
    rec.i32(m + 0x423e0, e0 if e0 != t else e0 + 2)
    rec.i32(m + 0x43190 + 4 * t, 0 if P_(r, 0.85) else 1)
    e1 = t + pick([-1, 1, 5, -50])
    if P_(r, 0.5):
        rec.i32(m + 0x42408, 0)
    else:
        p2 = pick(pl)
        rec.i32(m + 0x42408, p2)
        e1 = mc.i32(p2 + 0x34) - pick([1, 0, 1])
    rec.i32(m + 0x1ec, e1 if e1 != t else e1 - 1)
    if P_(r, 0.8):
        rec.i32(q + 0x8f4, 0x1a4 + pick([-1, 0, 0, 1]))
    if P_(r, 0.5):
        rec.i32(m + 0x6c8, (mc.u32(m + 0x6c8) | 0x20000) & ~0x18000000)
    return finish(rec, r, tick_call(rec, r), p_draws=0.3)


QUEUE_A = (0x4242c, 0x42430, 0x424e0, 0x42538, 0x104)     # count, players, kinds, reasons, tick
QUEUE_B = (0x42550, 0x42554, 0x42604, 0x4265c, 0x108)


def gen_queue(rec, r):
    """Play stopped for a restart with the taker at the spot (+0xcc), so G
    reaches the referee's queues: queue A (+0x4242c, tick +0x104) or B
    (+0x42550, tick +0x108) holding bookings, sendings-off or warnings
    (kinds 2 / 3 / 1; the kind slot after the last entry is read too) of
    players whose state +0x8a6 is 1 / 4 / 7 or not, the tick due or not;
    the rules bit +0x38 0x200, the 0x1000 restart bit or a holder with
    +0x9c4 negative, and the spot +0x6e4 around the 200 marks of the new
    free kick (+0x1fd); the advantage decision +0x100 due or not."""
    mc, m, w = rec.mc, rec.w.match, rec.w
    pick = r.choice
    t = mc.i32(m + 0xb0)
    pl = [p for p in w.players if p]
    if not pl:
        return finish(rec, r, tick_call(rec, r))
    f = (mc.u32(m + 0x6c8) | 0x20000) & ~(0x200 | 0x18000000 | 0x1c0000)
    f |= pick([0x400, 0x400, 0, 0x1400, 0x1000])
    rec.i32(m + 0x6c8, f)
    rec.i8(m + 0xcc, pick([1, 1, 1, 0]))
    tk = pick(pl)
    rec.i32(m + 0x42424, tk)
    rec.i8(tk + 0x8a6, 1)
    rec.i32(m + 0x5ec0, mc.u32(tk + 0x6c))
    rec.i32(m + 0x5ec4, pick(range(1, 16)))
    rec.i32(m + 0xc8, pick([0, 0x28]))
    rec.i32(m + 0x100, pick([-1, -1, -1, t, t - 1, t + 5]))
    qa = P_(r, 0.65)
    q, other = (QUEUE_A, QUEUE_B) if qa else (QUEUE_B, QUEUE_A)
    if qa or P_(r, 0.5):
        rec.i32(m + other[0], 0)
    n = pick([1, 1, 1, 2])
    rec.i32(m + q[0], n)
    for j in range(n + 1):
        p = pick(pl)
        rec.i32(m + q[1] + 4 * j, p)
        rec.i32(m + q[2] + 4 * j, pick([2, 3, 2, 3, 1, 0]))
        rec.i8(m + q[3] + j, pick([1, 2, 3, 4, 5]))
        if j < n:
            rec.i8(p + 0x8a6, pick([1, 1, 4, 7, 0]))
    rec.i32(m + q[4], t - pick([0, 1, 0, -1, 50]))
    if P_(r, 0.8):
        rec.i32(m + 0x38, mc.u32(m + 0x38) | 0x200)
    pitch_l = mc.i32(mc.u32(m + 0x7c) + 8)
    rec.i32(m + 0x6e4, pick([0xc8, 0xc9, 0x12c, 0x12d, 0x12b, pitch_l - 0xc8, pitch_l - 0xc9, pitch_l - 0x12c,
                             pitch_l - 0x12b, pitch_l - 0x12d, pitch_l // 2]))
    if P_(r, 0.5):
        h = pick(pl)
        rec.i32(m + 0x423f8, h)
        rec.i8(h + 0x9c4, pick([0x80, 0, 0xff]))
    else:
        rec.i32(m + 0x423f8, 0)
    return finish(rec, r, tick_call(rec, r), p_draws=0.3)


def gen_take(rec, r):
    """gen_queue's stopped play with both queues empty, so G reaches the
    taking of the restart (008e8130..): every pending tick (+0x5edc,
    +0x5ee0, +0x5ee4, +0x100..+0x10c) at or before now, no injured
    (+0x1f8) or one, the restart bits 0xf800 or not, a team's +0x5a0 (a
    player sent off) set or not, the version at 0xd0..0xd2 / 0xdb..0xde,
    +0x5ee8 not yet 2, the managers' +0xd48 and the restart tick +0x5edc
    around now (the 0xdc gate at 8e81ee)."""
    mc, m, w = rec.mc, rec.w.match, rec.w
    pick = r.choice
    calls = gen_queue(rec, r)
    t = mc.i32(m + 0xb0)
    rec.i32(m + QUEUE_A[0], 0)
    rec.i32(m + QUEUE_B[0], 0)
    rec.i8(m + 0xcc, 1)
    for o in (0x5ee0, 0x5ee4, 0x104, 0x108, 0x10c):
        rec.i32(m + o, t - pick([1, 1, 5, 0]) if o != 0x5ee4 else t - pick([1, 1, 5]))
    rec.i32(m + 0x100, pick([-1, -1, t - 1]))
    rec.i32(m + 0x5edc, pick([-1, t - 1, t, t + 1, t - 0x28, t - 0x29]))
    if P_(r, 0.7):
        rec.i32(m + 0x1f8, 0)
    f = mc.u32(m + 0x6c8) & ~0xf800
    if P_(r, 0.4):
        f |= pick([0x800, 0x1000, 0x2000, 0x4000, 0x8000])
    if P_(r, 0.7):
        f |= 0x400
    rec.i32(m + 0x6c8, f)
    for tm in w.teams:
        rec.i8(tm + 0x5a0, 1 if P_(r, 0.3) else 0)
    rec.i8(m + 0x5ee8, pick([0, 1, 2, 0]))
    rec.i16(m + VERSION, pick([0xd0, 0xd1, 0xd2, 0xdb, 0xdc, 0xdd, 0xde]))
    if P_(r, 0.75):
        # everyone has arrived (+0x34, the end of his path, not after now): all are ready
        for p in w.players:
            if p:
                rec.i32(p + 0x34, t - pick([0, 1, 1, 5]))
    for g in rec.w.managers:
        if g and P_(r, 0.3):
            rec.i8(g + 0xd48, pick([0, 1, 0x7f, 0x80, 0xff]))
    return calls


def gen_blow(rec, r):
    """A referee's decision other than an advantage held while play goes on
    (MATCH +0x78: +0x88 the player fouled, +0x90 not 0x200), the ball in
    play: blow_now (008e4700) and its version gates 0xdb / 0xdc (8e4715,
    8e4773): nobody on the ball (+0x423f8) or a holder whose +0x9c0 is set
    or not, the last receiver +0x42408 none, the keeper's touch +0x42414,
    the last tick +0xd8 about 8 ticks back and the ball's side +0x3ef0;
    the draw of 4 made 0 by scripted draws."""
    mc, m, w = rec.mc, rec.w.match, rec.w
    pick = r.choice
    t = mc.i32(m + 0xb0)
    pl = [p for p in w.players if p]
    if not pl:
        return finish(rec, r, tick_call(rec, r))
    rec.i32(m + 0x6c8, (mc.u32(m + 0x6c8) | 0x20200) & ~(0x400 | 0x18000000 | 0x1c0000))
    ref = mc.u32(m + 0x78)
    rec.i32(ref + 0x88, pick(pl))
    rec.i32(ref + 0x90, pick([0x1f4, 0x1f5, 0x1f6, 0xd0, 0x1f4]))
    rec.i32(ref + 0x9c, t - pick([1, 5, 0x10, 0x28]))
    rec.i32(m + 0x48, 0)
    h = pick(pl)
    rec.i32(m + 0x423f8, 0 if P_(r, 0.7) else h)
    rec.i8(h + 0x9c0, pick([0, 1]))
    rec.i32(m + 0x42408, 0 if P_(r, 0.8) else pick(pl))
    k = pick(pl)
    rec.i32(m + 0x42414, k if P_(r, 0.8) else 0)
    rec.i32(m + 0xd8, t - pick([8, 9, 7, 0, 100]))
    rec.i32(mc.u32(m + 0x68) + 0x3ef0, pick([mc.u32(k + 0x6c)] + w.teams + [0]))
    rec.i16(m + VERSION, pick([0xda, 0xdb, 0xdc, 0xdd]))
    call = tick_call(rec, r)
    rec.p2l2_mask = M7.padded_persons(rec.mc, m)
    L.scripted_draws(rec, r, L.MATCH_RANDOM, k=24, zero=pick([0.5, 0.8, 0.95]))
    return [call]


def _ball_dead_now(rec, r):
    """The ball's path ends this tick (+0x3ef8), not in the net (+0x3f06,
    +0x3ef0 clear)."""
    mc, m = rec.mc, rec.w.match
    b = mc.u32(m + 0x68)
    t = mc.i32(m + 0xb0)
    rec.i32(b + 0x3ef8, t if P_(r, 0.85) else t + r.choice([-1, 1]))
    rec.i8(b + 0x3f06, 0 if P_(r, 0.9) else 1)
    rec.i32(b + 0x3ef0, 0 if P_(r, 0.9) else r.choice(rec.w.teams))
    return b


def gen_deadball(rec, r):
    """The ball comes to rest in play this tick (F2's default, 008e6c14):
    +0x6c8 0x200 set, no advantage held, the ball's +0x3f00 / +0x3efc (a
    side) set or not, the keeper +0x42414, the shot kind +0x1a0 around
    0x138..0x13b, the last touches +0x42420 / +0x42410 the keeper's or
    not."""
    mc, m, w = rec.mc, rec.w.match, rec.w
    pick = r.choice
    pl = [p for p in w.players if p]
    if not pl:
        return finish(rec, r, tick_call(rec, r))
    rec.i32(m + 0x6c8, (mc.u32(m + 0x6c8) | 0x20200) & ~(0x400 | 0x18000000 | 0x1c0000))
    rec.i32(mc.u32(m + 0x78) + 0x88, 0)
    rec.i32(m + 0x48, 0)
    b = _ball_dead_now(rec, r)
    rec.i32(m + 0x423f8, 0)
    rec.i32(b + 0x3f00, pick(w.teams + [0, 0]))
    rec.i32(b + 0x3efc, pick(w.teams + [0]))
    k = pick(pl)
    o = pick(pl)
    rec.i32(m + 0x42414, pick([k, k, 0]))
    rec.i32(m + 0x1a0, pick([0x137, 0x138, 0x139, 0x13a, 0x13b, 0x13c]))
    rec.i32(m + 0x42420, pick([k, o, 0]))
    rec.i32(m + 0x42410, pick([k, o, 0]))
    return finish(rec, r, tick_call(rec, r), p_draws=0.3)


def gen_shootball(rec, r):
    """gen_shoot with the kick's ball at rest this tick (8e3620): the taker
    +0x42698, the last touch +0x42420 his or not."""
    calls = gen_shoot(rec, r)
    mc, m, w = rec.mc, rec.w.match, rec.w
    _ball_dead_now(rec, r)
    pl = [p for p in w.players if p]
    if pl:
        tk = r.choice(pl)
        rec.i32(m + 0x42698, tk)
        rec.i32(m + 0x42420, r.choice([tk, tk, r.choice(pl), 0]))
    rec.p2l2_mask = M7.padded_persons(mc, m)
    return calls


def gen_adv(rec, r):
    """The referee playing an advantage (MATCH +0x78: +0x88 the player
    fouled, +0x90 0x200, +0x9c its tick 0..0x28 ticks back), the ball in
    play with a holder +0x423f8 (his +0x882 bit 0 set or not) of either
    side, possession +0x5ed4 the fouled side or not, the watched player
    +0x42420; scripted draws so the draws of 0x1e / 0xa / 0x28 / 0x10 come
    out 0 or not: the pressure thresholds of the advantage (008e436a..
    008e4692)."""
    mc, m, w = rec.mc, rec.w.match, rec.w
    pick = r.choice
    t = mc.i32(m + 0xb0)
    pl = [p for p in w.players if p]
    if not pl:
        return finish(rec, r, tick_call(rec, r))
    rec.i32(m + 0x6c8, (mc.u32(m + 0x6c8) | 0x20200) & ~(0x400 | 0x18000000 | 0x1c0000))
    ref = mc.u32(m + 0x78)
    a = pick(pl)
    rec.i32(ref + 0x88, a)
    rec.i32(ref + 0x90, 0x200)
    rec.i32(ref + 0x9c, t - pick(list(range(0, 0x28)) + [0xf, 0x10, 0x27, 0x28, 0x29]))
    rec.i32(m + 0x48, 0)
    h = pick(pl)
    rec.i32(m + 0x423f8, h if P_(r, 0.85) else 0)
    rec.i8(h + 0x882, mc.u8(h + 0x882) & ~1 if P_(r, 0.85) else mc.u8(h + 0x882) | 1)
    rec.i32(m + 0x5ed4, pick([mc.u32(a + 0x70)] + w.teams))
    rec.i32(m + 0x42420, pick(pl + [0]))
    call = tick_call(rec, r)
    rec.p2l2_mask = M7.padded_persons(mc, m)
    L.scripted_draws(rec, r, L.MATCH_RANDOM, k=24, zero=pick([0.3, 0.6, 0.9]))
    return [call]


def gen_modes(rec, r):
    """The other stopping rules of simulate's call (C, 008e3d4f..008e3e2b):
    mode 6 (a span of clock in the period a3 names) with every a3 and the
    period bits in every combination (first / extra time 0x10 / 0x20, half
    0x40 / 0x80, none or both), spans of 0 / 8 ticks or more; mode 8 and
    the others; at a period's end (gen_period) or on a plain tick."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    if P_(r, 0.5):
        gen_period(rec, r)
    else:
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x20000)
    f = mc.u32(m + 0x6c8) & ~0xf0
    f |= pick([0x10, 0x20, 0x30, 0]) | pick([0x40, 0x80, 0xc0, 0])
    rec.i32(m + 0x6c8, f)
    t1 = mc.i32(m + 0xb0) + 1
    mode = pick([6, 6, 6, 8, 8, 5, 1, 4, 0, 7, 2, 3])
    call = (SIM410, m, [mode, pick([-1, 0, 1, 2, 3, 4, 5]), pick([0, 0, 1]), pick([0, 0, 1, 2]), t1])
    rec.p2l2_mask = M7.padded_persons(mc, m)
    return [call]


def _cdiv(a, b):
    q = abs(a) // abs(b)
    return q if (a >= 0) == (b > 0) else -q


def gen_kick_ready(rec, r):
    """A shoot-out kick on its way (0x80000, 008e3382) that is still in
    play, the taker ready (+0x9c8 at most the tick, his +0x8a1 clear, the
    ball not held) and named at +0x42424: the event chosen by the shoot-out
    score; or the ball steered over a line (a miss or a goal)."""
    calls = gen_shoot(rec, r)
    mc, m, w = rec.mc, rec.w.match, rec.w
    pick = r.choice
    t = mc.i32(m + 0xb0)
    f = mc.u32(m + 0x6c8) & ~(0x40000 | 0x100000)
    rec.i32(m + 0x6c8, f | 0x80000)
    rec.i8(m + 0x42694, 0)
    sq = SIM.squads(mc, w)
    allp = [q for s in sq for q in s]
    p = mc.u32(m + 0x42698) or pick(allp)
    rec.i32(m + 0x42698, p)
    rec.i32(m + 0x42424, p if P_(r, 0.8) else 0)
    rec.i32(m + 0x42420, pick([0, 0, p]))
    rec.i32(p + 0x9c8, t - pick([0, 1, 5]))
    rec.i8(p + 0x8a1, 0)
    b = mc.u32(m + 0x68)
    rec.i32(b + 0x3ef8, t - pick([1, 3]))
    end = t + pick([3, 20])
    rec.i32(b + 8, end)
    rec.i32(b + 0x3f20, pick([end, end + 4, 0x7fff0000]))      # not before the path's end: the ball is not held
    for tm in w.teams:
        rec.i8(tm + 0x4b1, pick([0, 1, 2, 3, 4]))
        rec.i8(tm + 0x4b2, pick([0, 1, 2, 3]))
    if P_(r, 0.3):
        steer_ball(rec, r)
    return calls


def gen_mode6(rec, r):
    """simulate called in mode 6 on a plain tick: every period byte (0x10 /
    0x20 times 0x40 / 0x80, none or both) and a3, with a span of 0 or a few
    clock steps and a stop tick a few ticks on, so the per-tick period test
    (008e8648 on) decides when the call returns."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    f = mc.u32(m + 0x6c8) & ~0xf0
    f |= pick([0x10, 0x20, 0x30, 0]) | pick([0x40, 0x80, 0xc0, 0])
    rec.i32(m + 0x6c8, f)
    t1 = mc.i32(m + 0xb0) + 1
    call = (SIM410, m, [6, pick([-1, 0, 1, 1, 2, 3, 4, 5]), pick([0, 0, 0, 1]), pick([0, 0, 1, 2]),
                        t1 + pick([1, 2, 4])])
    rec.p2l2_mask = M7.padded_persons(mc, m)
    return [call]


def gen_press(rec, r):
    """The 8-tick pressure step of D (008e3e36) on a multiple of 8, the
    teams' +0x598 set so that after the step one side ends at 0xbb8 or
    next to it (the 0x2201 event, 008e3ee7), bits 0x200 / 0x400 clear and
    +0x41da8 set."""
    mc, m, w = rec.mc, rec.w.match, rec.w
    pick = r.choice
    t = mc.i32(m + 0xb0)
    if t & 7:
        raise ValueError('not a multiple of 8')
    rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) & ~0x600)
    rec.i8(m + 0x41da8, pick([1, 1, 1, 0]))
    s = mc.i32(m + 0xa0f88)
    q = _cdiv(0x9c4, s) if s else 0
    if q == 0:
        raise ValueError('no pressure scale')
    x = mc.i32(m + 0x427a4)
    dh = s - _cdiv(0x1388 - x, q)
    da = s - _cdiv(x - 0x1388, q)
    home, away = mc.u32(m + 0x88), mc.u32(m + 0x8c)
    hit = 0xbb8 + pick([-1, 0, 0, 1, 1, 50])
    low = pick([0, 0x100, 0xbb8 - 1])
    if P_(r, 0.6):
        rec.i32(home + 0x598, max(0, hit - dh))
        rec.i32(away + 0x598, max(0, low - da))
    else:
        rec.i32(home + 0x598, max(0, low - dh))
        rec.i32(away + 0x598, max(0, hit - da))
    return finish(rec, r, tick_call(rec, r, p_driver=0.3), p_draws=0.3)


def gen_lastmin(rec, r):
    """The last minute of a period in C (008e390f): no restart queued after
    the tick, +0xb8 and +0x1f8 clear, bit 0x200 clear and 0x400 set with
    +0x5edc + 0x28 on either side of the tick (008e396c)."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    t = mc.i32(m + 0xb0)
    rec.i32(m + 0x48, 0)
    rec.i8(m + 0xb8, 0)
    rec.i32(m + 0x1f8, 0)
    for o in (0x100, 0x104, 0x108, 0x10c):
        if mc.i32(m + o) >= t:
            rec.i32(m + o, t - pick([1, 9]))
    f = (mc.u32(m + 0x6c8) & ~0x200) | 0x400 | 0x20000
    rec.i32(m + 0x6c8, f & ~0x18000000)
    if mc.u32(m + 0x42424) == 0:
        # a restart pending (0x400) has its taker
        allp = [q for sq in SIM.squads(mc, rec.w) for q in sq]
        rec.i32(m + 0x42424, pick(allp))
    rec.i32(m + 0x5edc, t - 0x28 - pick([-1, 0, 1, 2]))
    rec.i32(m + 0xa0, t + pick([0, 1, 2, 10]))
    rec.i16(m + VERSION, pick([0xd3, 0xd4, 0xdc, 0xdd]))
    return finish(rec, r, tick_call(rec, r, p_driver=0.3), p_draws=0.3)


def gen_skip2(rec, r):
    """gen_skip with the tick at +0x423e0 or +0x1ec now and then, and the
    receiver +0x42408 cleared with its neighbour's high byte set."""
    calls = gen_skip(rec, r)
    mc, m = rec.mc, rec.w.match
    t = mc.i32(m + 0xb0)
    if P_(r, 0.5):
        rec.i32(m + 0x423e0, t)
    if P_(r, 0.3):
        rec.i32(m + 0x42408, 0)
        rec.i8(m + 0x42407, r.choice([1, 0x10, 0x80]))
    return calls


def gen_marked(rec, r):
    """008e47c0: a restart still marked (+0x5ec0) after the ball block with
    +0x423f8 and +0x42424 clear and the receiver +0x42408 clear, its
    neighbour byte +0x42407 set or not."""
    calls = gen_mix(rec, r)
    mc, m, w = rec.mc, rec.w.match, rec.w
    pick = r.choice
    if mc.u32(m + 0x5ec0) == 0:
        rec.i32(m + 0x5ec0, pick([x for x in w.teams if x]))
    rec.i32(m + 0x423f8, 0)
    rec.i32(m + 0x42424, 0)
    rec.i32(m + 0x42408, 0)
    rec.i8(m + 0x42407, pick([0, 1, 0x10]))
    rec.i32(m + 0x5ec4, pick([1, 1, 0, 4]))
    rec.i16(m + VERSION, pick([0xdc, 0xdd, 0xdb]))
    return calls


def gen_atrest(rec, r):
    """The restart's taker not yet at the spot and the ball at rest
    (008e77e5): the spot off the pitch with no restart set (0x400 clear),
    the ball thrown back over a distance short of 0xc8, near 0x258 or past
    it; or the spot on the pitch (someone fetches the ball)."""
    calls = gen_take(rec, r)
    mc, m, w = rec.mc, rec.w.match, rec.w
    pick = r.choice
    t = mc.i32(m + 0xb0)
    rec.i8(m + 0xcc, 0)
    tk = mc.u32(m + 0x42424)
    if tk == 0:
        tk = pick([q for sq in SIM.squads(mc, w) for q in sq])
        rec.i32(m + 0x42424, tk)
    rec.i32(tk + 0x34, t - pick([0, 1]))
    rec.i32(tk + 0x64, pick([0x1e, 0x40]))
    rec.i32(m + 0x4269c, 0)
    b = mc.u32(m + 0x68)
    end = t - pick([0, 2])
    rec.i32(b + 8, end)
    rec.i32(b + 0x3f20, end + pick([0, 5]))
    if P_(r, 0.8):
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) & ~0x400)
    pitch = mc.u32(m + 0x7c)
    W, L_ = mc.i32(pitch + 0xc), mc.i32(pitch + 8)
    x, y = pick([(-5, L_ // 2), (W + 5, L_ // 3), (W // 2, -3), (W // 3, L_ + 3), (W // 2, L_ // 2)])
    rec.i32(m + 0x6d0, x)
    rec.i32(m + 0x6d4, y)
    d = pick([50, 199, 200, 598, 599, 600, 900])
    rec.i32(m + 0x6e0, x + d if x < W // 2 else x - d)
    rec.i32(m + 0x6e4, y)
    return calls


def gen_pm(rec, r):
    """Mode 6 on a plain tick with every period byte (0x10 / 0x20 times
    0x40 / 0x80, any subset, with the low bits 1 and 2 or not) and every
    a3, a span of zero or a little clock, the stop tick a few ticks on:
    the per-tick period test (008e8648 on) alone decides when the call
    returns."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    f = mc.u32(m + 0x6c8) & ~0xff
    for b in (0x10, 0x20, 0x40, 0x80, 1, 2):
        if P_(r, 0.5):
            f |= b
    rec.i32(m + 0x6c8, f | 0x20000)
    t1 = mc.i32(m + 0xb0) + 1
    call = (SIM410, m, [6, pick([-1, 0, 1, 2, 2, 3, 3, 4, 5]), pick([0, 0, 0, 1]), pick([0, 0, 1, 8]),
                        t1 + pick([1, 2, 3])])
    rec.p2l2_mask = M7.padded_persons(mc, m)
    return [call]


def gen_aftend(rec, r):
    """A period's end that leaves play for the mode tests of C (008e3d40
    on): extra time over on a level score that goes to penalties (the
    handler sets +0x6c8 to 0x40001: the clock stopped) or extra time's
    first half over without the pending bit (0x2202a1), called in mode 8
    or 6 with every a3 and spans up to 127 minutes."""
    gen_period(rec, r)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    home, away = rec.w.teams
    kind = pick(['pens', 'et2', 'et2'])
    f = mc.u32(m + 0x6c8) & ~(0x180000f0 | 0x4000000 | 0xc | 0x400)
    f |= 0x20000 | (0xa0 if kind == 'pens' else 0x60)
    rec.i32(m + 0x6c8, f)
    rec.i8(m + 0x6cd, 0)
    # the end certain: stoppage drawn and spent, nothing queued or held
    t = mc.i32(m + 0xb0)
    rec.i32(m + 0x48, 0)
    rec.i8(m + 0xb8, 1)
    rec.i32(m + 0xb4, 0)
    rec.i32(m + 0xa0, t - pick([1, 2, 30]))
    for o in (0x100, 0x104, 0x108, 0x10c):
        rec.i32(m + o, t - 0x40)
    rec.i32(m + 0x5ed0, t - 100)
    rec.i32(m + 0x1f8, 0)
    rec.i32(m + 0x42408, 0)
    rec.i32(m + 0x423f8, 0)
    rules = mc.u32(m + 0x38) & ~0x420
    if kind == 'pens':
        rules |= pick([2, 0x10, 0x12])
    rec.i32(m + 0x38, rules)
    rec.i8(m + 0x3c, pick([0, 1, 3]))
    g = pick([0, 1, 2])
    rec.i8(home + 0x4ac, g)
    rec.i8(away + 0x4ac, g if P_(r, 0.85) else g + 1)
    t1 = mc.i32(m + 0xb0) + 1
    mode = pick([8, 8, 6]) if kind == 'pens' else pick([6, 6, 6, 8])
    a3 = pick([-1, 1, 2, 3, 4, 4, 5]) if kind == 'pens' else pick([4, 4, 5, 2, 3, -1])
    call = (SIM410, m, [mode, a3, pick([0, 1, 45, 90, 127, 127, -1]), pick([0, 1, 30, 127, -1]), t1])
    rec.p2l2_mask = M7.padded_persons(mc, m)
    return [call]


def gen_negtick(rec, r):
    """A quiet tick at a negative tick number (the parity test 008e4c0c
    of D's skip): the tick odd or even below zero, the last step one tick
    back, no record or queued decision at the tick."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    t = pick([-1, -2, -3, -5, -41, -0x51])
    rec.i32(m + 0xb0, t)
    rec.i32(m + 0xc0, t - 1)
    rec.i32(m + 0xbc, t + pick([0, 1, 5]))
    rec.i32(m + 0x43190 + 4 * t, 0)
    for o in (0x100, 0x104, 0x108):
        rec.i32(m + o, t - pick([1, 9]))
    rec.i32(m + 0x42784, pick([-1, 0, 1]))
    return finish(rec, r, (SIM410, m, [0, -1, -1, -1, -1]), p_draws=0.3)


def gen_abandon(rec, r):
    """An endless match (tick past 96000) whose stats object +0x90 is
    missing, with the byte after it set: only the null test decides."""
    mc, m = rec.mc, rec.w.match
    rec.i32(m + 0xb0, r.choice([96001, 96002]))
    rec.i32(m + 0x90, 0)
    rec.i8(m + 0x94, r.choice([1, 0x10, 0xff]))
    return finish(rec, r, tick_call(rec, r), p_draws=0.2)


def _changed_i32(case, addr, before):
    """The i32 a case leaves at addr: `before` (the value at the call)
    with the bytes of the case's changes laid over it."""
    v = bytearray(before.to_bytes(4, 'little', signed=True))
    for a, hx in case['changes']:
        b = bytes.fromhex(hx)
        for k in range(4):
            if a <= addr + k < a + len(b):
                v[k] = b[addr + k - a]
    return int.from_bytes(v, 'little', signed=True)


def gen_span_edge(rec, r):
    """Extra time's first half over without the pending bit (as gen_aftend)
    in mode 6 for the second half (a3 4 or 5), with a4 / a5 chosen so that
    the span (a4 * 0x1e0 + a5 * 8, times the tick scale) lands on the clock
    that passed, or next to it: a first run of the same case in the
    original tells the clock after extra time's set-up."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    for _ in range(8):
        gen_aftend(rec, r)
        f = mc.u32(m + 0x6c8)
        if f & 0x60 == 0x60:
            break
        _reset(rec)
    else:
        raise ValueError('no extra-time end')
    rules = mc.u32(m + 0x38) & ~0x420
    rec.i32(m + 0x38, rules)
    t1 = mc.i32(m + 0xb0) + 1
    clock0 = mc.i32(m + 0xac)
    writes = list(rec.writes)
    probe_call = (SIM410, m, [6, 4, 0, 0, t1])
    case, err = rec.run([probe_call])
    if case is None:
        raise ValueError(err)
    ac = _changed_i32(case, m + 0xac, clock0)
    for a, hx in writes:
        rec.put(a, bytes.fromhex(hx))
    one = struct.unpack('<d', bytes(mc.read(0x00ab62b8, 8)))[0]
    scale = struct.unpack('<d', bytes(mc.read(m + 0xa0f48, 8)))[0]
    q = one / scale
    el = ac - clock0
    want = el / q + pick([-8, -1, 0, 0, 1, 8, 0.5, -0.5])
    a4 = max(-128, min(127, int(want // 0x1e0)))
    a5 = max(-128, min(127, int(round((want - a4 * 0x1e0) / 8))))
    if P_(r, 0.3) and a4 > -128:
        a4 -= 1
        a5 = max(-128, min(127, int(round((want - a4 * 0x1e0) / 8))))
    call = (SIM410, m, [6, pick([4, 5]), a4, a5, t1])
    rec.p2l2_mask = M7.padded_persons(mc, m)
    return [call]


def gen_fkgeo(rec, r):
    """gen_blow with a foul given (0x1f5) and its spot (referee +0xa4 /
    +0xa8) put at a threshold distance from the fouled player's attacked
    goal (x +0x80, y from +0x5b / +0x78) or from a corner of that end:
    the free kick's kind by distance (008e5844 on)."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    calls = gen_blow(rec, r)
    ref = mc.u32(m + 0x78)
    rec.i32(ref + 0x90, pick([0x1f5, 0x1f5, 0x1f4]))
    p = mc.u32(ref + 0x88)
    gx = mc.i32(p + 0x80)
    ey = mc.i32(p + 0x78) if mc.u8(p + 0x5b) == 0 else 0
    fy = mc.i32(p + 0x78) if mc.u8(p + 0x5b) != 0 else 0     # the other end
    pc = mc.u32(m + 0x7c)
    W = mc.i32(pc + 0xc)
    end = pick([ey, ey, fy])
    sgn = 1 if end < 100 else -1
    k = r.random()
    if k < 0.45:
        D = pick([0xfa, 0x118, 0x12c, 0x140, 0x15e, 0x190]) + pick([-1, 0, 0, 1])
        x = gx + pick([0, 0, 0, -1, 1, 3, -3])
        y = end + sgn * D
    elif k < 0.65:
        D = pick([0x96, 0xfa]) + pick([-1, 0, 0, 1])
        cx = pick([0, W])
        x, y = cx, end + sgn * D
        if P_(r, 0.5):
            x = cx + (D if cx == 0 else -D) // 2
            y = end + sgn * int((D * D - (D // 2) ** 2) ** 0.5)
    elif k < 0.93:
        # on a wing, near the goal but away from the corner flag
        x = pick([W * 2 // 7 - 1 - r.randrange(20), W * 5 // 7 + 1 + r.randrange(20)])
        y = end + sgn * r.randrange(140, 200)
    else:
        x = pick([W * 2 // 7, W * 2 // 7 - 1, W * 5 // 7, W * 5 // 7 + 1])
        y = end + sgn * pick([0xfa, 0x118, 0x140, 0x15e, 0x190, 0x200])
    rec.i32(ref + 0xa4, x)
    rec.i32(ref + 0xa8, y)
    rec.p2l2_mask = M7.padded_persons(mc, m)
    return calls


def gen_rageo(rec, r):
    """gen_queue's queue A with a booking or sending-off that calls for a
    new free kick (+0x1fd: rules 0x200, the 0x1000 restart bit, kinds
    2 / 3), the spot (+0x6e0, +0x6e4 before its 100 move) put at a
    threshold distance from the taker's attacked goal (x +0x80, y from
    +0x5b / +0x78), a corner of that end, or near the goal on a wing:
    the new kick's kind by distance (008e7e12 on)."""
    mc, m, w = rec.mc, rec.w.match, rec.w
    pick = r.choice
    calls = gen_queue(rec, r)
    t = mc.i32(m + 0xb0)
    rec.i32(m + QUEUE_B[0], 0)
    n = mc.i32(m + QUEUE_A[0]) or 1
    rec.i32(m + QUEUE_A[0], n)
    for j in range(n):
        rec.i32(m + QUEUE_A[2] + 4 * j, pick([2, 3]))
    rec.i32(m + QUEUE_A[4], t - pick([0, 1]))
    rec.i32(m + 0x38, mc.u32(m + 0x38) | 0x200)
    rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x1000 | pick([0, 0x800]))
    rec.i32(m + 0x100, -1)
    tk = mc.u32(m + 0x42424)
    gx = mc.i32(tk + 0x80)
    att = mc.i32(tk + 0x78) if mc.u8(tk + 0x5b) != 0 else 0
    own = mc.i32(tk + 0x78) if mc.u8(tk + 0x5b) == 0 else 0
    W = mc.i32(mc.u32(m + 0x7c) + 0xc)
    end = pick([att, att, att, own])
    sgn = 1 if end < 100 else -1
    k = r.random()
    if k < 0.45:
        D = pick([0xfa, 0x118, 0x140, 0x15e, 0x190]) + pick([-1, 0, 0, 1])
        x, y = gx + pick([0, 0, -1, 1, 3, -3]), end + sgn * D
    elif k < 0.6:
        D = pick([0x96, 0xfa]) + pick([-1, 0, 0, 1])
        x, y = pick([0, W]), end + sgn * D
    else:
        x = pick([W * 2 // 7 - 1 - r.randrange(20), W * 5 // 7 + 1 + r.randrange(20)])
        y = end + sgn * r.randrange(140, 200)
    rec.i32(m + 0x6e0, x)
    rec.i32(m + 0x6e4, y + pick([0x64, -0x64]))
    rec.p2l2_mask = M7.padded_persons(mc, m)
    return calls


def gen_ra_notaker(rec, r):
    """gen_rageo with the taker himself sent off by queue A (kind 3) and
    nobody else of his side able to take it (+0x8a6 not 1), so the
    sending-off leaves no taker (dismiss's pick gives 0) and the new free
    kick falls to the holder +0x423f8 (008e7e43)."""
    mc, m, w = rec.mc, rec.w.match, rec.w
    pick = r.choice
    calls = gen_rageo(rec, r)
    tk = mc.u32(m + 0x42424)
    rec.i32(m + QUEUE_A[0], 1)
    rec.i32(m + QUEUE_A[1], tk)
    rec.i32(m + QUEUE_A[2], 3)
    rec.i32(m + QUEUE_A[2] + 4, pick([0, 1, 2]))
    team = mc.u32(tk + 0x6c)
    n = mc.u8(team + 0x528)
    for k in range(n):
        p = mc.u32(team + 0x4cc + 4 * k)
        if p and p != tk and P_(r, 0.95):
            rec.i8(p + 0x8a6, pick([4, 7, 2]))
    others = [p for p in w.players if p and mc.u32(p + 0x6c) != team]
    if others:
        h = pick(others)
        rec.i32(m + 0x423f8, h)
        rec.i8(h + 0x9c4, 0x80)
    rec.p2l2_mask = M7.padded_persons(mc, m)
    return calls


def gen_penbook(rec, r):
    """gen_blow with a foul given (0x1f5) in the fouled player's attacked
    box (a penalty, +0x5ec4 5) by an opponent who is booked (+0xad): the
    reactions of the fouled side (the manager, then each player) draw
    against 1000 - 0x12c and then a figure below 0x12c / 2, clamped to
    1..100 (8e55a5..8e570f); the draws scripted with many zeros."""
    mc, m, w = rec.mc, rec.w.match, rec.w
    pick = r.choice
    calls = gen_blow(rec, r)
    ref = mc.u32(m + 0x78)
    rec.i32(ref + 0x90, 0x1f5)
    p = mc.u32(ref + 0x88)
    opp = [q for q in w.players if q and mc.u32(q + 0x6c) != mc.u32(p + 0x6c)]
    if opp:
        rec.i32(ref + 0x8c, pick(opp))
    rec.i8(ref + 0xad, 1)
    gx = mc.i32(p + 0x80)
    ey = mc.i32(p + 0x78) if mc.u8(p + 0x5b) == 0 else 0
    fy = mc.i32(p + 0x78) if mc.u8(p + 0x5b) != 0 else 0
    end = pick([ey, fy])
    sgn = 1 if end < 100 else -1
    rec.i32(ref + 0xa4, gx + r.randrange(-80, 81))
    rec.i32(ref + 0xa8, end + sgn * r.randrange(10, 120))
    g = mc.u32(mc.u32(p + 0x6c) + 0x444)
    if g and P_(r, 0.7):
        rec.i8(g + 0x878, mc.u8(g + 0x878) & ~1)
    rec.p2l2_mask = M7.padded_persons(mc, m)
    if P_(r, 0.3):
        L.scripted_draws(rec, r, L.MATCH_RANDOM, k=48, zero=pick([0.6, 0.75, 0.85]))
    else:
        # all draws 0 but one or two near the top of their range
        K = 200
        idx0 = r.randint(K + 1, 624)
        fr = [0.0] * K
        frac_draws(rec, r, k=K, fracs=tuple(fr), idx=idx0)
        # one probe run tells which draw each clamp takes; that one is made high
        at = _draw_index_at(rec, calls, [0x8e55a0, 0x8e567b, 0x8e56f6])
        if at:
            a = pick(sorted(at))
            j = idx0 - at[a]
            if 0 <= j < K:
                fr[j] = pick([0.8, 0.9, 0.99])
        frac_draws(rec, r, k=K, fracs=tuple(fr), idx=idx0)
    return calls


def _draw_index_at(rec, calls, addrs):
    """Run the calls once with code hooks: the match RANDOM's index cell
    when each address is first reached; the writes are put back."""
    from unicorn import UC_HOOK_CODE
    mc = rec.mc
    cell = rec.w.match + L.MATCH_RANDOM + 4 + 0x9c0
    seen = {}

    def hit(uc, addr, size, _):
        if addr not in seen:
            seen[addr] = int.from_bytes(bytes(uc.mem_read(cell, 4)), 'little')
    hs = [mc.uc.hook_add(UC_HOOK_CODE, hit, begin=a, end=a) for a in addrs]
    writes = list(rec.writes)
    try:
        _safe_run(rec, calls)
    finally:
        for h in hs:
            mc.uc.hook_del(h)
    for a, hx in writes:
        rec.put(a, bytes.fromhex(hx))
    return seen


def gen_ballfar(rec, r):
    """gen_queue's stopped play with the ball not placed (+0xcc 0), no
    decision queued, the taker still on his way (+0x34 after now) and the
    ball's path ending well after now (+8 around now + 16) but not after
    +0x3f20: the step waits for the ball or goes on (8e74ae..8e74ca)."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    calls = gen_queue(rec, r)
    t = mc.i32(m + 0xb0)
    rec.i8(m + 0xcc, 0)
    rec.i32(m + QUEUE_A[0], 0)
    rec.i32(m + QUEUE_B[0], 0)
    rec.i32(m + 0x100, -1)
    tk = mc.u32(m + 0x42424)
    rec.i32(tk + 0x34, t + pick([1, 2, 5, 20]))
    b = mc.u32(m + 0x68)
    e = t + pick([0x10, 0x11, 0x12, 0x18, 0x30])
    rec.i32(b + 8, e)
    rec.i32(b + 0x3f20, e + pick([0, 0, 1, 10, -1]))
    rec.p2l2_mask = M7.padded_persons(mc, m)
    return calls


def gen_atrestfar(rec, r):
    """gen_atrest with the spot on the pitch 600 or more from where the
    ball is (+0x6d0 / +0x6d4), so someone other than the taker fetches it
    over the longest throw: the draws scripted low, but the length's draw
    (5..7, 8e7a4b) high, found by a probe run, so the pace floor of half
    the length wins (8e7af1)."""
    calls = gen_atrest(rec, r)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    pitch = mc.u32(m + 0x7c)
    W, L_ = mc.i32(pitch + 0xc), mc.i32(pitch + 8)
    rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) & ~0x400)
    x, y = W // 2, pick([60, L_ - 60])
    # where the ball is at that moment (+0x6d0 / +0x6d4 come from its path): a probe run
    from unicorn import UC_HOOK_CODE
    seen = {}

    def hit(uc, addr, size, _):
        if 'xy' not in seen:
            seen['xy'] = tuple(int.from_bytes(bytes(uc.mem_read(m + o, 4)), 'little', signed=True) for o in (0x6d0, 0x6d4))
    h = mc.uc.hook_add(UC_HOOK_CODE, hit, begin=0x8e7a1a, end=0x8e7a1a)
    writes = list(rec.writes)
    try:
        _safe_run(rec, calls)
    finally:
        mc.uc.hook_del(h)
    for a, hx in writes:
        rec.put(a, bytes.fromhex(hx))
    if 'xy' in seen:
        x, y = seen['xy']
    D = pick([600, 650, 700])
    rec.i32(m + 0x6e0, max(5, min(W - 5, x + pick([-5, 0, 5]))))
    rec.i32(m + 0x6e4, (y + D) if y < L_ // 2 else (y - D))
    K = 200
    idx0 = r.randint(K + 1, 624)
    fr = [pick([0.0, 0.0, 0.05])] * K
    frac_draws(rec, r, k=K, fracs=tuple(fr), idx=idx0)
    at = _draw_index_at(rec, calls, [0x8e7a4b])
    if at:
        j = idx0 - at[0x8e7a4b]
        if 0 <= j < K:
            fr = list(fr)
            fr[j] = pick([0.9, 0.99])
    frac_draws(rec, r, k=K, fracs=tuple(fr), idx=idx0)
    rec.p2l2_mask = M7.padded_persons(mc, m)
    return calls


def gen_take_inj(rec, r):
    """gen_take with an injured man (+0x1f8) already seen to (+0x8a8 set)
    whose action is the one 0x1df or not, of either side, his +0x9c8 after
    now or not: the restart waits for him or not (8e8119..8e8160)."""
    mc, m, w = rec.mc, rec.w.match, rec.w
    pick = r.choice
    calls = gen_take(rec, r)
    t = mc.i32(m + 0xb0)
    pl = [p for p in w.players if p]
    p = pick(pl)
    rec.i32(m + 0x1f8, p)
    rec.i8(p + 0x8a8, pick([1, 1, 2]))
    rec.i32(p + 0x8f4, pick([0x1df, 0x1df, 0x1de, 0x1e0]))
    rec.i32(p + 0x9c8, t + pick([-1, 0, 1, 5]))
    g = mc.u32(mc.u32(m + 0x5ec0) + 0x444) if mc.u32(m + 0x5ec0) else 0
    if g:
        rec.i32(g + 0x884, pick([9, 10, 11]))
    rec.p2l2_mask = M7.padded_persons(mc, m)
    return calls


def gen_rtdue(rec, r):
    """gen_take with the restart set (0x400) and its tick +0x5edc due, the
    managers asked for a change (+0x5ed8) and able to make one (+0x878
    bit 0 clear, +0x10c not after now, substitutions left +0xd48, +0xd49
    or not) with a hurt man on (+0x8a6 4 / 7): the change may take him
    off and bring one on, which moves +0x5ee0 / +0x5ee4 past the next
    step (8e8338..8e8360)."""
    mc, m, w = rec.mc, rec.w.match, rec.w
    pick = r.choice
    calls = gen_take(rec, r)
    t = mc.i32(m + 0xb0)
    rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x400)
    rec.i32(m + 0x5edc, t - pick([0, 1, 5]))
    rec.i8(m + 0x5ed8, 1)
    rec.i32(m + 0x10c, t - pick([1, 100]))
    rec.i32(m + 0x1f8, 0)
    rec.i32(m + 0xac, pick([31, 50, 70, 85]) * 480 + 7)
    for g in rec.w.managers:
        if g:
            rec.i8(g + 0x878, mc.u8(g + 0x878) & ~1)
            rec.i8(g + 0xd48, pick([1, 2, 3]))
            rec.i8(g + 0xd49, pick([0, 1]))
    for sq in SIM.squads(mc, w):
        on = [q for q in sq if q]
        if on and P_(r, 0.8):
            q = pick(on)
            rec.i8(q + 0x8a6, pick([4, 7]))
    rec.p2l2_mask = M7.padded_persons(mc, m)
    return calls


def gen_loop1(rec, r):
    """gen_queue's stopped play before the restart is set (0x400 clear),
    with the referee's decision pending (+0x100) about a player (+0x88 of
    the referee) still on his way (+0x34 a tick or a few after now), the
    quick-restart bit (+0x882 bit 0) and the side in possession (+0x5ed4)
    his or not, the penalty bit 0x10000 or not, and the taker arrived long
    ago or just about to: the first pass of stopped() checks him rather
    than sending him to the hub (8e727e..8e7307)."""
    mc, m, w = rec.mc, rec.w.match, rec.w
    pick = r.choice
    calls = gen_queue(rec, r)
    t = mc.i32(m + 0xb0)
    f = mc.u32(m + 0x6c8) & ~0x400
    if P_(r, 0.5):
        f |= 0x10000
    rec.i32(m + 0x6c8, f)
    rec.i32(m + QUEUE_A[0], 0)
    rec.i32(m + QUEUE_B[0], 0)
    tk = mc.u32(m + 0x42424)
    pl = [q for q in w.players if q and q != tk and mc.u8(q + 0x8a6) == 1]
    if not pl:
        return calls
    p = pick(pl)
    ref = mc.u32(m + 0x78)
    rec.i32(ref + 0x88, p)
    rec.i32(m + 0x100, t + pick([1, 5, 40]))
    rec.i32(p + 0x34, t + pick([1, 2, 2, 3, 10]))
    rec.i32(tk + 0x34, pick([t - 0x50, t - 0x51, t - 0x4f, t - 200, t + 1, t + 2]))
    if P_(r, 0.6):
        rec.i8(p + 0x882, mc.u8(p + 0x882) | 1)
    if P_(r, 0.6):
        rec.i32(m + 0x5ed4, mc.u32(p + 0x70))
    rec.p2l2_mask = M7.padded_persons(mc, m)
    return calls


def gen_rtdue_late(rec, r):
    """Replay a recipe from the JSON file named by P3SIM2_BASE (a list of
    {world, writes, calls}; P3SIM2_WORLD picks the world's) that brings the
    set restart's tick due with a change asked for, with +0x5ee0 / +0x5ee4
    not after now (else the restart is skipped at 8e80d5 / 8e80e1) and two
    men out of place, so the reselect of the change raises +0x5ee4 past the
    next step and past +0x5ee0 (8e8354F, 8e8358T)."""
    mc, m = rec.mc, rec.w.match
    base = [x for x in json.load(open(os.environ['P3SIM2_BASE'])) if x.get('world') == os.environ.get('P3SIM2_WORLD')]
    if not base:
        raise ValueError('no base recipe for this world')
    b = r.choice(base)
    for a, hx in b['writes']:
        rec.put(a, bytes.fromhex(hx))
    t = mc.i32(m + 0xb0)
    rec.i32(m + 0x5ee0, t - r.choice([1, 30, 200]))
    rec.i32(m + 0x5ee4, t - r.choice([0, 1, 50]))
    # swap the places (+0x831) of two of a side's eleven: the reselect inside
    # the change then moves them and puts +0x5ee4 at now + 0xa0
    T = mc.u32(m + r.choice([0x88, 0x8c]))
    pl = [mc.u32(T + 0x4cc + 4 * k) for k in range(11)]
    pl = [p for p in pl if p]
    if len(pl) >= 2 and r.random() < 0.8:
        a, c = r.sample(pl, 2)
        va, vc = mc.u8(a + 0x831), mc.u8(c + 0x831)
        rec.i8(a + 0x831, vc)
        rec.i8(c + 0x831, va)
    rec.p2l2_mask = M7.padded_persons(mc, m)
    return [tuple(c) for c in b['calls']]


KILL_GENS = [gen_kick_ready, gen_mode6, gen_press, gen_lastmin, gen_skip2, gen_marked, gen_atrest]


GUIDE_GENS = [gen_skip, gen_queue, gen_take, gen_take, gen_blow, gen_deadball, gen_shootball, gen_adv, gen_adv,
              gen_modes, gen_modes]                # steered seeds of guide only (not in the base fixtures)
P_BALL = 0.0                          # guide --ball: share of tries that steer the ball
P_RNG = 0.0                           # guide --rng: share of tries with scripted random draws
P_CALL = 0.1                          # guide --call: share of tries with another mode / period / span


def steer_ball(rec, r):
    """Put the ball (no one holding it) at the point of its path this tick
    on or just past a line of the pitch, so keep_in_play reports a goal
    line, a touch line or a goal (+0x3ef0 set): the switch of F2. The ball
    is in play (+0x6c8 0x200)."""
    mc, m = rec.mc, rec.w.match
    b = mc.u32(m + 0x68)
    t = mc.i32(m + 0xb0)
    first, last = mc.i32(b + 4), mc.i32(b + 8)
    lo = first if t <= first else t
    at = (first if t <= first else t) if lo < last else last
    idx = at - first
    if not 0 <= idx < 1000:
        return
    L_, W_ = mc.i32(b + 0x20), mc.i32(b + 0x24)
    pick = r.choice
    rec.i32(m + 0x423f8, 0)
    rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x200)
    e = b + 0x58 + 16 * idx
    rec.i32(e, pick([-1, -2, 0, 1, W_ // 2, W_ // 2 - 40, W_ // 2 + 41, W_ - 1, W_, W_ + 1]))
    rec.i32(e + 4, pick([-1, -2, 0, L_ // 2, L_, L_ + 1, L_ + 2, 5, L_ - 5]))
    if P_(r, 0.4):
        rec.i32(b + 0x3ef0, pick([0] + [x for x in rec.w.teams if x]))


def guide(names, seconds, seed, base, want=2, p_fresh=0.25, plant=0):
    """Search each world for cases that take new branch directions or kill
    gate mutants not yet killed `want` times (see above)."""
    from oracle_lib import TargetMachine, write_image
    write_image(TargetMachine())
    jumps = L.branches(SIM415, SIM_SIZE)
    sites = _patch_sites()
    consts = _sim_consts()
    b = json.load(open(base))
    seen = {tuple(x) for x in b['seen']}
    bounds = {tuple(x) for x in b.get('bounds', [])}
    kills = collections.Counter({tuple(k): n for k, n in b['kills']})
    os.makedirs(GUIDED, exist_ok=True)
    gate_vals = sorted({k + d for _, k in VERSION_GATES for d in (-1, 0, 1)})
    for name in names:
        w, rec = _world(name)
        mc, m = rec.mc, w.match
        pr = SimProbe(mc, m, jumps)
        _sane_setup(rec)
        r = random.Random(f'{seed}:guide:{name}')
        path = os.path.join(GUIDED, f'{name}.json')
        kept = json.load(open(path)) if os.path.exists(path) else []
        corpus = _fixture_cases(name) + kept
        fields, reached = {}, {}
        ptrs = [p for p in w.players + w.teams + w.officials if p]
        tick = mc.i32(m + 0xb0)
        t0, n, nk, faults = time.time(), 0, 0, 0
        while time.time() - t0 < seconds:
            n += 1
            if getattr(rec, 'poisoned', False):
                w, rec = _world(name)
                mc = rec.mc
                pr = SimProbe(mc, m, jumps)
                _sane_setup(rec)
            if plant and nk >= plant:
                break
            if plant or r.random() < p_fresh or not corpus:
                rec.kind = None
                try:
                    if plant:
                        gname = GUIDE_GENS[n % len(GUIDE_GENS)].__name__
                        calls = GUIDE_GENS[n % len(GUIDE_GENS)](rec, r)
                    else:
                        calls = gen_mix(rec, r) if r.random() < 0.6 else r.choice(GUIDE_GENS)(rec, r)
                except Exception:          # noqa: BLE001  (a generator reading a broken world)
                    _reset(rec)
                    faults += 1
                    continue
                src = None
            else:
                src = r.randrange(len(corpus))
                calls = _replay(rec, corpus[src])
                if src not in fields:
                    pre = list(rec.writes)
                    pr.start(reads=True)
                    _safe_run(rec, calls)
                    fields[src] = [(a, s) for a, s in pr.reads.items()
                                   if a - m not in NO_FUZZ and not 0x00400000 <= a < READ_ONLY_END]
                    reached[src] = sorted({GATE_AT[a][0] + d for a, _ in pr.gates if GATE_AT[a][1] == 'ver'
                                           for d in (-1, 0, 1)})
                    pr.reads = None
                    for a, hx in pre:
                        rec.put(a, bytes.fromhex(hx))
                fl = fields[src]
                for _ in range(r.randint(1, 4)):
                    if not fl:
                        break
                    a, s = r.choice(fl)
                    try:
                        cur = int.from_bytes(mc.read(a, s), 'little')
                    except Exception:
                        continue
                    rec.put(a, _fuzz_value(r, cur, s, tick, consts, ptrs).to_bytes(s, 'little'))
                if r.random() < 0.3:
                    vals = reached.get(src) if r.random() < 0.7 else None
                    rec.i16(m + VERSION, r.choice(vals or gate_vals))
                if r.random() < P_BALL:
                    try:
                        steer_ball(rec, r)
                    except Exception:          # noqa: BLE001  (the fuzz broke the ball pointer)
                        _reset(rec)
                        faults += 1
                        continue
                if r.random() < P_RNG:
                    # the next draws of the match RANDOM: some forced to 0
                    L.scripted_draws(rec, r, L.MATCH_RANDOM, k=24, zero=r.choice([0.1, 0.3, 0.6, 0.9]))
                if r.random() < P_CALL:
                    t1 = mc.i32(m + 0xb0) + 1
                    mode = r.choice([0, 1, 2, 3, 4, 5, 6, 6, 6, 7, 8])
                    a3 = r.choice([-1, 0, 1, 2, 3, 4, 5])
                    calls = [(SIM410, m, [mode, a3, r.choice([0, 1, 45, 90]), r.choice([0, 1, 30]), t1])]
            if not _sane_before(rec):
                _reset(rec)
                faults += 1
                continue
            rec.p2l2_mask = M7.padded_persons(mc, m)
            writes = list(rec.writes)
            pr.start()
            w.p3sim2_far[0] = 0
            case, err = _safe_run(rec, calls)
            if getattr(rec, 'poisoned', False):
                # rebuild the world on a fresh machine
                w, rec = _world(name)
                mc = rec.mc
                pr = SimProbe(mc, m, jumps)
                _sane_setup(rec)
                faults += 1
                continue
            if case is None or w.p3sim2_far[0]:
                faults += 1
                continue
            new = pr.dirs - seen
            newb = pr.bounds - bounds
            hits = set(pr.gates)
            killed = _kill_check(rec, writes, calls, case, hits, kills, sites, want=want) if hits else []
            if plant:
                new, newb, killed = set(), set(), []
                recipe = {'writes': writes, 'calls': [list(c) for c in calls],
                          'why': [f'plant {gname}']}
                kept.append(recipe)
                nk += 1
                with open(path + '.tmp', 'w') as f:
                    json.dump(kept, f, separators=(',', ':'))
                os.replace(path + '.tmp', path)
                continue
            if new or killed or newb:
                seen |= new
                bounds |= newb
                for key in killed:
                    kills[key] += 1
                recipe = {'writes': writes, 'calls': [list(c) for c in calls],
                          'why': [f'{a:08x}{"T" if d == jumps[a][0] else "F"}' for a, d in sorted(new)] +
                                 [f'kill {a:08x}:{v:#x}' for a, _, v in killed] +
                                 [f'cmp {a:08x}:{d}' for a, d in sorted(newb)]}
                kept.append(recipe)
                corpus.append(recipe)
                nk += 1
                with open(path + '.tmp', 'w') as f:
                    json.dump(kept, f, separators=(',', ':'))
                os.replace(path + '.tmp', path)
        print(f'{name}: {n} tries, {nk} kept, {faults} faults; directions {len(seen)}', flush=True)
    json.dump({'seen': sorted(seen), 'kills': [[list(k), c] for k, c in kills.items()],
               'bounds': sorted(bounds)}, open(base + '.after.' + str(os.getpid()), 'w'))


# -- aimed search (P3-SIM5) ----------------------------------------------------------------
# `aim` goes after the branch directions no case takes yet. For a branch
# instruction some fixture case executes (in the other direction), it
# replays that case with a memory read hook and notes the last fields read
# (by any code: simulate or a callee) before the branch; then it rewrites
# 1..3 of those fields with values around their own and simulate's
# constants and, now and then, scripts the next draws of the match RANDOM
# with chosen fractions of their range (frac_draws: the state cell is the
# inverse of RANDOM::get's tempering, so a draw below n gives
# floor(fraction * n) whatever n is). The original decides every kept
# case, which is stored as a guided recipe.
AIM_SKIP = {0x008e310e}               # quick-result mode (decision S1)
FRACS = [0.0, 0.0, 0.0, 1e-9, 0.02, 0.25, 0.5, 0.75, 0.98, 0.999999]


def _temper(y):
    """RANDOM::get's output before the range (31 bits) for a state cell."""
    y ^= y >> 11
    y ^= ((y & 0xff3a58ad) << 7) & 0xffffffff
    y ^= ((y & 0xffffdf8c) << 15) & 0xffffffff
    return ((y >> 18) ^ y) & 0x7fffffff


def _untemper(v):
    """A state cell whose tempered output is v (31 bits)."""
    y = v & 0x7fffffff
    y ^= y >> 18
    y ^= (y << 15) & 0xefc60000
    x = y
    for _ in range(5):
        x = y ^ ((x << 7) & 0x9d2c5680)
    y = x & 0xffffffff
    y ^= (y >> 11) ^ (y >> 22)
    assert _temper(y) == v & 0x7fffffff
    return y


def frac_draws(rec, r, k=40, fracs=None, idx=None):
    """The next k draws of the match RANDOM at the given fractions of their
    range (no twist within them)."""
    st = rec.w.match + L.MATCH_RANDOM + 4
    if idx is None:
        idx = r.randint(k + 1, 624)
    rec.i32(st + 0x9c0, idx)
    fr = fracs or FRACS
    out = []
    for j in range(k):
        f = fr[j] if isinstance(fr, tuple) else r.choice(fr)
        rec.i32(st + 4 * (idx - 1 - j), _untemper(min(int(f * 2 ** 31), 2 ** 31 - 1)))
        out.append(f)
    return out


class RecentReads:
    """The last memory reads (heap and the exe's data) before the first
    execution of each watched address during one run."""

    def __init__(self, mc, addrs, depth=48):
        from unicorn import UC_HOOK_CODE, UC_HOOK_MEM_READ
        self.mc, self.depth, self.on = mc, depth, False
        self.ring = collections.deque(maxlen=depth)
        self.at = {}
        self.addrs = set(addrs)
        self.h = [mc.uc.hook_add(UC_HOOK_MEM_READ, self._read, begin=lo, end=hi)
                  for lo, hi in ((HEAP, HEAP + 0x04000000 - 1), (READ_ONLY_END, oracle_lib.IMAGE_HI - 1))]
        self.h += [mc.uc.hook_add(UC_HOOK_CODE, self._code, begin=a, end=a) for a in self.addrs]

    def _read(self, uc, access, addr, size, value, _):
        if self.on:
            self.ring.append((addr, size))

    def _code(self, uc, addr, size, _):
        if self.on and addr in self.addrs and addr not in self.at:
            self.at[addr] = list(self.ring)

    def close(self):
        for h in self.h:
            self.mc.uc.hook_del(h)


def aim(names, secs, seed, base, budget=240, wanted_only=None):
    from oracle_lib import TargetMachine, write_image
    write_image(TargetMachine())
    jumps = L.branches(SIM415, SIM_SIZE)
    consts = _sim_consts()
    b = json.load(open(base))
    seen = {tuple(x) for x in b['seen']}
    wanted = {(a, d) for a, (t, f) in jumps.items() for d in (t, f) if (a, d) not in seen and a not in AIM_SKIP}
    if wanted_only:
        wanted = {w for w in wanted if w[0] in wanted_only}
    spent = collections.Counter()           # seconds spent per branch address
    os.makedirs(GUIDED, exist_ok=True)
    print(f'aim: {len(wanted)} directions wanted at {len({a for a, _ in wanted})} branches', flush=True)
    for name in names:
        targets = {a for a, _ in wanted}
        if not targets:
            break
        w, rec = _world(name)
        mc, m = rec.mc, w.match
        pr = SimProbe(mc, m, jumps)
        _sane_setup(rec)
        r = random.Random(f'{seed}:aim:{name}')
        path = os.path.join(GUIDED, f'{name}.json')
        kept = json.load(open(path)) if os.path.exists(path) else []
        corpus = _fixture_cases(name)
        cand = collections.defaultdict(list)
        t0 = time.time()
        for i, c in enumerate(corpus):
            calls = _replay(rec, c)
            pr.start()
            case, err = _safe_run(rec, calls)
            if case is None:
                continue
            for a in {a for a, _ in pr.dirs} & targets:
                cand[a].append(i)
        ptrs = [p for p in w.players + w.teams + w.officials if p]
        tick = mc.i32(m + 0xb0)
        nk = tries = faults = 0
        print(f'{name}: probe {len(corpus)} cases {time.time() - t0:.0f}s; candidates at '
              f'{" ".join(f"{a:x}:{len(v)}" for a, v in sorted(cand.items()))}', flush=True)
        recent = {}
        for a in sorted(cand, key=lambda a: spent[a]):
            if a not in {x for x, _ in wanted} or spent[a] >= budget:
                continue
            ta = time.time()
            while time.time() - ta < secs and a in {x for x, _ in wanted}:
                tries += 1
                if getattr(rec, 'poisoned', False):
                    w, rec = _world(name)
                    mc = rec.mc
                    pr = SimProbe(mc, m, jumps)
                    _sane_setup(rec)
                i = r.choice(cand[a])
                src = corpus[i]
                if (i, a) not in recent:
                    rr = RecentReads(mc, [a])
                    calls = _replay(rec, src)
                    rr.on = True
                    _safe_run(rec, calls)
                    rr.on = False
                    rr.close()
                    lst = []
                    for ad, sz in reversed(rr.at.get(a, [])):
                        if (ad, sz) not in lst and ad - m not in NO_FUZZ:
                            lst.append((ad, sz))
                    recent[(i, a)] = lst[:24]
                fl = recent[(i, a)]
                calls = _replay(rec, src)
                for _ in range(r.randint(1, 3)):
                    if not fl:
                        break
                    ad, sz = fl[min(int(r.expovariate(1 / 4)), len(fl) - 1)]
                    try:
                        cur = int.from_bytes(mc.read(ad, sz), 'little')
                    except Exception:          # noqa: BLE001
                        continue
                    rec.put(ad, _fuzz_value(r, cur, sz, tick, consts, ptrs).to_bytes(sz, 'little'))
                if r.random() < 0.4:
                    frac_draws(rec, r, k=r.choice([8, 24, 48]))
                if not _sane_before(rec):
                    _reset(rec)
                    faults += 1
                    continue
                rec.p2l2_mask = M7.padded_persons(mc, m)
                writes = list(rec.writes)
                pr.start()
                w.p3sim2_far[0] = 0
                case, err = _safe_run(rec, calls)
                if getattr(rec, 'poisoned', False) or case is None or w.p3sim2_far[0]:
                    faults += 1
                    continue
                new = pr.dirs & wanted
                if new:
                    wanted -= new
                    recipe = {'writes': writes, 'calls': [list(c) for c in calls],
                              'why': ['aim ' + ' '.join(f'{x:08x}{"T" if d == jumps[x][0] else "F"}'
                                                        for x, d in sorted(new))]}
                    kept.append(recipe)
                    corpus.append(recipe)
                    j = len(corpus) - 1
                    for x in {x for x, _ in pr.dirs} & targets:
                        cand[x].append(j)
                    nk += 1
                    print(f'  {name}: {recipe["why"][0]} (try {tries})', flush=True)
                    with open(path + '.tmp', 'w') as f:
                        json.dump(kept, f, separators=(',', ':'))
                    os.replace(path + '.tmp', path)
            spent[a] += time.time() - ta
        print(f'{name}: {tries} tries, {nk} kept, {faults} faults; wanted left {len(wanted)}', flush=True)
    print('wanted left: ' + ' '.join(f'{a:08x}{"T" if d == jumps[a][0] else "F"}' for a, d in sorted(wanted)))


def main(argv):
    import argparse
    oracle_lib.set_target('4.1.5')
    ap = argparse.ArgumentParser()
    ap.add_argument('cmd', choices=['take', 'gen', 'cover', 'gates', 'list', 'fcover', 'guide', 'aim'])
    ap.add_argument('rest', nargs='*')
    ap.add_argument('--save', default='222')
    ap.add_argument('--id', type=int, default=1051)
    ap.add_argument('--max', type=int, default=40)
    ap.add_argument('--quiet', type=int, help='quiet ticks among the snapshots (default max/5)')
    ap.add_argument('--n', type=int, default=200)
    ap.add_argument('--only')
    ap.add_argument('--seed', type=int, default=1)
    ap.add_argument('--limit', type=int)
    ap.add_argument('--out')
    ap.add_argument('--no-kills', action='store_true')
    ap.add_argument('--part', help='guide: i/k, every k-th world from i')
    ap.add_argument('--secs', type=float, default=15)
    ap.add_argument('--rng', type=float, default=0.0, help='guide: share of tries with scripted random draws')
    ap.add_argument('--plant', type=int, default=0,
                    help='guide: keep this many cases per world from --gens in turn, new coverage or not')
    ap.add_argument('--gens', help='guide: comma list of steered generators (default GUIDE_GENS)')
    ap.add_argument('--fresh', type=float, default=0.25, help='guide: share of tries from a fresh generated case')
    ap.add_argument('--skip', type=int, default=0, help='guide: leave out the first N worlds (of the part)')
    ap.add_argument('--call', type=float, default=0.1, help='guide: share of tries with another call')
    ap.add_argument('--ball', type=float, default=0.0, help='guide: share of tries that steer the ball (steer_ball)')
    ap.add_argument('--base', help='guide: fcover --out file (directions seen, kills)')
    ap.add_argument('--budget', type=float, default=240, help='aim: seconds per branch over all worlds')
    ap.add_argument('--at', help='aim: comma list of branch addresses (hex) to aim at (default all not taken)')
    ap.add_argument('--kinds', help='comma list of generators (default all: ' + ','.join(KINDS) + ')')
    a = ap.parse_args(argv)
    global ONLY_KINDS
    if a.kinds:
        ONLY_KINDS = set(a.kinds.split(','))
    if a.cmd == 'take':
        take(a.save, a.id, a.max, a.seed, a.quiet)
    elif a.cmd == 'list':
        for g, (_, _, wt) in TICK_GROUPS.items():
            print(g, round(wt, 4))
    elif a.cmd == 'gen':
        generate(a.n, a.only, a.seed, limit=a.limit)
    elif a.cmd == 'gates':
        generate(a.n, a.only or PREFIX, a.seed, gates=True, limit=a.limit)
    elif a.cmd == 'cover':
        n = int(a.rest[0]) if a.rest else 20
        cover(n, a.rest[1] if len(a.rest) > 1 else PREFIX)
    elif a.cmd == 'fcover':
        fcover(a.only or PREFIX, a.out, kills_too=not a.no_kills)
    elif a.cmd == 'guide':
        names = [g for g in TICK_GROUPS if g.startswith(a.only or PREFIX)]
        if a.part:
            i, k = map(int, a.part.split('/'))
            names = names[i::k]
        names = names[a.skip:]
        if a.limit:
            names = names[:a.limit]
        global P_BALL, P_CALL, P_RNG, GUIDE_GENS
        if a.gens:
            GUIDE_GENS = [g for n in a.gens.split(',') for g in (KILL_GENS if n == 'KILL' else [globals()[n]])]
        P_BALL, P_CALL, P_RNG = a.ball, a.call, a.rng
        guide(names, a.secs, a.seed, a.base, p_fresh=a.fresh, plant=a.plant)
    elif a.cmd == 'aim':
        names = [g for g in TICK_GROUPS if g.startswith(a.only or PREFIX)]
        if a.part:
            i, k = map(int, a.part.split('/'))
            names = names[i::k]
        names = names[a.skip:]
        random.Random(a.seed).shuffle(names)
        if a.limit:
            names = names[:a.limit]
        at = {int(x, 16) for x in a.at.split(',')} if a.at else None
        aim(names, a.secs, a.seed, a.base, a.budget, at)


if __name__ == '__main__':
    main(sys.argv[1:])
