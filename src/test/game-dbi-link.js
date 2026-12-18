// W1-I1: the ports the lang_db steps need on a W1-D runtime: GAME:load's
// own (game-load.js), everything game-db-link.js registers (leg I's
// included), three of leg K's helpers the language step calls
// (game-events-cfg.js: 00401230, 009797b0, 0097a7e0) and leg J1's string
// assign 0097cef0 (game-rules-base.js; on the NATION and CLUB name paths
// that save 222 does not take).
'use strict';
const Link = require('../game/game-db-link.js');
const Load = require('../game/game-load.js');
const K = require('../game/game-events-cfg.js');
const J1 = require('../game/game-rules-base.js');
const Folders = require('../game/game-folders.js');

const K_USED = [0x00401230, 0x009797b0, 0x0097a7e0];
const EXTRA = Object.assign({}, Folders.PORTS, Object.fromEntries(K_USED.map(a => [a, K.PORTS[a]])),
  { 0x0097cef0: J1.PORTS[0x0097cef0] });
function register(R, extra) { R.register(Load.PORTS); return Link.register(R, Object.assign({}, EXTRA, extra || {})); }
module.exports = { register, EXTRA, K_USED };
