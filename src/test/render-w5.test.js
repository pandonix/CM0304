// P4-W5: the 2D pitch against the running original (copy/web-ref/index.md
// §6) and the exe (docs/render-notes.md §14):
//   * pitch size per stadium: the green keeps its height, width and line box
//     follow the stadium's length and width (layout 009d74f0); engine mode
//     takes them from the match (stadium record +8 / +0xc);
//   * name labels (PERSON_ICON draw 009db5c0, STRING draw 009780c0): the
//     1-pixel black edge drawn as eight offset copies, the box position, the
//     colour order; the icon name (00595770: 008c5730 surname / 008c5800
//     reversed initial by +0x784);
//   * keeper colours per icon (00595770);
//   * the event icon slot (009d8670 / 009d7990 / 009d8900): its states and
//     timer, and the triggers: replay ('ispl', 009d89b0), offside (referee
//     +0x9c / +0x90, 0059d9f0), cards (<Y> / <R> in the line the bar takes,
//     0059a880 with 008ec820 / 008ec9c0).
// Real data: copy/engine-worlds (skipped without it). Browser (CM_BROWSER=1):
// the page at 800 x 600 on two stadium sizes; screenshots in copy/ui-qa/w5/.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const P = require('../render/pitch.js');
const I = require('../render/icons.js');
const R = require('../render/renderer.js');
const CM = require('../ui/commentary.js');
const FD = require('../ui/frame-driver.js');

const ROOT = path.join(__dirname, '..', '..');
const WORLDS = path.join(ROOT, 'copy', 'engine-worlds');
const worldFile = n => path.join(WORLDS, n + '.js');
function loadJs(file, name) {
  const g = {};
  new Function('window', fs.readFileSync(file, 'utf8'))(g);
  return g[name];
}
const gunzip = s => new Uint8Array(zlib.gunzipSync(Buffer.from(s, 'base64')));
// The engine plays a world for n ticks; the live recording.
const liveCache = {};
function live(name, n) {
  const key = name + ':' + n;
  if (liveCache[key]) return liveCache[key];
  const EW = require('../io/engine-world.js');
  const lv = EW.liveMatch(loadJs(worldFile(name), 'CM_ENGINE_WORLD'), gunzip, {});
  while (lv.doc.frames.length < n && lv.playOne());
  return (liveCache[key] = lv.doc);
}

// -- 1. pitch size per stadium -------------------------------------------------------------
// The 1024 x 768 screen's pitch widget is 913 x 534 (match-screen.js
// mountPitch); at 800 x 600 the page draws the same layout scaled by
// 0.78125 (ui-notes §10), as the reference does.
test('pitch size: the green keeps its height, its width and the line box follow the stadium', () => {
  const W = 913, H = 534;
  const sizes = [[1100, 750], [1140, 780], [1170, 735], [1100, 690], [1150, 720]];
  const Ls = sizes.map(([length, width]) => P.layout(W, H, { length, width }));
  for (const L of Ls) {
    assert.ok(L.bh <= H && L.bh >= H - 4, 'height-limited: the green fills the height (' + L.bh + ')');
    assert.ok(Math.abs(L.pitchX / L.pitchY - L.length / L.width) < 0.01, 'one scale for both axes');
    assert.strictEqual(L.bw, L.pitchX + 2 * L.margin);
  }
  // reference §6.1: Highbury 1.46, Villa Park 1.60 (length : width of the
  // line box), Villa's green the wider
  const hi = Ls[1], villa = Ls[2];
  assert.ok(Math.abs(hi.pitchX / hi.pitchY - 1.46) < 0.01, String(hi.pitchX / hi.pitchY));
  assert.ok(Math.abs(villa.pitchX / villa.pitchY - 1.59) < 0.015, String(villa.pitchX / villa.pitchY));
  assert.ok(villa.bw - hi.bw > 40 && Math.abs(villa.bh - hi.bh) <= 2);
  // the recording's pitch reaches the renderer
  assert.deepStrictEqual(FD.renderOptions({ pitch: { length: 1140, width: 740 } }).pitch, { length: 1140, width: 740, goalDepth: 18 });
});

const haveWorlds = fs.existsSync(worldFile('222-1051')) && fs.existsSync(worldFile('111-1501'));
const worldSkip = haveWorlds ? false : 'copy/engine-worlds missing';

