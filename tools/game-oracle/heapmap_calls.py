"""W1-MAP: which original functions each load step runs (porting work per step).

Boots as w0.load does, then runs the load-game with calltrace.CallCounter;
the roots are the functions the load steps call (from steps.tsv of
heapmap_load.py: callees in 0043bb30, 00749ae0, 007b0e80, 007b0730), so
every function entered is attributed to the innermost active step.

Output (save-derived, gitignored): copy/game-oracle/heapmap/load-calls.tsv
  entry name bytes calls roots(label:calls, ...)

  heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/heapmap_calls.py --save 222
"""
import argparse
import collections
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import calltrace     # noqa: E402
import gamevm        # noqa: E402
import w0            # noqa: E402

OUT = os.path.join(gamevm.OUT, 'heapmap')


class StepCounter(calltrace.CallCounter):
    """calltrace.CallCounter with one change: a root's attribution ends
    when a function is entered at the same or a higher stack position
    (calltrace pops only on a strictly higher esp, so a sibling call made
    right after a root returns, with the same esp, was still counted
    under that root)."""

    def _block(self, uc, addr, size, _):
        if addr in self.entries:
            self.calls[addr] += 1
            esp = uc.reg_read(calltrace.UC_X86_REG_ESP)
            st = self.stack
            while st and esp >= st[-1][0]:
                st.pop()
            lab = self.roots.get(addr)
            if lab is not None:
                st.append((esp, lab))
            self.by_root[(addr, st[-1][1] if st else '')] += 1


def step_roots():
    roots = {0x0043bb30: 'GAME:load'}
    for line in open(os.path.join(OUT, 'steps.tsv')):
        f = line.rstrip('\n').split('\t')
        if f[0] == 'func' or f[2] in ('00000000',):
            continue
        callee = int(f[2], 16)
        if callee in (0x00401170, 0x00401110, 0x00401090, 0x009750a0, 0x00981770, 0x0097cd70,
                      0x009740c0, 0x0071d440):
            continue          # string/file-name helpers called between steps, not steps
        roots.setdefault(callee, f'{f[0]}@{f[1]}:{f[3]}')
    return roots


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--save', default='222')
    a = ap.parse_args()
    roots = step_roots()
    counter = {}
    real_call_long = gamevm.GameVM.call_long

    def call_long(self, addr, *x, **k):
        if addr == w0.LOAD_GAME and 'cc' not in counter:
            counter['cc'] = StepCounter(self, roots)
            counter['cc'].__enter__()
        return real_call_long(self, addr, *x, **k)
    gamevm.GameVM.call_long = call_long
    run_dir = os.path.join(OUT, 'run-calls')
    os.makedirs(run_dir, exist_ok=True)
    w0.out_dir = lambda save: run_dir
    mc, log = w0.load(a.save)
    cc = counter['cc']
    cc.__exit__(None, None, None)
    by = collections.defaultdict(collections.Counter)
    for (e, lab), n in cc.by_root.items():
        by[e][lab or '-'] += n
    with open(os.path.join(OUT, 'load-calls.tsv'), 'w') as f:
        f.write('entry\tname\tbytes\tcalls\troots\n')
        for e, n in cc.calls.most_common():
            name, size = cc.info[e]
            f.write(f'{e:08x}\t{name}\t{size}\t{n}\t' + ';'.join(f'{k}={v}' for k, v in by[e].most_common()) + '\n')
    print('functions', len(cc.calls), 'bytes', sum(cc.info[e][1] for e in cc.calls), 'stopped', log.get('stopped'))


if __name__ == '__main__':
    main()
