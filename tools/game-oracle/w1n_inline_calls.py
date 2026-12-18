"""W1-N2: who calls each open W1 row during the load of save 222.

w1n_calls.py says in which step each function runs; for the rows still open
(not-called: our ports do their work in JS) W1-N2 also needs the caller, to
name the port that does the work inline. This runs the same recorder as
w1n_calls.py (same step points, same Unicorn load) and, at the entry of
each target function, reads the return address at [esp] and maps it to the
function containing it (where.py). A target entered by a jump (a thunk, a
tail call) is attributed to the function the return address points into,
the effective caller.

Targets: the rows of tools/game-oracle/w1-ledger.tsv whose status is not
verified (or --targets a,b,...).

Output (save-derived, gitignored): copy/game-oracle/w1n/inline-calls-<save>.json
  {targets: [...], runs: [{target, caller, caller_name, ret, step, n}],
   check: {...}}
  step: the innermost step key (call/callee#k) or '-' outside every step
  (0043bb30's own body).

  heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w1n_inline_calls.py --save 222
"""
import argparse
import collections
import json
import os
import struct
import sys
import time

from unicorn import UC_HOOK_BLOCK
from unicorn.x86_const import UC_X86_REG_ESP

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import calltrace                  # noqa: E402
import gamevm                     # noqa: E402
import w0                         # noqa: E402
import w1n_calls                  # noqa: E402
import where                      # noqa: E402

DONE = ('fn-verified', 'b-verified', 'step-verified', 'subsystem-verified')


def open_rows():
    out = []
    for line in open(os.path.join(HERE, 'w1-ledger.tsv')):
        if line.startswith('#') or line.startswith('address\t'):
            continue
        f = line.rstrip('\n').split('\t')
        if f[5] not in DONE:
            out.append(int(f[0], 16))
    return out


class CallerRecorder(w1n_calls.Recorder):
    def __init__(self, targets):
        super().__init__()
        self.targets = set(targets)
        self.calls = collections.Counter()      # (target, ret, step record or -1) -> n

    def block(self, uc, addr, size, _):
        if addr in self.entries:
            st = self.stack[-1] if self.stack else -1
            self.per[st][addr] += 1
            if addr in self.targets:
                esp = uc.reg_read(UC_X86_REG_ESP)
                ret, = struct.unpack('<I', bytes(uc.mem_read(esp, 4)))
                self.calls[(addr, ret, st)] += 1


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--save', default='222')
    ap.add_argument('--targets', help='comma-separated hex addresses (default: the open ledger rows)')
    a = ap.parse_args()
    targets = [int(x, 16) for x in a.targets.split(',')] if a.targets else open_rows()
    out_dir = w1n_calls.OUT
    os.makedirs(out_dir, exist_ok=True)
    rc = CallerRecorder(targets)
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
    run_dir = os.path.join(out_dir, 'run')
    os.makedirs(run_dir, exist_ok=True)
    w0.out_dir = lambda save: run_dir
    t = time.time()
    w0.load(a.save)
    gamevm.GameVM.__init__ = init
    gamevm.GameVM.call_long = real_call_long
    w1n_calls.keyed(rc.index)
    key = {r['n']: r['key'] for r in rc.index if r['kind'] == 'pre'}
    runs = []
    for (tg, ret, st), n in sorted(rc.calls.items()):
        w = where.where(ret)
        runs.append({'target': f'{tg:08x}', 'caller': f'{w[0]:08x}' if w else '-',
                     'caller_name': w[1] if w else '-', 'ret': f'{ret:08x}',
                     'step': key.get(st, '-') if st != -1 else '-', 'n': n})
    # self-check: every target entry counted by the per-step recorder has a caller record
    seen = collections.Counter()
    for (tg, _r, _s), n in rc.calls.items():
        seen[tg] += n
    per = collections.Counter()
    for c in rc.per.values():
        for ad, n in c.items():
            if ad in rc.targets:
                per[ad] += n
    check = {'seconds': round(time.time() - t, 1), 'targets': len(targets),
             'targets_run': len(seen), 'counts_agree': seen == per}
    p = os.path.join(out_dir, f'inline-calls-{a.save}.json')
    json.dump({'save': a.save, 'targets': [f'{x:08x}' for x in sorted(targets)], 'runs': runs, 'check': check},
              open(p, 'w'), indent=1)
    print(json.dumps(check), flush=True)
    print('->', p)


if __name__ == '__main__':
    main()
