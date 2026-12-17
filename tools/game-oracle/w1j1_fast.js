// W1-J1: fast per-function check of the J1 ports against the step trace,
// for whole-file mutation (one fresh process per mutant, as
// w1j1_mutate.js, but each process only reads and replays the part of
// the trace that the mutated function's calls need).
//
//   node tools/game-oracle/w1j1_fast.js --build
//     index of copy/game-oracle/w1j1/step2.trace in copy/game-oracle/w1j1/fast/:
//     offsets of the records, the entry records of every function, the
//     enclosing call of every entry, and checkpoints: the state before
//     record c (the first call of every function, and every 4000 records)
//     as the pages that differ from the state of record 0, with the
//     allocator tables and counters in full.
//   node tools/game-oracle/w1j1_fast.js --file <src/game/game-rules-x.js> --only N [--src f]
//     mutant N of the file (w1j1_mutate.js's list): the calls of the
//     function(s) whose body holds the mutated line are checked (first 4,
//     powers of two and the last; all when 16 or fewer); when they all
//     agree, the calls that enclose them (their J1 callers, same sample)
//     are checked as well. A line outside any def() body checks every
//     port of every J1 file the slow way (the whole trace, then every
//     single-call case).
//     Prints "RESULT killed step#<rec>:<fn>" / "RESULT alive" / "RESULT killed (throws) ...".
//     --src f: use file f as the target's source (a reverse check).
//   node tools/game-oracle/w1j1_fast.js --file <...> --fns a,b [--src f]
//     check the given functions (hex) as above, unmutated source.
//   node tools/game-oracle/w1j1_fast.js --inline-map
//     which traced calls run each inline port (inline.json in the index);
//     a mutant of an inline port is checked on those calls.
//   node tools/game-oracle/w1j1_fast.js --file <...> --list
//     mutants with line and functions (JSON lines).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const Module = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const STEP = path.join(ROOT, 'copy/game-oracle/w1j1/step2.trace');
const IDX = path.join(ROOT, 'copy/game-oracle/w1j1/fast');
const MODS = ['game-rules-base', 'game-rules-settings', 'game-rules-transfer', 'game-rules-nations'];
const PAGE = 4096;
const REGIONS = ['data', 'heap', 'stack', 'teb'];
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };

// -- index --------------------------------------------------------------------
function build() {
  const RP = require(path.join(ROOT, 'src/game/game-rules-replay.js'));
  const GS = require(path.join(ROOT, 'src/game/game-state.js'));
  const tr = RP.load(STEP);
  const N = tr.blobs.length;
  fs.mkdirSync(IDX, { recursive: true });
  // offsets: record k is bytes [off[k] + 4, off[k + 1]) of the trace
  const off = new Float64Array(N + 1);
  { const buf = fs.readFileSync(STEP); let o = 0; for (let k = 0; k < N; k++) { off[k] = o; o += 4 + buf.readUInt32LE(o); } off[N] = o; }
  fs.writeFileSync(path.join(IDX, 'offsets.bin'), Buffer.from(off.buffer));
  const calls = {}, parent = {}, exit = {};
  for (let k = 0; k < N; k++) {
    const e = tr.ev[k];
    if (e.ev !== 'in') continue;
    (calls[e.addr] = calls[e.addr] || []).push(k);
    parent[k] = tr.parent[k];
    exit[k] = tr.pair[k];
  }
  const cps = new Set();
  for (const ks of Object.values(calls)) cps.add(ks[0]);
  for (let c = 4000; c < N; c += 4000) cps.add(c);
  cps.delete(0);
  const list = [...cps].sort((a, b) => a - b);
  const st = GS.emptyState();
  let base = null, total = 0, ci = 0;
  const fkey = s => JSON.stringify([[...s.files].map(([f, o]) => [f, o.path, o.mode, o.pos, o.writing, o.dirty, o.data.length]),
    [...s.finds], [...s.vfs.overlay.keys()], [...s.vfs.deleted], [...s.vfs.dirs]]);
  for (let k = 0; k < N && ci < list.length; k++) {
    RP.applyRec(st, RP.rec(tr, k));
    if (k === 0) {
      base = {};
      for (const r of REGIONS) base[r] = { lo: st.regions[r].lo, len: st.regions[r].len, buf: st.regions[r].buf.slice(0, st.regions[r].len) };
      base.files = fkey(st);
    }
    if (k + 1 !== list[ci]) continue;
    const c = list[ci++];
    if (fkey(st) !== base.files) throw new Error(`files or vfs changed before record ${c}`);
    const parts = [], head = { c, regions: {}, brk: st.brk, live: st.live, tick: st.tick, rand: st.rand, tm: st.tm, nextFind: st.nextFind };
    let po = 0;
    const put = b => { parts.push(Buffer.from(b.buffer, b.byteOffset, b.byteLength)); const at = po; po += b.byteLength; return at; };
    for (const r of REGIONS) {
      const g = st.regions[r], b = base[r];
      const pages = [];
      for (let p = 0; p < g.len; p += PAGE) {
        const n = Math.min(PAGE, g.len - p);
        const x = g.buf.subarray(p, p + n);
        if (g.lo === b.lo && p + n <= b.len && Buffer.compare(Buffer.from(x.buffer, x.byteOffset, n), Buffer.from(b.buf.buffer, b.buf.byteOffset + p, n)) === 0) continue;
        pages.push([p, n, put(x)]);
      }
      head.regions[r] = { lo: g.lo, len: g.len, pages };
    }
    const sz = new Uint32Array(2 * st.sizes.size);
    let q = 0;
    for (const [a, v] of st.sizes) { sz[q++] = a; sz[q++] = v; }
    head.sizes = [put(sz), st.sizes.size];
    head.free = [...st.free].map(([cap, l]) => [cap, put(Uint32Array.from(l)), l.length]);
    const hb = Buffer.from(JSON.stringify(head));
    const len = Buffer.alloc(4); len.writeUInt32LE(hb.length);
    const blob = zlib.deflateSync(Buffer.concat([len, hb, ...parts]), { level: 1 });
    fs.writeFileSync(path.join(IDX, `cp-${c}.bin`), blob);
    total += blob.length;
  }
  fs.writeFileSync(path.join(IDX, 'index.json'), JSON.stringify({ records: N, checkpoints: list, calls, parent, exit }));
  console.log(`records ${N} checkpoints ${list.length} bytes ${total}`);
}

// -- a part of the trace ------------------------------------------------------
let IX = null;
function index() {
  if (!IX) {
    IX = JSON.parse(fs.readFileSync(path.join(IDX, 'index.json'), 'utf8'));
    const b = fs.readFileSync(path.join(IDX, 'offsets.bin'));
    IX.off = new Float64Array(b.buffer, b.byteOffset, b.byteLength / 8);
  }
  return IX;
}

// A trace object (game-rules-replay.js's shape) holding record 0 and
// records [from, to]: ev, pair, kids only for that range.
function partTrace(RP, from, to) {
  const ix = index();
  const fd = fs.openSync(STEP, 'r');
  const read = (a, b) => { const buf = Buffer.alloc(b - a); fs.readSync(fd, buf, 0, b - a, a); return buf; };
  const blobs = new Array(ix.records);
  const r0 = read(ix.off[0], ix.off[1]);
  blobs[0] = r0.subarray(4);
  const big = read(ix.off[from], ix.off[to + 1]);
  for (let k = from; k <= to; k++) blobs[k] = big.subarray(ix.off[k] - ix.off[from] + 4, ix.off[k + 1] - ix.off[from]);
  fs.closeSync(fd);
  const ev = new Array(ix.records);
  const pair = new Int32Array(ix.records).fill(-1);
  const kids = new Map();
  const open = [];
  const tr = { path: STEP, blobs, ev, pair, parent: null, kids, roots: [], cache: new Map() };
  for (let k = from; k <= to; k++) {
    const e = RP.rec(tr, k).header.meta;
    e.addr = parseInt(e.f, 16);
    ev[k] = e;
    if (e.ev === 'in') {
      if (open.length) { const p = open[open.length - 1]; if (!kids.has(p)) kids.set(p, []); kids.get(p).push(k); }
      open.push(k);
    } else if (open.length) {
      const i = open.pop();
      if (ev[i].addr !== e.addr) throw new Error(`trace out of order at ${k}`);
      pair[i] = k; pair[k] = i;
    }
  }
  tr.cache.clear();
  return tr;
}

