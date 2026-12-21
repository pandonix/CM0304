"""W2-VAL: the original's calls of 006861d0 (a person's value for a slot;
ret 0x34) and of the small functions under it, for the checks of
src/game/game-day-val.js (docs/game-day.md, W2-VAL).

The original runs twice from each 006a28a0 (L2) or 006a3450 (L1) pre record of
copy/game-oracle/w2steps/<save>/ listed (one pass over the records) to the
step's end:

  pass 1  block hooks on the functions' own code: for every call, the
          branch edges it takes (block -> next block of the same function)
          and its return address
  choose  every call that takes an edge no chosen call took before (over
          all the steps of the run; the save's earlier runs are not
          looked at), and up to PER_CALLER (006861d0) or PER_SMALL evenly
          spaced calls per return address and step
  pass 2  the chosen calls are recorded in copy/game-oracle/w2val/<save>/:

  v<k>-<i>-pre / -post.cmgs   a call of 006861d0 (i: its number in the
                     step): the change from the step's pre record to the
                     entry (meta: ecx, esp after the call, the stack
                     words, the registers), and from there to its return
                     (meta: eax)
  s<k>-<function>-<i>-pre / -post  a call of a small function (TARGETS)

index.json lists them, the edges and blocks taken and the call counts.
Each run rewrites the save's index.json: record a save's steps in one run.

_CIpow (00a40170) returns what a real PC gives (decision D5; the model of
tools/match-oracle/groups_p3p.py), not Unicorn's double-precision
approximation; `pow` in index.json counts its calls by return address.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2val_cases.py SAVE STEP,STEP,...
    ... SAVE STEP,... --survey      pass 1 only (prints the counts)
    ... SAVE STEP,... --vary        varied arguments, see vary()
"""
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
from unicorn import UC_HOOK_BLOCK, UC_HOOK_CODE, UC_HOOK_MEM_WRITE, UcError  # noqa: E402
from unicorn.x86_const import (UC_X86_REG_EAX, UC_X86_REG_ECX, UC_X86_REG_ESP, UC_X86_REG_EIP,  # noqa: E402
                               UC_X86_REG_FPCW)

SETUPS = {'006a28a0', '006a3450'}
FUNC, FEND = 0x006861d0, 0x0068b469
SIZES = {0x00411dd0: 18, 0x00411e70: 18, 0x004c47a0: 44, 0x0066df40: 62, 0x006a72a0: 149, 0x0071edd0: 235,
         0x007237a0: 436, 0x00723970: 785, 0x007595b0: 376, 0x007c96c0: 52, 0x007c97a0: 2885, 0x007cb100: 93,
         0x007cb1f0: 66, 0x006c7c00: 138, 0x00722960: 482, 0x0076f250: 91, 0x00789f70: 79, 0x006a6b20: 215,
         0x006a6880: 172, 0x008c4fc0: 44, 0x008bd070: 16, 0x00722b50: 448, 0x007cb160: 143}
TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
CIPOW = 0x00a40170
PER_CALLER, PER_SMALL = 2, 1
MAX_SMALL = 300000          # calls of one small function followed per step


def snap(mc):
    return gstate.freeze_files(mc.snapshot())


def start(st, pows=None):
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

    groups_p3p.install(uc)

    # which code calls _CIpow
    def hook_pow(uc_, addr, size, _):
        ra = W.r32(mc, uc_.reg_read(UC_X86_REG_ESP))
        if pows is not None:
            key = f'{ra:08x}'
            pows[key] = pows.get(key, 0) + 1

    uc.hook_add(UC_HOOK_CODE, hook_pow, None, CIPOW, CIPOW)
    return mc, base


def survey(st, pows):
    """pass 1: function -> its calls in order: {'ra', 'edges'}"""
    mc, _ = start(st, pows)
    uc = mc.uc
    calls = {a: [] for a in [FUNC] + list(TARGETS)}

    def hook(uc_, addr, size, fn):
        lst = calls[fn]
        if addr == fn:
            if fn != FUNC and len(lst) >= MAX_SMALL:
                lst.append(None)
                return
            lst.append({'ra': W.r32(mc, uc_.reg_read(UC_X86_REG_ESP)), 'edges': set(), 'last': addr})
            return
        c = lst[-1] if lst else None
        if c is not None:
            c['edges'].add((c['last'], addr))
            c['last'] = addr

    for a in calls:
        uc.hook_add(UC_HOOK_BLOCK, hook, a, a, FEND if a == FUNC else TARGETS[a])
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
        n = PER_CALLER if fn == FUNC else PER_SMALL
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

    for a in [FUNC] + list(TARGETS):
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
            if pc == FUNC:
                name = f"v{k}-{ev['i']}"
                rec = out['calls'][name] = {'step': k, 'ra': f'{ra:08x}'}
            else:
                name = f"s{k}-{pc:08x}-{ev['i']}"
                rec = out['cases'][name] = {'step': k, 'fn': f'{pc:08x}', 'ra': f'{ra:08x}'}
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
            meta = {'kind': 'post', 'case': oc['name'], 'eax': regs['eax']}
            if oc['fn'] in (0x007c97a0, 0x007cb100):       # the double returned in st0
                reg, v = groups_p3p._st(uc, 0)
                assert uc.reg_read(reg)[0] & 0x7ff == 0, oc['name']      # a double exactly
                meta['st0'] = struct.pack('<d', v).hex()
            h, pay = gstate.record(oc['state'], snap(mc), meta)
            gstate.write(os.path.join(outd, f"{oc['name']}-post.cmgs"), h, pay)
            oc['rec']['eax'] = regs['eax']
    assert not stack, [x['name'] for x in stack]


