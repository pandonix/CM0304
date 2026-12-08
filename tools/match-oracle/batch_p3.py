#!/usr/bin/env python3
"""Call analysis for plan phase P3 (stream P3-M): writes batch-p3.tsv.

Same approach as batch-4a.tsv (P1-M): every engine function of the 4.1.5
closure that is not ported yet and is reached from the P3 roots, with its
dependency level, a proposed sub-batch and its callee lists. On top of that:
real-run call counts (copy/trace/merged/coverage.tsv), the indirect calls each
function makes and whether it is itself an indirect target, and the call
cycles among the listed functions.

    copy/venv-oracle/bin/python -I tools/match-oracle/batch_p3.py [--out FILE] [--streams FILE]

Roots: 4b 00933990, 4d 0091cd80, 4f 00912020, 4a 0093e8a0 (action), plus every
function progress.py files under shared, 4b, 4d or 4f that is not verified
(those that the four roots do not reach are marked in column `reach`).
Descent follows direct edges only (calls.tsv plus the direct, table and fnref
edges the closure's disassembler finds) through unported engine functions. It
stops at ported functions (src/test/ports*.js or a ledger status of ported /
fn-verified / subsystem-verified) and at the 4c roots (0094a690, 00928d20),
which are a batch of their own. Virtual calls are listed, not followed: the
closure resolves them to every engine vtable's slot, which over-approximates.

Reads (all under copy/, gitignored, except the tools/match-oracle files): the
4.1.5 Ghidra export (calls.tsv, decomp/ for calling conventions), the closure,
the ledger, the merged coverage, the 4.1.0 -> 4.1.5 funcmap and engine diff.
Writes addresses, names, sizes and counts only.
"""
import argparse
import bisect
import collections
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)

import trace_match  # noqa: E402
import closure as closure_mod  # noqa: E402

EXPORT = os.path.join(ROOT, 'copy', 're', 'cm0304-4.1.5-chs', 'export')
COVERAGE = os.path.join(ROOT, 'copy', 'trace', 'merged', 'coverage.tsv')
FUNCMAP = os.path.join(ROOT, 'copy', 'replay', 'funcmap-4.1.0-4.1.5.json')
ENGDIFF = os.path.join(ROOT, 'copy', 'replay', 'engine-diff-4.1.0-4.1.5.tsv')

ROOTS = {'4b': 0x00933990, '4d': 0x0091cd80, '4f': 0x00912020, '4a': 0x0093e8a0}
STOP_4C = {0x0094a690, 0x00928d20}
DONE_PORT = ('ported', 'fn-verified', 'subsystem-verified')
DONE_VERIFY = ('fn-verified', 'subsystem-verified')
# The MATCH random wrappers (same set as batch-4a.tsv's rand column).
RAND_WRAPPERS = {0x00982790, 0x008c68e0, 0x008c6900, 0x008c5550, 0x008c5580}
GIANT = 8 * 1024
LARGE = 2000

# Proposed porting streams (the plan is written to copy/p3/streams.md with
# --streams). Seeds are taken in order; each seed claims itself and every
# listed function below it that no earlier seed claimed. The order puts the
# shared bottom of the graph with the stream that needs it first: 00912020
# (4f) is called by the 4d root, the 4b root and action, so its stream takes
# the leaves they share. Whatever no seed reaches goes to DEFAULT_STREAM.
STREAMS = {
    'F': '4f giant 00912020 and the leaf helpers it shares with 4b / 4d',
    'D': '4d root 0091cd80, then the referee chain, the per-player hub 00957580 and the 4d tops',
    'B': '4b giant 00933990 and 00920200',
    'C': 'the 00921510 / 00932250 cycle (giant) with 0091f280 and 0090f900',
    'E': '4d subtrees with no gate: 0096cb00 (giant, with its sort callbacks), 008f9510, tactics loads',
    'A': 'action 0093e8a0 (giant, last), first the helpers only the 4c roots call',
}
STREAM_SEEDS = [
    ('F', 0x00912020),                     # first: the 4d root, the 4b root and action all call it
    ('D', 0x009581a0),                     # point_at: the ball-player branch is unported; the 4d root needs it
    ('D', 0x0091cd80),
    ('B', 0x00933990), ('B', 0x00920200),
    ('C', 0x00921510), ('C', 0x00932250),
    ('E', 0x0096cb00), ('E', 0x00968300), ('E', 0x008f9510), ('E', 0x00968f30), ('E', 0x0096af40),
    ('E', 0x00961ea0), ('E', 0x0096bcc0), ('E', 0x008c0880), ('E', 0x008fd920), ('E', 0x00966470),
    ('E', 0x00966a40), ('E', 0x008d20c0), ('E', 0x008d2120), ('E', 0x008f7490), ('E', 0x0095d880),
    ('E', 0x00903be0), ('E', 0x0096a1e0), ('E', 0x0096a2f0),
    ('D', 0x008d9950),                     # apply_referee_decision: the rest of 4d below it
    ('A', 0x0093e8a0),                     # action: last; its own callees are all claimed above
]
DEFAULT_STREAM = 'A'


