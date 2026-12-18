// W1-L: the ports the big manager load steps need: everything leg J3's
// tests register (game-dbj3-link.js: GAME:load's own, the folders,
// game-db-link.js, W1-J1's rule ports, the names, leg K's, the stand-ins,
// leg J2's and leg J3's ports), leg M1's (game-db-small-mgrs.js), then
// leg L's (game-db-managers.js) last.
'use strict';
const J3L = require('./game-dbj3-link.js');
const M1 = require('../game/game-db-small-mgrs.js');
const L = require('../game/game-db-managers.js');

function register(R, extra) {
  J3L.register(R);
  // leg M1's ports (W1-M1): the tactics step reaches 005cf410 and 00722090
  R.register(M1.PORTS);
  R.register(L.PORTS);
  if (extra) R.register(extra);
  return R;
}
module.exports = { register };
