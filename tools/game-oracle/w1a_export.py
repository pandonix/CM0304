"""W1-A: Python-side inputs of the JS whole-game memory tests, in forms JS
reads (CMGS containers, gstate.py). Nothing of the original runs here.

Writes copy/game-oracle/w1a/ (save- and exe-derived, gitignored):
  loaded-<save>.cmgs     loaded.state as one full record
  boot.cmgs              heapmap/boot.state as one full record
  alloc-<save>.cmgs      the allocation events of heapmap/sites-base.pkl
                         (start-up and load, ~224k): u32 quads
                         (0 alloc: addr, size; 1 free: addr; 2 realloc:
                         old, new, size), in order; header: count, the end
                         state's brk
  labels-<save>.cmgs     heapmap.py's labels of loaded.state per live block:
                         names[], u32 quads (addr, name index, kind, stride)
                         and per pool page the class of each slot (u16
                         name indices)
  planted-<save>.cmgs    loaded.state with planted faults (a delta record
                         from loaded-<save>.cmgs), and
  planted-<save>-py.json heapmap_cmp.compare(loaded, planted): the Python
                         comparator's report, which the JS comparator must
                         reproduce

  copy/venv-oracle/bin/python -I tools/game-oracle/w1a_export.py --save 222
"""
import argparse
import json
import os
import pickle
import struct
import sys
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import gstate                     # noqa: E402
import heapmap                    # noqa: E402
import heapmap_cmp                # noqa: E402
from heapmap import HEAP, DATA_LO, capacity   # noqa: E402

GO = os.path.join(heapmap.ROOT, 'copy', 'game-oracle')
OUT = os.path.join(GO, 'w1a')
KIND = {'class': 0, 'array': 1, 'pool': 2}


def export_alloc(save):
    res = pickle.loads(zlib.decompress(open(os.path.join(heapmap.OUT, 'sites-base.pkl'), 'rb').read()))
    q = []
    n = 0
    for e in res['events']:
        if e[0] == 'a':
            q += (0, e[1], e[2], 0)
        elif e[0] == 'f':
            q += (1, e[1], 0, 0)
        elif e[0] == 'r':
            q += (2, e[1], e[2], e[3])
        else:
            continue
        n += 1
    pay = gstate.Payload()
    off = pay.add(struct.pack(f'<{len(q)}I', *[x & 0xffffffff for x in q]))
    h = {'kind': 'alloc-events', 'count': n, 'events': [off, n], 'same_as_loaded': res.get('same_as_loaded')}
    gstate.write(os.path.join(OUT, f'alloc-{save}.cmgs'), h, pay)
    return n


def export_labels(st, save, hm):
    names = {}

    def ix(s):
        if s not in names:
            names[s] = len(names)
        return names[s]
    quads = []
    slots = []
    pages = []
    for a, n in hm.blocks:
        kind = hm.kind.get(a)
        quads += (a, ix(hm.label.get(a, '?')), KIND.get(kind, 3), hm.stride.get(a, 0))
        if kind == 'pool':
            s = hm.stride[a]
            pages.append([a, len(slots), (n + s - 1) // s])
            for k in range(0, n, s):
                slots.append(ix(hm.slot_class(a, k)))
    pay = gstate.Payload()
    h = {'kind': 'labels', 'names': sorted(names, key=names.get),
         'blocks': [pay.add(struct.pack(f'<{len(quads)}I', *quads)), len(quads) // 4],
         'slots': [pay.add(struct.pack(f'<{len(slots)}H', *slots)), len(slots)], 'pages': pages}
    gstate.write(os.path.join(OUT, f'labels-{save}.cmgs'), h, pay)
    return len(quads) // 4


def planted(st, hm):
    """loaded.state with: a CLUB pool slot +0x5c byte, a FULL_CONTRACT +0x30
    byte, a slack byte, a freed block's byte, a .data byte, and one
    STADIUM_CHOICE block missing from the live list (freed)."""
    heap = bytearray(st['mem']['heap'])
    data = bytearray(st['mem']['data'])
    club_page = next(b for b in hm.label if hm.kind[b] == 'pool' and hm.stride[b] == 0x138)
    club = next(club_page + k for k in range(0, hm.size[club_page], 0x138) if hm.slot_class(club_page, k) == 'CLUB')
    heap[club + 0x5c - HEAP] ^= 0x40
    fc = next(x for x in sorted(hm.label) if hm.label[x] == 'FULL_CONTRACT')
    heap[fc + 0x30 - HEAP] ^= 0x01
    cap, lst = next((c, lst) for c, lst in sorted(st['free'].items()) if lst)
    heap[lst[0] + 4 - HEAP] ^= 0x01
    slack_blk = next(b for b, n in hm.blocks if capacity(n) > n and hm.kind[b] == 'class' and b != fc)
    heap[slack_blk + hm.size[slack_blk] - HEAP] ^= 0x02
    data[0x00d54ec8 + 0xd4 - DATA_LO] ^= 0x01
    gone = next(x for x in sorted(hm.label) if hm.label[x] == 'STADIUM_CHOICE')
    b = dict(st)
    b['mem'] = dict(st['mem'])
    b['mem']['heap'], b['mem']['data'] = bytes(heap), bytes(data)
    b['sizes'] = dict(st['sizes'])
    n = b['sizes'].pop(gone)
    b['free'] = {k: list(v) for k, v in st['free'].items()}
    b['free'].setdefault(capacity(n), []).append(gone)
    where = {'club': club, 'full_contract': fc, 'free': lst[0], 'slack_block': slack_blk,
             'data': 0x00d54ec8 + 0xd4, 'missing': gone}
    return b, where


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--save', default='222')
    a = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    st = heapmap.load_state(os.path.join(GO, a.save, 'loaded.state'))
    out = {}
    h, pay = gstate.record(None, st, {'source': f'{a.save}/loaded.state'})
    out['loaded_bytes'] = gstate.write(os.path.join(OUT, f'loaded-{a.save}.cmgs'), h, pay)
    bst = heapmap.load_state(os.path.join(heapmap.OUT, 'boot.state'))
    h, pay = gstate.record(None, bst, {'source': 'heapmap/boot.state'})
    out['boot_bytes'] = gstate.write(os.path.join(OUT, 'boot.cmgs'), h, pay)
    del bst
    out['alloc_events'] = export_alloc(a.save)
    hm = heapmap.HeapMap(st).run()
    out['label_blocks'] = export_labels(st, a.save, hm)
    b, where = planted(st, hm)
    h, pay = gstate.record(st, b, {'planted': where})
    gstate.write(os.path.join(OUT, f'planted-{a.save}.cmgs'), h, pay)
    r = heapmap_cmp.compare(st, b, hm=hm)
    clean = heapmap_cmp.compare(st, st, hm=hm)
    json.dump({'where': where, 'result': r, 'clean_equal': clean['equal']},
              open(os.path.join(OUT, f'planted-{a.save}-py.json'), 'w'), indent=1)
    out['planted_equal'] = r['equal']
    out['planted_by_label'] = r['by_label']
    out['clean_equal'] = clean['equal']
    print(json.dumps(out, indent=1))


if __name__ == '__main__':
    main()
