"""P1-M fixture groups: the rest of M3 (MATCH_PERSON position helpers, the
ball holder's position and pressure, MATCH restart queries, heading
arithmetic, penalty-area queries) and msvcr71's qsort with the engine's
comparators.

Functions are named by 4.1.0 address (oracle_lib.A maps them); the qsort
cases call the DLL's own export, mapped into the machine as the game loads
it, with 4.1.5 comparator addresses as arguments."""
import os
import struct

import oracle_lib
from oracle_lib import rand_i32
from machine import ROOT, align
from pe import PE
from groups_m3_ball import WorldBall, reseed

RETURNS = {
    0x009748f0: None,                                          # mt_seed (case reseed)
    # MATCH_PERSON small helpers
    0x008bb7a0: 'i32', 0x008bb7b0: 'i32', 0x008bb7c0: 'i32', 0x008bb7d0: 'i32', 0x008bb7f0: 'u8',
    0x008bc260: 'u8', 0x008bc320: 'i32', 0x008bc340: 'i32', 0x008bc360: 'i32', 0x008bc380: 'i32',
    0x008bc3a0: 'i32', 0x008bc3c0: 'i32', 0x008bc440: 'i32', 0x008bc4b0: 'i32', 0x008bcb50: 'i32',
    # random helpers
    0x008bb860: 'i32', 0x008bcaa0: 'i32', 0x008bcaf0: 'i32', 0x008bcc60: 'i32',
    # position history and energy
    0x008bbac0: 'u8', 0x008bbbc0: 'u8', 0x008bbbf0: 'i32', 0x008bc050: None, 0x008bc0a0: None,
    0x008bc0d0: None,
    # distance and headings
    0x008bc4f0: 'i32', 0x008bc550: 'u16', 0x008bc730: 'u16',
    0x008c7520: 'i16', 0x008c7640: 'i16', 0x008c7670: 'u8',
    # MATCH restart queries
    0x008c76b0: 'u8', 0x008c76f0: 'u8', 0x008c7730: 'u8', 0x008c7760: 'u8', 0x008c7790: 'u8',
    0x008c77d0: 'u8', 0x008c7800: 'u8', 0x008c7850: 'u8', 0x008c78a0: 'u8',
    # the ball holder
    0x008c6dc0: None, 0x008fa9d0: None, 0x0094bf40: None, 0x0094bdc0: None, 0x0094c0d0: None,
    0x0094e700: 'u8', 0x0094e7c0: 'u8', 0x0094e880: 'u8', 0x0094e900: 'u8',
}

V415 = oracle_lib.TARGET == '4.1.5'
PLAYER_SIZE = 0xd00
TEAM_SIZE = 0x700
HIST = 0x1c
HN = 96                     # history entries per player
ON_PITCH = 11
VERSIONS = [0xe0] * 6 + [0xd0, 0xd2, 0xd6, 0xd7, 0xda, 0xdb, 0xdc, 0xdd, 0xc8]