def h(a):
    return f'{a:08x}'


def rows(path):
    with open(path, encoding='utf-8') as f:
        lines = [l for l in f if not l.startswith('#') and l.strip()]
    head = lines[0].rstrip('\n').split('\t')
    return [dict(zip(head, l.rstrip('\n').split('\t'))) for l in lines[1:]]


def progress_batches(cl, status):
    """Batch per engine function exactly as progress.py files it."""
    start_only, cov = set(), {}
    for r in rows(COVERAGE):
        f, c, s = int(r['address'], 16), int(r['calls'] or 0), int(r.get('start_calls') or 0)
        cov[f] = (c, s)
        if s and s == c:
            start_only.add(f)
    batch = trace_match.assign_batches('4.1.5', cl, start_only)
    in4a = {int(r['address'], 16) for r in rows(os.path.join(HERE, 'batch-4a.tsv'))}
    for f, r in cl.items():
        if r['class'] != 'engine':
            continue
        if f in in4a:
            batch[f] = '4a'
        elif batch.get(f) == '4a' and status.get(f) not in DONE_VERIFY:
            batch[f] = 'shared'
    return batch, cov


def signatures(want):
    """Calling convention and stack argument count per function, and a guess
    of the object from the largest field offset read through param_1."""
    out = {}
    pat = re.compile(r'^\S.*?\b\w*?([0-9a-f]{8})\((.*)\)\s*$')
    d = os.path.join(EXPORT, 'decomp')
    for root, _, files in os.walk(d):
        for fn in files:
            lines = open(os.path.join(root, fn), errors='replace').read().split('\n')
            i = 0
            while i < len(lines):
                m = pat.match(lines[i])
                if m and int(m.group(1), 16) in want and int(m.group(1), 16) not in out:
                    sig = lines[i]
                    j = i + 1
                    offs = []
                    while j < len(lines) and lines[j] != '}':
                        offs += [int(x, 16) for x in re.findall(r'param_1 \+ 0x([0-9a-f]+)', lines[j])]
                        j += 1
                    conv = ('thiscall' if '__thiscall' in sig else 'fastcall' if '__fastcall' in sig
                            else 'stdcall' if '__stdcall' in sig else 'cdecl')
                    args = m.group(2).strip()
                    n = 0 if args in ('', 'void') else args.count(',') + 1
                    obj = ''
                    if conv in ('thiscall', 'fastcall') and offs:
                        mx = max(offs)
                        obj = 'MATCH?' if mx >= 0x40000 else 'MATCH_PLAYER?' if mx >= 0x700 else 'MATCH_PERSON?'
                    out[int(m.group(1), 16)] = (conv, n - (1 if conv in ('thiscall', 'fastcall') else 0), obj)
                    i = j
                i += 1
    return out


