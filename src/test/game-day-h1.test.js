// W2-H1: slot-4 broadcast handlers after DATABASE (src/game/game-day-h1.js;
// docs/game-day.md, W2-H1) against the original, run with every port
// registered (tools/game-oracle/w2s_steps.js):
//  - the L1 steps of 005e06f0, 0061cbe0 (70 of 70, after W2-MD3) and 006529d0 give 0;
//    the other handler steps stop in a subsystem, never at a port here;
//  - the 7 broadcasting GAME steps get past every handler's (2, 0) and
//    stop in the rules (007d1f00); the other GAME steps stay at 0;
//  - faults planted in 005e06f0 and 0061cbe0 on the path the day takes
//    are reported.
// Heavy (two replays of save 222's day, about a minute, 1.4 GB): run it
// alone through heavy.sh. Skipped without the save-derived snapshots
// (copy/, not in git).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const W2S = require(path.join(ROOT, 'tools', 'game-oracle', 'w2s_steps.js'));
const H1 = require('../game/game-day-h1.js');
const DIR = path.join(W2S.STEPS_DIR, '222');
const skip = !fs.existsSync(path.join(DIR, 'index.json')) && 'no ' + DIR;

const H1ADDR = new Set(Object.keys(H1.PORTS).map(a => (+a).toString(16).padStart(8, '0')));
const GAME_BCAST = [13, 165, 423, 735, 1387, 1425, 2209];

test('game-day-h1.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(H1.PORTS).filter(a => !H1.SPEC[a]), []);
});

// every slot-4 handler step and the GAME steps: no diff and no error; the
// steps this relay brought to 0 stay at 0 (ZERO); the others stop at a
// subsystem function or at a body this file leaves (never at one of its
// ports); the 7 broadcasting GAME steps get past every handler's (2, 0)
// and 005e06f0's (0, msg) and stop at the rules (007d1f00) or later
const HANDLERS = ['005e06f0', '007afe50', '006074a0', '0064b460', '005df060', '006a3450', '0061cbe0', '006dc310',
  '005e5a80', '00615b30', '0062c690', '006aae20', '00648940', '0066d130', '005ed300', '006117c0', '00676fe0',
  '006bf0d0', '005d7a60', '005ea8d0', '005d3090', '006558e0', '006529d0', '005dfcb0', '006a4c70'];
const ZERO = { '005e06f0': 1, '0061cbe0': 70, '006529d0': 1 };
test('save 222: the handler steps give 0 or stop in the subsystems', { skip }, () => {
  const res = W2S.runSave('222', { only: new Set(HANDLERS.concat(['0043f9d0'])), level: 1 });
  const rows = res.rows;
  const line = r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`;
  const bad = rows.filter(r => !(r.status === 'ok' || (r.status === 'stopped' && !H1ADDR.has(r.at))));
  assert.deepStrictEqual(bad.map(line), []);
  for (const [callee, n] of Object.entries(ZERO)) {
    assert.strictEqual(rows.filter(r => r.callee === callee && r.status === 'ok').length, n, callee);
  }
  const game = rows.filter(r => r.callee === '0043f9d0');
  assert.strictEqual(game.length, 64);
  assert.deepStrictEqual(game.filter(r => r.status !== 'ok').map(r => r.n), GAME_BCAST);
  assert.ok(game.filter(r => r.status !== 'ok').every(r => r.at !== '005e06f0' && !HANDLERS.includes(r.at)));
});

// reverse check on the paths the day takes: 005e06f0's first call keeps
// the registry value of key 00d0d30d (00d51588) and 0061cbe0's the one of
// key 00d0d309 (00d51908); one higher leaves .data different on every step
test('save 222: faults planted in 005e06f0 and 0061cbe0 are reported', { skip }, () => {
  const res = W2S.runSave('222', { only: new Set(['005e06f0', '0061cbe0']), plant: R => {
    for (const [a, v] of [[0x005e06f0, 0x00d51588], [0x0061cbe0, 0x00d51908]]) {
      const f = R.ports.get(a);
      R.ports.set(a, (R2, s, x, msg) => {
        const r = f(R2, s, x, msg);
        R2.m.w32(v, (R2.m.u32(v) + 1) >>> 0);
        return r;
      });
    }
  } });
  const ran = res.rows.filter(r => r.status !== 'stopped');
  assert.strictEqual(ran.length, 71);
  assert.ok(ran.every(r => r.status === 'diff'), ran.filter(r => r.status !== 'diff').map(r => r.n).join(' '));
});
