// P6-SW: two men on the pitch changing places in the match, as the original
// sends it to the engine (docs/substitutions.md §6): the screen swaps the two
// role slots of its TACTICS copy (008f1be0 -> 008c14d0), and the confirm
// makes a kind 2 record for every slot that differs from the manager's
// (005c02b0, 008bc700 / 008bc5f0). Also the record maker's missing count
// check (R11), the screen's "no substitutions" byte and the bench size.
// The real-match runs the original matched in Unicorn are in
// src/test/swap-match.test.js.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const TM = require('../ui/tactics-model.js');
const MC = require('../io/match-commands.js');

// as sub-rules.test.js: 0..10 on the pitch in roles 0..10 (0 the keeper)
function team(o) {
  o = o || {};
  const n = o.n || 16;
  const players = [];
  for (let i = 0; i < n; i++) {
    players.push(Object.assign({ index: i, role: i < 11 ? i : -1, status: i < 11 ? 1 : 8, offMin: 0, onMin: 0, injuredMin: 0, redMin: 0,
      keeper: i === 0 }, (o.players || {})[i] || {}));
  }
  const roles = Array.from({ length: 11 }, (_, r) => ({ slot: r, position: r === 0 ? 1 : 0x400 | (r << 4) }));
  return { players, roles, subsLeft: o.subsLeft == null ? 3 : o.subsLeft, gkSubs: o.gkSubs || 0, squadSize: n,
    linesOff: 0, noSubs: !!o.noSubs };
}

test('a swap is kept as the two role slots, in order, before the sub list; undo takes it back (008f1be0)', () => {
  const R = TM.subRules(team());
  assert.deepStrictEqual(R.substitute(3, 7), { ok: true, kind: 'swap' });
  const snap = R.snapshot();
  assert.ok(R.substitute(12, 3).ok);                    // 12 takes 3's role, which now has 7's position
  assert.ok(R.substitute(12, 9).ok);                    // and swaps with 9: roles 3 and 9
  assert.deepStrictEqual(R.commands(), [{ kind: 'swapRoles', slotA: 3, slotB: 7 }, { kind: 'swapRoles', slotA: 3, slotB: 9 },
    { kind: 'sub', off: 3, on: 12 }]);
  assert.deepStrictEqual(R.state.pos.slice(0, 10), [1, 0x410, 0x420, 0x490, 0x440, 0x450, 0x460, 0x430, 0x480, 0x470]);
  R.restore(snap);
  assert.deepStrictEqual(R.commands(), [{ kind: 'swapRoles', slotA: 3, slotB: 7 }]);
  // a man off the pitch and one on is a substitution, two off are nothing
  assert.strictEqual(R.substitute(13, 14).why, 'bench');
});

test('the model: a swap in the match goes out in the subList change, not as UI-only positions', () => {
  const R = TM.subRules(team());
  const ui = { players: [], bench: [] };
  for (let i = 0; i < 16; i++) (i < 11 ? ui.players : ui.bench).push({ id: 'p' + i, num: i + 1, name: 'P' + i, pos: i === 0 ? 'GK' : 'D' });
  const md = TM.create(ui, { inMatch: true, rules: R, indexOf: id => Number(id.slice(1)) });
  const r = md.drop('p2', 'p5');
  assert.deepStrictEqual([r.ok, r.kind], [true, 'swap']);
  assert.ok(md.modified());
  const ch = md.changes(0);
  assert.deepStrictEqual(ch, [{ type: 'subList', team: 0, commands: [{ kind: 'swapRoles', slotA: 2, slotB: 5 }] }]);
  assert.ok(md.undo());
  assert.deepStrictEqual(md.changes(0), []);
  // commands.js passes it on, and refuses a slot outside 0..10
  const C = require('../ui/commands.js');
  const st = { players: [{ index: 2 }, { index: 5 }] };
  assert.deepStrictEqual(C.fromChange(ch[0], st), [{ kind: 'swapRoles', slotA: 2, slotB: 5 }]);
  assert.strictEqual(C.fromChange({ type: 'subList', commands: [{ kind: 'swapRoles', slotA: 2, slotB: 11 }] }, st), null);
});

test('the injured keeper, no substitution left: an outfield man swapped into goal passes the keeper check; the keeper goes off', () => {
  const R = TM.subRules(team({ players: { 0: { injuredMin: 80, status: 4 } }, subsLeft: 0 }));
  assert.strictEqual(R.confirm().block.why, 'no_keeper');
  assert.ok(R.substitute(4, 0).ok);
  assert.strictEqual(R.keeper(), 4);
  assert.deepStrictEqual(R.confirm(), { ok: true, takenOff: [0] });
  assert.deepStrictEqual(R.commands(), [{ kind: 'swapRoles', slotA: 4, slotB: 0 }, { kind: 'takeOff', player: 0 }]);
});

