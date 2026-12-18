"""W1-DS2: the order of calls in one step of the original.

Re-runs one step of a save in Unicorn from its `pre` record and prints,
for every entry of the listed functions, a running number, the function,
its entry esp and the return address, to set beside the port side
(w1ds2_deep.js --watch with several functions).

  heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w1ds2_seq.py \
      --pre 121 --fns 00806a10,005024d0,008069c0 [--from N --to M]

Prints addresses and counts only; no save data is written to files.
"""
import argparse
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import w1d_trace as wt                       # noqa: E402
from unicorn import UC_HOOK_CODE             # noqa: E402
from unicorn.x86_const import UC_X86_REG_ESP  # noqa: E402


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--save', default='222')
    ap.add_argument('--pre', type=int, required=True)
    ap.add_argument('--fns', required=True)
    ap.add_argument('--from', dest='lo', type=int, default=0)
    ap.add_argument('--to', dest='hi', type=int, default=0)
    a = ap.parse_args()
    fns = {int(x, 16) for x in a.fns.split(',')}
    pre = wt.load_pre(a.save, a.pre)
    meta = pre['meta']
    mc = wt.to_vm(pre)
    n = [0]

    def on(uc, addr, size, _):
        if addr not in fns:
            return
        n[0] += 1
        if n[0] < a.lo or (a.hi and n[0] > a.hi):
            return
        e = uc.reg_read(UC_X86_REG_ESP)
        ret = struct.unpack('<I', bytes(uc.mem_read(e, 4)))[0]
        print(n[0], '%08x' % addr, '%08x' % e, 'ret %08x' % ret)
    for f in fns:
        mc.uc.hook_add(UC_HOOK_CODE, on, begin=f, end=f)
    mc.uc.ctl_flush_tb()
    wt.invoke(mc, int(meta['callee'], 16), meta['ecx'], meta['esp'] - 4)
    print('calls', n[0])


if __name__ == '__main__':
    main()
