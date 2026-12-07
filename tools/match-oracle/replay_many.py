"""Replay archives of several saves in one process pool (replay_pkm.replay_one).

  copy/venv-oracle/bin/python -I tools/match-oracle/replay_many.py <picks file> <out dir> [--jobs 4]

picks: lines '<save>|<id> <id> ...' (copy/replay/<save>/members). Writes
<out dir>/results.json (one entry per match, with 'save', 'truth',
'reproduced', 'session_match', ...) as matches finish, and skips matches
already there, so an interrupted run continues.
"""
import argparse
import json
import os
import sys
from concurrent.futures import ProcessPoolExecutor, as_completed

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import machine                       # noqa: E402
import replay_pkm as rp              # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('picks')
    ap.add_argument('out')
    ap.add_argument('--jobs', type=int, default=4)
    ap.add_argument('--restore-is-away', default='auto', choices=['auto', 'on', 'off'])
    a = ap.parse_args()
    restore = {'auto': 'auto', 'on': True, 'off': False}[a.restore_is_away]
    os.makedirs(a.out, exist_ok=True)
    res_path = os.path.join(a.out, 'results.json')
    results = {}
    if os.path.exists(res_path):
        results = {(r['save'], r['id']): r for r in json.load(open(res_path))}
    jobs = []
    for line in open(a.picks):
        if '|' not in line:
            continue
        save, ids = line.strip().split('|', 1)
        members = os.path.join(machine.ROOT, 'copy', 'replay', save, 'members')
        for i in map(int, ids.split()):
            if (save, i) not in results:
                jobs.append((save, members, i))
    truth = {}
    with ProcessPoolExecutor(a.jobs) as ex:
        futs = {ex.submit(rp.replay_one, (os.path.join(members, f'match_{i}.pkm'), '4.1.5',
                                          os.path.join(a.out, 'runs', save), None, True, True,
                                          restore)): (save, members, i)
                for save, members, i in jobs}
        for fut in as_completed(futs):
            save, members, i = futs[fut]
            r = fut.result()
            if members not in truth:
                truth[members] = rp.ground_truth(members)
            t = truth[members].get(i)
            r.pop('stats_record', None)
            r.update(save=save, truth=t, reproduced=bool(t and 'error' not in r and r.get('score') == t['score']
                                                        and r.get('half_time') == t['half_time']))
            results[(save, i)] = r
            print(f"{save:22s} {i:5d} {'OK ' if r['reproduced'] else 'NO '} stats diff {r.get('stats_diff_bytes')}"
                  f" session {r.get('session_match')} +0x27 {'restored' if r.get('is_away_restored') else 'as archived'}"
                  f" {r['seconds']}s"
                  + (f"  ERROR {r['error'][:160]}" if 'error' in r else ''), flush=True)
            tmp = res_path + '.tmp'
            json.dump(sorted(results.values(), key=lambda x: (x['save'], x['id'])), open(tmp, 'w'), indent=0)
            os.replace(tmp, res_path)
    rs = list(results.values())
    print(f"{sum(r['reproduced'] for r in rs)} of {len(rs)} reproduced; "
          f"{sum(r.get('stats_diff_bytes') == 0 for r in rs)} statistics records byte-exact")


if __name__ == '__main__':
    main()
