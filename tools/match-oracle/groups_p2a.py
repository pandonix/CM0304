"""P2-A fixture groups: batch 4a's functions under 2 KB (sub-batches 4a-1 to
4a-7 of tools/match-oracle/batch-4a.tsv), ported to src/core/act-*.js.

Two kinds of cases:

* Random cases (GROUPS, run by gen_fixtures.py --only m4-p2a-). Each group
  builds a world of a MATCH with its RANDOM, a MATCH_BALL, two teams of
  eleven players and their MATCH_MANAGERs, then calls one or more
  functions with randomised fields and arguments. Field values are drawn
  from pools that include the constants the function compares against
  (taken from its own instructions), so branch boundaries are hit.
* Real-match call samples (trace_match.py --samples, batch 4a): this file
  run as a script checks which samples of the ported functions reproduce
  in the original (check_samples.Checker) and writes the ones that do as
  fixtures m4-p2a-real-<run>-NNN.json next to the random groups.

    copy/venv-oracle/bin/python -I tools/match-oracle/groups_p2a.py samples [--check]

Functions are named by 4.1.0 address (oracle_lib.A maps them to 4.1.5).
"""
import glob
import json
import os
import re
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib  # noqa: E402
from machine import ROOT  # noqa: E402

RETURNS = {}
GROUPS = {}

HERE = os.path.dirname(os.path.abspath(__file__))
PORTS_JS = os.path.join(ROOT, 'src', 'test', 'ports-p2a.js')
SAMPLES = os.path.join(ROOT, 'copy', 'fixtures', 'match-samples')
CHECK = os.path.join(SAMPLES, 'p2a-check.json')
SUBS = ('4a-1', '4a-2', '4a-3', '4a-4', '4a-5', '4a-6', '4a-7')


def batch_rows():
    out = []
    for line in open(os.path.join(HERE, 'batch-4a.tsv')):
        if line.startswith('#') or line.startswith('order'):
            continue
        f = line.rstrip('\n').split('\t')
        if f[7] in SUBS:
            out.append(f)
    return out


def ported_js():
    """4.1.5 addresses registered in src/test/ports-p2a.js."""
    if not os.path.exists(PORTS_JS):
        return set()
    return set(re.findall(r"^\s*'([0-9a-f]{8})':", open(PORTS_JS).read(), re.M))


# -- random cases: the world ---------------------------------------------------------

from groups_m3_ball import BALL_SIZE, RANDOM_AT  # noqa: E402
from groups_m2 import MO  # noqa: E402
from groups_p1m import VERSIONS, ON_PITCH, WorldPlayers, coord_x, coord_y  # noqa: E402
from oracle_lib import rand_i32  # noqa: E402
from unicorn import UC_HOOK_MEM_READ, UC_HOOK_MEM_WRITE, UC_MEM_READ  # noqa: E402
from machine import GDT, HEAP, HEAP_SIZE, STACK, STACK_SIZE, TEB  # noqa: E402
from unicorn.x86_const import UC_X86_REG_EIP  # noqa: E402
import capstone  # noqa: E402

MGR_SIZE = 0x1000
PINFO_SIZE = 0x100
COMM_SIZE = 0x3c000          # the RANDOM at +0x3b4e8 runs to +0x3beb8
COMM_RANDOM = 0x3b4e8
RANDOM_IDX = 0x9c0          # RANDOM state: 624 words, then the draw index
RANDOM_SPAN = 0x9d0          # a RANDOM: 4-byte header, 624 words of state, index
STATS_SIZE = 0x600
REL_SIZE = 0x20
LIMIT = 3_000_000            # instructions per call (a wild loop count is a fault, not a stall)


