// W1-J3: the ports the competition-manager load step needs: everything
// leg J2's tests register (game-dbj2-link.js: GAME:load's own, the
// folders, game-db-link.js, W1-J1's rule ports, the names, leg K's, the
// stand-ins), then leg J2's own ports, then leg J3's (game-rules-comps.js)
// last.
'use strict';
const J2L = require('./game-dbj2-link.js');
const J3 = require('../game/game-rules-comps.js');

function register(R, extra) {
  J2L.register(R);
  R.register(J3.PORTS);
  if (extra) R.register(extra);
  return R;
}
module.exports = { register };
