// P3-M3: more of the M5 batch (the match's outer layer) -> JS port. Keys
// are 4.1.5 addresses; the 4.1.0 partner follows in the comment.
'use strict';
const St = require('../core/start.js');
const OF = require('../core/outer-flow.js');
const OD = require('../core/outer-duels.js');
const OA = require('../core/outer-actors.js');
const { eventTable } = require('./ports-p2l4.js');

// A MATCH with a random logger (+0x427a8, made by MATCH::start for a human
// manager's match) gets every logged draw appended to it; start.js installs
// the same hook. Fixtures of the logged branches set one up.
function withLog(m, match, f) {
  const log = m.u32(match + 0x427a8);
  if (log === 0) return f();
  const saved = m.hooks.randLog;
  m.hooks.randLog = v => St.stepArrayAppend(m, log, v);
  try { return f(); } finally { m.hooks.randLog = saved; }
}

const PORTS = {
  '0095dc60': (m, ecx) => withLog(m, m.u32(ecx + 0x62c), () => OF.walkOff(m, ecx)),  // 4.1.0 00951930
  '008cec10': (m, ecx) => OD.settleContests(m, ecx),  // 4.1.0 008c46c0
  '008e0f80': (m, ecx, [hold]) => withLog(m, ecx, () => OA.pickActors(m, ecx, hold & 0xff)),  // 4.1.0 008d59c0
  '008da2f0': (m, ecx) => { m.eventTable = eventTable(m); return withLog(m, ecx, () => OF.treatInjured(m, ecx)); },  // 4.1.0 008cfbe0
};

module.exports = { PORTS, withLog };
