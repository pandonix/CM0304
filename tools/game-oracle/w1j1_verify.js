// W1-J1: set fn-verified in tools/game-oracle/ledger-w1j1.tsv for the ports
// that meet all five criteria of CLAUDE.md, from the evidence files:
//   1. branches  tools/game-oracle/w1j1_branches.tsv: no direction of the
//                function (or of a function it inlines) left "open";
//   2. version   no database or stream version is read in J1 (docs/game-heap.md
//                17.3); the year gates of 00855410 / 008910e0 are run at K-1, K,
//                K+1 by the y* cases: their case traces must pass (--cases-ok);
//   3. mutation  tools/game-oracle/w1j1-mutants.tsv: no mutant of a line of
//                the function (or of a line every port shares) left "open" or
//                "notrun";
//   4. reads     and
//   5. calls     copy/game-oracle/w1j1/all.json (tools/game-oracle/w1j1_all.js):
//                every call of the function equal to the original, and no
//                byte read that the original does not read.
//
//   node tools/game-oracle/w1j1_verify.js --cases-ok [--dry]
//
// Rows that fail keep "ported" (or "todo"); the reasons are printed.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '../..');
const argv = process.argv.slice(2);
const { lineFns } = require('./w1j1_fast.js');
const MODS = ['game-rules-base', 'game-rules-settings', 'game-rules-transfer', 'game-rules-nations'];
// functions run inside a port without a trace record of their own: their
// open branches and mutants count against that port too. 006c2b50 and
// 00806160 are not ports (a qsort comparator, a helper written into
// 006cb590); the inline ports' callers come from the clean run that
// w1j1_fast.js --inline-map records (copy/game-oracle/w1j1/fast/inline.json).
const INLINED = { 0x006cb590: [0x006c2b50, 0x00806160] };
{
  const ix = JSON.parse(fs.readFileSync(path.join(ROOT, 'copy/game-oracle/w1j1/fast/index.json'), 'utf8'));
  const addrOf = new Map();
  for (const [a, ks] of Object.entries(ix.calls)) for (const k of ks) addrOf.set(k, +a);
  const im = JSON.parse(fs.readFileSync(path.join(ROOT, 'copy/game-oracle/w1j1/fast/inline.json'), 'utf8'));
  for (const [a, ks] of Object.entries(im)) {
    for (const c of new Set(ks.map(k => addrOf.get(k)))) (INLINED[c] = INLINED[c] || []).push(+a);
  }
}
const inlinedIn = fn => Object.entries(INLINED).filter(([, inl]) => inl.includes(fn)).map(([c]) => +c);
const hex = a => (a >>> 0).toString(16).padStart(8, '0');

const ledgerPath = path.join(__dirname, 'ledger-w1j1.tsv');
const ledger = fs.readFileSync(ledgerPath, 'utf8').split('\n').filter(Boolean).slice(1).map(l => l.split('\t'));
const all = JSON.parse(fs.readFileSync(path.join(ROOT, 'copy/game-oracle/w1j1/all.json'), 'utf8'));
const why = new Map();
const no = (a, w) => { if (!why.has(a)) why.set(a, []); why.get(a).push(w); };

// 1. branches
for (const l of fs.readFileSync(path.join(__dirname, 'w1j1_branches.tsv'), 'utf8').split('\n')) {
  const p = l.split('\t');
  if (p.length < 6 || p[5] !== 'open') continue;
  const fn = parseInt(p[1], 16);
  no(fn, `branch ${p[0]} ${p[3]} open`);
  for (const caller of inlinedIn(fn)) no(caller, `inlined ${p[1]}: branch ${p[0]} ${p[3]} open`);
}
// 2. version gates
if (!argv.includes('--cases-ok')) for (const a of [0x00855410, 0x008910e0]) no(a, 'year-gate cases not confirmed');
// 3. mutation
const muts = new Map();
for (const l of fs.readFileSync(path.join(__dirname, 'w1j1-mutants.tsv'), 'utf8').split('\n')) {
  const p = l.split('\t');
  if (p.length < 5 || l.startsWith('#') || p[0] === 'file') continue;
  if (!muts.has(p[0])) muts.set(p[0], []);
  muts.get(p[0]).push(p);
}
const everyone = [];
for (const f of MODS) {
  const file = f + '.js';
  const lines = fs.readFileSync(path.join(ROOT, 'src/game', file), 'utf8').split('\n');
  const fns = lineFns(lines);
  const rows = muts.get(file) || [];
  if (!rows.length) { everyone.push(`${file}: no mutation results`); continue; }
  for (const p of rows) {
    if (p[3] !== 'open' && p[3] !== 'notrun') continue;
    const at = fns[+p[2] - 1];
    if (at === null) everyone.push(`${file}#${p[1]} (line ${p[2]}, shared) ${p[3]}`);
    else for (const a of at) {
      no(a, `mutant ${file}#${p[1]} ${p[3]}`);
      for (const caller of inlinedIn(a)) no(caller, `inlined ${a.toString(16)}: mutant ${file}#${p[1]} ${p[3]}`);
    }
  }
}
// 4, 5. calls and reads
const calls = new Map(Object.entries(all).map(([a, r]) => [parseInt(a, 16), r]));

const tally = {};
const out = ['address\tstatus'];
for (const [a, s0] of ledger) {
  const n = parseInt(a, 16);
  let s = s0 === 'fn-verified' ? 'ported' : s0;
  const r = calls.get(n);
  if (s === 'ported') {
    if (n === 0x00a4010e) {
      const c = calls.get(0x006cb590);
      if (!c || c.ok !== c.calls) no(n, 'caller 006cb590 not all equal');
    } else if (!r) no(n, 'no all-calls result');
    else if (r.ok !== r.calls || r.checked !== r.calls) no(n, `calls ${r.ok}/${r.calls} ${JSON.stringify(r.bad[0] || '').slice(0, 120)}`);
    if (everyone.length) no(n, everyone[0] + (everyone.length > 1 ? ` (+${everyone.length - 1})` : ''));
    if (!why.has(n)) s = 'fn-verified';
  }
  tally[s] = (tally[s] || 0) + 1;
  out.push(`${a}\t${s}`);
}
for (const [a, w] of [...why].sort((x, y) => x[0] - y[0])) {
  if (!ledger.some(([x]) => parseInt(x, 16) === a)) continue;
  console.log(hex(a), w.length, w.slice(0, 3).join('; '));
}
if (!argv.includes('--dry')) fs.writeFileSync(ledgerPath, out.join('\n') + '\n');
console.log(JSON.stringify(tally));
