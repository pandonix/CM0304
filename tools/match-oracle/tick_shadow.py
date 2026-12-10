#!/usr/bin/env python3
"""Tick shadow of the match loop MATCH::simulate (008e3100) during a whole
real match (P3-T1): at every chosen tick the JS port plays that one tick
from the original's state and must leave memory exactly as the original
does.

The original replays the match as shadow.py does (shadow.Match: the
replay_pkm chain, MATCH::start(0, 1), then the driver, which is simulate
itself called once with mode 5 for the whole match). At the loop head
008e3142 of a chosen tick N the main machine is paused and a checker
(shadow.Checker: a second machine that copies each 4 KB page from the main
machine on first touch) calls simulate afresh on the same frame: entry
esp = loop esp + 0x3c (the driver's own frame), ecx = MATCH, the five
stack words of the driver's call with the stop tick a6 = N + 1, so the
call plays exactly tick N in mode 5, the driver's mode (mode 0 returns at
a period's end where mode 5 goes on). The pages it touched (as at the
loop head) and the bytes it wrote go to the JS worker
(tools/match-oracle/tick-run.js, which is src/io/shadow-run.js's worker
with the history padding of the whole match masked), which runs
simulate(MATCH, 5, -1, -1, -1, N + 1) on those pages and compares return
value, every byte written below the call's own frame and argument slots,
and the heap end.

Validation (Unicorn against Unicorn): at the next loop head N + 1 the
checker's result must equal the main machine's memory for every page the
checker wrote, the stack of the tick's callees included (only the frame's
saved registers, the two words the prologue stores, the return slot and
the arguments differ by construction), and the heap end must agree.
--full-every K also compares, every K-th checked tick, the whole of the
main machine's heap, globals, stand-in area and stack against the state at
N plus the checker's writes (a page the main run wrote that the checker
did not would show there).

Which ticks: every --every N-th tick, plus every tick within --around of
an event tick (a goal, a booking or substitution record, a change of the
period bits +0x6c8 & 0x180000fc, of the restart bits & 0xf800, a new restart kind +0x5ec4), plus the
first and last ticks. Event ticks come from a scan pass (the replay with
only the loop-head hook), cached in copy/p3sim2/scan-<save>-<id>.json.

  copy/venv-oracle/bin/python -I tools/match-oracle/tick_shadow.py --save 222 --id 1051 \\
      [--every 25] [--around 3] [--ticks T] [--from T0] [--to T1] [--no-js] [--full-every 50]
  node tools/match-oracle/tick-run.js --repro copy/p3sim2/tick/<save>/<id>/mismatch-008e3100-<n>.json

Output (exe-derived, stays in copy/): copy/p3sim2/tick/<save>/<id>/summary.json,
worker.log, mismatch dumps (first --dumps), validation failures.
"""
import argparse
import collections
import json
import os
import struct
import subprocess
import sys
import threading
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from unicorn import UC_HOOK_CODE, UcError        # noqa: E402
from unicorn import x86_const as X                # noqa: E402

import oracle_lib                                 # noqa: E402
import shadow                                     # noqa: E402
from machine import ROOT, HEAP, STACK, STACK_SIZE, SENTINEL, OracleError  # noqa: E402

PAGE = 0x1000
SIM = 0x008e3100
LOOP = 0x008e3142
FRAME = 0x3c                  # entry esp - loop-head esp (sub esp, 0x2c and four pushes)
ARGS_END = FRAME + 4 + 0x14   # return slot and five stack words
# Bytes of the frame that differ between the fresh call and the driver's
# own iteration, by construction (offsets from the loop-head esp): the
# saved registers, the tick and clock the prologue stores, the return slot
# and the arguments (a6 is the stop tick here, -1 in the driver).
FRAME_DIFFS = [(0x00, 0x10), (0x20, 0x28), (FRAME, ARGS_END)]
RETS = (0x008e311e, 0x008e3c8b, 0x008e86a4, 0x008e8792)   # simulate's ret 0x14 instructions
OUT = os.path.join(ROOT, 'copy', 'p3sim2')
CHECK_LIMIT = 2_000_000_000


