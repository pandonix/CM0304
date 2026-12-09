"""P3-G4 version-gate audit groups (round-4 rule): cases that put the
engine version (MATCH+6) on K-1, K and K+1 of a gate `ver OP K` on paths
where the gate decides, for gates whose K-1 or K+1 mutant no earlier case
killed.

Each group reuses the world and the generator of an existing group (named
in SPECS) and, after the generator has written its case, writes the
version again with one of the values given. The recorder's return kinds
come from the source group's module. Groups with a `tweak` also force the
other terms of the gate's condition (see the tweak's docstring).

    groups_p3g4v.py list        the groups and their sources
"""
import importlib
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

RETURNS = {}
GROUPS = {}

_MODS = {}


def _source(name):
    """(module, (world_cls, gen, weight)) of the existing group `name`."""
    import glob
    here = os.path.dirname(os.path.abspath(__file__))
    for f in sorted(glob.glob(os.path.join(here, 'groups_*.py'))):
        mn = os.path.basename(f)[:-3]
        if mn == __name__ or mn == 'groups_p3g4v':
            continue
        if mn not in _MODS:
            _MODS[mn] = importlib.import_module(mn)
        mod = _MODS[mn]
        if name in getattr(mod, 'GROUPS', {}):
            return mod, mod.GROUPS[name]
    raise KeyError(name)


def _wrap(mod, gen, versions, tweak, match_of):
    def g(rec, r):
        rec.returns = mod.RETURNS
        calls = gen(rec, r)
        m = match_of(rec, calls) if match_of else rec.w.match
        rec.i16(m + 6, r.choice(versions))
        if tweak:
            calls = tweak(rec, r, calls) or calls
        return calls
    return g


def _around(*ks):
    """K-1, K and K+1 of each gate constant given."""
    out = []
    for k in ks:
        out += [k - 1, k, k + 1]
    return out


def _others(rec, p):
    """The players of the other team than p's."""
    mc = rec.mc
    return [q for q in rec.w.players if mc.u32(q + 0x6c) != mc.u32(p + 0x6c)] or rec.w.players


def t_chance(rec, r, calls):
    """chance_value (008d2980, src/core/chance.js): the shot goes on past
    the early returns (the shooter is MATCH+0x1dc and the last player),
    and the terms next to each version gate are set true often: the shot
    kinds of the switch, the shooter's +0x988 equal to +0x944 within 8
    ticks of now, a long distance (+0x1b0 > 200), the keeper flags +0x1e8
    clear / +0x1e9 set with the shooter's +0x93c 0, a positive outA
    (team +0x580) and team +0x570 clear."""
    w, m, mc = rec.w, rec.w.match, rec.mc
    fn, ecx, args = calls[-1]
    team = args[0]
    sh = mc.u32(m + 0x42414) or r.choice(w.players)
    rec.i32(m + 0x42414, sh)
    rec.i32(m + 0x1dc, sh)
    rec.i32(m + 0x42420, sh)
    rec.i8(team + 0x27, r.choice([0, 1]))
    rec.i32(m + 0x1a0, r.choice([300, 0x12d, 0x12e, 0x130, 0x130, 0x12f, 0x12f, 0x132, 0x133, 0x134,
                                 0x135, 0x135, 0x13c]))
    now = mc.i32(m + 0xb0)
    if r.random() < 0.6:
        t = now - r.choice([0, 1, 5, 8])
        rec.i32(sh + 0x988, t)
        rec.i32(sh + 0x944, t)
    if r.random() < 0.6:
        rec.i32(m + 0x1b0, r.choice([201, 250, 299, 400, 600]))
        rec.i32(m + 0x1b8, r.choice([0x65, 0x97, 150, 300]))
    if r.random() < 0.7:
        rec.i32(sh + 0x93c, 0)
        rec.i8(m + 0x1e8, 0 if r.random() < 0.7 else 1)
        rec.i8(m + 0x1e9, 1)
    if r.random() < 0.7:
        rec.i32(team + 0x580, r.randint(1, 6000))
    if r.random() < 0.6:
        rec.i8(team + 0x570, 0)
    gk = mc.u32(m + (0x108fb - mc.i8(team + 0x27)) * 4)
    if gk and r.random() < 0.6:
        # the shot from inside the keeper's box, straight at his goal, by
        # an opponent, from no further than the shot's distance: the final
        # angle term keeps outB (else outB's positive part is dropped)
        them = _others(rec, gk)
        sh = r.choice(them)
        for o in (0x42414, 0x1dc, 0x42420):
            rec.i32(m + o, sh)
        gy = mc.i32(gk + 0x78) if mc.u8(gk + 0x5b) == 0 else 0
        x = mc.i32(gk + 0x80) + r.randint(-3, 3)
        y = gy + (r.randint(20, 120) if gy == 0 else -r.randint(20, 120))
        for o, v in ((0x1e0, x), (0x1e4, y), (0x1cc, x), (0x1d0, y)):
            rec.i32(m + o, v)
        rec.i32(m + 0x1b0, r.choice([300, 400, 600]))
        rec.i32(sh + 0x93c, 0 if r.random() < 0.7 else 1)
        rec.i8(m + 0x1e8, 1 if r.random() < 0.4 else 0)
        now = mc.i32(m + 0xb0)
        if r.random() < 0.5:
            t = now - r.choice([0, 1, 5, 8])
            rec.i32(sh + 0x988, t)
            rec.i32(sh + 0x944, t)
    return calls


