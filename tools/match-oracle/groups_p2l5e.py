"""P2-L5e fixture groups: 0090e7c0 (4.1.0 00903840), a player taking his
planned kick, on cm0304.exe 4.1.5.

Worlds are real match states (call samples of copy/fixtures/match-samples/4a,
as in groups_p2l.py) with the event-table stand-in of groups_p2l4.py. Cases
change the fields the function branches on: the kick kind (+0x8cc), the
planned kick (MATCH +0x15c .. +0x19f, copied to +0x118 by the function), the
set-piece record (+0x5ec0 / +0x5ec4), the restart flags (+0x6c8), the
referee's pending advantage, the restart spot, the kicker's place and flags,
the marks (+0x42408 / +0x423f8), team-mates placed offside, and reseed the
RANDOMs.

  groups_p2l5e.py samples              real samples -> fixtures m4-p2l5e-real-*
  groups_p2l5e.py cover <group>[,<group>] [n]   branch coverage (union over the groups)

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
import groups_p2l4 as L4                              # noqa: E402
from groups_p2l import reseed, scripted_draws, MATCH_RANDOM, COMMENTARY_RANDOM  # noqa: E402

FN415, FN410 = 0x0090e7c0, 0x00903840
SIZE = 2003
PLAN = 0x44                                           # planned kick = current kick field + 0x44

RETURNS = dict(L.RETURNS)
RETURNS[FN410] = None

KINDS = list(range(0x68, 0x7e))


# The jump tables of 0090ccc0 (the event code), 0x1300+ bytes past the jump
# that reads them: allowed past groups_p2l4's code-read guard.
JUMP_TABLES = (0x0090e784, 0x0090e7bf)


def guard_code_reads(mc):
    """groups_p2l4.guard_code_reads with 0090ccc0's jump tables allowed."""
    from unicorn import UC_HOOK_MEM_READ
    from unicorn.x86_const import UC_X86_REG_EIP

    def hook(uc, access, addr, size, value, _):
        eip = uc.reg_read(UC_X86_REG_EIP)
        if abs(addr - eip) > 0x1000 and not JUMP_TABLES[0] <= addr <= JUMP_TABLES[1]:
            mc.fault = f'reads code memory {addr:#x} as data from eip {eip:#x}'
            uc.emu_stop()
    mc.uc.hook_add(UC_HOOK_MEM_READ, hook, begin=0x00401000, end=oracle_lib.IMAGE_LO - 1)


class KickWorld(L4.EventWorld):
    def build(self):
        keep = L4.guard_code_reads
        L4.guard_code_reads = guard_code_reads
        try:
            super().build()
        finally:
            L4.guard_code_reads = keep


def snap(k):
    return type(f'KickSnap_{FN415:08x}_{k}', (KickWorld,), {'FN': FN415, 'K': k})


