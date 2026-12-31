// The player's own actions (src/game/game-client.js; docs/game-w2c.md
// section 29) on the game set up without test or tool files
// (src/game/game-host.js): a recorded match day played again through them ends in the
// original's state; his line-up moved and checked. Skipped without the
// recording (copy/game-oracle/w2c/change/m240, not in git).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src');
const DIR = path.join(ROOT, 'copy', 'game-oracle', 'w2c', 'change', 'm240');
const skip = !fs.existsSync(path.join(DIR, 'index.json')) && 'no recording';
const Host = require('../game/game-host.js');
const { readExe } = require('../game/game-mem.js');
const GS = require('../game/game-state.js');
const { compare } = require('../game/game-cmp.js');
const Steps = require(path.join(ROOT, 'tools', 'game-oracle', 'w2s_steps.js'));
const Legs = require(path.join(ROOT, 'tools', 'game-oracle', 'w1s_steps.js'));

const RECORD = 0x1c, PAD = new Set([9, 0xa, 0xb, 0x12, 0x13]);    // a position record's bytes nobody writes or reads (w2b_chain.js)

function start() {
  const { result, records } = GS.stepIndex(DIR);
  const files = fs.readdirSync(DIR).filter(x => /^\d{4,}\.cmgs$/.test(x)).sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
  const st = GS.emptyState();
  const apply = i => GS.applyRecord(st, GS.decode(new Uint8Array(fs.readFileSync(path.join(DIR, files[i])))));
  apply(0);
  const top = (records.find(r => r.kind === 'pre' && !r.outside).esp - 4) >>> 0;
  const opt = { top, game: result.game || records[0].game, exe: readExe() }, g = Host.open(st, opt);
  const passes = records.filter(r => r.kind === 'pre' && !r.outside).reduce((s, r) => s.add(r.pass), new Set()).size;
  return { g, passes, base: st, opt,
    end: () => {                          // [differences outside the padding, inside it]
      for (let i = 1; i < files.length; i++) apply(i);
      const got = Host.state(g, st), r = compare(st, got, { limit: 1e6 });
      const pad = r.first.filter(x => { const o = /\+0x([0-9a-f]+):/.exec(x); return o && PAD.has(parseInt(o[1], 16) % RECORD); }).length;
      const same = GS.sameState(st, got).filter(x => !['mem.stack', 'mem.teb', 'mem.heap'].includes(x));
      return [Steps.diffCount(r, same, false) - pad, pad];
    } };
}
// the day as it was recorded: 60 steps, a substitution, 60 more, an order
function play({ g, passes }, orders = 'attacking') {
  let steps = 0;
  for (let p = 0; p < passes; p++) {
    if (g.pass()) break;
    const x = g.session();
    while (x && !g.watched(x).ended) {
      g.step(x);
      steps++;
      if (steps === 60) g.change([{ kind: 'sub', off: 10, on: 11 }], x);
      if (steps === 120) g.change([{ kind: 'instruction', group: 'mentality', value: orders }], x);
    }
  }
  return steps;
}

