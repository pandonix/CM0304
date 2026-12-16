// W1-D3: which source lines of the W1-D ports each traced call runs, for
// tools/game-oracle/w1d_mutate.js --cov (a mutant is run only on the calls
// that run its line; a line no call runs is reported as not reached).
//
//   node tools/game-oracle/w1d_cov.js --out <cov.json> [--traces a,b]
//
// Runs src/test/game-trace.js's check over every trace in
// copy/game-oracle/w1d/ with all W1-D ports, unmutated, as w1d_mutate.js
// runs them; V8 block coverage (inspector, precise, detailed) is reset
// before and taken after each port run started from a trace's 'in' record
// (the run of one original call, with every port it calls), and
// attributed to that (trace, function). Lines run while the modules load
// (the PORTS tables, constants) are listed apart: a mutant there is run on
// every call. Also written: the calls the unmutated ports leave at another
// leg's unported callee (tolerated in the test; a mutant is tolerated there
// only when it stops at the same callee).
//
// Output: {files: {<name.js>: {mod: [line...], modCols: {line: [column run...]}, lines: {line: [[trace, fn], ...]}}},
//          foreign: {trace: {rec: why}}, traces: [name...], calls: {trace: {fn: n}}}
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const inspector = require('node:inspector');
const ROOT = path.resolve(__dirname, '../..');
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const W1D = path.join(ROOT, 'copy/game-oracle/w1d');
const FILES = ['game-rt', 'game-stream', 'game-files', 'game-cm4', 'game-util', 'game-folders', 'game-load']
  .map(n => path.join(ROOT, 'src/game', n + '.js'));

const session = new inspector.Session();
session.connect();
function post(method, params) {
  let err = null, res = null, done = false;
  session.post(method, params || {}, (e, r) => { err = e; res = r; done = true; });
  if (!done) throw new Error('inspector reply not synchronous: ' + method);
  if (err) throw err;
  return res;
}
post('Profiler.enable');
post('Profiler.startPreciseCoverage', { callCount: true, detailed: true });

const src = new Map(FILES.map(f => [f, fs.readFileSync(f, 'utf8')]));
// line number (1-based) of each char offset, and whether the char counts
const lineOf = new Map(), solid = new Map();
for (const [f, s] of src) {
  const lo = new Int32Array(s.length), so = new Uint8Array(s.length);
  let ln = 1, inComment = false;
  for (let i = 0; i < s.length; i++) {
    lo[i] = ln;
    if (s[i] === '\n') { ln++; inComment = false; continue; }
    if (!inComment && s[i] === '/' && s[i + 1] === '/') inComment = true;
    so[i] = !inComment && !/\s/.test(s[i]) ? 1 : 0;
  }
  lineOf.set(f, lo); solid.set(f, so);
}
const everRun = new Map(FILES.map(f => [f, new Uint8Array(src.get(f).length)]));
const urlFile = u => { try { return require('node:url').fileURLToPath(u); } catch (_) { return u; } };

// lines with a char run at least once since the last take
function taken(cols = null) {
  const out = new Map();
  for (const sc of post('Profiler.takePreciseCoverage').result) {
    const f = urlFile(sc.url);
    if (!src.has(f)) continue;
    const s = src.get(f);
    const ranges = [];
    for (const fn of sc.functions) for (const r of fn.ranges) ranges.push(r);
    if (!ranges.some(r => r.count > 0)) continue;
    ranges.sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset);
    const cnt = new Int32Array(s.length);
    for (const r of ranges) cnt.fill(r.count > 0 ? 1 : 0, r.startOffset, Math.min(r.endOffset, s.length));
    const ev = everRun.get(f);
    for (let i = 0; i < s.length; i++) if (cnt[i]) ev[i] = 1;
    const lo = lineOf.get(f), so = solid.get(f), lines = new Set();
    for (let i = 0; i < s.length; i++) if (cnt[i] && so[i]) lines.add(lo[i]);
    if (cols) {
      // the columns run, per line (module level: a mutant whose text is all
      // in columns not run there is in a function body)
      const c = {};
      let start = 0;
      for (let i = 0; i < s.length; i++) {
        if (s[i] === '\n') { start = i + 1; continue; }
        if (cnt[i]) (c[lo[i]] || (c[lo[i]] = [])).push(i - start);
      }
      cols.set(path.basename(f), c);
    }
    out.set(path.basename(f), lines);
  }
  return out;
}

const T = require(path.join(ROOT, 'src/test/game-trace.js'));
const { MEMORY_STATUS } = require(path.join(ROOT, 'src/game/game-env.js'));
const G = n => require(path.join(ROOT, 'src/game', n + '.js'));
const P = Object.assign({ 0x009740c0: (R, _, n) => R.newMem(n) }, G('game-load').textPorts(G('game-text')),
  ...['game-stream', 'game-files', 'game-cm4', 'game-util', 'game-folders', 'game-load'].map(n => G(n).PORTS));
