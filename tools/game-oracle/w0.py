"""W0 gate: the original's load-game and day loop in Unicorn.

Steps (each writes under copy/game-oracle/<save>/, derived data):

  load   start-up as the exe does it before WinMain's main loop, as far as
         the game state needs (static initializers, the class registrations
         of 00447f20, every non-UI process's init slot 1), then the
         original load-game function 0043bb30 on user data\\games\\<save>.cm4,
         called as the dedicated-server start-up calls it (00449cc0): once
         with the third argument 1, then again with 0 while it returns 1.
         Writes loaded.state (the machine state) and load.json.
  day    from loaded.state: mark the human managers ready (what the
         continue button's handler 0043a6f0 does once all humans pressed
         it), aim the stop date one day ahead, and call the GAME process's
         tick 0043f9d0 until the stop date is reached. --trace counts the
         original functions entered (calltrace.py) and writes calls.tsv.
  twice  day twice from the same loaded state in one process, and compare
         the two end states (heapdiff.py); writes twice.json with the
         digests, to compare with a run in another process.
  check  reverse check of the state comparison: a planted one-byte change
         must be reported, the unchanged state must not.

  copy/venv-oracle/bin/python -I tools/game-oracle/w0.py load --save 222
  copy/venv-oracle/bin/python -I tools/game-oracle/w0.py day --save 222 [--trace]
  copy/venv-oracle/bin/python -I tools/game-oracle/w0.py twice --save 222
"""
import argparse
import collections
import json
import os
import pickle
import sys
import time
import zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import gamevm                                    # noqa: E402
from gamevm import machine, OracleError          # noqa: E402
import heapdiff                                  # noqa: E402

LOAD_GAME = 0x0043bb30           # GAME's load-game (reads the .cm4 and every manager's file)
GAME_TICK = 0x0043f9d0           # GAME, PROCESS slot 3: one step of the game clock loop
REGISTER_CLASSES = 0x00447f20    # start-up: registers screen/panel/view classes by tag
FOLDER_COPY = 0x00980170         # FOLDER(const FOLDER&)
FILE_NAME_FROM = 0x00981770      # FILE_NAME(const char*)
DATE_ADD = 0x00995c20            # date + n days (SI_SHORT_DATE)
PROCESS_LIST = 0x00eee4fc        # the kernel's process list (index = process id)
GAME_ID = 0x00d0d309             # byte: GAME's process id
DB = 0x00d54ec8                  # DATABASE (a global object)
DAY, YEAR, SLOT = DB + 0xd4, DB + 0xd6, DB + 0xd8   # current date: day of year, year, quarter-hour slot

KERNEL_SIZE = 0x9e8              # 00449cc0 allocates the kernel with this size
KERNEL_VT, KERNEL_VT_PROCESS = 0x00c48a54, 0x00c48a30   # KERNEL vftables at +0 and at its PROCESS (+0x1c)
PROCESS_CTOR = 0x009825c0        # PROCESS(id): registers the process in the kernel's list
KERNEL_DELIVER = 0x009984b0      # kernel: hands the local message queue (+0x38) to the target processes
UI_PROCESSES = ('SCREEN_SERVER', 'SCREEN_CLIENT_MANAGER', 'KERNEL')

VT_NAMES = os.path.join(machine.ROOT, 'copy', 're', 'cm0304-4.1.5-chs', 'rtti', 'rtti_vtables.tsv')


def out_dir(save):
    d = os.path.join(gamevm.OUT, save)
    os.makedirs(d, exist_ok=True)
    return d


def vtable_names():
    vt = {}
    for line in open(VT_NAMES, encoding='utf-8'):
        f = line.split('\t')
        if f[0] != 'class' and f[1] == '0':
            vt[int(f[2], 16)] = f[0]
    return vt


def processes(mc):
    pl = mc.u32(PROCESS_LIST)
    n = mc.u32(pl + 8)
    get = mc.u32(mc.u32(pl) + 0x24)
    out = {}
    for i in range(n):
        p, _ = mc.call(get, [i], ecx=pl)
        if p:
            out[i] = p
    return out


def date(mc):
    return mc.u16(DAY), mc.u16(YEAR), mc.u8(SLOT)


