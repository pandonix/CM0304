"""Progress of the match port against the plan's goal, by batch.

Reads only: the 4.1.5 engine closure, the port ledger, the 4a batch list and
the merged real-match coverage (copy/trace/merged/coverage.tsv). Prints, per
plan batch, how many engine functions / bytes exist, how many are verified
(fn-verified or subsystem-verified), and the same restricted to functions the
traced real matches executed. Addresses and counts only.

    copy/venv-oracle/bin/python -I tools/match-oracle/progress.py [--coverage FILE]
"""
import argparse
import collections
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)

import trace_match  # noqa: E402  (batch assignment lives there)

DONE = ('fn-verified', 'subsystem-verified')
ORDER = ('M2-rest', 'M3', '4a', 'shared', '4b', '4c', '4d', '4f', 'M5')


def rows(path):
    with open(path) as f:
        lines = [l for l in f if not l.startswith('#')]
    head = lines[0].rstrip('\n').split('\t')
    return [dict(zip(head, l.rstrip('\n').split('\t'))) for l in lines[1:] if l.strip()]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--coverage', default=os.path.join(ROOT, 'copy', 'trace', 'merged', 'coverage.tsv'))
    a = ap.parse_args()

    trace_match.oracle_lib.set_target('4.1.5')
    cl = trace_match.closure('4.1.5')
    eng = {f: r for f, r in cl.items() if r['class'] == 'engine'}
    status = {int(r['address'], 16): r['status'] for r in rows(os.path.join(HERE, 'port-ledger.tsv'))}
    cov = {}
    start_only = set()
    if os.path.exists(a.coverage):
        for r in rows(a.coverage):
            f, c, s = int(r['address'], 16), int(r['calls'] or 0), int(r.get('start_calls') or 0)
            cov[f] = c
            if s and s == c:
                start_only.add(f)
    batch = trace_match.assign_batches('4.1.5', cl, start_only)
    in4a = {int(r['address'], 16) for r in rows(os.path.join(HERE, 'batch-4a.tsv'))}
    for f in eng:
        # trace_match files helpers shared by several of 4b-4f under 4a; keep the
        # P2 scope (batch-4a.tsv) apart from them so 4a's remaining work is exact
        if f in in4a:
            batch[f] = '4a'
        elif batch.get(f) == '4a' and status.get(f) not in DONE:
            batch[f] = 'shared'

    t = collections.defaultdict(lambda: [0] * 8)   # n, b, done n, done b, run n, run b, run done n, run done b
    for f, r in eng.items():
        b, n = batch.get(f, 'M5'), int(r['bytes'] or 0)
        d = status.get(f) in DONE
        ran = cov.get(f, 0) > 0
        if d and b not in ORDER:
            b = 'M5'
        for k in (b, 'total'):
            x = t[k]
            x[0] += 1; x[1] += n
            if d: x[2] += 1; x[3] += n
            if ran:
                x[4] += 1; x[5] += n
                if d: x[6] += 1; x[7] += n
    pct = lambda p, q: f'{100 * p / q:5.1f}%' if q else '   - '
    print('batch    | engine fns   KB | verified fns   KB    KB% | real-run fns   KB | verified   KB%')
    for k in ORDER + ('total',):
        x = t[k]
        if not x[0]:
            continue
        print(f'{k:8} | {x[0]:7} {x[1]/1024:6.0f} | {x[2]:12} {x[3]/1024:4.0f} {pct(x[3], x[1])} |'
              f' {x[4]:12} {x[5]/1024:4.0f} | {x[6]:8} {pct(x[7], x[5])}')
    ok = sum(c for f, c in cov.items() if f in eng and status.get(f) in DONE)
    tot = sum(c for f, c in cov.items() if f in eng)
    if tot:
        print(f'calls in traced real matches landing on verified functions: {pct(ok, tot).strip()} of {tot:,}')
    print('ledger status counts:', dict(collections.Counter(status.values())))


if __name__ == '__main__':
    main()
