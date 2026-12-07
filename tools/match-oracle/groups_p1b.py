"""P1 stream B fixture groups: the MATCH set-up objects built before the
archive is read (MATCH_STATS and its RESULT/FIXTURE, the relationship
records, RANDOM::set_seeds). The archive readers themselves are checked on
real saves by kickoff_compare.py (stage head)."""
import oracle_lib
from oracle_lib import World, rand_i32

STATS_SIZE = 0x12bc
FIXTURE_AT = 4
MODULUS = 0x00d44428      # the RANDOM modulus (4.1.5 global)

RETURNS = {
    0x008ba650: 'u32',   # 4.1.5 008c4360 MATCH_STATS::MATCH_STATS
    0x008b9e90: None,    # 4.1.5 008c3ba0 MATCH_STATS::reset(bool, bool)
    0x008b9b40: None,    # 4.1.5 008c3870 MATCH_TEAM_STATS::reset
    0x008b9190: None,    # 4.1.5 008c2ec0 MATCH_PLAYER_STATS::reset
    0x007ab0a0: 'u32',   # 4.1.5 007b24f0 FIXTURE::FIXTURE
    0x007aa200: None,    # 4.1.5 007b1650 FIXTURE::clear
    0x008bb770: 'u32',   # 4.1.5 008c5490 MATCH_RELATIONSHIP::MATCH_RELATIONSHIP
    0x00974940: None,    # 4.1.5 00982810 RANDOM::set_seeds
}


class WorldB(World):
    """A MATCH_STATS-sized block and a RANDOM, both filled with noise per
    case so every field the code leaves alone is visible."""

    def build(self):
        mc = self.mc
        self.stats = mc.alloc(STATS_SIZE)
        self.random = mc.alloc(0xa00)
        self.end = mc.brk


def noise(rec, r, a, n):
    for k in range(0, n, 4):
        rec.i32(a + k, rand_i32(r))


def gen_stats(rec, r):
    w = rec.w
    s = w.stats
    noise(rec, r, s, STATS_SIZE - (STATS_SIZE % 4))
    k = r.randrange(6)
    if k == 0:
        return [(0x008ba650, s, [])]
    if k == 1:
        return [(0x008b9e90, s, [r.choice([0, 1, r.randint(0, 255)]), r.choice([0, 1, r.randint(0, 255)])])]
    if k == 2:
        return [(0x008b9b40, s + 0x5a0 + 0x688 * r.randrange(2), [])]
    if k == 3:
        return [(0x008b9190, s + 0x5a0 + 0xc8 + 0x40 * r.randrange(23), [])]
    if k == 4:
        return [(0x007ab0a0, s + FIXTURE_AT, [])]
    return [(0x007aa200, s + FIXTURE_AT, [])]


def gen_relationship(rec, r):
    a = rec.w.stats + 0x10 * r.randrange(8)
    noise(rec, r, a, 0x20)
    return [(0x008bb770, a, [])]


def gen_seeds(rec, r):
    rnd = rec.w.random
    noise(rec, r, rnd, 0x9d8)
    mod = int.from_bytes(rec.mc.read(MODULUS, 4), 'little')

    def seed():
        # around the modulus, where set_seeds starts reducing
        return r.choice([rand_i32(r), mod, mod - 1, mod + 1, 0, r.randint(0, mod + 50)])
    return [(0x00974940, rnd, [seed(), seed()])]


GROUPS = {
    'm2-p1b-stats': (WorldB, gen_stats, 0.3),
    'm2-p1b-relationship': (WorldB, gen_relationship, 0.05),
    'm2-p1b-seeds': (WorldB, gen_seeds, 0.1),
}


# -- tactics: the one-flag-of-a-run helpers and the post-read fix-ups --------

