// P4-W6: viewing modes, replays and the Options menu (docs/render-notes.md
// §14, docs/ui-notes.md §11).
//
// Node:
//   * the rules in src/ui/replay.js, each checked by checkRules(); the same
//     checks run on mutated copies of the rules (one rule broken each) and
//     every mutant must fail them (negative controls);
//   * the frame driver on 222-1051 (engine, Full Match): the in-match goal
//     replay starts at the end of the goal's stretch with the highlight's
//     replay window, holds the live match, slows at the slow tick and 8
//     ticks later, shows the score before the goal, ends at the window's
//     end and is not repeated; with Replays = No there is none; the
//     highlights viewer plays the Key list's top play highlights in turn.
// Browser (CM_BROWSER=1): the page's Options menu (structure, defaults,
// stored choice), the 2D tab between highlights, the in-match replay on
// screen (R frames, Exit Replay, score), and the post-match viewer
// (View Highlights, bar, Previous/Next greyed, speed list, Exit).
// Screenshots in copy/ui-qa/w6/.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const R = require('../ui/replay.js');
const P = require('../ui/pacing.js');

const ROOT = path.resolve(__dirname, '../..');
const EVENTS_CFG = path.join(ROOT, 'copy/CM0304-MC/data/match events/events.cfg');
const WORLD = path.join(ROOT, 'copy/engine-worlds/222-1051.js');
const have = fs.existsSync(EVENTS_CFG) && fs.existsSync(WORLD);
const skip = have ? false : 'missing copy/ engine world 222-1051 or events.cfg (original data)';

