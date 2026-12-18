// W1-E: test-side stand-ins for the callees of the leg-E steps that other
// legs own and have not ported yet (W1-D2: streams and dates; leg F: first
// run in the CITY / CLUB steps). Each is checked call by call against the
// original in the same traces as the E ports (src/test/game-db.test.js;
// the trace tool records them: tools/game-oracle/w1e_trace.py STAND_INS),
// so it is a verified replacement until the owning leg's port is swapped in
// (drop its row here when that port exists). W1-E2: 009741b0, 009741e0
// (game-stream.js), 009757f0 and 0079e100 (game-util.js) now run as W1-D2's
// ports, registered by game-db-link.js.
'use strict';
const Load = require('../game/game-load.js');
const u32 = v => v >>> 0;

// DATA_STREAM vf6 (+0x18) reads n bytes; the stream's +4 is its byte order
// (1: as stored)
const readN = (R, s, p, n) => R.vcall(s, 0x18, p, n) & 0xff;

const STAND_INS = {
  // 009740b0 operator delete: a jump to the CRT free (not traced: no ret of
  // its own). W1-N2: the same function object as game-load.js's port, so
  // that the runs registered from here count as our port (w1n_ports.js)
  0x009740b0: Load.PORTS[0x009740b0],
  // 009742a0 read u32 (byte-swapped unless order 1)
  0x009742a0: (R, s, p) => {
    const ok = readN(R, s, p, 4);
    if (R.m.u32(s + 4) !== 1) {
      const v = R.m.u32(p);
      R.m.w32(p, u32(((v & 0xff) << 24) | ((v & 0xff00) << 8) | ((v >>> 8) & 0xff00) | (v >>> 24)));
    }
    return ok;
  },
  // 009be450 pool page init, link word at slot +0 (the 0071d050 shape
  // without the in-use marks): the page's slots in front of the old list
  0x009be450: (R, pool, page) => {
    const m = R.m;
    const old = m.u32(pool + 0x18);
    let link = u32(pool + 0x18);
    for (let i = 0; i < m.i32(pool + 0x10); i++) {
      const s = u32(Math.imul(m.u32(pool + 0x14), i) + page);
      m.w32(link, s);
      link = s;
    }
    m.w32(link, old);
    m.w32(pool + 0x1c, u32(m.u32(pool + 0x1c) + m.u32(pool + 0x10)));
  },
};

module.exports = { STAND_INS };
