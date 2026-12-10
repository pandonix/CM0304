#!/usr/bin/env python3
"""Shadow comparison of the JS port during whole real matches (plan phase
P2-T): the whole-match progress metric while the port cannot yet play a
match by itself.

The original 4.1.5 engine replays a real archived match in Unicorn (the
replay_pkm chain: MATCH::unpack of the .pkm, MATCH::start(0, 1), the driver
to full time). Whenever it calls a function that has a JS port (every entry
point in src/test/ports*.js, read when the run starts), the call can be
checked:

  1. The main machine is paused at the function's entry. A second machine
     (the checker, same exe) gets the CPU state and runs the same call from
     the same entry state: each 4 KB page the call reads or writes is copied
     from the paused main machine at the first touch (a memory hook on the
     checker only, so the main run is not slowed down). That gives exactly
     the memory the call depends on as it was at entry (heap, globals, the
     stack including leftovers below esp that the original reads as
     uninitialised locals, database stand-ins), its return value, every byte
     it writes and the memory it allocates.
  2. The JS worker (src/io/shadow-run.js, one persistent node process per
     match, fed through a pipe) runs the port on those pages and compares
     the return value, every written byte (the callee's own stack frame and
     argument slots excepted) and the heap end. Pages are cached on both
     sides; only changed 64-byte chunks travel.
  3. The main machine then runs the call for real; at its return the
     checker's result is compared with it (return registers and every page
     the checker wrote): a difference is a harness error, not a port bug.

Which calls are checked (complete where it matters, affordable): a cheap
profiling pass over the same match first numbers every call of every ported
function and records its branch signature (the set of the function's own
basic blocks the call executed). The checking pass then checks call i of
function f when
  - it runs while the match is built or started (MATCH::unpack, start), or
  - it runs in the first --full-minutes match minutes (every call), or
  - f is called at most --rare times in the whole match (every call), or
  - its (f, branch signature) has not occurred earlier in the match, or
  - i is a multiple of --stride.
The match is deterministic, so both passes see the same calls (checked:
equal call counts and equal final state). Times are the incident minute,
computed by the original MATCH::display_minute (008d3da0) at the start of
the step the call runs in.

  copy/venv-oracle/bin/python -I tools/match-oracle/shadow.py --save 222 --matches 10 \\
      [--competition-value 441=20] [--match 'AC Milan:1652'] [--jobs 4]
  copy/venv-oracle/bin/python -I tools/match-oracle/shadow.py --report 222   (table of the last runs)
  node src/io/shadow-run.js --repro copy/shadow/<save>/<id>/mismatch-<fn>-<n>.json

Output (derived from the exe, stays in copy/): copy/shadow/<save>/<id>/
summary.json, profile.json (pass-1 cache), worker.log and mismatch dumps;
copy/shadow/<save>/report.txt.
"""
import argparse
import bisect
import collections
import glob
import json
import os
import struct
import subprocess
import sys
import threading
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from unicorn import UC_HOOK_BLOCK, UC_HOOK_CODE, UC_HOOK_MEM_READ, UC_HOOK_MEM_WRITE, UC_MEM_WRITE, UcError  # noqa: E402
from unicorn import x86_const as X                                                                  # noqa: E402

import machine                                   # noqa: E402
from machine import ROOT, STACK, STACK_SIZE, SENTINEL, OracleError  # noqa: E402
import oracle_lib                                # noqa: E402
import trace_match as tm                         # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, 'copy', 'shadow')
HANG_SECONDS = 300
SAMPLES = os.path.join(OUT, 'samples')      # --capture: <batch>/<save>-<id>/<fn>-<call>.json
PAGE = 0x1000
TRAMP = 0x0efa0000            # main-machine return addresses of checked calls (validation)
TRAMP_SLOTS = 0x400
CHECK_LIMIT = 200_000_000     # instructions per checked call in the checker
MINUTE_CLOCK = 320            # clock steps per match minute (display_minute: clock * 1.5 / 480)
DISPLAY_MINUTE_410 = 0x008c96e0
REPLAY_START_ARGS = (0, 1)    # MATCH::start as calculate_incidents calls it

# Matches of the default runs: the P2-T exit set first (plan phase P2).
DEFAULT_IDS = {'222': [1050, 1051, 1463, 1464, 1052, 1053, 1054, 1055, 1056, 1057, 1058, 1059]}
DEFAULT_COMPETITION = {'222': {441: 20}}

GP = [X.UC_X86_REG_EAX, X.UC_X86_REG_EBX, X.UC_X86_REG_ECX, X.UC_X86_REG_EDX, X.UC_X86_REG_ESI,
      X.UC_X86_REG_EDI, X.UC_X86_REG_EBP, X.UC_X86_REG_ESP, X.UC_X86_REG_EFLAGS]
FPU = [X.UC_X86_REG_FPCW, X.UC_X86_REG_FPSW, X.UC_X86_REG_FPTAG] + \
      [getattr(X, f'UC_X86_REG_FP{i}') for i in range(8)] + \
      [X.UC_X86_REG_MXCSR] + [getattr(X, f'UC_X86_REG_XMM{i}') for i in range(8)]


# -- what the port has ----------------------------------------------------------
def port_table():
    """[(entry, name, size, return kind)] for every entry point in
    src/test/ports*.js (4.1.5 addresses)."""
    entries = tm.ported()
    funcs = {e: (n, name) for e, n, name in tm.export_functions('4.1.5')}
    led = tm.ledger('4.1.5')
    cl = tm.closure('4.1.5')
    kinds = tm.returns()
    out = []
    for e in sorted(entries):
        n, name = funcs.get(e, (1, ''))
        name = (led.get(e, {}).get('name') or cl.get(e, {}).get('name') or name or f'{e:08x}')
        out.append((e, name, max(int(n or 1), 1), kinds.get(e, 'unknown')))
    return out


def run_dir(save, mid):
    return os.path.join(OUT, save, str(mid))


def save_dir_of(save):
    d = os.path.join(ROOT, 'copy', 'replay', save, 'members')
    if not os.path.isdir(d):
        raise SystemExit(f'{d}: no extracted save (tools/cm0304_pkm.py extract)')
    return d