RETURNS.update({
    0x008b5d90: None,    # 4.1.5 008bf960 one flag of a run, 64-bit (cdecl)
    0x008b5ea0: None,    # 4.1.5 008bfa70 one flag of a run, 32-bit (cdecl)
    0x008b6410: None,    # 4.1.5 008c00b0 PLAYER_TACTICS +0x3c fix-ups
    0x008b65d0: None,    # 4.1.5 008c0270 PLAYER_TACTICS +0x44 fix-ups
    0x008b6760: None,    # 4.1.5 008c0400 TEAM_TACTICS +4 fix-ups
    0x008b6840: None,    # 4.1.5 008c04e0 TEAM_TACTICS +8 fix-ups
    0x008b4b50: 'u32',   # 4.1.5 008be6c0 PLAYER_TACTICS::PLAYER_TACTICS
    0x008b6a40: 'u32',   # 4.1.5 008c06e0 TACTIC_ROLES::TACTIC_ROLES
    0x008b2c70: None,    # 4.1.5 008bc7e0 TACTIC_ROLES clear
    0x008b97a0: None,    # 4.1.5 008c34d0 marker record clear
})

TACTICS_SIZE = 0x3c8
LIST_VT = 0x00acee28        # 4.1.5 pointer-list vtable


class WorldT(World):
    def build(self):
        self.tactics = self.mc.alloc(TACTICS_SIZE)
        self.end = self.mc.brk


def flags(r, bits):
    """A flag word: sparse, dense, a run, zero or all ones."""
    k = r.randrange(5)
    if k == 0:
        v = 0
        for _ in range(r.randint(1, 4)):
            v |= 1 << r.randrange(bits)
        return v
    if k == 1:
        return r.getrandbits(bits)
    if k == 2:
        lo = r.randrange(bits)
        return ((1 << r.randint(1, bits - lo)) - 1) << lo
    return 0 if k == 3 else (1 << bits) - 1


def bit_arg(r, bits):
    k = r.randrange(6)
    if k == 0:
        return 0
    if k == 1:
        return r.getrandbits(bits)
    return 1 << r.randrange(bits)


def gen_tactics(rec, r):
    t = rec.w.tactics
    noise(rec, r, t, TACTICS_SIZE)
    for i in range(11):                      # realistic flag words some of the time
        if r.random() < 0.5:
            for off in (0x3c, 0x44):
                v = flags(r, 64)
                rec.i32(t + 0x30 + 0x52 * i + off, v & 0xffffffff)
                rec.i32(t + 0x30 + 0x52 * i + off + 4, v >> 32)
    k = r.randrange(9)
    if k == 0:
        p = t + 8 * r.randrange(8)
        v = flags(r, 64)
        rec.i32(p, v & 0xffffffff)
        rec.i32(p + 4, v >> 32)
        a, b, c = bit_arg(r, 64), bit_arg(r, 64), bit_arg(r, 64)
        if r.random() < 0.6:                 # the shape the game uses: c = a, a below b
            lo = r.randrange(63)
            hi = r.randrange(lo, 64)
            a, b, c = 1 << lo, 1 << hi, 1 << r.choice([lo, hi, r.randrange(64)])
        keep = r.choice([0, 0, 1, r.randint(0, 255)])
        return [(0x008b5d90, 0, [p, a & 0xffffffff, a >> 32, b & 0xffffffff, b >> 32,
                                 c & 0xffffffff, c >> 32, keep])]
    if k == 1:
        p = t + 4 * r.randrange(16)
        rec.i32(p, flags(r, 32))
        a, b, c = bit_arg(r, 32), bit_arg(r, 32), bit_arg(r, 32)
        if r.random() < 0.6:
            lo = r.randrange(31)
            hi = r.randrange(lo, 32)
            a, b, c = 1 << lo, 1 << hi, 1 << r.choice([lo, hi, r.randrange(32)])
        return [(0x008b5ea0, 0, [p, a, b, c, r.choice([0, 0, 1, r.randint(0, 255)])])]
    if k in (2, 3, 4, 5):
        if k in (4, 5):
            v = flags(r, 64)
            rec.i32(t + 0x3ba, flags(r, 32))
            rec.i32(t + 0x3be, v & 0xffffffff)
            rec.i32(t + 0x3c2, v >> 32)
        return [((0x008b6410, 0x008b65d0, 0x008b6760, 0x008b6840)[k - 2], t, [])]
    if k == 6:
        return [(0x008b4b50, t + 0x30 + 0x52 * r.randrange(11), [])]
    if k == 7:
        # TACTIC_ROLES on the block: empty lists (storage 0) as the engine has them
        for i in range(8):
            rec.i32(t + 4 + 0xc * i, LIST_VT)
            rec.i32(t + 4 + 0xc * i + 4, 0)
        return [(r.choice([0x008b6a40, 0x008b2c70]), t, [])]
    return [(0x008b97a0, t + r.randrange(0x100), [])]


