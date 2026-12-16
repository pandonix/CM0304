"""W1-C targeted cases: the branch directions of the new text ports that
the real start-up and load never take (w1c_trace.py --select lists them),
taken by calling the original functions in Unicorn on the real loaded
state (copy/game-oracle/<save>/loaded.state) with chosen inputs: texts
and STRING objects in a scratch block, a few planted nodes and intern
entries, and the stream functions (W1-D's) stood in by Python that serves
a script of values (read i32 / read u16) or of results (writes).

Every call is recorded as w1c_trace.py --record does ("pre", "dpre"/"dpost"
around each stream call, "post"), so src/game/game-text-fixtures.js
replays them unchanged: copy/game-oracle/w1c/<save>-cases/.

  heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w1c_cases.py --save-name 222
"""
import argparse
import json
import os
import pickle
import struct
import sys
import time
import zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import gamevm                     # noqa: E402
import gstate                     # noqa: E402
import machine                    # noqa: E402
import w1c_trace                  # noqa: E402

DASH = 0x00eedc54
INTERN = 0x00eedc68


class Cases:
    def __init__(self, save, part=''):
        self.dir = w1c_trace.out_dir(save + '-cases' + part)
        os.makedirs(self.dir, exist_ok=True)
        for x in os.listdir(self.dir):
            if x.endswith('.cmgs'):
                os.remove(os.path.join(self.dir, x))
        st = pickle.loads(zlib.decompress(open(os.path.join(gamevm.OUT, save, 'loaded.state'), 'rb').read()))
        self.mc = mc = gamevm.GameVM()
        mc.restore(st)
        self.index, self.prev, self.ord = [], None, 0
        self.script = []
        self.active = None
        self.install()
        self.S = mc.alloc(0x2000)        # STRING objects, texts, planted nodes
        self.L = mc.alloc(0x8000)        # long texts

    def point(self, meta):
        cur = gstate.freeze_files(self.mc.snapshot())
        h, pay = gstate.record(self.prev, cur, meta)
        k = len(self.index)
        gstate.write(os.path.join(self.dir, f'{k:05d}.cmgs'), h, pay)
        self.index.append(dict(meta, n=k))
        self.prev = cur
        return k

    def install(self):
        from unicorn import UC_HOOK_CODE
        from unicorn.x86_const import UC_X86_REG_ESP, UC_X86_REG_ECX, UC_X86_REG_EAX, UC_X86_REG_EIP
        mc, uc = self.mc, self.mc.uc

        def stand_in(uc_, addr, size, _):
            esp = uc.reg_read(UC_X86_REG_ESP)
            ret, arg = struct.unpack('<II', mc.read(esp, 8))
            if not self.script:
                raise RuntimeError(f'stream call {addr:#x}: script exhausted')
            ok, val = self.script.pop(0)
            # as the trace records it: at the call instruction, [esp] = the argument
            self.point({'kind': 'dpre', 'callee': f'{addr:08x}', 'at': f'{ret - 5:08x}', 'ord': self.ord,
                        'ecx': uc.reg_read(UC_X86_REG_ECX), 'esp': esp + 4, 'args': [arg, 0, 0, 0]})
            if ok and addr == 0x00974210:
                mc.write(arg, struct.pack('<i', val))
            elif ok and addr == 0x009741b0:
                mc.write(arg, struct.pack('<H', val))
            uc.reg_write(UC_X86_REG_EAX, 1 if ok else 0)
            uc.reg_write(UC_X86_REG_ESP, esp + 8)
            uc.reg_write(UC_X86_REG_EIP, ret)
            self.point({'kind': 'dpost', 'callee': f'{addr:08x}', 'ord': self.ord, 'eax': 1 if ok else 0})
        for a in w1c_trace.DCALLS:
            uc.hook_add(UC_HOOK_CODE, stand_in, begin=a, end=a)
        # branch directions taken (as w1c_trace.py --select)
        from unicorn import UC_HOOK_BLOCK
        funcs = w1c_trace.text_functions()
        rets, self.jcc, dcalls = w1c_trace.analyse(mc, funcs)
        self.cover = set()
        self.prev_end = None

        def block(uc_, addr, size, _):
            pe, self.prev_end = self.prev_end, addr + size
            j = self.jcc.get(pe)
            if j is not None and addr in (j[1], pe):
                self.cover.add((j[0], 1 if addr == j[1] else 0))
        for a, (n, sz) in funcs.items():
            if a not in w1c_trace.THUNKS:
                uc.hook_add(UC_HOOK_BLOCK, block, begin=a, end=a + sz + 16)
        uc.ctl_flush_tb()

    def call(self, func, args=(), ecx=0, script=()):
        """Run func as the trace saw top-level calls; recorded. Returns eax."""
        from unicorn.x86_const import (UC_X86_REG_EAX, UC_X86_REG_EBX, UC_X86_REG_ECX, UC_X86_REG_EDX,
                                       UC_X86_REG_ESI, UC_X86_REG_EDI, UC_X86_REG_EBP, UC_X86_REG_ESP,
                                       UC_X86_REG_FPCW)
        mc, uc = self.mc, self.mc.uc
        if mc.cpu_dirty:
            uc.context_restore(mc.cpu_clean)
            mc.cpu_dirty = False
        self.ord += 1
        self.script = list(script)
        sp = machine.STACK + machine.STACK_SIZE - 0x100
        args = list(args) + [0] * (8 - len(args))
        for a in reversed(args):
            sp -= 4
            mc.write(sp, struct.pack('<I', a & 0xffffffff))
        sp -= 4
        mc.write(sp, struct.pack('<I', machine.SENTINEL))
        regs = (UC_X86_REG_EAX, UC_X86_REG_EBX, UC_X86_REG_ECX, UC_X86_REG_EDX, UC_X86_REG_ESI,
                UC_X86_REG_EDI, UC_X86_REG_EBP)
        for r in regs:
            uc.reg_write(r, 0)
        uc.reg_write(UC_X86_REG_ECX, ecx & 0xffffffff)
        uc.reg_write(UC_X86_REG_ESP, sp)
        uc.reg_write(UC_X86_REG_FPCW, 0x027f)
        pre = self.point({'kind': 'pre', 'func': f'{func:08x}', 'ord': self.ord, 'ctx': 'case', 'ecx': ecx & 0xffffffff,
                          'esp': sp, 'regs': [uc.reg_read(r) for r in regs], 'args': [a & 0xffffffff for a in args]})
        mc.fault = None
        uc.emu_start(func, machine.SENTINEL, count=50_000_000)
        if mc.fault:
            raise RuntimeError(f'{func:#x}: {mc.fault}')
        if self.script:
            raise RuntimeError(f'{func:#x}: {len(self.script)} scripted stream results left')
        eax, edx = uc.reg_read(UC_X86_REG_EAX), uc.reg_read(UC_X86_REG_EDX)
        self.point({'kind': 'post', 'func': f'{func:08x}', 'ord': self.ord, 'pre': pre, 'eax': eax, 'edx': edx,
                    'esp': sp})
        return eax

    # -- helpers (plain memory, no recorded call) -------------------------------
    def text(self, at, s):
        self.mc.write(at, s.encode('utf-16-le') + b'\0\0')
        return at

    def node(self, s):
        return self.mc.u32(s + 4)


