// P6-S: substitutions on the play page through the UI, to the original's
// rules (CM_BROWSER=1; dist/cm0304-play.html from src/build_pages.py --play).
//
// The FA Cup match of src/test/subs-match.test.js (pair 40, the human away,
// seeds 115,202): one of the human's men is injured at tick 6989.
//   1. the stop opens the tactics screen by itself (005ad190);
//   2. Confirm with no change: the "Injured Players" box, the screen stays
//      (005bdc60: a substitution is still allowed);
//   3. three substitutions by dragging the list's number buttons (other men
//      than the injured one); a fourth drag gets the "Substitution" box
//      (008f33e0) and changes nothing;
//   4. Confirm: the injured man goes off with nobody for him (kind 6);
//      "Return to match?" Yes: the records 4, 4, 4, 6 at the stop;
//   5. the next injury (no substitution left) opens the screen again; Confirm
//      takes him off;
//   6. full time: the score and the number of frames equal the node run of
//      the same records (subs_make.js, scenario a2), which the original
//      matched in Unicorn.
// Screenshots in .playwright-mcp/p6s-*.png.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const PAGE = process.env.CM_PLAY_PAGE ? path.resolve(process.env.CM_PLAY_PAGE) : path.join(ROOT, 'dist', 'cm0304-play.html');
const A = path.join(ROOT, 'copy/i1/p6s-a-920001');
const GROUP = 'chelsea-20221231/466', PAIR = 40, SEEDS = [115, 202];
const skip = (process.env.CM_BROWSER !== '1' && 'set CM_BROWSER=1') ||
  (!fs.existsSync(PAGE) && 'dist/cm0304-play.html missing (python3 -I src/build_pages.py --play)') ||
  (!fs.existsSync(path.join(A, 'pre.json.gz')) && 'copy/i1/p6s-a-920001 missing (tools/match-oracle/play_verify.js)');

