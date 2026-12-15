"""W1-MAP: the original's load-game again, recording where every heap block
comes from (allocation site), which files are open while it is made, and
who asks the C runtime / Win32 stand-ins for time, ticks, rand or machine
facts.

Runs exactly w0.load (start-up + load-game 0043bb30) with read-only hooks
around the allocator and the stand-ins: the hooks only read the stack, so
the end state must equal copy/game-oracle/<save>/loaded.state; that is
checked and written to the result (proof the hooks changed nothing).

--variant perturbed changes every outside input that is not a file: the
fixed time (one year and a bit later, other hour), the tick counter's start,
the reported memory size. The end state is kept, so heapmap.py can show
which heap bytes depend on those inputs.

Output (save-derived, gitignored): copy/game-oracle/heapmap/sites-<variant>.pkl
  {'events': [...], 'digest': {...}, 'same_as_loaded': bool|None, ...}
  events: ('a', addr, size, frames) alloc / ('f', addr) free /
          ('r', old, new, size, frames) realloc / ('o', path, mode, frames) fopen /
          ('c', path) fclose / ('x', import name, frames, value) outside input
  frames = return addresses in the exe, innermost first; its last item is
  the tuple of current call instructions in STEP_FUNCS (0 = none yet).

  heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/heapmap_sites.py --save 222 [--variant perturbed]
"""
import argparse
import os
import pickle
import struct
import sys
import time
import zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import gamevm                     # noqa: E402
import heapdiff                   # noqa: E402
import w0                         # noqa: E402
from gamevm import machine        # noqa: E402

OUT = os.path.join(gamevm.OUT, 'heapmap')
DEPTH = 6
# Functions whose call instructions mark the load's steps: each event
# carries, per function, the address of its call instruction last entered.
STEP_FUNCS = {0x0043bb30: 4716,      # GAME load-game
              0x00749ae0: 2062,      # DATABASE load (tables)
              0x007b0e80: 806,       # RULE_GROUP_MANAGER::load
              0x007b0730: 641}       # RULE_GROUP_MANAGER::load_rule_groups


STEP = {}


def frames(mc):
    """Exe return addresses on the stack, innermost first (the trap's own
    EIP left out), then the current step per STEP_FUNCS function."""
    try:
        bt = tuple(mc.backtrace(DEPTH + 1)[1:])
    except Exception:          # called from Python before any machine call (no stack yet)
        bt = ()
    return bt + (tuple(STEP.get(f, 0) for f in STEP_FUNCS),)


def hook_steps(mc):
    """A code hook on every call instruction of the STEP_FUNCS functions:
    entering it records it as that function's current step. Read-only."""
    from capstone import Cs, CS_ARCH_X86, CS_MODE_32
    from unicorn import UC_HOOK_CODE
    cs = Cs(CS_ARCH_X86, CS_MODE_32)
    n = 0
    for f, size in STEP_FUNCS.items():
        code = mc.read(f, size)
        for ins in cs.disasm(code, f):
            if ins.mnemonic == 'call':
                def cb(uc, addr, sz, _, f=f):
                    STEP[f] = addr
                mc.uc.hook_add(UC_HOOK_CODE, cb, begin=ins.address, end=ins.address)
                n += 1
    mc.uc.ctl_flush_tb()
    return n