const SPEC = require(path.join(ROOT, 'src/test/game-w1d-spec.js')).spec;
const D_ROWS = new Set(fs.readFileSync(path.join(ROOT, 'tools/game-oracle/ledger-w1d.tsv'), 'utf8')
  .split('\n').map(l => l.split('\t')[0]).filter(a => /^[0-9a-f]{8}$/.test(a)).map(a => parseInt(a, 16)));
const foreignWhy = why => { const m = /^0x([0-9a-f]{8}) not ported$/.exec(why); return !!m && !D_ROWS.has(parseInt(m[1], 16)); };

// module-level lines: run while the modules loaded (before any take)
const modCols = new Map();
const mod = taken(modCols);
const out = { files: {}, foreign: {}, traces: [], calls: {} };
for (const f of FILES) {
  const b = path.basename(f);
  const c = modCols.get(b) || {};
  const ml = [...(mod.get(b) || [])].sort((x, y) => x - y);
  out.files[b] = { sha: require('node:crypto').createHash('sha256').update(src.get(f)).digest('hex'), mod: ml, modCols: Object.fromEntries(ml.map(l => [l, c[l]])), lines: {} };
}

const pickT = opt('--traces', null);
const traces = fs.readdirSync(W1D).filter(f => f.endsWith('.trace'))
  .filter(f => !pickT || pickT.split(',').includes(f.slice(0, -6)))
  .sort((a, b) => fs.statSync(path.join(W1D, a)).size - fs.statSync(path.join(W1D, b)).size);
let bad = 0;
for (const f of traces) {
  const name = f.slice(0, -6);
  const file = path.join(W1D, f);
  const v = JSON.parse(fs.readFileSync(file.replace(/\.trace$/, '.json'), 'utf8')).variant || {};
  const rf = file.replace(/\.trace$/, '.reads.json');
  const reads = fs.existsSync(rf) ? JSON.parse(fs.readFileSync(rf, 'utf8')) : null;
  const foreign = out.foreign[name] = {};
  const hook = R => {
    if (v.availPhysMb !== undefined) {
      R.globalMemoryStatus = p => MEMORY_STATUS.forEach((x, i) => R.m.w32(p + 4 * i, i === 3 ? v.availPhysMb * 2 ** 20 : x));
    }
    const call = R.call;
    let depth = 0;
    R.call = function (addr, ...a) {
      if (depth++) { try { return call.call(this, addr, ...a); } finally { depth--; } }
      taken();                                 // reset: the checker's own work is not counted
      try { return call.call(this, addr, ...a); } finally {
        depth--;
        const key = [name, (addr >>> 0).toString(16).padStart(8, '0')];
        for (const [b, lines] of taken()) {
          const L = out.files[b].lines;
          for (const ln of lines) {
            const l = L[ln] || (L[ln] = []);
            if (!l.some(x => x[0] === key[0] && x[1] === key[1])) l.push(key);
          }
        }
      }
    };
  };
  const t = Date.now();
  const res = T.check(file, SPEC, R => R.register(P), {
    hook, reads, tolerate: (why, rec) => { const ok = foreignWhy(why); if (ok) foreign[rec] = why; return ok; },
  });
  out.traces.push(name);
  out.calls[name] = {};
  for (const [a, r] of Object.entries(res)) {
    out.calls[name][(+a).toString(16).padStart(8, '0')] = r.calls;
    if (r.ok + (r.foreign || 0) !== r.calls) { bad++; console.log(`FAIL ${name} ${(+a).toString(16)} ${JSON.stringify(r.bad.slice(0, 2))}`); }
  }
  console.log(`${name}: ${Object.keys(res).length} functions, ${Date.now() - t} ms`);
}
for (const b of Object.keys(out.files)) {
  const L = out.files[b].lines;
  console.log(`${b}: ${out.files[b].mod.length} module lines, ${Object.keys(L).length} lines run by calls`);
}
// code never run by any call nor at load (branch directions no trace
// takes): [line, column, text] of each stretch
for (const f of FILES) {
  const s = src.get(f), ev = everRun.get(f), so = solid.get(f), lo = lineOf.get(f);
  const gaps = [];
  for (let i = 0; i < s.length; i++) {
    if (!so[i] || ev[i]) continue;
    let j = i;
    while (j < s.length && (!ev[j] || !so[j]) && !(s[j] === '\n' && j > i && gaps.length && false)) j++;
    const lineStart = s.lastIndexOf('\n', i) + 1;
    gaps.push([lo[i], i - lineStart, s.slice(i, j).replace(/\s+/g, ' ').trim().slice(0, 160)]);
    i = j;
  }
  out.files[path.basename(f)].unrun = gaps;
  console.log(`${path.basename(f)}: ${gaps.length} stretches never run`);
}
fs.writeFileSync(opt('--out', path.join(W1D, 'cov.json')), JSON.stringify(out));
if (bad) { console.log('UNMUTATED PORTS FAIL'); process.exit(1); }
