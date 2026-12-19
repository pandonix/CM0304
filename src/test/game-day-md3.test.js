// W2-MD3: the match-day set-up steps 0061c970 of the save-222 day
// (src/game/game-day-md3.js, docs/game-day.md W2-MD3) against the original,
// run with every port registered (tools/game-oracle/w2s_steps.js): all 64
// give 0, including n=67 and n=199, which run 00609ae0's second part
// (game-matchday-b4a.js, W2-MD1) for players with contract dates and reach
// 007a65e0 / 007af180, the filtered 007d6480, 007b8640 and CLUB::add_person.
// A fault planted on the path of 00609ae0's second part must be reported.
// Heavy (two replays of the day, about 30 s, 1.3 GB): run it alone through
// heavy.sh. Skipped without the save-derived snapshots (copy/, not in git).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const W2S = require(path.join(ROOT, 'tools', 'game-oracle', 'w2s_steps.js'));
const MD3 = require('../game/game-day-md3.js');
const DIR = path.join(W2S.STEPS_DIR, '222');
const skip = !fs.existsSync(path.join(DIR, 'index.json')) && 'no ' + DIR;
const ONLY = new Set(['0061c970']);

test('game-day-md3.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(MD3.PORTS).filter(a => !MD3.SPEC[a]), []);
});

test('save 222: every 0061c970 step gives 0', { skip }, () => {
  const res = W2S.runSave('222', { only: ONLY });
  const bad = res.rows.filter(r => r.status !== 'ok');
  assert.deepStrictEqual(bad.map(r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`), []);
  assert.strictEqual(res.rows.length, 64);
  assert.ok(res.rows.some(r => r.n === 67) && res.rows.some(r => r.n === 199));
});

// reverse check: 00785300 (which 00609ae0's second part, game-matchday-b4a.js
// rest(), calls at 0060a9b3 with the rest days) gets one day more; the
// steps that run that part (n=67 and n=199) must report it
test('save 222: a fault in 00609ae0\'s second part is reported', { skip }, () => {
  const res = W2S.runSave('222', { only: ONLY, plant: R => {
    const f = R.ports.get(0x00785300);
    R.ports.set(0x00785300, (R2, t, d, ...a) => f(R2, t, (d + 1) >>> 0, ...a));
  } });
  const d = res.rows.filter(r => r.status === 'diff').map(r => r.n);
  assert.ok(d.includes(67) && d.includes(199), 'not reported: ' + JSON.stringify(d));
  assert.deepStrictEqual(res.rows.filter(r => r.status !== 'ok' && r.status !== 'diff'), []);
});
