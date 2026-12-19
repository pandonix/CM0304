"""W1-MAP: compare two game states block by block, with the fill rules a
JS rebuild of the loaded heap will be held to.

Rules (see docs/game-heap.md):
  * the live block lists must agree (same addresses, same requested sizes);
  * inside a live block every byte counts (fields, padding, everything);
  * the slack between a block's requested size and its capacity must be
    the same on both sides, byte for byte (W2-SLK: a realloc that shrinks
    within the same capacity keeps the old tail bytes). slack_differs
    counts the blocks whose slack differs (one `first` line each);
    slack_nonzero [a, b] counts the blocks with nonzero slack per side, for
    information only (not part of `equal`);
  * freed blocks are dead: their old contents are not compared (reported
    as a count only);
  * the exe's .data is compared byte for byte, apart from the ranges given
    with --ignore-data (lo:hi, hex), e.g. the C runtime's own data.

Differences are grouped by the block's label from heapmap.py (class, pool
slot class, or pointer-graph label), with the field offset inside the
object, so a mismatch reads as "CLUB +0x5c: 1443 blocks".

When the two heaps hold the same blocks at different addresses (another
allocator, or an outside input that changed a buffer size), pair_blocks()
pairs them by allocation order from two heapmap_sites.py runs and
compare_relocated() compares with pointers translated through the pairing.

  copy/venv-oracle/bin/python -I tools/game-oracle/heapmap_cmp.py A.state B.state [--ignore-data lo:hi ...]
  copy/venv-oracle/bin/python -I tools/game-oracle/heapmap_cmp.py --check   (reverse check on loaded.state)
"""
import argparse
import collections
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import heapmap                     # noqa: E402
from heapmap import HEAP, DATA_LO, capacity   # noqa: E402


def compare(a, b, ignore_data=(), hm=None, limit=40):
    """a, b: snapshot dicts. hm: a HeapMap of a (built if not given)."""
    res = {'blocks_only_a': 0, 'blocks_only_b': 0, 'size_differs': 0, 'live_bytes': 0,
           'slack_nonzero': [0, 0], 'slack_differs': 0, 'dead_bytes_differ': 0, 'data_bytes': 0, 'by_label': {}, 'first': []}
    sa, sb = a['sizes'], b['sizes']
    ka, kb = set(sa), set(sb)
    res['blocks_only_a'] = len(ka - kb)
    res['blocks_only_b'] = len(kb - ka)
    ha, hb = a['mem']['heap'], b['mem']['heap']
    hm = hm or heapmap.HeapMap(a).run()
    by = collections.defaultdict(lambda: [0, set(), collections.Counter()])
    for blk in sorted(ka & kb):
        n = sa[blk]
        if sb[blk] != n:
            res['size_differs'] += 1
            continue
        o = blk - HEAP
        x, y = ha[o:o + n], hb[o:o + n] if o + n <= len(hb) else b''
        if x != y:
            for i in range(n):
                if i >= len(y) or x[i] != y[i]:
                    res['live_bytes'] += 1
                    lab = hm.label.get(blk, '?')
                    off = i
                    if hm.kind.get(blk) == 'pool':
                        lab = hm.slot_class(blk, i)
                        off = i % hm.stride[blk]
                    elif hm.kind.get(blk) == 'array':
                        off = i % hm.stride[blk]
                    r = by[lab]
                    r[0] += 1
                    r[1].add(blk)
                    r[2][off & ~3] += 1
                    if len(res['first']) < limit:
                        res['first'].append(f'{blk + i:#010x} {lab} +{off:#x}: {x[i]:02x} != {y[i] if i < len(y) else -1:02x}')
        c = capacity(n)
        for k, h in ((0, ha), (1, hb)):
            t = h[o + n:o + c]
            if t.count(0) != len(t):
                res['slack_nonzero'][k] += 1
        ta, tb = ha[o + n:o + c], hb[o + n:o + c]
        if ta != tb:
            j = next((i for i in range(min(len(ta), len(tb))) if ta[i] != tb[i]), min(len(ta), len(tb)))
            res['slack_differs'] += 1
            if len(res['first']) < limit:
                xs = ta[j] if j < len(ta) else -1
                ys = tb[j] if j < len(tb) else -1
                res['first'].append(f"{blk + n + j:#010x} {hm.label.get(blk, '?')} slack +{n + j:#x}: {xs:02x} != {ys:02x}")
    dead = set()
    for s in (a, b):
        for cap, lst in s['free'].items():
            for p in lst:
                dead.add((p, cap))
    for p, cap in dead:
        o = p - HEAP
        if ha[o:o + cap] != hb[o:o + cap]:
            res['dead_bytes_differ'] += 1
    da, db = a['mem']['data'], b['mem']['data']
    skip = [(lo - DATA_LO, hi - DATA_LO) for lo, hi in ignore_data]
    if da != db:
        for i in range(min(len(da), len(db))):
            if da[i] != db[i] and not any(lo <= i < hi for lo, hi in skip):
                res['data_bytes'] += 1
                if len(res['first']) < limit:
                    res['first'].append(f'.data {DATA_LO + i:#010x}: {da[i]:02x} != {db[i]:02x}')
    res['by_label'] = {k: {'bytes': v[0], 'blocks': len(v[1]),
                           'fields': ','.join(f'+{f:#x}:{c}' for f, c in sorted(v[2].items())[:12])}
                       for k, v in sorted(by.items(), key=lambda x: -x[1][0])}
    res['equal'] = not (res['blocks_only_a'] or res['blocks_only_b'] or res['size_differs'] or res['live_bytes']
                        or res['slack_differs'] or res['data_bytes'])
    return res