// The state before record c: record 0, then checkpoint c's pages.
function stateBefore(RP, GS, tr, c) {
  const st = GS.emptyState();
  if (c === 0) return st;
  RP.applyRec(st, RP.rec(tr, 0));
  if (c === 1) return st;
  const raw = zlib.inflateSync(fs.readFileSync(path.join(IDX, `cp-${c}.bin`)));
  const hl = raw.readUInt32LE(0);
  const h = JSON.parse(raw.subarray(4, 4 + hl).toString('utf8'));
  const pay = raw.subarray(4 + hl);
  const u32 = (po, n) => new Uint32Array(pay.buffer.slice(pay.byteOffset + po, pay.byteOffset + po + 4 * n));
  for (const r of REGIONS) {
    const g = st.regions[r], d = h.regions[r];
    g.lo = d.lo;
    if (d.len > g.buf.length) { const b = new Uint8Array(d.len + (8 << 20)); b.set(g.buf.subarray(0, g.len)); g.buf = b; }
    if (d.len < g.len) g.buf.fill(0, d.len, g.len);
    g.len = d.len;
    for (const [p, n, po] of d.pages) g.buf.set(pay.subarray(po, po + n), p);
  }
  const sz = u32(h.sizes[0], 2 * h.sizes[1]);
  st.sizes = new Map();
  for (let q = 0; q < h.sizes[1]; q++) st.sizes.set(sz[2 * q], sz[2 * q + 1]);
  st.free = new Map(h.free.map(([cap, po, n]) => [cap, Array.from(u32(po, n))]));
  Object.assign(st, { brk: h.brk, live: h.live, tick: h.tick, rand: h.rand, tm: h.tm, nextFind: h.nextFind });
  return st;
}

function sample(ks) {
  if (ks.length <= 16) return ks.slice();
  return ks.filter((k, n) => n < 4 || ((n + 1) & n) === 0 || n === ks.length - 1);
}

// Check the given entry records with the ports loaded now, in segments
// (each from the nearest checkpoint; calls whose checkpoint falls inside
// the previous segment join it), stopping at the first that differs.
// Returns a kill string or null.
function checkCalls(ports, sel) {
  const RP = require(path.join(ROOT, 'src/game/game-rules-replay.js'));
  const GS = require(path.join(ROOT, 'src/game/game-state.js'));
  const ix = index();
  sel = [...new Set(sel)].sort((a, b) => a - b);
  // the root call (record 0) starts from the empty state
  const cpOf = k => { if (k < 1) return 0; let c = 1; for (const x of ix.checkpoints) if (x <= k) c = x; else break; return c; };
  const segs = [];
  for (const k of sel) {
    const c = cpOf(k), last = segs[segs.length - 1];
    if (last && c <= last.to) { last.sel.push(k); last.to = Math.max(last.to, ix.exit[k]); } else segs.push({ c, to: ix.exit[k], sel: [k] });
  }
  for (const g of segs) {
    const tr = partTrace(RP, g.c, g.to);
    const st = stateBefore(RP, GS, tr, g.c);
    const res = RP.check(tr, ports, { sel: g.sel, state: st, from: g.c, stop: true });
    for (const [a, r] of Object.entries(res)) if (r.ok !== r.checked) return `step#${r.bad[0].rec}:${(+a).toString(16)}`;
    for (const k of g.sel) if (!Object.values(res).some(r => r.checked)) throw new Error('nothing checked at ' + k);
  }
  return null;
}

