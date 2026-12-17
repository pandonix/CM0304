"""W1-E: call-level traces of the database load steps (leg E), sampled.

The W1-D recorder (w1d_trace.py: a CMGS delta at every entry to and exit
from a traced function) with leg E's functions: the rows of
tools/game-oracle/w1e-claims.tsv, plus the callees from other legs that the
E steps run and that are not ported yet (STAND_INS: test-side stand-ins in
src/test/game-db-standins.js, checked against the same records).

The tables run their record functions thousands of times, so calls are
sampled, as W1-C did (two runs of the same step; the run is deterministic):

  1. select: block hooks on the traced functions note, for every
     conditional jump, each direction taken and the first call (per
     function ordinal) that took it;
  2. record: a call is recorded (its entry and exit, and everything it
     calls that is traced) when it is among its function's first 4 calls,
     its 2^k-th call, its last call, or the first call to take some
     direction. A skipped call's changes go into the next record, so the
     trace still replays the exact state.

The re-run is checked against the step's post record (rerun_differs).
Output (copy/, gitignored): copy/game-oracle/w1e/<name>.trace / .json
(.json: calls and kept calls per function, branch directions per function
with the first call taking each, re-run result).

  copy/venv-oracle/bin/python -I tools/game-oracle/w1e_trace.py --table award [--table ...]
  copy/venv-oracle/bin/python -I tools/game-oracle/w1e_trace.py --all
  copy/venv-oracle/bin/python -I tools/game-oracle/w1e_trace.py --header [--reads]   # 0072be60 (W1-E2)
  copy/venv-oracle/bin/python -I tools/game-oracle/w1e_trace.py --count 18 20     # entries only
"""
import argparse
import collections
import json
import os
import struct
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import w1d_trace as wt                       # noqa: E402
import gstate                                # noqa: E402
from unicorn import UC_HOOK_CODE, UC_HOOK_BLOCK                       # noqa: E402
from unicorn.x86_const import UC_X86_REG_EAX, UC_X86_REG_ECX, UC_X86_REG_EDX, UC_X86_REG_ESP  # noqa: E402

CLAIMS = os.path.join(HERE, 'w1e-claims.tsv')
OUTD = os.path.join(wt.gamevm.OUT, 'w1e')
# not ported yet, owned by other legs (D: streams, dates; F: first run in
# the CITY/CLUB steps): traced so the tests can check their stand-ins
STAND_INS = {0x009741b0, 0x009741e0, 0x009757f0, 0x009742a0, 0x009be450, 0x0079e100}

# the small-table load steps: name -> call address in 00749ae0
TABLES = {
    'pool': '00749b4d', 'award': '00749d29', 'continent': '00749ddb', 'injury': '00749df5',
    'media_source': '00749e19', 'language': '00749e33', 'region': '00749edc', 'sponsor': '00749f1d',
    'stadium_change': '00749f51', 'stage_name': '00749f6b', 'weather': '00749f9f',
    'player_type': '00749fc3', 'person_data': '0074a01e', 'playing_data': '0074a038',
    'non_playing_data': '0074a052', 'comp_history': '0074a06c', 'table_0074a0bb': '0074a0bb',
    'starting_injury': '0074a0d5', 'starting_confidence': '0074a0f2', 'table_0074a10f': '0074a10f',
    'table_0074a12c': '0074a12c', 'lang_link': '00749b82', 'holder': '00749b69',
}


# W1-E2: the DATABASE header check 0072be60 is not a step of its own (the
# snapshot tool merges calls of small functions into the next record): it
# runs at 00749cd9, between the step 00749be0 (009750a0, ret 0x24) and the
# progress call at 00749ced. Its call is rebuilt on the state after
# 00749be0: at 00749cb4..00749cd9 the load stores the version word from its
# frame (esp + 0x44a) at DATABASE +0xae and calls 0072be60(esp + 0x20,
# DATABASE +0xac byte) with ecx the DATABASE. The result is checked against
# the next snapshot (00749ced pre): the DATABASE's header fields and the
# stream object must be the same there (after_check).
DATABASE = 0x00d54ec8
HEADER_STEP = '00749be0'


