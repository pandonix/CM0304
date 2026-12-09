// Panel contents (src/ui/panels.js), the original-text layer (text-zh.js)
// and the replay controller (replay.js). Rules and addresses are in the
// file headers. Checks that need the original .ltf are skipped without it.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../ui/panels.js');
const TX = require('../ui/text-zh.js');
const R = require('../ui/replay.js');

const DATA = process.env.CM0304_DATA || path.join(__dirname, '..', '..', 'copy', 'CM0304-MC', 'data');
const LTF = path.join(DATA, 'languages', 'Chinese (Simplified).ltf');

const team = (o) => Object.assign({ shots: 0, on_target: 0, corners: 0, free_kicks: 0, throw_ins: 0, fouls: 0, offsides: 0,
  yellow: 0, red: 0, passes: [0, 0], crosses: [0, 0], tackles: [0, 0], headers: [0, 0] }, o);

test('match stats: 14 rows in the order of 005b2190, colours on the card rows', () => {
  const rows = P.statsRows([team({}), team({})]);
  assert.deepStrictEqual(rows.map(r => r.label), ['Shots', 'On Target', 'Off Target', 'Corners', 'Free Kicks', 'Throw-Ins',
    'Fouls', 'Offsides', 'Passes Completed', 'Crosses Completed', 'Tackles Won', 'Headers Won', 'Yellow Cards', 'Red Cards']);
  assert.strictEqual(rows[12].colour, 'yelc');
  assert.strictEqual(rows[13].colour, 'redc');
  assert.ok(rows.slice(0, 12).every(r => r.colour === null));
});

test('match stats values: off target = shots - on target, ratios truncate, "-" when none tried', () => {
  const rows = P.statsRows([team({ shots: 23, on_target: 18, passes: [300, 233], crosses: [7, 2] }),
    team({ shots: 3, on_target: 3, tackles: [3, 2], headers: [0, 0] })]);
  const v = l => rows.find(r => r.label === l);
  assert.deepStrictEqual([v('Off Target').home, v('Off Target').away], ['5', '0']);
  assert.strictEqual(v('Passes Completed').home, '77%');      // 23300/300 = 77.67 -> 77
  assert.strictEqual(v('Crosses Completed').home, '28%');     // 200/7 = 28.57 -> 28
  assert.strictEqual(v('Tackles Won').away, '66%');
  assert.strictEqual(v('Headers Won').away, '-');
  assert.strictEqual(v('Passes Completed').away, '-');
  assert.strictEqual(P.statValue(P.STAT_ROWS[0], null), '0');  // missing record shows 0, as -1 does
});

test('table columns: fixed widths, shares of the rest, exact tiling', () => {
  const c = P.resolveColumns('-1, -6, -1', 908);
  assert.strictEqual(c.length, 3);
  assert.strictEqual(c.reduce((a, x) => a + x.w, 0), 908);
  assert.deepStrictEqual(c.map(x => x.x), [0, 114, 795]);
  const f = P.resolveColumns('120, -1, 30, 120, -1', 900);
  assert.deepStrictEqual(f.map(x => x.w), [120, 315, 30, 120, 315]);
  const tc = P.resolveColumns(P.teamColumns(false).layo, 450);
  assert.deepStrictEqual(tc.map(x => x.w), [30, 15, 293, 60, 26, 26]);
});

test('team stats columns: half = Rat, Gls; full = the 20 of 0xd17ec0 in its order', () => {
  assert.deepStrictEqual(P.teamColumns(false).stats.map(s => s.key), ['rating', 'goals']);
  const full = P.teamColumns(true);
  assert.strictEqual(full.stats.length, 20);
  assert.strictEqual(full.layo, '30, 15, -1, 60' + ', 26'.repeat(20));
  assert.deepStrictEqual(full.stats.slice(8, 15).map(s => s.abbr),
    ['Key<COMMENT - key headers>', 'Int<COMMENT - interceptions>', 'Run', 'Off<COMMENT - offsides>', 'Fou', 'Fld', 'Ast']);
  assert.strictEqual(P.playerStat({ rating: 6.6 }, 'rating'), '7');
  assert.strictEqual(P.playerStat({}, 'goals'), '0');
});

