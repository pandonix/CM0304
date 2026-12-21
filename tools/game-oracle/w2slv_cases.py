"""W2-SLV: the original's calls of 00678810 (a person's value, (kind,
other); ret 8) for the checks of src/game/game-day-slv.js
(docs/game-day.md, W2-SLV).

The original runs again from each 006a28a0 L2 pre record of
copy/game-oracle/w2steps/<save>/ listed (one pass over the records) to
the step's end. Each call of 00678810, from wherever it is made, is
recorded in copy/game-oracle/w2slv/<save>/:

  v<k>-<i>-pre.cmgs      the change from the step's pre record to the state
                         at the entry (meta: ecx, esp after the call, the
                         first eight stack words, the registers)
  v<k>-<i>-post.cmgs     the change from there to the state at its return
                         (meta: eax)
  s<k>-<function>-<i>-pre / -post   calls of the small functions in TARGETS
                         made while a 00678810 call is open (at most
                         MAX_PER per function and step)

index.json lists them, and `vcalls`: the targets of the indirect calls at
the call sites in SITES (00678810 and the small functions), with counts.
Only block hooks on the code of these functions and on the return
addresses of the open calls, and code hooks on the SITES instructions.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2slv_cases.py SAVE STEP,STEP,...
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamevm  # noqa: E402
import gstate  # noqa: E402
import machine  # noqa: E402
import w2ma_cases as W  # noqa: E402
from unicorn import UC_HOOK_BLOCK, UC_HOOK_CODE  # noqa: E402
from unicorn.x86_const import (UC_X86_REG_EAX, UC_X86_REG_EBX, UC_X86_REG_ECX, UC_X86_REG_EDX,  # noqa: E402
                               UC_X86_REG_ESP, UC_X86_REG_EIP, UC_X86_REG_FPCW)

SETUP = 0x006a28a0
FUNC, FEND = 0x00678810, 0x00678f0b
TARGETS = {0x00752b60: ('count-sum', 0x00752bc5), 0x0074fe00: ('count-with', 0x0074fe3e),
           0x007b5390: ('slot', 0x007b53b9), 0x007b4920: ('split', 0x007b49ed)}
MAX_PER = 6
# the indirect calls: site -> (register holding the object, vtable slot)
SITES = {0x0067893a: 0x1c, 0x00678a5a: 0x1c, 0x00678a8e: 0x1c, 0x00678ac7: 0x1c, 0x00678e5b: 0x164,
         0x00678e95: 0x164, 0x007b5392: 0x114, 0x007b4960: 0xcc, 0x007b4992: 0xcc, 0x00752b89: 0x24,
         0x0074fe19: 0x24}


def snap(mc):
    return gstate.freeze_files(mc.snapshot())


def main():
    save, steps = sys.argv[1], [int(a) for a in sys.argv[2].split(',')]
    stepd = os.path.join(gamevm.OUT, 'w2steps', save)
    outd = os.path.join(gamevm.OUT, 'w2slv', save)
    os.makedirs(outd, exist_ok=True)
    idx_path = os.path.join(outd, 'index.json')
    out = {'calls': {}, 'cases': {}, 'vcalls': {}}
    files = sorted(x for x in os.listdir(stepd) if x.endswith('.cmgs'))
    st = gstate.empty()
    upto = -1
    for k in steps:
        for i in range(upto + 1, k + 1):
            h, pay = gstate.read(os.path.join(stepd, files[i]))
            gstate.apply(st, h, pay)
        upto = k
        meta = st['meta']
        assert meta.get('kind') == 'pre' and meta['callee'] == f'{SETUP:08x}', meta
        mc = W.wt.to_vm(st)
        base = snap(mc)
        uc = mc.uc
        for name, r in W.REGS:
            if name != 'esp':
                uc.reg_write(r, meta['regs'][name])
        uc.reg_write(UC_X86_REG_FPCW, 0x027f)
        esp = meta['esp'] - 4
        W.w32(mc, esp, machine.SENTINEL)
        uc.reg_write(UC_X86_REG_ESP, esp)
        uc.reg_write(UC_X86_REG_ECX, meta['ecx'])
        ev = {}
        skip = [None]
        stack = []            # the open records: {'ra', 'sp', 'name', 'state', 'hook'}
        count = {}
        ncall = [0]

        def hook_entry(uc_, addr, size, _):
            if skip[0] == addr:
                skip[0] = None
                return
            if addr == FUNC:
                if stack:
                    return            # (no nesting seen; a nested call is part of the open one)
                ev['e'] = 'enter'
                uc_.emu_stop()
            elif addr in TARGETS and stack and stack[0]['fn'] == FUNC:
                if count.get(addr, 0) >= MAX_PER:
                    return
                ev['e'] = 'enter'
                uc_.emu_stop()

        def hook_ra(uc_, addr, size, _):
            if stack and addr == stack[-1]['ra'] and uc_.reg_read(UC_X86_REG_ESP) >= stack[-1]['sp']:
                ev['e'] = 'return'
                uc_.emu_stop()

        def hook_site(uc_, addr, size, _):
            if not stack:
                return
            slot = SITES[addr]
            # call dword ptr [reg + slot]: the vtable is in eax or edx; read it from the instruction
            ins = bytes(uc_.mem_read(addr, size))
            reg = (ins[1] & 7)
            rr = {0: UC_X86_REG_EAX, 1: UC_X86_REG_ECX, 2: UC_X86_REG_EDX, 3: UC_X86_REG_EBX}[reg]
            tgt = W.r32(mc, (uc_.reg_read(rr) + slot) & 0xffffffff)
            key = f'{addr:08x}->{tgt:08x}'
            out['vcalls'][key] = out['vcalls'].get(key, 0) + 1

        hooks = [uc.hook_add(UC_HOOK_BLOCK, hook_entry, None, FUNC, FUNC)]
        for a in TARGETS:
            hooks.append(uc.hook_add(UC_HOOK_BLOCK, hook_entry, None, a, a))
        for a in SITES:
            hooks.append(uc.hook_add(UC_HOOK_CODE, hook_site, None, a, a))
        pc = SETUP
        while True:
            ev.clear()
            mc.fault = None
            uc.emu_start(pc, machine.SENTINEL, count=2_000_000_000)
            if mc.fault:
                raise RuntimeError(mc.fault)
            pc = uc.reg_read(UC_X86_REG_EIP)
            if pc == machine.SENTINEL:
                break
            if 'e' not in ev:
                continue
            e = ev['e']
            sp = uc.reg_read(UC_X86_REG_ESP)
            regs = {n: uc.reg_read(r) for n, r in W.REGS}
            if e == 'enter':
                if pc == FUNC:
                    name = f'v{k}-{ncall[0]}'
                    ncall[0] += 1
                    out['calls'][name] = {'step': k, 'ra': f'{W.r32(mc, sp):08x}'}
                else:
                    i = count.get(pc, 0)
                    count[pc] = i + 1
                    name = f's{k}-{pc:08x}-{i}'
                    out['cases'][name] = {'step': k, 'fn': f'{pc:08x}', 'call': stack[0]['name']}
                s1 = snap(mc)
                h, pay = gstate.record(base, s1, {'kind': 'pre', 'case': name, 'step': k, 'ecx': regs['ecx'],
                                                  'esp': sp + 4, 'args': [W.r32(mc, sp + 4 + 4 * j) for j in range(8)],
                                                  'regs': regs})
                gstate.write(os.path.join(outd, f'{name}-pre.cmgs'), h, pay)
                ra = W.r32(mc, sp)
                hk = uc.hook_add(UC_HOOK_BLOCK, hook_ra, None, ra, ra)
                # a block already translated would not see a hook added now
                uc.ctl_remove_cache(ra, ra + 1)
                stack.append({'ra': ra, 'sp': sp + 4, 'name': name, 'state': s1, 'hook': hk, 'fn': pc})
                skip[0] = pc
            elif e == 'return':
                oc = stack.pop()
                uc.hook_del(oc['hook'])
                end = snap(mc)
                h, pay = gstate.record(oc['state'], end, {'kind': 'post', 'case': oc['name'], 'eax': regs['eax']})
                gstate.write(os.path.join(outd, f"{oc['name']}-post.cmgs"), h, pay)
                tgt = out['calls'] if oc['fn'] == FUNC else out['cases']
                tgt[oc['name']]['eax'] = regs['eax']
        assert not stack, [x['name'] for x in stack]
        for hb in hooks:
            uc.hook_del(hb)
        print(k, 'done', ncall[0], flush=True)
        del mc
        json.dump(out, open(idx_path, 'w'), indent=1)


if __name__ == '__main__':
    main()
