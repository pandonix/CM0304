// P6-O1: a human manager's commands in the live engine (src/io/match-commands.js,
// engine-world.js liveMatch holdAt / commitAt, src/ui/commands.js).
//
// World: copy/engine-worlds/Roma20241012-250.js (the away side has a human
// manager). Reference: copy/commands/r250-sub/live.json, written by
// tools/match-oracle/command_make.js from the archive (the same commands
// at the same stop), whose .pkm the original played in Unicorn bit for bit
// like the port (tools/match-oracle/command_inject.py). Both are derived
// from the game, so they stay under copy/; the test skips without them.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');
const WORLD = path.join(ROOT, 'copy/engine-worlds/Roma20241012-250.js');
const REF = path.join(ROOT, 'copy/commands/r250-sub/live.json');
const skip = fs.existsSync(WORLD) && fs.existsSync(REF) ? false : 'copy/engine-worlds/Roma20241012-250.js or copy/commands/r250-sub/live.json missing';

function live(opts) {
  const J = require('../../tools/match-oracle/js_frames.js');
  const ED = require('../ui/engine-driver.js');
  const EW = require('../io/engine-world.js');
  const world = J.readWorldFile(WORLD);
  const bytes = ED.decodeSync(world);
  return EW.liveMatch(world, s => bytes.get(s), Object.assign({ highlights: false }, opts));
}
const row = (m, mt) => [m.i32(mt + 0xb0), m.i32(mt + 0xac), m.u32(mt + 0x6c8), m.u8(m.u32(mt + 0x88) + 0x4ac), m.u8(m.u32(mt + 0x8c) + 0x4ac)];
const hexPack = (m, mt) => Buffer.from(require('../io/stats-world.js').packStatsRecord(m, mt)).toString('hex');

test('commands: hold at a stop, commit a sub and team instructions, as the archive path plays them', { skip }, () => {
  const ref = JSON.parse(fs.readFileSync(REF, 'utf8'));
  const L = live({ checkpointEvery: 1024 });
  const { m, match } = L;
  assert.deepStrictEqual(L.humanSides(), [false, true]);
  const rows = [];
  let stop = null;
  while (!L.ended) {
    rows.push(row(m, match));
    L.playOne();
    stop = L.stops.find(s => s[1] === ref.stop.tick) || null;
    if (stop) break;
  }
  assert.ok(stop, 'a stop after the hint');
  assert.strictEqual(stop[1], ref.stop.tick);
  const h = L.holdAt(1, stop[0]);
  assert.ok(!h.error, h.error);
  assert.strictEqual(h.state.subsLeft, 2);
  // while held the engine does not move
  const f0 = L.doc.frames.length;
  L.playOne(); L.playOne();
  assert.strictEqual(L.doc.frames.length, f0);
  // a bad batch changes nothing and keeps the hold
  const bad = L.commitAt(1, [{ kind: 'sub', off: 10, on: 15 }]);
  assert.strictEqual(bad.ok, false);
  assert.ok(L.held);
  const r = L.commitAt(1, ref.commands);
  assert.ok(r.ok, r.error);
  assert.deepStrictEqual(r.records, ref.records.map(x => `${x.kind}@${x.tick}/${x.side}`));
  while (!L.ended) { rows.push(row(m, match)); L.playOne(); }
  assert.strictEqual(rows.length, ref.rows.length);
  for (let i = 0; i < rows.length; i++) assert.deepStrictEqual(rows[i], ref.rows[i], `loop head ${i}`);
  assert.deepStrictEqual(L.doc.result.score, ref.result.score);
  // the sub is on the pitch
  const MC = require('../io/match-commands.js');
  const st = MC.teamState(m, match, 1);
  assert.strictEqual(st.players.find(p => p.index === 15).onPitch, true);
  assert.strictEqual(st.instructions.mentality, 'defensive');
});

