"""P3-PM1 fixture groups: the post-match step of a played match on
cm0304.exe 4.1.5 (src/core/post-match.js).

  008ddb30 MATCH::after_match (the step's MATCH method, called by 0061a120)
  008fc320 MATCH_PLAYER after the match (morale, reputations, flags)
  009675a0 MATCH_MANAGER after the match (his reputations, relationships)
  009639e0 MATCH_TEAM after the match (the team's reputation)
  00963fa0 MATCH_TEAM relationship draw
  007761c0 competition kinds counted as cups (cdecl)

No traced or shadowed match calls them: they run after the driver returns.
Worlds are therefore whole matches at full time: the original's state when
its driver returned (whole_js.py run --dump-end, copy/wholejs/<dir>/
state-end.json.gz). On it the world puts
  * the competition (MATCH +0x18) and its nation record (+0x4c), database
    stand-ins of the replay (replay_pkm.Database, outside the heap), copied
    into the heap; the nation copy gets a vtable whose slot 2 (the uid) is
    `mov eax, [ecx + 4]; ret` (the stand-in's uid is kept at +4, as the
    replay's slot-2 handler answers it) and whose other slots trap (ud2);
  * msvcr71's _CIpow with the real-x87 result (groups_p3c2.real_pow, D4).
The JS entry (src/test/ports-pm1.js) serves the uid the same way.

A case is one call. Generators (each case keeps its generator's name in
"kind"):
  real     008ddb30 on the state as it is, other draws (reseed, scripted
           draws, draws on thresholds)
  after    008ddb30 with the list, minutes, ratings, the home byte and the
           match's competition fields moved
  player   008fc320 on a player of either list with his fields, his
           record, his teams', manager's and the match's fields moved onto
           the thresholds the code compares (some ratings far out of range,
           where the reputation gain's products wrap)
  floors   008fc320 in a class-1 match of a club with +0x630 set against
           a club of high reputation: the floors by competition kind
  manager  009675a0 (rating argument) likewise for a manager
  team     009639e0 (rating argument) likewise for a team
  rel      00963fa0 with random arguments
  cup      007761c0 on every competition kind and its neighbours
The m5-pm1-kill-* groups (gen_kill, P3-PM2) hold inputs aimed at the
mutants of the port that the mixes above left alive (see KILL_MIX).

  groups_pm1.py gen [n] [prefix]          fixtures copy/fixtures/match/m5-pm1-*.json (also the
                                          BIG_GROUPS gen_fixtures cannot hold; weight 0.2: n/5 cases)
  groups_pm1.py cover [n] [prefix]        branch directions per function over the groups
  groups_pm1.py end [dir-prefix]          008ddb30 on every copy/wholejs full-time state, as the game
                                          runs it: one-case fixture files in copy/pm1/end/ (run them with
                                          node tools/match-oracle/postmatch_check.js --fixtures copy/pm1/end)
  groups_pm1.py info                      the worlds' competition fields
"""
import base64
import gzip
import json
import os
import random
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p2l as L                                # noqa: E402
from machine import ROOT, HEAP                        # noqa: E402

WHOLEJS = os.path.join(ROOT, 'copy', 'wholejs')
STANDIN, STANDIN_END, STANDIN_OBJ = 0x0d000000, 0x0d800000, 0x2000

# 4.1.5 -> (4.1.0, size, return kind)
FNS = {
    0x008ddb30: (0x008d3360, 425, None),
    0x008fc320: (0x008f1b70, 5612, None),
    0x009675a0: (0x0095b160, 2517, None),
    0x009639e0: (0x00957680, 344, None),
    0x00963fa0: (0x00957c40, 206, None),
    0x007761c0: (0x0076f7d0, 222, 'u8'),
}
RETURNS = {a: k for a, _, k in FNS.values()}
AFTER, PLAYER, MANAGER, TEAM, REL, CUP = (FNS[f][0] for f in FNS)

UID_STUB = bytes.fromhex('8b4104c3')                  # mov eax, [ecx + 4]; ret
TRAP = bytes.fromhex('0f0b')                          # ud2

CUP_KINDS = [0x6a, 0x6b, 0x49, 0x2b, 0x2c, 0x2d, 0x2e, 0x2f, 0x30, 0x31, 0x32, 0x33, 0x34,
             0x4c, 0x4d, 0x4e, 0x4f, 0x50, 0x51, 0x52, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x5b,
             0x8a, 0x8b, 0x8c, 0x8d]
KINDS = CUP_KINDS + [6, 7, 8, 9, 0x11, 0x12, 0x13, 0x14, 0, 1, 5, 0x10, 0x15, 0x48, 0x4a, 0x89, 0x8e]


def load_state(d):
    with gzip.open(os.path.join(WHOLEJS, d, 'state-end.json.gz'), 'rt') as f:
        return json.load(f)


class PmWorld(oracle_lib.World):
    """A whole match at full time (state-end.json.gz of copy/wholejs/DIR)."""
    DIR = None

    def build(self):
        import groups_p3c2 as C2
        mc = self.mc
        doc = load_state(self.DIR)
        for a, hx in doc['image_changes']:
            mc.write(a, bytes.fromhex(hx))
        mc.write(HEAP, gzip.decompress(base64.b64decode(doc['heap'])))
        mc.brk = doc['brk']
        mc.sizes = {a: n for a, n in doc['sizes']}
        sb = gzip.decompress(base64.b64decode(doc['standin'][1]))
        sbase = doc['standin'][0]
        self.match = m = doc['match']
        # the stand-in records copied into the heap
        code = mc.alloc(0x10)
        mc.write(code, UID_STUB)
        mc.write(code + 8, TRAP)
        vt = mc.alloc(0x100)
        for k in range(0x40):
            mc.w32(vt + 4 * k, code if k == 2 else code + 8)
        self.uid_vt = vt

        def copy(a):
            if not (STANDIN <= a < STANDIN_END):
                return a
            o = a - sbase
            c = mc.alloc(STANDIN_OBJ)
            mc.write(c, bytes(sb[o:o + STANDIN_OBJ]).ljust(STANDIN_OBJ, b'\0'))
            return c
        comp = mc.u32(m + 0x18)
        self.comp = self.nation = 0
        if comp:
            self.comp = c = copy(comp)
            mc.w32(m + 0x18, c)
            nat = mc.u32(c + 0x4c)
            if nat:
                self.nation = n = copy(nat)
                mc.w32(n, vt)
                mc.w32(c + 0x4c, n)
        # a spare nation record for cases that give a competition one, and a
        # spare competition for worlds whose match has none (only its +0x4c
        # is read)
        self.spare_nation = n2 = mc.alloc(0x20)
        mc.w32(n2, vt)
        self.spare_comp = mc.alloc(0x60)
        self.teams = [mc.u32(m + 0x88), mc.u32(m + 0x8c)]
        self.managers = [mc.u32(t + 0x444) for t in self.teams]
        self.lists = []
        for t in self.teams:
            n = max(mc.u8(t + 0x528), mc.i8(t + 0x564), 0)
            ps = []
            for j in range(min(n, 0x20)):
                p = mc.u32(t + 0x4cc + 4 * j)
                if not p or not mc.u32(p + 0xc60):
                    break
                ps.append(p)
            self.lists.append(ps)
        self.players = [p for ps in self.lists for p in ps]
        C2.real_pow(mc)
        self.info = {'dir': self.DIR, 'comp': comp, 'nation': self.nation, 'cls': mc.i32(m + 0x44),
                     'kind': mc.i32(m + 0x34), 'w3e': mc.i16(m + 0x3e), 'x3d': mc.u8(m + 0x3d),
                     'c630': [mc.u8(t + 0x630) for t in self.teams], 'n564': [mc.i8(t + 0x564) for t in self.teams],
                     'n528': [mc.u8(t + 0x528) for t in self.teams], 'logger': mc.u32(m + 0x427a8)}


# -- helpers -----------------------------------------------------------------------------
def P_(r, p):
    return r.random() < p


def draws(rec, r, call, p=0.75):
    """Other draws for the call: a reseed, scripted draws (some 0) or draws
    placed on thresholds."""
    if not P_(r, p):
        return [call]
    k = r.random()
    if k < 0.55:
        L.reseed(rec, r, L.MATCH_RANDOM)
    elif k < 0.8:
        L.scripted_draws(rec, r, L.MATCH_RANDOM, k=40, zero=r.choice([0.2, 0.5, 0.8]))
    else:
        L.reseed(rec, r, L.MATCH_RANDOM)
        L.boundary_draws(rec, r, call, 2)
    return [call]


def near(r, *ks, spread=2):
    k = r.choice(ks)
    return k + r.randint(-spread, spread)


