// P3-UI5: the session's highlight lists (src/core/incidents.js rules,
// src/io/highlights.js builder), the quiet-tick skip of the 2D view and
// the drawing between pitch ticks (src/ui/pacing.js, frame-driver.js).
//
// Node: the rules on their own; the stepper's ticks per update against the
// rule on synthetic flags; the lists the engine worker builds for the
// sample matches against the original's builder run in Unicorn
// (tools/match-oracle/highlights_oracle.py -> copy/highlights/*.json),
// and the quiet skip and smoothing on a whole match.
// Browser (CM_BROWSER=1): the dev page with the live engine; Full Match
// stays at 8 updates a second while quiet ticks pass in one update, the
// drawing moves between ticks, Key and Only Commentary follow the lists.
// Screenshots copy/ui-qa/ui5-*.png, numbers copy/ui-qa/ui5-report.json.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../ui/pacing.js');
const I = require('../core/incidents.js');

const ROOT = path.resolve(__dirname, '../..');
const EVENTS_CFG = path.join(ROOT, 'copy/CM0304-MC/data/match events/events.cfg');
const worldFile = id => path.join(ROOT, `copy/engine-worlds/${id}.js`);
const oracleFile = id => path.join(ROOT, `copy/highlights/${id}.json`);
const SAMPLES = ['222-1051', '222-1062', '222-1456'];

test('rules: goal codes (008ea8f0), no-merge codes (008ea810), the importance switch (008eadd0)', () => {
  const goals = [0x1fce, 0x1fcf, 0x1fd5, 0x2011, 0x201a, 0x201b, 0x2114, 0x21ef, 0x2212, 0x2214];
  for (let c = 0x1f00; c < 0x2300; c++) assert.strictEqual(I.goalEvent(c), goals.includes(c) ? 1 : 0, c.toString(16));
  const stops = [0x1fd4, 0x2002, 0x2003, 0x2004, 0x20f1, 0x20f2, 0x20f3];
  for (let c = 0x1f00; c < 0x2300; c++) assert.strictEqual(I.mergeStop(c), stops.includes(c) ? 1 : 0, c.toString(16));
  // a few codes of each outcome, and the codes past the table
  const want = { 0x1f40: 0, 0x1f41: 1, 0x1f45: 2, 0x1f55: 3, 0x1f56: 4, 0x1f58: 5, 0x1f74: 6, 0x1f7a: 7, 0x1fd0: 8,
    0x1ff7: 9, 0x1ff9: 10, 0x210a: 11, 0x1f48: 0, 0x1f49: 12, 0x1f4d: 12, 0x2211: 12, 0x2212: 12 };
  for (const [c, k] of Object.entries(want)) assert.strictEqual(I.outcome(Number(c)), k, Number(c).toString(16));
  let n = 0;
  for (let c = 8000; c <= 8720; c++) if (I.outcome(c) !== 12) n++;
  assert.ok(n > 400 && n < 721, `${n} codes with an outcome`);
});

