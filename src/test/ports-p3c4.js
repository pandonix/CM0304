// P3-C4: the 4c giant 00921510 -> JS port (src/core/fourc-giant.js), label
// by label. Keys are 4.1.5 addresses; the 4.1.0 partner follows in the
// comment.
'use strict';
const GI = require('../core/fourc-giant.js');
const KP = require('../core/kick-plan.js');

// A probe case passes (PROBE_FRONT or PROBE_WHOLE, dump); see
// tools/match-oracle/groups_p3c4.py. The dump itself is never read.
const PROBE_FRONT = 0x50334334;
const PROBE_WHOLE = 0x50334335;
// (PROBE_NUDGE, dump, x0, y0, x1, y1, out): the original runs 008d0750
// with those arguments and its full eax goes to dump + 0. KP.nudgedFull
// stands STACK_HI for the out pointer's high word on the nudged path.
const PROBE_NUDGE = 0x50334336;
const STACK_HI = 0x300f;

const PORTS = {
  '00921510': (m, ecx, a) => {
    const k = a && a.length >= 2 ? a[0] >>> 0 : 0;
    if (k === PROBE_NUDGE) {
      const [, dump, x0, y0, x1, y1, out] = a;
      let r = KP.nudgedFull(m, x0 | 0, y0 | 0, x1 | 0, y1 | 0, out >>> 0) >>> 0;
      if (r >>> 16 === STACK_HI) r = ((out & 0xffff0000) | (r & 0xffff)) >>> 0;
      m.w32(dump >>> 0, r | 0);
      return undefined;
    }
    if (k === PROBE_FRONT || k === PROBE_WHOLE) return GI.giant(m, ecx, { dump: a[1] >>> 0, front: k === PROBE_FRONT });
    return GI.giant(m, ecx);
  },  // 4.1.0 009468f0
};

module.exports = { PORTS };
