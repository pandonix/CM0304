"""P3-M4 fixture groups: more of the M5 batch (the match's outer layer) on
cm0304.exe 4.1.5, alongside groups_p3m1/2/3.py.

The touchline changes (008e2840 and MATCH::process_tactical_change 008df600
with its helpers). Worlds are the real match states before the archived
calls of 008e2840 (groups_p3m1.SnapM5) with a scratch block added; cases
build change records of every kind there, put them on the MATCH's change
list stamped with the current tick (now and then another one), and vary
the fields the two functions branch on. The error log 00981500 (an invalid
kind, or a substitution of a player already off) is not ported: the
original is stopped there and such inputs are left out.

  groups_p3m4.py samples [fn415 ...]          real samples -> fixtures m4-p3m4-real-*
  groups_p3m4.py cover <fn415> [n] [prefix]   branch-direction coverage of the groups
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p2l as L                                # noqa: E402
import groups_p3m1 as M1                              # noqa: E402
import groups_p1m as P1M                              # noqa: E402
import groups_p3e as E                                # noqa: E402
import groups_p2l4 as L4                              # noqa: E402
from unicorn import UC_HOOK_CODE                      # noqa: E402
from machine import HEAP                              # noqa: E402

P_ = M1.P_
# 4.1.5 -> 4.1.0 (closure-4.1.5.tsv a410), size, return kind
FNS = {
    0x008bc960: (0x008b2df0, 34, None),
    0x008c1350: (0x008b7650, 46, None),
    0x0095e4f0: (0x009521c0, 61, 'u32'),
    0x008bfe80: (0x008b6230, 296, 'u32'),
    0x008df600: (0x008d4df0, 1314, None),
    0x008e2840: (0x008d7280, 1589, None),
    0x0095e630: (0x00952300, 133, None),
    0x0095d900: (0x009515d0, 857, None),
    0x00962920: (0x009565c0, 1885, None),
    0x009498b0: (0x00938f60, 3548, None),
    0x008f7170: (0x008ecab0, 220, None),
}
RETURNS = dict(M1.RETURNS)
RETURNS[P1M.QSORT] = None
for _f, (_a, _n, _k) in FNS.items():
    RETURNS[_a] = _k

VT_LIST = 0x00acee28
VT_PERSON = 0x00c1e984
PEOPLE = 0x00d54ec8
ERROR_LOG = 0x00981500
CHANGES = 0x4276c
# record vtables by kind (unpack.js CHANGE), sizes
KINDS = {2: (0x64, 0x00beb524), 3: (0x20, 0x00beb534), 4: (0x14, 0x00beb544),
         5: (0x84, 0x00beb820), 6: (0x14, 0x00beb554)}
SCRATCH = 0x4000
LEAD = 128


def F(fn415):
    return FNS[fn415][0]


class SnapM4(M1.EvSnapM5):
    """The M5 sample world with the event-table stand-in, a scratch block
    for change records, lists and a people table, and the error log
    stopping the original."""

    def build(self):
        super().build()
        self.scratch = self.mc.alloc(SCRATCH)
        mc = self.mc
        # msvcr71's own qsort for the original's call (0096cb00), as groups_p3e.SnapQsort
        crt = P1M.PE(P1M.MSVCR)
        img = crt.image()
        mc.uc.mem_map(crt.image_base, P1M.align(len(img)))
        mc.uc.mem_write(crt.image_base, bytes(img))
        mc.write(E.SnapQsort.QSORT_IAT, P1M.QSORT.to_bytes(4, 'little'))
        # History padding zeroed: the original fills the padding of records
        # it builds with stack leftovers (masked in the cases, see
        # shake_subs) and 008c5f10 copies whole records, so the port, which
        # leaves padding alone, only matches when there is none to copy.
        people = set(L.persons_of(self)) | set(self.officials)
        for t in self.teams:
            people |= set(M1.squad(mc, t))
        for q in people:
            h = mc.u32(q + 0x14)
            if not HEAP <= h < mc.brk:
                continue
            span = bytearray(mc.read(h, min(L.HIST_BYTES, mc.brk - h)))
            for o in range(0, L.HIST_BYTES, 0x1c):
                for k in L.PADDING:
                    if o + k < len(span):
                        span[o + k] = 0
            mc.write(h, bytes(span))
        # The path code indexes a history by tick - (+0x24) with no lower
        # bound: a path planned from before a person's first record (00961ea0
        # replans from about 40 ticks back) writes records, stack-leftover
        # padding included, into the tail of the buffer below. Worlds whose
        # history starts that close to the tick are moved back LEAD records
        # (the first record repeated) so no case reaches below a buffer.
        for q in sorted(people):
            h, mt = mc.u32(q + 0x14), mc.u32(q + 0x68)
            if not (HEAP <= h < mc.brk and HEAP <= mt < mc.brk):
                continue
            first, last = mc.i32(q + 0x24), mc.i32(q + 0x34)
            d = first - (mc.i32(mt + 0xb0) - LEAD)
            if d <= 0 or last - first + d >= L.HIST_BYTES // 0x1c:
                continue
            body = mc.read(h, L.HIST_BYTES - 0x1c * d)
            mc.write(h + 0x1c * d, body)
            mc.write(h, mc.read(h + 0x1c * d, 0x1c) * d)
            mc.write(q + 0x24, (first - d).to_bytes(4, 'little', signed=True))

        def error_log(uc, addr, size, _):
            mc.fault = '00981500 error log (not ported)'
            uc.emu_stop()
        mc.uc.hook_add(UC_HOOK_CODE, error_log, begin=ERROR_LOG, end=ERROR_LOG)


def snap(fn415, k):
    return type(f'SnapM4_{fn415:08x}_{k}', (SnapM4,), {'FN': fn415, 'K': k})


class Heap:
    """Bump allocation inside the world's scratch block (case writes only)."""

    def __init__(self, rec):
        self.rec, self.at, self.end = rec, rec.w.scratch, rec.w.scratch + SCRATCH

    def take(self, n):
        a = self.at
        self.at += (n + 3) & ~3
        assert self.at <= self.end, 'scratch full'
        return a


def make_list(rec, r, h, l, values):
    """A pointer list at l (vt LIST, storage, i16 count)."""
    rec.i32(l, VT_LIST)
    if values or P_(r, 0.3):
        st = h.take(4 * max(1, len(values)))
        for k, v in enumerate(values):
            rec.i32(st + 4 * k, v)
        rec.i32(l + 4, st)
    else:
        rec.i32(l + 4, 0)
    rec.i16(l + 8, len(values))
    rec.i16(l + 0xa, r.choice([0, 0, r.getrandbits(16)]))


def roles_values(r, pool):
    n = r.choice([0, 0, 1, 2, 3, 5])
    vs = [r.choice(pool) for _ in range(n)]
    if vs and P_(r, 0.4):                   # duplicates exercise the removal
        vs.insert(r.randint(0, len(vs)), r.choice(vs))
    return vs


def make_roles(rec, r, h, at, pool):
    """A TACTIC_ROLES body at `at` (vt, eight lists, +0x64 .. +0x72)."""
    mc = rec.mc
    rec.i32(at, 0x00c423b4)
    for i in range(8):
        make_list(rec, r, h, at + 4 + 0xc * i, roles_values(r, pool))
    rec.put(at + 0x64, bytes(r.getrandbits(8) for _ in range(0xf)))


