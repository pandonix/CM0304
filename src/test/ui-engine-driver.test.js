// P3-UI1, P3-UI2: the live engine driver (src/ui/engine-driver.js) and the
// match picker (src/ui/picker.js).
//
// Node (default), from the browser world of 222/1051 (copy/engine-worlds/
// 222-1051.js, tools/match-oracle/js_worlds.js):
//   * the driver on the calling thread (UI1) plays through the
//     frame-driver interface; the frames it makes for the first 3000 ticks
//     equal the recording of the original (copy/match-frames/222-1051.js,
//     record_frames.py), and the screen state follows them;
//   * the row deltas of a growing recording (makeTracker / applyDelta)
//     rebuild it exactly, rewritten and dropped rows included;
//   * the Web Worker protocol (startWorker), with the worker's code
//     (workerMain) run in this process behind a stand-in that passes
//     structured clones: a seek to the 80th minute lands on the frame a
//     synchronous seek lands on, with the same screen state; the whole match
//     then equals the original's recording on every field (the save check
//     included), and the post-match step run at full time gives the save's
//     MATCH_STATS record (driver stats).
//
// Browser (CM_BROWSER=1, needs Playwright and a Chromium that Playwright
// can launch; dist/ need not exist, the dev page src/index.html is served
// with the engine bundle src/build.py writes to copy/ui-build/), 1024 x 768:
//   * the picker lists every world of copy/engine-worlds/index.js; the
//     arrow keys and Enter open the chosen match;
//   * ?engine=222-1051 runs the engine in a Web Worker and plays live at
//     64 ticks a second; a seek to the 80th minute keeps the page
//     responsive (every main-thread task under 50 ms: the long-task
//     observer, a 4 ms timer probe and the driver's own chunk times);
//   * the page's whole recording equals the original's, the post-match
//     step's MATCH_STATS equals the save's record, and the screen reaches
//     full time;
//   * ?worker=0 (UI1's path) still plays the original's frames.
// Screenshots and numbers go to copy/ui-qa/ui2-*. Run alone:
//   CM_BROWSER=1 node --test src/test/ui-engine-driver.test.js
// Skipped when copy/ is missing.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');
const WORLD = path.join(ROOT, 'copy/engine-worlds/222-1051.js');
const REC = path.join(ROOT, 'copy/match-frames/222-1051.js');
const BUNDLE = path.join(ROOT, 'copy/ui-build/engine-core.js');
const have = [WORLD, REC].every(f => fs.existsSync(f));
const skip = have ? false : 'copy/engine-worlds/222-1051.js or copy/match-frames/222-1051.js missing';

let cached = null;
function inputs() {
  if (!cached) {
    const J = require('../../tools/match-oracle/js_frames.js');
    cached = { world: J.readWorldFile(WORLD), want: J.readRecording(REC), J };
  }
  return cached;
}

test('engine driver: the first 3000 ticks equal the original\'s recording', { skip }, () => {
  const ED = require('../ui/engine-driver.js');
  const { world, want } = inputs();
  const d = ED.createSync(world, {});
  // the frame-driver interface
  for (const k of ['play', 'pause', 'toggle', 'setSpeed', 'setMode', 'applyChange', 'advance', 'advanceTicks', 'seek', 'frame', 'on', 'active']) {
    assert.strictEqual(typeof d[k], 'function', k);
  }
  assert.strictEqual(d.teams.length, 2);
  let lines = 0;
  d.on('commentary', () => lines++);
  d.advanceTicks(3000);
  const got = d.recording.frames;
  assert.ok(got.length >= 3001 && got.length <= 3002, `frames made ahead of the one shown: ${got.length}`);
  for (let i = 0; i < 3000; i++) assert.deepStrictEqual(got[i], want.frames[i], `frame ${i}`);
  const f = d.frame();
  assert.strictEqual(f.tick, 3000);
  assert.deepStrictEqual(f.ball, { x: want.frames[3000][7], y: want.frames[3000][8], z: want.frames[3000][9] });
  assert.strictEqual(d.state.time, want.frames[3000][1] * 60 / 320);
  assert.strictEqual(lines, want.events.filter(e => e[2] <= 3000).length);
  for (const k of ['teams', 'pitch', 'turf', 'officialsKit', 'referee', 'siDate', 'crowd']) {
    assert.deepStrictEqual(d.recording[k], want[k], k);
  }
  const s = d.engine.stats();
  assert.ok(s.ticks >= 3000 && !s.error && !s.ended, JSON.stringify(s));
});

