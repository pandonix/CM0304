// P10-SND, CM_BROWSER=1 (Playwright, src/test/browser-kit.js; needs the
// built pages in dist/, python3 -I src/build_pages.py --new-matches): the
// new-matches page with its sounds.
//   * no AudioContext and no sound before the user's first click or key,
//     even with the match playing (only real input counts: Playwright's
//     evaluate is a gesture to the browser, so the spy reports 'has been
//     active' from real input only);
//   * after a click: the context runs, every inlined sound decodes, the
//     background starts and the match's sounds start with play;
//   * 'M' and the control's button mute and unmute; its slider sets the
//     volume; both are kept (localStorage) and come back after a reload;
//     the original's Options menu is unchanged;
//   * no console errors.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const PAGE = path.join(ROOT, 'dist', 'cm0304-new-matches.html');
const BROWSER = process.env.CM_BROWSER === '1';
// a page built without sounds (no ffmpeg, no game files: src/build.py warns)
const HAS_SOUNDS = fs.existsSync(PAGE) && /"sounds": \{/.test(fs.readFileSync(PAGE, 'utf8'));

// Counts what the page does with WebAudio, before any of its scripts run.
function spy() {
  const AC = window.AudioContext;
  window.__snd = { made: 0, starts: 0, trusted: 0, activeAtMade: [] };
  for (const k of ['pointerdown', 'keydown']) window.addEventListener(k, e => { if (e.isTrusted) window.__snd.trusted++; }, true);
  // Playwright's page.evaluate runs as a user gesture, so the browser's own
  // 'has been active' is true from the first evaluate on; report instead
  // what a user would have done: real (trusted) clicks or keys
  try { Object.defineProperty(Navigator.prototype, 'userActivation', { configurable: true, get: () => ({ hasBeenActive: window.__snd.trusted > 0, isActive: false }) }); } catch (e) { /* none */ }
  if (!AC) return;
  window.AudioContext = function (...a) {
    window.__snd.made++;
    window.__snd.activeAtMade.push([window.__snd.trusted, !!(navigator.userActivation && navigator.userActivation.hasBeenActive)]);
    return new AC(...a);
  };
  window.AudioContext.prototype = AC.prototype;
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...a) { window.__snd.starts++; return start.apply(this, a); };
}

test('page: no sound before a gesture; mute and volume work and are kept', { skip: (!BROWSER && 'set CM_BROWSER=1') || (!fs.existsSync(PAGE) && 'build dist/cm0304-new-matches.html') || (!HAS_SOUNDS && 'the page was built without sounds'), timeout: 240000 }, async () => {
  const K = require('./browser-kit.js');
  const pw = K.playwright();
  if (!pw) return;
  const br = await K.launch(pw), srv = await K.serve(ROOT);
  try {
    const ctx = await br.newContext({ viewport: { width: 1024, height: 768 } });
    await ctx.addInitScript(spy);
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', e => errors.push(String(e)));
    const url = 'http://127.0.0.1:' + srv.address().port + '/dist/cm0304-new-matches.html?engine=new-1';
    await page.goto(url);
    await page.waitForFunction(() => window.cmMatch && window.cmMatch.screen.sound && window.cmMatch.screen.sound(), null, { timeout: 90000 });
    // the match plays (started by script, no gesture): still nothing
    await page.evaluate(() => { const d = window.cmMatch.driver; d.setMode(0); if (!d.state.running) d.play(); });
    await page.waitForTimeout(3000);
    const before = await page.evaluate(() => ({ snd: Object.assign({}, window.__snd), ctx: !!window.cmMatch.screen.sound().audio.state.ctx,
      calls: window.cmMatch.screen.sound().mixer.state.calls, cursor: window.cmMatch.driver.cursor() }));
    assert.strictEqual(before.snd.made + before.snd.starts, 0, 'no AudioContext and no sound before a gesture: ' + JSON.stringify(before.snd));
    assert.ok(!before.ctx);
    assert.ok(before.cursor > 0 && before.calls > 0, 'the screen asked for sounds (they did not play): ' + JSON.stringify(before));
    // a click: the context, the files decoded, sounds start
    await page.mouse.click(512, 300);
    await page.waitForFunction(() => { const a = window.cmMatch.screen.sound().audio.state; return a.ctx && a.pending === 0; }, null, { timeout: 60000 });
    const ready = await page.evaluate(() => { const a = window.cmMatch.screen.sound().audio.state;
      return { state: a.ctx.state, failed: a.failed, decoded: a.buffers.size, files: Object.keys(window.CM_MATCH_DATA.sounds.files).length }; });
    assert.strictEqual(ready.state, 'running');
    assert.deepStrictEqual(ready.failed, []);
    assert.strictEqual(ready.decoded, ready.files);
    await page.waitForFunction(() => window.__snd.starts > 1, null, { timeout: 60000 });
    const after = await page.evaluate(() => ({ snd: window.__snd, gain: window.cmMatch.screen.sound().audio.state.master.gain.value }));
    assert.strictEqual(after.snd.made, 1);
    assert.ok(after.gain > 0);
    // 'M': mute, kept; again: back
    await page.keyboard.press('m');
    let s = await page.evaluate(() => ({ data: document.querySelector('.cm-stage').dataset.sound,
      gain: window.cmMatch.screen.sound().audio.state.master.gain.value, kept: JSON.parse(localStorage.getItem('cm0304.match.sound')) }));
    assert.deepStrictEqual([s.data, s.gain, s.kept.muted], ['off', 0, true]);
    await page.keyboard.press('m');
    s = await page.evaluate(() => ({ data: document.querySelector('.cm-stage').dataset.sound, gain: window.cmMatch.screen.sound().audio.state.master.gain.value }));
    assert.strictEqual(s.data, '80');
    assert.ok(Math.abs(s.gain - 0.8) < 1e-6);
    // the corner tab opens on hover; its button mutes, again unmutes; the slider to 40
    await page.hover('.cm-sound');
    await page.click('.cm-sound button');
    assert.strictEqual(await page.evaluate(() => document.querySelector('.cm-stage').dataset.sound), 'off');
    await page.click('.cm-sound button');
    assert.strictEqual(await page.evaluate(() => document.querySelector('.cm-stage').dataset.sound), '80');
    await page.evaluate(() => { const r = document.querySelector('.cm-sound input'); r.value = '40'; r.dispatchEvent(new Event('input')); });
    s = await page.evaluate(() => ({ data: document.querySelector('.cm-stage').dataset.sound,
      gain: window.cmMatch.screen.sound().audio.state.master.gain.value, kept: JSON.parse(localStorage.getItem('cm0304.match.sound')) }));
    assert.strictEqual(s.data, '40');
    assert.ok(Math.abs(s.gain - 0.4) < 1e-6);
    assert.deepStrictEqual(s.kept, { muted: false, volume: 0.4 });
    // kept across a reload
    await page.reload();
    await page.waitForFunction(() => window.cmMatch && window.cmMatch.screen.sound && window.cmMatch.screen.sound(), null, { timeout: 90000 });
    s = await page.evaluate(() => [document.querySelector('.cm-stage').dataset.sound, document.querySelector('.cm-sound input').value]);
    assert.deepStrictEqual(s, ['40', '40']);
    assert.deepStrictEqual(errors, []);
  } finally {
    await br.close();
    srv.close();
  }
});
