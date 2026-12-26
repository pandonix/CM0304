r"""W2C-N10: the original's calls of the functions of src/game/game-new-n10.js
(the competitions' own code as a new game is made), for
src/test/game-new-n10.test.js (docs/game-w2c.md, section 16). The recorder is
w2trn_cases.py's; the steps are of the new game's recordings (w2c_steps.py,
copy/game-oracle/w2c/steps); the calls go to copy/game-oracle/w2cn10/SAMPLE.

    heavy.sh env MallocLargeCache=0 copy/venv-oracle/bin/python -I \
        tools/game-oracle/w2cn10_cases.py SAMPLE STEP,STEP,... [TAG]
(a TAG goes behind SAMPLE in the folder's name: another part of the same sample)
STEP^: the call that step is made in (0080e260 only, caller()).
W2CN10_ONLY=address,...: only these functions; W2CN10_FRONTIER=address:args,...: functions
nobody ported yet, whose calls are recorded to be put in the ports' place; W2CN10_OUT=folder:
where to instead of copy/game-oracle/w2cn10.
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
    0x004fd3a0: 120, 0x0074ef10: 23, 0x0074efa0: 125, 0x0075dd90: 171, 0x007b90b0: 439, 0x00802100: 274, 0x00803800:
    21, 0x008049f0: 363, 0x0080b8b0: 227, 0x0080c610: 123, 0x0080d8a0: 1092, 0x0080e260: 276, 0x00811c60: 420,
    0x008194f0: 59, 0x00819ee0: 421, 0x007db930: 95, 0x00818fc0: 19, 0x0081af10: 82, 0x0081b9a0: 286, 0x00823a50: 7, 0x0088b0f0: 213, 0x0088bd00: 278, 0x0088bf00: 2343,
    0x0088d050: 61, 0x0088d190: 21, 0x0088d1b0: 21, 0x0088ea50: 411, 0x0088ebf0: 1516, 0x0089ce10: 825, 0x0089d160: 21,
    0x0089d1b0: 368, 0x0089d430: 11, 0x0089dd60: 58, 0x0089dda0: 97, 0x0089e310: 11, 0x0089e4a0: 83, 0x008a0570: 10,
    0x008a0e80: 53, 0x008a1060: 140, 0x008a1110: 115, 0x008a11e0: 98, 0x008a16b0: 44, 0x008a1a10: 153, 0x008a1ab0: 179,
    0x008a1c60: 75, 0x008a2880: 538, 0x008a4430: 380, 0x008a5df0: 99, 0x008a5ed0: 24, 0x008a62f0: 1714, 0x008a6f30:
    1544, 0x008b9580: 147, 0x008b9620: 5, 0x008baba0: 94}
ONLY = {int(x, 16) for x in os.environ.get('W2CN10_ONLY', '').split(',') if x}
T.SIZES = SIZES = {a: n for a, n in OWN.items() if not ONLY or a in ONLY}
T.TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
T.FRONTIER = {int(a, 16): int(n) for a, n in (x.split(':') for x in os.environ.get('W2CN10_FRONTIER', '').split(',') if x)}
T.LIGHT = set()
T.MORE = []

# frames aligned to 8 that have an exception record too: its three words are
# pushed below the aligned address before the locals
ALIGNED = {0x0088bf00}
_frame = T.frame


def frame(mc, fn, last):
    n = _frame(mc, fn, last)
    return [n[0] + 12, n[1]] if fn in ALIGNED and isinstance(n, list) else n


T.frame = frame

# a step here can take more than the 4e9 instructions w2trn_cases.py allows
_emu = unicorn.Uc.emu_start
unicorn.Uc.emu_start = lambda uc, a, b, timeout=0, count=0: _emu(uc, a, b, timeout, 0 if count == 4_000_000_000 else count)


def caller(st):
    """a step that is 0080e260's call of 0080d8a0 (its first), taken back to
    the entry of 0080e260 itself, which no recorded step is a call of: the
    three registers it has pushed, 8 bytes of locals"""
    m = st['meta']
    assert m['callee'] == '0080d8a0', m
    sp, lo = m['esp'], st['bases']['stack']
    edi, esi, ebp = (int.from_bytes(st['mem']['stack'][sp - lo + o:sp - lo + o + 4], 'little') for o in (0, 4, 8))
    regs = dict(m['regs'], edi=edi, esi=esi, ebp=ebp, esp=sp + 0x18)
    return dict(st, meta=dict(m, callee='0080e260', esp=sp + 0x18, regs=regs))


def main():
    save, steps = sys.argv[1], sys.argv[2].split(',')
    stepd = os.path.join(gamevm.OUT, 'w2c', 'steps', save)
    outd = os.path.join(os.environ.get('W2CN10_OUT') or os.path.join(gamevm.OUT, 'w2cn10'), save + ''.join(sys.argv[3:]))
    os.makedirs(outd, exist_ok=True)
    out = {'cases': {}, 'edges': {}, 'counts': {}}
    seen, froms = {}, set()
    files = sorted(x for x in os.listdir(stepd) if x.endswith('.cmgs'))
    st = gstate.empty()
    upto = -1
    for a in steps:
        k = int(a.rstrip('^'))
        for i in range(upto + 1, k + 1):
            h, pay = gstate.read(os.path.join(stepd, files[i]))
            gstate.apply(st, h, pay)
        upto = k
        assert st['meta'].get('kind') == 'pre', st['meta']
        s = caller(st) if a.endswith('^') else st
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