BASES, VARIANTS = 12, 80
POSITIONS = [1, 2, 4, 8, 0x10, 0x20, 0x40, 0x1000]
SIDES = [0, 0x80, 0x100, 0x200, 0x400, 0x800, 0x880, 0x500]


def varied(rng, args, clubs):
    """the arguments of a real call with the slots, flags and role bits
    drawn at random (the club: the call's, the person's own or another
    call's; the manager and the list the call's, or left out)"""
    a = list(args)

    def slot():
        s = rng.choice(POSITIONS) | rng.choice(SIDES)
        return s | rng.choice(POSITIONS) if rng.random() < .2 else s

    def bits(n, p):
        return sum(1 << i for i in range(n) if rng.random() < p)
    a[0] = 0 if rng.random() < .05 else slot()
    # few or many flags; the ones that end the call early are kept rare
    f = bits(32, rng.choice([.1, .25, .5]))
    for bit, p in ((0x4000, .3), (0x2000000, .1), (0x800, .3), (0x400, .15)):
        f = (f & ~bit) | (bit if rng.random() < p else 0)
    f &= ~0x400000              # 006a72a0 (no real call sets it): not ported
    if rng.random() < .03:
        f = 0x800
    a[1] = f
    if clubs and rng.random() < .5:
        a[2] = rng.choice(clubs)
    if rng.random() < .25:
        a[3] = 0
    if rng.random() < .3:
        a[4] = 0
    a[5] = rng.choice([0xffffffff] * 6 + [500, 5000, 20000])
    p = rng.choice([.05, .15, .4])
    a[6], a[7] = bits(32, p), bits(32, p)
    a[10] = bits(16, p)
    a[11] = 0 if rng.random() < .4 else slot()
    a[12] = 1 if rng.random() < .08 else 0
    return a