def ids_pool(rec, w):
    mc = rec.mc
    out = []
    for t in w.teams:
        for p in M1.squad(mc, t):
            o = mc.u32(p + 0x788)
            if o:
                out.append(mc.i32(o + 4))
    return out or [1, 2, 3]


def people_table(rec, r, h, w):
    """PEOPLE+0x34 -> a table: +0x14 added count, +0xc added list, +0 -> main
    list. Entries are the squads' person records (and a stranger); the
    returned dict maps ids to their list position for picking."""
    mc = rec.mc
    persons = []
    for t in w.teams:
        for p in M1.squad(mc, t):
            o = mc.u32(p + 0x788)
            if o and o not in persons:
                persons.append(o)
    stranger = h.take(8)
    rec.i32(stranger, VT_PERSON)
    rec.i32(stranger + 4, r.choice([0, -1, 0x7fffffff, r.getrandbits(31)]))
    persons.append(stranger)
    r.shuffle(persons)
    k = r.choice([0, 0, 1, 2, len(persons) // 2])
    added, main = persons[:k], persons[k:]
    t = h.take(0x18)
    rec.i32(PEOPLE + 0x34, t)
    rec.i32(t + 0x14, len(added))
    make_list(rec, r, h, t + 0xc, added)
    ml = h.take(0xc)
    make_list(rec, r, h, ml, main)
    rec.i32(t, ml)
    return persons


def pick_slot(mc, r, t):
    """A squad index: on the pitch (+0x8a6 1, 4 or 7) or not."""
    sq = M1.squad(mc, t)
    on = [k for k, p in enumerate(sq) if mc.u8(p + 0x8a6) in (1, 4, 7)]
    return on, [k for k in range(len(sq)) if k not in on]


def make_change(rec, r, h, w, kind, side, tick):
    mc, m = rec.mc, w.match
    size, vt = KINDS.get(kind, (0x84, 0x00beb820))
    c = h.take(size)
    rec.put(c, bytes(size))
    rec.i32(c, vt)
    rec.i8(c + 4, kind)
    rec.i32(c + 8, tick)
    rec.i8(c + 0xc, side)
    t = w.teams[side & 1]
    sq = M1.squad(mc, t)
    on, off = pick_slot(mc, r, t)
    g = mc.u32(t + 0x444)
    if kind == 2:
        slot = r.choice([0, 1, 5, 10, 11, 12, 0xff, r.randint(0, 10)])
        rec.i8(c + 0x10, slot)
        # a role record: one of the manager's (so the grid stays valid), bytes varied
        src = g + 0x8f0 + 0x30 + 0x52 * r.randint(0, 10)
        rec.put(c + 0x12, mc.read(src, 0x52))
        for o in r.sample(range(4, 0x34), r.choice([0, 1, 3])):
            rec.i8(c + 0x12 + o, r.getrandbits(8))
        if P_(r, 0.3):
            other = g + 0x8f0 + 0x30 + 0x52 * r.randint(0, 10)
            rec.put(c + 0x12 + 0x34, mc.read(other + 0x34, 6))
    elif kind == 3:
        rec.put(c + 0x10, bytes(r.getrandbits(8) for _ in range(0x10)))
    elif kind == 4:
        out = r.choice(on) if on and P_(r, 0.97) else r.randrange(len(sq))
        inn = r.choice(off) if off and P_(r, 0.9) else r.randrange(len(sq))
        rec.i8(c + 0x10, out)
        rec.i8(c + 0x11, inn)
        if P_(r, 0.15) and out < len(sq):
            rec.i8(sq[out] + 0x8a6, r.choice([4, 7]))
    elif kind == 5:
        pool = ids_pool(rec, w)
        make_roles(rec, r, h, c + 0x10, pool + [0, -1])
        # the captain is an index into the people table (004047b0)
        cap = r.choice([r.randint(0, 50), r.randint(0, 50), r.randint(0, 3), mc.i32(g + 0xd1c), -1,
                        r.getrandbits(31)])
        rec.i32(c + 0x74, cap)
    elif kind == 6:
        rec.i8(c + 0x10, r.choice(on) if on else 0)
    return c


def put_changes(rec, r, h, w, recs):
    mc, m = rec.mc, w.match
    lst = m + CHANGES
    st = h.take(4 * max(1, len(recs)))
    for k, c in enumerate(recs):
        rec.i32(st + 4 * k, c)
    rec.i32(lst + 4, st)
    rec.i16(lst + 8, len(recs))


def shake_subs(rec, r, w):
    """The fields the per-side events read, on and around their thresholds.
    Players moved by the path code get their history padding masked
    (groups_p2l.mask_padding)."""
    mc, m = rec.mc, w.match
    rec.p2l2_mask = L.persons_of(w) + list(w.officials) + [p for t in w.teams for p in M1.squad(mc, t)]
    pick = r.choice
    rec.i8(m + 0x41da8, pick([0, 1, 1, 1]))
    rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) & ~0x461 | pick([0, 0x20, 0x40, 0x60]) | pick([0, 0, 1, 0x400, 0x401]))
    rec.i8(m + 0x3d, pick([0, 0, 0, 1]))
    pitch = mc.u32(m + 0x7c)
    rec.i32(pitch + 0x28, pick([0x270f, 0x2710, 0x2711, 0, 20000]))
    rec.i32(pitch + 0x2c, pick([0x270f, 0x2710, 0x2711, 0, 20000]))
    rec.i32(m + 0x5ee4, pick([-1, 0, mc.i32(m + 0xb0), mc.i32(m + 0xb0) + 50, 0x7fffffff]))
    if P_(r, 0.3):
        rec.i32(m + 0x423f8, pick([0, r.choice(w.players)]))
    if P_(r, 0.3):
        rec.i32(m + 0xac, pick([0, r.randint(0, 3000), r.randint(0, 100000), mc.i32(m + 0xac) * 2]))
    if P_(r, 0.3):
        rec.i32(m + 0x40, pick([0, 600, 599, 601, r.randint(0, 2000), -5]))
    if P_(r, 0.3):
        rec.i32(m + 0xa0dac, pick([0, 6000, 7000, r.randint(0, 100000), -100]))
    for t in w.teams:
        rec.i8(t + 0x26, pick([0, 0, 1]))
        rec.i8(t + 0x27, pick([0, 1, 2]))
        g = mc.u32(t + 0x444)
        rec.i8(g + 0x878, pick([1, 1, 1, 0, 3, 2]))
        for p in M1.squad(mc, t):
            if P_(r, 0.5):
                rec.i32(p + 0xa8c, pick([0x2327, 0x2328, 0x1193, 0x1194, 0, 5000, 10000, r.randint(0, 10000)]))
            if P_(r, 0.3):
                rec.i8(mc.u32(p + 0xc60) + 0x2c, r.getrandbits(8))
            if P_(r, 0.2):
                rec.i32(p + 0x34, mc.i32(p + 0x34) + pick([-30, -1, 1, 30, 100]))
        sq = M1.squad(mc, t)
        if sq and P_(r, 0.25):
            # slot bytes that point at another member, one of them sent off (5)
            rec.i8(r.choice(sq[11:] or sq) + 0x8a6, 5)
            for p in r.sample(sq, min(len(sq), 3)):
                rec.i8(p + 0x830, r.randrange(len(sq)))


