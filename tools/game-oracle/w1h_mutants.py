"""W1-H: collect the mutation logs of tools/game-oracle/w1h_mutate.js into
tools/game-oracle/w1h-mutants.tsv (a copy of w1g_mutants.py for leg H; rows
of earlier runs in the TSV are kept, later logs replace the same mutant) (file, mutant, line, verdict, what caught it or why it survives). Verdicts for survivors are the RULES
below (equivalent / unreachable, with the reason, by source line); a
survivor without one is written as "open".

  python3 -I tools/game-oracle/w1h_mutants.py --file game-db-people.js|game-db-team.js <log ...>
"""
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
LINE = re.compile(r'^#(\d+) (\d+): (.*) => (killed|alive|timeout|error)\s*(.*)$')

# Verdicts for survivors, by source line (W1-E2: lines, not mutant
# numbers, so a rule survives renumbering when a file changes elsewhere):
# (file, first line, last line, text regex or None, verdict, reason).
# The text is the mutated line as the log shows it. A survivor no rule
# matches is "open".
RULES = []


def rule(f, lo, hi, verdict, reason, text=None):
    RULES.append((f, lo, hi, re.compile(text) if text else None, verdict, reason))


def verdict_for(name, ln, text):
    for f, lo, hi, rx, v, why in RULES:
        if f == name and lo <= ln <= hi and (rx is None or rx.search(text)):
            return v, why
    return None


# -- rules (filled from the reviewed survivors) --

LEG = 'h'
FILE = sys.argv[sys.argv.index('--file') + 1] if '--file' in sys.argv else 'game-db-people.js'

NODE = ('equivalent', 'the module test: under node both operands are true, as a browser script (no require/module) both are false, '
        'so && and || agree (the browser load is tested in game-dbh.test.js)')
for _f in ('game-db-people.js', 'game-db-team.js'):
    rule(_f, 1, 40, *NODE, text=r"const node = typeof require === 'function' \|\| typeof module")

# (end of rules)


def main():
    rows = {}
    out = os.path.join(HERE, 'w1h-mutants.tsv')
    if os.path.exists(out):
        for x in open(out):
            r = x.rstrip('\n').split('\t')
            if x.startswith('#') or r[0] == 'file':
                continue
            rows[(r[0], int(r[1]))] = (int(r[2]), r[3], r[4])
    # later logs replace earlier rows of the same mutant (re-runs)
    logs = [a for k, a in enumerate(sys.argv[1:], 1) if a != '--file' and sys.argv[k - 1] != '--file']
    for p in logs:
        name = None
        for line in open(p):
            name = FILE
            m = LINE.match(line.rstrip('\n'))
            if m and name:
                i, ln, text, kind, rest = int(m.group(1)), int(m.group(2)), m.group(3), m.group(4), m.group(5)
                if kind == 'killed':
                    v, why = 'killed', rest
                elif kind == 'timeout' and (name, i) in rows and rows[(name, i)][1] == 'timeout-1':
                    v, why = 'killed', 'timeout in two fresh processes (an endless loop on a path the steps run)'
                elif kind == 'timeout':
                    v, why = 'timeout-1', 'timeout once; not yet re-run'
                else:
                    v, why = verdict_for(name, ln, text) or ('open', kind + (' ' + rest if rest else ''))
                rows[(name, i)] = (ln, v, why)
    with open(out, 'w') as f:
        f.write('# W1-H mutation verdicts: whole-file mutants of src/game/game-db-people.js and game-db-team.js\n'
                '# (tools/game-oracle/w1h_mutate.js, no --cover), frozen copies, one fresh process per mutant. Kills name what caught\n'
                '# them (step:<call>, cases:<function>#<case>, <trace>#<function>); survivors carry a reason\n'
                '# (RULES in tools/game-oracle/w1h_mutants.py). Mutants not listed have not been run.\n'
                'file\tmutant\tline\tverdict\tby_or_reason\n')
        for (name, i), (ln, v, why) in sorted(rows.items()):
            f.write(f'{name}\t{i}\t{ln}\t{v}\t{why}\n')
    from collections import Counter
    c = Counter((n, v) for (n, _), (_, v, _) in rows.items())
    for k in sorted(c):
        print(k, c[k])


if __name__ == '__main__':
    main()
