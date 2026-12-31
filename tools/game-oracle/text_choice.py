"""Turns the part of a message's text function that picks a sentence into JS.

  text_choice.py START EXIT THIS NAME [REGISTER=VALUE ...]

START: where the picking begins, EXIT: where all of it ends up, THIS: the
register that holds the message, NAME: the name of the JS function. The part
may only read the message's own fields, ask objects for their number (vf 8)
and say one sentence. Prints a function of the scribe x that returns the
sentence's address (negative: written with 0097cef0, which clears first),
0 for none. Texts themselves are not printed, only where they are.
Anything it does not understand stops it with the address: do that by hand.
Run with the oracle's Python; the exe is read from copy/.
"""
import re, struct, sys
from pathlib import Path
import capstone

ROOT = Path(__file__).resolve().parents[2]
SAY = {0x977690: 1, 0x97cef0: -1}
FULL = {}
for f in ('a', 'b', 'c', 'd'):
    FULL['e%sx' % f] = FULL['%sx' % f] = FULL['%sl' % f] = FULL['%sh' % f] = f
for f in ('si', 'di', 'bp', 'sp'):
    FULL['e' + f] = FULL[f] = f


class Image:
    def __init__(self):
        sys.path.insert(0, str(ROOT / 'tools/match-oracle'))
        from oracle_lib import EXES
        from pe import PE
        pe = PE(EXES['4.1.5']['exe'])
        self.base, self.data = pe.image_base, pe.image()

    def at(self, a, n): return bytes(self.data[a - self.base:a - self.base + n])
    def u32(self, a): return struct.unpack('<I', self.at(a, 4))[0]
    def u8(self, a): return self.at(a, 1)[0]


class V:                                                               # a value: a text for JS, its width, what is taken off, a constant
    def __init__(self, js, w=4, off=0, const=None): self.js, self.w, self.off, self.const = js, w, off, const


NEG = {'je': 'jne', 'jne': 'je', 'jl': 'jge', 'jge': 'jl', 'jg': 'jle', 'jle': 'jg', 'ja': 'jbe', 'jbe': 'ja', 'jb': 'jae', 'jae': 'jb', 'js': 'jns', 'jns': 'js'}
OPS = {'je': '===', 'jne': '!==', 'jl': '<', 'jge': '>=', 'jg': '>', 'jle': '<=', 'ja': '>', 'jbe': '<=', 'jb': '<', 'jae': '>='}


