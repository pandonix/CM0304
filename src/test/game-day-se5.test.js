// W2C-S5: the first season of a new game from day 66 to day 178 of 2004
// (docs/game-w2c.md section 27) against the original:
//  - whole passes of the main loop, each the first to run some new branch, run
//    by the original and by the port from the same state: 0 differences. The
//    days are checked by check_days.sh; these passes keep the functions so;
//  - faults planted in the code those passes run are reported.
// Heavy: run it alone through heavy.sh. Skipped without the recordings
// (copy/game-oracle/w2c/season/s5, or the folder CM_S5_STEPS names; not in
// git).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src');
const DIRS = [process.env.CM_S5_STEPS, path.join(ROOT, 'copy', 'game-oracle', 'w2c', 'season', 's5')].filter(Boolean);
const CHAIN = require(path.join(ROOT, 'tools', 'game-oracle', 'w2b_chain.js'));
const W1S = require(path.join(ROOT, 'tools', 'game-oracle', 'w1s_steps.js'));

// ---- whole passes ---------------------------------------------------------------

const PASSES = ['p19952', 'p20746', 'p24778', 'p25782', 'p25960', 'p26244', 'p26676', 'p26716', 'p26804', 'p26836', 'p27008', 'p27204', 'p27360', 'p27400', 'p27872'].map(p => ['new-' + p, 1]);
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
  [at('p27204'), 'game-day-s07.js', "m.w8(u32(L + 0xa), m.u8(u32(row + 4)));", "m.w8(u32(L + 0xa), m.u8(u32(row + 4)) ^ 1);"],
  [at('p27204'), 'game-day-s07.js', "m.w32(u32(L + 4), c.X(st, 0x10));", "m.w32(u32(L + 4), 0);"],
  [at('p27204'), 'game-day-s07.js', "if (m.u32(u32(c.A(0x007e16e0, row) + 0x20)) === 0) {", "if (m.u32(u32(c.A(0x007e16e0, row) + 0x20)) !== 0) {"],
  [at('p27204'), 'game-day-s10.js', "m.w16(u32(own + o + 8), year);", "m.w16(u32(own + o + 8), 0);"],
  [at('p27204'), 'game-rules-files.js', "['ebx', 'ebp', 'esi', 'edi'].forEach((k, n) => save(R, E - 0x28 - 4 * n, k));", ""],
  [at('p20746'), 'game-day-mdx.js', "if (i32(v) > m.i32(u32(S + 0x1c))) { w(0x24, g); w(0x1c, v); }", "if (i32(v) >= m.i32(u32(S + 0x1c))) { w(0x24, g); w(0x1c, v); }"],
  [at('p20746'), 'game-day-clb.js', "&& m.u8(u32(E - 0xf)) === 0) { h('543d');", "&& m.u8(u32(E - 0xf)) !== 0) { h('543d');"],
  [at('p26836'), 'game-day-mdx.js', "if (m.u8(KIND) === 0) { const k = place(0, 2);", "if (m.u8(KIND) !== 0) { const k = place(0, 2);"],
  [at('p25782'), 'game-day-tre.js', "if (its === 0) { h('51ea');", "if (its !== 0) { h('51ea');"],
  [at('p19952'), 'game-day-se3.js', "} while (i16(i) < m.i16(u32(club + 0x64)));", "} while (i16(i) <= m.i16(u32(club + 0x64)));"],
  [at('p27360'), 'game-db-managers.js', "m.w32(u32(E - 0xc), m.u32(TEB)); m.w32(TEB, u32(E - 0xc));", ""],
  [at('p27400'), 'game-matchday-b6.js', "if (ra) m.w32(u32(S - 8), ra);", ""],
  [at('p27872'), 'game-matchday-b6.js', "B.saveReg(R, u32(E - 0x14), 'edi');\n    const ra", "\n    const ra"],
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
