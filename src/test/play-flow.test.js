// P6-FLOW: the in-match tactics flow (docs/substitutions.md §8). The body of
// the "Return to match?" box as 0095c470 builds it (tactics-model.js
// returnText / joinReturnText), the screen model's inputs to it, the
// captain effect of a man taken off (008f38b0), and the strings by .ltf
// number. Expected original texts are read from copy/ (the .ltf), never kept here.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const TM = require('../ui/tactics-model.js');
const PT = require('../ui/play-text.js');

const ROOT = path.join(__dirname, '..', '..');
const LTF = path.join(ROOT, 'copy', 'CM0304-MC', 'data', 'languages', 'Chinese (Simplified).ltf');
const DATA = path.join(ROOT, 'copy', 'ui-build', 'play-data.js');

const names = ['GK0', 'D1', 'D2', 'D3', 'D4', 'M5', 'M6', 'M7', 'M8', 'F9', 'F10', 'S11', 'S12', 'S13', 'S14', 'S15'];
const empty = () => Array.from({ length: 11 }, () => ({ on: -1, off: -1 }));
function input(o) {
  const table = empty();
  (o.subs || []).forEach((e, k) => { table[k] = e; });
  return Object.assign({ table, name: i => names[i], capNow: 4, capOld: 4, first: 0, capName: i => names[i],
    list7Changed: false, setPiecesChanged: false, tacticsChanged: false }, o, { table });
}
// a stand-in t: the key and its fields, so the joining can be checked exactly
const tk = (k, v) => k + (v && v.persons ? '(' + v.persons.join('|') + ')' : '') + (v && v.n1 ? '[' + v.n1 + ']' : '');

test('0095c470: one, two, three substitutions, the names in table order (on, off)', () => {
  let r = TM.returnText(input({ subs: [{ on: 12, off: 5 }] }));
  assert.deepStrictEqual([r.changed, r.pieces], [true, [{ key: 'ret_sub1', persons: ['S12', 'M5'] }]]);
  r = TM.returnText(input({ subs: [{ on: 12, off: 5 }, { on: 11, off: 9 }] }));
  assert.deepStrictEqual(r.pieces, [{ key: 'ret_sub2', persons: ['S12', 'M5', 'S11', 'F9'] }]);
  r = TM.returnText(input({ subs: [{ on: 12, off: 5 }, { on: 11, off: 9 }, { on: 13, off: 2 }] }));
  assert.deepStrictEqual(r.pieces, [{ key: 'ret_sub3', persons: ['S12', 'M5', 'S11', 'F9', 'S13', 'D2'] }]);
});

test('0095c470: four or more: the count sentence with the number (no names)', () => {
  const subs = [{ on: 11, off: 1 }, { on: 12, off: 2 }, { on: 13, off: 3 }, { on: 14, off: 4 }];
  const r = TM.returnText(input({ subs }));
  assert.deepStrictEqual(r.pieces, [{ key: 'ret_subs_n', persons: [], n: 4 }]);
  assert.strictEqual(TM.joinReturnText(r, tk).split('\n')[0], 'ret_subs_n()[num_4]');
  // over the words the .ltf has: digits (0097efd0)
  assert.strictEqual(TM.joinReturnText({ pieces: [{ key: 'ret_subs_n', persons: [], n: 12 }] }, tk).split('\n')[0], 'ret_subs_n()[12]');
});

test('0095c470: a man taken off with nobody is not counted; the names come from the first entries by position', () => {
  // only a man taken off: no substitution sentence, nothing changed
  let r = TM.returnText(input({ subs: [{ on: -1, off: 7 }] }));
  assert.deepStrictEqual([r.changed, r.pieces], [false, []]);
  // a taken-off entry before a substitution: count 1, entry 0 read: its man on
  // has no person, so the fields stay unset
  r = TM.returnText(input({ subs: [{ on: -1, off: 7 }, { on: 12, off: 5 }] }));
  assert.deepStrictEqual(r.pieces, [{ key: 'ret_sub1', persons: [] }]);
  // a man on whose person is not found leaves both of his fields
  r = TM.returnText(Object.assign(input({ subs: [{ on: 12, off: 5 }] }), { name: i => (i === 12 ? null : names[i]) }));
  assert.deepStrictEqual(r.pieces, [{ key: 'ret_sub1', persons: [] }]);
});

test('0095c470: captain none (and the side effect), captain changed', () => {
  let r = TM.returnText(input({ capNow: -1 }));
  assert.deepStrictEqual([r.changed, r.pieces, r.captainSet], [true, [{ key: 'ret_capt_none', persons: ['GK0'] }], 0]);
  r = TM.returnText(input({ capNow: 6 }));
  assert.deepStrictEqual([r.pieces, r.captainSet], [[{ key: 'ret_capt', persons: ['M6'] }], null]);
});

