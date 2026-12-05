#!/usr/bin/env python3
"""List the calls in a function of the original with how ecx was last set.

The decompiler often loses the `this` of __thiscall calls. This shows, for
each call, the last instruction before it that writes ecx (or "unchanged"
back to the function entry, where ecx is the function's own `this`).

Usage: calls.py <hex addr> [size]
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from capstone import Cs, CS_ARCH_X86, CS_MODE_32
from machine import EXE
from pe import PE

pe = PE(EXE)
img = pe.image()
addr = int(sys.argv[1], 16)
n = int(sys.argv[2], 0) if len(sys.argv) > 2 else 0x4000
code = bytes(img[addr - pe.image_base: addr - pe.image_base + n])
last_ecx = 'entry this'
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
