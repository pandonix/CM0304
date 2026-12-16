"""W1-D: call-level trace of one load step, the fixtures of the W1-D ports.

Re-runs one step of the load-game in Unicorn from its `pre` record
(copy/game-oracle/steps/<save>/, w1a_steps.py) and records the state at
every entry to and every exit from the W1-D functions
(tools/game-oracle/w1cd-claims.tsv, leg D) that the step executes:

  in    at the function's first instruction: ecx, esp, 8 stack words
  out   at one of its `ret` instructions (or the `ret` that ends a tail
        call it made): eax, esp

Each event is a CMGS delta (gstate.py) from the previous event, so a JS
test can replay the trace and hold the exact memory, allocator, open files
and overlay at any event: run the port from an `in` state, compare with the
matching `out` state. Differences from gstate.record, for size:

  * the stack region is diffed only above the lowest esp seen minus 64 KB
    (below that the step never writes);
  * a file opened for writing that only grew is stored as its new tail:
    the file row gets a 9th field, the number of bytes kept from the
    previous record's buffer (the JS reader, src/test/game-trace.js,
    understands it; gstate.apply does not);
  * a file's buffer that did not change is not compared byte by byte but
    by identity of the stand-in's buffer and its length (the stand-in's
    fwrite only appends at the end or overwrites in place: in-place
    overwrites of a write-mode file are caught by a full check at the
    end, see `check`).

The re-run itself is checked: at the step's end the data, heap, allocator,
files and overlay equal the step's `post` record (gstate.same; the stack
differs where the caller's pushed registers and return address were).

Output (copy/, gitignored): copy/game-oracle/w1d/<name>.trace, a
sequence of u32 length + gstate blob; and <name>.json (events, per
function call counts, re-run result).

  copy/venv-oracle/bin/python -I tools/game-oracle/w1d_trace.py --step 5 --name cm4
"""
import argparse
import collections
import json
import os
import struct
import sys
import time
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import gamevm                                  # noqa: E402
import gstate                                  # noqa: E402
import machine                                 # noqa: E402
from unicorn import UC_HOOK_CODE               # noqa: E402
from unicorn.x86_const import (UC_X86_REG_EAX, UC_X86_REG_ECX, UC_X86_REG_ESP, UC_X86_REG_EIP,  # noqa: E402
                               UC_X86_REG_EBX, UC_X86_REG_ESI, UC_X86_REG_EDI, UC_X86_REG_EBP,
                               UC_X86_REG_EDX, UC_X86_REG_FPCW)

ROOT = os.path.dirname(os.path.dirname(HERE))
STEPS = os.path.join(gamevm.OUT, 'steps')
OUTD = os.path.join(gamevm.OUT, 'w1d')
CLAIMS = os.path.join(HERE, 'w1cd-claims.tsv')
FUNCS = os.path.join(ROOT, 'copy', 're', 'cm0304-4.1.5-chs', 'export', 'functions.tsv')
STACK_SLACK = 0x10000
# W1-D ports first run outside GAME:load (009750a0 calls it when writing)
OUTSIDE_CLAIMS = {0x00974f90}


def d_functions(extra=()):
    rows = [x.rstrip('\n').split('\t') for x in open(CLAIMS) if x[:1] not in '#a']
    out = {int(r[0], 16) for r in rows if r[3] == 'D'}
    return out | set(extra) | OUTSIDE_CLAIMS


def ret_sites(mc, funcs):
    """{ret instruction address: function} of each function's own bytes.
    Import thunks (jmp [iat]) and the compiler's frame helpers are left
    out: they are stand-ins or not functions in the C sense."""
    from capstone import Cs, CS_ARCH_X86, CS_MODE_32
    # a function's code runs to the next function's entry (the export's
    # byte counts can stop short of the last ret)
    entries = sorted(int(line.split('\t')[0], 16) for line in open(FUNCS) if not line.startswith('entry'))
    nxt = dict(zip(entries, entries[1:] + [entries[-1] + 0x1000]))
    size = {a: min(nxt[a] - a, 0x4000) for a in entries}
    cs = Cs(CS_ARCH_X86, CS_MODE_32)
    rets, skipped = {}, []
    for a in sorted(funcs):
        n = size.get(a, 0)
        code = mc.read(a, n)
        ins = list(cs.disasm(code, a))
        if not ins or (ins[0].mnemonic == 'jmp' and '[' in ins[0].op_str) or a >= 0x00a3ff00:
            skipped.append(a)
            continue
        own = [i.address for i in ins_upto_int3(ins) if i.mnemonic in ('ret', 'retn')]
        if not own:
            # the export has a false entry inside this function (006c5910,
            # 006dcc10): its ret lies past it; read on to the padding
            own = [i.address for i in ins_upto_int3(cs.disasm(mc.read(a, 0x1000), a)) if i.mnemonic in ('ret', 'retn')]
        for r in own:
            rets.setdefault(r, a)
    return rets, skipped


