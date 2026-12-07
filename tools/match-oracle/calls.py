#!/usr/bin/env python3
"""List the calls in a function of the original with how ecx was last set.

The decompiler often loses the `this` of __thiscall calls. This shows, for
each call, the last instruction before it that writes ecx (or "unchanged"
back to the function entry, where ecx is the function's own `this`).

Usage: calls.py [--exe 4.1.5|4.1.0] <hex addr> [size]

The address is one of the chosen exe (default 4.1.5, the port's target since
plan D3); with --exe 4.1.5 a 4.1.0 address can be given as 410:<hex addr>
and is mapped through oracle_lib.A().
"""
import argparse
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from capstone import Cs, CS_ARCH_X86, CS_MODE_32
import oracle_lib
from pe import PE

ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
ap.add_argument('--exe', choices=sorted(oracle_lib.EXES), default='4.1.5')
ap.add_argument('addr')
ap.add_argument('size', nargs='?', default='0x4000')
a = ap.parse_args()
oracle_lib.set_target(a.exe)
pe = PE(oracle_lib.TARGET_EXE)
img = pe.image()
addr = oracle_lib.A(int(a.addr[4:], 16)) if a.addr.startswith('410:') else int(a.addr, 16)
n = int(a.size, 0)
code = bytes(img[addr - pe.image_base: addr - pe.image_base + n])
last_ecx = 'entry this'
print(f'# {oracle_lib.TARGET} {addr:08x}')
for ins in Cs(CS_ARCH_X86, CS_MODE_32).disasm(code, addr):
    if ins.mnemonic == 'int3':
        break
    ops = ins.op_str
    if ins.mnemonic == 'call':
        print(f'{ins.address:08x}  call {ops:<28} ecx <- {last_ecx}')
        last_ecx = 'clobbered by call'
    elif ops.startswith('ecx,') or ops.startswith('ecx ') or ops == 'ecx':
        last_ecx = f'{ins.address:08x} {ins.mnemonic} {ops}'
    elif ins.mnemonic in ('xchg',) and 'ecx' in ops:
        last_ecx = f'{ins.address:08x} {ins.mnemonic} {ops}'