# -- call sites (shared with trace_match's Tracer) ---------------------------------
class CallSites:
    """Genuine calls vs jumps to an entry, and cdecl argument counts, with
    trace_match.Tracer's rules (borrowed methods)."""
    caller_cleanup = tm.Tracer.caller_cleanup
    pushes_before = tm.Tracer.pushes_before
    _called_from = tm.Tracer._called_from
    _reaches = tm.Tracer._reaches

    def __init__(self, mc, nargs=None):
        import capstone
        self.mc = mc
        self.cs = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32)
        self.text_hi = oracle_lib.IMAGE_LO
        self.cleanup = {}
        self.call_sites = {}
        self.nargs = dict(nargs) if nargs is not None else tm.arg_counts('4.1.5')

    def args_of(self, fn, ret):
        n = self.nargs.get(fn, -2)
        if n == -2:
            n = tm.arg_counts_from_code(self.mc, fn, tm.TEXT_LO, self.text_hi) if fn < self.text_hi else None
            n = self.nargs[fn] = -1 if n is None else n
        if n == -1:
            n = self.caller_cleanup(ret)
        return n


# -- the match ------------------------------------------------------------------------
class Match:
    """One replayed match: the Replay machine, built with hooks attached
    before MATCH::unpack, then start and the driver."""

    def __init__(self, save, mid, comp_values):
        import replay_pkm
        self.save, self.mid = save, mid
        self.pkm = os.path.join(save_dir_of(save), f'match_{mid}.pkm')
        self.rp = replay_pkm.Replay(os.path.dirname(self.pkm), '4.1.5')
        self.mc = self.rp.mc
        self.comp_values = comp_values
        self.m = None
        self.phase = 'build'

    def play(self, loop_head=None, ticks=-1):
        rp, mc = self.rp, self.mc
        self.phase = 'build'
        self.m = m = rp.build(self.pkm, start=False, competition_values=self.comp_values)
        self.phase = 'start'
        mc.call(oracle_lib.A(tm.START_410), list(REPLAY_START_ARGS), ecx=m)
        self.phase = 'match'
        driver = oracle_lib.A(tm.DRIVER_410)
        if loop_head:
            mc.uc.hook_add(UC_HOOK_CODE, loop_head, begin=driver + tm.LOOP_OFFSET, end=driver + tm.LOOP_OFFSET)
        status = 'ok'
        try:
            mc.call(driver, [5, -1, -1, -1, ticks], ecx=m, limit=100_000_000_000)
        except OracleError as e:
            status = f'driver stopped: {e}'
        self.phase = 'done'
        r = rp.result(m)
        r['status'] = status
        return r


# -- pass 1: call numbers and branch signatures ----------------------------------------
class Profiler:
    """Per ported function: genuine calls in order, and the calls whose
    branch signature (set of the function's own basic blocks executed) is
    new in the match. Block hooks cover only the ported functions."""

    def __init__(self, match, table):
        self.mt = match
        mc = match.mc
        self.sites = CallSites(mc, getattr(match, 'nargs', None))
        self.entries = {e for e, *_ in table}
        self.ranges = sorted((e, e + n) for e, _, n, _ in table)
        self.starts = [r[0] for r in self.ranges]
        self.owner = {}
        self.count = collections.Counter()
        self.jumps = collections.Counter()
        self.cur = {}
        self.seen = collections.defaultdict(set)
        self.newsig = collections.defaultdict(list)
        self.calls_by_phase = collections.Counter()
        for e, _, n, _ in table:
            mc.uc.hook_add(UC_HOOK_BLOCK, self._block, begin=e, end=e + n - 1)
        mc.uc.ctl_flush_tb()

    def _close(self, f):
        s = self.cur.get(f)
        if s is None:
            return
        sig = hash(frozenset(s))
        seen = self.seen[f]
        if sig not in seen:
            seen.add(sig)
            self.newsig[f].append(self.count[f] - 1)

    def _block(self, uc, addr, size, _):
        if addr in self.entries:
            esp = uc.reg_read(X.UC_X86_REG_ESP)
            ret = int.from_bytes(uc.mem_read(esp, 4), 'little')
            if self.sites._called_from(ret, addr):
                self._close(addr)
                self.count[addr] += 1
                self.calls_by_phase[self.mt.phase] += 1
                self.cur[addr] = {addr}
                return
            self.jumps[addr] += 1
        f = self.owner.get(addr)
        if f is None:
            i = bisect.bisect_right(self.starts, addr) - 1
            f = self.owner[addr] = self.ranges[i][0]
        s = self.cur.get(f)
        if s is not None:
            s.add(addr)

    def finish(self):
        for f in list(self.cur):
            self._close(f)
        return {'calls': {f'{f:08x}': n for f, n in self.count.items()},
                'newsig': {f'{f:08x}': v for f, v in self.newsig.items()},
                'jumps': {f'{f:08x}': n for f, n in self.jumps.items()},
                'by_phase': dict(self.calls_by_phase)}


