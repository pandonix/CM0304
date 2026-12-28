// W2C-S2: the first season of a new game, on from day 238 (the module
// src/game/game-day-se2.js and the branches it added to older files;
// docs/game-w2c.md section 23) against the original:
//  - passes of the main loop in which new code first ran, each recorded by
//    the original from our own state before it (copy/game-oracle/w2c/season,
//    new-pN): 0 differences (position histories' padding counted apart);
//  - faults planted in the code those passes run are reported.
// Heavy (a day's state is loaded for each pass): run it alone through heavy.sh.
// Skipped without the save-derived records (copy/, not in git).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src');
const DIR = path.join(ROOT, 'copy', 'game-oracle', 'w2c', 'season');
const CHAIN = require(path.join(ROOT, 'tools', 'game-oracle', 'w2b_chain.js'));
const W1S = require(path.join(ROOT, 'tools', 'game-oracle', 'w1s_steps.js'));
const SE2 = require('../game/game-day-se2.js');

test('game-day-se2.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(SE2.PORTS).filter(a => !SE2.SPEC[a]), []);
});

// ---- whole passes ---------------------------------------------------------------

// the recordings, one pass each: what it runs of the new code is in section 23
const PASSES = [
  2994, 2996, 3444, 3576, 3602, 3748, 3864, 4548, 5308, 5560, 6060,
];
const has = d => fs.existsSync(path.join(DIR, d, 'index.json'));
const skip = !has('new-p2994') && 'no ' + path.join(DIR, 'new-p2994');
const run = p => CHAIN.run('new-p' + p, { stepsDir: DIR, src: SRC, first: 1, passes: 1 }).rows[0];
const say = r => `${r.pass}: ${r.status} ${r.error || r.diffs || ''} ${(r.first || []).slice(0, 2).join(' | ')}`;

for (const p of PASSES) {
  test(`pass ${p}: 0 differences`, { skip: skip || (!has('new-p' + p) && 'no new-p' + p) }, () => {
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
const PLANTS = [
  [2994, 'game-day-se2.js', "case 0: h('7f4e'); add(7); break;", "case 0: h('7f4e'); add(8); break;"],
  [2994, 'game-day-d22.js', 'const raw = c.A(NEW, null, 0x28);\n      m.w32(u32(E + 0x1c), raw);', 'const raw = c.A(NEW, null, 0x38);\n      m.w32(u32(E + 0x1c), raw);'],
  [2994, 'game-day-se2.js', 'm.w16(u32(t + 8), n() + 1);', 'm.w16(u32(t + 8), n());'],
  [2996, 'game-day-s09.js', 'if (s !== g) { F.b(0x42, s + 1); continue; }', 'if (s === g) { F.b(0x42, s + 1); continue; }'],
  [2996, 'game-day-s09.js', 'return R.port(0x0081a090)(R, t, out, tries);', 'return;'],
  [3602, 'game-day-s10.js', "if (set) { h('b00bb'); put(0); }", "if (set) { h('b00bb'); }"],
  [3748, 'game-day-sm1.js', "h('60de6a'); gives(); gone = true; break; }", "h('60de6a'); gone = true; break; }"],
  [3748, 'game-day-sm1.js', 'if (i32(draw(k)) > lim - a) {', 'if (i32(draw(k)) < lim - a) {'],
  [3864, 'game-day-se2.js', 'return c.A(0x004fd6d0, t, item, at, flag);', 'return c.A(0x004fd6d0, t, item, at, 0);'],
  [3864, 'game-day-se2.js', '    c.A(0x007f84f0, x);\n    c.A(DELETE, null, x);\n', '    c.A(0x007f84f0, x);\n'],
  [5308, 'game-new-n10.js', 'g(0x00812140, k, NONE, k);', 'g(0x00812140, k, NONE, 0);'],
  [5308, 'game-new-n10.js', 'short !== 0 ? 0x1f : 0x2d', 'short !== 0 ? 0x2d : 0x1f'],
  [5308, 'game-day-se2.js', "'B1 C6 B0 C0", "'C6 B1 B0 C0"],
  [5560, 'game-day-se2.js', 'if ((keep & 0xff) === 0 && k !== last) {', 'if ((keep & 0xff) !== 0 && k !== last) {'],
  [5560, 'game-day-se2.js', 'm.w32(u32(t + 0x28 + 4 * k), m.u32(V4));', 'm.w32(u32(t + 0x28), m.u32(V4));'],
  [6060, 'game-day-sm1.js', 'm.w16(at0(0xac), m.u16(x(0xc)));', 'm.w16(at0(0xac), m.u16(x(0xe)));'],
];
for (const [k, [p, file, from, to]] of PLANTS.entries()) {
  test(`planted fault ${k + 1} (${file}, pass ${p}) is reported`, { skip: skip || (!has('new-p' + p) && 'no new-p' + p) }, () => {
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

// ---- a whole day in one chain ----------------------------------------------------

// Day 253 of 2003, its 16 passes run on from our own state: the last one
// copies an unset stack slot to the heap that a match two passes before has
// written (009640e0's saved ebp, game-day-ma.js kickoffFrame). A pass run by
// itself starts with the original's stack and cannot show it.
const D253 = 'new-d253';
const noDay = !has(D253) && 'no ' + D253;
const day = () => CHAIN.run(D253, { stepsDir: DIR, src: SRC }).rows;
test('day 253, 16 passes in one chain: 0 differences', { skip: noDay }, () => {
  const rows = day();
  assert.strictEqual(rows.length, 16);
  assert.deepStrictEqual(rows.filter(r => r.status !== 'ok' && r.status !== 'ok-pad').map(say), []);
});
test('day 253: a kick-off frame left out is reported', { skip: noDay }, () => {
  const MA = 0x008e01d0, own = require('../game/game-day-ma.js').PORTS[MA], real = W1S.legSetups;
  const f = planted('game-day-ma.js', 'kickoffFrame(R, R.sp, u32(mt)); return eax;', 'return eax;')[MA];
  let put = 0;
  W1S.legSetups = src => {
    const l = real(src);
    return Object.assign({}, l, { regAll: R => { l.regAll(R); if (R.ports.get(MA) === own) { R.ports.set(MA, f); put++; } } });
  };
  let rows;
  try { rows = limited(day); } finally { W1S.legSetups = real; }
  assert.ok(put > 0);
  assert.deepStrictEqual(rows.filter(r => r.status === 'diff').map(r => r.pass), [16]);
});
