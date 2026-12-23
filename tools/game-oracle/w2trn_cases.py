"""W2-TRN: the original's calls of the functions of src/game/game-day-trn.js
(TARGETS: 0078f8b0, 006da2c0, 006db8b0, 006dc310, 007155d0 and what is
under them), for its checks (docs/game-day.md, section 45). The method is that
of w2med_cases.py, with these differences:

  - a call is kept when it takes a branch edge no kept call took before, or
    when it is the first from its return address (over all the steps);
  - calls made inside a call of FRONTIER are left out (they belong to its
    port);
  - index.json also has the call's "depth": the bytes of its frame that the
    way out it takes gives back (read from the original's own code: what the
    last block pops and adds to esp; for a frame aligned to 8, down to its
    lowest saved register);
  - a call of FRONTIER kept in full also lists the "stale" bytes of its
    callers' frames: those last written before the function whose frame they
    are in was entered (locals it has not set yet: what earlier calls left
    there; frames of TARGETS and MORE only). The ports do not leave the same;
  - only 00680150 is ever kept "light" (its first FULL calls in every recorded
    call are not).

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2trn_cases.py SAVE STEP,STEP,...
"""
import array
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
from unicorn import UC_HOOK_BLOCK, UC_HOOK_MEM_WRITE  # noqa: E402
from unicorn.x86_const import UC_X86_REG_ECX, UC_X86_REG_ESP, UC_X86_REG_EIP, UC_X86_REG_FPCW  # noqa: E402

