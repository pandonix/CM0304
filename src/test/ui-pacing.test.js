// Playback pacing (P3-UI4): src/ui/pacing.js and its use in the frame
// driver. The rules are the original match controller's (addresses in
// pacing.js): the rates of the three views at each speed, the hold a
// commentary line puts on the match, which view each watch mode uses, and
// that pacing never changes a frame.
//
// Node: synthetic recordings (no copy/ needed), plus the original's
// recording of match 222-1051 when copy/ has it.
// Browser (CM_BROWSER=1): the dev page with the original's recording; the
// clock holds while a commentary line is on the bar and the speed scales
// the hold; Full Match runs 8 ticks a second at every speed; fast-forward
// between highlights. Screenshots copy/ui-qa/ui4-*.png, numbers
// copy/ui-qa/ui4-report.json.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../ui/pacing.js');
const FD = require('../ui/frame-driver.js');

const ROOT = path.resolve(__dirname, '../..');
const SPEEDS = [0.5, 1, 2];

test('rates: the pitch 8 ticks a second at every speed, fast-forward 800 x speed, commentary 64', () => {
  assert.deepStrictEqual([1, 2, 3, 4, 5].map(P.pitchTickMs), [500, 250, 125, 75, 37]);
  assert.strictEqual(P.pitchTickMs(0), 125);           // anything else: 1000 -> 125 ms
  for (const s of SPEEDS) {
    assert.strictEqual(P.ticksPerSecond(P.VIEW.PITCH, s), 8);
    assert.strictEqual(P.ticksPerSecond(P.VIEW.COMMENTARY, s), 64);
  }
  assert.deepStrictEqual(SPEEDS.map(s => P.fastMs(40, s)), [100, 50, 25]);
  assert.deepStrictEqual(SPEEDS.map(s => P.ticksPerSecond(P.VIEW.FAST, s)), [400, 800, 1600]);
  assert.strictEqual(P.fastMs(3, 1), 3);                // 3 x 10 / 8 = 3.75 -> 3
  assert.strictEqual(P.fastMs(0, 1), 1);                // at least one tick counted
});

test('commentary times: hold d / speed (key unscaled), pitch lines 700 or d, clear times', () => {
  assert.deepStrictEqual(SPEEDS.map(s => P.holdMs(900, s, false)), [1800, 900, 450]);
  assert.deepStrictEqual(SPEEDS.map(s => P.holdMs(900, s, true)), [900, 900, 900]);
  assert.strictEqual(P.holdMs(1000, 3, false), 333);    // truncated
  assert.strictEqual(P.lineMs(P.VIEW.COMMENTARY, 1300, 2, {}), 650);
  assert.strictEqual(P.lineMs(P.VIEW.PITCH, 1300, 2, { playOn: true }), 700);
  assert.strictEqual(P.lineMs(P.VIEW.PITCH, 1300, 0.5, {}), 1300);
  assert.strictEqual(P.pitchClearMs(1300, { last: false }), 1300);
  assert.strictEqual(P.pitchClearMs(1300, { last: true }), 3000);
  assert.strictEqual(P.pitchClearMs(3500, { last: true }), 3500);
  assert.strictEqual(P.pitchClearMs(3500, { last: true, key: true }), 2000);
  assert.strictEqual(P.pitchClearMs(900, { last: true, behind: true }), 2000);
});

test('views: Full Match the pitch; highlights mode by mode; fast-forward between them', () => {
  const V = P.VIEW, lo = { level: 1 }, hi = { level: 2 };
  assert.deepStrictEqual([null, lo, hi].map(i => P.viewFor(0, i)), [V.PITCH, V.PITCH, V.PITCH]);
  assert.deepStrictEqual([null, lo, hi].map(i => P.viewFor(1, i)), [V.FAST, V.PITCH, V.PITCH]);
  assert.deepStrictEqual([null, lo, hi].map(i => P.viewFor(2, i)), [V.FAST, V.COMMENTARY, V.PITCH]);
  assert.deepStrictEqual([null, lo, hi].map(i => P.viewFor(3, i)), [V.FAST, V.COMMENTARY, V.COMMENTARY]);
});

test('highlight windows: lead by level, the 8-tick tail, overlaps merged', () => {
  const ev = (tick, lv) => [lv, 0, tick];
  const inc = P.incidents([ev(100, 0), ev(500, 1), ev(560, 1), ev(2000, 2), ev(3000, 0)], r => r[0]);
  assert.deepStrictEqual(inc, [{ start: 420, end: 568, level: 1, tick: 500 }, { start: 1840, end: 2008, level: 2, tick: 2000 }]);
});

