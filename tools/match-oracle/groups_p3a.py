"""P3-A fixture groups: 0093e8a0 (4.1.0 0092df20), the player's action
function (batch 4a root), ported label by label to src/core/action*.js.

The function has no arguments: a probe case passes two extra ones (the
original ignores them, its `ret` leaves them to the caller): PROBE and the
address of a dump area.

* Frontier probe (dump dword 0 = FRONTIER): the original runs until it
  reaches a label the port has no case for yet (jump targets of the run
  loops in action*.js without a case of their own), at any depth of its
  own recursion; there the outermost frame's bytes it wrote (0x10..0x4f)
  go to the dump, the label to dump + 0x80, the recursion depth to
  dump + 0x9c, and the outermost call returns through the epilogue. The
  port does the same. A case that returns before the frontier is compared
  whole.
* Resume probe (dump dword 0 = RESUME): enter at the label in dump + 0x80
  with the frame from the dump (0x10..0x4f) and ebx esi edi eax ecx edx
  from dump + 0x84.., then run to the frontier as above.

Worlds are real match states just before the archived 4a samples of
0093e8a0.

    groups_p3a.py cover [n] [lo hi] [prefix]  branch directions in [lo, hi) and the frontier stops
    groups_p3a.py samples                     real samples that reproduce -> m4-p3a-real-*
"""
import collections
import functools
import glob
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p2l as L                                # noqa: E402
import groups_p2l4 as L4                              # noqa: E402
from groups_p2l import reseed, scripted_draws, MATCH_RANDOM  # noqa: E402

ACT415, ACT410, ACT_SIZE = 0x0093e8a0, 0x0092df20, 43386
RETURNS = dict(L.RETURNS)
RETURNS[ACT410] = None
PROBE = 0x50334141              # first extra argument of a probe case (ports-p3a.js)
FRONTIER = 0xffffffff
RESUME = 0xfffffffe
FRAME = 0x50                    # esp with the four registers pushed = entry esp - FRAME
EPILOGUE = 0x00949212           # pop edi / esi / ebp / ebx, add esp 0x40, ret
CORE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src', 'core')

# Action codes (+0x8cc) and the label the switch sends each to (P3-A's
# dispatch walk over the compare tree and the jump tables of 0093f786).
CODES = ([0, 1, 2, 3, 4, 0x64] + list(range(0x66, 0x7e)) + [0xc8, 0xc9, 0xca, 0xcb, 0xcc, 0xcd, 0xce, 0xcf]
         + list(range(0xd0, 0xd7)) + list(range(0x12c, 0x13d)) + list(range(0x190, 0x1b2))
         + [0x1c4] + list(range(0x1db, 0x1e2)) + list(range(0x1f4, 0x200)) + [0x201, 0x258, 0x259, 0x25a,
         0x25c, 0x25d] + list(range(0x2bc, 0x2c5)) + [0x320, 0x321, 0x322, 0x323, 0x324, 0x325, 0x326, 0x384,
         0x385, 0x386, 0x387, 0x3e8, 0x3e9, 0x3ea, 0x3eb] + list(range(0x44c, 0x458)) + list(range(0x4b0, 0x4b9))
         + list(range(0x514, 0x51c)) + list(range(0x578, 0x57f)) + list(range(0x5dc, 0x5e0))
         + list(range(0x641, 0x647)) + list(range(0x6a4, 0x6ab)) + list(range(0x708, 0x70f))
         + list(range(0x76c, 0x772)) + [0x7d0])
BAD_CODES = [-1, 5, 0x63, 0x65, 0x7e, 0xc7, 0xd7, 0x1b2, 0x200, 0x25b, 0x2c5, 0x388, 0x4b9, 0x7d1]


def action_files():
    return sorted(glob.glob(os.path.join(CORE, 'action*.js')))


def frontier():
    src = ''.join(open(f).read() for f in action_files())
    cases = {int(a, 16) for a in re.findall(r'case 0x([0-9a-f]+):', src)}
    targets = {int(a, 16) for a in re.findall(r'\bat = 0x([0-9a-f]+);', src)}
    return {a for a in targets - cases if ACT415 <= a < ACT415 + ACT_SIZE}


@functools.lru_cache(maxsize=None)
def act_samples():
    out = []
    for f in sorted(glob.glob(os.path.join(L.SAMPLES, '4a', '*.json'))):
        doc = json.load(open(f))
        for c in doc['cases']:
            if c['calls'][0]['fn'] == f'{ACT415:08x}':
                out.append((doc, c))
    return out


# Jump tables read from further than the 0x1000 groups_p2l4's code-read
# guard allows: this function's (after its end), 00928xxx's (groups_p2l5d)
# take_kick's (groups_p2l5e), judge_challenge's (008c8370) and the kick
# plan's (00933990, its switch at 0093b605).
FAR_TABLES = [(0x0094921c, 0x009498ff), (0x00928b98, 0x00928bb9), (0x0090e784, 0x0090e7bf), (0x008c9744, 0x008c97ff),
              (0x0093df98, 0x0093dfdb)]


def guard_code_reads(mc):
    from unicorn import UC_HOOK_MEM_READ
    from unicorn.x86_const import UC_X86_REG_EIP

    def hook(uc, access, addr, size, value, _):
        eip = uc.reg_read(UC_X86_REG_EIP)
        if abs(addr - eip) > 0x1000 and not any(lo <= addr <= hi for lo, hi in FAR_TABLES):
            mc.fault = f'reads code memory {addr:#x} as data from eip {eip:#x}'
            uc.emu_stop()
    mc.uc.hook_add(UC_HOOK_MEM_READ, hook, begin=0x00401000, end=oracle_lib.IMAGE_LO - 1)


def act_world(k):
    """The state before sample k, with groups_p2l4's event-table stand-in."""
    class W(L4.EventWorld):
        FN, K = ACT415, k

        def build(self):
            orig, keep = L.sample_cases, L4.guard_code_reads
            L.sample_cases = lambda fn: act_samples()
            L4.guard_code_reads = guard_code_reads
            try:
                super().build()
            finally:
                L.sample_cases, L4.guard_code_reads = orig, keep
            self.dump = self.mc.alloc(0x100)
    W.__name__ = f'ActSnap{k}'
    return W


def install_frontier(rec):
    from unicorn import UC_HOOK_CODE, UC_HOOK_MEM_WRITE
    from unicorn.x86_const import (UC_X86_REG_ESP, UC_X86_REG_EIP, UC_X86_REG_EBX, UC_X86_REG_EBP,
                                   UC_X86_REG_EDI, UC_X86_REG_ESI, UC_X86_REG_EAX, UC_X86_REG_ECX,
                                   UC_X86_REG_EDX)
    w, mc = rec.w, rec.mc
    if getattr(w, 'front_hooks', False):
        return
    w.front_hooks = True
    stops = frontier()
    w.stops = stops
    RESUME_REGS = [UC_X86_REG_EBX, UC_X86_REG_ESI, UC_X86_REG_EDI, UC_X86_REG_EAX, UC_X86_REG_ECX,
                   UC_X86_REG_EDX]
    st = {'base': None, 'mask': set(), 'nest': []}

    def entry(uc, addr, size, _):
        esp = uc.reg_read(UC_X86_REG_ESP)
        b = st['base']
        if b is not None and esp < b:
            st['nest'].append(esp)          # the function calling itself
            return
        a1 = int.from_bytes(uc.mem_read(esp + 4, 4), 'little')
        a2 = int.from_bytes(uc.mem_read(esp + 8, 4), 'little')
        st['base'] = None
        st['mask'] = set()
        st['nest'] = []
        if a1 != PROBE or a2 != w.dump:
            return
        mode = int.from_bytes(uc.mem_read(w.dump, 4), 'little')
        if mode == FRONTIER:
            st['base'] = esp - FRAME
        elif mode == RESUME:
            b = esp - FRAME
            for k, reg in enumerate([UC_X86_REG_EDI, UC_X86_REG_ESI, UC_X86_REG_EBP, UC_X86_REG_EBX]):
                uc.mem_write(b + 4 * k, uc.reg_read(reg).to_bytes(4, 'little'))
            uc.mem_write(b + 0x10, bytes(uc.mem_read(w.dump + 0x10, FRAME - 0x10)))
            uc.reg_write(UC_X86_REG_EBP, uc.reg_read(UC_X86_REG_ECX))
            d = bytes(uc.mem_read(w.dump + 0x80, 0x1c))
            val = [int.from_bytes(d[k:k + 4], 'little') for k in range(0, 0x1c, 4)]
            for reg, v in zip(RESUME_REGS, val[1:]):
                uc.reg_write(reg, v)
            st['base'] = b
            uc.reg_write(UC_X86_REG_ESP, b)
            uc.reg_write(UC_X86_REG_EIP, val[0])

    def write(uc, access, addr, size, value, _):
        b = st['base']
        if b is not None and b <= addr < b + FRAME:
            for k in range(size):
                st['mask'].add(addr + k - b)

    def code(uc, addr, size, _):
        b = st['base']
        if b is None or addr not in stops:
            return
        esp = uc.reg_read(UC_X86_REG_ESP)
        st['nest'] = [e for e in st['nest'] if esp <= e]
        data = bytes(uc.mem_read(b, FRAME))
        for o in sorted(st['mask']):
            if 0x10 <= o < FRAME:
                uc.mem_write(w.dump + o, data[o:o + 1])
        uc.mem_write(w.dump + 0x80, addr.to_bytes(4, 'little'))
        uc.mem_write(w.dump + 0x9c, len(st['nest']).to_bytes(4, 'little'))
        rec.dirty.add(w.dump >> 12)
        rec.dirty.add((w.dump + 0xff) >> 12)
        st['base'] = None
        st['nest'] = []
        uc.reg_write(UC_X86_REG_ESP, b)
        uc.reg_write(UC_X86_REG_EIP, EPILOGUE)
    mc.uc.hook_add(UC_HOOK_CODE, entry, begin=ACT415, end=ACT415)
    mc.uc.hook_add(UC_HOOK_MEM_WRITE, write)
    mc.uc.hook_add(UC_HOOK_CODE, code, begin=ACT415, end=ACT415 + ACT_SIZE - 1)


def start(rec, r):
    if r.random() < 0.75:
        return reseed(rec, r, MATCH_RANDOM)
    return scripted_draws(rec, r, MATCH_RANDOM, k=40, zero=0.4)


def team_players(rec, team):
    mc = rec.mc
    return [q for q in (mc.u32(team + 0x534 + 4 * j) for j in range(mc.i32(team + 0x568))) if q]


def fuzz_head(rec, r, p):
    """The fields the head (0093e8a0..0093f786) branches on: the foul
    marks +0x8de/+0x8df (an opponent's slot), the challenge and its
    severity, the shirt-pull marks +0x906/+0x907, the time-wasting flags,
    the keeper's run-out."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    now = mc.i32(m + 0xb0)
    nopp = mc.u8(opp + 0x528)
    if P(0.3):
        rec.i32(p + 0x64, pick([0x31, 0x32, 0x33, 0x63, 0x64, 0x65, r.randint(0, 120)]))
    if P(0.35) and nopp:
        k = r.randint(0, nopp - 1)
        if P(0.5):
            rec.i8(p + 0x8df, k)
            rec.i8(p + 0x8de, pick([0xff, k, r.randint(0, nopp - 1)]))
        else:
            rec.i8(p + 0x8df, pick([0xff, 0x80, 0xfe]))
            rec.i8(p + 0x8de, k)
        q = mc.u32(opp + 0x4cc + 4 * k)
        if q:
            if P(0.4):
                rec.i32(q + 0x8f4, pick([0xd0, 0xd0, 0xcd, 0x1c2]))
            if P(0.4):
                rec.i32(q + 0x77c, pick([0, -1, -100, -400, -1000, 10, 100, r.randint(-2000, 2000)]))
            if P(0.3):
                rec.i32(q + 0xbcc, pick([10, 44, 45, 46, 60, 61, 80, 95, 96, 100]))
            for o in (0x9c0, 0x9c1, 0x8a6):
                if P(0.25):
                    rec.i8(q + o, pick([0, 1, 1, 2]))
    elif P(0.3):
        rec.i8(p + 0x8df, 0xff)
        rec.i8(p + 0x8de, 0xff)
    if P(0.3):
        rec.i32(p + 0x77c, pick([0, -1, -100, -400, 10, 100, r.randint(-2000, 2000)]))
    if P(0.3):
        rec.i16(m + 6, pick([0xc8, 0xd1, 0xd2, 0xd8, 0xd9, 0xda, 0xdb, 0xdc, 0xe0, mc.u16(m + 6)]))
    if P(0.3):
        rec.i8(p + 0x8a1, pick([0, 0, 1]))
    if P(0.2):
        rec.i8(p + 0x8a2, pick([0, 0, 1]))
    if P(0.25):
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) ^ pick([0x200, 0x20000]))
    if P(0.3) and nopp:
        k = r.randint(0, nopp - 1)
        rec.i8(p + 0x906, pick([k, k, 0xff, 0x80]))
        rec.i8(p + 0x907, pick([0xff, 0xff, 0]))
        q = mc.u32(opp + 0x4cc + 4 * k)
        if q:
            if P(0.3):
                rec.i32(p + 0x980, pick([q, 0]))
                rec.i32(p + 0x978, now - pick([0, 39, 40, 41, 200]))
            if P(0.3):
                rec.i32(p + 0x984, pick([q, 0]))
                rec.i32(p + 0x97c, now - pick([0, 39, 40, 41, 200]))
            if P(0.4):
                rec.i16(p + 0x58, r.randint(0, 359))
            if P(0.3):
                rec.i32(q + 0x48, mc.i32(p + 0x48) + r.randint(-30, 30))
                rec.i32(q + 0x4c, mc.i32(p + 0x4c) + r.randint(-30, 30))
            if P(0.3):
                rec.i8(q + 0x8a6, pick([0, 1]))
        if P(0.5):
            rec.i32(p + 0x8f4, pick([0xcd, 0xd2, 0xd3, 0xc8, 0xd5, 0xd6, 0xc9, 0x1c2]))
            if P(0.5):
                rec.i32(m + 0x42420, p)
    if P(0.3):
        rec.i8(m + 0x41da8, pick([0, 1, 1]))
        rec.i32(p + 0xb24, now - pick([0, 15, 16, 17, 100]))
        rec.i8(p + 0xb20, pick([0, 1]))
    if P(0.2):
        rec.i32(m + 0x42424, pick([p, 0, mc.u32(m + 0x42424)]))
    if P(0.2):
        rec.i32(m + 0x423e4, pick([p, 0, mc.u32(m + 0x423e4)]))
    if P(0.2):
        rec.i32(m + 0x1ec, pick([-1, 0, 5]))
    if P(0.25):
        rec.i32(m + 0x423dc, pick([p, p, 0]))
        rec.i32(m + 0x423e0, pick([-1, 0, 3]))
    if P(0.25):
        # the keeper's run-out order (+0x8f4 0x1c2 with +0x9c4 & 0x6c0)
        rec.i8(p + 0x8a1, 1)
        rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) | pick([0x40, 0x80, 0x200, 0x400, 0]))
        rec.i32(p + 0x8f4, pick([0x1c2, 0x1c2, 0x1c3]))
        rec.i32(p + 0x34, now + pick([-1, 0, 1, 10]))
    if P(0.25):
        # toward the goal: the time-wasting tests (008fa7a0/7e0 > 0xb4)
        Lh = mc.i32(p + 0x78)
        rec.i32(p + 0x4c, pick([r.randint(0, 250), Lh - r.randint(0, 250), r.randint(0, Lh)]))


def fuzz_code(rec, r, p, codes=None):
    mc = rec.mc
    pick = r.choice
    k = r.random()
    if codes:
        c = pick(codes)
    elif k < 0.15:
        return
    elif k < 0.97:
        c = pick(CODES)
    else:
        c = pick(BAD_CODES)
    rec.i32(p + 0x8cc, c)


def officials(rec):
    """The persons whose history the function may write: the players, the
    referee and his assistants (MATCH +0x70..+0x7c)."""
    w, mc = rec.w, rec.mc
    out = L.persons_of(w)
    for o in (0x70, 0x74, 0x78, 0x7c):
        q = mc.u32(w.match + o)
        if q and q not in out:
            try:
                if mc.u32(q + 0x14):
                    out.append(q)
            except Exception:
                pass
    return out


def probe_call(rec, p, mode=FRONTIER):
    w = rec.w
    install_frontier(rec)
    rec.p2l2_mask = officials(rec)          # history record padding (groups_p2l.mask_padding)
    rec.i32(w.dump, mode)
    rec.i32(w.dump + 0x80, 0)
    rec.i32(w.dump + 0x9c, 0)
    return (ACT410, p, [PROBE, w.dump])


def pick_player(rec, r):
    w = rec.w
    return w.call['ecx'] if r.random() < 0.3 else r.choice(w.players)


def gen_head(rec, r):
    out = start(rec, r)
    p = pick_player(rec, r)
    if r.random() < 0.9:
        fuzz_head(rec, r, p)
    fuzz_code(rec, r, p)
    return out + [probe_call(rec, p)]


def fuzz_case(rec, r, p):
    """The fields the cases after the switch branch on, on their
    thresholds now and then."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    now = mc.i32(m + 0xb0)
    Lh, W, cx = mc.i32(p + 0x78), mc.i32(p + 0x7c), mc.i32(p + 0x80)
    nopp = mc.u8(opp + 0x528)
    if P(0.5):
        # the order: target +0x8bc/+0x8c0, pace +0x8c4, urgency +0x8c8, flags +0x8d8
        k = r.random()
        if k < 0.3:
            tx, ty = cx + r.randint(-250, 250), pick([r.randint(0, 500), Lh - r.randint(0, 500)])
        elif k < 0.5:
            tx, ty = pick([r.randint(-10, 12), W - r.randint(-10, 12)]), r.randint(0, Lh)
        else:
            tx, ty = r.randint(0, W), r.randint(0, Lh)
        rec.i32(p + 0x8bc, tx)
        rec.i32(p + 0x8c0, ty)
    if P(0.5):
        sp = mc.i32(p + 0x54)
        rec.i32(p + 0x8c4, pick([200 - sp, 201 - sp, 199 - sp, r.randint(0, 400), r.randint(100, 300)]))
    if P(0.5):
        rec.i32(p + 0x8c8, pick([-2000, -1000, -400, -401, -399, -1001, -50, 0, 100, r.randint(-2500, 500)]))
    if P(0.3):
        rec.i32(p + 0x8d8, pick([0, 2, 4, 0x10, 0x400000, r.randint(0, 0x40)]))
    if P(0.5):
        # the ball's player (MATCH+0x423f8; 00958390 logs an error without one)
        rec.i32(m + 0x423f8, pick([p, p, p, r.choice(w.players)]))
    if P(0.6):
        # the order's copy (+0x8e4.., ten dwords): its last dword unlike the
        # order's, so a short copy shows
        rec.i32(p + 0x908, r.getrandbits(32))
        if P(0.3):
            rec.i32(p + 0x8e0, pick([0, 1, r.randint(-5, 400)]))
    if P(0.3):
        # the version gates (MATCH+6): 0xd1 / 0xd2 exactly
        rec.i16(m + 6, pick([0xd0, 0xd1, 0xd1, 0xd2, 0xd2, 0xd9, 0xda, 0xdb, mc.u16(m + 6)]))
    if P(0.3):
        rec.i32(p + 0x54, pick([99, 100, 101, r.randint(40, 200)]))
    if P(0.3):
        rec.i32(m + 0x6dc, pick([99, 100, 101, r.randint(0, 600)]))
    if P(0.3):
        rec.i32(m + 0x64, pick([0, 10, 50, r.randint(-50, 200)]))
    if P(0.3):
        rec.i32(p + 0xc00, r.randint(0, 20))
    if P(0.3):
        rec.i8(m + 0x41da8, pick([0, 1, 1]))
    if P(0.3) and nopp:
        k = r.randint(0, nopp - 1)
        rec.i8(p + 0x8df, pick([k, k, 0xff]))
        q = mc.u32(opp + 0x4cc + 4 * k)
        if q and P(0.5):
            rec.i32(p + pick([0x980, 0x984]), q)
            rec.i32(p + pick([0x978, 0x97c]), now - pick([0, 39, 40, 41, 200]))
    if P(0.3):
        rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~0x73f) | pick([0, 1, 2, 4, 6, 8, 0x30, 0x38, 0x100, 0x106, 0x138,
                                                                    0x700, 0x23f, 0x41]))
    for o in (0x9c1, 0x9c0, 0x5b, 0x8ad):
        if P(0.2):
            rec.i8(p + o, pick([0, 1]))
    if P(0.4):
        # where he stands: near a goal, a box, a touch line, the middle
        k = r.random()
        if k < 0.4:
            y = pick([r.randint(0, 460), Lh - r.randint(0, 460)])
            x = cx + r.randint(-260, 260)
        elif k < 0.6:
            x, y = pick([r.randint(0, 200), W - r.randint(0, 200)]), r.randint(0, Lh)
        else:
            x, y = r.randint(0, W), r.randint(0, Lh)
        rec.i32(p + 0x48, x)
        rec.i32(p + 0x4c, y)
    if P(0.3):
        rec.i32(p + 0x84, mc.i32(p + 0x4c) + pick([-1, 0, 1, r.randint(-300, 300)]))
    for t in (team, opp):
        if P(0.25):
            rec.i32(t + 0x578, mc.i32(p + 0x4c) + pick([-150, -151, -149, 150, 151, 99, 100, 101, -100,
                                                         r.randint(-400, 400)]))
    if P(0.3):
        rec.i32(p + 0x34, now + pick([0, 1, 2, 5, 20, -1]))
    if P(0.2):
        rec.i32(p + 0x24, now + pick([0, 1, 2, 5, 20, -3]))
    if P(0.2):
        rec.i8(p + 0x9c4, mc.u8(p + 0x9c4) ^ 0x80)
    if P(0.2):
        rec.i32(m + 0x6d8, pick([0, 1, 5, 10, 11, 20, r.randint(0, 30)]))
    if P(0.2):
        # a foul the referee (MATCH+0x78) has pending
        ref = mc.u32(m + 0x78)
        if ref:
            rec.i32(ref + 0x88, pick([p, pick(w.players)]))
    if P(0.2):
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) ^ 0x20000)
    if P(0.4):
        fuzz_run(rec, r, p)
    if P(0.4):
        fuzz_shot(rec, r, p)
    if P(0.3):
        # comment events lately (MATCH+0x38b70[code] = their tick)
        for c in (0x1f4f, 0x20d3, 0x215a, 0x215b, 0x215c, 0x215d, 0x215e, 0x215f, 0x2160, 0x2161, 0x2162):
            if P(0.3):
                rec.i32(m + 0x38b70 + 4 * c, now - pick([0, 0xf, 0x10, 0x11, 0x9f, 0xa0, 0xa1, 1000]))


