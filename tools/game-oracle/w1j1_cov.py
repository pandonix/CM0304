"""W1-J1: branch directions and read sets of the original in the step 007aff50.

Re-runs the step (or a targeted case of w1j1_cases.py) as
w1j1_trace.py --trace does, with the same entry and exit hooks (so call
k here is record k of the trace) but no state records, and with:

  * a hook on every conditional branch, set and cmov of the J1 functions
    and the functions the ports inline (004c70d0, 0072f520, 007a7640,
    00899930, 007fed90, 006c2b50, 00806160), and on the jump table of
    00979980: the direction is worked out from the flags before the
    instruction runs;
  * a memory-read hook: the bytes each recorded call reads, its callees'
    included, outside the stack and the thread block (the ports' frames
    are their own), and the Python stand-ins' reads (through mc.read). Read sets
    are kept for the J1 calls only.

Writes copy/game-oracle/w1j1/<name>.cov.json:
  {"branches": {addr: {"fn", "ins", "taken", "not"}}, "targets": {addr: [..]},
   "reads": {entry record: [[lo, hi), ...]}, "records": n}

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w1j1_cov.py [--name step2] [--no-reads]
"""
import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import w1j1_trace as wt  # noqa: E402
import machine  # noqa: E402
from capstone import Cs, CS_ARCH_X86, CS_MODE_32  # noqa: E402
from unicorn import UC_HOOK_CODE, UC_HOOK_MEM_READ  # noqa: E402
from unicorn.x86_const import UC_X86_REG_ECX, UC_X86_REG_EFLAGS, UC_X86_REG_EAX, UC_X86_REG_EDX  # noqa: E402

SKIP = [(machine.STACK, machine.STACK + 0x00800000), (machine.TEB, machine.TEB + 0x1000)]
INLINE = [0x004c70d0, 0x0072f520, 0x007a7640, 0x00899930, 0x007fed90, 0x006c2b50, 0x00806160]
CF, PF, ZF, SF, OF = 1, 4, 0x40, 0x80, 0x800


def cond(cc, f, ecx):
    c, p, z, s, o = bool(f & CF), bool(f & PF), bool(f & ZF), bool(f & SF), bool(f & OF)
    t = {'o': o, 'no': not o, 'b': c, 'c': c, 'nae': c, 'ae': not c, 'nb': not c, 'nc': not c,
         'e': z, 'z': z, 'ne': not z, 'nz': not z, 'be': c or z, 'na': c or z, 'a': not c and not z,
         'nbe': not c and not z, 's': s, 'ns': not s, 'p': p, 'pe': p, 'np': not p, 'po': not p,
         'l': s != o, 'nge': s != o, 'ge': s == o, 'nl': s == o, 'le': z or s != o, 'ng': z or s != o,
         'g': not z and s == o, 'nle': not z and s == o}
    if cc == 'ecxz':
        return ecx == 0
    return t[cc]


def branch_points(mc):
    """{addr: (function, mnemonic, condition code, operand)} of the J1
    functions and the inlined ones, each to the next function entry or
    its first int3 after the last branch target inside it."""
    cs = Cs(CS_ARCH_X86, CS_MODE_32)
    entries = sorted(int(line.split('\t')[0], 16) for line in open(wt.FUNCS) if not line.startswith('entry'))
    funcs = sorted(wt.j1_functions() | set(INLINE))
    out, table = {}, {}
    for a in funcs:
        if a >= 0x00a3ff00:
            continue                    # DLL thunks (qsort): not the exe's code
        nxt = min([e for e in entries if e > a] + [a + 0x4000])
        if a in INLINE:
            nxt = a + 0x400
        far = a
        for i in cs.disasm(mc.read(a, nxt - a), a):
            if i.mnemonic == 'int3' and i.address > far:
                break
            m = i.mnemonic
            if m.startswith('j') and m != 'jmp':
                cc = m[1:]
                out[i.address] = (a, m, cc, i.op_str)
                try:
                    far = max(far, int(i.op_str, 16))
                except ValueError:
                    pass
            elif m.startswith('set') or m.startswith('cmov'):
                out[i.address] = (a, m, m[3:] if m.startswith('set') else m[4:], i.op_str)
            elif m == 'jmp':
                if '*4 +' in i.op_str:
                    table[i.address] = a
                else:
                    try:
                        far = max(far, int(i.op_str, 16))
                    except ValueError:
                        pass
    return out, table


class Counter:
    """Takes the place of w1j1_trace.Tracer: numbers the records and keeps
    the read sets of the open calls."""
    n = bytes = 0
    t = 0.0

    def __init__(self, mc, out_path, esp0):
        self.stack = []                 # [(record, function, set)]
        self.reads = {}
        self.j1 = wt.j1_functions()

    def record(self, meta):
        k = self.n
        self.n += 1
        f = int(meta['f'], 16)
        if meta['ev'] == 'in':
            self.stack.append((k, f, set()))
        else:
            r, g, rs = self.stack.pop()
            assert g == f, (k, g, f)
            if g in self.j1 and Cov.reads_on:
                self.reads[r] = merge(rs)
            if self.stack:
                self.stack[-1][2].update(rs)

    def close(self):
        pass


