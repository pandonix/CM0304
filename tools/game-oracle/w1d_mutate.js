// W1-D: whole-file mutation of the W1-D ports (src/game/game-stream.js,
// game-files.js, game-cm4.js, game-rt.js), each kill with the trace and
// function that caught it.
//
//   node tools/game-oracle/w1d_mutate.js --file <src/game/x.js> [--from N --to M] [--ids f] [--only N]
//        [--own] [--traces name,name] [--timeout seconds (default 120)]
//
// Run it in a frozen copy of the tree (CLAUDE.md): the source is read once
// and each mutant is compiled in its place in its own node process (no
// cascade between mutants; a hang is "timeout", unresolved until re-run).
// Cases: every trace in copy/game-oracle/w1d/ (tools/game-oracle/
// w1d_trace.py, w1d_variants.py), smallest first, through
// src/test/game-trace.js as src/test/game-w1d.test.js runs them; stop at
// the first call that differs (state, return value, or a byte read that
// the original did not read: w1d_readcheck.py). Printed per mutant: "killed <trace>#<fn>",
// "alive", "timeout" or "error <message>".
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const TARGET = path.resolve(ROOT, opt('--file', 'src/game/game-cm4.js'));
const only = opt('--only', null);
const FROM = Number(opt('--from', 0)), TO = Number(opt('--to', 1e9));
const W1D = path.join(ROOT, 'copy/game-oracle/w1d');

const original = fs.readFileSync(TARGET, 'utf8');
const lines = original.split('\n');
let override = null;
const comp = Module.prototype._compile;
Module.prototype._compile = function (content, filename) {
  return comp.call(this, override !== null && filename === TARGET ? override : content, filename);
};

// --cov <cov.json> (tools/game-oracle/w1d_cov.js, from the same source):
// the mutant runs only on the calls that run its line, smallest trace
// first; a line run while the module loads (and a mutation in the columns
// run there) runs on every call; a line no call runs is "unreached" (a
// mutant that does not even compile is "killed (throws)").
const COV = opt('--cov', null) ? JSON.parse(fs.readFileSync(opt('--cov', null), 'utf8')) : null;
function plan(mu) {
  if (!COV) return { all: true };
  const c = COV.files[path.basename(TARGET)];
  const L = mu.li + 1;
  const mc = c.modCols && c.modCols[L];
  if (mc && mc.some(x => x >= mu.col && x < mu.col + Math.max(1, mu.len))) return { all: true };
  const pairs = c.lines[L] || [];
  const by = {};
  for (const [t, f] of pairs) (by[t] || (by[t] = [])).push(parseInt(f, 16));
  return { by };
}

function check(pl = { all: true }) {
  const T = require(path.join(ROOT, 'src/test/game-trace.js'));
  const { MEMORY_STATUS } = require(path.join(ROOT, 'src/game/game-env.js'));
  const G = n => require(path.join(ROOT, 'src/game', n + '.js'));
  // every port, as src/test/game-w1d.test.js registers them (W1-C's text
  // ports through game-load.js's bridge)
  const P = Object.assign({ 0x009740c0: (R, _, n) => R.newMem(n) }, G('game-load').textPorts(G('game-text')),
    ...['game-stream', 'game-files', 'game-cm4', 'game-util', 'game-folders', 'game-load'].map(n => G(n).PORTS));
  const SPEC = require(path.join(ROOT, 'src/test/game-w1d-spec.js')).spec;
  // --own: check only the calls of the target file's own ports (a callee's
  // mutant is caught at its own calls); --traces a,b: only these traces
  const own = argv.includes('--own') ? Object.keys(require(TARGET).PORTS).map(Number) : null;
  const pickT = opt('--traces', null);
  const traces = fs.readdirSync(W1D).filter(f => f.endsWith('.trace'))
    .filter(f => !pickT || pickT.split(',').includes(f.slice(0, -6)))
    .filter(f => pl.all || pl.by[f.slice(0, -6)])
    .sort((a, b) => fs.statSync(path.join(W1D, a)).size - fs.statSync(path.join(W1D, b)).size);
  for (const f of traces) {
    const file = path.join(W1D, f);
    const v = JSON.parse(fs.readFileSync(file.replace(/\.trace$/, '.json'), 'utf8')).variant || {};
    const hook = v.availPhysMb === undefined ? null : R => {
      R.globalMemoryStatus = p => MEMORY_STATUS.forEach((x, i) => R.m.w32(p + 4 * i, i === 3 ? v.availPhysMb * 2 ** 20 : x));
    };
    const rf = file.replace(/\.trace$/, '.reads.json');
    const reads = fs.existsSync(rf) ? JSON.parse(fs.readFileSync(rf, 'utf8')) : null;
    // a call the unmodified ports leave at the same unported callee of
    // another leg (w1d_cov.js) is not a difference
    const fr = COV && COV.foreign[f.slice(0, -6)] || {};
    const tolerate = (why, rec) => fr[rec] === why;
    const only = pl.all ? own : pl.by[f.slice(0, -6)];
    const res = T.check(file, SPEC, R => R.register(P), { hook, stop: true, reads, only, tolerate });
    for (const [a, r] of Object.entries(res)) if (r.ok + (r.foreign || 0) !== r.calls) return `${f.slice(0, -6)}#${(+a).toString(16)}`;
  }
  return null;
}

