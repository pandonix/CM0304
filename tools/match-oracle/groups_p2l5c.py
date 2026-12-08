"""P2-L5c fixture groups: 00919f20 (4.1.0 0090eb30) of batch 4a on
cm0304.exe 4.1.5, the point a player heads for while the ball is elsewhere.

Worlds are real match states (call samples of copy/fixtures/match-samples/4a,
as in groups_p2l.py). Cases pick a player, change the fields the function
branches on (instructions, the manager's settings, the match's restart
flags and version, the two lines, the man he marks) and reseed the RANDOM.

  groups_p2l5c.py samples          real samples of the function -> fixtures
  groups_p2l5c.py cover <group>[,<group>] [n]   branch coverage (union)

Functions are named by 4.1.0 address (oracle_lib.A maps them).
"""
import collections
import glob
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p2l as L                                # noqa: E402
from oracle_lib import rand_i32                       # noqa: E402
from groups_p2l import snap, reseed, scripted_draws, MATCH_RANDOM  # noqa: E402

FN415, FN410, SIZE = 0x00919f20, 0x0090eb30, 10783

RETURNS = dict(L.RETURNS)
RETURNS[FN410] = None


def pool_of(w, mc):
    if not hasattr(w, 'pool'):
        pool = list(w.players)
        for t in w.teams:
            pool += [mc.u32(t + 0x4cc + 4 * j) for j in range(mc.u8(t + 0x528))]
        w.pool = [q for q in pool if q] or [w.call['ecx']]
    return w.pool