def gen_kick(rec, r, mode=None):
    w, m, mc = rec.w, rec.w.match, rec.mc
    out = reseed(rec, r, MATCH_RANDOM) if r.random() < 0.7 else scripted_draws(rec, r, MATCH_RANDOM, 24, 0.4)
    reseed(rec, r, COMMENTARY_RANDOM)
    p = r.choice(w.players) if r.random() < 0.6 else w.call['ecx']
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    mates = [q for q in w.players if mc.u32(q + 0x6c) == team and q != p] or w.players
    opps = [q for q in w.players if mc.u32(q + 0x6c) != team] or w.players
    L_, W_, cx = mc.i32(p + 0x78), mc.i32(p + 0x7c), mc.i32(p + 0x80)
    up = mc.u8(p + 0x5b)
    if r.random() < 0.1:
        up = 1 - up
        rec.i8(p + 0x5b, up)
    fy = L_ if up else 0                      # the end he attacks
    fwd = 1 if up else -1
    now = mc.i32(m + 0xb0)

    rec.i8(m + 0x41da8, 0 if r.random() < 0.05 else 1)
    kind = r.choice(KINDS * 2 + [0x6e, 0x6f, 0x69, 0x72, 0x75, 0x7b, 0x66, 0])
    if mode in ('offside', 'offside1'):
        kind = r.choice([0x66, 0x6b, 0x6d, 0x78, 0x7a, 0x6e, 0x69, 0x75, 0x7b])
    rec.i32(p + 0x8cc, kind)
    rec.i32(m + 0x1f8, r.choice([0, r.choice(w.players)]))
    rec.i16(p + 0x882, r.choice([0, 0, 1, 2, 4, 6, 7, mc.u16(p + 0x882)]))
    rec.i8(p + 0x8af, r.choice([0, 0, 1]))
    rec.i8(p + 0x8ad, r.choice([0, 1]))

    # where he stands, and the restart spot
    px = r.choice([r.randint(0, W_), cx + r.randint(-200, 200), r.randint(0, 60)])
    py = r.choice([r.randint(0, L_), fy - fwd * r.randint(0, 600), L_ - fy + fwd * r.randint(0, 500)])
    rec.i32(p + 0x48, px)
    rec.i32(p + 0x4c, py)
    if r.random() < 0.7:
        rec.i32(m + 0x6d0, px + r.randint(-30, 30))
        rec.i32(m + 0x6d4, py + r.randint(-30, 30))
    else:
        rec.i32(m + 0x6d0, r.choice([r.randint(0, W_), -r.randint(1, 50), r.randint(-3, 3)]))
        rec.i32(m + 0x6d4, r.choice([r.randint(0, L_), -r.randint(1, 50), r.randint(-3, 3)]))
    rec.i32(m + 0x6d8, r.choice([0, 0, 1, 2, r.randint(0, 30)]))
    rec.i32(p + 0x988, r.choice([now, now - 1, now - 3, r.randint(0, max(1, now))]))
    rec.i16(m + 6, r.choice([mc.u16(m + 6)] * 2 + [0xd8, 0xd9, 0xc8, 0xe0]))

    # the planned kick
    k = r.random()
    if k < 0.3:
        tx, ty = r.randint(0, W_), r.randint(0, L_)
    elif k < 0.55:
        tx, ty = cx + r.randint(-250, 250), fy - fwd * r.randint(0, 500)
    elif k < 0.7:
        tx, ty = px + r.randint(-300, 300), py + r.choice([r.randint(-300, 300), 199, 200, 201, -199, -200, -201])
    elif k < 0.85:
        tx, ty = cx + r.randint(-250, 250), L_ - fy + fwd * r.choice([r.randint(0, 500), 299, 300, 301, 449, 450, 451])
    else:
        tx, ty = r.randint(-20, W_ + 20), r.choice([r.randint(-40, -1), L_ + r.randint(1, 40), 0, L_])
    q = r.choice([0, 0, 0] + mates + opps[:3])
    if q and r.random() < 0.6:
        tx, ty = mc.i32(q + 0x48) + r.randint(-20, 20), mc.i32(q + 0x4c) + r.randint(-20, 20)
    dist = r.choice([r.randint(0, 900), r.randint(0, 200), r.randint(100, 500)])
    rec.i32(m + PLAN + 0x118, r.choice([mc.i32(m + PLAN + 0x118), 0, 1, 2, r.randint(0, 6)]))
    rec.i32(m + PLAN + 0x11c, tx)
    rec.i32(m + PLAN + 0x120, ty)
    rec.i32(m + PLAN + 0x124, r.choice([r.randint(0, 30), r.randint(0, 9), 10, 15, 16]))
    rec.i32(m + PLAN + 0x128, dist)
    rec.i32(m + PLAN + 0x138, r.choice([r.randint(0, 20), 3, 4, 8, 9]))
    rec.i32(m + PLAN + 0x13c, r.choice([mc.i32(m + PLAN + 0x13c), r.randint(20, 200), r.randint(50, 120)]))
    rec.i32(m + PLAN + 0x140, r.choice([mc.i32(m + PLAN + 0x140), r.randint(0, 100), 0]))
    rec.i8(m + PLAN + 0x144, r.choice([0, 0, 1]))
    rec.i32(m + PLAN + 0x14c, q)
    if q:
        rec.i16(q + 0x882, r.choice([0, 0, 1, mc.u16(q + 0x882)]))

    # the set-piece record and the restart flags
    rec.i32(m + 0x5ec0, r.choice([0, team, opp, opp, team]))
    rec.i32(m + 0x5ec4, r.choice(list(range(0, 17)) + [1, 4, 9]))
    rec.i32(m + 0x5ebc, r.choice([mc.u32(m + 0x5ebc)] * 3 + [team, opp]))
    rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) & ~0x200 | (0x200 if r.random() < 0.4 else 0))

    # the referee's pending advantage
    ref = mc.u32(m + 0x78)
    if ref:
        rec.i32(ref + 0x88, r.choice([0, r.choice(opps), r.choice(mates), r.choice(opps)]))
        rec.i32(ref + 0x90, r.choice([0x200, 0x200, 0, 0x100]))

    # marks
    rec.i32(m + 0x42408, r.choice([0, r.choice(w.players)]))
    rec.i32(m + 0x423f8, r.choice([0, r.choice(w.players)]))
    if r.random() < 0.3:
        rec.i8(team + 0x570, 1)
    # bytes the function clears or sets, given other values first
    rec.i8(p + 0x8ae, r.choice([0, 1, 1]))
    for z in r.sample(w.players, min(6, len(w.players))):
        rec.i8(z + 0x8a2, r.choice([0, 1, 1]))
        rec.i8(z + 0x8a1, r.choice([0, 1]))
    rec.i32(m + 0x1ec, r.choice([-1, 0, r.randint(0, 20)]))
    rec.i32(m + 0x42680, r.choice([0, 1, r.randint(0, 1 << 30)]))
    rec.i8(m + 0x4267f, r.choice([0, 1]))
    rec.i32(m + 0x42424, r.choice([0, 1, r.choice(w.players)]))
    rec.i8(m + 0x1f5, r.choice([0, 0, 1]))
    for t in (team, opp):
        rec.i32(t + 0x584, r.choice([mc.i32(t + 0x584), r.randint(0, 30), 7, 8, 9, 10, 11, 14, 21]))

    if mode == 'offside':
        # a team-mate or more deep in the attacked end, the kicker behind them
        line_y = mc.i32(m + 0x6d4)
        for t in r.sample(mates, min(len(mates), r.randint(1, 4))):
            rec.i32(t + 0x4c, fy - fwd * r.randint(5, 350))
            rec.i32(t + 0x48, r.randint(0, W_))
        py = fy - fwd * r.randint(250, 900)
        rec.i32(p + 0x4c, py)
        rec.i32(m + 0x6d4, py + r.randint(-20, 20))
        rec.i32(m + 0x6d0, px + r.randint(-20, 20))
        tgt = r.choice(mates)
        rec.i32(m + PLAN + 0x14c, r.choice([0, tgt, tgt]))
        ty = fy - fwd * r.randint(0, 400)
        rec.i32(m + PLAN + 0x120, ty)
        rec.i32(m + PLAN + 0x11c, r.randint(0, W_))
        kp = mc.u32(opp + 0x52c)
        if kp and r.random() < 0.7:
            rec.i32(kp + 0x4c, fy - fwd * r.randint(0, 60))
        _ = line_y
    if mode == 'offside1':
        # one team-mate past the others, the line (the target y) about 300
        # in front of him; +0x5ebc set to the side the officials' line test
        # needs (found by probing: the other team when +0x5b is set)
        rec.i32(m + 0x5ebc, opp if up else team)
        t = r.choice(mates)
        ty_t = fy - fwd * r.randint(5, 300)
        py = ty_t - fwd * r.randint(310, 800)
        rec.i32(p + 0x4c, py)
        for z in mates:
            if z != t:
                rec.i32(z + 0x4c, py - fwd * r.randint(0, 200))
        rec.i32(t + 0x4c, ty_t)
        rec.i32(t + 0x48, r.randint(0, W_))
        rec.i32(m + 0x6d4, py + r.randint(-10, 10))
        rec.i32(m + 0x6d0, px + r.randint(-10, 10))
        kp = mc.u32(opp + 0x52c)
        if kp:
            rec.i32(kp + 0x4c, fy - fwd * r.randint(0, 40))
        for z in opps:
            if z != kp and r.random() < 0.7:
                rec.i32(z + 0x4c, ty_t - fwd * r.choice([r.randint(-30, 30), r.randint(0, 150)]))
        rec.i32(m + PLAN + 0x14c, r.choice([0, t, t, r.choice(mates)]))
        rec.i32(m + PLAN + 0x120, r.choice([ty_t - fwd * 300 + r.randint(-2, 2), ty_t - fwd * r.randint(0, 500),
                                            py + fwd * r.randint(-2, 2)]))
        rec.i32(m + PLAN + 0x11c, r.randint(0, W_))
    if mode == 'setpiece':
        # the set-piece record of the other side and the far-box test
        rec.i32(m + 0x5ec0, r.choice([opp, opp, r.choice(w.players)]))
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x200)
        rec.i8(m + PLAN + 0x144, r.choice([1, 1, 0]))
        rec.i32(m + PLAN + 0x124, r.choice([9, 10, r.randint(0, 9)]))
        d = r.choice([179, 180, 181, r.randint(0, 300), 299, 300, 301])
        rec.i32(m + PLAN + 0x120, fy - fwd * d)
        rec.i32(m + PLAN + 0x11c, cx + r.choice([-221, -220, -219, 219, 220, 221, r.randint(-230, 230)]))
        if r.random() < 0.4:
            # 120 from the goal centre
            import math
            a = r.uniform(0.2, math.pi - 0.2)
            rr = r.choice([119, 120, 121, 122])
            rec.i32(m + PLAN + 0x11c, cx + int(round(rr * math.cos(a))))
            rec.i32(m + PLAN + 0x120, fy - fwd * int(round(rr * math.sin(a))))
    if mode == 'nobody':
        # no receiver, the target deep in the far end (the possession note
        # and the box mark +0x1f5)
        rec.i32(m + PLAN + 0x14c, 0)
        d = r.choice([r.randint(0, 600), 299, 300, 301, 449, 450, 451, 0x1c1, 0x1c2, 0x1c3])
        ty = r.choice([d, L_ - d])
        rec.i32(m + PLAN + 0x120, ty)
        rec.i32(m + PLAN + 0x11c, cx + r.choice([r.randint(-300, 300), -221, -220, -219, 219, 220, 221]))
        rec.i32(p + 0x4c, ty + r.choice([r.randint(-300, 300), 199, 200, 201, -199, -200, -201]))
        rec.i32(m + 0x5ebc, r.choice([team, opp]))
    if mode in ('own', 'frame'):
        # a kick at the goal frame (+-40 / +-41 of the centre x are the
        # posts, height 27 the bar): behind his own line ('own', the restart
        # and clearance codes 0x210d / 0x210e) or the far one ('frame')
        own = mode == 'own'
        gl = L_ - fy if own else fy                 # the goal line aimed at
        out_dir = -fwd if own else fwd              # beyond it
        if own:
            kind = r.choice([0x6e, 0x6e, 0x6b, 0x6c, 0x7c])
            rec.i32(p + 0x8cc, kind)
        rec.i32(m + 0x42410, r.choice([0, 0, r.choice(opps)]))
        rec.i32(p + 0x988, now - r.randint(5, 50))
        tx = cx + r.choice([-41, -40, 40, 41, r.randint(-45, 45), r.randint(-39, 39)])
        rec.i32(m + PLAN + 0x11c, tx)
        rec.i32(m + PLAN + 0x120, gl + out_dir * r.randint(1, 40))
        sx = r.choice([tx, tx, tx + r.randint(-30, 30)])
        sy = gl - out_dir * r.choice([r.randint(20, 250), r.randint(20, 80)])
        rec.i32(p + 0x48, sx)
        rec.i32(p + 0x4c, sy)
        rec.i32(m + 0x6d0, sx)
        rec.i32(m + 0x6d4, sy)
        rec.i8(p + 0x8af, r.choice([1, 1, 0]))
        rec.i32(m + 0x6d8, r.choice([0, 0, r.randint(0, 30)]))
        rec.i32(m + PLAN + 0x124, r.choice([r.randint(0, 30), 27, 26, 28, r.randint(0, 10)]))
        rec.i32(m + PLAN + 0x138, r.choice([0, r.randint(-5, 10), r.randint(0, 40)]))
        rec.i32(m + PLAN + 0x13c, r.choice([r.randint(20, 200), r.randint(50, 120)]))
        rec.i32(m + PLAN + 0x14c, r.choice([0, 0, 0, r.choice(w.players)]))
        rec.i8(m + 0x41da8, 1)
    return out + [(FN410, p, [])]


