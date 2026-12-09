// P3-C2: the 4c cycle and 0091f280 below it -> JS port (src/core/fourc-cycle.js).
// Keys are 4.1.5 addresses; the 4.1.0 partner follows in the comment.
'use strict';
const CY = require('../core/fourc-cycle.js');

// A probe case of 00932250 passes (PROBE, dump): the call of 00921510
// (not ported) then writes 0x00921510 and ecx to the dump and returns at
// once (see groups_p3c2.py install_stop).
const PROBE = 0x50334332;

const PORTS = {
  '0091f280': (m, ecx, [out]) => CY.airChallenge(m, ecx, out >>> 0),  // 4.1.0 00913bb0
  '00932250': (m, ecx, a) => (a.length >= 2 && (a[0] >>> 0) === PROBE
    ? CY.chaseBall(m, ecx, { dump: a[1] >>> 0 })
    : CY.chaseBall(m, ecx)),  // 4.1.0 00914b30
};

module.exports = { PORTS };
