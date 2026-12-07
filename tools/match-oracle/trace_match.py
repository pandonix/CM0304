#!/usr/bin/env python3
"""Trace a whole match of the original engine (plan M10, phase P1-T):
coverage, real-call fixtures for the ported functions, and call samples of
the functions not ported yet.

While the original engine plays a match in Unicorn:

- Coverage (breadth): one block hook over the exe's code. A block that starts
  at a closure function's entry counts a call; every block start is mapped to
  the functions of the Ghidra export, so code that runs but is missing from
  the closure shows up as a closure gap. (Per-function code hooks are far
  slower: Unicorn checks every code hook on every instruction.)
- Real-call fixtures (depth, --capture): calls to the functions that have a
  JS port (src/test/ports*.js) are sampled in a few windows spread over the
  match. Each sample records this/ecx, the stack arguments, the return value
  and the memory changes, against a heap snapshot taken just before (an
  "epoch"). An epoch becomes one fixture file
  copy/fixtures/match/m10-trace-<run>-NNN.json in fixture format 2, which
  src/test/oracle.test.js replays on the ports.
- Call samples (--samples): the same records for the engine functions that
  are not ported yet, filed by the plan's M4 batches under
  copy/fixtures/match-samples/<batch>/ (one shared world file per epoch in
  match-samples/worlds/, referenced by "world_ref"), with an index of call
  counts. When a batch is ported, its samples become fixtures as they are:
  oracle.test.js reads world_ref files too.

Arguments that point into the stack (out-parameters in the caller's frame)
are kept: the stack bytes from the lowest such pointer up to a little past
the highest are written by the case (fixture "stack" segment) and their
changes are compared like any other memory.

World sources (--source):
  pkm        a real archived match, built by the original MATCH::unpack via
             replay_pkm.Replay (M10-B); the save's members directory must
             hold the save's tactics_man.dat (copy/replay/<save>/members)
  synthetic  the constructed match of wholematch_probe.py (4.1.0 only)

  copy/venv-oracle/bin/python -I tools/match-oracle/trace_match.py \\
      --pkm copy/replay/222/members/match_1050.pkm [--exe 4.1.5|4.1.0] \\
      [--capture] [--samples] [--run NAME] [--ticks -1]
  ... trace_match.py --source synthetic --seed 1 --exe 4.1.0
  ... trace_match.py --merge RUN RUN ...   (combine coverage of several runs)

--exe 4.1.5 (default, the port's target since plan D3) uses the 4.1.5
export, closure-4.1.5.tsv and the 4.1.5 addresses of port-ledger.tsv;
--exe 4.1.0 uses closure.tsv and the ledger's addr_410 column (coverage only;
the ports are keyed by 4.1.5 addresses, so --capture needs 4.1.5).

Output: copy/trace/<run>/coverage.tsv, gaps.tsv, summary.txt, and the
fixture and sample files. All of it is derived data and stays in copy/.
"""
import argparse
import bisect
import collections
import glob
import importlib
import json
import os
import random
import struct
import subprocess
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from unicorn import UC_HOOK_BLOCK, UC_HOOK_CODE
from unicorn.x86_const import (UC_X86_REG_EAX, UC_X86_REG_EBP, UC_X86_REG_EBX, UC_X86_REG_ECX,
                                UC_X86_REG_EDI, UC_X86_REG_EDX, UC_X86_REG_EIP, UC_X86_REG_ESI,
                                UC_X86_REG_ESP)

import machine
from machine import HEAP, ROOT, STACK, STACK_SIZE, OracleError
import oracle_lib
from oracle_lib import PAGE, ret_value, b64gz, merge

HERE = os.path.dirname(os.path.abspath(__file__))
TRACE_DIR = os.path.join(ROOT, 'copy', 'trace')
SAMPLE_DIR = os.path.join(ROOT, 'copy', 'fixtures', 'match-samples')
TRAMP = 0x0efb0000            # return addresses of sampled calls point here, one byte per pending call
TRAMP_SLOTS = 0x100
TEXT_LO = 0x00401000
STACK_SLACK = 0x200           # bytes kept past the highest stack pointer argument (objects in the caller frame)
STACK_WINDOW = 0x800
STACK_BELOW = 0x4000          # stack kept below esp for samples (uninitialised locals read by the original)          # larger stack spans are not sampled
MAX_CHANGES = 0x10000         # bytes; a sampled call that changes more is dropped (whole ticks)
LONG_CALL_TICKS = 50          # a sampled call still running after this many ticks is given up

# Per exe: the export, the closure, how to read the ledger, the driver and
# the match start (the replay start of MATCH_SESSION::calculate_incidents).
EXES = {
    '4.1.5': {'export': os.path.join(ROOT, 'copy', 're', 'cm0304-4.1.5-chs', 'export'),
              'closure': 'closure-4.1.5.tsv', 'ledger_key': 'address'},
    '4.1.0': {'export': os.path.join(ROOT, 'copy', 're', 'cm0304-4.1.0', 'export'),
              'closure': 'closure.tsv', 'ledger_key': 'addr_410'},
}
DRIVER_410, START_410 = 0x008d88f0, 0x008d7b40
LOOP_OFFSET = 0x42            # driver's per-tick loop head (4.1.0 008d8932, 4.1.5 008e3142)
DONE = ('ported', 'fn-verified', 'subsystem-verified')


# -- inputs -------------------------------------------------------------------
def read_tsv(path):
    rows = []
    head = None
    for line in open(path, encoding='utf-8'):
        if line.startswith('#') or not line.strip():
            continue
        f = line.rstrip('\n').split('\t')
        if head is None:
            head = f
            continue
        rows.append(dict(zip(head, f + [''] * (len(head) - len(f)))))
    return rows


