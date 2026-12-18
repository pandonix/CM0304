"""W1-H: build tools/game-oracle/ledger-w1h.tsv from w1h-claims.tsv (the
leg-H rows; '+' rows are other legs' functions ported here and are not
written), the ports (node: game-db-people.js and game-db-team.js PORTS) and
the evidence. A copy of w1g_ledger.py for leg H (two port files); the same
rules:

  * calls: run by a trace (copy/game-oracle/w1<leg>/*.json) or a targeted
    case set (cases/*.json);
  * branches: no open direction in w1<leg>/cover.json (run w1g_cover.py
    --leg <leg> first; argued directions in w1<leg>-directions.tsv);
  * mutants: no open or once-timed-out mutant in the function's code
    (w1<leg>-mutants.tsv; a line belongs to the ports whose code includes it);
  * reads: its traced calls have a read record (<trace>.reads.json).
Step-verified: the row runs in a whole load step that replays with 0
differences (both H steps do), unless it also meets the above. Notes: w1<leg>/evidence.json {"notes": {addr: text}}.

  python3 -I tools/game-oracle/w1h_ledger.py [--why]
"""
import glob
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
HERE = os.path.join(ROOT, 'tools', 'game-oracle')
LEG = 'h'
W1E = os.path.join(ROOT, 'copy', 'game-oracle', 'w1' + LEG)
EVID = os.path.join(W1E, 'evidence.json')
FILES = ['game-db-people.js', 'game-db-team.js']
STEP_ROOTS = None     # every row run in an H step (load-calls.tsv), see main()
TITLE = 'leg H: the people table 00742a00, the TEAM table 00746a40 and their classes'
CALLS = os.path.join(ROOT, 'copy', 'game-oracle', 'heapmap', 'load-calls.tsv')


def regions(path):
    """{line number: set of port addresses whose code includes the line};
    lines outside every function map to None (all ports of the file)."""
    src = open(path).read().split('\n')
    spans, cur = {}, None
    for i, line in enumerate(src, 1):
        m = re.match(r'^  (?:function (\w+)\(|const (\w+) = \()', line)
        if m:
            cur = m.group(1) or m.group(2)
            spans[cur] = [i, i]
        elif re.match(r'^  \S', line) and not line.startswith('  }') and not line.startswith('  //'):
            cur = None
        if cur and cur in spans:
            spans[cur][1] = i
    body = {n: '\n'.join(src[a - 1:b]) for n, (a, b) in spans.items()}
    calls = {n: {k for k in spans if k != n and re.search(r'\b' + k + r'\(', body[n])} for n in spans}
    ports = {}
    text = '\n'.join(src)
    blk = text[text.index('const PORTS'):] if 'const PORTS' in text else ''
    for m in re.finditer(r'0x([0-9a-f]{8}): \([^)]*\) => ([^\n]*)', blk):
        ports[m.group(1)] = {k for k in spans if re.search(r'\b' + k + r'\(', m.group(2))}
    # W1-H: entries naming the function (`0x...: personRead,`) or built by a
    # helper (`thunk(...)`, `factory(...)`): the helper's own lines too
    for m in re.finditer(r'0x([0-9a-f]{8}): (\w+)(\(|,)', blk):
        if m.group(2) in spans:
            ports.setdefault(m.group(1), set()).add(m.group(2))
    owner = {}
    for a, roots in ports.items():
        seen, todo = set(), list(roots)
        while todo:
            n = todo.pop()
            if n in seen:
                continue
            seen.add(n)
            todo += calls.get(n, ())
        for n in seen:
            for ln in range(spans[n][0], spans[n][1] + 1):
                owner.setdefault(ln, set()).add(a)
    return owner, set(ports)


def table_instances():
    out = subprocess.check_output(['node', '-e', "console.log(JSON.stringify(Object.keys(require('./src/game/game-db-table.js').INSTANCES)"
                                   ".map(a => (+a).toString(16).padStart(8, '0'))))"], cwd=ROOT)
    return json.loads(out)


def file_ports(name):
    return set(json.loads(subprocess.check_output(
        ['node', '-e', f"console.log(JSON.stringify(Object.keys(require('./src/game/{name}').PORTS)"
                       ".map(a => (+a).toString(16).padStart(8, '0'))))"], cwd=ROOT)))


