"""W2C-N1: the original's calls of the functions of src/game/game-new-n1.js
(the new game: commands 4 and 5, what is put right in the database, the game's
own people and clubs), for src/test/game-new-n1.test.js (docs/game-w2c.md,
section 18). The recorder is w2trn_cases.py's; the steps are the inner calls of
the new game's recording (copy/game-oracle/w2c/steps/cmd4 and setup), in
ascending order; the calls go to copy/game-oracle/w2cn1/SAVE.

    MallocLargeCache=0 heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2cn1_cases.py setup STEP,STEP,... [TAG]
(a TAG goes behind SAVE in the folder's name: another part of the same recording)

Step 0 (the state a recording starts from) stands for calls no step holds:
command 4 whole and its waiting half, the settings file, the start dates of the
rule groups, command 5's waiting half (CALLS). The window at the end of
command 4 is stepped over, as in w2c_new.py: there is none.
"""
import gc
import json
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import unicorn  # noqa: E402
import gamevm  # noqa: E402
import gstate  # noqa: E402
import w2trn_cases as T  # noqa: E402
import w0  # noqa: E402
import w2c_new  # noqa: E402
from gamevm import machine  # noqa: E402
from unicorn import UC_HOOK_CODE  # noqa: E402
from unicorn.x86_const import UC_X86_REG_ECX, UC_X86_REG_EIP, UC_X86_REG_ESP, UC_X86_REG_FPCW  # noqa: E402

# function -> its size in bytes
OWN = {
    0x00435380: 40, 0x00436ae0: 44, 0x0043e360: 3021, 0x0043f4e0: 616, 0x0043f750: 636,
    0x00440300: 1282, 0x004efef0: 354, 0x0065ce30: 17, 0x00726580: 8, 0x0072bcb0: 53, 0x0072e500: 133,
    0x00730860: 230, 0x007309b0: 127, 0x00730a30: 173, 0x00733340: 169, 0x007333f0: 169,
    0x007356d0: 2918, 0x00736290: 2331, 0x00739b70: 158, 0x00739c10: 158, 0x0073b7c0: 739,
    0x0073ddb0: 1064, 0x0073e1e0: 30, 0x0073e200: 158, 0x0073e2a0: 30, 0x0073e2c0: 158, 0x0073e360: 753,
    0x00748240: 956, 0x0074a2f0: 1911, 0x00751040: 169, 0x007518c0: 158, 0x00752190: 158,
    0x00752300: 35, 0x00752330: 310, 0x00752e80: 106, 0x00754560: 15, 0x00755b10: 39, 0x007563e0: 7,
    0x00756e00: 77, 0x007572f0: 149, 0x0075b680: 35, 0x0075f5e0: 195, 0x0076d8d0: 14, 0x00790af0: 8,
    0x007934e0: 22, 0x00796520: 20, 0x00798240: 11, 0x0079ccb0: 22, 0x0079cfe0: 63, 0x0079d470: 163,
    0x0079d810: 200, 0x007a1520: 137, 0x007a1840: 22, 0x007a1860: 171, 0x007a1a20: 22, 0x007a1f70: 209,
    0x007b0580: 428, 0x009800c0: 30, 0x00998b50: 30, 0x00998b70: 226, 0x00998c60: 491}
EDITED = {}
# W2CN1_ONLY=address,...: only these functions
ONLY = {int(x, 16) for x in os.environ.get('W2CN1_ONLY', '').split(',') if x}
T.SIZES = SIZES = {a: n for a, n in {**OWN, **EDITED}.items() if not ONLY or a in ONLY}
T.TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
# W2CN1_SPLICE=address:arguments,...: calls of functions nobody has ported (or
# not whole), recorded for the test to put in their place; these must not
# touch the allocator or the generator (all but the first two of a recorded
# call are kept without their states)
T.FRONTIER = {int(a, 16): int(n) for a, n in (x.split(':') for x in os.environ.get('W2CN1_SPLICE', '').split(',') if x)}
T.LIGHT = set(T.FRONTIER)
T.FULL = 2
T.MORE = [a for a in OWN if a not in T.TARGETS] if T.FRONTIER else []

# a frame aligned to 8, down to its lowest saved register: w2trn_cases.py leaves
# out the 12 bytes of the exception record above the locals
_frame = T.frame


def frame(mc, fn, last):
    new = last not in T._depth
    n = _frame(mc, fn, last)
    if new and isinstance(n, list):
        n[0] += 12
    return n


T.frame = frame


def choose(calls, seen, froms):
    """few calls for all the branches: per function, again and again the one
    with the most edges not seen yet (the people's file makes millions of
    calls, and a record there is about 1 MB); only their edges count as seen"""
    want = {}
    for fn, lst in calls.items():
        s = seen.setdefault(fn, set())
        w = want[fn] = {}
        first = {}
        for i, c in enumerate(lst):
            if c is not None:
                first.setdefault(frozenset(c[1]), i)
        left = [(e, i, lst[i][2]) for e, i in first.items()]
        while left:
            left = [x for x in left if not x[0] <= s]
            if not left:
                break
            e, i, last = max(left, key=lambda x: (len(x[0] - s), -x[1]))
            s |= e
            w[i] = [True, last]
        if not s and lst and lst[0] is not None and (fn, None) not in froms:
            w[0] = [False, lst[0][2]]    # one block only
        if w:
            froms.add((fn, None))
        want[fn] = dict(sorted(w.items()))
    return want


T.choose = choose