def run_b(save):
    """Part b (copy/game-oracle/w1c/<save>-cases-b/), added after the second
    mutation run without re-recording part a: a length that is a multiple
    of 0x100, a node whose neighbour word below is 0, 0097c910 with an even
    count."""
    c = Cases(save, '-b')
    mc, S, L = c.mc, c.S, c.L
    str_ = lambda k: S + 0x10 * k
    c.point({'kind': 'start'})
    mc.write(L, ('k' * 0x100).encode('utf-16-le') + b'\0\0')
    c.call(0x0097cdd0, [L], ecx=str_(0))
    c.call(0x0097a690, [], ecx=str_(0))
    # 0097a030 on a copy of that node planted where the word below it is 0
    N = S + 0x1e00
    mc.write(N, mc.read(c.node(str_(0)), 0x14))
    mc.write(N - 4, struct.pack('<I', 0))
    mc.write(str_(1) + 4, struct.pack('<I', N))
    c.call(0x0097a030, [S + 0x700], ecx=str_(1), script=[(1, 0)] * (0x100 + 2))
    c.call(0x0097c910, [c.text(S + 0x400, 'even'), 2], ecx=str_(2))
    c.point({'kind': 'end'})
    cover = sorted(f'{j:08x}:{d}' for j, d in c.cover)
    json.dump({'result': {'calls': c.ord, 'records': len(c.index), 'cover': cover}, 'records': c.index},
              open(os.path.join(c.dir, 'index.json'), 'w'), indent=1)
    print(json.dumps({'calls': c.ord, 'records': len(c.index)}))


