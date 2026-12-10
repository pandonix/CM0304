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


def all_groups():
    return {**GROUPS, **BIG_GROUPS}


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
