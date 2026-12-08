"""P3-E3 fixture groups, on cm0304.exe 4.1.5 (batch-p3.tsv, stream E, after
P3-E, P3-E2 and P3-H).

  * m4-p3e3-giveback: STRINGs constructed until the small-text pool runs
    out and moves its oldest texts into the block pools (small blocks, so
    full blocks also empty into the next pool), then destroyed in any
    order, moved ones included: the release path through a block's give
    back (009c62c0) and the heap pool's.

Worlds are groups_p3h.SnapH (groups_p3e.Snap4d plus a scratch block).

  groups_p3e3.py cover <fn415>[,...] <group>[,...] [n]   branch coverage
"""
import collections
import glob
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p2l as L                                # noqa: E402
import groups_p3e as E                                # noqa: E402
import groups_p3h as H                                # noqa: E402

SAMPLES = L.SAMPLES
CTOR, DTOR = 0x0097cd70, 0x0097acb0

# 4.1.5 -> 4.1.0 of this stream's functions (batch-p3.tsv a410)
P3E3 = {0x0096cb00: 0x009603a0, 0x0096af40: 0x0095e8e0}
_KIND = {0x0096cb00: None, 0x0096af40: None}
RETURNS = H.RETURNS
for _f, _k in _KIND.items():
    RETURNS[P3E3[_f]] = _k


def F(fn415):
    if fn415 in P3E3:
        return P3E3[fn415]
    return H.F(fn415)


def small_text(r):
    k = r.random()
    if k < 0.08:
        return 0
    if k < 0.2:
        return H.edge(r, 0x7ff)                       # 0x7fe .. 0x800: the small pool's edge
    if k < 0.75:
        return r.randint(1, 40)
    return r.randint(41, 0x7fe)


