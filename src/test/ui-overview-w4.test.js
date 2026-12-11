// P4-W4: the Overview tab, the header and the commentary bar against the
// running original (copy/web-ref/index.md §§3-5) and the exe:
//   * the period text of the match time box (MATCH_TIME_BOX 0058f730: the
//     period code 008d2340 from MATCH +0x6c8, words 008d2390) and its minute
//     trunc(+0xac x +0xa0f48 / 480): stoppage time counts on;
//   * the half-time line 'hfts' (005a2d00 / 005a4ff0): skin 'selc' colour
//     (0x00d45588, filled by 009be720), under the longer incident list, the
//     extra-time and shoot-out forms; the shoot-out lists ('penl');
//   * the score box with a goal ruled out and with extra-time goals
//     (MATCH_TEAM +0x4ac, 0059a880);
//   * incident minutes = the clock minute + 1 (008d3da0's 1.0 added before
//     truncation), kept within the period;
//   * the goal bar flash (005972a0 from 0059d9f0, 100 ms timer +0x2c70 set by
//     0059a880 for events whose events.cfg byte +3 is set).
// Negative controls: the period rule and the half-time text broken on
// purpose make the same checks fail.
// Real data: the engine worlds in copy/engine-worlds (skipped without them).
// Original wording is read from the .ltf at run time, never written here.
// Browser (CM_BROWSER=1): header, half-time line and the flash on the page;
// screenshots in copy/ui-qa/w4/.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const FD = require('../ui/frame-driver.js');
const P = require('../ui/panels.js');
const TX = require('../ui/text-zh.js');

const ROOT = path.join(__dirname, '..', '..');
const WORLDS = path.join(ROOT, 'copy', 'engine-worlds');
const worldFile = n => path.join(WORLDS, n + '.js');
const DATA = process.env.CM0304_DATA || path.join(ROOT, 'copy', 'CM0304-MC', 'data');
const LTF = path.join(DATA, 'languages', 'Chinese (Simplified).ltf');

// -- the period code (008d2340) ------------------------------------------------------
// MATCH +0x6c8 values seen over whole matches of the engine (222-1051,
// 222-450 extra time, Arsenal-2826 extra time and a shoot-out), and the code
// the exe's branches give.
const PERIODS = [
  [0x220251, 0], [0x220250, 2], [0x221050, 2], [0x10220291, 1], [0x220291, 1], [0x220290, 3], [0x8220200, 10],
  [0x12220261, 4], [0x2220260, 6], [0x2202a1, 5], [0x2202a0, 7], [0x40001, 8], [0x80200, 8], [0xc200200, 8],
  [0x20004, 9], [0x20000, 10],
];
const periodMisses = fn => PERIODS.filter(([s, want]) => fn(s) !== want).map(([s, want]) => s.toString(16) + '->' + fn(s) + '/' + want);

test('period code: 008d2340 on the states the engine goes through', () => {
  assert.deepStrictEqual(periodMisses(FD.periodCode), []);
});

// A copy of frame-driver.js with one rule changed.
function mutated(file, from, to, name) {
  const src = fs.readFileSync(path.join(__dirname, '..', 'ui', file), 'utf8');
  assert.ok(src.includes(from), 'mutation site in ' + file);
  const mod = { exports: {} };
  const req = require('node:module').createRequire(path.join(__dirname, '..', 'ui', file));
  new Function('module', 'exports', 'require', src.replace(from, to))(mod, mod.exports, req);
  return mod.exports[name];
}
test('negative control: a period rule broken on purpose fails the check', () => {
  // first and second half swapped
  const bad = mutated('frame-driver.js', 'return f & 1 ? firstBit : firstBit | 2;', 'return f & 1 ? firstBit : (firstBit ^ 1) | 2;', 'periodCode');
  assert.ok(periodMisses(bad).length > 0);
  // the shoot-out test on 0x20000 dropped
  const bad2 = mutated('frame-driver.js', 'if (!(f & 0x20000)) return 8;', '', 'periodCode');
  assert.ok(periodMisses(bad2).length > 0);
});

