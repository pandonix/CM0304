"""Compare two game-machine states byte for byte.

A state is GameVM.snapshot(): the image's writable data (.data and .bss)
and the heap up to the allocator's end, plus the allocator's own tables.
The comparison reports, per region, the number of differing bytes and the
first differing ranges, each with the heap block it falls in (start and
requested size), so a difference can be traced to its object.

  diff(a, b)            -> {'equal': bool, 'regions': {...}, 'allocator': [...]}
  digest(s)             -> {region: sha256} (to compare runs in different processes)
"""
import bisect
import hashlib


def _ranges(x, y, limit=20):
    """Differing byte ranges [lo, hi) of two equal-length bytes objects,
    found block by block (fast where they agree)."""
    out = []
    total = 0
    n = len(x)
    step = 1 << 16
    for base in range(0, n, step):
        a, b = x[base:base + step], y[base:base + step]
        if a == b:
            continue
        i = 0
        m = len(a)
        while i < m:
            if a[i] != b[i]:
                j = i
                while j < m and a[j] != b[j]:
                    j += 1
                total += j - i
                if len(out) < limit:
                    out.append((base + i, base + j))
                i = j
            else:
                i += 1
    return total, out


def block_of(sizes_sorted, keys, addr):
    i = bisect.bisect_right(keys, addr) - 1
    if i < 0:
        return None
    start, size = sizes_sorted[i]
    return (start, size) if addr < start + max(size, 1) else None


def diff(a, b, limit=20):
    res = {'equal': True, 'regions': {}, 'allocator': []}
    for name in sorted(set(a['mem']) | set(b['mem'])):
        x, y = a['mem'].get(name, b''), b['mem'].get(name, b'')
        if len(x) != len(y):
            res['equal'] = False
            res['regions'][name] = {'length': (len(x), len(y))}
            k = min(len(x), len(y))
            x, y = x[:k], y[:k]
        total, rngs = _ranges(x, y, limit)
        if total:
            res['equal'] = False
            res['regions'].setdefault(name, {})['bytes'] = total
            res['regions'][name]['ranges'] = rngs
    for key in ('brk', 'live', 'tick', 'rand', 'next_find', 'tm'):
        if a.get(key) != b.get(key):
            res['equal'] = False
            res['allocator'].append((key, a.get(key), b.get(key)))
    if a['sizes'] != b['sizes']:
        res['equal'] = False
        ka, kb = set(a['sizes']), set(b['sizes'])
        res['allocator'].append(('blocks', len(ka), len(kb), len(ka ^ kb),
                                 sum(1 for k in ka & kb if a['sizes'][k] != b['sizes'][k])))
    if a['free'] != b['free']:
        res['equal'] = False
        res['allocator'].append(('free lists differ',))
    if a['vfs'] != b['vfs']:
        res['equal'] = False
        res['allocator'].append(('virtual files differ',))
    return res


def describe(res, a, bases):
    """bases: {region: start address} (GameVM.regions())."""
    lines = []
    if res['equal']:
        return ['states equal']
    items = sorted(a['sizes'].items())
    keys = [k for k, _ in items]
    for name, r in res['regions'].items():
        lines.append(f"{name}: {r.get('bytes', 0)} bytes differ" + (f", length {r['length']}" if 'length' in r else ''))
        base = bases[name]
        for lo, hi in r.get('ranges', []):
            addr = base + lo
            blk = block_of(items, keys, addr) if name == 'heap' else None
            where = f' in block {blk[0]:#x}+{addr - blk[0]:#x} (size {blk[1]:#x})' if blk else ''
            lines.append(f'  {addr:#010x}..{base + hi:#010x}{where}')
    for x in res['allocator']:
        lines.append(f'allocator: {x}')
    return lines


def digest(s):
    out = {name: hashlib.sha256(m).hexdigest() for name, m in sorted(s['mem'].items())}
    h = hashlib.sha256()
    for k in sorted(s['sizes']):
        h.update(k.to_bytes(4, 'little') + s['sizes'][k].to_bytes(4, 'little'))
    out['allocator'] = h.hexdigest()
    out['brk'] = s['brk']
    return out