def gen_giveback(rec, r):
    """Construct and destroy; moved texts are destroyed too."""
    mc, w = rec.mc, rec.w
    sc = H.Scratch(rec)
    if r.random() < 0.85:
        H.tune_blocks(rec, r)
    if r.random() < 0.3:
        # the first overflow pool's current block nearly full already
        p3 = H.pool(mc, 3)
        b = mc.u32(p3 + 0x10)
        if b and mc.u32(b) == H.VT_BLOCK:
            rec.i32(b + 0x28, mc.u32(b + 0x24) - 2 * r.choice([0, 1, 2, 0x10, 0x400, 0x7ff]))
    calls, alive = [], []
    ops = r.randint(4, 24)
    for i in range(ops):
        if alive and r.random() < (0.3 if i < ops // 2 else 0.5):
            s = alive.pop(r.randrange(len(alive)))
            calls.append((F(DTOR), s, []))
            continue
        s = sc.string()
        rec.put(s, bytes(r.getrandbits(8) for _ in range(12)))
        if r.random() < 0.06:
            text = r.choice(w.exe_texts)
        else:
            text = sc.chars(r, small_text(r) if r.random() < 0.93 else r.randint(0x801, 0x900))
        calls.append((F(CTOR), s, [text]))
        alive.append(s)
    r.shuffle(alive)
    keep = r.choice([0, 0, 0, 1, len(alive) // 2])
    for s in alive[keep:]:
        calls.append((F(DTOR), s, []))
    return calls


# -- 0096cb00: the manager's instructions ------------------------------------------------

CODES = [0x1c3, 0x21d, 0xeb, 0xf4, 0xfd, 0x145, 0x14e, 0xd5d, 0x1087, 0x10e1, 0xa15f, 0xec, 0x1c2, 0x1c4,
         0x21c, 0x1088, 0x10e0, 0]
KICK_POS = [0x210, 0x208, 0x220, 0x88, 0x90, 0xa0, 0x108, 0x110, 0x120, 0x408, 0x410, 0x420, 0x808, 0x810,
            0x820, 0x84, 0x204, 0x840, 0x240, 0x1, 0x201, 0x0, 0x8, 0x1008, 0x10, 0x1010]


def player_flags(r):
    k = r.random()
    if k < 0.45:
        return r.choice(KICK_POS)
    if k < 0.8:
        return E.pos_flags(r)
    if k < 0.9:
        return r.choice(E.POS_LINE) | r.choice(E.POS_SIDE) | r.choice([0x880, 0x700, 0x30, 0x60, 0x38, 6])
    return r.getrandbits(16)


def set_player(rec, r, g, p, focus):
    mc, pick = rec.mc, r.choice
    if r.random() < 0.85:
        rec.i16(p + 0x882, player_flags(r))
    if r.random() < 0.6:
        rec.i16(p + 0x884, pick([mc.u16(p + 0x882), player_flags(r), 0x80, 0x880, 0x800, 0x20, 0x60, 0x40,
                                 0x120, r.getrandbits(16)]))
    if r.random() < 0.08:
        rec.i8(p + 0x8a6, pick([0, 2, 4, 8]))
    for f in (0xbec, 0xbbc, 0xba8, 0xba0, 0xb8c, 0xbdc, 0xba4, 0xb94, 0xbc4, 0xbb0, 0x348, 0x350, 0xc0c,
              0xbc0, 0xbe8, 0xbd0, 0xc04, 0xbf0, 0xc08):
        if r.random() < focus:
            rec.i32(p + f, pick([r.randint(0, 20), r.randint(0, 100), r.randint(-20, 120), 0, 1, 10, 50, 99, 100, -40]))
    if r.random() < focus:
        b8 = mc.i32(p + 0xb8)
        rec.i32(p + 0xb4, b8 + pick([0xcb736, 0xcb735, 0xd59f8, 0xd59f7, r.randint(0, 0x100000)]))
    if r.random() < focus:
        for i in range(0x30, 0x40, 4):
            pass
        rec.put(p + 0x7bc, bytes(pick([r.randint(1, 20), 10, 15, 16]) & 0xff for _ in range(12)))
    if r.random() < 0.2:
        rec.i8(p + 0x831, pick([0, 1, 5, 10, 11, 12, r.randint(0, 255)]))
    if r.random() < 0.3:
        rec.i32(p + 0xc68, r.getrandbits(32))
        rec.i32(p + 0xc6c, r.getrandbits(32))


def gen_instruct(rec, r):
    w, mc, pick = rec.w, rec.mc, r.choice
    g = w.call['ecx'] if r.random() < 0.7 else pick([x for x in w.managers if x])
    match, team, opp = mc.u32(g + 0x68), mc.u32(g + 0x6c), mc.u32(g + 0x70)
    om = mc.u32(opp + 0x444)
    rec.i8(match + 8, 0 if r.random() < 0.97 else 1)
    if r.random() < 0.6:
        rec.i16(match + 6, pick([0xc9, 0xca, 0xd5, 0xd6, 0xdb, 0xdc, 0xdd, 0xe0, 0xe0]))
    if r.random() < 0.5:
        rec.i32(g + 0x878, (mc.u32(g + 0x878) & ~3) | pick([0, 0, 0, 1, 2, 3]))
    for o, vals in ((0x880, [0, 0, 1]), (0x890, [0, 0, 1]), (0x7c3, [10, 11, 0x11, 0x12, 0x13, 0x14, 5, 20]),
                    (0x7c4, [1, 5, 10, 11, 19, 20, 0x13]), (0x7c6, [5, 0xf, 0x10, 14, 15, 20]),
                    (0x7bc, [0xf, 0x10, 5, 20]), (0x7bf, [1, 8, 9, 10, 15, 16, 19, 20]), (0x74, [0, 1])):
        if r.random() < 0.5:
            rec.i8(g + o, pick(vals))
    for o, vals in ((0x884, [0, 1, 7, 8, 9, 10, 14, 15, 19, 20, 0x13, 0x14, 30]), (0x894, [0, 5, 10, 15, -5]),
                    (0x898, [0, 1, 5, -2]), (0x8cc, [0, 1, 2, 4, 5, -1]), (0xd5c, [0, 50, -50, 200]),
                    (0xd2c, CODES)):
        if r.random() < 0.5:
            rec.i32(g + o, pick(vals))
    if r.random() < 0.5:
        rec.put(g + 0xcaa, (pick([0, 1, 2, 4, 3, 5, 6, 7, 8]) | (r.getrandbits(29) << 3 if r.random() < 0.1 else 0)
                            ).to_bytes(4, 'little'))
    if r.random() < 0.4:
        rec.i32(om + 0x884, pick([0, 5, 10, 15, 20, mc.i32(g + 0x884) + pick([-1, 0, 1, 14, 15, 28, 29])]))
        rec.i32(om + 0xd60, pick([0, 45, 50, -50, mc.i32(g + 0xd5c) + pick([-46, -45, 45, 50, 0])]))
    if r.random() < 0.4:
        rec.i32(match + 0x44, pick([3, 3, 1, 0]))
        rec.i8(match + 0x94, pick([0, 1]))
        rec.i8(team + 0x630, pick([0, 0, 1]))
    if r.random() < 0.4:
        rec.i16(team + 0x24, pick([0, 499, 500, 1499, 1500, r.randint(0, 20000), -20000, -1500, -501]))
        rec.i16(opp + 0x24, pick([0, 499, 500, 1499, 1500, r.randint(0, 20000), -20000, -1500, -501]))
        rec.i16(match + 0x3e, pick([0, 1, 2, 19, 20, 21]))
    if r.random() < 0.4:
        for t in (team, opp):
            rec.i8(t + 4, pick([0, 0, 1, 2, 3]))
            rec.i8(t + 0x4ac, pick([0, 0, 1, 2, 3, 4]))
    if r.random() < 0.2:
        rec.i32(team + 0x568, pick([8, 9, 10, 11, 12, 6, 7]))
    focus = pick([0.05, 0.3, 0.8])
    for t in (team, opp):
        for j in range(mc.u8(t + 0x528)):
            p = mc.u32(t + 0x4cc + 4 * j)
            if p and r.random() < 0.7:
                set_player(rec, r, g, p, focus)
    if r.random() < 0.5:                             # the match clock: minutes left 0 .. 6 and more
        rec.i32(match + 0xa0, mc.i32(match + 0xb0) + pick([0, 0, 1, 20, 60, 100, 150, 200, 300, 2000, 10000,
                                                             r.randint(0, 3000), -5]))
        rec.i32(match + 0x6c8, mc.u32(match + 0x6c8) & ~0x60 | pick([0, 0x20, 0x40, 0x60]))
    human = (mc.u32(g + 0x878) & 3) != 0
    if r.random() < 0.3:                             # fewer outfield players on the pitch
        own = [mc.u32(team + 0x4cc + 4 * j) for j in range(mc.u8(team + 0x528))]
        own = [p for p in own if p and mc.i8(p + 0x8a6) == 1 and mc.u8(p + 0x882) & 1 == 0]
        keep = pick([1, 1, 2, 3, 5, 6, 7, 8, r.randint(0, len(own))])
        if keep == 0 and not human:
            keep = 1
        for p in own[keep:]:
            rec.i8(p + 0x8a6, pick([0, 2, 4]))
    if r.random() < 0.04:
        rec.i8(opp + 0x528, 0)
    if human and r.random() < 0.04:
        rec.i8(team + 0x528, 0)
    if r.random() < 0.15:
        rec.i32(g + 0x884, pick([-30, -20, -40, -10]))
    if r.random() < 0.5:                             # role records (the human branch)
        T = g + 0x8f0
        for i in range(11):
            e = T + 0x30 + 0x52 * i
            rec.i32(e + 0x44, pick([0, r.getrandbits(32), 0x6000000, 0x2000000, 0x4000000, 0x300, 0x100, 0x200,
                                    0x20000, 4, 0x10]) | (r.getrandbits(32) if r.random() < 0.3 else 0))
            rec.i32(e + 0x48, pick([0, r.getrandbits(32), 0x20, 0x1000, 0x40, 0x2000]))
    return [(F(0x0096cb00), g, [])]


# -- 0096af40: the manager's mentality ---------------------------------------------------

RATINGS = [0, 1, 2, 500, 3000, 4999, 5000, 5001, 6000, 6999, 7000, 7001, 7499, 7500, 7501, 9000, 10000, -5]


def gen_mentality(rec, r):
    w, mc, pick = rec.w, rec.mc, r.choice
    g = w.call['ecx'] if r.random() < 0.6 else pick([x for x in w.managers if x])
    match, team, opp = mc.u32(g + 0x68), mc.u32(g + 0x6c), mc.u32(g + 0x70)
    rec.i8(g + 0x873, pick([0, 0, 0, 1]))
    rec.i32(g + 0x878, (mc.u32(g + 0x878) & ~3) | pick([0, 0, 0, 1, 2, 3]))
    rec.i8(match + 8, pick([0, 0, 0, 1]))
    if r.random() < 0.7:
        rec.i16(match + 6, pick([0xda, 0xdb, 0xdc, 0xdd, 0xe0, 0xe0]))
    k = pick([0, 1, 2, 3, -1, -3, 5])
    rec.i32(g + 0x8cc, k)
    rec.i32(g + 0x8d0, k if r.random() < 0.6 else pick([0, 1, 2]))
    rec.i32(g + 0x8d4, pick([0, 0, 3, -4, r.randint(-10, 10)]))
    rec.i8(g + 0x7bc, pick([1, 5, 10, 15, 20, 19, r.randint(1, 20)]))
    rec.i8(g + 0x7cd, pick([1, 5, 10, 15, 20, r.randint(1, 20)]))
    rec.i32(g + 0x884, pick([1, 5, 10, 15, 20, 0, 25, r.randint(-5, 30)]))
    rec.i32(g + 0x88c, pick([10, 19, 20, 21, mc.i32(g + 0x884)]))
    rec.put(g + 0xcaa, pick([0, 0x400000, 0x800000, 0x1000000, 0x2000000, 0x100000, 0x2100000, 0x900000,
                             r.getrandbits(32)]).to_bytes(4, 'little'))
    for t in (team, opp):
        rec.i8(t + 4, pick([0, 0, 1, 2, 3, 4, 6]))
        rec.i8(t + 0x4ac, pick([0, 0, 1, 2, 3, 4, 5]))
        rec.i16(t + 0x24, pick(RATINGS) if r.random() < 0.6 else r.randint(-100, 12000))
        rec.i8(t + 0x26, pick([0, 1]))
        rec.i32(t + 0x568, pick([11, 11, 10, 9, 8, 7]))
        rec.i8(t + 0x630, pick([0, 0, 1]))
        rec.i32(t + 0x438, pick([0, 1, 2, -1, 3]))
    if r.random() < 0.3:                             # reputation sums and gaps on the thresholds
        a = pick([2000, 4000, 6000, 8000, 5999, 6001])
        rec.i16(team + 0x24, a + pick([0x0fa0, 0x0fa1, 0x5dc, 0x5dd, 0, -4000, -3999]) // 1)
        rec.i16(opp + 0x24, a)
    if r.random() < 0.15:                            # a much stronger opponent, level score, more players
        a, b = pick([(2000, 5000), (2500, 4999), (3000, 5500), (1000, 7000), (9000, 7000), (9000, 6999),
                     (8000, 6100), (4000, 4000)])
        rec.i16(team + 0x24, a)
        rec.i16(opp + 0x24, b)
        g4 = pick([0, 1, 2])
        rec.i8(team + 4, g4)
        rec.i8(opp + 4, g4)
        rec.i8(team + 0x4ac, 0)
        rec.i8(opp + 0x4ac, 0)
        rec.i32(team + 0x568, 11)
        rec.i32(opp + 0x568, pick([10, 9]))
    x = mc.u32(opp + 0x628)
    if x:
        rec.i8(x + 0x11, pick([0, 1, 2, 3, 5, 10, 30, 255]))
        rec.i8(x + 0x12, pick([0, 1, 3, 10, 50, 255]))
    rec.i32(match + 0xa0f50, pick([0, 5, 10, -5, r.randint(-10, 20)]))
    rec.i32(match + 0xac, pick([0, 100, 1000, 5000, 10000, 14000, 20000, 25000, 28000, 30000, 40000,
                                 r.randint(0, 45000)]))
    rec.i32(match + 0xa0, mc.i32(match + 0xb0) + pick([0, 0, 1, 20, 60, 100, 150, 200, 300, 2000, 10000,
                                                         r.randint(0, 3000)]))
    rec.i32(match + 0x6c8, mc.u32(match + 0x6c8) & ~0x8000068 | pick([0, 0x20, 0x40, 0x60, 8]))
    rec.i32(match + 0x6b4, pick([0, 10, 30, 31, 45, 46, 59, 60, 61, 80, 89, 90]))
    rec.i32(match + 0x6b8, mc.i32(match + 0x6b4) + pick([0, 1, 5, 9, 10, 14, 15, 19, 20, 29, 30, 45]))
    return [(F(0x0096af40), g, [])]


GROUPS = {
    'm4-p3e3-giveback': (H.SnapH, gen_giveback, 1.2),
    'm4-p3e3-giveback-b': (H.SnapHb, gen_giveback, 0.3),
    'm4-p3e3-instruct': (E.snap_qsort(0x0096cb00, 0), gen_instruct, 0.4),
    'm4-p3e3-instruct-b': (E.snap_qsort(0x0096cb00, 4), gen_instruct, 0.4),
    'm4-p3e3-instruct-c': (E.snap_qsort(0x0096cb00, 9), gen_instruct, 0.4),
    'm4-p3e3-instruct-d': (E.snap_qsort(0x0096cb00, 13), gen_instruct, 0.4),
    'm4-p3e3-mood': (E.snap(0x0096af40, 0), gen_mentality, 0.6),
    'm4-p3e3-mood-b': (E.snap(0x0096af40, 5), gen_mentality, 0.6),
    'm4-p3e3-mood-c': (E.snap(0x0096af40, 11), gen_mentality, 0.6),
}

SIZES = dict(H.SIZES)
SIZES.update({0x0097acb0: 0x47, 0x0047f480: 0x53, 0x0096cb00: 10127, 0x0096af40: 3450})


def cover(fns, groups, n):
    import random
    from unicorn import UC_HOOK_CODE
    from oracle_lib import Recorder, TargetMachine
    jumps = {}
    for f in fns:
        jumps.update(L.branches(f, SIZES[f]))
    seen, entered = set(), set()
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
            if addr in fns:
                entered.add(addr)
            state['prev'] = addr
        for f in fns:
            mc.uc.hook_add(UC_HOOK_CODE, hook, begin=f, end=f + SIZES[f] - 1)
        for _ in range(n):
            rec.run(gen(rec, r))
    for f in fns:
        js = {a: v for a, v in jumps.items() if f <= a < f + SIZES[f]}
        hit = sum(1 for a, (t, ft) in js.items() for d in (t, ft) if (a, d) in seen)
        missing = [f'{a:08x}{"T" if d == t else "F"}' for a, (t, ft) in sorted(js.items())
                   for d in (t, ft) if (a, d) not in seen]
        print(f'{f:08x}: entered {f in entered}; branch directions {hit}/{2 * len(js)}'
              + (f'; not taken: {" ".join(missing)}' if missing else ''))


def write_real(fns):
    """Replay the 4d samples of fns (4.1.5) in the original; file the ones
    that reproduce as m4-p3e3-real-<fn>-<world>.json."""
    import check_samples
    from check_samples import Checker, world
    want = {f'{f:08x}' for f in fns}
    ck = Checker()
    stats = collections.defaultdict(lambda: [0, 0, None])
    out = collections.defaultdict(list)
    files = sorted(glob.glob(os.path.join(SAMPLES, '4d', '*.json')))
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
                c['calls'] = [dict(c['calls'][0], ret=oracle_lib.ret_value(RETURNS[P3E3[int(fn, 16)]], c['eax']))]
                out[(fn, doc['world_ref'])].append(c)
            else:
                st[1] += 1
                st[2] = st[2] or f'{os.path.basename(f)}: {why}'
    for (fn, ref), cases in out.items():
        wname = os.path.basename(ref)[:-5]
        group = f'm4-p3e3-real-{fn}-{wname}'
        doc = {'format': 2, 'exe': '4.1.5', 'group': group, 'world_ref': f'match-samples/{ref}', 'cases': cases}
        with open(os.path.join(oracle_lib.OUT, group + '.json'), 'w') as fh:
            json.dump(doc, fh, separators=(',', ':'))
    for fn in sorted(want):
        ok, bad, why = stats[fn]
        print(f'{fn}: {ok} reproduce, {bad} do not' + (f' (first: {why})' if why else ''))


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['samples']:
        write_real([int(a, 16) for a in argv[1:]] or list(P3E3))
    elif argv[:1] == ['cover']:
        fns = [int(a, 16) for a in argv[1].split(',')]
        groups = [g for g in argv[2].split(',') if g] if len(argv) > 2 and argv[2] != 'all' else list(GROUPS)
        n = int(argv[3]) if len(argv) > 3 else 500
        cover(fns, groups, n)
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
