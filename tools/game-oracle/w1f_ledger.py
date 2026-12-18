"""W1-F: build tools/game-oracle/ledger-w1f.tsv from w1f-claims.tsv, the
ports (node: src/game/game-db-link.js F_PORTS) and the evidence (a copy of
w1e_ledger.py; the same rules).

fn-verified is decided here from the evidence files, per function
(CLAUDE.md's five criteria as they apply to leg E):
  * calls: the function is run by a trace (copy/game-oracle/w1f/*.json
    'calls') or a targeted case set (cases/*.json); the tests require
    every recorded call and case to match the original;
  * branches: no open direction in copy/game-oracle/w1f/cover.json (run
    tools/game-oracle/w1f_cover.py first; argued directions are in
    w1f-directions.tsv); version gates are cases (w1f_cases.py 'ver');
  * mutants: no open or once-timed-out mutant in the function's code
    (w1f-mutants.tsv). A mutant's line belongs to the port functions whose
    code includes it: the function a PORTS entry calls, and every function
    of the same file it calls in turn; lines outside any function (the
    module's constants and tables) belong to every port of the file;
  * reads: its traced calls have a read record (<trace>.reads.json) - the
    tests check the port reads nothing outside it. Functions run only by
    targeted cases have no read check: noted, not fn-verified.
Step roots (a whole load step 0 differences) are written step-verified
unless they also meet the above. Extra notes: copy/game-oracle/w1f/
evidence.json {"notes": {addr: text}} (optional).

  python3 -I tools/game-oracle/w1f_ledger.py [--why]
"""
import glob
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
HERE = os.path.join(ROOT, 'tools', 'game-oracle')
W1E = os.path.join(ROOT, 'copy', 'game-oracle', 'w1f')
EVID = os.path.join(W1E, 'evidence.json')
FILES = ['club', 'geo']
STEP_ROOTS = {'00743220', '00742e10', '00743620', '00744a20', '00745e40'}     # the five F table instances


def regions(path):
    """{line number: set of port addresses whose code includes the line};
    lines outside every function map to None (all ports of the file)."""
    src = open(path).read().split('\n')
    spans, cur, data = {}, None, set()
    for i, line in enumerate(src, 1):
        m = re.match(r'^  (?:function (\w+)\(|const (\w+) = \()', line)
        # W1-F3: a module-level table (const NAME = [ or {) is a span of its
        # own, owned by the ports that use it (F_INSTANCES and TYPES belong
        # to the table instances only, not to every port of the file)
        d = re.match(r'^  const (\w+) = [\[{]', line)
        if m:
            cur = m.group(1) or m.group(2)
            spans[cur] = [i, i]
        elif d and d.group(1) not in ('PORTS', 'api'):
            cur = d.group(1)
            spans[cur] = [i, i]
            data.add(cur)
        elif re.match(r'^  \S', line) and not line.startswith('  }') and not line.startswith('  //'):
            cur = None
        if cur and cur in spans:
            spans[cur][1] = i
    body = {n: '\n'.join(src[a - 1:b]) for n, (a, b) in spans.items()}
    calls = {n: {k for k in spans if k != n and re.search(r'\b' + k + (r'\b' if k in data else r'\('), body[n])} for n in spans}
    ports = {}
    text = '\n'.join(src)
    blk = text[text.index('const PORTS'):] if 'const PORTS' in text else ''
    for m in re.finditer(r'0x([0-9a-f]{8}): \([^)]*\) => ([^\n]*)', blk):
        ports[m.group(1)] = {k for k in spans if re.search(r'\b' + k + r'\(', m.group(2))}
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


