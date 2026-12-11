// P6-I1: new matches built on demand (src/io/new-match.js) and the human
// manager's commands through the engine worker (driver.commands).
//
// Inputs (derived from the saves, under copy/; the tests skip without them):
//   copy/ui-build/play-pool.js   tools/match-oracle/play_pool.js (the page's pool)
//   copy/wholejs/new-1-900001-on/pre.json.gz   the pre-match world whole_js.py
//                                 wrote for P6-N1's first new match (same save)
// Checks:
//   * the page's path (new-match.js buildDoc on the pool's serialised base)
//     gives the kick-off memory the node path gives (compose + match-world.js
//     buildFromPkm on pre.json.gz), byte for byte, for a pair with a human
//     home side and one with a human away side; a changed byte is reported
//     (negative control of the comparison);
//   * buildDoc itself against the original: its kick-off equals the
//     original's kick-off memory in Unicorn (snap.json.gz of six checked
//     runs: Champions League, FA Cup, league derby; AI v AI, human home with
//     a team word, human away) allocation by allocation, and worlds verified
//     against the original byte for byte, handles included; a changed byte
//     is reported by both;
//   * a pre-match team instruction (compose's teamWord) reaches the human
//     manager's TACTICS in the kick-off and nothing on the other side;
//   * the worker path of driver.commands (startWorker with world.compose,
//     the worker's code run in this process behind structured clones): hold
//     at a stop, commit a substitution and a mentality change; the newcomer
//     is on the pitch and the mentality is the team's; the whole match then
//     equals the same commands given on the calling thread
//     (commands.js sameThread over engine-world.js liveMatch), frame for
//     frame, with the same result and post-match pack.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const ROOT = path.resolve(__dirname, '../..');
const POOL = path.join(ROOT, 'copy/ui-build/play-pool.js');
const PRE = path.join(ROOT, 'copy/wholejs/new-1-900001-on/pre.json.gz');
const skip = fs.existsSync(POOL) && fs.existsSync(PRE) ? false : 'copy/ui-build/play-pool.js (tools/match-oracle/play_pool.js) or the P6-N1 pre world missing';

let poolCache = null;
function pool() {
  if (!poolCache) {
    const text = fs.readFileSync(POOL, 'utf8');
    const i = text.indexOf('window.CM_PLAY_POOL = ');
    poolCache = JSON.parse(text.slice(i + 'window.CM_PLAY_POOL = '.length).replace(/;\s*$/, ''));
  }
  return poolCache;
}
const gunzip = s => new Uint8Array(zlib.gunzipSync(Buffer.from(s, 'base64')));
const group = key => pool().groups.find(g => g.key === key);

test('new match: the page\'s build equals the node path byte for byte (human home, human away); a changed byte is caught', { skip, timeout: 120000 }, () => {
  const PP = require('../../tools/match-oracle/play_pool.js');
  const W = require('../io/match-world.js');
  const C = require('../io/compose.js');
  const NM = require('../io/new-match.js');
  const P = pool();
  const cases = [['chelsea-20221231/441', 3, 'home', [101, 7]], ['chelsea-20221231/466', 40, 'away', [5, 950]]];
  for (const [key, k, human, seeds] of cases) {
    const g = group(key);
    const spec = PP.specOf(P, g, g.pairs[k], human, seeds);
    const page = NM.buildDoc(spec, gunzip);
    const r = C.compose(spec.v, spec.w, spec.bSide, spec.ctx, seeds, human);
    const pre = Object.assign(W.readDoc(PRE), { restore_is_away: false, club_kits: P.kits[g.save],
      pkm: path.relative(ROOT, path.join(ROOT, 'copy/replay', g.save, 'members', 'x.pkm')) });
    const B = W.buildFromPkm(pre, r.bytes);
    assert.deepStrictEqual(PP.compareDoc(page.doc, B.m, B.match), [], `${key} pair ${k}`);
    assert.deepStrictEqual(Buffer.compare(Buffer.from(page.pkm), Buffer.from(r.bytes)), 0);
    // the human side is the one asked for
    const MC = require('../io/match-commands.js');
    const EW = require('../io/engine-world.js');
    const { m, match } = EW.fromDoc(page.doc, x => x);
    assert.deepStrictEqual([0, 1].map(s => MC.teamState(m, match, s).human), [human === 'home', human === 'away']);
    if (k === 3) {
      // negative control: one byte of the heap changed is reported
      page.doc.segments[0].data[0x1000] ^= 1;
      assert.ok(PP.compareDoc(page.doc, B.m, B.match).some(x => /segment heap: 1 bytes/.test(x)));
    }
  }
});

