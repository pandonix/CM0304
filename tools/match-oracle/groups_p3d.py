"""P3-D fixture groups: the 4d leaves (sub-batch D-1 of
tools/match-oracle/batch-p3.tsv), ported to src/core/fourd-leaves.js, and
the 4d root 0091cd80 (4.1.0 00911840), ported to src/core/fourd-root.js.

Leaf cases reuse the P2-A machinery (groups_p2a.WorldP2A, its field fuzzer
and Spec) with setups that put the fields each leaf branches on at their
thresholds. Root cases: see the second half of this file.

    groups_p3d.py samples [--check]       real-match samples of the ported functions -> fixtures
    groups_p3d.py cover <fn415> [n]       block coverage of the random cases (leaves)
    groups_p3d.py rcover [n] [groups]     branch-direction coverage of 0091cd80

Functions are named by 4.1.0 address (oracle_lib.A maps them to 4.1.5).
"""
import collections
import glob
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
from machine import ROOT                              # noqa: E402
import groups_p2a as PA                               # noqa: E402
import groups_p3f as PF                               # noqa: E402
from groups_p2a import Spec, Fuzz, make_gen, WorldP2A  # noqa: E402

PORTS_JS = os.path.join(ROOT, 'src', 'test', 'ports-p3d.js')
SAMPLES = PF.SAMPLES
CHECK = os.path.join(SAMPLES, 'p3d-check.json')

RETURNS = dict(PA.RETURNS)
GROUPS = {}
RET415 = {}
P = 'P'
i32, u32, near = PF.i32, PF.u32, PF.near


# -- leaf setups ---------------------------------------------------------------------

def bb4_setup(rec, r, ecx, args):
    rec.i32(ecx + 0xbcc, r.choice([0, 1, 2, 100, 199, 200, 201, 300, r.randint(-3, 400)]))
    rec.i32(ecx + 0xbb4, r.choice([-2, -1, 0, 1, 5, 20, r.randint(-30, 40)]))
    if r.random() < 0.3:
        # the first two draws level (or one apart): the bound 200 decides
        c = r.randint(1, 199)
        n = r.choice([200, 250, 1000])
        rec.i32(ecx + 0xbcc, n)
        PF.force_draws(rec, r, [(min(n - 1, c + r.choice([0, 0, 1, -1])), n), (c, 200)])
    else:
        rec.i32(rec.w.match + 0x427b8 + 4 + 0x9c0, r.randint(1, 624))


def instr64_setup(rec, r, ecx, args):
    bits = [0, 0x800, 0x1000, 0x4000, 0x1800, 0x4800, 0x5800, 0x5000, 0x801, r.getrandbits(32)]
    rec.i32(ecx + 0xc68, r.choice(bits))
    rec.i32(ecx + 0xc6c, r.choice([0, 1, r.getrandbits(32)]))
    rec.i32(ecx + 0xc78, r.choice([0, 0x400, 0x800, 0xc00, 0x4, 0x8, 0xffff, r.getrandbits(32)]))


def c38_setup(rec, r, ecx, args):
    m = rec.w.match
    rec.i32(ecx + 0xc38, r.choice([0, 1, -1, 10, 99, 100, 101, 1000, r.randint(-500, 5000), PF.rand_i32(r)]))
    if r.random() < 0.5:
        import struct
        d = r.choice([1.0, 2.0, 0.5, 1.25, 3.0, 100.0, 0.0, -1.0, 7.5, r.uniform(0.1, 50)])
        rec.put(m + 0xa0f48, struct.pack('<d', d))


def foul_setup(rec, r, ecx, args):
    """q facing the player (headings 60 / 120 apart on the edge), the
    distances to q and to the restart spot level now and then, +0x998 = q
    (the stop figure's other branch), +0x8af, the record byte +0x19."""
    w, m, mc = rec.w, rec.w.match, rec.mc
    q = args[0]
    rec.i8(ecx + 0x8af, r.choice([0, 0, 1]))
    if r.random() < 0.3:
        rec.i32(ecx + 0x998, q)
    h = r.randint(0, 359)
    rec.i16(ecx + 0x50, h)
    d = r.choice([0, 59, 60, 61, 119, 120, 121, 180, 200, r.randint(0, 359)])
    rec.i16(q + 0x50, (h + r.choice([d, -d])) % 360)
    px, py = i32(rec, ecx + 0x48), i32(rec, ecx + 0x4c)
    if r.random() < 0.5:
        dx, dy = r.randint(-40, 40), r.randint(-40, 40)
        rec.i32(q + 0x48, px + dx)
        rec.i32(q + 0x4c, py + dy)
        e = r.choice([(dx, dy), (dy, dx), (dx + 1, dy), (dx - 1, dy), (r.randint(-60, 60), r.randint(-60, 60))])
        rec.i32(m + 0x6d0, px + e[0])
        rec.i32(m + 0x6d4, py + e[1])
    rec.i32(ecx + 0xbb8, r.choice([-2, -1, 0, 10, 20, 30, r.randint(-5, 40)]))
    rec_ = u32(rec, ecx + 0xc60)
    if rec_:
        rec.i8(rec_ + 0x19, r.choice([0, 1, 2, 5, 20, 255, r.randint(0, 255)]))


SPECS = [
    Spec(0x008f3fa0, P, [], 'i32', setup=bb4_setup),
    Spec(0x008f4250, P, [], 'u32', setup=instr64_setup),
    Spec(0x008f42a0, P, [], 'u32', setup=instr64_setup),
    Spec(0x009015d0, P, [], 'i32', 'm', setup=c38_setup),
    Spec(0x0090efb0, P, ['pl'], 'i32', 'm', setup=foul_setup, weight=1.5),
]


def register(specs):
    rows = {f[1]: f for f in PF.batch_rows('D')}
    for sp in specs:
        a = f'{sp.fn415:08x}'
        row = rows[a]
        sp.fn = int(row[4], 16)
        sp.size = int(row[3])
        RETURNS[sp.fn] = sp.ret
        RET415[a] = sp.ret
        fz = Fuzz(sp)
        GROUPS[f'm4-p3d-{a}'] = (WorldP2A, make_gen(sp, fz), sp.weight)


