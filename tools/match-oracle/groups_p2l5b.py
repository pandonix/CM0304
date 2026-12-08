"""P2-L5b fixture groups: 0090ccc0 (4.1.0 00901d40), the commentary event
code of a player's kick, on cm0304.exe 4.1.5.

Worlds are real match states (call samples of copy/fixtures/match-samples/4a,
as in groups_p2l.py). Cases change the fields the function branches on: the
kick kind (+0x8cc), the MATCH kick record (target +0x11c / +0x120, distances
+0x124 / +0x128, +0x138, receiver +0x14c, +0x144), the restart spot
(+0x6d0 / +0x6d4 / +0x6d8), the ball's last touch and the player's place.

  groups_p2l5b.py samples          real samples of 0090ccc0 -> fixtures
  groups_p2l5b.py cover <group>[,<group>] [n]   branch coverage (union)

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
from groups_p2l import snap                           # noqa: E402

FN = 0x0090ccc0
FN410 = 0x00901d40
SIZE = 6852

RETURNS = dict(L.RETURNS)
RETURNS[FN410] = 'i16'

KINDS = list(range(0x68, 0x7e))


def pick_player(w, r):
    return r.choice(w.players) if r.random() < 0.85 else w.call['ecx']


def gen_kick_event(rec, r, focus=None):
    w, m, mc = rec.w, rec.w.match, rec.mc
    p = pick_player(w, r)
    others = [q for q in w.players if q != p]
    ball = mc.u32(m + 0x68)
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    L_, W, cx = mc.i32(p + 0x78), mc.i32(p + 0x7c), mc.i32(p + 0x80)
    up = r.randint(0, 1)
    rec.i8(p + 0x5b, up)
    goal_y = 0 if up else L_            # the original's "own goal line" choice in the spot tests
    far_y = L_ if up else 0
    now = mc.i32(m + 0xb0)
    if r.random() < 0.2:
        now = r.choice([0, 1, 5, r.randint(0, 6000)])
        rec.i32(m + 0xb0, now)

    rec.i8(m + 0x41da8, 0 if r.random() < 0.03 else r.choice([1, 1, r.randint(1, 255)]))
    kind = r.choice(KINDS * 3 + [0x6e, 0x6f, 0x70, 0x71, 0x69, 0x6a, 0x72, 0x66, 0x67, 0x7e, 0, r.randint(0, 0x200)])
    if focus is not None:
        kind = r.choice(focus)
    rec.i32(p + 0x8cc, kind)
    rec.i32(m + 0x1f8, r.choice([0, r.choice(w.players), r.choice(w.players)]))
    rec.i8(p + 0x8ad, r.choice([0, 0, 1]))
    rec.i8(p + 0x8af, r.choice([0, 0, 0, 1]))
    rec.i16(p + 0x882, r.choice([0, 0, 1, 2, 4, 6, 7, r.randint(0, 0xffff)]))

    # player's place
    rec.i32(p + 0x48, r.choice([r.randint(0, W), cx + r.randint(-150, 150), r.randint(0, 120), W - r.randint(0, 120)]))
    rec.i32(p + 0x4c, r.choice([r.randint(0, L_), r.randint(0, 200), L_ - r.randint(0, 200),
                                far_y + r.randint(-300, 300), goal_y + r.randint(-500, 500)]))
    rec.i32(p + 0x988, r.choice([now, now, now - 1, now - 2, now - 3, now - 4, now + 1, r.randint(-5, now + 5)]))

    # the ball's last touch and the restart spot (the "kept it" tests)
    rec.i32(ball + 0x3ef0, r.choice([opp, opp, team, 0]))
    rec.i32(ball + 0x3efc, r.choice([0, 0, 1]))
    rec.i32(ball + 0x3ef8, r.choice([now, now - 1, now + 1, now + r.randint(-50, 50), -1]))
    k = r.random()
    if k < 0.5:
        rec.i32(m + 0x6d0, cx + r.choice([r.randint(-60, 60), 40, 41, -40, -41, 50, 51, -50, -51]))
        rec.i32(m + 0x6d4, goal_y + r.choice([r.randint(-40, 40), 19, 20, -19, -20, 29, 30, -29, -30]))
    else:
        rec.i32(m + 0x6d0, r.randint(-20, W + 20))
        rec.i32(m + 0x6d4, r.randint(-20, L_ + 20))
    rec.i32(m + 0x6d8, r.choice([0, 1, 2, 3, r.randint(0, 40)]))
    rec.i32(m + 0xa0f5c, r.choice([0, 1, -1, r.randint(-200, 200), r.randint(-20000, 20000)]))
    if r.random() < 0.2:
        rec.i32(opp + 0x598, r.choice([0, 10000, r.randint(0, 10000), 9999, 1]))

    # the kick record
    rec.i32(m + 0x128, r.choice([r.randint(0, 800), 0x63, 0x64, 0x95, 0x96, 0x97, 0x9f, 0xa0, 0x12c, 0x12d,
                                 0x1c1, 0x1c2, r.randint(0, 200), r.randint(100, 300), r.randint(400, 700)]))
    rec.i32(m + 0x124, r.choice([r.randint(0, 30), 5, 6, 9, 10, 15, 16, 17, 18, r.randint(0, 6)]))
    rec.i32(m + 0x138, r.choice([r.randint(0, 20), 3, 4, 8, 9]))
    rec.i8(m + 0x144, r.choice([0, 0, 1]))
    q = r.choice([0, 0] + w.players)
    if r.random() < 0.15:
        q = p
    rec.i32(m + 0x14c, q)
    if q:
        rec.i16(q + 0x882, r.choice([0, 0, 1, r.randint(0, 0xffff)]))
        if r.random() < 0.5:
            # in the box at the far end (of q's own direction), near p's goal centre x
            qup = mc.u8(q + 0x5b)
            qL = mc.i32(q + 0x78)
            rec.i32(q + 0x48, mc.i32(q + 0x80) + r.randint(-230, 230))
            rec.i32(q + 0x4c, (qL - r.randint(0, 200)) if qup else r.randint(0, 200))
    # target point
    k = r.random()
    if k < 0.35:
        tx, ty = r.randint(-30, W + 30), r.randint(-30, L_ + 30)
    elif k < 0.55:
        tx = cx + r.randint(-250, 250)
        ty = far_y + (-r.randint(0, 500) if up else r.randint(0, 500))
    elif k < 0.7:
        tx = r.choice([r.randint(-5, 120), W - r.randint(-5, 120)])
        ty = far_y + (-r.randint(0, 200) if up else r.randint(0, 200))
    elif k < 0.85:
        px, py = mc.i32(p + 0x48), mc.i32(p + 0x4c)
        tx = px + r.choice([r.randint(-150, 150), 99, 100, 101, -99, -100, -101])
        ty = py + r.choice([r.randint(-150, 150), 99, 100, 101, -99, -100, -101])
    else:
        # past the end line (beyond y = 0 or the pitch length)
        tx = r.randint(-20, W + 20)
        ty = r.choice([r.randint(-60, -1), L_ + r.randint(1, 60), 0, L_])
    if q and r.random() < 0.3:
        tx, ty = mc.i32(q + 0x48) + r.randint(-20, 20), mc.i32(q + 0x4c) + r.randint(-20, 20)
    rec.i32(m + 0x11c, tx)
    rec.i32(m + 0x120, ty)
    rec.i32(m + 0x42410, r.choice([0, p, r.choice(w.players), r.choice(w.players)]))
    if r.random() < 0.3:
        rec.i8(p + 0x9bb, r.choice([0, 1]))
        rec.i32(p + 0x8b0, r.choice([0, 0, 1, r.randint(-5, 50)]))
    if r.random() < 0.2:
        rec.i32(p + 0x84, r.choice([r.randint(0, L_), mc.i32(m + 0x120) + r.randint(-3, 3)]))
    return [(FN410, p, [])]


def gen_focus(kinds):
    def g(rec, r):
        return gen_kick_event(rec, r, kinds)
    g.__name__ = 'gen_kick_event_focus'
    return g


GROUPS = {
    'm4-p2l5b-kick-event': (snap(FN, 0), gen_kick_event, 2.0),
    'm4-p2l5b-kick-event-b': (snap(FN, 10), gen_kick_event, 1.0),
    'm4-p2l5b-kick-event-c': (snap(FN, 20), gen_kick_event, 1.0),
    # the bit tables (no special kind) and the cross / corner tails
    'm4-p2l5b-kick-tables': (snap(FN, 5), gen_focus([0x66, 0x67, 0x78, 0x7a, 0x69, 0x6a, 0x72, 0x7e, 0]), 2.0),
    'm4-p2l5b-kick-restart': (snap(FN, 15), gen_focus([0x6e, 0x6f, 0x70, 0x71]), 0.5),
}


def gen_cross(rec, r):
    """Crosses (0x69 / 0x6a) with the bits their table reads: +0x988 at
    now (0x1000), long or very short (0x100 / 0x200), mostly no receiver
    (which skips the 008f6010 head count)."""
    calls = gen_kick_event(rec, r, [0x69, 0x6a])
    m, mc, p = rec.w.match, rec.mc, calls[-1][1]
    rec.i32(p + 0x988, mc.i32(m + 0xb0) + r.choice([0, 0, 0, -1, 1]))
    if r.random() < 0.7:
        rec.i32(m + 0x124, r.choice([r.randint(16, 40), r.randint(0, 5), r.randint(0, 5)]))
        rec.i32(m + 0x138, r.choice([0, 1, 2, 3, 4]))
    if r.random() < 0.7:
        rec.i32(m + 0x14c, 0)
    return calls


def gen_long(rec, r):
    """Long balls (+0x128 >= 450, +0x124 > 15, +0x144 clear) to a receiver
    in the far box, and the side tests around the kicker."""
    calls = gen_kick_event(rec, r, [0x66, 0x78, 0x7a, 0])
    m, mc, p = rec.w.match, rec.mc, calls[-1][1]
    rec.i32(m + 0x128, r.choice([0x1c2, r.randint(0x1c2, 900)]))
    rec.i32(m + 0x124, r.randint(16, 40))
    rec.i8(m + 0x144, 0)
    if r.random() < 0.5:
        rec.i32(p + 0x988, mc.i32(m + 0xb0))
    if r.random() < 0.5:
        px = mc.i32(p + 0x48)
        rec.i32(m + 0x11c, px + r.choice([-1, 1]) * r.randint(101, 300))
        rec.i32(m + 0x120, mc.i32(p + 0x4c) + r.randint(-99, 99))
    return calls


GROUPS.update({
    'm4-p2l5b-kick-cross': (snap(FN, 8), gen_cross, 2.5),
    'm4-p2l5b-kick-long': (snap(FN, 12), gen_long, 1.0),
})


def edge(r, L_, d):
    """y at distance d (+-1) from either end line."""
    return r.choice([d, L_ - d]) + r.choice([-1, 0, 1])


def gen_edges(rec, r):
    """One threshold of the function per case (found by mutation testing)."""
    k = r.randrange(11)
    focus = {0: [0x79], 3: [0x6b, 0x6c, 0x7c], 4: [0x6b, 0x6c, 0x7c], 5: [0x69, 0x6a, 0x72],
             8: [0x6e], 10: [0x72]}.get(k)
    calls = gen_kick_event(rec, r, focus)
    w, m, mc, p = rec.w, rec.w.match, rec.mc, calls[-1][1]
    ball = mc.u32(m + 0x68)
    L_, W, cx = mc.i32(p + 0x78), mc.i32(p + 0x7c), mc.i32(p + 0x80)
    q = mc.u32(m + 0x14c)
    if k == 0:                                  # kick kind 0x79 at tick 0
        rec.i32(m + 0xb0, 0)
        rec.i8(m + 0xaf, r.choice([0, r.randint(1, 255)]))
    elif k == 1:                                # last-touch time far ahead, no touch flag
        rec.i32(ball + 0x3efc, 0)
        rec.i32(ball + 0x3ef8, r.randint(0x01000000, 0x7fffffff))
        rec.i32(ball + 0x3ef0, 0)
    elif k == 2:                                # receiver 79..81 from the goal centre x, or at it
        q = q or r.choice(w.players)
        rec.i32(m + 0x14c, q)
        rec.i8(m + 0x144, 0)
        rec.i32(m + 0x128, r.randint(0, 0x9f))
        rec.i32(m + 0x124, r.randint(0, 9))
        for z in (p, q):
            rec.i32(z + 0x4c, edge(r, mc.i32(z + 0x78), r.randint(0, 170)))
        rec.i32(q + 0x48, cx + r.choice([-81, -80, -79, 79, 80, 81, 0, 0, r.randint(-60, 60)]))
        rec.i32(p + 0x48, cx + r.randint(-150, 150))
    elif k in (3, 4):                           # headings of exactly 90 / 270, targets on the touchlines
        px, py = mc.i32(p + 0x48), mc.i32(p + 0x4c)
        if k == 3:
            py = r.choice([r.randint(-40, -1), L_ + r.randint(1, 40)])
            rec.i32(p + 0x4c, py)
            tx, ty = px + r.choice([-1, 1]) * r.randint(20, 300), py + r.choice([0, 0, 1, -1, 10, -10])
        else:
            tx = r.choice([-1, 0, 1, W - 1, W, W + 1, r.choice([-1, 1]) * r.randint(0x10000, 0x7fffffff)])
            ty = r.choice([r.randint(-40, 0), L_ + r.randint(0, 40), -1, L_, L_ + 1,
                           r.choice([-1, 1]) * r.randint(0x10000, 0x7fffffff)])
        rec.i32(m + 0x11c, tx)
        rec.i32(m + 0x120, ty)
    elif k == 5:                                # near / far post distances tied
        side = r.choice([-1, 1])
        rec.i32(p + 0x48, cx + side * r.randint(1, 300))
        g = r.choice([20, 20, 60, 21, 19, -20, r.randint(-80, 80)])
        rec.i32(m + 0x11c, cx + side * g)
        rec.i32(m + 0x6d0, cx + 200)            # not the "kept it" result
        if r.random() < 0.7:
            rec.i32(m + 0x14c, 0)
    elif k == 6:                                # the far box edges for the IN_BOX bit
        q = q or r.choice(w.players)
        rec.i32(m + 0x14c, q)
        rec.i32(q + 0x48, mc.i32(q + 0x80) + r.randint(-150, 150))
        rec.i32(q + 0x4c, edge(r, mc.i32(q + 0x78), r.randint(0, 150)))
        rec.i32(p + 0x4c, r.randint(300, max(301, L_ - 300)))
        rec.i32(m + 0x11c, cx + r.choice([-221, -220, -219, 219, 220, 221, r.randint(-200, 200)]))
        rec.i32(m + 0x120, edge(r, L_, r.choice([179, 180, 181, r.randint(0, 170)])))
    elif k == 7:                                # 450 from the far end, beside a post
        rec.i32(m + 0x11c, cx + r.choice([-1, 1]) * r.randint(230, 330))
        rec.i32(m + 0x120, edge(r, L_, r.choice([449, 450, 451])))
    elif k == 8:                                # a restart 300 / 450 from his own end
        rec.i32(p + 0x4c, edge(r, L_, r.choice([299, 300, 301, 449, 450, 451])))
        rec.i16(p + 0x882, r.choice([0, 2, 4, 6]))
        rec.i32(m + 0x42410, 0)
    elif k == 9:                                # the touchline corner test (100 from a side)
        q = q or r.choice(w.players)
        rec.i32(m + 0x14c, q)
        side = r.choice([0, W])
        rec.i32(p + 0x48, abs(side - r.choice([98, 99, 100, 101, r.randint(0, 120)])))
        rec.i32(m + 0x11c, abs(side - r.choice([98, 99, 100, 101, r.randint(0, 120)])))
        rec.i32(m + 0x128, r.choice([0x95, 0x96, r.randint(0x96, 400)]))
        py = mc.i32(p + 0x4c)
        fwd = 1 if mc.u8(p + 0x5b) else -1
        ty = py + fwd * r.randint(101, 400)
        rec.i32(m + 0x120, ty)
        rec.i32(p + 0x84, r.choice([py, 0, L_, ty - fwd * r.randint(1, 50), ty + fwd * r.randint(1, 50)]))
        rec.i32(m + 0x6d0, cx + 200)
    else:                                       # a corner to a receiver about 200 away
        q = q or r.choice(w.players)
        rec.i32(m + 0x14c, q)
        rec.i32(q + 0x48, mc.i32(p + 0x48) + r.randint(-5, 5))
        rec.i32(q + 0x4c, mc.i32(p + 0x4c) + r.choice([-1, 1]) * r.randint(185, 215))
    return calls


GROUPS.update({
    'm4-p2l5b-kick-edges': (snap(FN, 3), gen_edges, 3.0),
})


# -- real call samples -> fixtures ----------------------------------------------

def write_real():
    """Replay the 4a samples of 0090ccc0 in the original; file the ones that
    reproduce as m4-p2l5b-real-<fn>-<world>.json."""
    import check_samples
    from check_samples import Checker, world
    want = f'{FN:08x}'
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
                c['calls'] = [dict(c['calls'][0], ret=oracle_lib.ret_value('i16', c['eax']))]
                out[doc['world_ref']].append(c)
            else:
                bad += 1
                first = first or f'{os.path.basename(f)}: {why}'
    for ref, cases in out.items():
        wname = os.path.basename(ref)[:-5]
        group = f'm4-p2l5b-real-{want}-{wname}'
        doc = {'format': 2, 'exe': '4.1.5', 'group': group, 'world_ref': f'match-samples/{ref}', 'cases': cases}
        with open(os.path.join(oracle_lib.OUT, group + '.json'), 'w') as fh:
            json.dump(doc, fh, separators=(',', ':'))
    print(f'{want}: {ok} reproduce, {bad} do not' + (f' (first: {first})' if first else ''))


def cover(groups, n):
    """Conditional-branch coverage of 0090ccc0 over the groups (n cases
    each, the generators' own seeds), as a union."""
    import random
    from unicorn import UC_HOOK_CODE
    from oracle_lib import Recorder, TargetMachine
    jumps = L.branches(FN, SIZE)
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
        mc.uc.hook_add(UC_HOOK_CODE, hook, begin=FN, end=FN + SIZE)
        faults = 0
        for _ in range(n):
            case, err = rec.run(gen(rec, r))
            faults += case is None
        print(f'{group}: {n} cases, {faults} faults')
    total = 2 * len(jumps)
    hit = sum(1 for a, (t, ft) in jumps.items() for d in (t, ft) if (a, d) in seen)
    missing = [f'{a:08x}{"T" if d == t else "F"}' for a, (t, ft) in sorted(jumps.items())
               for d in (t, ft) if (a, d) not in seen]
    print(f'{FN:08x}: branch directions {hit}/{total}')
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
