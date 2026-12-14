// P6-SW: an outfield man put in goal on the play page, through the UI
// (CM_BROWSER=1). The page: CM_PLAY_PAGE (a play page built with
// python3 -I src/build_pages.py --play --out <file>), else
// dist/cm0304-play.html.
//
// The FA Cup match of src/test/swap-match.test.js k1 (pair 113, the human
// away, seeds 311,77): the human's keeper is injured at tick 33703.
//   1. the stop opens the tactics screen by itself;
//   2. three substitutions by dragging the number buttons (other men);
//   3. Confirm: the "no goalkeeper" box (the keeper is injured and nobody
//      replaces him), the screen stays;
//   4. number 4's button dragged onto the keeper's row: the two change
//      places (role slots); Confirm: the injured keeper goes off with nobody
//      for him; "Return to match?" Yes: records 2, 2, 4, 4, 4, 6;
//   5. full time: the score and the later records equal the node run of the
//      same drags (subs_make.js k1), which the original matched in Unicorn.
// Screenshots in .playwright-mcp/p6sw-*.png.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const PAGE = process.env.CM_PLAY_PAGE ? path.resolve(process.env.CM_PLAY_PAGE) : path.join(ROOT, 'dist', 'cm0304-play.html');
const K = path.join(ROOT, 'copy/i1/p6sw-k-930001');
const GROUP = 'chelsea-20221231/466', PAIR = 113, SEEDS = [311, 77];
const skip = (process.env.CM_BROWSER !== '1' && 'set CM_BROWSER=1') ||
  (!fs.existsSync(PAGE) && PAGE + ' missing (python3 -I src/build_pages.py --play)') ||
  (!fs.existsSync(path.join(K, 'pre.json.gz')) && 'copy/i1/p6sw-k-930001 missing (tools/match-oracle/play_verify.js)');