def fuzz_run(rec, r, p):
    """The runs (0x190, 0x192, 0x19f): the last order +0x8e4.. like the
    order or one field off, its tick +0x8fc, his place +0x38/+0x3c about
    the target, +0x8d0 / +0x34 about now, the holder +0xac4, the marker
    claim MATCH+0x423dc."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    now = mc.i32(m + 0xb0)
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    if P(0.6):
        rec.i32(p + 0x8f4, mc.i32(p + 0x8cc) if P(0.7) else pick([0x190, 0x192, 0]))
        for d, o in ((0x8e4, 0x8bc), (0x8e8, 0x8c0), (0x900, 0x8d8), (0x8ec, 0x8c4)):
            rec.i32(p + d, mc.i32(p + o) + (pick([1, -1, 5]) if P(0.15) else 0))
        if P(0.3):
            rec.i32(p + 0x8ec, mc.i32(p + 0x8c4) - pick([9, 10, 11, 20]))
        rec.i32(p + 0x8fc, now - pick([0, 31, 32, 33, 100]))
    if P(0.5):
        tx, ty = mc.i32(p + 0x8bc), mc.i32(p + 0x8c0)
        d = pick([0, 5, 19, 20, 21, 60, 100, 101, 150, 400])
        rec.i32(p + 0x38, tx + d)
        rec.i32(p + 0x3c, ty + pick([0, 1, -1]))
    if P(0.5):
        rec.i32(p + 0x34, now + pick([0, 3, 4, 5, 6, 15, 16, 17, 40, -2]))
    if P(0.5):
        rec.i32(p + 0x8d0, now + pick([0, 4, 15, 16, 17, 40, -2]) if P(0.8) else mc.i32(p + 0x34) + pick([-1, 0, 1]))
    if P(0.4):
        rec.i8(p + 0x882, (mc.u8(p + 0x882) & ~1) | pick([0, 1]))
    if P(0.4):
        rec.i8(p + 0xaa7, pick([0, 1]))
    if P(0.5):
        mates, opps = team_players(rec, team), team_players(rec, opp)
        rec.i32(p + 0xac4, pick([0, 0] + ([pick(opps)] * 2 if opps else []) + ([pick(mates)] if mates else [])))
    if P(0.5):
        c = pick(w.players)
        rec.i32(m + 0x423dc, pick([0, p, c]))
        rec.i32(m + 0x423e0, mc.i32(p + 0x8d0) + pick([-1, 0, 1, 20, -20]))
        if P(0.5):
            rec.i32(p + 0xaac, pick([0, c, mc.u32(m + 0x42408)]))
        if P(0.3):
            rec.i32(m + 0x42408, mc.u32(p + 0xaac))
    if P(0.4):
        rec.i32(m + 0x6d8, pick([0, 10, 11, 20, 29, 30, 31, 60, 60, 60]))
        rec.i32(m + 0x6dc, pick([0, 100, 101, 600, 1099, 1100, 1101, 2000, 2000, 2000]))
    if P(0.5):
        # a target at the pitch's edge (the moved target kept on it)
        W, Lh = mc.i32(p + 0x7c), mc.i32(p + 0x78)
        rec.i32(p + 0x8bc, pick([r.randint(0, 3), W - r.randint(0, 3), mc.i32(p + 0x8bc)]))
        rec.i32(p + 0x8c0, pick([r.randint(0, 3), Lh - r.randint(0, 3), mc.i32(p + 0x8c0)]))
    if P(0.3):
        # facing the target straight along the pitch (headings 0 / 0xb4)
        tx, ty = mc.i32(p + 0x8bc), mc.i32(p + 0x8c0)
        y = ty + pick([150, 300, -150, -300])
        for o, v in ((0x48, tx), (0x4c, y), (0x38, tx), (0x3c, y)):
            rec.i32(p + o, v)
        rec.i16(p + 0x58, pick([0, 1, 2, 3, 4, 0xb4, 0xb3, 0xb2, 0xb1, 0xb5, 0xb6, 0xb7, 0x167, 0x166, 0x165]))


def fuzz_shot(rec, r, p):
    """The shots (0x12c..0x13c): the shot's path MATCH+0x1a4.., the second
    ball's state after it (+0x3ef0 / +0x3ef8 / +0x10), +0x8af."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    if P(0.4):
        rec.i8(p + 0x8af, pick([0, 1]))
    if P(0.4):
        # fields the shot clears: the pass record's +0x188 / +0x189, the
        # kicked ball's MATCH+0x42680
        rec.i8(m + 0x188, pick([0, 1]))
        rec.i8(m + 0x189, pick([1, 2]))
        rec.i32(m + 0x42680, pick([p] + w.players))
    if P(0.6):
        Lh, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
        k = r.random()
        if k < 0.35:
            # at a post or the bar
            rec.i32(m + 0x1a4, cx + pick([-41, -40, -39, -38, 38, 39, 40, 41, r.randint(-40, 40)]))
            rec.i32(m + 0x1a8, pick([0, Lh, -1, Lh + 1, -3, Lh + 3]))
            rec.i32(m + 0x1ac, pick([26, 27, 28, 29, r.randint(0, 30)]))
        elif k < 0.6:
            # short of the line: the ball stays in play
            rec.i32(m + 0x1a4, cx + r.randint(-200, 200))
            rec.i32(m + 0x1a8, r.randint(100, Lh - 100))
            rec.i32(m + 0x1ac, pick([0, 0, 5, r.randint(0, 40)]))
        else:
            rec.i32(m + 0x1a4, cx + r.randint(-60, 60))
            rec.i32(m + 0x1a8, pick([0, Lh, r.randint(-20, 20), Lh + r.randint(-20, 20)]))
            rec.i32(m + 0x1ac, pick([0, 10, 20, r.randint(0, 40)]))
        rec.i32(m + 0x1b0, pick([0, 24, 25, 26, 74, 75, r.randint(0, 400)]))
        rec.i32(m + 0x1bc, r.randint(50, 400))
        rec.i32(m + 0x1b4, r.randint(-50, 100))
        rec.i32(m + 0x1c0, r.randint(50, 300))
    if P(0.3):
        # straight at a post or the bar from in front of it: the ball's spot
        # (MATCH+0x6d0.., the second ball's start) and the ball player there
        Lh, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
        x = cx + pick([-40, 40, -39, 39, -41, 41, 0, 10])
        far = P(0.5)
        y = Lh - pick([60, 120, 200]) if far else pick([60, 120, 200])
        for o, v in ((m + 0x6d0, x), (m + 0x6d4, y), (m + 0x6d8, 0), (p + 0x48, x), (p + 0x4c, y)):
            rec.i32(o, v)
        rec.i32(m + 0x423f8, p)
        rec.i32(m + 0x1a4, x)
        rec.i32(m + 0x1a8, Lh + 30 if far else -30)
        rec.i32(m + 0x1ac, pick([0, 5, 20, 27, 28, 30, 40]))
        rec.i32(m + 0x1c0, pick([0, 0, 0, 1, 20]))
        rec.i32(m + 0x1b4, pick([0, -1, 2, 5, 10]))
        rec.i32(m + 0x1bc, pick([100, 150, 200, 300]))
    if P(0.4):
        # team-mates past the far keeper: an offside position
        team = mc.u32(p + 0x6c)
        Lh = mc.i32(p + 0x78)
        up = team == mc.u32(m + 0x5ebc)
        for q in team_players(rec, team):
            if q != p and P(0.3):
                rec.i32(q + 0x4c, Lh - r.randint(0, 80) if up else r.randint(0, 80))
        if P(0.5):
            rec.i32(m + 0x6d4, Lh // 2 + r.randint(-200, 200))
    if P(0.3):
        rec.i8(m + 0x1d8, pick([0, 1]))
        rec.i32(m + 0x1c8, r.randint(-5, 100))
        rec.i32(m + 0x1dc, r.randint(-5, 100))


def gen_case(codes, extra=()):
    def gen(rec, r):
        out = start(rec, r)
        p = pick_player(rec, r)
        if r.random() < 0.3:
            fuzz_head(rec, r, p)
        else:
            # no foul marks: the head only judges
            rec.i8(p + 0x8df, 0xff)
            rec.i8(p + 0x8de, 0xff)
            rec.i8(p + 0x906, 0xff)
        fuzz_case(rec, r, p)
        for f in extra:
            if r.random() < 0.8:
                f(rec, r, p)
        fuzz_code(rec, r, p, codes)
        return out + [probe_call(rec, p)]
    return gen


def gen_cd(rec, r):
    """The keeper's long kick (0xcd, 009418fa..): the version on its gate
    (0xd0..0xd2), the pace +0x8c4 about the 0x8c6280 pace and the fumble
    bound, the target up or down the pitch, his facing +0x50 about the
    target's heading."""
    out = start(rec, r)
    p = pick_player(rec, r)
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    for o in (0x8df, 0x8de, 0x906):
        rec.i8(p + o, 0xff)
    fuzz_case(rec, r, p)
    rec.i32(p + 0x8cc, pick([0xcd, 0xcd, 0xcd, 0xd6]))
    rec.i16(m + 6, pick([0xd0, 0xd1, 0xd2, mc.u16(m + 6)]))
    rec.i32(m + 0x423f8, p)
    sp = mc.i32(p + 0x54)
    rec.i32(p + 0x8c4, pick([0, 20, 50, 80, 100, 120, 150, 200 - sp, r.randint(0, 200 - sp), r.randint(0, 300)]))
    x, y = mc.i32(p + 0x48), mc.i32(p + 0x4c)
    rec.i32(p + 0x8bc, x + r.randint(-60, 60))
    rec.i32(p + 0x8c0, y + pick([1, -1]) * r.randint(150, 700))
    rec.i16(p + 0x50, pick([0, 0xb4, 0x167, 1, 0x2c, 0x2d, 0x2e, 0x86, 0x87, 0x88, 0xe1, 0xe2, r.randint(0, 359)]))
    if r.random() < 0.5:
        rec.i8(p + 0x5b, pick([0, 1]))
    return out + [probe_call(rec, p)]


def fuzz_edge(rec, r, p):
    """The runs' target moved off the pitch's edge: the conditions of the
    0x190 move (a high, hard ball: MATCH+0x6d8 / +0x6dc) and a target on an
    edge or a corner; +0x34 late, a near target for 0x192."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    W, Lh = mc.i32(p + 0x7c), mc.i32(p + 0x78)
    rec.i32(m + 0x6d8, 60)
    rec.i32(m + 0x6dc, 2000)
    rec.i32(p + 0x8bc, pick([r.randint(0, 3), W - r.randint(0, 3), -15, W + 1]))
    rec.i32(p + 0x8c0, pick([r.randint(0, 3), Lh - r.randint(0, 3), -15, Lh + 1]))
    if r.random() < 0.5:
        now = mc.i32(m + 0xb0)
        rec.i32(p + 0x34, now + pick([17, 18, 40]))
        rec.i32(p + 0x38, mc.i32(p + 0x8bc) + pick([0, 5, 19]))
        rec.i32(p + 0x3c, mc.i32(p + 0x8c0))


def fuzz_header(rec, r, p):
    """The header run 0x196 (0094381e..): the ball's height at +0x8d0
    (version 0xdb), the set piece in the air (MATCH+0x42410 a team-mate,
    +0x1ec, +0x128, the kick +0x118 the ball's +0x3f10, +0x14c), the
    opponents' claim MATCH+0x423dc / +0x423e0 about +0x1ec, the targets far
    (over 200) or near; an opponent marked +0x8de who is due (+0x24 / +0x34)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    now = mc.i32(m + 0xb0)
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    mates, opps = team_players(rec, team), team_players(rec, opp)
    ball = mc.u32(m + 0x68)
    if P(0.5):
        rec.i16(m + 6, pick([0xda, 0xdb, 0xdb, mc.u16(m + 6)]))
    if P(0.5):
        t0, t1 = mc.i32(ball + 4), mc.i32(ball + 8)
        t = pick([t0, t1, t0 - 1, t1 + 1, r.randint(t0, max(t0, t1))])
        rec.i32(p + 0x8d0, t)
        if t0 <= t <= t1 and P(0.7):
            rec.i32(ball + 0x58 + 16 * (t - t0) + 8, pick([14, 15, 16, 30]))
    if P(0.7):
        rec.i32(p + 0x8f4, pick([0, 0x196, 0xd2]))
        rec.i32(m + 0x42410, pick([pick(mates), pick(mates), pick(opps), 0]) if mates and opps else 0)
        t = mc.i32(m + 0x1ec) if P(0.3) else pick([-1, 0, now, now + 5])
        rec.i32(m + 0x1ec, t)
        rec.i32(m + 0x128, pick([0x1c2, 0x1c3, 0x1c1, 1000, 0]))
        k = pick([0x6b, 0x66, 0x7d, 0x73, 0x74, 0x10, 0x64])
        rec.i32(m + 0x118, k)
        rec.i32(ball + 0x3f10, k if P(0.8) else 0x10)
        rec.i32(m + 0x14c, 0 if P(0.8) else 1)
        c = pick(opps + mates) if opps else 0
        rec.i32(m + 0x423dc, pick([c, 0, pick(opps) if opps else 0]))
        rec.i32(m + 0x423e0, pick([-1, t - 9, t - 8, t - 8, t - 1, t, t + 8, t + 9]))
        if P(0.4):
            # every gate of the comment open but the claim's tick
            rec.i32(p + 0x8f4, 0)
            if mates and opps:
                rec.i32(m + 0x42410, pick(mates))
                rec.i32(m + 0x423dc, pick(opps))
            rec.i32(m + 0x128, 1000)
            rec.i32(m + 0x118, 0x6b)
            rec.i32(ball + 0x3f10, 0x6b)
            rec.i32(m + 0x14c, 0)
            t = pick([0, now])
            rec.i32(m + 0x1ec, t)
            rec.i32(m + 0x423e0, t + pick([-8, -1, 0, 1, 8]))
        x, y = mc.i32(p + 0x48), mc.i32(p + 0x4c)
        d = pick([199, 200, 201, 260, 50])
        rec.i32(p + 0x8bc, x)
        rec.i32(p + 0x8c0, y + d if y + d < mc.i32(p + 0x78) else y - d)
        q = mc.u32(m + 0x423dc)
        if q:
            qx, qy = mc.i32(q + 0x48), mc.i32(q + 0x4c)
            d = pick([199, 200, 201, 260, 50])
            rec.i32(q + 0x8e4, qx)
            rec.i32(q + 0x8e8, qy + d if qy + d < mc.i32(p + 0x78) else qy - d)
    if P(0.5) and opps:
        k = r.randint(0, len(opps) - 1)
        rec.i8(p + 0x8de, pick([k, k, 0xff, 0x80]))
        q = mc.u32(opp + 0x4cc + 4 * k)
        if q:
            rec.i32(q + 0x24, now + pick([0, 0, 1, -1]))
            rec.i32(q + 0x34, now + pick([0, 1, -1, 5]))
    if P(0.3):
        rec.i32(p + 0xaf8, pick([0, 1]))
        rec.i32(p + 0x894, pick([0, 0, 1]))
        rec.i32(m + 0x5ec4, pick([4, 4, 3]))


def fuzz_misc(rec, r, p):
    """0x258 and 0x19e / 0x1c4: the ball's goal and frame ticks (+0x3ef0,
    +0x10, +0x3ef8) about now + 2, the last kicker MATCH+0x42414 with +0x64
    about 80; the player's +0x64 (a draw over it / 50); the holder
    MATCH+0x42408 winning the ball (+0x8f4, MATCH+0x42420) or with a
    decision due (+0x9c8 / +0x9cc)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    now = mc.i32(m + 0xb0)
    ball = mc.u32(m + 0x68)
    if P(0.6):
        rec.i32(ball + 0x3ef0, pick([0, mc.u32(p + 0x6c), mc.u32(p + 0x70)]))
        rec.i32(ball + 0x10, now + pick([-1, 1, 2, 3, 10]))
        rec.i32(ball + 0x3ef8, pick([-1, now + 1, now + 2, now + 3, now + 10]))
        q = pick(w.players + [0])
        rec.i32(m + 0x42414, q)
        if q:
            rec.i32(q + 0x64, pick([79, 80, 81, 0, 100]))
    if P(0.4):
        rec.i32(p + 0x64, pick([0, 49, 50, 99, 100, 150, 200, r.randint(0, 200)]))
    if P(0.6):
        h = pick(w.players + [0, p])
        rec.i32(m + 0x42408, h)
        if h:
            rec.i32(h + 0x8f4, pick([0, 0, 0xcd, 0xc8]))
            rec.i32(h + 0x9c8, now + pick([0, 1, 2, 5]))
            rec.i8(h + 0x9cc, pick([0, 1]))
            if P(0.3):
                rec.i32(m + 0x42420, h)
    if P(0.3):
        rec.i16(m + 6, pick([0xd1, 0xd2, mc.u16(m + 6)]))


def fuzz_foul(rec, r, p):
    """The restart fouls 0x1f4..0x201 and 0x259..0x25d: the ball's player
    MATCH+0x423f8 (none, him, an opponent), the slots +0x8de / +0x8df (0xff,
    0x80, an opponent, an empty slot), the opponent's +0x8f4 0xd0, the
    player MATCH+0x423e4, the ball's height +0x6d8 about 15, +0x944 about
    now - 8, the decision due (+0x9c8 / +0x9cc) on the 0xd2 gate, where he
    stands (the boxes, the ends, the team's +0x52c)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    now = mc.i32(m + 0xb0)
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    opps = team_players(rec, opp)
    nopp = mc.u8(opp + 0x528)
    if P(0.7):
        rec.i32(m + 0x423f8, pick([0, 0, p] + ([pick(opps)] if opps else [])))
    if P(0.8):
        k = r.randint(0, max(nopp - 1, 0))
        a = pick([k, k, 0xff, 0xff]) if P(0.95) else pick([0x80, 0xfe])
        rec.i8(p + 0x8de, a)
        rec.i8(p + 0x8df, pick([k, 0xff, 0xff]) if a >= 0x80 else pick([k, 0xff]))
        if P(0.12):
            # an empty slot (a fault in the head; the resume probes reach the cases)
            rec.i32(opp + 0x4cc + 4 * k, 0)
        q = mc.u32(opp + 0x4cc + 4 * k)
        if q and P(0.5):
            rec.i32(q + 0x8f4, pick([0xd0, 0xd0, 0xcf, 0xd1, 0]))
    h = mc.u32(m + 0x423f8)
    if h and P(0.5):
        rec.i32(h + 0x8f4, pick([0xd0, 0xd0, 0xcf, 0xd1, 0]))
    if P(0.5):
        rec.i32(m + 0x423e4, pick([0, 0] + w.players))
    if P(0.5):
        rec.i32(m + 0x6d8, pick([14, 15, 16, 0, 40]))
    if P(0.5):
        rec.i32(p + 0x944, now - pick([7, 8, 9, 0, 100]))
    if P(0.5):
        rec.i16(m + 6, pick([0xd1, 0xd2, 0xd3]))
    if P(0.5):
        rec.i32(p + 0x9c8, now + pick([0, 1, 2, 3, 10]))
        rec.i8(p + 0x9cc, pick([0, 0, 1]))
    if P(0.4):
        # a foul pending at the referee (MATCH+0x78 +0x88)
        ref = mc.u32(m + 0x78)
        if ref:
            rec.i32(ref + 0x88, pick([0, 0, p]))
    if P(0.5):
        Lh, W, cx = mc.i32(p + 0x78), mc.i32(p + 0x7c), mc.i32(p + 0x80)
        k = r.random()
        if k < 0.3:
            x, y = cx + r.randint(-230, 230), pick([r.randint(0, 200), Lh - r.randint(0, 200)])
        elif k < 0.6:
            x, y = r.randint(0, W), pick([r.randint(250, 500), Lh - r.randint(250, 500)])
        else:
            x, y = r.randint(0, W), r.randint(0, Lh)
        rec.i32(p + 0x48, x)
        rec.i32(p + 0x4c, y)
        if P(0.3):
            c = mc.u32(team + 0x52c)
            if c:
                rec.i32(c + 0x4c, y + pick([-50, 0, 50, 200, -200]))


def fuzz_save(rec, r, p):
    """The saves 0x2bd..0x2c3: the holder +0xac4 (an opponent with +0x64
    about 20, the ball in hand +0x8a1 / +0x9c0 / +0x9c1, his pressure
    +0x8b0 about 0 / 50 / 100 with +0x9bb set, his place); the ball's
    holder MATCH+0x42408; the shot counted back (the last kicker
    +0x42414 the shooter +0x42420, +0x1d8, the kick +0x3f10 at the shot
    bounds, the frame tick +0x3ef8 about now - 1, the restart spot about
    half +0x1b0 from the target); the player's pressure and +0x9c4."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    now = mc.i32(m + 0xb0)
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    opps, mates = team_players(rec, opp), team_players(rec, team)
    ball = mc.u32(m + 0x68)
    Lh, W, cx = mc.i32(p + 0x78), mc.i32(p + 0x7c), mc.i32(p + 0x80)

    def place(q):
        k = r.random()
        if k < 0.4:
            x, y = cx + r.randint(-230, 230), pick([r.randint(0, 200), Lh - r.randint(0, 200)])
        elif k < 0.7:
            x, y = r.randint(0, W), pick([r.randint(200, 320), Lh - r.randint(200, 320)])
        else:
            x, y = r.randint(0, W), r.randint(0, Lh)
        rec.i32(q + 0x48, x)
        rec.i32(q + 0x4c, y)

    def press(q):
        rec.i8(q + 0x9bb, 1)
        rec.i32(q + 0x8b0, pick([0, 0, 1, 30, 31, 49, 50, 99, 100, 101, r.randint(0, 200)]))
    if P(0.7) and opps:
        q = pick(opps)
        rec.i32(p + 0xac4, pick([q, q, q, 0, p] + ([pick(mates)] if mates else [])))
        q = mc.u32(p + 0xac4)
        if q and q != p:
            rec.i32(q + 0x64, pick([19, 20, 21, 0, 5]))
            for o in (0x8a1, 0x9c0, 0x9c1):
                rec.i8(q + o, pick([0, 0, 1]))
            if P(0.7):
                press(q)
            if P(0.7):
                place(q)
            if P(0.3):
                # 120 from his own goal (+0x5b picks the end) with his
                # pressure about 100: the bounds of the save's mark
                d = pick([119, 120, 120, 121])
                own = mc.i32(q + 0x78) - d if mc.u8(q + 0x5b) else d
                rec.i32(q + 0x48, mc.i32(q + 0x80) + pick([0, 0, 1, -1]))
                rec.i32(q + 0x4c, own)
                rec.i8(q + 0x9bb, 1)
                rec.i32(q + 0x8b0, pick([99, 100, 100, 101]))
    if P(0.6):
        h = pick(opps + mates + [0, 0]) if opps else 0
        rec.i32(m + 0x42408, h)
        if h:
            for o in (0x9c0, 0x9c1):
                rec.i8(h + o, pick([0, 0, 1]))
            if P(0.7):
                press(h)
            if P(0.7):
                place(h)
    if P(0.6):
        k = pick(w.players + [0])
        rec.i32(m + 0x42414, k)
        rec.i32(m + 0x42420, k if P(0.8) else pick(w.players))
        rec.i8(m + 0x1d8, pick([0, 0, 1]))
        rec.i32(ball + 0x3f10, pick([0x12b, 0x12c, 0x130, 0x13c, 0x13d, 0x12c, 0x13c]))
        rec.i32(ball + 0x3ef8, pick([-1, -1, now - 2, now - 1, now, now + 1]))
        rec.i32(ball + 0x3ef0, pick([0, 0, team, opp]))
        x0, y0 = mc.i32(m + 0x6d0), mc.i32(m + 0x6d4)
        d = pick([0, 10, 100, 300])
        rec.i32(m + 0x1a4, x0 + d)
        rec.i32(m + 0x1a8, y0)
        rec.i32(m + 0x1b0, pick([2 * d, 2 * d + 1, 2 * d + 2, 2 * d - 1, 2 * d - 2, r.randint(0, 600)]))
        if P(0.3):
            # 6d0 negative: the rounding of the halved +0x1b0
            rec.i32(m + 0x1b0, pick([-1, -2, -3]))
    if P(0.5):
        press(p)
    if P(0.4):
        rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) ^ pick([0x4000, 0x1000, 0x4000]))
    if P(0.4):
        rec.i32(p + 0xbd0, r.randint(0, 20))
        rec.i32(p + 0xba8, r.randint(0, 20))
    if P(0.4):
        place(p)
    if P(0.3):
        c = mc.u32(team + 0x52c)
        if c:
            rec.i32(c + 0x4c, mc.i32(p + 0x4c) + pick([-50, 0, 50, 200, -200]))
    if P(0.3):
        ref = mc.u32(m + 0x78)
        if ref:
            rec.i32(ref + 0x88, pick([0, 0, p]))


def fuzz_keep(rec, r, p):
    """The keeper with the ball (0x2bd / 0x2bf / 0x2c0, 00944bbd..): the
    set piece MATCH+0x1ec about now (-5..9) with +0x144, +0x1f5, his
    distances to goal about 100 / 150 / 180, +0x9c1, the quick throw's
    MATCH+0x18c about 10000 less his pressure squared, +0x8c8 about a
    draw of 1000, +0x54 0, +0x64, +0x9bc, the ball's +0x6d8, +0x34c,
    +0xbd0, his pressure (+0x8b0, the nearest opponent +0x8b4 and its
    +0x64, the count +0x8b8), the opponents' +0x530 man."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    now = mc.i32(m + 0xb0)
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    opps = team_players(rec, opp)
    Lh, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
    if P(0.5):
        rec.i32(m + 0x1ec, now + pick([-5, -4, -3, 0, 7, 8, 9]))
        rec.i8(m + 0x144, pick([0, 1, 1]))
    if P(0.4):
        rec.i8(m + 0x1f5, pick([0, 1]))
    if P(0.5):
        # straight out from his goal (+0x5b picks the end)
        d = pick([99, 100, 101, 149, 150, 151, 179, 180, 181, 119, 120, 121, r.randint(0, 400)])
        far = P(0.3)
        own = (Lh - d if mc.u8(p + 0x5b) else d) if not far else (d if mc.u8(p + 0x5b) else Lh - d)
        rec.i32(p + 0x48, cx + pick([0, 0, 0, r.randint(-150, 150)]))
        rec.i32(p + 0x4c, own)
    if P(0.4):
        rec.i8(p + 0x9c1, pick([0, 0, 1]))
    if P(0.5):
        rec.i8(p + 0x9bb, 1)
        pf = pick([0, 0, 1, 9, 10, 11, 30, 50, 75, 76, 100, r.randint(0, 120)])
        rec.i32(p + 0x8b0, pf)
        rec.i8(p + 0x8b8, pick([0, 1, 2, 3]))
        if opps:
            q = pick(opps)
            rec.i32(p + 0x8b4, q)
            if P(0.5):
                rec.i32(q + 0x64, pick([29, 30, 31, 0, 100]))
            if P(0.4):
                rec.i32(q + 0x48, mc.i32(p + 0x48) + pick([0, 10, 29, 30, 31, 100]))
                rec.i32(q + 0x4c, mc.i32(p + 0x4c))
        if P(0.5):
            rec.i32(m + 0x18c, 10000 - pf * pf + pick([-1, 0, 1, 1, 500, -500]))
    if P(0.4):
        rec.i32(p + 0x8c8, pick([0, 1, 500, 999, 1000, 1001, r.randint(-500, 1500)]))
    if P(0.2):
        rec.i32(p + 0x54, 0)
    if P(0.4):
        rec.i32(p + 0x64, pick([0, 1, 2, 10, 20, r.randint(0, 200)]))
    if P(0.3):
        rec.i32(p + 0x9bc, r.randint(-500, 1500))
    if P(0.3):
        rec.i32(m + 0x6d8, pick([0, 1, 5, 10, r.randint(0, 40)]))
    if P(0.3):
        rec.i32(p + 0x34c, r.randint(0, 20))
        rec.i32(p + 0xbd0, pick([0, 1, 20, 28, 29, 30, r.randint(0, 40)]))
    if P(0.3):
        rec.i32(m + 0x6dc, pick([0, 3, 4, 400, 1000, r.randint(0, 3000)]))
    if P(0.4):
        rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) ^ 0x4000)
    if P(0.3):
        q = mc.u32(opp + 0x530)
        if q:
            rec.i32(q + 0x4c, mc.i32(p + 0x4c) + pick([-60, -1, 0, 1, 60, 300]))
    if P(0.4) and opps:
        # an opponent holds the ball after a set piece just now (0x2bf / 0x2c0)
        h = pick(opps)
        rec.i32(m + 0x42408, h)
        rec.i32(m + 0x1ec, now + pick([-4, 0, 8]))
        rec.i8(m + 0x144, 1)
        for o in (0x9c0, 0x9c1):
            rec.i8(h + o, pick([0, 1]))
        if P(0.5):
            rec.i32(h + 0x48, mc.i32(p + 0x48) + r.randint(-100, 100))
            rec.i32(h + 0x4c, mc.i32(p + 0x4c) + r.randint(-100, 100))
        if P(0.5):
            rec.i8(h + 0x9bb, 1)
            rec.i32(h + 0x8b0, pick([0, 49, 50, 51, 100]))
    if P(0.2):
        rec.i32(team + 0x52c, p)
    if P(0.3):
        rec.i8(p + 0x882, mc.u8(p + 0x882) ^ 1)
    if P(0.2):
        # straight out from the far goal (toGoal with the far end)
        d = pick([119, 120, 121, 60])
        rec.i32(p + 0x48, cx)
        rec.i32(p + 0x4c, d if mc.u8(p + 0x5b) else Lh - d)


# Resume probes: enter at a label with a fuzzed frame and registers, then
# run to the frontier. They reach the cases without the head (and paths
# the head rarely leaves); the registers are random or the head's
# constants (esi -1, edi 0x1c2).
def gen_resume(label, codes, extra=()):
    def gen(rec, r):
        out = start(rec, r)
        p = pick_player(rec, r)
        w, mc = rec.w, rec.mc
        fuzz_case(rec, r, p)
        for f in extra:
            if r.random() < 0.8:
                f(rec, r, p)
        if codes:
            rec.i32(p + 0x8cc, r.choice(codes))
        fr = bytearray(FRAME - 0x10)
        for o in range(0x10, FRAME, 4):
            v = r.choice([0, 0, 1, r.randint(-5, 40), r.randint(0, 0x7fff), r.getrandbits(32)])
            fr[o - 0x10:o - 0x10 + 4] = (v & 0xffffffff).to_bytes(4, 'little')
        rec.put(w.dump + 0x10, bytes(fr))
        call = probe_call(rec, p, RESUME)
        rec.i32(w.dump + 0x80, label)
        regs = [r.getrandbits(32), -1 if r.random() < 0.6 else r.getrandbits(32),
                0x1c2 if r.random() < 0.6 else r.getrandbits(32), mc.u32(p + 0x8cc), mc.u32(p + 0x8cc),
                r.getrandbits(32)]
        for k, v in enumerate(regs):
            rec.i32(w.dump + 0x84 + 4 * k, v)
        return out + [call]
    return gen


GROUPS = {}
for _k in range(0, 40, 3):
    GROUPS[f'm4-p3a-head-{_k:02d}'] = (act_world(_k), gen_head, 0.1)
# Codes by case label (the switch at 0093f786).
CASES = {
    'kick': [0x64, 0x66, 0x67, 0x68, 0x6b, 0x6c, 0x6d, 0x73, 0x74, 0x78, 0x79, 0x7a, 0x7b, 0x7c, 0x7d,
             0x72, 0x69, 0x6a, 0x75, 0x76, 0x77, 0x6e, 0x6f, 0x70, 0x71, 1, 2, 4],
    'keeper': [0xc8, 0xc9, 0xca, 0xcb, 0x191, 0xcd, 0xd4, 0xd5, 0xd6, 0xcd, 0xd6],
    'shot': list(range(0x12c, 0x13d)),
    'run': [0x190, 0x190, 0x192, 0x192, 0x19f, 0x19f, 0x19c],
    'edge': [0x190, 0x192],
    'run3': [0x1a1, 0x1a3, 0x1a5, 0x1a9, 0x197, 0x198, 0x199, 0x19a, 0x1a0, 0x1a2, 0x1aa, 0x19d, 0x19d, 0x19b,
             0x19b, 0x1b1],
    'header': [0xd2, 0x196, 0x196, 0x196],
    'misc': [0x1e1, 0x258, 0x258, 0x258, 0x19e, 0x19e, 0x1c4, 0x19e],
    'foul': [0x1f4, 0x1f5, 0x1f6, 0x1f7, 0x1f8, 0x1f9, 0x1fa, 0x1fb, 0x1fc, 0x1fd, 0x1fe, 0x1ff, 0x201],
    'save': [0x2bd, 0x2be, 0x2bf, 0x2c0, 0x2c1, 0x2c2, 0x2c3, 0x2c3, 0x2c4, 0x2bc],
    'misc2': [0x259, 0x25a, 0x25a, 0x25c, 0x25d, 0x25d],
    'run2': [0x1a4, 0x1ac, 0x1a6, 0x1a6, 0x194, 0x1ab, 0x1ad, 0x1af, 0x193, 0x1a7, 0x1a7, 0x1a7],
}
# Fuzzers a group of cases runs on top of fuzz_case.
EXTRA = {'shot': (fuzz_shot,), 'run': (fuzz_run,), 'edge': (fuzz_run, fuzz_edge), 'run2': (fuzz_run, fuzz_edge),
         'run3': (fuzz_run, fuzz_edge, fuzz_header), 'header': (fuzz_run, fuzz_header, fuzz_edge),
         'misc': (fuzz_run, fuzz_header, fuzz_misc), 'foul': (fuzz_foul,), 'misc2': (fuzz_foul,),
         'save': (fuzz_save, fuzz_shot, fuzz_keep), 'keep': (fuzz_save, fuzz_keep)}
for _name, _codes in CASES.items():
    for _k in range(1, 40, 4):
        GROUPS[f'm4-p3a-{_name}-{_k:02d}'] = (act_world(_k), gen_case(_codes, EXTRA.get(_name, ())), 0.1)
for _k in range(2, 40, 8):
    GROUPS[f'm4-p3a-cd-{_k:02d}'] = (act_world(_k), gen_cd, 0.1)
RESUME_AT = {
    0x93f786: [],
}
for _i, _label in enumerate(sorted(RESUME_AT)):
    GROUPS[f'm4-p3a-r{_label:06x}'] = (act_world((7 * _i) % 40), gen_resume(_label, RESUME_AT[_label]), 0.15)
# Resume probes at the switch with the codes of a later group and its
# fuzzers (the head leaves these codes and fields alone there).
RESUME_SWITCH = {'foul': CASES['foul'] + CASES['misc2'], 'save': CASES['save'], 'save3': [0x2c3],
                 'keep': [0x2bd, 0x2bf, 0x2c0]}
EXTRA['save3'] = EXTRA['save']
for _name, _codes in RESUME_SWITCH.items():
    for _k in range(3, 40, 6):
        GROUPS[f'm4-p3a-rs-{_name}-{_k:02d}'] = (act_world(_k), gen_resume(0x93f786, _codes, EXTRA[_name]), 0.1)


def fuzz_tier(rec, r, p):
    """The keeper's tiers with the ball (00945ba7 / 00945f45 / 00946346):
    +0x8c8 about the draws of 50 and -100..25, his pressure (+0x8b0 with
    +0x9bb, the count +0x8b8) about 0, +0x54 about 100, the dribble
    draw's terms (+0x6dc, +0x9bc, the ball's height +0x6d8, +0xbd0,
    +0x34c, +0x9c4 bit 0x4000), +0x882 bit 0, his place about his end's
    0x1c2 / 300 lines, his heading +0x50."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    Lh, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
    if P(0.8):
        rec.i32(p + 0x8c8, pick([-101, -100, -99, -50, -1, 0, 1, 24, 25, 26, 49, 50, 51, 60, 100,
                                 r.randint(-150, 150)]))
    if P(0.7):
        rec.i8(p + 0x9bb, 1)
        rec.i32(p + 0x8b0, pick([0, 0, 1, 2, 10, 24, 25, 26, 50, 75, 100, r.randint(0, 120)]))
        rec.i8(p + 0x8b8, pick([0, 0, 1, 2, 3]))
    if P(0.5):
        rec.i32(p + 0x54, pick([0, 99, 100, 101, 150, r.randint(0, 200)]))
    if P(0.4):
        rec.i32(m + 0x6dc, pick([0, 50, 100, 400, r.randint(0, 2000)]))
    if P(0.4):
        rec.i32(p + 0x9bc, pick([-2000, -500, 0, 500, 1000, 2000, r.randint(-3000, 3000)]))
    if P(0.4):
        rec.i32(m + 0x6d8, pick([0, 0, 1, 3, 5, 10]))
    if P(0.5):
        rec.i32(p + 0xbd0, pick([0, 1, 5, 10, 20, 28, 29, 30, r.randint(0, 40)]))
        rec.i32(p + 0x34c, pick([0, 1, 5, 10, 20, r.randint(0, 40)]))
    if P(0.4):
        rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) ^ pick([0x4000, 0x1000, 0x5000]))
    if P(0.4):
        rec.i8(p + 0x882, mc.u8(p + 0x882) ^ 1)
    if P(0.2):
        rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~0x6) | pick([0, 2, 4, 6]))
    if P(0.5):
        d = pick([299, 300, 301, 449, 450, 451, 100, 200, 600, r.randint(0, Lh)])
        rec.i32(p + 0x48, cx + pick([0, 0, r.randint(-300, 300)]))
        rec.i32(p + 0x4c, Lh - d if mc.u8(p + 0x5b) else d)
    if P(0.5):
        rec.i16(p + 0x50, r.randint(0, 359))
    if P(0.15):
        # in the box he attacks (the far end)
        d = r.randint(5, 150)
        rec.i32(p + 0x48, cx + r.randint(-150, 150))
        rec.i32(p + 0x4c, d if mc.u8(p + 0x5b) else Lh - d)
    if P(0.3):
        # the +0xb8c / +0xb90 rolls of 0
        rec.i32(p + 0xb8c, pick([-2, -2, 0, 3, r.randint(0, 20)]))
        rec.i32(p + 0xb90, pick([-5, -5, 0, 3, r.randint(0, 20)]))


def _untemper(y):
    """The RANDOM's state cell that tempers to y (the inverse of
    groups_p3c3._temper before its top bit is dropped)."""
    def un_right(v, k):
        out = v
        for _ in range(32 // k + 1):
            out = v ^ (out >> k)
        return out & 0xffffffff

    def un_left(v, k, mask):
        out = v
        for _ in range(32 // k + 1):
            out = v ^ ((out << k) & mask)
        return out & 0xffffffff
    y = un_right(y, 18)
    y = un_left(y, 15, 0xefc60000)
    y = un_left(y, 7, 0x9d2c5680)
    return un_right(y, 11)


@functools.lru_cache(maxsize=None)
def _cell_between(n, k):
    """A state cell whose draw is k below n and k + 1 below n + 1."""
    from groups_p3c3 import _temper
    y = -(-((k + 1) << 31) // (n + 1))
    assert (y * n) >> 31 == k and (y * (n + 1)) >> 31 == k + 1, (n, k)
    c = _untemper(y)
    assert _temper(c) == y
    return c


def same_draws(rec, r, cell, k=48):
    """The next k draws of the match RANDOM all from one state cell."""
    st = rec.w.match + MATCH_RANDOM + 4
    idx = r.randint(k + 1, 624)
    rec.i32(st + 0x9c0, idx)
    for j in range(k):
        rec.i32(st + 4 * (idx - 1 - j), cell)


def lines(rec, r, p):
    """Commentary lines 0x2200 (the keeper) and 0x21fd (the head's last
    kicker +0x30) allowed now and then: lines on, his flags 0x38, +0xb74
    over 70, +0xa8c over 8000 / 0x26ac, the kicker's +0xb74..+0xb80."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    rec.i8(m + 0x41da8, 1)
    rec.i16(p + 0x882, mc.u16(p + 0x882) | pick([8, 0x10, 0x20]))
    rec.i32(p + 0xb74, pick([0x46, 0x47, 0x60]))
    rec.i32(p + 0xa8c, pick([7999, 8000, 9000, 9500]))
    for q in w.players:
        if q != p and r.random() < 0.8:
            rec.i32(q + 0xb74, 0x20)
    k = mc.u32(m + 0x42414)
    if k:
        for o in (0xb74, 0xb78, 0xb7c, 0xb80):
            rec.i32(k + o, pick([5, 8, 15, 20]))
        rec.i32(k + 0xa8c, pick([0x2327, 0x2328, 0x26ac, 9000]))


