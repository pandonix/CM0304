// P4-W2: data the screen took from the mock only, now from the engine.
//   * fixture box (005a4ff0): date (SI_SHORT_DATE "-long", 00976400),
//     weather (006ded50), venue, referee, attendance from the second half;
//   * the commentary bar's possession (0059a470 / 0059a880: 100 -
//     trunc(MATCH +0x427a4 / 100); full time 0059c550: the whole match's
//     share, labelled "Possession");
//   * the captain's "(c)" (team stats +0x88, 005b4570);
//   * the bottom buttons (00599540 'ithd' mlsp / mltp; message 0xf flags
//     00594f10; MATCH_SERVER_GAME vf19 0042a160 / vf18 0042ba60).
// Real data: the engine worlds in copy/engine-worlds and the original's
// recording of 222-1051 (copy/match-frames); skipped without them. The
// Chinese words come from the original .ltf at run time, never from here.
// Browser (CM_BROWSER=1): the page on 12 matches without console errors,
// screenshots in copy/ui-qa/w2/.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const P = require('../ui/panels.js');
const TX = require('../ui/text-zh.js');
const FD = require('../ui/frame-driver.js');

const ROOT = path.join(__dirname, '..', '..');
const DATA = process.env.CM0304_DATA || path.join(ROOT, 'copy', 'CM0304-MC', 'data');
const LTF = path.join(DATA, 'languages', 'Chinese (Simplified).ltf');
const WORLDS = path.join(ROOT, 'copy', 'engine-worlds');
const worldFile = n => path.join(WORLDS, n + '.js');

function loadJs(file, name) {
  const g = {};
  new Function('window', fs.readFileSync(file, 'utf8'))(g);
  return g[name];
}
function kickoff(name) {
  const EW = require('../io/engine-world.js'), FR = require('../io/frames.js');
  const world = loadJs(worldFile(name), 'CM_ENGINE_WORLD');
  const { m, match } = EW.fromDoc(world, s => new Uint8Array(zlib.gunzipSync(Buffer.from(s, 'base64'))));
  return { world, m, match, rec: FR.recorder(m, match, {}) };
}

// -- wording -------------------------------------------------------------------------
test('long date: day of the year from 0, weekday and month by name, year (00976400 default branch)', () => {
  // English fallback (no .ltf): the key itself with its fields filled
  const t = (k, v) => TX.t(k, v);
  TX.setOriginal({});
  assert.strictEqual(P.longDate(t, { day: 221, year: 2003 }), 'Sunday 10 August 2003');
  assert.strictEqual(P.longDate(t, { day: 0, year: 2004 }), 'Thursday 1 January 2004');
  assert.strictEqual(P.longDate(t, { day: 365, year: 2004 }), 'Friday 31 December 2004');   // leap year
  assert.strictEqual(P.longDate(t, null), '');
});

test('weather: wind, rain and temperature as 006ded50 joins them', () => {
  TX.setOriginal({});
  const t = (k, v) => TX.t(k, v);
  assert.strictEqual(P.weatherText(t, { wind: 0, rain: 0, temperature: 29 }), 'Dry 29°C');
  assert.strictEqual(P.weatherText(t, { wind: 1, rain: 0, temperature: 35 }), 'Breezy 35°C');
  assert.strictEqual(P.weatherText(t, { wind: 4, rain: 5, temperature: -2 }), 'Gale, Downpour -2°C');
  assert.strictEqual(P.weatherText(t, { wind: 0, rain: 4, temperature: 10 }), 'Invalid Precipitation 10°C');
  assert.strictEqual(P.weatherText(t, { wind: 0, rain: 9, temperature: -5 }), 'Heavy Snow -5°C');
});

test('fixture values: unknown stadium only without a stadium record, venue with city, referee fallback', () => {
  TX.setOriginal({});
  const t = (k, v) => TX.t(k, v);
  assert.strictEqual(P.fixtureValues(t, { hasStadium: false }).venue, 'Unknown Stadium');
  assert.strictEqual(P.fixtureValues(t, { hasStadium: true }).venue, '');          // record without a name: "-"
  assert.strictEqual(P.fixtureValues(t, { hasStadium: true, venue: 'V', city: 'C' }).venue, 'V, C');
  assert.strictEqual(P.fixtureValues(t, {}).venue, 'Unknown Stadium');             // the mock's rule
  assert.strictEqual(P.fixtureValues(t, {}).referee, 'Unknown');
  const v = P.fixtureValues(t, { siDate: { day: 221, year: 2003 }, weatherRaw: { wind: 0, rain: 1, temperature: 8 } });
  assert.deepStrictEqual([v.date, v.weather], ['Sunday 10 August 2003', 'Wet 8°C']);
});

