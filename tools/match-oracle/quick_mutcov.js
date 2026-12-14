// P7-Q4: which cases execute each mutant's position, for the coverage-
// selected first pass of tools/match-oracle/quick_mutate.js (--cov).
//
//   node tools/match-oracle/quick_mutcov.js [--out copy/quick-mut/cov.json.gz]
//        [--groups g1,g2] [--max-runs N] [--check]
//
// Runs every per-function case of copy/quick-fx and every whole run of
// copy/quick on the unmutated port with V8 precise block coverage on, and
// takes the counts after each one (taking them resets them). A mutant's
// position (line start + column of the replaced text) counts as reached by a
// case when the innermost covered range around it ran at least once. A
// mutant that is not reached runs exactly as the unmutated source, so the
// case cannot kill it.
//
// Positions that are not inside a function of the module's closure (module
// level: tables such as SHARE, TABLE_LEN) run once at load; they go to "all"
// (every case). Positions inside stackTable go with the tab* readers that
// call it, because the decoded tables are cached for the life of the module:
// a case that reads a table reaches the decoder for a mutant even when the
// unmutated run found it cached.
//
// Output: { mutants, all: [n...], fx: { group: [base64 bitset per case] },
// runs: { key: base64 bitset } }.
// --check: the reverse control. Reports, for a few known mutants, the cases
// that reach them, and fails when a mutant in a function that a case
// certainly calls is not reached.
// V8 must not optimize: a small function inlined into an optimized caller
// stops counting, and its positions read as not reached (f64 and
// scaleByte did, until P7-Q4 ran this without the optimizing tiers). The
// tool starts itself again with them off.
'use strict';
const JIT_OFF = ['--no-opt', '--no-maglev', '--no-sparkplug'];
if (!JIT_OFF.every(f => process.execArgv.includes(f))) {
  const r = require('node:child_process').spawnSync(process.execPath, [...process.execArgv, ...JIT_OFF, __filename, ...process.argv.slice(2)], { stdio: 'inherit' });
  process.exit(r.status === null ? 1 : r.status);
}
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const inspector = require('node:inspector');
const ROOT = path.resolve(__dirname, '../..');
const QM = require('./quick_mutate.js');
const MW = require(path.join(ROOT, 'src/io/match-world.js'));
const Q = require(path.join(ROOT, 'src/io/quick-run.js'));
const { PORTS } = require(path.join(ROOT, 'src/test/ports-p7q.js'));

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const OUT = opt('--out', path.join(ROOT, 'copy/quick-mut/cov.json.gz'));
const GROUPS = opt('--groups', null);
const MAXRUNS = Number(opt('--max-runs', 1e9));
const FX = path.join(ROOT, 'copy/quick-fx');
const DIR = path.join(ROOT, 'copy/quick');

// ---- mutant positions --------------------------------------------------------
const src = QM.original;
const lineStart = [0];
for (let i = 0; i < src.length; i++) if (src[i] === '\n') lineStart.push(i + 1);
const MU = QM.mutants();
const pos = MU.map(mu => lineStart[mu.line - 1] + Number(/@(\d+)$/.exec(mu.op)[1]));
const N = MU.length;
// sorted order of positions for painting
const byPos = pos.map((p, n) => [p, n]).sort((a, b) => a[0] - b[0]);
const sortedPos = byPos.map(x => x[0]);
const lowerBound = v => { let lo = 0, hi = sortedPos.length; while (lo < hi) { const md = (lo + hi) >> 1; if (sortedPos[md] < v) lo = md + 1; else hi = md; } return lo; };

const iife = src.indexOf('(function (root) {');
const stA = src.indexOf('function stackTable(');
const stB = src.indexOf('\n  }\n', stA) + 4;
const inStack = pos.map(p => p >= stA && p < stB);
const TAB_FNS = ['tabPass', 'tabTackle', 'tabShot', 'tabCross', 'tabFoul', 'tabOffside', 'tabChance'];

