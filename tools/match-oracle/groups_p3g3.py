"""P3-G3 fixture groups: the case blocks of the 4c root 00928d20 (the switch
on the restart kind MATCH+0x5ec4), ported to src/core/restart-kinds.js, on
cm0304.exe 4.1.5. Builds on groups_p3g2.py (the prologue, the tail, kinds
5 / 6 / 15 and the probe hook).

Each case runs the whole function for one restart kind: the prologue goes
on to the switch (bit 0 of +0x882 clear), the kind's block runs and ends
in the common tail. The generators set the order bits of +0xc70 / +0xc74
each block branches on, the men and figures behind them, and put values
on the thresholds the blocks compare against.

  groups_p3g3.py cover <gens> [n] [blocks]   branch coverage of 00928d20 per
        block over the generators' groups (k19, ...; n cases per group),
        the blocks named (K1,K9,tail, ...) or all
"""
import collections
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p2l as L                                # noqa: E402
import groups_p3g2 as G2                              # noqa: E402

RETURNS = G2.RETURNS
ROOT415 = 0x00928d20
SIZE = 0x932208 - ROOT415
# the case blocks (4.1.5), for coverage by block
BLOCKS = [(0x00928d20, 'B0'), (0x00929155, 'K1'), (0x00929bc1, 'K2'), (0x0092ae0a, 'K3'),
          (0x0092c91a, 'K4'), (0x0092e4dd, 'K6'), (0x0092e543, 'K5'), (0x0092e5fe, 'K7'),
          (0x0092f1ff, 'K8'), (0x0092facb, 'K9'), (0x00930644, 'K12'), (0x00930e58, 'K11'),
          (0x00931422, 'K13'), (0x009317ea, 'K14'), (0x00931d2e, 'K15'), (0x00931d51, 'tail')]


def block_of(a):
    name = None
    for start, n in BLOCKS:
        if a >= start:
            name = n
    return name


def pick(r, pool, p=0.35):
    """Mostly one bit of pool; sometimes none, sometimes two."""
    v = r.choice(pool) if r.random() < 0.85 else 0
    if r.random() < p:
        v |= r.choice(pool)
    return v


def setup(rec, r):
    """The common setup (gen_root_tail): the spot, p near it at the test
    distances, the period, the draws; then the fields every block reads."""
    calls = G2.gen_root_tail(rec, r)
    w, mc = rec.w, rec.mc
    m = w.match
    p = calls[-1][1]
    team = mc.u32(p + 0x6c)
    mates = [q for q in w.players if mc.u32(q + 0x6c) == team and q != p]
    opp = [q for q in w.players if mc.u32(q + 0x6c) != team]
    return calls, w, mc, m, p, team, mates, opp


