"""W2C-BR: does anybody read al after a call of a function (docs/game-w2c.md,
section 10)? Behind every direct call of ADDR, and with ADDR@SLOT also behind
every virtual call through that slot of any class, the code is followed over
both ways of each branch to the first instruction that reads or writes al
(ax, eax). Printed: the calls after which it is read ("ret": the function
around the call returns with it), and how many have it overwritten first.
Nothing is run; the code comes from the exe in copy/.

    copy/venv-oracle/bin/python -I tools/game-oracle/w2cbr_eaxuse.py ADDR[@SLOT] ...
"""
import bisect
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, '..', 'match-oracle'))
import w2a_steps  # noqa: E402
from capstone import CS_ARCH_X86, CS_MODE_32, Cs  # noqa: E402
from capstone.x86 import X86_REG_AL, X86_REG_AX, X86_REG_EAX  # noqa: E402
from oracle_lib import EXES  # noqa: E402
from pe import PE  # noqa: E402

AL = {X86_REG_EAX, X86_REG_AX, X86_REG_AL}
CLEAR = ('eax, eax', 'ax, ax', 'al, al')
pe = PE(EXES['4.1.5']['exe'])
IMG, BASE = bytes(pe.image()), pe.image_base
SIZE = w2a_steps.func_sizes()
STARTS = sorted(SIZE)
md = Cs(CS_ARCH_X86, CS_MODE_32)
md.detail = True


def one(a):
    return next(md.disasm(IMG[a - BASE:a - BASE + 16], a, 1), None)


def owner(a):
    f = STARTS[bisect.bisect_right(STARTS, a) - 1]
    return f if a < f + SIZE[f] else None


def reads(a, seen):
    out = set()
    while a not in seen:
        seen.add(a)
        i = one(a)
        if i is None:
            return out | {f'{a:08x} ?'}
        m = i.mnemonic
        rd, wr = i.regs_access()
        if m in ('xor', 'sub') and i.op_str in CLEAR:
            return out
        if m.startswith('ret'):
            return out | {'ret'}
        if set(rd) & AL:
            return out | {f'{a:08x} {m} {i.op_str}'}
        if m == 'call':
            return out
        if m == 'jmp':
            if not i.op_str.startswith('0x'):
                return out | {f'{a:08x} jmp {i.op_str}'}
            a = int(i.op_str, 16)
            continue
        if m[0] == 'j' or m.startswith('loop'):
            out |= reads(int(i.op_str, 16), seen)
        if set(wr) & AL:
            return out
        a = i.address + i.size
    return out


def main():
    for arg in sys.argv[1:]:
        fn, _, slot = arg.partition('@')
        fn = int(fn, 16)
        sites = []
        for m in re.finditer(rb'[\xe8\xe9]', IMG[:0x00ab0000 - BASE]):
            a = m.start() + BASE
            if (a + 5 + int.from_bytes(IMG[m.start() + 1:m.start() + 5], 'little', signed=True)) & 0xffffffff == fn and owner(a):
                sites.append((a, 5, IMG[m.start()] == 0xe9))
        n = len(sites)
        if slot:
            k = int(slot, 16)
            enc = bytes([k]) if k < 0x80 else k.to_bytes(4, 'little')
            for m in re.finditer(rb'\xff' + (rb'[\x50-\x53\x55-\x57]' if k < 0x80 else rb'[\x90-\x93\x95-\x97]') + re.escape(enc), IMG[:0x00ab0000 - BASE]):
                if owner(m.start() + BASE):
                    sites.append((m.start() + BASE, len(m.group()), False))
        dead, live = 0, []
        for a, size, jump in sites:
            r = {'ret'} if jump else reads(a + size, set())
            if r:
                live.append(f'  {a:08x} in {owner(a):08x}: {", ".join(sorted(r))}')
            else:
                dead += 1
        print(f'{fn:08x}{" slot +" + slot if slot else ""}: {n} direct, {len(sites) - n} virtual; al overwritten first behind {dead}, read behind {len(live)}')
        print('\n'.join(live[:40]), end='\n' if live else '')


if __name__ == '__main__':
    main()
