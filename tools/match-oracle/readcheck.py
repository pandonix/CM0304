#!/usr/bin/env python3
"""Byte-level read check, part 1: replay fixture cases in the original and
record which bytes it reads.

Fixture worlds hold every page, so the oracle tests cannot see a port that
reads a field the original never touches; the shadow run then fails on an
"untracked read". This replays each sampled case of the chosen fixture
files in the original (Unicorn, a mem-read hook outside the stack), checks
the case still reproduces (return values and memory changes, compared as
final bytes, history padding left out as the shadow does), and writes
the bytes read per case. tools/match-oracle/readcheck.js then replays the
same cases on the port and reports every byte the port reads that the
original neither read nor wrote.

    copy/venv-oracle/bin/python -I tools/match-oracle/readcheck.py OUT_DIR PREFIX... [--per-file 300] [--seed 1]
    node tools/match-oracle/readcheck.js OUT_DIR

PREFIX matches fixture names in copy/fixtures/match (a trailing '*' is
implied). Cases whose world needs Python hooks of its generator (some
stand-in worlds) do not reproduce on a plain machine; they are counted as
"not reproduced" and skipped, not checked. Output (scratch, exe-derived:
keep it under copy/ or a scratch dir): one OUT_DIR/<fixture>.reads.json per
fixture file.
"""
import argparse
import base64
import glob
import gzip
import json
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from machine import HEAP, HEAP_SIZE, STACK, STACK_SIZE, OracleError, s32  # noqa: E402
import oracle_lib  # noqa: E402
from trace_match import page_diff  # noqa: E402
import check_samples as CS  # noqa: E402  (sets the 4.1.5 target)
from unicorn import UC_HOOK_MEM_READ, UC_HOOK_MEM_WRITE  # noqa: E402

FIX = os.path.join(CS.ROOT, 'copy', 'fixtures', 'match')
PAGE = 0x1000

# History record padding, left out of the comparison as src/io/shadow-run.js
# does (PADDED_FNS / SQUAD_PADDED_FNS there; keep the two in step): the path
# code copies stack leftovers into bytes +9..+0xb and +0x12..+0x13 of each
# 0x1c-byte record of a person's history (+0x14, 0x10680 bytes), which the
# fixtures drop (groups_p2l.mask_padding) and nothing reads.
LEAVE_FNS = {0x0090c0f0, 0x0090f7e0}
PADDED_FNS = {0x009498b0, 0x00972850, 0x00972ad0, 0x008c6ef0, 0x00972f70, 0x008f5b80, 0x008c8340, 0x0090c0f0, 0x0090f7e0, 0x00911440, 0x0093e8a0}
SQUAD_PADDED_FNS = {0x00961ea0, 0x0095dff0}
# send_chaser (008cff50) runs on the MATCH: both teams' squads (MATCH +0x88 / +0x8c).
MATCH_PADDED_FNS = {0x008cff50}
# walk_off (0095dc60) runs on a MATCH_TEAM and moves every member of its own
# list +0x4cc (count byte +0x528).
OWN_SQUAD_PADDED_FNS = {0x0095dc60}
# treat_injured (008da2f0) runs on the MATCH: the doctors (+0x80/+0x84), each
# team's physio (+0x448) and own list (+0x4cc, count byte +0x528).
TREAT_PADDED_FNS = {0x008da2f0}
# team reselect (0096c760) and the tactical change (009712b0) run on a
# MATCH_MANAGER: both squads plus the bench (+0x44c, count byte +0x564).
MGR_SQUAD_PADDED_FNS = {0x0096c760, 0x009712b0}
# apply_referee_decision (008d9950) runs on the MATCH: both squads and benches.
MATCH_BENCH_PADDED_FNS = {0x008d9950, 0x008db2a0}
# play_changes (008e2840), one change record (008df600) on the MATCH, gather
# (0095d900) on a MATCH_TEAM (MATCH at +0x62c): both teams' own lists and the
# officials (MATCH +0x70/+0x74/+0x78).
MATCH_FULL_PADDED_FNS = {0x008e2840, 0x008df600, 0x0095d900, 0x00962920}
# Extra time and the shoot-out (P3-SIM) on the MATCH, and the penalty-taker
# line-up (009643f0) on a MATCH_TEAM (MATCH at +0x62c): every person the
# match moves, as groups_p3m7.padded_persons lists them: per team the own
# list (+0x4cc, count byte +0x528), the squad (+0x534, count +0x568), the
# bench (+0x44c, count byte +0x564) and the physio (+0x448), then MATCH
# +0x70/+0x74/+0x78/+0x80/+0x84.
# Also the decision queues, physio arrival, half time and the match loop
# (shadow-run.js additionally scans touched pages for these; here the whole
# machine is readable, so the team lists always resolve).
MATCH_ALL_PADDED_FNS = {0x008d2690, 0x008dbc20, 0x008dc170, 0x008dc7f0, 0x009643f0,
                        0x008d9bf0, 0x008d9ff0, 0x008e23c0, 0x008daf30, 0x008e3100}