def ins_upto_int3(ins):
    for i in ins:
        if i.mnemonic == 'int3':
            return
        yield i


def load_pre(save, k):
    d = os.path.join(STEPS, save)
    st = gstate.empty()
    for x in sorted(x for x in os.listdir(d) if x.endswith('.cmgs'))[:k + 1]:
        h, pay = gstate.read(os.path.join(d, x))
        gstate.apply(st, h, pay)
    return st


def to_vm(st):
    mc = gamevm.GameVM()
    snap = gstate.as_snapshot(st)
    files = {}
    for f, o in st['files'].items():
        of = gamevm.OpenFile(o['path'], o['data'], o['mode'])
        of.pos, of.writing, of.dirty = o['pos'], o['writing'], o['dirty']
        files[f] = of
    snap['files'] = files
    mc.restore(snap)
    mc.uc.ctl_flush_tb()
    return mc


class Tracer:
    def __init__(self, mc, out_path, esp0):
        self.mc = mc
        self.f = open(out_path, 'wb')
        self.prev = None
        self.lo = esp0 - STACK_SLACK
        self.files_prev = {}
        self.n = 0
        self.bytes = 0
        self.t = 0.0

    def snap(self):
        mc = self.mc
        regs = {name: (lo, hi) for name, lo, hi in mc.regions()}
        mem = {}
        for name in ('data', 'heap', 'teb'):
            lo, hi = regs[name]
            mem[name] = mc.read(lo, hi - lo)
        lo, hi = regs['stack']
        mem['stack'] = (lo, hi, self.lo, mc.read(self.lo, hi - self.lo))
        return mem

    def record(self, meta):
        t = time.time()
        mc = self.mc
        mem = self.snap()
        h = {'kind': 'full' if self.prev is None else 'delta', 'meta': meta, 'regions': {}, 'ranges': []}
        pay = gstate.Payload()
        for r in gstate.REGIONS:
            if r == 'stack':
                lo, hi, wlo, b = mem['stack']
                h['regions'][r] = [lo, hi - lo]
                base_off = wlo - lo
                if self.prev is None:
                    h['ranges'].append([r, base_off, len(b), pay.add(b)])
                else:
                    for off, n in gstate.diff_ranges(self.prev['stack'][3], b):
                        h['ranges'].append([r, base_off + off, n, pay.add(b[off:off + n])])
                continue
            b = mem[r]
            h['regions'][r] = [gstate.BASES[r], len(b)]
            if self.prev is None:
                if len(b):
                    h['ranges'].append([r, 0, len(b), pay.add(b)])
            else:
                for off, n in gstate.diff_ranges(self.prev[r], b):
                    h['ranges'].append([r, off, n, pay.add(b[off:off + n])])
        sc = mc.sizes
        if self.prev is None:
            items, dels = sorted(sc.items()), []
        else:
            sp = self.prev_sizes
            items = sorted((k, v) for k, v in sc.items() if sp.get(k) != v)
            dels = sorted(k for k in sp if k not in sc)
        h['sizes'] = {'reset': self.prev is None,
                      'set': [pay.add(struct.pack(f'<{2 * len(items)}I', *[x for kv in items for x in kv])), len(items)],
                      'del': [pay.add(struct.pack(f'<{len(dels)}I', *dels)), len(dels)]}
        h['free'] = [[cap, pay.add(struct.pack(f'<{len(lst)}I', *lst)), len(lst)]
                     for cap, lst in sorted(mc.free_lists.items()) if lst]
        h['brk'], h['live'], h['tick'], h['rand'] = mc.brk, mc.live, mc.tick, mc.rand_state
        h['tm'], h['next_find'] = mc.tm_buf, mc.next_find
        rows, fp = [], {}
        for fa, o in sorted(mc.files.items()):
            key = (id(o.data), len(o.data))
            old = self.files_prev.get(fa)
            row = [fa, o.path, o.mode, o.pos, bool(o.writing), bool(o.dirty)]
            if old is not None and old[0] is o and old[1] == key:
                row += [-1, len(o.data)]
            elif old is not None and old[0] is o and o.writing and len(o.data) > old[1][1]:
                keep = old[1][1]
                tail = bytes(o.data[keep:])
                row += [pay.add(tail), len(tail), keep]
            else:
                row += [pay.add(bytes(o.data)), len(o.data)]
            rows.append(row)
            fp[fa] = (o, key)
        h['files'] = rows
        h['finds'] = [[k, [list(e) for e in v]] for k, v in sorted(mc.finds.items())]
        ov, de, di = mc.vfs.overlay, mc.vfs.deleted, mc.vfs.dirs
        pov = self.prev_ov if self.prev is not None else {}
        h['vfs'] = {'set': [[k, pay.add(v), len(v)] for k, v in sorted(ov.items()) if pov.get(k) is not v],
                    'del': sorted(k for k in pov if k not in ov), 'deleted': sorted(de), 'dirs': sorted(di)}
        blob = gstate.encode(h, pay, level=1)
        self.f.write(struct.pack('<I', len(blob)))
        self.f.write(blob)
        self.bytes += len(blob) + 4
        self.prev = mem
        self.prev_sizes = dict(sc)
        self.prev_ov = dict(ov)
        self.files_prev = fp
        self.n += 1
        self.t += time.time() - t

    def close(self):
        self.f.close()


