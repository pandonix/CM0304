"""P3-M12 fixture groups: the kit choice of the game's match build
(008d4a40) and its three colour-family tests, on cm0304.exe 4.1.5.

The match build (008e97c0) runs before an archive is packed, so no traced
real match calls these functions: a replay starts from MATCH::unpack, which
restores the kits the build chose. Worlds are real match states (the M5
samples of groups_p3m1, SnapM5) with two TEAM_BASE stand-ins added; each
case gives both teams kit colours (often real club kits from the saves'
comp_values.json, often on a distance threshold of one of the tests) and the
stand-ins' clubs a kit list, then calls the function with the arguments the
build passes.

The TEAM_BASE stand-ins point (+0x1c) at a club record whose kit list
(+0x40) has a vtable whose slot 9 is a few bytes of x86 written into the
world: get(&out, k) copies the 12-byte kit k from the array at list +4.
Everything else on the kit path is the original's world code (0074d330,
0074d370 / 0074d390 / 0074d3b0, 007529e0 ...).

  groups_p3m12.py cover <fn415> [n] [prefix]   branch-direction coverage
"""
import glob
import json
import os
import random
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p2l as L                                # noqa: E402
import groups_p3m1 as M1                              # noqa: E402
import groups_p3m3 as M3                              # noqa: E402
from machine import ROOT                              # noqa: E402

P_ = M1.P_
# 4.1.5 -> 4.1.0 (closure-4.1.5.tsv a410), size, return kind
FNS = {
    0x008d4a40: (0x008ca380, 5044, 'u8'),
    0x008d15c0: (0x008c7070, 265, 'u32'),
    0x008d16d0: (0x008c7180, 119, 'u32'),
    0x008d1750: (0x008c7200, 93, 'u32'),
}
RETURNS = dict(M1.RETURNS)
for _f, (_a, _n, _k) in FNS.items():
    RETURNS[_a] = _k


def F(fn415):
    return FNS[fn415][0]


OFFICIALS, OFFICIALS_INIT = 0x00eecaf0, 0x00eecb08
PALETTE_LO, PALETTE_HI = 0x00d454f8, 0x00d45590
BLUES = [0x00d45544, 0x00d45548, 0x00d4554c, 0x00d45550, 0x00d45554, 0x00d45558, 0x00d4555c, 0x00d45580, 0x00d45584]
MAROONS = [0x00d45560, 0x00d45564, 0x00d45568, 0x00d4551c]
REDS = [0x00d45514, 0x00d45518, 0x00d4551c]
KEEPERS = [0x00d45500, 0x00d45528, 0x00d45520, 0x00d45554, 0x00d45534]
KITS_MAX = 16
# get(&out, k) of the kit list (thiscall, ret 8): movsx eax, byte [esp+8];
# lea eax, [eax+eax*2]; mov edx, [ecx+4]; lea edx, [edx+eax*4];
# mov eax, [esp+4]; then the three words; ret 8
KIT_GET = bytes.fromhex('0fbe442408' '8d0440' '8b5104' '8d1482' '8b442404'
                        '8b0a' '8908' '8b4a04' '894804' '8b4a08' '894808' 'c20800')


def real_kits():
    """(fg, bg) pairs of every club and nation kit of the saves' databases."""
    out = []
    for f in sorted(glob.glob(os.path.join(ROOT, 'copy', 'replay', '*', 'comp_values.json'))):
        try:
            teams = json.load(open(f)).get('teams') or {}
        except (OSError, ValueError):
            continue
        for table in teams.values():
            for rec in table.values():
                out += [tuple(k[:2]) for k in rec.get('kits', ()) if len(k) >= 2]
    return sorted(set(out)) or [(0xff000000, 0xffffffff)]


_REAL = None


def kit_pool():
    global _REAL
    if _REAL is None:
        _REAL = real_kits()
    return _REAL


class KitWorld(M1.SnapM5):
    """SnapM5 plus two TEAM_BASE stand-ins with clubs and kit lists, a
    scratch area for the keeper and officials outputs, and the palette."""

    def build(self):
        super().build()
        mc = self.mc
        stub = mc.alloc(0x40)
        mc.write(stub, KIT_GET)
        vt = mc.alloc(0x40)
        for s in range(16):
            mc.w32(vt + 4 * s, stub)
        self.tbs, self.clubs, self.kits = [], [], []
        for _ in range(2):
            tb, club, kits = mc.alloc(0x40), mc.alloc(0x60), mc.alloc(12 * KITS_MAX + 0x10)
            mc.w32(tb + 0x1c, club)
            mc.w32(club + 0x40, vt)
            mc.w32(club + 0x44, kits)
            mc.w8(club + 0x48, 2)
            self.tbs.append(tb)
            self.clubs.append(club)
            self.kits.append(kits)
        self.out = mc.alloc(0x20)
        self.palette = [mc.u32(a) for a in range(PALETTE_LO, PALETTE_HI, 4)]
        self.words = {a: mc.u32(a) for a in BLUES + MAROONS + REDS + KEEPERS}


