// P10-SND: the match screen's sounds (src/ui/match-sound.js, the hooks in
// src/ui/frame-driver.js and src/ui/pacing.js). docs/match-sound.md.
//   * the levels and the DirectSound conversions against the original run
//     in Unicorn (copy/sound-oracle/levels.json, tools/match-oracle/
//     sound_oracle.py; skipped when not made);
//   * the table's reading rules (0095bba0) on made-up lines, and on the
//     game's file in copy/ when present (shapes only, no names copied here);
//   * MATCH_SOUNDS::play (0095b250) with a fake DirectSound;
//   * the controller's triggers (0059ceb0, 0059a880, 00596160) and the
//     driver: no sound without a mixer, sounds only in the 2D view, none in
//     an in-match replay, the quiet loop held while a sound plays.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const MS = require('../ui/match-sound.js');
const FD = require('../ui/frame-driver.js');
const P = require('../ui/pacing.js');

const ROOT = path.join(__dirname, '..', '..');
const ORACLE = path.join(ROOT, 'copy', 'sound-oracle', 'levels.json');
const CFG = path.join(ROOT, 'copy', 'CM0304-MC', 'data', 'match events', 'match_sounds.cfg');   // the game's sound table
const EVENTS = path.join(ROOT, 'copy', 'CM0304-MC', 'data', 'match events', 'events.cfg');

test('levels and DirectSound units match the original (Unicorn)', { skip: !fs.existsSync(ORACLE) && 'run tools/match-oracle/sound_oracle.py' }, () => {
  const d = JSON.parse(fs.readFileSync(ORACLE, 'utf8'));
  const fns = {
    '00597040': s => MS.homePan(s), '00597080': s => MS.awayPan(s), '005970c0': s => MS.homeVolume(s), '005971b0': s => MS.awayVolume(s),
  };
  let n = 0;
  for (const c of d.cases) {
    for (const [inp, want] of c.rows) {
      let got;
      if (fns[c.fn]) {
        const [crowd, home, away, capacity, has] = inp;
        got = fns[c.fn](has ? { crowd, home, away, capacity } : null);
      } else got = c.fn === '00994130' ? MS.dsVolume(inp) : MS.dsPan(inp);
      assert.strictEqual(got, want, `${c.fn}(${JSON.stringify(inp)})`);
      n++;
    }
  }
  assert.ok(n > 2000);
});

test('levels: the six of 0095c350 and the gains', () => {
  assert.deepStrictEqual(MS.levels(null), [0, 50, 0, 50, 60, 80]);
  assert.deepStrictEqual(MS.levels({ crowd: 20000, home: 15000, away: 5000, capacity: 30000 }), [-12, 84, 42, 78, 60, 80]);
  // DirectSound: -10000 silent; pan +p attenuates the left channel
  assert.deepStrictEqual(MS.gains(-10000, 0), [1, 1, 0]);
  const [l, r, g] = MS.gains(-2000, 1000);
  assert.ok(Math.abs(g - 0.1) < 1e-9 && Math.abs(l - Math.pow(10, -0.5)) < 1e-9 && r === 1);
});

const MADE_UP = [
  '# a comment, then an empty line', '',
  'alpha, "f1", 0, 1, 2, 0',
  'alpha, "f2", 0, 1, 6, 1',
  'beta, , 1, 0, 2, 0',
  'alpha, "f3" tail, 0, 2, 2, 0',        // not next to the first alpha: an entry of its own
  'gamma, "f4, 0, 3, 1, 0',            // no closing quote: the rest of the field
  ', "x", 0, 1, 2, 0',                  // empty id: the file ends here
  'delta, "f5", 0, 1, 2, 0',
].join('\r\n');

test('0095bba0: the table\'s reading rules', () => {
  const E = MS.parseConfig(MADE_UP);
  assert.deepStrictEqual(E.map(e => [e.id, e.choices.length]), [['alpha', 2], ['beta', 1], ['alpha', 1], ['gamma', 1]]);
  assert.deepStrictEqual(E[0].choices[1], { file: 'f2', loop: false, type: 1, chance: 6, pre: true });
  assert.deepStrictEqual(E[1].choices[0], { file: '', loop: true, type: 0, chance: 2, pre: false });
  assert.strictEqual(E[2].choices[0].file, 'f3');
  assert.strictEqual(E[3].choices[0].file, 'f4');
});

