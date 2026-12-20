// W2-SZN1: the season-change callees of the rule group's slot-4 handler
// 007a8f30 (src/game/game-day-szn.js; docs/game-day.md, W2-SZN1) against
// the original:
//  - small getters against hand-made records;
//  - the two season-change steps of save 222's day 231 (w2steps/222-d231,
//    W2-REC2): group 0 (record 447) gives 0 differences, and so does
//    group 1 (record 449) once W2-SZN2 ported 007a8490 (low byte of eax;
//    its high bytes come from 007a8f30's tail, which writes al only);
//  - faults planted on paths the day takes are reported.
// Heavy (a replay of the day-231 records; about 1 GB): run it alone
// through heavy.sh. Skipped without the save-derived records (copy/, not
// in git).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const W2S = require(path.join(ROOT, 'tools', 'game-oracle', 'w2s_steps.js'));
const SZN = require('../game/game-day-szn.js');
const DIR = path.join(W2S.STEPS_DIR, '222-d231');
const skip = !fs.existsSync(path.join(DIR, 'index.json')) && 'no ' + DIR;

// the season-change steps (pre records) and where each must end
const WANT = { 447: 'ok', 449: 'ok' };

const u32 = v => v >>> 0;

test('game-day-szn.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(SZN.PORTS).filter(a => !SZN.SPEC[a]), []);
});

// a flat memory for the small functions
function flat(words) {
  const b = new Uint8Array(0x400);
  const m = {
    u8: a => b[a], i8: a => (b[a] << 24) >> 24,
    u16: a => b[a] | (b[a + 1] << 8),
    u32: a => (b[a] | (b[a + 1] << 8) | (b[a + 2] << 16) | (b[a + 3] << 24)) >>> 0,
    w32: (a, v) => { for (let k = 0; k < 4; k++) b[a + k] = (v >>> (8 * k)) & 0xff; },
    w16: (a, v) => { b[a] = v & 0xff; b[a + 1] = (v >>> 8) & 0xff; },
    w8: (a, v) => { b[a] = v & 0xff; },
  };
  for (const [a, v] of Object.entries(words)) m.w32(+a, v);
  return { m, sp: 0x300 };
}

test('007fd470: the 12-byte row k while 0 <= k < the short count, else 0', () => {
  const P = SZN.PORTS;
  const R = flat({ 0x14: 0x100, 0x18: 3 });
  assert.strictEqual(P[0x007fd470](R, 0x10, 0), 0x100);
  assert.strictEqual(P[0x007fd470](R, 0x10, 2), 0x118);
  assert.strictEqual(P[0x007fd470](R, 0x10, 3), 0);
  assert.strictEqual(P[0x007fd470](R, 0x10, 0xffff), 0);        // -1 as a short
  assert.strictEqual(P[0x007fd470](R, 0x10, 0x10001), 0x10c);   // only the low short counts
});

test('0075a8f0 (keep order) / 007a5aa0: the list closes up; al = 1 with +5, +6 cleared', () => {
  const P = SZN.PORTS;
  // list at 0x10: items at 0x100, count byte 4
  const R = flat({ 0x14: 0x100, 0x18: 4, 0x100: 0xa, 0x104: 0xb, 0x108: 0xc, 0x10c: 0xd });
  R.sp = 0x300;
  assert.strictEqual(P[0x0075a8f0](R, 0x10, 1, 0, 1), 3);
  assert.deepStrictEqual([R.m.u32(0x100), R.m.u32(0x104), R.m.u32(0x108), R.m.u8(0x18)], [0xa, 0xc, 0xd, 3]);
  assert.strictEqual(P[0x0075a8f0](R, 0x10, 2, 0, 1), 2);       // the last: nothing moves
  assert.strictEqual(R.m.u8(0x18), 2);
  R.m.w32(0x205, 0xffffffff);
  R.regs = { eax: 0x12345600 };
  assert.strictEqual(P[0x007a5aa0](R, 0x200), 0x12345601);
  assert.deepStrictEqual([R.m.u8(0x205), R.m.u8(0x206), R.m.u8(0x207)], [0, 0, 0xff]);
});

function seasonSteps(plant) {
  const res = W2S.runSave('222-d231', { only: new Set(['007a8f30']), plant });
  const by = {};
  for (const r of res.rows) by[r.n] = r;
  return by;
}
const tag = r => (r ? (r.status === 'stopped' ? 'stopped ' + r.at : r.status) : 'missing');

test('save 222 day 231: both season-change groups give 0 differences', { skip }, () => {
  const by = seasonSteps();
  const got = {};
  for (const n of Object.keys(WANT)) got[n] = tag(by[n]);
  assert.deepStrictEqual(got, WANT, JSON.stringify(Object.values(by).map(r => [r.n, r.status, r.diffs, r.at, r.first])));
});

// reverse checks on paths the day takes (group 0's step; group 1's stops
// before its end, so it compares nothing): 007b6830's al flipped (the
// start day's rule loop takes the other way: memory); 007fd470's row one
// row on (the group's rule k is another rule: memory or a stop). (007caf70's
// result one dword off is not seen on this day: 007ce020 keeps it only for
// a call no club of the day reaches.)
test('save 222 day 231: planted faults are reported', { skip }, () => {
  const plants = [
    ['007b6830 al flipped', 447, 0x007b6830, v => u32(v ^ 1)],
    ['007fd470 row + 12', 447, 0x007fd470, v => (v ? u32(v + 12) : v)],
  ];
  for (const [name, n, addr, hit] of plants) {
    const by = seasonSteps(R => {
      const f = R.ports.get(addr);
      R.ports.set(addr, (R2, ecx, ...a) => hit(u32(f(R2, ecx, ...a))));
    });
    assert.notStrictEqual(tag(by[n]), WANT[n], `${name}: not reported (${JSON.stringify(by[n])})`);
  }
});