def closure(exe):
    return {int(r['address'], 16): r for r in read_tsv(os.path.join(HERE, EXES[exe]['closure']))}


def ledger(exe):
    key = EXES[exe]['ledger_key']
    return {int(r[key], 16): r for r in read_tsv(os.path.join(HERE, 'port-ledger.tsv')) if r.get(key)}


def export_functions(exe):
    """Sorted (entry, size, name) of every function in the Ghidra export."""
    out = []
    for r in read_tsv(os.path.join(EXES[exe]['export'], 'functions.tsv')):
        out.append((int(r['entry'], 16), int(r['bytes'] or 0), r['name']))
    out.sort()
    return out


def ported():
    """Entry points with a JS port (4.1.5 addresses), from src/test/ports.js."""
    js = "const {PORTS}=require('./test/ports.js');console.log(JSON.stringify(Object.keys(PORTS)))"
    out = subprocess.run(['node', '-e', js], cwd=os.path.join(ROOT, 'src'),
                         capture_output=True, text=True, check=True).stdout
    return [int(a, 16) for a in json.loads(out)]


def returns():
    """Return kinds (oracle_lib.ret_value) per function, from the groups.
    Groups key them by 4.1.0 address; mapped to the target exe."""
    kinds = {}
    for f in sorted(glob.glob(os.path.join(HERE, 'groups_*.py'))):
        for a, k in importlib.import_module(os.path.basename(f)[:-3]).RETURNS.items():
            try:
                kinds[oracle_lib.A(a)] = k
            except OracleError:
                pass
    return kinds


# Ported functions whose JS port covers only part of the original (4.1.0
# addresses): ball.js pointAt covers the branch without a ball player.
BALL_PLAYER_UNPORTED_410 = {0x0094bf40, 0x0094bdc0}

# Stack argument counts no generated fixture shows (4.1.0 addresses), read
# from the disassembly (ret N).
EXTRA_ARGS_410 = {
    0x0050a9a0: 1,      # container get(i): ret 4
}


def arg_counts_from_code(mc, fn, lo, hi):
    """Stack argument count of a function from its first `ret N` (callee-
    cleaned __thiscall/__stdcall); None if the first return is a plain ret
    (cdecl: the count is not in the code)."""
    import capstone
    cs = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32)
    code = bytes(mc.read(fn, min(0x8000, hi - fn)))
    for ins in cs.disasm(code, fn):
        if ins.mnemonic == 'ret':
            return int(ins.op_str, 16) // 4 if ins.op_str else None
        if ins.mnemonic == 'int3':
            return None
    return None


def arg_counts(exe):
    """Stack argument count per function, as the generated fixtures call it
    (cached in copy/trace/argcounts-<exe>.json; delete it to rebuild)."""
    cache = os.path.join(TRACE_DIR, f'argcounts-{exe}.json')
    newest = max([os.path.getmtime(f) for f in glob.glob(os.path.join(oracle_lib.OUT, 'm*.json'))
                  if not os.path.basename(f).startswith('m10-trace-')] + [0])
    if os.path.exists(cache) and os.path.getmtime(cache) < newest:
        os.remove(cache)                           # fixtures changed since: rebuild
    extra = {}
    for a, n in EXTRA_ARGS_410.items():
        try:
            extra[oracle_lib.A(a)] = n
        except OracleError:
            pass
    if os.path.exists(cache):
        n = {int(k, 16): v for k, v in json.load(open(cache)).items()}
        return {**n, **extra}
    n = {}
    for f in sorted(glob.glob(os.path.join(oracle_lib.OUT, 'm*.json'))):
        if os.path.basename(f).startswith('m10-trace-'):
            continue
        doc = json.load(open(f))
        if doc.get('exe') != exe:
            continue
        for c in doc['cases']:
            for call in c['calls']:
                a = int(call['fn'], 16)
                n[a] = max(n.get(a, 0), len(call['args']))
    os.makedirs(TRACE_DIR, exist_ok=True)
    with open(cache, 'w') as fh:
        json.dump({f'{a:08x}': v for a, v in sorted(n.items())}, fh)
    return {**n, **extra}


# -- memory snapshots ---------------------------------------------------------
def page_diff(a, b, base):
    """diff() of oracle_lib, but page by page so equal pages cost nothing."""
    out = []
    for o in range(0, min(len(a), len(b)), PAGE):
        pa, pb = a[o:o + PAGE], b[o:o + PAGE]
        if pa != pb:
            out += oracle_lib.diff(pa, pb, base + o)
    if len(b) > len(a):                        # grown heap: all of it is new
        tail = b[len(a):]
        if any(tail):
            out += oracle_lib.diff(bytes(len(tail)), tail, base + len(a))
    return merge(out)


class Snapshot:
    def __init__(self, mc):
        self.brk = mc.brk
        self.heap = mc.read(HEAP, mc.brk - HEAP)
        self.image = mc.read(oracle_lib.IMAGE_LO, oracle_lib.IMAGE_HI - oracle_lib.IMAGE_LO)
        self.sizes = dict(mc.sizes)
        # A replayed match also has the replay's database stand-ins (outside
        # heap and image); kept so a sample that reads them can be re-run.
        db = getattr(mc, 'standin_db', None)
        self.standin = mc.read(db.TRAPS, db.brk - db.TRAPS) if db is not None else None
        # ...and the replay's table of them: stand-ins are made on first use
        # during play, so a sample needs the table as it was, not as built.
        self.standin_state = None if db is None else {
            'brk': db.brk,
            'objects': [[k[0], k[1], a] for k, a in db.objects.items()],
            'uids': [[a, u] for a, u in db.uids.items()],
            'stored': {n: [[i, rec] for i, rec in d.items()] for n, d in getattr(db, 'stored', {}).items()},
        }

    def changes_to(self, other):
        return (page_diff(self.heap, other.heap, HEAP)
                + page_diff(self.image, other.image, oracle_lib.IMAGE_LO))


