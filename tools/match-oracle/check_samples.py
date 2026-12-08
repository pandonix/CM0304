#!/usr/bin/env python3
"""Replay archived call samples (trace_match.py --samples) in the original
and check they reproduce: same return value (eax) and exactly the same
memory changes. A sample that reproduces is a ready fixture for the batch
that ports its function; one that does not shows what the archive misses
(for example a read of the replay's database stand-ins, which live outside
the recorded heap and globals).

  copy/venv-oracle/bin/python -I tools/match-oracle/check_samples.py [--batch 4a] [--per-file 2] [--max-files N]

Writes copy/fixtures/match-samples/check.json (per function: reproduced /
failed with the first reason) and prints a summary.
"""
import argparse
import base64
import collections
import glob
import gzip
import json
import os
import random
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from machine import HEAP, STACK, STACK_SIZE, OracleError, s32  # noqa: E402
import oracle_lib  # noqa: E402
from trace_match import SAMPLE_DIR, page_diff  # noqa: E402

oracle_lib.set_target('4.1.5')
import machine_415  # noqa: E402

_images = {}
_worlds = {}


def image(name):
    if name not in _images:
        _images[name] = open(os.path.join(oracle_lib.OUT, name), 'rb').read()
    return _images[name]


def world(ref):
    if ref not in _worlds:
        _worlds.clear()
        w = json.load(open(os.path.join(SAMPLE_DIR, ref)))
        w['heap'] = gzip.decompress(base64.b64decode(w['world']))
        _worlds[ref] = w
    return _worlds[ref]


def restore_standins(db, state):
    """Put the replay's stand-in table back to the sample's moment. The
    dicts are changed in place: the list handlers hold references to them.
    (A stand-in's fill runs again on its first lookup here; the fills write
    constants, so that is harmless.)"""
    db.brk = state['brk']
    db.objects.clear()
    db.objects.update({(n, i): a for n, i, a in state['objects']})
    db.kinds.clear()
    db.kinds.update({a: k for k, a in db.objects.items()})
    db.uids.clear()
    db.uids.update({a: u for a, u in state['uids']})
    for n, d in db.stored.items():
        d.clear()
        d.update({i: rec for i, rec in state['stored'].get(n, [])})


ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


