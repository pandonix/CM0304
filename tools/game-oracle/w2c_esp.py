# The original's side of w2c_esp.js (see there for the whole comparison).
#   w2c_esp.py orig STATE OUT ADDRFILE PASSES [OUTROOT]
#       runs PASSES passes from the start state and writes one record (7 u32:
#       function, esp, ebx, esi, edi, ebp, return address) for each entry of
#       a function listed in ADDRFILE.
#   w2c_esp.py who STATE OUT ADDR LEN PASSES [OUTROOT]
#       who writes the LEN bytes at ADDR: eip, value, registers, and the code
#       addresses on the stack.
#   w2c_esp.py pushes REPORT ORIG.BIN
#       sorts the register sites of a report: only those whose callee, or
#       something it calls, saves that register before changing it leave
#       other dead bytes. The calls come from the log and from the code.
# Python: copy/venv-oracle/bin/python -I
import os, sys, struct, collections
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, '..', 'match-oracle'))


def steps(hook, state, passes, outroot, tag):
    import w2a_steps as W

    class Ctx:
        def __init__(s, mc): s.mc = mc; s.calls = {}
        def __enter__(s): s.h = hook(s.mc.uc)
        def __exit__(s, *x): s.mc.uc.hook_del(s.h)
    W.call_counter = lambda mc, on: Ctx(mc)
    sys.argv = ['x', '--save', 'new', '--tag', tag, '--from', state, '--l0-only', '--max-ticks', passes,
                '--max-rss', '1900', '--out-root', outroot]
    W.main()


def orig(state, out, addrs, passes, outroot):
    from unicorn import UC_HOOK_BLOCK
    from unicorn.x86_const import (UC_X86_REG_ESP, UC_X86_REG_EBX, UC_X86_REG_ESI, UC_X86_REG_EDI, UC_X86_REG_EBP)
    A = {int(x, 16) for x in open(addrs).read().split()}
    rg = (UC_X86_REG_EBX, UC_X86_REG_ESI, UC_X86_REG_EDI, UC_X86_REG_EBP)
    f = open(out, 'wb', 1 << 20)

    def block(uc, pc, size, _):
        if pc in A:
            sp = uc.reg_read(UC_X86_REG_ESP)
            f.write(struct.pack('<7I', pc, sp, *[uc.reg_read(r) for r in rg], int.from_bytes(uc.mem_read(sp, 4), 'little')))
    steps(lambda uc: uc.hook_add(UC_HOOK_BLOCK, block), state, passes, outroot, 'esp')
    f.close()


def who(state, out, a, n, passes, outroot):
    from unicorn import UC_HOOK_MEM_WRITE
    from unicorn import x86_const as X
    a = int(a, 16); n = int(n)
    f = open(out, 'w')

    def write(uc, t, addr, size, v, _):
        r = {k: uc.reg_read(getattr(X, 'UC_X86_REG_' + k.upper())) for k in ('eip', 'esp', 'esi', 'edi', 'ecx', 'ebp')}
        w = struct.unpack('<60I', bytes(uc.mem_read(r['esp'], 240)))
        f.write('%x: [%x] %d = %x ' % (r['eip'], addr, size, v & (1 << 8 * size) - 1) + ' '.join('%s %x' % (k, r[k]) for k in ('esp', 'esi', 'edi', 'ecx', 'ebp'))
                + ' | ' + ' '.join('%x@%x' % (x, r['esp'] + 4 * i) for i, x in enumerate(w) if 0x401000 <= x < 0xaa0000) + '\n')
        f.flush()
    steps(lambda uc: uc.hook_add(UC_HOOK_MEM_WRITE, write, begin=a - 3, end=a + n - 1), state, passes, outroot, 'who')


RG = ('ebx', 'esi', 'edi', 'ebp')
PART = {}
ERROR_LOG = 0x981500             # reached on bad indexes only: not part of a normal call
for _r, _n in (('ebx', ('bx', 'bl', 'bh')), ('esi', ('si',)), ('edi', ('di',)), ('ebp', ('bp',))):
    for _x in (_r,) + _n: PART[_x] = _r


