"""Acceptance corpus A1: "replay equals saved result" over many real matches.

For each (save, archive id) with both a match_<id>.pkm and a record in the
save's match_stats_dt.cmt:
  1. replay the archive to full time in Unicorn (4.1.5), run the game's
     post-match step and store the end state (the same snapshot as
     groups_p3m13.py snap, plus the MATCH_TEAM +0x27 restore mode), in a
     child process;
  2. run tools/match-oracle/stats_e2e.js on the snapshot: our port packs
     MATCH_STATS from that end state;
  3. append one row to copy/acceptance/stats-corpus.tsv: replay score and
     ticks, bytes where the original's pack differs from the save's record,
     where the port differs from the original, where the port differs from
     the save (first 3806 bytes), seconds, error.

Resumable: a (save, id, restore) already in the TSV is skipped. One match at
a time, and none while another stream's shadow.py runs. Stops when the data
volume has less than MIN_FREE_GB free. Snapshots go to copy/acceptance/snaps/;
once they pass SNAP_BUDGET_GB in total, a snapshot whose three diffs are all
zero is deleted after use (differing ones are kept for diagnosis).

  stats_corpus.py list                    every candidate with its strata
                                          -> copy/acceptance/corpus.tsv
  stats_corpus.py sample                  stratified picks (every save; human
                                          and AI clubs; with and without extra
                                          time; a second leg; the R1 matches
                                          with +0x27 restored)
                                          -> copy/acceptance/sample.tsv
  stats_corpus.py run [--picks F | --all] [--hours H] [--limit N]
  stats_corpus.py summary                 counts over the results TSV
  stats_corpus.py fields <save> <id> <restore>
                                          decoded fields where a kept snapshot's
                                          packs differ from the save's record

Run with copy/venv-oracle/bin/python -I.
"""
import argparse
import base64
import csv
import gzip
import json
import os
import random
import re
import shutil
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from machine import ROOT                                  # noqa: E402

REPLAY = os.path.join(ROOT, 'copy', 'replay')
OUT = os.path.join(ROOT, 'copy', 'acceptance')
SNAPS = os.path.join(OUT, 'snaps')
RESULTS = os.path.join(OUT, 'stats-corpus.tsv')
CORPUS = os.path.join(OUT, 'corpus.tsv')
SAMPLE = os.path.join(OUT, 'sample.tsv')
PY = os.path.join(ROOT, 'copy', 'venv-oracle', 'bin', 'python')
E2E = os.path.join(HERE, 'stats_e2e.js')

MIN_FREE_GB = 6
SNAP_BUDGET_GB = 10
SNAP_TIMEOUT = 1800                                       # seconds per replay
FIELDS = ['save', 'id', 'restore', 'score', 'save_score', 'frames',
          'orig_vs_save', 'port_vs_orig', 'port_vs_save', 'seconds', 'error',
          'human', 'et', 'leg2', 'is_away_restored', 'diff_runs', 'port_first']
R1 = [('Roma', 50), ('liverpool', 112)]                   # plan 9.1 R1


# -- candidates ---------------------------------------------------------------------

def saves():
    out = []
    for s in sorted(os.listdir(REPLAY)):
        mem = os.path.join(REPLAY, s, 'members')
        if os.path.exists(os.path.join(mem, 'match_stats_dt.cmt')):
            out.append(s)
    return out


def candidates():
    """Rows: save, id, human (the game played it in a session: a human club),
    et (extra time), pens, leg2 (second leg of a two-legged tie), category."""
    import replay_pkm
    rows = []
    for s in saves():
        mem = os.path.join(REPLAY, s, 'members')
        pk = sorted(int(n[6:-4]) for n in os.listdir(mem) if n.startswith('match_') and n.endswith('.pkm'))
        if not pk:
            continue
        recs = replay_pkm.stats_records(mem)
        ms = replay_pkm.save_matches(mem) or {}
        for aid in pk:
            if aid not in recs:
                continue
            m = ms.get(aid)
            sc = m['score'] if m else {}
            rows.append({
                'save': s, 'id': aid,
                'human': int(bool(replay_pkm.played_in_session(mem, aid))) if m else '',
                'et': int(sc.get('et') is not None) if m else '',
                'pens': int(sc.get('pens') is not None) if m else '',
                'leg2': int(sc.get('first_leg') is not None) if m else '',
                'category': m['category'] if m else '',
            })
    return rows


