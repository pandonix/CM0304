"""W1-D2: a call-level trace of the whole load-game (both calls of GAME's
load 0043bb30 on save 222), sampled, for the leg-D functions that run
outside the steps W1-D traced one by one.

Runs w0.load exactly (boot, then the load calls) with w1d_trace's hooks
installed at the first load call, on the functions given (default: the
ledger rows of tools/game-oracle/ledger-w1d.tsv that are not
fn-verified). A function called many times is sampled: its first FIRST
calls, then about SPREAD more spread over the load (every k-th call, k
from its count in copy/game-oracle/heapmap/load-calls.tsv), so that the
samples come from every part of the load that uses it.

Output (copy/, gitignored): copy/game-oracle/w1d/<name>.trace and
<name>.json, read by src/test/game-w1d.test.js like the step traces.

  copy/venv-oracle/bin/python -I tools/game-oracle/w1d_load.py [--name load] [--first 25] [--spread 25]
"""
import argparse
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import gamevm                                  # noqa: E402
import machine                                 # noqa: E402
import w0                                      # noqa: E402
import w1d_trace as wt                         # noqa: E402

LEDGER = os.path.join(HERE, 'ledger-w1d.tsv')
COUNTS = os.path.join(gamevm.OUT, 'heapmap', 'load-calls.tsv')


def todo_functions():
    out = set()
    for line in open(LEDGER):
        if line[:1] == '#' or line.startswith('address'):
            continue
        r = line.rstrip('\n').split('\t')
        if r[4] != 'fn-verified' and r[4] != 'step-verified':
            out.add(int(r[0], 16))
    return out


def load_counts():
    out = {}
    for line in open(COUNTS):
        r = line.split('\t')
        if r[0] != 'entry':
            out[int(r[0], 16)] = int(r[3])
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--save', default='222')
    ap.add_argument('--name', default='load')
    ap.add_argument('--first', type=int, default=25)
    ap.add_argument('--spread', type=int, default=25)
    ap.add_argument('--funcs', help='comma-separated hex addresses (default: ledger rows not verified)')
    ap.add_argument('--stack', type=lambda x: int(x, 0), default=0x60000, help='stack recorded below the load call')
    a = ap.parse_args()
    funcs = {int(x, 16) for x in a.funcs.split(',')} if a.funcs else todo_functions()
    counts = load_counts()
    stride = {f: max(1, counts.get(f, 0) // max(1, a.spread)) for f in funcs}

    def want(f, n):
        return n <= a.first or n % stride[f] == 0 and n // stride[f] <= a.spread

    os.makedirs(wt.OUTD, exist_ok=True)
    state = {}
    real_call_long = gamevm.GameVM.call_long

    def call_long(self, addr, *x, **k):
        if addr == w0.LOAD_GAME and 'hooks' not in state:
            top = machine.STACK + machine.STACK_SIZE - 0x100
            tr = wt.Tracer(self, os.path.join(wt.OUTD, a.name + '.trace'), top + 0x10000 - a.stack)
            state['tr'] = tr
            state['hooks'] = wt.Hooks(self, tr, funcs, want)
        return real_call_long(self, addr, *x, **k)
    gamevm.GameVM.call_long = call_long
    run_dir = os.path.join(wt.OUTD, 'load-run')
    os.makedirs(run_dir, exist_ok=True)
    w0.out_dir = lambda save: run_dir            # never touch W0's own files
    t = time.time()
    mc, log = w0.load(a.save)
    gamevm.GameVM.call_long = real_call_long
    state['tr'].close()
    res = state['hooks'].result({'save': a.save, 'whole_load': True, 'first': a.first, 'spread': a.spread,
                                 'stopped': log.get('stopped'), 'load_calls': log.get('load_calls')})
    res['seconds'] = round(time.time() - t, 1)
    res['hooked'] = sorted(f'{f:08x}' for f in funcs)
    wt.save_result(a.name, res)
    print(json.dumps({k: v for k, v in res.items() if k not in ('calls', 'calls_made', 'hooked')}, indent=1))
    print(len(res['calls']), 'functions recorded')


if __name__ == '__main__':
    main()
