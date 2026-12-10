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

// { id: [weight...] } -> the model events.js reads (variants, total,
// weight(k), no follow-ups); an id the table lacks gets the replay
// stand-in's record, as record_frames.py leaves it.
function eventTable(weights) {
  const stand = EV.replayEventTable();
  const recs = new Map();
  for (const [id, ws] of Object.entries(weights)) {
    const total = ws.reduce((a, b) => a + b, 0);
    recs.set(Number(id), { variants: ws.length, total, weight: k => ws[k] | 0, followA: 0, followB: 0 });
  }
  return { get: i => recs.get(i) || stand.get(i) };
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
  return { m, match: doc.match >>> 0 };
}

module.exports = { playTick, withLog, parseEventWeights, eventTable, databaseLists, fromDoc };