def fuzz_match(rec, r, p=0.6):
    """The competition fields the three functions read."""
    w, m = rec.w, rec.w.match
    if not P_(r, p):
        return
    if w.comp and P_(r, 0.12):
        rec.i32(m + 0x18, 0)
    elif not w.comp and P_(r, 0.3):
        rec.i32(m + 0x18, w.spare_comp)
        rec.i32(w.spare_comp + 0x4c, r.choice([0, w.spare_nation]))
    if P_(r, 0.6):
        rec.i32(m + 0x44, r.choice([0, 1, 1, 2, 2, 2, 3, 3, 4]))
    if P_(r, 0.25):
        rec.i8(m + 0x3d, r.choice([0, 1]))
    if P_(r, 0.6):
        rec.i16(m + 0x3e, r.choice([r.randint(0, 25), 15, 16, 17, 20, 21, r.randint(-5, 300)]))
    if P_(r, 0.6):
        rec.i32(m + 0x34, r.choice(KINDS))
    if P_(r, 0.4):
        rec.i32(m + 0x40, r.choice([1, 2, 5, 10, 20, 50, r.randint(1, 1000), -r.randint(1, 50)]))
    if P_(r, 0.3):
        rec.i8(m + 0x94, r.choice([0, 1]))


def fuzz_score(rec, r, p=0.5):
    """Goals (this match +0x4ac, an earlier leg +4) and the managers'
    expected margins, for ahead / behind / level and the margin test."""
    if not P_(r, p):
        return
    for t in rec.w.teams:
        rec.i8(t + 0x4ac, r.choice([0, 0, 1, 2, 3, r.randint(0, 9)]))
        if P_(r, 0.3):
            rec.i8(t + 4, r.choice([0, 1, 2, r.randint(-3, 5)]))
    for g in rec.w.managers:
        if P_(r, 0.5):
            rec.i32(g + 0x8d0, r.randint(-4, 4))
        if P_(r, 0.4):
            rec.i32(g + 0x8cc, r.randint(-4, 4))


def fuzz_team(rec, r, t, p=0.5):
    if not P_(r, p):
        return
    if P_(r, 0.5):
        rec.i16(t + 0x24, r.choice([near(r, 0x157c, 4000, 4500, 0x157d), r.randint(1, 10000), r.randint(-100, 12000)]))
    if P_(r, 0.4):
        rec.i8(t + 0x630, r.choice([0, 0, 1]))
    if P_(r, 0.3):
        rec.i8(t + 0x2c, r.choice([0, r.randint(-128, 127), r.randint(0, 150), near(r, 0, 100, 0x64)]))
    if P_(r, 0.3):
        rec.i8(t + 0x26, r.choice([0, 1]))
    if P_(r, 0.4):
        for o in (0x41c, 0x420, 0x424, 0x428):
            rec.i32(t + o, r.choice([0, r.randint(0, 6), r.randint(0, 20), r.randint(-3, 30)]))
    if P_(r, 0.3):
        rec.i8(mc_u32(rec, t + 0x628) + 9, r.randint(0, 25))


def mc_u32(rec, a):
    return rec.mc.u32(a)


def uids(rec):
    """Uids the code compares with each other: MATCH +0x20, the teams'
    +0x634, the nation's."""
    w, mc = rec.w, rec.mc
    out = [mc.u32(w.match + 0x20)] + [mc.u32(t + 0x634) for t in w.teams]
    if w.nation:
        out.append(mc.u32(w.nation + 4))
    return out


def fuzz_relations(rec, r, a, b):
    """A relationship entry of person a towards b (type 1 or 2, a value)."""
    mc = rec.mc
    n = mc.i8(a + 0x388)
    if n < 0 or n > 8:
        n = 0
    k = r.randint(0, 2)
    for i in range(k):
        e = a + 0x390 + 0x14 * (n + i)
        rec.i8(e, r.choice([1, 2, 3]))
        rec.i8(e + 2, r.randint(-128, 127))
        rec.i32(e + 4, mc.u32(b + 0xc) if P_(r, 0.8) else r.getrandbits(31))
    rec.i8(a + 0x388, n + k)


# -- generators ------------------------------------------------------------------------
def gen_real(rec, r):
    return draws(rec, r, (AFTER, rec.w.match, []), p=0.8)


def gen_after(rec, r):
    w, mc = rec.w, rec.mc
    fuzz_match(rec, r, 0.5)
    fuzz_score(rec, r, 0.4)
    for side, t in enumerate(w.teams):
        ps = w.lists[side]
        fuzz_team(rec, r, t, 0.3)
        if P_(r, 0.4) and ps:
            rec.i8(t + 0x564, r.choice([0, -1, r.randint(0, len(ps)), len(ps), min(len(ps), 11), r.randint(1, len(ps))]))
        for j, p in enumerate(ps):
            st = mc.u32(p + 0xc60)
            if P_(r, 0.08):
                rec.i16(p + 0x808, -1)
            if P_(r, 0.25):
                k = r.random()
                if k < 0.3:                              # played the whole match
                    rec.i8(st + 0x1d, 0); rec.i8(st + 0x21, 0); rec.i8(st + 0x1f, 0)
                elif k < 0.55:                           # came on
                    rec.i8(st + 0x1f, r.choice([0, r.randint(1, 120), r.randint(-128, 127)]))
                elif k < 0.8:                            # taken off
                    rec.i8(st + 0x1d, r.choice([0, r.randint(1, 120), r.randint(-128, 127)]))
                else:                                    # sent off
                    rec.i8(st + 0x21, r.choice([0, r.randint(1, 120), r.randint(-128, 127)]))
            if P_(r, 0.2):
                rec.i8(st + 0x22, r.choice([0, r.randint(0, 255), r.randint(5, 9)]))
    if P_(r, 0.2):                                       # no minutes for the away side
        for p in w.lists[1]:
            st = mc.u32(p + 0xc60)
            rec.i8(st + 0x1d, 0); rec.i8(st + 0x21, 0); rec.i8(st + 0x1f, 0)
            rec.i8(st + 0x22, r.choice([0, 7]))
        if P_(r, 0.5):
            rec.i32(w.match + 0xac, r.choice([0, 1]))
    return draws(rec, r, (AFTER, w.match, []), p=0.5)


def fuzz_player(rec, r, p):
    w, mc = rec.w, rec.mc
    st = mc.u32(p + 0xc60)
    m = w.match
    f = lambda q: P_(r, q)
    if f(0.7):
        rec.i32(p + 0xa8c, r.choice([near(r, 6000, 6500, 7000, 7500, 8000, 9000, 10000, spread=1),
                                     r.randint(5000, 11000), r.randint(-2000, 20000), r.randint(0, 10000)]
                                    # far outside a rating's range: the reputation gain's products wrap
                                    + ([r.randint(-2**21, -2**19), r.randint(2**19, 2**21)] if f(0.15) else [])))
    if f(0.3):
        rec.i8(p + 0xaa2, r.choice([0, 0, 1]))
    if f(0.3):
        rec.i8(p + 0xaa3, r.choice([0, 0, 1]))
    for o in (0x806, 0x808, 0x80a):
        if f(0.35):
            rec.i16(p + o, r.choice([r.randint(0, 10000), near(r, 0, 1000, 5000, 10000, spread=1), r.randint(-300, 10500)]))
    if f(0.3):
        rec.i16(p + 0x80e, r.choice([r.randint(0, 200), r.randint(-10, 300)]))
    if f(0.4):
        rec.i8(p + 0x818, r.choice([r.randint(-20, 20), r.randint(-128, 127)]))
    if f(0.4):
        rec.i8(p + 0x819, r.choice([r.randint(-20, 20), r.randint(-128, 127)]))
    if f(0.4):
        rec.i8(p + 0x833, r.choice([-1, 0, 1, 2, 3, 4, 5, 6, r.randint(-128, 127)]))
    if f(0.3):
        rec.i32(p + 0x848, r.choice([0, 0, 1, r.randint(0, 500)]))
    if f(0.4):
        rec.i16(p + 0x860, r.choice([-1, 0, r.randint(-500, 1000), r.randint(0, 2000)]))
    if f(0.35):
        u = uids(rec)
        rec.i32(p + 0x37c, r.choice(u + [r.getrandbits(31)]))
    if f(0.35):
        u = uids(rec)
        rec.i32(p + 0x380, r.choice(u + [r.getrandbits(31)]))
    if f(0.3):
        for o in (0x358, 0x368):
            rec.i32(p + o, r.choice([0, 1, 2, 3, r.randint(0, 10), r.randint(-50, 50)]))
    if f(0.4):
        rec.i32(p + 0x384, r.choice([r.randint(9, 40), 19, 20, 18, 9, 10]))
    if f(0.3):
        rec.i32(p + 0xb60, r.choice([r.randint(0, 3000), r.randint(0, 6000), r.randint(-100, 100)]))
    if f(0.3):
        rec.i32(p + 0xb98, r.choice([r.randint(0, 20), r.randint(-2, 50)]))
    if f(0.3):
        rec.i32(p + 0xbc8, r.choice([r.randint(0, 50), r.randint(-100, 400)]))
    if f(0.3):
        rec.i32(p + 0xbcc, r.choice([r.randint(0, 110), r.randint(95, 115), r.randint(-50, 200)]))
    if f(0.3):
        rec.i32(p + 0x868, mc.u32(p + 0x868) ^ (0x2000000 if f(0.6) else r.getrandbits(32)))
    if f(0.3):
        rec.i8(p + 0x830, r.choice([r.randint(0, 10), 10, 11, r.randint(11, 30)]))
    if f(0.5):
        for o in (0xe, 0x10, 0x11, 0x14, 0x16, 0x19, 0x1a):
            if f(0.4):
                rec.i8(st + o, r.choice([0, 0, 1, 2, r.randint(0, 5), r.randint(0, 255)]))
        for o in (0x1b, 0x1c):
            if f(0.4):
                rec.i8(st + o, r.choice([0, -1, 1, r.randint(-128, 127)]))
        if f(0.4):
            rec.i8(st + 0x1f, r.choice([0, r.randint(0, 120), near(r, 30, 45, 60, 75)]))
    if f(0.04):                                         # his team's list empty
        rec.i8(mc.u32(p + 0x6c) + 0x528, 0)
    if f(0.25):
        rec.i32(m + 0x4240c, r.choice([p, p, 0, r.choice(w.players)]))
    if f(0.25):
        rec.i32(m + 0x4267c, r.choice([p, p, 0, r.choice(w.players)]))
    if f(0.2):                                          # team-mates who count
        for q in w.players:
            if f(0.3):
                rec.i8(q + 0x774, r.choice([0, 1]))
    if f(0.25):
        g = mc.u32(mc.u32(p + 0x6c) + 0x444)
        rec.i16(g + 0x7e4, r.choice([r.randint(0, 10000), near(r, 5000)]))
        rec.i16(g + 0x7e6, r.choice([r.randint(0, 10000), near(r, 5000)]))
    if f(0.25):
        ref = mc.u32(m + 0x78)
        if ref:
            fuzz_relations(rec, r, p, ref)
            fuzz_relations(rec, r, ref, p)


