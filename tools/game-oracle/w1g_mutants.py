"""W1-G / W1-K: collect the mutation logs of tools/game-oracle/w1g_mutate.js
into tools/game-oracle/w1<leg>-mutants.tsv (a copy of w1f_mutants.py with a
--leg switch) (file, mutant, line, verdict, what caught it or why it survives). Verdicts for survivors are the RULES
below (equivalent / unreachable, with the reason, by source line); a
survivor without one is written as "open".

  python3 -I tools/game-oracle/w1g_mutants.py --leg g|k <log ...>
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

LEG = sys.argv[sys.argv.index('--leg') + 1] if '--leg' in sys.argv else 'g'
FILE = {'g': 'game-db-names.js', 'k': 'game-events-cfg.js'}[LEG]

NODE = ('equivalent', 'the module test: under node both operands are true, as a browser script (no require/module) both are false, '
        'so && and || agree (the browser load is tested in game-dbg.test.js / game-dbk.test.js)')
for _f in ('game-db-names.js', 'game-events-cfg.js'):
    rule(_f, 1, 40, *NODE, text=r"const node = typeof require === 'function' \|\| typeof module")
# leg G
rule('game-db-names.js', 1, 25, 'equivalent', 'u32 as v >> 0: every result goes to an address or value of the memory accessors '
     '(src/core/mem.js: a >>>= 0, v >>> 0), to R.sp (stack addresses below 2^31), to a === 0 test, or to a return compared '
     'as (eax ^ expected) & 0xffffffff; the one signed compare (the check flag, 00744e30) is written with | 0',
     text=r'const u32 = v => v >> 0;')
rule('game-db-names.js', 40, 60, 'equivalent', '0071d0b0 never reads its second stack argument: with esi and edi pushed it reads '
     '[esp+0xc] (the stream, 0071d0b4) and [esp+0x14] (the DATABASE, 0071d0ce) only', text=r'R\.call\(0x0071d0b0, o, s, -?1,')
rule('game-db-names.js', 40, 60, 'equivalent', 'the put 0079e770 tests the drop flag as a byte (mov al, [esp+0x14] at 0079e77d; '
     'port setAt: drop & 0xff): 2 and 1 are both non-zero', text=r'R\.vcall\(m\.u32\(h\), 0xc, o, i, 2\)')
rule('game-db-names.js', 40, 60, 'equivalent', 'o is the object the template just took from the pool and constructed (a heap '
     'address, never 1 or -1; the original tests it for 0 at 00796c5d)', text=r'if \(o !== -?1\)')

# (end of rules)


def main():
    rows = {}
    # later logs replace earlier rows of the same mutant (re-runs)
    logs = [a for k, a in enumerate(sys.argv[1:], 1) if a != '--leg' and sys.argv[k - 1] != '--leg']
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
    with open(os.path.join(HERE, f'w1{LEG}-mutants.tsv'), 'w') as f:
        f.write(f'# W1-{LEG.upper()} mutation verdicts: whole-file mutants of src/game/{FILE}\n'
                '# (tools/game-oracle/w1g_mutate.js), frozen copies, one fresh process per mutant. Kills name what caught\n'
                '# them (step:<call>, cases:<function>#<case>, <trace>#<function>); survivors carry a reason\n'
                '# (RULES in tools/game-oracle/w1g_mutants.py).\n'
                'file\tmutant\tline\tverdict\tby_or_reason\n')
        for (name, i), (ln, v, why) in sorted(rows.items()):
            f.write(f'{name}\t{i}\t{ln}\t{v}\t{why}\n')
    from collections import Counter
    c = Counter((n, v) for (n, _), (_, v, _) in rows.items())
    for k in sorted(c):
        print(k, c[k])


if __name__ == '__main__':
    main()