def gen_target(rec, r, mode=None):
    w, m, mc = rec.w, rec.w.match, rec.mc
    pool = pool_of(w, mc)
    out = reseed(rec, r, MATCH_RANDOM) if r.random() < 0.7 else scripted_draws(rec, r, MATCH_RANDOM, k=24, zero=0.5)
    # the formation point's static is constructed (its first use registers an atexit)
    rec.i32(0x00eecc24, mc.u32(0x00eecc24) | 1)
    p = r.choice(pool) if r.random() < 0.8 else w.call['ecx']
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    mgr = mc.u32(team + 0x444)
    pick = r.choice

    # the match
    rec.i16(m + 6, pick([0xd0, 0xd0, 0xd1, 0xd2, 0xd3, 0xd3, 0xd4, 0xd7, 0xd8, 0xd9, 0xda, 0xdb, 0xe0, 0xe0, 0xe0]))
    f = mc.u32(m + 0x6c8)
    # 0x200 with none of 0x1400: a restart is not pending (008d68c0 with check)
    if r.random() < 0.6:
        f |= 0x200
    if r.random() < 0.6:
        f &= ~0x1400
    for b in [0x20000, 0x20000, 0x8000, 0x2000, 0x4000, 0x10000, 0x400, 0x1000]:
        if r.random() < 0.3:
            f ^= b
    if r.random() < 0.1:
        f = rand_i32(r)
    rec.i32(m + 0x6c8, f)
    rec.i32(m + 0x5ec4, pick([0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15, mc.i32(m + 0x5ec4)]))
    rec.i32(m + 0x42424, pick([0, 0, 1]))
    rec.i32(m + 0x5ec0, pick([0, 0, 1]))
    rec.i32(m + 0x5ebc, pick([team, opp, mc.u32(m + 0x5ebc)]))
    h = pick([0, 0, r.choice(pool)])
    rec.i32(m + 0x423f8, h)
    if h:
        rec.i8(h + 0x8ad, pick([0, 1]))
        rec.i8(h + 0x9c4, pick([0, 0x80, mc.u8(h + 0x9c4)]))
    for k in range(4):
        if r.random() < 0.3:
            rec.i32(m + 0x423e8 + 4 * k, pick([0, r.choice(pool)]))
    for q in pool:
        if r.random() < 0.1:
            rec.i32(q + 0xc6c, pick([0, 0x8000, rand_i32(r)]))
    m68 = mc.u32(m + 0x68)
    if r.random() < 0.5:
        rec.i32(m68 + 8, pick([0, 5, 100, mc.i32(m68 + 8)]))
        rec.i32(m68 + 0x3f20, pick([0, 5, 100, mc.i32(m68 + 0x3f20)]))
        rec.i32(m68 + 4, pick([0, 50, 1000, mc.i32(m68 + 4)]))
    if r.random() < 0.4:
        z = pick([0, r.choice(pool)])
        rec.i32(m + 0x42410, z)
        rec.i32(m + 0x42420, pick([z, z, 0, r.choice(pool)]))
        rec.i32(m + 0x118, pick([0x74, 0x74, 0x73, mc.i32(m + 0x118)]))
        rec.i32(m + 0xb0, pick([mc.i32(m + 0xb0), 0, 60, 2000]))
    rec.i32(m + 0x6d0, r.randint(0, 680))
    rec.i32(m + 0x6d4, pick([r.randint(0, 1050), r.randint(0, 200), r.randint(850, 1050)]))
    rec.i32(m + 0x6e0, r.randint(0, 680))
    rec.i32(m + 0x6e4, pick([r.randint(0, 1050), r.randint(0, 300), r.randint(750, 1050)]))

    # the player
    rec.i8(p + 0x5b, r.randint(0, 1))
    rec.i32(p + 0x48, r.randint(0, 680))
    rec.i32(p + 0x4c, pick([r.randint(0, 1050), r.randint(0, 200), r.randint(850, 1050)]))
    rec.i16(p + 0x50, r.randint(0, 359))
    rec.i32(p + 0x84, pick([r.randint(0, 1050), r.randint(200, 850)]))
    rec.i32(p + 100, pick([r.randint(0, 300), 0, 220, 221, 249, 250, r.randint(0, 99)]))
    f882 = pick([0, 0, 1, 2, 4, 6, 8, 0x10, 0x20, 0x30, 0x38, 0x80, 0x880, 0x808, 0x800,
                 0x102, 0x204, 0x430, 0x40, 0x806, 0x886, 0x86, 0x82, 0x804, 0x508, 0x610, 0x738,
                 0x18, 0x2a, 0x3c, r.randint(0, 0xffff), r.randint(0, 0xffff)])
    if r.random() < 0.5:
        f882 &= ~1
    if r.random() < 0.15:
        f882 |= 1
    rec.i16(p + 0x882, f882)
    rec.i16(p + 0x884, pick([0, 0, 0x20, 0x40, mc.u16(p + 0x884)]))
    rec.i16(p + 0x886, pick([0, 0, 8, 0x10, 0x20, 0x18, 0x28, r.randint(0, 0xffff)]))
    rec.i16(p + 0x888, pick([0, 0, 8, 0x40, 0x20, 0x140, 0x440, 0x60, r.randint(0, 0xffff)]))
    rec.i8(p + 0x9ba, pick([0, 1]))
    rec.i8(p + 0xaa7, pick([0, 0, 1]))
    rec.i8(p + 0xb28, pick([0, 1]))
    rec.i32(p + 0xba4, pick([-10, -9, -9, -8, 0, 5, 10, 15, 90]))
    rec.i32(p + 0xba8, r.randint(0, 50))
    rec.i32(p + 0xbbc, r.randint(0, 50))
    rec.i32(p + 0xc68, pick([0, 1, 2, 4, 0x800000, 0x800002, 0x40000, 0x80000, 0x100000, 0x200000, 0x800000, 0x400000, rand_i32(r)]))
    rec.i32(p + 0xc6c, pick([0, 0x20, 8, 0x28, 0x8000, rand_i32(r)]))
    rec.i32(p + 0xc78, pick([0, 0x10000, 1, 2, 0x10003, rand_i32(r)]))
    aa8 = pick([0, 0, r.choice(pool)])
    rec.i32(p + 0xaa8, aa8)
    if aa8:
        rec.i32(aa8 + 0x3c, r.randint(0, 1050))
        rec.i32(aa8 + 0x4c, r.randint(0, 1050))
    q = pick([0, r.choice(pool), r.choice(pool), p])
    rec.i32(p + 0xac4, q)
    if q and q != p:
        rec.i32(q + 0x38, r.randint(0, 680))
        rec.i32(q + 0x48, pick([r.randint(0, 680), r.randint(0, 120), r.randint(560, 680)]))
        rec.i32(q + 0x4c, pick([r.randint(0, 1050), r.randint(0, 160), r.randint(890, 1050)]))
        rec.i16(q + 0x50, r.randint(0, 359))
        rec.i16(q + 0x882, pick([0, 1, 0x80, 0x800, 0x880, 0x806, 0x86, r.randint(0, 0xffff)]))

    # the teams and the manager
    rec.i8(team + 0x570, pick([0, 0, 0, 1]))
    rec.i32(team + 0x578, pick([r.randint(0, 1050), r.randint(200, 850)]))
    rec.i32(opp + 0x578, pick([r.randint(0, 1050), r.randint(200, 850)]))
    rec.i32(team + 0x52c, pick([mc.u32(team + 0x52c), mc.u32(team + 0x52c), p]))
    kp = mc.u32(opp + 0x530)
    if kp:
        rec.i32(kp + 0x4c, pick([r.randint(0, 1050), r.randint(0, 100), r.randint(950, 1050)]))
    rec.i8(mgr + 0x878, pick([0, 1, 2, 3]))
    rec.i8(mgr + 0x880, pick([0, 0, 1]))
    rec.i8(mgr + 0x890, pick([0, 0, 0, 1]))
    rec.i32(mgr + 0x884, pick([0, 1, 4, 5, 9, 9, 10, 20, r.randint(0, 25)]))
    rec.i32(mgr + 0x8c4, r.randint(0, 10))
    rec.i32(mgr + 0x8c8, r.randint(0, 10))
    if r.random() < 0.4:
        rec.i8(team + 4, r.randint(0, 4))
        rec.i8(mc.u32(team + 0x28) + 4, r.randint(0, 4))

    # the ball and the arguments
    g = mc.i32(p + 0x78) if mc.u8(p + 0x5b) else 0
    bx = pick([r.randint(0, 680), r.randint(0, 199), r.randint(481, 680), mc.i32(p + 0x80) + r.randint(-250, 250)])
    by = pick([r.randint(0, 1050), r.randint(0, 460), r.randint(590, 1050), g + r.randint(-200, 200),
               r.randint(0, 30), r.randint(1020, 1050)])
    if r.random() < 0.15:
        rec.i32(mc.u32(m + 0x78) + 0xa0, r.randint(0, 100))
    k = r.random()
    if k < 0.05:
        rec.i32(p + 0x7c, r.randint(0, 120))                    # a narrow pitch: x beyond the touchline
    elif k < 0.08:
        rec.i32(p + 0x80, r.randint(-900, -100))                # a goal centre off the pitch: x below 0
    elif k < 0.13:
        rec.i32(m + 0xa0da0, pick([0, 1, 2]))                   # no goal depth
    elif k < 0.25:
        rec.i8(m + 8, 1)                                        # minutes left from +0x6b8 - +0x6b4
        rec.i32(m + 0x6b4, 0)
        rec.i32(m + 0x6b8, r.randint(0, 90))
    cells = w.cells
    ox, oy = pick([(cells, cells + 4), (cells + 0x10, cells + 0x14), (p + 0x98c, p + 0x990)])
    rec.i32(ox, pick([r.randint(0, 680), mc.i32(ox)]))
    rec.i32(oy, pick([r.randint(0, 1050), mc.i32(oy)]))
    kick = pick([0, 0, 1, 1, 0x100]) if mode is None else mode
    own = pick([0, 0, 1, 0x100])
    return out + [(FN410, p, [bx, by, ox, oy, kick, own])]


