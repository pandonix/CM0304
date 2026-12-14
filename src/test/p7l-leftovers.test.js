// P7-L: three small page leftovers.
//
// 1. Goal depth. The match screen hands the pitch control the stadium
//    record's length, width and goal depth (00595180 reads MATCH +0x7c
//    +8, +0xc, +0x20 for 009d7380); the default 18 only when there is no
//    match. The recording (frames.js) now keeps +0x20 and renderOptions
//    passes it; a recording without it keeps 18.
// 2. The competition name. The fixture box (005a4ff0) and the commentary
//    tag <c> (008ecb60, <%comp#1-short>) name the competition; the world
//    has only the record, and frame-driver.js read doc.meta.fixtureNames,
//    which nothing set, so the name was always empty. A page that knows
//    the competition (new-matches index, play page cup groups) now passes
//    it in the world's meta; frames.js copies it to the recording.
// 3. Clip replays (replay.js, the recorded-frame path the mock driver
//    uses): drawn between the step before and the current one by the
//    share of the step period gone, as 0059d9f0 draws every update.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const FD = require('../ui/frame-driver.js');
const R = require('../ui/replay.js');

const ROOT = path.resolve(__dirname, '../..');
const WORLD = path.join(ROOT, 'copy/engine-worlds/222-1051.js');
const skip = fs.existsSync(WORLD) ? false : 'missing copy/engine-worlds/222-1051.js (original data)';

test('renderOptions: the recording\'s goal depth, 18 for an older recording', () => {
  assert.deepStrictEqual(FD.renderOptions({ pitch: { length: 1150, width: 720, goalDepth: 12 } }).pitch,
    { length: 1150, width: 720, goalDepth: 12 });
  assert.deepStrictEqual(FD.renderOptions({ pitch: { length: 1150, width: 720 } }).pitch,
    { length: 1150, width: 720, goalDepth: 18 });
  assert.strictEqual(FD.renderOptions({ pitch: { length: 1150, width: 720, goalDepth: 0 } }).pitch.goalDepth, 0);
  assert.strictEqual(FD.renderOptions({}).pitch, undefined);
});

function driverFor(world, opts) {
  const ED = require('../ui/engine-driver.js');
  return ED.create(world, ED.decodeSync(world), opts || {});
}

test('real world 222-1051: the recording\'s pitch is the stadium record (+8, +0xc, +0x20)', { skip }, () => {
  const J = require('../../tools/match-oracle/js_frames.js');
  const d = driverFor(J.readWorldFile(WORLD));
  const m = d.engine.memory, st = m.u32(d.engine.match + 0x7c);
  const want = { length: m.i32(st + 8), width: m.i32(st + 0xc), goalDepth: m.i32(st + 0x20) };
  assert.deepStrictEqual(d.recording.pitch, want);
  assert.notStrictEqual(want.goalDepth, 18, 'a stadium whose depth is not the default (else the check proves nothing)');
  assert.deepStrictEqual(FD.renderOptions(d.recording).pitch, want);
  // no names given: empty, as before, and no meta in the recording
  assert.strictEqual(d.recording.meta, undefined);
  assert.strictEqual(d.state.fixture.competition, '');
});

test('real world 222-1051 with a competition name: fixture box and <c> get it', { skip }, () => {
  const J = require('../../tools/match-oracle/js_frames.js');
  const w = J.readWorldFile(WORLD);
  w.meta = Object.assign({}, w.meta, { fixtureNames: { competition: 'COMP-LONG', competitionShort: 'COMP' } });
  const d = driverFor(w);
  assert.deepStrictEqual(d.recording.meta, { fixtureNames: { competition: 'COMP-LONG', competitionShort: 'COMP' } });
  assert.strictEqual(d.state.fixture.competition, 'COMP-LONG');
  assert.strictEqual(d.state.fixture.competitionShort, 'COMP');
  d.setMode(0);
  d.seek(10 * 60);
  const evs = d.state.report.filter(e => e.args && e.code != null);
  assert.ok(evs.length > 0, 'engine commentary events by 10 minutes');
  for (const e of evs) { assert.strictEqual(e.args.c, 'COMP'); assert.strictEqual(e.args.C, 'COMP'); }
  // the commentary formatter writes it for a <c> tag
  const C = require('../ui/commentary.js');
  const db = { events: { X: { name: 'X', id: 1, importance: 0, langs: { CHINESE_SIMPLIFIED: [{ ingame: 'in the <c> today', duration: 1000 }] } } } };
  const out = C.format({ key: 'X', team: 0, args: evs[0].args }, db, null);
  assert.strictEqual(out.lines[0].text, 'in the COMP today');
});