def set_men(rec, r, w, mc, m, p, team, mates, opp):
    """The men the blocks look at: the taker link (+0x890 / +0x894), the
    watched man (+0xac4) and the figures 00904d70 reads (+0xb00..+0xb0c)
    against the team's +0x57c, the man picked up (+0xaac, his +0x24 against
    the period start, +0xac0), +0xafc, MATCH+0x42428, +0x8f4."""
    for q in [p] + mates[:3]:
        for o in (0xb00, 0xb04, 0xb08, 0xb0c):
            if r.random() < 0.6:
                rec.i32(q + o, r.choice([0, 1, 1, 2, 2, 3, -1]))
    rec.i32(team + 0x57c, r.choice([0, 1, 1, 2, 2, 3, -1]))
    rec.i32(p + 0x890, r.choice(mates + [0, 0, 0]) if mates else 0)
    rec.i32(p + 0x894, r.choice([0, 0, p] + mates[:1]))
    rec.i32(p + 0xac4, r.choice(mates + opp[:2] + [0, 0]))
    aac = r.choice(opp + [0, 0])
    rec.i32(p + 0xaac, aac)
    if aac:
        per = mc.u32(m + 0x78)
        if per and r.random() < 0.5:
            rec.i32(aac + 0x24, mc.i32(per + 0xa0) + r.choice([-1, 0, 1, -100, 100]))
        if r.random() < 0.3:
            rec.i32(aac + 0xac0, r.choice([0, 1]))
    for q in opp:
        if r.random() < 0.15:
            rec.i32(q + 0xac0, r.choice([0, 1]))
    rec.i32(p + 0xafc, r.choice([-2, -1, 0, 1, 2, 3, 4, 5, 7, 0x10001, -3]))
    rec.i32(m + 0x42428, r.choice([0, 0, p] + opp[:1]))
    rec.i32(p + 0x8f4, r.choice([0x4b5, 0x4b5, 0x4b6, 0x4b6, mc.i32(p + 0x8f4), 0x1c4]))
    per = mc.u32(m + 0x78)
    if per and r.random() < 0.5:
        rec.i32(per + 0xa0, mc.i32(m + 0xb0) - r.choice([15, 16, 17, 0, 50, 500]))
    # p's line and his target point
    L_ = mc.i32(p + 0x78)
    if r.random() < 0.5:
        rec.i32(p + 0x84, r.choice([r.randint(0, L_), 30, L_ - 30, L_ // 2]))
    if r.random() < 0.3:
        rec.i32(p + 0x48, mc.i32(m + 0x6e0) + r.choice([-1, 0, 1]))
    rec.i8(p + 0x5b, r.choice([0, 1]))


def gen_k19(rec, r):
    """Kinds 1 / 10 (K1, 00929155) and 9 (K9, 0092facb), which share most
    of their code: with +0xaa7 the orders of +0xc70 bits 25-31 and +0xc74
    bits 0-3, else bits 4, 16-23 of +0xc70 (the man marking, the wall
    place, the zone test of 008cdcc0's table)."""
    calls, w, mc, m, p, team, mates, opp = setup(rec, r)
    rec.i32(m + 0x5ec4, r.choice([1, 10, 9, 9]))
    own = r.random() < 0.5
    rec.i8(p + 0xaa7, 1 if own else 0)
    if own:
        c70 = pick(r, [0x8000000, 0x2000000, 0x4000000, 0x6000000, 0x10000000, 0x20000000,
                       0x40000000, 0x80000000, 0, 0])
        c74 = pick(r, [1, 2, 4, 8, 0, 0])
    else:
        c70 = pick(r, [0x10, 0x10, 0x80000, 0x100000, 0x10000, 0x40000, 0x200000, 0x400000,
                       0x800000, 0x20000, 0x20000, 0])
        c74 = r.getrandbits(32)
    rec.i32(p + 0xc70, c70)
    rec.i32(p + 0xc74, c74)
    set_men(rec, r, w, mc, m, p, team, mates, opp)
    if r.random() < 0.4:
        # the zone test: p's zone byte of MATCH+0x748 around 2
        rec.i8(p + 0x8aa, r.randint(0, 3))
        rec.i8(p + 0x8ab, r.randint(0, 5))
        z = (mc.i8(p + 0x8aa) * 18 + mc.i8(p + 0x8ab)) * 0x68 + mc.i8(p + 0x74)
        rec.i8(m + 0x748 + z, r.choice([0, 1, 2, 3]))
    if r.random() < 0.3:
        rec.i16(p + 0x882, mc.u16(p + 0x882) & ~1 | r.choice([0x40, 0x140, 0x100, 0]))
    return calls


def gen_k7812(rec, r):
    """Kinds 7 (K7, 0092e5fe), 8 (K8, 0092f1ff) and 12 (K12, 00930644),
    which share their endings: with +0xaa7 the orders of +0xc70 bits 8-14
    (the coin draws on +0xc4c / +0xc50, the walk away from the spot), else
    bits 2-6 (bit 3 turning into bit 2 by the manager's count +0x8b8, the
    nudged heading, the zone order 0x642, the wall place for 0x645 / 0x646)."""
    calls, w, mc, m, p, team, mates, opp = setup(rec, r)
    rec.i32(m + 0x5ec4, r.choice([7, 8, 12]))
    own = r.random() < 0.5
    rec.i8(p + 0xaa7, 1 if own else 0)
    if own:
        c70 = pick(r, [0x800, 0x1000, 0x2000, 0x4000, 0x100, 0x200, 0x300, 0x400, 0, 0])
    else:
        c70 = pick(r, [0x20, 0x40, 0x10, 0x10, 4, 8, 8, 0, 0])
    rec.i32(p + 0xc70, c70)
    rec.i32(p + 0xc74, r.getrandbits(32) if r.random() < 0.5 else 0)
    set_men(rec, r, w, mc, m, p, team, mates, opp)
    rec.i32(p + 0x8f4, r.choice([0x642, 0x642, 0x645, 0x646, mc.i32(p + 0x8f4)]))
    rec.i32(p + 0x64, r.choice([99, 100, 101, mc.i32(p + 0x64)]))
    rec.i32(p + 0xafc, r.choice([0, 1, 2, 3, 4, -1, 1, 2]))
    for o in (0xc4c, 0xc50):
        rec.i32(p + o, r.choice([0, 1, 5, 50, 100]))
    g = mc.u32(team + 0x444)
    if g:
        rec.i32(g + 0x8b8, r.choice([0, 1, 2, 3]))
    rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~1 & ~0x766) | r.choice([0, 0x40, 0x140, 0x100, 2, 4, 6, 0x20, 0x146]))
    if r.random() < 0.3:
        rec.i8(p + 0x884, r.choice([0, 0x20, 0x40]))
    if r.random() < 0.4:
        rec.i8(p + 0x8aa, r.randint(0, 3))
        rec.i8(p + 0x8ab, r.randint(0, 5))
        z = (mc.i8(p + 0x8aa) * 18 + mc.i8(p + 0x8ab)) * 0x68 + mc.i8(p + 0x74)
        rec.i8(m + 0x748 + z, r.choice([0, 1, 2, 3]))
    return calls


def gen_k111314(rec, r):
    """Kinds 11 (K11, 00930e58), 13 (K13, 00931422) and 14 (K14, 009317ea):
    the second point, the watched man's partnership (kind 11 with
    +0xaa7), the man p marks (+0xaa8, the score margin of the manager's
    +0x8cc), the wall place and the opponents' set-piece men +0x538 /
    +0x53c (008cd5a0 around 20, +0x64 around 200)."""
    calls, w, mc, m, p, team, mates, opp = setup(rec, r)
    rec.i32(m + 0x5ec4, r.choice([11, 13, 14]))
    rec.i8(p + 0xaa7, r.choice([0, 0, 1]))
    set_men(rec, r, w, mc, m, p, team, mates, opp)
    rec.i32(p + 0x8f4, r.choice([0x645, 0x646, mc.i32(p + 0x8f4), mc.i32(p + 0x8f4), 0x642]))
    rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~1 & ~0x766) | r.choice([0, 0x40, 0x140, 0x100, 2, 4, 6, 0x20, 0x146, 0x700]))
    rec.i32(p + 0xaa8, r.choice(opp + [0, 0]))
    q = mc.u32(p + 0xaa8)
    if q and r.random() < 0.5:
        rec.i8(q + 0x8a6, r.choice([0, 1, 1]))
        rec.i16(q + 0x882, mc.u16(q + 0x882) & ~6 | r.choice([0, 0, 2]))
    w_ = mc.u32(p + 0xac4)
    if w_ and r.random() < 0.5:
        rec.i32(w_ + 0x894, r.choice([0, 0, p]))
        rec.i16(w_ + 0x882, mc.u16(w_ + 0x882) & ~6 | r.choice([0, 2, 4, 6]))
    o = mc.u32(p + 0x70)
    for off in (0x538, 0x53c):
        rec.i32(o + off, r.choice(opp + [0]))
        k = mc.u32(o + off)
        if k:
            rec.i8(k + 0x9ba, r.choice([0, 0, 1]))
            rec.i32(k + 0x64, r.choice([199, 200, 150, 250, mc.i32(k + 0x64)]))
            rec.i32(k + 0x8b0, r.choice([0, 10, 19, 20, 50]))
    rec.i32(m + 0x42424, r.choice([0, 0] + opp[:2]))
    t = mc.u32(m + 0x42424)
    if t:
        rec.i32(t + 0x64, r.choice([29, 30, 100]))
    rec.i32(p + 0xb90, r.choice([0, 0, 1, 5, 10]))
    rec.i16(m + 6, r.choice([0xd0, 0xd1, 0xdc, mc.u16(m + 6)]))
    g = mc.u32(team + 0x444)
    if g:
        rec.i32(g + 0x8cc, r.choice([-2, -1, 0, 1, 2]))
    if r.random() < 0.4:
        rec.i8(team + 0x4ac, 0)
        rec.i8(team + 4, r.randint(0, 3))
        rec.i8(o + 0x4ac, 0)
        rec.i8(o + 4, r.randint(0, 3))
    return calls