def nbytes(runs):
    return sum(len(hx) // 2 for _, hx in runs)


# -- batches -------------------------------------------------------------------
# Batch roots of plan M4 (4.1.0 addresses, mapped). A function not ported yet
# goes to the batch whose roots reach it in the static call graph of the
# closure; reached from several M4 batches -> 4a (shared helpers); from none
# -> by name (MATCH_BALL / position queries -> M3) or M5 (flow, set pieces,
# stats, team AI). Functions that ran only during the match build and
# MATCH::start of the traced runs go to M2-rest.
BATCH_ROOTS_410 = {
    '4a': [0x0092df20],                          # MATCH_PLAYER::action
    '4b': [0x009234a0],                          # kicks: pass, cross, shot, penalty
    '4c': [0x00939d40, 0x00919f80],              # off-ball runs, defensive positions
    '4d': [0x00911840],                          # tackles, fouls, cards
}
BATCH_NAMES_415 = {                              # by name in the 4.1.5 closure
    '4d': ('choose_foul_type', 'judge_challenge', 'apply_referee_decision', 'foul_type_severity'),
}
BATCHES = ('M2-rest', 'M3', '4a', '4b', '4c', '4d', '4f', 'M5')


def calls_graph(exe):
    g = collections.defaultdict(set)
    path = os.path.join(EXES[exe]['export'], 'calls.tsv')
    for r in read_tsv(path):
        try:
            g[int(r['caller'], 16)].add(int(r['callee'], 16))
        except (KeyError, ValueError):
            pass
    return g


def assign_batches(exe, cl, start_only):
    """fn -> batch for every engine function of the closure."""
    g = calls_graph(exe)
    eng = {a for a, r in cl.items() if r['class'] == 'engine'}
    roots = collections.defaultdict(set)
    for b, lst in BATCH_ROOTS_410.items():
        for a in lst:
            try:
                roots[b].add(oracle_lib.A(a) if exe == '4.1.5' else a)
            except OracleError:
                pass
    for b, names in BATCH_NAMES_415.items():
        for a in eng:
            if any(n in cl[a]['name'] for n in names):
                roots[b].add(a)
    # 4f: headers -- callers of roll_heading other than action, and their callees.
    try:
        rh = oracle_lib.A(0x008e9980) if exe == '4.1.5' else 0x008e9980
        act = next(iter(roots['4a']))
        roots['4f'] |= {c for c, cs in g.items() if rh in cs and c in eng and c != act}
    except (OracleError, StopIteration):
        pass
    reach = collections.defaultdict(set)          # fn -> batches reaching it
    for b, rs in roots.items():
        seen, todo = set(), list(rs)
        while todo:
            f = todo.pop()
            if f in seen or f not in eng:
                continue
            seen.add(f)
            reach[f].add(b)
            if b != '4a':
                todo += [c for c in g.get(f, ()) if c not in roots['4a']]
            else:
                todo += list(g.get(f, ()))
    out = {}
    for a in eng:
        name = cl[a]['name']
        r = reach.get(a, set())
        own = [b for b in ('4b', '4c', '4d', '4f') if b in r]
        if a in start_only:
            out[a] = 'M2-rest'
        elif any(a in roots[b] for b in ('4b', '4c', '4d', '4f')):
            out[a] = next(b for b in ('4b', '4c', '4d', '4f') if a in roots[b])
        elif len(own) == 1:
            out[a] = own[0]
        elif own or '4a' in r:
            out[a] = '4a'
        elif name.startswith('MATCH_BALL::') or 'position' in name.lower():
            out[a] = 'M3'
        else:
            out[a] = 'M5'
    return out


# -- the tracer ----------------------------------------------------------------
class Tracer:
    def __init__(self, mc, match, args, exe):
        self.mc, self.m, self.a, self.exe = mc, match, args, exe
        self.text_hi = oracle_lib.IMAGE_LO
        self.closure = closure(exe)
        self.ledger = ledger(exe)
        self.funcs = export_functions(exe)
        self.entries = [f[0] for f in self.funcs]
        self.calls = collections.Counter()
        self.first_tick = {}
        self.ports = set(ported()) if args.capture else set()
        self.kinds = returns()
        self.nargs = arg_counts(exe) if (args.capture or args.samples) else {}
        self.targets = set()                       # unported engine functions to sample
        if args.samples:
            skip = {oracle_lib.A(DRIVER_410), oracle_lib.A(START_410)}
            self.targets = {a for a, r in self.closure.items()
                            if r['class'] == 'engine' and a not in skip
                            and self.ledger.get(a, {}).get('status', '') not in DONE}
        self.ball_player_unported = set()
        for a in BALL_PLAYER_UNPORTED_410:
            try:
                self.ball_player_unported.add(oracle_lib.A(a))
            except OracleError:
                pass
        self.skipped = collections.Counter()       # reason -> count
        self.epochs = []                           # [{snap, cases, image_changes}]
        self.epoch = None
        self.pending = {}                          # trampoline slot -> sampled call in progress
        self.free_slots = list(range(TRAMP_SLOTS - 1, -1, -1))
        self.window = None                         # (first tick, last tick) or 'start'
        self.quota = collections.Counter()         # fn -> samples in this window
        self.callers = collections.defaultdict(set)
        self.long_calls = set()                    # functions whose sampled call outlived a window
        self.base_image = open(os.path.join(oracle_lib.OUT, oracle_lib.IMAGE_FILE), 'rb').read()
        uc = mc.uc
        # One block hook over the exe's code for the whole match: Unicorn pays
        # for every code hook on every instruction, so per-function entry
        # hooks are far slower than this. A block that starts at a function
        # entry is a call; the set of block starts gives the code that ran.
        self.watch = set(self.closure) | self.ports | self.targets
        import capstone
        self.cs = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32)
        self.call_sites = {}
        self.cleanup = {}
        self.sampled = collections.Counter()
        self.blocks = set()
        self.sampling = False
        uc.hook_add(UC_HOOK_BLOCK, self._block, begin=TEXT_LO, end=self.text_hi - 1)
        uc.mem_map(TRAMP, 0x1000)
        uc.mem_write(TRAMP, b'\xcc' * 0x1000)
        uc.hook_add(UC_HOOK_CODE, self._return, begin=TRAMP, end=TRAMP + TRAMP_SLOTS - 1)
        # Code translated before these hooks existed would never call them.
        uc.ctl_flush_tb()

    def tick(self):
        return self.mc.i32(self.m + 0xb0)

    def _block(self, uc, addr, size, _):
        self.blocks.add(addr)
        if addr in self.watch:
            self.calls[addr] += 1
            if addr not in self.first_tick:
                self.first_tick[addr] = self.tick()
            if addr in self.ports:
                cap = self.a.rare
                if self.sampling:
                    self._maybe_sample(uc, addr, 'fixture')
                elif self.sampled[addr] < cap:
                    self._maybe_sample(uc, addr, 'fixture', rare=True)
            elif addr in self.targets and addr not in self.long_calls \
                    and self.sampled[addr] < self.a.sample_cap:
                # Samples: the first calls of every function, then a few per window.
                rare = self.sampled[addr] < self.a.sample_first
                if rare or self.sampling:
                    self._maybe_sample(uc, addr, 'sample', rare=rare)

    # sampling
    def _maybe_sample(self, uc, fn, dest, rare=False):
        mc, a = self.mc, self.a
        if not rare:
            if self.window != 'start':
                lo, hi = self.window
                if not lo <= self.tick() <= hi:
                    return
            if self.quota[fn] >= (a.per_window if dest == 'fixture' else 1):
                return
        if not self.free_slots:
            self.skipped['no free trampoline slot'] += 1
            return
        if any(p['fn'] == fn for p in self.pending.values()):
            return                                    # recursion: sample the outer call only
        esp = uc.reg_read(UC_X86_REG_ESP)
        ret, = struct.unpack('<I', mc.read(esp, 4))
        if not self._called_from(ret, fn):
            # A jump to the entry (a loop back to the first block, or a tail
            # jump): [esp] is not this call's return address.
            self.skipped[f'entered by a jump ({dest})'] += 1
            return
        n = self.nargs.get(fn, -2)
        if n == -2:                                   # not known yet: from the code
            n = arg_counts_from_code(mc, fn, TEXT_LO, self.text_hi)
            n = self.nargs[fn] = -1 if n is None else n
        if n == -1:
            # cdecl (plain ret): the caller removes the arguments right after
            # the call, so `add esp, N` at the return address gives N / 4.
            n = self.caller_cleanup(ret)
        if not rare and ret in self.callers[fn] and self.quota[fn] > 0:
            return                                    # prefer another caller in this window
        args = list(struct.unpack(f'<{n}I', mc.read(esp + 4, 4 * n))) if n else []
        ecx = uc.reg_read(UC_X86_REG_ECX)
        if fn in self.ball_player_unported and mc.u32(mc.u32(ecx + 0x54) + 0x423f8):
            self.skipped['unported ball-player branch'] += 1
            return
        # Stack addresses below the arguments are no live object (a stale
        # ecx of a function that does not use it): left out of the window.
        sp = [v for v in [ecx] + args if esp + 4 <= v < STACK + STACK_SIZE and v >= STACK]
        stack = None
        if sp:
            lo = min(sp)
            hi = min(max(sp) + STACK_SLACK, STACK + STACK_SIZE)
            if hi - lo > STACK_WINDOW:
                self.skipped[f'stack span too wide ({dest})'] += 1
                return
            stack = (lo, hi)
        # An epoch spans allocations: each case carries the heap end and the
        # block sizes it starts with (format 2 "brk" / "sizes"), so only age
        # and case count end an epoch.
        if self.epoch is None or mc.brk < self.epoch['snap'].brk or self._epoch_full():
            if len(self.epochs) >= a.max_epochs:
                self.skipped['epoch budget'] += 1
                return
            self._new_epoch()
        before = Snapshot(mc)
        slot = self.free_slots.pop()
        self.pending[slot] = {'fn': fn, 'ecx': ecx, 'args': args, 'ret': ret, 'esp': esp,
                              'before': before, 'tick': self.tick(), 'dest': dest,
                              'epoch': self.epoch, 'stack': stack,
                              'regs': {k: uc.reg_read(r) for k, r in (
                                  ('eax', UC_X86_REG_EAX), ('edx', UC_X86_REG_EDX), ('ebx', UC_X86_REG_EBX),
                                  ('esi', UC_X86_REG_ESI), ('edi', UC_X86_REG_EDI), ('ebp', UC_X86_REG_EBP))},
                              'stack_before': bytes(mc.read(*stack[:1], stack[1] - stack[0])) if stack else None,
                              # The original reads leftovers of earlier calls in the
                              # stack below esp (uninitialised locals), so a sample
                              # keeps the non-zero bytes there.
                              'stack_below': (oracle_lib.diff(bytes(STACK_BELOW), mc.read(esp - STACK_BELOW, STACK_BELOW),
                                                              esp - STACK_BELOW) if dest == 'sample' else None)}
        mc.w32(esp, TRAMP + slot)                     # come back through the trampoline
        if not rare:
            self.quota[fn] += 1
        self.sampled[fn] += 1
        self.callers[fn].add(ret)

    def caller_cleanup(self, ret):
        """Argument count of a cdecl call from its caller. The compiler may
        defer the cleanup past later calls (one `add esp` for several), so
        the first `add esp, N` before a return or jump is taken: it can
        overcount (the extra words are the caller's, harmless to read) but
        not undercount. Without one (the epilogue resets esp), the pushes
        right before the call are counted."""
        n = self.cleanup.get(ret)
        if n is None:
            n = None
            for k, ins in enumerate(self.cs.disasm(bytes(self.mc.read(ret, 96)), ret)):
                if ins.mnemonic == 'add' and ins.op_str.startswith('esp, '):
                    n = int(ins.op_str[5:], 0) // 4
                    break
                if k == 0 and ins.mnemonic == 'pop' and ins.op_str == 'ecx':
                    n = 1                             # pop ecx: one argument removed
                    break
                if ins.mnemonic in ('ret', 'jmp') or ins.mnemonic.startswith('j') or k > 24:
                    break
            if n is None:
                n = self.pushes_before(ret)
            self.cleanup[ret] = n
        return n

    def pushes_before(self, ret):
        """push instructions right before the call that returns to ret."""
        code = bytes(self.mc.read(ret - 64, 64))
        best = 0
        for start in range(64):
            ins = list(self.cs.disasm(code[start:], ret - 64 + start))
            if not ins or ins[-1].address + ins[-1].size != ret or ins[-1].mnemonic != 'call':
                continue
            k = 0
            for i in reversed(ins[:-1]):
                if i.mnemonic != 'push':
                    break
                k += 1
            best = max(best, k)
        return best

    def _called_from(self, ret, fn):
        """True if the instruction just before ret is a call that can reach fn:
        a direct call to fn, or an indirect call."""
        if not TEXT_LO + 8 <= ret < self.text_hi:
            return False
        hit = self.call_sites.get((ret, fn))
        if hit is None:
            code = bytes(self.mc.read(ret - 8, 8))
            hit = False
            for k in range(1, 8):
                for ins in self.cs.disasm(code[8 - k:], ret - k):
                    if ins.mnemonic == 'call' and ins.address + ins.size == ret:
                        op = ins.op_str
                        hit = not op.startswith('0x') or self._reaches(int(op, 16), fn)
                    break
                if hit:
                    break
            self.call_sites[(ret, fn)] = hit
        return hit

    def _reaches(self, target, fn):
        """target is fn, or a thunk of a few instructions that jumps to fn
        without touching the stack (random_below: add ecx, 4; jmp get)."""
        if target == fn:
            return True
        for k, ins in enumerate(self.cs.disasm(bytes(self.mc.read(target, 16)), target)):
            if ins.mnemonic == 'jmp':
                return ins.op_str.startswith('0x') and int(ins.op_str, 16) == fn
            if k >= 2 or 'esp' in ins.op_str or ins.mnemonic in ('push', 'pop', 'call', 'ret'):
                return False
        return False

    def _epoch_full(self):
        e = self.epoch
        return len(e['cases']) >= self.a.epoch_cases or self.tick() - e['tick'] > self.a.epoch_ticks

    def _new_epoch(self):
        snap = Snapshot(self.mc)
        self.epoch = {'snap': snap, 'cases': [], 'tick': self.tick(),
                      'image_changes': page_diff(self.base_image, snap.image, oracle_lib.IMAGE_LO)}
        self.epochs.append(self.epoch)

    def _return(self, uc, addr, size, _):
        slot = addr - TRAMP
        p = self.pending.pop(slot)
        self.free_slots.append(slot)
        uc.reg_write(UC_X86_REG_EIP, p['ret'])
        if p.get('abandoned'):
            return
        mc = self.mc
        eax = uc.reg_read(UC_X86_REG_EAX)
        after = Snapshot(mc)
        snap = p['epoch']['snap']
        writes = snap.changes_to(p['before'])
        changes = p['before'].changes_to(after)
        if p['stack']:
            lo, hi = p['stack']
            writes = writes + [[lo, p['stack_before'].hex()]]
            changes = changes + oracle_lib.diff(p['stack_before'], bytes(mc.read(lo, hi - lo)), lo)
        if nbytes(changes) > MAX_CHANGES:
            self.skipped[f"changes too large ({p['dest']})"] += 1
            return
        fn = p['fn']
        b = p['before']
        case = {
            'brk': b.brk,
            'sizes': sorted([a, n] for a, n in b.sizes.items() if snap.sizes.get(a) != n),
            'writes': writes,
            'calls': [{'fn': f'{fn:08x}', 'ecx': p['ecx'], 'args': p['args'],
                       'ret': ret_value(self.kinds.get(fn), eax) if p['dest'] == 'fixture'
                       else ret_value('i32', eax)}],
            'changes': changes,
            'tick': p['tick'], 'caller': f"{p['ret']:08x}",
        }
        if p['dest'] == 'sample':
            case['esp'] = p['esp']
            case['stack_below'] = p['stack_below']
            case['eax'] = eax
            case['regs'] = p['regs']            # at entry (a byte return keeps the rest of eax)
        case['dest'] = p['dest']
        p['epoch']['cases'].append(case)

    def give_up_long_calls(self):
        """Sampled calls still running long after they started (a call that
        spans many ticks): not sampled again; when one returns, it only
        resumes its caller."""
        t = self.tick()
        for p in self.pending.values():
            if not p.get('abandoned') and t - p['tick'] > LONG_CALL_TICKS:
                p['abandoned'] = True
                self.long_calls.add(p['fn'])
                self.skipped[f"call longer than {LONG_CALL_TICKS} ticks ({p['dest']})"] += 1

    def open_window(self, w):
        self.window = w
        self.quota.clear()
        self.sampling = bool(self.ports or self.targets) and w is not None

    def close_window(self):
        self.sampling = False
        self.window = None

    # output
    def _doc(self, snap, image_changes, group, cases):
        top = max([c['brk'] for c in cases] + [snap.brk])
        return {
            'format': 2, 'exe': self.exe,
            'exe_sha256': hashlib_sha(oracle_lib.TARGET_EXE), 'group': group,
            'heap_base': HEAP, 'heap_size': top - HEAP + oracle_lib.HEAP_SLACK,
            'world': b64gz(snap.heap),
            'sizes': sorted([a, n] for a, n in snap.sizes.items()),
            'image_base': oracle_lib.IMAGE_LO, 'image_file': oracle_lib.IMAGE_FILE,
            'image_changes': image_changes,
            'stack': [STACK, STACK_SIZE],
            'cases': cases,
            **({'standin': [self.mc.standin_db.TRAPS, b64gz(snap.standin), snap.standin_state],
                'replay': self.mc.replay_source} if snap.standin is not None else {}),
        }

    def write_fixtures(self, name):
        written = []
        for k, e in enumerate(self.epochs):
            cases = [dict(c) for c in e['cases'] if c['dest'] == 'fixture']
            for c in cases:
                c.pop('dest')
            if not cases:
                continue
            group = f'm10-trace-{name}-{k:03d}'
            write_json(os.path.join(oracle_lib.OUT, group + '.json'),
                       self._doc(e['snap'], e['image_changes'], group, cases))
            written.append((group, len(cases)))
        return written

    def write_samples(self, name, batch_of):
        """Sample cases by batch; the epoch's world goes to one shared file."""
        index = collections.defaultdict(lambda: {'samples': 0})
        files = 0
        os.makedirs(os.path.join(SAMPLE_DIR, 'worlds'), exist_ok=True)
        for k, e in enumerate(self.epochs):
            by = collections.defaultdict(list)
            for c in e['cases']:
                if c['dest'] == 'sample':
                    c = dict(c)
                    c.pop('dest')
                    by[batch_of.get(int(c['calls'][0]['fn'], 16), 'M5')].append(c)
            if not by:
                continue
            wname = f'{name}-{k:03d}'
            world = self._doc(e['snap'], e['image_changes'], wname,
                              [c for cs in by.values() for c in cs])
            del world['cases']
            write_json(os.path.join(SAMPLE_DIR, 'worlds', wname + '.json'), world)
            for b, cases in by.items():
                group = f'{b}-{name}-{k:03d}'
                doc = {'format': 2, 'exe': self.exe, 'group': group,
                       'world_ref': f'worlds/{wname}.json', 'cases': cases}
                write_json(os.path.join(SAMPLE_DIR, b, group + '.json'), doc)
                files += 1
                for c in cases:
                    index[c['calls'][0]['fn']]['samples'] += 1
        return index, files


