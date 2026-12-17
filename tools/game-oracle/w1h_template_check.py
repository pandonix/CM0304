"""W1-H: are the H table functions (people 00742a00, TEAM 00746a40) instances of the W1-E template?

A copy of w1f_template_check.py with the two H instances (and a non-instance
for a reverse check, --reverse) after the
first (reference) instance.

The table loaders under 00749ae0 (the small tables of leg E) share one
template (src/game/game-db-table.js): read a count, then per record a type
byte and a 13-way switch that takes a pool slot, constructs an object of
that type and calls its read method. This checks, in the exe, that each
instance is the template except for the type-0 case (its slot size and its
constructor, called or inlined) and the exception-handler address:

  * the code reached from the entry and from each of the jump-table entries
    for types 1..12, walked depth first (block layout and the SEH state
    stores do not matter), is identical to the first instance's;
  * the type-0 block is reported (slot size and constructor call or the
    inline stores) for comparison with the port's table of instances.

  copy/venv-oracle/bin/python -I tools/game-oracle/w1h_template_check.py [--reverse]
Prints one line per instance and exits 1 on any difference.
"""
import json
import os
import re
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'match-oracle'))
from capstone import Cs, CS_ARCH_X86, CS_MODE_32   # noqa: E402
from oracle_lib import EXES                         # noqa: E402
from pe import PE                                   # noqa: E402

INSTANCES = [0x00742600, 0x00742a00, 0x00746a40, 0x00743a20, 0x00743e20, 0x00744220, 0x00744620, 0x00745230, 0x00745640,
             0x00745a40, 0x00746240, 0x00746640, 0x00746e40, 0x00747230, 0x00747630, 0x00747a40,
             0x00747e40, 0x00748630, 0x00748a20, 0x00748e10, 0x00749200, 0x00749610]

pe = PE(EXES['4.1.5']['exe'])
img = pe.image()


def rd(a, n):
    return bytes(img[a - pe.image_base:a - pe.image_base + n])


def disasm(a):
    out = []
    for i in Cs(CS_ARCH_X86, CS_MODE_32).disasm(rd(a, 0x500), a):
        out.append(i)
        if i.mnemonic == 'ret':
            break
    return out


def walk(by, entry, t0, t1):
    """Canonical form of the code reached from `entry`, independent of the
    block layout: a depth-first walk that follows unconditional jumps,
    numbers instructions in visit order and writes branch targets as those
    numbers. The SEH state stores (mov [esp+0x20], k; mov [esp+0x2c], eax:
    only the unwinder reads them) are left out; the type-0 block is a
    terminal, as is the switch's indirect jump and ret."""
    order, out = {}, []
    stack = [entry]
    while stack:
        a = stack.pop()
        while True:
            if t0 <= a < t1:
                out.append('<type0>')
                break
            if a in order:
                out.append(f'->{order[a]}')
                break
            i = by[a]
            order[a] = len(order)
            op = i.op_str
            if i.mnemonic == 'mov' and op in ('dword ptr [esp + 0x2c], eax',) or (
                    i.mnemonic == 'mov' and op.startswith('dword ptr [esp + 0x20], ')):
                a = i.address + i.size
                continue
            if i.mnemonic == 'push' and op.startswith('0xa7'):
                op = '<handler>'
            if i.mnemonic == 'jmp' and '*4 +' in op:
                out.append('switch')
                break
            m = re.fullmatch(r'0x([0-9a-f]+)', op)
            if i.mnemonic == 'jmp' and m:
                a = int(m.group(1), 16)
                continue
            if i.mnemonic == 'ret':
                out.append(f'ret {op}')
                break
            if i.mnemonic.startswith('j') and m:
                out.append(i.mnemonic)
                stack.append(int(m.group(1), 16))
                a = i.address + i.size
                continue
            out.append(f'{i.mnemonic} {op}')
            a = i.address + i.size
    return out


def shape(f):
    ins = disasm(f)
    by = {i.address: i for i in ins}
    jt = next(i for i in ins if i.mnemonic == 'jmp' and '*4 +' in i.op_str)
    table = int(re.search(r'\+ (0x[0-9a-f]+)\]', jt.op_str).group(1), 16)
    tgt = list(struct.unpack('<13I', rd(table, 52)))
    # the type-0 block: from its target to its first jump out
    t0 = tgt[0]
    k = next(n for n, i in enumerate(ins) if i.address == t0)
    while not (ins[k].mnemonic == 'jmp' and not ins[k].op_str.startswith('dword')):
        k += 1
    t1 = ins[k].address + ins[k].size
    canon = [walk(by, f, t0, t1)] + [walk(by, t, t0, t1) for t in tgt[1:]]
    exit0 = int(ins[k].op_str, 16)
    # where the type-0 block's object goes: the common "object or 0, then
    # its read method" tail, walked the same way
    tail = walk(by, exit0, t0, t1)
    block = [f'{i.mnemonic} {i.op_str}' for i in ins if t0 <= i.address < t1]
    return canon, tail, block


def main():
    if '--reverse' in sys.argv:
        # reverse check: a function that is not an instance (the CLUB read
        # method 007581e0 has no switch; the people read 00761770 neither)
        # must not pass; the F instance 00742e10 must
        INSTANCES[1:] = [0x00742e10, 0x00796c00]
    base, _, _ = shape(INSTANCES[0])
    bad = 0
    res = {}
    for f in INSTANCES:
        try:
            c, tail, blk = shape(f)
        except StopIteration:
            print(f'{f:08x}', 'DIFFERS (no type switch)')
            bad += 1
            continue
        same = [x == y for x, y in zip(c, base)]
        ok = all(same)
        bad += not ok
        res[f'{f:08x}'] = {'same_entry_and_types_1_12': same, 'type0': blk, 'type0_tail': tail}
        print(f'{f:08x}', 'ok' if ok else 'DIFFERS ' + str(same), '|', '; '.join(blk), '| tail', ' '.join(tail[:4]))
    json.dump(res, open(os.path.join(os.path.dirname(os.path.dirname(HERE)), 'copy', 'game-oracle', 'w1h',
                                     'template-check.json'), 'w'), indent=1)
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
