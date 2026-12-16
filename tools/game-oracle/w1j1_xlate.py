"""W1-J1: a first draft of the JS port of a straight-line original function
(push / mov / call / field writes; the per-nation settings functions of
the rule-group step are hundreds of these), from the user's own exe.

It reads the code of the 4.1.5 exe (copy/, never committed) and prints a
draft in the conventions of src/game/game-rules-base.js: one statement
per instruction, the callee's entry esp tracked for `at`, the operator
new null check (never taken) turned into an assertion. Anything outside
that subset stops the draft with the instruction it cannot take; such
functions are ported by hand. Every draft is then checked against the
original call by call (src/test/game-rules.test.js) like a hand port.

  copy/venv-oracle/bin/python -I tools/game-oracle/w1j1_xlate.py <hex addr> ...
"""
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(ROOT, 'tools', 'match-oracle'))
from capstone import Cs, CS_ARCH_X86, CS_MODE_32   # noqa: E402
from oracle_lib import EXES                          # noqa: E402
from pe import PE                                    # noqa: E402

FUNCS = os.path.join(ROOT, 'copy', 're', 'cm0304-4.1.5-chs', 'export', 'functions.tsv')
NEW = 0x009740c0
REG32 = ('eax', 'ebx', 'ecx', 'edx', 'esi', 'edi', 'ebp')
SUB8 = {'al': 'eax', 'bl': 'ebx', 'cl': 'ecx', 'dl': 'edx'}
SUB16 = {'ax': 'eax', 'bx': 'ebx', 'cx': 'ecx', 'dx': 'edx', 'si': 'esi', 'di': 'edi', 'bp': 'ebp'}


class Unsupported(Exception):
    pass


class Code:
    def __init__(self):
        self.pe = PE(EXES['4.1.5']['exe'])
        self.img = self.pe.image()
        ents = sorted(int(x.split('\t')[0], 16) for x in open(FUNCS) if not x.startswith('entry'))
        self.next = dict(zip(ents, ents[1:] + [ents[-1] + 0x1000]))
        self.cs = Cs(CS_ARCH_X86, CS_MODE_32)
        self.cs.detail = False

    def ins(self, a):
        n = min(self.next.get(a, a + 0x400) - a, 0x4000)
        o = a - self.pe.image_base
        out = []
        for i in self.cs.disasm(bytes(self.img[o:o + n]), a):
            if i.mnemonic == 'int3':
                break
            out.append(i)
        return out

    def pops(self, a):
        """Bytes of arguments the function at a pops (its ret imm)."""
        for i in self.ins(a):
            if i.mnemonic == 'ret':
                return int(i.op_str, 0) if i.op_str else 0
        return 0


def hx(v):
    return f'0x{v:x}' if v > 9 else str(v)


def mem(op):
    m = re.fullmatch(r'(byte|word|dword) ptr \[(\w+)(?: ([+-]) (0x[0-9a-f]+|\d+))?\]', op)
    if not m:
        return None
    size, reg, sign, off = m.groups()
    off = int(off, 0) if off else 0
    if sign == '-':
        off = -off
    return size, reg, off