def hashlib_sha(path, _cache={}):
    if path not in _cache:
        import hashlib
        _cache[path] = hashlib.sha256(open(path, 'rb').read()).hexdigest()
    return _cache[path]


def write_json(path, doc):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = f'{path}.{os.getpid()}.tmp'
    with open(tmp, 'w') as f:
        json.dump(doc, f, separators=(',', ':'))
    os.replace(tmp, path)


def report(tr, out, seconds, extra):
    os.makedirs(out, exist_ok=True)
    cl, led = tr.closure, tr.ledger
    start_calls = getattr(tr, 'start_calls', {})
    rows = []
    for a, r in sorted(cl.items()):
        st = led.get(a, {}).get('status', '') or r.get('status', '')
        rows.append((a, r['name'], int(r['bytes'] or 0), r['class'], st, tr.calls[a],
                     tr.first_tick.get(a, ''), start_calls.get(a, 0)))
    with open(os.path.join(out, 'coverage.tsv'), 'w') as f:
        f.write(f'# Function coverage of one traced match on {tr.exe} (tools/match-oracle/trace_match.py).\n')
        f.write('# calls: whole run including MATCH::start; start_calls: during MATCH::start only.\n')
        f.write('address\tname\tbytes\tclass\tstatus\tcalls\tfirst_tick\tstart_calls\n')
        for a, name, n, c, st, calls, ft, sc in rows:
            f.write(f'{a:08x}\t{name}\t{n}\t{c}\t{st}\t{calls}\t{ft}\t{sc}\n')
    seen = {}
    for pc in tr.blocks:
        i = bisect.bisect_right(tr.entries, pc) - 1
        if i < 0:
            continue
        e, n, name = tr.funcs[i]
        if pc < e + max(n, 1) and e not in cl:
            seen[e] = (e, n, name)
    gaps = sorted(seen.values())
    with open(os.path.join(out, 'gaps.tsv'), 'w') as f:
        f.write('# Functions that ran but are not in the closure (from executed block starts).\n')
        f.write('address\tname\tbytes\n')
        for e, n, name in gaps:
            f.write(f'{e:08x}\t{name}\t{n}\n')
    eng = [r for r in rows if r[3] == 'engine']
    ran = [r for r in eng if r[5]]
    lines = [
        f'source {extra}',
        f'run time {seconds:.0f} s',
        f'engine functions executed: {len(ran)} of {len(eng)}; bytes {sum(r[2] for r in ran)} of {sum(r[2] for r in eng)}',
        f'executed and ported: {sum(1 for r in ran if r[4] in DONE)}; executed, not ported: '
        f'{sum(1 for r in ran if r[4] not in DONE)} ({sum(r[2] for r in ran if r[4] not in DONE)} bytes)',
        f'never executed engine functions: {len(eng) - len(ran)} ({sum(r[2] for r in eng if not r[5])} bytes)',
        f'closure gaps (ran, not in closure): {len(gaps)}',
    ]
    if tr.ports or tr.targets:
        nf = sum(1 for e in tr.epochs for c in e['cases'] if c['dest'] == 'fixture')
        ns = sum(1 for e in tr.epochs for c in e['cases'] if c['dest'] == 'sample')
        lines.append(f'sampled calls: {nf} fixture, {ns} sample, in {len(tr.epochs)} epochs; '
                     f'skipped: {dict(tr.skipped)}')
    with open(os.path.join(out, 'summary.txt'), 'w') as f:
        f.write('\n'.join(lines) + '\n')
    print('\n'.join(lines))