def fuzz_gk(rec, r, p):
    """The keeper's goal kick (0x322, 00946bd9): the version about 0xd3 /
    0xd5, the teams' +0x580 about 0, the last kicker MATCH+0x42674, the
    ball player +0x423f8, +0x64, the ball's spot in or out of the box he
    attacks, the shot (MATCH+0x1a0 about 0x138..0x13b, the ball's frame
    tick +0x3ef8 about now, +0x3ef0 untouched), the comment's distance
    times +0x6dc about 4000 / 7000 (+0x6d8 about 15), the ball's +0x3f06
    and +0x40 about 120 past an end, +0x1b0 about 80, the ball's +0x10
    about -1, the referee's pending foul, MATCH+0x6c8 bit 17."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    now = mc.i32(m + 0xb0)
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    ball = mc.u32(m + 0x68)
    Lh, W, cx = mc.i32(p + 0x78), mc.i32(p + 0x7c), mc.i32(p + 0x80)
    if P(0.6):
        rec.i16(m + 6, pick([0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xdb]))
    for t in (team, opp):
        if P(0.5):
            rec.i32(t + 0x580, pick([-3, -2, -1, 0, 1, 2, 3, r.randint(-500, 500)]))
    if P(0.4):
        rec.i32(m + 0x42674, pick([0, p] + w.players))
    if P(0.5):
        rec.i32(m + 0x423f8, pick([0, 0, p, pick(w.players)]))
    if P(0.4):
        rec.i32(p + 0x64, pick([0, 1, 2, 5, 6, 7, r.randint(0, 100)]))
    if P(0.5):
        k = r.random()
        if k < 0.5:
            y = pick([r.randint(20, 150), Lh - r.randint(20, 150)])
            x = cx + r.randint(-150, 150)
        else:
            x, y = r.randint(0, W), r.randint(0, Lh)
        rec.i32(m + 0x6d0, x)
        rec.i32(m + 0x6d4, y)
    if P(0.6):
        rec.i32(ball + 0x3ef0, pick([0, 0, 0, team]))
    if P(0.6):
        rec.i32(m + 0x1a0, pick([0x137, 0x138, 0x139, 0x13a, 0x13b, 0x13c, 0x12c]))
        rec.i32(ball + 0x3ef8, pick([-1, -1, -2, now - 1, now, now + 1]))
    if P(0.3):
        ref = mc.u32(m + 0x78)
        if ref:
            rec.i32(ref + 0x88, pick([0, 0, p]))
    if P(0.3):
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) ^ 0x20000)
    if P(0.6):
        # across from the spot by dd (on the pitch) with +0x6dc f
        f = pick([10, 20, 25, 50, 100])
        rec.i32(m + 0x6dc, f)
        h = pick([0, 0, 15, 16, 20])
        rec.i32(m + 0x6d8, h)
        dd = pick([4000, 7000, 4000 + f, 7000 + f, r.randint(0, 9000)]) // f + pick([-1, 0, 1, 0])
        dd = max(dd - max(h - 15, 0), 0)
        x0 = mc.i32(m + 0x6d0)
        x = x0 - dd if x0 - dd >= 0 else x0 + dd
        if 0 <= x <= W:
            rec.i32(p + 0x48, x)
    if P(0.5):
        rec.i8(ball + 0x3f06, pick([0, 1]))
    if P(0.5):
        rec.i32(ball + 0x40, pick([-121, -120, -119, Lh + 119, Lh + 120, Lh + 121, r.randint(-200, Lh + 200)]))
    if P(0.3):
        rec.i8(p + 0x5b, pick([0, 1]))
    if P(0.4):
        rec.i32(m + 0x1b0, pick([0x4f, 0x50, 0x51, r.randint(0, 600)]))
        rec.i32(m + 0x1b8, r.randint(-50, 300))
    if P(0.4):
        rec.i32(ball + 0x10, pick([-2, -1, 0, 1]))
    if P(0.4):
        rec.i8(m + 0x1d8, pick([0, 1]))
    if P(0.4):
        rec.i32(p + 0x344, pick([-1, 0, 5, r.randint(0, 20)]))
    if P(0.3):
        # a long kick across the pitch from near a touch line (it goes out
        # short of the ends): a ball player so his +0x50 is the heading
        rec.i32(m + 0x6dc, pick([800, 1500, 3000]))
        rec.i32(m + 0x423f8, p)
        side = pick([0, 1])
        x = pick([20, 40]) if side else W - pick([20, 40])
        for o in (p + 0x48, m + 0x6d0):
            rec.i32(o, x)
        h = pick([268, 270, 272]) if side else pick([88, 90, 92])
        rec.i16(p + 0x50, h)
        rec.i16(ball + 0x3eec, h)
        rec.i32(ball + 0x3ef0, 0)
    if P(0.3):
        lines(rec, r, p)
    if P(0.5):
        # the kick's heading (his +0x50 with a ball player, else the
        # ball's +0x3eec): across the pitch now and then, so it goes out
        # over a touch line short of the end
        h = pick([90, 270, 80, 100, 260, 280, 0, 180, r.randint(0, 359)])
        rec.i16(p + 0x50, h)
        rec.i16(ball + 0x3eec, h)
    if P(0.4):
        # the distance comment exactly on its bounds: no ball player, no
        # shot, the spot dd across from him with +0x6dc f, dd * f (plus
        # the height over 15) 4000 / 7000 or one off
        rec.i32(m + 0x423f8, 0)
        rec.i32(m + 0x1a0, 0x12c)
        rec.i32(ball + 0x3ef0, 0)
        # (the distance 1, so +0x6dc is the product itself)
        rec.i32(m + 0x6dc, pick([3999, 4000, 4001, 6999, 7000, 7001]))
        h, dd = pick([(0, 1), (15, 1), (16, 0), (0, 1)])
        rec.i32(m + 0x6d8, h)
        x0 = r.randint(1, W - 1)
        rec.i32(m + 0x6d0, x0)
        rec.i32(p + 0x48, x0 + pick([dd, -dd]))


def gen_tier(label, codes=(0x2bd, 0x2bf, 0x2c0), extra=()):
    """Resume at a tier label with ebx (the keeper's base) and the frame's
    +0x28 (its cap) and +0x20 (the head's draw) about the bounds."""
    base = gen_resume(label, codes, extra + (fuzz_tier,))

    def gen(rec, r):
        out = base(rec, r)
        w = rec.w
        pick = r.choice
        rec.i32(w.dump + 0x20, pick([0, 0, 1, r.randint(1, 200)]))
        rec.i32(w.dump + 0x28, pick([0x2bd, 0x2bf, 50, 100, 101, 150, 300, r.randint(-50, 800)]))
        rec.i32(w.dump + 0x84, pick([0x2bd, 0x2c0, 0, 100, 101, 150, r.randint(-200, 800)]))
        rec.i32(w.dump + 0x94, out[-1][1])      # ecx: the player, as every jump here has it
        return out
    return gen


TIERS = [0x945ba7, 0x945f45, 0x946346, 0x945d5a, 0x94614f, 0x94651b]
for _i, _label in enumerate(TIERS):
    for _k in range(_i % 4, 40, 8):
        GROUPS[f'm4-p3a-t{_label:06x}-{_k:02d}'] = (act_world(_k), gen_tier(_label, extra=(fuzz_keep,)), 0.1)

def fuzz_mid(rec, r, p):
    """The keeper with the ball after the quick throw (0094548e, 009455cf,
    009457a6) on its bounds: his y 299 / 300 / 301 from his own goal
    line (MATCH+0x5ebc his team: own end at 0), his pressure about 10
    and under 0x4b, the count +0x8b8 0 / 1, the nearest opponent's +0x64
    about 30, +0x882 bit 0 clear, in the box he attacks or not, the
    rollBa0 draw (+0x818 + +0xba0 - 8) on 5 / 6 from one RANDOM cell."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    opps = team_players(rec, opp)
    Lh, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
    own = mc.u32(m + 0x5ebc) == team
    if P(0.5):
        d = pick([299, 300, 301, 299, 300, 301, 449, 450, 451])
        rec.i32(p + 0x4c, d if own else Lh - d)
        rec.i32(p + 0x48, cx + r.randint(-200, 200))
    elif P(0.4):
        # in the box he attacks (the far end)
        d = r.randint(10, 150)
        rec.i32(p + 0x4c, Lh - d if own else d)
        rec.i32(p + 0x48, cx + r.randint(-150, 150))
    rec.i8(p + 0x9bb, 1)
    rec.i32(p + 0x8b0, pick([9, 10, 11, 9, 10, 11, 1, 50, 75, 76]))
    rec.i8(p + 0x8b8, pick([0, 1, 1, 2]))
    if opps:
        q = pick(opps)
        rec.i32(p + 0x8b4, q)
        rec.i32(q + 0x64, pick([29, 30, 31]))
    if P(0.7):
        rec.i16(p + 0x882, mc.u16(p + 0x882) & ~1)
    if P(0.5):
        rec.i32(p + 0x54, pick([0, 50, 100]))
    if P(0.4):
        n = pick([10, 12, 20])
        k = pick([5, 6, 5, 6, 4])
        rec.i8(p + 0x818, 8)
        rec.i32(p + 0xba0, n)
        same_draws(rec, r, _cell_between(n, k))


def gen_mid(label):
    """A resume at a keeper mid-label with fuzz_mid's bounds last."""
    base = gen_tier(label, extra=(fuzz_keep,))

    def gen(rec, r):
        out = base(rec, r)
        fuzz_mid(rec, r, out[-1][1])
        rec.i32(rec.w.dump + 0x20, r.choice([0, 1, 1, 50]))
        return out
    return gen


for _label in (0x94548e, 0x9455cf, 0x9457a6):
    for _k in range(1, 40, 8):
        GROUPS[f'm4-p3a-m{_label:06x}-{_k:02d}'] = (act_world(_k), gen_mid(_label), 0.1)


def fuzz_2be(rec, r, p):
    """The save held (0x2be, 009467c3): the nearest opponent +0x8b4 (its
    +0x64 about 20 / 30, its shirt +0x830 like +0x8df or not), the noted
    slots +0x8df / +0x8e0 (0xff, an opponent's slot, a bad one), the
    holder MATCH+0x42408 of either side."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    opps, mates = team_players(rec, opp), team_players(rec, team)
    nopp = mc.u8(opp + 0x528)
    if P(0.7) and opps:
        q = pick(opps)
        rec.i8(p + 0x9bb, 1)
        rec.i32(p + 0x8b4, q)
        rec.i32(q + 0x64, pick([19, 20, 21, 29, 30, 31, 0, 50]))
    if P(0.7) and nopp:
        k = r.randint(0, nopp - 1)
        q = mc.u32(p + 0x8b4)
        same = mc.u8(q + 0x830) if q else k
        rec.i8(p + 0x8df, pick([0xff, 0xff, k, same]))
        rec.i8(p + 0x8e0, pick([0xff, 0xff, r.randint(0, nopp - 1), same]))
    if P(0.4):
        rec.i32(m + 0x42408, pick([0] + opps + mates))


def fuzz_corner(rec, r, p):
    """The save out for a corner (0x2bc, 009471fc): +0x8a2, the ball's
    +0x3ef0 the opponents (or not), the keeper about his line (50 across,
    30 deep), the shot (MATCH+0x1a0 a header or not, the ball's heading
    +0x3eec about 50 from MATCH+0x1c6, its +0x10 about now + 1..3), the
    kicker before +0x42410, +0x8f4 a run or a throw."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    now = mc.i32(m + 0xb0)
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    ball = mc.u32(m + 0x68)
    Lh, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
    if P(0.4):
        rec.i8(p + 0x8a2, pick([0, 0, 1]))
    if P(0.6):
        rec.i32(ball + 0x3ef0, pick([opp, opp, 0, team]))
    if P(0.6):
        # he and the spot about the line 0x8c54d0 gives (to the spot (2)
        # halves the way)
        own = lambda d: d if mc.u8(p + 0x5b) else Lh - d
        dx, dd = pick([-51, -50, -49, 0, 49, 50, 51, r.randint(-200, 200)]), pick([-30, -29, 0, 29, 30, 31, r.randint(0, 100)])
        rec.i32(p + 0x48, cx + dx)
        rec.i32(p + 0x4c, own(dd))
        if P(0.7):
            rec.i32(m + 0x6d0, cx + dx + pick([0, 0, 1, -1, 2]))
            rec.i32(m + 0x6d4, own(dd) + pick([0, 0, 1, -1, 2]))
    if P(0.6):
        rec.i32(m + 0x1a0, pick([0x132, 0x133, 0x134, 0x135, 0x136, 0x137, 0x138, 0x12c]))
        h0 = r.randint(0, 359)
        rec.i16(m + 0x1c6, h0)
        rec.i16(ball + 0x3eec, (h0 + pick([49, 50, 51, -49, -50, -51, 0, 180, r.randint(0, 359)])) % 360)
        if P(0.2):
            rec.i16(ball + 0x3eec, pick([0x8000 + 10, 0xffff, 0x8100]))
    if P(0.5):
        rec.i32(ball + 0x10, now + pick([0, 1, 2, 3, 4, -1]))
    if P(0.4):
        rec.i32(m + 0x42410, pick([0, pick(w.players)]))
        if P(0.5):
            rec.i32(m + 0x42414, 0)
    if P(0.4):
        rec.i32(p + 0x8f4, pick([0x1c4, 0x19e, 0x19f, 0x190, 0x191, 0x192, 0x1c3, 0]))


def fuzz_catch(rec, r, p):
    """The keeper's catches (0x384..0x386): the version about 0xd1 / 0xd2 /
    0xdb, the ball player MATCH+0x423f8 (an opponent near our goal, in
    the box, pressed about 0 / 100, in hand) or none with +0x906 an
    opponent's slot (its +0x8a6 1 or not), +0x8de, +0x9d0 6, the
    referee's pending foul, +0x8c8 about the draws of 500 / 300 / 100,
    +0xbd0, MATCH+0x1f5, his heading to the far end and pressure about
    30, the rolls +0xbdc / +0xbb8 / +0x344."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    opps, mates = team_players(rec, opp), team_players(rec, team)
    nopp = mc.u8(opp + 0x528)
    Lh, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
    if P(0.6):
        rec.i16(m + 6, pick([0xd0, 0xd0, 0xd1, 0xd2, 0xd3, 0xda, 0xdb, 0xdc]))
    if P(0.7):
        h = pick([0, 0] + opps + mates) if opps else 0
        rec.i32(m + 0x423f8, h)
        if h:
            if P(0.6):
                d = pick([60, 119, 120, 121, 200, 299, 300, 301, r.randint(0, Lh)])
                rec.i32(h + 0x48, cx + r.randint(-150, 150))
                rec.i32(h + 0x4c, Lh - d if mc.u8(h + 0x5b) else d)
            if P(0.6):
                rec.i8(h + 0x9bb, 1)
                rec.i32(h + 0x8b0, pick([0, 0, 1, 99, 100, 101, 50]))
            for o in (0x9c0, 0x9c1):
                if P(0.3):
                    rec.i8(h + o, pick([0, 1]))
            if P(0.3):
                rec.i32(h + 0x344, pick([-1, 0, 5, 20]))
                rec.i32(h + 0xbb8, pick([-2, 0, 5, 20]))
    if P(0.3):
        lines(rec, r, p)
    if P(0.5) and nopp:
        k = r.randint(0, nopp - 1)
        rec.i8(p + 0x906, pick([k, k, 0xff, 0x80, pick([nopp, 15, 20])]))
        q = mc.u32(opp + 0x4cc + 4 * k)
        if q:
            rec.i8(q + 0x8a6, pick([0, 1, 1]))
            if P(0.4):
                rec.i32(q + 0x344, pick([-1, 0, 5, 20]))
                rec.i32(q + 0xbb8, pick([-2, 0, 5, 20]))
    if P(0.3) and nopp:
        # no ball player, +0x906 a man, the version about 0xdb and his
        # +0x8a6 1 or not (0x384 clears +0x906 for 0 from 0xdb)
        rec.i16(m + 6, pick([0xda, 0xdb, 0xdb, 0xdc]))
        rec.i32(m + 0x423f8, 0)
        k = r.randint(0, nopp - 1)
        rec.i8(p + 0x906, k)
        q = mc.u32(opp + 0x4cc + 4 * k)
        if q:
            rec.i8(q + 0x8a6, pick([0, 1, 2]))
    if nopp:
        # (the original reads the slot before the first for 0xff)
        rec.i8(p + 0x8de, r.randint(0, nopp - 1))
    if P(0.3):
        rec.i32(p + 0x9d0, pick([6, 6, 5, 0]))
    if P(0.3):
        ref = mc.u32(m + 0x78)
        if ref:
            rec.i32(ref + 0x88, pick([0, 0, p]))
    if P(0.7):
        rec.i32(p + 0x8c8, pick([0, 50, 99, 100, 101, 299, 300, 301, 499, 500, 501, r.randint(-100, 700)]))
    if P(0.4):
        rec.i32(p + 0xbd0, pick([-2, -2, 0, 5, 20]))
    if P(0.3):
        rec.i8(m + 0x1f5, pick([0, 1]))
    if P(0.5):
        rec.i8(p + 0x9bb, 1)
        rec.i32(p + 0x8b0, pick([0, 29, 30, 31, 100]))
    if P(0.4):
        far = 0 if mc.u8(p + 0x5b) else Lh
        rec.i16(p + 0x58, pick([0, 0xb4, r.randint(0, 359)]))
        rec.i32(p + 0x48, cx + pick([0, r.randint(-200, 200)]))
        rec.i32(p + 0x4c, abs(far - pick([60, 120, 300])))
    if P(0.3):
        rec.i32(p + 0xbdc, pick([0, 5, 20]))
        rec.i32(p + 0xbb8, pick([-2, 0, 5, 20]))
    if P(0.3):
        rec.i32(p + 0x9c4, mc.u32(p + 0x9c4) ^ 0x4000)
    if P(0.3):
        rec.i8(p + 0x882, mc.u8(p + 0x882) ^ 1)
    if P(0.2):
        # +0x9d0 6: the second, empty effort still caps a man at +0x10 4
        rec.i32(p + 0x9d0, pick([6, 7]))
        rec.i8(p + 0x10, 4)
        rec.i16(p + 0x800, pick([10, 50]))
        rec.i32(p + 0xb4, pick([2000, 6000, 9000]))
    if P(0.25):
        # every draw from one cell: the draw of 300 at k (301 at k + 1)
        # and +0x8c8 about it
        n = pick([0x12c, 0x1f4, 0x64])
        k = r.randint(3, n - 3)
        same_draws(rec, r, _cell_between(n, k))
        rec.i32(p + 0x8c8, k + pick([0, 1, 1, 2]))


def gen_resume_heads(label, codes, extra):
    """gen_resume with the head's frame kept sane: +0x30 / +0x38 (the last
    kicker and the shooter when it ran) players or 0, +0x2c / +0x14 /
    +0x18 small."""
    base = gen_resume(label, codes, extra)

    def gen(rec, r):
        out = base(rec, r)
        w, mc, m = rec.w, rec.mc, rec.w.match
        pick = r.choice
        rec.i32(w.dump + 0x30, pick([0, mc.u32(m + 0x42414), pick(w.players)]))
        rec.i32(w.dump + 0x38, pick([0, mc.u32(m + 0x42420), pick(w.players)]))
        for o in (0x14, 0x18, 0x2c):
            rec.i32(w.dump + o, pick([0, 1, 2, 5, r.randint(0, 100)]))
        return out
    return gen


def fuzz_kk(rec, r, p):
    """The restarts 0x320..0x326 (0094852a, 0094898d, 00948a87): the last
    kicker MATCH+0x42414 the shooter +0x42420 or not (+0xb20, his counts
    with the ball +0x3ef0 and +0x1d8), the shot (+0x1a0, the ball's
    +0x3ef8 about now), no last kicker with the ball in flight, +0x6dc
    about 400 and the restart tick +0x42688 about now - 8, the version
    about 0xd1 / 0xd5 / 0xdb, the ball's +0x10 about -1, +0x8c8 about a
    draw of 300."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    now = mc.i32(m + 0xb0)
    ball = mc.u32(m + 0x68)
    team = mc.u32(p + 0x6c)
    if P(0.6):
        rec.i16(m + 6, pick([0xd0, 0xd1, 0xd2, 0xd4, 0xd5, 0xd6, 0xda, 0xdb, 0xdc]))
    if P(0.6):
        k = pick(w.players + [0, 0])
        rec.i32(m + 0x42414, k)
        rec.i32(m + 0x42420, k if P(0.7) else pick(w.players + [0]))
    if P(0.5):
        rec.i32(m + 0x1a0, pick([0x137, 0x138, 0x139, 0x13a, 0x13b, 0x13c]))
        rec.i32(ball + 0x3ef8, pick([-1, -1, -2, now - 1, now, now + 1]))
    if P(0.5):
        rec.i8(m + 0x1d8, pick([0, 0, 1]))
    if P(0.5):
        rec.i32(ball + 0x3ef0, pick([0, 0, team, mc.u32(p + 0x70)]))
    if P(0.5):
        rec.i32(m + 0x6dc, pick([0x18f, 0x190, 0x191, 600, 100]))
        rec.i32(m + 0x42688, pick([now - 9, now - 8, now - 7, now, now - 100]))
    if P(0.3):
        rec.i32(ball + 0x10, pick([-2, -1, 0, now + 5]))
    if P(0.3):
        # the shot's morale constants apart (0xa0e84 is 0x322's)
        rec.i32(m + 0xa0e84, pick([-30, 5]))
        rec.i32(m + 0xa0e88, pick([-20, 10]))
    if P(0.3):
        rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) ^ 0x20000)
    if P(0.3):
        ref = mc.u32(m + 0x78)
        if ref:
            rec.i32(ref + 0x88, pick([0, 0, p]))
    if P(0.5):
        n = 0x12c
        k = r.randint(3, n - 3)
        same_draws(rec, r, _cell_between(n, k))
        rec.i32(p + 0x8c8, k + pick([0, 1, 1, 2]))
    elif P(0.5):
        rec.i32(p + 0x8c8, pick([0, 150, 299, 300, 301, 500]))


