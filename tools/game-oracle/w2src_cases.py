"""W2-SRC: the original's calls of the search 00727600 under SHORTLIST_MAN's
hourly pass 006a28a0 (its L2 steps), for the checks of
src/game/game-day-src.js (docs/game-day.md, W2-SRC).

The original runs again from each 006a28a0 L2 pre record of
copy/game-oracle/w2steps/<save>/ listed (one pass over the records) to the
step's end. Each outermost call of 00727600 (its recursive calls are part of
it) is recorded in copy/game-oracle/w2src/<save>/:

  c<k>-<i>-pre.cmgs     the change from the step's pre record to the state at
                        the entry (meta: esp after the call, the 18 stack
                        words, the registers)
  c<k>-<i>-post.cmgs    the change from there to the state at its return
                        (meta: eax)
  c<k>-<i>-calls.json.gz  each call it makes (at any depth) of a function in
                        FRONT (006861d0, 00725b70, and the targets of its vf
                        0x84 call not in PORTS_FILE), in order:
      entry: fn, ecx, esp (the return address slot), the 13 / 18 stack words,
             the registers, the counters (tick, rand, brk, live), `w` the
             bytes outside the stack written since the previous entry or
             return (runs: [address, hex]), `stk` the stack from esp + 4 up to
             the outer call's arguments' end, `a5` / `a15` the outer call's
             result arrays (a3 + a4 dwords each);
      return: eax, the counters, `w` the bytes outside the stack it wrote,
             `dead` the stack [esp - DEAD, esp + 4 + 4 x its words) it left,
             and `full` when the allocator changed in it (then
             f<k>-<i>-<j>-post.cmgs holds the state at its return as a delta
             from the step's pre record).
  f<k>-<i>-<j>-pre.cmgs  besides, a full delta from the step's pre record at
                        sampled entries (the first of each outer call and every
                        SAMPLE-th): the checks compare the whole state there.
  s<k>-<function>-<i>-pre / -post   calls of the small functions in TARGETS
                        made inside an outer call (at most MAX_PER per
                        function and step)

The bytes outside the stack are followed by memory write hooks while an outer
call is open (the C runtime's Python stand-ins write without them: an
allocation inside a FRONT call is caught by the allocator's counters and
recorded in full).

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2src_cases.py PORTS_FILE SAVE STEP,STEP,...
"""
import gzip
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamevm  # noqa: E402
import gstate  # noqa: E402
import machine  # noqa: E402
import w2ma_cases as W  # noqa: E402
from unicorn import UC_HOOK_BLOCK, UC_HOOK_CODE, UC_HOOK_MEM_WRITE  # noqa: E402
from unicorn.x86_const import (UC_X86_REG_EAX, UC_X86_REG_ECX, UC_X86_REG_EDX,  # noqa: E402
                               UC_X86_REG_ESP, UC_X86_REG_EIP, UC_X86_REG_FPCW)

SETUP = 0x006a28a0
FUNC, FEND = 0x00727600, 0x0072866f
FRONT0 = {0x006861d0: 13, 0x00725b70: 18}
VF84_SITES = (0x00727b65, 0x00727ba5)
TARGETS = {0x00725500: 'ba-dtor', 0x00723f10: 'ba-set', 0x004c6f40: 'ba-vf20', 0x004c6f80: 'ba-vf24'}
MAX_PER = 3
SAMPLE = 40
DEAD = 0x400
STK_LO, STK_HI = machine.STACK, machine.STACK + machine.STACK_SIZE


def snap(mc):
    return gstate.freeze_files(mc.snapshot())


def runs(wr):
    """{address: byte} as [[address, hex], ...] runs"""
    out = []
    for a in sorted(wr):
        if out and out[-1][0] + len(out[-1][1]) == a:
            out[-1][1].append(wr[a])
        else:
            out.append([a, bytearray([wr[a]])])
    return [[a, bytes(b).hex()] for a, b in out]


