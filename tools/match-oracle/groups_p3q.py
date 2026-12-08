"""P3-Q fixture groups: test debt of phase P2 (cm0304.exe 4.1.5).

Extra cases for functions already ported; the generators of the P2 groups
are reused and only the world setup or the values are pushed to the edges
the earlier groups missed:

  m4-p3q-take-pair*   009274e0 take_ball, the pair event 0x2116 recorded:
                      the event list's last record is replaced (or the list
                      emptied) so the event is not merged into the previous
                      one and dropped, and the MATCH figure the value comes
                      from sits on the rounding edges.

  m4-p3q-take-edges*  009274e0 take_ball, the spots, the keeper band and the
                      MATCH figures on the thresholds, draws on their edges.
  m4-p3q-cmp, -flags, -qsort   the position comparators 0096c1e0, 0096c300,
                      0096c420, 0096c5d0, their +0x882 tests 0095cee0,
                      008f3ee0, 008f3e60, and msvcr71 qsort with them.

  groups_p3q.py samples [<fn415> ...]   real samples -> fixtures m4-p3q-real-*
  groups_p3q.py cover <fn415> <size> <group>[,<group>] [n]   branch coverage

Functions are named by 4.1.0 address (oracle_lib.A maps them).
"""
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p2l as L                                # noqa: E402
import groups_p2l5d as L5D                            # noqa: E402
import groups_p1m as P1M                              # noqa: E402

RETURNS = dict(L.RETURNS)
RETURNS.update(L5D.RETURNS)

COUNT = 0x3a980          # event list: record count (records of 0x18 bytes from the list start)

# codes a last record may carry: none of them merges with 0x2116
LAST_CODES = [0x1f40, 0x1f44, 0x1f70, 0x2000, 0x2116, 0x20d0, 0x2150]


def set_last_event(rec, r, w):
    """Empty the event list, or put a chosen code (and people) in its last record."""
    mc, t = rec.mc, w.comm
    n = mc.i16(t + COUNT)
    k = r.random()
    if k < 0.75 or n <= 0:
        rec.i16(t + COUNT, 0)
        return
    q = t + 0x18 * (n - 1)
    rec.i16(q, r.choice(LAST_CODES))
    if r.random() < 0.5:
        rec.i8(q + 0xc, r.randint(0, 15))
        rec.i8(q + 0xd, r.choice([0, 1]))


def gen_take_pair(rec, r):
    """gen_take in the 'back' setting (the receiver in a poor spot near the
    attacked end), with the list state above and +0x128 around the rounding
    edges of the event value ((v + 25) / 50 * 5)."""
    calls = L5D.gen_take(rec, r, r.choice(['back', 'back', 'bonus']))
    w, m = rec.w, rec.w.match
    set_last_event(rec, r, w)
    edge = r.choice([200, 201, 0x15e, 0x15f]) if r.random() < 0.3 else \
        50 * r.randint(4, 25) + r.choice([-26, -25, -24, 24, 25, 26, 0])
    rec.i32(m + 0x128, edge)
    if r.random() < 0.5:
        rec.i8(m + 0x144, 1)
    # the commentary switch the pair event looks at, and the "vary" switch
    rec.i8(m + 0x41da8, 1 if r.random() < 0.9 else 0)
    # the passer level with the receiver (the "nearer the goal" test on its edge)
    q = rec.mc.u32(m + 0x42410)
    p = calls[-1][1]
    if q and q != p and r.random() < 0.3:
        rec.i32(q + 0x4c, rec.mc.i32(p + 0x4c) + r.choice([-1, 0, 0, 1]))
        rec.i32(q + 0x48, rec.mc.i32(p + 0x48))
        rec.i8(q + 0x5b, rec.mc.u8(p + 0x5b))
    return calls


EDGE_DEPTHS = [0x78, 0xb4, 200, 0x15e, 0x1c2, 300, 100, 0xb4, 0x1c2, 300]


