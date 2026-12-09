"""P3-M3 fixture groups: the M5 batch (the match's outer layer) on cm0304.exe
4.1.5, continuing groups_p3m2.py.

Part 1 closes the verification gaps of P3-M2's ports (outer-mid.js) and of
0095d4a0 (player-upkeep.js): a random logger set on the MATCH (a human
manager's match has one, MATCH::start makes it), the chaser's ball path end
far away or behind his arrival, and a moving ball the squad looks ahead to.
Part 2 adds the new ports (outer-flow.js).

  groups_p3m3.py samples [fn415 ...]          real samples -> fixtures m4-p3m3-real-*
  groups_p3m3.py cover <fn415> [n] [prefix,...]  branch-direction coverage (union of the groups)
"""
import collections
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p2l as L                                # noqa: E402
import groups_p3m1 as M1                              # noqa: E402
import groups_p3m2 as M2                              # noqa: E402

P_ = M1.P_
# 4.1.5 -> 4.1.0 (closure-4.1.5.tsv a410), size, return kind
FNS = {
    0x0095dc60: (0x00951930, 197, None),
    0x008da2f0: (0x008cfbe0, 2243, None),
}
RETURNS = dict(M2.RETURNS)
for _f, (_a, _n, _k) in FNS.items():
    RETURNS[_a] = _k
ALL_FNS = dict(M1.FNS)
ALL_FNS.update(M2.FNS)
ALL_FNS.update(FNS)

# The random logger MATCH::start makes when a manager is human (+0x878 bit 0):
# a T_STEP_ARRAY of ints (vtable 00be8d68, +4 storage, +8 count, +0xc
# capacity) that every logged draw is appended to.
LOG_VT = 0x00be8d68


def F(fn415):
    return ALL_FNS[fn415][0]


def set_logger(rec, r, p=0.5):
    """Puts a logger on the MATCH (with probability p): the world's spare
    buffer (0x400 bytes) as the step array, room for 0xfc entries, a few
    already used."""
    if not P_(r, p):
        return
    w, m = rec.w, rec.w.match
    buf = w.buf
    rec.i32(buf, LOG_VT)
    rec.i32(buf + 4, buf + 0x10)
    rec.i32(buf + 8, r.choice([0, 0, 1, r.randint(0, 40)]))
    rec.i32(buf + 0xc, 0xfc)
    rec.i32(m + 0x427a8, buf)


# -- part 1: P3-M2's ports ----------------------------------------------------------------

def gen_talk_log(fn415):
    base = M2.gen_talk(fn415)

    def gen(rec, r):
        calls = base(rec, r)
        set_logger(rec, r, 0.7)
        return calls
    gen.__name__ = f'gen_talk_log_{fn415:08x}'
    return gen


