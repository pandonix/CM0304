"""W2-MAP: the original's advance-one-day cut into steps, one state file per step.

Runs exactly what w0.py `day` runs (continue_one_day from loaded.state: the
humans marked ready, the stop date one day ahead, then main-loop passes until
GAME's running flag clears) and records the machine state before and after
each step, in W1's CMGS format (gstate.py) with W1-Z9's entry registers, so
that a JS runner (w2s_steps.js) can run our ports from a step's `pre` record
and compare with its `post` record.

The steps, outermost first (a step can contain steps):

  L0  one pass of the main loop (00982450's order), driven from Python as W0
      does: the kernel's delivery of its local message queue (009984b0, in
      place of the kernel's slot 3) and every process's slot 3 that is not
      the shared `xor eax,eax; ret` (00401870): GAME 0043f9d0, MATCHDAY
      0061bbc0, NOTES 00650b30. Key call address 00982482 (the slot-3 call in
      00982450).
  L1  the message deliveries inside L0: the broadcast loop's slot-4 call
      (00996206, every process gets the time message; 0045fb70 = `ret 8` is
      skipped) and the kernel delivery's slot-5 call (009984eb; 004518a0 =
      `ret 0xc` is skipped).
  L2  the direct and indirect calls made by the per-process handlers (the
      slot-3 functions above, every slot-4 and slot-5 handler) and by
      play_fixture 0061a7e0: each a step unless the callee is an import
      thunk, a shared stub, or a function of at most 200 bytes (w1a_steps
      SMALL; MATCH::MATCH 008e9170 is kept). At most CAP calls per call site
      are cut out; later calls at that site stay inside the enclosing step.

A step that changes nothing outside the stack (data, heap, allocator,
counters, files) is a no-op: its records are not written, only counted in
index.json 'noops' (callee, call site, count). Its stack bytes go into the
next record. A pre record is written only once its step (or a step inside
it) turns out to change something; enclosing steps' pre records are written
first, so records stay in time order.

Records are CMGS files NNNN.cmgs (four digits): 0000 'start' (full) is the
state after continue's set-up, before the first main-loop pass; later ones
are deltas; the last is 'end'. Every record is read back and applied to a
replay that must equal the machine at that point (as w1a_steps.py does). The
end state's digest is compared with W0's day.json digest when the run starts
from loaded.state for one day (recording must not change the run).

Output (save-derived, gitignored): copy/game-oracle/w2steps/<save>[-<tag>]/
  NNNN.cmgs, index.json (per record: kind, level, step function, call
  address, callee, pass, date, registers, sizes of the change; noops; result).

  heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2a_steps.py --save 222
  copy/venv-oracle/bin/python -I tools/game-oracle/w2a_steps.py --save 222 --verify   (replay check, no Unicorn)
  copy/venv-oracle/bin/python -I tools/game-oracle/w2a_steps.py --save 222 --check    (reverse check of --verify)
Options: --from FILE (a state pickle in W0's form; default the save's
loaded.state), --days N (stop date N days ahead; default 1), --tag T,
--cap N (per call site, default 64), --no-l2, --max-ticks N (smoke runs).
"""
import argparse
import collections
import json
import os
import pickle
import struct
import sys
import time
import zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import gamevm                     # noqa: E402
import gstate                     # noqa: E402
import heapdiff                   # noqa: E402
import w0                         # noqa: E402
import w1a_steps                  # noqa: E402
from gamevm import machine        # noqa: E402

LOOP_FUNC, LOOP_CALL = 0x00982450, 0x00982482      # main-loop pass, its slot-3 call
KERNEL_DELIVER = w0.KERNEL_DELIVER                  # 009984b0
BCAST_FUNC, BCAST_CALL = 0x009961c0, 0x00996206    # broadcast loop, its slot-4 call
DELIV_FUNC, DELIV_CALL = 0x009984b0, 0x009984eb    # kernel delivery, its slot-5 call
PLAY_FIXTURE = 0x0061a7e0
STUBS = {0x00401870: 'xor eax,eax; ret', 0x0045fb70: 'ret 8', 0x004518a0: 'ret 0xc', 0x00874dc0: 'ret 4',
         0x009c58d0: 'shared default'}
