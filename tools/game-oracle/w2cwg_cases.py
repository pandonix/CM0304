"""W2-CWG: the original's calls of 00777320 (the club finance object's wage
scale for a player; ret 0x14) and 00776b30 (for one of the staff), for the
checks of src/game/game-day-cwg.js (docs/game-day.md, W2-CWG).

The real calls are recorded as in w2prw_cases.py (whose survey, choice and
recording are used here): from each pre record listed of copy/game-oracle/
w2steps/<save>/ the step runs twice; the calls that take a new branch edge
and a few per caller are kept in copy/game-oracle/w2cwg/<save>/ as
v<k>-<function>-<i>-pre / -post.cmgs, listed in index.json with the edges,
the call counts and the callers. The recordings of w2wag and w2prw hold more
calls of 00777320 (their f<k>-<n>); the test runs those too.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2cwg_cases.py SAVE STEP,STEP,...
    ... SAVE STEP,... --survey      pass 1 only: counts, callers, edges (survey.json)
    ... SAVE STEP,... --vary        varied arguments on real states, see vary() (vary.json)
    ... SAVE STEP,... --staff       00765ce0 for persons without a player
                                    object, down to 00776b30, see staff() (staff.json)
"""
import gc
import json
import os
import random
import resource
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamevm  # noqa: E402
import gstate  # noqa: E402
import machine  # noqa: E402
import w2ma_cases as W  # noqa: E402
import w2prw_cases as Q  # noqa: E402
from unicorn import UC_HOOK_BLOCK, UC_HOOK_MEM_WRITE, UcError  # noqa: E402
from unicorn.x86_const import UC_X86_REG_EAX, UC_X86_REG_ECX, UC_X86_REG_ESP, UC_X86_REG_EIP  # noqa: E402

FUNCS = {0x00777320: 0x0077914e, 0x00776b30: 0x0077730f}        # to the last instruction
WAGE = 0x00765ce0
NATION = 0x00c12d74                                             # the nations' vtable
# the kinds of nation the two functions know, and one they do not
KINDS = (0x74, 0x2fd, 0x308, 0x31c, 0x186, 0x304, 0x31f, 0x17b, 0x319, 0x301, 0x303, 0x310, 0x31d, 0x317, 0x321, 0x6f,
         0x315, 0x86, 0x311, 0x59b, 0x70, 0x322, 0x313, 0x307, 0x316, 0x305, 0x320, 0x23f, 0x2fc, 0x312, 0x2d, 0x87,
         0x81, 0x2f5, 0x7d, 0x300, 0x314, 0x2f9, 0x673, 0x671, 0x6e, 0x99)
BASES, VARIANTS, STAFF_VARIANTS = 2, 2520, 300


def writes_off(mc, log):
    for x, old in reversed(log):
        mc.uc.mem_write(x, old)


def callf(mc, fn, ecx, *args):
    """eax of a function of the original called here; what it writes and the
    registers are put back"""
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
    writes_off(mc, log)
    uc.context_restore(ctx)
    uc.ctl_flush_tb()
    return r


def vcall(mc, obj, slot, *args):
    return callf(mc, W.r32(mc, W.r32(mc, obj) + slot), obj, *args)