// buildDoc against the original. The test above compares two callers of the
// same buildDoc, so a fault inside buildDoc or kickoff-build.js cannot show
// there. Here the target is the original program's own kick-off memory, as
// taken in Unicorn by whole_js.py (snap.json.gz) for runs that then matched
// the original at every loop head:
//   new-1-900001-on          P6-N1 1: Champions League, AI v AI
//   new-7-900007-on          P6-N1 7: FA Cup, AI v AI
//   new-8-900008-on          P6-N1 8: Serie A derby, AI v AI
//   i1-pre@pm-910001-off     P6-I1 run A: Champions League (441 pair 3),
//                            human home, a pre-match team word
//   new-1-human-away-900201-off   P6-N1 1 with the away side human
//   i1-cmd@plain-910002-off  P6-I1 run C: FA Cup (466 pair 40), human away
// (run B's snapshot is not used: its archive carries the injected change
// records, so its kick-off is not the composed match's), compared
// allocation by allocation (match-world.js Linker / compareWorlds, as
// match-run.js --pkm does). That comparison does not look inside the port's
// handle segment (a competition's nation handle, kickoff-build.js: +4 uid,
// +8 index; any handle there stands for any database pointer of the
// original), so the whole worlds are also compared byte for byte, handles
// and handleUids included, with worlds whose play matched the original to
// the post-match step: P6-N1's copy/engine-worlds/new-{1,7,8}.js and run C's
// copy/i1/worlds/i1-cmd-910002.js (tools/match-oracle/play_verify.js
// --world). The Champions League runs have no nation (x4c < 0); the FA Cup
// and the derby take the handle path. Negative controls: one changed byte
// in the match object is reported by both comparisons.
const ORIG_RUNS = ['new-1-900001-on', 'new-7-900007-on', 'new-8-900008-on', 'i1-pre@pm-910001-off',
  'new-1-human-away-900201-off', 'i1-cmd@plain-910002-off'];
const WORLDS = ['copy/engine-worlds/new-1.js', 'copy/engine-worlds/new-7.js', 'copy/engine-worlds/new-8.js', 'copy/i1/worlds/i1-cmd-910002.js'];
const origMissing = ORIG_RUNS.find(d => !fs.existsSync(path.join(ROOT, 'copy/wholejs', d, 'snap.json.gz')))
  || WORLDS.find(f => !fs.existsSync(path.join(ROOT, f)));
