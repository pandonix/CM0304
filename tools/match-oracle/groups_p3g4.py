"""P3-G4 fixture groups: kinds 2, 3 and 4 of the 4c root 00928d20 (the
switch on the restart kind MATCH+0x5ec4), ported to
src/core/restart-kinds.js, on cm0304.exe 4.1.5. Builds on groups_p3g2.py
(the probe hook, the tail's setup) and groups_p3g3.py (the men, the cover
tool).

Each case runs the whole function for one restart kind (2, 3 or 4): the
prologue goes on to the switch (bit 0 of +0x882 clear), the kind's block
runs. The generators set what the blocks branch on: MATCH+0x1fc and the
restart flag of 008d1da0 (MATCH+0x6c8 bit 14), the side taking it
(MATCH+0x5ec0), the man p follows (+0xaa8: his action 0x19b, +0xac0,
+0x24 against the period, +0x8a6, his place near the spot), the
managers' set-piece men (+0x8dc / +0x8e0) and counts (+0x8c4 / +0x8c8,
+0x880), the role bits of +0x882 / +0x884, the order bits of +0xc74 and
the run selectors +0xb10 / +0xb14, p's own 0x19b run (+0x24 / +0x34),
the watched man's +0xc08, the team's runner +0x59c, the MATCH+0x423f8
man (+0x988, +0x8f4 0xcc) and the version around 0xd2.

  groups_p3g4.py cover [n] [blocks]   branch coverage of 00928d20 over
        the k2 / k3 / k4 groups (n cases per group)
  groups_p3g4.py coverall [n] [blocks]   the same over every group of
        00928d20 (P3-G2's, P3-G3's and these)
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p3g2 as G2                              # noqa: E402
import groups_p3g3 as G3                              # noqa: E402

RETURNS = G2.RETURNS

BITS882 = [2, 4, 8, 0x10, 0x20, 0x40, 0x80, 0x100, 0x200, 0x400, 0x800]


def roles(r):
    """A +0x882 word (bit 0 clear) with a few of the role bits."""
    v = 0
    for b in BITS882:
        if r.random() < 0.3:
            v |= b
    return v


def set_common(rec, r, w, mc, m, p, team, mates, opp):
    """The fields kinds 2, 3 and 4 share."""
    G3.set_men(rec, r, w, mc, m, p, team, mates, opp)
    rec.i32(team + 0x57c, r.choice([0, 1, 1, 1, 2, 3, -1]))
    for q in opp:
        if r.random() < 0.2:
            rec.i32(q + 0x8f4, r.choice([0x70d, 0x6a9]))
    if r.random() < 0.3:
        # the spot near an end or a touchline (the clamps to the pitch)
        L_, W_ = mc.i32(p + 0x78), mc.i32(p + 0x7c)
        rec.i32(m + 0x6e4, r.choice([r.randint(0, 60), L_ - r.randint(0, 60)]))
        if r.random() < 0.5:
            rec.i32(m + 0x6e0, r.choice([r.randint(0, 60), W_ - r.randint(0, 60)]))
    other = mc.u32(p + 0x70)
    g = mc.u32(team + 0x444)
    g2 = mc.u32(other + 0x444)
    rec.i8(m + 0x1fc, 1 if r.random() < 0.08 else 0)
    flags = mc.u32(m + 0x6c8)
    rec.i32(m + 0x6c8, (flags | 0x4000) if r.random() < 0.6 else (flags & ~0x4000))
    rec.i32(m + 0x5ec0, team if r.random() < 0.5 else other)
    rec.i16(p + 0x882, roles(r))
    if r.random() < 0.3:
        rec.i8(p + 0x884, r.choice([0, 0x20, 0x40]))
    # the man p follows
    fol = r.choice(opp + opp + [0])
    rec.i32(p + 0xaa8, fol)
    per = mc.u32(m + 0x78)
    sx, sy = mc.i32(m + 0x6e0), mc.i32(m + 0x6e4)
    if fol:
        rec.i32(fol + 0xac0, r.choice([0, 0, 0, 1]))
        rec.i32(fol + 0x8f4, r.choice([0x19b, 0x19b, 0x197, mc.i32(fol + 0x8f4), 0x70d, 0x6a9]))
        rec.i8(fol + 0x8a6, r.choice([1, 1, 1, 0]))
        rec.i16(fol + 0x882, roles(r))
        if per:
            rec.i32(fol + 0x24, mc.i32(per + 0xa0) + r.choice([-1, 0, 1, 50, -50]))
        L_ = mc.i32(p + 0x78)
        if r.random() < 0.8:
            d = r.choice([0, 30, 59, 61, 100, 149, 151, 199, 201, 249, 251, 400])
            rec.i32(fol + 0x48, sx + r.choice([-d, d, 0]))
            rec.i32(fol + 0x4c, r.choice([sy + r.choice([-d, d, 0]), r.randint(0, 460), L_ - r.randint(0, 460),
                                          r.randint(0, L_)]))
            rec.i32(fol + 0x38, mc.i32(fol + 0x48) + r.randint(-20, 20))
            rec.i32(fol + 0x3c, r.choice([mc.i32(fol + 0x4c) + r.randint(-20, 20), r.randint(0, 200),
                                          L_ - r.randint(0, 200), 179, 181, L_ - 179, L_ - 181]))
        if r.random() < 0.3:
            rec.i32(p + 0xac4, fol)
    # the managers' set-piece men
    for gg, side in ((g, [p, p, 0] + mates[:1]), (g2, [mc.u32(p + 0xac4), 0] + opp[:1])):
        if gg:
            rec.i32(gg + 0x8dc, r.choice(side))
            rec.i32(gg + 0x8e0, r.choice(side))
    if g:
        rec.i32(g + 0x8c4, r.choice([0, 1, 2]))
        rec.i32(g + 0x8c8, r.choice([0, 1, 2]))
        rec.i8(g + 0x880, r.choice([0, 0, 1]))
    # p's own run on 0x19b and the selectors of the runs
    if r.random() < 0.4:
        rec.i32(p + 0x8f4, r.choice([0x19b, 0x19b, 0x19c]))
        now = mc.i32(m + 0xb0)
        t0 = now - r.randint(0, 40)
        rec.i32(p + 0x24, t0)
        rec.i32(p + 0x34, t0 + r.choice([0, 2, 10, 40, 80]))
    for o in (0xb10, 0xb14):
        rec.i32(p + o, r.choice([0, 1, 2, 3, 4, 1, 2, 3]))
    x = r.random()
    if x < 0.6:
        c74 = r.choice([0x80, 0x100, 0x20, 0x200, 0x40, 0x40, 0x4000, 0x8000, 0x1000, 0x10000, 0x2000, 0x2000])
    elif x < 0.8:
        c74 = 0
    else:
        c74 = r.getrandbits(32)
    rec.i32(p + 0xc74, c74)
    w_ = mc.u32(p + 0xac4)
    if w_:
        rec.i32(w_ + 0xc08, r.choice([0, 1, 2, 5, 10, 20, -3, mc.i32(w_ + 0xc08)]))
        if r.random() < 0.5:
            rec.i16(w_ + 0x882, roles(r))
    # the team's runner
    rec.i32(team + 0x59c, r.choice([0, 0, p] + mates[:3]))
    q = mc.u32(team + 0x59c)
    if q and q != p:
        rec.i32(q + 0x894, r.choice([0, 0, p]))
        rec.i16(q + 0x898, roles(r))
    for o in (0xbf4, 0xba4):
        rec.i32(p + o, r.choice([-2, -1, 0, 5]))
    # the MATCH+0x423f8 man and the version
    rec.i32(m + 0x423f8, r.choice(w.players) if r.random() < 0.7 else 0)
    k = mc.u32(m + 0x423f8)
    if k:
        rec.i32(k + 0x988, mc.i32(m + 0xb0) - r.choice([15, 16, 17, 0, 100]))
        rec.i32(k + 0x8f4, r.choice([0xcc, 0xcc, mc.i32(k + 0x8f4)]))
    rec.i16(m + 6, r.choice([0xd1, 0xd2, 0xd3, 0xdc, mc.u16(m + 6)]))
    if r.random() < 0.4:
        rec.i32(team + 0x578, r.randint(0, mc.i32(p + 0x78)))
    if mc.u32(team + 0x52c) and r.random() < 0.4:
        rec.i32(mc.u32(team + 0x52c) + 0x4c, mc.i32(m + 0x6e4) + r.choice([-300, -100, -41, -40, 0, 40, 41, 100, 300]))


def own_end(mc, m, q):
    """True when q's side is MATCH+0x5ebc (the own-end tests of act-common)."""
    return mc.u32(m + 0x5ebc) == mc.u32(q + 0x6c)