def make_kernel(mc):
    """A KERNEL without its window and network: the object the kernel's
    constructor (00998120) leaves, as far as the game's own code uses it
    here: process 0 in the process list (its PROCESS part at +0x1c), the
    two KERNEL vftables, so that dynamic_cast<KERNEL*> in the broadcast
    (00982380) and send (00982330) helpers finds it, and an empty local
    message queue at +0x38. Its network fields stay 0 (no LAN game)."""
    k = mc.alloc(KERNEL_SIZE)
    mc.call(PROCESS_CTOR, [0], ecx=k + 0x1c)
    mc.w32(k, KERNEL_VT)
    mc.w32(k + 0x1c, KERNEL_VT_PROCESS)
    return k


def main_loop_step(mc, procs, ui=UI_PROCESSES, names=None):
    """One pass of WinMain's loop as KERNEL::vf0 (00996180) makes it:
    00982450 calls every process's slot 3 in id order and stops at the
    first status 1 or 2. Process 0 is the kernel, whose slot 3 (009986f0)
    polls the network and then delivers the local queue (009984b0): only
    the delivery runs here. The UI processes' slot 3 does not run.
    Returns the status (0 = go on)."""
    for i in sorted(procs):
        p = procs[i]
        if i == 0:
            mc.call(KERNEL_DELIVER, [], ecx=p - 0x1c, limit=200_000_000_000)
            continue
        if names and names.get(i) in ui:
            continue
        r, _ = mc.call(mc.u32(mc.u32(p) + 0xc), [], ecx=p, limit=200_000_000_000)
        r = machine.s32(r)
        if 0 < r < 3:
            return r
    return 0


def boot(log):
    mc = gamevm.GameVM()
    bad = mc.run_initializers()
    if bad:
        raise OracleError(f'static initializers stopped: {bad[:3]}')
    mc.call(REGISTER_CLASSES, [])
    log['kernel'] = make_kernel(mc)
    vt = vtable_names()
    procs = processes(mc)
    for i, p in procs.items():
        name = vt.get(mc.u32(p), '?')
        if name in UI_PROCESSES:
            continue                     # the UI processes (windows, input) and the stand-in kernel
        try:
            t = time.time()
            mc.call_long(mc.u32(mc.u32(p) + 4), [], ecx=p, chunk=300_000_000, max_chunks=20,
                         report=progress(mc, t))
            print(f'init {i} {name} {time.time() - t:.1f}s', flush=True)
        except OracleError as e:
            log.setdefault('init_failed', {})[i] = f'{name}: {e}'
            print('init failed', i, name, e, flush=True)
    log['processes'] = {i: vt.get(mc.u32(p), '?') for i, p in procs.items()}
    return mc, procs


def progress(mc, t0):
    import where

    def report(k, pc):
        w = where.where(pc)
        bt = [where.where(a) for a in mc.backtrace(8)[1:]]
        print(f'  {time.time() - t0:7.1f}s chunk {k}: {pc:#x} {w[1] if w else "?"} | '
              + ' < '.join(b[1] for b in bt if b), flush=True)
    return report


def load(save):
    log = {'save': save}
    t0 = time.time()
    mc, procs = boot(log)
    log['boot_s'] = round(time.time() - t0, 1)
    game = procs[mc.u8(GAME_ID)]
    folder = mc.alloc(0x10)
    mc.call(FOLDER_COPY, [game + 0x11c], ecx=folder)      # the game folder, C:\CM0304
    path = 'C:\\CM0304\\user data\\games'
    mc.write(mc.u32(folder + 4), path.encode('utf-16-le') + b'\0\0')
    s = mc.alloc(len(save) + 1)
    mc.write(s, save.encode('latin-1') + b'\0')
    name = mc.alloc(0x40)
    mc.call(FILE_NAME_FROM, [s], ecx=name)
    t1 = time.time()
    calls, first = 0, 1
    stop = None
    while True:
        try:
            r, _ = mc.call_long(LOAD_GAME, [folder, name, first, 0], ecx=game, report=progress(mc, t1))
        except OracleError as e:
            stop = str(e)
            break
        calls += 1
        if not r & 0xff:
            break
        first = 0
    log['load_s'] = round(time.time() - t1, 1)
    log['load_calls'] = calls
    log['stopped'] = stop
    log['backtrace'] = [hex(a) for a in mc.backtrace()] if stop else []
    log['heap_end_mb'] = round((mc.brk - machine.HEAP) / 2**20, 1)
    log['heap_live_mb'] = round(mc.live / 2**20, 1)
    log['date'] = date(mc)
    log['imports'] = dict(mc.called.most_common())
    log['skipped'] = {f'{a:#x}': n for a, n in mc.skipped.items()}
    log['files'] = sorted({k[2] if k[0] == 'fopen' else k[1] for k in mc.vfs.log if k[0] in ('fopen', 'find')})
    log['game'] = {'running': mc.u8(game + 0xe0), 'humans': mc.u32(game + 0xd4), 'ready': mc.u32(game + 0xd8),
                   'xdc': mc.u32(game + 0xdc), 'pending': mc.u8(game + 0x128)}
    d = out_dir(save)
    if not stop:
        st = mc.snapshot()
        st['game'] = game
        blob = zlib.compress(pickle.dumps(st, protocol=5), 1)
        open(os.path.join(d, 'loaded.state'), 'wb').write(blob)
        log['state_mb'] = round(len(blob) / 2**20, 1)
    json.dump(log, open(os.path.join(d, 'load.json'), 'w'), indent=1, default=str)
    return mc, log