// The C string at an address of the exe (copy/), checked against the
// instruction that pushes it, as src/build.py reads the controller's ids.
function exeStrings(file, want) {
  const b = fs.readFileSync(file);
  const pe = b.readUInt32LE(0x3c), n = b.readUInt16LE(pe + 6), opt = b.readUInt16LE(pe + 20), base = b.readUInt32LE(pe + 24 + 28);
  const secs = [];
  for (let i = 0; i < n; i++) { const o = pe + 24 + opt + 40 * i + 8; secs.push([b.readUInt32LE(o + 4), b.readUInt32LE(o + 8), b.readUInt32LE(o + 12)]); }
  const off = va => { for (const [rva, rs, ro] of secs) if (va >= base + rva && va < base + rva + rs) return va - base - rva + ro; return -1; };
  const out = {};
  for (const [k, [va, at]] of Object.entries(want)) {
    const u = off(at);
    assert.ok(u >= 0 && [0, 1, 2, 3, 4].some(d => b.readUInt32LE(u + d) === va), k + ': not pushed there');
    const o = off(va);
    out[k] = b.subarray(o, b.indexOf(0, o)).toString('latin1');
  }
  return out;
}
const EXE = path.join(ROOT, 'copy', 'CM0304-MC', 'cm0304.exe');
const ROLE_AT = { kick: [0x00be8f88, 0x0059d2fd], chantPlayer: [0x00be8f74, 0x0059d3f4], chantTeam: [0x00be8f60, 0x0059d496],
  bgHome: [0x00be8bac, 0x00596c5d], bgAway: [0x00be8b94, 0x00596c93] };

test('the game\'s table: each id one entry, the kinds the screen relies on', { skip: !(fs.existsSync(CFG) && fs.existsSync(EXE)) && 'no copy/ data' }, () => {
  const E = MS.parseConfig(fs.readFileSync(CFG, 'latin1'));
  const ids = E.map(e => e.id);
  assert.strictEqual(new Set(ids).size, ids.length, 'an id split in two entries (play takes the first)');
  const R = exeStrings(EXE, ROLE_AT);
  const by = role => E.find(e => e.id === R[role]);
  assert.ok(by('kick').choices.every(c => c.type === 2 && !c.pre && !c.loop) && by('kick').choices.length > 1);
  assert.ok(by('bgHome').choices[0].loop && by('bgHome').choices[0].type === 0);
  assert.ok(by('bgAway').choices[0].loop && by('bgAway').choices[0].type === 5);
  assert.ok(by('chantPlayer') && by('chantTeam'));
  assert.deepStrictEqual(E.filter(e => e.choices.some(c => c.pre)).map(e => e.choices[0].type), [1, 1], 'two pre-loaded crowd sounds');
  // every name the commentary file gives is in the table, but four the
  // original reports as unknown (docs/match-sound.md); the goal (event
  // 191) a pre-loaded crowd sound, the end whistle (433) the referee's
  if (fs.existsSync(EVENTS)) {
    const ev = fs.readFileSync(EVENTS).toString('utf16le').split('\n').filter(l => l.startsWith('='));
    const sounds = new Map(ev.map(l => { const f = l.slice(1).split(',').map(x => x.trim()); return [Number(f[0]), f.slice(9)]; }));
    const named = new Set([...sounds.values()].flat().filter(Boolean));
    assert.strictEqual([...named].filter(n => !E.find(e => e.id === n)).length, 4);
    const kind = id => E.find(e => e.id === sounds.get(id)[0]).choices[0];
    assert.ok(kind(191).pre && kind(191).type === 1);
    assert.strictEqual(kind(433).type, 3);
    assert.strictEqual(kind(27).type, 1);
  }
});