class Choice:
    def __init__(self, im, exit_, this):
        self.im, self.exit, self.this, self.cache = im, exit_, FULL[this], {}
        self.md = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32)
        self.dup, self.twice = 0, []

    def ins(self, a):
        if a not in self.cache:
            i = next(self.md.disasm(self.im.at(a, 15), a), None)
            if i is None: raise SystemExit('%x: no instruction' % a)
            self.cache[a] = (i.mnemonic, i.op_str, i.size)
        return self.cache[a]

    def bad(self, a, why='not understood'):
        m, o, _ = self.ins(a)
        raise SystemExit('%x: %s: %s %s' % (a, why, m, o))

    def field(self, s, regs, a):
        m = re.match(r'(byte|word|dword) ptr \[(\w+)(?: \+ (0x[0-9a-f]+|\d+))?\]$', s)
        if not m: return None
        w, r, o = m.group(1), FULL.get(m.group(2)), int(m.group(3) or '0', 0)
        if r == 'sp': return V('?stack', 4)
        if r != self.this:
            v = regs.get(r)
            return V('m.%s(u32(%s + %s))' % ({'byte': 'u8', 'word': 'u16', 'dword': 'u32'}[w], v.js, hex(o)), {'byte': 1, 'word': 2, 'dword': 4}[w]) if v and v.js != '?' else V('?')
        return V('%s(%s)' % (w[0], hex(o)), {'byte': 1, 'word': 2, 'dword': 4}[w])

    def cond(self, j, fl, a):
        if fl is None: self.bad(a, 'no flags')
        op, l, r = fl
        if '?' in l.js: self.bad(a, 'unknown value tested')
        if op == 'and':                                                # test x, mask
            if j in ('je', 'jne'): return '(%s & %s) %s 0' % (l.js, r, OPS[j])
            self.bad(a, 'mask')
        r = r + l.off
        js = l.js
        if j in ('js', 'jns'): j = {'js': 'jl', 'jns': 'jge'}[j]
        if j in ('jl', 'jge', 'jg', 'jle'):
            if l.w < 4:
                js = ('i8(%s)' if l.w == 1 else 'i16(%s)') % js if not js.startswith('s(') else js
                lim = 1 << (8 * l.w); r = r - lim if r >= lim // 2 else r
            elif re.match(r'(d\(|m\.u32)', js): js = 'i32(%s)' % js
            if r >= 1 << 31: r -= 1 << 32
        elif j in ('je', 'jne') and js.startswith('s(') and r >= 0x80: r -= 0x100
        return '%s %s %s' % (js, OPS[j], hex(r) if abs(r) > 9 else r)

    # what the code from a to end does: (lines, how it ends): 'end' reached, 'out' (said, or left), ('jmp', T)
    def seq(self, a, end, regs, facts, depth=0, lit=None):
        regs, facts, out, fl = dict(regs), dict(facts), [], None
        if depth > 60: raise SystemExit('%x: too deep' % a)
        while True:
            if a == self.exit: out.append('return 0;'); return out, 'out'
            if a == end: self.last = regs; return out, 'end'
            m, o, n = self.ins(a)
            nxt = a + n
            ops = [s.strip() for s in o.split(',')] if o else []
            imm = lambda s: int(s, 16) if re.match(r'-?0x[0-9a-f]+$', s) else int(s) if re.match(r'-?\d+$', s) else None
            if m == 'push':
                v = imm(o)
                if v is None and FULL.get(o) in regs: v = regs[FULL[o]].const
                if v is not None and 0xab0000 <= v < 0xd40000: lit = v
                elif v is None: lit = None
            elif m == 'call':
                t = imm(o)
                if t in SAY:
                    if lit is None: self.bad(a, 'no sentence')
                    self.after(nxt, lit)
                    out.append('return %s0x%08x;' % ('-' if SAY[t] < 0 else '', lit)); return out, 'out'
                g = re.match(r'dword ptr \[(\w+) \+ 8\]$', o)
                if g and 'c' in regs and '?' not in regs['c'].js:
                    k = re.match(r'd\((\w+)\)$', regs['c'].js)
                    if not k: self.bad(a)
                    regs = {**regs, 'a': V('id(%s)' % k.group(1)), 'c': V('?'), 'd': V('?')}
                elif t == 0x4143b0 and regs.get('c') and regs['c'].js.startswith('at('):
                    regs = {**regs, 'a': V('sort(%s)' % regs['c'].js[3:-1], 2), 'c': V('?'), 'd': V('?')}
                else: self.bad(a)
            elif m == 'lea':
                g = re.match(r'dword ptr \[(\w+) \+ (0x[0-9a-f]+|\d+)\]$|\[(\w+) \+ (0x[0-9a-f]+|\d+)\]$', ops[1])
                r, k = (g.group(1) or g.group(3), g.group(2) or g.group(4)) if g else (None, None)
                if FULL.get(r) == self.this: regs[FULL[ops[0]]] = V('at(%s)' % k)
                elif ops[0] == ops[1].strip('[]'): pass
                elif r and FULL.get(r) in regs and regs[FULL[r]].js.startswith('id'): self.bad(a)
                else: regs[FULL[ops[0]]] = V('?')
            elif m in ('mov', 'movsx', 'movzx'):
                d = FULL.get(ops[0])
                g = re.match(r'dword ptr \[esp \+ (\w+)\]$', ops[0])
                if g and ops[1] in ('eax', 'ecx', 'edx'): d = 'stack ' + g.group(1)          # (put away and read again without a push between)
                if d is None and re.match(r'\w+ ptr \[esp', ops[0]): regs['stack ' + ops[0].split()[-1][:-1]] = V('?'); a = nxt; continue
                if d is None: self.bad(a, 'writes')
                g = re.match(r'dword ptr \[esp \+ (\w+)\]$', ops[1])
                if g and 'stack ' + g.group(1) in regs: regs[d] = regs['stack ' + g.group(1)]; a = nxt; continue
                if FULL.get(ops[1]): v = regs.get(FULL[ops[1]], V('?'))
                elif imm(ops[1]) is not None: v = V(str(imm(ops[1])), 4, 0, imm(ops[1]))
                else:
                    g = re.match(r'byte ptr \[(\w+) \+ (0x[0-9a-f]+)\]$', ops[1])
                    if m == 'movzx' and g and int(g.group(2), 16) > 0x400000:
                        v = V('table'); v.of, v.bytes = regs[FULL[g.group(1)]], int(g.group(2), 16)
                    else: v = self.field(ops[1], regs, a)
                    if v is None: self.bad(a)
                    if v.js == 'd(0x0)': v = V('vt')
                if m == 'movsx' and v.js.startswith('b('): v = V('s' + v.js[1:])
                elif m == 'movsx' and v.w == 2: v = V('i16(%s)' % v.js)
                elif FULL.get(ops[0]) and ops[0][-1] in 'lh' and v.w == 4 and '?' not in v.js and v.const is None: self.bad(a, 'part')
                regs[d] = v
            elif m == 'xor' and ops[0] == ops[1]: regs[FULL[ops[0]]] = V('0', 4, 0, 0)
            elif m == 'cdq': regs['d'] = V('?')
            elif m == 'or' and FULL.get(ops[0]):
                v = self.field(ops[1], regs, a)
                if v is None or '?' in v.js: self.bad(a)
                regs[FULL[ops[0]]] = V('(%s | %s)' % (regs[FULL[ops[0]]].js, v.js)); fl = ('cmp', regs[FULL[ops[0]]], 0)
            elif m == 'idiv':
                q = regs[FULL[ops[0]]].const
                if not q: self.bad(a)
                regs = {**regs, 'd': V('%s %% %d' % (regs['a'].js, q)), 'a': V('?')}
                regs['d'].mod = q
            elif m == 'and' and re.match(r'0x8000000[137f]$', ops[1]) and self.ins(nxt)[0] == 'jns':
                q = int(ops[1], 16) - 0x80000000 + 1; r = FULL[ops[0]]
                nxt = int(self.ins(nxt)[1], 16)                        # (jns; dec; or; inc: the rest of a division)
                regs[r] = V('%s %% %d' % (regs[r].js, q)); fl = ('cmp', regs[r], 0)
            elif m in ('test', 'cmp'):
                if FULL.get(ops[0]): l = regs.get(FULL[ops[0]], V('?'))
                else: l = self.field(ops[0], regs, a)
                if l is None: self.bad(a)
                if FULL.get(ops[0]) and ops[0][-1] == 'l' and l.w > 1 and l.const is None and '?' not in l.js and (m == 'cmp' or ops[0] == ops[1]): l = V('(%s & 0xff)' % l.js, 1)
                if m == 'test' and ops[0] == ops[1]: fl = ('cmp', l, 0)
                else:
                    r = imm(ops[1])
                    if r is None:
                        rv = regs.get(FULL.get(ops[1])) or self.field(ops[1], regs, a)
                        if rv is None or '?' in rv.js: self.bad(a)
                        if rv.const is not None: r = rv.const
                        elif m == 'test' and l.w == 1 and rv.w == 1: fl = ('and', l, rv.js); a = nxt; continue
                        else: self.bad(a)
                    if m == 'test' and ops[0][-1] == 'h' and l.w > 1: r <<= 8
                    fl = ('and', l, hex(r)) if m == 'test' else ('cmp', l, r)
            elif m in ('sub', 'dec') and FULL.get(ops[0]):
                r = FULL[ops[0]]; v = regs.get(r, V('?')); k = 1 if m == 'dec' else imm(ops[1])
                if r == 'sp': a = nxt; continue
                if k is None: self.bad(a)
                regs[r] = V(v.js, v.w, v.off + k); fl = ('cmp', regs[r], 0)
            elif m == 'add' and FULL.get(ops[0]) and FULL.get(ops[1]):
                p, q = regs.get(FULL[ops[0]], V('?')), regs.get(FULL[ops[1]], V('?'))
                regs[FULL[ops[0]]] = V('(%s + %s)' % (p.js, q.js)) if '?' not in p.js + q.js else V('?')
            elif m == 'add' and FULL.get(ops[0]) in regs and imm(ops[1]) is not None:
                v = regs[FULL[ops[0]]]; regs[FULL[ops[0]]] = V(v.js, v.w, v.off - imm(ops[1])); fl = ('cmp', regs[FULL[ops[0]]], 0)
            elif m in ('add', 'pop', 'nop') and (m == 'nop' or FULL.get(ops[0]) in ('sp', self.this) or m == 'pop'): pass
            elif m == 'jmp':
                g = re.match(r'dword ptr \[(\w+)\*4 \+ (0x[0-9a-f]+)\]$', o)
                if g: out += self.switch(a, regs[FULL[g.group(1)]], int(g.group(2), 16), facts, regs, depth); return out, 'out'
                t = int(o, 16)
                if t == end: self.last = regs; return out, 'end'
                if end is not None and a < t <= end: a = t; continue
                g = self.tail(t, regs, facts, lit, depth)
                if g is not None: return out + g, 'out'
                self.last = regs
                return out, ('jmp', t)
            elif m in NEG:
                t = int(o, 16)
                if fl and fl[1].const is None and getattr(fl[1], 'limit', None) is None and m == 'ja': fl[1].limit = (fl[2] + fl[1].off, t)
                c, nc = self.cond(m, fl, a), self.cond(NEG[m], fl, a)
                known = facts.get(c)
                if known is True: a = t; continue
                if known is False or facts.get(nc) is True: a = nxt; continue
                if m == 'ja' and self.ins(nxt)[0] in ('jmp', 'movzx', 'xor'): # the limit of a switch: its own default
                    regs['limit'] = (t, fl[2] + fl[1].off); a = nxt; continue
                yes, no = {**facts, c: True, nc: False}, {**facts, nc: True, c: False}
                if t <= a or end is not None and t > end or t == self.exit:
                    if end is not None and self.leads(end, t, regs, yes): t = end
                    else:
                        b = self.tail(t, regs, yes, lit, depth)
                        if b is None: self.bad(a, 'crosses')
                        out += self.when(c, b); facts = no; a = nxt; continue
                body, how = self.seq2(nxt, t, regs, no, lit, depth + 1)
                if isinstance(how, tuple):                             # if ... else ...
                    at_if = self.last
                    j = how[1]
                    other, how2 = self.seq2(t, j, regs, yes, lit, depth + 1)
                    out += self.when(nc, body) + (['else {'] + ['  ' + s for s in other] + ['}'] if other else [])
                    if how2 == 'end': regs = self.meet(self.meet(regs), at_if)
                    a = j; continue
                out += self.when(nc, body)
                if how == 'out': facts = yes
                else: regs = self.meet(regs)
                a = t; continue
            else: self.bad(a)
            a = nxt

    def seq2(self, a, end, regs, facts, lit, depth): return self.seq(a, end, regs, facts, depth, lit)

    # two ways come together: a register that differs is not known any more
    def meet(self, regs, other=None):
        o = self.last if other is None else other
        return {r: v if r in o and (o[r].js, o[r].off) == (v.js, v.off) else V('?') for r, v in regs.items()}

    # the code after the sentence only goes to the exit
    def after(self, a, lit):
        for _ in range(8):
            if a == self.exit: return
            m, o, n = self.ins(a)
            if m == 'jmp' and re.match('0x', o): a = int(o, 16)
            elif m == 'push' and o in ('0', hex(lit)) or m == 'mov' and re.match(r'ecx, e(si|di|bx)$', o): a += n
            elif m == 'call' and int(o, 16) in SAY: self.twice.append(lit); a += n      # (the same once more)
            else: self.bad(a, 'more is done after the sentence')
        self.bad(a, 'more is done after the sentence')

    # a jump out of the part: the sentence said there, or that code once more
    def tail(self, t, regs, facts, lit, depth, strict=False):
        if t == self.exit: return ['return 0;']
        b, l = t, lit
        for _ in range(5):
            m, o, n = self.ins(b)
            if m == 'push' and re.match(r'0x[ab c][0-9a-f]{5}$', o): l = int(o, 16)
            elif m == 'mov' and re.match(r'ecx, \w+$', o) or m == 'push' and o == '0' or m == 'lea' and o.startswith('ecx, [esp') or m == 'mov' and re.match(r'e(si|di), dword ptr \[esp', o): pass
            elif m == 'jmp' and re.match('0x', o): b = int(o, 16); continue
            elif m == 'call' and re.match('0x', o) and int(o, 16) in SAY and l is not None:
                self.after(b + n, l)
                return ['return %s0x%08x;' % ('-' if SAY[int(o, 16)] < 0 else '', l)]
            else: break
            b += n
        try: body, how = self.seq(t, None, regs, facts, depth + 1, lit)
        except SystemExit as e:
            if strict: raise
            self.why = str(e); return None
        self.dup += 1
        return body if how == 'out' else None

    # from a with these facts the code comes to t without doing anything
    def leads(self, a, t, regs, facts):
        regs, fl = dict(regs), None
        for _ in range(40):
            if a == t: return True
            m, o, n = self.ins(a)
            ops = [s.strip() for s in o.split(',')]
            if m == 'mov' and FULL.get(ops[0]):
                v = regs.get(FULL[ops[1]]) if FULL.get(ops[1]) else self.field(ops[1], regs, a)
                if v is None: return False
                regs[FULL[ops[0]]] = v
            elif m in ('test', 'cmp') and FULL.get(ops[0]) and (ops[0] == ops[1] or re.match(r'-?(0x)?[0-9a-f]+$', ops[1])):
                l = regs.get(FULL[ops[0]])
                if l is None: return False
                fl = ('cmp', l, 0 if ops[0] == ops[1] else int(ops[1], 0)) if m == 'cmp' or ops[0] == ops[1] else None
                if fl is None: return False
            elif m in NEG and fl:
                c = self.cond(m, fl, a)
                if facts.get(c) is None: return False
                if facts[c]: a = int(o, 16); continue
            else: return False
            a += n
        return False

    def switch(self, a, v, table, facts, regs, depth):
        dflt, limit = regs.get('limit', (None, None))
        by, ks = {}, None
        if v.js == 'table': idx, get = v.of, lambda k: self.im.u32(table + 4 * self.im.u8(v.bytes + k))
        else: idx, get = v, lambda k: self.im.u32(table + 4 * k)
        if limit is None: self.bad(a, 'a switch without a limit')
        for k in range(limit - idx.off + 1): by.setdefault(get(k), []).append(k + idx.off)
        by.setdefault(dflt, []).append('default')
        rest = {k: w for k, w in regs.items() if k != 'limit'}
        res = {}
        for t, l in by.items(): res[t] = self.tail(t, rest, facts, None, depth, True)
        if None in res.values(): self.bad(a, 'a case: ' + ' '.join('%x' % t for t in res if res[t] is None))
        if ' % ' in idx.js and all(len(r) == 1 and r[0].startswith('return ') for r in res.values()):
            q = int(idx.js.split(' % ')[1]); of = {k: res[t][0][7:-1] for t, l in by.items() for k in l}
            return ['return [%s][%s];' % (', '.join(of.get(k, of['default']) for k in range(q)), idx.js)]
        if all(len(r) == 1 and re.match(r'return 0x[0-9a-f]+;$|return 0;$', r[0]) for r in res.values()) and res[dflt] == ['return 0;']:
            of = {k: res[t][0][7:-1] for t, l in by.items() for k in l if k != 'default'}
            lo = min(k for k in of if of[k] != '0')
            return ['return [%s][%s%s] || 0;' % (', '.join(of[k] for k in sorted(of) if k >= lo), idx.js, ' - %d' % lo if lo else '')]
        out = ['switch (%s) {' % idx.js]
        for t, l in by.items():
            if res[t] == ['return 0;'] and l != ['default'] and 'default' in l: continue
            head = ' '.join('default:' if k == 'default' else 'case %s:' % (hex(k) if k > 9 else k) for k in l)
            if len(res[t]) == 1: out.append('  %s %s' % (head, res[t][0]))
            else: out += ['  %s' % head] + ['    ' + s for s in res[t]]
        return out + ['}']

    # if (c) body, the conditions of nested ones put together
    def when(self, c, body):
        c = re.sub(r'^([bdws]\(\w+\)) !== 0$', r'\1', re.sub(r'^([bdws]\(\w+\)) === 0$', r'!\1', c))
        if not body: return []
        if body[0].startswith('if (') and (len(body) == 1 or body[-1] == '}' and all(s.startswith('  ') for s in body[1:-1])):
            return ['if (%s && %s' % (c, body[0][4:])] + body[1:]
        if len(body) == 1: return ['if (%s) %s' % (c, body[0])]
        return ['if (%s) {' % c] + ['  ' + s for s in body] + ['}']


