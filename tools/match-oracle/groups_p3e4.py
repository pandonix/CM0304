"""P3-E4 fixture groups: MATCH_MANAGER::load_tactics (00968f30) with the
library lookup 006a6660 and TACTICS assignment 008bd120, on cm0304.exe
4.1.5 (batch-p3.tsv, stream E).

Worlds are LibWorld: groups_p3e.Snap4d (the real match state just before a
load_tactics call sample) with the tactic library made reachable. In the
samples the process registry ([0xeee4fc]) and the tactic server's list
(server +8) are the replay's Python stand-ins (replay_pkm.py
install_tactic_library), which a plain machine cannot call. The world puts
an x86 stand-in in their place, as groups_p2l4 does for the event list:
  list +0 vtable (slot 9: mov eax,[esp+4]; mov edx,[ecx+4]; mov eax,[edx+eax*4]; ret 4)
       +4 pointer array
The registry is a new list whose entry 0x14 (the tactic server's process
id, byte [0xd0d317]) is the sample's server; the server's own list keeps
its place (+8, count at +0x10 as before) and gets an array of the sample's
library records (the 0x3c8-byte TACTICS the replay allocated in index
order). The JS side reads the same arrays (src/core/tactic-library.js
memoryWorld).

Block probes. 006a6660 reads a tactic from disk when the library may not be
asked (file version below 0xdd, ...). That branch is not ported: cases that
reach it are dropped (the hook at 006a66b2 faults), except in probes:
  * 006a6660 called with a third argument PROBE: the disk branch returns 2
    at once (the port's m.hooks.tacticFromDisk does the same);
  * 00968f30 called with PROBE and a dump address after its argument: the
    call of 006a6660 returns 1 at once after its index and version (low 16
    bits) are written to dump +0 / +4 (the port's m.hooks.loadTactic).
So load_tactics' choice is compared for every file version.

  groups_p3e4.py samples                       real load_tactics samples -> fixtures
  groups_p3e4.py cover <fn415> <group>[,<group>] [n]   branch coverage
"""
import collections
import json
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p2l as L                                # noqa: E402
import groups_p2l4 as L4                              # noqa: E402
import groups_p3e as E                                # noqa: E402

LOAD, LIB, ASSIGN = 0x00968f30, 0x006a6660, 0x008bd120
SIZES = {LOAD: 3122, LIB: 342, ASSIGN: 0x8a}
# 4.1.5 -> 4.1.0 of this stream's functions
P3E4 = {LOAD: 0x0095ca60, LIB: 0x006a2210, ASSIGN: 0x008b35b0}
RETURNS = dict(E.RETURNS)
_KIND = {LOAD: None, LIB: 'u8', ASSIGN: 'u32'}
for _f, _k in _KIND.items():
    RETURNS[P3E4[_f]] = _k

PROCESSES = 0x00eee4fc
COUNTER = 0x00eecc48          # load_tactics' static call counter
SERVER_ID = 0x00d0d317
TACTICS_VT = 0x00ab5650
DISK = 0x006a66b2            # 006a6660: the disk branch
ERROR_LOG = 0x00981500
PROBE = 0x50334534           # 'P3E4' (src/test/ports-p3e4.js)
N_IDS = 0x100
N_LIB = 0x40


def F(fn415):
    return P3E4[fn415]


