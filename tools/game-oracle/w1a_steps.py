"""W1-A: the original's load-game cut into steps, one state file per step.

Runs exactly w0.load (start-up + load-game 0043bb30, called until it
returns false) with read-only code hooks on the call instructions of the
load's step functions (0043bb30 GAME load-game, 00749ae0 DATABASE tables,
007b0e80 RULE_GROUP_MANAGER::load, 007b0730 load_rule_groups), as
heapmap_sites.py does. At each step call the machine state is recorded
twice: when the call instruction is reached ("pre": the step's input, with
ecx, the stack arguments and, since W1-Z9, all eight general registers in
'regs') and when its return address is reached with
esp back at the call's (or up to 0x200 above: a stdcall/thiscall callee
pops its arguments, by-value structs included) ("post": the step's output, with eax). Generic helpers
(a callee called from two or more places of one step function: string and
file-name helpers, stream reads; and any function of at most 200 bytes
that is not a step in heapmap/steps.tsv) are not cut out; what they
change goes into the next record. A step inside a loop (e.g. one
competition file per pass) gets a pre/post pair per pass.

Records are CMGS files (gstate.py): record 0 ("start", full) is the state
when the first load-game call begins (start-up, kernel, the folder and file
name objects w0.load makes); every later record is the change from the one
before. The last ("end") is the state after the load loop, which w0.load
saves as loaded.state.

Checks, written to index.json:
  * every record, decoded from the file just written and applied to the
    replay so far, equals the machine's state at that point (gstate.same);
  * the replay of all records equals copy/game-oracle/<save>/loaded.state
    exactly (gstate.same) and per heapmap_cmp.compare (the W1 rules);
  * record 0 against heapmap/boot.state (which stops before w0.load's own
    three allocations): blocks and .data bytes that differ;
  * the fresh machine's .data (before any code runs) against the exe's
    .data section (what src/game maps from the user's exe).

Output (save-derived, gitignored): copy/game-oracle/steps/<save>/
  NNN.cmgs, index.json (per record: kind, step function, call address,
  callee, pass, registers, sizes of the change).

  heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w1a_steps.py --save 222
  copy/venv-oracle/bin/python -I tools/game-oracle/w1a_steps.py --save 222 --verify   (replay check only, no Unicorn)
  copy/venv-oracle/bin/python -I tools/game-oracle/w1a_steps.py --save 222 --check    (reverse check of the replay check)
"""
import argparse
import collections
import json
import os
import pickle
import struct
import sys
import time
import zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import gamevm                     # noqa: E402
import gstate                     # noqa: E402
import w0                         # noqa: E402
import heapmap                    # noqa: E402
import heapmap_cmp                # noqa: E402

STEP_FUNCS = {0x0043bb30: 4716,      # GAME load-game
              0x00749ae0: 2062,      # DATABASE load (tables)
              0x007b0e80: 806,       # RULE_GROUP_MANAGER::load
              0x007b0730: 641}       # RULE_GROUP_MANAGER::load_rule_groups
# called from more than one place of a step function, yet steps
KEEP = {0x00744e30, 0x009750a0, 0x00749ae0}
# import thunks: not steps
THUNKS = {0x009740b0, 0x00994c90}
# W1-Z9: the registers a pre record keeps (meta 'regs'), at the call instruction
REGS = ('eax', 'ebx', 'ecx', 'edx', 'esi', 'edi', 'ebp', 'esp')


def small_helpers(limit=200):
    """Functions of at most `limit` bytes (Ghidra export) that are not load
    steps in heapmap/steps.tsv: accessors and string helpers, some called in
    loops (a file listing, the rule groups' names); not cut out as steps."""
    steps = set()
    for line in open(os.path.join(heapmap.OUT, 'steps.tsv')):
        f = line.rstrip('\n').split('\t')
        if f[0] != 'func':
            steps.add(int(f[2], 16))
    out = set()
    for line in open(os.path.join(heapmap.RE, 'export', 'functions.tsv'), encoding='utf-8'):
        f = line.rstrip('\n').split('\t')
        if f[0] != 'entry' and int(f[2]) <= limit and int(f[0], 16) not in steps:
            out.add(int(f[0], 16))
    return out


