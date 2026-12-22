// W2-HNP: HUMAN_NON_PLAYER_MANAGER's slot-4 handler 006074a0 with its
// time-message body (src/game/game-day-hnp.js; docs/game-day.md, W2-HNP)
// against the original, run with every port registered
// (tools/game-oracle/w2s_steps.js):
//  - 006074a0 has no L1 step on save 222's day (its 80 calls change
//    nothing); the 7 broadcasting GAME steps run its body and get past it
//    (to a later handler's body, never at a port here) without --splice;
//  - with the other handlers spliced in, the 7 steps give 0 with this
//    port running, and faults planted on its midnight path are reported.
// Skipped without the save-derived snapshots (copy/, not in git).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const W2S = require(path.join(ROOT, 'tools', 'game-oracle', 'w2s_steps.js'));
const HNP = require('../game/game-day-hnp.js');
const DIR = path.join(W2S.STEPS_DIR, '222');
const skip = !fs.existsSync(path.join(DIR, 'index.json')) && 'no ' + DIR;

const HADDR = new Set(Object.keys(HNP.PORTS).map(a => (+a).toString(16).padStart(8, '0')));
const line = r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`;
const BCAST = [13, 165, 423, 735, 1387, 1425, 2209];

test('game-day-hnp.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(HNP.PORTS).filter(a => !HNP.SPEC[a]), []);
});

test('save 222: the broadcasting GAME steps get past 006074a0', { skip }, () => {
  const res = W2S.runSave('222', { only: new Set(['006074a0', '0043f9d0']) });
  const rows = res.rows;
  assert.deepStrictEqual(rows.filter(r => r.callee === '006074a0').map(line), []);
  const bad = rows.filter(r => !(r.status === 'ok' || (r.status === 'stopped' && !HADDR.has(r.at) && r.at !== '006074b6')));
  assert.deepStrictEqual(bad.map(line), []);
  const game = rows.filter(r => r.callee === '0043f9d0');
  assert.strictEqual(game.length, 64);
  const stopped = game.filter(r => r.status !== 'ok');
  assert.deepStrictEqual(stopped.map(r => r.n).filter(n => !BCAST.includes(n)), []);  // W2-TRN: some give 0
  // all past it, at later handlers (W2-NEWS: CONTRACT's body, or an item's
  // vf 0x48 inside NEWS)
  assert.ok(stopped.every(r => r.at === '005ddfb0' || r.at === '0069de10' || r.at === '00680150' || r.at === '0069f919' || r.at === '00690ec0' || r.at === '006dc327' || ['00680150', '006d7270', '005e5ae1', '0069ca50', '00693610', '0069f919', '0064ff5f', '0063feac', '0088f710', '006d6aea', '00758cc0'].includes(r.at)), stopped.map(line).join('\n'));
});

// The body against the original on the broadcasting GAME steps: with
// every other handler spliced from its own record (--splice-all; a call
// without a record is a no-op, as the original's changed nothing) and
// 006074a0 run as ported (put back over the splice wrapper), each step
// gives 0. Its 80 calls change nothing in the original, so any write of
// the port shows up in the next spliced handler's pre state or the step's
// end. The midnight body (period word 0) runs in the step of record 735.
const MIDNIGHT = 735;
const spliced = put => W2S.runSave('222', { only: new Set(['0043f9d0']), splice: true, spliceAll: true,
  plant: R => R.ports.set(0x006074a0, put) }).rows.filter(r => BCAST.includes(r.n));
const mine = HNP.PORTS[0x006074a0];

test('save 222: the broadcasting GAME steps give 0 with 006074a0 run and the other handlers spliced', { skip }, () => {
  const rows = spliced(mine);
  assert.deepStrictEqual(rows.filter(r => r.status !== 'ok').map(line), []);
  assert.deepStrictEqual(rows.map(r => r.n), BCAST);
});

// reverse check on the midnight path the day takes:
//  - the weekday test (00976090) taken as day 7 and the value it passes
//    (00435990) off by one: 00606c20 then writes every staff member's
//    +0x13c. (Day 7 alone is not reported: every +0x13c already holds that
//    value on save 222.)
//  - one more random number (00982790) after the midnight body: the
//    generator's state differs from the original's.
test('save 222: faults planted in 006074a0 are reported', { skip }, () => {
  const week = spliced((R2, s, ...x) => {
    const d = R2.ports.get(0x00976090), g = R2.ports.get(0x00435990);
    R2.ports.set(0x00976090, () => 7);
    R2.ports.set(0x00435990, (R3, o) => (g(R3, o) + 1) >>> 0);
    try { return mine(R2, s, ...x); } finally { R2.ports.set(0x00976090, d); R2.ports.set(0x00435990, g); }
  });
  const rng = spliced((R2, s, a, msg) => {
    const r = mine(R2, s, a, msg);
    if ((a >>> 0) === 0 && R2.m.u16((R2.sp + 4) >>> 0) === 0) R2.call(0x00982790, 0x00eee510, 3);
    return r;
  });
  for (const [name, rows] of [['week', week], ['rng', rng]]) {
    assert.deepStrictEqual(rows.filter(r => r.status !== 'ok').map(r => r.n), [MIDNIGHT], name + '\n' + rows.map(line).join('\n'));
    assert.strictEqual(rows.find(r => r.n === MIDNIGHT).status, 'diff', name);
  }
});