// --------------------------------------------------------------- rules ---
// Each entry: what the rule is, and a check that fails when it is broken.
function memStore() { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; }
const goalInc = (o) => Object.assign({ start: 100, end: 200, level: 7, kind: 3, replay: [120, 152, 172] }, o);
function checkRules(X) {
  const bad = [];
  const ok = (c, what) => { if (!c) bad.push(what); };
  // Options speeds: the doubles at 00d23200..00d23220, menu order
  ok(JSON.stringify(X.OPTION_SPEEDS.map(v => v.x)) === '[0.6,0.72,1,3,8]', 'speeds 0.6/0.72/1/3/8');
  ok(JSON.stringify(X.OPTION_SPEEDS.map(v => v.name)) === '["Very Slow","Slow","Medium","Fast","Very Fast"]', 'speed names');
  ok(JSON.stringify(X.WATCH_MODES) === '["Full Match","Extended","Key","Only Commentary"]', 'watch modes');
  // defaults 005b1ce0 / 0059e310: Extended, 1.0, Replays Yes
  ok(X.DEFAULTS.mode === 1 && X.DEFAULTS.speed === 1 && X.DEFAULTS.replays === true, 'defaults');
  // stored settings: round trip, bad values fall back, no storage = defaults
  const s = memStore();
  ok(JSON.stringify(X.loadSettings(s)) === JSON.stringify({ mode: 1, speed: 1, replays: true }), 'empty store = defaults');
  X.saveSettings(s, { mode: 2, speed: 3, replays: false });
  ok(JSON.stringify(X.loadSettings(s)) === JSON.stringify({ mode: 2, speed: 3, replays: false }), 'stored choice read back');
  s.setItem(X.STORE_KEY, JSON.stringify({ mode: 7, speed: 2, replays: 'x' }));
  ok(JSON.stringify(X.loadSettings(s)) === JSON.stringify({ mode: 1, speed: 1, replays: true }), 'invalid stored values ignored');
  ok(X.loadSettings(null).mode === 1, 'no storage');
  // +/- keys: one speed at a time, stopping at the ends
  ok(X.stepSpeed(1, 1) === 3 && X.stepSpeed(1, -1) === 0.72 && X.stepSpeed(8, 1) === 8 && X.stepSpeed(0.6, -1) === 0.6, 'stepSpeed');
  // 00596370
  const o = { tick: 200, replays: true, replayedTo: null };
  ok(X.replayWanted(goalInc(), o) === true, 'goal replayed');
  ok(X.replayWanted(goalInc({ level: 6 }), o) === false, 'level 6 not replayed');
  ok(X.replayWanted(goalInc({ replay: [-1, -1, -1] }), o) === false, 'no window');
  ok(X.replayWanted(goalInc({ replay: [120, 152, -1] }), o) === false, 'no window end (+0x58)');
  ok(X.replayWanted(goalInc(), Object.assign({}, o, { tick: 199 })) === false, 'last tick not reached');
  ok(X.replayWanted(goalInc({ end: -1 }), o) === false, 'open highlight (live lists)');
  ok(X.replayWanted(goalInc(), Object.assign({}, o, { replays: false })) === false, 'Replays = No');
  ok(X.replayWanted(goalInc(), Object.assign({}, o, { replayedTo: 100 })) === true, 'replay match at the start: again allowed');
  ok(X.replayWanted(goalInc(), Object.assign({}, o, { replayedTo: 101 })) === false, 'already replayed');
  ok(X.replayWanted(null, o) === false, 'no highlight');
  // windows: in-match (0059a610 from 00596370's caller) and viewer (0059bc90)
  ok(JSON.stringify(X.goalWindow(goalInc())) === JSON.stringify({ from: 120, to: 172, slow: 152 }), 'goal window');
  ok(JSON.stringify(X.viewerWindow(goalInc(), false)) === JSON.stringify({ from: 100, to: 200, slow: -1 }), 'viewer window');
  ok(JSON.stringify(X.viewerWindow(goalInc(), true)) === JSON.stringify({ from: 100, to: 172, slow: 152 }), 'viewer goal window, from clamped to start');
  ok(JSON.stringify(X.viewerWindow(goalInc({ replay: [150, 170, 190] }), true)) === JSON.stringify({ from: 118, to: 190, slow: 170 }), 'viewer goal window - 0x20');
  // 0059dce0: 2 at the slow tick, 1 eight ticks later, else unchanged; none in the viewer
  ok(X.replaySpeedAt(152, 152, 3) === 2 && X.replaySpeedAt(160, 152, 2) === 1 && X.replaySpeedAt(153, 152, 2) === 2 && X.replaySpeedAt(151, 152, 3) === 3, 'slow-down ticks');
  ok(X.replaySpeedAt(152, -1, 3) === 3, 'no slow-down without a slow tick');
  // 00597aa0 over 005a5fa0's ratings, play highlights only
  const L = [{ level: 7, kind: 1 }, { level: 5, kind: 3 }, { level: 4, kind: 3 }, { level: 7, kind: 3 }, { level: 6, kind: 2 }];
  ok(X.viewerIndex(L, 2, 0, true) === 1 && X.viewerIndex(L, 2, 2, true) === 3 && X.viewerIndex(L, 2, 4, true) === -1, 'Key forward');
  ok(X.viewerIndex(L, 2, 2, false) === 1 && X.viewerIndex(L, 2, 0, false) === -1, 'Key back');
  ok(X.viewerIndex(L, 4, 0, true) === 3 && X.viewerIndex(L, 1, 0, true) === 1 && X.viewerIndex(L, 1, 2, true) === 2, 'Goals / Extended');
  ok(X.viewerIndex(L, 3, 0, true) === -1, 'Only Commentary has none');
  // the report's popup: Goals 4, Key 2, Extended 1 (005a95d0)
  ok(JSON.stringify(X.VIEW_LISTS.map(v => v.list)) === '[4,2,1]', 'view lists');
  ok(X.BAR_SPEED_START === 3, 'bar speed starts at Real Time');
  return bad;
}

test('rules: Options speeds and defaults, stored settings, 00596370, replay windows, 0059dce0 slow-down, 00597aa0', () => {
  assert.deepStrictEqual(checkRules(R), []);
});

