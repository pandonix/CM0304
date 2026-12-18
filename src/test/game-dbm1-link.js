// W1-M1: the ports the small manager load steps need: everything leg J3's
// tests register (game-dbj3-link.js: GAME:load's own, the folders,
// game-db-link.js, W1-J1's rule ports, the names, leg K's, the stand-ins,
// leg J2's and leg J3's ports), then leg M1's (game-db-small-mgrs.js)
// last.
'use strict';
const J3L = require('./game-dbj3-link.js');
const M1 = require('../game/game-db-small-mgrs.js');

function register(R, extra) {
  J3L.register(R);
  R.register(M1.PORTS);
  if (extra) R.register(extra);
  return R;
}
module.exports = { register };
