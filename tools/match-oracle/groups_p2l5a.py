"""P2-L5a fixture groups: 00909a90 (4.1.0 008fef30), the choice of a grid
cell to move into, on cm0304.exe 4.1.5.

Worlds are real match states (call samples of copy/fixtures/match-samples/4a,
as in groups_p2l.py). Cases change the fields the function branches on (the
person, the teammate on the ball at +0xac4, the ball spot, the grid cells'
counts and ticks, the keeper) and reseed the RANDOMs.

  groups_p2l5a.py samples              real samples -> fixtures m4-p2l5a-real-*
  groups_p2l5a.py cover <group>[,<group>] [n]   branch coverage (union over the groups)

Functions are named by 4.1.0 address (oracle_lib.A maps them).
"""
import collections
import glob
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
from oracle_lib import rand_i32                       # noqa: E402
import groups_p2l as L                                # noqa: E402
from groups_p2l import snap, reseed, scripted_draws, MATCH_RANDOM  # noqa: E402

FN415, FN410 = 0x00909a90, 0x008fef30
SIZE = 5146
P2L5A = {FN415: FN410}

RETURNS = dict(L.RETURNS)
RETURNS[FN410] = 'u8'

CELL = 0x748          # MATCH + CELL + (x * 18 + y) * 0x68: the grid


def cell_at(m, cx, cy):
    return m + CELL + (cx * 18 + cy) * 0x68


