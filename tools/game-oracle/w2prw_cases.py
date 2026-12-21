"""W2-PRW: the original's calls of 0067e930 (a player's value for a club; ret
0x10) and 00765ce0 (the weekly wage; ret 0x1c) and of the small functions
under them, for the checks of src/game/game-day-prw.js (docs/game-day.md,
W2-PRW).

The original runs twice from each pre record of copy/game-oracle/w2steps/
<save>/ listed (005ddfb0 L2, 005df060, 006a28a0 L2 or 006a3450 L1) to the
step's end:

  pass 1  block hooks on the functions' own code: for every call, the
          branch edges it takes (block -> next block of the same function)
          and its return address
  choose  every call that takes an edge no chosen call took before (over
          all the steps of the run), and up to PER_CALLER (the two
          functions) or PER_SMALL evenly spaced calls per return address
          and step
  pass 2  the chosen calls are recorded in copy/game-oracle/w2prw/<save>/:

  v<k>-<function>-<i>-pre / -post.cmgs   a call of 0067e930 or 00765ce0
                     (i: its number in the step): the change from the
                     step's pre record to the entry (meta: ecx, esp after
                     the call, the stack words, the registers), and from
                     there to its return (meta: eax)
  s<k>-<function>-<i>-pre / -post  a call of a small function (TARGETS);
                     meta st0: the double it returns
  f<k>-<n>-pre / -post  the calls of the functions not ported (FRONTIER)
                     inside a recorded call; every recorded call lists its
                     own, in order

index.json lists them, the edges and blocks taken and the call counts.
Each run rewrites the save's index.json: record a save's steps in one run.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2prw_cases.py SAVE STEP,STEP,...
    ... SAVE STEP,... --survey      pass 1 only (prints the counts)
    ... SAVE STEP,... --vary        varied arguments, see vary()
"""
import gc
import json
import os
import resource
import random
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamevm  # noqa: E402
import gstate  # noqa: E402
import machine  # noqa: E402
import w2ma_cases as W  # noqa: E402
import groups_p3p  # noqa: E402  (tools/match-oracle)
from unicorn import UC_HOOK_BLOCK, UC_HOOK_MEM_WRITE, UcError  # noqa: E402
from unicorn.x86_const import (UC_X86_REG_EAX, UC_X86_REG_ECX, UC_X86_REG_ESP, UC_X86_REG_EIP,  # noqa: E402
                               UC_X86_REG_FPCW)

SETUPS = {'005ddfb0', '006a28a0', '006a3450', '005df060'}
FUNCS = {0x0067e930: 0x0067ff40, 0x00765ce0: 0x00767502}        # to the last instruction
NARGS = {0x0067e930: 4, 0x00765ce0: 7}
FRONTIER = {0x00776b30, 0x00777320}
SIZES = {0x0067e030: 365, 0x00756600: 262, 0x0076a020: 52, 0x0067a820: 24, 0x0067a7e0: 57, 0x00728920: 272,
         0x00401270: 25, 0x0078ea40: 95, 0x0076a6f0: 221}
ST0 = {0x0067a820, 0x0067a7e0}                                  # they return a double
TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
RANGES = {**TARGETS, **FUNCS}
PER_CALLER, PER_SMALL = 2, 1
MAX_SMALL = 50000           # calls of one small function followed per step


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

    groups_p3p.install(uc)              # _CIpow as on a real PC (D5)
    return mc, base


