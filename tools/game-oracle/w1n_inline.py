"""W1-N2: the open W1 rows, judged one run at a time (inlined / not run / gap).

w1n_cover.py credits a function only when every run of it on save 222 is in
a 0-difference step (or the 0-difference whole load) AND our port of it was
called there through the runtime. Most rows still open fail the second
half: our ports do the function's work in JS (a direct call of the JS
function, or the effect written out) instead of calling it through the
runtime. W1-N2 records, for each such row, which verified ports do that
work, in tools/game-oracle/w1n-inline.tsv (written by hand from --draft,
checked by --check), and build_w1_ledger.py credits class `inlined` rows
whose callers are all verified.

For every run of a target (w1n_inline_calls.py: target, direct caller,
innermost step) this repeats w1n_cover.py's test for that one run:
  covered      - some step around it is 0 and called the target as our port
                 (or, outside every step, the 0-difference whole load did);
  inline       - not covered, and the port run did not call the target
                 through the runtime there (not-called): the caller's port
                 did the work;
  port-not-0   - not covered, the target's port was called but the step is
                 not 0 (step-not-0 / whole-not-0);
  stand-in     - only a test-side function was called for it.
The callers of the uncovered runs are resolved to the nearest ledger-verified
ancestors: a caller that is verified stands; a caller that is itself open is
replaced by the callers of all its runs (stricter than needed: more ports
must be verified), recursively. A caller the ledger does not know
(a Ghidra split of a function body, e.g. 006dcc19 inside 006dcc10) is
folded into the function that ends where it starts; otherwise it is left
as unresolved, which blocks class inlined.

Draft class: inlined when every uncovered run is `inline` and every
ancestor resolves; port-not-0 / stand-in otherwise (class gap). The class
not-run is for rows save 222 does not execute at all (none today: every
ledger row comes from save 222's load).

Inputs (save-derived, gitignored, copy/game-oracle/w1n/):
  inline-calls-222.json  w1n_inline_calls.py (Unicorn)
  calls-222.json         w1n_calls.py (step records)
  ports-222-n2.json      w1n_ports.js on a clean export of HEAD plus W1-N2's
                         src/test/game-db-standins.js (009740b0 as our port)
  whole-222-n2.json      game-load-whole.js --json on the same copy (splice
                         0043c385/007b0e80#1, as the committed whole-222.json)
These must give the committed w1n-cover.tsv's verdicts (checked; a drift is
reported as a warning).

  copy/venv-oracle/bin/python -I tools/game-oracle/w1n_inline.py --draft
  copy/venv-oracle/bin/python -I tools/game-oracle/w1n_inline.py --check [--table F] [--ledger F]
"""
import argparse
import collections
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
DATA = os.path.join(ROOT, 'copy', 'game-oracle', 'w1n')
TABLE = os.path.join(HERE, 'w1n-inline.tsv')
sys.path.insert(0, HERE)

import w1n_cover   # noqa: E402

DONE = ('fn-verified', 'b-verified', 'step-verified', 'subsystem-verified')
CLASSES = ('inlined', 'not-run', 'gap')
COLUMNS = ('address', 'class', 'callers', 'js', 'note')


def tsv(path):
    with open(path) as f:
        lines = [l.rstrip('\n') for l in f if l.strip() and not l.startswith('#')]
    head = lines[0].split('\t')
    return [dict(zip(head, l.split('\t'))) for l in lines[1:]]


def load_table(path=TABLE):
    """{address: {class, callers: [int], js, note}} from w1n-inline.tsv (empty when absent)."""
    if not os.path.exists(path):
        return {}
    out = {}
    for r in tsv(path):
        out[int(r['address'], 16)] = {'class': r['class'],
                                      'callers': [int(x, 16) for x in r['callers'].split(',') if x.strip()],
                                      'js': r.get('js', ''), 'note': r.get('note', '')}
    return out


def verified(r):
    """A ledger row verified by a source other than this rule (no chains of
    inlined rows: a caller credited only as inlined does not count)."""
    return r['status'] in DONE and 'W1-N2' not in r.get('source', '')


def ledger(path):
    return {int(r['address'], 16): r for r in tsv(path)}


def functions():
    p = os.path.join(ROOT, 'copy', 're', 'cm0304-4.1.5-chs', 'export', 'functions.tsv')
    out = {}
    for r in tsv(p):
        out[int(r['entry'], 16)] = int(r['bytes'])
    return out