GROUPS = {
    'm4-p2l5c-target': (snap(FN415, 0), gen_target, 3.0),
    'm4-p2l5c-target-b': (snap(FN415, 13), gen_target, 1.5),
    'm4-p2l5c-target-c': (snap(FN415, 27), gen_target, 1.5),
    'm4-p2l5c-target-k0': (snap(FN415, 6), lambda rec, r: gen_target(rec, r, 0), 1.5),
    'm4-p2l5c-target-k1': (snap(FN415, 33), lambda rec, r: gen_target(rec, r, 1), 1.5),
}


# -- the half-line pull (+0x38 instructions) and the marking pull (|x - bx| < 200)

HALF_AT = {0: 0x0091a72e, 1: 0x0091a6fa}       # eax = (line + by) / 2, edx = y, by +0x5b
MARK_AT = 0x0091a8cb                            # eax = x - bx


def probe(rec, call, at):
    """Run the call in the original without recording it; return the
    registers (eax, edx) the first time it reaches `at` (None if never),
    then put memory back to the case's writes."""
    from unicorn import UC_HOOK_CODE
    from unicorn.x86_const import UC_X86_REG_EAX, UC_X86_REG_EDX
    mc = rec.mc
    got = []

    def hook(uc, addr, size, _):
        if not got:
            got.append((uc.reg_read(UC_X86_REG_EAX), uc.reg_read(UC_X86_REG_EDX)))
    h = mc.uc.hook_add(UC_HOOK_CODE, hook, begin=at, end=at)
    fn, ecx, args = call
    try:
        mc.call(fn, args, ecx=ecx)
    except oracle_lib.OracleError:
        pass
    finally:
        mc.uc.hook_del(h)
    for page in rec.dirty:
        mc.write(page << 12, bytes(rec.reference(page)))
    for a, hx in rec.writes:
        mc.write(a, bytes.fromhex(hx))
    mc.brk = rec.w.end
    mc.sizes = dict(rec.w.sizes)
    if not got:
        return None
    s32 = lambda v: v - (1 << 32) if v & 0x80000000 else v
    return tuple(s32(v) for v in got[0])


