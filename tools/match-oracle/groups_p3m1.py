"""P3-M1 fixture groups: the M5 batch, the match's outer layer (the step
driver around MATCH::simulate), on cm0304.exe 4.1.5.

Worlds are real match states just before an archived M5 call sample
(copy/fixtures/match-samples/M5, SnapM5; EvSnapM5 adds the event-table
stand-in of groups_p2l4). Cases pick a team, player or the MATCH, change the
fields the function branches on, on their thresholds now and then, reseed
the match RANDOM and sometimes put draws on thresholds.

  groups_p3m1.py samples [fn415 ...]          real samples -> fixtures m4-p3m1-real-*
  groups_p3m1.py cover <fn415> [n] [prefix]   branch-direction coverage of the groups

Functions are named by 4.1.0 address (oracle_lib.A maps them to 4.1.5).
"""
import base64
import collections
import glob
import gzip
import json
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p2l as L                                # noqa: E402
import groups_p3e as E                                # noqa: E402
import groups_p2l4 as L4                              # noqa: E402
from machine import HEAP, STACK, STACK_SIZE          # noqa: E402

SAMPLES = L.SAMPLES

# 4.1.5 -> 4.1.0 (closure-4.1.5.tsv a410), size, return kind
FNS = {
    0x0095d850: (0x00951520, 44, 'i32'),
    0x0095d460: (0x00951130, 0x3a, None),
    0x0095d420: (0x009510f0, 0x3a, None),
    0x0095dd30: (0x00951a00, 0x3a, None),
    0x0095e190: (0x00951e60, 99, None),
    0x0095e200: (0x00951ed0, 94, None),
    0x008cd630: (0x008c33b0, 29, 'i32'),
    0x008cd4c0: (0x008c3230, 33, None),
    0x008f90d0: (0x008ee920, 29, 'i32'),
    0x008d0c70: (0x008c6720, 42, 'i32'),
    0x008d17b0: (0x008c7260, 63, None),
    0x008d2210: (0x008c7cc0, 65, 'i32'),
    0x008cd980: (0x008c36f0, 28, 'u8'),
    0x008d2630: (0x008c8090, 20, 'u8'),
    0x008d2610: (0x008c8070, 20, 'u8'),
    0x008cda80: (0x008c37f0, 20, 'u8'),
    0x008cd560: (0x008c32e0, 18, 'i32'),
    0x009663a0: (0x0095a080, 35, 'i32'),
    0x008d2080: (0x008c7b30, 58, 'u8'),
    0x008cdba0: (0x008c3910, 79, None),
    0x008cd7c0: (0x008c3540, 98, 'i32'),
    0x008d17f0: (0x008c72a0, 335, 'i32'),
    0x008d98b0: (0x008cf1a0, 0xa0, None),
    0x008fdc00: (0x008f3450, 166, None),
    0x0095ddb0: (0x00951a80, 64, None),
    0x008d2560: (0x008c7fc0, 172, 'u8'),
    0x0095e3e0: (0x009520b0, 108, None),
    0x008d0b70: (0x008c6620, 254, None),
    0x0090af70: (0x00900410, 4472, None),
    0x0095d4a0: (0x00951170, 0x3a3, None),
}
RETURNS = dict(E.RETURNS)
for _f, (_a, _n, _k) in FNS.items():
    RETURNS[_a] = _k
SQUAD, SQUAD_N = 0x4cc, 0x528
LIST, LIST_N = 0x426a0, 0x42768


def F(fn415):
    return FNS[fn415][0]


def P_(r, q):
    return r.random() < q


# -- worlds ---------------------------------------------------------------------------

def sample_cases(fn415):
    return E.sample_cases(fn415, 'M5')


class SnapM5(E.Snap4d):
    """groups_p3e.Snap4d on the M5 samples."""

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
        self.call = case['calls'][0]
        self.match = m = self.find_match(case)
        self.teams = [mc.u32(m + 0x88), mc.u32(m + 0x8c)]
        self.squads = [squad(mc, t) for t in self.teams]
        self.players = []
        for t in self.teams:
            for j in range(mc.i32(t + 0x568)):
                p = mc.u32(t + 0x534 + 4 * j)
                if p:
                    self.players.append(p)
        if not self.players:
            self.players = [p for s in self.squads for p in s]
        self.managers = [mc.u32(t + 0x444) for t in self.teams]
        self.tactics = [g + 0x8f0 for g in self.managers if g]
        self.officials = [q for q in (mc.u32(m + 0x70), mc.u32(m + 0x74), mc.u32(m + 0x78)) if q]
        self.cells = mc.alloc(0x40)
        self.buf = mc.alloc(0x400)


class EvSnapM5(L4.EventWorld, SnapM5):
    """SnapM5 with the event-table stand-in of groups_p2l4."""