class Code:
    """what a function does with the four registers its caller holds"""
    def __init__(s, callees):
        import capstone
        from oracle_lib import EXES
        from pe import PE
        pe = PE(EXES['4.1.5']['exe']); s.img = pe.image(); s.base = pe.image_base
        s.cs = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32); s.cs.detail = True
        s.callees = callees; s.fn = {}

    def scan(s, f):
        """(registers pushed while they still hold the caller's value, [(callee, registers still the caller's)])"""
        own, calls, seen, todo = 0, [], {}, [(f, 15)]
        while todo:
            pc, mask = todo.pop()
            while mask and 0x401000 <= pc < 0xaa0000:
                if seen.get(pc, 0) & mask == mask: break
                seen[pc] = seen.get(pc, 0) | mask
                ins = next(s.cs.disasm(bytes(s.img[pc - s.base: pc - s.base + 16]), pc, 1), None)
                if ins is None: break
                m, op = ins.mnemonic, ins.op_str; nx = pc + ins.size
                if m == 'push' and op in RG: own |= mask & 1 << RG.index(op)
                elif m == 'call':
                    t = [int(op, 16)] if op.startswith('0x') else s.callees.get(nx, ())
                    calls += [(x, mask) for x in t if x != ERROR_LOG]
                elif m == 'jmp':
                    if not op.startswith('0x'): break
                    nx = int(op, 16)
                elif m.startswith('j'):
                    if op.startswith('0x'): todo.append((int(op, 16), mask))
                elif m.startswith('ret') or m == 'int3': break
                else:
                    for r in ins.regs_access()[1]:
                        r = PART.get(ins.reg_name(r))
                        if r: mask &= ~(1 << RG.index(r))
                pc = nx
        return own, calls

    def solve(s, roots):
        todo = list(roots)
        while todo:
            f = todo.pop()
            if f in s.fn: continue
            s.fn[f] = s.scan(f); todo += [c for c, _ in s.fn[f][1]]
        res = {f: v[0] for f, v in s.fn.items()}
        again = True
        while again:
            again = False
            for f, (own, calls) in s.fn.items():
                v = res[f]
                for c, mask in calls: v |= res.get(c, 0) & mask
                if v != res[f]: res[f] = v; again = True
        return res


def pushes(report, log):
    callees = collections.defaultdict(set)
    with open(log, 'rb') as f:
        while True:
            b = f.read(28 * 65536)
            if not b: break
            for r in struct.iter_unpack('<7I', b): callees[r[6]].add(r[0])
    rows = [l.split() for l in open(report).read().split('== regs\n')[1].split('== frees')[0].strip().split('\n')]
    res = Code(callees).solve({int(r[0], 16) for r in rows})
    hot, idle = [], [0, 0]
    for r in rows:
        k = [x for x in r[2].split(',') if res[int(r[0], 16)] >> RG.index(x) & 1]
        if k: hot.append(r[:2] + [','.join(k)] + r[3:])
        else: idle[0] += 1; idle[1] += int(r[3])
    print('register sites %d: saved by the callee or below it %d (%d calls), not saved %d (%d calls)'
          % (len(rows), len(hot), sum(int(r[3]) for r in hot), *idle))
    for r in hot: print(' '.join(r))


if __name__ == '__main__':
    a = sys.argv[1:]
    tr = os.path.join(os.getcwd(), 'esp-tr')
    if a[:1] == ['orig'] and len(a) in (5, 6): orig(*a[1:5], a[5] if len(a) > 5 else tr)
    elif a[:1] == ['who'] and len(a) in (6, 7): who(*a[1:6], a[6] if len(a) > 6 else tr)
    elif a[:1] == ['pushes'] and len(a) == 3: pushes(*a[1:])
    else: print(open(__file__).read().split('\nimport')[0]); sys.exit(2)
