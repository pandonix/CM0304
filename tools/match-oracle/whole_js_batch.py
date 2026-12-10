#!/usr/bin/env python3
"""P3-A2: every match of the acceptance sample played by the JS port alone,
against the original (4.1.5 in Unicorn).

For each row of copy/acceptance/sample.tsv (save, id, restore):
  1. the original's side, if missing: whole_js.py run (--dump-end) and
     whole_js.py pre, in Unicorn, each in its own interpreter;
  2. stage A: node src/io/match-run.js <dir> --out json  (from the
     original's kick-off state) -> <dir>/js-a.json;
  3. stage B: node src/io/match-run.js <dir> --pkm --out json  (kick-off
     built by the port from the .pkm) -> <dir>/js-b.json;
and appends one row to copy/acceptance/wholejs-sample.tsv. Rows already
there are skipped (resumable); delete a row to redo it.

  copy/venv-oracle/bin/python -I tools/match-oracle/whole_js_batch.py [--jobs 2] [--limit N]

At most two workers (each runs one Unicorn job at a time). Before a Unicorn
job: wait while a Python shadow.py of another stream runs, and pause while
less than 4 GB are free. Logs: copy/acceptance/logs/wholejs-<save>-<id>-<restore>.log.
"""
import argparse
import csv
import gzip
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
PY = os.path.join(ROOT, 'copy', 'venv-oracle', 'bin', 'python')
ACC = os.path.join(ROOT, 'copy', 'acceptance')
SAMPLE = os.path.join(ACC, 'sample.tsv')
RESULTS = os.path.join(ACC, 'wholejs-sample.tsv')
LOGS = os.path.join(ACC, 'logs')
WHOLE = os.path.join(ROOT, 'copy', 'wholejs')
MATCH_RUN = os.path.join(ROOT, 'src', 'io', 'match-run.js')
MIN_FREE_GB = 4
# The stream's agreed test: any Python interpreter whose command line names
# a *shadow.py script (ps -Ao command | grep -c '^[^ ]*[Pp]ython.*[s]hadow\.py').
SHADOW_RE = re.compile(r'^[^ ]*[Pp]ython.*shadow\.py')
FIELDS = ['save', 'id', 'restore', 'ticks', 'a_equal', 'a_first_divergence', 'a_full_checks', 'a_full_mismatches',
          'b_equal', 'b_first_divergence', 'b_kickoff_pairs', 'b_kickoff_differing', 'b_full_mismatches',
          'score_port', 'score_orig', 'score_save', 'stats_vs_orig', 'stats_vs_save_outside_post', 'b_stats_vs_orig',
          'js_a_s', 'js_b_s', 'unicorn_s', 'error']
LOCK = threading.Lock()


def shadow_count():
    out = subprocess.run(['ps', '-Ao', 'command'], capture_output=True, text=True).stdout
    return sum(1 for ln in out.splitlines() if SHADOW_RE.search(ln))


def gate(log):
    waited = 0
    while True:
        free = shutil.disk_usage(ROOT).free / 2 ** 30
        n = shadow_count()
        if n == 0 and free >= MIN_FREE_GB:
            return waited
        if waited % 600 == 0:
            log(f'waiting: {n} shadow.py running, {free:.1f} GB free ({waited}s)')
        time.sleep(30)
        waited += 30


def read_tsv(path):
    if not os.path.exists(path):
        return []
    with open(path, newline='') as f:
        return list(csv.DictReader(f, delimiter='\t'))


def append_row(row):
    with LOCK:
        new = not os.path.exists(RESULTS)
        with open(RESULTS, 'a', newline='') as f:
            w = csv.DictWriter(f, FIELDS, delimiter='\t', extrasaction='ignore')
            if new:
                w.writeheader()
            w.writerow(row)


def node_json(argv, out_path, log):
    t0 = time.time()
    p = subprocess.run(['node', MATCH_RUN] + argv + ['--out', 'json'], capture_output=True, text=True, cwd=ROOT)
    secs = round(time.time() - t0, 1)
    if p.stderr.strip():
        log('node stderr: ' + p.stderr.strip()[-2000:])
    try:
        rep = json.loads(p.stdout)
    except ValueError:
        raise RuntimeError(f'node exit {p.returncode}, no JSON: {(p.stderr or p.stdout).strip()[-300:]}')
    with open(out_path, 'w') as f:
        json.dump(rep, f, indent=1)
    return rep, p.returncode, secs


def first_div(rep):
    if rep.get('gap'):
        g = rep['gap']
        return f"GAP tick {g['tick']}: {g['error']}"
    d = rep.get('first_divergence')
    if d:
        return f"tick {d['tick']}: " + '; '.join(d['why'])
    if rep.get('first_full_mismatch'):
        f = rep['first_full_mismatch']
        return f"full check tick {f['tick']}"
    return ''


