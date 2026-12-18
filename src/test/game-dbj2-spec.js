// W1-J2: how each traced original of the rule-group load steps is called,
// for src/test/game-trace.js: ecx, then the stack words after the return
// address (as many as game-rules-groups.js SPEC says), and the return
// width (null: not compared).
'use strict';
const { SPEC } = require('../game/game-rules-groups.js');

const spec = Object.fromEntries(Object.entries(SPEC).map(([a, s]) =>
  [a, { args: e => [e.ecx, ...e.w.slice(1, 1 + s.args)], argBytes: 4 * s.args, ret: s.ret, keepDead: !!s.keepDead }]));
module.exports = { spec };
