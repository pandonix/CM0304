// Pure parts of the 2D view (plan M7, T5): layout and unit -> pixel mapping,
// pitch markings, icon size rules, test frames. Constants are the ones read
// from cm0304.exe 4.1.0 and re-checked on 4.1.5 (only the big-ball radius
// changed); see docs/render-notes.md.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../render/pitch.js');
const I = require('../render/icons.js');
const R = require('../render/renderer.js');
const TF = require('../render/testframes.js');

// The 2D panel of the 1024 x 768 match screen is 768 x 534 (reference
// screenshot 04: the pitch bitmap is 737 x 532 and starts 15 pixels into it).
test('layout of the 768 x 534 match panel', () => {
  const L = P.layout(768, 534);
  assert.ok(Math.abs(L.s - 534 / 910) < 1e-12, 'height limits the scale');
  assert.strictEqual(L.pitchX, 645);
  assert.strictEqual(L.pitchY, 440);
  assert.strictEqual(L.margin, 46);
  assert.strictEqual(L.bw, 737);
  assert.strictEqual(L.bh, 532);
  assert.strictEqual(L.insetL, 61);
  assert.strictEqual(L.insetR, 62);
  assert.strictEqual(L.insetT, 47);
  assert.strictEqual(L.bitmapX, 15);
  assert.strictEqual(L.bitmapY, 1);
  assert.strictEqual(L.playerBase, 3);   // max(2, trunc(6 * 0.5868))
  assert.strictEqual(L.ballBase, 2);     // max(2, trunc(3 * 0.5868))
  assert.strictEqual(L.s10, Math.fround(L.s * 10));
  assert.strictEqual(L.stripeWidth, 33); // 532 >> 4
});

test('the width limits the scale on a tall widget', () => {
  const L = P.layout(630, 900);
  assert.strictEqual(L.s, 630 / 1260);
  assert.strictEqual(L.pitchX, 550);
  assert.strictEqual(L.pitchY, 375);
  assert.strictEqual(L.insetL, 40);
});

test('world -> pixel: y runs along the screen, x down it, truncated', () => {
  const L = P.layout(768, 534);
  assert.deepStrictEqual(P.toScreen(L, 0, 0), { x: L.originX, y: L.originY });
  assert.deepStrictEqual(P.toScreen(L, 750, 1100), { x: L.originX + 645, y: L.originY + 440 });
  const p = P.toScreen(L, 375, 550);
  assert.strictEqual(p.x, Math.trunc(L.originX + 550 * L.s));
  assert.strictEqual(p.y, Math.trunc(L.originY + 375 * L.s));
  // off the pitch the integer origin is added before truncation
  assert.strictEqual(P.toScreen(L, 0, -10).x, Math.trunc(61 - 10 * L.s));
  const w = P.toWorld(L, p.x, p.y);
  assert.ok(Math.abs(w.x - 375) < 2 && Math.abs(w.y - 550) < 2);
});

test('pitch markings in yards scaled by s10', () => {
  const L = P.layout(768, 534);
  const mk = P.markings(L);
  const by = id => mk.list.find(p => p.id === id);
  const s10 = L.s10, T = k => Math.trunc(s10 * k);
  assert.deepStrictEqual(by('touchlines'), { kind: 'rect', id: 'touchlines', x0: 46, y0: 46, x1: 691, y1: 486 });
  assert.strictEqual(mk.cx, 369);
  assert.strictEqual(mk.cy, 266);
  assert.strictEqual(by('centre-circle').r, T(10));
  assert.strictEqual(by('left-box').x1 - 46, T(18));
  assert.strictEqual(mk.cy - by('left-box').y0, T(22));
  assert.strictEqual(by('left-six').x1 - 46, T(6));
  assert.strictEqual(mk.cy - by('left-six').y0, T(10));
  assert.strictEqual(by('left-spot').cx - 46, T(12));
  assert.strictEqual(691 - by('right-spot').cx, T(12));
  assert.strictEqual(46 - by('left-goal').x0, Math.trunc(s10 * 18 * 0.1));
  assert.strictEqual(by('left-goal').x1, 45);
  assert.strictEqual(mk.cy - by('left-goal').y0, T(4));
  assert.strictEqual(by('left-corner-top').r, Math.trunc(s10));
  assert.strictEqual(by('left-arc').clip.x0, 46 + T(18) + 1);   // beyond the box line's outer pixel
  assert.strictEqual(by('left-arc').clip.x1, mk.cx);
  assert.ok(by('centre-spot-2'), 'even line width doubles the centre spot');
});