def fuzz_runs(rec, r, p):
    """The runs (0x3e8..0x3eb 00948d88 / 00948ec9, the 0x44c.. / 0x4b0..
    codes 0094905c / 00948f97): the target +0x8bc / +0x8c0 within about
    20 of his +0x38 / +0x3c or near the pitch's edges, the order +0x8f4 /
    +0x900 / +0x8ec as +0x8cc / +0x8d8 / +0x8c4 or not, MATCH+0xc8, the
    height +0x6d8 about a draw of 20 and +0x6dc about a draw of 1000 plus
    100 (one cell for all draws), the +0xba4 roll, his +0x34 and the
    ball's +0x10 about now + 16."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    now = mc.i32(m + 0xb0)
    ball = mc.u32(m + 0x68)
    Lh, W = mc.i32(p + 0x78), mc.i32(p + 0x7c)
    if P(0.6):
        x0, y0 = mc.i32(p + 0x38), mc.i32(p + 0x3c)
        dx = r.randint(-12, 12)
        dy = pick([20 - abs(dx), 19 - abs(dx), 21 - abs(dx), r.randint(-8, 8)]) * pick([1, -1])
        rec.i32(p + 0x8bc, x0 + dx)
        rec.i32(p + 0x8c0, y0 + dy)
    elif P(0.5):
        rec.i32(p + 0x8bc, pick([0, 3, 9, W - 3, W, r.randint(0, W)]))
        rec.i32(p + 0x8c0, pick([0, 3, 9, Lh - 3, Lh, r.randint(0, Lh)]))
    if P(0.7):
        rec.i32(p + 0x8f4, mc.i32(p + 0x8cc) if P(0.8) else 0)
        rec.i32(p + 0x900, mc.i32(p + 0x8d8) if P(0.7) else mc.i32(p + 0x8d8) + 1)
        sp = mc.i32(p + 0x8c4)
        rec.i32(p + 0x8ec, pick([sp - 20, sp - 21, sp - 19, sp, sp + 5]))
    if P(0.5):
        rec.i32(m + 0xc8, pick([0, 1, 2, 9, 10, 40, r.randint(0, 100)]))
    if P(0.5):
        rec.i32(p + 0x34, now + pick([0, 10, 15, 16, 17, 30]))
        rec.i32(ball + 0x10, now + pick([10, 16, 17, 18, 40, 0]))
    if P(0.5):
        # every draw from one cell: draws of 20 at k, of 1000 at k'
        n, k = pick([(0x14, r.randint(1, 18)), (0x3e8, r.randint(1, 998))])
        same_draws(rec, r, _cell_between(n, k))
        if n == 0x14:
            rec.i32(m + 0x6d8, k + pick([0, 1, 1, 2]))
            rec.i32(m + 0x6dc, pick([2000, 50]))
        else:
            rec.i32(m + 0x6d8, 30)
            rec.i32(m + 0x6dc, k + 0x64 + pick([0, 1, 1, 2]))
    elif P(0.5):
        rec.i32(m + 0x6d8, pick([0, 5, 19, 20, 25]))
        rec.i32(m + 0x6dc, pick([100, 600, 1100, 2000]))
    if P(0.4):
        rec.i32(p + 0xba4, pick([-5, 0, 1, 10, 20]))
    if P(0.25):
        # 0x3e9: the target moved onto the pitch's edges: one cell for all
        # draws (the move k - 10 of a draw of 20 at k), the +0xba4 roll
        # always 0, the height and +0x6dc over their draws
        k = r.randint(1, 18)
        same_draws(rec, r, _cell_between(20, k))
        rec.i32(p + 0xba4, pick([-10, -9]))
        rec.i32(m + 0x6d8, 25)
        rec.i32(m + 0x6dc, 1200)
        v = k - 10
        for o, hi in ((0x8bc, W), (0x8c0, Lh)):
            edge = pick([0, hi])
            rec.i32(p + o, edge - v + pick([-1, 0, 0, 1]))
    if P(0.25):
        # 0x948f97 / 0x94905c on the same order within 20: +0x8d8 / +0x900
        # and +0x8c4 against +0x8ec plus 20
        x0, y0 = mc.i32(p + 0x38), mc.i32(p + 0x3c)
        rec.i32(p + 0x8bc, x0 + r.randint(-9, 9))
        rec.i32(p + 0x8c0, y0 + r.randint(-9, 9))
        rec.p3a_same_order = True        # +0x8f4 set to the code (gen_runs)
        rec.i32(p + 0x900, mc.i32(p + 0x8d8) + pick([0, 0, 1]))
        rec.i32(p + 0x8fc, mc.i32(p + 0x8d8) + pick([1, 2]))
        sp = mc.i32(p + 0x8c4)
        rec.i32(p + 0x8ec, sp - pick([19, 20, 21, 22]))


def fuzz_hold(rec, r, p):
    """0xd0 / 0xd1 / 0x7d0 (00949109): the ball held (+0x8a1) or not, a
    ball player MATCH+0x423f8, his +0x54 about 50, the target."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    rec.i8(p + 0x8a1, pick([0, 1, 1]))
    if P(0.5):
        rec.i32(m + 0x42680, pick(w.players))
    if P(0.6):
        rec.i32(m + 0x423f8, pick([0, 0, p, pick(w.players)]))
    if P(0.5):
        rec.i32(p + 0x54, pick([0, 49, 50, 51, 120]))
    # (the target on the pitch: a ball played off it beeps)
    Lh, W = mc.i32(p + 0x78), mc.i32(p + 0x7c)
    clamp = lambda v, hi: max(0, min(hi, v))
    if P(0.6):
        rec.i32(p + 0x8bc, clamp(mc.i32(p + 0x48) + r.randint(-300, 300), W))
        rec.i32(p + 0x8c0, clamp(mc.i32(p + 0x4c) + r.randint(-300, 300), Lh))
    else:
        rec.i32(p + 0x8bc, clamp(mc.i32(p + 0x8bc), W))
        rec.i32(p + 0x8c0, clamp(mc.i32(p + 0x8c0), Lh))