register(SPECS)


# -- real-match samples ----------------------------------------------------------------

def ported_js():
    if not os.path.exists(PORTS_JS):
        return set()
    return set(re.findall(r"^\s*'([0-9a-f]{8})':", open(PORTS_JS).read(), re.M))


def check_samples(mine):
    import check_samples as cs
    done = json.load(open(CHECK)) if os.path.exists(CHECK) else {}
    todo = []
    for f in PF.sample_files():
        doc = json.load(open(f))
        for k, c in enumerate(doc.get('cases', ())):
            key = f'{os.path.relpath(f, SAMPLES)}:{k}'
            if c['calls'][0]['fn'] in mine and key not in done:
                todo.append((doc['world_ref'], f, k, key))
    todo.sort()
    ck = cs.Checker()
    for n, (ref, f, k, key) in enumerate(todo):
        doc = json.load(open(f))
        w = cs.world(ref)
        try:
            why = ck.run(w, doc['cases'][k], ref)
        except oracle_lib.OracleError as e:
            why = str(e)[:120]
        done[key] = why
        if n % 50 == 0:
            print(f'  {n}/{len(todo)}', flush=True)
            json.dump(done, open(CHECK, 'w'))
    json.dump(done, open(CHECK, 'w'))
    return done


def write_samples(mine, done):
    out_dir = oracle_lib.OUT
    for old in glob.glob(os.path.join(out_dir, 'm4-p3d-real-*.json')):
        os.remove(old)
    per_fn = collections.Counter()
    n_files = 0
    for f in PF.sample_files():
        doc = json.load(open(f))
        keep = []
        for k, c in enumerate(doc.get('cases', ())):
            fn = c['calls'][0]['fn']
            if fn in mine and done.get(f'{os.path.relpath(f, SAMPLES)}:{k}', 'x') is None:
                kind = RET415[fn]
                c = dict(c, calls=[dict(x, ret=oracle_lib.ret_value(kind, x['ret'] & 0xffffffff)
                                        if x['ret'] is not None else None) for x in c['calls']])
                keep.append(c)
                per_fn[fn] += 1
        if not keep:
            continue
        rel = os.path.relpath(f, SAMPLES)
        name = 'm4-p3d-real-' + rel.replace(os.sep, '-')[:-5]
        out = dict(doc, group=name, world_ref='match-samples/' + doc['world_ref'], cases=keep)
        with open(os.path.join(out_dir, name + '.json'), 'w') as fh:
            json.dump(out, fh, separators=(',', ':'))
        n_files += 1
    return per_fn, n_files


def leaf_cover(fn415, n=1000):
    import random
    import capstone
    from unicorn import UC_HOOK_CODE
    a415 = int(fn415, 16)
    size = int({f[1]: f for f in PF.batch_rows('D')}[fn415][3])
    md = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32)
    hit, ok, bad, starts = set(), 0, 0, None
    for name in sorted(g for g in GROUPS if g.startswith(f'm4-p3d-{fn415}')):
        world_cls, gen, _ = GROUPS[name]
        mc = oracle_lib.TargetMachine()
        r = random.Random(f'cover:{name}')
        w = world_cls(mc, r)
        rec = oracle_lib.Recorder(w, RETURNS)
        if starts is None:
            starts = {a415}
            for ins in md.disasm(mc.read(a415, size), a415):
                if ins.mnemonic.startswith('j') or ins.mnemonic in ('ret', 'call'):
                    starts.add(ins.address + ins.size)
                    if ins.mnemonic.startswith('j') and ins.op_str.startswith('0x'):
                        starts.add(int(ins.op_str, 16))
            starts = {x for x in starts if a415 <= x < a415 + size}

        def hook(uc, addr, sz, _):
            if addr in starts:
                hit.add(addr)
        mc.uc.hook_add(UC_HOOK_CODE, hook, begin=a415, end=a415 + size - 1)
        for _ in range(n):
            case, err = rec.run(gen(rec, r))
            if case is None:
                bad += 1
            else:
                ok += 1
    miss = sorted(starts - hit)
    print(f'{fn415}: {ok} cases ({bad} faults), blocks {len(hit)}/{len(starts)}; missed: '
          + ' '.join(f'{x:08x}' for x in miss))
    return miss


def main(argv):
    if not argv:
        sys.exit(__doc__)
    oracle_lib.set_target('4.1.5')
    if argv[0] == 'cover':
        leaf_cover(argv[1], int(argv[2]) if len(argv) > 2 else 1000)
        return 0
    if argv[0] == 'rcover':
        root_cover(int(argv[1]) if len(argv) > 1 else 100, argv[2].split(',') if len(argv) > 2 else None)
        return 0
    if argv[0] != 'samples':
        sys.exit(__doc__)
    mine = set(RET415)
    if '--check' in argv or not os.path.exists(CHECK):
        done = check_samples(mine)
    else:
        done = json.load(open(CHECK))
    per_fn, n = write_samples(ported_js() & mine, done)
    bad = collections.Counter(why.split(':')[0][:60] for why in done.values() if why is not None)
    print(f'{sum(per_fn.values())} reproducing samples of {len(per_fn)} ported functions in {n} files')
    for fn in sorted(per_fn):
        print(f'  {fn}: {per_fn[fn]}')
    print('not reproducing:', dict(bad))
    return 0


# -- 0091cd80 (4.1.0 00911840): the 4d root -------------------------------------------
#
# Worlds are real match states just before the archived 4d call samples of
# 0091cd80. Cases take the sample's player or another one, change the fields
# the function branches on (on thresholds on purpose), reseed the match
# RANDOM, put some draws on thresholds and call it with *out in the world's
# cells.
#
# Block probes: a probe case passes two extra arguments, PROBE and the
# address of a dump area whose first dword is a stop label. When the
# original reaches the label with its four registers pushed, the frame bytes
# it wrote (0x10..0x3b from that esp) go to the dump, with ebx / edi at
# +0x40 / +0x44 for the labels where they are live, and it returns 0. The
# port (fourd-root.js) stops at the same label (PROBE_REGS there).

import functools                                      # noqa: E402
import groups_p2l as L2                               # noqa: E402

