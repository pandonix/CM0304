"""P3-E2 fixture groups: the remaining 4d functions, on cm0304.exe 4.1.5
(batch-p3.tsv, stream E, after P3-E).

Worlds are groups_p3e.Snap4d: the real match state just before a 4d call
sample (copy/fixtures/match-samples/4d), with a 0x400-byte scratch block
(`buf`) for pointer arguments.

  groups_p3e2.py samples [fn415 ...]              real 4d samples -> fixtures
  groups_p3e2.py cover <fn415> <size> <group>[,<group>] [n]   branch coverage
"""
import collections
import functools
import glob
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p2l as L                                # noqa: E402
import groups_p3e as E                                # noqa: E402

SAMPLES = L.SAMPLES

# 4.1.5 -> 4.1.0 of this stream's functions (batch-p3.tsv a410)
P3E2 = {
    0x00966bc0: 0x0095a7e0, 0x0096bcc0: 0x0095f560, 0x00968300: 0x0095be30,
    0x00961ea0: 0x00955b40,
}
RETURNS = dict(E.RETURNS)
_KIND = {0x00966bc0: None, 0x0096bcc0: None, 0x00968300: 'u16', 0x00961ea0: 'u32'}
for _f in P3E2:
    RETURNS[P3E2[_f]] = _KIND[_f]


def F(fn415):
    return P3E2[fn415]


def limit(rec, n):
    """Cap the original's instructions per call (a call that never returns
    is dropped sooner)."""
    mc = rec.mc
    if not getattr(mc, '_e2_limit', None):
        mc.call = functools.partial(type(mc).call, mc, limit=n)
        mc._e2_limit = n


snap = E.snap
LINES = [2, 4, 8, 0x10, 0x20, 0x40]
SIDES = [0x80, 0x100, 0x200, 0x400, 0x800]


def manager(rec, r):
    """One of the two managers, its TACTICS current (+0x2f at least 10)."""
    w, mc = rec.w, rec.mc
    g = r.choice([g for g in w.managers if g])
    t = g + 0x8f0
    if mc.i8(t + 0x2f) < 10:
        rec.i8(t + 0x2f, r.choice([10, 11]))
    return g


def clean(r, line):
    v = line | r.choice(SIDES)
    if r.random() < 0.08:
        v |= r.choice([0x1000, 0x2000, 0x8000, r.choice(SIDES), r.choice(LINES)])
    return v


def set_line(rec, r, g, line, k):
    """k used slots on `line` with a side each (often distinct sides); the
    others on other lines, some unused."""
    slots = list(range(11))
    r.shuffle(slots)
    mine = slots[:k]
    sides = SIDES[:]
    r.shuffle(sides)
    for j, i in enumerate(mine):
        e = g + 0x8f0 + 0x64 + 0x52 * i
        if r.random() < 0.75 and j < 5:
            v = line | sides[j]
        else:
            v = clean(r, line)
        rec.i16(e, v)
        rec.i8(g + 0x868 + i, 1 if r.random() < 0.93 else 0)
    for i in slots[k:]:
        e = g + 0x8f0 + 0x64 + 0x52 * i
        if r.random() < 0.6:
            rec.i16(e, r.choice([1 | 0x200, clean(r, r.choice(LINES)), E.pos_flags(r)]))
        rec.i8(g + 0x868 + i, r.choice([0, 1, 1, 1, 0x80]))
    return mine


def outside(rec, r, g, line):
    """The in-use bytes and main-flag words just outside the eleven slots
    (+0x867 / slot -1 and +0x873 / slot 11): the loops must stop at 11."""
    if r.random() < 0.25:
        for i in (-1, 11):
            rec.i8(g + 0x868 + i, r.choice([0, 1, 1]))
            rec.i16(g + 0x8f0 + 0x64 + 0x52 * i, r.choice([line | r.choice(SIDES), line | 0x200, 2 | 0x400]))