test('grass textures follow the pitch condition', () => {
  const none = () => 0;
  assert.deepStrictEqual(P.textureNames(0, none), { stripeA: 'normal', stripeB: 'lush', border: 'lush', wear: 'normal' });   // first stripe normal (009d5a80 +0xcc)
  assert.strictEqual(P.textureNames(P.COND.DRY, none).wear, 'dry');
  assert.strictEqual(P.textureNames(P.COND.MUD, none).wear, 'muddy');
  assert.strictEqual(P.textureNames(P.COND.MUD_SOME, () => 6).wear, 'muddy');
  assert.strictEqual(P.textureNames(P.COND.MUD_SOME, () => 5).wear, 'normal');
  assert.strictEqual(P.textureNames(P.COND.SNOW, none).stripeA, 'snowy');
});

test('wear is zero on the touchlines and highest on the goal and halfway lines', () => {
  const L = P.layout(768, 534);
  const c = P.wearCoef(L, 2);
  const m = L.margin, cy = P.markings(L).cy;
  assert.strictEqual(P.wearWeight(L, c, 300, m), 0);
  const atGoal = P.wearWeight(L, c, m, cy), atQuarter = P.wearWeight(L, c, m + 161, cy);
  const atHalf = P.wearWeight(L, c, P.markings(L).cx, cy);
  assert.ok(atGoal > atQuarter && atHalf > atQuarter);
  assert.ok(Math.abs(atGoal - 1) < 0.02, 'max is wear / 2');
  assert.strictEqual(P.wearWeight(L, c, 5, 5), 41 / m);   // border above the pitch
});

test('fillGrass uses the textures and leaves no hole', () => {
  const L = P.layout(300, 220);
  const solid = (r, g, b) => ({ w: 2, h: 2, data: new Uint8ClampedArray([r, g, b, 255, r, g, b, 255, r, g, b, 255, r, g, b, 255]) });
  const tex = { lush: solid(100, 0, 0), normal: solid(0, 100, 0), muddy: solid(0, 0, 100) };
  const g = P.fillGrass(L, tex, { condition: P.COND.MUD });
  const at = (x, y) => Array.from(g.data.slice((y * L.bw + x) * 4, (y * L.bw + x) * 4 + 3));
  assert.deepStrictEqual(at(0, 0), [99, 0, 0]);                       // border: lush * 255 >> 8
  assert.deepStrictEqual(at(L.margin, L.margin + 1), [0, 99, 0]);     // first stripe normal, no wear at the line
  assert.deepStrictEqual(at(L.margin + L.stripeWidth, L.margin + 1), [99, 0, 0]);
  assert.throws(() => P.fillGrass(L, { lush: tex.lush }, {}), /missing grass texture/);
});

test('size steps: trunc(z * 4) clamped to 0..4', () => {
  assert.deepStrictEqual([0, 0.24, 0.25, 0.5, 0.99, 1, 3, -1].map(I.sizeLevel), [0, 0, 1, 2, 3, 4, 4, 0]);
});

test('player dot: base + level, one pixel more and a smaller font below size 10', () => {
  const L = P.layout(768, 534);
  assert.deepStrictEqual(I.playerDot(L, I.sizeLevel(0.5)), { r: 6, font: 9, box: 17 });
  assert.deepStrictEqual(I.playerDot(L, I.sizeLevel(1)), { r: 8, font: 9, box: 21 });
  assert.deepStrictEqual(I.playerDot(L, I.sizeLevel(0)), { r: 4, font: 9, box: 13 });
  const big = P.layout(2520, 1820);           // s = 2: base 12, no adjustment
  assert.deepStrictEqual(I.playerDot(big, 2), { r: 14, font: 10, box: 33 });
  assert.deepStrictEqual([0, 0.5, 1].map(I.playerShadowOffset), [0, 2, 5]);
});

test('ball: size step from height / 25, shadow trunc(height * 0.75) pixels', () => {
  const L = P.layout(768, 534);
  const cases = [[0, 0, 0, 2], [24, 0, 18, 2], [25, 1, 18, 3], [50, 2, 37, 4], [99, 3, 74, 5], [100, 4, 75, 6], [400, 4, 300, 6]];
  for (const [z, level, off, r] of cases) {
    assert.strictEqual(I.ballLevel(z), level, 'level at ' + z);
    assert.strictEqual(I.ballShadowOffset(z), off, 'offset at ' + z);
    assert.strictEqual(I.ballRadius(L, level), r, 'radius at ' + z);
  }
  // Big ball, 4.1.5 rule (009f8290): base + trunc(2 * step / 3). 4.1.0
  // (009e8220) gave 2 * base + step, i.e. 4, 5, 6, 7, 8 here.
  assert.deepStrictEqual([0, 1, 2, 3, 4].map(l => I.ballRadius(L, l, true)), [2, 2, 3, 4, 4]);
});

