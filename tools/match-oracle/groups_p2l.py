"""P2-L fixture groups: the large functions of batch 4a (2 KB and more) and
MATCH_PLAYER::action, on cm0304.exe 4.1.5.

Two kinds of cases:

* Generated: the world is the real match state just before a real call of
  the function (a call sample of copy/fixtures/match-samples/4a, its world
  plus the sample's writes), and each case changes the fields the function
  branches on before calling it again, with the RANDOMs reseeded. Real
  objects (teams, players, tactics) come for free that way.
* Real: `groups_p2l.py samples` replays the archived call samples of these
  functions in the original (check_samples.Checker) and files the ones that
  reproduce as fixtures m4-p2l-real-<fn>-<world>.json, which reference the
  shared sample world (world_ref) the way trace samples do.

`groups_p2l.py cover <group> [n]` runs a group's generator in the original
under a code hook and prints the conditional-branch coverage of its
functions (each direction of each conditional jump).

Functions are named by 4.1.0 address (oracle_lib.A maps them).
"""
import base64
import collections
import functools
import glob
import gzip
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
from oracle_lib import World, rand_i32               # noqa: E402
from machine import HEAP, STACK, STACK_SIZE, ROOT    # noqa: E402

SAMPLES = os.path.join(ROOT, 'copy', 'fixtures', 'match-samples')
MT_SEED = 0x009748f0
RANDOM_GET = 0x00974850
MATCH_RANDOM = 0x427b8
COMMENTARY_RANDOM = 0x413d4

# 4.1.5 -> 4.1.0 of the functions this stream ports (batch-4a.tsv).
P2L = {
    0x008fb5a0: 0x008f0df0,
    0x008cdb20: 0x008c3890,
    0x008cdb60: 0x008c38d0,
    0x008f7b40: 0x008ed480,
    0x008d0750: 0x008c6200,
    0x008f6b80: 0x008ec4b0,
    0x008d2980: 0x008c83e0,
    0x008fdcb0: 0x008f3500,
    0x0090f190: 0x00904210, 0x0090f4f0: 0x00904430, 0x00904de0: 0x008fa550,
    # P2-L2
    0x008c6ef0: 0x008bd030,
    0x00972f70: 0x009665f0,
    0x008c8370: 0x008be440,
    # P2-L3
    0x008cae40: 0x008c0f10,
    0x00910860: 0x00905710,
    0x008f5b80: 0x008eb4c0,
}

RETURNS = {
    MT_SEED: None,
    RANDOM_GET: 'i32',
    0x008f0df0: 'i16',
    0x008c3890: 'i32', 0x008c38d0: 'i32',
    0x008ed480: None,
    0x008c6200: 'u16', 0x008ec4b0: 'u8',
    0x008c83e0: None,
    0x008f3500: 'u8',
    0x00904210: 'u8', 0x00904430: 'u8', 0x008fa550: 'u8',
    0x008bd030: 'i32',
    0x009665f0: 'i32',
    0x008be440: 'i32',
    0x008c0f10: 'i32',
    0x00905710: None,
    0x008eb4c0: None,
}


# -- worlds from real call samples ---------------------------------------------

@functools.lru_cache(maxsize=None)
def sample_cases(fn415):
    """(sample file, case) of every archived 4a call sample of fn415, in a
    fixed order."""
    out = []
    want = f'{fn415:08x}'
    for f in sorted(glob.glob(os.path.join(SAMPLES, '4a', '*.json'))):
        doc = json.load(open(f))
        for c in doc['cases']:
            if c['calls'][0]['fn'] == want:
                out.append((doc, c))
    return out


class WorldSnap(World):
    """The heap and globals of a real match just before sample number K of
    function FN (4.1.5 address). Stack writes of the sample are left out:
    cases must not pass pointers into the caller's frame."""
    FN = None
    K = 0

    def build(self):
        mc = self.mc
        doc, case = sample_cases(self.FN)[self.K]
        w = json.load(open(os.path.join(SAMPLES, doc['world_ref'])))
        heap = gzip.decompress(base64.b64decode(w['world']))
        for a, hx in w['image_changes']:
            mc.write(a, bytes.fromhex(hx))
        mc.write(HEAP, heap)
        top = case.get('brk', HEAP + len(heap))
        if top > HEAP + len(heap):
            mc.write(HEAP + len(heap), bytes(top - HEAP - len(heap)))
        for a, hx in case['writes']:
            if not (STACK <= a < STACK + STACK_SIZE):
                mc.write(a, bytes.fromhex(hx))
        mc.brk = top
        mc.sizes = {a: n for a, n in w['sizes']}
        mc.sizes.update({a: n for a, n in case.get('sizes', [])})
        self.match = m = self.find_match(case)
        self.teams = [mc.u32(m + 0x88), mc.u32(m + 0x8c)]
        self.players = []
        for t in self.teams:
            for j in range(mc.i32(t + 0x568)):
                p = mc.u32(t + 0x534 + 4 * j)
                if p:
                    self.players.append(p)
        self.call = case['calls'][0]
        self.cells = mc.alloc(0x40)               # output cells for pointer arguments

    def find_match(self, case):
        """The MATCH: every MATCH_PERSON's +0x68 points at it; the sample's
        `this` is one (or is the MATCH itself)."""
        mc, ecx = self.mc, case['calls'][0]['ecx']
        for m in (mc.u32(ecx + 0x68), ecx):
            try:
                if HEAP <= m < HEAP + 0x04000000 and mc.u32(mc.u32(m + 0x88) + 0x62c) == m:
                    return m
            except Exception:
                pass
        raise oracle_lib.OracleError(f'no MATCH found from {ecx:#x}')


def snap(fn415, k):
    return type(f'Snap_{fn415:08x}_{k}', (WorldSnap,), {'FN': fn415, 'K': k})


def reseed(rec, r, at):
    """Each case starts from the world's memory, its RANDOMs included: put
    the RANDOM at MATCH+at at a random read index (1..624) of its real
    state so every case draws other numbers. (Cheaper than mt_seed, which
    rewrites the whole state in every case, and it avoids the first draw
    after a twist, which always reads the index cell itself.)"""
    rec.i32(rec.w.match + at + 4 + 0x9c0, r.randint(1, 624))
    return []


def scripted_draws(rec, r, at, k=24, zero=0.4):
    """Like reseed, then write the next k state cells of the RANDOM at
    MATCH+at: a 0 cell tempers to 0, so that draw returns 0 whatever its
    range; other cells are random. This drives the "draw == 0" branches of
    long chains that random seeds almost never reach. (Index >= k + 1, so
    no twist happens within the k draws.)"""
    st = rec.w.match + at + 4
    idx = r.randint(k + 1, 624)
    rec.i32(st + 0x9c0, idx)
    for j in range(k):
        rec.i32(st + 4 * (idx - 1 - j), 0 if r.random() < zero else r.getrandbits(32))
    return []


def pick(r, *choices):
    return r.choice(choices)


# -- 008fb5a0 (4.1.0 008f0df0): commentary line for a shot ---------------------

def gen_shot_line(rec, r):
    w, m = rec.w, rec.w.match
    out = reseed(rec, r, COMMENTARY_RANDOM)
    p = r.choice(w.players) if r.random() < 0.7 else w.call['ecx']
    rec.i8(m + 0x41da8, 0 if r.random() < 0.05 else r.choice([1, 1, r.randint(1, 255)]))
    rec.i32(p + 0x8cc, r.choice([0x12f, 0x130, 0x131, 0x132, 0x133, 0x134, 0x135, 0x136, 0x137, 0x12e,
                                 0x138, 0, r.randint(0, 0x200)] + [r.randint(0, 0x200)] * 4))
    rec.i32(p + 0x8f4, r.choice([0x2c1, 0x2c1, 0x2c0, 0x2c2, 0, r.randint(0, 0x400)]))
    rec.i8(p + 0x5b, r.randint(0, 1))
    rec.i32(p + 0x48, r.randint(-20, 700))
    rec.i32(p + 0x4c, r.choice([r.randint(-20, 1070), r.randint(0, 200), r.randint(850, 1049)]))
    rec.i32(p + 0xc4c, r.choice([r.randint(0, 20), r.randint(-30, 50)]))
    rec.i32(p + 0xc50, r.choice([r.randint(0, 20), r.randint(-30, 50)]))
    rec.i32(m + 0x1b0, r.choice([r.randint(0, 400), 0, 9, 10, 179, 180, 181, 250, 251, 300, 301,
                                 r.randint(-50, 2000)]))
    rec.i32(m + 0x6d8, r.choice([0, 0, 1, 2, 4, 5, 6, r.randint(-3, 10)]))
    rec.i32(m + 0x1a0, r.choice([0x136, 0x137, 0x135, 0x138, 0, r.randint(0, 0x200)] + [0] * 6))
    rec.i32(m + 0x1c0, r.choice([0, 1, -1, 8, 9, 10, -10, 54, r.randint(-60, 60), r.randint(-2**31, 2**31 - 1),
                                 -2**31]))
    rec.i8(m + 0x1c4, r.choice([0, 0, 0, 1, r.randint(0, 255)]))
    rec.i8(m + 0x1c5, r.choice([0, 1, r.randint(0, 255)]))
    rec.i32(m + 0x1bc, r.choice([599, 600, 649, 650, 0, r.randint(0, 1000), r.randint(600, 800)]))
    rec.i32(m + 0x1ac, r.choice([9, 10, 15, 16, 0, r.randint(-5, 40)]))
    rec.i32(m + 0x1b4, r.choice([2, 3, 0, r.randint(-2, 10)]))
    x = rec.mc.i32(p + 0x80)
    rec.i32(m + 0x1a4, r.choice([x + 29, x + 30, x - 29, x - 30, r.randint(-100, 800), rand_i32(r)]))
    rec.i32(m + 0x6d4, r.choice([0, rand_i32(r)]))
    if r.random() < 0.5:
        # the late branches: no special kind, few goals, then the edges
        rec.i32(p + 0x8cc, r.randint(0, 0x12e))
        rec.i32(m + 0x1a0, 0)
        rec.i32(m + 0x6d8, r.choice([0, 1, 2, 5]))
        rec.i8(m + 0x1c4, r.choice([0, 0, 1]))
        d = r.choice([250, 251, 249, 252, 181, 180, r.randint(181, 260), r.randint(0, 300)])
        rec.i32(m + 0x1b0, d)
        lim = max(9, 0x36 - int(d / 5))
        rec.i32(m + 0x1c0, r.choice([lim, lim + 1, -lim, -lim - 1, lim - 1, 0, r.randint(-20, 20)]))
        rec.i32(m + 0x1bc, r.choice([650, 700, 649, 600]))
        rec.i32(m + 0x1ac, r.choice([16, 15, 9, 20]))
    if r.random() < 0.3:
        # the c4c/c50 duels: facing the goal (near the centre line of the pitch)
        rec.i32(p + 0x48, rec.mc.i32(p + 0x80) + r.randint(-20, 20))
        rec.i32(m + 0x1b0, r.randint(0, 250))
        rec.i32(m + 0x1c0, 0)
        c = r.randint(0, 20)
        rec.i32(p + 0xc4c, c)
        rec.i32(p + 0xc50, c + r.randint(-19, 19))
    return out + [(0x008f0df0, p, [])]


# -- 008cdb20 / 008cdb60 (4.1.0 008c3890 / 008c38d0): kick offset tables -----

def gen_offsets(rec, r):
    out = []
    for _ in range(8):
        h = r.choice([r.randint(0, 359), 0, 359, r.randint(-3, 365)])
        st = r.choice([r.randint(0, 39), 39, 40, 41, r.randint(40, 400), r.randint(-2, 2), 0])
        out.append((r.choice([0x008c3890, 0x008c38d0]), 0, [h & 0xffff | (r.randint(0, 0xffff) << 16), st]))
    return out