THUNKS = w1a_steps.THUNKS
KEEP = {0x008e9170, 0x008e01d0, PLAY_FIXTURE}
SMALL = w1a_steps.SMALL
REGS = w1a_steps.REGS
FUNCS = os.path.join(w1a_steps.heapmap.RE, 'export', 'functions.tsv')


def func_sizes():
    out = {}
    for line in open(FUNCS, encoding='utf-8'):
        f = line.rstrip('\n').split('\t')
        if f[0] != 'entry':
            out[int(f[0], 16)] = int(f[2])
    return out


def out_dir(save, tag=None):
    return os.path.join(gamevm.OUT, 'w2steps', save + (f'-{tag}' if tag else ''))


def state_path(save, src=None):
    if src:
        return src if os.path.isabs(src) else os.path.join(gamevm.OUT, save, src)
    return os.path.join(gamevm.OUT, save, 'loaded.state')


def handlers(mc, procs):
    """{slot-3/4/5 handler: (process class, slot)} that are not stubs."""
    vt = w0.vtable_names()
    out = {}
    for i, p in procs.items():
        cls = vt.get(mc.u32(p), '?')
        if cls in w0.UI_PROCESSES or i == 0:
            continue
        for slot in (3, 4, 5):
            f = mc.u32(mc.u32(p) + 4 * slot)
            if f not in STUBS:
                out.setdefault(f, (cls, slot))
    return out


def l2_sites(mc, funcs, sizes):
    """[(function, call address, next address, direct callee or None, operand)]"""
    from capstone import Cs, CS_ARCH_X86, CS_MODE_32
    cs = Cs(CS_ARCH_X86, CS_MODE_32)
    cs.detail = True
    out = []
    for f in sorted(funcs):
        for i in cs.disasm(mc.read(f, sizes[f]), f):
            if i.mnemonic != 'call':
                continue
            try:
                t = int(i.op_str, 16)
            except ValueError:
                t = None
            if t is not None and (t in THUNKS or t in STUBS or (t in SMALL and t not in KEEP)):
                continue
            out.append((f, i.address, i.address + i.size, t, i.operands[0]))
    return out


