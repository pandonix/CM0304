// W2-MD2: the steps of the save-222 day inside play_fixture 0061a7e0
// (src/game/game-day-md2.js; docs/game-day.md, W2-MD2) against the original,
// run with every port registered (tools/game-oracle/w2s_steps.js): the L2
// steps that are not match-engine calls give 0 differences, or stop at a
// match-engine function (relay W2-MA); 0061a7e0 itself stops at the first
// function nobody ported yet (listed in STOP_OK). A fault planted in one
// port on a path the day takes must be reported.
// Heavy (one replay of the day, about 30 s, 1.3 GB): run it alone through
// heavy.sh. Skipped without the save-derived snapshots (copy/, not in git).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const W2S = require(path.join(ROOT, 'tools', 'game-oracle', 'w2s_steps.js'));
const MD2 = require('../game/game-day-md2.js');
const DIR = path.join(W2S.STEPS_DIR, '222');
const skip = !fs.existsSync(path.join(DIR, 'index.json')) && 'no ' + DIR;

// the steps of this relay: 0061a7e0 and its L2 callees that are not the
// match engine's
const ONLY = new Set(['0061a7e0', '00616ca0', '006172a0', '006a7f40', '0061a120', '008c4450']);
// where a step may stop: the match engine (W2-MA) and the remaining stops
// listed in docs/game-day.md, W2-MD2
const STOP_OK = new Set(['008ddb30', '008e9170', '007b31a0',
  '006ba760', '00492510', '00618f10', '0096f380', '0076de70', '0072edd0']);  // coordinator: reached once W2-FX (007b31a0), W2-MD1 (00979650 kind != 0xff) and W2-MA (008ddb30) landed
// 006a7f40 reaches the kind != 0xff branch of 00979650 (W2-MD1's port,
// game-day-md1.js), which throws: allowed until that branch is ported
const ERR_OK = /00979650: a kind other than 0xff/;
// the steps that must give 0
const ZERO = { '00616ca0': 1, '006172a0': 1, '008c4450': 4 };

test('game-day-md2.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(MD2.PORTS).filter(a => !MD2.SPEC[a]), []);
});

test('save 222: the play_fixture steps give 0 or stop at the match engine', { skip }, () => {
  const res = W2S.runSave('222', { only: ONLY });
  const rows = res.rows;
  const bad = rows.filter(r => !(r.status === 'ok' || (r.status === 'stopped' && STOP_OK.has(r.at)) ||
    (r.status === 'error' && r.callee === '006a7f40' && ERR_OK.test(r.error))));
  assert.deepStrictEqual(bad.map(r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`), []);
  for (const [callee, n] of Object.entries(ZERO)) {
    assert.strictEqual(rows.filter(r => r.callee === callee && r.status === 'ok').length, n, callee);
  }
});

// reverse check: 008c3990 (one player line of the stats record, run 46
// times by every 008c4450 step) leaves one byte out
test('save 222: a planted fault is reported', { skip }, () => {
  const res = W2S.runSave('222', { only: new Set(['008c4450']), plant: R => {
    const f = R.ports.get(0x008c3990);
    R.ports.set(0x008c3990, (R2, t, s) => {
      const r = f(R2, t, s);
      R2.m.w8((t + 0x3c) >>> 0, R2.m.u8((t + 0x3c) >>> 0) ^ 1);
      return r;
    });
  } });
  assert.ok(res.rows.length > 0 && res.rows.every(r => r.status === 'diff'), 'the planted fault was not reported');
});