def gen_balance(rec, r):
    """00966bc0: a line of n slots, its combined flags at buf."""
    limit(rec, 3_000_000)
    w, mc = rec.w, rec.mc
    g = manager(rec, r)
    line = r.choice(LINES) if r.random() < 0.9 else r.choice([1, 0x80, r.getrandbits(16)])
    n = r.choice([1, 2, 2, 3, 3, 3, 4, 4, 4, 0, 5, r.randint(0, 0xffff)])
    mine = set_line(rec, r, g, line, n if 0 < n < 6 else r.randint(0, 5))
    outside(rec, r, g, line)
    p = w.buf
    f = 0
    for i in mine:
        f |= mc.u16(g + 0x8f0 + 0x64 + 0x52 * i)
    k = r.random()
    if k < 0.15:
        f = r.getrandbits(16)
    elif k < 0.4:
        f ^= r.choice(SIDES)
    elif k < 0.5:
        f = line | r.choice([0x200, 0x700, 0x500, 0x600, 0x300, 0x280, 0xa80, 0])
    if n == 3 and r.random() < 0.25:
        # the flanks moved in with one inner side already held (pass 1,
        # the inner side the flank takes depends on what the line holds)
        a, b = r.sample(mine, 2)
        rec.i16(g + 0x8f0 + 0x64 + 0x52 * a, line | 0x800)
        rec.i16(g + 0x8f0 + 0x64 + 0x52 * b, line | 0x80)
        rec.i8(g + 0x868 + a, 1)
        rec.i8(g + 0x868 + b, 1)
        f = line | 0x800 | 0x80 | r.choice([0x400, 0x100])
    rec.i16(p, f)
    rec.i8(p + 8, 0)
    pos = line | (r.getrandbits(32) & 0xffff0000 if r.random() < 0.1 else 0)
    nn = n | (r.getrandbits(32) & 0xffff0000 if r.random() < 0.2 else 0)
    return [(F(0x00966bc0), g, [p, nn, pos, p + 8])]


def gen_lines(rec, r):
    """0096bcc0: the whole formation, line by line."""
    limit(rec, 6_000_000)
    mc = rec.mc
    g = manager(rec, r)
    rec.i32(g + 0x878, r.choice([0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 0x100, r.getrandbits(32)]))
    keeper = r.randint(0, 10)
    order = [i for i in range(11) if i != keeper]
    r.shuffle(order)
    plan = r.choice([[4, 4, 2], [3, 5, 2], [4, 3, 3], [5, 3, 2], [4, 5, 1], [3, 4, 3], [2, 4, 4],
                     [4, 2, 3, 1], [3, 3, 3, 1], [4, 1, 3, 2], [4, 4, 1, 1]])
    lines = sorted(r.sample(LINES, len(plan)))
    rec.i16(g + 0x8f0 + 0x64 + 0x52 * keeper, 1 | r.choice([0x200, 0x200, 0]))
    rec.i8(g + 0x868 + keeper, 1)
    at = 0
    for line, k in zip(lines, plan):
        sides = SIDES[:]
        r.shuffle(sides)
        for j in range(k):
            i = order[at]
            at += 1
            v = line | sides[j % 5] if r.random() < 0.8 else clean(r, line)
            rec.i16(g + 0x8f0 + 0x64 + 0x52 * i, v)
    for i in range(11):
        rec.i8(g + 0x868 + i, 1 if r.random() < 0.92 else r.choice([0, 2]))
    if r.random() < 0.1:
        E.shake_slots(rec, r, g + 0x8f0, 0.2)
    outside(rec, r, g, r.choice(lines))
    return [(F(0x0096bcc0), g, [])]


# -- 00968300: players to places -------------------------------------------------------

