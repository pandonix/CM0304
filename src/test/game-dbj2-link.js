// W1-J2: the ports the rule-group load steps need on a W1-D runtime:
// GAME:load's own (game-load.js), everything game-db-link.js registers,
// the folder ports, W1-J1's rule ports (game-rules-*.js, the ones not
// marked pending), the names, leg K's ports and test-side extras, W1-E's
// test-side stand-ins where no port exists (as tools/game-oracle/
// w1s_steps.js regAll), and leg J2's (game-rules-groups.js) last.
'use strict';
const Link = require('../game/game-db-link.js');
const Load = require('../game/game-load.js');
const Folders = require('../game/game-folders.js');
const Names = require('../game/game-db-names.js');
const J2 = require('../game/game-rules-groups.js');

const J1 = {};
for (const f of ['base', 'settings', 'transfer', 'nations']) {
  const mod = require(`../game/game-rules-${f}.js`);
  for (const [a, fn] of Object.entries(mod.PORTS)) if (!(mod.SPEC && mod.SPEC[a] && mod.SPEC[a].pending)) J1[a] = fn;
}
const opt = f => { try { return require(f); } catch (e) { return {}; } };
const K = opt('../game/game-events-cfg.js');
// W1-J3 ported three J2 rows (+J2 in its claims): 007b24f0, 007d7600, 007bb800;
// and its own 007b1650, which 008c3ba0 calls when the planner is reset with load
const J3 = opt('../game/game-rules-comps.js');
const J3_FOR_J2 = [0x007b24f0, 0x007d7600, 0x007bb800, 0x007b1650];
const KL = opt('./game-dbk-link.js');
const { STAND_INS } = require('./game-db-standins.js');

function register(R, extra) {
  R.register(Folders.PORTS);
  R.register(Load.PORTS);
  Link.register(R, Object.assign({}, J1, Names.PORTS, KL.EXTRA || {}, K.PORTS || {}));
  for (const [a, f] of Object.entries(STAND_INS)) { try { R.port(+a); } catch (e) { R.register({ [a]: f }); } }
  R.register(J2.PORTS);
  for (const a of J3_FOR_J2) if (J3.PORTS && J3.PORTS[a]) R.register({ [a]: J3.PORTS[a] });
  if (extra) R.register(extra);
  return R;
}
module.exports = { register };
