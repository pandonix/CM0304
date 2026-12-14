// P6-S: the original's substitution rules on the in-match tactics screen
// (tactics-model.js subRules; docs/substitutions.md). Each case names the
// branch of the original it covers (008f33e0 substitute, 008f1a80 the
// allowance, 005bdc60 the confirm checks, 005c02b0 the record order).
// The states are built in the shape match-commands.js teamState gives; the
// real-match checks are in src/test/subs-match.test.js and the Unicorn runs.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const TM = require('../ui/tactics-model.js');

// squad of n: 0..10 on the pitch in roles 0..10 (0 the keeper), the rest on the bench
function team(o) {
  o = o || {};
  const n = o.n || 16;
  const players = [];
  for (let i = 0; i < n; i++) {
    players.push(Object.assign({ index: i, role: i < 11 ? i : -1, status: i < 11 ? 1 : 8, offMin: 0, onMin: 0, injuredMin: 0, redMin: 0,
      keeper: i === 0 || (o.keepers || []).includes(i) }, (o.players || {})[i] || {}));
  }
  const roles = Array.from({ length: 11 }, (_, r) => ({ slot: r, position: r === 0 ? 1 : 0x400 }));
  return { players, roles, subsLeft: o.subsLeft == null ? 3 : o.subsLeft, gkSubs: o.gkSubs || 0, squadSize: n,
    linesOff: players.filter(p => p.offMin).length };
}

test('an ordinary substitution: the bench man takes the role, one entry, a kind-4 command (008f33e0, 005c02b0)', () => {
  const R = TM.subRules(team());
  const r = R.substitute(12, 5);              // bench 12 dragged onto starter 5
  assert.deepStrictEqual([r.ok, r.kind, r.message], [true, 'sub', null]);
  assert.strictEqual(R.state.role[12], 5);
  assert.strictEqual(R.state.role[5], -1);
  assert.deepStrictEqual(R.commands(), [{ kind: 'sub', off: 5, on: 12 }]);
  // the other direction is the same substitution
  const R2 = TM.subRules(team());
  assert.ok(R2.substitute(5, 12).ok);
  assert.deepStrictEqual(R2.commands(), [{ kind: 'sub', off: 5, on: 12 }]);
});

test('the limit: +0xd48 subs in one edit, the next is refused with the original box (008f1a80, 008f37bd)', () => {
  const R = TM.subRules(team({ subsLeft: 3 }));
  assert.ok(R.substitute(11, 1).ok && R.substitute(12, 2).ok && R.substitute(13, 3).ok);
  assert.strictEqual(R.allowed(), false);
  const r = R.substitute(14, 4);
  assert.deepStrictEqual([r.ok, r.message], [false, 'noMore']);
  assert.strictEqual(R.state.role[14], -1);
  assert.strictEqual(R.commands().length, 3);
  // none left at the stop (+0xd48 already 0)
  const R0 = TM.subRules(team({ subsLeft: 0 }));
  assert.deepStrictEqual([R0.substitute(11, 1).ok, R0.substitute(11, 1).message], [false, 'noMore']);
  // +0xd48 is a signed byte on the screen: 255 is -1, no substitution
  assert.strictEqual(TM.subRules(team({ subsLeft: 255 })).allowed(), false);
});

test('the bench runs out: earlier replaced men (+0x1d lines) count against the named bench (008f1a00)', () => {
  // squad 14: a bench of 3; two men replaced earlier; one more allowed, then none although +0xd48 is 5
  const t = team({ n: 14, subsLeft: 5, players: { 1: { offMin: 20, role: -1, status: 3 }, 2: { offMin: 30, role: -1, status: 3 },
    11: { onMin: 20, role: 1 }, 12: { onMin: 30, role: 2 } } });
  const R = TM.subRules(t);
  assert.ok(R.substitute(13, 3).ok);
  assert.strictEqual(R.allowed(), false);
});

