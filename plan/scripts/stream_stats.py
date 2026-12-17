#!/usr/bin/env python3
"""Project-wide stream and commit statistics for plan/CM0304 项目迭代总结.md.

    python3 -I plan/scripts/stream_stats.py

Reads plan/比赛模块/分路记录.md (every stream of the project, match module
and phase one) and git history. Prints, per phase (the record's 阶段
column, grouped as below): streams, finished / open, stream-hours
(start to hand-back, waiting included), relays (handed back unfinished);
then commits per day. Hours of open rows are not counted.
"""
import collections
import os
import re
import subprocess

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
RECORD = os.path.join(ROOT, 'plan', '比赛模块', '分路记录.md')


def group(phase):
    """Report-level phase of a record row's 阶段 column."""
    p = phase.strip()
    if p.startswith('第一阶段 W0'):
        return '第一阶段 W0 可行性门'
    m = re.match(r'第一阶段 W1 (.+?)(（.*）)?$', p)
    if m:
        return '第一阶段 W1 数据导入'
    if p.startswith('第一阶段'):
        return '第一阶段 ' + p.split()[1]
    if re.match(r'P[4-9]|P10', p):
        return '比赛模块收尾 ' + p.split()[0]
    return '比赛模块 ' + p


def main():
    rows = [l.split('|') for l in open(RECORD, encoding='utf-8') if re.match(r'\| \d+ \|', l)]
    by = collections.OrderedDict()
    for r in rows:
        g = group(r[2])
        v = by.setdefault(g, collections.Counter())
        v['n'] += 1
        end = r[6].strip()
        m = re.search(r'[\d.]+', r[7] or '')
        if end and m:
            v['done'] += 1
            v['h'] += float(m.group())
        else:
            v['open'] += 1
        st = r[8]
        v['relay'] += bool(re.search(r'交回|部分完成|未完成|接力', st)) and '完成（' not in st[:8]
    print(f'{"phase":<28}{"n":>5}{"done":>6}{"open":>6}{"hours":>9}{"relay":>7}')
    tot = collections.Counter()
    for g, v in by.items():
        tot.update(v)
        print(f'{g:<28}{v["n"]:>5}{v["done"]:>6}{v["open"]:>6}{v["h"]:>9.1f}{v["relay"]:>7}')
    print(f'{"合计":<28}{tot["n"]:>5}{tot["done"]:>6}{tot["open"]:>6}{tot["h"]:>9.1f}{tot["relay"]:>7}')
    out = subprocess.run(['git', '-C', ROOT, 'log', '--format=%ad', '--date=format:%Y-%m-%d'],
                         capture_output=True, text=True).stdout.split()
    c = collections.Counter(out)
    print('\ncommits per day:')
    for d in sorted(c):
        print(f'  {d} {c[d]}')
    print(f'  total {len(out)}')


if __name__ == '__main__':
    main()