GEN = {'k19': gen_k19, 'k7812': gen_k7812, 'k111314': gen_k111314}
GROUPS = {}
for _b, _gen in GEN.items():
    for _k in (0, 5):
        GROUPS[f'm4-p3g3-00928d20-{_b}-{_k}'] = (G2.snap_any(0x00926620, _k), _gen, 1.0)


# -- branch coverage by block -------------------------------------------------------

def cover(groups, n, show=None):
    import random
    from unicorn import UC_HOOK_CODE
    from oracle_lib import Recorder, TargetMachine
    jumps = L.branches(ROOT415, SIZE)
    seen = set()
    for group in groups:
        world_cls, gen, _ = GROUPS[group]
        mc = TargetMachine()
        r = random.Random(f'1:{group}')
        w = world_cls(mc, r)
        rec = Recorder(w, G2.RETURNS)
        state = {'prev': None}

        def hook(uc, addr, sz, _):
            p = state['prev']
            if p in jumps:
                seen.add((p, addr))
            state['prev'] = addr
        mc.uc.hook_add(UC_HOOK_CODE, hook, begin=ROOT415, end=ROOT415 + SIZE)
        faults = 0
        for _ in range(n):
            case, err = rec.run(gen(rec, r))
            faults += case is None
        print(f'{group}: {n} cases, {faults} faults')
    per = collections.defaultdict(lambda: [0, 0, []])
    for a, (t, ft) in sorted(jumps.items()):
        b = per[block_of(a)]
        for d, tag in ((t, 'T'), (ft, 'F')):
            b[1] += 1
            if (a, d) in seen:
                b[0] += 1
            else:
                b[2].append(f'{a:08x}{tag}')
    for name in [n_ for _, n_ in BLOCKS]:
        hit, total, miss = per[name]
        if show is None or name in show:
            print(f'{name}: {hit}/{total}' + (f'  not taken: {" ".join(miss)}' if miss else ''))


def main(argv):
    oracle_lib.set_target('4.1.5')
    G2.fix_map()
    if argv[:1] == ['cover']:
        kinds = argv[1].split(',')
        n = int(argv[2]) if len(argv) > 2 else 500
        groups = [g for g in GROUPS if any(g.startswith(f'm4-p3g3-00928d20-{k}-') for k in kinds)]
        cover(groups, n, argv[3].split(',') if len(argv) > 3 else None)
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
