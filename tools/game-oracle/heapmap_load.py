"""W1-MAP: the load tree from the allocation-site run.

Reads copy/game-oracle/heapmap/sites-base.pkl (heapmap_sites.py) and the
loaded state, and writes, per step of the load (a call instruction in
GAME's load-game 0043bb30, in DATABASE's load 00749ae0, or in the rule
group loaders), what that step leaves alive in the heap: blocks, bytes,
classes / labels, and the files it opened (with the function that opened
each). Also lists every outside input the load asked for (time, ticks,
rand, machine facts) with the asking function.

Nothing of the original runs here; the exe file is read only to decode
call targets (capstone).

Output (save-derived, gitignored) in copy/game-oracle/heapmap/:
  steps.tsv     func step_call callee callee_name blocks cap_bytes files top_labels
  opens.tsv     order path mode opener opener_name steps
  outside.tsv   import value caller caller_name steps

  copy/venv-oracle/bin/python -I tools/game-oracle/heapmap_load.py
"""
import collections
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import heapmap                      # noqa: E402
from heapmap import OUT, capacity   # noqa: E402

EXE = os.path.join(heapmap.ROOT, 'copy', 'CM0304-MC', 'cm0304.exe')
STEP_FUNCS = (0x0043bb30, 0x00749ae0, 0x007b0e80, 0x007b0730)   # as heapmap_sites.STEP_FUNCS


class Exe:
    def __init__(self, path=EXE):
        d = open(path, 'rb').read()
        pe = struct.unpack_from('<I', d, 0x3c)[0]
        nsec = struct.unpack_from('<H', d, pe + 6)[0]
        opt = struct.unpack_from('<H', d, pe + 20)[0]
        self.base = struct.unpack_from('<I', d, pe + 24 + 28)[0]
        self.secs = []
        for i in range(nsec):
            o = pe + 24 + opt + 40 * i
            vsize, va, rsize, rptr = struct.unpack_from('<IIII', d, o + 8)
            self.secs.append((self.base + va, max(vsize, rsize), rptr, rsize))
        self.d = d

    def read(self, a, n):
        for va, size, rptr, rsize in self.secs:
            if va <= a < va + size:
                o = a - va
                return self.d[rptr + o:rptr + o + n] if o < rsize else b'\0' * n
        return b''

    def call_target(self, a):
        """Direct call at a -> target, or None (indirect)."""
        from capstone import Cs, CS_ARCH_X86, CS_MODE_32
        for ins in Cs(CS_ARCH_X86, CS_MODE_32).disasm(self.read(a, 16), a):
            if ins.mnemonic == 'call' and ins.op_str.startswith('0x'):
                return int(ins.op_str, 16)
            return None
        return None


