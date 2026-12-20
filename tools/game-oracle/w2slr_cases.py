"""W2-SLR: the original's calls of the shortlist rebuild 0069de10 under
SHORTLIST_MAN's hourly pass 006a28a0 (its L2 steps), for the checks of
src/game/game-day-slr.js (docs/game-day.md, W2-SLR).

The original runs again from each 006a28a0 L2 pre record of
copy/game-oracle/w2steps/<save>/ (one pass over the records). For each
call of 0069de10 (entered from 006a1840) it records, in
copy/game-oracle/w2slr/<save>/:

  r<k>-<i>-pre.cmgs      the change from the step's pre record to the state
                         at the entry of 0069de10 (meta: ecx, esp after the
                         call, the first eight stack words, the registers)
  r<k>-<i>-stop.cmgs     the change from there to the state at the first of
                         the STOPS addresses reached in it (the places the
                         port stops; meta: the address, esp), or
  r<k>-<i>-post.cmgs     to the state at its return when no stop is reached
                         (meta: eax)
  r<k>-<i>-c<j>-pre / -post.cmgs   each call 0069de10 makes (directly) of a
                         function not in PORTS_FILE before the stop (the
                         frontier), entry and return (meta: eax)
  s<k>-<function>-<i>-pre / -post  the calls 0069de10 makes of the small
                         functions in TARGETS (at most MAX_PER per step)

index.json lists them. PORTS_FILE: one hex address per line (the ports the
runner registers: w2s_steps.js --list-ports). Only block hooks on 0069de10's
own code and on the entries of the functions recorded are used (no hook on
the rest of the day's code).

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2slr_cases.py PORTS_FILE SAVE STEP,STEP,...
"""
import json
import os
import sys

from capstone import Cs, CS_ARCH_X86, CS_MODE_32

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamevm  # noqa: E402
import gstate  # noqa: E402
import machine  # noqa: E402
import w2ma_cases as W  # noqa: E402
from unicorn import UC_HOOK_BLOCK  # noqa: E402
from unicorn.x86_const import UC_X86_REG_EAX, UC_X86_REG_ECX, UC_X86_REG_ESP, UC_X86_REG_EIP, UC_X86_REG_FPCW  # noqa: E402

SETUP = 0x006a28a0
FUNC, END = 0x0069de10, 0x006a15b4
RA = 0x006a18dc                     # the return address in 006a1840
# the addresses where src/game/game-day-slr.js stops inside 0069de10
STOPS = {0x006a033d, 0x0069f919, 0x006a0a1d}
TARGETS = {
    0x00650690: 'date-le', 0x00755c40: 'first-1', 0x00755be0: 'first-3',
    0x00754400: 'b134', 0x00425230: 'str-dtor', 0x00678490: 'levels',
    0x00752bd0: 'people', 0x0075ee30: 'p68', 0x00678210: 'search-flags',
    0x0076b650: 'pl-vf50', 0x00769e90: 'pl-vf16c', 0x00763e60: 'mark25', 0x00763e70: 'mark26', 0x007852e0: 'set20',
}
MAX_PER = 3


def snap(mc):
    return gstate.freeze_files(mc.snapshot())


def direct_callees(mc):
    """the targets of the call instructions in 0069de10's code"""
    code = bytes(mc.uc.mem_read(FUNC, END - FUNC))
    out = set()
    for ins in Cs(CS_ARCH_X86, CS_MODE_32).disasm(code, FUNC):
        if ins.mnemonic == 'call' and ins.op_str.startswith('0x'):
            out.add(int(ins.op_str, 16))
    return out