class Runs:
    """The per-run test of w1n_cover.py, one run at a time."""

    def __init__(self, ic, calls, ports, base, whole):
        recs = {r['n']: r for r in calls['records']}
        self.pre = {n: r for n, r in recs.items() if r['kind'] == 'pre'}
        self.n_of = {r['key']: n for n, r in self.pre.items()}
        port = {r['key']: r for r in ports['rows']}
        self.ok = {k for k, r in port.items() if r['status'] == 'ok' and k in base}
        self.ours = {k: set(int(a, 16) for a in r['ours']) for k, r in port.items()}
        self.test = {k: set(int(a, 16) for a in r['test']) for k, r in port.items()}
        self.w_ok = whole is not None and whole.get('status') == 'ok' and whole.get('diffs') == 0
        self.w_ours = {int(a, 16) for a in (whole or {}).get('ours_outside', [])}
        self.w_test = {int(a, 16) for a in (whole or {}).get('test_outside', [])}
        self.runs = []                                   # (target, caller, step, n)
        for r in ic['runs']:
            c = int(r['caller'], 16) if r['caller'] != '-' else None
            self.runs.append((int(r['target'], 16), c, r['step'], r['n']))
        self.at = collections.defaultdict(set)           # (target, step) -> direct callers
        for t, c, s, _n in self.runs:
            self.at[(t, s)].add(c)

    def verdict(self, t, s):
        if s == '-':
            if not self.w_ok:
                return 'port-not-0' if t in self.w_ours else 'inline'
            if t in self.w_ours:
                return 'covered'
            return 'stand-in' if t in self.w_test else 'inline'
        k, first = self.n_of[s], None
        while k != -1:
            key = self.pre[k]['key']
            if key not in self.ok:
                first = first or ('port-not-0' if t in self.ours[key] else 'inline')
            elif t in self.test[key] and t not in self.ours[key]:
                first = first or 'stand-in'
            elif t not in self.ours[key]:
                first = first or 'inline'
            else:
                return 'covered'
            k = self.pre[k]['parent']
        return first


def analyse(led, ic, calls, ports, base, whole):
    """{target: {verdicts, steps, ancestors, unresolved, direct}} for every recorded target.

    The callers of a target's uncovered runs are resolved, step by step, to
    the nearest ledger-verified ancestors: a verified caller stands; a caller
    whose own run in that step is covered (its port called in a 0 step)
    needs nothing more; a caller that is a recorded target (an open row) is
    replaced by its own direct callers in the same step, recursively; any
    other caller is unresolved (blocks class inlined)."""
    fn = functions()
    end_at = {e + b: e for e, b in fn.items()}
    R = Runs(ic, calls, ports, base, whole)
    targets = {t for t, _c, _s, _n in R.runs}

    def fold(c):
        if c is None or c in led:
            return c
        p = end_at.get(c)
        return p if p in led else c

    def resolve(c, s, seen):
        c = fold(c)
        if c in led and verified(led[c]):
            return {c}, set()
        if c in targets and R.verdict(c, s) == 'covered':
            return set(), set()
        if c in targets and (c, s) not in seen:
            seen = seen | {(c, s)}
            a, u = set(), set()
            for cc in R.at[(c, s)]:
                x, y = resolve(cc, s, seen)
                a |= x
                u |= y
            return a, u
        return set(), {c}

    res = {}
    for t in sorted(targets):
        d = {'verdicts': collections.Counter(), 'steps': collections.defaultdict(set),
             'ancestors': set(), 'unresolved': set(), 'direct': set()}
        for tt, c, s, n in R.runs:
            if tt != t:
                continue
            v = R.verdict(t, s)
            d['verdicts'][v] += n
            d['steps'][v].add(s)
            if v == 'covered':
                continue
            d['direct'].add(fold(c))
            a, u = resolve(c, s, {(t, s)})
            d['ancestors'] |= a
            d['unresolved'] |= u
        res[t] = d
    return res


def draft_class(d):
    v = set(d['verdicts']) - {'covered'}
    if v == {'inline'} and not d['unresolved'] and d['ancestors']:
        return 'inlined'
    return 'gap'


