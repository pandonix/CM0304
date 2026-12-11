// P4-W1: web scaling of the match screen (CMLayout.screenScale; its use in
// src/ui/match-screen.js build and src/ui/picker.js; docs/ui-notes.md §10).
//
// Node: the scale rule on the desktop sizes the plan names, the minimum, and
// the logical size covering the window.
// Browser (CM_BROWSER=1): the dev page with the engine at 800 x 600 up to
// 2560 x 1440, pixel ratio 1 and 2: the stage scaled to cover the window,
// the logical layout the same as at 1024 x 768, canvases drawn at logical
// size x scale x pixel ratio, the renderer laid out at the logical size, no
// clipped text in any panel, no page errors. Screenshots copy/ui-qa/w1/.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../ui/layout.js');

const ROOT = path.resolve(__dirname, '../..');

test('screenScale: logical size at least 1024 x 768, equal on one axis; uniform scale to the window', () => {
  const want = {
    '1024x768': [1, 1024, 768],
    '800x600': [0.78125, 1024, 768],        // the original's 800 x 600 picture: the 1024 layout shrunk
    '1280x720': [0.9375, 1366, 768],
    '1366x768': [1, 1366, 768],
    '1440x900': [1.171875, 1229, 768],
    '1920x1080': [1.40625, 1366, 768],
    '2560x1440': [1.875, 1366, 768],
    '1024x1366': [1, 1024, 1366],           // narrower than 4:3: width is the bound
    '1600x1200': [1.5625, 1024, 768],
    '300x200': [0.5, 1024, 768],            // the minimum scale
  };
  for (const k in want) {
    const [w, h] = k.split('x').map(Number);
    const r = L.screenScale(w, h);
    assert.deepStrictEqual([r.scale, r.w, r.h], want[k], k);
  }
  assert.deepStrictEqual(L.screenScale(0, 0), { scale: 1, w: 1024, h: 768 });
  assert.strictEqual(L.screenScale(200, 150, { minScale: 0.1 }).scale, 0.1953125);   // above the given minimum
  assert.strictEqual(L.screenScale(80, 60, { minScale: 0.1 }).scale, 0.1);
  // The scaled logical screen covers the window and passes it by less than one scaled pixel.
  for (let w = 640; w <= 3840; w += 37) {
    for (let h = 480; h <= 2160; h += 41) {
      const r = L.screenScale(w, h);
      assert.ok(r.w >= 1024 && r.h >= 768, `${w}x${h}`);
      assert.ok(r.w === 1024 || r.h === 768, `${w}x${h} touches the base on one axis`);
      if (r.scale > 0.5) {
        assert.ok(r.w * r.scale >= w - 1e-6 && r.h * r.scale >= h - 1e-6, `${w}x${h} covered`);
        assert.ok(r.w * r.scale < w + r.scale && r.h * r.scale < h + r.scale, `${w}x${h} at most one pixel past`);
      }
    }
  }
});

// -- the page (CM_BROWSER=1) ------------------------------------------------------------
const browserSkip = (!process.env.CM_BROWSER ? 'set CM_BROWSER=1 to run the page check' : false)
  || (!fs.existsSync(path.join(ROOT, 'copy/engine-worlds/222-1051.js')) ? 'copy/engine-worlds/222-1051.js missing' : false)
  || (!fs.existsSync(path.join(ROOT, 'copy/ui-build/engine-core.js')) ? 'copy/ui-build/engine-core.js missing (run python3 -I src/build.py)' : false);

