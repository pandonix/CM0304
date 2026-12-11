// P3-UI3: going back in a match.
//
//   * src/io/checkpoints.js on a small memory: a checkpoint keeps the pages
//     that differ from the world as loaded, shares unchanged pages with the
//     previous checkpoint, and restore() gives back every byte, the heap
//     end and the allocation sizes; a segment mapped after loading is
//     dropped (no copy/ needed);
//   * the frame driver's reset (src/ui/frame-driver.js) on the original's
//     recording of 222/1051: a seek back to the 10th minute after one to
//     the 80th leaves the screen state a fresh seek to the 10th leaves;
//   * the engine (engine-world.js liveMatch with checkpoints): back to
//     several earlier frames, at a checkpoint, just after one and just
//     before the next, then on again: every frame equal to the original's
//     recording; at full time the whole recording, the post-match step's
//     MATCH_STATS and the save check equal; back from full time and on to
//     it again, the same;
//   * the engine driver, in a Web Worker stand-in (the worker's code in
//     this process) and on the calling thread: a seek to the 80th minute,
//     back to the 20th, the screen state equal to a fresh seek; the frames
//     the worker made again equal to those they replaced; then the whole
//     match equal to the original's recording.
// Skipped (but the first) when copy/ is missing.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');
const WORLD = path.join(ROOT, 'copy/engine-worlds/222-1051.js');
const REC = path.join(ROOT, 'copy/match-frames/222-1051.js');
const skip = [WORLD, REC].every(f => fs.existsSync(f)) ? false : 'copy/engine-worlds/222-1051.js or copy/match-frames/222-1051.js missing';

let cached = null;
function inputs() {
  if (!cached) {
    const J = require('../../tools/match-oracle/js_frames.js');
    cached = { world: J.readWorldFile(WORLD), want: J.readRecording(REC), J };
  }
  return cached;
}
const differing = (J, got, want) => Object.entries(J.compareRecordings(got, want)).filter(([, v]) => v.equal !== true).map(([k, v]) => `${k}: ${JSON.stringify(v)}`);

test('checkpoints: pages against the loaded world, shared when unchanged, restored exactly', () => {
  const { Mem } = require('../core/mem.js');
  const CP = require('../io/checkpoints.js');
  const PAGE = CP.PAGE;
  const m = new Mem(0x10000000, 64 * PAGE);
  let seed = 11;
  const rnd = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  const heap0 = new Uint8Array(10 * PAGE + 7);          // the loaded heap: shorter than the segment, odd length
  for (let i = 0; i < heap0.length; i++) heap0[i] = rnd(256);
  m.bytes.set(heap0);
  m.brk = 0x10000000 + heap0.length + 9;
  m.sizes = new Map([[0x10000000, 16]]);
  const g0 = new Uint8Array(3 * PAGE + 2);
  for (let i = 0; i < g0.length; i++) g0[i] = rnd(256);
  const g = new Uint8Array(g0.length); g.set(g0);
  m.addSegment(0x00ab5000, g);
  const pristine = [heap0, g0];
  const ck = CP.create(m, i => pristine[i]);
  const snap = () => ({ bytes: m.segments.map(s => Array.from(s.bytes.subarray(0, 20 * PAGE))), brk: m.brk, sizes: [...m.sizes] });

  const c0 = ck.take();
  assert.strictEqual(c0.pages.reduce((n, p) => n + p.size, 0), 0, 'nothing changed yet');
  const s0 = snap();
  // writes in the loaded part, past it (zeros at load) and in the globals; an allocation
  m.w32(0x10000000 + 5 * PAGE + 3, 0xdeadbeef);
  m.w8(0x10000000 + 12 * PAGE + 1, 7);
  m.w8(0x00ab5000 + 3 * PAGE + 1, g0[3 * PAGE + 1] ^ 0xff);
  const a = m.malloc(PAGE * 2);
  m.w32(a, 42);
  const c1 = ck.take();
  const s1 = snap();
  assert.deepStrictEqual(c1.pages.map(p => [...p.keys()].sort((x, y) => x - y)), [[5, 10, 12], [3]]);
  assert.ok(c1.pages[0].has(5) && c1.pages[0].has(12) && c1.pages[1].has(3), 'the changed pages are kept');
  // one more change: page 5 is shared with c1, page 6 is new
  m.w8(0x10000000 + 6 * PAGE, 1);
  const c2 = ck.take();
  const s2 = snap();
  assert.strictEqual(c2.pages[0].get(5), c1.pages[0].get(5), 'an unchanged page is shared');
  assert.ok(c2.pages[0].has(6) && !c1.pages[0].has(6));
  // allocate, scribble below the heap end (the engine writes only what it
  // allocated), map a segment, then go back to each checkpoint
  m.malloc(5000);
  for (let k = 0; k < 500; k++) m.w8(0x10000000 + rnd(m.brk - 0x10000000), rnd(256));
  for (let k = 0; k < 50; k++) m.w8(0x00ab5000 + rnd(g.length), rnd(256));
  m.addSegment(0x7ffe0000, new Uint8Array(16));
  ck.restore(c1);
  assert.deepStrictEqual(snap(), s1);
  assert.strictEqual(m.segments.length, 2, 'the segment mapped later is dropped');
  ck.restore(c2);
  assert.deepStrictEqual(snap(), s2);
  ck.restore(c0);
  assert.deepStrictEqual(snap(), s0);
  ck.keep([c0]);
  assert.strictEqual(ck.bytes(), 0, 'pages only dropped checkpoints held are let go');
});

