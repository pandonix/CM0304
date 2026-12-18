"""W1-I1/I2: build tools/game-oracle/ledger-w1i.tsv from w1i-claims.tsv (the
leg-I rows and the '+E' rows 004043e0 and 004d48e0), the ports
(node: src/game/game-db-lang.js PORTS) and the steps they run in
(copy/game-oracle/heapmap/load-calls.tsv).

Decision G5: a row is step-verified when it is ported and runs in a whole
load step that replays from its snapshot with 0 differences
(src/test/game-dbi.test.js: 0074a18a, 0074a1ab, 0074a240 and 0074a2b9
all do); ported when
ported only; todo otherwise. No row is fn-verified or b-verified here
(no targeted cases or sampled mutation in this relay). The tier column is
the claims file's (A / B).

  python3 -I tools/game-oracle/w1i_ledger.py
"""
import json
import os
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
HERE = os.path.join(ROOT, 'tools', 'game-oracle')
CLAIMS = os.path.join(HERE, 'w1i-claims.tsv')
OUT = os.path.join(HERE, 'ledger-w1i.tsv')
CALLS = os.path.join(ROOT, 'copy', 'game-oracle', 'heapmap', 'load-calls.tsv')
JS = 'src/game/game-db-lang.js'
# the steps this relay replays with 0 differences (game-dbi.test.js)
STEPS = {'0074a18a': '007303c0', '0074a1ab': '007856d0', '0074a240': '0072fce0', '0074a2b9': '0072e070'}


def ported():
    out = subprocess.check_output(['node', '-e', "console.log(JSON.stringify(Object.keys(require('./" + JS +
                                   "').PORTS).map(a => (+a).toString(16).padStart(8, '0'))))"], cwd=ROOT)
    return set(json.loads(out))


def steps_of():
    """{address: [step call, ...]} for the steps, from load-calls.tsv."""
    out = {}
    if not os.path.exists(CALLS):
        return out
    for line in open(CALLS):
        p = line.rstrip('\n').split('\t')
        if p[0] == 'entry' or len(p) < 5:
            continue
        for r in p[4].split(';'):
            for c in STEPS:
                if '@' + c + ':' in r:
                    out.setdefault(p[0], []).append(c)
    return out


def main():
    rows = [x.rstrip('\n').split('\t') for x in open(CLAIMS) if x[:1] not in '#a' and x.strip()]
    have, run = ported(), steps_of()
    size = {x.split('\t')[0]: x.split('\t')[2] for x in open(os.path.join(HERE, 'w1-ledger.tsv'))
            if x[:1] != '#' and x.count('\t') >= 2}
    out = ['# W1-I port ledger (leg I: the steps 0074a18a / 0074a1ab (I2) and the lang_db steps 0074a240 / 0074a2b9 (I1) of 00749ae0).',
           '# Addresses and names only. Target: cm0304.exe 4.1.5. Rows: w1i-claims.tsv. Built by w1i_ledger.py.',
           '# status: todo | ported | step-verified (decision G5: a whole load step it runs in replays from its',
           '#   snapshot with 0 differences, game-cmp; src/test/game-dbi.test.js)',
           'address\tname\tbytes\ttier\tjs\tstatus\tnote']
    n = {}
    for r in rows:
        a, name, leg, tier = r[0], r[1], r[2], r[3]
        nb = size.get(a, '')
        st = 'todo'
        steps = run.get(a, [])
        if a in have:
            st = 'step-verified' if steps else 'ported'
        n[st] = n.get(st, 0) + 1
        note = ('steps ' + ','.join(steps)) if steps else ''
        if leg != 'I':
            note = (note + '; ' if note else '') + 'leg ' + leg.lstrip('+') + ' row, ported here'
        out.append('\t'.join([a, name, nb, tier, JS if a in have else '', st, note]))
    open(OUT, 'w').write('\n'.join(out) + '\n')
    print(len(rows), 'rows', json.dumps(n))


if __name__ == '__main__':
    main()