def write_tsv(path, rows, fields):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', newline='') as f:
        w = csv.DictWriter(f, fields, delimiter='\t', extrasaction='ignore')
        w.writeheader()
        w.writerows(rows)


def read_tsv(path):
    if not os.path.exists(path):
        return []
    with open(path, newline='') as f:
        return list(csv.DictReader(f, delimiter='\t'))


def load_candidates():
    if not os.path.exists(CORPUS):
        write_tsv(CORPUS, candidates(), ['save', 'id', 'human', 'et', 'pens', 'leg2', 'category'])
    return read_tsv(CORPUS)


def sample(seed=304):
    """Per save: one match in each (human, extra time) cell that has one,
    preferring a penalty shoot-out in the extra-time cells; one second leg
    without extra time if none was picked; then the R1 matches with +0x27
    restored, and the two M13 matches."""
    r = random.Random(seed)
    cands = load_candidates()
    by_save = {}
    for c in cands:
        by_save.setdefault(c['save'], []).append(c)
    picks = []
    for s, cs in by_save.items():
        chosen = []
        for h in ('0', '1'):
            for et in ('0', '1'):
                cell = [c for c in cs if c['human'] == h and c['et'] == et]
                if et == '1' and any(c['pens'] == '1' for c in cell) and h == '0':
                    cell = [c for c in cell if c['pens'] == '1']
                if cell:
                    chosen.append(r.choice(cell))
        if not any(c['leg2'] == '1' for c in chosen):
            cell = [c for c in cs if c['leg2'] == '1' and c['et'] == '0']
            if cell:
                chosen.append(r.choice(cell))
        picks += [{'save': s, 'id': c['id'], 'restore': 'auto'} for c in chosen]
    for s, aid in [('222', 1051), ('Brescia-20230101', 203)]:
        picks.append({'save': s, 'id': str(aid), 'restore': 'auto'})
    for s, aid in R1:
        picks.append({'save': s, 'id': str(aid), 'restore': 'auto'})
        picks.append({'save': s, 'id': str(aid), 'restore': 'on'})
    seen, out = set(), []
    for p in picks:
        k = (p['save'], str(p['id']), p['restore'])
        if k not in seen:
            seen.add(k)
            out.append(p)
    write_tsv(SAMPLE, out, ['save', 'id', 'restore'])
    return out


# -- one match ------------------------------------------------------------------------

def snap_file(save, aid, restore):
    return os.path.join(SNAPS, f'snap-{save}-{aid}-{restore}.json.gz')


def snap(save, aid, restore, path):
    """groups_p3m13.snap with the +0x27 restore mode and our own path."""
    import oracle_lib
    import replay_pkm
    import groups_p3m13 as M13
    from machine import HEAP
    oracle_lib.set_target('4.1.5')
    members = os.path.join(REPLAY, save, 'members')
    pkm = os.path.join(members, f'match_{aid}.pkm')
    t0 = time.time()
    base = M13.startup_image()
    mode = {'auto': 'auto', 'on': True, 'off': False}[restore]
    rp, m = replay_pkm.build_match(None, pkm, '4.1.5', restore_is_away=mode)
    driver = rp.run(m)
    res = rp.result(m)
    rp.after_match(m, aid)
    mc = rp.mc
    image = mc.read(oracle_lib.IMAGE_LO, oracle_lib.IMAGE_HI - oracle_lib.IMAGE_LO)
    db = rp.db
    doc = {
        'save': save, 'id': aid, 'match': m, 'stats': mc.u32(m + 0x90),
        'driver': driver, 'result': res, 'restore': restore,
        'session': rp.session, 'is_away_restored': rp.is_away_restored,
        'heap': base64.b64encode(gzip.compress(mc.read(HEAP, mc.brk - HEAP))).decode(),
        'brk': mc.brk,
        'sizes': sorted([a, n] for a, n in mc.sizes.items()),
        'image_changes': oracle_lib.diff(base, image, oracle_lib.IMAGE_LO),
        'standin': [db.OBJECTS, base64.b64encode(gzip.compress(mc.read(db.OBJECTS, db.brk - db.OBJECTS))).decode()],
    }
    rec = rp.stats_record(m)
    saved = replay_pkm.stats_records(members).get(aid)
    doc['packed'] = rec.hex()
    doc['saved'] = saved.hex() if saved else None
    doc['diff_runs'] = replay_pkm.compare_stats(rec, saved) if saved else None
    doc['seconds'] = round(time.time() - t0, 1)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + '.tmp'
    with gzip.open(tmp, 'wt') as f:
        json.dump(doc, f)
    os.replace(tmp, path)