def restore(save):
    st = pickle.loads(zlib.decompress(open(os.path.join(out_dir(save), 'loaded.state'), 'rb').read()))
    mc = gamevm.GameVM()
    mc.restore(st)
    mc.uc.ctl_flush_tb()
    return mc, st


def continue_one_day(mc, game, max_ticks=2000, counter=None):
    """What the continue handler does once every human is ready, with the
    stop date one day ahead instead of its seven: then GAME's tick until
    the clock reaches the stop date. Returns (ticks, seconds)."""
    n = mc.u32(game + 0xd4)
    lst = game + 0xcc                    # the T_ARRAY of client windows itself (vftable at +0xcc)
    get = mc.u32(mc.u32(lst) + 0x24)
    for i in range(n):
        h, _ = mc.call(get, [i], ecx=lst)
        if not mc.u8(h + 0x18):
            mc.w8(h + 0x18, 1)
    mc.w32(game + 0xd8, n)
    tmp = mc.alloc(0x10)
    r, _ = mc.call(DATE_ADD, [tmp, 1], ecx=DB + 0xd0)
    mc.w16(game + 0xea, mc.u16(r + 6))
    mc.w16(game + 0xe8, mc.u16(r + 4))
    mc.w8(game + 0xec, mc.u8(r + 8))
    mc.free(tmp)
    mc.w8(game + 0xe0, 1)
    start = date(mc)
    procs = processes(mc)
    vt = vtable_names()
    names = {i: vt.get(mc.u32(p), '?') for i, p in procs.items()}
    names[0] = 'KERNEL'
    t0 = time.time()
    ticks = 0
    while mc.u8(game + 0xe0) and ticks < max_ticks:
        st = main_loop_step(mc, procs, names=names)
        ticks += 1
        if st:
            break
    return {'ticks': ticks, 'seconds': round(time.time() - t0, 1), 'from': start, 'to': date(mc),
            'running': mc.u8(game + 0xe0)}


def bases(mc):
    return {name: lo for name, lo, _ in mc.regions()}


def run_day(save, trace=False):
    mc, st = restore(save)
    game = st['game']
    counter = None
    if trace:
        import calltrace
        vt = vtable_names()
        roots = {}
        for i, p in processes(mc).items():
            cls = vt.get(mc.u32(p), '?')
            for slot in range(2, 8):
                f = mc.u32(mc.u32(p) + 4 * slot)
                if f not in (0x0045fb70, 0x004518a0, 0x00874dc0, 0x009c58d0, 0x00401870):
                    roots.setdefault(f, cls)        # shared defaults are not roots
        roots[GAME_TICK] = 'GAME'
        counter = calltrace.CallCounter(mc, roots)
        with counter:
            res = continue_one_day(mc, game)
    else:
        res = continue_one_day(mc, game)
    res['imports'] = dict(mc.called.most_common())
    res['heap_end_mb'] = round((mc.brk - machine.HEAP) / 2**20, 1)
    return mc, st, res, counter


def write_calls(save, counter, path=None):
    """calls.tsv: entry, name, bytes, calls (most called first)."""
    p = path or os.path.join(out_dir(save), 'calls.tsv')
    roots = collections.defaultdict(collections.Counter)
    for (a, lab), n in counter.by_root.items():
        roots[a][lab or '-'] += n
    with open(p, 'w') as f:
        f.write('entry\tname\tbytes\tcalls\troots\n')
        for a, n in counter.calls.most_common():
            name, size = counter.info[a]
            rs = ','.join(f'{k}:{v}' for k, v in roots[a].most_common(4))
            f.write(f'{a:08x}\t{name}\t{size}\t{n}\t{rs}\n')
    return p


