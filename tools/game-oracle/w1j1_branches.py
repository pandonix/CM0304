"""W1-J1 branch coverage: every direction of every conditional branch, set
and cmov in the J1 functions (and the ones the ports inline), with the
step trace's counts (w1j1_cov.py), the targeted cases' counts
(w1j1_cases.py, copy/game-oracle/w1j1/cases/*.json) and, for a direction
neither takes, the reason it cannot be taken:

  * new0  - the zero test of operator new's result: 009740c0 calls malloc
            again (after 00973fe0) until it returns non-zero for a nonzero
            size (009740d6-009740e8), and every size here is a nonzero
            constant, so the result is never 0;
  * sign  - jns after `and r, 0x80000001` / `0x80000003` on a value
            zero-extended from 16 bits (movzx): the sign bit is 0;
  * notes - a reason written by hand in w1j1_branches_notes.tsv
            (address, direction taken|not, reason).

Writes tools/game-oracle/w1j1_branches.tsv (addresses, counts and reasons
only) and prints a summary.

    copy/venv-oracle/bin/python -I tools/game-oracle/w1j1_branches.py
"""
import glob
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import gamevm  # noqa: E402

OUTD = os.path.join(gamevm.OUT, 'w1j1')


def disasm_ctx():
    """{addr: [previous instructions (address, text)]} from j1.dis and the
    inlined functions' code"""
    from capstone import Cs, CS_ARCH_X86, CS_MODE_32
    order = []
    for line in open(os.path.join(OUTD, 'j1.dis')):
        if line.startswith('===='):
            order.append(None)
            continue
        p = line.split(None, 1)
        if len(p) == 2:
            try:
                order.append((int(p[0], 16), p[1].split(';')[0].strip()))
            except ValueError:
                pass
    exe = open(os.path.join(gamevm.ROOT, 'copy', 'CM0304-MC', 'cm0304.exe'), 'rb').read() \
        if hasattr(gamevm, 'ROOT') else None
    return order, exe


def main():
    cov = json.load(open(os.path.join(OUTD, 'step2.cov.json')))
    cases = {}
    import w1j1_cases                      # only the cases it still defines
    for f in sorted(glob.glob(os.path.join(OUTD, 'cases', '*.json'))):
        if os.path.basename(f)[:-5] not in w1j1_cases.CASES:
            continue
        j = json.load(open(f))
        cases[os.path.basename(f)[:-5]] = j.get('branches', {})
    notes = {}
    np = os.path.join(HERE, 'w1j1_branches_notes.tsv')
    if os.path.exists(np):
        for line in open(np):
            if line.startswith('#') or not line.strip():
                continue
            a, d, why = line.rstrip('\n').split('\t')
            notes[(a, d)] = why
    order, _ = disasm_ctx()
    pos = {x[0]: i for i, x in enumerate(order) if x}
    rows, tally = [], {}
    for a, b in sorted(cov['branches'].items()):
        ai = int(a, 16)
        prev = []
        if ai in pos:
            i = pos[ai]
            for j in range(i - 1, max(i - 9, -1), -1):
                if order[j] is None:
                    break
                prev.append(order[j][1])
        for d, n in (('taken', b['taken']), ('not', b['not'])):
            cs = sorted(k for k, v in cases.items() if a in v and v[a][0 if d == 'taken' else 1])
            if n:
                concl, why = 'step', ''
            elif cs:
                concl, why = 'case', ' '.join(cs)
            else:
                ins = b['ins']
                new0 = False
                for k, t in enumerate(prev):
                    if t.startswith('call') and '0x9740c0' in t:
                        new0 = all(not x.startswith('call') for x in prev[:k])
                        break
                # the zero direction: je taken / jne not taken
                zero_dir = (ins.startswith('je ') and d == 'taken') or (ins.startswith('jne ') and d == 'not')
                if new0 and zero_dir:
                    concl, why = 'unreachable', 'new0: operator new 009740c0 never returns 0 (retries malloc)'
                elif ins.startswith('jns') and d == 'not' and prev and prev[0].startswith('and') and \
                        ('0x80000001' in prev[0] or '0x80000003' in prev[0]) and \
                        any(t.startswith('movzx') for t in prev[1:3]):
                    concl, why = 'unreachable', 'sign: the value is zero-extended from 16 bits, its sign bit is 0'
                elif (a, d) in notes:
                    w = notes[(a, d)]
                    concl = w.split(':')[0] if w.split(':')[0] in ('unreachable', 'open') else 'unreachable'
                    why = w
                else:
                    concl, why = 'open', 'no case yet'
            tally[concl] = tally.get(concl, 0) + 1
            rows.append('\t'.join([a, b['fn'], b['ins'], d, str(n), concl, why]))
    out = os.path.join(HERE, 'w1j1_branches.tsv')
    with open(out, 'w') as f:
        f.write('# W1-J1 branch directions (tools/game-oracle/w1j1_branches.py): address, function, instruction,\n'
                '# direction, times in the step trace, conclusion (step | case | unreachable | open), cases or reason\n')
        f.write('addr\tfn\tins\tdir\tstep\tconclusion\twhy\n')
        f.write('\n'.join(rows) + '\n')
    print(json.dumps({'directions': len(rows), **tally, 'cases': len(cases), 'out': out}))


if __name__ == '__main__':
    main()
