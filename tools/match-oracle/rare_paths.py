"""Coverage of the engine's rare paths from real matches (plan phase P2-R ③).

Five ordinary real matches executed 540 of the 749 engine functions; the
other 209 never ran (copy/trace/merged/coverage.tsv, calls == 0, class
engine). This tool picks archived matches whose saved statistics show rare
events (extra time, shoot-outs, golden goals, each kind of red card,
injuries, own goals, penalties, ...), traces them with trace_match.py
(coverage only, its CLI unchanged), and says for each of the 209 functions
which scenario reaches it, or why real matches cannot.

  rare_paths.py select [--per-tag 2]   copy/trace/rare/plan.json: matches and their tags
  rare_paths.py run [--jobs 4]         trace_match.py --pkm ... --run rare-<save>-<id> per match
  rare_paths.py first [--jobs 4]       where each of the 209 is first called: unpack, start,
                                       or the tick and minute of the run (entry hooks, replay)
  rare_paths.py report                 copy/trace/rare/rare-paths.tsv and a summary

Tags come from the decoded statistics (copy/save-matches/<save>/matches.json,
tools/cm0304_matchstats.py). Second legs after a level first leg with goals
are avoided: their replays do not reproduce yet (see the plan, P2-R ①).
Everything written is derived from the exe and the saves and stays in copy/.
"""
import argparse
import collections
import csv
import glob
import json
import os
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
SAVE_MATCHES = os.path.join(ROOT, 'copy', 'save-matches')
REPLAY = os.path.join(ROOT, 'copy', 'replay')
TRACE = os.path.join(ROOT, 'copy', 'trace')
OUT = os.path.join(TRACE, 'rare')
BASELINE = os.path.join(TRACE, 'merged', 'coverage.tsv')
PY = os.path.join(ROOT, 'copy', 'venv-oracle', 'bin', 'python')

INCIDENT_TAG = {2: 'own_goal', 3: 'penalty_goal', 4: 'missed_penalty', 5: 'sent_off', 6: 'injury',
                7: 'shootout', 8: 'shootout', 9: 'solo_goal', 10: 'solo_goal', 11: 'golden_goal',
                12: 'red_handball', 13: 'red_professional_foul', 14: 'second_yellow',
                15: 'red_straight', 16: 'shootout'}


def tags_of(m):
    s, d = m['score'], m['derived']
    t = set()
    for i in m['incidents']:
        if i['type'] in INCIDENT_TAG:
            t.add(INCIDENT_TAG[i['type']])
    if s['et']:
        t.add('extra_time')
    if s['pens']:
        t.add('shootout')
    if d['substitutions']:
        t.add('substitution')
    if any(sub['off'] is None for sub in d['substitutions']):
        t.add('sub_unpaired')
    if s['first_leg']:
        t.add('second_leg')
        fl = s['first_leg']
        if fl[0] == fl[1] and fl[0] > 0:
            t.add('level_tie_with_goals')
    if m['incident_count'] >= 50:
        t.add('incident_list_full')
    return t


def candidates():
    out = []
    for f in sorted(glob.glob(os.path.join(SAVE_MATCHES, '*', 'matches.json'))):
        save = os.path.basename(os.path.dirname(f))
        for m in json.load(open(f))['matches']:
            pkm = os.path.join(REPLAY, save, 'members', f'match_{m["archive_id"]}.pkm')
            if not os.path.exists(pkm):
                continue
            out.append({'save': save, 'id': m['archive_id'], 'pkm': os.path.relpath(pkm, ROOT),
                        'tags': sorted(tags_of(m)), 'score': m['score']['ft'], 'et': m['score']['et'],
                        'pens': m['score']['pens'], 'incidents': len(m['incidents'])})
    return out


def select(per_tag):
    """Greedy: for each tag (rarest first) take matches until it has per_tag,
    preferring matches with more of the still-wanted tags and other saves."""
    cands = [c for c in candidates() if 'level_tie_with_goals' not in c['tags']]
    by_tag = collections.defaultdict(list)
    for c in cands:
        for t in c['tags']:
            by_tag[t].append(c)
    want = {t: per_tag for t in by_tag if t not in ('substitution', 'second_leg')}
    chosen, saves = [], collections.Counter()
    for t in sorted(want, key=lambda t: len(by_tag[t])):
        while want[t] > 0:
            pool = [c for c in by_tag[t] if c not in chosen]
            if not pool:
                break
            best = max(pool, key=lambda c: (sum(1 for x in c['tags'] if want.get(x, 0) > 0),
                                            -saves[c['save']], -c['incidents']))
            chosen.append(best)
            saves[best['save']] += 1
            for x in best['tags']:
                if x in want:
                    want[x] -= 1
    counts = {t: len(v) for t, v in by_tag.items()}
    os.makedirs(OUT, exist_ok=True)
    plan = {'per_tag': per_tag, 'tag_counts_with_pkm': counts, 'matches': chosen}
    json.dump(plan, open(os.path.join(OUT, 'plan.json'), 'w'), indent=1)
    for c in chosen:
        print(c['save'], c['id'], c['score'], c['tags'])
    print(f'{len(chosen)} matches; tags with a .pkm: {counts}')