def main():
    ports_file, save, steps = sys.argv[1], sys.argv[2], [int(a) for a in sys.argv[3].split(',')]
    ported = {int(x, 16) for x in open(ports_file).read().split()}
    stepd = os.path.join(gamevm.OUT, 'w2steps', save)
    outd = os.path.join(gamevm.OUT, 'w2slr', save)
    os.makedirs(outd, exist_ok=True)
    idx_path = os.path.join(outd, 'index.json')
    out = {'calls': {}, 'cases': {}}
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
        callees = direct_callees(mc)
        # the stack probe and _ftol are inline in the ports
        frontier = {a for a in callees if a not in ported and a not in (0x00a40180, 0x00a40030)}
        hooked = sorted(frontier | (set(TARGETS) & callees))
        ev = {}
        skip = [None]
        cur = {'call': None}          # the open 0069de10 call
        count = {}

        def in_call(uc_):
            c = cur['call']
            return c is not None

        def hook_fn(uc_, addr, size, _):
            if skip[0] == addr:
                skip[0] = None
                return
            sp = uc_.reg_read(UC_X86_REG_ESP)
            c = cur['call']
            if addr == FUNC and c is None:
                ev['e'] = 'enter'
                uc_.emu_stop()
                return
            if c is None:
                return
            oc = c.get('open')
            if oc is not None:
                if addr == oc['ra'] and sp >= oc['sp']:
                    ev['e'] = 'exit-callee'
                    uc_.emu_stop()
                return
            if addr in STOPS and not c['stopped']:
                ev['e'] = 'stop'
                uc_.emu_stop()

        def hook_ra(uc_, addr, size, _):
            c = cur['call']
            if c is not None and uc_.reg_read(UC_X86_REG_ESP) >= c['sp_after']:
                ev['e'] = 'return'
                uc_.emu_stop()

        def hook_callee(uc_, addr, size, _):
            if skip[0] == addr:
                skip[0] = None
                return
            c = cur['call']
            if c is None or c.get('open') is not None:
                return
            sp = uc_.reg_read(UC_X86_REG_ESP)
            ra = W.r32(mc, sp)
            if not (FUNC <= ra < END):
                return
            if addr in frontier and c['stopped']:
                return
            ev['e'] = 'callee'
            uc_.emu_stop()

        hooks = [uc.hook_add(UC_HOOK_BLOCK, hook_fn, None, FUNC, END - 1),
                 uc.hook_add(UC_HOOK_BLOCK, hook_ra, None, RA, RA)]
        for a in hooked:
            hooks.append(uc.hook_add(UC_HOOK_BLOCK, hook_callee, None, a, a))
        pc = SETUP
        ncall = 0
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
            if os.environ.get('SLR_DEBUG'):
                print('ev', e, hex(pc), flush=True)
            sp = uc.reg_read(UC_X86_REG_ESP)
            regs = {n: uc.reg_read(r) for n, r in W.REGS}
            if e == 'enter':
                name = f'r{k}-{ncall}'
                ncall += 1
                s0 = snap(mc)
                h, pay = gstate.record(base, s0, {'kind': 'pre', 'case': name, 'step': k, 'ecx': regs['ecx'],
                                                  'esp': sp + 4, 'args': [W.r32(mc, sp + 4 + 4 * j) for j in range(8)],
                                                  'regs': regs})
                gstate.write(os.path.join(outd, f'{name}-pre.cmgs'), h, pay)
                cur['call'] = {'name': name, 'sp_after': sp + 4 + 0x10, 'state': s0, 'stopped': False,
                               'open': None, 'frontier': []}
                out['calls'][name] = {'step': k, 'stop': None, 'frontier': []}
                skip[0] = pc
            elif e == 'exit-callee':
                c = cur['call']
                oc = c['open']
                c['open'] = None
                end = snap(mc)
                h, pay = gstate.record(oc['state'], end, {'kind': 'post', 'case': oc['name'], 'eax': regs['eax']})
                gstate.write(os.path.join(outd, f"{oc['name']}-post.cmgs"), h, pay)
                if oc['name'] in out['cases']:
                    out['cases'][oc['name']]['eax'] = regs['eax']
                skip[0] = pc
                # a stop right at the return address
                e = 'stop' if pc in STOPS and not c['stopped'] else None
            if e == 'stop':
                c = cur['call']
                end = snap(mc)
                h, pay = gstate.record(c['state'], end, {'kind': 'stop', 'case': c['name'], 'at': f'{pc:08x}', 'esp': sp})
                gstate.write(os.path.join(outd, f"{c['name']}-stop.cmgs"), h, pay)
                c['stopped'] = True
                out['calls'][c['name']]['stop'] = f'{pc:08x}'
                print(c['name'], 'stop', f'{pc:08x}', flush=True)
                skip[0] = pc
            elif e == 'return':
                c = cur['call']
                if not c['stopped']:
                    end = snap(mc)
                    h, pay = gstate.record(c['state'], end, {'kind': 'post', 'case': c['name'], 'eax': regs['eax']})
                    gstate.write(os.path.join(outd, f"{c['name']}-post.cmgs"), h, pay)
                    out['calls'][c['name']]['eax'] = regs['eax']
                    print(c['name'], 'returned', hex(regs['eax']), flush=True)
                cur['call'] = None
                skip[0] = pc
            elif e == 'callee':
                c = cur['call']
                s1 = snap(mc)
                if pc in frontier:
                    j = len(c['frontier'])
                    name = f"{c['name']}-c{j}"
                    c['frontier'].append(name)
                    out['calls'][c['name']]['frontier'].append({'name': name, 'fn': f'{pc:08x}'})
                else:
                    i = count.get(pc, 0)
                    count[pc] = i + 1
                    if i >= MAX_PER:
                        skip[0] = pc
                        continue
                    name = f's{k}-{pc:08x}-{i}'
                    out['cases'][name] = {'step': k, 'fn': f'{pc:08x}', 'call': c['name']}
                h, pay = gstate.record(base, s1, {'kind': 'pre', 'case': name, 'step': k, 'ecx': regs['ecx'],
                                                  'esp': sp + 4, 'args': [W.r32(mc, sp + 4 + 4 * j) for j in range(8)],
                                                  'regs': regs})
                gstate.write(os.path.join(outd, f'{name}-pre.cmgs'), h, pay)
                c['open'] = {'ra': W.r32(mc, sp), 'sp': sp + 4, 'name': name, 'state': s1}
                skip[0] = pc
        for hb in hooks:
            uc.hook_del(hb)
        print(k, 'done', ncall, flush=True)
        del mc
        json.dump(out, open(idx_path, 'w'), indent=1)


if __name__ == '__main__':
    main()