test('the "no substitutions" byte (+0x1e, from MATCH +0x6c8 bit 17 clear): no substitution, a swap still goes', () => {
  const R = TM.subRules(team({ noSubs: true }));
  assert.strictEqual(R.allowed(), false);
  assert.strictEqual(R.substitute(12, 5).message, 'noMore');
  assert.deepStrictEqual(R.substitute(2, 5), { ok: true, kind: 'swap' });
});

test('008bc5f0: grid points equal on either byte; +0x34..+0x50 exact; +0x51 not looked at', () => {
  const a = new Uint8Array(0x52), b = new Uint8Array(0x52);
  for (let k = 4; k < 0x52; k++) a[k] = b[k] = k;
  assert.ok(MC.sameSlot(a, b));
  b[4] = 99;                                  // the x of the first point differs, its y is equal
  assert.ok(MC.sameSlot(a, b));
  b[5] = 99;                                  // both differ
  assert.ok(!MC.sameSlot(a, b));
  b[4] = 4; b[5] = 5;
  b[0x33] = 1;                                // the last point's y alone
  assert.ok(MC.sameSlot(a, b));
  for (const k of [0x34, 0x39, 0x3b, 0x47, 0x4b, 0x50]) { const c = b.slice(); c[k] ^= 1; assert.ok(!MC.sameSlot(a, c), k.toString(16)); }
  const c = b.slice(); c[0x51] ^= 1; c[0] ^= 1;
  assert.ok(MC.sameSlot(a, c));
});

test('007b2180: substitutes named by the rule byte (Champions League 0: 7, FA Cup 1: 5; 0x16 by side; past 0x17: 5)', () => {
  assert.strictEqual(MC.benchSize(0, 0), 7);
  assert.strictEqual(MC.benchSize(1, 1), 5);
  assert.strictEqual(MC.benchSize(0x13, 0), 0);
  assert.deepStrictEqual([MC.benchSize(0x16, 0), MC.benchSize(0x16, 1)], [9, 5]);
  assert.strictEqual(MC.benchSize(0x18, 0), 5);
  assert.strictEqual(MC.benchSize(-1, 0), 5);
});

// the records on a real kick-off (the FA Cup match of subs-match.test.js)
const B = path.join(__dirname, '../../copy/i1/p6s-b-920002');
const skip = !fs.existsSync(path.join(B, 'pre.json.gz')) && 'copy/i1/p6s-b-920002 missing (tools/match-oracle/play_verify.js)';

test('buildRecords: a swap is two kind 2 records (the slots exchanged); a swap back or of equal slots makes none; no count check on kind 4',
  { skip }, () => {
    const W = require('../io/match-world.js');
    const pre = W.readDoc(path.join(B, 'pre.json.gz'));
    const { m, match: mt } = W.buildFromPkm(pre, new Uint8Array(fs.readFileSync(path.join(__dirname, '../..', pre.pkm))));
    const g = m.u32(m.u32(mt + 0x88) + 0x444);
    const s2 = MC.readSlot(m, g, 2), s3 = MC.readSlot(m, g, 3);
    const recs = MC.buildRecords(m, mt, 0, 100, [{ kind: 'swapRoles', slotA: 2, slotB: 3 }]);
    assert.deepStrictEqual(recs.map(r => [r.kind, r.slot]), [[2, 2], [2, 3]]);
    assert.deepStrictEqual([...recs[0].tactics.subarray(4, 0x51)], [...s3.subarray(4, 0x51)]);
    assert.deepStrictEqual([...recs[1].tactics.subarray(4, 0x51)], [...s2.subarray(4, 0x51)]);
    assert.deepStrictEqual(MC.buildRecords(m, mt, 0, 100, [{ kind: 'swapRoles', slotA: 2, slotB: 3 }, { kind: 'swapRoles', slotA: 3, slotB: 2 }]), []);
    assert.throws(() => MC.buildRecords(m, mt, 0, 100, [{ kind: 'swapRoles', slotA: 2, slotB: 11 }]), /slots/);
    // +0xd48 at 0: the kind 4 is still made (005c02b0 has no check; R11)
    m.w8(g + 0xd48, 0);
    const r4 = MC.buildRecords(m, mt, 0, 100, [{ kind: 'sub', off: 4, on: 12 }]);
    assert.deepStrictEqual(r4.map(r => [r.kind, r.out, r.on]), [[4, 4, 12]]);
    // the bench size the build wrote is the rule's (008e97c0 -> 007b2180)
    for (const side of [0, 1]) assert.strictEqual(m.i8(m.u32(mt + 0x88 + 4 * side) + 0x564), 11 + MC.benchSize(m.i8(mt + 0x30), side));
    assert.strictEqual(MC.teamState(m, mt, 0).noSubs, false);
  });
