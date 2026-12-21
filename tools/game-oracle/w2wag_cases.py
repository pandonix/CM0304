"""W2-WAG: the original's calls of 0077d910 and 0077e0d0 (a club finance
object's vf 0x20: the wage limit for a person; ret 0xc) and of the small
functions under them, for the checks of src/game/game-day-wag.js
(docs/game-day.md, W2-WAG).

The original runs from each pre record of copy/game-oracle/w2steps/<save>/
listed (005ddfb0 L2, 006a28a0 L2 or 006a3450 L1) to the step's end, twice:

  pass 1  block hooks on the functions' own code: the branch edges (block ->
          next block of the same function) of each call. A call is chosen
          when it takes an edge no call took before (over all the steps of
          the run), or when it is the 1st, 2nd, 4th, 8th ... call from its
          return address in the step, up to PER_CALLER (FUNCS) or PER_SMALL.
          Only the edge sets and the chosen numbers are kept.
  pass 2  the chosen calls are recorded in copy/game-oracle/w2wag/<save>/:

  v<k>-<function>-<i>-pre / -post.cmgs   a call of one of FUNCS (i: its
                     number in the step): the change from the step's pre
                     record to the entry (meta: ecx, esp after the call,
                     sixteen stack words, the registers), and from there to
                     its return (meta: eax)
  s<k>-<function>-<i>-pre / -post  a call of a small function (TARGETS)
  f<k>-<n>-pre / -post  the calls of the functions not ported (FRONTIER)
                     inside a recorded call; every recorded call lists its
                     own, in order

index.json lists them, the edges taken and the call counts. With --survey
only pass 1 runs, and counts.json is written instead.

With --vary: real states, varied arguments (vary(); vary.json and
x<k>-<function>-<i>-pre.cmgs).

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2wag_cases.py SAVE STEP,STEP,... [--survey | --vary]
"""
import gc
import json
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamevm  # noqa: E402
import gstate  # noqa: E402
import machine  # noqa: E402
import w2ma_cases as W  # noqa: E402
from unicorn import UC_HOOK_BLOCK, UC_HOOK_MEM_WRITE, UcError  # noqa: E402
from unicorn.x86_const import UC_X86_REG_EAX, UC_X86_REG_ECX, UC_X86_REG_ESP, UC_X86_REG_EIP, UC_X86_REG_FPCW  # noqa: E402

SETUPS = {'005ddfb0', '006a28a0', '006a3450', '005df060'}
FUNCS = {0x0077d910: 1909, 0x0077e0d0: 7675}
FRONTIER = {0x00777320, 0x00776b30}
SIZES = {0x00764fd0: 1325, 0x00411df0: 18, 0x00411e30: 18, 0x00411e50: 18, 0x0052f080: 18, 0x005e1ef0: 63,
         0x00755b40: 39, 0x0077a4c0: 133, 0x00771300: 7,
         0x00755630: 7}
TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
RANGES = {**TARGETS, **{a: a + n - 1 for a, n in FUNCS.items()}}
PER_CALLER, PER_SMALL = 3, 2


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
    want = {a: {} for a in RANGES}
    n = dict.fromkeys(want, 0)
    last = dict.fromkeys(want, 0)
    ras = {}

    def hook(uc_, addr, size, fn):
        if addr == fn:
            i = n[fn]
            n[fn] = i + 1
            key = (fn, W.r32(mc, uc_.reg_read(UC_X86_REG_ESP)))
            c = ras[key] = ras.get(key, 0) + 1
            if c & (c - 1) == 0 and c < 1 << (PER_CALLER if fn in FUNCS else PER_SMALL):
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
    return want, {f'{a:08x}': c for a, c in n.items() if c}, {f'{f:08x}<{r:08x}': c for (f, r), c in ras.items() if f in FUNCS}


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
            elif pc in FUNCS:
                name = f"v{k}-{pc:08x}-{ev['i']}"
                rec = out['calls'][name] = {'step': k, 'fn': f'{pc:08x}', 'ra': f'{ra:08x}', 'frontier': []}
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


# ---- real states, varied arguments ---------------------------------------------

BASES, VARIANTS = 6, 80
FRAME_LOW = {0x0077d910: 0x18, 0x0077e0d0: 0x60}
RETS = {0x0077dfdf, 0x0077f916, 0x0077f933}          # after the calls of FRONTIER
KINDS = (0, 2, 3, 0xc, 0xe, 0x10, 0x11, 0x12, 0x14, 0x1a, 0x1c)
IDS = (0x671, 0x87, 0x81, 0x319, 0x2fd, 0x31c, 0x314, 0x308, 0x2f9, 0x2f5, 0x6e, 0x2d, 0x300, 0x99)
EDGES_OF = {**{a: a + n - 1 for a, n in FUNCS.items()}, 0x00764fd0: TARGETS[0x00764fd0]}


