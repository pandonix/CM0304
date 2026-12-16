"""W1-E: collect the mutation logs of tools/game-oracle/w1e_mutate.js into
tools/game-oracle/w1e-mutants.tsv (file, mutant, line, verdict, what
caught it or why it survives). Verdicts for survivors are in VERDICTS
below (equivalent / unreachable, with the reason); a survivor without one
is written as "open".

  python3 -I tools/game-oracle/w1e_mutants.py <log ...>
"""
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
LINE = re.compile(r'^#(\d+) (\d+): .* => (killed|alive|timeout|error)\s*(.*)$')

# (file, mutant) -> (verdict, reason); filled from the reviewed survivors
VERDICTS = {}
L = 'game-db-link.js'
for i in (2,):
    VERDICTS[(L, i)] = ('equivalent', 'node test: under node both operands are true, in the browser (vm, no require/module) both false')
for i in (5, 6, 9, 10):
    VERDICTS[(L, i)] = ('unreachable', 'io entries 00974440 / 00974410 are the RAW_STRING write helpers; no E step writes a stream')
for i in (11, 12, 13, 14, 15, 16, 17, 19, 20):
    VERDICTS[(L, i)] = ('equivalent', "0097f010's frame only holds its own locals (length, units) below the caller's esp: dead stack in the original, "
                                      'not compared (or the scratch segment when no frame is given); the values read are the same')
for i in (22, 23):
    VERDICTS[(L, i)] = ('unreachable', 'no E port reaches 009740c0 through R.call: they call R.newMem directly, the text ports m.malloc')


def main():
    rows = {}
    for p in sys.argv[1:]:
        name = None
        for line in open(p):
            m = re.match(r'^src/game/(game-db-\w+\.js) mutants', line)
            if m:
                name = m.group(1)
            if name is None:
                m = re.search(r'(pool|table|small|clear|link)', os.path.basename(p))
                name = f'game-db-{m.group(1)}.js'
            m = LINE.match(line.rstrip('\n'))
            if m and name:
                i, ln, kind, rest = int(m.group(1)), int(m.group(2)), m.group(3), m.group(4)
                if kind == 'killed':
                    v, why = 'killed', rest
                elif kind == 'timeout' and (name, i) in rows and rows[(name, i)][1] == 'timeout-1':
                    v, why = 'killed', 'timeout in two fresh processes (an endless loop on a path the steps run)'
                elif kind == 'timeout':
                    v, why = 'timeout-1', 'timeout once; not yet re-run'
                else:
                    v, why = VERDICTS.get((name, i), ('open', kind + (' ' + rest if rest else '')))
                rows[(name, i)] = (ln, v, why)
    with open(os.path.join(HERE, 'w1e-mutants.tsv'), 'w') as f:
        f.write('# W1-E mutation verdicts: whole-file mutants of src/game/game-db-{pool,table,small,clear,link}.js\n'
                '# (tools/game-oracle/w1e_mutate.js), frozen copies, one fresh process per mutant. Kills name what caught\n'
                '# them (step:<call>, cases:<function>#<case>, <trace>#<function>); survivors carry a reason.\n'
                'file\tmutant\tline\tverdict\tby_or_reason\n')
        for (name, i), (ln, v, why) in sorted(rows.items()):
            f.write(f'{name}\t{i}\t{ln}\t{v}\t{why}\n')
    from collections import Counter
    c = Counter((n, v) for (n, _), (_, v, _) in rows.items())
    for k in sorted(c):
        print(k, c[k])


if __name__ == '__main__':
    main()
