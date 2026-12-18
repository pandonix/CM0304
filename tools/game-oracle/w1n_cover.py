"""W1-N0: credit shared functions by step coverage (G5 step-verified).

A function of the W1 ledger counts as step-verified ("covered") when every
time the original runs it during the load of save 222, that run lies inside
a load step that

  1. gives 0 differences: its key is in the baseline
     tools/game-oracle/w1s-base222.tsv (W1-S3) and the port run below says
     'ok' for it too; and
  2. runs the function as our port: in that step's port run the function's
     address was called through the runtime with our port registered for
     it (w1n_ports.js: a src/game function, not a test-side stand-in or
     splice; a test-side frame wrapper that calls the real port through
     the runtime still counts, since the real port ran).

Steps nest (GAME:load 0043bb30 > DATABASE 00749ae0 > the table steps; the
rule groups 007b0e80 > 007b0730 > the competition files). Each original run
of a function is attributed to its innermost step; that run is covered when
that step or one of the steps around it meets 1 and 2. A run outside every
step (0043bb30's own body between steps: no snapshot pair compares it) is
never covered, so a function that also runs there stays open
(`outside-steps`). --outside-ok (for comparison only, not the ledger rule)
ignores those runs when the function has at least one covered step run.

W1-N1 (--whole FILE): the whole-load check (src/test/game-load-whole.js,
its --json output) runs 0043bb30 itself as our port, from the first step
record to the loaded game. When it gives 0 differences, a run outside
every step is covered by the pseudo-step `0043bb30/whole#1`, provided the
whole run called that address as our port outside the steps
(ours_outside), not only a test-side function (test_outside: reason
`stand-in 0043bb30/whole#1`; neither: `not-called 0043bb30/whole#1`).
Steps the whole run took from snapshots (its `spliced`, a temporary
option until W1-DS) do not matter here: their functions are judged by
their own steps (step-not-0), and the code between the steps did run.
A whole run that does not give 0 leaves the outside runs open
(`whole-not-0`).

Inputs (save-derived, gitignored, copy/game-oracle/w1n/):
  calls-222.json  per-step function entries of the original (w1n_calls.py, Unicorn)
  ports-222.json  per-step ports the JS runs (w1n_ports.js, w1s_steps.js's runner
                  on a clean export of the committed src/)
Output (committed; addresses and step keys only): tools/game-oracle/w1n-cover.tsv
  address  steps (innermost, call/callee#passes)  credited_by  verdict  reason
  verdict: covered | open; reason (open): outside-steps, step-not-0 <key>,
  stand-in <key>, not-called <key> (an ok step whose port does not reach it
  through the runtime: inlined, or only below a test-side callee).

  whole-222.json  (optional, --whole) the whole-load check's result (W1-N1)

  copy/venv-oracle/bin/python -I tools/game-oracle/w1n_cover.py [--baseline F] [--ports F] [--out F] [--whole F]
build_w1_ledger.py reads the output (covered -> step-verified, "covered (W1-N0)").
"""
import argparse
import collections
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
DATA = os.path.join(ROOT, 'copy', 'game-oracle', 'w1n')
OUT = os.path.join(HERE, 'w1n-cover.tsv')
BASELINE = os.path.join(HERE, 'w1s-base222.tsv')


def read_baseline(p):
    out = set()
    for line in open(p):
        if line.startswith('#') or line.startswith('key\t') or not line.strip():
            continue
        out.add(line.split('\t')[0].strip())
    return out


def squash(keys):
    """call/callee#1;call/callee#2;... -> call/callee#1-2 (sorted)."""
    by = collections.defaultdict(set)
    for k in keys:
        b, p = k.rsplit('#', 1)
        by[b].add(int(p))
    out = []
    for b in sorted(by):
        ps = sorted(by[b])
        runs, s = [], ps[0]
        for x, y in zip(ps, ps[1:] + [None]):
            if y != x + 1:
                runs.append(f'{s}' if s == x else f'{s}-{x}')
                s = y
        out.append(f"{b}#{','.join(runs)}")
    return ';'.join(out)


WHOLE_KEY = '0043bb30/whole#1'


