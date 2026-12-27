r"""W2C-N6: the original's calls of the functions of src/game/game-new-n6.js
(awards, small managers, some competition rules, the end of the build), for
src/test/game-new-n6.test.js (docs/game-w2c.md, section 20). The recorder is
w2trn_cases.py's; the steps are of the new game's recordings (w2c_steps.py,
copy/game-oracle/w2c/steps); the calls go to copy/game-oracle/w2cn6/SAMPLE.

    heavy.sh env MallocLargeCache=0 copy/venv-oracle/bin/python -I \
        tools/game-oracle/w2cn6_cases.py SAMPLE STEP,STEP,... [TAG]
(a TAG goes behind SAMPLE in the folder's name: another part of the same sample)
STEP+: what the caller does next after that step's return (005ed650 only, after()).
W2CN6_ONLY=address,...: only these functions; W2CN6_FRONTIER=address:args,...: functions
nobody ported yet, whose calls are recorded to be put in the ports' place; W2CN6_OUT=folder:
where to instead of copy/game-oracle/w2cn6.
"""
import gc
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import unicorn  # noqa: E402
import gamevm  # noqa: E402
import gstate  # noqa: E402
import w2trn_cases as T  # noqa: E402

# function -> its size in bytes
OWN = {
    0x004032c0: 664, 0x0040ccb0: 186, 0x0041a3a0: 133, 0x0041abd0: 280, 0x0041acf0: 266, 0x0045eb90: 71, 0x0047a1d0: 167,
    0x0047a310: 157, 0x0047a400: 157, 0x00493450: 124, 0x005d4f60: 161, 0x005d5010: 121, 0x005d5150: 121, 0x005d5380: 433,
    0x005d5a50: 750, 0x005d81f0: 163, 0x005e02e0: 46, 0x005eccf0: 179, 0x005ed650: 80, 0x0061dda0: 1286, 0x006506d0: 22,
    0x00651760: 457, 0x0066dd30: 31, 0x00677410: 3006, 0x006a2820: 121, 0x006a36b0: 1959, 0x006a3e70: 142, 0x006a5040: 30,
    0x006a5330: 1325, 0x006df140: 269, 0x00755870: 79, 0x007984d0: 11, 0x007e4db0: 68, 0x008120b0: 130, 0x00812140: 146,
    0x00812b00: 124, 0x00812b80: 86, 0x00819ac0: 271, 0x008a7ea0: 1414, 0x008b1430: 1845, 0x00982dd0: 8, 0x009831d0: 14,
    0x009be0e0: 137, 0x009be3d0: 82, 0x009c0bb0: 87, 0x009c1020: 378, 0x009c1310: 47, 0x00a40158: 6, 0x00a4016a: 6}
ONLY = {int(x, 16) for x in os.environ.get('W2CN6_ONLY', '').split(',') if x}
T.SIZES = SIZES = {a: n for a, n in OWN.items() if not ONLY or a in ONLY}
T.TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
T.FRONTIER = {int(a, 16): int(n) for a, n in (x.split(':') for x in os.environ.get('W2CN6_FRONTIER', '').split(',') if x)}
T.LIGHT = set()
T.MORE = []

# frames aligned to 8 that have an exception record too: its three words are
# pushed below the aligned address before the locals
ALIGNED = {0x006a36b0}
_frame = T.frame


def frame(mc, fn, last):
    n = _frame(mc, fn, last)
    return [n[0] + 12, n[1]] if fn in ALIGNED and isinstance(n, list) else n


T.frame = frame

# a step here can take more than the 4e9 instructions w2trn_cases.py allows
_emu = unicorn.Uc.emu_start
unicorn.Uc.emu_start = lambda uc, a, b, timeout=0, count=0: _emu(uc, a, b, timeout, 0 if count == 4_000_000_000 else count)


def after(st, pre):
    """005ed650's call, of which no step was recorded: it follows 006df140's
    (step before: pre), in the same frame; its object's address is there"""
    assert pre['callee'] == '006df140', pre
    m, sp, lo = st['meta'], pre['esp'], st['bases']['stack']
    ecx = int.from_bytes(st['mem']['stack'][sp - lo + 0x58:sp - lo + 0x5c], 'little')
    regs = dict(pre['regs'], ecx=ecx, eax=1)
    return dict(st, meta=dict(pre, callee='005ed650', ecx=ecx, regs=regs, kind='pre'))


def main():
    save, steps = sys.argv[1], sys.argv[2].split(',')
    stepd = os.path.join(gamevm.OUT, 'w2c', 'steps', save)
    outd = os.path.join(os.environ.get('W2CN6_OUT') or os.path.join(gamevm.OUT, 'w2cn6'), save + ''.join(sys.argv[3:]))
    os.makedirs(outd, exist_ok=True)
    out = {'cases': {}, 'edges': {}, 'counts': {}}
    seen, froms = {}, set()
    files = sorted(x for x in os.listdir(stepd) if x.endswith('.cmgs'))
    st = gstate.empty()
    upto = -1
    for a in steps:
        k = int(a.rstrip('+'))
        pre = None
        for i in range(upto + 1, k + 1):
            h, pay = gstate.read(os.path.join(stepd, files[i]))
            if i == k:
                pre = st.get('meta')
            gstate.apply(st, h, pay)
        upto = k
        s = after(st, pre) if a.endswith('+') else st
        assert s['meta'].get('kind') == 'pre', s['meta']
        calls = T.survey(s)
        want = T.choose(calls, seen, froms)
        out['counts'][k] = {f'{a:08x}': len(v) for a, v in calls.items() if v}
        del calls
        gc.collect()                  # the machines sit in cycles with their hooks
        T.record(s, k, want, outd, out)
        out['edges'] = {f'{fn:08x}': sorted(f'{a:08x}-{b:08x}' for a, b in s) for fn, s in seen.items()}
        gc.collect()
        print(k, 'done', {f'{a:08x}': len(v) for a, v in want.items() if v}, flush=True)
        with open(os.path.join(outd, 'index.json'), 'w') as f:
            json.dump(out, f, indent=1)


if __name__ == '__main__':
    main()
