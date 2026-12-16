"""W1-J1 targeted cases: one call of a J1 function, run in Unicorn from a
changed state, traced as w1j1_trace.py --trace traces the step.

The step 007aff50 runs from its pre record (as w1j1_trace.py does) until
the n-th entry to the case's function; there the run stops, the case's
patch changes memory or the stack arguments, and that one call is run
to its return with the entry and exit records of w1j1_trace.py (its
first record is the full state at the entry). The registers are those of
the original at the entry (the callee-saved ones end up in the frame, and
some ports rely on them). A case without a function patches the step's
pre state and traces the whole step.

Output copy/game-oracle/w1j1/cases/<case>.trace (+ .json with the
result); src/test/game-rules-cases.test.js checks every port on them.
Cases change numbers only: no names or text from the game.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w1j1_cases.py [case ...] [--list]
"""
import json
import os
import struct
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import w1j1_trace as wt  # noqa: E402
import machine  # noqa: E402
from unicorn import UC_HOOK_CODE  # noqa: E402
from unicorn.x86_const import (UC_X86_REG_EAX, UC_X86_REG_EBP, UC_X86_REG_EBX, UC_X86_REG_ECX,  # noqa: E402
                               UC_X86_REG_EDI, UC_X86_REG_EDX, UC_X86_REG_EIP, UC_X86_REG_ESI,
                               UC_X86_REG_ESP, UC_X86_REG_FPCW)

OUT = os.path.join(wt.OUTD, 'cases')
REGS = [UC_X86_REG_EAX, UC_X86_REG_EBX, UC_X86_REG_ECX, UC_X86_REG_EDX, UC_X86_REG_ESI, UC_X86_REG_EDI,
        UC_X86_REG_EBP]


def w32(mc, a, v):
    mc.uc.mem_write(a, struct.pack('<I', v & 0xffffffff))


def w16(mc, a, v):
    mc.uc.mem_write(a, struct.pack('<H', v & 0xffff))


def r32(mc, a):
    return struct.unpack('<I', mc.read(a, 4))[0]


def r16(mc, a):
    return struct.unpack('<H', mc.read(a, 2))[0]


def seq(*fs):
    return lambda mc, ecx, esp: [f(mc, ecx, esp) for f in fs]


def bit0_clear(a):
    return lambda mc, ecx, esp: w32(mc, a, r32(mc, a) & ~1)


def at_ecx(off, v, size=2):
    return lambda mc, ecx, esp: (w16 if size == 2 else w32)(mc, ecx + off, v)


def at_arg(i, off, v, size=2):
    """field off of the object stack argument i points to"""
    return lambda mc, ecx, esp: (w16 if size == 2 else w32)(mc, r32(mc, esp + 4 + 4 * i) + off, v)


def mem(a, v, size=4):
    return lambda mc, ecx, esp: (w16 if size == 2 else w32 if size == 4 else
                                 (lambda m, x, y: m.uc.mem_write(x, bytes([y & 0xff]))))(mc, a, v)


def arg(i, v):
    """stack argument i (0 = first) set to v"""
    return lambda mc, ecx, esp: w32(mc, esp + 4 + 4 * i, v)


