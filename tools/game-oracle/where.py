"""Function (entry, name, size) containing each address, from the 4.1.5 export.

  copy/venv-oracle/bin/python -I tools/game-oracle/where.py 0x522ac2 0x78cee3 ...
"""
import bisect
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
FUNCS = os.path.join(ROOT, 'copy', 're', 'cm0304-4.1.5-chs', 'export', 'functions.tsv')
_T = None


def table():
    global _T
    if _T is None:
        rows = []
        for line in open(FUNCS, encoding='utf-8'):
            f = line.rstrip('\n').split('\t')
            if f[0] == 'entry':
                continue
            rows.append((int(f[0], 16), f[1], int(f[2])))
        rows.sort()
        _T = ([r[0] for r in rows], rows)
    return _T


def where(a):
    keys, rows = table()
    i = bisect.bisect_right(keys, a) - 1
    if i < 0:
        return None
    e, name, n = rows[i]
    return (e, name, n) if a < e + max(n, 1) else (e, name + '?', n)


if __name__ == '__main__':
    for s in sys.argv[1:]:
        a = int(s, 16)
        w = where(a)
        print(f'{a:08x}', f'{w[0]:08x} {w[1]} {w[2]}' if w else '-')