test('real world 222-1051, the page passing the name (opts.fixtureNames): fixture box and <c>, the world untouched', { skip }, () => {
  const J = require('../../tools/match-oracle/js_frames.js');
  const w = J.readWorldFile(WORLD);
  const before = JSON.stringify(w.meta);
  const d = driverFor(w, { fixtureNames: { competition: 'PAGE-LONG', competitionShort: 'PAGE' } });
  assert.strictEqual(JSON.stringify(w.meta), before);
  assert.strictEqual(d.recording.meta, undefined);
  assert.strictEqual(d.state.fixture.competition, 'PAGE-LONG');
  d.setMode(0);
  d.seek(5 * 60);
  const evs = d.state.report.filter(e => e.args && e.code != null);
  assert.ok(evs.length > 0);
  for (const e of evs) assert.strictEqual(e.args.c, 'PAGE');
});

test('play page spec: a cup group names its competition, a league derby group does not', async () => {
  const PN = require('../ui/play-new.js');
  const zlib = require('node:zlib');
  const gz = b => zlib.gzipSync(Buffer.from(b)).toString('base64');
  const P = { base: {}, kits: { s: {} }, database: { s: {} }, eventWeights: null,
    archives: { s: { 1: gz([1, 2]), 2: gz([3, 4]) } },
    groups: [
      { key: 's/441', save: 's', competition: 441, label: 'CUP-NAME', pairs: [[10, 20, 1, 2, 1, 0, 0, 0]] },
      { key: 's/22', save: 's', competition: 22, label: 'DERBIES', pairs: [[10, 20, 1, 2, 1, 1, 0, 1]] },
    ] };
  const cup = await PN.spec(P, 's/441', 0, null, [1, 2]);
  assert.deepStrictEqual(cup.fixtureNames, { competition: 'CUP-NAME' });
  const derby = await PN.spec(P, 's/22', 0, null, [1, 2]);
  assert.strictEqual(derby.fixtureNames, undefined);
});

// ---- clip replays --------------------------------------------------------------------------------
const fr = (t, x) => ({ t, players: [{ x, y: 2 * x, heading: 90, lift: x / 10 }, null, { x: 5 }],
  officials: [{ x: x + 1, y: 0 }], ball: { x: 3 * x, y: 0, z: x / 2 } });

test('between: the point k of the way from a to b; missing ends drawn where b has them', () => {
  const a = fr(1, 100), b = fr(2, 200);
  const h = R.between(a, b, 0.25);
  assert.strictEqual(h.t, 2);
  assert.deepStrictEqual(h.players[0], { x: 125, y: 250, heading: 90, lift: 12.5 });
  assert.strictEqual(h.players[1], null);
  assert.deepStrictEqual(h.players[2], { x: 5 });
  assert.deepStrictEqual(h.officials[0], { x: 126, y: 0 });
  assert.deepStrictEqual(h.ball, { x: 375, y: 0, z: 62.5 });
  // the recorded frames are not changed
  assert.deepStrictEqual(a, fr(1, 100));
  assert.deepStrictEqual(b, fr(2, 200));
  // k = 0: frame b as it is
  assert.deepStrictEqual(R.between(a, b, 0), b);
});

test('clip replay: drawn between steps by the share of the step period (0059d9f0)', () => {
  const rp = R.create({ leadSeconds: 1, tailSeconds: 1 });
  for (let t = 0; t < 40; t++) rp.record(fr(t, 10 * t));
  const i = rp.mark(20, 'EVENT_GOAL_SCORED', 'goal');
  assert.ok(rp.play(i));
  assert.strictEqual(R.SPEEDS[rp.speedIdx].ms, 125);
  let f = rp.step(0);                 // the clip's first step, nothing before it
  assert.strictEqual(f.t, 12);
  assert.strictEqual(f.ball.x, 360);
  f = rp.step(125);                   // the next step exactly
  assert.strictEqual(f.t, 13);
  assert.strictEqual(f.ball.x, 390);
  f = rp.step(50);                    // 40% of the period gone: 40% of the way from step 12 to step 13
  assert.strictEqual(f.t, 13);
  assert.ok(Math.abs(f.ball.x - (360 + 0.4 * 30)) < 1e-9, String(f.ball.x));
  assert.ok(Math.abs(f.players[0].x - (120 + 0.4 * 10)) < 1e-9);
  assert.strictEqual(f.event, 'replay');
  // slower bar speed (Very Slow, 500 ms a step): the fraction runs over 500 ms
  rp.setSpeed(0);
  f = rp.step(310);                   // 0.4 + 0.62: step 14, 0.02 of its period gone
  assert.strictEqual(f.t, 14);
  f = rp.step(115);                   // 0.02 + 0.23 = a quarter of the way from step 13 to 14
  assert.strictEqual(f.t, 14);
  assert.ok(Math.abs(f.between - 0.25) < 1e-9, String(f.between));
  assert.ok(Math.abs(f.ball.x - (390 + 0.25 * 30)) < 1e-9, String(f.ball.x));
});

