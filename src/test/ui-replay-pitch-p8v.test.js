// P8-V: two playback faults the pages showed (docs/page-check-replay-corner.md).
//
// 1. Replays drawn tick by tick. The controller's update 0059d9f0 draws every
//    icon between its previous and current position by the step timer's
//    fraction (00998f10) on every update, whatever match it shows; a replay
//    is the replay match shown as +0x30 with view 1, so it is smoothed the
//    same way, over the replay's own timer (T x 0.125 ms by the bar speed).
//    The frame driver smoothed the live match only, so a replay showed 8
//    pictures a second at Real Time and 2 at the slowest speed.
// 2. The play page drew every match on the default 1100 x 750 pitch. The
//    original's match screen hands the stadium's length and width (match
//    info +8 / +0xc) to the pitch widget (00595180 -> 009d7380); with a
//    1170 x 690 stadium a corner taker standing at the flag was drawn 70
//    units beyond the goal line.
//
// Node (real world copy/engine-worlds/222-1051.js, skipped without it):
//   * the viewer's goal replay on a fake clock: between two replay ticks the
//     drawn frame is the lerp of the two frames by the replay timer's
//     fraction (ball, people, lift), at the replay's own speed (bar speed 1:
//     500 ms a tick); many pictures per tick; the tick's frame is reached at
//     the update; a paused/just-started replay draws frame() unchanged.
//     Negative control: frame() (what the screen drew before) gives one
//     picture per tick, and the same checks fail on it.
// Browser (CM_BROWSER=1, needs dist/cm0304-play.html and
// dist/cm0304-new-matches.html from src/build_pages.py):
//   * the play page draws the stadium's pitch (renderer layout = the
//     recording's length and width) and a corner taker waiting at the flag
//     is drawn inside the drawn pitch's corner;
//   * a goal replay on the new-matches page shows over 30 new pictures a
//     second (a new one at nearly every animation frame), as the live view
//     does; unsmoothed it was 8 or fewer.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const PC = require('../ui/pacing.js');

const ROOT = path.resolve(__dirname, '../..');
const WORLD = path.join(ROOT, 'copy/engine-worlds/222-1051.js');
const skip = fs.existsSync(WORLD) ? false : 'missing copy/engine-worlds/222-1051.js (original data)';

function finishedDriver() {
  const ED = require('../ui/engine-driver.js'), J = require('../../tools/match-oracle/js_frames.js');
  const world = J.readWorldFile(WORLD);
  const d = ED.create(world, ED.decodeSync(world), {});
  d.setMode(0);
  d.engine.finish();
  d.seek(100 * 60);
  return d;
}

// What the screen draws during a replay on a fake clock stepped by `dt` ms:
// [now, replay tick, prev index, index, drawn frame] per animation frame.
function sampleReplay(d, draw, dt, maxMs) {
  const out = [];
  let now = 0;
  while (d.replay.active && now < maxMs) {
    d.replay.run(now);
    if (!d.replay.active) break;
    out.push({ now, st: d.replay.state, f: draw(now) });
    now += dt;
  }
  return out;
}
const near = (a, b) => Math.abs(a - b) < 1e-9;

// The checks the fix must pass: between ticks the frame is the lerp of the
// update's two frames by 0059d9f0's fraction; pictures per tick well above 1.
function checkSmooth(d, samples, period) {
  const F = d.recording.frames, nf = d.recording.frameFields.length, np = d.recording.personFields.length;
  const bad = [];
  let moving = 0, mid = 0;
  for (const s of samples) {
    const { st, f } = s;
    if (st.prev === st.i) continue;
    // one tick per replay update: drawn from the frame shown before it
    if (st.i - st.prev !== 1) bad.push(`update from ${st.prev} to ${st.i}`);
    const a = F[st.prev], b = F[st.i];
    const k = PC.fraction(s.now, st.due, period);
    if (k < 0 || k > 1) bad.push(`fraction ${k} at ${s.now}`);
    if (!near(f.ball.x, a[7] + (b[7] - a[7]) * k) || !near(f.ball.y, a[8] + (b[8] - a[8]) * k)) bad.push(`ball at ${s.now}`);
    f.players.forEach((p, j) => {
      if (!p) return;
      const o = nf + j * np;
      if (a[o + 3] === 0xfe || b[o + 3] === 0xfe) return;
      if (!near(p.x, a[o] + (b[o] - a[o]) * k) || !near(p.y, a[o + 1] + (b[o + 1] - a[o + 1]) * k)) bad.push(`player ${j} at ${s.now}`);
    });
    if (k < 0.99) mid++;
    if (a[7] !== b[7] || a[8] !== b[8]) moving++;
  }
  // pictures: distinct ball positions per replay tick, over the ticks the
  // ball moves in (a still ball is one picture however it is drawn)
  const byTick = new Map();
  for (const s of samples) {
    const a = F[s.st.prev], b = F[s.st.i];
    if (s.st.prev === s.st.i || (a[7] === b[7] && a[8] === b[8])) continue;
    if (!byTick.has(s.st.tick)) byTick.set(s.st.tick, new Set());
    byTick.get(s.st.tick).add(s.f.ball.x + ',' + s.f.ball.y);
  }
  let pics = 0;
  for (const v of byTick.values()) pics += v.size;
  return { bad, mid, moving, perTick: byTick.size ? pics / byTick.size : 0 };
}

