"""Build the W2 (competitions, fixtures, day loop) ledger and relay plan.

Scope: the original functions W0's sampled days run (tools/game-oracle/w0-ledger.tsv:
`day1` = W0's one day on save 222, 2,170 functions; `days1-3` = W0-B's three
days, 2,344 in all). Every row of w0-ledger.tsv is a row here.

Status, highest wins:
  w1-verified     the W1 ledger (w1-ledger.tsv) has it fn-verified or step-verified
  match-verified  the match port ledger (tools/match-oracle/port-ledger.tsv) has it
                  fn-verified or subsystem-verified (the match engine's own memory
                  model, src/core: reaching it from the day loop needs an adapter)
  ported          a port is registered in the game runtime (w2s_steps.js
                  --list-ports: W1's full registration plus every src/game PORTS),
                  not yet verified in a W2 step
  todo            none of these

group: the subsystem a relay owns, from the process whose handler runs the
function most on save 222 (copy/game-oracle/222/calls*.tsv `roots`, first
label; the counts stay in copy/) and W0's first-pass subsystem (w0-ledger):
W0 'match' -> match, W0 'fixtures' -> fixtures (competition stages, fixtures,
tables, draws); otherwise by process (PROC_GROUP). W0 'shared' rows (string,
container, stream, date helpers) keep the group of their process for relay
assignment and are tier B.

tier (G5): B for W0 'shared' rows and for functions of at most 64 bytes;
A otherwise (computation, branches, random numbers, results, money).

relay: the proposed relay (w2-plan.tsv) for todo rows: rows of one group in
address order, cut at about CAP_A / CAP_B bytes of code (about 3 hours each,
W1's pace).

  copy/venv-oracle/bin/python -I tools/game-oracle/build_w2_ledger.py [--print]
Writes tools/game-oracle/w2-ledger.tsv and w2-plan.tsv (addresses, names from
the Ghidra export, sizes; nothing save-derived beyond the labels above).
"""
import argparse
import collections
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
W0 = os.path.join(HERE, 'w0-ledger.tsv')
W1 = os.path.join(HERE, 'w1-ledger.tsv')
MATCH = os.path.join(ROOT, 'tools', 'match-oracle', 'port-ledger.tsv')
CALLS = [os.path.join(ROOT, 'copy', 'game-oracle', '222', 'calls.tsv'),
         os.path.join(ROOT, 'copy', 'game-oracle', '222', 'calls-week2-from-loaded.tsv')]
OUT = os.path.join(HERE, 'w2-ledger.tsv')
PLAN = os.path.join(HERE, 'w2-plan.tsv')
CAP_A, CAP_B = 12 * 1024, 24 * 1024

PROC_GROUP = {
    'GAME': 'loop', 'DATABASE': 'loop', '-': 'loop', 'EDIT_SESSION_MANAGER': 'loop',
    'RULE_GROUP_MANAGER': 'comp-rules',
    'MATCHDAY_MANAGER': 'matchday', 'WEATHER_MANAGER': 'matchday', 'OFFICIAL_MANAGER': 'matchday',
    'SIMULATED_STATS_MANAGER': 'sim-stats',
    'SHORTLIST_MAN': 'shortlist',
    'TRANSFER_MANAGER': 'transfers', 'SCOUT_MANAGER': 'transfers',
    'CONTRACT_MANAGER': 'contracts',
    'MEDIA_MANAGER': 'news', 'NEWS_MANAGER': 'news', 'MEDIA_COMMENT_MANAGER': 'news',
    'MORALE_MANAGER': 'morale', 'INJURY_MANAGER': 'injuries',
    'FINANCE_MANAGER': 'finance', 'FINE_MANAGER': 'finance',
    'TRAINING_MANAGER': 'development', 'REGENERATION_MANAGER': 'development',
}
# relay order: what W2's acceptance needs first (the loop, then fixtures,
# results and tables), then the other managers by size
ORDER = ['loop', 'fixtures', 'comp-rules', 'matchday', 'match', 'sim-stats', 'injuries', 'morale', 'news',
         'finance', 'development', 'contracts', 'transfers', 'shortlist', 'misc']
CODE = {'loop': 'LP', 'fixtures': 'FX', 'comp-rules': 'CR', 'matchday': 'MD', 'match': 'MA', 'sim-stats': 'SS',
        'injuries': 'IN', 'morale': 'MO', 'news': 'NW', 'finance': 'FI', 'development': 'DV', 'contracts': 'CT',
        'transfers': 'TR', 'shortlist': 'SL', 'misc': 'MS'}


def rows(path):
    out = []
    head = None
    for line in open(path, encoding='utf-8'):
        if line.startswith('#') or not line.strip():
            continue
        f = line.rstrip('\n').split('\t')
        if head is None:
            head = f
            continue
        out.append(dict(zip(head, f)))
    return out


def roots():
    out = {}
    for p in CALLS:
        if not os.path.exists(p):
            continue
        for r in rows(p):
            a = r['entry'].lower()
            if a not in out and r.get('roots'):
                out[a] = r['roots'].split(',')[0].split(':')[0]
    return out


def ports():
    r = subprocess.run(['node', os.path.join(HERE, 'w2s_steps.js'), '--list-ports'], cwd=ROOT,
                       capture_output=True, text=True, check=True)
    return {x.strip() for x in r.stdout.split() if x.strip()}