test('men who cannot be used: sent off, replaced earlier, injured off the pitch (008f2590, 008f2630, 008f24e0)', () => {
  const t = team({ players: { 4: { redMin: 30, role: -1, status: 2 }, 6: { offMin: 40, role: -1, status: 3 }, 15: { onMin: 40, role: 6 },
    14: { injuredMin: 10 } } });
  const R = TM.subRules(t);
  assert.strictEqual(R.substitute(11, 4).ok, false, 'a sent-off man cannot be replaced');
  assert.strictEqual(R.substitute(4, 11).ok, false);
  assert.strictEqual(R.substitute(4, 3).ok, false, 'nor moved');
  assert.strictEqual(R.substitute(6, 3).ok, false, 'a replaced man cannot come back');
  assert.strictEqual(R.substitute(14, 3).ok, false, 'an injured bench man cannot come on');
  assert.strictEqual(R.substitute(11, 12).ok, false, 'two bench men');
  assert.strictEqual(R.commands().length, 0);
  assert.strictEqual(R.substitute(15, 11).ok, true, 'the man who came on can go off');
});

test('an injured man on the pitch can be replaced (008f24e0 only bars him off the pitch)', () => {
  const R = TM.subRules(team({ players: { 7: { injuredMin: 33, status: 4 } } }));
  assert.ok(R.substitute(11, 7).ok);
  assert.deepStrictEqual(R.commands(), [{ kind: 'sub', off: 7, on: 11 }]);
  assert.deepStrictEqual(R.confirm(), { ok: true, takenOff: [] });
});

test('a newcomer of this edit replaced again: one entry, the first man off (008f1900); the count is taken before', () => {
  const R = TM.subRules(team({ subsLeft: 2 }));
  assert.ok(R.substitute(11, 5).ok);
  assert.ok(R.substitute(12, 11).ok);         // 12 for the newcomer 11
  assert.deepStrictEqual(R.commands(), [{ kind: 'sub', off: 5, on: 12 }]);
  assert.strictEqual(R.state.role[12], 5);
  assert.strictEqual(R.state.role[11], -1);
  // 11 never played: his entry is gone, so he is a bench man again
  assert.strictEqual(R.status(11).replaced, false);
  // a man taken off in this edit (an entry's off) cannot come back (008f1af0)
  assert.strictEqual(R.substitute(5, 12).ok, false);
  // with one left the re-substitution is refused before the merge
  const R1 = TM.subRules(team({ subsLeft: 1 }));
  assert.ok(R1.substitute(11, 5).ok);
  assert.strictEqual(R1.substitute(12, 11).message, 'noMore');
});

test('the freed entry is reused first: list order (008f1410)', () => {
  const R = TM.subRules(team({ subsLeft: 3 }));
  R.substitute(11, 1);                        // entry 0
  R.substitute(12, 2);                        // entry 1
  R.substitute(13, 11);                       // entry 0 freed, 13 for 1 -> entry 0
  assert.deepStrictEqual(R.commands(), [{ kind: 'sub', off: 1, on: 13 }, { kind: 'sub', off: 2, on: 12 }]);
});

test('two men on the pitch swap their role slots (008f1be0 -> 008c14d0): the keeper check follows', () => {
  const R = TM.subRules(team({ players: { 0: { injuredMin: 50, status: 4 } }, subsLeft: 0 }));
  assert.strictEqual(R.confirm().block.why, 'no_keeper');
  const r = R.substitute(0, 9);               // the injured keeper and number 9 change places
  assert.deepStrictEqual([r.ok, r.kind], [true, 'swap']);
  assert.strictEqual(R.keeper(), 9);
  const c = R.confirm();
  assert.deepStrictEqual(c, { ok: true, takenOff: [0] });
  // P6-SW: the swap goes to the engine as the two role slots (kind 2), before the list
  assert.deepStrictEqual(R.commands(), [{ kind: 'swapRoles', slotA: 0, slotB: 9 }, { kind: 'takeOff', player: 0 }]);
});

