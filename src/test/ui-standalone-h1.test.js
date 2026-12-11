// P6-H1: the standalone page of the new matches (src/build_pages.py
// --new-matches -> dist/cm0304-new-matches.html).
//
// Node: the scripts the page carries (src/ui/inline.js) rebuild each new
// match's world exactly: run as the page runs them, the world's segments
// decode (engine-driver.js decodeSync, with the shared image's patch) to the
// same bytes as copy/engine-worlds/new-<n>.js. Skipped without the build.
//
// Browser (CM_BROWSER=1): over http and from file://, the picker lists the
// 10 new matches; the keyboard opens one; three matches play live in the
// engine's worker on the 2D pitch (Full Match) at a fast rate; one is
// played to full time (the index's score); the menu bar's back arrow leads
// to the list again; no console errors. Screenshots and a report to
// copy/ui-qa/h1/.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..', '..');
const PAGE = process.env.CM_H1_PAGE || path.join(ROOT, 'dist', 'cm0304-new-matches.html');   // CM_H1_PAGE: another build (reverse checks)
const WORLDS = path.join(ROOT, 'copy', 'engine-worlds');
const havePage = fs.existsSync(PAGE) && fs.existsSync(path.join(WORLDS, 'new-index.js'));
const pageSkip = havePage ? false : 'dist/cm0304-new-matches.html or copy/engine-worlds missing (python3 -I src/build_pages.py --new-matches)';

// the stored scripts of a page: data-src -> text (unescaped as the browser reads them: raw text)
function storedScripts(html) {
  const out = new Map();
  const re = /<script type="text\/x-cm-inline" data-src="([^"]+)">\n([\s\S]*?)\n<\/script>/g;
  let m;
  while ((m = re.exec(html))) out.set(m[1].replace(/&quot;/g, '"'), m[2]);
  return out;
}
function loadIndex() {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(WORLDS, 'new-index.js'), 'utf8'), ctx);
  return JSON.parse(JSON.stringify(ctx.window.CM_ENGINE_INDEX));      // this realm's objects
}

test('inline.js: runs a stored script once asked, false for one not carried', () => {
  // a minimal document: querySelectorAll over stored tags, head.appendChild runs the script
  const ran = [];
  const tags = [{ dataset: { src: '../a.js' }, textContent: 'window.A = 1;' }];
  const doc = {
    querySelectorAll: () => tags,
    createElement: () => ({}),
    head: { appendChild: el => { ran.push(el.textContent); } },
  };
  const ctx = { document: doc, module: { exports: {} } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'ui', 'inline.js'), 'utf8'), ctx);
  const I = ctx.module.exports;
  assert.strictEqual(I.has('../a.js'), true);
  assert.strictEqual(I.has('../b.js'), false);
  assert.strictEqual(I.run('../b.js'), false);
  assert.strictEqual(I.run('../a.js'), true);
  assert.strictEqual(ran.length, 1);
  assert.ok(ran[0].startsWith('window.A = 1;'));
  assert.strictEqual(JSON.stringify(I.list()), '["../a.js"]');
});

test('the page carries the 10 worlds: each decodes to the bytes of copy/engine-worlds/new-<n>.js', { skip: pageSkip, timeout: 300000 }, () => {
  const ED = require('../ui/engine-driver.js');
  const html = fs.readFileSync(PAGE, 'utf8');
  const stored = storedScripts(html);
  const index = loadIndex();
  // the index the picker reads, with the Chinese notes
  const ictx = { window: {} };
  vm.runInNewContext(stored.get('../copy/engine-worlds/index.js'), ictx);
  const shown = ictx.window.CM_ENGINE_INDEX;
  assert.strictEqual(shown.matches.map(m => m.name).join(), index.matches.map(m => m.name).join());
  shown.matches.forEach(m => {
    assert.ok(m.newMatch.competitionName && !/[A-Za-z]/.test(m.newMatch.competitionName), m.name + ' competition ' + m.newMatch.competitionName);
    assert.ok(m.newMatch.title && !/[A-Za-z]/.test(m.newMatch.title), m.name + ' note ' + m.newMatch.title);
  });
  let patched = 0;
  for (const m of index.matches) {
    const want = { window: {} };
    vm.runInNewContext(fs.readFileSync(path.join(WORLDS, m.name + '.js'), 'utf8'), want);
    // run the page's script as the page does (CMInline.run for the shared image)
    const page = { window: {} };
    page.CMInline = { run: src => { vm.runInContext(stored.get(src), page); return true; } };
    vm.createContext(page);
    page.window = page;
    vm.runInContext(stored.get('../copy/engine-worlds/' + m.name + '.js'), page);
    const got = page.CM_ENGINE_WORLD, w = want.window.CM_ENGINE_WORLD;
    assert.ok(got, m.name);
    const a = ED.decodeSync(got), b = ED.decodeSync(w);
    assert.strictEqual(got.segments.length, w.segments.length);
    got.segments.forEach((s, i) => {
      const x = a.get(s.data), y = b.get(w.segments[i].data);
      assert.strictEqual(x.length, y.length, m.name + ' segment ' + i);
      assert.ok(Buffer.from(x).equals(Buffer.from(y)), m.name + ' segment ' + i + ' bytes');
      if (s.patch) patched++;
    });
    // every other field as it was
    const strip = d => JSON.stringify(Object.assign({}, d, { segments: d.segments.map(s => Object.assign({}, s, { data: '', patch: undefined })) }));
    assert.strictEqual(strip(JSON.parse(JSON.stringify(got))), strip(w), m.name + ' fields');
  }
  assert.ok(patched >= 9, 'the worlds share the image');
});