class Recorder:
    """Records with no-op elision: a step's pre snapshot is held until the
    step (or a step inside it) changes something outside the stack."""

    def __init__(self, d, cap):
        self.dir = d
        os.makedirs(d, exist_ok=True)
        for x in os.listdir(d):
            if x.endswith('.cmgs'):
                os.remove(os.path.join(d, x))
        self.index = []
        self.prev = None
        self.replay = gstate.empty()
        self.frames = []                 # open steps, outermost first
        self.pending = collections.defaultdict(list)   # return address -> [frame]
        self.noops = collections.Counter()
        self.capped = collections.Counter()
        self.site_calls = collections.Counter()
        self.mismatch = []
        self.t_snap = 0.0
        self.n_snap = 0
        self.cap = cap
        self.passno = 0
        self.mc = None

    def snap(self):
        t = time.time()
        s = gstate.freeze_files(self.mc.snapshot())
        self.t_snap += time.time() - t
        self.n_snap += 1
        return s

    def write(self, cur, meta):
        h, pay = gstate.record(self.prev, cur, meta)
        k = len(self.index)
        path = os.path.join(self.dir, f'{k:04d}.cmgs')
        size = gstate.write(path, h, pay)
        h2, pay2 = gstate.read(path)
        gstate.apply(self.replay, h2, pay2)
        bad = gstate.same(self.replay, cur)
        if bad:
            self.mismatch.append((k, bad))
        sp = self.prev['sizes'] if self.prev else {}
        sc = cur['sizes']
        self.index.append(dict(meta, n=k, file=os.path.basename(path), file_bytes=size, brk=cur['brk'],
                               live_blocks=len(sc), new_blocks=sum(1 for a in sc if a not in sp),
                               freed_blocks=sum(1 for a in sp if a not in sc), ranges=len(h['ranges']),
                               changed_bytes=sum(r[2] for r in h['ranges']), replay_ok=not bad))
        self.prev = cur
        return k

    def flush(self):
        for fr in self.frames:
            if fr['rec'] is None:
                fr['rec'] = self.write(fr['snap'], fr['meta'])
                fr['snap'] = None

    def open(self, meta):
        fr = {'meta': meta, 'snap': self.snap(), 'rec': None}
        self.frames.append(fr)
        return fr

    def close(self, fr, eax):
        assert self.frames and self.frames[-1] is fr, 'steps out of order'
        cur = self.snap()
        m = fr['meta']
        changed = fr['rec'] is not None or \
            [x for x in gstate.same(fr['snap'], cur) if x not in ('mem.stack', 'mem.teb')]
        if not changed:
            self.frames.pop()
            self.noops[(m['call'], m['callee'])] += 1
            return None
        self.flush()
        self.frames.pop()
        return self.write(cur, {'kind': 'post', 'level': m['level'], 'func': m['func'], 'call': m['call'],
                                'callee': m['callee'], 'pass': m['pass'], 'pre': fr['rec'], 'eax': eax})

    def pre_meta(self, level, func, call, callee, regs, esp, args):
        mc = self.mc
        return {'kind': 'pre', 'level': level, 'func': f'{func:08x}', 'call': f'{call:08x}',
                'callee': f'{callee:08x}' if callee is not None else None, 'pass': self.passno,
                'date': list(w0.date(mc)), 'ecx': regs['ecx'], 'esp': esp, 'args': args, 'regs': regs}

    # -- L1/L2 hooks -----------------------------------------------------------
    def install(self, sites):
        from unicorn import UC_HOOK_CODE
        from unicorn import x86_const
        from unicorn.x86_const import UC_X86_REG_ESP, UC_X86_REG_EAX
        from capstone import Cs, CS_ARCH_X86, CS_MODE_32
        cs = Cs(CS_ARCH_X86, CS_MODE_32)
        cs.detail = True
        mc = self.mc
        at_call, at_ret = {}, set()
        for lev, f, a, nxt, t, op in sites:
            at_call[a] = (lev, f, t, op, nxt)
            at_ret.add(nxt)

        def hook(uc, addr, size, _):
            esp = uc.reg_read(UC_X86_REG_ESP)
            if addr in at_ret:
                st = self.pending.get(addr)
                # the innermost open call returning here (the callee may pop
                # its stack arguments: stdcall, thiscall)
                if st and st[-1][0] <= esp <= st[-1][0] + 0x200:
                    e0, fr = st.pop()
                    self.close(fr, uc.reg_read(UC_X86_REG_EAX))
            if addr in at_call:
                lev, f, t, op, nxt = at_call[addr]
                if t is None:
                    t = w1a_steps.indirect_target(mc, op, cs.reg_name)
                    # a slot handler (L1) is a step whatever its size; an
                    # L2 callee only if it is not a small helper
                    if t is None or t in STUBS or t in THUNKS or (lev == 2 and t in SMALL and t not in KEEP):
                        return
                if lev == 2:
                    self.site_calls[addr] += 1
                    if self.site_calls[addr] > self.cap:
                        self.capped[(f'{addr:08x}', f'{t:08x}')] += 1
                        return
                args = list(struct.unpack('<6I', mc.read(esp, 24)))
                regs = {r: uc.reg_read(getattr(x86_const, 'UC_X86_REG_' + r.upper())) for r in REGS}
                fr = self.open(self.pre_meta(lev, f, addr, t, regs, esp, args))
                self.pending[nxt].append((esp, fr))
        for a in sorted(set(at_call) | at_ret):
            mc.uc.hook_add(UC_HOOK_CODE, hook, begin=a, end=a)
        mc.uc.ctl_flush_tb()

    # -- L0: one main-loop pass, as w0.main_loop_step ----------------------------
    def main_loop_step(self, mc, procs, ui=w0.UI_PROCESSES, names=None):
        self.passno += 1
        top = machine.STACK + machine.STACK_SIZE - 0x100     # machine.call's sp: no stack arguments
        for i in sorted(procs):
            p = procs[i]
            if i == 0:
                f, ecx = KERNEL_DELIVER, p - 0x1c
            elif names and names.get(i) in ui:
                continue
            else:
                f, ecx = mc.u32(mc.u32(p) + 0xc), p
            fr = None
            if f not in STUBS:
                regs = {r: 0 for r in REGS}
                regs.update(ecx=ecx, esp=top)
                args = list(struct.unpack('<6I', mc.read(top, 24)))
                fr = self.open(self.pre_meta(0, LOOP_FUNC, LOOP_CALL, f, regs, top, args))
            r, _ = mc.call(f, [], ecx=ecx, limit=200_000_000_000)
            if fr is not None:
                self.close(fr, r)
            if i == 0:
                continue
            r = machine.s32(r)
            if 0 < r < 3:
                return r
        return 0


