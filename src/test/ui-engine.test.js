// Engine-recording rules of the match screen (V7): commentary records from
// the engine's event list, statistics, name-colour flags, line times.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('../ui/commentary.js');
const FD = require('../ui/frame-driver.js');

const SAMPLE = [
  '# EVENT_PASS', '= 40, 0, 0, 0, 0, 0, 0, 0, 0',
  '> 10, 900', 'INGAME CHINESE_SIMPLIFIED: <p1> 传给 <p2>，<d> 码|<t> 继续', 'REPORT CHINESE_SIMPLIFIED: x', 'REPLAY CHINESE_SIMPLIFIED: ',
  '> 10, 900', 'INGAME CHINESE_SIMPLIFIED: <p1c> shouts <O><t2>', 'REPORT CHINESE_SIMPLIFIED: x', 'REPLAY CHINESE_SIMPLIFIED: ',
  '# EVENT_WHISTLE', '= 547, 0, 1, 0, 0, 0, 0, 0, 0, SOUND_WHISTLE',
  '> 10, 900', 'INGAME CHINESE_SIMPLIFIED: ***', 'REPORT CHINESE_SIMPLIFIED: ', 'REPLAY CHINESE_SIMPLIFIED: ',
].join('\r\n');
const teams = [{ name: 'Home FC', short: 'Home', fg: [0, 0, 0], bg: [248, 248, 248] },
  { name: 'Away FC', short: 'Away', fg: [248, 248, 248], bg: [99, 120, 248] }];

test('engine record: tags, side colours, upper-casing, silent events', () => {
  const db = { events: C.parseEventsCfg(SAMPLE) };
  const ev = { code: 40, variant: 0, side1: 1, side2: 0, args: { p1: 'Rossi', p2: 'Bianchi', t: 'Away', t2: 'Home', value: 25 } };
  const a = C.format(ev, db, teams);
  assert.deepStrictEqual(a.lines.map(l => [l.text, l.bg]), [['Rossi 传给 Bianchi，25 码', [99, 120, 248]], ['Away 继续', [99, 120, 248]]]);
  // side byte 1: <O> takes the home pair; a 'c' person tag upper-cases the line
  const b = C.format(Object.assign({}, ev, { variant: 1 }), db, teams);
  assert.deepStrictEqual([b.lines[0].text, b.lines[0].bg], ['ROSSI SHOUTS HOME', [248, 248, 248]]);
  // a side byte other than 0 starts in the away pair (008ecb60 tests == 0)
  assert.deepStrictEqual(C.format(Object.assign({}, ev, { side1: -1 }), db, teams).lines[0].bg, [99, 120, 248]);
  assert.strictEqual(C.format({ code: 547, variant: 0, side1: 0, args: {} }, db, teams), null);
});

test('line times: speed divides, last line at least 3000, 2000 / speed when behind', () => {
  assert.deepStrictEqual(C.lineTimes(900, 2, 1, false), [900, 3000]);
  assert.deepStrictEqual(C.lineTimes(900, 2, 0.5, false), [1800, 3000]);
  assert.deepStrictEqual(C.lineTimes(4000, 1, 0.5, false), [8000]);
  assert.deepStrictEqual(C.lineTimes(900, 1, 2, true), [1000]);
});

test('condition, card flags, team counts', () => {
  assert.strictEqual(FD.condition(100), 100);          // 100 * 3 / 5 + 40 = 100
  assert.strictEqual(FD.condition(101), 100);
  assert.strictEqual(FD.condition(0), 40);
  assert.strictEqual(FD.condition(0xb0), 1);           // -80 -> -48 + 40 = -8 -> 1
  const row = new Array(48).fill(0);
  assert.strictEqual(FD.cardFlags(row), 0);
  row[0x19 - 0x0c] = 1; assert.strictEqual(FD.cardFlags(row), 2);
  row[0x19 - 0x0c] = 2; assert.strictEqual(FD.cardFlags(row), 4);
  row[0x19 - 0x0c] = 1; row[0x1a - 0x0c] = 1; assert.strictEqual(FD.cardFlags(row), 4);
  const c = [23, 2, 0, 1, 0, 0, 0, 0, 0, 12, 5, 4, 9, 20, 11, 3, 2, 0, 10, 4, 300, 240, 30, 15, 40, 21];
  const s = FD.teamStats(c);
  assert.deepStrictEqual([s.shots, s.on_target, s.corners, s.free_kicks, s.throw_ins, s.fouls, s.offsides, s.yellow, s.red],
    [12, 5, 4, 9, 20, 11, 3, 2, 0]);
  assert.deepStrictEqual([s.crosses, s.passes, s.tackles, s.headers], [[10, 4], [300, 240], [30, 15], [40, 21]]);
});

test('action zones: shares of play and home share per third', () => {
  const ms = [10, 3, 7, 0, 0, 20, 6, 14, 0, 0, 5, 1, 4, 0, 0, 0, 0, 0, 0, 0];
  const t0 = [0, 0, 0, 0, 0, 8, 2, 6, 0, 0, 0, 0, 0, 0, 0, 3, 1, 2, 0, 0];
  const t1 = [0, 0, 0, 0, 0, 4, 2, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const first = FD.zonesOf([0, ms, [t0, t1]], 1);
  // labels 3, 6, 1 of 10: 30, 60, 10; bars 2/(2+2), 0/(0+0) -> 50, 1/(1+0)
  assert.deepStrictEqual(first, { play: [30, 60, 10], home: [50, 50, 100] });
  const whole = FD.zonesOf([0, ms, [t0, t1]], 4);
  assert.deepStrictEqual(whole.play, [28, 57, 15]);  // 10/35, 20/35 truncated, rest
});