SMALL = small_helpers()


def out_dir(save):
    return os.path.join(gamevm.OUT, 'steps', save)


def exe_data():
    """The exe's .data section as mapped (raw bytes, zero-filled to the
    virtual size), [DATA_LO, DATA_HI)."""
    d = open(gamevm.EXE, 'rb').read()
    pe, = struct.unpack_from('<I', d, 0x3c)
    n, = struct.unpack_from('<H', d, pe + 6)
    osz, = struct.unpack_from('<H', d, pe + 20)
    opt = pe + 24
    ib, = struct.unpack_from('<I', d, opt + 28)
    s = opt + osz
    for _ in range(n):
        vs, va, rs, rp = struct.unpack_from('<IIII', d, s + 8)
        if ib + va == gamevm.DATA_LO:
            raw = d[rp:rp + min(rs, vs)]
            return raw + bytes(gamevm.DATA_HI - gamevm.DATA_LO - len(raw))
        s += 40
    raise ValueError('no .data section')


def call_sites(mc):
    """[(step function, call address, next address, callee or None, operand)]"""
    from capstone import Cs, CS_ARCH_X86, CS_MODE_32
    cs = Cs(CS_ARCH_X86, CS_MODE_32)
    cs.detail = True
    out = []
    for f, size in STEP_FUNCS.items():
        ins_list = [i for i in cs.disasm(mc.read(f, size), f) if i.mnemonic == 'call']
        direct = collections.Counter()
        for i in ins_list:
            try:
                direct[int(i.op_str, 16)] += 1
            except ValueError:
                pass
        for i in ins_list:
            try:
                t = int(i.op_str, 16)
            except ValueError:
                t = None
            if t is not None and (t in THUNKS or (direct[t] > 1 and t not in KEEP) or t in SMALL):
                continue
            out.append((f, i.address, i.address + i.size, t, i.operands[0]))
    return out


def indirect_target(mc, ins_op, cs_reg_name):
    """Target of an indirect call operand at the hook (registers as now)."""
    from capstone.x86 import X86_OP_REG, X86_OP_MEM
    from unicorn import x86_const

    def reg(r):
        if not r:
            return 0
        return mc.uc.reg_read(getattr(x86_const, 'UC_X86_REG_' + cs_reg_name(r).upper()))
    if ins_op.type == X86_OP_REG:
        return reg(ins_op.reg)
    if ins_op.type == X86_OP_MEM:
        m = ins_op.mem
        a = (reg(m.base) + reg(m.index) * m.scale + m.disp) & 0xffffffff
        try:
            return mc.u32(a)
        except Exception:
            return None
    return None