test('the page: scaled stage, sharp canvases, same logical layout, no clipped text from 800 x 600 to 2560 x 1440 at pixel ratio 1 and 2',
  { skip: browserSkip, timeout: 900000 }, async t => {
    const { playwright, launch, serve } = require('./browser-kit.js');
    const pw = playwright();
    if (!pw) { t.skip('Playwright not found'); return; }
    const shots = path.join(ROOT, 'copy/ui-qa/w1');
    fs.mkdirSync(shots, { recursive: true });
    const server = await serve(ROOT);
    const browser = await launch(pw);
    t.after(async () => { await browser.close(); server.close(); });
    const url = `http://127.0.0.1:${server.address().port}/src/index.html?engine=222-1051&autoplay=0`;
    const PANELS = ['hilg', 'bmin', 'mtst', 'mazp', 'bmts', 'hfms', 'mlsp', 'mtrp'];
    const SIZES = [[800, 600], [1024, 768], [1280, 720], [1366, 768], [1440, 900], [1920, 1080], [2560, 1440]];

    // Text whose content is wider than its box (ellipsis or cut), in visible elements.
    const probe = () => {
      const clipped = [];
      for (const e of document.querySelectorAll('.lbl, .cm-cell, .cm-cell > span, .cm-tbox-title, .cm-tab, .cm-hfts')) {
        if (!e.offsetParent || !e.textContent.trim()) continue;
        if (e.scrollWidth > e.clientWidth + 1) clipped.push(e.textContent.trim().slice(0, 30));
      }
      const st = document.querySelector('.cm-stage'), r = st.getBoundingClientRect();
      const c = document.querySelector('.cm-pitch');
      const rs = window.cmMatch.screen;
      const lay = rs.layout();
      return {
        clipped, scale: rs.scale(), logical: [lay.W, lay.H], stage: [r.width, r.height], win: [innerWidth, innerHeight],
        transform: st.style.transform,
        canvas: c && c.offsetParent ? { w: c.width, h: c.height, cw: c.offsetWidth, ch: c.offsetHeight, x: c.getBoundingClientRect().x, y: c.getBoundingClientRect().y } : null,
        mttl: document.querySelector('[data-id="mttl"]').getBoundingClientRect().toJSON(),
      };
    };
    const at1024 = {};
    for (const dpr of [1, 2]) {
      for (const [w, h] of SIZES) {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
        const page = await ctx.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push(String(e)));
        page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
        await page.goto(url);
        await page.waitForFunction(() => window.cmMatch && window.cmMatch.driver && window.cmMatch.driver.engine, null, { timeout: 60000 });
        const fit = L.screenScale(w, h);
        const tag = `${w}x${h}@${dpr}`;
        for (const pn of PANELS) {
          await page.evaluate(p => window.cmMatch.screen.selectPanel(p, false), pn);
          await page.waitForTimeout(pn === 'hilg' || pn === 'mazp' ? 800 : 250);
          const r = await page.evaluate(probe);
          assert.deepStrictEqual(r.clipped, [], `${tag} ${pn}: clipped text`);
          assert.strictEqual(r.scale, fit.scale, tag);
          assert.deepStrictEqual(r.logical, [fit.w, fit.h], tag);
          // (the style serialises the factor to 6 digits)
          if (fit.scale === 1) assert.strictEqual(r.transform, '', tag);
          else assert.ok(Math.abs(parseFloat(r.transform.slice(6)) - fit.scale) < 1e-5, `${tag} ${r.transform}`);
          // the stage covers the window and passes it by under one scaled pixel
          assert.ok(r.stage[0] >= w - 0.01 && r.stage[0] < w + fit.scale + 0.01, `${tag} stage width ${r.stage[0]}`);
          assert.ok(r.stage[1] >= h - 0.01 && r.stage[1] < h + fit.scale + 0.01, `${tag} stage height ${r.stage[1]}`);
          if (pn === 'hilg') {
            // the pitch canvas: backing store = logical size x scale x pixel ratio
            const k = fit.scale * dpr;
            assert.ok(r.canvas, tag);
            assert.strictEqual(r.canvas.w, Math.round(r.canvas.cw * k), `${tag} canvas width`);
            assert.strictEqual(r.canvas.h, Math.round(r.canvas.ch * k), `${tag} canvas height`);
            // the renderer lays the pitch out at the logical size (dots and labels scale with it)
            const rl = await page.evaluate(() => { const v = document.querySelector('.cm-pitch'); return [v.offsetWidth, v.offsetHeight]; });
            assert.deepStrictEqual(rl, [r.canvas.cw, r.canvas.ch], tag);
            // same logical layout as 1024 x 768 when the logical size is 1024 x 768
            if (fit.w === 1024 && fit.h === 768) {
              if (!at1024[dpr]) at1024[dpr] = r;
              else {
                const b = at1024[dpr], s = fit.scale / b.scale;
                assert.ok(Math.abs(r.canvas.x - b.canvas.x * s) < 0.01 && Math.abs(r.canvas.y - b.canvas.y * s) < 0.01, `${tag} pitch placed as at 1024 x 768`);
                assert.ok(Math.abs(r.mttl.width - b.mttl.width * s) < 0.01, `${tag} title bar as at 1024 x 768`);
              }
            }
          }
          if (pn === 'hilg' || pn === 'bmin' || pn === 'mtst') await page.screenshot({ path: path.join(shots, `${pn}-${tag}.png`) });
        }
        // the options menu opens just above its button (positions inside the scaled stage)
        await page.click('[data-id="opts"] button');
        const m = await page.evaluate(() => [document.querySelector('.cm-menu').getBoundingClientRect().bottom, document.querySelector('[data-id="opts"]').getBoundingClientRect().top]);
        assert.ok(Math.abs(m[1] - m[0] - 2 * fit.scale) < 0.01, `${tag} options menu ${m}`);
        await page.keyboard.press('Escape');
        assert.deepStrictEqual(errors, [], tag);
        await ctx.close();
      }
    }
    // The clipped-text probe itself: a tab label made too long is reported.
    const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
    await page.goto(url);
    await page.waitForFunction(() => window.cmMatch && window.cmMatch.screen, null, { timeout: 60000 });
    await page.evaluate(() => { document.querySelector('.cm-tab .lbl, .cm-tab').textContent = 'X'.repeat(80); });
    const r = await page.evaluate(probe);
    assert.ok(r.clipped.length > 0, 'probe reports a clipped label');
    await page.close();
  });
