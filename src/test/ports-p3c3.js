// P3-C3: the 4c root 0094a690 -> JS port, label by label. Keys are 4.1.5
// addresses; the 4.1.0 partner follows in the comment.
'use strict';
const C3 = require('../core/fourc-root4c.js');

// A probe case passes (PROBE, dump); see tools/match-oracle/groups_p3c3.py.
const PROBE = 0x50334333;

const PORTS = {
  '0094a690': (m, ecx, a) => C3.root4c(m, ecx, a && a.length >= 2 && a[0] === PROBE ? a[1] >>> 0 : 0),  // 4.1.0 00939d40
};

module.exports = { PORTS };