def one(key):
    save, mid, restore = key
    name = f'{save}-{mid}-{restore}'
    d = os.path.join(WHOLE, name)
    lp = os.path.join(LOGS, f'wholejs-{name}.log')
    os.makedirs(LOGS, exist_ok=True)
    lf = open(lp, 'a')

    def log(s):
        lf.write(time.strftime('%H:%M:%S ') + s + '\n')
        lf.flush()

    row = {'save': save, 'id': mid, 'restore': restore}
    errs = []
    try:
        base = [PY, '-I', os.path.join(HERE, 'whole_js.py')]
        sel = ['--save', save, '--id', mid, '--restore', restore]
        if not all(os.path.exists(os.path.join(d, f)) for f in ('snap.json.gz', 'orig.json.gz')):
            gate(log)
            log('original: whole_js.py run')
            p = subprocess.run(base + ['run'] + sel + ['--dump-end'], stdout=lf, stderr=subprocess.STDOUT, cwd=ROOT)
            if p.returncode:
                raise RuntimeError(f'whole_js.py run exit {p.returncode}')
        if not os.path.exists(os.path.join(d, 'pre.json.gz')):
            gate(log)
            log('original: whole_js.py pre')
            p = subprocess.run(base + ['pre'] + sel, stdout=lf, stderr=subprocess.STDOUT, cwd=ROOT)
            if p.returncode:
                errs.append(f'whole_js.py pre exit {p.returncode}')
        with gzip.open(os.path.join(d, 'orig.json.gz'), 'rt') as f:
            orig = json.load(f)
        row['unicorn_s'] = orig['seconds']['total']
        row['score_orig'] = '-'.join(map(str, orig['result']['score']))
        if orig.get('saved'):
            sv = bytes.fromhex(orig['saved'])
            row['score_save'] = f'{sv[5]}-{sv[11]}'
        log('stage A')
        a, rc, secs = node_json([d], os.path.join(d, 'js-a.json'), log)
        pk = a.get('pack') or {}
        row.update(ticks=a.get('ticks'), a_first_divergence=first_div(a), a_full_checks=a.get('full_checks'),
                   a_full_mismatches=a.get('full_mismatches'), js_a_s=secs,
                   score_port='-'.join(map(str, a['result']['score'])),
                   stats_vs_orig=(pk.get('vs_original_full_time') or {}).get('bytes', pk.get('error', '')),
                   stats_vs_save_outside_post=(pk.get('vs_save') or {}).get('outside_post_match_bytes', ''))
        row['a_equal'] = int(rc == 0 and a.get('full_mismatches') == 0 and a.get('end_full') == 'equal'
                             and a.get('end_row') == [] and row['stats_vs_orig'] == 0)
        if a.get('end_full') not in (None, 'equal') and not row['a_first_divergence']:
            row['a_first_divergence'] = 'end state: ' + '; '.join(a['end_full'])
        if os.path.exists(os.path.join(d, 'pre.json.gz')):
            log('stage B')
            b, rc, secs = node_json([d, '--pkm'], os.path.join(d, 'js-b.json'), log)
            k, pk = b['kickoff'], b.get('pack') or {}
            row.update(b_first_divergence=first_div(b), b_kickoff_pairs=k['pairs'],
                       b_kickoff_differing=k['pairs_differing'], b_full_mismatches=b.get('full_mismatches'),
                       b_stats_vs_orig=pk.get('vs_original_full_time', pk.get('error', '')), js_b_s=secs)
            row['b_equal'] = int(rc == 0 and k['pairs_differing'] == 0 and k['unmatched_port_allocations'] == 0
                                 and k['globals_bytes'] == 0 and row['b_stats_vs_orig'] == 0)
    except Exception as e:                      # recorded in the row, not hidden
        errs.append(f'{type(e).__name__}: {e}')
    row['error'] = ' | '.join(errs)
    log('row ' + json.dumps(row, ensure_ascii=False))
    lf.close()
    append_row(row)
    print(f"{name}: A {row.get('a_equal', '-')} B {row.get('b_equal', '-')} {row.get('a_first_divergence') or ''}"
          f"{(' | ' + row['error']) if row['error'] else ''}", flush=True)
    return row


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--jobs', type=int, default=2)
    ap.add_argument('--limit', type=int)
    a = ap.parse_args(argv)
    jobs = max(1, min(a.jobs, 2))
    done = {(r['save'], r['id'], r['restore']) for r in read_tsv(RESULTS)}
    todo = [k for k in ((r['save'], r['id'], r['restore']) for r in read_tsv(SAMPLE)) if k not in done]
    if a.limit is not None:
        todo = todo[:a.limit]
    print(f'{len(done)} rows done, {len(todo)} to run, {jobs} jobs', flush=True)
    with ThreadPoolExecutor(jobs) as ex:
        list(ex.map(one, todo))
    print('BATCH DONE', flush=True)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
