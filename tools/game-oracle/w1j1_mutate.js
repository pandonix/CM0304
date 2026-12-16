// W1-J1: whole-file mutation of the J1 ports (src/game/game-rules-*.js),
// each kill with the trace call that caught it.
//
//   node tools/game-oracle/w1j1_mutate.js --file <src/game/game-rules-x.js>
//        [--from N --to M] [--ids f] [--only N] [--count] [--own]
//
// Run it in a frozen copy of the tree (CLAUDE.md): the source is read
// once and each mutant runs in its own node process (no cascade between
// mutants; a hang is "timeout", unresolved until re-run in a fresh
// process). Case: the step trace copy/game-oracle/w1j1/step2.trace, every
// call of every port (src/game/game-rules-replay.js, all calls), stopping
// at the first call that differs. --own: only the target file's own
// ports are checked (callees from other files still run as ports).
// Printed per mutant: "killed step#<rec>:<fn>", "alive", "timeout" or
// "error <message>".
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const OPS = [
  [/ < /g, ' <= '], [/ <= /g, ' < '], [/ > /g, ' >= '], [/ >= /g, ' > '],
  [/ === /g, ' !== '], [/ !== /g, ' === '], [/ && /g, ' || '], [/ \|\| /g, ' && '],
  [/ \+ /g, ' - '], [/ - /g, ' + '], [/ \* /g, ' / '], [/ \/ /g, ' * '],
  [/ & /g, ' | '], [/ \| /g, ' & '], [/ << /g, ' >> '], [/ >> /g, ' << '], [/ >>> /g, ' >> '],
  [/\b(0x[0-9a-f]+|\d+)\b/g, n => String(Number(n) + 1)],
  [/\b(0x[0-9a-f]+|\d+)\b/g, n => String(Number(n) - 1)],
  [/!/g, ''], [/\+\+/g, '--'], [/\bbreak;/g, ';'], [/\bcontinue;/g, ';'],
  [/\breturn 0;/g, 'return 1;'], [/\breturn 1;/g, 'return 0;'],
];
function mutantsOf(lines) {
const mutants = [];
for (let li = 0; li < lines.length; li++) {
  const full = lines[li];
  if (/^\s*(\/\/|$)/.test(full) || /require\(|module\.exports|root\.CM|'use strict'/.test(full)) continue;
  // the def() header names the address and the call shape: its mutants
  // change what is checked, not the port
  if (/^\s*def\(0x/.test(full)) continue;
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
return mutants;
}

module.exports = { mutantsOf, OPS };
if (require.main === module) main();

function main() {
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const TARGET = path.resolve(ROOT, opt('--file', 'src/game/game-rules-base.js'));
const only = opt('--only', null);
const FROM = Number(opt('--from', 0)), TO = Number(opt('--to', 1e9));
const STEP = path.join(ROOT, 'copy/game-oracle/w1j1/step2.trace');
const MODS = ['game-rules-base', 'game-rules-settings', 'game-rules-transfer', 'game-rules-nations'];

const original = fs.readFileSync(TARGET, 'utf8');
const lines = original.split('\n');
let override = null;
const comp = Module.prototype._compile;
Module.prototype._compile = function (content, filename) {
  return comp.call(this, override !== null && filename === TARGET ? override : content, filename);
};

function check() {
  const RP = require(path.join(ROOT, 'src/game/game-rules-replay.js'));
  const ports = Object.assign({}, ...MODS.map(f => require(path.join(ROOT, 'src/game', f + '.js')).SPEC));
  for (const a of Object.keys(ports)) if (ports[a].pending) delete ports[a];
for (const a of Object.keys(ports)) if (ports[a].pending) delete ports[a];
  const own = argv.includes('--own') ? new Set(Object.keys(require(TARGET).SPEC).map(Number)) : null;
  const tr = RP.load(STEP);
  const res = RP.check(tr, ports, { stop: true, only: own });
  for (const [a, r] of Object.entries(res)) {
    if (r.ok !== r.checked) return `step#${r.bad[0].rec}:${(+a).toString(16)}`;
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

const mutants = mutantsOf(lines);
if (argv.includes('--count')) { console.log(`mutants ${mutants.length}`); process.exit(0); }
if (only === null) {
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
    const pass = argv.includes('--own') ? ['--own'] : [];
    const r = spawnSync(process.execPath, ['--max-old-space-size=2500', __filename, '--file', TARGET, '--only', String(i), '--child', ...pass],
      { encoding: 'utf8', timeout: 300000 });
    const m = /RESULT (.*)/.exec(r.stdout || '');
    res = m ? m[1] : r.error && r.error.code === 'ETIMEDOUT' ? 'timeout' : 'error ' + String(r.stderr || '').split('\n').filter(Boolean).pop();
  }
  const kind = res.split(' ')[0];
  tally[kind] = (tally[kind] || 0) + 1;
  console.log(`#${i} ${mu.show} => ${res}`);
}
console.log('summary ' + JSON.stringify(tally));
}
