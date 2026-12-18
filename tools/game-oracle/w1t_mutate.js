// W1-T: one sampled-mutation tool for the W1 legs (decision G5: V-B code is
// verified with at most N mutants per function, drawn with a fixed seed).
//
// Mutants: the leg tools' operators and enumeration (w1f/w1g/w1h_mutate.js
// OPS; a mutant number here is the same number there, checked by --list
// against them). A function's mutants are those whose first changed
// character lies in its own code: the arrow of its PORTS entry, the
// top-level functions that arrow calls by name and, through them, every
// top-level function reached by name that is not itself called from another
// PORTS entry (a shared helper is in the pool of each port that reaches it).
//
// Units (the same checks as the leg tools, at a finer grain):
//   step:<call>          a whole load step from its snapshots (game-cmp);
//   cases:<key>#<n>      one targeted case;
//   trace:<name>#<rec>   one traced call (its in-record), with the read check.
// Which units can see a mutant: an explicit record, made by --map. The
// target file is instrumented (a counter call at the entry of every function
// and arrow, found with a small tokenizer) and every unit is run once on the
// unmutated code; the map keeps, per unit, the functions it entered. A
// mutant inside function F can only change a unit that enters F (before the
// first entry the run is the unmutated one), so it runs the units whose set
// has F (innermost function holding the mutated character). Mutants outside
// every function (module top level), and functions entered while the ports
// are registered, run every unit of the leg. Not V8 coverage (W1-E3, W1-GK).
//
// Speed: each worker process loads the inputs once (step states, case base
// states; a sha1 of every cached state is re-checked after each mutant that
// used it) and, per mutant, drops every src/ module from the require cache
// and loads the mutated module fresh. Workers take small batches; up to
// --jobs (<= 3) run at once. A mutant with no result within --alarm seconds
// is "timeout-1" (worker killed, batch resumed in a new worker); a worker
// that dies is "error-1". Both are re-run alone in a fresh process; a second
// timeout / crash is then a kill (CLAUDE.md), anything else replaces it.
//
//   node tools/game-oracle/w1t_mutate.js --leg h --file src/game/game-db-team.js --map
//   node tools/game-oracle/w1t_mutate.js --leg h --file ... --fns 0044bab0,00752240|all [--n 20] [--seed 20261217]
//        [--jobs 3] [--batch 12] [--alarm 150] [--no-reuse] [--dry] [--log f]
//   node tools/game-oracle/w1t_mutate.js --leg h --file ... --ids 1,2,3|@file [--tag name]   (explicit mutants; no tsv write
//        unless --write; prints "#i line: text => verdict unit")
//   node tools/game-oracle/w1t_mutate.js --leg h --file ... --list | --pools | --count
//   (--worker: internal)
//
// Run it in a frozen copy of the tree (CLAUDE.md): --root <dir> (default: this
// file's tree). The verdicts go to tools/game-oracle/w1t-mutants.tsv of the
// tree the tool runs from (--tsv to change).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const Module = require('node:module');
const { spawn, execFileSync } = require('node:child_process');

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const has = k => argv.includes(k);
const ROOT = path.resolve(opt('--root', path.resolve(__dirname, '../..')));
const HERE = path.join(ROOT, 'tools/game-oracle');
const STEPS = path.join(ROOT, 'copy/game-oracle/steps/222');
const SEED = Number(opt('--seed', 20261217));
const N_SAMPLE = Number(opt('--n', 20));

// -- legs ---------------------------------------------------------------------
// files: the port files of the leg; dir: its trace and case fixtures;
// steps: the load steps (call sites); register(): the ports for a runtime
// (built after the modules are loaded fresh); spec / gap: the leg's test
// spec and known case gaps; tsv: the leg's own mutation verdicts.
const req = p => require(path.join(ROOT, p));
const LEGS = {
  f: { files: ['src/game/game-db-club.js', 'src/game/game-db-geo.js'], dir: 'w1f',
    steps: ['00749d43', '00749d80', '00749dc1', '00749e74', '00749f37'],
    register: () => { const L = req('src/game/game-db-link.js'); return R => L.register(R); },
    spec: 'src/test/game-dbf-spec.js', gap: () => req('src/test/game-dbf-check.js').knownGap, tsv: 'w1f-mutants.tsv' },
  g: { files: ['src/game/game-db-names.js'], dir: 'w1g', steps: ['00749e8e', '00749ea8', '00749ec2'],
    register: () => { const L = req('src/game/game-db-link.js'); const N = req('src/game/game-db-names.js'); return R => L.register(R, N.PORTS); },
    spec: 'src/test/game-dbg-spec.js', gap: null, tsv: 'w1g-mutants.tsv' },
  k: { files: ['src/game/game-events-cfg.js'], dir: 'w1k', steps: ['0043c3b1'],
    register: () => { const K = req('src/test/game-dbk-link.js'); return R => K.register(R); },
    spec: 'src/test/game-dbk-spec.js', gap: null, tsv: null },
  h: { files: ['src/game/game-db-people.js', 'src/game/game-db-team.js'], dir: 'w1h', steps: ['00749f85', '0074a004'],
    register: () => { const L = req('src/game/game-db-link.js'); const Load = req('src/game/game-load.js'); return R => { R.register(Load.PORTS); L.register(R); }; },
    spec: 'src/test/game-dbh-spec.js', gap: () => req('src/test/game-dbh-check.js').knownGap, tsv: 'w1h-mutants.tsv' },
};
const LEG = opt('--leg', null);
const CFG = LEGS[LEG];
if (!CFG) { console.error('--leg f|g|h|k'); process.exit(2); }
const TARGET = path.resolve(ROOT, opt('--file', CFG.files[0]));
const REL = path.relative(ROOT, TARGET);
const BASE = path.basename(TARGET);
const FIX = path.join(ROOT, 'copy/game-oracle', CFG.dir);
const MAPDIR = path.join(ROOT, 'copy/game-oracle/w1t');
const original = fs.readFileSync(TARGET, 'utf8');
const SHA = crypto.createHash('sha1').update(original).digest('hex');
const MAPFILE = path.join(MAPDIR, `map-${LEG}-${BASE.replace(/\.js$/, '')}.json`);