def gen_changes(rec, r):
    """008e2840 with 0..5 changes on the list."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    h = Heap(rec)
    shake_subs(rec, r, w)
    tick = mc.i32(m + 0xb0)
    kinds = [4, 4, 4, 4, 2, 3, 5, 6]
    n = r.choice([0, 1, 1, 2, 2, 3, 4, 5])
    recs = []
    used = {0: set(), 1: set()}
    for _ in range(n):
        side = r.choice([0, 1, 0, 1, 0, 1, 2, -1]) if P_(r, 0.1) else r.choice([0, 1])
        kind = r.choice(kinds)
        c = make_change(rec, r, h, w, kind, side, tick if P_(r, 0.85) else tick + r.choice([-1, 1, 100]))
        if kind == 4 and side in (0, 1):
            # one player is not subbed twice in a tick (the error log)
            o, i = mc.u8(c + 0x10), mc.u8(c + 0x11)
            if o in used[side] or i in used[side]:
                rec.i8(c + 4, r.choice([3, 6]))
            used[side] |= {o, i}
        recs.append(c)
    if n and P_(r, 0.1):
        recs.insert(r.randint(0, len(recs)), 0)
    if any(mc.u8(c + 4) == 5 for c in recs if c):
        people_table(rec, r, h, w)
    subs = [c for c in recs if c and mc.u8(c + 4) == 4 and mc.i8(c + 0xc) in (0, 1)]
    if subs and P_(r, 0.25):
        # the slot byte of the player brought on names one with a later history end
        c = r.choice(subs)
        sq = M1.squad(mc, w.teams[mc.i8(c + 0xc)])
        k = r.randrange(len(sq))
        if mc.u8(c + 0x11) < len(sq):
            rec.i8(sq[mc.u8(c + 0x11)] + 0x830, k)
        rec.i32(sq[k] + 0x34, tick + r.choice([200, 500, 5000]))
    if P_(r, 0.2):
        # a tired side (008e2a.. / 008e2c.. 0x2208 chains)
        t = r.choice(w.teams)
        rec.i8(t + 0x26, 0)
        rec.i8(t + 0x27, r.choice([0, 1]))
        rec.i8(m + 0x3d, 0)
        for p in M1.squad(mc, t):
            rec.i32(p + 0xa8c, r.choice([0x2328, 10000]))
    put_changes(rec, r, h, w, recs)
    return M1.draws(rec, r, (F(0x008e2840), m, []), 2)


def gen_process(rec, r):
    """008df600 on one record, the slot bytes and count in the scratch block."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    h = Heap(rec)
    kind = r.choice([2, 3, 4, 4, 4, 5, 5, 6])
    side = r.choice([0, 1])
    c = make_change(rec, r, h, w, kind, side, mc.i32(m + 0xb0))
    if kind == 5:
        people_table(rec, r, h, w)
        t = w.teams[side]
        if P_(r, 0.15):
            rec.i8(t + 0x564, r.choice([0, -1, 1, 2]))
        if P_(r, 0.2):
            rec.i32(t + 0x4cc + 4 * r.randint(0, 3), 0)       # an empty slot in the scan
        g = mc.u32(t + 0x444)
        if P_(r, 0.2):
            rec.i32(g + 0xd1c, mc.i32(c + 0x74))
    out = h.take(0x10)
    rec.put(out, bytes(r.getrandbits(8) for _ in range(0x10)))
    rec.i16(out + 4, r.choice([0, 1, 5, -1]))
    shake_subs(rec, r, w)
    return M1.draws(rec, r, (F(0x008df600), m, [c, out, out + 2, out + 4]), 2)


def gen_leaves(rec, r):
    """The four small helpers on the manager's tactics, roles and squad."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    rec.p2l2_mask = None
    h = Heap(rec)
    t = r.choice(w.teams)
    g = mc.u32(t + 0x444)
    which = r.choice([0x008bc960, 0x008c1350, 0x0095e4f0, 0x008bfe80, 0x008bfe80])
    if which == 0x008bc960:
        src = h.take(0x10)
        rec.put(src, bytes(r.getrandbits(8) for _ in range(0x10)))
        return [(F(which), g + 0x8f0, [src])]
    if which == 0x008c1350:
        src = h.take(0x52)
        rec.put(src, mc.read(g + 0x8f0 + 0x30 + 0x52 * r.randint(0, 10), 0x52))
        for o in r.sample(range(4, 0x34), r.choice([0, 2])):
            rec.i8(src + o, r.getrandbits(8))
        return [(F(which), g + 0x8f0, [r.choice([0, 1, 9, 10, 11, 12, 0x80, 0xff, 0x10a]), src])]
    if which == 0x0095e4f0:
        if P_(r, 0.2):
            rec.i8(t + 0x528, r.choice([0, 1, mc.u8(t + 0x528)]))
        sq = M1.squad(mc, t)
        slot = mc.u8(r.choice(sq) + 0x831) if sq and P_(r, 0.7) else r.getrandbits(8)
        return [(F(which), t, [slot | (r.getrandbits(8) << 8 if P_(r, 0.2) else 0)])]
    pool = ids_pool(rec, w) + [0, -1]
    src = h.take(0x74)
    make_roles(rec, r, h, src, pool)
    dst = g + 0xcb8
    if P_(r, 0.5):
        for i in range(8):
            if P_(r, 0.4):
                make_list(rec, r, h, dst + 4 + 0xc * i, roles_values(r, pool))
    return [(F(which), dst, [src])]


def gen_note(rec, r):
    """0095e630: a note on a team's list +0x61c, the list empty or not."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    t = M1.team_of(rec, r)
    l = t + 0x61c
    if P_(r, 0.4):
        h = Heap(rec)
        n = r.choice([1, 2, 5])
        st = h.take(4 * n)
        for k in range(n):
            rec.i32(st + 4 * k, r.getrandbits(32))
        rec.i32(l + 4, st)
        rec.i16(l + 8, n)
    now = mc.i32(m + 0xb0)
    tick = r.choice([now, now - 1, 0, -1, r.randint(0, 60000), r.getrandbits(32), now + 5000])
    v = r.choice([0, 1, -1, r.getrandbits(32), r.choice(w.players)])
    return [(F(0x0095e630), t, [tick, v, r.getrandbits(8) | (r.getrandbits(24) << 8 if P_(r, 0.3) else 0)])]


