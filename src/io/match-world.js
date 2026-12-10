// P3-J1: the world a whole match runs in when the JS port plays it alone.
//
// Until P3-J1 every JS tick of MATCH::simulate (008e3100) started from
// memory the original had just produced in Unicorn (tick_shadow.py). Here
// one Mem is built from the original's state at the first match-loop head
// (tools/match-oracle/whole_js.py snap.json.gz, after MATCH::start) and the
// port plays every tick from there on its own.
//
// What the world holds, and why each part is faithful:
//   * the heap (0x10000000, mapped for the replay's full 256 MB as the
//     Unicorn machine maps it: memory past the heap end reads as zero there
//     too), with the allocation sizes; the allocator is the bump allocator
//     both sides share (src/core/mem.js, tools/match-oracle/machine.py);
//   * the globals 0x00ab5000..0x00f95000: the pristine image
//     (copy/fixtures/match/image-4.1.5.bin) plus the snapshot's changes;
//   * the database stand-in area of the replay (0x0d000000, 8 MB as mapped
//     there): its trap bytes and the stand-in records the archive named, as
//     the original left them at kick-off. The port only reads them;
//   * the tactic library: the replay's lists are Python stand-ins, so the
//     answer of each get() comes from the map the snapshot carries
//     (src/core/tactic-library.js replayWorld), as in the shadow runs;
//   * the event table and the random logger: each tick goes through the
//     tick entry the tick shadow uses (src/test/ports-p3sim2.js tick):
//     m.eventTable reads the table where the original keeps it (the
//     replay's table holds no array, so every code gets the replay
//     stand-in's one variant), and every draw is appended to the MATCH's
//     random logger (+0x427a8) through m.hooks.randLog.
// Nothing else is served: a call the port cannot make on this memory
// throws, and match-run.js reports it as a gap with its tick.
//
// The driver calls simulate once with mode 5 and a6 = -1 for the whole
// match; the tick shadow showed that a fresh call with a6 = tick + 1 from a
// loop-head state plays exactly that tick. playTick does that; the loop
// ends when a call returns anything but 1 (a call that would have ended the
// driver's own loop: the end of the match, or a period's end in a mode that
// returns there), so the original's loop heads and ours line up one to one.
//
// Fingerprints (the same computation as whole_js.py, byte for byte):
//   objectsCrc: crc32 over the match objects (MATCH, ball, officials,
//     teams, MATCH_STATS, managers, every person in a team list), each over
//     its allocation size, in a fixed order;
//   fullFp: crc32 of the whole heap with the history padding masked (the
//     stack leftovers the path code stores into each person's position
//     history, see src/io/shadow-run.js PAD_OFFSETS), per 64 KB chunk, of
//     the globals and of the stand-in area.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { Mem } = require('../core/mem.js');
const TL = require('../core/tactic-library.js');
const SW = require('./stats-world.js');

const ROOT = path.resolve(__dirname, '../..');
const FIXTURES = path.join(ROOT, 'copy', 'fixtures', 'match');
const STANDIN_SIZE = 0x00800000;
const CHUNK = 0x10000;
const HIST_SIZE = 0x10680, HIST_REC = 0x1c, PAD = [9, 10, 11, 0x12, 0x13];

let simTick = null;
function tickEntry() {
  if (!simTick) simTick = require('../test/ports-p3sim2.js').tick;
  return simTick;
}

const gunzipB64 = s => zlib.gunzipSync(Buffer.from(s, 'base64'));
function readDoc(file) {
  const raw = fs.readFileSync(file);
  return JSON.parse(file.endsWith('.gz') ? zlib.gunzipSync(raw) : raw);
}

