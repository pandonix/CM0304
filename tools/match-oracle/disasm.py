#!/usr/bin/env python3
"""Disassemble a function of the original exe: disasm.py <hex addr> [bytes]."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from capstone import Cs, CS_ARCH_X86, CS_MODE_32
from machine import EXE
from pe import PE

pe = PE(EXE)
img = pe.image()
addr = int(sys.argv[1], 16)
n = int(sys.argv[2], 0) if len(sys.argv) > 2 else 0x200
code = bytes(img[addr - pe.image_base: addr - pe.image_base + n])
for ins in Cs(CS_ARCH_X86, CS_MODE_32).disasm(code, addr):
    print(f'{ins.address:08x}  {ins.mnemonic:6} {ins.op_str}')
