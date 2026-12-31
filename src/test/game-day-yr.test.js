// W2C, the season change: day 179 of 2004 to the end of that year
// (docs/game-w2c.md section 28) against the original:
//  - whole passes of the main loop, each the first to run some new branch or
//    one that differed once, run by the original and by the port from the same
//    state: 0 differences. The days are checked by check_days.sh; these passes
//    keep the functions so;
//  - faults planted in the code those passes run are reported.
// Heavy: run it alone through heavy.sh. Skipped without the recordings
// (copy/game-oracle/w2c/season/yr, or the folder CM_YR_STEPS names; not in
// git).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src');
const DIRS = [process.env.CM_YR_STEPS, path.join(ROOT, 'copy', 'game-oracle', 'w2c', 'season', 'yr')].filter(Boolean);
const CHAIN = require(path.join(ROOT, 'tools', 'game-oracle', 'w2b_chain.js'));
const W1S = require(path.join(ROOT, 'tools', 'game-oracle', 'w1s_steps.js'));

// ---- whole passes ---------------------------------------------------------------

const PASSES = [27888, 28740, 28808, 28860, 29736, 30016, 30024, 30032, 30054, 30132, 31068, 31076, 31252, 32020, 32124, 32352,
  34488, 34888, 37198, 40072, 40208, 42592, 44005].map(p => ['new-p' + p, 1])
  // the last pass of day 364 of 2003: a list read past its end finds what opening a file left on the stack
  .concat([['new-s364', 16]]);
const dir = d => DIRS.find(x => fs.existsSync(path.join(x, d, 'index.json')));
const has = d => !!dir(d);
const run = ([d, n]) => CHAIN.run(d, { stepsDir: dir(d), src: SRC, first: n, passes: n }).rows[0];
const say = r => `${r.pass}: ${r.status} ${r.error || r.diffs || ''} ${(r.first || []).slice(0, 2).join(' | ')}`;

for (const p of PASSES) {
  test(`pass ${p[1]} of ${p[0]}: 0 differences`, { skip: !has(p[0]) && 'no ' + p[0] }, () => {
    const r = run(p);
    assert.ok(r.status === 'ok' || r.status === 'ok-pad', say(r));
  });
}

// ---- planted faults -------------------------------------------------------------

// a planted fault can make a loop endless: a limit for each planted run
function limited(f, ms = 240000) {
  globalThis.__planted = f;
  try { return require('vm').runInThisContext('__planted()', { timeout: ms }); }
  catch (e) { if (e.code !== 'ERR_SCRIPT_EXECUTION_TIMEOUT') throw e; return { status: 'NO END: confirm in a new process' }; }
}
// a module of src/game with one place of its text changed: its ports
function planted(file, from, to) {
  const f = path.join(SRC, 'game', file), src = fs.readFileSync(f, 'utf8');
  assert.strictEqual(src.split(from).length, 2, `${file}: "${from}" is not there once`);
  const m = new Module(f, module);
  m.filename = f;
  m.paths = module.paths;
  m._compile(src.replace(from, () => to), f);
  return m.exports.PORTS;
}
// [pass, file, text, what it is changed to]
const at = p => ['new-' + p, 1];
const PLANTS = [
  [at('p27888'), 'game-day-yr2.js', "m.w32(e, r.ebp);", "m.w32(e, 0);"],
  [at('p27888'), 'game-day-yr2.js', "m.w8(u32(e + 0xc), kind === 1 ? 1 : 0);", "m.w8(u32(e + 0xc), 1);"],
  [at('p27888'), 'game-day-yr2.js', "=== land) c.A(0x00426450, o);", "!== land) c.A(0x00426450, o);"],
  [at('p27888'), 'game-day-yr2.js', "step(0x00420e55, 0x1e46 - i16(v0), 0x00adb330)", "step(0x00420e55, i16(v0) - 0x1e46, 0x00adb330)"],
  [at('p27888'), 'game-day-yr2.js', "m.w16(t, r.edi);", ""],
  [at('p34888'), 'game-day-mor.js', "v(0x170) >= 0xf && v(0x17c) <= 5 ? 4 : 3;", "v(0x170) >= 0xf && v(0x17c) > 5 ? 4 : 3;"],
  [at('p40208'), 'game-day-se3.js', "if (last() !== 0) {", "if (last() === 0) {"],
  [at('p40208'), 'game-day-se3.js', "if (d.sides) m.w8(u32(s + 0x29), 5);", ""],
  [at('p40208'), 'game-day-se3.js', "k.size(4, 2, 4); k.legs(2, 1);", "k.size(4, 2, 4); k.legs(1, 2);"],
  [at('p42592'), 'game-day-clb.js', "else if (k === 2) c.A(0x00613c60, t, club(), 1, 0, 1);", "else if (k === 2) ;"],
  [at('p44005'), 'game-day-mov.js', "const v = Math.min(m.i8(u32(a + 2)) + i8(n), 0x64);", "const v = Math.min(m.i8(u32(a + 2)) - i8(n), 0x64);"],
  [['new-s364', 16], 'game-files.js', "[n, w, u32(p + 1), 0x00989131, L, w]", "[n, w, 0, 0x00989131, L, w]"],
  [['new-s364', 16], 'game-files.js', "[n, w, u32(p + 1), 0x00989131, L, w]", "[n, 0, u32(p + 1), 0x00989131, L, w]"],
];
for (const [k, [p, file, from, to]] of PLANTS.entries()) {
  test(`planted fault ${k + 1} (${file}, pass ${p[1]}) is reported`, { skip: !has(p[0]) && 'no ' + p[0] }, () => {
    const real = W1S.legSetups, ports = planted(file, from, to), own = require('../game/' + file).PORTS;
    let put = 0;
    // in place of the module's own functions, where those are the ones in use
    W1S.legSetups = src => {
      const l = real(src);
      return Object.assign({}, l, { regAll: R => {
        l.regAll(R);
        for (const [a, f] of Object.entries(ports)) {
          const was = R.ports.get(Number(a));
          if (was === undefined || was === own[a]) { R.ports.set(Number(a), f); put++; }
        }
      } });
    };
    let r;
    try { r = limited(() => run(p)); } finally { W1S.legSetups = real; }
    assert.ok(put > 0);
    assert.ok(['diff', 'stopped', 'error'].includes(r.status), `${from} -> ${to}: ${say(r)}`);
  });
}