def goal_180(rec, r, mc, p):
    """The followed man about 180 from the goal line of 00905080 (the
    step of goalDrift switches at 180), on the goal centre's x."""
    w = mc.u32(p + 0xaa8)
    if not w:
        return
    L_ = mc.i32(w + 0x78)
    d = r.choice([179, 180, 180, 181])
    rec.i32(w + 0x48, mc.i32(w + 0x80))
    rec.i32(w + 0x4c, L_ - d if mc.u8(w + 0x5b) else d)


def follow_199(rec, r, mc, m, p, team, opp):
    """Kind 4: p staying with the man he follows (0x199): the man on the
    pitch, not on the 0x19b run, not watched, in his far box and not near
    his own end; the manager's counts in order, a role bit 6 for p."""
    w = r.choice(opp)
    rec.i32(p + 0xaa8, w)
    rec.i32(p + 0xac4, 0)
    rec.i8(w + 0x8a6, 1)
    rec.i32(w + 0x8f4, r.choice([0x197, 0x70d, 0x6a9, 0x1c4]))
    rec.i32(w + 0xac0, 0)
    rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x4000)
    per = mc.u32(m + 0x78)
    if per:
        rec.i32(w + 0x24, mc.i32(per + 0xa0) + r.choice([0, 0, 1, 5]))
    rec.i16(p + 0x882, roles(r) | r.choice([2, 4, 6]))
    g = mc.u32(team + 0x444)
    if g:
        n = r.choice([0, 1, 2])
        rec.i32(g + 0x8c4, n)
        rec.i32(g + 0x8c8, n + r.choice([0, 1]))
    L_ = mc.i32(w + 0x78)
    d = r.randint(0, 179)
    y = L_ - d if own_end(mc, m, w) else d
    rec.i32(w + 0x3c, y)
    rec.i32(w + 0x4c, y + r.randint(-20, 20))
    rec.i32(w + 0x48, mc.i32(w + 0x80) + r.randint(-200, 200))
    if r.random() < 0.3:
        goal_180(rec, r, mc, p)
    # the clamps after the step: p's +0x84 line and the spot either side
    if r.random() < 0.5:
        rec.i32(p + 0x84, mc.i32(m + 0x6e4) + r.choice([-300, -250, -220, -200, 200, 220, 250, 300]))


