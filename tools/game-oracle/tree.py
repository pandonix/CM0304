"""Call tree of the day loop, depth-limited: static call edges of the 4.1.5
export (calls.tsv) kept only where both ends ran in the traced day
(copy/game-oracle/<save>/calls.tsv). Indirect calls (virtual slots) are not
in the static edges; the process handlers are listed as their own roots.

  copy/venv-oracle/bin/python -I tools/game-oracle/tree.py --save 222 <root hex> [--depth 3] [--min 1]
"""
import argparse
import collections
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
EXPORT = os.path.join(ROOT, 'copy', 're', 'cm0304-4.1.5-chs', 'export')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('roots', nargs='+')
    ap.add_argument('--save', default='222')
    ap.add_argument('--depth', type=int, default=3)
    ap.add_argument('--min', type=int, default=1, help='hide callees entered fewer times')
    a = ap.parse_args()
    ran = {}
    for line in open(os.path.join(ROOT, 'copy', 'game-oracle', a.save, 'calls.tsv')):
        f = line.rstrip('\n').split('\t')
        if f[0] == 'entry':
            continue
        ran[int(f[0], 16)] = (f[1], int(f[2]), int(f[3]))
    edges = collections.defaultdict(list)
    for line in open(os.path.join(EXPORT, 'calls.tsv')):
        f = line.rstrip('\n').split('\t')
        if f[0] == 'caller':
            continue
        try:
            x, y = int(f[0], 16), int(f[1], 16)
        except ValueError:
            continue
        if x in ran and y in ran and y not in edges[x]:
            edges[x].append(y)

    def show(x, d, seen):
        name, size, n = ran.get(x, ('?', 0, 0))
        print(f"{'  ' * d}{x:08x} {name} ({size} B, {n}x)")
        if d >= a.depth or x in seen:
            return
        for y in sorted(edges[x], key=lambda y: -ran[y][2]):
            if ran[y][2] >= a.min:
                show(y, d + 1, seen | {x})
    for r in a.roots:
        show(int(r, 16), 0, set())


if __name__ == '__main__':
    main()
