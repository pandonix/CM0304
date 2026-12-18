"""W1-M2: writes tools/game-oracle/ledger-w1m2.tsv from the claims
(w1m2-claims.tsv), the ports in src/game/game-db-mgrs2.js (and, for the
+M1 row, src/game/game-db-small-mgrs.js) and the steps whose whole-step
check passes (DONE below, kept by hand: a step goes in once
src/test/game-dbm2.test.js passes for it).

A claims row is step-verified when it is ported and every step that runs
it is in DONE: the M2 steps from the calls in copy/game-oracle/w1m2/
<step>.json, and every other load step that runs it from the roots of
copy/game-oracle/heapmap/load-calls.tsv (a step of another leg is never
in DONE here, so a shared row waits for that leg).

  copy/venv-oracle/bin/python -I tools/game-oracle/w1m2_ledger.py
"""
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(ROOT, 'copy', 'game-oracle', 'w1m2')
# step -> top function (all 17 pass in game-dbm2.test.js)
DONE = {'hnp': '006071b0', 'shortlist': '006963a0', 'contract': '005da650', 'm6126': '006126b0', 'hof': '00606530',
        'edit': '005e1d40', 'weather': '006df250', 'fog': '005ecfa0', 'injury': '00610d40', 'awol': '005d7d50',
        'notes': '006508f0', 'm5eb6': '005eb600', 'simstats': '006a5920', 'officials': '00653810', 'm5e00': '005e00e0',
        'finance': '005e9270', 'media': '0061d240'}
STEPS = list(DONE)
# the call sites in 0043bb30 of the M2 steps
ROOTS = {'0043c3de': 'hnp', '0043c48b': 'shortlist', '0043c4c3': 'contract', '0043c4fb': 'm6126', '0043c52b': 'hof',
         '0043c5a9': 'edit', '0043c616': 'weather', '0043c64b': 'fog', '0043c683': 'injury', '0043c738': 'awol',
         '0043c7a5': 'notes', '0043c7dd': 'm5eb6', '0043c834': 'simstats', '0043c85e': 'officials',
         '0043c884': 'm5e00', '0043c8aa': 'finance', '0043c8d4': 'media'}
# ported without a per-call record of its own: _ftol, done inline by the
# weather port (its input is st(0))
INLINE = {'00a40030'}
# ported in part: the rest throws "not ported" when reached
PARTIAL = {'00425a70': 'only the path without a person is ported (the only one save 222 takes)'}


def main():
    src = open(os.path.join(ROOT, 'src', 'game', 'game-db-mgrs2.js')).read()
    ported = {m.lower() for m in re.findall(r"(?:def|ptrAppend|reallocAppend|\[)\(?0x([0-9a-fA-F]{8}), ", src)}
    m1 = open(os.path.join(ROOT, 'src', 'game', 'game-db-small-mgrs.js')).read()
    ported |= {m.lower() for m in re.findall(r"def\(0x([0-9a-fA-F]{8})", m1)}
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
    rows = [x.rstrip('\n').split('\t') for x in open(os.path.join(HERE, 'w1m2-claims.tsv')) if x[:1] not in '#a']
    out = ['# W1-M2 port ledger (leg M2: the remaining small manager loads of 0043bb30, steps of save 222).',
           '# Addresses and names only. Target: cm0304.exe 4.1.5. Rows: w1m2-claims.tsv. Written by w1m2_ledger.py.',
           '# status: todo | step-verified (ported, and every step it runs under is 0 differences from its pre to its post state:'
           ' .data, heap, allocator, files, caller stack, eax; save 222)',
           '# tier: A / B from the claims (G5); leg: M2, or +<leg> for a row of another leg (or outside the ledger) ported here',
           'address\tname\tleg\tbytes\ttier\tjs\tstatus\tnote']
    for a, name, leg, tier, _ in rows:
        js = 'inline' if a in INLINE else 'yes' if a in ported else ''
        st = runs.get(a, [])
        if js and st and all(s in DONE for s in st):
            status = 'step-verified'
            note = ('W1-M2: step %s 0 differences on save 222 + sampled per-call traces with read check (game-dbm2.test.js);'
                    ' per-function verification is background debt' % ','.join(st))
            if a in PARTIAL:
                note += '; ' + PARTIAL[a]
        elif js:
            status = 'todo'
            wait = [s for s in st if s not in DONE]
            note = ('W1-M2: ported; waits for the steps of other legs: %s' % ','.join(wait)) if wait and st else \
                'W1-M2: ported; not run in the traces made'
        else:
            status = 'todo'
            note = 'not ported yet'
        out.append('\t'.join([a, name, leg, sizes.get(a, ''), tier, js, status, note]))
    open(os.path.join(HERE, 'ledger-w1m2.tsv'), 'w').write('\n'.join(out) + '\n')
    print(sum(1 for r in out if '\tstep-verified\t' in r), 'step-verified of', len(rows))


if __name__ == '__main__':
    main()
