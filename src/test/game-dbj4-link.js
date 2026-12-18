// W1-J4: the ports the competition-file steps need: everything leg J3's
// tests register (game-dbj3-link.js: leg J2's link, then leg J3's ports),
// then leg J4's (game-rules-files.js) last.
//
// (Until W1-DS this file also wrapped the text read 0097f010 to take its
// frame without the 0xcd fill, and the four stream reads to write their
// pushes in the dead stack; both are now done by the shared ports,
// game-db-link.js and game-stream.js: docs/game-heap.md 37.)
'use strict';
const J3L = require('./game-dbj3-link.js');
const J4 = require('../game/game-rules-files.js');

function register(R, extra) {
  J3L.register(R);
  R.register(J4.PORTS);
  if (extra) R.register(extra);
  return R;
}
module.exports = { register };