def kit_world(fn415, k):
    return type(f'KitWorld_{fn415:08x}_{k}', (KitWorld,), {'FN': fn415, 'K': k})


# -- colours -----------------------------------------------------------------------------

def rgb(c):
    return [c & 0xff, (c >> 8) & 0xff, (c >> 16) & 0xff]


def pack(b, alpha=0xff):
    return (alpha << 24) | (b[2] << 16) | (b[1] << 8) | b[0]


def at_dist(r, ref, d):
    """A colour whose three low bytes are at distance exactly d (sum of the
    absolute differences) from ref's, when the byte range allows it."""
    b = rgb(ref)
    for _ in range(20):
        cut = sorted(r.randint(0, d) for _ in range(2))
        parts = [cut[0], cut[1] - cut[0], d - cut[1]]
        out = []
        for x, p in zip(b, parts):
            up, down = x + p, x - p
            if up <= 255 and (down < 0 or r.random() < 0.5):
                out.append(up)
            elif down >= 0:
                out.append(down)
            else:
                break
        if len(out) == 3:
            return pack(out, ref >> 24)
    return ref ^ 0x00808080


def colour(rec, r, near=None):
    """A colour: palette word, real kit colour, random, or (near given) one at
    a threshold distance from `near`."""
    w = rec.w
    k = r.random()
    if near is not None and k < 0.45:
        return at_dist(r, near, r.choice([0x9b, 0x9c, 0x9b, 0x9c, 0x7f, 0x80, 0xc4, 0xc5, 0, 1, r.randint(0, 0x180)]))
    if k < 0.65:
        return r.choice(w.palette)
    if k < 0.85:
        return r.choice(r.choice(kit_pool()))
    if k < 0.93:
        fam = r.choice([BLUES, MAROONS, REDS])
        return (w.words[r.choice(fam)] + r.choice([-100, -99, -1, 0, 1, 99, 100, r.randint(-300, 300)])) & 0xffffffff
    return r.getrandbits(32) | (0xff000000 if P_(r, 0.7) else 0)


def set_team_kit(rec, r, t, near=None):
    """The team's shirt +0x4b4, number +0x4b8, trim +0x4bc and keeper shirt
    +0x4c0 / number +0x4c4 (some near `near`)."""
    w = rec.w
    if P_(r, 0.4):
        fg, bg = r.choice(kit_pool())
    else:
        bg = colour(rec, r, near)
        fg = colour(rec, r, bg if P_(r, 0.3) else near)
    if P_(r, 0.08):
        fg = bg
    rec.i32(t + 0x4b4, bg)
    rec.i32(t + 0x4b8, fg)
    rec.i32(t + 0x4bc, colour(rec, r, near if P_(r, 0.5) else bg))
    rec.i32(t + 0x4c0, colour(rec, r, near))
    rec.i32(t + 0x4c4, colour(rec, r))
    return bg


def set_club_kits(rec, r, side, ref, ref_trim):
    """Kit list of stand-in `side`: a count byte (sometimes 0, 1, negative or
    past the list) and kits whose shirts and trims are often on the
    thresholds against the other side's shirt `ref` and trim `ref_trim`."""
    w = rec.w
    club, kits = w.clubs[side], w.kits[side]
    n = r.choice([0, 1, 2, 2, 3, 3, 3, 4, 5, 6, 8, 12, -1, -3])
    rec.i8(club + 0x48, n)
    for i in range(min(KITS_MAX, max(n, 0) + 1)):
        if P_(r, 0.35):
            fg, bg = r.choice(kit_pool())
        else:
            bg = colour(rec, r, ref)
            fg = colour(rec, r, bg if P_(r, 0.2) else None)
        if P_(r, 0.08):
            fg = bg
        q = r.random()
        if q < 0.3:
            trim = colour(rec, r, ref)
        elif q < 0.5:
            trim = colour(rec, r, ref_trim)
        elif q < 0.6:
            trim = bg
        else:
            trim = colour(rec, r)
        rec.put(kits + 12 * i, struct.pack('<III', fg, bg, trim))


