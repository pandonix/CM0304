// W1-L: the ports the big manager load steps need: everything leg J3's
// tests register (game-dbj3-link.js: GAME:load's own, the folders,
// game-db-link.js, W1-J1's rule ports, the names, leg K's, the stand-ins,
// leg J2's and leg J3's ports), leg M1's (game-db-small-mgrs.js), four of
// leg J4's (game-rules-files.js), then leg L's (game-db-managers.js) last.
'use strict';
const J3L = require('./game-dbj3-link.js');
const M1 = require('../game/game-db-small-mgrs.js');
const J4 = require('../game/game-rules-files.js');
const L = require('../game/game-db-managers.js');

// leg J4's ports the tcr step reaches (W1-L4): the id-and-dates part
// (0054db60), the person reference by id (007bd0a0), the history block
// (00783550) and its record (007757f0)
const J4_FOR_L = [0x0054db60, 0x007bd0a0, 0x00783550, 0x007757f0];

function register(R, extra) {
  J3L.register(R);
  // leg M1's ports (W1-M1): the tactics step reaches 005cf410 and 00722090
  R.register(M1.PORTS);
  for (const a of J4_FOR_L) R.register({ [a]: J4.PORTS[a] });
  R.register(L.PORTS);
  if (extra) R.register(extra);
  return R;
}
module.exports = { register };
