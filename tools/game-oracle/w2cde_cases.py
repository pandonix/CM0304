"""W2-CDE: the original's calls of 006cd820 and 006c1920 (the checks made
before a person is approached for a team) and of the small functions under
them, for the checks of src/game/game-day-cde.js (docs/game-day.md, W2-CDE).

The original runs twice from each 006a28a0 (L2) or 006a3450 (L1) pre record of
copy/game-oracle/w2steps/<save>/ listed (one pass over the records) to the
step's end:

  pass 1  block hooks on the functions' own code: for every call, the
          branch edges it takes and its return address
  choose  every call of 006cd820; of the others every call that takes an
          edge no chosen call took before (over all the steps of the run),
          and evenly spaced ones per return address and step (PER)
  pass 2  the chosen calls are recorded in copy/game-oracle/w2cde/<save>/:

  s<k>-<function>-<i>-pre / -post.cmgs   the call (i: its number in the
                     step): the change from the step's pre record to the
                     entry (meta: ecx, esp after the call, sixteen stack
                     words, the registers), and from there to its return
                     (meta: eax)
  f<k>-<j>-pre / -post.cmgs   the calls of the functions not ported here
                     (FRONTIER) that they make; each open call lists them
                     in order

index.json lists them, the edges taken and the call counts. One state is
kept per open call (at most four deep); nothing else grows with the calls.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2cde_cases.py SAVE STEP,STEP,...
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

SETUPS = {'006a28a0', '006a3450'}     # the steps taken (L2, or L1 where the day has no L2 record)
MAIN = (0x006cd820, 0x006c1920)
FRONTIER = {0x0069a510, 0x0077d910, 0x0077e0d0, 0x005d8670, 0x0067e930, 0x007fded0}
TARGETS = {0x006cd820: 828, 0x006c1920: 149, 0x006caf50: 1271, 0x006c6d40: 546, 0x006c0820: 724, 0x00809700: 469,
           0x008086b0: 274, 0x00754ef0: 33, 0x00759730: 40, 0x005237f0: 22, 0x00764e80: 100, 0x00764f50: 117,
           0x007635b0: 176, 0x00722d10: 17, 0x006c2aa0: 162, 0x006c2310: 180, 0x006c3ec0: 106, 0x0067ff50: 500,
           0x006c47b0: 64, 0x006c5250: 230, 0x006c7fe0: 155, 0x00807910: 86, 0x008079d0: 86, 0x00755de0: 221,
           0x00755ec0: 151, 0x008075f0: 285, 0x00807710: 285, 0x00807830: 114, 0x008067b0: 188, 0x007295b0: 77,
           0x00807060: 252, 0x0075ba00: 14, 0x007563f0: 163, 0x0076bed0: 152, 0x00809400: 229, 0x00807be0: 64,
           0x00729600: 90, 0x00729660: 90, 0x00796b40: 24}
PER = {0x006cd820: 1 << 30, 0x006c1920: 6, 0x008086b0: 2, 0x006caf50: 2, 0x006c6d40: 2, 0x006c0820: 2}   # else 1
MAX_SMALL = 300000          # calls of one small function followed per step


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


def survey(st):
    """pass 1: function -> its calls in order: {'ra', 'edges', ...}"""
    mc, _ = start(st)
    uc = mc.uc
    calls = {a: [] for a in TARGETS}
    same = {}                     # equal edge sets shared (memory: tens of thousands of calls)

    def hook(uc_, addr, size, fn):
        lst = calls[fn]
        if addr == fn:
            if lst and lst[-1] is not None:
                e = frozenset(lst[-1]['edges'])
                lst[-1]['edges'] = same.setdefault(e, e)
            if len(lst) >= MAX_SMALL:
                lst.append(None)
                return
            sp = uc_.reg_read(UC_X86_REG_ESP)
            lst.append({'ra': W.r32(mc, sp), 'edges': set(), 'last': addr})
            return
        c = lst[-1] if lst else None
        if c is not None:
            c['edges'].add((c['last'], addr))
            c['last'] = addr

    for a in calls:
        uc.hook_add(UC_HOOK_BLOCK, hook, a, a, a + TARGETS[a] - 1)
    mc.fault = None
    uc.emu_start(int(st['meta']['callee'], 16), machine.SENTINEL, count=4_000_000_000)
    if mc.fault:
        raise RuntimeError(mc.fault)
    assert uc.reg_read(UC_X86_REG_EIP) == machine.SENTINEL
    return calls


def choose(calls, seen):
    want = {}
    for fn, lst in calls.items():
        pick, cover = set(), set()
        s = seen.setdefault(fn, set())
        for i, c in enumerate(lst):
            if c is not None and not c['edges'] <= s:
                s |= c['edges']
                cover.add(i)
        groups = {}
        for i, c in enumerate(lst):
            if c is not None:
                groups.setdefault(c['ra'], []).append(i)
        for ix in groups.values():
            n = min(PER.get(fn, 1), len(ix))
            pick |= {ix[j * len(ix) // n] for j in range(n)}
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

    for a in FRONTIER | set(TARGETS):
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
                for o in reversed(stack):        # every open call it belongs to
                    if o['fn'] in FRONTIER:
                        break
                    o['rec']['frontier'].append(rec)
            else:
                name = f"s{k}-{pc:08x}-{ev['i']}"
                rec = out['calls' if pc in MAIN else 'cases'][name] = {'step': k, 'fn': f'{pc:08x}', 'ra': f'{ra:08x}',
                                                                      'frontier': []}
                if want[pc][ev['i']]:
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
            # another record may return to the same address (a tail of calls)
    assert not stack, [x['name'] for x in stack]


def main():
    save, steps = sys.argv[1], [int(a) for a in sys.argv[2].split(',')]
    stepd = os.path.join(gamevm.OUT, 'w2steps', save)
    outd = os.path.join(gamevm.OUT, 'w2cde', save)
    os.makedirs(outd, exist_ok=True)
    out = {'calls': {}, 'cases': {}, 'edges': {}, 'counts': {}}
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
        calls = survey(st)
        gc.collect()                  # the machines sit in cycles with their hooks
        want = choose(calls, seen)
        out['counts'][k] = {f'{a:08x}': len(v) for a, v in calls.items() if v}
        del calls
        record(st, k, want, outd, out)
        out['edges'] = {f'{fn:08x}': sorted(f'{a:08x}-{b:08x}' for a, b in s) for fn, s in seen.items()}
        gc.collect()
        print(k, 'done', {f'{a:08x}': len(v) for a, v in want.items() if v}, flush=True)
        json.dump(out, open(os.path.join(outd, 'index.json'), 'w'), indent=1)


if __name__ == '__main__':
    main()