def twice(save):
    """One day twice from the same loaded state, in one process."""
    mc, st = restore(save)
    game = st['game']
    loaded = mc.snapshot()
    r1 = continue_one_day(mc, game)
    a = mc.snapshot()
    mc.restore(loaded)
    mc.uc.ctl_flush_tb()
    r2 = continue_one_day(mc, game)
    b = mc.snapshot()
    d = heapdiff.diff(a, b)
    out = {'run1': r1, 'run2': r2, 'equal': d['equal'], 'diff': heapdiff.describe(d, a, bases(mc)),
           'digest1': heapdiff.digest(a), 'digest2': heapdiff.digest(b),
           'changed_by_day': heapdiff.describe(heapdiff.diff(loaded, a, limit=5), loaded, bases(mc))[:12]}
    json.dump(out, open(os.path.join(out_dir(save), 'twice.json'), 'w'), indent=1, default=str)
    return out


def check(save):
    """Reverse check of heapdiff on the loaded state: unchanged -> equal;
    one planted byte in the heap, one in .data -> both reported."""
    mc, st = restore(save)
    s0 = mc.snapshot()
    same = heapdiff.diff(s0, mc.snapshot())
    heap_at = machine.HEAP + (mc.brk - machine.HEAP) // 2
    mc.w8(heap_at, mc.u8(heap_at) ^ 0x01)
    mc.w8(0x00d54f9c, mc.u8(0x00d54f9c) ^ 0x80)
    planted = heapdiff.diff(s0, mc.snapshot())
    lines = heapdiff.describe(planted, s0, bases(mc))
    ok = same['equal'] and not planted['equal'] and \
        planted['regions'].get('heap', {}).get('bytes') == 1 and \
        planted['regions'].get('data', {}).get('bytes') == 1 and \
        any(f'{heap_at:#010x}' in x for x in lines) and any('0x00d54f9c' in x for x in lines)
    d0, d1 = heapdiff.digest(s0), heapdiff.digest(mc.snapshot())
    ok = ok and d0['heap'] != d1['heap'] and d0['data'] != d1['data'] and d0['stack'] == d1['stack']
    # call counter: date + n days called 3 times directly -> 3 entries of
    # 00995c20 (and 3 of the inner step it calls once per day added, 1 day each)
    import calltrace
    tmp = mc.alloc(0x10)
    with calltrace.CallCounter(mc) as cc:
        for _ in range(3):
            mc.call(DATE_ADD, [tmp, 1], ecx=DB + 0xd0)
    mc.free(tmp)
    plain = calltrace.CallCounter(mc)          # never entered: must stay empty
    mc.call(DATE_ADD, [mc.alloc(0x10), 1], ecx=DB + 0xd0)
    counts = {f'{a:08x}': n for a, n in cc.calls.items()}
    ok_cc = cc.calls[DATE_ADD] == 3 and not plain.calls
    return {'unchanged_equal': same['equal'], 'planted': lines, 'heapdiff_pass': ok,
            'counter': counts, 'counter_pass': ok_cc, 'pass': ok and ok_cc}


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('step', choices=('load', 'day', 'twice', 'check'))
    ap.add_argument('--save', default='222')
    ap.add_argument('--trace', action='store_true')
    a = ap.parse_args()
    if a.step == 'load':
        _, log = load(a.save)
        print(json.dumps({k: v for k, v in log.items() if k not in ('imports', 'files', 'processes')}, default=str))
    elif a.step == 'day':
        mc, st, res, counter = run_day(a.save, a.trace)
        if counter:
            res['calls_tsv'] = write_calls(a.save, counter)
            res['functions'] = len(counter.calls)
        res['digest'] = heapdiff.digest(mc.snapshot())
        name = 'day-trace.json' if a.trace else 'day.json'
        json.dump(res, open(os.path.join(out_dir(a.save), name), 'w'), indent=1, default=str)
        print(json.dumps({k: v for k, v in res.items() if k != 'imports'}, default=str))
    elif a.step == 'twice':
        out = twice(a.save)
        print(json.dumps({k: out[k] for k in ('run1', 'run2', 'equal', 'diff')}, default=str))
    elif a.step == 'check':
        print(json.dumps(check(a.save), indent=1))


if __name__ == '__main__':
    main()