test('commands: a rewind to before a commit plays it again at its stop', { skip }, () => {
  const ref = JSON.parse(fs.readFileSync(REF, 'utf8'));
  // the same world played straight and with a rewind across the commit
  const run = back => {
    const L = live({ checkpointEvery: 1024 });
    let stop = null;
    while (!stop) { L.playOne(); stop = L.stops.find(s => s[1] === ref.stop.tick) || null; }
    L.holdAt(1, stop[0]);
    assert.ok(L.commitAt(1, ref.commands).ok);
    if (back) {
      for (let i = 0; i < 3000; i++) L.playOne();
      assert.ok(L.rewindTo(stop[0] - 2000) >= 0);
    }
    while (!L.ended) L.playOne();
    return { score: L.doc.result.score, pack: hexPack(L.m, L.match), frames: L.doc.frames.length };
  };
  const a = run(false), b = run(true);
  assert.deepStrictEqual(a.score, ref.result.score);
  assert.deepStrictEqual(b, a);
});

// The original's own records for one confirmed screen with every kind at
// once (2, 3, 4, 5): tools/match-oracle/command_order.py runs 005c02b0 in
// Unicorn at the stop on an edit object with the same edits, and writes
// the list it returns. Our builder must give the same list, in its order.
const ORDER = path.join(ROOT, 'copy/commands/r250-all/orig-records.json');
const skipOrder = !skip && fs.existsSync(ORDER) ? false : 'copy/commands/r250-all/orig-records.json missing';
test('commands: one batch of kinds 2, 3, 4 and 5 gives the original 005c02b0 list, in order', { skip: skipOrder }, () => {
  const want = JSON.parse(fs.readFileSync(ORDER, 'utf8'));
  const MC = require('../io/match-commands.js');
  const L = live({ checkpointEvery: 0 });
  const { m, match } = L;
  let stop = null;
  while (!stop) { L.playOne(); stop = L.stops.find(s => s[1] === want.tick) || null; }
  assert.ok(!L.holdAt(want.side, stop[0]).error);
  const recs = MC.buildRecords(m, match, want.side, want.tick, [
    { kind: 'captain', player: 2 }, { kind: 'sub', off: 9, on: 15 }, { kind: 'mentality', value: 'defensive' },
    { kind: 'swapRoles', slotA: 5, slotB: 8 }]);
  const got = recs.map(r => {
    const o = Object.assign({}, r);
    if (o.tactics) o.tactics = Buffer.from(o.tactics).toString('hex');
    return o;
  });
  assert.deepStrictEqual(got.map(r => r.kind), want.records.map(r => r.kind));
  assert.deepStrictEqual(got.map(r => r.kind), [2, 2, 3, 4, 5]);
  assert.deepStrictEqual(got, want.records);
});

test('commands: the archive log packs back to its own bytes', { skip }, () => {
  const MC = require('../io/match-commands.js');
  const ref = JSON.parse(fs.readFileSync(REF, 'utf8'));
  const recs = ref.records.map(r => Object.assign({}, r, r.tactics ? { tactics: Buffer.from(r.tactics, 'hex') } : {}));
  const bytes = MC.packRecords(recs);
  const pkm = fs.readFileSync(path.join(ROOT, 'copy/commands/r250-sub/match.pkm'));
  assert.deepStrictEqual(Buffer.from(bytes), pkm.subarray(pkm.length - bytes.length));
});

test('commands: page helpers', () => {
  const CC = require('../ui/commands.js');
  const stops = [[10, 100, 3, 0, 0, 0], [20, 200, 2, 0, 1, 0], [30, 300, 1, 0, 0, 0]];
  assert.deepStrictEqual(CC.nextStop(stops, 5), stops[1]);
  assert.strictEqual(CC.opensItself(stops[1], 1), true);
  assert.strictEqual(CC.opensItself(stops[1], 0), false);
  assert.deepStrictEqual(CC.instructionCommands({ ctme: 'attacking', ctof: true, ctzm: false }),
    [{ kind: 'instruction', group: 'mentality', value: 'attacking' }, { kind: 'instruction', group: 'offsideTrap', value: 'yes' },
      { kind: 'instruction', group: 'marking', value: 'man' }]);
  assert.strictEqual(CC.TEAM_INSTRUCTIONS.length, 9);
});