test('engine mode: the recording carries the stadium record\'s length and width', { skip: worldSkip, timeout: 120000 }, () => {
  const EW = require('../io/engine-world.js'), FR = require('../io/frames.js');
  const seen = new Set();
  for (const name of ['222-1051', '111-1501', '111-1507']) {
    if (!fs.existsSync(worldFile(name))) continue;
    const { m, match } = EW.fromDoc(loadJs(worldFile(name), 'CM_ENGINE_WORLD'), gunzip);
    const doc = FR.recorder(m, match, {}).doc;
    const st = m.u32(match + 0x7c);
    assert.deepStrictEqual(doc.pitch, { length: m.i32(st + 8), width: m.i32(st + 0xc), goalDepth: m.i32(st + 0x20) }, name);   // P7-L: goal depth too
    assert.strictEqual(FD.renderOptions(doc).pitch.length, doc.pitch.length);
    seen.add(doc.pitch.length + 'x' + doc.pitch.width);
  }
  assert.ok(seen.size >= 2, 'the samples have different stadium sizes: ' + [...seen]);
});

// -- 2. name labels ----------------------------------------------------------------------------
function textCtx() {
  const calls = [];
  return {
    calls, font: '', fillStyle: '', textAlign: '', textBaseline: '',
    save() {}, restore() {},
    measureText: s => ({ width: 6 * s.length }),
    fillText(s, x, y) { calls.push({ s, x, y, fill: this.fillStyle, align: this.textAlign }); },
    strokeText(s, x, y) { calls.push({ s, x, y, stroke: true }); },
  };
}
test('name label: eight black copies one pixel around, then the text (009780c0); box left x - w/2 - 1, text 1 below its top', () => {
  const ctx = textCtx();
  const b = I.drawName(ctx, 100, 50, 'Abcd', 1, 'x');
  assert.deepStrictEqual(b, { x: 100 - 12 - 1, y: 50, w: 26, h: I.LABEL_SIZE + 2 });
  assert.strictEqual(ctx.calls.length, 9);
  assert.ok(ctx.calls.every(c => !c.stroke && c.align === 'left'));
  const tx = 87, ty = 51;
  const around = ctx.calls.slice(0, 8).map(c => [c.x - tx, c.y - ty].join(',')).sort();
  assert.deepStrictEqual(around, ['-1,-1', '-1,0', '-1,1', '0,-1', '0,1', '1,-1', '1,0', '1,1']);
  const black = I.COLOURS.black, css = P.argbCss;
  assert.ok(ctx.calls.slice(0, 8).every(c => c.fill === css(black)));
  assert.deepStrictEqual([ctx.calls[8].x, ctx.calls[8].y, ctx.calls[8].fill], [tx, ty, css(I.COLOURS.white)]);
});
test('name label colour: flag 2 yellow before flag 4 red (009db7f0)', () => {
  const colour = label => { const c = textCtx(); I.drawName(c, 0, 0, 'A', label, 'x'); return c.calls[8].fill; };
  const css = P.argbCss;
  assert.strictEqual(colour(1), css(I.COLOURS.white));
  assert.strictEqual(colour(3), css(I.COLOURS.labelYellow));
  assert.strictEqual(colour(5), css(I.COLOURS.labelRed));
  assert.strictEqual(colour(7), css(I.COLOURS.labelYellow));
});

test('icon names: surname, or the reversed initial when +0x784 is set (00595770)', { skip: worldSkip, timeout: 120000 }, () => {
  const doc = live('111-1501', 2);
  const d = FD.create(doc, {});
  let shared = 0;
  for (const tm of d.teams) {
    for (const p of tm.squad) {
      const [sur, ini] = doc.pitchNames[p.index];
      assert.strictEqual(p.pitchName, p.fullName ? ini : sur, p.name);
      if (p.fullName) { shared++; assert.ok(/, /.test(p.pitchName), p.pitchName); }
    }
  }
  assert.ok(shared >= 2, 'two players of one team share a surname in 111-1501');
});

