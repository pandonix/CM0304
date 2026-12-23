"""W1-A: a game state file format both Python and JS read (CMGS).

The Unicorn machine's snapshots (gamevm.GameVM.snapshot, pickled) are
Python-only. W1 rebuilds the loaded heap in JS, so the reference states and
the per-step states of the load (w1a_steps.py) are written in this format,
which src/game/game-state.js reads.

A file is zlib(deflate) of
    b'CMGS'  u32 version (1)  u32 header length  header (JSON, UTF-8)  payload
The header names byte ranges of the payload. One record is either a full
state ("full") or the change from the previous record ("delta"); a full
state is a delta from the empty state, so both are applied the same way:

  regions  {name: [lo, length]} after this record (data, heap, stack, teb);
           a region that grows keeps its bytes and is zero-filled up to the
           new length
  ranges   [[region, offset in region, length, payload offset]]: bytes
           that changed (16-byte granularity)
  sizes    {'reset': bool, 'set': [payload offset, count] of (addr, size)
           u32 pairs, 'del': [payload offset, count] of u32 addrs}: the
           allocator's live blocks and their requested sizes
  free     [[capacity, payload offset, count]] the allocator's free lists,
           in full every record, in list order (the last is reused first)
  brk, live, tick, rand, tm, next_find   allocator and stand-in counters
  files    [[FILE*, path, mode, pos, writing, dirty, payload offset, length]]
           the stand-in's open files with their buffers, in full; payload
           offset -1: the buffer is the one this FILE* had in the previous
           record (a delta does not repeat a 12 MB file held open)
  finds    [[handle, [[name, is_dir, size], ...]]] open _findfirst handles
  vfs      {'set': [[path, payload offset, length]], 'del': [paths],
            'deleted': [...], 'dirs': [...]} the file overlay (written and
           unpacked files); 'deleted' and 'dirs' in full
  meta     free-form (step name, call address, registers...)

Save- and exe-derived: these files live under copy/ only.
"""
import json
import struct
import zlib

MAGIC = b'CMGS'
VERSION = 1
GRAN = 16
REGIONS = ('data', 'heap', 'stack', 'teb')


class Payload:
    def __init__(self):
        self.parts, self.n = [], 0

    def add(self, b):
        off = self.n
        self.parts.append(bytes(b))
        self.n += len(b)
        return off

    def bytes(self):
        return b''.join(self.parts)


def encode(header, payload, level=6):
    h = json.dumps(header, separators=(',', ':')).encode('utf-8')
    raw = MAGIC + struct.pack('<II', VERSION, len(h)) + h + payload.bytes()
    return zlib.compress(raw, level)


def decode(blob):
    raw = zlib.decompress(blob)
    if raw[:4] != MAGIC:
        raise ValueError('not a CMGS file')
    ver, hl = struct.unpack_from('<II', raw, 4)
    if ver != VERSION:
        raise ValueError(f'CMGS version {ver}')
    header = json.loads(raw[12:12 + hl].decode('utf-8'))
    return header, memoryview(raw)[12 + hl:]


def read(path):
    return decode(open(path, 'rb').read())


def write(path, header, payload):
    blob = encode(header, payload)
    open(path, 'wb').write(blob)
    return len(blob)


def diff_ranges(a, b, gran=GRAN, page=4096):
    """[(offset, length)] where b differs from a (a shorter than b counts as
    zeros beyond its end), at `gran`-byte granularity, adjacent runs merged."""
    out = []
    n = len(b)
    la = len(a)
    zero = bytes(page)
    for p in range(0, n, page):
        q = min(p + page, n)
        x = a[p:q] if p < la else b''
        if len(x) < q - p:
            x = x + zero[:q - p - len(x)]
        y = b[p:q]
        if x == y:
            continue
        for k in range(p, q, gran):
            e = min(k + gran, q)
            if x[k - p:e - p] != y[k - p:e - p]:
                if out and out[-1][0] + out[-1][1] == k:
                    out[-1][1] += e - k
                else:
                    out.append([k, e - k])
    return out


def _fields(o):
    if isinstance(o, dict):
        return o['path'], o['mode'], o['pos'], o['writing'], o['dirty'], o['data']
    return o.path, o.mode, o.pos, o.writing, o.dirty, o.data


def _file_rows(files, pay, prev=None):
    rows = []
    for f, o in sorted(files.items()):
        path, mode, pos, writing, dirty, data = _fields(o)
        po = None
        if prev is not None and f in prev and bytes(_fields(prev[f])[5]) == bytes(data):
            po = -1
        rows.append([f, path, mode, pos, bool(writing), bool(dirty), pay.add(data) if po is None else -1, len(data)])
    return rows