# Later codes (defined after their fuzzers): through the head and resumed
# at the switch.
LATER = {'gk': ([0x322], (fuzz_save, fuzz_gk)), 'hk': ([0x323], (fuzz_save, fuzz_gk)), 'cn': ([0x2bc], (fuzz_save, fuzz_corner)),
         'sv2': ([0x2be, 0x2be, 0x2be, 0x2c1, 0x2c2, 0x2c4], (fuzz_save, fuzz_keep, fuzz_2be)),
         'ct': ([0x384, 0x385, 0x386], (fuzz_save, fuzz_catch)),
         'kk': ([0x320, 0x321, 0x324, 0x324, 0x325, 0x326], (fuzz_save, fuzz_gk, fuzz_kk)),
         'c7': ([0x387], (fuzz_save, fuzz_catch)),
         'rn': ([0x3e8, 0x3e9, 0x3e9, 0x3ea, 0x3eb, 0x44c, 0x457, 0x4b0, 0x4b8, 0x514, 0x51b, 0x578, 0x57e, 0x5dc,
                 0x5df, 0x641, 0x643, 0x646, 0x6a4, 0x6aa, 0x708, 0x70e, 0x4b0, 0x578, 0x641], (fuzz_runs,)),
         'hd': ([0xd0, 0xd1, 0x7d0], (fuzz_hold,))}


def gen_whole(rec, r):
    """The whole function, no probe (every label ported but the error log
    at 009491e6): any code, the head fuzzed now and then and one or two of
    the case fuzzers."""
    out = start(rec, r)
    p = pick_player(rec, r)
    if r.random() < 0.3:
        fuzz_head(rec, r, p)
    fuzz_case(rec, r, p)
    fs = [fuzz_save, fuzz_keep, fuzz_2be, fuzz_gk, fuzz_corner, fuzz_catch, fuzz_kk, fuzz_runs, fuzz_hold]
    for f in r.sample(fs, r.choice([0, 1, 2])):
        f(rec, r, p)
    rec.i32(p + 0x8cc, r.choice(CODES))
    rec.p2l2_mask = officials(rec)
    return out + [(ACT410, p, [])]


for _k in range(2, 40, 5):
    GROUPS[f'm4-p3a-whole-{_k:02d}'] = (act_world(_k), gen_whole, 0.1)
def gen_runs(codes, extra):
    """gen_case, then +0x8f4 the code picked last when fuzz_runs asks."""
    base = gen_case(codes, extra)

    def gen(rec, r):
        rec.p3a_same_order = False
        out = base(rec, r)
        p = out[-1][1]
        if rec.p3a_same_order:
            rec.i32(p + 0x8f4, rec.mc.i32(p + 0x8cc))
        return out
    return gen


