// P3-J1: a whole real match played by the JS port alone, from the
// original's state at the first match-loop head (copy/wholejs/, written by
// tools/match-oracle/whole_js.py run --save 222 --id 1051). Every loop
// head's fingerprint, the whole-memory checks, the end state and the
// MATCH_STATS pack at full time must equal the original's. Skipped when the
// exe-derived inputs are not on this machine (about 12 s when they are).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.resolve(__dirname, '../../copy/wholejs/222-1051-auto');
const have = ['snap.json.gz', 'orig.json.gz'].every(f => fs.existsSync(path.join(DIR, f))) &&
  fs.existsSync(path.resolve(__dirname, '../../copy/fixtures/match/image-4.1.5.bin'));

function wholeMatch(dir) {
  process.env.CM_SIM_TICK = process.env.CM_SIM_TICK || '0';
  const { main } = require('../io/match-run.js');
  const log = console.log;
  let rep;
  console.log = () => {};
  try { rep = main([dir, '--out', 'json']); } finally { console.log = log; }
  assert.strictEqual(rep.gap, null, JSON.stringify(rep.gap));
  assert.ok(rep.ended, 'the match did not end');
  assert.strictEqual(rep.first_divergence, null, JSON.stringify(rep.first_divergence));
  assert.strictEqual(rep.full_mismatches, 0, JSON.stringify(rep.first_full_mismatch));
  assert.ok(rep.full_checks > 0);
  assert.deepStrictEqual(rep.end_row, []);
  assert.strictEqual(rep.end_full, 'equal');
  assert.deepStrictEqual(rep.result.score, rep.original.result.score);
  assert.strictEqual(rep.pack.vs_original_full_time.bytes, 0);
  assert.strictEqual(rep.pack.vs_save.outside_post_match_bytes, 0);
}

test('whole match 222/1051 in JS alone equals the original', { skip: have ? false : 'copy/wholejs/222-1051-auto missing' }, () => {
  wholeMatch(DIR);
});

// Roma/50 (restore on) reaches, at tick 29315, a tactical change that
// allocates through a stack-local view of memory several levels down
// (simulate, referee decisions, withLocal, 009712b0, 0096c760). It ran
// wrong while a view kept its own heap end (P3-FX1, src/core/mem.js).
const ROMA = path.resolve(__dirname, '../../copy/wholejs/Roma-50-on');
const haveRoma = have && ['snap.json.gz', 'orig.json.gz'].every(f => fs.existsSync(path.join(ROMA, f)));
test('whole match Roma/50 (an allocation through nested views) equals the original', { skip: haveRoma ? false : 'copy/wholejs/Roma-50-on missing' }, () => {
  wholeMatch(ROMA);
});

// Stage B: the port builds the kick-off from the .pkm in the pre-match world
// (whole_js.py pre); paired with the original's kick-off it must agree in
// every allocation and global, then stay equal for the first ticks (row,
// match RANDOM, heap growth). The whole match runs in match-run.js --pkm.
const haveB = have && fs.existsSync(path.join(DIR, 'pre.json.gz'));
test('kick-off from the .pkm in JS equals the original, first 3000 ticks too', { skip: haveB ? false : 'pre.json.gz missing' }, () => {
  const W = require('../io/match-world.js');
  const pre = W.readDoc(path.join(DIR, 'pre.json.gz'));
  const B = W.buildFromPkm(pre, new Uint8Array(fs.readFileSync(path.resolve(__dirname, '../..', pre.pkm))));
  const A = W.loadWorld(W.readDoc(path.join(DIR, 'snap.json.gz')));
  const L = new W.Linker(A.m, B.m, pre.brk);
  const k = W.compareWorlds(L, A.match, B.match);
  assert.strictEqual(k.unmatched_port_allocations, 0);
  assert.strictEqual(k.pairs_differing, 0, JSON.stringify(k.runs.slice(0, 3)));
  assert.strictEqual(k.globals_bytes, 0);
  const a0 = A.m.brk, b0 = B.m.brk;
  for (let t = 0; t < 3000; t++) {
    assert.deepStrictEqual(W.row(B.m, B.match).slice(0, 5), W.row(A.m, A.match).slice(0, 5), `tick ${t}`);
    assert.strictEqual(B.m.brk - b0, A.m.brk - a0, `heap growth at tick ${t}`);
    for (let o = 0x427b8; o < 0x427b8 + 0x9d4; o += 4) {
      if (B.m.u32(B.match + o) !== A.m.u32(A.match + o)) assert.fail(`match RANDOM +${o.toString(16)} at tick ${t}`);
    }
    assert.strictEqual(W.playTick(B.m, B.match), W.playTick(A.m, A.match));
  }
  const c = W.compareWorlds(L, A.match, B.match);
  assert.strictEqual(c.pairs_differing + c.globals_bytes + c.unmatched_port_allocations, 0, JSON.stringify(c.runs.slice(0, 3)));
});