def gen_take_edges(rec, r):
    """gen_take in any of its settings, then the receiver's spot, the
    keeper and the MATCH figures put exactly on the thresholds take_ball
    and its helpers test (distances to the attacked goal, the keeper's
    +-20 band, the 1000 / 400 / 200 / 350 figures), the pass counters' switch
    (+0x154 == 0) and the draws on their thresholds."""
    mode = r.choice([None, None, 'pass', 'back', 'bonus', 'run', 'box', 'chance'])
    calls = L5D.gen_take(rec, r, mode)
    w, m, mc = rec.w, rec.w.match, rec.mc
    p = calls[-1][1]
    up = mc.u8(p + 0x5b)
    Lg = mc.i32(p + 0x78)
    gy = Lg if up else 0
    if r.random() < 0.8:
        d = r.choice(EDGE_DEPTHS) + r.choice([-1, 0, 1])
        y = gy - d if up else gy + d
        rec.i32(p + 0x4c, y)
        if r.random() < 0.7:
            rec.i32(p + 0x48, mc.i32(p + 0x80) + r.choice([0, 0, 0, r.randint(-30, 30)]))
        if r.random() < 0.3:
            # the receiver's own goal at the same distances (the run back)
            rec.i32(p + 0x4c, (Lg - gy) + (d if up else -d))
    kp = mc.u32(mc.u32(p + 0x70) + 0x52c)
    if kp and r.random() < 0.5:
        rec.i32(kp + 0x4c, mc.i32(p + 0x4c) + r.choice([-21, -20, -19, 19, 20, 21]))
    if r.random() < 0.4:
        rec.i8(m + 0x154, 0)
    if r.random() < 0.4:
        rec.i8(p + 0x8a2, 0)
    if r.random() < 0.2:
        rec.i8(p + 0x8af, 1)
        rec.i32(p + 0x8b0, r.choice([0, 1, r.randint(0, 0xb4)]))
    rec.i32(m + 0x148, r.choice([999, 1000, 1001, 2999, 3000, 3001, mc.i32(m + 0x148)]))
    if r.random() < 0.5:
        rec.i32(m + 0x128, r.choice([399, 400, 401, 200, 201, 0x15e, 0x15f, 224, 225, 226, 274, 275]))
    now = mc.i32(m + 0xb0)
    if r.random() < 0.3:
        rec.i32(p + 0x944, now - r.choice([7, 8, 9, 23, 24, 25]))
    if r.random() < 0.3:
        rec.i32(p + 0x94c, now - r.choice([79, 80, 81]))
    if r.random() < 0.2:
        rec.i32(p + 0x77c, r.choice([-99, -100, -101]))
    if r.random() < 0.3:
        rec.i32(p + 0x348, r.choice([14, 15, 16, r.randint(1, 40)]))
    set_last_event(rec, r, w)
    return calls


# -- 008cae40 offside_player: distances on their thresholds ----------------------

def gen_offside_edges(rec, r):
    """gen_offside, then the candidates put at exact axis-aligned distances
    from the points the official's tests measure: the ball spot (400), the
    goal they attack (0x96), the target's goal and the target (300), the
    passer (the margin + 100), the landing seen from the kick (3 x 50)."""
    calls = L.gen_offside(rec, r, landing=r.random() < 0.4)
    fn, off, args = calls[-1]
    team, passer, target, strict, ball, extra = args
    w, m, mc = rec.w, rec.w.match, rec.mc
    mates = [mc.u32(team + 0x4cc + 4 * j) for j in range(mc.u8(team + 0x528))]
    mates = [q for q in mates if q and q != passer]
    e = lambda t: t + r.choice([-1, 0, 0, 1])
    for q in mates:
        if r.random() < 0.4:
            continue
        k = r.random()
        if k < 0.25 and ball:
            # the ball spot along one axis
            bx, by = mc.i32(ball + 0x30), mc.i32(ball + 0x34)
            if r.random() < 0.5:
                rec.i32(ball + 0x30, mc.i32(q + 0x48) + r.choice([-1, 1]) * e(400))
                rec.i32(ball + 0x34, mc.i32(q + 0x4c))
            else:
                rec.i32(ball + 0x34, mc.i32(q + 0x4c) + r.choice([-1, 1]) * e(400))
                rec.i32(ball + 0x30, mc.i32(q + 0x48))
            rec.i32(q + 0x54, r.choice([1, 5]))
        elif k < 0.5:
            # the goal he attacks
            g = mc.i32(q + 0x78) if mc.u8(q + 0x5b) else 0
            rec.i32(q + 0x48, mc.i32(q + 0x80))
            d = e(r.choice([0x96, 0x78, 0xb4, 300]))
            rec.i32(q + 0x4c, g - d if g else g + d)
        elif k < 0.75 and target:
            # the target's goal, or the target himself
            if r.random() < 0.5:
                gt = mc.i32(target + 0x78) if mc.u8(target + 0x5b) else 0
                rec.i32(q + 0x48, mc.i32(target + 0x80) + r.choice([-1, 1]) * e(300))
                rec.i32(q + 0x4c, gt)
            else:
                rec.i32(q + 0x48, mc.i32(target + 0x48))
                rec.i32(q + 0x4c, mc.i32(target + 0x4c) + r.choice([-1, 1]) * e(300))
        else:
            # the passer at the margin + 100 (the margin is the distance past the line)
            d = r.choice([1, 10, 15, 30, 31, 60])
            rec.i32(passer + 0x48, mc.i32(q + 0x48) + r.choice([-1, 1]) * e(d + 100))
            rec.i32(passer + 0x4c, mc.i32(q + 0x4c))
    if ball and r.random() < 0.3:
        # the landing 50 from the kick (3 x 50 against 0x96)
        rec.i32(ball + 0x58, mc.i32(ball + 0x30) + r.choice([-1, 1]) * e(50))
        rec.i32(ball + 0x5c, mc.i32(ball + 0x34))
    if r.random() < 0.5:
        L.boundary_draws(rec, r, calls[-1], 2)
    return calls


