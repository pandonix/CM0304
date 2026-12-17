// W1-E: whole-file mutation of the leg-E ports (src/game/game-db-pool.js,
// game-db-table.js, game-db-small.js, game-db-link.js), each kill with
// what caught it.
//
//   node tools/game-oracle/w1e_mutate.js --file <src/game/x.js> [--from N --to M] [--ids f] [--only N] [--count] [--cover]
//   (--cover: each child runs only the checks that execute the mutated
//   position; see coverage() below)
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

// The checks as units, in this order: the whole steps, the case files,
// the traces (smallest first). Each unit: () => null | what caught it.
let UNITS = null;
function units() {
  if (UNITS) return UNITS;
  const T = require(path.join(ROOT, 'src/test/game-trace.js'));
  const GS = require(path.join(ROOT, 'src/game/game-state.js'));
  const { compare } = require(path.join(ROOT, 'src/game/game-cmp.js'));
  const Link = require(path.join(ROOT, 'src/game/game-db-link.js'));
  const { STAND_INS } = require(path.join(ROOT, 'src/test/game-db-standins.js'));
  const { spec } = require(path.join(ROOT, 'src/test/game-db-spec.js'));
  const { checkCases } = require(path.join(ROOT, 'src/test/game-db-check.js'));
  const register = R => Link.register(R, STAND_INS);
  const out = [];
  // 1. whole steps
  const idx = GS.stepIndex(STEPS).records;
  for (const call of STEP_CALLS) {
    out.push({ name: 'step:' + call, run: () => {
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
      return (!r.equal || r.dead_bytes_differ || !okEax) ? 'step:' + call : null;
    } });
  }
  // 2. targeted cases
  const cdir = path.join(W1E, 'cases');
  if (fs.existsSync(cdir)) {
    for (const f of fs.readdirSync(cdir).filter(x => x.endsWith('.cases')).sort()) {
      out.push({ name: 'cases:' + f, run: () => {
        const r = checkCases(path.join(cdir, f), register, { stop: true });
        return r.ok !== r.calls ? `cases:${f.slice(0, -6)}#${r.bad[0].case}` : null;
      } });
    }
  }
  // 3. traces (--no-traces: left for a second pass over the survivors)
  if (!NO_TRACES) {
    const traces = fs.readdirSync(W1E).filter(f => f.endsWith('.trace'))
      .sort((p, q) => fs.statSync(path.join(W1E, p)).size - fs.statSync(path.join(W1E, q)).size);
    for (const f of traces) {
      out.push({ name: 'trace:' + f, run: () => {
        const file = path.join(W1E, f);
        const rf = file.replace(/\.trace$/, '.reads.json');
        const reads = fs.existsSync(rf) ? JSON.parse(fs.readFileSync(rf, 'utf8')) : null;
        const res = T.check(file, spec, register, { stop: true, reads });
        for (const [a, r] of Object.entries(res)) if (r.ok !== r.calls) return `${f.slice(0, -6)}#${(+a).toString(16)}`;
        return null;
      } });
    }
  }
  UNITS = out;
  return out;
}

// run the units (all, or the indices in `pick`); the first catch or null
function check(pick) {
  const us = units();
  for (let i = 0; i < us.length; i++) {
    if (pick && !pick.has(i)) continue;
    const k = us[i].run();
    if (k) return k;
  }
  return null;
}

function run(src, pick) {
  override = src;
  try {
    const k = check(pick);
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
const lineStart = [];
for (let li = 0, o = 0; li < lines.length; li++) { lineStart.push(o); o += lines[li].length + 1; }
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
      if (mutated !== line) mutants.push({ li, pos: lineStart[li] + mt.index, text: mutated + tail, show: `${li + 1}: ${mutated.trim().slice(0, 140)}` });
    }
  });
}

