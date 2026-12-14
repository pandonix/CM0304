// P6-S: the substitution rules on real new matches of the play page's pool,
// through tools/match-oracle/subs_make.js (the held team state, the rules of
// tactics-model.js subRules, the records, the live engine). The same runs
// were played by the original in Unicorn (command_inject.py) and matched it
// at every loop head (docs/substitutions.md §4); the per-tick rows' CRC of
// those runs is pinned here.
//
// Inputs (derived from the saves, under copy/; skipped without them):
//   copy/i1/p6s-a-920001/pre.json.gz  FA Cup, human away, a man injured at tick 6989
//   copy/i1/p6s-b-920002/pre.json.gz  FA Cup, human home, a man sent off at tick 14408
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');
const A = path.join(ROOT, 'copy/i1/p6s-a-920001'), B = path.join(ROOT, 'copy/i1/p6s-b-920002');
const have = d => fs.existsSync(path.join(d, 'pre.json.gz'));
const skip = have(A) && have(B) ? false : 'copy/i1/p6s-a-920001 or p6s-b-920002 missing (tools/match-oracle/play_verify.js)';

function run(dir, spec) {
  const SM = require('../../tools/match-oracle/subs_make.js');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'p6s-'));
  const log = console.log;
  console.log = () => {};
  try { return SM.main([dir, out, JSON.stringify(spec)]); } finally { console.log = log; fs.rmSync(out, { recursive: true, force: true }); }
}

// rows CRC of the runs the original matched in Unicorn (0 until pinned)
const PINNED = { a1: 3832305624, a2: 3736960511, a4: 4137903480, b1: 729792032 };
const pin = (k, d) => { if (PINNED[k]) assert.strictEqual(d.rows_crc, PINNED[k], k + ': the per-tick rows changed'); };

test('an injury: the forced stop, the injured man replaced (kind 4 of a status-4 man)', { skip, timeout: 120000 }, () => {
  const d = run(A, { side: 1, auto: true, stops: [{ from: 'down', drags: [[11, 10]], expect: { block: null, takenOff: [] } }] });
  const s = d.stops[0];
  assert.strictEqual(s.stop.tick, 6989);
  assert.ok(s.statsLinesOwn, 'squad index i reads MATCH_STATS line i (the man\'s own +0xc60)');
  assert.ok(s.players.find(p => p.i === 10).inj > 0);
  assert.deepStrictEqual(s.records, ['4@6989/1']);
  const f = d.final.players;
  assert.strictEqual(f.find(p => p.i === 10).st, 5);
  assert.ok(f.find(p => p.i === 10).off > 0, 'replaced minute +0x1d');
  assert.ok(f.find(p => p.i === 11).on > 0, 'came-on minute +0x1f');
  pin('a1', d);
});

test('an injury with the last substitutions used on others: the injured man goes off with nobody for him (005bdc60 -> kind 6)', { skip, timeout: 120000 }, () => {
  const d = run(A, { side: 1, auto: true, stops: [{ from: 'down', drags: [[11, 1], [12, 2], [13, 3]], expect: { block: null, takenOff: [10] } }] });
  assert.deepStrictEqual(d.stops[0].records, ['4@6989/1', '4@6989/1', '4@6989/1', '6@6989/1']);
  assert.ok(d.stops.slice(1).every(s => s.auto && s.subsLeft === 0 && s.records.every(r => r.startsWith('6@'))));
  assert.strictEqual(d.final.subsLeft, 0);
  assert.strictEqual(d.final.players.find(p => p.i === 10).st, 5);
  // the same stop with no drags and substitutions left: the screen stays
  const TM = require('../ui/tactics-model.js');
  const st = d.stops[0];
  const ts = { players: st.players.map(p => ({ index: p.i, role: p.role, status: p.st, offMin: p.off, onMin: p.on, injuredMin: p.inj, redMin: p.red })),
    roles: Array.from({ length: 11 }, (_, r) => ({ position: r === 0 ? 1 : 0x400 })), subsLeft: st.subsLeft, gkSubs: st.gkSubs, squadSize: st.squadSize, linesOff: st.linesOff };
  assert.strictEqual(TM.subRules(ts).confirm().block.why, 'injured');
  pin('a2', d);
});

test('the limit over two stops: the third and fourth are refused with the original box; a later injury goes off', { skip, timeout: 120000 }, () => {
  const d = run(A, { side: 1, auto: true, stops: [{ from: 2000, drags: [[11, 1], [12, 2]] },
    { from: 4000, drags: [[13, 3], [14, 4]], expect: { refused: [1] } }, { from: 6000, drags: [[14, 5]], expect: { refused: [0] } }] });
  assert.deepStrictEqual(d.stops.map(s => s.subsLeft).slice(0, 3), [3, 1, 0]);
  assert.strictEqual(d.stops[1].drags[1].message, 'noMore');
  assert.strictEqual(d.stops[2].drags[0].message, 'noMore');
  assert.ok(d.stops.every(s => !s.expectFailed.length));
  pin('a4', d);
});

test('a red card: the sent-off man can neither be replaced nor moved; another substitution goes in', { skip, timeout: 120000 }, () => {
  const d = run(B, { side: 0, auto: true, stops: [{ from: 'down', drags: [[11, 4], [4, 3], [12, 6]], expect: { refused: [0, 1], block: null } }] });
  const s = d.stops[0];
  assert.strictEqual(s.stop.tick, 14408);
  assert.ok(s.players.find(p => p.i === 4).red > 0);
  assert.deepStrictEqual(s.drags.map(x => x.why), ['sent_off', 'sent_off', null]);
  assert.deepStrictEqual(s.records, ['4@14408/0']);
  pin('b1', d);
});