# -- world sources ---------------------------------------------------------------
def synthetic(args):
    import wholematch_probe as wp
    if args.exe != '4.1.0':
        sys.exit('--source synthetic: 4.1.0 only (wholematch_probe builds 4.1.0 objects)')
    mc = wp.ProbeMachine()
    w = wp.WorldWM(mc, random.Random(args.seed))
    return mc, w.match, f'synthetic seed {args.seed}', (0, 0)


def from_pkm(args):
    """A real archived match: the original MATCH::unpack (replay_pkm.Replay),
    without the match start, which runs under the tracer."""
    import replay_pkm
    rp = replay_pkm.Replay(os.path.dirname(os.path.abspath(args.pkm)), args.exe)
    m = rp.build(args.pkm, start=False)
    # check_samples.py rebuilds the same replay to serve the stand-in calls.
    rp.mc.standin_db = rp.db
    rp.mc.replay_source = {'save_dir': os.path.relpath(os.path.dirname(os.path.abspath(args.pkm)), ROOT),
                           'pkm': os.path.relpath(os.path.abspath(args.pkm), ROOT)}
    return rp.mc, m, f'pkm {os.path.basename(args.pkm)} ({args.exe})', (0, 1)


def merge_runs(names, top=40):
    """Combine copy/trace/<run>/coverage.tsv of several runs: per function the
    calls summed over runs and the number of runs that executed it."""
    rows, runs = {}, 0
    gaps = collections.Counter()
    for name in names:
        d = os.path.join(TRACE_DIR, name)
        runs += 1
        for r in read_tsv(os.path.join(d, 'coverage.tsv')):
            a = r['address']
            x = rows.setdefault(a, {**r, 'calls': 0, 'runs': 0, 'start_calls': 0})
            c = int(r['calls'])
            x['calls'] += c
            x['start_calls'] += int(r['start_calls'])
            x['runs'] += 1 if c else 0
        gp = os.path.join(d, 'gaps.tsv')
        if os.path.exists(gp):
            for r in read_tsv(gp):
                gaps[(r['address'], r['name'], r['bytes'])] += 1
    eng = [x for x in rows.values() if x['class'] == 'engine']
    ran = [x for x in eng if x['runs']]
    always = [x for x in eng if x['runs'] == runs]
    lines = [f'{runs} runs: {", ".join(names)}',
             f'engine functions executed in any run: {len(ran)} of {len(eng)} '
             f'({sum(int(x["bytes"]) for x in ran)} of {sum(int(x["bytes"]) for x in eng)} bytes); in every run: {len(always)}',
             f'executed, not ported: {sum(1 for x in ran if x["status"] not in DONE)} '
             f'({sum(int(x["bytes"]) for x in ran if x["status"] not in DONE)} bytes)',
             f'never executed: {len(eng) - len(ran)} ({sum(int(x["bytes"]) for x in eng if not x["runs"])} bytes)',
             '', f'executed, not ported, by calls (top {top}):']
    todo = [x for x in ran if x['status'] not in DONE]
    for x in sorted(todo, key=lambda x: -x['calls'])[:top]:
        lines.append(f'  {x["address"]} {x["name"] or "-":40.40} {x["bytes"]:>6} B  {x["calls"]:>10} calls  runs {x["runs"]}')
    lines += ['', f'executed, not ported, by size (top {top}):']
    for x in sorted(todo, key=lambda x: -int(x['bytes']))[:top]:
        lines.append(f'  {x["address"]} {x["name"] or "-":40.40} {x["bytes"]:>6} B  {x["calls"]:>10} calls  runs {x["runs"]}')
    lines += ['', 'closure gaps (runs):'] + [f'  {a} {n} {b} B  ({k})' for (a, n, b), k in sorted(gaps.items())]
    out = os.path.join(TRACE_DIR, 'merged-' + '+'.join(names) if len(names) < 4 else 'merged')
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, 'coverage.tsv'), 'w') as f:
        f.write(f'# Coverage merged over {runs} runs: {", ".join(names)}\n')
        f.write('address\tname\tbytes\tclass\tstatus\tcalls\truns\tstart_calls\n')
        for a in sorted(rows):
            x = rows[a]
            f.write(f'{a}\t{x["name"]}\t{x["bytes"]}\t{x["class"]}\t{x["status"]}\t{x["calls"]}\t{x["runs"]}\t{x["start_calls"]}\n')
    with open(os.path.join(out, 'summary.txt'), 'w') as f:
        f.write('\n'.join(lines) + '\n')
    print('\n'.join(lines))


