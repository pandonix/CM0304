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

W2-REC (run_from): --record-from DATE runs the original unrecorded (W0
speed) up to the pass in which the date reaches DATE and records from the
state before that pass; --record-to DATE ends the recording after the pass
that reaches DATE; --save-state NAME keeps the state before that pass (and
--skip-only stops there); --ref A,B compares digests with W0-B states of
the same date; --max-minutes bounds the recording. A running state (W0-B
span) is resumed without pressing continue. Without these options run() is
unchanged.
--skip-passes N runs N passes first keeping no state (--record-from keeps
one per pass: 2.2 GB over save 222's 492-pass day 225, against 0.5 GB).
  heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2a_steps.py --save 222 --from week-d4.state \
      --skip-passes 491 --save-state w2rec-d226-pre --skip-only --tag d226
  heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2a_steps.py --save 222 --from w2rec-d226-pre.state \
      --record-to 227:0 --ref week-d5,week-d6 --tag d226

W2b-REC: --out-root DIR writes the recording to DIR/<save>[-<tag>]/ instead
of copy/game-oracle/w2steps/ (W2b samples go to copy/game-oracle/w2b/steps,
so that the runner's default set of saves stays the W2a one);
--trace-calls also counts the functions entered while recording (W0's
calltrace block hook, roots as w0b span --trace) and writes calls.tsv
(W0's format) next to index.json, for build_w2_ledger.py. Neither changes
the machine: the end digest is the same with or without them.
--save-end NAME, --l0-only, --again (W2b-REC3): the end state for the next
segment's --from; main-loop passes only (whole months: every pass is still
compared in full from the original's own input); continue pressed again at
the stop date, so one recording can cross it.
--cmdline TEXT (W2b-REC): the command line WinMain's 00989220 would have
copied (as UTF-16, into a block from the game's own allocator 009740c0)
to 00eef0f8 before the game set-up; W0's machine does not run WinMain, so
the pointer is 0 there and the option check 00988db0 (e.g. '-safe_match'
in 005ac800, first reached on 2003-240's 1 September) reads a null
pointer. Given (normally ''), and only when the pointer is still 0, the
block is made before the first record, so it is part of the start state.
"""
import argparse
import collections
import json
import os
import pickle
import resource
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


OUT_ROOT = None                   # --out-root (W2b-REC); None: copy/game-oracle/w2steps


def out_dir(save, tag=None):
    root = OUT_ROOT or os.path.join(gamevm.OUT, 'w2steps')
    return os.path.join(root, save + (f'-{tag}' if tag else ''))


class _NoTrace:
    def __enter__(self):
        return None

    def __exit__(self, *exc):
        return False


CMDLINE_PTR, GAME_NEW = 0x00eef0f8, 0x009740c0


def set_cmdline(mc, text):
    """--cmdline: what 00989220 does with lpCmdLine (one wide char per
    byte, a 0 at the end; the block is (len * 2 + 6) bytes), if the
    pointer is still 0. Returns the block's address or None."""
    if text is None or mc.u32(CMDLINE_PTR):
        return None
    raw = text.encode('latin-1')
    p, _ = mc.call(GAME_NEW, [len(raw) * 2 + 6])
    mc.write(p, b''.join(struct.pack('<H', c) for c in raw) + b'\0\0')
    mc.w32(CMDLINE_PTR, p)
    mc.uc.ctl_flush_tb()
    return p


def call_counter(mc, on):
    """--trace-calls: W0's calltrace counter (block hook on every
    function entry) with w0b span's roots; a no-op context otherwise."""
    if not on:
        return _NoTrace()
    import calltrace
    import w0b
    return calltrace.CallCounter(mc, w0b.trace_roots(mc))


def write_calls(counter, d, res):
    if counter is None:
        return
    p = w0.write_calls(None, counter, os.path.join(d, 'calls.tsv'))
    res['calls_tsv'] = {'path': p, 'functions': len(counter.calls)}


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

    def __init__(self, d, cap, lean=False):
        self.lean = lean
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
        h, pay = gstate.record(self.prev, cur, meta, self.lean)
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


def run(save, src=None, tag=None, days=1, cap=64, l2=True, max_ticks=4000, trace_calls=False, cmdline=None):
    t0 = time.time()
    st = pickle.loads(zlib.decompress(open(state_path(save, src), 'rb').read()))
    mc = gamevm.GameVM()
    mc.restore(st)
    mc.uc.ctl_flush_tb()
    cmd = set_cmdline(mc, cmdline)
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
    if cmd is not None:
        res['cmdline'] = {'text': cmdline, 'block': f'{cmd:08x}'}
    # record 0: after continue's set-up, at the first main-loop pass
    real_mls = rec.main_loop_step

    def first_pass(mc2, procs2, **k):
        if rec.passno == 0 and not rec.index:
            rec.write(rec.snap(), {'kind': 'start', 'pass': 0, 'date': list(w0.date(mc2)), 'game': game})
        return real_mls(mc2, procs2, **k)
    rec.main_loop_step = first_pass
    t1 = time.time()
    with call_counter(mc, trace_calls) as counter:
        out = continue_days(mc, game, rec, days, max_ticks)
    write_calls(counter, rec.dir, res)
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


def parse_date(s, year):
    """'DAY', 'DAY:PERIOD' or 'YEAR-DAY:PERIOD' -> (year, day, period), for comparing."""
    y, _, rest = s.rpartition('-')
    d, _, p = rest.partition(':')
    return (int(y) if y else year, int(d), int(p) if p else 0)


def date_key(mc):
    d, y, p = w0.date(mc)
    return (y, d, p)


def state_file(save, name):
    """A state path: absolute, or a name in the save's directory (as --from)."""
    p = name if os.path.isabs(name) else os.path.join(gamevm.OUT, save, name)
    return p if p.endswith('.state') else p + '.state'


def ref_states(save, names):
    """{name: (date key, digest)} of W0-B state files, read one at a time."""
    out = {}
    for n in names:
        st = pickle.loads(zlib.decompress(open(state_file(save, n), 'rb').read()))
        d = st['mem']['data']
        o = w0.DAY - gamevm.DATA_LO
        day, year = struct.unpack_from('<HH', d, o)
        out[n] = ((year, day, d[w0.SLOT - gamevm.DATA_LO]), heapdiff.digest(st))
        del st, d
    return out


def ref_check(refs, mc, dg):
    """The refs whose date is the machine's now: {name: digest equal}."""
    now = date_key(mc)
    return {n: dg == r[1] for n, r in refs.items() if r[0] == now}


def peak_mb():
    """The process's peak memory so far, MB (ru_maxrss is bytes on macOS)."""
    n = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return round(n / (2**20 if sys.platform == 'darwin' else 2**10))


def run_from(save, src, tag, record_from=None, record_to=None, days=1, cap=64, l2=True, max_ticks=4000,
             save_state=None, skip_only=False, refs=(), max_minutes=None, skip_passes=0, trace_calls=False,
             cmdline=None, save_end=None, l0_only=False, again=False, max_rss=None):
    """W2-REC: run the original WITHOUT recording (no hooks, W0 speed) up to
    the main-loop pass in which the date reaches record_from, then record
    from the state before that pass, as run() does, until the date reaches
    record_to (after that pass), the game stops, or max_minutes. A state
    whose game is already running (a W0-B span state) is resumed without
    pressing continue. The skipped passes are run as W0 runs them; before
    each the state is kept, and after the pass that reaches record_from
    the machine is put back to it (heapdiff digest checked). save_state
    writes that state (W0-B's pickle form) so a later run can start there
    with --from; skip_only stops after it. refs: W0-B state names whose
    digest must equal ours at the same date (the state after the pass that
    reaches record_from, and the end state). skip_passes N: the first N
    passes run with no state kept (no snapshot per pass: a snapshot every
    pass took save 222's day 225 to 2.2 GB); with no record_from the
    recording starts after them."""
    t0 = time.time()
    path = state_path(save, src)
    st = pickle.loads(zlib.decompress(open(path, 'rb').read()))
    mc = gamevm.GameVM()
    mc.restore(st)
    mc.uc.ctl_flush_tb()
    game = st['game']
    carry = {k: st[k] for k in ('day_index', 'client_hdr', 'ui_skip') if k in st}
    if st.get('ui_skip'):
        raise gamevm.OracleError('a state with a client attached (ui_skip) is not supported here')
    del st
    cmd = set_cmdline(mc, cmdline)
    refd = ref_states(save, refs)
    res = {'save': save, 'from': path, 'start_date': list(w0.date(mc)), 'resumed': bool(mc.u8(game + 0xe0)),
           'record_from': record_from, 'record_to': record_to, 'cap': cap,
           'refs': {n: list(r[0]) for n, r in refd.items()}}
    if cmd is not None:
        res['cmdline'] = {'text': cmdline, 'block': f'{cmd:08x}'}
    if not res['resumed']:
        import w0b
        w0b.press_continue(mc, game, days)
    procs = w0.processes(mc)
    vt = w0.vtable_names()
    names = {i: vt.get(mc.u32(p), '?') for i, p in procs.items()}
    names[0] = 'KERNEL'
    year = mc.u16(w0.YEAR)
    d_from = parse_date(record_from, year) if record_from else None
    d_to = parse_date(record_to, year) if record_to else None
    skipped = 0
    t1 = time.time()
    while skipped < skip_passes:
        if not mc.u8(game + 0xe0):
            raise gamevm.OracleError(f'stopped at {w0.date(mc)} after {skipped} passes')
        status = w0.main_loop_step(mc, procs, names=names)
        skipped += 1
        if d_from and date_key(mc) >= d_from:
            raise gamevm.OracleError(f'{record_from} reached inside the {skip_passes} skipped passes')
        if status:
            raise gamevm.OracleError(f'main-loop status {status} at {w0.date(mc)}')
    if skip_passes:
        res['skip_passes'] = {'passes': skipped, 'seconds': round(time.time() - t1, 1), 'to': list(w0.date(mc))}
    if d_from:
        t1 = time.time()
        while True:
            if not mc.u8(game + 0xe0) or skipped >= max_ticks:
                raise gamevm.OracleError(f'stopped at {w0.date(mc)} after {skipped} passes before {record_from}')
            pre = mc.snapshot()
            status = w0.main_loop_step(mc, procs, names=names)
            skipped += 1
            if date_key(mc) >= d_from:
                break
            if status:
                raise gamevm.OracleError(f'main-loop status {status} at {w0.date(mc)}')
        res['skip'] = {'passes': skipped, 'seconds': round(time.time() - t1, 1), 'pass_ends_at': list(w0.date(mc)),
                       'refs_same': ref_check(refd, mc, heapdiff.digest(mc.snapshot()))}
        mc.restore(pre)
        mc.uc.ctl_flush_tb()
        res['skip']['restored_same'] = heapdiff.digest(mc.snapshot()) == heapdiff.digest(pre)
        res['skip']['state_date'] = list(w0.date(mc))
        del pre
    if save_state and (d_from or skip_passes):
        s = mc.snapshot()
        s['game'] = game
        s.update(carry)
        blob = zlib.compress(pickle.dumps(s, protocol=5), 1)
        p = state_file(save, save_state)
        open(p, 'wb').write(blob)
        res['saved_state'] = {'path': p, 'mb': round(len(blob) / 2**20, 1), 'date': list(w0.date(mc))}
        del s, blob
    d = out_dir(save, tag)
    if skip_only:
        os.makedirs(d, exist_ok=True)
        res['seconds'] = round(time.time() - t0, 1)
        json.dump(res, open(os.path.join(d, 'skip.json'), 'w'), indent=1, default=str)
        return res
    rec = Recorder(d, cap, lean=l0_only)
    rec.mc = mc
    hs = handlers(mc, procs)
    sizes = func_sizes()
    sites = [(1, BCAST_FUNC, BCAST_CALL, BCAST_CALL + 3, None, None), (1, DELIV_FUNC, DELIV_CALL, DELIV_CALL + 3, None, None)]
    from capstone import Cs, CS_ARCH_X86, CS_MODE_32
    cs = Cs(CS_ARCH_X86, CS_MODE_32)
    cs.detail = True
    for a in (BCAST_CALL, DELIV_CALL):
        ins = next(cs.disasm(mc.read(a, 3), a))
        sites = [s if s[2] != a else s[:5] + (ins.operands[0],) for s in sites]
    l2funcs = set(hs) | {PLAY_FIXTURE}
    if l2:
        sites += [(2,) + s for s in l2_sites(mc, l2funcs, sizes)]
    if l0_only:
        sites = []
        res['l0_only'] = True
    rec.install(sites)
    res.update(handlers={f'{f:08x}': list(v) for f, v in sorted(hs.items())},
               l2_functions=sorted(f'{f:08x}' for f in l2funcs) if l2 else [], sites=len(sites))
    rec.write(rec.snap(), {'kind': 'start', 'pass': 0, 'date': list(w0.date(mc)), 'game': game,
                           'skipped_passes': skipped})
    t1 = time.time()
    stop = 'running flag cleared'
    seen = {}
    rss0 = peak_mb()
    with call_counter(mc, trace_calls) as counter:
        while mc.u8(game + 0xe0) or again:
            if not mc.u8(game + 0xe0):       # the stop date: the user's next continue (between two passes)
                import w0b
                w0b.press_continue(mc, game, 7)
                res.setdefault('pressed_again', []).append([rec.passno, list(w0.date(mc))])
            if rec.passno >= max_ticks:
                stop = 'max_ticks'
                break
            status = rec.main_loop_step(mc, procs, names=names)
            now = date_key(mc)
            for n, r in refd.items():        # a W0-B state of this date: the first pass that reaches it
                if r[0] == now and n not in seen:
                    seen[n] = {'pass': rec.passno, 'same': heapdiff.digest(mc.snapshot()) == r[1]}
            if d_to and now >= d_to:
                stop = 'record_to'
                break
            if status:
                stop = f'status {status}'
                break
            if max_minutes and time.time() - t1 > max_minutes * 60:
                stop = 'max_minutes'
                break
            if max_rss and peak_mb() > max(max_rss, rss0):    # end on a whole pass, with room for the end state
                stop = 'max_rss'
                break
    rss1 = peak_mb()
    write_calls(counter, rec.dir, res)
    res['run'] = {'passes': rec.passno, 'stop': stop, 'to': list(w0.date(mc)), 'running': mc.u8(game + 0xe0)}
    res['seconds_recording'] = round(time.time() - t1, 1)
    end = rec.snap()
    rec.write(end, {'kind': 'end', 'pass': rec.passno, 'date': list(w0.date(mc))})
    res['digest'] = heapdiff.digest(mc.snapshot())
    res['refs_same'] = ref_check(refd, mc, res['digest'])
    res['refs_on_the_way'] = seen
    if save_end:
        s = mc.snapshot()
        s['game'] = game
        s.update(carry)
        blob = zlib.compress(pickle.dumps(s, protocol=5), 1)
        p = state_file(save, save_end)
        with open(p, 'xb') as f:              # never over an existing state
            f.write(blob)
        res['saved_end'] = {'path': p, 'mb': round(len(blob) / 2**20, 1), 'date': list(w0.date(mc))}
        del s, blob
    res['peak_mb'] = {'before_recording': rss0, 'after_last_pass': rss1, 'end': peak_mb()}
    res.update(seconds=round(time.time() - t0, 1), snapshot_seconds=round(rec.t_snap, 1), snapshots=rec.n_snap,
               records=len(rec.index), replay_mismatch=rec.mismatch, open_frames=len(rec.frames),
               pending_left=sum(len(v) for v in rec.pending.values()),
               noops=[[c, e, n] for (c, e), n in sorted(rec.noops.items())],
               capped=[[c, e, n] for (c, e), n in sorted(rec.capped.items())])
    json.dump({'result': res, 'records': rec.index}, open(os.path.join(rec.dir, 'index.json'), 'w'), indent=1,
              default=str)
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
    ap.add_argument('--record-from', help='W2-REC: run unrecorded up to the pass that reaches this date '
                    '(DAY[:PERIOD] or YEAR-DAY:PERIOD), record from the state before it')
    ap.add_argument('--record-to', help='W2-REC: stop recording after the pass that reaches this date')
    ap.add_argument('--save-state', help='W2-REC: write the state before that pass (name in the save directory or path)')
    ap.add_argument('--skip-only', action='store_true', help='W2-REC: stop after --save-state, record nothing')
    ap.add_argument('--ref', default='', help='W2-REC: W0-B state names to compare digests with at their date')
    ap.add_argument('--max-minutes', type=float, help='W2-REC: stop recording after this long')
    ap.add_argument('--skip-passes', type=int, default=0, help='W2-REC: run this many passes first, keeping no state')
    ap.add_argument('--out-root', help='W2b-REC: write recordings to OUT_ROOT/<save>[-<tag>] (default copy/game-oracle/w2steps)')
    ap.add_argument('--trace-calls', action='store_true', help='W2b-REC: also write calls.tsv (functions entered while recording)')
    ap.add_argument('--l0-only', action='store_true', help='W2b-REC3: only the main-loop passes are steps (no hooks inside): '
                    'small and fast, for whole months')
    ap.add_argument('--again', action='store_true', help='W2b-REC3: when the stop date is reached, press continue again '
                    '(7 days, between two passes) and go on recording')
    ap.add_argument('--max-rss', type=int, help='W2b-REC3: stop recording after the pass in which the peak memory (MB) '
                    'goes over this')
    ap.add_argument('--save-end', help='W2b-REC3: write the state after the last recorded pass (the next segment\'s --from)')
    ap.add_argument('--cmdline', help="W2b-REC: WinMain's command line copy at 00eef0f8 if it is 0 (normally '')")
    a = ap.parse_args()
    global OUT_ROOT
    if a.out_root:
        OUT_ROOT = os.path.abspath(a.out_root)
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
    if a.record_from or a.record_to or a.skip_only or a.skip_passes or a.save_end or a.l0_only or a.again:
        if a.skip_only and not ((a.record_from or a.skip_passes) and a.save_state):
            ap.error('--skip-only needs --record-from or --skip-passes, and --save-state')
        res = run_from(a.save, a.src, a.tag, a.record_from, a.record_to, a.days, a.cap, not a.no_l2, a.max_ticks,
                       a.save_state, a.skip_only, [x for x in a.ref.split(',') if x], a.max_minutes, a.skip_passes,
                       a.trace_calls, a.cmdline, a.save_end, a.l0_only, a.again, a.max_rss)
        print(json.dumps({k: v for k, v in res.items() if k not in ('noops', 'capped', 'handlers', 'l2_functions')},
                         indent=1, default=str), flush=True)
        return
    res = run(a.save, a.src, a.tag, a.days, a.cap, not a.no_l2, a.max_ticks, a.trace_calls, a.cmdline)
    print(json.dumps({k: v for k, v in res.items() if k not in ('noops', 'capped', 'handlers', 'l2_functions')},
                     indent=1, default=str), flush=True)


if __name__ == '__main__':
    main()