def run_name(c):
    return f"rare-{c['save']}-{c['id']}".replace(' ', '_')


def run(jobs):
    plan = json.load(open(os.path.join(OUT, 'plan.json')))
    todo = [c for c in plan['matches']
            if not os.path.exists(os.path.join(TRACE, run_name(c), 'coverage.tsv'))]
    procs = []
    os.makedirs(os.path.join(OUT, 'logs'), exist_ok=True)
    while todo or procs:
        while todo and len(procs) < jobs:
            c = todo.pop(0)
            log = open(os.path.join(OUT, 'logs', run_name(c) + '.log'), 'w')
            p = subprocess.Popen([PY, '-I', os.path.join(HERE, 'trace_match.py'), '--pkm',
                                  os.path.join(ROOT, c['pkm']), '--run', run_name(c)],
                                 stdout=log, stderr=subprocess.STDOUT, cwd=ROOT)
            procs.append((p, c, time.time()))
            print('start', run_name(c), flush=True)
        time.sleep(5)
        for p, c, t0 in list(procs):
            if p.poll() is not None:
                procs.remove((p, c, t0))
                print('done', run_name(c), p.returncode, f'{time.time() - t0:.0f}s', flush=True)


def read_tsv(path):
    with open(path) as f:
        lines = [x for x in f if not x.startswith('#')]
    return list(csv.DictReader(lines, delimiter='\t'))


def never_run():
    return {r['address']: r for r in read_tsv(BASELINE) if r['class'] == 'engine' and int(r['calls']) == 0}


def run_results(plan):
    """Per traced match: coverage rows of the 209, and the replayed score."""
    import re
    out = []
    for c in plan['matches']:
        d = os.path.join(TRACE, run_name(c))
        if not os.path.exists(os.path.join(d, 'coverage.tsv')):
            continue
        cov = {r['address']: int(r['calls']) for r in read_tsv(os.path.join(d, 'coverage.tsv'))}
        summ = open(os.path.join(d, 'summary.txt')).read()
        mm = re.search(r'score (\d+)-(\d+)', summ)
        score = [int(mm.group(1)), int(mm.group(2))] if mm else None
        out.append({**c, 'run': run_name(c), 'coverage': cov, 'replay_score': score,
                    'reproduced': score == c['score'], 'ok': '; ok;' in summ})
    return out


# -- first calls: phase, tick and minute of each of the 209 --------------------
# trace_match.py records calls from kick-off on; the archive's unpack and
# MATCH::start run before that. This pass hooks the entry of every function
# of the 209 from before MATCH::unpack, in each traced match and in one
# ordinary match (BASE_MATCH), and records where it was first called:
# 'unpack', 'start', or the tick and clock of the run.
BASE_MATCH = {'save': '222', 'id': 1050, 'pkm': 'copy/replay/222/members/match_1050.pkm', 'tags': ['ordinary']}


def first(jobs):
    plan = json.load(open(os.path.join(OUT, 'plan.json')))
    fns = sorted(never_run())
    todo = []
    for c in [BASE_MATCH] + plan['matches']:
        p = os.path.join(OUT, 'first', run_name(c) + '.json')
        if not os.path.exists(p):
            todo.append((c['pkm'], fns, p))
    os.makedirs(os.path.join(OUT, 'first'), exist_ok=True)
    from concurrent.futures import ProcessPoolExecutor
    with ProcessPoolExecutor(jobs) as ex:
        for p in ex.map(first_one, todo):
            print('first', p, flush=True)


