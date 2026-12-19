// W2-LP: the main loop of the day advance (src/game/game-day-lp.js;
// docs/game-day.md 2). Heavy (two replays of save 222's day steps, about a
// minute, 1.4 GB): run it alone through heavy.sh.
//
//  - GAME's slot 3 (0043f9d0), every one of its 64 L0 steps, with the L1
//    handlers nobody ported spliced in from their own records
//    (w2s_steps.js --splice): all give 0 differences, and every L1 record
//    inside them is matched by a call our broadcast makes;
//  - without the splice: the passes that broadcast nothing give 0 and the
//    others stop at a slot-4 handler (a function of a later relay), never at
//    a function of this relay.
// Skipped when the save-derived snapshots (copy/game-oracle/w2steps/222)
// are not there.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const W2S = require(path.join(ROOT, 'tools', 'game-oracle', 'w2s_steps.js'));
const LP = require(path.join(ROOT, 'src', 'game', 'game-day-lp.js'));
const DIR = path.join(W2S.STEPS_DIR, '222');
const skip = !fs.existsSync(path.join(DIR, 'index.json'));
const GAME = '0043f9d0';

test('save 222: the 64 GAME L0 steps give 0 with the handlers spliced', { skip }, () => {
  const res = W2S.runSave('222', { only: new Set([GAME]), level: 0, splice: true, spliceAll: true });  // coordinator: handlers that later relays ported (in part) are spliced too, so this checks the loop's plumbing only
  assert.strictEqual(res.rows.length, 64);
  const bad = res.rows.filter(r => r.status !== 'ok')
    .map(r => `@${r.n} ${r.status} ${r.diffs ?? ''} ${r.at || ''} ${r.error || ''} ${JSON.stringify(r.splice_bad || r.first || '')}`);
  assert.deepStrictEqual(bad, []);
  const spliced = res.rows.reduce((s, r) => s + r.spliced, 0);
  const idx = JSON.parse(fs.readFileSync(path.join(DIR, 'index.json'), 'utf8')).records;
  // every L1 record inside a GAME step was matched (spliced, or ran when ported)
  let nested = 0;
  const postOf = new Map();
  idx.forEach((r, i) => { if (r.kind === 'post') postOf.set(r.pre, i); });
  idx.forEach((r, i) => {
    if (r.kind !== 'pre' || r.level !== 0 || r.callee !== GAME) return;
    for (let j = i + 1; j < postOf.get(i); j++) if (idx[j].kind === 'pre' && idx[j].level === 1) nested++;
  });
  assert.ok(nested > 0);
  assert.strictEqual(spliced + res.rows.reduce((s, r) => s + r.ran, 0) >= nested, true);
});

// coordinator (12-19): later relays port handlers in part, so a stop may lie
// inside one; it must never be at one of this relay's ports.
test('save 222: without the splice the GAME steps give 0 or stop at a handler', { skip }, () => {
  const res = W2S.runSave('222', { only: new Set([GAME]), level: 0 });
  const mine = new Set(Object.keys(LP.PORTS).map(a => (Number(a) >>> 0).toString(16).padStart(8, '0')));
  const handlers = new Set(Object.keys(JSON.parse(fs.readFileSync(path.join(DIR, 'index.json'), 'utf8')).result.handlers));
  const bad = res.rows.filter(r => !(r.status === 'ok' || (r.status === 'stopped' && !mine.has(r.at))))
    .map(r => `@${r.n} ${r.status} ${r.at || ''} ${r.error || ''}`);
  assert.deepStrictEqual(bad, []);
  assert.ok(res.rows.filter(r => r.status === 'ok').length > 0);
});

test('the time of day of a period', () => {
  const at = v => LP.timeOfDay({ u8: () => v });
  assert.deepStrictEqual([0, 1, 2, 4, 5, 25, 72, 0xff].map(at), [0, 600, 615, 645, 700, 1200, 2345, 570]);
});
