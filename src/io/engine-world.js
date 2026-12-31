// P3-UI1: a match world the JS engine plays outside node's test harness
// (the browser page, and the node tools that must play exactly as it does).
//
//   * fromDoc(doc, bytes): a Mem from a serialized world (js_frames.js
//     --world writes one: the stage-B kick-off built from the .pkm by
//     src/io/match-world.js buildFromPkm, every memory segment, the
//     allocation sizes, the tactic library map and the database list map
//     the replay serves). bytes(b64) turns a segment's base64 gzip text
//     into a Uint8Array (zlib under node, DecompressionStream in a page:
//     the caller decides, so this module needs neither).
//   * eventTable(cfg): the commentary event table as the game's loader
//     (008ef950) builds it from data/match events/events.cfg for the
//     Chinese language, in the shape src/core/events.js asks for. The
//     recordings (record_frames.py) are made with this table; the whole-
//     match checks (whole_js.py) use the replay's one-variant stand-in.
//     The table only decides the variant drawn for a commentary record,
//     from the commentary's own RANDOM (MATCH +0x413d4): the match is the
//     same with either.
//   * playTick(m, match, table): one tick as src/io/match-world.js playTick
//     plays it (simulate(MATCH, 5, -1, -1, -1, tick + 1), every logged draw
//     appended to the MATCH's random logger), with `table` as the event
//     table.
//   * postMatch(m, match, category, id) (P3-UI2): the game's post-match
//     step on a world at full time (src/core/post-match.js, the same call
//     src/io/match-world.js postMatch makes), then the MATCH_STATS pack as
//     the save files it. Its inputs travel in the world file: the category
//     and archive id (doc.postMatch), and the uid of each competition's
//     nation handle (doc.handleUids, what buildFromPkm put in m.handleUids).
//   * liveMatch(doc, bytes) (P3-UI2): a world, its recorder (frames.js) and
//     the per-tick step the page runs (in a Web Worker, see
//     src/ui/engine-driver.js) and the node tools run, so both make the
//     same recording: playOne() until it reports the end; at the end the
//     recorder is finished, the post-match step runs when the world carries
//     its inputs, and the save check (frames.js saveCheck) is made when the
//     world carries the save's record.
//     P3-UI3: with opts.checkpointEvery it keeps engine checkpoints as it
//     plays, and rewindTo(frame) takes the match back to the latest one at
//     or before that frame (the page's backward seek); playing on from
//     there makes the same frames again.
//     P3-UI5: after every tick the session's highlight builder
//     (src/io/highlights.js, 005aec90) runs on the same memory and its
//     lists go into the recording as `highlights` rows; each frame also
//     gets the engine's half of the 2D view's quiet-tick rule (`quiet`,
//     one 0/1 per frame, highlights.js quietTick). The builder needs byte
//     +4 of each event's record: opts.eventBytes or doc.eventBytes ({ id:
//     [eight bytes of the '=' line] }, parseEventBytes); without them every
//     byte reads 0.
'use strict';
const { Mem } = require('../core/mem.js');
const S = require('../core/simulate.js');
const St = require('../core/start.js');
const TL = require('../core/tactic-library.js');
const EV = require('../core/events.js');

const RANDOM_LOG = 0x427a8;

function withLog(m, mt, f) {
  if (m.hooks.randLog) return f();
  let log = null;
  const hook = v => {
    if (log === null) log = m.u32(mt + RANDOM_LOG);
    St.stepArrayAppend(m, log, v);
  };
  m.hooks.randLog = hook;
  try { return f(); } finally { if (m.hooks.randLog === hook) delete m.hooks.randLog; }
}

function playTick(m, mt, table) {
  m.eventTable = table;
  const t = m.i32(mt + 0xb0);
  return withLog(m, mt, () => S.simulate(m, mt >>> 0, 5, -1, -1, -1, (t + 1) | 0));
}

