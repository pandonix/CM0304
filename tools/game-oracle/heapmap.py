"""W1-MAP: classify the heap the original's load-game leaves.

Works on a saved state (copy/game-oracle/<save>/loaded.state); nothing of
the original runs here. For every live heap block:

  * class: the vftable at +0 (most-derived class, RTTI name); a block whose
    vftable repeats at a fixed stride is an array of that class;
  * otherwise a label from the pointer graph: the block a labelled block's
    field points to is "<parent label>+<field offset>", propagated a few
    rounds; blocks pointed to only from the exe's .data get "g:<address>";
    UTF-16 text with one terminating zero is "wstr";
  * allocation site and the file open at the time, when the allocation-site
    run (heapmap_sites.py) has been made.

It also measures the bytes the allocator leaves: the slack between the
requested size and the block's capacity, and the freed blocks (their old
contents stay; the allocator clears a block when it hands it out again).

Output (save-derived, gitignored) in copy/game-oracle/heapmap/:
  blocks.tsv   addr size cap label site file
  labels.tsv   label count bytes cap_bytes object_size
  edges.tsv    src_label field dst_label dst_kind count
  roots.tsv    .data address -> label (globals pointing into the heap)
  sites.tsv    site function -> labels made there
  files.tsv    file -> labels made while it was the innermost open file
  summary.json totals, slack and freed-byte measures

  copy/venv-oracle/bin/python -I tools/game-oracle/heapmap.py [--save 222] [--state PATH] [--check]

--check is the reverse check: a planted vftable change and a planted
pointer must show in the result, the clean state must give the same result
twice.
"""
import argparse
import array
import bisect
import collections
import json
import os
import pickle
import sys
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(ROOT, 'copy', 'game-oracle', 'heapmap')
RE = os.path.join(ROOT, 'copy', 're', 'cm0304-4.1.5-chs')
HEAP = 0x31000000
DATA_LO = 0x00d09000
CODE_LO, CODE_HI = 0x00401000, 0x00ab5000
MAX_DEPTH = 4
POOL_TABLE = 0x00d54da4      # .data: the database's size-keyed object pools (0071d440)


def load_state(path):
    return pickle.loads(zlib.decompress(open(path, 'rb').read()))


def capacity(size):
    n = (max(size, 1) + 15) & ~15
    return n if n <= 4096 else 1 << (n - 1).bit_length()


def vftables():
    """vftable address -> (class, offset of the subobject)."""
    out = {}
    for line in open(os.path.join(RE, 'rtti', 'rtti_vtables.tsv'), encoding='utf-8'):
        f = line.rstrip('\n').split('\t')
        if f[0] == 'class':
            continue
        out.setdefault(int(f[2], 16), (f[0], int(f[1])))
    return out


class Functions:
    """Address -> containing function (entry, name) from the Ghidra export."""

    def __init__(self):
        self.entries, self.names, self.ends = [], [], []
        for line in open(os.path.join(RE, 'export', 'functions.tsv'), encoding='utf-8'):
            f = line.rstrip('\n').split('\t')
            if f[0] == 'entry':
                continue
            a = int(f[0], 16)
            self.entries.append(a)
            self.names.append(f[1])
            self.ends.append(a + int(f[2]))
        dn = os.path.join(RE, 'rtti', 'debug_names.tsv')
        if os.path.exists(dn):
            better = {}
            for line in open(dn, encoding='utf-8'):
                f = line.rstrip('\n').split('\t')
                if f[0] != 'entry':
                    better[int(f[0], 16)] = f[2]
            self.names = [better.get(a, n) for a, n in zip(self.entries, self.names)]

    def of(self, addr):
        i = bisect.bisect_right(self.entries, addr) - 1
        if i < 0:
            return None
        return self.entries[i]

    def name(self, entry):
        i = bisect.bisect_left(self.entries, entry)
        return self.names[i] if i < len(self.entries) and self.entries[i] == entry else '?'


