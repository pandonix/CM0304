"""Progress of W2c (new game, first season, season change, client stand-in, line-up), from w2c-progress.tsv.

Read-only. 口径:
  - The weight of an item is its working hours: actual for what is done, an
    estimate for what is not (column basis). An estimate that changes moves
    the percentage; the output says how much of the weight is estimated.
  - An item counts by done/total. An item that cannot be counted is 0 until it
    is finished (0/1), whatever is under way.
  - Days count only in one unbroken chain of days the original confirmed, from
    the first day of the item on; days confirmed after a gap or a difference
    are shown, not counted. They are read from copy/game-oracle/w2c/confirm/
    (check_days.sh tables; the last row of a day counts); without copy/ the
    ledger's own `done` is used, and the output says so.
  - Two totals: with everything verified, and with committed items only.
  - The user's own check of the human manager's part (G11) is not in the
    percentage: W2c is 100 % when it can be handed over for that.

  python3 -I tools/game-oracle/w2c_progress.py [--confirm DIR] [--ledger FILE]
"""
import argparse
import glob
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
STAGES = (('new-game', '新建存档'), ('season', '第一个赛季'), ('change', '换季到年底'), ('stand-in', '客户端替身'), ('line-up', '排阵'))
HEAD = ['stage', 'item', 'hours', 'basis', 'done', 'total', 'state', 'evidence']


def ordinal(name):
    """'179-2004' -> a running number; the game counts days from 0"""
    d, y = map(int, name.split('-'))
    return d + sum(366 if k % 4 == 0 else 365 for k in range(2003, y))


def confirmed(folder):
    """{day number: result}, the last row of each day; files in name order"""
    out = {}
    for p in sorted(glob.glob(os.path.join(folder, '*.tsv'))):
        with open(p, encoding='utf-8') as f:
            for line in f:
                c = line.rstrip('\n').split('\t')
                if len(c) > 5 and re.fullmatch(r'\d{3}-\d{4}', c[0]):
                    out[ordinal(c[0])] = c[5]
    return out


def chain(days, first, last):
    """(length of the unbroken chain from first, confirmed days after it)"""
    n = first
    while n <= last and days.get(n) == 'same':
        n += 1
    return n - first, sum(days.get(k) == 'same' for k in range(n, last + 1))


def load(path, folder):
    rows = []
    days = confirmed(folder)
    with open(path, encoding='utf-8') as f:
        lines = [x.rstrip('\n') for x in f if x.strip() and not x.startswith('#')]
    if lines[0].split('\t') != HEAD:
        raise SystemExit(f'{path}: unexpected columns')
    for x in lines[1:]:
        r = dict(zip(HEAD, (x + '\t' * 8).split('\t')))
        if r['stage'] not in dict(STAGES) or r['state'] not in ('committed', 'verified', 'open') or r['basis'] not in ('actual', 'estimate'):
            raise SystemExit(f'{path}: bad row: {x}')
        r['hours'], r['done'], r['more'] = float(r['hours']), int(r['done']), 0
        m = re.fullmatch(r'days:(\S+)\.\.(\S+)', r['total'])
        if m:
            a, b = ordinal(m[1]), ordinal(m[2])
            r['total'] = b - a + 1
            if days:
                r['done'], r['more'] = chain(days, a, b)
        else:
            r['total'] = int(r['total'])
        if not 0 <= r['done'] <= r['total']:
            raise SystemExit(f'{path}: done outside 0..total: {x}')
        r['part'] = r['done'] / r['total']
        rows.append(r)
    return rows, bool(days)


def share(rows, committed=False):
    h = sum(r['hours'] for r in rows)
    return 100 * sum(r['hours'] * r['part'] for r in rows if not committed or r['state'] == 'committed') / h


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--ledger', default=os.path.join(HERE, 'w2c-progress.tsv'))
    ap.add_argument('--confirm', default=os.path.join(ROOT, 'copy', 'game-oracle', 'w2c', 'confirm'))
    a = ap.parse_args()
    rows, live = load(a.ledger, a.confirm)
    total = sum(r['hours'] for r in rows)
    print('分项\t权重\t完成\t其中已提交')
    for key, name in STAGES:
        g = [r for r in rows if r['stage'] == key]
        print(f"{name}\t{100 * sum(r['hours'] for r in g) / total:.0f}%\t{share(g):.0f}%\t{share(g, True):.0f}%")
    print(f'W2c 合计\t100%\t{share(rows):.1f}%\t{share(rows, True):.1f}%')
    est = sum(r['hours'] for r in rows if r['basis'] == 'estimate')
    print(f'权重共 {total:.0f} 小时，其中 {est:.0f} 小时（{100 * est / total:.0f}%）是估计；'
          f"不加权的五项平均 {sum(share([r for r in rows if r['stage'] == k]) for k, _ in STAGES) / len(STAGES):.0f}%")
    if not live:
        print('没有 copy/ 里的逐日记录，天数用台账里手记的值')
    print('\n明细')
    for r in rows:
        more = f"（另有 {r['more']} 天已单独核对，不计）" if r['more'] else ''
        print(f"{dict(STAGES)[r['stage']]}\t{r['item']}\t{r['done']}/{r['total']}\t{r['hours']:g} h {'实际' if r['basis'] == 'actual' else '估计'}\t{r['state']}{more}")


if __name__ == '__main__':
    main()