class WorldP2A(WorldPlayers):
    """WorldPlayers plus what batch 4a's helpers reach: each team's
    MATCH_MANAGER (+0x444) and squad list (+0x4cc, counts +0x528 / +0x564,
    a player at +0x52c), each player's info block (+0xc60) and zone slot
    (+0x8ac = -1, none), the zone cell size, a second MATCH_BALL, a
    commentary object (event records, its own seeded RANDOM at +0x3b4e8,
    the +0x3b4e4 -> +0x7c chain), an object with 0x18-byte records
    (+0xf0, count +0x59c) and a MATCH_RELATIONSHIP-shaped source. Every
    heap object is labelled with a kind for the field fuzzer."""

    def build(self):
        super().build()
        mc, r, m = self.mc, self.rng, self.match
        orig = mc.call
        mc.wild = None

        def call(addr, args=(), **k):
            mc.wild = None
            out = orig(addr, args, **{'limit': LIMIT, **k})
            if mc.wild is not None:
                raise oracle_lib.OracleError(f'touches {mc.wild:#x}, outside the memory a fixture replays')
            return out
        mc.call = call
        self.kinds = {}
        self.label(m, 'match')
        self.label(self.info, 'info')
        self.label(self.ball, 'ball')
        self.label(self.cells, 'cells')
        for c in self.curves:
            self.label(c, 'curve')
        self.mgrs = []
        for t, team in enumerate(self.teams):
            self.label(team, 'team')
            g = mc.alloc(MGR_SIZE)
            self.label(g, 'mgr')
            self.mgrs.append(g)
            mc.w32(team + 0x444, g)
            mine = self.players[t * ON_PITCH:(t + 1) * ON_PITCH]
            for j, p in enumerate(mine):
                mc.w32(team + 0x4cc + 4 * j, p)
            mc.w8(team + 0x528, ON_PITCH)
            mc.w8(team + 0x564, ON_PITCH)
            mc.w32(team + 0x28, self.teams[1 - t])         # the opponents (cached attributes)
            for j, p in enumerate(mine):
                mc.w32(team + 0x44c + 4 * j, p)
            mc.w8(g + MO(0x8e0), r.randrange(ON_PITCH))     # the captain (the original assumes one)
            mc.w32(g + 0x68, m)                             # the manager is a MATCH person too
            mc.w32(team + 0x52c, mine[r.randrange(ON_PITCH)])
            mc.w32(team + 0x560, mine[r.randrange(ON_PITCH)])
        for k, p in enumerate(self.players):
            self.label(p, 'player')
            self.label(mc.r32(p + 0x14), 'hist')
            q = mc.alloc(PINFO_SIZE)
            self.label(q, 'pinfo')
            mc.w32(p + 0xc60, q)
            mc.w8(p + 0x8ac, 0xff)
            mc.w8(p + 0x830, k % ON_PITCH)
            mc.w32(p + 0xbcc, r.randint(1, 100))
            mates = self.players[(k // ON_PITCH) * ON_PITCH:(k // ON_PITCH + 1) * ON_PITCH]
            others = self.players[(1 - k // ON_PITCH) * ON_PITCH:(2 - k // ON_PITCH) * ON_PITCH]
            mc.w32(p + 0x890, r.choice(others))
            mc.w32(p + 0x998, r.choice(others))
            mc.w32(p + 0xac4, r.choice(mates + [p]))
        for off in (0x423f8, 0x42408, 0x42420, 0x42424, 0x423fc):
            mc.w32(m + off, r.choice(self.players))
        mc.w32(m + 0x5ec0, self.teams[1])
        mc.w32(m + 0x6e8, 57)
        mc.w32(m + 0x6ec, 59)
        mc.w32(m + 0x4c, 0x00c42ebc)            # MATCH_RELATIONSHIP array vftable
        self.relarr = mc.alloc(4 * 16)          # an array the add may grow (count set per case)
        self.label(self.relarr, 'relarr')
        mc.w32(m + 0x68, self.ball)             # the MATCH's ball
        for c in range(12 * 18):                # grid cell player slots (counts stay 0)
            for i in range(22):
                mc.w32(m + 0x6f0 + c * 0x68 + 4 * i, r.choice(self.players))
        self.ball2 = mc.alloc(BALL_SIZE)
        self.label(self.ball2, 'ball')
        mc.call(0x0094c800, [], ecx=self.ball2)
        mc.call(0x0094c840, [m], ecx=self.ball2)
        self.comm = c = mc.alloc(COMM_SIZE)
        self.label(c, 'comm')
        mc.call(0x009748f0, [r.randint(0, 2**32 - 1)], ecx=c + COMM_RANDOM + 4)
        x = mc.alloc(0x100)
        y = mc.alloc(0x40)
        self.commsrc, self.commflags = x, y
        self.label(x, 'commsrc')
        self.label(y, 'commflags')
        mc.w32(c + 0x3b4e4, x)
        mc.w32(x + 0x7c, y)
        mc.w8(x + 0x58, 4)
        self.referee = mc.alloc(0x100)
        self.label(self.referee, 'referee')
        mc.w32(self.referee + 0x68, m)
        mc.w32(m + 0x78, self.referee)
        for p in self.players:
            q = mc.alloc(PINFO_SIZE)                # a second info block (+0xc64)
            self.label(q, 'pinfo')
            mc.w32(p + 0xc64, q)
        self.entry = mc.alloc(0x20)                 # an entry a player's +0x788 may point at
        self.label(self.entry, 'entry')
        self.stats = mc.alloc(STATS_SIZE)
        self.label(self.stats, 'stats')
        self.rel = mc.alloc(REL_SIZE)
        self.label(self.rel, 'rel')

    def label(self, addr, kind):
        self.kinds[addr] = (kind, self.mc.sizes[addr])


def _r32(mc, a):
    return struct.unpack('<I', mc.read(a, 4))[0]


if not hasattr(oracle_lib.TargetMachine, 'r32'):
    oracle_lib.TargetMachine.r32 = _r32


# -- random cases: the field fuzzer ---------------------------------------------------
#
# A read hook records the heap fields each function (with its callees)
# reads, by kind of object and offset. Every case randomises some of them
# on the objects involved: the function's own immediate constants and
# their neighbours, small and medium numbers, the world's value nearby,
# full 32-bit values; pointer fields get another object of the same kind.
# The fields are found while cases run, so a branch reached once feeds
# the next cases. The RANDOMs and the random logger are never touched.

SKIP = {'match': [(0x427a8, 0x427ac), (RANDOM_AT, RANDOM_AT + RANDOM_SPAN), (0x4c, 0x50)],
        'comm': [(COMM_RANDOM, COMM_RANDOM + RANDOM_SPAN), (0x3b4e4, 0x3b4e8)],
        'player': [(0x68, 0x6c)], 'hist': [(0, 1 << 30)], 'cells': [(0, 1 << 30)],
        'ball': [(0x54, 0x58)], 'team': [(0x62c, 0x630)], 'referee': [(0x68, 0x6c)]}
DISCOVER = 400               # cases with the read hook on


def immediates(mc, a415, size):
    md = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32)
    md.detail = True
    out = set()
    for ins in md.disasm(mc.read(a415, size), a415):
        for op in ins.operands:
            if op.type == capstone.x86.X86_OP_IMM:
                v = op.imm & 0xffffffff
                v = v - (1 << 32) if v & 0x80000000 else v
                if -0x1000000 < v < 0x1000000 and not (0x400000 <= v < 0x1000000):
                    out.add(v)
    return sorted(out)


class Fuzz:
    def __init__(self, spec):
        self.spec = spec
        self.fields = set()
        self.seen = 0
        self.hook = None
        self.consts = None

    def start(self, rec):
        w = rec.w
        if not getattr(w, 'fenced', False):
            # A wild pointer can reach code bytes or heap beyond what the
            # fixture keeps (world + slack); the port cannot replay those.
            a415 = oracle_lib.A(self.spec.fn)
            table = (a415, a415 + self.spec.size + 0x400)   # its own jump tables follow the code

            def wild(uc, access, addr, size, value, _):
                if access == UC_MEM_READ and table[0] <= addr < table[1]:
                    return
                if access == UC_MEM_READ and addr < lo and abs(addr - uc.reg_read(UC_X86_REG_EIP)) < 0x200:
                    return              # a callee's jump table next to its code
                if TEB <= addr < TEB + 0x1000 or GDT <= addr < GDT + 0x1000:
                    return              # the thread block (fs: exception frames)
                w.mc.wild = addr
            lo, hi = oracle_lib.IMAGE_LO, oracle_lib.IMAGE_HI
            kinds = UC_HOOK_MEM_READ | UC_HOOK_MEM_WRITE
            w.mc.uc.hook_add(kinds, wild, begin=0x400000, end=lo - 1)
            w.mc.uc.hook_add(kinds, wild, begin=hi, end=HEAP - 1)
            w.mc.uc.hook_add(kinds, wild, begin=w.end + oracle_lib.HEAP_SLACK, end=HEAP + HEAP_SIZE - 1)
            w.mc.uc.hook_add(kinds, wild, begin=STACK, end=STACK + STACK_SIZE - 0x40000 - 1)
            w.fenced = True
        if self.consts is None:
            a415 = oracle_lib.A(self.spec.fn)
            self.consts = immediates(w.mc, a415, self.spec.size) + list(self.spec.extra)
            self.starts = sorted(w.kinds)
            self.by_kind = {}
            for a, (k, _) in w.kinds.items():
                self.by_kind.setdefault(k, []).append(a)
        if self.hook is None and self.seen < DISCOVER:
            self.hook = w.mc.uc.hook_add(UC_HOOK_MEM_READ, self._read, begin=HEAP, end=w.end - 1)
        elif self.hook is not None and self.seen >= DISCOVER:
            w.mc.uc.hook_del(self.hook)
            self.hook = None
        self.seen += 1
        self.w = w

    def _read(self, uc, access, addr, size, value, _):
        import bisect
        i = bisect.bisect_right(self.starts, addr) - 1
        if i < 0:
            return
        a = self.starts[i]
        kind, n = self.w.kinds[a]
        off = addr - a
        if off >= n:
            return
        for lo, hi in SKIP.get(kind, ()):
            if lo <= off < hi:
                return
        self.fields.add((kind, off, size))

    def value(self, r, size, wv):
        bits = 8 * size
        top = 1 << bits
        sv = wv - top if wv & (top >> 1) else wv
        c = self.consts
        x = r.random()
        if x < 0.25:
            v = sv + r.randint(-3, 3)
        elif x < 0.5 and c:
            v = r.choice(c) + r.choice([-1, 0, 0, 0, 1])
            if r.random() < 0.15:
                v |= r.choice(c)
        elif x < 0.62:
            v = r.randint(-3, 3)
        elif x < 0.8:
            v = r.randint(-50, 1100)
        elif x < 0.9:
            v = r.randint(-100000, 100000)
        else:
            v = r.getrandbits(bits)
        return v & (top - 1)

    def objects(self, r, kind, chosen):
        objs = self.by_kind.get(kind, [])
        if kind in ('player', 'pinfo', 'pinfo2'):
            pick = list(chosen.get(kind, ()))
            pick += r.sample(objs, min(3, len(objs)))
            return pick
        return objs

    def scramble(self, rec, r, chosen):
        mc = rec.mc
        if not self.fields:
            return
        p_field = r.choice([0.1, 0.3, 0.6])
        for kind, off, size in sorted(self.fields):
            if r.random() > p_field:
                continue
            for o in self.objects(r, kind, chosen):
                wv = int.from_bytes(mc.read(o + off, size), 'little')
                if size == 4 and wv in rec.w.kinds:
                    k2 = rec.w.kinds[wv][0]
                    v = r.choice(self.by_kind[k2] + ([0] if r.random() < 0.05 else []))
                else:
                    v = self.value(r, size, wv)
                rec.put(o + off, v.to_bytes(size, 'little'))


class Spec:
    def __init__(self, fn415, this, args, ret, rand=None, extra=(), weight=1.0, setup=None, scramble=True,
                 zero=None):
        self.scramble = scramble
        self.zero = zero          # often start where the first draw below `zero` is 0
        self.fn415 = fn415
        self.this = this
        self.args = args
        self.ret = ret
        self.rand = rand
        self.extra = extra
        self.weight = weight
        self.setup = setup


def pick_arg(rec, r, kind, fz, chosen):
    w = rec.w
    if callable(kind):
        return kind(rec, r)
    c = fz.consts or [0]
    if kind == 'x':
        return r.choice([coord_x(r), coord_x(r), r.choice(c) + r.randint(-1, 1), w.mc.r32(w.players[0] + 0x80)])
    if kind == 'y':
        return r.choice([coord_y(r), coord_y(r), r.choice(c) + r.randint(-1, 1), 1049 - r.choice(c)])
    if kind == 'int':
        return r.choice([r.choice(c) + r.randint(-1, 1), r.randint(-3, 3), r.randint(-1000, 1000),
                         r.randint(-100000, 100000), rand_i32(r)])
    if kind == 'small':
        return r.choice([r.choice(c) + r.randint(-1, 1), r.randint(-3, 30), r.randint(0, 300)])
    if kind == 'flag':
        return r.choice([0, 1, 1, r.randint(0, 0xffffffff)])
    if kind in ('pl', 'pl0'):
        if kind == 'pl0' and r.random() < 0.2:
            return 0
        p = r.choice(w.players)
        chosen.setdefault('player', []).append(p)
        return p
    if kind == 'out':
        return w.cells
    if kind == 'out0':
        return r.choice([w.cells, w.cells, 0])
    if kind == 'tick':
        now = w.mc.r32(w.match + 0xb0)
        return (now + r.choice([r.randint(-5, 5), r.randint(-100, 100), r.randint(0, 3)])) & 0xffffffff
    if kind == 'angle1':
        return r.choice([0xffff, 0xffffffff, 0x1234ffff, r.randint(0, 359), r.randint(0, 359) | 0x50000,
                         r.randint(-400, 800) & 0xffffffff])
    if kind == 'angle':
        return r.choice([r.randint(0, 360), r.randint(-400, 800), r.choice(c)])
    if kind == 'rec':
        return w.comm + 0x18 * r.randrange(8)
    if kind == 'ball2':
        return w.ball2
    if kind == 'rel0':
        return r.choice([w.rel, w.rel, 0])
    if kind == 'code':
        return r.choice([r.choice(c) + r.randint(-1, 1), r.randint(0x1f40, 0x21a0), r.randint(-5, 0x2200)])
    if kind == 'ex':
        return r.choice(fz.spec.extra) if r.random() < 0.7 else pick_arg(rec, r, 'small', fz, chosen)
    if kind == 'zone':
        return r.randint(-2, 14) if r.random() < 0.9 else r.randint(-128, 255)
    if kind.startswith('pcode'):
        code = r.choice(fz.spec.extra) if fz.spec.extra and r.random() < 0.6 else pick_arg(rec, r, 'code', fz, chosen)
        if kind == 'pcode-seq':
            code = fz.seq(rec, r)
        rec.i16(w.cells + 0x20, code)
        return w.cells + 0x20
    raise ValueError(kind)


def force(where, off, values, size=4, p=0.7):
    """A setup that puts one of `values` in a field of the case's `this`
    (where='this') or the MATCH (where='match') most of the time."""
    def setup(rec, r, ecx, args):
        if r.random() < p:
            o = ecx if where == 'this' else rec.w.match
            rec.put(o + off, (r.choice(values) & ((1 << 8 * size) - 1)).to_bytes(size, 'little'))
    return setup


def zero_draws(w, rnd, n):
    """Draw positions (RANDOM index values) of the world's state where
    the next draw below n is 0."""
    key = (rnd, n)
    cache = w.__dict__.setdefault('zero_cache', {})
    if key not in cache:
        st = struct.unpack('<624I', w.mc.read(rnd + 4, 624 * 4))
        out = []
        for idx in range(1, 625):
            y = st[idx - 1]
            y ^= y >> 11
            y ^= (y & 0xff3a58ad) << 7 & 0xffffffff
            y ^= (y & 0xffffdf8c) << 15 & 0xffffffff
            y = ((y >> 18) ^ y) & 0x7fffffff
            if (y * 2 * n) >> 32 == 0:
                out.append(idx)
        cache[key] = out
    return cache[key]


def top_draws(w, rnd, n):
    """Draw positions where the next draw below n is n - 1."""
    key = (rnd, -n)
    cache = w.__dict__.setdefault('zero_cache', {})
    if key not in cache:
        st = struct.unpack('<624I', w.mc.read(rnd + 4, 624 * 4))
        out = []
        for idx in range(1, 625):
            y = st[idx - 1]
            y ^= y >> 11
            y ^= (y & 0xff3a58ad) << 7 & 0xffffffff
            y ^= (y & 0xffffdf8c) << 15 & 0xffffffff
            y = ((y >> 18) ^ y) & 0x7fffffff
            if (y * 2 * n) >> 32 == n - 1:
                out.append(idx)
        cache[key] = out
    return cache[key]


def seq(lo, hi):
    """An argument that runs through lo..hi once, then is random in that range."""
    it = iter(range(lo, hi + 1))

    def pick(rec, r):
        v = next(it, None)
        return r.randint(lo, hi) if v is None else v
    return pick


def make_gen(spec, fz):
    def gen(rec, r):
        w = rec.w
        fz.start(rec)
        chosen = {}
        mc = w.mc
        this = spec.this
        if this == 'P':
            ecx = r.choice(w.players)
            chosen['player'] = [ecx]
        elif this == 'M':
            ecx = w.match
        elif this == 'T':
            ecx = r.choice(w.teams)
        elif this == 'B':
            ecx = w.ball
        elif this == 'C':
            ecx = w.comm
        elif this == 'S':
            ecx = w.stats
        elif this == 'R':
            ecx = w.referee
        else:
            ecx = 0
        args = [pick_arg(rec, r, k, fz, chosen) for k in spec.args]
        if spec.scramble:
            fz.scramble(rec, r, chosen)
        if spec.setup:
            spec.setup(rec, r, ecx, args)
        chosen.setdefault('pinfo', [mc.r32(p + 0xc60) for p in chosen.get('player', [])])
        # Each case starts from the world's RANDOM state; a new draw
        # position (and now and then one just before the regeneration of
        # the state) gives other numbers without recording a reseed's 2.5 KB.
        if spec.rand:
            rnd = w.match + RANDOM_AT if spec.rand == 'm' else w.comm + COMM_RANDOM
            x = r.random()
            if spec.zero and x < 0.5:
                idx = r.choice(zero_draws(w, rnd, spec.zero))
            elif x < 0.25:
                idx = r.choice(zero_draws(w, rnd, 40))          # the next draw near the bottom of any range
            elif x < 0.4:
                idx = r.choice(top_draws(w, rnd, 40))           # ... or near the top
            else:
                idx = r.randint(1, 3) if r.random() < 0.1 else r.randint(1, 624)
            rec.i32(rnd + 4 + RANDOM_IDX, idx)
        return [(spec.fn, ecx, args)]
    return gen


# -- real-match samples ------------------------------------------------------------

def check_samples(mine):
    """Replay every 4a sample of `mine` (4.1.5 addresses) in the original;
    cache which reproduce in CHECK."""
    import check_samples as cs
    done = json.load(open(CHECK)) if os.path.exists(CHECK) else {}
    files = sorted(glob.glob(os.path.join(SAMPLES, '4a', '*.json')))
    todo = []
    for f in files:
        doc = json.load(open(f))
        for k, c in enumerate(doc['cases']):
            key = f'{os.path.basename(f)}:{k}'
            if c['calls'][0]['fn'] in mine and key not in done:
                todo.append((doc['world_ref'], f, k))
    todo.sort()
    ck = cs.Checker()
    for n, (ref, f, k) in enumerate(todo):
        doc = json.load(open(f))
        w = cs.world(ref)
        try:
            why = ck.run(w, doc['cases'][k], ref)
        except oracle_lib.OracleError as e:
            why = str(e)[:120]
        done[f'{os.path.basename(f)}:{k}'] = why
        if n % 200 == 0:
            print(f'  {n}/{len(todo)}', flush=True)
            json.dump(done, open(CHECK, 'w'))
    json.dump(done, open(CHECK, 'w'))
    return done


def write_samples(mine, done):
    """Fixture files m4-p2a-real-<file>.json holding the reproducing samples
    of `mine`; world_ref is made relative to copy/fixtures (oracle.test.js
    resolves it from the fixture's parent directory)."""
    out_dir = oracle_lib.OUT
    for old in glob.glob(os.path.join(out_dir, 'm4-p2a-real-*.json')):
        os.remove(old)
    per_fn = {}
    n_files = 0
    for f in sorted(glob.glob(os.path.join(SAMPLES, '4a', '*.json'))):
        doc = json.load(open(f))
        keep = []
        for k, c in enumerate(doc['cases']):
            fn = c['calls'][0]['fn']
            if fn in mine and done.get(f'{os.path.basename(f)}:{k}', 'x') is None:
                # A sample keeps the whole eax; the callers use only the part
                # given by the function's return kind.
                kind = RET415[fn]
                c = dict(c, calls=[dict(x, ret=oracle_lib.ret_value(kind, x['ret'] & 0xffffffff)
                                        if x['ret'] is not None else None) for x in c['calls']])
                keep.append(c)
                per_fn[fn] = per_fn.get(fn, 0) + 1
        if not keep:
            continue
        name = 'm4-p2a-real-' + os.path.basename(f)[3:-5]
        out = dict(doc, group=name, world_ref='match-samples/' + doc['world_ref'], cases=keep)
        with open(os.path.join(out_dir, name + '.json'), 'w') as fh:
            json.dump(out, fh, separators=(',', ':'))
        n_files += 1
    return per_fn, n_files


def main(argv):
    if not argv or argv[0] != 'samples':
        sys.exit(__doc__)
    oracle_lib.set_target('4.1.5')
    mine = {f[1] for f in batch_rows()}
    ported = ported_js()
    if '--check' in argv or not os.path.exists(CHECK):
        done = check_samples(mine)
    else:
        done = json.load(open(CHECK))
    per_fn, n = write_samples(ported & mine, done)
    bad = {}
    for key, why in done.items():
        if why is not None:
            bad[why.split(':')[0][:60]] = bad.get(why.split(':')[0][:60], 0) + 1
    print(f'{sum(per_fn.values())} reproducing samples of {len(per_fn)} ported functions in {n} files')
    print('not reproducing:', bad)
    return 0



# -- random cases: the functions -------------------------------------------------------
# (4.1.5 address, this, argument kinds, return kind, random: 'm' MATCH / 'c' commentary)

P, M, T, B, C, S, N = 'P', 'M', 'T', 'B', 'C', 'S', None


def recode_setup(rec, r, ecx, args):
    """A short event list whose last records use a few codes, one of them
    the code looked for (args[0])."""
    n = r.choice([r.randint(-2, 12), r.randint(0, 6)])
    rec.i16(ecx + 0x3a980, n)
    codes = [args[0], (args[0] + 1) & 0xffff, r.randint(0, 0xffff)]
    for i in range(max(n - 7, 0), max(n + 2, 0)):
        rec.i16(ecx + 0x18 * i, r.choice(codes))
def rel_array(rec, r, ecx, args):
    w = rec.w
    if r.random() < 0.7:
        rec.i32(ecx + 0x50, w.relarr)
        rec.i16(ecx + 0x54, r.randint(0, 12))
        for i in range(16):
            rec.i32(w.relarr + 4 * i, r.getrandbits(32))


def bcc_setup(rec, r, ecx, args):
    """+0xbcc near 0x6e and the kind thresholds, a small MATCH +0xa0d98 so
    the draw ranges are small, the +0x998 player half the time."""
    rec.i32(ecx + 0xbcc, r.choice([r.randint(100, 112), r.choice([0x2d, 0x3c, 0x4b, 0x5f]) + r.randint(-1, 2),
                                   r.randint(1, 120)]))
    rec.i32(rec.w.match + 0xa0d98, r.choice([r.randint(0, 3), r.randint(0, 40), r.randint(0, 2000)]))
    if args[1] and r.random() < 0.5:
        rec.i32(ecx + 0x998, args[1])


def injury_setup(rec, r, ecx, args):
    """Injury kinds with small draw ranges: a large divisor (+0xa0d94 plus
    3 x +0xc00 from version 0xdb) and a small MATCH +0x64."""
    m = rec.w.match
    rec.i32(ecx + 0x8cc, r.choice((900, 0x385, 0x386, 0x2be, 0x2bf, 0) + tuple(range(0x1f4, 0x1ff))))
    rec.i16(m + 6, r.choice(VERSIONS + [0xda, 0xdb, 0xdc]))
    rec.i32(m + 0xa0d94, r.choice([r.randint(100, 12000), r.randint(1, 100)]))
    rec.i32(ecx + 0xc00, r.choice([0, r.randint(0, 5), r.randint(0, 3000)]))
    rec.i32(m + 0x64, r.choice([r.randint(-3, 10), r.randint(-3, 3), r.randint(0, 200)]))


def morale_v(rec, r):
    v = r.choice([r.randint(5, 15), r.randint(495, 505), r.randint(1000, 30000), r.randint(11, 300),
                  r.randint(-2000, 2000)])
    return (v if r.random() < 0.5 else -v) & 0xffffffff


def morale_setup(rec, r, ecx, args):
    """Morale near the clamps, the manager's +0x8d8 near -10000 so the
    first draw is small, +0x818 and +0xb88 near their limits."""
    rec.i32(ecx + 0xa8c, r.choice([r.randint(-2000, 12000), r.randint(-600, 600), r.randint(8000, 11000)]))
    rec.i8(ecx + 0x818, r.choice([0, 1, 2, 19, 20, 21, r.randint(0, 255)]))
    rec.i32(ecx + 0xb88, r.choice([0, 1, -1, r.randint(-5, 120), r.randint(95, 105)]))
    team = rec.mc.r32(ecx + 0x6c)
    if rec.w.kinds.get(team, ('',))[0] == 'team' and r.random() < 0.9:
        g = rec.w.mgrs[rec.w.teams.index(team)]
        rec.i32(team + 0x444, g)
        if True:
            sgn = 1 if args[0] < 0x80000000 else -1
            rec.i32(g + 0x8d8, r.choice([-sgn * 10000 + sgn * r.randint(1, 600), 0, r.randint(-10000, 10000)]))


SPECS_4A1 = [
    Spec(0x008f3d80, P, [], 'i32', 'm'), Spec(0x008cd700, P, [], 'i32', 'm'),
    Spec(0x008f3da0, P, [], 'i32', 'm'), Spec(0x008cd650, P, [], 'i32', 'm'),
    Spec(0x008f3f80, P, [], 'i32', 'm'), Spec(0x008f3ff0, P, [], 'i32', 'm'),
    Spec(0x008cd670, P, [], 'i32', 'm'), Spec(0x008cd6e0, P, [], 'i32', 'm'),
    Spec(0x008f4070, P, [], 'i32', 'm'), Spec(0x008cd660, P, [], 'i32', 'm'),
    Spec(0x009663d0, N, ['int'], 'i32'),
    Spec(0x008cd5e0, P, [], 'i32'), Spec(0x008cd5c0, P, [], 'i32'),
    Spec(0x008f74b0, P, [], 'u32'), Spec(0x008f6b60, P, [], 'u8'),
    Spec(0x008f4440, M, [], None), Spec(0x0095dfd0, T, [], 'u32'),
    Spec(0x008d0b50, M, [], None), Spec(0x008f4460, M, ['int', 'int'], None),
    Spec(0x008f3f10, P, [], 'i32'), Spec(0x008cd9c0, M, [], None),
    Spec(0x008f3e40, P, [], 'i32'), Spec(0x008f3ec0, P, [], 'i32'),
    Spec(0x008f4400, M, ['int'], None), Spec(0x008f3df0, P, [], 'i32'),
    Spec(0x0095ddf0, T, ['flag'], 'u32'),
    Spec(0x008cd5a0, P, [], 'i32'), Spec(0x00907120, P, [], 'u8'), Spec(0x008cd580, P, [], 'i32'),
    Spec(0x008d0240, N, ['small'], 'u8', extra=range(0x1f0, 0x204)),
    Spec(0x008f3dd0, P, [], 'i32'),
    Spec(0x008eace0, N, ['rec', 'rec'], 'u8'),
    Spec(0x008f3f50, P, [], 'i32', 'm'),
    Spec(0x00904ec0, P, [], 'u8'), Spec(0x00904ef0, P, [], 'u8'),
    Spec(0x00901b30, P, ['int'], 'i32'), Spec(0x008f3e90, P, ['int'], 'i32'),
    Spec(0x008f43d0, M, ['pl', 'int'], None),
    Spec(0x00904f80, P, [], 'u8'), Spec(0x00904f20, P, [], 'u8'),
    Spec(0x008d2500, M, [], 'u8'),
    Spec(0x00904f50, P, [], 'u8'), Spec(0x008f5b50, P, [], 'i32'), Spec(0x00904fb0, P, [], 'u8'),
    Spec(0x008d21a0, M, ['small', 'tick'], 'u8'),
    Spec(0x008f66f0, P, [], None),
    Spec(0x008d2530, M, ['int'], None),
    Spec(0x008f4480, M, ['small', 'small'], None),
    Spec(0x008f6ce0, P, ['x', 'y'], 'u8'), Spec(0x008f6d10, P, ['x', 'y'], 'u8'),
    Spec(0x00966430, M, [], 'i32', 'm'),
    Spec(0x008f90f0, P, [], 'i32'),
    Spec(0x008f6e00, P, ['x', 'y'], 'u8'), Spec(0x008f6d80, P, ['x', 'y'], 'u8'),
    Spec(0x008f6d40, P, ['x', 'y'], 'u8'), Spec(0x008f6dc0, P, ['x', 'y'], 'u8'),
    Spec(0x009663f0, M, [], 'i32', 'm'),
    Spec(0x0095e340, T, [], None),
    Spec(0x009662f0, M, ['int', 'int'], 'i32'),
    Spec(0x0095dd70, T, ['int'], None, extra=(10000, 0)),
    Spec(0x00967f80, P, [], 'i32'),
    Spec(0x00905040, P, [], 'i32'), Spec(0x00905080, P, [], 'i32'),
    Spec(0x00901a80, P, [], 'i32'), Spec(0x00901ac0, P, [], 'i32'),
    Spec(0x00904e80, P, [], 'u8'),
    Spec(0x00905170, P, [], 'u8'),
    Spec(0x008ea2e0, C, ['code', 'code'], None, setup=recode_setup),
    Spec(0x008f7010, P, ['x'], 'i32'),
    Spec(0x008f93c0, P, ['flag'], 'u8'),
    Spec(0x008f4110, P, [], 'i32'), Spec(0x008f4160, P, [], 'i32'),
    Spec(0x008d0350, M, ['int', 'small', 'small'], None),
    Spec(0x008f6c90, P, ['x', 'y'], 'u8'),
    Spec(0x008cd9e0, M, ['pl0', 'int'], None),
    Spec(0x008cd690, P, [], 'i32', 'm'),
    Spec(0x00904df0, P, [], 'u8'),
    Spec(0x008d2340, M, [], 'u8'),
    Spec(0x008f6f00, P, ['x', 'y'], 'u8'), Spec(0x008f6bf0, P, ['x', 'y'], 'u8'),
    Spec(0x008f6e40, P, ['x', 'y'], 'u8'),
    Spec(0x008ead10, N, ['rec', 'rec'], 'u8'),
    Spec(0x008fc2c0, P, [], 'u8'),
    Spec(0x008d2260, M, ['int', 'int'], 'i32', 'm'),
    Spec(0x008c9930, P, ['x', 'y', 'angle', 'out0'], 'u8'),
    Spec(0x00966330, M, ['int', 'int'], 'i32'),
    Spec(0x0095e380, T, ['int', 'pl0'], None),
    Spec(0x008f9040, P, ['x', 'y'], 'i32'),
    Spec(0x008d68c0, M, ['flag'], 'u8'),
    Spec(0x008f4600, P, [], None),
    Spec(0x008f5860, N, ['int'] * 4 + ['small'] + ['int'] * 5, 'u8',
         extra=(0x197, 0x198, 0x199, 0x19a, 0x1a0, 0x1a2, 0x1a6, 0x1aa, 0x457, 0x4b2, 0x4b3, 0x4b4, 0x51b,
                0x57a, 0x5df, 0x643, 0x6aa, 0x70e)),
    Spec(0x008d1940, M, ['small'], 'u8'),
    Spec(0x008c9a20, P, ['x', 'y', 'tick'], 'i32'),
    Spec(0x008f92c0, P, [], 'i32'), Spec(0x008f9340, P, [], 'i32'),
    Spec(0x008f4570, P, ['small', 'small'], None),
    Spec(0x008eabb0, N, ['pcode-seq'], 'i32', weight=1.5),
    Spec(0x008d0260, N, ['small', 'small'], 'i32', extra=range(0x1f0, 0x204)),
    Spec(0x008d6ce0, M, ['rel0'], 'u8', setup=rel_array),
    Spec(0x00967420, P, [], 'u32', setup=force('match', 0x5ec4, list(range(-1, 12)))),
    Spec(0x008f9220, P, ['x', 'y', 'x', 'y'], 'i32'),
    Spec(0x008ea850, N, ['pcode-seq'], 'u8', weight=1.5),
    Spec(0x008c2520, S, ['small'] * 4 + ['int'] * 3, None),
    Spec(0x008fc210, P, [], 'i32'),
    Spec(0x008f5ba0, N, ['small', 'out'], 'u8', extra=range(0x1f0, 0x204)),
    Spec(0x008f9150, P, ['x', 'y', 'out0'], 'u8'),
    Spec(0x008f5c90, P, ['small'], None, 'm'),
    Spec(0x008d1fa0, M, ['small', 'pl0', 'pl0'], 'u8'),
    Spec(0x008c6e10, P, ['x', 'y', 'tick', 'flag'], 'u8'),
    Spec(0x008f5d60, P, ['small', 'pl0'], 'u8', 'm', extra=range(0, 9), setup=bcc_setup, weight=3),
    Spec(0x008f9410, P, ['pl0'], None),
    Spec(0x00958390, B, ['tick', 'pl0'], None),
    Spec(0x009092d0, P, ['small', 'pl0'], 'u8'),
    Spec(0x008f8d60, P, ['small'], None, extra=(1, 2, 3)),
    Spec(0x00908510, P, ['pl0'], 'i32', 'm'),
    Spec(0x008f7320, P, [], None),
    Spec(0x008d0420, M, ['flag'], 'i32'),
    Spec(0x008f6760, P, ['ex', 'ex', 'zone'], 'u8',
         extra=(-1, 0, 900, 0x385, 0x386, 0x2be, 0x2bf) + tuple(range(0x1f5, 0x1ff)) + tuple(range(13))),
    Spec(0x008f6930, P, [], 'i32', 'm', setup=injury_setup, weight=3),
    Spec(0x008f5960, B, ['ball2'], None, scramble=False, setup=lambda rec, r, ecx, a: [
        rec.i32(a[0] + 4 * r.randrange(1, 0xfc9), rand_i32(r)) for _ in range(r.randint(0, 12))] + [
        rec.i32(a[0] + o, rand_i32(r)) for o in [0, 4] + list(range(0x3ee4, 0x3f28, 4)) if r.random() < 0.7]),
    Spec(0x00905e40, P, [morale_v], None, 'm', setup=morale_setup, weight=3),
    Spec(0x008ea330, C, ['pcode'], 'i16', 'c', weight=6, zero=10, setup=lambda rec, r, ecx, a: (
        rec.i16(rec.w.commflags + 0x1e, r.choice([r.randint(0, 0x3f), 1 << r.randint(0, 5), r.getrandbits(16)])),
        rec.i8(rec.w.commsrc + 0x58, r.choice([r.randint(-2, 6), r.randint(-128, 127)]))), extra=(
        0x1f41, 0x1f42, 0x1f44, 0x1f48, 0x1f49, 0x1f4a, 0x1f4b, 0x1f86, 0x1f8b, 0x1fa2, 0x1fa5, 0x1fbf, 0x1fe6,
        0x1fee, 0x2112, 0x205a, 0x211f, 0x2150, 0x216f, 0x1f40, 0x1f43, 0x2000)),
]


RET415 = {}


def register(sub, specs):
    rows = {f[1]: f for f in batch_rows()}
    for sp in specs:
        a = f'{sp.fn415:08x}'
        row = rows[a]
        sp.fn = int(row[4], 16)
        sp.size = int(row[3])
        RETURNS[sp.fn] = sp.ret
        RET415[a] = sp.ret
        fz = Fuzz(sp)
        fz.seq = seq(0x1f30, 0x21b0)
        GROUPS[f'm4-p2a-{sub}-{a}'] = (WorldP2A, make_gen(sp, fz), sp.weight)


RETURNS[0x009748f0] = None
register('4a1', SPECS_4A1)



def text_setup(off):
    """The recode setup on the commentary object at this + off."""
    def setup(rec, r, ecx, args):
        recode_setup(rec, r, ecx + off, args)
    return setup


def two_events(rec, r, ecx, args):
    """Two commentary records with codes of every weight class and their
    +0xe / +0xf bytes (sometimes 0xff)."""
    codes = (0x1f40, 0x1f43, 0x1f45, 0x1f4a, 0x1f50, 0x20de, 0x2133, 0x2158, 0x215a, 0x1f41, 0x2000)
    for a in args:
        rec.i16(a, r.choice(codes) if r.random() < 0.8 else r.randint(0x1f30, 0x21b0))
        rec.i8(a + 0xe, r.choice([0xff, r.randint(0, 255)]))
        rec.i8(a + 0xf, r.randint(0, 255))


def zone_flags(rec, r, ecx, args):
    n = rec.mc.read(ecx + 0x528, 1)[0]
    for i in range(min(n, 16)):
        p = int.from_bytes(rec.mc.read(ecx + 0x4cc + 4 * i, 4), 'little')
        if HEAP <= p < rec.w.end:
            rec.i8(p + 0x8a6, r.choice([0, 1, 1, 2]))


def entry_setup(rec, r, ecx, args):
    rec.i32(ecx + 0x788, r.choice([rec.w.entry, rec.w.entry, 0]))
    rec.i32(rec.w.entry + 8, r.randint(-5, 5000))


def referee_setup(rec, r, ecx, args):
    w = rec.w
    rec.i32(ecx + 0x88, r.choice([0, r.choice(w.players)]))
    rec.i32(ecx + 0x98, r.choice([args[6] + r.randint(-1, 1), r.randint(-5, 50)]))
    rec.i32(ecx + 0x90, r.choice([0x200, r.randint(0, 0x300)]))
    rec.i32(w.match + 0x78, r.choice([ecx, ecx, 0]))
    rec.i32(w.match + 0x6c8, r.choice([0, 0x200, r.getrandbits(32)]))


def period_setup(rec, r, ecx, args):
    m = rec.w.match
    bits = ((0x8, 0.1), (0x8000000, 0.1), (0x20, 0.5), (0x40, 0.5), (0x80, 0.4), (0x10, 0.3), (0x1, 0.4),
            (0x4, 0.4), (0x20000, 0.3))
    f = 0
    for bt, pr in bits:
        if r.random() < pr:
            f |= bt
    rec.i32(m + 0x6c8, f)
    rec.i8(m + 8, r.choice([0, 0, 1]))
    rec.i32(m + 0x38, r.choice([0, 1, 0x80, 0x81, r.getrandbits(32)]))
    rec.i32(m + 0x6b4, r.randint(-5, 130))


def restart_setup(rec, r, ecx, args):
    """A restart spot and ball state for the MATCH's restart kicks."""
    w, m = rec.w, rec.w.match
    rec.i32(m + 0x6d0, r.randint(-20, 700))
    rec.i32(m + 0x6d4, r.randint(-20, 1070))
    rec.i32(m + 0x6d8, r.choice([0, r.randint(0, 50)]))
    rec.i32(m + 0x6dc, r.choice([r.randint(0, 3000), r.randint(-100, 400), r.randint(-20000, 20000)]))
    rec.i32(m + 0x42414, r.choice([0, r.choice(w.players), args[0] if args[0] else 0]))
    rec.i32(m + 0x42420, r.choice([args[0], r.choice(w.players), 0]))
    rec.i8(m + 0x1d8, r.choice([0, 0, 1]))
    rec.i32(w.ball + 0x3ef0, r.choice([0, 0, 1, r.randint(0, 10)]))
    rec.i32(m + 0x1a4, r.randint(-20, 700))
    rec.i32(m + 0x1a8, r.randint(-20, 1070))
    rec.i32(m + 0x1b0, r.randint(0, 600))
    if args[0] and r.random() < 0.4:            # the taker right at the spot
        rec.i32(args[0] + 0x48, r.randint(-20, 700) if r.random() < 0.2 else
                int.from_bytes(rec.mc.read(m + 0x6d0, 4), 'little', signed=True) + r.randint(-40, 40))
        rec.i32(args[0] + 0x4c, int.from_bytes(rec.mc.read(m + 0x6d4, 4), 'little', signed=True) + r.randint(-60, 60))


def watch_setup(rec, r, ecx, args):
    w, m = rec.w, rec.w.match
    rec.i8(ecx + 0xaa0, 0 if r.random() < 0.9 else 1)
    rec.i32(m + 0x423f8, 0 if r.random() < 0.7 else r.choice(w.players))
    q = 0 if r.random() < 0.2 else r.choice(w.players)
    rec.i32(m + 0x42408, q)
    rec.i32(ecx + 0xac4, r.choice([0, q, r.choice(w.players)]))
    rec.i8(m + 0x1f5, r.randint(0, 1))
    rec.i32(m + 0x1ec, r.randint(-3, 3))
    rec.i16(m + 6, r.choice(VERSIONS))
    if q:
        rec.i32(ecx + 0xaac, r.choice([q, 0, r.choice(w.players)]))
        rec.i8(q + 0x9c0, r.choice([0, 0, 1]))
        L = int.from_bytes(rec.mc.read(q + 0x78, 4), 'little', signed=True)
        far = r.choice([r.randint(0, 299), r.randint(300, 460), r.randint(440, 1100)])
        own = int.from_bytes(rec.mc.read(m + 0x5ebc, 4), 'little') == int.from_bytes(rec.mc.read(q + 0x6c, 4), 'little')
        rec.i32(q + 0x4c, L - far if own else far)
        rec.i8(q + 0x8a6, r.choice([1, 1, 1, 0, 2]))
        rec.i32(q + 0x64, r.choice([r.randint(0, 120), r.randint(25, 35), r.randint(95, 105), r.randint(195, 305)]))
        rec.i32(q + 0x8f4, r.choice([0xcf, 0xcd, 0, r.randint(0, 300)]))
    for p in w.players:
        if r.random() < 0.3:
            rec.i8(p + 0x8a6, r.choice([0, 1, 1]))


def play_on(rec, r, ecx, args):
    """Restart flag 0x200 set and nothing pending, mostly (the pressing
    tests return at once otherwise); the pressure figure often given."""
    m = rec.w.match
    rec.i8(ecx + 0x9bb, 1 if r.random() < 0.7 else 0)
    rec.i32(ecx + 0x8b0, r.choice([r.randint(0, 80), r.randint(0, 12), r.randint(18, 55)]))
    if r.random() < 0.8:
        rec.i32(m + 0x6c8, (r.getrandbits(32) & ~0x1400 | 0x200) if r.random() < 0.5 else 0x200)
        rec.i32(m + 0x423f8, 0 if r.random() < 0.7 else r.choice(rec.w.players))
    rec.i16(m + 6, r.choice(VERSIONS))
    if r.random() < 0.6:
        edges(rec, r, ecx)


EDGE_E = (0, 1, 4, 5, 6, 9, 10, 11, 19, 20, 21, 29, 30, 31, 49, 50, 51)


def edges(rec, r, ecx):
    """Values right at the pressing limits: the pressure figure, the
    version, the y distances to the team line (+0x578, 0x3c / 0x64) and
    to 0x12c from either end, the attributes +0xba0 / +0xbd0."""
    w, m = rec.w, rec.w.match
    rec.i8(ecx + 0x9bb, 1)
    rec.i32(ecx + 0x8b0, r.choice(EDGE_E))
    rec.i16(m + 6, r.choice([0xd2, 0xd3, 0xd4, 0xdc, 0xdd, 0xe0]))
    y = r.choice([0x12c + r.randint(-1, 1), 1050 - 0x12c + r.randint(-1, 1), r.randint(0, 1050)])
    rec.i32(ecx + 0x4c, y)
    team = rec.mc.r32(ecx + 0x6c)
    if w.kinds.get(team, ('',))[0] == 'team':
        rec.i32(team + 0x578, y + r.choice([1, -1]) * r.choice([0x3b, 0x3c, 0x63, 0x64, r.randint(0, 200)]))
        rec.i8(team + 0x570, r.choice([0, 0, 1]))
    rec.i32(ecx + 0xba0, r.choice([0, 1, 2, r.randint(0, 20)]))
    rec.i32(ecx + 0xbd0, r.choice([r.randint(0, 25), 10, 11, 20, 21, r.randint(0, 200)]))
    rec.i16(ecx + 0x882, r.choice([0, 1, 2, 4, 6, 0x100, 0x102, 0x204, 0x20, 0x40, r.getrandbits(16)]))
    rec.i8(ecx + 0x884, r.choice([0, 0x20, 0x40, 0]))
    rec.i8(ecx + 0xb28, r.choice([0, 0, 1]))


FOULS = (0x1f5, 0x1f6, 0x1f7, 0x1f8, 0x1f9, 0x1fa, 0x1fb, 0x1fc, 0x1fd, 0x1fe, 0x1ff, 0x200, 0x201, 0x202,
         0x2be, 0x324, 0x326, 0x384, 0x385, 0x386, 0x1f4, 0)

SPECS_4A2 = [
    Spec(0x00904fe0, P, [], 'u8'),
    Spec(0x008d2180, M, ['code', 'code'], None, setup=text_setup(0x5eec)),
    Spec(0x009050c0, P, [], 'u8'),
    Spec(0x0095d3e0, T, [], None, setup=zone_flags),
    Spec(0x008f6f50, P, ['x'], 'u8'),
    Spec(0x008f6720, P, ['small', 'small'], None, setup=entry_setup),
    Spec(0x00905130, P, [], 'u8'), Spec(0x009050f0, P, [], 'u8'),
    Spec(0x008f6fd0, P, ['x'], 'u8'), Spec(0x008f6f90, P, ['x'], 'u8'),
    Spec(0x00904d70, P, [], 'u32', setup=force('match', 0x5ec4, list(range(-1, 13)))),
    Spec(0x008eb3f0, N, ['rec', 'rec'], 'i16', setup=two_events),
    Spec(0x008f70b0, P, ['x', 'y'], 'u8'),
    Spec(0x008c9860, P, ['small', 'small', 'small', 'int', 'small'], None, 'm'),
    Spec(0x008c6d20, 'R', ['pl', 'int', 'int', 'small', 'int', 'int', 'small', 'small', 'small'], 'u8',
         setup=referee_setup, extra=(7, 10, 0x200)),
    Spec(0x00900270, P, [], 'u8', 'm'),
    Spec(0x008f7a00, P, ['int'], None, 'm', weight=0.4),
    Spec(0x00909760, P, [], None, 'm'),
    Spec(0x00908a50, P, [], 'u32', setup=watch_setup),
    Spec(0x008d3da0, M, ['tick'], 'u8', setup=period_setup),
    Spec(0x008fbf20, P, ['ex', 'ex', 'out'], 'i16', 'm', extra=FOULS),
    Spec(0x008d1060, M, ['pl', 'int', 'flag'], None, 'm', weight=0.4, setup=restart_setup),
    Spec(0x009093f0, P, ['angle1', 'pl0', 'flag', 'small'], 'u8', 'm', extra=(60, 61, 59, 0, 1, 100, 200)),
    Spec(0x008d4680, M, ['pl', 'flag'], None, 'm', weight=0.4, setup=restart_setup),
    Spec(0x008d0ca0, M, ['pl0', 'flag'], None, 'm', weight=0.4, setup=restart_setup),
    Spec(0x00908670, P, ['flag'], 'u8', setup=play_on),
]
register('4a2', SPECS_4A2)


def tick_setup(rec, r, ecx, args):
    period_setup(rec, r, ecx, args)
    rec.i32(ecx + 0xac, r.choice([r.randint(-5, 130), r.randint(0, 50000), r.getrandbits(32)]))


def zones_tick(rec, r, ecx, args):
    t = r.randint(0, 100000)
    rec.i32(ecx + 0xb0, t)
    rec.i32(ecx + 0x5eb0, r.choice([t, t - 1, 0]))
    for team in rec.w.teams:
        zone_flags(rec, r, team, args)


def box_setup(rec, r, ecx, args):
    w, m = rec.w, rec.w.match
    watch_setup(rec, r, ecx, args)
    rec.i8(ecx + 0x882, rec.mc.read(ecx + 0x882, 1)[0] | (1 if r.random() < 0.8 else 0))
    rec.i8(ecx + 0x8ae, r.randint(0, 1))
    rec.i32(m + 0x42420, r.choice([ecx, r.choice(w.players)]))
    rec.i32(m + 0x42414, 0 if r.random() < 0.6 else r.choice(w.players))
    rec.i32(m + 0x42410, 0 if r.random() < 0.2 else r.choice(w.players))
    rec.i32(m + 0x118, r.choice([0x6e, 0x6f, 0x70, 0x71, 0x6d, 0x72, r.randint(0, 200)]))
    rec.i32(m + 0x6c8, r.getrandbits(32) & ~0x1000 if r.random() < 0.8 else r.getrandbits(32))


ROLE_BITS = (1, 2, 4, 8, 0x40, 0x80, 0x100, 0x200, 0x400, 0x800)


def taker_setup(rec, r, ecx, args):
    w = rec.w
    team = rec.mc.r32(ecx + 0x6c)
    if w.kinds.get(team, ('',))[0] != 'team':
        team = w.teams[0]

    def role():
        f = 0
        for bt in ROLE_BITS:
            if r.random() < (0.08 if bt == 1 else 0.35):
                f |= bt
        return f
    rec.i16(ecx + 0x882, role())
    rec.i32(team + 0x57c, r.randint(-2, 3))
    for j in range(ON_PITCH):
        q = rec.mc.r32(team + 0x534 + 4 * j)
        if w.kinds.get(q, ('',))[0] != 'player':
            continue
        rec.i32(q + 0x894, 0 if r.random() < 0.9 else 1)
        rec.i16(q + 0x882, role())
        rec.i8(q + 0x8a6, 1 if r.random() < 0.85 else r.choice([0, 2]))
        rec.i32(q + 0xc70, r.choice([0, 1, 4, 0x8000, 0x20000, 0x8001, r.getrandbits(32) & 0x28005]))
        rec.i32(q + 0xc74, r.choice([0, 0, 1, r.getrandbits(8)]))
        rec.i32(q + 0x8ac, r.randint(-2, 4))
        rec.i32(q + 0x8b4, r.randint(-2, 4))
        rec.i32(q + 0x8bc, r.randint(-2, 4))
        rec.i32(q + 0x8c0, r.randint(-2, 4))
        rec.i32(q + 0xb00, r.randint(-2, 4))
        rec.i32(q + 0xb04, r.randint(-2, 4))
        rec.i32(q + 0xb08, r.randint(-2, 4))
        rec.i32(q + 0xb0c, r.randint(-2, 4))
    rec.i32(w.match + 0x5ec4, r.randint(-1, 11))
    rec.i32(w.match + 0x42424, r.choice(w.players))


def taker_mask(rec, r):
    return r.choice([0, 4, 0x20000, 0x20004, 1, 0x8000, r.getrandbits(32), r.getrandbits(32) & 0x28005])


def keeper_setup(rec, r, ecx, args):
    m = rec.w.match
    rec.i8(ecx + 0x9bb, r.randint(0, 1))
    rec.i8(ecx + 0x8b9, r.choice([0, 0, 1, 2, r.randint(-3, 5)]))
    rec.i8(ecx + 0x8ba, r.choice([0, 0, 1, 2, r.randint(-3, 5)]))
    rec.i32(ecx + 0x8b0, r.choice([r.randint(0, 50), r.randint(45, 200), r.randint(-100000, 100000)]))
    opp = rec.mc.r32(ecx + 0x70)
    if rec.w.kinds.get(opp, ('',))[0] == 'team':
        rec.i32(opp + 0x56c, r.randint(-2, 8))
    rec.i32(ecx + 0x348, r.randint(-50, 100))
    rec.i32(m + 0x6d4, r.randint(-20, 1070))
    rec.i16(m + 6, r.choice(VERSIONS + [0xdb, 0xdc, 0xdd, 0xde]))
    x = int.from_bytes(rec.mc.read(ecx + 0x80, 4), 'little', signed=True)
    rec.i32(ecx + 0x48, r.choice([x + r.randint(-260, 260), x + r.randint(-30, 30), r.randint(-50, 750)]))


SPECS_4A3 = [
    Spec(0x005ac640, M, [], 'u8', setup=tick_setup),
    Spec(0x008cdcc0, M, [], None, setup=zones_tick),
    Spec(0x0090aeb0, P, ['y'], 'u8', setup=watch_setup),
    Spec(0x0090cbf0, P, ['x', 'y'], 'u8', setup=box_setup),
    Spec(0x00908ce0, P, [taker_mask, taker_mask], 'u32', setup=taker_setup),
    Spec(0x0091c940, P, [], None, 'm', setup=keeper_setup),
]
register('4a3', SPECS_4A3)


def cells_setup(rec, r, ecx, args):
    """Grid cells (12 x 18 of 0x68 at MATCH +0x6f0): side counts at +0x58/+0x59
    and the 11 player slots per side; zones mostly already up to date."""
    w, m = rec.w, rec.w.match
    t = r.randint(0, 100000)
    rec.i32(m + 0xb0, t)
    rec.i32(m + 0x5eb0, t if r.random() < 0.85 else t - 1)
    fwd = rec.mc.read(ecx + 0x5b, 1)[0] if w.kinds.get(ecx, ('',))[0] == 'player' else 1
    for _ in range(r.randint(0, 40)):
        cx = r.randint(3, 8) if r.random() < 0.8 else r.randint(0, 11)
        cy = (r.randint(14, 17) if fwd else r.randint(0, 3)) if r.random() < 0.8 else r.randint(0, 17)
        cell = m + 0x6f0 + cx * 0x750 + cy * 0x68
        for side in (0, 1):
            n = r.choice([0, 1, 2, 3, r.randint(-2, 11)])
            rec.i8(cell + 0x58 + side, n)
            for i in range(max(0, min(n, 11))):
                rec.i32(cell + 4 * (side * 11 + i), r.choice(w.players + [ecx]))
    if w.kinds.get(ecx, ('',))[0] == 'player':
        rec.i8(ecx + 0x8aa, r.randint(2, 9))
        rec.i8(ecx + 0x8ab, r.choice([r.randint(13, 17), r.randint(0, 4)]))
        for p in w.players:
            if r.random() < 0.3:
                rec.i32(p + 0xbb0, r.choice([r.randint(-100, 100), r.getrandbits(32)]))


def spot_setup(rec, r, ecx, args):
    box_setup(rec, r, ecx, args)
    m = rec.w.match
    rec.i8(ecx + 0x8a2, 0 if r.random() < 0.7 else 1)
    rec.i32(ecx + 0x8f4, r.choice([0x1c4, 0x19e, 0x19f, 0x190, 0x191, 0x18f, 0x192, r.randint(0, 600)]))
    rec.i32(m + 0x6d8, r.choice([14, 15, 0, r.randint(0, 40), r.getrandbits(32)]))
    rec.i32(m + 0x6d0, r.randint(-20, 700))
    rec.i32(m + 0x6d4, r.randint(-20, 1070))


SPECS_4A4 = [
    Spec(0x0090f140, P, [taker_mask, taker_mask], None, setup=taker_setup),
    Spec(0x0090f520, P, [], 'i32', setup=spot_setup),
    Spec(0x008f6550, P, ['angle'], 'i32', setup=cells_setup),
    Spec(0x008f6010, P, ['out0'], 'i32', setup=cells_setup, scramble=False),
]
register('4a4', SPECS_4A4)


def runner_setup(rec, r, ecx, args):
    spot_setup(rec, r, ecx, args)
    m = rec.w.match
    rec.i8(m + 4, 1 if r.random() < 0.85 else 0)
    f = rec.mc.r32(m + 0x6c8)
    rec.i32(m + 0x6c8, f | 0x20000 if r.random() < 0.7 else f & ~0x20000)
    rec.i32(m + 0x98, r.choice([r.randint(0, 1200), 0x7fffffff, 0, r.randint(-5, 60)]))
    now = rec.mc.r32(m + 0xb0)
    rec.i32(ecx + 0x34, now + r.randint(-3, 3))
    rec.i8(ecx + 0x8a1, r.randint(0, 1))
    if r.random() < 0.3:                        # a ball winner
        rec.i32(ecx + 0x8f4, r.choice([0xcd, 0xd2, 0xd3, 0xc8, 0xd5, 0xd6, 0xc9]))
        rec.i32(m + 0x42420, ecx)


SPECS_4A56 = [
    Spec(0x0090f700, P, [], None, 'm', setup=runner_setup),
    Spec(0x00911410, P, ['x', 'y', 'angle'], None, 'm', setup=runner_setup),
]
register('4a5', SPECS_4A56)


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