test('0095c470: list 7 before the set piece takers; the TACTICS compare only into an empty text', () => {
  let r = TM.returnText(input({ list7Changed: true, setPiecesChanged: true }));
  assert.deepStrictEqual(r.pieces.map(p => p.key), ['ret_tactics']);
  r = TM.returnText(input({ setPiecesChanged: true }));
  assert.deepStrictEqual(r.pieces.map(p => p.key), ['ret_set_pieces']);
  r = TM.returnText(input({ tacticsChanged: true }));
  assert.deepStrictEqual([r.changed, r.pieces.map(p => p.key)], [true, ['ret_tactics']]);
  // §16 017: a substitution and a mentality change in one visit: only the substitution
  r = TM.returnText(input({ subs: [{ on: 12, off: 5 }], tacticsChanged: true }));
  assert.deepStrictEqual(r.pieces.map(p => p.key), ['ret_sub1']);
  // a new captain and the TACTICS: only the captain
  r = TM.returnText(input({ capNow: 6, tacticsChanged: true }));
  assert.deepStrictEqual(r.pieces.map(p => p.key), ['ret_capt']);
  // nothing: no box
  assert.strictEqual(TM.returnText(input({})).changed, false);
});

test('0095c470 joining: "\\n\\n " between sentences, then "\\n\\n" and the question (005bdc60)', () => {
  const r = TM.returnText(input({ subs: [{ on: 12, off: 5 }], capNow: 6, list7Changed: true }));
  assert.strictEqual(TM.joinReturnText(r, tk),
    'ret_sub1(S12|M5)\n\n ret_capt(M6)\n\n ret_tactics()\n\nDo you want to keep these changes and return to the match?');
});

// squad of 16 in the shape of match-commands.js teamState
function state(o) {
  o = o || {};
  const players = [];
  for (let i = 0; i < 16; i++) players.push(Object.assign({ index: i, role: i < 11 ? i : -1, status: i < 11 ? 1 : 8, offMin: 0, onMin: 0,
    injuredMin: 0, redMin: 0, keeper: i === 0, pid: 1000 + i }, (o.players || {})[i] || {}));
  return { players, roles: Array.from({ length: 11 }, (_, r) => ({ slot: r, position: r === 0 ? 1 : 0x400 })), subsLeft: o.subsLeft == null ? 3 : o.subsLeft,
    gkSubs: 0, squadSize: 16, linesOff: 0, captainIndex: o.captainIndex == null ? 4 : o.captainIndex, captainList: [] };
}
function model(st) {
  const squad = names.map((n, i) => ({ id: 'p' + i, num: i + 1, name: n, pos: i === 0 ? 'GK' : '' }));
  const team = { players: squad.slice(0, 11), bench: squad.slice(11), squad };
  return TM.create(team, { inMatch: true, rules: TM.subRules(st), indexOf: id => +id.slice(1) });
}

test('model: a substitution and a team instruction change in one visit say only the substitution (§16 017)', () => {
  const m = model(state());
  assert.strictEqual(m.returnInfo().changed, false, 'nothing yet');
  assert.ok(m.drop('p12', 'p5').ok);
  assert.ok(m.setInstruction('instructions', 'ctme', '24'));
  const r = m.returnInfo();
  assert.deepStrictEqual(r.pieces, [{ key: 'ret_sub1', persons: ['S12', 'M5'] }]);
  // the instruction alone: the tactics sentence
  const m2 = model(state());
  m2.setInstruction('instructions', 'ctme', '24');
  assert.deepStrictEqual(m2.returnInfo().pieces.map(p => p.key), ['ret_tactics']);
  // two men on the pitch swapped (the role slots of the TACTICS differ)
  const m3 = model(Object.assign(state(), { roles: Array.from({ length: 11 }, (_, r) => ({ slot: r, position: r === 0 ? 1 : 0x400 + r })) }));
  assert.strictEqual(m3.drop('p2', 'p3').kind, 'swap');
  assert.deepStrictEqual(m3.returnInfo().pieces.map(p => p.key), ['ret_tactics']);
});

test('model: the captain replaced: the new captain (list fill, 008f31f0) and list 7 changed', () => {
  const m = model(state({ captainIndex: 4 }));
  assert.ok(m.drop('p12', 'p4').ok);
  const r = m.returnInfo();
  assert.deepStrictEqual(r.pieces, [{ key: 'ret_sub1', persons: ['S12', 'D4'] }, { key: 'ret_capt', persons: ['GK0'] }, { key: 'ret_tactics', persons: [] }]);
});