# The player's action: its fixtures mask the padding of every player and
# official (the action moves the fouler, the puller and others too).
ALL_PADDED_FNS = {0x0093e8a0}
PAD_OFFSETS = {9, 10, 11, 0x12, 0x13}
HIST_BYTES = 0x10680
# The nudge probe of groups_p3c4 (P3-C7): a call of 00921510 with the
# arguments (PROBE_NUDGE, dump, x0, y0, x1, y1, out) runs 008d0750 on the
# last five and puts its full eax at dump (the generator's hook does the
# same).
NUDGE_PROBE = (0x00921510, 0x50334336, 0x008d0750)


# The resume probes of groups_p3f3 (P3-F4): a call of 00912020 with (out,
# flag, PROBE, dump) and RESUME in the dump enters at a label with the
# dump's frame; the generator's hooks do it, put on the bare machine here.
PASS_PROBE = (0x00912020, 0x50334632, 0xfffffffe)


def call_case(mc, call, **kw):
    fn, args = int(call['fn'], 16), call['args']
    if (fn == PASS_PROBE[0] and len(args) == 4 and args[2] == PASS_PROBE[1]
            and mc.u32(args[3]) == PASS_PROBE[2]):
        import groups_p3f3
        groups_p3f3.plain_hooks(mc)
    if fn == NUDGE_PROBE[0] and len(args) == 7 and args[0] == NUDGE_PROBE[1]:
        eax, x = mc.call(NUDGE_PROBE[2], args[2:], ecx=call['ecx'], **kw)
        mc.write(args[1], (eax & 0xffffffff).to_bytes(4, 'little'))
        return eax, x
    return mc.call(fn, args, ecx=call['ecx'], **kw)