def gen_assign(rec, r, phase=None):
    limit(rec, 20_000_000)
    w, mc = rec.w, rec.mc
    g = manager(rec, r)
    buf = w.buf
    lst, out, pos, pos2, da, db = buf, buf + 0x80, buf + 0x100, buf + 0x140, buf + 0x180, buf + 0x280
    k1 = r.choice([11, 11, 11, 4, 5, 3, 2, 1, 0, 7, 12])
    k2 = r.choice([0, 0, 0, 1, 2, 3, 5, 7])
    if phase == 'few':
        n = r.randint(1, max(1, k1 - 1)) if k1 > 1 else 1
        k1 = max(k1, n + 1)
    elif phase == 'crowd':
        n = r.randint(k1, k1 + 6)
    else:
        n = r.choice([k1, k1, k1 + k2, k1 + k2 + r.randint(0, 5), r.randint(0, 25), 0])
    total = k1 + k2
    n = min(n, 30)
    pool = list(w.players)
    r.shuffle(pool)
    people = []
    for j in range(n):
        k = r.random()
        if k < 0.05:
            people.append(0)
        elif k < 0.12 and people:
            people.append(r.choice(people))
        else:
            people.append(pool[j % len(pool)])
    for j, p in enumerate(people):
        rec.i32(lst + 4 * j, p)
    for p in set(people) - {0}:
        if r.random() < 0.3:
            E.rate_fields(rec, r, p, wild=r.choice([0.0, 0.05]))
        if r.random() < 0.1:
            rec.i8(p + 0x8a6, 4)
            rec.i8(p + 0x8a7, r.choice([1, 2, 5]))
    for k in range(total):
        rec.i16(pos + 2 * k, E.place_flags(r))
        rec.i16(pos2 + 2 * k, r.choice([mc.u16(pos + 2 * k), 0, E.place_flags(r)]))
        for a in (da, db):
            lo = r.choice([0, 0, 0, r.getrandbits(32), 1 << r.randint(0, 20)])
            hi = r.choice([0, 0, 0, r.getrandbits(32), 1 << r.choice([3, 5, 7, 11])])
            rec.i32(a + 8 * k, lo)
            rec.i32(a + 8 * k + 4, hi)
    for k in range(total, total + 3):
        rec.i32(out + 4 * k, 0x5a5a5a5a)
    rec.i32(out + 4 * r.randint(0, max(0, total - 1)), r.choice(w.players))
    opt = r.choice([0x4008800, 0x8800, 0x4000000, 0, 0xa80da18b, 0x4008a00, r.getrandbits(32)])
    rec.i32(g + 0x808, opt)
    d2 = r.choice([0, 0, r.getrandbits(32), 1 << r.choice([1, 2, 3, 14, 26, 27])])
    nn = n | (r.getrandbits(32) & 0xffff0000 if r.random() < 0.2 else 0)
    k1a = k1 | (r.getrandbits(32) & 0xffffff00 if r.random() < 0.2 else 0)
    args = [lst, nn, pos, k1a, k2, out, r.choice([pos2, pos2, 0]), r.choice([da, 0, 0]), r.choice([db, 0, 0]),
            d2, r.getrandbits(32)]
    return [(F(0x00968300), g, args)]


def gen_assign_few(rec, r):
    return gen_assign(rec, r, 'few')


def gen_assign_crowd(rec, r):
    return gen_assign(rec, r, 'crowd')


# -- 00961ea0: a side's kick-off positions during the match ------------------------------

POSITIONS = [0x220, 0x140, 0x110, 0x120, 0x210, 0x420, 0x240, 0x410, 0x440, 1 | 0x200, 2 | 0x200, 2 | 0x80,
             2 | 0x800, 4 | 0x400, 8 | 0x200, 8 | 0x100, 0x10 | 0x880, 0x20 | 0x80, 0x40 | 0x200, 0x40 | 0x800,
             0x20 | 0x400, 0x40 | 0x100, 0x10 | 0x200, 0x30 | 0x80, 8 | 0x400, 8 | 0x400, 0x20 | 0x100]