class LibWorld(E.Snap4d):
    """Snap4d of a load_tactics sample, the library behind x86 stand-ins."""

    def build(self):
        super().build()
        mc = self.mc
        code = mc.alloc(0x10)
        mc.write(code, L4.STUB_LIST)
        vt = mc.alloc(0x40)
        mc.w32(vt + 0x24, code)
        # the sample's server and records (see the module doc)
        servers = []
        for a, n in sorted(mc.sizes.items()):
            if n == 0x100:
                lvt = mc.u32(a + 8)
                if 0x10000000 <= lvt < 0x20000000 and mc.u32(lvt + 0x24) >> 16 == 0x0d00:
                    servers.append(a)
        if len(servers) != 1:
            raise oracle_lib.OracleError(f'tactic server not found ({len(servers)} candidates)')
        self.server = s = servers[0]
        self.recs = [a for a, n in sorted(mc.sizes.items()) if n == 0x3c8 and mc.u32(a) == TACTICS_VT]
        if len(self.recs) != mc.u16(s + 0x10):
            raise oracle_lib.OracleError(f'{len(self.recs)} records, count {mc.u16(s + 0x10)}')
        # one slot before the array holds a record too, so an index of -1
        # that got past the range test would load it
        self.lib = mc.alloc(4 * (N_LIB + 1)) + 4
        mc.w32(self.lib - 4, self.recs[0])
        for i, t in enumerate(self.recs):
            mc.w32(self.lib + 4 * i, t)
        mc.w32(s + 8, vt)
        mc.w32(s + 0xc, self.lib)
        self.reg = mc.alloc(0x10)
        self.ids = mc.alloc(4 * N_IDS)
        mc.w32(self.reg, vt)
        mc.w32(self.reg + 4, self.ids)
        mc.w32(self.reg + 8, N_IDS)
        mc.w32(self.ids + 4 * mc.u8(SERVER_ID), s)
        mc.w32(PROCESSES, self.reg)
        self.dump = mc.alloc(0x10)
        install_hooks(self)


def install_hooks(w):
    from unicorn import UC_HOOK_CODE
    from unicorn.x86_const import UC_X86_REG_ESP, UC_X86_REG_EIP, UC_X86_REG_EAX
    from machine import TEB
    mc = w.mc
    st = {'load': None, 'disk': None}

    def u32(uc, a):
        return int.from_bytes(uc.mem_read(a, 4), 'little')

    def ret(uc, esp, pops, eax):
        uc.reg_write(UC_X86_REG_EAX, eax)
        uc.reg_write(UC_X86_REG_EIP, u32(uc, esp))
        uc.reg_write(UC_X86_REG_ESP, esp + 4 + pops)

    def load_entry(uc, addr, size, _):
        esp = uc.reg_read(UC_X86_REG_ESP)
        st['load'] = u32(uc, esp + 0xc) if u32(uc, esp + 8) == PROBE else None

    def lib_entry(uc, addr, size, _):
        esp = uc.reg_read(UC_X86_REG_ESP)
        r = u32(uc, esp)
        if LOAD <= r < LOAD + SIZES[LOAD]:
            st['disk'] = None
            d = st['load']
            if d is None:
                return
            uc.mem_write(d, struct.pack('<II', u32(uc, esp + 4), u32(uc, esp + 8) & 0xffff))
            w.rec_dirty(d)
            ret(uc, esp, 8, 1)
            return
        st['disk'] = (esp, u32(uc, TEB)) if u32(uc, esp + 0xc) == PROBE else None

    def disk(uc, addr, size, _):
        if st['disk'] is None:
            mc.fault = '006a6660 reads a tactic from disk (not ported)'
            uc.emu_stop()
            return
        esp, seh = st['disk']
        st['disk'] = None
        uc.mem_write(TEB, seh.to_bytes(4, 'little'))
        ret(uc, esp, 8, 2)

    def error_log(uc, addr, size, _):
        mc.fault = '00981500 error log (not ported)'
        uc.emu_stop()
    mc.uc.hook_add(UC_HOOK_CODE, load_entry, begin=LOAD, end=LOAD)
    mc.uc.hook_add(UC_HOOK_CODE, lib_entry, begin=LIB, end=LIB)
    mc.uc.hook_add(UC_HOOK_CODE, disk, begin=DISK, end=DISK)
    mc.uc.hook_add(UC_HOOK_CODE, error_log, begin=ERROR_LOG, end=ERROR_LOG)
    w.rec_dirty = lambda a: None


