"""W2-FX: the calls of the fixture function 007b31a0 inside save 222's day,
for its port (docs/game-day.md, W2-FX).

007b31a0 is reached only through play_fixture 0061a7e0 (00616980 ->
007b4840), whose four steps (pre records 128, 260, 324, 388 of
copy/game-oracle/w2steps/222) stop later at the match engine, so the
steps alone do not check it. Here the original runs again from each
step's pre record up to the entry of 007b31a0, then that call to its
return:

  s<k>       the call as the day makes it (k = the step's pre record)
  s<k>-<v>   the same call with an input changed (VARIANTS below), for
             branches the day does not take

Each case is two CMGS records (gstate.py) in copy/game-oracle/w2fx/:
<name>-pre.cmgs, the change from the step's pre record to the state at
the entry of 007b31a0 (meta: ecx, esp at the call, args, regs), and
<name>-post.cmgs, the change from there to the state after the call
(meta: eax). index.json lists each case's blocks of 007b31a0 that ran and
the functions it entered (for the branch account).
src/test/game-day-fx.test.js runs our port from each pre and compares with
its post.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2fx_cases.py
"""
import json
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamevm  # noqa: E402
import gstate  # noqa: E402
import machine  # noqa: E402
import w1d_trace as wt  # noqa: E402
from unicorn import UC_HOOK_BLOCK  # noqa: E402
from unicorn.x86_const import (UC_X86_REG_EAX, UC_X86_REG_ECX, UC_X86_REG_ESP, UC_X86_REG_EIP,  # noqa: E402
                               UC_X86_REG_EBX, UC_X86_REG_ESI, UC_X86_REG_EDI, UC_X86_REG_EBP,
                               UC_X86_REG_EDX, UC_X86_REG_FPCW)

STEPS = os.path.join(gamevm.OUT, 'w2steps', '222')
OUTD = os.path.join(gamevm.OUT, 'w2fx')
PRES = [128, 260, 324, 388]
FUNC, FEND = 0x007b31a0, 0x007b43fc
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
FUNCS = os.path.join(ROOT, 'copy', 're', 'cm0304-4.1.5-chs', 'export', 'functions.tsv')


def w32(mc, a, v):
    mc.uc.mem_write(a, struct.pack('<I', v & 0xffffffff))


def r32(mc, a):
    return struct.unpack('<I', bytes(mc.uc.mem_read(a, 4)))[0]


def w16(mc, a, v):
    mc.uc.mem_write(a, struct.pack('<H', v & 0xffff))


def w8(mc, a, v):
    mc.uc.mem_write(a, bytes([v & 0xff]))


# input changes at the entry of 007b31a0; t = this (the fixture; the out
# pointer is FIXTURE + 0x54). The clubs are t+0x10 (home) and t+0x18
# (away); a club's ground (0074d2e0) is its +0x1c unless byte +0x24 is set.
def ground(mc, c):
    return 0 if mc.uc.mem_read(c + 0x24, 1)[0] else r32(mc, c + 0x1c)


def both(f):
    return lambda mc, t: [f(mc, r32(mc, t + o)) for o in (0x10, 0x18)]


def flip_a3(mc, c):
    g = ground(mc, c)
    if g:
        w8(mc, g + 0xa3, mc.uc.mem_read(g + 0xa3, 1)[0] ^ 1)


VARIANTS = {
    'nocomp': lambda mc, t: w32(mc, t + 4, 0),          # no competition object
    'flagc': lambda mc, t: w8(mc, t + 0xc, 1),          # byte +0xc set
    'nostad': lambda mc, t: w32(mc, t + 8, 0),          # no stadium (+8)
    'nohome': lambda mc, t: w32(mc, t + 0x10, 0),       # no home club: 30000
    'noarg': None,                                      # the out pointer 0
    # clubs' +0x20 (the f14 path; 2 also the clamps of the factors)
    'home20': lambda mc, t: w32(mc, r32(mc, t + 0x10) + 0x20, 1),
    'home20b': lambda mc, t: w32(mc, r32(mc, t + 0x10) + 0x20, 2),
    'away20': lambda mc, t: w32(mc, r32(mc, t + 0x18) + 0x20, 2),
    # the home club's +0x30 made the competition (the derby part)
    'derby': lambda mc, t: w32(mc, r32(mc, t + 0x10) + 0x30, r32(mc, t + 4)),
    # the fixture's kind byte +0x4f
    'kind3': lambda mc, t: w8(mc, t + 0x4f, 3),
    'kind4': lambda mc, t: w8(mc, t + 0x4f, 4),
    'kind5': lambda mc, t: w8(mc, t + 0x4f, 5),
    'kind7': lambda mc, t: w8(mc, t + 0x4f, 7),
    'kind8': lambda mc, t: w8(mc, t + 0x4f, 8),
    'kind9': lambda mc, t: w8(mc, t + 0x4f, 9),
    # the grounds' byte +0xa3 flipped; no grounds (byte +0x24 set)
    'a3': both(flip_a3),
    'a3c': lambda mc, t: (both(flip_a3)(mc, t), w8(mc, t + 0xc, 1)),
    'nogr': both(lambda mc, c: w8(mc, c + 0x24, 1)),
    'nogrc': lambda mc, t: (both(lambda mc2, c: w8(mc2, c + 0x24, 1))(mc, t), w8(mc, t + 0xc, 1)),
    # the clubs' level words +0x48
    'lvlhi': both(lambda mc, c: w16(mc, c + 0x48, 0x1a00)),
    'lvllo': both(lambda mc, c: w16(mc, c + 0x48, 0x300)),
    'awayhi': lambda mc, t: (w16(mc, r32(mc, t + 0x10) + 0x48, 0x800), w16(mc, r32(mc, t + 0x18) + 0x48, 0x1900)),
    'homehi': lambda mc, t: (w16(mc, r32(mc, t + 0x10) + 0x48, 0x1900), w16(mc, r32(mc, t + 0x18) + 0x48, 0x700)),
    # the competition's word +0x60; a small and a big stadium
    'comp60': lambda mc, t: w16(mc, r32(mc, t + 4) + 0x60, 0x14),
    'comp60s': lambda mc, t: w16(mc, r32(mc, t + 4) + 0x60, 3),
    'smallst': lambda mc, t: w32(mc, r32(mc, t + 8) + 0x28, 0x400),
    'bigst': lambda mc, t: w32(mc, r32(mc, t + 8) + 0x28, 0x20000),
}


