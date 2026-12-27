'use strict';
// W2c: a new game from the first call to the last (0043e360 called at
// 0043fc3d) in one go, with 0 differences. The recorded steps each start from
// the original's memory; only this run shows what one part leaves behind for
// the next (dead stack words that end up in live memory and in files).
// Needs the recorded sample (copy/game-oracle/w2c/steps/whole); about 9 minutes.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const STEPS = path.join(__dirname, '..', '..', 'copy', 'game-oracle', 'w2c', 'steps');
const TOOL = path.join(__dirname, '..', '..', 'tools', 'game-oracle', 'w2s_steps.js');
const there = fs.existsSync(path.join(STEPS, 'whole', 'index.json')) && fs.existsSync(TOOL);

test('a whole new game gives the original\'s memory and files', { skip: !there && 'no sample' }, () => {
  const { rows } = require(TOOL).runSave('whole', { stepsDir: STEPS });
  assert.deepStrictEqual(rows.map(r => [r.callee, r.status, r.diffs, r.error || '', r.first]), [['0043e360', 'ok', 0, '', []]]);
});
