"""M1 fixture groups: RNG, attribute chain and rolls, ball curve, square roots."""
import oracle_lib
from oracle_lib import World, rand_i32

MATCH_SIZE = 0xa1000
TEAM_SIZE = 0x600
TACTICS_SIZE = 0x1000
PLAYER_SIZE = 0xd00
CURVE_SIZE = 0x4c
RANDOM_AT = 0x427b8
TEAM_SLOTS = 16

RETURNS = {
    0x009748f0: None, 0x00974850: 'i32', 0x008bca20: 'i32', 0x008bca50: 'i32',
    0x008ee0b0: 'i32', 0x008ee170: 'i32', 0x008edf90: 'i32',
    0x008e9960: 'i32', 0x008e9970: 'i32', 0x008e9980: 'i32', 0x008e99d0: 'i32', 0x008c3470: 'i32',
    0x008c6560: 'u32', 0x008c64d0: 'u32',
    0x0094c500: None, 0x0094bb80: None, 0x0094bc60: None, 0x0094c7b0: None,
}

# MATCH_MANAGER byte holding the captain's slot: +0x8e4 in 4.1.5, +0x8e0 in
# 4.1.0 (the manager's fields from +0x898 on moved 4 bytes in 4.1.5).
CAPTAIN = 0x8e4 if oracle_lib.TARGET == '4.1.5' else 0x8e0


def rules(rec, r):
    """Engine version (MATCH+6) and the byte at MATCH+8, around the 4.1.5
    tests 'version >= 0xdb' / '>= 0xdc' and 'byte == 0'."""
    m = rec.w.match
    rec.i16(m + 6, r.choice([0xda, 0xdb, 0xdc, 0xe0, 0xe0, 0xd9, r.randint(0, 0xffff)]))
    rec.i8(m + 8, r.choice([0, 0, 0, 1, r.randint(0, 255)]))


# Every flag bit attribute_with_modifiers tests, plus combinations the
# original passes from refresh_cached_attributes.
FLAG_BITS = [1 << b for b in range(27)]
FLAG_COMBOS = [0x504029, 0x51c029, 0x50c029, 0x404029, 0x200008, 10, 0x20a, 0x5000000, 0x100200,
               0x180200, 0x91c029, 0x404021, 0x20501, 0x210c028, 0x2444020, 0x1004020, 0x2804020,
               0x4001, 0x404001, 0x804029, 0xa04020, 0x404060, 0x2004020, 0x4021, 0x1004000,
               0x2404020, 0x2404000, 0x804002, 0, 0x100000, 0x291c028, 0x504068, 0x50c068,
               0x2804028, 0x1000008, 0x444021, 0x4060, 0x804020]


class World1(World):
    """A MATCH with its RANDOM, two teams, 22 players and four curves."""

    def build(self):
        mc, r = self.mc, self.rng
        self.match = mc.alloc(MATCH_SIZE)
        mc.w16(self.match + 6, 0xda)
        mc.call(0x009748f0, [r.randint(0, 2**32 - 1)], ecx=self.match + RANDOM_AT + 4)
        self.teams, self.tactics, self.players = [], [], []
        for t in range(2):
            team = mc.alloc(TEAM_SIZE)
            tac = mc.alloc(TACTICS_SIZE)
            mc.w32(team + 0x444, tac)
            mc.w8(tac + CAPTAIN, 0xff)
            self.teams.append(team)
            self.tactics.append(tac)
        for t in range(2):
            for j in range(11):
                p = mc.alloc(PLAYER_SIZE)
                mc.w32(p + 0x68, self.match)
                mc.w32(p + 0x6c, self.teams[t])
                mc.w32(self.teams[t] + 0x4cc + j * 4, p)
                self.players.append(p)
        self.curves = [mc.alloc(CURVE_SIZE) for _ in range(4)]


def gen_rng(rec, r):
    w, mc = rec.w, rec.mc
    st = w.match + RANDOM_AT + 4
    calls = [(0x009748f0, st, [r.randint(0, 2**32 - 1)])]
    for _ in range(r.randint(1, 1400)):
        n = r.choice([r.randint(1, 1000), r.randint(-50, 0), r.randint(1, 2**31 - 1),
                      r.randint(-2**31, -1), 0, 1, 2])
        calls.append((0x00974850, st, [n]))
    return calls


def gen_rand_logged(rec, r):
    w = rec.w
    p = r.choice(w.players)
    calls = []
    for _ in range(r.randint(1, 50)):
        if r.random() < 0.5:
            calls.append((0x008bca20, p, [r.choice([r.randint(1, 200), r.randint(-5, 0), r.randint(1, 2**31 - 1)])]))
        else:
            calls.append((0x008bca50, p, [r.randint(-300, 300), r.randint(-300, 300)]))
    return calls


