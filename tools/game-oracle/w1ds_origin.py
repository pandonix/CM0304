"""W1-DS: where the original's dead-stack bytes come from.

Some functions read stack bytes below their entry esp that they never
write (00806a10 copies its entry -0x17 byte into each period entry). This
tool re-runs one step of save 222 in Unicorn from its `pre` record and, at
every entry of a watched function, prints the watched bytes (offsets from
the entry esp) with the address of the instruction that last wrote each
(a push, a call's return address, a mov), so the port side can write the
same frames.

Two passes: the first finds the watched stack addresses, the second hooks
writes to that window only.

  heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w1ds_origin.py \
      --pre 121 --at 00806a10 --off -0x18:-0x14 [--limit 50]

--probe prints, at each entry, ecx, ebx, ebp, esi, edi and --words stack
words instead (no write tracking).
--who adds, to each writer, the four words at esp when it wrote (for a
push at a function's entry: the return address into its caller).
Prints one line per call: call number, entry esp, then per byte
offset=value@writer (writer 0: not written since the step began).
No save data is written to files.
"""
import argparse
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import w1d_trace as wt                       # noqa: E402
from unicorn import UC_HOOK_CODE, UC_HOOK_MEM_WRITE  # noqa: E402
from unicorn.x86_const import UC_X86_REG_ESP, UC_X86_REG_EIP  # noqa: E402


def probe(a, pre, fn, callee, ecx, esp):
    """--probe: at each entry of the watched function, its registers and
    the top stack words (return address first)."""
    from unicorn.x86_const import UC_X86_REG_EBX, UC_X86_REG_ECX, UC_X86_REG_EDI, UC_X86_REG_ESI, UC_X86_REG_EBP
    mc = wt.to_vm(pre)
    n = [0]

    def on_entry(uc, addr, size, _):
        n[0] += 1
        if a.limit and n[0] > a.limit:
            return
        e = uc.reg_read(UC_X86_REG_ESP)
        rs = ' '.join('%s=%08x' % (k, uc.reg_read(r)) for k, r in (('ecx', UC_X86_REG_ECX), ('ebx', UC_X86_REG_EBX),
                      ('ebp', UC_X86_REG_EBP), ('esi', UC_X86_REG_ESI), ('edi', UC_X86_REG_EDI)))
        st = struct.unpack('<%dI' % a.words, bytes(uc.mem_read(e, 4 * a.words)))
        print(n[0], '%08x' % e, rs, 'stack', ' '.join('%08x' % x for x in st))
    mc.uc.hook_add(UC_HOOK_CODE, on_entry, begin=fn, end=fn)
    mc.uc.ctl_flush_tb()
    wt.invoke(mc, callee, ecx, esp)
    print('calls', n[0])


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--save', default='222')
    ap.add_argument('--pre', type=int, required=True)
    ap.add_argument('--at', required=True, help='watched function (hex)')
    ap.add_argument('--off', default='-0x18:-0x14', help='entry esp offsets lo:hi (hex, hi exclusive)')
    ap.add_argument('--limit', type=int, default=0)
    ap.add_argument('--probe', action='store_true', help='print registers and stack words at each entry instead')
    ap.add_argument('--words', type=int, default=8)
    ap.add_argument('--who', action='store_true', help='with each writer, the 4 words at esp (return addresses)')
    a = ap.parse_args()
    fn = int(a.at, 16)
    lo, hi = (int(x, 16) for x in a.off.split(':'))
    pre = wt.load_pre(a.save, a.pre)
    meta = pre['meta']
    callee, ecx, esp = int(meta['callee'], 16), meta['ecx'], meta['esp'] - 4

    if a.probe:
        probe(a, pre, fn, callee, ecx, esp)
        return

    # pass 1: the watched addresses
    mc = wt.to_vm(pre)
    seen = set()

    def first(uc, addr, size, _):
        e = uc.reg_read(UC_X86_REG_ESP)
        seen.update(range(e + lo, e + hi))
    mc.uc.hook_add(UC_HOOK_CODE, first, begin=fn, end=fn)
    mc.uc.ctl_flush_tb()
    wt.invoke(mc, callee, ecx, esp)
    if not seen:
        print('no call of %08x' % fn)
        return
    w0, w1 = min(seen) - 3, max(seen)       # a word write starting below the window
    print('calls watch window %08x-%08x' % (w0, w1))

    # pass 2: last writer of each byte in the window
    mc = wt.to_vm(pre)
    uc = mc.uc
    last = {}
    n = [0]

    def on_write(uc_, access, addr, size, value, _):
        pc = uc_.reg_read(UC_X86_REG_EIP)
        if a.who:
            e = uc_.reg_read(UC_X86_REG_ESP)
            st = struct.unpack('<4I', bytes(uc_.mem_read(e, 16)))
            pc = '%08x[%s]' % (pc, ','.join('%08x' % x for x in st))
        for b in range(addr, addr + size):
            if w0 <= b <= w1:
                last[b] = pc

    def on_entry(uc_, addr, size, _):
        e = uc_.reg_read(UC_X86_REG_ESP)
        n[0] += 1
        if a.limit and n[0] > a.limit:
            return
        bs = uc_.mem_read(e + lo, hi - lo)
        cells = ['%s=%02x@%s' % (hex(lo + i), bs[i], last.get(e + lo + i, 0) if a.who else '%08x' % last.get(e + lo + i, 0))
                 for i in range(hi - lo)]
        print(n[0], '%08x' % e, ' '.join(cells))
    uc.hook_add(UC_HOOK_MEM_WRITE, on_write, begin=w0, end=w1)
    uc.hook_add(UC_HOOK_CODE, on_entry, begin=fn, end=fn)
    uc.ctl_flush_tb()
    wt.invoke(mc, callee, ecx, esp)
    print('calls', n[0])


if __name__ == '__main__':
    main()
