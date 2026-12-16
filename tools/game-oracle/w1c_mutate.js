// W1-C: whole-file mutation of a text module against the recorded calls of
// the real start-up and load (src/game/game-text-fixtures.js replay), each
// kill with the call that caught it.
//
//   node tools/game-oracle/w1c_mutate.js --frozen FILE --target src/game/game-text.js [--lines a-b] [--from N --to M] [--count]
//   node tools/game-oracle/w1c_mutate.js --frozen FILE --target T --only N      (one mutant, in this process)
//   node tools/game-oracle/w1c_mutate.js --frozen FILE --target T --base        (the unmutated copy: must pass)
//   node tools/game-oracle/w1c_mutate.js --frozen FILE --target T --ids FILE    (the listed mutants)
//
// FILE is a frozen copy of the target (cp it once before the run): the
// mutants come from it, and every load of the target compiles the mutated
// copy instead (the working file is never read or changed). Each mutant
// runs in its own node process, so nothing carries over between mutants;
// a hang is "timeout" (unresolved until re-run alone).
// Cases first (copy/game-oracle/w1c/222-cases and 222-cases-b, w1c_cases.py), then the
// real run (222). Printed per mutant: "killed <set>:<func>#<ordinal>", "alive (<calls>)",
// "timeout" or "error <message>".
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ROOT = path.resolve(__dirname, '../..');

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const only = opt('--only', null);
const FROZEN = path.resolve(opt('--frozen', ''));
const TARGET = path.resolve(ROOT, opt('--target', 'src/game/game-text.js'));
const [L0, L1] = (opt('--lines', '1-100000')).split('-').map(Number);
const FROM = Number(opt('--from', 0)), TO = Number(opt('--to', 1e9));
if (!fs.existsSync(FROZEN) || FROZEN === TARGET) { console.error('--frozen FILE (a copy of the target) is required'); process.exit(2); }

const original = fs.readFileSync(FROZEN, 'utf8');
const lines = original.split('\n');
let override = original;
const comp = Module.prototype._compile;
Module.prototype._compile = function (content, filename) {
  return comp.call(this, filename === TARGET ? override : content, filename);
};

// Checks that need no recorded call (run first): the address tables agree
// with the leg-C claims, the module loads as a browser script, and rawRead
// without a frame uses its own scratch frame.
const EXTRA = ['0047bd50', '00979f40', '009c5fc0', '009c64c0', '009c54b0'];
const THUNKS = ['00a401be', '00a401c4', '00a401ca'];
function structural() {
  const GT = require(path.join(ROOT, 'src/game/game-text.js'));
  const claims = fs.readFileSync(path.join(ROOT, 'tools/game-oracle/w1cd-claims.tsv'), 'utf8').split('\n')
    .filter(l => l && !l.startsWith('#')).map(l => l.split('\t')).filter(c => c[3] === 'C').map(c => c[0]);
  const want = new Set([...claims.filter(a => !THUNKS.includes(a)), ...EXTRA]);
  const have = new Set(Object.keys(GT.PORTS).map(k => Number(k).toString(16).padStart(8, '0')));
  for (const a of want) if (!have.has(a)) return `killed structural: PORTS lacks ${a}`;
  for (const a of have) if (!want.has(a)) return `killed structural: PORTS has stray ${a}`;
  for (const k of Object.keys(GT.RET)) if (!(k in GT.PORTS)) return `killed structural: RET key ${Number(k).toString(16)} not a port`;
  const vm = require('node:vm');
  const ctx = { console };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  try {
    for (const f of ['core/crt.js', 'core/string-pool.js', 'core/string-alloc.js', 'core/outer-strings.js', 'game/game-text.js']) {
      const file = path.join(ROOT, 'src', f);
      vm.runInContext(file === TARGET ? override : fs.readFileSync(file, 'utf8'), ctx, { filename: f });
    }
  } catch (e) { return 'killed structural: browser load throws ' + String(e && e.message).slice(0, 60); }
  if (!ctx.CMGameText || ctx.CMStringAlloc.stringSetup !== ctx.CMGameText.setup) return 'killed structural: browser globals';
  const { GameMem } = require(path.join(ROOT, 'src/game/game-mem.js'));
  const m = new GameMem({ heapBytes: 1 << 20 });
  let at = null;
  try {
    const r = GT.rawRead(m, 0, 0, { [GT.READ_I32]: (mm, st, p) => { at = p; mm.w32(p, 7); return 0; } });
    if (r !== 0 || at === null || m.u32(at) !== 7) return 'killed structural: rawRead scratch frame';
  } catch (e) { return 'killed structural: rawRead scratch frame throws'; }
  return null;
}

function check() {
  const s = structural();
  if (s) return s;
  const F = require(path.join(ROOT, 'src/game/game-text-fixtures.js'));
  let calls = 0;
  for (const save of ['222-cases', '222-cases-b', '222']) {
    const r = F.replay(save, { stopOnFail: true });
    calls += r.calls;
    if (r.failed.length) {
      const x = r.failed[0];
      return `killed ${save}:${x.func}#${x.ord} ${x.problems[0].slice(0, 60)}`;
    }
  }
  return `alive (${calls})`;
}
function run(src) {
  override = src;
  try { return check(); } catch (e) { return 'killed (throws while loading) ' + String(e && e.message || e).slice(0, 80); }
}

const OPS = [
  [/ < /g, ' <= '], [/ <= /g, ' < '], [/ > /g, ' >= '], [/ >= /g, ' > '],
  [/ === /g, ' !== '], [/ !== /g, ' === '], [/ && /g, ' || '], [/ \|\| /g, ' && '],
  [/ \+ /g, ' - '], [/ - /g, ' + '], [/ \* /g, ' / '], [/ \/ /g, ' * '], [/ % /g, ' * '],
  [/ & /g, ' | '], [/ \| /g, ' & '], [/ << /g, ' >> '], [/ >> /g, ' << '],
  [/\b(0x[0-9a-f]+|\d+)\b/g, n => String(Number(n) + 1)],
  [/\b(0x[0-9a-f]+|\d+)\b/g, n => String(Number(n) - 1)],
  [/!/g, ''], [/\+\+/g, '--'], [/\bcontinue;/g, ';'], [/\bbreak;/g, ';'],
  [/\btrue\b/g, 'false'], [/\bfalse\b/g, 'true'],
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

if (argv.includes('--show')) { for (const i of opt('--show', '').split(',').map(Number)) console.log(`#${i} ${mutants[i].li + 1}: ${mutants[i].text.trim()}`); process.exit(0); }
if (argv.includes('--count')) { console.log(`mutants ${mutants.length}`); process.exit(0); }
if (argv.includes('--base')) { console.log('unmutated: ' + run(original)); process.exit(0); }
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
    const r = spawnSync(process.execPath, ['--max-old-space-size=3000', __filename, '--frozen', FROZEN, '--target', TARGET,
      '--only', String(i), '--child', '--lines', `${L0}-${L1}`],
    { encoding: 'utf8', timeout: 900000, maxBuffer: 1 << 24 });
    const m = /RESULT (.*)/.exec(r.stdout || '');
    res = m ? m[1] : r.error && r.error.code === 'ETIMEDOUT' ? 'timeout' : 'error ' + String(r.stderr || '').split('\n').filter(Boolean).pop();
  }
  const kind = res.split(' ')[0];
  tally[kind] = (tally[kind] || 0) + 1;
  console.log(`#${i} ${mu.show} => ${res}`);
}
console.log('summary ' + JSON.stringify(tally));