test('replay frames are drawn between ticks by the replay timer (0059d9f0), at the replay speed; frame() alone is caught', { skip, timeout: 600000 }, () => {
  const d = finishedDriver();
  assert.ok(d.replay.view(4), 'the goals list has a goal');
  // just started: no update yet, frame() unchanged
  const f0 = d.frame(), s0 = d.smoothFrame(0);
  assert.deepStrictEqual([s0.ball.x, s0.ball.y, s0.tick], [f0.ball.x, f0.ball.y, f0.tick]);
  assert.strictEqual(s0.event, 'replay');

  // Real Time (bar speed 3): 125 ms a tick, an animation frame every 16 ms
  const fixed = sampleReplay(d, now => d.smoothFrame(now), 16, 120000);
  assert.ok(fixed.length > 100, 'the replay ran');
  const r = checkSmooth(d, fixed, PC.pitchTickMs(3));
  assert.deepStrictEqual(r.bad.slice(0, 5), []);
  assert.ok(r.mid > fixed.length * 0.7, `drawn between ticks: ${r.mid} of ${fixed.length}`);
  assert.ok(r.perTick > 5, `pictures per tick ${r.perTick}`);
  assert.ok(fixed.every(s => s.f.event === 'replay'), 'replay frames keep the replay mark');

  // the slowest bar speed (1: 500 ms a tick): the fraction follows that timer
  d.replay.exit();
  assert.ok(d.replay.view(4));
  d.replay.setSpeed(1);
  const slow = sampleReplay(d, now => d.smoothFrame(now), 16, 20000);
  const rs = checkSmooth(d, slow, PC.pitchTickMs(1));
  assert.deepStrictEqual(rs.bad.slice(0, 5), []);
  assert.ok(rs.perTick > 20, `pictures per tick at speed 1: ${rs.perTick}`);
  // the update reaches the tick's own frame (fraction 1 at the deadline)
  const st = d.replay.state;
  const at = d.smoothFrame(st.due);
  const F = d.recording.frames;
  assert.deepStrictEqual([at.ball.x, at.ball.y], [F[st.i][7], F[st.i][8]]);

  // (negative control) the frames the screen drew before: one picture a tick
  d.replay.exit();
  assert.ok(d.replay.view(4));
  const old = sampleReplay(d, () => d.frame(), 16, 120000);
  const ro = checkSmooth(d, old, PC.pitchTickMs(3));
  assert.ok(ro.bad.length > 0, 'the lerp check catches unsmoothed frames');
  assert.ok(ro.perTick <= 1.01, `frame(): ${ro.perTick} pictures per tick`);
});

// -- the pages (CM_BROWSER=1) -------------------------------------------------------------------
const PLAY = path.join(ROOT, 'dist/cm0304-play.html'), NEW = path.join(ROOT, 'dist/cm0304-new-matches.html');
const browserSkip = (!process.env.CM_BROWSER ? 'set CM_BROWSER=1 to run the page check' : false)
  || (!fs.existsSync(PLAY) || !fs.existsSync(NEW) ? 'dist/cm0304-play.html or dist/cm0304-new-matches.html missing (src/build_pages.py)' : false);