E2E_RE = re.compile(r'port (\d+) bytes; vs original pack: (\d+) bytes differ(?: first ([\d,]+))?; '
                    r'vs save record \(first 3806 of (\d+)\): (\d+) bytes differ(?: first ([\d,]+))?; '
                    r'original vs save: (\d+) bytes differ')


def e2e(path):
    p = subprocess.run(['node', E2E, path], capture_output=True, text=True, timeout=600)
    m = E2E_RE.search(p.stdout)
    if p.returncode or not m:
        raise RuntimeError(f'stats_e2e: rc {p.returncode}: {(p.stderr or p.stdout).strip()[-300:]}')
    return {'port_len': int(m[1]), 'port_vs_orig': int(m[2]), 'port_first': m[3] or m[6] or '',
            'port_vs_save': int(m[5]), 'orig_vs_save': int(m[7])}


def one(row, info):
    save, aid, restore = row['save'], int(row['id']), row['restore']
    out = {'save': save, 'id': aid, 'restore': restore, 'error': ''}
    for k in ('human', 'et', 'leg2'):
        out[k] = info.get(k, '')
    path = snap_file(save, aid, restore)
    t0 = time.time()
    try:
        if not os.path.exists(path):
            log = os.path.join(OUT, 'logs', f'{save}-{aid}-{restore}.log')
            os.makedirs(os.path.dirname(log), exist_ok=True)
            with open(log, 'w') as lf:
                p = subprocess.run([PY, '-I', os.path.abspath(__file__), 'snap1', save, str(aid), restore, path],
                                   stdout=lf, stderr=subprocess.STDOUT, timeout=SNAP_TIMEOUT)
            if p.returncode:
                tail = open(log).read().strip().splitlines()[-1:] or ['']
                raise RuntimeError(f'snap rc {p.returncode}: {tail[0][-300:]}')
        with gzip.open(path, 'rt') as f:
            doc = json.load(f)
        res = doc['result']
        out['score'] = '%d-%d' % tuple(res['score'])
        saved = bytes.fromhex(doc['saved']) if doc['saved'] else b''
        out['save_score'] = '%d-%d' % (saved[5], saved[11]) if saved else ''
        out['frames'] = res['tick']
        out['is_away_restored'] = int(doc['is_away_restored'])
        out['diff_runs'] = ' '.join(f'{a}-{b}' for a, b in (doc['diff_runs'] or []))
        out.update(e2e(path))
    except subprocess.TimeoutExpired:
        out['error'] = f'timeout after {SNAP_TIMEOUT}s'
    except Exception as e:                                # noqa: BLE001 (recorded per row)
        out['error'] = f'{type(e).__name__}: {e}'.replace('\t', ' ').replace('\n', ' ')[:400]
    out['seconds'] = round(time.time() - t0, 1)
    clean = not out['error'] and out.get('orig_vs_save') == 0 and out.get('port_vs_orig') == 0 \
        and out.get('port_vs_save') == 0
    if os.path.exists(path) and (out['error'] and 'snap rc' not in out['error'] or clean) \
            and dir_gb(SNAPS) > SNAP_BUDGET_GB:
        os.remove(path)
    return out


# -- the run ---------------------------------------------------------------------------

def free_gb():
    return shutil.disk_usage(ROOT).free / 2 ** 30


def dir_gb(d):
    if not os.path.isdir(d):
        return 0
    return sum(os.path.getsize(os.path.join(d, n)) for n in os.listdir(d)) / 2 ** 30