class Hooks:
    """Entry and exit records of every W1-D function, into one tracer."""

    def __init__(self, mc, tracer, funcs=None, want=None):
        """funcs: the functions to hook (default: every leg-D function);
        want(addr, n): record the n-th call (from 1) of addr (default: all).
        A call that is not recorded is not on the open-call stack, so its
        ret closes nothing (its frame is below every recorded one)."""
        funcs = d_functions() if funcs is None else set(funcs)
        self.rets, self.skipped = ret_sites(mc, funcs)
        self.tr = tracer
        self.stack = []                      # [(func, entry esp)]
        self.calls = collections.Counter()
        self.closed_by = collections.Counter()      # (function, ret of) when not its own ret
        self.seen = collections.Counter()           # calls made, recorded or not
        uc = mc.uc

        def on_entry(uc_, addr, size, _):
            self.seen[addr] += 1
            if want is not None and not want(addr, self.seen[addr]):
                return
            e = uc.reg_read(UC_X86_REG_ESP)
            words = list(struct.unpack('<8I', mc.read(e, 32)))
            self.stack.append((addr, e))
            self.calls[addr] += 1
            tracer.record({'ev': 'in', 'f': f'{addr:08x}', 'ecx': uc.reg_read(UC_X86_REG_ECX),
                           'edx': uc.reg_read(UC_X86_REG_EDX), 'esi': uc.reg_read(UC_X86_REG_ESI),
                           'edi': uc.reg_read(UC_X86_REG_EDI), 'esp': e, 'w': words, 'depth': len(self.stack)})

        def on_ret(uc_, addr, size, _):
            e = uc.reg_read(UC_X86_REG_ESP)
            f = self.rets[addr]
            # close every open call whose frame this ret ends (a tail call
            # returns through the caller's ret at the same esp)
            while self.stack and self.stack[-1][1] <= e:
                g, ge = self.stack.pop()
                if g != f:
                    self.closed_by[(g, f)] += 1
                tracer.record({'ev': 'out', 'f': f'{g:08x}', 'eax': uc.reg_read(UC_X86_REG_EAX),
                               'edx': uc.reg_read(UC_X86_REG_EDX), 'esp': ge, 'via': f'{f:08x}',
                               'depth': len(self.stack) + 1})

        for a in sorted(funcs - set(self.skipped)):
            uc.hook_add(UC_HOOK_CODE, on_entry, begin=a, end=a)
        for a in sorted(self.rets):
            uc.hook_add(UC_HOOK_CODE, on_ret, begin=a, end=a)
        uc.ctl_flush_tb()

    def result(self, info=None):
        return dict(info or {}, events=self.tr.n, trace_bytes=self.tr.bytes, record_seconds=round(self.tr.t, 1),
                    open_at_end=[f'{a:08x}' for a, _ in self.stack],
                    skipped_no_ret_hook=[f'{a:08x}' for a in self.skipped],
                    closed_by_other_ret={f'{g:08x}<{f:08x}': n for (g, f), n in sorted(self.closed_by.items())},
                    calls={f'{a:08x}': n for a, n in sorted(self.calls.items())},
                    calls_made={f'{a:08x}': n for a, n in sorted(self.seen.items())})


