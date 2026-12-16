"""W1-C: the original's text and string calls cut out of the real run
(start-up + load of a save), as fixtures for the JS ports.

The text functions are the rows of leg C in w1cd-claims.tsv plus the
callees their ports need that no leg claims (EXTRA). A call is top-level
when no other text function is running (the caller is the game's own code,
a stream function, a table loader...). Every top-level call gets an
ordinal; the run is deterministic, so two runs give the same ordinals.

  --select  run once with block hooks on the text functions: for every
            conditional jump of every text function the directions taken,
            and which top-level call first took each. Kept: the first 3
            top-level calls of each function, its 2^k-th ones, every call
            that took a direction no earlier call took, and (in the load)
            every top-level call made by GAME:load itself (not inside one of
            w1a_steps' steps). Writes copy/game-oracle/w1c/<save>/select.json.
  --save    run again and record the machine (CMGS, gstate.py) around each
            kept call: "pre" at its entry (ecx, esp, registers, 8 stack
            words), "post" at its return (eax, edx), and around each call a
            kept call makes to a stream function (W1-D's, see DCALLS):
            "dpre" at the call instruction and "dpost" after it. Record 0 is
            full, every later one the change from the one before.
            Writes copy/game-oracle/w1c/<save>/NNNNN.cmgs and index.json.

Output is save-derived (copy/ only).

  heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w1c_trace.py --select --save-name 222
  heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w1c_trace.py --record --save-name 222
"""
import argparse
import collections
import json
import os
import struct
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import gamevm                     # noqa: E402
import gstate                     # noqa: E402
import heapmap                    # noqa: E402
import w0                         # noqa: E402
import w1a_steps                  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
# callees of the leg-C functions that no leg claims (first run at start-up,
# or only on paths the load does not take)
EXTRA = [0x0047bd50, 0x00979f40, 0x009c5fc0, 0x009c64c0, 0x009c54b0, 0x009be4e0]
# CRT import thunks: a jmp through the import table, no ret of their own
THUNKS = {0x00a401be, 0x00a401c4, 0x00a401ca}
# stream functions (W1-D) called by text functions: read i32, read u16,
# write u16 (length), write u16 (unit)
DCALLS = {0x00974210, 0x009741b0, 0x00974440, 0x00974410}


def out_dir(save):
    return os.path.join(gamevm.OUT, 'w1c', save)


def functions():
    """{entry: (name, bytes)} from the Ghidra export."""
    fn = {}
    for line in open(os.path.join(heapmap.RE, 'export', 'functions.tsv'), encoding='utf-8'):
        f = line.rstrip('\n').split('\t')
        if f[0] != 'entry':
            fn[int(f[0], 16)] = (f[1], int(f[2]))
    return fn


def text_functions():
    rows = []
    for line in open(os.path.join(HERE, 'w1cd-claims.tsv'), encoding='utf-8'):
        f = line.rstrip('\n').split('\t')
        if len(f) > 3 and f[3] == 'C':
            rows.append(int(f[0], 16))
    fn = functions()
    return {a: fn[a] for a in rows + EXTRA}


def analyse(mc, funcs):
    """Per function: ret instruction addresses, conditional jumps
    {end address: (jump address, target)}, and the stream calls in it
    {call address: (next address, callee)}."""
    from capstone import Cs, CS_ARCH_X86, CS_MODE_32
    cs = Cs(CS_ARCH_X86, CS_MODE_32)
    rets, jcc, dcalls = {}, {}, {}
    entries = set(functions())
    for a, (name, size) in funcs.items():
        if a in THUNKS:
            continue
        for i in cs.disasm(mc.read(a, size + 32), a):
            # The Ghidra size cuts the tail of 0047a710 (its second ret) and
            # the epilogue of 009c5fc0: read on to the int3 padding or the
            # next function.
            if i.address >= a + size and (i.mnemonic == 'int3' or i.address in entries):
                break
            m = i.mnemonic
            if m in ('ret', 'retn'):
                rets[i.address] = a
            elif (m.startswith('j') and m != 'jmp') or m in ('loop', 'loope', 'loopne', 'jecxz'):
                jcc[i.address + i.size] = (i.address, int(i.op_str, 16), a)
            elif m == 'call':
                try:
                    t = int(i.op_str, 16)
                except ValueError:
                    continue
                if t in DCALLS:
                    dcalls[i.address] = (i.address + i.size, t, a)
    return rets, jcc, dcalls


