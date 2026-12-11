// P3-UI6: the controller's commentary bar and stretches (src/ui/pacing.js
// createBar, extendStretch, stretchMax; their use in src/ui/frame-driver.js),
// the highlights' settled tick (src/io/highlights.js settled, the gate in
// src/ui/engine-driver.js), the people's lift drawn between pitch ticks.
//
// Node: each bar rule on a synthetic record list; the stretch rules; a
// synthetic Only Commentary highlight whose key record's last line turns
// the rest of the stretch to fast-forward; the lift between two updates;
// on 222-1051 (copy/ needed) the settled tick never lets a decision change
// later, and in all four watch modes the views, stretches and quiet ticks
// the paced driver takes (gated by the settled tick, the match not played
// first) equal those computed from the finished lists.
// Browser (CM_BROWSER=1): the dev page with the engine in its worker; the
// same check on stretches played live in each mode, the main thread's long
// tasks, a seek and a rewind; screenshots copy/ui-qa/ui6-*.png, numbers
// copy/ui-qa/ui6-report.json.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../ui/pacing.js');
const FD = require('../ui/frame-driver.js');

const ROOT = path.resolve(__dirname, '../..');
const EVENTS_CFG = path.join(ROOT, 'copy/CM0304-MC/data/match events/events.cfg');
const worldFile = id => path.join(ROOT, `copy/engine-worlds/${id}.js`);
const { PITCH, FAST, COMMENTARY } = P.VIEW;

// A record row: [id, variant, tick, time, slot1, side1, slot2, side2, value, byte, p1, p2]
const rec = (code, tick, slot = 1) => [code - 8000, 0, tick, tick, slot, 0, -1, 1, 0, 0, -1, -1];
// A bar context over records R (format: one line of d ms each, unless lines[i]).
function ctx(R, o) {
  return Object.assign({ view: PITCH, tick: 100, mode: 0, records: R, inc: null, outOfPlay: false, goalJump: false, restartPending: false,
    restartLine: false, speed: 1, silent: () => false, format: i => ({ lines: (o && o.lines && o.lines[i]) || 1, d: (o && o.d) || 900, flag3: false }),
    level6: () => false }, o);
}

test('rules: 008ea990 prompt codes, the deadline timer (00998fe0 / 00999010), 008ea2a0', () => {
  const want = [[0x1f49, 0x1f4a], [0x1fc6, 0x1fcb], [0x1fe2, 0x1ff4], [0x1ffd, 0x2001], [0x20fb, 0x2107], [0x210f, 0x2112], [0x2116, 0x2118],
    [0x211d, 0x211e], [0x2149], [0x214b], [0x214d], [0x2182], [0x2188], [0x2195, 0x2196], [0x21d0, 0x21d1], [0x220a]];
  const set = new Set();
  for (const [a, b] of want) for (let c = a; c <= (b || a); c++) set.add(c);
  for (let c = 0x1f00; c < 0x2300; c++) assert.strictEqual(P.promptEvent(c), set.has(c), c.toString(16));
  const t = P.timer();
  assert.strictEqual(t.due(0), true);                 // never set: always due
  t.set(1000, 900);
  assert.strictEqual(t.due(1900), false);             // due only past the deadline
  assert.strictEqual(t.due(1901), true);
  assert.strictEqual(t.due(1950), false);             // then one period on
  assert.strictEqual(t.due(2801), true);
  t.set(0, 0); assert.strictEqual(t.period, 1);
  assert.ok(P.sameRecord(rec(0x2000, 5), rec(0x2000, 9)));   // the tick is not compared
  assert.ok(!P.sameRecord(rec(0x2000, 5), rec(0x2000, 5, 2)));
});