def build():
    w0 = rows(W0)
    w1 = {r['address'].lower(): r['status'] for r in rows(W1)}
    ma = {r['address'].lower(): r['status'] for r in rows(MATCH) if r.get('address')}
    rt = roots()
    pt = ports()
    out = []
    for r in w0:
        a = r['address'].lower()
        size = int(r['bytes'] or 0)
        proc = rt.get(a, '-')
        if r['subsystem'] == 'match':
            group = 'match'
        elif r['subsystem'] == 'fixtures':
            group = 'fixtures'
        else:
            group = PROC_GROUP.get(proc, 'misc')
        if w1.get(a) in ('fn-verified', 'step-verified', 'b-verified'):
            status, source = 'w1-verified', 'w1-ledger ' + w1[a]
        elif ma.get(a) in ('fn-verified', 'subsystem-verified'):
            status, source = 'match-verified', 'port-ledger ' + ma[a] + ('; game port' if a in pt else '; no game port')
        elif a in pt:
            status, source = 'ported', 'game runtime port'
        else:
            status, source = 'todo', ''
        tier = 'B' if r['subsystem'] == 'shared' or size <= 64 else 'A'
        out.append({'address': a, 'name': r['name'], 'bytes': size, 'group': group, 'process': proc,
                    'w0_subsystem': r['subsystem'], 'samples': r['samples'], 'tier': tier, 'status': status,
                    'source': source, 'relay': ''})
    # relays: todo rows of one group, address order, cut by size
    plan = []
    for g in ORDER:
        todo = sorted((x for x in out if x['group'] == g and x['status'] == 'todo'), key=lambda x: x['address'])
        if not todo:
            continue
        cur, n, used = [], 1, 0
        for x in todo:
            cap = CAP_B if x['tier'] == 'B' else CAP_A
            w = x['bytes'] * (CAP_A / cap)               # tier-B code counts half
            if cur and used + w > CAP_A:
                plan.append((g, n, cur))
                cur, n, used = [], n + 1, 0
            cur.append(x)
            used += w
        if cur:
            plan.append((g, n, cur))
    prows = []
    for g, n, xs in plan:
        name = f'W2-{CODE[g]}{n}'
        for x in xs:
            x['relay'] = name
        a_n = sum(1 for x in xs if x['tier'] == 'A')
        procs = collections.Counter(x['process'] for x in xs).most_common(3)
        prows.append({'relay': name, 'group': g, 'functions': len(xs), 'bytes': sum(x['bytes'] for x in xs),
                      'tier_A': a_n, 'tier_B': len(xs) - a_n, 'first': xs[0]['address'], 'last': xs[-1]['address'],
                      'processes': ','.join(p for p, _ in procs)})
    return out, prows


HEAD = """# W2 ledger (competitions, fixtures and the day loop): the original functions W0's sampled days
# run on save 222 (w0-ledger.tsv: day1 = one day, days1-3 = three days). Addresses, names and sizes only.
# Generated by tools/game-oracle/build_w2_ledger.py; do not edit by hand.
# status: w1-verified | match-verified (src/core; needs the day-loop adapter) | ported (game runtime) | todo
# group: the relay's subsystem (by W0 subsystem and the process that runs it most); tier: G5 A / B
# relay: the proposed relay in w2-plan.tsv (todo rows only)
"""
PHEAD = """# W2 relay plan (proposal, W2-MAP): todo rows of tools/game-oracle/w2-ledger.tsv, one group per relay,
# address order, cut at about 12 KB of tier-A code (tier-B code counts half): about 3 hours each.
# Order = file order: the day loop first, then fixtures/tables/draws, competition rules, the match day.
# Generated by tools/game-oracle/build_w2_ledger.py; do not edit by hand.
"""


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--print', action='store_true')
    a = ap.parse_args()
    out, plan = build()
    cols = ['address', 'name', 'bytes', 'group', 'process', 'w0_subsystem', 'samples', 'tier', 'status', 'source', 'relay']
    with open(OUT, 'w') as f:
        f.write(HEAD + '\t'.join(cols) + '\n')
        for x in out:
            f.write('\t'.join(str(x[c]) for c in cols) + '\n')
    pc = ['relay', 'group', 'functions', 'bytes', 'tier_A', 'tier_B', 'first', 'last', 'processes']
    with open(PLAN, 'w') as f:
        f.write(PHEAD + '\t'.join(pc) + '\n')
        for x in plan:
            f.write('\t'.join(str(x[c]) for c in pc) + '\n')
    # summary
    by = collections.defaultdict(collections.Counter)
    kb = collections.defaultdict(collections.Counter)
    for x in out:
        for scope in ('all',) + (('day1',) if 'day1' in x['samples'].split(',') else ()):
            by[scope][x['status']] += 1
            kb[scope][x['status']] += x['bytes']
    print('scope\tstatus\tfunctions\tKB')
    for scope in ('day1', 'all'):
        for s in ('w1-verified', 'match-verified', 'ported', 'todo'):
            print(f'{scope}\t{s}\t{by[scope][s]}\t{kb[scope][s] / 1024:.0f}')
    g = collections.defaultdict(collections.Counter)
    gb = collections.defaultdict(collections.Counter)
    for x in out:
        g[x['group']][x['status']] += 1
        gb[x['group']][x['status']] += x['bytes']
    print('\ngroup\tfunctions\tKB\tverified\tported\ttodo\ttodo_KB')
    for k in ORDER:
        c = g[k]
        print(f"{k}\t{sum(c.values())}\t{sum(gb[k].values()) / 1024:.0f}\t{c['w1-verified'] + c['match-verified']}"
              f"\t{c['ported']}\t{c['todo']}\t{gb[k]['todo'] / 1024:.0f}")
    print(f'\nrelays: {len(plan)}')
    if a.print:
        for x in plan:
            print('\t'.join(str(x[c]) for c in pc))


if __name__ == '__main__':
    main()
