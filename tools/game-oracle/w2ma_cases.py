"""W2-MA: the calls of MATCH::after_match 008ddb30 inside save 222's day,
for the match adapter (docs/game-day.md, W2-MA).

008ddb30 is reached only through 0061a120 (the post-match step of
play_fixture), which the day records as one L2 step per match (pre records
145, 273, 337, 401 of copy/game-oracle/w2steps/222). Those steps stop
later, at functions nobody ported, so the steps alone do not check the
adapter's 008ddb30. Here the original runs again from each step's pre
record up to the entry of 008ddb30, then that call to its return:

  a<k>   the call as the day makes it (k = the 0061a120 step's pre record)

Each case is two CMGS records (gstate.py) in copy/game-oracle/w2ma/:
<name>-pre.cmgs, the change from the step's pre record to the state at the
entry of 008ddb30 (meta: ecx, esp at the call, args, regs), and
<name>-post.cmgs, the change from there to the state after the call (meta:
eax). index.json lists the functions each call entered.
src/test/game-day-ma.test.js runs the adapter from each pre and compares
with its post.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2ma_cases.py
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
OUTD = os.path.join(gamevm.OUT, 'w2ma')
PRES = [145, 273, 337, 401]
SETUP_PRES = [137, 265, 329, 393]
CALLER = 0x0061a120
FUNC = 0x008ddb30
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
FUNCS = os.path.join(ROOT, 'copy', 're', 'cm0304-4.1.5-chs', 'export', 'functions.tsv')
REGS = (('eax', UC_X86_REG_EAX), ('ebx', UC_X86_REG_EBX), ('ecx', UC_X86_REG_ECX), ('edx', UC_X86_REG_EDX),
        ('esi', UC_X86_REG_ESI), ('edi', UC_X86_REG_EDI), ('ebp', UC_X86_REG_EBP), ('esp', UC_X86_REG_ESP))


def w32(mc, a, v):
    mc.uc.mem_write(a, struct.pack('<I', v & 0xffffffff))


def r32(mc, a):
    return struct.unpack('<I', bytes(mc.uc.mem_read(a, 4)))[0]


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


def main():
    os.makedirs(OUTD, exist_ok=True)
    entries = {int(line.split('\t')[0], 16) for line in open(FUNCS) if not line.startswith('entry')}
    out = {'cases': {}}
    for k in PRES:
        st = load(k)
        meta = st['meta']
        assert meta.get('kind') == 'pre' and meta['callee'] == f'{CALLER:08x}', meta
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
        run_to(mc, CALLER, FUNC)
        at = {name: uc.reg_read(r) for name, r in REGS}
        ra = r32(mc, at['esp'])
        name = f'a{k}'
        cur = snap(mc)
        h, pay = gstate.record(base, cur, {'kind': 'pre', 'case': name, 'step': k, 'ecx': at['ecx'],
                                           'esp': at['esp'] + 4, 'args': [], 'regs': at})
        gstate.write(os.path.join(OUTD, f'{name}-pre.cmgs'), h, pay)
        calls = {}

        def hook(uc_, addr, size, _):
            if addr in entries:
                calls[addr] = calls.get(addr, 0) + 1
        hb = uc.hook_add(UC_HOOK_BLOCK, hook)
        run_to(mc, FUNC, ra)
        uc.hook_del(hb)
        eax = uc.reg_read(UC_X86_REG_EAX)
        end = snap(mc)
        h, pay = gstate.record(cur, end, {'kind': 'post', 'case': name, 'eax': eax})
        gstate.write(os.path.join(OUTD, f'{name}-post.cmgs'), h, pay)
        out['cases'][name] = {'step': k, 'eax': eax, 'ecx': at['ecx'],
                              'calls': {f'{a:08x}': n for a, n in sorted(calls.items())}}
        print(name, hex(at['ecx']), hex(eax), len(calls), 'functions', flush=True)
        del mc
    # the set-up 008e97c0 (build from the database): its own L2 steps (pre
    # records 137, 265, 329, 393); only the functions it enters are listed
    # (for sizing the port), nothing is recorded
    out['setup'] = {}
    for k in SETUP_PRES:
        st = load(k)
        meta = st['meta']
        assert meta.get('kind') == 'pre' and meta['callee'] == '008e97c0', meta
        mc = wt.to_vm(st)
        uc = mc.uc
        for name, r in REGS:
            if name != 'esp':
                uc.reg_write(r, meta['regs'][name])
        uc.reg_write(UC_X86_REG_FPCW, 0x027f)
        esp = meta['esp'] - 4
        w32(mc, esp, machine.SENTINEL)
        uc.reg_write(UC_X86_REG_ESP, esp)
        uc.reg_write(UC_X86_REG_ECX, meta['ecx'])
        calls = {}

        def hook2(uc_, addr, size, _):
            if addr in entries:
                calls[addr] = calls.get(addr, 0) + 1
        hb = uc.hook_add(UC_HOOK_BLOCK, hook2)
        run_to(mc, 0x008e97c0, machine.SENTINEL)
        uc.hook_del(hb)
        out['setup'][f's{k}'] = {f'{a:08x}': n for a, n in sorted(calls.items())}
        print(f's{k}', len(calls), 'functions', flush=True)
        del mc
    json.dump(out, open(os.path.join(OUTD, 'index.json'), 'w'), indent=1)


if __name__ == '__main__':
    main()
