#!/usr/bin/env python3
"""Token ledger for the CM0304 project.

Scans every Claude Code transcript of this project (main sessions and their
subagents), counts each model call once, and merges the totals into a
durable ledger. Claude Code deletes old transcripts, so the ledger, not the
transcripts, is the record: rows whose transcript is gone are kept as they
were.

    python3 -I .claude/skills/cm0304-token-ledger/scripts/token_ledger.py [--quiet]

Writes (all under plan/token消耗/):
    token-ledger.tsv   one row per transcript (session or subagent)
    token-daily.tsv    per day, main vs subagents
    README.md          summary: totals, per session, per stream family, top streams
A cache of per-file results (size, mtime) lives in copy/token-ledger/ so a
rerun only re-reads transcripts that changed.
"""
import collections
import datetime
import json
import os
import re
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../../..'))
PROJ = os.path.expanduser('~/.claude/projects/' + re.sub(r'[^A-Za-z0-9]', '-', ROOT))
OUT = os.path.join(ROOT, 'plan', 'token消耗')
CACHE = os.path.join(ROOT, 'copy', 'token-ledger', 'cache.json')
FIELDS = ['input', 'cache_write', 'cache_read', 'output']
COLS = ['key', 'session', 'agent', 'kind', 'description', 'model', 'first', 'last',
        'calls'] + FIELDS + ['total', 'file_status']


def scan(path):
    """Per-file totals and per-day totals; each request counted once."""
    seen = set()
    tot = dict.fromkeys(FIELDS, 0)
    days = collections.defaultdict(lambda: dict.fromkeys(FIELDS + ['calls'], 0))
    models = collections.Counter()
    first = last = None
    calls = 0
    with open(path, 'rb') as f:
        for raw in f:
            if b'"usage"' not in raw:
                continue
            try:
                d = json.loads(raw)
            except ValueError:
                continue
            if d.get('type') != 'assistant':
                continue
            m = d.get('message') or {}
            u = m.get('usage')
            if not u:
                continue
            k = d.get('requestId') or m.get('id') or d.get('uuid')
            if k in seen:
                continue
            seen.add(k)
            if m.get('model') == '<synthetic>':
                continue
            v = {'input': u.get('input_tokens') or 0,
                 'cache_write': u.get('cache_creation_input_tokens') or 0,
                 'cache_read': u.get('cache_read_input_tokens') or 0,
                 'output': u.get('output_tokens') or 0}
            ts = d.get('timestamp') or ''
            day = local_day(ts)
            for x in FIELDS:
                tot[x] += v[x]
                days[day][x] += v[x]
            days[day]['calls'] += 1
            calls += 1
            models[m.get('model') or '?'] += 1
            if ts:
                first = ts if first is None or ts < first else first
                last = ts if last is None or ts > last else last
    return {'calls': calls, **tot, 'first': local_time(first), 'last': local_time(last),
            'model': ','.join(x for x, _ in models.most_common(2)), 'days': days}


def local_dt(ts):
    try:
        return datetime.datetime.fromisoformat(ts.replace('Z', '+00:00')).astimezone()
    except (ValueError, AttributeError):
        return None


def local_day(ts):
    t = local_dt(ts)
    return t.strftime('%Y-%m-%d') if t else '?'


def local_time(ts):
    t = local_dt(ts) if ts else None
    return t.strftime('%Y-%m-%d %H:%M') if t else ''


def transcripts():
    """(key, session, agent, kind, description, path) for every transcript."""
    out = []
    if not os.path.isdir(PROJ):
        return out
    for name in sorted(os.listdir(PROJ)):
        p = os.path.join(PROJ, name)
        if name.endswith('.jsonl'):
            s = name[:-6]
            out.append((s, s, '', 'main', '', p))
        elif os.path.isdir(os.path.join(p, 'subagents')):
            sd = os.path.join(p, 'subagents')
            for f in sorted(os.listdir(sd)):
                if not f.endswith('.jsonl'):
                    continue
                a = f[len('agent-'):-6] if f.startswith('agent-') else f[:-6]
                desc, kind = '', 'subagent'
                meta = os.path.join(sd, f[:-6] + '.meta.json')
                if os.path.exists(meta):
                    try:
                        mj = json.load(open(meta, encoding='utf-8'))
                        desc = mj.get('description') or ''
                        kind = 'subagent:' + (mj.get('agentType') or '?')
                    except ValueError:
                        pass
                out.append((name + '/' + a, name, a, kind, desc, os.path.join(sd, f)))
    return out


