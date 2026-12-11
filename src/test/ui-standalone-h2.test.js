// P6-H2: the standalone play page (src/build_pages.py --play ->
// dist/cm0304-play.html), one file with nothing fetched.
//
// Node: the page carries what play.html loads by path: no data tag left, the
// play data and the pool of new matches (copy/ui-build/play-data.js,
// play-pool.js) inlined as they are, the play scripts and the engine bundle
// with the new-match modules. Skipped without the build.
//
// Browser (CM_BROWSER=1), over http and from file://, in headless Chromium
// (src/test/browser-kit.js): the start screen lists only the opponents
// compose() accepts; a pair is chosen with the player managing the away
// side; before kick-off Mentality Attacking goes in (the kick-off is built
// again with it); the match plays at a fast ?rate= in the engine's worker
// (made from a Blob); "<team> Tactics" waits for the next stop, where a
// substitution and Mentality Defensive go in; the newcomer is on the pitch
// after the stop; the match reaches full time with the post-match step; no
// console errors and no request beyond the page.
// The page's kick-off equals the node path: the kick-off document built on
// the page from the match's own spec has the memory hash (SHA-256 of every
// segment, and of the rest of the document) of new-match.js buildDoc under
// node for the same pair, seeds and team word; that document equals
// compose + match-world.js buildFromPkm (the node path, as new-match.test.js
// checks); and the first frames the worker played equal node's from it.
// Screenshots and a report: copy/ui-qa/h2/.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..', '..');
const PAGE = process.env.CM_H2_PAGE || path.join(ROOT, 'dist', 'cm0304-play.html');   // CM_H2_PAGE: another build (reverse checks)
const POOL = path.join(ROOT, 'copy', 'ui-build', 'play-pool.js');
const PLAYDATA = path.join(ROOT, 'copy', 'ui-build', 'play-data.js');
const PRE = path.join(ROOT, 'copy/wholejs/new-1-900001-on/pre.json.gz');
const havePage = fs.existsSync(PAGE) && fs.existsSync(POOL) && fs.existsSync(PLAYDATA);
const pageSkip = havePage ? false : 'dist/cm0304-play.html or copy/ui-build/play-*.js missing (python3 -I src/build_pages.py --play)';
const GROUP = 'chelsea-20221231/441', PAIR = 3, SEEDS = [101, 7];
const FRAMES = 300;      // the first frames compared with node's (well before the stop)

let poolCache = null;
function pool() {
  if (!poolCache) {
    const text = fs.readFileSync(POOL, 'utf8');
    const i = text.indexOf('window.CM_PLAY_POOL = ');
    poolCache = JSON.parse(text.slice(i + 'window.CM_PLAY_POOL = '.length).replace(/;\s*$/, ''));
  }
  return poolCache;
}

// the memory hash of a kick-off document (the same in the page, see below)
function docHash(doc) {
  const meta = JSON.stringify(doc, (k, v) => (v instanceof Uint8Array ? v.length : v));
  return { meta: crypto.createHash('sha256').update(meta).digest('hex'),
    segments: doc.segments.map(s => ({ name: s.name || 'heap', size: s.size, sha: crypto.createHash('sha256').update(s.data).digest('hex') })) };
}

test('the play page carries everything play.html loads by path', { skip: pageSkip }, () => {
  const html = fs.readFileSync(PAGE, 'utf8');
  assert.ok(!/<script src="[^"]*" data-build=/.test(html), 'a data tag left');
  assert.ok(!/<link rel="stylesheet" href=/.test(html), 'a stylesheet left');
  const src = fs.readFileSync(path.join(__dirname, '..', 'play.html'), 'utf8');
  for (const m of src.matchAll(/<script src="(ui\/[^"]+)"><\/script>/g)) assert.ok(html.includes('/* ' + m[1] + ' */'), m[1]);
  for (const f of [POOL, PLAYDATA]) {
    const text = fs.readFileSync(f, 'utf8').replace(/<\/script/g, '<\\/script').replace(/<!--/g, '<\\!--');
    assert.ok(html.includes('<script>\n' + text + '\n</script>'), path.basename(f) + ' inlined as it is');
  }
  for (const m of ['io/new-match.js', 'io/compose.js', 'io/kickoff-build.js']) assert.ok(html.includes('CMEngineModules.define(' + JSON.stringify(m)), m);
});

const browserSkip = (!process.env.CM_BROWSER ? 'set CM_BROWSER=1 to run the page check' : false) || pageSkip;

