"""W2-SM2: the original's calls of the functions of src/game/game-day-sm2.js
and of five finished in other files (00758cc0, 0063fe30, 006d6700, 006dd820, 0071d670),
for their checks (docs/game-day.md, section 50). The method is that of
w2mov_cases.py: a call is kept when it takes a branch edge no kept call took
before, or when it is the first from its return address (over all the steps).

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2sm2_cases.py SAVE STEP,STEP,...
"""
import gc
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamevm  # noqa: E402
import gstate  # noqa: E402
import machine  # noqa: E402
import capstone  # noqa: E402
import w2ma_cases as W  # noqa: E402
from unicorn import UC_HOOK_BLOCK  # noqa: E402
from unicorn.x86_const import UC_X86_REG_ECX, UC_X86_REG_ESP, UC_X86_REG_EIP, UC_X86_REG_FPCW  # noqa: E402

# function -> its size in bytes
SIZES = {0x00419050: 38, 0x004594c0: 109, 0x00616590: 73, 0x0063fe30: 1309, 0x00645ec0: 1472, 0x0065db30: 23,
         0x006796f0: 233, 0x0067b660: 136, 0x0067ba20: 750, 0x00693610: 8159, 0x006c0120: 139, 0x006c22d0: 57,
         0x006d6700: 1771, 0x006d8760: 1003, 0x006dd820: 1894, 0x0071d670: 229, 0x007226d0: 115, 0x0074eb90:
         108, 0x00758170: 42, 0x00758cc0: 1633, 0x00760950: 309, 0x0076dbe0: 14, 0x007a7420: 60, 0x007a7920:
         39, 0x007ce570: 67, 0x007cef80: 69, 0x007cefd0: 346, 0x008065e0: 253, 0x00806b00: 98, 0x008078b0: 94,
         0x00808e20: 67, 0x00808e70: 193, 0x0080f560: 24, 0x0080f5b0: 51, 0x00810840: 177, 0x00811950: 88,
         0x00811a50: 228, 0x00811e10: 219, 0x00811ef0: 18, 0x008121e0: 94, 0x00815700: 42, 0x00816350: 97,
         0x008176b0: 218, 0x00818220: 385, 0x008183b0: 208, 0x0088f710: 1357, 0x008b5f30: 11, 0x008b9a50: 61}
TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
MAX_CALLS = 200000          # calls of one function followed per step


def snap(mc):
    return gstate.freeze_files(mc.snapshot())


def start(st, keep=True):
    meta = st['meta']
    mc = W.wt.to_vm(st)
    uc = mc.uc
    base = snap(mc) if keep else None
    for name, r in W.REGS:
        if name != 'esp':
            uc.reg_write(r, meta['regs'][name])
    uc.reg_write(UC_X86_REG_FPCW, 0x027f)
    esp = meta['esp'] - 4
    W.w32(mc, esp, machine.SENTINEL)
    uc.reg_write(UC_X86_REG_ESP, esp)
    uc.reg_write(UC_X86_REG_ECX, meta['ecx'])
    return mc, base


MD = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32)
_depth = {}


def frame(mc, fn, last):
    """what the last block of a call gives back: bytes, or [locals, pushes] of
    a frame aligned to 8"""
    if last in _depth:
        return _depth[last]
    end = TARGETS[fn] + 1
    n = pops = 0
    aligned = False
    for i in MD.disasm(bytes(mc.uc.mem_read(last, end - last)), last):
        if i.mnemonic == 'pop':
            if not aligned:
                n += 4
                pops += 1
        elif i.mnemonic == 'add' and i.op_str.startswith('esp, '):
            n += int(i.op_str[5:], 0)
        elif i.mnemonic == 'mov' and i.op_str == 'esp, ebp':
            aligned = True
        elif i.mnemonic == 'ret':
            break
    if aligned:
        for i in MD.disasm(bytes(mc.uc.mem_read(fn, 64)), fn):
            if i.mnemonic == 'sub' and i.op_str.startswith('esp, '):
                n = [int(i.op_str[5:], 0), pops]
                break
    _depth[last] = n
    return n


def survey(st):
    """pass 1: function -> its calls in order: [return address, edges]"""
    mc, _ = start(st, False)
    uc = mc.uc
    calls = {a: [] for a in TARGETS}
    last = {}
    same = {}                     # equal edge sets shared

    def hook(uc_, addr, size, fn):
        lst = calls[fn]
        if addr == fn:
            if lst and lst[-1] is not None:
                e = frozenset(lst[-1][1])
                lst[-1][1] = same.setdefault(e, e)
                lst[-1].append(last[fn])
            if len(lst) >= MAX_CALLS:
                lst.append(None)
                return
            lst.append([W.r32(mc, uc_.reg_read(UC_X86_REG_ESP)), set()])
            last[fn] = addr
            return
        c = lst[-1] if lst else None
        if c is not None:
            c[1].add((last[fn], addr))
            last[fn] = addr

    for a, end in TARGETS.items():
        uc.hook_add(UC_HOOK_BLOCK, hook, a, a, end)
    mc.fault = None
    uc.emu_start(int(st['meta']['callee'], 16), machine.SENTINEL, count=4_000_000_000)
    if mc.fault:
        raise RuntimeError(mc.fault)
    assert uc.reg_read(UC_X86_REG_EIP) == machine.SENTINEL
    for fn, lst in calls.items():
        for c in lst:
            if c is not None:
                c[2:] = [frame(mc, fn, c[2] if len(c) > 2 else last[fn])]
    return calls