def snap(fn415, k, events=False):
    base = EvSnapM5 if events else SnapM5
    return type(f'{base.__name__}_{fn415:08x}_{k}', (base,), {'FN': fn415, 'K': k})


def squad(mc, t):
    return [mc.u32(t + SQUAD + 4 * j) for j in range(mc.u8(t + SQUAD_N)) if mc.u32(t + SQUAD + 4 * j)]


def persons(w):
    out = []
    for s in w.squads:
        out += [p for p in s if p not in out]
    return out + [q for q in w.officials if q not in out]


def draws(rec, r, call, rounds=2):
    k = r.random()
    if k < 0.6:
        L.reseed(rec, r, L.MATCH_RANDOM)
    else:
        L.scripted_draws(rec, r, L.MATCH_RANDOM, k=24, zero=r.choice([0.2, 0.5, 0.8]))
    if P_(r, 0.5):
        L.boundary_draws(rec, r, call, rounds)
    return [call]


def shake_pitch(rec, r, t, p_on=0.3):
    """Puts some squad members on (1) or off the pitch (+0x8a6); now and
    then the squad is cut short or emptied."""
    mc = rec.mc
    if P_(r, 0.08):
        rec.i8(t + SQUAD_N, r.choice([0, r.randint(0, mc.u8(t + SQUAD_N))]))
    for p in squad(mc, t):
        if P_(r, p_on):
            rec.i8(p + 0x8a6, r.choice([0, 1, 1, 2, 0xff]))


def team_of(rec, r):
    w = rec.w
    if P_(r, 0.5) and w.call['ecx'] in w.teams:
        return w.call['ecx']
    return r.choice(w.teams)


def player_of(rec, r):
    w = rec.w
    if P_(r, 0.4) and w.call['ecx'] in persons(w):
        return w.call['ecx']
    return r.choice(w.players)


# -- squad loops -----------------------------------------------------------------------

def gen_checksum(rec, r):
    mc, t = rec.mc, team_of(rec, r)
    for p in squad(mc, t):
        if P_(r, 0.5):
            rec.i16(p + 0x50, r.getrandbits(16))
        if P_(r, 0.5):
            rec.i32(p + 0x48, r.getrandbits(32))
        if P_(r, 0.5):
            rec.i32(p + 0x4c, r.getrandbits(32))
    if P_(r, 0.2):
        rec.i8(t + SQUAD_N, r.randint(0, mc.u8(t + SQUAD_N)))
    return [(F(0x0095d850), t, [])]


def squad_step(fn415):
    def gen(rec, r):
        mc, m, t = rec.mc, rec.w.match, team_of(rec, r)
        shake_pitch(rec, r, t)
        if fn415 == 0x0095d420 and P_(r, 0.5):
            rec.i32(m + 0x5ebc, r.choice(rec.w.teams + [0]))
        if P_(r, 0.1):
            rec.i8(t + SQUAD_N, r.choice([0, r.randint(0, mc.u8(t + SQUAD_N))]))
        L.reseed(rec, r, L.MATCH_RANDOM)
        return [(F(fn415), t, [])]
    gen.__name__ = f'gen_squad_{fn415:08x}'
    return gen


def gen_scale_bcc(rec, r):
    mc, t = rec.mc, team_of(rec, r)
    shake_pitch(rec, r, t)
    sq = squad(mc, t)
    skip = r.choice(sq + [0, r.choice(rec.w.players)])
    pct = r.choice([0, 1, 2, 5, 6, 7, 11, 12, 100, 0x6a, 0xb1, 0x18d, -1, -2, -6, -7, -100,
                    r.randint(-500, 500), r.randint(0, 0x200)])
    for p in sq:
        if P_(r, 0.3):
            rec.i32(p + 0xbcc, r.choice([0, 1, 100, r.randint(-1000, 100000)]))
    return [(F(0x0095e190), t, [pct, skip])]


def gen_morale(rec, r):
    mc, t = rec.mc, team_of(rec, r)
    shake_pitch(rec, r, t)
    for p in squad(mc, t):
        if P_(r, 0.4):
            rec.i8(p + 0x882, r.choice([0, 2, 4, 6, 1, 8, r.getrandbits(8)]))
        if P_(r, 0.2):
            rec.i8(p + 0xaa4, r.choice([0, 0xff, 0x7f, r.getrandbits(8)]))
    v = r.choice([200, -200, 0, 1, -1, r.randint(-1000, 1000)])
    flag = r.choice([0, 1, 0x100, 0xff, 0x101])
    L.reseed(rec, r, L.MATCH_RANDOM)
    return [(F(0x0095e200), t, [v, flag])]


# -- player and MATCH leaves -----------------------------------------------------------

def gen_wide_forward(rec, r):
    p = player_of(rec, r)
    rec.i16(p + 0x882, r.choice([0x10, 0x20, 0x30, 0x80, 0x800, 0x880, 0x830, 0x10 | 0x800,
                                 0x20 | 0x80, 0x40 | 0x400, 0, r.getrandbits(16)]))
    return [(F(0x008cd630), p, [])]