test('pages: the play page draws the stadium\'s pitch and a corner taker at the flag inside it; a goal replay is smooth', { skip: browserSkip, timeout: 600000 }, async t => {
  const { playwright, launch, serve } = require('./browser-kit.js');
  const pw = playwright();
  if (!pw) { t.skip('Playwright not found'); return; }
  const server = await serve(ROOT);
  const browser = await launch(pw);
  const base = `http://127.0.0.1:${server.address().port}/dist/`;
  try {
    // ---- the play page: the pool's sixth club at home, the first club the
    // page then offers away (a league derby on a 1170 x 690 pitch in the
    // current pool), seeds fixed. Picked by position: no club names here.
    // The pitch must differ from the 1100 x 750 default for the check to
    // mean anything (asserted below).
    const page = await browser.newPage({ viewport: { width: 1100, height: 820 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(base + 'cm0304-play.html?seeds=101,7');
    const clubs = () => page.locator('[role="listbox"] [role="option"]');
    await clubs().nth(5).click();
    await clubs().first().click();
    await page.getByRole('button', { name: '下一步：阵容与战术' }).click();
    await page.getByRole('button', { name: '确定' }).click();
    // the pitch is drawn once the match runs (the tactics screen first)
    await page.waitForFunction(() => window.cmMatch && window.cmMatch.driver && window.cmMatch.driver.recording, null, { timeout: 60000 });
    await page.evaluate(() => { const d = window.cmMatch.driver; d.setMode(0); if (!d.state.running) d.play(); });
    await page.waitForFunction(() => window.cmMatch.screen.renderer && window.cmMatch.screen.renderer(), null, { timeout: 60000 });
    await page.evaluate(() => { const d = window.cmMatch.driver; d.pause(); const s = d.seek(45 * 60); return s && s.then ? s : null; });
    const r = await page.evaluate(() => {
      const R = window.cmMatch.screen.renderer(), d = window.cmMatch.driver, L = R.layout;
      const F = d.recording.frames, P = d.recording.pitch, nf = d.recording.frameFields.length, np = d.recording.personFields.length;
      // corner kicks: the ball dead within 15 of a corner; the taker waits nearest it at the restart
      const out = [];
      let last = -1e9;
      for (let i = 0; i < F.length; i++) {
        const row = F[i], bx = row[7], by = row[8];
        if (!((bx <= 15 || bx >= P.width - 15) && (by <= 15 || by >= P.length - 15)) || ((row[2] >>> 0) & 0x200) || row[0] - last < 200) continue;
        last = row[0];
        let k = i;
        while (k < F.length && !((F[k][2] >>> 0) & 0x200)) k++;
        if (k >= F.length) continue;
        const rr = F[k];
        let best = -1, bd = 1e9;
        for (let j = 0; j < 22; j++) { const o = nf + j * np; const q = Math.hypot(rr[o] - rr[7], rr[o + 1] - rr[8]); if (q < bd) { bd = q; best = j; } }
        const o = nf + best * np, w = F[k - 1];
        // only real corners: the taker waits within 20 of the flag
        const cx = w[o] < P.width / 2 ? 0 : P.width, cy = w[o + 1] < P.length / 2 ? 0 : P.length;
        if (Math.hypot(w[o] - cx, w[o + 1] - cy) > 20) continue;
        out.push({ tick: w[0], at: [w[o], w[o + 1]], screen: R.toScreen(w[o], w[o + 1]),
          flag: R.toScreen(cx, cy) });
      }
      return { L: { length: L.length, width: L.width, x0: L.originX, y0: L.originY, x1: L.originX + L.pitchX, y1: L.originY + L.pitchY },
        pitch: P, corners: out };
    });
    assert.deepStrictEqual(errors, []);
    assert.ok(r.pitch.length !== 1100 || r.pitch.width !== 750, 'a stadium off the default size: ' + JSON.stringify(r.pitch));
    assert.deepStrictEqual([r.L.length, r.L.width], [r.pitch.length, r.pitch.width], 'the renderer draws the stadium\'s pitch');
    assert.ok(r.corners.length >= 1, 'a corner in the first half');
    for (const c of r.corners) {
      // drawn by the flag (the taker waits within 20 units of it: 13 px at
      // this size) and not beyond the drawn lines by more than 2 px
      assert.ok(Math.abs(c.screen.x - c.flag.x) <= 13 && Math.abs(c.screen.y - c.flag.y) <= 13, JSON.stringify(c));
      assert.ok(c.screen.x >= r.L.x0 - 2 && c.screen.x <= r.L.x1 + 2 && c.screen.y >= r.L.y0 - 2 && c.screen.y <= r.L.y1 + 2, JSON.stringify([c, r.L]));
    }
    await page.close();

    // ---- the new-matches page: new-1's first goal replay ----
    const p2 = await browser.newPage({ viewport: { width: 1100, height: 820 } });
    await p2.goto(base + 'cm0304-new-matches.html?engine=new-1&t=150');
    await p2.waitForFunction(() => window.cmMatch && window.cmMatch.screen.renderer && window.cmMatch.screen.renderer(), null, { timeout: 60000 });
    const stats = await p2.evaluate(() => new Promise(done => {
      const R = window.cmMatch.screen.renderer(), d0 = R.draw.bind(R), rows = [];
      R.draw = f => { if (f && f.event === 'replay' && f.ball) rows.push([performance.now(), f.ball.x, f.ball.y]); return d0(f); };
      const t0 = performance.now();
      const poll = () => {
        const on = window.cmMatch.driver.replay.active;
        if ((rows.length > 120 && !on) || performance.now() - t0 > 180000) {
          let pics = 0;
          for (let i = 1; i < rows.length; i++) if (rows[i][1] !== rows[i - 1][1] || rows[i][2] !== rows[i - 1][2]) pics++;
          const secs = rows.length ? (rows[rows.length - 1][0] - rows[0][0]) / 1000 : 0;
          done({ draws: rows.length, secs, picsPerSec: secs ? pics / secs : 0, drawsPerSec: secs ? rows.length / secs : 0 });
        } else setTimeout(poll, 250);
      };
      poll();
    }));
    assert.ok(stats.draws > 120, JSON.stringify(stats));
    // a new picture at (nearly) every animation frame; unsmoothed it was one
    // per replay tick (8 a second at Real Time, 2 at the slowest speed)
    assert.ok(stats.picsPerSec > 30, `replay pictures a second ${stats.picsPerSec.toFixed(1)} of ${stats.drawsPerSec.toFixed(1)} draws`);
    await p2.close();
  } finally {
    await browser.close();
    server.close();
  }
});