test('row deltas rebuild a growing recording, rewritten and dropped rows included', () => {
  const ED = require('../ui/engine-driver.js');
  const doc = {};
  ED.ROW_KEYS.forEach(k => { doc[k] = []; });
  const copy = JSON.parse(JSON.stringify(doc));
  const delta = ED.makeTracker(doc);
  let seed = 7;
  const rnd = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  for (let step = 0; step < 400; step++) {
    for (const k of ED.ROW_KEYS) {
      const a = doc[k];
      const r = rnd(10);
      if (r < 6) a.push([step, k, rnd(100)]);
      else if (r === 6 && a.length) a[a.length - 1 - rnd(Math.min(2, a.length))] = [step, 'rewritten'];
      else if (r === 7 && a.length) a.length -= 1 + rnd(Math.min(2, a.length));
    }
    if (rnd(3) === 0) ED.applyDelta(copy, JSON.parse(JSON.stringify(delta())));
  }
  ED.applyDelta(copy, JSON.parse(JSON.stringify(delta())));
  assert.deepStrictEqual(copy, JSON.parse(JSON.stringify(doc)));
  assert.strictEqual(delta(), null);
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

test('engine in a worker: a seek to the 80th minute, then the whole match equal to the original\'s recording; ' +
  'the post-match step gives the save\'s MATCH_STATS', { skip, timeout: 300000 }, async () => {
  const ED = require('../ui/engine-driver.js');
  const { world, want, J } = inputs();
  assert.ok(world.postMatch && world.handleUids, 'the world carries the post-match inputs (js_worlds.js)');
  const d = await ED.startWorker(world, { spawn: inProcessWorker });
  assert.ok(d.engine.worker);
  const at = await d.seek(80 * 60);
  const F = d.recording.frames;
  assert.ok(F[at][1] >= 80 * 320 && F[at - 1][1] < 80 * 320, `seek landed on frame ${at} (clock ${F[at][1]})`);
  const s = ED.createSync(world, {});
  s.seek(80 * 60);
  assert.strictEqual(d.cursor(), s.cursor());
  for (const k of ['time', 'half', 'score', 'stats', 'incidents', 'zones', 'halfTimeScore']) {
    assert.deepStrictEqual(d.state[k], s.state[k], k);
  }
  assert.deepStrictEqual(d.frame(), s.frame());
  await d.engine.finish();
  const cmp = J.compareRecordings(d.recording, want);
  const bad = Object.entries(cmp).filter(([, v]) => v.equal !== true).map(([k, v]) => `${k}: ${JSON.stringify(v)}`);
  assert.deepStrictEqual(bad, []);
  const st = d.engine.stats();
  assert.ok(st.ended && !st.error, JSON.stringify(st));
  assert.strictEqual(st.postMatch.ran, true);
  assert.strictEqual(st.postMatch.target, 'save');
  assert.strictEqual(st.postMatch.vsTarget.bytes, 0);
  assert.strictEqual(d.recording.saveCheck.summary, 'pack runs 0, field diffs 0');
  d.advanceTicks(1e6);
  assert.ok(d.state.finished);
  assert.deepStrictEqual(d.state.score, want.result.score);
});

// -- the page -----------------------------------------------------------------------
function playwright() {
  const tries = ['playwright'];
  try {
    const g = require('node:child_process').execSync('npm root -g', { encoding: 'utf8' }).trim();
    tries.push(path.join(g, 'playwright'), path.join(g, '@playwright/mcp/node_modules/playwright'));
  } catch (e) { /* no npm */ }
  for (const t of tries) { try { return require(t); } catch (e) { /* next */ } }
  return null;
}
// A Chromium Playwright can drive: its own, else the newest headless shell
// in the Playwright cache (the installed library may want a newer build).
async function launch(pw) {
  try { return await pw.chromium.launch(); } catch (e) {
    const cache = path.join(require('node:os').homedir(), 'Library/Caches/ms-playwright');
    const shells = fs.existsSync(cache) ? fs.readdirSync(cache).filter(n => /^chromium_headless_shell-\d+$/.test(n)).sort().reverse() : [];
    for (const s of shells) {
      const dir = path.join(cache, s);
      for (const sub of fs.readdirSync(dir)) {
        const exe = path.join(dir, sub, 'chrome-headless-shell');
        if (fs.existsSync(exe)) return pw.chromium.launch({ executablePath: exe });
      }
    }
    throw e;
  }
}
function serve(root) {
  const http = require('node:http');
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css',
    '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.ttf': 'font/ttf', '.json': 'application/json' };
  const server = http.createServer((req, res) => {
    const p = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': types[path.extname(p).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(p).pipe(res);
  });
  return new Promise(ok => server.listen(0, '127.0.0.1', () => ok(server)));
}

const browserSkip = skip || (!process.env.CM_BROWSER ? 'set CM_BROWSER=1 to run the page check' : false)
  || (!fs.existsSync(BUNDLE) ? 'copy/ui-build/engine-core.js missing (run python3 -I src/build.py)' : false);

const INDEX = path.join(ROOT, 'copy/engine-worlds/index.js');
function readIndex() {
  const text = fs.readFileSync(INDEX, 'utf8');
  const i = text.indexOf('window.CM_ENGINE_INDEX = ');
  return JSON.parse(text.slice(i + 'window.CM_ENGINE_INDEX = '.length).replace(/;\s*$/, ''));
}

test('the page: picker, live play in a worker, a responsive seek, the whole match and the post-match step',
  { skip: browserSkip || (!fs.existsSync(INDEX) ? 'copy/engine-worlds/index.js missing (node tools/match-oracle/js_worlds.js)' : false),
    timeout: 900000 }, async t => {
    const pw = playwright();
    if (!pw) { t.skip('Playwright not found'); return; }
    const { want, J } = inputs();
    const index = readIndex();
    const shots = path.join(ROOT, 'copy/ui-qa');
    fs.mkdirSync(shots, { recursive: true });
    const server = await serve(ROOT);
    const browser = await launch(pw);
    const report = { index: index.matches.length };
    const base = `http://127.0.0.1:${server.address().port}/src/index.html`;
    try {
      const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
      const errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });

      // -- the picker: every world of the index; arrows and Enter open one
      await page.goto(base);
      await page.waitForFunction(() => window.cmPicker, null, { timeout: 60000 });
      const listed = await page.evaluate(() => [...document.querySelectorAll('.cm-pick-row')].map(r => r.dataset.name));
      assert.deepStrictEqual(listed, index.matches.map(m => m.name));
      const fits = await page.evaluate(() => {
        // no text overflows its cell (ellipsis aside) and the list scrolls inside its box
        const cells = [...document.querySelectorAll('.cm-pick-row .cm-cell > span')];
        const clipped = cells.filter(c => c.scrollWidth > c.parentElement.clientWidth + 1).map(c => c.textContent);
        const sc = document.querySelector('.cm-pick-scroll');
        return { clipped, scrolls: sc.scrollHeight > sc.clientHeight, stage: document.querySelector('.cm-picker').getBoundingClientRect().width };
      });
      report.picker = { rows: listed.length, clipped: fits.clipped.length };
      await page.screenshot({ path: path.join(shots, 'ui2-01-picker.png') });
      await page.keyboard.press('End');
      await page.keyboard.press('Home');
      await page.keyboard.press('ArrowDown');
      const chosen = await page.evaluate(() => window.cmPicker.chosen.name);
      assert.strictEqual(chosen, index.matches[1].name);
      await Promise.all([page.waitForURL(u => u.search.includes('engine=' + encodeURIComponent(chosen))), page.keyboard.press('Enter')]);
      await page.waitForFunction(() => window.cmMatch && window.cmMatch.driver && window.cmMatch.driver.engine, null, { timeout: 60000 });
      report.picked = await page.evaluate(() => ({ world: window.cmMatch.driver.engine.world, worker: window.cmMatch.driver.engine.worker,
        teams: window.cmMatch.driver.teams.map(x => x.name) }));
      assert.strictEqual(report.picked.world, chosen);
      assert.strictEqual(report.picked.worker, true);

      // -- live in a worker: 64 ticks a second
      const tLoad = Date.now();
      await page.goto(base + '?engine=222-1051');
      await page.waitForFunction(() => window.cmMatch && window.cmMatch.driver && window.cmMatch.driver.engine, null, { timeout: 60000 });
      report.loadSeconds = (Date.now() - tLoad) / 1000;
      const live = await page.evaluate(async seconds => {
        const d = window.cmMatch.driver;
        const t0 = performance.now(), k0 = d.frame().tick, c0 = d.state.time;
        await new Promise(ok => setTimeout(ok, seconds * 1000));
        const t1 = performance.now(), k1 = d.frame().tick, s1 = d.engine.stats();
        return { seconds: (t1 - t0) / 1000, ticksShown: k1 - k0, ticksPerSecond: (k1 - k0) / ((t1 - t0) / 1000),
          clockSeconds: [c0, d.state.time], running: d.state.running, worker: s1.worker,
          engineMsPerTick: s1.msPerTick, engineMaxMs: s1.maxMs, framesMade: s1.framesMade, page: s1.page };
      }, 20);
      report.live = live;
      await page.screenshot({ path: path.join(shots, 'ui2-02-live.png') });

      // -- a seek to the 80th minute: every main-thread task under 50 ms
      const seek = await page.evaluate(async () => {
        const d = window.cmMatch.driver;
        const longs = [];
        const po = new PerformanceObserver(l => l.getEntries().forEach(e => longs.push(Math.round(e.duration))));
        po.observe({ type: 'longtask', buffered: false });
        let maxGap = 0, last = performance.now();
        const probe = setInterval(() => { const n = performance.now(); maxGap = Math.max(maxGap, n - last); last = n; }, 4);
        const t0 = performance.now(), f0 = d.engine.stats().framesMade;
        const at = await d.seek(80 * 60);
        const ms = performance.now() - t0, time = d.state.time;
        await new Promise(ok => setTimeout(ok, 100));
        clearInterval(probe); po.disconnect();
        const s = d.engine.stats();
        return { ms, at, clock: d.recording.frames[at][1], time, score: d.state.score.slice(), framesPlayed: s.framesMade - f0,
          engineMsPerTick: s.msPerTick, longTasks: longs, maxTimerGapMs: maxGap, driverSeek: s.page.seeks[s.page.seeks.length - 1],
          maxApplyMs: s.page.maxApplyMs };
      });
      report.seek = seek;
      await page.waitForTimeout(1500);
      await page.screenshot({ path: path.join(shots, 'ui2-03-after-seek.png') });

      // -- the whole match, the post-match step, full time on the screen
      const whole = await page.evaluate(async () => {
        const d = window.cmMatch.driver;
        const t0 = performance.now();
        await d.engine.finish();
        const ms = performance.now() - t0;
        await d.seek(200 * 60);
        await new Promise(ok => setTimeout(ok, 300));
        const s = d.engine.stats();
        return { ms, stats: s, score: d.state.score.slice(), finished: d.state.finished, time: d.state.time, doc: JSON.stringify(d.recording) };
      });
      await page.waitForTimeout(1500);
      await page.screenshot({ path: path.join(shots, 'ui2-04-full-time.png') });
      const doc = JSON.parse(whole.doc);
      const cmp = J.compareRecordings(doc, want);
      const bad = Object.entries(cmp).filter(([, v]) => v.equal !== true).map(([k, v]) => `${k}: ${JSON.stringify(v)}`);
      report.whole = { frames: doc.frames.length, events: doc.events.length, score: whole.score, finished: whole.finished,
        engineMsPerTick: whole.stats.msPerTick, engineMaxMs: whole.stats.maxMs, error: whole.stats.error, differing: bad.length,
        saveCheck: doc.saveCheck && doc.saveCheck.summary, postMatch: whole.stats.postMatch, restMs: whole.ms };

      // -- UI1's path: the engine on the page's thread
      await page.goto(base + '?engine=222-1051&worker=0&autoplay=0');
      await page.waitForFunction(() => window.cmMatch && window.cmMatch.driver && window.cmMatch.driver.engine, null, { timeout: 60000 });
      const sync = await page.evaluate(() => {
        const d = window.cmMatch.driver;
        d.advanceTicks(3000);
        return { worker: d.engine.worker, frames: JSON.stringify(d.recording.frames.slice(0, 3001)), stats: d.engine.stats() };
      });
      report.sync = { worker: sync.worker, msPerTick: sync.stats.msPerTick };
      report.errors = errors;
      fs.writeFileSync(path.join(shots, 'ui2-report.json'), JSON.stringify(report, null, 1));

      assert.deepStrictEqual(errors, []);
      assert.deepStrictEqual(fits.clipped, []);
      assert.ok(fits.scrolls || listed.length < 25, 'the list scrolls inside its box');
      assert.ok(live.worker);
      assert.ok(live.clockSeconds[1] > live.clockSeconds[0], 'clock advances');
      assert.ok(Math.abs(live.ticksPerSecond - 64) < 2, `ticks per second ${live.ticksPerSecond}`);
      assert.ok(seek.clock >= 80 * 320 && Math.abs(seek.time - 4800) < 1, JSON.stringify(seek));
      assert.deepStrictEqual(seek.longTasks, [], 'no main-thread task of 50 ms or more during the seek');
      assert.ok(seek.driverSeek.maxTaskMs < 50 && seek.maxApplyMs < 50, JSON.stringify(seek.driverSeek));
      assert.deepStrictEqual(bad, []);
      assert.ok(whole.finished, 'the screen reaches full time');
      assert.deepStrictEqual(whole.score, want.result.score);
      assert.strictEqual(whole.stats.postMatch.ran, true);
      assert.strictEqual(whole.stats.postMatch.vsTarget.bytes, 0);
      assert.strictEqual(report.whole.saveCheck, 'pack runs 0, field diffs 0');
      assert.strictEqual(sync.worker, false);
      assert.strictEqual(sync.frames, JSON.stringify(want.frames.slice(0, 3001)));
    } finally {
      await browser.close();
      server.close();
    }
  });
