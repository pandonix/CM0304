// P7-T3: whole-file mutation of src/ui/text-builder.js (008ecb60 text
// builder, 00969b70 formation text and their formatter part), each kill
// with the case that caught it.
//
//   node tools/match-oracle/text_mutate.js [--only N] [--lines a-b] [--from N --to M]
//
// The source is read once (a frozen copy in memory; the file on disk is
// never changed) and each mutant is compiled in its place, in its own node
// process (no cascade between mutants; a hang is "timeout", unresolved).
// Cases, stopping at the first that fails: every copy/p7t3/cases/*.json.gz
// written by text_cases.py (hand-made cases, 00969b70 runs, the match's
// records with each flag set, every variant of every event), then the
// whole-match text runs of text_whole.py (copy/wholejs-text/*/orig.json.gz
// text at full time is not loaded here: too slow; the kick-off runs
// text-kick.json.gz are). Printed per mutant: "killed <file>#<part>:<case>",
// "alive", "timeout" or "error <message>".
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const TARGET = path.join(ROOT, 'src/ui/text-builder.js');

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const only = opt('--only', null);
const [L0, L1] = (opt('--lines', '1-100000')).split('-').map(Number);
const FROM = Number(opt('--from', 0)), TO = Number(opt('--to', 1e9));

const original = fs.readFileSync(TARGET, 'utf8');
const lines = original.split('\n');
let override = null;
const comp = Module.prototype._compile;
Module.prototype._compile = function (content, filename) {
  return comp.call(this, override !== null && filename === TARGET ? override : content, filename);
};

function check(TB) {
  const TC = require(path.join(ROOT, 'tools/match-oracle/text_cases.js'));
  const W = require(path.join(ROOT, 'src/io/match-world.js'));
  const sp = check.sp || (check.sp = TC.specs());
  for (const f of TC.files([])) {
    const rep = TC.check(W.readDoc(f), { ...sp, TB, stopEarly: true });
    if (rep.first) {
      const x = rep.first;
      return `${path.basename(f, '.json.gz')}#${x.part}:${x.name !== undefined ? x.name : x.k !== undefined ? x.k : x.code}`;
    }
  }
  const TW = require(path.join(ROOT, 'tools/match-oracle/text_whole.js'));
  const dir = path.join(ROOT, 'copy/wholejs-text');
  for (const d of fs.readdirSync(dir).sort()) {
    if (!fs.existsSync(path.join(dir, d, 'text-kick.json.gz'))) continue;
    const r = TW.kick(path.join(dir, d), { TB });
    if (r.text.records_equal !== r.text.records || r.text.returned_differs) return `${d}#kick:${JSON.stringify((r.text.examples[0] || {}).k)}`;
    if (r.formation && r.formation.equal !== r.formation.runs) return `${d}#kick-formation`;
  }
  const pw = pageWorld(TB);
  if (pw) return 'new-8#page-world:' + pw;
  return null;
}

// personNames on a composed page world (database handles at +0x788)
// against the original's own kick-off of the same match: the check of
// src/test/text-builder.test.js (P6-N1 new-8), when its inputs are here
function pageWorld(TB) {
  const NEW8 = path.join(ROOT, 'copy/new-matches/new-8/meta.json');
  const POOL = path.join(ROOT, 'copy/ui-build/play-pool.js');
  if (!fs.existsSync(NEW8) || !fs.existsSync(POOL)) return null;
  const zlib = require('node:zlib');
  const W = require(path.join(ROOT, 'src/io/match-world.js'));
  const NM = require(path.join(ROOT, 'src/io/new-match.js'));
  const EW = require(path.join(ROOT, 'src/io/engine-world.js'));
  const text = fs.readFileSync(POOL, 'utf8');
  const P = JSON.parse(text.slice(text.indexOf('window.CM_PLAY_POOL = ') + 22).replace(/;\s*$/, ''));
  const gunzip = x => new Uint8Array(zlib.gunzipSync(Buffer.from(x, 'base64')));
  const mt = JSON.parse(fs.readFileSync(NEW8, 'utf8'));
  const run = path.join(ROOT, 'copy/wholejs', `new-8-${mt.id}-on`);
  const pre = W.readDoc(path.join(run, 'pre.json.gz'));
  const arc = a => new Uint8Array(fs.readFileSync(path.join(ROOT, mt.sourceMembers, `match_${a}.pkm`)));
  const doc = NM.buildDoc({ base: P.base, v: arc(mt.sources.home.archive), w: arc(mt.sources.away.archive),
    bSide: mt.sources.away.side, ctx: mt.ctx, seeds: mt.seeds, human: null,
    kits: pre.club_kits, database: W.saveDatabase(pre) }, gunzip).doc;
  const { m, match } = EW.fromDoc(doc, x => x);
  const A = W.loadWorld(W.readDoc(path.join(run, 'snap.json.gz')));
  for (const s of [0, 1]) {
    const ta = A.m.u32(A.match + 0x88 + 4 * s), tp = m.u32(match + 0x88 + 4 * s);
    for (let k = 0; k < 23; k++) {
      const pa = A.m.u32(ta + 0x44c + 4 * k);
      if (!pa) continue;
      const pp = m.u32(tp + 0x44c + 4 * k);
      const want = JSON.stringify(TB.personNames(A.m, pa)), have = JSON.stringify(TB.personNames(m, pp));
      if (want !== have) return `side ${s} squad ${k}`;
    }
  }
  return null;
}

