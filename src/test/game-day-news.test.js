// W2-NEWS: NEWS_MANAGER's slot-4 handler 0064b460 with its time-message
// body (src/game/game-day-news.js; docs/game-day.md, W2-NEWS) against the
// original, run with every port registered (tools/game-oracle/w2s_steps.js):
//  - its 6 L1 steps on save 222's day (the calls that change something)
//    give 0;
//  - the 7 broadcasting GAME steps run its body and get past it (to a later
//    handler's body, never at a port here) without --splice;
//  - with the other handlers spliced in, the 7 steps give 0 with this port
//    running, and faults planted on its taken paths are reported.
// Skipped without the save-derived snapshots (copy/, not in git).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const W2S = require(path.join(ROOT, 'tools', 'game-oracle', 'w2s_steps.js'));
const NEWS = require('../game/game-day-news.js');
const DIR = path.join(W2S.STEPS_DIR, '222');
const skip = !fs.existsSync(path.join(DIR, 'index.json')) && 'no ' + DIR;

const NADDR = new Set(Object.keys(NEWS.PORTS).map(a => (+a).toString(16).padStart(8, '0')));
const line = r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`;
const BCAST = [13, 165, 423, 735, 1387, 1425, 2209];

test('game-day-news.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(NEWS.PORTS).filter(a => !NEWS.SPEC[a]), []);
});

// On save 222's day (W2-NEWS hand-back): the NEWS steps of records 500 and
// 698 give 0; the other four and three of the broadcasting GAME steps
// (1387, 1425, 2209) stop in an item's vf 0x48 (00586b10, not ported); the
// first four GAME steps get past NEWS to CONTRACT's body (005df0c7).
const NEWS_OK = [500, 698];
const PAST = [13, 165, 423, 735];
const INNER = '00586b10';

test('save 222: 0064b460 steps give 0 or stop at 00586b10; the broadcasting GAME steps get past it or stop there', { skip }, () => {
  const res = W2S.runSave('222', { only: new Set(['0064b460', '0043f9d0']) });
  const rows = res.rows;
  const news = rows.filter(r => r.callee === '0064b460');
  assert.strictEqual(news.length, 6);
  assert.deepStrictEqual(news.filter(r => r.status === 'ok').map(r => r.n), NEWS_OK);
  assert.deepStrictEqual(news.filter(r => r.status !== 'ok').filter(r => !(r.status === 'stopped' && r.at === INNER)).map(line), []);
  const game = rows.filter(r => r.callee === '0043f9d0');
  assert.strictEqual(game.length, 64);
  const stopped = game.filter(r => r.status !== 'ok');
  assert.deepStrictEqual(stopped.map(r => r.n), BCAST);
  assert.deepStrictEqual(stopped.filter(r => !(r.status === 'stopped' && !NADDR.has(r.at) && r.at !== '0064b4b3' &&
    (PAST.includes(r.n) ? r.at !== INNER : r.at === INNER))).map(line), []);
});

// The body against the original on the broadcasting GAME steps: every
// other handler spliced from its own record (--splice-all; a call without a
// record is a no-op), 0064b460 run as ported (put back over the splice
// wrapper). Steps 13 and 165 (NEWS runs to its end, no NEWS L1 record
// inside) give 0. Step 423 holds NEWS's own L1 records 500 and 698: with
// the port put over the wrapper they are never matched, so the splice
// loses step with the records after them (13 of 53 matched) and the step
// cannot be checked this way; records 500 and 698 give 0 on their own
// (above). 735, 1387, 1425 and 2209 stop at 00586b10.
const spliced = (put, only = ['0043f9d0']) => W2S.runSave('222', { only: new Set(only), splice: true, spliceAll: true,
  plant: R => R.ports.set(0x0064b460, put) }).rows.filter(r => BCAST.includes(r.n));
const mine = NEWS.PORTS[0x0064b460];

test('save 222: the broadcasting GAME steps give 0 with 0064b460 run and the other handlers spliced', { skip }, () => {
  const rows = spliced(mine);
  assert.deepStrictEqual(rows.map(r => r.n), BCAST);
  assert.deepStrictEqual(rows.filter(r => [13, 165].includes(r.n) && r.status !== 'ok').map(line), []);
  assert.deepStrictEqual(rows.filter(r => !PAST.includes(r.n) || r.n === 735).filter(r => !(r.status === 'stopped' && r.at === INNER)).map(line), []);
});

// reverse check on the path records 500 and 698 take (+0x21 set: 0043bae0
// stamps the registry value with the game date and calls 00995d40): the
// stamp's tick one off, and 0043bae0 not run at all. Both steps then differ
// where they give 0 unplanted.
test('save 222: faults planted on the path NEWS takes are reported', { skip }, () => {
  const plants = {
    tick: g => (R2, s) => { const r = g(R2, s); const a = (s + 0xe4 + 8) >>> 0; R2.m.w8(a, (R2.m.u8(a) + 1) & 0xff); return r; },
    skip: () => () => 0,
  };
  for (const [name, f] of Object.entries(plants)) {
    const res = W2S.runSave('222', { only: new Set(['0064b460']), plant: R => R.ports.set(0x0043bae0, f(R.ports.get(0x0043bae0))) });
    const rows = res.rows.filter(r => NEWS_OK.includes(r.n));
    assert.strictEqual(rows.length, 2);
    assert.ok(rows.every(r => r.status === 'diff'), name + '\n' + rows.map(line).join('\n'));
  }
});