def t_stops_play(rec, r, calls):
    """008d1940 (src/core/act-common.js stopsPlay): the kind 0x73, the one
    the version gate decides, in most cases."""
    fn, ecx, args = calls[-1]
    if r.random() < 0.7:
        calls[-1] = (fn, ecx, [0x73] + list(args[1:]))
    return calls


def t_note_foul(rec, r, calls):
    """008c6d20 (src/core/act-player.js noteFoul): a pending foul by the
    other team (+0x88), play on (MATCH+0x6c8 0x200 with nothing pending),
    its severity +0x98 at least the new one's, a card kind other than 7
    and 10; and so that the second test does not return the same 0, the
    referee not MATCH+0x78 or his kind +0x90 0x200."""
    w, m, mc = rec.w, rec.w.match, rec.mc
    fn, ref, args = calls[-1]
    args = list(args)
    q = args[0]
    if q and r.random() < 0.8:
        rec.i32(ref + 0x88, r.choice(_others(rec, q)))
        rec.i32(m + 0x6c8, 0x200)
        rec.i32(m + 0x423f8, 0)
        rec.i32(ref + 0x98, (args[6] + r.choice([0, 0, 1, 50])) & 0xffffffff)
        if (args[7] & 0xff) in (7, 10):
            args[7] = r.choice([0, 1, 2, 3])
        if r.random() < 0.5:
            rec.i32(ref + 0x90, 0x200)
        else:
            rec.i32(m + 0x78, 0)
    calls[-1] = (fn, ref, args)
    return calls


def t_constants(rec, r, calls):
    """00965ae0 (src/core/constants.js initEngineConstants): MATCH+0xa0f50,
    which only versions below 0xd2 clear, holding a value before the call."""
    m = rec.w.match
    if r.random() < 0.8:
        rec.i32(m + 0xa0f50, r.choice([1, 0x12345678, r.randint(1, 0xffffffff)]))
    return calls


def t_kick_away(rec, r, calls):
    """008f7b40 (src/core/kickout.js): the retries that go on until the
    spread passes 180 (a sure +0x8c8, wide +0xbe0 / +0xbe4 draws), where
    versions below 0xca keep retrying."""
    p = calls[-1][1]
    rec.i32(p + 0x8c8, 1300)
    rec.i32(p + 0xbe0, r.randint(10, 40))
    rec.i32(p + 0xbe4, r.randint(10, 40))
    return calls


def t_mentality(rec, r, calls):
    """0096af40 (src/core/mentality.js): the late "hold on" test with the
    version gate (0x880 set when few minutes are left, by version or when
    not behind): a computer manager in the first leg one goal down,
    MATCH+8 set so the minute (+0x6b4) and the minutes left (+0x6b8 -
    +0x6b4) are plain fields, late in the match with 1..12 left, equal
    player counts and +0x8cc <= -1."""
    mc = rec.mc
    g = calls[-1][1]
    match, team, opp = mc.u32(g + 0x68), mc.u32(g + 0x6c), mc.u32(g + 0x70)
    if r.random() < 0.8:
        rec.i8(g + 0x873, 0)
        rec.i32(g + 0x878, mc.u32(g + 0x878) & ~3)
        rec.i8(match + 8, 1)
        minute = r.choice([0x3d, 0x50, 0x55, 0x59])
        rec.i32(match + 0x6b4, minute)
        rec.i32(match + 0x6b8, minute + r.choice([1, 3, 5, 9, 12]))
        mine = r.choice([0, 1, 2])
        rec.i8(team + 4, mine)
        rec.i8(team + 0x4ac, 0)
        rec.i8(opp + 4, mine + 1)
        rec.i8(opp + 0x4ac, 0)
        rec.i32(team + 0x568, 11)
        rec.i32(opp + 0x568, 11)
        rec.i32(g + 0x8cc, r.choice([-1, -3]))
        rec.i32(g + 0x884, r.choice([0, 1, 5, 9]))
    return calls