test('text: original .ltf first, comments stripped, our table as fallback', () => {
  const ltf = 'KEY: Match Stats\r\nSTR-1: 比赛统计\r\n\r\nKEY: Rat<COMMENT - rating>\r\nSTR-2: 得分\r\n\r\nKEY: Empty\r\nSTR-3: \r\n\r\nKEY: <%team#1-short> Stats\r\nSTR-4: <%team#1-short> 数据统计\r\n';
  const map = TX.parseLtf(ltf, ['Match Stats', 'Rat<COMMENT - rating>', 'Empty', '<%team#1-short> Stats']);
  assert.deepStrictEqual(Object.keys(map).sort(), ['<%team#1-short> Stats', 'Match Stats', 'Rat<COMMENT - rating>']);
  try {
    TX.setOriginal(map);
    assert.strictEqual(TX.t('Match Stats'), '比赛统计');
    assert.strictEqual(TX.t('Rat<COMMENT - rating>'), '得分');
    assert.strictEqual(TX.t('stats_of', { team: 'Milan' }), 'Milan 数据统计');   // alias to the exe's key
    assert.strictEqual(TX.t('Key<COMMENT - key passes>'), 'Key');               // not in the map: English, comment stripped
    assert.strictEqual(TX.t('pitch_waiting').startsWith('2D'), true);            // our own id
    TX.setOriginal(null);
    assert.strictEqual(TX.t('Match Stats'), '比赛统计');                          // own fallback
  } finally { TX.setOriginal(null); }
});

test('text: the 4.1.5 Chinese .ltf has the panel strings', { skip: !fs.existsSync(LTF) && 'needs copy/CM0304-MC (original data)' }, () => {
  const buf = fs.readFileSync(LTF);
  const map = TX.parseLtf(buf.toString('utf16le').replace(/^﻿/, ''), TX.ORIGINAL_KEYS);
  for (const [k, v] of [['2D Pitch', '2D 画面'], ['Report', '报告'], ['Last 5 Mins', '上5分钟'], ['Options', '选择'],
    ['Shots', '射门数'], ['Throw-Ins', '界外球'], ['Headers Won', '头球优势'], ['Match Incidents', '重要事件']]) {
    assert.strictEqual(map[k], v, k);
  }
  // Every row label of the stats panel is translated by the original.
  for (const r of P.STAT_ROWS) assert.ok(map[r.label], r.label);
});

test('replay: records one frame per step, slices a moment, plays it with the replay icon', () => {
  const rp = R.create({ leadSeconds: 2, tailSeconds: 1 });
  for (let t = 0; t < 200; t++) { rp.record({ t, players: [], ball: { x: t, y: 0, z: 0 } }); rp.record({ t }); }
  assert.strictEqual(rp.frames.length, 200);
  const i = rp.mark(100, 'EVENT_GOAL_SCORED', 'goal');
  assert.ok(rp.ready(i));
  assert.ok(rp.play(i));
  const first = rp.step(0);
  assert.strictEqual(first.t, 100 - 16);
  assert.strictEqual(first.event, 'replay');
  let f = first, n = 1;
  while ((f = rp.step(125)) !== null) n++;           // 125 ms at real time = 1 step
  assert.strictEqual(n, 16 + 8 + 1);                 // lead + tail + the moment's step
  assert.strictEqual(rp.playing, false);
  assert.strictEqual(R.qualifies(R.MODE.KEY, 2), true);
  assert.strictEqual(R.qualifies(R.MODE.KEY, 1), false);
  assert.strictEqual(R.qualifies(R.MODE.EXTENDED, 1), true);
  assert.strictEqual(R.qualifies(R.MODE.FULL, 2), false);
});

// Replay speeds (00595d50 durations, timer 0059d190 = trunc(d * 0.125) ms).
test('replay speeds: 5 steps from the exe durations', () => {
  assert.deepStrictEqual(R.SPEEDS.map(s => s.ms), [500, 250, 125, 75, 37]);
});

// Replay commentary text (008ecb60 with the replay flag).
test('replay text: own REPLAY text, silent events, ingame for key goals, else report', () => {
  const C = require('../ui/commentary.js');
  assert.strictEqual(C.replayTemplate({ id: 5 }, { replay: 'R', ingame: 'I', report: 'P' }), 'R');
  assert.strictEqual(C.replayTemplate({ id: 5 }, { replay: 'NO_REPLAY_TEXT', ingame: 'I', report: 'P' }), null);
  assert.strictEqual(C.replayTemplate({ id: 27 }, { ingame: 'I', report: 'P' }), null);
  assert.strictEqual(C.replayTemplate({ id: 146 }, { ingame: 'I', report: 'P' }), 'I');
  assert.strictEqual(C.replayTemplate({ id: 5 }, { ingame: 'I', report: 'P' }), 'P');
  assert.strictEqual(C.replayTemplate({ id: 5 }, { ingame: 'I' }), null);
});

// Minimal DOM: enough for titledBox's divs and their inline styles.
function fakeDoc() {
  const mk = () => ({ style: {}, dataset: {}, children: [], classList: { add() {} }, attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
    get lastChild() { return this.children[this.children.length - 1]; } });
  return { createElement: mk, createTextNode: t => ({ textContent: t }) };
}

test('titled box: frame 3 px in, client area 11 / 24 / 8 (plain.xml brd 3)', () => {
  const doc = fakeDoc(), root = doc.createElement('div');
  const { client } = P.titledBox(doc, root, { x: 96, y: 126, w: 920, h: 525 }, 'T');
  assert.deepStrictEqual([client.x, client.y, client.w, client.h], [11, 24, 920 - 22, 525 - 24 - 8]);
});