def sccs(nodes, succ):
    """Tarjan, iterative. Returns list of components (lists)."""
    index, low, on, st, comps = {}, {}, set(), [], []
    n = [0]
    for v0 in sorted(nodes):
        if v0 in index:
            continue
        work = [(v0, iter(sorted(succ[v0])))]
        index[v0] = low[v0] = n[0]; n[0] += 1; st.append(v0); on.add(v0)
        while work:
            v, it = work[-1]
            w = next(it, None)
            if w is not None:
                if w not in index:
                    index[w] = low[w] = n[0]; n[0] += 1; st.append(w); on.add(w)
                    work.append((w, iter(sorted(succ[w]))))
                elif w in on:
                    low[v] = min(low[v], index[w])
                continue
            work.pop()
            if work:
                low[work[-1][0]] = min(low[work[-1][0]], low[v])
            if low[v] == index[v]:
                c = []
                while True:
                    w = st.pop(); on.discard(w); c.append(w)
                    if w == v:
                        break
                comps.append(c)
    return comps


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=os.path.join(HERE, 'batch-p3.tsv'))
    ap.add_argument('--json', default=None, help='also dump the analysis (scratch use)')
    ap.add_argument('--streams', default=None, help='write the stream plan (markdown), e.g. copy/p3/streams.md')
    a = ap.parse_args()

    trace_match.oracle_lib.set_target('4.1.5')
    cl = trace_match.closure('4.1.5')
    eng = {f for f, r in cl.items() if r['class'] == 'engine'}
    status = {int(r['address'], 16): r['status'] for r in rows(os.path.join(HERE, 'port-ledger.tsv'))}
    ported = set(trace_match.ported()) | {f for f, s in status.items() if s in DONE_PORT}
    pbatch, cov = progress_batches(cl, status)

    # Edges: Ghidra calls plus the closure disassembler's direct edges.
    closure_mod.configure('4.1.5')
    prog = closure_mod.Program()
    dis = closure_mod.Disasm(prog)
    g = collections.defaultdict(set)
    for f, ts in trace_match.calls_graph('4.1.5').items():
        g[f] |= ts
    indirect = {}               # fn -> [(site, kind, slot)]
    vt_target = collections.defaultdict(set)   # fn -> how it is reached indirectly
    imports = collections.defaultdict(set)     # fn -> CRT imports called through the IAT pointer
    for f in sorted(eng):
        if f not in prog.funcs:            # code entries only the closure's disassembly found
            prog.funcs[f] = ('', int(cl[f]['bytes'] or 1))
            bisect.insort(prog.entries, f)
            prog.synthetic.add(f)
        edges, ind = dis.scan(f)
        for t, how in edges:
            if how in ('direct', 'table', 'fnref'):
                g[f].add(t)
            if how in ('table', 'fnref'):
                vt_target[t].add(f'{how}:{f:08x}')
            if how == 'import' and t in dis.iat:
                imports[f].add(dis.iat[t].split('::')[-1])
        indirect[f] = ind
    for cls, vt in prog.vtables.items():
        for s, t in vt.items():
            if t in eng:
                vt_target[t].add(f'vt:{cls}[{s}]')
    for f in eng:
        v = cl[f].get('via', '')
        if v.startswith('vcall') or v.startswith('container'):
            vt_target[f].add(v)

    # Engine vtable slots, as the closure resolves them.
    slots = collections.defaultdict(set)
    for cls, vt in prog.vtables.items():
        if closure_mod.ENGINE_CLASS.match(cls) and not closure_mod.ENGINE_CLASS_EXCLUDE.search(cls):
            for s, t in vt.items():
                slots[s].add(t)

    def todo(f):
        return f in eng and f not in ported

    # Descent from each root, stopping at ported functions and the 4c roots.
    def reach(start):
        seen, st = set(), [start]
        while st:
            f = st.pop()
            if f in seen:
                continue
            seen.add(f)
            st += [t for t in g.get(f, ()) if todo(t) and t not in STOP_4C and t != f]
        return seen
    reached = {b: reach(r) for b, r in ROOTS.items()}
    allr = set().union(*reached.values())
    want_prog = {f for f in eng if pbatch.get(f) in ('shared', '4b', '4d', '4f')
                 and status.get(f) not in DONE_VERIFY}
    extra_roots = sorted(want_prog - allr)
    S = set(allr)
    for f in extra_roots:
        S |= reach(f)
    S = {f for f in S if todo(f) or f in want_prog}
    touched_4c = sorted({t for f in S for t in g.get(f, ()) if t in STOP_4C})

    succ = {f: {t for t in g.get(f, ()) if t in S and t != f} for f in S}
    comps = sccs(S, succ)
    comp_of = {}
    cyc = {}
    k = 0
    for c in comps:
        for f in c:
            comp_of[f] = id(c)
        if len(c) > 1 or any(f in g.get(f, ()) for f in c):
            k += 1
            for f in c:
                cyc[f] = f'C{k}' + ('' if len(c) > 1 else 'self')
    # Cycles that close only through a 4c root (cut above, as the descent
    # stops there): marked +4c so the gate is visible.
    S4 = S | STOP_4C
    succ4 = {f: {t for t in g.get(f, ()) if t in S4 and t != f} for f in S4}
    cyc4 = []
    for c in sccs(S4, succ4):
        if len(c) > 1 and set(c) & STOP_4C:
            cyc4.append(sorted(c))
            for f in c:
                if f in S:
                    cyc[f] = (cyc.get(f, '') + '+4c:' + ','.join(h(x) for x in sorted(set(c) & STOP_4C))).lstrip('+')
    clev = {}
    for c in comps:            # Tarjan emits components in reverse topological order
        cid = id(c)
        out = {comp_of[t] for f in c for t in succ[f]} - {cid}
        clev[cid] = 1 + max((clev[o] for o in out), default=-1)
    level = {f: clev[comp_of[f]] for f in S}

    sig = signatures(S)
    funcmap = json.load(open(FUNCMAP))['pairs']
    rev = {v[0]: (k410, v[1]) for k410, v in funcmap.items()}
    ediff = {}
    for line in open(ENGDIFF):
        p = line.rstrip('\n').split('\t')
        if len(p) >= 2 and p[0] in ('CHANGED', 'NOPAIR'):
            ediff[p[1]] = p[0].lower()
    rand_fns = {f for f, r in cl.items() if r['name'].startswith('RANDOM::')
                or closure_mod.RANDOM_RANGE[0] <= f < closure_mod.RANDOM_RANGE[1]}
    rand_fns |= RAND_WRAPPERS

    def icalls(f):
        out = []
        for site, kind, slot in indirect.get(f, ()):
            if kind == 'vcall' and slot in slots:
                c = slots[slot]
                un = sorted(h(t) for t in c if todo(t))
                out.append(f'{kind}{slot}@{site:x}=>{len(c)}' + (f'({",".join(un)})' if un else ''))
            else:
                out.append(f'{kind}{"" if slot is None else slot}@{site:x}')
        out += [f'imp:{n}' for n in sorted(imports.get(f, ())) if n in ('qsort', 'bsearch')]
        return out

    rows_out = []
    for f in S:
        r = cl[f]
        n = int(r['bytes'] or 0)
        deps = sorted(t for t in succ[f])
        pdeps = sorted(t for t in g.get(f, ()) if t in ported and t not in S)
        crt = sorted(t for t in g.get(f, ()) if t in cl and cl[t]['class'] == 'crt')
        sh = ','.join(b for b in ('4b', '4d', '4f', '4a') if f in reached[b])
        rnd = 'rand' if any(t in rand_fns for t in g.get(f, ())) else ''
        conv, nargs, guess = sig.get(f, ('?', '?', ''))
        obj = r['name'].split('::')[0] if '::' in r['name'] else guess
        a410 = r.get('a410', '')
        pair = rev.get(h(f), ('', ''))
        rows_out.append(dict(
            address=h(f), name=r['name'], bytes=n, a410=a410, vs410=r.get('vs410', ''),
            pair=pair[1], ediff=ediff.get(a410, 'same' if a410 else ''),
            level=level[f], deps=' '.join(map(h, deps)), ported=' '.join(map(h, pdeps)),
            crt=' '.join(map(h, crt)), shared=sh, rand=rnd, this=obj, args=f'{conv}/{nargs}',
            pbatch=pbatch.get(f, ''), status=status.get(f, ''),
            reach='root' if f in ROOTS.values() else ('progress-only' if f not in allr else 'yes'),
            calls=cov.get(f, (0, 0))[0], start_calls=cov.get(f, (0, 0))[1],
            cycle=cyc.get(f, ''), vtarget=' '.join(sorted(vt_target.get(f, ()))),
            icalls=' '.join(icalls(f)), deps4c=' '.join(h(t) for t in g.get(f, ()) if t in STOP_4C),
        ))
    rows_out.sort(key=lambda x: (x['level'], x['bytes'], x['address']))
    stream_order = {st: i for i, st in enumerate(STREAMS)}

    streams = split_streams(rows_out)
    for x in rows_out:
        st = streams[x['address']]
        x['stream'] = st
        x['sub'] = f'{st}-{x["level"] + 1}' + ('G' if x['bytes'] >= GIANT else 'L' if x['bytes'] >= LARGE else '')
    rows_out.sort(key=lambda x: (stream_order[x['stream']], x['level'], x['bytes'], x['address']))
    if a.streams:
        write_streams(a.streams, rows_out)

    cols = ['order', 'address', 'name', 'bytes', 'a410', 'vs410', 'level', 'sub', 'deps', 'ported', 'crt',
            'shared', 'rand', 'this', 'args', 'stream', 'pbatch', 'status', 'reach', 'calls', 'start_calls',
            'cycle', 'vtarget', 'icalls', 'deps4c', 'pair', 'ediff']
    with open(a.out, 'w') as out:
        out.write(HEADER.format(n=len(rows_out), kb=sum(x['bytes'] for x in rows_out) / 1024,
                                c4=' '.join(map(h, touched_4c)) or 'none',
                                cyc4='; '.join(' '.join(map(h, c)) for c in cyc4) or 'none'))
        out.write('\t'.join(cols) + '\n')
        for i, x in enumerate(rows_out):
            x['order'] = i + 1
            out.write('\t'.join(str(x[c]) for c in cols) + '\n')
    if a.json:
        json.dump(dict(rows=rows_out, extra_roots=list(map(h, extra_roots)),
                       not_in_progress=[x['address'] for x in rows_out if x['pbatch'] not in ('shared', '4b', '4d', '4f')],
                       touched_4c=list(map(h, touched_4c))), open(a.json, 'w'), indent=1)
    summary(rows_out)