test('the play page over http and from file://: pick, pre-match change, sub and mentality at a stop, full time; kick-off as node',
  { skip: browserSkip, timeout: 1200000 }, async t => {
    const { playwright, launch, serve } = require('./browser-kit.js');
    const pw = playwright();
    if (!pw) { t.skip('Playwright not found'); return; }
    const shots = path.join(ROOT, 'copy', 'ui-qa', 'h2');
    fs.mkdirSync(shots, { recursive: true });
    const server = await serve(ROOT);
    const browser = await launch(pw);
    const report = { page: path.relative(ROOT, PAGE), size: fs.statSync(PAGE).size, runs: {} };
    const bases = {
      http: `http://127.0.0.1:${server.address().port}/` + path.relative(ROOT, PAGE).split(path.sep).join('/'),
      file: require('node:url').pathToFileURL(PAGE).href,
    };
    try {
      for (const [how, base] of Object.entries(bases)) {
        const r = report.runs[how] = {};
        const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
        const errors = [], fetched = [];
        page.on('pageerror', e => errors.push(String(e)));
        page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
        page.on('request', q => { const u = q.url(); if (!u.startsWith('data:') && !u.startsWith('blob:') && u.split('?')[0] !== base) fetched.push(u); });
        const shot = name => page.screenshot({ path: path.join(shots, how + '-' + name + '.png') });

        // -- the start screen: two clubs, the away side
        const t0 = Date.now();
        await page.goto(base + '?seeds=' + SEEDS.join(',') + '&rate=150');
        await page.waitForFunction(() => window.cmPlay && cmPlay.start, null, { timeout: 60000 });
        r.startSeconds = (Date.now() - t0) / 1000;
        const pick = await page.evaluate(([key, k]) => {
          const g = CM_PLAY_POOL.groups.find(x => x.key === key), p = g.pairs[k], st = cmPlay.start;
          st.choose(st.clubs.find(c => c.group === g.key && c.id === p[0]).key);
          const listed = document.querySelectorAll('.cm-play-club').length;
          st.choose(st.clubs.find(c => c.group === g.key && c.id === p[1]).key);
          st.setSide(1);
          return { listed, valid: g.pairs.filter(q => q[0] === p[0]).length };
        }, [GROUP, PAIR]);
        r.pick = pick;
        assert.strictEqual(pick.listed, pick.valid, 'only the opponents compose() accepts are listed');
        await shot('01-start');

        // -- before kick-off: Mentality Attacking
        await page.evaluate(() => cmPlay.start.go());
        await page.waitForSelector('.cm-tac', { timeout: 90000 });
        const yes = () => page.evaluate(async () => {
          await new Promise(ok => setTimeout(ok, 200));
          const b = [...document.querySelectorAll('.cm-tac-dialog .cm-btn')];
          b[b.length - 1].click();
        });
        await page.evaluate(() => cmPlay.lastModel.setInstruction('instructions', 'ctme', '24'));
        await shot('02-prematch');
        await page.evaluate(() => cmPlay.tactics.action('cocc'));
        await yes();
        await page.waitForFunction(() => cmPlay.newMatch.prematchDone && cmPlay.driver && !document.querySelector('.cm-play-loading') && !cmPlay.tactics,
          null, { timeout: 90000 });
        const pre = await page.evaluate(() => ({ word: cmPlay.prematch.word, humans: cmPlay.driver.commands.humanSides(), worker: cmPlay.driver.engine.worker,
          nm: { key: cmPlay.newMatch.key, k: cmPlay.newMatch.k, human: cmPlay.newMatch.human, seeds: cmPlay.newMatch.seeds, teamWord: cmPlay.newMatch.teamWord } }));
        r.pre = pre;
        assert.deepStrictEqual(pre.humans, [false, true]);
        assert.strictEqual(pre.worker, true, 'the worker (a Blob) built and plays the match');
        assert.deepStrictEqual([pre.nm.key, pre.nm.k, pre.nm.human, pre.nm.seeds], [GROUP, PAIR, 'away', SEEDS]);
        assert.ok(pre.word !== null && pre.nm.teamWord === pre.word, 'the pre-match word went into the build');

        // -- the page's kick-off: memory hash of the document built here from the match's spec
        const pageKick = await page.evaluate(async () => {
          const sp = cmPlay.newMatch.spec;
          const bb = await CMEngineDriver.decode(sp.base);
          const doc = CMEngineModules.require('io/new-match.js').buildDoc(sp, s => bb.get(s)).doc;
          const hex = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('');
          const meta = JSON.stringify(doc, (k, v) => (v instanceof Uint8Array ? v.length : v));
          const segments = [];
          for (const s of doc.segments) segments.push({ name: s.name || 'heap', size: s.size, sha: await hex(s.data) });
          return { meta: await hex(new TextEncoder().encode(meta)), segments, secure: isSecureContext };
        });
        r.kickoff = pageKick;

        // -- play; at minute 20 or later the away side's Tactics waits for a stop
        await page.evaluate(() => cmPlay.driver.play());
        await page.waitForFunction(() => cmPlay.driver.state.time >= 20 * 60, null, { timeout: 120000 });
        await shot('03-live');
        await page.click('[data-id="atac"] button');
        await page.waitForSelector('.cm-tac', { timeout: 120000 });
        const held = await page.evaluate(() => { const c = cmPlay.driver.commands; return { frame: c.held.frame, cursor: cmPlay.driver.cursor(),
          time: cmPlay.driver.state.time, mentality: c.held.state.instructions.mentality, running: cmPlay.driver.state.running }; });
        r.held = held;
        assert.strictEqual(held.mentality, 'attacking', 'the pre-match instruction is the team\'s in the match');
        assert.ok(held.cursor <= held.frame && !held.running, JSON.stringify(held));
        const sub = await page.evaluate(() => {
          const tm = cmPlay.driver.teams[1], off = tm.players[9], on = tm.bench[1];
          const x = cmPlay.lastModel.drop(on.id, off.id);
          cmPlay.lastModel.setInstruction('instructions', 'ctme', '23');
          return { kind: x.kind, off: off.name, on: on.name };
        });
        r.sub = sub;
        assert.strictEqual(sub.kind, 'substitution');
        await shot('04-substitution');
        await page.evaluate(() => cmPlay.tactics.action('cocc'));
        await yes();
        await page.waitForFunction(() => cmPlay.commits.length > 0, null, { timeout: 60000 });
        const commit = await page.evaluate(() => cmPlay.commits[0]);
        r.commit = commit;
        assert.ok(commit.ok, commit.error);
        assert.deepStrictEqual(commit.records.map(x => x.split('@')[0]), ['3', '4']);
        await page.evaluate(() => cmPlay.driver.play());
        await page.waitForFunction(f => cmPlay.driver.cursor() > f + 200, held.frame, { timeout: 60000 });
        const on = await page.evaluate(f => {
          const R = cmPlay.driver.recording;
          const p = R.teams[1].squad.find(q => q.name === cmPlay.driver.teams[1].bench[1].name);
          return { row: R.lineup.find(x => x[0] >= f && x[2] === p.index) || null };
        }, held.frame);
        assert.ok(on.row, 'the substitute takes a place on the pitch after the stop');
        await shot('05-after-sub');

        // -- full time at the page's rate
        await page.waitForFunction(() => cmPlay.driver.state.finished, null, { timeout: 300000, polling: 500 });
        const end = await page.evaluate(() => { const s = cmPlay.driver.engine.stats(); const R = cmPlay.driver.recording;
          return { error: s.error, post: !!(s.postMatch && s.postMatch.ran), score: cmPlay.driver.state.score.slice(),
            first: JSON.stringify(R.frames.slice(0, 300)) }; });
        r.end = { error: end.error, post: end.post, score: end.score };
        await page.waitForTimeout(1000);
        await shot('06-full-time');
        assert.strictEqual(end.error, null);
        assert.ok(end.post, 'the post-match step ran');
        r.errors = errors;
        r.fetched = fetched;
        await page.close();
        assert.deepStrictEqual(errors, [], how + ' console errors');
        assert.deepStrictEqual(fetched, [], how + ': nothing fetched beyond the page');

        // -- node: the same kick-off, by hash; the node path; the first frames
        const PP = require('../../tools/match-oracle/play_pool.js');
        const NM = require('../io/new-match.js');
        const EW = require('../io/engine-world.js');
        const P = pool();
        const g = P.groups.find(x => x.key === GROUP);
        // the page's labels (play-new.js spec): the recording's source name
        const spec = Object.assign(PP.specOf(P, g, g.pairs[PAIR], 'away', SEEDS), { name: 'new match', teamWord: { away: pre.word } });
        const gunzip = s => new Uint8Array(zlib.gunzipSync(Buffer.from(s, 'base64')));
        const built = NM.buildDoc(spec, gunzip);
        const nodeKick = docHash(built.doc);
        assert.deepStrictEqual({ meta: pageKick.meta, segments: pageKick.segments }, nodeKick, how + ': the page\'s kick-off memory hash is node\'s');
        if (fs.existsSync(PRE)) {
          const W = require('../io/match-world.js');
          const C = require('../io/compose.js');
          const x = C.compose(spec.v, spec.w, spec.bSide, spec.ctx, SEEDS, 'away', { teamWord: spec.teamWord });
          const preDoc = Object.assign(W.readDoc(PRE), { restore_is_away: false, club_kits: P.kits[g.save],
            pkm: path.relative(ROOT, path.join(ROOT, 'copy/replay', g.save, 'members', 'x.pkm')) });
          const B = W.buildFromPkm(preDoc, x.bytes);
          assert.deepStrictEqual(PP.compareDoc(built.doc, B.m, B.match), [], 'buildDoc equals the node path (compose + buildFromPkm)');
          r.nodePath = true;
        }
        const L = EW.liveMatch(built.doc, y => y, { checkpointEvery: 1024 });
        while (!L.ended && L.doc.frames.length < FRAMES) L.playOne();
        assert.strictEqual(end.first, JSON.stringify(L.doc.frames.slice(0, FRAMES)), how + ': the worker\'s first frames are node\'s');
      }
    } finally {
      fs.writeFileSync(path.join(shots, 'h2-report.json'), JSON.stringify(report, null, 1));
      await browser.close();
      server.close();
    }
  });