test('bar, 2D view: jumps to the newest record once on its last line; a prompt record is taken at once; after a goal back to the kick-off record', () => {
  const R = [rec(8100, 10), rec(8101, 20), rec(8102, 30), rec(8103, 40), rec(8104, 50)];
  const b = P.createBar();
  // the first take: index to newest - 1, so the newest is shown
  let a = b.update(0, ctx(R, { tick: 60 }));
  assert.strictEqual(a.line.index, 4);
  assert.strictEqual(a.line.lineMs, 700);              // play goes on: 700
  assert.strictEqual(a.line.clearMs, 3000);            // last line: max(d, 3000)
  // more records: nothing until the line timer is due, then the newest
  R.push(rec(8105, 60), rec(8106, 61), rec(8107, 62));
  assert.strictEqual(b.update(500, ctx(R, { tick: 70 })).line, null);
  a = b.update(701, ctx(R, { tick: 70 }));
  assert.strictEqual(a.line.index, 7);
  // a prompt code made in the tick just played is taken at once
  R.push(rec(0x1fc6, 70), rec(8108, 70));
  a = b.update(750, ctx(R, { tick: 71 }));
  assert.strictEqual(a.line.index, 8);
  assert.ok(a.line.forced);
  // MATCH +0x6cc: back to the last kick-off record (0x2000), forced
  R.push(rec(0x1fce, 80), rec(0x2000, 80), rec(8109, 80), rec(8110, 80));
  a = b.update(760, ctx(R, { tick: 81, goalJump: true }));
  assert.strictEqual(a.line.index, 11);
  assert.strictEqual(a.line.lineMs, 900);              // kick-off codes hold for d
  // line timer d: a restart set up with no kick under way, or level 6+ when none is pending
  const lt = o => { const x = P.createBar(); return x.update(0, ctx([rec(8100, 1)], Object.assign({ tick: 5 }, o))).line.lineMs; };
  assert.strictEqual(lt({ restartLine: true }), 900);
  assert.strictEqual(lt({ level6: () => true }), 900);
  assert.strictEqual(lt({ level6: () => true, restartPending: true }), 700);
  // out of play outside Full Match: to the highlight's first record - 1
  const c = P.createBar();
  const inc = { startIdx: 2, endIdx: 4, keyTick: 40, first: R[2], key: R[4] };
  assert.strictEqual(c.update(0, ctx(R, { tick: 100, mode: 1, outOfPlay: true, inc })).line.index, 2);
  // fast-forward: no take, the bar is emptied once the line timer is not due
  const f = P.createBar();
  f.update(0, ctx(R, { tick: 100 }));
  const ff = f.update(100, ctx(R, { tick: 100, view: FAST }));
  assert.ok(ff.clear && !ff.line && ff.busy);
});

test('bar, commentary view: in order from the highlight\'s first record; holds d / speed, the key record\'s last line d and its clear max(d, 2000) / speed; then fast-forward', () => {
  const R = [rec(8100, 10), rec(8101, 20), rec(8102, 30), rec(8103, 40), rec(8104, 50, 7)];
  const inc = { startIdx: 2, endIdx: 4, keyTick: 50, first: R[2], key: R[4] };
  const b = P.createBar();
  const c = o => ctx(R, Object.assign({ view: COMMENTARY, tick: 60, inc, speed: 2, d: 900, lines: { 4: 2 } }, o));
  let a = b.update(0, c());
  assert.deepStrictEqual([a.line.index, a.step, a.line.clearMs], [2, 450, 3000]);   // d / speed; last line max(d / s, 3000)
  assert.ok(b.held(c()));                                // records left: no step
  a = b.update(451, c());
  assert.strictEqual(a.line.index, 3);
  a = b.update(902, c());
  assert.deepStrictEqual([a.line.index, a.line.line, a.step, a.line.clearMs, a.fast], [4, 0, 450, 450, false]);   // the key's first line: scaled
  assert.ok(b.held(c()));                                // a line left: no step
  a = b.update(1353, c());
  assert.deepStrictEqual([a.line.index, a.line.line, a.step, a.line.clearMs, a.line.key, a.fast], [4, 1, 900, 1000, true, true]);
  assert.ok(!b.held(c()));
  // speed 3 and up: min(d, 1000 / speed)
  const s = P.createBar();
  assert.strictEqual(s.update(0, c({ speed: 4, inc: null })).step, 250);
  // byte +3 (+0x2cdc): unscaled
  const u = P.createBar();
  assert.strictEqual(u.update(0, ctx(R, { view: COMMENTARY, tick: 60, speed: 2, format: () => ({ lines: 1, d: 900, flag3: true }) })).step, 900);
  // more than 5 records past the key once its tick has passed: key done, clear 2000 / speed
  const R2 = R.concat([rec(8105, 51), rec(8106, 52), rec(8107, 53), rec(8108, 54), rec(8109, 55), rec(8110, 56)]);
  const p = P.createBar();
  const pc = ctx(R2, { view: COMMENTARY, tick: 60, speed: 2, inc: Object.assign({}, inc, { startIdx: 9 }) });
  a = p.update(0, pc);
  assert.deepStrictEqual([a.line.index, a.line.clearMs, a.fast], [9, 3000, false]);
  a = p.update(500, pc);
  assert.deepStrictEqual([a.line.index, a.line.clearMs, a.fast, p.state.keyDone], [10, 1000, true, true]);
});