def run(save):
    c = Cases(save)
    mc, S, L = c.mc, c.S, c.L
    str_ = lambda k: S + 0x10 * k                       # STRING slots 0..47
    T = lambda k: S + 0x400 + 0x40 * k                  # short texts 0..47
    c.point({'kind': 'start'})
    # 0097cdd0 / 0097ac50 / 0097b030: a shared node cut (new node), the same length
    c.call(0x0097cdd0, [c.text(T(0), 'hello')], ecx=str_(0))
    c.call(0x0097ac50, [str_(0)], ecx=str_(1))
    n = c.call(0x0097b030, [2], ecx=c.node(str_(0)))
    mc.write(str_(0) + 4, struct.pack('<I', n))
    c.call(0x0097b030, [5], ecx=c.node(str_(1)))
    # ... a shared node never released (count 0xffff) cut: a new node, the old one kept
    c.call(0x0097cdd0, [c.text(T(14), 'pin')], ecx=str_(20))
    mc.write(c.node(str_(20)), struct.pack('<H', 0xffff))
    c.call(0x0097b030, [1], ecx=c.node(str_(20)))
    # 0097b290: appending a part of the node's own text
    c.call(0x0097cdd0, [c.text(T(1), 'abcdef')], ecx=str_(2))
    nd = c.node(str_(2))
    n = c.call(0x0097b290, [mc.u32(nd + 8) + 2, 3], ecx=nd)
    mc.write(str_(2) + 4, struct.pack('<I', n))
    # 0097cc10: "-" (shares the dash STRING), "-x", and the dash STRING itself
    c.call(0x0097cdd0, [c.text(T(2), 'x')], ecx=str_(3))
    c.call(0x0097cc10, [c.text(T(3), '-')], ecx=str_(3))
    c.call(0x0097cc10, [c.text(T(4), '-x')], ecx=str_(3))
    c.call(0x0097cc10, [c.text(T(5), '-')], ecx=DASH)
    c.call(0x0097cf10, [c.text(T(6), '')], ecx=str_(3))
    # 0097efa0 / 0097acb0 with a scratch buffer
    c.call(0x0097ac30, [], ecx=str_(4))
    mc.write(str_(4) + 8, struct.pack('<I', mc.alloc(0x20)))
    c.call(0x0097efa0, [], ecx=str_(4))
    c.call(0x0097ac30, [], ecx=str_(5))
    mc.write(str_(5) + 8, struct.pack('<I', mc.alloc(0x20)))
    c.call(0x0097acb0, [], ecx=str_(5))
    # 0048c9c0: a space, an empty text, a long text
    for k, s in ((7, 'Ab c'), (8, ''), (9, 'ABCDEFG'), (10, 'Q')):
        c.call(0x0048c9c0, [c.text(T(k), s)], ecx=S + 0x300)
    # 0097ce90: from the code 0048c9c0 made
    c.call(0x0097ce90, [S + 0x300], ecx=str_(6))
    # 0097aa40: an intern entry with no owner; an owner and a node never released
    c.call(0x0097cdd0, [c.text(T(11), 'q')], ecx=str_(7))
    nd = c.node(str_(7))
    E = S + 0x500
    mc.write(E, struct.pack('<4I', 0, 0, 0, 0))
    c.text(E + 0x10, 'zz')
    mc.write(nd + 8, struct.pack('<I', E + 0x10))
    c.call(0x0097aa40, [nd], ecx=mc.u32(INTERN))
    O = S + 0x600
    mc.write(O, struct.pack('<HHHH', 0xffff, 0xffff, 3, 2) + struct.pack('<III', E + 0x10, 0, 0))
    mc.write(E + 8, struct.pack('<I', O))
    mc.write(nd, struct.pack('<H', 0xffff))
    c.call(0x0097aa40, [nd], ecx=mc.u32(INTERN))
    # 0097f010: length -1 twice (the second finds its node in a locked pool),
    # failing reads, more than 0x400 units, length 0 with a scratch buffer
    st = S + 0x700
    R32, R16 = 0x00974210, 0x009741b0
    c.call(0x0097ac30, [], ecx=str_(8))
    c.call(0x0097f010, [st], ecx=str_(8), script=[(1, -1), (1, 0)])
    c.call(0x0097f010, [st], ecx=str_(8), script=[(1, -1), (1, 0)])
    c.call(0x0097f010, [st], ecx=str_(8), script=[(0, 0)])
    c.call(0x0097f010, [st], ecx=str_(8), script=[(1, 3), (1, 0x61), (0, 0)])
    c.call(0x0097f010, [st], ecx=str_(8), script=[(1, -1), (0, 0)])
    c.call(0x0097ac30, [], ecx=str_(9))
    c.call(0x0097f010, [st], ecx=str_(9), script=[(1, 0x401)] + [(1, 0x62 + (i % 7)) for i in range(0x401)] + [(1, 0)])
    c.call(0x0097ac30, [], ecx=str_(10))
    mc.write(str_(10) + 8, struct.pack('<I', mc.alloc(0x20)))
    c.call(0x0097f010, [st], ecx=str_(10), script=[(1, 0)])
    # 0047bd50 through 0097b030: a node in a locked pool cut short, and grown past 0x800
    for k, word, ln in ((11, 'unq', 1), (12, 'unr', 0x900)):
        c.call(0x0097ac30, [], ecx=str_(k))
        c.call(0x0097f010, [st], ecx=str_(k), script=[(1, 3)] + [(1, ord(ch)) for ch in word] + [(1, 0)])
        n = c.call(0x0097b030, [ln], ecx=c.node(str_(k)))
        mc.write(str_(k) + 4, struct.pack('<I', n))
    # 0097a030: a text written; the length write failing; a unit write failing
    ln = mc.u16(c.node(str_(2)) + 4)
    c.call(0x0097a030, [st], ecx=str_(2), script=[(1, 0)] * (ln + 2))
    c.call(0x0097a030, [st], ecx=str_(2), script=[(0, 0)])
    c.call(0x0097a030, [st], ecx=str_(2), script=[(1, 0), (1, 0), (0, 0)])
    # 0097cb50 / 0097d810 out of range
    c.call(0x0097cb50, [str_(13), 0xffffffff, 2], ecx=str_(2))
    c.call(0x0097cb50, [str_(14), 10, 12], ecx=str_(2))
    c.call(0x0097cb50, [str_(15), 1, 100], ecx=str_(2))
    c.call(0x0097cb50, [str_(16), 3, 1], ecx=str_(2))
    c.call(0x0097d810, [str_(17), 100], ecx=str_(2))
    # 0097ab00: assigning a STRING to itself
    c.call(0x0097ab00, [str_(2)], ecx=str_(2))
    # 0047f480: the text released but not the node; then a node with no pool
    c.call(0x0097cdd0, [c.text(T(12), 'rel')], ecx=str_(18))
    nd = c.node(str_(18))
    c.call(0x0047f480, [0], ecx=nd)
    c.call(0x0047f480, [1], ecx=nd)
    # 004b1710: a node made writable for more than 0x800 units
    c.call(0x0097cdd0, [c.text(T(13), 'grow')], ecx=str_(19))
    c.call(0x004b1710, [0x900], ecx=c.node(str_(19)))
    # 0047a710: no units; overlapping both ways
    c.text(L, 'abcdefgh')
    c.call(0x0047a710, [L + 0x100, L, 0])
    c.call(0x0047a710, [L + 2, L, 4])
    c.call(0x0047a710, [L, L + 2, 4])
    # 0047aff0 / 00979f40 past 0x800 units (the heap pool)
    mc.write(L + 0x40, ('m' * 0x20).encode('utf-16-le'))
    n1 = c.call(0x00480da0, [0x14])
    c.call(0x0047aff0, [L + 0x40, 5, 0x900], ecx=n1)
    n2 = c.call(0x00480da0, [0x14])
    c.call(0x00979f40, [L + 0x40, 0x900], ecx=n2)
    # 009c5fc0 / 0097a6f0 / 009c54b0: a new interned pool, two arena blocks, reset
    P = mc.alloc(0x30)
    c.call(0x009c5fc0, [], ecx=P)
    for ch in 'ab':
        mc.write(L, (ch * 0x3000).encode('utf-16-le') + b'\0\0')
        c.call(0x0097a6f0, [L, 0x3000], ecx=P)
    c.call(0x0097a6f0, [L, 0], ecx=P)
    c.call(0x009c54b0, [], ecx=P)
    more_cases(c, str_, T)
    c.point({'kind': 'end'})
    cover = sorted(f'{j:08x}:{d}' for j, d in c.cover)
    json.dump({'result': {'calls': c.ord, 'records': len(c.index), 'cover': cover}, 'records': c.index},
              open(os.path.join(c.dir, 'index.json'), 'w'), indent=1)
    print(json.dumps({'calls': c.ord, 'records': len(c.index)}))


