// W1-E: one place that registers every port the database load needs on a
// W1-D runtime (game-rt.js): W1-D's streams, files and small helpers (game-util.js), W1-C's text (its
// ports have the shape (m, ecx, args, ctx); adapted here), and leg E's.
//
// The text adapter: W1-C's RAW_STRING read and write take their stream
// functions as `io` (game-text.js); here they go through the runtime, so
// whatever is registered for those addresses (a port or a stand-in) runs.
// RAW_STRING read (0097f010) keeps a 0x808-byte buffer in its frame; it
// gets one on the runtime's stack.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const req = (n, g) => node ? require(n) : root[g];
  const Stream = req('./game-stream.js', 'CMGameStream');
  const Files = req('./game-files.js', 'CMGameFiles');
  const Util = req('./game-util.js', 'CMGameUtil');
  const Text = req('./game-text.js', 'CMGameText');
  const Pool = req('./game-db-pool.js', 'CMGameDbPool');
  const Table = req('./game-db-table.js', 'CMGameDbTable');
  const Small = req('./game-db-small.js', 'CMGameDbSmall');
  const Clear = req('./game-db-clear.js', 'CMGameDbClear');
  const Head = req('./game-db-head.js', 'CMGameDbHead');
  const Crt = req('./game-db-crt.js', 'CMGameDbCrt');
  // W1-F (leg F, game-db-club.js / game-db-geo.js) and the one W1-D2 helper
  // they call (the vector constructor 00a400ac, game-load.js); optional so
  // that a page without them still loads
  const Club = req('./game-db-club.js', 'CMGameDbClub');
  const Geo = req('./game-db-geo.js', 'CMGameDbGeo');
  const Load = req('./game-load.js', 'CMGameLoad');
  // W1-H (leg H, game-db-team.js / game-db-people.js); optional as well
  const Team = req('./game-db-team.js', 'CMGameDbTeam');
  const People = req('./game-db-people.js', 'CMGameDbPeople');
  // W1-I (leg I, game-db-lang.js); optional as well
  const Lang = req('./game-db-lang.js', 'CMGameDbLang');
  // W1-G (leg G, game-db-names.js: the person-name tables) and W1-E4 (leg
  // E, game-db-main.js: the database load 00749ae0 itself and its link
  // pass); optional as well
  const Names = req('./game-db-names.js', 'CMGameDbNames');
  const Main = req('./game-db-main.js', 'CMGameDbMain');

  const IO = [0x00974210, 0x009741b0, 0x00974440, 0x00974410];

  function textPorts() {
    const out = {};
    for (const [a, f] of Object.entries(Text.PORTS)) {
      const addr = Number(a);
      out[addr] = (R, ecx, ...args) => {
        const io = {};
        for (const k of IO) io[k] = (m, s, x) => R.call(k, s, x);
        if (addr !== 0x0097f010) return f(R.m, ecx, args, { io });
        const sp = R.sp;
        try {
          const frame = (R.alloca(0x810) + 0x810) >>> 0;
          return f(R.m, ecx, args, { io, frame });
        } finally { R.sp = sp; }
      };
    }
    return out;
  }

  // leg E's ports by address
  const E_PORTS = Object.assign({}, Pool.PORTS, Table.PORTS, Small.PORTS, Clear.PORTS, Head.PORTS, Crt.PORTS,
    Main && Main.PORTS);
  // leg F's ports by address (W1-F)
  const F_PORTS = Object.assign({}, Club && Club.PORTS, Geo && Geo.PORTS,
    Load && Load.PORTS ? { 0x00a400ac: Load.PORTS[0x00a400ac] } : {});
  // leg H's ports by address (W1-H)
  const H_PORTS = Object.assign({}, Team && Team.PORTS, People && People.PORTS);
  // leg I's ports by address (W1-I)
  const I_PORTS = Object.assign({}, Lang && Lang.PORTS);
  // leg G's ports by address (W1-G)
  const G_PORTS = Object.assign({}, Names && Names.PORTS);

  // everything; `extra` (e.g. test stand-ins) last, so it can replace
  function register(R, extra) {
    R.register({ 0x009740c0: (R2, _, n) => R2.newMem(n) });
    R.register(Stream.PORTS);
    R.register(Files.PORTS);
    R.register(Util.PORTS);
    R.register(textPorts());
    R.register(E_PORTS);
    R.register(F_PORTS);
    R.register(H_PORTS);
    R.register(I_PORTS);
    R.register(G_PORTS);
    if (extra) R.register(extra);
    return R;
  }

  const api = { register, textPorts, E_PORTS, F_PORTS, H_PORTS, I_PORTS, G_PORTS };
  if (node && module.exports) module.exports = api;
  else root.CMGameDbLink = api;
})(this);
