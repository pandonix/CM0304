"""W1-D read check: the bytes the original reads in each traced call.

Re-runs a W1-D trace's run (the .cm4 step and its variants, the other
load steps, the targeted cases of w1d_cases.py) with a memory-read hook
instead of the state recorder. Calls are numbered in entry order, as the
'in' records of the trace are; each call's reads include those of the
calls under it. The stack and the thread block are left out (the ports'
frames are their own). Reads by the stand-ins (Python) are not seen;
src/test/game-w1d.test.js leaves out the JS stand-ins' reads to match.

Writes copy/game-oracle/w1d/<name>.reads.json: {ord: [[lo, hi), ...]}.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w1d_readcheck.py [name ...]
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import w1d_trace as wt  # noqa: E402  (sets the paths for machine)
import machine  # noqa: E402
from unicorn import UC_HOOK_CODE, UC_HOOK_MEM_READ  # noqa: E402
from unicorn.x86_const import UC_X86_REG_ESP  # noqa: E402

SKIP = [(machine.STACK, machine.STACK + 0x00800000), (machine.TEB, machine.TEB + 0x1000)]


class NoTracer:
    n = bytes = 0
    t = 0.0

    def __init__(self, *a):
        pass

    def record(self, meta):
        pass

    def close(self):
        pass


class ReadHooks:
    def __init__(self, mc, tracer=None):
        funcs = wt.d_functions()
        self.rets, self.skipped = wt.ret_sites(mc, funcs)
        self.stack = []            # [(func, esp, ord, set)]
        self.reads = {}
        self.ord = 0
        uc = mc.uc

        def on_entry(uc_, addr, size, _):
            self.stack.append((addr, uc.reg_read(UC_X86_REG_ESP), self.ord, set()))
            self.ord += 1

        def on_ret(uc_, addr, size, _):
            e = uc.reg_read(UC_X86_REG_ESP)
            while self.stack and self.stack[-1][1] <= e:
                g, ge, k, rs = self.stack.pop()
                self.reads[k] = rs
                if self.stack:
                    self.stack[-1][3].update(rs)

        def on_read(uc_, access, addr, size, value, _):
            if not self.stack or any(lo <= addr < hi for lo, hi in SKIP):
                return
            self.stack[-1][3].update(range(addr, addr + size))

        for a in sorted(funcs - set(self.skipped)):
            uc.hook_add(UC_HOOK_CODE, on_entry, begin=a, end=a)
        for a in sorted(self.rets):
            uc.hook_add(UC_HOOK_CODE, on_ret, begin=a, end=a)
        uc.hook_add(UC_HOOK_MEM_READ, on_read)
        uc.ctl_flush_tb()
        ReadHooks.last = self

    def result(self, info=None):
        return dict(info or {})


def merge(addrs):
    out = []
    for a in sorted(addrs):
        if out and out[-1][1] == a:
            out[-1][1] = a + 1
        else:
            out.append([a, a + 1])
    return out


def main():
    wt.Tracer = NoTracer
    wt.Hooks = ReadHooks
    wt.save_result = lambda name, res: None
    names = sys.argv[1:] or ['cases', 'cm4']
    for name in names:
        meta = json.load(open(os.path.join(wt.OUTD, name + '.json')))
        if name == 'cases2':
            import w1d_cases
            w1d_cases.extra(w1d_cases.Cases(name='cases2'))
        elif name == 'cases3':
            import w1d_cases
            import w1d_cases3
            c = w1d_cases.Cases(save='222', step=309, name='cases3')
            w1d_cases3.run(c)
        elif name == 'cases':
            import w1d_cases
            c = w1d_cases.Cases()
            w1d_cases.streams(c)
            w1d_cases.folders(c)
            w1d_cases.cm4(c)
        elif name.startswith('cm4-') or name.startswith('tmp-'):
            import w1d_variants
            wt.run('222', w1d_variants.STEP_OF.get(name, 5), name, prepare=w1d_variants.VARIANTS[name][0])
        else:
            wt.run(meta['save'], meta['pre'], name, check_post=False)
        h = ReadHooks.last
        n = sum(meta['calls'].values())
        assert h.ord == n and not h.stack, (name, h.ord, n)
        out = {k: merge(v) for k, v in h.reads.items()}
        json.dump(out, open(os.path.join(wt.OUTD, name + '.reads.json'), 'w'))
        print(name, 'calls', h.ord)


if __name__ == '__main__':
    main()