def gen_restart(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    team = w.call['ecx'] if r.random() < 0.6 else r.choice(w.teams)
    other = w.teams[1] if team == w.teams[0] else w.teams[0]
    rec.i8(m + 8, 0 if r.random() < 0.97 else 1)
    rec.i32(m + 0x5eb4, r.choice([team, other]))
    rec.i32(m + 0x5ebc, r.choice([team, other]))
    mine = [mc.u32(team + 0x4cc + 4 * j) for j in range(mc.u8(team + 0x528))]
    mine = [p for p in mine if p]
    for p in mine:
        k = r.random()
        if k < 0.85:
            rec.i8(p + 0x8a6, 1)
        elif k < 0.95:
            rec.i8(p + 0x8a6, r.choice([0, 2, 4, 7]))
        if r.random() < 0.5:
            rec.i16(p + 0x882, r.choice(POSITIONS))
        if r.random() < 0.1:
            rec.i8(p + 0x5b, r.choice([0, 1]))
    rec.i32(m + 0x4269c, r.choice([0, 0] + mine[:3] + [r.choice(mine)] + [r.choice(w.players)]))
    t = r.choice([0, mc.u32(m + 0x42424), r.choice(w.players)])
    rec.i32(m + 0x42424, t)
    if t and r.random() < 0.5:
        rec.i8(t + 0x8a6, r.choice([1, 0, 4]))
    st = mc.u32(m + 0x7c)
    if r.random() < 0.15:
        rec.i32(st + 0x10, mc.i32(st + 0x10) + r.randint(-300, 300))
        rec.i32(st + 0x14, mc.i32(st + 0x14) + r.randint(-300, 300))
    if r.random() < 0.02:
        rec.i8(team + 0x528, 0)
    L.reseed(rec, r, L.MATCH_RANDOM)
    rec.p2l2_mask = L.persons_of(w) + squads(w)
    return [(F(0x00961ea0), team, [])]


def squads(w):
    """Every player of both squads (the history padding of their walks)."""
    mc = w.mc
    return [mc.u32(t + 0x4cc + 4 * j) for t in w.teams for j in range(mc.u8(t + 0x528))]


GROUPS = {
    'm4-p3e2-balance': (snap(0x00968f30, 0), gen_balance, 0.5),
    'm4-p3e2-balance-b': (snap(0x00968f30, 6), gen_balance, 0.5),
    'm4-p3e2-lines': (snap(0x00968f30, 0), gen_lines, 0.5),
    'm4-p3e2-lines-b': (snap(0x00968f30, 6), gen_lines, 0.5),
    'm4-p3e2-restart': (snap(0x00961ea0, 0), gen_restart, 0.5),
    'm4-p3e2-restart-b': (snap(0x00961ea0, 5), gen_restart, 0.5),
    # a small set of the same cases for mutation runs (the big ones take minutes per pass)
    'm4-p3e2-restart-m': (snap(0x00961ea0, 2), gen_restart, 0.1),
    'm4-p3e2-assign': (snap(0x00968300, 0), gen_assign, 0.4),
    'm4-p3e2-assign-few': (snap(0x00968300, 3), gen_assign_few, 0.3),
    'm4-p3e2-assign-crowd': (snap(0x00968300, 7), gen_assign_crowd, 0.3),
}


# -- real call samples -> fixtures -----------------------------------------------------

PADDED = {'00961ea0'}


def write_real(fns):
    """Replay the 4d samples of fns (4.1.5) in the original; file the ones
    that reproduce as m4-p3e2-real-<fn>-<world>.json."""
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
                c['calls'] = [dict(c['calls'][0], ret=oracle_lib.ret_value(RETURNS[P3E2[int(fn, 16)]], c['eax']))]
                if fn in PADDED:                # history records (groups_p2l.mask_padding)
                    mc = ck.machine(w, doc['world_ref'])
                    team = c['calls'][0]['ecx']
                    L.mask_padding(mc, c, [mc.u32(t + 0x4cc + 4 * j) for t in (mc.u32(mc.u32(team + 0x62c) + 0x88),
                                   mc.u32(mc.u32(team + 0x62c) + 0x8c)) for j in range(mc.u8(t + 0x528))])
                out[(fn, doc['world_ref'])].append(c)
            else:
                st[1] += 1
                st[2] = st[2] or f'{os.path.basename(f)}: {why}'
    for (fn, ref), cases in out.items():
        wname = os.path.basename(ref)[:-5]
        group = f'm4-p3e2-real-{fn}-{wname}'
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
        write_real([int(a, 16) for a in argv[1:]] or list(P3E2))
    elif argv[:1] == ['cover']:
        groups = [g for g in argv[3].split(',') if g]
        n = int(argv[4]) if len(argv) > 4 else 500
        cover(int(argv[1], 16), int(argv[2], 0), groups, n)
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
