// P7-Q: whole-file mutation of src/core/quick-result.js, each kill with the
// case that caught it.
//
//   node tools/match-oracle/quick_mutate.js [--only N] [--from N --to N] [--step K] [--list]
//        [--cov copy/quick-mut/cov.json.gz] [--no-sanity] [--fx-quick]
//
// The source is read once at start (a frozen copy in memory; the file on
// disk is never changed) and each mutant is compiled in its place. A mutant
// runs the whole-run cases of copy/quick (src/io/quick-run.js compareQuick:
// the whole state after start and after the driver), cup and shoot-out
// cases first, and stops at the first case that differs. One line per
// mutant: "N line op killed <case>", "alive" or "error <message>" (a mutant
// that throws while loading is killed by the first case). A case is
// <group>#<index> of copy/quick-fx (per-function, P7-Q2) or a whole-run key.
// --only N[,N...] runs those mutants (to re-run kills in a fresh process).
// --list prints the mutants.
//
// Mutants: per source line inside the functions (after the module header),
// each comparison flipped (< <=, > >=, === !==), && <-> ||, and every hex or
// decimal literal k > 1 in an expression to k + 1.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const TARGET = path.join(ROOT, 'src/core/quick-result.js');
const DIR = path.join(ROOT, 'copy/quick');

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const only = opt('--only', null);
const from = Number(opt('--from', 0)), to = Number(opt('--to', 1e9)), step = Number(opt('--step', 1));

const original = fs.readFileSync(TARGET, 'utf8');
const lines = original.split('\n');
let override = null;
const comp = Module.prototype._compile;
Module.prototype._compile = function (content, filename) {
  return comp.call(this, override !== null && filename === TARGET ? override : content, filename);
};

