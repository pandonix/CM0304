// P3-PM1: the post-match step (src/core/post-match.js). Keys are 4.1.5
// addresses; the 4.1.0 partner follows in the comment. Draws reach the
// MATCH's random logger through the harness (ports.js: this, +0x68, +0x62c).
'use strict';
const PM = require('../core/post-match.js');

// The fixture worlds (tools/match-oracle/groups_pm1.py) give the
// competition's nation record a vtable whose slot 2 is
// `mov eax, [ecx + 4]; ret`: the uid at +4, as the replay's stand-in
// answers it. Served only for that code.
const UID_STUB = 0xc304418b;
function serveUid(m) {
  m.recordUid = rec => {
    const f = m.u32(m.u32(rec) + 8);
    if (m.u32(f) !== UID_STUB) throw new Error(`record ${(rec >>> 0).toString(16)}: vtable slot 2 is not the fixture's uid stub`);
    return m.i32(rec + 4);
  };
}

const PORTS = {
  '008ddb30': (m, ecx) => { serveUid(m); PM.afterMatch(m, ecx >>> 0); },  // 4.1.0 008d3360
  '008fc320': (m, ecx) => { PM.playerAfterMatch(m, ecx >>> 0); },  // 4.1.0 008f1b70
  '009675a0': (m, ecx, [rating]) => { serveUid(m); PM.managerAfterMatch(m, ecx >>> 0, rating | 0); },  // 4.1.0 0095b160
  '009639e0': (m, ecx, [rating]) => { PM.teamAfterMatch(m, ecx >>> 0, rating | 0); },  // 4.1.0 00957680
  '00963fa0': (m, ecx, [a, c, n, d, e]) => { PM.teamRelate(m, ecx >>> 0, a, c, n, d, e); },  // 4.1.0 00957c40
  '007761c0': (m, ecx, [k]) => PM.cupKind(k | 0),  // 4.1.0 0076f7d0
};

module.exports = { PORTS };