def header_setup(save):
    k = pre_of(save, HEADER_STEP)
    e = wt.load_pre(save, k)['meta']['esp'] + 0x24        # 009750a0 pops 0x24
    nxt = wt.load_pre(save, k + 2)                          # pre of 00749ced

    def setup(mc):
        ver = mc.read(e + 0x44a, 2)
        mc.uc.mem_write(DATABASE + 0xae, bytes(ver))
        flag = mc.read(DATABASE + 0xac, 1)[0]
        mc.uc.mem_write(e - 8, struct.pack('<II', e + 0x20, flag))
        return 0x0072be60, DATABASE, e - 12

    def after(mc):
        assert nxt['meta'].get('call') == '00749ced' and nxt['meta']['esp'] == e, nxt['meta']
        ref = wt.to_vm(nxt)
        out = []
        for lo, n, what in ((DATABASE, 0x100, 'DATABASE'), (e + 0x20, 0x430, 'stream')):
            a, b = bytes(mc.read(lo, n)), bytes(ref.read(lo, n))
            out += [f'{what} +{i:#x}: {a[i]:02x} != {b[i]:02x}' for i in range(n) if a[i] != b[i]]
        return out
    setup.after = after
    return k + 1, setup


def e_functions(extra=()):
    rows = [x.rstrip('\n').split('\t') for x in open(CLAIMS) if x[:1] not in '#a']
    return {int(r[0], 16) for r in rows if r[3] == 'E'} | STAND_INS | set(extra)


def pre_of(save, call):
    idx = json.load(open(os.path.join(wt.STEPS, save, 'index.json')))['records']
    for i, r in enumerate(idx):
        if r['kind'] == 'pre' and r.get('call') == call:
            return i
    raise KeyError(call)


INNER_ENTRIES = {0x0074645f}


def analyse(mc, funcs):
    """Code of each traced function (to the next function's entry or int3):
    rets {address: f}, conditional jumps {end address: (address, target, f)},
    ranges [(lo, hi)]."""
    from capstone import Cs, CS_ARCH_X86, CS_MODE_32
    entries = sorted(int(line.split('\t')[0], 16) for line in open(wt.FUNCS) if not line.startswith('entry'))
    # entries the export puts inside another function's body (a vftable
    # slot pointing into shared tail code): 0074645f lies inside the
    # STAGE_NAME template instance 00746240, whose ret is at 00746609
    entries = [e for e in entries if e not in INNER_ENTRIES]
    nxt = dict(zip(entries, entries[1:] + [entries[-1] + 0x1000]))
    cs = Cs(CS_ARCH_X86, CS_MODE_32)
    rets, jcc, ranges = {}, {}, []
    for a in sorted(funcs):
        if a >= 0x00a3ff00:
            continue
        hi = a
        for i in cs.disasm(mc.read(a, min(nxt.get(a, a + 0x1000) - a, 0x4000)), a):
            if i.mnemonic == 'int3':
                break
            hi = i.address + i.size
            if i.mnemonic in ('ret', 'retn'):
                rets[i.address] = a
            elif (i.mnemonic.startswith('j') and i.mnemonic != 'jmp') or i.mnemonic in ('loop', 'jecxz'):
                jcc[i.address + i.size] = (i.address, int(i.op_str, 16), a)
        ranges.append((a, hi))
    return rets, jcc, ranges


class Sampler:
    """Entry/exit hooks; with a tracer, records the kept calls."""

    def __init__(self, mc, funcs, tracer=None, keep=None, select=False):
        self.mc, self.tr, self.keep = mc, tracer, keep
        self.rets, self.jcc, self.ranges = analyse(mc, funcs)
        self.n = collections.Counter()          # calls per function
        self.kept = collections.Counter()
        self.stack = []                         # [(f, esp, recorded)]
        self.cover = {}                         # (jump address, taken) -> (f, ordinal)
        self.cur = {}
        self.prev_end = None
        uc = mc.uc
        funcs = {a for a in funcs if a < 0x00a3ff00}

        def on_entry(uc_, addr, size, _):
            e = uc.reg_read(UC_X86_REG_ESP)
            k = self.n[addr]
            self.n[addr] += 1
            self.cur[addr] = k
            rec = tracer is not None and keep(addr, k)
            self.stack.append((addr, e, rec))
            if rec:
                self.kept[addr] += 1
                words = list(struct.unpack('<8I', mc.read(e, 32)))
                tracer.record({'ev': 'in', 'f': f'{addr:08x}', 'k': k, 'ecx': uc.reg_read(UC_X86_REG_ECX),
                               'edx': uc.reg_read(UC_X86_REG_EDX), 'esp': e, 'w': words,
                               'depth': len(self.stack)})

        def on_ret(uc_, addr, size, _):
            e = uc.reg_read(UC_X86_REG_ESP)
            while self.stack and self.stack[-1][1] <= e:
                g, ge, rec = self.stack.pop()
                if rec:
                    tracer.record({'ev': 'out', 'f': f'{g:08x}', 'eax': uc.reg_read(UC_X86_REG_EAX),
                                   'edx': uc.reg_read(UC_X86_REG_EDX), 'esp': ge,
                                   'via': f'{self.rets[addr]:08x}', 'depth': len(self.stack) + 1})

        def block(uc_, addr, size, _):
            pe = self.prev_end
            self.prev_end = addr + size
            j = self.jcc.get(pe)
            if j is None:
                return
            if addr == j[1]:
                key = (j[0], 1)
            elif addr == pe:
                key = (j[0], 0)
            else:
                return
            if key not in self.cover:
                self.cover[key] = (j[2], self.cur.get(j[2], -1))

        for a in sorted(funcs):
            uc.hook_add(UC_HOOK_CODE, on_entry, begin=a, end=a)
        for a in sorted(self.rets):
            uc.hook_add(UC_HOOK_CODE, on_ret, begin=a, end=a)
        if select:
            for lo, hi in self.ranges:
                uc.hook_add(UC_HOOK_BLOCK, block, begin=lo, end=hi - 1)
        uc.ctl_flush_tb()

    def directions(self):
        """{f: {'all': [[jump, taken], ...], 'taken': {"jump:dir": first ordinal}}}"""
        out = collections.defaultdict(lambda: {'all': [], 'taken': {}})
        for end, (j, t, f) in self.jcc.items():
            out[f'{f:08x}']['all'] += [[f'{j:08x}', 0], [f'{j:08x}', 1]]
        for (j, d), (f, k) in self.cover.items():
            out[f'{f:08x}']['taken'][f'{j:08x}:{d}'] = k
        return dict(out)


