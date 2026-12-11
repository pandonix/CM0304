// P4-W3: the match controller details P3-UI6 left open (src/ui/pacing.js,
// src/ui/frame-driver.js).
//
//   * 005ad010 with 2 (005ae9c0's highlight for a tick): a later highlight
//     that has already started and overlaps the found one is taken instead.
//   * The view before the session's first answer: the controller's
//     constructor (0059e310) sets +0x2cc8 = 2, fast-forward; the driver keeps
//     the view it has while the lists are not settled.
//   * The sound checks (controller +8 / +0xc, 00994060) have no counterpart:
//     the page plays no sound, which is the original with sound off, where
//     +8 stays 0. The rule they guard is the one already tested in
//     ui-bar.test.js (extendStretch with startIdx -1 gives 0).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../ui/pacing.js');
const FD = require('../ui/frame-driver.js');
const { PITCH, FAST, COMMENTARY } = P.VIEW;

const inc = (start, end, startIdx, endIdx, o) => Object.assign({ start, end, startIdx, endIdx, kind: 3, level: 5, keyTick: start }, o);

test('005ad010 with 2: an overlapping later highlight that has started is the current one', () => {
  const A = inc(100, 300, 0, 1), B = inc(150, 400, 2, 3), C = inc(500, 600, 4, 5);
  const list = [A, B, C];
  assert.strictEqual(P.current(list, 50), A);       // before both: the first not ended
  assert.strictEqual(P.current(list, 149), A);      // B not started yet
  assert.strictEqual(P.current(list, 150), B);      // B started, starts before A ends
  assert.strictEqual(P.current(list, 299), B);
  assert.strictEqual(P.current(list, 300), B);      // A ended
  assert.strictEqual(P.current(list, 450), C);      // C has not started: still the found one
  // adjacent, not overlapping: no step on
  const D = inc(0, 100, 0, 0), E = inc(100, 200, 1, 1);
  assert.strictEqual(P.current([D, E], 99), D);
  assert.strictEqual(P.current([D, E], 100), E);
  // an open highlight (end -1) runs on, so a later started one overlaps it
  const F = inc(0, -1, 0, 0), G = inc(50, 80, 1, 1);
  assert.strictEqual(P.current([F, G], 40), F);
  assert.strictEqual(P.current([F, G], 60), G);
  // the session's view follows it: at 200 in Key, B (level 3) is fast-forward where A (level 5) was the pitch
  const Bk = inc(150, 400, 2, 3, { level: 3 });
  assert.strictEqual(P.sessionView(2, P.current([A, Bk], 140), 140).view, PITCH);
  const v = P.sessionView(2, P.current([A, Bk], 200), 200);
  assert.deepStrictEqual([v.view, v.until, v.inc.startIdx], [FAST, 400, 2]);
  // and the most (005acfb0 with the index after it)
  assert.strictEqual(P.stretchMax(1, list, P.current(list, 200), 400), 500);
});

// A synthetic recording: n ticks, records (code, tick), highlight rows.
const rec = (code, tick) => [code - 8000, 0, tick, tick, 1, 0, -1, 1, 0, 0, -1, -1];
function synthetic(n, records, rows) {
  const frames = [];
  for (let t = 0; t < n; t++) frames.push([t, t, 0x40 | 0x200, 0, 0, 0, -1, 0, 0, 0]);
  const team = () => ({ name: 'T', short: 'T', squad: [], kit: { text: 0, fill: 0 }, gk: {} });
  return {
    frameFields: ['tick', 'clock', 'state', 'scoreHome', 'scoreAway', 'upSide', 'holder', 'ballX', 'ballY', 'ballZ'],
    personFields: ['x', 'y', 'heading', 'lift'], teams: [team(), team()], frames,
    events: records.map(([code, tick]) => rec(code, tick)), highlights: rows || [],
  };
}
const R = [[8100, 110], [8101, 120], [8102, 160], [8103, 170], [8104, 510], [8105, 520]];
const row = (list, start, si, ei, end, level, kind) => [list, start, si, ei, R[si][0] - 8000, R[si][1], R[ei][0] - 8000, R[ei][1], end, level, kind, 1, -1, -1, -1];

test('the driver asks the session with 005ad010\'s rule (overlapping highlights, Key)', () => {
  const rows = [row(2, 100, 0, 1, 300, 5, 3), row(2, 150, 2, 3, 400, 3, 3), row(2, 500, 4, 5, 600, 5, 3)];
  const d = FD.create(synthetic(1000, R, rows), {});
  d.setMode(2);
  assert.strictEqual(d.pacing.session(140).inc.startIdx, 0);
  assert.strictEqual(d.pacing.session(200).inc.startIdx, 2);
  assert.strictEqual(d.pacing.session(200).view, FAST);
  assert.strictEqual(d.pacing.viewAt(200), FAST);
});

test('before the session\'s first answer the view is the controller\'s first one, fast-forward (0059e310: +0x2cc8 = 2)', () => {
  assert.strictEqual(P.create().view, FAST);
  // lists never settled: no step, and the view stays as the controller has it
  const rows = [row(1, 0, 0, 1, 300, 5, 3)];
  const d = FD.create(synthetic(400, R, rows), { settled: () => -1 });
  d.pacing.setBar({ silent: () => false, format: () => ({ lines: 1, d: 900, flag3: false }) });
  d.play();
  for (let now = 1000; now < 2000; now += 16) d.pacing.run(now);
  d.pause();
  assert.strictEqual(d.cursor(), 0);
  assert.strictEqual(d.pacing.view, FAST);
  // once settled, the first answer: Full Match the pitch at once
  let S = -1;
  const e = FD.create(synthetic(400, R, rows), { settled: () => S });
  e.pacing.setBar({ silent: () => false, format: () => ({ lines: 1, d: 900, flag3: false }) });
  e.play();
  e.pacing.run(1000);
  assert.strictEqual(e.pacing.view, FAST);
  S = 399;
  for (let now = 1016; now < 1500; now += 16) e.pacing.run(now);
  e.pause();
  assert.strictEqual(e.pacing.view, PITCH);
  assert.ok(e.cursor() > 0);
  assert.notStrictEqual(COMMENTARY, FAST);
});
