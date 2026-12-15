"""W0 ledger draft: the functions one day of the original runs, grouped.

Input: copy/game-oracle/<save>/calls.tsv (w0.py day --trace): entry, name,
bytes, calls, and the processes (PROCESS subclasses) whose handlers the
calls ran under. Output: tools/game-oracle/w0-ledger.tsv (addresses, names,
sizes and subsystems only, in address order; the per-save call counts stay in
copy/game-oracle/<save>/calls.tsv) and a summary on stdout.

Subsystem of a function, first rule that applies:
  1. in the match engine's static closure (match-oracle closure-4.1.5.tsv)
     or in the match port ledger                       -> match
  2. its name carries a class of a subsystem (CLASS_HINTS)
  3. the process its calls mostly ran under (PROCESS_SUBSYSTEM), when that
     process has at least 80 % of them
  4. otherwise                                         -> shared (library code:
     strings, containers, lists, dates, RTTI, many processes)

  copy/venv-oracle/bin/python -I tools/game-oracle/build_ledger.py --save 222

Several samples (W0-B): --sample LABEL=PATH (repeatable) merges the
calls.tsv-format files of each sample (w0.py day --trace, w0b.py span
--trace); the ledger then gets a column `samples` with the labels of the
samples that reached each function, and the summary counts the functions
each sample adds to the ones before it (in the order given).

  copy/venv-oracle/bin/python -I tools/game-oracle/build_ledger.py \
      --sample day1=copy/game-oracle/222/calls.tsv --sample week=...
"""
import argparse
import collections
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
MO = os.path.join(ROOT, 'tools', 'match-oracle')

SUBSYSTEMS = ('fixtures', 'matchday', 'match', 'transfers', 'development', 'finance', 'news', 'other', 'shared')

PROCESS_SUBSYSTEM = {
    'DATABASE': 'fixtures', 'RULE_GROUP_MANAGER': 'fixtures',
    'MATCHDAY_MANAGER': 'matchday', 'MATCH_SERVER_GAME': 'matchday', 'TACTIC_SERVER_GAME': 'matchday',
    'WEATHER_MANAGER': 'matchday', 'OFFICIAL_MANAGER': 'matchday', 'SIMULATED_STATS_MANAGER': 'matchday',
    'TRANSFER_MANAGER': 'transfers', 'CONTRACT_MANAGER': 'transfers', 'SCOUT_MANAGER': 'transfers',
    'SHORTLIST_MAN': 'transfers', 'MANAGER_MANAGER': 'transfers', 'TACTICS_MANAGER': 'transfers',
    'TEAM_CONTAINER_RECORD_MANAGER': 'transfers', 'VIRTUAL_MANAGER': 'transfers',
    'HUMAN_NON_PLAYER_MANAGER': 'transfers',
    'TRAINING_MANAGER': 'development', 'INJURY_MANAGER': 'development', 'REGENERATION_MANAGER': 'development',
    'MORALE_MANAGER': 'development', 'AWOL_MANAGER': 'development', 'DISPUTE_MANAGER': 'development',
    'FINE_MANAGER': 'development',
    'FINANCE_MANAGER': 'finance',
    'NEWS_MANAGER': 'news', 'MEDIA_MANAGER': 'news', 'MEDIA_COMMENT_MANAGER': 'news', 'NOTES_MANAGER': 'news',
    'AWARD_MANAGER': 'other', 'PERSON_RECORD_MANAGER': 'other', 'HALL_OF_FAME_MANAGER': 'other',
    'STATS_OUTPUT_MANAGER': 'other', 'RECENT_ITEMS_MANAGER': 'other', 'EDIT_SESSION_MANAGER': 'other',
    'FOG_OF_WAR_MANAGER': 'other', 'GAME': 'other',
}

# name fragments (class names from RTTI) -> subsystem
CLASS_HINTS = (
    ('FIXTURE', 'fixtures'), ('COMP', 'fixtures'), ('STAGE', 'fixtures'), ('LEAGUE', 'fixtures'),
    ('CUP', 'fixtures'), ('RULE_GROUP', 'fixtures'), ('DRAW', 'fixtures'), ('TABLE', 'fixtures'),
    ('MATCHDAY', 'matchday'), ('MATCH_SERVER', 'matchday'), ('WEATHER', 'matchday'),
    ('TRANSFER', 'transfers'), ('CONTRACT', 'transfers'), ('SCOUT', 'transfers'), ('SHORTLIST', 'transfers'),
    ('OFFER', 'transfers'), ('LOAN', 'transfers'), ('SQUAD', 'transfers'),
    ('TRAINING', 'development'), ('INJURY', 'development'), ('REGENERATION', 'development'),
    ('MORALE', 'development'), ('DISPUTE', 'development'), ('FINE', 'development'),
    ('FINANCE', 'finance'), ('BOARD', 'finance'), ('SPONSOR', 'finance'),
    ('NEWS', 'news'), ('MEDIA', 'news'), ('NOTES', 'news'), ('MESSAGE_ITEM', 'news'),
)