// A synthetic recording: n ticks, the clock running on each, commentary
// events (level in the id) at given ticks.
function synthetic(n, events) {
  const frames = [];
  for (let t = 0; t < n; t++) frames.push([t, t, 0x40, 0, 0, 0, -1, 0, 0, 0]);
  const team = () => ({ name: 'T', short: 'T', squad: [], kit: { text: 0, fill: 0 }, gk: {} });
  return {
    frameFields: ['tick', 'clock', 'state', 'scoreHome', 'scoreAway', 'upSide', 'holder', 'ballX', 'ballY', 'ballZ'],
    personFields: ['x', 'y', 'heading', 'lift'], teams: [team(), team()], frames,
    events: events.map(([tick, lv, ms]) => [lv, ms || 0, tick, tick, -1, 0, -1, 1, 0, 0, -1, -1]),
  };
}
// Drive a paced driver in simulated time (16 ms frames) with a stand-in bar:
// each event shows one line of its ms; the bar is busy until that line's
// time has passed. Returns the tick after each frame.
function drive(d, ms, opts) {
  opts = opts || {};
  const bar = { until: -1, queue: [] };
  let now = 1000;
  d.pacing.setLevel(r => r[0]);
  d.pacing.setBusy(() => bar.queue.length > 0);
  const show = (ev, at) => { bar.until = at + ev.variant; d.pacing.lineShown(ev.variant, !!opts.key, at); };
  d.on('commentary', ev => { if (now >= bar.until && !bar.queue.length) show(ev, now); else bar.queue.push(ev); });
  d.play();
  d.pacing.run(now);
  const ticks = [];
  for (let t = 0; t <= ms; t += 16) {
    now = 1000 + t;
    if (bar.queue.length && now >= bar.until) show(bar.queue.shift(), now);
    d.pacing.run(now);
    ticks.push(d.frame().tick);
  }
  d.pause();
  return ticks;
}
const create = doc => FD.create(doc, {});

test('the driver: Full Match 8 ticks a second at every speed, no wait for commentary', () => {
  for (const s of SPEEDS) {
    const d = create(synthetic(400, [[10, 1, 900], [20, 2, 3000]]));
    d.setSpeed(s);
    const ticks = drive(d, 4000);
    // 4 s at 125 ms a tick: 32 ticks (the first frame is shown at play)
    assert.ok(Math.abs(ticks[ticks.length - 1] - 32) <= 1, `speed ${s}: ${ticks[ticks.length - 1]}`);
  }
});

test('the driver: a commentary line holds the match d / speed, then 64 ticks a second', () => {
  for (const s of SPEEDS) {
    const d = create(synthetic(3000, [[50, 3, 900]]));
    d.setSpeed(s);
    d.setMode(3);                               // Only Commentary: the event's window is commentary pace
    const ticks = drive(d, 6000);
    const at = i => ticks[Math.floor(i / 16)];
    const start = 50 - P.LEAD[2];               // window start (level 2 lead, from 50 clamped to 0)
    assert.strictEqual(start < 0 ? 0 : start, 0);
    // the window [0, 58]: commentary pace up to tick 50, held there for the line
    const reach = ticks.indexOf(50) * 16;
    const leave = ticks.findIndex(k => k > 50) * 16;
    const hold = leave - reach;
    const want = P.holdMs(900, s, false);
    assert.ok(Math.abs(hold - want) <= 32, `speed ${s}: held ${hold} ms, want ${want}`);
    // 50 ticks at 64 a second before the event
    assert.ok(Math.abs(reach - 50 * 1000 / 64) <= 48, `speed ${s}: reached tick 50 after ${reach} ms`);
    // then fast-forward after the window: 800 x speed ticks a second
    const a = at(leave + 1000), b = at(leave + 2000);
    const rate = b - a;
    const fast = P.ticksPerSecond(P.VIEW.FAST, s);
    assert.ok(b >= 2999 || Math.abs(rate - fast) <= fast * 0.1, `speed ${s}: fast ${rate}/s, want ${fast}`);
  }
});

