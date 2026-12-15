// P6-PITCH: the tactics screen's pitch against the original's (copy/web-ref
// index.md §18, prof/033 and t1/025) on the built play page (CM_BROWSER=1;
// dist/cm0304-play.html). The pre-match tactics screen of the FA Cup pair
// 40 (human away), with the 4-4-2 quick-loaded.
//   P1 the field keeps 75 x 110 yards (750 x 1100 + margin 80, one scale)
//      in any box: letterboxed and centred, never stretched
//   P2 markings as fractions of the field (measured on prof/033): penalty
//      area 0.58 x 0.163, goal area 0.27 x 0.054, spot 0.108, centre
//      circle 0.26 of the width; goals outside the goal lines
//   P3 the canvas really shows them (line pixels where the markings are,
//      grass inside the circle), on the original grass textures
//   P4 the 4-4-2's dot centres where the original has them; dot size,
//      rim, name under the dot
//   P5 dragging a dot still snaps it to a slot and moves the player
// Screenshots .playwright-mcp/pitch/.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const PAGE = process.env.CM_PLAY_PAGE ? path.resolve(process.env.CM_PLAY_PAGE) : path.join(ROOT, 'dist', 'cm0304-play.html');
const GROUP = 'chelsea-20221231/466', PAIR = 40;
const skip = (process.env.CM_BROWSER !== '1' && 'set CM_BROWSER=1') ||
  (!fs.existsSync(PAGE) && 'dist/cm0304-play.html missing (python3 -I src/build_pages.py --play)');