function run(src) {
  override = src;
  try {
    delete require.cache[TARGET];
    const TB = require(TARGET);
    const k = check(TB);
    return k ? 'killed ' + k : 'alive';
  } catch (e) {
    return 'killed (throws) ' + String(e && e.message || e).slice(0, 80);
  } finally { override = null; delete require.cache[TARGET]; }
}

const OPS = [
  [/ < /g, ' <= '], [/ <= /g, ' < '], [/ > /g, ' >= '], [/ >= /g, ' > '],
  [/ === /g, ' !== '], [/ !== /g, ' === '], [/ && /g, ' || '], [/ \|\| /g, ' && '],
  [/ \+ /g, ' - '], [/ - /g, ' + '], [/ \* /g, ' / '], [/ \/ /g, ' * '], [/ % /g, ' * '],
  [/ & /g, ' | '], [/ \| /g, ' & '], [/ << /g, ' >> '], [/ >> /g, ' << '],
  [/\b(0x[0-9a-f]+|\d+)\b/g, n => String(Number(n) + 1)],
  [/\b(0x[0-9a-f]+|\d+)\b/g, n => String(Number(n) - 1)],
  [/!/g, ''], [/\+\+/g, '--'], [/\bcontinue;/g, ';'], [/\bbreak;/g, ';'],
  [/\btrue\b/g, 'false'], [/\bfalse\b/g, 'true'], [/'[^'\n]*'/g, s => (s === "''" ? "'x'" : "''")],
];
const mutants = [];
for (let li = L0 - 1; li < Math.min(L1, lines.length); li++) {
  const full = lines[li];
  if (/^\s*(\/\/|$)/.test(full)) continue;
  const cut = full.indexOf(' //');
  const line = cut >= 0 ? full.slice(0, cut) : full;
  const tail = cut >= 0 ? full.slice(cut) : '';
  OPS.forEach(([re, rep]) => {
    for (const mt of line.matchAll(new RegExp(re.source, 'g'))) {
      if (re.source === '!' && line[mt.index + 1] === '=') continue;
      const repl = typeof rep === 'function' ? rep(mt[0]) : rep;
      const mutated = line.slice(0, mt.index) + repl + line.slice(mt.index + mt[0].length);
      if (mutated !== line) mutants.push({ li, text: mutated + tail, show: `${li + 1}: ${mutated.trim().slice(0, 140)}` });
    }
  });
}

if (argv.includes('--count')) { console.log(`mutants ${mutants.length}`); process.exit(0); }
if (only === null) {
  const base = run(original);
  if (base !== 'alive') { console.log('UNMUTATED SOURCE FAILS: ' + base); process.exit(1); }
  console.log(`mutants ${mutants.length}`);
}
const ids = opt('--ids', null);   // a file of mutant numbers (one per line): re-runs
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
    res = run(src.join('\n'));
    if (argv.includes('--child')) { process.stdout.write('RESULT ' + res + '\n'); process.exit(0); }
  } else {
    const r = spawnSync(process.execPath, [__filename, '--only', String(i), '--child', '--lines', `${L0}-${L1}`], { encoding: 'utf8', timeout: 30000 });
    const m = /RESULT (.*)/.exec(r.stdout || '');
    res = m ? m[1] : r.error && r.error.code === 'ETIMEDOUT' ? 'timeout' : 'error ' + String(r.stderr || '').split('\n').filter(Boolean).pop();
  }
  const kind = res.split(' ')[0];
  tally[kind] = (tally[kind] || 0) + 1;
  console.log(`#${i} ${mu.show} => ${res}`);
}
console.log('summary ' + JSON.stringify(tally));