test('Chinese wording from the original .ltf (date, weather, degree sign)', { skip: fs.existsSync(LTF) ? false : 'original .ltf missing' }, () => {
  const lang = TX.parseLtf(new TextDecoder('utf-16le').decode(fs.readFileSync(LTF)), TX.ORIGINAL_KEYS);
  TX.setOriginal(lang);
  try {
    const t = (k, v) => TX.t(k, v);
    for (const k of ['Sunday', 'August', 'Dry', 'Breezy', '°C', '<%string#1 day of month> <%number#1-nth day of month> <%string#2 month> <%number#2 year>'])
      assert.ok(lang[k], 'the .ltf has ' + k);
    const d = P.longDate(t, { day: 221, year: 2003 });
    assert.ok(d.includes('2003') && d.includes('10') && d.includes(lang.Sunday) && d.includes(lang.August), d);
    assert.ok(!/<%|day of month|nth/.test(d), d);
    assert.strictEqual(P.weatherText(t, { wind: 1, rain: 0, temperature: 35 }), lang.Breezy + ' 35' + lang['°C']);
  } finally { TX.setOriginal({}); }
});

// -- engine data -----------------------------------------------------------------------
const haveIndex = fs.existsSync(path.join(WORLDS, 'index.js'));
test('fixture records of all sample worlds: the date equals the index, weather in range', { skip: haveIndex ? false : 'copy/engine-worlds missing', timeout: 300000 }, () => {
  const idx = loadJs(path.join(WORLDS, 'index.js'), 'CM_ENGINE_INDEX').matches;
  let league = 0;
  for (const e of idx) {
    if (!fs.existsSync(worldFile(e.name))) continue;
    const fx = kickoff(e.name).rec.doc.fixture;
    const d = new Date(Date.UTC(fx.date.year, 0, 1 + fx.date.day)).toISOString().slice(0, 10);
    assert.strictEqual(d, e.date, e.name);
    assert.ok(fx.weather.wind <= 4 && fx.weather.rain <= 9 && fx.weather.rain !== 4, e.name + ' ' + JSON.stringify(fx.weather));
    assert.ok(fx.attendance > 0 && fx.competition >= 0, e.name);
    if (fx.stage >= 0 && fx.group === -1 && fx.round >= 0) league++;
  }
  // friendlies and cups are most of the sample; some league matches
  assert.ok(league > 0 && league < idx.length, String(league));
});

const have1051 = fs.existsSync(worldFile('222-1051')) && fs.existsSync(path.join(ROOT, 'copy/match-frames/222-1051.js'));
test('222-1051: possession, captains and attendance through the frame driver', { skip: have1051 ? false : 'world or recording missing', timeout: 300000 }, () => {
  const { world, m, match } = kickoff('222-1051');
  const EW = require('../io/engine-world.js');
  const live = EW.liveMatch(world, s => new Uint8Array(zlib.gunzipSync(Buffer.from(s, 'base64'))), {});
  // the engine's first 3000 ticks
  while (live.doc.frames.length < 3000 && live.playOne());
  const doc = live.doc;
  assert.deepStrictEqual(doc.possession[0], [doc.frames[0][0], 5000], 'MATCH +0x427a4 starts at 5000 (start.js)');
  assert.ok(doc.possession.length > 2, 'the share moves');
  for (const [, v] of doc.possession) assert.ok(v >= 0 && v <= 10000, String(v));
  const caps = [0, 1].map(s => doc.captains.filter(r => r[1] === s));
  assert.ok(caps[0].length && caps[1].length, 'a captain row per side');
  const ts = m.u32(match + 0x90) + 0x5a0;
  assert.deepStrictEqual([caps[0][0][2], caps[1][0][2]], [m.i8(ts + 0x88), m.i8(ts + 0x688 + 0x88)]);

  const d = FD.create(doc, { rate: 600 });
  d.play();
  d.advance(240);
  const st = d.state;
  const last = doc.possession.filter(r => r[0] <= d.frame().tick).pop()[1];
  assert.deepStrictEqual(st.last5, [100 - Math.trunc(last / 100), Math.trunc(last / 100)]);
  const cap = d.teams.map(tm => tm.squad.filter(p => p.captain));
  assert.strictEqual(cap[0].length, 1);
  assert.strictEqual(cap[1].length, 1);
  assert.strictEqual(cap[0][0].statsSlot, caps[0][0][2]);
  assert.strictEqual(st.fixture.attendance, null, 'no attendance in the first half');
  assert.strictEqual(st.fixture.otherMatches, false);
  assert.strictEqual(st.fixture.leagueStage, false, 'a friendly: no league stage');
  assert.ok(st.fixture.weatherRaw && st.fixture.siDate.year === 2003);

  // the original's recording of the whole match with the world's fixture
  // record: the attendance from the second half, possession at full time
  const rec = loadJs(path.join(ROOT, 'copy/match-frames/222-1051.js'), 'CM_MATCH_FRAMES');
  rec.fixture = doc.fixture;
  const r = FD.create(rec, { rate: 6000 });
  r.play();
  // frames, not clock: the clock stops at the whistle and goes back to
  // 45:00 for the second half
  const second = rec.frames.findIndex(f => f[2] & 0x80);
  r.advanceTicks(second - 50);
  assert.strictEqual(r.state.fixture.attendance, null);
  r.advanceTicks(100);
  assert.strictEqual(r.state.fixture.attendance, doc.fixture.attendance);
  while (!r.state.finished) r.advance(600);
  const z = rec.zones[rec.zones.length - 1][2];
  const h = z[0][0] + z[1][0] ? Math.trunc(z[0][0] * 100 / (z[0][0] + z[1][0])) : 50;
  assert.deepStrictEqual([r.state.last5, r.state.last5Label], [[h, 100 - h], 'Possession']);
  // back to the start: the rules start again
  r.seek(10);
  assert.strictEqual(r.state.fixture.attendance, null);
  assert.strictEqual(r.state.last5Label, null);
});

