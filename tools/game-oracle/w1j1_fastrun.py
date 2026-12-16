"""W1-J1: run whole-file mutants through w1j1_fast.js, a fresh node process
per mutant, at most two at a time, within a time budget (for heavy.sh).

    w1j1_fastrun.py --root <frozen copy> --file src/game/game-rules-x.js
                    --out <results.tsv> [--from N] [--to M] [--ids f]
                    [--minutes 55] [--jobs 2] [--heap 2500] [--shard k/n]

Under heavy-par.sh (one line per shard, --jobs 1 --heap 1300) the shards
k/n take the ids whose position in the list is k mod n, each shard to its
own --out file.

Run it on a frozen copy of the tree (CLAUDE.md). Results are appended to
--out as "id<TAB>result<TAB>seconds"; ids already there are skipped, so a
chunk can be resumed. A child that runs out of time is "timeout" and one
that dies without a result is "error ...": both stay open until re-run
alone in a fresh process.
"""
import argparse
import os
import subprocess
import sys
import time


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--root', required=True)
    ap.add_argument('--file', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--from', dest='lo', type=int, default=0)
    ap.add_argument('--to', dest='hi', type=int, default=10 ** 9)
    ap.add_argument('--ids')
    ap.add_argument('--minutes', type=float, default=55)
    ap.add_argument('--jobs', type=int, default=2)
    ap.add_argument('--timeout', type=int, default=300)
    ap.add_argument('--heap', type=int, default=2500)
    ap.add_argument('--shard')
    a = ap.parse_args()
    tool = os.path.join(a.root, 'tools/game-oracle/w1j1_fast.js')
    count = subprocess.run(['node', os.path.join(a.root, 'tools/game-oracle/w1j1_mutate.js'), '--file',
                            os.path.join(a.root, a.file), '--count'], capture_output=True, text=True).stdout
    n = int(count.split()[1])
    if a.ids:
        ids = [int(x) for x in open(a.ids).read().split()]
    else:
        ids = list(range(max(a.lo, 0), min(a.hi, n - 1) + 1))
    if a.shard:
        k, nsh = (int(x) for x in a.shard.split('/'))
        ids = ids[k::nsh]
    done = set()
    if os.path.exists(a.out):
        for line in open(a.out):
            if line.strip():
                done.add(int(line.split('\t')[0]))
    todo = [i for i in ids if i not in done]
    t_end = time.time() + 60 * a.minutes
    running = {}
    out = open(a.out, 'a')
    tally = {}
    while todo or running:
        while todo and len(running) < a.jobs and time.time() < t_end:
            i = todo.pop(0)
            p = subprocess.Popen(['node', f'--max-old-space-size={a.heap}', tool, '--file', os.path.join(a.root, a.file),
                                  '--only', str(i)], cwd=a.root, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                 text=True)
            running[p] = (i, time.time())
        if not running:
            break
        time.sleep(0.05)
        for p in list(running):
            i, t0 = running[p]
            rc = p.poll()
            if rc is None and time.time() - t0 < a.timeout:
                continue
            if rc is None:
                p.kill()
                p.communicate()
                res = 'timeout'
            else:
                so, se = p.communicate()
                m = [x for x in so.splitlines() if x.startswith('RESULT ')]
                res = m[0][7:] if m else 'error ' + ((se.strip().splitlines() or ['?'])[-1])[:120]
            del running[p]
            out.write(f'{i}\t{res}\t{time.time() - t0:.1f}\n')
            out.flush()
            k = res.split(' ')[0]
            tally[k] = tally.get(k, 0) + 1
    print('done', len(ids) - len(todo), 'left', len(todo), tally)
    sys.exit(0)


if __name__ == '__main__':
    main()