def settle(rec, r):
    """No restart pending (008d68c0 with check returns 0)."""
    m, mc = rec.w.match, rec.mc
    f = (mc.u32(m + 0x6c8) | 0x200) & ~(0x1400 | 0x2000 | 0x4000 | 0x8000 | 0x10000)
    rec.i32(m + 0x6c8, f)
    rec.i32(m + 0x5ec4, 0)
    rec.i32(m + 0x42424, 0)
    rec.i32(m + 0x423f8, 0)
    return f


EDGES = [-1, 0, 1, 149, 150, 151, -149, -150, -151]


def gen_pull(rec, r):
    w, m, mc = rec.w, rec.w.match, rec.mc
    calls = gen_target(rec, r, mode=r.choice([1, 1, 0x100]))
    fn, p, args = calls[-1]
    team = mc.u32(p + 0x6c)
    if r.random() < 0.5:
        # the half-line pull: not free, +0x38 with a line bit, a partner
        f = settle(rec, r)
        rec.i16(p + 0x882, r.choice([0x121, 0x111, 0x109, 0x139, 0x221, 0x421]))
        rec.i32(p + 0xc6c, r.choice([0, 0, 8, 0x8000]))
        q = mc.u32(p + 0xac4)
        if q == 0 or q == p:
            q = r.choice([x for x in pool_of(w, mc) if x != p])
            rec.i32(p + 0xac4, q)
        flip = mc.u8(p + 0x5b)
        t = r.choice(EDGES + [r.randint(-160, 160), r.randint(-300, 300)])
        by = args[1]
        for _ in range(6):
            got = probe(rec, calls[-1], HALF_AT[flip])
            if got is None:
                break
            half, y = got
            want = y + 150 + t if not flip else y - 150 - t
            if half == want:
                break
            line = mc.i32(team + 0x578) + 2 * (want - half)
            rec.i32(team + 0x578, line)
            if r.random() < 0.3:
                # odd sums: the halving truncates
                rec.i32(team + 0x578, line + r.choice([-1, 1]))
    else:
        # the marking pull: +0x882 bits 6 without a line bit, 0x20000 and
        # queryDA0 by the flag, the manager's tests off
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x20000 | 0x4000)
        rec.i16(p + 0x882, r.choice([0x7, 0x3, 0x5, 0x87, 0x807]))
        mgr = mc.u32(team + 0x444)
        rec.i8(mgr + 0x880, 0)
        v = r.randint(0, 10)
        rec.i32(mgr + 0x8c4, v)
        rec.i32(mgr + 0x8c8, v + r.randint(0, 3))
        # by within 450 of the far end (high y when the team kicks towards y = 0)
        own = mc.u32(m + 0x5ebc) == team
        by = mc.i32(p + 0x78) - r.randint(1, 440) if own else r.randint(0, 440)
        args[1] = by
        t = r.choice([199, 200, 201, -199, -200, -201, r.randint(-260, 260)])
        for _ in range(6):
            got = probe(rec, calls[-1], MARK_AT)
            if got is None:
                break
            d = got[0]
            if d == t:
                break
            args[0] = args[0] + (d - t)
    return calls


def extras(rec, r, p):
    """Values on the line for a few single tests (one of them, or none)."""
    m, mc = rec.w.match, rec.mc
    team = mc.u32(p + 0x6c)
    mgr = mc.u32(team + 0x444)
    free = lambda: rec.i16(p + 0x882, mc.u16(p + 0x882) & ~1)
    k = r.random()
    if k < 0.15:
        # the early test of a free player: +4 of the list behind +0x68 against +0xb0 - 8
        free()
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) & ~0x8000)
        rec.i32(m + 0x5ec4, 0)
        rec.i32(m + 0x423f8, 0)
        rec.i32(p + 0xac4, 0)
        m68 = mc.u32(m + 0x68)
        rec.i32(m68 + 0x3f20, 0)
        rec.i32(m68 + 8, 5)
        z = r.choice(pool_of(rec.w, mc))
        rec.i32(m + 0x42410, z)
        rec.i32(m + 0x42420, z)
        rec.i32(m + 0x118, 0x74)
        rec.i32(m68 + 4, mc.i32(m + 0xb0) - 8 + r.choice([-1, 0, 0, 1]))
    elif k < 0.35:
        # |line - y| < 100 on the line, for a free player
        free()
        rec.i8(p + 0x9ba, 1)
        rec.i32(team + 0x578, mc.i32(p + 0x4c) + r.choice([-101, -100, -99, 99, 100, 101]))
    elif k < 0.5:
        # a closing-down distance of 6 (the "< 6" tests)
        free()
        rec.i32(mgr + 0x884, r.choice([5, 6, 6, 7]))
        rec.i32(p + 0xc68, 0x800000)
        rec.i8(mgr + 0x880, 0)


