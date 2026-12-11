// P7-Q: whole-file mutation of src/core/quick-result.js, each kill with the
// case that caught it.
//
//   node tools/match-oracle/quick_mutate.js [--only N] [--from N --to N] [--step K] [--list]
//
// The source is read once at start (a frozen copy in memory; the file on
// disk is never changed) and each mutant is compiled in its place. A mutant
// runs the whole-run cases of copy/quick (src/io/quick-run.js compareQuick:
// the whole state after start and after the driver), cup and shoot-out
// cases first, and stops at the first case that differs. One line per
// mutant: "N line op killed <key>", "alive" or "error <message>" (a mutant
// that throws while loading is killed by the first case). --only N runs one
// mutant (to re-run a kill in a fresh process). --list prints the mutants.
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
  const start = lines.findIndex(l => l.includes('function oneKeeperLine'));
  const end = lines.findIndex(l => l.includes('const api = {'));
  for (let i = start; i < end; i++) {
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
function cases() {
  const MW = require(path.join(ROOT, 'src/io/match-world.js'));
  const keys = fs.readdirSync(DIR).filter(k => fs.existsSync(path.join(DIR, k, 'orig.json.gz')));
  const docs = keys.map(k => ({ k, kick: MW.readDoc(path.join(DIR, k, 'kick.json.gz')), orig: MW.readDoc(path.join(DIR, k, 'orig.json.gz')) }));
  // shoot-outs, then extra time / two legs, then the rest
  const rank = d => (d.orig.result.pens[0] >= 0 ? 0 : (d.orig.info.rules & 0x20) ? 1 : 2);
  docs.sort((a, b) => rank(a) - rank(b) || (a.k < b.k ? -1 : 1));
  return docs;
}

function fresh() {
  for (const k of Object.keys(require.cache)) if (k.includes(`${path.sep}src${path.sep}`)) delete require.cache[k];
  return require(path.join(ROOT, 'src/io/quick-run.js'));
}

function runOne(mu, docs) {
  override = lines.map((l, i) => (i + 1 === mu.line ? mu.text : l)).join('\n');
  let Q;
  try { Q = fresh(); } catch (e) { return `error load ${String(e.message).slice(0, 60)}`; }
  for (const d of docs) {
    let r;
    try { r = Q.compareQuick(d.kick, d.orig, { cap: 1 }); } catch (e) { return `killed ${d.k} (threw)`; }
    if (!r.ok) return `killed ${d.k}`;
  }
  return 'alive';
}

const all = mutants();
if (argv.includes('--list')) {
  all.forEach((mu, n) => console.log(`${n}\t${mu.line}\t${mu.op}`));
  process.exit(0);
}
const docs = cases();
// sanity: the unmutated source passes every case
override = null;
{
  const Q = fresh();
  const bad = docs.filter(d => !Q.compareQuick(d.kick, d.orig, { cap: 1 }).ok).map(d => d.k);
  if (bad.length) { console.log(`unmutated source differs on ${bad.length}: ${bad.slice(0, 5)}`); process.exit(1); }
}
const pick = only !== null ? [Number(only)] : all.map((_, n) => n).filter(n => n >= from && n <= to && (n - from) % step === 0);
for (const n of pick) {
  const mu = all[n];
  const t0 = Date.now();
  console.log(`${n}\t${mu.line}\t${mu.op}\t${runOne(mu, docs)}\t${Date.now() - t0}ms`);
}
console.log(`# ${pick.length} mutants of ${all.length}, ${docs.length} cases`);
