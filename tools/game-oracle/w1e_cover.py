"""W1-E: branch coverage of the leg-E functions over the traces
(copy/game-oracle/w1e/*.json 'directions') and the targeted cases
(cases/*.json 'directions_taken'): per function, the conditional-jump
directions no run took.

  python3 -I tools/game-oracle/w1e_cover.py [--all]
"""
import glob
import json
import os
import sys

OUTD = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'copy', 'game-oracle', 'w1e')


def main():
    every, taken = {}, {}
    for p in glob.glob(os.path.join(OUTD, '*.json')):
        if p.endswith('.reads.json'):
            continue
        d = json.load(open(p)).get('directions', {})
        for f, v in d.items():
            every.setdefault(f, set()).update(f'{j}:{k}' for j, k in v['all'])
            taken.setdefault(f, set()).update(v['taken'])
    for p in glob.glob(os.path.join(OUTD, 'cases', '*.json')):
        for key, (f, _) in json.load(open(p)).get('directions_taken', {}).items():
            taken.setdefault(f, set()).add(key)
    out = {}
    for f in sorted(every):
        miss = sorted(every[f] - taken.get(f, set()))
        out[f] = miss
        if miss or '--all' in sys.argv:
            print(f, f'{len(every[f]) - len(miss)}/{len(every[f])}', ' '.join(miss))
    json.dump(out, open(os.path.join(OUTD, 'cover.json'), 'w'), indent=1)


if __name__ == '__main__':
    main()