// A fake DirectSound: keys playing until stopped; files in `have` load.
function fakeBackend(have) {
  const on = new Map(), started = [];
  return {
    on, started,
    playing: k => on.has(k),
    start(k, file, o) { if (!have.has(file)) return false; on.set(k, { file, loop: o.loop }); started.push([k, file, o.volume, o.pan]); return true; },
    stopAll() { on.clear(); },
    anyOnce() { for (const e of on.values()) if (!e.loop) return true; return false; },
    end(k) { on.delete(k); },
  };
}
// made-up ids (the controller's own: match-sound.js ROLES' defaults)
const TABLE = MS.parseConfig([
  'background-home, "bh", 1, 0, 2, 0', 'background-away, "ba", 1, 5, 2, 0',
  'kick, "k1", 0, 2, 2, 0', 'kick, "k2", 0, 2, 2, 0',
  'goal, "goal", 0, 1, 2, 1', 'cheer, "ch", 0, 1, 2, 0', 'cheer-other, "ch", 0, 4, 2, 0',
  'whistle-end, "wh", 0, 3, 2, 0', 'empty, , 0, 1, 2, 0', 'chant-player, "cp", 0, 1, 2, 0',
  'chant-team, "ct", 0, 1, 2, 0',
].join('\n'));
const HAVE = new Set(['bh', 'ba', 'k1', 'k2', 'goal', 'ch', 'wh']);

test('0095b250: backgrounds, crowd, pre-loaded, pitch, referee', () => {
  const b = fakeBackend(HAVE);
  const mx = MS.createMixer(TABLE, b, { rng: () => 0 });
  mx.setLevels([-12, 84, 42, 78, 60, 80]);
  // 00596c40: home on channel 1 (volume - 10), away also asks channel 1 and is skipped
  assert.strictEqual(mx.play('background-home', true), 1);
  assert.strictEqual(mx.play('background-away', false), 1);
  assert.deepStrictEqual(b.started, [['ch1', 'bh', MS.dsVolume(74), MS.dsPan(-12)]]);
  // a home background asked for the away side goes to channel 2
  assert.strictEqual(mx.play('background-home', false), 1);
  assert.deepStrictEqual(b.started[1], ['ch2', 'bh', MS.dsVolume(68), MS.dsPan(42)]);
  // crowd: the event's side's levels for type 1, the other side's for type 4
  mx.play('cheer', true);
  mx.play('cheer-other', true);
  assert.deepStrictEqual(b.started.slice(2), [['ch3', 'ch', MS.dsVolume(84), MS.dsPan(-12)], ['ch4', 'ch', MS.dsVolume(78), MS.dsPan(42)]]);
  // the same entry playing on a channel: skipped (1), nothing started
  assert.strictEqual(mx.play('cheer', false), 1);
  assert.strictEqual(b.started.length, 4);
  // pre-loaded: its own buffer, skipped while it plays
  assert.strictEqual(mx.play('goal', true), 1);
  assert.strictEqual(mx.play('goal', true), 1);
  assert.deepStrictEqual(b.started.slice(4), [['pre:3:0', 'goal', MS.dsVolume(84), MS.dsPan(-12)]]);
  // pitch: volume 60 whatever is asked, pan 0; noted one slot up, so the
  // same kick on the next free channel again
  assert.strictEqual(mx.play('kick', true, 77), 1);
  assert.strictEqual(mx.play('kick', true, 77), 1);
  assert.deepStrictEqual(b.started.slice(5).map(x => [x[0], x[2], x[3]]), [['ch5', MS.dsVolume(60), 0], ['ch6', MS.dsVolume(60), 0]]);
  // referee 80
  mx.play('whistle-end', false);
  assert.deepStrictEqual(b.started[7].slice(0, 3), ['ch7', 'wh', MS.dsVolume(80)]);
  // unknown id and a file that does not play: 0
  assert.strictEqual(mx.play('not-there', true), 0);
  assert.strictEqual(mx.play('empty', true), 0);
  assert.deepStrictEqual(mx.state.unknown, ['not-there']);
  // channels 3..10 all busy: skipped with 1
  mx.play('kick'); mx.play('kick'); mx.play('kick');
  const n = b.started.length;
  assert.strictEqual(mx.play('kick'), 1);
  assert.strictEqual(b.started.length, n);
  // the busy check: any sound that does not loop
  assert.ok(mx.busy());
  mx.setLevels(MS.levels(null));
  assert.ok(!mx.busy());
  assert.strictEqual(b.on.size, 0);
});