test('frame driver: back to the 10th minute after the 80th equals a fresh seek to the 10th', { skip }, () => {
  const FD = require('../ui/frame-driver.js');
  const { want } = inputs();
  const a = FD.create(want, {}), b = FD.create(want, {});
  const rewinds = [];
  a.on('rewind', info => rewinds.push(info));
  a.seek(80 * 60);
  const atEighty = a.cursor();
  a.seek(10 * 60);
  b.seek(10 * 60);
  assert.ok(atEighty > a.cursor());
  assert.strictEqual(rewinds.length, 1);
  assert.strictEqual(rewinds[0].clock, 10 * 320);
  assert.strictEqual(a.cursor(), b.cursor());
  assert.deepStrictEqual(JSON.parse(JSON.stringify(a.state)), JSON.parse(JSON.stringify(b.state)));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(a.teams)), JSON.parse(JSON.stringify(b.teams)));
  assert.deepStrictEqual(a.frame(), b.frame());
  assert.deepStrictEqual(a.active(0), b.active(0));
  // and on to full time from there, as the other one
  a.advanceTicks(1e6); b.advanceTicks(1e6);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(a.state)), JSON.parse(JSON.stringify(b.state)));
});

test('engine: back to earlier frames and on again makes the original\'s frames; full time and back from it', { skip, timeout: 600000 }, () => {
  const ED = require('../ui/engine-driver.js');
  const EW = require('../io/engine-world.js');
  const { world, want, J } = inputs();
  const bytes = ED.decodeSync(world);
  const live = EW.liveMatch(world, s => bytes.get(s), { checkpointEvery: 1024 });
  const F = live.doc.frames;
  const W = want.frames;
  const check = (from, to, what) => { for (let i = from; i < to; i++) assert.deepStrictEqual(F[i], W[i], `${what}: frame ${i}`); };
  while (F.length < 12000) live.playOne();
  check(0, F.length, 'first pass');
  // (latest first: going back drops the checkpoints after the one used)
  // just before a checkpoint, just after one, at one, the kick-off
  for (const target of [11999, 8193, 8192, 6143, 0]) {
    const back = live.rewindTo(target);
    assert.ok(back >= 0 && back <= target && target - back < 1024 + 1, `${target} -> ${back}`);
    assert.strictEqual(F.length, back);
    while (F.length < target + 2) live.playOne();
    check(back, F.length, `after going back to ${target}`);
  }
  while (live.playOne());
  assert.deepStrictEqual(differing(J, live.doc, want), []);
  assert.strictEqual(live.postMatch.vsTarget.bytes, 0);
  assert.strictEqual(live.doc.saveCheck.summary, 'pack runs 0, field diffs 0');
  const cs = live.checkpointStats();
  assert.ok(cs.kept >= 30 && cs.bytes < 32 * 1024 * 1024, JSON.stringify(cs));
  // back from full time
  const back = live.rewindTo(30000);
  assert.ok(!live.ended && live.postMatch === null && live.doc.result === null && live.doc.saveCheck === null);
  assert.ok(back <= 30000 && F.length === back);
  while (live.playOne());
  assert.deepStrictEqual(differing(J, live.doc, want), []);
  assert.strictEqual(live.postMatch.vsTarget.bytes, 0);
  assert.strictEqual(live.doc.saveCheck.summary, 'pack runs 0, field diffs 0');
});