test('bar: the quiet-tick half (0059ceb0) and the reset after a jump', () => {
  const R = [rec(8100, 10), rec(8101, 20), rec(8102, 30)];
  const b = P.createBar();
  assert.strictEqual(b.settled(ctx(R, { tick: 40 })), false);      // nothing taken yet
  b.update(0, ctx(R, { tick: 40 }));
  assert.strictEqual(b.settled(ctx(R, { tick: 40 })), true);       // at the newest, last line
  R.push(rec(8103, 40));
  assert.strictEqual(b.settled(ctx(R, { tick: 47 })), true);       // behind, its record more than 16 ticks old
  assert.strictEqual(b.settled(ctx(R, { tick: 46 })), false);
  b.jump(ctx(R, { tick: 50 }));
  assert.deepStrictEqual([b.state.idx, b.state.line, b.state.lines, b.state.shown], [3, 0, 1, false]);
});

test('stretches: the most (005acfb0) and drawing out (00596160)', () => {
  const list = [{ start: 100, end: 200 }, { start: 300, end: 400 }, { start: 900, end: 950 }];
  assert.strictEqual(P.stretchMax(0, list, list[0], 200), 200);           // Full Match: no more
  assert.strictEqual(P.stretchMax(1, list, list[0], 200), 300);           // the next start
  assert.strictEqual(P.stretchMax(1, list, list[1], 400), 640);           // until + 240
  assert.strictEqual(P.stretchMax(2, list, null, 180), 180);
  const inc = { start: 100, end: 200, startIdx: 5, keyTick: 190 };
  const c = o => Object.assign({ view: COMMENTARY, mode: 3, tick: 200, inc, shown: true, line: 0, lines: 1, keyDone: false, first: true,
    outOfPlay: false, state: 0, stopped: false }, o);
  assert.strictEqual(P.extendStretch(c({ lines: 2 })), 8);                 // lines left
  assert.strictEqual(P.extendStretch(c()), 16);                            // key not done, within 16 of the end
  assert.strictEqual(P.extendStretch(c({ keyDone: true })), 0);            // key done near the end: fast-forward
  assert.strictEqual(P.extendStretch(c({ keyDone: true, tick: 209 })), 8); // past end + 8 and play goes on
  assert.strictEqual(P.extendStretch(c({ keyDone: true, tick: 209, stopped: true })), 0);
  assert.strictEqual(P.extendStretch(c({ view: PITCH, mode: 1, tick: 220, outOfPlay: true })), 8);   // 2D, ball out after the end
  assert.strictEqual(P.extendStretch(c({ view: PITCH, mode: 1, tick: 217, first: false, keyTick: 210 })), 8);
  assert.strictEqual(P.extendStretch(c({ inc: Object.assign({}, inc, { startIdx: -1 }) })), 0);
});

// A synthetic recording: n ticks, records at ticks (code, tick), highlight rows.
function synthetic(n, records, rows, persons) {
  const frames = [];
  for (let t = 0; t < n; t++) {
    const f = [t, t, 0x40 | 0x200, 0, 0, 0, -1, 0, 0, 0];
    if (persons) for (let k = 0; k < 25; k++) f.push(k * 10 + t, 100, 0, persons(t, k));
    frames.push(f);
  }
  const team = () => ({ name: 'T', short: 'T', squad: [], kit: { text: 0, fill: 0 }, gk: {} });
  return {
    frameFields: ['tick', 'clock', 'state', 'scoreHome', 'scoreAway', 'upSide', 'holder', 'ballX', 'ballY', 'ballZ'],
    personFields: ['x', 'y', 'heading', 'lift'], teams: [team(), team()], frames,
    events: records.map(([code, tick]) => rec(code, tick)), highlights: rows || [],
  };
}