def set_officials(rec, r):
    """The officials' array: still to fill (bit clear) or filled, with
    palette words or colours near the shirts."""
    w = rec.w
    mc = rec.mc
    flag = mc.u32(OFFICIALS_INIT)
    if P_(r, 0.5):
        rec.i32(OFFICIALS_INIT, (flag & ~1) | (r.getrandbits(8) << 8 if P_(r, 0.3) else 0))
    else:
        rec.i32(OFFICIALS_INIT, flag | 1)
        teams = [mc.u32(w.match + 0x88), mc.u32(w.match + 0x8c)]
        for i in range(6):
            near = mc.u32(r.choice(teams) + r.choice([0x4b4, 0x4c0]))
            rec.i32(OFFICIALS + 4 * i, colour(rec, r, near) if P_(r, 0.6) else r.choice(w.palette))


def draws(rec, r, call):
    k = r.random()
    if k < 0.5:
        L.reseed(rec, r, L.MATCH_RANDOM)
    else:
        L.scripted_draws(rec, r, L.MATCH_RANDOM, k=24, zero=r.choice([0.2, 0.5, 0.8]))
    if P_(r, 0.3):
        L.boundary_draws(rec, r, call, 2)
    M3.set_logger(rec, r, 0.4)
    return [call]


# -- generators ----------------------------------------------------------------------------

def gen_outfield(rec, r):
    """Kind 0 (home side) or 1 (away side): the other side's kit first, then
    the side's own kit and its club's kits near it; outputs into the side's
    own fields as the build passes them, or into scratch."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    kind = r.choice([0, 1])
    self_t, other_t = (mc.u32(m + 0x88), mc.u32(m + 0x8c))[::1 if kind == 0 else -1]
    ref = set_team_kit(rec, r, other_t)
    set_team_kit(rec, r, self_t, ref)
    ref_trim = mc.u32(other_t + 0x4bc)
    side = kind if P_(r, 0.85) else 1 - kind
    set_club_kits(rec, r, side, ref, ref_trim)
    if P_(r, 0.3):
        set_club_kits(rec, r, 1 - side, ref, ref_trim)
    if P_(r, 0.2):
        set_officials(rec, r)
    if P_(r, 0.85):
        outs = [self_t + 0x4b8, self_t + 0x4b4, self_t + 0x4bc]
    else:
        outs = [w.out, w.out + 4, w.out + 8]
        for a in outs:
            rec.i32(a, r.getrandbits(32))
    flag = r.choice([0, 1, 1, 0x100, r.getrandbits(32)])
    call = (F(0x008d4a40), m, [kind] + outs + [w.tbs[0], w.tbs[1], flag])
    return draws(rec, r, call)


def gen_keeper(rec, r):
    """Kind 2 / 3: both shirts near the keeper colours, +0x440 any int."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    kind = r.choice([2, 3])
    for t in (mc.u32(m + 0x88), mc.u32(m + 0x8c)):
        set_team_kit(rec, r, t, w.words[r.choice(KEEPERS)] if P_(r, 0.7) else None)
    side = mc.u32(m + (0x88 if kind == 2 else 0x8c))
    rec.i32(side + 0x440, r.choice([0, 1, 2, 3, 4, 5, 9, -1, -4, -5, -6, r.randint(-1000, 1000), r.getrandbits(32)]))
    set_officials(rec, r) if P_(r, 0.2) else None
    t = mc.u32(m + (0x88 if kind == 2 else 0x8c))
    outs = [t + 0x4c4, t + 0x4c0, w.out + 0x10] if P_(r, 0.8) else [w.out, w.out + 4, w.out + 8]
    for a in outs:
        if P_(r, 0.5):
            rec.i32(a, colour(rec, r))
    call = (F(0x008d4a40), m, [kind] + outs + [w.tbs[0], w.tbs[1], r.getrandbits(8)])
    return draws(rec, r, call)