def run(save, k, name, check_post=True, setup=None):
    funcs = e_functions()
    pre = wt.load_pre(save, k)
    meta = pre['meta']
    if setup is None:
        assert meta['kind'] == 'pre', meta
        callee, ecx, esp = int(meta['callee'], 16), meta['ecx'], meta['esp'] - 4
    t0 = time.time()
    # 1. select
    mc = wt.to_vm(pre)
    if setup is not None:
        callee, ecx, esp = setup(mc)
        check_post = False
    sel = Sampler(mc, funcs, select=True)
    wt.invoke(mc, callee, ecx, esp)
    counts = dict(sel.n)
    first = collections.defaultdict(set)
    for (j, d), (f, kk) in sel.cover.items():
        first[f].add(kk)
    dirs = sel.directions()
    t1 = time.time()

    def keep(f, kk):
        return kk < 4 or (kk & (kk - 1)) == 0 or kk == counts.get(f, 0) - 1 or kk in first[f]
    # 2. record
    mc = wt.to_vm(pre)
    if setup is not None:
        setup(mc)
    tr = wt.Tracer(mc, os.path.join(OUTD, f'{name}.trace'), esp)
    rec = Sampler(mc, funcs, tracer=tr, keep=keep)
    eax = wt.invoke(mc, callee, ecx, esp)
    tr.close()
    res = {'save': save, 'pre': k, 'callee': f'{callee:08x}', 'eax': eax, 'events': tr.n, 'trace_bytes': tr.bytes,
           'select_seconds': round(t1 - t0, 1), 'record_seconds': round(time.time() - t1, 1),
           'open_at_end': [f'{a:08x}' for a, _, _ in rec.stack],
           'calls': {f'{a:08x}': n for a, n in sorted(counts.items())},
           'kept': {f'{a:08x}': n for a, n in sorted(rec.kept.items())},
           'same_calls_both_runs': dict(rec.n) == counts,
           'directions': dirs}
    if check_post:
        post = wt.load_pre(save, k + 1)
        assert post['meta'].get('pre') == k, post['meta']
        snap = gstate.freeze_files(mc.snapshot())
        res['rerun_differs'] = [x for x in gstate.same(snap, post) if x not in ('mem.stack', 'mem.teb')]
        res['eax_post'] = post['meta'].get('eax')
    if setup is not None and hasattr(setup, 'after'):
        res['after_check'] = setup.after(mc)
    json.dump(res, open(os.path.join(OUTD, f'{name}.json'), 'w'), indent=1)
    return res


