"""W1-S: are two step-snapshot directories the same records?

Compares record by record: the decoded header (meta, ranges, allocator,
counters, files) and the payload bytes; and the index.json records
without the file sizes. Used to show that w1s_steps.py's range hooks write
the same records as w1a_steps.py's per-address hooks (save 222).

  copy/venv-oracle/bin/python -I tools/game-oracle/w1s_same.py DIR_A DIR_B
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import gstate                     # noqa: E402


def main():
    a, b = sys.argv[1:3]
    fa = sorted(x for x in os.listdir(a) if x.endswith('.cmgs'))
    fb = sorted(x for x in os.listdir(b) if x.endswith('.cmgs'))
    out = {'records': [len(fa), len(fb)], 'differ': []}
    for x in sorted(set(fa) | set(fb)):
        if x not in fa or x not in fb:
            out['differ'].append([x, 'missing'])
            continue
        ha, pa = gstate.read(os.path.join(a, x))
        hb, pb = gstate.read(os.path.join(b, x))
        if ha != hb:
            keys = sorted(k for k in set(ha) | set(hb) if ha.get(k) != hb.get(k))
            out['differ'].append([x, 'header', keys])
        elif bytes(pa) != bytes(pb):
            out['differ'].append([x, 'payload'])
    ia = json.load(open(os.path.join(a, 'index.json')))['records']
    ib = json.load(open(os.path.join(b, 'index.json')))['records']
    drop = ('file_bytes',)
    strip = lambda r: {k: v for k, v in r.items() if k not in drop}
    out['index_differ'] = [k for k, (x, y) in enumerate(zip(ia, ib)) if strip(x) != strip(y)]
    out['same'] = not out['differ'] and not out['index_differ'] and len(ia) == len(ib)
    print(json.dumps(out, indent=1))


if __name__ == '__main__':
    main()