// -- the half-time line (005a4ff0) -----------------------------------------------------
const T = (k, v) => TX.t(k, v);
const HT_CASES = [
  [{ half: 1, halfTimeScore: null }, null],
  [{ half: 2, halfTimeScore: [2, 0], score: [3, 0] }, 'Score at half time: 2-0'],
  // extra time: "HT", then FT = +0x6c (the score at 90), ET = +0x6e (with extra time)
  [{ half: 1, halfTimeScore: [1, 1], score: [2, 1], score90: [1, 1], etScore: [2, 1] }, 'HT 1-1 / FT 1-1 ET 2-1'],
  [{ half: 2, halfTimeScore: [0, 0], score: [1, 1], score90: [1, 1], etScore: [1, 1], pens: [4, 5] }, 'HT 0-0 / FT 1-1 ET 1-1 Pens 4-5'],
  // a shoot-out straight after 90 minutes: no FT / ET part
  [{ half: 2, halfTimeScore: [0, 1], score: [1, 1], pens: [3, 2] }, 'HT 0-1 Pens 3-2'],
];
const htMisses = fn => HT_CASES.filter(([st, want]) => fn(T, st) !== want).map(([, want]) => want);
test('half-time line: the four forms 005a4ff0 builds', () => {
  TX.setOriginal({});
  assert.deepStrictEqual(htMisses(P.halfTimeText), []);
});
test('negative control: FT and ET read the other way round fails the check', () => {
  TX.setOriginal({});
  const bad = mutated('panels.js', '{ n1: (st.score90 || st.score)[0], n2: (st.score90 || st.score)[1], n3: et[0], n4: et[1] }',
    '{ n1: et[0], n2: et[1], n3: (st.score90 || st.score)[0], n4: (st.score90 || st.score)[1] }', 'halfTimeText');
  assert.ok(htMisses(bad).length > 0);
});
test('the .ltf has the period words and the half-time keys', { skip: fs.existsSync(LTF) ? false : 'original .ltf missing' }, () => {
  const lang = TX.parseLtf(new TextDecoder('utf-16le').decode(fs.readFileSync(LTF)), TX.ORIGINAL_KEYS);
  for (const k of ['Kick Off', 'Half Time', 'First Half', 'Second Half', 'ET Kick Off', 'ET Half Time', 'ET First Half',
    'ET Second Half', 'Penalties', 'Abandoned', 'Full Time<COMMENT - end of match>', 'HT <%number#1>-<%number#2>',
    '/ FT <%number#1>-<%number#2> ET <%number#3>-<%number#4>', 'Pens <%number#1>-<%number#2>', 'Penalty Shoot-out',
    'Score at half time: <%number#1>-<%number#2>'])
    assert.ok(lang[k], 'the .ltf has ' + k);
});

// -- whole matches through the engine driver --------------------------------------------
const haveWorlds = ['222-450', 'Juventus-20221230-2212', 'Real_Madrid-20221230-1006', 'Barcelona-7'].every(n => fs.existsSync(worldFile(n)));
function wholeMatch(name) {
  const J = require('../../tools/match-oracle/js_frames.js');
  const ED = require('../ui/engine-driver.js');
  const d = ED.createSync(J.readWorldFile(worldFile(name)), {});
  const seen = { periods: [], scores: [], headMinutes: new Set() };
  let last = -1;
  while (!d.state.finished) {
    d.advanceTicks(64);
    const st = d.state;
    if (st.period !== last) { seen.periods.push([st.period, Math.floor(st.time / 60)]); last = st.period; }
    seen.scores.push(st.score.join('-'));
    if (st.period === 2) seen.headMinutes.add(Math.floor(st.time / 60));
  }
  return { d, seen, doc: d.recording };
}
const clockAt = (doc, step) => { let c = 0; for (const f of doc.frames) { if (f[0] > step) break; c = f[1]; } return c; };

test('222-450 (extra time): periods, score box with the extra-time goal, the half-time line', { skip: haveWorlds ? false : 'engine worlds missing', timeout: 600000 }, () => {
  TX.setOriginal({});
  const { d, seen } = wholeMatch('222-450');
  const st = d.state;
  // a golden goal ends it in the first half of extra time (MATCH +0x6c8
  // 0x2220460 -> 0x8220200)
  assert.deepStrictEqual(seen.periods.map(p => p[0]), [2, 1, 3, 4, 6, 10]);
  // half time at 45 and the extra-time kick-off at 90, by the clock minute
  assert.deepStrictEqual(seen.periods.filter(p => p[0] === 1 || p[0] === 4).map(p => p[1]), [45, 90]);
  // stoppage time counts on: first-half minutes past 45
  assert.ok([...seen.headMinutes].some(m => m > 45), 'a first-half minute over 45');
  assert.deepStrictEqual([st.score, st.score90, st.etScore], [[2, 1], [1, 1], [2, 1]]);
  assert.strictEqual(P.halfTimeText(T, st), 'HT 1-1 / FT 1-1 ET 2-1');
});