# -- pass 2: the checker -----------------------------------------------------------------
class Checker:
    """A second machine on the same exe that runs one call from the main
    machine's paused state, copying each page from the main machine at the
    first touch."""

    def __init__(self, main, db=None):
        import machine_415
        import replay_pkm
        self.main = main
        self.db = db                # the replay's stand-in table (servicing the event list)
        self.mc = ck = machine_415.Machine415()
        ck.uc.mem_map(replay_pkm.STANDIN, replay_pkm.STANDIN_SIZE)
        # Database stand-in traps are code: int3 here, so a call that reaches
        # one faults instead of running data.
        ck.uc.mem_write(replay_pkm.STANDIN, b'\xcc' * 0x10000)
        ck._pyfunc = self._pyfunc
        if db is not None:
            ck.uc.hook_add(UC_HOOK_CODE, self._event_list, begin=db.TRAPS, end=db.TRAPS + 0xffff)
        self.ctx = None
        self.touched = {}           # page -> bytes at the call's entry
        self.written = set()
        self.sync = True
        self.reallocs = {}
        self.import_names = []
        ck.uc.hook_add(UC_HOOK_MEM_READ | UC_HOOK_MEM_WRITE, self._mem)
        # Imports the checked call makes (stubs of the exe and of msvcr71).
        import wholematch_probe as wp
        for lo, hi in ((machine.STUBS, ck.stubs_end), (wp.CRT_STUBS, wp.CRT_STUBS + 0x1000)):
            ck.uc.hook_add(UC_HOOK_BLOCK, self._import, begin=lo, end=hi - 1)
        # realloc copies the old block's size (Machine.sizes): the worker
        # gets the sizes of the blocks a checked call reallocates.
        orig = machine.CRT['realloc']
        if not getattr(orig, 'shadow', False):
            def realloc(mc, p, n, *rest):
                hook = getattr(mc, 'on_realloc', None)
                if hook:
                    hook(p)
                return orig(mc, p, n, *rest)
            realloc.shadow = True
            machine.CRT['realloc'] = realloc
        ck.on_realloc = self._realloc
        # Python stand-ins (wcscoll, memmove, ...) read and write the
        # checker's memory through Machine.read / write, which no memory hook
        # sees: those pages are synced here.
        raw_read, raw_write = ck.read, ck.write

        def read(a, n):
            self._touch(a, n, False)
            return raw_read(a, n)

        def write(a, data):
            self._touch(a, len(data), True)
            return raw_write(a, data)
        ck.read, ck.write = read, write

    def _touch(self, a, n, is_write):
        if not self.sync or n <= 0:
            return
        for p in range(a >> 12, ((a + n - 1) >> 12) + 1):
            if p not in self.touched:
                try:
                    d = bytes(self.main.uc.mem_read(p << 12, PAGE))
                except UcError:
                    continue
                self.mc.uc.mem_write(p << 12, d)
                self.touched[p] = d
            if is_write:
                self.written.add(p)

    def _import(self, uc, addr, size, _):
        self.import_names.append(self.mc.imports.get(addr, hex(addr)).split('!')[-1])

    def _realloc(self, p):
        if p and p in self.main.sizes:
            self.reallocs[p] = self.main.sizes[p]

    # The match-event list (events.cfg) of the replay is a stand-in whose
    # get(i) (vtable +0x24) is served in Python. A checked call that asks it
    # is served by the replay's own handler: the record it returns, or the
    # one it makes on first use, is the one the main machine's next lookup of
    # that index returns (the stand-in keeps it), so asking early changes no
    # result. The handler reads its return address and argument from the
    # main machine's memory: the checker's two words are put there for the
    # call and the main machine's bytes restored after it. Every other
    # stand-in trap still stops the check (int3).
    EVENT_LIST = 0x00eecb9c

    # P3-E4: the same for exactly two more gets, the tactic library's
    # (replay_pkm.install_tactic_library): the process registry's get(id)
    # (the list at [0x00eee4fc]) and the tactic server's list get(index)
    # (server +8). Both are lookups of stored records (missing=True: no
    # stand-in is made), so serving them early changes nothing either.
    PROCESSES = 0x00eee4fc

    def served_lists(self):
        """The list objects whose get the checker serves (see above)."""
        if getattr(self, '_served', None) is None:
            self._served = {self.EVENT_LIST}
            stored = getattr(self.db, 'stored', {})
            reg, = struct.unpack('<I', bytes(self.main.uc.mem_read(self.PROCESSES, 4)))
            if reg and 'processes' in stored and 'tactic library' in stored:
                self._served.add(reg)
                self._served.update(s + 8 for s in stored['processes'].values() if s)
        return self._served

    def _event_list(self, uc, addr, size, _):
        main = self.main
        ecx = uc.reg_read(X.UC_X86_REG_ECX)
        if ecx not in self.served_lists():
            return
        vt, = struct.unpack('<I', bytes(main.uc.mem_read(ecx, 4)))
        get, = struct.unpack('<I', bytes(main.uc.mem_read(vt + 0x24, 4))) if vt else (0,)
        if addr != get or addr not in self.db.handlers:
            return
        esp = uc.reg_read(X.UC_X86_REG_ESP)
        words = bytes(uc.mem_read(esp, 8))
        saved = bytes(main.uc.mem_read(esp, 8))
        regs = {}

        class Regs:                 # the handler's view of the CPU: the checker's registers
            def reg_read(_, r):
                return regs.get(r, uc.reg_read(r))

            def reg_write(_, r, v):
                regs[r] = v
        brk = self.db.brk
        main.uc.mem_write(esp, words)
        try:
            self.db.handlers[addr](Regs())
        finally:
            main.uc.mem_write(esp, saved)
        for r, v in regs.items():
            uc.reg_write(r, v)
        # A record made just now lives in the main machine's stand-in
        # memory: refresh the checker's copy of pages it already holds.
        if self.db.brk != brk:
            for p in range(brk >> 12, ((self.db.brk - 1) >> 12) + 1):
                if p in self.touched:
                    uc.mem_write(p << 12, bytes(main.uc.mem_read(p << 12, PAGE)))

    def _pyfunc(self, uc, addr, size, _):
        self.mc.fault = 'stand-in (python handler) called'
        uc.emu_stop()

    def _mem(self, uc, access, addr, size, value, _):
        if not self.sync:
            return
        p0, p1 = addr >> 12, (addr + size - 1) >> 12
        for p in (p0, p1) if p0 != p1 else (p0,):
            if p not in self.touched:
                try:
                    d = bytes(self.main.uc.mem_read(p << 12, PAGE))
                except UcError:
                    continue                    # unmapped in main too: the access faults below
                uc.mem_write(p << 12, d)
                self.touched[p] = d
            if access == UC_MEM_WRITE:
                self.written.add(p)

    def run(self, fn, esp):
        """The call at fn with the main machine paused at its entry. Returns
        (eax, edx, error)."""
        main, ck = self.main, self.mc
        mu, cu = main.uc, ck.uc
        self.touched = {}
        self.written = set()
        self.reallocs = {}
        self.import_names = []
        # The whole CPU state (registers, x87 and SSE state, segments) as
        # the main machine has it at the entry.
        if self.ctx is None:
            self.ctx = mu.context_save()
        else:
            mu.context_update(self.ctx)
        cu.context_restore(self.ctx)
        p = esp >> 12
        d = bytes(mu.mem_read(p << 12, PAGE))
        cu.mem_write(p << 12, d)
        self.touched[p] = d
        cu.mem_write(esp, struct.pack('<I', SENTINEL))
        self.written.add(p)
        ck.brk = main.brk
        ck.sizes = collections.ChainMap({}, main.sizes)
        ck.fault = None
        ck.cpu_dirty = False                         # the restored context is the main machine's, which is clean
        try:
            cu.emu_start(fn, SENTINEL, count=CHECK_LIMIT)
        except UcError as e:
            return None, None, f'{ck.fault or e}'
        except Exception as e:                       # a Python hook raised
            return None, None, f'hook error {type(e).__name__}: {e}'
        if ck.fault:
            return None, None, ck.fault
        if cu.reg_read(X.UC_X86_REG_EIP) != SENTINEL:
            return None, None, f'did not return within {CHECK_LIMIT} instructions'
        return cu.reg_read(X.UC_X86_REG_EAX), cu.reg_read(X.UC_X86_REG_EDX), None

    def call_plain(self, fn, args, ecx, touched_ok=()):
        """A call in the checker on the main machine's current memory
        (display_minute at a step start). The checker's own stack pages are
        not synced."""
        ck = self.mc
        self.touched = {p: None for p in touched_ok}
        self.written = set()
        ck.brk = self.main.brk
        try:
            eax, _ = ck.call(fn, args, ecx=ecx, limit=1_000_000)
        finally:
            self.touched = {}
        return eax