// The worker's code in this process: messages cross as structured clones,
// one hop per macrotask, as between a page and its worker.
function inProcessWorker() {
  const ED = require('../ui/engine-driver.js');
  const self = { onmessage: null, performance };
  const page = { onmessage: null, terminate() {},
    postMessage: m => { const c = structuredClone(m); setImmediate(() => self.onmessage({ data: c })); } };
  self.postMessage = m => { const c = structuredClone(m); setImmediate(() => page.onmessage && page.onmessage({ data: c })); };
  ED.workerMain(self, p => require('../' + p));
  return page;
}
const plain = v => JSON.parse(JSON.stringify(v));
// the screen state without `recorded` (how many frames the recording held
// when the driver was made: a matter of timing, not of the match)
const screenState = st => { const o = plain(st); delete o.recorded; return o; };

test('engine driver: 80th minute, back to the 20th (worker and calling thread), then the whole match', { skip, timeout: 600000 }, async t => {
  const ED = require('../ui/engine-driver.js');
  const { world, want, J } = inputs();
  const d = await ED.startWorker(world, { spawn: inProcessWorker });
  t.after(() => d.engine.terminate());
  const seen = [];
  d.on('rewind', info => seen.push(info));
  await d.seek(80 * 60);
  const at = await d.seek(20 * 60);
  const s = ED.createSync(world, {});
  s.seek(20 * 60);
  assert.strictEqual(seen.length, 1);
  assert.strictEqual(at, s.cursor());
  assert.deepStrictEqual(screenState(d.state), screenState(s.state));
  assert.deepStrictEqual(plain(d.teams), plain(s.teams));
  assert.deepStrictEqual(d.frame(), s.frame());
  const st = d.engine.stats();
  const last = st.page.seeks[st.page.seeks.length - 1];
  assert.ok(last.back && last.back.checkpoint >= 0 && last.back.checkpoint <= at, JSON.stringify(last));
  assert.ok(d.recording.frames.length < 80 * 320, 'the worker dropped the frames after its checkpoint');
  // the calling thread: 20th minute back to the 5th equals a fresh seek
  s.seek(5 * 60);
  const s2 = ED.createSync(world, {});
  s2.seek(5 * 60);
  assert.strictEqual(s.cursor(), s2.cursor());
  assert.deepStrictEqual(screenState(s.state), screenState(s2.state));
  assert.deepStrictEqual(s.frame(), s2.frame());
  assert.ok(s.recording.frames.length < 20 * 320);
  // the whole match from there
  await d.engine.finish();
  assert.deepStrictEqual(differing(J, d.recording, want), []);
  const end = d.engine.stats();
  assert.strictEqual(end.replay.differing, 0);
  assert.ok(end.replay.compared > 20000, JSON.stringify(end.replay));
  assert.strictEqual(end.postMatch.vsTarget.bytes, 0);
  assert.strictEqual(d.recording.saveCheck.summary, 'pack runs 0, field diffs 0');
  // the screen at full time, then back into the second half
  d.advanceTicks(1e6);
  assert.ok(d.state.finished);
  await d.seek(85 * 60);
  assert.ok(!d.state.finished && !d.engine.ended);
  assert.ok(Math.abs(d.state.time - 85 * 60) < 1, String(d.state.time));
  await d.engine.finish();
  assert.deepStrictEqual(differing(J, d.recording, want), []);
  assert.strictEqual(d.engine.stats().replay.differing, 0);
  d.advanceTicks(1e6);
  assert.ok(d.state.finished);
  assert.deepStrictEqual(d.state.score, want.result.score);
});

test('engine driver without checkpoints: back steps the screen through the rows it holds', { skip, timeout: 300000 }, async t => {
  const ED = require('../ui/engine-driver.js');
  const { world, want } = inputs();
  const d = await ED.startWorker(world, { spawn: inProcessWorker, checkpointEvery: 0 });
  t.after(() => d.engine.terminate());
  await d.seek(10 * 60);
  const held = d.recording.frames.length;
  const at = await d.seek(2 * 60);
  const s = ED.createSync(world, { checkpointEvery: 0 });
  s.seek(2 * 60);
  assert.strictEqual(at, s.cursor());
  assert.deepStrictEqual(screenState(d.state), screenState(s.state));
  assert.deepStrictEqual(d.frame(), s.frame());
  assert.ok(d.recording.frames.length >= held, 'nothing dropped');
  const st = d.engine.stats();
  assert.strictEqual(st.page.seeks[st.page.seeks.length - 1].back.checkpoint, -1);
  for (let i = 0; i < d.recording.frames.length; i++) assert.deepStrictEqual(d.recording.frames[i], want.frames[i], `frame ${i}`);
});

