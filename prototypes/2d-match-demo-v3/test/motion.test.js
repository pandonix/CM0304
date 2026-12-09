const { test } = require('node:test');
const assert = require('node:assert/strict');
const motion = require('../src/motion.js');
const { createMatch } = require('../src/engine.js');
const teams = require('../src/teams.js');

test('pitch axes, shortest turn and foot offset agree with the four cardinal retail rows', () => {
  for (const [dx, dy, degrees] of [[1, 0, 0], [0, 1, 90], [-1, 0, 180], [0, -1, 270]]) {
    assert.equal(motion.bearing(dx * 10, dy * 10), degrees);
    assert.equal(Math.round(motion.foot(degrees, 0) * motion.UNITS) || 0, 15 * dx);
    assert.equal(Math.round(motion.foot(degrees, 1) * motion.UNITS) || 0, 15 * dy);
  }
  assert.equal(motion.turn(350, 10), 0);
  assert.equal(motion.turn(10, 350), 0);
});

test('opposite spin mirrors the native lateral samples and preserves the launch and landing', () => {
  const kick = bend => motion.flight(0, 0, 18, 0, 0.8, bend, 0, 0, 2);
  const left = kick(10), right = kick(-10), straight = kick(0);
  assert.equal(left.ticks, 16);
  assert.deepEqual(Array.from(straight.y), Array(17).fill(0));
  assert.deepEqual([left.x[8], left.y[8], left.z[8]], [98, 9, 24]);
  assert.deepEqual([right.x[8], right.y[8], right.z[8]], [98, -9, 24]);
  for (const path of [left, right, straight]) {
    assert.deepEqual([path.x[0], path.y[0], path.z[0]], [0, 0, 0]);
    assert.deepEqual([path.x[16], path.y[16], path.z[16]], [197, 0, 0]);
  }
});

test('native goal mouth, uprights and crossbar use separate integer bands', () => {
  for (const sign of [-1, 1]) {
    const classify = (offset, height) => motion.goalLine(34 + sign * offset / motion.UNITS, height / motion.UNITS, 34);
    assert.equal(classify(39, 26), 'goal');
    assert.equal(classify(40, 26), 'post');
    assert.equal(classify(41, 26), 'post');
    assert.equal(classify(42, 26), 'miss');
    assert.equal(classify(39, 27), 'bar');
    assert.equal(classify(39, 28), 'miss');
  }
});

test('rewinding reproduces ball samples, player tracks, and decisions and permits a tactical change', () => {
  const m = createMatch(teams.arsenal, teams.chelsea, { seed: 20031122, weather: 'sunny' });
  m.runUntil(500);
  const before = m.frames.slice(2500).map(f => Array.from(f));
  const events = structuredClone(m.events);
  m.rewindTo(245.3); m.runUntil(500);
  assert.deepEqual(m.frames.slice(2500).map(f => Array.from(f)), before);
  assert.deepEqual(m.events, events);
  assert.equal(m.frames.length, 500 * m.hz + 1);
  m.rewindTo(245.3);
  const ids = m.ridsAt(m.frames.length - 1).slice();
  m.setTactics(0, { formation: '4-3-3' });
  assert.deepEqual(m.ridsAt(m.frames.length), ids);
  m.runUntil(500);
  assert.notDeepEqual(m.frames.at(-1), Float32Array.from(before.at(-1)));
});

test('retail ball sprite uses five odd diameters and offsets its shadow on both screen axes', () => {
  const cases = [
    // Native height, logical diameter, logical shadow offset per axis.
    [0, 5, 0], [12, 5, 9], [24, 5, 18], [25, 7, 18], [49, 7, 36],
    [50, 9, 37], [75, 11, 56], [100, 13, 75], [125, 13, 93],
  ];
  for (const [z, diameter, offset] of cases) {
    for (const zoom of [1, 2]) {
      const g = motion.ballSprite(Math.fround(z / motion.UNITS), 5 * zoom, zoom);
      assert.deepEqual(g, {radius: zoom * diameter / 2, shadowOffset: zoom * offset});
    }
  }
  assert.equal(motion.ballSprite(24.99 / motion.UNITS, 5, 1).radius, 2.5);
});