test('fast-forward after the key record\'s last line (Only Commentary, synthetic): held for d unscaled, then fast-forward to the stretch\'s most', () => {
  // list 3: a commentary highlight [100, 160) from record 2 to its key, record 4 (tick 130); the next at 600
  const R = [[8100, 50], [8101, 90], [8102, 105], [8103, 120], [8104, 130], [8105, 140], [8106, 610]];
  const row = (start, si, ei, end) => [3, start, si, ei, R[si][0] - 8000, R[si][1], R[ei][0] - 8000, R[ei][1], end, 6, 1, 1, -1, -1, -1];
  const d = FD.create(synthetic(2000, R, [row(100, 2, 4, 160), row(600, 6, 6, 612)]), {});
  d.pacing.setBar({ silent: () => false, format: () => ({ lines: 1, d: 900, flag3: false }) });
  const log = [];
  d.pacing.setLog(log);
  const lines = [];
  let now = 1000;
  d.on('bar', b => { if (b.type === 'line') lines.push({ now, tick: b.tick, index: b.index, key: b.key, fast: b.fast, lineMs: b.lineMs }); });
  d.setSpeed(2); d.setMode(3); d.play();
  const views = [];
  for (; now < 20000 && d.cursor() < 700; now += 16) { d.pacing.run(now); views.push([now, d.frame().tick, d.pacing.view]); }
  d.pause();
  // the key record's line: unscaled at speed 2, and fast-forward after it
  const key = lines.find(l => l.key);
  assert.ok(key, JSON.stringify(lines));
  assert.deepStrictEqual([key.index, key.lineMs, key.fast], [4, 900, true]);
  assert.deepStrictEqual(lines.filter(l => l.tick < 200).map(l => l.index), [2, 3, 4]);   // from the first record, in order
  // the match waits on the key line for 900 ms, then runs fast-forward to the most: min(140 + 240, 600) = 380
  const heldMs = views.find(v => v[1] > key.tick)[0] - key.now;
  assert.ok(Math.abs(heldMs - 900) <= 32, `held ${heldMs}`);
  const after = views.filter(v => v[1] > key.tick && v[1] < 380).map(v => v[2]);
  assert.ok(after.length && after.every(v => v === FAST), JSON.stringify([...new Set(after)]));
  const asks = log.filter(e => e[0] === 'a').map(e => [e[1], e[3], e[4], e[5]]);
  assert.deepStrictEqual(asks.slice(0, 3), [[0, FAST, 100, 100], [100, COMMENTARY, 140, 380], [380, FAST, 600, 600]]);
});

test('the lift (z) is drawn between two pitch updates as x and y are (0059d9f0)', () => {
  // the referee (person 22) jumps at tick 3: lift byte 1 (1.0) after 0xff (0.5)
  const d = FD.create(synthetic(20, [], null, (t, k) => (k === 22 && t >= 3 ? 1 : 0xff)), {});
  d.setMode(0); d.play();
  let now = 1000;
  while (d.frame().tick < 3) { d.pacing.run(now); now += 1; }
  const due = d.pacing.stats.due;
  const f = d.smoothFrame(due - 62.5);
  assert.strictEqual(d.frame().officials[0].lift, 1);
  assert.ok(Math.abs(f.officials[0].lift - 0.75) < 1e-9, String(f.officials[0].lift));
  assert.ok(Math.abs(f.officials[0].x - (220 + 2.5)) < 1e-9);
  d.pause();
});

// -- 222-1051 --------------------------------------------------------------------------
const have = fs.existsSync(worldFile('222-1051')) && fs.existsSync(EVENTS_CFG);
const skip = have ? false : 'copy/engine-worlds/222-1051.js or events.cfg missing';