test('confirm: injured men with a substitution left keep the screen; with none they go off (005bdc60, 008f38b0)', () => {
  const inj = { 8: { injuredMin: 61, status: 4 } };
  assert.strictEqual(TM.subRules(team({ players: inj })).confirm().block.why, 'injured');
  const R0 = TM.subRules(team({ players: inj, subsLeft: 0 }));
  assert.deepStrictEqual(R0.confirm(), { ok: true, takenOff: [8] });
  assert.deepStrictEqual(R0.commands(), [{ kind: 'takeOff', player: 8 }]);
  // the last substitution used in this edit on another man: he goes off too
  const R1 = TM.subRules(team({ players: inj, subsLeft: 1 }));
  assert.ok(R1.substitute(11, 3).ok);
  assert.deepStrictEqual(R1.confirm(), { ok: true, takenOff: [8] });
  assert.deepStrictEqual(R1.commands(), [{ kind: 'sub', off: 3, on: 11 }, { kind: 'takeOff', player: 8 }]);
  // an injured man taken off at an earlier stop (+0x20, no +0x1d, off the
  // pitch) still counts as not dealt with (008f3950 does not look at the role)
  const t = team({ players: { 8: { injuredMin: 61, status: 5, role: -1 } }, subsLeft: 1 });
  assert.strictEqual(TM.subRules(t).confirm().block.why, 'injured');
  // with none left he is not taken off again: only men still on get an entry (008f38b0)
  const t0 = team({ players: { 8: { injuredMin: 61, status: 5, role: -1 } }, subsLeft: 0 });
  assert.deepStrictEqual(TM.subRules(t0).confirm(), { ok: true, takenOff: [] });
});

test('the keeper replaced by a bench man passes the keeper check; the keeper taken off fails it (008f2720)', () => {
  const t = team({ players: { 0: { injuredMin: 12, status: 4 } }, keepers: [15] });
  const R = TM.subRules(t);
  assert.ok(R.substitute(15, 0).ok);
  assert.strictEqual(R.keeper(), 15);
  assert.deepStrictEqual(R.confirm(), { ok: true, takenOff: [] });
  const R0 = TM.subRules(Object.assign(team({ players: { 0: { injuredMin: 12, status: 4 } } }), { subsLeft: 0 }));
  assert.strictEqual(R0.confirm().block.why, 'no_keeper');
});

test('extra keeper substitutions (+0xd49): a keeper comes on and uses one; an outfield man gets the box and still comes on (008f366b..008f36ee)', () => {
  const t = team({ subsLeft: 0, gkSubs: 1, keepers: [15] });
  const R = TM.subRules(t);
  const r1 = R.substitute(15, 0);
  assert.deepStrictEqual([r1.ok, r1.message, R.state.gk], [true, null, 0]);
  assert.strictEqual(R.substitute(14, 3).message, 'noMore');
  const R2 = TM.subRules(team({ subsLeft: 0, gkSubs: 1 }));
  const r2 = R2.substitute(14, 3);
  assert.deepStrictEqual([r2.ok, r2.message, R2.state.gk], [true, 'outfield', 1]);
  // with an ordinary one left a keeper still uses the extra one (008f379b)
  const R3 = TM.subRules(team({ subsLeft: 3, gkSubs: 1, keepers: [15] }));
  R3.substitute(15, 0);
  assert.strictEqual(R3.state.gk, 0);
});

test('undo: snapshot and restore give back the edit', () => {
  const R = TM.subRules(team());
  const s0 = R.snapshot();
  R.substitute(11, 5);
  R.restore(s0);
  assert.strictEqual(R.commands().length, 0);
  assert.strictEqual(R.state.role[5], 5);
});

