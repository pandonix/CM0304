#!/usr/bin/env python3
"""P5-A3: full acceptance. Every real match of the saves, played by the JS
port alone, its post-match record compared byte for byte with the save's.

Per row (save, archive id, restore mode) a node worker (src/io/accept-run.js
--worker) builds the kick-off from the .pkm in the save's pre-match world,
plays the match to its end, runs the post-match step and compares the
record it packs with the save's record: the first 3806 bytes; the save's
last 4 bytes are the ffffffff the manager appends when it files the record
(A1), checked as tail_ok. No Unicorn runs: the pre-match world of a save is
an earlier whole_js.py pre document (it does not depend on the match; the
selftest checks that every pre document of a save agrees apart from id, pkm
and restore_is_away; `prepare` makes the one the run uses, once per save), and the save's record is the original's own result
from a real PC.

Why a Python driver with long-lived node workers: the driver owns what is
Python already (the save's records, replay_pkm's +0x27 rule, the record
decoder, the disk and shadow-run gates) and the TSV; a worker keeps its node
process and the save's pre document across matches, so a match costs only
its own build, play and post-match step.

Restore mode (plan section 9.1 R1): 'auto' is replay_pkm's rule (restore
MATCH_TEAM +0x27 unless the game played the match in a session: a side's
MATCH_MANAGER +0x878 bit 0 in the archive, replay_pkm.archive_session; P9-R1
found the rule, docs/r1-human-preference.md). Kept as a safety net: when an
'auto' row of a human club's match differs, the other mode ('on' or 'off')
is run as well and both rows are kept (--no-retry turns it off); with the
archive rule no row should need it. summary classifies each match:
  equal            the 'auto' record equals the save's
  R1               'auto' differs, the other mode equals (human club; flagged
                   'R1 outside leg2' when the corpus does not mark it a second leg)
  input gap        the port stopped on an input the save does not serve
                   ("not served", "not in the save", "no saved record", ...)
  port gap         the port stopped otherwise (an exception, no end)
  engine divergence  the match ended and its record differs in every mode
                   tried; the first differing fields are decoded
                   (tools/cm0304_matchstats.py read_record, as stats_corpus.py
                   fields does)
A differing or failed row keeps its inputs and outputs in
copy/acceptance/mismatch/<save>-<id>-<mode>/ (task.json, result.json with
the port's record, fields.txt); a matching row keeps nothing.

  copy/venv-oracle/bin/python -I tools/match-oracle/accept_all.py run
      [--rows corpus|stratified|FILE] [--per-save 50] [--jobs 4] [--hours H] [--limit N]
      [--results copy/acceptance/accept-all.tsv] [--src DIR] [--corrupt-save-byte K]
      [--packs DIR] [--no-retry] [--no-keep]
  ... accept_all.py prepare [SAVE ...]   once: one pre-match world per save (Unicorn, set-up)
  ... accept_all.py summary [--results F]
  ... accept_all.py selftest

--rows: corpus (copy/acceptance/corpus.tsv, default), stratified (per save
every human, extra-time, penalties and second-leg row plus --per-save others,
seeded), or a TSV with save, id and optionally restore (e.g. sample.tsv).
Resumable: rows already in the results file are skipped; a stop (Ctrl-C,
kill, --hours) loses at most the matches in flight. --src runs the workers
from another source tree (a frozen copy whose copy/ links to the real one):
the planted-fault control. --corrupt-save-byte K flips bit 0 of byte K of
the save's record before the comparison: the corrupted-save control.
--packs DIR writes every row's record (hex), to prove two trees identical.
Waits while another stream's shadow.py runs; pauses below 4 GB free.
"""
import argparse
import csv
import json
import os
import random
import re
import shutil
import subprocess
import sys
import threading
import time
from collections import Counter, defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(ROOT, 'tools'))

