"""W1-C read check: which bytes the original reads in a kept text call.

For a sample of the calls recorded by w1c_trace.py --record, the state at
the call's "pre" record is restored into a fresh machine and the function
is run again alone (registers and esp as recorded; the return address
replaced by the sentinel) with a memory-read hook. Reads made while a
stream function (W1-D's, stood in by the records in the JS tests) runs are
not counted. The rerun must end in the call's "post" state (checked on the
memory regions and the allocator); otherwise the call is reported and left
out.

Writes copy/game-oracle/w1c/<save>/reads.json:
  {ord: [[lo, hi), ...]}  byte ranges the original read (merged).
src/test/game-text-read.test.js checks that each port reads no byte
outside them.

  heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w1c_readcheck.py --save-name 222 [--per 6]
"""
import argparse
import collections
import json
import os
import struct
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import gamevm                     # noqa: E402
import gstate                     # noqa: E402
import machine                    # noqa: E402
import w1c_trace                  # noqa: E402


def to_snapshot(st):
    """apply() state -> gamevm snapshot (bytes regions, OpenFile objects)."""
    files = {}
    for f, o in st['files'].items():
        of = gamevm.OpenFile(o['path'], o['data'], o['mode'])
        of.pos, of.writing, of.dirty = o['pos'], o['writing'], o['dirty']
        files[f] = of
    ov, de, di = st['vfs']
    return {'mem': {r: bytes(b) for r, b in st['mem'].items()}, 'brk': st['brk'], 'sizes': dict(st['sizes']),
            'free': {k: list(v) for k, v in st['free'].items()}, 'live': st['live'], 'tick': st['tick'],
            'rand': st['rand'], 'files': files, 'vfs': (dict(ov), set(de), set(di)), 'tm': st['tm'],
            'finds': {k: list(v) for k, v in st['finds'].items()}, 'next_find': st['next_find']}


def merge(addrs):
    out = []
    for a in sorted(addrs):
        if out and out[-1][1] == a:
            out[-1][1] = a + 1
        else:
            out.append([a, a + 1])
    return out


def main():
    from unicorn import UC_HOOK_MEM_READ, UC_HOOK_CODE, UcError
    from unicorn.x86_const import (UC_X86_REG_EAX, UC_X86_REG_EBX, UC_X86_REG_ECX, UC_X86_REG_EDX,
                                   UC_X86_REG_ESI, UC_X86_REG_EDI, UC_X86_REG_EBP, UC_X86_REG_ESP,
                                   UC_X86_REG_FPCW)
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--save-name', default='222')
    ap.add_argument('--per', type=int, default=6, help='calls per function (all GAME:load calls of functions with fewer)')
    a = ap.parse_args()
    d = w1c_trace.out_dir(a.save_name)
    idx = json.load(open(os.path.join(d, 'index.json')))['records']
    # the sample: per function the first `per` calls, spread over the run
    by = collections.defaultdict(list)
    for r in idx:
        if r['kind'] == 'pre':
            by[r['func']].append(r['n'])
    pick = set()
    for f, ns in by.items():
        step = max(1, len(ns) // a.per)
        pick.update(ns[::step][:a.per])
    mc = gamevm.GameVM()
    funcs = w1c_trace.text_functions()
    rets, jcc, dcalls = w1c_trace.analyse(mc, funcs)
    dnext = {nx: ca for ca, (nx, t, f) in dcalls.items()}
    uc = mc.uc
    st_ = {'depth': 0, 'reads': set(), 'on': False}

    def on_read(uc_, access, addr, size, value, _):
        if st_['on'] and st_['depth'] == 0:
            for i in range(size):
                st_['reads'].add(addr + i)

    def code(uc_, addr, size, _):
        if addr in dcalls:
            st_['depth'] += 1
        elif addr in dnext:
            st_['depth'] -= 1
    uc.hook_add(UC_HOOK_MEM_READ, on_read)
    for x in list(dcalls) + list(dnext):
        uc.hook_add(UC_HOOK_CODE, code, begin=x, end=x)
    uc.ctl_flush_tb()
    regs = (UC_X86_REG_EAX, UC_X86_REG_EBX, UC_X86_REG_ECX, UC_X86_REG_EDX, UC_X86_REG_ESI,
            UC_X86_REG_EDI, UC_X86_REG_EBP)
    files = sorted(x for x in os.listdir(d) if x.endswith('.cmgs'))
    state = gstate.empty()
    out, bad = {}, []
    t = time.time()
    post_of = {r['pre']: r['n'] for r in idx if r['kind'] == 'post'}
    for k, x in enumerate(files):
        h, pay = gstate.read(os.path.join(d, x))
        gstate.apply(state, h, pay)
        if k not in pick:
            continue
        meta = h['meta']
        snap = to_snapshot(state)
        mc.restore(snap)
        if mc.cpu_dirty:
            uc.context_restore(mc.cpu_clean)
            mc.cpu_dirty = False
        esp = meta['esp']
        mc.write(esp, struct.pack('<I', machine.SENTINEL))
        for r, v in zip(regs, meta['regs']):
            uc.reg_write(r, v)
        uc.reg_write(UC_X86_REG_ESP, esp)
        uc.reg_write(UC_X86_REG_FPCW, 0x027f)
        st_['reads'] = set()
        st_['depth'] = 0
        st_['on'] = True
        try:
            mc.fault = None
            uc.emu_start(int(meta['func'], 16), machine.SENTINEL, count=50_000_000)
        except UcError as e:
            bad.append([meta['ord'], meta['func'], 'error ' + str(e)])
            st_['on'] = False
            continue
        st_['on'] = False
        # the rerun must reach the recorded post state (memory and allocator)
        exp = {'mem': {r: bytearray(b) for r, b in state['mem'].items()}, 'sizes': dict(state['sizes']),
               'free': state['free'], 'brk': state['brk'], 'live': state['live'], 'bases': dict(state['bases'])}
        for q in range(k + 1, post_of[k] + 1):
            hh, pp = gstate.read(os.path.join(d, files[q]))
            for r, off, n, po in hh['ranges']:
                exp['mem'][r][off:off + n] = pp[po:po + n]
            po, kk = hh['sizes']['set']
            vals = struct.unpack_from(f'<{2 * kk}I', pp, po) if kk else ()
            for i in range(kk):
                exp['sizes'][vals[2 * i]] = vals[2 * i + 1]
            po, kk = hh['sizes']['del']
            for aa in (struct.unpack_from(f'<{kk}I', pp, po) if kk else ()):
                exp['sizes'].pop(aa, None)
            exp['brk'], exp['live'] = hh['brk'], hh['live']
        now = mc.snapshot()
        diff = []
        for r in ('data', 'heap'):
            x1, x2 = bytes(now['mem'][r]), bytes(exp['mem'][r][:len(now['mem'][r])])
            if x1 != x2:
                diff.append(r)
        if dict(now['sizes']) != exp['sizes'] or now['brk'] != exp['brk']:
            diff.append('allocator')
        if diff:
            bad.append([meta['ord'], meta['func'], 'rerun differs: ' + ','.join(diff)])
            continue
        out[str(meta['ord'])] = {'func': meta['func'], 'n': k, 'reads': merge(st_['reads'])}
    json.dump({'result': {'sampled': len(pick), 'ok': len(out), 'bad': bad, 'seconds': round(time.time() - t, 1)},
               'calls': out}, open(os.path.join(d, 'reads.json'), 'w'))
    print(json.dumps({'sampled': len(pick), 'ok': len(out), 'bad': bad[:20]}, indent=1))


if __name__ == '__main__':
    main()
