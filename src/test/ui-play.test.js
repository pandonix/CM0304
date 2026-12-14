// Play page (P6-T1): the tactics screen's model, the command adapter, the
// texts from the .ltf, and (CM_BROWSER=1) the page itself at 800 x 600 and
// 1920 x 1080: start screen -> pre-match tactics -> kick off -> Waiting ->
// in-match tactics -> substitution -> Return to match -> full time.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const M = require('../ui/tactics-model.js');
const PC = require('../ui/play-commands.js');
const PT = require('../ui/play-text.js');

const ROOT = path.resolve(__dirname, '..', '..');

function team(nBench) {
  const p = (k, on) => ({ id: 'p' + k, num: k + 1, name: 'P' + k, surname: 'S' + k, pos: k === 0 ? 'GK' : '', played: on });
  const all = Array.from({ length: 11 + (nBench == null ? 5 : nBench) }, (_, k) => p(k, k < 11));
  return { name: 'T', short: 'T', players: all.slice(0, 11), bench: all.slice(11), squad: all };
}

test('model: two starters swap places, the list stays', () => {
  const m = M.create(team(), { inMatch: true });
  const a = Object.assign({}, m.state.place.p1), b = Object.assign({}, m.state.place.p9);
  const order = m.state.rows.map(r => r.id).join();
  assert.equal(m.drop('p1', 'p9').kind, 'swap');
  assert.deepEqual(m.state.place.p1, b);
  assert.deepEqual(m.state.place.p9, a);
  assert.equal(m.state.rows.map(r => r.id).join(), order);
  assert.ok(m.modified());
  assert.deepEqual(m.changes(0).map(c => c.type), ['positions']);
  m.undo();
  assert.ok(!m.modified());
  assert.deepEqual(m.changes(0), []);
});

test('model: in the match a bench player onto a starter is a substitution (rows stay, arrows)', () => {
  const m = M.create(team(), { inMatch: true, subsLeft: 3 });
  const slot = Object.assign({}, m.state.place.p8);
  assert.equal(m.drop('p12', 'p8').kind, 'substitution');
  assert.equal(m.state.place.p8, undefined);
  assert.deepEqual(m.state.place.p12, slot);
  assert.equal(m.row('p8').status, 'off');
  assert.equal(m.row('p12').status, 'on');
  assert.equal(m.state.rows[8].id, 'p8');       // rows keep their places
  assert.deepEqual(m.changes(1), [{ type: 'substitution', team: 1, off: 'p8', on: 'p12' }]);
  // the same works dragged the other way (starter onto bench)
  const m2 = M.create(team(), { inMatch: true });
  assert.equal(m2.drop('p8', 'p12').kind, 'substitution');
  assert.equal(m2.row('p8').status, 'off');
});

test('model: substitutions stop at the limit; used players cannot come back', () => {
  const m = M.create(team(), { inMatch: true, subsLeft: 1 });
  assert.equal(m.drop('p11', 'p5').ok, true);
  const r = m.drop('p12', 'p6');
  assert.equal(r.ok, false);
  assert.equal(r.why, 'no_subs');
  const m2 = M.create(team(), { inMatch: true, used: ['p13'] });
  assert.equal(m2.drop('p13', 'p4').ok, false);
});

test('model: before kick-off a bench player and a starter change places in the list', () => {
  const m = M.create(team(), { inMatch: false });
  assert.equal(m.drop('p11', 'p10').kind, 'lineup');
  assert.equal(m.state.rows[10].id, 'p11');
  assert.equal(m.state.rows[11].id, 'p10');
  const ch = m.changes(0);
  assert.equal(ch[0].type, 'lineup');
  assert.equal(ch[0].starters.length, 11);
  assert.ok(ch[0].starters.includes('p11') && !ch[0].starters.includes('p10'));
});

test('model: a dot snaps to a slot; an occupied slot swaps; the keeper stays in goal', () => {
  const m = M.create(team(), { inMatch: true });
  assert.equal(m.move('p0', { col: 3, row: 2 }), false);
  assert.equal(m.move('p1', { col: 3, row: -1 }), false);
  assert.equal(m.move('p1', { col: 1, row: 2 }), true);
  assert.deepEqual(m.state.place.p1, { col: 1, row: 2 });
  const other = m.state.place.p9;
  const was = Object.assign({}, m.state.place.p1);
  assert.equal(m.move('p1', other), true);
  assert.deepEqual(m.state.place.p9, was);
  assert.ok(m.canUndo());
  m.undo(); m.undo();
  assert.ok(!m.modified());
});

