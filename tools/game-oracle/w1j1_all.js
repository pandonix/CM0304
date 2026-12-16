// W1-J1: every call of every J1 port in the step trace, checked against
// the original (src/game/game-rules-replay.js, all calls, not the
// sample of src/test/game-rules.test.js), with the read check when the
// original's read sets are there (tools/game-oracle/w1j1_cov.py writes
// copy/game-oracle/w1j1/<name>.cov.json): a port must not read a byte,
// outside the stack and the thread block, that the original's call (its
// callees included) does not read. The stand-ins' own reads are left out
// on both sides (src/test/game-trace.js logReads).
//
//   node tools/game-oracle/w1j1_all.js [--trace step2] [--no-reads] [--only a,b] [--out f.json]
//
// Prints, per port, calls / checked / ok and the first differences; exit
// code 1 when any call differs.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '../..');
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const name = opt('--trace', 'step2');
const RP = require(path.join(ROOT, 'src/game/game-rules-replay.js'));
const T = require(path.join(ROOT, 'src/test/game-trace.js'));
const MODS = ['game-rules-base', 'game-rules-settings', 'game-rules-transfer', 'game-rules-nations'];
const ports = Object.assign({}, ...MODS.map(f => require(path.join(ROOT, 'src/game', f + '.js')).SPEC));
for (const a of Object.keys(ports)) if (ports[a].pending) delete ports[a];

const t0 = Date.now();
const tr = RP.load(path.join(ROOT, 'copy/game-oracle/w1j1', name + '.trace'));
let reads = null;
const cov = path.join(ROOT, 'copy/game-oracle/w1j1', name + '.cov.json');
if (!argv.includes('--no-reads')) {
  if (!fs.existsSync(cov)) throw new Error('no ' + cov);
  reads = JSON.parse(fs.readFileSync(cov, 'utf8')).reads;
}
const only = opt('--only', null);
const opts = { all: true };
if (only) opts.only = new Set(only.split(',').map(x => parseInt(x, 16)));
if (reads) {
  // T.logReads wraps the reads of R.m; reads[k]: the original's ranges at entry record k
  opts.reads = new Proxy({}, { get: (_, k) => reads[k] || [] });
}
const res = RP.check(tr, ports, opts);
const out = {};
let bad = 0;
for (const [a, r] of Object.entries(res).sort((x, y) => x[0] - y[0])) {
  out[(+a).toString(16).padStart(8, '0')] = { calls: r.calls, checked: r.checked, ok: r.ok, bad: r.bad };
  if (r.ok !== r.checked) { bad++; console.log((+a).toString(16), r.checked - r.ok, '/', r.checked, JSON.stringify(r.bad.slice(0, 2)).slice(0, 400)); }
}
const tot = Object.values(res).reduce((s, r) => [s[0] + r.checked, s[1] + r.ok], [0, 0]);
console.log(`ports ${Object.keys(res).length} calls checked ${tot[0]} ok ${tot[1]} ports differing ${bad} reads ${!!reads} ${((Date.now() - t0) / 1000).toFixed(0)} s`);
if (opt('--out', null)) fs.writeFileSync(opt('--out'), JSON.stringify(out));
process.exit(bad ? 1 : 0);