test('the session view (005ae9c0 with 005a5fa0) for each watch mode and highlight kind', () => {
  const inc = (kind, level, start = 100, end = 200) => ({ kind, level, start, end, startIdx: 1, endIdx: 2 });
  const v = (mode, i, t) => P.sessionView(mode, i, t).view;
  const { PITCH, FAST, COMMENTARY } = P.VIEW;
  // before a highlight: Full Match the pitch, the others fast-forward
  assert.strictEqual(v(0, inc(3, 5), 50), PITCH);
  assert.strictEqual(v(1, inc(3, 5), 50), FAST);
  assert.deepStrictEqual(P.sessionView(0, inc(3, 5), 50).until, 100);
  assert.deepStrictEqual(P.sessionView(0, null, 50).until, 290);
  assert.deepStrictEqual(P.sessionView(2, null, 50).until, 530);
  // inside: play highlights by importance; card-like in Extended; the rest commentary
  assert.deepStrictEqual([0, 1, 2, 3].map(m => v(m, inc(3, 5), 150)), [PITCH, PITCH, PITCH, COMMENTARY]);
  assert.deepStrictEqual([0, 1, 2, 3].map(m => v(m, inc(3, 3), 150)), [PITCH, PITCH, FAST, COMMENTARY]);
  assert.deepStrictEqual([0, 1, 2, 3].map(m => v(m, inc(2, 6), 150)), [PITCH, PITCH, COMMENTARY, COMMENTARY]);
  assert.deepStrictEqual([0, 1, 2, 3].map(m => v(m, inc(1, 6), 150)), [PITCH, COMMENTARY, COMMENTARY, COMMENTARY]);
  assert.strictEqual(P.sessionView(3, inc(3, 5), 150).until, 190);       // commentary: 40 ticks at a time
  assert.strictEqual(P.sessionView(1, inc(3, 5, 100, -1), 150).until, Infinity);   // still open
  assert.strictEqual(P.topLevel(inc(3, 6), 4), false);
  assert.strictEqual(P.topLevel(inc(3, 7), 4), true);
  // current(): the first highlight not ended
  const list = [inc(3, 5, 0, 10), inc(3, 5, 20, 30), inc(3, 5, 40, -1)];
  assert.strictEqual(P.current(list, 9), list[0]);
  assert.strictEqual(P.current(list, 10), list[1]);
  assert.strictEqual(P.current(list, 35), list[2]);
  assert.strictEqual(P.current(list, 1e6), list[2]);
  // rows back to lists
  const rows = [[2, 5, 1, 3, 10, 6, 11, 8, 20, 5, 3, 1, -1, -1, -1], [4, 9, 2, 4, 12, 9, 13, 10, -1, 7, 3, 2, 5, 6, 7]];
  const ls = P.listsOf(rows);
  assert.deepStrictEqual(ls.map(l => l.length), [0, 0, 1, 0, 1]);
  assert.deepStrictEqual(ls[4][0], { start: 9, startIdx: 2, endIdx: 4, firstId: 12, firstTick: 9, keyId: 13, keyTick: 10, end: -1, level: 7,
    kind: 3, minute: 2, replay: [5, 6, 7] });
});

test('the quiet-tick rule (0059ceb0): the controller\'s conditions and the bar\'s', () => {
  const inc = { start: 100, end: 300 };
  const base = { quiet: true, t: 200, until: 300, inc, mode: 1, barSettled: true };
  assert.strictEqual(P.quietOk(base), true);
  assert.strictEqual(P.quietOk(Object.assign({}, base, { quiet: false })), false);
  assert.strictEqual(P.quietOk(Object.assign({}, base, { t: 300 })), false);           // the stretch has ended
  assert.strictEqual(P.quietOk(Object.assign({}, base, { barSettled: false })), false);
  assert.strictEqual(P.quietOk(Object.assign({}, base, { t: 148 })), false);           // 48 ticks into the highlight
  assert.strictEqual(P.quietOk(Object.assign({}, base, { t: 149 })), true);
  assert.strictEqual(P.quietOk(Object.assign({}, base, { t: 260, until: 400 })), false);   // 40 ticks before its end
  assert.strictEqual(P.quietOk(Object.assign({}, base, { t: 259 })), true);
  assert.strictEqual(P.quietOk(Object.assign({}, base, { t: 120, mode: 0 })), true);  // Full Match: no edges
  assert.strictEqual(P.quietOk(Object.assign({}, base, { inc: { start: 100, end: -1 } })), false);   // open: end - 40 < t
  // the bar: on the last line, and nothing waiting or the shown event 16+ ticks old
  assert.strictEqual(P.barSettled({ t: 100, lines: 2, line: 0, waiting: false }), false);
  assert.strictEqual(P.barSettled({ t: 100, lines: 2, line: 1, waiting: false }), true);
  assert.strictEqual(P.barSettled({ t: 100, lines: 0, line: 0, waiting: false }), true);
  assert.strictEqual(P.barSettled({ t: 100, lines: 1, line: 0, waiting: true, barTick: 83 }), true);
  assert.strictEqual(P.barSettled({ t: 100, lines: 1, line: 0, waiting: true, barTick: 84 }), false);
  assert.strictEqual(P.barSettled({ t: 100, lines: 0, line: 0, waiting: true, barTick: null }), false);
});