// -- the page (CM_BROWSER=1) ------------------------------------------------------------
// 12 matches (friendlies, cups, a league match, extra time) open without
// console errors; the fixture box, the bar and the bottom buttons as the
// rules say. Screenshots: copy/ui-qa/w2/.
const PAGE_MATCHES = ['222-1051', '111-3524', '111-1507', '222-450', 'AC_Milan-2', 'Barcelona-470', 'Juventus-137',
  'Arsenal-2826', 'Brescia-20230101-387', 'livepool-190', 'parma-77', 'Juventus-311'];
const browserSkip = (!process.env.CM_BROWSER ? 'set CM_BROWSER=1 to run the page check' : false)
  || (!haveIndex ? 'copy/engine-worlds missing' : false)
  || (!fs.existsSync(path.join(ROOT, 'dist/cm0304-match.html')) ? 'dist/cm0304-match.html missing (run python3 -I src/build.py)' : false);

test('the page: fixture box, possession bar, captain, bottom buttons on 12 matches', { skip: browserSkip, timeout: 900000 }, async t => {
  const { playwright, launch, serve } = require('./browser-kit.js');
  const pw = playwright();
  if (!pw) { t.skip('Playwright not found'); return; }
  const shots = path.join(ROOT, 'copy/ui-qa/w2');
  fs.mkdirSync(shots, { recursive: true });
  const server = await serve(ROOT);
  const browser = await launch(pw);
  const base = `http://127.0.0.1:${server.address().port}/dist/cm0304-match.html`;
  const report = {};
  try {
    for (const name of PAGE_MATCHES) {
      if (!fs.existsSync(worldFile(name))) { report[name] = 'missing'; continue; }
      const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
      const errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
      await page.goto(base + '?engine=' + name + '&panel=bmin');
      await page.waitForFunction(() => window.cmMatch && window.cmMatch.driver && window.cmMatch.driver.engine, null, { timeout: 60000 });
      await page.waitForTimeout(2500);
      const got = await page.evaluate(() => {
        const d = window.cmMatch.driver, fx = d.state.fixture;
        const cells = [...document.querySelectorAll('.cm-table')].map(tb => [...tb.querySelectorAll('div,span')].map(e => e.textContent));
        return {
          tabs: [...document.querySelectorAll('.cm-tab')].map(e => e.dataset.panel),
          last5: d.state.last5, poss: d.engine && d.recording ? (d.recording.possession || []).length : null,
          captains: d.teams.map(tm => tm.squad.filter(p => p.captain).length),
          fixture: { date: !!(fx.siDate && fx.siDate.year), weather: !!fx.weatherRaw, league: fx.leagueStage, other: fx.otherMatches },
          text: document.body.innerText,
        };
      });
      await page.screenshot({ path: path.join(shots, name + '-overview.png') });
      // the ratings panel, with the captain marked
      // P4-W6: the screen follows the controller's view (the 2D pitch comes
      // up for a highlight, 00596cb0): pause so the ratings stay chosen
      await page.evaluate(() => { window.cmMatch.driver.pause(); window.cmMatch.screen.selectPanel('bmts'); });
      await page.waitForTimeout(400);
      const ratings = await page.evaluate(() => document.body.innerText);
      await page.screenshot({ path: path.join(shots, name + '-ratings.png') });
      report[name] = { errors, tabs: got.tabs, league: got.fixture.league, captains: got.captains, last5: got.last5 };
      assert.deepStrictEqual(errors, [], name);
      // bottom row: home stats, ratings, away stats, the table only in a league stage
      assert.ok(!got.tabs.includes('mlsp'), name + ': no latest scores');
      assert.strictEqual(got.tabs.includes('mltp'), !!got.fixture.league, name + ': league table button');
      assert.ok(['hfms', 'bmts', 'afms'].every(id => got.tabs.includes(id)), name);
      assert.deepStrictEqual(got.captains, [1, 1], name + ' captains');
      assert.ok(got.fixture.date && got.fixture.weather, name);
      assert.strictEqual(got.fixture.other, false);
      assert.ok(/\(c\)/.test(ratings), name + ': a "(c)" in the ratings');
      await page.close();
    }
  } finally {
    fs.writeFileSync(path.join(shots, 'report.json'), JSON.stringify(report, null, 1));
    await browser.close();
    server.close();
  }
});