def gen_pos_now4(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    p = r.choice(persons(w))
    now = mc.i32(m + 0xb0)
    if P_(r, 0.5):
        rec.i32(m + 0xb0, now + r.choice([-30, -5, -1, 1, 2, 5, r.randint(-100, 20)]))
    if P_(r, 0.3):
        rec.i32(p + 0x34, mc.i32(m + 0xb0) + r.choice([-3, -1, 0, 1, 3, 20]))
    c = w.cells
    for k in range(4):
        rec.i32(c + 4 * k, r.getrandbits(32))
    return [(F(0x008cd4c0), p, [c, c + 4, c + 8, c + 12])]


def gen_managed_pace(rec, r):
    mc, p = rec.mc, player_of(rec, r)
    mg = mc.u32(mc.u32(p + 0x6c) + 0x444)
    rec.i8(mg + 0x890, r.choice([0, 1, 0xff, 0x80]))
    return [(F(0x008f90d0), p, [])]


def gen_off_pitch(rec, r):
    mc, m = rec.mc, rec.w.match
    pitch = mc.u32(m + 0x7c)
    W, H = mc.i32(pitch + 0xc), mc.i32(pitch + 8)
    rec.i32(m + 0x6d0, r.choice([-1, 0, 1, W - 1, W, W + 1, r.randint(-50, W + 50), -0x80000000]))
    rec.i32(m + 0x6d4, r.choice([-1, 0, 1, H - 1, H, H + 1, r.randint(-50, H + 50), 0x7fffffff]))
    return [(F(0x008d0c70), m, [])]


def fill_list(rec, r, w):
    mc, m = rec.mc, w.match
    n = r.choice([0, 1, 2, 3, 5, 8, mc.i8(m + LIST_N), 0x80, 0xff])
    rec.i8(m + LIST_N, n)
    pool = persons(w)
    if P_(r, 0.3):
        rec.i32(m + LIST - 4, r.choice(pool + [0]))      # the word before the list
    if n < 0x80:
        for k in range(n):
            if P_(r, 0.6):
                rec.i32(m + LIST + 4 * k, r.choice(pool + [0, 0]))
    return n


def gen_stamp_list(rec, r):
    w, m = rec.w, rec.w.match
    fill_list(rec, r, w)
    if P_(r, 0.3):
        rec.i32(m + 0xb0, r.getrandbits(32))
    return [(F(0x008d17b0), m, [])]


def gen_rand_pct(rec, r):
    m = rec.w.match
    n = r.choice([0x96, 0x64, 1, 2, 0, -1, -3, 0x7fffffff // 50, r.randint(1, 1000), r.randint(-1000, 1000)])
    return draws(rec, r, (F(0x008d2210), m, [n]), 2)


def gen_table_byte(rec, r):
    m = rec.w.match
    a = r.choice([0, 1, 2, 3, 0xff, 0xfe, 0x100, 0x101, r.randint(0, 5)])
    b = r.choice([0x2206, 0, 1, 0x2d7, 0x2d8, 0xffff, 0xfff0, 0x12345, r.randint(0, 0x2400)])
    return [(F(0x008cd980), m, [a, b])]


def gen_queue(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    rec.i8(m + 0x41e24, r.choice([0, 1, 2, 3, 4, 4, 5, 6, 0x80, mc.u8(m + 0x41e24)]))
    kind = r.choice([0x216c, 0x2127, r.getrandbits(32), r.randint(0, 0x3000)])
    q = r.choice(persons(w) + [0])
    fn = r.choice([0x008d2630, 0x008d2610])
    return [(F(fn), m, [kind, q])]


def gen_flag80(rec, r):
    m = rec.w.match
    rec.i32(m + 0x6c8, r.choice([0x80, 0xa0, 0x20, 0, 0x180, 0x7f, 0xff, r.getrandbits(32)]))
    return [(F(0x008cda80), m, [])]


def gen_action_1df(rec, r):
    p = player_of(rec, r)
    rec.i32(p + 0x8f4, r.choice([0x1df, 0x1de, 0x1e0, 0x101df, 0, r.getrandbits(32)]))
    return [(F(0x008cd560), p, [])]


def gen_neg_square(rec, r):
    x = r.choice([0, 1, 4, 5, -4, -5, 9, 10, 11, -10, -11, 46340, 46341, 0x10000, 0x8000, -0x80000000,
                  r.randint(-20, 20), r.getrandbits(32)])
    return [(F(0x009663a0), 0, [x])]


def gen_event_live(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    rec.i8(m + 0x41da8, r.choice([0, 1, 1, 0xff]))
    code = r.choice([0x21c1, 0x21c1, 0x1f40 + r.randint(0, L4.N_EVENTS - 1)])
    a = r.choice([2, 3, 4, 0, 1, 0xff, r.getrandbits(32)])
    v = r.choice([0, 0, 1, -1, r.getrandbits(32)])
    L.reseed(rec, r, L.MATCH_RANDOM)
    return [(F(0x008d2080), m, [code, a, v])]


def gen_drop_string(rec, r):
    mc, b = rec.mc, rec.w.buf
    n = b
    E.string_node(rec, r, n)
    buf2 = r.choice([0, 0, b + 0x300])
    return [(F(0x008cdba0), r.choice([0, rec.w.match]), [0xab53f8, n, buf2])]


def gen_wins_tie(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    t = team_of(rec, r)
    o = mc.u32(t + 0x28)
    rec.i32(m + 0x38, r.choice([0, 4, 8, 0xc, 1, 0x10, mc.u32(m + 0x38)]))
    if P_(r, 0.4):
        rec.i16(m + 6, r.choice([0xd0, 0xd1, mc.u16(m + 6)]))
    for x in (t, o):
        if P_(r, 0.7):
            rec.i8(x + 4, r.randint(0, 3))
            rec.i8(x + 0x4ac, r.randint(0, 3))
    x = r.choice([0, 0, 1, -1, 2, 0x101, 0xff, r.randint(-5, 5)])
    if P_(r, 0.5):
        # level once twice x's low byte is added, or one off it
        xb = ((x & 0xff) ^ 0x80) - 0x80
        g = r.randint(0, 3)
        rec.i8(t + 4, g)
        rec.i8(t + 0x4ac, 0)
        rec.i8(o + 0x4ac, 0)
        rec.i8(o + 4, g + 2 * xb + r.choice([0, 0, 0, 1, -1]))
        for y in (t, o):
            if P_(r, 0.5):
                rec.i8(y + 0x26, r.choice([0, 1]))
                rec.i8(y + 0x27, r.choice([0, 1]))
    return [(F(0x008cd7c0), t, [x])]


# -- 008d17f0 next_step_tick ------------------------------------------------------------

def gen_next_tick(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    tick = mc.i32(m + 0xb0)
    ball = mc.u32(m + 0x68)
    near = lambda: tick + r.choice([-1, 0, 1, 2, 3, 4, 50])
    rec.i32(m + 0x423f8, r.choice([0, 0, 0, r.choice(persons(w))]))
    flag = lambda: r.choice([0, 0, 1, 0x100, 0x1000000])
    rec.i32(m + 0x42408, flag())
    rec.i32(m + 0x1ec, near())
    rec.i32(m + 0x423dc, flag())
    rec.i32(m + 0x423e0, near())
    rec.i32(m + 0x42414, r.choice([0, 0, 0, 1]))
    rec.i32(ball + 8, near() if P_(r, 0.8) else r.choice([-1, 0x80000000]))
    rec.i32(ball + 4, near())
    rec.i32(ball + 0x3ef0, r.choice([0, 0, 0, 1, 0x1000000]))
    L4_len, cx = mc.i32(ball + 0x20), mc.i32(ball + 0x28)
    for ox, oy in ((m + 0x6d0, m + 0x6d4), (ball + 0x30, ball + 0x34)):
        if P_(r, 0.7):
            rec.i32(ox, r.choice([cx - 0xdc, cx - 0xdb, cx + 0xdb, cx + 0xdc, cx, r.randint(0, 2 * cx)]))
            rec.i32(oy, r.choice([0xb3, 0xb4, L4_len - 0xb4, L4_len - 0xb3, L4_len // 2,
                                  r.randint(0, L4_len)]))
    for d in (0, 1):
        if 0 <= tick + d < 0x400:
            rec.i32(m + 0x43194 + 4 * (tick + d), r.choice([0, 0, 1, 0x1000000]))
    return [(F(0x008d17f0), m, [])]


# -- 008d98b0 mark_list ------------------------------------------------------------------

def gen_mark_list(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    fill_list(rec, r, w)
    rec.i16(m + 6, r.choice([0xcf, 0xd0, 0xd1, 0x10, mc.u16(m + 6)]))
    for q in persons(w):
        if P_(r, 0.4):
            rec.i8(q + 0x8a1, r.choice([0, 1, 1]))
        if P_(r, 0.2):
            rec.i8(q + 0x9cd, r.choice([0, 1]))
    f = r.choice([0x200, 0x200, 0x8200, 0x201, 0x203, 0x1, 0x401, 0x0, 0x1200, 0x600, 0x220, 0x240, r.getrandbits(32)])
    rec.i32(m + 0x6c8, f)
    s = r.choice([0, 0, r.choice(persons(w))])
    rec.i32(m + 0x423f8, s)
    if s:
        rec.i32(s + 0x9c4, r.choice([0, 0x40, 0x80, 0xc0, 0xff, 0x7f, 0x100, r.getrandbits(32)]))
    rec.i32(m + 0x5ec4, r.choice([0, 1, 2, 3, 4, 5, 6, 9, 10]))
    rec.i32(m + 0x42424, r.choice([0, 0, 1]))
    return [(F(0x008d98b0), m, [])]


# -- stamina, goals, stops ------------------------------------------------------------------

def stamina_fields(rec, r, p):
    mc, m = rec.mc, rec.w.match
    cap = mc.i16(p + 0x800)
    if P_(r, 0.4):
        cap = r.choice([0, 1, 100, 1000, -1, r.randint(0, 2000)])
        rec.i16(p + 0x800, cap)
    rec.i32(p + 0xb4, r.choice([cap * 100, cap * 100 - 1, cap * 100 + 1, 0, 9999, 10000, -10000, -9999,
                                r.randint(0, 1000000), r.randint(-100000, 1000000)]))


def stamina_args(rec, r):
    mc, m = rec.mc, rec.w.match
    if P_(r, 0.5):
        rec.i32(m + 0xa0f40, r.choice([0, 1, 10, 100, -5, r.randint(-1000, 1000)]))
    return r.choice([0xf, 0xf, 0, 1, -1, -0xf, r.randint(-100, 100)]), r.choice([0, 0, 1, 0x100, 0xff])


def gen_stamina(rec, r):
    p = player_of(rec, r)
    stamina_fields(rec, r, p)
    a, flag = stamina_args(rec, r)
    return [(F(0x008fdc00), p, [a, flag])]


def gen_squad_stamina(rec, r):
    mc, t = rec.mc, team_of(rec, r)
    shake_pitch(rec, r, t)
    for p in squad(mc, t):
        if P_(r, 0.5):
            stamina_fields(rec, r, p)
    a, flag = stamina_args(rec, r)
    return [(F(0x0095ddb0), t, [a, flag])]


def gen_queue_bare(rec, r):
    mc, m = rec.mc, rec.w.match
    rec.i8(m + 0x41e24, r.choice([0, 1, 2, 3, 4, 4, 5, 6, 0x80, 0xff, mc.u8(m + 0x41e24)]))
    return [(F(0x008d2560), m, [r.choice([0x216c, r.getrandbits(32), r.randint(0, 0x3000)])])]


def gen_score_goal(rec, r):
    mc, m = rec.mc, rec.w.match
    t = team_of(rec, r)
    rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) ^ (0x20 if P_(r, 0.5) else 0))
    rec.i8(m + 0x3c, r.choice([0, 1, 2, 2, 3]))
    if P_(r, 0.3):
        rec.i8(t + 0x27, r.choice([0, 1]))
    if P_(r, 0.2):
        rec.i8(t + 0x4ac, r.choice([0xff, 0x7f, r.getrandbits(8)]))
    return [(F(0x0095e3e0), t, [])]


def gen_stop_play(rec, r):
    mc, m = rec.mc, rec.w.match
    tick = mc.i32(m + 0xb0)
    rec.i32(m + 0xa0f3c, tick + r.choice([0x1e1, 0x1e2, 0x1e0, 0, 1, 2, 5, 0x100, -1, -5, 0x10000,
                                          mc.i32(m + 0xa0f3c) - tick]))
    rec.i32(m + 0x6c8, r.choice([mc.u32(m + 0x6c8), mc.u32(m + 0x6c8) ^ 1, r.getrandbits(32)]))
    flags = r.choice([0x400, 0x4000, 0x1000, 0x401, 0x200, 0x10000, 0x1fe01, 0, r.getrandbits(32), r.getrandbits(18)])
    L.reseed(rec, r, L.MATCH_RANDOM)
    return [(F(0x008d0b70), m, [flags])]


# -- 0090af70 player upkeep ---------------------------------------------------------------

PHASES = [0xc9, 0xca, 0xcb, 0xd0, 0xd1, 0xd2, 0xd3, 0xd4, 0xd5, 0xda, 0xdb, 0xdc, 0xe0]


def gen_upkeep(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    p = player_of(rec, r)
    pick = r.choice
    if P_(r, 0.02):
        rec.i32(p + 0x14, 0)
    if P_(r, 0.03):
        rec.i8(m + 4, 0)
    f = mc.u32(m + 0x6c8)
    rec.i32(m + 0x6c8, f | 0x20000 if P_(r, 0.9) else f & ~0x20000)
    if P_(r, 0.2):
        rec.i32(m + 0x42698, pick([p, 0, r.choice(w.players)]))
        rec.i8(m + 0x4268c, pick([0, 1, 2]))
    ph = pick(PHASES + [mc.u16(m + 6)])
    rec.i16(m + 6, ph)
    k = 1 if ph < 0xdb else 100
    tick = mc.i32(m + 0xb0)
    if P_(r, 0.7):
        rec.i32(m + 0xb0, pick([tick - tick % 80, tick - tick % 80 + 80, 0, -80, 80 * r.randint(0, 100)]))
    rec.i16(p + 0x882, pick([0, 1, 2, 8, 0x10, 0x20, 0x30, 0x38, 6, 0x880, 0x830, 0x41, r.getrandbits(16),
                             mc.u16(p + 0x882)]))
    b8 = mc.i32(p + 0xb8)
    if P_(r, 0.3):
        b8 = r.randint(0, 200000)
        rec.i32(p + 0xb8, b8)
    edge = pick([9000, 6000, 0x2134]) * k
    rec.i32(p + 0xb4, b8 + pick([edge - 1, edge, edge + 1, r.randint(0, 12000) * k, r.randint(-50000, 1000000)]))
    c68 = 0
    for bit in (0x400000, 0x800000, 0x200000, 0x80000, 0x40000, 0x10, 8, 4, 1):
        if P_(r, 0.15):
            c68 |= bit
    rec.i32(p + 0xc68, c68 if P_(r, 0.8) else r.getrandbits(32))
    c78 = 0
    for bit in (0x2000000, 0x1000000, 0x800000, 0x400000, 8, 4, 2):
        if P_(r, 0.15):
            c78 |= bit
    if P_(r, 0.3):
        c78 |= r.choice([1, 0x10, 0x20, 0x40, 0x80, 0x1000000 | 1])
    rec.i32(p + 0xc78, c78)
    mg = mc.u32(mc.u32(p + 0x6c) + 0x444)
    rec.i8(mg + 0x878, pick([0, 0, 0, 1, 2, 4, 0x80]))
    rec.i8(mg + 0x890, pick([0, 0, 1]))
    rec.i8(mg + 0x880, pick([0, 0, 1]))
    if P_(r, 0.5):
        rec.i32(mg + 0x8d0, pick([0, 1, -1, 2, -3, 5, r.randint(-10, 10)]))
    rec.i8(p + 0x818, pick([0, 1, -1, 5, -5, 0x7f, 0x80, r.getrandbits(8)]))
    for o in (0xb98, 0xc40, 0xc48):
        if P_(r, 0.4):
            rec.i32(p + o, pick([0, 1, 2, 5, 10, 20, r.randint(0, 40)]))
    rc = mc.u32(p + 0xc60)
    for o in (0xe, 0x14):
        rec.i8(rc + o, pick([0, 0, 1, 2, 3, 4, 5, r.getrandbits(8)]))
    rec.i8(rc + 0xf, pick([0, 0, 1, 2, 5, 6, 7, 10, 0xff]))
    rec.i8(rc + 0x19, pick([0, 0, 1]))
    for o in (0x13, 0x15, 0x18, 0x31, 0x34, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x3b):
        if P_(r, 0.4):
            rec.i8(rc + o, pick([0, 1, 3, 4, 6, 7, 10, 15, 20, r.getrandbits(8)]))
    tc = mc.u32(p + 0xc64)
    if tc and P_(r, 0.4):
        rec.i8(tc + 9, r.randint(0, 6))
    op = mc.u32(p + 0x70)
    if op and P_(r, 0.4):
        rec.i8(mc.u32(op + 0x628) + 9, r.randint(0, 6))
        rec.i8(mc.u32(op + 0x628) + 0x12, r.getrandbits(8))
    for t in w.teams:
        if P_(r, 0.4):
            rec.i8(t + 0x4ac, r.randint(0, 5))
    if P_(r, 0.2):
        # the strong-and-tired combination of the record (counts 2..4)
        rec.i8(rc + 0xe, pick([0, 1, 2]))
        rec.i8(rc + 0x14, pick([2, 1, 2]))
        rec.i8(rc + 0x37, pick([6, 7, 8]))
        rec.i8(rc + 0x34, pick([3, 4, 5]))
        rec.i8(rc + 0x15, pick([5, 6, 7]))
    a8c = pick([1000, 6000, 7000, 8000, 0x251c, 10000, 499, 500, 1499, 1500, 9499, 9500, 10500, 11000, 33000,
                40000, 65000, -500, -1500, r.randint(-2000, 12000), mc.i32(p + 0xa8c)])
    if P_(r, 0.3):
        a8c = pick([7000, 0x2134, 0xfa0, 6000, 3000, 3500, 10000, 0x251c, 8000, 9750]) + pick([-1, 0, 0, 1])
    rec.i32(p + 0xa8c, a8c)
    rec.i8(rc + 0x22, r.getrandbits(8))
    if P_(r, 0.4):
        rec.i32(m + 0xa0dac, a8c + pick([-1, 0, 1, -1000, 1000]))
    for o in (0xaa2, 0xaa3, 0xaa4, 0xaa5, 0xaa6):
        if P_(r, 0.3):
            rec.i8(p + o, pick([0, 1, 2, 3, -1, 5, 0x7f, 0x80]))
    if P_(r, 0.4):
        rec.i32(p + 0xb18, pick([0, 1, 2, 3, 5, 10]))
        rec.i32(p + 0xb1c, pick([0, 0, 1, 2, 3, 5]))
    rec.i32(p + 0x77c, pick([0, 0, -1, -2, -10, -0xf0, 1, mc.i32(p + 0x77c)]))
    arg = pick([0, 196, 550, 554, r.randint(0, 1000), w.call['args'][0] if w.call['fn'] == '0090af70' else 0])
    return draws(rec, r, (F(0x0090af70), p, [arg]), 3)


def gen_squad_upkeep(rec, r):
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    t = team_of(rec, r)
    shake_pitch(rec, r, t, 0.15)
    sq = squad(mc, t)
    if P_(r, 0.15):
        # one or two players left on the pitch
        on = r.sample(sq, min(len(sq), r.choice([1, 2, 2, 3])))
        for q in sq:
            rec.i8(q + 0x8a6, 1 if q in on else 0)
    for q in sq:
        if P_(r, 0.15):
            rec.i32(q + 0x8f4, pick([0x1df, 0x1de, mc.i32(q + 0x8f4)]))
        if P_(r, 0.4):
            rec.i16(q + 0x882, pick([0, 1, 2, 4, 6, 0x104, 0x204, 0x404, 0x106, 0x41, mc.u16(q + 0x882)]))
        if P_(r, 0.5):
            rec.i32(q + 0x4c, pick([r.randint(0, 1000), 0x1c2, 0x1c1, 0x1c3, mc.i32(q + 0x4c)]))
        if P_(r, 0.5):
            rec.i32(q + 0x64, pick([0, 1, 2, r.randint(-5, 30), r.getrandbits(32)]))
        if P_(r, 0.2):
            rec.i8(q + 0x9ba, pick([0, 1]))
    if P_(r, 0.5):
        for k in range(4):
            rec.i32(m + 0x423e8 + 4 * k, pick([0, 0, r.choice(w.players)]))
    ball = mc.u32(m + 0x68)
    tick = mc.i32(m + 0xb0)
    rec.i32(ball + 8, mc.i32(ball + 0x3f20) + pick([-1, 0, 1, 5]))
    rec.i32(ball + 0xc, tick + pick([-1, 0, 1, 7, 8, 9, 30]))
    rec.i32(m + 0x42408, pick([0, 0, r.choice(w.players)]))
    rec.i32(m + 0x423f8, pick([0, r.choice(sq) if sq else 0, r.choice(w.players)]))
    rec.i32(m + 0x5ebc, pick(w.teams))
    return draws(rec, r, (F(0x0095d4a0), t, [pick([0, 1])]), 2)


# -- groups ------------------------------------------------------------------------------

def nsamples(fn415):
    return len(sample_cases(fn415))


GROUPS = {}


def _add(name, fn415, gen, weight, every=1, events=False, cap=None):
    n = nsamples(fn415)
    ks = list(range(0, n, every))[:cap]
    for k in ks:
        GROUPS[f'm4-p3m1-{name}-s{k}'] = (snap(fn415, k, events), gen, weight / max(1, len(ks)))


_add('checksum', 0x0095d850, gen_checksum, 0.6, every=8)
_add('runners', 0x0095d460, squad_step(0x0095d460), 0.8, every=8)
_add('directions', 0x0095d420, squad_step(0x0095d420), 0.6, every=2)
_add('roles', 0x0095dd30, squad_step(0x0095dd30), 0.6, every=2)
_add('scalebcc', 0x0095e190, gen_scale_bcc, 0.8, every=2)
_add('morale', 0x0095e200, gen_morale, 0.8, every=2)
_add('wideforward', 0x008cd630, gen_wide_forward, 0.6, every=3)
_add('posnow4', 0x008cd4c0, gen_pos_now4, 0.6, every=6)
_add('pace', 0x008f90d0, gen_managed_pace, 0.6, every=3)
_add('offpitch', 0x008d0c70, gen_off_pitch, 0.6, every=3)
_add('stamp', 0x008d17b0, gen_stamp_list, 0.6, every=3)
_add('randpct', 0x008d2210, gen_rand_pct, 0.6, every=3)
_add('tablebyte', 0x008cd980, gen_table_byte, 0.6, every=3)
_add('queue', 0x008d2630, gen_queue, 1.4, every=2)
_add('flag80', 0x008cda80, gen_flag80, 0.6, every=3)
_add('act1df', 0x008cd560, gen_action_1df, 0.6, every=2)
_add('negsq', 0x009663a0, gen_neg_square, 0.6, every=4)
_add('eventlive', 0x008d2080, gen_event_live, 0.8, every=2, events=True)
_add('dropstr', 0x008cdba0, gen_drop_string, 0.8, every=3)
_add('winstie', 0x008cd7c0, gen_wins_tie, 0.8, every=2)
_add('nexttick', 0x008d17f0, gen_next_tick, 2.0, every=2)
_add('marklist', 0x008d98b0, gen_mark_list, 1.5, every=2)
_add('stamina', 0x008fdc00, gen_stamina, 0.8, every=2)
_add('squadstamina', 0x0095ddb0, gen_squad_stamina, 0.8, every=2)
_add('queuebare', 0x008d2560, gen_queue_bare, 0.6, every=2)
_add('goal', 0x0095e3e0, gen_score_goal, 0.6, every=2)
_add('stop', 0x008d0b70, gen_stop_play, 1.0, every=2, events=True)
_add('upkeep', 0x0090af70, gen_upkeep, 6.0, every=2)
_add('squadupkeep', 0x0095d4a0, gen_squad_upkeep, 2.0, every=2)


# -- real call samples -> fixtures -----------------------------------------------------

def write_real(fns):
    """Replay the archived M5 samples of fns (4.1.5) in the original; file
    the ones that reproduce as m4-p3m1-real-<fn>-<world>.json."""
    import check_samples
    from check_samples import Checker, world
    want = {f'{f:08x}' for f in fns}
    ck = Checker()
    stats = collections.defaultdict(lambda: [0, 0, None])
    out = collections.defaultdict(list)
    docs = []
    for f in sorted(glob.glob(os.path.join(SAMPLES, 'M5', '*.json'))):
        doc = json.load(open(f))
        if any(c['calls'][0]['fn'] in want for c in doc.get('cases', ())):
            docs.append((f, doc))
    docs.sort(key=lambda d: d[1]['world_ref'])
    for f, doc in docs:
        cases = [c for c in doc['cases'] if c['calls'][0]['fn'] in want]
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
                c = dict(c)
                kind = FNS[int(fn, 16)][2]
                c['calls'] = [dict(c['calls'][0], ret=oracle_lib.ret_value(kind, c['eax']))]
                out[(fn, doc['world_ref'])].append(c)
            else:
                st[1] += 1
                st[2] = st[2] or f'{os.path.basename(f)}: {why}'
    for old in glob.glob(os.path.join(oracle_lib.OUT, 'm4-p3m1-real-*.json')):
        if os.path.basename(old).split('-')[3] in want:
            os.remove(old)
    for (fn, ref), cases in out.items():
        wname = os.path.basename(ref)[:-5]
        group = f'm4-p3m1-real-{fn}-{wname}'
        doc = {'format': 2, 'exe': '4.1.5', 'group': group, 'world_ref': f'match-samples/{ref}', 'cases': cases}
        with open(os.path.join(oracle_lib.OUT, group + '.json'), 'w') as fh:
            json.dump(doc, fh, separators=(',', ':'))
    for fn in sorted(want):
        ok, bad, why = stats[fn]
        print(f'{fn}: {ok} reproduce, {bad} do not' + (f' (first: {why})' if why else ''))


def cover(fn415, n, prefix):
    """Conditional-branch coverage of one function over the groups whose
    name starts with prefix (n cases each), as a union."""
    from unicorn import UC_HOOK_CODE
    from oracle_lib import Recorder, TargetMachine
    size = FNS[fn415][1]
    jumps = L.branches(fn415, size)
    seen = set()
    faults = collections.Counter()
    for group in [g for g in GROUPS if g.startswith(prefix)]:
        world_cls, gen, _ = GROUPS[group]
        mc = TargetMachine()
        r = random.Random(f'1:{group}')
        w = world_cls(mc, r)
        rec = Recorder(w, RETURNS)
        state = {'prev': None}

        def hook(uc, addr, sz, _):
            p = state['prev']
            if p in jumps:
                seen.add((p, addr))
            state['prev'] = addr
        mc.uc.hook_add(UC_HOOK_CODE, hook, begin=fn415, end=fn415 + size)
        for _ in range(n):
            case, err = rec.run(gen(rec, r))
            if case is None:
                faults[err[:60]] += 1
    total = 2 * len(jumps)
    hit = sum(1 for a, (t, ft) in jumps.items() for d in (t, ft) if (a, d) in seen)
    missing = [f'{a:08x}{"T" if d == t else "F"}' for a, (t, ft) in sorted(jumps.items())
               for d in (t, ft) if (a, d) not in seen]
    print(f'{fn415:08x}: branch directions {hit}/{total}, faults {sum(faults.values())}'
          + (f'; not taken: {" ".join(missing)}' if missing else ''))
    for k, v in faults.most_common(3):
        print(f'   fault x{v}: {k}')


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['samples']:
        write_real([int(a, 16) for a in argv[1:]] or list(FNS))
    elif argv[:1] == ['cover']:
        n = int(argv[2]) if len(argv) > 2 else 200
        cover(int(argv[1], 16), n, argv[3] if len(argv) > 3 else 'm4-p3m1-')
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
