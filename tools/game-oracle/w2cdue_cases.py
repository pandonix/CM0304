"""W2-CDUE: the calls under CONTRACT_MANAGER's due-entry handler 005ddfb0
in save 222's day (its own L2 steps: pre records 25, 57, 701, 789, 903,
1547, 1687 of copy/game-oracle/w2steps/222, the calls that change memory),
for the checks of src/game/game-day-cdue.js (docs/game-day.md, W2-CDUE).

Default: the recorder is W2-MB's (tools/game-oracle/w2mb_cases.py); only
the steps, the targets and the output directory differ. Each case is two
CMGS records in copy/game-oracle/w2cdue/:

  s<k>-<function>-<i>-pre.cmgs / -post.cmgs   (index.json lists them)

src/test/game-day-cdue.test.js runs our port from each pre and compares
with its post (the whole of eax too).

--splice PORTS_FILE: the frontier calls of each 005ddfb0 call: a call of a
function not in PORTS_FILE (one hex address per line: the ports the runner
registers, w2s_steps.js --list-ports) entered while every caller up to
005ddfb0 is in it. Each is recorded as two CMGS records in
copy/game-oracle/w2cdue/splice/ (x<k>-<function>-<i>-pre / -post, i
counting per step and function; index.json lists them in call order per
step). The test runs our 005ddfb0 from the step's pre record with those
functions taken from their records (checked against the pre, then the post
loaded in their place) and compares with the step's post record.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2cdue_cases.py [STEP...]
    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2cdue_cases.py --splice PORTS_FILE [STEP...]
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamevm  # noqa: E402
import gstate  # noqa: E402
import machine  # noqa: E402
import where  # noqa: E402
import w2ma_cases as W  # noqa: E402
import w2mb_cases as M  # noqa: E402
from unicorn import UC_HOOK_BLOCK  # noqa: E402
from unicorn.x86_const import UC_X86_REG_EAX, UC_X86_REG_ECX, UC_X86_REG_ESP, UC_X86_REG_EIP, UC_X86_REG_FPCW  # noqa: E402

W.STEPS = os.path.join(gamevm.OUT, 'w2steps', '222')
M.OUTD = os.path.join(gamevm.OUT, 'w2cdue')
M.SETUP = 0x005ddfb0
M.SETUP_PRES = [25, 57, 701, 789, 903, 1547, 1687]
M.TARGETS = {
    0x005ddb20: 'running',          # is the person still in a running offer
    0x006c98a0: 'offers-of',        # the registry's offers of a person
    0x005da7f0: 'new-entry',        # a new dated entry for the contract
    0x005d8fe0: 'date-key',         # a short date as one number
    0x00522dc0: 'obj-dtor',         # the local object's destructor
    0x005db770: 'list-dtor-c',      # pointer list destructors
    0x005dc030: 'list-dtor-ab',
    0x007628c0: 'days-neg',         # days to a date, negated
    0x00762880: 'days-years',       # days or years to a date
    0x00719d10: 'offer-done',       # an offer's state is final
    0x0078fdd0: 'kind-12',          # an item's object kind is 1 or 2
    0x00763660: 'flags',            # a person's flag bits
    0x004c9b50: 'list-set',         # a pointer list's set-or-append
    0x00531a90: 'offer-of',         # TRANSFER_OFFER vf 0x34: about this person
    0x00715190: 'full-offer-of',    # FULL_TRANSFER_OFFER vf 0x34
    0x00531a70: 'fee',              # TRANSFER_OFFER vf 0x30: the fee
    0x00713c60: 'full-fee',         # FULL_TRANSFER_OFFER vf 0x30: fee and extras
    0x00522ce0: 'b45',              # FULL_CONTRACT vf 0x18: byte +0x45
    0x00726890: 'minus30',          # this - 0x30 (under the thunk 0076db60)
    0x00518360: 'entry12',          # a 12-byte entry list's entry i
}
M.MAX_PER = 3                       # calls recorded per function and step


def splice(ports_file, pres):
    ported = {int(x, 16) for x in open(ports_file).read().split()}
    keys, _ = where.table()
    entries = set(keys)
    outd = os.path.join(M.OUTD, 'splice')
    os.makedirs(outd, exist_ok=True)
    idx_path = os.path.join(outd, 'index.json')
    out = json.load(open(idx_path)) if os.path.exists(idx_path) else {'steps': {}}
    for k in pres:
        st = W.load(k)
        meta = st['meta']
        assert meta.get('kind') == 'pre' and meta['callee'] == f'{M.SETUP:08x}', meta
        mc = W.wt.to_vm(st)
        base = M.snap(mc)
        uc = mc.uc
        for name, r in W.REGS:
            if name != 'esp':
                uc.reg_write(r, meta['regs'][name])
        uc.reg_write(UC_X86_REG_FPCW, 0x027f)
        esp = meta['esp'] - 4
        W.w32(mc, esp, machine.SENTINEL)
        uc.reg_write(UC_X86_REG_ESP, esp)
        uc.reg_write(UC_X86_REG_ECX, meta['ecx'])
        stack = []                # (entry esp, address, every caller ported)
        ev = {}
        open_call = [None]        # (return address, esp after return, name, state at entry)
        skip = [None]

        def hook(uc_, addr, size, _):
            if skip[0] == addr:
                skip[0] = None
                return
            sp = uc_.reg_read(UC_X86_REG_ESP)
            oc = open_call[0]
            if oc is not None:
                if addr == oc[0] and sp >= oc[1]:
                    ev['e'] = 'exit'
                    uc_.emu_stop()
                return
            while stack and sp > stack[-1][0]:
                stack.pop()
            if addr in entries and not (stack and stack[-1][1] == addr and stack[-1][0] == sp):
                chain = stack[-1][2] if stack else True
                if chain and addr not in ported and addr != M.SETUP:
                    ev['e'] = 'entry'
                    uc_.emu_stop()
                    return
                stack.append((sp, addr, chain))
        hb = uc.hook_add(UC_HOOK_BLOCK, hook)
        pc = M.SETUP
        count = {}
        calls = []
        while True:
            ev.clear()
            mc.fault = None
            uc.emu_start(pc, machine.SENTINEL, count=1_000_000_000)
            if mc.fault:
                raise RuntimeError(mc.fault)
            pc = uc.reg_read(UC_X86_REG_EIP)
            if pc == machine.SENTINEL:
                break
            sp = uc.reg_read(UC_X86_REG_ESP)
            if ev['e'] == 'entry':
                i = count.get(pc, 0)
                count[pc] = i + 1
                name = f'x{k}-{pc:08x}-{i}'
                regs = {n: uc.reg_read(r) for n, r in W.REGS}
                words = [W.r32(mc, sp + 4 + 4 * j) for j in range(8)]
                cur = M.snap(mc)
                h, pay = gstate.record(base, cur, {'kind': 'pre', 'case': name, 'step': k, 'ecx': regs['ecx'],
                                                   'esp': sp + 4, 'args': words, 'regs': regs})
                gstate.write(os.path.join(outd, f'{name}-pre.cmgs'), h, pay)
                open_call[0] = (W.r32(mc, sp), sp + 4, name, cur)
                skip[0] = pc
            else:
                ra, _, name, cur = open_call[0]
                open_call[0] = None
                eax = uc.reg_read(UC_X86_REG_EAX)
                end = M.snap(mc)
                h, pay = gstate.record(cur, end, {'kind': 'post', 'case': name, 'eax': eax})
                gstate.write(os.path.join(outd, f'{name}-post.cmgs'), h, pay)
                calls.append({'name': name, 'fn': name.split('-')[1], 'eax': eax})
                skip[0] = pc
        uc.hook_del(hb)
        out['steps'][str(k)] = calls
        print(k, [c['name'] for c in calls], flush=True)
        del mc
        json.dump(out, open(idx_path, 'w'), indent=1)


if __name__ == '__main__':
    args = sys.argv[1:]
    if args[:1] == ['--splice']:
        splice(args[1], [int(a) for a in args[2:]] or M.SETUP_PRES)
    else:
        sys.argv = sys.argv[:1] + args
        M.main()
