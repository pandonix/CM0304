"""Turns 00564a60 (how a goal was scored) into JS: flag_choice.py [START]

The function gets (flags, string, number), tests bits of the flags and the
rest of the number divided by a constant, and says one sentence. Prints a JS
function (flags, n) of the sentence's address, 0 for none; the texts
themselves are not printed. Anything it does not understand stops it with the
address. Run with the oracle's Python; the exe is read from copy/.
"""
import re, sys
from pathlib import Path
import capstone
sys.path.insert(0, str(Path(__file__).resolve().parent))
from text_choice import Image

im, md = Image(), capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32)
SAY = 0x977690
ARG = {4: 'f', 8: 'out', 0xc: 'n'}


def ins(a):
    i = next(md.disasm(im.at(a, 15), a))
    return i.mnemonic, [s.strip() for s in i.op_str.split(',')], a + i.size


def stop(a, *why): raise SystemExit('%x: %s' % (a, ' '.join(map(str, why))))


def walk(a, reg, depth, stack, flags):
    """the tree from a: an address (int) or (condition, yes, no) or (value, [cases], other)"""
    reg = dict(reg); stack = list(stack)
    while True:
        op, o, nxt = ins(a)
        val = lambda s: ('#', int(s, 0)) if re.match(r'-?(0x)?[0-9a-f]+$', s) else reg.get(s) or stop(a, op, s, 'unknown')
        if op == 'nop' or op == 'lea' and o[0] in o[1]: pass
        elif op == 'mov' and o[1].startswith('dword ptr [esp'):
            k = int((re.search(r'\+ (\w+)', o[1]) or stop(a, o)).group(1), 0) - depth
            reg[o[0]] = ARG.get(k) or stop(a, 'argument', k)
        elif op == 'push': stack.append(o[0] if o[0] in ('esi', 'edi', 'ebx') else int(o[0], 0)); depth += 4
        elif op == 'test':
            if o[0] == o[1] and o[0] in reg: flags = ('cmp', reg[o[0]], 0)
            else:
                r, sh = {'al': ('eax', 0), 'ah': ('eax', 8), 'cl': ('ecx', 0), 'ch': ('ecx', 8), 'dl': ('edx', 0), 'dh': ('edx', 8)}.get(o[0], (o[0], 0))
                m = 0xff if o[0] == o[1] else int(o[1], 0)                # (a byte with itself: its sign, for js and jns)
                flags = ('bit', reg[r], (m << sh) & 0xffffffff)
                if o[0] == o[1]: flags += ('byte',)
        elif op == 'and' and int(o[1], 0) == 0x80000003 or op == 'and' and int(o[1], 0) == 0x80000001:
            q = (int(o[1], 0) & 0xff) + 1                                  # and / jns / dec / or / inc: the rest by 4 or 2
            j = ins(nxt)
            if j[0] != 'jns': stop(a, 'rest')
            reg[o[0]] = '%s %% %d' % (reg[o[0]], q); a = int(j[1][0], 16); flags = ('cmp', reg[o[0]], 0); continue
        elif op == 'cdq': pass
        elif op == 'idiv':
            d = reg[o[0]]
            if not isinstance(d, tuple): stop(a, 'divided by', d)
            reg['edx'] = '%s %% %d' % (reg['eax'], d[1]); reg['eax'] = None
        elif op == 'mov' and re.match(r'(0x)?[0-9a-f]+$', o[1]): reg[o[0]] = ('#', int(o[1], 0))
        elif op == 'mov' and o[1] in reg: reg[o[0]] = reg[o[1]]
        elif op == 'sub' or op == 'dec':
            v = reg[o[0]]; e, k = v if isinstance(v, tuple) else (v, 0)
            k += int(o[1], 0) if op == 'sub' else 1
            reg[o[0]] = (e, k); flags = ('cmp', e, k)
        elif op == 'cmp': flags = ('cmp', reg[o[0]], int(o[1], 0))
        elif op in ('je', 'jne', 'ja', 'js', 'jns'):
            t = int(o[0], 16)
            if op in ('js', 'jns'):
                if flags[3:] != ('byte',): stop(a, op)
                c = flags[2] & 0x80808080
                flags = ('bit', flags[1], c); op = 'jne' if op == 'js' else 'je'
            if op == 'ja':
                n = flags[2]; j = ins(nxt)
                if j[0] != 'jmp' or 'ptr' not in j[1][0]: stop(a, 'ja')
                tb = int(re.search(r'\+ (0x\w+)\]', j[1][0]).group(1), 16)
                return ('sw', flags[1], [walk(im.u32(tb + 4 * i), reg, depth, stack, None) for i in range(n + 1)], walk(t, reg, depth, stack, None))
            c = '(%s & 0x%x)' % flags[1:3] if flags[0] == 'bit' else None
            yes, no = (walk(nxt, reg, depth, stack, flags), walk(t, reg, depth, stack, flags)) if op == 'je' else (walk(t, reg, depth, stack, flags), walk(nxt, reg, depth, stack, flags))
            if flags[0] == 'bit': return ('if', c + ' !== 0', yes, no)
            return ('if', '%s === %d' % flags[1:], no, yes)
        elif op == 'jmp' and o[0].startswith('0x'): a = int(o[0], 16); continue
        elif op == 'call':
            if int(o[0], 16) != SAY or stack[-2:-1] != [0] or reg['ecx'] != 'out': stop(a, op, o, stack, reg)
            return stack[-1]
        elif op == 'ret': return 0
        else: stop(a, op, o)
        a = nxt


def same(t):                                                           # a test whose two ends are the same is none
    if isinstance(t, int): return t
    if t[0] == 'if':
        y, n = same(t[2]), same(t[3])
        return y if y == n else ('if', t[1], y, n)
    c, o = [same(x) for x in t[2]], same(t[3])
    return ('sw', t[1], c, o)


def show(t, ind):
    p = '  ' * ind
    if isinstance(t, int): return [p + 'return %s;' % ('0x%08x' % t if t else '0')]
    if t[0] == 'if':
        if isinstance(t[2], int): return [p + 'if (%s) return 0x%08x;' % (t[1], t[2])] + show(t[3], ind)
        return [p + 'if (%s) {' % t[1]] + show(t[2], ind + 1) + [p + '}'] + show(t[3], ind)
    if all(isinstance(x, int) for x in t[2]) and isinstance(t[3], int):
        return [p + 'return [%s][%s] || %s;' % (', '.join('0x%08x' % x for x in t[2]), t[1], '0x%08x' % t[3] if t[3] else '0')]
    r = [p + 'switch (%s) {' % t[1]]
    for i, x in enumerate(t[2]): r += [p + '  case %d:' % i] + show(x, ind + 2)
    return r + [p + '  default:'] + show(t[3], ind + 2) + [p + '}']


if __name__ == '__main__':
    t = same(walk(int(sys.argv[1], 16) if len(sys.argv) > 1 else 0x564a60, {}, 0, [], None))
    print('  // 00564a60: how a goal was scored\n  function goal(f, n) {'); print('\n'.join(show(t, 2))); print('  }')
