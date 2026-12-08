// P3-E4: the AI manager's tactic choice -> JS port. Keys are 4.1.5
// addresses; the 4.1.0 partner follows in the comment. The tactic library
// is a world model (src/core/tactic-library.js): the fixtures' x86
// stand-in in memory, or the replay's map the shadow run sets as
// m.tacticLibrary.
//
// Block probes (tools/match-oracle/groups_p3e4.py): a fixture call may
// pass PROBE and a dump address after the real arguments (the original
// ignores them). For 00968f30 the library call 006a6660 is then answered
// by the probe: its index and version (low 16 bits) go to dump +0 / +4 and
// it returns 1. For 006a6660 the disk branch returns 2 instead of reading.
'use strict';
const LT = require('../core/load-tactics.js');

const PROBE = 0x50334534;   // 'P3E4'

function probed(m, hooks, f) {
  const saved = {};
  for (const k of Object.keys(hooks)) { saved[k] = m.hooks[k]; m.hooks[k] = hooks[k]; }
  try { return f(); } finally { for (const k of Object.keys(hooks)) m.hooks[k] = saved[k]; }
}

const PORTS = {
  '00968f30': (m, ecx, [opt, probe, dump]) => {  // 4.1.0 0095ca60
    if (probe !== PROBE) { LT.load(m, ecx, opt); return; }
    probed(m, { loadTactic: (mm, t, idx, ver) => { mm.w32(dump, idx); mm.w32(dump + 4, ver & 0xffff); return 1; } },
      () => LT.load(m, ecx, opt));
  },
  '006a6660': (m, ecx, [idx, ver, probe]) => (probe !== PROBE ? LT.fromLibrary(m, ecx, idx, ver)  // 4.1.0 006a2210
    : probed(m, { tacticFromDisk: () => 2 }, () => LT.fromLibrary(m, ecx, idx, ver))),
  '008bd120': (m, ecx, [src]) => LT.assign(m, ecx, src),  // 4.1.0 008b35b0
};

module.exports = { PORTS, PROBE };
