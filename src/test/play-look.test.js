// P6-LOOK: the pure parts of the tactics screen's look (tactics-model.js):
// the icon of a list row (005c4e30 / 00592f50), the pitch label, the
// captain tag (008f3070, 008f31f0), the rating and condition columns
// (005c2850), and the fields match-commands.js teamState reads for them.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const TM = require('../ui/tactics-model.js');

test('row icon: the fill\'s order (sent off, taken off, injured, knock, booked, brought on)', () => {
  const I = f => TM.rowIcon(Object.assign({ sentOff: false, booked: false, subOff: false, injured: false, knock: false, subOn: false }, f));
  assert.strictEqual(I({}), null);
  assert.strictEqual(I({ sentOff: true }), 'red_card');
  assert.strictEqual(I({ sentOff: true, booked: true }), 'two_yellows');
  assert.strictEqual(I({ sentOff: true, subOff: true, injured: true }), 'red_card');
  assert.strictEqual(I({ subOff: true, injured: true, booked: true }), 'sub_off');
  assert.strictEqual(I({ injured: true, booked: true, subOn: true }), 'injured');
  assert.strictEqual(I({ knock: true, booked: true }), 'slightly injured');
  assert.strictEqual(I({ booked: true, subOn: true }), 'yellow_card');
  assert.strictEqual(I({ subOn: true }), 'sub_on');
});

test('pitch label: "Surname, I" from the person (+0x7a4), else made from the name', () => {
  assert.strictEqual(TM.initialName({ initialName: 'Dove, Q', surname: 'Dove', name: 'Quinn Ray Dove' }), 'Dove, Q');
  assert.strictEqual(TM.initialName({ surname: 'Marsh', name: 'Tom Marsh' }), 'Marsh, T');
  assert.strictEqual(TM.initialName({ surname: 'Oak', name: 'Oak' }), 'Oak');
  assert.strictEqual(TM.initialName({ name: 'Ash' }), 'Ash');
});

// a held state in teamState's shape: 11 on (roles 0..10), 5 on the bench
function state(o) {
  o = o || {};
  const players = [];
  for (let i = 0; i < 16; i++) players.push({ index: i, role: i < 11 ? i : -1, offMin: 0, onMin: 0, injuredMin: 0, redMin: 0, keeper: i === 0,
    status: i < 11 ? 1 : 8, booked: 0, knock: 0, rating: 5 + (i % 3), condition: 100 - i, pid: 1000 + i });
  (o.edit || (() => {}))(players);
  return { players, roles: Array.from({ length: 11 }, (_, k) => ({ position: k === 0 ? 1 : 2 })), subsLeft: 3, gkSubs: 0, squadSize: 16,
    linesOff: 0, captainIndex: o.captainIndex == null ? 4 : o.captainIndex, captainList: o.list || [] };
}

test('captain: list 7 first, else the captain id while on, else the first row on the pitch (moved to the end of list 7)', () => {
  // no list: +0x8e4's man (index 4)
  let R = TM.subRules(state());
  assert.strictEqual(R.captain(), 4);
  // he goes off: nobody in list 7, the id is off: the first row on (index 0)
  assert.ok(R.substitute(11, 4).ok);
  assert.strictEqual(R.captain(), 0);
  assert.strictEqual(R.state.capId, 1000);
  assert.deepStrictEqual(R.state.capList, [1000]);
  // undo puts the first captain back
  R = TM.subRules(state());
  const snap = R.snapshot();
  R.substitute(11, 4);
  R.restore(snap);
  assert.strictEqual(R.captain(), 4);
  // list 7: its first man with a role wins over +0x8e4, at the start
  R = TM.subRules(state({ list: [1012, 1007, 1003] }));
  assert.strictEqual(R.captain(), 7);
  assert.strictEqual(R.state.capId, 1007);
  // 7 off: the next of the list (3); the man brought on for 7 is not in it
  assert.ok(R.substitute(13, 7).ok);
  assert.strictEqual(R.captain(), 3);
  // the list's first (12, on the bench) brought on: he is captain now
  R = TM.subRules(state({ list: [1012, 1007] }));
  assert.ok(R.substitute(12, 9).ok);
  assert.strictEqual(R.captain(), 12);
});

