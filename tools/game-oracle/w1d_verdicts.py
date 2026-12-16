"""W1-D3: fold w1d_mutrun.py logs into tools/game-oracle/w1d-mutants.tsv.

    python -I tools/game-oracle/w1d_verdicts.py --file game-load.js log... [--reasons reasons.tsv] [--replace]

Each log line "#id line: text => result" becomes a row
file, mutant, line, verdict, by_or_reason:
  killed <trace>#<fn>        -> killed, <trace>#<fn>
  killed (throws) <msg>      -> killed, module fails to load: <msg>
  unreached / alive          -> open, unless reasons.tsv (file, mutant,
                                verdict, reason) gives equivalent or
                                unreachable with a reason
  timeout / error            -> open (to re-run in a fresh process)
A later log's line for the same mutant wins (re-runs). --replace drops the
file's old rows first (the file changed since they were made).
"""
import argparse
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
TSV = os.path.join(HERE, 'w1d-mutants.tsv')
LINE = re.compile(r'^#(\d+) (\d+): .* => (.*)$')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--file', required=True)
    ap.add_argument('--reasons')
    ap.add_argument('--replace', action='store_true')
    ap.add_argument('logs', nargs='+')
    a = ap.parse_args()
    res = {}
    for lg in a.logs:
        for line in open(lg):
            m = LINE.match(line.rstrip('\n'))
            if m:
                res[int(m.group(1))] = (int(m.group(2)), m.group(3))
    reasons = {}
    if a.reasons:
        for line in open(a.reasons):
            r = line.rstrip('\n').split('\t')
            if len(r) >= 4 and r[0] == a.file and r[1].isdigit():
                reasons[int(r[1])] = (r[2], r[3])
    head, rows = [], {}
    for line in open(TSV):
        if line.startswith('#') or line.startswith('file\t'):
            head.append(line)
            continue
        r = line.rstrip('\n').split('\t')
        if r[0] == a.file and a.replace:
            continue
        rows[(r[0], int(r[1]))] = r
    for i, (ln, out) in sorted(res.items()):
        kind = out.split(' ')[0]
        if kind == 'killed' and out.startswith('killed (throws)'):
            v, why = 'killed', 'module fails to load: ' + out[len('killed (throws) '):]
        elif kind == 'killed':
            v, why = 'killed', out.split(' ', 1)[1]
        elif i in reasons:
            v, why = reasons[i]
        elif kind in ('alive', 'unreached'):
            v, why = 'open', ('not run by any traced call' if kind == 'unreached' else 'alive on the calls that run its line')
        else:
            v, why = 'open', out
        rows[(a.file, i)] = [a.file, str(i), str(ln), v, why]
    with open(TSV, 'w') as f:
        f.writelines(head)
        for k in sorted(rows):
            f.write('\t'.join(rows[k]) + '\n')
    n = {}
    for (fl, _), r in rows.items():
        if fl == a.file:
            n[r[3]] = n.get(r[3], 0) + 1
    print(a.file, n)


if __name__ == '__main__':
    main()
