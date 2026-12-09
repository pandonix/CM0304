"""P3-F3 fixture groups: the last cases 00912020 (choose_pass, 4.1.0
00906ed0, src/core/pass-choice.js) needs to be fn-verified: version gates
seen at K-1 / K / K+1 with every other term of their condition true, and
cases for mutants the P3-F2 / P3-Q3 / P3-Q4 groups do not kill.

Same snapshot worlds and base fuzz as groups_p3f2.py. A search group
redraws one force of groups_p3q4.py (or its own) until a probe run of the
original reaches a chosen address with a predicate on the registers, the
frame and memory true there; the version word (MATCH+6) is then set to the
value the group is about. Groups that only differ in frame values are
filed as block probes (groups_p3f2's PROBE convention) so the frame is
compared too.

    groups_p3f3.py cover [n] [group,...]          branch-direction coverage (union)
    groups_p3f3.py hits [n] [group,...]           how often each group's search predicate held
"""
import functools
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p3f2 as F2                              # noqa: E402
import groups_p3q2 as Q2                              # noqa: E402
import groups_p3q3 as Q3                              # noqa: E402
import groups_p3q4 as Q4                              # noqa: E402
import groups_p3k1 as K1                              # noqa: E402

PASS415, PASS410 = F2.PASS415, F2.PASS410
RETURNS = F2.RETURNS


class View:
    """What a search predicate sees at its address: registers, the frame
    (offsets from esp, as the function's own [esp + k]) and memory."""

    def __init__(self, uc):
        from unicorn import x86_const as X
        self.uc = uc
        for n in ('eax', 'ebx', 'ecx', 'edx', 'esi', 'edi', 'ebp', 'esp'):
            setattr(self, n, uc.reg_read(getattr(X, 'UC_X86_REG_' + n.upper())) & 0xffffffff)

    def u8(self, a):
        return self.uc.mem_read(a & 0xffffffff, 1)[0]

    def u32(self, a):
        return int.from_bytes(self.uc.mem_read(a & 0xffffffff, 4), 'little')

    def i32(self, a):
        return Q4.s32(self.u32(a))

    def f8(self, o):
        return self.u8(self.esp + o)

    def f32(self, o):
        return self.i32(self.esp + o)

    def s(self, reg):
        return Q4.s32(getattr(self, reg))


@functools.lru_cache(maxsize=None)
def jumps():
    import groups_p2l as L
    return L.branches(PASS415, F2.SIZE)


def probe_dir(rec, call, d):
    """Run the call in the original without recording it and return whether
    it takes the branch direction d ('00918fd2F': the jump at 0x918fd2 not
    taken)."""
    from unicorn import UC_HOOK_CODE
    a = int(d[:-1], 16)
    t, ft = jumps()[a]
    want = t if d[-1] == 'T' else ft
    st = {'prev': None, 'hit': False}

    def hook(uc, x, size, _):
        if st['prev'] == a and x == want:
            st['hit'] = True
        st['prev'] = x
    h = rec.mc.uc.hook_add(UC_HOOK_CODE, hook, begin=PASS415, end=PASS415 + F2.SIZE - 1)
    try:
        Q2.probe(rec, call, lambda mc: None)
    finally:
        rec.mc.uc.hook_del(h)
    return st['hit']


def probe_views(rec, call, addr, pred):
    """Run the call in the original without recording it and return whether
    pred(View) held at some visit of addr (addr a direction such as
    '00918fd2F' instead: whether the call takes it)."""
    from unicorn import UC_HOOK_CODE
    if isinstance(addr, str):
        return probe_dir(rec, call, addr)
    st = {'hit': False}

    def hook(uc, a, size, _):
        if not st['hit']:
            try:
                st['hit'] = bool(pred(View(uc)))
            except Exception:                 # noqa: BLE001 (a bad pointer: not a hit)
                pass
    h = rec.mc.uc.hook_add(UC_HOOK_CODE, hook, begin=addr, end=addr)
    try:
        Q2.probe(rec, call, lambda mc: None)
    finally:
        rec.mc.uc.hook_del(h)
    return st['hit']


def as_probe(rec, call, stop):
    """The call as a block probe of groups_p3f2 stopping at `stop`."""
    F2.install_probe(rec)
    w = rec.w
    rec.put(w.dump + 4, bytes([0xa5]) * 0xfc)
    rec.i32(w.dump, stop)
    fn, p, args = call
    return (fn, p, args[:2] + [F2.PROBE, w.dump])


def gen_hit(forces, addr, pred, vers, tries=20, stop=None, flag=None, draws=None):
    """gen_plain, the receivers fuzzed, then one of `forces` redrawn up to
    `tries` times, with MATCH+6 set to one of `vers` after it, until a probe
    run reaches addr with pred true (the last draw is kept either way).
    With `stop`, the case is a block probe stopping there. `draws` (call
    site -> value) then forces RANDOM draws as groups_p3c3._force_draws."""
    def g(rec, r):
        calls = F2.gen_plain(rec, r)
        fn, p, args = calls[-1]
        if flag is not None:
            calls[-1] = (fn, p, [args[0], flag])
        if not (rec.mc.u32(p + 0x6c) and rec.mc.u32(p + 0x68)):
            return calls
        F2.fuzz_mates(rec, r, p)
        m = rec.w.match
        rec.w.p3f3_call = calls[-1]
        for _ in range(tries):
            r.choice(forces)(rec, r, p)
            if vers:
                rec.i16(m + 6, r.choice(vers))
            call = as_probe(rec, calls[-1], stop) if stop else calls[-1]
            if probe_views(rec, call, addr, pred):
                break
        if stop:
            calls[-1] = as_probe(rec, calls[-1], stop)
        if draws:
            import groups_p3c3 as C3
            C3._force_draws(rec, r, calls, draws)
        return calls
    g.__name__ = f'gen_hit_{addr if isinstance(addr, str) else hex(addr)}'
    return g


def lined(force):
    """force, then the passer's vision (+0xc54) below 10 and some team-mates
    on a line (+0x882 bit 0): the other terms of the 0xdf gates of the
    free-man floors (0x9177d0, 0x917861, 0x917912)."""
    def f(rec, r, p):
        force(rec, r, p)
        mc = rec.mc
        rec.i32(p + 0xc54, r.choice([0, 1, 5, 9, 9, 10, 11]))
        for q in Q3.mates(rec, p):
            if r.random() < 0.6:
                rec.i16(q + 0x882, mc.u16(q + 0x882) | 1)
    f.__name__ = f'lined_{force.__name__}'
    return f


LINED = [lined(f) for f in (Q4.f_corner, Q4.f_cross, Q4.f_forward, Q4.f_run, Q4.f_wideahead, Q4.f_cutback,
                            Q4.f_forward2, Q4.f_through, Q4.f_lift)]


def free_floor(v):
    # 0x9177d0: the other terms true (F+0x78 clear, vision below 10, the
    # receiver on a line, F+0x94 set) and the score below the floor of 100
    return (v.f8(0x78) == 0 and v.i32(v.ebp + 0xc54) < 10 and v.u8(v.esi + 0x882) & 1
            and v.f32(0x94) != 0 and v.s('ebx') < 0x64)


def lift_floor(v):
    # 0x917912: the same terms on the receiver F+0x18, the score below the
    # best (esi = F+0x84) + 100
    return (v.f8(0x78) == 0 and v.i32(v.ebp + 0xc54) < 10 and v.u8(v.u32(v.esp + 0x18) + 0x882) & 1
            and v.f32(0x94) != 0 and v.s('ebx') < v.s('esi') + 0x64)


def narrow(v):
    # the 0xd9 gate of the cross facing width (0x913ecf, 0x914088, 0x91437f,
    # 0x914546): a flagged call (argument 2, [esp + 0xf0]) and the short
    # F+0x9c below 250, so the gate decides the width
    w = v.f32(0x9c) & 0xffff
    w = w - 0x10000 if w & 0x8000 else w
    return v.f8(0xf0) != 0 and w < 0xfa


CORNERS = [Q4.f_corner, Q4.f_corner, Q4.f_cross]
VERS_D9 = [0xd8, 0xd8, 0xd9, 0xda]

def f_c6c(rec, r, p):
    """The ground pass's instruction test (0x9158d4 on, 4.1.5 from 0xdf):
    MATCH+0x6c8 0x8000 (query 008d1c00), receivers flagged in +0x882
    (bits 2 / 4), the manager's +0x878 low bits set and the passer's
    +0xc6c 0x8000 bit (the direction 0x91591b F)."""
    mc, m = rec.mc, rec.w.match
    rec.i16(m + 6, r.choice([0xdf, 0xe0, 0xe1]))
    rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x8000)
    rec.i32(p + 0xc6c, mc.u32(p + 0xc6c) | r.choice([0x8000, 0x8000, 0]))
    t4 = mc.u32(mc.u32(p + 0x6c) + 0x444)
    rec.i8(t4 + 0x878, r.choice([1, 2, 3, 0]))
    for q in Q3.mates(rec, p):
        if r.random() < 0.7:
            rec.i16(q + 0x882, mc.u16(q + 0x882) | r.choice([2, 4, 6]))