def cover(calls, ports, base, outside_ok=False, whole=None):
    """{address: (innermost keys, credited_by keys, verdict, reasons)}"""
    recs = {r['n']: r for r in calls['records']}
    pre = {n: r for n, r in recs.items() if r['kind'] == 'pre'}
    port = {r['key']: r for r in ports['rows']}
    # the two runs must name the same steps
    miss = sorted({r['key'] for r in pre.values()} ^ set(port))
    if miss:
        raise SystemExit(f'step keys differ between the original and the port run: {miss[:8]}')
    ok = {k for k, r in port.items() if r['status'] == 'ok' and k in base}
    ours = {k: set(int(a, 16) for a in r['ours']) for k, r in port.items()}
    test = {k: set(int(a, 16) for a in r['test']) for k, r in port.items()}

    w_ours = {int(a, 16) for a in (whole or {}).get('ours_outside', [])}
    w_test = {int(a, 16) for a in (whole or {}).get('test_outside', [])}

    def chain(n):
        while n != -1:
            yield pre[n]['key']
            n = pre[n]['parent']

    runs = collections.defaultdict(set)          # address -> innermost record numbers (or -1)
    for n, fs in calls['per_step'].items():
        for a in fs:
            runs[int(a, 16)].add(int(n))
    res = {}
    for ad, ns in runs.items():
        inner, by, why = set(), set(), collections.OrderedDict()
        for n in sorted(ns):
            if n == -1:
                if whole is not None:
                    if whole.get('status') != 'ok' or whole.get('diffs') != 0:
                        why.setdefault('whole-not-0', WHOLE_KEY)
                    elif ad in w_ours:
                        by.add(WHOLE_KEY)
                    elif ad in w_test:
                        why.setdefault('stand-in', WHOLE_KEY)
                    else:
                        why.setdefault('not-called', WHOLE_KEY)
                elif not outside_ok:
                    why.setdefault('outside-steps', '')
                continue
            inner.add(pre[n]['key'])
            got = None
            first_bad = None                     # the innermost step's reason
            for k in chain(n):
                if k not in ok:
                    if first_bad is None:
                        first_bad = ('step-not-0', k)
                    continue
                if ad in test[k] and ad not in ours[k]:
                    if first_bad is None:
                        first_bad = ('stand-in', k)
                    continue
                if ad not in ours[k]:
                    if first_bad is None:
                        first_bad = ('not-called', k)
                    continue
                got = k
                break
            if got:
                by.add(got)
            else:
                why.setdefault(first_bad[0], first_bad[1])
        verdict = 'open' if why or not by else 'covered'
        res[ad] = (inner, by, verdict, why)
    return res, ok


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--calls', default=os.path.join(DATA, 'calls-222.json'))
    ap.add_argument('--ports', default=os.path.join(DATA, 'ports-222.json'))
    ap.add_argument('--baseline', default=BASELINE)
    ap.add_argument('--out', default=OUT)
    ap.add_argument('--outside-ok', action='store_true', help='comparison only: ignore runs outside every step')
    ap.add_argument('--whole', help='W1-N1: the whole-load result (game-load-whole.js --json) crediting runs outside the steps')
    a = ap.parse_args()
    calls = json.load(open(a.calls))
    ports = json.load(open(a.ports))
    base = read_baseline(a.baseline)
    port_keys = {r['key'] for r in ports['rows']}
    port_ok = {r['key'] for r in ports['rows'] if r['status'] == 'ok'}
    whole = json.load(open(a.whole)) if a.whole else None
    res, ok = cover(calls, ports, base, a.outside_ok, whole)
    with open(a.out, 'w') as f:
        f.write('# W1-N0: functions the load-game runs on save 222, credited by step coverage (w1n_cover.py).\n'
                '# steps: the innermost load steps the original runs the function in (call/callee#passes);\n'
                '# credited_by: the 0-difference steps (w1s-base222.tsv) whose port run calls it as our port.\n'
                '# verdict covered: every run is inside such a step; open: reason says which step fails why.\n'
                '# Addresses and step keys only. Generated; do not edit by hand.\n'
                'address\tsteps\tcredited_by\tverdict\treason\n')
        for ad in sorted(res):
            inner, by, v, why = res[ad]
            reason = '; '.join((f'{c} {k}' if k else c) for c, k in why.items())
            f.write(f'{ad:08x}\t{squash(inner)}\t{squash(by)}\t{v}\t{reason}\n')
    n = collections.Counter(v for _, _, v, _ in res.values())
    print(f'{len(res)} functions: {dict(n)} -> {os.path.relpath(a.out, ROOT)}')
    print(f'steps: {len(port_keys)}; ok in the port run {len(port_ok)}; in the baseline {len(base)}; '
          f'both {len(ok)}')
    if whole is not None:
        print(f"whole load: {whole.get('status')}, {whole.get('diffs')} differences; spliced (temporary): "
              f"{', '.join(whole.get('spliced', [])) or 'none'}")
    if port_ok - base:
        print('ok in the port run, not in the baseline:', squash(port_ok - base))
    if base - port_ok:
        print('in the baseline, not ok in the port run:', squash(base - port_ok))


if __name__ == '__main__':
    sys.exit(main())