// events.cfg (UTF-16 text) -> { id: [weight, ...] } for one language: the
// '=' line names the event; every '>' line raises the event's top weight
// whatever its language, only the variants of `lang` are kept, and each
// kept weight w becomes trunc(10 * top / w) (record_frames.py
// read_event_table, the same rules).
function parseEventWeights(text, lang = 'CHINESE_SIMPLIFIED') {
  const out = new Map();
  let ev = null, pending = null;
  for (const line of text.replace(/\r/g, '').split('\n')) {
    if (line.startsWith('# EVENT_')) { ev = { id: null, max: 0, variants: [] }; continue; }
    if (ev === null) continue;
    if (line.startsWith('=')) {
      const nums = (line.split('SOUND_')[0].match(/-?\d+/g) || []).map(Number);
      ev.id = nums[0];
      out.set(ev.id, ev);
    } else if (line.startsWith('>')) {
      const nums = (line.match(/-?\d+/g) || []).map(Number);
      ev.max = Math.max(ev.max, nums[0]);
      pending = nums[0];
    } else if (line.startsWith('INGAME ' + lang + ':') && pending !== null) {
      ev.variants.push(pending);
      pending = null;
    }
  }
  const table = {};
  for (const [id, e] of out) {
    const top = e.max * 10;
    table[id] = e.variants.map(w => (w > 0 ? Math.floor(top / w) : 0));
  }
  return table;
}

// events.cfg -> { id: [b0..b7] }: the eight numbers after the id on each
// '=' line, the record's bytes +0..+7 as the loader (008ef950) stores them.
function parseEventBytes(text) {
  const out = {};
  for (const line of text.replace(/\r/g, '').split('\n')) {
    if (!line.startsWith('=')) continue;
    const nums = (line.split('SOUND_')[0].match(/-?\d+/g) || []).map(Number);
    out[nums[0]] = nums.slice(1, 9).concat([0, 0, 0, 0, 0, 0, 0, 0]).slice(0, 8);
  }
  return out;
}

// { id: [weight...] } -> the model events.js reads (variants, total,
// weight(k), no follow-ups); an id the table lacks gets the replay
// stand-in's record, as record_frames.py leaves it.
// bytes ({ id: [b0..b7] }, optional): each record's bytes, for the
// highlight rules (src/core/incidents.js; the match itself does not read
// them), through table.bytes(id).
// sounds ({ id: [length A, length B] }, optional, P10-SND): the lengths of
// the event's two sound names (the loader's STRINGs), so that replacing a
// record with a sound queues it at MATCH+0x41dac as the original does.
function eventTable(weights, bytes, sounds) {
  const stand = EV.replayEventTable();
  const recs = new Map();
  for (const [id, ws] of Object.entries(weights)) {
    const total = ws.reduce((a, b) => a + b, 0);
    const f = (sounds && sounds[id]) || [0, 0];
    recs.set(Number(id), { variants: ws.length, total, weight: k => ws[k] | 0, followA: f[0] | 0, followB: f[1] | 0 });
  }
  return { get: i => recs.get(i) || stand.get(i), bytes: i => (bytes && bytes[i]) || null };
}

// The replay's people-table lists (match-world.js databaseLists), from the
// serialized { list address: { index: record } } map.
function databaseLists(map) {
  const lists = new Map();
  for (const [a, recs] of Object.entries(map || {})) {
    lists.set(Number(a) >>> 0, new Map(Object.entries(recs).map(([i, r]) => [Number(i) | 0, Number(r) >>> 0])));
  }
  return {
    lists,
    get(m, list, i) {
      const recs = lists.get(list >>> 0);
      if (!recs) throw new Error(`database list ${(list >>> 0).toString(16)} not in the replay's map (not served)`);
      return recs.get(i | 0) || 0;
    },
  };
}

// A serialized world -> { m, match }. doc.segments[0] is the heap.
function fromDoc(doc, bytes) {
  const [h, ...rest] = doc.segments;
  const m = new Mem(h.base >>> 0, h.size);
  m.bytes.set(bytes(h.data));
  m.brk = doc.brk >>> 0;
  m.sizes = new Map(doc.sizes);
  for (const s of rest) {
    const b = new Uint8Array(s.size);
    b.set(bytes(s.data));
    const seg = m.addSegment(s.base >>> 0, b);
    if (s.name) m[s.name] = seg;
  }
  if (doc.standinLen !== undefined) m.standinLen = doc.standinLen;
  if (doc.tacticLibrary) m.tacticLibrary = TL.replayWorld(doc.tacticLibrary);
  if (doc.databaseLists) m.databaseLists = databaseLists(doc.databaseLists);
  if (doc.handleUids) m.handleUids = new Map(doc.handleUids.map(([h, u]) => [h >>> 0, u | 0]));
  return { m, match: doc.match >>> 0 };
}

// The uid of a database record the post-match step asks (vtable slot 2,
// 009675a0): src/io/record-uid.js, the one copy match-world.js uses too.
const { recordUid, serveRecordUids } = require('./record-uid.js');

