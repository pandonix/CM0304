// P6-SW: swaps of two men on the pitch, and a substitution past the count,
// on real new matches of the play page's pool, through
// tools/match-oracle/subs_make.js (the held state, the rules, the records,
// the live engine). The same runs were played by the original in Unicorn
// (command_inject.py) and matched it at every loop head and every
// whole-memory check (docs/substitutions.md §6); the per-tick rows' CRC of
// those runs is pinned here.
//
// Inputs (derived from the saves, under copy/; skipped without them):
//   copy/i1/p6sw-k-930001  FA Cup, pair 113, human away, seeds 311,77: the keeper injured at tick 33703
//   copy/i1/p6s-a-920001, p6s-b-920002  the P6-S matches (subs-match.test.js)
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');
const K = path.join(ROOT, 'copy/i1/p6sw-k-930001'), A = path.join(ROOT, 'copy/i1/p6s-a-920001'), B = path.join(ROOT, 'copy/i1/p6s-b-920002');
const have = d => fs.existsSync(path.join(d, 'pre.json.gz'));
const skipK = have(K) ? false : 'copy/i1/p6sw-k-930001 missing (tools/match-oracle/play_verify.js)';
const skipAB = have(A) && have(B) ? false : 'copy/i1/p6s-a-920001 or p6s-b-920002 missing';

function run(dir, spec) {
  const SM = require('../../tools/match-oracle/subs_make.js');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'p6sw-'));
  const log = console.log;
  console.log = () => {};
  try { return SM.main([dir, out, JSON.stringify(spec)]); } finally { console.log = log; fs.rmSync(out, { recursive: true, force: true }); }
}

// rows CRC of the runs the original matched in Unicorn (0 until pinned)
const PINNED = { k1: 2842645389, s1: 4226613925, s2: 1339661166, x1: 2902133518 };
const pin = (k, d) => { if (PINNED[k]) assert.strictEqual(d.rows_crc, PINNED[k], k + ': the per-tick rows changed'); };

test('k1: the keeper injured, three substitutions, an outfield man swapped into goal; the keeper goes off (2, 2, 4, 4, 4, 6)',
  { skip: skipK, timeout: 180000 }, () => {
    const d = run(K, { side: 1, auto: true, stops: [{ from: 33703, drags: [[12, 1], [13, 2], [14, 3], [4, 0]], expect: { block: null, takenOff: [0] } }] });
    const s = d.stops[0];
    assert.strictEqual(s.stop.tick, 33703);
    assert.deepStrictEqual(s.players.filter(p => p.inj).map(p => p.i), [0]);
    assert.strictEqual(s.keeper, 4, 'the holder of the keeper slot after the swap');
    assert.deepStrictEqual(s.swaps, [[4, 0]]);
    assert.deepStrictEqual(s.records, ['2@33703/1', '2@33703/1', '4@33703/1', '4@33703/1', '4@33703/1', '6@33703/1']);
    assert.strictEqual(s.noSubs, false);
    const f = d.final.players;
    assert.strictEqual(f.find(p => p.i === 0).st, 5, 'the keeper off');
    assert.strictEqual(d.final.subsLeft, 0);
    pin('k1', d);
  });

test('s1: a plain swap of two defenders (two kind 2 records); the match differs from the one without', { skip: skipAB, timeout: 180000 }, () => {
  const d = run(B, { side: 0, auto: true, stops: [{ from: 3000, drags: [[2, 3]], expect: { block: null } }] });
  assert.deepStrictEqual(d.stops[0].records, ['2@3096/0', '2@3096/0']);
  assert.deepStrictEqual(d.stops[0].swaps, [[2, 3]]);
  const none = run(B, { side: 0, auto: true, stops: [{ from: 3000, drags: [] }] });
  assert.notStrictEqual(d.rows_crc, none.rows_crc, 'the swap changes the match');
  pin('s1', d);
});

test('s2: a swap, a substitution for one of the two, then the newcomer swapped again (2, 2, 2, 4)', { skip: skipAB, timeout: 180000 }, () => {
  const d = run(A, { side: 1, auto: true, stops: [{ from: 2000, drags: [[5, 7], [11, 5], [11, 8]], expect: { block: null } }] });
  const s = d.stops[0];
  assert.deepStrictEqual(s.drags.map(x => x.kind), ['swap', 'sub', 'swap']);
  assert.deepStrictEqual(s.swaps, [[5, 7], [5, 8]], 'the newcomer swaps by the role he took');
  assert.deepStrictEqual(s.records, ['2@2288/1', '2@2288/1', '2@2288/1', '4@2288/1']);
  pin('s2', d);
});

test('x1: a fourth substitution with +0xd48 at 0 (the R11 path) is sent and taken: +0xd48 goes to 255', { skip: skipAB, timeout: 180000 }, () => {
  const d = run(A, { side: 1, auto: true, stops: [{ from: 2000, drags: [[11, 1], [12, 2], [13, 3]], extra: [{ kind: 'sub', off: 4, on: 14 }] }] });
  assert.deepStrictEqual(d.stops[0].records, ['4@2288/1', '4@2288/1', '4@2288/1', '4@2288/1']);
  assert.strictEqual(d.final.subsLeft, 255);
  assert.strictEqual(d.final.players.find(p => p.i === 14).on > 0, true);
  pin('x1', d);
});