test('0095b250: chants build their file from the id; the choice by weight', () => {
  const b = fakeBackend(new Set(['player-chant-77', 'k1', 'k2']));
  let draws = [];
  const mx = MS.createMixer(TABLE, b, { rng: n => { draws.push(n); return n - 1; } });
  assert.strictEqual(mx.play('chant-player', true, -1, -1, 77), 1);
  assert.strictEqual(mx.play('chant-team', true, -1, 12, -1), 0);
  mx.play('kick');
  assert.deepStrictEqual(draws, [2, 2, 4]);
  assert.strictEqual(b.started[b.started.length - 1][1], 'k2');      // 3 of 0..3: the second choice
  assert.strictEqual(b.started[0][1], 'player-chant-77');
});

// The controller's part with a recording mixer.
function recMixer(ret) {
  const calls = [];
  let busy = false;
  return { calls, setBusy(v) { busy = v; },
    play(...a) { calls.push(a); return typeof ret === 'function' ? ret(...a) : ret; }, busy: () => busy, stopAll() {}, setLevels() {} };
}
const NAMES = { 10: ['cheer', ''], 11: ['goal', 'whistle-end'], 196: ['kick-off', ''], 556: ['', 'b556'], 487: ['', 'b487'] };
const ev = (id, tick, side, byte) => [id, 0, tick, tick, 1, side, -1, -1, 0, byte || 0, -1, -1];

test('0059ceb0: the kick, the queue (chants), the new records', () => {
  const mx = recMixer(1);
  const ss = MS.screenSound(mx, id => NAMES[id]);
  // the kick only with the ball in play (+0x6c8 bit 0x200); volume power / 20 + 30
  ss.pitch({ tick: 5, state: 0, row: [1, 100, 0], records: null });
  assert.strictEqual(mx.calls.length, 0);
  ss.pitch({ tick: 5, state: 0x200, row: [1, 100, 0], records: null });
  assert.deepStrictEqual(mx.calls.pop(), ['kick', true, 35, -1, -1]);
  // the queue: a chant first by the player, then (failing) by the team, then sound B
  const fail = recMixer((name) => (name.startsWith('chant') ? 0 : 1));
  const s2 = MS.screenSound(fail, id => NAMES[id]);
  s2.pitch({ tick: 9, state: 0, row: [0, 0, 2, 0x216c, 777, 1, 55, 8010, -1, 0, -1], records: null });
  assert.deepStrictEqual(fail.calls, [['chant-player', false, -1, -1, 777], ['chant-team', false, -1, 55, -1],
    ['b556', false, -1, -1, -1], ['cheer', true, -1, -1, -1]]);
  // a player chant that plays: sound A of its event (none here) and B
  const ok = recMixer(1), s3 = MS.screenSound(ok, id => NAMES[id]);
  s3.pitch({ tick: 9, state: 0, row: [0, 0, 1, 0x216c, 777, 0, 55], records: null });
  assert.deepStrictEqual(ok.calls.map(c => c[0]), ['chant-player', 'b556']);
  // records: made before the tick shown, of the last tick or later, +0x14 clear
  const R = [ev(10, 3, 0), ev(10, 7, 0), ev(11, 8, 1, 1), ev(11, 8, 1), ev(196, 9, 0), ev(10, 9, 0)];
  const m4 = recMixer(1), s4 = MS.screenSound(m4, id => NAMES[id]);
  s4.pitch({ tick: 9, state: 0, row: 0, records: R });
  assert.deepStrictEqual(m4.calls.map(c => [c[0], c[1]]), [['goal', false], ['whistle-end', false]]);
  assert.strictEqual(s4.state.recIdx, 4);
  // the next tick: the two of tick 9; with bit 0x100000 only code 0x2004 (id 196)
  s4.pitch({ tick: 10, state: 0x100000, row: 0, records: R });
  assert.deepStrictEqual(m4.calls.slice(2).map(c => c[0]), ['kick-off']);
  // a code out of 8000..0x2217 ends the pass, its index taken
  const m5 = recMixer(1), s5 = MS.screenSound(m5, id => NAMES[id]);
  s5.pitch({ tick: 9, state: 0, row: 0, records: [ev(10, 8, 0), ev(800, 8, 0), ev(10, 8, 0)] });
  assert.strictEqual(m5.calls.length, 1);
  assert.strictEqual(s5.state.recIdx, 2);
});