// -- the page in Chromium (CM_BROWSER=1) -----------------------------------------
const browserSkip = (!process.env.CM_BROWSER ? 'set CM_BROWSER=1 to run the page check' : false) || pageSkip;

test('the standalone page over http and from file://: list, play 3 matches in 2D, full time, back', { skip: browserSkip, timeout: 1200000 }, async t => {
  const { playwright, launch, serve } = require('./browser-kit.js');
  const pw = playwright();
  if (!pw) { t.skip('Playwright not found'); return; }
  const index = loadIndex();
  const names = index.matches.map(m => m.name);
  const shots = path.join(ROOT, 'copy', 'ui-qa', 'h1');
  fs.mkdirSync(shots, { recursive: true });
  const server = await serve(ROOT);
  const browser = await launch(pw);
  const report = { size: fs.statSync(PAGE).size, runs: {} };
  const bases = {
    http: `http://127.0.0.1:${server.address().port}/` + path.relative(ROOT, PAGE).split(path.sep).join("/"),
    file: require('node:url').pathToFileURL(PAGE).href,
  };
  // the three matches each way, the last one to full time
  const plays = { http: ['new-2', 'new-7', 'new-8'], file: ['new-3', 'new-9', 'new-10'] };
  try {
    for (const [how, base] of Object.entries(bases)) {
      const r = report.runs[how] = { matches: [] };
      const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
      const errors = [];
      const fetched = [];
      page.on('pageerror', e => errors.push(String(e)));
      page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
      page.on('request', q => { if (!q.url().startsWith('data:') && !q.url().startsWith('blob:') && q.url().split('?')[0] !== base) fetched.push(q.url()); });

      // -- the list
      const t0 = Date.now();
      await page.goto(base);
      await page.waitForFunction(() => window.cmPicker, null, { timeout: 60000 });
      r.listSeconds = (Date.now() - t0) / 1000;
      const list = await page.evaluate(() => ({
        rows: [...document.querySelectorAll('.cm-pick-row')].map(x => ({ name: x.dataset.name, text: x.textContent,
          cells: [...x.querySelectorAll('.cm-cell')].map(c => c.textContent) })),
        header: [...document.querySelectorAll('.cm-picker .cm-cell.head')].map(c => c.textContent),
        // what each row should show, worded by the page's own text (the original .ltf words): the
        // competition the build named and the fixture box's weather text
        want: window.CM_ENGINE_INDEX.matches.map(m => {
          const w = m.newMatch.weather;
          return { competition: m.newMatch.competitionName,
            weather: CMPanels.weatherText(CMText.t, { wind: w[0], rain: w[1], temperature: w[2] > 127 ? w[2] - 256 : w[2] }) };
        }),
        title: document.querySelector('.cm-pick-title').textContent,
        clipped: [...document.querySelectorAll('.cm-pick-row .cm-cell > span')].filter(c => c.scrollWidth > c.parentElement.clientWidth + 1).map(c => c.textContent),
      }));
      r.list = list;
      assert.deepStrictEqual(list.rows.map(x => x.name), names);
      index.matches.forEach((m, i) => {
        assert.ok(list.rows[i].text.includes(m.home.name) && list.rows[i].text.includes(m.away.name), m.name);
      });
      // the new-match columns, pinned: no score, the competition and the weather in their own columns
      assert.strictEqual(JSON.stringify(list.header), JSON.stringify(['#', '赛事', '日期', '主队', '客队', '天气', '看点']), how + ' header');
      index.matches.forEach((m, i) => {
        const row = list.rows[i], want = list.want[i];
        assert.strictEqual(row.cells.length, 7, m.name + ' cells');
        for (const sc of [m.score, m.halfTime].filter(Boolean)) {
          assert.ok(!row.text.includes(sc[0] + ' - ' + sc[1]), m.name + ' shows the score ' + sc + ': ' + row.text);
        }
        assert.ok(want.competition && want.weather, m.name + ' expected texts');
        assert.strictEqual(row.cells[1], want.competition, m.name + ' competition');
        assert.strictEqual(row.cells[2], m.date, m.name + ' date');
        assert.strictEqual(row.cells[3], m.home.name, m.name + ' home');
        assert.strictEqual(row.cells[4], m.away.name, m.name + ' away');
        assert.strictEqual(row.cells[5], want.weather, m.name + ' weather');
        assert.ok(row.cells[6].length > 0, m.name + ' note');
      });
      await page.screenshot({ path: path.join(shots, how + '-01-list.png') });
      // the 2D pitch the whole time (Full Match), remembered as the page remembers options
      await page.evaluate(() => localStorage.setItem('cm0304.match.options', JSON.stringify({ mode: 0, speed: 1, replays: true })));

      // -- the keyboard opens the first of the three
      const first = plays[how][0], k = names.indexOf(first);
      await page.keyboard.press('Home');
      for (let i = 0; i < k; i++) await page.keyboard.press('ArrowDown');
      await Promise.all([page.waitForURL(u => String(u).includes('engine=' + first)), page.keyboard.press('Enter')]);
      for (const name of plays[how]) {
        const m = index.matches[names.indexOf(name)];
        const last = name === plays[how][2];
        if (name !== first) await page.goto(base + '?engine=' + name + '&panel=hilg&rate=' + (last ? 120 : 40));
        else await page.goto(base + '?engine=' + name + '&panel=hilg&rate=40');
        await page.waitForFunction(() => window.cmMatch && window.cmMatch.driver && window.cmMatch.driver.engine, null, { timeout: 90000 });
        const live = await page.evaluate(async () => {
          const d = window.cmMatch.driver;
          const c0 = d.state.time;
          await new Promise(ok => setTimeout(ok, 12000));
          const s = d.engine.stats();
          return { worker: d.engine.worker, world: d.engine.world, teams: d.teams.map(x => x.name), mode: d.state.mode,
            clock: [c0, d.state.time], score: d.state.score.slice(), running: d.state.running, error: s.error,
            pitch: [...document.querySelectorAll('canvas.cm-pitch')].some(c => c.getBoundingClientRect().width > 300) };
        });
        const row = { name, live };
        r.matches.push(row);
        await page.screenshot({ path: path.join(shots, how + '-' + name + '-2d.png') });
        assert.strictEqual(live.worker, true, name + ' plays in the worker');
        assert.strictEqual(live.world, name);
        assert.strictEqual(live.mode, 0, 'Full Match');
        assert.ok(live.pitch, '2D pitch canvas');
        assert.ok(live.clock[1] - live.clock[0] >= 120, name + ' clock advances: ' + live.clock);
        assert.ok(!live.error, live.error);
        if (last) {
          // -- full time: the rest at the engine's pace, then the screen there
          const whole = await page.evaluate(async () => {
            const d = window.cmMatch.driver;
            await d.engine.finish();
            await d.seek(200 * 60);
            await new Promise(ok => setTimeout(ok, 500));
            const s = d.engine.stats();
            return { finished: d.state.finished, score: d.state.score.slice(), ended: s.ended, error: s.error, postMatch: s.postMatch && s.postMatch.ran };
          });
          row.whole = whole;
          await page.waitForTimeout(1500);
          await page.screenshot({ path: path.join(shots, how + '-' + name + '-full-time.png') });
          assert.ok(whole.finished && whole.ended && !whole.error, JSON.stringify(whole));
          assert.deepStrictEqual(whole.score, m.score, name + ' score as the original played it');
          // -- back to the list, the match chosen
          await Promise.all([page.waitForURL(u => String(u).includes('pick')), page.click('button[aria-label="返回比赛列表"]')]);
          await page.waitForFunction(() => window.cmPicker, null, { timeout: 60000 });
          r.back = await page.evaluate(() => window.cmPicker.chosen && window.cmPicker.chosen.name);
          assert.strictEqual(r.back, name);
          await page.screenshot({ path: path.join(shots, how + '-02-back.png') });
        }
      }
      r.errors = errors;
      r.fetched = fetched;
      await page.close();
      assert.deepStrictEqual(errors, [], how + ' console errors');
      assert.deepStrictEqual(fetched, [], how + ': nothing fetched beyond the page');
    }
  } finally {
    fs.writeFileSync(path.join(shots, 'h1-report.json'), JSON.stringify(report, null, 1));
    await browser.close();
    server.close();
  }
});
