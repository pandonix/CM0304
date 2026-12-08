"""P3-F2 fixture groups: 00912020 (4.1.0 00906ed0), the batch 4f root, on
cm0304.exe 4.1.5, ported to src/core/pass-choice.js.

Worlds are real match states just before the archived 4f call samples of
00912020 (copy/fixtures/match-samples/4f). Cases take the sample's player
or another one, change the fields the function branches on (on thresholds
on purpose), reseed the match RANDOM and call it.

Block probes (as groups_p3b.py does for 00933990): a probe case passes two
extra arguments, PROBE and the address of a dump area whose first dword is
a stop address. The original runs to the stop address; there the frame
bytes it wrote (0x10..0xe7, offsets from esp after its four pushes) go to
the dump and the call returns. The port (ports-p3f2.js) does the same at
the start of the same block.

    groups_p3f2.py cover [n] [group,...]     branch-direction coverage (union)
    groups_p3f2.py segs [n]                  segment visit counts of the generated cases
    groups_p3f2.py samples                   the real samples that reproduce -> m4-p3f2-real-*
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

PASS415, PASS410 = 0x00912020, 0x00906ed0
SIZE = 32496
RETURNS = dict(L.RETURNS)
RETURNS[PASS410] = 'u8'
PROBE = 0x50334632              # third argument of a probe case (ports-p3f2.js)
FRAME = 0xe8                    # esp after the four pushes = entry esp - FRAME
RET8 = 0x009123ad               # a `ret 8` of the function

# segment starts (joins with 6 or more incoming jumps, P3-F's block map)
SEGS = [0x912020, 0x9123b0, 0x9125b6, 0x9128ea, 0x913b65, 0x913bf5, 0x913e00, 0x914005, 0x91437c,
        0x9144be, 0x914804, 0x914a6e, 0x914c96, 0x91523b, 0x91541c, 0x915963, 0x915ca9, 0x915d0b,
        0x916521, 0x91688a, 0x916a0e, 0x916c64, 0x916f07, 0x91730b, 0x917649, 0x91783d, 0x917aa4,
        0x918ffc, 0x919bcb, 0x919d67, 0x919ea2, 0x919eda]


@functools.lru_cache(maxsize=None)
def samples():
    out = []
    for f in sorted(glob.glob(os.path.join(L.SAMPLES, '4f', '*.json'))):
        doc = json.load(open(f))
        for c in doc['cases']:
            if c['calls'][0]['fn'] == f'{PASS415:08x}':
                out.append((doc, c))
    return out


def world(k):
    class W(L.WorldSnap):
        FN, K = PASS415, k

        def build(self):
            orig = L.sample_cases
            L.sample_cases = lambda fn: samples()
            try:
                super().build()
            finally:
                L.sample_cases = orig
            self.dump = self.mc.alloc(0x100)
            self.probe_hooks = False
    W.__name__ = f'PassSnap{k}'
    return W


def install_probe(rec):
    from unicorn import UC_HOOK_CODE, UC_HOOK_MEM_WRITE
    from unicorn.x86_const import UC_X86_REG_ESP, UC_X86_REG_EIP, UC_X86_REG_EAX
    w, mc = rec.w, rec.mc
    if w.probe_hooks:
        return
    w.probe_hooks = True
    st = {'base': None, 'mask': set(), 'stop': None}

    def entry(uc, addr, size, _):
        esp = uc.reg_read(UC_X86_REG_ESP)
        arg3 = int.from_bytes(uc.mem_read(esp + 12, 4), 'little')
        st['base'] = esp - FRAME if arg3 == PROBE else None
        st['mask'] = set()
        if st['base'] is not None:
            st['stop'] = int.from_bytes(uc.mem_read(w.dump, 4), 'little')

    def write(uc, access, addr, size, value, _):
        b = st['base']
        if b is not None and b <= addr < b + FRAME:
            for k in range(size):
                st['mask'].add(addr + k - b)

    def code(uc, addr, size, _):
        b = st['base']
        if b is None or addr != st['stop']:
            return
        data = bytes(uc.mem_read(b, FRAME))
        for o in sorted(st['mask']):
            if 0x10 <= o < FRAME:
                uc.mem_write(w.dump + o, data[o:o + 1])
        rec.dirty.add(w.dump >> 12)
        rec.dirty.add((w.dump + 0xff) >> 12)
        st['base'] = None
        uc.reg_write(UC_X86_REG_ESP, b + FRAME)
        uc.reg_write(UC_X86_REG_EIP, RET8)
        uc.reg_write(UC_X86_REG_EAX, 0)
    mc.uc.hook_add(UC_HOOK_CODE, entry, begin=PASS415, end=PASS415)
    mc.uc.hook_add(UC_HOOK_MEM_WRITE, write)
    mc.uc.hook_add(UC_HOOK_CODE, code, begin=PASS415, end=PASS415 + SIZE - 1)


# -- the cases -------------------------------------------------------------------------

def players(w):
    return w.players


def pick_player(rec, r):
    w = rec.w
    return w.call['ecx'] if r.random() < 0.5 else r.choice(players(w))


def fuzz(rec, r, p):
    """The fields 00912020 branches on, put on their thresholds now and then."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    Lh, W, cx = mc.i32(p + 0x78), mc.i32(p + 0x7c), mc.i32(p + 0x80)
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    if P(0.5):
        rec.i16(m + 6, pick([0xc9, 0xca, 0xd0, 0xd1, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd9, 0xda, 0xdb, 0xdc,
                             0xde, 0xdf, 0xe0, 0xe1, mc.u16(m + 6), mc.u16(m + 6)]))
    if P(0.3):
        rec.i32(m + 0x5ec4, pick([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0xc, mc.i32(m + 0x5ec4)]))
    if P(0.3):
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) ^ pick([0x1000, 0x2000, 0x4000, 0x8000, 0x200, 0x6000, 0x3000]))
    if P(0.15):
        rec.i8(m + 0x1fc, pick([0, 1]))
    if P(0.4):
        f = mc.u32(p + 0x9c4)
        rec.i32(p + 0x9c4, f ^ pick([1, 0x100, 0x101, 0x400, 0x80, 0x200, 0x1000, 0x1080, 0x2000, 0x40, 0xc0,
                                     0x140, 0x1c0, 0x4, 0x8, 0x10, 0x20, 0x800, 0x900, 0x41, 0x81]))
    if P(0.3):
        rec.i16(p + 0x882, mc.u16(p + 0x882) ^ pick([1, 2, 4, 6, 0x20, 0x40, 0x100]))
    for o in (0x8ad, 0x8af, 0x9c0, 0xb28):
        if P(0.15):
            rec.i8(p + o, pick([0, 0, 1]))
    for o in (0xb90, 0xb8c, 0xc08, 0xba8, 0xbd0, 0xc54, 0xbbc, 0xbc0, 0xbf4, 0xc04, 0xc28, 0x348, 0xbb0):
        if P(0.2):
            rec.i32(p + o, pick([0, 0, 1, 2, 5, 9, 10, 11, 15, 19, 20, 21, r.randint(0, 20)]))
    for o in (0xc80, 0xc84, 0xc68, 0xc6c, 0xc78):
        if P(0.25):
            rec.i32(p + o, pick([0, 0, 1 << r.randint(0, 31), 1 << r.randint(0, 31), rand_i32(r),
                                 0x100, 0x200, 0x4, 0x8, 0x60, 0xa0, 0x20, 0x40, 0x80, 0x10000000,
                                 0x8000000, 0x20000000, 0x80000000, 0x40000000, 0x2000000,
                                 0x2, 0x4, 0x8, 0x10, 0x400, 0x8000, 0x22000000]))
    if P(0.2):
        rec.i32(p + 0xc4c, r.randint(0, 20))
        rec.i32(p + 0xc50, r.randint(0, 20))
    if P(0.2):
        rec.i8(mc.u32(team + 0x444) + 0x890, pick([0, 1]))
    if P(0.2):
        rec.i8(p + 0x5b, pick([0, 1]))
    if P(0.4):
        rec.i16(p + 0x50, r.randint(0, 359))
    if P(0.4):
        # the player somewhere on the pitch, near a goal line now and then
        d = pick([r.randint(0, Lh), r.randint(250, 500), r.randint(0, 300), 299, 300, 301, 449, 450, 451])
        y = pick([d, Lh - d])
        x = pick([r.randint(0, W), cx + r.randint(-60, 60), r.randint(0, 120), W - r.randint(0, 120)])
        rec.i32(p + 0x48, x)
        rec.i32(p + 0x4c, y)
        if P(0.7):
            rec.i32(m + 0x6d0, x + r.randint(-3, 3))
            rec.i32(m + 0x6d4, y + r.randint(-3, 3))
    if P(0.2):
        rec.i32(opp + 0x578, r.randint(0, Lh))
    if P(0.15):
        rec.i32(p + 0x988, mc.i32(m + 0xb0) - pick([0, 1, 5, 50, 500]))
    if P(0.2):
        st = mc.u32(p + 0xc60)
        if st:
            rec.i8(st + 0x30, pick([0, 5, 6, 10, 20]))
            rec.i8(st + 0x31, r.randint(0, 20))
    if P(0.2):
        rec.i32(m + 0x423d8, mc.i32(m + 0xb0) - r.randint(0, 200))
    if P(0.2):
        rec.i16(p + 0x886, mc.u16(p + 0x886) ^ pick([0x80, 0x800, 0x880]))
    if P(0.15):
        rec.i8(p + 0x8a1, pick([0, 1]))
    if P(0.15):
        rec.i8(team + 0x570, pick([0, 0, 1]))
    if P(0.15):
        t4 = mc.u32(team + 0x444)
        rec.i8(t4 + 0x880, pick([0, 1]))
        rec.i32(t4 + 0x8a0, pick([0, 1, 10, 50, 100]))
        rec.i8(t4 + 0x878, pick([0, 1, 2, 3, 4]))
    if P(0.2):
        rec.i32(p + 0x9bc, pick([0, -1, -100, -400, -600, 50]))
    if P(0.15):
        rec.i8(p + 0x818, r.randint(-9, 20))
    if P(0.6):
        fuzz_mates(rec, r, p)