// --cover: the parent runs every unit once on the unmutated source with
// V8 block coverage, one coverage take per unit (a take resets the
// counters). A mutant whose first changed character lies in code a unit
// never executes cannot change that unit's run, so its child runs only the
// units that execute that position; code run while the modules load
// (module top level) counts for every unit. A mutant no unit executes is
// reported "alive (no check executes it)" without a child.
const COVER = argv.includes('--cover');
// W1-E3: with the optimizing compilers on, a function inlined into hot
// code by an earlier unit stops counting in later units (W1-E2's small.js
// run: r32 showed no count in the AWARD case files after the steps, so 0074c280's
// read-failure cases were never run on its mutants and they came out
// "alive"). Precise coverage needs the parent unoptimized; children are
// unaffected (they only run checks).
if (COVER && only === null && !opt('--collect', null)) {
  require('node:v8').setFlagsFromString('--no-turbofan');
  require('node:v8').setFlagsFromString('--no-maglev');
}
let unitsFor = null;
function coverage() {
  // innermost range holding the position: its count
  const countAt = (rs, pos) => {
    let best = null;
    for (const g of rs) if (g.startOffset <= pos && pos < g.endOffset && (!best || g.endOffset - g.startOffset <= best.endOffset - best.startOffset)) best = g;
    return best ? best.count : 0;
  };
  const rel = path.relative(ROOT, TARGET);
  const pickFor = (load, per) => pos => countAt(load, pos) > 0 ? per.map((_, i) => i) : per.map((_, i) => i).filter(i => countAt(per[i], pos) > 0);
  // W1-E3: --cover-cache <file>: the per-unit ranges of every
  // src/game/game-db-*.js, from one parent run, reused by the --emit runs
  // of the other files in the same frozen copy (same sources, same units)
  const CACHE = opt('--cover-cache', null);
  if (CACHE && fs.existsSync(CACHE)) {
    const c = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
    if (c.units.length !== units().length || c.units.some((n, i) => n !== units()[i].name)) throw new Error('cover cache: other units');
    if (!c.files[rel]) throw new Error('cover cache: no ranges for ' + rel);
    return pickFor(c.files[rel].load, c.files[rel].per);
  }
  const inspector = require('node:inspector');
  const ses = new inspector.Session();
  ses.connect();
  const post = (m, p) => { let out, err, done = false; ses.post(m, p || {}, (e, r) => { err = e; out = r; done = true; });
    if (!done) throw new Error('inspector call not synchronous: ' + m); if (err) throw err; return out; };
  post('Profiler.enable');
  post('Profiler.startPreciseCoverage', { callCount: true, detailed: true });
  const GAME = require('node:url').pathToFileURL(path.join(ROOT, 'src/game')).href + '/game-db-';
  const take = () => {
    const by = {};
    for (const x of post('Profiler.takePreciseCoverage').result) {
      if (!x.url.startsWith(GAME)) continue;
      const rs = [];
      for (const fn of x.functions) for (const g of fn.ranges) rs.push({ startOffset: g.startOffset, endOffset: g.endOffset, count: g.count });
      by['src/game/' + x.url.slice(GAME.length - 'game-db-'.length)] = rs;
    }
    return by;
  };
  override = original;
  let us, base = null;
  const per = [];
  try {
    us = units();
    require(TARGET);                                   // loaded with everything the units need
    for (const f of fs.readdirSync(path.join(ROOT, 'src/game')).filter(x => /^game-db-(pool|table|small|clear|link|head|crt)\.js$/.test(x))) require(path.join(ROOT, 'src/game', f));
    const load = take();
    for (const u of us) { take(); const k = u.run(); if (k && !base) base = k; per.push(take()); }
    override = null;
    if (base) { console.log('UNMUTATED SOURCE FAILS: ' + base); process.exit(1); }
    const files = {};
    for (const f of Object.keys(load)) files[f] = { load: load[f], per: per.map(p => p[f] || []) };
    if (CACHE) fs.writeFileSync(CACHE, JSON.stringify({ units: us.map(u => u.name), files }));
    return pickFor(files[rel].load, files[rel].per);
  } finally { override = null; post('Profiler.stopPreciseCoverage'); ses.disconnect(); }
}

if (argv.includes('--count')) { console.log(`mutants ${mutants.length}`); process.exit(0); }
if (only === null && COVER && !opt('--collect', null)) {
  unitsFor = coverage();
  console.log(`${path.relative(ROOT, TARGET)} mutants ${mutants.length} (--cover: ${units().length} units)`);
} else if (only === null && !argv.includes('--no-base')) {
  const base = run(original);
  if (base !== 'alive') { console.log('UNMUTATED SOURCE FAILS: ' + base); process.exit(1); }
  console.log(`${path.relative(ROOT, TARGET)} mutants ${mutants.length}`);
}
const UNIT_ARG = opt('--units', null);
const childPick = UNIT_ARG === null ? null : new Set(UNIT_ARG.split(',').filter(Boolean).map(Number));
const ids = opt('--ids', null);
const pick = only !== null ? [Number(only)]
  : ids ? fs.readFileSync(ids, 'utf8').split(/\s+/).filter(Boolean).map(Number)
  : mutants.map((_, i) => i).filter(i => i >= FROM && i <= TO);
