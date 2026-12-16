// W1-J1: write tools/game-oracle/ledger-w1j1.tsv (address, status) from
// the claims and a check of every call in the step trace.
//
//   node tools/game-oracle/w1j1_ledger.js [--all]
//
// Status: "ported" when the function has a port and every call of it in
// the trace (a sample of hot ones, all with --all: slow) equals the original;
// "todo" otherwise. fn-verified and step-verified are set by hand after
// the other criteria (branches, version gates, mutation, read check).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '../..');
const RP = require(path.join(ROOT, 'src/game/game-rules-replay.js'));
const MODS = ['game-rules-base', 'game-rules-settings', 'game-rules-transfer', 'game-rules-nations'];
const ports = Object.assign({}, ...MODS.map(f => require(path.join(ROOT, 'src/game', f + '.js')).SPEC));
for (const a of Object.keys(ports)) if (ports[a].pending) delete ports[a];
const claims = fs.readFileSync(path.join(__dirname, 'w1j1-claims.tsv'), 'utf8').split('\n')
  .filter(l => l && !l.startsWith('#') && !l.startsWith('address')).map(l => l.split('\t')[0]);
const out = path.join(__dirname, 'ledger-w1j1.tsv');
const keep = new Map();
if (fs.existsSync(out)) {
  for (const l of fs.readFileSync(out, 'utf8').split('\n').slice(1)) {
    const [a, s] = l.split('\t');
    if (a && /verified/.test(s)) keep.set(a, s);
  }
}
const tr = RP.load(path.join(ROOT, 'copy/game-oracle/w1j1/step2.trace'));
const res = RP.check(tr, ports, { all: process.argv.includes('--all') });
const rows = ['address\tstatus'];
const tally = {};
for (const a of claims) {
  const r = res[parseInt(a, 16)];
  let s = r && r.checked && r.ok === r.checked ? 'ported' : 'todo';
  // qsort has no records of its own (a DLL thunk): it runs inside the
  // checks of its one caller here, 006cb590
  if (a === '00a4010e') { const c = res[0x006cb590]; s = c && c.checked && c.ok === c.checked ? 'ported' : 'todo'; }
  if (s === 'ported' && keep.has(a)) s = keep.get(a);
  tally[s] = (tally[s] || 0) + 1;
  rows.push(`${a}\t${s}`);
  if (s === 'todo') console.log(a, r ? `${r.checked - r.ok}/${r.checked} ${JSON.stringify(r.bad[0])}`.slice(0, 300) : 'no calls');
}
fs.writeFileSync(out, rows.join('\n') + '\n');
console.log(JSON.stringify(tally));
