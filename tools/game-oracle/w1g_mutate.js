// W1-G / W1-K: whole-file mutation of the leg-G and leg-K ports
// (src/game/game-db-names.js, game-events-cfg.js), each kill with what
// caught it. A copy of W1-F's mutation tool (same options, --cover /
// --emit / --collect included) with a --leg switch:
//   1. the whole load step(s) from their snapshots
//      (copy/game-oracle/steps/222; game-cmp rules) - "step:<call>";
//   2. the targeted cases (copy/game-oracle/w1<leg>/cases/*.cases) -
//      "cases:<key>#<case>";
//   3. the sampled call traces (copy/game-oracle/w1<leg>/*.trace), smallest
//      first, with the read check - "<trace>#<function>".
//
//   node tools/game-oracle/w1g_mutate.js --leg g|k [--file <src/game/x.js>] [--from N --to M] [--ids f] [--only N] [--count] [--cover]
//
// Run it in a frozen copy of the tree (CLAUDE.md); each mutant is compiled
// in its own node process. Printed per mutant: "killed <what>", "alive",
// "timeout" or "error <message>".
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const LEG = opt('--leg', 'g');
const LEGS = {
  g: { file: 'src/game/game-db-names.js', dir: 'copy/game-oracle/w1g', steps: ['00749e8e', '00749ea8', '00749ec2'],
    register: () => { const L = require(path.join(ROOT, 'src/game/game-db-link.js')); const N = require(path.join(ROOT, 'src/game/game-db-names.js')); return R => L.register(R, N.PORTS); },
    spec: 'src/test/game-dbg-spec.js', check: 'src/test/game-dbg-check.js' },
  k: { file: 'src/game/game-events-cfg.js', dir: 'copy/game-oracle/w1k', steps: ['0043c3b1'],
    register: () => { const K = require(path.join(ROOT, 'src/test/game-dbk-link.js')); return R => K.register(R); },
    spec: 'src/test/game-dbk-spec.js', check: 'src/test/game-dbk-check.js' },
};
const CFG = LEGS[LEG];
const TARGET = path.resolve(ROOT, opt('--file', CFG.file));
const only = opt('--only', null);
const FROM = Number(opt('--from', 0)), TO = Number(opt('--to', 1e9));
const W1E = path.join(ROOT, CFG.dir);
const STEPS = path.join(ROOT, 'copy/game-oracle/steps/222');
const NO_TRACES = argv.includes('--no-traces');

const original = fs.readFileSync(TARGET, 'utf8');
const lines = original.split('\n');
let override = null;
const comp = Module.prototype._compile;
Module.prototype._compile = function (content, filename) {
  return comp.call(this, override !== null && filename === TARGET ? override : content, filename);
};

const STEP_CALLS = CFG.steps;

// The checks as units, in this order: the whole steps, the case files,
// the traces (smallest first). Each unit: () => null | what caught it.
let UNITS = null;
function units() {
  if (UNITS) return UNITS;
  const T = require(path.join(ROOT, 'src/test/game-trace.js'));
  const GS = require(path.join(ROOT, 'src/game/game-state.js'));
  const { compare } = require(path.join(ROOT, 'src/game/game-cmp.js'));
  const { spec } = require(path.join(ROOT, CFG.spec));
  const { checkCases } = require(path.join(ROOT, CFG.check));
  const register = CFG.register();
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
      const eax = R.call(callee, meta.ecx, a[0], a[1], a[2], a[3]);
      const after = GS.replaySteps(STEPS, post);
      const got = GS.stateOf(R.m, R.env, after);
      const r = compare(after, got);
      const okEax = (eax & 0xff) === (after.meta.eax & 0xff);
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
let unitsFor = null;
function coverage() {
  const inspector = require('node:inspector');
  const ses = new inspector.Session();
  ses.connect();
  const post = (m, p) => { let out, err, done = false; ses.post(m, p || {}, (e, r) => { err = e; out = r; done = true; });
    if (!done) throw new Error('inspector call not synchronous: ' + m); if (err) throw err; return out; };
  post('Profiler.enable');
  post('Profiler.startPreciseCoverage', { callCount: true, detailed: true });
  const url = require('node:url').pathToFileURL(TARGET).href;
  const take = () => {
    const r = post('Profiler.takePreciseCoverage').result.find(x => x.url === url);
    const rs = [];
    if (r) for (const fn of r.functions) for (const g of fn.ranges) rs.push(g);
    return rs;
  };
  // innermost range holding the position: its count
  const countAt = (rs, pos) => {
    let best = null;
    for (const g of rs) if (g.startOffset <= pos && pos < g.endOffset && (!best || g.endOffset - g.startOffset <= best.endOffset - best.startOffset)) best = g;
    return best ? best.count : 0;
  };
  override = original;
  let us, base = null;
  const per = [];
  try {
    us = units();
    require(TARGET);                                   // loaded with everything the units need
    const load = take();
    for (const u of us) { take(); const k = u.run(); if (k && !base) base = k; per.push(take()); }
    override = null;
    if (base) { console.log('UNMUTATED SOURCE FAILS: ' + base); process.exit(1); }
    return pos => countAt(load, pos) > 0 ? us.map((_, i) => i) : us.map((_, i) => i).filter(i => countAt(per[i], pos) > 0);
  } finally { override = null; post('Profiler.stopPreciseCoverage'); ses.disconnect(); }
}

if (argv.includes('--list')) { mutants.forEach((m, i) => console.log(`#${i} ${m.show}`)); process.exit(0); }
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
    for (const i of mutants.map((_, k) => k).filter(k => k >= FROM && k <= TO)) {
      const ua = unitsFor ? unitsFor(mutants[i].pos) : null;
      ids.push(i);
      if (ua && !ua.length) { lines2.push(`echo 'RESULT alive (no check executes it)'`); continue; }
      lines2.push(`cd ${process.cwd()} && [ $(date +%s) -lt ${dl} ] && perl -e 'alarm 180; exec @ARGV' ${process.execPath} --max-old-space-size=1300 ${__filename}`
        + ` --leg ${LEG} --file ${TARGET} --only ${i} --child${NO_TRACES ? ' --no-traces' : ''}${ua ? ' --units ' + ua.join(',') : ''} || echo SKIP-OR-FAIL $?`);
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
    const r = spawnSync(process.execPath, ['--max-old-space-size=2500', __filename, '--leg', LEG, '--file', TARGET, '--only', String(i), '--child', ...(NO_TRACES ? ['--no-traces'] : []), ...ua],
      { encoding: 'utf8', timeout: 180000 });
    const m = /RESULT (.*)/.exec(r.stdout || '');
    res = m ? m[1] : r.error && r.error.code === 'ETIMEDOUT' ? 'timeout' : 'error ' + String(r.stderr || '').split('\n').filter(Boolean).pop();
  }
  const kind = res.split(' ')[0];
  tally[kind] = (tally[kind] || 0) + 1;
  console.log(`#${i} ${mu.show} => ${res}`);
}
console.log('summary ' + JSON.stringify(tally));