def split_streams(rs):
    """Stream per function, from STREAM_SEEDS (see there)."""
    by = {x['address']: x for x in rs}
    succ = {a: x['deps'].split() for a, x in by.items()}
    seeds = {h(f) for _, f in STREAM_SEEDS}
    out = {}
    for st, f in STREAM_SEEDS:
        todo = [h(f)]
        while todo:
            a = todo.pop()
            if a not in by or a in out or (a in seeds and a != h(f)):
                continue
            out[a] = st
            todo += succ[a]
    for a in by:
        out.setdefault(a, DEFAULT_STREAM)
    return out


def write_streams(path, rs):
    """Markdown plan: per stream the bottom-up order, the giants and the
    gates (functions of other streams that must be done first)."""
    by = {x['address']: x for x in rs}
    lines = ['# P3 porting streams (generated by tools/match-oracle/batch_p3.py --streams)', '',
             'Order within a stream is bottom-up: level, then size. G = giant (8 KB or more, '
             'block-by-block work), L = 2 KB or more. A gate is a function of another stream that a '
             'function of this stream calls: it must be verified before that function can be.', '']
    tot = collections.defaultdict(lambda: [0, 0])
    for x in rs:
        tot[x['stream']][0] += 1
        tot[x['stream']][1] += x['bytes']
    lines += ['| stream | content | functions | KB |', '| --- | --- | ---: | ---: |']
    for st in STREAMS:
        lines.append(f'| {st} | {STREAMS[st]} | {tot[st][0]} | {tot[st][1] / 1024:.1f} |')
    lines.append(f'| all | | {len(rs)} | {sum(x["bytes"] for x in rs) / 1024:.1f} |')
    lines.append('')
    for st in STREAMS:
        mine = [x for x in rs if x['stream'] == st]
        lines += [f'## Stream {st}: {STREAMS[st]}', '']
        gates = collections.defaultdict(list)
        for x in mine:
            for d in x['deps'].split():
                if by[d]['stream'] != st:
                    gates[(by[d]['stream'], d)].append(x['address'])
            for d in x['deps4c'].split():
                gates[('4c root, outside P3', d)].append(x['address'])
        if gates:
            lines.append('Gates:')
            for (gs, d), need in sorted(gates.items()):
                size = f', {by[d]["bytes"]} B' if d in by else ''
                lines.append(f'- {d} ({gs}{size}) before {", ".join(sorted(set(need)))}')
        else:
            lines.append('Gates: none.')
        lines += ['', '| # | address | name | bytes | level | sub | real calls | notes |',
                  '| ---: | --- | --- | ---: | ---: | --- | ---: | --- |']
        for i, x in enumerate(mine):
            notes = []
            if x['cycle']:
                notes.append('cycle ' + x['cycle'])
            if x['status']:
                notes.append('ledger ' + x['status'])
            if x['vtarget']:
                notes.append('indirect target')
            if x['icalls']:
                notes.append(f'{len(x["icalls"].split())} indirect calls')
            if x['reach'] == 'progress-only':
                notes.append('not under the 4 roots')
            if x['vs410'] != 'same':
                notes.append('vs 4.1.0: ' + x['vs410'])
            lines.append(f'| {i + 1} | {x["address"]} | {x["name"]} | {x["bytes"]} | {x["level"]} | {x["sub"]} | '
                         f'{x["calls"]} | {"; ".join(notes)} |')
        lines.append('')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    open(path, 'w').write('\n'.join(lines) + '\n')