KINDS = [0x194, 0x195, 0x1ad, 0x1ae, 0x1af, 0x1b0, 0x19b, 0x450, 0x1df]


def fuzz_mates(rec, r, p):
    """The receivers (the team-mates) on the thresholds 00912020 tests."""
    w, mc = rec.w, rec.mc
    pick = r.choice
    P = lambda q: r.random() < q
    team = mc.u32(p + 0x6c)
    mates = [q for q in players(w) if q != p and mc.u32(q + 0x6c) == team]
    if not mates:
        return
    Lh, W = mc.i32(p + 0x78), mc.i32(p + 0x7c)
    px, py = mc.i32(p + 0x48), mc.i32(p + 0x4c)
    for q in r.sample(mates, min(len(mates), r.randint(1, 5))):
        if P(0.5):
            d = pick([40, 80, 100, 120, 160, 200, 250, 300, 350, 400, 450, 550])
            rec.i32(q + 0x48, max(0, min(W, px + r.randint(-d, d))))
            rec.i32(q + 0x4c, max(0, min(Lh, py + pick([-1, 1]) * r.randint(0, d))))
        if P(0.3):
            rec.i16(q + 0x882, mc.u16(q + 0x882) ^ pick([1, 2, 4, 6, 0x38, 0x20]))
        if P(0.25):
            rec.i32(q + 0x8f4, pick(KINDS + [mc.i32(q + 0x8f4)]))
        if P(0.2):
            rec.i16(q + 0x886, mc.u16(q + 0x886) ^ pick([0x80, 0x800, 0x880]))
        if P(0.2):
            rec.i32(q + 0xc74, mc.u32(q + 0xc74) ^ 8)
        if P(0.3):
            rec.i32(q + 0x64, pick([0, 100, 199, 200, 201, 300]))
        if P(0.3):
            rec.i32(q + 0x54, pick([0, 50, 100, 101, 200]))
            rec.i16(q + 0x58, r.randint(0, 359))
        if P(0.2):
            rec.i16(q + 0x50, r.randint(0, 359))
        for o in (0x348, 0xbb0, 0xbbc, 0xba8, 0xbd0, 0xb94):
            if P(0.15):
                rec.i32(q + o, pick([0, 1, 5, 10, 15, 20, r.randint(0, 20)]))
        if P(0.15):
            rec.i32(q + 0x34, mc.i32(rec.w.match + 0xb0) + pick([-5, 0, 1, 2, 5]))
        if P(0.1):
            rec.i8(q + 0x8a6, pick([0, 1, 1]))
        if P(0.15):
            rec.i32(p + 0x99c, q)


