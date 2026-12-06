"""M2 fixture groups: kick-off setup (engine constants, MATCH_PERSON setup,
helpers, cached attributes, setup_for_kickoff)."""
import struct

import oracle_lib
from oracle_lib import World, rand_i32, A
from groups_m1 import FLAG_COMBOS

V415 = oracle_lib.TARGET == '4.1.5'


def PO(off):
    """A MATCH_PERSON field at the target: 4.1.5 moved the byte +0x7a8 and
    the pointer +0x7ac to +0x784 / +0x788 and the fields +0x784..+0x7a7 up
    by 8 (4.1.0 offsets in, target offsets out)."""
    if not V415:
        return off
    if off in (0x7a8, 0x7ac):
        return off - 0x24
    return off + 8 if 0x784 <= off < 0x7a8 else off


def MO(off):
    """A MATCH_MANAGER field at the target: from +0x898 on, 4 bytes up in 4.1.5."""
    return off + 4 if V415 and off >= 0x898 else off


SPAN = 0xa0f48 if V415 else 0xa0f40     # MATCH: the double the half length is divided by

MATCH_SIZE = 0xa1000
TEAM_SIZE = 0x700
MANAGER_SIZE = 0x1000
PLAYER_SIZE = 0xd00
INFO_SIZE = 0x40
STATS_SIZE = 0x2000
RANDOM_AT = 0x427b8
POOL = 0x00ed7834
NAMES = [b'Smith', b'Jones', b'Cole', b'Henry', b'Smith', b'Neville', b'Neville', b'Ferdinand']

RETURNS = {
    0x009598d0: None,                    # init_engine_constants
    0x008cc730: 'u32', 0x0050a9a0: 'u32', # position history pool
    0x008c6080: 'u16',                   # angle_to
    0x008bba10: None, 0x008bccc0: None, 0x008b97c0: None,
    0x00951f90: 'i8', 0x00951fd0: 'i8',  # team relations (callers use al)
    0x008f6da0: 'u8',                    # shares_name (bool)
    0x008f71c0: 'i32',                   # spread_by_experience
    0x008bca20: 'i32', 0x008bca50: 'i32',
    # cached attributes
    0x008bc280: 'i8', 0x008bc2d0: 'i8', 0x008c3380: 'i32', 0x00952250: 'u8',
    0x00952200: 'i32', 0x008c34b0: 'i32', 0x008c35b0: 'i32', 0x0095bd90: 'i32',
    0x008ea020: None, 0x008f7410: None, 0x008f8390: None,
    # tactical role and position penalty
    0x008b3220: 'i8', 0x008ea2a0: None, 0x008e96f0: 'i16', 0x008ea390: None, 0x008f8280: None,
    0x008fcd10: None,                    # setup_for_kickoff
}


