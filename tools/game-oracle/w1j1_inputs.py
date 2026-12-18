"""W1-J1: the inputs of each recorded call of the step 007aff50 in the
original: the bytes it (with its callees) reads before writing them.

Re-runs the step as w1j1_trace.py --trace does, with the same entry and
exit hooks (call k here is record k of step2.trace) but no state records,
and with a read and a write hook on all memory. For every open recorded
call a byte read before the call (or a callee of it) wrote it is an input
of that call; its value is the one in memory at that read, which is the
value at the call's entry.

  * a call of another leg's function (one the JS checks replay): every
    input, in every region (stack, thread block, .data, heap), except the
    return address at its entry esp (the ports do not push one);
  * a J1 call: only the inputs on the stack below its entry esp and in the
    thread block, i.e. the stack bytes it reads that it never wrote (the
    leftovers of earlier calls) and the SEH chain.

The Python stand-ins (msvcr71 and KERNEL32) read and write through
uc.mem_read / uc.mem_write, which no hook sees: their accesses count too.

Writes copy/game-oracle/w1j1/<name>.inputs.json:
  {"records": n, "inputs": {entry record: [[address, hex bytes], ...]},
   "j1_stack_readers": {function: calls with stack/TEB inputs}}

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w1j1_inputs.py [--name step2]
"""
import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import w1j1_trace as wt  # noqa: E402
import machine  # noqa: E402
from unicorn import UC_HOOK_MEM_READ, UC_HOOK_MEM_WRITE  # noqa: E402

S0, S1 = machine.STACK, machine.STACK + machine.STACK_SIZE
T0, T1 = machine.TEB, machine.TEB + 0x1000


class Frame:
    __slots__ = ('k', 'f', 'esp', 'j1', 'w', 'i')

    def __init__(self, k, f, esp, j1):
        self.k, self.f, self.esp, self.j1 = k, f, esp, j1
        self.w = set()
        self.i = {}


class Counter:
    """Takes the place of w1j1_trace.Tracer: numbers the records and keeps
    the inputs of the open calls."""
    n = bytes = 0
    t = 0.0
    last = None

    def __init__(self, mc, out_path, esp0):
        self.stack = []
        self.inputs = {}
        self.fn = {}
        self.j1 = wt.j1_functions()
        self.mc = mc
        uc = mc.uc
        raw_read = uc.mem_read
        raw_write = uc.mem_write
        st = self.stack

        def on_read(addr, size):
            if not st:
                return
            data = None
            for fr in st:
                if fr.j1 and not (S0 <= addr < fr.esp or T0 <= addr < T1):
                    continue
                w, ins = fr.w, fr.i
                for b in range(addr, addr + size):
                    if b in w or b in ins:
                        continue
                    if not fr.j1 and fr.esp <= b < fr.esp + 4:
                        continue            # the return address: the ports push none
                    if fr.j1 and not (b < fr.esp or T0 <= b < T1):
                        continue
                    if data is None:
                        data = bytes(raw_read(addr, size))
                    ins[b] = data[b - addr]

        def on_write(addr, size):
            stk = S0 <= addr < S1 or T0 <= addr < T1
            for fr in st:
                if fr.j1 and not stk:
                    continue            # a J1 call's inputs are kept on the stack and TEB only
                fr.w.update(range(addr, addr + size))

        def h_read(uc_, access, addr, size, value, _):
            on_read(addr, size)

        def h_write(uc_, access, addr, size, value, _):
            on_write(addr, size)

        uc.hook_add(UC_HOOK_MEM_READ, h_read)
        uc.hook_add(UC_HOOK_MEM_WRITE, h_write)
        inside = [0]
        self.inside = inside

        def mem_read(a, n):
            if inside[0]:
                on_read(a, n)
            return raw_read(a, n)

        def mem_write(a, data):
            on_write(a, len(data))
            return raw_write(a, data)

        uc.mem_read = mem_read
        uc.mem_write = mem_write
        Counter.last = self

    def record(self, meta):
        k = self.n
        self.n += 1
        f = int(meta['f'], 16)
        if meta['ev'] == 'in':
            self.stack.append(Frame(k, f, meta['esp'], f in self.j1))
        else:
            fr = self.stack.pop()
            assert fr.f == f, (k, fr.f, f)
            if fr.i:
                self.inputs[fr.k] = runs(fr.i)
                self.fn[fr.k] = f

    def close(self):
        pass


def runs(d):
    out = []
    for a in sorted(d):
        if out and out[-1][0] + len(out[-1][1]) == a:
            out[-1][1].append(d[a])
        else:
            out.append([a, bytearray([d[a]])])
    return [[a, bytes(b).hex()] for a, b in out]


def wrap_standins(mc, inside):
    def wrap(h):
        def run(*args):
            inside[0] += 1
            try:
                return h(*args)
            finally:
                inside[0] -= 1
        return run
    for name in list(mc.cdecl):
        mc.cdecl[name] = wrap(mc.cdecl[name])
    for name in list(mc.stdcall):
        nargs, h = mc.stdcall[name]
        mc.stdcall[name] = (nargs, wrap(h))


class Hooks(wt.Hooks):
    def __init__(self, mc, tracer, funcs, j1):
        # the stand-in wrappers go inside the exit-record wrappers of
        # w1j1_trace.Hooks, so a stand-in's accesses belong to the open call
        wrap_standins(mc, tracer.inside)
        super().__init__(mc, tracer, funcs, j1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--name', default='step2')
    ap.add_argument('--case', help='a case of w1j1_cases.py instead of the step: '
                                   'writes cases/<case>.inputs.json')
    ap.add_argument('--scratch', help='with --case: where the case run may write its own files')
    a = ap.parse_args()
    wt.Tracer = Counter
    wt.Hooks = Hooks
    if a.case:
        import w1j1_cases as wc
        outd = wc.OUT
        wc.OUT = a.scratch              # run_case writes <case>.json there, not over the fixture
        wc.wt.Tracer, wc.wt.Hooks = Counter, Hooks
        res = wc.run_case(a.case)
        tr = Counter.last
        path = os.path.join(outd, a.case + '.inputs.json')
        json.dump({'records': tr.n, 'inputs': {str(k): v for k, v in tr.inputs.items()}}, open(path, 'w'))
        print(json.dumps({'case': a.case, 'records': tr.n, 'calls_with_inputs': len(tr.inputs), 'path': path}))
        return
    res, mc = wt.do_trace('222', a.name + '.inrun')
    tr = Counter.last
    readers = {}
    out = {'records': tr.n, 'rerun_differs': res.get('rerun_differs'), 'eax': res.get('eax'),
           'inputs': {str(k): v for k, v in tr.inputs.items()}}
    # the J1 calls with stack / thread-block inputs, by function
    for k, f in tr.fn.items():
        if f in tr.j1:
            readers[f'{f:08x}'] = readers.get(f'{f:08x}', 0) + 1
    out['j1_stack_readers'] = readers
    path = os.path.join(wt.OUTD, a.name + '.inputs.json')
    json.dump(out, open(path, 'w'))
    print(json.dumps({'records': tr.n, 'calls_with_inputs': len(tr.inputs), 'j1_stack_readers': readers,
                      'rerun_differs': out['rerun_differs'], 'path': path}))


if __name__ == '__main__':
    main()