test('negative controls: each broken rule makes checkRules fail', () => {
  const mutants = {
    'speed table': { OPTION_SPEEDS: R.OPTION_SPEEDS.map(v => (v.id === 'fast' ? Object.assign({}, v, { x: 2 }) : v)) },
    'default mode Full Match': { DEFAULTS: Object.assign({}, R.DEFAULTS, { mode: 0 }) },
    'default replays off': { DEFAULTS: Object.assign({}, R.DEFAULTS, { replays: false }) },
    'settings not stored': { saveSettings: () => {} },
    'stepSpeed wraps': { stepSpeed: (x, d) => R.OPTION_SPEEDS[(R.OPTION_SPEEDS.findIndex(v => v.x === x) + d + 5) % 5].x },
    'replay at level 6': { replayWanted: (inc, o) => !!inc && inc.level >= 6 && R.replayWanted(Object.assign({}, inc, { level: 7 }), o) },
    'replay ignores Replays': { replayWanted: (inc, o) => R.replayWanted(inc, Object.assign({}, o, { replays: true })) },
    'replay repeated': { replayWanted: (inc, o) => R.replayWanted(inc, Object.assign({}, o, { replayedTo: null })) },
    'replay before the end': { replayWanted: (inc, o) => R.replayWanted(inc, Object.assign({}, o, { tick: Infinity })) },
    'goal window from the slow tick': { goalWindow: inc => ({ from: inc.replay[1], to: inc.replay[2], slow: inc.replay[1] }) },
    'viewer uses the goal window': { viewerWindow: inc => R.viewerWindow(inc, true) },
    'no slow-down': { replaySpeedAt: (t, s, id) => id },
    'slow-down at +16': { replaySpeedAt: (t, s, id) => (t === s ? 2 : t === s + 16 ? 1 : id) },
    'viewer takes all kinds': { viewerIndex: (L, l, i, f) => { for (let k = i; k >= 0 && k < L.length; k += f ? 1 : -1) if (l !== 3) return k; return -1; } },
    'view lists order': { VIEW_LISTS: [{ name: 'Goals', list: 4 }, { name: 'Key', list: 1 }, { name: 'Extended', list: 2 }] },
  };
  for (const [name, m] of Object.entries(mutants)) {
    const X = Object.assign({}, R, m);
    assert.notDeepStrictEqual(checkRules(X), [], `mutant "${name}" was not caught`);
  }
});

// ---------------------------------------------------------- the driver ---
function makeDriver() {
  const ED = require('../ui/engine-driver.js'), EW = require('../io/engine-world.js'), J = require('../../tools/match-oracle/js_frames.js');
  const CM = require('../ui/commentary.js');
  const cfg = fs.readFileSync(EVENTS_CFG, 'utf16le');
  const db = { events: CM.parseEventsCfg(cfg) };
  const world = J.readWorldFile(WORLD);
  const d = ED.create(world, ED.decodeSync(world), { eventBytes: EW.parseEventBytes(cfg) });
  const teams = d.teams.map(t => ({ fg: t.fg, bg: t.bg, name: t.name, short: t.short }));
  d.pacing.setBar({
    silent(i) { const def = CM.byId(db, d.recording.events[i][0]); return !!def && CM.silent(def); },
    format(i) {
      const ev = d.eventAt(i), f = CM.format(ev, db, teams, { lang: 'CHINESE_SIMPLIFIED' });
      if (!f || !f.lines.length) return null;
      const def = CM.byId(db, ev.code);
      return { lines: f.lines.length, d: f.duration, flag3: !!(def && def.fields[3]) };
    },
  });
  return d;
}
// Play from `seconds` with the page's two loops (the driver's and the
// screen's replay.run) on a fake clock, until stop() or the time is out.
function playFrom(d, seconds, stop, maxMs) {
  d.seek(seconds);
  d.play();
  let now = 1000;
  const end = now + (maxMs || 600000);
  const trace = [];
  while (now < end && !stop()) {
    d.pacing.run(now);
    const before = d.replay.state;
    d.replay.run(now);
    const s = d.replay.state;
    if (s && (!before || before.tick !== s.tick)) trace.push({ now, tick: s.tick, speed: s.speedId, live: d.recording.frames[d.cursor()][0] });
    now += 8;
  }
  return { trace, now };
}

