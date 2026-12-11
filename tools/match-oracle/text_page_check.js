// P7-T2: the play page with and without ?text=js, in headless Chromium
// (src/test/browser-kit.js), over one match of each pool kind: Champions
// League and FA Cup (chelsea), and the league derbies of chelsea, Juventus
// (both sides human) and Real Madrid. Per match, same seeds both ways: each
// must play to full time without a page or worker error, ?text=js must take
// the loader's table (cmPlay.textJs), and the commentary records (the
// recording's events rows, id/variant/tick) must be the same both ways.
// A screenshot at full time each way goes to copy/ui-qa/p7t2/.
//
//   node tools/match-oracle/text_page_check.js [--only k]
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..', '..');
const { playwright, launch, serve } = require(path.join(ROOT, 'src/test/browser-kit.js'));
const PAGE = path.join(ROOT, 'dist', 'cm0304-play.html');
const SHOTS = path.join(ROOT, 'copy', 'ui-qa', 'p7t2');
// [pool group, pair index, human side (0 home, 1 away), seeds]
const CASES = [
  ['chelsea-20221231/441', 3, 0, [101, 7]],        // Champions League
  ['chelsea-20221231/466', 40, 1, [5, 950]],       // FA Cup, human away
  ['chelsea-20221231/7', 0, 0, [11, 12]],          // league derby
  ['Juventus/22', 2, 0, [21, 22]],                 // derby (Inter v AC Milan), human home
  ['Juventus/22', 2, 1, [23, 24]],                 // the same derby, human away
  ['Real Madrid-20221230/50', 0, 1, [31, 32]],     // derby, human away
];
const argv = process.argv.slice(2);
const only = argv.includes('--only') ? Number(argv[argv.indexOf('--only') + 1]) : null;

(async () => {
  const pw = playwright();
  if (!pw) throw new Error('Playwright not found');
  fs.mkdirSync(SHOTS, { recursive: true });
  const server = await serve(ROOT);
  const browser = await launch(pw);
  const url = `http://127.0.0.1:${server.address().port}/` + path.relative(ROOT, PAGE).split(path.sep).join('/');
  const out = [];
  try {
    for (let ci = 0; ci < CASES.length; ci++) {
      if (only !== null && ci !== only) continue;
      const [GROUP, PAIR, SIDE, SEEDS] = CASES[ci];
      const res = {};
      for (const mode of ['default', 'js']) {
        const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
        const errors = [];
        page.on('pageerror', e => errors.push(String(e)));
        page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
        page.on('worker', w => w.on('console', msg => { if (msg.type() === 'error') errors.push('worker: ' + msg.text()); }));
        await page.goto(url + '?seeds=' + SEEDS.join(',') + '&rate=400' + (mode === 'js' ? '&text=js' : ''));
        await page.waitForFunction(() => window.cmPlay && cmPlay.start, null, { timeout: 60000 });
        await page.evaluate(([key, k, side]) => {
          const g = CM_PLAY_POOL.groups.find(x => x.key === key), p = g.pairs[k], st = cmPlay.start;
          st.choose(st.clubs.find(c => c.group === g.key && c.id === p[0]).key);
          st.choose(st.clubs.find(c => c.group === g.key && c.id === p[1]).key);
          st.setSide(side);
        }, [GROUP, PAIR, SIDE]);
        await page.evaluate(() => cmPlay.start.go());
        let r = { finished: false, time: 0, events: 0, eventsKey: '[]', textJs: null, fmRows: [] };
        try {
          await page.waitForSelector('.cm-tac', { timeout: 90000 });
          await page.evaluate(() => cmPlay.tactics.action('cocc'));
          await page.evaluate(async () => {
            await new Promise(ok => setTimeout(ok, 300));
            const b = [...document.querySelectorAll('.cm-tac-dialog .cm-btn')];
            if (b.length) b[b.length - 1].click();
          });
          await page.waitForFunction(() => cmPlay.driver && !document.querySelector('.cm-play-loading') && !cmPlay.tactics, null, { timeout: 120000 });
          await page.evaluate(() => cmPlay.driver.play());
          await page.waitForFunction(() => cmPlay.driver.state.finished, null, { timeout: 900000, polling: 1000 });
          await page.waitForTimeout(800);
          await page.screenshot({ path: path.join(SHOTS, `case${ci}-${mode}-ft.png`) });
          r = await page.evaluate(() => {
            const R = cmPlay.driver.recording;
            const ev = (R && R.events) || [];
            return { finished: cmPlay.driver.state.finished, textJs: cmPlay.textJs, time: cmPlay.driver.state.time, events: ev.length,
              fmRows: ev.filter(e => e.length > 12).map(e => [e[0], e[12]]), eventsKey: JSON.stringify(ev.map(e => e.slice(0, 4))) };
          });
        } catch (e) { errors.push('check: ' + String(e).split('\n')[0]); }
        res[mode] = { errors, ...r };
        await page.close();
      }
      const ka = JSON.parse(res.default.eventsKey), kb = JSON.parse(res.js.eventsKey);
      const same = ka.length > 0 && JSON.stringify(ka) === JSON.stringify(kb);
      // rows that differ: the default page's table (engine-world.js
      // parseEventWeights) differs from the loader's on events 603, 604 and
      // 727 (commentary-table.test.js). The variant is drawn from the
      // commentary's own RANDOM (MATCH +0x413d4) with the table's counts and
      // weights, and a variant's duration times the commentary that follows,
      // so from the first such event on variants (and the tick of a
      // following commentary record) may part. Before it the rows must be
      // the same; after it the same events in the same order. (That the
      // loader's table is the original's: the whole-match oracle runs.)
      const TABLE_DIFF = new Set([603, 604, 727]);
      let part = ka.findIndex(a => TABLE_DIFF.has(a[0]));
      if (part < 0) part = ka.length;
      const before = JSON.stringify(ka.slice(0, part)) === JSON.stringify(kb.slice(0, part));
      const ids = ka.length === kb.length && ka.every((a, i) => a[0] === kb[i][0]);
      const after = { rows: ka.length - part, variantDiffers: 0, tickDiffers: 0 };
      for (let i = part; i < ka.length && ids; i++) {
        if (ka[i][1] !== kb[i][1]) after.variantDiffers++;
        if (ka[i][2] !== kb[i][2]) after.tickDiffers++;
      }
      const sameBut = ka.length > 0 && before && ids;
      let firstDiff = null;
      for (let i = 0; i < Math.max(ka.length, kb.length) && firstDiff === null; i++) {
        if (JSON.stringify(ka[i]) !== JSON.stringify(kb[i])) firstDiff = { row: i, default: ka[i] || null, js: kb[i] || null, before: ka.slice(Math.max(0, i - 3), i) };
      }
      for (const m of ['default', 'js']) delete res[m].eventsKey;
      const ok = sameBut && res.js.textJs === true && res.default.textJs === false && res.default.finished && res.js.finished
        && !res.default.errors.length && !res.js.errors.length;
      out.push({ case: ci, group: GROUP, pair: PAIR, side: SIDE, ok, sameEventRows: same, partsAt: part < ka.length ? [part, ka[part]] : null, after, firstDiff, ...res });
      console.error(`case ${ci} ${GROUP} #${PAIR} side ${SIDE}: ${ok ? 'ok' : 'FAIL'}`);
    }
  } finally {
    await browser.close();
    server.close();
  }
  console.log(JSON.stringify(out, null, 1));
  process.exitCode = out.length && out.every(c => c.ok) ? 0 : 1;
})().catch(e => { console.error(e); process.exit(2); });