// -- 3. keeper colours per icon ---------------------------------------------------------------
test('keeper colours: the starting keeper and the bench keeper from squad index 11 (00595770)', { skip: worldSkip, timeout: 120000 }, () => {
  const doc = live('222-1051', 2);
  for (const t of doc.teams) {
    const gk = t.squad.filter(q => doc.iconKits[q.index]).map(q => q.squad);
    assert.deepStrictEqual(gk, [0, 11]);
  }
});
test('keeper colours, the rule (00595770): flag and on the pitch or +0xb68; from index 11 attribute 0 == 20, at most two', () => {
  const FR = require('../io/frames.js');
  const q = (o) => Object.assign({ keeperFlag: 0, status: 8, b68: 0, attr0: 1 }, o);
  const list = [];
  for (let k = 0; k < 16; k++) list.push(q({ status: k < 11 ? 1 : 8 }));
  list[0] = q({ keeperFlag: 1, status: 1 });
  list[10] = q({ status: 8, attr0: 20 });          // index 10: not from 11 on
  list[11] = q({ keeperFlag: 1 });                 // flag, on the bench, no +0xb68: by the attribute only
  list[12] = q({ attr0: 20 });                     // the second keeper icon
  list[13] = q({ attr0: 20 });                     // a third: no
  list[14] = q({ keeperFlag: 1, b68: 1 });          // flag and +0xb68
  list[15] = null;                                 // +0xc == -1: skipped
  assert.deepStrictEqual(FR.keeperIcons(list).map((g, k) => (g ? k : -1)).filter(k => k >= 0), [0, 12, 14]);
  list[12] = q({ attr0: 20, status: 1 });          // on the pitch: the attribute test does not apply
  assert.deepStrictEqual(FR.keeperIcons(list).map((g, k) => (g ? k : -1)).filter(k => k >= 0), [0, 13, 14]);
});
test('the plan uses the per-icon keeper choice over the role-0 slot', () => {
  const L = P.layout(913, 534);
  const kit = { fill: 0xff111111, outline: 0xff222222, text: 0xff333333 };
  const gk = { fill: 0xff444444, outline: 0xff555555, text: 0xff666666 };
  const players = [];
  for (let i = 0; i < 22; i++) players.push({ x: 100 + i * 10, y: 200, heading: 0 });
  const team = keepers => ({ kit, gk, numbers: [], names: [], gkSlot: 0, keepers });
  const kits = R.plan(L, { players }, { teams: [team(null), team([false, false, false, true])] })
    .filter(it => it.index >= 0 && it.index < 22).reduce((o, it) => { o[it.index] = it.kit.fill; return o; }, {});
  assert.strictEqual(kits[0], gk.fill);          // no choice given: role 0
  assert.strictEqual(kits[11], kit.fill);        // the away list says slot 0 is not a keeper
  assert.strictEqual(kits[14], gk.fill);
});

// -- 4. the event icon slot --------------------------------------------------------------------
test('icon slot: a card or the flag fades in 500 ms, holds 2.5 s, fades out 500 ms (009d7990)', () => {
  const s = I.iconSet('yellow', I.ICON.SHOW, 1000);
  assert.strictEqual(s.alpha, 0);
  I.iconStep(s, 1250); assert.deepStrictEqual([s.state, s.alpha], [1, 127]);
  I.iconStep(s, 1500); assert.deepStrictEqual([s.state, s.alpha], [1, 255]);      // f = 1 is not past 1
  I.iconStep(s, 1501); assert.deepStrictEqual([s.state, s.alpha, s.start], [5, 255, 1501]);
  I.iconStep(s, 1501 + 2500); assert.strictEqual(s.state, 5);                    // f = 5 is not past 5
  I.iconStep(s, 1501 + 2501); assert.deepStrictEqual([s.state, s.start], [3, 4002]);
  I.iconStep(s, 4002 + 125); assert.deepStrictEqual([s.state, s.alpha], [3, 191]);
  I.iconStep(s, 4002 + 501); assert.deepStrictEqual([s.state, s.alpha], [0, 0]);
});
test('icon slot: the replay R blinks (6 <-> 7) and fades out from where it is when the replay ends', () => {
  const s = I.iconSet('replay', I.ICON.BLINK_IN, 0);
  I.iconStep(s, 501); assert.strictEqual(s.state, 7);
  I.iconStep(s, 501 + 100); assert.strictEqual(s.alpha, 204);
  I.iconStep(s, 1002 + 1); assert.deepStrictEqual([s.state, s.alpha], [6, 0]);
  I.iconStep(s, 1003 + 300); assert.strictEqual(s.alpha, 153);
  s.state = I.ICON.FADE_OUT;                         // 'ispl' off: state 3, timer kept
  I.iconStep(s, 1003 + 400); assert.deepStrictEqual([s.state, s.alpha], [3, Math.trunc((1 - 400 / 500) * 255)]);   // 50
  I.iconStep(s, 1003 + 501); assert.strictEqual(s.state, 0);
});

