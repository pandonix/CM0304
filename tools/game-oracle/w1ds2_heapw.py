"""W1-DS2: who writes a heap (or any) address during one step of the original.

Re-runs one step of a save in Unicorn from its `pre` record and prints every
write that touches [addr, addr + n): the instruction address, the bytes
written, esp, and the return addresses found in the first stack words
(--words), so the writing function and its callers can be named.

  heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w1ds2_heapw.py \
      --pre 121 --addr 33add220 --n 4 [--words 24]

Prints addresses and values of single writes only; no save data is
written to files.
"""
import argparse
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import w1d_trace as wt                       # noqa: E402
from unicorn import UC_HOOK_MEM_WRITE        # noqa: E402
from unicorn.x86_const import (UC_X86_REG_ESP, UC_X86_REG_EIP, UC_X86_REG_EBX, UC_X86_REG_EBP,  # noqa: E402
                               UC_X86_REG_ESI, UC_X86_REG_EDI)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--save', default='222')
    ap.add_argument('--pre', type=int, required=True)
    ap.add_argument('--addr', required=True)
    ap.add_argument('--n', type=int, default=4)
    ap.add_argument('--words', type=int, default=24)
    a = ap.parse_args()
    lo = int(a.addr, 16)
    pre = wt.load_pre(a.save, a.pre)
    meta = pre['meta']
    mc = wt.to_vm(pre)

    def on(uc, access, addr, size, value, _):
        if addr + size <= lo or addr >= lo + a.n:
            return
        e = uc.reg_read(UC_X86_REG_ESP)
        st = struct.unpack('<%dI' % a.words, bytes(uc.mem_read(e, 4 * a.words)))
        rs = ' '.join('%s=%08x' % (k, uc.reg_read(r)) for k, r in (('ebx', UC_X86_REG_EBX), ('ebp', UC_X86_REG_EBP),
                      ('esi', UC_X86_REG_ESI), ('edi', UC_X86_REG_EDI)))
        print('pc %08x write %08x/%d value %x esp %08x %s' % (uc.reg_read(UC_X86_REG_EIP), addr, size, value & ((1 << (8 * size)) - 1), e, rs))
        print('  stack', ' '.join('%08x' % x for x in st))
    mc.uc.hook_add(UC_HOOK_MEM_WRITE, on, begin=lo - 8, end=lo + a.n)
    mc.uc.ctl_flush_tb()
    wt.invoke(mc, int(meta['callee'], 16), meta['ecx'], meta['esp'] - 4)


if __name__ == '__main__':
    main()