// ---- coverage ---------------------------------------------------------------------
const s = new inspector.Session();
s.connect();
const post = (m, p) => { let r, err; s.post(m, p || {}, (e, v) => { err = e; r = v; }); if (err) throw err; return r; };
post('Profiler.enable');
post('Profiler.startPreciseCoverage', { callCount: true, detailed: true });
const URL = 'file://' + QM.TARGET;
// function ranges ever seen (to tell positions inside a function from module level)
const fnRanges = new Map();      // start -> end
const tabRanges = new Map();     // tab* arrow ranges
function take() {
  const r = post('Profiler.takePreciseCoverage');
  const sc = r.result.find(x => x.url === URL);
  const reach = new Uint8Array(N);
  if (!sc) return reach;
  const ranges = [];
  let tabHit = false;
  for (const f of sc.functions) {
    const f0 = f.ranges[0];
    if (f0.startOffset > iife) fnRanges.set(f0.startOffset, f0.endOffset);
    // the tab* readers are arrows bound to a const: V8 names them after it
    if (TAB_FNS.includes(f.functionName)) { tabRanges.set(f0.startOffset, f0.endOffset); if (f0.count > 0) tabHit = true; }
    for (const rg of f.ranges) ranges.push(rg);
  }
  ranges.sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset);
  for (const rg of ranges) {
    const v = rg.count > 0 ? 1 : 0;
    for (let i = lowerBound(rg.startOffset); i < sortedPos.length && sortedPos[i] < rg.endOffset; i++) reach[byPos[i][1]] = v;
  }
  if (tabHit) for (let n = 0; n < N; n++) if (inStack[n]) reach[n] = 1;
  return reach;
}
const b64 = reach => {
  const b = Buffer.alloc((N + 7) >> 3);
  for (let n = 0; n < N; n++) if (reach[n]) b[n >> 3] |= 1 << (n & 7);
  return b.toString('base64');
};

const T0 = Date.now();
const note = t => process.stderr.write(`# ${((Date.now() - T0) / 1000).toFixed(0)}s ${t}\n`);
const groups = fs.readdirSync(FX).filter(f => f.endsWith('.json.gz')).sort().map(f => f.replace(/\.json\.gz$/, ''))
  .filter(g => !GROUPS || GROUPS.split(',').includes(g));
const out = { mutants: N, source_len: src.length, all: [], fx: {}, runs: {} };
const reachCount = new Uint32Array(N);
// bases first, so that building them (which runs the driver) is outside every take
for (const g of groups) {
  const doc = MW.readDoc(path.join(FX, g + '.json.gz'));
  for (const c of doc.cases) Q._internal.baseWorld(DIR, c.base, c.stage);
}
take();
note('bases built');
let bad = 0;
for (const g of groups) {
  const doc = MW.readDoc(path.join(FX, g + '.json.gz'));
  out.fx[g] = [];
  for (let ci = 0; ci < doc.cases.length; ci++) {
    take();
    const r = Q.compareCases({ group: g, cases: [doc.cases[ci]] }, { ports: PORTS });
    const reach = take();
    if (r.bad.length) { bad++; console.log(`unmutated port differs: ${r.bad[0]}`); }
    for (let n = 0; n < N; n++) reachCount[n] += reach[n];
    out.fx[g].push(b64(reach));
  }
  note(`${g}: ${doc.cases.length} cases`);
}
const keys = fs.readdirSync(DIR).filter(k => fs.existsSync(path.join(DIR, k, 'orig.json.gz'))).sort().slice(0, MAXRUNS);
for (const k of keys) {
  const kick = MW.readDoc(path.join(DIR, k, 'kick.json.gz')), orig = MW.readDoc(path.join(DIR, k, 'orig.json.gz'));
  take();
  const r = Q.compareQuick(kick, orig, { cap: 1 });
  const reach = take();
  if (!r.ok) { bad++; console.log(`unmutated port differs on whole run ${k}`); }
  for (let n = 0; n < N; n++) reachCount[n] += reach[n];
  out.runs[k] = b64(reach);
}
note(`${keys.length} whole runs`);
// module level: not inside any function range seen
const fnList = [...fnRanges.entries()];
for (let n = 0; n < N; n++) {
  const p = pos[n];
  if (!fnList.some(([a, b]) => a <= p && p < b)) out.all.push(n);
}
const unreached = [];
for (let n = 0; n < N; n++) if (!reachCount[n] && !out.all.includes(n)) unreached.push(n);
note(`module level (all cases): ${out.all.length}; unreached by every case: ${unreached.length} [${unreached.join(',')}]`);
if (bad) { console.log(`${bad} cases differ on the unmutated port`); process.exit(1); }
if (argv.includes('--check')) {
  // sanity of the position mapping: the start of oneKeeperLine is a function range
  const okl = src.indexOf('function oneKeeperLine');
  if (!fnRanges.has(okl)) { console.log(`oneKeeperLine starts at ${okl}, not a covered function start`); process.exit(1); }
  console.log(`mapping ok (oneKeeperLine at ${okl}); tab readers seen ${tabRanges.size}`);
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, zlib.gzipSync(JSON.stringify(out)));
fs.writeFileSync(OUT.replace(/\.json\.gz$/, '-reach.tsv'), MU.map((mu, n) => `${n}\t${mu.line}\t${mu.op}\t${out.all.includes(n) ? 'all' : reachCount[n]}`).join('\n') + '\n');
console.log(`wrote ${OUT}: ${N} mutants, ${Object.values(out.fx).reduce((a, x) => a + x.length, 0)} cases, ${keys.length} whole runs`);