# -- 00910860 formation_point: the first use of its static ---------------------

ROLE_INIT = 0x00eecc24       # the function's first-use flag (bit 0) for its static role record
STUB_RET_ARG = bytes.fromhex('8b442404' 'c3')     # mov eax, [esp + 4]; ret: hand the function back


class FormationInitWorld(L.WorldSnap):
    """A formation_point world whose first-use path can run. That path
    builds the static role record and registers its destructor with the
    CRT (atexit -> msvcr71 __dllonexit or _onexit). In this world only, the
    two import slots point at a stand-in that accepts the registration and
    returns the function, as the DLL does on success; the exit table it
    keeps lives in the DLL's own heap and is not match state. The machine's
    import traps are unchanged, so no other group sees the stand-in."""

    def build(self):
        super().build()
        from pe import PE
        mc = self.mc
        code = mc.alloc(0x10)
        mc.write(code, STUB_RET_ARG)
        for dll, name, iat in PE(oracle_lib.TARGET_EXE).imports():
            if name in ('__dllonexit', '_onexit'):
                mc.w32(iat, code)


def gen_formation_init(rec, r):
    """gen_formation with the static not built yet (the flag's bit 0 clear,
    other bits kept or random) in most cases."""
    calls = L.gen_formation(rec, r)
    if r.random() < 0.8:
        v = rec.mc.u32(ROLE_INIT)
        rec.i32(ROLE_INIT, r.choice([v & ~1, 0, r.getrandbits(32) & ~1]))
    return calls


# -- the position comparators and their flag tests ---------------------------------

# 4.1.0 entry -> 4.1.5 (the four comparators and three +0x882 tests)
CMP410 = {0x0095fa80: 0x0096c1e0, 0x0095fba0: 0x0096c300, 0x0095fcc0: 0x0096c420, 0x0095fe70: 0x0096c5d0}
FLAGS410 = {0x00950bb0: 0x0095cee0, 0x008e9820: 0x008f3ee0, 0x008e97a0: 0x008f3e60}
for _f in CMP410:
    RETURNS[_f] = 'i32'
for _f in FLAGS410:
    RETURNS[_f] = 'i32'
RETURNS[P1M.QSORT] = None

BITS = [1, 2, 4, 6, 8, 0x10, 0x20, 0x30, 0x38, 0x40, 0x80, 0x100, 0x200, 0x400, 0x800, 0x700, 0x600, 0x88, 0x808]


def flags882(r):
    k = r.random()
    if k < 0.1:
        return 0
    if k < 0.2:
        return r.getrandbits(16)
    v = 0
    for _ in range(r.choice([1, 2, 2, 3, 3, 4])):
        v |= r.choice(BITS)
    return v


def set_player(rec, r, p, ids, spread):
    rec.i16(p + 0x882, flags882(r))
    rec.i32(p + 0xc08, r.choice([14, 15, 16, 17, r.randint(0, 30), r.randint(-spread, spread), 0x7fffffff, -0x80000000])
            if r.random() < 0.9 else r.getrandbits(32))
    rec.i32(p + 0xbb0, r.choice([r.randint(0, 30), r.randint(-spread, spread), 0, 0x7fffffff, -0x80000000])
            if r.random() < 0.9 else r.getrandbits(32))
    rec.i32(p + 0xc, r.randint(0, ids - 1) if r.random() < 0.95 else r.getrandbits(32))


def gen_compare(rec, r):
    """One comparator call on two elements (either may hold a null player)."""
    w = rec.w
    a, b = w.array, w.array + 4
    pa, pb = r.sample(w.players, 2)
    ids = r.choice([1, 2, 1000])
    for p in (pa, pb):
        set_player(rec, r, p, ids, r.choice([2, 20, 1000]))
    if r.random() < 0.3:
        # equal ratings: the same fields (the person id decides)
        for f, n in ((0x882, 2), (0xc08, 4), (0xbb0, 4)):
            rec.put(pb + f, rec.mc.read(pa + f, n))
    k = r.random()
    rec.put(a, struct.pack('<I', 0 if k < 0.04 else pa))
    rec.put(b, struct.pack('<I', 0 if 0.04 <= k < 0.08 else pb if r.random() < 0.95 else pa))
    return [(r.choice(list(CMP410)), 0, [a, b])]


def gen_flags(rec, r):
    """The three +0x882 tests with masks around the bits they read."""
    w = rec.w
    p = r.choice(w.players)
    rec.i16(p + 0x882, flags882(r))
    mask = r.choice([0x80, 0x100, 0x200, 0x400, 0x800, 1, 0x10000, 0x10080, r.getrandbits(32), r.getrandbits(16)])
    return [(r.choice(list(FLAGS410)), p, [mask])]