def gen_kind(kinds):
    def gen(rec, r):
        calls, w, mc, m, p, team, mates, opp = G3.setup(rec, r)
        rec.i32(m + 0x5ec4, r.choice(kinds))
        rec.i8(p + 0xaa7, r.choice([0, 1]))
        set_common(rec, r, w, mc, m, p, team, mates, opp)
        x = r.random()
        if kinds == [4] and x < 0.1:
            # the set-piece figure 1 against a team figure of 1 (00904d70
            # reads +0xb08 / +0xb0c for kinds 3 and 4)
            rec.i32(m + 0x5ec0, team)
            rec.i32(p + 0xb08, 1)
            rec.i32(p + 0xb0c, 1)
            rec.i32(p + 0xac4, 0)
            # B0 rewrites +0x57c from the restart figure (009673b0, handed
            # the manager): make that figure 1 with the manager taking part
            g = mc.u32(team + 0x444)
            if g:
                rec.i8(g + 0x890, 1)
                mg = mc.u32(g + 0x68)
                if mg:
                    k = mc.i32(mg + 0x5ec4)
                    if k == 4:
                        t = mc.u32(mc.u32(g + 0x6c) + 0x444) if mc.u32(g + 0x6c) else 0
                        tgt = t + 0x8c4 if t else 0
                    else:
                        t = mc.u32(mc.u32(g + 0x70) + 0x444) if mc.u32(g + 0x70) else 0
                        tgt = (t + (0x8b0 if k in (1, 9, 10) else 0x8b8)) if t else 0
                    if tgt:
                        rec.i32(tgt, r.choice([1, 1, 0]))
            rec.i32(p + 0xc74, r.choice([0, 0x20, 0x1000]))
        elif kinds == [4] and x < 0.25:
            follow_199(rec, r, mc, m, p, team, opp)
        elif kinds == [4] and x < 0.4:
            # kind 4's runs of p's side: the side, the flag of 008d1da0, the
            # order bit of the run and its selector
            rec.i32(m + 0x5ec0, team)
            rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x4000)
            rec.i32(p + 0xc74, r.choice([0x40, 0x2000, 0x2040]))
            rec.i32(p + 0xb10, r.choice([1, 2, 3]))
            rec.i32(p + 0xb14, r.choice([1, 2, 3]))
            rec.i32(team + 0x57c, r.choice([-1, 0]))
            if r.random() < 0.5:
                rec.i32(p + 0x8f4, 0x1c4)
        if r.random() < 0.15:
            goal_180(rec, r, mc, p)
        return calls
    gen.__doc__ = f'restart kind {kinds[0]}'
    return gen


GEN = {'k2': gen_kind([2]), 'k3': gen_kind([3]), 'k4': gen_kind([4])}
GROUPS = {}
for _b, _gen in GEN.items():
    for _k in (0, 5):
        GROUPS[f'm4-p3g4-00928d20-{_b}-{_k}'] = (G2.snap_any(0x00926620, _k), _gen, 1.0)


def main(argv):
    oracle_lib.set_target('4.1.5')
    G2.fix_map()
    if argv[:1] in (['cover'], ['coverall']):
        # cover: the k2 / k3 / k4 groups; coverall: every group of
        # 00928d20 (P3-G2's, P3-G3's and these)
        n = int(argv[1]) if len(argv) > 1 else 500
        G3.GROUPS.update(GROUPS)
        if argv[0] == 'coverall':
            for k, v in G2.GROUPS.items():
                if k.startswith('m4-p3g2-00928d20-'):
                    G3.GROUPS[k] = v
        groups = [g for g in G3.GROUPS if argv[0] == 'coverall' or g in GROUPS]
        G3.cover(groups, n, argv[2].split(',') if len(argv) > 2 else None)
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