def first_one(job):
    pkm, fns, path = job
    sys.path.insert(0, HERE)
    import replay_pkm as R
    from unicorn import UC_HOOK_CODE
    rp = R.Replay(os.path.dirname(os.path.join(ROOT, pkm)), '4.1.5')
    mc = rp.mc
    seen, phase, match = {}, ['unpack'], [None]

    def hook(uc, addr, size, _):
        if addr not in seen:
            m = match[0]
            seen[addr] = (phase[0], mc.i32(m + 0xb0) if m else None, mc.i32(m + 0xac) if m else None)
    for a in fns:
        mc.uc.hook_add(UC_HOOK_CODE, hook, begin=int(a, 16), end=int(a, 16))
    m = rp.build(os.path.join(ROOT, pkm), start=False)
    match[0] = m
    phase[0] = 'start'
    mc.call(rp.A(R.MATCH_START), [0, 1], ecx=m)
    phase[0] = 'run'
    rp.run(m)
    out = {f'{a:08x}': {'phase': ph, 'tick': t, 'clock': c} for a, (ph, t, c) in seen.items()}
    json.dump({'pkm': pkm, 'result': rp.result(m), 'first': out}, open(path, 'w'), indent=0)
    return path


# -- report ---------------------------------------------------------------------
def report():
    plan = json.load(open(os.path.join(OUT, 'plan.json')))
    base = never_run()
    runs = run_results(plan)
    firsts = {}
    for f in glob.glob(os.path.join(OUT, 'first', '*.json')):
        firsts[os.path.basename(f)[:-5]] = json.load(open(f))
    notes = {}
    np = os.path.join(HERE, 'rare_paths_notes.tsv')
    if os.path.exists(np):
        for r in read_tsv(np):
            notes[r['address']] = r
    rows = []
    for a, b in sorted(base.items()):
        reach = [r for r in runs if r['coverage'].get(a, 0) > 0]
        common = set.intersection(*(set(r['tags']) for r in reach)) if reach else set()
        fr, before = [], set()
        for run, f in sorted(firsts.items()):
            x = f['first'].get(a)
            if not x:
                continue
            if x['phase'] != 'run':
                before.add(x['phase'])
            elif any(r['run'] == run for r in reach):
                fr.append(f"{run}@t{x['tick']}/c{x['clock']}")
        n = notes.get(a, {})
        if before and not reach:
            scenario = 'every match: ' + '+'.join(sorted(before)) + ' (before the trace starts)'
        else:
            scenario = ','.join(sorted(common)) if reach else ''
        rows.append({'address': a, 'name': b['name'], 'bytes': b['bytes'], 'status': b.get('status', ''),
                     'reached': 'yes' if reach or before else 'no',
                     'scenario': n.get('scenario') or scenario,
                     'runs': ' '.join(f"{r['run']}:{r['coverage'][a]}" for r in reach),
                     'first_call': ' '.join(fr),
                     'unreached_reason': n.get('reason', '') if not (reach or before) else '',
                     'evidence': n.get('evidence', '')})
    path = os.path.join(OUT, 'rare-paths.tsv')
    with open(path, 'w', newline='') as f:
        f.write('# The 209 engine functions not run by 5 ordinary real matches: scenario reaching each '
                '(rare_paths.py report)\n')
        w = csv.DictWriter(f, list(rows[0]), delimiter='\t')
        w.writeheader()
        w.writerows(rows)
    runs_path = os.path.join(OUT, 'runs.tsv')
    with open(runs_path, 'w') as f:
        f.write('run\tsave\tid\ttags\tsaved_score\treplay_score\treproduced\tnew_functions\n')
        for r in runs:
            new = sum(1 for a in base if r['coverage'].get(a, 0) > 0)
            f.write(f"{r['run']}\t{r['save']}\t{r['id']}\t{','.join(r['tags'])}\t{r['score']}\t"
                    f"{r['replay_score']}\t{r['reproduced']}\t{new}\n")
    reached = [r for r in rows if r['reached'] == 'yes']
    print(f'{len(reached)} of {len(rows)} reached ({sum(int(r["bytes"]) for r in reached)} bytes); '
          f'{len(runs)} runs; {path}')
    by = collections.Counter(r['scenario'] or r['unreached_reason'] or '?' for r in rows)
    for k, v in by.most_common():
        print(f'{v:4d}  {k}')


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('cmd', choices=('select', 'run', 'first', 'report'))
    ap.add_argument('--per-tag', type=int, default=2)
    ap.add_argument('--jobs', type=int, default=4)
    a = ap.parse_args()
    if a.cmd == 'select':
        select(a.per_tag)
    elif a.cmd == 'run':
        run(a.jobs)
    elif a.cmd == 'first':
        first(a.jobs)
    else:
        report()


if __name__ == '__main__':
    main()