def f_cross_b28(rec, r, p):
    """f_corner with the passer not closed down and +0xb28 set (risk limit
    F+0xa0 0 on an unflagged call): risks 1..10 above the limit."""
    Q4.f_corner_low(rec, r, p)
    rec.i8(p + 0xb28, 1)


def post_args(rec, call):
    """(mate, x, y) of the first distance test of a set-piece routine's post
    target (0x916993), or None."""
    from unicorn import UC_HOOK_CODE
    out = []

    def hook(uc, a, size, _):
        if not out:
            v = View(uc)
            out.append((v.ebx, v.i32(v.esp), v.i32(v.esp + 4)))
    h = rec.mc.uc.hook_add(UC_HOOK_CODE, hook, begin=0x916993, end=0x916993)
    try:
        Q2.probe(rec, call, lambda mc: None)
    finally:
        rec.mc.uc.hook_del(h)
    return out[0] if out else None


def f_post(rec, r, p):
    """A set-piece routine to the near or far post (+0xc80 4 / 8 / 0x100 /
    0x200, restart kind 1 / 9): a trial run finds the receiver tested and
    the post spot, and he is put within 0..90 of it (the 60 of 0x91699b)."""
    mc, m = rec.mc, rec.w.match
    rec.i32(m + 0x5ec4, r.choice([1, 9]))
    rec.i32(p + 0x9c4, (mc.u32(p + 0x9c4) & ~0x1c0) | r.choice([0x40, 0x80, 0xc0]))
    rec.i32(p + 0xc80, r.choice([4, 8, 0x100, 0x200, 4 | 0x100, 8 | 0x200]))
    rec.i8(p + 0x9c0, r.choice([0, 0, 1]))
    call = rec.w.__dict__.get('p3f3_call')
    got = post_args(rec, call) if call else None
    if got:
        q, x, y = got
        k = r.choice([0, 20, 40, 55, 60, 65, 90])
        rec.i32(q + 0x48, x + r.randint(-k, k))
        rec.i32(q + 0x4c, y + r.randint(-k, k))


def f_kind1ae(rec, r, p):
    """groups_p3q4's run / end / forward force, then the receivers running
    (+0x54 over 100) towards the attacked goal (+0x58), the team's +0x570
    set, and their state (+0x8f4) one of the kinds 0x9166b2..0x9166f2 test
    (0x1ae mostly: the direction 0x9166dc T)."""
    mc = rec.mc
    r.choice([Q4.f_run, Q3.f_end, Q4.f_forward])(rec, r, p)
    rec.i8(mc.u32(p + 0x6c) + 0x570, 1)
    gx, gy = mc.i32(p + 0x80), Q4.attack_y(mc, p)
    for q in Q3.mates(rec, p):
        if r.random() < 0.7:
            rec.i32(q + 0x54, r.choice([101, 150, 300]))
            rec.i16(q + 0x58, (Q2.heading(mc, q, gx, gy) + r.randint(-40, 40)) % 360)
            rec.i32(q + 0x8f4, r.choice([0x1ae, 0x1ae, 0x1ae, 0x1af, 0x1b0, 0x194]))


def f_loftv(rec, r, p):
    """A pass to the man under 4.1.0's lofted-ball rule (MATCH+6 below 0xd1,
    0x918e94 on): groups_p3q4's loft / corner / forward forces with the
    version set after them."""
    r.choice([Q4.f_loft2, Q4.f_loft_far, Q4.f_corner, Q4.f_forward, Q4.f_forward2])(rec, r, p)
    rec.i16(rec.w.match + 6, r.choice([0xc0, 0xc9, 0xca, 0xd0]))


def scatter(rec, r, p, k):
    """k opponents anywhere in the attacked third, off the ball (risks
    of a few points: someone near a plotted point but not on it)."""
    mc = rec.mc
    team = mc.u32(p + 0x6c)
    W = mc.i32(p + 0x7c)
    opps = [q for q in F2.players(rec.w) if mc.u32(q + 0x6c) != team]
    for q in r.sample(opps, min(k, len(opps))):
        rec.i32(q + 0x48, r.randint(0, W))
        rec.i32(q + 0x4c, Q4.towards(mc, p, r.randint(0, 450)))
        rec.i32(q + 0x64, r.choice([0, 30, 60, 100, 150]))


def f_cross_f12(rec, r, p):
    """groups_p3q4's corner cross with the passer closed down, opponents
    scattered in the attacked third (first cross 0x91418f: a risk 6..10
    over the limit 5 of a flagged call in the box's depth)."""
    Q4.f_corner_f12(rec, r, p)
    scatter(rec, r, p, r.randint(1, 6))


def f_cross_open(rec, r, p):
    """groups_p3q4's corner cross with the passer not closed down and
    opponents scattered in the attacked third (second cross 0x914646: a
    risk over the limit, at most 10)."""
    Q4.f_corner_low(rec, r, p)
    if r.random() < 0.7:
        rec.i8(p + 0xb28, 1)       # the limit F+0xa0 0 on an unflagged call
    scatter(rec, r, p, r.randint(1, 6))


def f_loft_edge(rec, r, p):
    """groups_p3q4's loft force, then the passer 120..260 in from the x = 0
    touch line and the receivers on it, 150..450 ahead: a run into the
    first column of cells stretched by 4 / 3 lands past x = 0 (0x918fd2
    F), under 4.1.0's rule."""
    mc, m = rec.mc, rec.w.match
    Q4.f_loft2(rec, r, p)
    rec.i16(m + 6, r.choice([0xc0, 0xc9, 0xca, 0xd0]))
    px = r.randint(150, 330)
    rec.i32(p + 0x48, px)
    rec.i32(m + 0x6d0, px)
    py = mc.i32(p + 0x4c)
    sgn = 1 if mc.u8(p + 0x5b) else -1
    for q in Q3.mates(rec, p):
        if r.random() < 0.8:
            rec.i32(q + 0x48, r.randint(0, 30))
            rec.i32(q + 0x4c, max(0, min(mc.i32(p + 0x78), py + sgn * r.randint(250, 450))))


# -- mutation survivors (P3-F3 sampled mutation): forces that put the
# original right on the boundary a surviving mutant moves

ALLF = [getattr(Q4, n) for n in dir(Q4) if n.startswith('f_')] + \
       [getattr(Q3, n) for n in dir(Q3) if n.startswith('f_')]


def opp_line(mc, p):
    return mc.i32(mc.u32(p + 0x70) + 0x578)


def f_k_line59(rec, r, p):
    """f_kind1ae, then every receiver 59 / 60 from the opponents' line
    (+0x578: the 0x3c bound at 0x916637), running (+0x54 150) straight at
    the goal in state 0x1ae, so the later tests let him through."""
    f_kind1ae(rec, r, p)
    mc = rec.mc
    y = opp_line(mc, p)
    gx, gy = mc.i32(p + 0x80), Q4.attack_y(mc, p)
    for q in Q3.mates(rec, p):
        rec.i32(q + 0x4c, y + r.choice([-59, 59, -60, 60]))
        rec.i32(q + 0x54, 150)
        rec.i16(q + 0x58, Q2.heading(mc, q, gx, gy) % 360)
        rec.i32(q + 0x8f4, 0x1ae)


def f_k_head59(rec, r, p):
    """f_kind1ae, then receivers turned 59 / 60 off the line to the goal
    (+0x58 against the heading to (+0x80, end)): the 0x3c bound at 0x916670."""
    f_kind1ae(rec, r, p)
    mc = rec.mc
    gx, gy = mc.i32(p + 0x80), Q4.attack_y(mc, p)
    for q in Q3.mates(rec, p):
        if r.random() < 0.7:
            rec.i16(q + 0x58, (Q2.heading(mc, q, gx, gy) + r.choice([-59, 59, -60, 60])) % 360)


def f_k_y150(rec, r, p):
    """f_kind1ae, then the passer on an even y and receivers exactly 150
    short of it (the +0x96 bound at 0x916698)."""
    f_kind1ae(rec, r, p)
    mc = rec.mc
    py = mc.i32(p + 0x4c) & ~1
    rec.i32(p + 0x4c, py)
    sgn = 1 if mc.u8(p + 0x5b) else -1
    for q in Q3.mates(rec, p):
        if r.random() < 0.7:
            rec.i32(q + 0x4c, py - sgn * 150)