def randomize_player(rec, r, p, wild):
    """Fill the fields the attribute code reads with plausible or wild values."""
    for i in range(65):
        v = r.randint(1, 20) if not wild or r.random() < 0.7 else r.randint(-128, 127)
        rec.i8(p + 0x7bc + i, v)
    rec.i16(p + 0x80c, r.randint(1, 200) if not wild else r.randint(-32768, 32767))
    rec.i16(p + 0x8a4, r.randint(100, 350) if not wild else r.randint(-32768, 32767))
    for off in range(0xb34, 0xb90, 4):
        rec.i32(p + off, r.randint(-200, 200) if not wild else rand_i32(r))
    rec.i32(p + 0xb4, r.randint(0, 1000000) if not wild else rand_i32(r))
    rec.i32(p + 0xb8, r.randint(0, 1000000) if not wild else rand_i32(r))
    rec.i8(p + 0x882, r.randint(0, 255))
    for off in range(0xbb0, 0xc58, 4):
        rec.i32(p + off, r.randint(0, 60) if not wild else r.randint(-1000, 1000000))
    rec.i32(p + 0xbfc, r.randint(0, 50) if not wild else r.randint(-100, 100))


def setup_captain(rec, r, p):
    w = rec.w
    t = 0 if p in w.players[:11] else 1
    idx = r.choice([-1, r.randint(0, 10), r.randint(11, TEAM_SLOTS - 1), r.randint(0, 10)])
    rec.i8(w.tactics[t] + CAPTAIN, idx)
    if 0 <= idx < 11:
        cap = w.players[t * 11 + idx]
        if cap != p:
            randomize_player(rec, r, cap, False)


def flags(r):
    if r.random() < 0.5:
        return r.choice(FLAG_COMBOS)
    v = 0
    for b in FLAG_BITS:
        if r.random() < 0.15:
            v |= b
    return v


def gen_attributes(rec, r):
    w = rec.w
    p = r.choice(w.players)
    wild = r.random() < 0.25
    rules(rec, r)
    randomize_player(rec, r, p, wild)
    setup_captain(rec, r, p)
    calls = []
    for _ in range(r.randint(1, 8)):
        idx = r.choice([r.randint(0, 64), r.randint(12, 36), r.randint(-8, 70)])
        which = r.random()
        if which < 0.3:
            calls.append((0x008ee0b0, p, [idx & 0xff, flags(r)]))
        else:
            calls.append((0x008ee170, p, [idx & 0xff, flags(r)]))
    return calls


def gen_rolls(rec, r):
    w = rec.w
    p = r.choice(w.players)
    randomize_player(rec, r, p, r.random() < 0.2)
    calls = []
    for _ in range(r.randint(1, 10)):
        k = r.random()
        if k < 0.6:
            action = r.choice([r.randint(0x60, 0x80), 0x6b, 0x74, 0x75, 0x69, 0x6e, 0x72, 0x76])
            calls.append((0x008edf90, p, [r.choice([0, 1, 0x100, 0xff]), action]))
        else:
            calls.append((r.choice([0x008e9960, 0x008e9970, 0x008e9980, 0x008e99d0, 0x008c3470]), p, []))
    return calls


def gen_sqrt(rec, r):
    calls = []
    for _ in range(64):
        if r.random() < 0.5:
            v = r.choice([r.randint(0, 2**32 - 1), r.randint(0, 2**20), r.randint(0x3fff0000, 0x40010000),
                          r.randint(2**32 - 4096, 2**32 - 1), r.randint(0, 100)])
            calls.append((0x008c6560, 0, [v]))
        else:
            a = r.choice([r.randint(-3000, 3000), r.randint(-2**15, 2**15), r.randint(-2**31, 2**31 - 1)])
            b = r.choice([r.randint(-3000, 3000), r.randint(-2**15, 2**15), r.randint(-2**31, 2**31 - 1)])
            calls.append((0x008c64d0, 0, [a, b]))
    return calls


def gen_curve(rec, r):
    w = rec.w
    c = r.choice(w.curves)
    big = r.random() < 0.15
    span = 2000 if not big else 200000
    x0, y0 = r.randint(-span, span), r.randint(-span, span)
    x1, y1 = r.randint(-span, span), r.randint(-span, span)
    if x0 == x1 and y0 == y1:
        x1 += 1
    bend = r.choice([0, r.randint(-400, 400), r.randint(-3000, 3000)])
    steps = r.choice([r.randint(1, 60), r.randint(1, 400), 1, 2, 3])
    calls = [(0x0094c500, c, [x0, y0, x1, y1, bend, steps])]
    for _ in range(r.randint(0, 3 * steps + 2)):
        calls.append((0x0094c7b0, c, []))
    if r.random() < 0.3:
        calls.append((0x0094bc60, c, []))
        calls.append((0x0094bb80, c, []))
    return calls



GROUPS = {
    'm1-rng': (World1, gen_rng, 0.1),
    'm1-rand-logged': (World1, gen_rand_logged, 0.5),
    'm1-attributes': (World1, gen_attributes, 1.0),
    'm1-rolls': (World1, gen_rolls, 1.0),
    'm1-sqrt': (World1, gen_sqrt, 0.2),
    'm1-curve': (World1, gen_curve, 1.0),
}
