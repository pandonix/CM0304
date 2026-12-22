"""W2-MED: the original's calls of 00628080, 005e73e0, 0062bd30 and of the
functions under them (TARGETS), for the checks of src/game/game-day-med.js
(docs/game-day.md, W2-MED). The method is that of w2shn_cases.py.

The original runs twice from each pre record of copy/game-oracle/w2steps/
<save>/ listed (one pass over the records) to the step's end:

  pass 1  block hooks on the functions' own code: for every call, the
          branch edges it takes and its return address
  choose  every call that takes an edge no chosen call took before (over
          all the steps of the run), and up to PER_CALLER evenly spaced
          calls per return address and step (PER_MAIN for MAIN)
  pass 2  the chosen calls are recorded in copy/game-oracle/w2med/<save>/:

  s<k>-<function>-<i>-pre / -post.cmgs   a call (i: its number in the
                     step): the change from the step's pre record to the
                     entry (meta: ecx, esp after the call, twenty stack
                     words, the registers), and to its return (meta: eax)
  f<k>-<n>-pre / -post.cmgs   a call of a function nobody ported
                     (FRONTIER) made inside a recorded call. After the
                     first FULL ones of a function in every recorded call
                     it is made in, only ecx, esp, the arguments, eax and
                     the bytes it wrote in .data and the heap are kept (in
                     index.json, "light"); the allocator's and the random
                     numbers' state is checked to be unchanged.

index.json lists them, the edges taken and the call counts.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2med_cases.py SAVE STEP,STEP,...
"""
import gc
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamevm  # noqa: E402
import gstate  # noqa: E402
import machine  # noqa: E402
import w2ma_cases as W  # noqa: E402
from unicorn import UC_HOOK_BLOCK, UC_HOOK_MEM_WRITE  # noqa: E402
from unicorn.x86_const import UC_X86_REG_ECX, UC_X86_REG_ESP, UC_X86_REG_EIP, UC_X86_REG_FPCW  # noqa: E402

# function -> its size in bytes (007c87b0, which returns a double, is
# covered by the calls of 006955f0)
SIZES = {0x00628080: 216, 0x00620a00: 115, 0x00620a80: 98, 0x007530d0: 26, 0x00624bd0: 112,
         0x005e73e0: 1399, 0x005e4200: 121, 0x005c9ec0: 68,
         0x0062bd30: 828, 0x006204c0: 181, 0x00620940: 181, 0x00620af0: 190, 0x00620580: 181,
         0x00620640: 181, 0x00620880: 184, 0x00620700: 184, 0x006207c0: 184, 0x00626e20: 112,
         0x007616d0: 77, 0x00760a90: 39, 0x006203e0: 214,
         0x0061fd50: 170, 0x006a1f90: 2179, 0x0068f150: 460, 0x0068ecb0: 68, 0x004ee2f0: 71,
         0x00621f90: 212, 0x00761e90: 85, 0x006a1f30: 89, 0x0075f4e0: 72,
         0x0056df90: 784, 0x0056e2a0: 702, 0x0042f0d0: 6404, 0x00628160: 799, 0x006285f0: 468, 0x0064fed0: 253,
         0x006501d0: 182, 0x0040e1a0: 82, 0x00414530: 82, 0x0042f090: 25, 0x00732030: 255, 0x00732130: 258,
         0x0079c580: 127, 0x00974520: 203, 0x0076dc70: 34, 0x0076d490: 8, 0x0076d4d0: 8, 0x0076d660: 8,
         0x00754fe0: 408, 0x006955f0: 3499, 0x00754f20: 14,
         0x0077c320: 140, 0x007608c0: 140, 0x0076da90: 14}
TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
MAIN = {0x00628080, 0x005e73e0, 0x0062bd30, 0x0061fd50, 0x006a1f90, 0x0056df90, 0x006955f0}
# functions not ported (or by another stream) -> stack arguments
FRONTIER = {0x0064fd50: 3, 0x0064f8d0: 4, 0x0071e9d0: 1, 0x0074b440: 1, 0x00640790: 3, 0x006a1840: 4}
FULL = 6
PER_MAIN, PER_CALLER = 6, 2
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
    return calls


