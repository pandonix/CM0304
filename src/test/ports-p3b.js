// P3-B: the kick code's helpers (batch 4b, most shared with 4a) -> JS port.
// Keys are 4.1.5 addresses; the 4.1.0 partner follows in the comment.
'use strict';
const KH = require('../core/kick-helpers.js');
const KP = require('../core/kick-plan.js');

// Block probes of 00933990: the fixture passes two extra arguments (the
// original ignores them): PROBE and the address of a dump area; the stop
// address is the dump's first dword (see groups_p3b.py).
const PROBE = 0x50334230;

const s = v => v | 0;

const PORTS = {
  '008f4100': (m, ecx) => KH.rollByte818(m, ecx),  // 4.1.0 008e9a40
  '00901b00': (m, ecx) => KH.atCrossingPoint(m, ecx),  // 4.1.0 008f7350
  // 008f4310 / 008f4320 return in edx (eax is 0); their fixtures record edx.
  '008f4310': (m, ecx) => KH.instrHigh80(m, ecx),  // 4.1.0 008e9c50
  '008f4320': (m, ecx) => KH.instrHigh800(m, ecx),  // 4.1.0 008e9c60
  '008f40a0': (m, ecx) => KH.rollC10(m, ecx),  // 4.1.0 008e99e0
  '005ac620': (m, ecx) => KH.holderFlag8ad(m, ecx),  // 4.1.0 005ab230
  '008f9130': (m, ecx) => KH.paceWithBec(m, ecx),  // 4.1.0 008ee980
  '008c99c0': (m, ecx) => KH.paceWithC0(m, ecx),  // 4.1.0 008bfa90
  '008f8ea0': (m, ecx, [x, y]) => KH.matesNear(m, ecx, s(x), s(y)),  // 4.1.0 008ee6f0
  '008f85b0': (m, ecx, [d, draw]) => KH.rating(m, ecx, s(d), draw & 0xff),  // 4.1.0 008ede60
  '00909910': (m, ecx) => KH.driveFigure(m, ecx),  // 4.1.0 008fedb0
  '00904050': (m, ecx, [xOut, leftOut]) => KH.cornerChoice(m, ecx, xOut >>> 0, leftOut >>> 0),  // 4.1.0 008f97c0
  // Whole function (every label ported, P3-B3); with PROBE, a resume at a label.
  '00933990': (m, ecx, args) => (args.length >= 3 && args[1] === PROBE
    ? KP.kickPlan(m, ecx, args[0], { at: m.u32(args[2]), dump: args[2] })
    : KP.kickPlan(m, ecx, args[0])),  // 4.1.0 009234a0
};

module.exports = { PORTS };
