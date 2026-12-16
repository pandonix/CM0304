"""W1-D3: read check for the whole-load trace (w1d_load.py) and, with
--step, for a step trace (as w1d_readcheck.py, for its reverse check).

Re-runs the whole w0 load with w1d_load.py's hooks and sampling (the same
functions, the same `want`: a call is numbered only when it was recorded in
the trace, so the numbers are the trace's 'in' records), but instead of
recording states, records the bytes each recorded call reads (the stack
and the thread block left out; a call's reads include those of the calls
under it).

Unlike w1d_readcheck.py, the memory-read hook is not on for the whole run
(a Python callback on every read of the load is far too slow): it is added
when the first collecting call opens and removed when the last one
closes, with the translation cache flushed each time (Unicorn decides at
translation time whether a block calls the read hooks). Flushing inside a
hook crashes Unicorn, so the hook asks the emulation to stop, and the
change is made before the run resumes (uc.emu_start wrapped; the load's
chunk loop resumes at eip). Calls of
functions without a port (GAME:load 0043bb30 itself, 00996260) do not
collect: they would keep the hook on for the whole load.

Status (W1-D3 hand-back): --step step13 gives the same reads as
w1d_readcheck.py (198 calls, 0 differ). The whole load has not completed:
the first version (flush inside the hook) crashed Unicorn; with the
stop-and-resume switch a 100 s trial ran but long recorded calls keep the
Python read hook on for ~15 s per chunk, so the full run needs more than a
60-minute slot or fewer collecting calls.

Writes copy/game-oracle/w1d/<name>.reads.json: {ord: [[lo, hi), ...]}.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w1d_loadreads.py [--name load]
    copy/venv-oracle/bin/python -I tools/game-oracle/w1d_loadreads.py --step step13 --out <file>
"""
import argparse
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import w1d_trace as wt  # noqa: E402
import machine  # noqa: E402
from unicorn import UC_HOOK_CODE, UC_HOOK_MEM_READ  # noqa: E402
from unicorn.x86_const import UC_X86_REG_ESP  # noqa: E402

SKIP = [(machine.STACK, machine.STACK + 0x00800000), (machine.TEB, machine.TEB + 0x1000)]
NO_COLLECT = {0x0043bb30, 0x00996260}


class NoTracer:
    n = bytes = 0
    t = 0.0

    def __init__(self, *a):
        pass

    def record(self, meta):
        pass

    def close(self):
        pass