for _name, (_codes, _extra) in LATER.items():
    for _k in range(1, 40, 4):
        _gen = gen_runs(_codes, _extra) if _name == 'rn' else gen_case(_codes, _extra)
        GROUPS[f'm4-p3a-{_name}-{_k:02d}'] = (act_world(_k), _gen, 0.1)
    if _name == 'hd':
        # (a resume with a random esi plays the ball with it as the
        # height and pace: the original's path plot then runs on and on)
        continue
    for _k in range(3, 40, 6):
        GROUPS[f'm4-p3a-rs-{_name}-{_k:02d}'] = (act_world(_k), gen_resume_heads(0x93f786, _codes, _extra), 0.1)



# ---- P3-A5: the branch directions and mutation gaps left open ---------------
# The error log's sub-switch bounds (0x948f51, 0x948f83, 0x9490ed): codes
# between the jump tables' ranges.
X5_BAD = [0x57f, 0x5db, 0x6ab, 0x707, 0x70f, 0x76b]
FEET = 0x00dbf120               # ball-at-feet offsets per heading (0x3c-byte rows)


def feet(rec, q):
    """The offset distanceTo(.., 1) takes off for q's heading."""
    mc = rec.mc
    o = FEET + 0x3c * mc.i16(q + 0x50)
    return mc.i32(o), mc.i32(o + 4)


def fuzz_x5head(rec, r, p):
    """Fouled by the opponent in slot +0x8de (0093ea55..): a foul code and
    its injury draw of 1 (MATCH+0xa0d94 and MATCH+0x64 so the first draw is
    of 1), the opposing manager's +0x878 bit 0 and draws of 1 (+0x354,
    +0x364), the opposing count +0x528 0 now and then, the fouler's +0x77c
    far below 0 and his +0x8f4 0xd0."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    opp = mc.u32(p + 0x70)
    n = mc.i32(opp + 0x568)
    if n <= 0:
        return
    k = r.randint(0, min(n, 11) - 1)
    q = mc.u32(opp + 0x4cc + 4 * k)
    if not q:
        return
    code = pick([0x1f7, 0x1fa, 0x1fd, 0x1f8, 0x1f5, 0x1fd, 0x1f7, 0x1fb, 0x1fc])
    rec.i32(p + 0x8cc, code)
    rec.i8(p + 0x8de, k)
    rec.i8(p + 0x8df, 0xff)
    rec.i32(p + 0xc00, 0)
    base, kk, m64 = {0x1f7: (0, 1, 30), 0x1fa: (0, 2000, 30), 0x1fd: (0, 5000, 30), 0x1f8: (800, 1, 799),
                     0x1f5: (10000, 1, 9999), 0x1fb: (0, 1, 30), 0x1fc: (0, 1, 30)}[code]
    if P(0.8):
        rec.i32(m + 0xa0d94, kk)
        rec.i32(m + 0x64, m64)
    mgr = mc.u32(opp + 0x444)
    if mgr:
        rec.i8(mgr + 0x878, (mc.u8(mgr + 0x878) & ~1) | pick([0, 0, 1]))
        if P(0.7):
            rec.i32(mgr + 0x354, pick([1, 1, 0, 2]))
            rec.i32(mgr + 0x364, pick([1, 1, 0, 2]))
    if P(0.2):
        rec.i8(opp + 0x528, 0)
    if P(0.5):
        rec.i32(q + 0x77c, pick([-200, -150, -100, -60, -40, 10]))
    if P(0.5):
        rec.i32(q + 0x8f4, 0xd0)
        if P(0.5):
            # in the box he attacks (farBox), or not
            own = mc.u32(m + 0x5ebc) == mc.u32(q + 0x6c)
            Lh, cx = mc.i32(q + 0x78), mc.i32(q + 0x80)
            d = pick([30, 100, 170, 179, 181, 250])
            rec.i32(q + 0x4c, Lh - d if own else d)
            rec.i32(q + 0x48, cx + r.randint(-120, 120))
    if P(0.3):
        # the time-waster mark +0x906 on an empty slot of the list
        rec.i8(p + 0x906, min(n + pick([0, 1]), 0x7f))
        rec.i8(p + 0x907, 0xff)


def gen_x5head(rec, r):
    """The head's foul by the opponent in +0x8de with many draws 0."""
    out = scripted_draws(rec, r, MATCH_RANDOM, k=48, zero=r.choice([0.3, 0.5, 0.7]))
    p = pick_player(rec, r)
    if r.random() < 0.5:
        fuzz_head(rec, r, p)
    fuzz_case(rec, r, p)
    fuzz_x5head(rec, r, p)
    return out + [probe_call(rec, p)]


def fuzz_x5keep(rec, r, p):
    """The keeper's comment lists (0x940312 / 0x940b9b / 0x941217): lines
    on, the referee not stopping, no pull mark, no punt and no fumble, his
    flags +0x882, +0x9c1, his place and the target anywhere; for 0xd5 the
    last order 0xd5 and the pull ticks +0x978 / +0x97c about now - 40."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    now = mc.i32(m + 0xb0)
    Lh, W = mc.i32(p + 0x78), mc.i32(p + 0x7c)
    rec.i8(m + 0x41da8, 1)
    ref = mc.u32(m + 0x78)
    if ref:
        rec.i32(ref + 0x88, 0)
    rec.i8(p + 0x8df, 0xff)
    rec.i32(p + 0x980, 0)
    rec.i32(p + 0x984, 0)
    rec.i32(p + 0x8c8, pick([0, 100, 500]))
    rec.i32(p + 0x8c4, pick([0, 10, 50]))
    rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~0x7f) | pick([0, 1, 2, 4, 6, 8, 0x10, 0x20, 0x38, 0x40, 0x60,
                                                           0x46, 0x3e, 0x66, 0x7e]))
    rec.i8(p + 0x9c1, pick([0, 0, 1]))
    for o, hi in ((0x48, W), (0x4c, Lh), (0x8bc, W), (0x8c0, Lh), (0x80, W)):
        if P(0.8):
            rec.i32(p + o, pick([r.randint(0, hi), r.randint(0, 120), hi - r.randint(0, 120),
                                 r.randint(hi // 3, 2 * hi // 3)]))
    for t in (mc.u32(p + 0x6c), mc.u32(p + 0x70)):
        if P(0.5):
            rec.i32(t + 0x578, mc.i32(p + 0x4c) + pick([-200, -151, -150, -99, 0, 99, 100, 151, 300]))
    for c, age in ((0x1f4e, 0x10), (0x1f4f, 0x10), (0x20d3, 0x10), (0x20d1, 0x10), (0x215a, 0xa0), (0x215b, 0xa0),
                   (0x215c, 0xa0), (0x215d, 0xa0), (0x215e, 0xa0), (0x215f, 0xa0), (0x2160, 0xa0), (0x2161, 0xa0),
                   (0x2162, 0xa0)):
        if P(0.3):
            rec.i32(m + 0x38b70 + 4 * c, now - age + pick([-1, 0, 1, 1]))   # recentEvent: said lately or not
    if P(0.3):
        # an earlier pull by a shirt like +0x8df (0xff), its tick about now - 40
        opps = team_players(rec, mc.u32(p + 0x70))
        if opps:
            q = pick(opps)
            rec.i8(q + 0x830, 0xff)
            o, t = pick([(0x980, 0x978), (0x984, 0x97c)])
            rec.i32(p + o, q)
            rec.i32(p + t, now - pick([0x27, 0x28, 0x29]))
    if P(0.5):
        rec.i32(p + 0x8f4, pick([0xd5, 0xd5, 0xd0, 0]))
    if P(0.6):
        rec.i32(p + 0x978, now - pick([0x27, 0x28, 0x29, 0]))
        rec.i32(p + 0x97c, now - pick([0x27, 0x28, 0x29, 100]))


def fuzz_x5run(rec, r, p):
    """The runs' near edges: 0x192 the last order exactly the order with
    +0x882 bit 0 (0x942ad9) and a stop near or far; 0x19b the target 19 /
    20 / 21 off by |dx| + |dy| with |dx| or |dy| 1 (0x943657); 0x19e /
    0x1c4 / 0x19f a claimant with his place and heading the player's
    (distanceTo with the feet against his) or far, +0x34 at +0x8d0."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    now = mc.i32(m + 0xb0)
    c = mc.i32(p + 0x8cc)
    rec.i32(p + 0x8c4, pick([0, 20, mc.i32(p + 0x8c4)]))          # (no fumble)
    tx, ty = mc.i32(p + 0x8bc), mc.i32(p + 0x8c0)
    if c == 0x192:
        rec.i16(p + 0x882, mc.u16(p + 0x882) | 1)
        rec.i8(p + 0xaa7, pick([0, 0, 1]))
        rec.i32(p + 0x8f4, c)
        for d, o in ((0x8e4, 0x8bc), (0x8e8, 0x8c0), (0x900, 0x8d8), (0x8ec, 0x8c4)):
            rec.i32(p + d, mc.i32(p + o))
        rec.i32(p + 0x8fc, now - pick([0, 5, 0x1f, 0x20, 0x21]))
        d = pick([0, 5, 0x13, 0x14, 50, 0x64, 0x65, 200])
        rec.i32(p + 0x38, tx + d)
        rec.i32(p + 0x3c, ty)
        rec.i32(p + 0x34, now + pick([4, 5, 6, 20]))
    elif c == 0x19b:
        rec.i16(p + 0x882, mc.u16(p + 0x882) & ~1)
        a, b = pick([1, -1, 0, 2]), pick([18, 19, 20, 21]) * pick([1, -1])
        if P(0.5):
            a, b = b, a
        rec.i32(p + 0x38, tx - a)
        rec.i32(p + 0x3c, ty - b)
    else:
        q = pick([x for x in w.players if x != p] or [0])
        if not q:
            return
        rec.i32(m + 0x423dc, q)
        t = mc.i32(p + 0x8d0)
        rec.i32(m + 0x423e0, t + pick([0, 0, 1]))
        rec.i32(p + 0xaac, 0)
        rec.i32(p + 0x34, t - pick([0, 1, 0, -1]))
        if P(0.7):
            for o in (0x48, 0x4c):
                rec.i32(q + o, mc.i32(p + o))
            rec.i16(q + 0x50, mc.i16(p + 0x50))
        else:
            rec.i32(q + 0x48, mc.i32(p + 0x48) + pick([300, -300]))


def fuzz_x5hdr(rec, r, p):
    """The header duel comment (0x9438de..) with every gate open: the claim
    tick +-8 / +-9 of MATCH+0x1ec and both targets 199 / 200 / 201 from the
    feet (+0x882 bit 0 set, so the target stays)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    now = mc.i32(m + 0xb0)
    team, opp = mc.u32(p + 0x6c), mc.u32(p + 0x70)
    mates, opps = team_players(rec, team), team_players(rec, opp)
    ball = mc.u32(m + 0x68)
    if not (mates and opps):
        return
    rec.i16(m + 6, pick([0xdb, 0xdc, 0xd9]))
    rec.i16(p + 0x882, mc.u16(p + 0x882) | 1)
    rec.i32(p + 0x8f4, 0)
    rec.i32(m + 0x42410, pick(mates))
    q = pick(opps)
    rec.i32(m + 0x423dc, q)
    rec.i32(m + 0x128, 1000)
    rec.i32(m + 0x118, 0x6b)
    rec.i32(ball + 0x3f10, 0x6b)
    rec.i32(m + 0x14c, 0)
    t = pick([0, now, now + 3])
    rec.i32(m + 0x1ec, t)
    rec.i32(m + 0x423e0, t + pick([-9, -8, 8, 9, 0]))
    Lh = mc.i32(p + 0x78)
    for who, ox, oy in ((p, 0x8bc, 0x8c0), (q, 0x8e4, 0x8e8)):
        fx, fy = feet(rec, who)
        x, y = mc.i32(who + 0x48), mc.i32(who + 0x4c)
        d = pick([199, 200, 201, 200])
        rec.i32(who + ox, x + fx)
        rec.i32(who + oy, y + fy + d if 0 <= y + fy + d < Lh else y + fy - d)


def fuzz_x5draw(rec, r, p):
    """Draw bounds from one RANDOM cell: 0x94381e (0xd2 / 0x196, +0x882
    bit 0 clear) the draw of 1000 at k against +0x6dc - 100 (a draw of 999
    is k - 1); 0x943d3b (0x19e / 0x1c4) the draw of +0x64 / 50 (51, the
    draw k + 1) against TEMP_A k (+0xb8c -2, +0xba4 40)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    c = mc.i32(p + 0x8cc)
    rec.i32(p + 0x8c4, 0)                                        # (no fumble)
    if c in (0xd2, 0x196):
        k = r.randint(2, 997)
        same_draws(rec, r, _cell_between(999, k - 1))
        rec.i16(p + 0x882, mc.u16(p + 0x882) & ~1)
        rec.i32(m + 0x6d8, 1000)
        rec.i32(p + 0xb94, -1)
        rec.i32(m + 0x6dc, k + 100 + pick([0, 0, 0, 1, -1]))
    else:
        k = r.randint(1, 48)
        same_draws(rec, r, _cell_between(50, k))
        rec.i32(p + 0x64, 2550)
        rec.i32(p + 0xb8c, -2)
        rec.i32(p + 0xba4, 40 + pick([0, 0, 1]))


X5_EQ = {}


def _sqrt_mod32(v):
    """An x with x * x = v (mod 2^32), or None."""
    v &= 0xffffffff
    if v == 0:
        return 0
    s = 0
    while v % 4 == 0:
        v //= 4
        s += 1
    if v % 2 == 0 or v % 8 != 1:
        return None
    x = 1                                   # lift a root of x^2 = v mod 2^k
    for k in range(3, 33 - 2 * s):
        if (x * x - v) % (1 << (k + 1)):
            x += 1 << (k - 1)
    x &= (1 << (32 - s)) - 1
    return (x << s) & 0xffffffff if (x * x - v) % (1 << (32 - 2 * s)) == 0 else None


def gen_x5eq(rec, r):
    """The quick throw's gate MATCH+0x18c > 10000 - pressure^2 (0x94538d) on
    its bound: a keeper case (0x2bd / 0x2bf / 0x2c0, his cached pressure
    +0x8b0 with +0x9bb set); when the last such case reached the compare,
    the same case again with +0x8b0 a root of 10000 - MATCH+0x18c (mod
    2^32) plus 0 / 1."""
    from unicorn import UC_HOOK_CODE
    from unicorn.x86_const import UC_X86_REG_EAX
    st = X5_EQ.setdefault(id(rec), {'seed': None, 'eax': None, 'hooked': False})
    if not st['hooked']:
        def hook(uc, a, size, _):
            st['eax'] = uc.reg_read(UC_X86_REG_EAX)
        rec.mc.uc.hook_add(UC_HOOK_CODE, hook, begin=0x94538d, end=0x94538d)
        st['hooked'] = True
    again = st['eax'] is not None and st['seed'] is not None and r.random() < 0.9
    seed = st['seed'] if again else r.getrandbits(32)
    eax = st['eax']
    st['eax'] = None
    st['seed'] = None if again else seed
    rr = __import__('random').Random(seed)
    out = gen_resume(0x93f786, [0x2bd, 0x2bf, 0x2c0], (fuzz_save, fuzz_keep))(rec, rr)
    p = out[-1][1]
    rec.i8(p + 0x9bb, 1)
    rec.i16(p + 0x882, rec.mc.u16(p + 0x882) & ~1)
    rec.i8(p + 0x9c1, 0)
    rec.i8(rec.w.match + 0x1f5, 0)
    if again:
        x = _sqrt_mod32(10000 - (eax if eax < 1 << 31 else eax - (1 << 32)))
        rec.i32(p + 0x8b0, ((x if x is not None else rr.randint(0, 120)) + r.choice([0, 0, 1])) & 0xffffffff)
    else:
        rec.i32(p + 0x8b0, rr.randint(0, 120))
    return out


def gen_x5mid(rec, r):
    out = gen_mid(0x9457a6)(rec, r)
    p = out[-1][1]
    if r.random() < 0.6:
        rec.i32(p + 0x54, r.choice([101, 120, 150, 300]))
    if r.random() < 0.3:
        rec.i32(rec.w.match + 0x42408, 0)
    if r.random() < 0.4:
        # +0x882 bit 0 and no pressure: the last kicker MATCH+0x42420 of either side (0x9457ba..)
        rec.i16(p + 0x882, rec.mc.u16(p + 0x882) | 1)
        rec.i8(p + 0x9bb, 1)
        rec.i32(p + 0x8b0, 0)
        rec.i32(rec.w.match + 0x42420, r.choice(rec.w.players))
    return out


def gen_x5case(codes, extra):
    """gen_case with the code picked first, so the fuzzers see it."""
    def gen(rec, r):
        out = start(rec, r)
        p = pick_player(rec, r)
        for o in (0x8df, 0x8de, 0x906):
            rec.i8(p + o, 0xff)
        fuzz_case(rec, r, p)
        rec.i32(p + 0x8cc, r.choice(codes))
        for f in extra:
            f(rec, r, p)
        return out + [probe_call(rec, p)]
    return gen


def fuzz_x5shot(rec, r, p):
    """The shot's path (0x9421aa: the second ball MATCH+0x6c from
    MATCH+0x6d0.. to MATCH+0x1a4..) just wide of a post, so it passes near
    the frame (+0x3ef4 at 0..40) without a hit or a goal."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    b2 = mc.u32(m + 0x6c)
    if not b2:
        return
    L, cx = mc.i32(b2 + 0x20), mc.i32(b2 + 0x28)
    far = r.random() < 0.5
    rec.i32(m + 0x6d0, cx + r.randint(-120, 120))
    rec.i32(m + 0x6d4, L - r.randint(60, 250) if far else r.randint(60, 250))
    rec.i32(m + 0x6d8, pick([0, 0, 5]))
    rec.i32(m + 0x1a4, cx + pick([1, -1]) * r.randint(33, 46))
    rec.i32(m + 0x1a8, L + r.randint(5, 40) if far else -r.randint(5, 40))
    rec.i32(m + 0x1ac, pick([0, 5, 10, 20, 30, 40]))
    rec.i32(m + 0x1bc, pick([40, 60, 90, 120, 160]))
    rec.i32(m + 0x1b4, pick([-1, 0, 2, 5]))


def fuzz_x5sc(rec, r, p):
    """The restart shot's comment (0x94852a: 0x320 / 0x321 / 0x324 with
    the head's last kicker): MATCH+0x1a0 a shot kind it comments on, the
    kicker a player of either side, lines on, the ball's place and the
    shot's distance and pressure over their thresholds, his shot history."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    k = pick(w.players)
    rec.i32(m + 0x42414, k)
    rec.i32(m + 0x42420, k if r.random() < 0.5 else pick(w.players))
    rec.i32(m + 0x1a0, pick([0x12c, 0x130, 0x134, 0x137, 0x13c]))
    rec.i8(m + 0x41da8, 1)
    rec.i32(m + 0x1b0, pick([0, 20, 60, 99, 100, 150, 300]))
    rec.i32(m + 0x1b8, pick([0, 20, 60, 120]))
    rec.i32(m + 0x1d4, pick([0, 3, 10]))
    rec.i32(k + 0x93c, pick([0, 1, 2, 3, 5]))
    for o in (0x1cc, 0x1d0):
        rec.i32(m + o, mc.i32(k + (0x48 if o == 0x1cc else 0x4c)) + r.randint(-200, 200))
    # the chance's value (008d2980) on its line thresholds: the defending
    # keeper's slot MATCH+4 * (0x108fb - team+0x27) set, the team's base
    # +0x580 / +0x584 over 5000 or not
    team = mc.u32(k + 0x6c)
    slot = m + 4 * (0x108fb - mc.i8(team + 0x27))
    if mc.u32(slot) == 0 and r.random() < 0.8:
        others = [q for q in w.players if mc.u32(q + 0x6c) != team]
        if others:
            rec.i32(slot, pick(others))
    rec.i32(team + 0x580, pick([0, 3001, 5001, 6000, 9000]))
    rec.i32(team + 0x584, pick([0, 0, 3]))