const frame = (tick, call, event) => ({ tick, refCall: call, event: event || null });
test('triggers: offside flag on a new referee call of kind 0x200 while the pitch is drawn (0059d9f0)', () => {
  const tr = R.iconTracker();
  let t = 0;
  const run = (tick, call, ev) => { t += 125; tr.track(frame(tick, call, ev), t); return tr.step(t); };
  run(100, [50, 0x1f4]);                     // first sight: taken as seen
  assert.strictEqual(tr.state.kind, null);
  run(101, [50, 0x1f4]);
  run(102, [102, 0x1f6]);                    // a new call, not offside
  assert.strictEqual(tr.state.kind, null);
  assert.strictEqual(tr.state.callSeen, 102);
  run(103, [102, 0x1f6]);
  run(340, [103, 0x200]);                    // one update over a burst of quiet ticks
  assert.strictEqual(tr.state.kind, 'offside');
  // while the slot is busy a newer call raises nothing and is not queued
  run(341, [341, 0x200]);
  assert.strictEqual(tr.state.callSeen, 341);
  for (let k = 0; k < 40; k++) { t += 100; tr.step(t); tr.drop(); }     // 4 s of updates
  assert.strictEqual(tr.state.kind, null);
});
test('triggers: a call made while the pitch was not drawn, or across a seek, raises no flag', () => {
  const tr = R.iconTracker();
  tr.track(frame(100, [50, 0x200]), 0);
  tr.track(frame(101, [50, 0x200]), 125);
  tr.track(frame(110, [105, 0x200]), 125 + R.CALL_GAP + 1);      // the last draw too long ago
  assert.strictEqual(tr.state.kind, null);
  tr.track(frame(111, [105, 0x200]), 125 + R.CALL_GAP + 100);
  tr.track(frame(111 + R.CALL_TICKS + 1, [500, 0x200]), 125 + R.CALL_GAP + 200);   // a seek forward
  assert.strictEqual(tr.state.kind, null);
  tr.track(frame(800, [500, 0x200]), 125 + R.CALL_GAP + 300);
  tr.track(frame(90, [700, 0x200]), 125 + R.CALL_GAP + 400);      // back in the match
  assert.strictEqual(tr.state.kind, null);
});
test('triggers: replay frames start the blinking R and its end fades it; cues wait for a free slot', () => {
  const tr = R.iconTracker();
  assert.strictEqual(tr.cue('yellow', 0), true);
  tr.track(frame(10, null, 'replay'), 10);
  assert.deepStrictEqual([tr.state.kind, tr.state.state], ['replay', I.ICON.BLINK_IN]);   // the R replaces the card (009d8670)
  assert.strictEqual(tr.cue('red', 20), false);
  tr.track(frame(11, null, null), 30);
  assert.strictEqual(tr.state.state, I.ICON.FADE_OUT);
  tr.step(30 + 501); tr.drop();
  assert.strictEqual(tr.state.kind, null);
  assert.strictEqual(tr.cue('red', 600), true);
  assert.strictEqual(tr.state.kind, 'red');
  // only an empty slot takes a cue (+0xb88 == 0): not while held or fading
  tr.step(1200);
  assert.strictEqual(tr.state.state, I.ICON.HOLD);
  assert.strictEqual(tr.cue('yellow', 1200), false);
  for (let t = 1200; tr.state.state !== I.ICON.FADE_OUT; t += 100) tr.step(t);
  assert.strictEqual(tr.cue('yellow', 4000), false);
  assert.strictEqual(tr.state.kind, 'red');
});

test('cards: a line\'s <Y> / <R> tag (Y first) marks it for the icon (008ec820 / 008ec9c0)', () => {
  const db = { events: { E: { name: 'E', id: 1, importance: 0, fields: [0, 0], langs: {
    CHINESE_SIMPLIFIED: [{ ingame: 'a <p1>|<Y>b|<r>c|<R><y>d|<Rf> e', duration: 2000 }] } } } };
  const f = CM.format({ key: 'E', team: 0, args: { p1: 'X' } }, db, null, {});
  assert.deepStrictEqual(f.lines.map(l => l.card || null), [null, 'yellow', 'red', 'yellow', null]);
});

// The engine's own offside call reaches the frames and raises the flag
// when the frames are drawn one update after another.
test('222-1051: the offside call at tick 3560 reaches the frames and the icon', { skip: worldSkip, timeout: 300000 }, () => {
  const doc = live('222-1051', 3900);
  const call = doc.refCalls.find(r => r[2] === 0x200);
  assert.ok(call, 'an offside call in the first 3900 ticks');
  assert.strictEqual(call[1], call[0] - 1, 'noted in the tick before the loop head that reads it');
  const d = FD.create(doc, { rate: 600 });
  d.play();
  const tr = R.iconTracker();
  let t = 0, raisedAt = null;
  for (let k = 0; k < 3800 && !d.state.finished; k++) {
    d.advanceTicks(1);
    const f = d.frame();
    if (!f) continue;
    if (f.tick < call[0]) assert.ok(!f.refCall || f.refCall[0] < call[1], 'not before its row');
    else assert.deepStrictEqual(f.refCall, [call[1], call[2]], 'from its row on');
    t += 125;
    tr.track(f, t);
    if (tr.state.kind === 'offside' && raisedAt == null) raisedAt = f.tick;
    tr.step(t); tr.drop();
    if (f.tick > call[0] + 10) break;
  }
  assert.strictEqual(raisedAt, call[0], 'raised at the first frame that has the call');
});