def invoke(mc, callee, ecx, esp, edx=0):
    """Run the original at `callee`, esp at its entry (the return address
    slot, overwritten with the sentinel; the arguments above it)."""
    uc = mc.uc
    uc.mem_write(esp, struct.pack('<I', machine.SENTINEL))
    for reg in (UC_X86_REG_EAX, UC_X86_REG_EBX, UC_X86_REG_ESI, UC_X86_REG_EDI, UC_X86_REG_EBP):
        uc.reg_write(reg, 0)
    uc.reg_write(UC_X86_REG_ECX, ecx)
    uc.reg_write(UC_X86_REG_EDX, edx)
    uc.reg_write(UC_X86_REG_FPCW, 0x027f)
    uc.reg_write(UC_X86_REG_ESP, esp)
    pc = callee
    while True:
        mc.fault = None
        uc.emu_start(pc, machine.SENTINEL, count=1_000_000_000)
        if mc.fault:
            raise RuntimeError(mc.fault)
        pc = uc.reg_read(UC_X86_REG_EIP)
        if pc == machine.SENTINEL:
            break
    return uc.reg_read(UC_X86_REG_EAX)


def trace_call(mc, callee, ecx, esp, name, info=None, edx=0):
    """One call of the original, traced into copy/game-oracle/w1d/<name>.trace.
    Returns (result dict, eax)."""
    tr = Tracer(mc, os.path.join(OUTD, f'{name}.trace'), esp)
    hk = Hooks(mc, tr)
    t0 = time.time()
    eax = invoke(mc, callee, ecx, esp, edx)
    tr.close()
    res = hk.result(info)
    res.update(callee=f'{callee:08x}', eax=eax, seconds=round(time.time() - t0, 1))
    return res, eax


def save_result(name, res):
    json.dump(res, open(os.path.join(OUTD, f'{name}.json'), 'w'), indent=1)


def run(save, k, name, prepare=None, check_post=True):
    """Trace the load step whose pre record is k. prepare(mc): changes the
    input before the run (a variant); then the post comparison is skipped."""
    os.makedirs(OUTD, exist_ok=True)
    pre = load_pre(save, k)
    meta = pre['meta']
    assert meta['kind'] == 'pre', meta
    mc = to_vm(pre)
    if prepare:
        prepare(mc)
    res, eax = trace_call(mc, int(meta['callee'], 16), meta['ecx'], meta['esp'] - 4, name,
                          {'save': save, 'pre': k, 'variant': bool(prepare)})
    if check_post and not prepare:
        post = load_pre(save, k + 1)
        assert post['meta'].get('pre') == k, post['meta']
        snap = gstate.freeze_files(mc.snapshot())
        res['rerun_differs'] = [x for x in gstate.same(snap, post) if x not in ('mem.stack', 'mem.teb')]
        res['eax_post'] = post['meta'].get('eax')
    save_result(name, res)
    return res


def trace_state(name, upto):
    """The state at record `upto` of a trace (gstate.apply plus appended
    file rows)."""
    st = gstate.empty()
    with open(os.path.join(OUTD, f'{name}.trace'), 'rb') as f:
        k = 0
        while True:
            hd = f.read(4)
            if not hd:
                break
            blob = f.read(struct.unpack('<I', hd)[0])
            h, pay = gstate.decode(blob)
            old = dict(st['files'])
            gstate.apply(st, h, pay)
            for row in h['files']:
                if len(row) >= 9:
                    fa, po, n, keep = row[0], row[6], row[7], row[8]
                    st['files'][fa]['data'] = bytes(old[fa]['data'][:keep]) + bytes(pay[po:po + n])
            if k == upto:
                return st
            k += 1
    raise IndexError(upto)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--save', default='222')
    ap.add_argument('--step', type=int, required=True, help='number of the pre record')
    ap.add_argument('--name', required=True)
    a = ap.parse_args()
    r = run(a.save, a.step, a.name)
    print(json.dumps({k: v for k, v in r.items() if k != 'calls'}, indent=1))
    print(len(r['calls']), 'functions')


if __name__ == '__main__':
    main()