def lib_world(k):
    return type(f'LibWorld_{k}', (LibWorld,), {'FN': LOAD, 'K': k})


def bind(rec):
    """Probe dumps are written by the hooks, which the Recorder's write
    hook does not see: mark their page."""
    w = rec.w
    if getattr(w, '_bound', None) is not rec:
        w._bound = rec
        w.rec_dirty = lambda a: rec.dirty.update({a >> 12, (a + 7) >> 12})


# -- inputs ---------------------------------------------------------------------------

def edge(r, *vals):
    return r.choice(vals) + r.choice([-1, 0, 0, 1])


def set_library(rec, r, mild=False):
    """Registry, server flag +0x38, count +0x10 and the list entries."""
    w, mc = rec.w, rec.mc
    s = w.server
    k = r.random()
    if not mild and r.random() < 0.05:
        rec.i8(SERVER_ID, 0x15)                       # another process id (odd)
        rec.i32(w.ids + 4 * 0x15, s)
    if not mild and k < 0.04:
        rec.i32(PROCESSES, 0)
    elif not mild and k < 0.08:
        rec.i32(w.ids + 4 * mc.u8(SERVER_ID), 0)
    if r.random() < (0.15 if mild else 0.3):
        rec.i8(s + 0x38, r.choice([1, 0x80, 0xff]))
    n = len(w.recs)
    if r.random() < (0.15 if mild else 0.4):
        rec.i16(s + 0x10, r.choice([0, 1, 0xb, 0xc, 0x1a, 0x1b, 0x1c, 0x1d, n - 1, n + 1, N_LIB, 0x7fff, 0x8000, 0xffff]))
    if r.random() < (0.1 if mild else 0.3):
        for _ in range(r.randint(1, 4)):
            rec.i32(w.lib + 4 * r.randrange(N_LIB), r.choice([0, r.choice(w.recs), r.choice(w.tactics)]))
    for i in range(n, N_LIB):
        if r.random() < 0.05:
            rec.i32(w.lib + 4 * i, r.choice(w.recs))


def shake_record(rec, r, t):
    """Fields of a TACTICS the assignment copies."""
    mc = rec.mc
    if r.random() < 0.5:
        rec.i32(t + 0x2a, r.getrandbits(32))
        rec.i8(t + 0x2e, r.getrandbits(8))
    if r.random() < 0.3:
        rec.i8(t + 0x2f, r.choice([10, 11, 0x7f]))
    if r.random() < 0.5:
        for o in (0x3ba, 0x3be, 0x3c2):
            if r.random() < 0.5:
                rec.i32(t + o, r.getrandbits(32))
    if r.random() < 0.5:
        for _ in range(r.randint(1, 12)):
            rec.i8(t + 0x30 + r.randrange(11 * 0x52), r.getrandbits(8))
    del mc


VERS = [0xd8, 0xd9, 0xda, 0xdb, 0xdc, 0xdd, 0xde, 0xe0]
CODES = [0xeb, 0xf4, 0xfd, 0x145, 0x14e, 0x157, 0x1a8, 0xd54, 0xd5d, 0x10e1, 0x1087, 0xa15f, 0x1024, 0x20b, 0x1c3,
         0x21d, 0xcfd5, 0xcfd1, 0xcfd2, 0xcfd3, 0xaca9, 0xacaa, 0xacab, 0x113b, 0xa548, 0x160, 0xa0fc, 0x1b1]
MOODS = [0x1d, 0x1c, 0x1b, 0x1a, 0x19, 0x16, 0x12, 0x10, 0xf, 0x11, 5, 4, 3, 0]


