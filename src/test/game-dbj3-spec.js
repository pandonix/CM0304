// W1-J3: how each traced original of the competition-manager load step is
// called, for src/test/game-trace.js: ecx, then the stack words after the
// return address (as many as game-rules-comps.js SPEC says), and the
// return width (null: not compared). Ports marked pending (they reach
// callees not ported yet) are left out.
'use strict';
const { SPEC } = require('../game/game-rules-comps.js');

const spec = Object.fromEntries(Object.entries(SPEC).filter(([, s]) => !s.pending).map(([a, s]) =>
  [a, { args: e => [e.ecx, ...e.w.slice(1, 1 + s.args)], argBytes: 4 * s.args, ret: s.ret, keepDead: !!s.keepDead }]));
module.exports = { spec };
