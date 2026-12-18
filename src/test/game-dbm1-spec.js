// W1-M1: how each traced original of the small manager load steps is
// called, for src/test/game-trace.js: ecx, then the stack words after the
// return address (as many as game-db-small-mgrs.js SPEC says), and the
// return width (null: not compared).
'use strict';
const { SPEC } = require('../game/game-db-small-mgrs.js');

const spec = Object.fromEntries(Object.entries(SPEC).map(([a, s]) =>
  [a, { args: e => [e.ecx, ...e.w.slice(1, 1 + s.args)], argBytes: 4 * s.args, ret: s.ret, keepDead: !!s.keepDead }]));
module.exports = { spec };
