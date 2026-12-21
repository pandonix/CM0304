"""W2-CTR: the original's calls of 0069a510 (the terms a club offers a
person; ret 0x14) and of the functions under it, for the checks of
src/game/game-day-ctr.js (docs/game-day.md, W2-CTR).

The original runs from each pre record of copy/game-oracle/w2steps/<save>/
listed (005ddfb0 L2, 006a28a0 L2 or 006a3450 L1) to the step's end, twice:

  pass 1  block hooks on the functions' own code: the branch edges (block ->
          next block of the same function) of each call. A call is chosen
          when it takes an edge no call took before (over all the steps of
          the run), or when it is the 1st, 2nd, 4th, 8th ... call from its
          return address in the step, up to PER_CALLER (0069a510) or
          PER_SMALL. Only the edge sets and the chosen numbers are kept.
  pass 2  the chosen calls are recorded in copy/game-oracle/w2ctr/<save>/:

  v<k>-<i>-pre / -post.cmgs   a call of 0069a510 (i: its number in the
                     step): the change from the step's pre record to the
                     entry (meta: ecx, esp after the call, sixteen stack
                     words, the registers), and from there to its return
                     (meta: eax)
  s<k>-<function>-<i>-pre / -post  a call of a small function (TARGETS)
  f<k>-<n>-pre / -post  the calls of the functions not ported (FRONTIER)
                     inside a recorded call; every recorded call lists its
                     own, in order

index.json lists them, the edges taken and the call counts. With --survey
only pass 1 runs, and counts.json is written instead.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2ctr_cases.py SAVE STEP,STEP,... [--survey]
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
from unicorn import UC_HOOK_BLOCK  # noqa: E402
from unicorn.x86_const import UC_X86_REG_ECX, UC_X86_REG_ESP, UC_X86_REG_EIP, UC_X86_REG_FPCW  # noqa: E402

SETUPS = {'005ddfb0', '006a28a0', '006a3450', '005df060'}
FUNC, FEND = 0x0069a510, 0x0069c010
FRONTIER = {0x0067e930, 0x00765ce0, 0x0077d910, 0x0077e0d0}
SIZES = {0x00696780: 482, 0x00769960: 1087, 0x0076a4d0: 137, 0x0078cf60: 344, 0x0078d0c0: 264, 0x0078d1f0: 29,
         0x0078d210: 55, 0x0078d2a0: 436, 0x0078d460: 310, 0x0078d5a0: 346, 0x0078d700: 231, 0x0078d7f0: 1272,
         0x0078df70: 1902, 0x0078e6e0: 588, 0x0078eae0: 78, 0x0078eb30: 535, 0x0078ed50: 388, 0x0078eee0: 375,
         0x0078f060: 636, 0x0078f300: 492, 0x0078f510: 310, 0x0078e930: 64, 0x0078e9d0: 99, 0x0078dd00: 176, 0x007a7340: 26,
         0x00765500: 310, 0x006c29f0: 164, 0x006c0380: 1094, 0x006c3bf0: 368, 0x0068ed20: 510, 0x00413600: 95,
         0x00413c30: 342, 0x008087d0: 201, 0x00807b90: 65, 0x007b76d0: 875, 0x007b6e70: 440, 0x007b6150: 127,
         0x007b87d0: 483}
TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
PER_CALLER, PER_SMALL = 3, 1


def snap(mc):
    return gstate.freeze_files(mc.snapshot())


def start(st):
    meta = st['meta']
    mc = W.wt.to_vm(st)
    uc = mc.uc
    base = snap(mc)
    for name, r in W.REGS:
        if name != 'esp':
            uc.reg_write(r, meta['regs'][name])
    uc.reg_write(UC_X86_REG_FPCW, 0x027f)
    esp = meta['esp'] - 4
    W.w32(mc, esp, machine.SENTINEL)
    uc.reg_write(UC_X86_REG_ESP, esp)
    uc.reg_write(UC_X86_REG_ECX, meta['ecx'])
    return mc, base


def survey(st, seen):
    """pass 1: function -> {call number: does it take a new edge}, and the counts"""
    mc, _ = start(st)
    uc = mc.uc
    want = {a: {} for a in [FUNC] + list(TARGETS)}
    n = dict.fromkeys(want, 0)
    last = dict.fromkeys(want, 0)
    ras = {}

    def hook(uc_, addr, size, fn):
        if addr == fn:
            i = n[fn]
            n[fn] = i + 1
            key = (fn, W.r32(mc, uc_.reg_read(UC_X86_REG_ESP)))
            c = ras[key] = ras.get(key, 0) + 1
            if c & (c - 1) == 0 and c < 1 << (PER_CALLER if fn == FUNC else PER_SMALL):
                want[fn].setdefault(i, False)
        else:
            e = (last[fn], addr)
            s = seen.setdefault(fn, set())
            if e not in s:
                s.add(e)
                want[fn][n[fn] - 1] = True
        last[fn] = addr

    for a in want:
        uc.hook_add(UC_HOOK_BLOCK, hook, a, a, FEND if a == FUNC else TARGETS[a])
    mc.fault = None
    uc.emu_start(int(st['meta']['callee'], 16), machine.SENTINEL, count=4_000_000_000)
    if mc.fault:
        raise RuntimeError(mc.fault)
    assert uc.reg_read(UC_X86_REG_EIP) == machine.SENTINEL
    return want, {f'{a:08x}': c for a, c in n.items() if c}, {f'{f:08x}<{r:08x}': c for (f, r), c in ras.items() if f == FUNC}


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

    for a in [FUNC] + sorted(FRONTIER) + list(TARGETS):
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
            break
        if 'e' not in ev:
            continue
        sp = uc.reg_read(UC_X86_REG_ESP)
        regs = {n: uc.reg_read(r) for n, r in W.REGS}
        if ev['e'] == 'enter':
            ra = W.r32(mc, sp)
            if pc in FRONTIER:
                name = f'f{k}-{nf[0]}'
                nf[0] += 1
                rec = {'name': name, 'fn': f'{pc:08x}'}
                for x in stack:              # none of them is in FRONTIER
                    x['rec']['frontier'].append(rec)
            elif pc == FUNC:
                name = f"v{k}-{ev['i']}"
                rec = out['calls'][name] = {'step': k, 'ra': f'{ra:08x}', 'frontier': []}
            else:
                name = f"s{k}-{pc:08x}-{ev['i']}"
                rec = out['cases'][name] = {'step': k, 'fn': f'{pc:08x}', 'ra': f'{ra:08x}', 'frontier': []}
            if pc not in FRONTIER and want[pc][ev['i']]:
                rec['cover'] = True          # it takes an edge none before it took
            s1 = snap(mc)
            h, pay = gstate.record(base, s1, {'kind': 'pre', 'case': name, 'step': k, 'ecx': regs['ecx'],
                                              'esp': sp + 4, 'args': [W.r32(mc, sp + 4 + 4 * j) for j in range(16)],
                                              'regs': regs})
            gstate.write(os.path.join(outd, f'{name}-pre.cmgs'), h, pay)
            hk = uc.hook_add(UC_HOOK_BLOCK, hook_ra, None, ra, ra)
            uc.ctl_remove_cache(ra, ra + 1)       # a translated block would not see the new hook
            stack.append({'ra': ra, 'sp': sp + 4, 'name': name, 'state': s1, 'hook': hk, 'fn': pc, 'rec': rec})
            skip[0] = pc
        else:
            oc = stack.pop()
            uc.hook_del(oc['hook'])
            h, pay = gstate.record(oc['state'], snap(mc), {'kind': 'post', 'case': oc['name'], 'eax': regs['eax']})
            gstate.write(os.path.join(outd, f"{oc['name']}-post.cmgs"), h, pay)
            oc['rec']['eax'] = regs['eax']
    assert not stack, [x['name'] for x in stack]


def main():
    save, steps = sys.argv[1], [int(a) for a in sys.argv[2].split(',')]
    only = '--survey' in sys.argv
    stepd = os.path.join(gamevm.OUT, 'w2steps', save)
    outd = os.path.join(gamevm.OUT, 'w2ctr', save)
    os.makedirs(outd, exist_ok=True)
    out = {'calls': {}, 'cases': {}, 'edges': {}, 'counts': {}, 'callers': {}, 'news': {}}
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
        assert meta.get('kind') == 'pre' and meta['callee'] in SETUPS, meta
        want, out['counts'][k], out['callers'][k] = survey(st, seen)
        out['news'][k] = {f'{a:08x}': sum(1 for x in v.values() if x) for a, v in want.items() if any(v.values())}
        gc.collect()                  # the machines sit in cycles with their hooks
        if not only:
            record(st, k, want, outd, out)
            gc.collect()
        out['edges'] = {f'{fn:08x}': sorted(f'{a:08x}-{b:08x}' for a, b in s) for fn, s in seen.items()}
        print(k, 'calls', out['callers'][k], 'new', out['news'][k], flush=True)
        json.dump(out, open(os.path.join(outd, 'counts.json' if only else 'index.json'), 'w'), indent=1)


if __name__ == '__main__':
    main()
