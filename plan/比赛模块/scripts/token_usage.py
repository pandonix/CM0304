"""Sum Claude Code token usage for this project, as used in 比赛模块迭代开发总结.md §7.

Reads the local session transcripts (main sessions and their subagents) under
~/.claude/projects/<project dir>/, dedupes by message id, and prints totals by
session kind, local day and stream group.

    python3 -I plan/比赛模块/scripts/token_usage.py [--tz-offset -8] [--json out.json]

The project dir is derived from the repo path, so nothing machine-specific is
written here. Only counts are read; transcript text is never printed.
"""
import argparse, collections, datetime, glob, json, os, re

KEYS = ('input_tokens', 'output_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens')
REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))


def project_dir():
    return os.path.expanduser('~/.claude/projects/' + re.sub(r'[^A-Za-z0-9]', '-', REPO))


def scan(path, tz):
    seen = {}
    with open(path, errors='replace') as f:
        for line in f:
            if '"usage"' not in line:
                continue
            try:
                r = json.loads(line)
            except ValueError:
                continue
            m = r.get('message')
            if isinstance(m, dict) and 'usage' in m:
                seen[m.get('id') or r.get('uuid')] = (r.get('timestamp'), m['usage'])
    tot, byday = collections.Counter(), collections.defaultdict(collections.Counter)
    for ts, u in seen.values():
        c = collections.Counter({k: u.get(k) or 0 for k in KEYS})
        c['calls'] = 1
        tot += c
        if ts:
            t = datetime.datetime.fromisoformat(ts.replace('Z', '+00:00')) + datetime.timedelta(hours=tz)
            byday[t.strftime('%Y-%m-%d')] += c
    return tot, byday


def group(desc):
    s = re.sub(r'^P3-', '', desc)
    if desc.startswith('P1'): return 'P1 开球状态'
    if desc.startswith('P2'): return 'P2 4a 与影子比对'
    if re.match(r'V\d', desc): return '视觉 V1–V7'
    if re.match(r'(M\d|Full match)', desc) and not desc.startswith('P3'): return '早期里程碑'
    if re.match(r'(SIM|T1|M\d|L1|X1|H1)', s): return 'P3 比赛外层与 simulate'
    if re.match(r'(J1|FX|PM|I1|UI)', s): return 'P3 集成与回放界面'
    if re.match(r'(A1|A2|AU1)', s): return '验收与审计'
    if re.match(r'[A-Z]{1,2}\d|[A-Z]\d*b?[:\s]', s): return 'P3 球员决策'
    return '其他（资料查询）'


def fmt(c):
    return (f"calls={c['calls']:>6}  out={c['output_tokens']/1e6:6.1f}M  "
            f"cwrite={c['cache_creation_input_tokens']/1e6:6.1f}M  "
            f"cread={c['cache_read_input_tokens']/1e6:8.1f}M  in={c['input_tokens']/1e6:4.1f}M")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--tz-offset', type=float, default=-8, help='local hours from UTC for day buckets')
    ap.add_argument('--json', help='also write the raw counts here')
    a = ap.parse_args()
    root = project_dir()
    main_tot, agent_tot = collections.Counter(), collections.Counter()
    days = collections.defaultdict(collections.Counter)
    groups = collections.defaultdict(collections.Counter)
    gcount = collections.Counter()
    raw = []
    for path in sorted(glob.glob(root + '/*.jsonl')):
        sid = os.path.basename(path)[:-6]
        t, bd = scan(path, a.tz_offset)
        main_tot += t
        for k, v in bd.items(): days[k] += v
        raw.append({'kind': 'main', 'sid': sid, 'tot': t})
        for ap_ in sorted(glob.glob(f'{root}/{sid}/subagents/*.jsonl')):
            meta = {}
            try:
                meta = json.load(open(ap_[:-6] + '.meta.json'))
            except (OSError, ValueError):
                pass
            desc = meta.get('description', '')
            t, bd = scan(ap_, a.tz_offset)
            agent_tot += t
            for k, v in bd.items(): days[k] += v
            g = group(desc)
            groups[g] += t
            gcount[g] += 1
            raw.append({'kind': 'agent', 'sid': sid, 'desc': desc, 'tot': t})
    print('main sessions   ', fmt(main_tot))
    print(f'subagents ({sum(gcount.values())})', fmt(agent_tot))
    print('total           ', fmt(main_tot + agent_tot))
    print()
    for k in sorted(days):
        print(k, fmt(days[k]))
    print()
    for g, v in sorted(groups.items(), key=lambda x: -x[1]['cache_read_input_tokens']):
        print(f'{g:<24}{gcount[g]:>4}', fmt(v))
    if a.json:
        json.dump(raw, open(a.json, 'w'), ensure_ascii=False, default=dict)


if __name__ == '__main__':
    main()
