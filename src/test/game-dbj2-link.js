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
const KL = opt('./game-dbk-link.js');
const { STAND_INS } = require('./game-db-standins.js');

function register(R, extra) {
  R.register(Folders.PORTS);
  R.register(Load.PORTS);
  Link.register(R, Object.assign({}, J1, Names.PORTS, KL.EXTRA || {}, K.PORTS || {}));
  for (const [a, f] of Object.entries(STAND_INS)) { try { R.port(+a); } catch (e) { R.register({ [a]: f }); } }
  R.register(J2.PORTS);
  if (extra) R.register(extra);
  return R;
}
module.exports = { register };