class Checker:
    """Runs samples on a plain 4.1.5 machine, or, for a sample of a replayed
    match, on the replay machine rebuilt from the same archive: its database
    stand-ins (vtables trapping into Python handlers) are then in place at
    the same addresses, so calls that reach the database can be re-run."""

    def __init__(self, replay_of=None):
        self.plain = None
        self.replays = {}
        self.replay_of = replay_of or {}      # run name -> pkm path (worlds without a source)

    def machine(self, w, ref):
        src = w.get('replay')
        if src is None:
            run = os.path.basename(ref).rsplit('-', 1)[0]
            if run in self.replay_of:
                pkm = self.replay_of[run]
                src = {'save_dir': os.path.dirname(pkm), 'pkm': pkm}
        if src is None:
            if self.plain is None:
                self.plain = machine_415.Machine415()
            return self.plain
        key = src['pkm']
        if key not in self.replays:
            import replay_pkm
            rp = replay_pkm.Replay(os.path.join(ROOT, src['save_dir']), '4.1.5')
            rp.build(os.path.join(ROOT, src['pkm']), start=False)
            rp.mc.standin_db = rp.db
            # the trap of the match-event list's get(i) in this build (see legacy_traps)
            rp.mc.events_get_trap = rp.mc.u32(rp.mc.u32(oracle_lib.A(replay_pkm.EVENTS)) + 0x24)
            self.replays[key] = rp.mc
        return self.replays[key]

    def legacy_traps(self, mc, w):
        """Trap and handler tables for a world traced by an older replay build.

        The stand-ins' vtables (in the world's heap) hold trap addresses, one
        16-byte slot per (list, vtable slot) in the order the replay built its
        lists. Runs traced before the replay gained a list (the clubs added
        by the archive, built just before the match-event list) have every
        later trap 35 slots lower, so their event-list get(i) lands on
        another list's trap. Returns (traps, handlers) that put the old
        addresses on the current handlers, or None when the world's event
        list already uses this build's traps."""
        import replay_pkm
        db = mc.standin_db
        img_base = w['image_base']
        at = oracle_lib.A(replay_pkm.EVENTS)
        img = image(w['image_file'])
        vt = struct.unpack_from('<I', img, at - img_base)[0]
        for a, hx in w['image_changes']:
            b = bytes.fromhex(hx)
            if a <= at < a + len(b) - 3:
                vt = struct.unpack_from('<I', b, at - a)[0]
        heap = w['heap']
        if not HEAP <= vt < HEAP + len(heap) - 0x28:
            return None
        old = struct.unpack_from('<I', heap, vt - HEAP + 0x24)[0]
        cur = mc.events_get_trap
        if old == cur or not db.TRAPS <= old < cur:
            return None
        i_old, i_cur = (old - db.TRAPS) // 16, (cur - db.TRAPS) // 16
        # the slots in between must be whole lists the old build did not have,
        # ending where the event list's own vtable starts
        hi = db.traps.index(('list events', 0))
        lo = hi - (i_cur - i_old)
        if not 0 < lo < hi or not db.traps[lo][0].startswith('list ') or db.traps[lo - 1][0] == db.traps[lo][0]:
            return None
        shift = 16 * (hi - lo)
        edge = db.TRAPS + 16 * lo
        handlers = {a: f for a, f in db.handlers.items() if a < edge}
        handlers.update({a - shift: f for a, f in db.handlers.items() if a >= edge + shift})
        traps = db.traps[:lo] + db.traps[hi:]
        return traps, handlers

    def run(self, w, case, ref=''):
        mc = self.machine(w, ref)
        mc.reset_data()
        if 'standin' in w:
            at, data, state = w['standin']
            mc.write(at, gzip.decompress(base64.b64decode(data)))
            restore_standins(mc.standin_db, state)
        lo = w['image_base']
        img = bytearray(image(w['image_file']))
        for a, hx in w['image_changes']:
            b = bytes.fromhex(hx)
            img[a - lo:a - lo + len(b)] = b
        mc.write(lo, bytes(img))
        heap = w['heap']
        mc.write(HEAP, heap)
        # The trace records a grown heap by its non-zero bytes only, so the
        # space above the world's heap must be zero again: earlier runs on
        # this machine left their blocks there.
        top = getattr(mc, 'high_water', mc.brk)
        if top > HEAP + len(heap):
            mc.write(HEAP + len(heap), bytes(top - HEAP - len(heap)))
        mc.brk = case.get('brk', HEAP + len(heap))
        mc.sizes = {a: n for a, n in w['sizes']}
        mc.sizes.update({a: n for a, n in case.get('sizes', [])})
        mc.write(STACK, bytes(STACK_SIZE))
        stack_runs = []
        for a, hx in case['writes']:
            b = bytes.fromhex(hx)
            mc.write(a, b)
            if STACK <= a < STACK + STACK_SIZE:
                stack_runs.append((a, len(b)))
        before_heap = mc.read(HEAP, mc.brk - HEAP)
        before_img = mc.read(lo, len(img))
        before_stack = [(a, mc.read(a, n)) for a, n in stack_runs]
        call = case['calls'][0]
        # Called with the stack pointer below the recorded stack window (the
        # caller's frame), as in the traced match.
        sp = min(a for a, _ in stack_runs) - 0x10 if stack_runs else None
        align = True
        if 'esp' in case:
            # Exactly the traced entry esp, with the stack leftovers below it.
            for a, hx in case.get('stack_below') or []:
                mc.write(a, bytes.fromhex(hx))
            sp, align = case['esp'] + 4 + 4 * len(case['calls'][0]['args']), False
        r = case.get('regs', {})
        mc.high_water = max(mc.brk, case.get('brk', 0))
        legacy = self.legacy_traps(mc, w) if 'standin' in w and hasattr(mc, 'events_get_trap') else None
        if legacy:
            db = mc.standin_db
            keep = db.traps, db.handlers
            db.traps, db.handlers = legacy
        try:
            eax, _ = mc.call(int(call['fn'], 16), call['args'], ecx=call['ecx'], edx=r.get('edx', 0), limit=2_000_000_000, sp=sp,
                             align=align, regs=case.get('regs'))
        finally:
            if legacy:
                db.traps, db.handlers = keep
        mc.high_water = max(mc.high_water, mc.brk)
        got = (page_diff(before_heap, mc.read(HEAP, mc.brk - HEAP), HEAP)
               + page_diff(before_img, mc.read(lo, len(img)), lo))
        for a, b in before_stack:
            got += oracle_lib.diff(b, mc.read(a, len(b)), a)
        want = case['changes']
        norm = lambda runs: sorted(oracle_lib.merge(sorted(runs)))
        if s32(eax) != call['ret']:
            return f'returned {s32(eax)}, recorded {call["ret"]}'
        if norm(got) != norm(want):
            return 'memory changes differ'
        return None


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--batch')
    ap.add_argument('--per-file', type=int, default=2)
    ap.add_argument('--max-files', type=int, default=0)
    ap.add_argument('--seed', type=int, default=1)
    ap.add_argument('--fn', action='append', default=[], help='only samples of this function (4.1.5 address, repeatable)')
    ap.add_argument('--runs', help='only worlds of these runs (comma list, e.g. t415-1652,t415-2855)')
    ap.add_argument('--out', help='result file (default match-samples/check.json)')
    ap.add_argument('--replay', action='append', default=[], metavar='RUN=PKM',
                    help='archive of a traced run whose worlds predate the recorded replay source')
    a = ap.parse_args()
    files = sorted(glob.glob(os.path.join(SAMPLE_DIR, a.batch or '*', '*.json')))
    files = [f for f in files if '/worlds/' not in f and '/runs/' not in f and not f.endswith('check.json')]
    r = random.Random(a.seed)
    if a.max_files:
        files = r.sample(files, min(a.max_files, len(files)))
    if a.runs:
        runs = a.runs.split(',')
        files = [f for f in files if any(f'-{x}-' in os.path.basename(f) for x in runs)]
    files.sort(key=lambda f: json.load(open(f))['world_ref'])     # one world load per epoch
    ck = Checker(dict(x.split('=', 1) for x in a.replay))
    per_fn = collections.defaultdict(lambda: {'ok': 0, 'failed': 0, 'first_failure': None})
    reasons = collections.Counter()
    for f in files:
        doc = json.load(open(f))
        w = world(doc['world_ref'])
        cases = doc['cases']
        if a.fn:
            cases = [c for c in cases if c['calls'][0]['fn'] in a.fn]
        cases = cases[:a.per_file] if a.per_file else cases
        for c in cases:
            fn = c['calls'][0]['fn']
            try:
                why = ck.run(w, c, doc['world_ref'])
            except OracleError as e:
                why = 'invalid memory access' + str(e).split('invalid memory access')[1][:60] if 'invalid memory' in str(e) else str(e).split(':')[0]
                why = why if len(why) < 80 else why[:80]
            x = per_fn[fn]
            if why is None:
                x['ok'] += 1
            else:
                x['failed'] += 1
                x['first_failure'] = x['first_failure'] or f'{os.path.basename(f)}: {why}'
                reasons[why if not why.startswith('returned') else 'return value differs'] += 1
    out = a.out or os.path.join(SAMPLE_DIR, 'check.json')
    json.dump({'files': len(files), 'functions': per_fn}, open(out, 'w'), indent=1)
    ok = sum(x['ok'] for x in per_fn.values())
    bad = sum(x['failed'] for x in per_fn.values())
    print(f'{len(files)} files, {ok + bad} samples: {ok} reproduce, {bad} do not')
    print(f'functions: {sum(1 for x in per_fn.values() if not x["failed"])} all reproduce, '
          f'{sum(1 for x in per_fn.values() if x["failed"] and x["ok"])} some, '
          f'{sum(1 for x in per_fn.values() if not x["ok"])} none')
    for why, n in reasons.most_common(10):
        print(f'  {n:5d}  {why}')
    print(f'details: {os.path.relpath(out)}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