def tidy(l):                                                           # "if (c) return A; return B;" in one
    out = []
    for s in l:
        while True:
            g = re.match(r'( *)return (.*);$', s)
            p = out and re.match(r'( *)if \((.*)\) return ([^;?]*);$', out[-1])
            if not (g and p and p.group(1) == g.group(1) and len(s) + len(out[-1]) < 170): break
            of = re.match(r'(\w\(\w+\)) === \w+$', p.group(2))
            if '?' in s and not (of and s.count('?') < 5 and g.group(2).startswith(of.group(1) + ' === ')): break
            d = re.match(r'!([bdws]\(\w+\))$', p.group(2))
            c, x, y = p.group(2), p.group(3), g.group(2)
            if d: c, x, y = d.group(1), y, x
            s = '%sreturn %s ? %s : %s;' % (p.group(1), c, x, y); out.pop()
        out.append(s)
    return out


def main():
    start, exit_, this, name = int(sys.argv[1], 16), int(sys.argv[2], 16), sys.argv[3], sys.argv[4]
    ch = Choice(Image(), exit_, this)
    first, more = {}, []
    for q in sys.argv[5:]:                                             # a number, a field, or a value handed to the function
        r, v = q.split('=')
        n = re.match(r'(0x[0-9a-f]+|\d+)$', v)
        first[FULL.get(r, r)] = V(v, {'b': 1, 's': 1, 'w': 2}.get(v[0], 4) if '(' in v else 4 if n else 1, 0, int(v, 0) if n else None)
        if not n and '(' not in v: more.append(v)
    body, how = ch.seq(start, None, first, {})
    if how != 'out': raise SystemExit('does not end: %s' % (how,))
    text = '\n'.join(tidy(body))
    used = [w for w in ('b', 's', 'w', 'd', 'm') if re.search(r'(?<![\w.])%s[(.]' % w, text)]
    print('  function %s(x%s) {\n    const { %s } = x;' % (name, ''.join(', ' + v for v in more), ', '.join(used + [w for w in ('id', 'sort') if w + '(' in text])))
    print('\n'.join('    ' + s for s in text.split('\n')))
    print('  }')
    print('sentences: %d, parts met twice: %d, said twice: %s' % (len(set(re.findall(r'0x00[a-d][0-9a-f]{5}', text))), ch.dup, ' '.join('%x' % a for a in ch.twice) or 'none'), file=sys.stderr)


if __name__ == '__main__': main()
