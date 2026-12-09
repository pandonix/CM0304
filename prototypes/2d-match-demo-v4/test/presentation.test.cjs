const { test } = require('node:test');
const assert = require('node:assert/strict');
const { at, highlights, celebrate } = require('../presentation');
const { list, create } = require('../tactical-scenes');
const { arsenal, chelsea } = require('../../2d-match-demo-v3/src/teams');
const motion = require('../../2d-match-demo-v3/src/motion');
const start = { t: 0, type: 'kickoff', score: [0, 0] };
const card = { t: 4, type: 'yellow', pid: 16, score: [0, 0] };
const pen = { t: 4, type: 'pen', score: [0, 0] };
const goal = { t: 8, type: 'goal', score: [1, 0] };

test('a card and a penalty in one tick keep their own display time and the score follows the ball', () => {
  const log = [start, card, pen, goal, { t: 9, type: 'attack', score: [1, 0] }];
  assert.equal(at(log, 4).line, card);
  assert.equal(at(log, 5.51).line, pen);
  assert.equal(at(log, 5.51).decision, card);
  assert.equal(at(log, 7.99).decision, undefined);
  assert.deepEqual(at(log, 7.99).score, [0, 0]);
  assert.equal(at(log, 9).line, goal);
  assert.deepEqual(at(log, 9).score, [1, 0]);
  assert.equal(at(log, 3.99).line, start);
});
test('a replay groups one attack, excludes future events and retains the distinct next attack', () => {
  const log = [start, { t: 7, type: 'shot' }, goal, { t: 12, type: 'shot' }, { t: 16, type: 'red' }];
  const clips = highlights(log, 14);
  assert.deepEqual(
    clips.map((g) => [g.first, g.last, g.end, g.event.type]),
    [
      [7, 8, 12, 'goal'],
      [12, 12, 14, 'shot']
    ]
  );
});
test('the celebration follows the scorer and leaves the recorded goal frame untouched', () => {
  const m = create('one-two', [arsenal, chelsea]),
    g = m.events.at(-1),
    i = Math.round(g.t * m.hz);
  const initial = m.frames[i].slice();
  const slots = () => Array.from({ length: 22 }, (_, k) => initial.slice(3 + 2 * k, 5 + 2 * k));
  const pts = slots();
  celebrate(m, g, g.t, pts);
  assert.deepEqual(pts, slots());
  celebrate(m, g, g.t + 3, pts);
  assert.ok(Math.hypot(pts[10][0] - initial[23], pts[10][1] - initial[24]) > 7);
  assert.deepEqual(m.frames[i], initial);
  assert.deepEqual(pts[11], slots()[11]);
});
for (const { id } of list)
  test(id + ' crosses the goal line once, after a playable passing sequence', () => {
    const s = create(id, [arsenal, chelsea]),
      goals = s.events.filter((e) => e.type === 'goal');
    assert.equal(goals.length, 1);
    const g = goals[0],
      i = Math.ceil(g.t * s.hz),
      a = s.frames[i - 1],
      b = s.frames[i],
      k = g.t * s.hz - (i - 1);
    const line = s.attack ? 0 : 105;
    assert.ok(Math.abs(a[0] + (b[0] - a[0]) * k - line) < 1e-6);
    assert.equal(motion.goalLine(a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, 34), 'goal');
    assert.ok(s.slowFrom < g.t && g.t < s.duration);
    for (const f of s.frames) {
      assert.equal(f.length, 47);
      assert.ok(f.every(Number.isFinite));
    }
  });