GROUPS['m2-p1b-tactics'] = (WorldT, gen_tactics, 1.0)


# -- MATCH::start: the kick-off positions of one team (4.1.5 009614f0) ---------
# Function level, for what the real archives leave untried: ties and close
# rankings of the kick-off weights, the last kicking player's weight left in
# the scratch global (00dbf11c), a player exactly 200 from the centre line,
# both ends, substitutes and the wing / centre-forward adjustments.
# 4.1.5 only (the static role record and its first-use flag are 4.1.5
# globals; set up in the world so the case never registers an atexit).

KICKOFF = 0x00955190          # 4.1.5 009614f0
RETURNS[KICKOFF] = None
RETURNS.setdefault(0x009748f0, None)        # mt_seed (case reseed)
MANAGER_SIZE = 0xd70
ROLE_SCRATCH, ROLE_SCRATCH_INIT = 0x00eecbd0, 0x00eecc24   # 4.1.5 globals
# kick-off weights by position flags (+0x882); the rest weigh 10
WEIGHTED = [0x220, 0x140, 0x110, 0x120, 0x210, 0x420, 0x240, 0x410, 0x440]
TOP = [0x220, 0x420, 0x440, 0x240, 0x140]


def _world_kick():
    from groups_p1m import WorldPlayers, ON_PITCH

    class WorldKick(WorldPlayers):
        """WorldPlayers plus a MATCH_MANAGER per team (its tactics' role
        records give the formation grid), the on-pitch list +0x4cc / +0x528,
        and the static role record already constructed."""

        def build(self):
            super().build()
            mc, r = self.mc, self.rng
            self.managers = []
            for t, team in enumerate(self.teams):
                g = mc.alloc(MANAGER_SIZE)
                mc.w32(team + 0x444, g)
                self.managers.append(g)
                for j in range(ON_PITCH):
                    p = self.players[t * ON_PITCH + j]
                    mc.w32(team + 0x4cc + 4 * j, p)
                mc.w8(team + 0x528, ON_PITCH)
            mc.call(0x008b4b50, [], ecx=ROLE_SCRATCH)    # PLAYER_TACTICS ctor
            mc.w32(ROLE_SCRATCH_INIT, mc.u32(ROLE_SCRATCH_INIT) | 1)
    return WorldKick


