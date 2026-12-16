"""Build the W1 (data import) ledger tools/game-oracle/w1-ledger.tsv.

Scope: every original function the load-game 0043bb30 executes on save 222
(copy/game-oracle/heapmap/load-calls.tsv, StepCounter attribution; 1,693
functions). Each function belongs to the leg that runs it first, in load order
(w1a_legs.py; docs/game-heap.md 6.2.1); J and M are split into the sub-legs
J1-J4 and M1-M2 of the plan.

Status, highest wins:
  1. a leg's own ledger tools/game-oracle/ledger-w1*.tsv (committed after the
     coordinator verified the leg): any row with an `address` (or first-column
     hex address) and a `status` column;
  2. a claims table tools/game-oracle/w1*-claims.tsv (leg running): `claimed`,
     and the claims' leg overrides the computed one (C/D split by address);
  3. otherwise `todo`.

Not in this ledger (see w1_progress.py for how they are reported):
  W1-A foundation (no original function; JS heap, allocator, comparator);
  W1-B boot image (static initialisers and slot 1 of each process; not measured
  yet: add them with --boot FILE, a TSV of entry/name/bytes, once measured);
  W1-N acceptance (no new function).

Addresses, names and sizes only. Re-run after each leg is committed:

  copy/venv-oracle/bin/python -I tools/game-oracle/build_w1_ledger.py [--boot FILE]
"""
import argparse
import collections
import glob
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
HM = os.path.join(ROOT, 'copy', 'game-oracle', 'heapmap')
OUT = os.path.join(HERE, 'w1-ledger.tsv')
sys.path.insert(0, HERE)

import w1a_legs  # noqa: E402  (leg roots and load order live there)

# Sub-legs (plan / docs/game-heap.md 6.2.1). Keyed by the callee of the first-use step.
SUB = {0x007aff50: 'J1',
       0x007b0e80: 'J2', 0x007b0730: 'J2', 0x007d5000: 'J2', 0x007a6990: 'J2',
       0x007d0dd0: 'J3',
       0x007aa150: 'J4', 0x007f9e00: 'J4',
       0x0064f630: 'M1', 0x006bf870: 'M1', 0x00674d30: 'M1', 0x0066d250: 'M1'}
DONE = ('fn-verified', 'step-verified', 'subsystem-verified')
RANK = {'todo': 0, 'claimed': 1, 'ported': 2, 'fn-verified': 3, 'step-verified': 3, 'subsystem-verified': 3}


def tsv(path):
    with open(path) as f:
        lines = [l.rstrip('\n') for l in f if l.strip() and not l.startswith('#')]
    head = lines[0].split('\t')
    return [dict(zip(head, l.split('\t'))) for l in lines[1:]]


def addr(row):
    a = row.get('address') or row.get('entry') or next(iter(row.values()))
    return int(a, 16)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--boot', help='TSV (entry, name, bytes) of W1-B boot functions, once measured')
    ap.add_argument('--out', default=OUT)
    a = ap.parse_args()

    callee = {}
    for line in open(os.path.join(HM, 'steps.tsv')):
        f = line.rstrip('\n').split('\t')
        if f[0] != 'func':
            callee[(int(f[0], 16), int(f[1], 16))] = int(f[2], 16)
    leg_of = {c: lg for lg, cs in w1a_legs.LEGS.items() for c in cs}

    def leg(lab):
        if lab == 'GAME:load':
            return 'C/D'
        f, rest = lab.split('@', 1)
        c = callee.get((int(f, 16), int(rest.split(':')[0], 16)))
        lg = leg_of.get(c, 'M')
        if lg in ('J', 'M'):
            lg = SUB.get(c, 'M2' if lg == 'M' else 'J?')
        return lg

    led = {}
    for e, n, b, _c, roots in [x.rstrip('\n').split('\t') for x in open(os.path.join(HM, 'load-calls.tsv'))][1:]:
        labs = sorted((kv.rsplit('=', 1)[0] for kv in roots.split(';')), key=w1a_legs.key)
        led[int(e, 16)] = {'name': n, 'bytes': int(b), 'leg': leg(labs[0]), 'status': 'todo', 'source': 'load'}
    if a.boot:
        for r in tsv(a.boot):
            ad = addr(r)
            if ad not in led:   # a function the load already runs stays in its load leg
                led[ad] = {'name': r.get('name', ''), 'bytes': int(r.get('bytes', 0)), 'leg': 'B',
                           'status': 'todo', 'source': 'boot'}

    notes = collections.Counter()
    outside = collections.defaultdict(list)
    for p in sorted(glob.glob(os.path.join(HERE, 'w1*-claims.tsv'))):
        for r in tsv(p):
            ad = addr(r)
            if ad not in led:
                notes[f'{os.path.basename(p)}: claimed function not in load set'] += 1
                continue
            if r.get('leg'):
                led[ad]['leg'] = r['leg']
            if RANK[led[ad]['status']] < RANK['claimed']:
                led[ad]['status'] = 'claimed'
    for p in sorted(glob.glob(os.path.join(HERE, 'ledger-w1*.tsv'))):
        for r in tsv(p):
            st = r.get('status', '').strip()
            ad = addr(r)
            if ad not in led:   # e.g. start-up only: W1-B's scope once it is measured (--boot)
                outside[os.path.basename(p)].append(f'{ad:08x}')
                continue
            if st not in RANK:
                notes[f'{os.path.basename(p)}: unknown status {st!r}'] += 1
                continue
            if RANK[st] > RANK[led[ad]['status']] or st in DONE:
                led[ad]['status'] = st

    with open(a.out, 'w') as f:
        f.write('# W1 ledger (data import): functions the load-game 0043bb30 runs on save 222, each under the leg\n'
                '# that runs it first (docs/game-heap.md 6.2.1). Addresses, names and sizes only.\n'
                '# Generated by tools/game-oracle/build_w1_ledger.py; do not edit by hand.\n'
                '# status: todo | claimed (leg running) | ported | fn-verified / step-verified (leg verified, committed)\n'
                'address\tname\tbytes\tleg\tstatus\tsource\n')
        for ad in sorted(led):
            r = led[ad]
            f.write(f"{ad:08x}\t{r['name']}\t{r['bytes']}\t{r['leg']}\t{r['status']}\t{r['source']}\n")
    print(f'{len(led)} functions -> {os.path.relpath(a.out, ROOT)}')
    for k, v in outside.items():
        print(f'note: {k}: {len(v)} outside the load set, not counted (start-up only; W1-B --boot): {" ".join(v)}')
    for k, v in notes.items():
        print(f'warning: {k}: {v}')
    return 1 if notes else 0


if __name__ == '__main__':
    sys.exit(main())