def continue_days(mc, game, rec, days=1, max_ticks=4000):
    """w0.continue_one_day with the stop date `days` ahead (1: the same as W0)
    and the recorder's main-loop pass."""
    if days == 1:
        real = w0.main_loop_step
        w0.main_loop_step = rec.main_loop_step
        try:
            return w0.continue_one_day(mc, game, max_ticks=max_ticks)
        finally:
            w0.main_loop_step = real
    real_add = w0.DATE_ADD
    real_call = mc.call

    def call(addr, args=(), *a, **k):           # the continue's date + 1 -> + days
        if addr == real_add and list(args)[1:] == [1]:
            args = [args[0], days]
        return real_call(addr, args, *a, **k)
    mc.call = call
    real = w0.main_loop_step
    w0.main_loop_step = rec.main_loop_step
    try:
        first = True

        def step(mc2, procs, **k):
            nonlocal first
            if first:
                mc.call = real_call
                first = False
            return rec.main_loop_step(mc2, procs, **k)
        w0.main_loop_step = step
        return w0.continue_one_day(mc, game, max_ticks=max_ticks)
    finally:
        w0.main_loop_step = real
        mc.call = real_call


def run(save, src=None, tag=None, days=1, cap=64, l2=True, max_ticks=4000):
    t0 = time.time()
    st = pickle.loads(zlib.decompress(open(state_path(save, src), 'rb').read()))
    mc = gamevm.GameVM()
    mc.restore(st)
    mc.uc.ctl_flush_tb()
    game = st['game']
    del st
    rec = Recorder(out_dir(save, tag), cap)
    rec.mc = mc
    procs = w0.processes(mc)
    hs = handlers(mc, procs)
    sizes = func_sizes()
    sites = [(1, BCAST_FUNC, BCAST_CALL, BCAST_CALL + 3, None, None), (1, DELIV_FUNC, DELIV_CALL, DELIV_CALL + 3, None, None)]
    from capstone import Cs, CS_ARCH_X86, CS_MODE_32
    cs = Cs(CS_ARCH_X86, CS_MODE_32)
    cs.detail = True
    for a in (BCAST_CALL, DELIV_CALL):          # the operand of the indirect slot call
        ins = next(cs.disasm(mc.read(a, 3), a))
        sites = [s if s[2] != a else s[:5] + (ins.operands[0],) for s in sites]
    l2funcs = set(hs) | {PLAY_FIXTURE}
    if l2:
        sites += [(2,) + s for s in l2_sites(mc, l2funcs, sizes)]
    rec.install(sites)
    res = {'save': save, 'from': state_path(save, src), 'days': days, 'cap': cap,
           'handlers': {f'{f:08x}': list(v) for f, v in sorted(hs.items())},
           'l2_functions': sorted(f'{f:08x}' for f in l2funcs) if l2 else [],
           'sites': len(sites)}
    # record 0: after continue's set-up, at the first main-loop pass
    real_mls = rec.main_loop_step

    def first_pass(mc2, procs2, **k):
        if rec.passno == 0 and not rec.index:
            rec.write(rec.snap(), {'kind': 'start', 'pass': 0, 'date': list(w0.date(mc2)), 'game': game})
        return real_mls(mc2, procs2, **k)
    rec.main_loop_step = first_pass
    t1 = time.time()
    out = continue_days(mc, game, rec, days, max_ticks)
    res['run'] = out
    res['seconds_day'] = round(time.time() - t1, 1)
    end = rec.snap()
    rec.write(end, {'kind': 'end', 'pass': rec.passno, 'date': list(w0.date(mc))})
    res['digest'] = heapdiff.digest(mc.snapshot())
    ref = os.path.join(gamevm.OUT, save, 'day.json')
    if src is None and days == 1 and os.path.exists(ref):
        rd = json.load(open(ref)).get('digest')
        res['w0_digest_same'] = rd == res['digest']
    res.update(seconds=round(time.time() - t0, 1), snapshot_seconds=round(rec.t_snap, 1), snapshots=rec.n_snap,
               records=len(rec.index), replay_mismatch=rec.mismatch, open_frames=len(rec.frames),
               pending_left=sum(len(v) for v in rec.pending.values()),
               noops=[[c, e, n] for (c, e), n in sorted(rec.noops.items())],
               capped=[[c, e, n] for (c, e), n in sorted(rec.capped.items())])
    json.dump({'result': res, 'records': rec.index}, open(os.path.join(rec.dir, 'index.json'), 'w'), indent=1)
    return res