def summary(rs):
    t = collections.defaultdict(lambda: [0, 0])
    s = collections.defaultdict(lambda: [0, 0])
    for x in rs:
        t[x['sub']][0] += 1; t[x['sub']][1] += x['bytes']
        s[x['stream']][0] += 1; s[x['stream']][1] += x['bytes']
    print('functions', len(rs), 'bytes', sum(x['bytes'] for x in rs))
    print('by stream:', ', '.join(f'{k} {v[0]}/{v[1]}' for k, v in sorted(s.items())))
    print('by sub-batch:', ', '.join(f'{k} {v[0]}/{v[1]}' for k, v in sorted(t.items())))


HEADER = '''# Batch P3 call analysis (P3-M, 2026-12-07): {n} engine functions, {kb:.1f} KB, on cm0304.exe 4.1.5.
# Generated by tools/match-oracle/batch_p3.py from copy/re/cm0304-4.1.5-chs/export/calls.tsv (plus the
# direct / table / fnref edges of closure.py's disassembler), closure-4.1.5.tsv, port-ledger.tsv,
# src/test/ports*.js and copy/trace/merged/coverage.tsv. Addresses, names, sizes and counts only.
# Roots: 4b 00933990, 4d 0091cd80, 4f 00912020, 4a 0093e8a0 (action), plus every function progress.py
#   files under shared / 4b / 4d / 4f that is not verified. Descent stops at ported functions
#   (ports*.js, or ledger ported / fn-verified / subsystem-verified) and at the 4c roots. 4c roots
#   called from listed functions: {c4} (column deps4c).
# level: 0 = calls no listed function; n = 1 + the highest level among its listed callees, a call
#   cycle counting as one node (column cycle: C<k> = members of one cycle, C<k>self = calls itself,
#   +4c:<root> = also on a cycle through that 4c root). Cycles through the 4c roots: {cyc4}.
# sub: <stream>-<level+1>, G = giant (8 KB or more, block-by-block work), L = 2 KB or more.
# deps: listed callees. ported: callees already ported. crt: CRT / library callees.
# shared: which of the roots (4b, 4d, 4f, 4a) reach it. rand: calls a RANDOM method.
# this / args: object (from the name, else a guess `?` from the largest param_1 offset in the 4.1.5
#   decompile) and calling convention / stack argument count from the same decompile.
# Rows are grouped by stream, bottom-up within a stream (level, then size).
# stream: proposed porting stream (STREAM_SEEDS; plan with --streams). pbatch: batch as progress.py files it.
# status: ledger status (blank = not in the ledger). reach: yes (from a root), root, or progress-only.
# calls / start_calls: calls in the merged real-match traces / of them during the match build.
# vtarget: reached indirectly (vt:<class>[slot] in a vtable, fnref:<function taking its address> /
#   table pointer, closure via). The fnref targets here are qsort comparators.
# icalls: indirect calls it makes: <kind><slot>@<site>; vcall: =>N engine vtable candidates (the
#   unported ones in brackets); ptrcall: through a pointer in an embedded object (containers,
#   streams); logger: the random logger at MATCH+0x427a8; reg / gptr: unresolved; imp:qsort: calls
#   the CRT qsort (the comparators are the fnref targets it names).
# pair: how the 4.1.0 partner was paired (funcmap). ediff: verdict of engine-diff-4.1.0-4.1.5.tsv on a410.
'''

if __name__ == '__main__':
    main()