// The original's 4-4-2 dot centres as fractions of the field (prof/033:
// field x 830..1338, y 205..946 device px; t1/025 agrees within 0.004)
const ORIGINAL_442 = {
  keeper: { x: 0.498, y: 0.971 },
  backs: { y: 0.776, x: [0.122, 0.372, 0.620, 0.872] },
  mids: { y: 0.443, x: [0.122, 0.372, 0.620, 0.872] },
  forwards: { y: 0.107, x: [0.372, 0.620] },
};
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b} (±${tol})`);

test('play page: the tactics pitch has the original\'s proportions, markings, dots and drag', { skip, timeout: 300000 }, async t => {
  const { playwright, launch, serve } = require('./browser-kit.js');
  const pw = playwright();
  if (!pw) { t.skip('Playwright not found'); return; }
  const shots = path.join(ROOT, '.playwright-mcp', 'pitch');
  fs.mkdirSync(shots, { recursive: true });
  const server = await serve(path.dirname(PAGE));
  const browser = await launch(pw);
  try {
    // 1412 x 1059 CSS px: the stage (1024 x 768) at the original shot's scale
    const page = await browser.newPage({ viewport: { width: 1412, height: 1059 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    await page.goto(`http://127.0.0.1:${server.address().port}/${path.basename(PAGE)}`);
    await page.waitForFunction(() => window.cmPlay && cmPlay.start, null, { timeout: 60000 });
    await page.evaluate(([key, k]) => {
      const g = CM_PLAY_POOL.groups.find(x => x.key === key), p = g.pairs[k], st = cmPlay.start;
      st.choose(st.clubs.find(c => c.group === g.key && c.id === p[0]).key);
      st.choose(st.clubs.find(c => c.group === g.key && c.id === p[1]).key);
      st.setSide(1);
      st.go();
    }, [GROUP, PAIR]);
    await page.waitForSelector('.cm-tac', { timeout: 90000 });
    await page.evaluate(() => { cmPlay.tactics.model.quickLoad('4-4-2'); cmPlay.tactics.showView('posn'); });
    await page.waitForFunction(() => { const c = document.querySelector('.cm-tac-grass'); return c && c.dataset.grass === 'texture'; }, null, { timeout: 30000 });

    const read = () => page.evaluate(() => {
      const turf = document.querySelector('.cm-tac-turf');
      const box = { w: parseFloat(turf.style.width), h: parseFloat(turf.style.height) };
      const f = turf.dataset.field.split(',').map(Number);
      const st = cmPlay.tactics.model.state;
      const dots = [...turf.querySelectorAll('.cm-tac-dot')].map(d => {
        const cs = getComputedStyle(d), lab = d.nextElementSibling;
        const w = parseFloat(d.style.width);
        return { id: d.dataset.id, cx: parseFloat(d.style.left) + w / 2, cy: parseFloat(d.style.top) + w / 2, r: w / 2,
          place: st.place[d.dataset.id], border: cs.borderTopWidth, borderColour: cs.borderTopColor,
          labTop: lab ? parseFloat(lab.style.top) : null, labPx: lab ? parseFloat(getComputedStyle(lab).fontSize) : null,
          labShadow: lab ? getComputedStyle(lab).textShadow : '' };
      });
      return { box, field: { x: f[0], y: f[1], w: f[2], h: f[3] }, dots, geo: CMTacticsScreen.pitchGeometry(box.w, box.h) };
    });
    const r = await read();
    const f = r.field, B = r.box;
    await page.screenshot({ path: path.join(shots, 'ours-1412.png') });

    // P1: one scale for both axes, centred, margin 80 of 750 on the tight side
    near(f.w / f.h, 750 / 1100, 2 / f.h, 'field width / height');
    near(f.x, B.w - f.x - f.w, 1, 'left and right margins');
    near(f.y, B.h - f.y - f.h, 1, 'top and bottom margins');
    const s = Math.min(B.w / 910, B.h / 1260);
    near(Math.min(f.x, f.y), Math.trunc(80 * s), 1.01, 'margin on the tight side');
    assert.ok(f.w > 0.75 * B.w || f.h > 0.8 * B.h, 'the field fills its box');
    // other boxes: same proportions, letterboxed (pure geometry in the page)
    const others = await page.evaluate(() => [[600, 400], [300, 900], [452, 624]].map(([w, h]) => ({ w, h, f: CMTacticsScreen.pitchGeometry(w, h).field })));
    for (const o of others) {
      near(o.f.w / o.f.h, 750 / 1100, 2 / o.f.h, `aspect in ${o.w}x${o.h}`);
      assert.ok(o.f.x >= 0 && o.f.y >= 0 && o.f.x + o.f.w <= o.w && o.f.y + o.f.h <= o.h, `inside ${o.w}x${o.h}`);
      near(o.f.x, o.w - o.f.x - o.f.w, 1, `centred across in ${o.w}x${o.h}`);
      near(o.f.y, o.h - o.f.y - o.f.h, 1, `centred along in ${o.w}x${o.h}`);
    }

    // P2: markings (the field rectangle is the touchlines' rectangle)
    const M = Object.fromEntries(r.geo.markings.map(m => [m.id, m]));
    const tl = M.touchlines;
    assert.deepStrictEqual([tl.x0, tl.y0, tl.x1 - tl.x0, tl.y1 - tl.y0], [f.x, f.y, f.w, f.h], 'touch and goal lines = the field');
    const W = m => m.x1 - m.x0, H = m => m.y1 - m.y0;
    for (const end of ['left', 'right']) {
      near(W(M[end + '-box']) / f.w, 0.58, 0.015, end + ' penalty area width');
      near(H(M[end + '-box']) / f.h, 0.163, 0.006, end + ' penalty area depth');
      near(W(M[end + '-six']) / f.w, 0.27, 0.012, end + ' goal area width');
      near(H(M[end + '-six']) / f.h, 0.054, 0.005, end + ' goal area depth');
      near(Math.abs(M[end + '-spot'].cy - (end === 'left' ? f.y : f.y + f.h)) / f.h, 0.108, 0.005, end + ' penalty spot');
      near(M[end + '-arc'].r, M['centre-circle'].r, 0, end + ' D arc radius = the circle\'s (10 yards)');
      const g = M[end + '-goal'];
      near(W(g) / f.w, 8 / 75, 0.01, end + ' goal width');
      assert.ok(end === 'left' ? g.y1 <= f.y && g.y0 < f.y : g.y0 >= f.y + f.h, end + ' goal outside the goal line');
      assert.ok(M[end + '-corner-top'].r >= 1, 'corner arcs');
    }
    near(2 * M['centre-circle'].r / f.w, 0.26, 0.012, 'centre circle diameter');
    near(M['centre-circle'].cy, f.y + f.h / 2, 1, 'circle on halfway');
    near(M['centre-spot'].cx, f.x + f.w / 2, 1, 'centre spot');

    // P3: pixels of the canvas (device px per logical px q)
    const px = await page.evaluate(pts => {
      const cv = document.querySelector('.cm-tac-grass'), q = cv.width / parseFloat(cv.style.width);
      const g = cv.getContext('2d');
      // brightest red in a 5 x 5 device-px window around each point
      return pts.map(([x, y]) => {
        const d = g.getImageData(Math.round(x * q) - 2, Math.round(y * q) - 2, 5, 5).data;
        let m = 0; for (let i = 0; i < d.length; i += 4) m = Math.max(m, d[i]);
        return m;
      });
    }, (() => {
      const c = M['centre-circle'], b = M['right-box'], tlm = M.touchlines;
      return [[c.cx, c.cy - c.r], [c.cx + c.r, c.cy], [c.cx, c.cy - c.r / 2], [c.cx + c.r / 2, c.cy - 4],
        [b.x0, (b.y0 + b.y1) / 2], [(b.x0 + b.x1) / 2, b.y0], [tlm.x0, (tlm.y0 + tlm.y1) >> 1], [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2 + 6],
        [f.x + f.w * 0.3, f.y + f.h * 0.3]];
    })());
    const [cTop, cRight, cIn, cIn2, boxSide, boxTop, touch, boxIn, grassPt] = px;
    for (const [v, w] of [[cTop, 'circle top'], [cRight, 'circle right'], [boxSide, 'penalty area side'], [boxTop, 'penalty area line'], [touch, 'touchline']]) {
      assert.ok(v > 170, `${w} is a line (${v})`);
    }
    for (const [v, w] of [[cIn, 'inside the circle'], [cIn2, 'inside the circle (2)'], [boxIn, 'inside the area'], [grassPt, 'open grass']]) {
      assert.ok(v < 150, `${w} is grass (${v})`);
    }

    // P4: 4-4-2 dots against the original's
    const fx = d => (d.cx - f.x) / f.w, fy = d => (d.cy - f.y) / f.h;
    const byRow = rw => r.dots.filter(d => d.place.row === rw).sort((a, b) => a.cx - b.cx);
    const keeper = byRow(-1);
    assert.strictEqual(keeper.length, 1);
    near(fx(keeper[0]), ORIGINAL_442.keeper.x, 0.01, 'keeper x'); near(fy(keeper[0]), ORIGINAL_442.keeper.y, 0.01, 'keeper on his goal line');
    const lines = r.dots.filter(d => d.place.row >= 0);
    const rows = [...new Set(lines.map(d => d.place.row))].sort((a, b) => a - b);
    assert.strictEqual(rows.length, 3, 'three lines');
    const want = [ORIGINAL_442.backs, ORIGINAL_442.mids, ORIGINAL_442.forwards];
    rows.forEach((rw, i) => {
      const ds = byRow(rw);
      assert.strictEqual(ds.length, want[i].x.length, 'line ' + i);
      ds.forEach((d, j) => { near(fy(d), want[i].y, 0.01, `line ${i} y`); near(fx(d), want[i].x[j], 0.01, `line ${i} dot ${j} x`); });
    });
    for (const d of r.dots) {
      near(d.r / f.w, 19 / 508, 0.004, 'dot radius (19 of 508 device px)');
      assert.strictEqual(d.border, '2px', 'a 2 px rim');
      if (d.place.row >= 0) assert.strictEqual(d.borderColour, 'rgb(255, 255, 255)', 'white rim');
      // prof/033: the name's top about 26 device px below the dot centre (field 508)
      near((d.labTop - d.cy) / f.w, 26 / 508, 0.008, 'name under the dot');
      assert.strictEqual(d.labPx, 9);
      assert.match(d.labShadow, /rgb\(0, 0, 0\)/, 'a dark edge');
    }

    // P5: drag a midfielder (row 3, leftmost) one row up (row 4) and drop
    const mid = byRow(3)[0];
    const target = { col: mid.place.col, row: 4 };
    const pts = await page.evaluate(([id, tg]) => {
      const turf = document.querySelector('.cm-tac-turf'), b = turf.getBoundingClientRect(), k = b.width / parseFloat(turf.style.width);
      const d = turf.querySelector(`.cm-tac-dot[data-id="${id}"]`).getBoundingClientRect();
      const f = turf.dataset.field.split(',').map(Number);
      return { from: { x: d.left + d.width / 2, y: d.top + d.height / 2 },
        to: { x: b.left + (f[0] + f[2] * CMTacticsScreen.colX(tg.col)) * k, y: b.top + (f[1] + f[3] * CMTacticsScreen.ROW_Y[tg.row]) * k } };
    }, [mid.id, target]);
    await page.mouse.move(pts.from.x, pts.from.y);
    await page.mouse.down();
    await page.mouse.move((pts.from.x + pts.to.x) / 2, (pts.from.y + pts.to.y) / 2, { steps: 4 });
    const grid = await page.evaluate(() => document.querySelectorAll('.cm-tac-slot').length);
    await page.screenshot({ path: path.join(shots, 'ours-drag.png') });
    await page.mouse.move(pts.to.x + 3, pts.to.y - 2, { steps: 4 });
    await page.mouse.up();
    assert.strictEqual(grid, 42, 'the slot grid while dragging (7 x 6)');
    const r2 = await read();
    const moved = r2.dots.find(d => d.id === mid.id);
    assert.deepStrictEqual(moved.place, target, 'the player took the slot');
    near(fy(moved), (await page.evaluate(() => CMTacticsScreen.ROW_Y[4])), 0.005, 'the dot sits on the new slot');
    assert.deepStrictEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
});