def gen_gather(rec, r):
    """0095d900: a team gathers round player q, or round the MATCH point."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    rec.p2l2_mask = L.persons_of(w) + list(w.officials) + [p for t in w.teams for p in M1.squad(mc, t)]
    t = M1.team_of(rec, r)
    sq = M1.squad(mc, t)
    q = pick(sq + [0, 0, r.choice(w.players)])
    rec.i8(m + 8, pick([0, 0, 0, 0, 0, 1]))
    rec.i8(m + 0x6cd, pick([0, 1, 1]))
    now = mc.i32(m + 0xb0)
    if q:
        rec.i8(q + 0x5b, pick([0, 1]))
    for p in sq:
        if P_(r, 0.3):
            rec.i8(p + 0x8a6, pick([0, 1, 1, 2, 8]))
        if P_(r, 0.3):
            rec.i32(p + 0x34, now + pick([-5, -1, 0, 1, 50]))
    if P_(r, 0.4):
        rec.i32(m + 0x6d0, pick([0, -100, 5000, r.randint(-500, 8000)]))
        rec.i32(m + 0x6d4, pick([0, -101, 3001, r.randint(-500, 8000)]))
    if P_(r, 0.03):
        rec.i8(t + 0x528, 0)               # an empty list: the loop is skipped
    return M1.draws(rec, r, (F(0x0095d900), t, [q]), 2)


# -- P3-M6: variants for the mutants P3-M4's groups left alive ---------------------

def gen_chain(rec, r):
    """008e2840 with a long run of substitutions on one side in one tick: two
    players swapped back and forth (the one brought on is on the pitch for
    the next change), so a side's count reaches 12 or 13 and the frame's
    slot arrays are used up to their last byte (side 1: index 23)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    h = Heap(rec)
    shake_subs(rec, r, w)
    tick = mc.i32(m + 0xb0)
    recs = []
    lens = {1: r.choice([12, 13, 13]), 0: r.choice([0, 1, 2, 3, 12, 13])}
    for side in (0, 1):
        t = w.teams[side]
        on, off = pick_slot(mc, r, t)
        if not on or not off or not lens[side]:
            continue
        x, y = r.choice(on), r.choice(off)
        rec.i8(M1.squad(mc, t)[x] + 0x8a6, r.choice([1, 1, 4, 7]))
        for j in range(lens[side]):
            c = make_change(rec, r, h, w, 4, side, tick)
            a, b = (x, y) if j % 2 == 0 else (y, x)
            rec.i8(c + 0x10, a)
            rec.i8(c + 0x11, b)
            recs.append(c)
    put_changes(rec, r, h, w, recs)
    return M1.draws(rec, r, (F(0x008e2840), m, []), 1)


def _minute_clock(mc, m, mb):
    """A clock (+0xac) whose minute byte (008d2500, by the world's scale) is mb."""
    s = __import__('struct').unpack('<d', bytes(mc.read(m + 0xa0f48, 8)))[0]
    return int((mb - 0.5) * 480 / s) if s > 0 else 0


def gen_cond(rec, r):
    """008df600 substitutions with the minute byte on 89/90/91 (the condition
    formula's switch at 90), +0x40 large enough to wrap, and sums that are
    negative multiples of 90 (the division's rounding)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    h = Heap(rec)
    side = r.choice([0, 1])
    c = make_change(rec, r, h, w, 4, side, mc.i32(m + 0xb0))
    out = h.take(0x10)
    rec.put(out, bytes(r.getrandbits(8) for _ in range(0x10)))
    shake_subs(rec, r, w)
    pick = r.choice
    mb = pick([88, 89, 89, 90, 90, 91, 1, 1, 45])
    rec.i32(m + 0xac, _minute_clock(mc, m, mb))
    k = r.random()
    if k < 0.4:
        rec.i32(m + 0x40, pick([0x10000000, 0x7fffffff, 0x0ccccccd, r.getrandbits(32)]))
    elif k < 0.7:
        rec.i32(m + 0x40, 0)
        rec.i32(m + 0xa0dac, -90 * pick([1, 2, 3, r.randint(1, 1000)]))
    else:
        rec.i32(m + 0x40, pick([599, 600, 601, r.randint(0, 2000)]))
    return M1.draws(rec, r, (F(0x008df600), m, [c, out, out + 2, out + 4]), 1)


def people_table2(rec, r, h, w, persons):
    """people_table with the split known: (added, main)."""
    r.shuffle(persons)
    k = r.choice([0, 1, 2, len(persons) // 2, len(persons) - 1])
    added, main = persons[:k], persons[k:]
    t = h.take(0x18)
    rec.i32(PEOPLE + 0x34, t)
    rec.i32(t + 0x14, len(added))
    make_list(rec, r, h, t + 0xc, added)
    ml = h.take(0xc)
    make_list(rec, r, h, ml, main)
    rec.i32(t, ml)
    return added, main


def gen_captain(rec, r):
    """008df600 kind 5: the captain id on the people table's edges (the
    added count, the main count and one below), a stranger record whose id
    equals a squad member's (other bytes after it) or differs from one only
    in the top byte, members with no person (+0x788 0, the byte before it
    set), and a TACTIC_ROLES source with its last byte (+0x73) and the
    destination's list counts (high byte) set."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    h = Heap(rec)
    side = r.choice([0, 1])
    t = w.teams[side]
    g = mc.u32(t + 0x444)
    c = make_change(rec, r, h, w, 5, side, mc.i32(m + 0xb0))
    rec.i8(c + 0x10 + 0x73, r.getrandbits(8))
    for i in range(8):
        if P_(r, 0.3):
            rec.i16(g + 0xcb8 + 4 + 0xc * i + 8, r.choice([0x100, 0x1ff, -1, -0x100, r.getrandbits(16)]))
    persons = []
    for tt in w.teams:
        for p in M1.squad(mc, tt):
            o = mc.u32(p + 0x788)
            if o and o not in persons:
                persons.append(o)
    stranger = h.take(0x10)
    rec.put(stranger, bytes(r.getrandbits(8) for _ in range(0x10)))
    rec.i32(stranger, VT_PERSON)
    mine = [mc.u32(p + 0x788) for p in M1.squad(mc, t) if mc.u32(p + 0x788)]
    twin = r.choice(mine) if mine else None
    if twin and P_(r, 0.8):
        tid = mc.i32(twin + 4)
        rec.i32(stranger + 4, tid if P_(r, 0.6) else tid ^ r.choice([0x01000000, 0x40000000, 0x00010000, 1]))
    else:
        rec.i32(stranger + 4, r.getrandbits(31))
    persons.append(stranger)
    added, main = people_table2(rec, r, h, w, persons)
    pick = r.choice
    if stranger in added and P_(r, 0.6):
        cap = added.index(stranger)
    elif stranger in main and main.index(stranger) >= len(added) and P_(r, 0.6):
        cap = main.index(stranger)
    else:
        na, nm = len(added), len(main)
        cap = pick([na - 1, na, na + 1, nm - 1, nm, nm + 1, nm - 2])
    rec.i32(c + 0x74, cap)
    rec.i32(g + 0xd1c, pick([-1, -2, mc.i32(g + 0xd1c), cap + 1]))
    sq = M1.squad(mc, t)
    for p in r.sample(sq, min(len(sq), pick([0, 1, 3]))):
        rec.i32(p + 0x788, 0)
        rec.i8(p + 0x787, r.randint(1, 255))
    if P_(r, 0.3):
        rec.i8(t + 0x564, pick([1, 2, len(sq)]))
    out = h.take(0x10)
    rec.put(out, bytes(r.getrandbits(8) for _ in range(0x10)))
    return M1.draws(rec, r, (F(0x008df600), m, [c, out, out + 2, out + 4]), 1)


