"""Count streams and stream-hours by phase from 分路记录.md, as used in
比赛模块迭代开发总结.md §5.1.

    python3 -I plan/比赛模块/scripts/stream_hours.py

Hours are start-to-hand-back and include time spent waiting.
"""
import collections, os, re

RECORD = os.path.join(os.path.dirname(__file__), '..', '分路记录.md')


def main():
    rows = [l.split('|') for l in open(RECORD, encoding='utf-8') if re.match(r'\| \d+ \|', l)]
    by = collections.defaultdict(lambda: [0, 0.0])
    relay = 0
    for r in rows:
        phase, hours, status = r[2].strip(), float(r[7]), r[8]
        by[phase][0] += 1
        by[phase][1] += hours
        relay += '交回' in status
    for phase, (n, h) in by.items():
        print(f'{phase:<30}{n:>4}{h:>8.1f}')
    print(f'{"合计":<30}{len(rows):>4}{sum(h for _, h in by.values()):>8.1f}')
    print('handed back unfinished (relayed):', relay)


if __name__ == '__main__':
    main()
