// W2C-S3: the first season of a new game from day 257 on (src/game/
// game-day-se3.js and the branches it added to older files; docs/game-w2c.md
// section 24) against the original:
//  - whole passes of the main loop, each from a state of a scout walk
//    (w2c_forward.js --scout), run by the original and by the port from the
//    same state: 0 differences. The state is not that of the original's own
//    day, so this confirms the functions, not the days;
//  - faults planted in the code those passes run are reported.
// Heavy: run it alone through heavy.sh. Skipped without the recordings
// (copy/game-oracle/w2c/season/s3, or the folder CM_S3_STEPS names; not in
// git).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src');
const DIRS = [process.env.CM_S3_STEPS, path.join(ROOT, 'copy', 'game-oracle', 'w2c', 'season', 's3')].filter(Boolean);
const CHAIN = require(path.join(ROOT, 'tools', 'game-oracle', 'w2b_chain.js'));
const W1S = require(path.join(ROOT, 'tools', 'game-oracle', 'w1s_steps.js'));
const SE3 = require('../game/game-day-se3.js');

test('game-day-se3.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(SE3.PORTS).filter(a => !SE3.SPEC[a]), []);
});

// ---- whole passes ---------------------------------------------------------------

// what each runs of the new code is in section 24
const PASSES = ['p11624', 'p12306', 'p12312', 'p12844', 'p13208', 'p13524', 'p13960', 'p14724', 'p14744', 'p14784', 'p14792', 'p14800', 'p15222'].map(p => ['new-' + p, 1]);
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
  [at('p14724'), 'game-day-se3.js', "{ h('4126'); v -= 0xa; }", "{ h('4126'); v -= 0xb; }"],
  [at('p14724'), 'game-day-se3.js', 'm.w8(u32(con + 0x30), Math.max(-0x64, Math.min(0x64, v)));', ''],
  [at('p14744'), 'game-day-se3.js', "if (f(0.8) * v2 <= v0) { h('355b'); mine(); break; }", "if (f(0.8) * v2 <= v0) { h('355b'); break; }"],
  [at('p14784'), 'game-day-se3.js', 'm.w32(u32(t + 0x44), man);', 'm.w32(u32(t + 0x48), man);'],
  [at('p14792'), 'game-day-se3.js', 'm.w32(u32(p + 0xcc), 0);', ''],
  [at('p13524'), 'game-day-se3.js', 'if (x !== a && x !== b) return x;', 'if (x === a) return x;'],
  [at('p14792'), 'game-day-mdx.js', "{ h('596a'); c.X(t, 0x10, i, 1, 1); }", "{ h('596a'); }"],
  [at('p14792'), 'game-day-tre.js', "{ h('992a'); less(0x00607e70, 0xb8, 5); }", "{ h('992a'); less(0x00607e70, 0xb8, 6); }"],
  [at('p12306'), 'game-day-tre.js', "{ h('8c3a'); return 1; }", "{ h('8c3a'); return 2; }"],
  [at('p12306'), 'game-day-clb.js', "{ h('b0cc'); return lo(r.eax, 4); }", "{ h('b0cc'); return lo(r.eax, 3); }"],
  [at('p14784'), 'game-day-se3.js', 'm.w8(u32(man + 0x41), 0);', 'm.w8(u32(man + 0x41), 1);'],
  [at('p13960'), 'game-day-se3.js', '[[0x11, kinds], [0x12, places]', '[[0x11, kinds], [0x12, places + 1]'],
  [at('p13960'), 'game-day-se3.js', 'k.size(4, 2, 0); k.from(0, 0, 3); k.from(1, 1, 2);\n    k.slots([0, 1, 0], [2, ...NO2]);',
    'k.size(4, 2, 0); k.from(0, 0, 3); k.from(1, 1, 3);\n    k.slots([0, 1, 0], [2, ...NO2]);'],
  [at('p13960'), 'game-day-se3.js', 'c.A(0x007bafe0, t, L.a, 0x10);', ''],
  [at('p13960'), 'game-day-se3.js', '+ 0x48)) - R.m.i16(u32(R.m.u32(a) + 0x48))));', '+ 0x48)) + R.m.i16(u32(R.m.u32(a) + 0x48))));'],
  [at('p12312'), 'game-day-se3.js', 'k.legs(3, 2); k.done();', 'k.legs(2, 3); k.done();'],
  [at('p12312'), 'game-day-s07.js', 'm.w32(u32(p + 4 * k), v);\n    m.w8(u32(t + 8), n + 1);', 'm.w32(u32(p + 4 * k), v + 1);\n    m.w8(u32(t + 8), n + 1);'],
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