def padding(mc, call):
    """The history padding predicate for a case's first call (read before it runs)."""
    fn, ecx = int(call['fn'], 16), call['ecx'] & 0xffffffff
    if fn in ALL_PADDED_FNS:
        # the p3a fixtures mask the padding of every person the action may
        # move (groups_p3a.officials): both squads and the officials
        persons = [ecx]
        for t in (mc.u32(ecx + 0x6c), mc.u32(ecx + 0x70)):
            n = mc.u32(t + 0x568) if t else 0
            if t and n <= 64:
                persons += [q for q in (mc.u32(t + 0x534 + 4 * i) for i in range(n)) if q]
        g = mc.u32(ecx + 0x68)
        for o in (0x70, 0x74, 0x78, 0x7c):
            q = mc.u32(g + o) if g else 0
            if q:
                persons.append(q)
    elif fn in PADDED_FNS:
        persons = [ecx]
        # leave_pitch / book: a new restart taker from the team's own list
        if fn in LEAVE_FNS:
            mt = mc.u32(ecx + 0x68)
            if mt and mc.u32(mt + 0x42424) == ecx:
                t = mc.u32(ecx + 0x6c)
                if t:
                    persons += [q for q in (mc.u32(t + 0x4cc + 4 * i) for i in range(mc.u8(t + 0x528))) if q]
    elif fn in SQUAD_PADDED_FNS:
        def squad(team):
            n = mc.u32(team + 0x568)
            return [] if n > 64 else [q for q in (mc.u32(team + 0x534 + 4 * i) for i in range(n)) if q]
        persons = squad(ecx)
        opp = mc.u32(persons[0] + 0x70) if persons else 0
        if opp:
            persons += squad(opp)
    elif fn in OWN_SQUAD_PADDED_FNS:
        n = mc.u8(ecx + 0x528)
        persons = [q for q in (mc.u32(ecx + 0x4cc + 4 * i) for i in range(n)) if q]
    elif fn in MATCH_BENCH_PADDED_FNS:
        persons = []
        for t in (mc.u32(ecx + 0x88), mc.u32(ecx + 0x8c)):
            if not t:
                continue
            n = mc.u32(t + 0x568)
            if n <= 64:
                persons += [q for q in (mc.u32(t + 0x534 + 4 * i) for i in range(n)) if q]
            if fn == 0x008db2a0:  # full time also walks off the team's own list
                persons += [q for q in (mc.u32(t + 0x4cc + 4 * k) for k in range(mc.u8(t + 0x528))) if q and q not in persons]
            b = mc.u8(t + 0x564)
            for i in range(b if b < 0x80 else 0):
                q = mc.u32(t + 0x44c + 4 * i)
                if q and q not in persons:
                    persons.append(q)
    elif fn in MATCH_ALL_PADDED_FNS:
        mt = mc.u32(ecx + 0x62c) if fn == 0x009643f0 else ecx
        persons = []
        if mt:
            for t in (mc.u32(mt + 0x88), mc.u32(mt + 0x8c)):
                if not t:
                    continue
                for base, n in ((0x4cc, mc.u8(t + 0x528)), (0x534, min(mc.u32(t + 0x568), 64)), (0x44c, mc.u8(t + 0x564))):
                    if n >= 0x80:
                        continue
                    persons += [mc.u32(t + base + 4 * j) for j in range(n)]
                persons.append(mc.u32(t + 0x448))
            persons += [mc.u32(mt + o) for o in (0x70, 0x74, 0x78, 0x80, 0x84)]
            persons = [q for i, q in enumerate(persons) if q and q not in persons[:i]]
    elif fn in MATCH_FULL_PADDED_FNS:
        mt = mc.u32(ecx + 0x62c) if fn in (0x0095d900, 0x00962920) else ecx
        persons = []
        if mt:
            for t in (mc.u32(mt + 0x88), mc.u32(mt + 0x8c)):
                if t:
                    n = mc.u8(t + 0x528)
                    persons += [q for q in (mc.u32(t + 0x4cc + 4 * i) for i in range(n)) if q]
            persons += [q for q in (mc.u32(mt + o) for o in (0x70, 0x74, 0x78)) if q]
    elif fn in MGR_SQUAD_PADDED_FNS:
        persons = []
        for t in (mc.u32(ecx + 0x6c), mc.u32(ecx + 0x70)):
            if not t:
                continue
            n = mc.u32(t + 0x568)
            if n <= 64:
                persons += [q for q in (mc.u32(t + 0x534 + 4 * i) for i in range(n)) if q]
            b = mc.u8(t + 0x564)
            for i in range(b if b < 0x80 else 0):
                q = mc.u32(t + 0x44c + 4 * i)
                if q and q not in persons:
                    persons.append(q)
    elif fn in TREAT_PADDED_FNS:
        persons = [q for q in (mc.u32(ecx + 0x80), mc.u32(ecx + 0x84)) if q]
        for t in (mc.u32(ecx + 0x88), mc.u32(ecx + 0x8c)):
            if not t:
                continue
            n = mc.u8(t + 0x528)
            persons += [q for q in (mc.u32(t + 0x4cc + 4 * i) for i in range(n)) if q]
            q = mc.u32(t + 0x448)
            if q:
                persons.append(q)
    elif fn in MATCH_PADDED_FNS:
        persons = []
        for t in (mc.u32(ecx + 0x88), mc.u32(ecx + 0x8c)):
            n = mc.u32(t + 0x568) if t else 0
            if t and n <= 64:
                persons += [q for q in (mc.u32(t + 0x534 + 4 * i) for i in range(n)) if q]
    else:
        return None
    hists = [h for h in (mc.u32(q + 0x14) for q in persons) if h]
    return lambda a: any(0 <= a - h < HIST_BYTES and (a - h) % 0x1c in PAD_OFFSETS for h in hists)