ROOT415, ROOT410 = 0x0091cd80, 0x00911840
ROOT_SIZE = 9438
RETURNS[ROOT410] = 'i32'
RET415['0091cd80'] = 'i32'
PROBE = 0x50334432              # second argument of a probe case (ports-p3d.js)
FRAME = 0x34                    # esp with the four registers pushed = entry esp - FRAME
RET4 = 0x0091ce03               # a `ret 4` of the function
PROBE_REGS = {
    0x91cf9b: (), 0x91d14b: (), 0x91d269: (), 0x91d4a2: ('ebx',), 0x91d652: ('ebx', 'edi'),
    0x91dc9f: ('ebx', 'edi'), 0x91dcfb: ('edi',), 0x91dde3: ('edi',), 0x91df60: ('edi',), 0x91e0f2: ('edi',),
    0x91e3ca: ('edi',), 0x91e518: ('edi',), 0x91e975: ('edi',), 0x91ec28: ('edi',), 0x91efba: ('edi',),
    0x91f1ab: (),
}
LATE = [0x1c4, 0x19e, 0x19f, 0x190, 0x191, 0x196]
WINNING = [0xcd, 0xd2, 0xd3, 0xc8, 0xd5, 0xd6, 0xc9]


@functools.lru_cache(maxsize=None)
def root_samples():
    out = []
    for f in sorted(glob.glob(os.path.join(SAMPLES, '4d', '*.json'))):
        doc = json.load(open(f))
        for c in doc['cases']:
            if c['calls'][0]['fn'] == f'{ROOT415:08x}':
                out.append((doc, c))
    return out


def root_world(k):
    class W(L2.WorldSnap):
        FN, K = ROOT415, k

        def build(self):
            orig = L2.sample_cases
            L2.sample_cases = lambda fn: root_samples()
            try:
                super().build()
            finally:
                L2.sample_cases = orig
            self.dump = self.mc.alloc(0x100)
            self.probe_hooks = False
    W.__name__ = f'ChallengeSnap{k}'
    return W


def install_probe(rec):
    from unicorn import UC_HOOK_CODE, UC_HOOK_MEM_WRITE
    from unicorn.x86_const import UC_X86_REG_ESP, UC_X86_REG_EIP, UC_X86_REG_EAX, UC_X86_REG_EBX, UC_X86_REG_EDI
    w, mc = rec.w, rec.mc
    if w.probe_hooks:
        return
    w.probe_hooks = True
    st = {'base': None, 'mask': set(), 'stop': None}

    def entry(uc, addr, size, _):
        esp = uc.reg_read(UC_X86_REG_ESP)
        a2 = int.from_bytes(uc.mem_read(esp + 8, 4), 'little')
        st['base'] = esp - FRAME if a2 == PROBE else None
        st['mask'] = set()
        if st['base'] is not None:
            st['stop'] = int.from_bytes(uc.mem_read(w.dump, 4), 'little')

    def write(uc, access, addr, size, value, _):
        b = st['base']
        if b is not None and b <= addr < b + FRAME + 8:
            for k in range(size):
                st['mask'].add(addr + k - b)

    def code(uc, addr, size, _):
        b = st['base']
        if b is None or addr != st['stop'] or uc.reg_read(UC_X86_REG_ESP) != b:
            return
        data = bytes(uc.mem_read(b, FRAME + 8))
        for o in sorted(st['mask']):
            if 0x10 <= o < 0x3c:
                uc.mem_write(w.dump + o, data[o:o + 1])
        regs = PROBE_REGS[addr]
        if 'ebx' in regs:
            uc.mem_write(w.dump + 0x40, uc.reg_read(UC_X86_REG_EBX).to_bytes(4, 'little'))
        if 'edi' in regs:
            uc.mem_write(w.dump + 0x44, uc.reg_read(UC_X86_REG_EDI).to_bytes(4, 'little'))
        rec.dirty.add(w.dump >> 12)
        rec.dirty.add((w.dump + 0xff) >> 12)
        st['base'] = None
        uc.reg_write(UC_X86_REG_ESP, b + FRAME)
        uc.reg_write(UC_X86_REG_EIP, RET4)
        uc.reg_write(UC_X86_REG_EAX, 0)
    mc.uc.hook_add(UC_HOOK_CODE, entry, begin=ROOT415, end=ROOT415)
    mc.uc.hook_add(UC_HOOK_MEM_WRITE, write)
    mc.uc.hook_add(UC_HOOK_CODE, code, begin=ROOT415, end=ROOT415 + ROOT_SIZE - 1)


