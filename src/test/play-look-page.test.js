// P6-LOOK: the in-match tactics screen's look against the original's
// (copy/web-ref/index.md §15) on the built play page (CM_BROWSER=1;
// dist/cm0304-play.html). The a2 match of play-subs-page.test.js (FA Cup,
// pair 40, the human away, seeds 115,202): the screen opens by itself at
// the injury at tick 6989.
//   D1 subtitle: the tactic's name, " [Modified]"; no count of subs left
//   D2 number buttons and the captain tag: the skin's tactics/ pictures
//   D3 a bullet on the rows of the men on the pitch
//   D4 one icon per row (sub_off, sub_on, injured ...), no text marks
//   D5 rating for men who have played, condition % for all
//   D6 the captain taken off: the tag moves at once (first row on the pitch)
//   D7/D8 the message boxes: centred, opaque, yellow title, buttons right,
//         the whole stage dimmed, above everything (the captain tag too)
//   D9 pitch labels "Surname, I"; the injured man's dot faded
//   D10 the menu bar's top box: day, date, kick-off time
// Screenshots .playwright-mcp/p6look-*.png.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const PAGE = process.env.CM_PLAY_PAGE ? path.resolve(process.env.CM_PLAY_PAGE) : path.join(ROOT, 'dist', 'cm0304-play.html');
const A = path.join(ROOT, 'copy/i1/p6s-a-920001');
const GROUP = 'chelsea-20221231/466', PAIR = 40, SEEDS = [115, 202];
const skip = (process.env.CM_BROWSER !== '1' && 'set CM_BROWSER=1') ||
  (!fs.existsSync(PAGE) && 'dist/cm0304-play.html missing (python3 -I src/build_pages.py --play)') ||
  (!fs.existsSync(path.join(A, 'pre.json.gz')) && 'copy/i1/p6s-a-920001 missing (tools/match-oracle/play_verify.js)');

