// P7-Q4: the kick-off part of src/io/match-run.js --pkm for every engine
// world, after the worlds were made again with the current start.js.
//
//   node tools/match-oracle/quick_kickcheck.js [--only NAME[,NAME...]] [--json out.json]
//
// For each copy/engine-worlds/verify/<name>.json: the port's kick-off built
// from the match's .pkm (match-world.js buildFromPkm, what the world file
// holds: the verify file's round trip) against the original's kick-off
// (copy/wholejs/<dir>/snap.json.gz, whole_js.py in Unicorn), allocations
// paired (match-world.js Linker) and compared whole with the globals, as
// match-run.js --pkm does before it plays. Also printed from the verify
// file: its round trip, the loop heads against the original's, the result
// and that the world file is not older than src/core/start.js.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '../..');
const W = require(path.join(ROOT, 'src/io/match-world.js'));

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const ONLY = opt('--only', null);
const VER = path.join(ROOT, 'copy/engine-worlds/verify');
const startMtime = fs.statSync(path.join(ROOT, 'src/core/start.js')).mtimeMs;

function dirOf(v) {
  if (v.save !== undefined && v.id !== undefined && v.restore !== undefined) return path.join(ROOT, 'copy/wholejs', `${v.save}-${v.id}-${v.restore}`);
  const m = /^new-(\d+)$/.exec(v.name);
  if (m) {
    const n = Number(m[1]);
    const d = fs.readdirSync(path.join(ROOT, 'copy/wholejs')).find(x => x === `new-${n}-${900000 + n}-on`);
    if (d) return path.join(ROOT, 'copy/wholejs', d);
  }
  return null;
}

const out = [];
let bad = 0;
const names = fs.readdirSync(VER).filter(f => f.endsWith('.json')).map(f => f.replace(/\.json$/, '')).sort()
  .filter(n => !ONLY || ONLY.split(',').includes(n));
for (const name of names) {
  const v = JSON.parse(fs.readFileSync(path.join(VER, name + '.json'), 'utf8'));
  const file = path.join(ROOT, v.file || `copy/engine-worlds/${name}.js`);
  const r = { name, fresh: fs.existsSync(file) && fs.statSync(file).mtimeMs > startMtime, verifyOk: v.ok,
    roundTrip: v.roundTrip ? v.roundTrip.ok : null, loopHeads: [v.loopHeads, v.originalLoopHeads], firstDiff: v.firstDiff };
  const dir = dirOf(v);
  try {
    if (!dir || !fs.existsSync(path.join(dir, 'pre.json.gz'))) throw new Error(`no wholejs dir for ${name}`);
    const pre = W.readDoc(path.join(dir, 'pre.json.gz'));
    const pkm = new Uint8Array(fs.readFileSync(path.join(ROOT, pre.pkm)));
    const B = W.buildFromPkm(pre, pkm);
    const A = W.loadWorld(W.readDoc(path.join(dir, 'snap.json.gz')));
    const L = new W.Linker(A.m, B.m, pre.brk);
    const k = W.compareWorlds(L, A.match, B.match, 6);
    r.kickoff = { pairs: k.pairs, unpaired: k.unmatched_port_allocations, differing: k.pairs_differing, bytes: k.bytes, globals: k.globals_bytes };
    r.ok = !k.pairs_differing && !k.globals_bytes && !k.unmatched_port_allocations && r.fresh && v.ok !== false && r.roundTrip !== false && !v.firstDiff;
  } catch (e) {
    r.error = String(e && e.message || e).slice(0, 200);
    r.ok = false;
  }
  if (!r.ok) bad++;
  out.push(r);
  console.log(`${name}\t${r.ok ? 'ok' : 'BAD'}\t${r.kickoff ? `kick-off: ${r.kickoff.pairs} pairs, ${r.kickoff.differing} differ (${r.kickoff.bytes} bytes), globals ${r.kickoff.globals}, unpaired ${r.kickoff.unpaired}` : r.error}` +
    `\tworld ${r.fresh ? 'newer than start.js' : 'OLDER than start.js'}; verify ok ${v.ok}, round trip ${r.roundTrip}, loop heads ${r.loopHeads.join('/')}${v.firstDiff ? ', first diff ' + JSON.stringify(v.firstDiff) : ''}`);
}
if (opt('--json', null)) fs.writeFileSync(opt('--json'), JSON.stringify(out, null, 1));
console.log(`${names.length} worlds, ${bad} not ok`);
process.exitCode = bad ? 1 : 0;
