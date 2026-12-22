#!/usr/bin/env python3
"""Token, cost and duration ledger for the CM0304 project.

Two sources, kept side by side and reconciled:

1. Per call (this script's own count): every Claude Code transcript of the
   project, main sessions and subagents, each model call counted once
   (by requestId), priced with the price table below, with its API time
   (api-request record -> last record of the reply).
2. Claude Code's own usage (what /cost shows): the `cost-state` snapshots
   Claude Code writes into a session's transcript when the session is
   saved (resume, exit). They include side calls that are not in any
   transcript (compaction, summaries, the permission classifier, Haiku),
   their dollar cost, and wall / API / tool durations.

Claude Code deletes old transcripts, so the ledger files, not the
transcripts, are the record: rows whose transcript is gone are kept.

    python3 -I .claude/skills/cm0304-token-ledger/scripts/token_ledger.py [--quiet]

Writes plan/token消耗/: README.md, token-ledger.tsv, token-daily.tsv,
cc-usage.tsv, prices.tsv. Cache: copy/token-ledger/cache.json.
"""
import collections
import datetime
import json
import os
import re
import sys
from fractions import Fraction

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../../..'))
PROJ = os.path.expanduser('~/.claude/projects/' + re.sub(r'[^A-Za-z0-9]', '-', ROOT))
OUT = os.path.join(ROOT, 'plan', 'token消耗')
CACHE = os.path.join(ROOT, 'copy', 'token-ledger', 'cache.json')
CACHE_VERSION = 2
TOK = ['input', 'cw5m', 'cw1h', 'cache_read', 'output']
# US$ per million tokens, as Claude Code itself prices them: solved from its
# cost-state snapshots (8 Opus snapshots, residual 0 on every one). Every
# run re-checks all snapshots against this table and flags a mismatch
# (prices changed, or a new model): see README "价格" and prices.tsv.
PRICES = {
    'claude-opus-5-5': {'input': 4, 'cw5m': 5, 'cw1h': 8, 'cache_read': 0.2, 'output': 20},
    # from the published price list (2026-12-22); no Claude Code snapshot has checked it yet
    'claude-opus-5-6': {'input': 4, 'cw5m': 5, 'cw1h': 8, 'cache_read': 0.2, 'output': 20},
}
COLS = (['key', 'session', 'agent', 'kind', 'description', 'model', 'first', 'last', 'calls']
        + TOK + ['total', 'cost_usd', 'wall_h', 'api_h', 'turn_h', 'file_status'])
WANT = (b'"usage"', b'"type":"api-request"', b'"turn_duration"', b'"type":"cost-state"')


def ts_dt(ts):
    try:
        return datetime.datetime.fromisoformat(ts.replace('Z', '+00:00')).astimezone()
    except (ValueError, AttributeError, TypeError):
        return None


def local_day(ts):
    t = ts_dt(ts)
    return t.strftime('%Y-%m-%d') if t else '?'


def local_time(ts):
    t = ts_dt(ts) if ts else None
    return t.strftime('%Y-%m-%d %H:%M') if t else ''


def price(model, v):
    p = PRICES.get(model)
    if not p:
        return None
    return sum(v[k] * p[k] for k in TOK) / 1e6