test('model: Quick Load places the ten outfield players from the formation name', () => {
  for (const name of ['4-4-2', '4-3-3', '3-5-2', '4-2-3-1', '4-1-2-1-2', '5-3-2', '2-3-5']) {
    const s = M.formationSlots(name);
    assert.ok(s, name);
    assert.equal(s.length, 10);
    assert.equal(new Set(s.map(q => q.col + ':' + q.row)).size, 10, name + ' slots distinct');
    const m = M.create(team(), { inMatch: true });
    assert.ok(m.quickLoad(name));
    const places = Object.values(m.state.place);
    assert.equal(places.filter(q => q.row === -1).length, 1);
    assert.equal(new Set(places.map(q => q.col + ':' + q.row)).size, 11);
    assert.equal(m.state.tacticName, name);
  }
  assert.equal(M.formationSlots('4-4-3'), null);
  // the stock tactics in the game data, when present
  const dir = path.join(ROOT, 'copy', 'CM0304-MC', 'data', 'tactics');
  if (fs.existsSync(dir)) {
    const names = fs.readdirSync(dir).filter(n => /\.tac$/.test(n)).map(n => n.replace(/\.tac$/, ''));
    assert.ok(names.length > 20);
    for (const n of names) assert.ok(M.formationSlots(n), 'stock tactic ' + n);
  }
});

test('model: team instructions set, cleared and undone', () => {
  const m = M.create(team(), { inMatch: true });
  assert.ok(m.setInstruction('instructions', 'ctme', '24'));
  assert.ok(!m.setInstruction('instructions', 'ctme', '24'));
  assert.ok(m.setInstruction('setPieces', 'cpcl', '1'));
  assert.deepEqual(m.changes(0), [{ type: 'tactics', team: 0, instructions: { ctme: '24' }, setPieces: { cpcl: '1' } }]);
  assert.ok(m.setInstruction('instructions', 'ctme', null));
  assert.equal(m.state.instructions.ctme, undefined);
  m.undo(); m.undo(); m.undo();
  assert.ok(!m.modified());
});

test('kick-off positions: lines by depth, columns across', () => {
  // a 4-4-2 at kick-off: four deep, four in the middle, two up front
  const pts = [[100, 100], [100, 280], [100, 470], [100, 650], [300, 100], [300, 280], [300, 470], [300, 650], [480, 300], [480, 450]]
    .map(([d, a]) => ({ d, a }));
  const s = M.slotsFromFrame(pts);
  assert.deepEqual(s.map(q => q.row), [1, 1, 1, 1, 3, 3, 3, 3, 5, 5]);
  assert.deepEqual(s.slice(0, 4).map(q => q.col), [0, 2, 4, 6]);
});

test('commands: routes to the mock driver, the page, or reports pending', () => {
  const calls = [];
  const drv = { state: { time: 10 }, applyChange: c => { calls.push(c); return true; } };
  const mock = PC.create(drv, { mock: true });
  assert.equal(mock.apply({ type: 'substitution', team: 0, off: 'a', on: 'b' }).via, 'driver');
  assert.equal(calls.length, 1);
  assert.equal(mock.apply({ type: 'tactics', team: 0 }).via, 'page');
  const eng = PC.create({ state: { time: 0 } }, { mock: false });
  const r = eng.apply({ type: 'substitution', team: 0, off: 'a', on: 'b' });
  assert.equal(r.ok, false);
  assert.equal(r.pending, true);
  assert.equal(eng.log.length, 1);
});

test('texts: the tactics screen strings come from the original .ltf', { skip: !fs.existsSync(path.join(ROOT, 'copy', 'ui-build', 'play-data.js')) && 'run node src/ui/play-gen.js (needs copy/)' }, () => {
  const src = fs.readFileSync(path.join(ROOT, 'copy', 'ui-build', 'play-data.js'), 'utf8');
  const doc = JSON.parse(src.slice(src.indexOf('=') + 1).trim().replace(/;$/, ''));
  for (const k of ['Back To Match', 'Confirm', 'Undo Last', 'Cancel', 'Team Selection', 'Return to match?', 'Cancel Changes?',
    'Modified', 'Waiting', 'Yes', 'No', '<%team#1-short> Tactics', 'You have made tactical changes.']) {
    assert.ok(doc.lang[k], 'ltf has ' + k);
    assert.ok(PT.KEYS.includes(k));
  }
  PT.install(doc.lang);
  assert.notEqual(PT.t('Confirm'), 'Confirm');
  assert.ok(PT.t('<%team#1-short> Tactics', { team: 'X' }).startsWith('X'));
  // the screen definition the page lays out
  assert.ok(doc.trees.tactics && doc.trees.teamInstructions && doc.trees.teamSetPieces);
  assert.ok(Array.isArray(doc.stock) && doc.stock.length > 20);
  assert.ok(doc.pool && (doc.pool.kind === 'pool' || doc.pool.kind === 'worlds'));
});

