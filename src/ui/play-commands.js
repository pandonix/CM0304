// The play page's channel to the match engine (stream P6-T1).
//
// Stream P6-O1 is writing the engine side of the player's commands (the
// original's in-match instruction paths, ported and checked in Unicorn) and
// owns src/ui/commands.js. Until that is there, the screens send their
// changes through this adapter, which has the shape we expect:
//
//   cmd.apply(change) -> { ok, pending, note }
//   change: { type: 'substitution', team, off, on }          (person ids of driver.teams)
//           { type: 'positions', team, slots: [{ id, col, row }] }  (tactics pitch grid, 7 x 6 + keeper)
//           { type: 'tactics', team, instructions: { <xml id>: value|null }, setPieces: { ... } }
//           { type: 'lineup', team, starters: [id x 11], bench: [id ...] }   (before kick-off)
//
// Routing: root.CMCommands (O1) when present and it takes the type; else the
// driver's own applyChange (the mock driver plays substitutions); else the
// change is kept on the page only and reported as pending. Nothing is faked
// in the engine. For a side with a human manager (new matches, P6-I1) the
// page (src/ui/play.js commit) holds the engine at the next stop through
// driver.commands, applies the changes there and commits on Confirm (Cancel
// releases); positions, player instructions and set pieces still stay
// pending in the match. Before kick-off the team instructions go into the
// archive and the match is built again (play.js prematchRebuild).
(function (root) {
  'use strict';

  function create(driver, opts) {
    opts = opts || {};
    const mock = !!opts.mock;
    const log = [];
    const O1 = () => root.CMCommands || null;

    function supports(type) {
      const c = O1();
      // O1 takes a change only while the engine holds at a stop (driver.commands.hold)
      if (c && typeof c.supports === 'function' && c.supports(type) && driver && driver.commands && driver.commands.held) return 'engine';
      if (type === 'substitution' && driver && typeof driver.applyChange === 'function' && mock) return 'driver';
      if (mock) return 'page';     // the mock driver has no tactics: the page keeps them
      return null;
    }
    function apply(change) {
      const how = supports(change.type);
      let res;
      if (how === 'engine') {
        const r = O1().apply(driver, change);
        res = { ok: r !== false, pending: false, via: 'engine', note: '' };
      } else if (how === 'driver') {
        const r = driver.applyChange(change);
        res = { ok: r !== false, pending: false, via: 'driver', note: '' };
      } else if (how === 'page') {
        res = { ok: true, pending: false, via: 'page', note: '' };
      } else {
        res = { ok: false, pending: true, via: null, note: 'engine_pending' };
      }
      log.push({ change, res, time: driver && driver.state ? driver.state.time : null });
      return res;
    }
    return { apply, supports, log };
  }

  const api = { create };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMPlayCommands = api;
})(this);