def gen_sort_pos(rec, r):
    """msvcr71 qsort with the four comparators, over players with few
    distinct ratings (many ties) and sometimes the same person ids."""
    w = rec.w
    ids = r.choice([1, 2, 5, 1000])
    spread = r.choice([0, 1, 3, 20])
    for p in w.players:
        set_player(rec, r, p, ids, spread)
        if spread == 0:
            rec.i32(p + 0xc08, r.choice([15, 16]))
            rec.i32(p + 0xbb0, r.choice([0, 1]))
    k = r.random()
    n = (r.randint(0, 2) if k < 0.1 else r.randint(3, 9) if k < 0.35 else r.randint(10, 40) if k < 0.8
         else r.randint(41, 300))
    width = r.choice([4, 4, 4, 8, 12])
    pool = r.sample(w.players, r.randint(1, P1M.POOL))
    data = bytearray()
    for _ in range(n):
        q = 0 if r.random() < 0.05 else r.choice(pool)
        data += struct.pack('<I', q) + bytes(r.randint(0, 255) for _ in range(width - 4))
    if data:
        rec.put(w.array, bytes(data))
    return [(P1M.QSORT, 0, [w.array, n, width, r.choice(list(CMP410.values()))])]


GROUPS = {
    'm4-p3q-take-pair': (L5D.snap(10), gen_take_pair, 0.6),
    'm4-p3q-take-pair-b': (L5D.snap(26), gen_take_pair, 0.6),
    'm4-p3q-take-pair-c': (L5D.snap(14), gen_take_pair, 0.4),
    'm4-p3q-take-edges': (L5D.snap(0), L.with_boundaries(gen_take_edges), 0.5),
    'm4-p3q-take-edges-b': (L5D.snap(12), L.with_boundaries(gen_take_edges), 0.5),
    'm4-p3q-take-edges-c': (L5D.snap(22), L.with_boundaries(gen_take_edges), 0.5),
    'm4-p3q-take-edges-d': (L5D.snap(30), L.with_boundaries(gen_take_edges), 0.5),
    'm4-p3q-offside-edges': (L.snap(0x008cae40, 0), gen_offside_edges, 3.0),
    'm4-p3q-offside-edges-b': (L.snap(0x008cae40, 10), gen_offside_edges, 1.5),
    'm4-p3q-offside-edges-c': (L.snap(0x008cae40, 20), gen_offside_edges, 1.5),
    'm4-p3q-formation-init': (type('FormationInit_0', (FormationInitWorld,), {'FN': 0x00910860, 'K': 0}),
                              gen_formation_init, 0.5),
    'm4-p3q-formation-init-b': (type('FormationInit_15', (FormationInitWorld,), {'FN': 0x00910860, 'K': 15}),
                                gen_formation_init, 0.5),
    'm4-p3q-cmp': (P1M.WorldSort, gen_compare, 4.0),
    'm4-p3q-flags': (P1M.WorldSort, gen_flags, 3.0),
    'm4-p3q-qsort': (P1M.WorldSort, gen_sort_pos, 1.0),
}


def write_real(fns, batches=('4a', '4d')):
    """Replay the archived samples of fns (4.1.5 addresses, i32 returns) in
    the original; file the ones that reproduce as m4-p3q-real-<fn>-<world>.json."""
    import collections
    import glob
    import json
    import check_samples
    from check_samples import Checker, world
    want = {f'{f:08x}' for f in fns}
    ck = Checker()
    stats = collections.defaultdict(lambda: [0, 0, None])
    out = collections.defaultdict(list)
    files = sorted(f for b in batches for f in glob.glob(os.path.join(L.SAMPLES, b, '*.json')))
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
                c['calls'] = [dict(c['calls'][0], ret=oracle_lib.ret_value('i32', c['eax']))]
                out[(fn, doc['world_ref'])].append(c)
            else:
                st[1] += 1
                st[2] = st[2] or f'{os.path.basename(f)}: {why}'
    for (fn, ref), cases in out.items():
        group = f'm4-p3q-real-{fn}-{os.path.basename(ref)[:-5]}'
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
    if argv[:1] == ['samples']:
        # samples <fn415> ...: real samples of these functions -> fixtures
        write_real([int(a, 16) for a in argv[1:]] or list(CMP410.values()) + list(FLAGS410.values()))
    elif argv[:1] == ['cover']:
        # cover <fn415> <size> <group>[,<group>] [n]
        groups = [g for g in argv[3].split(',') if g]
        n = int(argv[4]) if len(argv) > 4 else 500
        cover(int(argv[1], 16), int(argv[2], 0), groups, n)
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