def gen_load(rec, r, probe):
    """00968f30 with the fields its choice reads."""
    bind(rec)
    w, mc, m = rec.w, rec.mc, rec.w.match
    g = w.call['ecx'] if r.random() < 0.6 else r.choice([x for x in w.managers if x])
    team, opp = mc.u32(g + 0x6c), mc.u32(g + 0x70)
    t = g + 0x8f0
    if mc.i8(t + 0x2f) < 10:
        rec.i8(t + 0x2f, 10)
    if r.random() < 0.3:
        rec.i32(COUNTER, r.choice([5, 6, 6, 7, 0, 999, -1]))
    # mentality: thresholds before or after the 0.7 x + 3 rescale
    k = r.random()
    if k < 0.6:
        e = edge(r, *MOODS)
    elif k < 0.8:
        e = r.randint(-15, 45)
    else:
        e = r.choice([-0x80000000, 0x7fffffff, r.randint(-1000, 1000), 0x3fffffff])
    if r.random() < 0.03:
        e = -10                       # 0.7 x + 3 lands on -4 exactly (rounding towards zero)
        rec.i32(g + 0x88c, r.choice([16, 17]))
    rec.i32(g + 0x884, e)
    rec.i8(g + 0x890, r.choice([0, 0, 0, 1, 0x80]))
    rec.i8(g + 0x880, r.choice([0, 0, 0, 1, 0x80]))
    rec.i8(g + 0x873, r.choice([0, 0, 1, 2]))
    if r.random() < 0.6:
        f = mc.u32(m + 0x6c8) & ~0x20050
        f |= r.choice([0, 0x20000]) | r.choice([0, 0x40]) | r.choice([0, 0x10])
        rec.i32(m + 0x6c8, f)
    rec.i8(g + 0x7bc, r.choice([1, 2, 3, 4, 5, 10, 15, 20, 20, 30, 50, 100, 127, r.randint(1, 40)]))
    L.reseed(rec, r, L.MATCH_RANDOM)
    if r.random() < 0.5:
        rec.i32(g + 0xd2c, r.choice(CODES + [0, r.getrandbits(32)]))
    # minutes left: the plain form (MATCH+8 set: +0x6b8 - +0x6b4), the clock, or none
    k = r.random()
    if k < 0.15:
        rec.i8(m + 4, 0)
    elif k < 0.7:
        rec.i8(m + 4, 1)
        rec.i8(m + 8, 1)
        rec.i32(m + 0x6b4, 0)
        rec.i32(m + 0x6b8, r.choice([r.randint(0, 95), r.randint(0, 20), edge(r, 0, 5, 7, 12, 27, 52, 64, 125),
                                     r.randint(-50, 300)]))
    else:
        rec.i8(m + 4, 1)
    d = r.choice([edge(r, 0, -5, 5, -2, 2), r.randint(-6, 6), r.randint(-6, 6), r.choice([-1290, 1291, 0x800, -0x800, 0x7fffffff])])
    if r.random() < 0.1:
        # the score tests at their edges: no clock (90 minutes) against
        # 2d + 5, or no minutes left with d = -1
        k = r.random()
        if k < 0.5:
            rec.i8(m + 4, 0)
            d = r.choice([42, 43, 44])
        else:
            rec.i8(m + 4, 1)
            rec.i8(m + 8, 1)
            rec.i32(m + 0x6b4, 0)
            rec.i32(m + 0x6b8, 0)
            d = r.choice([-1, -1, -2, 0])
    elif r.random() < 0.35 and mc.u8(m + 8) == 1 and mc.u8(m + 4) == 1:
        # minutes left at the mood thresholds (half the mood + 2 / 5 / 10)
        half = int(mc.i8(g + 0x7bc) / 2)
        rec.i32(m + 0x6b8, half + r.choice([1, 2, 3, 4, 5, 6, 9, 10, 11]))
    rec.i32(g + 0x8cc, d)
    for tm in (team, opp):
        if r.random() < 0.5:
            rec.i8(tm + 0x4ac, r.randint(0, 4))
        if r.random() < 0.3:
            rec.i8(tm + 4, r.randint(0, 3))
    rec.i8(g + 0x875, r.choice(list(range(0x17)) + [r.getrandbits(8)]))
    rec.i32(g + 8, r.getrandbits(32) if r.random() < 0.3 else r.randint(0, 7))
    rec.i32(g + 0x88c, edge(r, 0, 9, 10, 12, 13, 14, 16))
    for o in (0x800, 0x7fc, 0x804):
        rec.i32(g + o, r.choice([r.randint(0, 6), edge(r, 3), r.randint(-2, 10)]))
    if r.random() < 0.5:
        rec.i32(team + 0x568, r.choice([11, 10, 9, 8, 11]))
        rec.i32(opp + 0x568, r.choice([11, 10, 9, 11]))
    k = r.random()
    if k < 0.3:
        rec.i8(team + 0x564, r.choice([11, 12, 13, 14, 15, 16, 0x12, 0x16, 0x1b, 0x20]))
    elif k < 0.33:
        rec.i8(team + 0x564, r.choice([0, 1, 5, 10, -1, 0x40, 0x7f]))
    if r.random() < 0.5:
        for o in range(0x80c, 0x868, 2):           # the role positions it rewrites
            if r.random() < 0.5:
                rec.i16(g + o, r.getrandbits(16))
    opt = r.choice([0, 0, 1, 1, 0xff, 2, 0x101, r.getrandbits(32)])
    if probe and r.random() < 0.05:
        # early file versions, a mentality of -1 (before or after the
        # rescale) and three or more of +0x800 below +0x7fc
        rec.i32(g + 0x884, r.choice([-1, -6]))
        rec.i32(g + 0x800, r.choice([3, 4]))
        rec.i32(g + 0x7fc, r.choice([4, 5, 2]))
        rec.i16(m + 6, 0xd8)
        return [(F(LOAD), g, [opt, PROBE, w.dump])]
    if probe:
        rec.i16(m + 6, r.choice(VERS + [0, 0xffff, 0x100]))
        return [(F(LOAD), g, [opt, PROBE, w.dump])]
    rec.i16(m + 6, r.choice([0xdc, 0xdd, 0xe0, 0xe0, 0xe0, 0xffff, 0x7fff]))
    set_library(rec, r, mild=True)
    return [(F(LOAD), g, [opt])]