def _common(a, b):
    """length of the common beginning of two sequences"""
    lo, hi = 0, min(len(a), len(b))
    if a[:hi] == b[:hi]:
        return hi
    while hi - lo > 1:                    # a[:lo] == b[:lo], a[:hi] != b[:hi]
        mid = (lo + hi) // 2
        if a[lo:mid] == b[lo:mid]:
            lo = mid
        else:
            hi = mid
    return lo


def record(prev, cur, meta=None, lean=False):
    """(header, payload) of the change prev -> cur; prev None gives a full
    record. lean (W2b-REC3): the free lists as a change of prev's ([cap, offset,
    n, keep]: the first `keep` entries of prev's list, then n new ones) and
    vfs deleted/dirs null when unchanged, a changed file as [name, offset, n,
    first, last]: the old one's first and last bytes around n new ones; without it every record carries
    them whole (about 100 KB before compression). Both are gamevm snapshot dicts (or states from apply())."""
    pay = Payload()
    full = prev is None
    h = {'kind': 'full' if full else 'delta', 'meta': meta or {}, 'regions': {}, 'ranges': []}
    for r in REGIONS:
        b = cur['mem'][r]
        h['regions'][r] = [cur.get('bases', BASES)[r], len(b)]
        if full:
            if len(b):
                h['ranges'].append([r, 0, len(b), pay.add(b)])
            continue
        for off, n in diff_ranges(prev['mem'][r], b):
            h['ranges'].append([r, off, n, pay.add(b[off:off + n])])
    sc = cur['sizes']
    if full:
        items = sorted(sc.items())
        dels = []
    else:
        sp = prev['sizes']
        items = sorted((k, v) for k, v in sc.items() if sp.get(k) != v)
        dels = sorted(k for k in sp if k not in sc)
    h['sizes'] = {'reset': full,
                  'set': [pay.add(struct.pack(f'<{2 * len(items)}I', *[x for kv in items for x in kv])), len(items)],
                  'del': [pay.add(struct.pack(f'<{len(dels)}I', *dels)), len(dels)]}
    if lean and not full:
        h['free'] = []
        for cap, lst in sorted(cur['free'].items()):
            if lst:
                old = prev['free'].get(cap) or []
                keep = _common(old, lst)
                h['free'].append([cap, pay.add(struct.pack(f'<{len(lst) - keep}I', *lst[keep:])), len(lst) - keep, keep])
    else:
        h['free'] = [[cap, pay.add(struct.pack(f'<{len(lst)}I', *lst)), len(lst)]
                     for cap, lst in sorted(cur['free'].items()) if lst]
    for k in ('brk', 'live', 'tick', 'rand', 'tm', 'next_find'):
        h[k] = cur[k]
    if 'game' in cur:
        h['game'] = cur['game']
    h['files'] = _file_rows(cur['files'], pay, None if full else prev['files'])
    h['finds'] = [[k, [list(e) for e in v]] for k, v in sorted(cur['finds'].items())]
    ov, de, di = cur['vfs']
    pov = {} if full else prev['vfs'][0]
    h['vfs'] = {'set': [[k, pay.add(v), len(v)] for k, v in sorted(ov.items()) if (full or not lean) and pov.get(k) != v],
                'del': sorted(k for k in pov if k not in ov),
                'deleted': sorted(de), 'dirs': sorted(di)}
    if lean and not full:
        for k, x, y in (('deleted', prev['vfs'][1], de), ('dirs', prev['vfs'][2], di)):
            if set(x) == set(y):
                h['vfs'][k] = None
        h['vfs']['set'] = []
        for k, v in sorted(ov.items()):
            old = pov.get(k)
            if old == v:
                continue
            old = old or b''
            a = _common(old, v)
            z = _common(old[a:][::-1], v[a:][::-1])
            new = v[a:len(v) - z]
            h['vfs']['set'].append([k, pay.add(new), len(new), a, z])
    return h, pay


BASES = {'data': 0x00d09000, 'heap': 0x31000000, 'stack': 0x30000000, 'teb': 0x0efe0000}


def empty():
    return {'mem': {r: bytearray() for r in REGIONS}, 'sizes': {}, 'free': {}, 'brk': BASES['heap'],
            'live': 0, 'tick': 0, 'rand': 0, 'tm': None, 'next_find': 1, 'files': {}, 'finds': {},
            'vfs': ({}, set(), set()), 'bases': dict(BASES)}


