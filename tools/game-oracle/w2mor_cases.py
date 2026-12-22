"""W2-MOR: the original's calls of the functions under the daily morale
message 00648940 (docs/game-day.md 43), for the checks of
src/game/game-day-mor.js.

The original runs from each pre record of copy/game-oracle/w2steps/<save>/
listed (00648940, L1) to the step's end, twice:

  pass 1  block hooks on the functions' own code: the branch edges (block ->
          next block of the same function) of each call. A call is chosen
          when it takes an edge no call took before (over all the steps of
          the run), or when it is the 1st, 2nd, 4th, 8th call from its return
          address in the run (PER_CALLER of them).
  pass 2  the chosen calls are recorded in copy/game-oracle/w2mor/<save>/:

  s<k>-<function>-<i>-pre / -post.cmgs   a call (i: its number in the
                     step): the change from the step's pre record to the
                     entry (meta: ecx, esp after the call, sixteen stack
                     words, the registers), and from there to its return
                     (meta: eax)
  f<k>-<n>-pre / -post  the calls of the functions of other streams or not
                     ported (FRONTIER) inside a recorded call; every
                     recorded call lists its own, in order

index.json lists them, the edges taken and the call counts. With --survey
only pass 1 runs, and counts.json is written instead.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2mor_cases.py SAVE [STEP,STEP,...] [--survey]
"""
import gc
import json
import os
import resource
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamevm  # noqa: E402
import gstate  # noqa: E402
import machine  # noqa: E402
import w2ma_cases as W  # noqa: E402
from unicorn import UC_HOOK_BLOCK  # noqa: E402
from unicorn.x86_const import UC_X86_REG_ECX, UC_X86_REG_ESP, UC_X86_REG_EIP, UC_X86_REG_FPCW  # noqa: E402

SETUPS = {'00648940'}
# of W2-MED (not committed when this was written) and not ported
FRONTIER = {0x00621f90, 0x00761e90, 0x007616d0, 0x0076dc70, 0x00777320, 0x0088f710}
SIZES = {
    0x00413f30: 27, 0x00428020: 27, 0x00435a20: 7, 0x004fd760: 102, 0x0052c560: 47,
    0x005dd5b0: 1377, 0x00612b10: 45, 0x0061f5f0: 156, 0x00623330: 394, 0x0062c8a0: 134,
    0x0062ccd0: 440, 0x0062ce90: 323, 0x0062cfe0: 130, 0x0062d070: 130, 0x0062f820: 85,
    0x0062f880: 1058, 0x00631db0: 3441, 0x00632d20: 1348, 0x006336b0: 114, 0x00633730: 1470,
    0x00633cf0: 3501, 0x00634aa0: 509, 0x00634ca0: 2576, 0x006356d0: 112, 0x00635740: 112,
    0x006357b0: 710, 0x00639580: 791, 0x006398a0: 590, 0x00639af0: 2641, 0x0063a550: 1270,
    0x0063aa50: 2077, 0x0063b270: 1796, 0x0063ba90: 758, 0x0063bd90: 797, 0x0063c0b0: 823,
    0x0063c3f0: 1013, 0x0063c7f0: 1075, 0x0063cc30: 686, 0x0063cee0: 597, 0x0063d140: 838,
    0x0063d840: 1438, 0x0063dde0: 401, 0x0063e140: 366, 0x0063e320: 391, 0x0063e4b0: 611,
    0x0063e9c0: 287, 0x0063eae0: 1708, 0x0063f190: 1602, 0x0063f7e0: 1613, 0x0063fe30: 1309,
    0x00644440: 2255, 0x00645440: 2683, 0x00678670: 62, 0x006786b0: 62, 0x00679bd0: 609,
    0x0067e230: 467, 0x00685620: 530, 0x00691f00: 4362, 0x00696970: 4244, 0x0074ee70: 151,
    0x00754740: 434, 0x00754900: 1207, 0x00759420: 389, 0x0075a2a0: 163, 0x0075ed90: 39,
    0x0075ee00: 35, 0x0075efe0: 13, 0x00760ac0: 152, 0x00760be0: 98, 0x007630c0: 33,
    0x007630f0: 463, 0x007632c0: 743, 0x007636e0: 317, 0x00763820: 317, 0x00763960: 317,
    0x00763aa0: 317, 0x00763be0: 317, 0x00763d20: 317, 0x00764ef0: 95, 0x0076a980: 170,
    0x0076adf0: 82, 0x0076ae50: 59, 0x0076ae90: 59, 0x0076d730: 43, 0x0076fb90: 54,
    0x0076fbd0: 128, 0x00770460: 301, 0x00785800: 157, 0x007858a0: 130, 0x00798300: 11,
    0x0079a510: 26, 0x0079ab20: 79, 0x0079b310: 243, 0x0079b410: 48, 0x007a72c0: 113,
    0x007a7460: 264, 0x007b5420: 75, 0x007b7140: 227, 0x007e35c0: 462, 0x009dd8c0: 98,
}
RANGES = {a: a + n - 1 for a, n in SIZES.items()}
PER_CALLER = 4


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