class Tracer:
    def __init__(self, save, mode, keep=None):
        self.save, self.mode = save, mode
        self.funcs = text_functions()
        self.lo_hi = sorted((a, a + s) for a, (n, s) in self.funcs.items() if a not in THUNKS)
        self.act = []                 # [func, entry esp]
        self.ord = 0                  # top-level calls so far
        self.per = collections.Counter()      # top-level calls per function
        self.calls = collections.Counter()    # all calls per function
        self.cur = None               # the running top-level call: dict
        self.passno = 0
        self.pending_steps = {}       # return address -> [esp]
        self.cover = {}               # (jump, taken) -> ordinal that first took it
        self.prev_end = None
        self.keep = keep or set()
        self.kept = {}                # ordinal -> why (select)
        self.index = []
        self.prev = None
        self.t_snap = 0.0
        self.dpending = {}            # next address -> record number of dpre
        self.dir = out_dir(save)
        os.makedirs(self.dir, exist_ok=True)

    # -- records (record mode) -------------------------------------------------
    def point(self, mc, meta):
        t = time.time()
        cur = gstate.freeze_files(mc.snapshot())
        h, pay = gstate.record(self.prev, cur, meta)
        k = len(self.index)
        size = gstate.write(os.path.join(self.dir, f'{k:05d}.cmgs'), h, pay)
        self.index.append(dict(meta, n=k, file_bytes=size, changed_bytes=sum(r[2] for r in h['ranges'])))
        self.prev = cur
        self.t_snap += time.time() - t
        return k

    def context(self):
        if self.passno == 0:
            return 'boot'
        return 'GAME:load' if not self.pending_steps else 'step'

    def install(self, mc):
        from unicorn import UC_HOOK_CODE, UC_HOOK_BLOCK
        from unicorn.x86_const import (UC_X86_REG_ESP, UC_X86_REG_ECX, UC_X86_REG_EAX, UC_X86_REG_EDX,
                                       UC_X86_REG_EBX, UC_X86_REG_ESI, UC_X86_REG_EDI, UC_X86_REG_EBP)
        from capstone import Cs, CS_ARCH_X86, CS_MODE_32
        cs = Cs(CS_ARCH_X86, CS_MODE_32)
        cs.detail = True
        uc = mc.uc
        rets, jcc, dcalls = analyse(mc, self.funcs)
        self.jcc = jcc
        self.n_dirs = 2 * len(jcc)
        entries = {a for a in self.funcs if a not in THUNKS}
        dnext = {nx: (ca, t, f) for ca, (nx, t, f) in dcalls.items()}
        sites = w1a_steps.call_sites(mc)
        at_call = {}
        at_ret = collections.defaultdict(list)
        for f, a, nxt, t, op in sites:
            at_call[a] = (f, t, op)
            at_ret[nxt].append(a)
        regs = (UC_X86_REG_EAX, UC_X86_REG_EBX, UC_X86_REG_ECX, UC_X86_REG_EDX, UC_X86_REG_ESI,
                UC_X86_REG_EDI, UC_X86_REG_EBP)

        def finish(esp_now):
            c = self.cur
            self.cur = None
            if c is None:
                return
            if self.mode == 'select':
                k, f = c['ord'], c['func']
                why = []
                if self.per[f] <= 3:
                    why.append('first')
                if self.per[f] & (self.per[f] - 1) == 0:
                    why.append('pow2')
                if c['new']:
                    why.append('new:%d' % c['new'])
                if c['ctx'] == 'GAME:load':
                    why.append('load')
                if why:
                    self.kept[k] = [f'{f:08x}', c['ctx'], ','.join(why)]
            elif c.get('rec') is not None:
                self.point(mc, {'kind': 'post', 'func': f'{c["func"]:08x}', 'ord': c['ord'], 'pre': c['rec'],
                                'eax': uc.reg_read(UC_X86_REG_EAX), 'edx': uc.reg_read(UC_X86_REG_EDX),
                                'esp': esp_now})

        def pop_to(esp):
            # entries whose frame is gone (esp at or above theirs)
            while self.act and self.act[-1][1] <= esp:
                self.act.pop()
                if not self.act:
                    finish(esp)

        def code(uc_, addr, size, _):
            esp = uc.reg_read(UC_X86_REG_ESP)
            # steps (context only), as w1a_steps
            if addr in at_ret:
                p = self.pending_steps.get(addr)
                if p is not None and p <= esp <= p + 0x200:
                    del self.pending_steps[addr]
            if addr in at_call:
                f, t, op = at_call[addr]
                if t is None:
                    t = w1a_steps.indirect_target(mc, op, cs.reg_name)
                    if t is not None and t in w1a_steps.SMALL:
                        t = -1
                if t != -1:
                    self.pending_steps[addr + size] = esp
            if addr in entries:
                pop_to(esp)
                self.calls[addr] += 1
                if not self.act:
                    self.ord += 1
                    self.per[addr] += 1
                    c = {'func': addr, 'ord': self.ord, 'ctx': self.context(), 'new': 0, 'rec': None}
                    self.cur = c
                    if self.mode == 'record' and self.ord in self.keep:
                        c['rec'] = self.point(mc, {
                            'kind': 'pre', 'func': f'{addr:08x}', 'ord': self.ord, 'ctx': c['ctx'],
                            'ecx': uc.reg_read(UC_X86_REG_ECX), 'esp': esp,
                            'regs': [uc.reg_read(r) for r in regs],
                            'args': list(struct.unpack('<8I', mc.read(esp + 4, 32)))})
                self.act.append([addr, esp])
            # (after the entry: 009c58d0 is a lone ret)
            if addr in rets:
                # esp points at the return address: the frame of the entry
                # with this esp ends here
                while self.act and self.act[-1][1] < esp:
                    self.act.pop()
                if self.act and self.act[-1][1] == esp:
                    self.act.pop()
                    if not self.act:
                        finish(esp)
            if self.mode == 'record' and self.cur is not None and self.cur.get('rec') is not None:
                if addr in dcalls:
                    nx, t, f = dcalls[addr]
                    self.dpending[nx] = self.point(mc, {
                        'kind': 'dpre', 'callee': f'{t:08x}', 'at': f'{addr:08x}', 'ord': self.cur['ord'],
                        'ecx': uc.reg_read(UC_X86_REG_ECX), 'esp': esp,
                        'args': list(struct.unpack('<4I', mc.read(esp, 16)))})
                if addr in dnext and addr in self.dpending:
                    k = self.dpending.pop(addr)
                    self.point(mc, {'kind': 'dpost', 'callee': f'{dnext[addr][1]:08x}', 'ord': self.cur['ord'],
                                    'dpre': k, 'eax': uc.reg_read(UC_X86_REG_EAX)})

        hooked = set(at_call) | set(at_ret) | set(rets) | entries
        if self.mode == 'record':
            hooked |= set(dcalls) | set(dnext)
        for a in sorted(hooked):
            uc.hook_add(UC_HOOK_CODE, code, begin=a, end=a)

        if self.mode == 'select':
            def block(uc_, addr, size, _):
                pe = self.prev_end
                self.prev_end = addr + size
                j = jcc.get(pe)
                if j is None:
                    return
                if addr == j[1]:
                    key = (j[0], 1)
                elif addr == pe:
                    key = (j[0], 0)
                else:
                    return
                if key not in self.cover:
                    self.cover[key] = self.ord
                    if self.cur is not None:
                        self.cur['new'] += 1
            for lo, hi in self.lo_hi:
                uc.hook_add(UC_HOOK_BLOCK, block, begin=lo, end=hi - 1)
        uc.ctl_flush_tb()