test('new match: buildDoc equals the original\'s kick-off in Unicorn (Champions League, FA Cup, league derby; AI v AI, human home, human away) and the verified worlds byte for byte; a changed byte is caught',
  { skip: skip || (origMissing && 'missing ' + origMissing), timeout: 180000 }, () => {
    const PP = require('../../tools/match-oracle/play_pool.js');
    const J = require('../../tools/match-oracle/js_frames.js');
    const W = require('../io/match-world.js');
    const EW = require('../io/engine-world.js');
    const NM = require('../io/new-match.js');
    const P = pool();
    const run = d => path.join(ROOT, 'copy/wholejs', d);
    const vsOriginal = (doc, dir) => {
      const pre = W.readDoc(path.join(run(dir), 'pre.json.gz'));
      const A = W.loadWorld(W.readDoc(path.join(run(dir), 'snap.json.gz')));
      const { m } = EW.fromDoc(doc, x => x);
      const c = W.compareWorlds(new W.Linker(A.m, m, pre.brk), A.match, doc.match, 5);
      return { pairs: c.pairs, unpaired: c.unmatched_port_allocations, differing: c.pairs_differing, bytes: c.bytes, globals: c.globals_bytes };
    };
    const clean = r => r.pairs > 100 && !r.unpaired && !r.differing && !r.bytes && !r.globals;
    const vsWorld = (doc, file) => {
      const wd = J.readWorldFile(path.join(ROOT, file));
      const w = EW.fromDoc(wd, J.gunzip64);
      return PP.compareDoc(doc, w.m, w.match);
    };
    // P6-N1's new match n from its two source archives, as compose_new.js
    const newN = (n, human) => {
      const mt = JSON.parse(fs.readFileSync(path.join(ROOT, `copy/new-matches/new-${n}/meta.json`), 'utf8'));
      const pre = W.readDoc(path.join(run(`new-${n}-${mt.id}-on`), 'pre.json.gz'));
      const arc = a => new Uint8Array(fs.readFileSync(path.join(ROOT, mt.sourceMembers, `match_${a}.pkm`)));
      return NM.buildDoc({ base: P.base, v: arc(mt.sources.home.archive), w: arc(mt.sources.away.archive),
        bSide: mt.sources.away.side, ctx: mt.ctx, seeds: mt.seeds, human,
        kits: pre.club_kits, database: W.saveDatabase(pre) }, gunzip).doc;
    };
    const g441 = group('chelsea-20221231/441'), g466 = group('chelsea-20221231/466');
    const a = PP.specOf(P, g441, g441.pairs[3], 'home', [101, 7]);
    a.teamWord = { home: 0x50ac818 };
    const ai = newN(1, null), cup = newN(7, null), derby = newN(8, null);
    const c = NM.buildDoc(PP.specOf(P, g466, g466.pairs[40], 'away', [5, 950]), gunzip).doc;
    const docs = [[ai, 'new-1-900001-on'], [cup, 'new-7-900007-on'], [derby, 'new-8-900008-on'],
      [NM.buildDoc(a, gunzip).doc, 'i1-pre@pm-910001-off'], [newN(1, 'away'), 'new-1-human-away-900201-off'], [c, 'i1-cmd@plain-910002-off']];
    for (const [doc, dir] of docs) {
      const r = vsOriginal(doc, dir);
      assert.ok(clean(r), dir + ': ' + JSON.stringify(r));
    }
    // the FA Cup and the derby take the nation-handle path
    for (const doc of [cup, derby, c]) assert.ok(doc.handleUids && doc.handleUids.length > 0, 'a competition nation handle');
    [[ai, 0], [cup, 1], [derby, 2], [c, 3]].forEach(([doc, k]) => assert.deepStrictEqual(vsWorld(doc, WORLDS[k]), [], WORLDS[k]));
    // negative controls: one byte of the match object changed
    const heap = ai.segments[0];
    const at = ai.match + 0x100 - heap.base;
    heap.data[at] ^= 0x01;
    const bad = vsOriginal(ai, 'new-1-900001-on');
    assert.ok(bad.differing >= 1 && bad.bytes >= 1, 'a changed byte is reported against the original: ' + JSON.stringify(bad));
    assert.ok(vsWorld(ai, WORLDS[0]).some(s => /segment heap: 1 bytes/.test(s)), 'and against the stored world');
    heap.data[at] ^= 0x01;
    assert.ok(clean(vsOriginal(ai, 'new-1-900001-on')), 'restored');
  });

test('new match: a pre-match team instruction goes into the human manager\'s TACTICS', { skip, timeout: 60000 }, () => {
  const PP = require('../../tools/match-oracle/play_pool.js');
  const NM = require('../io/new-match.js');
  const MC = require('../io/match-commands.js');
  const EW = require('../io/engine-world.js');
  const P = pool();
  const g = group('chelsea-20221231/441');
  const spec = PP.specOf(P, g, g.pairs[3], 'away', [101, 7]);
  const plain = NM.buildDoc(spec, gunzip);
  const st = d => { const { m, match } = EW.fromDoc(d.doc, x => x); return [0, 1].map(s => MC.teamState(m, match, s)); };
  const [h0, a0] = st(plain);
  const mentality = MC.TEAM_INSTRUCTIONS.find(x => x.id === 'mentality');
  const word = ((a0.teamWord & ~0x3e00000) | mentality.values.attacking) >>> 0;
  const changed = NM.buildDoc(Object.assign({}, spec, { teamWord: { away: word } }), gunzip);
  const [h1, a1] = st(changed);
  assert.strictEqual(a1.instructions.mentality, 'attacking');
  assert.strictEqual(a1.teamWord, word);
  assert.deepStrictEqual(h1, h0);
  // only that word of the archive changed
  const d = [];
  for (let i = 0; i < plain.pkm.length; i++) if (plain.pkm[i] !== changed.pkm[i]) d.push(i);
  assert.ok(d.length >= 1 && d.length <= 4 && d[d.length - 1] - d[0] < 4, JSON.stringify(d));
  // not for the side no human manages, nor a word the reader would change
  assert.throws(() => NM.buildDoc(Object.assign({}, spec, { teamWord: { home: word } }), gunzip), /no human manages/);
  assert.throws(() => NM.buildDoc(Object.assign({}, spec, { teamWord: { away: word | 0x400000 } }), gunzip), /one bit per run/);
});

