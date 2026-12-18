// W1-J4: the ports the competition-file steps need: everything leg J3's
// tests register (game-dbj3-link.js: leg J2's link, then leg J3's ports),
// then leg J4's (game-rules-files.js) last.
'use strict';
const J3L = require('./game-dbj3-link.js');
const J4 = require('../game/game-rules-files.js');

// The text read 0097f010 gets its 0x808-byte frame buffer from R.alloca
// (game-db-link.js), which fills it with 0xcd; the original leaves the
// stack bytes it does not write as they were, and a later frame
// (00806a10's uninitialised byte, under 00808d50 in 007aa150) copies one of
// them into the heap. Here the buffer is taken without the fill.
function keepStack(R) {
  const g = R.port(0x0097f010);
  R.register({
    [0x0097f010]: (R2, ...a) => {
      const fill = R2.alloca;
      R2.alloca = function (n) { this.sp = ((this.sp - n) & ~3) >>> 0; return this.sp; };
      try { return g(R2, ...a); } finally { R2.alloca = fill; }
    },
  });
}

function register(R, extra) {
  J3L.register(R);
  keepStack(R);
  R.register(J4.PORTS);
  if (extra) R.register(extra);
  return R;
}
module.exports = { register };
