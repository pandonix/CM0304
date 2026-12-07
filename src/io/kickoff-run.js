// Runner for tools/match-oracle/kickoff_compare.py: builds a MATCH from a
// .pkm with the JS port, from the memory the original starts from (the
// image's globals and the heap just before the MATCH is allocated), and
// writes every engine allocation for the comparison.
//
//   node src/io/kickoff-run.js meta.json
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { Mem } = require('../core/mem.js');
const B = require('../core/build.js');

const meta = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const heap = fs.readFileSync(meta.heap);
const image = new Uint8Array(fs.readFileSync(meta.image));
const SLACK = 0x08000000;
const m = new Mem(meta.heap_base, heap.length + SLACK);
m.bytes.set(heap);
m.brk = meta.brk;
m.sizes = new Map(meta.sizes);
m.addSegment(meta.image_base, image);

// Record the engine allocations in order.
const allocs = [];
const malloc = m.malloc.bind(m);
m.malloc = size => { const a = malloc(size); allocs.push([a, size]); return a; };

let built, input = null;
const pkm = fs.readFileSync(meta.pkm);
const MATCH_SIZE = 0xa0f90;
const match = m.malloc(MATCH_SIZE);
B.matchCtor(m, match, 0);
if (meta.stage !== 'ctor') {
  const U = require('../core/unpack.js');
  // The database the oracle stands in for (tools/match-oracle/replay_pkm.py
  // Database): every list reports a count from memory and answers every
  // index, except people and clubs, which hold only what an archive embedded
  // ("missing" lists: a reference to anyone else resolves to 0).
  const LISTS = { competitions: 0x00d54ee0, people: 0x00d54efc, clubs: 0x00d54f2c,
    stadiums: 0x00d54f20, fixture_refs: 0x00d54f28 };
  const base = U.defaultInput((list, i) => i < m.i32(m.u32(m.u32(LISTS[list])) + 8));
  const embedded = { people: new Map(), clubs: new Map() };
  input = Object.assign({}, base, {
    ref: (list, i) => (embedded[list] ? embedded[list].get(i) || 0 : base.ref(list, i)),
    person: p => { const h = base.person(p); embedded.people.set(p.id, h); return h; },
    club: c => { const h = base.club(c); embedded.clubs.set(c.id, h); return h; },
  });
  built = U.unpackArchive(m, match, pkm, { stopBeforeTeams: meta.stage === 'head', input });
}
if (meta.stage === 'start' || meta.stage.startsWith('start@')) {
  // Database records as the engine reads them: each handle backs 16 bytes,
  // +8 the record's id (a stand-in record keeps its index there; an
  // embedded person or club its own id).
  // A string handle is an interned-string node: +8 points at its UTF-16
  // text (kept after the records).
  const [lo, hi] = input.range();
  const texts = input.log.filter(([, kind]) => kind === 'string');
  const textBytes = texts.reduce((n, [, , t]) => n + 2 * t.length + 2, 0);
  m.addSegment(lo, new Uint8Array(Math.max(16, hi - lo) + textBytes));
  let tp = hi;
  for (const [h, kind, info] of input.log) {
    if (kind === 'ref') m.w32(h + 8, info.index);
    else if (kind === 'person' || kind === 'club') m.w32(h + 8, info.id);
    else if (kind === 'string') {
      m.w32(h + 8, tp);
      for (let k = 0; k < info.length; k++) m.w16(tp + 2 * k, info.charCodeAt(k));
      tp += 2 * info.length + 2;
    }
  }
  // The competition record's u16 +0x60 as the game had it at kick-off: the
  // game's match build (008e97c0) copied it to MATCH +0x3e, which the archive
  // keeps (replay_pkm.Replay.set_competition_from_archive, the same step).
  const comp = m.u32(match + 0x18);
  if (comp !== 0) m.w16(comp + 0x60, m.u16(match + 0x3e));
  const clubInfo = new Map(input.log.filter(([, kind]) => kind === 'club').map(([h, , info]) => [h, info]));
  const S = require('../core/start.js');
  // MATCH_TEAM +0x27 as the game's build leaves it (see S.restoreIsAway);
  // the caller passes whether this match gets it (replay_pkm's rule).
  if (meta.restore_is_away) S.restoreIsAway(m, match);
  S.start(m, match, 0, 0, Object.assign({
    // 0074d390 (which 0: a kit's second colour, 00752a60) / 0074d370
    // (which 1: its first, 00752a00) of the club's kit `idx`, from the
    // save's club record (meta.club_kits by uid, the kits the original was
    // served); a club without that kit gives one of two colour globals.
    kitColour: (club, which, idx) => {
      const info = clubInfo.get(club);
      const kits = (info && meta.club_kits && meta.club_kits[String(info.uid)]) || [];
      const c = (idx << 24) >> 24;
      if (c >= 0 && c < kits.length) return kits[c][which === 0 ? 1 : 0] >>> 0;
      const first = c === 0 ? which === 0 : which !== 0;
      return m.u32(first ? 0x00d4554c : 0x00d454fc);
    },
  }, input), meta.stage === 'start' ? null : meta.stage.slice(6));
}

const dir = path.dirname(meta.out);
const out = { match, engine: [], image: 'port-image.bin', handles: built ? built.handles : null, pos: built ? built.pos : null };
allocs.forEach(([a, n], i) => {
  const f = `port-${i}.bin`;
  const b = new Uint8Array(n);
  for (let k = 0; k < n; k++) b[k] = m.u8(a + k);
  fs.writeFileSync(path.join(dir, f), b);
  out.engine.push([a, n, f]);
});
fs.writeFileSync(path.join(dir, out.image), image);
fs.writeFileSync(meta.out, JSON.stringify(out));
