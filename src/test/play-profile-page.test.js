// P6-PROF: the player profile on the built play page against the original's
// (copy/web-ref/index.md §17; CM_BROWSER=1; dist/cm0304-play.html). FA Cup
// pair 40, the human away, seeds 115,202 (the match of play-flow-page).
// Steps and what is checked:
//   1 the pre-match tactics screen: a name's hover box ("Select to view
//     <name>'s profile", .ltf), a click opens the profile over the screen:
//     title "<No>. <Name> (<Club>)", four tabs with only Profile usable,
//     three boxes with the values the archive gives; the back arrow
//     returns to the tactics screen with its edit kept
//   2 during play, the Player Ratings panel: a click on an opponent's name
//     pauses the match at once and opens his profile (three tabs, no Form);
//     "Back To Match": paused, Overview
//   3 our own player from the panel (paused): four tabs; the back arrow
//     returns to the match screen as it was (the page is not left)
//   4 (§17 030-032) our Tactics clicked while paused in open play:
//     "Waiting", nothing opens; Play: the screen opens at the next stop,
//     paused; clicked again there: it opens at once
// Screenshots .playwright-mcp/prof/.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const PAGE = process.env.CM_PLAY_PAGE ? path.resolve(process.env.CM_PLAY_PAGE) : path.join(ROOT, 'dist', 'cm0304-play.html');
const GROUP = 'chelsea-20221231/466', PAIR = 40, SEEDS = [115, 202];
const skip = (process.env.CM_BROWSER !== '1' && 'set CM_BROWSER=1') ||
  (!fs.existsSync(PAGE) && 'dist/cm0304-play.html missing (python3 -I src/build_pages.py --play)');