test('stepper: one PITCH update steps one tick and then every quiet tick after it, 8 updates a second', () => {
  // frames 0..N with quiet flags; the io steps one frame at a time
  const quiet = [0, 0, 1, 1, 1, 0, 0, 1, 0, 0, 0, 1, 1, 0, 0, 0];
  let cur = 0;
  const io = { tick: () => cur, step: () => (cur + 1 < quiet.length ? (cur++, true) : false), viewAt: () => P.VIEW.PITCH,
    quiet: () => quiet[cur] === 1 && cur + 1 < quiet.length };
  const pc = P.create({});
  const seen = [];
  for (let now = 0; now <= 1000 && cur + 1 < quiet.length; now += 125) { const a = cur; pc.run(now, io); seen.push([a, cur]); }
  // after a step to frame i, step on while frame i is quiet
  const want = [];
  for (let i = 0, guard = 0; i + 1 < quiet.length && guard < 20; guard++) {
    let j = i + 1;
    while (quiet[j] === 1 && j + 1 < quiet.length) j++;
    want.push([i, j]);
    i = j;
  }
  assert.deepStrictEqual(seen.slice(0, want.length), want);
  assert.deepStrictEqual(pc.state.perUpdate.slice(0, 4), [1, 4, 1, 2]);
  assert.strictEqual(pc.state.quietTicks, quiet.slice(1).filter((x, i) => x === 1 && i + 2 < quiet.length).length);
  // the drawing's fraction: 0 just after an update, 1 at the next, not clamped
  assert.strictEqual(P.fraction(1000, 1125, 125), 0);
  assert.strictEqual(P.fraction(1062.5, 1125, 125), 0.5);
  assert.strictEqual(P.fraction(1150, 1125, 125), 1.2);
});

// -- the original's builder (Unicorn) against the port, and a whole match
const have = id => fs.existsSync(worldFile(id)) && fs.existsSync(oracleFile(id)) && fs.existsSync(EVENTS_CFG);
const nodeSkip = SAMPLES.some(have) ? false : 'copy/highlights/*.json (tools/match-oracle/highlights_oracle.py) or the worlds missing';

function liveRun(id, eventBytes) {
  const ED = require('../ui/engine-driver.js');
  const EW = require('../io/engine-world.js');
  const J = require('../../tools/match-oracle/js_frames.js');
  const world = J.readWorldFile(worldFile(id));
  const bytes = ED.decodeSync(world);
  return { ED, world, bytes, live: () => EW.liveMatch(world, s => bytes.get(s), { eventBytes }) };
}
const bytesOfCfg = () => require('../io/engine-world.js').parseEventBytes(fs.readFileSync(EVENTS_CFG, 'utf16le'));
const asOracle = l => ({ start: l.start, startIdx: l.startIdx, endIdx: l.endIdx, first: { id: l.firstId, tick: l.firstTick },
  key: { id: l.keyId, tick: l.keyTick }, end: l.end, level: l.level, kind: l.kind, minute: l.minute, replay: l.replay });