def main():
    if len(sys.argv) > 2 and sys.argv[1] == '--merge':
        merge_runs(sys.argv[2:])
        return 0
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--source', choices=('synthetic', 'pkm'), default='pkm')
    ap.add_argument('--seed', type=int, default=1)
    ap.add_argument('--pkm')
    ap.add_argument('--exe', choices=sorted(EXES), default='4.1.5')
    ap.add_argument('--ticks', type=int, default=-1, help='stop at this tick (-1: full time)')
    ap.add_argument('--capture', action='store_true', help='write real-call fixtures of the ported functions')
    ap.add_argument('--samples', action='store_true', help='archive call samples of the unported engine functions')
    ap.add_argument('--windows', type=int, default=12, help='sampling windows over the match')
    ap.add_argument('--window-ticks', type=int, default=24)
    ap.add_argument('--rare', type=int, default=3,
                    help='outside the windows, also sample a port until it has this many samples')
    ap.add_argument('--per-window', type=int, default=2, help='fixture samples per function per window')
    ap.add_argument('--sample-first', type=int, default=2, help='samples of an unported function taken at its first calls')
    ap.add_argument('--sample-cap', type=int, default=8, help='samples per unported function')
    ap.add_argument('--epoch-cases', type=int, default=40)
    ap.add_argument('--epoch-ticks', type=int, default=8)
    ap.add_argument('--max-epochs', type=int, default=80)
    ap.add_argument('--run', help='output name (default from the source)')
    a = ap.parse_args()
    if a.capture and a.exe != '4.1.5':
        sys.exit('--capture: 4.1.5 only (the ports are keyed by 4.1.5 addresses)')
    oracle_lib.set_target(a.exe)
    if a.source == 'pkm' and not a.pkm:
        sys.exit('--pkm FILE is required for --source pkm')
    if a.capture or a.samples:
        img = os.path.join(oracle_lib.OUT, oracle_lib.IMAGE_FILE)
        if not os.path.exists(img):
            sys.exit(f'{img} missing: run gen_fixtures.py --exe {a.exe} first')

    mc, m, label, start_args = (synthetic if a.source == 'synthetic' else from_pkm)(a)
    run = a.run or (f'syn{a.seed}' if a.source == 'synthetic' else
                    os.path.basename(os.path.dirname(os.path.dirname(os.path.abspath(a.pkm))))
                    + '-' + os.path.basename(a.pkm).split('.')[0].replace('match_', ''))
    tr = Tracer(mc, m, a, a.exe)
    t0 = time.time()
    tr.open_window('start')
    mc.call(oracle_lib.A(START_410), list(start_args), ecx=m)     # MATCH::start: kick-off setup
    tr.close_window()
    tr.start_calls = collections.Counter(tr.calls)
    total = 96000 if a.ticks < 0 else a.ticks
    # Real matches run about 35,000 steps; spread the windows over that span.
    span = min(total, 35000)
    starts = [int(span * (k + 0.5) / a.windows) for k in range(a.windows)]
    marks = {s: (s, s + a.window_ticks) for s in starts}
    driver = oracle_lib.A(DRIVER_410)
    last = [None]

    def loop_head(uc, addr, size, _):
        t = tr.tick()
        if t == last[0]:
            return
        last[0] = t
        if t in marks:
            tr.open_window(marks[t])
        elif isinstance(tr.window, tuple) and t > tr.window[1]:
            tr.close_window()
        if tr.pending:
            tr.give_up_long_calls()
    loop = driver + LOOP_OFFSET
    mc.uc.hook_add(UC_HOOK_CODE, loop_head, begin=loop, end=loop)
    status = 'ok'
    try:
        mc.call(driver, [5, -1, -1, -1, a.ticks], ecx=m, limit=100_000_000_000)
    except OracleError as e:
        status = f'driver stopped: {e}'
    st = mc.u32(m + 0x90)
    extra = (f'{label}; {status}; tick {tr.tick()}, clock {mc.i32(m + 0xac)}; '
             f'score {mc.i8(st + 0x6c)}-{mc.i8(st + 0x72)}')
    out = os.path.join(TRACE_DIR, run)
    report(tr, out, time.time() - t0, extra)
    if a.capture:
        for g, n in tr.write_fixtures(run):
            print(f'{g}: {n} cases')
    if a.samples:
        start_only = {f for f, c in tr.start_calls.items() if c and tr.calls[f] == c}
        batch_of = assign_batches(a.exe, tr.closure, start_only)
        index, files = tr.write_samples(run, batch_of)
        rows = []
        for f in sorted(tr.targets):
            if tr.calls[f]:
                rows.append({'fn': f'{f:08x}', 'name': tr.closure[f]['name'], 'bytes': int(tr.closure[f]['bytes'] or 0),
                             'batch': batch_of.get(f, 'M5'), 'calls': tr.calls[f],
                             'start_calls': tr.start_calls.get(f, 0),
                             'samples': index.get(f'{f:08x}', {}).get('samples', 0)})
        write_json(os.path.join(SAMPLE_DIR, 'runs', run + '.json'),
                   {'run': run, 'exe': a.exe, 'source': label, 'functions': rows})
        print(f'samples: {sum(r["samples"] for r in rows)} calls of {sum(1 for r in rows if r["samples"])} '
              f'functions in {files} files under {os.path.relpath(SAMPLE_DIR, ROOT)}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