def scan(path):
    """Per-call totals of one transcript, plus the cost-state snapshots in it."""
    calls = {}          # requestId -> call
    req_ts = {}         # api-request id -> timestamp
    ref_last = {}       # requestRef -> last reply record timestamp
    turn_ms = 0
    snaps = []
    last_ts = None
    with open(path, 'rb') as f:
        for raw in f:
            if not any(w in raw for w in WANT):
                m = re.search(rb'"timestamp":"([^"]+)"', raw[:4000])
                if m:
                    last_ts = m.group(1).decode()
                continue
            try:
                d = json.loads(raw)
            except ValueError:
                continue
            t = d.get('type')
            if d.get('timestamp'):
                last_ts = d['timestamp']
            if t == 'cost-state':
                snaps.append({'after': last_ts or '', 'cost': d.get('totalCostUSD', 0),
                              'wall_ms': d.get('totalDuration', 0), 'api_ms': d.get('totalAPIDuration', 0),
                              'tool_ms': d.get('totalToolDuration', 0),
                              'models': {m: {'input': v.get('inputTokens', 0),
                                             'cw5m': v.get('cacheCreationEphemeral5mInputTokens', 0),
                                             'cw1h': v.get('cacheCreationEphemeral1hInputTokens', 0),
                                             'cache_read': v.get('cacheReadInputTokens', 0),
                                             'output': v.get('outputTokens', 0),
                                             'cost': v.get('costUSD', 0)}
                                         for m, v in (d.get('modelUsage') or {}).items()}})
                continue
            if t == 'api-request':
                if d.get('id') and d.get('timestamp'):
                    req_ts[d['id']] = d['timestamp']
                continue
            if t == 'system' and d.get('subtype') == 'turn_duration':
                turn_ms += d.get('durationMs') or 0
                continue
            if t != 'assistant':
                continue
            m = d.get('message') or {}
            ts = d.get('timestamp') or ''
            ref = d.get('requestRef')
            if ref and ts and ts > ref_last.get(ref, ''):
                ref_last[ref] = ts
            u = m.get('usage')
            k = d.get('requestId') or m.get('id') or d.get('uuid')
            if not u or k in calls or m.get('model') == '<synthetic>':
                continue
            cc = u.get('cache_creation') or {}
            cw = u.get('cache_creation_input_tokens') or 0
            c1h = cc.get('ephemeral_1h_input_tokens') or 0
            c5m = cc.get('ephemeral_5m_input_tokens') if cc else None
            calls[k] = {'ts': ts, 'ref': ref, 'model': m.get('model') or '?',
                        'input': u.get('input_tokens') or 0,
                        'cw5m': c5m if c5m is not None else cw - c1h, 'cw1h': c1h,
                        'cache_read': u.get('cache_read_input_tokens') or 0,
                        'output': u.get('output_tokens') or 0}
    out = {'calls': [], 'turn_ms': turn_ms, 'snaps': snaps}
    for c in calls.values():
        da, db = ts_dt(req_ts.get(c['ref'])), ts_dt(ref_last.get(c['ref']))
        api_ms = int((db - da).total_seconds() * 1000) if da and db and db >= da else 0
        out['calls'].append([c['ts'], c['model'], c['input'], c['cw5m'], c['cw1h'], c['cache_read'],
                             c['output'], api_ms])
    out['calls'].sort()
    return out


def transcripts():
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
    """Stream family: W1-E3 -> W1-E, W1-J1-2 -> W1-J1, P3-C2 -> P3-C, M10-B -> M."""
    d = (desc or '').strip()
    if not d:
        return '(no description)'
    m = re.match(r'(W\d+)-([A-Z]+)(\d?)', d)
    if m:
        return f'{m.group(1)}-{m.group(2)}' + (m.group(3) if m.group(2) in ('J', 'M') else '')
    m = re.match(r'(P\d+)-([A-Z]+)', d)
    if m:
        return f'{m.group(1)}-{m.group(2)}'
    m = re.match(r'(W\d+|P\d+)\b', d)
    if m:
        return m.group(1)
    m = re.match(r'([A-Z]+)\d*[-:\s]', d)
    return m.group(1) if m else '(other)'


def phase(r):
    d = r['description'] or ''
    if re.match(r'W\d', d):
        return '第一阶段'
    if r['kind'] == 'main':
        return '主会话'
    if re.match(r'P\d', d) or (r['first'] or '') < '2026-12-12':
        return '比赛模块'
    return '其他'


def fmt(n):
    n = float(n)
    return f'{n / 1e6:,.1f}M' if n >= 1e6 else f'{n / 1e3:,.0f}K' if n >= 1e3 else f'{n:,.0f}'


def usd(x):
    return '' if x is None or x == '' else f'${float(x):,.2f}'


def hrs(ms):
    return f'{float(ms) / 3.6e6:,.1f} h'


def read_tsv(p):
    if not os.path.exists(p):
        return []
    with open(p, encoding='utf-8') as f:
        hdr = f.readline().rstrip('\n').split('\t')
        return [dict(zip(hdr, line.rstrip('\n').split('\t'))) for line in f if line.strip()]


def write_tsv(p, cols, rows):
    with open(p, 'w', encoding='utf-8') as f:
        f.write('\t'.join(cols) + '\n')
        for r in rows:
            f.write('\t'.join(str(r.get(c, '')) for c in cols) + '\n')