def mutant_state():
    """{addr: [open mutant descriptions]} and {addr: mutant count} per port."""
    open_, count = {}, {}
    mp = os.path.join(HERE, f'w1{LEG}-mutants.tsv')
    rows = [x.rstrip('\n').split('\t') for x in open(mp) if not x.startswith('#')][1:] if os.path.exists(mp) else []
    run = {r[0] for r in rows}
    owners = {}
    for name in FILES:
        own, ports = regions(os.path.join(ROOT, 'src', 'game', name))
        ports |= file_ports(name)          # W1-H: entries the parser does not resolve count as the file's
        owners[name] = (own, ports)
        if name not in run:
            for a in ports:
                open_.setdefault(a, []).append(f'{name}: not mutated')
    # W1-H: a file may be mutated in slices: every mutant of the current
    # source (w1h_mutate.js --list) without a row is open ("not run")
    done = {(r[0], int(r[1])) for r in rows}
    for name in FILES:
        if name not in run:
            continue
        own, ports = owners[name]
        lst = subprocess.check_output(['node', 'tools/game-oracle/w1h_mutate.js', '--file', f'src/game/{name}', '--list'],
                                      cwd=ROOT).decode()
        for m in re.finditer(r'^#(\d+) (\d+):', lst, re.M):
            i, ln = int(m.group(1)), int(m.group(2))
            if (name, i) not in done:
                for a in own.get(ln, ports):
                    open_.setdefault(a, []).append(f'{name}#{i} line {ln}: not run')
    for name, i, ln, verdict, why in rows:
        if name not in owners:
            continue
        own, ports = owners[name]
        for a in own.get(int(ln), ports):
            count[a] = count.get(a, 0) + 1
            if verdict in ('open', 'timeout-1'):
                open_.setdefault(a, []).append(f'{name}#{i} line {ln}: {why}')
    return open_, count


def run_evidence():
    traced, read_ok, in_cases = set(), set(), set()
    for p in glob.glob(os.path.join(W1E, '*.json')):
        if p.endswith('.reads.json') or os.path.basename(p) in ('cover.json', 'evidence.json', 'template-check.json', 'map.json'):
            continue
        d = json.load(open(p))
        fs = set(d.get('kept', d.get('calls', {})))
        traced |= fs
        if os.path.exists(p.replace('.json', '.reads.json')):
            read_ok |= fs
    for p in glob.glob(os.path.join(W1E, 'cases', '*.json')):
        in_cases.add(json.load(open(p))['function'])
    return traced, read_ok, in_cases


def main():
    ports = set()
    for name in FILES:
        ports |= file_ports(name)
    roots = set()
    for line in open(CALLS):
        f = line.rstrip('\n').split('\t')
        if f[0] != 'entry' and ('00749ae0@00749f85:' in f[4] or '00749ae0@0074a004:' in f[4]):
            roots.add(f[0])
    ev = json.load(open(EVID)) if os.path.exists(EVID) else {}
    notes = ev.get('notes', {})
    cp = os.path.join(W1E, 'cover.json')
    cover = json.load(open(cp)) if os.path.exists(cp) else {}
    mopen, mcount = mutant_state()
    traced, read_ok, in_cases = run_evidence()
    rows, why = [], {}
    size = {r[0]: r[2] for r in (x.rstrip('\n').split('\t') for x in open(os.path.join(HERE, 'w1-ledger.tsv')) if not x.startswith('#'))}
    for line in open(os.path.join(HERE, f'w1{LEG}-claims.tsv')):
        a = line.rstrip('\n').split('\t')
        if line.startswith('#') or a[0] == 'address' or len(a) < 4 or a[2] not in ('H', '+E'):   # 00401680: leg E claimed it, not ported there (relay 1 kept it)
            continue
        a = [a[0], a[1], size.get(a[0], '')]
        addr = a[0]
        miss = []
        if addr in ports:
            if addr not in traced and addr not in in_cases:
                miss.append('no trace or case runs it')
            if cover.get(addr):
                miss.append(f'{len(cover[addr])} open directions ({" ".join(cover[addr][:4])}{" ..." if len(cover[addr]) > 4 else ""})')
            if mopen.get(addr):
                miss.append(f'{len(mopen[addr])} open mutants ({mopen[addr][0][:80]})')
            if addr not in read_ok:
                miss.append('no read check (run only by targeted cases)' if addr in in_cases else 'no read check')
        if addr not in ports:
            st, note = 'todo', notes.get(addr, '')
        elif not miss:
            st = 'fn-verified'
            note = (f'traces/cases match; branches covered or argued (w1{LEG}-directions.tsv); {mcount.get(addr, 0)} mutants resolved; read check'
                    + (' ; its load step 0 differences' if addr in roots else ''))
        elif addr in roots:
            st, note = 'step-verified', 'its load step 0 differences; fn-verified pending: ' + '; '.join(miss)
        else:
            st, note = 'ported', 'traces/cases match; fn-verified pending: ' + '; '.join(miss)
        if addr in notes:
            note += ' ; ' + notes[addr]
        why[addr] = miss
        rows.append([addr, a[1], a[2], 'yes' if addr in ports else '', st, note])
    with open(os.path.join(HERE, f'ledger-w1{LEG}.tsv'), 'w') as f:
        f.write(f'# W1-{LEG.upper()} port ledger ({TITLE}).\n'
                f'# Addresses and names only. Target: cm0304.exe 4.1.5. Rows: w1{LEG}-claims.tsv. Built by w1h_ledger.py.\n'
                '# status: todo | ported | fn-verified (traces + targeted cases match, branches covered or argued,\n'
                '#   mutants resolved, read check) | step-verified (a whole load step from its snapshot: 0 differences, game-cmp)\n'
                'address\tname\tbytes\tjs\tstatus\tnote\n')
        for r in rows:
            f.write('\t'.join(r) + '\n')
    from collections import Counter
    print(Counter(r[4] for r in rows))
    if '--why' in sys.argv:
        for a, m in sorted(why.items()):
            if m:
                print(a, '; '.join(m)[:300])


if __name__ == '__main__':
    main()
