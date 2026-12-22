// W2-CR: the rule groups' daily work under RULE_GROUP_MANAGER's slot-4
// handler 007afe50 (src/game/game-day-cr.js; docs/game-day.md, W2-CR)
// against the original, run with every port registered
// (tools/game-oracle/w2s_steps.js):
//  - the 00996206/007afe50 steps of periods 34 and 37 and the
//    007afe93/007a8f30 step give 0; the noon step (record 1980) stops in
//    the national-team work under 0080e980, never at a port here;
//  - the 7 broadcasting GAME steps get past the rules (to the next
//    handler's body);
//  - faults planted on the paths the day takes are reported.
// About 1 GB, a few seconds per replay with --only. Skipped without the
// save-derived snapshots (copy/, not in git).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const W2S = require(path.join(ROOT, 'tools', 'game-oracle', 'w2s_steps.js'));
const CR = require('../game/game-day-cr.js');
const DIR = path.join(W2S.STEPS_DIR, '222');
const skip = !fs.existsSync(path.join(DIR, 'index.json')) && 'no ' + DIR;

const CRADDR = new Set(Object.keys(CR.PORTS).map(a => (+a).toString(16).padStart(8, '0')));
const line = r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`;

test('game-day-cr.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(CR.PORTS).filter(a => !CR.SPEC[a]), []);
});

test('save 222: the rules steps give 0; the noon step stops past this file', { skip }, () => {
  const res = W2S.runSave('222', { only: new Set(['007afe50', '007a8f30', '0043f9d0']) });
  const rows = res.rows;
  const bad = rows.filter(r => !(r.status === 'ok' || (r.status === 'stopped' && !CRADDR.has(r.at))));
  assert.deepStrictEqual(bad.map(line), []);
  const rules = rows.filter(r => r.callee === '007afe50' || r.callee === '007a8f30');
  assert.deepStrictEqual(rules.map(r => `${r.n}:${r.status}`), ['20:ok', '21:ok', '190:ok', '1980:stopped']);
  assert.strictEqual(rules[3].at, '0080dcf0');
  const game = rows.filter(r => r.callee === '0043f9d0');
  assert.strictEqual(game.length, 64);
  const stopped = game.filter(r => r.status !== 'ok');
  assert.deepStrictEqual(stopped.map(r => r.n).filter(n => ![13, 165, 423, 735, 1387, 1425, 2209].includes(n)), []);  // W2-TRN: some give 0
  // past the rules, HUMAN_NON_PLAYER and NEWS (W2-NEWS): CONTRACT's body or
  // an item's vf 0x48 inside NEWS
  assert.ok(stopped.every(r => r.at === '005ddfb0' || r.at === '0069de10' || r.at === '00680150' || r.at === '0069f919' || r.at === '00690ec0' || r.at === '006dc327' || ['00680150', '006d7270', '005e5ae1', '0069ca50', '00693610', '0069f919', '0064ff5f', '0063feac', '0088f710', '006d6aea', '00758cc0'].includes(r.at)), stopped.map(line).join('\n'));
});

// reverse check on paths the day takes: the per-period pass (007b64d0,
// every competition, every period), the league stage's state (007eca50)
// and 007f7a90's first-call static day words (period 34)
test('save 222: faults planted in 007b64d0, 007eca50 and 007f7a90 are reported', { skip }, () => {
  const plants = {
    0x007b64d0: (R2, s) => R2.m.w8((s + 0x8c) >>> 0, R2.m.u8((s + 0x8c) >>> 0)),        // control: no change
    // the stage's result taken as 1 ("more rounds to play") instead of 0:
    // 007b64d0 then runs the next-stage work it skips in the original
    0x007eca50: null,
    0x007f7a90: R2 => R2.m.w16(0x00d55664, (R2.m.u16(0x00d55664) + 1) & 0xffff),
  };
  for (const [a, f] of Object.entries(plants)) {
    const res = W2S.runSave('222', { only: new Set(['007afe50', '007a8f30']), plant: R => {
      const g = R.ports.get(+a);
      R.ports.set(+a, f ? (R2, s, ...x) => { const r = g(R2, s, ...x); f(R2, s >>> 0, r); return r; }
        : (R2, s, ...x) => { const r = g(R2, s, ...x); return (r & 0xff) === 0 ? 1 : r; });
    } });
    const st = res.rows.map(r => `${r.n}:${r.status}`);
    if (+a === 0x007b64d0) assert.deepStrictEqual(st, ['20:ok', '21:ok', '190:ok', '1980:stopped'], 'control');
    else {
      // the two L1 steps that give 0 unplanted (record 21 is 007a8f30 on
      // rule group 0 only: no league stage there, and 007f7a90 is under
      // 007d1f00, so both plants leave it at 0)
      const caught = st.filter(x => !x.endsWith(':ok')).map(x => +x.split(':')[0]);
      assert.ok(caught.includes(20) && caught.includes(190), (+a).toString(16) + ' ' + st.join(' '));
    }
  }
});
