"""W2-MOV: the original's calls of the functions of src/game/game-day-mov.js
(TARGETS: 006d7270 and what is under it), for its checks (docs/game-day.md,
section 48). The method is that of w2trn_cases.py, without the calls taken
from the record (everything reached is ported): a call is kept when it takes a
branch edge no kept call took before, or when it is the first from its return
address (over all the steps).

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2mov_cases.py SAVE STEP,STEP,...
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
SIZES = {0x00401b60: 217, 0x00402870: 35, 0x004035f0: 131, 0x00404c20: 32, 0x00404d20: 29, 0x00406050: 38, 0x00411d90:
         21, 0x004b3220: 73, 0x0051ecc0: 110, 0x0054b810: 127, 0x0054d0b0: 170, 0x00583b70: 289, 0x00584040: 333,
         0x00587cd0: 413, 0x005885d0: 402, 0x005d1810: 90, 0x005e32e0: 1217, 0x005e7960: 2555, 0x006223e0: 213,
         0x00622640: 232, 0x006227c0: 287, 0x006228e0: 282, 0x00625020: 291, 0x006255a0: 297, 0x00635f60: 129,
         0x00636440: 1599, 0x00636a80: 38, 0x0063df80: 436, 0x0063e720: 661, 0x00643390: 127, 0x00646480: 4960,
         0x006477e0: 4440, 0x0064c1f0: 83, 0x0064c2a0: 5, 0x0064c2c0: 30, 0x0064c2e0: 79, 0x00654810: 80, 0x00654860:
         80, 0x006548b0: 73, 0x00656bd0: 391, 0x00656f80: 1190, 0x00657b40: 85, 0x0065c480: 1629, 0x0066ddd0: 17,
         0x00679590: 105, 0x006a3270: 478, 0x006a6a40: 220, 0x006a6d60: 289, 0x006a6e90: 115, 0x006a9910: 47,
         0x006aa440: 90, 0x006aae80: 67, 0x006aaed0: 60, 0x006ab6e0: 768, 0x006ab9e0: 583, 0x006abc30: 257, 0x006b7b10:
         377, 0x006b8db0: 106, 0x006c19c0: 98, 0x006c1a30: 134, 0x006c1ac0: 200, 0x006c1b90: 200, 0x006c2ce0: 120,
         0x006c47f0: 419, 0x006c7140: 1359, 0x006c7790: 379, 0x006ca200: 637, 0x006cdb60: 735, 0x006cde40: 385,
         0x006cefe0: 306, 0x006d1dc0: 2499, 0x006d4ab0: 2315, 0x006d7270: 944, 0x00713d60: 77, 0x0071d670: 229,
         0x0071eb20: 79, 0x00724ee0: 312, 0x0072edd0: 113, 0x0074f210: 12, 0x00752630: 105, 0x007530f0: 82, 0x007531b0:
         80, 0x007535d0: 398, 0x00753760: 398, 0x00753e70: 15, 0x00753e80: 15, 0x007545a0: 53, 0x00755260: 103,
         0x00756000: 175, 0x007560b0: 407, 0x00756510: 85, 0x00756570: 143, 0x00757530: 249, 0x00758cc0: 1633,
         0x0075ef70: 9, 0x0075f330: 85, 0x0075f790: 82, 0x007602c0: 178, 0x007627f0: 38, 0x007680e0: 100, 0x0076a3e0:
         45, 0x0076a7f0: 202, 0x0076bbc0: 112, 0x0076bc30: 97, 0x0076cdd0: 122, 0x0076d4c0: 8, 0x0076d530: 8,
         0x0076d5d0: 8, 0x0076d620: 8, 0x0076d790: 5, 0x0076d7e0: 14, 0x0076db30: 14, 0x0076dc80: 18, 0x0076de70: 20,
         0x0076de80: 4, 0x0077a080: 120, 0x0077a1e0: 34, 0x0077a2f0: 31, 0x0077d850: 192, 0x00787ae0: 31, 0x00796260:
         93, 0x007963b0: 107, 0x0079a460: 11, 0x0079a520: 18, 0x0079a570: 8, 0x0079ac50: 118, 0x0079acd0: 173,
         0x0079b9d0: 30, 0x007bb780: 23, 0x007c7cc0: 58, 0x007c8a80: 171, 0x007cad40: 531, 0x007caf90: 107, 0x007cc8a0:
         391, 0x007cd0b0: 1190, 0x007cda50: 798, 0x007ce600: 7, 0x007dafe0: 176, 0x007fd120: 30, 0x00807eb0: 212,
         0x0099bda0: 4}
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
    outd = os.path.join(gamevm.OUT, 'w2mov', save)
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