def gen_player(rec, r):
    w = rec.w
    p = r.choice(w.players)
    fuzz_match(rec, r, 0.6)
    fuzz_score(rec, r, 0.5)
    for t in w.teams:
        fuzz_team(rec, r, t, 0.4)
    fuzz_player(rec, r, p)
    return draws(rec, r, (PLAYER, p, []), p=0.7)


def gen_manager(rec, r):
    w, mc = rec.w, rec.mc
    side = r.randrange(2)
    g = w.managers[side]
    fuzz_match(rec, r, 0.6)
    fuzz_score(rec, r, 0.5)
    for t in w.teams:
        fuzz_team(rec, r, t, 0.5)
    f = lambda q: P_(r, q)
    if f(0.1):                                          # class 2, kinds 0x11/0x12/0x14: L against +0x3e
        rec.i32(w.match + 0x44, 2)
        rec.i32(w.match + 0x34, r.choice([0x11, 0x12, 0x14]))
        rec.i8(w.match + 0x3d, r.choice([0, 1]))
        rec.i16(w.match + 0x3e, r.choice([r.randint(0, 25), r.randint(-3, 3)]))
    for o in (0x7d8, 0x7da, 0x7dc):
        if f(0.4):
            rec.i16(g + o, r.choice([r.randint(0, 10000), near(r, 0, 1000, 5000, 10000, spread=1), r.randint(-300, 10500)]))
    if f(0.3):
        rec.i8(g + 0x878, mc.u8(g + 0x878) ^ 1)
    u = uids(rec)
    if f(0.4):
        rec.i32(g + 0x37c, r.choice(u + [r.getrandbits(31)]))
    if f(0.4):
        rec.i32(g + 0x380, r.choice(u + [r.getrandbits(31)]))
    if f(0.3):
        for o in (0x358, 0x368):
            rec.i32(g + o, r.choice([0, 1, 2, r.randint(0, 10), r.randint(-50, 50)]))
    comp = mc.u32(w.match + 0x18)
    if comp and f(0.3):
        rec.i32(comp + 0x4c, r.choice([0, w.nation or w.spare_nation, w.spare_nation]))
    if f(0.3):
        rec.i32(w.spare_nation + 4, r.choice(u + [r.getrandbits(31)]))
    if f(0.3):
        for q in w.lists[side]:
            if f(0.3):
                rec.i8(q + 0x774, r.choice([0, 1]))
            if f(0.1):
                rec.i32(q + 0xc, mc.u32(g + 0xc))
    if f(0.04):                                         # his team's list empty
        rec.i8(mc.u32(g + 0x6c) + 0x528, 0)
    rating = r.choice([r.randint(-2000, 12000), r.randint(5000, 9000), near(r, 0, 7000, 8000), r.randint(-50000, 50000)])
    return draws(rec, r, (MANAGER, g, [rating]), p=0.7)


def gen_floors(rec, r):
    """008fc320, a club that counts (+0x630 set) in a weighty match of
    competition class 1 against a club of high reputation: the reputation
    floors by competition kind, their caps included."""
    w, mc = rec.w, rec.mc
    p = r.choice(w.players)
    own, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    m = w.match
    rec.i8(own + 0x630, 1)
    rec.i32(m + 0x44, 1 if P_(r, 0.9) else r.choice([0, 2]))
    rec.i16(m + 0x3e, r.choice([0x11, 0x12, 0x14, r.randint(0x10, 0x20)]))
    rec.i32(m + 0x34, r.choice([6, 7, 8, 9, 0x11, 0x12, 0x13, 0x14, 0x10, 0x15, r.choice(CUP_KINDS)]))
    rec.i16(opp + 0x24, r.choice([near(r, 0x157c, 0x157d), r.randint(0x157d, 10000), r.randint(8000, 0x7fff)]))
    fuzz_player(rec, r, p)
    rec.i32(p + 0xa8c, r.choice([near(r, 6500, 7000, 7500, 8000), r.randint(7000, 10000), r.randint(9000, 30000)]))
    for o in (0xaa2, 0xaa3):
        if P_(r, 0.7):
            rec.i8(p + o, 0)
    return draws(rec, r, (PLAYER, p, []), p=0.5)


def gen_team(rec, r):
    w = rec.w
    t = r.choice(w.teams)
    fuzz_match(rec, r, 0.7)
    fuzz_score(rec, r, 0.6)
    for x in w.teams:
        fuzz_team(rec, r, x, 0.6)
    rating = r.choice([r.randint(-2000, 12000), r.randint(5000, 9000), near(r, 0, 7000, 8000), r.randint(-50000, 50000)])
    return [(TEAM, t, [rating])]


def gen_rel(rec, r):
    w = rec.w
    t = r.choice(w.teams)
    n = r.choice([0, 1, 2, r.randint(0, 100), r.randint(0, 255), 0x80, 0xff])
    args = [r.randint(0, 255), r.randint(0, 255), n, r.getrandbits(32), r.randint(0, 255)]
    return draws(rec, r, (REL, t, args), p=0.6)


def gen_cup(rec, r):
    k = r.choice([r.choice(KINDS), r.randint(-2, 0x100), r.choice(CUP_KINDS) + r.choice([-1, 1]), r.getrandbits(32)])
    return [(CUP, 0, [k])]


# -- P3-PM2: inputs aimed at the mutants of src/core/post-match.js the mixes above
# left alive (whole-file mutation run). Each sets the fields one comparison or
# one product needs and leaves the rest random; the original decides.
RANDOM_ST = L.MATCH_RANDOM + 4                        # the MATCH RANDOM's state