class World2(World):
    """A MATCH with two teams of 16 players, pitch info, a stats block,
    player names, and a position-history pool with some free entries."""

    def build(self):
        mc, r = self.mc, self.rng
        mc.call(0x008de690, [], ecx=A(POOL))  # static constructor of the pool
        self.match = m = mc.alloc(MATCH_SIZE)
        mc.w16(m + 6, 0xe0 if V415 else 0xda)
        mc.call(0x009748f0, [r.randint(0, 2**32 - 1)], ecx=m + RANDOM_AT + 4)
        self.info = mc.alloc(INFO_SIZE)
        mc.w32(m + 0x7c, self.info)
        for off, v in ((8, 1050), (0xc, 680), (0x10, 340), (0x14, 525)):
            mc.w32(self.info + off, v)
        self.extra = mc.alloc(0x80)          # MATCH+0x18, read for its +0x60
        mc.w32(m + 0x18, self.extra)
        self.stats = mc.alloc(STATS_SIZE)
        mc.w32(m + 0x90, self.stats)
        self.teams, self.managers, self.players = [], [], []
        for t in range(2):
            team = mc.alloc(TEAM_SIZE)
            manager = mc.alloc(MANAGER_SIZE)
            mc.w32(team + 0x444, manager)
            mc.w32(team + 0x440, 1000 + t)
            mc.w32(manager + 0xc, 2000 + t)
            mc.w8(manager + MO(0x8e0), 0xff)
            mc.w8(team + 0x564, 16)
            mc.w32(m + 0x88 + 4 * t, team)
            mc.w32(team + 0x62c, m)
            self.teams.append(team)
            self.managers.append(manager)
        for t in range(2):
            mc.w32(self.teams[t] + 0x28, self.teams[1 - t])
        for t in range(2):
            for j in range(16):
                p = mc.alloc(PLAYER_SIZE)
                mc.w32(p + 0xc, 50000 + t * 100 + j)
                mc.w32(p + 0x68, m)
                mc.w32(p + 0x6c, self.teams[t])
                mc.w32(p + 0x70, self.teams[1 - t])
                mc.w8(p + 0x74, t)
                mc.w32(self.teams[t] + 0x44c + j * 4, p)
                if j < 11:
                    mc.w32(self.teams[t] + 0x4cc + j * 4, p)
                rep = mc.alloc(0x10)
                nm = r.choice(NAMES)
                # 4.1.5 keeps names as wide strings (UTF-16), 4.1.0 as bytes.
                text = nm.decode().encode('utf-16-le') + b'\0\0' if V415 else nm + b'\0'
                name = mc.alloc(len(text))
                mc.write(name, text)
                mc.w32(rep + 8, name)
                mc.w32(p + PO(0x794), rep)
                c60 = mc.alloc(0x20)
                mc.w32(p + 0xc60, c60)
                if r.random() < 0.5:
                    other = mc.alloc(0x10)
                    mc.w32(other + 8, r.randint(0, 5000))
                    mc.w32(p + PO(0x7ac), other)
                self.players.append(p)
        # A pool with 44 histories (past one growth step), some free again.
        self.histories = [mc.call(0x008cc730, [])[0] for _ in range(44)]
        for h in self.histories:
            if r.random() < 0.3:
                mc.w8(h + 0x10680, 0)
        for i, p in enumerate(self.players):
            if i % 3:
                mc.w32(p + 0x14, self.histories[i % len(self.histories)])


def coord(r):
    return r.choice([r.randint(-50, 1100), r.randint(-3, 3), r.randint(0, 1050), r.randint(-20, 20)])


def gen_constants(rec, r):
    m = rec.w.match
    v = r.choice([0xda, r.randint(0xc0, 0xdf), r.randint(0, 0xffff), 0xc9, 0xca, 0xce, 0xd1, 0xd2, 0xd3, 0xd4,
                  0xdb, 0xdc, 0xdd, 0xde, 0xdf, 0xe0, 0xe0, 0xe1])
    rec.i16(m + 6, v)
    return [(0x009598d0, m, [])]


def gen_pool(rec, r):
    calls = []
    for _ in range(r.randint(1, 60)):
        calls.append((0x008cc730, 0, []))
    return calls


def gen_angle(rec, r):
    m = rec.w.match
    calls = []
    for _ in range(40):
        x0, y0 = coord(r), coord(r)
        if r.random() < 0.5:
            x1, y1 = x0 + r.randint(-40, 40), y0 + r.randint(-40, 40)
        else:
            x1, y1 = coord(r), coord(r)
        # Stay inside the table: offsets within [-1500, 1499] x [-2000, 1999].
        x1 = max(x0 - 1490, min(x0 + 1490, x1))
        y1 = max(y0 - 1990, min(y0 + 1990, y1))
        calls.append((0x008c6080, m, [x0, y0, x1, y1]))
    return calls