def without(runs, drop):
    """runs ([addr, hex]) without the bytes drop(addr) marks."""
    out = []
    for a, hx in runs:
        cur = None
        for k, v in enumerate(bytes.fromhex(hx)):
            if drop(a + k):
                cur = None
                continue
            if cur is None:
                cur = [a + k, bytearray()]
                out.append(cur)
            cur[1].append(v)
    return [[x, bytes(b).hex()] for x, b in out]
SAMPLES = os.path.join(CS.ROOT, 'copy', 'fixtures')


def load_world(path):
    doc = json.load(open(path))
    if 'world_ref' in doc:
        w = json.load(open(os.path.join(SAMPLES, doc['world_ref'])))
        ref = doc['world_ref']
    else:
        w = {k: v for k, v in doc.items() if k != 'cases'}
        ref = os.path.basename(path)
    w['heap'] = gzip.decompress(base64.b64decode(w['world']))
    return doc, w, ref


def ret_ok(eax, ret):
    if ret is None or not isinstance(ret, int):
        return True
    e = eax & 0xffffffff
    return ret in (s32(e), e, e & 0xff, e & 0xffff, s32((e & 0xff) << 24) >> 24, s32((e & 0xffff) << 16) >> 16)


class Reader(CS.Checker):
    """check_samples.Checker with every call of the case run (not only the
    first) and the reads recorded."""

    def __init__(self):
        super().__init__()
        self.hooked = set()
        self.on = False
        self.reads = set()
        # Writes at or past the heap end (P3-FX2). The fixture generators
        # record a case's changes from the pages it wrote, wherever in the
        # heap mapping they are, so a write past the break (an object the
        # fuzzed state points at beyond the world's heap) is among the
        # changes; the comparison must see it too. `fence` is the case's
        # heap end at entry, `wpages` the heap pages written past it, and
        # `stray` (per machine) the pages written past it by earlier cases,
        # zeroed before the next case so every case starts from the
        # generator's memory: the world, then zeros.
        self.fence = HEAP
        self.wpages = set()
        self.stray = {}

    def hook(self, mc):
        if id(mc) in self.hooked:
            return

        def h(uc, acc, addr, size, val, _):
            if self.on and not (STACK <= addr < STACK + STACK_SIZE):
                self.reads.update(range(addr, addr + size))
        mc.uc.hook_add(UC_HOOK_MEM_READ, h)

        def hw(uc, acc, addr, size, val, _):
            if self.on and addr + size > self.fence and HEAP <= addr < HEAP + HEAP_SIZE:
                self.wpages.add(addr >> 12)
                self.wpages.add((addr + size - 1) >> 12)
        mc.uc.hook_add(UC_HOOK_MEM_WRITE, hw, begin=HEAP, end=HEAP + HEAP_SIZE - 1)
        # the machine's Python stand-ins (realloc's copy, memmove) write with
        # mc.write, which the hook does not see
        plain = mc.write

        def write(addr, data):
            plain(addr, data)
            n = len(data)
            if self.on and n and addr + n > self.fence and HEAP <= addr < HEAP + HEAP_SIZE:
                self.wpages.update(range(addr >> 12, ((addr + n - 1) >> 12) + 1))
        mc.write = write
        # Unicorn instruments only blocks translated after a hook is added:
        # a replay machine (sample worlds) has already run the STRING and
        # CRT code while it was built, so its cached blocks must go.
        mc.uc.ctl_flush_tb()
        self.hooked.add(id(mc))

    def run_case(self, w, case, ref):
        mc = self.machine(w, ref)
        self.hook(mc)
        mc.reset_data()
        if 'standin' in w:
            at, data, state = w['standin']
            mc.write(at, gzip.decompress(base64.b64decode(data)))
            CS.restore_standins(mc.standin_db, state)
        lo = w['image_base']
        img = bytearray(CS.image(w['image_file']))
        for a, hx in w['image_changes']:
            b = bytes.fromhex(hx)
            img[a - lo:a - lo + len(b)] = b
        mc.write(lo, bytes(img))
        for p in sorted(self.stray.pop(id(mc), ())):
            mc.write(p << 12, bytes(PAGE))
        heap = w['heap']
        mc.write(HEAP, heap)
        top = getattr(mc, 'high_water', mc.brk)
        if top > HEAP + len(heap):
            mc.write(HEAP + len(heap), bytes(top - HEAP - len(heap)))
        mc.brk = case.get('brk', HEAP + len(heap))
        mc.sizes = {a: n for a, n in w['sizes']}
        mc.sizes.update({a: n for a, n in case.get('sizes', [])})
        mc.write(STACK, bytes(STACK_SIZE))
        # heap and world bytes below `fence` are compared as read; past it
        # memory is zeros (see __init__) plus the case's own writes
        fence = max(mc.brk, HEAP + len(heap))
        stack_runs = []
        past = {}                 # the case's own bytes at or past the heap end
        for a, hx in case['writes']:
            b = bytes.fromhex(hx)
            mc.write(a, b)
            if STACK <= a < STACK + STACK_SIZE:
                stack_runs.append((a, len(b)))
            for k, v in enumerate(b):
                if fence <= a + k < HEAP + HEAP_SIZE:
                    past[a + k] = v
        before_heap = mc.read(HEAP, fence - HEAP)
        before_img = mc.read(lo, len(img))
        before_stack = [(a, mc.read(a, n)) for a, n in stack_runs]
        sp, align = (min(a for a, _ in stack_runs) - 0x10 if stack_runs else None), True
        if 'esp' in case:
            for a, hx in case.get('stack_below') or []:
                mc.write(a, bytes.fromhex(hx))
            sp, align = case['esp'] + 4 + 4 * len(case['calls'][0]['args']), False
        r = case.get('regs', {})
        pad = padding(mc, case['calls'][0])
        mc.high_water = max(mc.brk, case.get('brk', 0))
        self.reads = set()
        self.fence, self.wpages = fence, set()
        self.on = True
        try:
            for i, call in enumerate(case['calls']):
                first = i == 0
                eax, _ = call_case(mc, call,
                                   edx=r.get('edx', 0) if first else 0, limit=2_000_000_000,
                                 sp=sp if first else None, align=align if first else True,
                                 regs=case.get('regs') if first else None)
                if not ret_ok(eax, call['ret']):
                    return f'call {i} returned {s32(eax)}, recorded {call["ret"]}', None
        finally:
            self.on = False
            self.stray.setdefault(id(mc), set()).update(self.wpages)
        mc.high_water = max(mc.high_water, mc.brk)
        got = (page_diff(before_heap, mc.read(HEAP, fence - HEAP), HEAP)
               + page_diff(before_img, mc.read(lo, len(img)), lo))
        # Past the entry heap end: the blocks the case allocated and every
        # page it wrote beyond them, against zeros plus the case's own bytes.
        tail = set(self.wpages) | set(range(fence >> 12, ((max(mc.brk, fence) + PAGE - 1) >> 12)))
        for p in sorted(tail):
            a0, a1 = max(p << 12, fence), min((p + 1) << 12, HEAP + HEAP_SIZE)
            if a0 >= a1:
                continue
            was = bytes(past.get(a, 0) for a in range(a0, a1)) if past else bytes(a1 - a0)
            got += oracle_lib.diff(was, mc.read(a0, a1 - a0), a0)
        for a, b in before_stack:
            got += oracle_lib.diff(b, mc.read(a, len(b)), a)
        def before(a):
            if HEAP <= a < HEAP + len(before_heap):
                return before_heap[a - HEAP]
            if fence <= a < HEAP + HEAP_SIZE:
                return past.get(a, 0)
            if lo <= a < lo + len(before_img):
                return before_img[a - lo]
            for s0, b in before_stack:
                if s0 <= a < s0 + len(b):
                    return b[a - s0]
            return None

        def norm(runs):
            # Bytes that end as they started are no change: diff runs go on
            # over short equal gaps, and a recorded change can name the
            # value the byte already holds (the generator's machine held an
            # earlier case's value there). The JS tests and the shadow
            # compare final bytes.
            vals = {a + k: v for a, hx in runs for k, v in enumerate(bytes.fromhex(hx))}
            same = lambda a: (pad is not None and pad(a)) or before(a) == vals[a]
            return sorted(oracle_lib.merge(sorted(without(runs, same))))
        want = case['changes']
        if norm(got) != norm(want):
            if os.environ.get('RC_DEBUG'):
                gb = {a + k: v for a, hx in norm(got) for k, v in enumerate(bytes.fromhex(hx))}
                wb = {a + k: v for a, hx in norm(want) for k, v in enumerate(bytes.fromhex(hx))}
                d = sorted(a for a in set(gb) | set(wb) if gb.get(a) != wb.get(a))
                print('DEBUG', [(hex(a), gb.get(a), wb.get(a), before(a)) for a in d[:6]])
            return 'memory changes differ', None
        runs = []
        for a in sorted(self.reads):
            if runs and runs[-1][0] + runs[-1][1] == a:
                runs[-1][1] += 1
            else:
                runs.append([a, 1])
        return None, runs


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('out')
    ap.add_argument('prefix', nargs='+')
    ap.add_argument('--per-file', type=int, default=300)
    ap.add_argument('--seed', type=int, default=1)
    ap.add_argument('--skip-done', action='store_true')
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    files = sorted({f for p in a.prefix for f in glob.glob(os.path.join(FIX, p.rstrip('*') + '*.json'))})
    rd = Reader()
    for f in files:
        name = os.path.basename(f)[:-5]
        out = os.path.join(a.out, name + '.reads.json')
        if a.skip_done and os.path.exists(out):
            continue
        try:
            doc, w, ref = load_world(f)
        except Exception as e:            # noqa: BLE001
            print(f'{name}: cannot load ({e})', flush=True)
            continue
        idx = list(range(len(doc['cases'])))
        if len(idx) > a.per_file:
            idx = sorted(random.Random(f'{a.seed}:{name}').sample(idx, a.per_file))
        recs, bad, why = [], 0, {}
        for i in idx:
            try:
                err, runs = rd.run_case(w, doc['cases'][i], ref)
            except (OracleError, Exception) as e:    # noqa: BLE001
                err, runs = str(e)[:80], None
                if os.environ.get('RC_DEBUG'):
                    print('DEBUG', i, err)
            if err:
                bad += 1
                k = err.split(':')[0][:50]
                why[k] = why.get(k, 0) + 1
                continue
            recs.append({'case': i, 'reads': runs})
        json.dump({'fixture': name, 'cases': recs, 'not_reproduced': bad, 'why': why}, open(out, 'w'))
        print(f'{name}: {len(recs)} recorded, {bad} not reproduced {why if why else ""}', flush=True)


if __name__ == '__main__':
    main()
