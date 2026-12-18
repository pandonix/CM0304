"""W1-Z5: disassemble functions up to their first int3 (or a size), marking
each call / jmp target as ported (P, in a list of port addresses) or not
(U), so that thunks and their targets show at once.

  copy/venv-oracle/bin/python -I tools/game-oracle/w1z5_dis.py [--ports FILE] <hex addr>...
"""
import os
import sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'match-oracle'))
from capstone import Cs, CS_ARCH_X86, CS_MODE_32   # noqa: E402
from oracle_lib import EXES                          # noqa: E402
from pe import PE                                    # noqa: E402

argv = sys.argv[1:]
ports = set()
if argv[:1] == ['--ports']:
    ports = {int(x, 16) for x in open(argv[1]) if x.strip()}
    argv = argv[2:]
pe = PE(EXES['4.1.5']['exe'])
img = pe.image()
cs = Cs(CS_ARCH_X86, CS_MODE_32)
for s in argv:
    a = int(s, 16)
    print(f'=== {a:08x} {"P" if a in ports else "U"}')
    code = bytes(img[a - pe.image_base: a - pe.image_base + 0x2000])
    for i in cs.disasm(code, a):
        if i.mnemonic == 'int3':
            break
        mark = ''
        if i.mnemonic in ('call', 'jmp') and i.op_str.startswith('0x'):
            t = int(i.op_str, 16)
            mark = '   ; ' + ('P' if t in ports else 'U')
        print(f'{i.address:08x}  {i.mnemonic:6} {i.op_str}{mark}')