test('play page: the tactics screen looks like the original (list, icons, captain, boxes, pitch labels, date)', { skip, timeout: 900000 }, async t => {
  const { playwright, launch, serve } = require('./browser-kit.js');
  const pw = playwright();
  if (!pw) { t.skip('Playwright not found'); return; }
  const shots = path.join(ROOT, '.playwright-mcp');
  fs.mkdirSync(shots, { recursive: true });
  const server = await serve(path.dirname(PAGE));
  const browser = await launch(pw);
  try {
    const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    const shot = name => page.screenshot({ path: path.join(shots, 'p6look-' + name + '.png') });
    await page.goto(`http://127.0.0.1:${server.address().port}/${path.basename(PAGE)}?seeds=${SEEDS.join(',')}&rate=200`);
    await page.waitForFunction(() => window.cmPlay && cmPlay.start, null, { timeout: 60000 });
    await page.evaluate(([key, k]) => {
      const g = CM_PLAY_POOL.groups.find(x => x.key === key), p = g.pairs[k], st = cmPlay.start;
      st.choose(st.clubs.find(c => c.group === g.key && c.id === p[0]).key);
      st.choose(st.clubs.find(c => c.group === g.key && c.id === p[1]).key);
      st.setSide(1);
      st.go();
    }, [GROUP, PAIR]);
    await page.waitForSelector('.cm-tac', { timeout: 90000 });
    await page.evaluate(() => cmPlay.tactics.action('cocc'));
    await page.waitForFunction(() => cmPlay.driver && !cmPlay.tactics && !document.querySelector('.cm-play-loading'), null, { timeout: 90000 });
    await page.evaluate(() => cmPlay.driver.play());
    await page.waitForFunction(() => cmPlay.forced.length > 0 && cmPlay.tactics, null, { timeout: 300000, polling: 200 });
    await page.waitForTimeout(300);

    // everything the checks need, read from the page
    const read = () => page.evaluate(() => {
      const st = cmPlay.driver.commands.held.state, squad = cmPlay.driver.teams[1].squad;
      const idOf = i => { const q = st.players.find(p => p.index === i); const p = q && squad.find(x => x.uid === q.uid); return p ? p.id : null; };
      const rows = [...document.querySelectorAll('.cm-tac-row')].map(r => {
        const b = r.querySelector('.cm-tac-num'), pic = r.querySelector('.cm-tac-cell.icon .cm-tac-pic');
        const bullet = r.querySelector('.cm-tac-cell.bullet .cm-tac-pic');
        const cells = [...r.querySelectorAll('.cm-tac-cell')];
        const capt = r.querySelector('.cm-tac-capt');
        return { id: r.dataset.id, on: r.dataset.on === '1', icon: r.dataset.icon || null, iconPic: pic ? pic.dataset.pic : null,
          iconImg: pic ? /url\(/.test(pic.style.backgroundImage) : null,
          skin: b.dataset.skin, skinImgs: [...b.querySelectorAll('.sk3 > .sk')].filter(x => /url\(/.test(x.style.backgroundImage)).length,
          bullet: bullet ? /url\(/.test(bullet.style.backgroundImage) : false,
          capt: capt ? { imgs: [...capt.querySelectorAll('.sk3 > .sk')].filter(x => /url\(/.test(x.style.backgroundImage)).length, text: capt.textContent } : null,
          name: cells.find(c => c.classList.contains('name')).textContent, nameColour: getComputedStyle(cells.find(c => c.classList.contains('name'))).color,
          rat: r.querySelector('.cm-tac-cell.rat').textContent, cond: r.querySelector('.cm-tac-cell.cond').textContent, text: r.textContent };
      });
      const dots = [...document.querySelectorAll('.cm-tac-dot')].map(d => ({ id: d.dataset.id, injured: d.classList.contains('injured'),
        opacity: +getComputedStyle(d).opacity, label: d.nextElementSibling ? d.nextElementSibling.textContent : null }));
      const date = document.querySelector('.cm-tac-date');
      return {
        subtitle: document.querySelector('.cm-tac-h2').textContent, subsLeft: document.querySelector('.cm-tac').dataset.subsLeft,
        tacticName: st.tacticName, nameT: CMPlayText.t(st.tacticName), modified: CMPlayText.t('Modified'), capWord: CMPlayText.t('Capt<COMMENT short for captain>'),
        captainIndex: st.captainIndex, idx: Object.fromEntries(st.players.map(p => [idOf(p.index), p.index])),
        players: Object.fromEntries(st.players.map(p => [p.index, { rating: p.rating, condition: p.condition, injured: p.injuredMin }])),
        initials: Object.fromEntries(squad.map(p => [p.id, p.initialName || null])),
        rows, dots, date: date ? [...date.children].map(c => c.textContent) : null,
        clockHidden: [...document.querySelectorAll('[data-id="mttm"] .lbl')].every(l => l.style.visibility === 'hidden'),
        fixtureDate: cmPlay.driver.state.fixture && cmPlay.driver.state.fixture.siDate || null,
      };
    });
    const r0 = await read();
    const row = (r, i) => r.rows.find(x => r.idx[x.id] === i);

    // D1
    assert.ok(r0.tacticName.length > 0, 'the engine has the tactic name');
    assert.strictEqual(r0.subtitle, r0.nameT, 'subtitle = the tactic name only');
    assert.strictEqual(r0.subsLeft, '3', 'subs left kept as data');
    // D2, D3
    for (const x of r0.rows) {
      assert.strictEqual(x.skin, x.on ? 'tactics/on' : 'tactics/off', x.name);
      assert.strictEqual(x.skinImgs, 3, 'a 3-slice skin button');
      assert.strictEqual(x.bullet, x.on, 'bullet iff on the pitch: ' + x.name);
    }
    assert.strictEqual(r0.rows.filter(x => x.on).length, 11);
    // D4
    assert.strictEqual(row(r0, 10).icon, 'injured');
    for (const x of r0.rows) {
      if (x.icon) { assert.strictEqual(x.iconPic, 'tactics/' + x.icon); assert.ok(x.iconImg, 'skin picture'); }
      assert.ok(!/[■✚←→]/.test(x.text), 'no text marks: ' + x.text);
    }
    // D5
    for (const x of r0.rows) {
      const p = r0.players[r0.idx[x.id]];
      assert.strictEqual(x.cond, p.condition + '%');
      assert.strictEqual(x.rat, x.on ? String(p.rating) : '', 'rating only for men who have played: ' + x.name);
    }
    // D6 (opening): the engine's captain
    const capRows = r0.rows.filter(x => x.capt);
    assert.strictEqual(capRows.length, 1);
    assert.strictEqual(r0.idx[capRows[0].id], r0.captainIndex);
    assert.strictEqual(capRows[0].capt.imgs, 3, 'captain tag from tactics/captain_*');
    assert.strictEqual(capRows[0].capt.text, r0.capWord);
    // D9
    assert.strictEqual(r0.dots.length, 11);
    for (const d of r0.dots) {
      assert.ok(r0.initials[d.id], 'the person has "Surname, I"');
      assert.strictEqual(d.label, r0.initials[d.id]);
      assert.strictEqual(d.injured, !!r0.players[r0.idx[d.id]].injured);
      if (d.injured) assert.ok(d.opacity < 0.7, 'faded');
    }
    // D10
    if (r0.fixtureDate) {
      assert.ok(r0.date && r0.date.length >= 2, 'day and date shown');
      assert.match(r0.date[1], /^\d{1,2}\.\d{1,2}\.\d{4}$/);
      assert.ok(r0.clockHidden, 'the clock gives way');
    }
    await shot('1-open');

    // drags: 11 onto 1, 12 onto 2, 13 onto 7 (the captain)
    async function drag(a, b) {
      const ia = await page.evaluate(i => { const st = cmPlay.driver.commands.held.state; const q = st.players.find(p => p.index === i);
        return cmPlay.driver.teams[1].squad.find(p => p.uid === q.uid).id; }, a);
      const ib = await page.evaluate(i => { const st = cmPlay.driver.commands.held.state; const q = st.players.find(p => p.index === i);
        return cmPlay.driver.teams[1].squad.find(p => p.uid === q.uid).id; }, b);
      const from = await page.locator(`.cm-tac-num[data-id="${ia}"]`).boundingBox();
      const to = await page.locator(`.cm-tac-row[data-id="${ib}"]`).boundingBox();
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 6 });
      await page.mouse.up();
      await page.waitForTimeout(120);
    }
    assert.strictEqual(r0.captainIndex, 7, 'the a2 match: the captain is squad index 7');
    await drag(11, 1); await drag(12, 2); await drag(13, 7);
    const r1 = await read();
    assert.strictEqual(r1.subtitle, r1.nameT + ' [' + r1.modified + ']');
    assert.strictEqual(r1.subsLeft, '0');
    for (const i of [1, 2, 7]) { const x = row(r1, i); assert.strictEqual(x.icon, 'sub_off'); assert.ok(!x.bullet); assert.strictEqual(x.skin, 'tactics/off'); assert.notStrictEqual(x.nameColour, row(r1, 0).nameColour); assert.ok(x.rat !== '', 'rating kept'); }
    for (const i of [11, 12, 13]) { const x = row(r1, i); assert.strictEqual(x.icon, 'sub_on'); assert.ok(x.bullet); assert.strictEqual(x.skin, 'tactics/on'); assert.strictEqual(x.nameColour, row(r1, 0).nameColour); assert.ok(x.rat !== ''); }
    // D6: the tag moved at once to the first row on the pitch
    const cap1 = r1.rows.filter(x => x.capt);
    assert.strictEqual(cap1.length, 1);
    assert.strictEqual(r1.idx[cap1[0].id], 0);
    await shot('2-three-subs');

    // D7, D8: the fourth substitution's box
    await drag(14, 4);
    const box = await page.evaluate(() => {
      const d = document.querySelector('.cm-tac-dialog'), dim = document.querySelector('.cm-tac-dim'), stage = document.querySelector('.cm-stage');
      const s = stage.getBoundingClientRect(), b = d.getBoundingClientRect(), m = dim.getBoundingClientRect();
      const capt = document.querySelector('.cm-tac-capt').getBoundingClientRect();
      const top = (x, y) => { const e = document.elementFromPoint(x, y); return e ? !!e.closest('.cm-tac-dim, .cm-tac-dialog') : false; };
      const btns = [...d.querySelectorAll('.cm-btn')];
      const last = btns[btns.length - 1].getBoundingClientRect();
      const fill = getComputedStyle(d.querySelector('.cm-tac-dlg-fill')).backgroundColor;
      return { title: d.querySelector('h2').textContent, titleColour: getComputedStyle(d.querySelector('h2')).color,
        titleTop: d.querySelector('h2').getBoundingClientRect().top - b.top, titleCentre: (d.querySelector('h2').getBoundingClientRect().left + d.querySelector('h2').getBoundingClientRect().right) / 2 - (b.left + b.right) / 2,
        text: [...d.querySelectorAll('p')].map(p => p.textContent), textColour: getComputedStyle(d.querySelector('p')).color,
        buttons: btns.map(x => x.textContent), rightGap: b.right - last.right, lastBelowText: last.top >= d.querySelector('p').getBoundingClientRect().bottom - 1,
        centre: [(b.left + b.right) / 2 - (s.left + s.right) / 2, (b.top + b.bottom) / 2 - (s.top + s.bottom) / 2],
        dimCovers: Math.abs(m.left - s.left) < 1 && Math.abs(m.top - s.top) < 1 && Math.abs(m.width - s.width) < 1 && Math.abs(m.height - s.height) < 1,
        overCapt: top(capt.left + capt.width / 2, capt.top + capt.height / 2), overNav: top(s.left + 40, s.top + 300), overTitle: top(s.left + s.width / 2, s.top + 30),
        fill, skin: [...d.querySelectorAll(':scope > .sk3 > .sk')].filter(x => /url\(/.test(x.style.backgroundImage)).length,
        okWord: CMPlayText.t('OK'), noMore: CMPlayText.t(CMTacticsModel.SUB_MSG.noMore), subTitle: CMPlayText.t(CMTacticsModel.SUB_MSG.title) };
    });
    assert.strictEqual(box.title, box.subTitle);
    assert.deepStrictEqual(box.buttons, [box.okWord], 'one button, the .ltf "OK"');
    const [tr, tg, tb] = box.titleColour.match(/\d+/g).map(Number);
    assert.ok(tr > 200 && tg > 200 && tb < 120, 'yellow title ' + box.titleColour);
    assert.ok(box.titleTop < 4, 'the title sits on the top border');
    assert.ok(Math.abs(box.titleCentre) < 2, 'title centred');
    assert.ok(/255, 255, 255/.test(box.textColour), 'white text ' + box.textColour);
    assert.ok(box.rightGap < 30 && box.lastBelowText, 'button right-aligned on the last row');
    assert.ok(Math.abs(box.centre[0]) < 2 && Math.abs(box.centre[1]) < 2, 'centred on the screen ' + box.centre);
    assert.ok(box.dimCovers, 'the whole stage dimmed');
    assert.ok(box.overCapt && box.overNav && box.overTitle, 'box and dim above everything');
    const alpha = /rgba/.test(box.fill) ? +box.fill.match(/[\d.]+\)$/)[0].slice(0, -1) : 1;
    assert.ok(alpha >= 0.85, 'opaque fill ' + box.fill);
    assert.strictEqual(box.skin, 9, 'the skin\'s boxes/dialog 9-slice');
    await shot('3-limit-box');
    await page.evaluate(() => document.querySelector('.cm-tac-dialog .cm-btn').click());
    assert.strictEqual(await page.$$eval('.cm-tac-dim', e => e.length), 0, 'the dim goes with the box');

    // the Cancel Changes? box: No / Yes on the right
    await page.evaluate(() => cmPlay.tactics.action('cchc'));
    const cancel = await page.evaluate(() => { const d = document.querySelector('.cm-tac-dialog'); return { title: d.querySelector('h2').textContent,
      buttons: [...d.querySelectorAll('.cm-btn')].map(b => b.textContent), want: [CMPlayText.t('Cancel Changes?'), CMPlayText.t('No'), CMPlayText.t('Yes')] }; });
    assert.strictEqual(cancel.title, cancel.want[0]);
    assert.deepStrictEqual(cancel.buttons, cancel.want.slice(1));
    await shot('4-cancel-box');
    await page.evaluate(() => { const b = document.querySelectorAll('.cm-tac-dialog .cm-btn'); b[0].click(); });
    assert.ok(await page.evaluate(() => !!cmPlay.tactics), 'No keeps the screen');
    assert.deepStrictEqual(errors, [], 'console errors');
  } finally {
    await browser.close();
    server.close();
  }
});