// Which ports each line belongs to: [addr, ...], or null (check every
// port of every J1 file). A line of a def() body: that port. A line of a
// top-level helper (`function f`) or constant (`const X`) of the file:
// the defs that use it, directly or through other helpers, unless the
// file exports it (then other files may use it too: null). A line of an
// address-keyed table (`0x...: v`): the addresses it names.
function lineFns(lines) {
  const out = new Array(lines.length).fill(null);
  const owner = new Array(lines.length).fill(null);    // {def: addr} or {name}
  let cur = null;
  const bodies = new Map();                            // def addr or helper name -> text
  const add = (k, t) => bodies.set(k, (bodies.get(k) || '') + '\n' + t);
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i];
    const d = /^ {2}def\(0x([0-9a-f]+)/.exec(t);
    if (d) {
      cur = { def: parseInt(d[1], 16) };
      owner[i] = cur; add(cur.def, t);
      if (/\);\s*(\/\/.*)?$/.test(t)) cur = null;
      continue;
    }
    const h = /^ {2}(?:function\s+([A-Za-z_$][\w$]*)|(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=)/.exec(t);
    if (h && (!cur || cur.name)) {
      cur = { name: h[1] || h[2] };
      owner[i] = cur; add(cur.name, t);
      if (!h[1] && /;\s*(\/\/.*)?$/.test(t)) cur = null;
      else if (h[1] && /\}\s*(\/\/.*)?$/.test(t)) cur = null;
      continue;
    }
    if (cur) {
      owner[i] = cur; add(cur.def !== undefined ? cur.def : cur.name, t);
      if (cur.def !== undefined ? /^ {2}\}(, \{.*\})?\);/.test(t) : /^ {2}(\}|\]|\});?\s*$/.test(t)) cur = null;
    }
  }
  const src = lines.join('\n');
  const exp = /const api = \{([^}]*)\}/.exec(src);
  const exported = new Set(exp ? exp[1].split(',').map(x => x.trim().split(':')[0].trim()).filter(Boolean) : []);
  const names = [...bodies.keys()].filter(k => typeof k === 'string');
  const uses = (text, n) => new RegExp('(^|[^\\w$.])' + n.replace(/\$/g, '\\$') + '\\b').test(text);
  // users(name): defs reaching name through helpers
  const memo = new Map();
  const users = (n, seen = new Set()) => {
    if (memo.has(n)) return memo.get(n);
    if (seen.has(n)) return new Set();
    seen.add(n);
    const r = new Set();
    for (const [k, text] of bodies) {
      if (k === n) continue;
      const body = text.split('\n').slice(1).join('\n');
      const mentions = typeof k === 'number' ? uses(text, n) : uses(body, n) || uses(text.split('\n')[1] || '', n) && false;
      if (!uses(text, n)) continue;
      if (typeof k === 'number') r.add(k);
      else if (exported.has(k)) { r.add(-1); } else for (const x of users(k, seen)) r.add(x);
      void mentions;
    }
    memo.set(n, r);
    return r;
  };
  for (let i = 0; i < lines.length; i++) {
    const o = owner[i];
    const keys = [...lines[i].matchAll(/\b0x([0-9a-f]{8}):/g)].map(m => parseInt(m[1], 16));
    if (keys.length && (!o || o.name)) { out[i] = keys; continue; }
    if (!o) continue;
    if (o.def !== undefined) { out[i] = [o.def]; continue; }
    if (exported.has(o.name)) continue;
    const u = users(o.name);
    if (u.has(-1) || !u.size) continue;
    out[i] = [...u].sort((x, y) => x - y);
  }
  return out;
}

