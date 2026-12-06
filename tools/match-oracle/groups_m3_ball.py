"""M3 stream C fixture groups: MATCH_BALL (flight path, bounces, goal frame)."""
import oracle_lib
from oracle_lib import World, rand_i32

MATCH_SIZE = 0xa1000
INFO_SIZE = 0x40
BALL_SIZE = 0x3f30
CURVE_SIZE = 0x4c
RANDOM_AT = 0x427b8
PATH = 0x58

RETURNS = {
    0x008bb810: 'i32', 0x008bb830: 'i32', 0x008c3810: 'i32', 0x008c3850: 'i32',
    0x008c65e0: 'u32', 0x008c7c80: 'i32', 0x008c98a0: 'i32', 0x008c7610: 'i16',
    0x009748f0: None, 0x0094c500: None, 0x0094c7b0: None,
    0x0094bac0: None, 0x0094bb30: None, 0x0094c620: None,
    0x0094c800: None, 0x0094c840: None, 0x0094bd70: None, 0x0094bdb0: None, 0x0094c0d0: None,
    0x0094c080: 'i32', 0x0094bf40: None, 0x0094bdc0: None, 0x0094c230: 'i32', 0x0094c290: 'u8',
    0x0094c380: 'u8', 0x0094c3d0: 'u8', 0x0094c420: 'u8', 0x0094c450: 'u8', 0x0094c490: 'u8',
    0x0094c4e0: 'u32',
    0x0094cbb0: None, 0x0094e980: None,
}

VERSIONS = [0xc8, 0xc9, 0xcd, 0xce, 0xcf, 0xd0, 0xd1, 0xd2, 0xd3, 0xd4, 0xd8, 0xd9, 0xda]
V415 = oracle_lib.TARGET == '4.1.5'
if V415:
    # 4.1.5 tests version >= 0xdb near the posts; its own matches are 0xe0.
    VERSIONS += [0xdb, 0xdc, 0xdd, 0xe0] * 4
TEAM_A, TEAM_B = 0x10f00000, 0x10f00400   # identities only, never dereferenced


class WorldBall(World):
    """A MATCH with pitch info, engine constants and RANDOM, a MATCH_BALL set
    up for the match, curves and small output cells."""

    def build(self):
        mc, r = self.mc, self.rng
        self.match = m = mc.alloc(MATCH_SIZE)
        mc.w16(m + 6, 0xe0 if V415 else 0xda)
        mc.call(0x009748f0, [r.randint(0, 2**32 - 1)], ecx=m + RANDOM_AT + 4)
        mc.call(0x009598d0, [], ecx=m)            # init_engine_constants
        self.info = mc.alloc(INFO_SIZE)
        mc.w32(m + 0x7c, self.info)
        for off, v in ((8, 1050), (0xc, 680), (0x10, 340), (0x14, 525), (0x20, 25)):
            mc.w32(self.info + off, v)
        mc.w32(m + 0x88, TEAM_A)
        mc.w32(m + 0x8c, TEAM_B)
        mc.w32(m + 0x5ebc, TEAM_A)
        mc.w32(m + 0xb0, 1000)
        self.ball = mc.alloc(BALL_SIZE)
        mc.call(0x0094c800, [], ecx=self.ball)
        mc.call(0x0094c840, [m], ecx=self.ball)
        self.curves = [mc.alloc(CURVE_SIZE) for _ in range(2)]
        self.cells = mc.alloc(0x40)               # out x, out y, k, vz, pace, ...


# -- shared case set-up --------------------------------------------------------

