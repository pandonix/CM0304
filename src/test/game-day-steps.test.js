// W2-MAP: our ports against the save-222 advance-one-day steps
// (tools/game-oracle/w2a_steps.py, w2s_steps.js; docs/game-day.md 1).
// Heavy (about 25 s, 1.3 GB): run it alone through heavy.sh.
//
//  - no step gives differences: a step either runs to 0 differences or
//    stops at a function nobody ported yet (or a port's own guard);
//  - every step in tools/game-oracle/w2s-base222.tsv still gives 0.
// Skipped when the save-derived snapshots (copy/game-oracle/w2steps/222)
// are not there.
//
// W2-SLK: the same two checks on day 226 of save 222 (w2steps/222-d226,
// recorded by W2-REC; baseline tools/game-oracle/w2s-base222-d226.tsv).
// Another 60 s and 1.1 GB.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const W2S = require(path.join(ROOT, 'tools', 'game-oracle', 'w2s_steps.js'));
const W1S = require(path.join(ROOT, 'tools', 'game-oracle', 'w1s_steps.js'));
const DIR = path.join(W2S.STEPS_DIR, '222');

test('save 222 day steps: no differences, the baseline stays at 0', { skip: !fs.existsSync(path.join(DIR, 'index.json')) }, () => {
  const res = W2S.runSave('222');
  const diff = res.rows.filter(r => r.status === 'diff');
  assert.deepStrictEqual(diff.map(r => `${r.call}/${r.callee} @${r.n}: ${r.diffs}`), []);
  const base = W2S.readBaseline();
  assert.ok(base && base.size > 0, 'w2s-base222.tsv missing');
  const ok = new Set([...W1S.keyed(res.rows)].filter(([, r]) => r.status === 'ok').map(([k]) => k));
  const lost = [...base].filter(k => !ok.has(k));
  assert.deepStrictEqual(lost, []);
});

const DIR226 = path.join(W2S.STEPS_DIR, '222-d226');
const BASE226 = path.join(ROOT, 'tools', 'game-oracle', 'w2s-base222-d226.tsv');
test('save 222 day 226 steps: no differences, the baseline stays at 0', { skip: !fs.existsSync(path.join(DIR226, 'index.json')) }, () => {
  const res = W2S.runSave('222-d226');
  const diff = res.rows.filter(r => r.status === 'diff');
  assert.deepStrictEqual(diff.map(r => `${r.call}/${r.callee} @${r.n}: ${r.diffs}`), []);
  const base = W2S.readBaseline(BASE226);
  assert.ok(base && base.size > 0, 'w2s-base222-d226.tsv missing');
  const ok = new Set([...W1S.keyed(res.rows)].filter(([, r]) => r.status === 'ok').map(([k]) => k));
  const lost = [...base].filter(k => !ok.has(k));
  assert.deepStrictEqual(lost, []);
});

// W2-REC2: the same two checks on the midnight pass of day 231 of save 222
// (the season change of rule groups 0 and 1; w2steps/222-d231, recorded with
// cap 1024; baseline tools/game-oracle/w2s-base222-d231.tsv). Another 15 s
// and 0.9 GB.
const DIR231 = path.join(W2S.STEPS_DIR, '222-d231');
const BASE231 = path.join(ROOT, 'tools', 'game-oracle', 'w2s-base222-d231.tsv');
test('save 222 day 231 midnight steps: no differences, the baseline stays at 0', { skip: !fs.existsSync(path.join(DIR231, 'index.json')) }, () => {
  const res = W2S.runSave('222-d231');
  const diff = res.rows.filter(r => r.status === 'diff');
  assert.deepStrictEqual(diff.map(r => `${r.call}/${r.callee} @${r.n}: ${r.diffs}`), []);
  const base = W2S.readBaseline(BASE231);
  assert.ok(base && base.size > 0, 'w2s-base222-d231.tsv missing');
  const ok = new Set([...W1S.keyed(res.rows)].filter(([, r]) => r.status === 'ok').map(([k]) => k));
  const lost = [...base].filter(k => !ok.has(k));
  assert.deepStrictEqual(lost, []);
});