test('play page: the player profile in the match (entry points, look, data, pausing, back) and Waiting while paused in open play', { skip, timeout: 1200000 }, async t => {
  const { playwright, launch, serve } = require('./browser-kit.js');
  const pw = playwright();
  if (!pw) { t.skip('Playwright not found'); return; }
  const shots = path.join(ROOT, '.playwright-mcp', 'prof');
  fs.mkdirSync(shots, { recursive: true });
  const server = await serve(path.dirname(PAGE));
  const browser = await launch(pw);
  const rep = {};
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    const shot = name => page.screenshot({ path: path.join(shots, name + '.png') });
    await page.goto(`http://127.0.0.1:${server.address().port}/${path.basename(PAGE)}?seeds=${SEEDS.join(',')}&rate=200`);
    await page.waitForFunction(() => window.cmPlay && cmPlay.start, null, { timeout: 60000 });
    await page.evaluate(([key, k]) => {
      const g = CM_PLAY_POOL.groups.find(x => x.key === key), p = g.pairs[k], st = cmPlay.start;
      st.choose(st.clubs.find(c => c.group === g.key && c.id === p[0]).key);
      st.choose(st.clubs.find(c => c.group === g.key && c.id === p[1]).key);
      st.setSide(1); st.go();
    }, [GROUP, PAIR]);
    await page.waitForSelector('.cm-tac', { timeout: 90000 });
    await page.evaluate(() => { window.__samePage = 1; });
    const T = (k, v) => page.evaluate(([k, v]) => CMPlayText.t(k, v), [k, v]);
    const navLabel = () => page.$eval('[data-id="mtpl"] button .lbl', e => e.textContent);
    const tabNow = () => page.evaluate(() => { const x = document.querySelector('.cm-panel-body') && document.querySelector('.cm-tabs .cm-tab[aria-selected="true"]'); return x ? x.dataset.panel : null; });
    // what the open profile shows, and what the archive record gives for him
    const profNow = () => page.evaluate(() => {
      const h = document.querySelector('.cm-prof');
      if (!h) return null;
      const p = cmPlay.profile;
      const s = Number(h.dataset.side), id = [...document.querySelectorAll('.cm-prof-h1')].map(e => e.textContent)[0];
      const boxes = [...h.querySelectorAll('.cm-tbox')].map(b => ({ group: b.dataset.group, rows: [...b.querySelectorAll('.cm-row[data-attr]')].map(r => [Number(r.dataset.attr), r.dataset.value]) }));
      const tabs = [...h.querySelectorAll('.cm-prof-tabs .cm-tab')].map(b => ({ name: b.dataset.tab, on: b.getAttribute('aria-disabled') !== 'true' }));
      return { side: s, from: h.dataset.from, title: id, boxes, tabs, noData: h.dataset.noData === '1', hasApi: !!p };
    });
    const expectValues = (side, personId) => page.evaluate(([side, personId]) => {
      const p = cmPlay.driver.teams[side].squad.find(x => x.id === personId);
      const r = cmPlay.profiles[side].get(p.uid);
      return r ? CMProfileScreen.displayValues(r.attrs, r.ca) : null;
    }, [side, personId]);
    const checkBoxes = (pr, values) => {
      for (const b of pr.boxes) for (const [d, v] of b.rows) if (d < 42) assert.strictEqual(v, values[d] < 1 ? '-' : String(values[d]), 'row ' + d);
    };

    // 1. the pre-match tactics screen: hover, click, back arrow
    const rows = await page.$$eval('.cm-tac-row', rs => rs.map(r => r.dataset.id));
    // an edit first (the first bench man for the third starter)
    await page.evaluate(([a, b]) => { cmPlay.lastModel.drop(a, b); cmPlay.tactics.rebuild(); }, [rows[11], rows[2]]);
    assert.ok(await page.evaluate(() => cmPlay.lastModel.modified()), 'an edit made');
    const who = await page.evaluate(id => { const p = cmPlay.driver.teams[1].squad.find(x => x.id === id); return { id, num: p.num, name: p.name }; }, rows[4]);
    const cell = page.locator(`.cm-tac-row[data-id="${who.id}"] .cm-prof-link`);
    await cell.hover();
    await page.waitForTimeout(150);
    const tip = await page.$eval('.cm-prof-tip', e => e.textContent);
    rep.tacTip = tip;
    assert.strictEqual(tip, await T('prof_hint', { person: who.name }));
    assert.ok(tip.includes(who.name) && !tip.includes('<%'), 'the .ltf line with the name');
    await shot('101-tac-hover');
    await cell.click();
    await page.waitForSelector('.cm-prof');
    let pr = await profNow();
    rep.fromTactics = pr;
    const short = await page.evaluate(() => cmPlay.driver.teams[1].short);
    assert.strictEqual(pr.from, 'tactics');
    assert.strictEqual(pr.title, `${who.num}. ${who.name} (${short})`);
    assert.deepStrictEqual(pr.tabs.map(x => x.on), [true, false, false, false], 'own player: Profile, Information, Form, History; only Profile has data');
    assert.ok(!pr.noData, 'the archive has his record');
    assert.deepStrictEqual(pr.boxes.map(b => b.group), ['technical', 'mental', 'physical']);
    assert.deepStrictEqual(pr.boxes.map(b => b.rows.length), [12, 12, 10]);
    checkBoxes(pr, await expectValues(1, who.id));
    assert.strictEqual(await page.$eval('.cm-tac', e => getComputedStyle(e).visibility), 'hidden', 'the tactics screen under it');
    await shot('102-tac-profile');
    await page.click('[data-id="prev"] button');
    await page.waitForFunction(() => !document.querySelector('.cm-prof'));
    assert.strictEqual(await page.evaluate(() => window.__samePage), 1, 'the page was not left');
    assert.ok(await page.evaluate(() => !!cmPlay.tactics && cmPlay.lastModel.modified()), 'back on the tactics screen, the edit kept');
    assert.strictEqual(await page.$eval('.cm-tac', e => getComputedStyle(e).visibility), 'visible');
    assert.ok((await page.$eval('.cm-tac-h2', e => e.textContent)).includes(await T('Modified')));
    await shot('103-tac-back');
    // the edit undone, the screen left
    await page.evaluate(() => { cmPlay.tactics.action('uchc'); cmPlay.tactics.action('cocc'); });
    await page.waitForFunction(() => cmPlay.driver && !cmPlay.tactics && !document.querySelector('.cm-play-loading'), null, { timeout: 90000 });

    // 2. during play: an opponent's name in Player Ratings
    await page.evaluate(() => cmPlay.driver.play());
    await page.waitForFunction(() => cmPlay.driver.state.time > 300 && !cmPlay.tactics, null, { timeout: 120000 });
    await page.click('.cm-tab[data-panel="bmts"]');
    await page.waitForSelector('.cm-panel-bmts .cm-prof-link[data-side="0"]');
    const opp = await page.evaluate(() => {
      const c = document.querySelector('.cm-panel-bmts .cm-prof-link[data-side="0"]');
      const wasRunning = cmPlay.driver.state.running;
      const id = c.dataset.person;
      c.click();
      return { wasRunning, running: cmPlay.driver.state.running, id, open: !!document.querySelector('.cm-prof') };
    });
    rep.opponent = opp;
    assert.ok(opp.wasRunning, 'the ball in play');
    assert.strictEqual(opp.running, false, 'paused at once');
    assert.ok(opp.open);
    pr = await profNow();
    assert.strictEqual(pr.from, 'match');
    assert.deepStrictEqual(pr.tabs.map(x => x.name), ['Profile', 'Information', 'History'], 'the opponent\'s: no Form');
    checkBoxes(pr, await expectValues(0, opp.id));
    assert.strictEqual(await navLabel(), await T('Back To Match'));
    assert.ok(await page.evaluate(() => cmPlay.flow.includes('profile:paused')));
    await shot('104-opp-profile');
    await page.waitForTimeout(400);
    assert.strictEqual(await page.evaluate(() => cmPlay.driver.state.running), false, 'still paused');
    await page.click('[data-id="mtpl"] button');
    await page.waitForFunction(() => !document.querySelector('.cm-prof'));
    await page.waitForTimeout(200);
    assert.strictEqual(await page.evaluate(() => cmPlay.driver.state.running), false, 'Back To Match: paused');
    assert.strictEqual(await tabNow(), 'bmin', 'on the Overview');
    assert.notStrictEqual(await navLabel(), await T('Back To Match'));
    assert.deepStrictEqual((await page.evaluate(() => cmPlay.flow.slice(-2))), ['profile:match:match', 'back:paused']);
    await shot('105-back-to-match');

    // 3. our own player from the panel, paused: four tabs; the back arrow
    await page.click('.cm-tab[data-panel="bmts"]');
    const own = page.locator('.cm-panel-bmts .cm-prof-link[data-side="1"]').nth(1);
    await own.hover();
    await page.waitForTimeout(150);
    rep.ratingsTip = await page.$eval('.cm-prof-tip', e => e.textContent);
    assert.ok(rep.ratingsTip.length > 0);
    await shot('106-ratings-hover');
    await own.click();
    await page.waitForSelector('.cm-prof');
    pr = await profNow();
    rep.own = pr;
    assert.deepStrictEqual(pr.tabs.map(x => x.name), ['Profile', 'Information', 'Form', 'History']);
    assert.ok(await page.$('.cm-prof-train'), 'own player: the training tick box (greyed)');
    await shot('107-own-profile');
    await page.click('[data-id="prev"] button');
    await page.waitForFunction(() => !document.querySelector('.cm-prof'));
    assert.strictEqual(await page.evaluate(() => window.__samePage), 1, 'the page was not left');
    assert.strictEqual(await tabNow(), 'bmts', 'back to the match screen as it was');
    assert.strictEqual(await page.evaluate(() => cmPlay.driver.state.running), false);

    // 4. our Tactics while paused in open play: Waiting until Play
    const tb = await page.evaluate(() => [...document.querySelectorAll('[data-id="acts"] button')].map((b, i) => [i, b.textContent])
      .filter(x => /战术|Tactics/.test(x[1])).map(x => x[0]));
    let paused = null;
    for (let k = 0; k < 20 && !paused; k++) {
      await page.evaluate(() => cmPlay.driver.play());
      await page.waitForFunction(() => cmPlay.driver.pacing.inPlay() === true || cmPlay.tactics, null, { timeout: 120000, polling: 50 });
      if (await page.evaluate(() => !!cmPlay.tactics)) {
        // a stop that opened the screen by itself: leave it
        await page.evaluate(() => cmPlay.tactics.action('cocc'));
        await page.waitForTimeout(200);
        await page.evaluate(() => { const b = [...document.querySelectorAll('.cm-tac-dialog .cm-btn')]; if (b.length) b[b.length - 1].click(); });
        await page.waitForFunction(() => !cmPlay.tactics && !document.querySelector('.cm-tac-busy'), null, { timeout: 120000 });
        continue;
      }
      await page.waitForTimeout(400);
      paused = await page.evaluate(i => {
        const d = cmPlay.driver;
        if (!d.state.running || d.pacing.inPlay() !== true) return null;
        d.pause();
        if (d.pacing.inPlay() !== true) return null;
        const b = document.querySelectorAll('[data-id="acts"] button')[i];
        b.click();
        return { label: b.querySelector('.lbl').textContent, tactics: !!cmPlay.tactics, flow: cmPlay.flow.slice(-1)[0], time: d.state.time };
      }, tb[1]);
    }
    rep.pausedClick = paused;
    assert.ok(paused, 'paused in open play');
    assert.strictEqual(paused.label, await T('Waiting'));
    assert.strictEqual(paused.tactics, false);
    assert.strictEqual(paused.flow, 'waiting:paused');
    await page.waitForTimeout(1500);
    assert.strictEqual(await page.evaluate(() => !!cmPlay.tactics || cmPlay.driver.state.running), false, 'nothing opens, still paused');
    await shot('108-paused-waiting');
    await page.evaluate(() => cmPlay.driver.play());
    await page.waitForFunction(() => cmPlay.tactics, null, { timeout: 300000, polling: 100 });
    await page.waitForTimeout(300);
    assert.strictEqual(await page.evaluate(() => cmPlay.driver.state.running), false, 'opened at the stop, paused');
    await shot('109-opened-at-stop');
    // the profile's Condition is the tactics screen's (the held state's at
    // the stop), not the replay's person value of the frame shown: the two
    // differ when the engine is held at a stop beyond the frame on screen
    // (a dead ball that does not halt). The person value is set apart here
    // to make that case certain.
    const cond = await page.evaluate(() => {
      const row = [...document.querySelectorAll('.cm-tac-row')].find(r => r.dataset.on === '1' && r.querySelector('.cond').textContent);
      const p = cmPlay.driver.teams[cmPlay.driver.commands.held.side].squad.find(x => x.id === row.dataset.id);
      const was = p.condition;
      p.condition = was === 3 ? 4 : 3;
      return { id: row.dataset.id, tac: row.querySelector('.cond').textContent, was, set: p.condition };
    });
    await page.click(`.cm-tac-row[data-id="${cond.id}"] .cm-prof-link`);
    await page.waitForSelector('.cm-prof');
    cond.prof = await page.$eval('.cm-prof .cm-row[data-attr="254"]', r => r.dataset.value);
    rep.condition = cond;
    assert.strictEqual(cond.prof + '%', cond.tac, 'Condition as the tactics screen shows it');
    assert.notStrictEqual(cond.prof, String(cond.set));
    await page.click('[data-id="prev"] button');
    await page.waitForFunction(() => !document.querySelector('.cm-prof') && cmPlay.tactics);
    await page.evaluate(c => { cmPlay.driver.teams[cmPlay.driver.commands.held.side].squad.find(x => x.id === c.id).condition = c.was; }, cond);
    await page.evaluate(() => cmPlay.tactics.action('cocc'));
    await page.waitForTimeout(200);
    await page.evaluate(() => { const b = [...document.querySelectorAll('.cm-tac-dialog .cm-btn')]; if (b.length) b[b.length - 1].click(); });
    await page.waitForFunction(() => !cmPlay.tactics && !document.querySelector('.cm-tac-busy'), null, { timeout: 120000 });
    // at the stop (paused there): at once, no Waiting
    const again = await page.evaluate(i => { const b = document.querySelectorAll('[data-id="acts"] button')[i]; const n = cmPlay.flow.length; b.click();
      return { label: b.querySelector('.lbl').textContent, waited: cmPlay.flow.slice(n).includes('waiting:paused') }; }, tb[1]);
    rep.again = again;
    assert.strictEqual(again.waited, false, 'no Waiting at a stop');
    await page.waitForFunction(() => cmPlay.tactics, null, { timeout: 120000 });
    await shot('110-at-stop-at-once');
    assert.deepStrictEqual(errors, [], 'console errors');
  } finally {
    fs.writeFileSync(path.join(shots, 'report.json'), JSON.stringify(rep, null, 1));
    await browser.close(); server.close();
  }
});