// A Mem from a snapshot or state document (whole_js.py state_doc).
function loadWorld(doc) {
  const heap = gunzipB64(doc.heap);
  const m = new Mem(doc.heap_base, doc.heap_size);
  m.bytes.set(heap);
  m.brk = doc.brk >>> 0;
  m.sizes = new Map(doc.sizes);
  const img = new Uint8Array(fs.readFileSync(path.join(FIXTURES, doc.image_file)));
  for (const [a, hx] of doc.image_changes) img.set(Buffer.from(hx, 'hex'), a - doc.image_base);
  m.image = m.addSegment(doc.image_base, img);
  const sb = gunzipB64(doc.standin[1]);
  const st = new Uint8Array(STANDIN_SIZE);
  st.set(sb);
  m.standin = m.addSegment(doc.standin[0], st);
  m.standinLen = sb.length;
  if (doc.tactic_library) m.tacticLibrary = TL.replayWorld(doc.tactic_library);
  if (doc.database_lists) m.databaseLists = databaseLists(doc.database_lists);
  return { m, match: doc.match >>> 0, tick: doc.tick };
}

// The replay's people table lists (whole_js.py database_lists): Python
// stand-ins whose get(i) answers the record the archive put at index i, or
// 0 (replay_pkm.Database.list_obj, missing). Asked by 004047b0
// (src/core/outer-late.js personById) for any list that is not a pointer
// list. A list the map does not name throws.
function databaseLists(map) {
  const lists = new Map();
  for (const [a, recs] of Object.entries(map.lists || {})) {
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

// One tick: simulate(MATCH, 5, -1, -1, -1, tick + 1). Returns its value.
function playTick(m, mt) {
  const t = m.i32(mt + 0xb0);
  return tickEntry()(m, mt, [5, -1, -1, -1, (t + 1) | 0]);
}

// -- fingerprints ----------------------------------------------------------------------
function uniq(list) {
  const seen = new Set(), out = [];
  for (const q of list) if (q && !seen.has(q)) { seen.add(q); out.push(q); }
  return out;
}
function persons(m, mt) {
  const out = [];
  for (const o of [0x88, 0x8c]) {
    const t = m.u32(mt + o);
    if (!t) continue;
    const sq = m.u32(t + 0x568);
    for (const [off, n] of [[0x4cc, m.u8(t + 0x528)], [0x534, Math.min(sq, 64)], [0x44c, m.u8(t + 0x564)]]) {
      if (n >= 0x80) continue;
      for (let j = 0; j < n; j++) out.push(m.u32(t + off + 4 * j));
    }
    out.push(m.u32(t + 0x448));
  }
  for (const o of [0x70, 0x74, 0x78, 0x80, 0x84]) out.push(m.u32(mt + o));
  return uniq(out);
}
function matchObjects(m, mt) {
  const out = [mt];
  for (const o of [0x68, 0x70, 0x74, 0x78, 0x7c, 0x80, 0x84, 0x88, 0x8c, 0x90]) out.push(m.u32(mt + o));
  for (const o of [0x88, 0x8c]) { const t = m.u32(mt + o); if (t) out.push(m.u32(t + 0x444)); }
  return uniq(out.concat(persons(m, mt)));
}
function bytesAt(m, a, n) {
  const s = m.seg(a, n);
  const o = (a >>> 0) - s.base;
  return s.bytes.subarray(o, o + n);
}
function objectsCrc(m, mt) {
  let crc = 0;
  const hdr = Buffer.alloc(8);
  for (const a of matchObjects(m, mt)) {
    const n = m.sizes.get(a) || 0;
    hdr.writeUInt32LE(a >>> 0, 0); hdr.writeUInt32LE(n >>> 0, 4);
    crc = zlib.crc32(hdr, crc);
    if (n) crc = zlib.crc32(bytesAt(m, a, n), crc);
  }
  return crc >>> 0;
}
function maskedHeap(m, mt) {
  const buf = Uint8Array.from(m.heap.bytes.subarray(0, m.brk - m.heap.base));
  for (const q of persons(m, mt)) {
    const h = m.u32(q + 0x14);
    if (!h) continue;
    const o = h - m.heap.base;
    if (o < 0 || o + HIST_SIZE > buf.length) continue;
    for (let r = o; r < o + HIST_SIZE; r += HIST_REC) for (const k of PAD) buf[r + k] = 0;
  }
  return buf;
}
function fullFp(m, mt) {
  const heap = maskedHeap(m, mt);
  const chunks = [];
  for (let k = 0; k < heap.length; k += CHUNK) chunks.push(zlib.crc32(heap.subarray(k, k + CHUNK)) >>> 0);
  return { brk: m.brk >>> 0, heap: zlib.crc32(heap) >>> 0, chunks,
    image: zlib.crc32(m.image.bytes) >>> 0,
    standin: zlib.crc32(m.standin.bytes.subarray(0, m.standinLen)) >>> 0 };
}
function row(m, mt) {
  return [m.i32(mt + 0xb0), m.i32(mt + 0xac), m.u32(mt + 0x6c8),
    m.u8(m.u32(mt + 0x88) + 0x4ac), m.u8(m.u32(mt + 0x8c) + 0x4ac), m.brk >>> 0, objectsCrc(m, mt)];
}

// -- the result --------------------------------------------------------------------------
function result(m, mt) {
  const st = m.u32(mt + 0x90);
  return { score: [m.i8(st + 0x6c), m.i8(st + 0x72)], half_time: [m.i8(st + 0x6d), m.i8(st + 0x73)],
    tick: m.i32(mt + 0xb0), clock: m.i32(mt + 0xac), state: m.u32(mt + 0x6c8),
    random_index: m.i32(mt + 0x4317c), seed: [m.i32(mt + 0x427b0), m.i32(mt + 0x427b4)] };
}
function packStats(m, mt) {
  return SW.packStatsRecord(m, mt);
}

// -- the post-match step (P3-I1) ------------------------------------------------------------
//
// After the driver returns, the game's post-match step (0061a120: MATCH
// 008ddb30, then MATCH_STATS_MANAGER::add_match giving the record its
// archive id) changes MATCH_STATS before the save files it; the port is
// src/core/post-match.js. Its inputs from the game world:
//   * the archive id (the save's id of the match) and the category the save
//     filed it under (copy/save-matches/<save>/matches.json; 0 when the
//     save's list has no such id, reported as not known);
//   * the uid of the competition's nation record (vtable slot 2, asked by
//     009675a0), answered by recordUid: in the replay's world (stage A) the
//     record is a database stand-in whose slot-2 trap answers the uid kept
//     at +4 (replay_pkm.py Database); in the world built from the .pkm
//     (stage B) it is the nation handle buildFromPkm made, with the uid of
//     the save's database. Any other record throws (not served).
// The draws go to the MATCH's random logger, as in a tick (withLog).
const STATS_RECORD = 3806;      // the bytes of the save's record MATCH_STATS packs
const STANDIN_TRAPS_END = 0x0d010000;

// The save's competition records and reference uids (comp_values.py), found
// as replay_pkm.py finds them: beside the archives' directory or one up.
function saveDatabase(preDoc) {
  const members = path.dirname(path.join(ROOT, preDoc.pkm));
  for (const d of [members, path.dirname(members)]) {
    const p = path.join(d, 'comp_values.json');
    if (fs.existsSync(p)) {
      const j = JSON.parse(fs.readFileSync(p, 'utf8'));
      return j.refs ? { competitions: j.competitions, refs: j.refs } : null;
    }
  }
  return null;
}

function archiveCategory(save, id) {
  const p = path.join(ROOT, 'copy', 'save-matches', save, 'matches.json');
  if (!fs.existsSync(p)) return { category: 0, known: false };
  const rec = JSON.parse(fs.readFileSync(p, 'utf8')).matches.find(x => x.archive_id === id);
  return rec ? { category: rec.category, known: true } : { category: 0, known: false };
}

function recordUid(m, rec) {
  rec >>>= 0;
  if (m.handleUids && m.handleUids.has(rec)) return m.handleUids.get(rec);
  if (m.standin && rec >= STANDIN_TRAPS_END && rec < m.standin.base + STANDIN_SIZE) {
    const slot2 = m.u32(m.u32(rec) + 8);
    if (slot2 < m.standin.base || slot2 >= STANDIN_TRAPS_END) throw new Error(`record ${rec.toString(16)}: vtable slot 2 is not a stand-in trap`);
    return m.i32(rec + 4);
  }
  throw new Error(`uid of database record ${rec.toString(16)} asked: not served by this world`);
}
function serveRecordUids(m) {
  m.recordUid = rec => recordUid(m, rec);
}

// The post-match step on a world at full time, then the pack:
// { pack (Buffer), category, category_known }.
function postMatch(m, mt, save, id) {
  const PM = require('../core/post-match.js');
  const { withLog } = require('../test/ports-p3m3.js');
  serveRecordUids(m);
  const c = archiveCategory(save, id);
  withLog(m, mt, () => PM.postMatchStep(m, mt, c.category, id));
  return { pack: Buffer.from(packStats(m, mt)), category: c.category, category_known: c.known };
}

// Differing byte offsets of a and b over n bytes (a missing byte differs),
// as a count and the first runs.
function byteDiff(a, b, n, cap = 20) {
  const idx = [];
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) idx.push(i);
  const runs = [];
  for (const i of idx) {
    const l = runs[runs.length - 1];
    if (l && l[1] === i - 1) l[1] = i; else runs.push([i, i]);
  }
  return { bytes: idx.length, runs: runs.slice(0, cap).map(([x, y]) => (x === y ? `${x}` : `${x}-${y}`)) };
}

// The record after the port's post-match step against the original's side
// (orig.json.gz): the save's record (its first STATS_RECORD bytes) and the
// original's own pack after its post-match step. The target is the save.
// Where the original's own replay does not give the save's record either
// (plan section 9.1 R1: a human club's input the archive does not hold) or
// there is no saved record, the target is the original's pack, and the
// match is flagged r1 so it is reported, not hidden.
function comparePostMatch(got, orig) {
  const post = Buffer.from(orig.pack_after_post_match, 'hex');
  const out = { bytes: got.length,
    vs_original_after_post_match: byteDiff(got, post, Math.max(got.length, post.length)) };
  if (orig.saved) {
    const sv = Buffer.from(orig.saved, 'hex').subarray(0, STATS_RECORD);
    out.vs_save = byteDiff(got, sv, STATS_RECORD);
    out.original_after_post_match_vs_save = byteDiff(post, sv, STATS_RECORD).bytes;
  }
  out.r1 = !!orig.saved && out.original_after_post_match_vs_save > 0;
  out.target = orig.saved && !out.r1 ? 'save' : 'original after post-match';
  out.ok = out.vs_original_after_post_match.bytes === 0 && (!out.vs_save || out.r1 || out.vs_save.bytes === 0);
  return out;
}

// -- Stage B: the kick-off built by the port from the .pkm ------------------------------
//
// The world is the replay machine just before the MATCH is allocated
// (whole_js.py pre: the database stand-ins, the event table, the tactic
// library the original TACTICS reader made, the static constructors'
// globals; no match code has run). From there the port does what
// src/io/kickoff-run.js does for tools/match-oracle/kickoff_compare.py:
// MATCH::MATCH (build.js), MATCH::unpack (unpack.js) and MATCH::start(0, 1)
// (start.js, the replay's arguments). Its stand-ins:
//   * database references: the port does not run the database readers; it
//     parses their bytes and stores an input handle (unpack.js
//     defaultInput) where the original stores a database pointer. Each
//     handle backs 16 bytes in its own segment with the record's index (a
//     stand-in record) or id (a person or club the archive embeds) at +8,
//     the field the engine and the statistics pack read; a name string
//     handle points at its UTF-16 text. Lists report the replay's counts:
//     people and clubs hold only what the archive embeds, the other lists
//     answer every index (replay_pkm.Database, LIST_COUNT);
//   * the competition record's u16 +0x60 from the archive's MATCH +0x3e
//     (replay_pkm.Replay.set_competition_from_archive, the same step), and
//     its nation reference +0x4c, for the post-match step (postMatch);
//   * a club's kit colours from the save's records by uid (comp_values.json,
//     replay_pkm.Replay._fill_team serves the same kits);
//   * MATCH_TEAM +0x27 restored when replay_pkm's rule says so;
//   * CRT rand() returns 0 as the oracle's import stub does (build.js); it
//     seeds only the RANDOMs that MATCH::start reseeds from the archive
//     (+0x427b0/+0x427b4) or the commentary RANDOM (+0x413d4, variants only).
const LISTS = { competitions: 0x00d54ee0, people: 0x00d54efc, clubs: 0x00d54f2c,
  stadiums: 0x00d54f20, fixture_refs: 0x00d54f28 };
const MATCH_SIZE = 0xa0f90;
const VT_PERSON = 0x00c1e984;   // the database PERSON's vtable (4.1.5)
function buildFromPkm(preDoc, pkm) {
  const U = require('../core/unpack.js');
  const B = require('../core/build.js');
  const S = require('../core/start.js');
  const { m } = loadWorld(preDoc);
  const allocs = [];
  const malloc = m.malloc.bind(m);
  m.malloc = size => { const a = malloc(size); allocs.push([a, size]); return a; };
  const match = m.malloc(MATCH_SIZE);
  B.matchCtor(m, match, 0);
  const base = U.defaultInput((list, i) => i < m.i32(m.u32(m.u32(LISTS[list])) + 8));
  const embedded = { people: new Map(), clubs: new Map() };
  const input = Object.assign({}, base, {
    ref: (list, i) => (embedded[list] ? embedded[list].get(i) || 0 : base.ref(list, i)),
    person: p => { const h = base.person(p); embedded.people.set(p.id, h); return h; },
    club: c => { const h = base.club(c); embedded.clubs.set(c.id, h); return h; },
  });
  U.unpackArchive(m, match, pkm, { input });
  const [lo, hi] = input.range();
  const texts = input.log.filter(([, kind]) => kind === 'string');
  const textBytes = texts.reduce((n, [, , t]) => n + 2 * t.length + 2, 0);
  const comps = input.log.filter(([, kind, info]) => kind === 'ref' && info.list === 'competitions');
  m.handles = m.addSegment(lo, new Uint8Array(Math.max(16, hi - lo) + textBytes + 16 * comps.length));
  let tp = hi;
  for (const [h, kind, info] of input.log) {
    if (kind === 'ref') m.w32(h + 8, info.index);
    else if (kind === 'person' || kind === 'club') {
      m.w32(h + 8, info.id);
      // an embedded person with its uid answers the PERSON's id method
      // (vtable +8, 00401230: the uid at +4) as the original's record does
      if (kind === 'person' && info.uid !== null && info.uid !== undefined) {
        m.w32(h, VT_PERSON);
        m.w32(h + 4, info.uid);
      }
    }
    else if (kind === 'string') {
      m.w32(h + 8, tp);
      for (let k = 0; k < info.length; k++) m.w16(tp + 2 * k, info.charCodeAt(k));
      tp += 2 * info.length + 2;
    }
  }
  // A competition's nation reference (+0x4c), the record whose uid the
  // post-match step asks (postMatch below): a handle after the texts whose
  // uid comes from the save's database as replay_pkm.py serves it
  // (_fill_competition: comp_values.json, the COMP record's x4c index into
  // the nation table's uids; -1 or past the table: none). Without the save's
  // database the handle has no uid, and asking it throws.
  m.handleUids = new Map();
  const db = comps.length ? saveDatabase(preDoc) : null;
  for (const [h, , info] of comps) {
    const nh = tp;
    tp += 16;
    m.w32(nh + 8, -1);
    if (db) {
      const rec = db.competitions[String(info.index)];
      if (!rec) throw new Error(`competition ${info.index} is not in the save's database (comp_values.json)`);
      const uids = db.refs['0x2c'];
      if (!(rec.x4c >= 0 && rec.x4c < uids.length)) { m.w32(h + 0x4c, 0); continue; }
      m.w32(nh + 4, uids[rec.x4c]);
      m.w32(nh + 8, rec.x4c);
      m.handleUids.set(nh, uids[rec.x4c] | 0);
    }
    m.w32(h + 0x4c, nh);
  }
  // The people table's main list answers what the archive embedded (the
  // original's unpack puts each embedded person there by its id; see
  // databaseLists); the added list stays empty.
  if (m.databaseLists) {
    const t = m.u32(LISTS.people);
    const main = m.databaseLists.lists.get(m.u32(t));
    if (main) for (const [id, h] of embedded.people) main.set(id | 0, h);
  }
  const comp = m.u32(match + 0x18);
  if (comp !== 0) m.w16(comp + 0x60, m.u16(match + 0x3e));
  const clubInfo = new Map(input.log.filter(([, kind]) => kind === 'club').map(([h, , info]) => [h, info]));
  if (preDoc.restore_is_away) S.restoreIsAway(m, match);
  try {
    S.start(m, match, 0, 1, Object.assign({
    kitColour: (club, which, idx) => {
      const info = clubInfo.get(club);
      // the kits are those of the record the club's +0x1c points at: an
      // embedded club whose parent reference carries an id and a uid (the
      // 0x32 reader, 0040f510) points at that record, as the original's
      // stand-in for it shows; otherwise the club's own uid names it
      const par = info && info.parent;
      const uid = par && par[0] === 'nation' && par[1] !== -1 && par[2] !== null ? par[2] : info && info.uid;
      const kits = (info && preDoc.club_kits && preDoc.club_kits[String(uid)]) || [];
      const c = (idx << 24) >> 24;
      if (c >= 0 && c < kits.length) return kits[c][which === 0 ? 1 : 0] >>> 0;
      const first = c === 0 ? which === 0 : which !== 0;
      return m.u32(first ? 0x00d4554c : 0x00d454fc);
      },
    }, input));
  } finally {
    delete m.malloc;
  }
  return { m, match, allocs, preBrk: preDoc.brk >>> 0, input };
}

// -- comparing two worlds whose heaps are laid out differently ----------------------------
//
// The original interleaves database allocations (the people, clubs and
// strings an archive embeds) with the engine's, and stores database
// pointers where the port stores handles. A Linker pairs the port's
// allocations with the original's: in allocation order, each port
// allocation with the next original one of the same size made after the
// pre-match heap end (the original's extra ones are skipped as database
// memory). Two dwords are equal when their values are equal, when they
// point at the same offset of paired allocations, or when both are
// database pointers (a handle on the port's side; on the original's a
// stand-in or heap outside the paired allocations).
class Linker {
  constructor(mA, mB, preBrk) {
    this.mA = mA; this.mB = mB; this.preBrk = preBrk >>> 0;
    this.pairs = [];            // [addrB, addrA, size]
    this.byB = []; this.byA = [];
    this.lastA = this.preBrk; this.lastB = this.preBrk;
    this.unmatched = 0;
  }
  // pair the allocations made since the last call
  sync() {
    const newer = (m, after) => [...m.sizes.entries()].filter(([a]) => a >= after).sort((x, y) => x[0] - y[0]);
    const as = newer(this.mA, this.lastA), bs = newer(this.mB, this.lastB);
    let j = 0;
    for (const [b, n] of bs) {
      while (j < as.length && as[j][1] !== n) j++;
      if (j >= as.length) { this.unmatched++; continue; }
      this.pairs.push([b, as[j][0], n]);
      j++;
    }
    this.lastA = this.mA.brk; this.lastB = this.mB.brk;
    this.byB = this.pairs.slice().sort((x, y) => x[0] - y[0]);
    this.byA = this.pairs.slice().sort((x, y) => x[1] - y[1]);
  }
  static find(list, k, v) {
    let lo = 0, hi = list.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1, e = list[mid];
      if (v < e[k]) hi = mid - 1; else if (v >= e[k] + Math.max(e[2], 1)) lo = mid + 1; else return e;
    }
    return null;
  }
  isDbA(v) {
    if (v >= 0x0d000000 && v < 0x0d800000) return true;
    // the heap as it was before the MATCH (the replay's string heap, the
    // stand-in lists, the tactic library) and the database's own
    // allocations after it (the records an archive embeds)
    if (v >= 0x10000000 && v < this.mA.brk) return !Linker.find(this.byA, 1, v);
    return false;
  }
  isHandleB(v) { const h = this.mB.handles; return !!h && v >= h.base && v < h.end; }
  sameWord(va, vb) {
    if (va === vb) return true;
    const p = Linker.find(this.byB, 0, vb);
    if (p) return va === ((p[1] + (vb - p[0])) >>> 0);
    return this.isHandleB(vb) && this.isDbA(va);
  }
  // Differing bytes of the pair (b, a, n) not explained by a pointer, as
  // offsets. History padding of a person is skipped (mask: offsets to skip).
  diffPair(b, a, n, skip) {
    const sa = this.mA.seg(a, n), sb = this.mB.seg(b, n);
    const A = sa.bytes.subarray(a - sa.base, a - sa.base + n), Bb = sb.bytes.subarray(b - sb.base, b - sb.base + n);
    const out = [];
    for (let k = 0; k < n; k++) {
      if (A[k] === Bb[k] || (skip && skip(k))) continue;
      let ok = false;
      for (let s = Math.max(0, k - 3); s <= k && s + 4 <= n && !ok; s++) {
        const va = (A[s] | A[s + 1] << 8 | A[s + 2] << 16 | A[s + 3] << 24) >>> 0;
        const vb = (Bb[s] | Bb[s + 1] << 8 | Bb[s + 2] << 16 | Bb[s + 3] << 24) >>> 0;
        if (va !== vb && this.sameWord(va, vb)) ok = true;
      }
      if (!ok) out.push(k);
    }
    return out;
  }
}