def gen_person(rec, r):
    w = rec.w
    p = r.choice(w.players)
    calls = []
    rec.i8(w.match + 8, r.choice([0, 0, 1]))
    rec.i32(w.match + 0xb0, r.randint(0, 96000))
    rec.i8(p + 0x5b, r.choice([0, 1]))
    # The shares-name byte, so that init_for_match's clearing of it shows.
    rec.i8(p + PO(0x7a8), r.choice([0, 1, r.randint(1, 255)]))
    for off in (0x78, 0x80):
        rec.i32(p + off, r.randint(0, 1100))
    which = r.random()
    if which < 0.4:
        calls.append((0x008bccc0, p, [w.match]))
    if which >= 0.2:
        for _ in range(r.randint(1, 4)):
            heading = r.choice([0xffff, r.randint(0, 359), r.randint(0, 0xffff)])
            calls.append((0x008bba10, p, [coord(r), coord(r), heading]))
    if r.random() < 0.3:
        calls.append((0x008b97c0, p + 0x9a0, [r.randint(0, 255) for _ in range(8)]))
    return calls


def gen_relations(rec, r):
    w = rec.w
    calls = []
    for team in w.teams:
        n = r.randint(0, 6)
        rec.i8(team + 0x2d, n)
        rec.i8(team + 0x2c, r.randint(-128, 127))
        for i in range(n):
            e = team + 0x34 + i * 0x14
            rec.i8(e, r.choice([1, 2, 3, 0]))
            rec.i8(e + 2, r.randint(-128, 127))
            target = r.choice(w.players)
            rec.i32(e + 4, r.choice([50000 + r.randint(0, 115), 50000 + w.players.index(target) % 16]))
    for _ in range(10):
        calls.append((r.choice([0x00951f90, 0x00951fd0]), r.choice(w.teams), [r.choice(w.players)]))
    for _ in range(3):
        calls.append((0x008f6da0, r.choice(w.players), []))
    return calls