class WorldPlayers(WorldBall):
    """WorldBall plus two teams of 11 players (team list +0x534, count
    +0x568), each with a position history of HN entries filled with random
    points, and a MATCH person at MATCH+0x70."""

    def build(self):
        super().build()
        mc, r, m = self.mc, self.rng, self.match
        self.teams = [mc.alloc(TEAM_SIZE) for _ in range(2)]
        for t, team in enumerate(self.teams):
            mc.w32(m + 0x88 + 4 * t, team)
            mc.w32(team + 0x62c, m)
            mc.w32(team + 0x568, ON_PITCH)
        mc.w32(m + 0x5ebc, self.teams[0])
        self.players = []
        for t in range(2):
            for j in range(ON_PITCH):
                p = mc.alloc(PLAYER_SIZE)
                mc.w32(p + 0xc, 50000 + t * 100 + j)
                mc.w32(p + 0x68, m)
                mc.w32(p + 0x6c, self.teams[t])
                mc.w32(p + 0x70, self.teams[1 - t])
                mc.w8(p + 0x74, t)
                mc.w8(p + 0x5b, t)
                mc.w32(p + 0x78, 1049)
                mc.w32(p + 0x7c, 679)
                mc.w32(p + 0x80, 340)
                h = mc.alloc(HN * HIST)
                for k in range(HN):
                    e = h + k * HIST
                    mc.write(e, struct.pack('<iiBxxxiHxxii', r.randint(-10, 690), r.randint(-10, 1060),
                                            r.randint(0, 255), rand_i32(r), r.randint(0, 359),
                                            rand_i32(r), r.randint(-50, 400)))
                mc.w32(p + 0x14, h)
                mc.w32(p + 0x24, 1000)
                mc.w32(p + 0x34, 1000 + HN // 2)
                for k in range(160):
                    mc.w32(p + 0xc4 + 4 * k, r.randint(-50, 400))
                mc.w32(self.teams[t] + 0x534 + 4 * j, p)
                self.players.append(p)
        mc.w32(m + 0x70, self.players[3])


# -- case set-up -----------------------------------------------------------------

def coord_x(r):
    return r.choice([r.randint(0, 679), r.randint(-30, 710), 0, 679, -1, 680, r.randint(320, 360)])


def coord_y(r):
    return r.choice([r.randint(0, 1049), r.randint(-30, 1080), 0, 1049, -1, 1050, r.randint(0, 130),
                     r.randint(920, 1049)])


def person(rec, r, p, now):
    """A person somewhere on the pitch with a history around `now`."""
    x, y = coord_x(r), coord_y(r)
    rec.i32(p + 0x48, x)
    rec.i32(p + 0x4c, y)
    rec.i16(p + 0x50, r.choice([r.randint(0, 359), 0, 90, 180, 270, 359]))
    rec.i8(p + 0x5b, r.randint(0, 1))
    if r.random() < 0.2:
        rec.i32(p + 0x78, r.randint(700, 1200))
        rec.i32(p + 0x7c, r.randint(400, 800))
        rec.i32(p + 0x80, r.randint(200, 400))
    first = now - r.choice([0, r.randint(0, 40), r.randint(0, HN - 10)])
    last = first + r.randint(0, HN - 10)
    rec.i32(p + 0x24, first)
    rec.i32(p + 0x34, last)
    if r.random() < 0.5:
        rec.i32(p + 0x38, x)
        rec.i32(p + 0x3c, y)
    else:
        rec.i32(p + 0x38, coord_x(r))
        rec.i32(p + 0x3c, coord_y(r))
    rec.i8(p + 0x40, r.randint(0, 255))
    rec.i16(p + 0x42, r.randint(0, 359))
    rec.i32(p + 0x44, rand_i32(r))
    rec.i32(p + 0x30, r.choice([r.randint(0, 20), r.randint(-5, 60)]))
    rec.i32(p + 0x348, r.choice([r.randint(0, 20), r.randint(0, 100)]))
    rec.i32(p + 0xb4, r.choice([r.randint(0, 10000), 4249, 4250, 9749, 9750, 9500, r.randint(9000, 10000)]))
    rec.i32(p + 0xb8, r.randint(0, 10000))
    rec.i32(p + 0xc0, r.choice([r.randint(0, 4000), 1600, 1619, 1620, 1799, 1800, 3600, r.randint(-500, 8000)]))
    rec.i16(p + 0x882, r.choice([0, r.randint(0, 0xffff), r.choice([0x40, 0x140, 0x41, 0x2, 0x4, 0x206, 0x60, 0x38])]))
    rec.i8(p + 0x884, r.choice([0, 0, r.randint(0, 255)]))
    rec.i32(p + 0xba8, r.randint(0, 20))
    rec.i32(p + 0xbb8, r.randint(1, 20))
    rec.i32(p + 0xbd0, r.randint(0, 20))
    rec.i32(p + 0x64, r.choice([r.randint(0, 30), r.randint(0, 150)]))


def match_now(rec, r):
    m = rec.w.match
    rec.i16(m + 6, r.choice(VERSIONS))
    now = r.choice([1000 + r.randint(0, HN), r.randint(0, 96000), r.randint(0, 200)])
    rec.i32(m + 0xb0, now)
    return now


def some_players(rec, r, k):
    return r.sample(rec.w.players, k)


# -- groups ------------------------------------------------------------------------

SMALL = [0x008bb7a0, 0x008bb7b0, 0x008bb7c0, 0x008bb7d0, 0x008bc260, 0x008bc320, 0x008bc340,
         0x008bc360, 0x008bc380, 0x008bc3a0, 0x008bc3c0, 0x008bc440, 0x008bc4b0, 0x008bcb50]


def gen_fields(rec, r):
    w = rec.w
    now = match_now(rec, r)
    if r.random() < 0.3:
        rec.i32(w.match + 0xa0da0, r.choice([0, 25, r.randint(-100, 100)]))
    if r.random() < 0.3:
        rec.i32(w.match + 0x78, rand_i32(r))
    out = []
    for p in some_players(rec, r, 3):
        person(rec, r, p, now)
        if r.random() < 0.3:
            # pace values right at the 30 floor: tired step 0, then
            # paceA = 150 - 3 * a + div(3 * b, 2), paceB = div(3 * b, 2) - a + 100.
            rec.i32(p + 0xc0, 0)
            b = r.randint(0, 20)
            target = r.choice([29, 30, 31, 32])
            if r.random() < 0.5:
                rec.i32(p + 0x348, b)
                rec.i32(p + 0x30, (150 + (3 * b) // 2 - target) // 3)
            else:
                rec.i32(p + 0x348, b)
                rec.i32(p + 0x30, (3 * b) // 2 + 100 - target)
        out += [(f, p, []) for f in r.sample(SMALL, 5)]
    if r.random() < 0.3:
        rec.i32(w.match + 0x70, r.choice(w.players))
    b = w.ball
    rec.i32(b + 8, r.randint(0, 3000))
    rec.i32(b + 0x3f20, r.choice([r.randint(0, 3000), 0]))
    out.append((0x008bb7f0, b, []))
    return out


def gen_random(rec, r):
    w = rec.w
    out = [reseed(rec, r)]
    p = r.choice(w.players)
    rec.i32(p + 0xba8, r.choice([r.randint(0, 20), -2, -1, r.randint(-5, 100)]))
    for _ in range(4):
        k = r.random()
        a = r.choice([r.randint(-1000, 1000), r.randint(0, 30), 0])
        b = r.choice([r.randint(-1000, 1000), r.randint(0, 30), 0, a])
        if k < 0.3:
            out.append((0x008bb860, w.match, [a, b]))
        elif k < 0.55:
            out.append((0x008bcaa0, p, [r.choice([r.randint(0, 100), 0, 1, r.randint(-50, 50)])]))
        elif k < 0.8:
            out.append((0x008bcaf0, p, [r.randint(-200, 200), r.randint(-200, 200)]))
        else:
            out.append((0x008bcc60, p, []))
    return out


def gen_history(rec, r):
    w = rec.w
    now = match_now(rec, r)
    p = r.choice(w.players)
    person(rec, r, p, now)
    m = w.match
    first = rec_get(rec, p + 0x24)
    last = rec_get(rec, p + 0x34)
    c = w.cells
    k = r.random()
    if k < 0.35:
        t = r.choice([last, last - 1, last + 1, first, first - 1, r.randint(first - 10, last + 10),
                      r.randint(first, last)])
        return [(0x008bbac0, p, [c, c + 4, c + 8, c + 12, c + 16, c + 20, t])]
    if k < 0.45:
        return [(0x008bbbc0, p, [c, c + 4])]
    if k < 0.7:
        rec.i32(m + 0xc0, r.choice([now - r.randint(0, 170), now - 1, now, now + 5, -1, now - r.randint(0, 400)]))
        rec.i32(p + 0xc0, r.randint(-2000, 20000))
        return [(0x008bbbf0, p, [])]
    if k < 0.85:
        n = r.choice([0, 1, 2, r.randint(0, HN - 2 - (last - first))])
        return [(0x008bc050, p, [n, r.randint(0, 255)])]
    if now - first >= HN or now < first:
        rec.i32(p + 0x24, now - r.randint(0, 20))
    return [(0x008bc0a0, p, [r.randint(0, 255)])]


def rec_get(rec, addr):
    return struct.unpack('<i', rec.mc.read(addr, 4))[0]


def gen_energy(rec, r):
    w = rec.w
    now = match_now(rec, r)
    p = r.choice(w.players)
    person(rec, r, p, now)
    m = w.match
    if r.random() < 0.4:
        rec.put(m + 0xa0f48, struct.pack('<d', r.choice([1.0, 0.5, 1.37, r.uniform(0.1, 3.0), 2.0])))
    rec.i8(m + 8, r.choice([0, 0, 1, r.randint(0, 255)]))
    rec.i32(p + 0xb0, r.randint(0, 40))
    rec.i8(p + 0x10, r.choice([4, 4, 0, 1, r.randint(0, 6)]))
    rec.i16(p + 0x800, r.randint(0, 100))
    effort = r.choice([r.randint(-500, 500), r.randint(-50, 50), 0, r.randint(-100000, 100000), rand_i32(r)])
    return [(0x008bc0d0, p, [effort])]


def gen_heading(rec, r):
    w = rec.w
    now = match_now(rec, r)
    p = r.choice(w.players)
    person(rec, r, p, now)
    px, py = rec_get(rec, p + 0x48), rec_get(rec, p + 0x4c)

    def near():
        k = r.random()
        if k < 0.15:
            return px, py
        if k < 0.4:
            return px + r.randint(-3, 3), py + r.randint(-3, 3)
        if k < 0.6:
            d = r.choice([-25, -24, -16, -15, -14, -6, -5, -4, 4, 5, 6, 14, 15, 16, 24, 25, 195, 199, 200, -199])
            return (px + d, py + r.randint(-4, 4)) if r.random() < 0.5 else (px + r.randint(-4, 4), py + d)
        if k < 0.8:
            return px + r.randint(-60, 60), py + r.randint(-60, 60)
        if k < 0.9:
            # beyond the angle table (+-150 / +-200 tenths): clamped lookups
            return px + r.choice([-1, 1]) * r.randint(1400, 4000), py + r.choice([-1, 1]) * r.randint(1900, 5000)
        return coord_x(r), coord_y(r)
    out = []
    for _ in range(3):
        x, y = near()
        k = r.random()
        far = abs(x - px) > 1000 or abs(y - py) > 1000
        if k < 0.3 or far:
            out.append((0x008bc550, p, [x, y]))
        elif k < 0.6:
            out.append((0x008bc730, p, [x, y, w.cells + 0x20]))
        else:
            out.append((0x008bc4f0, p, [x, y, r.choice([0, 1, 0x100, r.randint(0, 255)])]))

    def hd():
        return r.choice([r.randint(0, 359), 0, 90, 180, 270, 359, r.randint(-400, 800), r.randint(-40000, 40000)])
    for _ in range(3):
        k = r.random()
        a, b = hd(), hd()
        if r.random() < 0.3:
            b = (a + r.choice([150, 151, 179, 180, 181, 209, 210, 211, -150, -180, -210, 149])) % 360
        if k < 0.4:
            out.append((0x008c7520, w.match, [a & 0xffff if r.random() < 0.5 else a, b,
                                              r.choice([0, 1, 0xff, 0x80, 0x7f, 0x100, r.randint(0, 255)])]))
        elif k < 0.7:
            out.append((0x008c7640, w.match, [a, b]))
        else:
            out.append((0x008c7670, w.match, [a, b, hd()]))
    return out


QUERIES = [0x008c76b0, 0x008c76f0, 0x008c7730, 0x008c7760, 0x008c7790, 0x008c77d0, 0x008c7800,
           0x008c7850, 0x008c78a0]


def gen_queries(rec, r):
    w, m = rec.w, rec.w.match
    rec.i32(m + 0x6c8, r.choice([0, rand_i32(r), r.choice([0x800, 0x1000, 0x2000, 0x4000, 0x8000, 0x10000])]))
    rec.i32(m + 0x5ec4, r.choice([r.randint(0, 16), r.randint(0, 16), rand_i32(r)]))
    rec.i32(m + 0x42424, r.choice([0, 0, 0, 1, rand_i32(r)]))
    h = r.choice([0, r.choice(w.players)])
    rec.i32(m + 0x423f8, h)
    if h:
        rec.i32(h + 0x9c4, r.choice([0, rand_i32(r), r.choice([0x40, 0x80, 0x84, 0x100, 0x200, 0x400, 0x480, 0xc0])]))
    return [(f, m, []) for f in r.sample(QUERIES, 4)]


def holder_setup(rec, r, now):
    """A ball holder with his pressure inputs; returns him."""
    w, m = rec.w, rec.w.match
    h = r.choice(w.players)
    person(rec, r, h, now)
    rec.i32(m + 0x423f8, h)
    rec.i32(h + 0x8f4, r.choice([0, 0x1c2, 0x1c3, 0xcd, 0xc8, 0xd2, 0x1a6, r.randint(0, 0x200)]))
    rec.i8(h + 0x8ad, r.choice([0, 0, 0, 1]))
    rec.i32(h + 0x9bc, r.choice([r.randint(0, 250), 0, 49, 50, 250, r.randint(-100, 400)]))
    rec.i32(m + 0x6d8, r.choice([0, r.randint(0, 25), 20, 21]))
    rec.i32(m + 0x6e0, coord_x(r))
    rec.i32(m + 0x6e4, coord_y(r))
    rec.i8(h + 0x9bb, r.choice([0, 0, 1]))
    rec.i32(h + 0x8b0, r.randint(0, 400))
    rec.i32(h + 0x9c4, r.choice([0, 0, 0x100, 0x200, rand_i32(r)]))
    return h


def pressure_setup(rec, r, p, now):
    """Opponents around p and the state the pressure rules read."""
    w, m = rec.w, rec.w.match
    px, py = rec_get(rec, p + 0x48), rec_get(rec, p + 0x4c)
    team = rec_get(rec, p + 0x70) & 0xffffffff
    rec.i32(team + 0x568, r.choice([ON_PITCH, ON_PITCH, 3, r.randint(0, ON_PITCH)]))
    for j in range(ON_PITCH):
        o = struct.unpack('<I', rec.mc.read(team + 0x534 + 4 * j, 4))[0]
        k = r.random()
        if k < 0.15:
            d = r.choice([150, 150, 149, 151, 100, 101, 102, 99, 19, 20, 21])
            dx = r.choice([0, d, -d])
            dy = 0 if dx else r.choice([d, -d])
            rec.i32(o + 0x48, px + dx)
            rec.i32(o + 0x4c, py + dy)
        elif k < 0.6:
            d = r.choice([5, 20, 40, 100, 150, 160])
            rec.i32(o + 0x48, px + r.randint(-d, d))
            rec.i32(o + 0x4c, py + r.randint(-d, d))
        else:
            rec.i32(o + 0x48, coord_x(r))
            rec.i32(o + 0x4c, coord_y(r))
        rec.i16(o + 0x50, r.randint(0, 359))
        rec.i16(o + 0x882, r.choice([0, 0, 0, 1, r.randint(0, 0xffff)]))
        rec.i8(o + 0x9ba, r.randint(0, 1))
        rec.i32(o + 0x9c8, r.choice([0, now + r.randint(-3, 5), now + 1, now + 2]))
        rec.i8(o + 0x9cc, r.choice([0, 0, 1]))
        rec.i32(o + 0x64, r.choice([r.randint(0, 30), r.randint(0, 150), 10, 11]))
        rec.i32(o + 0x8f4, r.choice([0, 0x1a6, r.randint(0, 0x200)]))
        rec.i32(o + 0xbb8, r.randint(1, 20))
    rec.i32(p + 0x8f4, r.choice([0, 0xcd, 0xd2, 0xd3, 0xc8, 0xd5, 0xd6, 0xc9, 0x1a6, r.randint(0, 0x200)]))
    rec.i8(p + 0x8a1, r.choice([0, 0, 1]))
    rec.i8(p + 0x8a2, r.choice([0, 0, 1]))
    rec.i8(p + 0x8af, r.choice([0, 0, 0, 1]))
    rec.i32(p + 0xac4, r.choice([0, p]))
    rec.i32(m + 0x42420, r.choice([0, p, r.choice(w.players)]))
    rec.i32(m + 0x423dc, r.choice([0, p, r.choice(w.players)]))


def gen_holder(rec, r):
    w, m = rec.w, rec.w.match
    now = match_now(rec, r)
    out = [reseed(rec, r)]
    h = holder_setup(rec, r, now)
    pressure_setup(rec, r, h, now)
    c = w.cells
    k = r.random()
    if k < 0.3:
        rec.i8(h + 0x9bb, 0)
        out.append((0x008fa9d0, h, []))
    elif k < 0.55:
        rec.i32(c, r.choice([coord_x(r), r.randint(-20, 20), r.randint(660, 700)]))
        rec.i32(c + 4, r.choice([coord_y(r), r.randint(-20, 20), r.randint(1030, 1070)]))
        out.append((0x008c6dc0, m, [c, c + 4, r.randint(0, 359), r.choice([0, 0, 1, 0x100])]))
    elif k < 0.8:
        first, last = rec_get(rec, h + 0x24), rec_get(rec, h + 0x34)
        t = r.choice([now, last, last - 1, r.randint(first, last + 3)])
        out.append((0x0094bf40, w.ball, [c, c + 4, c + 8, c + 12, t]))
    else:
        out.append((0x0094bdc0, w.ball, [c, c + 4, c + 8, c + 12]))
    return out


def gen_box(rec, r):
    w, m = rec.w, rec.w.match
    now = match_now(rec, r)
    out = [reseed(rec, r)]
    if r.random() < 0.5:
        rec.i32(m + 0x423f8, 0)
        x = r.choice([coord_x(r), 340 - 220, 340 - 219, 340 + 219, 340 + 220, r.randint(100, 580)])
        y = r.choice([coord_y(r), 179, 180, 869, 868, 870, 299, 300, 749, 750, r.randint(0, 320), r.randint(730, 1049)])
        out.append((0x0094c0d0, w.ball, [x, y, 0]))
    else:
        h = holder_setup(rec, r, now)
        pressure_setup(rec, r, h, now)
    team = r.choice(w.teams + [0])
    out.append((r.choice([0x0094e700, 0x0094e7c0, 0x0094e880, 0x0094e900]), w.ball, [team]))
    return out


# -- qsort ------------------------------------------------------------------------

MSVCR = os.path.join(ROOT, 'copy', 'CM0304-MC', 'msvcr71.dll')
QSORT = 0x7c36695f            # msvcr71.dll 7.10.3052 export qsort (both editions ship the same DLL)
COMPARATORS = [0x0096a1e0, 0x0096a2f0, 0x0096a390, 0x0096a3f0, 0x0096a4a0, 0x0096a530, 0x0096a590,
               0x0096a660, 0x0096beb0, 0x0096c070]
POOL = 48
MAXN = 2000
RETURNS[QSORT] = None


class WorldSort(oracle_lib.World):
    """A pool of players and room for an array of up to MAXN 12-byte
    elements; msvcr71.dll mapped at its preferred base."""

    def build(self):
        mc, r = self.mc, self.rng
        crt = PE(MSVCR)
        img = crt.image()
        assert crt.image_base + 0x2695f == QSORT
        mc.uc.mem_map(crt.image_base, align(len(img)))
        mc.uc.mem_write(crt.image_base, bytes(img))
        self.players = [mc.alloc(PLAYER_SIZE) for _ in range(POOL)]
        self.array = mc.alloc(MAXN * 12)


FIELDS = [0xa90, 0xb8c, 0xba0, 0xba4, 0xba8, 0xbb0, 0xbc4, 0xbd0, 0xbdc, 0xbe8, 0xbec, 0xbf0, 0xc04, 0xc0c, 0x348]


def gen_sort(rec, r):
    w = rec.w
    if not V415:
        raise oracle_lib.OracleError('qsort cases use 4.1.5 comparator addresses')
    spread = r.choice([0, 1, 2, 3, 20, 1000])        # 0: every key equal
    ids = r.choice([1, 2, 5, 1000])
    for p in w.players:
        for f in FIELDS:
            rec.i32(p + f, r.randint(0, spread) if r.random() < 0.95 else r.randint(-20, 20))
        rec.i32(p + 0xc, r.randint(0, ids - 1))
        rec.i16(p + 0x882, r.choice([0, 0, 0, r.choice([1, 2, 4, 6, 0x20, 0x40, 0x38, 0x140, 0x206, 0x61]),
                                     r.randint(0, 0xffff)]))
        rec.i8(p + 0x884, r.choice([0, 0, 0x20, r.randint(0, 255)]))
        rec.i8(p + 0x8a6, r.choice([0, 0, 0, 4]))
        rec.i8(p + 0x8a7, r.choice([0, 3, 4, 1, 2]))
        rec.i8(p + 0x7bc, r.choice([25, 25, 19, 20, r.randint(-128, 127)]))
    k = r.random()
    n = (r.randint(0, 2) if k < 0.1 else r.randint(3, 9) if k < 0.35 else r.randint(10, 40) if k < 0.75
         else r.randint(41, 300) if k < 0.96 else r.randint(301, MAXN))
    width = r.choice([4, 4, 4, 4, 8, 12])
    pool = r.sample(w.players, r.randint(1, POOL))
    data = bytearray()
    for _ in range(n):
        p = 0 if r.random() < 0.05 else r.choice(pool)
        data += struct.pack('<I', p) + bytes(r.randint(0, 255) for _ in range(width - 4))
    if data:
        rec.put(w.array, bytes(data))
    return [(QSORT, 0, [w.array, n, width, r.choice(COMPARATORS)])]


GROUPS = {
    'm3-p1m-fields': (WorldPlayers, gen_fields, 0.5),
    'm3-p1m-random': (WorldPlayers, gen_random, 0.5),
    'm3-p1m-history': (WorldPlayers, gen_history, 1.0),
    'm3-p1m-energy': (WorldPlayers, gen_energy, 0.75),
    'm3-p1m-heading': (WorldPlayers, gen_heading, 1.0),
    'm3-p1m-queries': (WorldPlayers, gen_queries, 0.5),
    'm3-p1m-holder': (WorldPlayers, gen_holder, 1.5),
    'm3-p1m-box': (WorldPlayers, gen_box, 0.75),
    'm3-p1m-qsort': (WorldSort, gen_sort, 0.75),
}