SMALL, LARGE, GC_A, EMPTY = 0x00d4bd14, 0x00d4bd18, 0x00f8e6c4, 0x00eedc64


def units(mc, at, us):
    mc.write(at, struct.pack(f'<{len(us)}H', *us))
    return at


def adjacent(mc, size, k=3, fill=0xff):
    """k blocks of `size` next to each other (the free list of that size used
    up first, so the rest come from the break), filled with `fill`."""
    n = mc.capacity(size)
    for _ in range(len(mc.free_lists.get(n, []))):
        mc.alloc(size)
    return [mc.alloc(size, fill=fill) for _ in range(k)]


def more_cases(c, str_, T):
    """The cases the first mutation run asked for (w1c_mutate.js survivors)."""
    mc, S, L = c.mc, c.S, c.L
    # 0048c9c0: the edges of A-Z, units after the terminator, a code past
    # the 4th unit that is not ASCII, the unit before the code upper case
    c.call(0x0048c9c0, [c.text(T(15), '@YZ[')], ecx=S + 0x300)
    c.call(0x0048c9c0, [units(mc, T(16), [0x61, 0, 0x58, 0x59, 0x5a, 0])], ecx=S + 0x300)
    c.call(0x0048c9c0, [units(mc, T(17), [0x61, 0x62, 0x63, 0x4e2d, 0x4e2d, 0])], ecx=S + 0x300)
    mc.write(S + 0x302, struct.pack('<H', 0x41))
    c.call(0x0048c9c0, [c.text(T(18), 'b')], ecx=S + 0x300)
    # 0097a690: an empty STRING, one unit, a longer text in the small pool
    c.call(0x0097ac30, [], ecx=str_(21))
    c.call(0x0097a690, [], ecx=str_(21))
    c.call(0x0097cdd0, [c.text(T(19), 'z')], ecx=str_(22))
    c.call(0x0097a690, [], ecx=str_(22))
    c.call(0x0097a690, [], ecx=str_(2))
    # 0097aa40: the owner one short of never released
    c.call(0x0097cdd0, [c.text(T(20), 'w')], ecx=str_(23))
    nd = c.node(str_(23))
    E = S + 0x540
    mc.write(E, struct.pack('<4I', 0, 0, 0, 0))
    c.text(E + 0x10, 'yy')
    O = S + 0x640
    mc.write(O, struct.pack('<HHHH', 0xfffe, 0xffff, 3, 2) + struct.pack('<III', E + 0x10, 0, 0))
    mc.write(E + 8, struct.pack('<I', O))
    mc.write(nd + 8, struct.pack('<I', E + 0x10))
    mc.write(nd, struct.pack('<H', 0xffff))
    c.call(0x0097aa40, [nd], ecx=mc.u32(INTERN))
    # long texts: 0x100 units (small pool) and 0x900 units (heap pool)
    K, P9 = L + 0x1000, L + 0x2000
    mc.write(K, ('k' * 0x100).encode('utf-16-le') + b'\0\0')
    mc.write(P9, ('p' * 0x900).encode('utf-16-le') + b'\0\0')
    # 0097b030: a shared node cut to 0x7ff units (0x800 units of room)
    c.call(0x0097cdd0, [P9], ecx=str_(24))
    c.call(0x0097ac50, [str_(24)], ecx=str_(25))
    n = c.call(0x0097b030, [0x7ff], ecx=c.node(str_(24)))
    mc.write(str_(24) + 4, struct.pack('<I', n))
    # 0047bd50 through 0097b030: a node in a locked pool made 0x7ff, 0x800, 0x901 units
    st = S + 0x700
    for k, word, ln in ((26, 'uns', 0x7ff), (27, 'unt', 0x800), (28, 'unu', 0x901)):
        c.call(0x0097ac30, [], ecx=str_(k))
        c.call(0x0097f010, [st], ecx=str_(k), script=[(1, 3)] + [(1, ord(ch)) for ch in word] + [(1, 0)])
        n = c.call(0x0097b030, [ln], ecx=c.node(str_(k)))
        mc.write(str_(k) + 4, struct.pack('<I', n))
    # 0097b290: from 2 units into the node's own text; onto shared nodes of
    # 0x100 and 0x900 units
    c.call(0x0097cdd0, [c.text(T(21), 'abcdefgh')], ecx=str_(29))
    nd = c.node(str_(29))
    n = c.call(0x0097b290, [mc.u32(nd + 8) + 4, 2], ecx=nd)
    mc.write(str_(29) + 4, struct.pack('<I', n))
    for a, b, src, cnt in ((30, 31, K, 1), (32, 33, P9, 2)):
        c.call(0x0097cdd0, [src], ecx=str_(a))
        c.call(0x0097ac50, [str_(a)], ecx=str_(b))
        n = c.call(0x0097b290, [c.text(T(22), 'zz'), cnt], ecx=c.node(str_(a)))
        mc.write(str_(a) + 4, struct.pack('<I', n))
    # 0097cc10: "-" and a unit whose low byte is 0
    c.call(0x0097ac30, [], ecx=str_(34))
    c.call(0x0097cc10, [units(mc, T(23), [0x2d, 0x4e00, 0])], ecx=str_(34))
    # 0097a030: 0x100 units in the small pool
    ln = mc.u16(c.node(str_(31)) + 4)
    c.call(0x0097a030, [st], ecx=str_(31), script=[(1, 0)] * (ln + 2))
    # 0097c910 called directly
    c.call(0x0097c910, [c.text(T(24), 'units'), 3], ecx=str_(35))
    # the pool functions called directly: 0047b040, 00979f90, 009c68a0,
    # 009c6560, 009c6410, 009c63a0
    c.call(0x0097cdd0, [c.text(T(25), 'mv')], ecx=str_(36))
    c.call(0x0047b040, [mc.u32(LARGE), 0x10], ecx=c.node(str_(36)))
    c.call(0x00979f90, [0x10], ecx=mc.u32(INTERN))
    src = c.text(T(26), 'intx')
    R = S + 0x1f00
    c.call(0x009c68a0, [5, src, 4, R, R + 4], ecx=mc.u32(INTERN))
    small = mc.u32(SMALL)
    if mc.u32(small + 0x501c) > 0:
        c.call(0x009c6560, [5, src, 4, R + 8, R + 0xc], ecx=small)
    else:
        print('009c6560 skipped: no free slot')
    c.call(0x009c6410, [5, src, 4, R + 0x10, R + 0x14], ecx=mc.u32(GC_A))
    c.call(0x009c63a0, [5, src, 4, R + 0x18, R + 0x1c], ecx=mc.u32(mc.u32(GC_A) + 0x10))
    # 009c64c0 / 009c5fc0 on memory that is not zero, the interned pool's
    # table between two blocks that are not zero
    D = mc.alloc(0xb000, fill=0xff)
    c.call(0x009c64c0, [0x12345678], ecx=D + 0x5800)
    a, b, d = adjacent(mc, 0x8000)
    assert b == a + 0x8000 and d == b + 0x8000
    mc.free(b)
    c.call(0x009c5fc0, [], ecx=D + 0x40)
    # 009c6b20 again (last: the pools are made anew): the heap pool's
    # object between two blocks that are not zero
    a, b, d = adjacent(mc, 0x1c)
    assert b == a + 0x20 and d == b + 0x20
    mc.free(b)
    mc.write(EMPTY, struct.pack('<I', 0))
    c.call(0x009c6b20, [])


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--save-name', default='222')
    ap.add_argument('--part', default='a', choices=['a', 'b'])
    a = ap.parse_args()
    t = time.time()
    (run if a.part == 'a' else run_b)(a.save_name)
    print('seconds', round(time.time() - t, 1))


if __name__ == '__main__':
    main()