// -- the page (CM_BROWSER=1) ------------------------------------------------------------
// The dev page src/index.html at 1024 x 768 with the engine in a Web Worker:
//   * the original's own controls on the engine: Play/Pause (menu bar,
//     space), Options > Speed (Fast / Normal / Slow: the state's speed) and
//     Highlights (the watch mode); no development strip without ?dev=1;
//   * ?dev=1: the time slider over the news ticker; to the 60th minute,
//     back to the 15th (every main-thread task under 50 ms), the frames the
//     page holds equal to the original's recording, live play on from
//     there at 8 ticks a second (Full Match, P3-UI4); the whole match equal to the original's
//     recording (the post-match step and save check included), the frames
//     made again equal to those they replaced; back from full time;
//   * a match between two clubs' other teams shows their names.
// Screenshots and numbers: copy/ui-qa/ui3-*.
const browserSkip = skip || (!process.env.CM_BROWSER ? 'set CM_BROWSER=1 to run the page check' : false)
  || (!fs.existsSync(path.join(ROOT, 'copy/ui-build/engine-core.js')) ? 'copy/ui-build/engine-core.js missing (run python3 -I src/build.py)' : false)
  || (!fs.existsSync(path.join(ROOT, 'copy/engine-worlds/livepool-190.js')) ? 'copy/engine-worlds/livepool-190.js missing' : false);

