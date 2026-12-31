"""Every kind of news made, written, read and taken down by the original
(src/game/game-day-msg.js, game-db-small-mgrs.js; docs/game-w2c.md, section
30).

For each kind of 0064ce90: a message is made twice. The first one only shows
which of its fields are records of the database and which are numbers (its
reader's calls are watched). The second one is recorded: made, its fields
filled (records drawn from the save, small numbers, a fixed seed), written to
a buffer (vf 4), the buffer read into a third one (vf 8), its kind of box
asked (vf 0x34), whether it is still of use for the player (vf 0x48, with
--use), both taken down (vf 0). A call the original cannot make with drawn
values (it faults) is left out and listed in the result. The steps are
`outside` calls as in w2c_watch.py; w2b_chain.js replays them.

  copy/venv-oracle/bin/python -I tools/game-oracle/w2c_kinds.py --from STATE --out DIR [--kinds 1,2,..] [--seed N] [--version N] [--rounds N] [--use] [--gates]

--gates: only the kinds whose reader looks at the save's version, each read
with every version it compares with, the one before and the one after. Which
these are is found by running: the instruction that reads 00d21de8 and the
number of the next cmp.
"""
import argparse
import json
import os
import pickle
import random
import sys
import time
import zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamevm                                    # noqa: E402
import w0                                        # noqa: E402
import w2a_steps as W                            # noqa: E402
from w2c_watch import items, outside             # noqa: E402

MAKE, NEW, BUFFER, END = 0x0064ce90, 0x009740c0, 0x00981f20, 0x0097f180
PEOPLE, OTHERS, VERSION = 0x00d54efc, 0x00d54ee0, 0x00d21de8
KINDS = [*range(1, 20), 100, 101, *range(200, 222), *range(300, 309), 400, 401, 402, 403, *range(407, 423), *range(434, 440), *range(501, 517),
         *range(602, 619), *range(700, 707), *range(800, 804), 901, 902, 903, *range(1000, 1005), 1101, 1102, 1200, 1301, 1302, 1303, 1400, 1401, 1402]