def gen_kickoff(rec, r):
    from groups_m3_ball import reseed
    from groups_p1m import ON_PITCH
    w = rec.w
    m = w.match
    out = [reseed(rec, r)]
    t = r.randrange(2)
    team = w.teams[t]
    rec.i32(m + 0xb0, 0)
    rec.i8(m + 4, 0)
    rec.i8(m + 8, 0)
    rec.i32(m + 0x427a8, 0)
    rec.i8(m + 0x1fc, r.choice([0, 0, 1]))
    rec.i32(m + 0x5ed4, r.choice([0, team]))
    rec.i32(m + 0x6c8, r.choice([0x220251, 0x200251, r.randint(0, 0xffffffff)]))
    rec.i8(m + 0x4268c, r.choice([0, 1]))
    kicking = r.random() < 0.7
    rec.i32(m + 0x5eb4, team if kicking else w.teams[1 - t])
    rec.i32(m + 0x5ebc, r.choice(w.teams))
    rec.i32(team + 0x52c, rand_i32(r))
    rec.i32(team + 0x530, r.choice([0, 0, rand_i32(r) & 0]))
    g = w.managers[t]
    # role records: random grids, sometimes one role with a constant x
    tac = g + 0x8f0
    for i in range(11):
        e = tac + 0x30 + 0x52 * i
        rec.put(e + 4, bytes(r.randint(0, 120) for _ in range(0x30)))
    players = w.players[t * ON_PITCH:(t + 1) * ON_PITCH]
    boundary = r.random() < 0.35
    # weights: ties, close pairs, or the default
    style = r.random()
    for j, p in enumerate(players):
        if j == 0 and r.random() < 0.8:
            f = 1                                  # keeper
        elif style < 0.3:
            f = r.choice(TOP[:2])                  # many equal top weights
        elif style < 0.6:
            f = r.choice(WEIGHTED + [0x200, 0x400, 0x100])
        else:
            f = r.choice(WEIGHTED + [r.randint(0, 0xffff), 0x60, 0x48, 0x28, 0x8, 0x20, 0x4, 0x2, 0x700 | 0x40])
        rec.i16(p + 0x882, f)
        rec.i8(p + 0x8a6, 1 if r.random() < 0.9 else r.choice([0, 2, 4]))
        rec.i8(p + 0x831, j if r.random() < 0.8 else r.randint(0, 14))
        rec.i8(p + 0x830, r.choice([j, r.randint(0, 22), r.randint(-3, 30)]))
        rec.i8(p + 0x88a, r.choice([0, 0, 0, 1]))
        rec.i16(p + 0x886, r.choice([0, 0, 0x20, 0x40, 0x60 | 0x100, 0x60 | 0x200, r.randint(0, 0xffff)]))
        rec.i8(p + 0x883, r.choice([0, f >> 8, 7, r.randint(0, 255)]))
        rec.i32(p + 0xac4, r.choice([0, r.choice(w.players)]))       # another player (or none)
        rec.i32(p + 0x890, 0)
        rec.i8(p + 0x5b, r.randint(0, 1))
        rec.i32(p + 0x78, 1049)
        rec.i32(p + 0x7c, 679)
        rec.i32(p + 0x80, 340)
        rec.i32(p + 0x48, r.choice([340, 339, 341, r.randint(0, 679)]))
        rec.i8(p + 0x74, t)
    if r.random() < 0.25:
        # A short pitch for some players (+0x78 under 20): only then does the
        # formation point's row reach 2 and up at kick-off, which opens the
        # wing adjustment at its end and the row clamps.
        for p in r.sample(players, r.randint(1, 6)):
            rec.i32(p + 0x78, r.choice([1, 2, 3, 5, 9, 15, 19, r.randint(1, 60)]))
            rec.i16(p + 0x886, r.choice([0x60 | 0x100, 0x60 | 0x200, 0x60, 0x20, 0x40]))
            rec.i8(p + 0x883, r.choice([1, 2, 4, 7]))
            rec.i32(p + 0xac4, r.choice(w.players))
            rec.i16(p + 0x882, r.choice([0x140, 0x440, 0x540, 0x240, 0x40 | 0x100, 0x40 | 0x400, 0x60 | 0x700]))
            rec.i32(p + 0x48, r.choice([340, 100, 600, r.randint(0, 679)]))
    if boundary:
        # x = (L+1)*b/120 with every kick-off x byte of the role equal to b:
        # L 599 makes x 5b, so b 108 / 28 put the player 200 either side of
        # the centre (340); 0x886 0 keeps the wing adjustment out.
        for p in r.sample(players[1:], r.randint(1, 3)):
            rec.i32(p + 0x7c, 599)
            rec.i8(p + 0x5b, 1)
            rec.i16(p + 0x886, 0)
            rec.i8(p + 0x88a, 0)
            role = rec.mc.u8(p + 0x831)
            role = 0 if role > 10 else role
            e = tac + 0x30 + 0x52 * role
            b = r.choice([108, 28, 107, 109, 27, 29])
            rec.put(e + 0x1c, bytes(b if k % 2 == 0 else r.randint(0, 120) for k in range(0x18)))
    return out + [(KICKOFF, team, [])]


if oracle_lib.TARGET == '4.1.5':
    GROUPS['m2-p1b-kickoff'] = (_world_kick(), gen_kickoff, 1.0)