def reads(save, k, name, setup=None):
    """Read check input: re-run the step with a memory-read hook and the
    same sampling (counts and first-direction calls from <name>.json); for
    each recorded call, numbered as its 'in' record is among the trace's
    'in' records, the bytes it read (with its callees), outside the stack
    and the thread block. Writes <name>.reads.json {ord: [[lo, hi), ...]}."""
    from unicorn import UC_HOOK_MEM_READ
    import machine
    skip = [(machine.STACK, machine.STACK + 0x00800000), (machine.TEB, machine.TEB + 0x1000)]
    meta_json = json.load(open(os.path.join(OUTD, f'{name}.json')))
    counts = {int(a, 16): n for a, n in meta_json['calls'].items()}
    first = collections.defaultdict(set)
    for f, d in meta_json['directions'].items():
        for kk in d['taken'].values():
            first[int(f, 16)].add(kk)
    pre = wt.load_pre(save, k)
    meta = pre['meta']
    mc = wt.to_vm(pre)
    if setup is not None:
        callee, ecx, esp = setup(mc)
    else:
        callee, ecx, esp = int(meta['callee'], 16), meta['ecx'], meta['esp'] - 4
    rets, _, _ = analyse(mc, e_functions())
    n = collections.Counter()
    stack, out = [], {}
    nord = [0]
    uc = mc.uc

    def keep(f, kk):
        return kk < 4 or (kk & (kk - 1)) == 0 or kk == counts.get(f, 0) - 1 or kk in first[f]

    def on_entry(uc_, addr, size, _):
        kk = n[addr]
        n[addr] += 1
        o = None
        if keep(addr, kk):
            o = nord[0]
            nord[0] += 1
        stack.append((addr, uc.reg_read(UC_X86_REG_ESP), o, set()))

    def on_ret(uc_, addr, size, _):
        e = uc.reg_read(UC_X86_REG_ESP)
        while stack and stack[-1][1] <= e:
            g, ge, o, rs = stack.pop()
            if o is not None:
                out[o] = rs
            if stack:
                stack[-1][3].update(rs)

    def on_read(uc_, access, addr, size, value, _):
        if not stack or any(lo <= addr < hi for lo, hi in skip):
            return
        stack[-1][3].update(range(addr, addr + size))
    for a in sorted(x for x in e_functions() if x < 0x00a3ff00):
        uc.hook_add(UC_HOOK_CODE, on_entry, begin=a, end=a)
    for a in sorted(rets):
        uc.hook_add(UC_HOOK_CODE, on_ret, begin=a, end=a)
    uc.hook_add(UC_HOOK_MEM_READ, on_read)
    uc.ctl_flush_tb()
    wt.invoke(mc, callee, ecx, esp)

    def merge(addrs):
        r = []
        for a in sorted(addrs):
            if r and r[-1][1] == a:
                r[-1][1] = a + 1
            else:
                r.append([a, a + 1])
        return r
    json.dump({o: merge(v) for o, v in out.items()}, open(os.path.join(OUTD, f'{name}.reads.json'), 'w'))
    return nord[0]


def count(save, k, funcs):
    """Entries of each function in funcs during the step whose pre record
    is k (no state records; for attributing functions to steps)."""
    pre = wt.load_pre(save, k)
    meta = pre['meta']
    mc = wt.to_vm(pre)
    n = collections.Counter()

    def on_entry(uc_, addr, size, _):
        n[addr] += 1
    for a in sorted(funcs):
        if a < 0x00a3ff00:
            mc.uc.hook_add(UC_HOOK_CODE, on_entry, begin=a, end=a)
    mc.uc.ctl_flush_tb()
    wt.invoke(mc, int(meta['callee'], 16), meta['ecx'], meta['esp'] - 4)
    return {f'{a:08x}': c for a, c in sorted(n.items())}


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--save', default='222')
    ap.add_argument('--step', type=int, help='number of the pre record')
    ap.add_argument('--name')
    ap.add_argument('--table', action='append', help='table name (TABLES); repeatable')
    ap.add_argument('--all', action='store_true')
    ap.add_argument('--count', type=int, nargs='*', help='pre records: count entries only')
    ap.add_argument('--header', action='store_true', help='the DATABASE header check 0072be60 (header_setup)')
    ap.add_argument('--reads', action='store_true', help='read check of the traces named (after recording them)')
    a = ap.parse_args()
    os.makedirs(OUTD, exist_ok=True)
    if a.count:
        for k in a.count:
            print(k, json.dumps(count(a.save, k, e_functions())))
            sys.stdout.flush()
        return
    jobs = []
    if a.step is not None:
        jobs.append((a.step, a.name or f'step{a.step}'))
    for t in (list(TABLES) if a.all else (a.table or [])):
        jobs.append((pre_of(a.save, TABLES[t]), t))
    if a.header:
        jobs.append((None, 'header'))
    for k, name in jobs:
        setup = None
        if name == 'header':
            k, setup = header_setup(a.save)
        if a.reads:
            print(name, 'reads of', reads(a.save, k, name, setup), 'recorded calls')
            sys.stdout.flush()
            continue
        r = run(a.save, k, name, setup=setup)
        print(name, json.dumps({x: v for x, v in r.items() if x not in ('calls', 'kept', 'directions')}))
        print('  calls', r['calls'])
        print('  kept', r['kept'])
        sys.stdout.flush()


if __name__ == '__main__':
    main()