def gen_gather_edge(rec, r):
    """0095d900 with a random logger now and then, pitch sizes (+0x7c,
    +0x78) made even so the clamps' upper bounds (size + 20) are even, and
    targets pushed past them; q's own corner marks on an even width."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    calls = gen_gather(rec, r)
    _, t, args = calls[0]
    q = args[0]
    pick = r.choice
    set_logger_m3(rec, r, 0.5)
    even = P_(r, 0.7)
    for p in M1.squad(mc, t) + ([q] if q else []):
        for o in (0x7c, 0x78):
            v = mc.i32(p + o)
            if even:
                rec.i32(p + o, v + (v & 1))
    if q:
        rec.i8(q + 0x5b, pick([0, 1, 1]))
        x, y = mc.i32(q + 0x7c) + 0x14, mc.i32(q + 0x78) + 0x14
        if P_(r, 0.6):
            rec.i32(q + 0x38, x + pick([0, 1, 5, 50, 150, 210]))
        if P_(r, 0.6):
            rec.i32(q + 0x3c, y + pick([0, 1, 5, 50, 150, 210]))
    elif P_(r, 0.6):
        rec.i8(m + 0x6cd, 1)
        rec.i32(m + 0x6d0, mc.i32(mc.u32(m + 0x7c) + 8) + pick([0, 20, 100, 210]))
        rec.i32(m + 0x6d4, 2 * mc.i32(mc.u32(m + 0x7c) + 0xc) + pick([0, 40, 300]))
    return calls


def gen_note_edge(rec, r):
    """0095e630 with the clock scale at 32 (a minute every 15 ticks), so a
    minute starts on an odd tick and the tick before it is even."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    calls = gen_note(rec, r)
    fn, t, args = calls[0]
    rec.put(m + 0xa0f48, __import__('struct').pack('<d', 32.0))
    k = r.choice([1, 3, 5, 7, 9, 21])
    args = [15 * k - 1 + r.choice([0, 0, 0, 1, -1])] + list(args[1:])
    return [(fn, t, args)]


def set_logger_m3(rec, r, p):
    import groups_p3m3 as M3
    M3.set_logger(rec, r, p)


def set_ball_end(rec, ball, end):
    """Move the ball's path end (+8) to tick end the way a real path would
    look: never before its start (+4), and a longer path repeats its last
    point (the ball at rest) rather than exposing stale entries."""
    mc = rec.mc
    start, old = mc.i32(ball + 4), mc.i32(ball + 8)
    end = max(start, min(end, start + 990))
    old = max(old, start)
    if end > old:
        last = mc.read(ball + 0x58 + 16 * (old - start), 16)
        for k in range(old - start + 1, end - start + 1):
            rec.put(ball + 0x58 + 16 * k, bytes(last))
    rec.i32(ball + 8, end)