function run(src, pl) {
  override = src;
  try {
    if (pl && !pl.all && !Object.keys(pl.by).length) {
      new (require('node:vm').Script)(src, { filename: TARGET });
      return 'unreached';
    }
    const k = check(pl);
    return k ? 'killed ' + k : 'alive';
  } catch (e) {
    return 'killed (throws) ' + String(e && e.message || e).slice(0, 80);
  } finally { override = null; }
}

const OPS = [
  [/ < /g, ' <= '], [/ <= /g, ' < '], [/ > /g, ' >= '], [/ >= /g, ' > '],
  [/ === /g, ' !== '], [/ !== /g, ' === '], [/ && /g, ' || '], [/ \|\| /g, ' && '],
  [/ \+ /g, ' - '], [/ - /g, ' + '], [/ \* /g, ' / '], [/ \/ /g, ' * '],
  [/ & /g, ' | '], [/ \| /g, ' & '], [/ << /g, ' >> '], [/ >> /g, ' << '], [/ >>> /g, ' >> '],
  [/\b(0x[0-9a-f]+|\d+)\b/g, n => String(Number(n) + 1)],
  [/\b(0x[0-9a-f]+|\d+)\b/g, n => String(Number(n) - 1)],
  [/!/g, ''], [/\+\+/g, '--'], [/\bbreak;/g, ';'], [/\breturn 0;/g, 'return 1;'], [/\breturn 1;/g, 'return 0;'],
];
const mutants = [];
for (let li = 0; li < lines.length; li++) {
  const full = lines[li];
  if (/^\s*(\/\/|$)/.test(full) || /require\(|module\.exports|root\.CM|'use strict'/.test(full)) continue;
  const cut = full.indexOf(' //');
  const line = cut >= 0 ? full.slice(0, cut) : full;
  const tail = cut >= 0 ? full.slice(cut) : '';
  OPS.forEach(([re, rep]) => {
    for (const mt of line.matchAll(new RegExp(re.source, 'g'))) {
      if (re.source === '!' && line[mt.index + 1] === '=') continue;
      const repl = typeof rep === 'function' ? rep(mt[0]) : rep;
      const mutated = line.slice(0, mt.index) + repl + line.slice(mt.index + mt[0].length);
      if (mutated !== line) mutants.push({ li, col: mt.index, len: mt[0].length, text: mutated + tail, show: `${li + 1}: ${mutated.trim().slice(0, process.env.W1D_SHOW ? 400 : 140)}` });
    }
  });
}

// --list: one line per mutant, "id<TAB>line<TAB>text" (tools/game-oracle/w1d_mutrun.py)
if (argv.includes('--list')) { fs.writeSync(1, mutants.map((mu, i) => `${i}\t${mu.li + 1}\t${mu.show}\n`).join('')); process.exit(0); }
if (argv.includes('--count')) { console.log(`mutants ${mutants.length}`); process.exit(0); }
// --lines a-b,c-d: print the ids of the mutants on those lines (for --ids)
if (opt('--lines', null)) {
  const rs = opt('--lines', null).split(',').map(r => r.split('-').map(Number));
  console.log(mutants.map((mu, i) => [i, mu.li + 1]).filter(([, l]) => rs.some(([a, b]) => l >= a && l <= b)).map(([i]) => i).join('\n'));
  process.exit(0);
}
if (COV && COV.files[path.basename(TARGET)].sha !== require('node:crypto').createHash('sha256').update(original).digest('hex')) {
  console.log('coverage file is for another source'); process.exit(1);
}
// with --cov the unmodified run is w1d_cov.js's own (it fails when a port
// differs)
if (only === null && !COV) {
  const base = run(original);
  if (base !== 'alive') { console.log('UNMUTATED SOURCE FAILS: ' + base); process.exit(1); }
  console.log(`${path.relative(ROOT, TARGET)} mutants ${mutants.length}`);
}
if (only === null && COV) console.log(`${path.relative(ROOT, TARGET)} mutants ${mutants.length} (coverage: ${opt('--cov', null)})`);
const ids = opt('--ids', null);
const pick = only !== null ? [Number(only)]
  : ids ? fs.readFileSync(ids, 'utf8').split(/\s+/).filter(Boolean).map(Number)
  : mutants.map((_, i) => i).filter(i => i >= FROM && i <= TO);
const tally = {};
const { spawnSync } = require('node:child_process');
for (const i of pick) {
  const mu = mutants[i];
  let res;
  if (only !== null) {
    const src = lines.slice(); src[mu.li] = mu.text;
    res = run(src.join('\n'), plan(mu));
    if (argv.includes('--child')) { fs.writeSync(1, 'RESULT ' + res + '\n'); process.exit(0); }
  } else {
    const pass = ['--own', '--traces', '--cov'].flatMap(k => (k === '--own' ? (argv.includes(k) ? [k] : []) : (opt(k, null) ? [k, opt(k, null)] : [])));
    const r = spawnSync(process.execPath, ['--max-old-space-size=2500', __filename, '--file', TARGET, '--only', String(i), '--child', ...pass],
      { encoding: 'utf8', timeout: Number(opt('--timeout', 120)) * 1000 });
    const m = /RESULT (.*)/.exec(r.stdout || '');
    res = m ? m[1] : r.error && r.error.code === 'ETIMEDOUT' ? 'timeout' : 'error ' + String(r.stderr || '').split('\n').filter(Boolean).pop();
  }
  const kind = res.split(' ')[0];
  tally[kind] = (tally[kind] || 0) + 1;
  console.log(`#${i} ${mu.show} => ${res}`);
}
console.log('summary ' + JSON.stringify(tally));
