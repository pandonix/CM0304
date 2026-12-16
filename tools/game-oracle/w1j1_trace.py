"""W1-J1: the rule-group settings step 007aff50 (called by
RULE_GROUP_MANAGER::load 007b0e80 at 007b1025), mapped and traced.

  --map     re-run the step from its pre record with one block hook and
            write every function entered, how often, the dynamic caller ->
            callee counts and each function's W1 leg
            (copy/game-oracle/w1j1/map.json).
  --trace   re-run the step with an entry and an exit record at every call
            of a J1 function, and at every call of another function made
            directly from a recorded J1 call (the stand-ins the JS tests
            replay); calls inside a non-J1 call are not recorded. Output
            copy/game-oracle/w1j1/<name>.trace (+ .json).

The record format is that of tools/game-oracle/w1d_trace.py (CMGS deltas,
src/test/game-trace.js reads it), with two differences for speed and
exactness: the .data and heap regions are diffed only on pages written
since the previous record (a Unicorn write hook plus the Python stand-ins'
own writes), and at 1-byte granularity, so a range holds only bytes that
changed. Both runs check the re-run against the step's post record.

  copy/venv-oracle/bin/python -I tools/game-oracle/w1j1_trace.py --map
  copy/venv-oracle/bin/python -I tools/game-oracle/w1j1_trace.py --trace --name step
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
import gamevm                                  # noqa: E402
import gstate                                  # noqa: E402
import machine                                 # noqa: E402
import where                                   # noqa: E402
from unicorn import UC_HOOK_BLOCK, UC_HOOK_CODE, UC_HOOK_MEM_WRITE   # noqa: E402
from unicorn.x86_const import (UC_X86_REG_EAX, UC_X86_REG_EBP, UC_X86_REG_EBX, UC_X86_REG_ECX,  # noqa: E402
                               UC_X86_REG_EDI, UC_X86_REG_EDX, UC_X86_REG_EIP, UC_X86_REG_ESI,
                               UC_X86_REG_ESP, UC_X86_REG_FPCW)

ROOT = os.path.dirname(os.path.dirname(HERE))
STEPS = os.path.join(gamevm.OUT, 'steps')
OUTD = os.path.join(gamevm.OUT, 'w1j1')
LEDGER = os.path.join(HERE, 'w1-ledger.tsv')
FUNCS = os.path.join(ROOT, 'copy', 're', 'cm0304-4.1.5-chs', 'export', 'functions.tsv')
STEP_CALL = '007b1025'
TEXT_LO, TEXT_HI = 0x00401000, 0x00ab5000
STACK_SLACK = 0x10000
PAGE = 4096


def legs():
    out = {}
    for line in open(LEDGER):
        if line[:1] in '#a':
            continue
        r = line.rstrip('\n').split('\t')
        out[int(r[0], 16)] = (r[1], int(r[2]), r[3])
    return out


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


def step_pre(save):
    idx = json.load(open(os.path.join(STEPS, save, 'index.json')))['records']
    return next(i for i, r in enumerate(idx) if r['kind'] == 'pre' and r.get('call') == STEP_CALL)


def invoke(mc, callee, ecx, esp, edx=0):
    """Run the original at `callee`, esp at its entry (the return address
    slot, overwritten with the sentinel)."""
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


def check_post(mc, save, k, res):
    post = load_pre(save, k + 1)
    assert post['meta'].get('pre') == k, post['meta']
    snap = gstate.freeze_files(mc.snapshot())
    res['rerun_differs'] = [x for x in gstate.same(snap, post) if x not in ('mem.stack', 'mem.teb')]
    res['eax_post'] = post['meta'].get('eax')


# -- map --------------------------------------------------------------------------------

def do_map(save):
    k = step_pre(save)
    pre = load_pre(save, k)
    meta = pre['meta']
    mc = to_vm(pre)
    keys, rows = where.table()
    entries = set(keys)
    calls = collections.Counter()
    edges = collections.Counter()
    stack = []                                  # [(esp at entry, function)]

    def block(uc, addr, size, _):
        if addr in entries:
            esp = uc.reg_read(UC_X86_REG_ESP)
            # a sibling call enters at the same esp as the one before it
            while stack and esp >= stack[-1][0]:
                stack.pop()
            caller = stack[-1][1] if stack else 0
            calls[addr] += 1
            edges[(caller, addr)] += 1
            stack.append((esp, addr))

    h = mc.uc.hook_add(UC_HOOK_BLOCK, block, begin=TEXT_LO, end=TEXT_HI - 1)
    mc.uc.ctl_flush_tb()
    t0 = time.time()
    eax = invoke(mc, int(meta['callee'], 16), meta['ecx'], meta['esp'] - 4)
    mc.uc.hook_del(h)
    res = {'save': save, 'pre': k, 'eax': eax, 'seconds': round(time.time() - t0, 1)}
    check_post(mc, save, k, res)
    lg = legs()
    info = {r[0]: (r[1], r[2]) for r in rows}
    res['functions'] = {f'{a:08x}': {'name': info.get(a, ('?', 0))[0], 'bytes': info.get(a, ('?', 0))[1],
                                     'leg': lg.get(a, ('', 0, '-'))[2], 'calls': n}
                        for a, n in sorted(calls.items())}
    res['edges'] = [[f'{x:08x}', f'{y:08x}', n] for (x, y), n in sorted(edges.items())]
    os.makedirs(OUTD, exist_ok=True)
    json.dump(res, open(os.path.join(OUTD, 'map.json'), 'w'), indent=1)
    by = collections.Counter(v['leg'] for v in res['functions'].values())
    print(json.dumps({k: v for k, v in res.items() if k not in ('functions', 'edges')}), dict(by))


# -- trace ------------------------------------------------------------------------------

def ret_sites(mc, funcs):
    """{ret address: function} of each function's own bytes (to the next
    function's entry or the first int3). Import thunks and DLL code are
    left out (no ret hook, no entry hook)."""
    from capstone import Cs, CS_ARCH_X86, CS_MODE_32
    entries = sorted(int(line.split('\t')[0], 16) for line in open(FUNCS) if not line.startswith('entry'))
    nxt = dict(zip(entries, entries[1:] + [entries[-1] + 0x1000]))
    cs = Cs(CS_ARCH_X86, CS_MODE_32)
    rets, skipped = {}, []
    for a in sorted(funcs):
        n = min(nxt.get(a, a + 0x100) - a, 0x4000)
        ins = list(cs.disasm(mc.read(a, n), a))
        if not ins or (ins[0].mnemonic == 'jmp' and '[' in ins[0].op_str) or a >= 0x00a3ff00:
            skipped.append(a)
            continue
        for i in ins:
            if i.mnemonic == 'int3':
                break
            if i.mnemonic in ('ret', 'retn'):
                rets[i.address] = a
    return rets, skipped


class Tracer:
    """CMGS delta records; .data and heap diffed on written pages only."""

    def __init__(self, mc, out_path, esp0):
        self.mc = mc
        self.f = open(out_path, 'wb')
        self.first = True
        self.lo = esp0 - STACK_SLACK
        self.dirty = set()                      # absolute page numbers
        self.n = 0
        self.bytes = 0
        self.t = 0.0
        self.alloc_touched = set()
        uc = mc.uc

        def on_write(uc_, access, addr, size, value, _):
            self.dirty.add(addr >> 12)
            self.dirty.add((addr + size - 1) >> 12)

        uc.hook_add(UC_HOOK_MEM_WRITE, on_write, begin=gamevm.DATA_LO, end=gamevm.DATA_HI - 1)
        uc.hook_add(UC_HOOK_MEM_WRITE, on_write, begin=machine.HEAP, end=machine.HEAP + machine.HEAP_SIZE - 1)
        # the Python stand-ins write with uc.mem_write (no hook fires)
        raw = uc.mem_write

        def mem_write(addr, data):
            n = len(data)
            if n:
                for p in range(addr >> 12, ((addr + n - 1) >> 12) + 1):
                    self.dirty.add(p)
            return raw(addr, data)
        uc.mem_write = mem_write
        # allocator: the keys whose size changed
        for name in ('alloc', 'free'):
            f = getattr(mc, name)

            def wrap(*a, _f=f, _n=name):
                r = _f(*a)
                if _n == 'alloc':
                    self.alloc_touched.add(r)
                elif a and a[0]:
                    self.alloc_touched.add(a[0])
                return r
            setattr(mc, name, wrap)
        rf = mc.cdecl['realloc']

        def realloc(m, p, *a):
            q = rf(m, p, *a)
            self.alloc_touched.update((p, q))
            return q
        mc.cdecl['realloc'] = realloc
        uc.ctl_flush_tb()

    def region_mem(self, name, lo, hi):
        return bytearray(self.mc.read(lo, hi - lo))

    def record(self, meta):
        t = time.time()
        mc = self.mc
        regs = {name: (lo, hi) for name, lo, hi in mc.regions()}
        h = {'kind': 'full' if self.first else 'delta', 'meta': meta, 'regions': {}, 'ranges': []}
        pay = gstate.Payload()
        if self.first:
            self.prev = {}
            for r in ('data', 'heap', 'teb'):
                lo, hi = regs[r]
                b = self.region_mem(r, lo, hi)
                self.prev[r] = b
                h['regions'][r] = [gstate.BASES[r], len(b)]
                if len(b):
                    h['ranges'].append([r, 0, len(b), pay.add(bytes(b))])
            lo, hi = regs['stack']
            b = mc.read(self.lo, hi - self.lo)
            self.prev['stack'] = b
            h['regions']['stack'] = [lo, hi - lo]
            h['ranges'].append(['stack', self.lo - lo, len(b), pay.add(b)])
            self.dirty.clear()
        else:
            for r in ('data', 'heap'):
                lo, hi = regs[r]
                h['regions'][r] = [gstate.BASES[r], hi - lo]
                prev = self.prev[r]
                if len(prev) < hi - lo:
                    prev.extend(bytes(hi - lo - len(prev)))
                elif len(prev) > hi - lo:
                    del prev[hi - lo:]
                for p in sorted(self.dirty):
                    a = p << 12
                    if a < lo or a >= hi:
                        continue
                    n = min(PAGE, hi - a)
                    cur = mc.read(a, n)
                    off = a - lo
                    old = prev[off:off + n]
                    if old == cur:
                        continue
                    for o2, m2 in gstate.diff_ranges(old, cur, gran=1):
                        h['ranges'].append([r, off + o2, m2, pay.add(cur[o2:o2 + m2])])
                    prev[off:off + n] = cur
            lo, hi = regs['teb']
            b = bytearray(mc.read(lo, hi - lo))
            h['regions']['teb'] = [gstate.BASES['teb'], len(b)]
            for off, n in gstate.diff_ranges(self.prev['teb'], b, gran=1):
                h['ranges'].append(['teb', off, n, pay.add(bytes(b[off:off + n]))])
            self.prev['teb'] = b
            lo, hi = regs['stack']
            h['regions']['stack'] = [lo, hi - lo]
            b = mc.read(self.lo, hi - self.lo)
            # whole dwords (aligned to self.lo, which is): a write that
            # leaves some bytes of a dword as they were still gives the reader
            # the whole value, whatever the reader's stack held there
            for off, n in gstate.diff_ranges(self.prev['stack'], b, gran=4):
                h['ranges'].append(['stack', self.lo - lo + off, n, pay.add(b[off:off + n])])
            # at the exit of a call the reader replays (not J1), its whole
            # frame and arguments as they are now: the reader's stack below
            # the call is not the original's (no return addresses, saved
            # registers), and code after the call reads leftovers there
            fs = meta.get('frame')
            if fs:
                a0, a1 = max(fs[0], self.lo), min(fs[1], hi)
                if a1 > a0:
                    h['ranges'].append(['stack', a0 - lo, a1 - a0, pay.add(b[a0 - self.lo:a1 - self.lo])])
            self.prev['stack'] = b
            self.dirty.clear()
        sc = mc.sizes
        if self.first:
            items, dels = sorted(sc.items()), []
        else:
            items = sorted((k, sc[k]) for k in self.alloc_touched if k in sc)
            dels = sorted(k for k in self.alloc_touched if k not in sc and k in self.prev_keys)
        self.prev_keys = set(sc) if self.first else (self.prev_keys | {k for k, _ in items}) - set(dels)
        self.alloc_touched = set()
        h['sizes'] = {'reset': self.first,
                      'set': [pay.add(struct.pack(f'<{2 * len(items)}I', *[x for kv in items for x in kv])), len(items)],
                      'del': [pay.add(struct.pack(f'<{len(dels)}I', *dels)), len(dels)]}
        # free lists: whole in the first record, then only the lists that
        # changed (an empty one dropped), flagged free_delta; the reader
        # (src/game/game-rules-replay.js) carries the rest over. The
        # lists are long (tens of thousands of blocks) and most calls
        # here leave them alone.
        cur = {cap: lst for cap, lst in mc.free_lists.items() if lst}
        if self.first:
            h['free'] = [[cap, pay.add(struct.pack(f'<{len(lst)}I', *lst)), len(lst)] for cap, lst in sorted(cur.items())]
        else:
            ch = sorted(cap for cap in set(cur) | set(self.prev_free) if cur.get(cap) != self.prev_free.get(cap))
            h['free'] = [[cap, pay.add(struct.pack(f'<{len(cur.get(cap, []))}I', *cur.get(cap, []))), len(cur.get(cap, []))]
                         for cap in ch]
            h['free_delta'] = 1
        self.prev_free = {cap: list(lst) for cap, lst in cur.items()} if self.first else \
            self._upd_free(cur, h["free"])
        h['brk'], h['live'], h['tick'], h['rand'] = mc.brk, mc.live, mc.tick, mc.rand_state
        h['tm'], h['next_find'] = mc.tm_buf, mc.next_find
        # this step opens no file and writes no overlay: kept as at the start
        if self.first:
            h['files'] = [[fa, o.path, o.mode, o.pos, bool(o.writing), bool(o.dirty), pay.add(bytes(o.data)), len(o.data)]
                          for fa, o in sorted(mc.files.items())]
            ov = mc.vfs.overlay
            h['vfs'] = {'set': [[k, pay.add(v), len(v)] for k, v in sorted(ov.items())], 'del': [],
                        'deleted': sorted(mc.vfs.deleted), 'dirs': sorted(mc.vfs.dirs)}
            self.files_key = self.fkey()
            self.vfs_n = (len(mc.vfs.deleted), len(mc.vfs.dirs))
        else:
            assert self.fkey() == self.files_key, 'files changed'
            h['files'] = [[fa, o.path, o.mode, o.pos, bool(o.writing), bool(o.dirty), -1, len(o.data)]
                          for fa, o in sorted(mc.files.items())]
            # unchanged (asserted by count): left to the reader
            assert (len(mc.vfs.deleted), len(mc.vfs.dirs)) == self.vfs_n, 'vfs changed'
            h['vfs'] = {'set': [], 'del': [], 'deleted': [], 'dirs': [], 'same': 1}
        h['finds'] = [[k, [list(e) for e in v]] for k, v in sorted(mc.finds.items())]
        blob = gstate.encode(h, pay, level=1)
        self.f.write(struct.pack('<I', len(blob)))
        self.f.write(blob)
        self.bytes += len(blob) + 4
        self.first = False
        self.n += 1
        self.t += time.time() - t

    def _upd_free(self, cur, rows):
        pf = self.prev_free
        for cap, _, n in rows:
            if n:
                pf[cap] = list(cur[cap])
            else:
                pf.pop(cap, None)
        return pf

    def fkey(self):
        mc = self.mc
        return (tuple((fa, o.path, o.mode, o.pos, id(o.data), len(o.data)) for fa, o in sorted(mc.files.items())),
                tuple(sorted((k, id(v)) for k, v in mc.vfs.overlay.items())))

    def close(self):
        self.f.close()


FRAME_BELOW = 0x400    # bytes of a replayed call's frame kept whole at its exit


class Hooks:
    """Entry/exit records: every call of a J1 function, and every call of
    another function made while the innermost recorded call is a J1 one."""

    def __init__(self, mc, tracer, funcs, j1):
        self.rets, self.skipped = ret_sites(mc, funcs)
        self.tr = tracer
        self.stack = []                          # [(func, entry esp)] of recorded calls
        self.calls = collections.Counter()
        self.made = collections.Counter()
        self.closed_by = collections.Counter()
        uc = mc.uc

        def on_entry(uc_, addr, size, _):
            self.made[addr] += 1
            if addr not in j1 and not (self.stack and self.stack[-1][0] in j1):
                return
            e = uc.reg_read(UC_X86_REG_ESP)
            words = list(struct.unpack('<8I', mc.read(e, 32)))
            self.stack.append((addr, e))
            self.calls[addr] += 1
            tracer.record({'ev': 'in', 'f': f'{addr:08x}', 'ecx': uc.reg_read(UC_X86_REG_ECX),
                           'edx': uc.reg_read(UC_X86_REG_EDX), 'esp': e, 'w': words, 'depth': len(self.stack)})

        def on_ret(uc_, addr, size, _):
            e = uc.reg_read(UC_X86_REG_ESP)
            f = self.rets[addr]
            while self.stack and self.stack[-1][1] <= e:
                g, ge = self.stack.pop()
                if g != f:
                    self.closed_by[(g, f)] += 1
                meta = {'ev': 'out', 'f': f'{g:08x}', 'eax': uc.reg_read(UC_X86_REG_EAX),
                        'edx': uc.reg_read(UC_X86_REG_EDX), 'esp': ge, 'via': f'{f:08x}',
                        'depth': len(self.stack) + 1}
                if g not in j1:
                    meta['frame'] = [ge - FRAME_BELOW, ge + 0x20]
                tracer.record(meta)

        # a function that tail-jumps into a Python stand-in (00979980 ->
        # towlower) returns with it: no ret of its own runs, so its exit
        # is recorded when the stand-in returns to the same return address
        def wrap(f):
            def g(m, *a):
                esp = uc.reg_read(UC_X86_REG_ESP)
                r = f(m, *a)
                while self.stack and self.stack[-1][1] == esp:
                    gf, ge = self.stack.pop()
                    tracer.record({'ev': 'out', 'f': f'{gf:08x}',
                                   'eax': (uc.reg_read(UC_X86_REG_EAX) if r is None else r) & 0xffffffff,
                                   'edx': uc.reg_read(UC_X86_REG_EDX), 'esp': ge, 'via': 'stand-in',
                                   'depth': len(self.stack) + 1})
                return r
            return g
        for k in list(mc.cdecl):
            mc.cdecl[k] = wrap(mc.cdecl[k])
        for k in list(mc.stdcall):
            n, h = mc.stdcall[k]
            mc.stdcall[k] = (n, wrap(h))

        for a in sorted(set(funcs) - set(self.skipped)):
            uc.hook_add(UC_HOOK_CODE, on_entry, begin=a, end=a)
        for a in sorted(self.rets):
            uc.hook_add(UC_HOOK_CODE, on_ret, begin=a, end=a)
        uc.ctl_flush_tb()

    def result(self, info):
        return dict(info, events=self.tr.n, trace_bytes=self.tr.bytes, record_seconds=round(self.tr.t, 1),
                    open_at_end=[f'{a:08x}' for a, _ in self.stack],
                    skipped_no_ret_hook=[f'{a:08x}' for a in self.skipped],
                    closed_by_other_ret={f'{g:08x}<{f:08x}': n for (g, f), n in sorted(self.closed_by.items())},
                    calls={f'{a:08x}': n for a, n in sorted(self.calls.items())},
                    calls_made={f'{a:08x}': n for a, n in sorted(self.made.items())})


def j1_functions():
    return {a for a, (_, _, leg) in legs().items() if leg == 'J1'}


def do_trace(save, name, prepare=None, entry=None):
    """Trace the step (or, with entry=(callee, ecx, esp), one call made on
    the step's pre state after prepare(mc))."""
    k = step_pre(save)
    pre = load_pre(save, k)
    meta = pre['meta']
    mc = to_vm(pre)
    if prepare:
        prepare(mc)
    mp = json.load(open(os.path.join(OUTD, 'map.json')))
    funcs = {int(a, 16) for a in mp['functions']}
    j1 = j1_functions()
    funcs |= j1 & set(entry[3] if entry and len(entry) > 3 else ())
    os.makedirs(OUTD, exist_ok=True)
    callee, ecx, esp = (int(meta['callee'], 16), meta['ecx'], meta['esp'] - 4) if not entry else entry[:3]
    tr = Tracer(mc, os.path.join(OUTD, f'{name}.trace'), esp)
    hk = Hooks(mc, tr, funcs, j1)
    t0 = time.time()
    eax = invoke(mc, callee, ecx, esp)
    tr.close()
    res = hk.result({'save': save, 'pre': k, 'variant': bool(prepare or entry)})
    res.update(callee=f'{callee:08x}', eax=eax, seconds=round(time.time() - t0, 1))
    if not prepare and not entry:
        check_post(mc, save, k, res)
    json.dump(res, open(os.path.join(OUTD, f'{name}.json'), 'w'), indent=1)
    return res, mc


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--save', default='222')
    ap.add_argument('--map', action='store_true')
    ap.add_argument('--trace', action='store_true')
    ap.add_argument('--name', default='step')
    a = ap.parse_args()
    if a.map:
        do_map(a.save)
    if a.trace:
        res, _ = do_trace(a.save, a.name)
        print(json.dumps({k: v for k, v in res.items() if k not in ('calls', 'calls_made')}, indent=1))


if __name__ == '__main__':
    main()
