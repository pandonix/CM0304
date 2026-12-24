"""W2b-REC3: who left the dead stack bytes a function copies (w2b_chain.js
--watch names the bytes and the reader). Runs one main-loop pass (or PASS to LAST) of a
recording in the original, from the recorded state before it, and prints for
each stack address every read together with the write before it, and the
return addresses above the writer (words in .text that follow a call).
READER,... (optional): only the reads made in these functions.
The last write of each address follows (a byte nobody reads).

  heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2b_deadstack.py STEPS_DIR PASS[-LAST] ADDR,ADDR,... [READER,...]
"""
import bisect
import collections
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gstate                     # noqa: E402
import w0                         # noqa: E402
import w2a_steps                  # noqa: E402
import w2ma_cases as W            # noqa: E402
from unicorn import UC_HOOK_MEM_READ, UC_HOOK_MEM_WRITE  # noqa: E402
from unicorn.x86_const import UC_X86_REG_EIP, UC_X86_REG_ESP  # noqa: E402


def main():
    d, passno, addrs = sys.argv[1], int(sys.argv[2].split('-')[0]), [int(x, 16) for x in sys.argv[3].split(',')]
    upto = int(sys.argv[2].split('-')[-1])
    readers = [x.lower() for x in sys.argv[4].split(',')] if len(sys.argv) > 4 else None
    idx = json.load(open(os.path.join(d, 'index.json')))['records']
    st = gstate.empty()
    for r in idx:
        if r['pass'] >= passno:
            break
        gstate.apply(st, *gstate.read(os.path.join(d, r['file'])))
    mc = W.wt.to_vm(st)
    starts = sorted(w2a_steps.func_sizes())

    def fn(a):
        k = bisect.bisect_right(starts, a) - 1
        return f'{starts[k]:08x}+{a - starts[k]:x}'
    def callers(uc, n=4):
        esp, out = uc.reg_read(UC_X86_REG_ESP), []
        for k in range(120):
            v = W.r32(mc, esp + 4 * k)
            if starts[0] <= v < 0x00ab0000:
                b = bytes(uc.mem_read(v - 7, 7))
                if b[2] == 0xe8 or b[5] == 0xff or b[4] == 0xff or b[1] == 0xff:
                    out.append(fn(v))
                    if len(out) == n:
                        break
        return ' < '.join(out)
    pas = [passno]
    last = {a: 'not written' for a in addrs}
    seen = collections.Counter()
    order = []

    def wr(uc, _, addr, size, value, a):
        if a >= addr + size:
            return
        v = (value >> (8 * (a - addr))) & 0xff
        last[a] = f'{v:02x} in pass {pas[0]} by {fn(uc.reg_read(UC_X86_REG_EIP))} ({size} bytes at {addr:08x}, esp {uc.reg_read(UC_X86_REG_ESP):08x}) under {callers(uc)}'

    def rd(uc, _, addr, size, value, a):
        if a >= addr + size:
            return
        k = (a, fn(uc.reg_read(UC_X86_REG_EIP)) + f' in pass {pas[0]}', last[a])
        if readers and k[1][:8] not in readers:
            return
        if k not in seen:
            order.append(k)
        seen[k] += 1
    for a in addrs:
        mc.uc.hook_add(UC_HOOK_MEM_WRITE, wr, a, a - 7, a)      # (the hook looks at an access's first byte)
        mc.uc.hook_add(UC_HOOK_MEM_READ, rd, a, a - 7, a)
    procs = w0.processes(mc)
    vt = w0.vtable_names()
    names = {i: vt.get(mc.u32(p), '?') for i, p in procs.items()}
    names[0] = 'KERNEL'
    for now in range(passno, upto + 1):
        pas[0] = now
        w0.main_loop_step(mc, procs, names=names)
    for a, r, w in order:
        print(f'{a:08x} read by {r} x{seen[(a, r, w)]}: written {w}')
    for a in addrs:
        print(f'{a:08x} at the end: written {last[a]}')


if __name__ == '__main__':
    main()