def load(k):
    st = gstate.empty()
    for x in sorted(x for x in os.listdir(STEPS) if x.endswith('.cmgs'))[:k + 1]:
        h, pay = gstate.read(os.path.join(STEPS, x))
        gstate.apply(st, h, pay)
    return st


def snap(mc):
    return gstate.freeze_files(mc.snapshot())


def run_to(mc, pc, stop):
    uc = mc.uc
    while True:
        mc.fault = None
        uc.emu_start(pc, stop, count=1_000_000_000)
        if mc.fault:
            raise RuntimeError(mc.fault)
        pc = uc.reg_read(UC_X86_REG_EIP)
        if pc == stop:
            return


REGS = (('eax', UC_X86_REG_EAX), ('ebx', UC_X86_REG_EBX), ('ecx', UC_X86_REG_ECX), ('edx', UC_X86_REG_EDX),
        ('esi', UC_X86_REG_ESI), ('edi', UC_X86_REG_EDI), ('ebp', UC_X86_REG_EBP), ('esp', UC_X86_REG_ESP))


def main():
    os.makedirs(OUTD, exist_ok=True)
    entries = {int(line.split('\t')[0], 16) for line in open(FUNCS) if not line.startswith('entry')}
    out = {'cases': {}}
    for k in PRES:
        st = load(k)
        meta = st['meta']
        assert meta.get('kind') == 'pre' and meta['callee'] == '0061a7e0', meta
        base = None
        mc = wt.to_vm(st)
        base = snap(mc)
        uc = mc.uc
        regs = meta['regs']
        for name, r in REGS:
            if name != 'esp':
                uc.reg_write(r, regs[name])
        uc.reg_write(UC_X86_REG_FPCW, 0x027f)
        esp = meta['esp'] - 4
        w32(mc, esp, machine.SENTINEL)
        uc.reg_write(UC_X86_REG_ESP, esp)
        run_to(mc, 0x0061a7e0, FUNC)
        at = {name: uc.reg_read(r) for name, r in REGS}
        entry = mc.snapshot()
        ra = r32(mc, at['esp'])
        for v in ['plain'] + list(VARIANTS):
            name = f's{k}' if v == 'plain' else f's{k}-{v}'
            mc.restore(entry)
            uc.ctl_flush_tb()
            for n, r in REGS:
                uc.reg_write(r, at[n])
            arg = r32(mc, at['esp'] + 4)
            if v == 'noarg':
                arg = 0
                w32(mc, at['esp'] + 4, 0)
            elif v != 'plain':
                VARIANTS[v](mc, at['ecx'])
            cur = snap(mc)
            h, pay = gstate.record(base, cur, {'kind': 'pre', 'case': name, 'step': k, 'ecx': at['ecx'],
                                               'esp': at['esp'] + 4, 'args': [arg], 'regs': at})
            gstate.write(os.path.join(OUTD, f'{name}-pre.cmgs'), h, pay)
            blocks, calls = set(), {}

            def hook(uc_, addr, size, _):
                if 0x007b2350 <= addr < FEND:      # 007b31a0, 007b25c0, 007b2350
                    blocks.add(addr)
                if addr in entries:
                    calls[addr] = calls.get(addr, 0) + 1
            hb = uc.hook_add(UC_HOOK_BLOCK, hook)
            try:
                run_to(mc, FUNC, ra)
            except Exception as e:          # the variant made the original fault: left out
                uc.hook_del(hb)
                os.remove(os.path.join(OUTD, f'{name}-pre.cmgs'))
                print(name, 'fault', str(e)[:80], flush=True)
                continue
            uc.hook_del(hb)
            eax = uc.reg_read(UC_X86_REG_EAX)
            end = snap(mc)
            h, pay = gstate.record(cur, end, {'kind': 'post', 'case': name, 'eax': eax})
            gstate.write(os.path.join(OUTD, f'{name}-post.cmgs'), h, pay)
            out['cases'][name] = {'step': k, 'eax': eax, 'arg': arg,
                                  'blocks': [f'{b:08x}' for b in sorted(blocks)],
                                  'calls': {f'{a:08x}': n for a, n in sorted(calls.items())}}
            print(name, hex(eax), len(blocks), 'blocks', len(calls), 'functions', flush=True)
        del mc
    json.dump(out, open(os.path.join(OUTD, 'index.json'), 'w'), indent=1)


if __name__ == '__main__':
    main()