def inputs(a):
    ic = json.load(open(a.calls_inline))
    calls = json.load(open(a.calls))
    ports = json.load(open(a.ports))
    base = w1n_cover.read_baseline(a.baseline)
    whole = json.load(open(a.whole))
    return ic, calls, ports, base, whole


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--calls-inline', default=os.path.join(DATA, 'inline-calls-222.json'))
    ap.add_argument('--calls', default=os.path.join(DATA, 'calls-222.json'))
    ap.add_argument('--ports', default=os.path.join(DATA, 'ports-222-n2.json'))
    ap.add_argument('--whole', default=os.path.join(DATA, 'whole-222-n2.json'))
    ap.add_argument('--baseline', default=w1n_cover.BASELINE)
    ap.add_argument('--ledger', default=os.path.join(HERE, 'w1-ledger.tsv'))
    ap.add_argument('--table', default=TABLE)
    ap.add_argument('--draft', action='store_true', help='print a draft table (callers computed; js and note blank)')
    ap.add_argument('--check', action='store_true', help='check the table against the runs and the ledger')
    a = ap.parse_args()
    led = ledger(a.ledger)
    ic, calls, ports, base, whole = inputs(a)
    # the inputs must give the committed coverage verdicts
    cres, _ok = w1n_cover.cover(calls, ports, base, False, whole)
    committed = {int(r['address'], 16): r['verdict'] for r in tsv(os.path.join(HERE, 'w1n-cover.tsv'))}
    drift = sorted(ad for ad, (_i, _b, v, _w) in cres.items() if committed.get(ad) != v)
    if drift:
        print(f'warning: the inputs do not give the committed w1n-cover.tsv for {len(drift)} rows: '
              + ' '.join(f'{x:08x}' for x in drift[:10]))
    res = analyse(led, ic, calls, ports, base, whole)
    if a.draft:
        print('\t'.join(COLUMNS) + '\tverdicts\tdirect\tunresolved')
        for t, d in res.items():
            vs = ','.join(f'{k}={v}' for k, v in sorted(d['verdicts'].items()))
            print(f"{t:08x}\t{draft_class(d)}\t{','.join(f'{x:08x}' for x in sorted(d['ancestors']))}\t\t\t{vs}\t"
                  f"{','.join(f'{x:08x}' if x is not None else '-' for x in sorted(d['direct'], key=lambda x: x or 0))}\t"
                  f"{','.join(f'{x:08x}' if x is not None else '-' for x in sorted(d['unresolved'], key=lambda x: x or 0))}")
        return 0
    if a.check:
        tab = load_table(a.table)
        bad = []
        open_rows = {ad for ad, r in led.items() if not verified(r)}
        for ad in sorted(open_rows - set(tab)):
            # a row the table names as inlined is verified by it; others must still be listed
            bad.append(f'{ad:08x}: open in the ledger, not in the table')
        for ad, r in sorted(tab.items()):
            if r['class'] not in CLASSES:
                bad.append(f'{ad:08x}: unknown class {r["class"]}')
                continue
            if ad not in led:
                bad.append(f'{ad:08x}: not a ledger row')
                continue
            d = res.get(ad)
            if r['class'] == 'not-run':
                if d is not None:
                    bad.append(f'{ad:08x}: not-run, but save 222 runs it')
                continue
            if d is None:
                bad.append(f'{ad:08x}: no recorded run (w1n_inline_calls.py targets)')
                continue
            if r['class'] == 'inlined':
                if draft_class(d) != 'inlined':
                    bad.append(f'{ad:08x}: inlined, but the runs say {dict(d["verdicts"])}, unresolved '
                               f'{sorted(d["unresolved"], key=lambda x: x or 0)}')
                # the listed callers must include every ancestor the runs give;
                # more may be listed (a thunk port that does the work: 00429b40,
                # 00428120, 00992c40, 00981660 jump to the target, so the runs
                # name the thunk's caller), each of them verified too
                miss = d['ancestors'] - set(r['callers'])
                if miss:
                    bad.append(f'{ad:08x}: callers lack {",".join(f"{x:08x}" for x in sorted(miss))} (runs: '
                               f'{",".join(f"{x:08x}" for x in sorted(d["ancestors"]))})')
                for c in r['callers']:
                    if c not in led or not verified(led[c]):
                        bad.append(f'{ad:08x}: caller {c:08x} not verified in the ledger')
                if not r['js']:
                    bad.append(f'{ad:08x}: no JS location')
            for loc in filter(None, (x.strip() for x in r['js'].split(','))):
                f, _, ln = loc.partition(':')
                p = os.path.join(ROOT, f)
                if not os.path.exists(p):
                    bad.append(f'{ad:08x}: {f} missing')
                elif ln and int(ln.split('-')[0]) > sum(1 for _ in open(p)):
                    bad.append(f'{ad:08x}: {loc} past the end of the file')
        n = collections.Counter(r['class'] for r in tab.values())
        print(f'{len(tab)} rows: {dict(n)}; {len(bad)} problems')
        for b in bad:
            print('  ' + b)
        return 1 if bad else 0
    ap.print_help()
    return 0


if __name__ == '__main__':
    sys.exit(main())
