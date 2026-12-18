"""W1-L: writes tools/game-oracle/ledger-w1l.tsv from the claims
(w1l-claims.tsv), the ports in src/game/game-db-managers.js and the steps
whose whole-step check passes (DONE below, kept by hand: a step goes in
once src/test/game-dbl.test.js passes for it).

A claims row is step-verified when it is ported and every step that runs
it (the calls in copy/game-oracle/w1l/<step>.json) is in DONE.

  copy/venv-oracle/bin/python -I tools/game-oracle/w1l_ledger.py
"""
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(ROOT, 'copy', 'game-oracle', 'w1l')
DONE = {'prm': 'PERSON_RECORD_MANAGER::load', 'transfer': '006d5600 (transfers)', 'award': 'AWARD_MANAGER::load',
        'tactics': '006a88d0 (tactics)', 'tcr': 'TEAM_CONTAINER_RECORD_MANAGER::load'}
STEPS = ['transfer', 'tcr', 'tactics', 'award', 'prm']


def main():
    src = open(os.path.join(ROOT, 'src', 'game', 'game-db-managers.js')).read()
    ported = {m.lower() for m in re.findall(r"def\(0x([0-9a-fA-F]{8})", src)}
    runs = {}
    for st in STEPS:
        p = os.path.join(OUT, st + '.json')
        if not os.path.exists(p):
            continue
        for a, n in json.load(open(p))['calls'].items():
            if n:
                runs.setdefault(a, []).append(st)
    # the steps of the whole load each function runs under (load-calls.tsv
    # roots), so that a function the other L steps also run waits for them
    roots = {'0043c449': 'transfer', '0043c53c': 'tcr', '0043c571': 'tactics', '0043c76d': 'award', '0043c80a': 'prm'}
    lc = os.path.join(ROOT, 'copy', 'game-oracle', 'heapmap', 'load-calls.tsv')
    if os.path.exists(lc):
        for x in open(lc):
            c = x.rstrip('\n').split('\t')
            if c[0] == 'entry':
                continue
            for r in c[4].split(';'):
                site = r.split(':')[0].split('@')[-1]
                if site in roots and roots[site] not in runs.get(c[0], []):
                    runs.setdefault(c[0], []).append(roots[site])
    sizes = {}
    for x in open(os.path.join(HERE, 'w1-ledger.tsv')):
        c = x.rstrip('\n').split('\t')
        if x[0] != '#' and len(c) > 3 and c[0] != 'address':
            sizes[c[0]] = c[2]
    rows = [x.rstrip('\n').split('\t') for x in open(os.path.join(HERE, 'w1l-claims.tsv')) if x[:1] not in '#a']
    out = ['# W1-L port ledger (leg L: the big manager loads of 0043bb30, steps of save 222).',
           '# Addresses and names only. Target: cm0304.exe 4.1.5. Rows: w1l-claims.tsv. Written by w1l_ledger.py.',
           '# status: todo | step-verified (ported, and every step it runs under is 0 differences from its pre to its post state:'
           ' .data, heap, allocator, files, caller stack, eax; save 222)',
           '# tier: A / B from the claims (G5)',
           'address\tname\tbytes\ttier\tjs\tstatus\tnote']
    for a, name, leg, tier, _ in rows:
        js = 'yes' if a in ported else ''
        st = runs.get(a, [])
        if js and st and all(s in DONE for s in st):
            status = 'step-verified'
            note = ('W1-L: step %s 0 differences on save 222 + sampled per-call traces with read check (game-dbl.test.js);'
                    ' per-function verification is background debt' % ','.join(st))
        elif js:
            status = 'todo'
            note = 'W1-L: ported; its step %s not verified yet' % (','.join(st) or '(not run in the traces made)')
        else:
            status = 'todo'
            note = 'not ported yet (later L relay)'
        out.append('\t'.join([a, name, sizes.get(a, ''), tier, js, status, note]))
    open(os.path.join(HERE, 'ledger-w1l.tsv'), 'w').write('\n'.join(out) + '\n')
    print(sum(1 for r in out if '\tstep-verified\t' in r), 'step-verified of', len(rows))


if __name__ == '__main__':
    main()