def gen_load_real(rec, r):
    return gen_load(rec, r, False)


def gen_load_probe(rec, r):
    return gen_load(rec, r, True)


def gen_lib(rec, r):
    """006a6660 directly, the disk branch probed."""
    bind(rec)
    w, mc = rec.w, rec.mc
    t = r.choice(w.tactics)
    set_library(rec, r)
    n = mc.i16(w.server + 0x10)
    idx = r.choice([edge(r, 0, 0x1b, 0xb), r.randint(0, 0x1c), edge(r, n, len(w.recs)), r.choice([-1, 0x7fff, 0x8000]),
                    r.randint(0, 0x1a)])
    if r.random() < 0.04:
        idx = (idx & 0xffff) | (r.choice([1, 0xffff]) << 16)     # the compares read the low 16 bits
    ver = r.choice([edge(r, 0xdc, 0xdc, 0xdd), 0xe0, 0xe0, 0xdb, r.choice([0, 0x7fff, 0x8000, 0xffff])])
    if r.random() < 0.05:
        ver |= r.getrandbits(16) << 16
    if r.random() < 0.3:
        shake_record(rec, r, r.choice(w.recs))
    return [(F(LIB), t, [idx & 0xffffffff, ver & 0xffffffff, PROBE])]


def gen_assign(rec, r):
    """008bd120: one TACTICS takes another."""
    w = rec.w
    dst = r.choice(w.tactics + w.recs[:3])
    src = r.choice(w.recs + w.tactics + [dst])
    if r.random() < 0.7:
        shake_record(rec, r, src)
    if r.random() < 0.3:
        shake_record(rec, r, dst)
    return [(F(ASSIGN), dst, [src])]