def gen_edges(rec, r):
    calls = gen_target(rec, r)
    extras(rec, r, calls[-1][1])
    return calls


GROUPS.update({
    'm4-p2l5c-pull': (snap(FN415, 0), gen_pull, 0.5),
    'm4-p2l5c-pull-b': (snap(FN415, 20), gen_pull, 0.5),
    'm4-p2l5c-edges': (snap(FN415, 13), L.with_boundaries(gen_edges), 1.0),
})


# -- real call samples -> fixtures ----------------------------------------------

def write_real():
    """Replay the 4a samples of the function in the original; file the ones
    that reproduce as m4-p2l5c-real-<world>.json."""
    import check_samples
    from check_samples import Checker, world
    want = f'{FN415:08x}'
    ck = Checker()
    ok = bad = 0
    first = None
    out = collections.defaultdict(list)
    for f in sorted(glob.glob(os.path.join(L.SAMPLES, '4a', '*.json'))):
        doc = json.load(open(f))
        cases = [c for c in doc['cases'] if c['calls'][0]['fn'] == want]
        if not cases:
            continue
        w = world(doc['world_ref'])
        for c in cases:
            try:
                why = ck.run(w, c, doc['world_ref'])
            except check_samples.OracleError as e:
                why = str(e)[:100]
            if why is None:
                ok += 1
                c = dict(c)
                c['calls'] = [dict(c['calls'][0], ret=None)]
                out[doc['world_ref']].append(c)
            else:
                bad += 1
                first = first or f'{os.path.basename(f)}: {why}'
    for ref, cases in out.items():
        group = f'm4-p2l5c-real-{os.path.basename(ref)[:-5]}'
        doc = {'format': 2, 'exe': '4.1.5', 'group': group, 'world_ref': f'match-samples/{ref}', 'cases': cases}
        with open(os.path.join(oracle_lib.OUT, group + '.json'), 'w') as fh:
            json.dump(doc, fh, separators=(',', ':'))
    print(f'{want}: {ok} reproduce, {bad} do not' + (f' (first: {first})' if first else ''))


def cover(groups, n):
    """Conditional-branch coverage of the function over the groups (n cases
    each, the generators' own seeds), as a union."""
    import random
    from unicorn import UC_HOOK_CODE
    from oracle_lib import Recorder, TargetMachine
    jumps = L.branches(FN415, SIZE)
    seen = set()
    for group in groups:
        world_cls, gen, _ = GROUPS[group]
        mc = TargetMachine()
        r = random.Random(f'1:{group}')
        w = world_cls(mc, r)
        rec = Recorder(w, RETURNS)
        state = {'prev': None}

        def hook(uc, addr, size, _):
            pr = state['prev']
            if pr in jumps:
                seen.add((pr, addr))
            state['prev'] = addr
        mc.uc.hook_add(UC_HOOK_CODE, hook, begin=FN415, end=FN415 + SIZE)
        faults = 0
        for _ in range(n):
            case, err = rec.run(gen(rec, r))
            faults += case is None
        print(f'{group}: {n} cases, {faults} faults')
    total = 2 * len(jumps)
    hit = sum(1 for a, (t, ft) in jumps.items() for d in (t, ft) if (a, d) in seen)
    missing = [f'{a:08x}{"T" if d == t else "F"}' for a, (t, ft) in sorted(jumps.items())
               for d in (t, ft) if (a, d) not in seen]
    print(f'{FN415:08x}: branch directions {hit}/{total}')
    if missing:
        print('  not taken:', ' '.join(missing))


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['samples']:
        write_real()
    elif argv[:1] == ['cover']:
        groups = [g for g in argv[1].split(',') if g]
        n = int(argv[2]) if len(argv) > 2 else 2000
        cover(groups, n)
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])