KILLS = {
    'k1832': (([f_k_line59], 0x916637, lambda v: v.s('eax') == 59, None), {'tries': 100}),
    'k1838': (([f_k_head59], 0x916670, lambda v: (v.eax & 0xffff) == 59 and v.f32(0x28) < 0x1e, None), {'tries': 100}),
    'k1840': (([f_k_y150], 0x916698, lambda v: v.edx == v.ecx and v.ecx % 2 == 0, None), {'tries': 300}),
    'k1840b': (([f_k_y150], 0x9166ac, lambda v: v.eax == v.edx, None), {'tries': 300}),
}


# == P3-F4: resume probes for the mutants random forces do not settle ===================
# A resume case enters 00912020 at a label with the frame (0x10..0xe7) and
# ebx, esi, edi, eax, ecx taken from the dump (ebp is the player throughout
# the original), skipping everything before it; both sides then run to the
# return, or stop at the first label of dump+4 / dump+8 they reach and hand
# over the whole frame, the label (dump+0xe8) and, by the mask in dump+0xc
# (1 ebx, 2 esi, 4 edi), those registers (dump+0xec..) (pass-choice.js
# RESUME). The frame and registers come from a trial run of a forced case
# reaching the label, then one value is put on the boundary a mutant moves.

RESUME = 0xfffffffe
REGS = ('ebx', 'esi', 'edi', 'eax', 'ecx')


def install_resume(rec):
    from unicorn import UC_HOOK_CODE
    from unicorn import x86_const as X
    w, mc = rec.w, rec.mc
    if getattr(w, 'f4_resume', False):
        return
    w.f4_resume = True
    st = w.__dict__.setdefault('f4_st', {'base': None})
    rd = lambda uc, a: int.from_bytes(uc.mem_read(a, 4), 'little')
    R = {n: getattr(X, 'UC_X86_REG_' + n.upper()) for n in REGS + ('ebp', 'esp', 'eip')}

    def entry(uc, addr, size, _):
        esp = uc.reg_read(R['esp'])
        st['base'] = None
        if rd(uc, esp + 12) != F2.PROBE or rd(uc, esp + 16) != w.dump or rd(uc, w.dump) != RESUME:
            return
        b = esp - F2.FRAME
        for k, n in enumerate(('edi', 'esi', 'ebp', 'ebx')):
            uc.mem_write(b + 4 * k, uc.reg_read(R[n]).to_bytes(4, 'little'))
        uc.mem_write(b + 0x10, bytes(uc.mem_read(w.dump + 0x10, 0xd8)))
        uc.reg_write(R['ebp'], uc.reg_read(R['ecx']))
        for k, n in enumerate(REGS):
            uc.reg_write(R[n], rd(uc, w.dump + 0xec + 4 * k))
        st['base'] = b
        uc.reg_write(R['esp'], b)
        uc.reg_write(R['eip'], rd(uc, w.dump + 0xe8))
    mc.uc.hook_add(UC_HOOK_CODE, entry, begin=PASS415, end=PASS415)


def install_stop(rec, label):
    from unicorn import UC_HOOK_CODE
    from unicorn import x86_const as X
    w, mc = rec.w, rec.mc
    have = w.__dict__.setdefault('f4_stops', set())
    if label in have:
        return
    have.add(label)
    st = w.__dict__.setdefault('f4_st', {'base': None})
    rd = lambda uc, a: int.from_bytes(uc.mem_read(a, 4), 'little')

    def code(uc, addr, size, _):
        d = w.dump
        b = st['base']
        if b is None or rd(uc, d) != RESUME or addr not in (rd(uc, d + 4), rd(uc, d + 8)):
            return
        # (0x913bbc is entered with offsideLine's argument already pushed:
        # the frame is still at b)
        mask = rd(uc, d + 0xc)
        uc.mem_write(d + 0x10, bytes(uc.mem_read(b + 0x10, 0xd8)))
        uc.mem_write(d + 0xe8, addr.to_bytes(4, 'little'))
        for k, reg in enumerate((X.UC_X86_REG_EBX, X.UC_X86_REG_ESI, X.UC_X86_REG_EDI)):
            if mask & (1 << k):
                uc.mem_write(d + 0xec + 4 * k, uc.reg_read(reg).to_bytes(4, 'little'))
        rec.dirty.add(d >> 12)
        rec.dirty.add((d + 0xff) >> 12)
        st['base'] = None
        uc.reg_write(X.UC_X86_REG_ESP, b + F2.FRAME)
        uc.reg_write(X.UC_X86_REG_EIP, F2.RET8)
        uc.reg_write(X.UC_X86_REG_EAX, 0)
    mc.uc.hook_add(UC_HOOK_CODE, code, begin=label, end=label)


def plain_hooks(mc):
    """The resume / stop hooks on a bare machine (no Recorder: readcheck.py
    replays the cases), keyed on the call's own arguments."""
    from unicorn import UC_HOOK_CODE
    from unicorn import x86_const as X
    if getattr(mc, 'f4_plain', False):
        return
    mc.f4_plain = True
    st = {'base': None, 'dump': None}
    rd = lambda uc, a: int.from_bytes(uc.mem_read(a, 4), 'little')
    R = {n: getattr(X, 'UC_X86_REG_' + n.upper()) for n in REGS + ('ebp', 'esp', 'eip')}

    def entry(uc, addr, size, _):
        esp = uc.reg_read(R['esp'])
        st['base'] = None
        d = rd(uc, esp + 16)
        if rd(uc, esp + 12) != F2.PROBE or rd(uc, d) != RESUME:
            return
        b = esp - F2.FRAME
        for k, n in enumerate(('edi', 'esi', 'ebp', 'ebx')):
            uc.mem_write(b + 4 * k, uc.reg_read(R[n]).to_bytes(4, 'little'))
        uc.mem_write(b + 0x10, bytes(uc.mem_read(d + 0x10, 0xd8)))
        uc.reg_write(R['ebp'], uc.reg_read(R['ecx']))
        for k, n in enumerate(REGS):
            uc.reg_write(R[n], rd(uc, d + 0xec + 4 * k))
        st['base'], st['dump'] = b, d
        uc.reg_write(R['esp'], b)
        uc.reg_write(R['eip'], rd(uc, d + 0xe8))

    def code(uc, addr, size, _):
        b, d = st['base'], st['dump']
        if b is None or addr not in (rd(uc, d + 4), rd(uc, d + 8)) or addr == 0:
            return
        mask = rd(uc, d + 0xc)
        uc.mem_write(d + 0x10, bytes(uc.mem_read(b + 0x10, 0xd8)))
        uc.mem_write(d + 0xe8, addr.to_bytes(4, 'little'))
        for k, reg in enumerate((X.UC_X86_REG_EBX, X.UC_X86_REG_ESI, X.UC_X86_REG_EDI)):
            if mask & (1 << k):
                uc.mem_write(d + 0xec + 4 * k, uc.reg_read(reg).to_bytes(4, 'little'))
        st['base'] = None
        uc.reg_write(X.UC_X86_REG_ESP, b + F2.FRAME)
        uc.reg_write(X.UC_X86_REG_EIP, F2.RET8)
        uc.reg_write(X.UC_X86_REG_EAX, 0)
    mc.uc.hook_add(UC_HOOK_CODE, entry, begin=PASS415, end=PASS415)
    mc.uc.hook_add(UC_HOOK_CODE, code, begin=PASS415, end=PASS415 + F2.SIZE - 1)


class Cap:
    """What a trial run saw at the first visit of a label: the registers
    (View names) and the frame bytes 0..0xe7 (fr: offsets as [esp + k])."""

    def __init__(self, v):
        self.regs = {n: getattr(v, n) for n in REGS}
        self.fr = bytearray(v.uc.mem_read(v.esp, F2.FRAME))
        # the receiver list the function builds at the player's +0xa30
        # before its loop (0x91544b walks it): a resume past the build
        # puts it back
        self.slots = bytes(v.uc.mem_read(v.ebp + 0xa30, 0x60))

    def i32(self, o, v=None):
        if v is None:
            return Q4.s32(int.from_bytes(self.fr[o:o + 4], 'little'))
        self.fr[o:o + 4] = (v & 0xffffffff).to_bytes(4, 'little')

    def u8(self, o, v=None):
        if v is None:
            return self.fr[o]
        self.fr[o] = v & 0xff

    def i16(self, o, v=None):
        if v is None:
            x = int.from_bytes(self.fr[o:o + 2], 'little')
            return x - 0x10000 if x & 0x8000 else x
        self.fr[o:o + 2] = (v & 0xffff).to_bytes(2, 'little')

    def reg(self, n, v=None):
        if v is None:
            return Q4.s32(self.regs[n])
        self.regs[n] = v & 0xffffffff