def gen_plain(rec, r):
    w = rec.w
    L.reseed(rec, r, L.MATCH_RANDOM)
    p = pick_player(rec, r)
    if r.random() < 0.7:
        fuzz(rec, r, p)
    out = w.call['args'][0]
    flag = w.call['args'][1] if r.random() < 0.6 else r.choice([0, 1])
    return [(PASS410, p, [out, flag])]


def probe_call(rec, r, stop):
    install_probe(rec)
    w = rec.w
    rec.put(w.dump + 4, bytes([0xa5]) * 0xfc)
    rec.i32(w.dump, stop)
    calls = gen_plain(rec, r)
    fn, p, args = calls[-1]
    return [(fn, p, args + [PROBE, w.dump])]


def gen_probe(stop):
    def g(rec, r):
        return probe_call(rec, r, stop)
    g.__name__ = f'gen_probe_{stop:x}'
    return g


def gen_focus(force):
    """gen_plain, then the fields of one rarely reached part forced."""
    def g(rec, r):
        calls = gen_plain(rec, r)
        fn, p, args = calls[-1]
        if not (rec.mc.u32(p + 0x6c) and rec.mc.u32(p + 0x68)):
            return calls
        fuzz_mates(rec, r, p)
        force(rec, r, p)
        return calls
    g.__name__ = f'gen_focus_{force.__name__}'
    return g