def chunk_runs(old, new):
    """(offset, bytes) of the 64-byte chunks where new differs from old."""
    out = []
    for o in range(0, PAGE, 64):
        if old[o:o + 64] != new[o:o + 64]:
            if out and out[-1][0] + len(out[-1][1]) == o:
                out[-1] = (out[-1][0], out[-1][1] + new[o:o + 64])
            else:
                out.append((o, new[o:o + 64]))
    return out


class Shadow:
    """Pass 2: entry hooks on the main machine, checks in the checker and
    the JS worker, validation of each check against the main run."""

    def __init__(self, match, table, profile, args, out_dir):
        self.mt = match
        self.a = args
        self.mc = mc = match.mc
        self.table = {e: (name, n, kind) for e, name, n, kind in table}
        self.sites = CallSites(mc, getattr(match, 'nargs', None))
        self.profile = profile
        self.total = {int(f, 16): n for f, n in profile['calls'].items()}
        self.newsig = {int(f, 16): set(v) for f, v in profile['newsig'].items()}
        self.count = collections.Counter()
        self.checked = collections.Counter()
        self.reasons = collections.Counter()
        self.unchecked = collections.Counter()       # (fn, reason) -> calls the checker could not run
        self.unchecked_first = {}
        self.harness = []                            # validation failures (checker != main)
        self.harness_n = 0
        self.ck = Checker(mc, getattr(getattr(match, 'rp', None), 'db', None))
        self.mirror = {}                             # page -> bytes the worker holds
        self.check_id = 0
        self.checks = {}                             # id -> light record for reports
        self.tick_info = {}                          # tick -> (clock, minute)
        self.minute = None
        self.tick = -1
        self.clock = 0
        self.pending = {}
        self.free_slots = list(range(TRAMP_SLOTS - 1, -1, -1))
        self.bytes_sent = 0
        self.t_check = 0.0
        uc = mc.uc
        uc.mem_map(TRAMP, 0x1000)
        uc.mem_write(TRAMP, b'\xcc' * 0x1000)
        uc.hook_add(UC_HOOK_CODE, self._return, begin=TRAMP, end=TRAMP + TRAMP_SLOTS - 1)
        for e in self.table:
            uc.hook_add(UC_HOOK_BLOCK, self._entry, begin=e, end=e)
        # --capture: exact-entry-state samples of functions not ported yet.
        self.capture = {f: b for f, b in getattr(args, 'capture_targets', {}).items() if f not in self.table}
        self.cap_count = collections.Counter()
        self.cap_taken = collections.Counter()
        self.cap_dir = os.path.join(SAMPLES, f'{match.save}-{match.mid}')
        for e in self.capture:
            uc.hook_add(UC_HOOK_BLOCK, self._capture_entry, begin=e, end=e)
        uc.ctl_flush_tb()
        self.display_minute = oracle_lib.A(DISPLAY_MINUTE_410)
        os.makedirs(out_dir, exist_ok=True)
        self.out_dir = out_dir
        self.log = open(os.path.join(out_dir, 'worker.log'), 'w')
        # --report-on-signal: a port that never returns is found by the
        # watchdog below, which asks node for a report (with the JS stack).
        self.node = subprocess.Popen(['node', '--report-on-signal', '--report-signal=SIGUSR2',
                                      f'--report-directory={out_dir}', '--report-filename=hang-report.json',
                                      os.path.join(ROOT, 'src', 'io', 'shadow-run.js'), out_dir],
                                     stdin=subprocess.PIPE, stdout=subprocess.PIPE, cwd=os.path.join(ROOT, 'src'),
                                     bufsize=1 << 20)
        # SHADOW_TEE=<file>: keep a copy of the stream (worker profiling).
        self.tee = open(os.environ['SHADOW_TEE'], 'wb') if os.environ.get('SHADOW_TEE') else None
        self.results = []
        self.reader = threading.Thread(target=self._read, daemon=True)
        self.reader.start()
        self.write_since = None                      # time a blocked write started
        self.hung = None
        threading.Thread(target=self._watchdog, daemon=True).start()

    def _watchdog(self):
        """A write blocked for HANG_SECONDS means the worker is stuck in
        a port (each check takes microseconds): report and stop it."""
        import signal
        while self.node.poll() is None:
            time.sleep(5)
            t = self.write_since
            if t is not None and time.time() - t > HANG_SECONDS:
                self.hung = {'tick': self.tick, 'clock': self.clock, 'minute': self.minute, 'last_check': self.check_id,
                             'report': os.path.join(self.out_dir, 'hang-report.json')}
                os.kill(self.node.pid, signal.SIGUSR2)
                time.sleep(10)
                self.node.kill()
                return

    # worker stream
    def _read(self):
        for line in self.node.stdout:
            try:
                o = json.loads(line)
            except ValueError:
                o = {'type': 'raw', 'line': line.decode(errors='replace')}
            self.results.append(o)
            self.log.write(line.decode(errors='replace'))

    def _frame(self, kind, payload):
        b = struct.pack('<IB', len(payload) + 1, ord(kind)) + payload
        self.bytes_sent += len(b)
        self.write_since = time.time()
        try:
            self.node.stdin.write(b)
        except BrokenPipeError:
            if self.hung:
                raise OracleError(f'worker stuck in a port (check {self.hung["last_check"]} or earlier, '
                                  f'tick {self.hung["tick"]}); JS stack in {self.hung["report"]}')
            raise
        self.write_since = None
        if self.tee:
            self.tee.write(b)

    def start_worker(self):
        init = {'max_dumps': self.a.dumps}
        lib = self.tactic_library()
        if lib:
            init['tactic_library'] = lib
        self._frame('I', json.dumps(init).encode())

    def tactic_library(self):
        """P3-E4: what the replay's tactic library lists hold (list address
        -> index -> record), for the port's model of them
        (src/core/tactic-library.js replayWorld); None without a replay."""
        db = getattr(getattr(self.mt, 'rp', None), 'db', None)
        stored = getattr(db, 'stored', {})
        if 'processes' not in stored or 'tactic library' not in stored:
            return None
        reg = self.mc.u32(Checker.PROCESSES)
        lists = {str(reg): {str(i): s for i, s in stored['processes'].items()}}
        for s in stored['processes'].values():
            if s:
                lists[str(s + 8)] = {str(i): t for i, t in stored['tactic library'].items()}
        return {'lists': lists}

    def end_worker(self):
        self._frame('E', b'')
        self.write_since = time.time()
        self.node.stdin.flush()
        self.node.stdin.close()
        self.node.wait()
        self.reader.join()
        self.log.close()

    # loop head: the step's minute, by the original display_minute
    def loop_head(self, uc, addr, size, _):
        mc, m = self.mc, self.mt.m
        t = mc.i32(m + 0xb0)
        if t == self.tick:
            return
        self.tick = t
        self.clock = mc.i32(m + 0xac)
        sp = STACK + STACK_SIZE - 0x100
        pages = {(sp - k) >> 12 for k in range(0, 0x3000, PAGE)}
        try:
            v = self.ck.call_plain(self.display_minute, [self.clock], m, touched_ok=pages)
            self.minute = v & 0xff
        except OracleError:
            self.minute = None
        self.tick_info[t] = (self.clock, self.minute)

    # selection
    def select(self, fn, i):
        ph = self.mt.phase
        if ph != 'match':
            return 'build/start'
        if self.clock < self.a.full_minutes * MINUTE_CLOCK:
            return 'first minutes'
        if self.total.get(fn, 0) <= self.a.rare:
            return 'rare function'
        if i in self.newsig.get(fn, ()):
            return 'new branch signature'
        if i % self.a.stride == 0:
            return 'stride'
        return None

    def real_ret(self, ret):
        """The return address an unhooked run has in place of ret. A checked
        call's return slot holds a trampoline address until it returns; a
        ported function it tail-jumps to (009c6530 ends in jmp [vtable+0x24]
        to 009c5440) enters with that address as its own return address. Pass
        1 sees the real one, so the call is judged (genuine call, argument
        count, caller) by the real one here too, or pass 2 counts fewer calls
        than pass 1 although the original ran the same."""
        while TRAMP <= ret < TRAMP + TRAMP_SLOTS and ret - TRAMP in self.pending:
            ret = self.pending[ret - TRAMP][0]
        return ret

    def _entry(self, uc, addr, size, _):
        esp = uc.reg_read(X.UC_X86_REG_ESP)
        ret = int.from_bytes(uc.mem_read(esp, 4), 'little')
        real = self.real_ret(ret)
        if not self.sites._called_from(real, addr):
            return
        i = self.count[addr]
        self.count[addr] = i + 1
        why = self.select(addr, i)
        if why is None:
            return
        t0 = time.time()
        try:
            self.check(addr, i, esp, ret, why, real)
        finally:
            self.t_check += time.time() - t0

    def _capture_entry(self, uc, addr, size, _):
        esp = uc.reg_read(X.UC_X86_REG_ESP)
        ret = self.real_ret(int.from_bytes(uc.mem_read(esp, 4), 'little'))
        if not self.sites._called_from(ret, addr):
            return
        i = self.cap_count[addr]
        self.cap_count[addr] = i + 1
        a = self.a
        if self.cap_taken[addr] >= a.capture_cap or not (i < a.capture_first or i % a.capture_stride == 0):
            return
        n = self.sites.args_of(addr, ret)
        args = list(struct.unpack(f'<{n}I', self.mc.read(esp + 4, 4 * n))) if n else []
        ecx = uc.reg_read(X.UC_X86_REG_ECX)
        brk = self.mc.brk
        eax, edx, err = self.ck.run(addr, esp)
        if err is not None:
            return
        import base64
        cu = self.ck.mc.uc
        touched = self.ck.touched
        runs = []
        for p in sorted(self.ck.written):
            post = bytes(cu.mem_read(p << 12, PAGE))
            for o, b in chunk_runs(touched.get(p) or bytes(PAGE), post):
                runs.append([(p << 12) + o, b.hex()])
        self.cap_taken[addr] += 1
        h = {'id': f'{addr:08x}-{i}', 'fn': f'{addr:08x}', 'name': '', 'ecx': ecx, 'args': args,
             'match': self.mt.m or 0, 'eax': eax, 'edx': edx, 'brk': brk, 'brk_after': self.ck.mc.brk,
             'sizes': [[x, y] for x, y in self.ck.reallocs.items()], 'pages': sorted(touched),
             'excl': [STACK, esp + 4 + 4 * n], 'tick': self.tick, 'clock': self.clock, 'phase': self.mt.phase,
             'call': i, 'caller': f'{ret:08x}', 'batch': self.capture[addr],
             'imports': sorted(set(self.ck.import_names)), 'save': self.mt.save, 'match_id': self.mt.mid}
        doc = {'format': 'shadow-1', 'header': h, 'match': self.mt.m or 0,
               'pages': {str(p): base64.b64encode(touched[p]).decode() for p in touched if touched[p] is not None},
               'runs': runs}
        d = os.path.join(SAMPLES, self.capture[addr], f'{self.mt.save}-{self.mt.mid}')
        os.makedirs(d, exist_ok=True)
        with open(os.path.join(d, f'{addr:08x}-{i}.json'), 'w') as f:
            json.dump(doc, f, separators=(',', ':'))

    def check(self, fn, i, esp, ret, why, real=None):
        # ret: the word in the return slot (restored after validation);
        # real: the return address an unhooked run has there (real_ret).
        real = ret if real is None else real
        mc, ck = self.mc, self.ck
        name, _, kind = self.table[fn]
        n = self.sites.args_of(fn, real)
        args = list(struct.unpack(f'<{n}I', mc.read(esp + 4, 4 * n))) if n else []
        ecx = mc.uc.reg_read(X.UC_X86_REG_ECX)
        brk = mc.brk
        eax, edx, err = ck.run(fn, esp)
        if err is not None:
            reason = err.split(' at ')[0] if 'stand-in' in err or 'import' in err else err[:60]
            self.unchecked[(fn, reason)] += 1
            self.unchecked_first.setdefault((fn, reason), {'call': i, 'tick': self.tick, 'error': err,
                                                           'imports': ck.import_names[:8]})
            return
        if any(nm not in ('malloc', 'calloc', 'realloc', 'free', 'memmove', 'strcoll', 'wcscoll',
                          'qsort', 'bsearch', '_CIpow', '_CIasin', 'modf', '__RTDynamicCast',
                          '__dllonexit',                 # static-local initialisers: no effect on memory a port sees
                          '_vsnprintf')                  # machine.CRT's msvcr71 model (0097cf80's "%ld")
               for nm in ck.import_names):
            reason = 'calls other imports'
            self.unchecked[(fn, reason)] += 1
            self.unchecked_first.setdefault((fn, reason), {'call': i, 'tick': self.tick,
                                                           'imports': sorted(set(ck.import_names))})
            return
        cu = ck.mc.uc
        touched, written = ck.touched, ck.written
        post = {p: bytes(cu.mem_read(p << 12, PAGE)) for p in written}
        # Page sync for the worker: pre-call content.
        for p, pre in touched.items():
            have = self.mirror.get(p)
            if have is None:
                self._frame('P', struct.pack('<I', p) + pre)
            elif have != pre:
                runs = chunk_runs(have, pre)
                self._frame('D', struct.pack('<I', p) + b''.join(struct.pack('<HH', o, len(b)) + b for o, b in runs))
            self.mirror[p] = pre
        body = []
        for p in sorted(written):
            for o, b in chunk_runs(touched.get(p) or bytes(PAGE), post[p]):
                body.append(struct.pack('<II', (p << 12) + o, len(b)) + b)
            self.mirror[p] = post[p]
        self.check_id += 1
        cid = self.check_id
        h = {'id': cid, 'fn': f'{fn:08x}', 'name': name, 'ecx': ecx, 'args': args, 'kind': kind,
             'match': self.mt.m or 0, 'eax': eax, 'brk': brk, 'brk_after': ck.mc.brk,
             'sizes': [[a, s] for a, s in ck.reallocs.items()],
             'pages': sorted(touched), 'excl': [STACK, esp + 4 + 4 * n],
             'tick': self.tick if self.mt.phase == 'match' else None, 'clock': self.clock if self.mt.phase == 'match' else None,
             'phase': self.mt.phase, 'call': i, 'caller': f'{real:08x}', 'why': why}
        if kind == 'unknown':
            h.pop('kind')                            # worker: compare loosely
        hb = json.dumps(h, separators=(',', ':')).encode()
        self._frame('C', struct.pack('<I', len(hb)) + hb + b''.join(body))
        self.checked[fn] += 1
        self.reasons[why] += 1
        self.checks[cid] = (fn, i, self.mt.phase, self.tick, self.clock)
        # Validation against the main run: back through the trampoline.
        if self.free_slots:
            slot = self.free_slots.pop()
            self.pending[slot] = (ret, esp, eax, edx, post, fn, cid)
            mc.uc.mem_write(esp, struct.pack('<I', TRAMP + slot))
        else:
            self.reasons['not validated (no slot)'] += 1

    def _return(self, uc, addr, size, _):
        slot = addr - TRAMP
        ret, esp, eax, edx, post, fn, cid = self.pending.pop(slot)
        self.free_slots.append(slot)
        uc.mem_write(esp, struct.pack('<I', ret))       # the stack as an unhooked run leaves it
        uc.reg_write(X.UC_X86_REG_EIP, ret)
        bad = []
        if uc.reg_read(X.UC_X86_REG_EAX) != eax or uc.reg_read(X.UC_X86_REG_EDX) != edx:
            bad.append(f'eax/edx main {uc.reg_read(X.UC_X86_REG_EAX):#x}/{uc.reg_read(X.UC_X86_REG_EDX):#x} '
                       f'checker {eax:#x}/{edx:#x}')
        for p, b in post.items():
            got = bytes(uc.mem_read(p << 12, PAGE))
            if p == esp >> 12:                          # the return slot: SENTINEL in the checker
                o = esp & 0xfff
                got = got[:o] + b[o:o + 4] + got[o + 4:]
            if got != b:
                diffs = [k for k in range(PAGE) if got[k] != b[k]]
                if diffs:
                    bad.append(f'page {p << 12:#x}: {len(diffs)} bytes, first at {(p << 12) + diffs[0]:#x} '
                               f'main {got[diffs[0]]:#x} checker {b[diffs[0]]:#x}')
        if bad:
            self.harness_n += 1
            if len(self.harness) < 20:
                self.harness.append({'id': cid, 'fn': f'{fn:08x}', 'tick': self.tick, 'diff': bad[:4]})