ACC = os.path.join(ROOT, 'copy', 'acceptance')
CORPUS = os.path.join(ACC, 'corpus.tsv')
RESULTS = os.path.join(ACC, 'accept-all.tsv')
MISMATCH = os.path.join(ACC, 'mismatch')
PRE = os.path.join(ACC, 'pre')
WHOLE = os.path.join(ROOT, 'copy', 'wholejs')
REPLAY = os.path.join(ROOT, 'copy', 'replay')
STATS_RECORD = 3806
MIN_FREE_GB = 4
MAX_JOBS = 5
TASK_TIMEOUT = 900                      # seconds for one match (a normal one takes ~10)
SHADOW_RE = re.compile(r'^[^ ]*[Pp]ython.*shadow\.py')
FIELDS = ['save', 'id', 'mode', 'restore_is_away', 'human', 'et', 'pens', 'leg2', 'ok', 'score_port', 'score_save',
          'bytes', 'first_offset', 'runs', 'ticks', 'seconds', 'tail_ok', 'category', 'fields', 'error']
INPUT_GAP = re.compile(r'not served|not in the save|not in the replay|no saved record|missing|no pre document', re.I)
LOCK = threading.Lock()


# -- inputs ----------------------------------------------------------------------------------
def read_tsv(path):
    if not os.path.exists(path):
        return []
    with open(path, newline='') as f:
        return list(csv.DictReader(f, delimiter='\t'))


def members(save):
    return os.path.join(REPLAY, save, 'members')


def pre_docs():
    """save -> its whole_js.py pre documents (paths relative to ROOT): first
    the one `prepare` made (copy/acceptance/pre/<save>.json.gz, the one the
    run uses), then the sample's (copy/wholejs/*/pre.json.gz)."""
    out = defaultdict(list)
    if os.path.isdir(PRE):
        for n in sorted(os.listdir(PRE)):
            if n.endswith('.json.gz'):
                out[n[:-8]].append(os.path.relpath(os.path.join(PRE, n), ROOT))
    if not os.path.isdir(WHOLE):
        return out
    for d in sorted(os.listdir(WHOLE)):
        p = os.path.join(WHOLE, d, 'pre.json.gz')
        m = re.match(r'^(.*)-(\d+)-(auto|on|off)$', d)
        if m and os.path.exists(p):
            out[m.group(1)].append(os.path.relpath(p, ROOT))
    return out


_records = {}


def saved_record(save, aid):
    import replay_pkm
    if save not in _records:
        _records[save] = replay_pkm.stats_records(members(save))
    return _records[save].get(aid)


def restore_flag(save, aid, mode):
    import replay_pkm
    if mode == 'on':
        return True
    if mode == 'off':
        return False
    return not replay_pkm.archive_session(members(save), aid)    # whole_js.py pre's rule (P9-R1)


def select_rows(spec, per_save, seed=304):
    corpus = read_tsv(CORPUS)
    info = {(r['save'], r['id']): r for r in corpus}
    if spec == 'corpus':
        rows = [(r['save'], r['id'], 'auto') for r in corpus]
    elif spec == 'stratified':
        rng = random.Random(seed)
        by = defaultdict(list)
        for r in corpus:
            by[r['save']].append(r)
        rows = []
        for s in sorted(by):
            special = [r for r in by[s] if '1' in (r['human'], r['et'], r['pens'], r['leg2'])]
            rest = [r for r in by[s] if r not in special]
            pick = special + rng.sample(rest, min(per_save, len(rest)))
            rows += sorted(((r['save'], r['id'], 'auto') for r in pick), key=lambda k: int(k[1]))
    else:
        rows = [(r['save'], r['id'], r.get('restore') or 'auto') for r in read_tsv(spec)]
    return rows, info


# -- gates -----------------------------------------------------------------------------------
def shadow_count():
    out = subprocess.run(['ps', '-Ao', 'command'], capture_output=True, text=True).stdout
    return sum(1 for ln in out.splitlines() if SHADOW_RE.search(ln))


def gate(stop):
    waited = 0
    while not stop.is_set():
        free = shutil.disk_usage(ROOT).free / 2 ** 30
        n = shadow_count()
        if n == 0 and free >= MIN_FREE_GB:
            return
        if waited % 600 == 0:
            print(f'waiting: {n} shadow.py running, {free:.1f} GB free ({waited}s)', flush=True)
        time.sleep(30)
        waited += 30


