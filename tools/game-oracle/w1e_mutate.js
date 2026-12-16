// W1-E: whole-file mutation of the leg-E ports (src/game/game-db-pool.js,
// game-db-table.js, game-db-small.js, game-db-link.js), each kill with
// what caught it.
//
//   node tools/game-oracle/w1e_mutate.js --file <src/game/x.js> [--from N --to M] [--ids f] [--only N] [--count]
//
// Run it in a frozen copy of the tree (CLAUDE.md; `copy` may be a link to
// the real one, it is only read): the source is read once and each mutant
// is compiled in its place in its own node process (no cascade between
// mutants; a hang is "timeout", unresolved until re-run in a fresh process).
// Checks, in this order, stopping at the first difference:
//   1. the whole load step of each small table from its snapshot
//      (copy/game-oracle/steps/222; game-cmp rules) - "step:<call>";
//   2. the targeted cases (copy/game-oracle/w1e/cases/*.cases) -
//      "cases:<function>#<case>";
//   3. the sampled call traces (copy/game-oracle/w1e/*.trace), smallest
//      first, with the read check where recorded - "<trace>#<function>".
// Printed per mutant: "killed <what>", "alive", "timeout" or "error <message>".
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const TARGET = path.resolve(ROOT, opt('--file', 'src/game/game-db-pool.js'));
const only = opt('--only', null);
const FROM = Number(opt('--from', 0)), TO = Number(opt('--to', 1e9));
const W1E = path.join(ROOT, 'copy/game-oracle/w1e');
const STEPS = path.join(ROOT, 'copy/game-oracle/steps/222');
const NO_TRACES = argv.includes('--no-traces');

const original = fs.readFileSync(TARGET, 'utf8');
const lines = original.split('\n');
let override = null;
const comp = Module.prototype._compile;
Module.prototype._compile = function (content, filename) {
  return comp.call(this, override !== null && filename === TARGET ? override : content, filename);
};

const STEP_CALLS = ['00749b4d', '00749b69', '00749b82', '00749d29', '00749ddb', '00749df5', '00749e19', '00749e33', '00749edc', '00749f1d',
  '00749f51', '00749f6b', '00749f9f', '00749fc3', '0074a06c', '0074a0d5', '0074a0f2', '0074a052', '0074a01e',
  '0074a038', '0074a0bb', '0074a10f', '0074a12c'];

function check() {
  const T = require(path.join(ROOT, 'src/test/game-trace.js'));
  const GS = require(path.join(ROOT, 'src/game/game-state.js'));
  const { compare } = require(path.join(ROOT, 'src/game/game-cmp.js'));
  const Link = require(path.join(ROOT, 'src/game/game-db-link.js'));
  const { STAND_INS } = require(path.join(ROOT, 'src/test/game-db-standins.js'));
  const { spec } = require(path.join(ROOT, 'src/test/game-db-spec.js'));
  const { checkCases } = require(path.join(ROOT, 'src/test/game-db-check.js'));
  const register = R => Link.register(R, STAND_INS);
  // 1. whole steps
  const idx = GS.stepIndex(STEPS).records;
  for (const call of STEP_CALLS) {
    const pre = idx.findIndex(r => r.kind === 'pre' && r.call === call);
    const post = idx.findIndex(r => r.kind === 'post' && r.pre === pre);
    const before = GS.replaySteps(STEPS, pre);
    const meta = before.meta, esp = meta.esp - 4, a = meta.args;
    const R = T.runtimeAt(before, esp);
    register(R);
    const callee = parseInt(meta.callee, 16);
    const eax = (callee === 0x0071d440 || callee === 0x00791550) ? R.call(callee, meta.ecx, a[0]) : callee === 0x00740ef0 ? R.call(callee, meta.ecx)
      : R.call(callee, meta.ecx, a[0], a[1], a[2], a[3]);
    const after = GS.replaySteps(STEPS, post);
    const got = GS.stateOf(R.m, R.env, after);
    const r = compare(after, got);
    const okEax = (callee === 0x0071d440 || callee === 0x00791550) ? (eax >>> 0) === (after.meta.eax >>> 0) : (eax & 0xff) === (after.meta.eax & 0xff);
    if (!r.equal || r.dead_bytes_differ || !okEax) return 'step:' + call;
  }
  // 2. targeted cases
  const cdir = path.join(W1E, 'cases');
  if (fs.existsSync(cdir)) {
    for (const f of fs.readdirSync(cdir).filter(x => x.endsWith('.cases')).sort()) {
      const r = checkCases(path.join(cdir, f), register, { stop: true });
      if (r.ok !== r.calls) return `cases:${f.slice(0, -6)}#${r.bad[0].case}`;
    }
  }
  // 3. traces (--no-traces: left for a second pass over the survivors)
  if (NO_TRACES) return null;
  const traces = fs.readdirSync(W1E).filter(f => f.endsWith('.trace'))
    .sort((p, q) => fs.statSync(path.join(W1E, p)).size - fs.statSync(path.join(W1E, q)).size);
  for (const f of traces) {
    const file = path.join(W1E, f);
    const rf = file.replace(/\.trace$/, '.reads.json');
    const reads = fs.existsSync(rf) ? JSON.parse(fs.readFileSync(rf, 'utf8')) : null;
    const res = T.check(file, spec, register, { stop: true, reads });
    for (const [a, r] of Object.entries(res)) if (r.ok !== r.calls) return `${f.slice(0, -6)}#${(+a).toString(16)}`;
  }
  return null;
}

function run(src) {
  override = src;
  try {
    const k = check();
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
      if (mutated !== line) mutants.push({ li, text: mutated + tail, show: `${li + 1}: ${mutated.trim().slice(0, 140)}` });
    }
  });
}

if (argv.includes('--count')) { console.log(`mutants ${mutants.length}`); process.exit(0); }
if (only === null && !argv.includes('--no-base')) {
  const base = run(original);
  if (base !== 'alive') { console.log('UNMUTATED SOURCE FAILS: ' + base); process.exit(1); }
  console.log(`${path.relative(ROOT, TARGET)} mutants ${mutants.length}`);
}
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
    res = run(src.join('\n'));
    if (argv.includes('--child')) { process.stdout.write('RESULT ' + res + '\n'); process.exit(0); }
  } else {
    const r = spawnSync(process.execPath, ['--max-old-space-size=2500', __filename, '--file', TARGET, '--only', String(i), '--child', ...(NO_TRACES ? ['--no-traces'] : [])],
      { encoding: 'utf8', timeout: 180000 });
    const m = /RESULT (.*)/.exec(r.stdout || '');
    res = m ? m[1] : r.error && r.error.code === 'ETIMEDOUT' ? 'timeout' : 'error ' + String(r.stderr || '').split('\n').filter(Boolean).pop();
  }
  const kind = res.split(' ')[0];
  tally[kind] = (tally[kind] || 0) + 1;
  console.log(`#${i} ${mu.show} => ${res}`);
}
console.log('summary ' + JSON.stringify(tally));