def verify(d, plant=None):
    """Replay every record; compare with the index's end digest (heapdiff)."""
    files = sorted(x for x in os.listdir(d) if x.endswith('.cmgs'))
    st = gstate.empty()
    for k, x in enumerate(files):
        h, pay = gstate.read(os.path.join(d, x))
        if plant and plant[0] == k:
            pay = bytearray(pay)
            r = next(r for r in h['ranges'] if r[0] == plant[1])
            pay[r[3] + r[2] // 2] ^= 0x20
            pay = memoryview(pay)
        gstate.apply(st, h, pay)
    idx = json.load(open(os.path.join(d, 'index.json')))
    got = heapdiff.digest(gstate.as_snapshot(st))
    want = idx['result']['digest']
    return {'records': len(files), 'digest_same': got == want,
            'differs': sorted(k for k in want if got.get(k) != want[k])}


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--save', default='222')
    ap.add_argument('--from', dest='src')
    ap.add_argument('--tag')
    ap.add_argument('--days', type=int, default=1)
    ap.add_argument('--cap', type=int, default=64)
    ap.add_argument('--no-l2', action='store_true')
    ap.add_argument('--max-ticks', type=int, default=4000, help='stop after this many main-loop passes (smoke runs)')
    ap.add_argument('--verify', action='store_true')
    ap.add_argument('--check', action='store_true')
    a = ap.parse_args()
    d = out_dir(a.save, a.tag)
    if a.verify:
        print(json.dumps(verify(d), indent=1))
        return
    if a.check:
        files = sorted(x for x in os.listdir(d) if x.endswith('.cmgs'))
        def last(reg):
            return next(k for k in range(len(files) - 1, -1, -1)
                        if any(r[0] == reg for r in gstate.read(os.path.join(d, files[k]))[0]['ranges']))
        out = {'clean': verify(d)}
        for k, reg in ((last('heap'), 'heap'), (last('data'), 'data')):
            out[f'planted {reg} @{k}'] = verify(d, (k, reg))
        print(json.dumps(out, indent=1))
        return
    res = run(a.save, a.src, a.tag, a.days, a.cap, not a.no_l2, a.max_ticks)
    print(json.dumps({k: v for k, v in res.items() if k not in ('noops', 'capped', 'handlers', 'l2_functions')},
                     indent=1, default=str), flush=True)


if __name__ == '__main__':
    main()
