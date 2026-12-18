// W1-E4: the ports the whole DATABASE step 0043c34d needs on a W1-D
// runtime: everything src/test/game-dbi-link.js registers (game-db-link.js
// with every leg's ports, GAME:load's own, the folder ports, three of leg
// K's helpers and leg J1's string assign) and leg J1's 00404230 (a record
// by id, called by TEAM's link method; game-rules-base.js).
'use strict';
const IL = require('./game-dbi-link.js');
const J1 = require('../game/game-rules-base.js');

const EXTRA = { 0x00404230: J1.PORTS[0x00404230] };
function register(R, extra) { return IL.register(R, Object.assign({}, EXTRA, extra || {})); }
module.exports = { register, EXTRA };