def run(save, mode, keep=None):
    tr = Tracer(save, mode, keep)
    if mode == 'record':
        for x in os.listdir(tr.dir):
            if x.endswith('.cmgs'):
                os.remove(os.path.join(tr.dir, x))
    res = {'save': save, 'mode': mode}
    init = gamevm.GameVM.__init__
    real_call_long = gamevm.GameVM.call_long

    def patched(self, *x, **k):
        init(self, *x, **k)
        tr.install(self)

    def call_long(self, addr, *x, **k):
        if addr == w0.LOAD_GAME:
            tr.passno += 1
        return real_call_long(self, addr, *x, **k)
    gamevm.GameVM.__init__ = patched
    gamevm.GameVM.call_long = call_long
    run_dir = os.path.join(tr.dir, 'run')
    os.makedirs(run_dir, exist_ok=True)
    w0.out_dir = lambda s: run_dir           # never touch W0's own files
    t = time.time()
    mc, log = w0.load(save)
    gamevm.GameVM.__init__ = init
    gamevm.GameVM.call_long = real_call_long
    res.update(seconds=round(time.time() - t, 1), stopped=log.get('stopped'), top_level_calls=tr.ord,
               calls={f'{a:08x}': n for a, n in sorted(tr.calls.items())},
               top_level={f'{a:08x}': n for a, n in sorted(tr.per.items())})
    if mode == 'select':
        allj = {}
        for end, (j, t_, f) in tr.jcc.items():
            allj.setdefault(f'{f:08x}', []).append(j)
        res['directions'] = {
            f: {'jumps': len(js), 'taken': sum(1 for j in js for d in (0, 1) if (j, d) in tr.cover),
                'missing': [f'{j:08x}:{"taken" if d else "not"}' for j in sorted(js) for d in (0, 1)
                            if (j, d) not in tr.cover]}
            for f, js in sorted(allj.items())}
        res['cover'] = {f'{j:08x}:{d}': k for (j, d), k in sorted(tr.cover.items())}
        res['kept'] = {str(k): v for k, v in sorted(tr.kept.items())}
        res['kept_by_ctx'] = dict(collections.Counter(v[1] for v in tr.kept.values()))
        json.dump(res, open(os.path.join(tr.dir, 'select.json'), 'w'), indent=1)
        print(json.dumps({k: v for k, v in res.items() if k not in ('cover', 'kept', 'directions')}, indent=1))
        print('kept', len(tr.kept), 'directions', sum(v['taken'] for v in res['directions'].values()),
              '/', tr.n_dirs)
    else:
        tr.point(mc, {'kind': 'end'})
        res['records'] = len(tr.index)
        res['snapshot_seconds'] = round(tr.t_snap, 1)
        res['unfinished'] = tr.cur is not None
        json.dump({'result': res, 'records': tr.index}, open(os.path.join(tr.dir, 'index.json'), 'w'), indent=1)
        print(json.dumps({k: v for k, v in res.items() if k not in ('calls', 'top_level')}, indent=1))


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--save-name', default='222')
    ap.add_argument('--select', action='store_true')
    ap.add_argument('--record', action='store_true')
    ap.add_argument('--max', type=int, default=0, help='record at most this many kept calls (0: all)')
    a = ap.parse_args()
    if a.select:
        run(a.save_name, 'select')
    if a.record:
        sel = json.load(open(os.path.join(out_dir(a.save_name), 'select.json')))
        keep = sorted(int(k) for k in sel['kept'])
        if a.max:
            keep = keep[:a.max]
        run(a.save_name, 'record', set(keep))


if __name__ == '__main__':
    main()
