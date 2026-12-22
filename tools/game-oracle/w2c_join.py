"""Join the functions a W2c run entered (copy/game-oracle/w2c/<tag>/functions.tsv,
written by w2c_new.py) with the W0/W1/W2 ledgers, the match ledger and the
addresses src/game registers. Read-only on every ledger.

  copy/venv-oracle/bin/python -I tools/game-oracle/w2c_join.py --tag A [--big 20]

Writes copy/game-oracle/w2c/<tag>/join.tsv: entry, name, bytes, first
(step that enters it first), part (that step's subsystem), state.
state: ported (registered by src/game, or a finished W1/W2 row), match
(done in src/core, needs the adapter), known (in a ledger, still open),
new (in no ledger).
"""
import argparse
import collections
import glob
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))

# 0043e360: the return address of the progress call before a step -> what the step sets up
STEPS = {
    'build': 'loop', 'build@43e685': 'competitions', 'build@43e726': 'people-db', 'build@43e767': 'shadow-clubs',
    'build@43e788': 'database-fill', 'build@43e7b2': 'database-fill', 'build@43e7e3': 'people-fill',
    'build@43e809': 'rule-groups', 'build@43e81c': 'match-events', 'build@43e833': 'clubs-406560',
    'build@43e84f': 'contracts', 'build@43e872': 'transfers', 'build@43e88d': 'finance',
    'build@43e8a8': 'team-records', 'build@43e8c3': 'person-records', 'build@43e8d3': 'tactics',
    'build@43e8ee': 'regeneration', 'build@43e915': 'managers', 'build@43e93c': 'humans-weather',
    'build@43e963': 'fog-of-war', 'build@43e97e': 'injuries', 'build@43e99c': 'training', 'build@43e9b7': 'awol',
    'build@43e9c7': 'scouts', 'build@43e9e2': 'notes', 'build@43e9f5': 'shortlist', 'build@43ea10': 'awards',
    'build@43ea20': 'sim-stats', 'build@43ea3b': 'officials', 'build@43ea4e': 'disputes',
    'build@43ea69': 'media-comments', 'build@43ea79': 'loop', 'build-end': 'end-of-build', 'done': 'end-of-build',
    'boot': 'loop', 'intro': 'loop', 'menu': 'server-db', 'cmd4': 'server-db', 'leagues': 'loop',
}
DONE = {'fn-verified', 'step-verified', 'b-verified', 'subsystem-verified', 'w1-verified', 'ported'}


def tsv(path):
    lines = [x.rstrip('\n').split('\t') for x in open(path, encoding='utf-8') if not x.startswith('#')]
    return [dict(zip(lines[0], x)) for x in lines[1:]]


def registered():
    out = set()
    for f in glob.glob(os.path.join(ROOT, 'src', 'game', '*.js')):
        out |= set(re.findall(r'\bdef\(\s*0x([0-9a-f]{8})', open(f, encoding='utf-8').read()))
    return out


def part(first):
    return STEPS.get(first) or ('day-loop' if first.startswith('day') else first)


def join(rows):
    led = {n: {x['address']: x['status'] for x in tsv(os.path.join(HERE, n + '-ledger.tsv'))} for n in ('w0', 'w1', 'w2')}
    match = {x['address']: x['status'] for x in tsv(os.path.join(ROOT, 'tools', 'match-oracle', 'port-ledger.tsv'))}
    reg = registered()
    for r in rows:
        a = r['entry']
        if a in reg or led['w1'].get(a) in DONE or led['w2'].get(a) in DONE:
            r['state'] = 'ported'
        elif match.get(a) in DONE or led['w2'].get(a) == 'match-verified':
            r['state'] = 'match'
        elif any(a in x for x in led.values()):
            r['state'] = 'known'
        else:
            r['state'] = 'new'
        r['part'] = part(r['first'])
    return rows


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--tag', default='A')
    ap.add_argument('--big', type=int, default=20)
    a = ap.parse_args()
    d = os.path.join(ROOT, 'copy', 'game-oracle', 'w2c', a.tag)
    rows = join(tsv(os.path.join(d, 'functions.tsv')))
    with open(os.path.join(d, 'join.tsv'), 'w') as f:
        f.write('entry\tname\tbytes\tfirst\tpart\tstate\n')
        for r in rows:
            f.write('\t'.join(r[k] for k in ('entry', 'name', 'bytes', 'first', 'part', 'state')) + '\n')
    n, b = collections.Counter(), collections.Counter()
    for r in rows:
        for k in (r['state'], (r['part'], r['state'])):
            n[k] += 1
            b[k] += int(r['bytes'])
    print('all', len(rows), f'{sum(int(r["bytes"]) for r in rows) / 1024:.0f} KB')
    for s in ('ported', 'match', 'known', 'new'):
        print(s, n[s], f'{b[s] / 1024:.0f} KB')
    print('\npart\tnew\tnew KB\tknown open\tknown KB\tported+match')
    parts = list(dict.fromkeys(r['part'] for r in rows))
    for p in sorted(parts, key=lambda p: -(b[(p, 'new')] + b[(p, 'known')])):
        print(p, n[(p, 'new')], f'{b[(p, "new")] / 1024:.1f}', n[(p, 'known')], f'{b[(p, "known")] / 1024:.1f}',
              n[(p, 'ported')] + n[(p, 'match')], sep='\t')
    print()
    for r in sorted((r for r in rows if r['state'] in ('new', 'known')), key=lambda r: -int(r['bytes']))[:a.big]:
        print(r['entry'], r['name'], r['bytes'], r['part'], r['state'], sep='\t')


if __name__ == '__main__':
    main()