def solve_prices(rows):
    """Exact least squares (Fractions) of cost = sum(tokens * price); None if underdetermined."""
    cols = [k for k in TOK if any(r[k] for r in rows)]
    if len(rows) < len(cols):
        return None
    A = [[Fraction(r[k]) for k in cols] for r in rows]
    b = [Fraction(str(r['cost'])) for r in rows]
    n = len(cols)
    M = [[sum(a[i] * a[j] for a in A) for j in range(n)] + [sum(a[i] * bb for a, bb in zip(A, b))]
         for i in range(n)]
    for c in range(n):
        p = max(range(c, n), key=lambda r: abs(M[r][c]))
        M[c], M[p] = M[p], M[c]
        if M[c][c] == 0:
            return None
        for r in range(n):
            if r != c:
                f = M[r][c] / M[c][c]
                M[r] = [x - f * y for x, y in zip(M[r], M[c])]
    return {k: float(M[i][n] / M[i][i]) * 1e6 for i, k in enumerate(cols)}


def main():
    quiet = '--quiet' in sys.argv
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(os.path.dirname(CACHE), exist_ok=True)
    cache = json.load(open(CACHE)) if os.path.exists(CACHE) else {}
    if cache.get('_version') != CACHE_VERSION:
        cache = {'_version': CACHE_VERSION}
    P = lambda n: os.path.join(OUT, n)

    rows = {r['key']: dict(r, file_status='gone') for r in read_tsv(P('token-ledger.tsv'))}
    old_daily = {(r['day'], r['side']): r for r in read_tsv(P('token-daily.tsv'))}
    snaps = {(r['session'], r['after']): r for r in read_tsv(P('cc-usage.tsv'))}

    live = {}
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
        live[key] = (sess, agent, kind, desc, c)
    json.dump(cache, open(CACHE, 'w'))

    # Claude Code's snapshots (durable: kept after the transcript is gone)
    for key, (sess, agent, kind, desc, c) in live.items():
        for s in c['snaps']:
            for model, v in s['models'].items():
                snaps[(sess, s['after'] + '|' + model)] = {
                    'session': sess, 'after': s['after'] + '|' + model, 'snapshot_time': local_time(s['after']),
                    'model': model, **{k: v[k] for k in TOK}, 'cost_usd': round(v['cost'], 6),
                    'session_cost_usd': round(s['cost'], 6), 'wall_ms': s['wall_ms'],
                    'api_ms': s['api_ms'], 'tool_ms': s['tool_ms']}
    snap_rows = sorted(snaps.values(), key=lambda r: (r['session'], r['after']))
    for r in snap_rows:
        for k in TOK + ['wall_ms', 'api_ms', 'tool_ms']:
            r[k] = int(r[k])
        for k in ('cost_usd', 'session_cost_usd'):
            r[k] = float(r[k])

    # prices: check every snapshot against the table; solve again from them
    by_model = collections.defaultdict(list)
    seen = set()
    for r in snap_rows:
        t = (r['model'],) + tuple(r[k] for k in TOK)
        if t not in seen:
            seen.add(t)
            by_model[r['model']].append({**{k: r[k] for k in TOK}, 'cost': r['cost_usd']})
    price_rows = []
    for model, rs in sorted(by_model.items()):
        solved = solve_prices(rs)
        table = PRICES.get(model)
        worst = None
        if table:
            worst = max(abs(sum(x[k] * table[k] for k in TOK) / 1e6 - x['cost']) for x in rs)
        price_rows.append({'model': model, 'snapshots': len(rs),
                           **{k: (table or {}).get(k, '') for k in TOK},
                           'solved': '' if not solved else ' '.join(f'{k}={v:.4f}' for k, v in solved.items()),
                           'max_residual_usd': '' if worst is None else f'{worst:.6f}',
                           'status': ('ok' if worst is not None and worst < 0.001 else
                                      'MISMATCH: prices changed?' if worst is not None else
                                      'no table: Claude Code costUSD used as is')})
    write_tsv(P('prices.tsv'), ['model', 'snapshots'] + TOK + ['solved', 'max_residual_usd', 'status'], price_rows)
    write_tsv(P('cc-usage.tsv'), ['session', 'after', 'snapshot_time', 'model'] + TOK
              + ['cost_usd', 'session_cost_usd', 'wall_ms', 'api_ms', 'tool_ms'], snap_rows)

    # per-transcript rows and per-day
    daily = collections.defaultdict(collections.Counter)
    for key, (sess, agent, kind, desc, c) in live.items():
        if not c['calls']:
            continue
        v = collections.Counter()
        models = collections.Counter()
        cost = 0.0
        for ts, model, *tok, api_ms in c['calls']:
            t = dict(zip(TOK, tok))
            v.update(t)
            v['api_ms'] += api_ms
            models[model] += 1
            pc = price(model, t) or 0.0
            cost += pc
            dd = daily[(local_day(ts), 'main' if kind == 'main' else 'subagents')]
            dd.update(t)
            dd['calls'] += 1
            dd['cost_milli'] += round(pc * 1000)
            dd['api_ms'] += api_ms
        first, last = c['calls'][0][0], c['calls'][-1][0]
        a, b = ts_dt(first), ts_dt(last)
        wall = (b - a).total_seconds() * 1000 if a and b else 0
        rows[key] = {'key': key, 'session': sess, 'agent': agent, 'kind': kind,
                     'description': desc.replace('\t', ' '),
                     'model': ','.join(x for x, _ in models.most_common(2)),
                     'first': local_time(first), 'last': local_time(last), 'calls': len(c['calls']),
                     **{k: v[k] for k in TOK}, 'total': sum(v[k] for k in TOK),
                     'cost_usd': round(cost, 4), 'wall_h': round(wall / 3.6e6, 3),
                     'api_h': round(v['api_ms'] / 3.6e6, 3), 'turn_h': round(c['turn_ms'] / 3.6e6, 3),
                     'file_status': 'live'}
    for r in rows.values():
        for k in ['calls', 'total'] + TOK:
            r[k] = int(r.get(k) or 0)
        for k in ('cost_usd', 'wall_h', 'api_h', 'turn_h'):
            r[k] = float(r.get(k) or 0)
    order = sorted(rows.values(), key=lambda r: (r['first'], r['key']))
    write_tsv(P('token-ledger.tsv'), COLS, order)
    # days of transcripts now gone: keep the old daily row when it was larger
    drows = []
    for k in sorted(set(daily) | set(old_daily)):
        n, o = daily.get(k), old_daily.get(k)
        if n is None or (o and int(o['calls']) > n['calls']):
            drows.append(o)
            continue
        drows.append({'day': k[0], 'side': k[1], 'calls': n['calls'], **{x: n[x] for x in TOK},
                      'total': sum(n[x] for x in TOK), 'cost_usd': round(n['cost_milli'] / 1000, 2),
                      'api_h': round(n['api_ms'] / 3.6e6, 2)})
    write_tsv(P('token-daily.tsv'), ['day', 'side', 'calls'] + TOK + ['total', 'cost_usd', 'api_h'], drows)

    # reconciliation: Claude Code's last snapshot per session against the
    # per-call count of the same session (main + its subagents) up to then
    last_snap = {}
    for r in snap_rows:
        a = r['after'].split('|')[0]
        s = last_snap.setdefault(r['session'], {'after': '', 'models': {}})
        if a > s['after']:
            s.update(after=a, models={}, cost=r['session_cost_usd'], wall_ms=r['wall_ms'],
                     api_ms=r['api_ms'], tool_ms=r['tool_ms'])
        if a == s['after']:
            s['models'][r['model']] = r
    recon = []
    for sess, s in sorted(last_snap.items(), key=lambda kv: kv[1]['after']):
        mine, after = collections.Counter(), collections.Counter()
        for key, (ss, agent, kind, desc, c) in live.items():
            if ss != sess:
                continue
            for ts, model, *tok, api_ms in c['calls']:
                t = dict(zip(TOK, tok))
                tgt = mine if ts <= s['after'] else after
                tgt.update(t)
                tgt['cost_milli'] += round((price(model, t) or 0.0) * 1000)
                tgt['calls'] += 1
        cc = collections.Counter()
        for r in s['models'].values():
            cc.update({k: r[k] for k in TOK})
        recon.append({'session': sess, 'snap': local_time(s['after']), 'cc_cost': s['cost'], 'cc': cc,
                      'cc_wall_ms': s['wall_ms'], 'cc_api_ms': s['api_ms'], 'cc_tool_ms': s['tool_ms'],
                      'models': s['models'], 'mine': mine, 'after': after})

    # ---- README ----
    T = collections.Counter()
    for r in order:
        T.update({k: r[k] for k in TOK + ['calls', 'total']})
        T['cost'] += r['cost_usd']
        T['api_h'] += r['api_h']
    cc_total = sum(x['cc_cost'] for x in recon)
    after_total = sum(x['after']['cost_milli'] for x in recon) / 1000
    no_snap = [r for r in order if r['session'] not in last_snap]
    no_snap_cost = sum(r['cost_usd'] for r in no_snap)
    cc_mine = sum(x['mine']['cost_milli'] for x in recon) / 1000
    cover = cc_mine / cc_total if cc_total else 0
    now = datetime.datetime.now().strftime('%Y-%m-%d %H:%M')
    L = ['# CM0304 token、费用与时长账本', '',
         f'更新：{now}（`.claude/skills/cm0304-token-ledger/scripts/token_ledger.py` 生成，勿手改）。', '',
         '两个来源：', '',
         '- **Claude Code 自己的统计**（即 `/cost` 显示的数）：会话保存时（恢复、退出）写进会话记录的快照。'
         '它包含会话记录里没有的内部调用（上下文压缩、摘要、权限判断、Haiku），以及美元费用和时长；只有快照时刻的数。',
         '- **逐调用统计**（本脚本）：主会话和子代理的每次模型调用，按请求 id 只计一次，按下面的价格表计价。'
         '能拆到每个会话、分路、天，但不含上述内部调用，所以偏少。', '',
         '“合计 token”= 输入 + 缓存写入 + 缓存读取 + 输出。费用里缓存读取单价最低，看花费以输出和缓存写入为主。', '',
         '## 总览', '',
         '| 项 | 值 |', '| --- | ---: |',
         f'| Claude Code 记录的费用（各会话最后一次快照之和） | {usd(cc_total)} |',
         f'| 快照之后的逐调用费用（尚未进 Claude Code 快照） | {usd(after_total + no_snap_cost)} |',
         f'| **估计总费用（下限）** = 上两项之和 | **{usd(cc_total + after_total + no_snap_cost)}** |',
         f'| 按历史覆盖率 {cover * 100:.1f}% 折算的估计总费用 | '
         f'{usd(cc_total + (after_total + no_snap_cost) / cover) if cover else ""} |',
         f'| 逐调用：调用次数 | {T["calls"]:,} |',
         f'| 逐调用：输入 / 缓存写入 / 缓存读取 / 输出 | {fmt(T["input"])} / {fmt(T["cw5m"] + T["cw1h"])} / '
         f'{fmt(T["cache_read"])} / {fmt(T["output"])} |',
         f'| 逐调用：费用 | {usd(T["cost"])} |',
         f'| 逐调用：模型 API 时长合计（含并行的子代理） | {T["api_h"]:,.1f} h |',
         f'| 记录数（主会话 / 子代理） | {sum(r["kind"] == "main" for r in order)} / '
         f'{sum(r["kind"] != "main" for r in order)} |', '',
         '## 与 Claude Code 对账（每个会话的最后一次快照）', '',
         '截至快照时刻，Claude Code 的数与逐调用统计（该会话的主会话 + 其子代理）对比。“覆盖率”= 逐调用 / Claude Code，'
         '差额就是会话记录里没有的内部调用。快照之后的调用要等下一次快照（会话恢复或退出时）才能对上；'
         '想看当前会话的实时数，在 Claude Code 里输入 `/cost`。', '',
         '| 会话 | 快照时间 | Claude Code 费用 | 逐调用费用 | 覆盖率 | 输出 CC / 逐调用 | 缓存写入 CC / 逐调用 | '
         '缓存读取 CC / 逐调用 | 输入 CC / 逐调用 | 快照后逐调用费用 |',
         '| --- | --- | ---: | ---: | ---: | --- | --- | --- | --- | ---: |']
    for x in recon:
        cc, me = x['cc'], x['mine']
        mc = me['cost_milli'] / 1000
        L.append(f"| `{x['session'][:8]}` | {x['snap']} | {usd(x['cc_cost'])} | {usd(mc)} | "
                 f"{(mc / x['cc_cost'] * 100 if x['cc_cost'] else 0):.1f}% | "
                 f"{fmt(cc['output'])} / {fmt(me['output'])} | {fmt(cc['cw5m'] + cc['cw1h'])} / "
                 f"{fmt(me['cw5m'] + me['cw1h'])} | {fmt(cc['cache_read'])} / {fmt(me['cache_read'])} | "
                 f"{fmt(cc['input'])} / {fmt(me['input'])} | {usd(x['after']['cost_milli'] / 1000)} |")
    if no_snap:
        L += ['', f'没有 Claude Code 快照的会话 {len({r["session"] for r in no_snap})} 个，只有逐调用费用 {usd(no_snap_cost)}。']
    L += ['', '### Claude Code 快照里的分模型用量和费用', '',
          '| 会话 | 模型 | 输入 | 缓存写入 5m / 1h | 缓存读取 | 输出 | 费用 |',
          '| --- | --- | ---: | --- | ---: | ---: | ---: |']
    for x in recon:
        for m, r in sorted(x['models'].items()):
            L.append(f"| `{x['session'][:8]}` | {m} | {fmt(r['input'])} | {fmt(r['cw5m'])} / {fmt(r['cw1h'])} | "
                     f"{fmt(r['cache_read'])} | {fmt(r['output'])} | {usd(r['cost_usd'])} |")
    L += ['', '## 价格（美元 / 百万 token，Claude Code 的计价）', '',
          '用 Claude Code 快照里的 token 数和美元数反解，每次运行都拿全部快照复核；残差超过 0.001 美元会标 MISMATCH。'
          '没有价格表的模型（目前是 Haiku，只出现在内部调用里）直接用 Claude Code 记下的美元数。', '',
          '| 模型 | 快照数 | 输入 | 缓存写入 5m | 缓存写入 1h | 缓存读取 | 输出 | 最大残差（美元） | 状态 |',
          '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |']
    for r in price_rows:
        L.append(f"| {r['model']} | {r['snapshots']} | " + ' | '.join(str(r[k]) for k in TOK)
                 + f" | {r['max_residual_usd']} | {r['status']} |")
    L += ['', '## 时长', '',
          '- **Claude Code 快照**：会话总时长（墙钟）、模型 API 时长、工具时长（各会话最后一次快照）。',
          '- **逐调用**：API 时长 = 每次调用从发出请求到最后一条回复记录的时间之和；'
          '起止跨度 = 第一次到最后一次调用（子代理包含等待重任务的时间）；主会话另有每轮耗时之和。', '',
          '| 会话 | 快照时间 | CC 总时长 | CC API 时长 | CC 工具时长 |', '| --- | --- | ---: | ---: | ---: |']
    for x in recon:
        L.append(f"| `{x['session'][:8]}` | {x['snap']} | {hrs(x['cc_wall_ms'])} | {hrs(x['cc_api_ms'])} | "
                 f"{hrs(x['cc_tool_ms'])} |")
    L += ['', '## 按天（逐调用）', '', '| 日期 | 主会话合计 | 子代理合计 | 输出 | 费用 | API 时长 | 调用次数 |',
          '| --- | ---: | ---: | ---: | ---: | ---: | ---: |']
    byday = collections.defaultdict(dict)
    for r in drows:
        byday[r['day']][r['side']] = r
    g = lambda r, k: float(r.get(k) or 0)
    for d in sorted(byday):
        m, s = byday[d].get('main', {}), byday[d].get('subagents', {})
        L.append(f"| {d} | {fmt(g(m, 'total'))} | {fmt(g(s, 'total'))} | {fmt(g(m, 'output') + g(s, 'output'))} | "
                 f"{usd(g(m, 'cost_usd') + g(s, 'cost_usd'))} | {g(m, 'api_h') + g(s, 'api_h'):,.1f} h | "
                 f"{int(g(m, 'calls') + g(s, 'calls')):,} |")
    by_sess = collections.defaultdict(collections.Counter)
    span = {}
    by_fam = collections.defaultdict(collections.Counter)
    by_phase = collections.defaultdict(collections.Counter)
    for r in order:
        s = by_sess[r['session']]
        side = 'main' if r['kind'] == 'main' else 'sub'
        s[side] += r['total']; s[side + '_cost'] += r['cost_usd']; s['agents'] += side == 'sub'
        s['calls'] += r['calls']; s['output'] += r['output']; s['api_h'] += r['api_h']
        if side == 'main':
            s['turn_h'] += r['turn_h']
        a, b = span.get(r['session'], (r['first'], r['last']))
        span[r['session']] = (min(a, r['first']), max(b, r['last']))
        for grp in (by_fam[(phase(r), family(r['description']) if side == 'sub' else '(主会话)')],
                    by_phase[phase(r)]):
            grp['total'] += r['total']; grp['output'] += r['output']; grp['cw'] += r['cw5m'] + r['cw1h']
            grp['n'] += 1; grp['calls'] += r['calls']; grp['cost'] += r['cost_usd']
            grp['api_h'] += r['api_h']; grp['wall_h'] += r['wall_h']
    L += ['', '## 按会话（逐调用）', '',
          '| 会话 | 起止 | 主会话合计 | 主会话费用 | 子代理数 | 子代理合计 | 子代理费用 | 输出 | API 时长 | 主会话每轮耗时和 | 调用次数 |',
          '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |']
    for sid, s in sorted(by_sess.items(), key=lambda kv: span[kv[0]][0]):
        a, b = span[sid]
        L.append(f"| `{sid[:8]}` | {a} – {b[5:]} | {fmt(s['main'])} | {usd(s['main_cost'])} | {s['agents']} | "
                 f"{fmt(s['sub'])} | {usd(s['sub_cost'])} | {fmt(s['output'])} | {s['api_h']:,.1f} h | "
                 f"{s['turn_h']:,.1f} h | {s['calls']:,} |")
    L += ['', '## 按阶段（逐调用；主会话单列）', '',
          '| 阶段 | 记录数 | 合计 | 缓存写入 | 输出 | 费用 | API 时长 | 起止跨度和 | 调用次数 |',
          '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |']
    for k, v in sorted(by_phase.items(), key=lambda kv: -kv[1]['cost']):
        L.append(f"| {k} | {v['n']} | {fmt(v['total'])} | {fmt(v['cw'])} | {fmt(v['output'])} | {usd(v['cost'])} | "
                 f"{v['api_h']:,.1f} h | {v['wall_h']:,.1f} h | {v['calls']:,} |")
    L += ['', '## 按分路族（逐调用；W1-E2/W1-E3 归 W1-E，P3-C2 归 P3-C，M10-B 归 M）', '',
          '| 阶段 | 分路族 | 子代理数 | 合计 | 输出 | 费用 | API 时长 | 起止跨度和 | 调用次数 |',
          '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |']
    for (ph, k), v in sorted(by_fam.items(), key=lambda kv: (kv[0][0], -kv[1]['cost'])):
        L.append(f"| {ph} | {k} | {v['n']} | {fmt(v['total'])} | {fmt(v['output'])} | {usd(v['cost'])} | "
                 f"{v['api_h']:,.1f} h | {v['wall_h']:,.1f} h | {v['calls']:,} |")
    L += ['', '## 费用最高的 20 个子代理（逐调用）', '',
          '| 描述 | 起止 | 合计 | 输出 | 费用 | API 时长 | 起止跨度 | 调用次数 |',
          '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |']
    for r in sorted((r for r in order if r['kind'] != 'main'), key=lambda r: -r['cost_usd'])[:20]:
        L.append(f"| {r['description'] or r['agent']} | {r['first']} – {r['last'][5:]} | {fmt(r['total'])} | "
                 f"{fmt(r['output'])} | {usd(r['cost_usd'])} | {r['api_h']:,.1f} h | {r['wall_h']:,.1f} h | "
                 f"{r['calls']:,} |")
    L += ['', '明细：`token-ledger.tsv`（每个会话 / 子代理一行）、`token-daily.tsv`（每天）、'
          '`cc-usage.tsv`（Claude Code 快照，按模型）、`prices.tsv`（价格与复核）。', '']
    open(P('README.md'), 'w', encoding='utf-8').write('\n'.join(L))
    if not quiet:
        bad = [r['model'] for r in price_rows if r['status'].startswith('MISMATCH')]
        print(f"rescanned {rescanned}; rows {len(order)} ({sum(r['file_status'] == 'gone' for r in order)} gone); "
              f"calls {T['calls']:,}; per-call cost {usd(T['cost'])}; Claude Code snapshots {usd(cc_total)} "
              f"+ after {usd(after_total + no_snap_cost)} = {usd(cc_total + after_total + no_snap_cost)}; "
              f"coverage {cover * 100:.1f}%" + (f"; PRICE MISMATCH {bad}" if bad else ''))


if __name__ == '__main__':
    main()