# -- a node worker -----------------------------------------------------------------------------
class Worker:
    def __init__(self, src):
        self.src = src
        self.p = None

    def start(self):
        self.p = subprocess.Popen(['node', os.path.join(self.src, 'io', 'accept-run.js'), '--worker'],
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                  text=True, bufsize=1, cwd=ROOT)

    def run(self, task):
        if self.p is None or self.p.poll() is not None:
            self.start()
        timer = threading.Timer(TASK_TIMEOUT, self.p.kill)
        timer.start()
        try:
            self.p.stdin.write(json.dumps(task) + '\n')
            self.p.stdin.flush()
            line = self.p.stdout.readline()
        except (BrokenPipeError, OSError):
            line = ''
        finally:
            timer.cancel()
        if not line:
            self.stop()
            return {'ok': False, 'error': f'worker died or timed out ({TASK_TIMEOUT} s)', 'seconds': {'total': TASK_TIMEOUT}}
        return json.loads(line)

    def stop(self):
        if self.p is not None:
            try:
                self.p.kill()
                self.p.wait(5)
            except Exception:
                pass
            self.p = None


# -- one row ------------------------------------------------------------------------------------
def decode_fields(port, saved, cap=6):
    """Decoded fields where the port's record differs from the save's
    (stats_corpus.py field_diff's decoding: the port's pack given the save's
    last 4 bytes)."""
    import cm0304_matchstats as MS

    def flat(x, pre=''):
        if isinstance(x, dict):
            for k, v in x.items():
                yield from flat(v, f'{pre}.{k}' if pre else k)
        elif isinstance(x, list):
            for i, v in enumerate(x):
                yield from flat(v, f'{pre}[{i}]')
        else:
            yield pre, x
    try:
        want = dict(flat(MS.read_record(saved, 0)))
        got = dict(flat(MS.read_record(port[:STATS_RECORD] + saved[STATS_RECORD:], 0)))
    except Exception as e:
        return [f'(decode failed: {type(e).__name__}: {e})']
    diffs = [(k, got.get(k), want.get(k)) for k in sorted(set(got) | set(want)) if got.get(k) != want.get(k)]
    return [f'{k}: port {g} save {w}' for k, g, w in diffs[:cap]] + ([f'... {len(diffs)} fields'] if len(diffs) > cap else [])


def make_task(key, a, pres):
    save, aid, mode = key
    rec = saved_record(save, int(aid))
    if not pres.get(save):
        raise RuntimeError(f'no pre document for save {save} (whole_js.py pre once for it)')
    pre = pres[save][0]
    if not pre.startswith(os.path.relpath(PRE, ROOT)):
        raise RuntimeError(f'no prepared pre document for save {save} (accept_all.py prepare)')
    task = {'save': save, 'id': int(aid), 'pre': pre,
            'pkm': os.path.relpath(os.path.join(members(save), f'match_{aid}.pkm'), ROOT),
            'restore_is_away': bool(restore_flag(save, int(aid), mode)),
            'saved': rec.hex() if rec else None, 'keep_pack': bool(a.packs)}
    if a.corrupt_save_byte is not None and rec:
        b = bytearray(rec)
        b[a.corrupt_save_byte] ^= 0x01
        task['saved'] = b.hex()
    return task