def install(mc, events, variant):
    hook_steps(mc)
    orig_alloc = gamevm.GameVM.alloc
    orig_free = gamevm.GameVM.free
    inner = {'n': 0}            # nesting: realloc calls alloc/free itself

    def alloc(self, size, fill=0, zero=False):
        a = orig_alloc(self, size, fill, zero)
        if not inner['n']:
            events.append(('a', a, size, frames(self)))
        return a

    def free(self, p):
        if p and not inner['n'] and p in self.sizes:
            events.append(('f', p))
        return orig_free(self, p)

    orig_realloc = mc.cdecl['realloc']

    def realloc(self, p, n, *rest):
        inner['n'] += 1
        try:
            q = orig_realloc(self, p, n, *rest)
        finally:
            inner['n'] -= 1
        events.append(('r', p, q, n, frames(self)))
        return q

    mc.alloc = alloc.__get__(mc)
    mc.free = free.__get__(mc)
    mc.cdecl['realloc'] = realloc
    of, cf = mc.cdecl['fopen'], mc.cdecl['fclose']

    def fopen(self, path, mode, *rest):
        f = of(self, path, mode, *rest)
        events.append(('o', machine._cstr(self, path).decode('latin-1'),
                       machine._cstr(self, mode).decode('latin-1') + ('' if f else '!'), frames(self)))
        return f

    def fclose(self, f, *rest):
        o = self.files.get(f)
        if o is not None:
            events.append(('c', o.path))
        return cf(self, f, *rest)

    mc.cdecl['fopen'], mc.cdecl['fclose'] = fopen, fclose

    def outside(name, table, key):
        f = table[key]
        if table is mc.stdcall:
            nargs, h = f

            def g(self, *a):
                v = h(self, *a)
                events.append(('x', name, frames(self), v))
                return v
            table[key] = (nargs, g)
        else:
            def g(self, *a):
                v = f(self, *a)
                events.append(('x', name, frames(self), v))
                return v
            table[key] = g

    for n in ('time', 'localtime', 'rand', 'srand', 'getenv'):
        outside(n, mc.cdecl, n)
    for n in ('GetTickCount', 'GlobalMemoryStatus', 'GetSystemInfo', 'GetKeyboardLayout',
              'GetModuleFileNameA', 'LoadLibraryA', 'RegOpenKeyExA', 'RegQueryValueExA'):
        outside(n, mc.stdcall, n)

    if variant == 'perturbed':
        mc.tick = 7777777
        mc.stdcall['GlobalMemoryStatus'] = (1, lambda m, p: m.write(p, struct.pack(
            '<8I', 32, 60, 512 << 20, 100 << 20, 1 << 30, 900 << 20, 0x7ffe0000, 0x7f000000)))
        outside('GlobalMemoryStatus', mc.stdcall, 'GlobalMemoryStatus')


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--save', default='222')
    ap.add_argument('--variant', choices=('base', 'perturbed'), default='base')
    a = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    run_dir = os.path.join(OUT, f'run-{a.variant}')
    os.makedirs(run_dir, exist_ok=True)
    if a.variant == 'perturbed':
        gamevm.FIXED_TIME = 1070236800 + 400 * 86400 + 5 * 3600 + 1234
    events = []
    init = gamevm.GameVM.__init__

    def patched(self, *x, **k):
        init(self, *x, **k)
        install(self, events, a.variant)
    gamevm.GameVM.__init__ = patched
    w0.out_dir = lambda save: run_dir           # never touch W0's own files
    t = time.time()
    mc, log = w0.load(a.save)
    gamevm.GameVM.__init__ = init
    s = mc.snapshot()
    res = {'variant': a.variant, 'seconds': round(time.time() - t, 1), 'events': events,
           'digest': heapdiff.digest(s), 'stopped': log.get('stopped'),
           'heap_end_mb': log.get('heap_end_mb'), 'same_as_loaded': None}
    if a.variant == 'base':
        ref = pickle.loads(zlib.decompress(open(os.path.join(gamevm.OUT, a.save, 'loaded.state'), 'rb').read()))
        d = heapdiff.diff(ref, s)
        res['same_as_loaded'] = d['equal']
        res['diff'] = heapdiff.describe(d, ref, w0.bases(mc))[:40]
    blob = zlib.compress(pickle.dumps(res, protocol=5), 1)
    open(os.path.join(OUT, f'sites-{a.variant}.pkl'), 'wb').write(blob)
    print({k: v for k, v in res.items() if k not in ('events', 'digest')}, len(events), 'events', flush=True)


if __name__ == '__main__':
    main()
