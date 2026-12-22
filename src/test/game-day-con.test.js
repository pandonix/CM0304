// W2-CON: CONTRACT_MANAGER's slot-4 handler 005df060 with its time-message
// body (src/game/game-day-con.js; docs/game-day.md, W2-CON) against the
// original, run with every port registered (tools/game-oracle/w2s_steps.js):
//  - its L1 steps on save 222's day: those that do not reach 005ddfb0 /
//    005dc790 (not ported) give 0, the others stop there;
//  - the broadcasting GAME steps run its body: those whose CONTRACT call
//    changes nothing get past it, the others stop at 005ddfb0;
//  - faults planted on the paths save 222 takes are reported.
// Skipped without the save-derived snapshots (copy/, not in git).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const W2S = require(path.join(ROOT, 'tools', 'game-oracle', 'w2s_steps.js'));
const CON = require('../game/game-day-con.js');
const DIR = path.join(W2S.STEPS_DIR, '222');
const skip = !fs.existsSync(path.join(DIR, 'index.json')) && 'no ' + DIR;

const CADDR = new Set(Object.keys(CON.PORTS).map(a => (+a).toString(16).padStart(8, '0')));
const line = r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`;

test('game-day-con.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(CON.PORTS).filter(a => !CON.SPEC[a]), []);
});

const BCAST = [13, 165, 423, 735, 1387, 1425, 2209];
// the GAME steps whose CONTRACT calls reach 005ddfb0 with an entry due
const AT_DUE = [13, 2209];
// the CONTRACT L1 steps whose 005ddfb0 calls changed nothing in the
// original (it wrote no L2 record for them): 0 with 005ddfb0 as a no-op
const QUIET = [1158, 1522, 1722, 2210, 2250];
const NOT_PORTED = new Set(['005ddfb0', '005dc790', '00680150', '006d7270', '005e5ae1', '0069ca50', '00693610', '0069f919', '0064ff5f', '0063feac', '0088f710', '006d6aea', '00758cc0']);  // W2-TRN: past 0078f8b0, 006da2c0; W2-CDUE: 005ddfb0 ported; W2-CTR: 0069a510 too; W2-WAG, W2-CWG: the wage limit too, stops at 0078f8b0 after it
// the midnight step (sort, drop the past entries, cursor reset): 0 as it is
const MIDNIGHT = [1330];

test('save 222: the midnight CONTRACT step gives 0, the others stop at 005ddfb0 / 005dc790 only; the GAME steps get past 005df060 or stop there', { skip }, () => {
  const rows = W2S.runSave('222', { only: new Set(['005df060', '0043f9d0']), eaxFull: true }).rows;
  const con = rows.filter(r => r.callee === '005df060');
  assert.strictEqual(con.length, 14);
  assert.deepStrictEqual(con.filter(r => r.status !== 'ok' && (MIDNIGHT.includes(r.n) || QUIET.includes(r.n))).map(line), []);  // W2-CDUE
  assert.deepStrictEqual(con.filter(r => !MIDNIGHT.includes(r.n) && !QUIET.includes(r.n) && r.status !== 'ok' && !(r.status === 'stopped' && NOT_PORTED.has(r.at))).map(line), []);
  assert.deepStrictEqual(con.filter(r => r.n === 1982).map(r => r.status), ['ok']);  // W2-CDY: the 12:00 step
  const game = rows.filter(r => r.callee === '0043f9d0');
  assert.strictEqual(game.length, 64);
  const stopped = game.filter(r => r.status !== 'ok');
  assert.deepStrictEqual(stopped.map(r => r.n).filter(n => !BCAST.includes(n)), []);  // W2-TRN: some give 0
  assert.deepStrictEqual(stopped.filter(r => r.status !== 'stopped' || CADDR.has(r.at) || r.at === '005df0c7' ||
    r.at === '005ddfb0').map(line), []);  // W2-CDUE: AT_DUE get past 005ddfb0 too (13 at 0069a510, 2209 past CONTRACT)
});

// 005ddfb0 (not ported) as a no-op: right where the original's call
// changed nothing, so the body (the due scan, the cursor +0x18, the
// midnight pass) is compared whole on those steps, eax in all 32 bits
const quietRun = (put) => W2S.runSave('222', { only: new Set(['005df060']), eaxFull: true,
  plant: R => { R.ports.set(0x005ddfb0, () => 0); if (put) R.ports.set(0x005df060, put); } }).rows;

test('save 222: the CONTRACT steps whose 005ddfb0 calls change nothing give 0 (eax in full)', { skip }, () => {
  const rows = quietRun().filter(r => QUIET.includes(r.n));
  assert.deepStrictEqual(rows.map(r => r.n), QUIET);
  assert.deepStrictEqual(rows.filter(r => r.status !== 'ok').map(line), []);
});

// The body on the broadcasting GAME steps: every other handler spliced
// from its own record (--splice-all), 005df060 run as ported over the
// splice wrapper. 165 and 1387 hold no CONTRACT L1 record (its calls there
// change nothing) and give 0; the others reach 005ddfb0.
test('save 222: GAME steps 165 and 1387 give 0 with 005df060 run and the other handlers spliced', { skip }, () => {
  const rows = W2S.runSave('222', { only: new Set(['0043f9d0']), splice: true, spliceAll: true,
    plant: R => R.ports.set(0x005df060, CON.PORTS[0x005df060]) }).rows.filter(r => BCAST.includes(r.n));
  assert.deepStrictEqual(rows.filter(r => [165, 1387].includes(r.n) && r.status !== 'ok').map(line), []);
  // The others hold a CONTRACT L1 record. 005df060 runs to its end there now
  // (W2-CDY), its own record is never taken, so the later ones no longer match
  // (13: 4 of 15): such a row says nothing about the port. A row whose records
  // all matched must give 0 or stop. The CONTRACT L1 steps are compared directly above.
  const misaligned = r => !!r.splice_bad && r.splice_bad.matched < r.splice_bad.total;
  assert.deepStrictEqual(rows.filter(r => r.status !== 'ok' && !misaligned(r) && !(r.status === 'stopped' && NOT_PORTED.has(r.at))).map(line), []);
});

// reverse check: the port's source with one change, loaded as a module
function variant(from, to) {
  const file = path.join(__dirname, '..', 'game', 'game-day-con.js');
  const src = fs.readFileSync(file, 'utf8');
  assert.ok(src.includes(from), from);
  const mod = { exports: {} };
  new Function('module', 'require', src.replace(from, to)).call({}, mod, p => require(path.join(path.dirname(file), p)));
  return mod.exports.PORTS;
}

test('save 222: faults planted on the paths CONTRACT takes are reported', { skip }, () => {
  // the due scan does not stop at an entry in the future (the cursor runs
  // to the end): every quiet step has such an entry
  const P1 = variant('if (!next) break;', 'if (!next && false) break;');
  const r1 = quietRun(P1[0x005df060]).filter(r => QUIET.includes(r.n));
  assert.ok(r1.length === QUIET.length && r1.every(r => r.status === 'diff'), r1.map(line).join('\n'));
  // the cursor written one more after a passed entry
  const P2 = variant('m.w32(u32(esi + 0x18), k);', 'm.w32(u32(esi + 0x18), u32(k + 1));');
  const r2 = quietRun(P2[0x005df060]).filter(r => QUIET.includes(r.n));
  assert.ok(r2.some(r => r.status === 'diff'), r2.map(line).join('\n'));
  // the midnight step (1330: the qsort runs once, the past entries are
  // dropped): the comparator's day order turned round (005d8f60), and
  // 007d0970's new count one more. The year compares are not reached
  // (all entries in one year): untested.
  for (const [from, to] of [['if (db > da) return 0xffffffff;', 'if (db > da) return 1;'],
    ['const n = u32(m.u32(u32(s + 8)) + (f - t - 1));', 'const n = u32(m.u32(u32(s + 8)) + (f - t));']]) {
    const P = variant(from, to);
    const r = W2S.runSave('222', { only: new Set(['005df060']), eaxFull: true,
      plant: R => { for (const [a, f] of Object.entries(P)) R.ports.set(Number(a), f); } }).rows.find(x => x.n === 1330);
    assert.strictEqual(r.status, 'diff', to + ': ' + line(r));
  }
});
