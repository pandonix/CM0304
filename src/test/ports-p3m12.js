// P3-M12: the match build's kit choice -> JS port. Keys are 4.1.5
// addresses; the 4.1.0 partner follows in the comment.
'use strict';
const OS = require('../core/outer-setup.js');
// The draws of the kit choice go to a random logger when the MATCH has one
// (ports-p3m3.js withLog).
const { withLog } = require('./ports-p3m3.js');

// The fixtures' TEAM_BASE stand-ins (tools/match-oracle/groups_p3m12.py):
// kit k of a club's list at +0x40 is 12 bytes at (list +4) + 12k.
const kitAt = m => (list, k) => (m.u32(list + 4) + 12 * k) >>> 0;
const bool = v => (v ? 1 : 0);

const PORTS = {
  '008d4a40': (m, ecx, [kind, pFg, pBg, pTrim, homeTb, awayTb, flag]) => withLog(m, ecx,  // 4.1.0 008ca380
    () => OS.chooseKit(m, ecx, kind & 0xff, pFg, pBg, pTrim, homeTb, awayTb, flag & 0xff, OS.memoryKits(m, kitAt(m)))),
  '008d15c0': (m, ecx, [c]) => bool(OS.blueFamily(m, c)),  // 4.1.0 008c7070
  '008d16d0': (m, ecx, [c]) => bool(OS.maroonFamily(m, c)),  // 4.1.0 008c7180
  '008d1750': (m, ecx, [c]) => bool(OS.redFamily(m, c)),  // 4.1.0 008c7200
};

module.exports = { PORTS };