function loadPorts(target, override) {
  const comp = Module.prototype._compile;
  Module.prototype._compile = function (content, filename) {
    return comp.call(this, override !== null && filename === target ? override : content, filename);
  };
  const ports = Object.assign({}, ...MODS.map(f => require(path.join(ROOT, 'src/game', f + '.js')).SPEC));
  for (const a of Object.keys(ports)) if (ports[a].pending) delete ports[a];
  return ports;
}

function fastCheck(target, src, fns) {
  let ports;
  // a mutant that does not load is killed by every case
  try { ports = loadPorts(target, src); } catch (e) { return 'load: ' + String(e && e.message || e).slice(0, 80); }
  const ix = index();
  // a table key that is not a port (a comparator of the qsort port): every
  // port, the slow way
  if (fns !== null && fns.some(f => !ports[f])) fns = null;
  if (fns === null) {
    // a shared line: every port, the slow way
    const RP = require(path.join(ROOT, 'src/game/game-rules-replay.js'));
    const res = RP.check(RP.load(STEP), ports, { stop: true });
    for (const [a, r] of Object.entries(res)) if (r.ok !== r.checked) return `step#${r.bad[0].rec}:${(+a).toString(16)}`;
    // then every port on the single-call cases
    return checkCases(ports, Object.keys(ports).map(Number).filter(a => !ports[a].inline));
  }
  // an inline port (no record of its own) stands for the calls of the
  // ports that ran it (inlineMap)
  const im = fns.some(f => ports[f] && ports[f].inline) ? inlineMap() : {};
  const recsOf = f => ports[f] && ports[f].inline ? (im[f] || []) : (ix.calls[f] || []);
  const callers = new Set();
  for (const f of fns) if (ports[f]) for (const k of recsOf(f)) callers.add(findAddr(ix, k));
  const sel = [];
  for (const f of fns) if (ports[f]) sel.push(...sample(recsOf(f)));
  // no call of the function in the step: nothing can catch the mutant
  if (!sel.length) return 'nocall';
  let k = checkCalls(ports, sel);
  if (k) return k;
  // still alive: every call of the functions, when not too many
  const every = [];
  for (const f of fns) if (ports[f]) every.push(...recsOf(f));
  if (every.length > sel.length && every.length <= 2000) {
    k = checkCalls(ports, every);
    if (k) return k + ' (all calls)';
  }
  // the J1 callers of those calls
  const up = [];
  for (const s of sel) { const p = ix.parent[s]; if (p >= 0 && ports[findAddr(ix, p)]) up.push(p); }
  const byFn = new Map();
  for (const p of up) { const a = findAddr(ix, p); if (!byFn.has(a)) byFn.set(a, []); byFn.get(a).push(p); }
  const usel = [];
  for (const ks of byFn.values()) usel.push(...sample([...new Set(ks)].sort((a, b) => a - b)));
  k = checkCalls(ports, usel);
  if (k) return k + ' (caller)';
  return checkCases(ports, [...fns.filter(f => ports[f] && !ports[f].inline), ...callers]);
}