test('settled tick (222-1051): no decision up to it changes later', { skip, timeout: 300000 }, () => {
  const ED = require('../ui/engine-driver.js'), EW = require('../io/engine-world.js'), J = require('../../tools/match-oracle/js_frames.js');
  const world = J.readWorldFile(worldFile('222-1051'));
  const bytes = ED.decodeSync(world);
  const live = EW.liveMatch(world, s => bytes.get(s), { eventBytes: EW.parseEventBytes(fs.readFileSync(EVENTS_CFG, 'utf16le')) });
  const snaps = [];
  let rows = null, prev = -1, behind = [];
  for (;;) {
    const more = live.playOne();
    const F = live.doc.frames, W = F[F.length - 1][0], S = live.settled();
    if (live.doc.highlights !== rows) { rows = live.doc.highlights; snaps.push({ rows, S: -1 }); }
    assert.ok(S >= prev, `settled went back at ${W}`);
    prev = S;
    if (S !== Infinity) { snaps[snaps.length - 1].S = Math.max(snaps[snaps.length - 1].S, S); behind.push(W - S); }
    if (!more) break;
  }
  const fin = P.listsOf(live.doc.highlights);
  const dec = (lists, M, t) => {
    const inc = P.current(lists[M], t), v = P.sessionView(M, inc, t), i = v.inc;
    if (!i || t < i.start) return String(v.view);
    return [v.view, v.until, i.start, i.end, i.startIdx, i.endIdx, i.keyId, i.keyTick, i.kind, i.level].join();
  };
  let checked = 0;
  for (const sn of snaps) {
    const ls = P.listsOf(sn.rows);
    for (let M = 0; M < 4; M++) for (let t = Math.max(0, sn.S - 4000); t <= sn.S; t++, checked++) assert.strictEqual(dec(ls, M, t), dec(fin, M, t), `mode ${M} tick ${t}`);
  }
  behind.sort((a, b) => a - b);
  const report = { checked, medianBehind: behind[behind.length >> 1], p99Behind: behind[Math.floor(behind.length * 0.99)], maxBehind: behind[behind.length - 1] };
  fs.mkdirSync(path.join(ROOT, 'copy/ui-qa'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'copy/ui-qa/ui6-settled.json'), JSON.stringify(report, null, 1));
  assert.ok(checked > 1e5, JSON.stringify(report));
});

// The decisions a paced driver logged (frame-driver setLog) against the
// finished lists: stretches asked inside a highlight (view, until, most,
// highlight), the end of one outside (until), the most when drawn out, and
// every quiet-tick decision (its highlight's ticks and the rule). Runs in
// node and in the page (source passed in).
function checkDecisions(P, log, rows, mode) {
  const L = P.listsOf(rows)[mode];
  const find = (si, ei) => L.find(x => x.startIdx === si && x.endIdx === ei) || null;
  const bad = [], counts = {};
  for (const e of log) {
    counts[e[0]] = (counts[e[0]] || 0) + 1;
    if (e[0] === 'a') {
      const [, t, m, view, until, max, si, ei] = e;
      const inc = P.current(L, t), v = P.sessionView(m, inc, t), inside = !!inc && t >= inc.start;
      if (v.view !== view) bad.push(e);
      else if (inside && (v.until !== until || P.stretchMax(m, L, inc, v.until) !== max || inc.startIdx !== si || inc.endIdx !== ei)) bad.push(e);
    } else if (e[0] === 'o') {
      const [, t, m, until] = e;
      const inc = P.current(L, t);
      if (Math.min(inc ? inc.start : Infinity, t + (m ? 480 : 240)) !== until) bad.push(e);
    } else if (e[0] === 'x') {
      const [, , , , max, m, until0, si, ei] = e;
      const inc = find(si, ei);
      if (!inc || P.stretchMax(m, L, inc, until0) !== max) bad.push(e);
    } else if (e[0] === 'q') {
      const [, t, m, q, bs, r, until, si, ei, start, end] = e;
      // the highlight's ticks are read outside Full Match only
      if (m && si >= 0) { const inc = find(si, ei); if (!inc || inc.start !== start || inc.end !== end) { bad.push(e); continue; } }
      const r2 = P.quietOk({ quiet: !!q, t, until, inc: si >= 0 ? { start, end } : null, mode: m, barSettled: !!bs }) ? 1 : 0;
      if (r2 !== r) bad.push(e);
    }
  }
  return { counts, bad: bad.length, firstBad: bad.slice(0, 3) };
}

