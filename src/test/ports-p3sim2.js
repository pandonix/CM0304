// P3-T1: the match loop MATCH::simulate (008e3100, 4.1.0 008d88f0) as a
// port of the oracle tables, for the tick-level checks.
//
// The game's driver calls simulate once for the whole match (mode 5), so a
// per-call shadow (tools/match-oracle/shadow.py) would treat the whole
// match as one check. The entry is therefore registered in PORTS only when
// CM_SIM_TICK=1; the tick tools (src/test/sim-tick.test.js,
// tools/match-oracle/tick_shadow.py, tick-run.js, readcheck through
// tools/match-oracle/tick_readcheck.py) use `tick` directly or set the
// variable.
'use strict';
const { eventTable } = require('./ports-p2l4.js');
const { withLog } = require('./ports-p3m3.js');

let S = null;
function sim() {
  if (!S) S = require('../core/simulate.js');
  return S;
}

// The call as the original takes it: thiscall on the MATCH, five stack
// words (mode, then three chars and the stop tick).
function tick(m, ecx, [mode, a3, a4, a5, a6]) {
  m.eventTable = eventTable(m);
  return withLog(m, ecx, () => sim().simulate(m, ecx >>> 0, mode | 0, a3 | 0, a4 | 0, a5 | 0, a6 | 0));
}

// Whether an error thrown by the port is the port's own "not ported yet".
function notPorted(e) {
  const S2 = sim();
  return (S2.NotPorted && e instanceof S2.NotPorted) || /not ported|unported|out of scope/i.test(String(e && e.message));
}

const PORTS = {};
if (process.env.CM_SIM_TICK === '1') PORTS['008e3100'] = tick;  // 4.1.0 008d88f0 (changed)

module.exports = { PORTS, tick, notPorted };