def capture(rec, call, label, pred=None, nth=None):
    """Run the call in the original (nothing recorded) and give a Cap at
    the first visit of label where pred(View) holds (the nth visit with nth)."""
    from unicorn import UC_HOOK_CODE
    st = {'cap': None, 'k': 0}

    def hook(uc, a, size, _):
        if st['cap'] is not None:
            return
        v = View(uc)
        try:
            ok = pred is None or pred(v)
        except Exception:                 # noqa: BLE001
            ok = False
        if ok:
            st['k'] += 1
            if nth is None or st['k'] == nth:
                st['cap'] = Cap(v)
    h = rec.mc.uc.hook_add(UC_HOOK_CODE, hook, begin=label, end=label)
    try:
        Q2.probe(rec, call, lambda mc: None)
    finally:
        rec.mc.uc.hook_del(h)
    return st['cap']


def resume_call(rec, call, label, cap, stops=(), mask=0):
    """The call as a resume probe entering label from cap."""
    install_resume(rec)
    for s in stops:
        install_stop(rec, s)
    w = rec.w
    fn, p, args = call
    rec.put(w.dump + 0x10, bytes(cap.fr[0x10:0xe8]))
    rec.i32(w.dump, RESUME)
    stops = list(stops) + [0, 0]
    rec.i32(w.dump + 4, stops[0])
    rec.i32(w.dump + 8, stops[1])
    rec.i32(w.dump + 0xc, mask)
    rec.i32(w.dump + 0xe8, label)
    for k, n in enumerate(REGS):
        rec.i32(w.dump + 0xec + 4 * k, cap.regs[n])
    return (fn, p, list(args[:2]) + [F2.PROBE, w.dump])


def gen_resume(label, forces, setup, tries=30, pred=None, stops=(), mask=0, flag=None, nth=None, check=None, src=None):
    """gen_plain with the receivers fuzzed, then one of forces redrawn until
    the original reaches label (pred true there); the case then resumes at
    label from what the trial saw, after setup(rec, r, p, cap) has put
    memory / frame / registers where it wants them (False: try again).
    With check (addr, pred), the resumed case must also reach addr with
    pred true (or take the direction addr) in the original, else it is
    tried again. After `tries` the last plain case is kept. With src, the
    trial looks at label src instead (one with the same live registers)."""
    def g(rec, r):
        calls = F2.gen_plain(rec, r)
        fn, p, args = calls[-1]
        if flag is not None:
            calls[-1] = (fn, p, [args[0], flag])
        if not (rec.mc.u32(p + 0x6c) and rec.mc.u32(p + 0x68)):
            return calls
        F2.fuzz_mates(rec, r, p)
        for _ in range(tries):
            r.choice(forces)(rec, r, p)
            cap = capture(rec, calls[-1], src or label, pred, nth)
            rec.w.f4_call = (calls[-1], label, stops, mask)
            if cap is None or setup(rec, r, p, cap) is False:
                continue
            call = resume_call(rec, calls[-1], label, cap, stops, mask)
            if check is None or probe_views(rec, call, *check):
                return calls[:-1] + [call]
        return calls
    g.__name__ = f'gen_resume_{label:x}'
    return g


def resumed_at(rec, cap, addr, pred=None):
    """In a setup: what the case resumed from cap (as it stands) sees at
    addr in the original (a Cap, or None if it does not get there)."""
    call, label, stops, mask = rec.w.f4_call
    return capture(rec, resume_call(rec, call, label, cap, stops, mask), addr, pred)


RESUMES = {}
EXTRA = {}

# The P3-F3 sampled mutants left open, one resume group each (pass-choice.js
# lines as of P3-F4): the frame / registers / memory a trial saw at the
# label, with the one value the mutant moves put on its boundary. `check`
# keeps only cases whose original run gets to the mutated test with that
# value.

def far_in(mc, q, d=180):
    """A y just inside the far-end box depth d of q's team (out at d - 1)."""
    return mc.i32(q + 0x78) - (d - 1) if K1.own_end(mc, q) else d - 1


ENDS = (0x919ea2, 0x919eda)


def s_b610(rec, r, p, c):
    # the drop under no line of sight: (F+0x44 - pressure) = -1, vision 0,
    # +0x818 41..90: v = -2000 / 1020..2000 = -1, which the original
    # floors at 0
    mc = rec.mc
    x = r.randint(1, 60)
    rec.i8(p + 0x9bb, 1)
    rec.i32(p + 0x8b0, x)
    c.i32(0x44, x - 1)
    rec.i32(p + 0xc54, 0)
    rec.i8(p + 0x818, r.randint(41, 90))
    c.i32(0x20, r.randint(200, 9000))


def s_b614(rec, r, p, c):
    # the cubed receiver figure over max(edi, 1) = 5001 exactly (the cube
    # taken mod 2^32 as both sides do), under the 5000 cap
    c.u8(0x60, 1)
    rec.i8(p + 0x9c0, 0)
    c.i32(0xc4, r.randint(-59, 50))
    c.reg('edi', 1)
    c.u8(0x27, 0)
    rec.i32(c.i32(0x18) + 0x348, 1268006809)


def s_a635(rec, r, p, c):
    # the risk branch on F+0x81: a risky ball (F+0x6c 5..9) that the
    # earlier branches let through (F+0x12 set, kind not 0x75, the team's
    # +0x890 on with the passer's +0x9c0 clear, F+0x13 clear, F+0x94 set)
    mc = rec.mc
    c.i32(0x6c, r.randint(5, 9))
    if c.i32(0x34) == 0x75:
        c.i32(0x34, 0x67)
    c.u8(0x12, 1)
    rec.i8(mc.u32(mc.u32(p + 0x6c) + 0x444) + 0x890, 1)
    rec.i8(p + 0x9c0, 0)
    c.u8(0x13, 0)
    c.i32(0x94, r.randint(1, 9))
    c.u8(0x81, 1)


def s_b628(rec, r, p, c):
    # the late-ball test 0x904df0 on the receiver F+0x18 just inside the
    # far box's depth (the mutant's 179 has him out): a risky ball on the
    # path to it (F+0x6c 5..9, F+0x12 clear, the team's +0x890 clear,
    # +0x9c4 0x40, F+0x94 set)
    mc = rec.mc
    q = c.i32(0x18) & 0xffffffff
    c.i32(0x6c, r.randint(5, 9))
    if c.i32(0x34) == 0x75:
        c.i32(0x34, 0x67)
    c.u8(0x12, 0)
    rec.i8(mc.u32(mc.u32(p + 0x6c) + 0x444) + 0x890, 0)
    rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) | 0x40)
    if mc.u16(rec.w.match + 6) < 0xd4:
        rec.i16(rec.w.match + 6, 0xe0)
    c.i32(0x94, r.randint(1, 9))
    rec.i32(q + 0x4c, far_in(mc, q))
    rec.i32(q + 0x48, mc.i32(q + 0x80) + r.randint(-150, 150))


RESUMES['r9199d9-b610'] = (0x9199d9, ALLF, s_b610, {'stops': ENDS, 'check': (0x919a25, lambda v: v.eax == 0xffffffff)})


RESUMES['r9199d9-b614'] = (0x9199d9, ALLF, s_b614, {'stops': ENDS, 'check': (0x919ad5, lambda v: v.eax == 5001)})


RESUMES['r9199d9-a635'] = (0x9199d9, ALLF, s_a635, {'stops': ENDS, 'check': (0x919e4a, lambda v: True)})


RESUMES['r9199d9-b628'] = (0x9199d9, ALLF, s_b628, {'stops': ENDS, 'check': (0x919d4f, lambda v: True)})


def s_b570(rec, r, p, c):
    # the risk flags when the +0xba8 draw is 0 (+0xba8 = -1: a draw below
    # 1): F+0x20 on the team-+0x890 limit 2500
    mc = rec.mc
    rec.i32(p + 0xba8, -1)
    rec.i8(mc.u32(mc.u32(p + 0x6c) + 0x444) + 0x890, 1)
    c.i32(0x20, 2500)


def s_a573(rec, r, p, c):
    # the other side of the draw: F+0x20 on the 7500 limit (team +0x890,
    # F+0x12, +0xb28 clear)
    mc = rec.mc
    rec.i32(p + 0xba8, r.randint(50, 500))
    rec.i8(mc.u32(mc.u32(p + 0x6c) + 0x444) + 0x890, 0)
    rec.i8(p + 0xb28, 0)
    c.u8(0x12, 0)
    c.i32(0x20, 7500)


def pace_for(e, want=199):
    for x in range(100, 300):
        if x + (4 * e + 15) * x // 100 == want:
            return x
    return None