# -- the scan: event ticks ----------------------------------------------------------
def scan_fields(mc, m):
    """A tick's signature at its loop head: tick, clock, state bits, restart
    team and kind, scores, the MATCH_STATS record count."""
    st = mc.u32(m + 0x90)
    h, a = mc.u32(m + 0x88), mc.u32(m + 0x8c)
    return [mc.i32(m + 0xb0), mc.i32(m + 0xac), mc.u32(m + 0x6c8), mc.u32(m + 0x5ec0), mc.i32(m + 0x5ec4),
            mc.u8(h + 0x4ac), mc.u8(a + 0x4ac), mc.u8(st + 0x59c) if st else 0]


def scan(save, mid, comp, ticks=-1):
    """[signature per loop head] of the whole match (cached)."""
    path = os.path.join(OUT, f'scan-{save}-{mid}.json')
    if os.path.exists(path):
        d = json.load(open(path))
        if d.get('ticks') == ticks and d.get('competition') == {str(k): v for k, v in comp.items()}:
            return d
    oracle_lib.set_target('4.1.5')
    mt = shadow.Match(save, mid, comp)
    rows = []

    def head(uc, addr, size, _):
        rows.append(scan_fields(mt.mc, mt.m))
    t0 = time.time()
    res = mt.play(loop_head=head, ticks=ticks)
    d = {'save': save, 'id': mid, 'ticks': ticks, 'competition': {str(k): v for k, v in comp.items()},
         'result': res, 'seconds': round(time.time() - t0),
         'fields': ['tick', 'clock', 'flags', 'restart_team', 'restart_kind', 'home', 'away', 'records'], 'rows': rows}
    os.makedirs(OUT, exist_ok=True)
    tmp = path + '.tmp'
    json.dump(d, open(tmp, 'w'), separators=(',', ':'))
    os.replace(tmp, path)
    return d


def events(d):
    """(tick, why) of the ticks in which something happens: the tick whose
    loop head precedes the change."""
    rows = d['rows']
    out = []
    for i in range(len(rows) - 1):
        a, b = rows[i], rows[i + 1]
        why = []
        if (a[5], a[6]) != (b[5], b[6]):
            why.append('goal')
        if b[7] != a[7]:
            why.append('record')
        if (a[2] ^ b[2]) & 0x180000fc:
            why.append(f'period {a[2]:#x}->{b[2]:#x}')
        elif (a[2] ^ b[2]) & 0xf800:
            why.append(f'restart bits {a[2] & 0xf800:#x}->{b[2] & 0xf800:#x}')
        if (a[2] ^ b[2]) & 0x1c0000:
            why.append('shoot-out')
        if a[4] != b[4]:
            why.append(f'restart {a[4]}->{b[4]}')
        if why:
            out.append((a[0], ','.join(why)))
    if rows:
        out.insert(0, (rows[0][0], 'first'))
        out.append((rows[-1][0], 'last'))
    return out


# -- the checker: one tick from the loop head --------------------------------------------
class TickChecker(shadow.Checker):
    def run_tick(self, entry, m):
        """simulate called afresh at entry (the driver's frame), the main
        machine paused at the loop head; ecx = MATCH, esp = entry. Returns
        (eax, edx, error)."""
        main, ck = self.main, self.mc
        mu, cu = main.uc, ck.uc
        self.touched = {}
        self.written = set()
        self.reallocs = {}
        self.import_names = []
        if self.ctx is None:
            self.ctx = mu.context_save()
        else:
            mu.context_update(self.ctx)
        cu.context_restore(self.ctx)
        cu.reg_write(X.UC_X86_REG_ESP, entry)
        cu.reg_write(X.UC_X86_REG_ECX, m)
        p = entry >> 12
        d = bytes(mu.mem_read(p << 12, PAGE))
        cu.mem_write(p << 12, d)
        self.touched[p] = d
        cu.mem_write(entry, struct.pack('<I', SENTINEL))
        self.written.add(p)
        ck.brk = main.brk
        ck.sizes = collections.ChainMap({}, main.sizes)
        ck.fault = None
        ck.cpu_dirty = False
        try:
            cu.emu_start(SIM, SENTINEL, count=CHECK_LIMIT)
        except UcError as e:
            return None, None, f'{ck.fault or e}'
        except Exception as e:                       # noqa: BLE001  (a Python hook raised)
            return None, None, f'hook error {type(e).__name__}: {e}'
        if ck.fault:
            return None, None, ck.fault
        if cu.reg_read(X.UC_X86_REG_EIP) != SENTINEL:
            return None, None, f'did not return within {CHECK_LIMIT} instructions'
        return cu.reg_read(X.UC_X86_REG_EAX), cu.reg_read(X.UC_X86_REG_EDX), None


