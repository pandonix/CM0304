"""W2C-N4: the original's calls of the functions of src/game/game-new-n4.js
(the new game: the competitions told apart by their names, the ready-made
tactics), for src/test/game-new-n4.test.js (docs/game-w2c.md, section 17).
The recorder is w2trn_cases.py's; the steps are inner calls of the new game's
recording (copy/game-oracle/w2c/steps/setup), in ascending order; the calls go
to copy/game-oracle/w2cn4/SAVE.

    MallocLargeCache=0 heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2cn4_cases.py setup STEP,STEP,... [TAG]
(a TAG goes behind SAVE in the folder's name: another part of the same recording)

    ... w2cn4_cases.py units       units.bin: what 00979850 gives for each of
        the 65,536 units, with the game's own msvcr71.dll behind it (its
        towupper, and its wcscoll on made texts against the stand-in the
        recordings use: both must be what the "C" locale gives)
    ... w2cn4_cases.py made STEP   made.json: 0097c380 without regard to
        capitals on 3,000 made pairs of texts, one after another from the
        state before STEP (a call of it)
"""
import gc
import hashlib
import json
import os
import random
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import unicorn  # noqa: E402
from unicorn.x86_const import UC_X86_REG_EAX  # noqa: E402
import gamevm  # noqa: E402
import gstate  # noqa: E402
import w2trn_cases as T  # noqa: E402

# function -> its size in bytes
OWN = {
    0x00404750: 36, 0x00406560: 11759, 0x006a5e90: 359, 0x006a7de0: 351, 0x006a8590: 819, 0x0072b240: 2335,
    0x0072e410: 240, 0x0074bbd0: 149, 0x0074c460: 616, 0x0074cb60: 646, 0x0074ce80: 789, 0x00775bf0: 383,
    0x008becc0: 206, 0x008c1650: 840, 0x008c19a0: 326, 0x00979850: 183, 0x0097c030: 178}