def s_b575(rec, r, p, c):
    # the paced-up ball after a risk: F+0x58 put on the low clamp lo =
    # +0x8b0 + F+0x28 + 200 (F+0x30 far below, F+0x60 clear, F+0x44 short)
    # so that F+0x58 + (4 * risk + 15) * F+0x58 / 100 is 199; a trial run
    # gives the risk
    c.u8(0x60, 0)
    c.i32(0x30, -2000)
    c.i32(0x44, r.randint(20, 80))
    c.i32(0x28, 0)
    rec.i32(p + 0x8b0, -40)
    t = resumed_at(rec, c, 0x9193aa)
    if t is None:
        return False
    x = pace_for(t.reg('esi'))
    if x is None or x < 2 * c.i32(0x44):
        return False
    rec.i32(p + 0x8b0, x - 200)


def s_a583(rec, r, p, c):
    # the set-piece target (esi) just inside the far box's depth
    mc = rec.mc
    q = c.regs['esi']
    rec.i32(q + 0x4c, far_in(mc, q))
    rec.i32(q + 0x48, mc.i32(q + 0x80) + r.randint(-150, 150))


def s_a590(rec, r, p, c):
    # the restart to a man on a line (+0x882 bit 0) with F+0x94 set: the
    # length F+0x44 on the 200 bound
    mc = rec.mc
    q = c.regs['esi']
    rec.i16(q + 0x882, mc.u16(q + 0x882) | 1)
    c.i32(0x94, r.randint(1, 9))
    c.i32(0x44, 200)


S919033 = (0x919854, 0x917aa9)


RESUMES['r919033-b570'] = (0x919033, ALLF, s_b570, {'stops': S919033, 'check': (0x919302, lambda v: v.ecx == 2500 and v.eax == 2500)})


RESUMES['r919033-a573'] = (0x919033, ALLF, s_a573, {'stops': S919033, 'check': (0x91936f, lambda v: v.edx == 7500 and v.eax == 7500)})


RESUMES['r919033-b575'] = (0x919033, ALLF, s_b575, {'stops': S919033, 'check': (0x9193c7, lambda v: v.ebx == 199)})


RESUMES['r9194d6-a583'] = (0x9194d6, ALLF, s_a583, {'stops': (0x9199d5,)})


RESUMES['r91963f-a590'] = (0x91963f, ALLF, s_a590, {'stops': (0x9199d5, 0x919eda), 'check': (0x9196a1, lambda v: True), 'src': 0x9197ab})


def team444(mc, p):
    return mc.u32(mc.u32(p + 0x6c) + 0x444)


def s_b420(rec, r, p, c):
    # the wing instinct (F+0x8b) of a passer on a line (+0x882 bit 0) with
    # F+0x2f set: F+0x14 - 2000 on an even F+0x14 (the check)
    mc = rec.mc
    rec.i8(p + 0xb28, 0)
    c.u8(0x8b, 1)
    c.u8(0x2f, 1)
    c.reg('ebx', r.randint(101, 400))
    rec.i16(p + 0x882, mc.u16(p + 0x882) | 1)


def s_b442(rec, r, p, c):
    # a told player (+0x9c4 0x100) passing to a receiver in state 0x19b
    mc = rec.mc
    rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) | 0x100)
    rec.i32((c.i32(0x18) & 0xffffffff) + 0x8f4, 0x19b)


def s_a447(rec, r, p, c):
    # the long ball when time is short with a score of exactly 1 (F+0x14 /
    # ebx): every test before it passed without changing the score
    # (+0x9c0 set, receiver on a line, +0x9c4 0x100 clear, no pressure,
    # +0xb28 set); TEMP_B nonzero so its write of 0 shows
    mc = rec.mc
    q = c.i32(0x18) & 0xffffffff
    c.i32(0x14, 1)
    c.reg('ebx', 1)
    rec.i8(p + 0x9c0, 1)
    rec.i16(q + 0x882, mc.u16(q + 0x882) | 1)
    rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) & ~0x100)
    for o in (0x8ad, 0x8af):
        rec.i8(p + o, 0)
    rec.i8(team444(mc, p) + 0x890, 0)
    rec.i8(mc.u32(p + 0x6c) + 0x570, 0)
    c.u8(0x12, 0)
    rec.i8(p + 0x9bb, 1)
    rec.i32(p + 0x8b0, 0)
    rec.i8(p + 0xb28, 1)
    rec.i32(0xdbf11c, r.randint(1, 50))


def s_a461(rec, r, p, c):
    # the free-man floor of 100 on a score of exactly 101: the vision term
    # off (F+0x78 set), no post bonus (+0xc78 0x1e0 clear), F+0x12 set,
    # F+0x82 clear, pressure 50 over F+0x28 10, the receiver on a line
    mc = rec.mc
    q = c.i32(0x18) & 0xffffffff
    c.i32(0x14, 101)
    c.reg('ebx', 101)
    c.u8(0x78, 1)
    rec.i32(p + 0xc78, mc.u32(p + 0xc78) & ~0x1e0)
    c.u8(0x12, 1)
    c.u8(0x82, 0)
    rec.i8(p + 0x9bb, 1)
    rec.i32(p + 0x8b0, 50)
    c.i32(0x28, 10)
    rec.i16(q + 0x882, mc.u16(q + 0x882) | 1)


def s_b464(rec, r, p, c):
    # the second floor (0x917846 on) with F+0x94 clear and F+0x93 set
    # (kept by a short ball, F+0x44 under 120, F+0x12 clear): the mutant's
    # dword at 0x93 is not 0
    mc = rec.mc
    q = c.i32(0x18) & 0xffffffff
    v = r.randint(-50, 99)
    c.i32(0x14, v)
    c.reg('ebx', v)
    c.u8(0x12, 0)
    c.u8(0x93, 1)
    c.i32(0x94, 0)
    c.i32(0x44, r.randint(10, 110))
    c.u8(0x8b, 1)
    c.i32(0x28, r.randint(0, 4))
    c.i32(0x30, 0)
    c.u8(0x78, 0)
    rec.i32(p + 0xc54, r.randint(0, 10))
    rec.i32(p + 0xc78, mc.u32(p + 0xc78) & ~0x1e0)
    rec.i16(q + 0x882, mc.u16(q + 0x882) | 1)
    if mc.u16(rec.w.match + 6) < 0xdf:
        rec.i16(rec.w.match + 6, 0xe0)


E = (0x917aa4, 0x919eda)


RESUMES['r916f4c-b420'] = (0x916f4c, ALLF, s_b420, {'stops': (0x91730b,), 'check': (0x91712c, lambda v: v.esi % 2 == 0), 'tries': 60})


RESUMES['r91730b-b442'] = (0x91730b, ALLF, s_b442, {'stops': (0x917649,), 'check': (0x9174d3, lambda v: True)})


RESUMES['r91730b-a447'] = (0x91730b, ALLF, s_a447, {'stops': (0x917649,), 'check': (0x91759c, lambda v: v.ebx == 1)})


RESUMES['r917649-a461'] = (0x917649, ALLF, s_a461, {'stops': E, 'check': (0x9177fd, lambda v: v.ebx == 101)})


RESUMES['r917649-b464'] = (0x917649, ALLF, s_b464, {'stops': E})


def no_press(rec, p, v=0):
    rec.i8(p + 0x9bb, 1)
    rec.i32(p + 0x8b0, v)


def s_b149(rec, r, p, c):
    # the corner-of-the-box cross's F+0x68 store: F+0x68's top byte and
    # byte 0x67 nonzero beforehand (a stop compares the whole frame)
    c.i32(0x68, (r.randint(1, 255) << 24) | r.randint(0, 0xffffff))
    c.u8(0x67, r.randint(1, 255))


def s_a158(rec, r, p, c):
    # the vision scaling of an unseen cross (F+0x13 0: the view shut,
    # +0xc4c over +0xc50 and +0xbd0 -200) with F+0x12 clear, no pressure
    # and vision +0xc54 under 10: edi 3 (the check) is the bound of 2
    mc = rec.mc
    c.u8(0x12, 0)
    no_press(rec, p)
    rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) & ~0x100)
    rec.i8(p + 0x8af, 0)
    rec.i32(p + 0xc4c, 1)
    rec.i32(p + 0xc50, 0)
    rec.i32(p + 0xbd0, -200)
    rec.i32(p + 0xc54, r.randint(0, 9))


def s_a163(rec, r, p, c):
    # the closing floor of 100: pressure exactly 21, F+0x12 clear, the
    # team's +0x890 clear (the check: a score under 100 there)
    mc = rec.mc
    c.u8(0x12, 0)
    no_press(rec, p, 21)
    rec.i8(team444(mc, p) + 0x890, 0)


def s_b191(rec, r, p, c):
    # a cross scored exactly 1 entering 0x913b65: no pressure, the passer
    # off a line, the risk within the limit; the offside test open and the
    # best so far 0, so the original keeps it (F+0x84)
    mc = rec.mc
    c.reg('ebx', 1)
    no_press(rec, p)
    rec.i16(p + 0x882, mc.u16(p + 0x882) & ~1)
    c.i32(0x6c, 0)
    c.i32(0xa0, r.randint(0, 5))
    c.i32(0xb0, 0x7fffffff)
    c.i32(0x84, 0)