def pair_blocks(ev_a, ev_b):
    """Live block pairs (addr in a -> addr in b) from two allocation-site
    runs (heapmap_sites.py events) that made the same allocations in the
    same order, possibly at different addresses."""
    live = {}
    back = {}
    for x, y in zip(ev_a, ev_b):
        if x[0] != y[0]:
            raise ValueError(f'event kinds differ: {x[0]} {y[0]}')
        if x[0] == 'a':
            live[x[1]] = y[1]
        elif x[0] == 'f':
            live.pop(x[1], None)
        elif x[0] == 'r':
            q = live.pop(x[1], None) if x[1] else None
            if x[2]:
                live[x[2]] = y[2]
    return live


def compare_relocated(a, b, pairs, hm=None, limit=40):
    """Like compare, for two states whose heaps hold the same blocks at
    different addresses: block a -> pairs[a]; a word that differs counts
    as equal when it is a heap pointer in a whose translation (target
    block's pair + same offset) is the word in b. Returns the per-label
    differences that remain."""
    hm = hm or heapmap.HeapMap(a).run()
    ha, hb = a['mem']['heap'], b['mem']['heap']
    starts = hm.starts
    res = {'pairs': len(pairs), 'unpaired': 0, 'size_differs': 0, 'pointer_words_translated': 0,
           'live_bytes': 0, 'by_label': {}, 'first': []}
    by = collections.defaultdict(lambda: [0, set(), collections.Counter()])

    def translate(v):
        t = hm.target(v)
        if t and t[0] in pairs:
            return (pairs[t[0]] + t[1]) & 0xffffffff
        return None
    for blk, n in hm.blocks:
        q = pairs.get(blk)
        if q is None:
            res['unpaired'] += 1
            continue
        if b['sizes'].get(q) != n:
            res['size_differs'] += 1
            continue
        oa, ob = blk - HEAP, q - HEAP
        x, y = ha[oa:oa + n], hb[ob:ob + n]
        if x == y:
            continue
        i = 0
        while i < n:
            if x[i] == y[i]:
                i += 1
                continue
            hit = None
            # a pointer may sit at any byte offset (some records are packed)
            for k in range(max(0, i - 3), i + 1):
                if k + 4 <= n:
                    va = int.from_bytes(x[k:k + 4], 'little')
                    vb = int.from_bytes(y[k:k + 4], 'little')
                    if va != vb and translate(va) == vb:
                        hit = k
                        break
            if hit is not None:
                res['pointer_words_translated'] += 1
                i = hit + 4
                continue
            res['live_bytes'] += 1
            lab, off = hm.label.get(blk, '?'), i
            if hm.kind.get(blk) == 'pool':
                lab, off = hm.slot_class(blk, i), i % hm.stride[blk]
            elif hm.kind.get(blk) == 'array':
                off = i % hm.stride[blk]
            r = by[lab]
            r[0] += 1
            r[1].add(blk)
            r[2][off & ~3] += 1
            if len(res['first']) < limit:
                res['first'].append(f'{blk + i:#010x}->{q + i:#010x} {lab} +{off:#x}: {x[i]:02x} != {y[i]:02x}')
            i += 1
    da, db = a['mem']['data'], b['mem']['data']
    data_diff = []
    for k in range(0, min(len(da), len(db)) - 3, 4):
        if da[k:k + 4] != db[k:k + 4]:
            va, vb = int.from_bytes(da[k:k + 4], 'little'), int.from_bytes(db[k:k + 4], 'little')
            if translate(va) == vb:
                res['pointer_words_translated'] += 1
                continue
            data_diff.append(DATA_LO + k)
    res['data_words'] = len(data_diff)
    res['data_first'] = [f'{d:#010x}' for d in data_diff[:limit]]
    res['by_label'] = {k: {'bytes': v[0], 'blocks': len(v[1]),
                           'fields': ','.join(f'+{f:#x}:{c}' for f, c in sorted(v[2].items())[:12])}
                       for k, v in sorted(by.items(), key=lambda x: -x[1][0])}
    return res