def entries(st, fn, want_n, each):
    """each(mc, base, pc, sp, regs, i) at want_n evenly spaced entries of fn in the step"""
    n = 0
    mc, _ = Q.start(st)

    def see(uc_, addr, size, _):
        nonlocal n
        n += 1
    mc.uc.hook_add(UC_HOOK_BLOCK, see, None, fn, fn)
    mc.uc.emu_start(int(st['meta']['callee'], 16), machine.SENTINEL, count=4_000_000_000)
    assert mc.uc.reg_read(UC_X86_REG_EIP) == machine.SENTINEL
    del mc
    gc.collect()
    want = {j * n // want_n for j in range(min(want_n, n))}
    if not want:
        return n
    mc, base = Q.start(st)
    uc = mc.uc
    t = {'i': 0, 'skip': False, 'busy': False, 'at': None}

    def entry(uc_, addr, size, _):
        if t['busy']:
            return
        if t['skip']:
            t['skip'] = False
            return
        i = t['i']
        t['i'] += 1
        if i in want:
            t['at'] = i
            uc_.emu_stop()
    uc.hook_add(UC_HOOK_BLOCK, entry, None, fn, fn)
    pc = int(st['meta']['callee'], 16)
    for _ in want:                               # after the last one the step need not end
        t['at'] = None
        uc.emu_start(pc, machine.SENTINEL, count=4_000_000_000)
        pc = uc.reg_read(UC_X86_REG_EIP)
        assert pc == fn and t['at'] is not None
        t['busy'] = True
        each(mc, base, uc.reg_read(UC_X86_REG_ESP), {nm: uc.reg_read(r) for nm, r in W.REGS}, t['at'])
        t['busy'], t['skip'] = False, True
    return n


class Rows:
    """runs of the original from one entry with other arguments and fields,
    what each writes put back after it"""

    def __init__(self, mc, sp, na, edges, ranges):
        self.mc, self.sp, self.na, self.ctx = mc, sp, na, mc.uc.context_save()
        self.log, self.on, self.took, self.last, self.edges = [], False, set(), {}, edges
        self.hs = [mc.uc.hook_add(UC_HOOK_MEM_WRITE, self.write)]
        for a, e in ranges.items():
            self.hs.append(mc.uc.hook_add(UC_HOOK_BLOCK, self.edge, a, a, e))
        mc.uc.ctl_flush_tb()

    def write(self, uc_, acc, addr, size, value, _):
        if self.on:
            self.log.append((addr, bytes(uc_.mem_read(addr, size))))

    def edge(self, uc_, addr, size, fn):
        if self.on:
            self.took.add((fn, self.last.get(fn, fn), addr))
            self.last[fn] = addr

    def close(self):
        for x in self.hs:
            self.mc.uc.hook_del(x)
        self.mc.uc.ctl_flush_tb()

    def run(self, fn, ecx, args, poke, low, faults):
        """a row, or None when the original faults (counted)"""
        mc, uc, sp, na = self.mc, self.mc.uc, self.sp, self.na
        self.log, self.took, self.last = [(sp - 0x100, bytes(uc.mem_read(sp - 0x100, 0x104 + 4 * na)))], set(), {}
        for j, x in enumerate(args):
            W.w32(mc, sp + 4 + 4 * j, x)
        for a, x in poke:
            self.log.append((a, bytes(uc.mem_read(a, 1))))
            uc.mem_write(a, bytes([x]))
        W.w32(mc, sp, machine.SENTINEL)
        uc.reg_write(UC_X86_REG_ECX, ecx)
        mc.fault, bad, self.on = None, None, True
        try:
            uc.emu_start(fn, machine.SENTINEL, count=50_000_000)
            bad = mc.fault
        except UcError as e:
            bad = str(e)
        self.on = False
        if not bad and uc.reg_read(UC_X86_REG_EIP) != machine.SENTINEL:
            bad = 'eip ' + hex(uc.reg_read(UC_X86_REG_EIP))
        row = None
        if bad:
            faults[str(bad)[:60]] = faults.get(str(bad)[:60], 0) + 1
        else:
            away = sorted({x + o for x, old in self.log for o in range(len(old)) if not sp - 0x10000 <= x + o < sp + 4 + 4 * na})
            row = {'fn': f'{fn:08x}', 'ecx': ecx, 'args': args, 'poke': poke, 'eax': uc.reg_read(UC_X86_REG_EAX),
                   'frame': bytes(uc.mem_read(low, sp - low)).hex(), 'slots': bytes(uc.mem_read(sp + 4, na * 4)).hex(),
                   'w': [[x, uc.mem_read(x, 1)[0]] for x in away]}
            new = {f'{f:08x}:{p:08x}-{q:08x}' for f, p, q in self.took} - self.edges
            if new:
                row['cover'] = True
                self.edges |= new
        writes_off(mc, self.log)
        uc.context_restore(self.ctx)
        return row


LOW = {0x00777320: lambda sp: ((sp - 4) & ~7) - 0x20, 0x00776b30: lambda sp: sp - 0x18, WAGE: lambda sp: sp - 0x50}


def note(mc, base, name, k, sp, regs, na, outd):
    h, pay = gstate.record(base, Q.snap(mc), {'kind': 'pre', 'case': name, 'step': k, 'ecx': regs['ecx'], 'esp': sp + 4,
                                              'args': [W.r32(mc, sp + 4 + 4 * j) for j in range(na)], 'regs': regs})
    gstate.write(os.path.join(outd, f'{name}-pre.cmgs'), h, pay)


def le(a, n, v):
    return [[a + i, v >> 8 * i & 255] for i in range(n)]


def vary(st, k, outd, out):
    """At BASES real entries of 00777320 in the step (x<k>-<i>-pre.cmgs) both
    functions run VARIANTS / 2 times each (their arguments are the same),
    each kind of nation in turn: the nation of the save of that kind, or the
    call's own with its +4 changed; another wage, level, club's finances and
    last argument; and the fields they read set to other values: the
    nation's +0xa7, the club's +0xa8 and +0x134, the finances' +0x6c and
    +0x74, the competition's +0x60."""
    def each(mc, base, sp, regs, i):
        name = f'x{k}-{i}'
        note(mc, base, name, k, sp, regs, 5, outd)
        a0 = [W.r32(mc, sp + 4 + 4 * j) for j in range(5)]
        ids = {W.r32(mc, x + 4): x for x in Q.scan(base, NATION, lambda x: True)}
        club0 = W.r32(mc, regs['ecx'] + 8)
        clubs = Q.scan(base, W.r32(mc, club0), lambda x: W.r32(mc, x + 0x9c) in ids.values() and W.r32(mc, x + 0xd0))
        fins = [f for f in (W.r32(mc, c + 0xd0) for c in clubs) if W.r32(mc, f + 8)]
        vts = {}
        for f in fins:
            vts.setdefault(W.r32(mc, f), []).append(f)
        print('  nations', len(ids), 'kinds not in the save', [hex(x) for x in KINDS if x not in ids], 'finances',
              {hex(v): len(x) for v, x in vts.items()}, flush=True)
        rng = random.Random(f"{out['save']}/{name}")
        rows, R = [], Rows(mc, sp, 5, out['edges'], FUNCS)
        for n in range(VARIANTS):
            fn = 0x00777320 if n & 1 else 0x00776b30
            kind = KINDS[(n >> 1) % len(KINDS)]
            nat, poke = ids.get(kind), []
            if nat is None:
                nat = a0[2]
                poke += le(nat + 4, 4, kind)
            t = regs['ecx'] if rng.random() < .3 else rng.choice(vts[rng.choice(sorted(vts))])
            club = W.r32(mc, t + 8)
            comp = a0[1] if rng.random() < .75 else 0
            wage = int(10 ** rng.uniform(1.3, 5.3))
            if rng.random() < .15:               # a limit exactly, or next to it
                wage = rng.choice((100, 150, 200, 250, 500, 600, 1000, 1200, 2500, 2600, 3000, 3200, 4250, 5000, 5600,
                                   12500, 15000, 20000)) + rng.choice((-1, 0, 0, 1))
            elif rng.random() < .3:              # products that are whole numbers but for the last bit
                wage = 100 * rng.randrange(1, 400)
            level = rng.choice((rng.randrange(0, 10001), rng.randrange(0, 2500), rng.randrange(4000, 10001)))
            if rng.random() < .02:
                level = rng.choice((0xfff0, 0xf000, 0x7fff))
            last = rng.getrandbits(32) & ~0xff | rng.choice((0, 1, 1, 1, 2, 3))
            if rng.random() < .8:
                poke += le(nat + 0xa7, 1, rng.choice((0, 1, 2, 4, 6, 8, 10, 13, 16, 19, 20, 0xff)))
            poke += le(club + 0xa8, 4, rng.choice((0, 9000, 10000, 10001, 0x445c, 0x445d, 20000, 0x61a8, 0x61a9, 0x7ef4, 0x7ef5, 34000,
                                                    35000, 35001, 60000)))
            poke += le(club + 0x134, 1, rng.choice((0xfe, 0xff, 0, 1, 2, 2, 2, 3)))
            if rng.random() < .6:
                paid = rng.randrange(0, 200000)
                poke += le(t + 0x74, 4, paid)
                poke += le(t + 0x6c, 4, paid + rng.choice((0, 1000000, 1000001, 3000000)))
            if comp:
                poke += le(comp + 0x60, 2, rng.choice((0, 1, 2, 3, 4, 5, 7, 9, 10, 30)))
            poke += le(a0[0], 4, wage)
            args = [a0[0], comp, nat if rng.random() < .995 else 0, rng.getrandbits(16) << 16 | level, last]
            row = R.run(fn, t, args, poke, LOW[fn](sp), out['faults'])
            if row:
                rows.append(row)
        R.close()
        out['bases'][name] = {'step': k, 'rows': rows}
    n = entries(st, 0x00777320, BASES, each)
    print(k, 'calls', n, 'rows', sum(len(b['rows']) for b in out['bases'].values()), 'edges', len(out['edges']),
          'faults', out['faults'], flush=True)


def staff(st, k, outd, out):
    """At BASES real entries of 00765ce0 in the step (z<k>-<i>-pre.cmgs) it
    runs STAFF_VARIANTS times for persons like the clubs' managers, mostly at
    their own club, with the job byte 0 (00766bbf: only then does it go on to
    00776b30), other levels, wages asked and flags."""
    def each(mc, base, sp, regs, i):
        name = f'z{k}-{i}'
        note(mc, base, name, k, sp, regs, 7, outd)
        a0 = [W.r32(mc, sp + 4 + 4 * j) for j in range(7)]
        clubs = Q.scan(base, W.r32(mc, a0[1]), lambda x: W.r32(mc, x + 0x9c) and W.r32(mc, x + 0xd0)
                       and mc.uc.mem_read(x + 0x60, 1)[0] in range(1, 100))
        rng = random.Random(f"{out['save']}/{name}")
        rng.shuffle(clubs)
        men, jobs = [], {}
        for c in clubs[:400]:
            x = W.r32(mc, c + 0xb4)
            if not x:
                continue
            p = x + 4 + W.r32(mc, W.r32(mc, x + 4) + 4)      # the person of the club's manager
            j = vcall(mc, p, 0x9c) & 0xff
            jobs[j] = jobs.get(j, 0) + 1
            men.append((p, c, callf(mc, 0x00722050, p) == 0))
        print('  clubs', len(clubs), 'men', len(men), 'without a player object', sum(m[2] for m in men), 'jobs', jobs, flush=True)
        men = [m for m in men if m[2]]
        rows, R = [], Rows(mc, sp, 7, out['edges'], {**FUNCS, WAGE: 0x00767502})
        for n in range(STAFF_VARIANTS):
            p, club, _ = rng.choice(men)
            poke = le(p - W.r32(mc, p - 4) + 0xcc - 0x78, 1, 0)      # his job (vf 0x9c: 0076d9e0, 00726720)
            if rng.random() < .15:
                club = rng.choice(clubs)
            nat = W.r32(mc, club + 0x9c)
            if rng.random() < .5:
                poke += le(nat + 4, 4, rng.choice(KINDS))
            if rng.random() < .5:
                poke += le(nat + 0xa7, 1, rng.choice((0, 1, 2, 4, 6, 10, 19)))
            if rng.random() < .5:
                poke += le(club + 0xa3, 1, rng.choice((1, 1, 2, 3)))
            args = [p, club, rng.choice((0xffffffff, 0xffffffff, 100, 1500, 9000)), rng.choice((0xff, 1, 3, 5)), 0,
                    rng.choice((0, 1, 2, 3)), rng.randrange(4)]
            row = R.run(WAGE, regs['ecx'], args, poke, LOW[WAGE](sp), out['faults'])
            if row:
                row['staff'] = any(f == 0x00776b30 for f, _, _ in R.took)
                rows.append(row)
        R.close()
        out['bases'][name] = {'step': k, 'rows': rows}
    entries(st, WAGE, BASES, each)
    print(k, 'rows', sum(len(b['rows']) for b in out['bases'].values()), 'with 00776b30',
          sum(r['staff'] for b in out['bases'].values() for r in b['rows']), 'faults', out['faults'], flush=True)


def main():
    save, steps = sys.argv[1], [int(a) for a in sys.argv[2].split(',')]
    mode = next((m for m in ('vary', 'staff', 'survey') if '--' + m in sys.argv), 'index')
    Q.FUNCS, Q.SIZES, Q.TARGETS, Q.RANGES, Q.FRONTIER, Q.ST0 = FUNCS, {}, {}, dict(FUNCS), set(), set()
    stepd = os.path.join(gamevm.OUT, 'w2steps', save)
    outd = os.path.join(gamevm.OUT, 'w2cwg', save)
    os.makedirs(outd, exist_ok=True)
    if mode in ('vary', 'staff'):
        out = {'save': save, 'bases': {}, 'faults': {}, 'edges': set()}
    else:
        out = {'calls': {}, 'cases': {}, 'edges': {}, 'counts': {}, 'callers': {}, 'new': {}}
    seen = {}
    files = sorted(x for x in os.listdir(stepd) if x.endswith('.cmgs'))
    st, upto = gstate.empty(), -1
    for k in steps:
        for i in range(upto + 1, k + 1):
            h, pay = gstate.read(os.path.join(stepd, files[i]))
            gstate.apply(st, h, pay)
        upto = k
        meta = st['meta']
        assert meta.get('kind') == 'pre' and meta['callee'] in Q.SETUPS, meta
        if mode in ('vary', 'staff'):
            (vary if mode == 'vary' else staff)(st, k, outd, out)
        else:
            calls = Q.survey(st)
            before = {f: len(s) for f, s in seen.items()}
            want = Q.choose(calls, seen)
            out['counts'][k] = {f'{a:08x}': len(v) for a, v in calls.items() if v}
            out['new'][k] = sum(len(s) - before.get(f, 0) for f, s in seen.items())
            for f in FUNCS:
                for c in calls[f]:
                    r = f"{f:08x}<{c['ra']:08x}"
                    out['callers'][r] = out['callers'].get(r, 0) + 1
            del calls
            gc.collect()
            if mode == 'index':
                Q.record(st, k, want, outd, out)
            out['edges'] = {f'{fn:08x}': sorted(f'{a:08x}-{b:08x}' for a, b in s) for fn, s in seen.items()}
            print(k, out['counts'][k], 'new edges', out['new'][k], {f'{a:08x}': len(v) for a, v in want.items() if v}, flush=True)
        gc.collect()
        json.dump(dict(out, edges=sorted(out['edges'])) if mode in ('vary', 'staff') else out,
                  open(os.path.join(outd, mode + '.json'), 'w'))
    if 'callers' in out:
        print(out['callers'])


if __name__ == '__main__':
    main()
    print('peak', resource.getrusage(resource.RUSAGE_SELF).ru_maxrss >> 20, 'MB')
