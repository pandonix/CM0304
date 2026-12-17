"""Build tools/game-oracle/ledger-w1h.tsv (leg H) from w1h-claims.tsv.

js: the address has a port in game-db-people.js / game-db-team.js (H_PORTS).
status: step-verified when the row runs only in the TEAM step 00749f85, whose
whole step replays with 0 differences (src/test/game-dbh.test.js); ported
when it has a port; todo otherwise. Rows running in the people step 0074a004
stay ported until that step replays with 0 differences. Call-level traces,
targeted cases and mutants (fn-verified) are for the next relays.

  copy/venv-oracle/bin/python -I tools/game-oracle/w1h_ledger.py
"""
import json, os, subprocess, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
CLAIMS = os.path.join(ROOT, 'tools/game-oracle/w1h-claims.tsv')
OUT = os.path.join(ROOT, 'tools/game-oracle/ledger-w1h.tsv')
CALLS = os.path.join(ROOT, 'copy/game-oracle/heapmap/load-calls.tsv')
TEAM, PEOPLE = '00749ae0@00749f85:', '00749ae0@0074a004:'
VERIFIED_STEPS = {TEAM}


def ports():
    js = ("const L=require('./src/game/game-db-link.js');"
          "console.log(JSON.stringify(Object.keys(L.H_PORTS).map(k=>(+k).toString(16).padStart(8,'0'))))")
    return set(json.loads(subprocess.check_output(['node', '-e', js], cwd=ROOT)))


def main():
    have = ports()
    roots = {}
    for line in open(CALLS):
        f = line.rstrip('\n').split('\t')
        if f[0] != 'entry':
            roots[f[0]] = (f[2], f[4])
    rows = []
    for line in open(CLAIMS):
        if line.startswith('#') or line.startswith('address\t'):
            continue
        a, name = line.rstrip('\n').split('\t')[:2]
        size, rt = roots.get(a, ('?', ''))
        steps = {k for k in (TEAM, PEOPLE) if k in rt}
        js = a in have
        if js and steps and steps <= VERIFIED_STEPS:
            st, note = 'step-verified', 'TEAM step 0 differences; traces/cases/mutants pending'
        elif js:
            st = 'ported'
            note = 'people step not yet 0 differences' if PEOPLE in rt else 'not run in save 222'
        else:
            st, note = 'todo', 'relay 2'
        rows.append((a, name, size, 'yes' if js else 'no', st, note))
    with open(OUT, 'w') as o:
        o.write('# W1-H port ledger (leg H: the people table 00742a00, TEAM table 00746a40 and their classes).\n'
                '# Addresses and names only. Target: cm0304.exe 4.1.5. Rows: w1h-claims.tsv. Built by w1h_ledger.py.\n'
                '# status: todo | ported | step-verified (a whole load step from its snapshot: 0 differences, game-cmp)'
                ' | fn-verified (not yet)\n')
        o.write('address\tname\tbytes\tjs\tstatus\tnote\n')
        for r in rows:
            o.write('\t'.join(r) + '\n')
    c = {}
    for r in rows:
        c[r[4]] = c.get(r[4], 0) + 1
    print(len(rows), c)


if __name__ == '__main__':
    sys.exit(main())
