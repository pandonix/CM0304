#!/usr/bin/env python3
"""R2: list every instruction of the 4.1.5 exe whose memory operand has
displacement 0xb20 (or 0xb24), with the function start guessed by the
nearest preceding 'push ebp/sub esp' is not attempted: print address only.
Usage: r2_scan_b20.py [disp ...]   (default 0xb20 0xb24)."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from capstone import Cs, CS_ARCH_X86, CS_MODE_32
from capstone.x86 import X86_OP_MEM
from oracle_lib import EXES
from pe import PE

disps = [int(a, 0) for a in sys.argv[1:]] or [0xb20, 0xb24]
pe = PE(EXES['4.1.5']['exe'])
img = pe.image()
base = pe.image_base
md = Cs(CS_ARCH_X86, CS_MODE_32)
md.detail = True
md.skipdata = True
# .text: scan the image from 0x401000 to the end of code (stop at the first
# section that is not executable is not known here; scan 0x401000..0xab0000)
start, end = 0x401000, 0xab0000
code = bytes(img[start - base:end - base])
for ins in md.disasm(code, start):
    if ins.id == 0:
        continue
    try:
        ops = ins.operands
    except Exception:
        continue
    for op in ops:
        if op.type == X86_OP_MEM and op.mem.disp in disps and op.mem.base != 0:
            print(f'{ins.address:08x}  {ins.mnemonic:6} {ins.op_str}')
            break