# name: (function, n-th entry, patch(mc, ecx, esp), what it covers)
CASES = {
    # year gates (K-1, K = 2003 in the step, K+1): 00855410 pushes 8 for
    # year <= 2003, 6 for 2004, else 5; 008910e0 adds a period for year < 2003
    'y855410-2002': (0x00855410, 1, arg(0, 0x7d2), 'year gate 2003 at 00855442: K-1'),
    'y855410-2004': (0x00855410, 1, arg(0, 0x7d4), 'year gates at 00855442 (K+1) and 00855451 (K)'),
    'y855410-2005': (0x00855410, 1, arg(0, 0x7d5), 'year gate 2004 at 00855451: K+1'),
    'y8910e0-2002': (0x008910e0, 1, arg(0, 0x7d2), 'year gate 2003 at 00891167: K-1'),
    'y8910e0-2004': (0x008910e0, 1, arg(0, 0x7d4), 'year gate 2003 at 00891167: K+1'),
    # branch coverage (docs/game-heap.md 17): directions the step does not take
    'b732240-m1': (0x00732240, 1, arg(0, 0xffffffff), 'index -1: 00732249 taken'),
    'b732240-m2': (0x00732240, 1, arg(0, 0xfffffffe), 'index -2: 00732247 taken'),
    'b732240-big': (0x00732240, 1, arg(0, 0x40000000), 'index past the second part: 00732264 taken'),
    'b420d80-less': (0x00420d80, 1, lambda mc, ecx, esp: w16(mc, ecx + 6, r16(mc, r32(mc, esp + 4) + 6) - 1),
                     'year below the other: 00420d98 not taken'),
    'b975ee0-guard': (0x00975ee0, 1, bit0_clear(0x00eecc84), 'static date made: 00975ef4 not taken, atexit'),
    'b975ee0-before': (0x00975ee0, 1, seq(at_ecx(6, 1899), at_arg(0, 6, 2002)),
                       'this years before the other, across 1900 and 2000: 00975f3b taken, the forward walk'),
    'b975ee0-sameday': (0x00975ee0, 1, lambda mc, ecx, esp: (
        w16(mc, ecx + 6, r16(mc, r32(mc, esp + 4) + 6)),
        w16(mc, ecx + 4, (r16(mc, r32(mc, esp + 4) + 4) - 1) & 0xffff)),
                        'same year, earlier day: 00975f4b sets, 00975f50 not taken'),
    'b975ee0-after': (0x00975ee0, 1, seq(at_ecx(6, 2002), at_arg(0, 6, 1898)),
                      'this years after the other, back across 2000 and 1900: the backward walk, leap tests'),
    'b9762d0-guard': (0x009762d0, 1, bit0_clear(0x00eecc9c), 'static date made: 009762da not taken, atexit'),
    'b9762d0-2000': (0x009762d0, 1, seq(at_ecx(6, 2001), arg(0, 30000)), 'back 30000 days from 2001: 2000 (/400)'),
    'b9762d0-1900': (0x009762d0, 1, seq(at_ecx(6, 1950), arg(0, 30000)), 'back 30000 days from 1950: 1900 (/100)'),
    'b97bf70-i0': (0x0097bf70, 1, arg(0, 0), 'one unit: 0097bf89 not taken, 0097bd00'),
    'b97bf70-ilen': (0x0097bf70, 1, lambda mc, ecx, esp: w32(mc, esp + 4, r16(mc, r32(mc, ecx + 4) + 4)),
                     'unit index = length: 0097bf8d taken'),
    'b97bf70-empty': (0x0097bf70, 1, lambda mc, ecx, esp: w16(mc, r32(mc, ecx + 4) + 4, 0),
                      'empty text, every unit: 0097bfc3 taken'),
    'b9dcdc0-loaded': (0x009dcdc0, 1, at_ecx(0, 0x00400000, 4), 'module loaded: 009dcdc6 not taken, GetProcAddress'),
    'b9dcdc0-notable': (0x009dcdc0, 1, mem(0x00f918e8, 0, 2), 'empty table: 009dcde9 taken'),
    'b9dcda0-loaded': (0x009dcda0, 1, at_ecx(0, 0x00400000, 4), 'module loaded: 009dcda7 not taken, FreeLibrary'),
    'b9dcf40-notable': (0x009dcf40, 1, mem(0x00f918f4, 0, 1), 'empty table: 009dcfd3 taken'),
    'b9dd060-notable': (0x009dd060, 1, mem(0x00f918f4, 0, 1), 'empty table: 009dd09d taken, the module load'),
    'b7a6520-zero': (0x007a6520, 1, arg(0, 0), 'no entries: 007a6526 taken'),
    'b7a7110-zero': (0x007a7110, 1, arg(0, 0), 'no entries: 007a712e taken'),
    'b7a7680-clear': (0x007a7680, 1, arg(1, 1), 'clear the new tail: 007a76d8 not taken'),
    'b7a7680-same': (0x007a7680, 1, lambda mc, ecx, esp: (w32(mc, esp + 8, 1), w32(mc, esp + 4, mc.read(ecx + 8, 1)[0])),
                     'clear, size unchanged: 007a76e0 taken'),
    'b7a7be0-clear': (0x007a7be0, 1, arg(1, 1), 'clear the new tail: 007a7c38 not taken'),
    'b7a7be0-same': (0x007a7be0, 1, lambda mc, ecx, esp: (w32(mc, esp + 8, 1), w32(mc, esp + 4, r16(mc, ecx + 8))),
                     'clear, size unchanged: 007a7c40 taken'),
    'b7a7680-zero': (0x007a7680, 1, arg(0, 0), 'size 0: realloc frees and returns 0, 007a76a7 not taken, 007a76b2 taken'),
    'b7a7be0-zero': (0x007a7be0, 1, arg(0, 0), 'size 0: realloc frees and returns 0, 007a7c08 not taken, 007a7c12 taken'),
    'b7a1ee0-hi0': (0x007a1ee0, 1, arg(3, 0), 'maximum 0: 007a1f62 not taken'),
    'b7a1ee0-hibig': (0x007a1ee0, 1, arg(3, 0x7fff), 'maximum 0x7fff: 007a1f62 not taken, under it'),
    'b7a1ee0-nocomp': (0x007a1ee0, 1, seq(arg(0, 0x7ffffff0)), 'no such comp: 007a1f19 taken'),
    'b979980-c5': (0x00979980, 1, arg(0, 0xc5), 'a unit in c0-dd: 0097998f not taken, the table'),
    'b979980-d7': (0x00979980, 1, arg(0, 0xd7), 'unit d7 (left alone by the table)'),
    'b979980-dd': (0x00979980, 1, arg(0, 0xdd), 'unit dd, the last of the table'),
    'b979980-de': (0x00979980, 1, arg(0, 0xde), 'unit de, past the table'),
    'b7cee40-2000': (0x007cee40, 1, arg(1, 2000), 'window of 2000 (leap, /400)'),
    'b7cee40-2001': (0x007cee40, 1, arg(1, 2001), 'window of 2001'),
    'b7cee40-2004': (0x007cee40, 1, arg(1, 2004), 'window of 2004 (leap)'),
    'b7cee40-1900': (0x007cee40, 1, arg(1, 1900), 'window of 1900 (/100)'),
    'b8088a0-cached': (0x008088a0, 1, lambda mc, ecx, esp: w16(mc, 0x00d55740, r32(mc, esp + 8)),
                       'the window of this year cached: 0080894e taken'),
    'b8089d0-cached': (0x008089d0, 1, lambda mc, ecx, esp: w16(mc, 0x00d55740, r32(mc, esp + 8)),
                       'the window of this year cached: 00808a8a taken'),
    'b8088a0-noperiod': (0x008088a0, 1, lambda mc, ecx, esp: mc.uc.mem_write(ecx + 0xc, b'\0'),
                         'no periods: 008088ea taken'),
    'b8089d0-noperiod': (0x008089d0, 1, lambda mc, ecx, esp: mc.uc.mem_write(ecx + 0xc, b'\0'),
                         'no periods: 00808a1e taken'),
    'b7a67b0-nomodule': (0x007a67b0, 1, mem(0x00f918f4, 0, 1), 'no code table: 009dcf40 fails, 007a688d taken'),
    'b7a67b0-nofunc': (0x007a67b0, 1, mem(0x00f918e8, 0, 2), 'no function table: 007a6020 finds none, 007a68a6 taken'),
    'bstep-notable': (None, 0, mem(0x00f918f4, 0, 1), 'the whole step, no code table: 007b0245 taken'),
    'bstep-again': (None, 0, arg(0, 1), 'the whole step with its flag set: 007b0226 not taken'),
    'g879750-9': (0x00879750, 1, mem(0x00d24740, 9, 2), 'gate on the word at 00d24740 (11 in the exe) = 9: 00879750 at 008797fb (> 10)'),
    'g879750-10': (0x00879750, 1, mem(0x00d24740, 10, 2), 'gate on the word at 00d24740 (11 in the exe) = 10: 00879750 at 008797fb (> 10)'),
    'g879750-12': (0x00879750, 1, mem(0x00d24740, 12, 2), 'gate on the word at 00d24740 (11 in the exe) = 12: 00879750 at 008797fb (> 10)'),
    'g87ba90-9': (0x0087ba90, 1, mem(0x00d24740, 9, 2), 'gate on the word at 00d24740 (11 in the exe) = 9: 0087ba90 at 0087bb1e / 0087bb53 / 0087bba2 (<= 10)'),
    'g87ba90-10': (0x0087ba90, 1, mem(0x00d24740, 10, 2), 'gate on the word at 00d24740 (11 in the exe) = 10: 0087ba90 at 0087bb1e / 0087bb53 / 0087bba2 (<= 10)'),
    'g87ba90-12': (0x0087ba90, 1, mem(0x00d24740, 12, 2), 'gate on the word at 00d24740 (11 in the exe) = 12: 0087ba90 at 0087bb1e / 0087bb53 / 0087bba2 (<= 10)'),
    'g8636c0-7': (0x008636c0, 1, mem(0x00d24744, 7, 2), 'gate on the word at 00d24744 (11 in the exe) = 7: 008636c0 at 0086372c (>= 8)'),
    'g8636c0-8': (0x008636c0, 1, mem(0x00d24744, 8, 2), 'gate on the word at 00d24744 (11 in the exe) = 8: 008636c0 at 0086372c (>= 8)'),
    'g8636c0-9': (0x008636c0, 1, mem(0x00d24744, 9, 2), 'gate on the word at 00d24744 (11 in the exe) = 9: 008636c0 at 0086372c (>= 8)'),
    'g867d30-5': (0x00867d30, 1, mem(0x00d24744, 5, 2), 'gate on the word at 00d24744 (11 in the exe) = 5: 00867d30 at 00867d97 (6)'),
    'g867d30-6': (0x00867d30, 1, mem(0x00d24744, 6, 2), 'gate on the word at 00d24744 (11 in the exe) = 6: 00867d30 at 00867d97 (6)'),
    'g867d30-7': (0x00867d30, 1, mem(0x00d24744, 7, 2), 'gate on the word at 00d24744 (11 in the exe) = 7: 00867d30 at 00867d97 (6)'),
    'b8409b0-leap': (0x008409b0, 1, mem(0x00d54f9e, 2004, 2), 'current year 2004 (leap): 00840a22 not taken'),
    'b7a6960-nofunc': (0x007a6960, 1, mem(0x00f918e8, 0, 2), 'no function table: 007a696c not taken'),
    'b7306d0-f1': (0x007306d0, 1, arg(1, 1), 'flags 1: 007307ad / 007307ca branches'),
    'b7306d0-f2': (0x007306d0, 1, arg(1, 2), 'flags 2: 007307ad / 007307ca branches'),
    'b7306d0-f3': (0x007306d0, 1, arg(1, 3), 'flags 3: 007307ad / 007307ca branches'),
}


