// P3-PM1: the post-match step (src/core/post-match.js) end to end. On the
// full-time state of whole real matches (copy/wholejs/<dir>/, written by
// tools/match-oracle/whole_js.py), the port's post-match step and the
// MATCH_STATS pack must give the original's own pack after its post-match
// step, and the save's record byte for byte (its first 3806 bytes) wherever
// the original's equals it.
//   * the eight P3-J1 matches' full-time states of the original
//     (state-end.json.gz); PM1_ALL=1: every directory that has one
//   * 222/1051 played to full time by the JS port from the first loop head
//     (about 13 s)
// Function-level fixtures: copy/fixtures/match/m5-pm1-*.json
// (tools/match-oracle/groups_pm1.py, src/test/ports-pm1.js, run by
// oracle.test.js). Skipped when the exe-derived inputs are not on this
// machine.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');
const WHOLE = path.join(ROOT, 'copy/wholejs');
const IMAGE = path.join(ROOT, 'copy/fixtures/match/image-4.1.5.bin');
const has = (d, files) => files.every(f => fs.existsSync(path.join(d, f)));
// The eight whole matches of P3-J1; PM1_ALL=1: every directory with a
// full-time state (whole_js_batch.py keeps adding them).
const EIGHT = ['222-1051-auto', 'Brescia-20230101-203-auto', 'Roma-50-on', 'liverpool-112-on',
  '111-1507-auto', '111-3-auto', 'Arsenal-2826-auto', 'Juventus-875-auto'];
const dirs = fs.existsSync(WHOLE) && fs.existsSync(IMAGE)
  ? (process.env.PM1_ALL ? fs.readdirSync(WHOLE) : EIGHT).map(d => path.join(WHOLE, d))
    .filter(d => has(d, ['state-end.json.gz', 'orig.json.gz'])).sort()
  : [];

// A replay whose original run is not the saved match (a human club's match
// replayed without its restores: another score) cannot give the save's
// record; there the port must still give the original's.
function expectEqual(rep) {
  assert.strictEqual(rep.error, undefined, rep.error);
  assert.strictEqual(rep.full_time_pack_vs_original, 0, 'the full-time state is not the original\'s');
  assert.strictEqual(rep.vs_original_after_post_match, 0, 'differs from the original after its post-match step');
  if (rep.original_after_post_match_vs_save === 0) assert.strictEqual(rep.vs_save, 0, `bytes differing from the save: ${rep.vs_save_runs}`);
}

if (!dirs.length) {
  test('post-match end to end', { skip: 'copy/wholejs full-time states missing' }, () => {});
} else {
  const { check } = require('../../tools/match-oracle/postmatch_check.js');
  test(`post-match on the original's full-time state equals the save (${dirs.length} matches)`, () => {
    const bad = [];
    for (const d of dirs) {
      const rep = check(d, 'end');
      try { expectEqual(rep); } catch (e) { bad.push(`${path.basename(d)}: ${e.message}`); }
    }
    assert.deepStrictEqual(bad, []);
  });
  const j = path.join(WHOLE, '222-1051-auto');
  test('222/1051 played in JS, then post-match, equals the save',
    { skip: has(j, ['snap.json.gz', 'orig.json.gz']) ? false : 'copy/wholejs/222-1051-auto missing' }, () => {
      process.env.CM_SIM_TICK = process.env.CM_SIM_TICK || '0';
      expectEqual(check(j, 'js'));
    });
}