def f_routine(rec, r, p):
    # a set piece with routines: restart kind 1 / 9, +0x9c4 0x40 / 0x80 / 0x100, +0xc80 targets
    mc, m = rec.mc, rec.w.match
    rec.i32(m + 0x5ec4, r.choice([1, 9, 1, 9, 0]))
    rec.i32(p + 0x9c4, (mc.u32(p + 0x9c4) & ~0x1c0) | r.choice([0x40, 0x80, 0xc0, 0x100, 0x140, 0x1c0]))
    rec.i32(p + 0xc80, r.choice([2, 4, 8, 0x10, 0x80, 0x100, 0x200, 0x400, 0, 0x20]))
    rec.i8(p + 0x9c0, r.choice([0, 0, 1]))


def f_old(rec, r, p):
    # the 4.1.0-side version gates
    rec.i16(rec.w.match + 6, r.choice([0xc0, 0xc9, 0xca, 0xd0, 0xd1, 0xd2, 0xd3]))


def f_wide(rec, r, p):
    # the passer on a wing past the halfway line, receivers ahead of him
    mc = rec.mc
    Lh, W = mc.i32(p + 0x78), mc.i32(p + 0x7c)
    fwd = mc.u8(p + 0x5b)
    y = r.randint(Lh // 2, Lh - 50)
    rec.i32(p + 0x4c, Lh - y if fwd else y)
    rec.i32(p + 0x48, r.choice([r.randint(0, 120), W - r.randint(0, 120)]))
    rec.i32(p + 0xc68, r.choice([0x20000000, 0x80000000, 0x40000000, 0x2000000, 0x22000000, 0, rand_i32(r)]))
    rec.i32(p + 0xc6c, r.choice([0, 0x200, 0x8000, rand_i32(r)]))
    rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) ^ r.choice([0, 0x40]))


GROUPS = {}
NSNAP = 35
for _k in range(NSNAP):
    GROUPS[f'm4-p3f2-pass-s{_k}'] = (world(_k), gen_plain, 0.05)
for _f in (f_routine, f_old, f_wide):
    for _k in range(0, NSNAP, 5):
        GROUPS[f'm4-p3f2-{_f.__name__[2:]}-s{_k}'] = (world(_k), gen_focus(_f), 0.05)

# block probes: stop label -> snapshot worlds
PROBES = [0x9123b0, 0x9128ea, 0x91541c, 0x913bf5, 0x914804, 0x914c96,
          0x915963, 0x915d0b, 0x916521, 0x91688a, 0x916a0e, 0x916f4c, 0x91730b,
          0x917649, 0x917aa4, 0x9182ca, 0x918b0e, 0x918b67,
          0x919033, 0x919854]