def one(key, info, a, pres, worker):
    save, aid, mode = key
    t0 = time.time()
    row = {'save': save, 'id': aid, 'mode': mode}
    ci = info.get((save, aid), {})
    for c in ('human', 'et', 'pens', 'leg2'):
        row[c] = ci.get(c, '')
    task = None
    try:
        task = make_task(key, a, pres)
        res = worker.run(task)
    except Exception as e:
        res = {'ok': False, 'error': f'{type(e).__name__}: {e}'}
    row.update(restore_is_away=int(task['restore_is_away']) if task else '', ok=int(bool(res.get('ok'))),
               score_port=res.get('score_port', ''), score_save=res.get('score_save', ''),
               bytes=res.get('bytes', ''), first_offset=res.get('first_offset', ''),
               runs=' '.join(res.get('runs') or []), ticks=res.get('ticks', ''),
               seconds=round((res.get('seconds') or {}).get('total', time.time() - t0), 2),
               tail_ok='' if res.get('tail_ok') is None else int(res['tail_ok']),
               category=res.get('category', ''), error=(res.get('error') or '').replace('\t', ' ').replace('\n', ' '))
    if a.packs and res.get('pack'):
        os.makedirs(a.packs, exist_ok=True)
        with open(os.path.join(a.packs, f'{save}-{aid}-{mode}.hex'), 'w') as f:
            f.write(res['pack'] + f"\n{res.get('ticks')}\n")
    if not row['ok']:
        fields = []
        if res.get('pack') and task and task.get('saved'):
            fields = decode_fields(bytes.fromhex(res['pack']), bytes.fromhex(task['saved']))
        row['fields'] = ' ; '.join(fields[:3])
        if not a.no_keep:
            d = os.path.join(a.mismatch, f'{save}-{aid}-{mode}')
            os.makedirs(d, exist_ok=True)
            with open(os.path.join(d, 'task.json'), 'w') as f:
                json.dump(task, f, indent=1)
            with open(os.path.join(d, 'result.json'), 'w') as f:
                json.dump(res, f, indent=1)
            with open(os.path.join(d, 'fields.txt'), 'w') as f:
                f.write('\n'.join(fields) + '\n')
    return row


def append_row(path, row):
    with LOCK:
        new = not os.path.exists(path)
        with open(path, 'a', newline='') as f:
            w = csv.DictWriter(f, FIELDS, delimiter='\t', extrasaction='ignore')
            if new:
                w.writeheader()
            w.writerow(row)


def other_mode(row):
    return 'off' if str(row['restore_is_away']) == '1' else 'on'


def wants_retry(row):
    """An 'auto' row of a human club's match whose record differs (an
    ended match, not a gap): R1's rule applies, run the other mode."""
    return (row['mode'] == 'auto' and str(row['ok']) != '1' and str(row['human']) == '1'
            and str(row['bytes']) not in ('', '0'))


def run(a):
    a.results = os.path.abspath(a.results)
    a.src = os.path.abspath(a.src)
    pres = pre_docs()
    rows, info = select_rows(a.rows, a.per_save)
    done = {(r['save'], r['id'], r['mode']): r for r in read_tsv(a.results)}
    todo = [k for k in rows if k not in done]
    if not a.no_retry:
        for r in done.values():
            k2 = (r['save'], r['id'], other_mode(r))
            if wants_retry(r) and k2 not in done:
                todo.insert(0, k2)
    if a.limit is not None:
        todo = todo[:a.limit]
    jobs = max(1, min(a.jobs, MAX_JOBS))
    print(f'{len(done)} rows done, {len(todo)} to run, {jobs} workers, src {a.src}', flush=True)
    queue = list(todo)
    qlock = threading.Lock()
    stop = threading.Event()
    deadline = time.time() + a.hours * 3600 if a.hours else None
    stats = {'n': 0, 'ok': 0, 't0': time.time()}

    def take():
        with qlock:
            if stop.is_set() or (deadline and time.time() > deadline) or not queue:
                return None
            return queue.pop(0)

    def loop():
        w = Worker(a.src)
        try:
            while True:
                gate(stop)
                k = take()
                if k is None:
                    return
                row = one(k, info, a, pres, w)
                append_row(a.results, row)
                with qlock:
                    stats['n'] += 1
                    stats['ok'] += int(row['ok'])
                    if not a.no_retry and wants_retry(row):
                        queue.insert(0, (row['save'], row['id'], other_mode(row)))
                    n, el, total = stats['n'], time.time() - stats['t0'], stats['n'] + len(queue)
                mark = 'ok' if row['ok'] else f"DIFF {row['bytes']} @{row['first_offset']} {row['error'][:120]}"
                print(f"[{n}/{total} {el / n:.1f}s/row] {row['save']}/{row['id']}/{row['mode']} "
                      f"{row['score_port']} save {row['score_save']} {row['seconds']}s {mark}", flush=True)
        finally:
            w.stop()

    ts = [threading.Thread(target=loop, daemon=True) for _ in range(jobs)]
    for t in ts:
        t.start()
    try:
        for t in ts:
            while t.is_alive():
                t.join(1)
    except KeyboardInterrupt:
        stop.set()
        print('stopping after the matches in flight', flush=True)
        for t in ts:
            t.join()
    el = time.time() - stats['t0']
    print(f"RUN DONE: {stats['n']} rows in {el:.0f} s ({el / max(stats['n'], 1):.2f} s/row wall, {jobs} workers), "
          f"{stats['ok']} equal; {len(queue)} left", flush=True)
    summary(a.results)


