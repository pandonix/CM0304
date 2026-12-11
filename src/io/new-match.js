// P6-I1: a new match built on demand, in the page or under node, the same
// way: two real kick-off archives composed into a new .pkm (compose.js,
// P6-N1), then the stage-B kick-off built from it (kickoff-build.js, the
// body of match-world.js buildFromPkm), then the world document the engine
// driver plays (engine-world.js liveMatch / fromDoc).
//
// spec (copy/ui-build/play-pool.js gives the parts that come from the saves):
//   base       the pre-match world as a world document: the replay machine
//              before the MATCH exists (whole_js.py pre; the same for every
//              save, tools/match-oracle/play_pool.js serialises it), with
//              segments [heap, image, standin], sizes, brk, tacticLibrary,
//              databaseLists
//   v, w       the two source archives (Uint8Array): v the home club's home
//              archive, w the away club's archive, its block on side bSide
//   bSide, ctx, seeds, human, teamWord   compose()'s arguments (teamWord:
//              the pre-match team instructions, { home|away: u32 })
//   kits       the save's club kits by uid (whole_js.py pre club_kits)
//   database   the save's competition records for the post-match step
//              ({ competitions: { index: { x4c } }, refs: { '0x2c': [uid] } })
//   eventWeights  the commentary weights (as in every world file)
//   name, save, archive   labels: the recording's source and the
//              post-match step's archive id
// buildDoc(spec, baseBytes) -> { doc, pkm, plan }: doc has the shape of a
// world file (js_frames.js serializeWorld) but each segment's data is the
// bytes themselves (play it with bytes = x => x); baseBytes(data) decodes a
// base segment (engine-driver.js decode's map, or gunzip under node).
//
// The kick-off is built with +0x27 not restored when a side is human (the
// game plays such a match in a MATCH_SESSION rebuilt from the archive,
// compose_check.py run) and restored otherwise.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const req = p => (node ? require(p) : root.CMEngineModules.require(p.replace(/^\.\//, 'io/')));

  const STATS_RECORD = 3806;

  // the trailing zero bytes of a segment are not kept (js_frames.js usedLength)
  function usedLength(bytes) {
    let n = bytes.length;
    while (n > 0 && bytes[n - 1] === 0) n--;
    return n;
  }

  // the recording's names from the archive itself: each squad member's full
  // name and surname by person id (MATCH_PERSON +0xc), the referee, the clubs
  function metaOf(N) {
    const names = {};
    for (const t of [N.home, N.away]) for (const p of t.players) names[String(p.id)] = { name: p.names[0], surname: p.names[1] };
    const clubs = {};
    for (const t of [N.home, N.away]) clubs[String(t.teamId)] = { name: t.names[0], short: t.names[1], from: 'the archive\'s team block' };
    return { names, referee: N.head.referee.names[0] || null, clubs };
  }

  function buildDoc(spec, baseBytes) {
    const C = req('./compose.js');
    const EW = req('./engine-world.js');
    const KB = req('./kickoff-build.js');
    const r = C.compose(spec.v, spec.w, spec.bSide, spec.ctx, spec.seeds, spec.human || null,
      spec.teamWord ? { teamWord: spec.teamWord } : null);
    const clashes = C.uidClashes(r.N);
    if (clashes.length) throw new Error('person uids on both sides: ' + clashes.join(','));
    const { m } = EW.fromDoc(spec.base, baseBytes);
    const B = KB.buildKickoff(m, r.bytes, { restoreIsAway: !spec.human, clubKits: spec.kits || null, database: spec.database || null });
    const names = new Map([[m.heap, null], [m.image, 'image'], [m.standin, 'standin'], [m.handles, 'handles']]);
    const segments = m.segments.map(s => {
      const n = s === m.heap ? m.brk - m.heap.base : usedLength(s.bytes);
      return { name: names.get(s) || null, base: s.base, size: s.bytes.length, data: s.bytes.slice(0, n) };
    });
    let dbl = null;
    if (m.databaseLists) {
      dbl = {};
      for (const [a, recs] of m.databaseLists.lists) dbl[a] = Object.fromEntries(recs);
    }
    const doc = {
      format: 'cm-engine-world-1',
      note: 'built in the page from two archives of a save (src/io/new-match.js): do not publish',
      match: B.match, brk: m.brk, sizes: [...m.sizes.entries()], segments, standinLen: m.standinLen,
      tacticLibrary: spec.base.tacticLibrary || null, databaseLists: dbl,
      handleUids: m.handleUids ? [...m.handleUids.entries()] : null,
      name: spec.name || 'new match', save: spec.save || null, archive: spec.archive == null ? 0 : spec.archive,
      restore: spec.human ? 'off' : 'on', pkm: null,
      meta: metaOf(r.N), eventWeights: spec.eventWeights || null, replayReference: null,
      // a new match has no saved record: the post-match step runs with the
      // category of a match the save never filed (0) and nothing to compare
      postMatch: { category: 0, categoryKnown: false, compareBytes: STATS_RECORD, target: null, targetKind: null, r1: false },
      newMatch: { plan: r.plan, seeds: spec.seeds, human: spec.human || null },
    };
    return { doc, pkm: r.bytes, plan: r.plan, scan: r.N };
  }

  const api = { buildDoc, metaOf, usedLength };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMNewMatch = api;
})(this);