class LazyReadHooks:
    """Entry/ret hooks as w1d_trace.Hooks (same `want` and numbering); the
    read hook only while a collecting call is open."""

    def __init__(self, mc, tracer=None, funcs=None, want=None):
        funcs = wt.d_functions() if funcs is None else set(funcs)
        self.rets, self.skipped = wt.ret_sites(mc, funcs)
        self.stack = []            # [(func, esp, ord, set or None)]
        self.reads = {}
        self.ord = 0
        self.seen = {}
        self.calls = {}
        self.open_collect = 0
        self.mh = None
        self.toggles = 0
        uc = self.uc = mc.uc

        def on_read(uc_, access, addr, size, value, _):
            for lo, hi in SKIP:
                if lo <= addr < hi:
                    return
            for fr in reversed(self.stack):
                if fr[3] is not None:
                    fr[3].update(range(addr, addr + size))
                    return

        self.on_read = on_read
        self.want_hook = False
        self.resumed = None
        real_start = uc.emu_start

        def emu_start(*a, **k):
            if self.resumed is not None and a[0] != self.resumed[0]:
                self.resumed = None                # stopped past the entry: no second firing
            if self.want_hook and self.mh is None:
                self.mh = uc.hook_add(UC_HOOK_MEM_READ, self.on_read)
                uc.ctl_flush_tb()
                self.toggles += 1
            elif not self.want_hook and self.mh is not None:
                uc.hook_del(self.mh)
                self.mh = None
                uc.ctl_flush_tb()
            return real_start(*a, **k)
        uc.emu_start = emu_start

        def on_entry(uc_, addr, size, _):
            # the run resumed at this entry after the stop asked for below:
            # the hook fires again for the same instruction
            if self.resumed == (addr, uc.reg_read(UC_X86_REG_ESP)):
                self.resumed = None
                return
            self.seen[addr] = self.seen.get(addr, 0) + 1
            if want is not None and not want(addr, self.seen[addr]):
                return
            self.calls[addr] = self.calls.get(addr, 0) + 1
            col = addr not in NO_COLLECT
            self.stack.append((addr, uc.reg_read(UC_X86_REG_ESP), self.ord, set() if col else None))
            self.ord += 1
            if col:
                self.open_collect += 1
                if self.open_collect == 1:
                    self.want_hook = True
                    self.resumed = (addr, uc.reg_read(UC_X86_REG_ESP))
                    uc.emu_stop()

        def on_ret(uc_, addr, size, _):
            e = uc.reg_read(UC_X86_REG_ESP)
            while self.stack and self.stack[-1][1] <= e:
                g, ge, k, rs = self.stack.pop()
                if rs is None:
                    continue
                self.reads[k] = rs
                for fr in reversed(self.stack):
                    if fr[3] is not None:
                        fr[3].update(rs)
                        break
                self.open_collect -= 1
                if self.open_collect == 0:
                    self.want_hook = False
                    uc.emu_stop()

        for a in sorted(funcs - set(self.skipped)):
            uc.hook_add(UC_HOOK_CODE, on_entry, begin=a, end=a)
        for a in sorted(self.rets):
            uc.hook_add(UC_HOOK_CODE, on_ret, begin=a, end=a)
        uc.ctl_flush_tb()
        LazyReadHooks.last = self

    def result(self, info=None):
        return dict(info or {}, calls={f'{a:08x}': n for a, n in sorted(self.calls.items())},
                    toggles=self.toggles, open_at_end=[f'{a:08x}' for a, *_ in self.stack])


def merge(addrs):
    out = []
    for a in sorted(addrs):
        if out and out[-1][1] == a:
            out[-1][1] = a + 1
        else:
            out.append([a, a + 1])
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--name', default='load')
    ap.add_argument('--step', help='a step trace instead (reverse check against w1d_readcheck.py)')
    ap.add_argument('--out')
    a = ap.parse_args()
    wt.Tracer = NoTracer
    wt.Hooks = LazyReadHooks
    wt.save_result = lambda name, res: None
    t = time.time()
    if a.step:
        name = a.step
        meta = json.load(open(os.path.join(wt.OUTD, name + '.json')))
        wt.run(meta['save'], meta['pre'], name, check_post=False)
    else:
        name = a.name
        meta = json.load(open(os.path.join(wt.OUTD, name + '.json')))
        import w1d_load
        import gamevm
        cl = gamevm.GameVM.call_long

        def call_long(self, addr, *x, **k):
            k['max_chunks'] = 10 ** 7          # every stop to switch the read hook ends a chunk
            return cl(self, addr, *x, **k)
        gamevm.GameVM.call_long = call_long
        sys.argv = [sys.argv[0], '--name', name + '-reads', '--first', str(meta['first']), '--spread', str(meta['spread']),
                    '--funcs', ','.join(meta['hooked'])]
        w1d_load.main()
    h = LazyReadHooks.last
    n = sum(meta['calls'].values())
    assert h.ord == n and not h.stack, (name, h.ord, n, h.stack[:3])
    calls = {f'{x:08x}': c for x, c in h.calls.items()}
    assert calls == meta['calls'], 'calls differ from the trace'
    out = {k: merge(v) for k, v in h.reads.items()}
    json.dump(out, open(a.out or os.path.join(wt.OUTD, name + '.reads.json'), 'w'))
    print(name, 'calls', h.ord, 'collected', len(out), 'hook toggles', h.toggles, 'seconds', round(time.time() - t, 1))


if __name__ == '__main__':
    main()
