// P3-M3: more of the M5 batch (the match's outer layer) -> JS port. Keys
// are 4.1.5 addresses; the 4.1.0 partner follows in the comment.
'use strict';
const St = require('../core/start.js');
const OF = require('../core/outer-flow.js');
const OD = require('../core/outer-duels.js');
const OA = require('../core/outer-actors.js');
const OS = require('../core/outer-strings.js');
const { eventTable } = require('./ports-p2l4.js');

// A MATCH with a random logger (+0x427a8, made by MATCH::start for a human
// manager's match) gets every logged draw appended to it; start.js installs
// the same hook. Fixtures of the logged branches set one up. The hook is
// lazy: the logger is read on the first logged draw only (the port's own
// check of +0x427a8 decides whether there is one), so a call that logs
// nothing reads nothing more than the original. `match` may be a function
// giving the MATCH (read then too). When a hook is already installed
// (src/test/ports.js wraps every entry the same way) it is kept.
function withLog(m, match, f) {
  if (m.hooks.randLog) return f();
  let log = null;
  const hook = v => {
    if (log === null) log = m.u32((typeof match === 'function' ? match() : match) + 0x427a8);
    St.stepArrayAppend(m, log, v);
  };
  m.hooks.randLog = hook;
  try { return f(); } finally { if (m.hooks.randLog === hook) delete m.hooks.randLog; }
}

const PORTS = {
  '0095dc60': (m, ecx) => withLog(m, () => m.u32(ecx + 0x62c), () => OF.walkOff(m, ecx)),  // 4.1.0 00951930
  '008cec10': (m, ecx) => OD.settleContests(m, ecx),  // 4.1.0 008c46c0
  '008e0f80': (m, ecx, [hold]) => withLog(m, ecx, () => OA.pickActors(m, ecx, hold & 0xff)),  // 4.1.0 008d59c0
  '008da2f0': (m, ecx) => { m.eventTable = eventTable(m); return withLog(m, ecx, () => OF.treatInjured(m, ecx)); },  // 4.1.0 008cfbe0
  // P3-M8: 008d3900 and the STRINGs of ints it makes (no draws in either;
  // withLog as for every entry of this file).
  '008d3900': (m, ecx) => { m.eventTable = eventTable(m); return withLog(m, ecx, () => OS.managerEvents(m, ecx)); },  // 4.1.0 008c9240
  '0097ef40': (m, ecx, [v]) => OS.fromInt(m, ecx, v | 0),  // 4.1.0 00971370
  '0097d840': (m, ecx, [v]) => { OS.setInt(m, ecx, v | 0); },  // 4.1.0 0096fd50
  '0097cf80': (m, ecx, [s, fmt, v]) => {  // 4.1.0 0096f4a0; the format is always "%ld" (00aced94)
    if (fmt !== 0x00aced94) throw new Error('0097cf80: only the "%ld" format is ported');
    OS.setLong(m, s, v | 0);
  },
  '0097d810': (m, ecx, [out, n]) => OS.left(m, ecx, out, n | 0),  // 4.1.0 0096fd20
  '0097cb50': (m, ecx, [out, a, b]) => OS.substring(m, ecx, out, a | 0, b | 0),  // 4.1.0 0096f170
  '0097ac50': (m, ecx, [src]) => OS.copy(m, ecx, src),  // 4.1.0 0096d930
  '0097c910': (m, ecx, [src, n]) => OS.fromUnits(m, ecx, src, n | 0),  // 4.1.0 0096f0d0 (8-bit)
  '0097b580': (m, ecx, [src, n]) => OS.setUnits(m, ecx, src, n | 0),  // 4.1.0 0096df40 (8-bit, shared with 0097b4b0)
  '00401290': (m, ecx) => { OS.destroyCopy(m, ecx); },  // 4.1.0 00401280
};

module.exports = { PORTS, withLog };