def merge(addrs):
    out = []
    for a in sorted(addrs):
        if out and out[-1][1] == a:
            out[-1][1] = a + 1
        else:
            out.append([a, a + 1])
    return out


class Cov(wt.Hooks):
    reads_on = True
    last = None

    def __init__(self, mc, tracer, funcs, j1):
        super().__init__(mc, tracer, funcs, j1)
        uc = mc.uc
        self.points, self.tables = branch_points(mc)
        self.taken = {a: [0, 0] for a in self.points}
        self.targets = {a: {} for a in self.tables}
        pts = self.points

        def on_branch(uc_, addr, size, _):
            fn, m, cc, op = pts[addr]
            t = cond(cc, uc.reg_read(UC_X86_REG_EFLAGS), uc.reg_read(UC_X86_REG_ECX))
            self.taken[addr][0 if t else 1] += 1

        for a in sorted(pts):
            uc.hook_add(UC_HOOK_CODE, on_branch, begin=a, end=a)
        self.pending_table = None

        def on_table(uc_, addr, size, _):
            self.pending_table = addr

        def on_any(uc_, addr, size, _):
            if self.pending_table is not None:
                d = self.targets[self.pending_table]
                d[addr] = d.get(addr, 0) + 1
                self.pending_table = None

        for a in self.tables:
            uc.hook_add(UC_HOOK_CODE, on_table, begin=a, end=a)
        if self.tables:
            fs = sorted(set(self.tables.values()))
            for f in fs:
                uc.hook_add(UC_HOOK_CODE, on_any, begin=f, end=f + 0x200)

        if Cov.reads_on:
            st = tracer.stack

            (s0, s1), (t0, t1) = SKIP

            def on_read(uc_, access, addr, size, value, _):
                if not st or s0 <= addr < s1 or t0 <= addr < t1:
                    return
                st[-1][2].update(range(addr, addr + size))

            uc.hook_add(UC_HOOK_MEM_READ, on_read)

            # the Python stand-ins (msvcr71 and KERNEL32 calls) read through
            # mc.read, which no Unicorn hook sees: count what they read too
            inside = [0]
            raw_read = mc.read

            def read(a, n):
                if inside[0] and st and not (s0 <= a < s1 or t0 <= a < t1):
                    st[-1][2].update(range(a, a + n))
                return raw_read(a, n)

            def wrap(h):
                def run(*args):
                    inside[0] += 1
                    try:
                        return h(*args)
                    finally:
                        inside[0] -= 1
                return run

            mc.read = read

            def cstr(mc_, a):
                # byte by byte, so the read set ends at the terminator (the
                # oracle's _cstr reads 64-byte chunks; same text)
                out = bytearray()
                while True:
                    b = mc_.read(a + len(out), 1)[0]
                    if b == 0:
                        return bytes(out)
                    out.append(b)

            machine._cstr = cstr
            for name in list(mc.cdecl):
                mc.cdecl[name] = wrap(mc.cdecl[name])
            for name in list(mc.stdcall):
                nargs, h = mc.stdcall[name]
                mc.stdcall[name] = (nargs, wrap(h))
        uc.ctl_flush_tb()
        Cov.last = self


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--name', default='step2')
    ap.add_argument('--no-reads', action='store_true')
    a = ap.parse_args()
    Cov.reads_on = not a.no_reads
    wt.Tracer = Counter
    wt.Hooks = Cov
    # do_trace writes <name>.json with its result: write it under a
    # name of our own so the trace's own .json stays
    res, mc = wt.do_trace('222', a.name + '.covrun')
    h = Cov.last
    tr = h.tr
    out = {
        'records': tr.n,
        'rerun_differs': res.get('rerun_differs'),
        'eax': res.get('eax'),
        'branches': {f'{a_:08x}': {'fn': f'{p[0]:08x}', 'ins': p[1] + ' ' + p[3], 'taken': h.taken[a_][0],
                                   'not': h.taken[a_][1]} for a_, p in sorted(h.points.items())},
        'targets': {f'{a_:08x}': {f'{t:08x}': n for t, n in d.items()} for a_, d in h.targets.items()},
        'reads': {str(k): v for k, v in tr.reads.items()},
    }
    path = os.path.join(wt.OUTD, a.name + '.cov.json')
    json.dump(out, open(path, 'w'))
    unt = sum(1 for b in out['branches'].values() if not b['taken'] or not b['not'])
    print(json.dumps({'records': tr.n, 'branch_points': len(out['branches']), 'with_untaken_direction': unt,
                      'reads_calls': len(out['reads']), 'rerun_differs': out['rerun_differs'], 'path': path}))


if __name__ == '__main__':
    main()