test('Juventus-20221230-2212: a goal ruled out, own goal, shoot-out', { skip: haveWorlds ? false : 'engine worlds missing', timeout: 600000 }, () => {
  TX.setOriginal({});
  const { d, seen, doc } = wholeMatch('Juventus-20221230-2212');
  const st = d.state;
  // +0x6c went 1 -> 2 -> 1 within a few ticks: the box follows it down
  assert.ok(doc.frames.some(f => f[3] === 2), 'the frame score went to 2 (the goal later ruled out)');
  assert.strictEqual(st.score.join('-'), '1-1', seen.scores.slice(-3).join(' '));
  assert.strictEqual(st.period, 8, 'after the shoot-out 0x20000 stays clear: "Penalties"');
  assert.deepStrictEqual(st.pens, [4, 2]);
  assert.strictEqual(P.halfTimeText(T, st), 'HT 1-1 / FT 1-1 ET 1-1 Pens 4-2');
  // the own goal: listed on the side that benefits, minute = clock minute + 1
  const og = st.incidents.find(i => i.type === 'own_goal');
  assert.ok(og);
  assert.strictEqual(P.incidentSide(og), 1 - og.team);
  assert.strictEqual(og.minute, Math.trunc(clockAt(doc, og.step) / 320) + 1);
  const ctx = { t: T };
  const so = [0, 1].map(s => P.incidentRows(ctx, st.incidents.filter(i => P.incidentSide(i) === s), { shootout: true }));
  assert.strictEqual(so[0].length + so[1].length, 8, 'eight kicks');
});

test('incident minutes: the clock minute + 1 within the period (Real_Madrid-20221230-1006, Barcelona-7)', { skip: haveWorlds ? false : 'engine worlds missing', timeout: 600000 }, () => {
  TX.setOriginal({});
  for (const name of ['Real_Madrid-20221230-1006', 'Barcelona-7']) {
    const { d, doc } = wholeMatch(name);
    const st = d.state;
    assert.ok(st.incidents.length > 2, name);
    for (const i of st.incidents) {
      const c = Math.trunc(clockAt(doc, i.step) / 320) + 1;
      const half = c <= 45 || i.minute <= 45 ? [1, 45] : [46, 90];
      assert.strictEqual(i.minute, Math.min(half[1], Math.max(half[0], c)), name + ' ' + JSON.stringify(i));
    }
    // a missed penalty (Barcelona-7) is its own grey row after the goals
    const ctx = { t: T };
    if (name === 'Barcelona-7') {
      const mp = st.incidents.find(i => i.type === 'missed_penalty');
      const rows = P.incidentRows(ctx, st.incidents.filter(i => P.incidentSide(i) === mp.team));
      const at = rows.findIndex(r => r.colour === 'misc');
      assert.ok(at >= 0 && rows.slice(at).every(r => r.colour !== 'incc'), JSON.stringify(rows.map(r => r.colour)));
      assert.strictEqual(rows[at].text, mp.player + ' missed penalty');
    }
    // one player's goals in one row, the minutes joined in order
    for (const s of [0, 1]) {
      const rows = P.incidentRows(ctx, st.incidents.filter(i => P.incidentSide(i) === s));
      const names = rows.filter(r => r.colour === 'incc').map(r => r.text);
      assert.strictEqual(new Set(names).size, names.length, name + ': one row per scorer');
    }
  }
});

// -- the page (CM_BROWSER=1) -------------------------------------------------------------
const browserSkip = (!process.env.CM_BROWSER ? 'set CM_BROWSER=1 to run the page check' : false)
  || (!fs.existsSync(worldFile('222-1051')) ? 'copy/engine-worlds missing' : false)
  || (!fs.existsSync(path.join(ROOT, 'dist/cm0304-match.html')) ? 'dist/cm0304-match.html missing (run python3 -I src/build.py)' : false);