class Stepper:
    def __init__(self, save):
        self.save = save
        self.dir = out_dir(save)
        os.makedirs(self.dir, exist_ok=True)
        for x in os.listdir(self.dir):
            if x.endswith('.cmgs'):
                os.remove(os.path.join(self.dir, x))
        self.index = []
        self.prev = None
        self.replay = gstate.empty()
        self.pending = {}            # return address -> [esp, record of the pre point]
        self.passno = 0
        self.mismatch = []
        self.t_snap = 0.0
        self.small = SMALL

    def point(self, mc, meta):
        t = time.time()
        cur = gstate.freeze_files(mc.snapshot())
        h, pay = gstate.record(self.prev, cur, meta)
        k = len(self.index)
        path = os.path.join(self.dir, f'{k:03d}.cmgs')
        size = gstate.write(path, h, pay)
        h2, pay2 = gstate.read(path)
        gstate.apply(self.replay, h2, pay2)
        bad = gstate.same(self.replay, cur)
        if bad:
            self.mismatch.append((k, bad))
        sp = self.prev['sizes'] if self.prev else {}
        sc = cur['sizes']
        info = dict(meta, n=k, file=os.path.basename(path), file_bytes=size, brk=cur['brk'],
                    live_blocks=len(sc), new_blocks=sum(1 for a in sc if a not in sp),
                    freed_blocks=sum(1 for a in sp if a not in sc),
                    ranges=len(h['ranges']), changed_bytes=sum(r[2] for r in h['ranges']),
                    replay_ok=not bad)
        self.index.append(info)
        self.prev = cur
        self.t_snap += time.time() - t
        return k

    def install(self, mc):
        from unicorn import UC_HOOK_CODE
        from unicorn import x86_const
        from unicorn.x86_const import UC_X86_REG_ESP, UC_X86_REG_ECX, UC_X86_REG_EAX
        from capstone import Cs, CS_ARCH_X86, CS_MODE_32
        cs = Cs(CS_ARCH_X86, CS_MODE_32)
        cs.detail = True
        sites = call_sites(mc)
        self.n_sites = len(sites)
        at_call = {}
        at_ret = collections.defaultdict(list)
        for f, a, nxt, t, op in sites:
            at_call[a] = (f, t, op)
            at_ret[nxt].append(a)

        def hook(uc, addr, size, _):
            esp = uc.reg_read(UC_X86_REG_ESP)
            # a return address first (it may also be the next call)
            if addr in at_ret:
                p = self.pending.get(addr)
                # the callee may pop its stack arguments (stdcall, thiscall)
                if p and p[0] <= esp <= p[0] + 0x200:
                    del self.pending[addr]
                    f, t, a, pre = p[1:]
                    self.point(mc, {'kind': 'post', 'func': f'{f:08x}', 'call': f'{a:08x}',
                                    'callee': f'{t:08x}' if t is not None else None, 'pass': self.passno,
                                    'pre': pre, 'eax': uc.reg_read(UC_X86_REG_EAX)})
            if addr in at_call:
                f, t, op = at_call[addr]
                if t is None:
                    t = indirect_target(mc, op, cs.reg_name)
                    if t is not None and t in self.small:
                        return
                args = list(struct.unpack('<6I', mc.read(esp, 24)))
                # W1-Z9: every general register at the call instruction
                # (optional field 'regs'; older snapshots lack it). The
                # callee-saved ones (ebx, esi, edi, ebp) are part of the
                # step's input: a callee that pushes them leaves them on
                # the stack, where later code may read them as dead bytes.
                regs = {r: uc.reg_read(getattr(x86_const, 'UC_X86_REG_' + r.upper())) for r in REGS}
                k = self.point(mc, {'kind': 'pre', 'func': f'{f:08x}', 'call': f'{addr:08x}',
                                    'callee': f'{t:08x}' if t is not None else None, 'pass': self.passno,
                                    'ecx': uc.reg_read(UC_X86_REG_ECX), 'esp': esp, 'args': args,
                                    'regs': regs})
                ret = addr + size
                self.pending[ret] = [esp, f, t, addr, k]
        for a in sorted(set(at_call) | set(at_ret)):
            mc.uc.hook_add(UC_HOOK_CODE, hook, begin=a, end=a)
        mc.uc.ctl_flush_tb()


