"""W2-CDY: the original's calls of the functions of src/game/game-day-cdy.js
(TARGETS: 005dc790, 0069ca50, 007cca30 and what is under them), for its
checks (docs/game-day.md, section 47). The method is that of w2trn_cases.py;
no function under these is unported here, so nothing is spliced:

  - a call is kept when it takes a branch edge no kept call took before, or
    when it is the first from its return address (over all the steps);
  - index.json also has the call's "depth": the bytes of its frame that the
    way out it takes gives back (005dc790, whose frame is aligned to 8:
    -1, down to its lowest saved register).

The steps of the W2b samples (copy/game-oracle/w2b/steps) can be given too.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2cdy_cases.py SAVE STEP,STEP,...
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
SIZES = {0x0044de60: 423, 0x004c18e0: 77, 0x00522d70: 10, 0x00555390: 80, 0x00555c30: 97, 0x00555f70: 200, 0x005d2fa0:
         88, 0x005d84e0: 25, 0x005d8540: 25, 0x005d9250: 76, 0x005d92a0: 1516, 0x005d9890: 642, 0x005daba0: 347,
         0x005dc1d0: 219, 0x005dc340: 1098, 0x005dc790: 3439, 0x0069ca50: 5056, 0x006bfe20: 229, 0x00722590: 14,
         0x007225a0: 14, 0x007225b0: 14, 0x007265a0: 44, 0x0072cc10: 32, 0x00735060: 141, 0x0073b4d0: 203, 0x00756be0: 77, 0x0075b9b0:
         38, 0x0075ee80: 235, 0x00761ef0: 832, 0x00762310: 19, 0x007703c0: 44, 0x0076d8e0: 14, 0x0078fda0: 35, 0x00798400: 11,
         0x00798410: 11, 0x0079cdd0: 90, 0x007c7c90: 47, 0x007c7d50: 29, 0x007c8890: 36, 0x007c89f0: 132, 0x007c8b30:
         191, 0x007c9740: 53, 0x007ca460: 171, 0x007ca510: 30, 0x007ca6c0: 113, 0x007cb3c0: 158, 0x007cb950: 203,
         0x007cc550: 844, 0x007cca30: 985}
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
    """what the last block of a call gives back, in bytes"""
    if last in _depth:
        return _depth[last]
    n = 0
    for i in MD.disasm(bytes(mc.uc.mem_read(last, TARGETS[fn] + 1 - last)), last):
        if i.mnemonic == 'pop':
            n += 4
        elif i.mnemonic == 'add' and i.op_str.startswith('esp, '):
            n += int(i.op_str[5:], 0)
        elif i.mnemonic == 'mov' and i.op_str == 'esp, ebp':
            n = -1
            break
        elif i.mnemonic == 'ret':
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
    stepd = os.path.join(gamevm.OUT, 'w2steps', save)
    if not os.path.isdir(stepd):
        stepd = os.path.join(gamevm.OUT, 'w2b', 'steps', save)
    outd = os.path.join(gamevm.OUT, 'w2cdy', save)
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