# ---- calls made here, not by a step ----
def game(mc):
    return w0.processes(mc)[mc.u8(w0.GAME_ID)]


def on_game(addr, *args):
    return addr, lambda mc: (game(mc), args)


def start_date(i):
    """004efef0 as the league screen calls it (w2c_new.py, choose)"""
    def prepare(mc):
        g = w0.processes(mc)[mc.u8(w2c_new.RGM_ID)]
        x = mc.call(mc.u32(mc.u32(g + 0xc) + 0x24), [i], ecx=g + 0xc)[0]
        d, s = mc.alloc(0x10), mc.alloc(0x10)
        mc.call(0x0097ac30, [], ecx=s)
        mc.w32(s, w2c_new.STRING_VT)
        mc.write(d, struct.pack('<IHH', w2c_new.SHORT_DATE_VT, 0, 0x76c))
        return 0, (x, d, s)
    return w2c_new.START_DATE, prepare


def game_start(mc):
    g = w0.processes(mc)[mc.u8(w2c_new.RGM_ID)]
    x = mc.call(mc.u32(mc.u32(g + 0xc) + 0x24), [30], ecx=g + 0xc)[0]
    d = mc.alloc(0x10)
    mc.write(d, struct.pack('<IHH', w2c_new.SHORT_DATE_VT, 214, 2003))
    return game(mc), (30, d, mc.u32(x + 0xc))


CALLS = {
    'cmd4': [on_game(0x00440300), on_game(0x0043f750, 1), on_game(0x0043f750, 0)],
    'setup': [(w2c_new.GAME_START, game_start), on_game(0x0043e360, 1)] + [start_date(i) for i in (30, 0, 5, 12, 20, 40)],
}


class Step(int):
    """step 0, call j: the cases' names tell the calls apart"""
    def __format__(self, spec):
        return f'0x{self.call}'


def jump(uc, addr, size, to):
    uc.reg_write(UC_X86_REG_EIP, to)


_start = T.start


def start(st, keep=True):
    meta = st['meta']
    if 'prepare' not in meta:
        return _start(st, keep)
    mc = T.W.wt.to_vm(st)
    uc = mc.uc
    base = T.snap(mc) if keep else None
    ecx, args = meta['prepare'](mc)
    for name, r in T.W.REGS:
        if name != 'esp':
            uc.reg_write(r, 0)
    uc.reg_write(UC_X86_REG_FPCW, 0x027f)
    esp = machine.STACK + machine.STACK_SIZE - 0x100 - 4 * len(args) - 4
    for i, v in enumerate(args):
        mc.w32(esp + 4 + 4 * i, v)
    mc.w32(esp, machine.SENTINEL)
    uc.reg_write(UC_X86_REG_ESP, esp)
    uc.reg_write(UC_X86_REG_ECX, ecx)
    uc.hook_add(UC_HOOK_CODE, jump, 0x0043f81f, 0x0043f99a, 0x0043f99a)
    return mc, base


T.start = start

# a day with matches takes more than the 4e9 instructions w2trn_cases.py allows
_emu = unicorn.Uc.emu_start
unicorn.Uc.emu_start = lambda uc, a, b, timeout=0, count=0: _emu(uc, a, b, timeout, 0 if count == 4_000_000_000 else count)


def one(st, k, seen, froms, outd, out):
    calls = T.survey(st)
    want = T.choose(calls, seen, froms)
    out['counts'][k] = {f'{a:08x}': len(v) for a, v in calls.items() if v}
    del calls
    gc.collect()                  # the machines sit in cycles with their hooks
    T.record(st, k, want, outd, out)
    out['edges'] = {f'{fn:08x}': sorted(f'{a:08x}-{b:08x}' for a, b in s) for fn, s in seen.items()}
    gc.collect()
    print(f'{k}', 'done', {f'{a:08x}': len(v) for a, v in want.items() if v}, flush=True)
    with open(os.path.join(outd, 'index.json'), 'w') as f:
        json.dump(out, f, indent=1)


def main():
    save, steps = sys.argv[1], [int(a) for a in sys.argv[2].split(',')]
    stepd = os.path.join(gamevm.OUT, 'w2c', 'steps', save)
    outd = os.path.join(gamevm.OUT, 'w2cn1', save + ''.join(sys.argv[3:]))
    os.makedirs(outd, exist_ok=True)
    out = {'cases': {}, 'edges': {}, 'counts': {}}
    seen, froms = {}, set()
    files = sorted(x for x in os.listdir(stepd) if x.endswith('.cmgs'))
    st = gstate.empty()
    upto = -1
    for k in steps:
        for i in range(upto + 1, k + 1):
            h, pay = gstate.read(os.path.join(stepd, files[i]))
            gstate.apply(st, h, pay)
        upto = k
        if k == 0:
            only, T.TARGETS = T.TARGETS, None
            for j, (addr, prepare) in enumerate(CALLS[save]):
                if ONLY and addr not in ONLY:
                    continue
                # (the settings file's key is looked up in the first only)
                T.TARGETS = {a: a + OWN[a] - 1 for a in ([addr, 0x00998c60] if addr == 0x00440300 else [addr])}
                step = Step(0)
                step.call = j
                st['meta'] = {'callee': f'{addr:08x}', 'prepare': prepare}
                one(st, step, seen, froms, outd, out)
            T.TARGETS = only
            continue
        assert st['meta'].get('kind') == 'pre', st['meta']
        one(st, k, seen, froms, outd, out)


if __name__ == '__main__':
    main()