# ported before, a path added (game-matchday.js)
EDITED = {0x0097c380: 878}
# W2CN4_ONLY=address,...: only these functions
ONLY = {int(x, 16) for x in os.environ.get('W2CN4_ONLY', '').split(',') if x}
T.SIZES = SIZES = {a: n for a, n in {**OWN, **EDITED}.items() if not ONLY or a in ONLY}
T.TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
# W2CN4_SPLICE=address:arguments,...: calls of functions nobody has ported (or
# not whole), recorded for the test to put in their place; these must not
# touch the allocator or the generator (all but the first two of a recorded
# call are kept without their states)
T.FRONTIER = {int(a, 16): int(n) for a, n in (x.split(':') for x in os.environ.get('W2CN4_SPLICE', '').split(',') if x)}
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
    with the most edges not seen yet (the names are searched some
    ten thousand times); only their edges count as seen"""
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

# a day with matches takes more than the 4e9 instructions w2trn_cases.py allows
_emu = unicorn.Uc.emu_start
unicorn.Uc.emu_start = lambda uc, a, b, timeout=0, count=0: _emu(uc, a, b, timeout, 0 if count == 4_000_000_000 else count)


def units():
    from unicorn import UC_ARCH_X86, UC_MODE_32, Uc
    from unicorn.x86_const import UC_X86_REG_ESP
    from oracle_lib import EXES
    from pe import PE
    exe = PE(EXES['4.1.5']['exe'])
    dll = PE(os.path.join(gamevm.OUT, '..', 'cm0304-4.1.0-from-iso', 'install', 'msvcr71.dll'))
    uc = Uc(UC_ARCH_X86, UC_MODE_32)
    for pe in (exe, dll):
        img = bytes(pe.image())
        uc.mem_map(pe.image_base, (len(img) + 0xfff) & ~0xfff)
        uc.mem_write(pe.image_base, img)
    img, b = bytes(dll.image()), dll.image_base

    def u(a):
        return struct.unpack_from('<I', img, a)[0]
    names = u(0x3c) + 24 + 96
    d = u(names)
    exp = {}
    for i in range(u(d + 24)):
        p = u(u(d + 32) + 4 * i)
        exp[img[p:img.index(b'\0', p)]] = b + u(u(d + 28) + 4 * struct.unpack_from('<H', img, u(d + 36) + 2 * i)[0])
    uc.mem_map(0x20000000, 0x10000)
    uc.mem_write(0x00ab5144, struct.pack('<I', exp[b'towupper']))
    # its per-thread data (7c349636): only the locale's place in it is read,
    # the "C" one the DLL starts with
    uc.mem_write(0x20003000, struct.pack('<26I', *[0] * 25, struct.unpack('<I', uc.mem_read(0x7c38ef44, 4))[0]))
    uc.mem_write(0x7c349636, b'\xb8' + struct.pack('<I', 0x20003000) + b'\xc3')

    def call(fn, *args):
        uc.mem_write(0x20008000, struct.pack(f'<{len(args) + 1}I', 0x20000ff0, *args))
        uc.reg_write(UC_X86_REG_ESP, 0x20008000)
        uc.emu_start(fn, 0x20000ff0)
        return uc.reg_read(UC_X86_REG_EAX)
    out = [call(0x00979850, c) for c in range(0x10000)]
    assert max(out) < 0x10000
    outd = os.path.join(gamevm.OUT, 'w2cn4')
    os.makedirs(outd, exist_ok=True)
    with open(os.path.join(outd, 'units.bin'), 'wb') as f:
        f.write(struct.pack('<65536H', *out))
    rnd = random.Random(4)
    for _ in range(5000):
        x = [rnd.choice(POOL) for _ in range(rnd.randrange(6))]
        y = x[:] if rnd.random() < .3 else [rnd.choice(POOL) for _ in range(rnd.randrange(6))]
        uc.mem_write(0x20001000, struct.pack(f'<{len(x) + 1}H', *x, 0))
        uc.mem_write(0x20002000, struct.pack(f'<{len(y) + 1}H', *y, 0))
        r = call(exp[b'wcscoll'], 0x20001000, 0x20002000)
        r -= (r >> 31) << 32
        assert (r > 0) - (r < 0) == (x > y) - (x < y), (x, y, r)
    print('units.bin; changed', sum(1 for c, v in enumerate(out) if c != v), '; wcscoll: 5000 pairs as the stand-in')


# units for made texts: letters of both cases, Latin-1 with its two signs
# between the letters, some above 0xff
POOL = [0x20, 0x2e, 0x41, 0x42, 0x5a, 0x5b, 0x60, 0x61, 0x62, 0x7a, 0x7b, 0x7f, 0x80, 0x9a, 0x9f, 0xc0, 0xd7, 0xdd, 0xde, 0xdf,
        0xe0, 0xe9, 0xf6, 0xf7, 0xf8, 0xfd, 0xfe, 0xff, 0x100, 0x101, 0x178, 0x430, 0x4e2d, 0x8036, 0xff41, 0xffff]


def made(step):
    st = gstate.empty()
    stepd = os.path.join(gamevm.OUT, 'w2c', 'steps', 'setup')
    for i in range(step + 1):
        h, pay = gstate.read(os.path.join(stepd, f'{i:04d}.cmgs'))
        gstate.apply(st, h, pay)
    assert st['meta']['callee'] == '0097c380'
    rnd = random.Random(3)
    mc, _ = T.start(st, False)
    uc = mc.uc
    esp = st['meta']['esp'] - 4
    at = esp - 0x4000
    regs = {r: uc.reg_read(r) for _, r in T.W.REGS}
    rows = []

    def put(p, units):                    # a STRING, its node, its text
        uc.mem_write(p, struct.pack('<III', 0x00ab53f8, p + 0x10, 0) + bytes(4)
                     + struct.pack('<HHHHI', 1, 0, len(units), len(units) + 1, p + 0x20) + bytes(4)
                     + struct.pack(f'<{len(units) + 1}H', *units, 0))
    for _ in range(3000):
        pool = rnd.sample(POOL, rnd.choice([2, 3, 6, len(POOL)]))
        x = [rnd.choice(pool) for _ in range(rnd.randrange(1, 24))]
        if rnd.random() < .6:
            i = rnd.randrange(len(x))
            y = [v ^ 0x20 if rnd.random() < .4 else v for v in x[i:i + rnd.randrange(1, 6)]]
            y = [v or 0x20 for v in y]
        else:
            y = [rnd.choice(pool) for _ in range(rnd.randrange(4))]
        frm = rnd.randrange(len(x) + 1) if rnd.random() < .3 else 0
        put(at, x)
        put(at + 0x100, y)
        for r, v in regs.items():
            uc.reg_write(r, v)
        uc.reg_write(T.UC_X86_REG_ESP, esp)
        uc.reg_write(T.UC_X86_REG_ECX, at)
        uc.mem_write(esp, struct.pack('<IIII', T.machine.SENTINEL, at + 0x100, frm, 0))
        mc.fault = None
        uc.emu_start(0x0097c380, T.machine.SENTINEL)
        if mc.fault:
            raise RuntimeError(mc.fault)
        rows.append([x, y, frm, uc.reg_read(UC_X86_REG_EAX)])
    s = mc.snapshot()
    with open(os.path.join(gamevm.OUT, 'w2cn4', 'made.json'), 'w') as f:
        json.dump({'step': step, 'at': at, 'rows': rows, 'brk': s['brk'], 'live': s['live'], 'rand': s['rand'],
                   'heap': hashlib.sha256(bytes(s['mem']['heap'])).hexdigest()}, f)
    print('made.json: found', sum(1 for r in rows if r[3] != 0xffffffff), 'of', len(rows))


def main():
    if sys.argv[1] == 'units':
        return units()
    if sys.argv[1] == 'made':
        return made(int(sys.argv[2]))
    save, steps = sys.argv[1], [int(a) for a in sys.argv[2].split(',')]
    stepd = os.path.join(gamevm.OUT, 'w2c', 'steps', save)
    outd = os.path.join(gamevm.OUT, 'w2cn4', save + ''.join(sys.argv[3:]))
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
        assert st['meta'].get('kind') == 'pre', st['meta']
        calls = T.survey(st)
        want = T.choose(calls, seen, froms)
        out['counts'][k] = {f'{a:08x}': len(v) for a, v in calls.items() if v}
        del calls
        gc.collect()                  # the machines sit in cycles with their hooks
        T.record(st, k, want, outd, out)
        out['edges'] = {f'{fn:08x}': sorted(f'{a:08x}-{b:08x}' for a, b in s) for fn, s in seen.items()}
        gc.collect()
        print(k, 'done', {f'{a:08x}': len(v) for a, v in want.items() if v}, flush=True)
        with open(os.path.join(outd, 'index.json'), 'w') as f:
            json.dump(out, f, indent=1)


if __name__ == '__main__':
    main()
