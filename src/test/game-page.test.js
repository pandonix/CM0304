// W2C: the game page (dist/cm0304-game.html, `python3 -I src/build_pages.py
// --game`; CM_BROWSER=1): the line-up changed, his match opened on the match
// screen, a substitution confirmed on the tactics screen, the match left and
// played out by the game with it, his news read, the clock going on. Screenshots
// .playwright-mcp/game/.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const PAGE = process.env.CM_GAME_PAGE ? path.resolve(process.env.CM_GAME_PAGE) : path.join(ROOT, 'dist', 'cm0304-game.html');
const skip = (process.env.CM_BROWSER !== '1' && 'set CM_BROWSER=1') || (!fs.existsSync(PAGE) && 'dist/cm0304-game.html missing (python3 -I src/build_pages.py --game)');

test('game page: line-up, match with a substitution, the clock goes on', { skip, timeout: 600000 }, async t => {
  const { playwright, launch } = require('./browser-kit.js');
  const pw = playwright();
  if (!pw) { t.skip('Playwright not found'); return; }
  const shots = path.join(ROOT, '.playwright-mcp', 'game');
  fs.mkdirSync(shots, { recursive: true });
  const browser = await launch(pw);
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('dialog', d => d.accept());
    const shot = name => page.screenshot({ path: path.join(shots, name + '.png') });
    const idle = () => page.waitForFunction(() => window.cmGame && !cmGame.busy && !cmGame.match, null, { timeout: 120000 });
    await page.goto('file://' + PAGE);
    await idle();
    const L = () => page.evaluate(() => cmGame.info.lineup.players);
    const was = await L();
    await page.click('.cg-dot[data-at="10"]');
    await page.click('.cg-seat[data-at="14"]');
    await idle();
    const now = await L();
    assert.deepStrictEqual([now[10], now[14]], [was[14], was[10]]);
    await shot('1-line-up');

    await page.click('#cg-kick');
    await page.waitForFunction(() => cmGame.error || (cmGame.match && cmGame.match.driver && cmGame.match.screen), null, { timeout: 120000 });
    const own = await page.evaluate(() => {
      const M = cmGame.match, up = cmGame.info.lineup.players, t = M.driver.teams[M.side];
      return { human: M.driver.commands.humanSides()[M.side], names: t.players.map(p => p.name), want: up.slice(0, 11).map(id => cmGame.info.squad.find(p => p.id === id).name) };
    });
    assert.strictEqual(own.human, true);
    assert.deepStrictEqual(own.names, own.want);                 // the line-up just made is the one that plays
    // the box over the match has its names: competition, ground, referee
    const box = await page.evaluate(() => cmGame.match.driver.state.fixture);
    for (const k of ['competition', 'venue', 'referee']) assert.ok(box[k], k);
    assert.ok(box.hasStadium && box.hasReferee);
    // his tactics screen at the next stop; a bench man dragged onto the last of the eleven
    await page.evaluate(() => cmGame.match.openTactics(cmGame.match.side, true));
    await page.waitForFunction(() => cmGame.match.tactics && cmGame.match.driver.commands.held, null, { timeout: 60000 });
    const at = await page.evaluate(() => cmGame.match.driver.commands.heldFrame);
    await shot('2-tactics');
    const made = await page.evaluate(async () => {
      const c = cmGame.match.driver.commands;
      c.pending.push({ kind: 'sub', off: 10, on: 11 });
      const r = await c.commit();
      cmGame.match.commits.push(r);
      return r;
    });
    assert.ok(made.ok && made.changes.length === 1, JSON.stringify(made));
    // the page's engine to the end, then left
    const end = await page.evaluate(async () => {
      const d = cmGame.match.driver;
      while (!d.engine.ended) { d.commands.prefetch(d.recording.frames.length + 4000); await new Promise(ok => setTimeout(ok, 50)); }
      return d.recording.result;
    });
    await page.click('.cg-back');
    await idle();
    const got = await page.evaluate(() => ({ error: cmGame.error && cmGame.error.message, changes: cmGame.changes, ended: cmGame.finished && cmGame.finished.ended, tick: cmGame.finished && cmGame.finished.tick }));
    assert.deepStrictEqual([got.error, got.ended, got.tick, got.changes.length], [null, true, end.tick, 1]);
    assert.ok(got.changes[0].tick >= at - 1);
    // the score is in his results (the game's match ended at the same tick)
    assert.deepStrictEqual(await page.evaluate(() => cmGame.info.results.map(r => r.score)), [end.score]);
    assert.strictEqual(await page.evaluate(() => cmGame.info.results[0].competition), box.competition);
    await shot('3-after');

    // his news: the list, one of them read, put away again
    if (await page.$('#cg-news')) {
      await page.click('#cg-news');
      await idle();
      const news = await page.evaluate(() => cmGame.news.map(n => ({ kind: n.kind, heading: n.heading.length, text: n.text.length, missing: n.missing })));
      assert.ok(news.length > 0);
      assert.deepStrictEqual(news.filter(n => n.missing || !n.heading || !n.text), []);
      await page.click('.cg-letters button:last-child');
      assert.strictEqual(await page.evaluate(() => document.querySelector('.cg-letter p').textContent), await page.evaluate(() => cmGame.news[cmGame.news.length - 1].text));
      await shot('3b-news');
      await page.click('#cg-news');
      assert.strictEqual(await page.$('.cg-inbox'), null);
    }

    // the league tables: every one adds up, his club in it once
    await page.click('#cg-tables');
    await idle();
    const tables = await page.evaluate(() => cmGame.tables);
    assert.ok(tables.length > 0);
    for (const t of tables) {
      const sum = k => t.rows.reduce((s, r) => s + r[k], 0);
      assert.deepStrictEqual([sum('won'), sum('goals'), sum('drawn') % 2], [sum('lost'), sum('against'), 0]);
      assert.ok(t.rows.every(r => r.played === r.won + r.drawn + r.lost));
      assert.strictEqual(t.rows.filter(r => r.own).length, 1);
    }
    await shot('3c-tables');
    await page.click('#cg-tables');
    assert.strictEqual(await page.$('.cg-tables'), null);

    // the clock to the next day
    const day = await page.evaluate(() => cmGame.info.date.day);
    await page.click('#cg-go');
    await page.waitForFunction(d => cmGame.error || !cmGame.busy || (cmGame.progress && cmGame.progress.date.day !== d), day, { timeout: 240000 });
    if (await page.evaluate(() => !!cmGame.busy)) { await page.click('#cg-pause'); await idle(); }
    assert.strictEqual(await page.evaluate(() => cmGame.error && cmGame.error.message), null);
    assert.notStrictEqual(await page.evaluate(() => cmGame.info.date.day), day);
    assert.deepStrictEqual(errors, []);
    await shot('4-next-day');
  } finally { await browser.close(); }
});