# -- classification ---------------------------------------------------------------------------
def classify(rows):
    """(save, id) -> (class, detail) over a match's rows."""
    by = defaultdict(dict)
    for r in rows:
        by[(r['save'], r['id'])][r['mode']] = r
    out = {}
    for k, modes in by.items():
        first = modes.get('auto') or next(iter(modes.values()))
        if first['ok'] == '1':
            out[k] = ('equal', '')
            continue
        others = [r for m, r in modes.items() if r is not first]
        if any(r['ok'] == '1' for r in others):
            out[k] = ('R1' if first.get('leg2') == '1' else 'R1 outside leg2', f"equal with restore {others[0]['mode']}")
        elif first['error'] and INPUT_GAP.search(first['error']):
            out[k] = ('input gap', first['error'][:160])
        elif first['error']:
            out[k] = ('port gap', first['error'][:160])
        else:
            out[k] = ('engine divergence', f"{first['bytes']} bytes from {first['first_offset']}; {first['fields']}"
                      + ('' if others or first.get('human') != '1' else ' (other mode not run)'))
    return out


def summary(path):
    rows = read_tsv(path)
    if not rows:
        print('no rows')
        return
    cls = classify(rows)
    print(f'{len(rows)} rows, {len(cls)} matches; per class: ' + ', '.join(f'{c} {n}' for c, n in Counter(c for c, _ in cls.values()).most_common()))
    secs = sorted(float(r['seconds']) for r in rows if r['seconds'])
    if secs:
        print(f'seconds per match: median {secs[len(secs) // 2]:.1f}, mean {sum(secs) / len(secs):.1f}, max {secs[-1]:.1f}')
    bad_tail = [f"{r['save']}/{r['id']}" for r in rows if r['tail_ok'] == '0']
    print(f'save records without the trailing ffffffff: {len(bad_tail)} {" ".join(bad_tail[:10])}')
    per = defaultdict(Counter)
    for (s, i), (c, _) in cls.items():
        per[s][c] += 1
    print('per save:')
    for s in sorted(per):
        print(f'  {s}: ' + ', '.join(f'{c} {n}' for c, n in per[s].most_common()))
    info = {(r['save'], r['id']): r for r in rows if r['mode'] == 'auto'}
    for col in ('human', 'et', 'pens', 'leg2'):
        sel = [k for k in cls if info.get(k, {}).get(col) == '1']
        print(f"stratum {col}: {len(sel)} matches: " + ', '.join(f'{c} {n}' for c, n in Counter(cls[k][0] for k in sel).most_common()))
    for k, (c, d) in sorted(cls.items()):
        if c != 'equal':
            print(f'  {k[0]}/{k[1]}: {c}: {d}')


# -- prepare --------------------------------------------------------------------------------
def prepare(only=None):
    """One pre-match world per save of the corpus, in Unicorn, once
    (whole_js.py pre for the save's first corpus match, written to
    copy/acceptance/pre/<save>.json.gz). This is set-up, not the run: the
    world holds no match (the selftest checks that it agrees with every
    other pre document of the save). Each save in a child interpreter, one
    at a time, after the shadow gate."""
    corpus = read_tsv(CORPUS)
    first = {}
    for r in corpus:
        first.setdefault(r['save'], r['id'])
    os.makedirs(PRE, exist_ok=True)
    stop = threading.Event()
    code = (
        'import sys, os, types, shutil; sys.path.insert(0, sys.argv[1]); import whole_js; '
        'whole_js.OUT = sys.argv[2]; '
        'a = types.SimpleNamespace(save=sys.argv[3], id=int(sys.argv[4]), restore="auto"); '
        'whole_js.pre(a); '
        'src = os.path.join(sys.argv[2], f"{a.save}-{a.id}-auto", "pre.json.gz"); '
        'shutil.move(src, os.path.join(sys.argv[2], a.save + ".json.gz")); '
        'os.rmdir(os.path.dirname(src))')
    for s, aid in sorted(first.items()):
        if only and s not in only:
            continue
        if os.path.exists(os.path.join(PRE, s + '.json.gz')):
            continue
        gate(stop)
        t0 = time.time()
        p = subprocess.run([sys.executable, '-I', '-c', code, HERE, PRE, s, aid], capture_output=True, text=True, cwd=ROOT)
        print(f'{s}: pre world from match {aid}: exit {p.returncode} in {time.time() - t0:.0f} s'
              + (f' {p.stderr.strip()[-400:]}' if p.returncode else ''), flush=True)


