"""P3-F fixture groups: the leaf helpers shared by 4b, 4d and 4f (sub-batch
F-1 of tools/match-oracle/batch-p3.tsv), ported to src/core/shared-leaves.js.

Random cases reuse the P2-A machinery (groups_p2a.WorldP2A, its field
fuzzer and Spec): a MATCH with its RANDOM, a ball, two teams of eleven,
managers, officials. Each function gets a setup that puts the fields it
branches on at their thresholds on purpose (the box and corner edges, the
zone grid cells and their centres, the offside line and the officials).

    groups_p3f.py samples [--check]   real-match samples of the ported functions -> fixtures
    groups_p3f.py cover <fn415> [n]   branch coverage of the random cases

Functions are named by 4.1.0 address (oracle_lib.A maps them to 4.1.5).
"""
import glob
import json
import os
import re
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
from machine import ROOT                              # noqa: E402
import groups_p2a as PA                               # noqa: E402
import groups_p1m as P1M                              # noqa: E402
from groups_p2a import Spec, Fuzz, make_gen, WorldP2A  # noqa: E402
from oracle_lib import rand_i32                       # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
PORTS_JS = os.path.join(ROOT, 'src', 'test', 'ports-p3f.js')
SAMPLES = os.path.join(ROOT, 'copy', 'fixtures', 'match-samples')
CHECK = os.path.join(SAMPLES, 'p3f-check.json')

RETURNS = dict(PA.RETURNS)
GROUPS = {}
RET415 = {}

P, M, N = 'P', 'M', None


def batch_rows(stream='F'):
    out = []
    for line in open(os.path.join(HERE, 'batch-p3.tsv')):
        if line.startswith('#') or line.startswith('order'):
            continue
        f = line.rstrip('\n').split('\t')
        if len(f) > 15 and f[15] == stream:
            out.append(f)
    return out


def u32(rec, a):
    return int.from_bytes(rec.mc.read(a, 4), 'little')


def i32(rec, a):
    return int.from_bytes(rec.mc.read(a, 4), 'little', signed=True)


def near(r, v, d=1):
    return v + r.randint(-d, d)