test('+8: set from the first play while clear, polled by check()', () => {
  let r = 0;
  const mx = recMixer(() => r);
  const ss = MS.screenSound(mx, id => NAMES[id]);
  ss.pitch({ tick: 5, state: 0x200, row: [1, 0, 0], records: null });
  assert.strictEqual(ss.state.flag8, false);
  r = 1;
  ss.pitch({ tick: 6, state: 0x200, row: [1, 0, 0], records: null });
  assert.strictEqual(ss.state.flag8, true);
  r = 0;   // a later 0 does not clear it (play is not assigned while +8 is set)
  ss.pitch({ tick: 7, state: 0x200, row: [1, 0, 0], records: null });
  assert.strictEqual(ss.state.flag8, true);
  mx.setBusy(true);
  assert.strictEqual(ss.check(), true);
  mx.setBusy(false);
  assert.strictEqual(ss.check(), false);
  assert.strictEqual(ss.state.flag8, false);
  // 0059a880's line sounds do not touch +8; home unless side 1
  r = 1;
  ss.line(ev(11, 8, -1));
  assert.deepStrictEqual(mx.calls.slice(-2).map(c => [c[0], c[1]]), [['goal', true], ['whistle-end', true]]);
  assert.strictEqual(ss.state.flag8, false);
});

test('00596160 with the sound: no highlight records, a sound playing lets the checks run', () => {
  const inc = { start: 0, end: 100, startIdx: -1, keyTick: -1 };
  const c = { view: P.VIEW.PITCH, mode: 1, tick: 90, inc, shown: false, line: 0, lines: 3, keyDone: false, first: false, outOfPlay: false, state: 0x200 };
  assert.strictEqual(P.extendStretch(c), 0);
  assert.strictEqual(P.extendStretch(Object.assign({}, c, { sound: () => false })), 0);
  assert.strictEqual(P.extendStretch(Object.assign({}, c, { sound: () => true })), 8);
});

// A synthetic recording in Full Match (the 2D view throughout).
function synthetic(n, sound, events) {
  const frames = [];
  for (let t = 0; t < n; t++) frames.push([t, t, 0x40 | 0x200, 0, 0, 0, -1, 0, 0, 0]);
  const team = () => ({ name: 'T', short: 'T', squad: [], kit: { text: 0, fill: 0 }, gk: {} });
  return {
    frameFields: ['tick', 'clock', 'state', 'scoreHome', 'scoreAway', 'upSide', 'holder', 'ballX', 'ballY', 'ballZ'],
    personFields: ['x', 'y', 'heading', 'lift'], teams: [team(), team()], frames, sound,
    crowd: 1000, crowdSides: [600, 400], turf: { capacity: 2000 },
    events: events || [], highlights: [],
  };
}

test('the driver: no sound without a mixer; kicks in the 2D view at the frame shown', () => {
  const sound = [];
  for (let t = 0; t < 200; t++) sound.push(t % 10 === 3 ? [1, 0, 0] : 0);
  const doc = synthetic(200, sound);
  const plain = FD.create(doc, { rate: 0 });
  assert.strictEqual(plain.sound, null);
  const d = FD.create(doc, {});
  const mx = recMixer(1);
  const levels = [];
  mx.setLevels = six => levels.push(six);
  const ss = MS.screenSound(mx, () => null);
  d.setSound(ss);
  d.setMode(0);
  d.play();
  assert.deepStrictEqual(levels, [[MS.homePan({ crowd: 1000, home: 600 }), 60, MS.awayPan({ away: 400, capacity: 2000 }), 53, 60, 80]]);
  assert.deepStrictEqual(mx.calls.map(c => c[0]), ['background-home', 'background-away']);
  for (let now = 1000; now < 30000; now += 16) d.pacing.run(now);
  d.pause();
  const kicks = mx.calls.filter(c => c[0] === 'kick').length;
  assert.ok(d.cursor() > 50, 'stepped');
  // one kick per frame with a kick row reached by an update (quiet ticks none here)
  assert.strictEqual(kicks, sound.slice(1, d.cursor() + 1).filter(Boolean).length);
});