def read_tsv(p):
    rows = []
    for line in open(p, encoding='utf-8'):
        if line.startswith('#'):
            continue
        rows.append(line.rstrip('\n').split('\t'))
    return rows[0], rows[1:]


def match_sets():
    closure = set()
    p = os.path.join(MO, 'closure-4.1.5.tsv')
    if os.path.exists(p):
        h, rows = read_tsv(p)
        for r in rows:
            try:
                closure.add(int(r[0], 16))
            except ValueError:
                pass
    ledger = {}
    h, rows = read_tsv(os.path.join(MO, 'port-ledger.tsv'))
    for r in rows:
        try:
            ledger[int(r[0], 16)] = r[4]
        except (ValueError, IndexError):
            pass
    return closure, ledger


def classify(name, roots, in_match):
    if in_match:
        return 'match', 'match engine closure'
    cls = name.split('::')[0] if '::' in name else ''
    for frag, sub in CLASS_HINTS:
        if frag in cls:
            return sub, f'class {cls}'
    if cls in PROCESS_SUBSYSTEM:
        return PROCESS_SUBSYSTEM[cls], f'class {cls}'
    total = sum(roots.values())
    if total:
        top, n = roots.most_common(1)[0]
        if top in PROCESS_SUBSYSTEM and n >= 0.8 * total:
            return PROCESS_SUBSYSTEM[top], f'runs under {top}'
    return 'shared', 'library or many processes'


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--save', default='222')
    ap.add_argument('--out', default=os.path.join(HERE, 'w0-ledger.tsv'))
    ap.add_argument('--sample', action='append', default=[], metavar='LABEL=PATH')
    a = ap.parse_args()
    samples = [x.split('=', 1) for x in a.sample] or \
        [('day1', os.path.join(ROOT, 'copy', 'game-oracle', a.save, 'calls.tsv'))]
    merged = {}                       # addr -> [name, size, calls, roots Counter, [labels]]
    added = []
    for label, path in samples:
        _, rows = read_tsv(path)
        new = 0
        for r in rows:
            addr, name, size, n = int(r[0], 16), r[1], int(r[2]), int(r[3])
            m = merged.get(addr)
            if m is None:
                m = merged[addr] = [name, size, 0, collections.Counter(), []]
                new += 1
            m[2] += n
            for part in (r[4].split(',') if len(r) > 4 and r[4] else []):
                k, v = part.rsplit(':', 1)
                m[3][k] += int(v)
            if label not in m[4]:
                m[4].append(label)
        added.append((label, len(rows), new))
    closure, mledger = match_sets()
    out = []
    for addr, (name, size, n, roots, labels) in merged.items():
        in_match = addr in closure or addr in mledger
        sub, why = classify(name, roots, in_match)
        out.append((addr, name, size, n, sub, mledger.get(addr, ''), why, ','.join(labels)))
    with open(a.out, 'w') as f:
        f.write('# W0 ledger draft: original functions the sampled days run (tools/game-oracle/w0.py\n'
                '# day --trace, w0b.py span --trace; samples below), in address order. Addresses, names and sizes only;\n'
                '# the call counts are save-derived and stay in copy/game-oracle/<save>/calls.tsv.\n'
                '# subsystem: fixtures | matchday | match | transfers | development | finance | news | other | shared\n'
                '#   (build_ledger.py; first pass, by class name and by the process the calls ran under).\n'
                '# match_status: status in tools/match-oracle/port-ledger.tsv when the match module has it.\n'
                '# samples: labels of the runs (docs/game-oracle.md) that reached the function.\n'
                f'# samples given: {" ".join(l for l, _ in samples)}\n')
        f.write('address\tname\tbytes\tsubsystem\tmatch_status\tstatus\tsamples\tnote\n')
        for addr, name, size, n, sub, ms, why, labels in sorted(out):
            f.write(f'{addr:08x}\t{name}\t{size}\t{sub}\t{ms}\ttodo\t{labels}\t{why}\n')
    for label, k, new in added:
        print(f'sample {label}: {k} functions, {new} not in the samples before it')
    by = collections.defaultdict(lambda: [0, 0, 0])
    for addr, name, size, n, sub, ms, why, labels in out:
        by[sub][0] += 1
        by[sub][1] += size
        by[sub][2] += n
    print(f'{len(out)} functions, {sum(x[2] for x in out) / 1024:.0f} KB, '
          f'{sum(x[3] for x in out)} calls; in match ledger: {sum(1 for x in out if x[5])} '
          f'({sum(1 for x in out if x[5] in ("fn-verified", "subsystem-verified"))} verified)')
    for sub in SUBSYSTEMS:
        if sub in by:
            k, b, n = by[sub]
            print(f'  {sub:12s} {k:5d} functions {b / 1024:7.0f} KB {n:12d} calls')


if __name__ == '__main__':
    main()