SHADOW_RE = re.compile(r'^\S*[Pp]ython\S*(?: -\S+)* \S*shadow\.py\b')


def shadow_running():
    """Python processes running shadow.py. The plain test (ps -Ao command |
    grep -c '[s]hadow\\.py') also counts any shell whose command line merely
    names shadow.py, including a shell that is itself waiting on that test,
    and then never clears; only an interpreter whose script is shadow.py
    counts here."""
    p = subprocess.run(['ps', '-Ao', 'command'], capture_output=True, text=True)
    return sum(1 for ln in p.stdout.splitlines() if SHADOW_RE.search(ln))


def wait_shadow():
    waited = 0
    while shadow_running():
        if waited % 600 == 0:
            print(f'  waiting: shadow.py running ({waited}s)', flush=True)
        time.sleep(30)
        waited += 30
    return waited


def done_keys():
    return {(r['save'], r['id'], r['restore']) for r in read_tsv(RESULTS)}


def append_row(row):
    new = not os.path.exists(RESULTS)
    os.makedirs(OUT, exist_ok=True)
    with open(RESULTS, 'a', newline='') as f:
        w = csv.DictWriter(f, FIELDS, delimiter='\t', extrasaction='ignore')
        if new:
            w.writeheader()
        w.writerow(row)


def run(picks, hours=None, limit=None):
    info = {(c['save'], c['id']): c for c in load_candidates()}
    done = done_keys()
    todo = [p for p in picks if (p['save'], str(p['id']), p['restore']) not in done]
    print(f'{len(todo)} to do ({len(picks) - len(todo)} already in {RESULTS})', flush=True)
    t_start = time.time()
    n = 0
    for p in todo:
        if hours and time.time() - t_start > hours * 3600:
            print(f'stopping: {hours} h budget used', flush=True)
            break
        if limit and n >= limit:
            break
        wait_shadow()
        if free_gb() < MIN_FREE_GB:
            print(f'stopping: {free_gb():.1f} GB free (< {MIN_FREE_GB})', flush=True)
            break
        row = one(p, info.get((p['save'], str(p['id'])), {}))
        append_row(row)
        n += 1
        print(f"{row['save']:>22} {row['id']:>5} {row['restore']:>4}  {row.get('score', '?'):>5} "
              f"save {row.get('save_score', '?'):>5}  orig/save {row.get('orig_vs_save', '-')} "
              f"port/orig {row.get('port_vs_orig', '-')} port/save {row.get('port_vs_save', '-')}  "
              f"{row['seconds']}s {row['error']}", flush=True)
    print(f'done {n} this run; {len(done_keys())} rows in {RESULTS}', flush=True)


def summary():
    rows = read_tsv(RESULTS)
    err = [r for r in rows if r['error']]
    ok = [r for r in rows if not r['error']]
    exact = [r for r in ok if r['orig_vs_save'] == r['port_vs_orig'] == r['port_vs_save'] == '0']
    print(f'{len(rows)} rows: {len(exact)} all three exact, {len(ok) - len(exact)} with a diff, {len(err)} errors')
    for k in ('orig_vs_save', 'port_vs_orig', 'port_vs_save'):
        print(f'  {k} nonzero: {sum(r[k] != "0" for r in ok)}')
    for col in ('human', 'et', 'leg2', 'restore'):
        for v in sorted({r[col] for r in rows}):
            sub = [r for r in rows if r[col] == v]
            print(f'  {col}={v!r}: {sum(r in exact for r in sub)}/{len(sub)} exact')
    for r in rows:
        if r not in exact:
            print(f"  {r['save']} {r['id']} {r['restore']}: score {r['score']} save {r['save_score']} "
                  f"orig/save {r['orig_vs_save']} port/orig {r['port_vs_orig']} port/save {r['port_vs_save']} "
                  f"runs {r['diff_runs']} port first {r['port_first']} {r['error']}")