def s_b192(rec, r, p, c):
    # the kept cross's F+0x98 clear with F+0x98's top byte and byte 0x97
    # (F+0x94's top) nonzero beforehand
    c.i32(0xb0, 0x7fffffff)
    if label_of(rec) == 0x913b65:
        s_b191(rec, r, p, c)
        c.reg('ebx', r.randint(200, 5000))
    c.i32(0x98, (r.randint(1, 255) << 24) | r.randint(0, 0xffffff))
    c.u8(0x97, r.randint(1, 255))


def s_b254(rec, r, p, c):
    # as s_b192 for the ball back to a near-end player (0x915030): the
    # tests before the store opened (best -10^6, offside open, no limit)
    mc = rec.mc
    s_b192(rec, r, p, c)
    c.i32(0x84, -1000000)
    c.i32(0xa0, 100)
    rec.i8(p + 0x8af, 0)
    rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) & ~0x80)


def label_of(rec):
    return rec.w.f4_call[1]


DRAW_IDX = 0x427b8 + 4 + 0x9c0


def s_b195(rec, r, p, c):
    # the square ball's heading: the +-90 draw made to bring it to exactly
    # -1 (heading h <= 89 plus the draw 89 - h of 0..179); the facing test
    # before it fails (F+0x9c 0)
    mc, m = rec.mc, rec.w.match
    c.u8(0xa7, 1)
    rec.i8(p + 0x8af, 1)
    c.i32(0x9c, 0)
    K1.room_for_draws(rec, r)
    from unicorn import UC_HOOK_CODE
    call, label, stops, mask = rec.w.f4_call
    rcall = resume_call(rec, call, label, c, stops, mask)
    seen = {}

    def hook(uc, a, size, _):
        if not seen:
            v = View(uc)
            seen['esi'], seen['idx'] = v.esi, v.u32(m + DRAW_IDX)
    h = mc.uc.hook_add(UC_HOOK_CODE, hook, begin=0x913c6c, end=0x913c6c)
    try:
        Q2.probe(rec, rcall, lambda mc: None)
    finally:
        mc.uc.hook_del(h)
    if not seen or (seen['esi'] & 0xffff) > 89:
        return False
    y = K1.y_for(180, 89 - (seen['esi'] & 0xffff))
    if y is None:
        return False
    K1.set_draw(rec, seen['idx'], y)




RESUMES['r913108-b149'] = (0x913108, ALLF, s_b149, {'stops': (0x913bbc, 0x913bf5), 'check': (0x913412, lambda v: True)})


RESUMES['r913108-a158'] = (0x913108, ALLF, s_a158, {'stops': (0x913bbc, 0x913bf5), 'check': (0x91359f, lambda v: v.edi == 3), 'tries': 80})


RESUMES['r913108-a163'] = (0x913108, ALLF, s_a163, {'stops': (0x913bbc, 0x913bf5), 'check': (0x913696, lambda v: v.s('eax') == 21 and v.s('ebx') < 100), 'tries': 60})


RESUMES['r913b65-b191'] = (0x913b65, ALLF, s_b191, {'stops': (0x913bf5,)})


RESUMES['r913b65-b192'] = (0x913b65, ALLF, s_b192, {'stops': (0x913bf5,)})


RESUMES['r915030-b254'] = (0x915030, ALLF, s_b254, {'stops': (0x91541c,), 'tries': 60})


RESUMES['r913bf5-b195'] = (0x913bf5, ALLF, s_b195, {'stops': (0x913e00,), 'check': (0x913c71, lambda v: v.s('esi') + v.s('eax') == -1), 'tries': 60})


def s_face(kind):
    """The receiver loop (0x91544b): the facing test that ends the width
    work (esi) put on its boundary. The view is shut (canSee 0) and the
    other floors kept off so the width reaches the test as the mutated
    line leaves it; a trial gives the width W, then the passer's heading
    (+0x50) is turned div(W, 2) (+1) off the receiver, so a width one half
    narrower (wider) flips the test."""
    def f(rec, r, p, c):
        mc, m = rec.mc, rec.w.match
        rec.put(p + 0xa30, c.slots)
        slots = [a for a in range(c.regs['eax'], c.i32(0xd8) & 0xffffffff, 4)
                 if mc.u32(a) not in (0, p) and mc.u8(mc.u32(a) + 0x8a6) == 1 and mc.i32(mc.u32(a) + 0x8f4) != 0x1df]
        if not slots:
            return False
        c.regs['eax'] = r.choice(slots)
        q = mc.u32(c.regs['eax'])
        rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) & ~0x900)
        rec.i8(p + 0x8af, 0)
        rec.i16(p + 0x882, mc.u16(p + 0x882) & ~1)
        rec.i32(p + 0xc4c, 1)
        rec.i32(p + 0xc50, 0)
        rec.i32(p + 0xbd0, -200)
        rec.i32(p + 0xc54, 0)
        c.u8(0x8a, 0)
        c.i32(0x94, 0)
        c.u8(0x81, 0)
        for x in (p, q):
            rec.i8(x + 0x9bb, 1)
            rec.i32(x + 0x8b0, 300)
        rec.i32(p + 0xba8, 7)
        b0 = mc.i32(m + 0xb0)
        L = mc.i32(p + 0x78)
        gy = Q4.attack_y(mc, p)
        sgn = 1 if gy > L // 2 else -1          # towards the attacked goal
        if kind == 'a268':
            qy = gy - sgn * r.randint(20, 40)
            rec.i32(q + 0x48, mc.i32(p + 0x80) + r.randint(-30, 30))
            rec.i32(q + 0x4c, qy)
            rec.i32(p + 0x48, mc.i32(q + 0x48) + r.randint(-40, 40))
            rec.i32(p + 0x4c, qy - sgn * r.randint(60, 120))
            c.i32(0x9c, 181)
            rec.i32(p + 0x988, b0 - 9)
        else:
            far = r.randint(155, 195) if kind == 'b265' else r.randint(45, 145)
            py = L // 2 + r.randint(-150, 150)
            rec.i32(p + 0x4c, py)
            rec.i32(q + 0x4c, py + sgn * far)
            rec.i32(q + 0x48, mc.i32(p + 0x48) + r.randint(-20, 20))
            if kind == 'b265':
                rec.i32(p + 0x988, b0 - 9)
                c.i32(0x9c, 400)
                t = resumed_at(rec, c, 0x9155d7)
                if t is None:
                    return False
                a = 400 - Q4.s32(t.regs['esi'])
                c.i32(0x9c, r.randrange(166, 182, 2) + a)
            else:
                rec.i32(p + 0x988, b0)
                c.i32(0x9c, 0)
        t = resumed_at(rec, c, 0x915883)
        if t is None:
            return False
        W = t.regs['esi'] & 0xffff
        if kind == 'b265':
            ok, D = W % 2 == 1 and 171 <= W <= 185, W // 2 + 1
        elif kind == 'a268':
            ok, D = W % 2 == 0 and 182 <= W <= 186, W // 2
        else:
            ok, D = W % 10 == 0 and 110 <= W <= 250, W // 2
        if not ok:
            return False
        h = K1.heading_to(mc, p, mc.i32(q + 0x48), mc.i32(q + 0x4c))
        rec.i16(p + 0x50, (h + D) % 360)
        t = resumed_at(rec, c, 0x915883)
        return t is not None and t.regs['esi'] & 0xffff == W
    f.__name__ = f's_face_{kind}'
    return f


FACE = {'stops': (0x915963, 0x919eda), 'flag': 0, 'tries': 60}


RESUMES['r91544b-b265'] = (0x91544b, ALLF, s_face('b265'), dict(FACE, check=(0x9155d7, lambda v: v.esi % 2 == 0)))


RESUMES['r91544b-a268'] = (0x91544b, ALLF, s_face('a268'), dict(FACE, check=(0x915661, lambda v: v.esi & 0xffff == 181)))


RESUMES['r91544b-b273'] = (0x91544b, ALLF, s_face('b273'), FACE)


def end_y(mc, p):
    return mc.i32(p + 0x78) if mc.u8(p + 0x5b) else 0


def s_a304(rec, r, p, c):
    # the pressure floor at 0x915ca9 read on +0x8b0 (0, cached) while the
    # byte below it (+0x8af) is 31..255: the mutant's dword at +0x8af is
    # over 30; a score under 10, the risk within the limit, best far below
    rec.i8(p + 0x9bb, 1)
    rec.i32(p + 0x8b0, 0)
    rec.i8(p + 0x8af, r.randint(31, 255))
    c.reg('ebx', r.randint(-20, 9))
    c.i32(0x6c, 0)
    c.i32(0xa0, 5)
    c.i32(0x84, -1000000)
    c.i32(0xb0, 0x7fffffff)


