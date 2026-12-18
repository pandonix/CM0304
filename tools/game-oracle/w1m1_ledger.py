"""W1-M1: writes tools/game-oracle/ledger-w1m1.tsv from the claims
(w1m1-claims.tsv), the ports in src/game/game-db-small-mgrs.js and the
steps whose whole-step check passes (DONE below, kept by hand: a step goes
in once src/test/game-dbm1.test.js passes for it).

A claims row is step-verified when it is ported and every step that runs
it is in DONE: the M1 steps from the calls in copy/game-oracle/w1m1/
<step>.json, and every other load step that runs it from the roots of
copy/game-oracle/heapmap/load-calls.tsv (a step of another leg is never
in DONE here, so a shared row waits for that leg).

  copy/venv-oracle/bin/python -I tools/game-oracle/w1m1_ledger.py
"""
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(ROOT, 'copy', 'game-oracle', 'w1m1')
DONE = {'news': 'NEWS::load', 'regen': 'REGENERATION_MANAGER::load', 'scout': 'SCOUT_MANAGER::load',
        'training': 'training load (006bf870)'}
STEPS = ['news', 'regen', 'scout', 'training']
# the call sites in 0043bb30 of the M1 steps
ROOTS = {'0043c416': 'news', '0043c5de': 'regen', '0043c6b8': 'scout', '0043c6f2': 'training'}


def main():
    src = open(os.path.join(ROOT, 'src', 'game', 'game-db-small-mgrs.js')).read()
    ported = {m.lower() for m in re.findall(r"(?:def|itemCtor|refU16|insertU16)\(0x([0-9a-fA-F]{8})", src)}
    runs = {}
    for st in STEPS:
        p = os.path.join(OUT, st + '.json')
        if not os.path.exists(p):
            continue
        for a, n in json.load(open(p))['calls'].items():
            if n:
                runs.setdefault(a, []).append(st)
    lc = os.path.join(ROOT, 'copy', 'game-oracle', 'heapmap', 'load-calls.tsv')
    if os.path.exists(lc):
        for x in open(lc):
            c = x.rstrip('\n').split('\t')
            if c[0] == 'entry' or len(c) < 5:
                continue
            for r in c[4].split(';'):
                site = r.split(':')[0].split('@')[-1]
                st = ROOTS.get(site, 'other@' + site)
                if st not in runs.get(c[0], []):
                    runs.setdefault(c[0], []).append(st)
    sizes = {}
    for x in open(os.path.join(HERE, 'w1-ledger.tsv')):
        c = x.rstrip('\n').split('\t')
        if x[0] != '#' and len(c) > 3 and c[0] != 'address':
            sizes[c[0]] = c[2]
    rows = [x.rstrip('\n').split('\t') for x in open(os.path.join(HERE, 'w1m1-claims.tsv')) if x[:1] not in '#a']
    out = ['# W1-M1 port ledger (leg M1: the small manager loads of 0043bb30, steps of save 222).',
           '# Addresses and names only. Target: cm0304.exe 4.1.5. Rows: w1m1-claims.tsv. Written by w1m1_ledger.py.',
           '# status: todo | step-verified (ported, and every step it runs under is 0 differences from its pre to its post state:'
           ' .data, heap, allocator, files, caller stack, eax; save 222)',
           '# tier: A / B from the claims (G5); leg: M1, or +<leg> for a row of another leg (or outside the ledger) ported here',
           'address\tname\tleg\tbytes\ttier\tjs\tstatus\tnote']
    for a, name, leg, tier, _ in rows:
        js = 'yes' if a in ported else ''
        st = runs.get(a, [])
        if js and st and all(s in DONE for s in st):
            status = 'step-verified'
            note = ('W1-M1: step %s 0 differences on save 222 + sampled per-call traces with read check (game-dbm1.test.js);'
                    ' per-function verification is background debt' % ','.join(st))
        elif js:
            status = 'todo'
            wait = [s for s in st if s not in DONE]
            note = ('W1-M1: ported; waits for the steps of other legs: %s' % ','.join(wait)) if wait and st else \
                'W1-M1: ported; not run in the traces made'
        else:
            status = 'todo'
            note = 'not ported yet'
        out.append('\t'.join([a, name, leg, sizes.get(a, ''), tier, js, status, note]))
    open(os.path.join(HERE, 'ledger-w1m1.tsv'), 'w').write('\n'.join(out) + '\n')
    print(sum(1 for r in out if '\tstep-verified\t' in r), 'step-verified of', len(rows))


if __name__ == '__main__':
    main()
