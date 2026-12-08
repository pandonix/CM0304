// P3-D: the 4d leaves (D-1 of tools/match-oracle/batch-p3.tsv) and the 4d
// root 0091cd80 -> JS port. Keys are 4.1.5 addresses; the 4.1.0 partner
// follows in the comment.
'use strict';
const L = require('../core/fourd-leaves.js');
const RT = require('../core/fourd-root.js');

// A probe case of 0091cd80 passes (out, PROBE, dump); the stop label is the
// dump's first dword (see groups_p3d.py).
const PROBE = 0x50334432;

const PORTS = {
  '008f3fa0': (m, ecx) => L.rollBb4(m, ecx),  // 4.1.0 008e98e0
  '008f4250': (m, ecx) => L.instruction64(m, ecx, 0x1000, 0x400),  // 4.1.0 008e9b90
  '008f42a0': (m, ecx) => L.instruction64(m, ecx, 0x4000, 0x800),  // 4.1.0 008e9be0
  '009015d0': (m, ecx) => L.rollC38(m, ecx),  // 4.1.0 008f6e20
  '0090efb0': (m, ecx, [q]) => L.chooseFoulType(m, ecx, q >>> 0),  // 4.1.0 00904030
  '0091cd80': (m, ecx, a) => (a.length >= 3 && a[1] === PROBE
    ? RT.chooseChallenge(m, ecx, a[0] >>> 0, { at: m.u32(a[2]), dump: a[2] >>> 0 })
    : RT.chooseChallenge(m, ecx, a[0] >>> 0)),  // 4.1.0 00911840
};

module.exports = { PORTS };