def dims(rec, r, p):
    """The pitch of person p (+0x78 length, +0x7c width, +0x80 goal centre),
    put back in range when the fuzzer made it wild."""
    L, W, cx = i32(rec, p + 0x78), i32(rec, p + 0x7c), i32(rec, p + 0x80)
    if not 300 <= L <= 3000:
        L = r.choice([1049, r.randint(700, 1200)])
        rec.i32(p + 0x78, L)
    if not 200 <= W <= 2000:
        W = r.choice([679, r.randint(400, 800)])
        rec.i32(p + 0x7c, W)
    if not 0 <= cx <= W:
        cx = r.choice([340, W // 2])
        rec.i32(p + 0x80, cx)
    return L, W, cx


def side_flip(rec, r, ecx):
    """The team kicking towards y = 0 (MATCH +0x5ebc): the person's own or the other."""
    w = rec.w
    rec.i32(w.match + 0x5ebc, r.choice(w.teams))
    rec.i8(ecx + 0x5b, r.choice([0, 1]))


# -- setups --------------------------------------------------------------------------

def instr_setup(rec, r, ecx, args):
    bits = [0, 1, 4, 8, 0x10, 0x20000000, 0x20000001, 9, 0x11, 0x19, r.getrandbits(32)]
    rec.i32(ecx + 0xc68, r.choice(bits))
    rec.i32(ecx + 0xc6c, r.choice([0, 1, 2, 3, r.getrandbits(32)]))
    rec.i8(ecx + 0xc78, r.choice([0, 4, 8, 0xc, 0xff, r.randint(0, 255)]))


def is42410_setup(rec, r, ecx, args):
    rec.i32(rec.w.match + 0x42410, r.choice([ecx, 0, r.choice(rec.w.players)]))


def bb0_setup(rec, r, ecx, args):
    rec.i32(ecx + 0xbb0, r.choice([r.randint(-10, 30), 3 * r.randint(-10, 30) + r.choice([-2, -1, 0, 1]),
                                   rand_i32(r), r.choice([0x7ffffffd, 0x7ffffffe, 0x7fffffff, -0x80000000])]))


def person_xy(rec, r, ecx, args):
    """The other person (args[0]) on the same spot sometimes (the heading is
    then the person's own)."""
    q = args[0]
    if r.random() < 0.3:
        rec.i32(q + 0x48, i32(rec, ecx + 0x48))
        rec.i32(q + 0x4c, i32(rec, ecx + 0x4c) + r.choice([0, 0, 1, -1]))


def box_xy(depth, half, args_xy):
    """y around `depth` and L - `depth`, x around the goal centre +- `half`
    (and around 120 / W - 120 for the corner test)."""
    def setup(rec, r, ecx, args):
        side_flip(rec, r, ecx)
        L, W, cx = dims(rec, r, ecx)
        y = r.choice([near(r, depth), near(r, L - depth), r.randint(-20, L + 20), r.randint(0, depth)])
        x = r.choice([near(r, cx - half), near(r, cx + half), near(r, 0x78), near(r, W - 0x78),
                      r.randint(-20, W + 20), cx])
        if args_xy:
            args[0], args[1] = x & 0xffffffff, y & 0xffffffff
        else:
            rec.i32(ecx + 0x48, x)
            rec.i32(ecx + 0x4c, y)
    return setup


def force_draws(rec, r, pairs):
    """Make the next MATCH draws give exact values: pairs of (value, n),
    each draw below n. The RANDOM's read index counts down, so draw j reads
    state cell index - 1 - j (groups_p2l.scripted_draws)."""
    import groups_p2l as L2
    st = rec.w.match + 0x427b8 + 4
    idx = r.randint(len(pairs) + 1, 624)
    rec.i32(st + 0x9c0, idx)
    for j, (v, n) in enumerate(pairs):
        y = -((-v << 31) // n) if n > 0 else r.getrandbits(31)
        rec.i32(st + 4 * (idx - 1 - j), L2._untemper(min(y, 0x7fffffff)))


def ba8_setup(rec, r, ecx, args):
    w, m = rec.w, rec.w.match
    side_flip(rec, r, ecx)
    rec.i32(ecx + 0xba8, r.choice([r.randint(-2, 20), 12, 13, 14, 15, 16, r.randint(0, 0x7fff)]))
    L, _, cx = dims(rec, r, ecx)
    rec.i32(ecx + 0x4c, r.choice([near(r, 0x12c), near(r, L - 0x12c), near(r, 0xb4), near(r, L - 0xb4),
                                  r.randint(0, L)]))
    rec.i32(ecx + 0x48, r.choice([cx, near(r, cx - 0xdc), near(r, cx + 0xdc), r.randint(0, 680)]))
    rec.i32(m + 0x6c8, r.choice([0, 0x20000, r.getrandbits(32)]))
    rec.i8(m + 0x4268c, r.choice([0, 1]))
    rec.i32(m + 0x42424, r.choice([ecx, 0, r.choice(w.players)]))
    if r.random() < 0.4:
        # the product right at the clamps: 200 = 120 + 80, 270 = 120 + 150
        n = r.choice([80, 81, 150, 151, 200])
        rec.i32(ecx + 0xba8, n - 2)
        prod = r.choice([79, 80, 81, 149, 150, 151])
        a = r.choice([d for d in range(1, n) if prod % d == 0 and prod // d < n] or [1])
        force_draws(rec, r, [(a, n), (prod // a, n)])
    else:
        st = m + 0x427b8 + 4
        rec.i32(st + 0x9c0, r.randint(1, 624))


GRID, CELL, ROW = 0x6f0, 0x68, 0x750


def grid_setup(rec, r, ecx, args):
    """The zone grid as the counts read it: refresh skipped mostly (+0x5eb0
    at the tick), counts, slots, centres; the person in one of the cells."""
    w, m = rec.w, rec.w.match
    now = i32(rec, m + 0xb0)
    rec.i32(m + 0x5eb0, now if r.random() < 0.85 else now - 1)
    rec.i8(ecx + 0x5b, r.choice([0, 1]))
    side = r.choice([0, 1, 1, 0])
    rec.i8(ecx + 0x74, side)
    L, W, _ = dims(rec, r, ecx)
    pool = w.players
    for row in range(12):
        for col in range(18):
            if r.random() < 0.6 and not (col in (0, 17) or col < 6 or col >= 12):
                continue
            c = m + GRID + row * ROW + col * CELL
            for s in (0, 1):
                n = r.choice([0, 0, 1, 2, 3, r.randint(0, 11), r.randint(-3, 11)])
                rec.i8(c + 0x58 + s, n)
                if n > 0:
                    for i in range(min(n, 11)):
                        rec.i32(c + 4 * (s * 11 + i), r.choice(pool + [ecx]))
            cx = (2 * col + 1) * (W + 1) // 36
            cy = (2 * row + 1) * (L + 1) // 24
            rec.i32(c + 0x60, cx + r.randint(-3, 3))
            rec.i32(c + 0x64, cy + r.randint(-3, 3))
    rec.i8(ecx + 0x8aa, r.choice([r.randint(0, 11), 4, 5, 6, 7, 0, 8, r.randint(-2, 13)]))
    rec.i8(ecx + 0x8ab, r.choice([0, 0x11, r.randint(0, 5), r.randint(12, 17), r.randint(-2, 19)]))
    # the person near a corner, so the corner distance crosses cell centres
    rec.i32(ecx + 0x48, r.choice([r.randint(0, W), r.randint(0, 200), r.randint(W - 200, W)]))
    rec.i32(ecx + 0x4c, r.choice([r.randint(0, L), r.randint(0, 300), r.randint(L - 300, L)]))
    for q in pool:
        if r.random() < 0.3:
            rec.i32(q + 0xbb0, r.randint(-5, 30))


def officials(rec, r, ecx):
    """Who `this` is: one of the officials MATCH +0x70 / +0x74 / +0x78 or
    a player (the others then point elsewhere)."""
    w, m = rec.w, rec.w.match
    role = r.choice(['70', '74', '78', 'pl', 'pl'])
    others = [p for p in w.players if p != ecx]
    for off in ('70', '74', '78'):
        rec.i32(m + int(off, 16), ecx if role == off else r.choice(others + [w.referee]))
    return role


def line_setup(rec, r, ecx, q):
    """Ball ticks and y, the teams' +0x52c / +0x530 and the restart y so
    the line and the person's error land on their edges."""
    w, m = rec.w, rec.w.match
    ball = w.ball
    rec.i32(m + 0x68, ball)
    t8 = r.randint(0, 100)
    rec.i32(ball + 8, t8)
    rec.i32(ball + 0x3f20, r.choice([t8, t8 - 1, t8 + 1, t8 - 5]))
    qy = i32(rec, q + 0x4c)
    rec.i32(ball + 0x34, r.choice([qy, qy - 1, qy + 1, r.randint(0, 1049)]))
    for t in w.teams:
        mates = [p for p in w.players if u32(rec, p + 0x6c) == t]
        rec.i32(t + 0x52c, r.choice(mates + [ecx]))
        rec.i32(t + 0x530, r.choice(mates + [ecx]))
    k = u32(rec, r.choice(w.teams) + 0x52c)
    ky = i32(rec, k + 0x4c)
    rec.i32(m + 0x6d4, r.choice([ky, ky - 1, ky + 1, r.randint(0, 1049)]))
    line = r.choice([ky, i32(rec, m + 0x6d4)])
    rec.i32(ecx + 0x4c, line + r.choice([0, 1, -1, 4, -4, 6, -6, 8, -8, 10, -10, 14, -14, 20, -20, 34, -34,
                                         100, -100, 101, -101, 102, -102, 110, -110, r.randint(-400, 400)]))
    rec.i32(ecx + 0x10, r.choice([4, 4, 3, 0]))
    rec.i8(ecx + 0x8a1, r.choice([0, 1]))
    rec.i32(ecx + 0xba8, r.choice([r.randint(-2, 12), r.randint(0, 100)]))


def offside_line_setup(rec, r, ecx, args):
    w = rec.w
    officials(rec, r, ecx)
    rec.i32(w.match + 0x5ebc, r.choice(w.teams))
    team = args[0]
    rec.i32(ecx + 0x6c, r.choice([team, u32(rec, ecx + 0x6c)]))
    q = r.choice(w.players)
    line_setup(rec, r, ecx, q)
    rec.i32(team + 0x530, r.choice([q, ecx, u32(rec, team + 0x530)]))


def judge_setup(rec, r, ecx, args):
    w, m = rec.w, rec.w.match
    officials(rec, r, ecx)
    q = args[0]
    rec.i32(m + 0x5ebc, r.choice(w.teams))
    rec.i8(q + 0x5b, r.choice([0, 1]))
    if r.random() < 0.3:
        rec.i32(ecx + 0x6c, u32(rec, q + 0x6c))
    line_setup(rec, r, ecx, q)
    L, _, _ = dims(rec, r, q)
    qy = r.choice([near(r, 300), near(r, L - 300), r.randint(0, L), i32(rec, ecx + 0x4c) + r.randint(-30, 30)])
    rec.i32(q + 0x4c, qy)
    rec.i32(q + 0x84, r.choice([qy, qy - 1, qy + 1, r.randint(0, L)]))
    rec.i32(w.ball + 0x34, r.choice([qy, qy, qy - 1, qy + 1, r.randint(0, 1049)]))
    if r.random() < 0.3:
        rec.i32(ecx + 0x4c, r.choice([299, 300, 301, L - 299, L - 300, L - 301]))
    h = r.choice([0, 0, q, ecx, r.choice(w.players)])
    rec.i32(m + 0x423f8, h)
    if h:
        rec.i32(h + 0x9c4, r.choice([0, 0x100, 0x1ff, r.getrandbits(32)]))
    rec.i32(m + 0x6e0, i32(rec, q + 0x48) + r.choice([r.randint(-160, 160), r.randint(-20, 20)]))
    rec.i32(m + 0x6e4, qy + r.choice([r.randint(-160, 160), r.randint(-20, 20)]))
    mode = r.random()
    if mode < 0.15 and h:
        # the holder's point exactly 150 (or 149 / 151) from q's feet
        hd = int.from_bytes(rec.mc.read(q + 0x50, 2), 'little', signed=True)
        fx, fy = struct.unpack('<ii', rec.mc.read(0x00dbf120 + hd * 0x3c, 8))
        dx, dy = r.choice([(150, 0), (0, 150), (90, 120), (-120, 90), (149, 0), (151, 0), (0, -150), (106, 106)])
        rec.i32(m + 0x6e0, fx + i32(rec, q + 0x48) + dx)
        rec.i32(m + 0x6e4, fy + qy + dy)
        rec.i32(h + 0x9c4, 0x100)
    elif mode < 0.3:
        # a player judging a team-mate near the far end, himself on the 300 edge
        role = 'pl'
        for off in (0x70, 0x74, 0x78):
            rec.i32(m + off, w.referee)
        rec.i32(ecx + 0x6c, u32(rec, q + 0x6c))
        rec.i8(ecx + 0x10, 4)
        rec.i8(ecx + 0x8a1, 1)
        args[2] = 0
        own = u32(rec, m + 0x5ebc) == u32(rec, q + 0x6c)
        far = (lambda d: L - d) if own else (lambda d: d)
        rec.i32(q + 0x4c, far(r.choice([100, 200, 250])))
        rec.i32(q + 0x84, i32(rec, q + 0x4c))
        rec.i32(ecx + 0x4c, far(r.choice([299, 300, 301])))
    elif mode < 0.4:
        # the view error capped at 300 (|v| = 100) and the divisor 4 or 5
        rec.i8(ecx + 0x10, 4)
        rec.i8(ecx + 0x8a1, 1)
        rec.i32(ecx + 0xba8, r.choice([2, 3, 4]))
        line = r.choice([i32(rec, m + 0x6d4)])
        rec.i32(ecx + 0x4c, line + r.choice([100, -100, 101, -101]))
    # the line right at q, so the judged margin sits near 0
    if r.random() < 0.4:
        k = u32(rec, r.choice(w.teams) + 0x52c)
        rec.i32(k + 0x4c, qy + r.randint(-3, 3))
        rec.i32(m + 0x6d4, qy + r.randint(-3, 3))


def seen_arg(rec, r):
    return r.choice([0, 1, 0x100, 0x101])


def out0(rec, r):
    return r.choice([rec.w.cells, 0])


def pos_gen(rec, r):
    """008c6af0 (4.1.0 008bcc30): the history test of groups_p1m with the
    out pointers of the six-argument form."""
    w = rec.w
    now = P1M.match_now(rec, r)
    p = r.choice(w.players)
    P1M.person(rec, r, p, now)
    first, last = i32(rec, p + 0x24), i32(rec, p + 0x34)
    t = r.choice([last, last - 1, last + 1, first, first - 1, r.randint(first - 10, last + 10),
                  r.randint(first, last)])
    c = w.cells
    return [(0x008bcc30, p, [c, c + 4, c + 12, c + 16, c + 20, t & 0xffffffff])]


SPECS = [
    Spec(0x008f3d90, P, [], 'i32', 'm'), Spec(0x008f40d0, P, [], 'i32', 'm'),
    Spec(0x008f3f90, P, [], 'i32', 'm'), Spec(0x008f4000, P, [], 'i32', 'm'),
    Spec(0x008f4010, P, [], 'i32', 'm'), Spec(0x008f4060, P, [], 'i32', 'm'),
    Spec(0x008f4080, P, [], 'i32', 'm'),
    Spec(0x008cd510, P, ['pl'], 'u16', setup=person_xy),
    Spec(0x008f4330, P, [], 'u32', setup=instr_setup),
    Spec(0x008f6b40, P, [], 'u8', setup=is42410_setup),
    Spec(0x008cd4f0, P, ['pl', 'flag'], 'i32', setup=person_xy),
    Spec(0x008f90b0, P, [], 'i32', setup=bb0_setup),
    Spec(0x00907140, P, [], 'u8', setup=PA.play_on),
    Spec(0x00904e40, P, [], 'u8', setup=box_xy(0x3c, 0x64, False)),
    Spec(0x008f41b0, P, [], 'u32', setup=instr_setup),
    Spec(0x008f4200, P, [], 'u32', setup=instr_setup),
    Spec(0x008f6c40, P, ['x', 'y'], 'u8', setup=box_xy(0x3c, 0x64, True)),
    Spec(0x008f6ea0, P, ['x', 'y'], 'u8', setup=box_xy(0x96, 0x78, True)),
    Spec(0x009051c0, P, [], 'i32', setup=ba8_setup),
    Spec(0x008f63b0, P, ['flag'], 'i32', setup=grid_setup, scramble=False),
    Spec(0x008f5e70, P, [out0], 'i32', setup=grid_setup, scramble=False),
    Spec(0x008f6200, P, ['flag'], 'i32', setup=grid_setup, scramble=False),
    Spec(0x008ca380, P, [lambda rec, r: r.choice(rec.w.teams)], 'i32', 'm', setup=offside_line_setup),
    Spec(0x008ca8c0, P, ['pl', out0, seen_arg], 'u8', 'm', setup=judge_setup, weight=1.5),
]


def register(specs):
    rows = {f[1]: f for f in batch_rows()}
    for sp in specs:
        a = f'{sp.fn415:08x}'
        row = rows[a]
        sp.fn = int(row[4], 16)
        sp.size = int(row[3])
        RETURNS[sp.fn] = sp.ret
        RET415[a] = sp.ret
        fz = Fuzz(sp)
        GROUPS[f'm4-p3f-{a}'] = (WorldP2A, make_gen(sp, fz), sp.weight)


RETURNS[0x009748f0] = None
register(SPECS)
RETURNS[0x008bcc30] = 'u8'
RET415['008c6af0'] = 'u8'
GROUPS['m4-p3f-008c6af0'] = (WorldP2A, pos_gen, 1.0)


# -- 008dca40 (4.1.0 008d2330): the risk opponents cut out a kick ------------------

import groups_p2l as L                                # noqa: E402

RISK = 0x008dca40
RETURNS[0x008d2330] = 'i32'
RET415['008dca40'] = 'i32'
RISK_SNAPS = (0, 5, 11, 17, 23, 29)


def risk_gen(rec, r):
    """A real match state before a real call of 008dca40; the kick (copied
    from the caller's frame into the world's cells), the kicker, the flags
    and the fields the function branches on are changed, and some
    opponents are put on the kick's line."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    call = w.call
    k = w.cells
    src = call['args'][0]
    if not getattr(w, 'kick0', None):
        doc, case = L.sample_cases(RISK)[w.K]
        for a, hx in case['writes']:
            b = bytes.fromhex(hx)
            if a <= src < a + len(b):
                w.kick0 = b[src - a:src - a + 0x40].ljust(0x40, b'\0')
        w.kick0 = getattr(w, 'kick0', None) or bytes(0x40)
    rec.put(k, w.kick0)
    p = call['args'][1] if r.random() < 0.7 else pick(w.players)
    team = mc.u32(p + 0x6c)
    mates = [q for q in w.players if mc.u32(q + 0x6c) == team and q != p]
    opps = [q for q in w.players if mc.u32(q + 0x6c) != team]
    L.reseed(rec, r, L.MATCH_RANDOM)
    if r.random() < 0.4:
        L.scripted_draws(rec, r, L.MATCH_RANDOM, k=40, zero=pick([0.2, 0.5, 0.8]))
    # the kick
    Lh, W = mc.i32(p + 0x78), mc.i32(p + 0x7c)
    sx, sy = mc.i32(m + 0x6d0), mc.i32(m + 0x6d4)
    if r.random() < 0.3:
        sx, sy = mc.i32(p + 0x48), mc.i32(p + 0x4c)
        rec.i32(m + 0x6d0, sx)
        rec.i32(m + 0x6d4, sy)
    if r.random() < 0.25:
        gy = 0 if mc.u8(p + 0x5b) else Lh
        tx, ty = mc.i32(p + 0x80) + r.randint(-40, 40), gy + r.randint(-8, 8)
        rec.i32(k + 4, tx)
        rec.i32(k + 8, ty)
        rec.i32(k + 0xc, r.randint(0, 30))
    elif r.random() < 0.6:
        tx, ty = r.randint(-20, W + 20), r.randint(-20, Lh + 20)
        rec.i32(k + 4, tx)
        rec.i32(k + 8, ty)
    tx, ty = mc.i32(k + 4), mc.i32(k + 8)
    if r.random() < 0.5:
        rec.i32(k + 0x10, pick([r.randint(0, 600), 119, 120, 121, 199, 200, 201, r.randint(0, 120)]))
    if r.random() < 0.5:
        rec.i32(k + 0x28, pick([0, 1, 2, 3, -2, -3, 6, 7, -6, -7, r.randint(-20, 20)]))
    if r.random() < 0.3:
        rec.i32(k, pick([0x72, 0x71, mc.i32(k)]))
    if r.random() < 0.3:
        rec.i32(k + 0x24, pick([r.randint(0, 600), 0, 100, 400, 399, 401]))
    rec.i8(k + 0x2c, pick([0, 0, 1]))
    rec.i32(k + 0x34, pick([0, mc.u32(k + 0x34)] + mates[:3]))
    flags = pick([0, 0, 1, 2, 0x80, 0x82, 0x81, 4, 8, 0xc, 0x10, 0x40, 0x44, 0x48, 0x90, 0x14, 0x11,
                  0x12, 0x92, 0x90, 0x11, 0x13, r.randint(0, 255)])
    # the kicker's draws and flags
    for off, vals in ((0xb90, [0, 1, 2, r.randint(0, 20)]), (0xba8, [-1, 0, 1, r.randint(0, 20)]),
                      (0xb8c, [0, r.randint(0, 20)]), (0xbec, [0, r.randint(0, 20)])):
        if r.random() < 0.5:
            rec.i32(p + off, pick(vals))
    rec.i32(p + 0x9c4, pick([0, 0, 0x80, 0x100, 0x400, mc.u32(p + 0x9c4)]))
    rec.i16(p + 0x882, pick([0, 1, 2, 4, 6, 7, 0x101, mc.u16(p + 0x882)]))
    rec.i8(p + 0xb28, pick([0, 0, 1]))
    rec.i8(p + 0x8ad, pick([0, 0, 1]))
    rec.i16(m + 6, pick([0xe0, 0xe0, 0xdb, 0xda, 0xd5, 0xd4, 0xd3, 0xd2, 0xd1, 0xcd, 0xcc, 0xcb]))
    rec.i32(m + 0x6c8, pick([mc.u32(m + 0x6c8), 0, 0x200, 0x4000, 0x8000, 0x4200, 0x8200, 0x1200]))
    rec.i32(m + 0x5ec4, pick([mc.i32(m + 0x5ec4), 0, 2, 3, 4, 6]))
    rec.i32(m + 0x42424, pick([0, 0, mc.u32(m + 0x42424), p]))
    h = pick([0, 0, p, pick(w.players)])
    rec.i32(m + 0x423f8, h)
    if h:
        rec.i32(h + 0x9c4, pick([0, 0x100, 0x400, 0x500, mc.u32(h + 0x9c4)]))
    rq = mc.u32(k + 0x34)
    if rq:
        rec.i32(rq + 0x8b0, pick([0, 0, mc.i32(rq + 0x8b0), r.randint(0, 50)]))
        rec.i8(rq + 0x9bb, pick([1, 1, 0]))
        rec.i16(rq + 0x882, pick([0, 1, 2, 6, 0x20, 0x40, mc.u16(rq + 0x882)]))
        rec.i8(rq + 0x884, pick([0, 0, 0x20]))
        rec.i32(team + 0x578, mc.i32(rq + 0x4c) + pick([0, 99, -99, 100, -100, r.randint(-400, 400)]))
    if r.random() < 0.2:
        rec.i32(mc.u32(p + 0x6c) + 0x530, p)
    # opponents: on the line from the spot to the target, near the points
    for o in opps:
        if r.random() < 0.5:
            t = r.random()
            d = pick([40, 40, 8])
            rec.i32(o + 0x48, int(sx + (tx - sx) * t) + r.randint(-d, d))
            rec.i32(o + 0x4c, int(sy + (ty - sy) * t) + r.randint(-d, d))
        rec.i8(o + 0x8a6, 1 if r.random() < 0.85 else pick([0, 2]))
        rec.i32(o + 0x64, pick([mc.i32(o + 0x64), 50, 51, 59, 60, 99, 100, 199, 200, r.randint(0, 250)]))
        if r.random() < 0.3:
            rec.i8(o + 0x9cc, pick([0, 1]))
            rec.i32(o + 0x9c8, r.randint(-5, 40))
        if r.random() < 0.3:
            rec.i16(o + 0x882, pick([0, 0x20, 0x40, 6]))
            rec.i8(o + 0x884, pick([0, 0x20]))
        if r.random() < 0.2:
            rec.i32(o + 0x84, mc.i32(o + 0x4c) + pick([-1, 1, r.randint(-300, 300)]))
        if r.random() < 0.2:
            rec.i32(o + 0x344, r.randint(-3, 20))
    if r.random() < 0.3:
        rec.i32(mc.u32(p + 0x70) + 0x530, pick(opps))
    mode = r.random()
    if mode < 0.08 and mates:
        # the 4.1.5 receiver test: a receiver with flag 1 near his own end,
        # the kicker without the earlier marks, the first draw low
        q = pick(mates)
        rec.i32(k + 0x34, q)
        rec.i16(q + 0x882, 1)
        rec.i32(q + 0x4c, pick([r.randint(0, 299), Lh - r.randint(0, 299)]))
        rec.i32(p + 0x9c4, 0)
        rec.i16(p + 0x882, 0)
        rec.i16(m + 6, pick([0xdb, 0xe0]))
        rec.i32(p + 0xb90, pick([-3, -4, 0]))
        rec.i32(p + 0xba8, r.randint(5, 50))
    elif mode < 0.16:
        # nobody on the pitch to test: the final plot of flags 1 / 0x82
        for o in opps:
            rec.i8(o + 0x8a6, pick([0, 2]))
        flags = pick([0x11, 0x15, 0x19, 0x12, 0x92, 0x90, 0x10])
    call3 = (0x008d2330, m, [k, p, flags])
    if r.random() < 0.3:
        L.boundary_draws(rec, r, call3, 2)
    return [call3]


for _k in RISK_SNAPS:
    GROUPS[f'm4-p3f-008dca40-s{_k}'] = (L.snap(RISK, _k), risk_gen, 0.2)


# -- branch coverage -------------------------------------------------------------------

def cover(fn415, n=1000):
    """Run n cases of each of the function's groups (m4-p3f-<fn415>*) with a
    block hook on the function's own code; print the blocks (capstone
    basic-block starts) never reached, over all its groups."""
    import random
    import capstone
    from unicorn import UC_HOOK_CODE
    oracle_lib.set_target('4.1.5')
    a415 = int(fn415, 16)
    size = int({f[1]: f for f in batch_rows()}[fn415][3])
    md = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32)
    hit = set()
    ok = bad = 0
    starts = None
    for name in sorted(g for g in GROUPS if g.startswith(f'm4-p3f-{fn415}')):
        world_cls, gen, _ = GROUPS[name]
        mc = oracle_lib.TargetMachine()
        r = random.Random(f'cover:{name}')
        w = world_cls(mc, r)
        rec = oracle_lib.Recorder(w, RETURNS)
        if starts is None:
            starts = {a415}
            for ins in md.disasm(mc.read(a415, size), a415):
                if ins.mnemonic.startswith('j') or ins.mnemonic in ('ret', 'call'):
                    starts.add(ins.address + ins.size)
                    if ins.mnemonic.startswith('j') and ins.op_str.startswith('0x'):
                        starts.add(int(ins.op_str, 16))
            starts = {x for x in starts if a415 <= x < a415 + size}

        def hook(uc, addr, sz, _):
            if addr in starts:
                hit.add(addr)
        mc.uc.hook_add(UC_HOOK_CODE, hook, begin=a415, end=a415 + size - 1)
        for _ in range(n):
            case, err = rec.run(gen(rec, r))
            if case is None:
                bad += 1
            else:
                ok += 1
    miss = sorted(starts - hit)
    print(f'{fn415}: {ok} cases ({bad} faults), blocks {len(hit)}/{len(starts)}; missed: '
          + ' '.join(f'{x:08x}' for x in miss))
    return miss


# -- real-match samples ----------------------------------------------------------------

def ported_js():
    if not os.path.exists(PORTS_JS):
        return set()
    return set(re.findall(r"^\s*'([0-9a-f]{8})':", open(PORTS_JS).read(), re.M))


def sample_files():
    return sorted(glob.glob(os.path.join(SAMPLES, '*', '*.json')))


def check_samples(mine):
    import check_samples as cs
    done = json.load(open(CHECK)) if os.path.exists(CHECK) else {}
    todo = []
    for f in sample_files():
        doc = json.load(open(f))
        for k, c in enumerate(doc.get('cases', ())):
            key = f'{os.path.relpath(f, SAMPLES)}:{k}'
            if c['calls'][0]['fn'] in mine and key not in done:
                todo.append((doc['world_ref'], f, k, key))
    todo.sort()
    ck = cs.Checker()
    for n, (ref, f, k, key) in enumerate(todo):
        doc = json.load(open(f))
        w = cs.world(ref)
        try:
            why = ck.run(w, doc['cases'][k], ref)
        except oracle_lib.OracleError as e:
            why = str(e)[:120]
        done[key] = why
        if n % 200 == 0:
            print(f'  {n}/{len(todo)}', flush=True)
            json.dump(done, open(CHECK, 'w'))
    json.dump(done, open(CHECK, 'w'))
    return done


def write_samples(mine, done):
    out_dir = oracle_lib.OUT
    for old in glob.glob(os.path.join(out_dir, 'm4-p3f-real-*.json')):
        os.remove(old)
    per_fn = {}
    n_files = 0
    for f in sample_files():
        doc = json.load(open(f))
        keep = []
        for k, c in enumerate(doc.get('cases', ())):
            fn = c['calls'][0]['fn']
            if fn in mine and done.get(f'{os.path.relpath(f, SAMPLES)}:{k}', 'x') is None:
                kind = RET415[fn]
                c = dict(c, calls=[dict(x, ret=oracle_lib.ret_value(kind, x['ret'] & 0xffffffff)
                                        if x['ret'] is not None else None) for x in c['calls']])
                keep.append(c)
                per_fn[fn] = per_fn.get(fn, 0) + 1
        if not keep:
            continue
        rel = os.path.relpath(f, SAMPLES)
        name = 'm4-p3f-real-' + rel.replace(os.sep, '-')[:-5]
        out = dict(doc, group=name, world_ref='match-samples/' + doc['world_ref'], cases=keep)
        with open(os.path.join(out_dir, name + '.json'), 'w') as fh:
            json.dump(out, fh, separators=(',', ':'))
        n_files += 1
    return per_fn, n_files


def main(argv):
    if not argv:
        sys.exit(__doc__)
    oracle_lib.set_target('4.1.5')
    if argv[0] == 'cover':
        cover(argv[1], int(argv[2]) if len(argv) > 2 else 1000)
        return 0
    if argv[0] != 'samples':
        sys.exit(__doc__)
    mine = set(RET415)
    if '--check' in argv or not os.path.exists(CHECK):
        done = check_samples(mine)
    else:
        done = json.load(open(CHECK))
    per_fn, n = write_samples(ported_js() & mine, done)
    bad = {}
    for key, why in done.items():
        if why is not None:
            bad[why.split(':')[0][:60]] = bad.get(why.split(':')[0][:60], 0) + 1
    print(f'{sum(per_fn.values())} reproducing samples of {len(per_fn)} ported functions in {n} files')
    for fn in sorted(per_fn):
        print(f'  {fn}: {per_fn[fn]}')
    print('not reproducing:', bad)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
