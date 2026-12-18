// W1-M2: the ports the remaining small manager load steps need: everything
// leg M1's tests register (game-dbm1-link.js: leg J3's chain, then leg
// M1's ports), then leg M2's (game-db-mgrs2.js) last.
'use strict';
const M1L = require('./game-dbm1-link.js');
const M2 = require('../game/game-db-mgrs2.js');

function register(R, extra) {
  M1L.register(R);
  R.register(M2.PORTS);
  if (extra) R.register(extra);
  return R;
}
module.exports = { register };
