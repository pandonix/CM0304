// W1-K: the ports the match-event config step needs on a W1-D runtime:
// everything game-db-link.js registers, the folder ports (game-folders.js),
// three of W1-J1's text ports (game-rules-base.js: 0097cef0, 0097a3d0,
// 0097bb70) and leg K's (game-events-cfg.js).
'use strict';
const Link = require('../game/game-db-link.js');
const Folders = require('../game/game-folders.js');
const J1 = require('../game/game-rules-base.js');
const K = require('../game/game-events-cfg.js');

const J1_USED = [0x0097cef0, 0x0097a3d0, 0x0097bb70];
// 009740b0: operator delete (a jump to the CRT free), W1-E's test-side
// stand-in (game-db-standins.js); game-db-link.js does not register it
const { STAND_INS } = require('./game-db-standins.js');
const EXTRA = Object.assign({}, Folders.PORTS, Object.fromEntries(J1_USED.map(a => [a, J1.PORTS[a]])),
  { 0x009740b0: STAND_INS[0x009740b0] });
// 0097a3d0 (J1) compares the texts with crt.js's wcscoll through R.m.u16;
// in the oracle wcscoll is a Python stand-in (machine._wcscoll), whose
// reads are not the original's code and are not in a read record. Here the
// two texts are read past the read log of src/test/game-trace.js (the
// class's own u16, as the stand-ins of game-events-cfg.js do); the node
// pointers (u32, the original's own code) are still logged.
EXTRA[0x0097a3d0] = (R, ecx, o) => {
  const m = R.m, own = Object.prototype.hasOwnProperty.call(m, 'u16') ? m.u16 : null;
  if (own) m.u16 = Object.getPrototypeOf(m).u16.bind(m);
  try { return J1.PORTS[0x0097a3d0](R, ecx, o); } finally { if (own) m.u16 = own; }
};
function register(R, ports) { return Link.register(R, Object.assign({}, EXTRA, ports || K.PORTS)); }
module.exports = { register, EXTRA, J1_USED };