GROUPS = {}
for i, k in enumerate(range(0, 25, 2)):
    GROUPS[f'm4-p2l5e-kick-{i:02d}'] = (snap(k), gen_kick, 0.06)
for i, k in enumerate((1, 5, 9, 13, 17, 21)):
    GROUPS[f'm4-p2l5e-offside-{i:02d}'] = (snap(k), lambda rec, r: gen_kick(rec, r, 'offside'), 0.125)
for i, k in enumerate((3, 11, 19)):
    GROUPS[f'm4-p2l5e-nobody-{i:02d}'] = (snap(k), lambda rec, r: gen_kick(rec, r, 'nobody'), 0.05)
for i, k in enumerate((2, 6, 10, 16, 20, 24)):
    GROUPS[f'm4-p2l5e-offside1-{i:02d}'] = (snap(k), lambda rec, r: gen_kick(rec, r, 'offside1'), 0.125)
for i, k in enumerate((8, 12, 18)):
    GROUPS[f'm4-p2l5e-setpiece-{i:02d}'] = (snap(k), lambda rec, r: gen_kick(rec, r, 'setpiece'), 0.05)
for i, k in enumerate((0, 7, 14, 23)):
    GROUPS[f'm4-p2l5e-own-{i:02d}'] = (snap(k), lambda rec, r: gen_kick(rec, r, 'own'), 0.06)