def mutant_state():
    """{addr: [open mutant descriptions]} and {addr: mutant count} per port."""
    open_, count = {}, {}
    rows = [x.rstrip('\n').split('\t') for x in open(os.path.join(HERE, 'w1f-mutants.tsv')) if not x.startswith('#')][1:]
    run = {r[0] for r in rows}
    owners = {}
    for f in FILES:
        name = f'game-db-{f}.js'
        own, ports = regions(os.path.join(ROOT, 'src', 'game', name))
        owners[name] = (own, ports)
        if name not in run:
            for a in ports:
                open_.setdefault(a, []).append(f'{name}: not mutated')
    # W1-F3: a mutant with no row (not run yet) counts as open, so a
    # function is never promoted while part of its file is unmutated
    have = {(r[0], int(r[1])) for r in rows}
    for name in owners:
        if name not in run:
            continue
        lst = subprocess.check_output(['node', os.path.join(HERE, 'w1f_mutate.js'), '--file', f'src/game/{name}', '--list'], cwd=ROOT).decode()
        for m in re.finditer(r'^#(\d+) (\d+): ', lst, re.M):
            if (name, int(m.group(1))) not in have:
                rows.append([name, m.group(1), m.group(2), 'open', 'not run'])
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
    ports = json.loads(subprocess.check_output(
        ['node', '-e', "console.log(JSON.stringify(Object.keys(require('./src/game/game-db-link.js').F_PORTS)"
                       ".map(a => (+a).toString(16).padStart(8, '0'))))"], cwd=ROOT))
    ports = set(ports)
    roots = STEP_ROOTS
    ev = json.load(open(EVID)) if os.path.exists(EVID) else {}
    notes = ev.get('notes', {})
    cover = json.load(open(os.path.join(W1E, 'cover.json')))
    mopen, mcount = mutant_state()
    traced, read_ok, in_cases = run_evidence()
    steps = {}
    for nm in ('city', 'club', 'comp', 'nation', 'stadium'):
        for f in json.load(open(os.path.join(W1E, nm + '.json'))).get('calls', {}):
            steps.setdefault(f, []).append(nm.upper())
    rows, why = [], {}
    size = {r[0]: r[2] for r in (x.rstrip('\n').split('\t') for x in open(os.path.join(HERE, 'w1-ledger.tsv')) if not x.startswith('#'))}
    for line in open(os.path.join(HERE, 'w1f-claims.tsv')):
        a = line.rstrip('\n').split('\t')
        if line.startswith('#') or a[0] == 'address' or len(a) < 4:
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
        elif addr in steps:
            # G5 (2026-12-17): a row run inside a whole load step that
            # replays with 0 differences is step-verified; fn-verified is
            # not given here any more (the coordinator rebuilds it under G5)
            st = 'step-verified'
            note = ('run in the ' + ', '.join(steps[addr]) + ' load step' + ('s' if len(steps[addr]) > 1 else '')
                    + ' (whole step 0 differences, game-dbf.test.js)' + ('; table instance' if addr in roots else '')
                    + ('; open for fn-level: ' + '; '.join(miss) if miss else ''))
        elif False and not miss:
            st = 'fn-verified'
            note = (f'traces/cases match; branches covered or argued (w1f-directions.tsv); {mcount.get(addr, 0)} mutants resolved; read check'
                    + (' ; whole load step 0 differences' if addr in roots else ''))
        elif addr in roots:
            st, note = 'step-verified', 'whole load step 0 differences; fn-verified pending: ' + '; '.join(miss)
        else:
            st, note = 'ported', 'traces/cases match; fn-verified pending: ' + '; '.join(miss)
        if addr in notes:
            note += ' ; ' + notes[addr]
        why[addr] = miss
        rows.append([addr, a[1], a[2], 'yes' if addr in ports else '', st, note])
    with open(os.path.join(HERE, 'ledger-w1f.tsv'), 'w') as f:
        f.write('# W1-F port ledger (leg F: CITY, CLUB, COMP, NATION, STADIUM tables and their classes).\n'
                '# Addresses and names only. Target: cm0304.exe 4.1.5. Rows: w1f-claims.tsv. Built by w1f_ledger.py.\n'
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