test('the driver: a key event holds unscaled; Key mode shows the pitch for level 2', () => {
  const d = create(synthetic(3000, [[200, 1, 900]]));
  d.setSpeed(2); d.setMode(3);
  const ticks = drive(d, 4000, { key: true });
  const hold = (ticks.findIndex(k => k > 200) - ticks.indexOf(200)) * 16;
  assert.ok(Math.abs(hold - 900) <= 32, `held ${hold}`);
  const k = create(synthetic(3000, [[500, 2, 900]]));
  k.pacing.setLevel(r => r[0]);
  k.setMode(2);
  assert.strictEqual(k.pacing.viewAt(100), P.VIEW.FAST);
  assert.strictEqual(k.pacing.viewAt(400), P.VIEW.PITCH);
  assert.strictEqual(k.pacing.viewAt(508), P.VIEW.PITCH);
  assert.strictEqual(k.pacing.viewAt(509), P.VIEW.FAST);
  k.setMode(0);
  assert.strictEqual(k.pacing.viewAt(100), P.VIEW.PITCH);
});

test('the driver: commentary passed while fast-forwarding is not read out, only reported', () => {
  const d = create(synthetic(3000, [[100, 0, 900], [1000, 1, 900]]));
  d.setMode(2);
  const shown = [];
  d.on('commentary', ev => shown.push(ev.tick));
  drive(d, 3000);
  assert.deepStrictEqual(shown, [1000]);
  assert.deepStrictEqual(d.state.report.map(e => e.tick), [100, 1000]);
});

// The original's recording: pacing shows every frame in order, unchanged.
const REC = path.join(ROOT, 'copy/match-frames/222-1051.js');
test('the recording: paced playback shows every recorded frame in order, rows unchanged',
  { skip: !fs.existsSync(REC) ? 'copy/match-frames/222-1051.js missing' : false, timeout: 120000 }, t => {
    const g = {};
    new Function('window', fs.readFileSync(REC, 'utf8'))(g);
    const doc = g.CM_MATCH_FRAMES;
    const before = JSON.stringify(doc.frames);
    for (const mode of [0, 2]) {
      const d = create(doc);
      d.setMode(mode);
      d.pacing.setLevel(r => (r[0] % 97 === 0 ? 2 : r[0] % 13 === 0 ? 1 : 0));
      let now = 0;
      d.play();
      t.after(() => d.pause());
      // simulated time in 200 ms slices (the stepper drops lag over 250 ms)
      let prev = 0, views = new Set();
      for (let i = 0; i < 400000 && !d.state.finished; i++) {
        now += 200;
        d.pacing.run(now);
        const c = d.cursor();
        assert.ok(c >= prev && c - prev <= 400, `mode ${mode}: cursor ${prev} -> ${c}`);
        prev = c;
        views.add(d.pacing.view);
      }
      assert.ok(d.state.finished, `mode ${mode}: finished`);
      // full time: the first frame with the finished bit (frame-driver step)
      const end = doc.frames.findIndex(f => (f[2] >>> 0) & 0x8000000);
      assert.strictEqual(d.cursor(), end >= 0 ? end : doc.frames.length - 1);
      if (mode) assert.ok(views.has(P.VIEW.FAST) && views.has(P.VIEW.PITCH), [...views].join());
      d.pause();
    }
    assert.strictEqual(JSON.stringify(doc.frames), before);
  });

// -- the page (CM_BROWSER=1) ------------------------------------------------------------
const browserSkip = (!process.env.CM_BROWSER ? 'set CM_BROWSER=1 to run the page check' : false)
  || (!fs.existsSync(REC) ? 'copy/match-frames/222-1051.js missing' : false)
  || (!fs.existsSync(path.join(ROOT, 'copy/ui-build/match-data.js')) ? 'copy/ui-build/match-data.js missing (run python3 -I src/build.py)' : false);