test('model: the captain injured and taken off with nobody (008f38b0 clears +0xec): "no captain", squad index 0 made captain', () => {
  const st = state({ subsLeft: 0, captainIndex: 4, players: { 4: { injuredMin: 50, status: 4 } } });
  const m = model(st);
  assert.deepStrictEqual(m.confirmCheck(), { ok: true, takenOff: [4] });
  assert.strictEqual(m.rules.state.capId, -1);
  const r = m.returnInfo();
  assert.deepStrictEqual(r.pieces, [{ key: 'ret_capt_none', persons: ['GK0'] }]);
  assert.strictEqual(m.rules.state.capId, 1000, 'the copy\'s +0xc4 is now the person of squad index 0');
  // another man injured and taken off: no sentence, no box (the page still sends him)
  const m2 = model(state({ subsLeft: 0, captainIndex: 4, players: { 7: { injuredMin: 50, status: 4 } } }));
  assert.deepStrictEqual(m2.confirmCheck().takenOff, [7]);
  assert.strictEqual(m2.returnInfo().changed, false);
  assert.ok(m2.modified());
});

test('model without the rules (mock driver): the page\'s substitutions as the table', () => {
  const squad = names.map((n, i) => ({ id: 'p' + i, num: i + 1, name: n }));
  const team = { players: squad.slice(0, 11), bench: squad.slice(11), squad };
  const m = TM.create(team, { inMatch: true, subsLeft: 3 });
  assert.ok(m.drop('p11', 'p9').ok);
  assert.deepStrictEqual(m.returnInfo().pieces, [{ key: 'ret_sub1', persons: ['S11', 'F9'] }]);
});

// the .ltf line of a string number (copy/, read at test time)
function ltfLine(id) {
  const buf = fs.readFileSync(LTF);
  const text = buf.toString('utf16le').replace(/^﻿/, '');
  const m = new RegExp('^STR-' + id + ': ?(.*)$', 'm').exec(text);
  return m ? m[1].replace(/\r$/, '') : null;
}
function ltfKey(key) {
  const text = fs.readFileSync(LTF).toString('utf16le');
  const i = text.indexOf('\nKEY: ' + key + '\r\n');
  if (i < 0) return null;
  return /^STR-\d+: ?(.*)$/m.exec(text.slice(i + 1).split('\n')[1])[1].replace(/\r$/, '');
}
const haveText = fs.existsSync(LTF) && fs.existsSync(DATA);

test('texts: the box from the .ltf by number: §16 017 (one substitution + the question)', { skip: !haveText && 'needs copy/ and play-gen.js output' }, () => {
  const s = fs.readFileSync(DATA, 'utf8');
  const d = JSON.parse(s.slice(s.indexOf('= ') + 2).replace(/;\s*$/, ''));
  PT.install(d.lang);
  try {
    const ids = { ret_sub1: 9332, ret_sub2: 9752, ret_sub3: 9753, ret_subs_n: 9331, ret_capt_none: 9335, ret_capt: 9336, ret_tactics: 11764, ret_set_pieces: 9337 };
    for (const [k, id] of Object.entries(ids)) assert.strictEqual(PT.LTF_IDS[k], id, k);
    const r = TM.returnText(input({ subs: [{ on: 12, off: 5 }] }));
    const want = ltfLine(9332).replace('<%person#1>', 'S12').replace('<%person#2>', 'M5').trim() + '\n\n' + ltfLine(11777).trim();
    assert.strictEqual(TM.joinReturnText(r, PT.t), want);
    // three: six names in order
    const r3 = TM.returnText(input({ subs: [{ on: 12, off: 5 }, { on: 11, off: 9 }, { on: 13, off: 2 }] }));
    let w3 = ltfLine(9753);
    ['S12', 'M5', 'S11', 'F9', 'S13', 'D2'].forEach((n, k) => { w3 = w3.replace('<%person#' + (k + 1) + '>', n); });
    assert.strictEqual(TM.joinReturnText(r3, PT.t).split('\n')[0], w3.trim());
    // four: the number word of the .ltf ("four", 5884)
    const r4 = TM.returnText(input({ subs: [{ on: 11, off: 1 }, { on: 12, off: 2 }, { on: 13, off: 3 }, { on: 14, off: 4 }] }));
    assert.strictEqual(TM.joinReturnText(r4, PT.t).split('\n')[0], ltfLine(9331).replace(/<%number#1-text>/, ltfLine(5884).trim()).trim());
    assert.strictEqual(ltfKey('four'), ltfLine(5884));
    // the title and the "Match Setup" box by key (both STR-0 in the .ltf)
    assert.strictEqual(PT.t('Return to match?'), ltfLine(9760).trim());
    assert.strictEqual(PT.t('Match Setup'), ltfKey('Match Setup').trim());
    assert.strictEqual(PT.t('Processing...\\n\\nPlease wait'), ltfKey('Processing...\\n\\nPlease wait').trim());
    assert.ok(PT.t('Processing...\\n\\nPlease wait').includes('\\n'), 'two lines and a blank line, by the .ltf\'s \\n');
  } finally { PT.install({}); }
});
