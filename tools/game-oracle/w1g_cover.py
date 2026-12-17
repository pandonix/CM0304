"""W1-G / W1-K: branch coverage of the leg-G or leg-K functions (a copy of
w1f_cover.py with a --leg switch) over the traces
(copy/game-oracle/w1<leg>/*.json 'directions') and the targeted cases
(cases/*.json 'directions_taken'): per function, the conditional-jump
directions no run took, less those argued in w1<leg>-directions.tsv (an
argued direction that a run does take is reported: the argument is wrong).

  python3 -I tools/game-oracle/w1g_cover.py --leg g|k [--all]
"""
import glob
import json
import os
import sys

LEG = sys.argv[sys.argv.index('--leg') + 1] if '--leg' in sys.argv else 'g'
OUTD = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'copy', 'game-oracle', 'w1' + LEG)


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
        d = json.load(open(p))
        for key, (f, _) in d.get('directions_taken', {}).items():
            taken.setdefault(f, set()).add(key)
        for f, v in d.get('directions_all', {}).items():          # the C runtime (w1e_cases.py CRT_RANGES)
            every.setdefault(f, set()).update(f'{j}:{k}' for j, k in v)
    argued = {}
    here = os.path.dirname(os.path.abspath(__file__))
    dpath = os.path.join(here, f'w1{LEG}-directions.tsv')
    for line in (open(dpath) if os.path.exists(dpath) else []):
        a = line.rstrip('\n').split('\t')
        if line.startswith('#') or a[0] == 'function':
            continue
        argued.setdefault(a[0], set()).add(a[1])
    out = {}
    for f in sorted(every):
        miss = sorted(every[f] - taken.get(f, set()))
        stale = sorted(argued.get(f, set()) & taken.get(f, set()))
        open_ = [d for d in miss if d not in argued.get(f, set())]
        out[f] = open_
        if open_ or stale or '--all' in sys.argv:
            print(f, f'{len(every[f]) - len(miss)}/{len(every[f])} taken, {len(miss) - len(open_)} argued', 'OPEN ' + ' '.join(open_) if open_ else '',
                  'ARGUED BUT TAKEN ' + ' '.join(stale) if stale else '')
    json.dump(out, open(os.path.join(OUTD, 'cover.json'), 'w'), indent=1)


if __name__ == '__main__':
    main()