test('the page: Full Match 8 ticks a second at every speed; the clock holds while a line is shown, d / speed',
  { skip: browserSkip, timeout: 300000 }, async t => {
    const { playwright, launch, serve } = require('./browser-kit.js');
    const pw = playwright();
    if (!pw) { t.skip('Playwright not found'); return; }
    const shots = path.join(ROOT, 'copy/ui-qa');
    fs.mkdirSync(shots, { recursive: true });
    const server = await serve(ROOT);
    const browser = await launch(pw);
    t.after(async () => { await browser.close(); server.close(); });
    const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    await page.goto(`http://127.0.0.1:${server.address().port}/src/index.html?frames=222-1051&autoplay=0`);
    await page.waitForFunction(() => window.cmMatch && window.cmMatch.driver && window.cmMatch.driver.pacing, null, { timeout: 60000 });
    await page.waitForTimeout(500);
    const report = { full: {}, commentary: {}, key: null };

    // -- Full Match: the 2D pitch, 8 ticks a second whatever the speed
    await page.evaluate(() => window.cmMatch.screen.selectPanel('hilg', true));
    for (const s of SPEEDS) {
      report.full[s] = await page.evaluate(async s => {
        const d = window.cmMatch.driver;
        d.setSpeed(s); d.setMode(0); d.play();
        await new Promise(ok => setTimeout(ok, 300));
        const k0 = d.frame().tick, t0 = performance.now();
        await new Promise(ok => setTimeout(ok, 4000));
        const r = { ticksPerSecond: (d.frame().tick - k0) / ((performance.now() - t0) / 1000), view: d.pacing.view };
        d.pause();
        return r;
      }, s);
    }
    await page.screenshot({ path: path.join(shots, 'ui4-01-full-match-pitch.png') });

    // -- Only Commentary from just before a highlight: every line the bar
    // shows is logged with its time and hold; the tick is sampled every 4 ms
    await page.evaluate(() => window.cmMatch.screen.selectPanel('bmin', true));
    for (const s of SPEEDS) {
      report.commentary[s] = await page.evaluate(async ({ s, n }) => {
        const d = window.cmMatch.driver, P = window.CMPacing;
        d.setSpeed(s); d.setMode(3);
        const F = d.recording.frames;
        const inc = d.pacing.incidents().filter(i => i.start > d.frame().tick + 200)[n];
        const idx = F.findIndex(f => f[0] >= inc.start - 40);
        d.seek(F[idx][1] * 60 / 320);
        const lines = [], samples = [];
        // with the engine's events the controller's bar shows the lines
        // (P3-UI6, the 'bar' event); its hold in the commentary view
        let on = true;
        if (!d.pacing.barActive()) return { error: 'the bar is not active' };
        d.on('bar', b => {
          if (!on || b.type !== 'line' || b.view !== P.VIEW.COMMENTARY) return;
          const key = b.key || b.flag3;
          lines.push({ at: b.at, tick: d.frame().tick, ms: b.d, key, hold: b.lineMs, want: P.holdMs(b.d, d.state.speed, key) });
        });
        const probe = setInterval(() => samples.push([performance.now(), d.frame().tick, d.pacing.view]), 4);
        d.play();
        const t0 = performance.now();
        while (performance.now() - t0 < 8000 && d.frame().tick <= inc.end + 40) await new Promise(ok => setTimeout(ok, 20));
        d.pause();
        clearInterval(probe);
        on = false;
        // each line: how long the tick it was shown at stayed on screen
        // (until the next line's own hold, or the next tick)
        for (const l of lines) {
          const after = samples.filter(x => x[0] >= l.at);
          const moved = after.find(x => x[1] !== l.tick);
          const next = lines.find(m => m.at > l.at);
          l.stood = moved ? Math.round(moved[0] - l.at) : null;
          l.nextLineAt = next ? Math.round(next.at - l.at) : null;
          l.sampledFor = Math.round(samples[samples.length - 1][0] - l.at);
        }
        // rate between holds: from the end of a line's hold to the next
        // line, the ticks gained over the time (the commentary view only)
        let fk = 0, ft = 0;
        lines.forEach((l, i) => {
          const m = lines[i + 1];
          if (!m || l.nextLineAt == null || l.nextLineAt - l.hold < 50) return;
          fk += m.tick - l.tick; ft += l.nextLineAt - l.hold;
        });
        // the commentary view's own rate where it runs: the most ticks
        // gained in any 250 ms of it (P3-UI6: after a hold the bar's line
        // timer, periodic, can keep the match waiting for the next record)
        let peak = 0;
        for (let i = 0, j = 0; i < samples.length; i++) {
          while (j < samples.length && samples[j][0] - samples[i][0] < 250) j++;
          if (j >= samples.length) break;
          if (samples.slice(i, j + 1).every(x => x[2] === P.VIEW.COMMENTARY)) peak = Math.max(peak, samples[j][1] - samples[i][1]);
        }
        return { inc, lines: lines.map(l => ({ tick: l.tick, ms: l.ms, key: l.key, hold: l.hold, want: l.want, stood: l.stood, nextLineAt: l.nextLineAt, sampledFor: l.sampledFor })),
          freeTicksPerSecond: ft ? fk / (ft / 1000) : null, freeMs: Math.round(ft), peakTicksPerSecond: peak * 4,
          views: [...new Set(samples.map(x => x[2]))] };
      }, { s, n: 2 });
      if (s === 1) await page.screenshot({ path: path.join(shots, 'ui4-02-commentary-hold.png') });
    }

    // -- Key: fast-forward between highlights, the pitch inside one
    await page.evaluate(() => window.cmMatch.screen.selectPanel('hilg', true));
    report.key = await page.evaluate(async () => {
      const d = window.cmMatch.driver;
      d.setSpeed(1); d.setMode(2);
      const F = d.recording.frames;
      const inc = d.pacing.incidents().find(i => i.level >= 2 && i.start > d.frame().tick + 2000);
      const idx = F.findIndex(f => f[0] >= inc.start - 1600);
      d.seek(F[idx][1] * 60 / 320);
      const samples = [];
      const probe = setInterval(() => samples.push([performance.now(), d.frame().tick, d.pacing.view]), 4);
      d.play();
      const t0 = performance.now();
      while (performance.now() - t0 < 6000 && d.pacing.view !== 1) await new Promise(ok => setTimeout(ok, 5));
      const reachedPitchAfter = performance.now() - t0;
      await new Promise(ok => setTimeout(ok, 2000));
      d.pause();
      clearInterval(probe);
      const rate = v => {
        let ms = 0, k = 0;
        for (let i = 1; i < samples.length; i++) if (samples[i - 1][2] === v && samples[i][2] === v) { ms += samples[i][0] - samples[i - 1][0]; k += samples[i][1] - samples[i - 1][1]; }
        return ms > 200 ? k / (ms / 1000) : null;
      };
      return { inc, reachedPitchAfter, fastTicksPerSecond: rate(2), pitchTicksPerSecond: rate(1), viewNow: d.pacing.view };
    });
    await page.screenshot({ path: path.join(shots, 'ui4-03-key-highlight-pitch.png') });
    // between highlights: the empty pitch while fast-forwarding
    await page.evaluate(async () => {
      const d = window.cmMatch.driver;
      const inc = d.pacing.incidents().find(i => i.start > d.frame().tick + 3000);
      const F = d.recording.frames;
      d.seek(F[F.findIndex(f => f[0] >= inc.start - 2400)][1] * 60 / 320);
      d.play();
      await new Promise(ok => setTimeout(ok, 400));
      d.pause();
    });
    await page.screenshot({ path: path.join(shots, 'ui4-04-key-fast-forward.png') });
    report.errors = errors;
    fs.writeFileSync(path.join(shots, 'ui4-report.json'), JSON.stringify(report, null, 1));

    assert.deepStrictEqual(errors, []);
    for (const s of SPEEDS) {
      assert.ok(Math.abs(report.full[s].ticksPerSecond - 8) < 0.5, `Full Match at ${s}: ${report.full[s].ticksPerSecond}`);
      assert.strictEqual(report.full[s].view, P.VIEW.PITCH);
      const c = report.commentary[s];
      assert.ok(c.lines.length >= 2, `speed ${s}: lines ${JSON.stringify(c)}`);
      for (const l of c.lines) {
        assert.strictEqual(l.hold, l.want, `speed ${s}: ${JSON.stringify(l)}`);
        // the clock stands still for the hold (to 4 ms samples and a
        // 16 ms animation frame), unless the next line comes first
        if (l.nextLineAt != null && l.nextLineAt < l.hold + 40) continue;
        if (l.sampledFor < l.hold + 60) continue;      // sampling ended first
        assert.ok(l.stood != null && l.stood >= l.hold - 8 && l.stood <= l.hold + 60, `speed ${s}: ${JSON.stringify(l)}`);
      }
      // between holds the commentary view runs at 64 ticks a second, never faster
      if (c.freeMs > 400) assert.ok(c.freeTicksPerSecond < 74 && Math.abs(c.peakTicksPerSecond - 64) < 12, `speed ${s}: between holds ${JSON.stringify(c)}`);
    }
    const k = report.key;
    assert.ok(k.fastTicksPerSecond > 600 && k.fastTicksPerSecond < 900, `fast-forward ${k.fastTicksPerSecond}`);
    assert.ok(k.pitchTicksPerSecond == null || Math.abs(k.pitchTicksPerSecond - 8) < 1, `pitch in Key ${k.pitchTicksPerSecond}`);
    assert.strictEqual(k.viewNow, P.VIEW.PITCH);
  });