def vary(st, k, outd, out):
    """Real states, varied arguments: BASES evenly spaced calls of 006861d0
    in the step; at each one's entry (recorded as x<k>-<i>-pre.cmgs) the
    original runs VARIANTS times with other arguments (varied()), what it
    writes undone in between. For each: its eax, its frame with the
    argument slots, the bytes it leaves outside the stack, the edges.
    Those on which the original faults (a null pointer) are counted and
    left out."""
    n = len(survey(st, {})[FUNC])
    want = {j * n // BASES for j in range(min(BASES, n))}
    mc, base = start(st)
    uc = mc.uc
    count, skip, ev, var = [0], [False], {}, {'on': False}

    def entry(uc_, addr, size, _):
        if var['on']:
            return
        if skip[0]:
            skip[0] = False
            return
        i = count[0]
        count[0] += 1
        if i in want:
            ev['i'] = i
            uc_.emu_stop()

    def write(uc_, acc, addr, size, value, _):
        if var['on']:
            var['log'].append((addr, bytes(uc_.mem_read(addr, size))))

    def edge(uc_, addr, size, _):
        if var['on']:
            var['edges'].add((var['last'], addr))
            var['last'] = addr

    uc.hook_add(UC_HOOK_BLOCK, entry, None, FUNC, FUNC)
    uc.hook_add(UC_HOOK_MEM_WRITE, write)
    uc.hook_add(UC_HOOK_BLOCK, edge, None, FUNC, FEND)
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
        name = f"x{k}-{ev['i']}"
        args = [W.r32(mc, sp + 4 + 4 * j) for j in range(13)]
        h, pay = gstate.record(base, snap(mc), {'kind': 'pre', 'case': name, 'step': k, 'ecx': regs['ecx'],
                                                'esp': sp + 4, 'args': args, 'regs': regs})
        gstate.write(os.path.join(outd, f'{name}-pre.cmgs'), h, pay)
        ctx = uc.context_save()
        rng = random.Random(f"{out['save']}/{name}")
        rows, own, seen_clubs = [], 0, out['clubs'].setdefault(str(k), [])
        if args[2] not in seen_clubs:
            seen_clubs.append(args[2])
        for v in range(VARIANTS):
            a = varied(rng, args, [own] * 4 + seen_clubs if own else [])
            # the person put in the list of those already chosen
            poke = [[a[4] + 4 * rng.randrange(4), regs['ecx']]] if a[4] and rng.random() < .3 else []
            var.update(on=True, log=[], edges=set(), last=FUNC)
            for j, x in enumerate(a):
                var['log'].append((sp + 4 + 4 * j, bytes(uc.mem_read(sp + 4 + 4 * j, 4))))
                W.w32(mc, sp + 4 + 4 * j, x)
            var['log'].append((sp, bytes(uc.mem_read(sp, 4))))
            W.w32(mc, sp, machine.SENTINEL)
            for x, y in poke:
                var['log'].append((x, bytes(uc.mem_read(x, 4))))
                W.w32(mc, x, y)
            mc.fault, bad = None, None
            try:
                uc.emu_start(FUNC, machine.SENTINEL, count=50_000_000)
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
                               if not sp - 0x10000 <= x < sp + 0x40})
                # the person's own team (vf 0x90, S + 0x24)
                own = own or W.r32(mc, sp - 0x74 + 0x24)
                rows.append({'args': a, 'poke': poke, 'eax': uc.reg_read(UC_X86_REG_EAX),
                             'frame': bytes(uc.mem_read(sp - 0x74, 0x74)).hex(),
                             'slots': bytes(uc.mem_read(sp + 4, 13 * 4)).hex(),
                             'w': [[x, uc.mem_read(x, 1)[0]] for x in away]})
                out['vedges'] |= {f'{p:08x}-{q:08x}' for p, q in var['edges']}
            for x, old in reversed(var['log']):
                uc.mem_write(x, old)
            uc.context_restore(ctx)
        out['bases'][name] = {'step': k, 'rows': rows}
        skip[0] = True
        pc = FUNC
    print(k, 'varied', len(want), 'of', n, 'rows', sum(len(b['rows']) for b in out['bases'].values()), 'faults', out['faults'], flush=True)


def main_vary(save, steps):
    stepd = os.path.join(gamevm.OUT, 'w2steps', save)
    outd = os.path.join(gamevm.OUT, 'w2val', save)
    os.makedirs(outd, exist_ok=True)
    out = {'save': save, 'bases': {}, 'faults': {}, 'clubs': {}, 'vedges': set()}
    files = sorted(x for x in os.listdir(stepd) if x.endswith('.cmgs'))
    st = gstate.empty()
    upto = -1
    for k in steps:
        for i in range(upto + 1, k + 1):
            h, pay = gstate.read(os.path.join(stepd, files[i]))
            gstate.apply(st, h, pay)
        upto = k
        vary(st, k, outd, out)
        json.dump(dict(out, vedges=sorted(out['vedges'])), open(os.path.join(outd, 'vary.json'), 'w'))


def main():
    save, steps = sys.argv[1], [int(a) for a in sys.argv[2].split(',')]
    if '--vary' in sys.argv:
        return main_vary(save, steps)
    only_survey = '--survey' in sys.argv
    stepd = os.path.join(gamevm.OUT, 'w2steps', save)
    outd = os.path.join(gamevm.OUT, 'w2val', save)
    os.makedirs(outd, exist_ok=True)
    out = {'calls': {}, 'cases': {}, 'edges': {}, 'counts': {}, 'callers': {}, 'pow': {}}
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
        calls = survey(st, out['pow'])
        want = choose(calls, seen)
        out['counts'][k] = {f'{a:08x}': len(v) for a, v in calls.items() if v}
        for c in calls[FUNC]:
            r = f"{c['ra']:08x}"
            out['callers'][r] = out['callers'].get(r, 0) + 1
        del calls
        if not only_survey:
            record(st, k, want, outd, out)
        out['edges'] = {f'{fn:08x}': sorted(f'{a:08x}-{b:08x}' for a, b in s) for fn, s in seen.items()}
        print(k, 'done', {f'{a:08x}': len(v) for a, v in want.items() if v}, out['counts'][k].get(f'{FUNC:08x}'), flush=True)
        json.dump(out, open(os.path.join(outd, 'survey.json' if only_survey else 'index.json'), 'w'), indent=1)
    print(out['pow'], out['callers'])


if __name__ == '__main__':
    main()
    print('peak', resource.getrusage(resource.RUSAGE_SELF).ru_maxrss >> 20, 'MB')