// -- mutants (the leg tools' enumeration, unchanged) ---------------------------
const OPS = [
  [/ < /g, ' <= '], [/ <= /g, ' < '], [/ > /g, ' >= '], [/ >= /g, ' > '],
  [/ === /g, ' !== '], [/ !== /g, ' === '], [/ && /g, ' || '], [/ \|\| /g, ' && '],
  [/ \+ /g, ' - '], [/ - /g, ' + '], [/ \* /g, ' / '], [/ \/ /g, ' * '],
  [/ & /g, ' | '], [/ \| /g, ' & '], [/ << /g, ' >> '], [/ >> /g, ' << '], [/ >>> /g, ' >> '],
  [/\b(0x[0-9a-f]+|\d+)\b/g, n => String(Number(n) + 1)],
  [/\b(0x[0-9a-f]+|\d+)\b/g, n => String(Number(n) - 1)],
  [/!/g, ''], [/\+\+/g, '--'], [/\bbreak;/g, ';'], [/\breturn 0;/g, 'return 1;'], [/\breturn 1;/g, 'return 0;'],
];
const OPNAME = ['<:<=', '<=:<', '>:>=', '>=:>', '===:!==', '!==:===', '&&:||', '||:&&', '+:-', '-:+', '*:/', '/:*',
  '&:|', '|:&', '<<:>>', '>>:<<', '>>>:>>', 'num+1', 'num-1', '!:', '++:--', 'break:;', 'ret0:1', 'ret1:0'];
const lines = original.split('\n');
const lineStart = [];
for (let li = 0, o = 0; li < lines.length; li++) { lineStart.push(o); o += lines[li].length + 1; }
const mutants = [];
for (let li = 0; li < lines.length; li++) {
  const full = lines[li];
  if (/^\s*(\/\/|$)/.test(full) || /require\(|module\.exports|root\.CM|'use strict'/.test(full)) continue;
  const cut = full.indexOf(' //');
  const line = cut >= 0 ? full.slice(0, cut) : full;
  const tail = cut >= 0 ? full.slice(cut) : '';
  OPS.forEach(([re, rep], oi) => {
    for (const mt of line.matchAll(new RegExp(re.source, 'g'))) {
      if (re.source === '!' && line[mt.index + 1] === '=') continue;
      const repl = typeof rep === 'function' ? rep(mt[0]) : rep;
      const mutated = line.slice(0, mt.index) + repl + line.slice(mt.index + mt[0].length);
      if (mutated !== line) mutants.push({ li, pos: lineStart[li] + mt.index, op: OPNAME[oi], text: mutated + tail, show: `${li + 1}: ${mutated.trim().slice(0, 140)}` });
    }
  });
}
const mutatedSource = i => { const s = lines.slice(); s[mutants[i].li] = mutants[i].text; return s.join('\n'); };

// -- functions of the target file (tokenizer) -----------------------------------
// Returns {fns: [{id, start, end, open, kind: 'block'|'expr', exprEnd, name, depth}]}:
// start = the parameters (or `function`), end = the closing brace / the end
// of the expression body; open = where the entry counter goes.
function scan(src) {
  const toks = [];
  const n = src.length;
  let i = 0;
  const isId = c => /[A-Za-z0-9_$]/.test(c);
  function skipTemplate(j) {           // j after the opening backtick; returns the index after the closing one
    while (j < n) {
      const c = src[j];
      if (c === '\\') { j += 2; continue; }
      if (c === '`') return j + 1;
      if (c === '$' && src[j + 1] === '{') {
        let d = 1; j += 2;
        while (j < n && d) {
          const e = src[j];
          if (e === '{') d++; else if (e === '}') d--;
          else if (e === '\'' || e === '"') { j = skipString(j + 1, e); continue; } else if (e === '`') { j = skipTemplate(j + 1); continue; }
          j++;
        }
        continue;
      }
      j++;
    }
    return j;
  }
  function skipString(j, q) { while (j < n && src[j] !== q) { if (src[j] === '\\') j++; j++; } return j + 1; }
  while (i < n) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i + 2) + 2; continue; }
    if (c === '\'' || c === '"') { i = skipString(i + 1, c); toks.push({ t: 'str', p: i }); continue; }
    if (c === '`') { const s = i; i = skipTemplate(i + 1); toks.push({ t: 'str', p: s }); continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (isId(c)) { const s = i; while (i < n && isId(src[i])) i++; toks.push({ t: 'id', v: src.slice(s, i), p: s }); continue; }
    if (c === '=' && src[i + 1] === '>') { toks.push({ t: '=>', p: i }); i += 2; continue; }
    if (c === '.' && src[i + 1] === '.' && src[i + 2] === '.') { toks.push({ t: '...', p: i }); i += 3; continue; }
    toks.push({ t: c, p: i }); i++;
  }
  // bracket matching
  const match = new Array(toks.length).fill(-1), st = [];
  toks.forEach((k, j) => {
    if (k.t === '(' || k.t === '[' || k.t === '{') st.push(j);
    else if (k.t === ')' || k.t === ']' || k.t === '}') { const o = st.pop(); if (o === undefined) throw new Error('unbalanced at ' + k.p); match[o] = j; match[j] = o; }
  });
  if (st.length) throw new Error('unbalanced brackets');
  const fns = [];
  toks.forEach((k, j) => {
    if (k.t === 'id' && k.v === 'function') {
      let q = j + 1;
      let name = null;
      if (toks[q] && toks[q].t === 'id') name = toks[q++].v;
      if (!toks[q] || toks[q].t !== '(') return;
      const b = match[q] + 1;
      if (!toks[b] || toks[b].t !== '{') return;
      fns.push({ start: k.p, end: toks[match[b]].p + 1, open: toks[b].p + 1, kind: 'block', name });
    } else if (k.t === '=>') {
      let s;
      const pv = toks[j - 1];
      if (pv.t === ')') s = toks[match[j - 1]].p;
      else if (pv.t === 'id') s = pv.p;
      else return;
      const nx = toks[j + 1];
      if (nx.t === '{') { fns.push({ start: s, end: toks[match[j + 1]].p + 1, open: nx.p + 1, kind: 'block' }); return; }
      // expression body: up to the first , ; ) ] } at its own depth
      let q = j + 1;
      while (q < toks.length) {
        const t = toks[q].t;
        if (t === '(' || t === '[' || t === '{') { q = match[q] + 1; continue; }
        if (t === ',' || t === ';' || t === ')' || t === ']' || t === '}') break;
        q++;
      }
      fns.push({ start: s, end: toks[q].p, open: nx.p, exprEnd: toks[q].p, kind: 'expr' });
    }
  });
  // names of top-level declarations: `function x(` / `const x = (...) =>` / `const x = y =>`
  for (const f of fns) {
    if (f.name) continue;
    const before = src.slice(Math.max(0, src.lastIndexOf('\n', f.start) + 1), f.start);
    const m = /^\s*(?:const|let|var)\s+(\w+)\s*=\s*$/.exec(before);
    if (m) f.name = m[1];
  }
  fns.sort((a, b) => a.start - b.start || b.end - a.end);
  fns.forEach((f, id) => { f.id = id; });
  return fns;
}
const FNS = scan(original);
// the innermost function holding position pos (null: module top level)
function fnAt(pos) {
  let best = null;
  for (const f of FNS) if (f.start <= pos && pos < f.end && (!best || f.end - f.start <= best.end - best.start)) best = f;
  return best;
}
function instrumented() {
  const ins = [];
  for (const f of FNS) {
    if (f.kind === 'block') ins.push([f.open, `__w1tHit(${f.id});`]);
    else { ins.push([f.open, `(__w1tHit(${f.id}), `]); ins.push([f.exprEnd, ')']); }
  }
  ins.sort((a, b) => b[0] - a[0]);
  let s = original;
  for (const [p, t] of ins) s = s.slice(0, p) + t + s.slice(p);
  return s;
}