def survey(st, seen, ras):
    """pass 1: function -> {call number: does it take a new edge}, and the counts"""
    mc, _ = start(st)
    uc = mc.uc
    want = {a: {} for a in RANGES}
    n = dict.fromkeys(want, 0)
    last = dict.fromkeys(want, 0)

    def hook(uc_, addr, size, fn):
        if addr == fn:
            i = n[fn]
            n[fn] = i + 1
            key = (fn, W.r32(mc, uc_.reg_read(UC_X86_REG_ESP)))
            c = ras[key] = ras.get(key, 0) + 1
            if c & (c - 1) == 0 and c < 1 << PER_CALLER:
                want[fn].setdefault(i, False)
        else:
            e = (last[fn], addr)
            s = seen.setdefault(fn, set())
            if e not in s:
                s.add(e)
                want[fn][n[fn] - 1] = True
        last[fn] = addr

    for a in want:
        uc.hook_add(UC_HOOK_BLOCK, hook, a, a, RANGES[a])
    mc.fault = None
    uc.emu_start(int(st['meta']['callee'], 16), machine.SENTINEL, count=4_000_000_000)
    if mc.fault:
        raise RuntimeError(mc.fault)
    assert uc.reg_read(UC_X86_REG_EIP) == machine.SENTINEL
    return want, {f'{a:08x}': c for a, c in n.items() if c}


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

    for a in sorted(FRONTIER) + list(RANGES):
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
    save = sys.argv[1]
    only = '--survey' in sys.argv
    stepd = os.path.join(gamevm.OUT, 'w2steps', save)
    outd = os.path.join(gamevm.OUT, 'w2mor', save)
    os.makedirs(outd, exist_ok=True)
    recs = json.load(open(os.path.join(stepd, 'index.json')))['records']
    steps = [i for i, r in enumerate(recs) if r['kind'] == 'pre' and r['callee'] in SETUPS]
    if len(sys.argv) > 2 and sys.argv[2][0] != '-':
        steps = [int(a) for a in sys.argv[2].split(',')]
    out = {'cases': {}, 'edges': {}, 'counts': {}, 'news': {}}
    seen, ras = {}, {}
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
        want, out['counts'][k] = survey(st, seen, ras)
        out['news'][k] = {f'{a:08x}': sum(1 for x in v.values() if x) for a, v in want.items() if any(v.values())}
        gc.collect()                  # the machines sit in cycles with their hooks
        if not only:
            record(st, k, want, outd, out)
            gc.collect()
        out['edges'] = {f'{fn:08x}': sorted(f'{a:08x}-{b:08x}' for a, b in s) for fn, s in seen.items()}
        print(k, 'new', out['news'][k], 'cases', len(out['cases']), 'maxrss MB',
              resource.getrusage(resource.RUSAGE_SELF).ru_maxrss >> 20, flush=True)
        json.dump(out, open(os.path.join(outd, 'counts.json' if only else 'index.json'), 'w'), indent=1)


if __name__ == '__main__':
    main()