def regions(mc):
    """The main machine's memory a tick can change: heap to its end, the
    globals, the stand-in area, the stack."""
    import replay_pkm
    out = [(HEAP, mc.brk - HEAP), (oracle_lib.IMAGE_LO, oracle_lib.IMAGE_HI - oracle_lib.IMAGE_LO),
           (replay_pkm.STANDIN, replay_pkm.STANDIN_SIZE), (STACK, STACK_SIZE)]
    return [(a, n) for a, n in out if n > 0]


class TickShadow:
    def __init__(self, mt, a, out_dir, chosen):
        self.mt, self.a = mt, a
        self.mc = mt.mc
        self.chosen = chosen                 # tick -> why
        self.ck = TickChecker(self.mc, getattr(mt.rp, 'db', None))
        self.mirror = {}
        self.pending = None
        self.stats = collections.Counter()
        self.unrunnable = collections.Counter()
        self.unrunnable_first = {}
        self.imports = collections.Counter()
        self.harness = []
        self.regions_touched = collections.Counter()
        self.max_pages = 0
        self.t_check = self.t_valid = 0.0
        self.last_tick = None
        self.check_id = 0
        self.out_dir = out_dir
        self.node = None
        self.results = []
        self.bytes_sent = 0
        if a.js:
            os.makedirs(out_dir, exist_ok=True)
            self.log = open(os.path.join(out_dir, 'worker.log'), 'w')
            env = dict(os.environ, CM_SIM_TICK='1')
            self.node = subprocess.Popen(['node', os.path.join(ROOT, 'tools', 'match-oracle', 'tick-run.js'), out_dir],
                                         stdin=subprocess.PIPE, stdout=subprocess.PIPE, cwd=os.path.join(ROOT, 'src'),
                                         env=env, bufsize=1 << 20)
            self.reader = threading.Thread(target=self._read, daemon=True)
            self.reader.start()
        # The tick that ends the driver's call is validated at its return,
        # before the replay's post-match step changes memory.
        for r in RETS:
            self.mc.uc.hook_add(UC_HOOK_CODE, self._ret, begin=r, end=r)

    def _ret(self, uc, addr, size, _):
        if self.pending is not None:
            t0 = time.time()
            self.validate(uc)
            self.t_valid += time.time() - t0

    # worker stream (shadow.Shadow's frames)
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
        self.node.stdin.write(b)

    def start_worker(self):
        if not self.node:
            return
        init = {'max_dumps': self.a.dumps}
        lib = shadow.Shadow.tactic_library(self)
        if lib:
            init['tactic_library'] = lib
        self._frame('I', json.dumps(init).encode())

    def end_worker(self):
        if not self.node:
            return
        self._frame('E', b'')
        self.node.stdin.flush()
        self.node.stdin.close()
        self.node.wait()
        self.reader.join()
        self.log.close()

    # the loop head
    def loop_head(self, uc, addr, size, _):
        mc, m = self.mc, self.mt.m
        t = mc.i32(m + 0xb0)
        if self.pending is not None:
            t0 = time.time()
            self.validate(uc)
            self.t_valid += time.time() - t0
        self.last_tick = t
        self.stats['loop heads'] += 1
        if t not in self.chosen and not (self.a.every and t % self.a.every == 0):
            return
        if self.a.from_tick is not None and t < self.a.from_tick:
            return
        if self.a.to_tick is not None and t > self.a.to_tick:
            return
        t0 = time.time()
        try:
            self.check(uc, t)
        finally:
            self.t_check += time.time() - t0

    def check(self, uc, t):
        mc, ck, m = self.mc, self.ck, self.mt.m
        esp = uc.reg_read(X.UC_X86_REG_ESP)
        entry = esp + FRAME
        a6_at = entry + 0x14
        saved = bytes(mc.uc.mem_read(a6_at, 4))
        args = [5, 0xffffffff, 0xffffffff, 0xffffffff, (t + 1) & 0xffffffff]
        if list(struct.unpack('<5I', mc.read(entry + 4, 20)))[:4] != args[:4]:
            self.stats['driver frame unexpected'] += 1
        brk = mc.brk
        mc.uc.mem_write(a6_at, struct.pack('<I', args[4]))
        try:
            eax, edx, err = ck.run_tick(entry, m)
        finally:
            mc.uc.mem_write(a6_at, saved)
        # The whole-memory reference is taken after the check: the event
        # list's stand-in handler serves the checker's lookups in the main
        # machine's stand-in area (a record made on first use is the one the
        # main run's own lookup returns), the only main memory a check changes.
        full = self.a.full_every and self.stats['checked'] % self.a.full_every == 0
        snap = [(a, bytes(mc.uc.mem_read(a, n))) for a, n in regions(mc)] if full and err is None else None
        if err is not None:
            reason = err.split(' at ')[0][:80]
            self.unrunnable[reason] += 1
            self.unrunnable_first.setdefault(reason, {'tick': t, 'error': err, 'imports': ck.import_names[:8]})
            return
        self.stats['checked'] += 1
        for nm in set(ck.import_names):
            self.imports[nm] += 1
        touched, written = ck.touched, ck.written
        for p in touched:
            self.regions_touched[self.region_of(p << 12)] += 1
        self.max_pages = max(self.max_pages, len(touched))
        cu = ck.mc.uc
        post = {p: bytes(cu.mem_read(p << 12, PAGE)) for p in written}
        self.pending = {'tick': t, 'esp': esp, 'entry': entry, 'eax': eax, 'post': post, 'brk_after': ck.mc.brk,
                        'snap': snap, 'touched': touched}
        if not self.node:
            return
        for p, pre in touched.items():
            have = self.mirror.get(p)
            if have is None:
                self._frame('P', struct.pack('<I', p) + pre)
            elif have != pre:
                runs = shadow.chunk_runs(have, pre)
                self._frame('D', struct.pack('<I', p) + b''.join(struct.pack('<HH', o, len(b)) + b for o, b in runs))
            self.mirror[p] = pre
        body = []
        for p in sorted(written):
            for o, b in shadow.chunk_runs(touched.get(p) or bytes(PAGE), post[p]):
                body.append(struct.pack('<II', (p << 12) + o, len(b)) + b)
            self.mirror[p] = post[p]
        self.check_id += 1
        h = {'id': self.check_id, 'fn': f'{SIM:08x}', 'name': 'simulate (one tick)', 'ecx': m, 'args': args,
             'kind': 'i32', 'match': m, 'eax': eax, 'brk': brk, 'brk_after': ck.mc.brk,
             'sizes': [[x, y] for x, y in ck.reallocs.items()], 'pages': sorted(touched),
             'excl': [STACK, entry + 4 + 0x14], 'tick': t, 'clock': mc.i32(m + 0xac), 'phase': 'match',
             'call': t, 'caller': 'loop head', 'why': self.chosen.get(t, 'every')}
        hb = json.dumps(h, separators=(',', ':')).encode()
        self._frame('C', struct.pack('<I', len(hb)) + hb + b''.join(body))

    @staticmethod
    def region_of(a):
        import replay_pkm
        if HEAP <= a < HEAP + 0x04000000:
            return 'heap'
        if oracle_lib.IMAGE_LO <= a < oracle_lib.IMAGE_HI:
            return 'globals'
        if replay_pkm.STANDIN <= a < replay_pkm.STANDIN + replay_pkm.STANDIN_SIZE:
            return 'stand-ins'
        if STACK <= a < STACK + STACK_SIZE:
            return 'stack'
        return f'other {a >> 20:#x}xxxxx'

    def validate(self, uc):
        """The checker's tick against the main machine now (the next loop
        head, or the driver's return)."""
        p, self.pending = self.pending, None
        mc = self.mc
        esp = p['esp']
        skip = [(esp + lo, esp + hi) for lo, hi in FRAME_DIFFS]
        bad = []
        if mc.brk != p['brk_after']:
            bad.append(f'heap end main {mc.brk:#x} checker {p["brk_after"]:#x}')
        for pg, b in p['post'].items():
            got = bytes(mc.uc.mem_read(pg << 12, PAGE))
            if got == b:
                continue
            diffs = [k for k in range(PAGE) if got[k] != b[k] and
                     not any(lo <= (pg << 12) + k < hi for lo, hi in skip)]
            if diffs:
                bad.append(f'page {pg << 12:#x}: {len(diffs)} bytes, first at {(pg << 12) + diffs[0]:#x} '
                           f'main {got[diffs[0]]:#x} checker {b[diffs[0]]:#x}')
        if p['snap'] is not None:
            self.stats['full validations'] += 1
            for a, before in p['snap']:
                now = bytes(mc.uc.mem_read(a, len(before)))
                if now == before:
                    continue
                for o in range(0, len(before), PAGE):
                    pg = (a + o) >> 12
                    if now[o:o + PAGE] == before[o:o + PAGE] or pg in p['post']:
                        continue
                    diffs = [k for k in range(PAGE) if now[o + k] != before[o + k] and
                             not any(lo <= a + o + k < hi for lo, hi in skip)]
                    if diffs:
                        bad.append(f'page {pg << 12:#x} written by the main run only: {len(diffs)} bytes, '
                                   f'first at {(pg << 12) + diffs[0]:#x}')
        self.stats['validated'] += 1
        if bad:
            self.stats['harness errors'] += 1
            if len(self.harness) < 20:
                self.harness.append({'tick': p['tick'], 'diff': bad[:4]})