def gen_spread(rec, r):
    w = rec.w
    p = r.choice(w.players)
    rec.i8(p + 0x882, r.randint(0, 255))
    rec.i32(p + 0x384, r.randint(14, 40))
    rec.i32(p + 0xc3c, r.randint(0, 25))
    rec.i32(p + 0xc40, r.randint(0, 25))
    return [(0x008f71c0, p, [r.choice([r.randint(-500, 500), r.randint(-50, 50), 0, rand_i32(r) // 8])])
            for _ in range(r.randint(1, 5))]


def randomize_person(rec, r, p, wild=False):
    """The fields the cached-attribute code reads, plausible or wild."""
    small = (lambda: r.randint(-128, 127)) if wild else (lambda: r.randint(0, 20))
    for i in range(65):
        rec.i8(p + 0x7bc + i, r.randint(1, 20) if not wild or r.random() < 0.7 else r.randint(-128, 127))
    for off in range(0x354, 0x374, 4):
        rec.i32(p + off, r.randint(1, 20))
    rec.i32(p + 0x384, r.randint(15, 38))
    for off in range(0x774, 0x77c):
        rec.i8(p + off, small())
    for off in (0x800, 0x802, 0x808, 0x80a, 0x80c, 0x810):
        rec.i16(p + off, r.choice([r.randint(0, 10000), r.randint(8000, 9000), r.randint(-50, 300)]))
    rec.i8(p + 0x818, r.randint(0, 20))
    rec.i32(p + 0x81c, r.randint(0, 20))
    rec.i8(p + 0x830, r.randint(0, 20))
    rec.i8(p + 0x833, r.choice([-1, r.randint(0, 9), r.randint(1, 8)]))
    for off in range(0x838, 0x858, 4):
        rec.i32(p + off, r.choice([0, r.randint(0, 120), r.randint(0, 20)]))
    if r.random() < 0.2:                 # the boundaries of the +0x850/+0x854 test
        a850 = r.randint(3, 20)
        rec.i32(p + 0x850, a850)
        rec.i32(p + 0x854, r.choice([a850 * 2, a850 * 2 - 1, (a850 * 8 + 4) // 5, a850]))
    rec.i16(p + 0x860, r.randint(-20, 40))
    rec.i32(p + 0x868, r.getrandbits(32) & r.choice([0xffffffff, 0x40000000 | 0x40000 | 0x200c0 | 0x17, 0]))
    rec.i32(p + 0x86c, r.getrandbits(4))
    rec.i16(p + 0x870, r.choice([-1, r.randint(0, 100), r.randint(101, 300)]))
    rec.i16(p + 0x872, r.choice([-1, r.randint(0, 100), r.randint(101, 300)]))
    for off in range(0x874, 0x882):
        rec.i8(p + off, r.choice([0, 0, r.randint(1, 10)]))
    rec.i32(p + 0x878, r.choice([-1, r.randint(0, 50)]))
    rec.i16(p + 0x882, r.getrandbits(16))
    rec.i8(p + 0x884, r.getrandbits(8))
    for off in range(0xb34, 0xb90, 4):
        rec.i32(p + off, r.randint(-200, 200))
    rec.i32(p + 0xb4, r.randint(0, 1000000))
    rec.i32(p + 0xb8, r.randint(0, 1000000))
    rec.i32(p + 0xb98, r.randint(0, 20))
    rec.i16(p + 0x8a4, r.randint(100, 350))
    for off in range(0xbb0, 0xc58, 4):
        rec.i32(p + off, r.randint(0, 25) if not wild else r.randint(-10, 60))
    rec.i32(p + 0xbfc, r.randint(0, 50))
    c60 = rec.mc.u32(p + 0xc60)
    rec.i8(c60 + 0xe, r.choice([0, 1, 2, r.randint(0, 255)]))
    rec.i8(c60 + 0xf, r.randint(0, 6))
    # Relationships: some entries name team-mates (the captain among them).
    n = r.choice([0, 0, r.randint(1, 4)])
    rec.i8(p + 0x388, n)
    for i in range(n):
        e = p + 0x390 + i * 0x14
        rec.i8(e, r.choice([1, 2, 3]))
        rec.i8(e + 2, r.randint(-128, 127))
        rec.i32(e + 4, r.choice([50000 + r.randint(0, 10), 50100 + r.randint(0, 10), 1]))
        if r.random() < 0.4:               # a team (types 3/4) or manager (1/2) entry
            rec.i8(e, r.choice([1, 2, 3, 4]))
            rec.i32(e + 4, r.choice([1000, 1001, 2000, 2001]))


def randomize_context(rec, r, w):
    m = w.match
    rec.i8(m + 4, r.choice([0, 0, 1]))
    # Engine version: 4.1.5 tests >= 0xdb and >= 0xdc; real 4.1.5 matches are 0xe0.
    rec.i16(m + 6, r.choice([0xe0, 0xe0, 0xdc, 0xdb, 0xda, r.randint(0xc8, 0xe0)]) if V415
            else r.choice([0xda, 0xda, r.randint(0xc8, 0xdb)]))
    rec.i8(m + 8, r.choice([0, 0, 0, 1]))
    rec.i8(m + 0x3d, r.choice([0, 0, 1]))
    rec.i32(m + 0x40, r.randint(0, 200))
    rec.i32(m + 0x44, r.choice([0, 1, 2, 3]))
    rec.i32(m + 0x38, r.getrandbits(4))
    rec.i8(m + 0x59, r.randint(0, 10))
    rec.i8(m + 0x5a, r.choice([r.randint(0, 30), r.randint(31, 45)]))
    rec.i16(w.info + 0x1e, r.choice([0, 1, 2, 8, 0x20, 4]))
    rec.i16(w.extra + 0x60, r.randint(0, 20))
    for t, team in enumerate(w.teams):
        rec.i8(team + 4, r.randint(0, 4))
        rec.i8(team + 0x4ac, r.randint(-2, 2))
        rec.i16(team + 0x24, r.randint(5000, 10000))
        rec.i8(team + 0x26, r.randint(0, 1))
        rec.i8(team + 0x27, r.randint(0, 1))
        rec.i8(team + 0x2c, r.randint(-10, 10))
        rec.i32(team + 0x420, r.randint(0, 10))
        rec.i32(team + 0x428, r.randint(0, 20))
        rec.i8(team + 0x43f, r.randint(1, 20))
        rec.i8(team + 0x630, r.choice([0, 0, 1]))
        manager = w.managers[t]
        for i in range(0x30):
            rec.i8(manager + 0x7bc + i, r.randint(1, 20))
        rec.i16(manager + 0x7de, r.randint(0, 200))
        rec.i32(manager + MO(0x8e4), r.randint(1, 20))
        rec.i8(manager + MO(0x8e0), r.randint(0, 10))


def gen_cached(rec, r):
    w = rec.w
    randomize_context(rec, r, w)
    t = r.randint(0, 1)
    p = w.players[t * 16 + r.randint(0, 10)]
    randomize_person(rec, r, p, r.random() < 0.15)
    cap_idx = rec.mc.i8(w.managers[t] + MO(0x8e0))
    cap = w.players[t * 16 + cap_idx]
    if cap != p:
        randomize_person(rec, r, cap)
    k = r.random()
    if k < 0.45:
        return [(0x008f8390, p, [r.choice([0, 0, 1])])]
    if k < 0.65:
        return [(0x008f7410, p, [r.choice([0, 1, 1])])]
    if k < 0.75:
        return [(0x008ea020, p, [])]
    calls = []
    for _ in range(6):
        team = r.choice(w.teams)
        calls.append(r.choice([
            (0x008c34b0, team, [r.randint(-3, 3) & 0xff]),
            (0x008c35b0, team, [r.randint(-3, 3) & 0xff]),
            (0x00952200, team, [r.randint(-3, 3) & 0xff]),
            (0x00952250, team, []),
            (0x0095bd90, w.managers[t], [r.randint(0, 0x2f)]),
            (0x008bc280, p, [cap]), (0x008bc2d0, p, [cap]),
            (0x008bc280, cap, [p]), (0x008bc2d0, cap, [p]),
            (0x008c3380, p, []),
        ]))
    return calls


# Plausible position words: a line bit, maybe a side, rarely the free role.
LINES = [1, 2, 4, 8, 0x10, 0x20, 0x40]
SIDES = [0, 0x80, 0x100, 0x200, 0x400, 0x800]


def position(r):
    k = r.random()
    if k < 0.15:
        return r.getrandbits(16)
    if k < 0.25:
        return 0
    v = r.choice(LINES) | r.choice(SIDES)
    if r.random() < 0.2:
        v |= r.choice(LINES)
    if r.random() < 0.1:
        v |= 0x1000
    return v


def gen_positions(rec, r):
    w = rec.w
    t = r.randint(0, 1)
    p = w.players[t * 16 + r.randint(0, 15)]
    m, manager = w.match, w.managers[t]
    wild = r.random() < 0.15
    for i in range(0x7bc, 0x7fb):
        rec.i8(p + i, r.randint(-128, 127) if wild and r.random() < 0.3 else r.randint(1, 20))
    rec.i16(p + 0x882, position(r))
    rec.i16(p + 0x884, position(r))
    rec.i16(p + 0xb84, position(r))
    rec.i32(p + 0xb5c, r.choice([0, r.randint(-50, 400)]))
    for off in range(0xb60, 0xb84, 4):
        rec.i32(p + off, r.randint(0, 100000))
    b0 = r.randint(0, 96000)
    rec.i32(m + 0xb0, b0)
    rec.i32(p + 0xb64, r.choice([b0, b0 - r.randint(0, 5000), r.randint(0, 96000), b0 - 320, b0 - 640]))
    rec.put(m + SPAN, struct.pack('<d', r.choice([1.5, 1.5, 1.0, 2.0, r.uniform(0, 3)])))
    rec.i32(p + 0xc6c, r.getrandbits(5))
    rec.i8(p + 0x831, r.choice([r.randint(0, 10), r.randint(0, 255)]))
    rec.i32(p + 0xafc, r.choice([-1, r.randint(0, 30)]))
    for i in range(11):
        base = manager + MO(0x8ec) + 0x30 + i * 0x52
        rec.i16(base + 0x34, position(r))
        rec.i16(base + 0x36, position(r))
        rec.put(base + 0x3c, bytes(r.getrandbits(8) for _ in range(0x15)))
    rec.put(manager + MO(0xca6), bytes(r.getrandbits(8) for _ in range(12)))
    k = r.random()
    if k < 0.4:
        return [(0x008f8280, p, [])]
    if k < 0.75:
        return [(0x008ea390, p, [])]
    calls = [(0x008ea2a0, p, []), (0x008e96f0, p, [])]
    calls += [(0x008b3220, 0, [position(r) & 0xff]) for _ in range(4)]
    return calls


def gen_kickoff(rec, r):
    w = rec.w
    m = w.match
    randomize_context(rec, r, w)
    rec.i8(m + 8, r.choice([0, 0, 0, 1]))
    rec.i8(m + 0x94, r.choice([0, 1]))
    rec.i32(m + 0x5ebc, r.choice(w.teams + [0]))
    rec.i32(m + 0xb0, r.choice([0, r.randint(0, 96000)]))
    for off in (0x24, 0x28, 0x2c, 0x30):
        rec.i32(w.info + off, r.choice([r.randint(0, 60000), 0, -5, r.randint(1, 100)]))
    t = r.randint(0, 1)
    j = r.randint(0, 15)
    p = w.players[t * 16 + j]
    randomize_person(rec, r, p, r.random() < 0.1)
    rec.i32(p + 0x82c, r.choice([-1, -5, r.randint(0, 30)]))
    manager = w.managers[t]
    for i in range(3):
        rec.i32(manager + 0x7ec + i * 4, r.choice([rec.mc.i32(p + 0xc), 0, 50000 + r.randint(0, 15)]))
    rec.i8(manager + 0x878, r.getrandbits(8))
    for i in range(11):
        base = manager + MO(0x8ec) + 0x30 + i * 0x52
        rec.i16(base + 0x34, position(r))
        rec.i16(base + 0x36, position(r))
    for tt in range(2):                     # captains get the fields the blend reads
        cap = w.players[tt * 16 + rec.mc.i8(w.managers[tt] + MO(0x8e0))]
        if cap != p:
            randomize_person(rec, r, cap)
    pid = rec.mc.i32(p + 0xc)
    for team in w.teams:                    # team relation tables naming the player
        n = r.choice([0, r.randint(1, 4)])
        rec.i8(team + 0x2d, n)
        for i in range(n):
            e = team + 0x34 + i * 0x14
            rec.i8(e, r.choice([1, 2, 1, 2, 3]))
            rec.i8(e + 2, r.randint(-128, 127))
            rec.i32(e + 4, r.choice([pid, pid, 50000 + r.randint(0, 15)]))
    if r.random() < 0.5:                    # +0x24 differences on the +0xb38 thresholds
        a = r.randint(4000, 6000)
        d = r.choice([1250, 750, -1500, 2750, -750, -1250, -1750, -2750]) + r.choice([-1, 0, 1])
        rec.i16(w.teams[t] + 0x24, a + d)
        rec.i16(w.teams[1 - t] + 0x24, a)
    slot = r.choice([j, r.randint(0, 10), r.randint(11, 15)])
    home = r.choice([0, 1])
    return [(0x009598d0, m, []), (0x008fcd10, p, [m, slot, home])]


GROUPS = {
    'm2-constants': (World2, gen_constants, 0.2),
    'm2-pool': (World2, gen_pool, 0.1),
    'm2-angle': (World2, gen_angle, 0.5),
    'm2-person': (World2, gen_person, 1.0),
    'm2-relations': (World2, gen_relations, 0.5),
    'm2-spread': (World2, gen_spread, 0.5),
    'm2-cached': (World2, gen_cached, 4.0),
    'm2-positions': (World2, gen_positions, 2.0),
    'm2-kickoff': (World2, gen_kickoff, 4.0),
}