def j1_callees():
    """every direct call target in the J1 functions' code (copy/game-oracle/w1j1/j1.dis):
    a case can reach callees the step never runs (map.json lists only those it runs),
    and they need entry and exit records of their own"""
    import re
    out = set()
    for line in open(os.path.join(wt.OUTD, 'j1.dis')):
        m = re.search(r'\bcall\s+0x([0-9a-f]+)', line)
        if m:
            out.add(int(m.group(1), 16))
    return out


def run_to(fn, nth):
    """The machine stopped at the n-th entry to fn in the step, and the
    registers there."""
    k = wt.step_pre('222')
    pre = wt.load_pre('222', k)
    meta = pre['meta']
    mc = wt.to_vm(pre)
    uc = mc.uc
    callee, ecx, esp = int(meta['callee'], 16), meta['ecx'], meta['esp'] - 4
    if fn is None:
        return mc, None, (callee, ecx, esp)
    seen = [0]
    hit = []

    def on(uc_, addr, size, _):
        seen[0] += 1
        if seen[0] == nth and not hit:
            hit.append([uc.reg_read(r) for r in REGS] + [uc.reg_read(UC_X86_REG_ESP)])
            uc.emu_stop()

    h = uc.hook_add(UC_HOOK_CODE, on, begin=fn, end=fn)
    uc.ctl_flush_tb()
    uc.mem_write(esp, struct.pack('<I', machine.SENTINEL))
    for reg in (UC_X86_REG_EAX, UC_X86_REG_EBX, UC_X86_REG_ESI, UC_X86_REG_EDI, UC_X86_REG_EBP, UC_X86_REG_EDX):
        uc.reg_write(reg, 0)
    uc.reg_write(UC_X86_REG_ECX, ecx)
    uc.reg_write(UC_X86_REG_FPCW, 0x027f)
    uc.reg_write(UC_X86_REG_ESP, esp)
    pc = callee
    while not hit:
        mc.fault = None
        uc.emu_start(pc, machine.SENTINEL, count=1_000_000_000)
        if mc.fault:
            raise RuntimeError(mc.fault)
        pc = uc.reg_read(UC_X86_REG_EIP)
        if pc == machine.SENTINEL and not hit:
            raise RuntimeError(f'{fn:08x} entered {seen[0]} times, not {nth}')
    uc.hook_del(h)
    uc.ctl_flush_tb()
    return mc, hit[0], (fn, hit[0][2], hit[0][7])


