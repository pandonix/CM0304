// P9-R1: the +0x27 rule read from the archive (src/io/session-rule.js).
// Expectations derived from the saves are read from copy/r1/ (not in git).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { Mem } = require('../core/mem.js');
const R = require('../io/session-rule.js');

const ROOT = path.join(__dirname, '..', '..');
const EXPECT = path.join(ROOT, 'copy', 'r1', 'level-ties-expect.json');

// A MATCH with two teams and their managers, +0x878 as given (null: no team).
function match(flags) {
  const m = new Mem(0x10000000, 0x10000);
  const mt = m.malloc(0x100);
  [0x88, 0x8c].forEach((slot, k) => {
    if (flags[k] === null) { m.w32(mt + slot, 0); return; }
    const team = m.malloc(0x500);
    const g = m.malloc(0x900);
    m.w32(team + 0x444, g);
    m.w32(g + 0x878, flags[k]);
    m.w32(mt + slot, team);
  });
  return { m, mt };
}

test('session rule: bit 0 of either manager +0x878, other bits ignored', () => {
  const cases = [
    [[0, 0], false], [[1, 0], true], [[0, 1], true], [[1, 1], true],
    [[6, 0], false], [[0, 6], false], [[2, 0], false], [[0, 2], false],
    [[7, 0], true], [[0, 0x80000001], true], [[0xfffffffe, 0], false],
    [[null, 1], true], [[1, null], true], [[null, null], false], [[null, 6], false],
  ];
  for (const [flags, want] of cases) {
    const { m, mt } = match(flags);
    assert.strictEqual(R.playedInSession(m, mt), want, JSON.stringify(flags));
  }
  const { m, mt } = match([6, 1]);
  assert.deepStrictEqual(R.managerFlags(m, mt), [6, 1]);
});

test('a team without a manager counts as not human', () => {
  const m = new Mem(0x10000000, 0x10000);
  const mt = m.malloc(0x100);
  const team = m.malloc(0x500);
  m.w32(team + 0x444, 0);
  m.w32(mt + 0x88, team);
  m.w32(mt + 0x8c, 0);
  assert.strictEqual(R.playedInSession(m, mt), false);
  assert.deepStrictEqual(R.managerFlags(m, mt), [0, 0]);
});

// Every level-tie second leg of the saves (where +0x27 changes kick-off):
// the rule restores +0x27 exactly where the replay equals the save
// (P2-V: 145 AI ties and the R1 pair with it, 18 human ties without).
test('every level tie of the saves: restore rule from the archive equals the evidence', { skip: fs.existsSync(EXPECT) ? false : 'copy/r1/level-ties-expect.json missing' }, () => {
  const ties = JSON.parse(fs.readFileSync(EXPECT, 'utf8')).ties;
  assert.strictEqual(ties.length, 165);
  let human = 0, restored = 0;
  for (const t of ties) {
    const p = path.join(ROOT, 'copy', 'replay', t.save, 'members', `match_${t.id}.pkm`);
    const got = R.restoreIsAwayAuto(new Uint8Array(fs.readFileSync(p)));
    assert.strictEqual(got, t.restore_equal_to_save, `${t.save}/${t.id}`);
    if (t.human_club) human++;
    if (got) restored++;
  }
  assert.strictEqual(human, 20);
  assert.strictEqual(restored, 147);
});
