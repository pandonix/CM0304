#!/usr/bin/env python3
"""Disassemble a function of the original exe:
disasm.py [--exe 4.1.5|4.1.0] <hex addr> [bytes]   (default: the 4.1.5 Chinese exe)."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from capstone import Cs, CS_ARCH_X86, CS_MODE_32
from oracle_lib import EXES
from pe import PE

argv = sys.argv[1:]
exe = '4.1.5'
if argv[:1] == ['--exe']:
    exe, argv = argv[1], argv[2:]
pe = PE(EXES[exe]['exe'])
img = pe.image()
addr = int(argv[0], 16)
n = int(argv[1], 0) if len(argv) > 1 else 0x200
code = bytes(img[addr - pe.image_base: addr - pe.image_base + n])
for ins in Cs(CS_ARCH_X86, CS_MODE_32).disasm(code, addr):
    print(f'{ins.address:08x}  {ins.mnemonic:6} {ins.op_str}')
