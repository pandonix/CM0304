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

// On save 222's day: all six NEWS steps give 0 (500 and 698 with W2-NEWS,
// the other four once W2-ITEM ported the items' vf 0x48 00586b10), and the
// broadcasting GAME steps all get past NEWS to CONTRACT's body (005df0c7).
const NEWS_OK = [500, 698, 844, 1132, 1792, 2268];
const NEXT = ['005ddfb0', '0069de10', '00680150', '0069f919', '00690ec0', '006dc327', '00680150', '006d7270', '005e5ae1', '0069ca50', '00693610', '0069f919', '0064ff5f', '0063feac', '0088f710', '006d6aea', '00758cc0'];  // W2-TRN: past 0078f8b0, 006da2c0; W2-CWG: 0078f8b0 after 0069a510; W2-SHN: 00680150 below 0067a890; W2-WAG: 00777320 below 0077d910; W2-CTR: 0077d910 below 0069a510; W2-SCO: past 0068b4b0; W2-CON: past CONTRACT's body, at 005ddfb0; W2-SHL: past SHORTLIST's body (0069de10, 00690ec0 below it, or TRANSFER's body 006dc327); W2-CDUE: 0069a510 below 005ddfb0

test('save 222: 0064b460 steps give 0; the broadcasting GAME steps get past it', { skip }, () => {
  const res = W2S.runSave('222', { only: new Set(['0064b460', '0043f9d0']) });
  const rows = res.rows;
  const news = rows.filter(r => r.callee === '0064b460');
  assert.strictEqual(news.length, 6);
  assert.deepStrictEqual(news.filter(r => r.status === 'ok').map(r => r.n), NEWS_OK);
  const game = rows.filter(r => r.callee === '0043f9d0');
  assert.strictEqual(game.length, 64);
  const stopped = game.filter(r => r.status !== 'ok');
  assert.deepStrictEqual(stopped.map(r => r.n), BCAST);
  assert.deepStrictEqual(stopped.filter(r => !(r.status === 'stopped' && NEXT.includes(r.at))).map(line), []);
});

// The body against the original on the broadcasting GAME steps: every
// other handler spliced from its own record (--splice-all; a call without a
// record is a no-op), 0064b460 run as ported (put back over the splice
// wrapper). Steps 13 and 165 (NEWS runs to its end, no NEWS L1 record
// inside) give 0. Step 423 holds NEWS's own L1 records 500 and 698: with
// the port put over the wrapper they are never matched, so the splice
// loses step with the records after them (13 of 53 matched) and the step
// cannot be checked this way; records 500 and 698 give 0 on their own
// (above). The same holds for 735 (844, 1132), 1425 (1792) and 2209 (2268)
// since W2-ITEM let NEWS run to its end; 1387 holds none and gives 0.
const spliced = (put, only = ['0043f9d0']) => W2S.runSave('222', { only: new Set(only), splice: true, spliceAll: true,
  plant: R => R.ports.set(0x0064b460, put) }).rows.filter(r => BCAST.includes(r.n));
const mine = NEWS.PORTS[0x0064b460];

test('save 222: the broadcasting GAME steps give 0 with 0064b460 run and the other handlers spliced', { skip }, () => {
  const rows = spliced(mine);
  assert.deepStrictEqual(rows.map(r => r.n), BCAST);
  assert.deepStrictEqual(rows.filter(r => [13, 165, 1387].includes(r.n) && r.status !== 'ok').map(line), []);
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
    const rows = res.rows.filter(r => [500, 698].includes(r.n));
    assert.strictEqual(rows.length, 2);
    assert.ok(rows.every(r => r.status === 'diff'), name + '\n' + rows.map(line).join('\n'));
  }
});
