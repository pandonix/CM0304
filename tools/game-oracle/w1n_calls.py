"""W1-N0: which original functions each load step runs (save 222 by default).

Runs w0.load (start-up + load-game 0043bb30) as w1a_steps.py does, with the
same step points (w1a_steps.Stepper's call-site hooks, folded into range
hooks as w1s_steps.py does), but records no snapshots: each pre/post point
only opens or closes a step. A block hook over the exe's code (as
calltrace.CallCounter) counts every function entry from the first
load-game call on, attributed to the innermost open step (its pre record
number), or to -1 outside every step (the step functions' own bodies at
top level, i.e. 0043bb30 between steps).

The pre records are keyed as w1s_steps.js keys them (call/callee#k, k-th
pre at that call site with that callee), and the order of (call, callee)
pairs is checked against copy/game-oracle/steps/<save>/index.json, so the
keys are the ones of the step snapshots and of w1s-base222.tsv.

Output (save-derived, gitignored): copy/game-oracle/w1n/calls-<save>.json
  {records: [{n, kind, func, call, callee, pass, pre, key, parent}],
   per_step: {n or -1: {entry hex: entries}}, check: {...}}

  heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w1n_calls.py --save 222
"""
import argparse
import collections
import json
import os
import sys
import time

from unicorn import UC_HOOK_BLOCK

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import calltrace                  # noqa: E402
import gamevm                     # noqa: E402
import w0                         # noqa: E402
import w1a_steps                  # noqa: E402
import w1s_steps                  # noqa: E402
import where                      # noqa: E402

OUT = os.path.join(gamevm.OUT, 'w1n')


class Recorder(w1a_steps.Stepper):
    """Stepper's call-site logic, points without snapshots."""

    def __init__(self):            # no snapshot directory
        self.index = []
        self.pending = {}
        self.passno = 0
        self.small = w1a_steps.SMALL
        self.stack = []            # open pre record numbers, innermost last
        self.per = collections.defaultdict(collections.Counter)
        self.entries = set(where.table()[0])
        self.unclosed = []

    def point(self, mc, meta):
        k = len(self.index)
        m = {x: meta.get(x) for x in ('kind', 'func', 'call', 'callee', 'pass', 'pre')}
        m['n'] = k
        m['parent'] = self.stack[-1] if self.stack else -1
        self.index.append(m)
        if meta['kind'] == 'pre':
            self.stack.append(k)
        elif meta['kind'] == 'post':
            p = meta['pre']
            if p in self.stack:
                while self.stack[-1] != p:          # a step left without its post (not expected)
                    self.unclosed.append(self.stack.pop())
                self.stack.pop()
        return k

    def block(self, uc, addr, size, _):
        if addr in self.entries:
            self.per[self.stack[-1] if self.stack else -1][addr] += 1


Recorder.install = w1s_steps.range_install


def keyed(records):
    seen = collections.Counter()
    for r in records:
        if r['kind'] == 'pre':
            b = f"{r['call']}/{r['callee']}"
            seen[b] += 1
            r['key'] = f'{b}#{seen[b]}'


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--save', default='222')
    a = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    rc = Recorder()
    init = gamevm.GameVM.__init__
    real_call_long = gamevm.GameVM.call_long
    state = {}

    def patched(self, *x, **k):
        init(self, *x, **k)
        rc.install(self)

    def call_long(self, addr, *x, **k):
        if addr == w0.LOAD_GAME:
            rc.passno += 1
            if 'h' not in state:
                state['h'] = self.uc.hook_add(UC_HOOK_BLOCK, rc.block, begin=calltrace.TEXT_LO,
                                              end=calltrace.TEXT_HI - 1)
                self.uc.ctl_flush_tb()
        return real_call_long(self, addr, *x, **k)
    gamevm.GameVM.__init__ = patched
    gamevm.GameVM.call_long = call_long
    run_dir = os.path.join(OUT, 'run')
    os.makedirs(run_dir, exist_ok=True)
    w0.out_dir = lambda save: run_dir           # never touch W0's own files
    t = time.time()
    mc, log = w0.load(a.save)
    gamevm.GameVM.__init__ = init
    gamevm.GameVM.call_long = real_call_long
    keyed(rc.index)
    # same steps as the snapshots?
    check = {'seconds': round(time.time() - t, 1), 'stopped': log.get('stopped'), 'pending_left': len(rc.pending),
             'open_left': rc.stack, 'unclosed': rc.unclosed}
    ix = os.path.join(gamevm.OUT, 'steps', a.save, 'index.json')
    if os.path.exists(ix):
        snap = [(r['kind'], r.get('call'), r.get('callee'), r.get('pre'))
                for r in json.load(open(ix))['records'] if r['kind'] in ('pre', 'post')]
        mine = [(r['kind'], r['call'], r['callee'], r['pre']) for r in rc.index]
        # snapshot record numbers count the 'start' record first: shift by one
        mine = [(k, c, e, None if p is None else p + 1) for k, c, e, p in mine]
        check['snapshot_records'] = len(snap)
        check['same_steps_as_snapshots'] = snap == mine
    out = {'save': a.save, 'check': check,
           'records': rc.index,
           'per_step': {str(k): {f'{e:08x}': n for e, n in sorted(c.items())} for k, c in sorted(rc.per.items())}}
    p = os.path.join(OUT, f'calls-{a.save}.json')
    json.dump(out, open(p, 'w'), indent=1)
    print(json.dumps(check, indent=1), flush=True)
    print('->', p)


if __name__ == '__main__':
    main()