// The post-match step at full time; the packed MATCH_STATS (Uint8Array).
function postMatch(m, mt, category, id) {
  const PM = require('../core/post-match.js');
  const SW = require('./stats-world.js');
  serveRecordUids(m);
  withLog(m, mt, () => PM.postMatchStep(m, mt, category | 0, id | 0));
  return SW.packStatsRecord(m, mt);
}

const hexOf = b => Array.from(b, x => (x < 16 ? '0' : '') + x.toString(16)).join('');
function fromHex(s) {
  const out = new Uint8Array(s.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.substr(2 * i, 2), 16);
  return out;
}

// Differing bytes of a and b over n bytes, with the first runs.
function byteDiff(a, b, n) {
  let count = 0;
  const runs = [];
  for (let i = 0; i < n; i++) {
    if (a[i] === b[i]) continue;
    count++;
    const l = runs[runs.length - 1];
    if (l && l[1] === i - 1) l[1] = i; else runs.push([i, i]);
  }
  return { bytes: count, runs: runs.slice(0, 12).map(([x, y]) => (x === y ? `${x}` : `${x}-${y}`)) };
}

// A world document played tick by tick with its recording (see the head of
// this file). bytes(b64) as in fromDoc; opts.source names the recording's
// maker; opts.now a clock in ms (engine cost per tick).
function liveMatch(doc, bytes, opts) {
  opts = opts || {};
  const F = require('./frames.js');
  const { m, match } = fromDoc(doc, bytes);
  // P7-T2: opts.eventConfig (the page's ?text=js) is the table as the
  // game's loader builds it (src/io/event-config.js records): with the
  // sound names, so the replaced-record queue at MATCH+0x41dac matches the
  // original's too (docs/commentary-text.md §4). Default: the weights only.
  const table = opts.eventConfig ? require('./event-config.js').eventTable(opts.eventConfig)
    : eventTable(doc.eventWeights, opts.eventBytes || doc.eventBytes || null, opts.eventSounds || doc.eventSounds || null);
  const fmIds = opts.eventConfig ? opts.eventConfig.records.map((r, i) => (r.variants.some(v => v.text.some(t => t.includes('<fm>'))) ? i : -1)).filter(i => i >= 0) : null;
  const rec = F.recorder(m, match, { meta: doc.meta, save: doc.save, archive: doc.archive, textJs: !!opts.eventConfig, fmIds,
    source: opts.source || `${doc.save} match_${doc.archive}.pkm, JS engine port (src/io/engine-world.js liveMatch)` });
  const now = opts.now || (() => Date.now());
  const cost = { ticks: 0, ms: 0, max: 0, over: 0, error: null };
  // P3-UI5: the session's highlight lists and the quiet-tick flags
  const HL = require('./highlights.js');
  const hl = opts.highlights === false ? null : HL.create(m, match);
  const hlRows = HL.rowMaker();
  rec.doc.highlightFields = HL.ROW_FIELDS;
  rec.doc.highlights = [];
  rec.doc.quiet = [];
  // P10-SND: what the screen's sounds read after each tick (sound-rows.js)
  const SR = require('./sound-rows.js');
  rec.doc.sound = [];
  function afterTick() {
    if (!hl) return;
    m.eventTable = table;
    if (hl.afterTick()) rec.doc.highlights = hlRows(hl.lists);
  }
  // P3-UI6: the last tick whose session decisions are final (highlights.js
  // settled; every tick once the match has ended or without the builder).
  function settled() {
    if (out.ended || !hl || cost.highlightsError) return Infinity;
    return hl.settled();
  }
  const out = { doc: rec.doc, m, match, cost, ended: false, postMatch: null, playOne, finish, rewindTo, checkpointStats, settled,
    humanSides, holdAt, commitAt, releaseHold, get held() { return held; } };

  // P6-O1: a human manager's commands (src/io/match-commands.js,
  // src/ui/commands.js). out.stops (not in the recording) gets a row [frame, tick, type, downHome,
  // downAway, flag] for each stop the session would list (005aec90), frame
  // being the frame count when the engine stands after it. holdAt keeps the
  // engine there (playOne does nothing) until commitAt puts the batch on the
  // change list or releaseHold. Commits are kept: after a rewind to before
  // one, it goes on again at its frame, so a seek back and forth replays it.
  const MC = require('./match-commands.js');
  const stops = out.stops = [];
  out.humans = humanSides();
  let held = null;
  const commits = [];
  function humanSides() {
    return [0, 1].map(s => (m.u8(m.u32(m.u32(match + 0x88 + 4 * s) + 0x444) + 0x878) & 1) !== 0);
  }
  function holdAt(side, frame) {
    const F = rec.doc.frames;
    const stop = stops.find(s => s[0] === frame);
    if (!stop) return { error: 'no stop at frame ' + frame };
    if (!humanSides()[side]) return { error: 'side ' + side + ' has no human manager' };
    if (F.length > frame && rewindTo(frame) < 0) return { error: 'cannot go back to frame ' + frame };
    held = null;
    while (!out.ended && F.length < frame) playOne();
    if (F.length !== frame || m.i32(match + 0xb0) !== stop[1]) return { error: 'the engine did not reach the stop' };
    held = { side, frame, tick: stop[1] };
    return { state: MC.teamState(m, match, side), stop };
  }
  function commitAt(side, commands) {
    if (!held || held.side !== side) return { ok: false, error: 'not holding for side ' + side };
    let recs;
    try { recs = MC.buildRecords(m, match, side, held.tick, commands || []); } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
    const tick = held.tick, from = stops.reduce((a, s) => (s[1] < tick && s[1] > a ? s[1] : a), 0);
    if (recs.length) {
      MC.appendLive(m, match, recs);
      // (what was given at later stops is gone with them)
      for (let i = commits.length - 1; i >= 0; i--) if (commits[i].frame >= held.frame) commits.splice(i, 1);
      commits.push({ frame: held.frame, recs, done: true, tick, from, commands: commands.map(c => Object.assign({}, c)) });
      // checkpoints from the stop on hold the match without the batch
      dropCheckpointsFrom(held.frame);
    }
    held = null;
    // changes: every batch given so far, with the stop it was given at and the
    // stop before that one: what the game's own match is changed by (W2C,
    // src/game/game-client.js watchOut)
    return { ok: true, records: recs.map(r => `${r.kind}@${r.tick}/${r.side}`), changes: commits.map(({ tick, from, commands }) => ({ tick, from, commands })) };
  }
  function releaseHold() { held = null; }
  function replayCommits() {
    const n = rec.doc.frames.length;
    for (const c of commits) if (!c.done && c.frame === n) { MC.appendLive(m, match, c.recs); c.done = true; }
  }
  function afterStep() {
    const s = MC.stopAfterStep(m, match);
    if (s) stops.push([rec.doc.frames.length, s.tick, s.type, s.down[0], s.down[1], s.flag]);
  }

  // P3-UI3: checkpoints for going back (opts.checkpointEvery loop heads
  // apart; 0 or absent: none). Each is the engine memory
  // (src/io/checkpoints.js) and the recorder's mark at a loop head, taken
  // before that loop head's frame is read, keyed by the frame count then.
  // Past opts.checkpointBytes the list is thinned (every other one dropped,
  // the interval doubled), so memory stays bounded however long the match.
  let every = opts.checkpointEvery | 0;
  const cpBytesCap = opts.checkpointBytes || 96 * 1024 * 1024;
  const CP = every > 0 ? require('./checkpoints.js').create(m, i => bytes(doc.segments[i].data)) : null;
  const cps = [];
  const cpCost = { taken: 0, ms: 0, maxMs: 0, restores: 0, restoreMs: 0, thinned: 0 };
  function checkpoint() {
    const n = rec.doc.frames.length;
    if (!CP || n % every !== 0 || (cps.length && cps[cps.length - 1].frames >= n)) return;
    const t0 = now();
    const mem = CP.take();
    cps.push({ frames: n, mem, mark: rec.mark(), hl: hl ? hl.mark() : null });
    const dt = now() - t0;
    cpCost.taken++; cpCost.ms += dt; if (dt > cpCost.maxMs) cpCost.maxMs = dt;
    if (CP.bytes() > cpBytesCap && cps.length > 2) {
      // keep the first (kick-off) and every other one after it
      const kept = cps.filter((c, i) => i % 2 === 0);
      cps.length = 0;
      cps.push(...kept);
      every *= 2;
      CP.keep(cps.map(c => c.mem));
      cpCost.thinned++;
    }
  }
  // Back to the latest checkpoint at or before frame `frame` (the
  // recording then holds that checkpoint's frames and the engine plays on
  // from there exactly as it did). Returns the frame count it went back to,
  // or -1 when there is no checkpoint (none kept).
  function rewindTo(frame) {
    if (!CP || !cps.length) return -1;
    let k = cps.length - 1;
    while (k > 0 && cps[k].frames > frame) k--;
    const c = cps[k];
    const t0 = now();
    const pages = CP.restore(c.mem);
    rec.rewind(c.mark);
    rec.doc.quiet.length = rec.doc.frames.length;
    rec.doc.sound.length = rec.doc.frames.length;
    if (hl && c.hl) { hl.rewind(c.hl); rec.doc.highlights = hlRows(hl.lists); }
    cps.length = k + 1;
    CP.keep(cps.map(x => x.mem));
    while (stops.length && stops[stops.length - 1][0] > c.frames) stops.pop();
    for (const x of commits) if (x.frame >= c.frames) x.done = false;
    out.ended = false;
    out.postMatch = null;
    delete out.fullTimePack;
    cost.error = null;
    const dt = now() - t0;
    cpCost.restores++; cpCost.restoreMs = dt;
    cpCost.lastRestore = { frames: c.frames, pages, ms: dt };
    return c.frames;
  }
  function dropCheckpointsFrom(frame) {
    if (!CP) return;
    let n = cps.length;
    while (n > 1 && cps[n - 1].frames >= frame) n--;
    if (n === cps.length) return;
    cps.length = n;
    CP.keep(cps.map(x => x.mem));
  }
  function checkpointStats() {
    return Object.assign({ every, kept: cps.length, bytes: CP ? CP.bytes() : 0, at: cps.map(c => c.frames) }, cpCost);
  }

  function playOne() {
    if (out.ended) return false;
    if (held) return true;
    if (commits.length) replayCommits();
    checkpoint();
    const t0 = now();
    rec.loopHead();
    while (rec.doc.quiet.length < rec.doc.frames.length) rec.doc.quiet.push(HL.frameFlags(m, match, hl));
    while (rec.doc.sound.length < rec.doc.frames.length) rec.doc.sound.push(SR.soundRow(m, match));
    let v;
    try { v = playTick(m, match, table); } catch (e) { cost.error = String(e && e.message || e); v = 0; }
    // a fault in the highlight builder stops the lists, not the match
    if (!cost.error && !cost.highlightsError) {
      try { afterTick(); } catch (e) { cost.highlightsError = String(e && e.stack || e); }
    }
    const dt = now() - t0;
    cost.ticks++; cost.ms += dt; if (dt > cost.max) cost.max = dt;
    if (dt > 1000 / 64) cost.over++;
    if (!cost.error) afterStep();
    if (v !== 1) finish();
    return !out.ended;
  }
  function finish() {
    if (out.ended) return;
    out.ended = true;
    const status = cost.error ? 'engine stopped: ' + cost.error : 'ok';
    const res = F.result(m, match);
    rec.finish({ status, result: res, check: F.checkAgainst(doc.replayReference || null, res) });
    if (cost.error) return;
    // checks only (tools/match-oracle/js_worlds.js): MATCH_STATS as packed
    // at full time, before the post-match step changes it
    if (opts.fullTimePack) out.fullTimePack = hexOf(require('./stats-world.js').packStatsRecord(m, match));
    // the game's post-match step, when the world says how the save filed
    // the match; the record it packs against the world's target record
    const pm = doc.postMatch;
    if (!pm) { out.postMatch = { ran: false, why: 'the world carries no post-match inputs' }; return; }
    const t0 = now();
    try {
      const pack = postMatch(m, match, pm.category, doc.archive);
      const target = pm.target ? fromHex(pm.target) : null;
      const n = pm.compareBytes || 3806;
      out.postMatch = { ran: true, category: pm.category, categoryKnown: pm.categoryKnown, bytes: pack.length,
        target: pm.targetKind || null, ms: now() - t0 };
      if (target) Object.assign(out.postMatch, { vsTarget: byteDiff(pack, target, n), equal: byteDiff(pack, target, n).bytes === 0 });
      if (opts.fullTimePack) out.postMatch.packFull = hexOf(pack);
      if (doc.meta && doc.meta.saved) rec.doc.saveCheck = F.saveCheck(rec.doc, pack, doc.meta);
    } catch (e) {
      out.postMatch = { ran: false, error: String(e && e.message || e) };
      rec.doc.saveCheck = { summary: `post-match step failed: ${e && e.message || e}` };
    }
  }
  return out;
}

module.exports = { playTick, withLog, parseEventWeights, parseEventBytes, eventTable, databaseLists, fromDoc, recordUid, postMatch, liveMatch,
  byteDiff, fromHex, hexOf };