// ------------------------------------------------------------ browser ---
const BROWSER = process.env.CM_BROWSER === '1';
const haveData = fs.existsSync(path.join(ROOT, 'copy', 'ui-build', 'match-data.js')) && fs.existsSync(path.join(ROOT, 'copy', 'ui-build', 'play-data.js'));

async function drag(page, from, to) {
  const a = await page.locator(from).boundingBox(), b = await page.locator(to).boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2 + 5, (a.y + b.y) / 2, { steps: 5 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 5 }); await page.mouse.up();
}

// The whole flow; returns what the page recorded.
async function flow(page, shots, tag, toFullTime) {
  // a pair with an engine world (pool club names match the world's)
  const pair = await page.evaluate(() => {
    const P = window.CM_PLAY_DATA.pool, w = P.worlds[0];
    const find = c => cmPlay.start.clubs.find(q => q.save === w.save && (P.kind === 'worlds' ? q.id === c.id : q.name === c.name));
    return [find(w.home).key, find(w.away).key];
  });
  await page.evaluate(([h, a]) => { cmPlay.start.search(''); cmPlay.start.choose(h); cmPlay.start.choose(a); cmPlay.start.setSide(0); }, pair);
  if (shots) await page.screenshot({ path: shots + tag + '-1-start.png' });
  await page.evaluate(() => cmPlay.start.go());
  await page.waitForSelector('.cm-tac', { timeout: 60000 });
  if (shots) await page.screenshot({ path: shots + tag + '-2-prematch.png' });
  // a tactics change: Quick Load 4-3-3 and Mentality Attacking
  await page.click('[data-act="film"]'); await page.hover('.cm-menu-item[data-id="fqui"]');
  await page.click('.cm-tac-stock .cm-menu-item[data-id="4-3-3"]');
  await page.click('[data-act="sein"]'); await page.click('.cm-menu-item[data-id="tetb"]');
  await page.click('.cm-tac-check >> nth=4'); await page.click('[data-act="mtme"]'); await page.click('.cm-menu-item[data-id="24"]');
  if (shots) await page.screenshot({ path: shots + tag + '-3-instructions.png' });
  await page.click('[data-act="cocc"]');
  await page.click('.cm-tac-dialog .cm-btn >> nth=1');
  await page.waitForSelector('.cm-tac', { state: 'detached' });
  await page.evaluate(() => cmPlay.driver.play());
  await page.waitForFunction(() => cmPlay.driver.state.time > 60, null, { timeout: 60000 });
  await page.click('[data-id="htac"] button');
  const label = await page.$eval('[data-id="htac"] .lbl', e => e.textContent);
  if (shots) await page.screenshot({ path: shots + tag + '-4-waiting.png' });
  await page.waitForSelector('.cm-tac', { timeout: 120000 });
  const paused = await page.evaluate(() => !cmPlay.driver.state.running);
  const ids = await page.$$eval('.cm-tac-row', rs => rs.map(r => r.dataset.id));
  await drag(page, `.cm-tac-num[data-id="${ids[11]}"]`, `.cm-tac-row[data-id="${ids[9]}"]`);
  // P6-LOOK: the arrows are the skin's sub_off / sub_on pictures in the icon column
  const arrows = await page.$$eval('.cm-tac-row[data-icon]', rs => rs.map(r => r.dataset.icon));
  if (shots) await page.screenshot({ path: shots + tag + '-5-substitution.png' });
  await page.click('[data-act="cocc"]');
  const dialogText = await page.$eval('.cm-tac-dialog', d => d.textContent);
  if (shots) await page.screenshot({ path: shots + tag + '-6-return.png' });
  await page.click('.cm-tac-dialog .cm-btn >> nth=1');
  await page.waitForSelector('.cm-tac', { state: 'detached' });
  const after = await page.evaluate(() => ({ running: cmPlay.driver.state.running, log: cmPlay.commands.log.map(l => [l.change.type, l.res.via, l.res.pending]),
    subs: cmPlay.driver.state.incidents.filter(i => i.type === 'substitution').length }));
  let finished = false;
  if (toFullTime) {
    await page.evaluate(() => cmPlay.driver.play());
    await page.waitForFunction(() => cmPlay.driver.state.finished, null, { timeout: toFullTime, polling: 500 });
    finished = true;
    if (shots) await page.screenshot({ path: shots + tag + '-7-fulltime.png' });
  }
  return { label, paused, arrows, dialogText, after, finished };
}