test('driver, 222-1051 Full Match: the first goal is replayed once at the end of its stretch, slowed at the slow tick, score before the goal; Replays = No: none',
  { skip, timeout: 600000 }, () => {
    const d = makeDriver();
    d.setMode(0);
    d.setReplays(true);
    const ev = [];
    d.on('replay', e => ev.push(Object.assign({ live: d.recording.frames[d.cursor()][0], frame: d.frame() }, e)));
    const { trace } = playFrom(d, 1600, () => ev.length >= 2 && d.recording.frames[d.cursor()][0] > 9300);
    d.pause();
    const goal = d.pacing.lists()[0].find(x => x.replay[0] > -1);
    assert.ok(goal, 'a goal highlight with a replay window');
    assert.strictEqual(ev.length, 2, JSON.stringify(ev.map(e => [e.on, e.kind, e.live])));
    const [on, off] = ev;
    assert.ok(on.on && on.kind === 'goal' && !off.on);
    // started at the stretch's end: the live tick at the highlight's last tick
    assert.strictEqual(on.live, goal.end);
    assert.deepStrictEqual([on.from, on.to], [goal.replay[0], goal.replay[2]]);
    assert.strictEqual(on.frame.tick, goal.replay[0]);
    assert.strictEqual(on.frame.event, 'replay');
    // the replayed frames show the score before the goal; the live one after
    assert.deepStrictEqual(on.frame.score, [0, 0]);
    assert.notDeepStrictEqual(d.state.score, [0, 0]);
    // incident steps are ticks (the extra-time score box of a replayed frame counts them)
    const gi = d.state.incidents.find(x => x.type === 'goal' || x.type === 'own_goal' || x.type === 'penalty');
    assert.ok(gi && gi.step > goal.replay[1] && gi.step < goal.replay[2], JSON.stringify(gi));
    // the live match held while it played
    assert.ok(trace.every(x => x.live === goal.end), 'live tick held');
    // every tick of the window, then the end at its last tick
    assert.deepStrictEqual(trace.map(x => x.tick), Array.from({ length: goal.replay[2] - goal.replay[0] }, (_, k) => goal.replay[0] + 1 + k));
    // speed 3 (125 ms) until the slow tick, 2 (250 ms) for 8 ticks, then 1 (500 ms)
    const slow = goal.replay[1];
    for (const x of trace) assert.strictEqual(x.speed, x.tick < slow ? 3 : x.tick < slow + 8 ? 2 : 1, `tick ${x.tick}`);
    const gap = t => { const i = trace.findIndex(x => x.tick === t); return trace[i].now - trace[i - 1].now; };
    assert.ok(Math.abs(gap(slow - 2) - 125) <= 8 && Math.abs(gap(slow + 4) - 250) <= 8 && Math.abs(gap(slow + 12) - 500) <= 8,
      [gap(slow - 2), gap(slow + 4), gap(slow + 12)].join());
    assert.strictEqual(off.kind, 'goal');
    assert.strictEqual(d.replay.speed, 3);          // 0059b3b0 sets it back
    // once only: the live match went on past the highlight
    assert.ok(d.recording.frames[d.cursor()][0] > 9300);

    // Replays = No (negative control of the switch): no replay events
    const d2 = makeDriver();
    d2.setMode(0);
    d2.setReplays(false);
    const ev2 = [];
    d2.on('replay', e => ev2.push(e));
    playFrom(d2, 1600, () => d2.recording.frames[d2.cursor()][0] > 9300);
    d2.pause();          // the driver's own loop (setTimeout under node) stops
    assert.strictEqual(ev2.length, 0);
  });

test('driver, 222-1051 at full time: the viewer plays the Key list\'s top play highlights in turn; Next / Previous; exit',
  { skip, timeout: 900000 }, () => {
    const d = makeDriver();
    d.setMode(0);
    d.engine.finish();
    d.seek(100 * 60);
    assert.ok(d.state.finished);
    const L = d.pacing.lists()[2];
    const want = L.map((x, i) => (x.kind === 3 && x.level >= 5 ? i : -1)).filter(i => i >= 0);
    assert.ok(want.length >= 3, 'Key highlights');
    const ev = [];
    d.on('replay', e => ev.push(e));
    assert.ok(d.replay.view(2));
    assert.deepStrictEqual(d.replay.viewer, { list: 2, index: want[0], next: want[1] });
    assert.strictEqual(d.replay.hasPrevious(), false);
    assert.strictEqual(d.frame().tick, L[want[0]].start);
    // the run: the next one starts by itself at the end of the first
    let now = 0;
    while (d.replay.viewer && d.replay.viewer.index === want[0] && now < 600000) { d.replay.run(now); now += 8; }
    assert.strictEqual(d.replay.viewer.index, want[1]);
    // the frames shown are the highlight's, at the bar's speed (no slow-down)
    assert.strictEqual(d.replay.speed, 3);
    d.replay.next();
    assert.strictEqual(d.replay.viewer.index, want[2]);
    d.replay.previous();
    assert.strictEqual(d.replay.viewer.index, want[1]);
    d.replay.setSpeed(5);
    assert.strictEqual(d.replay.speed, 5);
    d.replay.exit();
    assert.strictEqual(d.replay.active, null);
    assert.strictEqual(d.replay.viewer, null);
    assert.ok(ev[ev.length - 1].on === false && ev[ev.length - 1].exit === true);
    // Goals: the four goals of the match
    d.replay.view(4);
    assert.strictEqual(d.replay.viewer.list, 4);
    assert.strictEqual(d.pacing.lists()[4][d.replay.viewer.index].level, 7);
    d.replay.exit();
  });

