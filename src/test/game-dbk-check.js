// W1-K: replaying the targeted cases of tools/game-oracle/w1k_cases.py
// against the ports (game-dbg-check.js with leg K's fixtures directory and
// spec; used by src/test/game-dbk.test.js and tools/game-oracle/w1k_mutate.js).
'use strict';
const path = require('path');
const { forLeg } = require('./game-dbg-check.js');
const { spec } = require('./game-dbk-spec.js');

const W1K = path.join(__dirname, '..', '..', 'copy', 'game-oracle', 'w1k');
module.exports = { checkCases: forLeg(W1K, spec) };