// --emit <cmdfile> --deadline <unix seconds>: write one line per mutant
// for heavy-par.sh (each a fresh node process with the units its position
// needs; killed after 180 s by perl's alarm: "timeout"; lines started
// after the deadline do nothing). --collect <cmdfile>: read
// <cmdfile>.out/<n>.log back into the usual "#i line: text => result" log.
const EMIT = opt('--emit', null), COLLECT = opt('--collect', null);
if (EMIT || COLLECT) {
  const cmdfile = EMIT || COLLECT;
  const ids = [];
  if (EMIT) {
    const dl = Number(opt('--deadline', 0));
    const lines2 = [];
    for (const i of pick) {                       // W1-E3: --ids too
      const ua = unitsFor ? unitsFor(mutants[i].pos) : null;
      ids.push(i);
      if (ua && !ua.length) { lines2.push(`echo 'RESULT alive (no check executes it)'`); continue; }
      lines2.push(`cd ${process.cwd()} && [ $(date +%s) -lt ${dl} ] && perl -e 'alarm 180; exec @ARGV' ${process.execPath} --max-old-space-size=1300 ${__filename}`
        + ` --file ${TARGET} --only ${i} --child${NO_TRACES ? ' --no-traces' : ''}${ua ? ' --units ' + ua.join(',') : ''} || echo SKIP-OR-FAIL $?`);
    }
    fs.writeFileSync(cmdfile, lines2.join('\n') + '\n');
    fs.writeFileSync(cmdfile + '.ids', ids.join(' '));
    console.log(`emitted ${lines2.length} lines to ${cmdfile}`);
    process.exit(0);
  }
  const idl = fs.readFileSync(cmdfile + '.ids', 'utf8').split(' ').map(Number);
  const tally = {};
  idl.forEach((i, n) => {
    const lf = `${cmdfile}.out/${n + 1}.log`;
    if (!fs.existsSync(lf)) return;
    const t = fs.readFileSync(lf, 'utf8');
    const m = /RESULT (.*)/.exec(t);
    let res;
    if (m) res = m[1];
    else if (/SKIP-OR-FAIL 1\b/.test(t) && !t.trim().includes('\n')) return;          // after the deadline: not run
    else if (/SKIP-OR-FAIL 142/.test(t)) res = 'timeout';
    else res = 'error ' + t.split('\n').filter(Boolean).slice(-2).join(' | ').slice(0, 120);
    const kind = res.split(' ')[0];
    tally[kind] = (tally[kind] || 0) + 1;
    console.log(`#${i} ${mutants[i].show} => ${res}`);
  });
  console.log('summary ' + JSON.stringify(tally));
  process.exit(0);
}
const tally = {};
const { spawnSync } = require('node:child_process');
// --budget S: start no new mutant after S seconds (keeps one heavy-queue
// turn short); the log says where it stopped
const BUDGET = Number(opt('--budget', 0)) * 1000, T0 = Date.now();
for (const i of pick) {
  if (BUDGET && only === null && Date.now() - T0 > BUDGET) { console.log(`stopped before #${i} (budget)`); break; }
  const mu = mutants[i];
  let res;
  if (only !== null) {
    const src = lines.slice(); src[mu.li] = mu.text;
    res = run(src.join('\n'), childPick);
    if (argv.includes('--child')) { process.stdout.write('RESULT ' + res + '\n'); process.exit(0); }
  } else if (unitsFor && !unitsFor(mu.pos).length) {
    res = 'alive (no check executes it)';
  } else {
    const ua = unitsFor ? ['--units', unitsFor(mu.pos).join(',')] : [];
    const r = spawnSync(process.execPath, ['--max-old-space-size=2500', __filename, '--file', TARGET, '--only', String(i), '--child', ...(NO_TRACES ? ['--no-traces'] : []), ...ua],
      { encoding: 'utf8', timeout: 180000 });
    const m = /RESULT (.*)/.exec(r.stdout || '');
    res = m ? m[1] : r.error && r.error.code === 'ETIMEDOUT' ? 'timeout' : 'error ' + String(r.stderr || '').split('\n').filter(Boolean).pop();
  }
  const kind = res.split(' ')[0];
  tally[kind] = (tally[kind] || 0) + 1;
  console.log(`#${i} ${mu.show} => ${res}`);
}
console.log('summary ' + JSON.stringify(tally));