// Globals of the database side, not the engine (kickoff_compare.py
// IMAGE_EXCLUDE): the database's people list (pointer, count), which grows
// when an archive embeds a person, and the person-reference reader's three
// static name strings with their first-use flags.
const DB_GLOBALS = [[0x00d54da4, 0x00d54dac], [0x00d54e84, 0x00d54eac]];

// The port's state (B) against the original's (A) at the same moment: every
// paired allocation (history padding masked) and the globals.
function compareWorlds(L, mtA, mtB, limit = 20) {
  L.sync();
  const hist = new Set();
  for (const q of persons(L.mB, mtB)) { const h = L.mB.u32(q + 0x14); if (h) hist.add(h); }
  const padSkip = k => PAD.includes(k % HIST_REC);
  const runs = [];
  let bytes = 0, pairsBad = 0;
  for (const [b, a, n] of L.pairs) {
    const d = L.diffPair(b, a, n, hist.has(b) && n === HIST_SIZE ? padSkip : null);
    if (!d.length) continue;
    pairsBad++; bytes += d.length;
    if (runs.length < limit) runs.push({ port: b, original: a, size: n, offsets: d.slice(0, 8), count: d.length });
  }
  const gi = L.mA.image, gb = L.mB.image;
  const g = [];
  for (let k = 0; k < gi.bytes.length; k++) {
    if (gi.bytes[k] === gb.bytes[k]) continue;
    if (DB_GLOBALS.some(([x, y]) => gi.base + k >= x && gi.base + k < y)) continue;
    const s = k & ~3;
    const va = gi.view.getUint32(s, true), vb = gb.view.getUint32(s, true);
    if (L.sameWord(va, vb)) continue;
    g.push(gi.base + k);
  }
  return { pairs: L.pairs.length, unmatched_port_allocations: L.unmatched, pairs_differing: pairsBad, bytes, runs,
    globals_bytes: g.length, globals_first: g.slice(0, 8) };
}

module.exports = { loadWorld, readDoc, playTick, persons, matchObjects, objectsCrc, fullFp, maskedHeap, row,
  result, packStats, CHUNK, buildFromPkm, Linker, compareWorlds, MATCH_SIZE,
  STATS_RECORD, saveDatabase, archiveCategory, recordUid, serveRecordUids, postMatch, byteDiff, comparePostMatch };