test('the tactics model with the rules: list in squad order, drags through 008f33e0, subList change, confirm, cancel (P6-S)', () => {
  const ts = team({ subsLeft: 1, players: { 4: { redMin: 30, role: -1, status: 2 }, 7: { injuredMin: 50, status: 4 } } });
  const people = ts.players.map(p => ({ id: 'p' + p.index, num: p.index + 1, name: 'N' + p.index, pos: p.index === 0 ? 'GK' : '' }));
  const teamUi = { players: people.slice(0, 11), bench: people.slice(11), squad: people };
  const rules = TM.subRules(ts);
  const md = TM.create(teamUi, { inMatch: true, rules, indexOf: id => Number(id.slice(1)) });
  assert.strictEqual(Object.keys(md.state.place).length, 10, 'the sent-off man has no place');
  assert.strictEqual(md.row('p4').status, 'sent');
  assert.ok(md.row('p4').unavailable);
  assert.ok(md.row('p7').injured);
  assert.strictEqual(md.subsLeft(), 1);
  // the injured man still on and a substitution left: the screen stays
  assert.strictEqual(md.confirmCheck().block.why, 'injured');
  assert.strictEqual(md.drop('p11', 'p4').ok, false);
  const r = md.drop('p12', 'p7');
  assert.deepStrictEqual([r.ok, r.kind], [true, 'substitution']);
  assert.ok(md.state.place.p12 && !md.state.place.p7);
  assert.deepStrictEqual([md.row('p7').status, md.row('p12').status], ['off', 'on']);
  assert.strictEqual(md.drop('p13', 'p3').message, 'noMore');
  assert.deepStrictEqual(md.confirmCheck(), { ok: true, takenOff: [] });
  assert.deepStrictEqual(md.changes(1), [{ type: 'subList', team: 1, commands: [{ kind: 'sub', off: 7, on: 12 }] }]);
  // undo, then cancel back to the start
  assert.ok(md.undo());
  assert.strictEqual(md.rules.commands().length, 0);
  assert.ok(md.state.place.p7);
  md.drop('p12', 'p7');
  md.reset();
  assert.strictEqual(md.modified(), false);
  // with no substitution left the injured man is taken off on leaving
  const r0 = TM.subRules(team({ subsLeft: 0, players: { 7: { injuredMin: 50, status: 4 } } }));
  const md0 = TM.create(teamUi, { inMatch: true, rules: r0, indexOf: id => Number(id.slice(1)) });
  assert.deepStrictEqual(md0.confirmCheck(), { ok: true, takenOff: [7] });
  assert.ok(!md0.state.place.p7);
  assert.deepStrictEqual(md0.changes(1), [{ type: 'subList', team: 1, commands: [{ kind: 'takeOff', player: 7 }] }]);
});

test('commands.js takes the subList change into the held batch as squad-index commands (P6-S)', () => {
  const C = require('../ui/commands.js');
  const st = { players: [{ index: 3, uid: 30 }, { index: 12, uid: 120 }, { index: 7, uid: 70 }] };
  const cmds = [{ kind: 'sub', off: 3, on: 12 }, { kind: 'takeOff', player: 7 }];
  assert.deepStrictEqual(C.fromChange({ type: 'subList', commands: cmds }, st), cmds);
  assert.strictEqual(C.fromChange({ type: 'subList', commands: [{ kind: 'sub', off: 3, on: 99 }] }, st), null);
  assert.ok(C.supports('subList'));
});

test('the boxes\' texts come from the .ltf by string number (play-gen.js; nothing of the original kept in the repository)', {
  skip: !require('node:fs').existsSync(require('node:path').join(__dirname, '../../copy/ui-build/play-data.js')) && 'run node src/ui/play-gen.js (needs copy/)' }, () => {
  const fs = require('node:fs'), path = require('node:path');
  const PT = require('../ui/play-text.js');
  for (const k of Object.values(TM.SUB_MSG)) assert.ok(PT.LTF_IDS[k], k + ' has an .ltf number');
  const s = fs.readFileSync(path.join(__dirname, '../../copy/ui-build/play-data.js'), 'utf8');
  const d = JSON.parse(s.slice(s.indexOf('= ') + 2).replace(/;\s*$/, ''));
  for (const [k, id] of Object.entries(PT.LTF_IDS)) assert.ok(d.lang['#' + id], k + ': string ' + id + ' in the .ltf');
  PT.install(d.lang);
  for (const [k, id] of Object.entries(PT.LTF_IDS)) assert.strictEqual(PT.t(k), d.lang['#' + id].trim(), k + ' is the original\'s text');
  // P6-LOOK: the boxes' one button is panels/dialog.xml's "OK", by its English key
  assert.ok(d.lang.OK, 'the .ltf has OK');
  assert.strictEqual(PT.t('OK'), d.lang.OK.trim());
  PT.install({});
});
