// Bench row, physios and doctors beside the pitch, and the pitch's own
// random generator (src/render/renderer.js sidelinePeople, pitch.js
// grainRandom / grassSeedOfDate). Rules and addresses are in those files.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../render/pitch.js');
const R = require('../render/renderer.js');
const CR = require('../core/random.js');

test('sideline: substitutes at x -50, 20 apart from the halfway line, on their own half', () => {
  const s = R.sidelinePeople({ length: 1100, width: 750 }, 0, [[{ slot: 11 }, { slot: 12 }], [{ slot: 11 }, { slot: 15 }]]);
  const subs = s.filter(q => q.kind === 'sub');
  assert.deepStrictEqual(subs.map(q => [q.side, q.x, q.y]), [[0, -50, 530], [0, -50, 510], [1, -50, 570], [1, -50, 650]]);
  // the other side in the low-y half swaps them
  const t = R.sidelinePeople({ length: 1100 }, 1, [[{ slot: 11 }], []]).filter(q => q.kind === 'sub');
  assert.deepStrictEqual([t[0].x, t[0].y], [-50, 570]);
  assert.deepStrictEqual(s.filter(q => q.kind === 'physio').map(q => [q.x, q.y]), [[-20, 550], [-20, 550]]);
  assert.deepStrictEqual(s.filter(q => q.kind === 'doctor').map(q => [q.x, q.y]), [[-40, 1060], [-40, 1100]]);
  assert.ok(s.every(q => q.heading === 90));
});

test('sideline in the draw plan: under the players, keeper sub in keeper colours, letters from options', () => {
  const L = P.layout(911, 534);
  const players = Array.from({ length: 22 }, (_, i) => ({ x: 100 + 20 * (i % 11), y: i < 11 ? 300 : 800, heading: 0 }));
  const teams = R.DEFAULT_TEAMS.map((t, side) => Object.assign({}, t, { subs: [{ slot: 11, num: 30 + side, keeper: true }, { slot: 12, num: 40 + side }] }));
  const items = R.plan(L, { players, ball: { x: 375, y: 550, z: 0 } }, { teams, sideline: { upSide: 0 }, letters: { physio: '医' } });
  const subs = items.filter(it => it.index >= 100);
  assert.strictEqual(subs.length, 4);
  const homeKeeperSub = subs.find(it => it.text === 30);
  assert.strictEqual(homeKeeperSub.kit.fill, R.DEFAULT_TEAMS[0].gk.fill >>> 0);
  assert.strictEqual(subs.find(it => it.text === 40).kit.fill, R.DEFAULT_TEAMS[0].kit.fill >>> 0);
  const at = i => items.findIndex(it => it.index === i);
  assert.ok(at(100 + 11) < at(10) && at(100 + 11) > at(11), 'home subs between the away and the home players');
  assert.ok(at(100 + 50 + 11) < at(21), 'away subs under the away players');
  assert.deepStrictEqual(items.filter(it => it.text === '医').length, 2);
  assert.strictEqual(items.filter(it => it.text === '+').length, 2);
  // screen: slot 11 of the low-y side sits left of the halfway line
  const half = P.toScreen(L, -50, 550).x;
  assert.ok(homeKeeperSub.x < half && subs.find(it => it.text === 31).x > half);
  assert.strictEqual(R.plan(L, { players, ball: { x: 1, y: 1, z: 0 } }, { teams }).filter(it => it.index >= 100).length, 0);
});

test('grass generator: the exe MT19937 variant, the same sequence as the engine port', () => {
  const buf = new DataView(new ArrayBuffer(0x1000));
  const m = { u32: a => buf.getUint32(a, true), w32: (a, v) => buf.setUint32(a, v >>> 0, true) };
  for (const seed of [0, 7]) {
    CR.mtSeed(m, 0x10, seed);
    const g = P.grainRandom(seed);
    for (let k = 0; k < 1500; k++) {
      const n = [32, 255, 0, 150, 10][k % 5];
      assert.strictEqual(g(n), CR.get(m, 0x10, n));
    }
  }
  assert.strictEqual(P.grassSeedOfDate(2003, 302, 0), (((2003 << 9 | 302) << 8) >>> 0) % 10);
  assert.ok(P.grassSeedOfDate(2003, 1, -1) >= 0 && P.grassSeedOfDate(2003, 1, -1) < 10);
});

test('turf wear strength (009d5120): factors, capacity term and the 1..5 clamp', () => {
  const P = require('../render/pitch.js');
  assert.strictEqual(P.wearAmount(0, 0, {}), 2);                         // (0 + 200) / 100, capacity default 25000 -> x1
  assert.strictEqual(P.wearAmount(149, 0, {}), 3.49 * 1.0);
  assert.strictEqual(P.wearAmount(0, 0, { covered: true }), 1);          // halved
  assert.strictEqual(P.wearAmount(0, 0, { capacity: 50000 }), 1.5);      // x0.75
  assert.ok(Math.abs(P.wearAmount(0, 0, { temperature: 30 }) - 2.4) < 1e-12);
  assert.ok(Math.abs(P.wearAmount(0, 0x02, {}) - 3) < 1e-12);           // bits 0x26: x1.5
  assert.strictEqual(P.wearAmount(149, 0x0a, { temperature: 0, capacity: 0 }), 5);   // clamped
  assert.strictEqual(P.wearAmount(0, 0, { covered: true, capacity: 60000 }), 1);     // floor 1
});

test('ends change at half time: frame upSide passes through fromEngine and moves the bench', () => {
  const R = require('../render/renderer.js');
  const f = R.fromEngine({ ball: [0, 0, 0], players: [], clock: 0, upSide: 1 });
  assert.strictEqual(f.upSide, 1);
  const subs = [[{ slot: 11 }], [{ slot: 11 }]];
  const a = R.sidelinePeople({ length: 1100 }, 0, subs).filter(p => p.kind === 'sub');
  const b = R.sidelinePeople({ length: 1100 }, 1, subs).filter(p => p.kind === 'sub');
  assert.deepStrictEqual(a.map(p => p.y), [530, 570]);
  assert.deepStrictEqual(b.map(p => p.y), [570, 530]);
});