def main():
    ports_file, save, steps = sys.argv[1], sys.argv[2], [int(a) for a in sys.argv[3].split(',')]
    ported = {int(x, 16) for x in open(ports_file).read().split()}
    stepd = os.path.join(gamevm.OUT, 'w2steps', save)
    outd = os.path.join(gamevm.OUT, 'w2src', save)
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
        front = dict(FRONT0)
        ev = {}
        skip = [None]
        outer = [None]        # {'name', 'sp' (after return), 'ra', 'state', 'top', 'a5', 'a15', 'n', 'log', 'hook'}
        fopen = [None]        # the open FRONT call: {'ra', 'sp', 'state', 'hook', 'j', 'cnt'}
        small = [None]        # the open small-function case
        wr = {}               # the bytes written outside the stack since the last event
        count = {}
        ncall = [0]
        mh = []
        nalloc = [0]          # the allocator's calls (alloc, free: the CRT stand-ins write no hook)
        a0, f0 = mc.alloc, mc.free

        def alloc(*a, **kw):
            nalloc[0] += 1
            return a0(*a, **kw)

        def free(*a, **kw):
            nalloc[0] += 1
            return f0(*a, **kw)
        mc.alloc, mc.free = alloc, free

        def on_w(uc_, access, addr, size, value, _):
            for i in range(size):
                wr[addr + i] = (value >> (8 * i)) & 0xff

        def cnt():
            return [mc.tick, mc.rand_state, mc.brk, mc.live, nalloc[0]]

        def h_func(uc_, addr, size, _):
            if skip[0] == addr:
                skip[0] = None
                return
            if outer[0] is None:
                ev['e'] = 'enter'
                uc_.emu_stop()

        def h_front(uc_, addr, size, _):
            if skip[0] == addr:
                skip[0] = None
                return
            if outer[0] is None or fopen[0] is not None or small[0] is not None or addr not in front:
                return
            ra = W.r32(mc, uc_.reg_read(UC_X86_REG_ESP))
            if not (FUNC <= ra < FEND):
                return
            ev['e'] = 'front'
            uc_.emu_stop()

        def h_small(uc_, addr, size, _):
            if skip[0] == addr:
                skip[0] = None
                return
            if outer[0] is None or fopen[0] is not None or small[0] is not None:
                return
            if count.get(addr, 0) >= MAX_PER:
                return
            ev['e'] = 'small'
            uc_.emu_stop()

        def h_ra(uc_, addr, size, which):
            o = {'outer': outer, 'front': fopen, 'small': small}[which][0]
            if o is not None and addr == o['ra'] and uc_.reg_read(UC_X86_REG_ESP) >= o['sp']:
                ev['e'] = 'ret-' + which
                uc_.emu_stop()

        def h_site(uc_, addr, size, _):
            if outer[0] is None:
                return
            ins = bytes(uc_.mem_read(addr, size))
            rr = {0: UC_X86_REG_EAX, 1: UC_X86_REG_ECX, 2: UC_X86_REG_EDX}[ins[1] & 7]
            tgt = W.r32(mc, (uc_.reg_read(rr) + 0x84) & 0xffffffff)
            key = f'{addr:08x}->{tgt:08x}'
            out['vcalls'][key] = out['vcalls'].get(key, 0) + 1
            if tgt not in ported and tgt not in front:
                front[tgt] = 0
                hooks.append(uc_.hook_add(UC_HOOK_BLOCK, h_front, None, tgt, tgt))
                uc_.ctl_remove_cache(tgt, tgt + 1)

        hooks = [uc.hook_add(UC_HOOK_BLOCK, h_func, None, FUNC, FUNC)]
        for a in front:
            hooks.append(uc.hook_add(UC_HOOK_BLOCK, h_front, None, a, a))
        for a in TARGETS:
            hooks.append(uc.hook_add(UC_HOOK_BLOCK, h_small, None, a, a))
        for a in VF84_SITES:
            hooks.append(uc.hook_add(UC_HOOK_CODE, h_site, None, a, a))

        def add_ra(ra, which):
            hk = uc.hook_add(UC_HOOK_BLOCK, h_ra, which, ra, ra)
            uc.ctl_remove_cache(ra, ra + 1)
            return hk

        def take_w():
            x = runs(wr)
            wr.clear()
            return x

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
                name = f'c{k}-{ncall[0]}'
                ncall[0] += 1
                args = [W.r32(mc, sp + 4 + 4 * j) for j in range(18)]
                s0 = snap(mc)
                h, pay = gstate.record(base, s0, {'kind': 'pre', 'case': name, 'step': k, 'ecx': regs['ecx'],
                                                  'esp': sp + 4, 'args': args, 'regs': regs})
                gstate.write(os.path.join(outd, f'{name}-pre.cmgs'), h, pay)
                sx = lambda v: v - 256 if v >= 128 else v  # noqa: E731
                n = sx(args[3] & 0xff) + sx(args[4] & 0xff)
                ra = W.r32(mc, sp)
                outer[0] = {'name': name, 'sp': sp + 4, 'ra': ra, 'state': s0, 'top': sp + 4 + 0x48,
                            'a5': args[5], 'a15': args[15], 'n': max(n, 0), 'log': [], 'nf': 0}
                outer[0]['hook'] = add_ra(ra, 'outer')
                out['calls'][name] = {'step': k, 'ra': f'{ra:08x}', 'args': args}
                wr.clear()
                mh[:] = [uc.hook_add(UC_HOOK_MEM_WRITE, on_w, None, 0, STK_LO - 1),
                         uc.hook_add(UC_HOOK_MEM_WRITE, on_w, None, STK_HI, 0xffffffff)]
                skip[0] = pc
            elif e == 'front':
                o = outer[0]
                j = o['nf']
                o['nf'] += 1
                na = front.get(pc, 0)
                rec = {'fn': f'{pc:08x}', 'ecx': regs['ecx'], 'esp': sp,
                       'args': [W.r32(mc, sp + 4 + 4 * i) for i in range(na)], 'regs': regs, 'cnt': cnt(),
                       'w': take_w(), 'stk': bytes(uc.mem_read(sp + 4, o['top'] - sp - 4)).hex()}
                if o['n']:
                    rec['a5'] = bytes(uc.mem_read(o['a5'], 4 * o['n'])).hex()
                    if o['a15']:
                        rec['a15'] = bytes(uc.mem_read(o['a15'], 4 * o['n'])).hex()
                if j == 0 or j % SAMPLE == 0 or pc != 0x006861d0:
                    s1 = snap(mc)
                    h, pay = gstate.record(base, s1, {'kind': 'pre', 'case': f"f{o['name'][1:]}-{j}", 'step': k})
                    gstate.write(os.path.join(outd, f"f{o['name'][1:]}-{j}-pre.cmgs"), h, pay)
                    rec['sample'] = 1
                o['log'].append(rec)
                ra = W.r32(mc, sp)
                fopen[0] = {'ra': ra, 'sp': sp + 4, 'j': j, 'cnt': cnt(), 'na': na}
                fopen[0]['hook'] = add_ra(ra, 'front')
                skip[0] = pc
            elif e == 'ret-front':
                o, fo = outer[0], fopen[0]
                fopen[0] = None
                uc.hook_del(fo['hook'])
                rsp = fo['sp'] - 4
                rec = {'eax': regs['eax'], 'cnt': cnt(), 'w': take_w(),
                       'dead': bytes(uc.mem_read(rsp - DEAD, DEAD + 4 + 4 * fo['na'])).hex()}
                if cnt()[2:] != fo['cnt'][2:]:
                    # the allocator changed: the state at the return as a full
                    # delta from the step's pre record
                    s2 = snap(mc)
                    h, pay = gstate.record(base, s2, {'kind': 'post', 'eax': regs['eax']})
                    gstate.write(os.path.join(outd, f"f{o['name'][1:]}-{fo['j']}-post.cmgs"), h, pay)
                    rec['full'] = 1
                o['log'].append(rec)
                skip[0] = pc
            elif e == 'small':
                i = count.get(pc, 0)
                count[pc] = i + 1
                name = f's{k}-{pc:08x}-{i}'
                out['cases'][name] = {'step': k, 'fn': f'{pc:08x}', 'call': outer[0]['name']}
                s1 = snap(mc)
                h, pay = gstate.record(base, s1, {'kind': 'pre', 'case': name, 'step': k, 'ecx': regs['ecx'],
                                                  'esp': sp + 4, 'args': [W.r32(mc, sp + 4 + 4 * j) for j in range(8)],
                                                  'regs': regs})
                gstate.write(os.path.join(outd, f'{name}-pre.cmgs'), h, pay)
                ra = W.r32(mc, sp)
                small[0] = {'ra': ra, 'sp': sp + 4, 'name': name, 'state': s1}
                small[0]['hook'] = add_ra(ra, 'small')
                skip[0] = pc
            elif e == 'ret-small':
                oc = small[0]
                small[0] = None
                uc.hook_del(oc['hook'])
                end = snap(mc)
                h, pay = gstate.record(oc['state'], end, {'kind': 'post', 'case': oc['name'], 'eax': regs['eax']})
                gstate.write(os.path.join(outd, f"{oc['name']}-post.cmgs"), h, pay)
                out['cases'][oc['name']]['eax'] = regs['eax']
                skip[0] = pc
            elif e == 'ret-outer':
                o = outer[0]
                outer[0] = None
                uc.hook_del(o['hook'])
                for x in mh:
                    uc.hook_del(x)
                mh.clear()
                wr.clear()
                end = snap(mc)
                h, pay = gstate.record(o['state'], end, {'kind': 'post', 'case': o['name'], 'eax': regs['eax']})
                gstate.write(os.path.join(outd, f"{o['name']}-post.cmgs"), h, pay)
                with gzip.open(os.path.join(outd, f"{o['name']}-calls.json.gz"), 'wt') as f:
                    json.dump(o['log'], f)
                c = out['calls'][o['name']]
                c['eax'] = regs['eax']
                c['front'] = o['nf']
                print(o['name'], 'returned', hex(regs['eax']), 'front calls', o['nf'], flush=True)
                skip[0] = pc
        assert outer[0] is None
        for hb in hooks:
            uc.hook_del(hb)
        print(k, 'done', ncall[0], flush=True)
        del mc
        json.dump(out, open(idx_path, 'w'), indent=1)


if __name__ == '__main__':
    main()