# -- selftest ---------------------------------------------------------------------------------
def selftest():
    """The tool's assumptions about its inputs, without running a match:
    every save of the corpus has a pre document, and all pre documents of
    a save agree apart from id, pkm and restore_is_away; the restore rule
    agrees with each pre document's own decision; a record's decoder sees
    a flipped byte."""
    import gzip
    pres = pre_docs()
    corpus = read_tsv(CORPUS)
    fails = 0
    for s in sorted({r['save'] for r in corpus}):
        if not pres.get(s):
            print(f'FAIL {s}: no pre document')
            fails += 1
            continue
        base = None
        for p in pres[s]:
            with gzip.open(os.path.join(ROOT, p), 'rt') as f:
                d = json.load(f)
            want = restore_flag(s, int(d['id']), d['restore'])
            if bool(d['restore_is_away']) != bool(want):
                print(f'FAIL {p}: restore_is_away {d["restore_is_away"]}, rule {want}')
                fails += 1
            for k in ('id', 'pkm', 'restore_is_away', 'restore'):
                d.pop(k, None)
            if 'database_lists' not in d and base is not None:
                d['database_lists'] = base.get('database_lists')     # made before P3-A2 added them
            if base is None:
                if not p.startswith(os.path.relpath(PRE, ROOT)):
                    print(f'FAIL {s}: no prepared pre document (accept_all.py prepare)')
                    fails += 1
                base = d
            elif d != base:
                diff = [k for k in set(d) | set(base) if d.get(k) != base.get(k)]
                print(f'FAIL {p}: differs from {pres[s][0]} in {diff}')
                fails += 1
        print(f'{s}: {len(pres[s])} pre documents agree' if base is not None else '')
    rec = saved_record('222', 1051)
    b = bytearray(rec)
    b[100] ^= 1
    f = decode_fields(bytes(b), rec)
    print(f'decoder on byte 100 flipped: {f[:2]}')
    if not f:
        fails += 1
    print('SELFTEST ' + ('OK' if not fails else f'FAILED ({fails})'))
    return 1 if fails else 0


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    sub = ap.add_subparsers(dest='cmd')
    r = sub.add_parser('run')
    r.add_argument('--rows', default='corpus')
    r.add_argument('--per-save', type=int, default=50)
    r.add_argument('--jobs', type=int, default=4)
    r.add_argument('--hours', type=float)
    r.add_argument('--limit', type=int)
    r.add_argument('--results', default=RESULTS)
    r.add_argument('--src', default=os.path.join(ROOT, 'src'))
    r.add_argument('--corrupt-save-byte', type=int)
    r.add_argument('--packs')
    r.add_argument('--mismatch', default=MISMATCH)
    r.add_argument('--no-retry', action='store_true')
    r.add_argument('--no-keep', action='store_true')
    s = sub.add_parser('summary')
    s.add_argument('--results', default=RESULTS)
    sub.add_parser('selftest')
    pp = sub.add_parser('prepare')
    pp.add_argument('saves', nargs='*')
    a = ap.parse_args(argv)
    if a.cmd == 'run':
        run(a)
        return 0
    if a.cmd == 'summary':
        summary(a.results)
        return 0
    if a.cmd == 'selftest':
        return selftest()
    if a.cmd == 'prepare':
        prepare(set(a.saves) or None)
        return 0
    ap.print_help()
    return 2


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
