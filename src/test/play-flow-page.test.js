// P6-FLOW: the in-match tactics flow on the built play page against the
// original's (copy/web-ref/index.md §16; CM_BROWSER=1; dist/cm0304-play.html).
// FA Cup pair 40, the human away, seeds 115,202 (the match of
// .playwright-mcp/flow/). Steps and what is checked:
//   1 Tactics during play: "Waiting", then the screen at the stop, paused
//   2 a bench man dragged on: arrows, his rating at once
//   3 Mentality ticked: the dropdown shows its first item; Attacking chosen
//   4 Confirm: "Return to match?" says only the substitution (0095c470),
//     then the question; at most 500 wide
//   5 Yes: the "Match Setup" box while the change goes in, then back paused
//     on the Overview; the ticker gets no note of ours
//   6 reopened at the next stop: the earlier sub keeps his icons, no [Modified]
//   7 the opponent's screen during play: at once, paused, no bottom buttons,
//     its tactic name; out by the left menu's button, paused, Overview
//   8 after full time our own screen is a view: no bottom buttons, nothing
//     moves, the left menu's button keeps its label
// Screenshots .playwright-mcp/flow2/.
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

test('play page: the in-match tactics flow as the original (Waiting, Return to match?, Match Setup, opponent view, full-time view)', { skip, timeout: 1500000 }, async t => {
  const { playwright, launch, serve } = require('./browser-kit.js');
  const pw = playwright();
  if (!pw) { t.skip('Playwright not found'); return; }
  const shots = path.join(ROOT, '.playwright-mcp', 'flow2');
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
    await page.evaluate(() => cmPlay.tactics.action('cocc'));
    await page.waitForFunction(() => cmPlay.driver && !cmPlay.tactics && !document.querySelector('.cm-play-loading'), null, { timeout: 90000 });
    const T = (k, v) => page.evaluate(([k, v]) => CMPlayText.t(k, v), [k, v]);
    // the two "<Team> Tactics" buttons of the info bar (by place: the label changes to Waiting)
    const tb = await page.evaluate(() => [...document.querySelectorAll('[data-id="acts"] button')].map((b, i) => [i, b.textContent])
      .filter(x => /战术|Tactics/.test(x[1])).map(x => x[0]));
    const tacBtn = s => page.locator('[data-id="acts"] button').nth(tb[s]);
    // a screen that opened by itself (a man of ours down): replace him if we
    // can, confirm, Yes
    async function leaveForced() {
      for (let k = 0; k < 6 && await page.evaluate(() => !!cmPlay.tactics); k++) {
        await page.evaluate(() => cmPlay.tactics.action('cocc'));
        await page.waitForTimeout(200);
        const n = await page.$$eval('.cm-tac .cm-tac-dialog .cm-btn', bs => bs.length);
        if (n === 2) { await page.evaluate(() => { const b = [...document.querySelectorAll('.cm-tac-dialog .cm-btn')]; b[1].click(); }); break; }
        if (n === 1) {
          await page.evaluate(() => {
            document.querySelector('.cm-tac-dialog .cm-btn').click();
            const m = cmPlay.lastModel, rows = m.state.rows;
            const hurt = rows.find(r => r.injured && m.state.place[r.id]), on = rows.find(r => r.status === 'bench' && !r.unavailable);
            if (hurt && on) { m.drop(on.id, hurt.id); cmPlay.tactics.rebuild(); }
          });
        }
      }
      await page.waitForFunction(() => !cmPlay.tactics && !document.querySelector('.cm-tac-busy'), null, { timeout: 120000 });
    }
    const tabNow = () => page.evaluate(() => { const x = document.querySelector('.cm-tab[aria-selected="true"]'); return x ? x.dataset.panel : null; });
    const subtitle = () => page.$eval('.cm-tac-h2', e => e.textContent);
    const foot = () => page.$$eval('.cm-tac-foot button', bs => bs.map(b => b.textContent));
    const navLabel = () => page.$eval('[data-id="mtpl"] button .lbl', e => e.textContent);
    const modified = await T('Modified');

    // 1. Tactics during play: Waiting, then the screen at the next stop, paused
    await page.evaluate(() => cmPlay.driver.play());
    await page.waitForFunction(() => cmPlay.driver.state.time > 600, null, { timeout: 120000 });
    // the label read in the same turn as the click (the stop may come soon after)
    const waitingLabel = await page.evaluate(i => { const b = document.querySelectorAll('[data-id="acts"] button')[i]; b.click();
      return b.querySelector('.lbl').textContent; }, tb[1]);
    rep.waitingLabel = waitingLabel;
    assert.strictEqual(waitingLabel, await T('Waiting'));
    await shot('001-waiting');
    await page.waitForFunction(() => cmPlay.tactics, null, { timeout: 300000, polling: 100 });
    await page.waitForTimeout(300);
    assert.strictEqual(await page.evaluate(() => cmPlay.driver.state.running), false, 'paused at the stop');
    assert.ok(!(await subtitle()).includes(modified));
    assert.strictEqual(await navLabel(), await T('Back To Match'));
    await shot('002-open');

    // 2. the first bench man (squad index 11) dragged onto index 9
    const ids = await page.evaluate(() => { const st = cmPlay.driver.commands.held.state; const sq = cmPlay.driver.teams[1].squad;
      const p = i => { const q = st.players.find(x => x.index === i); return sq.find(x => x.uid === q.uid); }; return [p(11), p(9)].map(x => ({ id: x.id, name: x.name })); });
    rep.sub = ids;
    const from = await page.locator(`.cm-tac-num[data-id="${ids[0].id}"]`).boundingBox();
    const to = await page.locator(`.cm-tac-row[data-id="${ids[1].id}"]`).boundingBox();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(200);
    const rowOf = id => page.$eval(`.cm-tac-row[data-id="${id}"]`, r => ({ icon: r.dataset.icon || null, rat: r.querySelector('.cm-tac-cell.rat').textContent.trim() }));
    const onRow = await rowOf(ids[0].id), offRow = await rowOf(ids[1].id);
    rep.rows = [onRow, offRow];
    assert.deepStrictEqual([onRow.icon, offRow.icon], ['sub_on', 'sub_off']);
    assert.ok(/^\d+$/.test(onRow.rat), 'the man brought on shows a rating at once');
    assert.ok((await subtitle()).includes(modified));
    await shot('003-sub');

    // 3. Team instructions: Mentality ticked shows the first item; Attacking chosen
    await page.click('[data-act="sein"]'); await page.click('.cm-menu-item[data-id="tetb"]');
    await page.click('.cm-tac-check >> nth=4');
    const ment = await page.$eval('[data-act="mtme"]', b => b.textContent.trim());
    await page.click('[data-act="mtme"]');
    const first = await page.$eval('.cm-menu-item', b => b.textContent.trim());
    rep.mentality = [ment, first];
    assert.ok(ment.startsWith(first), 'ticked: the first item');
    await page.click('.cm-menu-item[data-id="24"]');
    await shot('004-mentality');

    // 4. Confirm: the box says only the substitution, then the question
    await page.click('.cm-tac-foot [data-act="cocc"]');
    const box = await page.evaluate(() => { const d = document.querySelector('.cm-tac-dialog');
      return { lines: [...d.querySelectorAll('h2,p')].map(x => x.textContent), width: d.getBoundingClientRect().width / (document.querySelector('.cm-stage').getBoundingClientRect().width / 800) }; });
    rep.box = box;
    assert.deepStrictEqual(box.lines.map(s => s.trim()), [await T('Return to match?'), await T('ret_sub1', { persons: [ids[0].name, ids[1].name] }), '',
      await T('Do you want to keep these changes and return to the match?')]);
    assert.ok(box.width <= 500.5, 'at most 500 wide');
    await shot('005-confirm-box');

    // 5. Yes: "Match Setup" while the change goes in, then back paused on the Overview
    // (the test slows the engine's commit so the box can be photographed)
    await page.evaluate(() => { const c = cmPlay.driver.commands, f = c.commit.bind(c);
      c.commit = (...a) => new Promise(ok => setTimeout(ok, 1500)).then(() => f(...a)); });
    await page.evaluate(() => { const b = [...document.querySelectorAll('.cm-tac-dialog .cm-btn')]; b[b.length - 1].click(); });
    const busy = await page.evaluate(() => { const d = document.querySelector('.cm-tac-busy .cm-tac-dialog'); return d ? [...d.querySelectorAll('h2,p')].map(x => x.textContent) : null; });
    rep.busy = busy;
    const procLines = String(await T('Processing...\\n\\nPlease wait')).split(/\\n/);
    assert.deepStrictEqual(busy, [await T('Match Setup')].concat(procLines));
    await shot('006-processing');
    assert.ok(await page.evaluate(() => !!document.querySelector('.cm-tac')), 'the screen stays behind the box until the change is in');
    await page.waitForFunction(() => cmPlay.flow.includes('processed') && !document.querySelector('.cm-tac') && !document.querySelector('.cm-tac-busy'), null, { timeout: 120000 });
    await page.waitForTimeout(300);
    const back = await page.evaluate(() => ({ running: cmPlay.driver.state.running, commit: cmPlay.commits[0], flow: cmPlay.flow.slice(),
      note: document.querySelector('.cm-play-note-bar') ? document.querySelector('.cm-play-note-bar').textContent : null, notes: cmPlay.notes.slice() }));
    rep.back = back;
    assert.ok(back.commit && back.commit.ok, 'the change went in');
    assert.deepStrictEqual(back.flow.slice(-3), ['processing', 'processed', 'back:paused']);
    assert.strictEqual(back.running, false);
    assert.strictEqual(await tabNow(), 'bmin', 'Overview');
    assert.ok(back.notes.includes(await T('change_applied')), 'kept in the page\'s log');
    assert.notStrictEqual(back.note, await T('change_applied'), 'not on the ticker');
    await shot('007-back');

    // 6. reopened (from the paused match: at the next stop): the earlier sub
    // keeps his icons and rows, no [Modified]
    await tacBtn(1).click();
    await page.waitForFunction(() => cmPlay.tactics, null, { timeout: 300000, polling: 100 });
    await page.waitForTimeout(300);
    const again = [await rowOf(ids[0].id), await rowOf(ids[1].id)];
    rep.again = again;
    assert.deepStrictEqual(again.map(r => r.icon), ['sub_on', 'sub_off']);
    assert.ok(!(await subtitle()).includes(modified), 'no [Modified] after the confirmed change');
    await shot('008-reopen');
    await leaveForced();

    // 7. the opponent's screen during play: at once, paused, a view
    await page.evaluate(() => cmPlay.driver.play());
    await page.waitForTimeout(800);
    if (await page.evaluate(() => !!cmPlay.tactics)) { await leaveForced(); await page.evaluate(() => cmPlay.driver.play()); await page.waitForTimeout(300); }
    await tacBtn(0).click();
    assert.ok(await page.evaluate(() => !!cmPlay.tactics), 'opens at once');
    assert.strictEqual(await page.evaluate(() => cmPlay.driver.state.running), false, 'paused at once');
    await page.waitForTimeout(300);
    const opp = { foot: await foot(), nav: await navLabel(), sub: await subtitle(),
      ticker: await page.evaluate(() => { const t = document.querySelector('.cm-ticker'); return getComputedStyle(t).visibility === 'visible' ? t.textContent : null; }) };
    rep.opp = opp;
    assert.deepStrictEqual(opp.foot, [], 'no buttons in the bottom bar');
    assert.ok(opp.ticker && opp.ticker.length > 0, 'only the ticker, showing the fixture');
    assert.strictEqual(opp.nav, await T('Back To Match'));
    assert.ok(opp.sub.length > 0 && !opp.sub.includes(modified), 'the opponent\'s tactic name');
    await shot('009-opponent');
    await page.click('[data-id="mtpl"] button');
    await page.waitForFunction(() => !cmPlay.tactics, null, { timeout: 30000 });
    await page.waitForTimeout(200);
    assert.strictEqual(await page.evaluate(() => cmPlay.driver.state.running), false, 'still paused');
    assert.strictEqual(await tabNow(), 'bmin');
    await shot('010-opponent-back');

    // 8. after full time our own screen is a view
    await page.evaluate(() => cmPlay.driver.play());
    for (;;) {
      await page.waitForFunction(() => cmPlay.driver.state.finished || cmPlay.tactics, null, { timeout: 900000, polling: 500 });
      if (await page.evaluate(() => cmPlay.driver.state.finished)) break;
      // a stop that opened the screen by itself (a man down)
      await leaveForced();
      await page.evaluate(() => cmPlay.driver.play());
    }
    await page.waitForTimeout(500);
    const navBefore = await navLabel();
    await tacBtn(1).click();
    await page.waitForFunction(() => cmPlay.tactics, null, { timeout: 30000 });
    await page.waitForTimeout(300);
    const ft = { foot: await foot(), nav: await navLabel(), navEnabled: await page.$eval('[data-id="mtpl"] button', b => !b.disabled) };
    rep.fullTime = Object.assign({ navBefore }, ft);
    assert.deepStrictEqual(ft.foot, []);
    assert.strictEqual(await page.$eval(`.cm-tac-row[data-id="${ids[1].id}"]`, r => r.dataset.icon || null), 'sub_off', 'the man taken off keeps his row and arrow');
    assert.strictEqual(ft.nav, navBefore, 'the left menu keeps its full-time label');
    assert.ok(ft.navEnabled, 'and is the way out');
    const rows = await page.$$eval('.cm-tac-row', rs => rs.map(r => r.dataset.id));
    const a = await page.locator(`.cm-tac-num[data-id="${rows[12]}"]`).boundingBox(), b = await page.locator(`.cm-tac-row[data-id="${rows[2]}"]`).boundingBox();
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 }); await page.mouse.up();
    await page.waitForTimeout(200);
    assert.strictEqual(await page.evaluate(() => cmPlay.lastModel.modified()), false, 'nothing can be changed');
    await shot('011-fulltime-view');
    await page.click('[data-id="mtpl"] button');
    await page.waitForFunction(() => !cmPlay.tactics, null, { timeout: 30000 });
    assert.strictEqual(await navLabel(), navBefore);
    assert.strictEqual(await page.$eval('[data-id="mtpl"] button', b => b.disabled), true, 'disabled again as before');
    await shot('012-fulltime-back');
    assert.deepStrictEqual(errors, [], 'console errors');
  } finally {
    fs.writeFileSync(path.join(shots, 'report.json'), JSON.stringify(rep, null, 1));
    await browser.close(); server.close();
  }
});