def _cell(v, n):
    """A tempered value that rand(n), n > 0, turns into v (0 <= v < n)."""
    return min(-((-v << 31) // n), 0x7fffffff)


def far_index(rec, r):
    """Start the MATCH RANDOM far from a twist, so every draw of a call can
    be placed (L.probe_draws stops at a twist)."""
    rec.i32(rec.w.match + RANDOM_ST + 0x9c0, r.randint(300, 624))


def set_draw(rec, call, j, v, top=False):
    """Make the call's j-th draw on the MATCH RANDOM return v (moved into
    its range), from the lowest tempered value that gives v or (top) the
    highest. Returns the draws [(state, cell, n)] as probed before."""
    st0 = rec.w.match + RANDOM_ST
    ds = [d for d in L.probe_draws(rec, *call) if d[0] == st0]
    if j < len(ds) and ds[j][2] > 0:
        st, cell, n = ds[j]
        v = max(0, min(v, n - 1))
        y = (_cell(v + 1, n) - 1 if v + 1 < n else 0x7fffffff) if top else _cell(v, n)
        rec.i32(st + 4 * cell, L._untemper(y))
    elif j < len(ds) and ds[j][2] < 0:                 # rand(n), n < 0: n .. 0
        st, cell, n = ds[j]
        v = max(n, min(v, 0))
        rec.i32(st + 4 * cell, L._untemper(min((v << 31) // n, 0x7fffffff)))
    return ds


def score(rec, r, team, opp, d):
    """team d goals ahead of opp (behind for d < 0) in this match, no
    earlier leg."""
    b = r.randint(0, 2)
    rec.i8(team + 4, 0)
    rec.i8(opp + 4, 0)
    rec.i8(team + 0x4ac, b + max(d, 0))
    rec.i8(opp + 0x4ac, b + max(-d, 0))


def fresh_uid(rec, r, avoid=()):
    used = set(uids(rec)) | set(avoid)
    u = r.getrandbits(31)
    while u in used:
        u = r.getrandbits(31)
    return u


def has_comp(rec):
    m = rec.w.match
    if not rec.mc.u32(m + 0x18):
        rec.i32(m + 0x18, rec.w.spare_comp)
    return rec.mc.u32(m + 0x18)


def foreign(rec, r, p):
    """A match abroad for person p (player or manager): a competition, his
    club without +0x630, his two nation uids none of the match's, the
    teams' (+0x634) or the competition nation's."""
    has_comp(rec)
    rec.i8(rec.mc.u32(p + 0x6c) + 0x630, 0)
    for o in (0x37c, 0x380):
        rec.i32(p + o, fresh_uid(rec, r))


def not_singled(rec, r, p):
    """p neither the winning goal's scorer nor its provider."""
    w = rec.w
    for o in (0x4240c, 0x4267c):
        q = r.choice([0] + w.players)
        rec.i32(w.match + o, 0 if q == p else q)


def k_draw101(rec, r):
    """A relationship draw pair whose second draw is exactly 101 (the third
    draw's range is clamped to 100)."""
    w, mc = rec.w, rec.mc
    p = r.choice(w.players)
    fuzz_player(rec, r, p)
    score(rec, r, mc.u32(p + 0x6c), mc.u32(p + 0x70), r.randint(1, 3))
    rec.i32(p + 0xa8c, r.randint(9000, 12000))
    far_index(rec, r)
    call = (PLAYER, p, [])
    ds = set_draw(rec, call, 10 ** 6, 0)
    js = [j for j in range(1, len(ds)) if ds[j - 1][2] >= 1000 and ds[j][2] > 101]
    if js:
        j = r.choice(js)
        set_draw(rec, call, j - 1, 0)
        set_draw(rec, call, j, 101)
        set_draw(rec, call, j + 1, r.choice([99, 99, r.randint(0, 99)]), top=True)   # rand(100), not rand(101)
    return [call]


def k_draw_neg(rec, r):
    """The manager pair of 008fc320's relationship draws with a negative
    limit (the manager's reputations far below 5000) and a negative spread
    (the reputations fall): first draw -2 or lower, second -1."""
    w, mc = rec.w, rec.mc
    p = r.choice(w.players)
    fuzz_player(rec, r, p)
    own = mc.u32(p + 0x6c)
    score(rec, r, own, mc.u32(p + 0x70), r.randint(1, 3))
    rec.i32(w.match + 0x4267c, p)                     # the provider: draws whatever his rating
    rec.i32(w.match + 0x4240c, 0)
    rec.i32(p + 0xa8c, r.randint(1000, 6000))
    for o in (0x806, 0x808, 0x80a):
        rec.i16(p + o, r.randint(8000, 10000))
    g = mc.u32(own + 0x444)
    rec.i16(g + 0x7e4, r.randint(-30000, 0))
    rec.i16(g + 0x7e6, r.randint(-30000, 0))
    far_index(rec, r)
    call = (PLAYER, p, [])
    ds = set_draw(rec, call, 10 ** 6, 0)
    js = [j for j in range(len(ds) - 1) if ds[j][2] < -2 and ds[j + 1][2] < 0]
    if js:
        j = r.choice(js)
        set_draw(rec, call, j, r.randint(ds[j][2], -2))
        set_draw(rec, call, j + 1, -1)
    return [call]


def k_uid(rec, r):
    """009675a0: the competition nation's uid (even, or odd) equal to one of
    the manager's two nation uids, the teams' uids neither."""
    w, mc = rec.w, rec.mc
    side = r.randrange(2)
    g, own, opp = w.managers[side], w.teams[side], w.teams[1 - side]
    fuzz_match(rec, r, 0.4)
    fuzz_score(rec, r, 0.5)
    rec.i8(w.match + 0x3d, 0)
    comp = has_comp(rec)
    rec.i32(comp + 0x4c, w.spare_nation)
    u = fresh_uid(rec, r) & ~1 | (1 if P_(r, 0.2) else 0)
    rec.i32(w.spare_nation + 4, u)
    rec.i8(own + 0x630, 0)
    o1, o2, o3 = fresh_uid(rec, r, [u]), fresh_uid(rec, r, [u]), fresh_uid(rec, r, [u])
    a, b = r.choice([(u, o1), (o1, u), (u, u)])
    rec.i32(g + 0x37c, a)
    rec.i32(g + 0x380, b)
    rec.i32(own + 0x634, o2)
    rec.i32(opp + 0x634, o3)
    for o in (0x7d8, 0x7da, 0x7dc):
        if P_(r, 0.4):
            rec.i16(g + o, r.randint(0, 10000))
    rating = r.choice([r.randint(5000, 9000), r.randint(-2000, 12000)])
    return draws(rec, r, (MANAGER, g, [rating]), p=0.3)


def k_byte17(rec, r):
    """008fc320 in a friendly (no competition) whose MATCH byte +0x17, next
    to the competition pointer, is not zero."""
    w = rec.w
    p = r.choice(w.players)
    fuzz_match(rec, r, 0.5)
    fuzz_player(rec, r, p)
    rec.i32(w.match + 0x18, 0)
    rec.i8(w.match + 0x17, r.randint(1, 255))
    if P_(r, 0.7):
        rec.i8(rec.mc.u32(p + 0x6c) + 0x630, 0)
        for o in (0x37c, 0x380):
            rec.i32(p + o, fresh_uid(rec, r))
    return draws(rec, r, (PLAYER, p, []), p=0.3)


def k_cup2(rec, r):
    """008fc320, competition class 2, a cup kind or 0x11/0x12/0x14, a club
    without +0x630, often abroad: the floors on their thresholds (opponent
    reputation 5500, rating 7500/8000) and with low or negative
    reputations, so that floors of 0 or 1 show."""
    w, mc = rec.w, rec.mc
    m = w.match
    p = r.choice(w.players)
    own, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    fuzz_player(rec, r, p)
    has_comp(rec)
    rec.i8(own + 0x630, 0)
    rec.i8(m + 0x3d, r.choice([0, 0, 1]))
    rec.i32(m + 0x44, 2)
    rec.i32(m + 0x34, r.choice(CUP_KINDS + [0x11, 0x12, 0x14] * 4))
    rec.i16(m + 0x3e, r.choice([r.randint(0, 20), r.randint(-5, 25)]))
    if P_(r, 0.6):
        foreign(rec, r, p)
    rec.i16(opp + 0x24, r.choice([near(r, 0x157c, spread=2), r.randint(0x157c, 10000), r.randint(10000, 0x7fff)]))
    rec.i32(p + 0xa8c, r.choice([near(r, 7500, 8000, spread=2), r.randint(7000, 12000), r.randint(12000, 200000)]))
    for o in (0x806, 0x808, 0x80a):
        rec.i16(p + o, r.choice([r.randint(-300, 1500), r.randint(-3000, 0), r.randint(0, 10000)]))
    rec.i16(p + 0x80e, r.choice([r.randint(-50, 50), r.randint(0, 200)]))
    if P_(r, 0.6):
        rec.i32(m + 0x40, r.choice([r.randint(1, 50), r.randint(500, 5000), r.randint(-50, -1)]))
    for o in (0xaa2, 0xaa3):
        rec.i8(p + o, 0 if P_(r, 0.8) else 1)
    return draws(rec, r, (PLAYER, p, []), p=0.3)


def k_par(rec, r):
    """008fc320 with the rating on ten times the divisor +0x40 (or one
    below): the reputation gain d is 0 or -1; divisors large enough that
    the products wrap."""
    w = rec.w
    p = r.choice(w.players)
    fuzz_match(rec, r, 0.5)
    fuzz_player(rec, r, p)
    m40 = r.choice([r.randint(1, 100), r.randint(100, 1000), r.randint(20000, 200000), -r.randint(1, 100),
                    -r.randint(20000, 200000)])
    rec.i32(w.match + 0x40, m40)
    rec.i32(p + 0xa8c, 10 * m40 + r.choice([0, -1, 0, -1, 1, -2]))
    for o in (0x806, 0x808, 0x80a):
        if P_(r, 0.6):
            rec.i16(p + o, r.choice([r.randint(-300, 1500), r.randint(0, 10000)]))
    return draws(rec, r, (PLAYER, p, []), p=0.3)


def k_morale_lo(rec, r):
    """008fc320, a 'near goal' (+0xaa3) only, rating 6800..6999: the morale
    floor -5 against rating / 200 - 40 = -6; behind, a large fall."""
    w, mc = rec.w, rec.mc
    p = r.choice(w.players)
    own, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    fuzz_player(rec, r, p)
    rec.i8(p + 0xaa2, 0)
    rec.i8(p + 0xaa3, 1)
    rec.i32(p + 0xa8c, r.choice([r.randint(6800, 6999), r.randint(6600, 7200)]))
    not_singled(rec, r, p)
    v = r.randint(-14, 20)
    rec.i8(p + 0x818, v)
    rec.i8(p + 0x819, v if P_(r, 0.8) else r.randint(-20, 20))
    score(rec, r, own, opp, -r.randint(1, 3))
    for o in (0x41c, 0x420, 0x424, 0x428):
        rec.i32(own + o, r.randint(0, 30))
    rec.i32(p + 0xb98, r.choice([-1, 0, 0, 1, r.randint(0, 20)]))
    return draws(rec, r, (PLAYER, p, []), p=0.3)


def k_rep_c(rec, r):
    """008fc320, third reputation 10001 (or near) with an ability band that
    keeps it: the 10000 cap."""
    w = rec.w
    m = w.match
    p = r.choice(w.players)
    fuzz_match(rec, r, 0.3)
    fuzz_player(rec, r, p)
    rec.i8(m + 0x3d, 0)
    rec.i16(m + 0x3e, r.randint(0, 20))
    rec.i16(p + 0x80a, near(r, 10001, spread=1))
    rec.i16(p + 0x80e, r.randint(176, 250))
    rec.i32(p + 0xa8c, r.randint(12000, 30000))
    rec.i32(m + 0x40, r.randint(1, 50))
    return draws(rec, r, (PLAYER, p, []), p=0.3)


def k_rep_c_step(rec, r):
    """008fc320 with a negative weight L (MATCH +0x3e -6..-20): the third
    reputation's step band is upside down (upper end below the lower); the
    ability band puts the value exactly on the step's lower end."""
    w, mc = rec.w, rec.mc
    m = w.match
    p = r.choice(w.players)
    fuzz_player(rec, r, p)
    has_comp(rec)
    rec.i8(m + 0x3d, 0)
    rec.i32(m + 0x44, r.choice([0, 4, 5]))
    rec.i16(m + 0x3e, -r.randint(6, 20))
    while True:
        c = r.randint(2000, 10000)
        g = 2000 - int(c / 10)
        lo = c - int(g * 500 / 1000)
        if lo % 50 == 0:
            break
    rec.i16(p + 0x80a, c)
    rec.i32(m + 0x40, r.randint(1, 20))
    if P_(r, 0.5):                                     # held at the band's top
        rec.i16(p + 0x80e, lo // 50 - 25)
        rec.i32(p + 0xa8c, r.randint(20000, 100000))
    else:                                              # lifted to the band's bottom
        rec.i16(p + 0x80e, lo // 50 + 200)
        rec.i32(p + 0xa8c, r.randint(-100000, 5000))
    return draws(rec, r, (PLAYER, p, []), p=0.3)


def k_young(rec, r):
    """008fc320, the club's pull on a young player's first reputation
    (+0x630 clear, L > 10) with that reputation negative, and floors that
    wrapped negative (opponent reputation 20000+, rating 100000+)."""
    w, mc = rec.w, rec.mc
    m = w.match
    p = r.choice(w.players)
    own, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    fuzz_player(rec, r, p)
    has_comp(rec)
    rec.i8(own + 0x630, 0)
    rec.i8(m + 0x3d, 0)
    rec.i32(m + 0x44, 2)
    rec.i32(m + 0x34, r.choice(CUP_KINDS + [0x11, 0x12, 0x14] * 4))
    rec.i16(m + 0x3e, r.randint(11, 20))
    rec.i16(opp + 0x24, r.randint(20000, 0x7fff))
    rec.i32(p + 0xa8c, r.randint(100000, 250000))
    rec.i32(m + 0x40, r.randint(1, 20))
    rec.i16(p + 0x808, r.randint(-3000, -700))
    rec.i16(p + 0x80e, r.randint(-10, 40))
    rec.i8(p + 0x833, r.choice([-1, 0, 6, 7, 1, 2, 3, 4, 5, -128, 127]))
    rec.i32(p + 0x384, r.randint(9, 30))
    rec.i8(p + 0xaa2, 0)
    rec.i8(p + 0xaa3, 0)
    if P_(r, 0.5):
        rec.i16(own + 0x24, r.randint(-2000, 0x7fff))
    return draws(rec, r, (PLAYER, p, []), p=0.3)


def k_scorer(rec, r):
    """008fc320: the scorer of the winning goal, rating 7999/8000/8001,
    his team ahead (the relationship draws run)."""
    w, mc = rec.w, rec.mc
    p = r.choice(w.players)
    fuzz_player(rec, r, p)
    rec.i32(w.match + 0x4240c, p)
    q = r.choice([0] + w.players)
    rec.i32(w.match + 0x4267c, 0 if q == p else q)
    rec.i32(p + 0xa8c, near(r, 8000, spread=1))
    score(rec, r, mc.u32(p + 0x6c), mc.u32(p + 0x70), r.randint(1, 3))
    return draws(rec, r, (PLAYER, p, []), p=0.3)


def relation_limit(c94, c2c):
    """The base limit of the relationship draws (as 008fc320 / 009675a0
    compute it), for the search below."""
    if c94:
        return 50000
    if c2c == 0:
        return 250000
    v = min(max(150 - c2c, 50), 150)
    return v * 250000 // 150


def k_l2(rec, r):
    """008fc320: the second relationship draw's limit (base limit less
    x358^2 * x368^2 * L / 10) exactly 999, 1000 or 1001 (its floor is
    1000). A search over the inputs of the limit."""
    w, mc = rec.w, rec.mc
    m = w.match
    p = r.choice(w.players)
    own, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    fuzz_player(rec, r, p)
    target = r.choice([999, 999, 1000, 1001])
    for _ in range(200000):
        c94 = P_(r, 0.3)
        c2c = r.choice([0, r.randint(-128, 127)])
        aa2, aa3 = r.choice([(0, 0), (1, 0), (0, 1)])
        role = r.choice(['scorer', 'provider', 'none'])
        g848 = r.choice([0, 1])
        games = r.choice([0, 1, 2, r.randint(3, 255)])
        L_ = r.randint(1, 20)
        lim = relation_limit(c94, c2c)
        lim //= 5 if aa2 else (2 if aa3 else 1)
        lim //= 3 if role == 'scorer' else (2 if role == 'provider' else 1)
        lim //= 2 if g848 == 0 else 1
        if games > 2:
            lim //= games - 1
        n = lim - target
        if n < 0:
            continue
        # x358^2 * x368^2 * L / 10 == n: x368 = 1, x358^2 in [10n / L, (10n + 9) / L]
        lo, hi = -(-10 * n // L_), (10 * n + 9) // L_
        x = int(lo ** 0.5)
        while x * x < lo:
            x += 1
        if x * x <= hi and x < 46000:
            break
    else:
        return draws(rec, r, (PLAYER, p, []), p=0.3)
    has_comp(rec)
    rec.i8(m + 0x3d, 0)
    rec.i32(m + 0x44, 0)
    rec.i16(m + 0x3e, L_)
    rec.i8(m + 0x94, int(c94))
    rec.i8(own + 0x2c, c2c)
    rec.i8(p + 0xaa2, aa2)
    rec.i8(p + 0xaa3, aa3)
    rec.i32(m + 0x4240c, p if role == 'scorer' else 0)
    rec.i32(m + 0x4267c, p if role == 'provider' else 0)
    rec.i32(p + 0x848, g848)
    rec.i8(mc.u32(p + 0xc60) + 0xe, games)
    rec.i32(p + 0xa8c, r.randint(9000, 12000))
    rec.i32(p + 0x358, r.choice([x, -x]))
    rec.i32(p + 0x368, r.choice([1, -1]))
    rec.i16(p + 0x860, r.randint(0, 1000))
    score(rec, r, own, opp, r.randint(1, 3))
    far_index(rec, r)
    call = (PLAYER, p, [])
    # rand(1000) and rand(999) differ by one at the low end of a value's
    # bucket: the pair's second draw on that value decides "second > first"
    ds = set_draw(rec, call, 10 ** 6, 0)
    js = [j for j in range(len(ds) - 1) if ds[j][2] == 1000 and ds[j + 1][2] > 2]
    if js and target == 999:
        j = js[-1]
        v = r.randint(1, min(999, ds[j + 1][2] - 1))
        set_draw(rec, call, j, v)
        set_draw(rec, call, j + 1, v)
    return [call]


def k_minute(rec, r):
    """008fc320 with the match clock moved (MATCH +8, +0x38, +0xac, +0x6b4,
    +0x6c8, +0x4277c: the minute shown, odd ones too, from the tick) and
    the record's flags +0x2c (and the byte before) set: the 'worked hard'
    flags by minutes played."""
    w, mc = rec.w, rec.mc
    m = w.match
    p = r.choice(w.players)
    fuzz_player(rec, r, p)
    rec.i32(m + 0x6c8, r.choice([0x40, 0x80, 0x60, 0x20, 0x8000000, 0x8, 0, 0x70, 0x30, 0xa0, r.getrandbits(32)]))
    rec.i8(m + 8, r.choice([0, 0, 1]))
    rec.i32(m + 0x6b4, r.randint(0, 130))
    rec.i32(m + 0xac, r.choice([r.randint(0, 3000), r.randint(0, 60000), r.randint(0, 600)]))
    rec.i32(m + 0x38, r.choice([0, 1, 0x80, 0x81, r.getrandbits(8)]))
    rec.i8(m + 0x4277c, r.randint(0, 130))
    st = mc.u32(p + 0xc60)
    rec.i8(st + 0x1f, r.choice([0, 0, r.randint(0, 40)]))
    rec.i8(p + 0x830, r.randint(0, 20))
    rec.i32(p + 0xb60, r.choice([r.randint(0, 6000), r.randint(0, 2500)]))
    if P_(r, 0.8):
        rec.i8(st + 0x2b, r.randint(0, 255))
        rec.i32(st + 0x2c, r.getrandbits(32) & ~0x17)
    return draws(rec, r, (PLAYER, p, []), p=0.3)


def k_mgr_db(rec, r):
    """009675a0 abroad with L = 20 and second reputation 12000..13999: the
    divisor's floor of 4 against 5; the rating just below ten times
    +0x40, so the reputations fall a little."""
    w, mc = rec.w, rec.mc
    m = w.match
    side = r.randrange(2)
    g, own, opp = w.managers[side], w.teams[side], w.teams[1 - side]
    comp = has_comp(rec)
    rec.i8(m + 0x3d, 0)
    rec.i32(m + 0x44, r.choice([0, 1, 2, 4]))
    rec.i32(m + 0x34, r.choice(KINDS))
    rec.i16(m + 0x3e, r.randint(20, 40))
    rec.i32(comp + 0x4c, r.choice([0, w.spare_nation]))
    foreign(rec, r, g)
    for t in (own, opp):
        rec.i32(t + 0x634, fresh_uid(rec, r, [mc.u32(g + 0x37c), mc.u32(g + 0x380)]))
    rec.i16(g + 0x7d8, r.randint(12000, 13999))
    for o in (0x7da, 0x7dc):
        if P_(r, 0.5):
            rec.i16(g + o, r.randint(0, 14000))
    b = r.randint(0, 25)
    rec.i8(mc.u32(own + 0x628) + 9, b)
    rec.i8(mc.u32(opp + 0x628) + 9, b)
    rec.i32(g + 0x8d0, 0)
    m40 = r.randint(100, 1000)
    rec.i32(m + 0x40, m40)
    rating = 10 * m40 - r.randint(0, 1200)
    return draws(rec, r, (MANAGER, g, [rating]), p=0.3)


def mgr_setup(rec, r, side=None):
    """A manager, his team and the opponent; the match's +0x3d clear (else
    009675a0 returns at once), a competition, no margin adjustment of the
    rating (equal +0x628 bytes, expected margin 0)."""
    w, mc = rec.w, rec.mc
    side = r.randrange(2) if side is None else side
    g, own, opp = w.managers[side], w.teams[side], w.teams[1 - side]
    has_comp(rec)
    rec.i8(w.match + 0x3d, 0)
    b = r.randint(0, 25)
    rec.i8(mc.u32(own + 0x628) + 9, b)
    rec.i8(mc.u32(opp + 0x628) + 9, b)
    rec.i32(g + 0x8d0, 0)
    return g, own, opp


def k_mgr_par(rec, r):
    """009675a0 with the rating on ten times +0x40 (or one below): d is 0
    or -1; divisors large enough that the products wrap."""
    w = rec.w
    fuzz_match(rec, r, 0.4)
    g, own, opp = mgr_setup(rec, r)
    m40 = r.choice([r.randint(1, 100), r.randint(100, 1000), r.randint(20000, 200000), -r.randint(1, 100),
                    -r.randint(20000, 200000)])
    rec.i32(w.match + 0x40, m40)
    for o in (0x7d8, 0x7da, 0x7dc):
        if P_(r, 0.6):
            rec.i16(g + o, r.choice([r.randint(-300, 1500), r.randint(0, 10000)]))
    return draws(rec, r, (MANAGER, g, [10 * m40 + r.choice([0, -1, 0, -1, 1, -2])]), p=0.3)


def mgr_rep_c(m40, L, c, rating, c630):
    """The third reputation 009675a0 reaches before its step band (the
    search's model; the original decides the case)."""
    def div(a, b):
        q = abs(a) // abs(b)
        return q if (a < 0) == (b < 0) else -q
    d = div((rating - 10 * m40) * 13, 10)
    k = div((div(L, 2) + 5) * d * 50, 1000)
    q = div(L * rating * 25, m40)
    if d < 0:
        q = div(q * rating, m40 * 10)
    n = max(k + c, q)
    steps = max(div(c, 1000) + 16, 0x15)
    dc = steps - L if c630 else 0xcd - 10 * L
    n = div((dc - 1) * c + n, dc)
    cap = 300 * L + 4000
    if n >= max(cap, c):
        n = max(cap, c)
    return n


def k_mgr_c_step(rec, r):
    """009675a0 with a negative weight L (-6..-20): the third reputation's
    step band upside down, the value exactly on its lower end."""
    w = rec.w
    m = w.match
    g, own, opp = mgr_setup(rec, r)
    rec.i32(m + 0x44, r.choice([0, 4]))
    for _ in range(300):
        L_ = -r.randint(6, 20)
        if L_ in (-10, -11):
            continue
        c = r.randint(1000, 10000)
        gc = 2000 - int(c / 10)
        lo = c - int(gc * 500 / 1000)
        m40 = r.randint(1, 1000)
        c630 = r.choice([0, 1])
        steps = max(c // 1000 + 16, 0x15)
        dc = steps - L_ if c630 else 0xcd - 10 * L_
        f = int(L_ / 2) + 5
        # nC = ((dC - 1) c + c + k) / dC = lo  ->  k ~ (lo - c) dC;  k ~ f d / 20;  d ~ 1.3 (rating - 10 m40)
        k = (lo - c) * dc
        mid = 10 * m40 + int(k * 20 / f / 1.3)
        hit = [x for x in range(mid - 400, mid + 400) if mgr_rep_c(m40, L_, c, x, c630) == lo]
        if hit:
            rating = r.choice(hit)
            break
    else:
        return draws(rec, r, (MANAGER, g, [r.randint(-2000, 12000)]), p=0.3)
    rec.i16(m + 0x3e, L_)
    rec.i32(m + 0x40, m40)
    rec.i16(g + 0x7dc, c)
    rec.i8(own + 0x630, c630)
    return draws(rec, r, (MANAGER, g, [rating]), p=0.3)


def k_mgr_big_l(rec, r):
    """009675a0, class 2, kind 0x11/0x12/0x14, a club without +0x630:
    L = max(20, +0x3e) can pass 25, so 400 L passes the 10000 caps;
    reputations just under 10000, a high rating or one below ten times
    +0x40 (dC = steps - L + 1 negative: the value rises past 10000)."""
    w = rec.w
    m = w.match
    g, own, opp = mgr_setup(rec, r)
    rec.i32(m + 0x44, 2)
    rec.i32(m + 0x34, r.choice([0x11, 0x12, 0x14]))
    rec.i8(own + 0x630, 0)
    rec.i16(m + 0x3e, r.choice([r.randint(24, 60), r.randint(20, 400)]))
    rec.i32(m + 0x40, r.randint(1, 1000))
    if P_(r, 0.5):
        foreign(rec, r, g)
    for o in (0x7d8, 0x7da, 0x7dc):
        rec.i16(g + o, r.choice([r.randint(9300, 9999), r.randint(9900, 10001), r.randint(0, 10000)]))
    m40 = mc_u32(rec, w.match + 0x40)
    rating = r.choice([r.randint(10000, 20000), r.randint(10000, 200000), 10 * m40 - r.randint(0, 4000)])
    return draws(rec, r, (MANAGER, g, [rating]), p=0.3)


def s32(v):
    v &= 0xffffffff
    return v - (1 << 32) if v & 0x80000000 else v


def cdiv(a, b):
    """C division (truncating)."""
    q = abs(a) // abs(b)
    return q if (a < 0) == (b < 0) else -q


def mgr_rep_big(r_, L, m40, rating, dx):
    """A reputation of 009675a0 after its cap, before its step band, with
    the rating unadjusted (the search's model of the 32-bit arithmetic)."""
    d = cdiv(s32((rating - 10 * m40) * 13), 10)
    k = cdiv(s32(s32((cdiv(L, 2) + 5) * d) * 50), 1000)
    n = s32(r_ + k)
    q = cdiv(s32(s32(L * rating) * 25), m40)
    if d < 0:
        q = cdiv(s32(q * rating), s32(m40 * 10))
    n = max(n, q)
    n = cdiv(s32((dx - 1) * r_ + n), dx)
    cap = s32(L * 300 + 4000)
    if n >= max(cap, r_):
        n = max(cap, r_)
    return n


def k_mgr_step_big(rec, r):
    """009675a0, class 2, kind 0x11/0x12/0x14, a club without +0x630 at
    home: L = +0x3e passes 54, so the cap 300 L + 4000 passes a first or
    second reputation above 20010, whose step band is then upside down;
    the value exactly on the band's lower end."""
    w, mc = rec.w, rec.mc
    m = w.match
    g, own, opp = mgr_setup(rec, r)
    comp = has_comp(rec)
    rec.i32(m + 0x44, 2)
    rec.i32(m + 0x34, r.choice([0x11, 0x12, 0x14]))
    rec.i8(own + 0x630, 0)
    rec.i32(comp + 0x4c, 0)                            # no nation record: compared by the teams' uids
    rec.i32(opp + 0x634, mc.u32(g + 0x37c))           # ... and at home
    which = r.choice([0x7da, 0x7d8])
    for _ in range(300):
        rv = r.randint(20010, 0x7fff)
        gx = 2000 - cdiv(rv, 10)
        lo = rv - cdiv(gx * 250, 1000)
        L_ = r.randint(max(21, (lo - 4000) // 300 + 1), 400)
        m40 = r.randint(1, 1000)
        dx = max(cdiv(rv, 1000) + 16, 0x16) - 20
        f = cdiv(L_, 2) + 5
        k = lo * dx - (dx - 1) * rv - rv
        mid = 10 * m40 + int(k * 20 / f / 1.3)
        hit = [x for x in range(mid - 300, mid + 300) if mgr_rep_big(rv, L_, m40, x, dx) == lo]
        if hit:
            break
    else:
        return draws(rec, r, (MANAGER, g, [r.randint(-2000, 12000)]), p=0.3)
    rec.i16(m + 0x3e, L_)
    rec.i32(m + 0x40, m40)
    rec.i16(g + which, rv)
    return draws(rec, r, (MANAGER, g, [r.choice(hit)]), p=0.3)


def k_cup2_edge(rec, r):
    """008fc320, class 2, kind 0x11/0x12/0x14, a club without +0x630: the
    opponent's reputation exactly on 5500 (or 5501), the rating at 7500 or
    above, low reputations, so that the floors show."""
    w, mc = rec.w, rec.mc
    m = w.match
    p = r.choice(w.players)
    own, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    fuzz_player(rec, r, p)
    has_comp(rec)
    rec.i8(own + 0x630, 0)
    rec.i8(m + 0x3d, 0)
    rec.i32(m + 0x44, 2)
    rec.i32(m + 0x34, r.choice([0x11, 0x12, 0x14]))
    rec.i16(m + 0x3e, r.randint(0, 20))
    rec.i16(opp + 0x24, r.choice([0x157c, 0x157c, 0x157d, 0x157b]))
    rec.i32(p + 0xa8c, r.choice([r.randint(7500, 12000), near(r, 7500, spread=1)]))
    for o in (0x806, 0x808, 0x80a):
        rec.i16(p + o, r.randint(-300, 1000))
    rec.i16(p + 0x80e, r.randint(-50, 50))
    rec.i8(p + 0xaa2, 0)
    rec.i8(p + 0xaa3, 0)
    if P_(r, 0.5):
        # a cup kind, rating 8000 (floors of 0) with L <= 0 and negative
        # reputations, so that a floor of 0 against 1 shows
        rec.i32(m + 0x34, r.choice(CUP_KINDS))
        rec.i32(p + 0xa8c, near(r, 8000, spread=1))
        st = mc.u32(p + 0xc60)                         # no markdown of a rating of 8000 or more
        rec.i8(st + 0xe, r.randint(1, 3))
        rec.i8(st + 0x14, 1)
        rec.i8(st + 0x10, 0)
        rec.i8(st + 0x11, 0)
        rec.i8(st + 0x1a, 0)
        rec.i16(opp + 0x24, r.randint(0x157d, 0x7fff))
        rec.i16(m + 0x3e, r.randint(-5, 0))
        rec.i32(m + 0x40, r.randint(1, 5000))
        for o in (0x806, 0x808, 0x80a):
            rec.i16(p + o, r.randint(-3000, 0))
    return draws(rec, r, (PLAYER, p, []), p=0.3)


def k_mgr_l2(rec, r):
    """009675a0: the second relationship draw's limit exactly 999, 1000 or
    1001 (its floor is 1000); the team ahead, the relationship draws on."""
    w, mc = rec.w, rec.mc
    m = w.match
    g, own, opp = mgr_setup(rec, r)
    rec.i32(m + 0x44, 0)
    target = r.choice([999, 999, 1000, 1001])
    for _ in range(200000):
        c94 = P_(r, 0.3)
        c2c = r.choice([0, r.randint(-128, 127)])
        L_ = r.randint(1, 20)
        n = relation_limit(c94, c2c) - target
        lo, hi = -(-10 * n // L_), (10 * n + 9) // L_
        # x358^2 * x368^2 in [lo, hi]: x368 = 1 or 2
        y = r.choice([1, 2])
        lo2, hi2 = -(-lo // (y * y)), hi // (y * y)
        x = int(lo2 ** 0.5)
        while x * x < lo2:
            x += 1
        if x * x <= hi2:
            break
    else:
        return draws(rec, r, (MANAGER, g, [r.randint(-2000, 12000)]), p=0.3)
    rec.i16(m + 0x3e, L_)
    rec.i8(m + 0x94, int(c94))
    rec.i8(own + 0x2c, c2c)
    rec.i32(g + 0x358, r.choice([x, -x]))
    rec.i32(g + 0x368, r.choice([y, -y]))
    rec.i8(g + 0x878, mc.u8(g + 0x878) & ~1)
    score(rec, r, own, opp, r.randint(1, 3))
    far_index(rec, r)
    return [(MANAGER, g, [r.randint(5000, 12000)])]


def k_team(rec, r):
    """009639e0 on its small edges: the rating's part a of 0 or 1 (rating
    10 x +0x40 plus 0..5), reputation differences near multiples of 250,
    reputations near 0 and 10000; any score."""
    w, mc = rec.w, rec.mc
    m = w.match
    t = r.choice(w.teams)
    o = mc.u32(t + 0x28)
    fuzz_match(rec, r, 0.4)
    fuzz_score(rec, r, 0.7)
    has_comp(rec)
    rec.i8(m + 0x3d, 0)
    if P_(r, 0.5):
        rec.i32(m + 0x44, r.choice([1, 2, 2, 0]))
        rec.i32(m + 0x34, r.choice([0x11, 0x12, 0x14] + CUP_KINDS[:3] + [6]))
    rep = r.choice([near(r, 0, 10000, 10001, 9999, spread=2), r.randint(-300, 12000)])
    rec.i16(t + 0x24, rep)
    rec.i16(o + 0x24, rep - r.choice([250 * r.randint(-8, 8) + r.randint(-4, 4), r.randint(-3000, 3000)]))
    m40 = r.randint(1, 1000)
    rec.i32(m + 0x40, m40)
    rating = 10 * m40 + r.choice([r.randint(0, 5), r.randint(-5, 5), r.randint(-600, 600)])
    return [(TEAM, t, [rating])]


def k_team_double(rec, r):
    """009639e0, class 2, kind 0x11/0x12/0x14 (the change doubled), not
    ahead: part a 0 and the reputation lead a multiple of 250, so the
    doubled change is a multiple of -100 (the division by 100 exact)."""
    w, mc = rec.w, rec.mc
    m = w.match
    t = r.choice(w.teams)
    o = mc.u32(t + 0x28)
    has_comp(rec)
    rec.i8(m + 0x3d, 0)
    rec.i32(m + 0x44, 2)
    rec.i32(m + 0x34, r.choice([0x11, 0x12, 0x14]))
    score(rec, r, t, o, r.choice([0, -1, -2]))
    rep = r.randint(3000, 9000)
    rec.i16(t + 0x24, rep)
    rec.i16(o + 0x24, rep - 250 * r.randint(1, 8) - r.randint(0, 4))
    m40 = r.randint(1, 1000)
    rec.i32(m + 0x40, m40)
    return [(TEAM, t, [10 * m40 + r.randint(-2, 2)])]


def k_team17(rec, r):
    """009639e0 in a friendly whose MATCH byte +0x17 is not zero."""
    w = rec.w
    t = r.choice(w.teams)
    fuzz_match(rec, r, 0.5)
    rec.i8(w.match + 0x3d, 0)
    rec.i32(w.match + 0x18, 0)
    rec.i8(w.match + 0x17, r.randint(1, 255))
    return [(TEAM, t, [r.randint(-2000, 12000)])]


def k_after_clock(rec, r):
    """008ddb30 with the match clock moved (the minute shown, odd ones too,
    from the tick) and players with +0x1f = -1 or no minutes recorded."""
    w, mc = rec.w, rec.mc
    m = w.match
    rec.i32(m + 0x6c8, r.choice([0x40, 0x80, 0x60, 0x20, 0x8000000, 0x8, 0, 0x70, 0x30, 0xa0, r.getrandbits(32)]))
    rec.i8(m + 8, r.choice([0, 0, 1]))
    rec.i32(m + 0x6b4, r.randint(0, 130))
    rec.i32(m + 0xac, r.choice([r.randint(0, 3000), r.randint(0, 60000), r.randint(0, 600)]))
    rec.i32(m + 0x38, r.choice([0, 1, 0x80, 0x81, r.getrandbits(8)]))
    rec.i8(m + 0x4277c, r.randint(0, 130))
    for ps in w.lists:
        for j, p in enumerate(ps):
            st = mc.u32(p + 0xc60)
            k = r.random()
            if k < 0.3:
                rec.i8(st + 0x1d, 0)
                rec.i8(st + 0x21, 0)
            if j >= 11 and P_(r, 0.3):
                rec.i8(st + 0x1f, r.choice([-1, -1, r.randint(-128, 127)]))
    return draws(rec, r, (AFTER, m, []), p=0.3)


KILL_MIX = [(0.03, k_draw101), (0.06, k_draw_neg), (0.10, k_uid), (0.14, k_byte17), (0.23, k_cup2), (0.28, k_par), (0.33, k_morale_lo),
            (0.36, k_rep_c), (0.41, k_rep_c_step), (0.47, k_young), (0.50, k_scorer), (0.55, k_l2), (0.61, k_minute),
            (0.65, k_mgr_db), (0.69, k_mgr_par), (0.74, k_mgr_c_step), (0.79, k_mgr_big_l), (0.84, k_mgr_l2),
            (0.86, k_team), (0.875, k_team_double), (0.89, k_team17), (0.93, k_after_clock), (0.97, k_cup2_edge), (1.01, k_mgr_step_big)]


def gen_kill(rec, r):
    k = r.random()
    for limit, gen in KILL_MIX:
        if k < limit:
            return gen(rec, r)
    raise AssertionError


def gen_mix(rec, r):
    k = r.random()
    for limit, gen, name in MIX:
        if k < limit:
            calls = gen(rec, r)
            return calls
    raise AssertionError


MIX = [(0.12, gen_real, 'real'), (0.27, gen_after, 'after'), (0.52, gen_player, 'player'), (0.62, gen_floors, 'floors'),
       (0.82, gen_manager, 'manager'), (0.92, gen_team, 'team'), (0.97, gen_rel, 'rel'), (1.01, gen_cup, 'cup')]

# The worlds (heap within the fixture machine's 64 MB): competition classes
# 0..5, a nation record (Roma/50, Roma/47), MATCH +0x3d set (Roma/47), both
# teams' +0x630 set (111/1507, Juventus/875), extra time (111/1507,
# Juventus/875), a human club's match (Roma/50, liverpool/112).
WORLD_DIRS = ['222-1051-auto', 'Roma-50-on', 'liverpool-112-on', '111-1507-auto', 'Juventus-875-auto',
              'liverpool-689-auto', 'Roma-47-auto', '222-1456-auto']
# A human manager's match whose MATCH has the random logger: its heap (76 MB,
# the logger's grown arrays) passes the fixture machine's 64 MB, so only
# this module's gen command makes it (with a larger heap).
BIG_DIRS = ['Brescia-20230101-203-auto']
BIG_HEAP = 0x08000000


def world(d):
    return type(f'PmWorld_{d.replace("-", "_").replace(" ", "_")}', (PmWorld,), {'DIR': d})


def group_name(d):
    parts = d.split('-')
    return f'm5-pm1-{parts[0].lower()}-{parts[-2]}'


GROUPS = {group_name(d): (world(d), gen_mix, 0.2) for d in WORLD_DIRS}
BIG_GROUPS = {group_name(d): (world(d), gen_mix, 0.2) for d in BIG_DIRS}
# P3-PM2: the aimed cases (gen_kill) on four of the worlds
KILL_DIRS = ['liverpool-689-auto', 'Roma-50-on', '222-1456-auto', 'Juventus-875-auto']
KILL_GROUPS = {'m5-pm1-kill-' + group_name(d)[len('m5-pm1-'):]: (world(d), gen_kill, 0.05) for d in KILL_DIRS}


def all_groups():
    return {**GROUPS, **BIG_GROUPS, **KILL_GROUPS}


def machine_for(group):
    """A fixture machine; the BIG_GROUPS ones with a BIG_HEAP heap."""
    import machine
    from oracle_lib import TargetMachine
    size = BIG_HEAP if group in BIG_GROUPS else 0x04000000
    machine.HEAP_SIZE = oracle_lib.HEAP_SIZE = size
    return TargetMachine()


def gen(n, only=None, seed=1):
    """gen_fixtures' loop over this module's groups, BIG_GROUPS included."""
    import time
    from oracle_lib import Recorder, write_fixture, write_image
    write_image(machine_for(''))
    for name, (world_cls, g, weight) in all_groups().items():
        if only and not name.startswith(only):
            continue
        t0 = time.time()
        mc = machine_for(name)
        r = random.Random(f'{seed}:{name}')
        w = world_cls(mc, r)
        rec = Recorder(w, RETURNS)
        cases, faults, first = [], 0, None
        target = max(1, int(n * weight))
        while len(cases) < target:
            case, err = rec.run(g(rec, r))
            if case is None:
                faults += 1
                first = first or err
                if faults > 10 * target:
                    raise SystemExit(f'{name}: too many faults, first: {first}')
                continue
            cases.append(case)
        path = write_fixture(name, w, cases)
        print(f'{name}: {len(cases)} cases, {faults} faults' + (f', first fault: {first}' if first else '') +
              f', {time.time() - t0:.1f}s -> {os.path.relpath(path, ROOT)}', flush=True)


# -- coverage ------------------------------------------------------------------------------
def cover(n, prefix='m5-pm1-', seed=1):
    """Branch directions of each function over exactly the cases gen(n)
    files (same seeds, same retries; a faulting case's directions are not
    counted, it is not in the fixture)."""
    from unicorn import UC_HOOK_CODE
    from oracle_lib import Recorder
    jumps = {}
    for f415, (_, size, _) in FNS.items():
        jumps[f415] = L.branches(f415, size)
    allj = set().union(*[set(j) for j in jumps.values()])
    seen = set()
    for group, (world_cls, g, weight) in all_groups().items():
        if not group.startswith(prefix):
            continue
        mc = machine_for(group)
        r = random.Random(f'{seed}:{group}')
        w = world_cls(mc, r)
        rec = Recorder(w, RETURNS)
        state = {'prev': None, 'case': set()}

        def hook(uc, addr, sz, _):
            p = state['prev']
            if p in allj:
                state['case'].add((p, addr))
            state['prev'] = addr
        for f415, (_, size, _) in FNS.items():
            mc.uc.hook_add(UC_HOOK_CODE, hook, begin=f415, end=f415 + size)
        done, target = 0, max(1, int(n * weight))
        while done < target:
            state['prev'], state['case'] = None, set()
            case, _err = rec.run(g(rec, r))
            if case is None:
                continue
            seen |= state['case']
            done += 1
    out = {}
    for f415, js in jumps.items():
        total = 2 * len(js)
        hit = sum(1 for a, (t, ft) in js.items() for d in (t, ft) if (a, d) in seen)
        missing = [f'{a:08x}{"T" if d == t else "F"}' for a, (t, ft) in sorted(js.items())
                   for d in (t, ft) if (a, d) not in seen]
        out[f415] = (hit, total, missing)
        print(f'{f415:08x}: branch directions {hit}/{total}' + (f'; not taken: {" ".join(missing)}' if missing else ''))
    return out


def end_states(out_dir, only=None):
    """The whole-memory check of 008ddb30 on every whole match's full-time
    state (copy/wholejs/*/state-end.json.gz), as the game runs it: one case
    per match, the real draws, every changed byte recorded. Written as
    fixture files to out_dir (under copy/, not the fixture directory: they
    are big and per run), for oracle.test.js runGroup."""
    import time
    from oracle_lib import Recorder
    os.makedirs(out_dir, exist_ok=True)
    dirs = sorted(d for d in os.listdir(WHOLEJS)
                  if os.path.exists(os.path.join(WHOLEJS, d, 'state-end.json.gz')) and (not only or d.startswith(only)))
    for d in dirs:
        t0 = time.time()
        doc = load_state(d)
        big = doc['brk'] - HEAP > 0x03800000
        name = 'end-' + d.replace(' ', '_')
        if big:
            BIG_GROUPS[name] = None
        mc = machine_for(name)
        BIG_GROUPS.pop(name, None)
        w = world(d)(mc, random.Random(0))
        rec = Recorder(w, RETURNS)
        case, err = rec.run([(AFTER, w.match, [])])
        if case is None:
            print(f'{d}: original faults ({err})', flush=True)
            continue
        oracle_lib.OUT, keep = out_dir, oracle_lib.OUT
        try:
            oracle_lib.write_fixture(name, w, [case])
        finally:
            oracle_lib.OUT = keep
        print(f'{d}: {sum(len(h) // 2 for _, h in case["changes"])} bytes changed, {time.time() - t0:.1f}s', flush=True)


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['cover']:
        n = int(argv[1]) if len(argv) > 1 else 300
        cover(n, argv[2] if len(argv) > 2 else 'm5-pm1-')
    elif argv[:1] == ['gen']:
        n = int(argv[1]) if len(argv) > 1 else 2000
        gen(n, argv[2] if len(argv) > 2 else None)
    elif argv[:1] == ['end']:
        end_states(os.path.join(ROOT, 'copy', 'pm1', 'end'), argv[1] if len(argv) > 1 else None)
    elif argv[:1] == ['info']:
        for g, (wc, _, _) in all_groups().items():
            w = wc(machine_for(g), random.Random(0))
            print(g, w.info, len(w.players))
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