def s_b320(rec, r, p, c):
    # the receiver F+0x18 in the far box, 100..200 off the goal's centre
    # line, his room (+0x8b0, cached) 19 or 39 (39 - 20 after the pace
    # term) and his marker (+0x8b4) 1..19 away: edi 19 at the bound of 20
    mc = rec.mc
    q = c.i32(0x18) & 0xffffffff
    L = mc.i32(q + 0x78)
    y = L - 100 if K1.own_end(mc, q) else 100
    rec.i32(q + 0x4c, y)
    rec.i32(q + 0x48, mc.i32(q + 0x80) + r.choice([-1, 1]) * r.randint(120, 200))
    rec.i8(q + 0x9bb, 1)
    rec.i32(q + 0x8b0, r.choice([19, 39]))
    rec.i8(q + 0x8b8, 0)
    team = mc.u32(p + 0x70)
    opps = [mc.u32(team + 0x534 + 4 * k) for k in range(mc.i32(team + 0x568))]
    opps = [o for o in opps if o]
    if not opps:
        return False
    o = r.choice(opps)
    rec.i32(q + 0x8b4, o)
    rec.i32(o + 0x48, mc.i32(q + 0x48) + r.randint(1, 15))
    rec.i32(o + 0x4c, y)
    rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) & ~0xc0)


def s_b94(rec, r, p, c):
    # the ball into space for a player on a line (+0x882 bit 0, +0x8ad set),
    # not flipped: the facing test towards (+0x80, 0); the passer's y
    # 5 mod 10 short of 0 so (x, 1) has another heading, and his heading
    # turned so (x, 0) is just inside half the width and (x, 1) outside
    mc = rec.mc
    rec.i16(p + 0x882, mc.u16(p + 0x882) | 1)
    rec.i8(p + 0x8ad, 1)
    rec.i8(p + 0x5b, 0)
    cx = mc.i32(p + 0x80)
    rec.i32(p + 0x4c, r.randrange(15, 400, 10))
    rec.i32(p + 0x48, cx + r.randint(-150, 150))
    h0 = K1.heading_to(mc, p, cx, 0)
    h1 = K1.heading_to(mc, p, cx, 1)
    if h0 == h1:
        return False
    width = 0x2d if mc.u16(rec.w.match + 6) < 0xd4 else 0xb4
    half = width // 2
    s = 1 if (h0 - h1) % 360 < 180 else -1          # turn away from h1
    rec.i16(p + 0x50, (h0 + s * half) % 360)


def s_a116(rec, r, p, c):
    # a set-piece taker told to go long (+0x9c4 0x80, restart kind 0xc),
    # not flipped, mid-pitch: the opponents' line (+0x578) at 119, the
    # target y 59 floored to 60
    mc, m = rec.mc, rec.w.match
    rec.i8(p + 0x5b, 0)
    rec.i32(p + 0x9c4, (mc.u32(p + 0x9c4) & ~0x100) | 0x80)
    rec.i8(p + 0x9c0, 0)
    rec.i8(p + 0x8af, 1)
    rec.i32(m + 0x5ec4, 0xc)
    rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) & ~0x8000)
    rec.i32(p + 0x4c, mc.i32(p + 0x78) // 2 + r.randint(-100, 100))
    rec.i32(mc.u32(p + 0x70) + 0x578, 119)


def s_a130(rec, r, p, c):
    # a free kick in play (MATCH+0x6c8 0x2000, not 0x8000 / 0x1000),
    # not flipped, the passer on the goal's centre x, the ball's +0x6e4
    # within 60 of the end: x == centre picks the side
    mc, m = rec.mc, rec.w.match
    rec.i8(p + 0x5b, 0)
    rec.i8(p + 0x8ad, 0)
    rec.i32(m + 0x6c8, (mc.u32(m + 0x6c8) | 0x2000) & ~0x9000)
    rec.i32(p + 0x48, mc.i32(p + 0x80))
    rec.i32(m + 0x6e4, r.randint(0, 50))


def s_box(kind):
    """A set-piece routine at 0x91688a (restart kind 1, +0x9c4 0x40) for
    the receiver ebx: b371 the wide passer's +0xc80 bit 0 only (the mutant
    reads it as the near post) with the receiver on the near post spot (a
    trial with bit 8 finds it); a376 the box kind with the receiver just
    inside the far box's depth, in its width."""
    def f(rec, r, p, c):
        mc, m = rec.mc, rec.w.match
        q = c.regs['ebx']
        if q in (0, p):
            return False
        rec.i32(m + 0x5ec4, 1)
        rec.i32(p + 0x9c4, (mc.u32(p + 0x9c4) & ~0x1c0) | 0x40)
        W = mc.i32(p + 0x7c)
        rec.i32(p + 0x48, r.randint(5, 40) if mc.u8(p + 0x5b) else W - r.randint(5, 40))
        if kind == 'b371':
            rec.i32(p + 0xc80, 8)
            call, label, stops, mask = rec.w.f4_call
            got = post_args(rec, resume_call(rec, call, label, c, stops, mask))
            if not got or got[0] != q:
                return False
            rec.i32(q + 0x48, got[1] + r.randint(-30, 30))
            rec.i32(q + 0x4c, got[2] + r.randint(-30, 30))
            rec.i32(p + 0xc80, 1)
        else:
            rec.i32(p + 0xc80, 0x10)
            rec.i32(q + 0x4c, far_in(mc, q))
            rec.i32(q + 0x48, mc.i32(q + 0x80) + r.randint(-60, 60))
    f.__name__ = 's_box_' + kind
    return f


RESUMES['r915ca9-a304'] = (0x915ca9, ALLF, s_a304, {'stops': (0x915d0b, 0x919eda), 'flag': 0})


RESUMES['r915d0b-b320'] = (0x915d0b, ALLF, s_b320, {'stops': (0x916453, 0x916521), 'check': (0x915f38, lambda v: v.edi == 19), 'tries': 60})


RESUMES['r9128ea-b94'] = (0x9128ea, ALLF, s_b94, {'stops': (0x91541c, 0x91544b)})


RESUMES['r912ae0-a116'] = (0x912ae0, ALLF, s_a116, {'stops': (0x912e0d, 0x912e36), 'check': (0x912ce3, lambda v: v.eax == 59)})


RESUMES['r912e36-a130'] = (0x912e36, ALLF, s_a130, {'stops': (0x913108, 0x91541c), 'check': (0x913033, lambda v: True), 'tries': 60})


RESUMES['r91688a-b371'] = (0x91688a, ALLF, s_box('b371'), {'stops': (0x916a0e,), 'mask': 4})


RESUMES['r91688a-a376'] = (0x91688a, ALLF, s_box('a376'), {'stops': (0x916a0e,), 'mask': 4, 'check': (0x9169ff, lambda v: True)})


def s_a404(rec, r, p, c):
    # the passer's +0xc68 0x40000000 (not 0x20000000 / 0x80000000) with
    # him on the goal's centre x and the receiver 30..200 to one side
    mc = rec.mc
    q = c.i32(0x18) & 0xffffffff
    rec.i32(p + 0xc68, (mc.u32(p + 0xc68) & ~0xe0000000) | 0x40000000)
    cx = mc.i32(p + 0x80)
    rec.i32(p + 0x48, cx)
    rec.i32(q + 0x48, cx + r.choice([-1, 1]) * r.randint(30, 200))
    # the run past the full back on: +0x9c4 0x40 clear, F+0x8a / F+0x26
    # set, the receiver nearer the goal than the passer
    rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) & ~0x40)
    c.u8(0x8a, 1)
    c.u8(0x26, 1)
    L = mc.i32(p + 0x78)
    gy = Q4.attack_y(mc, p)
    sgn = 1 if gy > L // 2 else -1
    rec.i32(q + 0x4c, gy - sgn * r.randint(60, 200))
    rec.i32(p + 0x4c, gy - sgn * r.randint(350, 600))


def s_a508(rec, r, p, c):
    # the run's flags: the receiver exactly 100 off the opponents' last man
    # (+0x52c) in y, short of 450 from the end; no pressure, a wide +0xba8
    # so the gates before let him through
    mc = rec.mc
    q = c.i32(0x18) & 0xffffffff
    last = mc.u32(mc.u32(p + 0x70) + 0x52c)
    c.u8(0x26, 0)
    c.reg('ebx', c.regs['ebx'] & ~0xff)
    rec.i8(p + 0x9bb, 1)
    rec.i32(p + 0x8b0, 0)
    rec.i32(p + 0xba8, r.randint(50, 200))
    ly = mc.i32(last + 0x4c)
    L = mc.i32(q + 0x78)
    for s in r.sample([-1, 1], 2):
        y = ly + s * 100
        if 0 <= y <= L:
            rec.i32(q + 0x4c, y)
            return
    return False