def gen_officials(rec, r):
    """Kind 4: shirts and keeper shirts near the six candidates (often at the
    bar 0x9c or, for the second pass, 0x4e), sometimes all of them blocked."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    set_officials(rec, r)
    cands = [mc.u32(OFFICIALS + 4 * i) for i in range(6)] if mc.u32(OFFICIALS_INIT) & 1 else \
        [w.words.get(a, 0) or mc.u32(a) for a in (0x00d454f8, 0x00d45534, 0x00d45560, 0x00d45528, 0x00d45500, 0x00d454fc)]
    for t in (mc.u32(m + 0x88), mc.u32(m + 0x8c)):
        for off in (0x4b4, 0x4c0):
            if P_(r, 0.75):
                c = at_dist(r, r.choice(cands), r.choice([0x9b, 0x9c, 0x4d, 0x4e, 0x4f, 0, 0x30, 0x60]))
            else:
                c = colour(rec, r)
            rec.i32(t + off, c)
    outs = [m + 0x6c0, m + 0x6c4, w.out + 0x10] if P_(r, 0.8) else [w.out, w.out + 4, w.out + 8]
    call = (F(0x008d4a40), m, [4] + outs + [w.tbs[0], w.tbs[1], r.getrandbits(8)])
    return draws(rec, r, call)


def gen_other_kind(rec, r):
    """Kinds outside 0..4 (the jump table's default) and kinds with high
    bytes set (only the low byte counts)."""
    w, m = rec.w, rec.w.match
    kind = r.choice([5, 6, 0x7f, 0x80, 0xff, 0xfffffffb, 0x100, 0x101, 0x104])
    outs = [w.out, w.out + 4, w.out + 8]
    if P_(r, 0.3):
        set_officials(rec, r)
    return [(F(0x008d4a40), m, [kind] + outs + [w.tbs[0], w.tbs[1], r.getrandbits(32)])]


def gen_family(fn415):
    fam = {0x008d15c0: BLUES, 0x008d16d0: MAROONS, 0x008d1750: REDS}[fn415]

    def gen(rec, r):
        w = rec.w
        k = r.random()
        if k < 0.6:
            c = w.words[r.choice(fam)] + r.choice([-100, -99, -98, -1, 0, 1, 98, 99, 100, 101])
        elif k < 0.7:
            c = w.words[r.choice(fam)] + 0x80000000 + r.choice([-1, 0, 1])
        elif k < 0.85:
            c = r.choice(w.palette)
        else:
            c = r.getrandbits(32)
        return [(F(fn415), w.match, [c & 0xffffffff])]
    gen.__name__ = f'gen_family_{fn415:08x}'
    return gen


def family_pair(rec, r, fam_a, fam_b):
    """Two colours, in families fam_a and fam_b, at least 0x9c apart: words
    of the families moved by up to 99 (a borrow or carry moves the next
    byte too)."""
    w = rec.w
    for _ in range(200):
        a = (w.words[r.choice(fam_a)] + r.randint(-99, 99)) & 0xffffffff
        b = (w.words[r.choice(fam_b)] + r.randint(-99, 99)) & 0xffffffff
        if sum(abs(x - y) for x, y in zip(rgb(a), rgb(b))) >= 0x9c:
            return a, b
    return a, b


def gen_outfield_edges(rec, r):
    """Kinds 0 / 1 on paths random kits rarely take: both shirts in the red
    or maroon family yet far apart; and the second kit (k 1, three kits or
    more) whose trim is far from the other shirt but near the other trim,
    with the shirt 0x9c..0xc5 from the other shirt, after the side's own
    kit (k 0) is turned down for being near the other shirt."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    kind = r.choice([0, 1])
    self_t, other_t = (mc.u32(m + 0x88), mc.u32(m + 0x8c))[::1 if kind == 0 else -1]
    ref = set_team_kit(rec, r, other_t)
    set_team_kit(rec, r, self_t, ref)
    club, kits = w.clubs[kind], w.kits[kind]
    if P_(r, 0.4):
        fams = r.choice([(REDS, REDS), (MAROONS, MAROONS), (REDS, MAROONS), (MAROONS, REDS), (BLUES, BLUES)])
        mine, theirs = family_pair(rec, r, *fams)
        rec.i32(other_t + 0x4b4, theirs)
        rec.i32(self_t + 0x4b4, mine)
        n = r.choice([2, 3])
        rec.i8(club + 0x48, n)
        for i in range(n + 1):
            a, b = family_pair(rec, r, *fams)
            rec.put(kits + 12 * i, struct.pack('<III', colour(rec, r), a if P_(r, 0.5) else colour(rec, r, theirs), colour(rec, r)))
    else:
        ref = mc.u32(other_t + 0x4b4)
        ref_trim = mc.u32(other_t + 0x4bc)
        rec.i32(self_t + 0x4b4, at_dist(r, ref, r.randint(0, 0x9b)))
        n = r.choice([3, 4, 5])
        rec.i8(club + 0x48, n)
        for i in range(n + 1):
            bg = at_dist(r, ref, r.choice([0x9c, 0x9d, 0xc4, 0xc5, 0xb0]))
            trim = at_dist(r, ref_trim, r.choice([0, 0x20, 0x9b]))
            if sum(abs(x - y) for x, y in zip(rgb(trim), rgb(ref))) < 0x9c and P_(r, 0.7):
                trim = at_dist(r, ref_trim, 0x9b)
            rec.put(kits + 12 * i, struct.pack('<III', colour(rec, r), bg, trim))
    outs = [self_t + 0x4b8, self_t + 0x4b4, self_t + 0x4bc]
    shake_words(rec, r, 0.15)
    call = (F(0x008d4a40), m, [kind] + outs + [w.tbs[0], w.tbs[1], r.choice([0, 1])])
    return draws(rec, r, call)


def shake_words(rec, r, p=0.3):
    """Now and then other values in the black, white, blue and brown words
    the outputs copy (the game never changes them; a port reading a word one
    byte off would read the same bytes there)."""
    for a in (0x00d454f8, 0x00d454fc, 0x00d4554c, 0x00d4556c):
        if P_(r, p):
            rec.i32(a, r.getrandbits(32))


def gen_keeper_blocked(rec, r):
    """Kinds 2 / 3 with the five keeper colours (globals) moved near the two
    shirts, so every candidate can be turned down (the game's own five cannot
    all be: no two shirts are near all of them)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    shirts = [set_team_kit(rec, r, mc.u32(m + o)) for o in (0x88, 0x8c)]
    for a in KEEPERS:
        if P_(r, 0.9):
            rec.i32(a, at_dist(r, r.choice(shirts), r.choice([0, 0x40, 0x9b, 0x9b, 0x9c])))
    kind = r.choice([2, 3])
    t = mc.u32(m + (0x88 if kind == 2 else 0x8c))
    rec.i32(t + 0x440, r.randint(-10, 10))
    outs = [t + 0x4c4, t + 0x4c0, w.out + 0x10]
    shake_words(rec, r)
    call = (F(0x008d4a40), m, [kind] + outs + [w.tbs[0], w.tbs[1], 0])
    return draws(rec, r, call)


def gen_officials_blocked(rec, r):
    """Kind 4 with the six candidates filled and all near one of the four
    shirts, at the halved bar 0x4e or around it."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    shirts = []
    for t in (mc.u32(m + 0x88), mc.u32(m + 0x8c)):
        for off in (0x4b4, 0x4c0):
            c = colour(rec, r)
            rec.i32(t + off, c)
            shirts.append(c)
    rec.i32(OFFICIALS_INIT, mc.u32(OFFICIALS_INIT) | 1)
    for i in range(6):
        rec.i32(OFFICIALS + 4 * i, at_dist(r, r.choice(shirts), r.choice([0, 0x20, 0x4d, 0x4d, 0x4e, 0x4f, 0x9b])))
    outs = [m + 0x6c0, m + 0x6c4, w.out + 0x10]
    shake_words(rec, r)
    call = (F(0x008d4a40), m, [4] + outs + [w.tbs[0], w.tbs[1], 0])
    return draws(rec, r, call)


# -- groups ------------------------------------------------------------------------------

GROUPS = {}
WORLD_FN = 0x008d17f0          # an M5 function with many real samples (worlds of several matches)


def _add(name, gen, weight, ks=(0, 6, 12)):
    n = M1.nsamples(WORLD_FN)
    ks = [k for k in ks if k < n] or [0]
    for k in ks:
        GROUPS[f'm4-p3m12-{name}-s{k}'] = (kit_world(WORLD_FN, k), gen, weight / len(ks))


_add('outfield', gen_outfield, 3.0)
_add('keeper', gen_keeper, 0.8)
_add('officials', gen_officials, 0.8)
_add('otherkind', gen_other_kind, 0.1, ks=(0,))
_add('outedges', gen_outfield_edges, 1.5)
_add('keeperblocked', gen_keeper_blocked, 0.4)
_add('officialsblocked', gen_officials_blocked, 0.4)
_add('blue', gen_family(0x008d15c0), 0.5, ks=(0,))
_add('maroon', gen_family(0x008d16d0), 0.5, ks=(0,))
_add('red', gen_family(0x008d1750), 0.5, ks=(0,))


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['cover']:
        n = int(argv[2]) if len(argv) > 2 else 200
        M1.GROUPS.clear()
        M1.GROUPS.update(GROUPS)
        M1.FNS.update(FNS)
        M1.RETURNS.update(RETURNS)
        M1.cover(int(argv[1], 16), n, argv[3] if len(argv) > 3 else 'm4-p3m12-')
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