test('the page: header periods, the half-time line, the goal bar flash', { skip: browserSkip, timeout: 900000 }, async t => {
  const { playwright, launch, serve } = require('./browser-kit.js');
  const pw = playwright();
  if (!pw) { t.skip('Playwright not found'); return; }
  const shots = path.join(ROOT, 'copy/ui-qa/w4');
  fs.mkdirSync(shots, { recursive: true });
  const lang = fs.existsSync(LTF) ? TX.parseLtf(new TextDecoder('utf-16le').decode(fs.readFileSync(LTF)), TX.ORIGINAL_KEYS) : {};
  const word = k => (lang[k] || k).replace(/<COMMENT[^>]*>/g, '');
  const server = await serve(ROOT);
  const browser = await launch(pw);
  const base = `http://127.0.0.1:${server.address().port}/dist/cm0304-match.html`;
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    await page.goto(base + '?engine=222-1051&panel=bmin');
    await page.waitForFunction(() => window.cmMatch && window.cmMatch.driver && window.cmMatch.driver.engine, null, { timeout: 60000 });
    const head = () => page.evaluate(() => [...document.querySelectorAll('.mttm-half,.mttm-min')].map(e => e.textContent));
    const settle = () => page.evaluate(async () => { const d = window.cmMatch.driver; if (d.pause) d.pause(); await new Promise(r => setTimeout(r, 500)); window.cmMatch.screen.update(); });
    await settle();
    assert.deepStrictEqual(await head(), [word('Kick Off'), '0']);
    await page.screenshot({ path: path.join(shots, '222-1051-kickoff.png') });
    // half time: the first frame with the second-half flag, stopped
    await page.evaluate(async () => {
      const d = window.cmMatch.driver;
      await d.seek(44 * 60);
      for (let n = 0; n < 2000 && d.state.period !== 1; n++) { d.advanceTicks(8); if (n % 50 === 0) await new Promise(r => setTimeout(r, 0)); }
    });
    await settle();
    assert.deepStrictEqual(await head(), [word('Half Time'), '45']);
    const ht = await page.evaluate(() => {
      const hl = document.querySelector('.cm-hfts');
      const rows = [...document.querySelectorAll('.cm-tab-table')].slice(0, 2).map(tb => [...tb.querySelectorAll('.cm-row')].map(r => r.getBoundingClientRect()));
      const last = rows.flat().reduce((a, r) => (r.bottom > a.bottom ? r : a));
      const name = rows[0][0];
      const tab = document.querySelector('.cm-tab .lbl');
      const sel = [...document.querySelectorAll('.cm-tab')].find(e => e.dataset.panel === 'bmin').querySelector('.lbl');
      const b = hl.getBoundingClientRect();
      return { text: hl.textContent, colour: getComputedStyle(hl).color, selc: getComputedStyle(sel).color, top: b.top, centre: b.top + b.height / 2,
        lastCentre: last.top + last.height / 2, scale: window.cmMatch.screen.scale(), left: b.left, nameLeft: name.left, tab: !!tab };
    });
    // yellow (the skin's selc, as the selected tab), 32 px under the last row's centre
    assert.strictEqual(ht.colour, ht.selc);
    assert.ok(Math.abs((ht.centre - ht.lastCentre) / ht.scale - 32) < 0.6, JSON.stringify(ht));
    assert.ok(ht.left > ht.nameLeft, 'starts where the names start, inside the home list');
    assert.ok(ht.text.includes('1') && ht.text.includes('0'), ht.text);
    await page.screenshot({ path: path.join(shots, '222-1051-half-time.png') });
    // the flash: a goal line swaps its colours every 100 ms, a kick-off line does not
    const sample = key => page.evaluate(async key => {
      const s = window.cmMatch.screen;
      s.selectPanel('mtst');
      s.showCommentary({ key, team: 0, variant: 0, args: { tc: 'X', t: 'X' } });
      const txt = document.querySelector('[data-id="cmnt"] .lbl');
      const out = [];
      for (let i = 0; i < 12; i++) {
        await new Promise(r => setTimeout(r, 50));
        out.push(txt && !txt.closest('[hidden]') ? txt.style.color : null);
      }
      return { out };
    }, key);
    const goal = await sample('EVENT_GOAL_SCORED');
    await page.screenshot({ path: path.join(shots, '222-1051-goal-bar.png') });
    const kick = await sample('EVENT_KICK_OFF');
    assert.ok(new Set(goal.out).size >= 2, 'the goal bar flashes: ' + goal.out.join(' '));
    assert.strictEqual(new Set(kick.out.slice(2)).size, 1, 'a kick-off line keeps its colours: ' + kick.out.join(' '));
    // full time: the period word and the last minute
    await page.evaluate(async () => { const d = window.cmMatch.driver; await d.engine.finish(); d.advanceTicks(1e6); window.cmMatch.screen.selectPanel('bmin'); });
    await settle();
    const ft = await head();
    assert.strictEqual(ft[0], word('Full Time<COMMENT - end of match>'));
    assert.strictEqual(ft[1], '95');
    await page.screenshot({ path: path.join(shots, '222-1051-full-time.png') });
    assert.deepStrictEqual(errors, []);
    await page.close();
  } finally {
    await browser.close();
    server.close();
  }
});