test('the page: the original\'s controls, the dev time slider back and forth, the whole match, team names',
  { skip: browserSkip, timeout: 900000 }, async t => {
    const { playwright, launch, serve } = require('./browser-kit.js');
    const pw = playwright();
    if (!pw) { t.skip('Playwright not found'); return; }
    const { want, J } = inputs();
    const shots = path.join(ROOT, 'copy/ui-qa');
    fs.mkdirSync(shots, { recursive: true });
    const server = await serve(ROOT);
    const browser = await launch(pw);
    const base = `http://127.0.0.1:${server.address().port}/src/index.html`;
    const report = {};
    try {
      const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
      const errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
      const ready = () => page.waitForFunction(() => window.cmMatch && window.cmMatch.driver && window.cmMatch.driver.engine, null, { timeout: 60000 });

      // -- the original's controls, no dev strip
      await page.goto(base + '?engine=222-1051');
      await ready();
      await page.waitForTimeout(1500);
      const ctl = {};
      ctl.devStrip = await page.evaluate(() => !!document.querySelector('.cm-dev'));
      const tickAt = () => page.evaluate(() => window.cmMatch.driver.frame().tick);
      await page.click('[data-id="mtpl"] button');
      ctl.pausedRunning = await page.evaluate(() => window.cmMatch.driver.state.running);
      const k0 = await tickAt();
      await page.waitForTimeout(600);
      ctl.ticksWhilePaused = (await tickAt()) - k0;
      await page.keyboard.press('Space');
      ctl.resumedRunning = await page.evaluate(() => window.cmMatch.driver.state.running);
      await page.click('[data-id="opts"] button');
      ctl.menu = await page.evaluate(() => [...document.querySelectorAll('.cm-menu .cm-menu-item')].map(b => b.textContent));
      await page.screenshot({ path: path.join(shots, 'ui3-01-options.png') });
      // P4-W6: Options has submenus (0059ef80): Speed > Fast is 3.0
      await page.hover('[data-item="speed"]');
      await page.click('[data-item="speed:fast"]');
      ctl.speedFast = await page.evaluate(() => window.cmMatch.driver.state.speed);
      await page.keyboard.press('-');
      await page.keyboard.press('-');
      ctl.speedSlow = await page.evaluate(() => window.cmMatch.driver.state.speed);
      await page.keyboard.press('=');
      ctl.speedNormal = await page.evaluate(() => window.cmMatch.driver.state.speed);
      await page.click('[data-id="opts"] button');
      await page.hover('[data-item="mode"]');
      await page.click('[data-item="mode:m2"]');                    // Highlights: Key
      ctl.modeKey = await page.evaluate(() => window.cmMatch.driver.state.mode);
      await page.keyboard.press('v');
      await page.keyboard.press('v');
      ctl.modeFull = await page.evaluate(() => window.cmMatch.driver.state.mode);
      report.controls = ctl;

      // -- ?dev=1: the slider
      await page.goto(base + '?engine=222-1051&dev=1');
      await ready();
      await page.waitForFunction(() => window.cmMatch.dev, null, { timeout: 10000 });
      const strip = await page.evaluate(() => {
        const b = document.querySelector('.cm-dev').getBoundingClientRect(), tk = document.querySelector('.w-tick').getBoundingClientRect();
        return { box: [b.left, b.top, b.width, b.height].map(Math.round), ticker: [tk.left, tk.top, tk.width, tk.height].map(Math.round) };
      });
      report.devStrip = strip;
      // a seek through the slider: value, then the change event the browser
      // sends when the thumb is let go; resolves once the seek is done
      const slide = seconds => page.evaluate(async s => {
        const d = window.cmMatch.driver, r = window.cmMatch.dev.range;
        const longs = [];
        const po = new PerformanceObserver(l => l.getEntries().forEach(e => longs.push(Math.round(e.duration))));
        po.observe({ type: 'longtask', buffered: false });
        let maxGap = 0, last = performance.now();
        const probe = setInterval(() => { const n = performance.now(); maxGap = Math.max(maxGap, n - last); last = n; }, 4);
        const n0 = d.engine.stats().page.seeks.length, t0 = performance.now();
        r.value = String(s);
        r.dispatchEvent(new Event('change'));
        while (d.engine.stats().page.seeks.length === n0) await new Promise(ok => setTimeout(ok, 5));
        const ms = performance.now() - t0;
        await new Promise(ok => setTimeout(ok, 100));
        clearInterval(probe); po.disconnect();
        const st = d.engine.stats(), sk = st.page.seeks[st.page.seeks.length - 1];
        return { ms, seek: sk, time: d.state.time, cursor: d.cursor(), framesHeld: d.recording.frames.length, longTasks: longs,
          maxTimerGapMs: maxGap, label: document.querySelector('.cm-dev-time').textContent, checkpoints: st.checkpoints, replay: st.replay };
      }, seconds);
      report.toSixty = await slide(60 * 60);
      await page.waitForTimeout(800);
      await page.screenshot({ path: path.join(shots, 'ui3-02-dev-60.png') });
      report.backToFifteen = await slide(15 * 60);
      const held = JSON.parse(await page.evaluate(() => JSON.stringify(window.cmMatch.driver.recording.frames)));
      let heldBad = 0;
      held.forEach((f, i) => { if (JSON.stringify(f) !== JSON.stringify(want.frames[i])) heldBad++; });
      report.backToFifteen.heldFrames = held.length;
      report.backToFifteen.heldDiffering = heldBad;
      // live on from there
      const live = await page.evaluate(async () => {
        const d = window.cmMatch.driver;
        d.play();
        const t0 = performance.now(), k0 = d.frame().tick;
        await new Promise(ok => setTimeout(ok, 5000));
        return { ticksPerSecond: (d.frame().tick - k0) / ((performance.now() - t0) / 1000), time: d.state.time };
      });
      report.liveAfterBack = live;
      await page.screenshot({ path: path.join(shots, 'ui3-03-back-15.png') });

      // -- the whole match, then back from full time
      const whole = await page.evaluate(async () => {
        const d = window.cmMatch.driver;
        await d.engine.finish();
        await d.seek(200 * 60);
        await new Promise(ok => setTimeout(ok, 300));
        return { finished: d.state.finished, score: d.state.score.slice(), stats: d.engine.stats(), doc: JSON.stringify(d.recording) };
      });
      await page.waitForTimeout(1000);
      await page.screenshot({ path: path.join(shots, 'ui3-04-full-time.png') });
      const bad = differing(J, JSON.parse(whole.doc), want);
      report.whole = { finished: whole.finished, score: whole.score, differing: bad.length, replay: whole.stats.replay,
        checkpoints: Object.assign({}, whole.stats.checkpoints, { at: undefined }), postMatch: whole.stats.postMatch && whole.stats.postMatch.vsTarget,
        saveCheck: JSON.parse(whole.doc).saveCheck.summary };
      report.backFromEnd = await slide(88 * 60);
      report.backFromEnd.finished = await page.evaluate(() => window.cmMatch.driver.state.finished);
      report.backFromEnd.reportTab = await page.evaluate(() => document.querySelector('.cm-tab[data-panel="mtrp"]').getAttribute('aria-disabled'));
      await page.waitForTimeout(800);
      await page.screenshot({ path: path.join(shots, 'ui3-05-back-from-end.png') });

      // -- names of two clubs' other teams
      await page.goto(base + '?engine=livepool-190&autoplay=0');
      await ready();
      await page.waitForTimeout(800);
      const reserveExpect = JSON.parse(fs.readFileSync(path.join(ROOT, 'copy/engine-worlds/expected-names.json'), 'utf8'));
      report.reserves = await page.evaluate(phrase => ({ teams: window.cmMatch.driver.teams.map(x => [x.name, x.short]),
        title: document.querySelector('.w-mttl') ? document.querySelector('.w-mttl').textContent : null,
        names: [...document.querySelectorAll('.w-mttp .lbl, .w-mtbr .lbl, [data-id] .lbl')].map(e => e.textContent).filter(s => s.includes(phrase)) }), reserveExpect.reservePhrase);
      await page.screenshot({ path: path.join(shots, 'ui3-06-reserves.png') });
      await page.goto(base + '?pick&from=livepool-190');
      await page.waitForFunction(() => window.cmPicker, null, { timeout: 60000 });
      report.pickerEmptyNames = await page.evaluate(() => [...document.querySelectorAll('.cm-pick-row')].filter(r => /\(\s*\)|^\s*$/.test(r.textContent)).length);
      await page.screenshot({ path: path.join(shots, 'ui3-07-picker.png') });
      report.errors = errors;
      fs.writeFileSync(path.join(shots, 'ui3-report.json'), JSON.stringify(report, null, 1));

      assert.deepStrictEqual(errors, []);
      assert.strictEqual(ctl.devStrip, false);
      assert.strictEqual(ctl.pausedRunning, false);
      assert.strictEqual(ctl.ticksWhilePaused, 0);
      assert.strictEqual(ctl.resumedRunning, true);
      assert.strictEqual(ctl.menu.length, 4, JSON.stringify(ctl.menu));      // Replays, Speed, Highlights, Save
      assert.deepStrictEqual([ctl.speedFast, ctl.speedSlow, ctl.speedNormal], [3, 0.72, 1]);
      assert.deepStrictEqual([ctl.modeKey, ctl.modeFull], [2, 0]);
      assert.deepStrictEqual(strip.box, strip.ticker, 'the dev strip lies over the news ticker');
      for (const k of ['toSixty', 'backToFifteen', 'backFromEnd']) {
        assert.deepStrictEqual(report[k].longTasks, [], `${k}: no main-thread task of 50 ms or more`);
        assert.ok(report[k].seek.maxTaskMs < 50, `${k}: ${JSON.stringify(report[k].seek)}`);
      }
      // each seek lands on the first frame reaching its time (playback
      // goes on after it, so the time read later is a little further)
      const lands = (r, min) => { const f = r.seek.frame; return want.frames[f][1] >= min * 320 && want.frames[f - 1][1] < min * 320; };
      assert.ok(lands(report.toSixty, 60), JSON.stringify(report.toSixty.seek));
      assert.ok(lands(report.backToFifteen, 15), JSON.stringify(report.backToFifteen.seek));
      assert.ok(lands(report.backFromEnd, 88), JSON.stringify(report.backFromEnd.seek));
      assert.ok(report.backToFifteen.seek.back && report.backToFifteen.seek.back.checkpoint <= report.backToFifteen.cursor);
      assert.strictEqual(report.backToFifteen.heldDiffering, 0);
      // Full Match: the 2D pitch at 8 ticks a second (pacing.js, P3-UI4)
      assert.ok(Math.abs(live.ticksPerSecond - 8) < 1, `ticks per second ${live.ticksPerSecond}`);
      assert.deepStrictEqual(bad, []);
      assert.ok(whole.finished);
      assert.deepStrictEqual(whole.score, want.result.score);
      assert.strictEqual(whole.stats.replay.differing, 0);
      assert.ok(whole.stats.replay.compared > 1000);
      assert.strictEqual(whole.stats.postMatch.vsTarget.bytes, 0);
      assert.strictEqual(report.whole.saveCheck, 'pack runs 0, field diffs 0');
      assert.strictEqual(report.backFromEnd.finished, false);
      assert.strictEqual(report.backFromEnd.reportTab, 'true', 'the report tab is off again before full time');
      assert.deepStrictEqual(report.reserves.teams, reserveExpect.reservesPage);
      assert.strictEqual(report.pickerEmptyNames, 0);
    } finally {
      await browser.close();
      server.close();
    }
  });