for (const id of SAMPLES) {
  test(`highlight lists of ${id}: the engine worker's equal the original builder's (005aec90 in Unicorn)`,
    { skip: have(id) ? false : `copy/highlights/${id}.json or its world missing`, timeout: 300000 }, () => {
      const want = JSON.parse(fs.readFileSync(oracleFile(id), 'utf8'));
      assert.strictEqual(want.status, 'ok');
      const live = liveRun(id, bytesOfCfg()).live();
      while (live.playOne());
      assert.strictEqual(live.cost.highlightsError, undefined);
      assert.strictEqual(live.doc.quiet.length, live.doc.frames.length);
      const got = P.listsOf(live.doc.highlights).map(l => l.map(asOracle));
      const exp = want.lists.map(l => l.map(x => ({ start: x.start, startIdx: x.startIdx, endIdx: x.endIdx,
        first: { id: x.first.id, tick: x.first.tick }, key: { id: x.key.id, tick: x.key.tick }, end: x.end, level: x.level,
        kind: x.kind, minute: x.minute, replay: x.replay })));
      assert.deepStrictEqual(got.map(l => l.length), exp.map(l => l.length));
      for (let L = 0; L < 5; L++) for (let i = 0; i < exp[L].length; i++) assert.deepStrictEqual(got[L][i], exp[L][i], `list ${L} #${i}`);
    });
}

test('a whole match paced: every watch mode reaches full time; quiet ticks pass in one update; the drawing moves between ticks',
  { skip: have('222-1051') ? false : 'copy/engine-worlds/222-1051.js missing', timeout: 300000 }, () => {
    const { ED, world, bytes } = liveRun('222-1051', null);
    const eventBytes = bytesOfCfg();
    const out = {};
    for (const mode of [0, 1, 2, 3]) {
      const d = ED.create(world, bytes, { eventBytes });
      d.engine.finish();
      d.setMode(mode);
      const Q = d.recording.quiet, F = d.recording.frames;
      const views = new Set();
      let now = 0, bad = null, mids = 0, moved = 0;
      while (!d.state.finished && now < 4000e3) {
        const a = d.cursor(), u = d.pacing.stats.pitchUpdates, v0 = d.pacing.view;
        d.pacing.run(now);
        const b = d.cursor();
        views.add(d.pacing.view);
        // one PITCH update of more than one tick passed only quiet frames
        const one = v0 === P.VIEW.PITCH && d.pacing.view === P.VIEW.PITCH && d.pacing.stats.pitchUpdates === u + 1;
        if (one && b - a > 1) for (let i = a + 1; i < b; i++) if ((Q[i] & 1) !== 1 && !bad) bad = { a, b, i };
        if (mode === 0 && one && b === a + 1 && mids < 2000) {
          // halfway to the next update the ball is drawn halfway
          const due = d.pacing.stats.due, f0 = d.frame(), sm = d.smoothFrame(due - 62.5);
          const pa = F[a], want = pa[7] + (f0.ball.x - pa[7]) * 0.5;
          assert.ok(Math.abs(sm.ball.x - want) < 1e-9, `frame ${b}`);
          if (pa[7] !== f0.ball.x) moved++;
          mids++;
        }
        now += 16;
      }
      assert.strictEqual(bad, null, JSON.stringify(bad));
      assert.ok(d.state.finished, `mode ${mode} reached ${d.frame().tick}`);
      out[mode] = { views: [...views].sort(), seconds: now / 1000, quietTicks: d.pacing.stats.quietTicks, updates: d.pacing.stats.pitchUpdates };
      if (mode === 0) assert.ok(moved > 1000, `ball moved in ${moved} of ${mids}`);
    }
    // Full Match: all on the pitch; quiet ticks shorten it
    assert.deepStrictEqual(out[0].views, [P.VIEW.PITCH]);
    assert.ok(out[0].quietTicks > 5000, JSON.stringify(out[0]));
    assert.ok(out[0].seconds < 35549 / 8, JSON.stringify(out[0]));
    // Key: fast-forward between highlights, the pitch inside; Only Commentary never the pitch
    assert.ok(out[2].views.includes(P.VIEW.FAST) && out[2].views.includes(P.VIEW.PITCH), JSON.stringify(out[2]));
    assert.ok(!out[3].views.includes(P.VIEW.PITCH), JSON.stringify(out[3]));
    assert.ok(out[1].seconds > out[2].seconds && out[2].seconds > out[3].seconds, JSON.stringify(out));
  });