def main():
    res = heapmap.load_state(os.path.join(OUT, 'sites-base.pkl'))
    events = res['events']
    st = heapmap.load_state(os.path.join(heapmap.ROOT, 'copy', 'game-oracle', '222', 'loaded.state'))
    hm = heapmap.HeapMap(st).run()
    fn = heapmap.Functions()
    exe = Exe()
    live = heapmap.replay_sites(events)
    wrappers = heapmap.find_wrappers(live, fn)

    def fname(a):
        return fn.name(a) if a else '-'

    def callee(c):
        t = exe.call_target(c) if c else None
        return t

    # per (func index, step) -> blocks, bytes, labels
    agg = [collections.defaultdict(lambda: [0, 0, collections.Counter()]) for _ in STEP_FUNCS]
    for blk, n in hm.blocks:
        r = live.get(blk)
        steps = r[2] if r else ()
        lab = hm.label[blk]
        if hm.kind[blk] == 'pool':
            lab = f'pool:{hm.stride[blk]:#x}'
        lab = lab.split('>')[0] + ('>..' if '>' in lab else '')
        for i in range(len(STEP_FUNCS)):
            s = steps[i] if i < len(steps) else 0
            if i > 0 and not s:
                continue
            if i > 0 and steps and steps[0] not in DB_STEPS_OF[i]:
                continue
            a = agg[i][s]
            a[0] += 1
            a[1] += capacity(n)
            a[2][lab] += capacity(n)
    opens = []
    open_by_step = [collections.defaultdict(list) for _ in STEP_FUNCS]
    for e in events:
        if e[0] == 'o':
            fr, steps = heapmap.split_frames(e[3])
            op = heapmap.site_of(fr, fn, wrappers | OPEN_WRAPPERS)
            opens.append((heapmap.short(e[1]), e[2], op, steps))
            for i in range(len(STEP_FUNCS)):
                s = steps[i] if i < len(steps) else 0
                if i == 0 or s:
                    open_by_step[i][s].append(heapmap.short(e[1]))
    with open(os.path.join(OUT, 'steps.tsv'), 'w') as f:
        f.write('func\tstep_call\tcallee\tcallee_name\tblocks\tcap_bytes\tfiles\ttop_labels\n')
        for i, func in enumerate(STEP_FUNCS):
            for s in sorted(set(agg[i]) | set(open_by_step[i])):
                b, c, labs = agg[i].get(s, [0, 0, collections.Counter()])
                t = callee(s)
                files = collections.Counter(open_by_step[i].get(s, []))
                fs = ','.join(f'{p}' + (f'x{k}' if k > 1 else '') for p, k in list(files.items())[:12])
                if len(files) > 12:
                    fs += f',..({len(files)} files)'
                f.write(f'{func:08x}\t{s:08x}\t{t or 0:08x}\t{fname(t)}\t{b}\t{c}\t{fs}\t'
                        + ','.join(f'{k}:{v}' for k, v in labs.most_common(8)) + '\n')
    with open(os.path.join(OUT, 'opens.tsv'), 'w') as f:
        f.write('order\tpath\tmode\topener\topener_name\tsteps\n')
        for k, (p, m, op, steps) in enumerate(opens):
            f.write(f'{k}\t{p}\t{m}\t{op or 0:08x}\t{fname(op)}\t' + ','.join(f'{x:08x}' for x in steps) + '\n')
    with open(os.path.join(OUT, 'outside.tsv'), 'w') as f:
        f.write('import\tvalue\tcaller\tcaller_name\tsteps\n')
        for e in events:
            if e[0] == 'x':
                fr, steps = heapmap.split_frames(e[2])
                c = fn.of(fr[0]) if fr else None
                v = e[3]
                f.write(f'{e[1]}\t{v if v is None or isinstance(v, int) else "-"}\t{c or 0:08x}\t{fname(c)}\t'
                        + ','.join(f'{x:08x}' for x in steps) + '\n')
    print('steps.tsv, opens.tsv, outside.tsv written;', len(opens), 'opens')


# the steps of 0043bb30 under which the nested step functions run: a nested
# step is only counted while the outer step is the call that leads there
# (filled in main from the data: any outer step seen together with a
# non-zero nested step)
DB_STEPS_OF = collections.defaultdict(set)
OPEN_WRAPPERS = set()


def _prepare():
    res = heapmap.load_state(os.path.join(OUT, 'sites-base.pkl'))
    prev = collections.defaultdict(int)
    for e in res['events']:
        fr = e[3] if e[0] in ('a', 'o') else (e[4] if e[0] == 'r' else (e[2] if e[0] == 'x' else None))
        if not fr:
            continue
        _, steps = heapmap.split_frames(fr)
        for i in range(1, len(steps)):
            if steps[i] and steps[i] != prev[i]:
                DB_STEPS_OF[i].add(steps[0])      # the outer call that leads into function i
            prev[i] = steps[i]
    # file-open helpers: tiny functions that are the innermost frame of most opens
    fn = heapmap.Functions()
    inner = collections.Counter()
    for e in res['events']:
        if e[0] == 'o':
            fr, _ = heapmap.split_frames(e[3])
            if fr:
                inner[fn.of(fr[0])] += 1
    for a, c in inner.most_common(6):
        i = heapmap.bisect.bisect_left(fn.entries, a)
        if fn.ends[i] - a <= 0x400 and c >= 10:
            OPEN_WRAPPERS.add(a)


if __name__ == '__main__':
    _prepare()
    main()
