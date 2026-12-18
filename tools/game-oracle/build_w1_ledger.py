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
  Then (W1-N0) step coverage: a row below step-verified that
  tools/game-oracle/w1n-cover.tsv marks `covered` becomes step-verified,
  source "covered (W1-N0)" (w1n_cover.py; never replaces fn-verified).
  Then (W1-N2, a separate rule) inlined rows: tools/game-oracle/w1n-inline.tsv
  (w1n_inline.py) names, for each row still open, its class:
    inlined - every run on save 222 that coverage does not credit is done in
              JS by the ports listed as `callers` (the nearest verified
              callers in the original; a thunk port that jumps to the row
              may be listed too), the JS lines in `js`;
    not-run - save 222 does not run it (needs other saves);
    gap     - not ported, or run only in a non-0 step or through a
              test-side stand-in.
  An `inlined` row below step-verified becomes step-verified, source
  "inlined in <callers> (W1-N2)", only when every listed caller is a row of
  this ledger whose status is already verified by the sources above (a leg
  ledger or W1-N0 coverage; never by this rule, so no chains of inlined
  rows). A caller that is not a ledger row or not verified leaves the row
  open and is reported as a warning. fn-verified (any verified status) is
  never replaced. The column open_reason says why a row is still open: the
  table's class and note when it has the row, else W1-N0's reason.

Tier (decision G5, W1-T): the `tier` column (A / B) of the claims table, or of
the leg ledger; blank when the leg has none ("untiered": treated as V-A).

b-verified (G5, V-B; W1-T) is decided here, for a step-verified row of tier B:
  1. step-verified in the leg's ledger;
  2. the read check: the function is a traced call of a trace that has a read
     record (copy/game-oracle/w1*/<trace>.json + <trace>.reads.json), when the
     leg records read checks at all (a leg directory with no read record:
     not required, noted);
  3. sampled mutation: tools/game-oracle/w1t-mutants.tsv has the function's
     sample and every row of it is concluded (killed / equivalent /
     unreachable / none);
  4. hook: other real saves (stream W1-S) - multi_save() below; returns None
     (not required yet) until W1-S records its results.
The column b_check says what a row still lacks ("ok" when all hold); rows
of tier A or untiered that meet every condition read "ok (tier X)" and stay
step-verified.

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
import json
import os
import re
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
DONE = ('fn-verified', 'b-verified', 'step-verified', 'subsystem-verified')
RANK = {'todo': 0, 'claimed': 1, 'ported': 2, 'fn-verified': 3, 'b-verified': 3, 'step-verified': 3, 'subsystem-verified': 3}
ORACLE = os.path.join(ROOT, 'copy', 'game-oracle')
CONCLUDED = ('killed', 'equivalent', 'unreachable', 'none')


def read_checked():
    """(functions run as a traced call of a trace with a read record, leg
    directories that have read records)."""
    ok, legs = set(), set()
    for rp in glob.glob(os.path.join(ORACLE, 'w1*', '*.reads.json')):
        legs.add(os.path.basename(os.path.dirname(rp)))
        j = rp[:-len('.reads.json')] + '.json'
        if not os.path.exists(j):
            continue
        try:
            d = json.load(open(j))
        except ValueError:
            continue
        for k in ('kept', 'calls'):
            if isinstance(d.get(k), dict):
                ok |= {int(a, 16) for a in d[k] if re.fullmatch(r'[0-9a-fA-F]{6,8}', a)}
    return ok, legs


def sampled():
    """{address: [verdicts]} from tools/game-oracle/w1t-mutants.tsv."""
    p = os.path.join(HERE, 'w1t-mutants.tsv')
    out = collections.defaultdict(list)
    if os.path.exists(p):
        for r in tsv(p):
            try:
                out[int(r['function'], 16)].append(r['verdict'])
            except (KeyError, ValueError):
                pass
    return out


def cover_rows(path=None):
    """{address: verdict} from tools/game-oracle/w1n-cover.tsv (W1-N0); empty
    when the file is absent."""
    p = path or os.path.join(HERE, 'w1n-cover.tsv')
    if not os.path.exists(p):
        return {}
    return {int(r['address'], 16): r['verdict'] for r in tsv(p)}