// P10-SND2: the half-time and full-time whistles. 0059ceb0's records pass
// plays a record's sounds at the 2D update that shows the tick after it
// (made before the tick shown, of the last tick or later, +0x14 clear,
// code 8000..0x2217, no 0x100000); nothing else plays them in the 2D view
// (the 16 call sites of 0095b250: 00596c40 x2, 0059a880 x2, 0059ceb0 x12).
// In a real match (new-1) the half-time record is the only one of its tick,
// the update after it shows the next tick, and the state then has no
// 0x100000: the whistle sounds (docs/match-sound.md §3).
test('the driver: the half-time and full-time records\' whistle in the 2D view', () => {
  const HALF = 433, FULL = 194;
  // records as engine-world writes them: [id, .., tick, .., side (+0xd), .., +0x14 byte]
  const events = [ev(10, 40, 0), ev(HALF, 100, 0), ev(HALF, 120, 0, 1), ev(FULL, 180, 0)];
  const doc = synthetic(200, null, events);
  const d = FD.create(doc, {});
  const mx = recMixer(1);
  const at = [];
  const ss = MS.screenSound(mx, id => (id === HALF || id === FULL ? ['whistle-end', ''] : id === 10 ? ['cheer', ''] : null));
  const pitch = ss.pitch;
  ss.pitch = c => { const n = mx.calls.length; pitch(c); for (const k of mx.calls.slice(n)) at.push([k[0], c.tick]); };
  d.setSound(ss);
  d.setMode(0);
  d.play();
  for (let now = 1000; now < 40000 && d.cursor() < 199; now += 16) d.pacing.run(now);
  d.pause();
  // each at the update showing the tick after its record; the replayed one (+0x14 set) not
  assert.deepStrictEqual(at, [['cheer', 41], ['whistle-end', 101], ['whistle-end', 181]]);
  // one update later is too late: the record is then older than the last tick
  const late = MS.screenSound(recMixer(1), id => (id === HALF ? ['whistle-end', ''] : null));
  late.pitch({ tick: 102, state: 0, row: 0, records: [ev(HALF, 100, 0)] });
  assert.strictEqual(late.mixer.calls.length, 0);
});

// P10-SND2: a sound whose table line names no file (the substitutions'
// sounds in the game's table): 0095b250 tries to load "<sounds>/.wav"
// (009942a0), which fails, so play returns 0 (0095bb04 -> 0095b3c9) without
// noting the channel or the last entry; +8 is not set by it.
test('0095b250: a sound with no file returns 0, leaves +8 clear', () => {
  const b = fakeBackend(HAVE);
  const mx = MS.createMixer(TABLE, b, { rng: () => 0 });
  assert.strictEqual(mx.play('empty', true), 0);
  assert.strictEqual(b.started.length, 0);
  assert.strictEqual(mx.state.last, -1);
  const ss = MS.screenSound(mx, id => (id === 27 ? ['empty', ''] : null));
  ss.pitch({ tick: 9, state: 0, row: [0, 0, 1, 8027, 5, 0, 1], records: [ev(27, 8, 0)] });
  assert.strictEqual(ss.state.flag8, false);
  assert.strictEqual(b.started.length, 0);
});

test('the game\'s table: both substitution events name a sound with no file', { skip: !(fs.existsSync(CFG) && fs.existsSync(EVENTS)) && 'no copy/ data' }, () => {
  const E = MS.parseConfig(fs.readFileSync(CFG, 'latin1'));
  const ev2 = fs.readFileSync(EVENTS).toString('utf16le').split('\n').filter(l => l.startsWith('='));
  const sounds = new Map(ev2.map(l => { const f = l.slice(1).split(',').map(x => x.trim()); return [Number(f[0]), f.slice(9)]; }));
  for (const id of [27, 712]) {
    const [a, b2] = sounds.get(id);
    const e = E.find(x => x.id === a);
    assert.ok(e && e.choices.length && e.choices.every(c => c.file === ''), 'event ' + id + ' A: no file');
    assert.ok(!b2, 'event ' + id + ': no B');
  }
  // the whistle of the half-time and full-time records is the referee's and has a file
  for (const id of [433, 434, 435, 194]) {
    const e = E.find(x => x.id === sounds.get(id)[0]);
    assert.ok(e.choices.every(c => c.type === 3 && c.file), 'event ' + id);
  }
});