GROUPS = {
    'm4-p3e4-load': (lib_world(0), gen_load_real, 0.4),
    'm4-p3e4-load-b': (lib_world(5), gen_load_real, 0.3),
    'm4-p3e4-load-c': (lib_world(8), gen_load_real, 0.2),
    'm4-p3e4-choice': (lib_world(1), gen_load_probe, 0.5),
    'm4-p3e4-choice-b': (lib_world(7), gen_load_probe, 0.4),
    'm4-p3e4-lib': (lib_world(2), gen_lib, 0.4),
    'm4-p3e4-lib-b': (lib_world(10), gen_lib, 0.2),
    'm4-p3e4-assign': (lib_world(3), gen_assign, 0.3),
}


# -- real call samples -> fixtures -----------------------------------------------------

def write_real():
    """Each load_tactics sample, called in its own LibWorld: the case must
    change what the sample recorded (the library is answered by the x86
    stand-in instead of the replay's)."""
    import random
    from oracle_lib import Recorder, TargetMachine, write_fixture
    cases_all = E.sample_cases(LOAD)
    ok = bad = 0
    for k, (doc, case) in enumerate(cases_all):
        mc = TargetMachine()
        w = lib_world(k)(mc, random.Random(k))
        rec = Recorder(w, RETURNS)
        bind(rec)
        call = case['calls'][0]
        got, err = rec.run([(F(LOAD), call['ecx'], list(call['args']))])
        if got is None:
            bad += 1
            print(f'sample {k}: {err}')
            continue
        want = {}
        for a, hx in case['changes']:
            for j in range(len(hx) // 2):
                want[a + j] = int(hx[2 * j:2 * j + 2], 16)
        have = {}
        for a, hx in got['changes']:
            for j in range(len(hx) // 2):
                have[a + j] = int(hx[2 * j:2 * j + 2], 16)
        from machine import STACK, STACK_SIZE
        want = {a: v for a, v in want.items() if not STACK <= a < STACK + STACK_SIZE}
        if want != have:
            diff = sorted(set(want) ^ set(have) | {a for a in set(want) & set(have) if want[a] != have[a]})
            bad += 1
            print(f'sample {k}: differs from the recording at {len(diff)} bytes, first {diff[0]:#x}')
            continue
        ok += 1
        name = f'm4-p3e4-real-{k:02d}'
        write_fixture(name, w, [got])
    print(f'{ok} samples reproduce, {bad} do not')


def cover(fn415, groups, n):
    """Conditional-branch directions of one function over the groups (n
    cases each, the generators' own seeds), faulting cases included."""
    import random
    from unicorn import UC_HOOK_CODE
    from oracle_lib import Recorder, TargetMachine
    jumps = L.branches(fn415, SIZES[fn415])
    seen = set()
    faults = collections.Counter()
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
        mc.uc.hook_add(UC_HOOK_CODE, hook, begin=fn415, end=fn415 + SIZES[fn415])
        for _ in range(n):
            case, err = rec.run(gen(rec, r))
            if case is None:
                faults[err.split(': ', 1)[-1][:60]] += 1
    total = 2 * len(jumps)
    hit = sum(1 for a, (t, ft) in jumps.items() for d in (t, ft) if (a, d) in seen)
    missing = [f'{a:08x}{"T" if d == t else "F"}' for a, (t, ft) in sorted(jumps.items())
               for d in (t, ft) if (a, d) not in seen]
    print(f'{fn415:08x}: branch directions {hit}/{total}' + (f'; not taken: {" ".join(missing)}' if missing else ''))
    for why, c in faults.most_common(5):
        print(f'  dropped {c}: {why}')


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['samples']:
        write_real()
    elif argv[:1] == ['cover']:
        n = int(argv[3]) if len(argv) > 3 else 500
        cover(int(argv[1], 16), [g for g in argv[2].split(',') if g], n)
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