def survey(st):
    """pass 1: function -> its calls in order: {'ra', 'edges'}"""
    mc, _ = start(st)
    uc = mc.uc
    calls = {a: [] for a in list(RANGES)}

    def hook(uc_, addr, size, fn):
        lst = calls[fn]
        if addr == fn:
            if fn not in FUNCS and len(lst) >= MAX_SMALL:
                lst.append(None)
                return
            lst.append({'ra': W.r32(mc, uc_.reg_read(UC_X86_REG_ESP)), 'edges': set(), 'last': addr})
            return
        c = lst[-1] if lst else None
        if c is not None:
            c['edges'].add((c['last'], addr))
            c['last'] = addr

    for a in calls:
        uc.hook_add(UC_HOOK_BLOCK, hook, a, a, RANGES[a])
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
        n = PER_CALLER if fn in FUNCS else PER_SMALL
        for ix in groups.values():
            for j in range(min(n, len(ix))):
                pick.add(ix[j * len(ix) // min(n, len(ix))])
        if lst and lst[0] is not None and not lst[0]['edges'] and fn not in out_first:
            out_first.add(fn)           # a function of one block
            cover.add(0)
        want[fn] = {i: i in cover for i in pick | cover}
    return want


out_first = set()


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

    for a in list(RANGES) + sorted(FRONTIER):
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
                name = f"{'v' if pc in FUNCS else 's'}{k}-{pc:08x}-{ev['i']}"
                rec = {'step': k, 'fn': f'{pc:08x}', 'ra': f'{ra:08x}', 'frontier': []}
                out['calls' if pc in FUNCS else 'cases'][name] = rec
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
            meta = {'kind': 'post', 'case': oc['name'], 'eax': regs['eax']}
            if oc['fn'] in ST0:                    # the double returned in st0
                reg, v = groups_p3p._st(uc, 0)
                assert uc.reg_read(reg)[0] & 0x7ff == 0, oc['name']      # a double exactly
                meta['st0'] = struct.pack('<d', v).hex()
            h, pay = gstate.record(oc['state'], snap(mc), meta)
            gstate.write(os.path.join(outd, f"{oc['name']}-post.cmgs"), h, pay)
            oc['rec']['eax'] = regs['eax']
    assert not stack, [x['name'] for x in stack]


BASES, VARIANTS = 3, 450


def scan(base, vt, ok):
    """the objects of the heap whose first dword is vt (ok(address) true)"""
    lo, buf = base.get('bases', gstate.BASES)['heap'], base['mem']['heap']
    pat, out, i = struct.pack('<I', vt), [], buf.find(struct.pack('<I', vt))
    while i >= 0:
        if i % 4 == 0 and ok(lo + i):
            out.append(lo + i)
        i = buf.find(pat, i + 1)
    return out


def varied(rng, fn, ecx, args, pools, last):
    """the arguments of a real call with another person and club of the save
    and the flags, kinds and prices drawn at random, and some bytes of the
    club or of the person's contract changed: (ecx, args, poke). last: the
    club and contract the variant before found for the person it used."""
    a = list(args)
    people, clubs = pools['people'], pools['clubs']
    who = rng.choice(people) if rng.random() < .85 else None
    club = args[0 if fn == 0x0067e930 else 1]
    r = rng.random()
    if r < .85:
        club = rng.choice(clubs[rng.choice(sorted(clubs))])     # a nation first
    elif r < .9:
        club = 0
    poke = []

    def put(at, n, v):
        poke.extend([at + i, v >> 8 * i & 255] for i in range(n))
    if fn == 0x0067e930:
        if club and rng.random() < .2:
            put(club + 0x134, 1, rng.choice([0xff, 0xfe]))      # what 00754400 answers
        a[0] = club
        a[1] = 1 if rng.random() < .3 else 0
        if rng.random() < .4:
            a[2] = rng.choice([0, 0xfffffff6, 20, 60, 100, 140, 165, 180, 200, 0x2710])
        return (who or ecx), a, poke
    a[2] = rng.choice([0xffffffff, 0xffffffff, 0, 100, 500, 1500, 4000, 9000, 20000, 60000, 200000])
    a[3] = rng.choice([0xff, 0xff, 1, 2, 3, 4, 5, 6, 7])
    if rng.random() < .3:
        a[4] = rng.choice([0, 1, 2, 3, 5, 9, 0xb, 0x15])
    a[5] = rng.choice([0, 0, 0, 1, 2, 3, 4])
    a[6] = rng.randrange(4)
    if last and rng.random() < .6:
        # the same person again, half of the time at his own club, with
        # another contract
        who, own, con = last
        if own and rng.random() < .5:
            club = own
        if rng.random() < .7:
            put(con + 0x28, 1, 0x10 if rng.random() < .6 else 0)
            put(con + 0x25, 1, rng.choice([1, 3, 4, 5, 7, 7]))
            put(con + 0x35, 1, rng.choice([3, 4, 5, 6, 7]))
            put(con + 0x24, 1, rng.choice([1, 10, 20, 40]))
            put(con + 0x10, 4, rng.choice([50, 200, 1000, 5000, 60000]))
            if rng.random() < .2:
                put(con + 0x22, 2, 0x76c)
    elif pools['staff'] and rng.random() < .15:
        who = rng.choice(pools['staff'])
        a[4] = rng.choice([0, 1, 2, 3, 4, 6, 8, 0xc])
    a[0] = who or args[0]
    a[1] = club
    return ecx, a, poke


def vary(st, k, outd, out):
    """Real states, varied arguments: BASES evenly spaced calls of each
    function in the step; at each one's entry (recorded as x<k>-<function>-
    <i>-pre.cmgs) the original runs VARIANTS times with other arguments
    (varied()), what it writes undone in between. For each: its eax, its
    frame with the argument slots, the bytes it leaves outside the stack,
    the edges, and for each FRONTIER call its registers, arguments and
    writes. Those on which the original faults are counted and left out."""
    n = {f: len(c) for f, c in survey(st).items() if f in FUNCS}
    gc.collect()
    want = {f: {j * n[f] // BASES for j in range(min(BASES, n[f]))} for f in FUNCS}
    mc, base = start(st)
    uc = mc.uc
    count, skip, ev, var = dict.fromkeys(FUNCS, 0), [False], {}, {'on': False}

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
        if var['on']:
            var['log'].append((addr, bytes(uc_.mem_read(addr, size))))

    def edge(uc_, addr, size, _):
        if not var['on']:
            return
        fr = var['fr']
        if fr and not fr['done'] and uc_.reg_read(UC_X86_REG_ESP) > fr['sp']:
            # back from a FRONTIER call: what it wrote above its own frame
            fr['done'] = True
            fr['eax'] = uc_.reg_read(UC_X86_REG_EAX)
            at = {x + o for x, old in var['log'][fr['from']:] for o in range(len(old))}
            fr['w'] = [[x, uc_.mem_read(x, 1)[0]] for x in sorted(at) if not fr['sp'] - 0x10000 <= x < fr['sp'] + 4]
            var['calls'].append(fr)
            var['fr'] = None
        var['edges'].add((var['last'], addr))
        var['last'] = addr

    def frontier(uc_, addr, size, _):
        if var['on'] and not var['fr']:
            sp = uc_.reg_read(UC_X86_REG_ESP)
            var['fr'] = {'fn': f'{addr:08x}', 'sp': sp, 'ecx': uc_.reg_read(UC_X86_REG_ECX), 'from': len(var['log']),
                         'args': [W.r32(mc, sp + 4 + 4 * j) for j in range(5)], 'done': False}

    for f, e in FUNCS.items():
        uc.hook_add(UC_HOOK_BLOCK, entry, None, f, f)
        uc.hook_add(UC_HOOK_BLOCK, edge, None, f, e)
    for f in FRONTIER:
        uc.hook_add(UC_HOOK_BLOCK, frontier, None, f, f)
    uc.hook_add(UC_HOOK_MEM_WRITE, write)
    pools = None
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
        fn, na = pc, NARGS[pc]
        sp = uc.reg_read(UC_X86_REG_ESP)
        regs = {nm: uc.reg_read(r) for nm, r in W.REGS}
        name = f"x{k}-{fn:08x}-{ev['i']}"
        args = [W.r32(mc, sp + 4 + 4 * j) for j in range(na)]
        h, pay = gstate.record(base, snap(mc), {'kind': 'pre', 'case': name, 'step': k, 'ecx': regs['ecx'],
                                                'esp': sp + 4, 'args': args, 'regs': regs})
        gstate.write(os.path.join(outd, f'{name}-pre.cmgs'), h, pay)
        club = args[0 if fn == 0x0067e930 else 1]
        who = regs['ecx'] if fn == 0x0067e930 else args[0]
        if pools is None:
            pools = {'clubs': {}}
        if not pools['clubs'] and club:
            for c in scan(base, W.r32(mc, club), lambda x: W.r32(mc, x + 0x9c) and mc.uc.mem_read(x + 0x60, 1)[0] in range(1, 100)):
                pools['clubs'].setdefault(W.r32(mc, c + 0x9c), []).append(c)
        if fn not in pools:
            pools[fn] = scan(base, W.r32(mc, who), lambda x: True)
            print('  objects like', hex(who), len(pools[fn]), 'nations with clubs', len(pools['clubs']), flush=True)
        pools['people'] = pools[fn]
        if 'staff' not in pools:
            # persons like the clubs' managers (+0xb4)
            vts = set()
            for lst in pools['clubs'].values():
                for c in lst[:3]:
                    x = W.r32(mc, c + 0xb4)
                    if x:
                        vts.add(W.r32(mc, x + 4 + W.r32(mc, W.r32(mc, x + 4) + 4)))
            pools['staff'] = [x for vt in sorted(vts) for x in scan(base, vt, lambda x: True)]
            print('  staff', len(pools['staff']), 'of', len(vts), 'classes', flush=True)
        last = None
        ctx = uc.context_save()
        rng = random.Random(f"{out['save']}/{name}")
        rows = []
        frame = FRAMES[fn](sp)
        for v in range(VARIANTS):
            c, a, poke = varied(rng, fn, regs['ecx'], args, pools, last)
            var.update(on=True, log=[], edges=set(), last=fn, fr=None, calls=[])
            var['log'].append((sp, bytes(uc.mem_read(sp, 4 + 4 * na))))
            for j, x in enumerate(a):
                W.w32(mc, sp + 4 + 4 * j, x)
            for x, y in poke:
                var['log'].append((x, bytes(uc.mem_read(x, 1))))
                uc.mem_write(x, bytes([y]))
            W.w32(mc, sp, machine.SENTINEL)
            uc.reg_write(UC_X86_REG_ECX, c)
            mc.fault, bad = None, None
            try:
                uc.emu_start(fn, machine.SENTINEL, count=50_000_000)
                bad = mc.fault
            except UcError as e:
                bad = str(e)
            if not bad and uc.reg_read(UC_X86_REG_EIP) != machine.SENTINEL:
                bad = 'eip ' + hex(uc.reg_read(UC_X86_REG_EIP))
            var['on'] = False
            if bad:
                out['faults'][str(bad)[:60]] = out['faults'].get(str(bad)[:60], 0) + 1
            else:
                away = sorted({x + o for x, old in var['log'] for o in range(len(old))
                               if not sp - 0x10000 <= x < sp + 4 + 4 * na})
                rows.append({'ecx': c, 'args': a, 'poke': poke, 'eax': uc.reg_read(UC_X86_REG_EAX),
                             'frame': bytes(uc.mem_read(frame, sp - frame)).hex(),
                             'slots': bytes(uc.mem_read(sp + 4, na * 4)).hex(),
                             'fr': [{x: f[x] for x in ('fn', 'sp', 'ecx', 'args', 'eax', 'w')} for f in var['calls']],
                             'w': [[x, uc.mem_read(x, 1)[0]] for x in away]})
                if fn == 0x00765ce0:
                    x = [W.r32(mc, frame + o) for o in (0x24, 0x1c)]
                    last = (a[0], x[1], x[0]) if a[0] and a[1] and x[0] else None
                new = {f'{p:08x}-{q:08x}' for p, q in var['edges']} - out['vedges']
                if new:
                    rows[-1]['cover'] = True
                    out['vedges'] |= new
            for x, old in reversed(var['log']):
                uc.mem_write(x, old)
            uc.context_restore(ctx)
        out['bases'][name] = {'step': k, 'fn': f'{fn:08x}', 'rows': rows}
        skip[0] = True
    print(k, 'varied', want, 'rows', sum(len(b['rows']) for b in out['bases'].values()), 'faults', out['faults'], flush=True)


# the lowest address of each function's frame, from its entry esp
FRAMES = {0x0067e930: lambda sp: ((sp - 4) & ~7) - 0x58, 0x00765ce0: lambda sp: sp - 0x50}


def main_vary(save, steps):
    stepd = os.path.join(gamevm.OUT, 'w2steps', save)
    outd = os.path.join(gamevm.OUT, 'w2prw', save)
    os.makedirs(outd, exist_ok=True)
    out = {'save': save, 'bases': {}, 'faults': {}, 'vedges': set()}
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
        json.dump(dict(out, vedges=sorted(out['vedges'])), open(os.path.join(outd, 'vary.json'), 'w'))


def main():
    save, steps = sys.argv[1], [int(a) for a in sys.argv[2].split(',')]
    if '--vary' in sys.argv:
        return main_vary(save, steps)
    only_survey = '--survey' in sys.argv
    stepd = os.path.join(gamevm.OUT, 'w2steps', save)
    outd = os.path.join(gamevm.OUT, 'w2prw', save)
    os.makedirs(outd, exist_ok=True)
    out = {'calls': {}, 'cases': {}, 'edges': {}, 'counts': {}, 'callers': {}}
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
        want = choose(calls, seen)
        out['counts'][k] = {f'{a:08x}': len(v) for a, v in calls.items() if v}
        for f in FUNCS:
            for c in calls[f]:
                r = f"{f:08x}<{c['ra']:08x}"
                out['callers'][r] = out['callers'].get(r, 0) + 1
        del calls
        gc.collect()                  # the machines sit in cycles with their hooks
        if not only_survey:
            record(st, k, want, outd, out)
            gc.collect()
        out['edges'] = {f'{fn:08x}': sorted(f'{a:08x}-{b:08x}' for a, b in s) for fn, s in seen.items()}
        print(k, 'done', {f'{a:08x}': len(v) for a, v in want.items() if v}, out['counts'][k], flush=True)
        json.dump(out, open(os.path.join(outd, 'survey.json' if only_survey else 'index.json'), 'w'), indent=1)
    print(out['callers'])


if __name__ == '__main__':
    main()
    print('peak', resource.getrusage(resource.RUSAGE_SELF).ru_maxrss >> 20, 'MB')