test('heading marks sit on the rim at +-20 degrees', () => {
  // heading 0 (towards +y) shows as pointing right on the horizontal pitch
  const m = I.headingMarks(6, 0);
  assert.strictEqual(m.length, 2);
  for (const p of m) assert.ok(p.dx >= 6 && Math.abs(p.dy) <= 3, JSON.stringify(p));
  const up = I.headingMarks(6, 270);
  for (const p of up) assert.ok(p.dy <= -6, JSON.stringify(p));
});

test('event icon 17 pixels inside the bottom-right corner', () => {
  const L = P.layout(768, 534);
  assert.deepStrictEqual(I.eventIconPos(L, 32, 32), { x: 768 - 62 - 32 - 17, y: 534 - 47 - 32 - 17 });
});

test('draw plan: officials first, home keeper colours, ball last', () => {
  const L = P.layout(768, 534);
  const f = TF.lineup(1)[0];
  const items = R.plan(L, f, {});
  assert.strictEqual(items[items.length - 1].type, 'ball');
  assert.strictEqual(items[0].text, 'A');
  const home0 = items.find(it => it.index === 0), home5 = items.find(it => it.index === 5);
  assert.strictEqual(home0.kit.fill, R.DEFAULT_TEAMS[0].gk.fill >>> 0);
  assert.strictEqual(home5.kit.fill, R.DEFAULT_TEAMS[0].kit.fill >>> 0);
  assert.ok(items.indexOf(home0) > items.indexOf(items.find(it => it.index === 11)), 'home drawn over away');
  assert.strictEqual(R.plan(L, Object.assign({}, f, { players: f.players.map((p, i) => i === 3 ? null : p) }), {})
    .filter(it => it.type === 'person' && it.index >= 0).length, 21);
});

test('clock: 480 steps a minute, 8 a second', () => {
  assert.strictEqual(R.clockText(0), '00:00');
  assert.strictEqual(R.clockText(480 * 45 + 8 * 17 + 7), '45:17');
  assert.strictEqual(R.clockText(480 * 90), '90:00');
});

test('test frames have the plan 3.3 shape', () => {
  for (const f of TF.reel()) {
    assert.strictEqual(f.players.length, 22);
    for (const p of f.players) {
      assert.ok(Number.isInteger(p.x) && Number.isInteger(p.y) && Number.isInteger(p.heading));
      assert.ok(p.heading >= 0 && p.heading < 360);
    }
    assert.ok(Number.isFinite(f.ball.x) && Number.isFinite(f.ball.z));
    assert.ok(Number.isInteger(f.holder) && f.holder >= -1 && f.holder < 22);
  }
  const arc = TF.ballArc({ steps: 20, peak: 100 });
  assert.strictEqual(arc[0].ball.z, 0);
  assert.strictEqual(arc[10].ball.z, 100);
  assert.strictEqual(arc[20].ball.z, 0);
  assert.strictEqual(arc[5].holder, -1);
  assert.strictEqual(TF.headingOf(0, 1), 0);
  assert.strictEqual(TF.headingOf(1, 0), 90);
});

test('engine frames (plan 3.3 v1) convert to renderer frames', () => {
  const R = require('../render/renderer.js');
  const State = require('../core/state.js');
  // Field names must follow the engine's frame description.
  assert.deepStrictEqual(Object.keys(State.FRAME.fields), ['tick', 'clock', 'state', 'score', 'ball', 'players']);
  const players = Array.from({ length: 22 }, (_, i) => (i === 3 ? null : [10 + i, 20 + i, i * 15]));
  const f = R.fromEngine({ tick: 900, clock: 640, state: 0x40, score: [1, 0], ball: [375, 550, 27], players });
  assert.deepStrictEqual(f.ball, { x: 375, y: 550, z: 27 });
  assert.strictEqual(f.players.length, 22);
  assert.strictEqual(f.players[3], null);
  assert.deepStrictEqual(f.players[21], { x: 31, y: 41, heading: 315 });
  assert.strictEqual(f.holder, -1);
  // 640 clock steps = 2 minutes; the widget clock counts 480 per minute.
  assert.strictEqual(f.t, 960);
  assert.strictEqual(R.clockText(f.t), '02:00');
  // Renderer frames pass through unchanged.
  const own = { t: 5, players: [], ball: { x: 1, y: 2, z: 0 } };
  assert.strictEqual(R.fromEngine(own), own);
  // Draw plan from an engine frame: 21 players and the ball.
  assert.strictEqual(R.plan(P.layout(768, 534), f, {}).length, 22);
});