PROBE_SNAPS = (0, 7, 14, 21, 28)
for _a in PROBES:
    for _k in PROBE_SNAPS:
        GROUPS[f'm4-p3f2-probe-{_a:06x}-s{_k}'] = (world(_k), gen_probe(_a), 0.05)


# -- tools ---------------------------------------------------------------------------

def run_groups(names, n, hook_fn=None):
    import random
    from unicorn import UC_HOOK_CODE
    from oracle_lib import Recorder, TargetMachine
    faults = 0
    for name in names:
        world_cls, gen, _ = GROUPS[name]
        mc = TargetMachine()
        r = random.Random(f'1:{name}')
        w = world_cls(mc, r)
        rec = Recorder(w, RETURNS)
        if hook_fn:
            mc.uc.hook_add(UC_HOOK_CODE, hook_fn, begin=PASS415, end=PASS415 + SIZE - 1)
        for _ in range(n):
            case, err = rec.run(gen(rec, r))
            if case is None:
                faults += 1
                if faults < 4:
                    print(name, 'fault', err)
    return faults


def segs(n, names):
    seen = collections.Counter()
    segset = set(SEGS)
    state = {'visit': set()}

    def hook(uc, addr, size, _):
        if addr in segset:
            seen[addr] += 1
    f = run_groups(names, n, hook)
    for a in SEGS:
        print(f'{a:08x} {seen[a]}')
    print('faults', f)


def cover(n, names):
    jumps = L.branches(PASS415, SIZE)
    seen = set()
    st = {'prev': None}

    def hook(uc, addr, size, _):
        pr = st['prev']
        if pr in jumps:
            seen.add((pr, addr))
        st['prev'] = addr
    f = run_groups(names, n, hook)
    total = 2 * len(jumps)
    hit = sum(1 for a, (t, ft) in jumps.items() for d in (t, ft) if (a, d) in seen)
    missing = [f'{a:08x}{"T" if d == t else "F"}' for a, (t, ft) in sorted(jumps.items())
               for d in (t, ft) if (a, d) not in seen]
    print(f'{PASS415:08x}: branch directions {hit}/{total}, faults {f}')
    print('  not taken:', ' '.join(missing))


# -- real call samples -> fixtures -------------------------------------------------

def write_real():
    """Replay the 4f samples of 00912020 in the original; file the ones that
    reproduce as m4-p3f2-real-<world>.json."""
    import check_samples
    from check_samples import Checker, world as sample_world
    ck = Checker()
    ok, bad, first = 0, 0, None
    out = collections.defaultdict(list)
    for doc, c in samples():
        w = sample_world(doc['world_ref'])
        try:
            why = ck.run(w, c, doc['world_ref'])
        except check_samples.OracleError as e:
            why = str(e)[:100]
        if why is None:
            ok += 1
            c = dict(c)
            raw = c['calls'][0].get('ret')
            c['calls'] = [dict(c['calls'][0], ret=None if raw is None else oracle_lib.ret_value('u8', raw))]
            out[doc['world_ref']].append(c)
        else:
            bad += 1
            first = first or why
    for ref, cases in out.items():
        group = f'm4-p3f2-real-{os.path.basename(ref)[:-5]}'
        doc = {'format': 2, 'exe': '4.1.5', 'group': group, 'world_ref': f'match-samples/{ref}', 'cases': cases}
        with open(os.path.join(oracle_lib.OUT, group + '.json'), 'w') as fh:
            json.dump(doc, fh, separators=(',', ':'))
    print(f'{PASS415:08x}: {ok} reproduce, {bad} do not' + (f' (first: {first})' if first else ''))


def main(argv):
    oracle_lib.set_target('4.1.5')
    names = [g for g in (argv[2].split(',') if len(argv) > 2 else GROUPS) if g]
    n = int(argv[1]) if len(argv) > 1 else 100
    if argv[:1] == ['samples']:
        write_real()
    elif argv[:1] == ['segs']:
        segs(n, names)
    elif argv[:1] == ['cover']:
        cover(n, names)
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
