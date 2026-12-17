"""W1-F: collect the mutation logs of tools/game-oracle/w1f_mutate.js into
tools/game-oracle/w1f-mutants.tsv (a copy of w1e_mutants.py) (file, mutant, line, verdict, what
caught it or why it survives). Verdicts for survivors are the RULES
below (equivalent / unreachable, with the reason, by source line); a
survivor without one is written as "open".

  python3 -I tools/game-oracle/w1f_mutants.py <log ...>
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

NODE = ('equivalent', 'the module test: under node both operands are true, as a browser script (no require/module) both are false, '
        'so && and || agree (the browser load is tested in game-dbf.test.js)')
for _f in ('club', 'geo'):
    rule(f'game-db-{_f}.js', 1, 40, *NODE, text=r"const node = typeof require === 'function' \|\| typeof module")

rule('game-db-club.js', 26, 26, 'equivalent', 'VT_STRING_CLIENT is used once, by teamNew (00759a40), and that store to +0xc is overwritten by the next statement (0x00c127ac)',
     text=r'VT_STRING_CLIENT = ')
rule('game-db-club.js', 27, 27, 'unreachable', 'NEW_HANDLER_THIS is only passed to the new handler inside the realloc retry loop (reallocRetry), which never runs: the stand-in realloc never returns 0 for a non-zero size',
     text=r'NEW_HANDLER_THIS = ')
rule('game-db-club.js', 51, 51, 'unreachable', 'realloc retry loop: the stand-in realloc returns 0 only for size 0 and otherwise a heap address (never 1 or -1), so the loop body never runs in the original or in any mutant of it',
     text=r'while \(q ')
rule('game-db-club.js', 37, 37, 'equivalent', 'newMem: the first R.call argument is ecx, which 009740c0 (cdecl operator new) never reads (it loads ecx = 00eecc70 itself at 009740de)',
     text=r'R\.call\(0x009740c0, (1|-1), n\)')
NEW0 = 'operator new (009740c0) and the pool take (0071d440) never return 0 under the stand-in allocator (it never fails for a non-zero size; heap exhaustion stops the oracle), so the null branch is never taken'
for _ln in (256, 261, 300, 307, 589, 637):
    rule('game-db-club.js', _ln, _ln, 'unreachable', NEW0, text=r'(=== 0 \? (1|-1) :|=== 0\) return (1|-1))')
for _ln in (729, 733):
    rule('game-db-club.js', _ln, _ln, 'unreachable', NEW0, text=r's === 0 \? (1|-1) :')
rule('game-db-club.js', 258, 265, 'unreachable', 'listAdd: node / nx is the new node from 007ced80, which returns its this (a fresh non-zero block), so the "no node" return is never taken',
     text=r'(node|nx) === 0\) return (1|-1)')
rule('game-db-club.js', 278, 278, 'unreachable', 'datedRecord (007a5500): +8 is a SHORT_DATE (vtable 00ab53bc, set by the sole caller 0075850a), whose vf4 009757f0 always returns 1 (0097580f), so the failure return is never taken',
     text=r'return (1|-1);$')
rule('game-db-club.js', 639, 639, 'unreachable', 'the +0x124 element is a SHORT_DATE (vtable 00ab53bc set just above); its vf4 009757f0 always returns 1 (0097580f)',
     text=r'return (1|-1);$')
rule('game-db-club.js', 484, 484, 'equivalent', '0071d0b0 always returns 1, so the false arm of the ternary is never taken',
     text=r'\? 1 : (1|-1);')
TYP = 'table-instance types 1-11 (vbase, the constructor argument): no case can run them until the other legs port those constructors and reads (docs/game-heap.md 21.3)'
rule('game-db-club.js', 699, 703, 'open', TYP)
rule('game-db-club.js', 733, 733, 'open', TYP, text=r'arg === null \? 4 : (7|9)')
rule('game-db-club.js', 57, 57, 'equivalent', 'zero() is only called under k - c !== 0 (lines 121, 157, 184) with an element size of at least 1, so bytes is never 0 and "<= 0" / "< 1" agree with "< 0"',
     text=r'if \(bytes (<= 0|< 1)\)')
rule('game-db-club.js', 71, 71, 'equivalent', 'the scratch buffer of asFloat: only bytes 0..3 are ever written or read (line 72), so a 7- or 9-byte buffer behaves the same',
     text=r'new ArrayBuffer\((7|9)\)')
# (end of rules)


def main():
    rows = {}
    # later logs replace earlier rows of the same mutant (re-runs)
    for p in sys.argv[1:]:
        name = None
        for line in open(p):
            m = re.match(r'^src/game/(game-db-\w+\.js) mutants', line)
            if m:
                name = m.group(1)
            if name is None:
                m = re.search(r'(club|geo)', os.path.basename(p))
                name = f'game-db-{m.group(1)}.js'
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
    with open(os.path.join(HERE, 'w1f-mutants.tsv'), 'w') as f:
        f.write('# W1-F mutation verdicts: whole-file mutants of src/game/game-db-{club,geo}.js\n'
                '# (tools/game-oracle/w1f_mutate.js), frozen copies, one fresh process per mutant. Kills name what caught\n'
                '# them (step:<call>, cases:<function>#<case>, <trace>#<function>); survivors carry a reason\n'
                '# (RULES in tools/game-oracle/w1f_mutants.py).\n'
                'file\tmutant\tline\tverdict\tby_or_reason\n')
        for (name, i), (ln, v, why) in sorted(rows.items()):
            f.write(f'{name}\t{i}\t{ln}\t{v}\t{why}\n')
    from collections import Counter
    c = Counter((n, v) for (n, _), (_, v, _) in rows.items())
    for k in sorted(c):
        print(k, c[k])


if __name__ == '__main__':
    main()
