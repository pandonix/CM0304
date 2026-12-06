#!/usr/bin/env python3
"""Trace a whole match of the original engine (plan M10): coverage and
real-call fixtures.

While the original 4.1.0 engine plays a match in Unicorn:

- Coverage (breadth): one block hook over the exe's code. A block that starts
  at a closure function's entry counts a call; every block start is mapped to
  the functions of the Ghidra export, so code that runs but is missing from
  the closure shows up as a closure gap. (Per-function code hooks are far
  slower: Unicorn checks every code hook on every instruction.)
- Real-call fixtures (depth): calls to the functions that have a JS port
  (src/test/ports*.js) are sampled in a few windows spread over the match.
  Each sample records this/ecx, the stack arguments, the return value and the
  memory changes, against a heap snapshot taken just before (an "epoch").
  An epoch becomes one fixture file copy/fixtures/match/m10-trace-*.json in
  fixture format 2, which src/test/oracle.test.js replays on the ports.

World sources (--source):
  synthetic  the constructed match of wholematch_probe.py (random players,
             shipped tactics); --seed picks the world
  pkm        a real archived match via replay_pkm.build_match (M10-B), if
             that module exists

  copy/venv-oracle/bin/python -I tools/match-oracle/trace_match.py \\
      [--source synthetic --seed 1 | --source pkm --pkm FILE] \\
      [--ticks -1] [--capture] [--windows 12] [--per-window 2] [--run NAME]
  ... trace_match.py --merge RUN RUN ...   (combine coverage of several runs)

Output: copy/trace/<run>/coverage.tsv, gaps.tsv, summary.txt, and with
--capture the fixture files. All of it is derived data and stays in copy/.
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
from unicorn.x86_const import UC_X86_REG_EAX, UC_X86_REG_ECX, UC_X86_REG_EIP, UC_X86_REG_ESP

import machine
from machine import HEAP, ROOT, STACK, STACK_SIZE, OracleError
import oracle_lib
from oracle_lib import IMAGE_LO, IMAGE_HI, PAGE, ret_value, b64gz, merge
import wholematch_probe as wp

HERE = os.path.dirname(os.path.abspath(__file__))
EXPORT = os.path.join(ROOT, 'copy', 're', 'cm0304-4.1.0', 'export')
TRACE_DIR = os.path.join(ROOT, 'copy', 'trace')
FIX_DIR = oracle_lib.OUT
TRAMP = 0x0efb0000            # return addresses of sampled calls point here
TEXT_LO, TEXT_HI = 0x00401000, IMAGE_LO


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


def closure():
    return {int(r['address'], 16): r for r in read_tsv(os.path.join(HERE, 'closure.tsv'))}


def ledger():
    return {int(r['address'], 16): r for r in read_tsv(os.path.join(HERE, 'port-ledger.tsv'))}


def export_functions():
    """Sorted (entry, size, name) of every function in the Ghidra export."""
    out = []
    for r in read_tsv(os.path.join(EXPORT, 'functions.tsv')):
        out.append((int(r['entry'], 16), int(r['bytes'] or 0), r['name']))
    out.sort()
    return out


def ported():
    """Entry points with a JS port, from src/test/ports.js."""
    js = "const {PORTS}=require('./test/ports.js');console.log(JSON.stringify(Object.keys(PORTS)))"
    out = subprocess.run(['node', '-e', js], cwd=os.path.join(ROOT, 'src'),
                         capture_output=True, text=True, check=True).stdout
    return [int(a, 16) for a in json.loads(out)]


def returns():
    kinds = {}
    for f in sorted(glob.glob(os.path.join(HERE, 'groups_*.py'))):
        kinds.update(importlib.import_module(os.path.basename(f)[:-3]).RETURNS)
    return kinds


# Ported functions no generated fixture calls directly: their stack
# argument count, read from the disassembly (ret N / argument loads).
BALL_PLAYER_UNPORTED = {0x0094bf40, 0x0094bdc0}

EXTRA_ARGS = {
    0x0050a9a0: 1,      # container get(i): ret 4
}


def arg_counts():
    """Stack argument count per function, as the generated fixtures call it
    (cached in copy/trace/argcounts.json; delete it to rebuild)."""
    cache = os.path.join(TRACE_DIR, 'argcounts.json')
    if os.path.exists(cache):
        n = {int(k, 16): v for k, v in json.load(open(cache)).items()}
        return {**EXTRA_ARGS, **n}
    n = {}
    for f in sorted(glob.glob(os.path.join(FIX_DIR, 'm*.json'))):
        if os.path.basename(f).startswith('m10-trace-'):
            continue
        for c in json.load(open(f))['cases']:
            for call in c['calls']:
                a = int(call['fn'], 16)
                n[a] = max(n.get(a, 0), len(call['args']))
    os.makedirs(TRACE_DIR, exist_ok=True)
    with open(cache, 'w') as fh:
        json.dump({f'{a:08x}': v for a, v in sorted(n.items())}, fh)
    return {**EXTRA_ARGS, **n}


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
        self.image = mc.read(IMAGE_LO, IMAGE_HI - IMAGE_LO)
        self.sizes = dict(mc.sizes)

    def changes_to(self, other):
        return page_diff(self.heap, other.heap, HEAP) + page_diff(self.image, other.image, IMAGE_LO)


# -- the tracer ----------------------------------------------------------------
class Tracer:
    def __init__(self, mc, match, args):
        self.mc, self.m, self.a = mc, match, args
        self.closure = closure()
        self.ledger = ledger()
        self.funcs = export_functions()
        self.entries = [f[0] for f in self.funcs]
        self.calls = collections.Counter()
        self.first_tick = {}
        self.ports = set(ported()) if args.capture else set()
        self.kinds = returns()
        self.nargs = arg_counts() if args.capture else {}
        self.skipped = collections.Counter()      # reason -> count
        self.epochs = []                           # [{snap, cases, image_changes}]
        self.epoch = None
        self.pending = None                        # a sampled call in progress
        self.window = None                         # (first tick, last tick) or 'start'
        self.quota = collections.Counter()         # fn -> samples in this window
        self.callers = collections.defaultdict(set)
        self.base_image = open(os.path.join(FIX_DIR, oracle_lib.IMAGE_FILE), 'rb').read()
        uc = mc.uc
        # One block hook over the exe's code for the whole match: Unicorn pays
        # for every code hook on every instruction, so per-function entry
        # hooks are far slower than this. A block that starts at a function
        # entry is a call; the set of block starts gives the code that ran.
        self.watch = set(self.closure) | self.ports
        import capstone
        self.cs = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32)
        self.call_sites = {}
        self.sampled = collections.Counter()
        self.blocks = set()
        self.sampling = False
        uc.hook_add(UC_HOOK_BLOCK, self._block, begin=TEXT_LO, end=TEXT_HI - 1)
        uc.mem_map(TRAMP, 0x1000)
        uc.mem_write(TRAMP, b'\xcc' * 0x1000)
        uc.hook_add(UC_HOOK_CODE, self._return, begin=TRAMP, end=TRAMP)
        # Code translated before these hooks existed (a world source that
        # already ran the match start) would never call them: drop it.
        uc.ctl_flush_tb()

    def tick(self):
        return self.mc.i32(self.m + 0xb0)

    def _block(self, uc, addr, size, _):
        self.blocks.add(addr)
        if addr in self.watch:
            self.calls[addr] += 1
            if addr not in self.first_tick:
                self.first_tick[addr] = self.tick()
            if addr in self.ports and self.pending is None:
                if self.sampling:
                    self._maybe_sample(uc, addr)
                elif self.sampled[addr] < self.a.rare:
                    self._maybe_sample(uc, addr, rare=True)

    # sampling
    def _maybe_sample(self, uc, fn, rare=False):
        mc, a = self.mc, self.a
        if fn not in self.nargs:
            self.skipped[f'no argument count {fn:08x}'] += 1
            return
        if rare:
            pass                                      # outside the windows: the first calls of a rare port
        elif self.window != 'start':
            lo, hi = self.window
            if not lo <= self.tick() <= hi:
                return
        if not rare and self.quota[fn] >= a.per_window:
            return
        esp = uc.reg_read(UC_X86_REG_ESP)
        ret, = struct.unpack('<I', mc.read(esp, 4))
        if not self._called_from(ret, fn):
            # A jump to the entry (a loop back to the first block, or a tail
            # jump): [esp] is not this call's return address.
            self.skipped[f'entered by a jump {fn:08x}'] += 1
            return
        if ret in self.callers[fn] and len(self.callers[fn]) > 0 and self.quota[fn] > 0:
            return                                    # prefer another caller in this window
        n = self.nargs[fn]
        args = list(struct.unpack(f'<{n}I', mc.read(esp + 4, 4 * n))) if n else []
        ecx = uc.reg_read(UC_X86_REG_ECX)
        if fn in BALL_PLAYER_UNPORTED and mc.u32(mc.u32(ecx + 0x54) + 0x423f8):
            # The JS port (ball.js pointAt) covers only the branch without a
            # ball player; a case with one would fail by design.
            self.skipped[f'unported ball-player branch {fn:08x}'] += 1
            return
        if any(STACK <= v < STACK + STACK_SIZE for v in [ecx] + args):
            self.skipped[f'stack pointer argument {fn:08x}'] += 1
            return
        if self.epoch is None or self.epoch['snap'].brk != mc.brk or self._epoch_full():
            if len(self.epochs) >= a.max_epochs:
                self.skipped['epoch budget'] += 1
                return
            self._new_epoch()
        before = Snapshot(mc)
        self.pending = {'fn': fn, 'ecx': ecx, 'args': args, 'ret': ret, 'esp': esp,
                        'before': before, 'tick': self.tick()}
        mc.w32(esp, TRAMP)                           # come back through the trampoline
        self.quota[fn] += 1
        self.sampled[fn] += 1
        self.callers[fn].add(ret)

    def _called_from(self, ret, fn):
        """True if the instruction just before ret is a call that can reach fn:
        a direct call to fn, or an indirect call."""
        if not TEXT_LO + 8 <= ret < TEXT_HI:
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
                      'image_changes': page_diff(self.base_image, snap.image, IMAGE_LO)}
        self.epochs.append(self.epoch)

    def _return(self, uc, addr, size, _):
        p, self.pending = self.pending, None
        mc = self.mc
        eax = uc.reg_read(UC_X86_REG_EAX)
        after = Snapshot(mc)
        snap = self.epoch['snap']
        # The trampoline address sits where the return address was; the
        # case's starting memory must hold the real one, as the port never
        # reads it but the original's frame may be inside the heap? (no: the
        # stack is outside the replayed memory, so nothing to fix there).
        case = {
            'writes': snap.changes_to(p['before']),
            'calls': [{'fn': f"{p['fn']:08x}", 'ecx': p['ecx'], 'args': p['args'],
                       'ret': ret_value(self.kinds.get(p['fn']), eax)}],
            'changes': p['before'].changes_to(after),
            'tick': p['tick'], 'caller': f"{p['ret']:08x}",
        }
        self.epoch['cases'].append(case)
        uc.reg_write(UC_X86_REG_EIP, p['ret'])

    def open_window(self, w):
        self.window = w
        self.quota.clear()
        self.sampling = bool(self.ports) and w is not None

    def close_window(self):
        self.sampling = False
        self.window = None

    # output
    def write_fixtures(self, name):
        written = []
        for k, e in enumerate(self.epochs):
            if not e['cases']:
                continue
            snap = e['snap']
            group = f'm10-trace-{name}-{k:03d}'
            doc = {
                'format': 2, 'exe': '4.1.0', 'exe_sha256': '', 'group': group,
                'heap_base': HEAP, 'heap_size': len(snap.heap) + oracle_lib.HEAP_SLACK,
                'world': b64gz(snap.heap),
                'sizes': sorted([a, n] for a, n in snap.sizes.items()),
                'image_base': IMAGE_LO, 'image_file': oracle_lib.IMAGE_FILE,
                'image_changes': e['image_changes'],
                'cases': e['cases'],
            }
            path = os.path.join(FIX_DIR, group + '.json')
            tmp = f'{path}.{os.getpid()}.tmp'
            with open(tmp, 'w') as f:
                json.dump(doc, f, separators=(',', ':'))
            os.replace(tmp, path)
            written.append((group, len(e['cases'])))
        return written

    def function_of(self, pc):
        i = bisect.bisect_right(self.entries, pc) - 1
        if i < 0:
            return None
        e, n, name = self.funcs[i]
        return (e, n, name) if pc < e + max(n, 1) else None

    def report(self, out, seconds, extra):
        os.makedirs(out, exist_ok=True)
        cl, led = self.closure, self.ledger
        rows = []
        for a, r in sorted(cl.items()):
            st = led.get(a, {}).get('status', '') or r.get('status', '')
            rows.append((a, r['name'], int(r['bytes'] or 0), r['class'], st, self.calls[a], self.first_tick.get(a, ''),
                         getattr(self, 'start_calls', {}).get(a, 0)))
        with open(os.path.join(out, 'coverage.tsv'), 'w') as f:
            f.write('# Function coverage of one traced match (tools/match-oracle/trace_match.py).\n')
            f.write('# calls: whole run including MATCH::start; start_calls: during MATCH::start only.\n')
            f.write('address\tname\tbytes\tclass\tstatus\tcalls\tfirst_tick\tstart_calls\n')
            for a, name, n, c, st, calls, ft, sc in rows:
                f.write(f'{a:08x}\t{name}\t{n}\t{c}\t{st}\t{calls}\t{ft}\t{sc}\n')
        gaps = []
        if True:
            seen = {}
            for pc in self.blocks:
                fn = self.function_of(pc)
                if fn and fn[0] not in cl:
                    seen[fn[0]] = fn
            gaps = sorted(seen.values())
            with open(os.path.join(out, 'gaps.tsv'), 'w') as f:
                f.write('# Functions that ran but are not in closure.tsv (from executed block starts).\n')
                f.write('address\tname\tbytes\n')
                for e, n, name in gaps:
                    f.write(f'{e:08x}\t{name}\t{n}\n')
        eng = [r for r in rows if r[3] == 'engine']
        ran = [r for r in eng if r[5]]
        done = ('ported', 'fn-verified', 'subsystem-verified')
        lines = [
            f'source {extra}',
            f'run time {seconds:.0f} s',
            f'engine functions executed: {len(ran)} of {len(eng)}; bytes {sum(r[2] for r in ran)} of {sum(r[2] for r in eng)}',
            f'executed and ported: {sum(1 for r in ran if r[4] in done)}; executed, not ported: {sum(1 for r in ran if r[4] not in done)} '
            f'({sum(r[2] for r in ran if r[4] not in done)} bytes)',
            f'never executed engine functions: {len(eng) - len(ran)} ({sum(r[2] for r in eng if not r[5])} bytes)',
            f'closure gaps (ran, not in closure): {len(gaps)}',
        ]
        if self.a.capture:
            lines.append(f'sampled calls: {sum(len(e["cases"]) for e in self.epochs)} in {len(self.epochs)} epochs; '
                         f'skipped: {dict(self.skipped)}')
        with open(os.path.join(out, 'summary.txt'), 'w') as f:
            f.write('\n'.join(lines) + '\n')
        print('\n'.join(lines))


# -- world sources ---------------------------------------------------------------
def synthetic(args):
    mc = wp.ProbeMachine()
    w = wp.WorldWM(mc, random.Random(args.seed))
    return mc, w.match, True, f'synthetic seed {args.seed}'


def from_pkm(args):
    """A real archived match: replay_pkm.build_match(mc, path, exe) (stream
    M10-B) builds it and runs the original match start; it may return the
    MATCH or (machine, MATCH)."""
    rp = importlib.import_module('replay_pkm')
    if not hasattr(rp, 'build_match'):
        sys.exit('replay_pkm.build_match is not available yet')
    if args.exe != '4.1.0':
        sys.exit('only the 4.1.0 exe: closure and ports use its addresses')
    replay, match = rp.build_match(None, args.pkm, args.exe)
    mc = replay.mc
    return mc, match, False, f'pkm {os.path.basename(args.pkm)} ({args.exe})'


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
    done = ('ported', 'fn-verified', 'subsystem-verified')
    eng = [x for x in rows.values() if x['class'] == 'engine']
    ran = [x for x in eng if x['runs']]
    always = [x for x in eng if x['runs'] == runs]
    lines = [f'{runs} runs: {", ".join(names)}',
             f'engine functions executed in any run: {len(ran)} of {len(eng)} '
             f'({sum(int(x["bytes"]) for x in ran)} of {sum(int(x["bytes"]) for x in eng)} bytes); in every run: {len(always)}',
             f'executed, not ported: {sum(1 for x in ran if x["status"] not in done)} '
             f'({sum(int(x["bytes"]) for x in ran if x["status"] not in done)} bytes)',
             f'never executed: {len(eng) - len(ran)} ({sum(int(x["bytes"]) for x in eng if not x["runs"])} bytes)',
             '', f'executed, not ported, by calls (top {top}):']
    todo = [x for x in ran if x['status'] not in done]
    for x in sorted(todo, key=lambda x: -x['calls'])[:top]:
        lines.append(f'  {x["address"]} {x["name"] or "-":40.40} {x["bytes"]:>6} B  {x["calls"]:>10} calls  runs {x["runs"]}')
    lines += ['', f'executed, not ported, by size (top {top}):']
    for x in sorted(todo, key=lambda x: -int(x['bytes']))[:top]:
        lines.append(f'  {x["address"]} {x["name"] or "-":40.40} {x["bytes"]:>6} B  {x["calls"]:>10} calls  runs {x["runs"]}')
    lines += ['', 'closure gaps (runs):'] + [f'  {a} {n} {b} B  ({k})' for (a, n, b), k in sorted(gaps.items())]
    out = os.path.join(TRACE_DIR, 'merged')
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
    ap.add_argument('--source', choices=('synthetic', 'pkm'), default='synthetic')
    ap.add_argument('--seed', type=int, default=1)
    ap.add_argument('--pkm')
    ap.add_argument('--exe', default='4.1.0')
    ap.add_argument('--ticks', type=int, default=-1, help='stop at this tick (-1: full time)')
    ap.add_argument('--capture', action='store_true', help='write real-call fixtures')
    ap.add_argument('--windows', type=int, default=12, help='sampling windows over the match')
    ap.add_argument('--window-ticks', type=int, default=24)
    ap.add_argument('--rare', type=int, default=3,
                    help='outside the windows, also sample a port until it has this many samples')
    ap.add_argument('--per-window', type=int, default=2, help='samples per function per window')
    ap.add_argument('--epoch-cases', type=int, default=40)
    ap.add_argument('--epoch-ticks', type=int, default=8)
    ap.add_argument('--max-epochs', type=int, default=80)
    ap.add_argument('--run', help='output name (default from the source)')
    a = ap.parse_args()

    mc, m, needs_start, label = (synthetic if a.source == 'synthetic' else from_pkm)(a)
    run = a.run or (f'syn{a.seed}' if a.source == 'synthetic' else os.path.basename(a.pkm).split('.')[0])
    tr = Tracer(mc, m, a)
    t0 = time.time()
    if needs_start:
        tr.open_window('start')
        mc.call(0x008d7b40, [0, 0], ecx=m)        # MATCH::start: kick-off setup
        tr.close_window()
        tr.start_calls = collections.Counter(tr.calls)
    total = 96000 if a.ticks < 0 else a.ticks
    # Real matches run about 35,000 steps; spread the windows over that span.
    span = min(total, 35000)
    starts = [int(span * (k + 0.5) / a.windows) for k in range(a.windows)]
    marks = {s: (s, s + a.window_ticks) for s in starts}

    def loop_head(uc, addr, size, _):
        t = tr.tick()
        if t in marks:
            tr.open_window(marks[t])
        elif isinstance(tr.window, tuple) and t > tr.window[1]:
            tr.close_window()
    mc.uc.hook_add(UC_HOOK_CODE, loop_head, begin=wp.DRIVER_LOOP, end=wp.DRIVER_LOOP)
    status = 'ok'
    try:
        mc.call(0x008d88f0, [5, -1, -1, -1, a.ticks], ecx=m, limit=100_000_000_000)
    except OracleError as e:
        status = f'driver stopped: {e}'
    st = mc.u32(m + 0x90)
    extra = (f'{label}; {status}; tick {tr.tick()}, clock {mc.i32(m + 0xac)}; '
             f'score {mc.i8(st + 0x6c)}-{mc.i8(st + 0x72)}')
    out = os.path.join(TRACE_DIR, run)
    tr.report(out, time.time() - t0, extra)
    if a.capture:
        for g, n in tr.write_fixtures(run):
            print(f'{g}: {n} cases')
    return 0


if __name__ == '__main__':
    sys.exit(main())
