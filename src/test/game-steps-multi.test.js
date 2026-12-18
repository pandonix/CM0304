// W1-S: every ported load step on every save with step snapshots
// (tools/game-oracle/w1s_steps.js), not only on save 222 (decision G5).
//
// Fixtures (copy/, save-derived, not in git; skipped without them):
//   copy/game-oracle/steps/<save>/  step snapshots of each save
//       (tools/game-oracle/w1a_steps.py, w1s_steps.py).
//
// Save 222 sets the bar: on 222 every step a leg test owns must give 0
// differences; every step that gives 0 differences there (steps no leg
// test owns included: they run with every port registered) must give 0
// differences on every other save, except the ones in KNOWN (save
// -> step key -> why), which are left visible here instead of hidden. A
// KNOWN step that starts passing fails the test, so that the entry is
// removed. A step key is the call address and callee, with the pass
// through that call site (loops) as a third part. Saves are named in KNOWN
// by their game date (year-day, from copy/game-oracle/save-dates.txt), so
// that no save name is in git.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const W1S = require('../../tools/game-oracle/w1s_steps.js');

// save (game date) -> step key -> why it differs (docs/game-heap.md
// section 28). 'stopped': the step reaches a function nobody ported yet.
const J1_RESIDUE = 'J1: 89 bytes (+5, +0xb of 45 blocks) the J1 ports copy from dead stack; with the other legs\' ports '
  + 'as callees the stack holds other bytes there than the original\'s callees leave (w1j1_frame.js, next J1 relay)';
const KNOWN = {
  '2003-221': { '007b1025/007aff50#1': J1_RESIDUE },
  '2004-005': {
    '00749d80/00742e10#1': 'stopped: F, CLUB read reaches 00796050 (vf1 of a club option list, empty in 2003 saves)',
    '0043c34d/00749ae0#1': 'stopped: the whole DATABASE step (W1-E4) runs into the CLUB read above (00796050)',
    '0074a1fb/007350f0#1': 'stopped: E, the link pass reaches 007960a0 (the club option list link, empty in 2003 saves)',
    '0074a004/00742a00#1': 'stopped: H, people read reaches 0044ac30 (a training filter list, empty in 2003 saves)',
  },
  '2007-205': {
    '0074a004/00742a00#1': 'stopped: H, people read reaches 0081b4c0 (append to a byte-counted pointer array)',
    '0043cb6e/0061c970#1': 'stopped: D2, the match day set-up reaches 007b2580 (FIXTURE vf3, not claimed yet)',
    '0043c34d/00749ae0#1': 'stopped: the whole DATABASE step (W1-E4) runs into the people read above (0081b4c0)',
  },
  '2023-017': {
    '0074a004/00742a00#1': 'stopped: H, people read reaches 0044ac30 (a training filter list, empty in 2003 saves)',
    '0043c34d/00749ae0#1': 'stopped: the whole DATABASE step (W1-E4) runs into the people read above (0044ac30)',
  },
};

// a save's game date as 'year-day' (copy/game-oracle/save-dates.txt)
const DATES = (() => {
  const f = path.join(W1S.STEPS_DIR, '..', 'save-dates.txt');
  const out = {};
  if (!fs.existsSync(f)) return out;
  for (const line of fs.readFileSync(f, 'latin1').split('\n')) {
    const m = line.match(/^(.*)\.cm4\tslot \d+\tday (\d+)\tyear (\d+)/);
    if (m) out[m[1]] = `${m[3]}-${String(m[2]).padStart(3, '0')}`;
  }
  return out;
})();
const knownOf = save => KNOWN[DATES[save]] || {};

const key = (r, k) => `${r.call}/${r.callee}#${k}`;
function keyed(rows) {
  const seen = {};
  const out = new Map();
  for (const r of rows) {
    const b = r.call + '/' + r.callee;
    seen[b] = (seen[b] || 0) + 1;
    r.key = key(r, seen[b]);
    out.set(r.key, r);
  }
  return out;
}

const saves = W1S.saves();
const have222 = saves.includes('222');
let base = null;
function baseRows() {
  if (!base) base = keyed(W1S.runSave('222').rows);
  return base;
}

test('save 222: every step a leg test owns gives 0 differences', { skip: !have222 && 'no ' + path.join(W1S.STEPS_DIR, '222') }, () => {
  const all = [...baseRows().values()];
  const rows = all.filter(r => r.leg !== 'other' && r.status !== 'skipped' && r.status !== 'no-post');
  // steps of a leg whose files are not in src/ yet (not committed) are not counted
  const absent = all.filter(r => r.status === 'skipped' && /^leg module absent/.test(r.error || '')).length;
  const known = knownOf('222');
  const bad = rows.filter(r => r.status !== 'ok' && !known[r.key]).map(r => `${r.call} ${r.callee} ${r.status} ${r.diffs} ${r.error || r.first.join(' | ')}`);
  assert.deepStrictEqual(bad, []);
  const fixed = rows.filter(r => r.status === 'ok' && known[r.key]).map(r => r.key);
  assert.deepStrictEqual(fixed, [], 'KNOWN entries that now pass: remove them');
  // the leg steps: D 1 + 5 stream opens, D2 5, E 23, F 5, G 3, H 2, I 2, J1 1, K 1
  assert.ok(rows.length + absent >= 48, `steps run: ${rows.length}, leg module absent: ${absent}`);
});

for (const save of saves.filter(s => s !== '222')) {
  test(`save ${save}: every step that is 0 on 222 is 0 here (or KNOWN)`, { skip: !have222 && 'no 222 snapshots' }, () => {
    const ok222 = new Set([...baseRows()].filter(([, r]) => r.status === 'ok').map(([k]) => k));
    const rows = keyed(W1S.runSave(save).rows);
    const known = knownOf(save);
    const bad = [], fixed = [], missing = [];
    for (const k of ok222) {
      const r = rows.get(k);
      if (!r) { missing.push(k); continue; }
      if (r.status === 'ok') { if (known[k]) fixed.push(k); } else if (!known[k]) {
        bad.push(`${k} ${r.status} ${r.diffs} ${r.error || r.first.slice(0, 2).join(' | ')}`);
      }
    }
    assert.deepStrictEqual(bad, [], 'new differences');
    assert.deepStrictEqual(fixed, [], 'KNOWN entries that now pass: remove them');
    // every step that passes on 222 is reached in this save too
    assert.deepStrictEqual(missing, [], 'steps not reached');
    for (const k of Object.keys(known)) assert.ok(ok222.has(k), 'KNOWN key not a 222 step: ' + k);
  });
}

if (!saves.length) test('W1-S step snapshots', { skip: 'no ' + W1S.STEPS_DIR }, () => {});
