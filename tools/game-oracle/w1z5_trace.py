"""W1-Z5: call-level trace of block roots inside one load step (save
2007-205's match-day set-up 0043cb6e/0061c970#1 by default), the fixtures
of src/test/game-matchday.test.js.

Re-runs the step from its `pre` record (w1d_trace.run) with entry and exit
records (w1d_trace.Hooks / Tracer) of the given functions only: the roots
of the blocks in tools/game-oracle/w1z5-blocks.tsv. A port is checked from
a root's `in` record against its `out` record (src/test/game-trace.js
check), so a block can be compared before the whole step runs through.
--max N keeps the first N calls of each function (default all).

Output (copy/, gitignored): copy/game-oracle/w1z5/<name>.trace / .json

  heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w1z5_trace.py --name b1 --funcs 006dc9f0
"""
import argparse
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import w1d_trace as wt                        # noqa: E402
import gstate                                 # noqa: E402

OUTD = os.path.join(wt.gamevm.OUT, 'w1z5')


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--save', default='livepool')
    ap.add_argument('--pre', type=int, default=309)
    ap.add_argument('--name', required=True)
    ap.add_argument('--funcs', required=True, help='comma-separated hex addresses')
    ap.add_argument('--max', type=int, default=0)
    a = ap.parse_args()
    os.makedirs(OUTD, exist_ok=True)
    wt.OUTD = OUTD
    funcs = {int(x, 16) for x in a.funcs.split(',')}
    pre = wt.load_pre(a.save, a.pre)
    meta = pre['meta']
    assert meta['kind'] == 'pre', meta
    mc = wt.to_vm(pre)
    esp = meta['esp'] - 4
    tr = wt.Tracer(mc, os.path.join(OUTD, f'{a.name}.trace'), esp)
    want = (lambda f, n: n <= a.max) if a.max else None
    hk = wt.Hooks(mc, tr, funcs=funcs, want=want)
    eax = wt.invoke(mc, int(meta['callee'], 16), meta['ecx'], esp)
    tr.close()
    res = hk.result({'save': a.save, 'pre': a.pre})
    post = wt.load_pre(a.save, a.pre + 1)
    snap = gstate.freeze_files(mc.snapshot())
    res['rerun_differs'] = [x for x in gstate.same(snap, post) if x not in ('mem.stack', 'mem.teb')]
    res['eax'], res['eax_post'] = eax, post['meta'].get('eax')
    wt.save_result(a.name, res)
    print({k: v for k, v in res.items() if k not in ('calls_made',)})


if __name__ == '__main__':
    main()