test('the same functions as the replays use', () => {
  const runtime = () => ({ ports: new Map(), register(t) { for (const [a, f] of Object.entries(t)) this.ports.set(Number(a), f); return this; },
    port(a) { if (!this.ports.has(a)) throw new Error('none'); return this.ports.get(a); } });
  const want = runtime(), got = Host.register(runtime());
  Legs.legSetups(SRC).regAll(want);
  for (const [a, f] of Object.entries(Steps.gamePorts(SRC))) if (!want.ports.has(Number(a))) want.ports.set(Number(a), f);
  assert.deepStrictEqual([...got.ports.keys()].sort(), [...want.ports.keys()].sort());
  const other = [...want.ports].filter(([a, f]) => got.ports.get(a) !== f && String(got.ports.get(a)) !== String(f)).map(([a]) => a);
  // 0097a3d0: the replays wrap it to log reads; the two short ones are written again
  assert.deepStrictEqual(other.filter(a => ![0x0097a3d0, 0x009742a0, 0x009be450].includes(a)), []);
});
test('a match day with a substitution and an order given: the original\'s end state', { skip }, () => {
  const s = start();
  assert.strictEqual(play(s), 245);
  assert.strictEqual(s.end()[0], 0);
});
test('another order given ends in another state', { skip }, () => {
  const s = start();
  play(s, 'defensive');
  assert.ok(s.end()[0] > 0);
});
test('the line-up moved and checked', { skip }, () => {
  const { g } = start();
  const was = g.lineup().players, own = g.squad().map(p => p.id), free = own.find(x => !was.includes(x)), f = g.ownFixture();
  assert.ok(f !== 0 && free !== undefined);
  const before = g.check(f, 16);
  assert.deepStrictEqual([before.eleven, before.goalkeeper], [11, true]);
  assert.strictEqual(g.put(free, 5).players[5], free);
  const l = g.swap(free, was[0]);
  assert.deepStrictEqual([l.players[0], l.players[5]], [free, was[0]]);
  assert.ok(!g.drop(free).players.includes(free));
  assert.strictEqual(g.clear(3).players[3], null);
  const after = g.check(f, 16);
  assert.strictEqual(after.eleven, 9);
  assert.strictEqual(g.put(was[0], 23).players[5], was[0]);        // no such place: nothing changes
});
// his match handed to the match screen's engine (src/io/engine-world.js) and
// the changes made there given to the game: both play the same match
for (const [name, given] of [['nothing changed', []],
  ['a substitution at the first stop and an order later', [[0, { kind: 'sub', off: 9, on: 11 }], [70, { kind: 'instruction', group: 'mentality', value: 'attacking' }]]]]) {
  test('his match on the match screen: ' + name, { skip }, () => {
    const EW = require('../io/engine-world.js');
    const { g, base, opt } = start();
    while (!g.session()) g.pass();
    const x = g.session(), side = g.watched(x).side, copy = () => Host.open(Host.state(g, base), opt);
    const play = doc => EW.liveMatch(doc, b => b, { checkpointEvery: 0 });
    const live = play(g.matchDoc(copy(), x));
    let changes = [];
    for (const [k, c] of given) {
      while (live.stops.length <= k) assert.ok(live.playOne());
      const s = live.stops[k];
      while (live.doc.frames.length < s[0]) live.playOne();
      assert.strictEqual(live.holdAt(side, s[0]).error, undefined);
      const r = live.commitAt(side, [c]);
      assert.ok(r.ok, r.error);
      changes = r.changes;
    }
    while (live.playOne());
    assert.strictEqual(live.cost.error, null);
    assert.strictEqual(changes.length, given.length);
    g.watchOut(changes, x);
    const w = g.watched(x);
    assert.deepStrictEqual([w.ended, w.tick], [true, live.doc.result.tick]);
    // the game's own stream played again, frame by frame
    const again = play(g.matchDoc(copy(), x));
    while (again.playOne());
    assert.deepStrictEqual(again.doc.result, live.doc.result);
    assert.strictEqual(again.doc.frames.length, live.doc.frames.length);
    assert.strictEqual(again.doc.frames.findIndex((f, i) => String(f) !== String(live.doc.frames[i])), -1);
    assert.deepStrictEqual(again.doc.events, live.doc.events);
    assert.deepStrictEqual(again.doc.playerStats, live.doc.playerStats);
  });
}

// The original reads some bytes of its stack before it writes them, so a state
// taken in the middle of a run must hold the stack as it is then, and what the
// page asks must not change it.
test('a saved state goes on as the run itself; the questions leave no trace on the stack', { skip }, () => {
  const { g, base, opt } = start();
  const stack = s => Buffer.from(s.regions.stack.buf);
  for (let i = 0; i < 4; i++) g.pass();
  const now = Host.state(g, base);
  assert.notStrictEqual(Buffer.compare(stack(now), stack(base)), 0);
  const f = g.schedule()[0];
  g.lineup(); g.check(f.record, 16); g.tables(); g.squad().forEach(p => g.personName(g.inner(p.record)));
  assert.strictEqual(Buffer.compare(stack(Host.state(g, base)), stack(now)), 0);
  const again = Host.open(Host.state(g, base), opt);
  for (let i = 0; i < 4; i++) { g.pass(); again.pass(); }
  const a = Host.state(g, base), b = Host.state(again, base);
  assert.deepStrictEqual(GS.sameState(a, b), []);
});