def gen_celebrate(rec, r):
    """00962920: the scorer's team celebrates. Varies the replay byte, the
    gather switch (+0x6cd), who celebrates (+0x4241c, +0x42674, +0x42414,
    team +0x534, or none), the scores (each way of the behind / ahead /
    by-2 / by-4 tests and the one-goal margin), the manager's +0x8cc on
    -1/2/3, a final (+0x44 3) with +0x630 / +0x94, q's record +0xe, the
    minutes left on 19/20 and 39/40/41 (MATCH +0xa0), the version on
    0xcb/0xcc/0xcd with members at +0x8f4 0x1df, the members' +0x64 and
    +0xb40 round the reach and their relations with q (type 1 or 2), the
    ball's end and MATCH +0xbc round the 8-tick cap, and a logger."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    rec.p2l2_mask = L.persons_of(w) + list(w.officials) + [p for t in w.teams for p in M1.squad(mc, t)]
    t = M1.team_of(rec, r)
    opp = mc.u32(t + 0x28)
    sq = M1.squad(mc, t)
    on = [p for p in sq if mc.u8(p + 0x8a6) == 1] or sq
    rec.i8(m + 8, pick([0] * 12 + [1]))
    rec.i8(m + 0x6cd, pick([0] * 8 + [1]))
    for o in (0x4241c, 0x42674, 0x42414):
        rec.i32(m + o, pick([0, 0, r.choice(on), r.choice(on), mc.u32(m + o)]))
    rec.i32(t + 0x534, pick([0, r.choice(on), mc.u32(t + 0x534)]))
    # scores: totals are +4 plus +0x4ac (i8)
    a = r.randint(0, 6)
    b = max(0, min(9, a + pick([-5, -4, -3, -2, -1, 0, 1, 2, 3])))
    for team, tot in ((t, a), (opp, b)):
        k = r.randint(0, tot)
        rec.i8(team + 4, k)
        rec.i8(team + 0x4ac, tot - k)
    if P_(r, 0.3):
        rec.i32(m + 0x38, mc.u32(m + 0x38) ^ pick([4, 8, 0xc]))
    g = mc.u32(t + 0x444)
    rec.i32(g + 0x8cc, pick([-2, -1, 0, 1, 2, 3, 4, mc.i32(g + 0x8cc)]))
    rec.i32(m + 0x44, pick([3, 3, 0, 1, 2]))
    rec.i8(t + 0x630, pick([0, 0, 1]))
    rec.i8(m + 0x94, pick([0, 0, 0, 1]))
    now = mc.i32(m + 0xb0)
    s = __import__('struct').unpack('<d', bytes(mc.read(m + 0xa0f48, 8)))[0] or 1.5
    mins = pick([18, 19, 19, 20, 20, 21, 38, 39, 40, 41, 0, 60])
    rec.i32(m + 0xa0, now + int(mins * 480 / s) + pick([-1, 0, 1, 100, -100]))
    rec.i16(m + 6, pick([0xcb, 0xcc, 0xcd, mc.u16(m + 6)]))
    for q in (mc.u32(m + 0x4241c), mc.u32(m + 0x42674), mc.u32(m + 0x42414), mc.u32(t + 0x534)):
        if q:
            rec.i8(mc.u32(q + 0xc60) + 0xe, pick([3, 3, 0, 1, 2]))
    for p in sq:
        if P_(r, 0.3):
            rec.i8(p + 0x8a6, pick([1, 1, 1, 3]))
        if P_(r, 0.15):
            rec.i32(p + 0x8f4, pick([0x1df, 0x1de]))
        if P_(r, 0.5):
            rec.i32(p + 0xb40, pick([0, 5, 25, 50, 100, 125, 126, -10]))
        if P_(r, 0.5):
            rec.i32(p + 0x64, pick([0, 20, 49, 50, 166, 200, 333, 499, 500, 501, 549, 550, 551, 700, 749, 750, 1000]))
    qs = [q for q in (mc.u32(m + 0x4241c), mc.u32(m + 0x42674), mc.u32(m + 0x42414), mc.u32(t + 0x534)) if q]
    if qs and P_(r, 0.5):
        q = qs[0]
        for p in r.sample(sq, min(len(sq), pick([1, 2, 4]))):
            n = mc.i8(p + 0x388)
            if not 0 <= n < 8:
                continue
            e = p + 0x390 + 0x14 * (r.randint(0, n) if n else 0)
            rec.i8(e, pick([1, 2, 1, 2, 3]))
            rec.i8(e + 2, pick([1, 5, -3, 0]))
            rec.i32(e + 4, mc.i32(q + 0xc))
            if not n:
                rec.i8(p + 0x388, 1)
    ball = mc.u32(m + 0x68)
    if P_(r, 0.5):
        set_ball_end(rec, ball, now + pick([-20, -9, -8, -7, 0, 5, 20]))
        rec.i32(m + 0xbc, now + pick([-5, 7, 8, 9, 30, 200, 2000]))
    if P_(r, 0.03):
        rec.i8(t + 0x528, 0)               # no squad: the loop is skipped
        # and the other side kicks off: 00961ea0 for a kicking team with no
        # one to take the kick reads through a null player (P3-M10)
        rec.i32(m + 0x5eb4, opp)
    if P_(r, 0.4):
        # P3-M6: steer into the fetch (behind by one, under 20 minutes left,
        # not a final) with the ball's path near the centre spot (a short kick)
        rec.i8(t + 4, 0)
        rec.i8(t + 0x4ac, a)
        rec.i8(opp + 4, 0)
        rec.i8(opp + 0x4ac, a + 1)
        rec.i32(g + 0x8cc, pick([0, 1, 2, 3]))
        rec.i32(m + 0x44, pick([0, 1, 3]))
        rec.i8(m + 0x94, 1)
        rec.i32(m + 0xa0, now + int(pick([5, 10, 19]) * 480 / s))
        if P_(r, 0.5):
            pitch = mc.u32(m + 0x7c)
            cx, cy = mc.i32(pitch + 0x10), mc.i32(pitch + 0x14)
            rec.i32(ball + 4, now)
            rec.i32(ball + 8, now)
            rec.i32(ball + 0x58, cx + r.randint(-60, 60))
            rec.i32(ball + 0x5c, cy + r.randint(-60, 60))
            rec.i32(ball + 0x60, pick([0, 0, 5, 30, 120]))     # height: the bounce's vertical speed in use
            rec.i32(m + 0xbc, now + pick([-5, 0, 7]))
        if P_(r, 0.5):
            rec.i32(m + 0xbc, pick([0x7fffffff, 0x10000000]))
        if P_(r, 0.5):
            # the word before the MATCH, which the original never reads: a
            # port reading it in place of +0xbc then takes another branch
            rec.i32(m - 0xbc, pick([0x7fffffff, 0x10000000]))
        if P_(r, 0.5):
            # P3-M10: a long kick from a ball off the ground (far from the
            # centre spot, often in or by a goal): the points after the
            # landing tick depend on the vertical speed 0095ac70 is given
            pl, pw = mc.i32(ball + 0x20), mc.i32(ball + 0x24)
            cx = mc.i32(ball + 0x28)
            x = pick([r.randint(0, pw), cx + r.randint(-39, 39), pick([0, pw])])
            y = pick([r.randint(-20, 0), r.randint(pl, pl + 20), r.randint(0, pl)])
            rec.i32(ball + 4, now)
            rec.i32(ball + 8, now)
            rec.i32(ball + 0x58, x)
            rec.i32(ball + 0x5c, y)
            rec.i32(ball + 0x60, pick([r.randint(1, 26), r.randint(1, 26), r.randint(27, 200)]))
            if mc.u16(m + 6) >= 0xd7 and P_(r, 0.6):
                # a slow fetcher (+0x30 high: both paces low, held at 30
                # from version 0xd7), so the kick takes 200 ticks or more
                # and lands late enough for the vertical speed to show
                for q in qs:
                    rec.i32(q + 0x30, pick([60, 100, 150, 300]))
    if P_(r, 0.4):
        # reach exactly 749 (one below the cap): +0xb40 124 in a final with +0x94
        for p in r.sample(sq, min(len(sq), 4)):
            rec.i32(p + 0xb40, pick([124, 874]))
            rec.i32(p + 0x64, pick([748, 749]))
        rec.i32(m + 0x44, 3)
        rec.i8(t + 0x630, 0)
        rec.i8(m + 0x94, pick([0, 1]))
    if qs and P_(r, 0.2):
        # P3-M10: the corner run (ahead by one, no final, the manager's
        # +0x8cc at most 2) with members close to q: their points reach
        # past the touchline plus 50, the bound itself included
        rec.i8(t + 4, 0)
        rec.i8(t + 0x4ac, a + 1)
        rec.i8(opp + 4, 0)
        rec.i8(opp + 0x4ac, a)
        rec.i32(g + 0x8cc, pick([0, 1, 2]))
        rec.i32(m + 0x44, pick([0, 1, 2]))
        for p in sq:
            rec.i32(p + 0x64, pick([20, 30, 40, 60]))
            rec.i32(p + 0xb40, 125)
            v = mc.i32(p + 0x7c)
            rec.i32(p + 0x7c, v + (v & 1))
    if P_(r, 0.5):
        for p in sq:                       # even pitch sizes: the bounds +50 are even
            for o in (0x7c, 0x78):
                v = mc.i32(p + o)
                rec.i32(p + o, v + (v & 1))
    if P_(r, 0.25):
        # a logger (groups_p3m3.set_logger) with room for every draw of the
        # retry loops, so its storage never grows (the harness's heap does
        # not place grown blocks where the original's does)
        import groups_p3m3 as M3
        buf = w.scratch
        rec.i32(buf, M3.LOG_VT)
        rec.i32(buf + 4, buf + 0x10)
        rec.i32(buf + 8, pick([0, 1, r.randint(0, 40)]))
        rec.i32(buf + 0xc, (SCRATCH - 0x10) // 4)
        rec.i32(m + 0x427a8, buf)
        for p in sq:                        # short retry loops (few draws)
            if 250 < mc.i32(p + 0x64) < 748 or mc.i32(p + 0x64) > 749:
                rec.i32(p + 0x64, pick([0, 50, 166, 200]))
    return M1.draws(rec, r, (F(0x00962920), t, []), 2)


GROUPS = {}


def _add(name, gen, weight, every=1):
    n = M1.nsamples(0x008e2840)
    ks = list(range(0, n, every))
    for k in ks:
        GROUPS[f'm4-p3m4-{name}-s{k}'] = (snap(0x008e2840, k), gen, weight / max(1, len(ks)))


_add('changes', gen_changes, 0.8, every=2)
_add('process', gen_process, 0.8, every=4)
_add('leaves', gen_leaves, 1.0, every=5)
for _k in range(M1.nsamples(0x00962920)):
    GROUPS[f'm4-p3m4-gather-s{_k}'] = (snap(0x00962920, _k), gen_gather, 0.4 / max(1, M1.nsamples(0x00962920)))
for _k in range(M1.nsamples(0x0095e630)):
    GROUPS[f'm4-p3m4-note-s{_k}'] = (snap(0x0095e630, _k), gen_note, 0.6 / max(1, M1.nsamples(0x0095e630)))

# P3-M6 variants (fixtures m4-p3m6-*)
for _name, _gen, _w, _every in (('chain', gen_chain, 0.25, 4), ('cond', gen_cond, 0.4, 4), ('captain', gen_captain, 0.5, 4)):
    _ks = list(range(0, M1.nsamples(0x008e2840), _every))
    for _k in _ks:
        GROUPS[f'm4-p3m6-{_name}-s{_k}'] = (snap(0x008e2840, _k), _gen, _w / len(_ks))
for _k in range(M1.nsamples(0x00962920)):
    GROUPS[f'm4-p3m6-gather-s{_k}'] = (snap(0x00962920, _k), gen_gather_edge, 0.4 / max(1, M1.nsamples(0x00962920)))
for _k in range(M1.nsamples(0x00962920)):
    GROUPS[f'm4-p3m6-celebrate-s{_k}'] = (snap(0x00962920, _k), gen_celebrate, 1.0 / max(1, M1.nsamples(0x00962920)))
for _k in range(M1.nsamples(0x0095e630)):
    GROUPS[f'm4-p3m6-note-s{_k}'] = (snap(0x0095e630, _k), gen_note_edge, 0.2 / max(1, M1.nsamples(0x0095e630)))


# -- P3-M10: the restart taker gets ready (009498b0) and 008f7170 ------------------

BRANCH_BITS = 0x400 | 0x800 | 0x1000 | 0x2000 | 0x4000 | 0x8000 | 0x10000 | 0x20000


def taker_logger(rec, r, p_on):
    """A logger on the MATCH (as gen_celebrate's) with room for every draw."""
    if not P_(r, p_on):
        return
    import groups_p3m3 as M3
    w, m = rec.w, rec.w.match
    buf = w.scratch
    rec.i32(buf, M3.LOG_VT)
    rec.i32(buf + 4, buf + 0x10)
    rec.i32(buf + 8, r.choice([0, 1, r.randint(0, 40)]))
    rec.i32(buf + 0xc, (SCRATCH - 0x10) // 4)
    rec.i32(m + 0x427a8, buf)


def gen_taker(rec, r):
    """009498b0: the restart taker gets ready. On the M5 worlds of its real
    calls (the sample's taker, now and then another man on the pitch):
    the restart bits of MATCH +0x6c8 that pick the branch (0x1000, 0x10000,
    0x400, 0x800, 0x2000, 0x4000, 0x8000) and bit 17, the version on
    0xd1 / 0xd2 / 0xd3, the byte argument, the manager's +0x890, the
    closing distance (team +0x570, +0xc68 bits, the manager's +0x884) set
    so the figure 10 - d / 2 sits on 4 / 5 / 6 and on 19 / 20 / 21 against
    20 less a draw below +0xc38 / MATCH +0xa0f48 + 1, the match record's
    +0x19 and +0xb90, MATCH +0xa0d90 round the clamp, +0xc3c, +0xc4c and
    +0xc50 (both headings' wraps and the -60 / 60 clamp), the restart spot
    near the goal centre line, +0x48 either side of +0x80, the team's
    +0x534 / +0x538 against the taker, and a logger."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    rec.p2l2_mask = L.persons_of(w) + list(w.officials) + [q for t in w.teams for q in M1.squad(mc, t)]
    p = w.call['ecx']
    if P_(r, 0.25):
        on = [q for t in w.teams for q in M1.squad(mc, t) if mc.u8(q + 0x8a6) == 1]
        p = pick(on) if on else p
    team = mc.u32(p + 0x6c)
    g = mc.u32(team + 0x444)
    quick = pick([0, 0, 1, 1, 2, 0x100])
    f = mc.u32(m + 0x6c8)
    if P_(r, 0.75):
        f &= ~BRANCH_BITS
        f |= pick([0x1000, 0x10000, 0x400, 0x800, 0x2000, 0x4000, 0x8000, 0, 0])
        if P_(r, 0.3):
            f |= pick([0x400, 0x800, 0x1000, 0x2000, 0x4000, 0x8000])
    if P_(r, 0.5):
        f ^= 0x20000
    if P_(r, 0.2):
        f ^= 1                         # a bit next to the 0x400 test
    rec.i32(m + 0x6c8, f)
    if P_(r, 0.6):
        rec.i16(m + 6, pick([0xd1, 0xd2, 0xd3]))
    if g:
        rec.i8(g + 0x890, pick([0, 0, 1]))
    if P_(r, 0.7):
        rec.i8(team + 0x570, pick([0, 0, 0, 1]))
        c68 = mc.u32(p + 0xc68) & ~0xfc0000
        c68 |= pick([0x800000, 0x800000, 0x40000, 0x80000, 0x100000, 0x200000, 0])
        rec.i32(p + 0xc68, c68)
        if g:
            rec.i32(g + 0x884, pick([-22, -20, -18, 8, 9, 10, 11, 12, 13, 0, 20, 40]))
    if P_(r, 0.5):
        rec.i32(p + 0xc38, pick([0, 0, 5, 12, 40]))
    if g and P_(r, 0.2):
        # a figure below 5 capped by a big draw (above 20 less it): the cap's
        # own test on 5 both ways
        rec.i8(team + 0x570, 0)
        rec.i32(p + 0xc68, mc.u32(p + 0xc68) & ~0xfc0000 | 0x800000)
        rec.i32(g + 0x884, pick([10, 11, 12, 13]))
        rec.i32(p + 0xc38, pick([40, 60]))
    rc = mc.u32(p + 0xc60)
    if rc and P_(r, 0.5):
        rec.i8(rc + 0x19, pick([0, 1]))
    if P_(r, 0.5):
        rec.i32(p + 0xb90, pick([-5, -4, 0, 1, 15]))
    if P_(r, 0.4):
        rec.i32(m + 0xa0d90, pick([0, 1, 3, 100, 300, -1, -3, 600]))
    if P_(r, 0.5):
        rec.i32(p + 0xc3c, pick([0, 1, 2, 5, 14]))
    if P_(r, 0.6):
        c50 = pick([20, 20, 5, 1, r.randint(0, 25)])
        rec.i32(p + 0xc50, c50)
        rec.i32(p + 0xc4c, c50 + pick([-9, -8, -7, -1, 0, 1, 7, 8, 9, r.randint(-20, 20)]))
    cx = mc.i32(p + 0x80)
    if P_(r, 0.6):
        rec.i32(m + 0x6e0, cx + pick([0, 0, 1, -1, 2, -2, 5, -5, r.randint(-300, 300)]))
        rec.i32(m + 0x6e4, pick([r.randint(0, mc.i32(p + 0x78)), 0, mc.i32(p + 0x78), r.randint(-20, 20)]))
    if P_(r, 0.4):
        rec.i32(p + 0x48, cx + pick([-1, 0, 1, r.randint(-300, 300)]))
    if P_(r, 0.3):
        rec.i32(team + 0x538, pick([p, p, 0, mc.u32(team + 0x534)]))
    if P_(r, 0.25):
        # the heading from the spot one degree either side of the goal
        # centre line (359 / 1) with no bend: the wrap test on 359 itself
        side = mc.i32(p + 0x78) if mc.u8(p + 0x5b) else 0
        dx = pick([1, -1, 2, -2, 3, -3])
        rec.i32(m + 0x6e0, cx + dx)
        rec.i32(m + 0x6e4, side + pick([1, -1]) * abs(dx) * pick([55, 57, 60, 70]))
        c50 = pick([20, 5, 1])
        rec.i32(p + 0xc50, c50)
        rec.i32(p + 0xc4c, c50)
    if P_(r, 0.3):
        # the MATCH's kick record filled before (the 0x400 branch clears it)
        for o in range(0x15c, 0x1a0, 4):
            rec.i32(m + o, r.getrandbits(32))
    taker_logger(rec, r, 0.25)
    return M1.draws(rec, r, (F(0x009498b0), p, [quick]), 3)


def gen_face(rec, r):
    """008f7170 with every turn / snap byte: (x, y) near and away from the
    goal centre line (headings near 0 / 360 for the wraps), +0xc4c / +0xc50
    round small and wide differences, the byte arguments 0 / 1 / 2 and a
    value whose low byte is 0."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    rec.p2l2_mask = L.persons_of(w) + list(w.officials) + [q for t in w.teams for q in M1.squad(mc, t)]
    on = [q for t in w.teams for q in M1.squad(mc, t)]
    p = pick(on) if on and P_(r, 0.6) else w.call['ecx']
    cx = mc.i32(p + 0x80)
    x = cx + pick([0, 0, 1, -1, 2, -2, 3, -3, r.randint(-400, 400)])
    y = pick([r.randint(0, mc.i32(p + 0x78)), 0, mc.i32(p + 0x78), r.randint(-50, 1300)])
    c50 = pick([20, 20, 5, 1, r.randint(0, 25)])
    rec.i32(p + 0xc50, c50)
    rec.i32(p + 0xc4c, c50 + pick([-9, -2, -1, 0, 1, 2, 9, r.randint(-20, 20), r.randint(-120, 120)]))
    if P_(r, 0.4):
        rec.i8(p + 0x5b, pick([0, 1]))
    if P_(r, 0.4):
        rec.i32(p + 0x48, x + pick([0, 1, -1, r.randint(-30, 30)]))
        rec.i32(p + 0x4c, y + pick([0, 1, -1, r.randint(-30, 30)]))
    snap_ = pick([0, 1, 1, 2, 0x100])
    turn = pick([0, 1, 1, 3, 0x100])
    return [(F(0x008f7170), p, [x, y, snap_, turn])]


def _function_ranges():
    import bisect
    rows = []
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'closure-4.1.5.tsv')) as fh:
        for line in fh:
            if line.startswith('#') or line.startswith('address'):
                continue
            c = line.rstrip('\n').split('\t')
            if len(c) > 2 and c[2].isdigit():
                rows.append((int(c[0], 16), int(c[2])))
    rows.sort()
    starts = [a for a, _ in rows]

    def owner(eip):
        i = bisect.bisect_right(starts, eip) - 1
        if i >= 0 and eip < rows[i][0] + rows[i][1]:
            return rows[i]
        return None
    return owner