def draft(code, addr):
    ins = code.ins(addr)
    at = {i.address: k for k, i in enumerate(ins)}
    out = []
    d = 0                      # esp - entry esp
    stack = []                 # [(offset, js expression)]
    ecx_set = True             # ecx at entry: this, or whatever the caller left
    args = set()
    k = 0
    last_new = False
    seen = set()

    def val(op):
        nonlocal args
        if op in REG32:
            return op
        if op in SUB8:
            return f'({SUB8[op]} & 0xff)'
        if op in SUB16:
            return f'({SUB16[op]} & 0xffff)'
        if re.fullmatch(r'-?(0x[0-9a-f]+|\d+)', op):
            v = int(op, 0) & 0xffffffff
            return hx(v)
        mm = mem(op)
        if mm:
            size, reg, off = mm
            if reg == 'esp':
                o = d + off
                if o >= 4 and o % 4 == 0:
                    args.add(o // 4)
                    mask = {'byte': ' & 0xff', 'word': ' & 0xffff', 'dword': ''}[size]
                    return f'(a{o // 4}{mask})' if mask else f'a{o // 4}'
                raise Unsupported(f'stack read {op}')
            f = {'byte': 'u8', 'word': 'u16', 'dword': 'u32'}[size]
            return f'm.{f}({reg} + {hx(off)})' if off >= 0 else f'm.{f}({reg} - {hx(-off)})'
        raise Unsupported(op)

    while True:
        if k in seen:
            raise Unsupported('loop')
        seen.add(k)
        i = ins[k]
        mn, op = i.mnemonic, i.op_str
        ops = [x.strip() for x in op.split(',')] if op else []
        nxt = ins[k + 1] if k + 1 < len(ins) else None
        k += 1
        if mn == 'push':
            d -= 4
            stack.append((d, val(ops[0])))
            continue
        if mn == 'pop':
            if not stack or stack[-1][0] != d:
                raise Unsupported('pop')
            stack.pop()
            d += 4
            continue
        if mn == 'add' and ops[0] == 'esp':
            n = int(ops[1], 0)
            for _ in range(n // 4):
                stack.pop()
            d += n
            continue
        if mn == 'xor' and ops[0] == ops[1] and ops[0] in REG32:
            out.append(f'{ops[0]} = 0;')
            if ops[0] == 'ecx':
                ecx_set = True
            continue
        if mn == 'or' and ops[1] in ('0xffffffff', '-1') and ops[0] in REG32:
            out.append(f'{ops[0]} = 0xffffffff;')
            continue
        if mn == 'mov':
            dst, src = ops
            mm = mem(dst)
            if mm:
                size, reg, off = mm
                if reg == 'esp':
                    raise Unsupported(f'stack write {op}')
                f = {'byte': 'w8', 'word': 'w16', 'dword': 'w32'}[size]
                where = f'{reg} + {hx(off)}' if off >= 0 else f'{reg} - {hx(-off)}'
                out.append(f'm.{f}({where}, {val(src)});')
                continue
            if dst in REG32:
                out.append(f'{dst} = {val(src)};')
                if dst == 'ecx':
                    ecx_set = True
                continue
            if dst in SUB8:
                r = SUB8[dst]
                out.append(f'{r} = (({r} & ~0xff) | ({val(src)} & 0xff)) >>> 0;')
                continue
            if dst in SUB16:
                r = SUB16[dst]
                out.append(f'{r} = (({r} & ~0xffff) | ({val(src)} & 0xffff)) >>> 0;')
                continue
            raise Unsupported(f'mov {op}')
        if mn == 'lea':
            mm = re.fullmatch(r'(\w+), \[(\w+) ([+-]) (0x[0-9a-f]+|\d+)\]', op)
            if mm and mm.group(2) != 'esp':
                sgn = mm.group(3)
                out.append(f'{mm.group(1)} = ({mm.group(2)} {sgn} {mm.group(4)}) >>> 0;')
                if mm.group(1) == 'ecx':
                    ecx_set = True
                continue
            raise Unsupported(f'lea {op}')
        if mn == 'call':
            if re.fullmatch(r'0x[0-9a-f]+', op):
                t = int(op, 16)
                if nxt is not None and nxt.mnemonic == 'add' and nxt.op_str.startswith('esp,'):
                    n = int(nxt.op_str.split(',')[1], 0) // 4
                    pop = False
                else:
                    n = code.pops(t) // 4
                    pop = True
                a = [e for _, e in reversed(stack[len(stack) - n:])] if n else []
                ec = 'ecx' if ecx_set else 'null'
                out.append(f'eax = at(R, E - {hx(-(d - 4))}, {t:#010x}, {", ".join([ec] + a)});')
                if pop:
                    for _ in range(n):
                        stack.pop()
                    d += 4 * n
                ecx_set = False
                last_new = t == NEW
                continue
            raise Unsupported(f'call {op}')
        if mn == 'test' and ops == ['eax', 'eax'] and last_new and nxt is not None and nxt.mnemonic == 'je':
            out.append("if (!eax) throw new Error('operator new returned 0');")
            k += 1          # the je: never taken
            continue
        if mn == 'jmp' and re.fullmatch(r'0x[0-9a-f]+', op):
            t = int(op, 16)
            if t in at:
                k = at[t]
                continue
            ec = 'ecx' if ecx_set else 'null'
            out.append(f'return at(R, E - {hx(-d)}, {t:#010x}, {ec});')
            break
        if mn == 'ret':
            out.append('return eax;')
            break
        raise Unsupported(f'{i.address:08x} {mn} {op}')
    nargs = max(args) if args else 0
    pops = code.pops(addr) // 4
    nargs = max(nargs, pops)
    params = ', '.join(['ecx'] + [f'a{q}' for q in range(1, nargs + 1)])
    return nargs, params, out


def main():
    code = Code()
    for s in sys.argv[1:]:
        a = int(s, 16)
        try:
            n, params, body = draft(code, a)
        except Unsupported as e:
            print(f'  // {a:08x}: by hand ({e})')
            continue
        print(f'  def({a:#010x}, {n}, \'u32\', false, (R, {params}) => {{')
        print('    const m = R.m, E = R.sp;')
        print('    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;')
        for line in body:
            print('    ' + line)
        print('  });')


if __name__ == '__main__':
    main()