def choose(calls, seen, froms):
    want = {}
    for fn, lst in calls.items():
        s = seen.setdefault(fn, set())
        w = want[fn] = {}
        for i, c in enumerate(lst):
            if c is None:
                continue
            new = not c[1] <= s
            s |= c[1]
            if new or (fn, c[0]) not in froms:
                w[i] = [new, c[2]]
            froms.add((fn, c[0]))
    return want


def record(st, k, want, outd, out):
    """pass 2"""
    mc, base = start(st)
    uc = mc.uc
    ev, skip, stack, count = {}, [None], [], {}

    def hook_entry(uc_, addr, size, _):
        if skip[0] == addr:
            skip[0] = None
            return
        i = count.get(addr, 0)
        count[addr] = i + 1
        if i in want[addr]:
            ev['e'], ev['i'] = 'enter', i
            uc_.emu_stop()

    def hook_ra(uc_, addr, size, _):
        if stack and addr == stack[-1]['ra'] and uc_.reg_read(UC_X86_REG_ESP) >= stack[-1]['sp']:
            ev['e'] = 'return'
            uc_.emu_stop()

    for a in TARGETS:
        uc.hook_add(UC_HOOK_BLOCK, hook_entry, None, a, a)
    pc = int(st['meta']['callee'], 16)
    while True:
        ev.clear()
        mc.fault = None
        uc.emu_start(pc, machine.SENTINEL, count=4_000_000_000)
        if mc.fault:
            raise RuntimeError(mc.fault)
        pc = uc.reg_read(UC_X86_REG_EIP)
        if pc == machine.SENTINEL:
            if not stack:
                break
            ev['e'] = 'return'          # the step's own function returns
        if 'e' not in ev:
            continue
        sp = uc.reg_read(UC_X86_REG_ESP)
        regs = {n: uc.reg_read(r) for n, r in W.REGS}
        if ev['e'] == 'enter':
            ra = W.r32(mc, sp)
            name = f"s{k}-{pc:08x}-{ev['i']}"
            rec = out['cases'][name] = {'step': k, 'fn': f'{pc:08x}', 'ra': f'{ra:08x}',
                                         'depth': want[pc][ev['i']][1]}
            if want[pc][ev['i']][0]:
                rec['cover'] = True       # it takes an edge none before it took
            h, pay = gstate.record(base, snap(mc), {'kind': 'pre', 'case': name, 'step': k,
                                                    'ecx': regs['ecx'],
                                                    'esp': sp + 4,
                                                    'args': [W.r32(mc, sp + 4 + 4 * j) for j in range(20)],
                                                    'regs': regs})
            gstate.write(os.path.join(outd, f'{name}-pre.cmgs'), h, pay)
            hk = uc.hook_add(UC_HOOK_BLOCK, hook_ra, None, ra, ra)
            uc.ctl_remove_cache(ra, ra + 1)       # a translated block would not see the new hook
            stack.append({'ra': ra, 'sp': sp + 4, 'name': name, 'hook': hk, 'rec': rec})
            skip[0] = pc
        else:
            oc = stack.pop()
            uc.hook_del(oc['hook'])
            h, pay = gstate.record(base, snap(mc), {'kind': 'post', 'case': oc['name'], 'eax': regs['eax']})
            gstate.write(os.path.join(outd, f"{oc['name']}-post.cmgs"), h, pay)
            oc['rec']['eax'] = regs['eax']
    assert not stack, [x['name'] for x in stack]


def main():
    save, steps = sys.argv[1], [int(a) for a in sys.argv[2].split(',')]
    stepd = os.path.join(os.environ.get('W2_STEPS') or os.path.join(gamevm.OUT, 'w2steps'), save)
    outd = os.path.join(gamevm.OUT, 'w2sm2', save)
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
        meta = st['meta']
        assert meta.get('kind') == 'pre', meta
        calls = survey(st)
        want = choose(calls, seen, froms)
        out['counts'][k] = {f'{a:08x}': len(v) for a, v in calls.items() if v}
        del calls
        gc.collect()                  # the machines sit in cycles with their hooks
        record(st, k, want, outd, out)
        out['edges'] = {f'{fn:08x}': sorted(f'{a:08x}-{b:08x}' for a, b in s) for fn, s in seen.items()}
        gc.collect()
        print(k, 'done', {f'{a:08x}': len(v) for a, v in want.items() if v}, flush=True)
        json.dump(out, open(os.path.join(outd, 'index.json'), 'w'), indent=1)


if __name__ == '__main__':
    main()
