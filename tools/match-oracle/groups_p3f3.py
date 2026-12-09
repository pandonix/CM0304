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