# -- one match ------------------------------------------------------------------------
def run_match(job):
    save, mid, comp, a = job
    out = run_dir(save, mid)
    os.makedirs(out, exist_ok=True)
    for f in glob.glob(os.path.join(out, 'mismatch-*.json')):
        os.remove(f)
    oracle_lib.set_target('4.1.5')
    table = getattr(a, 'table', None) or port_table()
    nargs = getattr(a, 'nargs', None)
    t0 = time.time()
    # Pass 1, cached per match and function: the original's run does not
    # depend on the port, and a function's call numbers and signatures do
    # not depend on which other functions are profiled, so only functions
    # new since the last run are profiled again.
    prof_path = os.path.join(out, 'profile.json')
    prof = None
    want = sorted(f'{e:08x}' for e, *_ in table)
    key = {'competition': {str(k): v for k, v in comp.items()}, 'ticks': a.ticks}
    if os.path.exists(prof_path) and not a.reprofile:
        prof = json.load(open(prof_path))
        if any(prof.get(k, -1 if k == 'ticks' else None) != v for k, v in key.items()):
            prof = None
    missing = [r for r in table if f'{r[0]:08x}' not in set(prof['ports'] if prof else ())]
    if missing:
        mt = Match(save, mid, comp)
        mt.nargs = nargs
        pr = Profiler(mt, missing)
        res = mt.play(ticks=a.ticks)
        new = pr.finish()
        if prof is not None and prof['result'] != res:
            raise OracleError(f'{save}/{mid}: the replay differs from the cached profile run')
        prof = prof or {'calls': {}, 'newsig': {}, 'jumps': {}, 'ports': [], 'seconds': 0}
        for k in ('calls', 'newsig', 'jumps'):
            prof[k].update(new[k])
        prof.update(key)
        prof.update({'ports': sorted(set(prof['ports']) | {f'{r[0]:08x}' for r in missing}), 'result': res,
                     'seconds': prof.get('seconds', 0) + round(time.time() - t0)})
        tmp = prof_path + '.tmp'
        json.dump(prof, open(tmp, 'w'))
        os.replace(tmp, prof_path)
    # Only the current ports count.
    cur = set(want)
    prof = dict(prof, calls={f: n for f, n in prof['calls'].items() if f in cur},
                newsig={f: v for f, v in prof['newsig'].items() if f in cur})
    t1 = time.time()
    # Pass 2.
    mt = Match(save, mid, comp)
    mt.nargs = nargs
    sh = Shadow(mt, table, prof, a, out)
    sh.start_worker()
    res = mt.play(loop_head=sh.loop_head, ticks=a.ticks)
    sh.end_worker()
    t2 = time.time()
    summary = next((r for r in sh.results if r.get('type') == 'summary'), {})
    mism = [r for r in sh.results if r.get('type') == 'mismatch']
    mism.sort(key=lambda r: r['id'])
    for r in mism:
        tk = r.get('tick')
        r['minute'] = sh.tick_info.get(tk, (None, None))[1] if tk is not None else None
    det_counts = [(f, n, sh.count[int(f, 16)]) for f, n in prof['calls'].items() if sh.count[int(f, 16)] != n]
    det_detail = {'result_same': res == prof['result'], 'count_diffs': det_counts[:20],
                  'pass1_total': sum(prof['calls'].values()), 'pass2_total': sum(sh.count.values())}
    det = (det_detail['result_same'] and not det_counts and
           det_detail['pass1_total'] == det_detail['pass2_total'])
    if not det:
        extra = sorted((f'{f:08x}', c) for f, c in sh.count.items() if c and f'{f:08x}' not in prof['calls'])
        det_detail['pass2_only'] = extra[:20]
    total = sum(prof['calls'].values())
    checked = sum(sh.checked.values())
    fns_called = sorted(f for f, n in prof['calls'].items() if n)
    classes = sum(len(v) for v in prof['newsig'].values())
    truth = None
    try:
        import replay_pkm
        truth = replay_pkm.ground_truth(save_dir_of(save)).get(mid)
    except Exception:
        pass
    per_fn = {}
    for e, name, n, kind in table:
        f = f'{e:08x}'
        st = summary.get('byFn', {}).get(f, {})
        per_fn[f] = {'name': name, 'calls': prof['calls'].get(f, 0), 'checked': sh.checked[e],
                     'signatures': len(prof['newsig'].get(f, [])),
                     'mismatches': st.get('mismatches', 0), 'uncovered': st.get('uncovered', 0),
                     'unchecked': {r: c for (g, r), c in sh.unchecked.items() if g == e}}
    first = mism[0] if mism else None
    doc = {
        'save': save, 'id': mid, 'competition': {str(k): v for k, v in comp.items()},
        'replay': res, 'save_result': truth,
        'reproduced': bool(truth and res['score'] == truth['score'] and res['half_time'] == truth['half_time']),
        'deterministic': det,
        'det_detail': None if det else det_detail,
        'ports': len(table), 'functions_called': len(fns_called),
        'calls': total, 'checked': checked, 'checked_by_reason': dict(sh.reasons),
        'branch_classes': classes,
        'worker': {k: summary.get(k) for k in ('checks', 'ok', 'mismatches', 'uncovered')},
        'uncovered_detail': [r for r in sh.results if r.get('type') == 'uncovered'],
        'unchecked': sum(sh.unchecked.values()),
        'unchecked_detail': [{'fn': f'{f:08x}', 'reason': r, 'calls': c, **sh.unchecked_first.get((f, r), {})}
                             for (f, r), c in sorted(sh.unchecked.items())],
        'harness_errors': sh.harness_n, 'harness_first': sh.harness,
        'first_mismatch': first, 'mismatches': mism[:200],
        'mismatch_functions': dict(collections.Counter(r['fn'] for r in mism)),
        'per_function': per_fn,
        'settings': {'full_minutes': a.full_minutes, 'rare': a.rare, 'stride': a.stride},
        'seconds': {'profile': round(t1 - t0), 'check': round(t2 - t1), 'check_python': round(sh.t_check)},
        'mb_streamed': round(sh.bytes_sent / 2**20, 1),
    }
    doc['metric'] = metric_line(doc)
    tmp = os.path.join(out, 'summary.json.tmp')
    json.dump(doc, open(tmp, 'w'), indent=1)
    os.replace(tmp, os.path.join(out, 'summary.json'))
    return doc


