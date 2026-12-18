// W1-M2: how each traced original of the remaining small manager load
// steps is called, for src/test/game-trace.js: ecx, then the stack words
// after the return address (as many as the SPEC of the port's file says),
// and the return width (null: not compared). Leg M2's ports, plus the rows
// of other legs' files this leg's steps run (game-db-small-mgrs.js).
'use strict';
const M2 = require('../game/game-db-mgrs2.js');
const M1 = require('../game/game-db-small-mgrs.js');

const mk = s => ({ args: e => [e.ecx, ...e.w.slice(1, 1 + s.args)], argBytes: 4 * s.args, ret: s.ret, keepDead: !!s.keepDead });
const spec = Object.fromEntries(Object.entries(M2.SPEC).filter(([, s]) => !s.noTrace).map(([a, s]) => [a, mk(s)]));
// ported by leg M1, M2 rows of the ledger: 00722090
for (const a of [0x00722090]) spec[a] = mk(M1.SPEC[a]);
module.exports = { spec };