def family(desc):
    """Stream family from a description: 'W1-E3 leg E verification' -> 'W1-E'."""
    d = (desc or '').strip()
    if not d:
        return '(no description)'
    # W1-E3 -> W1-E (relay number dropped), W1-J1-2 -> W1-J1, W1-M2 -> W1-M2
    # (legs J1-J4 and M1-M2 carry a digit), W1-MAP / W1-GK kept whole
    m = re.match(r'(W\d+)-([A-Z]+)(\d?)', d)
    if m:
        return f'{m.group(1)}-{m.group(2)}' + (m.group(3) if m.group(2) in ('J', 'M') else '')
    m = re.match(r'(P\d+)-([A-Z]+)', d)          # P3-C2 -> P3-C
    if m:
        return f'{m.group(1)}-{m.group(2)}'
    m = re.match(r'(W\d+|P\d+)\b', d)
    if m:
        return m.group(1)
    m = re.match(r'([A-Z]+)\d*[-:\s]', d)        # M10-B -> M, SIM3 -> SIM, UI4 -> UI
    return m.group(1) if m else '(other)'


def phase(r):
    """比赛模块 (match module, 12-03..12-11) or 第一阶段 (W0 onwards)."""
    d = r['description'] or ''
    if re.match(r'W\d', d):
        return '第一阶段'
    if r['kind'] == 'main':
        return '主会话'
    if re.match(r'P\d', d) or (r['first'] or '') < '2026-12-12':
        return '比赛模块'
    return '其他'


def fmt(n):
    return f'{n / 1e6:,.1f}M' if n >= 1e6 else f'{n / 1e3:,.0f}K' if n >= 1e3 else str(n)