// -- the page (CM_BROWSER=1) -------------------------------------------------------------------
const browserSkip = (!process.env.CM_BROWSER ? 'set CM_BROWSER=1 to run the page check' : false) || worldSkip
  || (!fs.existsSync(path.join(ROOT, 'dist/cm0304-match.html')) ? 'dist/cm0304-match.html missing (run python3 -I src/build.py)' : false);

test('the page at 800 x 600: the stadium\'s size, labels, the card icon from the bar', { skip: browserSkip, timeout: 300000 }, async t => {
  const { playwright, launch, serve } = require('./browser-kit.js');
  const pw = playwright();
  if (!pw) { t.skip('Playwright not found'); return; }
  const shots = path.join(ROOT, 'copy/ui-qa/w5');
  fs.mkdirSync(shots, { recursive: true });
  const server = await serve(ROOT);
  const browser = await launch(pw);
  const base = `http://127.0.0.1:${server.address().port}/dist/cm0304-match.html`;
  const got = {};
  try {
    for (const name of ['222-1051', '111-1501']) {
      const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
      const errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
      await page.goto(base + '?engine=' + name + '&panel=hilg');
      await page.waitForFunction(() => window.cmMatch && window.cmMatch.screen.renderer && window.cmMatch.screen.renderer()
        && window.cmMatch.driver.frame && window.cmMatch.driver.frame(), null, { timeout: 60000 });
      await page.evaluate(() => window.cmMatch.driver.setMode && window.cmMatch.driver.setMode(0));
      await page.waitForTimeout(2500);
      const r = await page.evaluate(() => {
        const R = window.cmMatch.screen.renderer(), d = window.cmMatch.driver;
        const L = R.layout;
        return { L: { W: L.W, H: L.H, length: L.length, width: L.width, bw: L.bw, bh: L.bh, pitchX: L.pitchX, pitchY: L.pitchY },
          pitch: d.recording && d.recording.pitch, refCall: d.frame().refCall !== undefined,
          names: d.teams.map(tm => tm.squad.slice(0, 3).map(p => p.pitchName)) };
      });
      await page.screenshot({ path: path.join(shots, name + '-pitch-800.png') });
      // a yellow-card line in the bar starts the pitch's card icon
      const icon = await page.evaluate(() => {
        const s = window.cmMatch.screen, R = s.renderer();
        const before = R.eventIcon.kind;
        s.showCommentary({ key: 'EVENT_YELLOW_CARD', team: 0, variant: 0, args: { p1: 'X' }, time: 0 }, 'ingame');
        return { before, after: R.eventIcon.kind };
      });
      await page.waitForTimeout(700);
      await page.screenshot({ path: path.join(shots, name + '-yellow-icon-800.png') });
      got[name] = r;
      assert.deepStrictEqual(errors, [], name);
      assert.ok(r.pitch && r.pitch.length > 0, name + ': the recording has the stadium size');
      assert.deepStrictEqual([r.L.length, r.L.width], [r.pitch.length, r.pitch.width], name + ': the renderer uses it');
      const want = P.layout(r.L.W, r.L.H, { length: r.pitch.length, width: r.pitch.width });
      assert.deepStrictEqual([r.L.bw, r.L.bh, r.L.pitchX, r.L.pitchY], [want.bw, want.bh, want.pitchX, want.pitchY]);
      assert.ok(r.refCall, name + ': frames carry the referee call');
      assert.ok(r.names.every(a => a.every(n => typeof n === 'string' && n.length)), name + ': icon names');
      assert.strictEqual(icon.before, null);
      assert.strictEqual(icon.after, 'yellow', name + ': card icon');
      await page.close();
    }
    // the two stadiums differ in width only
    const a = got['222-1051'].L, b = got['111-1501'].L;
    assert.ok(Math.abs(a.bh - b.bh) <= 2 && a.bw !== b.bw, JSON.stringify([a, b]));
  } finally {
    fs.writeFileSync(path.join(shots, 'report.json'), JSON.stringify(got, null, 1));
    await browser.close();
    server.close();
  }
});