def run_case(name):
    fn, nth, patch, what = CASES[name]
    t0 = time.time()
    mc, regs, (callee, ecx, esp) = run_to(fn, nth)
    patch(mc, ecx, esp)
    mp = json.load(open(os.path.join(wt.OUTD, 'map.json')))
    funcs = {int(a, 16) for a in mp['functions']} | wt.j1_functions() | j1_callees()
    j1 = wt.j1_functions()
    os.makedirs(OUT, exist_ok=True)
    tr = wt.Tracer(mc, os.path.join(OUT, f'{name}.trace'), esp)
    hk = wt.Hooks(mc, tr, funcs, j1)
    uc = mc.uc
    # the branch directions this call takes (w1j1_cov.py's points)
    import w1j1_cov
    pts, _ = w1j1_cov.branch_points(mc)
    taken = {}

    def on_branch(uc_, addr, size, _):
        fn_, m, cc, op = pts[addr]
        t = w1j1_cov.cond(cc, uc.reg_read(w1j1_cov.UC_X86_REG_EFLAGS), uc.reg_read(UC_X86_REG_ECX))
        taken.setdefault(addr, [0, 0])[0 if t else 1] += 1

    for a_ in sorted(pts):
        uc.hook_add(UC_HOOK_CODE, on_branch, begin=a_, end=a_)
    uc.ctl_flush_tb()
    # the original's registers at the entry; the return address becomes
    # the sentinel (the call is run alone)
    uc.mem_write(esp, struct.pack('<I', machine.SENTINEL))
    if regs:
        for r, v in zip(REGS, regs):
            uc.reg_write(r, v)
    else:
        for reg in (UC_X86_REG_EAX, UC_X86_REG_EBX, UC_X86_REG_ESI, UC_X86_REG_EDI, UC_X86_REG_EBP, UC_X86_REG_EDX):
            uc.reg_write(reg, 0)
        uc.reg_write(UC_X86_REG_ECX, ecx)
    uc.reg_write(UC_X86_REG_ESP, esp)
    pc = callee
    while True:
        mc.fault = None
        uc.emu_start(pc, machine.SENTINEL, count=1_000_000_000)
        if mc.fault:
            raise RuntimeError(mc.fault)
        pc = uc.reg_read(UC_X86_REG_EIP)
        if pc == machine.SENTINEL:
            break
    tr.close()
    res = hk.result({'case': name, 'what': what, 'function': f'{callee:08x}', 'nth': nth})
    res.update(eax=uc.reg_read(UC_X86_REG_EAX), seconds=round(time.time() - t0, 1),
               branches={f'{a_:08x}': v for a_, v in sorted(taken.items())})
    json.dump(res, open(os.path.join(OUT, f'{name}.json'), 'w'), indent=1)
    print(name, json.dumps({k: v for k, v in res.items() if k not in ('calls', 'calls_made', 'branches',
                                                                       'skipped_no_ret_hook')}))
    return res


def main():
    names = [a for a in sys.argv[1:] if not a.startswith('--')]
    if '--list' in sys.argv:
        for k, v in CASES.items():
            print(k, f'{v[0]:08x}' if v[0] else 'step', v[1], v[3])
        return
    bad = []
    for n in names or list(CASES):
        try:
            run_case(n)
        except Exception as e:      # noqa: BLE001 - one case's input may make the original fault
            bad.append(n)
            print(n, 'FAILED', repr(e)[:200])
    if bad:
        print('failed cases', bad)


if __name__ == '__main__':
    main()