// -- each port's own code ---------------------------------------------------------
// {addr: [function ids]}: the PORTS-entry arrow, the named top-level
// functions it calls and the named functions reached from them that are no
// other entry's direct callee (ranges hold their nested functions).
function pools() {
  const top = FNS.filter(f => f.name && !FNS.some(g => g !== f && g.start <= f.start && f.end <= g.end && g.name && g.start < f.start)
    && !/^\s{4,}/.test(original.slice(original.lastIndexOf('\n', f.start) + 1, f.start)));
  const byName = new Map(top.map(f => [f.name, f]));
  const calls = f => {
    const body = original.slice(f.start, f.end);
    return [...byName.keys()].filter(k => k !== f.name && new RegExp('\\b' + k + '\\b').test(body));
  };
  const pi = original.indexOf('const PORTS');
  if (pi < 0) return {};
  const ports = {};
  const pf = FNS.find(f => f.start === undefined);
  void pf;
  // the PORTS object: its entries are lines "0xADDR: <arrow>"
  const open = original.indexOf('{', pi);
  let d = 0, e = open;
  for (; e < original.length; e++) { if (original[e] === '{') d++; else if (original[e] === '}' && --d === 0) break; }
  const re = /0x([0-9a-f]{8}):\s*/g;
  re.lastIndex = open;
  let m;
  while ((m = re.exec(original)) && m.index < e) {
    const at = m.index + m[0].length;
    const arrow = FNS.find(f => f.start === at) || null;
    ports[m[1]] = arrow;
  }
  const direct = {};
  for (const [a, ar] of Object.entries(ports)) direct[a] = ar ? calls(ar) : [];
  const roots = new Set(Object.values(direct).flat());
  const out = {};
  for (const [a, ar] of Object.entries(ports)) {
    const seen = new Set(), todo = [...direct[a]];
    while (todo.length) {
      const nm = todo.pop();
      if (seen.has(nm)) continue;
      seen.add(nm);
      for (const c of calls(byName.get(nm))) if (!roots.has(c) || direct[a].includes(c)) todo.push(c);
    }
    const ranges = [...seen].map(nm => byName.get(nm)).concat(ar ? [ar] : []);
    out[a] = ranges.map(f => [f.start, f.end]);
  }
  return out;
}
const POOLS = pools();
const poolOf = a => mutants.map((m, i) => i).filter(i => POOLS[a].some(([s, e]) => s <= mutants[i].pos && mutants[i].pos < e));