# function -> its size in bytes
SIZES = {0x00401960: 32, 0x0040f510: 249, 0x00418370: 264, 0x00435a10: 7, 0x00436850: 104, 0x00437710: 318, 0x00437850:
         306, 0x004959b0: 124, 0x004b7920: 264, 0x004f02c0: 91, 0x00522cd0: 4, 0x00522cf0: 4, 0x00522d00: 4,
         0x00522d10: 4, 0x00522d20: 4, 0x00522d30: 4, 0x00522d50: 4, 0x00522d60: 10, 0x00522da0: 30, 0x00531a60: 6,
         0x00535b90: 4, 0x00535ba0: 4, 0x00535bc0: 4, 0x00535be0: 4, 0x00535bf0: 4, 0x00535c00: 4, 0x00535c10: 4,
         0x00535c20: 7, 0x00535c30: 7, 0x00535c40: 7, 0x00535c50: 7, 0x00537c50: 8, 0x00580280: 214, 0x00581b10: 19,
         0x00581e70: 208, 0x005822e0: 134, 0x00582370: 159, 0x005824b0: 15, 0x005824c0: 430, 0x00582670: 43,
         0x00582ff0: 302, 0x00583b50: 28, 0x00584300: 55, 0x00584700: 166, 0x005847b0: 15, 0x00586770: 921, 0x005870c0:
         320, 0x00587200: 1253, 0x00589170: 141, 0x00589200: 125, 0x00589ed0: 603, 0x0058b270: 637, 0x005d8670: 2276,
         0x005dab40: 89, 0x005db860: 141, 0x005dba10: 673, 0x005ed400: 62, 0x00616a90: 104, 0x00640630: 348,
         0x00649430: 72, 0x0064a9d0: 103, 0x0064bf90: 5, 0x0064bfb0: 30, 0x0064bfd0: 83, 0x0064c0b0: 79, 0x0064c140: 5,
         0x0064cb10: 66, 0x0064f3a0: 645, 0x0064f990: 450, 0x0064fe90: 62, 0x006604f0: 101, 0x00678470: 32, 0x0067e1a0:
         139, 0x006859b0: 1091, 0x006c0e30: 957, 0x006c1210: 592, 0x006c1460: 1212, 0x006c1c60: 192, 0x006c1d20: 959,
         0x006c2120: 34, 0x006c2650: 98, 0x006c2b50: 67, 0x006c3130: 89, 0x006c3d60: 313, 0x006c3f30: 129, 0x006c4c70:
         239, 0x006c50e0: 359, 0x006c59b0: 87, 0x006c6100: 450, 0x006c6980: 729, 0x006c6f70: 222, 0x006c7050: 231,
         0x006c7910: 625, 0x006c7e10: 128, 0x006c7e90: 332, 0x006c8bd0: 198, 0x006c95e0: 115, 0x006c9730: 120,
         0x006c97b0: 233, 0x006ca520: 142, 0x006cab10: 153, 0x006cabb0: 153, 0x006cb450: 306, 0x006ccf10: 608,
         0x006cd740: 215, 0x006ce540: 455, 0x006cee80: 346, 0x006cf120: 722, 0x006d1140: 460, 0x006d1310: 213,
         0x006d2790: 1049, 0x006d3960: 824, 0x006d3d60: 1959, 0x006d4540: 389, 0x006d46d0: 442, 0x006d53e0: 534,
         0x006d6700: 1771, 0x006d7620: 223, 0x006d8e10: 589, 0x006d9060: 223, 0x006d9be0: 864, 0x006d9f40: 335,
         0x006da090: 556, 0x006da2c0: 1920, 0x006daa40: 1533, 0x006db050: 615, 0x006db410: 819, 0x006db750: 303,
         0x006db8b0: 416, 0x006dba70: 1212, 0x006dbf70: 723, 0x006dc250: 181, 0x006dc310: 577, 0x00713d20: 49,
         0x00713f30: 627, 0x007141c0: 3268, 0x00714f80: 140, 0x00715010: 379, 0x007151f0: 102, 0x007153b0: 180,
         0x00715470: 229, 0x007155d0: 6343, 0x00716ef0: 5034, 0x007190d0: 108, 0x00719260: 335, 0x007193b0: 39,
         0x007193e0: 388, 0x00719570: 18, 0x007199a0: 101, 0x00719a10: 105, 0x00719a80: 113, 0x00719b00: 8, 0x00719b10:
         295, 0x00719c40: 200, 0x00719d40: 174, 0x00719e20: 26, 0x00719ec0: 209, 0x00719fa0: 77, 0x00722540: 9,
         0x00722d60: 46, 0x007252e0: 170, 0x00725690: 159, 0x007259d0: 159, 0x00726c60: 4, 0x00726c80: 18, 0x00726dd0:
         16, 0x007383a0: 1102, 0x00738930: 638, 0x00755580: 14, 0x007555c0: 7, 0x007555f0: 7, 0x007564a0: 101,
         0x007680c0: 25, 0x00769420: 135, 0x0076a7d0: 32, 0x0076de90: 14, 0x0076df00: 14, 0x0076df20: 14, 0x0076df40:
         14, 0x0076eeb0: 29, 0x0076f980: 126, 0x0078f8b0: 919, 0x0078fc80: 20, 0x0079b270: 14, 0x007e4ae0: 3,
         0x00807360: 560, 0x00807c20: 569, 0x00807f90: 229, 0x00989610: 100, 0x0098abb0: 891, 0x0098af30: 106,
         0x009b0cb0: 139, 0x009b8160: 4}
TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
# functions not ported (or by another stream) -> stack arguments
FRONTIER = {0x00680150: 5, 0x006d7270: 2, 0x00693610: 4, 0x005885d0: 1, 0x0069ca50: 8}
LIGHT = {0x00680150}
# other ported functions whose frames are looked at for stale bytes
MORE = [0x0064fd50, 0x00691f00]
FULL = 6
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


# where calls of FRONTIER made by a function that is no target return to: the
# end of such a call is seen by a hook there (W2b-REC3)
BACK = set()


def survey(st):
    """pass 1: function -> its calls in order: [return address, edges].
    Run again when a FRONTIER call came from a function that is no target:
    its end was not seen the first time (W2b-REC3)."""
    while True:
        n = len(BACK)
        calls = survey_once(st)
        if len(BACK) == n:
            return calls
        gc.collect()


