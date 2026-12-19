"""W2-CR: what the original runs under the rule groups' slot-4 handler
007afe50 in save 222's day, for the port of 007d1f00 / 007a8f30 and the
functions under them (docs/game-day.md, W2-CR).

For each given pre record of copy/game-oracle/w2steps/<save> (default: the
three 00996206/007afe50 steps) the original runs from the record to the
step's return with a block hook, and the script writes, per record:

  calls   function entry -> times entered
  edges   "caller callee" -> times (the caller is the function holding
          the return address)
  blocks  function entry -> the blocks of it that ran

to copy/game-oracle/w2cr/trace-<k>.json. --tree prints the call tree of
the functions entered (first time each edge is seen, depth-first).

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2cr_trace.py [--steps DIR] [k ...]
"""
import argparse
import bisect
import json
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamevm  # noqa: E402
import gstate  # noqa: E402
import machine  # noqa: E402
import w1d_trace as wt  # noqa: E402
from unicorn import UC_HOOK_BLOCK  # noqa: E402
from unicorn.x86_const import (UC_X86_REG_EAX, UC_X86_REG_ECX, UC_X86_REG_ESP, UC_X86_REG_EIP,  # noqa: E402
                               UC_X86_REG_EBX, UC_X86_REG_ESI, UC_X86_REG_EDI, UC_X86_REG_EBP,
                               UC_X86_REG_EDX, UC_X86_REG_FPCW)

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
FUNCS = os.path.join(ROOT, 'copy', 're', 'cm0304-4.1.5-chs', 'export', 'functions.tsv')
OUTD = os.path.join(gamevm.OUT, 'w2cr')
REGS = (('eax', UC_X86_REG_EAX), ('ebx', UC_X86_REG_EBX), ('ecx', UC_X86_REG_ECX), ('edx', UC_X86_REG_EDX),
        ('esi', UC_X86_REG_ESI), ('edi', UC_X86_REG_EDI), ('ebp', UC_X86_REG_EBP))


def r32(mc, a):
    return struct.unpack('<I', bytes(mc.uc.mem_read(a, 4)))[0]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--steps', default=os.path.join(gamevm.OUT, 'w2steps', '222'))
    ap.add_argument('--tag', default='')
    ap.add_argument('pres', nargs='*', type=int)
    a = ap.parse_args()
    os.makedirs(OUTD, exist_ok=True)
    entries = sorted(int(line.split('\t')[0], 16) for line in open(FUNCS) if not line.startswith('entry'))
    eset = set(entries)

    def owner(x):
        i = bisect.bisect_right(entries, x) - 1
        return entries[i] if i >= 0 else 0
    idx = json.load(open(os.path.join(a.steps, 'index.json')))['records']
    pres = a.pres or [i for i, r in enumerate(idx) if r.get('kind') == 'pre' and r.get('callee') == '007afe50']
    files = sorted(x for x in os.listdir(a.steps) if x.endswith('.cmgs'))
    st = gstate.empty()
    done = 0
    for k in sorted(pres):
        for x in files[done:k + 1]:
            h, pay = gstate.read(os.path.join(a.steps, x))
            gstate.apply(st, h, pay)
        done = k + 1
        meta = st['meta']
        assert meta.get('kind') == 'pre', meta
        mc = wt.to_vm(st)
        uc = mc.uc
        for name, r in REGS:
            uc.reg_write(r, meta['regs'][name])
        uc.reg_write(UC_X86_REG_FPCW, 0x027f)
        esp = meta['esp'] - 4                 # meta esp is before the call's push
        mc.uc.mem_write(esp, struct.pack('<I', machine.SENTINEL))
        ra = machine.SENTINEL
        uc.reg_write(UC_X86_REG_ESP, esp)
        callee = int(meta['callee'], 16)
        calls, edges, blocks = {}, {}, {}

        def hook(uc_, addr, size, _):
            if addr in eset:
                calls[addr] = calls.get(addr, 0) + 1
                c = owner(r32(mc, uc_.reg_read(UC_X86_REG_ESP)))
                e = f'{c:08x} {addr:08x}'
                edges[e] = edges.get(e, 0) + 1
            blocks.setdefault(owner(addr), set()).add(addr)
        hb = uc.hook_add(UC_HOOK_BLOCK, hook)
        pc = callee
        while True:
            mc.fault = None
            uc.emu_start(pc, ra, count=2_000_000_000)
            if mc.fault:
                raise RuntimeError(mc.fault)
            pc = uc.reg_read(UC_X86_REG_EIP)
            if pc == ra:
                break
        uc.hook_del(hb)
        out = {'pre': k, 'callee': meta['callee'], 'date': meta.get('date'), 'eax': uc.reg_read(UC_X86_REG_EAX),
               'calls': {f'{x:08x}': n for x, n in sorted(calls.items())},
               'edges': edges,
               'blocks': {f'{f:08x}': [f'{b:08x}' for b in sorted(bs)] for f, bs in sorted(blocks.items())}}
        json.dump(out, open(os.path.join(OUTD, f'trace{a.tag}-{k}.json'), 'w'), indent=0)
        print(k, meta['callee'], meta.get('date'), len(calls), 'functions', sum(calls.values()), 'calls', flush=True)
        del mc


if __name__ == '__main__':
    main()
