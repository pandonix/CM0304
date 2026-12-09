const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const motion = require('../../2d-match-demo-v3/src/motion.js');

const window = { CM_MOTION: motion };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../penalty.js'), 'utf8'), { window });
const replay = window.CM_PENALTY;

test('the ball crosses the left goal line during the goal call, then the scoreboard changes', () => {
  const goal = replay.cues.find((cue) => cue[1] === 'goal')[0];
  const before = replay.sample(goal - 0.03).ball;
  const after = replay.sample(goal).ball;
  assert.ok(before[0] > 0 && after[0] <= 0);
  assert.equal(motion.goalLine(after[1], after[2], 34), 'goal');
  assert.equal(replay.score(goal)[1], 0);
  assert.equal(replay.score(4.4)[1], 1);
  assert.equal(replay.sample(replay.duration).ball[2], 0);
});

test('scrubbing backward restores all players, officials, ball and score', () => {
  const t = 2.5;
  const setup = replay.sample(t);
  assert.equal(setup.points.length, 22);
  assert.equal(setup.officials.length, 3);
  const celebration = replay.sample(9.99);
  const scorer = 11 + replay.teams[1].numbers.indexOf(11);
  assert.ok(celebration.points[scorer][0] < 0);
  assert.ok(celebration.points[scorer][1] < 5);
  assert.deepEqual(replay.sample(t), setup);
  assert.equal(replay.score(t)[1], 0);
});
