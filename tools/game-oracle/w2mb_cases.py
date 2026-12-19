"""W2-MB: the calls inside save 222's four MATCH set-ups (008e97c0, build a
match from the database), for the per-call checks of src/game/game-day-mb.js
(docs/game-day.md, W2-MB).

The set-up is one L2 step per match (pre records 137, 265, 329, 393 of
copy/game-oracle/w2steps/222). The step as a whole stops at world-side
functions nobody ported yet, so here the original runs again from each
step's pre record, and every call of the functions in TARGETS it makes
(nested ones too) is recorded:

  s<k>-<function>-<i>   the i-th call of <function> in the set-up of step k

Each case is two CMGS records (gstate.py) in copy/game-oracle/w2mb/:
<name>-pre.cmgs, the change from the step's pre record to the state at the
function's entry (meta: ecx, esp after the call (the arguments), the first
eight stack words, the callee-saved registers), and <name>-post.cmgs, the
change from there to the state at its return (meta: eax). index.json lists
the cases in call order. src/test/game-day-mb.test.js runs our port from
each pre and compares with its post.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2mb_cases.py [STEP...]
"""
import json
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamevm  # noqa: E402
import gstate  # noqa: E402
import machine  # noqa: E402
import w2ma_cases as W  # noqa: E402
from unicorn import UC_HOOK_BLOCK  # noqa: E402
from unicorn.x86_const import UC_X86_REG_EAX, UC_X86_REG_ECX, UC_X86_REG_ESP, UC_X86_REG_EIP, UC_X86_REG_FPCW  # noqa: E402

OUTD = os.path.join(gamevm.OUT, 'w2mb')
SETUP_PRES = [137, 265, 329, 393]
SETUP = 0x008e97c0
TARGETS = {
    0x008cdbf0: 'parts',            # the parts deleted
    0x00965520: 'stadium',          # MATCH_STADIUM::setup
    0x00972840: 'linesman',         # init_from_person without a person
    0x00972ac0: 'referee',          # init_from_person with the official
    0x00964720: 'squad',            # MATCH_TEAM::create_squad
    0x00972580: 'manager',          # the match manager (00972580)
    # the allocation and the core constructors on the game heap
    0x00429550: 'new0', 0x00958a60: 'ball', 0x008c55d0: 'person',
    0x008cd530: 'linesman-ctor', 0x008cd900: 'manager-slot', 0x00965370: 'team',
    0x00964600: 'manager-ctor', 0x008f44b0: 'player-ctor',
    # the set-up's own helpers and the kit choice
    0x007b19f0: 'fixture-copy', 0x007b2180: 'squad-size', 0x00428b70: 'home-edge',
    0x00428530: 'comp-class', 0x004284f0: 'ratio', 0x004293e0: 'fixtures-ahead',
    0x004027d0: 'list-entry', 0x0074ecc0: 'derby', 0x00755a00: 'nation',
    0x008c5550: 'draw', 0x008d4a40: 'kit',
}
MAX_PER = 3                         # calls recorded per function and set-up


def snap(mc):
    return gstate.freeze_files(mc.snapshot())


def main():
    os.makedirs(OUTD, exist_ok=True)
    idx_path = os.path.join(OUTD, 'index.json')
    out = json.load(open(idx_path)) if os.path.exists(idx_path) else {'cases': {}}
    pres = [int(a) for a in sys.argv[1:]] or SETUP_PRES
    for k in pres:
        st = W.load(k)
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
        open_calls = []           # (return address, esp after return, name, state at entry)
        count = {}
        ev = {}
        skip = [None]

        def hook(uc_, addr, size, _):
            if skip[0] == addr:
                skip[0] = None
                return
            sp = uc_.reg_read(UC_X86_REG_ESP)
            if addr in TARGETS:
                ev['e'] = ('entry', addr)
                uc_.emu_stop()
            elif open_calls and addr == open_calls[-1][0] and sp >= open_calls[-1][1]:
                ev['e'] = ('exit', addr)
                uc_.emu_stop()
        hb = uc.hook_add(UC_HOOK_BLOCK, hook)
        pc = SETUP
        while True:
            ev.clear()
            mc.fault = None
            uc.emu_start(pc, machine.SENTINEL, count=1_000_000_000)
            if mc.fault:
                raise RuntimeError(mc.fault)
            pc = uc.reg_read(UC_X86_REG_EIP)
            if pc == machine.SENTINEL:
                break
            kind, addr = ev['e']
            assert pc == addr, (hex(pc), hex(addr))   # stopped before the block ran
            sp = uc.reg_read(UC_X86_REG_ESP)
            if kind == 'entry':
                i = count.get(addr, 0)
                count[addr] = i + 1
                if i >= MAX_PER:
                    skip[0] = pc
                    continue
                name = f's{k}-{addr:08x}-{i}'
                regs = {n: uc.reg_read(r) for n, r in W.REGS}
                words = [W.r32(mc, sp + 4 + 4 * j) for j in range(8)]
                cur = snap(mc)
                h, pay = gstate.record(base, cur, {'kind': 'pre', 'case': name, 'step': k, 'ecx': regs['ecx'],
                                                   'esp': sp + 4, 'args': words, 'regs': regs})
                gstate.write(os.path.join(OUTD, f'{name}-pre.cmgs'), h, pay)
                open_calls.append((W.r32(mc, sp), sp + 4, name, cur))
                skip[0] = pc
                print(name, TARGETS[addr], hex(regs['ecx']), flush=True)
            else:
                ra, _, name, cur = open_calls.pop()
                eax = uc.reg_read(UC_X86_REG_EAX)
                end = snap(mc)
                h, pay = gstate.record(cur, end, {'kind': 'post', 'case': name, 'eax': eax})
                gstate.write(os.path.join(OUTD, f'{name}-post.cmgs'), h, pay)
                out['cases'][name] = {'step': k, 'fn': name.split('-')[1], 'eax': eax}
                skip[0] = pc
        uc.hook_del(hb)
        assert not open_calls, open_calls
        del mc
        json.dump(out, open(idx_path, 'w'), indent=1)


if __name__ == '__main__':
    main()