def verify(save, plant=None):
    """Replay every record from the start; compare with loaded.state.
    plant: (record number, region): flip one byte of the first changed
    range of that region in that record while replaying (reverse check)."""
    d = out_dir(save)
    files = sorted(x for x in os.listdir(d) if x.endswith('.cmgs'))
    st = gstate.empty()
    for k, x in enumerate(files):
        h, pay = gstate.read(os.path.join(d, x))
        if plant and plant[0] == k:
            pay = bytearray(pay)
            r = next(r for r in h['ranges'] if r[0] == plant[1])
            pay[r[3] + r[2] // 2] ^= 0x20
            pay = memoryview(pay)
        gstate.apply(st, h, pay)
    ref = heapmap.load_state(os.path.join(gamevm.OUT, save, 'loaded.state'))
    exact = gstate.same(st, ref)
    snap = gstate.as_snapshot(st)
    cmp = heapmap_cmp.compare(ref, snap)
    return {'records': len(files), 'exact_differs': exact,
            'heapmap_cmp_equal': cmp['equal'],
            'heapmap_cmp': {k: cmp[k] for k in ('blocks_only_a', 'blocks_only_b', 'size_differs', 'live_bytes',
                                                 'slack_nonzero', 'dead_bytes_differ', 'data_bytes')}}


def boot_vs_start(save):
    """Record 0 against heapmap/boot.state."""
    h, pay = gstate.read(os.path.join(out_dir(save), '000.cmgs'))
    st = gstate.apply(gstate.empty(), h, pay)
    b = heapmap.load_state(os.path.join(heapmap.OUT, 'boot.state'))
    only_start = sorted(set(st['sizes']) - set(b['sizes']))
    only_boot = sorted(set(b['sizes']) - set(st['sizes']))
    dd = sum(1 for x, y in zip(st['mem']['data'], b['mem']['data']) if x != y)
    common = set(st['sizes']) & set(b['sizes'])
    H = gstate.BASES['heap']
    changed = sum(1 for a in common if st['mem']['heap'][a - H:a - H + st['sizes'][a]]
                  != b['mem']['heap'][a - H:a - H + b['sizes'][a]])
    return {'blocks_only_start': [[f'{a:#x}', st['sizes'][a]] for a in only_start],
            'blocks_only_boot': len(only_boot), 'common_blocks_changed': changed,
            'data_bytes_differ': dd, 'brk_start': st['brk'], 'brk_boot': b['brk']}


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--save', default='222')
    ap.add_argument('--verify', action='store_true')
    ap.add_argument('--check', action='store_true')
    a = ap.parse_args()
    if a.verify:
        print(json.dumps({'verify': verify(a.save), 'boot': boot_vs_start(a.save)}, indent=1))
        return
    if a.check:
        # reverse check of the replay comparison: a heap byte planted in the
        # last record that changes the heap, and a .data byte in the last
        # record, must be reported; the clean replay not. (A byte planted
        # in an earlier record can be overwritten by a later one.)
        d = out_dir(a.save)
        files = sorted(x for x in os.listdir(d) if x.endswith('.cmgs'))
        last_heap = next(k for k in range(len(files) - 1, -1, -1)
                         if any(r[0] == 'heap' for r in gstate.read(os.path.join(d, files[k]))[0]['ranges']))
        out = {'clean': verify(a.save)}
        for k, reg in ((last_heap, 'heap'), (len(files) - 1, 'data')):
            out[f'planted {reg} @{k}'] = verify(a.save, (k, reg))
        print(json.dumps(out, indent=1))
        return
    sp = Stepper(a.save)
    res = {'save': a.save}
    init = gamevm.GameVM.__init__
    real_call_long = gamevm.GameVM.call_long

    def patched(self, *x, **k):
        init(self, *x, **k)
        fresh = self.read(gamevm.DATA_LO, gamevm.DATA_HI - gamevm.DATA_LO)
        ex = exe_data()
        res['fresh_data_vs_exe_bytes'] = sum(1 for p, q in zip(fresh, ex) if p != q)
        sp.install(self)
        res['call_sites_hooked'] = sp.n_sites

    def call_long(self, addr, *x, **k):
        if addr == w0.LOAD_GAME:
            sp.passno += 1
            if sp.passno == 1:
                sp.point(self, {'kind': 'start', 'pass': 0})
        return real_call_long(self, addr, *x, **k)
    gamevm.GameVM.__init__ = patched
    gamevm.GameVM.call_long = call_long
    run_dir = os.path.join(sp.dir, 'run')
    os.makedirs(run_dir, exist_ok=True)
    w0.out_dir = lambda save: run_dir           # never touch W0's own files
    t = time.time()
    mc, log = w0.load(a.save)
    gamevm.GameVM.__init__ = init
    gamevm.GameVM.call_long = real_call_long
    sp.point(mc, {'kind': 'end', 'pass': sp.passno})
    res.update(seconds=round(time.time() - t, 1), snapshot_seconds=round(sp.t_snap, 1), stopped=log.get('stopped'),
               records=len(sp.index), replay_mismatch=sp.mismatch, pending_left=len(sp.pending))
    json.dump({'result': res, 'records': sp.index}, open(os.path.join(sp.dir, 'index.json'), 'w'), indent=1)
    del mc
    res['verify'] = verify(a.save)
    res['boot'] = boot_vs_start(a.save)
    json.dump({'result': res, 'records': sp.index}, open(os.path.join(sp.dir, 'index.json'), 'w'), indent=1)
    print(json.dumps(res, indent=1), flush=True)


if __name__ == '__main__':
    main()
