"""W1-J2: a first draft of the JS port of a straight-line original function
of the rule-group load (the competition constructors and the per-nation
competition setups are dozens of these), from the user's own exe.

w1j1_xlate.py extended for leg J2's shapes: the SEH prologue and epilogue
(fs:[0]) are left out (the thread block is not compared); stack locals
([esp + n] below the return address) are read and written in the
runtime's stack at the original's addresses (E - offset); virtual calls
(call dword ptr [reg + n]) go through `vat`, their arguments being the
pushes since the last call that are not saved registers; the null checks
after the pool allocation 0071d440 and after the constructor called on
its result become assertions (the pool never hands out 0 with the
stand-in allocator, a constructor returns its object). Anything else
stops the draft and the function is ported by hand. Every draft is
checked against the original step by step and call by call
(src/test/game-dbj2.test.js) like a hand port.

  copy/venv-oracle/bin/python -I tools/game-oracle/w1j2_xlate.py <hex addr> ...
"""
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import w1j1_xlate as X                                # noqa: E402
from w1j1_xlate import REG32, SUB8, SUB16, Unsupported, hx, mem   # noqa: E402

POOL_NEW = 0x0071d440


def draft(code, addr):
    ins = code.ins(addr)
    at = {i.address: k for k, i in enumerate(ins)}
    out = []
    d = 0                      # esp - entry esp
    stack = []                 # [(offset, js expression, is a saved register)]
    assigned = set()           # registers written so far
    args = set()
    k = 0
    seen = set()
    last_call = None           # target of the call just made ('v' for a virtual call)
    from_new = False           # ecx of the call just made came from 0071d440's result

    def sp(o):
        return f'E - {hx(-o)}' if o < 0 else f'E + {hx(o)}'

    def val(op):
        if op in REG32:
            return op
        if op in SUB8:
            return f'({SUB8[op]} & 0xff)'
        if op in SUB16:
            return f'({SUB16[op]} & 0xffff)'
        if re.fullmatch(r'-?(0x[0-9a-f]+|\d+)', op):
            return hx(int(op, 0) & 0xffffffff)
        mm = mem(op)
        if mm:
            size, reg, off = mm
            f = {'byte': 'u8', 'word': 'u16', 'dword': 'u32'}[size]
            if reg == 'esp':
                o = d + off
                if o >= 4 and o % 4 == 0:
                    args.add(o // 4)
                    mask = {'byte': ' & 0xff', 'word': ' & 0xffff', 'dword': ''}[size]
                    return f'(a{o // 4}{mask})' if mask else f'a{o // 4}'
                return f'm.{f}({sp(o)})'
            return f'm.{f}({reg} + {hx(off)})' if off >= 0 else f'm.{f}({reg} - {hx(-off)})'
        raise Unsupported(op)

    def set_reg(r):
        assigned.add(r)

    def cleanup(j):
        """The caller's `add esp, n` after the call at ins[j - 1] (looking
        past moves and tests only), or None."""
        for q in ins[j:j + 4]:
            if q.mnemonic == 'add' and q.op_str.startswith('esp,'):
                return int(q.op_str.split(',')[1], 0) // 4
            if q.mnemonic not in ('mov', 'test', 'movsx', 'movzx', 'lea'):
                return None
            if q.op_str.split(',')[0].strip() == 'esp':
                return None
        return None

    def call_args(n):
        a = [e for _, e, _s in reversed(stack[len(stack) - n:])] if n else []
        return a

    while True:
        if k in seen:
            raise Unsupported('loop')
        seen.add(k)
        i = ins[k]
        mn, op = i.mnemonic, i.op_str
        ops = [x.strip() for x in op.split(',')] if op else []
        nxt = ins[k + 1] if k + 1 < len(ins) else None
        k += 1
        if 'fs:[0]' in op:
            if mn == 'mov' and ops[0] in REG32:
                out.append(f'{ops[0]} = 0;   // the SEH chain head (not modelled)')
                set_reg(ops[0])
            continue
        if mn == 'push':
            d -= 4
            saved = ops[0] in REG32 and ops[0] not in assigned and ops[0] != 'ecx'
            v = val(ops[0])
            if not saved and (ops[0] in REG32 or ops[0] in SUB8 or ops[0] in SUB16):
                # a register's value at the push (it may change before the call)
                v = f'p{len(out)}'
                out.append(f'const {v} = {val(ops[0])};')
            stack.append((d, v, saved))
            continue
        if mn == 'pop':
            if not stack or stack[-1][0] != d:
                raise Unsupported('pop')
            stack.pop()
            d += 4
            continue
        if mn in ('add', 'sub') and ops[0] == 'esp':
            n = int(ops[1], 0) * (1 if mn == 'add' else -1)
            if n > 0:
                for _ in range(n // 4):
                    if stack and stack[-1][0] < d + n:
                        stack.pop()
            d += n
            continue
        if mn == 'xor' and ops[0] == ops[1] and ops[0] in REG32:
            out.append(f'{ops[0]} = 0;')
            set_reg(ops[0])
            continue
        if mn == 'xor' and ops[0] == ops[1] and ops[0] in SUB8:
            r = SUB8[ops[0]]
            out.append(f'{r} = ({r} & ~0xff) >>> 0;')
            set_reg(r)
            continue
        if mn == 'or' and ops[1] in ('0xffffffff', '-1') and ops[0] in REG32:
            out.append(f'{ops[0]} = 0xffffffff;')
            set_reg(ops[0])
            continue
        if mn == 'mov':
            dst, src = ops
            mm = mem(dst)
            if mm:
                size, reg, off = mm
                f = {'byte': 'w8', 'word': 'w16', 'dword': 'w32'}[size]
                if reg == 'esp':
                    out.append(f'm.{f}({sp(d + off)}, {val(src)});')
                    continue
                where = f'{reg} + {hx(off)}' if off >= 0 else f'{reg} - {hx(-off)}'
                out.append(f'm.{f}({where}, {val(src)});')
                continue
            if dst in REG32:
                if dst == 'ecx' and src == 'eax' and last_call == POOL_NEW:
                    from_new = True
                out.append(f'{dst} = {val(src)};')
                set_reg(dst)
                continue
            if dst in SUB8:
                r = SUB8[dst]
                out.append(f'{r} = (({r} & ~0xff) | ({val(src)} & 0xff)) >>> 0;')
                set_reg(r)
                continue
            if dst in SUB16:
                r = SUB16[dst]
                out.append(f'{r} = (({r} & ~0xffff) | ({val(src)} & 0xffff)) >>> 0;')
                set_reg(r)
                continue
            raise Unsupported(f'mov {op}')
        if mn == 'lea':
            mm = re.fullmatch(r'(\w+), \[(\w+)(?: ([+-]) (0x[0-9a-f]+|\d+))?\]', op)
            if mm and mm.group(1) in REG32:
                base, sgn, off = mm.group(2), mm.group(3) or '+', int(mm.group(4) or '0', 0)
                if base == 'esp':
                    out.append(f'{mm.group(1)} = u32({sp(d + off)});')
                else:
                    out.append(f'{mm.group(1)} = ({base} {sgn} {hx(off)}) >>> 0;')
                set_reg(mm.group(1))
                continue
            raise Unsupported(f'lea {op}')
        if mn == 'call':
            last = sum(1 for _ in stack)
            if re.fullmatch(r'0x[0-9a-f]+', op):
                t = int(op, 16)
                c = cleanup(k)
                if c is not None:
                    n = c
                    pop = False
                else:
                    n = code.pops(t) // 4
                    pop = True
                if any(s for _, _, s in stack[len(stack) - n:]):
                    raise Unsupported(f'saved register as an argument of {t:08x}')
                out.append(f'eax = at(R, {sp(d - 4)}, {t:#010x}, {", ".join(["ecx"] + call_args(n))});')
                if pop:
                    for _ in range(n):
                        stack.pop()
                    d += 4 * n
                last_call = t if not (from_new and t != POOL_NEW) else 'ctor'
                from_new = False
                set_reg('eax')
                continue
            mm = mem(op)
            if mm and mm[0] == 'dword' and mm[1] in REG32:
                n = 0
                for _, _, s in reversed(stack):
                    if s:
                        break
                    n += 1
                c = cleanup(k)
                if c is not None:
                    n = c
                    pop = False
                else:
                    pop = True
                out.append(f'eax = vat(R, {sp(d - 4)}, ecx, {hx(mm[2])}{"".join(", " + a for a in call_args(n))});'
                           f'   // via {mm[1]} (the vftable of ecx)')
                if pop:
                    for _ in range(n):
                        stack.pop()
                    d += 4 * n
                last_call = 'v'
                set_reg('eax')
                continue
            raise Unsupported(f'call {op}')
        if (mn == 'test' and ops == ['eax', 'eax'] and last_call in (POOL_NEW, 'ctor') and nxt is not None
                and nxt.mnemonic == 'je'):
            what = 'the pool' if last_call == POOL_NEW else 'the constructor'
            out.append(f"if (!eax) throw new Error('{what} returned 0');")
            k += 1          # the je: never taken
            continue
        if mn == 'jmp' and re.fullmatch(r'0x[0-9a-f]+', op):
            t = int(op, 16)
            if t in at:
                k = at[t]
                continue
            raise Unsupported('tail jump')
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
    code = X.Code()
    for s in sys.argv[1:]:
        a = int(s, 16)
        try:
            n, params, body = draft(code, a)
        except Unsupported as e:
            print(f'  // {a:08x}: by hand ({e})')
            continue
        print(f'  def({a:#010x}, {n}, \'u32\', (R, {params}) => {{')
        print('    const m = R.m, E = R.sp;')
        print('    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;')
        for line in body:
            print('    ' + line)
        print('  });')


if __name__ == '__main__':
    main()