// -- the page (CM_BROWSER=1) ------------------------------------------------------------
const browserSkip = (!process.env.CM_BROWSER ? 'set CM_BROWSER=1 to run the page check' : false)
  || (!fs.existsSync(worldFile('222-1051')) ? 'copy/engine-worlds/222-1051.js missing' : false)
  || (!fs.existsSync(path.join(ROOT, 'copy/ui-build/engine-core.js')) ? 'copy/ui-build/engine-core.js missing (run python3 -I src/build.py)' : false);

test('the page: 8 updates a second with quiet ticks passed in one; smooth drawing; Key and Only Commentary follow the lists',
  { skip: browserSkip, timeout: 600000 }, async t => {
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
    await page.goto(`http://127.0.0.1:${server.address().port}/src/index.html?engine=222-1051`);
    await page.waitForFunction(() => window.cmMatch && window.cmMatch.driver && window.cmMatch.driver.engine, null, { timeout: 60000 });
    await page.evaluate(() => { window.cmMatch.driver.pause(); window.cmMatch.screen.selectPanel('hilg', true); });
    const report = {};

    // -- Full Match across a restart: rAF samples of the tick and the drawn ball
    report.full = await page.evaluate(async () => {
      const d = window.cmMatch.driver;
      d.setSpeed(1); d.setMode(0);
      // the whole match first (the lists are then final); a run of quiet
      // frames after minute 5
      await d.engine.finish();
      await d.seek(5 * 60);
      const R = d.recording;
      let at = -1;
      for (let i = d.cursor() + 40; i < R.frames.length - 200; i++) {
        let n = 0;
        while ((R.quiet[i + n] & 1) === 1) n++;
        if (n >= 12) { at = i; break; }
      }
      if (at < 0) return { error: 'no quiet run' };
      await d.seek(R.frames[at - 24][1] * 60 / 320);
      const samples = [];
      let on = true;
      const tickFrame = () => { if (!on) return; const f = d.smoothFrame(performance.now()); samples.push([performance.now(), f.tick, f.ball.x, f.ball.y, d.cursor()]); requestAnimationFrame(tickFrame); };
      const u0 = d.pacing.stats.pitchUpdates, k0 = d.frame().tick, t0 = performance.now();
      d.play(); requestAnimationFrame(tickFrame);
      await new Promise(ok => setTimeout(ok, 6000));
      on = false; d.pause();
      const secs = (performance.now() - t0) / 1000;
      // updates: cursor changes in the samples; multi-tick ones over quiet frames only
      const ups = [];
      for (let i = 1; i < samples.length; i++) if (samples[i][4] !== samples[i - 1][4]) ups.push([samples[i - 1][4], samples[i][4]]);
      const multi = ups.filter(([a, b]) => b - a > 1);
      const multiQuiet = multi.every(([a, b]) => { for (let i = a + 1; i < b; i++) if ((R.quiet[i] & 1) !== 1) return false; return true; });
      // the drawn ball between updates: distinct positions per tick shown
      let distinct = 0, ticks = 0, prevKey = null, last = null;
      for (const s of samples) {
        const key = s[2] + ',' + s[3];
        if (s[4] !== last) { ticks++; last = s[4]; }
        if (key !== prevKey) { distinct++; prevKey = key; }
      }
      return { at, updatesPerSecond: (d.pacing.stats.pitchUpdates - u0) / secs, ticksPerSecond: (d.frame().tick - k0) / secs,
        multi: multi.length, multiTicks: multi.map(([a, b]) => b - a), multiQuiet, rafFrames: samples.length,
        drawnPositionsPerTick: distinct / Math.max(1, ticks), view: d.pacing.view };
    });
    await page.screenshot({ path: path.join(shots, 'ui5-01-full-match-quiet-skip.png') });

    // -- Key: a play highlight from the lists, fast-forward then the pitch
    report.key = await page.evaluate(async () => {
      const d = window.cmMatch.driver, P = window.CMPacing;
      d.setMode(2);
      const t = d.frame().tick;
      const inc = d.pacing.incidents().find(i => i.kind === 3 && i.level >= 5 && i.start > t + 1500 && i.end > 0);
      if (!inc) return { error: 'no highlight' };
      const R = d.recording;
      await d.seek(R.frames[R.frames.findIndex(f => f[0] >= inc.start - 1200)][1] * 60 / 320);
      const views = [];
      const probe = setInterval(() => views.push([d.frame().tick, d.pacing.view]), 4);
      d.play();
      const t0 = performance.now();
      while (performance.now() - t0 < 8000 && d.frame().tick < inc.start + 24) await new Promise(ok => setTimeout(ok, 5));
      d.pause();
      clearInterval(probe);
      const before = views.filter(v => v[0] < inc.start - 2).map(v => v[1]);
      const inside = views.filter(v => v[0] >= inc.start + 1).map(v => v[1]);
      return { inc, fastBefore: before.length > 0 && before.every(v => v === P.VIEW.FAST), pitchInside: inside.length > 0 && inside.every(v => v === P.VIEW.PITCH) };
    });
    await page.screenshot({ path: path.join(shots, 'ui5-02-key-highlight-pitch.png') });

    // -- Only Commentary: the bar starts at the highlight's first event; after
    // the key event's last line the rest runs on fast-forward
    await page.evaluate(() => window.cmMatch.screen.selectPanel('bmin', true));
    report.commentary = await page.evaluate(async () => {
      const d = window.cmMatch.driver, P = window.CMPacing;
      d.setMode(3);
      const t = d.frame().tick;
      const incs = d.pacing.incidents();
      const inc = incs.find(i => i.start > t + 600 && i.end > i.keyTick + 30) || incs.find(i => i.start > t + 600 && i.end > 0);
      if (!inc) return { error: 'no highlight' };
      const R = d.recording;
      await d.seek(R.frames[R.frames.findIndex(f => f[0] >= inc.start - 400)][1] * 60 / 320);
      const views = [], shown = [];
      // the controller's bar (P3-UI6, the 'bar' event)
      let on = true;
      d.on('bar', b => { if (on && b.type === 'line') shown.push({ tick: b.tick, ms: b.d, key: b.key, fast: b.fast }); });
      const probe = setInterval(() => views.push([d.frame().tick, d.pacing.view]), 4);
      d.play();
      const t0 = performance.now();
      while (performance.now() - t0 < 30000 && d.frame().tick < inc.end + 4) await new Promise(ok => setTimeout(ok, 10));
      d.pause();
      clearInterval(probe);
      on = false;
      const afterKey = views.filter(v => v[0] > inc.keyTick + 2 && v[0] < inc.end - 2).map(v => v[1]);
      return { inc, lines: shown, keyLine: shown.some(l => l.key), fastAfterKey: afterKey.length > 0 && afterKey.includes(P.VIEW.FAST),
        viewsInside: [...new Set(views.filter(v => v[0] >= inc.start && v[0] < inc.end).map(v => v[1]))] };
    });
    await page.screenshot({ path: path.join(shots, 'ui5-03-commentary-highlight.png') });
    report.errors = errors;
    fs.writeFileSync(path.join(shots, 'ui5-report.json'), JSON.stringify(report, null, 1));

    assert.deepStrictEqual(errors, []);
    const f = report.full;
    assert.ok(!f.error, f.error);
    assert.ok(Math.abs(f.updatesPerSecond - 8) < 0.6, `updates ${f.updatesPerSecond}`);
    assert.ok(f.multi >= 1 && f.multiQuiet, JSON.stringify(f));
    assert.ok(f.ticksPerSecond > f.updatesPerSecond, JSON.stringify(f));
    assert.ok(f.drawnPositionsPerTick > 3, `drawn positions per tick ${f.drawnPositionsPerTick}`);
    assert.ok(!report.key.error && report.key.fastBefore && report.key.pitchInside, JSON.stringify(report.key));
    const c = report.commentary;
    assert.ok(!c.error && c.viewsInside.includes(P.VIEW.COMMENTARY), JSON.stringify(c));
    assert.ok(c.keyLine, JSON.stringify(c));
  });
