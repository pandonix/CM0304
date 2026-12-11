// P6-I1: the stage-B kick-off built from a .pkm, one copy for node and the
// page. This is the body of src/io/match-world.js buildFromPkm (P3-J1),
// moved here so the play page can build a new match's kick-off in the
// browser exactly as the node tools do; match-world.js keeps a wrapper that
// loads the pre-match world and finds the save's database on disk.
//
// buildKickoff(m, pkm, opts) on a pre-match world `m` (the replay machine
// just before the MATCH is allocated: whole_js.py pre, loaded by
// match-world.js loadWorld or engine-world.js fromDoc):
//   MATCH::MATCH (build.js), MATCH::unpack (unpack.js) and MATCH::start(0, 1)
//   (start.js, the replay's arguments). See match-world.js above
//   buildFromPkm for the stand-ins (database handles, the competition's
//   u16 +0x60 and nation reference +0x4c, the kits by club uid, +0x27).
// opts:
//   restoreIsAway  bool: MATCH_TEAM +0x27 restored (start.js restoreIsAway)
//   clubKits       { uid: [[fill, outline], ...] } (whole_js pre club_kits)
//   database       { competitions: { index: { x4c } }, refs: { '0x2c': [uid] } }
//                  or null (comp_values.json: the competitions' nation uids)
// Returns { m, match, allocs, input }.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const req = p => (node ? require(p) : root.CMEngineModules.require(p.replace(/^\.\.\//, '')));

  const LISTS = { competitions: 0x00d54ee0, people: 0x00d54efc, clubs: 0x00d54f2c,
    stadiums: 0x00d54f20, fixture_refs: 0x00d54f28 };
  const MATCH_SIZE = 0xa0f90;
  const VT_PERSON = 0x00c1e984;   // the database PERSON's vtable (4.1.5)

  function buildKickoff(m, pkm, opts) {
    opts = opts || {};
    const U = req('../core/unpack.js');
    const B = req('../core/build.js');
    const S = req('../core/start.js');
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
    // A competition's nation reference (+0x4c): a handle after the texts
    // whose uid comes from the save's database (match-world.js postMatch).
    m.handleUids = new Map();
    const db = comps.length ? (opts.database || null) : null;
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
    // The people table's main list answers what the archive embedded.
    if (m.databaseLists) {
      const t = m.u32(LISTS.people);
      const main = m.databaseLists.lists.get(m.u32(t));
      if (main) for (const [id, h] of embedded.people) main.set(id | 0, h);
    }
    const comp = m.u32(match + 0x18);
    if (comp !== 0) m.w16(comp + 0x60, m.u16(match + 0x3e));
    const clubInfo = new Map(input.log.filter(([, kind]) => kind === 'club').map(([h, , info]) => [h, info]));
    const kitsOf = opts.clubKits || {};
    if (opts.restoreIsAway) S.restoreIsAway(m, match);
    try {
      S.start(m, match, 0, 1, Object.assign({
        kitColour: (club, which, idx) => {
          const info = clubInfo.get(club);
          const par = info && info.parent;
          const uid = par && par[0] === 'nation' && par[1] !== -1 && par[2] !== null ? par[2] : info && info.uid;
          const kits = (info && kitsOf[String(uid)]) || [];
          const c = (idx << 24) >> 24;
          if (c >= 0 && c < kits.length) return kits[c][which === 0 ? 1 : 0] >>> 0;
          const first = c === 0 ? which === 0 : which !== 0;
          return m.u32(first ? 0x00d4554c : 0x00d454fc);
        },
      }, input));
    } finally {
      delete m.malloc;
    }
    return { m, match, allocs, input };
  }

  const api = { buildKickoff, LISTS, MATCH_SIZE, VT_PERSON };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMKickoffBuild = api;
})(this);