def gen_chaser_m3(rec, r):
    """008cff50 (P3-M2's gen_chaser) with: a logger now and then; before
    phase 0xcc, the ball's path end (+8) far ahead (0x800000 and up, its
    bounce +0x3ef8 cutting the interception walk short), so a read of the
    end one byte off shows; or the end just ahead with the players facing
    away, so a chaser may arrive after it."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    calls = M2.gen_chaser(rec, r)
    fn, ecx, args = calls[0]
    set_logger(rec, r, 0.3)
    tick = mc.i32(m + 0xb0)
    ball = mc.u32(m + 0x68)
    k = r.random()
    if k < 0.35:
        rec.i16(m + 6, pick([0xcb, 0xca, 0xc9, 0xcb]))
        rec.i32(ball + 8, pick([0x00800000, 0x00ffffff, 0x00c00000 + r.randint(0, 0xffff)]))
        rec.i32(ball + 0x3ef8, tick + pick([2, 3, 5, 10, 20, 40]))
        args = [1]
    elif k < 0.7:
        rec.i16(m + 6, pick([0xcb, 0xca, 0xc9, 0xcb]))
        rec.i32(ball + 8, tick + pick([0, 1, 1, 2, 2, 3, 4, 6]))
        rec.i32(ball + 0x3ef8, pick([-1, -1, tick + pick([1, 2, 3])]))
        for t in rec.w.teams:
            for q in M1.squad(mc, t):
                if P_(r, 0.6):
                    rec.i16(q + 0x42, r.randint(0, 359))
                if P_(r, 0.3):
                    rec.i32(q + 0x34, tick + pick([-1, 0, 1, 3, 10]))
        args = [1]
    return [(fn, ecx, args)]


def gen_squad_upkeep_moving(rec, r):
    """0095d4a0 with the ball moving on its own (no holder, no winner): its
    path entries for tick+7, +8 and +9 put the ball's y on alternate sides of
    a player on the pitch, the path end (+0xc) around tick+8, so the y the
    squad looks to (and with it the players' +0x9ba) depends on which of the
    three ticks is read; the tick is even half the time ((tick+8)|1 reads
    tick+9 then)."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    calls = M2.gen_squad_upkeep_edges(rec, r)
    t = calls[0][1]
    ball = mc.u32(m + 0x68)
    tick = mc.i32(m + 0xb0)
    if P_(r, 0.5) and tick & 1:
        tick += 1
        rec.i32(m + 0xb0, tick)
    rec.i32(m + 0x423f8, 0)
    if P_(r, 0.8):
        rec.i32(m + 0x42408, 0)
    first = mc.i32(ball + 4)
    if not (tick + 9 - 999 <= first <= tick + 7):
        first = tick - r.randint(0, 20)
        rec.i32(ball + 4, first)
    rec.i32(ball + 8, tick + pick([12, 20, 30, 9, 10]))
    rec.i32(ball + 0x3f20, mc.i32(ball + 8) - pick([1, 5, 100]))
    rec.i32(ball + 0xc, tick + pick([8, 9, 9, 10, 20, 7, 6]))
    on = [q for q in M1.squad(mc, t) if mc.u8(q + 0x8a6) == 1] or M1.squad(mc, t)
    py = mc.i32(pick(on) + 0x4c) if on else r.randint(0, 1000)
    d = pick([1, 2, 5, 50, 500, 2000])
    s = pick([1, -1])
    pat = pick([(-s, s, -s), (s, -s, s), (-s, s, s), (s, s, -s), (s, -s, -s)])
    for j, sg in zip((7, 8, 9), pat):
        e = ball + 0x58 + 16 * (tick + j - first)
        rec.i32(e + 4, py + sg * d * pick([1, 1, 2]))
    return calls


# -- part 2: new ports ----------------------------------------------------------------------

def gen_walk_off(rec, r):
    """0095dc60: the MATCH byte +8 set now and then, players on and off the
    pitch, their +0xb20 non-zero, MATCH +0xbc around the arrival ticks, odd
    and negative pitch lengths (the half is rounded toward 0)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    t = M1.team_of(rec, r)
    rec.i8(m + 8, pick([0, 0, 0, 0, 1, 0x80]))
    rec.i8(m + 7, r.randint(0, 255))
    rec.i8(m + 9, r.randint(0, 255))
    M1.shake_pitch(rec, r, t, 0.3)
    tick = mc.i32(m + 0xb0)
    for q in M1.squad(mc, t):
        rec.i8(q + 0xb20, pick([0, 1, 0xff, r.randint(0, 255)]))
        rec.i8(q + 0xb1f, r.randint(0, 255))
        rec.i8(q + 0xb21, r.randint(0, 255))
        if P_(r, 0.3):
            rec.i32(q + 0xb4, mc.i32(q + 0xb8) + pick([0, 100000, 600000, 1000000]))
    rec.i32(m + 0xbc, pick([0, -1, tick, tick + 100, tick + 300, tick + 1000, 0x7fffffff]))
    pitch = mc.u32(m + 0x7c)
    if P_(r, 0.3):
        n = mc.i32(pitch + 8)
        rec.i32(pitch + 8, pick([n + 1, n - 1, -n - 1, 1, -1, 0, 3]))
    rec.p2l2_mask = M1.squad(mc, t)
    return M1.draws(rec, r, (F(0x0095dc60), t, []), 2)


HIST_BYTES, HIST_REC = 0x10680, 0x1c


def zeroed_padding(data):
    """data (whole history records) with the padding bytes (+9..+0xb,
    +0x12..+0x13 of each record) zeroed."""
    b = bytearray(data)
    for o in range(0, len(b) - HIST_REC + 1, HIST_REC):
        b[o + 9:o + 12] = b'\0\0\0'
        b[o + 0x12:o + 0x14] = b'\0\0'
    return bytes(b)


def treat_persons(mc, m):
    out = []
    for t in (mc.u32(m + 0x88), mc.u32(m + 0x8c)):
        out += M1.squad(mc, t)
        if mc.u32(t + 0x448):
            out.append(mc.u32(t + 0x448))
    for o in (0x70, 0x74, 0x78, 0x7c, 0x80, 0x84):
        if mc.u32(m + o):
            out.append(mc.u32(m + o))
    return out


class TreatSnap(M1.EvSnapM5):
    """EvSnapM5 with the history padding of every person zeroed. 008da2f0
    plans paths (the original leaves stack bytes in the padding, which the
    fixtures mask) and then copies whole records forward (008c5f10), so the
    port copies the padding it finds: with zero padding everywhere the
    copies equal what the masked comparison expects."""

    def build(self):
        super().build()
        mc = self.mc
        for q in treat_persons(mc, self.match):
            h = mc.u32(q + 0x14)
            n = HIST_BYTES
            while h and n > 0:
                try:
                    mc.write(h, zeroed_padding(mc.read(h, n)))
                    break
                except Exception:           # a history cut short by the end of the heap
                    n -= 0x1000


def treat_snap(fn415, k, events=True):
    return type(f'TreatSnap_{fn415:08x}_{k}', (TreatSnap,), {'FN': fn415, 'K': k})


def physios(w):
    mc = w.mc
    return [q for q in (mc.u32(t + 0x448) for t in w.teams) if q]


def gen_treat(rec, r):
    """008da2f0: one to three players of either squad down (+0x8a6 = 4),
    handled or not (+0x8a8), of every kind +0x8a7 (and out of range); MATCH
    +0x42798 set or not; for the treatment on the pitch (kind 3) the player
    on, near and off his touchline y (+0x84, 30 either way), across the
    centre band (140 either side), the physio's bench spot (+0x1c / +0x20)
    off either side and the player's end y beyond either end; the physio
    nudge globals 00d8a648 / 00d8a64c now and then; a logger now and then."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    set_logger(rec, r, 0.25)
    rec.i32(m + 0x42798, pick([0, 0, r.choice(w.players)]))
    rec.i32(m + 0x1f8, r.getrandbits(32))
    rec.i32(m + 0x10c, r.getrandbits(16))
    if P_(r, 0.15):
        rec.i32(0x00d8a648, r.randint(-30, 30))
        rec.i32(0x00d8a64c, r.randint(-30, 30))
    cx = mc.i32(mc.u32(m + 0x7c) + 0x10)
    sq = [q for t in w.teams for q in M1.squad(mc, t)]
    down = r.sample(sq, min(len(sq), pick([1, 1, 1, 2, 3])))
    for q in down:
        rec.i8(q + 0x8a6, pick([4, 4, 4, 4, 1, 3, 5]))
        rec.i8(q + 0x8a8, pick([0, 0, 0, 0, 1]))
        kind = pick([0, 1, 2, 3, 3, 3, 4, 5, -1, 0x7f])
        rec.i8(q + 0x8a7, kind)
        if kind == 3 or P_(r, 0.2):
            ln, wd = mc.i32(q + 0x78), mc.i32(q + 0x7c)
            c84 = mc.i32(q + 0x84)
            rec.i32(q + 0x4c, pick([c84 + d for d in (-31, -30, -29, -1, 0, 1, 29, 30, 31)] + [r.randint(0, max(1, ln))]))
            rec.i32(q + 0x48, pick([cx + d for d in (-141, -140, -139, -1, 0, 1, 139, 140, 141)] + [r.randint(0, max(1, wd))]))
            ph = mc.u32(mc.u32(q + 0x6c) + 0x448)
            if ph:
                x = mc.i32(q + 0x48)
                rec.i32(ph + 0x1c, pick([-50, -1, 0, wd, wd + 1, wd + 50, x - 1, x + 1, r.randint(-100, wd + 100)]))
                rec.i32(ph + 0x20, pick([-50, -1, 0, ln, ln + 1, r.randint(-100, ln + 100), mc.i32(q + 0x78) + 20]))
            if P_(r, 0.3):
                rec.i32(q + 0x80, pick([0, 50, 100, 300, r.randint(-100, 500)]))
            if P_(r, 0.2):
                rec.i32(q + 0x84, pick([0, -1, ln, ln + 1]))
    if P_(r, 0.3):
        # one stretcher bearer far off, so either may arrive last
        q = mc.u32(m + pick([0x80, 0x84]))
        h = mc.u32(q + 0x14) if q else 0
        if h:
            fx, fy = pick([(-600, -600), (3000, 3000), (-300, 2000)])
            i = mc.i32(m + 0xb0) - mc.i32(q + 0x24)
            for o, v in ((0x48, fx), (0x4c, fy), (0x38, fx), (0x3c, fy)):
                rec.i32(q + o, v)
            if 0 <= i < HIST_BYTES // HIST_REC:
                rec.i32(h + i * HIST_REC, fx)
                rec.i32(h + i * HIST_REC + 4, fy)
    if P_(r, 0.05):
        rec.i8(pick(w.teams) + 0x528, 0)
    if P_(r, 0.5):
        # the path cost scale (008c6ef0 multiplies the speed by it)
        rec.i32(m + 0xa0f44, pick([3000, 10000, 100000, r.randint(0, 200000)]))
    for q in down:
        if mc.i8(q + 0x8a7) != 3 or not P_(r, 0.6):
            continue
        # kind 3 on its edges: the pitch length odd or even, the player and
        # the physio's bench on the side lines, the physio's distance on the
        # +0x80 + 100 bound, the player at an end
        ln, wd = mc.i32(q + 0x78), mc.i32(q + 0x7c)
        ln = ln + pick([0, 1])
        rec.i32(q + 0x78, ln)
        ph = mc.u32(mc.u32(q + 0x6c) + 0x448)
        k = r.random()
        if k < 0.4:
            rec.i32(q + 0x48, pick([-1, 0, 1, wd - 1, wd, wd + 1]))
            if ph:
                rec.i32(ph + 0x1c, pick([-1, 0, 1, wd - 1, wd, wd + 1]))
        elif k < 0.7 and ph:
            c84 = mc.i32(q + 0x84)
            rec.i32(q + 0x4c, c84 + r.randint(-29, 29))
            x = mc.i32(q + 0x48)
            j = r.random()
            if j < 0.2:
                # a far bench x (2^23 and up: only its top byte is negative
                # one byte off) and a bound of 0 or 1 (+0x80 = -100 / -99)
                rec.i32(ph + 0x1c, pick([0x800000, 0x80000000 - 1, 0x00ff0000]))
            elif j < 0.35:
                rec.i32(q + 0x80, pick([-100, -99]))
                rec.i32(ph + 0x1c, x + pick([1, -1, 0, 2]))
            else:
                bound = mc.i32(q + 0x80) + 100 + pick([-1, 0, 1])
                rec.i32(ph + 0x1c, x + pick([bound, -bound]))
        else:
            # the draw of -100..99 added to y lands on an end or on the
            # physio's bench y when it is at either extreme (boundary draws)
            y = pick([0, ln, 1, ln - 1, ln + 100, ln - 99, 100, -99])
            rec.i32(q + 0x4c, y)
            rec.i32(q + 0x84, y + r.randint(-29, 29))
            if ph:
                rec.i32(ph + 0x20, y + pick([-100, 99, r.randint(-100, 100)]))
    rec.p2l2_mask = list(sq) + physios(w) + [q for q in (mc.u32(m + 0x80), mc.u32(m + 0x84)) if q] + list(w.officials)
    return M1.draws(rec, r, (F(0x008da2f0), m, []), 2)


# -- groups -----------------------------------------------------------------------------------

GROUPS = {}


def _add(name, fn415, gen, weight, every=1, events=False, cap=None, snap=None):
    n = M1.nsamples(fn415)
    ks = list(range(0, n, every))[:cap]
    for k in ks:
        GROUPS[f'm4-p3m3-{name}-s{k}'] = ((snap or M1.snap)(fn415, k, events), gen, weight / max(1, len(ks)))


_add('talkuplog', 0x00963b40, gen_talk_log(0x00963b40), 0.8)
_add('talkdownlog', 0x00963d20, gen_talk_log(0x00963d20), 0.8)
_add('chaser', 0x008cff50, gen_chaser_m3, 1.5)
_add('squadmove', 0x0095d4a0, gen_squad_upkeep_moving, 1.5, every=2)
_add('walkoff', 0x0095dc60, gen_walk_off, 1.0)
_add('treat', 0x008da2f0, gen_treat, 1.5, events=True, snap=treat_snap)


# -- real samples, coverage ---------------------------------------------------------------------

def write_real(fns):
    """Replay the archived M5 samples of fns (4.1.5) in the original; file
    the ones that reproduce as m4-p3m3-real-<fn>-<world>.json (history
    padding of the squad walking off masked for 0095dc60)."""
    import glob
    import json
    import check_samples
    from check_samples import Checker, world
    want = {f'{f:08x}' for f in fns}
    ck = Checker()
    stats = collections.defaultdict(lambda: [0, 0, None])
    out = collections.defaultdict(list)
    docs = []
    for f in sorted(glob.glob(os.path.join(M1.SAMPLES, 'M5', '*.json'))):
        doc = json.load(open(f))
        if any(c['calls'][0]['fn'] in want for c in doc.get('cases', ())):
            docs.append((f, doc))
    docs.sort(key=lambda d: d[1]['world_ref'])
    for f, doc in docs:
        w = world(doc['world_ref'])
        for c in [c for c in doc['cases'] if c['calls'][0]['fn'] in want]:
            fn = c['calls'][0]['fn']
            try:
                why = ck.run(w, c, doc['world_ref'])
            except check_samples.OracleError as e:
                why = str(e)[:100]
            st = stats[fn]
            if why is None:
                st[0] += 1
                c = dict(c)
                c['calls'] = [dict(c['calls'][0], ret=oracle_lib.ret_value(FNS[int(fn, 16)][2], c['eax']))]
                if fn == '008da2f0':
                    pre = PreState(w, c)
                    m = c['calls'][0]['ecx']
                    persons, moved = [], []
                    for t in (pre.u32(m + 0x88), pre.u32(m + 0x8c)):
                        sq = [q for q in (pre.u32(t + 0x4cc + 4 * i) for i in range(pre.u8(t + 0x528))) if q]
                        persons += sq + [pre.u32(t + 0x448)]
                        down = [q for q in sq if pre.u8(q + 0x8a6) == 4 and pre.u8(q + 0x8a8) == 0]
                        moved += down + ([pre.u32(t + 0x448)] if down else [])
                    persons += [pre.u32(m + o) for o in (0x70, 0x74, 0x78, 0x7c, 0x80, 0x84)]
                    moved += [pre.u32(m + o) for o in (0x80, 0x84)]
                    persons = [q for q in persons if q]
                    c['writes'] = list(c['writes'])
                    zero_padding_writes(pre, c, [q for q in moved if q], pre.i32(m + 0xb0), 1200)
                    L.mask_padding(ck.machine(w, doc['world_ref']), c, persons)
                if fn in PADDED_OWN_SQUAD:
                    mc = ck.machine(w, doc['world_ref'])
                    t = c['calls'][0]['ecx']
                    L.mask_padding(mc, c, own_squad(mc, t))
                out[(fn, doc['world_ref'])].append(c)
            else:
                st[1] += 1
                st[2] = st[2] or f'{os.path.basename(f)}: {why}'
    for old in glob.glob(os.path.join(oracle_lib.OUT, 'm4-p3m3-real-*.json')):
        if os.path.basename(old).split('-')[3] in want:
            os.remove(old)
    for (fn, ref), cases in out.items():
        group = f'm4-p3m3-real-{fn}-{os.path.basename(ref)[:-5]}'
        doc = {'format': 2, 'exe': '4.1.5', 'group': group, 'world_ref': f'match-samples/{ref}', 'cases': cases}
        with open(os.path.join(oracle_lib.OUT, group + '.json'), 'w') as fh:
            json.dump(doc, fh, separators=(',', ':'))
    for fn in sorted(want):
        ok, bad, why = stats[fn]
        print(f'{fn}: {ok} reproduce, {bad} do not' + (f' (first: {why})' if why else ''))


PADDED_OWN_SQUAD = {'0095dc60'}


class PreState:
    """Reads of a sample case's memory before its call: the world's heap
    with the case's writes on top."""

    def __init__(self, w, case):
        from machine import HEAP
        self.base, self.heap, self.writes = HEAP, w['heap'], case['writes']

    def read(self, a, n):
        o = a - self.base
        b = bytearray(self.heap[o:o + n])
        b += bytes(n - len(b))
        for wa, hx in self.writes:
            d = bytes.fromhex(hx)
            for k in range(len(d)):
                if a <= wa + k < a + n:
                    b[wa + k - a] = d[k]
        return bytes(b)

    def u32(self, a):
        return int.from_bytes(self.read(a, 4), 'little')

    def i32(self, a):
        return int.from_bytes(self.read(a, 4), 'little', signed=True)

    def u8(self, a):
        return self.read(a, 1)[0]


def zero_padding_writes(pre, case, persons, now, span=1500):
    """Adds to a sample case writes that zero the history padding of each
    person from just before the current tick on (see TreatSnap)."""
    for q in persons:
        h = pre.u32(q + 0x14)
        if not h:
            continue
        # from the current record, and from the first (a person put back on
        # the pitch, 00911410, starts his history again)
        for i0 in sorted({0, max(0, now - pre.i32(q + 0x24) - 2)}):
            i1 = min(HIST_BYTES // HIST_REC, i0 + span)
            if i1 <= i0:
                continue
            a = h + i0 * HIST_REC
            case['writes'].append([a, zeroed_padding(pre.read(a, (i1 - i0) * HIST_REC)).hex()])


def own_squad(mc, t):
    n = mc.u8(t + 0x528)
    return [q for q in (mc.u32(t + 0x4cc + 4 * i) for i in range(n)) if q]


def cover(fn415, n, prefixes):
    """Branch-direction coverage of one function over the groups of M1, M2
    and M3 whose names start with one of prefixes."""
    M1.GROUPS.clear()
    M1.GROUPS.update(M2.GROUPS)
    M1.GROUPS.update(GROUPS)
    M1.FNS.update(ALL_FNS)
    M1.RETURNS.update(RETURNS)
    keep = {g: v for g, v in M1.GROUPS.items() if any(g.startswith(p) for p in prefixes)}
    M1.GROUPS.clear()
    M1.GROUPS.update(keep)
    M1.cover(fn415, n, '')


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['samples']:
        write_real([int(a, 16) for a in argv[1:]] or list(FNS))
    elif argv[:1] == ['cover']:
        n = int(argv[2]) if len(argv) > 2 else 200
        cover(int(argv[1], 16), n, (argv[3] if len(argv) > 3 else 'm4-p3m3-').split(','))
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