class HeapMap:
    def __init__(self, st, vt=None):
        self.st = st
        self.heap = st['mem']['heap']
        self.data = st['mem']['data']
        self.brk = st['brk']
        self.vt = vt if vt is not None else vftables()
        self.blocks = sorted(st['sizes'].items())
        self.starts = [a for a, _ in self.blocks]
        self.size = dict(self.blocks)
        self.words = array.array('I')
        self.words.frombytes(self.heap[:len(self.heap) // 4 * 4])

    def u32(self, a):
        return self.words[(a - HEAP) >> 2]

    # -- pass 1: classes from vftables --------------------------------------
    def classify(self):
        self.elems = {}                           # pool page / array block -> Counter(class) of its slots
        self.label = {}
        self.kind = {}           # 'class', 'array', 'sub', 'wstr', 'graph', 'root', '?'
        self.stride = {}         # block -> element size (class arrays)
        self.pools()
        first = collections.defaultdict(list)
        for a, n in self.blocks:
            if a in self.label:
                continue
            if n >= 4:
                v = self.u32(a)
                if v in self.vt:
                    first[v].append((a, n))
        self.objsize = collections.Counter()      # (class, element size) -> blocks
        for v, lst in first.items():
            cls, off = self.vt[v]
            for a, n in lst:
                if off:
                    self.label[a], self.kind[a] = f'{cls}@{off:#x}', 'sub'
                    continue
                s = self._stride(a, n, v)
                if s:
                    self.label[a], self.kind[a] = f'{cls}[]', 'array'
                    self.stride[a] = s
                    self.objsize[(cls, s)] += 1
                    c = collections.Counter()
                    for k in range(0, n - s + 1, s):
                        w = self.u32(a + k)
                        c[self.vt[w][0] if w in self.vt and self.vt[w][1] == 0 else ('empty' if w == 0 else 'other')] += 1
                    self.elems[a] = c
                else:
                    self.label[a], self.kind[a] = cls, 'class'
                    self.stride[a] = n
        for a, n in self.blocks:
            if a not in self.label and self._is_wstr(a, n):
                self.label[a], self.kind[a] = 'wstr', 'wstr'

    def d32(self, a):
        o = a - DATA_LO
        return int.from_bytes(self.data[o:o + 4], 'little')

    def pools(self):
        """The database's object pools (0071d440): a table in .data
        (POOL_TABLE, count at +4) of one pool object per object size; each
        pool holds pages of 0x4000 // size slots of that size (any class of
        that size). Pool object: +4 page array, +8 pages, +0x10 slots per
        page, +0x14 slot size, +0x18 free-slot head (a free slot links the
        next at +4), +0x1c free slots, +0x20 used slots. Pages are labelled
        pool:<size>; their slots counted by the class at each slot's +0."""
        self.pool_info = {}
        tab, n = self.d32(POOL_TABLE), self.d32(POOL_TABLE + 4)
        if not (HEAP <= tab < self.brk) or not 0 < n < 0x10000:
            return
        for size in range(n):
            p = self.u32(tab + 4 * size)
            if not p or self.u32(p + 0x14) != size:
                continue
            arr, npg = self.u32(p + 4), self.u32(p + 8)
            pages = [self.u32(arr + 4 * i) for i in range(npg)]
            used = self.u32(p + 0x20)
            free = self.u32(p + 0x1c)
            self.pool_info[size] = {'pool': p, 'pages': len(pages), 'used': used, 'free': free,
                                    'per_page': self.u32(p + 0x10)}
            for q in pages:
                if q not in self.size:
                    continue
                self.label[q], self.kind[q] = f'pool:{size:#x}', 'pool'
                self.stride[q] = size
                c = collections.Counter()
                for k in range(0, self.size[q] - size + 1, size):
                    w = self.u32(q + k)
                    c[self.vt[w][0] if w in self.vt and self.vt[w][1] == 0 else 'free/other'] += 1
                self.elems[q] = c

    def _stride(self, a, n, v):
        """Element size of a block holding several objects of one class
        back to back (the database's step-array pages), or None: the first
        later offset with the same vftable, if a third element (or the
        block end) agrees."""
        for k in range(4, n // 2 + 1, 4):
            if self.u32(a + k) == v:
                return k
        return None

    def _is_wstr(self, a, n):
        if n < 4 or n % 2:
            return False
        o = a - HEAP
        b = self.heap[o:o + n]
        if b[-2:] != b'\0\0':
            return False
        for i in range(0, n - 2, 2):
            if b[i] == 0 and b[i + 1] == 0:
                return False
        return True

    # -- pass 2: pointer graph ------------------------------------------------
    def target(self, v):
        """(block, offset) a heap pointer v points to, or None; offset ==
        size means a past-the-end pointer."""
        if not HEAP <= v < self.brk:
            return None
        i = bisect.bisect_right(self.starts, v) - 1
        if i >= 0:
            a = self.starts[i]
            n = self.size[a]
            if v < a + max(n, 1):
                return a, v - a
            if v == a + n:
                return a, n
        return None

    def graph(self):
        self.out_edges = collections.defaultdict(list)    # src block -> [(field, dst, dst_off)]
        self.in_edges = collections.defaultdict(list)     # dst block -> [(src, field, dst_off)]
        starts, words = self.starts, self.words
        brk = self.brk
        for a, n in self.blocks:
            base = (a - HEAP) >> 2
            for k in range(n >> 2):
                v = words[base + k]
                if HEAP <= v < brk:
                    t = self.target(v)
                    if t and t[0] != a:
                        self.out_edges[a].append((k * 4, t[0], t[1]))
                        self.in_edges[t[0]].append((a, k * 4, t[1]))
        self.roots = collections.defaultdict(list)        # block -> [.data address]
        dw = array.array('I')
        dw.frombytes(self.data[:len(self.data) // 4 * 4])
        for k, v in enumerate(dw):
            if HEAP <= v < brk:
                t = self.target(v)
                if t:
                    self.roots[t[0]].append(DATA_LO + 4 * k)
        del starts

    def slot_class(self, src, off):
        """For a pool page: the class of the slot holding offset off."""
        size = self.stride[src]
        w = self.u32(src + off // size * size)
        return self.vt[w][0] if w in self.vt and self.vt[w][1] == 0 else f'pool:{size:#x}(free)'

    def src_label(self, src, off):
        if self.kind.get(src) == 'pool':
            return self.slot_class(src, off)
        if self.kind.get(src) == 'array':
            return self.label[src][:-2]
        return self.label[src]

    def field(self, src, off):
        s = self.stride.get(src)
        if s and self.kind.get(src) in ('array', 'pool'):
            return off % s
        if self.kind.get(src) in (None, 'graph', 'root', '?') and self.size[src] > 256:
            return '[i]'        # a large untyped block: a table, its slots are alike
        return off

    @staticmethod
    def _join(parent, f):
        step = '>' + (f if isinstance(f, str) else f'{f:#x}')
        if parent.endswith(step):
            return parent                    # a chain (list pages, linked nodes): one label
        if parent.count('>') >= MAX_DEPTH:
            return parent + '>..' if not parent.endswith('>..') else parent
        return parent + step

    def _rounds(self, interior=False):
        for _ in range(64):
            new = {}
            for a, n in self.blocks:
                if a in self.label:
                    continue
                cand = collections.Counter()
                for src, off, doff in self.in_edges.get(a, ()):
                    if src not in self.label or (doff != 0 and not interior):
                        continue
                    f = self.field(src, off)
                    cand[self._join(self.src_label(src, off), f) + ('' if doff == 0 else '(in)')] += 1
                if cand:
                    new[a] = min(cand.items(), key=lambda x: (-x[1], len(x[0]), x[0]))[0]
            if not new:
                return
            for a, lab in new.items():
                self.label[a], self.kind[a] = lab, 'graph'

    def propagate(self):
        self._rounds()
        for a, n in self.blocks:
            if a not in self.label and a in self.roots:
                self.label[a], self.kind[a] = f'g:{self.roots[a][0]:08x}', 'root'
        self._rounds()
        self._rounds(interior=True)
        for a, n in self.blocks:
            if a not in self.label:
                self.label[a], self.kind[a] = '?', '?'

    # -- allocator leftovers ------------------------------------------------
    def leftovers(self):
        slack_nonzero = 0
        slack_blocks = 0
        for a, n in self.blocks:
            c = capacity(n)
            o = a - HEAP
            tail = self.heap[o + n:o + c]
            nz = len(tail) - tail.count(0)
            if nz:
                slack_nonzero += nz
                slack_blocks += 1
        free_bytes = free_nonzero = 0
        nfree = 0
        for cap, lst in self.st['free'].items():
            for a in lst:
                o = a - HEAP
                b = self.heap[o:o + cap]
                free_bytes += len(b)
                free_nonzero += len(b) - b.count(0)
                nfree += 1
        covered = sum(capacity(n) for _, n in self.blocks) + free_bytes
        return {'live_blocks': len(self.blocks), 'live_requested': sum(n for _, n in self.blocks),
                'live_capacity': sum(capacity(n) for _, n in self.blocks),
                'slack_nonzero_bytes': slack_nonzero, 'slack_nonzero_blocks': slack_blocks,
                'free_blocks': nfree, 'free_bytes': free_bytes, 'free_nonzero_bytes': free_nonzero,
                'heap_span': self.brk - HEAP, 'uncovered': self.brk - HEAP - covered}

    def run(self):
        self.classify()
        self.graph()
        self.propagate()
        return self

    # -- tables --------------------------------------------------------------
    def label_table(self):
        t = collections.defaultdict(lambda: [0, 0, 0, collections.Counter()])
        for a, n in self.blocks:
            r = t[self.label[a]]
            r[0] += 1
            r[1] += n
            r[2] += capacity(n)
            r[3][n] += 1
        return t

    def edge_table(self):
        t = collections.Counter()
        for a, lst in self.out_edges.items():
            for off, dst, doff in lst:
                sl = self.src_label(a, off)
                f = self.field(a, off)
                if self.kind.get(dst) == 'pool' and doff < self.size[dst]:
                    st = self.stride[dst]
                    dl = self.slot_class(dst, doff)
                    dk = 'slot' if doff % st == 0 else f'slot+{doff % st:#x}'
                else:
                    dl = self.label[dst]
                    dk = 'start' if doff == 0 else ('end' if doff == self.size[dst] else 'inner')
                t[(sl, f if isinstance(f, str) else f'{f:#x}', dl, dk)] += 1
        return t


# -- allocation sites -----------------------------------------------------------
def split_frames(fr):
    """(return addresses, steps) of an event's frames; steps is the tuple
    of current call instructions per heapmap_sites.STEP_FUNCS (or ())."""
    if fr and isinstance(fr[-1], tuple):
        return fr[:-1], fr[-1]
    return fr, ()


def replay_sites(events):
    """Live block -> (frames, innermost open file, steps, size) of the
    allocation that made it (a realloc in place or a move keeps the
    original allocation's record)."""
    live = {}
    open_files = []
    for e in events:
        k = e[0]
        if k == 'o':
            if e[2].endswith('!'):
                continue
            open_files.append(e[1])
        elif k == 'c':
            for i in range(len(open_files) - 1, -1, -1):
                if open_files[i].lower() == e[1].lower():
                    del open_files[i]
                    break
        elif k == 'a':
            fr, steps = split_frames(e[3])
            live[e[1]] = (fr, open_files[-1] if open_files else '', steps, e[2])
        elif k == 'f':
            live.pop(e[1], None)
        elif k == 'r':
            old, new, n = e[1], e[2], e[3]
            fr, steps = split_frames(e[4])
            prev = live.pop(old, None) if old else None
            if new:
                if prev is not None:
                    live[new] = (prev[0], prev[1], prev[2], n)
                else:
                    live[new] = (fr, open_files[-1] if open_files else '', steps, n)
    return live


WRAPPERS = None


def site_of(frames, fn, wrappers):
    for x in frames:
        e = fn.of(x)
        if e is None:
            continue
        if e in wrappers:
            continue
        return e
    return None


def find_wrappers(live, fn, limit=64):
    """Small functions that are the innermost frame of many allocations and
    whose job is allocating (operator new, string/container growth)."""
    inner = collections.Counter()
    for fr, *_ in live.values():
        if fr:
            e = fn.of(fr[0])
            if e is not None:
                inner[e] += 1
    w = set()
    for e, c in inner.most_common(limit):
        i = bisect.bisect_left(fn.entries, e)
        size = fn.ends[i] - e
        if size <= 0x80:
            w.add(e)
    return w


def short(path):
    p = path.lower().replace('/', '\\')
    for cut in ('\\savegame\\', '\\temp\\', 'c:\\cm0304\\'):
        if cut in p:
            q = p.split(cut, 1)[1]
            if cut == '\\temp\\':
                q = q.split('\\', 1)[-1]
            return ('save:' if cut == '\\savegame\\' else '') + q
    return p


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--save', default='222')
    ap.add_argument('--state')
    ap.add_argument('--sites', default=os.path.join(OUT, 'sites-base.pkl'))
    ap.add_argument('--check', action='store_true')
    a = ap.parse_args()
    path = a.state or os.path.join(ROOT, 'copy', 'game-oracle', a.save, 'loaded.state')
    st = load_state(path)
    if a.check:
        print(json.dumps(reverse_check(st), indent=1))
        return
    os.makedirs(OUT, exist_ok=True)
    hm = HeapMap(st).run()
    fn = Functions()
    live = {}
    wrappers = set()
    if os.path.exists(a.sites):
        res = load_state(a.sites)
        live = replay_sites(res['events'])
        wrappers = find_wrappers(live, fn)
    site = {}
    for blk, n in hm.blocks:
        r = live.get(blk)
        if r:
            site[blk] = (site_of(r[0], fn, wrappers), short(r[1]), 'load' if r[2] and r[2][0] else 'boot', r[2])
    with open(os.path.join(OUT, 'blocks.tsv'), 'w') as f:
        f.write('addr\tsize\tcap\tkind\tlabel\tsite\tfile\tphase\n')
        for blk, n in hm.blocks:
            s = site.get(blk, (None, '', ''))
            f.write(f'{blk:08x}\t{n}\t{capacity(n)}\t{hm.kind[blk]}\t{hm.label[blk]}\t'
                    f'{s[0] or 0:08x}\t{s[1]}\t{s[2]}\n')
    lt = hm.label_table()
    with open(os.path.join(OUT, 'labels.tsv'), 'w') as f:
        f.write('label\tcount\tbytes\tcap_bytes\tsizes\n')
        for lab, (c, b, cb, sz) in sorted(lt.items(), key=lambda x: -x[1][2]):
            f.write(f'{lab}\t{c}\t{b}\t{cb}\t' + ','.join(f'{k}x{v}' for k, v in sz.most_common(4)) + '\n')
    et = hm.edge_table()
    with open(os.path.join(OUT, 'edges.tsv'), 'w') as f:
        f.write('src\tfield\tdst\tdst_kind\tcount\n')
        for (s, fld, d, dk), c in sorted(et.items(), key=lambda x: -x[1]):
            f.write(f'{s}\t{fld}\t{d}\t{dk}\t{c}\n')
    with open(os.path.join(OUT, 'roots.tsv'), 'w') as f:
        f.write('data_addr\tlabel\tblock\tsize\n')
        for blk, lst in sorted(hm.roots.items()):
            for d in lst:
                f.write(f'{d:08x}\t{hm.label[blk]}\t{blk:08x}\t{hm.size[blk]}\n')
    by_site = collections.defaultdict(collections.Counter)
    by_file = collections.defaultdict(collections.Counter)
    by_phase = collections.Counter()
    for blk, n in hm.blocks:
        s = site.get(blk)
        if not s:
            continue
        top = hm.label[blk].split('>')[0]
        by_site[s[0]][top] += capacity(n)
        by_file[s[1]][top] += capacity(n)
        by_phase[s[2]] += capacity(n)
    with open(os.path.join(OUT, 'sites.tsv'), 'w') as f:
        f.write('site\tname\tcap_bytes\tlabels\n')
        for e, c in sorted(by_site.items(), key=lambda x: -sum(x[1].values())):
            f.write(f'{e or 0:08x}\t{fn.name(e) if e else "-"}\t{sum(c.values())}\t'
                    + ','.join(f'{k}:{v}' for k, v in c.most_common(6)) + '\n')
    with open(os.path.join(OUT, 'files.tsv'), 'w') as f:
        f.write('file\tcap_bytes\tlabels\n')
        for p, c in sorted(by_file.items(), key=lambda x: -sum(x[1].values())):
            f.write(f'{p or "-"}\t{sum(c.values())}\t' + ','.join(f'{k}:{v}' for k, v in c.most_common(8)) + '\n')
    obj = collections.defaultdict(lambda: [set(), 0, 0, 0, 0])   # class -> sizes, in pools, pools, alone, empty slots
    for blk, n in hm.blocks:
        k = hm.kind[blk]
        if k == 'pool':
            obj['(pool pages)'][2] += 1
            for c, m in hm.elems[blk].items():
                if c == 'free/other':
                    continue
                r = obj[c]
                r[0].add(hm.stride[blk])
                r[1] += m
        elif k == 'array':
            for c, m in hm.elems[blk].items():
                if c in ('empty', 'other'):
                    obj[hm.label[blk][:-2]][4] += m
                    continue
                r = obj[c]
                r[0].add(hm.stride[blk])
                r[1] += m
            obj[hm.label[blk][:-2]][2] += 1
        elif k == 'class':
            r = obj[hm.label[blk]]
            r[0].add(n)
            r[3] += 1
    with open(os.path.join(OUT, 'objects.tsv'), 'w') as f:
        f.write('class\tsizes\tin_pools\tpools\talone\tempty_slots\n')
        for c, r in sorted(obj.items(), key=lambda x: -(x[1][1] + x[1][3])):
            f.write(f'{c}\t{",".join(hex(x) for x in sorted(r[0]))}\t{r[1]}\t{r[2]}\t{r[3]}\t{r[4]}\n')
    kinds = collections.Counter()
    kbytes = collections.Counter()
    for blk, n in hm.blocks:
        kinds[hm.kind[blk]] += 1
        kbytes[hm.kind[blk]] += capacity(n)
    summary = {'state': os.path.relpath(path, ROOT), 'leftovers': hm.leftovers(),
               'pools': {f'{k:#x}': v['pages'] for k, v in sorted(hm.pool_info.items())},
               'pool_used_slots': sum(v['used'] for v in hm.pool_info.values()),
               'pool_free_slots': sum(v['free'] for v in hm.pool_info.values()),
               'kinds': dict(kinds), 'kind_cap_bytes': dict(kbytes),
               'classes': len({hm.label[b] for b in hm.label if hm.kind[b] in ('class', 'array')}),
               'phase_cap_bytes': dict(by_phase), 'wrappers': [f'{w:08x} {fn.name(w)}' for w in sorted(wrappers)],
               'sites_known': len(site)}
    json.dump(summary, open(os.path.join(OUT, 'summary.json'), 'w'), indent=1)
    print(json.dumps(summary, indent=1))


def reverse_check(st):
    """Planted faults must show; the clean state must classify the same twice."""
    vt = vftables()
    hm1 = HeapMap(st, vt).run()
    hm2 = HeapMap(st, vt).run()
    same = hm1.label == hm2.label and hm1.edge_table() == hm2.edge_table()
    # 1. a class block's vftable replaced by another class's: its label changes
    cls_blocks = [b for b in hm1.label if hm1.kind[b] == 'class']
    victim = cls_blocks[len(cls_blocks) // 2]
    other = next(v for v, (c, o) in vt.items() if o == 0 and c != hm1.label[victim] and c == 'DATA_STREAM')
    heap = bytearray(st['mem']['heap'])
    o = victim - HEAP
    heap[o:o + 4] = other.to_bytes(4, 'little')
    # 2. a planted pointer from a wstr block's first word to a class block
    wv = next(b for b in hm1.label if hm1.kind[b] == 'wstr' and hm1.size[b] >= 8 and b not in hm1.out_edges)
    dst = cls_blocks[0]
    heap[wv - HEAP:wv - HEAP + 4] = dst.to_bytes(4, 'little')
    st2 = dict(st)
    st2['mem'] = dict(st['mem'])
    st2['mem']['heap'] = bytes(heap)
    hp = HeapMap(st2, vt).run()
    changed = [b for b in hm1.label if hm1.label[b] != hp.label[b]]
    planted_class = hp.label[victim] == 'DATA_STREAM'
    planted_edge = any(off == 0 and d == dst for off, d, _ in hp.out_edges.get(wv, ()))
    return {'clean_same_twice': same, 'class_plant_seen': planted_class,
            'edge_plant_seen': planted_edge, 'labels_changed_by_plants': len(changed),
            'victim': f'{victim:08x} {hm1.label[victim]}', 'pass': same and planted_class and planted_edge}


if __name__ == '__main__':
    main()