for i, k in enumerate((4, 15, 22)):
    GROUPS[f'm4-p2l5e-frame-{i:02d}'] = (snap(k), lambda rec, r: gen_kick(rec, r, 'frame'), 0.05)


def gen_asis(rec, r):
    """The real sample the world was taken from, as recorded (its caller's
    stack leftovers aside), with the event-table stand-in: the 4a samples
    do not reproduce under check_samples.py, which has no event table."""
    return [(FN410, rec.w.call['ecx'], [])]


for k in range(25):
    GROUPS[f'm4-p2l5e-asis-{k:02d}'] = (snap(k), gen_asis, 0.0005)


# -- real call samples -> fixtures ----------------------------------------------

def write_real():
    """Replay the 4a samples of 0090e7c0 in the original; file the ones that
    reproduce as m4-p2l5e-real-<world>.json."""
    import check_samples
    from check_samples import Checker, world
    want = f'{FN415:08x}'
    ck = Checker()
    ok = bad = 0
    first = None
    out = collections.defaultdict(list)
    files = sorted(glob.glob(os.path.join(L.SAMPLES, '4a', '*.json')))
    docs = [(f, json.load(open(f))) for f in files]
    docs.sort(key=lambda d: d[1]['world_ref'])
    for f, doc in docs:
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
        wname = os.path.basename(ref)[:-5]
        group = f'm4-p2l5e-real-{wname}'
        doc = {'format': 2, 'exe': '4.1.5', 'group': group, 'world_ref': f'match-samples/{ref}', 'cases': cases}
        with open(os.path.join(oracle_lib.OUT, group + '.json'), 'w') as fh:
            json.dump(doc, fh, separators=(',', ':'))
    print(f'{want}: {ok} reproduce, {bad} do not' + (f' (first: {first})' if first else ''))


# -- branch coverage --------------------------------------------------------------

def cover(groups, n):
    """Conditional-branch coverage of 0090e7c0 over the groups (n cases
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
            p = state['prev']
            if p in jumps:
                seen.add((p, addr))
            state['prev'] = addr
        mc.uc.hook_add(UC_HOOK_CODE, hook, begin=FN415, end=FN415 + SIZE)
        faults = 0
        first = None
        for _ in range(n):
            case, err = rec.run(gen(rec, r))
            faults += case is None
            first = first or err
        print(f'{group}: {n} cases, {faults} faults' + (f' (first: {first})' if first else ''))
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
        groups = [g for g in argv[1].split(',') if g] if len(argv) > 1 and argv[1] != 'all' else list(GROUPS)
        n = int(argv[2]) if len(argv) > 2 else 200
        cover(groups, n)
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