// The inline ports (no trace record of their own: DLL thunks, functions
// Ghidra did not cut) and, for each, the entry records of the innermost
// traced port that ran it (copy/game-oracle/w1j1/fast/inline.json,
// --inline-map). The clean ports run every call whose caller is not a port
// (the step itself, and J1 calls made by replayed functions), each with
// the ports below it; these runs follow the trace record for record, so
// the n-th run of port X is X's n-th entry record.
function inlineMap() {
  return JSON.parse(fs.readFileSync(path.join(IDX, 'inline.json'), 'utf8'));
}
function buildInlineMap() {
  const RP = require(path.join(ROOT, 'src/game/game-rules-replay.js'));
  const ix = index();
  const ports = loadPorts(null, null);
  const tops = [];
  const kids = new Map();
  for (const [a, ks] of Object.entries(ix.calls)) {
    for (const k of ks) {
      const p = ix.parent[k];
      if (p >= 0) { if (!kids.has(p)) kids.set(p, []); kids.get(p).push(k); }
      if (ports[a] && (!(p >= 0) || !ports[findAddr(ix, p)])) tops.push(k);
    }
  }
  tops.sort((x, y) => x - y);
  // the order the ports run in: each top call (ascending) and, depth
  // first, the calls below it whose callers are all ports (a replayed
  // function's J1 calls run as tops of their own, later)
  const order = [];
  const walk = k => { order.push(k); for (const c of (kids.get(k) || []).sort((x, y) => x - y)) if (ports[findAddr(ix, c)]) walk(c); };
  for (const t of tops) walk(t);
  let run = 0;
  const stack = [], out = {};
  const wrapped = {};
  for (const [a, sp] of Object.entries(ports)) {
    const fn = sp.fn;
    wrapped[a] = Object.assign({}, sp, {
      fn: sp.inline
        ? (...x) => { const top = stack[stack.length - 1]; if (top !== undefined) (out[a] = out[a] || new Set()).add(top); return fn(...x); }
        : (...x) => {
          const k = order[run++];
          if (k === undefined || findAddr(ix, k) !== +a) throw new Error(`run ${run - 1} of ${(+a).toString(16)} is record ${k} (${k !== undefined && findAddr(ix, k).toString(16)})`);
          stack.push(k);
          try { return fn(...x); } finally { stack.pop(); }
        },
    });
  }
  const res = RP.check(RP.load(STEP), wrapped, { sel: tops });
  for (const [a, r] of Object.entries(res)) if (r.ok !== r.checked) throw new Error('clean run differs at ' + (+a).toString(16) + ' ' + JSON.stringify(r.bad[0]).slice(0, 200));
  if (run !== order.length) throw new Error(`${run} runs, ${order.length} expected`);
  const j = {};
  for (const [a, s] of Object.entries(out)) j[a] = [...s].sort((x, y) => x - y);
  fs.writeFileSync(path.join(IDX, 'inline.json'), JSON.stringify(j));
  for (const a of Object.keys(ports).filter(x => ports[x].inline)) console.log((+a).toString(16), j[a] ? j[a].length + ' calls of ' + [...new Set(j[a].map(k => findAddr(ix, k).toString(16)))].join(',') : 'never run');
}