def field_diff(save, aid, restore):
    """Decoded fields (tools/cm0304_matchstats.py read_record) where the
    original's pack and the port's pack differ from the save's record. Each
    pack is given the save's last 4 bytes (written when the record is
    filed, not by the pack)."""
    sys.path.insert(0, os.path.join(ROOT, 'tools'))
    import cm0304_matchstats as MS
    path = snap_file(save, aid, restore)
    with gzip.open(path, 'rt') as f:
        doc = json.load(f)
    saved = bytes.fromhex(doc['saved'])
    p = subprocess.run(['node', '-e', '''
const fs=require('fs'),zlib=require('zlib');const ROOT=process.argv[2];
const {Mem}=require(ROOT+'/src/core/mem.js');const SW=require(ROOT+'/src/io/stats-world.js');
const doc=JSON.parse(zlib.gunzipSync(fs.readFileSync(process.argv[1])));
const m=Mem.from(0x10000000,zlib.gunzipSync(Buffer.from(doc.heap,'base64')),0x100000);
const img=new Uint8Array(fs.readFileSync(ROOT+'/copy/fixtures/match/image-4.1.5.bin'));
for(const [a,hx] of doc.image_changes) img.set(Buffer.from(hx,'hex'),a-0x00ab5000);
m.addSegment(0x00ab5000,img);
m.addSegment(doc.standin[0],new Uint8Array(zlib.gunzipSync(Buffer.from(doc.standin[1],'base64'))));
process.stdout.write(Buffer.from(SW.packStatsRecord(m,doc.match)).toString('hex'));''', path, ROOT],
                       capture_output=True, text=True, check=True)
    packs = {'original': bytes.fromhex(doc['packed']), 'port': bytes.fromhex(p.stdout)}

    def flat(x, pre=''):
        if isinstance(x, dict):
            for k, v in x.items():
                yield from flat(v, f'{pre}.{k}' if pre else k)
        elif isinstance(x, list):
            for i, v in enumerate(x):
                yield from flat(v, f'{pre}[{i}]')
        else:
            yield pre, x
    want = dict(flat(MS.read_record(saved, 0)))
    out = {}
    for name, rec in packs.items():
        rec = rec[:len(saved) - 4] + saved[len(rec):]
        got = dict(flat(MS.read_record(rec, 0)))
        out[name] = [(k, got.get(k), want.get(k)) for k in sorted(set(got) | set(want))
                     if got.get(k) != want.get(k)]
    return out


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    sub = ap.add_subparsers(dest='cmd')
    sub.add_parser('list')
    sp = sub.add_parser('sample')
    sp.add_argument('--seed', type=int, default=304)
    rp = sub.add_parser('run')
    g = rp.add_mutually_exclusive_group(required=True)
    g.add_argument('--picks', help='TSV with save, id, restore (e.g. copy/acceptance/sample.tsv)')
    g.add_argument('--all', action='store_true', help='every candidate in corpus.tsv (restore auto)')
    rp.add_argument('--hours', type=float)
    rp.add_argument('--limit', type=int)
    s1 = sub.add_parser('snap1')
    for a in ('save', 'id', 'restore', 'path'):
        s1.add_argument(a)
    sub.add_parser('summary')
    fp = sub.add_parser('fields')
    for x in ('save', 'id', 'restore'):
        fp.add_argument(x)
    a = ap.parse_args(argv)
    if a.cmd == 'list':
        rows = candidates()
        write_tsv(CORPUS, rows, ['save', 'id', 'human', 'et', 'pens', 'leg2', 'category'])
        print(f'{len(rows)} candidates -> {CORPUS}')
    elif a.cmd == 'sample':
        out = sample(a.seed)
        print(f'{len(out)} picks -> {SAMPLE}')
    elif a.cmd == 'run':
        picks = read_tsv(a.picks) if a.picks else \
            [{'save': c['save'], 'id': c['id'], 'restore': 'auto'} for c in load_candidates()]
        run(picks, a.hours, a.limit)
    elif a.cmd == 'snap1':
        snap(a.save, int(a.id), a.restore, a.path)
    elif a.cmd == 'summary':
        summary()
    elif a.cmd == 'fields':
        for name, diffs in field_diff(a.save, int(a.id), a.restore).items():
            print(f'{name} vs save: {len(diffs)} fields differ')
            for k, got, want in diffs:
                print(f'  {k}: {got!r} (save {want!r})')
    else:
        ap.print_help()


if __name__ == '__main__':
    main(sys.argv[1:])