// ------------------------------------------------------------ the page ---
const browserSkip = (!process.env.CM_BROWSER ? 'set CM_BROWSER=1 to run the page check' : false) || skip
  || (!fs.existsSync(path.join(ROOT, 'copy/ui-build/engine-core.js')) ? 'copy/ui-build/engine-core.js missing (run python3 -I src/build.py)' : false);

test('the page: Options menu, stored choice, 2D tab between highlights, in-match replay, post-match viewer',
  { skip: browserSkip, timeout: 900000 }, async t => {
    const { playwright, launch, serve } = require('./browser-kit.js');
    const pw = playwright();
    if (!pw) { t.skip('Playwright not found'); return; }
    const shots = path.join(ROOT, 'copy/ui-qa/w6');
    fs.mkdirSync(shots, { recursive: true });
    const server = await serve(ROOT);
    const browser = await launch(pw);
    t.after(async () => { await browser.close(); server.close(); });
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 768 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    const url = `http://127.0.0.1:${server.address().port}/src/index.html?engine=222-1051`;
    const ready = () => page.waitForFunction(() => window.cmMatch && window.cmMatch.driver && window.cmMatch.driver.engine, null, { timeout: 60000 });
    await page.goto(url);
    await ready();
    const out = {};
    // -- defaults (a fresh store): Extended, Medium, Replays Yes
    out.defaults = await page.evaluate(() => ({ mode: window.cmMatch.driver.state.mode, speed: window.cmMatch.driver.state.speed }));
    assert.deepStrictEqual(out.defaults, { mode: 1, speed: 1 });
    // -- the menu: Replays / Speed / Highlights submenus, Save greyed during play
    await page.click('[data-id="opts"] button');
    out.top = await page.evaluate(() => [...document.querySelectorAll('.cm-options .cm-menu-item')].map(b => [b.dataset.item, b.disabled]));
    assert.deepStrictEqual(out.top, [['replays', false], ['speed', false], ['mode', false], ['save', true]]);
    await page.click('[data-item="replays"]');
    out.replays = await page.evaluate(() => [...document.querySelectorAll('.cm-submenu .cm-menu-item')].map(b => [b.dataset.item, b.getAttribute('aria-checked')]));
    assert.deepStrictEqual(out.replays, [['replays:norp', 'false'], ['replays:glrp', 'true']]);
    await page.hover('[data-item="speed"]');
    out.speeds = await page.evaluate(() => [...document.querySelectorAll('.cm-submenu .cm-menu-item')].map(b => [b.dataset.item, b.getAttribute('aria-checked')]));
    assert.deepStrictEqual(out.speeds.map(x => x[1]), ['false', 'false', 'true', 'false', 'false']);
    await page.screenshot({ path: path.join(shots, 'w6-01-options-speed.png') });
    await page.click('[data-item="speed:vfst"]');
    await page.click('[data-id="opts"] button');
    await page.hover('[data-item="mode"]');
    out.modes = await page.evaluate(() => [...document.querySelectorAll('.cm-submenu .cm-menu-item')].map(b => [b.dataset.item, b.getAttribute('aria-checked')]));
    assert.deepStrictEqual(out.modes.map(x => x[1]), ['false', 'true', 'false', 'false']);
    await page.screenshot({ path: path.join(shots, 'w6-02-options-highlights.png') });
    await page.click('[data-item="mode:m2"]');
    // a second click on Options closes it
    await page.click('[data-id="opts"] button');
    await page.click('[data-id="opts"] button');
    out.closed = await page.evaluate(() => !document.querySelector('.cm-options'));
    assert.ok(out.closed);
    out.after = await page.evaluate(() => ({ mode: window.cmMatch.driver.state.mode, speed: window.cmMatch.driver.state.speed,
      stored: JSON.parse(localStorage.getItem('cm0304.match.options')) }));
    assert.deepStrictEqual(out.after, { mode: 2, speed: 8, stored: { mode: 2, speed: 8, replays: true } });
    // -- the choice holds for the next match (reload)
    await page.goto(url);
    await ready();
    out.reloaded = await page.evaluate(() => ({ mode: window.cmMatch.driver.state.mode, speed: window.cmMatch.driver.state.speed }));
    assert.deepStrictEqual(out.reloaded, { mode: 2, speed: 8 });
    // -- Key: between highlights the 2D tab is greyed and the last-chosen panel shows; the pitch comes back for a highlight
    out.key = await page.evaluate(async () => {
      const d = window.cmMatch.driver;
      d.pause(); d.setSpeed(1);
      await d.seek(1200);
      window.cmMatch.screen.selectPanel('mtst', true);
      d.play();
      const seen = [];
      const t0 = performance.now();
      while (performance.now() - t0 < 25000) {
        await new Promise(ok => setTimeout(ok, 100));
        const s = [d.pacing.view, document.querySelector('.cm-tab[aria-selected="true"]').dataset.panel,
          document.querySelector('.cm-tab[data-panel="hilg"]').getAttribute('aria-disabled') || 'on'].join(' ');
        if (seen[seen.length - 1] !== s) seen.push(s);
      }
      d.pause();
      return seen;
    });
    assert.ok(out.key.includes('1 hilg on'), JSON.stringify(out.key));
    assert.ok(out.key.some(s => /^[23] mtst true$/.test(s)), JSON.stringify(out.key));
    const k1 = out.key.indexOf('1 hilg on');
    assert.ok(out.key.slice(k1 + 1).some(s => /^[23] mtst true$/.test(s)), 'back to the chosen panel after a highlight: ' + JSON.stringify(out.key));
    await page.screenshot({ path: path.join(shots, 'w6-03-key-between-highlights.png') });
    // a click on the greyed tab does nothing
    out.greyClick = await page.evaluate(() => {
      const tab = document.querySelector('.cm-tab[data-panel="hilg"]');
      if (!tab.getAttribute('aria-disabled')) return 'not grey';
      tab.click();
      return document.querySelector('.cm-tab[aria-selected="true"]').dataset.panel;
    });
    assert.notStrictEqual(out.greyClick, 'hilg');
    // -- Full Match, Replays Yes: the first goal replayed (R frames, Exit Replay, score before the goal)
    out.replay = await page.evaluate(async () => {
      const d = window.cmMatch.driver, q = s => document.querySelector(s);
      d.pause(); d.setMode(0); d.setSpeed(1);
      window.__rp = [];
      d.on('replay', e => window.__rp.push({ on: e.on, kind: e.kind }));
      await d.seek(1610);
      d.play();
      const t0 = performance.now();
      while (!window.__rp.length && performance.now() - t0 < 90000) await new Promise(ok => setTimeout(ok, 50));
      await new Promise(ok => setTimeout(ok, 1500));
      const r = { started: window.__rp.slice(), frameEvent: d.frame().event, live: d.state.score.slice(),
        shown: [q('[data-id="hgls"]').textContent, q('[data-id="agls"]').textContent], exitText: q('[data-id="repl"] .lbl').textContent,
        exitShown: !q('[data-id="repl"]').hidden, optsHidden: q('[data-id="opts"]').hidden, barHidden: !q('.cm-hlbar') || q('.cm-hlbar').hidden,
        panel: q('.cm-tab[aria-selected="true"]').dataset.panel };
      return r;
    });
    await page.screenshot({ path: path.join(shots, 'w6-04-goal-replay.png') });
    assert.deepStrictEqual(out.replay.started, [{ on: true, kind: 'goal' }]);
    assert.strictEqual(out.replay.frameEvent, 'replay');
    assert.deepStrictEqual(out.replay.shown, ['0', '0']);
    assert.notDeepStrictEqual(out.replay.live, [0, 0]);
    assert.ok(out.replay.exitShown && out.replay.optsHidden && out.replay.barHidden && out.replay.panel === 'hilg', JSON.stringify(out.replay));
    // Exit Replay: back to the live match and its score
    await page.click('[data-id="repl"] button');
    out.exited = await page.evaluate(() => ({ active: window.cmMatch.driver.replay.active, shown: document.querySelector('[data-id="hgls"]').textContent + '-' + document.querySelector('[data-id="agls"]').textContent,
      live: window.cmMatch.driver.state.score.join('-'), opts: !document.querySelector('[data-id="opts"]').hidden }));
    assert.deepStrictEqual(out.exited, { active: null, shown: out.exited.live, live: out.exited.live, opts: true });
    // -- full time: Report > View Highlights > Key; the viewer bar; Next / Previous; speed list; Exit Highlights
    await page.evaluate(async () => { const d = window.cmMatch.driver; d.pause(); await d.engine.finish(); await d.seek(100 * 60); });
    await page.waitForFunction(() => window.cmMatch.driver.state.finished, null, { timeout: 60000 });
    await page.click('[data-id="opts"] button');
    out.saveAtFt = await page.evaluate(() => document.querySelector('[data-item="save"]').disabled);
    assert.strictEqual(out.saveAtFt, false);
    await page.click('[data-id="opts"] button');
    await page.click('.cm-tab[data-panel="mtrp"]');
    await page.click('[data-id="vwah"]');
    out.viewMenu = await page.evaluate(() => [...document.querySelectorAll('.cm-view-menu .cm-menu-item')].map(b => b.dataset.item));
    assert.deepStrictEqual(out.viewMenu, ['view:4', 'view:2', 'view:1']);
    await page.screenshot({ path: path.join(shots, 'w6-05-view-highlights-menu.png') });
    await page.click('[data-item="view:2"]');
    await page.waitForTimeout(1500);
    out.viewer = await page.evaluate(() => {
      const d = window.cmMatch.driver, q = s => document.querySelector(s);
      return { v: d.replay.viewer, bar: !q('.cm-hlbar').hidden, prev: q('[data-id="preh"]').disabled, next: q('[data-id="nexh"]').disabled,
        exit: q('[data-id="repl"] .lbl').textContent, minute: q('[data-id="mttm"]').textContent, event: d.frame().event,
        optsHidden: q('[data-id="opts"]').hidden };
    });
    await page.screenshot({ path: path.join(shots, 'w6-06-viewer.png') });
    assert.ok(out.viewer.bar && out.viewer.prev && !out.viewer.next && out.viewer.event === 'replay' && out.viewer.optsHidden, JSON.stringify(out.viewer));
    assert.strictEqual(out.viewer.v.list, 2);
    await page.click('[data-id="nexh"]');
    out.next = await page.evaluate(() => ({ i: window.cmMatch.driver.replay.viewer.index, prev: document.querySelector('[data-id="preh"]').disabled }));
    assert.ok(out.next.i > out.viewer.v.index && !out.next.prev, JSON.stringify(out.next));
    await page.click('[data-id="rpsd"]');
    out.speedList = await page.evaluate(() => [...document.querySelectorAll('.cm-speed-menu .cm-menu-item')].map(b => b.getAttribute('aria-checked')));
    assert.deepStrictEqual(out.speedList, ['false', 'false', 'true', 'false', 'false']);
    await page.screenshot({ path: path.join(shots, 'w6-07-viewer-speed-list.png') });
    await page.click('[data-item="barspeed:4"]');
    await page.click('[data-id="spup"]');
    out.barSpeed = await page.evaluate(() => window.cmMatch.driver.replay.speed);
    assert.strictEqual(out.barSpeed, 5);
    await page.click('[data-id="repl"] button');
    out.exitViewer = await page.evaluate(() => ({ panel: document.querySelector('.cm-tab[aria-selected="true"]').dataset.panel,
      viewer: window.cmMatch.driver.replay.viewer, opts: !document.querySelector('[data-id="opts"]').hidden }));
    assert.deepStrictEqual(out.exitViewer, { panel: 'bmin', viewer: null, opts: true });
    await page.screenshot({ path: path.join(shots, 'w6-08-after-exit.png') });
    fs.writeFileSync(path.join(shots, 'w6-report.json'), JSON.stringify(out, null, 1));
    assert.deepStrictEqual(errors, []);
  });