def guard_code_reads_wide(mc):
    """groups_p2l4.guard_code_reads, with every engine function's own
    jump tables allowed: a read of code from inside a function of the
    closure is fine up to 0x1000 bytes past that function's end (the
    taker's callees restart_move, kick_plan and action keep their tables
    there, further than 0x1000 from the jumps)."""
    from unicorn import UC_HOOK_MEM_READ
    from unicorn.x86_const import UC_X86_REG_EIP
    owner = _function_ranges()

    def hook(uc, access, addr, size, value, _):
        eip = uc.reg_read(UC_X86_REG_EIP)
        if abs(addr - eip) <= 0x1000:
            return
        f = owner(eip)
        if f and f[0] <= addr < f[0] + f[1] + 0x1000:
            return
        mc.fault = f'reads code memory {addr:#x} as data from eip {eip:#x}'
        uc.emu_stop()
    mc.uc.hook_add(UC_HOOK_MEM_READ, hook, begin=0x00401000, end=oracle_lib.IMAGE_LO - 1)


class TakerSnap(SnapM4):
    """SnapM4 with the wider code-read guard."""

    def build(self):
        keep = L4.guard_code_reads
        L4.guard_code_reads = guard_code_reads_wide
        try:
            super().build()
        finally:
            L4.guard_code_reads = keep