for _k in (3, 21):
    GROUPS[f'm4-p3a-x5bad-{_k:02d}'] = (act_world(_k), gen_case(X5_BAD), 0.05)
for _k in range(2, 40, 9):
    GROUPS[f'm4-p3a-x5hd-{_k:02d}'] = (act_world(_k), gen_x5head, 0.1)
    GROUPS[f'm4-p3a-x5kc-{_k:02d}'] = (act_world(_k), gen_x5case([0xc8, 0xcb, 0xc8, 0xd5, 0xd5], (fuzz_x5keep,)), 0.1)
    GROUPS[f'm4-p3a-x5rn-{_k:02d}'] = (act_world(_k), gen_x5case([0x192, 0x19b, 0x19e, 0x1c4, 0x19f],
                                                                   (fuzz_run, fuzz_x5run)), 0.1)
    GROUPS[f'm4-p3a-x5hr-{_k:02d}'] = (act_world(_k), gen_x5case([0x196], (fuzz_run, fuzz_header, fuzz_x5hdr)), 0.1)
    GROUPS[f'm4-p3a-x5dr-{_k:02d}'] = (act_world(_k), gen_x5case([0xd2, 0x196, 0x19e, 0x1c4], (fuzz_x5draw,)), 0.1)
    GROUPS[f'm4-p3a-x5eq-{_k:02d}'] = (act_world(_k), gen_x5eq, 0.1)
def fuzz_x5null(rec, r, p):
    """An empty slot of the opposing list named by a mark, no ball player
    (MATCH+0x423f8 0): 0x384 (0x947cf0) +0x906 before 0xd2 with +0x8a1
    clear (the head leaves +0x906 alone); the foul codes (0x944319..)
    +0x8de, with +0x8df a real opponent (the head takes that one)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    opp = mc.u32(p + 0x70)
    n = mc.u8(opp + 0x528)
    empty = [k for k in range(0x80) if mc.u32(opp + 0x4cc + 4 * k) == 0]
    if not empty:
        return
    e = pick(empty[:4])
    rec.i32(m + 0x423f8, 0)
    if mc.i32(p + 0x8cc) == 0x384:
        rec.i16(m + 6, pick([0xd0, 0xd1]))
        rec.i8(p + 0x8a1, 0)
        rec.i8(p + 0x906, e if r.random() < 0.8 else 0)
    elif n:
        rec.i8(p + 0x8df, r.randint(0, n - 1))
        rec.i8(p + 0x8de, e)


def gen_x5kp(rec, r):
    """A keeper case with no holder MATCH+0x42408 now and then."""
    out = gen_resume(0x93f786, [0x2bd, 0x2bf, 0x2c0], (fuzz_save, fuzz_keep))(rec, r)
    if r.random() < 0.6:
        rec.i32(rec.w.match + 0x42408, 0)
    return out


for _k in (6, 24):
    GROUPS[f'm4-p3a-x5nl-{_k:02d}'] = (act_world(_k), gen_x5case([0x384, 0x1f8, 0x1f6, 0x1f9], (fuzz_x5null,)), 0.1)
    GROUPS[f'm4-p3a-x5kp-{_k:02d}'] = (act_world(_k), gen_x5kp, 0.1)


def gen_x5m5(rec, r):
    """0x9455cf with +0x54 0 (0x9459c7): the dribble draw's terms (its
    +0x9bc is his +0x8c8 by then), +0x8c8 small and MATCH+0x6dc about 0."""
    out = gen_mid(0x9455cf)(rec, r)
    p = out[-1][1]
    rec.i32(p + 0x54, 0)
    rec.i32(rec.w.match + 0x6dc, r.choice([-50, -5, -1, 0, 1, 500]))
    rec.i32(p + 0x8c8, r.choice([1, 5, 9, 10, 11, 1000]))
    return out


for _k in (7, 29):
    GROUPS[f'm4-p3a-x5m5-{_k:02d}'] = (act_world(_k), gen_x5m5, 0.1)
for _k in range(4, 40, 9):
    GROUPS[f'm4-p3a-x5sh-{_k:02d}'] = (act_world(_k), gen_x5case(list(range(0x12c, 0x138)) + [0x13c],
                                                                   (fuzz_shot, fuzz_x5shot)), 0.1)
    GROUPS[f'm4-p3a-x5sc-{_k:02d}'] = (act_world(_k), gen_x5case([0x320, 0x321, 0x324], (fuzz_kk, fuzz_x5sc)), 0.1)
for _k in (5, 25):
    GROUPS[f'm4-p3a-x5md-{_k:02d}'] = (act_world(_k), gen_x5mid, 0.1)



# ---- P3-A6: the last reachable directions and the 0x320 comment ----------
def fuzz_x6sc(rec, r, p):
    """The 0x320 comment's chance (008d2980 through 009058d0 with kind 0)
    with a value: MATCH+0x1dc the shooter so the value is computed, his
    history small (no "big" flag), the shot kind one that adds (0x12f
    above all), the distance +0x1b0 past 200, +0x1bc 600 or more, the
    ball +0x1e0 / +0x1e4 in the keeper's box, the team base +0x580 over
    5000 or not."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    P = lambda q: r.random() < q
    now = mc.i32(m + 0xb0)
    k = mc.u32(m + 0x42414)
    if not k:
        return
    if P(0.8):
        rec.i32(m + 0x1dc, k)
    if P(0.8):
        rec.i32(m + 0x42420, k)
    rec.i16(m + 6, pick([0xd5, 0xd9, 0xdb, 0xdb, 0xd4]))
    rec.i32(k + 0x938, pick([0, 0, 100, 2000]))
    t = now - pick([0, 1, 5, 8, 9, 20])
    rec.i32(k + 0x988, t)
    rec.i32(k + 0x944, t if P(0.5) else t + pick([1, 3]))
    rec.i32(k + 0x93c, pick([0, 0, 1, 2]))
    rec.i32(m + 0x1a0, pick([0x12f, 0x12f, 0x12f, 0x12c, 0x13c, 0x12d, 0x131, 0x133]))
    rec.i32(m + 0x1b0, pick([150, 201, 250, 400, 600]))
    rec.i32(m + 0x1bc, pick([600, 700, 900, 300]))
    rec.i32(m + 0x1c0, pick([0, 5, 20, 60]))
    team = mc.u32(k + 0x6c)
    gk = mc.u32(m + 4 * (0x108fb - mc.i8(team + 0x27)))
    if gk and P(0.8):
        gy = mc.i32(gk + 0x78) if mc.u8(gk + 0x5b) == 0 else 0
        gx = mc.i32(gk + 0x80)
        d = pick([5, 20, 60, 120])
        rec.i32(m + 0x1e0, gx + r.randint(-60, 60))
        rec.i32(m + 0x1e4, gy - d if gy else gy + d)
    rec.i32(team + 0x580, pick([6000, 9000, 5004, 5005, 3001, 0]))
    rec.i32(team + 0x584, pick([0, 0, 1]))


def fuzz_x6keep(rec, r, p):
    """fuzz_x5keep, then half the time every comment of the keeper's lists
    said just now (recentEvent true wherever the list reaches it), so each
    list goes on to the next line or to 0x1f4b."""
    fuzz_x5keep(rec, r, p)
    if r.random() < 0.5:
        m = rec.w.match
        now = rec.mc.i32(m + 0xb0)
        for c in (0x1f4e, 0x1f4f, 0x20d3, 0x20d1) + tuple(range(0x2158, 0x2163)):
            if r.random() < 0.9:
                rec.i32(m + 0x38b70 + 4 * c, now - r.choice([0, 1]))


def fuzz_x6box(rec, r, p):
    """fuzz_x5keep with the keeper in his own box (+0x5b picks the end)
    and his target where he stands, so the first list says nothing and
    the second one runs: +0x882 the 0x38 bits with a line bit (0x700) and
    the 6 bits now and then, the sides' +0x578 149..300 from him either
    way, each of its comments said lately or not."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    fuzz_x5keep(rec, r, p)
    now = mc.i32(m + 0xb0)
    Lh, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
    d = pick([5, 20, 40, 80, 120])
    y = Lh - d if mc.u8(p + 0x5b) else d
    x = cx + pick([-1, 1]) * pick([0, 30, 80, 150, 300])
    rec.i32(p + 0x48, x)
    rec.i32(p + 0x4c, y)
    rec.i32(p + 0x8bc, x)
    rec.i32(p + 0x8c0, y)
    rec.i8(p + 0x9c1, 0)
    rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~0x77f) | pick([8, 0x10, 0x20, 0x38, 0x18]) | pick([0x100, 0x200, 0x400, 0])
            | pick([0, 0, 0, 2, 4, 0x40]))
    for t in (mc.u32(p + 0x6c), mc.u32(p + 0x70)):
        rec.i32(t + 0x578, y + pick([-1, 1]) * pick([149, 150, 151, 300]))
    for c in range(0x215a, 0x2163):
        rec.i32(m + 0x38b70 + 4 * c, now - pick([0, 0xa0, 1000]))


def fuzz_x6pull(rec, r, p):
    """The shirt pull of the head (0x93f1ec) open: a winning order +0x8f4,
    the player the last kicker MATCH+0x42420, the version 0xdb.. with
    MATCH+0x6c8 bit 0x200, +0x906 a slot of the opposing list (+0x907
    0xff). Half the time the slot is empty and the last pull +0x980 (or
    +0x984) is 0 lately (the original leaves before it reads the empty
    slot); else the puller is nearer the goal line than the player but
    wide of the goal (0x93f35d / 0x93f373), the player facing anywhere."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    now = mc.i32(m + 0xb0)
    opp = mc.u32(p + 0x70)
    rec.i32(p + 0x8f4, pick([0xcd, 0xd2, 0xd3, 0xc8, 0xd5, 0xd6, 0xc9]))
    rec.i32(m + 0x42420, p)
    rec.i16(m + 6, pick([0xdb, 0xdb, 0xdc, 0xda]))
    rec.i32(m + 0x6c8, mc.u32(m + 0x6c8) | 0x200)
    rec.i8(p + 0x907, 0xff)
    full = [k for k in range(min(mc.i32(opp + 0x568), 11)) if mc.u32(opp + 0x4cc + 4 * k)]
    empty = [k for k in range(0x7f) if not mc.u32(opp + 0x4cc + 4 * k)]
    if r.random() < 0.5 and empty:
        rec.i8(p + 0x906, pick(empty[:4]))
        o, t = pick([(0x980, 0x978), (0x984, 0x97c)])
        rec.i32(p + o, 0)
        rec.i32(p + t, now - pick([0, 0x27, 0x27]))
        rec.i32(p + (0x984 if o == 0x980 else 0x980), 0)
        return
    if not full:
        return
    k = pick(full)
    q = mc.u32(opp + 0x4cc + 4 * k)
    rec.i8(p + 0x906, k)
    rec.i32(p + 0x980, 0)
    rec.i32(p + 0x984, 0)
    Lh, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
    E = Lh if mc.u8(p + 0x5b) else 0
    sgn = -1 if E else 1
    dp = pick([150, 200, 300])
    rec.i32(p + 0x48, cx + r.randint(-40, 40))
    rec.i32(p + 0x4c, E + sgn * dp)
    rec.i32(q + 0x48, cx + pick([-1, 1]) * pick([200, 300, 400]))
    rec.i32(q + 0x4c, E + sgn * (dp - pick([1, 20, 60, 100])))
    rec.i16(p + 0x58, r.randint(0, 359))


def gen_x6mid(rec, r):
    """0x9457a6 again: a defender (+0x882 bit 0) under no pressure with a
    team-mate the last kicker MATCH+0x42420, in a corner (within 150 of
    either end, 120 of either touchline: 0x9457cd's farCorner); or
    anyone with +0xb8c -1 so the +0xb8c roll is 0 (0x9458f9)."""
    out = gen_mid(0x9457a6)(rec, r)
    p = out[-1][1]
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    if r.random() < 0.6:
        rec.i16(p + 0x882, mc.u16(p + 0x882) | 1)
        rec.i8(p + 0x9bb, 1)
        rec.i32(p + 0x8b0, 0)
        mates = team_players(rec, mc.u32(p + 0x6c))
        if mates:
            rec.i32(m + 0x42420, pick(mates))
        Lh, W = mc.i32(p + 0x78), mc.i32(p + 0x7c)
        if r.random() < 0.9:
            rec.i32(p + 0x4c, pick([r.randint(0, 149), Lh - r.randint(0, 149), 150, Lh - 150]))
            rec.i32(p + 0x48, pick([r.randint(0, 119), W - r.randint(0, 119), 120, W - 120]))
    elif r.random() < 0.5:
        rec.i16(p + 0x882, mc.u16(p + 0x882) & ~1)
    else:
        Lh, W = mc.i32(p + 0x78), mc.i32(p + 0x7c)
        if r.random() < 0.7:
            rec.i32(p + 0x4c, pick([r.randint(0, 100), Lh - r.randint(0, 100), r.randint(0, Lh)]))
            rec.i32(p + 0x48, pick([r.randint(0, 100), W - r.randint(0, 100)]))
    if r.random() < 0.8:
        # the ball at his feet, so reachLanding's landing (0x3c along his
        # +0x50 from MATCH+0x6d0) may be off the pitch (1)
        rec.i32(m + 0x6d0, mc.i32(p + 0x48))
        rec.i32(m + 0x6d4, mc.i32(p + 0x4c))
        rec.i16(p + 0x50, r.randint(0, 359))
    if r.random() < 0.5:
        # the opponents' first man too slow to count: reachLanding's loop ends
        opp = mc.u32(p + 0x70)
        q = mc.u32(opp + 0x534)
        if q and mc.i32(opp + 0x568) > 0:
            rec.i32(q + 0x64, 5000)
    if r.random() < 0.6:
        rec.i32(p + 0xb8c, pick([-1, -1, -2, 3]))
    if r.random() < 0.4:
        rec.i32(p + 0xb90, pick([-5, -4, 0, 30]))
    return out


def fuzz_x6frame(rec, r, p):
    """The goal kick (0x322) off a post or the bar (0x946daa..): a ball
    player MATCH+0x423f8 so the kick goes along his heading +0x50 from
    MATCH+0x6d0.. (0x8f7b40), the spot on a post's line (the goal centre
    +-40 / 41) or between them a little way out from either end, the
    heading straight at that end, the pace +0x6dc and height +0x6d8 low;
    the head's kicker shot on goal (MATCH+0x1a0 0x138..0x13b) with the
    ball untouched (+0x3ef0)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    ball = mc.u32(m + 0x68)
    rec.i32(m + 0x423f8, pick([q for q in w.players if q != p] or [p]))
    L, cx = mc.i32(ball + 0x20), mc.i32(ball + 0x28)
    near = r.random() < 0.2
    d = pick([5, 10, 20, 40, 80])
    rec.i32(m + 0x6d0, cx + pick([-41, -40, 40, 41, -41, -40, 40, 41, -40, 0, 20, -20]))
    rec.i32(m + 0x6d4, d if near else L - d)
    rec.i32(m + 0x6d8, pick([0, 0, 5, 20, 27]))
    rec.i32(m + 0x6dc, pick([100, 200, 300, 500]))
    # heading 0 runs up the pitch (+y), 0xb4 down
    rec.i16(p + 0x50, (0xb4 if near else 0) if r.random() < 0.8 else r.randint(0, 359))
    rec.i32(ball + 0x3ef0, 0)
    rec.i32(m + 0x1a0, pick([0x138, 0x139, 0x13a, 0x13b]))
    k = mc.u32(m + 0x42414)
    if not k:
        rec.i32(m + 0x42414, pick(w.players))


def gen_x6frame(rec, r):
    out = gen_case([0x322], (fuzz_save, fuzz_gk))(rec, r)
    fuzz_x6frame(rec, r, out[-1][1])
    return out


def gen_x6far(rec, r):
    """gen_x6frame with no ball player and no shot by the head's kicker
    (MATCH+0x1a0 not 0x138..0x13b), the taker 1..80 across from the spot
    and the pace +0x6dc 50..150, so the kick's comment (kickComment) runs
    its pace-times-distance lines (over 4000 / 7000 or not) with the ball
    out of play (+0x3f06) past an end or not."""
    out = gen_x6frame(rec, r)
    p = out[-1][1]
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    rec.i32(m + 0x423f8, 0)
    rec.i32(m + 0x1a0, pick([0, 0x137, 0x13c, 0x100]))
    rec.i32(m + 0x6d8, pick([0, 5, 15]))
    if r.random() < 0.5:
        rec.i32(m + 0x6dc, pick([50, 80, 100, 101, 150]))
        rec.i32(p + 0x48, mc.i32(m + 0x6d0) + pick([-1, 1]) * r.randint(1, 80))
        return out
    # the taker the last kicker, so the kick runs along the ball's heading
    # +0x3eec: hard at the end he attacks (+0x5b) from close to it
    ball = mc.u32(m + 0x68)
    rec.i32(m + 0x42420, p)
    L = mc.i32(ball + 0x20)
    d = pick([5, 20, 40])
    up = mc.u8(p + 0x5b) == 0
    rec.i32(m + 0x6d4, L - d if up else d)
    rec.i16(ball + 0x3eec, 0 if up else 0xb4)
    pace = pick([300, 500, 800, 1200])
    rec.i32(m + 0x6dc, pace)
    rec.i32(p + 0x48, mc.i32(m + 0x6d0) + pick([-1, 1]) * max(1, (pick([4000, 5000, 6900, 7500]) // pace)))
    return out


# Every end of the switch's ranges that lead to the error log (0x9491e6) or
# 0x949212, and the codes just past the table: each bound of the dispatch
# on +0x8cc meets a code on both sides.
X6_BAD = [-6, -5, -1, 0, 3, 5, 0x63, 0x65, 0x7e, 0xc7, 0xcc, 0xcf, 0xd7, 0x12b, 0x13d, 0x18f, 0x1b2, 0x1c3,
          0x1c5, 0x1da, 0x1db, 0x1e0, 0x1e2, 0x1f3, 0x200, 0x202, 0x257, 0x25b, 0x25e, 0x2bb, 0x2c5, 0x31f,
          0x327, 0x383, 0x388, 0x3e7, 0x3ec, 0x44b, 0x458, 0x4af, 0x4b9, 0x513, 0x51c, 0x577, 0x57f, 0x5db,
          0x5e0, 0x640, 0x647, 0x6a3, 0x6ab, 0x707, 0x70f, 0x76b, 0x772, 0x7cf, 0x7d1, 0x833, 0x834]


def fuzz_x6kick(rec, r, p):
    """The keeper's kick 0xcd (0x9418fa) with its heading about 45 off
    the line to the goal it attacks (the 0x2d bound of 0x941943): an
    older version (no pace test), no fumble (+0x8c4 0), no error on the
    heading (+0xbec far above the draw), the target 300..600 away at 44.5
    to 47.5 degrees off the axis (heading 0 runs up the pitch), his
    facing +0x50 near it."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    import math
    rec.i32(p + 0x8cc, 0xcd)
    rec.i16(m + 6, pick([0xd0, 0xd0, 0xcf]))
    rec.i32(p + 0x8c4, 0)
    rec.i32(p + 0xbec, 100000)
    up = mc.u8(p + 0x5b) != 0            # attacking the end at 0: heading 0xb4 is away from it
    th = math.radians(r.uniform(44.5, 47.5))
    R = r.randint(300, 600)
    sx = pick([-1, 1])
    dx, dy = int(sx * R * math.sin(th)), int(R * math.cos(th)) * (1 if up else -1)
    rec.i32(p + 0x8bc, mc.i32(p + 0x48) + dx)
    rec.i32(p + 0x8c0, mc.i32(p + 0x4c) + dy)
    rec.i16(p + 0x50, pick([46, 314]) if up else pick([134, 226]))