def choose(d, a):
    """tick -> why: the event ticks and their neighbours."""
    out = {}
    for t, why in events(d):
        for k in range(t - a.around, t + a.around + 1):
            out.setdefault(k, why if k == t else f'near {t}')
    return out


def run(a):
    oracle_lib.set_target('4.1.5')
    comp = shadow.DEFAULT_COMPETITION.get(a.save, {}) if a.competition_value is None else \
        {int(k): int(v) for k, v in (x.split('=') for x in a.competition_value)}
    d = scan(a.save, a.id, comp, a.ticks)
    chosen = choose(d, a) if a.around >= 0 else {}
    out = os.path.join(OUT, 'tick', a.save, str(a.id))
    os.makedirs(out, exist_ok=True)
    for f in os.listdir(out):
        if f.startswith('mismatch-'):
            os.remove(os.path.join(out, f))
    mt = shadow.Match(a.save, a.id, comp)
    ts = TickShadow(mt, a, out, chosen)
    ts.start_worker()
    t0 = time.time()
    res = mt.play(loop_head=ts.loop_head, ticks=a.ticks)
    if ts.pending is not None:
        ts.validate(mt.mc.uc)
    ts.end_worker()
    secs = time.time() - t0
    ticks = [r for r in ts.results if r.get('type') == 'tick']
    by = collections.Counter(r['result'] for r in ticks)
    first_bad = next((r for r in ts.results if r.get('type') == 'mismatch'), None)
    uncov = collections.Counter(r.get('detail', '') for r in ticks if r['result'] == 'uncovered')
    summary = next((r for r in ts.results if r.get('type') == 'summary'), {})
    doc = {
        'save': a.save, 'id': a.id, 'replay': res, 'scan_result_same': res == d['result'],
        'loop_heads': ts.stats['loop heads'], 'chosen_event_ticks': len(chosen), 'every': a.every,
        'checked': ts.stats['checked'], 'unrunnable': dict(ts.unrunnable), 'unrunnable_first': ts.unrunnable_first,
        'validated': ts.stats['validated'], 'full_validations': ts.stats['full validations'],
        'harness_errors': ts.stats['harness errors'], 'harness_first': ts.harness,
        'driver_frame_unexpected': ts.stats['driver frame unexpected'],
        'js': {'ok': by.get('ok', 0), 'mismatch': by.get('mismatch', 0), 'not_ported': by.get('uncovered', 0),
               'not_ported_kinds': dict(uncov.most_common(10)), 'worker': {k: summary.get(k) for k in ('checks', 'ok', 'mismatches', 'uncovered')},
               'first_ok_ticks': [r['tick'] for r in ticks if r['result'] == 'ok'][:10]} if a.js else None,
        'first_mismatch': first_bad,
        'imports': dict(ts.imports), 'regions_touched': dict(ts.regions_touched), 'max_pages': ts.max_pages,
        'seconds': {'total': round(secs), 'checker': round(ts.t_check), 'validation': round(ts.t_valid)},
        'mb_streamed': round(ts.bytes_sent / 2**20, 1),
    }
    tmp = os.path.join(out, 'summary.json.tmp')
    json.dump(doc, open(tmp, 'w'), indent=1)
    os.replace(tmp, os.path.join(out, 'summary.json'))
    return doc


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--save', default='222')
    ap.add_argument('--id', type=int, default=1051)
    ap.add_argument('--competition-value', action='append', default=None, metavar='INDEX=VALUE')
    ap.add_argument('--every', type=int, default=25, help='check every N-th tick (0: none besides events)')
    ap.add_argument('--around', type=int, default=3, help='ticks checked on each side of an event tick (-1: no events)')
    ap.add_argument('--ticks', type=int, default=-1, help='stop the match at this tick (the driver\'s a6)')
    ap.add_argument('--from', dest='from_tick', type=int, default=None)
    ap.add_argument('--to', dest='to_tick', type=int, default=None)
    ap.add_argument('--no-js', dest='js', action='store_false', help='validation of the harness only')
    ap.add_argument('--full-every', type=int, default=0, help='whole-memory validation every K-th checked tick')
    ap.add_argument('--dumps', type=int, default=3)
    ap.add_argument('--scan-only', action='store_true')
    a = ap.parse_args()
    if a.scan_only:
        oracle_lib.set_target('4.1.5')
        comp = shadow.DEFAULT_COMPETITION.get(a.save, {}) if a.competition_value is None else \
            {int(k): int(v) for k, v in (x.split('=') for x in a.competition_value)}
        d = scan(a.save, a.id, comp, a.ticks)
        ev = events(d)
        print(f"{a.save}/{a.id}: {len(d['rows'])} loop heads, {len(ev)} event ticks, {d['seconds']} s, result {d['result']}")
        for t, why in ev[:400]:
            print(t, why)
        return 0
    doc = run(a)
    js = doc['js']
    print(f"{a.save}/{a.id}: {doc['loop_heads']} loop heads, checked {doc['checked']} ticks "
          f"({doc['chosen_event_ticks']} event-chosen, every {a.every}), unrunnable {sum(doc['unrunnable'].values())}; "
          f"validated {doc['validated']} ({doc['full_validations']} whole-memory), harness errors {doc['harness_errors']}"
          + (f"; JS ok {js['ok']}, mismatch {js['mismatch']}, not ported {js['not_ported']}" if js else '')
          + f"; {doc['seconds']['total']} s")
    if doc['first_mismatch']:
        print('first mismatch:', json.dumps(doc['first_mismatch'])[:600])
    if doc['harness_first']:
        print('harness:', json.dumps(doc['harness_first'][:3])[:600])
    if doc['unrunnable']:
        print('unrunnable:', json.dumps(doc['unrunnable_first'])[:600])
    return 0 if not doc['harness_errors'] and not (js and js['mismatch']) else 1


if __name__ == '__main__':
    sys.exit(main())