def pitch(rec, r):
    """Pitch geometry: usually the standard one, sometimes varied."""
    w = rec.w
    if r.random() < 0.7:
        L, W, depth = 1050, 680, 25
    else:
        L, W, depth = r.randint(700, 1200), r.randint(450, 800), r.choice([0, 10, 25, 40, r.randint(1, 80)])
        rec.i32(w.info + 8, L)
        rec.i32(w.info + 0xc, W)
        rec.i32(w.info + 0x20, depth)
        rec.i32(w.ball + 0x20, L - 1)
        rec.i32(w.ball + 0x24, W - 1)
        rec.i32(w.ball + 0x28, W // 2 + r.choice([0, 0, r.randint(-5, 5)]))
        rec.i32(w.ball + 0x2c, L // 2)
    return L - 1, W - 1, depth


def match_state(rec, r):
    w, m = rec.w, rec.w.match
    rec.i16(m + 6, r.choice(VERSIONS))
    rec.i32(m + 0xb0, r.randint(0, 96000))
    if r.random() < 0.3:
        rec.i32(m + 0x5ebc, TEAM_B)
    spin = r.choice([0, 0, r.randint(-128, 127), r.randint(-30, 30)])
    rec.i8(m + 0x58, spin)
    rec.i16(m + 0x5c, r.randint(0, 239))


def reseed(rec, r):
    """Each case restarts from the world's memory, RANDOM included, so
    without this every case would draw the same numbers."""
    return (0x009748f0, rec.w.match + RANDOM_AT + 4, [r.randint(0, 2**32 - 1)])


def goal_x(r, cx):
    """An x near the goal, with the posts (cx +-40, +-41) often exact."""
    return cx + r.choice([r.randint(-40, 40), r.randint(-120, 120), r.choice([-41, -40, 40, 41, -39, 39, -42, 42]),
                          r.randint(-60, 60)])


def ball_fields(rec, r, b):
    """Randomise the goal-frame state a path may start with."""
    if r.random() < 0.3:
        rec.i8(b + 0x3f06, 1)
    if r.random() < 0.15:
        rec.i32(b + 0x3ef0, r.choice([TEAM_A, TEAM_B]))
    if r.random() < 0.15:
        rec.i32(b + 0x3ef8, r.randint(0, 5000))
    if r.random() < 0.1:
        rec.i32(b + 0x3f0c, r.randint(200, 500))
    if r.random() < 0.1:
        rec.i32(b + 0x3f00, TEAM_A)
    if r.random() < 0.1:
        rec.i32(b + 0x3efc, TEAM_B)
    rec.i16(b + 0x3eec, r.choice([r.randint(0, 359), 0, 90, 180, 270, r.randint(-400, 800)]))


def start_point(r, L, W, cx, depth=25):
    """Where a kick starts: anywhere, or near one of the goals."""
    c = r.random()
    if c < 0.3:
        return r.randint(0, W), r.randint(0, L)
    if c < 0.6:
        return goal_x(r, cx), r.randint(L - 300, L)
    if c < 0.9:
        return goal_x(r, cx), r.randint(0, 300)
    # in the goal or just behind it
    return goal_x(r, cx), r.choice([L + r.randint(1, 45), r.randint(-45, -1), L + depth, -depth, L + depth + 1, -depth - 1])


def target_point(r, L, W, cx, x0, y0):
    """Where it is aimed: often at or beside a goal, sometimes off the pitch."""
    c = r.random()
    if c < 0.35:
        return goal_x(r, cx), r.choice([L, L + r.randint(-5, 30), L + r.randint(1, 3)])
    if c < 0.7:
        return goal_x(r, cx), r.choice([0, r.randint(-30, 5), r.randint(-3, -1)])
    if c < 0.85:
        return r.randint(-100, W + 100), r.randint(-100, L + 100)
    return x0 + r.randint(-200, 200), y0 + r.randint(-200, 200)


# -- groups ----------------------------------------------------------------------

def gen_helpers(rec, r):
    w, m = rec.w, rec.w.match
    match_state(rec, r)
    calls = [reseed(rec, r)]
    for _ in range(40):
        c = r.randrange(7)
        if c == 0:
            calls.append((0x008bb810, m, []))
        elif c == 1:
            calls.append((0x008bb830, m, [r.choice([360, 10000, 1, 2, r.randint(1, 1000)])]))
        elif c == 2:
            kind = r.choice([r.randint(0, 239), 0, 239, r.randint(-2, 2) & 0xffff])
            amount = r.choice([r.randint(-20, 99), r.randint(100, 3000), 99, 100, 0, 1, 50, r.randint(-300, -21)])
            if kind > 0x7fff or kind < 0:
                kind = r.randint(0, 3)
            calls.append((r.choice([0x008c3810, 0x008c3850]), 0, [kind, amount]))
        elif c == 3:
            calls.append((0x008c65e0, 0, [rand_i32(r) if r.random() < 0.2 else r.randint(-2000, 2000) for _ in range(4)]))
        elif c == 4:
            calls.append((0x008c7c80, 0, [r.choice([r.randint(0, 49999), 0, 49999, r.randint(0, 100)])]))
        elif c == 5:
            x0, y0 = r.randint(-500, 1500), r.randint(-500, 1500)
            calls.append((0x008c98a0, 0, [x0, y0, x0 + r.randint(-155, 155), y0 + r.randint(-155, 155)]))
        else:
            a = r.choice([r.randint(0, 359), r.randint(-0x8000, 0x7fff), r.choice([0, 180, 181, 359, 540, -180])])
            b = r.choice([r.randint(0, 359), r.randint(-0x8000, 0x7fff), r.choice([0, 180, 179, 360, -181])])
            calls.append((0x008c7610, m, [a & 0xffff, b & 0xffff]))
    return calls


def gen_curve(rec, r):
    c = rec.w.curves[0]
    span = 1500 if r.random() < 0.9 else 100000
    x0, y0 = r.randint(-span, span), r.randint(-span, span)
    x1, y1 = r.randint(-span, span), r.randint(-span, span)
    steps = r.choice([r.randint(1, 60), r.randint(1, 300), 1, 2])
    bend = r.choice([0, r.randint(-400, 400)])
    calls = [(0x0094c500, c, [x0, y0, x1, y1, bend, steps])]
    for _ in range(r.randint(0, 6)):
        calls.append((0x0094c7b0, c, []))
    for _ in range(r.randint(1, 4)):
        k = r.randrange(3)
        if k == 0:
            calls.append((0x0094bac0, c, [r.randint(-span, span), r.randint(-span, span),
                                          r.choice([r.randint(0, 359), 0, 90, 180, 270, 359])]))
        elif k == 1:
            calls.append((0x0094bb30, c, []))
        else:
            calls.append((0x0094c620, c, [r.randint(-span, span), r.randint(-span, span),
                                          r.choice([r.randint(1, 1500), r.randint(0, 50), 0]),
                                          r.choice([0, 0, r.randint(-300, 300), r.randint(-3000, 3000)]),
                                          r.choice([r.randint(1, 60), r.randint(1, 400), 1])]))
        for _ in range(r.randint(0, 4)):
            calls.append((0x0094c7b0, c, []))
    return calls


def random_path(rec, r, b, L, W, cx):
    """A path of a few points around the pitch, start and end ticks."""
    now = r.randint(0, 5000)
    rec.i32(rec.w.match + 0xb0, now + r.randint(-20, 40))
    rec.i32(b + 4, now)
    n = r.randint(0, 30)
    rec.i32(b + 8, now + n if r.random() < 0.9 else r.choice([-1, now - 1]))
    for i in range(n + 1):
        rec.put(b + PATH + 16 * i, b''.join(v.to_bytes(4, 'little', signed=True) for v in (
            r.randint(-100, W + 100), r.randint(-100, L + 100), r.randint(0, 60), r.randint(-5, 5))))
    bounces = r.randint(0, 4)
    rec.i16(b + 0x3ee8, bounces)
    for i in range(4):
        rec.i32(b + 0x3ed8 + 4 * i, now + r.randint(-5, n + 5))
    return now


def gen_state(rec, r):
    w, m, b = rec.w, rec.w.match, rec.w.ball
    L, W, depth = pitch(rec, r)
    match_state(rec, r)
    cx = rec.mc.i32(b + 0x28)
    if r.random() < 0.15:
        rec.i8(w.info + 0x1e, r.randint(0, 255))
        return [(0x0094c800, b, []), (0x0094c840, b, [m])]
    random_path(rec, r, b, L, W, cx)
    ball_fields(rec, r, b)
    rec.i32(m + 0x6c8, r.choice([0x200, 0, 0x3ff, r.randint(0, 2**32 - 1)]))
    cells = w.cells
    calls = []
    for _ in range(12):
        k = r.randrange(14)
        if k == 0:
            calls.append((0x0094bd70, b, []))
        elif k == 1:
            calls.append((0x0094bdb0, b, []))
        elif k == 2:
            calls.append((0x0094c0d0, b, [r.randint(0, W), r.randint(0, L), r.randint(0, 50)]))
        elif k == 3:
            calls.append((0x0094c080, b, [r.randint(-50, 6000)]))
        elif k == 4:
            calls.append((0x0094bf40, b, [cells, cells + 4, cells + 8, cells + 12, r.randint(-50, 6000)]))
        elif k == 5:
            calls.append((0x0094bdc0, b, [cells, cells + 4, cells + 8, cells + 12]))
        elif k == 6:
            calls.append((0x0094c230, b, []))
        elif k == 7:
            rec.i32(cells + 0x20, r.choice([r.randint(-50, W + 50), -1, 0, W, W + 1]))
            rec.i32(cells + 0x24, r.choice([r.randint(-50, L + 50), -1, 0, L, L + 1]))
            calls.append((0x0094c290, b, [cells + 0x20, cells + 0x24]))
        elif k in (8, 9):
            calls.append((0x0094c380 if k == 8 else 0x0094c3d0, b,
                          [r.choice([TEAM_A, TEAM_B, 0]),
                           goal_x(r, cx) + r.choice([0, r.randint(-200, 200)]) if r.random() < 0.7
                           else cx + r.choice([-0xdc, -0xdb, 0xdc, 0xdb]),
                           r.choice([r.randint(-20, L + 20), 0xb3, 0xb4, L - 0xb4, L - 0xb3])]))
        elif k == 10:
            calls.append((0x0094c420, b, [r.choice([TEAM_A, TEAM_B]), 0, r.choice([r.randint(0, L), L // 2, L // 2 + 1])]))
        elif k == 11:
            calls.append((0x0094c450, b, [r.choice([TEAM_A, TEAM_B]), 0, r.choice([r.randint(0, L), 299, 300, L - 299, L - 300, L - 301])]))
        elif k == 12:
            calls.append((0x0094c490, b, [r.choice([r.randint(-10, W + 10), W * 2 // 7, W * 5 // 7, W * 2 // 7 - 1, W * 5 // 7 + 1])]))
        else:
            calls.append((0x0094c4e0, b, []))
    return calls


def gen_post(rec, r):
    """The ball crossing a goal line at a post or the bar, many times over,
    so that the random headings after a post cover their narrow windows."""
    return gen_bounce(rec, r, frame=True)


def gen_post_far_left(rec, r):
    """Far goal, left post, a shallow kick heading: the case where a heading
    of 86..89 after the post is pulled back to 85 and counts as a goal."""
    return gen_bounce(rec, r, frame='far-left')


def gen_bounce(rec, r, frame=False):
    """plot_bounce called directly, set up the way the kick plotter does it,
    with the frame state and the existing path varied."""
    w, m, b = rec.w, rec.w.match, rec.w.ball
    L, W, depth = pitch(rec, r)
    match_state(rec, r)
    cx = rec.mc.i32(b + 0x28)
    now = rec.mc.i32(m + 0xb0)
    rec.i32(b + 4, now)
    if not frame:
        ball_fields(rec, r, b)
    else:
        rec.i16(b + 0x3eec, r.randint(0, 62) if frame == 'far-left' else r.randint(0, 359))
    c, cells = w.curves[0], w.cells
    ox, oy, kp, vzp, pace = cells, cells + 4, cells + 8, cells + 12, cells + 16
    # Points already on the path before this flight.
    pts = []
    mode = r.uniform(0.45, 0.75) if frame else r.random()
    if mode < 0.45:
        k = r.choice([0, 0, r.randint(1, 5), r.randint(1, 40)])
        x0, y0 = start_point(r, L, W, cx)
        for i in range(k):
            pts.append((x0 + r.randint(-20, 20), y0 + r.randint(-20, 20), r.randint(0, 40)))
    elif mode < 0.75:
        # The last point lies exactly on a goal line, at or near the frame;
        # the flight starts just beyond it.
        far = r.random() < 0.5 or frame == 'far-left'
        line = L if far else 0
        if frame == 'far-left':
            xj = cx + r.choice([-41, -40])
            zj = r.randint(0, 26)
        elif frame:
            xj = cx + r.choice([-41, -40, 40, 41])
            zj = r.randint(0, 26)
        else:
            xj = cx + r.choice([-41, -40, 40, 41, r.randint(-39, 39), r.randint(-45, 45), -42, 42])
            zj = r.choice([27, 27, 26, r.randint(0, 30), 46, 47, r.randint(20, 50)])
        k = r.randint(1, 6)
        for i in range(k - 1):
            pts.append((xj + r.randint(-3, 3), line + (-1 if far else 1) * r.randint(1, 30), r.randint(0, 40)))
        pts.append((xj, line, zj))
        x0 = xj + r.choice([0, 0, r.randint(-3, 3)])
        y0 = line + (1 if far else -1) * r.choice([1, 2, r.randint(1, 10), r.randint(1, 60)])
    elif mode < 0.9:
        # A straight approach that already crossed the line a few points ago.
        far = r.random() < 0.5
        line = L if far else 0
        sgn = 1 if far else -1
        xj = cx + r.randint(-60, 60)
        k = r.randint(2, 12)
        cross = r.randint(1, k)
        for i in range(k):
            pts.append((xj + r.randint(-2, 2), line + sgn * (i - cross + 1) * r.randint(1, 6), r.randint(0, 40)))
        x0, y0 = xj, line + sgn * r.randint(1, 30)
    else:
        # The start has the same y as the last point, beyond a goal line or
        # beyond the 80-unit margin.
        x0 = cx + r.randint(-60, 60)
        y0 = r.choice([-depth - r.randint(1, 30), L + depth + r.randint(1, 30), -81 - r.randint(0, 20),
                       L + 81 + r.randint(0, 20), r.randint(-20, -1), L + r.randint(1, 20)])
        k = r.randint(1, 4)
        for i in range(k):
            pts.append((x0 + r.randint(-30, 30), y0, r.randint(0, 30)))
    z0 = r.choice([0, 0, r.randint(0, 40), r.randint(0, 120), 27, 26, 28])
    for i, (px, py, pz) in enumerate(pts):
        rec.put(b + PATH + 16 * i, b''.join(v.to_bytes(4, 'little', signed=True) for v in (px, py, pz, 0)))
    rec.put(b + PATH + 16 * k, b''.join(v.to_bytes(4, 'little', signed=True) for v in (x0, y0, z0, 0)))
    rec.i32(kp, k)
    tx, ty = target_point(r, L, W, cx, x0, y0)
    if (tx, ty) == (x0, y0):
        tx += 1
    n = r.choice([r.randint(1, 40), r.randint(1, 120), r.randint(5, 25)])
    bend = r.choice([0, 0, r.randint(-200, 200)])
    rec.i32(vzp, r.choice([0, 0, -1, r.randint(1, 12), r.randint(-5, 0)]))
    rec.i32(pace, r.randint(0, 50))
    z1 = r.choice([0, 0, r.randint(0, 60), z0])
    dist = r.choice([r.randint(1, 1200), r.randint(1, 100)])
    in_air = r.choice([0, 0, 0, 0, 1])
    kind = r.choice([-1, -1, -1, 0, 0x97, r.randint(0, 300)])
    angle = r.randint(0, 359)
    tag = r.randint(1, 3000)
    return [reseed(rec, r), (0x0094c500, c, [x0, y0, tx, ty, bend, n]),
            (0x0094cbb0, b, [c, z0, z1, n, ox, oy, kp, tag, vzp, bend, dist, in_air, angle, kind, pace])]


def gen_kick(rec, r):
    """Whole kicks through the plotter 0094e980."""
    w, m, b = rec.w, rec.w.match, rec.w.ball
    L, W, depth = pitch(rec, r)
    match_state(rec, r)
    if r.random() < 0.3:
        rec.i8(w.info + 0x1e, r.choice([1, 2, 4, 8, 0x10, 0x20, 0x40, r.randint(0, 127)]))
        calls = [(0x0094c840, b, [m])]
    else:
        calls = []
    cx = rec.mc.i32(b + 0x28) if not calls else w.mc.i32(w.info + 0x10)
    now = rec.mc.i32(m + 0xb0)
    x0, y0 = start_point(r, L, W, cx, depth)
    z0 = r.choice([0, 0, 0, r.randint(0, 30), 26, 27, 28])   # 27: the bar
    keep = -1
    if r.random() < 0.2:
        # an existing path the kick starts part-way along
        start = now - r.randint(0, 10)
        n = r.randint(1, 30)
        rec.i32(b + 4, start)
        rec.i32(b + 8, start + n)
        for i in range(n + 1):
            rec.put(b + PATH + 16 * i, b''.join(v.to_bytes(4, 'little', signed=True) for v in (
                x0 + i, y0 - i, max(0, z0 - i), 7)))
        keep = r.choice([-1, now + r.randint(1, 15), now])
    else:
        rec.put(b + PATH, b''.join(v.to_bytes(4, 'little', signed=True) for v in (x0, y0, z0, 0)))
        rec.i32(b + 4, now)
        rec.i32(b + 8, now)
    if r.random() < 0.2:
        ball_fields(rec, r, b)
    tx, ty = target_point(r, L, W, cx, x0, y0)
    tz = r.choice([0, 0, r.randint(0, 40), r.randint(0, 120)])
    speed = r.choice([r.randint(20, 400), r.randint(1, 60), r.randint(100, 2000)])
    vz = r.choice([0, 0, r.randint(1, 15), r.randint(-10, 0)])
    pace = r.choice([0, 0, r.randint(-60, 60), r.randint(0, 200)])
    kind = r.choice([0x97, r.randint(0, 300), 1, 2])
    once = r.choice([0, 0, 0, 1])
    in_air = r.choice([0, 0, 0, 1])
    height = r.choice([-1, -1, -1, 0, r.randint(0, 30)])
    calls.insert(0, reseed(rec, r))
    calls.append((0x0094e980, b, [tx, ty, tz, speed, vz, pace, kind, once, keep, in_air, height]))
    return calls


GROUPS = {
    'm3-ball-helpers': (WorldBall, gen_helpers, 0.5),
    'm3-ball-curve': (WorldBall, gen_curve, 1.0),
    'm3-ball-state': (WorldBall, gen_state, 1.0),
    'm3-ball-bounce': (WorldBall, gen_bounce, 2.0),
    'm3-ball-kick': (WorldBall, gen_kick, 2.0),
    'm3-ball-post': (WorldBall, gen_post, 2.0),
    'm3-ball-post-far-left': (WorldBall, gen_post_far_left, 1.0),
}
