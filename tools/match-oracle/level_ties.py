"""List the archived second legs that kick off level on aggregate with goals.

A second leg (FIXTURE first-leg goals not 0xff) whose first leg ended level
with goals (n:n, n > 0) is where MATCH_TEAM +0x27 matters at kick-off (away
goals in the aggregate tests). Reads the decoded records of every save
(copy/save-matches/<save>/matches.json, tools/cm0304_matchstats.py) and keeps
the ones with a .pkm in copy/replay/<save>/members.

  copy/venv-oracle/bin/python -I tools/match-oracle/level_ties.py [--out picks.txt]
      writes '<save>|<ids>' lines (the run_sample.sh format) and prints counts
      split by replay_pkm.played_in_session (human club or not)
  ... level_ties.py --scan copy/replay/p2v/level-ties-scan.tsv
      unpacks each and lists the human side by humans.dat and the change count
"""
import argparse
import glob
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import machine                      # noqa: E402
import replay_pkm as rp             # noqa: E402

ROOT = machine.ROOT


def level_ties():
    out = {}
    for p in sorted(glob.glob(os.path.join(ROOT, 'copy', 'save-matches', '*', 'matches.json'))):
        save = os.path.basename(os.path.dirname(p))
        members = os.path.join(ROOT, 'copy', 'replay', save, 'members')
        if not os.path.isdir(members):
            continue
        for m in json.load(open(p))['matches']:
            f = m['fixture']
            a, b = f['first_leg_home'], f['first_leg_away']
            if a == 255 or a != b or a == 0:
                continue
            if os.path.exists(os.path.join(members, f"match_{m['archive_id']}.pkm")):
                out.setdefault(save, []).append(m['archive_id'])
    return out


def scan(ties, out_path):
    """Per tie (MATCH::unpack only): the category-0 rule (played_in_session),
    which side a human of humans.dat manages, and the archive's change count."""
    rows = []
    for save, ids in sorted(ties.items()):
        members = os.path.join(ROOT, 'copy', 'replay', save, 'members')
        r = None
        for k, i in enumerate(sorted(ids)):
            if r is None or k % 30 == 0:
                r = rp.Replay(members, '4.1.5')
            r.build(os.path.join(members, f'match_{i}.pkm'), start=False)
            rows.append((save, i, int(bool(r.session)),
                         ''.join('H' if h else '-' for h in (r.human_side or [])), r.changes))
    with open(out_path, 'w') as f:
        f.write('save\tid\tcategory_rule\thuman_side\tchanges\n')
        for row in rows:
            f.write('\t'.join(map(str, row)) + '\n')
    return rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out')
    ap.add_argument('--scan', help='also unpack each and write a tsv (human side from humans.dat, changes)')
    a = ap.parse_args()
    ties = level_ties()
    if a.scan:
        rows = scan(ties, a.scan)
        print(f"humans.dat rule: {sum('H' in r[3] for r in rows)} with a human side; category rule "
              f"{sum(r[2] for r in rows)}; disagree {sum(('H' in r[3]) != bool(r[2]) for r in rows)}")
    n = {True: 0, False: 0, None: 0}
    lines = []
    for save, ids in sorted(ties.items()):
        members = os.path.join(ROOT, 'copy', 'replay', save, 'members')
        for i in ids:
            n[rp.played_in_session(members, i)] += 1
        lines.append(f"{save}|{' '.join(map(str, sorted(ids)))}")
    print(f'{sum(n.values())} level-tie second legs with a .pkm: human club {n[True]}, '
          f'not {n[False]}, unknown {n[None]}')
    if a.out:
        open(a.out, 'w').write('\n'.join(lines) + '\n')


if __name__ == '__main__':
    main()