def s_a549(rec, r, p, c):
    # 4.1.0's lofted ball (MATCH+6 0xc9): the length exactly 300 (F+0x44,
    # ecx; +0x8af clear so the range clamp keeps it), a team +0x880 so the
    # loft is on, the target 150..300 ahead and the opponents' line past it
    mc, m = rec.mc, rec.w.match
    rec.i16(m + 6, r.choice([0xc0, 0xc9, 0xd0]))
    c.i32(0x44, 300)
    c.regs['ecx'] = 300
    rec.i8(p + 0x8af, 0)
    rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) & ~0x140)
    c.u8(0x7b, 0)
    c.u8(0x60, 1)
    rec.i8(mc.u32(mc.u32(p + 0x6c) + 0x444) + 0x880, 1)
    sg = -1 if mc.u8(p + 0x5b) == 0 else 1
    c.i32(0x38, mc.i32(p + 0x48) + r.randint(-60, 60))
    y = mc.i32(p + 0x4c) + sg * r.randint(150, 300)
    c.i32(0x3c, y)
    rec.i32(mc.u32(p + 0x70) + 0x578, y - sg * r.randint(20, 100))


def a549_ok(v):
    h = v.esi & 0xffff
    y = v.f32(0x3c)
    line = v.i32(v.u32(v.ebp + 0x70) + 0x578)
    if v.u8(v.ebp + 0x5b):
        hit = (h < 0x2d or h > 0x13b) and y > line
    else:
        hit = 0x87 <= h <= 0xe1 and y < line
    return v.ebx == 300 and hit


def gen_a52(rec, r):
    """The prologue's ball test (0x8f6bf0 on MATCH+0x6d0 / +0x6d4): the ball
    just inside the far box's depth, the passer out of the box, as a block
    probe stopping at 0x9123b0 (F+0x82 compared)."""
    calls = F2.gen_plain(rec, r)
    fn, p, args = calls[-1]
    mc, m = rec.mc, rec.w.match
    if not (mc.u32(p + 0x6c) and mc.u32(p + 0x68)):
        return calls
    rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) & ~0x100)
    rec.i32(m + 0x6d4, far_in(mc, p))
    rec.i32(m + 0x6d0, mc.i32(p + 0x80) + r.randint(-150, 150))
    rec.i32(p + 0x4c, mc.i32(p + 0x78) // 2 + r.randint(-150, 150))
    calls[-1] = as_probe(rec, calls[-1], 0x9123b0)
    return calls


RESUMES['r916a0e-a404'] = (0x916a0e, ALLF, s_a404, {'stops': (0x916f4c, 0x91730b), 'check': (0x916ea2, lambda v: True), 'tries': 60})


RESUMES['r917aff-a508'] = (0x917aff, ALLF, s_a508, {'stops': (0x9182ca, 0x917aa4), 'check': (0x917fb8, lambda v: v.eax == 100), 'tries': 80})


RESUMES['r918b67-a549'] = (0x918b67, ALLF, s_a549, {'stops': (0x919033, 0x919445), 'check': (0x918eb4, a549_ok), 'tries': 60})


EXTRA = {f'm4-p3f3-k329-s{k}': (F2.world(k), gen_a52, 0.01) for k in (0, 15, 30)}



GROUPS = {}
SEARCHES = {
    # branch directions no earlier group takes (P3-F3 fixture coverage)
    'd914327': (([f_cross_f12], '00914327T', None, None), {'tries': 1500, 'flag': 1, 'weight': 0.002, 'snaps': (0, 15, 30)}),
    'd91465d': (([f_cross_open], '0091465dT', None, None), {'tries': 1500, 'flag': 0, 'weight': 0.002, 'snaps': (0, 15, 30)}),
    'd91591b': (([f_c6c], '0091591bF', None, None), {'tries': 20}),
    'd9166dc': (([f_kind1ae], '009166dcT', None, None), {'tries': 30}),
    'd91699b': (([f_post], '0091699bF', None, None), {'tries': 40, 'weight': 0.02}),
    'd918f06': (([f_loftv], '00918f06F', None, None), {'tries': 100, 'weight': 0.02}),
    'd918f19': (([f_loftv], '00918f19F', None, None), {'tries': 100, 'weight': 0.02}),
    'd918fd2': (([f_loft_edge], '00918fd2F', None, None), {'tries': 1500, 'weight': 0.002, 'snaps': (0, 15, 30)}),
    'd918ff4': (([f_loftv], '00918ff4F', None, None), {'tries': 1500, 'weight': 0.002, 'snaps': (0, 5, 10, 15, 30)}),
    # the draw of 0..999 at 0x919dc9 forced to 0 (with F+0x94 clear: 0x919e1c F)
    'd919e1c': (([Q4.f_farbox, Q4.f_safe2, Q4.f_wideahead], '00919e18F', None, None),
                {'tries': 20, 'draws': {0x919dc9: 0}}),
    # the four sites of the cross width gate, one group each (the port has one
    # gate for them, pass-choice.js crossWidth); probes stop at the next block
    'v913ecf': ((CORNERS, 0x913ecf, narrow, VERS_D9), {'stop': 0x91437c, 'tries': 40, 'flag': 1}),
    'v914088': ((CORNERS, 0x914088, narrow, VERS_D9), {'stop': 0x91437c, 'tries': 40, 'flag': 1}),
    'v91437f': ((CORNERS, 0x91437f, narrow, VERS_D9), {'stop': 0x914804, 'tries': 40, 'flag': 1}),
    'v914546': ((CORNERS, 0x914546, narrow, VERS_D9), {'stop': 0x914804, 'tries': 40, 'flag': 1}),
    # the K-1 sides of the 0xdf gates at 0x9177d0 / 0x917912 (pass-choice.js
    # 2275 / 2308): 0xde floors the score, 0xdf on leaves it (seen in F+0x14
    # at the next block)
    'v9177d0': ((LINED, 0x9177d0, free_floor, [0xde, 0xde, 0xde, 0xdf, 0xe0]), {'stop': 0x917aa4, 'tries': 40}),
    'v917912': ((LINED, 0x917912, lift_floor, [0xde, 0xde, 0xde, 0xdf, 0xe0]), {'stop': 0x917aa4, 'tries': 40}),
}


def register_groups():
    GROUPS.update(EXTRA)
    for n, (label, forces, setup, kw) in RESUMES.items():
        kw = dict(kw)
        weight = kw.pop('weight', 0.01)
        for k in kw.pop('snaps', (0, 15, 30)):
            GROUPS[f'm4-p3f3-{n}-s{k}'] = (F2.world(k), gen_resume(label, forces, setup, **kw), weight)
    for n, (args, kw) in list(SEARCHES.items()) + [(k, (a, dict(kw, weight=kw.get('weight', 0.01), snaps=kw.get('snaps', (0, 15, 30))))) for k, (a, kw) in KILLS.items()]:
        kw = dict(kw)
        weight = kw.pop('weight', 0.05)
        snaps = kw.pop('snaps', range(0, F2.NSNAP, 5))
        for k in snaps:
            GROUPS[f'm4-p3f3-{n}-s{k}'] = (F2.world(k), gen_hit(*args, **kw), weight)


def hits(n, names):
    """For each group: of n generated cases, how many reach its address with
    its predicate true."""
    import random
    from oracle_lib import Recorder, TargetMachine
    for name in names:
        world_cls, gen, _ = GROUPS[name]
        base = name.rsplit('-s', 1)[0][len('m4-p3f3-'):]
        (forces, addr, pred, vers), kw = SEARCHES.get(base) or KILLS[base]
        kw = {k: v for k, v in kw.items() if k not in ('weight', 'snaps')}
        if isinstance(addr, str) and kw.get('draws'):
            addr = {'00919e18F': '00919e1cF'}.get(addr, addr)
        mc = TargetMachine()
        r = random.Random(f'1:{name}')
        w = world_cls(mc, r)
        rec = Recorder(w, RETURNS)
        ok = hit = faults = 0
        for _ in range(n):
            calls = gen(rec, r)
            if probe_views(rec, calls[-1], addr, pred):
                hit += 1
            case, err = rec.run(calls)
            if case is None:
                faults += 1
            else:
                ok += 1
        print(f'{name}: {hit}/{n} hit, {faults} faults', flush=True)


def main(argv):
    oracle_lib.set_target('4.1.5')
    F2.GROUPS.update(GROUPS)       # F2's tools look groups up in its own table (this run only)
    names = [g for g in (argv[2].split(',') if len(argv) > 2 and argv[2] else GROUPS) if g]
    n = int(argv[1]) if len(argv) > 1 else 100
    if argv[:1] == ['cover']:
        F2.cover(n, names)
    elif argv[:1] == ['hits']:
        hits(n, names)
    else:
        print(__doc__)


register_groups()

if __name__ == '__main__':
    main(sys.argv[1:])
