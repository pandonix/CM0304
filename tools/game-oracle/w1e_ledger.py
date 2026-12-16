"""W1-E: build tools/game-oracle/ledger-w1e.tsv from w1e-claims.tsv, the
ports (node: src/game/game-db-link.js E_PORTS) and the evidence summary
(copy/game-oracle/w1e/evidence.json, written by hand from the test,
case and mutation runs: {"fn_verified": [addr...], "step_roots": [addr...],
"notes": {addr: text}}).

  python3 -I tools/game-oracle/w1e_ledger.py
"""
import json
import os
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
HERE = os.path.join(ROOT, 'tools', 'game-oracle')
EVID = os.path.join(ROOT, 'copy', 'game-oracle', 'w1e', 'evidence.json')


def main():
    ports = json.loads(subprocess.check_output(
        ['node', '-e', "console.log(JSON.stringify(Object.keys(require('./src/game/game-db-link.js').E_PORTS)"
                       ".map(a => (+a).toString(16).padStart(8, '0'))))"], cwd=ROOT))
    ports = set(ports)
    ev = json.load(open(EVID)) if os.path.exists(EVID) else {}
    fnv, roots, notes = set(ev.get('fn_verified', [])), set(ev.get('step_roots', [])), ev.get('notes', {})
    rows = []
    for line in open(os.path.join(HERE, 'w1e-claims.tsv')):
        a = line.rstrip('\n').split('\t')
        if line.startswith('#') or a[0] == 'address' or len(a) < 5:
            continue
        addr = a[0]
        if addr in roots:
            st = 'step-verified'
        elif addr in fnv:
            st = 'fn-verified'
        elif addr in ports:
            st = 'ported'
        else:
            st = 'todo'
        rows.append([addr, a[1], a[2], 'yes' if addr in ports else '', st, notes.get(addr, '')])
    with open(os.path.join(HERE, 'ledger-w1e.tsv'), 'w') as f:
        f.write('# W1-E port ledger (leg E: object pools, the table template, the small tables, emptying the tables).\n'
                '# Addresses and names only. Target: cm0304.exe 4.1.5. Rows: w1e-claims.tsv.\n'
                '# status: todo | ported | fn-verified (per-call traces + targeted cases pass, branches covered or argued,\n'
                '#   mutants resolved, read check) | step-verified (a whole load step from its snapshot: 0 differences, game-cmp)\n'
                'address\tname\tbytes\tjs\tstatus\tnote\n')
        for r in rows:
            f.write('\t'.join(r) + '\n')
    from collections import Counter
    print(Counter(r[4] for r in rows))


if __name__ == '__main__':
    main()
