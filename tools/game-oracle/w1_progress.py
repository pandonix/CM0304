"""Progress of W1 (data import) by leg, from tools/game-oracle/w1-ledger.tsv.

Read-only. Rebuild the ledger first (build_w1_ledger.py) after a leg is committed.

What is counted (口径):
  - The unit is an original function the load-game 0043bb30 runs on save 222
    (1,693 functions, 336 KB of code), counted once, under the leg that runs it
    first. "Verified" = fn-verified / step-verified in a committed leg ledger.
  - W1-A (foundation) has no original function: shown as a milestone, not in
    the totals.
  - W1-B (boot image) is not measured yet: shown as "not measured" and left
    out of the totals until its functions are added with build_w1_ledger.py
    --boot; then it counts like any other leg (the total grows).
  - W1-N (acceptance) adds no function: done when the whole-load 0-diff passes.

  copy/venv-oracle/bin/python -I tools/game-oracle/w1_progress.py [--list LEG ...] [--ledger FILE]
"""
import argparse
import collections
import os

HERE = os.path.dirname(os.path.abspath(__file__))
DONE = ('fn-verified', 'step-verified', 'subsystem-verified')
ORDER = ('B', 'C', 'D', 'C/D', 'E', 'F', 'G', 'H', 'I', 'J1', 'J2', 'J3', 'J4', 'K', 'L', 'M1', 'M2')
MILESTONES = (('A', 'foundation, no original function (committed 07e2518)'),
              ('N', 'acceptance, no new function: whole-load 0-diff against loaded.state'))


def rows(path):
    with open(path) as f:
        lines = [l.rstrip('\n') for l in f if l.strip() and not l.startswith('#')]
    head = lines[0].split('\t')
    return [dict(zip(head, l.split('\t'))) for l in lines[1:]]


def pct(a, b):
    return f'{100.0 * a / b:5.1f}%' if b else '    -'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--ledger', default=os.path.join(HERE, 'w1-ledger.tsv'))
    ap.add_argument('--list', nargs='*', metavar='LEG',
                    help='print the remaining functions of these legs (no LEG: all legs)')
    a = ap.parse_args()

    led = rows(a.ledger)
    by = collections.defaultdict(lambda: collections.Counter())
    for r in led:
        c = by[r['leg']]
        b = int(r['bytes'])
        c['n'] += 1
        c['b'] += b
        c[r['status']] += 1
        if r['status'] in DONE:
            c['vn'] += 1
            c['vb'] += b
    legs = [lg for lg in ORDER if lg in by] + sorted(set(by) - set(ORDER))

    print('leg\tfuncs verified/total\tKB verified/total\t%funcs\t%KB\tclaimed\tported\tremaining')
    print(f'A\t-\t-\t-\t-\t-\t-\t{MILESTONES[0][1]}')
    if 'B' not in by:
        print('B\tnot measured\t-\t-\t-\t-\t-\tboot image: static initialisers + slot 1; outside the totals')
    for lg in legs:
        c = by[lg]
        print(f"{lg}\t{c['vn']}/{c['n']}\t{c['vb'] / 1024:.1f}/{c['b'] / 1024:.1f}\t{pct(c['vn'], c['n'])}\t"
              f"{pct(c['vb'], c['b'])}\t{c['claimed']}\t{c['ported']}\t{c['n'] - c['vn']}")
    print(f'N\t-\t-\t-\t-\t-\t-\t{MILESTONES[1][1]}')
    t = collections.Counter()
    for c in by.values():
        t.update(c)
    print(f"total\t{t['vn']}/{t['n']}\t{t['vb'] / 1024:.1f}/{t['b'] / 1024:.1f}\t{pct(t['vn'], t['n'])}\t"
          f"{pct(t['vb'], t['b'])}\t{t['claimed']}\t{t['ported']}\t{t['n'] - t['vn']}")
    if 'B' not in by:
        print('(total excludes W1-B, not measured yet)')

    if a.list is not None:
        want = set(a.list) or set(by)
        for lg in legs:
            if lg not in want:
                continue
            rest = [r for r in led if r['leg'] == lg and r['status'] not in DONE]
            print(f'\n# {lg}: {len(rest)} remaining')
            for r in sorted(rest, key=lambda r: -int(r['bytes'])):
                print(f"{r['address']}\t{r['bytes']}\t{r['status']}\t{r['name']}")


if __name__ == '__main__':
    main()