def choose(calls, seen):
    want = {}
    for fn, lst in calls.items():
        pick, cover, groups = set(), set(), {}
        s = seen.setdefault(fn, set())
        for i, c in enumerate(lst):
            if c is None:
                continue
            if not c[1] <= s:
                s |= c[1]
                cover.add(i)
            groups.setdefault(c[0], []).append(i)
        for ix in groups.values():
            n = min(PER_MAIN if fn in MAIN else PER_CALLER, len(ix))
            pick.update(ix[j * len(ix) // n] for j in range(n))
        want[fn] = {i: i in cover for i in pick | cover}
    return want


def record(st, k, want, outd, out):
    """pass 2"""
    mc, base = start(st)
    uc = mc.uc
    ev, skip, stack, count, nf = {}, [None], [], {}, [0]

    def hook_entry(uc_, addr, size, _):
        if skip[0] == addr:
            skip[0] = None
            return
        if addr in FRONTIER:
            if stack and stack[-1]['fn'] not in FRONTIER:
                ev['e'] = 'enter'
                uc_.emu_stop()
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

    for a in list(TARGETS) + sorted(FRONTIER):
        uc.hook_add(UC_HOOK_BLOCK, hook_entry, None, a, a)
    wrote = {}

    def hook_write(uc_, access, addr, size, value, _):
        wrote[addr] = max(size, wrote.get(addr, 0))

    for name, lo, hi in mc.regions():
        if name in ('heap', 'data'):
            uc.hook_add(UC_HOOK_MEM_WRITE, hook_write, None, lo, hi + (0x4000000 if name == 'heap' else 0))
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
            light = False
            if pc in FRONTIER:
                name = f'f{k}-{nf[0]}'
                nf[0] += 1
                rec = {'name': name, 'fn': f'{pc:08x}'}
                light = True
                for o in reversed(stack):     # every recorded call it is made in
                    if o['fn'] in FRONTIER:
                        break
                    o['rec']['frontier'].append(rec)
                    o['nf'][pc] = o['nf'].get(pc, 0) + 1
                    light = light and o['nf'][pc] > FULL
            else:
                name = f"s{k}-{pc:08x}-{ev['i']}"
                rec = out['cases'][name] = {'step': k, 'fn': f'{pc:08x}', 'ra': f'{ra:08x}', 'frontier': []}
                if want[pc][ev['i']]:
                    rec['cover'] = True       # it takes an edge none before it took
            if light:
                nf[0] -= 1
                del rec['name']
                lo, hi = next((lo, hi) for name, lo, hi in mc.regions() if name == 'stack')
                rec.update({'light': True, 'ecx': regs['ecx'], 'esp': sp + 4,
                            'args': [W.r32(mc, sp + 4 + 4 * j) for j in range(FRONTIER[pc])]})
                # (no caller's local is passed: only its own stack below changes)
                assert not any(lo <= a < hi for a in rec['args'] + [rec['ecx']]), rec
                wrote.clear()
                before = (mc.brk, mc.live, mc.tick, mc.rand_state)
            else:
                h, pay = gstate.record(base, snap(mc), {'kind': 'pre', 'case': name, 'step': k,
                                                        'ecx': regs['ecx'],
                                                        'esp': sp + 4,
                                                        'args': [W.r32(mc, sp + 4 + 4 * j) for j in range(20)],
                                                        'regs': regs})
                gstate.write(os.path.join(outd, f'{name}-pre.cmgs'), h, pay)
            hk = uc.hook_add(UC_HOOK_BLOCK, hook_ra, None, ra, ra)
            uc.ctl_remove_cache(ra, ra + 1)       # a translated block would not see the new hook
            stack.append({'ra': ra, 'sp': sp + 4, 'name': name, 'hook': hk, 'fn': pc, 'rec': rec, 'nf': {},
                          'light': before if light else None})
            skip[0] = pc
        else:
            oc = stack.pop()
            uc.hook_del(oc['hook'])
            if oc['light']:
                if oc['light'] != (mc.brk, mc.live, mc.tick, mc.rand_state):
                    raise RuntimeError(f"{oc['fn']:08x} (step {k}) changed the allocator, the clock or the seed")
                if wrote:
                    oc['rec']['wrote'] = [[a, bytes(uc.mem_read(a, n)).hex()] for a, n in sorted(wrote.items())]
            else:
                h, pay = gstate.record(base, snap(mc), {'kind': 'post', 'case': oc['name'], 'eax': regs['eax']})
                gstate.write(os.path.join(outd, f"{oc['name']}-post.cmgs"), h, pay)
            oc['rec']['eax'] = regs['eax']
    assert not stack, [x['name'] for x in stack]


def main():
    save, steps = sys.argv[1], [int(a) for a in sys.argv[2].split(',')]
    stepd = os.path.join(gamevm.OUT, 'w2steps', save)
    outd = os.path.join(gamevm.OUT, 'w2med', save)
    os.makedirs(outd, exist_ok=True)
    out = {'cases': {}, 'edges': {}, 'counts': {}}
    seen = {}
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
        want = choose(calls, seen)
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
