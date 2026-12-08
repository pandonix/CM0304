// The game's tactic library as the match engine sees it (P3-E4): the
// process registry and the tactic server's list of TACTICS records.
//
// Boundary. These two lists are world data from the save game (the tactic
// server's records come from tactics_man.dat), not match memory. The
// engine reaches them through two virtual get() calls (vtable +0x24): the
// registry's get(process id) returns the tactic server, and the server's
// list (server +8) get(index) returns a TACTICS. Everything around the
// calls (the registry pointer, the vtables, the server's count and flags,
// the records themselves) is read from memory where the original reads it;
// only the answer of each get() comes from a world model:
//
//   world.get(m, list, fn, i) -> address (0: none)
//
// with `list` the list object (ecx of the call), `fn` the method found in
// its vtable and `i` the argument. Two models:
//   * memoryWorld: the fixtures' x86 stand-in (tools/match-oracle/
//     groups_p3e4.py): list +4 points to an array of 4-byte entries,
//     get(i) returns entry i. The reads are the stand-in code's reads.
//   * replayWorld(map): the archive replays (tools/match-oracle/replay_pkm.py
//     install_tactic_library), whose lists are Python stand-ins; the shadow
//     run passes their contents (list address -> index -> record) here.
// m.tacticLibrary picks the model; the memory one when it is unset.
(function (root) {
  'use strict';

  const PROCESSES = 0x00eee4fc;     // the process registry (4.1.0 00ed8ccc)

  class Unported extends Error {}

  const memoryWorld = {
    get(m, list, fn, i) {
      return m.u32((m.u32(list + 4) + 4 * i) >>> 0);
    },
  };

  // map: { lists: { "<list address>": { "<index>": record address } } }.
  // Lists in the map answer 0 for an index they do not hold (the replay's
  // lists are made with missing=True).
  function replayWorld(map) {
    const lists = new Map();
    for (const [a, recs] of Object.entries(map.lists || {})) {
      lists.set(Number(a) >>> 0, new Map(Object.entries(recs).map(([i, r]) => [Number(i) >>> 0, Number(r) >>> 0])));
    }
    return {
      get(m, list, fn, i) {
        const recs = lists.get(list >>> 0);
        if (!recs) throw new Unported(`tactic library: list ${(list >>> 0).toString(16)} not in the replay's map (not ported)`);
        return recs.get(i >>> 0) || 0;
      },
    };
  }

  const world = m => m.tacticLibrary || memoryWorld;

  // A virtual get(i) on a list object: the vtable and the method are read
  // as the caller reads them; the model answers.
  function get(m, list, i) {
    const fn = m.u32(m.u32(list) + 0x24);
    return world(m).get(m, list >>> 0, fn, i >>> 0) >>> 0;
  }

  // 009824d0 (00974600): the process with id `id` (a byte) from the
  // registry, 0 when there is no registry.
  function process(m, id) {
    const reg = m.u32(PROCESSES);
    if (reg === 0) return 0;
    return get(m, reg, id & 0xff);
  }

  const api = { process, get, memoryWorld, replayWorld, Unported, PROCESSES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMTacticLibrary = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