def survey_once(st):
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
            sp = uc_.reg_read(UC_X86_REG_ESP)
            if len(lst) >= MAX_CALLS or sp < inside[0]:
                lst.append(None)
                return
            lst.append([W.r32(mc, uc_.reg_read(UC_X86_REG_ESP)), set()])
            last[fn] = addr
            return
        if inside[0] and uc_.reg_read(UC_X86_REG_ESP) > inside[0]:
            inside[0] = 0             # (back in its caller)
        c = lst[-1] if lst else None
        if c is not None:
            c[1].add((last[fn], addr))
            last[fn] = addr

    inside = [0]                  # the entry esp of a call of FRONTIER under way

    def hook_front(uc_, addr, size, _):
        sp = uc_.reg_read(UC_X86_REG_ESP)
        if sp >= inside[0]:
            inside[0] = sp if addr in FRONTIER else 0
            if inside[0]:
                ra = W.r32(mc, sp)
                if not any(a <= ra <= end for a, end in TARGETS.items()):
                    BACK.add(ra)

    def hook_back(uc_, addr, size, _):
        if inside[0] and uc_.reg_read(UC_X86_REG_ESP) > inside[0]:
            inside[0] = 0

    for a in sorted(BACK):
        uc.hook_add(UC_HOOK_BLOCK, hook_back, None, a, a)
    for a in list(TARGETS) + sorted(FRONTIER):       # (before the edges' hooks)
        uc.hook_add(UC_HOOK_BLOCK, hook_front, None, a, a)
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
    ev, skip, stack, count, nf = {}, [None], [], {}, [0]

    # the call number (of TARGETS and MORE) at each stack byte's last write
    slo, shi = next((lo, hi) for name, lo, hi in mc.regions() if name == 'stack')
    age = array.array('I', bytes(4 * (shi - slo)))
    now = {n: array.array('I', [0] * n) for n in (1, 2, 4, 8)}
    frames, calls_ = [], [0]
    again = [None]

    def hook_frame(uc_, addr, size, _):
        sp = uc_.reg_read(UC_X86_REG_ESP)
        if again[0] == addr:              # the entry again, after a stop at it
            again[0] = None
            return
        while frames and frames[-1][0] <= sp:
            frames.pop()
        calls_[0] += 1
        frames.append((sp, calls_[0]))
        for n in now:
            now[n] = array.array('I', [calls_[0]] * n)

    def hook_stack(uc_, access, addr, size, value, _):
        age[addr - slo:addr - slo + size] = now[size] if size in now else array.array('I', [calls_[0]] * size)

    def stale(sp):
        out_, at = [], sp + 4
        for f, n in reversed([x for x in frames if x[0] > sp]):
            for a in range(at, f):
                if age[a - slo] < n:
                    if out_ and out_[-1][0] + out_[-1][1] == a:
                        out_[-1][1] += 1
                    else:
                        out_.append([a, 1])
            at = f + 4
        return out_

    uc.hook_add(UC_HOOK_MEM_WRITE, hook_stack, None, slo, shi)

    for a in list(TARGETS) + MORE:            # (before the hooks that stop there)
        uc.hook_add(UC_HOOK_BLOCK, hook_frame, None, a, a)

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
                    light = light and pc in LIGHT and o['nf'][pc] > FULL
            else:
                name = f"s{k}-{pc:08x}-{ev['i']}"
                rec = out['cases'][name] = {'step': k, 'fn': f'{pc:08x}', 'ra': f'{ra:08x}',
                                             'depth': want[pc][ev['i']][1], 'frontier': []}
                if want[pc][ev['i']][0]:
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
                if pc in FRONTIER:
                    rec['stale'] = stale(sp)
            hk = uc.hook_add(UC_HOOK_BLOCK, hook_ra, None, ra, ra)
            uc.ctl_remove_cache(ra, ra + 1)       # a translated block would not see the new hook
            stack.append({'ra': ra, 'sp': sp + 4, 'name': name, 'hook': hk, 'fn': pc, 'rec': rec, 'nf': {},
                          'light': before if light else None})
            skip[0] = pc
            again[0] = pc if pc in TARGETS or pc in MORE else None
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
    outd = os.path.join(gamevm.OUT, 'w2trn', save)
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
