"""W1-D3: run w1d_mutate.js's mutants with two node processes at a time
(each mutant still in its own fresh process: w1d_mutate.js --only N
--child), for the coverage-driven mode (--cov, tools/game-oracle/
w1d_cov.js). Run it in the frozen copy, like w1d_mutate.js.

    python -I tools/game-oracle/w1d_mutrun.py --file src/game/game-load.js --cov cov.json
        [--from N --to M | --ids f] [--jobs 2] [--timeout 300] [--budget seconds]

Prints "#id line: text => result" as w1d_mutate.js does, in id order of
completion; stops starting new mutants after --budget seconds.
"""
import argparse
import os
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
MUT = os.path.join(HERE, 'w1d_mutate.js')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--file', required=True)
    ap.add_argument('--cov', required=True)
    ap.add_argument('--from', dest='lo', type=int, default=0)
    ap.add_argument('--to', dest='hi', type=int, default=10 ** 9)
    ap.add_argument('--ids')
    ap.add_argument('--jobs', type=int, default=2)
    ap.add_argument('--timeout', type=int, default=300)
    ap.add_argument('--budget', type=int, default=10 ** 9)
    a = ap.parse_args()
    lst = subprocess.run(['node', MUT, '--file', a.file, '--list'], capture_output=True, text=True, check=True).stdout
    muts = {}
    for line in lst.splitlines():
        i, ln, show = line.split('\t', 2)
        muts[int(i)] = show
    if a.ids:
        ids = [int(x) for x in open(a.ids).read().split()]
    else:
        ids = [i for i in sorted(muts) if a.lo <= i <= a.hi]
    t0 = time.time()
    run = []           # (id, proc, start)
    tally = {}
    todo = list(ids)
    while todo or run:
        while todo and len(run) < a.jobs and time.time() - t0 < a.budget:
            i = todo.pop(0)
            p = subprocess.Popen(['node', '--max-old-space-size=2500', MUT, '--file', a.file, '--only', str(i), '--child',
                                  '--cov', a.cov], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
            run.append((i, p, time.time()))
        if not run:
            break
        time.sleep(0.05)
        for r in list(run):
            i, p, st = r
            if p.poll() is None and time.time() - st < a.timeout:
                continue
            if p.poll() is None:
                p.kill()
                p.communicate()
                res = 'timeout'
            else:
                out, err = p.communicate()
                m = [x for x in out.splitlines() if x.startswith('RESULT ')]
                res = m[0][7:] if m else 'error ' + (err.strip().splitlines() or [''])[-1][:200]
            run.remove(r)
            k = res.split(' ')[0]
            tally[k] = tally.get(k, 0) + 1
            print(f'#{i} {muts[i]} => {res}', flush=True)
    left = len(todo)
    print('summary', tally, 'not started', left, 'seconds', round(time.time() - t0), flush=True)


if __name__ == '__main__':
    main()