def id_field(mc, o):
    """the offset of the field an object's vf 8 returns (mov eax, [ecx + n]; ret), or None"""
    b = bytes(mc.uc.mem_read(W.r32(mc, W.r32(mc, o) + 8), 8))
    if b[:2] == b'\x8b\x41' and b[3] == 0xc3:
        return b[2]
    if b[:2] == b'\x8b\x81' and b[6] == 0xc3:
        return int.from_bytes(b[2:6], 'little')
    return None


def callf(mc, fn, ecx, *args):
    """eax of a function of the original called here, what it writes and the
    registers put back"""
    uc = mc.uc
    ctx, log = uc.context_save(), []
    sp = uc.reg_read(UC_X86_REG_ESP) - 0x400
    hk = uc.hook_add(UC_HOOK_MEM_WRITE, lambda u, acc, a, n, v, _: log.append((a, bytes(u.mem_read(a, n)))))
    uc.ctl_flush_tb()
    log.append((sp, bytes(uc.mem_read(sp, 0x20))))
    for j, x in enumerate((machine.SENTINEL,) + args):
        W.w32(mc, sp + 4 * j, x)
    uc.reg_write(UC_X86_REG_ESP, sp)
    uc.reg_write(UC_X86_REG_ECX, ecx)
    uc.emu_start(fn, machine.SENTINEL, count=1_000_000)
    r = uc.reg_read(UC_X86_REG_EAX)
    uc.hook_del(hk)
    uc.ctl_flush_tb()
    for x, old in reversed(log):
        uc.mem_write(x, old)
    uc.context_restore(ctx)
    return r


def pokes(mc, rng, t, con, comp, own, look):
    """[address, bytes, value]: fields of the club, its nation, its finances
    and the person's contract set to other values"""
    out = []

    def some(p, a, n, *vals):
        if rng.random() < p:
            out.append([a, n, rng.choice(vals) & ((1 << 8 * n) - 1)])
    club = W.r32(mc, t + 8)
    some(.02, t + 8, 4, 0)
    some(.12, t + 0x92, 1, 1)
    if comp and rng.random() < .05 and id_field(mc, comp) is not None:
        out.append([comp + id_field(mc, comp), 4, 0x28])
    some(.4, t + 4, 4, -200000, 0, 30000, 400000, 2000000, 20000000)
    some(.35, t + 0x6c, 4, 0, 900, 4000, 9000, 20000, 60000, 1500000)
    some(.1, t + 0x74, 4, 0, -2000000)
    for y in (0x190, 0x13c):
        some(.35, t + y + 0x4c, 4, 0, 5000, 50000, 300000, 3000000)
    if con:
        some(.5, con + 0x10, 4, 300, 2000, 9000, 40000)
    team = look(0x004027f0, own) if own else 0
    if team and rng.random() < .06:               # no competition
        out.extend([[team + 0x30, 4, 0], [team + 0x34, 4, 0]])
    if not club:
        return out
    some(.04, club + 0x60, 1, 0)
    for c, p in ((club, .45), (own, .2)):
        first = look(0x00752b10, c, 0) if c else 0
        if first:
            some(p, first + 0x48, 2, 300, 900, 2000, 3200, 3700, 4500, 5000, 5400, 5900, 6500, 7400, 9000, 9900)
    some(.5, club + 0xa8, 4, 500, 9000, 17000, 22000, 28000, 34000, 42000, 60000)
    some(.3, club + 0xa3, 1, 1, 1, 2, 2, 3)
    some(.4, club + 0x134, 1, -2, -2, -1, -1, 0, 0, 1, 1, 2, 2, 3)
    nat = W.r32(mc, club + 0x9c)
    if nat:
        some(.3, nat + 0xa4, 1, 1, 2, 3, 4)
        some(.3, nat + 0x114, 1, 0, 1, 2, 3)
        some(.3, nat + 0xa7, 1, 2, 6, 10, 14, 19, 45)
        k = id_field(mc, nat)
        if k is not None:
            some(.45, nat + k, 4, *IDS)
    return out