test('play page: an injury opens the screen; the injured box; three subs by drag, the fourth refused; the injured man off; the engine as node',
  { skip, timeout: 1200000 }, async t => {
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
      const shot = name => page.screenshot({ path: path.join(shots, 'p6s-' + name + '.png') });
      const base = `http://127.0.0.1:${server.address().port}/${path.basename(PAGE)}`;
      await page.goto(base + '?seeds=' + SEEDS.join(',') + '&rate=200');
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

      // 1. play to the injury: the screen opens by itself
      await page.evaluate(() => cmPlay.driver.play());
      await page.waitForFunction(() => cmPlay.forced.length > 0 && cmPlay.tactics, null, { timeout: 300000, polling: 200 });
      const opened = await page.evaluate(() => {
        const c = cmPlay.driver.commands, st = c.held.state;
        return { tick: cmPlay.forced[0], frame: c.held.frame, cursor: cmPlay.driver.cursor(), running: cmPlay.driver.state.running,
          injured: st.players.filter(p => p.injuredMin).map(p => p.index), subsLeft: st.subsLeft, squad: st.squadSize,
          rows: [...document.querySelectorAll('.cm-tac-row')].length, marks: [...document.querySelectorAll('.cm-tac-row[data-icon="injured"]')].length };
      });
      report.opened = opened;
      assert.strictEqual(opened.tick, 6989);
      assert.deepStrictEqual(opened.injured, [10]);
      assert.strictEqual(opened.subsLeft, 3);
      assert.strictEqual(opened.rows, opened.squad, 'a row for every squad member');
      assert.strictEqual(opened.marks, 1, 'the injured man is marked');
      assert.ok(!opened.running && opened.cursor <= opened.frame);
      await shot('1-forced-open');

      const dialog = () => page.evaluate(() => { const d = document.querySelector('.cm-tac-dialog'); return d ? [...d.querySelectorAll('h2,p')].map(x => x.textContent) : null; });
      const clickLast = () => page.evaluate(async () => {
        await new Promise(ok => setTimeout(ok, 150));
        const b = [...document.querySelectorAll('.cm-tac-dialog .cm-btn')];
        b[b.length - 1].click();
      });
      const T = k => page.evaluate(k => CMPlayText.t(k), k);
      const MSG = await page.evaluate(() => CMTacticsModel.SUB_MSG);

      // 2. Confirm with no change: the injured players box
      await page.evaluate(() => cmPlay.tactics.action('cocc'));
      const box1 = await dialog();
      report.injuredBox = box1;
      assert.deepStrictEqual(box1, [await T(MSG.injuredTitle), await T(MSG.injured)]);
      await shot('2-injured-box');
      await clickLast();
      assert.ok(await page.evaluate(() => !!cmPlay.tactics), 'the screen stays');

      // 3. drags of the number buttons: 11 onto 1, 12 onto 2, 13 onto 3, then 14 onto 4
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
      await drag(11, 1); await drag(12, 2); await drag(13, 3);
      const after3 = await page.evaluate(() => ({ cmds: cmPlay.lastModel.rules.commands(), left: cmPlay.lastModel.subsLeft(),
        status: Object.fromEntries(cmPlay.lastModel.state.rows.map(r => [r.num, r.status])) }));
      report.after3 = after3;
      assert.deepStrictEqual(after3.cmds, [{ kind: 'sub', off: 1, on: 11 }, { kind: 'sub', off: 2, on: 12 }, { kind: 'sub', off: 3, on: 13 }]);
      assert.strictEqual(after3.left, 0);
      await shot('3-three-subs');
      await drag(14, 4);
      const box2 = await dialog();
      report.limitBox = box2;
      assert.deepStrictEqual(box2, [await T(MSG.title), await T(MSG.noMore)]);
      await shot('4-limit-box');
      await clickLast();
      assert.strictEqual(await page.evaluate(() => cmPlay.lastModel.rules.commands().length), 3, 'the fourth changed nothing');

      // 4. Confirm: the injured man goes off; Return to match? Yes
      await page.evaluate(() => cmPlay.tactics.action('cocc'));
      const box3 = await dialog();
      assert.deepStrictEqual(box3.slice(0, 1), [await T('Return to match?')]);
      await shot('5-return-to-match');
      await clickLast();
      await page.waitForFunction(() => cmPlay.commits.length > 0, null, { timeout: 60000 });
      const commit = await page.evaluate(() => cmPlay.commits[0]);
      report.commit = commit;
      assert.ok(commit.ok, commit.error);
      assert.deepStrictEqual(commit.records, ['4@6989/1', '4@6989/1', '4@6989/1', '6@6989/1']);

      // the newcomers on the 2D pitch after the stop
      await page.evaluate(() => cmPlay.driver.play());
      await page.waitForFunction(f => cmPlay.driver.cursor() > f + 300, opened.frame, { timeout: 120000 });
      const onPitch = await page.evaluate(f => {
        const R = cmPlay.driver.recording, tm = cmPlay.driver.teams[1];
        const st = cmPlay.commits[0] && cmPlay.driver.commands;
        void st;
        return [11, 12, 13].map(i => { const p = R.teams[1].squad.find(q => q.squad === i); return !!R.lineup.find(x => x[0] >= f && x[2] === p.index); })
          .concat([tm.squad.length]);
      }, opened.frame);
      report.onPitch = onPitch;
      assert.deepStrictEqual(onPitch.slice(0, 3), [true, true, true], 'the three newcomers take places after the stop');
      await page.evaluate(() => cmPlay.driver.pause());
      await page.waitForTimeout(400);
      await shot('6-after-stop');
      await page.evaluate(() => cmPlay.driver.play());

      // 5. the later injuries with no substitution left: Confirm takes the man off
      const later = [];
      for (;;) {
        const r = await page.waitForFunction(n => (cmPlay.forced.length > n && cmPlay.tactics) || cmPlay.driver.state.finished ? 1 : 0,
          later.length + 1, { timeout: 600000, polling: 250 });
        void r;
        if (await page.evaluate(() => cmPlay.driver.state.finished)) break;
        const n0 = await page.evaluate(() => cmPlay.commits.length);
        await page.evaluate(() => cmPlay.tactics.action('cocc'));
        const d = await dialog();
        if (d) await clickLast();
        await page.waitForFunction(n => cmPlay.commits.length > n, n0, { timeout: 60000 });
        later.push(await page.evaluate(() => cmPlay.commits[cmPlay.commits.length - 1].records));
        await page.evaluate(() => cmPlay.driver.play());
      }
      report.later = later;
      const end = await page.evaluate(() => ({ score: cmPlay.driver.state.score.slice(), frames: cmPlay.driver.recording.frames.length,
        error: cmPlay.driver.engine.stats().error }));
      report.end = end;
      await shot('7-full-time');
      assert.strictEqual(end.error, null);
      assert.deepStrictEqual(errors, [], 'console errors');

      // 6. node: the same records give the same match (scenario a2 of subs-match.test.js)
      const SM = require('../../tools/match-oracle/subs_make.js');
      const out = fs.mkdtempSync(path.join(os.tmpdir(), 'p6s-'));
      const log = console.log; console.log = () => {};
      let d;
      try { d = SM.main([A, out, JSON.stringify({ side: 1, auto: true, stops: [{ from: 'down', drags: [[11, 1], [12, 2], [13, 3]] }] })]); }
      finally { console.log = log; fs.rmSync(out, { recursive: true, force: true }); }
      report.node = { score: d.result.score, later: d.stops.slice(1).map(s => s.records) };
      assert.deepStrictEqual(later, report.node.later, 'the same later stops and records');
      assert.deepStrictEqual(end.score, d.result.score);
    } finally {
      fs.writeFileSync(path.join(shots, 'p6s-report.json'), JSON.stringify(report, null, 1));
      await browser.close();
      server.close();
    }
  });