def root_fuzz(rec, r, p):
    """The fields 0091cd80 branches on, on their thresholds now and then."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P_ = lambda q: r.random() < q
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    mates = [q for q in w.players if q != p and mc.u32(q + 0x6c) == team]
    opps = [q for q in w.players if mc.u32(q + 0x6c) != team]
    ball = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    Lh, W = mc.i32(p + 0x78), mc.i32(p + 0x7c)
    if P_(0.5):
        rec.i16(m + 6, pick([0xc9, 0xd1, 0xd2, 0xd3, 0xda, 0xdb, 0xdc, 0xe0, mc.u16(m + 6), mc.u16(m + 6)]))
    # the ball: arrival tick (+4), bounces (+8 / +0x3f20 / +0x3ef8), heading
    if P_(0.5):
        rec.i32(ball + 4, now + pick([-10, -9, -8, -7, -5, -1, 0, 1, 2, 3, 4, r.randint(-20, 20)]))
    if P_(0.4):
        t8 = mc.i32(ball + 8)
        rec.i32(ball + 0x3f20, t8 + pick([-1, 0, 1, -5]))
    if P_(0.4):
        rec.i32(ball + 0x3ef8, now + pick([-5, -4, -3, -1, 0, 1, -100, r.randint(-10, 10)]) if P_(0.85) else -1)
    if P_(0.3):
        rec.i16(ball + 0x3eec, r.randint(0, 359))
    if P_(0.2):
        rec.i32(ball + 0x3f10, pick([299, 300, 301, 316, 317, 150, r.randint(0, 400)]))
    # the restart spot / ball point and its figures
    if P_(0.5):
        gy = Lh if mc.u8(p + 0x5b) else 0
        y = pick([gy + pick([-1, 1]) * r.randint(0, 200), r.randint(0, Lh), mc.i32(p + 0x4c) + r.randint(-40, 40)])
        x = pick([mc.i32(p + 0x80) + r.randint(-120, 120), r.randint(0, W), mc.i32(p + 0x48) + r.randint(-40, 40)])
        rec.i32(m + 0x6d0, x)
        rec.i32(m + 0x6d4, y)
    if P_(0.5):
        rec.i32(m + 0x6d8, pick([0, 2, 4, 5, 6, 9, 10, 14, 15, 16, 17, 18, 19, 20, 24, 25, 27, 28, 30, r.randint(0, 40)]))
    if P_(0.5):
        rec.i32(m + 0x6dc, pick([0, 50, 149, 150, 151, 300, 301, 350, 375, 400, 600, 699, 700, 701, 750,
                                 900, 1200, r.randint(0, 2000)]))
    if P_(0.4):
        rec.i32(m + 0x423f8, pick([0, 0, 0, p] + opps[:4] + mates[:2]))
    if P_(0.3):
        rec.i32(m + 0x42420, pick([0, p, mc.u32(m + 0x42420)] + opps[:2]))
    if P_(0.2):
        rec.i32(m + 0x42408, pick([0, p, mc.u32(m + 0x42408)] + opps[:2]))
    if P_(0.2):
        rec.i32(m + 0x42414, pick([0, p, mc.u32(m + 0x42414)] + opps[:2] + mates[:2]))
    if P_(0.2):
        rec.i32(m + 0x42410, pick([0, mc.u32(m + 0x42410)] + opps[:2] + mates[:2]))
        rec.i32(m + 0x14c, pick([0, 1]))
    if P_(0.3):
        rec.i8(m + 0x59, pick([0, 1, 2, 3, 4, 5, 6, 7, 0xff]))
    # the player
    if P_(0.5):
        rec.i32(p + 0x8f4, pick(LATE + WINNING + [0, 0x1f4, 0x2bc, mc.i32(p + 0x8f4)]))
    if P_(0.3):
        rec.i32(p + 0x24, now + pick([-10, -6, -5, -4, 0, 1, 4, r.randint(-30, 5)]))
    if P_(0.5):
        rec.i32(p + 0x64, pick([0, 0, 1, 5, 9, 10, 11, 15, 19, 20, 21, r.randint(0, 40)]))
    if P_(0.5):
        rec.i32(p + 0xac4, pick([0, p] + opps[:5] + mates[:2]))
    q = mc.u32(p + 0xac4)
    if q and q != p and P_(0.6):
        rec.i32(q + 0x64, pick([0, 0, 1, 5, 9, 10, 15, 19, 20, mc.i32(p + 0x64) + pick([9, 10, -1])]))
        rec.i8(q + 0x8a2, pick([0, 1]))
        rec.i32(q + 0x8f4, pick(WINNING + [0, mc.i32(q + 0x8f4)]))
        if P_(0.4):
            rec.i32(q + 0x48, mc.i32(p + 0x48) + pick([10, 0, 6, 8, -10, r.randint(-30, 30)]))
            rec.i32(q + 0x4c, mc.i32(p + 0x4c) + pick([0, 6, -8, r.randint(-30, 30)]))
        if P_(0.3):
            rec.i16(q + 0x50, (mc.u16(p + 0x50) + pick([0, 10, 19, 20, 21, -19, 180])) % 360)
        if P_(0.4):
            rec.i32(q + 0x9bc, pick([-300, -200, -1, 0, 100, 400, 501, r.randint(-500, 800)]))
    for o in (0x8a2,):
        if P_(0.4):
            rec.i8(p + o, pick([0, 0, 1]))
    if P_(0.3):
        rec.i8(p + 0x5b, pick([0, 1]))
    if P_(0.3):
        rec.i16(p + 0x50, r.randint(0, 359))
    if P_(0.4):
        gy = 0 if mc.u8(p + 0x5b) else Lh
        d = pick([r.randint(0, 120), r.randint(0, 299), 299, 300, 301, 449, 450, r.randint(0, Lh)])
        rec.i32(p + 0x4c, abs(gy - d) if P_(0.5) else d)
        rec.i32(p + 0x48, pick([mc.i32(p + 0x80) + r.randint(-100, 100), r.randint(0, W)]))
    for o in (0x344, 0xbb0, 0xbe4, 0xbd4, 0xbd0, 0xbec, 0xbb8, 0xbdc, 0x34c, 0xbe8, 0xbf0, 0xba8, 0xbe0):
        if P_(0.2):
            rec.i32(p + o, pick([0, 1, 2, 5, 10, 15, 19, 20, r.randint(0, 20)]))
    if P_(0.2):
        rec.i32(p + 0xb90, pick([-5, -4, -3, 0, 5, r.randint(-5, 20)]))
    if P_(0.3):
        rec.i16(p + 0x882, mc.u16(p + 0x882) ^ pick([1, 2, 4, 6, 8, 0x10, 0x20, 0x38]))
    if P_(0.3):
        # the pressure figures, worked out (+0x9bb) or not
        rec.i8(p + 0x9bb, pick([0, 1, 1]))
        rec.i32(p + 0x8b0, pick([0, 0, 1, 19, 20, 21, 50, 60, 100, 101, 1500, r.randint(0, 200)]))
        rec.i8(p + 0x8b8, pick([0, 1, 2, 3, 0xff]))
        rec.i32(p + 0x8b4, pick(opps + mates))
    if P_(0.2):
        rec.i32(p + 0xc38, pick([0, 1, 2, 3, r.randint(0, 100)]))
    if P_(0.2):
        rec.i32(p + 0xc68, pick([0, 0x800, 0x1000, 0x4000, r.getrandbits(32)]))
        rec.i32(p + 0xc78, pick([0, 0x400, 0x800, 0xc00]))
    if P_(0.15):
        rec.i32(p + 0x998, pick([0, q]))
    h = mc.u32(m + 0x423f8)
    if h and P_(0.5):
        rec.i32(h + 0x9bc, pick([-300, -200, -1, 0, 49, 50, 100, 400, 501, r.randint(-500, 800)]))
        rec.i8(h + 0x9bb, pick([0, 1]))
        rec.i8(h + 0x8b8, pick([0, 2, 3]))
        rec.i32(h + 0x8b0, pick([0, 100, 101]))
        if P_(0.3):
            rec.i32(h + 0x48, mc.i32(p + 0x48) + pick([10, 0, -10, r.randint(-30, 30)]))
            rec.i32(h + 0x4c, mc.i32(p + 0x4c))
        if P_(0.3):
            rec.i16(h + 0x50, (mc.u16(p + 0x50) + pick([0, 10, 19, 20, 21])) % 360)
    if P_(0.3):
        # an opponent list with near-figure players first
        n = mc.i32(opp + 0x568)
        for j in range(min(n, 4)):
            o = mc.u32(opp + 0x534 + 4 * j)
            if o:
                rec.i32(o + 0x64, pick([0, 1, 5, 19, 20, r.randint(0, 30)]))
                rec.i32(o + 0xbb0, pick([0, 5, 10, 20, r.randint(-5, 25)]))


def root_call(rec, r, probe=None, force=None):
    w = rec.w
    if r.random() < 0.7:
        L2.reseed(rec, r, L2.MATCH_RANDOM)
    else:
        L2.scripted_draws(rec, r, L2.MATCH_RANDOM, k=40, zero=r.choice([0.2, 0.5, 0.8]))
    p = w.call['ecx'] if r.random() < 0.5 else r.choice(w.players)
    if r.random() < 0.85:
        root_fuzz(rec, r, p)
    if force is None and probe is not None and r.random() < 0.5:
        force = r.choice(FOCUS)
    if force is not None:
        force(rec, r, p)
    rec.i32(w.cells, r.choice([0, 12345, -1]))
    call = (ROOT410, p, [w.cells])
    if r.random() < 0.4:
        L2.boundary_draws(rec, r, call, 2)
    if probe is not None:
        install_probe(rec)
        rec.put(w.dump + 4, bytes([0xa5]) * 0xfc)
        rec.i32(w.dump, probe)
        call = (ROOT410, p, [w.cells, PROBE, w.dump])
    return [call]


def box_point(mc, m, p, r, inside=0.8):
    """A point in (or near) the penalty area p attacks (008f6b80's test)."""
    if (mc.u32(m + 0x6c8) >> 17) & 1 == 0:
        far = mc.u8(m + 0x4268c) != 0
    else:
        far = mc.u32(m + 0x5ebc) != mc.u32(p + 0x6c)
    Lh, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
    d = r.randint(0, 179) if r.random() < inside else r.choice([180, 181, r.randint(150, 400)])
    y = Lh - d if far else d
    x = cx + r.randint(-219, 219) if r.random() < inside else cx + r.choice([-220, 220, r.randint(-400, 400)])
    return x, y, far


def f_box(rec, r, p):
    """The restart spot in the attacked box and the player allowed to go
    for it there (0090cbf0: +0x882 bit 0, not winning, no set-piece hold)."""
    mc, m = rec.mc, rec.w.match
    x, y, far = box_point(mc, m, p, r)
    rec.i32(m + 0x6d0, x)
    rec.i32(m + 0x6d4, y)
    rec.i16(p + 0x882, mc.u16(p + 0x882) | 1)
    rec.i8(p + 0x8ae, 0)
    if r.random() < 0.7:
        rec.i32(p + 0x8f4, r.choice(LATE + [0, 0x1f4]))
    if r.random() < 0.5:
        x2, y2, _ = box_point(mc, m, p, r)
        rec.i32(p + 0x48, x2)
        rec.i32(p + 0x4c, y2)
    rec.i32(m + 0x6d8, r.choice([0, 3, 9, 14, 15, 16, 17, 18, 20, 25, 30, r.randint(0, 40)]))
    rec.i32(m + 0x6dc, r.choice([100, 149, 150, 300, 301, 600, 700, 701, 800, r.randint(0, 2000)]))


def f_lunge(rec, r, p):
    """No box chance; the spot high enough for the lunge flag (+0x8af):
    MATCH+0x6d8 between 15 and (+0xbb0 + 2) / 3 - +0x64 + 19."""
    mc, m = rec.mc, rec.w.match
    rec.i16(p + 0x882, mc.u16(p + 0x882) & ~1)
    t = (mc.i32(p + 0xbb0) + 2) // 3
    p64 = r.choice([0, 1, 2, 5, 9, 10])
    rec.i32(p + 0x64, p64)
    hi = t - p64 + 0x13
    rec.i32(m + 0x6d8, r.choice([15, 16, 17, 18, max(15, hi), max(15, hi - 1), r.randint(15, 30)]))
    if r.random() < 0.5:
        rec.i32(m + 0x6dc, r.choice([0, 100, 300, 301, r.randint(0, 800)]))


def f_holder(rec, r, p):
    """An opponent holds the ball (MATCH+0x423f8); no lunge."""
    mc, m, w = rec.mc, rec.w.match, rec.w
    team = mc.u32(p + 0x6c)
    opps = [q for q in w.players if mc.u32(q + 0x6c) != team]
    h = r.choice(opps)
    rec.i32(m + 0x423f8, h)
    rec.i8(p + 0x8a2, 0)
    rec.i32(m + 0x6d8, r.choice([0, 3, 9, 14]))
    if r.random() < 0.5:
        rec.i16(p + 0x882, mc.u16(p + 0x882) & ~1)
    rec.i32(h + 0x9bc, r.choice([-300, -200, -1, 0, 49, 50, 100, 400, 501, r.randint(-500, 800)]))
    if r.random() < 0.4:
        rec.i32(h + 0x48, mc.i32(p + 0x48) + r.choice([10, 0, 6, 8, -10]))
        rec.i32(h + 0x4c, mc.i32(p + 0x4c) + r.choice([0, 6, -8]))
        rec.i16(h + 0x50, (mc.u16(p + 0x50) + r.choice([0, 10, 19, 20, 21])) % 360)


def f_ac4(rec, r, p):
    """No holder; the player goes for a near opponent (+0xac4)."""
    mc, m, w = rec.mc, rec.w.match, rec.w
    team = mc.u32(p + 0x6c)
    opps = [q for q in w.players if mc.u32(q + 0x6c) != team]
    q = r.choice(opps)
    rec.i32(m + 0x423f8, 0)
    rec.i32(p + 0xac4, q)
    rec.i8(p + 0x8a2, r.choice([0, 0, 1]))
    p64 = r.choice([0, 1, 2, 5, 9, 10, 11])
    rec.i32(p + 0x64, p64)
    rec.i32(q + 0x64, r.choice([0, 1, 5, 10, p64 + 9, p64 + 10, 19, 20]))
    rec.i32(m + 0x6d8, r.choice([0, 3, 9, 14]))
    if r.random() < 0.5:
        rec.i16(p + 0x882, mc.u16(p + 0x882) & ~1)
    rec.i32(q + 0x9bc, r.choice([-300, -200, -1, 0, 100, 400, 501, r.randint(-500, 800)]))
    if r.random() < 0.4:
        rec.i32(q + 0x48, mc.i32(p + 0x48) + r.choice([10, 0, 6, 8, -10]))
        rec.i32(q + 0x4c, mc.i32(p + 0x4c) + r.choice([0, 6, -8]))
        rec.i16(q + 0x50, (mc.u16(p + 0x50) + r.choice([0, 10, 19, 20, 21])) % 360)
    if r.random() < 0.4:
        x, y, far = box_point(mc, m, p, r, 0.3)
        rec.i32(p + 0x4c, mc.i32(p + 0x78) - y)


def f_head(rec, r, p):
    """The ball's path at the next two ticks near the player (the header
    test of 0091d4a2): no holder, the player in the attacked box, the spot
    far (+0x6dc > 300), no pressure, a small total."""
    mc, m = rec.mc, rec.w.match
    ball = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    rec.i32(m + 0x423f8, 0)
    rec.i16(p + 0x882, mc.u16(p + 0x882) & ~1)
    x, y, _ = box_point(mc, m, p, r, 0.9)
    rec.i32(p + 0x48, x)
    rec.i32(p + 0x4c, y)
    rec.i32(m + 0x6dc, r.choice([301, 400, 600, 1000]))
    rec.i32(m + 0x6d8, r.choice([0, 1, 2, 3, 6, 9]))
    rec.i8(p + 0x9bb, 1)
    rec.i32(p + 0x8b0, r.choice([0, 0, 0, 1]))
    rec.i32(p + 0x64, r.choice([0, 1, 3, 5, 8, 10]))
    rec.i32(p + 0xb90, r.choice([5, 10, 20, -4]))
    first = now + r.choice([-3, -1, 0, 1, 2])
    rec.i32(ball + 4, first)
    rec.i32(ball + 8, now + r.randint(3, 20))
    late = r.random() < 0.25          # missed at the first tick, near at the second
    for k, t in enumerate((now + 1, now + 2)):
        idx = max(t, first) - first
        e = ball + 0x58 + idx * 16
        rec.i32(e, x + r.choice([0, 3, -5, 10, -12, r.randint(-30, 30)]))
        rec.i32(e + 4, r.choice([y + r.randint(-15, 15), -1, mc.i32(p + 0x78) + 1, y]))
        rec.i32(e + 8, r.choice([0, 10, 24, 25, 26, 40]))
        if late:
            rec.i32(e, x + (r.choice([0, 2, -3]) if k else 200))
            rec.i32(e + 4, y)
            rec.i32(e + 8, r.choice([0, 10]) if k else r.choice([10, 40]))


def f_near(rec, r, p):
    """The box chance (f_box) with no holder and a near opponent to foul
    (+0xac4 within 10, 4.1.5's 0xd2 on), the stop draws low."""
    mc, m, w = rec.mc, rec.w.match, rec.w
    f_box(rec, r, p)
    rec.i8(p + 0x8a2, 0)
    rec.i32(m + 0x423f8, 0)
    team = mc.u32(p + 0x6c)
    opps = [q for q in w.players if mc.u32(q + 0x6c) != team]
    q = r.choice(opps + [0])
    rec.i32(p + 0xac4, q)
    if q:
        rec.i32(q + 0x48, mc.i32(p + 0x48) + r.choice([0, 3, 5, 8, 10, 12]))
        rec.i32(q + 0x4c, mc.i32(p + 0x4c) + r.choice([0, 3, -4]))
        p64 = r.choice([0, 1, 5, 10])
        rec.i32(p + 0x64, p64)
        rec.i32(q + 0x64, r.choice([0, 5, p64 + 9, p64 + 10, 19, 20]))
        rec.i8(q + 0x9c0, r.choice([0, 1]))
    rec.i32(p + 0xb90, r.choice([-5, -4, -3, 0, 5]))
    rec.i16(m + 6, r.choice([0xd1, 0xd2, 0xda, 0xdb, 0xe0]))


def f_big(rec, r, p):
    """Large or tiny figures, so that the products of the draws land on
    both sides of the late tests of the tackle and foul paths."""
    mc, m = rec.mc, rec.w.match
    big = r.random() < 0.5
    for o in (0xbdc, 0x344, 0xbb8, 0x34c, 0xbd0, 0xbd4, 0xbe8, 0xbf0, 0xbe0):
        if r.random() < 0.6:
            rec.i32(p + o, r.choice([100, 300, 1000]) if big else r.choice([-2, -1, 0, 1]))
    for q in (mc.u32(p + 0xac4), mc.u32(m + 0x423f8)):
        if q and q != p:
            for o in (0xbb8, 0x34c):
                rec.i32(q + o, r.choice([100, 300, 1000]) if not big else r.choice([-2, -1, 0, 1]))
            rec.i32(q + 0x64, r.choice([0, 1, 2, 5]))
    rec.i32(m + 0x6dc, r.choice([100, 351, 400, 600, 700, 701, 1000]))
    rec.i32(m + 0x6d8, r.choice([0, 1, 2]))
    if r.random() < 0.5:
        rec.i32(p + 0x64, 0)
    if r.random() < 0.5:
        gy = mc.i32(p + 0x78) if mc.u32(m + 0x5ebc) == mc.u32(p + 0x6c) else 0
        rec.i32(p + 0x4c, abs(gy - r.randint(0, 299)))


def f_win(rec, r, p):
    """The player winning the ball (008fc2c0: action in the set, MATCH
    +0x42420 him), the spot far, no holder."""
    mc, m = rec.mc, rec.w.match
    rec.i32(p + 0x8f4, r.choice(WINNING))
    rec.i32(m + 0x42420, p)
    rec.i32(m + 0x423f8, 0)
    rec.i8(p + 0x8a2, 0)
    rec.i32(m + 0x6d8, r.choice([0, 1, 2, 5]))
    rec.i32(m + 0x6dc, r.choice([600, 701, 750, 900, 1200]))
    rec.i32(p + 0x64, r.choice([0, 1, 5]))


def f_far(rec, r, p):
    """No lunge, the spot far (+0x6dc 700 .. ) and a high bound for the
    tackle-from-behind draw, so the long reach (0091dde3) is tried; the
    player in the attacked box now and then."""
    mc, m = rec.mc, rec.w.match
    rec.i32(m + 0x423f8, r.choice([0, 0, 0] + [q for q in rec.w.players if q != p][:4]))
    rec.i16(p + 0x882, mc.u16(p + 0x882) & ~1)
    rec.i32(m + 0x6d8, r.choice([0, 1, 2]))
    rec.i32(m + 0x6dc, r.choice([701, 750, 800, 900, 1100]))
    rec.i32(p + 0xbd0, r.choice([0, 500, 1000, 3000]))
    rec.i32(p + 0x64, r.choice([0, 1, 5, 9, 10, 11, 15]))
    rec.i8(p + 0x9bb, 1)
    # a high pressure figure: its draw must beat 600 - cost for the long reach
    rec.i32(p + 0x8b0, r.choice([0, 1, 5, 20, 600, 1000, 2000, 2000]))
    if r.random() < 0.6:
        x, y, _ = box_point(mc, m, p, r)
        rec.i32(p + 0x48, x)
        rec.i32(p + 0x4c, y)
    rec.i32(p + 0xb90, r.choice([-4, 5, 20]))


def f_block(rec, r, p):
    """The block flag (frame +0x13): no box chance, the spot 15 .. 17 high,
    +0x64 non-zero, the spot near (+0x6dc small), the player not facing his
    goal line, the ball's heading away from it; the draws of the block."""
    mc, m = rec.mc, rec.w.match
    ball = mc.u32(m + 0x68)
    rec.i16(p + 0x882, mc.u16(p + 0x882) & ~1)
    rec.i32(p + 0xbb0, r.choice([20, 30, 40]))
    rec.i32(p + 0x64, r.choice([1, 2, 5]))
    rec.i32(m + 0x6d8, r.choice([15, 16, 17]))
    rec.i32(m + 0x6dc, r.choice([0, 50, 100, 200]))
    rec.i16(p + 0x50, r.randint(0, 359))
    rec.i16(ball + 0x3eec, r.randint(0, 359))
    rec.i32(p + 0xba0, r.choice([-5, 0, 5, 10, 100, 1000]))
    rec.i8(p + 0x818, r.choice([0, 8, 20]))
    rec.i32(p + 0xba8, r.choice([-2, 0, 10, 100]))
    rec.i32(p + 0xbb0, r.choice([20, 30, 40, 100]))
    if r.random() < 0.5:
        x, y, _ = box_point(mc, m, p, r)
        rec.i32(p + 0x48, x)
        rec.i32(p + 0x4c, mc.i32(p + 0x78) - y)


def f_8a2(rec, r, p):
    """No box chance, the spot in the attacked box anyway (frame +0x11),
    the player set to win the ball back (+0x8a2), no lunge."""
    mc, m = rec.mc, rec.w.match
    x, y, _ = box_point(mc, m, p, r)
    rec.i32(m + 0x6d0, x)
    rec.i32(m + 0x6d4, y)
    rec.i16(p + 0x882, mc.u16(p + 0x882) & ~1)
    rec.i8(p + 0x8a2, 1)
    rec.i32(m + 0x6d8, r.choice([5, 6, 9, 12, 14]))
    rec.i32(p + 0xc38, r.choice([0, 0, 1, 50]))
    rec.i32(p + 0xb90, r.choice([-5, -4, 0, 5]))
    rec.i8(p + 0x9bb, 1)
    rec.i32(p + 0x8b0, r.choice([0, 1, 100, 1499, 1500, 5000]))


def f_lunge_more(rec, r, p):
    """f_lunge with the spot in the attacked box, an empty or a near
    opponent list, the spot 18 .. 20 high with +0xbb0 large."""
    mc, m, w = rec.mc, rec.w.match, rec.w
    f_lunge(rec, r, p)
    opp = mc.u32(p + 0x70)
    k = r.random()
    if k < 0.15:
        rec.i32(opp + 0x568, 0)
    elif k < 0.5:
        for j in range(mc.i32(opp + 0x568)):
            q = mc.u32(opp + 0x534 + 4 * j)
            if q:
                rec.i32(q + 0x64, r.choice([10, 15, 19]))
                rec.i32(q + 0xbb0, r.choice([0, 1, 2]))
        rec.i32(p + 0xbb0, r.choice([60, 100]))
    if r.random() < 0.5:
        x, y, _ = box_point(mc, m, p, r)
        rec.i32(m + 0x6d0, x)
        rec.i32(m + 0x6d4, y)
    if r.random() < 0.4:
        rec.i32(p + 0xbb0, r.choice([30, 45, 60]))
        rec.i32(m + 0x6d8, r.choice([18, 19, 20]))
        rec.i32(p + 0x64, r.choice([0, 1]))
        gy = r.choice([0, mc.i32(p + 0x78)])
        rec.i32(p + 0x4c, abs(gy - r.randint(0, 60)))
        rec.i32(p + 0x48, mc.i32(p + 0x80) + r.randint(-30, 30))
        rec.i16(p + 0x50, r.choice([0, 180, r.randint(0, 359)]))
    rec.i32(p + 0xb90, r.choice([-4, 0, 5, 20]))


def f_tail(rec, r, p):
    """The late tests of the holder / +0xac4 paths: +0xb90 large (big
    draws), the flag bits 6 clear, the victim's +0x9bc on both sides."""
    mc, m = rec.mc, rec.w.match
    rec.i32(p + 0xb90, r.choice([100, 200, 400]))
    rec.i16(p + 0x882, mc.u16(p + 0x882) & ~6 & ~r.choice([0, 1]))
    rec.i32(p + 0xbdc, r.choice([0, 1, 3, 10]))
    rec.i16(m + 6, r.choice([0xd1, 0xd2, 0xdb, 0xe0]))
    h = mc.u32(m + 0x423f8)
    if h and r.random() < 0.5:
        # the early score of the holder path looks at +0xac4 too
        near = [q for q in rec.w.players if q != p and mc.u32(q + 0x6c) != mc.u32(p + 0x6c)]
        q = r.choice([0, 0, h] + near[:3])
        rec.i32(p + 0xac4, q)
        if q and q != h:
            rec.i32(q + 0x48, mc.i32(p + 0x48) + r.choice([0, 5, 10, 11, 40]))
            rec.i32(q + 0x4c, mc.i32(p + 0x4c))
    for q in (mc.u32(p + 0xac4), mc.u32(m + 0x423f8)):
        if q and q != p:
            rec.i32(q + 0x9bc, r.choice([-300, 0, 100, 300, 600, 1500]))
            rec.i8(q + 0x9bb, 1)
            rec.i8(q + 0x8b8, r.choice([0, 2, 3]))
            rec.i32(q + 0x8b0, r.choice([0, 100, 101]))


def f_end(rec, r, p):
    """The last test (0091f1ab): the ball's last bounce after +0x3f20 and
    the recent players +0x42414 / +0x42410 of p's opponents."""
    mc, m = rec.mc, rec.w.match
    ball = mc.u32(m + 0x68)
    opp = [q for q in rec.w.players if mc.u32(q + 0x6c) == mc.u32(p + 0x70)]
    mate = [q for q in rec.w.players if mc.u32(q + 0x6c) == mc.u32(p + 0x6c)]
    rec.i32(ball + 0x3f20, mc.i32(ball + 8) - r.choice([1, 1, 0, 5]))
    s = r.choice([0] + opp[:3] + mate[:2])
    rec.i32(m + 0x42414, s)
    rec.i32(m + 0x42420, s if r.random() < 0.7 else r.choice(opp[:2] + [0]))
    rec.i32(m + 0x42410, r.choice([0] + opp[:2] + mate[:1]))
    rec.i32(m + 0x14c, r.choice([0, 1]))


FOCUS = [f_box, f_lunge, f_holder, f_ac4, f_head, f_near, f_big, f_win, f_far, f_block, f_8a2, f_lunge_more, f_end]
COMBOS = [(f_ac4, f_big), (f_holder, f_big), (f_lunge, f_big), (f_box, f_big), (f_box, f_holder),
          (f_ac4, f_tail), (f_holder, f_tail), (f_ac4, f_big, f_tail), (f_holder, f_big, f_tail),
          (f_holder, f_far), (f_ac4, f_end), (f_lunge, f_end)]


def gen_focus(*forces):
    def both(rec, r, p):
        for f in forces:
            f(rec, r, p)

    def g(rec, r):
        return root_call(rec, r, force=both)
    g.__name__ = 'gen_focus_' + '_'.join(f.__name__ for f in forces)
    return g


def gen_root(rec, r):
    return root_call(rec, r)


def gen_root_probe(stop):
    def g(rec, r):
        return root_call(rec, r, stop)
    g.__name__ = f'gen_root_probe_{stop:x}'
    return g


NSNAP = len(root_samples())
for _k in range(NSNAP):
    GROUPS[f'm4-p3d-root-s{_k}'] = (root_world(_k), gen_root, 0.04)
for _f in FOCUS:
    for _k in range(NSNAP):
        GROUPS[f'm4-p3d-{_f.__name__[2:]}-s{_k}'] = (root_world(_k), gen_focus(_f), 0.03)
for _c in COMBOS:
    for _k in range(NSNAP):
        GROUPS[f'm4-p3d-{"".join(f.__name__[2:] for f in _c)}-s{_k}'] = (root_world(_k), gen_focus(*_c), 0.03)
for _a in PROBE_REGS:
    for _k in range(0, NSNAP, 7):
        GROUPS[f'm4-p3d-probe-{_a:06x}-s{_k}'] = (root_world(_k), gen_root_probe(_a), 0.02)


def root_run(names, n, hook_fn=None):
    import random
    from unicorn import UC_HOOK_CODE
    faults = 0
    for name in names:
        world_cls, gen, _ = GROUPS[name]
        mc = oracle_lib.TargetMachine()
        r = random.Random(f'1:{name}')
        w = world_cls(mc, r)
        rec = oracle_lib.Recorder(w, RETURNS)
        if hook_fn:
            mc.uc.hook_add(UC_HOOK_CODE, hook_fn, begin=ROOT415, end=ROOT415 + ROOT_SIZE - 1)
        for _ in range(n):
            case, err = rec.run(gen(rec, r))
            if case is None:
                faults += 1
                if faults < 4:
                    print(name, 'fault', err)
    return faults


def root_cover(n, names):
    names = names or [g for g in GROUPS if re.match(r'm4-p3d-(?!probe|real|00)', g)]
    jumps = L2.branches(ROOT415, ROOT_SIZE)
    seen = set()
    st = {'prev': None}

    def hook(uc, addr, size, _):
        pr = st['prev']
        if pr in jumps:
            seen.add((pr, addr))
        st['prev'] = addr
    f = root_run(names, n, hook)
    total = 2 * len(jumps)
    hit = sum(1 for a, (t, ft) in jumps.items() for d in (t, ft) if (a, d) in seen)
    missing = [f'{a:08x}{"T" if d == t else "F"}' for a, (t, ft) in sorted(jumps.items())
               for d in (t, ft) if (a, d) not in seen]
    print(f'{ROOT415:08x}: branch directions {hit}/{total}, faults {f}')
    print('  not taken:', ' '.join(missing))


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