def capture_targets(batches, ported):
    """fn -> batch for --capture: the engine functions trace_match filed
    by batch (copy/fixtures/match-samples/runs/*.json), minus the ports."""
    if not batches:
        return {}
    out = {}
    for p in glob.glob(os.path.join(tm.SAMPLE_DIR, 'runs', '*.json')):
        for r in json.load(open(p))['functions']:
            if 'all' in batches or r['batch'] in batches:
                out.setdefault(int(r['fn'], 16), r['batch'])
    return {f: b for f, b in out.items() if f not in ported}


def metric_line(d):
    fm = d['first_mismatch']
    first = 'none' if not fm else (
        f"{fm['phase']}" + (f" minute {fm['minute']} (tick {fm['tick']})" if fm.get('tick') is not None else '')
        + f" in {fm['fn']} {fm.get('name', '')}")
    return (f"{d['save']}/{d['id']}: {d['ports']} ports, {d['functions_called']} called; "
            f"checked {d['checked']:,} of {d['calls']:,} calls ({100 * d['checked'] / max(d['calls'], 1):.2f}%), "
            f"{d['branch_classes']:,} branch classes all checked; mismatches {d['worker']['mismatches']}; "
            f"not covered by the port {d['worker'].get('uncovered') or 0}; not runnable in the checker {d['unchecked']}; "
            f"harness errors {d['harness_errors']}; "
            f"first mismatch: {first}")