def main():
    quiet = '--quiet' in sys.argv
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(os.path.dirname(CACHE), exist_ok=True)
    cache = json.load(open(CACHE)) if os.path.exists(CACHE) else {}
    ledger_p = os.path.join(OUT, 'token-ledger.tsv')
    daily_p = os.path.join(OUT, 'token-daily.tsv')
    rows = {}
    if os.path.exists(ledger_p):
        with open(ledger_p, encoding='utf-8') as f:
            hdr = f.readline().rstrip('\n').split('\t')
            for line in f:
                r = dict(zip(hdr, line.rstrip('\n').split('\t')))
                r['file_status'] = 'gone'
                rows[r['key']] = r
    # per-day totals are kept per transcript in the cache; a transcript that
    # is gone keeps its days from the old daily file through 'gone_days'
    gone_days = cache.get('_days_of', {})
    rescanned = 0
    for key, sess, agent, kind, desc, path in transcripts():
        st = os.stat(path)
        sig = [st.st_size, int(st.st_mtime)]
        c = cache.get(key)
        if not c or c.get('sig') != sig:
            c = scan(path)
            c['sig'] = sig
            cache[key] = c
            rescanned += 1
        if not c['calls']:
            continue
        r = {'key': key, 'session': sess, 'agent': agent, 'kind': kind,
             'description': desc.replace('\t', ' '), 'model': c['model'],
             'first': c['first'], 'last': c['last'], 'calls': c['calls'],
             **{x: c[x] for x in FIELDS}, 'file_status': 'live'}
        r['total'] = sum(int(r[x]) for x in FIELDS)
        rows[key] = r
        gone_days[key] = c['days']
    cache['_days_of'] = gone_days
    json.dump(cache, open(CACHE, 'w'))

    for r in rows.values():
        for x in ['calls', 'total'] + FIELDS:
            r[x] = int(r[x])
    order = sorted(rows.values(), key=lambda r: (r['first'], r['key']))
    with open(ledger_p, 'w', encoding='utf-8') as f:
        f.write('\t'.join(COLS) + '\n')
        for r in order:
            f.write('\t'.join(str(r[c]) for c in COLS) + '\n')

    daily = collections.defaultdict(lambda: dict.fromkeys(FIELDS + ['calls'], 0))
    for key, days in gone_days.items():
        if key not in rows:
            continue
        side = 'main' if rows[key]['kind'] == 'main' else 'subagents'
        for day, v in days.items():
            for x in FIELDS + ['calls']:
                daily[(day, side)][x] += v[x]
    with open(daily_p, 'w', encoding='utf-8') as f:
        f.write('\t'.join(['day', 'side', 'calls'] + FIELDS + ['total']) + '\n')
        for (day, side) in sorted(daily):
            v = daily[(day, side)]
            f.write('\t'.join([day, side, str(v['calls'])] + [str(v[x]) for x in FIELDS]
                              + [str(sum(v[x] for x in FIELDS))]) + '\n')

    # summary
    T = {x: sum(r[x] for r in order) for x in FIELDS + ['calls', 'total']}
    by_sess = collections.defaultdict(lambda: collections.Counter())
    by_fam = collections.defaultdict(lambda: collections.Counter())
    by_phase = collections.defaultdict(lambda: collections.Counter())
    for r in order:
        s = by_sess[r['session']]
        s['main' if r['kind'] == 'main' else 'sub'] += r['total']
        s['agents'] += r['kind'] != 'main'
        s['calls'] += r['calls']
        s['output'] += r['output']
        s['first'] = min(s.get('first') or r['first'], r['first']) if r['first'] else s.get('first')
        s['last'] = max(s.get('last') or '', r['last'] or '')
        fam = by_fam[(phase(r), family(r['description']) if r['kind'] != 'main' else '(主会话)')]
        ph = by_phase[phase(r)]
        ph['total'] += r['total']; ph['output'] += r['output']; ph['cache_write'] += r['cache_write']
        ph['n'] += 1; ph['calls'] += r['calls']
        fam['total'] += r['total']; fam['output'] += r['output']; fam['n'] += 1; fam['calls'] += r['calls']
    now = datetime.datetime.now().strftime('%Y-%m-%d %H:%M')
    L = [f'# CM0304 token 消耗账本', '',
         f'更新：{now}（`.claude/skills/cm0304-token-ledger/scripts/token_ledger.py` 生成，勿手改）。'
         '数据来自 Claude Code 的会话记录（主会话 + 子代理），每次模型调用按请求 id 只计一次。'
         '会话记录被 Claude Code 清理后，账本保留原有行（file_status = gone）。', '',
         '“合计”= 输入 + 缓存写入 + 缓存读取 + 输出。缓存读取单价远低于其余三项，看花费时以输出和缓存写入为主。', '',
         '## 总计', '',
         '| 调用次数 | 输入 | 缓存写入 | 缓存读取 | 输出 | 合计 | 记录数（主会话 / 子代理） |',
         '| ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
         f"| {T['calls']:,} | {fmt(T['input'])} | {fmt(T['cache_write'])} | {fmt(T['cache_read'])} | "
         f"{fmt(T['output'])} | {fmt(T['total'])} | {sum(r['kind'] == 'main' for r in order)} / "
         f"{sum(r['kind'] != 'main' for r in order)} |", '',
         '## 按天', '', '| 日期 | 主会话合计 | 子代理合计 | 输出合计 | 调用次数 |', '| --- | ---: | ---: | ---: | ---: |']
    days = sorted({d for d, _ in daily})
    for d in days:
        m, s = daily.get((d, 'main'), {}), daily.get((d, 'subagents'), {})
        tm = sum(m.get(x, 0) for x in FIELDS); ts_ = sum(s.get(x, 0) for x in FIELDS)
        L.append(f"| {d} | {fmt(tm)} | {fmt(ts_)} | {fmt(m.get('output', 0) + s.get('output', 0))} | "
                 f"{m.get('calls', 0) + s.get('calls', 0):,} |")
    L += ['', '## 按会话', '', '| 会话 | 起止 | 主会话合计 | 子代理数 | 子代理合计 | 输出 | 调用次数 |',
          '| --- | --- | ---: | ---: | ---: | ---: | ---: |']
    for sid, s in sorted(by_sess.items(), key=lambda kv: kv[1].get('first') or ''):
        L.append(f"| `{sid[:8]}` | {s.get('first') or ''} – {(s.get('last') or '')[5:]} | {fmt(s['main'])} | "
                 f"{s['agents']} | {fmt(s['sub'])} | {fmt(s['output'])} | {s['calls']:,} |")
    L += ['', '## 按阶段（主会话单列：协调工作跨阶段，不拆分）', '',
          '| 阶段 | 记录数 | 合计 | 缓存写入 | 输出 | 调用次数 |', '| --- | ---: | ---: | ---: | ---: | ---: |']
    for k, v in sorted(by_phase.items(), key=lambda kv: -kv[1]['total']):
        L.append(f"| {k} | {v['n']} | {fmt(v['total'])} | {fmt(v['cache_write'])} | {fmt(v['output'])} | {v['calls']:,} |")
    L += ['', '## 按分路族（子代理按描述前缀归类：W1-E2/W1-E3 归 W1-E，P3-C2 归 P3-C，M10-B 归 M）', '',
          '| 阶段 | 分路族 | 子代理数 | 合计 | 输出 | 调用次数 |', '| --- | --- | ---: | ---: | ---: | ---: |']
    for (ph, k), v in sorted(by_fam.items(), key=lambda kv: (kv[0][0], -kv[1]['total'])):
        L.append(f"| {ph} | {k} | {v['n']} | {fmt(v['total'])} | {fmt(v['output'])} | {v['calls']:,} |")
    L += ['', '## 消耗最多的 20 个子代理', '', '| 描述 | 起止 | 合计 | 输出 | 调用次数 |',
          '| --- | --- | ---: | ---: | ---: |']
    for r in sorted((r for r in order if r['kind'] != 'main'), key=lambda r: -r['total'])[:20]:
        L.append(f"| {r['description'] or r['agent']} | {r['first']} – {r['last'][5:]} | {fmt(r['total'])} | "
                 f"{fmt(r['output'])} | {r['calls']:,} |")
    L += ['', '明细：`token-ledger.tsv`（每个会话 / 子代理一行），`token-daily.tsv`（每天，主会话与子代理分开）。', '']
    open(os.path.join(OUT, 'README.md'), 'w', encoding='utf-8').write('\n'.join(L))
    if not quiet:
        print(f"transcripts rescanned {rescanned}; rows {len(order)} "
              f"({sum(r['file_status'] == 'gone' for r in order)} gone); calls {T['calls']:,}; "
              f"total {fmt(T['total'])}; output {fmt(T['output'])}; cache_write {fmt(T['cache_write'])}")


if __name__ == '__main__':
    main()