def apply(st, h, pay):
    """Apply one record to a state from empty()/apply() (in place)."""
    if h['kind'] == 'full':
        st.clear()
        st.update(empty())
    for r, (lo, n) in h['regions'].items():
        b = st['mem'][r]
        st['bases'][r] = lo
        if len(b) < n:
            b.extend(bytes(n - len(b)))
        elif len(b) > n:
            del b[n:]
    for r, off, n, po in h['ranges']:
        st['mem'][r][off:off + n] = pay[po:po + n]
    s = h['sizes']
    if s['reset']:
        st['sizes'] = {}
    po, k = s['set']
    vals = struct.unpack_from(f'<{2 * k}I', pay, po) if k else ()
    for i in range(k):
        st['sizes'][vals[2 * i]] = vals[2 * i + 1]
    po, k = s['del']
    for a in (struct.unpack_from(f'<{k}I', pay, po) if k else ()):
        del st['sizes'][a]
    of = st.get('free') or {}
    st['free'] = {cap: (of[cap][:keep[0]] if keep and keep[0] else []) + list(struct.unpack_from(f'<{k}I', pay, po))
                  for cap, po, k, *keep in h['free']}
    for k in ('brk', 'live', 'tick', 'rand', 'tm', 'next_find'):
        st[k] = h[k]
    if 'game' in h:
        st['game'] = h['game']
    old = st['files']
    st['files'] = {f: {'path': p, 'mode': m, 'pos': pos, 'writing': w, 'dirty': d,
                       'data': old[f]['data'] if po == -1 else bytes(pay[po:po + n])}
                   for f, p, m, pos, w, d, po, n in h['files']}
    st['finds'] = {k: [tuple(e) for e in v] for k, v in h['finds']}
    ov, ode, odi = st['vfs']
    ov = dict(ov)
    for name, po, n, *k in h['vfs']['set']:
        a, z = k or (0, 0)
        old = ov.get(name, b'')
        ov[name] = old[:a] + bytes(pay[po:po + n]) + old[len(old) - z:]
    for name in h['vfs']['del']:
        ov.pop(name, None)
    de, di = h['vfs']['deleted'], h['vfs']['dirs']
    st['vfs'] = (ov, set(ode if de is None else de), set(odi if di is None else di))
    st['meta'] = h.get('meta', {})
    return st


def as_snapshot(st):
    """A state from apply() in gamevm's snapshot form (bytes regions), for
    heapmap_cmp.compare."""
    out = dict(st)
    out['mem'] = {r: bytes(b) for r, b in st['mem'].items()}
    return out


def same(a, b):
    """Exact equality of two states (gamevm snapshots or apply() states):
    every region byte for byte, the allocator, counters, files and the
    overlay. Returns a list of what differs (empty: same)."""
    bad = []
    for r in REGIONS:
        if bytes(a['mem'][r]) != bytes(b['mem'][r]):
            bad.append(f'mem.{r}')
    if dict(a['sizes']) != dict(b['sizes']):
        bad.append('sizes')
    fa = {k: list(v) for k, v in a['free'].items() if v}
    fb = {k: list(v) for k, v in b['free'].items() if v}
    if fa != fb:
        bad.append('free')
    for k in ('brk', 'live', 'tick', 'rand', 'tm', 'next_find'):
        if a[k] != b[k]:
            bad.append(k)

    def files(s):
        return {f: (o['path'], o['mode'], o['pos'], bool(o['writing']), bool(o['dirty']), bytes(o['data']))
                if isinstance(o, dict) else (o.path, o.mode, o.pos, bool(o.writing), bool(o.dirty), bytes(o.data))
                for f, o in s['files'].items()}
    if files(a) != files(b):
        bad.append('files')
    if {k: [tuple(e) for e in v] for k, v in a['finds'].items()} != \
            {k: [tuple(e) for e in v] for k, v in b['finds'].items()}:
        bad.append('finds')
    va, vb = a['vfs'], b['vfs']
    if dict(va[0]) != dict(vb[0]) or set(va[1]) != set(vb[1]) or set(va[2]) != set(vb[2]):
        bad.append('vfs')
    return bad


def freeze_files(st):
    """Copy the open files' buffers (a snapshot's OpenFile objects are the
    live ones, whose buffers later writes change)."""
    st['files'] = {f: dict(zip(('path', 'mode', 'pos', 'writing', 'dirty', 'data'),
                               _fields(o)[:5] + (bytes(_fields(o)[5]),)))
                   for f, o in st['files'].items()}
    return st