def fuzz_x6punt(rec, r, p):
    """The punt test of 0xc9 / 0xc8 (+0x8c8 below a draw in -2000..-400 /
    -1000..-400) on its bound: every draw from one RANDOM cell, so that
    draw is lo + k and +0x8c8 is that or one off; +0x54 and MATCH+0x6dc
    about 100; no fumble (+0x8c4 0)."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    c = pick([0xc9, 0xc8])
    rec.i32(p + 0x8cc, c)
    lo = -2000 if c == 0xc9 else -1000
    n = -400 - lo
    k = r.randint(2, n - 3)
    same_draws(rec, r, _cell_between(n, k))
    rec.i32(p + 0x8c8, lo + k + pick([0, 0, -1, 1]))
    rec.i32(p + 0x54, pick([101, 150, 100]))
    rec.i32(m + 0x6dc, pick([101, 300, 100]))
    rec.i32(p + 0x8c4, 0)


def fuzz_x6tgt(rec, r, p):
    """0x19d (0x9435ae): the +0xba4 roll of 10 a draw below 1 or 2
    (+0xba4 -9 / -8), the target's two moves of -10..9 from one RANDOM
    cell (both draws k - 10), the target so the moved x / y land on -1, 0
    or the width / length and one past."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    rec.i32(p + 0x8cc, 0x19d)
    rec.i32(p + 0xba4, pick([-9, -9, -8]))
    k = r.randint(0, 19)
    same_draws(rec, r, _cell_between(20, k))
    d = k - 10
    W, Lh = mc.i32(p + 0x7c), mc.i32(p + 0x78)
    rec.i32(p + 0x8bc, pick([-1, 0, 1, W, W + 1, W - 1, r.randint(0, W)]) - d)
    rec.i32(p + 0x8c0, pick([-1, 0, 1, Lh, Lh + 1, Lh - 1, r.randint(0, Lh)]) - d)


def fuzz_x6hold(rec, r, p):
    """The save count of 0x2c3 (0x94487d): the holder +0xac4 an opponent
    (+0x64 about 20) with the ball in hand (+0x8a1), in the box he attacks
    120..180 out, his cached pressure (+0x9bb set) +0x8b0 about 100, so
    the 0x64 bound of 0x9448ec decides."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    rec.i32(p + 0x8cc, 0x2c3)
    ref = mc.u32(m + 0x78)
    if ref:
        rec.i32(ref + 0x88, 0)
    opps = team_players(rec, mc.u32(p + 0x70))
    if not opps:
        return
    q = pick(opps)
    rec.i32(p + 0xac4, q)
    rec.i32(q + 0x64, pick([0, 5, 19, 20]))
    rec.i8(q + 0x8a1, pick([1, 1, 0]))
    rec.i8(q + 0x9bb, 1)
    rec.i32(q + 0x8b0, pick([98, 99, 100, 101, 0]))
    own = mc.u32(m + 0x5ebc) == mc.u32(q + 0x6c)
    Lh, cx = mc.i32(q + 0x78), mc.i32(q + 0x80)
    d = pick([119, 121, 130, 150, 170, 179])
    rec.i32(q + 0x4c, Lh - d if own else d)
    rec.i32(q + 0x48, cx + r.randint(-30, 30))
    if r.random() < 0.5:
        # the ball's +0x3ef0 clear with the byte below it set
        ball = mc.u32(m + 0x68)
        rec.i32(ball + 0x3ef0, 0)
        rec.i8(ball + 0x3eef, r.choice([1, 0x80, 0xff]))


def fuzz_x6ref(rec, r, p):
    """The referee's pending foul MATCH+0x78 -> +0x88 (0 or set) with the
    pointer below it (+0x84) a player now and then (its top byte +0x87
    then set), so a test of the dword at +0x88 is told from one of the
    dword a byte lower."""
    mc, m = rec.mc, rec.w.match
    ref = mc.u32(m + 0x78)
    if not ref:
        return
    if r.random() < 0.8:
        rec.i32(ref + 0x84, r.choice(rec.w.players))
    rec.i32(ref + 0x88, r.choice([0, 0, 0, p]))


def gen_x6ref(rec, r):
    out = gen_case(CODES)(rec, r)
    fuzz_x6ref(rec, r, out[-1][1])
    return out


def fuzz_x6run(rec, r, p):
    """0xca (0x940fbd): the ball's player on 0x1c2 / 0x1c3 so the ball's
    point at every tick is MATCH+0x6e0 / +0x6e4, put 4..6 in from a line
    (or 5 from the far ones +-1); the run's end +0x34 a tick or three
    ahead, +0x8ad clear."""
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    rec.i32(p + 0x8cc, 0xca)
    rec.i8(p + 0x8ad, 0)
    q = pick(rec.w.players)
    rec.i32(m + 0x423f8, q)
    rec.i32(q + 0x8f4, pick([0x1c2, 0x1c3]))
    W, Lh = mc.i32(p + 0x7c), mc.i32(p + 0x78)
    now = mc.i32(m + 0xb0)
    rec.i32(p + 0x34, now + r.randint(1, 3))
    x, y = r.randint(10, W - 10), r.randint(10, Lh - 10)
    side = r.randint(0, 3)
    e = pick([3, 4, 5, 6])
    if side == 0:
        y = e
    elif side == 1:
        y = Lh - e
    elif side == 2:
        x = e
    else:
        x = W - e
    rec.i32(m + 0x6e0, x)
    rec.i32(m + 0x6e4, y)


def fuzz_x6edge(rec, r, p):
    """0x25a (0x944642): the player 299 / 300 / 301 from his own goal
    line (the 300 test of nearOwnEnd), in the middle of the pitch's
    width, so the morale branch turns on the bound."""
    mc, m = rec.mc, rec.w.match
    rec.i32(p + 0x8cc, 0x25a)
    own = mc.u32(m + 0x5ebc) == mc.u32(p + 0x6c)
    Lh = mc.i32(p + 0x78)
    d = r.choice([298, 299, 300, 301])
    rec.i32(p + 0x4c, d if own else Lh - d)
    rec.i32(p + 0x48, mc.i32(p + 0x80) + r.randint(-200, 200))


def fuzz_x6hb(rec, r, p):
    """0x190 / 0x1a7 (highBallJitter): no fumble (+0x8c4 0), a high ball
    (MATCH+0x6d8 40) and the RANDOM cell whose draw below 1000 is 999
    (998 below 999, or 1000 below 1001), the pace +0x6dc 1098..1100, so
    the 1000 of the second draw decides."""
    mc, m = rec.mc, rec.w.match
    rec.i32(p + 0x8c4, 0)
    rec.i32(m + 0x6d8, 40)
    rec.i32(m + 0x6dc, r.choice([1098, 1099, 1099, 1100]))
    same_draws(rec, r, _cell_between(*r.choice([(999, 998), (1000, 999)])))


def fuzz_x6far(rec, r, p):
    """fuzz_x6box with the keeper up near the far end (181..299 from its
    line, out of the far box) within 219 of the goal's centre, +0x882
    only a 0x60 bit (no 0x38, no 6), the first list's comments and 0x2160
    said just now, the rest long ago: the second list's 0x2161 and its
    distance in fifties."""
    w, mc, m = rec.w, rec.mc, rec.w.match
    pick = r.choice
    fuzz_x6box(rec, r, p)
    now = mc.i32(m + 0xb0)
    Lh, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
    if r.random() < 0.5:
        # straight out from the goal, his distance to the goal behind him
        # (Lh - d) 25 short of a fifty or by one more or less
        d0 = 200 + (Lh - 25) % 50
        d, x = pick([d0 - 1, d0, d0 + 1, d0 + 50, d0 + 50]), cx
    else:
        d, x = r.randint(181, 299), cx + r.randint(-219, 219)
    y = d if mc.u8(p + 0x5b) else Lh - d
    rec.i32(p + 0x48, x)
    rec.i32(p + 0x4c, y)
    rec.i32(p + 0x8bc, x)
    rec.i32(p + 0x8c0, y)
    rec.i16(p + 0x882, (mc.u16(p + 0x882) & ~0x77f) | pick([0x40, 0x20]))
    for c in range(0x215a, 0x2163):
        rec.i32(m + 0x38b70 + 4 * c, now - 1000)
    for c in (0x1f4e, 0x1f4f, 0x20d3, 0x20d1, 0x2160):
        rec.i32(m + 0x38b70 + 4 * c, now)


def gen_x6face(rec, r):
    """0x9455cf again: an outfield player (+0x54 set) who beats the +0xbd0
    roll (+0x64 high), pressed (+0x8b0 cached 50), 40..90 straight out
    from the goal toGoal measures (out of the box he attacks), turned 88..92 degrees off it either way,
    so the facing test's 0xb4 (a half width of 90) decides."""
    out = gen_mid(0x9455cf)(rec, r)
    p = out[-1][1]
    mc, m = rec.mc, rec.w.match
    pick = r.choice
    rec.i32(p + 0x54, pick([50, 150]))
    rec.i32(p + 0x64, 100000)
    rec.i8(p + 0x9bb, 1)
    rec.i32(p + 0x8b0, 50)
    Lh, cx = mc.i32(p + 0x78), mc.i32(p + 0x80)
    d = r.randint(40, 90)
    rec.i32(p + 0x4c, Lh - d if mc.u8(p + 0x5b) else d)
    rec.i32(p + 0x48, cx)
    rec.i16(p + 0x50, pick([88, 89, 90, 90, 91, 92, 268, 269, 270, 270, 271, 272]))
    return out


for _k in (4, 22):
    GROUPS[f'm4-p3a-x6fc-{_k:02d}'] = (act_world(_k), gen_x6face, 0.1)
    GROUPS[f'm4-p3a-x6fb-{_k:02d}'] = (act_world(_k), gen_x5case([0xc8, 0xcb, 0xd5], (fuzz_x6far,)), 0.2)
    GROUPS[f'm4-p3a-x6hb-{_k:02d}'] = (act_world(_k), gen_x5case([0x190, 0x1a7], (fuzz_x6hb,)), 0.1)
    GROUPS[f'm4-p3a-x6fa-{_k:02d}'] = (act_world(_k), gen_x6far, 0.2)
    GROUPS[f'm4-p3a-x6eg-{_k:02d}'] = (act_world(_k), gen_x5case([0x25a], (fuzz_x6edge,)), 0.1)
    GROUPS[f'm4-p3a-x6rn-{_k:02d}'] = (act_world(_k), gen_x5case([0xca], (fuzz_x6run,)), 0.1)
    GROUPS[f'm4-p3a-x6rf-{_k:02d}'] = (act_world(_k), gen_x6ref, 0.6)
    GROUPS[f'm4-p3a-x6hl-{_k:02d}'] = (act_world(_k), gen_x5case([0x2c3], (fuzz_x6hold,)), 0.1)
    GROUPS[f'm4-p3a-x6tg-{_k:02d}'] = (act_world(_k), gen_x5case([0x19d], (fuzz_x6tgt,)), 0.1)
    GROUPS[f'm4-p3a-x6pt-{_k:02d}'] = (act_world(_k), gen_x5case([0xc9, 0xc8], (fuzz_x6punt,)), 0.1)
    GROUPS[f'm4-p3a-x6kk-{_k:02d}'] = (act_world(_k), gen_x5case([0xcd], (fuzz_x6kick,)), 0.1)
    GROUPS[f'm4-p3a-x6bd-{_k:02d}'] = (act_world(_k), gen_case(X6_BAD), 0.2)
    GROUPS[f'm4-p3a-x6fr-{_k:02d}'] = (act_world(_k), gen_x6frame, 1.0)
    GROUPS[f'm4-p3a-x6md-{_k:02d}'] = (act_world(_k), gen_x6mid, 0.2)
    GROUPS[f'm4-p3a-x6pl-{_k:02d}'] = (act_world(_k), gen_x5case([0xcd, 0xd2, 0x12c, 0x192, 0x1f4], (fuzz_x6pull,)), 0.1)
    GROUPS[f'm4-p3a-x6kc-{_k:02d}'] = (act_world(_k), gen_x5case([0xc8, 0xc9, 0xcb, 0xc9, 0xd5], (fuzz_x6keep,)), 0.4)
    GROUPS[f'm4-p3a-x6bx-{_k:02d}'] = (act_world(_k), gen_x5case([0xc8, 0xcb, 0xd5], (fuzz_x6box,)), 0.1)
    GROUPS[f'm4-p3a-x6sc-{_k:02d}'] = (act_world(_k), gen_x5case([0x320, 0x320, 0x321, 0x324], (fuzz_kk, fuzz_x5sc, fuzz_x6sc)), 0.1)


def cover(groups, n, lo, hi):
    """Branch directions of 0093e8a0 between lo and hi over the groups."""
    import random
    from unicorn import UC_HOOK_CODE
    from oracle_lib import Recorder, TargetMachine
    jumps = {a: v for a, v in L.branches(ACT415, ACT_SIZE).items() if lo <= a < hi}
    seen = set()
    stops = collections.Counter()
    for group in groups:
        world_cls, gen, _ = GROUPS[group]
        mc = TargetMachine()
        r = random.Random(f'1:{group}')
        w = world_cls(mc, r)
        rec = Recorder(w, RETURNS)
        state = {'prev': None}
        front = frontier()

        def hook(uc, addr, size, _):
            pr = state['prev']
            if pr in jumps:
                seen.add((pr, addr))
            if addr in front and not state['stop']:
                state['stop'] = addr
            state['prev'] = addr
        mc.uc.hook_add(UC_HOOK_CODE, hook, begin=ACT415, end=ACT415 + ACT_SIZE)
        for _ in range(n):
            state['stop'] = 0
            case, err = rec.run(gen(rec, r))
            if case is not None:
                stops[state['stop']] += 1
    total = 2 * len(jumps)
    hit = sum(1 for a, (t, ft) in jumps.items() for d in (t, ft) if (a, d) in seen)
    missing = [f'{a:08x}{"T" if d == t else "F"}' for a, (t, ft) in sorted(jumps.items())
               for d in (t, ft) if (a, d) not in seen]
    print(f'{ACT415:08x} [{lo:x},{hi:x}): branch directions {hit}/{total}')
    print('  stops:', ' '.join(f'{a:x}:{c}' for a, c in sorted(stops.items())))
    if missing:
        print('  not taken:', ' '.join(missing))


def write_real():
    """Replay the 4a samples of 0093e8a0 in the original; file the ones
    that reproduce as m4-p3a-real-<world>.json."""
    import check_samples
    from check_samples import Checker, world
    want = f'{ACT415:08x}'
    ck = Checker()
    ok, bad, front = 0, 0, 0
    out = collections.defaultdict(list)
    for f in sorted(glob.glob(os.path.join(L.SAMPLES, '4a', '*.json'))):
        doc = json.load(open(f))
        cases = [c for c in doc['cases'] if c['calls'][0]['fn'] == want]
        if not cases:
            continue
        w = world(doc['world_ref'])
        mc = ck.machine(w, doc['world_ref'])
        if not getattr(mc, 'p3a_front', None):
            # a sample whose run reaches a label not ported yet is left out
            # (the port would stop there)
            from unicorn import UC_HOOK_CODE
            mc.p3a_front = st = {'hit': False}
            stops = frontier()

            def front_hook(uc, addr, size, _):
                if addr in stops:
                    st['hit'] = True
            mc.uc.hook_add(UC_HOOK_CODE, front_hook, begin=ACT415, end=ACT415 + ACT_SIZE - 1)
        for c in cases:
            mc.p3a_front['hit'] = False
            try:
                why = ck.run(w, c, doc['world_ref'])
                if why is None and mc.p3a_front['hit']:
                    front += 1
                    continue
            except check_samples.OracleError as e:
                why = str(e)[:100]
            if why is None:
                ok += 1
                c = dict(c)
                L.mask_padding(ck.machine(w, doc['world_ref']), c, [c['calls'][0]['ecx']])
                c['calls'] = [dict(c['calls'][0], ret=None)]
                out[doc['world_ref']].append(c)
            else:
                bad += 1
                print(f'{os.path.basename(f)}: {why}')
    for ref, cases in out.items():
        group = f'm4-p3a-real-{os.path.basename(ref)[:-5]}'
        doc = {'format': 2, 'exe': '4.1.5', 'group': group, 'world_ref': f'match-samples/{ref}', 'cases': cases}
        with open(os.path.join(oracle_lib.OUT, group + '.json'), 'w') as fh:
            json.dump(doc, fh, separators=(',', ':'))
    print(f'{want}: {ok} reproduce, {bad} do not, {front} reach a label not ported yet (left out)')


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['samples']:
        write_real()
    elif argv[:1] == ['cover']:
        n = int(argv[1]) if len(argv) > 1 else 200
        lo, hi = (int(argv[2], 16), int(argv[3], 16)) if len(argv) > 3 else (ACT415, ACT415 + ACT_SIZE)
        pre = argv[4] if len(argv) > 4 else 'm4-p3a-'
        cover([g for g in GROUPS if g.startswith(pre) and '-real-' not in g], n, lo, hi)
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