// -- the pages (CM_BROWSER=1; pages from CM_PAGES_DIR, default dist/, built by src/build_pages.py;
//    screenshots to CM_SHOTS_DIR, default .playwright-mcp/) ----------------------------------------
const PAGES = process.env.CM_PAGES_DIR ? path.resolve(process.env.CM_PAGES_DIR) : path.join(ROOT, 'dist');
const SHOTS = process.env.CM_SHOTS_DIR ? path.resolve(process.env.CM_SHOTS_DIR) : path.join(ROOT, '.playwright-mcp');
const PLAY = path.join(PAGES, 'cm0304-play.html'), NEW = path.join(PAGES, 'cm0304-new-matches.html');
const browserSkip = (!process.env.CM_BROWSER ? 'set CM_BROWSER=1 to run the page check' : false)
  || (!fs.existsSync(PLAY) || !fs.existsSync(NEW) ? 'cm0304-play.html or cm0304-new-matches.html missing in ' + PAGES : false);

test('pages: goal depth from the stadium; the new match\'s competition in the fixture box', { skip: browserSkip, timeout: 600000 }, async t => {
  const { playwright, launch, serve } = require('./browser-kit.js');
  const pw = playwright();
  if (!pw) { t.skip('Playwright not found'); return; }
  fs.mkdirSync(SHOTS, { recursive: true });
  const server = await serve(PAGES);
  const browser = await launch(pw);
  const base = `http://127.0.0.1:${server.address().port}/`;
  const pitchOf = () => {
    const R = window.cmMatch.screen.renderer(), d = window.cmMatch.driver;
    return { layout: [R.layout.length, R.layout.width, R.layout.goalDepth], pitch: d.recording.pitch,
      meta: d.recording.meta || null, fixture: d.state.fixture.competition };
  };
  try {
    // ---- new-matches page, new-1 ----
    const p = await browser.newPage({ viewport: { width: 1100, height: 820 } });
    const errors = [];
    p.on('pageerror', e => errors.push(String(e)));
    await p.goto(base + 'cm0304-new-matches.html?engine=new-1&t=150');
    await p.waitForFunction(() => window.cmMatch && window.cmMatch.screen.renderer && window.cmMatch.screen.renderer(), null, { timeout: 60000 });
    const r = await p.evaluate(pitchOf);
    // the competition the build wrote into the page's index (build_pages.py competitionName)
    const html = fs.readFileSync(NEW, 'utf8'), at = html.indexOf('CM_ENGINE_INDEX = {');
    const idx = JSON.parse(html.slice(at + 'CM_ENGINE_INDEX = '.length, html.indexOf(';\n', at)));
    const want = idx.matches.find(m => m.name === 'new-1').newMatch.competitionName;
    assert.ok(want, 'the index names the competition');
    assert.deepStrictEqual(r.layout, [r.pitch.length, r.pitch.width, r.pitch.goalDepth]);
    assert.strictEqual(typeof r.pitch.goalDepth, 'number');
    assert.strictEqual(r.fixture, want);
    assert.strictEqual(r.meta, null, 'the world (and so the recording) carries no names: they come beside it');
    await p.screenshot({ path: path.join(SHOTS, 'p7l-new1-pitch.png') });
    // the overview's fixture box shows it
    await p.evaluate(() => { const tab = document.querySelector('[data-panel="bmin"]'); if (tab) tab.click(); });
    await p.waitForTimeout(500);
    const text = await p.evaluate(() => document.body.innerText);
    assert.ok(text.includes(want), 'fixture box text has the competition');
    await p.screenshot({ path: path.join(SHOTS, 'p7l-new1-overview.png') });
    assert.deepStrictEqual(errors, []);
    await p.close();

    // ---- play page: a league derby (as ui-replay-pitch-p8v), no competition name ----
    const q = await browser.newPage({ viewport: { width: 1100, height: 820 } });
    const err2 = [];
    q.on('pageerror', e => err2.push(String(e)));
    await q.goto(base + 'cm0304-play.html?seeds=101,7');
    const clubs = () => q.locator('[role="listbox"] [role="option"]');
    await clubs().nth(5).click();
    await clubs().first().click();
    await q.getByRole('button', { name: '下一步：阵容与战术' }).click();
    await q.getByRole('button', { name: '确定' }).click();
    await q.waitForFunction(() => window.cmMatch && window.cmMatch.driver && window.cmMatch.driver.recording, null, { timeout: 60000 });
    await q.evaluate(() => { const d = window.cmMatch.driver; d.setMode(0); if (!d.state.running) d.play(); });
    await q.waitForFunction(() => window.cmMatch.screen.renderer && window.cmMatch.screen.renderer(), null, { timeout: 60000 });
    const r2 = await q.evaluate(pitchOf);
    assert.deepStrictEqual(r2.layout, [r2.pitch.length, r2.pitch.width, r2.pitch.goalDepth]);
    assert.strictEqual(typeof r2.pitch.goalDepth, 'number');
    assert.strictEqual(r2.meta, null);
    assert.strictEqual(r2.fixture, '');
    await q.screenshot({ path: path.join(SHOTS, 'p7l-play-pitch.png') });
    assert.deepStrictEqual(err2, []);
    await q.close();
    t.diagnostic(JSON.stringify({ new1: r, play: r2 }));
  } finally {
    await browser.close();
    server.close();
  }
});