// The targeted cases (tools/game-oracle/w1j1_cases.py) that call one of
// fns, single-call ones only: every call of fns in them checked.
const CASES = path.join(ROOT, 'copy/game-oracle/w1j1/cases');
function checkCases(ports, fns) {
  if (!fs.existsSync(CASES)) return null;
  const RP = require(path.join(ROOT, 'src/game/game-rules-replay.js'));
  const want = new Set(fns.filter(f => ports[f]));
  // only the cases w1j1_cases.py still defines (a dropped case's files may
  // stay in the fixture folder)
  const defined = new Set([...fs.readFileSync(path.join(ROOT, 'tools/game-oracle/w1j1_cases.py'), 'utf8')
    .matchAll(/^ {4}'([\w-]+)': \(/gm)].map(x => x[1]));
  for (const f of fs.readdirSync(CASES).filter(x => x.endsWith('.json') && defined.has(x.slice(0, -5))).sort()) {
    const meta = JSON.parse(fs.readFileSync(path.join(CASES, f), 'utf8'));
    if (!meta.nth || meta.events > 40000) continue;
    // the two large cases (20,000 calls and more) only for their own function
    if (meta.events > 20000 && !want.has(parseInt(meta.function, 16))) continue;
    if (!Object.keys(meta.calls || {}).some(a => want.has(parseInt(a, 16)))) continue;
    const tr = RP.load(path.join(CASES, f.replace(/\.json$/, '.trace')));
    const res = RP.check(tr, ports, { all: true, only: want, stop: true });
    for (const [a, r] of Object.entries(res)) if (r.ok !== r.checked) return `case ${f.replace(/\.json$/, '')}#${r.bad[0].rec}:${(+a).toString(16)}`;
  }
  return null;
}
function findAddr(ix, k) {
  if (!ix.addrOf) { ix.addrOf = new Map(); for (const [a, ks] of Object.entries(ix.calls)) for (const x of ks) ix.addrOf.set(x, +a); }
  return ix.addrOf.get(k);
}

// Every checkpoint, rebuilt as the child does, equals the state of a
// replay of the whole trace before that record (regions byte for byte,
// live blocks, free lists in order, counters).
function verifyIndex() {
  const RP = require(path.join(ROOT, 'src/game/game-rules-replay.js'));
  const GS = require(path.join(ROOT, 'src/game/game-state.js'));
  const tr = RP.load(STEP);
  const ix = index();
  const st = GS.emptyState();
  let ci = 0, bad = 0;
  const same = (a, b) => a.length === b.length && Buffer.compare(Buffer.from(a.buffer, a.byteOffset, a.length), Buffer.from(b.buffer, b.byteOffset, b.length)) === 0;
  for (let k = 0; k < tr.blobs.length && ci < ix.checkpoints.length; k++) {
    RP.applyRec(st, RP.rec(tr, k));
    if (k + 1 !== ix.checkpoints[ci]) continue;
    const c = ix.checkpoints[ci++];
    const got = stateBefore(RP, GS, tr, c);
    const why = [];
    for (const r of REGIONS) {
      const a = st.regions[r], b = got.regions[r];
      if (a.lo !== b.lo || !same(a.buf.subarray(0, a.len), b.buf.subarray(0, b.len))) why.push(r);
    }
    if (st.sizes.size !== got.sizes.size || [...st.sizes].some(([x, v]) => got.sizes.get(x) !== v)) why.push('sizes');
    const fl = x => JSON.stringify([...x].filter(([, l]) => l.length).sort((p, q) => p[0] - q[0]));
    if (fl(st.free) !== fl(got.free)) why.push('free');
    for (const f of ['brk', 'live', 'tick', 'rand', 'tm', 'nextFind']) if (JSON.stringify(st[f]) !== JSON.stringify(got[f])) why.push(f);
    if (why.length) { bad++; console.log(`checkpoint ${c}: ${why.join(' ')}`); }
  }
  console.log(`checkpoints ${ci} differing ${bad}`);
}

function main() {
  if (argv.includes('--build')) return build();
  if (argv.includes('--verify-index')) return verifyIndex();
  if (argv.includes('--inline-map')) return buildInlineMap();
  const target = path.resolve(opt('--file', 'src/game/game-rules-base.js'));
  const original = fs.readFileSync(target, 'utf8');
  const srcFile = opt('--src', null);
  const lines = (srcFile ? fs.readFileSync(srcFile, 'utf8') : original).split('\n');
  const { mutantsOf } = require('./w1j1_mutate.js');
  const fnOf = lineFns(lines);
  if (argv.includes('--list')) {
    const mus = mutantsOf(lines);
    mus.forEach((m, i) => console.log(JSON.stringify({ id: i, line: m.li + 1, fns: fnOf[m.li] && fnOf[m.li].map(a => a.toString(16)), show: m.show })));
    return;
  }
  let src, fns;
  if (opt('--only', null) !== null) {
    const mu = mutantsOf(lines)[Number(opt('--only'))];
    const s = lines.slice(); s[mu.li] = mu.text;
    src = s.join('\n'); fns = fnOf[mu.li];
  } else {
    src = srcFile ? lines.join('\n') : null;
    const f = opt('--fns', 'all');
    fns = f === 'all' ? null : f.split(',').map(x => parseInt(x, 16));
  }
  let res;
  try {
    const k = fastCheck(target, src, fns);
    res = k === 'nocall' ? 'nocall' : k ? 'killed ' + k : 'alive';
  } catch (e) {
    // the checking itself failed: not a kill
    res = 'error ' + String(e && e.message || e).slice(0, 80);
  }
  process.stdout.write('RESULT ' + res + '\n');
}

if (require.main === module) main();
module.exports = { lineFns, sample, partTrace, stateBefore };
