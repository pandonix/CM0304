// W2-MD1: the MATCH_DAY steps of the save-222 day (src/game/game-day-md1.js,
// docs/game-day.md 3) against the original: every step of 0061bbc0 (slot
// 3), 0061bf10 and 0061c970 (the set-up, with 00609ae0 finished in
// game-matchday-b4a.js) and the L2 steps under them, run with every port
// registered (tools/game-oracle/w2s_steps.js). No step may give a
// difference or an error; a step may stop at a function not ported yet
// (0061a7e0's match and below: MD2 / MA; 0061acc0; 0074de80 under
// 00616700; 007a65e0 under 00609ae0's contract dates), and the steps that
// give 0 today must keep giving 0. A fault planted
// in one port on a path the day takes must be reported.
// Heavy (two replays of the day, about 35 s, 1 GB): run it alone through
// heavy.sh. Skipped without the save-derived snapshots (copy/, not in git).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const W2S = require(path.join(ROOT, 'tools', 'game-oracle', 'w2s_steps.js'));
const MD1 = require('../game/game-day-md1.js');
const DIR = path.join(W2S.STEPS_DIR, '222');
const skip = !fs.existsSync(path.join(DIR, 'index.json')) && 'no ' + DIR;

// the steps of this relay: its roots and the L2 steps under 0061bbc0
const ONLY = new Set(['0061bbc0', '0061bf10', '0061c970', '009b08c0', '0043b9d0', '00616700', '0061acc0']);

test('game-day-md1.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(MD1.PORTS).filter(a => !MD1.SPEC[a]), []);
});

test('save 222: the MATCH_DAY steps give 0 or stop at an unported function', { skip }, () => {
  const res = W2S.runSave('222', { only: ONLY });
  const rows = res.rows;
  const bad = rows.filter(r => !(r.status === 'ok' || r.status === 'stopped'));
  assert.deepStrictEqual(bad.map(r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`), []);
  const n = (callee, st) => rows.filter(r => r.callee === callee && (!st || r.status === st)).length;
  assert.strictEqual(n('0061bbc0'), 44);
  assert.ok(n('0061bbc0', 'ok') >= 38, 'fewer than 38 0061bbc0 steps give 0');
  assert.strictEqual(n('0061bf10', 'ok'), 64);
  assert.ok(n('0061c970', 'ok') >= 62, 'fewer than 62 0061c970 steps give 0');
  assert.strictEqual(n('009b08c0', 'ok'), 1);
  assert.strictEqual(n('0043b9d0', 'ok'), 2);
});

// reverse check: 00435780 (GAME's "matches running" byte, read by every
// 0061bbc0 pass) answers the other way
test('save 222: a planted fault is reported', { skip }, () => {
  const res = W2S.runSave('222', { only: new Set(['0061bbc0']), plant: R => {
    R.ports.set(0x00435780, (R2, t) => (R2.m.u8((t + 0xe0) >>> 0) === 0 ? 1 : 0));
  } });
  assert.ok(res.rows.some(r => r.status === 'diff'), 'the planted fault was not reported');
});