test('222-1051 in all four watch modes: the stretches, views and quiet ticks the paced driver takes, gated by the settled tick, equal those from the finished lists',
  { skip, timeout: 1200000 }, () => {
    const ED = require('../ui/engine-driver.js'), EW = require('../io/engine-world.js'), J = require('../../tools/match-oracle/js_frames.js');
    const CM = require('../ui/commentary.js');
    const cfg = fs.readFileSync(EVENTS_CFG, 'utf16le');
    const db = { events: CM.parseEventsCfg(cfg) };
    const world = J.readWorldFile(worldFile('222-1051'));
    const bytes = ED.decodeSync(world);
    const out = {};
    for (const mode of [0, 1, 2, 3]) {
      const d = ED.create(world, bytes, { eventBytes: EW.parseEventBytes(cfg) });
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
      const log = [];
      d.pacing.setLog(log);
      let keys = 0, fastAfterKey = 0;
      d.on('bar', b => { if (b.type === 'line' && b.key) { keys++; if (b.fast) fastAfterKey++; } });
      d.setMode(mode); d.play();
      let now = 1000, ahead = 0;
      while (!d.state.finished && now < 4e6) {
        d.pacing.run(now); now += 16;
        const F = d.recording.frames, a = F[F.length - 1][0] - F[d.cursor()][0];
        if (a > ahead) ahead = a;
      }
      d.pause();
      assert.ok(d.state.finished, `mode ${mode}`);
      d.engine.finish();
      const r = checkDecisions(P, log, d.recording.highlights, mode);
      out[mode] = Object.assign({ seconds: (now - 1000) / 1000, keys, fastAfterKey, engineAheadMaxTicks: ahead }, r);
      assert.strictEqual(r.bad, 0, JSON.stringify(r));
      assert.ok(r.counts.q > 0 || mode === 3, JSON.stringify(r.counts));
    }
    // Only Commentary reaches key records and runs on after them
    assert.ok(out[3].fastAfterKey > 0, JSON.stringify(out[3]));
    fs.writeFileSync(path.join(ROOT, 'copy/ui-qa/ui6-modes.json'), JSON.stringify(out, null, 1));
  });

// -- the page (CM_BROWSER=1) ------------------------------------------------------------
const browserSkip = (!process.env.CM_BROWSER ? 'set CM_BROWSER=1 to run the page check' : false)
  || (!have ? skip : false)
  || (!fs.existsSync(path.join(ROOT, 'copy/ui-build/engine-core.js')) ? 'copy/ui-build/engine-core.js missing (run python3 -I src/build.py)' : false);