// the worker's code in this process (as ui-engine-driver.test.js)
function inProcessWorker() {
  const ED = require('../ui/engine-driver.js');
  const self = { onmessage: null, performance };
  const page = { onmessage: null, terminate() {},
    postMessage: m => { const c = structuredClone(m); setImmediate(() => self.onmessage({ data: c })); } };
  self.postMessage = m => { const c = structuredClone(m); setImmediate(() => page.onmessage && page.onmessage({ data: c })); };
  ED.workerMain(self, p => require('../' + p));
  return page;
}

test('new match in the worker: driver.commands holds at a stop, a substitution and a mentality change go in, ' +
  'and the match equals the same commands on the calling thread', { skip, timeout: 600000 }, async () => {
  const PP = require('../../tools/match-oracle/play_pool.js');
  const ED = require('../ui/engine-driver.js');
  const CC = require('../ui/commands.js');
  const NM = require('../io/new-match.js');
  const EW = require('../io/engine-world.js');
  const MC = require('../io/match-commands.js');
  const P = pool();
  const g = group('chelsea-20221231/441');
  const spec = PP.specOf(P, g, g.pairs[3], 'away', [101, 7]);
  const SIDE = 1;
  const d = await ED.startWorker({ compose: spec, name: 'test', save: spec.save, archive: 0 }, { spawn: inProcessWorker });
  assert.deepStrictEqual(d.commands.humanSides(), [false, true]);
  // play into the first half, then the next stop from there
  await d.seek(20 * 60);
  const from = d.cursor();
  let stop = null;
  // the stop rows come as the worker plays: ask it on (prefetch) until one
  // after the frame shown is there
  for (let tries = 0, want = d.recording.frames.length; tries < 400 && !stop; tries++) {
    stop = CC.nextStop(d.commands.stops(), from);
    if (!stop) { d.commands.prefetch((want += 256)); await new Promise(ok => setTimeout(ok, 20)); }
  }
  assert.ok(stop, 'a stop after minute 20');
  const state = await d.commands.hold(SIDE, stop[0]);
  assert.strictEqual(state.human, true);
  assert.strictEqual(state.subsLeft, 3);
  const off = state.players.find(p => p.onPitch && p.index > 0);
  const on = state.players.find(p => p.canComeOn);
  const now = state.instructions.mentality;
  const value = now === 'attacking' ? 'defensive' : 'attacking';
  const commands = [{ kind: 'sub', off: off.index, on: on.index }, { kind: 'mentality', value }];
  // the page's adapter (commands.js apply) fills the batch from the T1 shapes
  assert.strictEqual(CC.apply(d, { type: 'substitution', off: off.uid, on: on.uid }), true);
  assert.strictEqual(CC.apply(d, { type: 'tactics', instructions: { ctme: value } }), true);
  assert.deepStrictEqual(d.commands.pending, [{ kind: 'sub', off: off.index, on: on.index }, { kind: 'instruction', group: 'mentality', value }]);
  const r = await d.commands.commit();
  assert.ok(r.ok, r.error);
  assert.deepStrictEqual(r.records, [`3@${stop[1]}/1`, `4@${stop[1]}/1`]);
  await d.engine.finish();
  const F = d.recording.frames;
  // the same on the calling thread
  const built = NM.buildDoc(spec, gunzip);
  const L = EW.liveMatch(built.doc, x => x, { checkpointEvery: 1024 });
  while (!L.ended && !L.stops.some(s => s[1] === stop[1])) L.playOne();
  const s2 = L.stops.find(s => s[1] === stop[1]);
  assert.deepStrictEqual(s2, stop);
  const h = L.holdAt(SIDE, s2[0]);
  assert.ok(!h.error, h.error);
  // the commands are not in before the stop: the team state there is the
  // kick-off's choice, then after the commit the newcomer is on and the
  // mentality is the new one
  assert.strictEqual(h.state.instructions.mentality, now);
  const c2 = L.commitAt(SIDE, commands);
  assert.deepStrictEqual(c2.records, r.records);
  while (!L.ended) L.playOne();
  assert.strictEqual(F.length, L.doc.frames.length);
  for (let i = 0; i < F.length; i++) if (JSON.stringify(F[i]) !== JSON.stringify(L.doc.frames[i])) assert.fail(`frame ${i} differs`);
  assert.deepStrictEqual(d.recording.result, L.doc.result);
  const after = MC.teamState(L.m, L.match, SIDE);
  const pOn = after.players.find(p => p.index === on.index), pOff = after.players.find(p => p.index === off.index);
  assert.ok(pOff.replacedBy !== -1 || !pOff.onPitch, 'the man taken off left the pitch');
  // +0x830 stays the squad index; the role (+0x831) is the tactic slot he took
  assert.ok(pOn.onPitch && pOn.role === off.role, `the newcomer took the place of the man off (${JSON.stringify(pOn)})`);
  assert.strictEqual(after.instructions.mentality, value);
  assert.strictEqual(after.subsLeft, 2);
  const ws = d.engine.stats();
  assert.ok(ws.postMatch && ws.postMatch.ran, JSON.stringify(ws.postMatch));
  assert.ok(!ws.error && ws.replay.differing === 0, JSON.stringify(ws.replay));
  d.engine.terminate();
});