// ---- mutants ----------------------------------------------------------------
const OPS = [
  [/ < (?!=)/g, ' <= '], [/ <= /g, ' < '], [/ > (?!=)/g, ' >= '], [/ >= /g, ' > '],
  [/ === /g, ' !== '], [/ !== /g, ' === '], [/ && /g, ' || '], [/ \|\| /g, ' && '],
];
function mutants() {
  const out = [];
  // the functions from 0095cfb0 on (P7-Q's numbering, 0 .. 2329), then the
  // helpers above them (drawM, drawT, the flag tests: P7-Q2, appended)
  const start = lines.findIndex(l => l.includes('function oneKeeperLine'));
  const end = lines.findIndex(l => l.includes('const api = {'));
  const head = lines.findIndex(l => l.includes('function f64(m, a)'));
  const order = [];
  for (let i = start; i < end; i++) order.push(i);
  for (let i = head; i < start; i++) order.push(i);
  for (const i of order) {
    const l = lines[i];
    const code = l.replace(/\/\/.*$/, '');
    if (!code.trim() || /^\s*(\/\/|\*)/.test(l)) continue;
    for (const [re, to] of OPS) {
      re.lastIndex = 0;
      let mm;
      while ((mm = re.exec(code)) !== null) {
        const at = mm.index;
        out.push({ line: i + 1, op: `${mm[0].trim()}->${to.trim()}@${at}`, text: l.slice(0, at) + to + l.slice(at + mm[0].length) });
      }
    }
    const lit = /(?<![\w.$])(0x[0-9a-fA-F]+|\d+)(?![\w.])/g;
    let mm;
    while ((mm = lit.exec(code)) !== null) {
      const v = Number(mm[1]);
      if (!(v > 1) || /D_|0x00[a-f0-9]{6}/i.test(mm[1])) continue;
      const before = code.slice(0, mm.index);
      if (/\+ $|m\.\w+\(\w+ \+ $|\(\w+ \+ $/.test(before) && /0x[0-9a-f]{3,}/i.test(mm[1])) continue;   // field offsets
      const rep = mm[1].startsWith('0x') ? '0x' + (v + 1).toString(16) : String(v + 1);
      out.push({ line: i + 1, op: `${mm[1]}->${rep}@${mm.index}`, text: l.slice(0, mm.index) + rep + l.slice(mm.index + mm[1].length) });
    }
  }
  return out;
}

// ---- cases --------------------------------------------------------------------
// Per-function cases first (copy/quick-fx, tools/match-oracle/groups_p7q.py),
// the groups of the mutated function before the others, then the whole runs
// of copy/quick (shoot-outs, extra time / two legs, the rest). The base
// worlds of the per-function cases are built once, by the unmutated port
// (QBASE), and every case goes back to them; only the called functions are
// the mutant's.
const FX = path.join(ROOT, 'copy/quick-fx');
const QBASE = require(path.join(ROOT, 'src/io/quick-run.js'));
const FN_GROUPS = {
  oneKeeperLine: ['q7-keeper-line', 'q7-pick'], minuteEffort: ['q7-effort'], recordByte15: ['q7-byte15'],
  recordByte13: ['q7-byte13', 'q7-byte13-deep', 'q7-edges2'], minuteTicks: ['q7-ticks', 'q7-shoot'], teamStrength: ['q7-strength', 'q7-strength-margin', 'q7-strength-rep', 'q7-strength-k'],
  playerShare: ['q7-strength', 'q7-strength-margin', 'q7-strength-k'], pickPlayer: ['q7-pick', 'q7-pick-edges', 'q7-pick-k1'], ratePasses: ['q7-passes'], rateTackles: ['q7-tackles'],
  rateShots: ['q7-shots', 'q7-shots-edge'], rateCrosses: ['q7-crosses'], rateFouls: ['q7-fouls'], rateOffsides: ['q7-offsides'],
  rateChances: ['q7-chances', 'q7-rate-edges'], rateTeam: ['q7-rate-team'], bonusCount: ['q7-passes', 'q7-tackles', 'q7-crosses'],
  shootout: ['q7-shoot'],
  // P7-Q3: the tables decoded from the code (stackTable) and their users
  stackTable: ['q7-fouls', 'q7-passes', 'q7-tackles', 'q7-shots', 'q7-crosses', 'q7-offsides', 'q7-chances'],
  tabPass: ['q7-passes'], tabTackle: ['q7-tackles'], tabShot: ['q7-shots'], tabCross: ['q7-crosses'],
  tabFoul: ['q7-fouls'], tabOffside: ['q7-offsides'], tabChance: ['q7-chances'], chance: ['q7-driver', 'q7-driver-odd', 'q7-neg-team'], quickDriver: ['q7-driver', 'q7-shoot', 'q7-driver-odd'],
};
const DRIVER_GROUPS = ['q7-driver', 'q7-shoot', 'q7-driver-odd', 'q7-edges2'];
const QUICKPASS = process.argv.includes('--fx-quick');
function fnOfLine(n) {
  for (let i = n - 1; i >= 0; i--) {
    const m = /^\s*(?:function (\w+)|const (\w+) = )/.exec(lines[i]);
    if (m && /^ {2}\S/.test(lines[i])) return m[1] || m[2];
  }
  return null;
}
function fxDocs() {
  const MW = require(path.join(ROOT, 'src/io/match-world.js'));
  if (!fs.existsSync(FX)) return [];
  return fs.readdirSync(FX).filter(f => f.endsWith('.json.gz')).sort()
    .map(f => {
      // P7-Q4: change lists packed into Buffers (quick-run.js packCase): as
      // read, the case documents held about 2 GB of the 3 GB heap cap
      const doc = MW.readDoc(path.join(FX, f));
      doc.cases = doc.cases.map(QBASE._internal.packCase);
      return { g: f.replace(/\.json\.gz$/, ''), doc };
    });
}
function cases() {
  const MW = require(path.join(ROOT, 'src/io/match-world.js'));
  const keys = fs.readdirSync(DIR).filter(k => fs.existsSync(path.join(DIR, k, 'orig.json.gz')));
  // read when used, not kept: 313 runs held at once with the case worlds
  // ran the heap out (P7-Q2)
  const docs = keys.map(k => {
    const orig = MW.readDoc(path.join(DIR, k, 'orig.json.gz'));
    return { k, rank: orig.result.pens[0] >= 0 ? 0 : (orig.info.rules & 0x20) ? 1 : 2,
      get kick() { return MW.readDoc(path.join(DIR, k, 'kick.json.gz')); },
      get orig() { return MW.readDoc(path.join(DIR, k, 'orig.json.gz')); } };
  });
  // shoot-outs, then extra time / two legs, then the rest
  docs.sort((a, b) => a.rank - b.rank || (a.k < b.k ? -1 : 1));
  return docs;
}

function fresh() {
  for (const k of Object.keys(require.cache)) if (k.includes(`${path.sep}src${path.sep}`)) delete require.cache[k];
  // P7-Q4: each require below adds a new Module to this module's children;
  // without this every mutant's module tree stayed reachable, and the heap
  // grew mutant by mutant (the 6 GB, hour-long runs of P7-Q3)
  module.children = module.children.filter(c => !c.filename.includes(`${path.sep}src${path.sep}`));
  return { Q: require(path.join(ROOT, 'src/io/quick-run.js')), ports: require(path.join(ROOT, 'src/test/ports-p7q.js')).PORTS };
}

function runOne(mu, docs, fx) {
  override = lines.map((l, i) => (i + 1 === mu.line ? mu.text : l)).join('\n');
  let Q, ports;
  try { ({ Q, ports } = fresh()); } catch (e) { return `error load ${String(e.message).slice(0, 60)}`; }
  const want = FN_GROUPS[fnOfLine(mu.line)] || [];
  // --fx-quick (P7-Q2 first pass): the mutated function's groups and the
  // driver's (the driver calls every one of the 17), no whole runs; the
  // mutants left alive go to a second pass on everything (--only)
  const order = (QUICKPASS ? fx.filter(x => want.includes(x.g) || DRIVER_GROUPS.includes(x.g)) : fx).slice().sort((a, b) => (want.includes(a.g) ? want.indexOf(a.g) : 99) - (want.includes(b.g) ? want.indexOf(b.g) : 99));
  // first pass: a mutant sees 80 cases of
  // each driver group, 300 of its own groups (all of them in the second pass)
  const own = ['quickDriver', 'chance', 'shootout'].includes(fnOfLine(mu.line));
  for (const { g, doc } of order) {
    const lim = !QUICKPASS ? doc.cases.length : Math.min(own || want.includes(g) ? 300 : 80, doc.cases.length);
    for (let ci = 0; ci < lim; ci++) {
      let r;
      try { r = QBASE.compareCases({ group: g, cases: [doc.cases[ci]] }, { ports, stopFirst: true, beyond: true }); } catch (e) { return `killed ${g}#${ci} (threw)`; }
      if (r.bad.length) return `killed ${g}#${ci}`;
    }
  }
  if (QUICKPASS) return 'alive-fx';
  for (const d of docs) {
    let r;
    try { r = Q.compareQuick(d.kick, d.orig, { cap: 1 }); } catch (e) { return `killed ${d.k} (threw)`; }
    if (!r.ok) return `killed ${d.k}`;
  }
  return 'alive';
}

// P7-Q4: the case bases (QBASE's cache: 12 kick worlds at start and at the
// end) are built here by the unmutated source before any mutant runs. Before
// this, --no-sanity let the first mutant that reached a base build it with
// its own driver ("end" stage), and every later mutant compared against it.
function prebuild(fx) {
  override = null;
  const dir = DIR;
  const seen = new Set();
  for (const { doc } of fx) for (const c of doc.cases) {
    const id = `${c.base}\n${c.stage}`;
    if (seen.has(id)) continue;
    seen.add(id);
    QBASE._internal.baseWorld(dir, c.base, c.stage);
  }
  return seen.size;
}

// P7-Q4, --cov FILE (tools/match-oracle/quick_mutcov.js): a mutant runs only
// the cases and whole runs whose unmutated run executes the mutated
// position (V8 block coverage); its own groups first. "alive-cov K" means it
// survived the K cases that reach it; it is not alive until a fresh-process
// run on every case (--only N, no --cov) confirms it. "unreached": no case
// executes the position.
function runCov(mu, n, cov, docs, fx) {
  override = lines.map((l, i) => (i + 1 === mu.line ? mu.text : l)).join('\n');
  let Q, ports;
  try { ({ Q, ports } = fresh()); } catch (e) { return `error load ${String(e.message).slice(0, 60)}`; }
  const want = FN_GROUPS[fnOfLine(mu.line)] || [];
  const all = cov.all.includes(n);
  const order = fx.slice().sort((a, b) => (want.includes(a.g) ? want.indexOf(a.g) : 99) - (want.includes(b.g) ? want.indexOf(b.g) : 99));
  let k = 0;
  const t0 = Date.now();
  for (const { g, doc } of order) {
    const bits = cov.fx[g];         // a group newer than the coverage file: all its cases
    for (let ci = 0; ci < doc.cases.length; ci++) {
      if (!all && bits && !hasBit(bits[ci], n)) continue;
      k++;
      // a mutant that runs too long is left unresolved (a hang inside one
      // case needs the caller's watchdog)
      if (Date.now() - t0 > MAX_MS) return `unresolved slow after ${k} cases`;
      let r;
      try { r = QBASE.compareCases({ group: g, cases: [doc.cases[ci]] }, { ports, stopFirst: true, beyond: true }); } catch (e) { return `killed ${g}#${ci} (threw)`; }
      if (r.bad.length) return `killed ${g}#${ci}`;
    }
  }
  for (const d of docs) {
    if (!all && !hasBit(cov.runs[d.k], n)) continue;
    k++;
    let r;
    try { r = Q.compareQuick(d.kick, d.orig, { cap: 1 }); } catch (e) { return `killed ${d.k} (threw)`; }
    if (!r.ok) return `killed ${d.k}`;
  }
  return k ? `alive-cov ${k}` : 'unreached';
}
const MAX_MS = Number(opt('--max-ms', 600000));
function hasBit(b64, n) {
  if (!b64) return false;
  const byte = Buffer.from(b64, 'base64')[n >> 3];
  return byte !== undefined && (byte >> (n & 7) & 1) === 1;
}

if (require.main !== module) {
  module.exports = { mutants, lines, original, TARGET, FN_GROUPS, fnOfLine };
  return;
}
const all = mutants();
if (argv.includes('--list')) {
  all.forEach((mu, n) => console.log(`${n}\t${mu.line}\t${mu.op}`));
  process.exit(0);
}
const T0 = Date.now();
const note = t => process.stderr.write(`# ${((Date.now() - T0) / 1000).toFixed(0)}s ${t}\n`);
const docs = cases();
note(`${docs.length} whole runs loaded`);
const fx = fxDocs();
note(`${fx.length} case groups loaded`);
note(`${prebuild(fx)} case bases built by the unmutated source`);
const COV = opt('--cov', null);
const cov = COV ? require(path.join(ROOT, 'src/io/match-world.js')).readDoc(COV) : null;
if (cov && cov.mutants !== all.length) { console.log(`coverage file has ${cov.mutants} mutants, the source ${all.length}`); process.exit(1); }
// sanity: the unmutated source passes every case
override = null;
if (!argv.includes('--no-sanity')) {
  const { Q, ports } = fresh();
  for (const { g, doc } of fx) {
    const r = QBASE.compareCases(doc, { ports, beyond: true });
    if (r.bad.length) { console.log(`unmutated source differs on ${g}: ${r.bad.slice(0, 3)}`); process.exit(1); }
    note(`sane ${g}`);
  }
  const bad = QUICKPASS ? [] : docs.filter(d => !Q.compareQuick(d.kick, d.orig, { cap: 1 }).ok).map(d => d.k);
  if (bad.length) { console.log(`unmutated source differs on ${bad.length}: ${bad.slice(0, 5)}`); process.exit(1); }
  note('sane whole runs');
}
const pick = only !== null ? only.split(',').map(Number) : all.map((_, n) => n).filter(n => n >= from && n <= to && (n - from) % step === 0);
for (const n of pick) {
  const mu = all[n];
  const t0 = Date.now();
  console.log(`${n}\t${mu.line}\t${mu.op}\t${cov ? runCov(mu, n, cov, docs, fx) : runOne(mu, docs, fx)}\t${Date.now() - t0}ms`);
  if (n % 25 === 0) note(`at ${n}, rss ${(process.memoryUsage().rss / 1e6).toFixed(0)} MB`);
}
console.log(`# ${pick.length} mutants of ${all.length}, ${fx.reduce((k, x) => k + x.doc.cases.length, 0)} function cases, ${docs.length} whole runs`);
