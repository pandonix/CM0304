"""W1-Z5: the call tree of one load step, from its pre record (save
2007-205's match-day set-up 0043cb6e/0061c970#1 by default).

Re-runs the step in Unicorn from its `pre` record (w1d_trace.run's set-up)
with one block hook over the exe's code. A block whose esp is 4 below the
previous block's and whose return slot holds the previous block's end is
a call (direct, virtual or through an import stub); frames are closed when
esp climbs above their entry esp. Calls are aggregated by path (the chain
of callees from the step's callee), in the order first reached.

The re-run is checked against the step's post record (rerun_differs).

Output (copy/, gitignored): copy/game-oracle/w1z5/tree-<save>-<pre>.json
  {rerun_differs, eax, nodes: [{path: [hex...], calls, first}], funcs: {hex: calls}}
and with --ports FILE (one hex address per line, w1z5_ports.js) a text
tree marked P (ported) / U (not) on stdout.

  heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w1z5_tree.py --save livepool --pre 309 \
      --ports copy/game-oracle/w1z5/ports.txt
"""
import argparse
import collections
import json
import os
import struct
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import w1d_trace as wt                        # noqa: E402
import gstate                                 # noqa: E402
import where                                  # noqa: E402
from unicorn import UC_HOOK_BLOCK             # noqa: E402
from unicorn.x86_const import UC_X86_REG_ESP  # noqa: E402

OUTD = os.path.join(wt.gamevm.OUT, 'w1z5')
TEXT_LO, TEXT_HI = 0x00401000, 0x00ab5000


def run(save, k):
    pre = wt.load_pre(save, k)
    meta = pre['meta']
    assert meta['kind'] == 'pre', meta
    mc = wt.to_vm(pre)
    callee = int(meta['callee'], 16)
    esp0 = meta['esp'] - 4
    stack = [(callee, esp0)]
    paths = collections.OrderedDict()
    paths[(callee,)] = [1, 0]
    funcs = collections.Counter({callee: 1})
    st = {'prev_end': None, 'n': 0}
    uc = mc.uc

    def on_block(uc_, addr, size, _):
        esp = uc.reg_read(UC_X86_REG_ESP)
        while len(stack) > 1 and esp > stack[-1][1]:
            stack.pop()
        pe = st['prev_end']
        st['prev_end'] = addr + size
        if pe is None:
            return
        if struct.unpack('<I', bytes(uc.mem_read(esp, 4)))[0] != pe:
            return
        if esp >= stack[-1][1]:
            return
        stack.append((addr, esp))
        p = tuple(a for a, _ in stack)
        st['n'] += 1
        if p not in paths:
            paths[p] = [0, st['n']]
        paths[p][0] += 1
        funcs[addr] += 1

    uc.hook_add(UC_HOOK_BLOCK, on_block, begin=TEXT_LO, end=TEXT_HI - 1)
    uc.ctl_flush_tb()
    t = time.time()
    eax = wt.invoke(mc, callee, meta['ecx'], esp0)
    post = wt.load_pre(save, k + 1)
    snap = gstate.freeze_files(mc.snapshot())
    differs = [x for x in gstate.same(snap, post) if x not in ('mem.stack', 'mem.teb')]
    return {'save': save, 'pre': k, 'callee': f'{callee:08x}', 'eax': eax, 'eax_post': post['meta'].get('eax'),
            'seconds': round(time.time() - t, 1), 'rerun_differs': differs, 'calls': st['n'],
            'nodes': [{'path': [f'{a:08x}' for a in p], 'calls': c, 'first': f} for p, (c, f) in paths.items()],
            'funcs': {f'{a:08x}': n for a, n in sorted(funcs.items())}}


def show(res, ported):
    names = {e: n for e, n, _ in where.table()[1]}
    for nd in res['nodes']:
        p = nd['path']
        a = int(p[-1], 16)
        mark = 'P' if a in ported else 'U'
        print(f"{'  ' * (len(p) - 1)}{mark} {p[-1]} x{nd['calls']} {names.get(a, '?')}")


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--save', default='livepool')
    ap.add_argument('--pre', type=int, default=309)
    ap.add_argument('--ports')
    ap.add_argument('--show', action='store_true', help='only print the tree of an earlier run')
    a = ap.parse_args()
    os.makedirs(OUTD, exist_ok=True)
    out = os.path.join(OUTD, f'tree-{a.save}-{a.pre}.json')
    if a.show:
        res = json.load(open(out))
    else:
        res = run(a.save, a.pre)
        json.dump(res, open(out, 'w'), indent=1)
        print(json.dumps({k: v for k, v in res.items() if k not in ('nodes', 'funcs')}), file=sys.stderr)
    if a.ports:
        ported = {int(x, 16) for x in open(a.ports) if x.strip()}
        show(res, ported)


if __name__ == '__main__':
    main()
