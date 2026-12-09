// P3-M1: the M5 batch (the match's outer layer) -> JS port. Keys are 4.1.5
// addresses; the 4.1.0 partner follows in the comment.
'use strict';
const EV = require('../core/events.js');
const OL = require('../core/outer-leaves.js');
const PU = require('../core/player-upkeep.js');

const s = v => v | 0;
const u = v => v >>> 0;

// The match-event table of the fixture worlds, as ports-p3e.js reads it.
const EVENTS = 0x00eecb9c;
function eventTable(m) {
  return {
    get(i) {
      const arr = m.u32(EVENTS + 4);
      if (!arr) return EV.replayEventTable().get(i);
      const r = m.u32((arr + 4 * i) >>> 0);
      return {
        get variants() { return m.i16(r + 0x10); },
        get total() { return m.i32(r + 0x14); },
        weight: k => m.i16((r + 0x38 + 2 * k) >>> 0),
        get followA() { return m.i16(m.u32(r + 0x1c) + 4); },
        get followB() { return m.i16(m.u32(r + 0x28) + 4); },
      };
    },
  };
}
const withTable = f => (m, ecx, args) => { m.eventTable = eventTable(m); return f(m, ecx, args); };

const PORTS = {
  '0095d850': (m, ecx) => OL.squadChecksum(m, ecx),  // 4.1.0 00951520
  '0095d460': (m, ecx) => OL.updateRunners(m, ecx),  // 4.1.0 00951130
  '0095d420': (m, ecx) => OL.setDirections(m, ecx),  // 4.1.0 009510f0
  '0095dd30': (m, ecx) => OL.applyTacticRoles(m, ecx),  // 4.1.0 00951a00
  '0095e190': (m, ecx, [pct, skip]) => OL.scaleSquadBcc(m, ecx, u(skip), s(pct)),  // 4.1.0 00951e60
  '0095e200': (m, ecx, [v, flag]) => OL.squadMorale(m, ecx, s(v), flag),  // 4.1.0 00951ed0
  '008cd630': (m, ecx) => OL.flagsWideForward(m, ecx),  // 4.1.0 008c33b0
  '008cd4c0': (m, ecx, [x, y, h, a]) => OL.positionNow4(m, ecx, u(x), u(y), u(h), u(a)),  // 4.1.0 008c3230
  '008f90d0': (m, ecx) => OL.managedPace(m, ecx),  // 4.1.0 008ee920
  '008d0c70': (m, ecx) => OL.pointOffPitch(m, ecx),  // 4.1.0 008c6720
  '008d17b0': (m, ecx) => OL.stampList(m, ecx),  // 4.1.0 008c7260
  '008d2210': (m, ecx, [n]) => OL.randPercentScaled(m, ecx, s(n)),  // 4.1.0 008c7cc0
  '008cd980': (m, ecx, [a, b]) => OL.tableByte(m, ecx, a, b),  // 4.1.0 008c36f0
  '008d2630': (m, ecx, [kind, c]) => OL.queueEventC(m, ecx, kind, u(c)),  // 4.1.0 008c8090
  '008d2610': (m, ecx, [kind, a]) => OL.queueEventA(m, ecx, kind, u(a)),  // 4.1.0 008c8070
  '008cda80': (m, ecx) => OL.flag80Only(m, ecx),  // 4.1.0 008c37f0
  '008cd560': (m, ecx) => OL.actionIs1df(m, ecx),  // 4.1.0 008c32e0
  '009663a0': (m, ecx, [x]) => OL.negSquareClamped(s(x)),  // 4.1.0 0095a080
  '008d2080': withTable((m, ecx, [code, a, v]) => OL.eventIfLive(m, ecx, code, a, v)),  // 4.1.0 008c7b30
  '008cdba0': (m, ecx, [vt, n, buf]) => OL.dropString(m, vt, n, buf),  // 4.1.0 008c3910
  '008cd7c0': (m, ecx, [x]) => OL.winsTie(m, ecx, x),  // 4.1.0 008c3540
  '008d17f0': (m, ecx) => OL.nextStepTick(m, ecx),  // 4.1.0 008c72a0
  '008d98b0': (m, ecx) => OL.markList(m, ecx),  // 4.1.0 008cf1a0
  '008fdc00': (m, ecx, [a, flag]) => OL.addStamina(m, ecx, s(a), flag),  // 4.1.0 008f3450
  '0095ddb0': (m, ecx, [a, flag]) => OL.squadStamina(m, ecx, s(a), flag),  // 4.1.0 00951a80
  '008d2560': (m, ecx, [kind]) => OL.queueBare(m, ecx, kind),  // 4.1.0 008c7fc0
  '0095e3e0': (m, ecx) => OL.scoreGoal(m, ecx),  // 4.1.0 009520b0
  '008d0b70': withTable((m, ecx, [flags]) => OL.stopPlay(m, ecx, u(flags))),  // 4.1.0 008c6620
  '0090af70': (m, ecx, [arg]) => PU.playerUpkeep(m, ecx, s(arg)),  // 4.1.0 00900410
  '0095d4a0': (m, ecx) => PU.squadUpkeep(m, ecx),  // 4.1.0 00951170
};

module.exports = { PORTS };