def inline_rows(path=None):
    """{address: {class, callers, note}} from tools/game-oracle/w1n-inline.tsv
    (W1-N2); empty when the file is absent."""
    p = path or os.path.join(HERE, 'w1n-inline.tsv')
    if not os.path.exists(p):
        return {}
    return {int(r['address'], 16): {'class': r['class'].strip(),
                                    'callers': [int(x, 16) for x in r['callers'].split(',') if x.strip()],
                                    'note': r.get('note', '').strip()}
            for r in tsv(p)}


def cover_reasons(path=None):
    p = path or os.path.join(HERE, 'w1n-cover.tsv')
    if not os.path.exists(p):
        return {}
    return {int(r['address'], 16): r.get('reason', '') for r in tsv(p)}


def multi_save(ad):
    """Hook for G5 condition 1 beyond save 222 (stream W1-S): True / False once
    W1-S writes its results; None (not required yet) until then."""
    return None


def leg_dir(leg):
    lg = leg.lstrip('+').lower()
    return {'c/d': 'w1d'}.get(lg, 'w1' + lg)


def b_check(ad, r, reads, read_legs, muts):
    miss = []
    if r['status'] not in ('step-verified', 'b-verified'):
        miss.append('not step-verified')
    if leg_dir(r['leg']) in read_legs:
        if ad not in reads:
            miss.append('no read check')
    v = muts.get(ad)
    if not v:
        miss.append('no mutant sample')
    else:
        o = sum(1 for x in v if x not in CONCLUDED)
        if o:
            miss.append(f'{o}/{len(v)} sampled mutants open')
    ms = multi_save(ad)
    if ms is False:
        miss.append('other saves differ')
    return miss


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
    ap.add_argument('--cover', help='step coverage TSV (default tools/game-oracle/w1n-cover.tsv; W1-N0)')
    ap.add_argument('--inline', help='inlined-rows TSV (default tools/game-oracle/w1n-inline.tsv; W1-N2)')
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
    notes_cov = collections.Counter()
    outside = collections.defaultdict(list)
    for p in sorted(glob.glob(os.path.join(HERE, 'w1*-claims.tsv'))):
        for r in tsv(p):
            ad = addr(r)
            if ad not in led:
                notes[f'{os.path.basename(p)}: claimed function not in load set'] += 1
                continue
            if r.get('leg'):
                led[ad]['leg'] = r['leg']
            if r.get('tier', '').strip() in ('A', 'B'):
                led[ad]['tier'] = r['tier'].strip()
            if RANK[led[ad]['status']] < RANK['claimed']:
                led[ad]['status'] = 'claimed'
    for p in sorted(glob.glob(os.path.join(HERE, 'ledger-w1*.tsv'))):
        for r in tsv(p):
            st = r.get('status', '').strip()
            ad = addr(r)
            if ad not in led:   # e.g. start-up only: W1-B's scope once it is measured (--boot)
                outside[os.path.basename(p)].append(f'{ad:08x}')
                continue
            if r.get('tier', '').strip() in ('A', 'B') and not led[ad].get('tier'):
                led[ad]['tier'] = r['tier'].strip()
            if st not in RANK:
                notes[f'{os.path.basename(p)}: unknown status {st!r}'] += 1
                continue
            # a leg's step-verified never replaces fn-verified (the stronger record)
            if RANK[st] > RANK[led[ad]['status']] or (st in DONE and led[ad]['status'] != 'fn-verified'):
                led[ad]['status'] = st

    # W1-N0 (designated change): step coverage as one more source. A row that
    # tools/game-oracle/w1n-cover.tsv (w1n_cover.py) marks `covered` - every
    # run of it on save 222 lies inside a 0-difference step of
    # w1s-base222.tsv whose port run calls it as our port - becomes
    # step-verified, source "covered (W1-N0)". Only rows below
    # step-verified move: fn-verified (and any other verified status a leg
    # recorded) is never replaced.
    for ad, v in cover_rows(a.cover).items():
        if ad in led and v == 'covered' and RANK[led[ad]['status']] < RANK['step-verified']:
            led[ad]['status'] = 'step-verified'
            led[ad]['source'] += '; covered (W1-N0)'
            notes_cov['covered (W1-N0)'] += 1

    # W1-N2 (designated change, separate from W1-N0's): inlined rows. The
    # callers' statuses are taken before this rule runs, so a row credited
    # here never makes another row's caller verified.
    before = {ad: r['status'] for ad, r in led.items()}
    inl = inline_rows(a.inline)
    for ad, r in sorted(inl.items()):
        if ad not in led:
            notes[f'w1n-inline.tsv: {ad:08x} not in the load set'] += 1
            continue
        if r['class'] not in ('inlined', 'not-run', 'gap'):
            notes[f'w1n-inline.tsv: {ad:08x} unknown class {r["class"]!r}'] += 1
            continue
        if r['class'] != 'inlined' or RANK[led[ad]['status']] >= RANK['step-verified']:
            continue
        bad = [c for c in r['callers'] if c not in led or before[c] not in DONE]
        if not r['callers'] or bad:
            notes[f'w1n-inline.tsv: {ad:08x} stays open, callers not verified or not ledger rows: '
                  f'{" ".join(f"{c:08x}" for c in bad) or "none listed"}'] += 1
            continue
        led[ad]['status'] = 'step-verified'
        led[ad]['source'] += f"; inlined in {' '.join(f'{c:08x}' for c in r['callers'])} (W1-N2)"
        notes_cov['inlined (W1-N2)'] += 1
    creasons = cover_reasons(a.cover)
    for ad, r in led.items():
        if r['status'] in DONE:
            r['open_reason'] = ''
        elif ad in inl:
            r['open_reason'] = f"{inl[ad]['class']}: {inl[ad]['note']}".strip().rstrip(':')
        else:
            r['open_reason'] = creasons.get(ad, '')

    # G5: b-verified (tier B, step-verified, read check, sampled mutants, hook)
    reads, read_legs = read_checked()
    muts = sampled()
    for ad, r in led.items():
        r.setdefault('tier', '')
        if r['status'] not in ('step-verified', 'b-verified') and ad not in muts:
            r['b_check'] = ''
            continue
        miss = b_check(ad, r, reads, read_legs, muts)
        if miss:
            r['b_check'] = '; '.join(miss)
            if r['status'] == 'b-verified':
                r['status'] = 'step-verified'
        elif r['tier'] == 'B':
            r['status'] = 'b-verified'
            r['b_check'] = 'ok'
        else:
            r['b_check'] = f"ok (tier {r['tier'] or 'untiered'})"

    with open(a.out, 'w') as f:
        f.write('# W1 ledger (data import): functions the load-game 0043bb30 runs on save 222, each under the leg\n'
                '# that runs it first (docs/game-heap.md 6.2.1). Addresses, names and sizes only.\n'
                '# Generated by tools/game-oracle/build_w1_ledger.py; do not edit by hand.\n'
                '# status: todo | claimed (leg running) | ported | fn-verified / b-verified / step-verified (leg verified, committed)\n'
                '# tier: A / B from the claims (G5), blank = untiered; b_check: what b-verified still lacks (build_w1_ledger.py)\n'
                '# open_reason: why a row is still open (w1n-inline.tsv class and note, else w1n-cover.tsv reason)\n'
                'address\tname\tbytes\tleg\ttier\tstatus\tsource\tb_check\topen_reason\n')
        for ad in sorted(led):
            r = led[ad]
            f.write(f"{ad:08x}\t{r['name']}\t{r['bytes']}\t{r['leg']}\t{r['tier']}\t{r['status']}\t{r['source']}\t"
                    f"{r['b_check']}\t{r['open_reason']}\n")
    print(f'{len(led)} functions -> {os.path.relpath(a.out, ROOT)}')
    for k, v in outside.items():
        print(f'note: {k}: {len(v)} outside the load set, not counted (start-up only; W1-B --boot): {" ".join(v)}')
    for k, v in notes_cov.items():
        print(f'{k}: {v} rows raised to step-verified')
    for k, v in notes.items():
        print(f'warning: {k}: {v}')
    return 1 if notes else 0


if __name__ == '__main__':
    sys.exit(main())