def taker_snap(k):
    return type(f'TakerSnap_{k}', (TakerSnap,), {'FN': 0x009498b0, 'K': k})


for _k in range(M1.nsamples(0x009498b0)):
    GROUPS[f'm4-p3m10-taker-s{_k}'] = (taker_snap(_k), gen_taker, 1.5 / max(1, M1.nsamples(0x009498b0)))
    GROUPS[f'm4-p3m10-face-s{_k}'] = (snap(0x009498b0, _k), gen_face, 0.6 / max(1, M1.nsamples(0x009498b0)))


PADDED = {'00962920', '009498b0'}


def write_real(fns):
    """Replay the archived M5 samples of fns (4.1.5) in the original; file
    the ones that reproduce as m4-p3m4-real-<fn>-<world>.json."""
    import collections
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
                if fn in PADDED:
                    # history records the path code writes (groups_p2l.mask_padding):
                    # both squads and the officials
                    mc = ck.machine(w, doc['world_ref'])
                    this = c['calls'][0]['ecx']
                    mt = mc.u32(this + (0x68 if fn == '009498b0' else 0x62c))   # a player's or a team's MATCH
                    who = [mc.u32(t + 0x4cc + 4 * j) for t in (mc.u32(mt + 0x88), mc.u32(mt + 0x8c))
                           for j in range(mc.u8(t + 0x528))]
                    who += [q for q in (mc.u32(mt + o) for o in (0x70, 0x74, 0x78)) if q]
                    L.mask_padding(mc, c, [q for q in who if q])
                out[(fn, doc['world_ref'])].append(c)
            else:
                st[1] += 1
                st[2] = st[2] or f'{os.path.basename(f)}: {why}'
    for old in glob.glob(os.path.join(oracle_lib.OUT, 'm4-p3m4-real-*.json')):
        if os.path.basename(old).split('-')[3] in want:
            os.remove(old)
    for (fn, ref), cases in out.items():
        group = f'm4-p3m4-real-{fn}-{os.path.basename(ref)[:-5]}'
        doc = {'format': 2, 'exe': '4.1.5', 'group': group, 'world_ref': f'match-samples/{ref}', 'cases': cases}
        with open(os.path.join(oracle_lib.OUT, group + '.json'), 'w') as fh:
            json.dump(doc, fh, separators=(',', ':'))
    for fn in sorted(want):
        ok, bad, why = stats[fn]
        print(f'{fn}: {ok} reproduce, {bad} do not' + (f' (first: {why})' if why else ''))


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['samples']:
        write_real([int(a, 16) for a in argv[1:]] or [0x008e2840])
    elif argv[:1] == ['cover']:
        n = int(argv[2]) if len(argv) > 2 else 200
        saved = (dict(M1.GROUPS), dict(M1.FNS), dict(M1.RETURNS))
        M1.GROUPS.clear()
        M1.GROUPS.update(GROUPS)
        M1.FNS.update(FNS)
        M1.RETURNS.update(RETURNS)
        M1.cover(int(argv[1], 16), n, argv[3] if len(argv) > 3 else 'm4-p3m4-')
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