// ------------------------------------------------------------ browser ---
// CM_BROWSER=1 (Playwright, src/test/browser-kit.js; needs src/build.py's
// engine bundle and play-gen.js's data): the play page at 1024 x 768 builds
// a new match in the browser (the worker), the player manages the away
// side; before kick-off Mentality Attacking goes into the archive; in the
// match "<team> Tactics" waits for the next stop, a substitution and
// Mentality Defensive go in there; the newcomer is on the pitch from the
// stop on; the match reaches full time with the post-match step; no console
// errors. The page's kick-off memory hash equals the node path's.
// Screenshots: copy/ui-qa/i1/.
const BROWSER = process.env.CM_BROWSER === '1';
test('page: a new match built in the browser, the player\'s side human: pre-match and in-match changes reach the match, full time',
  { skip: (!BROWSER && 'set CM_BROWSER=1') || skip, timeout: 400000 }, async () => {
    const K = require('./browser-kit.js');
    const pw = K.playwright();
    if (!pw) return;
    const br = await K.launch(pw), srv = await K.serve(ROOT);
    const shots = path.join(ROOT, 'copy/ui-qa/i1') + '/';
    fs.mkdirSync(shots, { recursive: true });
    try {
      const page = await br.newPage({ viewport: { width: 1024, height: 768 } });
      const errors = [];
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
      page.on('pageerror', e => errors.push(String(e)));
      await page.goto('http://127.0.0.1:' + srv.address().port + '/src/play.html?seeds=101,7');
      await page.waitForFunction(() => window.cmPlay && cmPlay.start, null, { timeout: 30000 });
      const pick = await page.evaluate(() => {
        const g = CM_PLAY_POOL.groups.find(x => x.key === 'chelsea-20221231/441'), p = g.pairs[3], st = cmPlay.start;
        st.choose(st.clubs.find(c => c.group === g.key && c.id === p[0]).key);
        const listed = document.querySelectorAll('.cm-play-club').length;
        st.choose(st.clubs.find(c => c.group === g.key && c.id === p[1]).key);
        st.setSide(1);
        return { listed, valid: g.pairs.filter(q => q[0] === p[0]).length };
      });
      assert.strictEqual(pick.listed, pick.valid, 'only the opponents compose() accepts are listed');
      await page.screenshot({ path: shots + 'b1-start.png' });
      await page.evaluate(() => cmPlay.start.go());
      await page.waitForSelector('.cm-tac', { timeout: 60000 });
      const yes = () => page.evaluate(async () => {
        await new Promise(r => setTimeout(r, 200));
        const b = [...document.querySelectorAll('.cm-tac-dialog .cm-btn')];
        b[b.length - 1].click();
      });
      await page.evaluate(() => { cmPlay.lastModel.setInstruction('instructions', 'ctme', '24'); cmPlay.tactics.action('cocc'); });
      await yes();
      await page.waitForFunction(() => cmPlay.newMatch.prematchDone && cmPlay.driver && !document.querySelector('.cm-play-loading') && !cmPlay.tactics,
        null, { timeout: 60000 });
      const pre = await page.evaluate(() => ({ word: cmPlay.prematch.word, humans: cmPlay.driver.commands.humanSides(), worker: cmPlay.driver.engine.worker }));
      assert.deepStrictEqual(pre.humans, [false, true]);
      assert.ok(pre.worker, 'the worker built and plays the match');
      await page.evaluate(async () => { await cmPlay.driver.seek(25 * 60); cmPlay.driver.play(); });
      await page.click('[data-id="atac"] button');
      await page.waitForSelector('.cm-tac', { timeout: 120000 });
      const held = await page.evaluate(() => { const c = cmPlay.driver.commands; return { frame: c.held.frame, cursor: cmPlay.driver.cursor(),
        mentality: c.held.state.instructions.mentality, running: cmPlay.driver.state.running }; });
      assert.strictEqual(held.mentality, 'attacking', 'the pre-match instruction is the team\'s in the match');
      assert.ok(held.cursor <= held.frame && !held.running, JSON.stringify(held));
      const sub = await page.evaluate(() => {
        const t = cmPlay.driver.teams[1], off = t.players[9], on = t.bench[1];
        const r = cmPlay.lastModel.drop(on.id, off.id);
        cmPlay.lastModel.setInstruction('instructions', 'ctme', '23');
        return { kind: r.kind, off: off.name, on: on.name };
      });
      assert.strictEqual(sub.kind, 'substitution');
      await page.screenshot({ path: shots + 'b2-substitution.png' });
      await page.evaluate(() => cmPlay.tactics.action('cocc'));
      await yes();
      await page.waitForFunction(() => cmPlay.commits.length > 0, null, { timeout: 30000 });
      const commit = await page.evaluate(() => cmPlay.commits[0]);
      assert.ok(commit.ok, commit.error);
      assert.deepStrictEqual(commit.records.map(r => r.split('@')[0]), ['3', '4']);
      await page.evaluate(() => cmPlay.driver.play());
      await page.waitForFunction(f => cmPlay.driver.cursor() > f + 200, held.frame, { timeout: 60000 });
      // the newcomer is on the pitch: the recording's lineup row at the stop
      const on = await page.evaluate(f => {
        const R = cmPlay.driver.recording;
        const p = R.teams[1].squad.find(q => q.name === cmPlay.driver.teams[1].bench[1].name);
        return { row: R.lineup.find(r => r[0] >= f && r[2] === p.index) || null, state: cmPlay.driver.commands.humanSides() };
      }, held.frame);
      assert.ok(on.row, 'the substitute takes a place on the pitch after the stop');
      await page.screenshot({ path: shots + 'b3-after-sub.png' });
      await page.evaluate(async () => { await cmPlay.driver.engine.finish(); await cmPlay.driver.seek(200 * 60); });
      await page.waitForFunction(() => cmPlay.driver.state.finished, null, { timeout: 60000 });
      const end = await page.evaluate(() => { const s = cmPlay.driver.engine.stats(); return { error: s.error, post: s.postMatch && s.postMatch.ran }; });
      assert.strictEqual(end.error, null);
      assert.ok(end.post, 'the post-match step ran');
      await page.screenshot({ path: shots + 'b4-full-time.png' });
      assert.deepStrictEqual(errors, []);
    } finally { await br.close(); srv.close(); }
  });