def gen_cell(rec, r, mode=None):
    w, m, mc = rec.w, rec.w.match, rec.mc
    out = reseed(rec, r, MATCH_RANDOM) if r.random() < 0.7 else scripted_draws(rec, r, MATCH_RANDOM, 24, 0.4)
    p = r.choice(w.players) if r.random() < 0.8 else w.call['ecx']
    team = mc.u32(p + 0x70)
    mates = [q for q in w.players if mc.u32(q + 0x70) == team and q != p] or w.players
    others = [q for q in w.players if mc.u32(q + 0x70) != team] or w.players
    L_ = mc.i32(p + 0x78)
    W_ = mc.i32(p + 0x7c)
    up = r.randint(0, 1)
    rec.i8(p + 0x5b, up)
    gy = L_ if up else 0
    k = r.random()
    if k < 0.3:
        py = gy + (r.randint(-250, 0) if up else r.randint(0, 250))
    elif k < 0.45:
        py = (L_ - gy) + (r.randint(-150, 0) if not up else r.randint(0, 150))
    else:
        py = r.randint(0, L_)
    px = r.choice([r.randint(0, W_), r.randint(-10, W_ + 10), r.randint(200, 480), r.randint(0, 50),
                   r.randint(W_ - 50, W_)])
    rec.i32(p + 0x48, px)
    rec.i32(p + 0x4c, py)
    sx, sy = mc.i32(m + 0x6e8) or 56, mc.i32(m + 0x6ec) or 58
    if r.random() < 0.85:
        rec.i8(p + 0x8aa, max(0, min(11, px // sx)) if r.random() < 0.9 else r.randint(-1, 12))
        rec.i8(p + 0x8ab, max(0, min(17, py // sy)) if r.random() < 0.9 else r.randint(-1, 18))
    rec.i16(p + 0x50, r.randint(0, 359))
    rec.i16(p + 0x58, r.choice([r.randint(0, 359), mc.u16(p + 0x50)]))
    rec.i32(p + 0x80, r.choice([r.randint(0, W_), px + r.randint(-80, 80), px, W_ // 2]))
    on = r.random() < 0.55
    rec.i8(p + 0x8a1, 1 if on else 0)
    rec.i8(p + 0x9c1, r.choice([0, 0, 1]))
    rec.i8(p + 0x9bb, r.choice([0, 1, 1]))
    rec.i32(p + 0x8b0, r.choice([0, 0, r.choice(w.players)]))
    rec.i16(p + 0x886, r.choice([0, 0x80, 0x800, 0x880, 0x20, r.randint(0, 0xffff)]))
    rec.i16(p + 0x882, r.choice([0, 0x80, 0x800, 1, r.randint(0, 0xffff)]))
    rec.i16(p + 0x884, r.choice([0, 0, 0x80, 0x800, r.randint(0, 0xffff)]))
    rec.i32(p + 0x64, r.choice([r.randint(0, 600), r.randint(200, 300), 0xfa, 0xf9]))
    rec.i32(p + 0xc54, r.randint(0, 25))
    rec.i32(p + 0xba8, r.choice([-1, -1, 0, 1, r.randint(0, 20), mc.i32(p + 0xba8)]))
    if r.random() < 0.3:
        rec.i8(p + 0x74, r.choice([0, 1]))
    # the teammate on the ball
    k = r.random()
    q = 0
    if k < 0.45:
        q = r.choice(mates)
    elif k < 0.6:
        q = r.choice(others)
    elif k < 0.7:
        q = p
    rec.i32(p + 0xac4, q)
    if q and q != p:
        rec.i8(q + 0x9c1, r.choice([0, 1, 1]))
        rec.i32(q + 0x48, r.choice([r.randint(0, W_), mc.i32(p + 0x80) + r.randint(-200, 200)]))
        rec.i32(q + 0x4c, r.choice([r.randint(0, L_), py + r.randint(-200, 200)]))
        rec.i16(q + 0x50, r.randint(0, 359))
    # the ball spot
    if r.random() < 0.5:
        by = r.choice([gy + r.randint(-500, 500), r.randint(0, L_), py + r.randint(-250, 250),
                       (L_ - gy) + r.randint(-200, 200)])
    else:
        by = mc.i32(m + 0x6d4)
    bx = r.choice([r.randint(0, W_), mc.i32(p + 0x80) + r.randint(-100, 100), px + r.randint(-150, 150)])
    if r.random() < 0.25:
        bx, by = px + r.randint(-400, 400), py + r.randint(-400, 400)
    rec.i32(m + 0x6d0, bx)
    rec.i32(m + 0x6d4, by)
    if r.random() < 0.5:
        rec.i32(m + 0x5ebc, r.choice(w.teams))
    if r.random() < 0.3:                          # which end the attacked box is at
        rec.i8(m + 0x4268c, r.randint(0, 1))
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) ^ (0x20000 if r.random() < 0.5 else 0))
    if mode == 'zone' or r.random() < 0.1:
        # a teammate on the ball far from goal: the corner runs (+0x886)
        rec.i8(p + 0x8a1, 0)
        q = r.choice(mates)
        rec.i32(p + 0xac4, q)
        rec.i32(m + 0x6d4, (L_ - gy) + (r.randint(-400, 0) if up else r.randint(0, 400)))
        rec.i32(m + 0x6d0, r.randint(0, W_))
        rec.i16(p + 0x886, r.choice([0x80, 0x800, 0x880, 0x8a0]))
        rec.i32(p + 0x4c, mc.i32(m + 0x6d4) + r.randint(-260, 260))
        x = r.choice([r.randint(0, 60), r.randint(W_ - 60, W_), r.randint(0, W_)])
        rec.i32(p + 0x48, x)
        rec.i8(p + 0x8aa, max(0, min(11, x // sx)))
        rec.i8(p + 0x8ab, max(0, min(17, mc.i32(p + 0x4c) // sy)))
        rec.i32(p + 0x80, r.choice([r.randint(0, W_), mc.i32(m + 0x6d0) + r.randint(-50, 50)]))
    # the keeper of the person's side
    kp = mc.u32(team + 0x52c)
    if kp and r.random() < 0.7:
        rec.i32(kp + 0x4c, r.choice([r.randint(0, L_), (L_ - gy) + r.randint(-100, 100), gy + r.randint(-100, 100)]))
    # the grid: counts and ticks around the person
    if r.random() < 0.6:
        rec.i32(m + 0x5eb0, mc.i32(m + 0xb0))      # zones fresh: the counts below stay
        cx0, cy0 = mc.i8(p + 0x8aa), mc.i8(p + 0x8ab)
        for cx in range(cx0 - 2, cx0 + 3):
            for cy in range(cy0 - 2, cy0 + 3):
                if 0 <= cx < 12 and 0 <= cy < 18 and r.random() < 0.7:
                    c = cell_at(m, cx, cy)
                    rec.i8(c, r.choice([0, 0, 0, 1, 1, 2, 3, r.randint(-2, 6)]))
                    rec.i8(c + 1, r.choice([0, 0, 0, 1, 1, 2, 3, r.randint(-2, 6)]))
                    rec.i32(c + 4, r.choice([mc.i32(m + 0xb0) - r.randint(0, 40), 0, mc.i32(m + 0xb0)]))
    elif r.random() < 0.3:
        rec.i32(m + 0x5eb0, -1)                    # let the original refresh them
    if mode == 'points' or r.random() < 0.15:
        # the cells' points: near the person (pushed out to 30 yards, or
        # the same point), off the pitch, or anywhere
        cx0, cy0 = mc.i8(p + 0x8aa), mc.i8(p + 0x8ab)
        ref = (mc.i32(p + 0x48), mc.i32(p + 0x4c))
        same = r.random() < 0.5
        for cx in range(cx0 - 2, cx0 + 3):
            for cy in range(cy0 - 2, cy0 + 3):
                if 0 <= cx < 12 and 0 <= cy < 18 and r.random() < 0.6:
                    c = cell_at(m, cx, cy)
                    k = r.random()
                    if k < 0.12:
                        # on a diagonal of the person: headings of 45, 135, ... degrees
                        d = r.randint(20, 250)
                        x, y = ref[0] + r.choice([-d, d]), ref[1] + r.choice([-d, d]) + r.choice([0, 0, -1, 1])
                    elif k < 0.3:
                        x, y = ref[0] + r.randint(-25, 25), ref[1] + r.randint(-25, 25)
                    elif k < 0.45:
                        x, y = ref
                    elif k < 0.65:
                        x, y = r.choice([r.randint(-60, -1), r.randint(W_ + 1, W_ + 60), r.randint(0, W_)]), \
                            r.choice([r.randint(-60, -1), r.randint(L_ + 1, L_ + 60), r.randint(0, L_)])
                    else:
                        x, y = r.randint(-40, W_ + 40), r.randint(-40, L_ + 40)
                    rec.i32(c + 8, x)
                    rec.i32(c + 0xc, y)
                    if same:
                        rec.i8(c, 0)
                        rec.i8(c + 1, 0)
        if same:
            rec.i32(m + 0x5eb0, mc.i32(m + 0xb0))
    flags = 0
    for bit, pr in ((1, 0.3), (2, 0.5), (4, 0.3), (8, 0.3), (0x10, 0.3), (0x20, 0.2), (0x40, 0.35),
                    (0x80, 0.3), (0x100, 0.35), (0x200, 0.3), (0x400, 0.3), (0x800, 0.3)):
        if r.random() < pr:
            flags |= bit
    if r.random() < 0.15:
        flags = r.choice([0x212, 0xa12, 0x1, 0x3, 0x83, 0x4c, 0x4e, 0xce, 0x81, 0xe12])
    if r.random() < 0.03:
        flags |= r.randint(0, 0xffffffff) & ~0xfff
    reach = r.choice([-1, -1, 0, 1, r.randint(0, 600), r.randint(300, 500), 398, 399, 400, 401, 402, 403])
    tick = -1
    if r.random() < 0.4:
        t0, t1 = mc.i32(p + 0x24), mc.i32(p + 0x34)
        now = mc.i32(m + 0xb0)
        if t1 > t0 and r.random() < 0.7:
            tick = r.randint(t0, t1 + 3)
        else:
            tick = max(now, t1) + r.randint(0, 30)
        if tick >= t1 and r.random() < 0.5:       # the target point, maybe off the grid
            rec.i32(p + 0x38, r.choice([r.randint(-200, -1), r.randint(W_, W_ + 200), r.randint(0, W_)]))
            rec.i32(p + 0x3c, r.choice([r.randint(-200, -1), r.randint(L_, L_ + 200), r.randint(0, L_)]))
    if mode == 'tie':
        # equal scores: empty cells, no draws, points in one small cluster
        # by a touchline or an end line (some just off the pitch)
        rec.i32(m + 0x5eb0, mc.i32(m + 0xb0))
        rec.i32(p + 0xba8, -1)
        rec.i8(p + 0x9c1, 0)
        rec.i32(p + 0xac4, 0)
        tick = -1
        flags = r.choice([0, 0x40, 0x100, 0x104, 0x4, 0x140, 0x800, 0x8])
        cx0, cy0 = mc.i8(p + 0x8aa), mc.i8(p + 0x8ab)
        edge = r.choice(['x0', 'y0', 'yL'])
        cxp, cyp = mc.i32(p + 0x48), mc.i32(p + 0x4c)
        if edge == 'x0':
            base = (r.randint(-5, 5), cyp + r.randint(-80, 80))
        elif edge == 'y0':
            base = (cxp + r.randint(-80, 80), r.randint(-5, 5))
        else:
            base = (cxp + r.randint(-80, 80), L_ + r.randint(-5, 5))
        for cx in range(cx0 - 2, cx0 + 3):
            for cy in range(cy0 - 2, cy0 + 3):
                if 0 <= cx < 12 and 0 <= cy < 18:
                    c = cell_at(m, cx, cy)
                    rec.i8(c, 0)
                    rec.i8(c + 1, 0)
                    rec.i32(c + 8, base[0] + r.randint(-4, 4))
                    rec.i32(c + 0xc, base[1] + r.randint(-4, 4))
    if mode == 'zone':
        # thresholds of the corner runs: 400 from the goal line, 200 along
        by = gy + r.choice([-1, 1]) * r.choice([399, 400, 401, r.randint(402, 700)])
        rec.i32(m + 0x6d4, by)
        rec.i32(p + 0x4c, by + r.choice([-201, -200, -199, 199, 200, 201, r.randint(-300, 300)]))
        rec.i32(m + 0x6d0, mc.i32(p + 0x80) + r.choice([-1, 0, 1, r.randint(-300, 300)]))
        flags &= ~0x100 if r.random() < 0.5 else ~0
        osc = 1
    else:
        osc = 0
    if mode == 'turn':
        # the forward bonus near the attacked end: the keeper's spot (deep)
        # or a run into the box, then the turn towards goal (+0x80)
        rec.i8(p + 0x8a1, 1)
        rec.i8(p + 0x9c1, 0)
        rec.i32(m + 0x5ebc, mc.u32(p + 0x6c) if up else r.choice([t for t in w.teams if t != mc.u32(p + 0x6c)] or w.teams))
        y = (L_ - r.randint(0, 299)) if up else r.randint(0, 299)
        y = r.choice([y, L_ - 300 if up else 300, L_ - 301 if up else 299])
        rec.i32(p + 0x4c, y)
        x = r.randint(0, W_)
        rec.i32(p + 0x48, x)
        rec.i8(p + 0x8aa, max(0, min(11, x // sx)))
        rec.i8(p + 0x8ab, max(0, min(17, y // sy)))
        rec.i32(p + 0x80, r.choice([x + r.randint(-150, 150), x + r.choice([-1, 1]) * r.randint(1, 15), x]))
        if r.random() < 0.5:
            rec.i8(p + 0x9bb, 1)
            rec.i32(p + 0x8b0, r.choice(w.players))
        flags |= 2
        tick = -1
        osc = 1
    if mode in ('points', 'turn') and r.random() < 0.4:
        # points on the box edges (180 deep, 220 either side of +0x80)
        cx0, cy0 = mc.i8(p + 0x8aa), mc.i8(p + 0x8ab)
        for cx in range(cx0 - 2, cx0 + 3):
            for cy in range(cy0 - 2, cy0 + 3):
                if 0 <= cx < 12 and 0 <= cy < 18 and r.random() < 0.5:
                    c = cell_at(m, cx, cy)
                    rec.i32(c + 8, mc.i32(p + 0x80) + r.choice([-1, 1]) * r.choice([219, 220, 221, r.randint(0, 260)]))
                    ey = r.choice([L_ - 180, 180])
                    rec.i32(c + 0xc, r.choice([ey - 1, ey, ey + 1, r.randint(0, L_), mc.i32(p + 0x4c) + r.randint(-100, 100)]))
    if mode == 'cone':
        # too late for the ball: the ball spot next to the cells, on their
        # diagonals, so the angles from it sit on the cones' edges
        flags |= 0x40
        reach = r.choice([-1, 0, r.randint(0, 900)])
        tick = -1
        rec.i32(m + 0x5eb0, mc.i32(m + 0xb0))
        cx0, cy0 = mc.i8(p + 0x8aa), mc.i8(p + 0x8ab)
        cx, cy = cx0 + r.randint(-1, 1), cy0 + r.randint(-1, 1)
        if 0 <= cx < 12 and 0 <= cy < 18:
            c = cell_at(m, cx, cy)
            d = r.randint(1, 60)
            rec.i32(m + 0x6d0, mc.i32(c + 8) + r.choice([-d, d, 0]) + r.choice([0, 0, 1, -1]))
            rec.i32(m + 0x6d4, mc.i32(c + 0xc) + r.choice([-d, d]))
        for k in range(r.randint(0, 8)):
            c = cell_at(m, max(0, min(11, cx0 + r.randint(-2, 2))), max(0, min(17, cy0 + r.randint(-2, 2))))
            rec.i8(c, r.choice([0, 0, -3, -4]))
            rec.i8(c + 1, r.choice([0, 0, -2]))
        osc = 1
    cells = w.cells
    ox, oy = r.choice([(cells, cells + 4), (cells + 8, cells + 8)])
    osc = cells + 12 if osc or r.random() < 0.5 else 0
    return out + [(FN410, p, [ox, oy, osc, flags, reach, tick])]


GROUPS = {
    'm4-p2l5a-cell': (snap(FN415, 0), gen_cell, 0.3),
    'm4-p2l5a-zone': (snap(FN415, 4), lambda rec, r: gen_cell(rec, r, 'zone'), 0.15),
    'm4-p2l5a-points': (snap(FN415, 12), lambda rec, r: gen_cell(rec, r, 'points'), 0.2),
    'm4-p2l5a-turn': (snap(FN415, 2), lambda rec, r: gen_cell(rec, r, 'turn'), 0.3),
    'm4-p2l5a-turn-b': (snap(FN415, 18), lambda rec, r: gen_cell(rec, r, 'turn'), 0.2),
    'm4-p2l5a-zone-b': (snap(FN415, 26), lambda rec, r: gen_cell(rec, r, 'zone'), 0.15),
    'm4-p2l5a-cone': (snap(FN415, 6), lambda rec, r: gen_cell(rec, r, 'cone'), 0.3),
    'm4-p2l5a-cone-b': (snap(FN415, 22), lambda rec, r: gen_cell(rec, r, 'cone'), 0.2),
    'm4-p2l5a-tie': (snap(FN415, 20), lambda rec, r: gen_cell(rec, r, 'tie'), 0.15),
    'm4-p2l5a-points-b': (snap(FN415, 28), lambda rec, r: gen_cell(rec, r, 'points'), 0.1),
    'm4-p2l5a-cell-b': (snap(FN415, 8), gen_cell, 0.15),
    'm4-p2l5a-cell-c': (snap(FN415, 16), gen_cell, 0.15),
    'm4-p2l5a-cell-d': (snap(FN415, 24), gen_cell, 0.15),
    'm4-p2l5a-cell-e': (snap(FN415, 32), gen_cell, 0.15),
}


# -- real call samples -> fixtures ----------------------------------------------

def write_real(fns):
    """Replay the 4a samples of fns (4.1.5 addresses) in the original; file
    the ones that reproduce as m4-p2l5a-real-<fn>-<world>.json."""
    import check_samples
    from check_samples import Checker, world
    want = {f'{f:08x}' for f in fns}
    ck = Checker()
    stats = collections.defaultdict(lambda: [0, 0, None])
    out = collections.defaultdict(list)
    files = sorted(glob.glob(os.path.join(L.SAMPLES, '4a', '*.json')))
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
                c['calls'] = [dict(c['calls'][0], ret=oracle_lib.ret_value(RETURNS[P2L5A[int(fn, 16)]], c['eax']))]
                out[(fn, doc['world_ref'])].append(c)
            else:
                st[1] += 1
                st[2] = st[2] or f'{os.path.basename(f)}: {why}'
    for (fn, ref), cases in out.items():
        wname = os.path.basename(ref)[:-5]
        group = f'm4-p2l5a-real-{fn}-{wname}'
        doc = {'format': 2, 'exe': '4.1.5', 'group': group, 'world_ref': f'match-samples/{ref}', 'cases': cases}
        with open(os.path.join(oracle_lib.OUT, group + '.json'), 'w') as fh:
            json.dump(doc, fh, separators=(',', ':'))
    for fn in sorted(want):
        ok, bad, why = stats[fn]
        print(f'{fn}: {ok} reproduce, {bad} do not' + (f' (first: {why})' if why else ''))


# -- branch coverage --------------------------------------------------------------

def cover(groups, n):
    """Conditional-branch coverage of 00909a90 over the groups (n cases
    each, the generators' own seeds), as a union."""
    import random
    from unicorn import UC_HOOK_CODE
    from oracle_lib import Recorder, TargetMachine
    jumps = L.branches(FN415, SIZE)
    seen = set()
    lo, hi = FN415, FN415 + SIZE
    for group in groups:
        world_cls, gen, _ = GROUPS[group]
        mc = TargetMachine()
        r = random.Random(f'1:{group}')
        w = world_cls(mc, r)
        rec = Recorder(w, RETURNS)
        state = {'prev': None}

        def hook(uc, addr, size, _):
            p = state['prev']
            if p in jumps:
                seen.add((p, addr))
            state['prev'] = addr
        mc.uc.hook_add(UC_HOOK_CODE, hook, begin=lo, end=hi)
        faults = 0
        for _ in range(n):
            case, err = rec.run(gen(rec, r))
            faults += case is None
        print(f'{group}: {n} cases, {faults} faults')
    total = 2 * len(jumps)
    hit = sum(1 for a, (t, ft) in jumps.items() for d in (t, ft) if (a, d) in seen)
    missing = [f'{a:08x}{"T" if d == t else "F"}' for a, (t, ft) in sorted(jumps.items())
               for d in (t, ft) if (a, d) not in seen]
    print(f'branch directions {hit}/{total}')
    if missing:
        print('  not taken:', ' '.join(missing))


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['samples']:
        write_real([FN415])
    elif argv[:1] == ['cover']:
        groups = [g for g in argv[1].split(',') if g]
        n = int(argv[2]) if len(argv) > 2 else 500
        cover(groups, n)
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