# -- 008f7b40 (4.1.0 008ed480): the long kick away -------------------------------

def gen_kick_away(rec, r):
    w, m, mc = rec.w, rec.w.match, rec.mc
    out = reseed(rec, r, MATCH_RANDOM)
    p = r.choice(w.players) if r.random() < 0.6 else w.call['ecx']
    ball = mc.u32(m + 0x68)
    others = [q for q in w.players if q != p]
    k = r.random()
    rec.i16(m + 6, r.choice([0xe0, 0xe0, 0xdd, 0xdc, 0xd9, 0xd8, 0xca, 0xc9, 0xd0]))
    rec.i32(m + 0x423f8, r.choice(others) if k < 0.15 else 0)
    rec.i32(m + 0x42420, p if r.random() < 0.15 else r.choice(others))
    rec.i32(m + 0x42414, 0 if r.random() < 0.7 else r.choice(others))
    rec.i32(m + 0x42418, r.choice([0, r.choice(others)]))
    rec.i32(m + 0x6d0, r.randint(0, 679))
    rec.i32(m + 0x6d4, r.choice([r.randint(0, 1049), 0, 3, 4, 1049, 1046, 1045, r.randint(0, 10)]))
    rec.i32(m + 0x6d8, r.choice([0, r.randint(0, 40), r.randint(0, 6), r.randint(10, 30)]))
    rec.i32(m + 0x6dc, r.choice([r.randint(0, 600), r.randint(200, 450), r.randint(-50, 1200)]))
    rec.i16(ball + 0x3eec, r.choice([r.randint(0, 359), 0, 179, 180, 359]))
    rec.i32(ball + 0x14, r.randint(0, 679))
    rec.i32(ball + 0x18, r.randint(0, 1049))
    rec.i16(p + 0x50, r.randint(0, 359))
    rec.i32(p + 0x48, r.choice([r.randint(0, 679), r.randint(300, 380)]))
    rec.i32(p + 0x4c, r.choice([r.randint(0, 1049), r.randint(0, 120), r.randint(930, 1049)]))
    rec.i8(p + 0x5b, r.randint(0, 1))
    rec.i32(p + 0x64, r.choice([0, 0, r.randint(0, 20), r.randint(0, 100)]))
    rec.i32(p + 0xbe0, r.choice([r.randint(0, 20), -2, -1, r.randint(0, 5)]))
    rec.i32(p + 0xbe4, r.choice([r.randint(0, 20), -2, -1, r.randint(0, 5)]))
    rec.i32(p + 0x8c8, r.choice([r.randint(-600, 1300), r.randint(0, 200), 1300, -600]))
    k = r.random()
    if k < 0.1:
        rec.i32(p + 0x64, r.randint(-60, -1))                  # no turning steps
    elif k < 0.2:
        rec.i16(ball + 0x3eec, r.choice([r.randint(0xff00, 0xff38), r.randint(0xff00, 0xffff)]))      # a heading that reads negative (small: the tables stay inside the globals)
    elif k < 0.3:
        rec.i32(m + 0x6dc, r.randint(1150, 3000))
    elif k < 0.5:
        # retries until the spread passes 180
        rec.i32(p + 0x8c8, 1300)
        rec.i32(p + 0xbe0, r.randint(10, 40))
        rec.i32(p + 0xbe4, r.randint(10, 40))
    if r.random() < 0.15:
        rec.i32(mc.u32(m + 0x78) + 0x88, r.choice([1, rand_i32(r)]))
    if r.random() < 0.2:
        # the ball already heads straight at the player: no turn
        bx, by = r.randint(100, 500), r.randint(100, 900)
        dx, dy = r.choice([(0, 100), (100, 0), (0, -100), (-100, 0), (100, 100)])
        rec.i32(ball + 0x14, bx)
        rec.i32(ball + 0x18, by)
        rec.i32(p + 0x48, bx + dx)
        rec.i32(p + 0x4c, by + dy)
        rec.i16(ball + 0x3eec, mc.u16(0x00de1bd8 + (dx // 10 * 400 + dy // 10) * 2))
        k2 = r.random()
        if k2 < 0.4:
            # ... or (nearly) straight away from him: offsets of +-180, +-181
            rec.i16(ball + 0x3eec, (mc.u16(ball + 0x3eec) + r.choice([180, 181, 179])) % 360)
        elif k2 < 0.8:
            # a small turn and as many negative steps: 0 or 1 turning steps
            d = r.randint(-6, 6)
            rec.i16(ball + 0x3eec, (mc.u16(ball + 0x3eec) + d) % 360)
            rec.i32(p + 0x64, -abs(d) + r.choice([0, 0, -1, 1]))
    # edges found by mutation testing (see the P2-L report)
    k = r.random()
    if k < 0.06:
        rec.i32(p + 0xbe0, r.randint(300, 700))                 # a stop heading of 0 or below
    elif k < 0.12:
        rec.i32(p + 0x64, r.randint(-400, -1))                  # 0 or 1 turning steps
    elif k < 0.18:
        rec.i16(ball + 0x3eec, r.choice([0xb3, 0xb4, 0xb5]))
    elif k < 0.3:
        # the restart spot on the player's own goal line (+-4), long kicks
        rec.i8(p + 0x5b, 0)
        rec.i32(m + 0x6d4, mc.i32(p + 0x78) + r.randint(-5, 5))
        rec.i32(m + 0x6d8, r.randint(30, 60))
        rec.i32(m + 0x6dc, r.choice([r.randint(1196, 1206), 1200, 1201]))
        rec.i32(m + 0x423f8, 0)
        rec.i32(m + 0x42420, r.choice(others))
    elif k < 0.36:
        rec.i32(p + 0x8c8, 1300)
        rec.i32(p + 0xbe0, r.randint(10, 40))
        rec.i32(m + 0x6dc, r.randint(60, 420))                  # power near the 0..749 draw
    if mc.u32(m + 0x423f8) and r.random() < 0.7:
        rec.i8(mc.u32(m + 0x423f8) + 0x8a1, r.randint(1, 255))
        rec.i8(mc.u32(m + 0x423f8) + 0x8a2, r.randint(1, 255))
    if r.random() < 0.3:
        rec.i8(m + 0x58, r.choice([r.randint(-30, 30), 10]))    # wind
        rec.i32(ball + 0x3ef8, r.choice([-1, 0]))
    if r.random() < 0.2:
        rec.i32(ball + 4, -1)
    if r.random() < 0.5:
        rec.i8(ball + 0x3eef, r.randint(0, 255))
        rec.i8(m + 0x42413, r.randint(0, 255))
        rec.i8(m + 0x42418, r.randint(0, 255))
        rec.i8(mc.u32(m + 0x78) + 0x87, r.randint(0, 255))
        rec.i8(mc.u32(m + 0x78) + 0x8c, r.randint(0, 255))
    return out + [(0x008ed480, p, [r.choice([0, 0, 0, 1, 0x100])])]


# -- 008d0750 (4.1.0 008c6200) heading with a nudged second answer; 008f6b80
# (4.1.0 008ec4b0) inside the attacked penalty area --------------------------

def coord(r, hi):
    return r.choice([r.randint(0, hi), r.randint(-30, hi + 30), r.randint(0, 40), r.randint(hi - 40, hi)])


def gen_geometry(rec, r):
    w, m = rec.w, rec.w.match
    out = []
    for _ in range(4):
        x0, y0 = coord(r, 679), coord(r, 1049)
        k = r.random()
        if k < 0.25:
            x1, y1 = x0 + r.randint(-9, 9), y0 + r.randint(-9, 9)
        elif k < 0.5:
            x1, y1 = x0 + r.choice([0, r.randint(-250, 250)]), y0 + r.choice([0, r.randint(-250, 250)])
        elif k < 0.6:
            x1, y1 = x0, y0
        else:
            x1, y1 = coord(r, 679), coord(r, 1049)
        out.append((0x008c6200, 0, [x0, y0, x1, y1, w.cells]))
    p = r.choice(w.players)
    rec.i32(m + 0x6c8, r.choice([0, 1 << 17, rand_i32(r)]))
    rec.i8(m + 0x4268c, r.choice([0, 1, r.randint(0, 255)]))
    rec.i32(m + 0x5ebc, r.choice(w.teams))
    if r.random() < 0.3:
        rec.i32(p + 0x80, r.choice([340, r.randint(200, 400)]))
        rec.i32(p + 0x78, r.choice([1049, r.randint(700, 1200)]))
    cx, ln = rec.mc.i32(p + 0x80), rec.mc.i32(p + 0x78)
    for _ in range(3):
        x = r.choice([cx - 220, cx - 219, cx + 219, cx + 220, coord(r, 679)])
        y = r.choice([179, 180, ln - 180, ln - 181, coord(r, 1049)])
        out.append((0x008ec4b0, p, [x, y]))
    return out


# -- 008d2980 (4.1.0 008c83e0): the value of a chance --------------------------

KINDS_1A0 = [300, 0x12d, 0x12e, 0x12f, 0x130, 0x131, 0x132, 0x133, 0x134, 0x135, 0x136, 0x137, 0x13c,
             0x13b, 0x12b, 0x13d, 0]


def gen_chance(rec, r):
    w, m, mc = rec.w, rec.w.match, rec.mc
    ball = mc.u32(m + 0x68)
    team = r.choice(w.teams)
    rec.i8(team + 0x27, r.choice([0, 1, 0, 1, 2]))
    rec.i32(team + 0x580, r.choice([r.randint(0, 6000), r.randint(-100, 9000)]))
    rec.i32(team + 0x584, r.choice([0, r.randint(0, 9), r.randint(-20, 20)]))
    rec.i8(team + 0x570, r.randint(0, 1))
    rec.i16(m + 6, r.choice([0xe0, 0xe0, 0xdc, 0xdb, 0xda, 0xd9, 0xd8, 0xd5, 0xd4, 0xd1, 0xd0, 0xcd, 0xcc, 0xc8]))
    rec.i16(m + 0x1c6, r.choice([r.randint(0, 359), r.randint(-400, 400), 0, 180, 30, 31, 210, 211]))
    for o, hi in ((0x1cc, 679), (0x1e0, 679)):
        rec.i32(m + o, coord(r, hi))
    for o in (0x1d0, 0x1e4):
        rec.i32(m + o, r.choice([coord(r, 1049), r.randint(0, 200), r.randint(850, 1049)]))
    if r.random() < 0.1:
        rec.i32(m + 0x1e0, mc.i32(m + 0x1cc))
        rec.i32(m + 0x1e4, mc.i32(m + 0x1d0))
    rec.i32(m + 0x1b0, r.choice([r.randint(0, 400), r.randint(0, 250), 180, 181, 220, 221, 200, 201,
                                 r.randint(-20, 1200)]))
    rec.i32(m + 0x1b8, r.choice([r.randint(-50, 200), r.randint(0, 100)]))
    rec.i32(m + 0x1bc, r.choice([r.randint(0, 900), 600]))
    rec.i32(m + 0x1c0, r.choice([r.randint(0, 30), r.randint(-50, 50)]))
    rec.i32(m + 0x1d4, r.choice([r.randint(0, 20), r.randint(-30, 40), 5]))
    rec.i32(m + 0x1a0, r.choice(KINDS_1A0))
    rec.i32(m + 0x1a4, r.choice([r.randint(0, 679), r.randint(300, 380)]))
    rec.i8(m + 0x1e8, r.choice([0, 0, 1]))
    rec.i8(m + 0x1e9, r.choice([0, 1]))
    pl = w.players
    sh = r.choice(pl)
    k = r.random()
    rec.i32(m + 0x42414, 0 if k < 0.08 else sh)
    rec.i32(m + 0x1dc, sh if r.random() < 0.85 else r.choice(pl))
    rec.i32(m + 0x42420, sh if r.random() < 0.5 else r.choice(pl))
    rec.i32(m + 0x42674, 0 if r.random() < 0.2 else r.choice(pl))
    now = mc.i32(m + 0xb0)
    rec.i32(m + 0x5ed0, now - r.randint(-20, 50))
    for q in set([sh, mc.u32(m + 0x42674) or sh]):
        rec.i8(q + 0x5b, r.randint(0, 1))
        rec.i32(q + 0x938, r.choice([r.randint(0, 3000), r.randint(-100, 9000)]))
        rec.i32(q + 0x944, now - r.choice([0, r.randint(0, 30), r.randint(-10, 100)]))
        rec.i32(q + 0x988, now - r.choice([0, 8, 9, r.randint(0, 30), r.randint(-10, 100)]))
        rec.i32(q + 0x93c, r.choice([0, 1, 2, 3, r.randint(-3, 8)]))
        rec.i32(q + 0x98c, coord(r, 679))
        rec.i32(q + 0x990, coord(r, 1049))
    if r.random() < 0.3:
        rec.i32(sh + 0x944, mc.i32(sh + 0x988))
    if r.random() < 0.3:
        rec.i32(m + 0x42674, 0)
    # the ball's own history window (ball +4 first tick, +0x10 a tick)
    if r.random() < 0.6:
        first = now - r.randint(-2, 60)
        rec.i32(ball + 4, r.choice([first, -1, 0, now, now - 1]))
        rec.i32(ball + 0x10, r.choice([now, now - r.randint(0, 40), -1, now + 1]))
    gk = mc.u32(m + (0x108fb - mc.i8(team + 0x27)) * 4) if mc.i8(team + 0x27) in (0, 1) else 0
    if gk and r.random() < 0.5:
        # a shot near the keeper's goal
        rec.i32(m + 0x1e0, mc.i32(gk + 0x80) + r.randint(-150, 150))
        gy = mc.i32(gk + 0x78) if mc.u8(gk + 0x5b) == 0 else 0
        rec.i32(m + 0x1e4, gy + r.randint(-200, 200))
        rec.i32(m + 0x1cc, mc.i32(gk + 0x80) + r.randint(-150, 150))
        rec.i32(m + 0x1d0, gy + r.randint(-300, 300))
        rec.i32(m + 0x6c8, r.choice([0, 1 << 17]))
    k = r.random()
    if k < 0.15 and mc.u32(m + 0x42414):
        # the last kicker is the shooter's side player
        q = mc.u32(m + 0x42414)
        sp = mc.u32(m + (0x108fb - mc.i8(q + 0x74)) * 4)
        if sp and sp != q:
            rec.i32(m + 0x42420, sp)
            rec.i32(team + 0x580, r.choice([r.randint(5000, 40000), r.randint(0, 9000)]))
            rec.i32(q + 0x938, r.choice([r.randint(5000, 40000), r.randint(0, 12000), r.randint(10000, 16000)]))
            rec.i32(q + 0x93c, r.choice([0, 0, 1]))
    elif k < 0.25 and gk:
        # the shot starts on the keeper's goal line spot: equal points
        rec.i32(m + 0x1e0, mc.i32(gk + 0x80))
        rec.i32(m + 0x1e4, mc.i32(gk + 0x78) if mc.u8(gk + 0x5b) == 0 else 0)
        rec.i32(m + 0x1b0, r.randint(0, 180))
        if r.random() < 0.5:
            rec.i32(m + 0x1cc, mc.i32(sh + 0x80))
            rec.i32(m + 0x1d0, mc.i32(sh + 0x78) if mc.u8(sh + 0x5b) else 0)
    elif k < 0.45:
        rec.i16(m + 6, r.choice([0xe0, 0xdb, 0xdc]))
        rec.i32(m + 0x1a0, r.choice([0x12f, 0x13c, 0x132, 0x133, 0x135, 0x13c, 300, 300]))
        rec.i32(sh + 0x93c, 0)
        rec.i8(m + 0x1e8, 0)
        rec.i8(m + 0x1e9, r.randint(0, 1))
        rec.i32(team + 0x580, r.choice([r.randint(-5000, 0), r.randint(0, 9000)]))
        rec.i32(team + 0x584, 0)
    c = w.cells
    kind = r.choice([0, 1, 2, 0x101, 0])
    rec.put(c, bytes(r.randint(0, 255) for _ in range(16)))
    return [(0x008c83e0, m, [team, c, c + 4, c + 8, c + 12 + r.randint(0, 3), kind])]


# -- 008fdcb0 (4.1.0 008f3500): may a commentary line be used now ----------------

LINES = [0x219e, 0x219f, 0x21a0, 0x21a1, 0x21a2, 0x21b0, 0x21b1, 0x21b2, 0x21b3, 0x21b4, 0x21b5, 0x21b6,
         0x21b7, 0x21b8, 0x21fd, 0x2200, 0x2204, 0x2205]


def gen_line_allowed(rec, r):
    w, m, mc = rec.w, rec.w.match, rec.mc
    out = reseed(rec, r, COMMENTARY_RANDOM)
    p = r.choice(w.players)
    c60 = mc.u32(p + 0xc60)
    line = r.choice(LINES * 4 + [r.randint(8000, 0x2217), 7999, 8000, 0x2217, 0x2218, 0x219d, 0x2206,
                                 r.randint(-0x8000, 0x7fff)])
    rec.i8(m + 0x41da8, 0 if r.random() < 0.04 else r.randint(1, 255))
    side = mc.i8(p + 0x74)
    if 8000 <= line <= 0x2217:
        rec.i8(m + side * 0x2d8 + line + 0x3fee5, 1 if r.random() < 0.05 else 0)
    if r.random() < 0.7:
        rec.i8(m + 8, 1)
        rec.i8(m + 0x6b4, r.choice([r.randint(0, 120), r.randint(0, 255), 20, 21]))
    else:
        rec.i8(m + 8, 0)
    rec.i32(p + 0xa8c, r.choice([r.randint(5000, 11000), r.randint(6800, 10200), 0x1964, 0x1963, 8000, 7999,
                                 7000, 6999, 0x26ac, 0x2328, r.randint(2000, 6600), r.randint(2000, 6600)]))
    rec.i8(c60 + 0xe, r.choice([0, 0, 1, 2]))
    rec.i8(c60 + 0x12, r.choice([0, 1, 2, 3, 4, 5, r.randint(0, 40)]))
    rec.i8(c60 + 0x13, r.randint(0, 4))
    rec.i8(c60 + 0x14, r.choice([0, 0, 1, 2]))
    rec.i8(c60 + 0x16, r.randint(0, 4))
    rec.i8(c60 + 0x1f, r.choice([0, r.randint(-20, 90), r.randint(0, 120)]))
    rec.i8(c60 + 0x34, r.choice([0, 1, 2, 3, r.randint(0, 9)]))
    rec.i8(p + 0x818, r.choice([r.randint(0, 9), 8, 9, r.randint(-3, 12)]))
    n = r.choice([-1, 0, 1, 2, 4, 8])
    rec.i8(p + 0x388, n)
    for i in range(max(n, 0) + 1):
        rec.i8(p + 0x390 + i * 20, 0x56 if r.random() < 0.7 else r.choice([0, 0x55, 0x57]))
        rec.i8(p + 0x393 + i * 20, r.choice([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 0x19, 0x1a, 0x1b, 0x1d, 0x23, 0x24,
                                             r.randint(-5, 40)]))
    rec.i16(p + 0x870, r.choice([0x59, 0x5a, r.randint(0, 200)]))
    rec.i8(p + 0x7be, r.choice([r.randint(10, 25), 15, 16, 18, 19]))
    rec.i8(p + 0x882, r.randint(0, 255))
    rec.i32(p + 0x848, r.choice([0, 0, 1]))
    for o in (0xb74, 0xb78, 0xb7c, 0xb80):
        rec.i32(p + o, r.choice([r.randint(0, 30), r.randint(0, 100), 0]))
    rec.i32(p + 0xbac, r.choice([10, 11, r.randint(0, 30)]))
    rec.i8(p + 0x874, r.choice([0, 1, -1, r.randint(-5, 5)]))
    rec.i32(p + 0x370, r.choice([4, 5, r.randint(0, 10)]))
    for t in w.teams:
        rec.i8(t + 0x630, r.choice([0, 1]))
        rec.i8(t + 4, r.randint(0, 4))
        rec.i8(t + 0x4ac, r.choice([0, 0, r.randint(0, 3)]))
    for q in w.players:
        if q != p and r.random() < 0.5:
            rec.i32(q + 0xb74, r.choice([60, 61, r.randint(0, 100)]))
            rec.i32(q + 0xa8c, mc.i32(p + 0xa8c) - r.choice([999, 1000, r.randint(-500, 3000)]))
    if r.random() < 0.4:
        # the gated lines, with the gates open
        line = r.choice([0x219e, 0x219e, 0x21b1, 0x21b2, 0x21b7, 0x2200, 0x2204, 0x21a2, 0x21b6, 0x21b8, 0x21b8, 0x21b0, 0x21b3, 0x2205])
        if 8000 <= line <= 0x2217:
            rec.i8(m + side * 0x2d8 + line + 0x3fee5, 0)
        rec.i8(c60 + 0xe, 1 if line == 0x21b6 else 0)
        rec.i8(c60 + 0x14, 0)
        rec.i8(c60 + 0x34, r.randint(0, 3))
        rec.i8(p + 0x818, r.randint(-2, 9))
        rec.i32(p + 0x848, 0 if r.random() < 0.9 else 1)
        rec.i8(m + 8, 1)
        rec.i8(m + 0x6b4, r.randint(40, 120))
        rec.i8(c60 + 0x1f, r.randint(-10, 40))
        rec.i32(p + 0xa8c, r.choice([r.randint(4000, 6600), r.randint(6000, 9000)]))
        rec.i8(p + 0x388, r.choice([r.randint(0, 6), -1]))
        rec.i8(c60 + 0x16, r.randint(0, 4))
        rec.i8(p + 0x7be, r.randint(14, 30))
        rec.i32(p + 0xbac, r.randint(5, 20))
        if line == 0x2204:
            rec.i32(p + 0xa8c, r.randint(7900, 9000))
        if line == 0x21b6:
            rec.i32(p + 0x848, r.randint(0, 1))
            rec.i32(p + 0xa8c, r.randint(7000, 11000))
            rec.i8(c60 + 0x1f, r.randint(-40, 20))
        if line == 0x21a2:
            rec.i8(c60 + 0x12, r.randint(1, 2))
            rec.i8(c60 + 0x1f, r.randint(-30, 20))
    if r.random() < 0.5:
        # edges found by mutation testing: ratings across the drawn
        # thresholds, form and sums at their limits
        line = r.choice(LINES)
        if 8000 <= line <= 0x2217:
            rec.i8(m + side * 0x2d8 + line + 0x3fee5, 0)
        rec.i8(m + 8, 1)
        mn = r.randint(60, 120)
        rec.i8(m + 0x6b4, mn)
        f = r.choice([r.randint(0, 100), 30, 31, 0x36, 0x37, 0x38, 0x3b, 0x3c, 0x41, 0x42, 0x4b, 0x4c, 0x4d])
        rec.i8(c60 + 0x1f, mn - f)
        rec.i32(p + 0xa8c, r.choice([r.randint(6900, 9200), r.randint(7200, 9100), 8000, 7999, 8001,
                                     0x26ab, 0x26ac, 0x2327, 0x2328, r.randint(4000, 6600)]))
        rec.i8(c60 + 0xe, r.choice([0, 0, 1]))
        rec.i8(c60 + 0x14, r.choice([0, 0, 1, 2]))
        rec.i8(c60 + 0x13, r.randint(0, 3))
        rec.i8(c60 + 0x34, r.randint(0, 3))
        rec.i8(c60 + 0x12, r.randint(1, 8))
        rec.i8(p + 0x818, r.randint(-2, 9))
        rec.i32(p + 0x848, 0 if r.random() < 0.8 else 1)
        rec.i8(p + 0x388, r.randint(0, 6))
        rec.i8(p + 0x882, r.choice([r.randint(0, 255), 0x38, 0x08, 0x20, 0x01, 0x06, 0x04]))
        tot = r.choice([29, 30, 31, 59, 60, 61, r.randint(0, 100)])
        parts = [r.randint(0, tot) for _ in range(3)]
        parts.sort()
        vals = [parts[0], parts[1] - parts[0], parts[2] - parts[1], tot - parts[2]]
        for o, v in zip((0xb74, 0xb78, 0xb7c, 0xb80), vals):
            rec.i32(p + o, v)
        if r.random() < 0.3:
            rec.i32(p + 0xb74, r.choice([0x45, 0x46, 0x47, 80]))
        rec.i32(p + 0xbac, r.choice([10, 11, r.randint(0, 20)]))
        rec.i16(p + 0x870, r.choice([0x59, 0x5a, 200]))
        rec.i8(p + 0x7be, r.randint(14, 20))
        rec.i8(c60 + 0x16, r.randint(0, 4))
        if r.random() < 0.3:
            for t in w.teams:
                rec.i8(t + 0x528, 0)
    if line == 0x2200 and r.random() < 0.5:
        rec.i8(p + 0x882, 0x38)
        rec.i32(p + 0xb74, r.randint(71, 100))
        rec.i32(p + 0xa8c, r.randint(8000, 11000))
        for q in w.players:
            if q != p:
                rec.i32(q + 0xb74, r.randint(0, 60))
                if r.random() < 0.15:
                    rec.i32(q + 0xb74, r.choice([60, 61, 90]))
                    rec.i32(q + 0xa8c, mc.i32(p + 0xa8c) - r.choice([999, 1000, 0, 2000]))
        for t in w.teams:
            if r.random() < 0.08:
                rec.i8(t + 0x528, 0)
    return out + [(0x008f3500, p, [line & 0xffff])]


# -- 0090f190 / 0090f4f0 / 00904de0 (4.1.0 00904210 / 00904430 / 008fa550):
# clear through on goal --------------------------------------------------------

def gen_clear_through(rec, r):
    w, m, mc = rec.w, rec.w.match, rec.mc
    p = r.choice(w.players)
    team, other = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    last = mc.u32(other + 0x52c)
    rec.i16(m + 6, r.choice([0xe0, 0xdd, 0xdc, 0xd0]))
    side = r.randint(0, 1)
    rec.i8(p + 0x5b, side)
    ln = mc.i32(p + 0x78)
    gy = ln if side else 0
    rec.i32(p + 0x48, r.choice([r.randint(0, 679), r.randint(200, 480)]))
    rec.i32(p + 0x4c, r.choice([r.randint(0, 1049), gy + r.randint(-400, 400), r.randint(100, 950)]))
    if last:
        rec.i32(last + 0x48, mc.i32(p + 0x48) + r.choice([r.randint(-400, 400), 199, 200, -200, -199, 0]))
        rec.i32(last + 0x4c, mc.i32(p + 0x4c) + r.randint(-150, 150))
        rec.i8(last + 0x5b, r.randint(0, 1))
    rec.i32(p + 0x348, r.randint(0, 20))
    rec.i8(p + 0x9bb, 1 if r.random() < 0.7 else 0)
    rec.i32(p + 0x8b0, r.choice([49, 50, r.randint(0, 100)]))
    rec.i16(p + 0x50, r.randint(0, 359))
    rec.i8(p + 0x9c4, r.randint(0, 3))
    rec.i8(p + 0x8a1, r.choice([0, 0, 1]))
    rec.i8(p + 0x9c0, r.choice([0, 0, 0, 1]))
    rec.i32(team + 0x530, p if r.random() < 0.4 else r.choice(w.players))
    for q in w.players:
        if q != p and r.random() < 0.3:
            rec.i32(q + 0x48, mc.i32(p + 0x48) + r.randint(-200, 200))
            rec.i32(q + 0x4c, mc.i32(p + 0x4c) + r.randint(-300, 300))
    if r.random() < 0.3:
        # aimed at goal and well clear
        rec.i32(p + 0x48, r.randint(250, 430))
        rec.i32(p + 0x4c, abs(gy - r.randint(150, 400)))
        rec.i8(p + 0x9c4, 1)
    if r.random() < 0.35 and last:
        # the "nearer than the last man" path, at its edges
        rec.i16(m + 6, 0xe0)
        rec.i8(p + 0x9bb, 1)
        rec.i32(p + 0x8b0, 99)
        rec.i32(p + 0x348, 0)
        rec.i32(last + 0x48, mc.i32(p + 0x48) + r.choice([199, 200, 201, -199, -200, -201, r.randint(-300, 300)]))
        ly = mc.i32(p + 0x4c) + (r.randint(20, 300) if side else -r.randint(20, 300))
        rec.i32(last + 0x4c, ly if r.random() < 0.9 else mc.i32(p + 0x4c))
        out = [(0x00904210, p, [r.randint(-400, 400), r.choice([0, r.choice(w.players)]), 0, r.choice([0, 1])])]
        return out
    out = []
    k = r.random()
    if k < 0.6:
        out.append((0x00904210, p, [r.choice([0, r.randint(-50, 100), 0x26]),
                                    r.choice([0, 0, r.choice(w.players)]), r.choice([0, 1, 0, 0x100]),
                                    r.choice([0, 0, 1])]))
    elif k < 0.85:
        out.append((0x00904430, r.choice(w.players), [p]))
    else:
        rec.i32(m + 0x6c8, r.choice([0, 1 << 17]))
        out.append((0x008fa550, p, []))
    return out


GROUPS = {
    'm4-p2l-clear-through': (snap(0x0090f190, 0), gen_clear_through, 3.0),
    'm4-p2l-clear-through-b': (snap(0x0090f190, 20), gen_clear_through, 0.5),
    'm4-p2l-line-allowed': (snap(0x008fdcb0, 0), gen_line_allowed, 6.0),
    'm4-p2l-line-allowed-b': (snap(0x008fdcb0, 9), gen_line_allowed, 0.5),
    'm4-p2l-chance': (snap(0x008d2980, 0), gen_chance, 2.5),
    'm4-p2l-chance-b': (snap(0x008d2980, 6), gen_chance, 1.0),
    'm4-p2l-geometry': (snap(0x008fb5a0, 0), gen_geometry, 1.0),
    'm4-p2l-offsets': (snap(0x008fb5a0, 0), gen_offsets, 0.5),
    'm4-p2l-kick-away': (snap(0x008f7b40, 0), gen_kick_away, 1.0),
    'm4-p2l-kick-away-b': (snap(0x008f7b40, 5), gen_kick_away, 0.5),
    'm4-p2l-shot-line': (snap(0x008fb5a0, 0), gen_shot_line, 2.0),
    'm4-p2l-shot-line-b': (snap(0x008fb5a0, 7), gen_shot_line, 0.5),
}


# -- P2-L2 ----------------------------------------------------------------------
# 008c6ef0 (4.1.0 008bd030): plan a person's run into his position history.
#
# The original builds each history record in a stack local and copies it
# whole, so record bytes +9..+0xb and +0x12..+0x13 (struct padding) get
# whatever the stack held. No code of the exe reads them (P2-L2: static scan
# of every pointer taken from MATCH_PERSON +0x14 and read hooks on the
# history buffers over whole real matches, copy/p2/histprobe.py,
# histstatic.py). The port writes the members only, so the fixtures drop
# the original's changes to those bytes ("masked": how many) and the port
# must leave them as they were.

HIST_BYTES = 0x10680
PADDING = {9, 10, 11, 0x12, 0x13}


def mask_padding(mc, case, persons):
    """Drop changes to history padding bytes of the given persons from case."""
    spans = []
    for p in persons:
        h = mc.u32(p + 0x14)
        if h:
            spans.append(h)
    out, masked = [], 0
    for addr, hx in case['changes']:
        b = bytes.fromhex(hx)
        run_a, run = None, bytearray()
        for k, v in enumerate(b):
            a = addr + k
            pad = any(h <= a < h + HIST_BYTES and (a - h) % 0x1c in PADDING for h in spans)
            if pad:
                masked += 1
                if run:
                    out.append([run_a, run.hex()])
                run_a, run = None, bytearray()
                continue
            if not run:
                run_a = a
            run.append(v)
        if run:
            out.append([run_a, run.hex()])
    case['changes'] = out
    if masked:
        case['masked'] = masked
    return case


def _masked_run(run):
    """Recorder.run, then drop history padding changes of the persons a
    group's generator names in rec.p2l2_mask (set before each case; groups
    that do not set it are unaffected)."""
    def masked(self, calls):
        persons = getattr(self, 'p2l2_mask', None)
        case, err = run(self, calls)
        if case is not None and persons:
            mask_padding(self.mc, case, persons)
        return case, err
    masked.p2l2 = True
    return masked


if not getattr(oracle_lib.Recorder.run, 'p2l2', False):
    oracle_lib.Recorder.run = _masked_run(oracle_lib.Recorder.run)


def persons_of(w):
    out = list(w.players)
    if w.call['ecx'] not in out:
        out.append(w.call['ecx'])
    for o in (0x70, 0x423f8):
        try:
            q = w.mc.u32(w.match + o)
        except Exception:
            q = 0
        if HEAP <= q < HEAP + 0x04000000 and q not in out and w.mc.u32(q + 0x14):
            out.append(q)
    return out


PATH_FLAGS = [0, 2, 4, 8, 0x10, 0x18, 0x20, 0x40, 0x80, 0x100, 0x180, 0x200, 0x400, 0x800, 0x1000, 0x2000,
              0x4000, 0x8000, 0x10000, 0x20000, 0x40000, 0x80000, 0x100000, 0x200000, 0x400000,
              0x100004, 0x100002, 0x108000, 0x101000, 0x2000]


def gen_path(rec, r):
    w, m, mc = rec.w, rec.w.match, rec.mc
    out = reseed(rec, r, MATCH_RANDOM)
    ps = persons_of(w)
    rec.p2l2_mask = ps
    p = r.choice(ps) if r.random() < 0.8 else w.call['ecx']
    ball = mc.u32(m + 0x68)
    now = mc.i32(m + 0xb0)
    kind = mc.u8(p + 0x10)
    if r.random() < 0.15:
        rec.i8(p + 0x10, r.choice([4, 4, 3, 2, 1, 0]))
        kind = mc.u8(p + 0x10)
    # where he is and which way he faces
    if r.random() < 0.7:
        rec.i32(p + 0x48, r.randint(-30, 700))
        rec.i32(p + 0x4c, r.randint(-30, 1080))
    rec.i16(p + 0x50, r.choice([r.randint(0, 359), 0, 90, 180, 270, 359]))
    rec.i16(p + 0x58, r.randint(0, 359))
    rec.i32(p + 0x54, r.choice([0, 0, r.randint(0, 200), r.randint(1, 30)]))
    rec.i16(p + 0x60, r.choice([r.randint(1, 60), r.randint(5, 30), 45, 9, 10, 1]))
    rec.i32(p + 0x344, r.choice([r.randint(0, 20), r.randint(-5, 30), 0, 15, 20, 21, -1]))
    rec.i32(p + 0x34c, r.randint(-20, 30))
    rec.i32(p + 0x350, r.choice([r.randint(0, 20), r.randint(-8, 40)]))
    rec.i32(p + 0xb0, r.randint(0, 200))
    b4 = r.choice([r.randint(500000, 1000000), r.randint(0, 20000), r.randint(0, 10000)])
    rec.i32(p + 0xb4, b4)
    rec.i32(p + 0xb8, r.choice([r.randint(0, 20000), b4 - 6999, b4 - 7000, b4 - 7001, r.randint(-100, 100)]))
    rec.i32(p + 0xbd0, r.randint(0, 100))
    rec.i32(p + 0xc4c, r.randint(0, 20))
    rec.i32(p + 0xc50, r.randint(0, 20))
    rec.i32(p + 0xc54, r.choice([r.randint(0, 20), r.randint(-10, 70)]))
    rec.i8(p + 0x8ad, r.choice([0, 0, 1]))
    rec.i32(p + 0x8f4, r.choice([0, 0x1c2, 0x1c3, 0x1c4, r.randint(0, 0x300)]))
    rec.i8(p + 0x5b, r.randint(0, 1))
    if r.random() < 0.4:
        rec.i32(m + 0x423f8, p)
    # match and ball
    rec.i16(m + 6, r.choice([0xe0, 0xdf, 0xde, 0xd0]))
    rec.i8(m + 0x58, r.choice([0, 1, -1, r.randint(-128, 127)]))
    rec.i16(m + 0x5c, r.randint(0, 359))
    rec.i32(m + 0x60, r.randint(-5, 20))
    rec.i32(m + 0xa0f44, r.choice([r.randint(0, 3000), mc.i32(m + 0xa0f44)]))
    for o, hi in ((0x6d0, 680), (0x6d4, 1050), (0x6e0, 680), (0x6e4, 1050)):
        if r.random() < 0.6:
            rec.i32(m + o, r.randint(-20, hi + 20))
    if r.random() < 0.5:
        rec.i32(m + 0x6c8, r.choice([0x200, 0x201, 0, mc.u32(m + 0x6c8) | 0x200, mc.u32(m + 0x6c8)]))
        rec.i32(m + 0x1f8, r.choice([0, 0, 1]))
        rec.i32(ball + 0x3ef0, r.choice([0, 0, 1]))
        rec.i32(ball + 0x3ef8, r.choice([-1, -1, 0]))
        rec.i32(ball + 0x10, r.choice([-1, now, now + r.randint(1, 60), now + r.randint(-5, 10)]))
    px, py = mc.i32(p + 0x48), mc.i32(p + 0x4c)
    k = r.random()
    if k < 0.1:
        x, y = px, py
    elif k < 0.6:
        x, y = px + r.randint(-300, 300), py + r.randint(-300, 300)
    elif k < 0.8:
        x, y = px + r.randint(-40, 40), py + r.randint(-40, 40)
    else:
        x, y = r.randint(-20, 700), r.randint(-20, 1070)
    speed = r.choice([r.randint(0, 200), r.randint(20, 180), 0x14, 0x13, 0x1e, 0x1d, r.randint(1, 400)])
    flags = r.choice(PATH_FLAGS)
    if r.random() < 0.5:
        flags |= r.choice(PATH_FLAGS)
    if r.random() < 0.2:
        flags = r.getrandbits(24) & ~8 if r.random() < 0.8 else r.getrandbits(24)
    tick = -1
    if r.random() < 0.35:
        a24, a34 = mc.i32(p + 0x24), mc.i32(p + 0x34)
        if a34 >= a24 >= 0:
            tick = r.choice([a24, a34, r.randint(a24, a34 + 3), now])
            if tick - a24 > 1500 or tick < a24:
                tick = -1
    bb = r.choice([0, 0, 1, r.randint(0, 255)])
    return out + [(0x008bd030, p, [x, y, speed, flags, tick, bb])]


GROUPS.update({
    'm4-p2l-path': (snap(0x008c6ef0, 0), gen_path, 2.0),
    'm4-p2l-path-b': (snap(0x008c6ef0, 20), gen_path, 1.0),
    'm4-p2l-path-c': (snap(0x008c6ef0, 33), gen_path, 1.0),
})


# 00972f70 (4.1.0 009665f0): the referee judges a foul (code, card, text).

FOUL_CODES = ([0x25c, 500, 0x1f5, 0x1f6, 0x1f7, 0x1f8, 0x1f9, 0x1fa, 0x1fb, 0x1fc, 0x1fd, 0x1fe, 0x1ff,
               0x2bd, 0x2be, 0x2bf, 0x2c0, 0x2c3, 900, 800, 0x321, 0x322, 0x323, 0x324, 0x325, 0x326,
               0x385, 0x386, 0x79, 0x192, 0x1f3, 0x200, 0x25b, 0x25d, 0x2c1, 0x2c2, 0x327, 0x384, 0x387, 0x5dc, 0])


def gen_foul(rec, r):
    w, m, mc = rec.w, rec.w.match, rec.mc
    out = scripted_draws(rec, r, MATCH_RANDOM, 24, r.choice([0.2, 0.4, 0.6])) if r.random() < 0.6 else reseed(rec, r, MATCH_RANDOM)
    ref = w.call['ecx']
    rec.p2l2_mask = [ref]
    pl = r.choice(w.players)
    others = [q for q in w.players if mc.u32(q + 0x6c) != mc.u32(pl + 0x6c)] or w.players
    op = r.choice(others) if r.random() < 0.75 else (0 if r.random() < 0.8 else r.choice(w.players))
    now = mc.i32(m + 0xb0)
    rec.i16(m + 6, r.choice([0xd0, 0xd1, 0xd4, 0xd5, 0xdb, 0xdc, 0xdd, 0xe0, 0xe0]))
    disc = mc.u32(pl + 0xc60)
    rec.i8(disc + 0x16, r.choice([0, 1, 2, 3, 5, 10, 20, r.randint(0, 255)]))
    rec.i8(disc + 0x19, r.choice([0, 0, 1, 2, 3]))
    rec.i32(m + 0x6d8, r.choice([0, 1, 2, 9, 10, 11, 14, 15, 16, 20, r.randint(-3, 30)]))
    rec.i32(mc.u32(pl + 0x6c) + 0x56c, r.choice([0, 1, 2, 3, 4]))
    rec.i32(pl + 0x64, r.randint(0, 45))
    rec.i8(pl + 0x5b, r.randint(0, 1))
    if r.random() < 0.6:
        rec.i32(pl + 0x48, r.randint(0, 680))
        rec.i32(pl + 0x4c, r.choice([r.randint(0, 1050), r.randint(0, 320), r.randint(730, 1050)]))
    rec.i8(pl + 0x8af, r.choice([0, 0, 1]))
    rec.i16(pl + 0x882, r.choice([0, 1, r.randint(0, 0xffff)]))
    rec.i32(pl + 0xbc8, r.randint(0, 220))
    rec.i8(pl + 0x8a6, r.choice([1, 1, 1, 0, 2]))
    rec.i8(pl + 0xaa1, r.choice([0, 1]))
    rec.i32(pl + 0x77c, r.randint(-1000, 1000))
    rec.i32(pl + 0x8cc, r.choice([0xd0, 0x1f5, r.randint(0, 0x400)]))
    if op:
        rec.i8(op + 0x9c0, r.choice([0, 0, 1]))
        rec.i8(op + 0x9c1, r.choice([0, 1, 1]))
        rec.i32(op + 0x8cc, r.choice([0xd0, 0xd0, 0xd1, 0, r.randint(0, 0x400)]))
        rec.i32(op + 0x8d4, r.choice([now, now, now - 1, now + 1]))
        rec.i32(op + 0x64, r.randint(0, 45))
        rec.i8(op + 0x5b, r.randint(0, 1))
        if r.random() < 0.6:
            rec.i32(op + 0x48, r.randint(0, 680))
            rec.i32(op + 0x4c, r.choice([r.randint(0, 1050), r.randint(0, 320), r.randint(730, 1050)]))
    rec.i32(m + 0x423e4, r.choice([0, 0, pl, r.choice(w.players)]))
    ball = mc.u32(m + 0x68)
    rec.i32(ball + 0x3ef0, r.choice([mc.u32(pl + 0x70), mc.u32(pl + 0x6c), 0]))
    if r.random() < 0.5:
        rec.i32(pl + 0x4c, r.choice([0, 19, 20, mc.i32(pl + 0x78) - 19, mc.i32(pl + 0x78) - 20, r.randint(0, 60)]))
    q = r.choice([0, r.choice(w.players), r.choice(others)])
    rec.i32(m + 0x42408, q)
    if q:
        rec.i8(q + 0x9c0, r.choice([0, 1, 1]))
    rec.i32(m + 0x1ec, r.choice([-1, 0, 5]))
    rec.i32(m + 0x44, r.choice([0, 1, 2, 3, 3, 4]))
    for o in (0x6d0, 0x6d4):
        if r.random() < 0.4:
            rec.i32(m + o, r.randint(0, 1050))
    n = r.choice([0, 0, 1, 2, 3, 5])
    rec.i32(m + 0x42550, n)
    for i in range(n):
        rec.i32(m + 0x42554 + 4 * i, pl if r.random() < 0.35 else r.choice(w.players))
        rec.i32(m + 0x425ac + 4 * i, r.choice([0x1fb, 0x1fc, 0x1fd, 0x1fe, 0x1ff, 0x1f8]))
        rec.i32(m + 0x42604 + 4 * i, r.choice([0, 1, 2, 2, 3, 4]))
        rec.i8(m + 0x4265c + i, r.randint(0, 255))
    rec.i32(m + 0x108, r.choice([0, now + r.randint(0, 100), now + 40]))
    code = r.choice(FOUL_CODES)
    quiet = r.choice([0, 0, 0, 1])
    if r.random() < 0.15:
        # a caution (card 1) for a severe foul by a player already in the
        # incident list: the list-update branches
        code, op, quiet = 0x1ff, 0, 0
        rec.i16(m + 6, 0xe0)
        rec.i8(disc + 0x19, 0)
        rec.i8(disc + 0x16, r.choice([0, 1]))
        rec.i32(m + 0x44, 3)
        rec.i8(pl + 0x8a6, 1)
        rec.i8(pl + 0xaa1, 0)
        rec.i32(m + 0x42550, r.choice([1, 2]))
        rec.i32(m + 0x42554, pl)
        rec.i32(m + 0x42604, r.choice([0, 1, 2, 3, 4]))
    cells = w.cells
    rec.i32(cells, r.randint(0, 9))
    rec.i8(cells + 4, r.randint(0, 255))   # the callee clears it on entry
    return out + [(0x009665f0, ref, [pl, op, code, cells, cells + 4, quiet])]


GROUPS.update({
    'm4-p2l-foul': (snap(0x00972f70, 0), gen_foul, 8.0),
    'm4-p2l-foul-b': (snap(0x00972f70, 15), gen_foul, 1.0),
})


# 008c8370 (4.1.0 008be440) MATCH_REFEREE::judge_challenge. No real call
# samples (the real matches never reached it): the worlds are those of
# 00972f70's samples, whose `this` is the referee.

CHALLENGE_CODES = ([0x2bd, 0x2be, 0x2bf, 0x2c0, 800, 0x321, 0x322, 0x323, 0x324, 0x325, 0x326, 900, 0x385, 0x386,
                    0x25c, 500, 0x1f5, 0x1f6, 0x1f7, 0x1f8, 0x1f9, 0x1fa, 0x1fb, 0x1fc, 0x1fd, 0x1fe, 0x1ff,
                    0x1f4 - 1, 0x200, 0x25b, 0x25d, 0x2bc, 0x2c1, 0x31f, 0x327, 0x384, 0x387, 0])


def gen_challenge(rec, r):
    w, m, mc = rec.w, rec.w.match, rec.mc
    out = scripted_draws(rec, r, MATCH_RANDOM, 24, r.choice([0.2, 0.4, 0.6])) if r.random() < 0.7 else reseed(rec, r, MATCH_RANDOM)
    ref = w.call['ecx']
    pl = r.choice(w.players)
    others = [q for q in w.players if mc.u32(q + 0x6c) != mc.u32(pl + 0x6c)] or w.players
    other = r.choice(others) if r.random() < 0.8 else 0
    rec.i32(pl + 0x8cc, r.choice(CHALLENGE_CODES))
    # wide leanings make the draw sizes 0 or 1 (always 0) or negative,
    # which drives the deep branches of the chains
    rec.i32(ref + 0x35c, r.choice([1, 4, 10, 20, 40, 41, 44, r.randint(1, 60), 61, 64, 68, 80, 100, 120,
                                   r.randint(40, 140)]))
    rec.i32(ref + 0x6c, r.choice([mc.u32(pl + 0x6c), mc.u32(pl + 0x70), 0]))
    rec.i32(m + 0x423f8, r.choice([pl, pl, 0, r.choice(w.players), r.choice(others)]))
    rec.i32(m + 0x423e4, r.choice([0, 0, pl, r.choice(w.players)]))
    rec.i32(m + 0x6d8, r.choice([0, 1, 2, 10, 11, 14, 15, 16, 20, r.randint(-3, 30)]))
    rec.i32(pl + 0x8c8, r.choice([0, -5, 1, 50, 100, 101, 150, r.randint(-20, 300), 0x800000, 0x7fffff]))
    rec.i32(pl + 0x64, r.randint(0, 45))
    rec.i8(mc.u32(pl + 0xc60) + 0x19, r.choice([0, 0, 1, 2, 3, 4, 5, 9, 10, 0xff]))
    rec.i8(pl + 0xaa1, r.choice([0, 1]))
    rec.i16(pl + 0x882, r.choice([0, 1, r.randint(0, 0xffff)]))
    rec.i32(pl + 0xbc8, r.choice([r.randint(0, 200), 0, -1, 100000]))
    rec.i32(pl + 0xbcc, r.randint(0, 200))
    rec.i8(pl + 0x5b, r.randint(0, 1))
    if r.random() < 0.6:
        rec.i32(pl + 0x48, r.randint(0, 680))
        rec.i32(pl + 0x4c, r.choice([r.randint(0, 1050), r.randint(0, 200), r.randint(850, 1050)]))
    ball = mc.u32(m + 0x68)
    rec.i32(ball + 0x3ef0, r.choice([mc.u32(pl + 0x70), mc.u32(pl + 0x6c), 0]))
    for o in (0x6d0, 0x6d4):
        if r.random() < 0.4:
            rec.i32(m + o, r.randint(0, 1050))
    for q in ([other] if other else []) + [mc.u32(m + 0x423f8)]:
        if q and q != pl:
            rec.i32(q + 0x8cc, r.choice([0xd0, 0xd0, 0, r.randint(0, 0x400)]))
            rec.i32(q + 0x64, r.randint(0, 45))
            rec.i8(q + 0x9c0, r.choice([0, 0, 1]))
            rec.i8(q + 0x5b, r.randint(0, 1))
            if r.random() < 0.5:
                rec.i32(q + 0x48, r.randint(0, 680))
                rec.i32(q + 0x4c, r.randint(0, 1050))
    cells = w.cells
    rec.i32(cells, r.randint(0, 9))
    return out + [(0x008be440, ref, [pl, cells, other, r.choice([0, 1, 1, 0x100])])]


GROUPS.update({
    'm4-p2l-challenge': (snap(0x00972f70, 0), gen_challenge, 32.0),
    'm4-p2l-challenge-b': (snap(0x00972f70, 20), gen_challenge, 2.0),
})


# -- P2-L3: draws placed on their thresholds ------------------------------------
# A draw RANDOM::get(n) returns the high half of y * 2n, where y is the
# tempered 31-bit state cell. "rand(n) == 0" holds for y < 2^31 / n, so a
# draw size off by one (n vs n +- 1) changes the outcome only for y in a
# band of width ~2^31 / n^2 next to the threshold: random cells almost never
# land there. boundary_draws runs the case once in the original (memory
# restored afterwards), records each draw's size and state cell, and writes
# chosen cells so their tempered value sits just below or just at a
# threshold between two results of that draw. Later draws may then take
# another path, so it repeats on the new path a few times.

RANDOM_GET_415 = 0x00982720     # RANDOM::get in 4.1.5 (4.1.0 00974850); ecx = state, [esp+4] = n


def _untemper(y):
    def un_r(v, sh):
        out = v
        for _ in range(32 // sh + 1):
            out = v ^ (out >> sh)
        return out & 0xffffffff

    def un_l(v, sh, mask):
        out = v
        for _ in range(32 // sh + 1):
            out = v ^ ((out << sh) & mask)
        return out & 0xffffffff
    y = un_r(y, 18)
    y = un_l(y, 15, 0xefc60000)
    y = un_l(y, 7, 0x9d2c5680)
    return un_r(y, 11)


def _temper(x):
    x ^= x >> 11
    x ^= (x & 0xff3a58ad) << 7 & 0xffffffff
    x ^= (x & 0xffffdf8c) << 15 & 0xffffffff
    x ^= x >> 18
    return x & 0x7fffffff


def _draw(y, n):
    v = (y * (2 * n)) >> 32
    return v


def probe_draws(rec, fn, ecx, args):
    """Run the call in the original without recording it; return its draws
    [(state, cell, n)] up to the first twist, and put memory back to the
    case's writes."""
    from unicorn import UC_HOOK_CODE
    from unicorn.x86_const import UC_X86_REG_ECX, UC_X86_REG_ESP
    mc = rec.mc
    seen, state = [], {'twist': False}

    def hook(uc, addr, size, _):
        st = uc.reg_read(UC_X86_REG_ECX)
        n = int.from_bytes(uc.mem_read(uc.reg_read(UC_X86_REG_ESP) + 4, 4), 'little', signed=True)
        idx = int.from_bytes(uc.mem_read(st + 0x9c0, 4), 'little')
        if idx == 0 or state['twist']:
            state['twist'] = True
            return
        seen.append((st, idx - 1, n))
    h = mc.uc.hook_add(UC_HOOK_CODE, hook, begin=RANDOM_GET_415, end=RANDOM_GET_415)
    try:
        mc.call(fn, args, ecx=ecx)
    except oracle_lib.OracleError:
        pass
    finally:
        mc.uc.hook_del(h)
    for page in rec.dirty:
        mc.write(page << 12, bytes(rec.reference(page)))
    for a, hx in rec.writes:
        mc.write(a, bytes.fromhex(hx))
    mc.brk = rec.w.end
    mc.sizes = dict(rec.w.sizes)
    return seen


def threshold_cell(r, n):
    """A tempered value y next to a threshold of rand(n): just below or at
    the smallest y that draws v (v = 1 mostly: the "== 0" tests)."""
    m = abs(n)
    if m <= 1:
        return r.getrandbits(31)
    v = 1 if r.random() < 0.6 else r.randint(1, m - 1)
    t = -((-v << 31) // m)              # ceil(v * 2^31 / m)
    return max(0, min(0x7fffffff, t - r.choice([0, 1])))


def boundary_draws(rec, r, call, rounds=3, at=MATCH_RANDOM):
    """Place some draws of the call (fn, ecx, args) on thresholds (see above)."""
    fn, ecx, args = call
    st0 = rec.w.match + at + 4
    fixed = set()
    for _ in range(rounds):
        draws = [d for d in probe_draws(rec, fn, ecx, args) if d[0] == st0 and d[1] not in fixed]
        if not draws:
            break
        if r.random() < 0.35:
            # every draw up to a chosen one returns 0 (the deep "== 0" chains),
            # that one sits on a threshold
            j = r.randrange(len(draws))
            for st, cell, n in draws[:j]:
                rec.i32(st + 4 * cell, _untemper(0))
                fixed.add(cell)
            picks = [draws[j]]
        else:
            picks = r.sample(draws, min(len(draws), r.choice([1, 1, 2, 3])))
        for st, cell, n in picks:
            y = threshold_cell(r, n)
            rec.i32(st + 4 * cell, _untemper(y))
            fixed.add(cell)


def with_boundaries(gen, rounds=3):
    def g(rec, r):
        calls = gen(rec, r)
        boundary_draws(rec, r, calls[-1], rounds)
        return calls
    g.__name__ = gen.__name__ + '_boundaries'
    return g


def edge_xy(r, mc, p, depths, halves):
    """x, y of person p on the edges of his end tests: y at depth d +- 1 from
    either goal line, x at half-width h +- 1 from the goal centre."""
    L, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
    d = r.choice(depths)
    y = r.choice([d, L - d]) + r.choice([-1, 0, 1])
    h = r.choice(halves)
    x = cx + r.choice([-h, h]) + r.choice([-1, 0, 1]) if r.random() < 0.7 else r.randint(0, 680)
    return x, y


def gen_foul_edges(rec, r):
    """gen_foul with the positions of both players on the edges of the end
    and box tests judge_foul makes (300, 180 / 220) and the branches that
    use them forced."""
    w, m, mc = rec.w, rec.w.match, rec.mc
    calls = gen_foul(rec, r)
    fn, ref, args = calls[-1]
    args = list(args)
    calls[-1] = (fn, ref, args)
    pl, op = args[0], args[1]
    for q in (pl, op):
        if q and r.random() < 0.8:
            x, y = edge_xy(r, mc, q, [300, 0xb4, 0xb4, 0x13, 0x14], [0xdc, 0xdc, 0xb4])
            rec.i32(q + 0x48, x)
            rec.i32(q + 0x4c, y)
    if r.random() < 0.3:
        rec.i32(m + 0x5ebc, r.choice(w.teams))
    if op and r.random() < 0.6:
        rec.i32(m + 0x6d8, r.choice([14, 0, 5]))
        rec.i8(op + 0x9c0, 0)
        rec.i8(op + 0x9c1, 1)
        rec.i16(m + 6, r.choice([0xdc, 0xdd, 0xe0, 0xdb]))
    if r.random() < 0.3:
        rec.i32(pl + 0x64, r.choice([0x27, 0x28, 0x29, 0]))
    if r.random() < 0.3:
        rec.i32(pl + 0xbc8, r.randint(0, 220))
    if r.random() < 0.4:
        rec.i32(pl + 0xbc8, r.choice([0, 1, 2]))
    rec.i32(m + 0x1ec, r.choice([-1, 0, 5, 0x800000, -0x1000000, 0x7fffff00, mc.i32(m + 0x1ec)]))
    if r.random() < 0.5:
        # a later match clock: with the clock at 0, reads of fields next to it
        # (or of the clock at another offset) can still give 0
        rec.i32(m + 0xb0, r.choice([1, 0x101, r.randint(2, 6000)]))
    now = mc.i32(m + 0xb0)
    if op and r.random() < 0.4:
        # caught mid-dive this tick
        rec.i32(op + 0x8cc, 0xd0)
        rec.i32(op + 0x8d4, now)
        rec.i16(m + 6, r.choice([0xdc, 0xdc, 0xdb, 0xdd, 0xe0]))
    if r.random() < 0.4:
        args[2] = r.choice([0x2be, 0x2c3, 900, 0x1ff, 0x1fe, 0x1fb, 0x385, 0x326])
    if r.random() < 0.4:
        # the player already listed at a later index of the incident list
        n = r.choice([2, 3, 4])
        rec.i32(m + 0x42550, n)
        at = r.randrange(1, n)
        for i in range(n):
            rec.i32(m + 0x42554 + 4 * i, pl if i == at else r.choice([q for q in w.players if q != pl]))
            rec.i32(m + 0x425ac + 4 * i, r.choice([0x1fb, 0x1fc, 0x1fd, 0x1fe, 0x1ff, 0x1f8]))
            rec.i32(m + 0x42604 + 4 * i, r.choice([1, 1, 0, 2, 3]))
    if r.random() < 0.4:
        # the referee runs a short way to a new incident: his arrival can come before now + 40
        rec.i32(ref + 0x48, mc.i32(pl + 0x48) + r.randint(-80, 80))
        rec.i32(ref + 0x4c, mc.i32(pl + 0x4c) + r.randint(-80, 80))
        rec.i32(ref + 0x54, r.choice([0, r.randint(1, 30)]))
        rec.i16(ref + 0x58, r.randint(0, 359))
        rec.i32(m + 0x108, r.choice([0, now, now + 10]))
        rec.i32(m + 0x42550, r.choice([0, 1]))
    boundary_draws(rec, r, calls[-1])
    return calls


GROUPS.update({
    'm4-p2l-foul-e': (snap(0x00972f70, 0), gen_foul_edges, 4.0),
    'm4-p2l-foul-e2': (snap(0x00972f70, 15), gen_foul_edges, 2.0),
    'm4-p2l-challenge-e': (snap(0x00972f70, 0), with_boundaries(gen_challenge), 8.0),
    'm4-p2l-challenge-e2': (snap(0x00972f70, 20), with_boundaries(gen_challenge), 2.0),
})


# 008cae40 (4.1.0 008c0f10): which player of a side an official sees offside.

def gen_offside(rec, r, landing=False):
    w, m, mc = rec.w, rec.w.match, rec.mc
    out = reseed(rec, r, MATCH_RANDOM) if r.random() < 0.6 else scripted_draws(rec, r, MATCH_RANDOM, 24, 0.3)
    ball = mc.u32(m + 0x68)
    k = r.random()
    if k < 0.25:
        off = mc.u32(m + 0x70)
    elif k < 0.45:
        off = mc.u32(m + 0x78)
    elif k < 0.65:
        off = mc.u32(m + 0x74)
    else:
        off = r.choice(w.players)
    team = r.choice(w.teams)
    five = r.choice(w.teams)
    rec.i32(m + 0x5ebc, five)
    other = w.teams[0] if five == w.teams[1] else w.teams[1]
    mates = [mc.u32(team + 0x4cc + 4 * j) for j in range(mc.u8(team + 0x528))]
    mates = [q for q in mates if q] or w.players
    passer = r.choice(mates)
    target = r.choice([0, 0, r.choice(mates), r.choice(w.players)])
    strict = r.choice([0, 0, 1, 0x100])
    use_ball = ball if r.random() < 0.6 or landing else 0
    extra = r.choice([0, 1, 1, 0x100])
    rec.i16(m + 6, r.choice([0xda, 0xdb, 0xdc, 0xe0, 0xe0, 0xd0]))
    up = team == five
    # the line: ball spot and the defending keeper
    spot = r.choice([r.randint(0, 1050), r.randint(0, 250), r.randint(800, 1050), 200, 199, 850, 851])
    rec.i32(m + 0x6d4, spot)
    kp = mc.u32((other if up else five) + 0x52c)
    if kp and r.random() < 0.8:
        rec.i32(kp + 0x4c, spot + r.randint(-150, 150))
        rec.i32(kp + 0x48, r.randint(200, 480))
    rec.i32(off + 0x4c, r.choice([spot + r.randint(-300, 300), r.randint(0, 1050)]))
    rec.i32(off + 0x48, r.randint(-20, 700))
    rec.i16(off + 0x50, r.randint(0, 359))
    if r.random() < 0.3:
        rec.i32(off + 0x78, r.choice([1049, 1050, r.randint(900, 1200)]))
    line = max(spot, mc.i32(kp + 0x4c)) if up else min(spot, mc.i32(kp + 0x4c))
    for q in mates:
        if r.random() < 0.7:
            dy = r.choice([r.randint(-80, 80), r.randint(-15, 15), r.randint(-200, 200)])
            rec.i32(q + 0x4c, line + dy)
            rec.i32(q + 0x48, r.randint(0, 680))
        rec.i8(q + 0x8a6, 1 if r.random() < 0.85 else r.choice([0, 2]))
        rec.i32(q + 0x8f4, 0x1df if r.random() < 0.05 else mc.i32(q + 0x8f4))
        rec.i8(q + 0x5b, r.randint(0, 1) if r.random() < 0.2 else mc.u8(q + 0x5b))
        rec.i16(q + 0x58, r.randint(0, 359))
        rec.i16(q + 0x50, r.randint(0, 359))
        rec.i32(q + 0x54, r.choice([0, 0, r.randint(1, 30)]))
        rec.i16(q + 0x882, r.choice([0, 0, 0x40, 0x140, 0x140, 0x240, 0x100, r.randint(0, 0xffff)]))
    if use_ball:
        bl = line + r.randint(-120, 120)
        rec.i32(ball + 0x40, r.choice([bl, line - 0x32, line - 0x31, line + 0x32, line + 0x33, line - 0x14,
                                       line + 0x14, r.randint(0, 1050)]))
        rec.i32(ball + 0x34, r.choice([bl, line, line + 1, line - 1, r.randint(0, 1050)]))
        rec.i32(ball + 0x30, r.randint(0, 680))
        rec.i32(ball + 0x58, r.randint(0, 680))
        rec.i32(ball + 0x5c, r.randint(0, 1050))
        rec.i16(ball + 0x3eec, r.randint(0, 359))
    if r.random() < 0.3:
        rec.i32(off + 0x6c, team)
    k = r.uniform(0.55, 0.7) if landing else r.random()
    if k < 0.05:
        rec.i8(team + 0x528, 0)                         # nobody to try
    elif k < 0.15:
        # the official stands on the line and the spot is the line: no misjudging
        # (the line draw scripted to 0, the keeper behind the spot)
        st = rec.w.match + MATCH_RANDOM + 4
        idx = r.randint(30, 624)
        rec.i32(st + 0x9c0, idx)
        rec.i32(st + 4 * (idx - 1), 0)
        spot = r.randint(250, 800)
        rec.i32(m + 0x6d4, spot)
        rec.i32(kp + 0x4c, spot - 300 if up else spot + 300)
        rec.i32(off + 0x4c, spot)
        rec.i32(off + 0x78, 1050)
        use_ball = 0
        # players exactly at the distances past the line the tests compare
        for q in mates:
            if r.random() < 0.8:
                d = r.choice([1, 9, 10, 11, 14, 15, 16, 29, 30, 31, 59, 60, 61, 0, -1])
                rec.i32(q + 0x4c, spot + d if up else spot - d)
                rec.i32(q + 0x54, r.choice([0, 0, 1]))
                rec.i8(q + 0x53, r.choice([0, 0, 1]))
            elif r.random() < 0.5:
                L = mc.i32(q + 0x78)
                rec.i32(q + 0x4c, r.choice([299, 300, 301, L - 299, L - 300, L - 301]))
        if r.random() < 0.3:
            rec.i32(passer + 0x4c, mc.i32(r.choice(mates) + 0x4c))
    elif k < 0.4:
        # near a goal line: the passer behind, players ahead of him (the strict tests)
        hi = r.random() < 0.5
        base = r.randint(900, 1040) if hi else r.randint(10, 150)
        rec.i32(passer + 0x4c, base + (-r.randint(20, 200) if hi else r.randint(20, 200)))
        rec.i32(passer + 0x48, r.randint(100, 580))
        for q in mates:
            if q != passer and r.random() < 0.6:
                rec.i32(q + 0x4c, base + r.randint(-60, 60))
                rec.i32(q + 0x48, r.randint(200, 480))
                rec.i32(q + 0x54, r.choice([0, r.randint(1, 30)]))
        strict = r.choice([1, 1, 0])
        if r.random() < 0.5:
            rec.i32(m + 0x6d4, base + r.randint(-100, 100))
    elif k < 0.55:
        # right at the goal mouth with the passer out wide: a sharp turn
        # between the two headings to goal
        for q in mates:
            if q == passer:
                continue
            g = mc.i32(q + 0x78) if mc.u8(q + 0x5b) else 0
            rec.i32(q + 0x48, mc.i32(q + 0x80) + r.randint(-50, 50))
            rec.i32(q + 0x4c, g + (r.randint(5, 70) if g == 0 else -r.randint(5, 70)))
            rec.i8(q + 0x5b, mc.u8(q + 0x5b) ^ (1 if r.random() < 0.3 else 0))
        g = mc.i32(passer + 0x78) if mc.u8(passer + 0x5b) else 0
        rec.i32(passer + 0x48, r.choice([r.randint(0, 80), r.randint(600, 680)]))
        rec.i32(passer + 0x4c, g + (r.randint(60, 250) if g == 0 else -r.randint(60, 250)))
        strict = r.choice([1, 1, 0])
        rec.i32(m + 0x6d4, mc.i32(passer + 0x4c) + r.randint(-50, 50))
    elif k < 0.7 and use_ball:
        # players next to where the ball lands, the landing seen from near it
        bx, by = mc.i32(ball + 0x30), mc.i32(ball + 0x34)
        for q in mates:
            if q != passer and r.random() < 0.7:
                rec.i32(q + 0x48, bx + r.randint(-30, 30))
                rec.i32(q + 0x4c, by + r.randint(-30, 30))
        rec.i32(ball + 0x58, bx + r.randint(-40, 40))
        rec.i32(ball + 0x5c, by + r.randint(-40, 40))
        rec.i32(m + 0x6d4, by + r.randint(-40, 40))
        strict = 0
        if r.random() < 0.6:
            # a bounce still to come: the players are judged where their runs
            # take them by then
            now = mc.i32(m + 0xb0)
            rec.i16(ball + 0x3ee8, 2)
            rec.i32(ball + 0x3ed8, now + r.randint(1, 40))
    call = (0x008c0f10, off, [team, passer, target, strict, use_ball, extra])
    if r.random() < 0.6:
        boundary_draws(rec, r, call, 2)
    return out + [call]


GROUPS.update({
    'm4-p2l-offside': (snap(0x008cae40, 0), gen_offside, 6.0),
    'm4-p2l-offside-b': (snap(0x008cae40, 10), gen_offside, 1.0),
    'm4-p2l-offside-c': (snap(0x008cae40, 20), gen_offside, 1.0),
    'm4-p2l-offside-d': (snap(0x008cae40, 0), lambda rec, r: gen_offside(rec, r, landing=True), 5.0),
})


# 00910860 (4.1.0 00905710): where a player stands in his team's shape.

def gen_formation(rec, r):
    w, m, mc = rec.w, rec.w.match, rec.mc
    out = []
    pool = list(w.players)
    for t in w.teams:
        pool += [mc.u32(t + 0x4cc + 4 * j) for j in range(mc.u8(t + 0x528))]
    pool = [q for q in pool if q] or [w.call['ecx']]
    w.players = pool if not w.players else w.players
    # the static's first use calls _atexit (an import the oracle machine does
    # not stand in for): cases start with it constructed
    rec.i32(0x00eecc24, mc.u32(0x00eecc24) | 1)
    p = r.choice(pool) if r.random() < 0.8 else w.call['ecx']
    team = mc.u32(p + 0x6c)
    opp = mc.u32(p + 0x70)
    mgr, omgr = mc.u32(team + 0x444), mc.u32(opp + 0x444)
    now = mc.i32(m + 0xb0)
    rec.i32(m + 0xb0, r.choice([now, now, now, 0, now + r.randint(1, 3000)]))
    rec.i16(m + 6, r.choice([0xd0, 0xd1, 0xdb, 0xe0, 0xe0]))
    rec.i8(m + 0x1fc, r.choice([0, 0, 1]))
    rec.i32(m + 0x5ec4, r.choice([0, 1, 7, 9, 3, mc.i32(m + 0x5ec4)]))
    rec.i32(m + 0x5ed4, r.choice([0, 0, opp, team, mc.u32(m + 0x5ed4)]))
    if r.random() < 0.3:
        rec.i32(m + 0x6c8, r.choice([0, mc.u32(m + 0x6c8) ^ 0x200, rand_i32(r)]))     # restart pending flags
    rec.i8(p + 0x5b, r.randint(0, 1))
    rec.i32(p + 0x48, r.randint(0, 680))
    rec.i32(p + 0x4c, r.randint(0, 1050))
    rec.i32(team + 0x578, r.choice([r.randint(0, 1050), mc.i32(opp + 0x578) + r.randint(-450, 450),
                                    mc.i32(opp + 0x578) + r.choice([-400, -399, 399, 400])]))
    rec.i8(team + 0x570, r.choice([0, 0, 0, 1]))
    rec.i16(p + 0x882, r.choice([0, 1, 0xf, 0x10, 0x140, 0x141, r.randint(0, 0xffff)]))
    rec.i16(p + 0x886, r.choice([0, 0x20, 0x40, 0x60, 0x160, 0x260, r.randint(0, 0xffff)]))
    rec.i16(p + 0x888, r.choice([0, 0x80, 0x100, 0x400, 0x800, r.randint(0, 0xffff)]))
    rec.i8(p + 0x88a, r.choice([0, 0, 1]))
    rec.i8(p + 0x831, r.choice([r.randint(0, 10), r.randint(0, 12), mc.u8(p + 0x831)]))
    rec.i8(p + 0xb28, r.choice([0, 1]))
    rec.i32(p + 0xc6c, r.choice([0, 0x20, rand_i32(r)]))
    rec.i32(p + 0xc78, r.choice([0, 0x2000, 0x4000, 0x10000, 0x6000, rand_i32(r)]))
    rec.i32(p + 0xc68, r.choice([0, 0x400000, 1, rand_i32(r)]))
    rec.i8(mgr + 0x878, r.choice([0, 1]))
    rec.i8(mgr + 0x880, r.choice([0, 0, 1]))
    rec.i8(mgr + 0x890, r.choice([0, 0, 0, 1]))
    rec.i32(mgr + 0x884, r.choice([0, 5, 6, 14, 15, 18, 19, r.randint(0, 25)]))
    rec.i32(mgr + 0xd5c, r.randint(0, 100))
    rec.i32(mgr + 0xd68, r.randint(0, 100))
    rec.i32(omgr + 0xd60, r.choice([0, r.randint(0, 100), r.randint(-50, 50)]))
    mark = r.choice([0, 0, r.choice(w.players)])
    rec.i32(p + 0x890, mark)
    if mark:
        rec.i8(mark + 0x8a6, r.choice([1, 1, 4, 7, 0, 2, 3]))
    q = r.choice([0, r.choice(w.players), p])
    rec.i32(p + 0xac4, q)
    if q:
        rec.i32(q + 0x48, r.choice([r.randint(0, 680), mc.i32(q + 0x80) + r.randint(-300, 300)]))
        rec.i32(q + 0x4c, r.choice([r.randint(0, 1050), r.randint(0, 150), r.randint(900, 1050)]))
        rec.i16(q + 0x882, r.choice([0, 0x140, 0x540, 0x440, r.randint(0, 0xffff)]))
    q = mc.u32(p + 0xac4)
    bx = r.choice([r.randint(0, 680), r.randint(-20, 700), 0, 680])
    by = r.choice([r.randint(0, 1050), r.randint(-20, 1070), r.randint(0, 120), r.randint(930, 1050)])
    if r.random() < 0.2:
        g = mc.i32(p + 0x78) if mc.u8(p + 0x5b) else 0
        bx, by = mc.i32(p + 0x80) + r.randint(-150, 150), g + r.randint(-150, 150)
    k = r.random()
    if k < 0.15:
        # the score: ahead / behind (008cd730 / 008cd830)
        rec.i8(team + 4, r.randint(0, 4))
        rec.i8(opp + 4, r.randint(0, 4))
        rec.i8(team + 0x4ac, r.choice([0, 0, 1]))
        rec.i8(opp + 0x4ac, r.choice([0, 0, 1]))
    elif k < 0.22:
        # manager figures whose difference times 10 overflows
        rec.i32(mgr + 0xd68, r.randint(0x0e000000, 0x7fff0000))
        rec.i32(mgr + 0xd5c, r.randint(-100, 100))
    elif k < 0.3:
        bx = r.choice([r.randint(700, 900), r.randint(-200, -20)])
        by = r.choice([r.randint(1060, 1300), r.randint(-300, -20)])
        rec.i8(m + 0x1fc, r.choice([0, 1]))
    elif k < 0.36:
        rec.i32(p + 0x78, r.choice([1500, 1800]))                  # a long pitch: ay - 400 can pass the point
        by = r.randint(0, 1800)
    elif k < 0.5 and q:
        # set pieces: the cover player beside a post, outside the box
        rec.i16(p + 0x886, r.choice([0x60, 0x160, 0x260, 0x20]))
        rec.i8(p + 0x883, r.choice([1, 7, 4]))
        rec.i16(q + 0x882, r.choice([0x140, 0x540, 0x440, 0x740]))
        g = mc.i32(q + 0x78) if mc.u8(q + 0x5b) == 0 else 0
        rec.i32(q + 0x48, mc.i32(q + 0x80) + r.choice([-1, 1]) * r.randint(230, 330))
        rec.i32(q + 0x4c, g + (r.randint(-200, 200)))
    cells = w.cells
    ox, oy = r.choice([(cells, cells + 4), (cells + 8, cells + 8), (p + 0x98c, p + 0x990)])
    return out + [(0x00905710, p, [bx, by, ox, oy, r.choice([0, 0, 1, 0x100]), r.choice([0, 0, 1])])]


GROUPS.update({
    'm4-p2l-formation': (snap(0x00910860, 0), gen_formation, 3.0),
    'm4-p2l-formation-b': (snap(0x00910860, 15), gen_formation, 1.0),
    'm4-p2l-formation-c': (snap(0x00910860, 28), gen_formation, 1.0),
})


# 008f5b80 (4.1.0 008eb4c0): planPath from now (tick -1), no ball-meet byte.

def gen_run_to(rec, r):
    calls = gen_path(rec, r)
    fn, p, args = calls[-1]
    return calls[:-1] + [(0x008eb4c0, p, args[:4])]


GROUPS.update({
    'm4-p2l-run-to': (snap(0x008c6ef0, 0), gen_run_to, 0.5),
})


# -- real call samples -> fixtures ----------------------------------------------

def write_real(fns):
    """Replay the 4a samples of fns (4.1.5 addresses) in the original; file
    the ones that reproduce as m4-p2l-real-<fn>-<world>.json."""
    import check_samples
    from check_samples import Checker, world
    want = {f'{f:08x}' for f in fns}
    ck = Checker()
    stats = collections.defaultdict(lambda: [0, 0, None])
    out = collections.defaultdict(list)
    files = sorted(glob.glob(os.path.join(SAMPLES, '4a', '*.json')))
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
                # samples record eax whole: keep the part the function returns
                c = dict(c)
                c['calls'] = [dict(c['calls'][0], ret=oracle_lib.ret_value(RETURNS[P2L[int(fn, 16)]], c['eax']))]
                if fn in ('008c6ef0', '00972f70'):   # they write history records (padding masked)
                    mask_padding(ck.machine(w, doc['world_ref']), c, [c['calls'][0]['ecx']])
                out[(fn, doc['world_ref'])].append(c)
            else:
                st[1] += 1
                st[2] = st[2] or f'{os.path.basename(f)}: {why}'
    for (fn, ref), cases in out.items():
        wname = os.path.basename(ref)[:-5]
        group = f'm4-p2l-real-{fn}-{wname}'
        doc = {'format': 2, 'exe': '4.1.5', 'group': group, 'world_ref': f'match-samples/{ref}', 'cases': cases}
        path = os.path.join(oracle_lib.OUT, group + '.json')
        with open(path, 'w') as fh:
            json.dump(doc, fh, separators=(',', ':'))
    for fn in sorted(want):
        ok, bad, why = stats[fn]
        print(f'{fn}: {ok} reproduce, {bad} do not' + (f' (first: {why})' if why else ''))


# -- branch coverage --------------------------------------------------------------

def branches(fn415, size):
    """Conditional jumps of a function: {address: (taken target, fall-through)}."""
    from capstone import Cs, CS_ARCH_X86, CS_MODE_32
    from pe import PE
    pe = PE(oracle_lib.TARGET_EXE)
    img = pe.image()
    code = bytes(img[fn415 - pe.image_base: fn415 - pe.image_base + size])
    out = {}
    for ins in Cs(CS_ARCH_X86, CS_MODE_32).disasm(code, fn415):
        if ins.mnemonic.startswith('j') and ins.mnemonic != 'jmp' and ins.op_str.startswith('0x'):
            out[ins.address] = (int(ins.op_str, 16), ins.address + ins.size)
    return out


def cover(group, n, sizes):
    import random
    from unicorn import UC_HOOK_CODE
    from oracle_lib import Recorder, TargetMachine
    world_cls, gen, _ = GROUPS[group]
    mc = TargetMachine()
    r = random.Random(f'1:{group}')
    w = world_cls(mc, r)
    rec = Recorder(w, RETURNS)
    jumps = {}
    for f, size in sizes.items():
        jumps.update(branches(f, size))
    seen = set()
    state = {'prev': None}
    lo = min(sizes)
    hi = max(f + s for f, s in sizes.items())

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
    total = 2 * len(jumps)
    hit = sum(1 for a, (t, ft) in jumps.items() for d in (t, ft) if (a, d) in seen)
    missing = [f'{a:08x}{"T" if d == t else "F"}' for a, (t, ft) in sorted(jumps.items())
               for d in (t, ft) if (a, d) not in seen]
    print(f'{group}: {n} cases, {faults} faults, branch directions {hit}/{total}')
    if missing:
        print('  not taken:', ' '.join(missing))


SIZES = {
    0x008fb5a0: 2424,
    0x008cdb20: 64, 0x008cdb60: 64,
    0x008f7b40: 2539,
    0x008d0750: 654, 0x008f6b80: 106,
    0x008d2980: 3910,
    0x0090f190: 860, 0x0090f4f0: 36, 0x00904de0: 14,
    0x008fdcb0: 2633,     # 2607 in the table; the shared early exit sits after the body
    0x008c6ef0: 5199,
    0x00972f70: 3773,
    0x008c8370: 5076,
    0x008cae40: 8562,
    0x00910860: 2990,
    0x008f5b80: 32,
}


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['samples']:
        write_real([int(a, 16) for a in argv[1:]] or list(P2L))
    elif argv[:1] == ['cover']:
        group = argv[1]
        n = int(argv[2]) if len(argv) > 2 else 2000
        fns = [int(a, 16) for a in argv[3:]] or list(SIZES)
        cover(group, n, {f: SIZES[f] for f in fns})
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