def reverse_check(st):
    """Planted: one byte in a CLUB slot, one in a freed block, one in a
    slack tail, one in .data. Expected: the CLUB byte, the slack and the
    .data byte reported (the CLUB one under CLUB with its field offset),
    the freed byte counted as dead only. Clean state: equal. The same
    nonzero slack byte planted on both sides: equal (slack_differs 0,
    slack_nonzero [1, 1])."""
    hm = heapmap.HeapMap(st).run()
    clean = compare(st, st, hm=hm)
    heap = bytearray(st['mem']['heap'])
    data = bytearray(st['mem']['data'])
    club_page = next(b for b in hm.label if hm.kind[b] == 'pool' and hm.stride[b] == 0x138)
    club = next(club_page + k for k in range(0, hm.size[club_page], 0x138) if hm.slot_class(club_page, k) == 'CLUB')
    heap[club + 0x5c - HEAP] ^= 0x40
    cap, lst = next((c, l) for c, l in st['free'].items() if l)
    heap[lst[0] + 4 - HEAP] ^= 0x01
    slack_blk = next(b for b, n in hm.blocks if capacity(n) > n and hm.kind[b] == 'class')
    heap[slack_blk + hm.size[slack_blk] - HEAP] ^= 0x02
    data[0x00d54ec8 + 0xd4 - DATA_LO] ^= 0x01
    b = dict(st)
    b['mem'] = dict(st['mem'])
    b['mem']['heap'], b['mem']['data'] = bytes(heap), bytes(data)
    r = compare(st, b, hm=hm)
    ok = (clean['equal'] and not r['equal'] and r['live_bytes'] == 1 and r['by_label'].get('CLUB', {}).get('fields') == '+0x5c:1'
          and r['slack_nonzero'] == [0, 1] and r['slack_differs'] == 1 and r['dead_bytes_differ'] == 1
          and r['data_bytes'] == 1)
    # the same slack on both sides (W2-SLK rule 3): equal
    hs = bytearray(st['mem']['heap'])
    hs[slack_blk + hm.size[slack_blk] - HEAP] ^= 0x02
    s2 = dict(st)
    s2['mem'] = dict(st['mem'])
    s2['mem']['heap'] = bytes(hs)
    rs = compare(s2, s2, hm=hm)
    ok_same = rs['equal'] and rs['slack_differs'] == 0 and rs['slack_nonzero'] == [1, 1]
    ok = ok and ok_same
    # relocated comparison: identity pairing; a FULL_CONTRACT's club pointer
    # (+8) moved to the next CLUB slot and one byte at +0x30 changed must
    # show as 3 bytes under FULL_CONTRACT; the clean state as 0.
    ident = {k: k for k in st['sizes']}
    rc = compare_relocated(st, st, ident, hm=hm)
    h2 = bytearray(st['mem']['heap'])
    fc = next(x for x in hm.label if hm.label[x] == 'FULL_CONTRACT')
    o = fc - HEAP + 8
    v = int.from_bytes(h2[o:o + 4], 'little')
    h2[o:o + 4] = (v + 0x138).to_bytes(4, 'little')
    h2[fc - HEAP + 0x30] ^= 1
    b2 = dict(st)
    b2['mem'] = dict(st['mem'])
    b2['mem']['heap'] = bytes(h2)
    rr = compare_relocated(st, b2, ident, hm=hm)
    ok_rel = rc['live_bytes'] == 0 and rr['live_bytes'] == 3 and list(rr['by_label']) == ['FULL_CONTRACT']
    ok = ok and ok_rel
    return {'clean_equal': clean['equal'], 'same_slack_equal': ok_same, 'relocated_clean': rc['live_bytes'], 'relocated_planted': rr['by_label'],
            'planted': {k: r[k] for k in ('live_bytes', 'slack_nonzero', 'slack_differs', 'dead_bytes_differ',
                                                                              'data_bytes', 'by_label', 'first')},
            'pass': ok}


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('a', nargs='?')
    ap.add_argument('b', nargs='?')
    ap.add_argument('--ignore-data', nargs='*', default=[])
    ap.add_argument('--check', action='store_true')
    ap.add_argument('--out')
    x = ap.parse_args()
    if x.check:
        st = heapmap.load_state(os.path.join(heapmap.ROOT, 'copy', 'game-oracle', '222', 'loaded.state'))
        print(json.dumps(reverse_check(st), indent=1))
        return
    a, b = heapmap.load_state(x.a), heapmap.load_state(x.b)
    ign = [tuple(int(v, 16) for v in s.split(':')) for s in x.ignore_data]
    r = compare(a, b, ign)
    if x.out:
        json.dump(r, open(x.out, 'w'), indent=1)
    print(json.dumps(r, indent=1))


if __name__ == '__main__':
    main()