def vary(st, k, outd, out):
    """At the entries of BASES evenly spaced calls of each of FUNCS in the
    step (recorded as x<k>-<function>-<i>-pre.cmgs) the original runs
    VARIANTS times with other finance objects, persons, kinds, statuses and
    fields (pokes()), what it writes undone in between. For each: eax, its
    frame with the argument slots, the bytes left changed outside the stack,
    the calls of FRONTIER with what they wrote, the edges. Those on which
    the original faults are counted and left out."""
    mc, base = start(st)
    uc = mc.uc
    calls, var = [], {'on': False}

    def see(uc_, addr, size, _):
        sp = uc_.reg_read(UC_X86_REG_ESP)
        calls.append((addr, uc_.reg_read(UC_X86_REG_ECX), W.r32(mc, sp + 4)))
    hs = [uc.hook_add(UC_HOOK_BLOCK, see, None, a, a) for a in FUNCS]
    uc.emu_start(int(st['meta']['callee'], 16), machine.SENTINEL, count=4_000_000_000)
    assert uc.reg_read(UC_X86_REG_EIP) == machine.SENTINEL
    for x in hs:
        uc.hook_del(x)
    del mc, uc
    gc.collect()
    fins, people = sorted({c[1] for c in calls}), sorted({c[2] for c in calls if c[2]})
    want = {}
    for a in FUNCS:
        n = sum(1 for c in calls if c[0] == a)
        want[a] = {j * n // BASES for j in range(min(BASES, n))}
    mc, base = start(st)
    uc = mc.uc
    count, skip, ev, cons, comps, kept = dict.fromkeys(FUNCS, 0), [False], {}, {}, {}, {}

    def look(fn, *a):
        if (fn, a) not in kept:
            var['on'] = False
            busy = skip[0]
            kept[fn, a] = callf(mc, fn, *a)
            skip[0] = busy
        return kept[fn, a]

    def entry(uc_, addr, size, _):
        if var['on']:
            return
        if skip[0]:
            skip[0] = False
            return
        i = count[addr]
        count[addr] += 1
        if i in want[addr]:
            ev['i'] = i
            uc_.emu_stop()

    def write(uc_, acc, addr, size, value, _):
        var['log'].append((addr, bytes(uc_.mem_read(addr, size))))

    def edge(uc_, addr, size, fn):
        if var['on']:
            var['edges'].add((fn, var['last'].get(fn, fn), addr))
            var['last'][fn] = addr
            if addr in RETS and 'from' in var['fr'][-1]:   # (0077f933 comes after 0077f916 too)
                x = var['fr'][-1]
                away = {b + o for b, old in var['log'][x.pop('from'):] for o in range(len(old))}
                sp = x.pop('sp')
                x['w'] = [[b, uc_.mem_read(b, 1)[0]] for b in sorted(away) if not sp - 0x10000 <= b < sp + 24]
                x['eax'] = uc_.reg_read(UC_X86_REG_EAX)

    def front(uc_, addr, size, _):
        if var['on']:
            sp = uc_.reg_read(UC_X86_REG_ESP)
            var['fr'].append({'fn': f'{addr:08x}', 'args': [W.r32(mc, sp + 4 + 4 * j) for j in range(5)],
                              'from': len(var['log']), 'sp': sp})

    for a in FUNCS:
        uc.hook_add(UC_HOOK_BLOCK, entry, None, a, a)
    for a, e in EDGES_OF.items():
        uc.hook_add(UC_HOOK_BLOCK, edge, a, a, e)
    for a in FRONTIER:
        uc.hook_add(UC_HOOK_BLOCK, front, None, a, a)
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
        if 'i' not in ev:
            continue
        sp = uc.reg_read(UC_X86_REG_ESP)
        regs = {nm: uc.reg_read(r) for nm, r in W.REGS}
        name = f"x{k}-{pc:08x}-{ev['i']}"
        args = [W.r32(mc, sp + 4 + 4 * j) for j in range(3)]
        h, pay = gstate.record(base, snap(mc), {'kind': 'pre', 'case': name, 'step': k, 'ecx': regs['ecx'],
                                                'esp': sp + 4, 'args': args, 'regs': regs})
        gstate.write(os.path.join(outd, f'{name}-pre.cmgs'), h, pay)
        ctx = uc.context_save()
        rng = random.Random(f"{out['save']}/{name}")
        rows = []
        kept.clear()
        for _ in range(VARIANTS):
            t = regs['ecx'] if rng.random() < .4 else rng.choice(fins)
            fn = W.r32(mc, W.r32(mc, t) + 0x20)
            who = args[0] if rng.random() < .3 else rng.choice(people) if rng.random() < .97 else 0
            a = [who, 1 if rng.random() < .75 else rng.choice(KINDS),
                 rng.randrange(1, 7) if rng.random() < .9 else rng.choice((0, 7, 8, 0xff))]
            own = look(W.r32(mc, W.r32(mc, who) + 0x98), who) if who else 0
            if own and rng.random() < .5 and W.r32(mc, own + 0xd0):     # his own club's
                t = W.r32(mc, own + 0xd0)
                fn = W.r32(mc, W.r32(mc, t) + 0x20)
            poke = pokes(mc, rng, t, cons.get(who), comps.get(t), own, look)
            hk = uc.hook_add(UC_HOOK_MEM_WRITE, write)
            uc.ctl_flush_tb()
            var.update(on=True, log=[], edges=set(), last={}, fr=[])
            for x, n, y in [[sp + 4 + 4 * j, 4, y] for j, y in enumerate(a)] + [[sp, 4, machine.SENTINEL]] + poke:
                var['log'].append((x, bytes(uc.mem_read(x, n))))
                uc.mem_write(x, y.to_bytes(n, 'little'))
            uc.reg_write(UC_X86_REG_ECX, t)
            mc.fault, bad = None, None
            try:
                uc.emu_start(fn, machine.SENTINEL, count=50_000_000)
                bad = mc.fault
            except UcError as e:
                bad = str(e)
            if not bad and uc.reg_read(UC_X86_REG_EIP) != machine.SENTINEL:
                bad = 'eip ' + hex(uc.reg_read(UC_X86_REG_EIP))
            var['on'] = False
            uc.hook_del(hk)
            if bad:
                out['faults'][str(bad)[:60]] = out['faults'].get(str(bad)[:60], 0) + 1
            else:
                away = sorted({x + o for x, old in var['log'] for o in range(len(old))
                               if not sp - 0x10000 <= x < sp + 0x40})
                low = ((sp - 4) & ~7) - FRAME_LOW[fn]
                if fn == 0x0077e0d0 and who and a[1] == 1:
                    cons[who] = W.r32(mc, low + 0x24)
                if var['fr']:
                    comps[t] = var['fr'][0]['args'][1]
                rows.append({'fn': f'{fn:08x}', 'ecx': t, 'args': a, 'poke': poke, 'eax': uc.reg_read(UC_X86_REG_EAX),
                             'frame': bytes(uc.mem_read(low, sp - low)).hex(),
                             'slots': bytes(uc.mem_read(sp + 4, 12)).hex(), 'fr': var['fr'],
                             'w': [[x, uc.mem_read(x, 1)[0]] for x in away]})
                for f, p, q in var['edges']:
                    out['edges'].setdefault(f'{f:08x}', set()).add(f'{p:08x}-{q:08x}')
            for x, old in reversed(var['log']):
                uc.mem_write(x, old)
            uc.context_restore(ctx)
        out['bases'][name] = {'step': k, 'rows': rows}
        skip[0] = True
    print(k, 'varied', {f'{a:08x}': len(x) for a, x in want.items()}, 'rows',
          sum(len(b['rows']) for b in out['bases'].values()), 'faults', out['faults'], flush=True)


def main_vary(save, steps):
    stepd = os.path.join(gamevm.OUT, 'w2steps', save)
    outd = os.path.join(gamevm.OUT, 'w2wag', save)
    os.makedirs(outd, exist_ok=True)
    out = {'save': save, 'bases': {}, 'faults': {}, 'edges': {}}
    files = sorted(x for x in os.listdir(stepd) if x.endswith('.cmgs'))
    st = gstate.empty()
    upto = -1
    for k in steps:
        for i in range(upto + 1, k + 1):
            h, pay = gstate.read(os.path.join(stepd, files[i]))
            gstate.apply(st, h, pay)
        upto = k
        vary(st, k, outd, out)
        gc.collect()
        json.dump(dict(out, edges={f: sorted(x) for f, x in out['edges'].items()}), open(os.path.join(outd, 'vary.json'), 'w'))


def main():
    if '--vary' in sys.argv:
        return main_vary(sys.argv[1], [int(a) for a in sys.argv[2].split(',')])
    save, steps = sys.argv[1], [int(a) for a in sys.argv[2].split(',')]
    only = '--survey' in sys.argv
    stepd = os.path.join(gamevm.OUT, 'w2steps', save)
    outd = os.path.join(gamevm.OUT, 'w2wag', save)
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