// -- seeded sample -------------------------------------------------------------------
function mulberry32(a) {
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function sample(a, n = N_SAMPLE, seed = SEED) {
  const pool = poolOf(a);
  const rnd = mulberry32((seed ^ parseInt(a, 16)) >>> 0);
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  return { pool: poolOf(a).length, ids: pool.slice(0, n).sort((x, y) => x - y) };
}

// -- units -------------------------------------------------------------------------
// Fresh modules for each mutant: every src/ module leaves the require cache;
// the target compiles from `override`.
let override = null;
const comp = Module.prototype._compile;
Module.prototype._compile = function (content, filename) {
  return comp.call(this, override !== null && filename === TARGET ? override : content, filename);
};
function freshModules(src) {
  const SRC = path.join(ROOT, 'src') + path.sep;
  for (const k of Object.keys(require.cache)) if (k.startsWith(SRC)) delete require.cache[k];
  override = src;
  const M = {
    T: req('src/test/game-trace.js'), GS: req('src/game/game-state.js'), cmp: req('src/game/game-cmp.js'),
    spec: req(CFG.spec).spec, gap: CFG.gap ? CFG.gap() : null,
  };
  M.register = CFG.register();
  req(REL);                                 // loaded even if no unit needs it (module-level throws count)
  return M;
}

// cached inputs (plain data; sha1 re-checked after each mutant that used them)
const CACHE = new Map();
function stateHash(st) {
  const h = crypto.createHash('sha1');
  for (const r of Object.keys(st.regions).sort()) { const g = st.regions[r]; h.update(r + g.lo + ':' + g.len); h.update(g.buf.subarray(0, g.len)); }
  h.update(JSON.stringify([st.brk, st.live, st.tick, st.rand, st.tm, st.nextFind, [...st.sizes].length]));
  for (const [k, o] of [...st.files].sort((p, q) => p[0] - q[0])) { h.update(`${k}|${o.path}|${o.pos}|${o.mode}`); h.update(o.data); }
  return h.digest('hex');
}
function cached(key, make) {
  if (!CACHE.has(key)) { const v = make(); CACHE.set(key, { v, sha: v.states ? v.states.map(stateHash).join() : null }); }
  const c = CACHE.get(key);
  USED.add(key);
  return c.v;
}
let USED = new Set();
function checkCacheIntact() {
  for (const k of USED) {
    const c = CACHE.get(k);
    if (c.sha !== null && c.v.states.map(stateHash).join() !== c.sha) { CACHE.delete(k); return k; }
  }
  return null;
}

function stepInputs(M, call) {
  return cached('step:' + call, () => {
    const idx = M.GS.stepIndex(STEPS).records;
    const pre = idx.findIndex(r => r.kind === 'pre' && r.call === call);
    const post = idx.findIndex(r => r.kind === 'post' && r.pre === pre);
    const before = M.GS.replaySteps(STEPS, pre), after = M.GS.replaySteps(STEPS, post);
    return { states: [before, after], before, after };
  });
}
function runStep(M, call) {
  const { before, after } = stepInputs(M, call);
  const meta = before.meta, esp = meta.esp - 4, a = meta.args;
  const R = M.T.runtimeAt(before, esp);
  M.register(R);
  const eax = R.call(parseInt(meta.callee, 16), meta.ecx, a[0], a[1], a[2], a[3]);
  const got = M.GS.stateOf(R.m, R.env, after);
  const r = M.cmp.compare(after, got);
  const okEax = (eax & 0xff) === (after.meta.eax & 0xff);
  return (!r.equal || r.dead_bytes_differ || !okEax) ? 'step:' + STEPKEY(call) : null;
}
const STEPKEY = c => c;

// cases: src/test/game-dbg-check.js checkCasesIn, one case at a time, with
// the base states cached (one replay of a base trace for all its records)
const THISCALL_STREAM = new Set([0x009741b0, 0x009741e0, 0x009742a0, 0x00974250, 0x009742f0, 0x009747d0, 0x009754e0]);
function caseFiles() {
  const dir = path.join(FIX, 'cases');
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter(x => x.endsWith('.cases')).sort() : [];
}
function caseRecords(M, f) {
  return cached('caserecs:' + f, () => ({ states: null, recs: [...M.T.records(path.join(FIX, 'cases', f))] })).recs;
}
// one anchor state per base trace (its first needed record) and, for the
// other needed records, the 4 KB pages that differ from it plus the small
// parts (allocator tables, files): 99 full states of leg H would be 4 GB
const PAGE = 4096;
function snapDiff(anchor, st) {
  const regs = {};
  for (const [r, g] of Object.entries(st.regions)) {
    const a = anchor.regions[r];
    const pages = [];
    for (let p = 0; p < g.len; p += PAGE) {
      const n = Math.min(PAGE, g.len - p);
      if (a.lo === g.lo && p + n <= a.len && Buffer.compare(Buffer.from(g.buf.buffer, g.buf.byteOffset + p, n), Buffer.from(a.buf.buffer, a.buf.byteOffset + p, n)) === 0) continue;
      pages.push([p, g.buf.slice(p, p + n)]);
    }
    regs[r] = { lo: g.lo, len: g.len, pages };
  }
  return { regs, rest: cloneState(Object.assign({}, st, { regions: {} })) };
}
function fromDiff(anchor, d) {
  const regions = {};
  for (const [r, x] of Object.entries(d.regs)) {
    const a = anchor.regions[r];
    const buf = new Uint8Array(Math.max(x.len, a.buf.length));
    if (a.lo === x.lo) buf.set(a.buf.subarray(0, Math.min(a.len, x.len)));
    for (const [p, b] of x.pages) buf.set(b, p);
    regions[r] = Object.assign({}, a, { lo: x.lo, len: x.len, buf });
  }
  return Object.assign(cloneState(d.rest), { regions });
}
// a fresh copy of the state at record rec of a base trace
function baseState(M, base, rec) {
  const all = cached('bases:' + base, () => {
    const want = new Set();
    for (const f of caseFiles()) for (const r of M.T.records(path.join(FIX, 'cases', f))) if (r.header.meta.base === base) want.add(r.header.meta.rec);
    const out = new Map();
    const st = M.GS.emptyState();
    let k = 0, anchor = null;
    const max = Math.max(...want);
    for (const r of M.T.records(path.join(FIX, base + '.trace'))) {
      M.T.apply(st, r);
      if (want.has(k)) {
        if (!anchor) { anchor = cloneState(st); out.set(k, null); } else out.set(k, snapDiff(anchor, st));
      }
      if (k++ >= max) break;
    }
    return { states: [anchor], anchor, map: out };
  });
  if (!all.map.has(rec)) throw new Error(`no record ${rec} of ${base}`);
  const d = all.map.get(rec);
  return d === null ? cloneState(all.anchor) : fromDiff(all.anchor, d);
}
function cloneState(st) {
  const regions = {};
  for (const [r, g] of Object.entries(st.regions)) regions[r] = Object.assign({}, g, { buf: g.buf.slice() });
  return Object.assign({}, st, {
    regions, sizes: new Map(st.sizes), free: new Map([...st.free].map(([k, v]) => [k, v.slice()])),
    files: new Map([...st.files].map(([k, o]) => [k, Object.assign({}, o)])),
    finds: new Map([...st.finds].map(([k, v]) => [k, v.map(x => x.slice())])),
    vfs: { overlay: new Map(st.vfs.overlay), deleted: new Set(st.vfs.deleted), dirs: new Set(st.vfs.dirs) },
  });
}
function peek32(st, addr) {
  for (const g of Object.values(st.regions)) {
    if (addr >= g.lo && addr + 4 <= g.lo + g.len) { const o = addr - g.lo; return (g.buf[o] | g.buf[o + 1] << 8 | g.buf[o + 2] << 16 | g.buf[o + 3] << 24) >>> 0; }
  }
  throw new Error('address outside the state: 0x' + addr.toString(16));
}
function poke(st, addr, bytes) {
  for (const g of Object.values(st.regions)) {
    if (addr >= g.lo && addr + bytes.length <= g.lo + g.len) { g.buf.set(bytes, addr - g.lo); return; }
  }
  throw new Error('address outside the state: 0x' + addr.toString(16));
}
// one case: [] when it matches (or is a known gap), else the reasons
function runCase(M, f, n) {
  const rec = caseRecords(M, f)[n];
  const e = rec.header.meta;
  const st = baseState(M, e.base, e.rec);
  const streamOf = (fa, ev) => (THISCALL_STREAM.has(fa) ? ev.ecx : ev.w[1]);
  for (const [kind, a, hex] of e.mods) {
    if (kind === 'mem') poke(st, a, Buffer.from(hex, 'hex'));
    else if (kind === 'eof') { const fo = st.files.get(peek32(st, streamOf(parseInt(e.f, 16), e) + 0xc)); fo.pos = fo.data.length; }
    else if (kind === 'fcut') { const fo = st.files.get(peek32(st, streamOf(parseInt(e.f, 16), e) + 0xc)); fo.data = fo.data.subarray(0, fo.pos + a); }
    else if (kind === 'fput') {
      const fo = st.files.get(peek32(st, streamOf(parseInt(e.f, 16), e) + 0xc));
      const b = Buffer.from(hex, 'hex'), at = fo.pos + a;
      const d = Buffer.alloc(Math.max(fo.data.length, at + b.length));
      d.set(fo.data); d.set(b, at);
      fo.data = new Uint8Array(d);
    } else if (kind === 'vfile') { st.vfs.overlay.set(a, new Uint8Array(Buffer.from(hex, 'hex'))); st.vfs.deleted.delete(a); }
    else if (kind === 'vdel') { st.vfs.overlay.delete(a); st.vfs.deleted.add(a); }
  }
  const fa = parseInt(e.f, 16);
  const sg = st.regions.stack, so = e.esp - sg.lo;
  const w = Array.from({ length: 24 }, (_, i) => (sg.buf[so + 4 * i] | sg.buf[so + 4 * i + 1] << 8 | sg.buf[so + 4 * i + 2] << 16 | sg.buf[so + 4 * i + 3] << 24) >>> 0);
  const sp = M.spec[fa];
  const R = M.T.runtimeAt(st, e.esp, undefined, sp.keepDead);
  M.register(R);
  let eax, why = [];
  try { eax = R.call(fa, ...sp.args({ ecx: e.ecx, w, esp: e.esp })); } catch (x) { why.push(String(x.message || x)); }
  M.T.apply(st, rec);
  if (!why.length) {
    why = M.T.diffState(R, st, e.esp + 4 + sp.argBytes);
    if (sp.ret && ((eax ^ e.eax) & { u8: 0xff, u16: 0xffff, u32: 0xffffffff }[sp.ret])) why.push(`eax ${eax} != ${e.eax}`);
  }
  if (why.length && M.gap && M.gap(f, n, why)) why = [];
  return why;
}

// traces: src/test/game-trace.js check, only the picked in-records run
// (all when pick is null); onCall(k, f) before each port call
function traceFiles() {
  return fs.readdirSync(FIX).filter(f => f.endsWith('.trace')).sort((p, q) => fs.statSync(path.join(FIX, p)).size - fs.statSync(path.join(FIX, q)).size);
}
function readsOf(name) {
  return cached('reads:' + name, () => {
    const rf = path.join(FIX, name + '.reads.json');
    return { states: null, reads: fs.existsSync(rf) ? JSON.parse(fs.readFileSync(rf, 'utf8')) : null };
  }).reads;
}
const MASK = { u8: 0xff, u16: 0xffff, u32: 0xffffffff };
// returns [{rec, f, why}] (stops at the first bad one unless all)
function runTrace(M, name, pick, all, onCall) {
  const T = M.T, GS = M.GS, spec = M.spec;
  const reads = readsOf(name);
  const st = GS.emptyState();
  const open = [];
  const bad = [];
  let k = 0, nIn = 0;
  for (const rec of T.records(path.join(FIX, name + '.trace'))) {
    T.apply(st, rec);
    const e = rec.header.meta;
    const f = parseInt(e.f, 16);
    if (e.ev === 'in') {
      const ord = nIn++;
      let job = null;
      const sp = spec[f];
      if (sp && (!pick || pick.has(k))) {
        const sg = st.regions.stack, so = e.esp - sg.lo;
        e.w = Array.from({ length: 24 }, (_, i) => (sg.buf[so + 4 * i] | sg.buf[so + 4 * i + 1] << 8 | sg.buf[so + 4 * i + 2] << 16 | sg.buf[so + 4 * i + 3] << 24) >>> 0);
        const R = T.runtimeAt(st, e.esp, undefined, sp.keepDead);
        M.register(R);
        const log = reads ? T.logReads(R) : null;
        let eax, err = null;
        if (onCall) onCall(k, f);
        try { eax = R.call(f, ...sp.args(e)); } catch (x) { err = x; }
        if (onCall) onCall(null, null);
        job = { R, eax, err, rec: k, ord, log };
      }
      open.push([f, job]);
    } else {
      const [g, job] = open.pop();
      if (g !== f) throw new Error(`trace out of order at ${k}`);
      if (job) {
        const sp = spec[f];
        let why = [];
        if (job.err) why.push(String(job.err && job.err.message || job.err));
        else {
          why = T.diffState(job.R, st, e.esp + 4 + sp.argBytes);
          if (sp.ret && ((job.eax ^ e.eax) & MASK[sp.ret])) why.push(`eax ${job.eax} != ${e.eax}`);
          if (job.log) { const extra = T.readsOutside(job.log, reads[job.ord] || []); if (extra) why.push('reads ' + extra); }
        }
        job.R = null;
        if (why.length) { bad.push({ rec: job.rec, f, why }); if (!all) return bad; }
      }
    }
    k++;
  }
  return bad;
}

// -- the map (--map) -------------------------------------------------------------------
function buildMap() {
  const hits = new Set();
  let regHits = new Set();
  let inReg = 0;
  globalThis.__w1tHit = id => { (inReg ? regHits : hits).add(id); };
  const M = freshModules(instrumented());
  // entered while the modules load (the IIFE body, tables built at load): every unit
  for (const h of hits) regHits.add(h);
  hits.clear();
  const reg0 = M.register;
  M.register = R => { inReg++; try { reg0(R); } finally { inReg--; } };
  const units = {}, fails = [];
  const take = key => { units[key] = [...hits].sort((a, b) => a - b); hits.clear(); };
  const t0 = Date.now();
  for (const call of CFG.steps) {
    hits.clear();
    const k = runStep(M, call);
    if (k) fails.push(k);
    take('step:' + call);
    console.error(`map step ${call} ${Date.now() - t0} ms`);
  }
  for (const f of caseFiles()) {
    const recs = caseRecords(M, f);
    for (let n = 0; n < recs.length; n++) {
      hits.clear();
      const why = runCase(M, f, n);
      if (why.length) fails.push(`cases:${f}#${n} ${why[0]}`);
      take(`cases:${f.slice(0, -6)}#${n}`);
    }
  }
  console.error(`map cases ${Date.now() - t0} ms`);
  for (const t of traceFiles()) {
    const name = t.slice(0, -6);
    let cur = null;
    const per = {};
    const bad = runTrace(M, name, null, true, (k) => { if (k !== null) { cur = k; hits.clear(); } else { per[cur] = [...hits].sort((a, b) => a - b); hits.clear(); } });
    for (const b of bad) fails.push(`trace:${name}#${b.rec} ${b.why[0]}`);
    for (const [k, ids] of Object.entries(per)) units[`trace:${name}#${k}`] = ids;
    console.error(`map trace ${name} ${Object.keys(per).length} calls ${Date.now() - t0} ms`);
  }
  override = null;
  delete globalThis.__w1tHit;
  if (fails.length) { console.log('UNMUTATED SOURCE FAILS (instrumented): ' + fails.slice(0, 5).join(' | ')); process.exit(1); }
  fs.mkdirSync(MAPDIR, { recursive: true });
  const out = { leg: LEG, file: REL, sha1: SHA, made: new Date().toISOString(), fns: FNS.map(f => [f.id, f.start, f.end, f.name || '']),
    register: [...regHits].sort((a, b) => a - b), units };
  fs.writeFileSync(MAPFILE, JSON.stringify(out));
  const nfn = new Set(Object.values(units).flat()).size;
  console.log(`map ${path.relative(ROOT, MAPFILE)}: ${Object.keys(units).length} units, ${FNS.length} functions (${nfn} entered, ${regHits.size} while registering), ${Date.now() - t0} ms`);
}
function loadMap() {
  if (!fs.existsSync(MAPFILE)) throw new Error('no map: run --map first');
  const m = JSON.parse(fs.readFileSync(MAPFILE, 'utf8'));
  if (m.sha1 !== SHA) throw new Error('map is for another version of ' + REL + ': run --map again');
  const by = new Map();                                  // fn id -> unit keys
  for (const [k, ids] of Object.entries(m.units)) for (const id of ids) { if (!by.has(id)) by.set(id, []); by.get(id).push(k); }
  m.by = by;
  m.reg = new Set(m.register);
  return m;
}
// the units a mutant runs, in the leg tools' order (steps, case files, traces)
function unitsFor(map, i) {
  const f = i < 0 ? null : fnAt(mutants[i].pos);
  let keys;
  // top level (module) or a function entered while the ports register: everything
  if (!f || map.reg.has(f.id)) keys = Object.keys(map.units);
  else keys = map.by.get(f.id) || [];
  const plan = { steps: [], cases: new Map(), traces: new Map(), n: keys.length, fn: f ? f.id : null };
  for (const k of keys) {
    if (k.startsWith('step:')) plan.steps.push(k.slice(5));
    else if (k.startsWith('cases:')) { const [f2, n] = k.slice(6).split('#'); if (!plan.cases.has(f2)) plan.cases.set(f2, []); plan.cases.get(f2).push(+n); }
    else { const [t, r] = k.slice(6).split('#'); if (!plan.traces.has(t)) plan.traces.set(t, new Set()); plan.traces.get(t).add(+r); }
  }
  plan.steps.sort((a, b) => CFG.steps.indexOf(a) - CFG.steps.indexOf(b));
  return plan;
}
// --order slow: the leg tools' order (steps, case files, traces), so the
// first catch is theirs; fast (default): cases, traces, then the steps
// (a whole step costs seconds; most kills come from a case or a traced call)
const ORDER = opt('--order', 'fast');
function runPlan(M, plan) {
  const steps = () => { for (const call of plan.steps) { const k = runStep(M, call); if (k) return k; } return null; };
  const cases = () => {
    for (const f of [...plan.cases.keys()].sort((a, b) => (a + '.cases' < b + '.cases' ? -1 : 1))) {   // the leg tools' order: file names
      for (const n of plan.cases.get(f).sort((a, b) => a - b)) {
        const why = runCase(M, f + '.cases', n);
        if (why.length) return `cases:${f}#${n}`;
      }
    }
    return null;
  };
  const traces = () => {
    for (const t of traceFiles().map(x => x.slice(0, -6))) {
      if (!plan.traces.has(t)) continue;
      const bad = runTrace(M, t, plan.traces.get(t), false, null);
      if (bad.length) return `${t}#${bad[0].f.toString(16).padStart(8, '0')}@${bad[0].rec}`;
    }
    return null;
  };
  for (const part of ORDER === 'slow' ? [steps, cases, traces] : [cases, traces, steps]) { const k = part(); if (k) return k; }
  return null;
}

// -- worker -------------------------------------------------------------------------
function worker(ids) {
  const map = loadMap();
  for (const i of ids) {
    process.stdout.write(`START ${i}\n`);
    const t0 = Date.now();
    USED = new Set();
    const plan = unitsFor(map, i);
    let res;
    if (!plan.n) res = 'alive';
    else {
      try {
        const M = freshModules(i < 0 ? original : mutatedSource(i));
        const k = runPlan(M, plan);
        res = k ? 'killed ' + k : 'alive';
      } catch (e) {
        res = 'killed (throws) ' + String(e && e.message || e).replace(/\s+/g, ' ').slice(0, 80);
      } finally { override = null; }
    }
    const broken = checkCacheIntact();
    if (broken) res = 'error cached input changed: ' + broken;
    process.stdout.write(`RESULT ${i} ${Date.now() - t0} ${plan.n} ${res}\n`);
  }
}

// -- parent: batches, workers, timeouts, re-runs ----------------------------------------
function freePct() {
  try { return Number(/free percentage: (\d+)/.exec(execFileSync('memory_pressure', { encoding: 'utf8' }))[1]); } catch (e) { return 100; }
}
function runAll(ids, { jobs = 3, batch = 12, alarm = 150, log = null } = {}) {
  jobs = Math.min(3, jobs);
  const out = new Map();
  const queue = [];
  for (let i = 0; i < ids.length; i += batch) queue.push(ids.slice(i, i + batch));
  const say = s => { if (log) fs.appendFileSync(log, s + '\n'); };
  return new Promise(done => {
    let running = 0;
    const startOne = () => {
      while (running < jobs && queue.length) {
        if (running > 0 && freePct() < 50) break;              // as heavy-par.sh: an extra child only with >= 50% free
        const b = queue.shift();
        running++;
        const cp = spawn(process.execPath, ['--max-old-space-size=' + opt('--heap', '1500'), __filename, '--worker', '--root', ROOT, '--leg', LEG,
          '--file', REL, '--order', ORDER, '--ids', b.join(',')], { stdio: ['ignore', 'pipe', 'pipe'] });
        let cur = null, timer = null, buf = '', err = '';
        const left = new Set(b);
        const arm = () => { clearTimeout(timer); timer = setTimeout(() => { if (cur !== null) { out.set(cur, { res: 'timeout-1', ms: alarm * 1000, n: 0 }); say(`#${cur} timeout-1`); left.delete(cur); } cp.kill('SIGKILL'); }, alarm * 1000); };
        arm();
        cp.stderr.on('data', d => { err = (err + d).slice(-400); });
        cp.stdout.on('data', d => {
          buf += d;
          let nl;
          while ((nl = buf.indexOf('\n')) >= 0) {
            const l = buf.slice(0, nl); buf = buf.slice(nl + 1);
            let m;
            if ((m = /^START (-?\d+)/.exec(l))) { cur = +m[1]; arm(); } else if ((m = /^RESULT (-?\d+) (\d+) (\d+) (.*)$/.exec(l))) {
              out.set(+m[1], { res: m[4], ms: +m[2], n: +m[3] }); left.delete(+m[1]); cur = null; say(`#${m[1]} ${m[4]} (${m[2]} ms, ${m[3]} units)`);
              arm();
            }
          }
        });
        cp.on('exit', () => {
          clearTimeout(timer);
          running--;
          if (cur !== null && left.has(cur)) { out.set(cur, { res: 'error-1 ' + err.split('\n').filter(Boolean).slice(-1).join('').slice(0, 100), ms: 0, n: 0 }); say(`#${cur} error-1`); left.delete(cur); }
          if (left.size) queue.unshift([...left]);
          if (!queue.length && !running) done(out); else startOne();
        });
      }
      if (!running && !queue.length) done(out);
      else if (!running) setTimeout(startOne, 10000);
    };
    startOne();
  });
}
async function judge(ids, o) {
  const t0 = Date.now();
  const res = await runAll(ids, o);
  const again = [...res].filter(([, r]) => /^(timeout|error)-1/.test(r.res)).map(([i]) => i);
  for (const i of again) {                                    // alone, in a fresh process
    const first = res.get(i).res;
    const r = (await runAll([i], Object.assign({}, o, { batch: 1, jobs: 1 }))).get(i);
    if (/^timeout-1/.test(r.res) && /^timeout/.test(first)) r.res = 'killed timeout (twice, alone in a fresh process)';
    else if (/^error-1/.test(r.res) && /^error/.test(first)) r.res = 'killed crash (twice, alone in a fresh process): ' + r.res.slice(8);
    else if (/^(timeout|error)-1/.test(r.res)) r.res = r.res;          // timeout then crash or the reverse: still unresolved
    res.set(i, r);
  }
  return { res, secs: (Date.now() - t0) / 1000 };
}

// -- reuse of a leg's verdicts ------------------------------------------------------------
function legVerdicts() {
  if (!CFG.tsv) return new Map();
  // --repo: the git tree (a frozen copy is none): the leg's tsv as committed
  // there, and only when the port file is, byte for byte, the one in the
  // commit that last wrote that tsv
  const REPO = path.resolve(opt('--repo', ROOT));
  const p = path.join(REPO, 'tools/game-oracle', CFG.tsv);
  if (!fs.existsSync(p)) return new Map();
  try {
    const c = execFileSync('git', ['-C', REPO, 'log', '-1', '--format=%H', '--', path.relative(REPO, p)], { encoding: 'utf8' }).trim();
    const then = execFileSync('git', ['-C', REPO, 'show', `${c}:${REL}`], { encoding: 'utf8', maxBuffer: 64 << 20 });
    if (then !== original) return new Map();
  } catch (e) { return new Map(); }
  const out = new Map();
  for (const l of fs.readFileSync(p, 'utf8').split('\n')) {
    const r = l.split('\t');
    if (r[0] !== BASE || !/^\d+$/.test(r[1])) continue;
    const i = +r[1];
    if (!mutants[i] || mutants[i].li + 1 !== +r[2]) continue;      // not the same mutant: not reused
    out.set(i, { verdict: r[3], why: r[4] || '' });
  }
  return out;
}

// -- the verdict table ------------------------------------------------------------------------
const TSV = opt('--tsv', path.join(HERE, 'w1t-mutants.tsv'));
const HEAD = '# W1-T sampled mutation verdicts (decision G5): per function at most N mutants of the leg tools\' operators, drawn\n'
  + '# with the seed given (tools/game-oracle/w1t_mutate.js). verdict: killed (unit = what caught it: step:<call>,\n'
  + '# cases:<key>#<case>, <trace>#<function>@<record>, or the exception) | alive | equivalent / unreachable (reused from\n'
  + '# the leg\'s tsv, reason in note) | timeout-1 / error-1 (not yet re-run alone) | none (the function has no mutant).\n'
  + 'leg\tfunction\tfile\tline\toperator\tseed\tverdict\tunit\tmutant\tsource\tms\tnote\n';
function writeRows(rows) {
  const keep = [];
  const key = r => [r[0], r[1], r[2], r[8], r[5]].join('|');
  const mine = new Set(rows.map(key));
  if (fs.existsSync(TSV)) {
    for (const l of fs.readFileSync(TSV, 'utf8').split('\n')) {
      if (!l || l.startsWith('#') || l.startsWith('leg\t')) continue;
      const r = l.split('\t');
      if (!mine.has(key(r))) keep.push(r);
    }
  }
  const all = keep.concat(rows).sort((p, q) => (p[0] + p[2] + p[1]).localeCompare(q[0] + q[2] + q[1]) || (+p[8]) - (+q[8]));
  fs.writeFileSync(TSV, HEAD + all.map(r => r.join('\t')).join('\n') + '\n');
}
const clean = s => String(s).replace(/[\t\n]/g, ' ');
function verdictOf(res) {
  if (/^killed /.test(res)) return ['killed', res.slice(7)];
  if (res === 'alive') return ['alive', ''];
  const m = /^(timeout-1|error-1)\s*(.*)$/.exec(res);
  if (m) return [m[1], m[2]];
  return ['error-1', res];
}

// -- main --------------------------------------------------------------------------------
async function main() {
  if (has('--worker')) { worker(opt('--ids', '').split(',').filter(Boolean).map(Number)); return; }
  if (has('--list')) { mutants.forEach((m, i) => console.log(`#${i} ${m.show}`)); return; }
  if (has('--count')) { console.log(`mutants ${mutants.length}`); return; }
  if (has('--map')) { buildMap(); return; }
  if (has('--fns-list') || has('--pools')) {
    for (const a of Object.keys(POOLS).sort()) { const s = sample(a); console.log(`${a}\tpool ${s.pool}\tsample ${s.ids.join(',')}`); }
    const owned = new Set(Object.keys(POOLS).flatMap(poolOf));
    console.log(`mutants ${mutants.length}, in some port's pool ${owned.size}, top level ${mutants.filter(m => !fnAt(m.pos)).length}`);
    return;
  }
  const o = { jobs: Number(opt('--jobs', 3)), batch: Number(opt('--batch', 12)), alarm: Number(opt('--alarm', 150)), log: opt('--log', null) };
  loadMap();                                                      // fail early
  if (opt('--ids', null) !== null) {
    const spec = opt('--ids');
    const ids = (spec.startsWith('@') ? fs.readFileSync(spec.slice(1), 'utf8') : spec).split(/[\s,]+/).filter(Boolean).map(Number);
    if (has('--base')) ids.unshift(-1);
    const { res, secs } = await judge(ids, o);
    const tally = {};
    let ms = 0;
    for (const i of ids) {
      const r = res.get(i);
      tally[r.res.split(' ')[0]] = (tally[r.res.split(' ')[0]] || 0) + 1;
      ms += r.ms;
      console.log(i < 0 ? `#base (unmutated) => ${r.res} [${r.ms} ms, ${r.n} units]` : `#${i} ${mutants[i].show} => ${r.res} [${r.ms} ms, ${r.n} units]`);
    }
    console.log(`summary ${JSON.stringify(tally)} wall ${secs.toFixed(1)} s, ${(secs / ids.length).toFixed(2)} s/mutant wall, worker ${(ms / ids.length / 1000).toFixed(2)} s/mutant`);
    return;
  }
  const fnsArg = opt('--fns', null);
  if (!fnsArg) { console.error('--fns a,b|all, --ids, --map, --list or --pools'); process.exit(2); }
  const fns = fnsArg === 'all' ? Object.keys(POOLS).sort() : fnsArg.split(',');
  for (const a of fns) if (!POOLS[a]) throw new Error(`${a}: not a PORTS entry of ${REL}`);
  const reuse = has('--no-reuse') ? new Map() : legVerdicts();
  const picks = fns.map(a => ({ a, ...sample(a) }));
  const run = [...new Set(picks.flatMap(p => p.ids))].filter(i => !(reuse.has(i) && reuse.get(i).verdict !== 'open' && !/^timeout/.test(reuse.get(i).verdict)));
  console.log(`${REL}: ${fns.length} functions, ${new Set(picks.flatMap(p => p.ids)).size} sampled mutants (seed ${SEED}, n ${N_SAMPLE}), ${run.length} to run`);
  if (has('--dry')) { for (const p of picks) console.log(p.a, p.pool, p.ids.join(',')); return; }
  const { res, secs } = run.length ? await judge(run, o) : { res: new Map(), secs: 0 };
  const rows = [];
  for (const p of picks) {
    if (!p.ids.length) { rows.push([LEG, p.a, BASE, '-', '-', SEED, 'none', '', '-', 'w1t', 0, 'no mutant in the function\'s own code']); continue; }
    for (const i of p.ids) {
      const m = mutants[i];
      const r = res.get(i);
      if (r) {
        let [v, unit] = verdictOf(r.res);
        let note = '';
        // a survivor the leg already argued: its verdict and reason
        const lv = reuse.get(i);
        if (v === 'alive' && lv && /^(equivalent|unreachable)$/.test(lv.verdict)) { note = `${lv.verdict} (${CFG.tsv}): ${lv.why}`; v = lv.verdict; }
        rows.push([LEG, p.a, BASE, m.li + 1, m.op, SEED, v, clean(unit), i, 'w1t', r.ms, clean(note)]);
      } else {
        const lv = reuse.get(i);
        const v = lv.verdict === 'timeout-1' ? 'timeout-1' : lv.verdict;
        rows.push([LEG, p.a, BASE, m.li + 1, m.op, SEED, v, v === 'killed' ? clean(lv.why) : '', i, 'reused:' + CFG.tsv, '', v === 'killed' ? '' : clean(lv.why)]);
      }
    }
  }
  writeRows(rows);
  const tally = {};
  for (const r of rows) tally[r[6]] = (tally[r[6]] || 0) + 1;
  const ran = [...res.values()];
  const wms = ran.reduce((s, r) => s + r.ms, 0);
  console.log(`verdict rows ${rows.length} ${JSON.stringify(tally)}; ran ${ran.length} in ${secs.toFixed(1)} s wall`
    + (ran.length ? ` (${(secs / ran.length).toFixed(2)} s/mutant wall, ${(wms / ran.length / 1000).toFixed(2)} s/mutant in a worker)` : ''));
}
main().catch(e => { console.error(e); process.exit(1); });
