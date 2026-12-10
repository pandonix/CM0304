// P3-UI1: the live engine driver (src/ui/engine-driver.js).
//
// Node (default): from the browser world of 222/1051 (copy/engine-worlds/
// 222-1051.js, tools/match-oracle/js_frames.js --world) the driver plays
// through the frame-driver interface; the frames it makes for the first
// 3000 ticks equal the recording of the original (copy/match-frames/
// 222-1051.js, record_frames.py), and the screen state follows them.
//
// Browser (CM_BROWSER=1, needs Playwright and a Chromium that Playwright
// can launch; dist/ need not exist, the dev page src/index.html is served
// with the engine bundle src/build.py writes to copy/ui-build/): the page
// ?engine=222-1051 at 1024 x 768 plays live; over a stretch of real time
// the clock advances at 64 ticks a second with the engine's cost per tick
// measured; then the page plays the rest of the match and its whole
// recording equals the original's (source, seconds and the save check
// aside: a world file carries no save record). Screenshots go to
// copy/ui-qa/ui1-*.png. Run alone:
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

test('engine driver in the page: plays live at 64 ticks/s; the whole match equals the original\'s recording',
  { skip: browserSkip, timeout: 600000 }, async t => {
    const pw = playwright();
    if (!pw) { t.skip('Playwright not found'); return; }
    const { want, J } = inputs();
    const shots = path.join(ROOT, 'copy/ui-qa');
    fs.mkdirSync(shots, { recursive: true });
    const server = await serve(ROOT);
    const browser = await launch(pw);
    const report = {};
    try {
      const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
      const errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
      const url = `http://127.0.0.1:${server.address().port}/src/index.html?engine=222-1051`;
      const tLoad = Date.now();
      await page.goto(url);
      await page.waitForFunction(() => window.cmMatch && window.cmMatch.driver && window.cmMatch.driver.engine, null, { timeout: 60000 });
      report.loadSeconds = (Date.now() - tLoad) / 1000;
      await page.screenshot({ path: path.join(shots, 'ui1-01-kickoff.png') });
      // live: sample the shown tick against real time
      const live = await page.evaluate(async seconds => {
        const d = window.cmMatch.driver;
        const t0 = performance.now(), k0 = d.frame().tick, c0 = d.state.time;
        const s0 = d.engine.stats();
        const samples = [];
        await new Promise(ok => {
          const id = setInterval(() => {
            samples.push([performance.now() - t0, d.frame().tick]);
            if (performance.now() - t0 >= seconds * 1000) { clearInterval(id); ok(); }
          }, 250);
        });
        const t1 = performance.now(), k1 = d.frame().tick, s1 = d.engine.stats();
        const ticks = s1.ticks - s0.ticks;
        return { seconds: (t1 - t0) / 1000, ticksShown: k1 - k0, ticksPerSecond: (k1 - k0) / ((t1 - t0) / 1000),
          clockSeconds: [c0, d.state.time], score: d.state.score.slice(), running: d.state.running,
          engineMsPerTick: s1.msPerTick, engineMaxMs: s1.maxMs, over16ms: s1.over16ms, ticksPlayed: ticks, samples: samples.length };
      }, 20);
      report.live = live;
      await page.screenshot({ path: path.join(shots, 'ui1-02-live-20s.png') });
      // the rest of the match, played by the page's engine
      const t2 = Date.now();
      const whole = await page.evaluate(() => {
        const d = window.cmMatch.driver;
        d.pause();
        const t0 = performance.now();
        while (!d.engine.ended) d.advanceTicks(2000);
        const s = d.engine.stats();
        return { ms: performance.now() - t0, stats: s, score: d.state.score.slice(), finished: d.state.finished,
          doc: JSON.stringify(d.recording) };
      });
      report.restSeconds = (Date.now() - t2) / 1000;
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(shots, 'ui1-03-full-time.png') });
      const doc = JSON.parse(whole.doc);
      const cmp = J.compareRecordings(doc, want, { skip: ['saveCheck'] });
      const bad = Object.entries(cmp).filter(([, v]) => v.equal !== true).map(([k, v]) => `${k}: ${JSON.stringify(v)}`);
      report.whole = { frames: doc.frames.length, events: doc.events.length, score: whole.score, finished: whole.finished,
        engineMsPerTick: whole.stats.msPerTick, maxMs: whole.stats.maxMs, error: whole.stats.error, differing: bad.length };
      report.errors = errors;
      fs.writeFileSync(path.join(shots, 'ui1-report.json'), JSON.stringify(report, null, 1));
      assert.deepStrictEqual(errors, []);
      assert.deepStrictEqual(bad, []);
      assert.ok(live.clockSeconds[1] > live.clockSeconds[0], 'clock advances');
      assert.ok(Math.abs(live.ticksPerSecond - 64) < 2, `ticks per second ${live.ticksPerSecond}`);
      assert.ok(live.engineMsPerTick < 1000 / 64, `engine cost ${live.engineMsPerTick} ms per tick`);
      assert.deepStrictEqual(whole.score, want.result.score);
    } finally {
      await browser.close();
      server.close();
    }
  });