for (const [w, h] of [[800, 600], [1920, 1080]]) {
  test('page ' + w + 'x' + h + ': mock driver, the whole match', { skip: (!BROWSER && 'set CM_BROWSER=1') || (!haveData && 'needs src/build.py and play-gen.js output'), timeout: 240000 }, async () => {
    const K = require('./browser-kit.js');
    const pw = K.playwright();
    if (!pw) return;
    const br = await K.launch(pw), srv = await K.serve(ROOT);
    try {
      const page = await br.newPage({ viewport: { width: w, height: h } });
      const errors = [];
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
      page.on('pageerror', e => errors.push(String(e)));
      await page.goto('http://127.0.0.1:' + srv.address().port + '/src/play.html?mock=1&rate=300');
      await page.waitForFunction(() => window.cmPlay && cmPlay.start, null, { timeout: 30000 });
      const shots = path.join(ROOT, 'copy', 'ui-qa', 't1') + '/';
      fs.mkdirSync(shots, { recursive: true });
      const r = await flow(page, shots, 'mock-' + w, 120000);
      assert.ok(r.label && r.label.length > 0, 'the button says Waiting');
      assert.ok(r.paused, 'the match is paused while the tactics screen is open');
      assert.deepEqual(r.arrows.sort(), ['sub_off', 'sub_on']);
      assert.ok(r.dialogText.length > 4);
      assert.equal(r.after.running, false, 'back paused');
      assert.equal(r.after.subs, 1, 'the mock driver made the substitution');
      assert.deepEqual(r.after.log.map(l => l[0]), ['positions', 'tactics', 'substitution']);
      assert.ok(r.finished);
      // the stage fills the window (web scaling) with the tactics screen gone
      assert.equal(await page.$$eval('.cm-tac', e => e.length), 0);
      assert.deepEqual(errors, []);
    } finally { await br.close(); srv.close(); }
  });
}

test('page 1024x768: engine driver, tactics and a substitution (pending until P6-O1)', { skip: (!BROWSER && 'set CM_BROWSER=1') || (!haveData && 'needs build output') || (!fs.existsSync(path.join(ROOT, 'copy', 'engine-worlds')) && 'no engine worlds'), timeout: 300000 }, async () => {
  const K = require('./browser-kit.js');
  const pw = K.playwright();
  if (!pw) return;
  const br = await K.launch(pw), srv = await K.serve(ROOT);
  try {
    const page = await br.newPage({ viewport: { width: 1024, height: 768 } });
    const errors = [];
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto('http://127.0.0.1:' + srv.address().port + '/src/play.html?rate=120&worlds=1');
    await page.waitForFunction(() => window.cmPlay && cmPlay.start, null, { timeout: 30000 });
    const full = process.env.CM_PLAY_FULL === '1' ? 280000 : 0;
    const r = await flow(page, path.join(ROOT, 'copy', 'ui-qa', 't1') + '/', 'engine', full);
    console.log('engine flow: ' + JSON.stringify(r.after) + ' commits ' + JSON.stringify(await page.evaluate(() => cmPlay.commits)));
    assert.ok(r.paused, 'paused at a stoppage');
    // P6-O1's engine side is live when the engine writes stop rows (an
    // engine bundle built with src/io/match-commands.js)
    // and the engine takes commands only for a side with a human manager
    // (MATCH_MANAGER +0x878 bit 0, P6-O1): the sample worlds' sides are
    // mostly computer managed, so the change then stays pending
    const hasO1 = await page.evaluate(() => !!(window.CMCommands && cmPlay.driver.commands && cmPlay.driver.commands.stops().length
      && cmPlay.driver.commands.humanSides()[0]));
    if (!hasO1) {
      const inPlay = await page.evaluate(() => cmPlay.driver.pacing.inPlay());
      assert.equal(inPlay, false, 'the screen opened with the ball out of play');
      for (const l of r.after.log) assert.equal(l[2], true, l[0] + ' reported pending, not faked');
      assert.equal(r.after.subs, 0);
    } else {
      const inMatch = r.after.log.filter(l => l[0] === 'substitution');
      assert.equal(inMatch[0][1], 'engine');
      await page.waitForFunction(() => cmPlay.commits.length > 0, null, { timeout: 30000 });
      assert.ok(await page.evaluate(() => cmPlay.commits[0].ok), 'the engine took the batch');
    }
    assert.deepEqual(errors, []);
  } finally { await br.close(); srv.close(); }
});

test('model: kept places with a player missing keep the others and give him a free slot', () => {
  const tm = team();
  const kept = { p0: M.GK };
  for (let k = 1; k < 10; k++) kept['p' + k] = { col: (k * 3) % 7, row: 1 + (k % 5) };
  const m = M.create(tm, { inMatch: true, slots: kept });
  for (let k = 1; k < 10; k++) assert.deepEqual(m.state.place['p' + k], kept['p' + k]);
  const p10 = m.state.place.p10;
  assert.ok(p10 && p10.row >= 0);
  assert.equal(new Set(Object.values(m.state.place).map(q => q.col + ':' + q.row)).size, 11);
});
