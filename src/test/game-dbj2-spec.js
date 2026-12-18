// W1-J2: how each traced original of the rule-group load steps is called,
// for src/test/game-trace.js: ecx, then the stack words after the return
// address (as many as game-rules-groups.js SPEC says), and the return
// width (null: not compared).
'use strict';
const { SPEC: J2 } = require('../game/game-rules-groups.js');
// the three J2 rows W1-J3 ported (game-dbj2-link.js registers them)
let J3 = {};
try { J3 = require('../game/game-rules-comps.js').SPEC || {}; } catch (e) { /* not there */ }
const SPEC = Object.assign({}, J2);
for (const a of [0x007b24f0, 0x007d7600, 0x007bb800]) if (J3[a]) SPEC[a] = J3[a];

const spec = Object.fromEntries(Object.entries(SPEC).map(([a, s]) =>
  [a, { args: e => [e.ecx, ...e.w.slice(1, 1 + s.args)], argBytes: 4 * s.args, ret: s.ret, keepDead: !!s.keepDead }]));
module.exports = { spec };