NUMBER = {0x009741a0: 1, 0x009741b0: 2, 0x00974210: 4}
LISTED = {0x0040fb70, 0x00419130, 0x00548860, 0x005529a0, 0x0042ef60, 0x00468500, 0x004b9c30, 0x004e2ad0}   # (field, stream, list)
RECORD = {0x00741360: 'person', 0x0073bf10: 'club', 0x0073bbe0: 'other', 0x0073e660: 0}             # (field, stream)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--from', dest='src', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--kinds', default='')
    ap.add_argument('--seed', type=int, default=1)
    ap.add_argument('--version', type=int, default=0, help="the save's version while reading (the state's own when 0)")
    ap.add_argument('--rounds', type=int, default=1)
    ap.add_argument('--use', action='store_true')
    ap.add_argument('--gates', action='store_true')
    a = ap.parse_args()
    t0 = time.time()
    rnd = random.Random(a.seed)
    st = pickle.loads(zlib.decompress(open(a.src, 'rb').read()))
    mc = gamevm.GameVM()
    mc.restore(st)
    mc.uc.ctl_flush_tb()
    game = st['game']
    del st
    procs = w0.processes(mc)
    human = mc.u32(items(mc, procs[mc.u8(0x00d0d317)] + 0x18)[0] + 0x14)
    day = [mc.u32(g) for g in items(mc, procs[mc.u8(0x00d0d311)] + 0x60)]          # the day's fixtures
    clubs = sorted({mc.u32(f + o) for f in day for o in (0x10, 0x18)} - {0})

    def drawn(what, none):
        """a record of the save (none: or nothing)"""
        if none and rnd.random() < 0.1:
            return 0
        if what in ('club', 0):
            return rnd.choice(clubs) if what else 0
        lst = mc.u32({'person': PEOPLE, 'other': OTHERS}[what]) if isinstance(what, str) else what
        first = mc.u32(lst + 0x14) if what == 'other' else 0          # (the numbers before belong to another list)
        items_, n = mc.u32(lst), mc.u32(mc.u32(lst) + 8)
        return mc.call(mc.u32(mc.u32(items_) + 0x24), [rnd.randrange(first, n)], ecx=items_)[0] if 0 < n < 1000000 else 0

    from unicorn import UC_HOOK_CODE, UC_HOOK_MEM_READ
    from unicorn.x86_const import UC_X86_REG_EIP
    from capstone import CS_ARCH_X86, CS_MODE_32, Cs
    dis, gates, asked = Cs(CS_ARCH_X86, CS_MODE_32), {}, set()

    def limit(at):
        """what the version read at this instruction is compared with"""
        for i in dis.disasm(bytes(mc.uc.mem_read(at, 48)), at):
            if i.mnemonic == 'cmp' and i.op_str.rsplit(', ', 1)[1][:1].isdigit():
                return int(i.op_str.rsplit(', ', 1)[1], 0)
        if at == 0x0055da71:                     # handed to 0062bca0, which compares it
            return limit(0x0062bcf3)
        raise SystemExit(f'no cmp after {at:#x}')
    seen = []

    def look(uc, addr, size, _):
        esp = mc.esp() if hasattr(mc, 'esp') else uc.reg_read(ESP)
        seen.append((addr, mc.u32(esp + 4), mc.u32(esp + 8), mc.u32(esp + 0xc)))
    from unicorn.x86_const import UC_X86_REG_ESP as ESP
    hooks = [mc.uc.hook_add(UC_HOOK_CODE, look, begin=f, end=f) for f in [*NUMBER, *LISTED, *RECORD]]
    hooks.append(mc.uc.hook_add(UC_HOOK_MEM_READ, lambda uc, t, addr, size, v, _: asked.add(uc.reg_read(UC_X86_REG_EIP)), begin=VERSION, end=VERSION + 1))
    vf = lambda o, k: mc.u32(mc.u32(o) + k)
    left, fields = [], {}
    kinds = [int(k) for k in a.kinds.split(',')] if a.kinds else KINDS
    start = mc.snapshot()
    for k in kinds:                                                          # which field is what
        try:
            x = mc.call(MAKE, [k])[0]
            n = mc.sizes.get(x) or 0x200
            buf = mc.call(NEW, [0x40])[0]
            mc.call(BUFFER, [], ecx=buf)
            mc.call(vf(x, 4), [buf], ecx=x)
            mc.call(vf(buf, 8), [0], ecx=buf)
            y = mc.call(MAKE, [k])[0]
            del seen[:]
            asked.clear()
            ok = mc.call(vf(y, 8), [buf], ecx=y)[0] & 0xff
            got = {}                                 # the outermost call for a field says what it is
            for f, p, _, l in seen:
                if y + 0x20 <= p < y + n and p - y not in got:
                    got[p - y] = NUMBER[f] if f in NUMBER else (RECORD[f] if f in RECORD else l)
            fields[k] = sorted(got.items())
            gates[k] = sorted({limit(at) for at in asked})
            if not ok:
                left.append([k, 'an empty one is not read'])
        except Exception as e:                                               # noqa: BLE001
            left.append([k, f'empty: {str(e)[:80]}'])
            fields.setdefault(k, [])
            mc.cpu_dirty = True
    for x in hooks:
        mc.uc.hook_del(x)

    def undo():
        mc.restore(start)
        mc.uc.ctl_flush_tb()
        mc.cpu_dirty = True
        if a.version:
            mc.w16(VERSION, a.version)

    def plain(f, ecx, args, pokes=()):
        for p, v in pokes:
            mc.w32(p, v)
        return mc.call(f, list(args), ecx=ecx, limit=1_000_000)[0]

    def kept(f, ecx, args, pokes=()):
        outside(rec, mc, f, ecx, args, pokes=pokes)
        return rec.last

    def fill(k, x, how):
        """[offset in the message, word]"""
        put = {}
        for o, what in fields[k] if how else []:
            if isinstance(what, int) and what in (1, 2, 4):
                v = rnd.choice([0, 1, 2, rnd.randrange(100)]) if how > 1 else 1
                at, sh = o & ~3, 8 * (o & 3)
                keep = put.get(at, mc.u32(x + at))
                mask = ((1 << 8 * what) - 1) << sh & 0xffffffff
                put[at] = (keep & ~mask) | (v << sh & mask)
            else:
                put[o] = drawn(what, how > 2)
        return list(put.items())

    def whole(do, k, put=None, how=0, version=None):
        x = do(MAKE, 0, [k])
        put = fill(k, x, how) if put is None else put
        buf = do(NEW, 0, [0x40])
        do(BUFFER, buf, [])
        do(vf(x, 4), x, [buf], pokes=[[x + o, v] for o, v in put])
        do(vf(buf, 8), buf, [0])
        y = do(MAKE, 0, [k])
        word = lambda v: [[VERSION, mc.u32(VERSION) & 0xffff0000 | v]]
        now = mc.u16(VERSION)
        do(vf(y, 8), y, [buf], pokes=[] if version is None else word(version))
        if version is not None:
            do(vf(y, 0), y, [1], pokes=word(now))
            do(vf(x, 0), x, [1])
            do(END, buf, [])
            return put
        if a.use:                                    # as 0064f3a0 asks
            do(vf(y, 0x28), y, [human])
        box = do(vf(y, 0x34), y, []) & 0xff
        if a.use:
            do(vf(y, 0x48), y, [human])
            if box in (0xfd, 0xfe):
                do(vf(y, 0x44), y, [])
        do(vf(y, 0), y, [1])
        do(vf(x, 0), x, [1])
        do(END, buf, [])
        return put
    # tried first and undone: with anything, with records in every place, with
    # ones, as made
    undo()
    plan = []
    todo = [(k, None) for _ in range(a.rounds) for k in kinds]
    if a.gates:
        todo = [(k, v) for k in kinds for v in sorted({g + d for g in gates.get(k, []) for d in (-1, 0, 1)})]
    for k, v in todo:
        for how in (3, 3, 2, 1, 0):
            try:
                plan.append((k, whole(plain, k, how=how, version=v), how, v))
                break
            except Exception as e:                                           # noqa: BLE001
                left.append([k, f'filled {how}: {str(e)[:80]}'])
                undo()
        print(k, how, v, round(time.time() - t0), file=sys.stderr, flush=True)
    undo()
    del start
    rec = W.Recorder(a.out, 64, lean=True)
    rec.mc = mc
    rec.write(rec.snap(), {'kind': 'start', 'pass': 0, 'date': list(w0.date(mc)), 'game': game})
    done = []
    for k, put, _, v in plan:
        whole(kept, k, put, version=v)
        done.append(k)
    rec.write(rec.snap(), {'kind': 'end', 'pass': rec.passno, 'date': list(w0.date(mc))})
    res = {'from': a.src, 'seed': a.seed, 'version': mc.u16(VERSION), 'kinds': len(set(done)), 'fields': sum(map(len, fields.values())), 'left': left, 'plan': [[k, how, v] for k, _, how, v in plan], 'gates': {k: g for k, g in gates.items() if g},
           'run': {'passes': rec.passno, 'stop': 'kinds', 'to': list(w0.date(mc))}, 'records': len(rec.index),
           'quiet': getattr(rec, 'quiet', []), 'replay_mismatch': rec.mismatch, 'seconds': round(time.time() - t0, 1)}
    with open(os.path.join(a.out, 'index.json'), 'w') as f:
        json.dump({'result': res, 'records': rec.index}, f, indent=1, default=str)
    res['quiet'] = len(res['quiet'])
    del res['plan']
    print(json.dumps(res, default=str))


if __name__ == '__main__':
    main()
