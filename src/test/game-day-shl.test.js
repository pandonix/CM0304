// W2-SHL: SHORTLIST_MAN's slot-4 handler 006a3450 with its time-message
// body (src/game/game-day-shl.js; docs/game-day.md, W2-SHL) against the
// original, run with every port registered (tools/game-oracle/w2s_steps.js):
//  - its L1 steps on save 222's day: the hourly ones give 0, the midnight
//    one stops at a callee not ported yet;
//  - the broadcasting GAME steps get past SHORTLIST;
//  - faults planted on the paths save 222 takes are reported.
// Skipped without the save-derived snapshots (copy/, not in git).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const W2S = require(path.join(ROOT, 'tools', 'game-oracle', 'w2s_steps.js'));
const SHL = require('../game/game-day-shl.js');
const DIR = path.join(W2S.STEPS_DIR, '222');
const skip = !fs.existsSync(path.join(DIR, 'index.json')) && 'no ' + DIR;

const line = r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`;

test('game-day-shl.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(SHL.PORTS).filter(a => !SHL.SPEC[a]), []);
});

// save 222's 73 SHORTLIST steps (one an hour): these give 0 (the window
// pass 006a28a0 and the entries' countdowns, 0067b0e0, 006a1840's
// 0067dea0 / 0067b830 / 0076e430 parts, 00807160); the others stop at the
// big callees not ported yet
const OK222 = [166, 424, 452, 502, 550, 602, 674, 704, 736, 792, 846, 870, 906, 984, 1084, 1108, 1134, 1160, 1186,
  1274, 1388, 1452, 1474, 1496, 1524, 1550, 1576, 1598, 1620, 1642, 1664, 1690, 1724, 1838, 1932, 1958, 2138, 2212, 2220, 2226, 2232, 2242, 2270];
const NEXT = new Set(['0069de10', '00680150', '0069f919', '0067e930', '00690ec0', '00693610', '0067c630', '00680150', '006d7270', '005e5ae1', '0069ca50', '00693610', '0069f919', '0064ff5f', '0063feac', '0088f710', '006d6aea', '00758cc0']);  // W2-TRN: past 0078f8b0, 006da2c0; W2-CWG: past 00777320; W2-SHN: past 0067a890, 00685e10, 0067d2e0, 006a18f0; W2-WAG: past 0077d910, 0077e0d0; W2-VAL: past 006861d0; W2-CDE: past 006cd820
const SADDR = new Set(Object.keys(SHL.PORTS).map(a => (+a).toString(16).padStart(8, '0')));
const run = (put) => W2S.runSave('222', { only: new Set(['006a3450']),
  plant: put ? R => { for (const [a, f] of Object.entries(put)) R.ports.set(Number(a), f); } : undefined }).rows;

test('save 222: the SHORTLIST steps give 0 or stop at the callees not ported yet; the broadcasting GAME steps get past it', { skip }, () => {
  const rows = run();
  assert.strictEqual(rows.length, 73);
  assert.deepStrictEqual(rows.filter(r => r.status !== 'ok' && OK222.includes(r.n)).map(line), []);
  assert.deepStrictEqual(rows.filter(r => r.status !== 'ok' && !(r.status === 'stopped' && NEXT.has(r.at))).map(line), []);
  const game = W2S.runSave('222', { only: new Set(['0043f9d0']) }).rows;
  assert.strictEqual(game.length, 64);
  assert.deepStrictEqual(game.filter(r => r.status !== 'ok' && (r.status !== 'stopped' || SADDR.has(r.at) || r.at === '006a3497')).map(line), []);
});

// reverse check: the port's source with one change, loaded as a module
function variant(from, to) {
  const file = path.join(__dirname, '..', 'game', 'game-day-shl.js');
  const src = fs.readFileSync(file, 'utf8');
  assert.ok(src.includes(from), from);
  const mod = { exports: {} };
  new Function('module', 'require', src.replace(from, to)).call({}, mod, p => require(path.join(path.dirname(file), p)));
  return mod.exports.PORTS;
}

test('save 222: faults planted on the paths SHORTLIST takes are reported', { skip }, () => {
  const cases = [
    // the countdown lowered by one less
    ['m.w16(u32(e + 0x10), u32(m.u16(u32(e + 0x10)) - d));', 'm.w16(u32(e + 0x10), u32(m.u16(u32(e + 0x10)) - d + 1));'],
    // the window's start moved one too far
    ['m.w32(u32(t + 0x74), e78);', 'm.w32(u32(t + 0x74), u32(e78 + 1));'],
    // a manager's step (byte +0x11d) taken one more
    ['else div = i8(st);', 'else div = i8(st) + 1;'],
    // 0067b0e0: the random range of a new countdown
    ['else eax = u32(rand(E - 0x1c, 0xf) + edi + loc);', 'else eax = u32(rand(E - 0x1c, 0xe) + edi + loc);'],
    // (006797e0's band 3 read as 4 is not reported: no 0-difference step
    // tells them apart; see docs/game-day.md, W2-SHL)
    // (00808b20 looking for byte 2 is not reported on these steps: its
    // result does not change them; see docs/game-day.md, W2-SHL)
    // 00771260: the byte read
    ['return lo(x, R.m.u8(u32(x + 0xd)));', 'return lo(x, R.m.u8(u32(x + 0xc)));'],
  ];
  for (const [from, to] of cases) {
    const rows = run(variant(from, to)).filter(r => OK222.includes(r.n));
    assert.ok(rows.some(r => r.status === 'diff' || r.status === 'error'), to + '\n' + rows.map(line).join('\n'));
  }
});