test('play page: the injured keeper, the subs used, an outfield man dragged into goal; the swap goes to the engine as node',
  { skip, timeout: 1800000 }, async t => {
    const { playwright, launch, serve } = require('./browser-kit.js');
    const pw = playwright();
    if (!pw) { t.skip('Playwright not found'); return; }
    const shots = path.join(ROOT, '.playwright-mcp');
    fs.mkdirSync(shots, { recursive: true });
    const server = await serve(path.dirname(PAGE));
    const browser = await launch(pw);
    const report = {};
    try {
      const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
      const errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
      const shot = name => page.screenshot({ path: path.join(shots, 'p6sw-' + name + '.png') });
      const base = `http://127.0.0.1:${server.address().port}/${path.basename(PAGE)}`;
      await page.goto(base + '?seeds=' + SEEDS.join(',') + '&rate=400');
      await page.waitForFunction(() => window.cmPlay && cmPlay.start, null, { timeout: 60000 });
      await page.evaluate(([key, k]) => {
        const g = CM_PLAY_POOL.groups.find(x => x.key === key), p = g.pairs[k], st = cmPlay.start;
        st.choose(st.clubs.find(c => c.group === g.key && c.id === p[0]).key);
        st.choose(st.clubs.find(c => c.group === g.key && c.id === p[1]).key);
        st.setSide(1);
        st.go();
      }, [GROUP, PAIR]);
      await page.waitForSelector('.cm-tac', { timeout: 90000 });
      await page.evaluate(() => cmPlay.tactics.action('cocc'));      // no pre-match change
      await page.waitForFunction(() => cmPlay.driver && !cmPlay.tactics && !document.querySelector('.cm-play-loading'), null, { timeout: 90000 });

      // 1. play to the keeper's injury: the screen opens by itself
      await page.evaluate(() => cmPlay.driver.play());
      await page.waitForFunction(() => cmPlay.forced.length > 0 && cmPlay.tactics, null, { timeout: 1200000, polling: 250 });
      const opened = await page.evaluate(() => {
        const c = cmPlay.driver.commands, st = c.held.state;
        return { tick: cmPlay.forced[0], frame: c.held.frame, injured: st.players.filter(p => p.injuredMin).map(p => p.index),
          keeper: st.players.find(p => p.role === 0).index, subsLeft: st.subsLeft, noSubs: st.noSubs };
      });
      report.opened = opened;
      assert.strictEqual(opened.tick, 33703);
      assert.deepStrictEqual(opened.injured, [0]);
      assert.strictEqual(opened.keeper, 0);
      assert.strictEqual(opened.subsLeft, 3);
      assert.strictEqual(opened.noSubs, false);
      await shot('1-forced-open');

      const dialog = () => page.evaluate(() => { const d = document.querySelector('.cm-tac-dialog'); return d ? [...d.querySelectorAll('h2,p')].map(x => x.textContent) : null; });
      const clickLast = () => page.evaluate(async () => {
        await new Promise(ok => setTimeout(ok, 150));
        const b = [...document.querySelectorAll('.cm-tac-dialog .cm-btn')];
        b[b.length - 1].click();
      });
      const T = k => page.evaluate(k => CMPlayText.t(k), k);
      const MSG = await page.evaluate(() => CMTacticsModel.SUB_MSG);
      const idOf = i => page.evaluate(i => { const st = cmPlay.driver.commands.held.state; const q = st.players.find(p => p.index === i);
        return cmPlay.driver.teams[1].squad.find(p => p.uid === q.uid).id; }, i);
      async function drag(a, b) {
        const [ia, ib] = [await idOf(a), await idOf(b)];
        const from = await page.locator(`.cm-tac-num[data-id="${ia}"]`).boundingBox();
        const to = await page.locator(`.cm-tac-row[data-id="${ib}"]`).boundingBox();
        await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
        await page.mouse.down();
        await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 6 });
        await page.mouse.up();
        await page.waitForTimeout(100);
      }

      // 2. three substitutions
      await drag(12, 1); await drag(13, 2); await drag(14, 3);
      assert.strictEqual(await page.evaluate(() => cmPlay.lastModel.subsLeft()), 0);
      // 3. Confirm: no goalkeeper, the screen stays
      await page.evaluate(() => cmPlay.tactics.action('cocc'));
      const box1 = await dialog();
      report.noKeeperBox = box1;
      assert.deepStrictEqual(box1, [await T(MSG.noKeeperTitle), await T(MSG.noKeeper)]);
      await shot('2-no-keeper-box');
      await clickLast();
      assert.ok(await page.evaluate(() => !!cmPlay.tactics), 'the screen stays');

      // 4. number 4 onto the keeper: they change places
      await drag(4, 0);
      const after = await page.evaluate(() => ({ cmds: cmPlay.lastModel.rules.commands(), keeper: cmPlay.lastModel.rules.keeper(),
        changes: cmPlay.lastModel.changes(1).map(c => c.type) }));
      report.afterSwap = after;
      assert.deepStrictEqual(after.cmds, [{ kind: 'swapRoles', slotA: 4, slotB: 0 }, { kind: 'sub', off: 1, on: 12 },
        { kind: 'sub', off: 2, on: 13 }, { kind: 'sub', off: 3, on: 14 }]);
      assert.strictEqual(after.keeper, 4);
      assert.deepStrictEqual(after.changes, ['subList'], 'no UI-only position change left');
      await shot('3-swapped');
      await page.evaluate(() => cmPlay.tactics.action('cocc'));
      const box2 = await dialog();
      assert.deepStrictEqual(box2.slice(0, 1), [await T('Return to match?')]);
      await clickLast();
      await page.waitForFunction(() => cmPlay.commits.length > 0, null, { timeout: 60000 });
      const commit = await page.evaluate(() => cmPlay.commits[0]);
      report.commit = commit;
      assert.ok(commit.ok, commit.error);
      assert.deepStrictEqual(commit.records, ['2@33703/1', '2@33703/1', '4@33703/1', '4@33703/1', '4@33703/1', '6@33703/1']);
      const notes = await page.evaluate(() => cmPlay.notes.slice());
      report.notes = notes;
      assert.ok(!notes.includes(await T('positions_pending')), 'no "not sent to the engine" note');

      // 5. play to full time (later stops: confirm as they come)
      await page.evaluate(() => cmPlay.driver.play());
      await page.waitForFunction(f => cmPlay.driver.cursor() > f + 200, opened.frame, { timeout: 120000 });
      await page.evaluate(() => cmPlay.driver.pause());
      await page.waitForTimeout(400);
      await shot('4-after-stop');
      await page.evaluate(() => cmPlay.driver.play());
      const later = [];
      for (;;) {
        await page.waitForFunction(n => (cmPlay.forced.length > n && cmPlay.tactics) || cmPlay.driver.state.finished ? 1 : 0,
          later.length + 1, { timeout: 600000, polling: 250 });
        if (await page.evaluate(() => cmPlay.driver.state.finished)) break;
        const n0 = await page.evaluate(() => cmPlay.commits.length);
        await page.evaluate(() => cmPlay.tactics.action('cocc'));
        if (await dialog()) await clickLast();
        await page.waitForFunction(n => cmPlay.commits.length > n, n0, { timeout: 60000 });
        later.push(await page.evaluate(() => cmPlay.commits[cmPlay.commits.length - 1].records));
        await page.evaluate(() => cmPlay.driver.play());
      }
      report.later = later;
      const end = await page.evaluate(() => ({ score: cmPlay.driver.state.score.slice(), error: cmPlay.driver.engine.stats().error }));
      report.end = end;
      await shot('5-full-time');
      assert.strictEqual(end.error, null);
      assert.deepStrictEqual(errors, [], 'console errors');

      const SM = require('../../tools/match-oracle/subs_make.js');
      const out = fs.mkdtempSync(path.join(os.tmpdir(), 'p6sw-'));
      const log = console.log; console.log = () => {};
      let d;
      try { d = SM.main([K, out, JSON.stringify({ side: 1, auto: true, stops: [{ from: 33703, drags: [[12, 1], [13, 2], [14, 3], [4, 0]] }] })]); }
      finally { console.log = log; fs.rmSync(out, { recursive: true, force: true }); }
      report.node = { score: d.result.score, records: d.stops[0].records, later: d.stops.slice(1).map(s => s.records) };
      assert.deepStrictEqual(report.node.records, commit.records);
      assert.deepStrictEqual(later, report.node.later, 'the same later stops and records');
      assert.deepStrictEqual(end.score, d.result.score);
    } finally {
      fs.writeFileSync(path.join(shots, 'p6sw-report.json'), JSON.stringify(report, null, 1));
      await browser.close();
      server.close();
    }
  });