def report(save, ids=None):
    rows = []
    for p in sorted(glob.glob(os.path.join(OUT, save, '*', 'summary.json'))):
        d = json.load(open(p))
        if ids and d['id'] not in ids:
            continue
        rows.append(d)
    lines = [f"{'match':>6} {'replay':>7} {'save':>7} {'det':>4} {'calls':>12} {'checked':>10} {'%':>6} "
             f"{'classes':>8} {'mism':>5} {'uncov':>6} {'unchk':>6} {'harn':>5}  first mismatch"]
    for d in rows:
        fm = d['first_mismatch']
        lines.append(
            f"{d['id']:>6} {'-'.join(map(str, d['replay']['score'])):>7} "
            f"{'-'.join(map(str, d['save_result']['score'])) if d['save_result'] else '?':>7} "
            f"{'yes' if d['deterministic'] else 'NO':>4} {d['calls']:>12,} {d['checked']:>10,} "
            f"{100 * d['checked'] / max(d['calls'], 1):>6.2f} {d['branch_classes']:>8,} "
            f"{d['worker']['mismatches']:>5} {d['worker'].get('uncovered') or 0:>6} {d['unchecked']:>6} {d['harness_errors']:>5}  "
            + ('-' if not fm else f"{fm['phase']} min {fm.get('minute')} {fm['fn']} {fm.get('name', '')}"))
    tot_calls = sum(d['calls'] for d in rows)
    tot_chk = sum(d['checked'] for d in rows)
    tot_mm = sum(d['worker']['mismatches'] or 0 for d in rows)
    lines.append(f"metric: {len(rows)} matches, checked {tot_chk:,} of {tot_calls:,} calls "
                 f"({100 * tot_chk / max(tot_calls, 1):.2f}%), mismatches {tot_mm}, "
                 f"matches with zero mismatches {sum(1 for d in rows if not d['worker']['mismatches'])}/{len(rows)}, "
                 f"harness errors {sum(d['harness_errors'] for d in rows)}")
    text = '\n'.join(lines)
    os.makedirs(os.path.join(OUT, save), exist_ok=True)
    open(os.path.join(OUT, save, 'report.txt'), 'w').write(text + '\n')
    return text


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--save', default='222')
    ap.add_argument('--matches', type=int, default=10, help='number of matches of the save (default ids first)')
    ap.add_argument('--ids', type=int, nargs='*', help='archive ids of the save')
    ap.add_argument('--match', action='append', default=[], metavar='SAVE:ID[,INDEX=VALUE...]',
                    help="a match of another save, e.g. 'AC Milan:1652'")
    ap.add_argument('--competition-value', action='append', default=None, metavar='INDEX=VALUE',
                    help='u16 at +0x60 of a competition the save does not keep (default for 222: 441=20)')
    ap.add_argument('--jobs', type=int, default=4)
    ap.add_argument('--full-minutes', type=int, default=2, help='check every call in the first N match minutes')
    ap.add_argument('--rare', type=int, default=2000, help='check every call of functions called at most this often')
    ap.add_argument('--stride', type=int, default=1000, help='otherwise check every k-th call')
    ap.add_argument('--dumps', type=int, default=3, help='mismatch dumps per function and match')
    ap.add_argument('--ticks', type=int, default=-1, help='stop the match at this step (development; -1: full time)')
    ap.add_argument('--reprofile', action='store_true', help='redo pass 1 even if cached')
    ap.add_argument('--capture', metavar='BATCH', action='append', default=[],
                    help='also write exact-entry samples of the unported functions of a batch '
                         '(4a, 4b, 4c, 4d, 4f, M5, M2-rest, as filed by trace_match --samples; or "all")')
    ap.add_argument('--capture-first', type=int, default=3)
    ap.add_argument('--capture-stride', type=int, default=2000)
    ap.add_argument('--capture-cap', type=int, default=12, help='samples per function and match')
    ap.add_argument('--report', metavar='SAVE', help='print the table of the last runs of a save')
    a = ap.parse_args()
    if a.report:
        print(report(a.report))
        return 0
    jobs = []
    if a.competition_value is None:
        comp = DEFAULT_COMPETITION.get(a.save, {})
    else:
        comp = {int(k): int(v) for k, v in (x.split('=') for x in a.competition_value)}
    if a.ids:
        ids = a.ids
    else:
        have = sorted(int(os.path.basename(p)[6:-4]) for p in glob.glob(os.path.join(save_dir_of(a.save), 'match_*.pkm')))
        ids = [i for i in DEFAULT_IDS.get(a.save, []) if i in have] + [i for i in have if i not in DEFAULT_IDS.get(a.save, [])]
        ids = ids[:a.matches] if a.matches else []
    jobs += [(a.save, i, comp, a) for i in ids]
    for spec in a.match:
        s, rest = spec.rsplit(':', 1)
        parts = rest.split(',')
        jobs.append((s, int(parts[0]), {int(k): int(v) for k, v in (x.split('=') for x in parts[1:])}, a))
    from concurrent.futures import ProcessPoolExecutor, as_completed
    t0 = time.time()
    # Once for all matches: the port set as it is now, and argument counts.
    oracle_lib.set_target('4.1.5')
    a.table = port_table()
    a.nargs = tm.arg_counts('4.1.5')
    a.capture_targets = capture_targets(a.capture, {e for e, *_ in a.table})
    print(f'{len(a.table)} ported entry points', flush=True)
    docs = []
    with ProcessPoolExecutor(max(1, a.jobs)) as ex:
        futs = {ex.submit(run_match, j): j for j in jobs}
        for f in as_completed(futs):
            j = futs[f]
            try:
                d = f.result()
                docs.append(d)
                print(d['metric'], f"[{d['seconds']['profile']}+{d['seconds']['check']} s]", flush=True)
            except Exception as e:
                import traceback
                traceback.print_exc()
                print(f'{j[0]}/{j[1]}: FAILED {type(e).__name__}: {e}', flush=True)
    for s in sorted({j[0] for j in jobs}):
        print(report(s, {j[1] for j in jobs if j[0] == s}))
    print(f'{len(docs)} of {len(jobs)} matches done in {time.time() - t0:.0f} s')
    return 0 if len(docs) == len(jobs) and all(not d['worker']['mismatches'] and not d['harness_errors'] for d in docs) else 1


if __name__ == '__main__':
    sys.exit(main())