test('the page: decisions equal the finished lists in all four modes; the bar\'s fast-forward after a key; no long tasks; seek and rewind',
  { skip: browserSkip, timeout: 900000 }, async t => {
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
    await page.addInitScript(() => {
      window.__longs = [];
      try { new PerformanceObserver(l => l.getEntries().forEach(e => window.__longs.push(Math.round(e.duration)))).observe({ type: 'longtask', buffered: true }); } catch (e) { /* none */ }
    });
    const t0 = Date.now();
    await page.goto(`http://127.0.0.1:${server.address().port}/src/index.html?engine=222-1051`);
    await page.waitForFunction(() => window.cmMatch && window.cmMatch.driver && window.cmMatch.driver.engine, null, { timeout: 60000 });
    const report = {};
    // the first ticks: how long until the screen may step (the lists settled past the first highlight)
    report.start = await page.evaluate(async () => {
      const d = window.cmMatch.driver, t0 = performance.now();
      while (d.frame().tick < 10 && performance.now() - t0 < 20000) await new Promise(ok => setTimeout(ok, 20));
      return { msToTick10: performance.now() - t0, tick: d.frame().tick, barActive: d.pacing.barActive() };
    });
    report.loadMs = Date.now() - t0;
    await page.screenshot({ path: path.join(shots, 'ui6-01-full-match-live.png') });
    await page.evaluate(() => { window.cmMatch.driver.pause(); window.__longs.length = 0; });
    const P1 = checkDecisions.toString();
    // each mode: from a highlight's lead-in play 12 s live (the worker still playing ahead), log the decisions
    report.modes = {};
    const plan = { 0: 3, 1: 9, 2: 14, 3: 20 };
    for (const mode of [0, 1, 2, 3]) {
      report.modes[mode] = await page.evaluate(async ([mode, minute]) => {
        const d = window.cmMatch.driver;
        d.pause(); d.setMode(mode);
        await d.seek(minute * 60);
        const log = [];
        d.pacing.setLog(log);
        const lines = [];
        const on = b => { if (b.type === 'line') lines.push({ tick: b.tick, key: b.key, fast: b.fast, view: b.view }); };
        d.on('bar', on);
        const s0 = d.frame().tick, w0 = performance.now();
        d.play();
        await new Promise(ok => setTimeout(ok, 12000));
        d.pause();
        d.pacing.setLog(null);
        const st = d.engine.stats();
        return { mode, from: s0, to: d.frame().tick, seconds: (performance.now() - w0) / 1000, lines: lines.length,
          keys: lines.filter(l => l.key).length, fastAfterKey: lines.filter(l => l.fast).length, log, maxApplyMs: st.page.maxApplyMs };
      }, [mode, plan[mode]]);
      if (mode === 3) await page.screenshot({ path: path.join(shots, 'ui6-03-only-commentary.png') });
      if (mode === 2) await page.screenshot({ path: path.join(shots, 'ui6-02-key-highlights.png') });
    }
    report.longTasksWhilePlaying = await page.evaluate(() => window.__longs.slice());
    // the whole match, then the decisions against the finished lists
    report.check = await page.evaluate(async ([src, logs]) => {
      const d = window.cmMatch.driver;
      await d.engine.finish();
      const check = new Function('return ' + src)();
      const out = {};
      for (const m of Object.keys(logs)) out[m] = check(window.CMPacing, logs[m], d.recording.highlights, Number(m));
      return out;
    }, [P1, Object.fromEntries(Object.entries(report.modes).map(([m, r]) => [m, r.log]))]);
    for (const m of Object.keys(report.modes)) delete report.modes[m].log;
    // seek forward and back, the bar starting again at the newest record
    report.seek = await page.evaluate(async () => {
      const d = window.cmMatch.driver;
      window.__longs.length = 0;
      d.setMode(0);
      const a = performance.now(); await d.seek(80 * 60); const fwd = performance.now() - a;
      const b = performance.now(); await d.seek(20 * 60); const back = performance.now() - b;
      d.play(); await new Promise(ok => setTimeout(ok, 3000)); d.pause();
      return { forwardMs: fwd, backMs: back, minute: Math.floor(d.state.time / 60), bar: d.pacing.bar(), longTasks: window.__longs.slice() };
    });
    await page.screenshot({ path: path.join(shots, 'ui6-04-after-rewind.png') });
    // a commentary highlight played live through its key record (the worker has the whole match now)
    report.fastAfterKey = await page.evaluate(async () => {
      const d = window.cmMatch.driver;
      d.setMode(3);
      const L = d.pacing.lists()[3];
      const good = L.filter(i => i.endIdx >= 0 && i.end > i.keyTick);
      const inc = good[good.length >> 1];
      const R = d.recording;
      await d.seek(R.frames[R.frames.findIndex(f => f[0] >= inc.start - 60)][1] * 60 / 320);
      const seen = [];
      const on = b => { if (b.type === 'line') seen.push({ tick: b.tick, index: b.index, key: b.key, fast: b.fast, lineMs: b.lineMs }); };
      d.on('bar', on);
      const views = [];
      const probe = setInterval(() => views.push([d.frame().tick, d.pacing.view]), 8);
      d.play();
      const t0 = performance.now();
      while (performance.now() - t0 < 30000 && !seen.some(l => l.fast)) await new Promise(ok => setTimeout(ok, 20));
      await new Promise(ok => setTimeout(ok, 1500));
      d.pause(); clearInterval(probe);
      const k = seen.find(l => l.fast);
      return { inc, key: k || null, viewsAfterKey: k ? [...new Set(views.filter(v => v[0] > k.tick + 1).map(v => v[1]))] : [] };
    });
    await page.screenshot({ path: path.join(shots, 'ui6-05-fast-after-key.png') });
    report.errors = errors;
    fs.writeFileSync(path.join(shots, 'ui6-report.json'), JSON.stringify(report, null, 1));

    assert.deepStrictEqual(errors, []);
    assert.ok(report.start.barActive && report.start.tick >= 10, JSON.stringify(report.start));
    for (const m of Object.keys(report.check)) assert.strictEqual(report.check[m].bad, 0, `mode ${m}: ${JSON.stringify(report.check[m])}`);
    assert.ok(Object.values(report.modes).every(r => r.to > r.from), JSON.stringify(report.modes));
    assert.deepStrictEqual(report.longTasksWhilePlaying.filter(x => x >= 100), []);
    assert.ok(report.seek.minute >= 20 && report.seek.minute < 25, JSON.stringify(report.seek));
    assert.ok(report.fastAfterKey.key && report.fastAfterKey.viewsAfterKey.includes(FAST), JSON.stringify(report.fastAfterKey));
  });