test('row status: rating only for men who have played, condition for all; arrows; bookings; a knock', () => {
  const R = TM.subRules(state({ edit: ps => {
    ps[2].booked = 1; ps[3].knock = 12; ps[6].injuredMin = 30; ps[6].knock = 60;
    ps[9].redMin = 40; ps[9].booked = 1; ps[9].role = -1; ps[10].redMin = 41; ps[10].role = -1;
    ps[14].onMin = 20; ps[14].role = 8; ps[8].role = -1; ps[8].offMin = 20;
  } }));
  assert.ok(R.substitute(11, 1).ok);
  const S = i => R.status(i);
  assert.strictEqual(S(0).icon, null);
  assert.strictEqual(S(1).icon, 'sub_off');
  assert.strictEqual(S(11).icon, 'sub_on');
  assert.strictEqual(S(2).icon, 'yellow_card');
  assert.strictEqual(S(3).icon, 'slightly injured');
  assert.strictEqual(S(6).icon, 'injured');
  assert.strictEqual(S(9).icon, 'two_yellows');
  assert.strictEqual(S(10).icon, 'red_card');
  assert.strictEqual(S(8).icon, 'sub_off');          // replaced at an earlier stop (+0x1d)
  assert.strictEqual(S(14).icon, 'sub_on');          // came on at an earlier stop (+0x1f)
  // rating: on the pitch or replaced; none for the bench and the sent off
  assert.strictEqual(S(1).rating, 6);
  assert.strictEqual(S(11).rating, 7);
  assert.strictEqual(S(8).rating, 7);
  assert.strictEqual(S(12).rating, null);
  assert.strictEqual(S(10).rating, null);
  for (let i = 0; i < 16; i++) assert.strictEqual(S(i).condition, 100 - i);
});

test('model view and captain row: the man going off loses the tag at once', () => {
  const squad = [];
  for (let i = 0; i < 16; i++) squad.push({ id: 'p' + i, num: i + 1, name: 'A B' + i, surname: 'B' + i });
  const team = { players: squad.slice(0, 11), bench: squad.slice(11), squad };
  const rules = TM.subRules(state());
  const m = TM.create(team, { inMatch: true, rules, indexOf: id => +id.slice(1) });
  assert.ok(!m.modified(), 'opening unmodified');
  assert.strictEqual(m.captainRow(), 'p4');
  assert.strictEqual(m.view('p12').rating, null);
  assert.strictEqual(m.view('p12').on, false);
  assert.ok(m.drop('p11', 'p4').ok);
  assert.strictEqual(m.captainRow(), 'p0');
  assert.strictEqual(m.view('p4').icon, 'sub_off');
  assert.strictEqual(m.view('p4').on, false);
  assert.strictEqual(m.view('p11').on, true);
  assert.ok(m.undo());
  assert.strictEqual(m.captainRow(), 'p4');
  // without the rules (before kick-off): the page's captain, else the first on
  const m2 = TM.create(team, {});
  assert.strictEqual(m2.captainRow(), 'p0');
  squad[3].captain = true;
  assert.strictEqual(TM.create(team, {}).captainRow(), 'p3');
  assert.strictEqual(TM.create(team, {}).state.rows[1].pitchName, 'B1, A');
});

const A = path.join(__dirname, '..', '..', 'copy/i1/p6s-a-920001');
test('teamState: the list\'s fields at the a2 stop (tactic name, captain, condition by 008c1bc0, ratings)', {
  skip: !fs.existsSync(path.join(A, 'pre.json.gz')) && 'copy/i1/p6s-a-920001 missing' }, () => {
  const W = require('../io/match-world.js');
  const MC = require('../io/match-commands.js');
  const FD = require('../ui/frame-driver.js');
  const pre = W.readDoc(path.join(A, 'pre.json.gz'));
  const B = W.buildFromPkm(pre, new Uint8Array(fs.readFileSync(path.join(__dirname, '..', '..', pre.pkm))));
  const m = B.m, mt = B.match;
  let st = null;
  for (let v = 1; v === 1;) {
    v = W.playTick(m, mt);
    const s = MC.stopAfterStep(m, mt);
    if (s && s.haltsWaiting && s.down[1]) { st = MC.teamState(m, mt, 1); break; }
  }
  assert.ok(st, 'the stop');
  assert.ok(st.tacticName.length > 0, 'a tactic name');
  assert.ok(st.captainIndex >= 0 && st.captainIndex < 11);
  assert.ok(Array.isArray(st.captainList));
  const t = m.u32(mt + 0x88 + 4);
  for (const p of st.players) {
    const L = m.u32(m.u32(t + 0x4cc + 4 * p.index) + 0xc60);
    assert.strictEqual(p.condition, FD.condition(m.u8(L + 0xd)));
    assert.ok(p.condition >= 1 && p.condition <= 100);
    assert.ok(p.pid > 0);
  }
  const R = TM.subRules(st);
  assert.strictEqual(R.captain(), st.captainIndex, 'list 7 empty: +0x8e4\'s man');
  assert.strictEqual(R.status(10).icon, 'injured');
  for (let i = 11; i < st.players.length; i++) assert.strictEqual(R.status(i).rating, null, 'no rating for the bench');
});