def t_captain(rec, r, calls):
    """00967290 (src/core/start.js chooseCaptain, run by 0096cb00): a
    human manager (+0x878 & 3) and players with a +0x788 record whose
    +8 is in the manager's role list 7 (+0xcb8 + 7 * 0xc: count +0xc, entries at +8),
    so that the newer versions' bonus by list position applies."""
    mc = rec.mc
    g = calls[-1][1]
    team = mc.u32(g + 0x6c)
    if r.random() < 0.8:
        rec.i32(g + 0x878, (mc.u32(g + 0x878) & ~3) | r.choice([1, 2, 3]))
        cells = rec.w.cells                  # 0x40 bytes: the list at +0, the records' +8 at +0x18..
        ids = [r.randint(1, 0x7fffffff) for _ in range(4)]
        n = r.randint(1, 4)
        for k in range(4):
            rec.i32(cells + 4 * k, ids[k])
        l = g + 0xcb8 + 7 * 0xc               # role list 7
        rec.i32(l + 8, cells)
        rec.i16(l + 0xc, n)
        for k in range(4):
            rec.i32(cells + 0x18 + 4 * k, ids[r.randrange(4)])
        for i in range(mc.i8(team + 0x564)):
            p = mc.u32(team + 0x44c + 4 * i)
            if p and r.random() < 0.5:
                rec.i32(p + 0x788, cells + 0x10 + 4 * r.randrange(4))
    return calls


def t_post(rec, r, calls):
    """plot_bounce (0094cbb0 4.1.0, src/core/ball.js) off the frame: the
    RANDOM at a random read index of its world state instead of a fresh
    seed (the post headings then vary more), and with some wind
    (MATCH+0x58, kind +0x5c) and kick kind -1, so that spin builds up
    before the ball comes off the frame."""
    m = rec.w.match
    if calls and calls[0][0] == 0x009748f0:
        calls = calls[1:]
    rec.i32(m + 0x427b8 + 4 + 0x9c0, r.randint(1, 624))
    if r.random() < 0.6:
        rec.i8(m + 0x58, r.choice([5, 20, 50, 100, -30]))
        rec.i16(m + 0x5c, r.randint(0, 7))
        fn, ecx, args = calls[-1]
        args = list(args)
        args[13] = 0xffffffff
        calls[-1] = (fn, ecx, args)
    return calls


def t_post_far_right(rec, r, calls):
    """The far-left post case of groups_m3_ball mirrored to the right post
    (x about the goal centre, headings 360 - h, the bend negated), with
    t_post's draws and wind: the far post's redraw for a ball heading
    above 270 at the right post."""
    import groups_m3_ball as MB
    mc, b = rec.mc, rec.w.ball
    cx = mc.i32(b + 0x28)
    rec.i16(b + 0x3eec, (360 - mc.u16(b + 0x3eec)) % 360)
    fn, c, a = calls[-2]
    k = mc.i32(calls[-1][2][6])
    for i in range(k + 1):
        at = b + MB.PATH + 16 * i
        rec.i32(at, 2 * cx - mc.i32(at))
    a = list(a)
    a[0], a[2], a[4] = 2 * cx - a[0], 2 * cx - a[2], -a[4]
    calls[-2] = (fn, c, a)
    return t_post(rec, r, calls)


def _match_of_this(rec, calls):
    """The MATCH of the last call's `this` (+0x68)."""
    return rec.mc.u32(calls[-1][1] + 0x68)


# (tag, source group, versions, weight, tweak, match_of)
SPECS = [
    ('post-far-right', 'm3-ball-post-far-left', _around(0xce, 0xd2), 0.5, t_post_far_right, None),
    ('captain', 'm4-p3e3-instruct', _around(0xdb, 0xdc), 0.5, t_captain, _match_of_this),
    ('mood', 'm4-p3e3-mood', _around(0xdb), 0.5, t_mentality, _match_of_this),
    ('mood-b', 'm4-p3e3-mood-b', _around(0xdb), 0.5, t_mentality, _match_of_this),
    ('kick-away', 'm4-p2l-kick-away', [0xc9] * 3 + _around(0xca), 0.5, t_kick_away, None),
    ('constants', 'm2-constants', _around(0xd2), 0.5, t_constants, None),
    ('stops-play', 'm4-p2a-4a1-008d1940', _around(0xc9), 0.25, t_stops_play, lambda rec, calls: calls[-1][1]),
    ('note-foul', 'm4-p2a-4a2-008c6d20', _around(0xca), 0.5, t_note_foul, None),
    ('chance', 'm4-p2l-chance', _around(0xd9, 0xcd, 0xdb, 0xd5, 0xda), 1.0, t_chance, None),
    ('chance-b', 'm4-p2l-chance-b', _around(0xd9, 0xcd, 0xdb, 0xd5, 0xda), 0.5, t_chance, None),
]


def _build():
    for tag, src, versions, weight, tweak, match_of in SPECS:
        mod, (world_cls, gen, _w) = _source(src)
        GROUPS[f'm4-p3g4v-{tag}'] = (world_cls, _wrap(mod, gen, versions, tweak, match_of), weight)


_build()

if __name__ == '__main__':
    if sys.argv[1:2] == ['list']:
        for tag, src, versions, weight, *_ in SPECS:
            print(f'm4-p3g4v-{tag}\t{src}\t{",".join(hex(v) for v in versions)}\t{weight}')
