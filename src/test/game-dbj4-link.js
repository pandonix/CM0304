// W1-J4: the ports the competition-file steps need: everything leg J3's
// tests register (game-dbj3-link.js: leg J2's link, then leg J3's ports),
// then leg J4's (game-rules-files.js) last.
'use strict';
const J3L = require('./game-dbj3-link.js');
const J4 = require('../game/game-rules-files.js');

// The text read 0097f010 gets its 0x808-byte frame buffer from R.alloca
// (game-db-link.js), which fills it with 0xcd; the original leaves the
// stack bytes it does not write as they were, and a later frame
// (00806a10's uninitialised byte, under 00808d50 in 007aa150) copies one of
// them into the heap. Here the buffer is taken without the fill.
function keepStack(R) {
  const g = R.port(0x0097f010);
  R.register({
    [0x0097f010]: (R2, ...a) => {
      const fill = R2.alloca;
      R2.alloca = function (n) { this.sp = ((this.sp - n) & ~3) >>> 0; return this.sp; };
      try { return g(R2, ...a); } finally { R2.alloca = fill; }
    },
  });
}

// W1-J4b: the stream reads 009741a0 (u8), 009741b0 / 009741e0 (u16) and
// 00974210 (u32) call the stream's vf +0x18 (009746d0), which calls vf
// +0x14; the ports in game-stream.js write none of these frames. The
// original's frames leave their pushes in the dead stack, and a later frame
// can copy one of those bytes into the heap: on save 222 the c31 step's
// 007e5200 passes a 10-byte record whose byte +3 is never written in its
// frame, and in the original it is the high byte of the byte count that
// the last u8 read of 007eda80 pushed for 009746d0. Here the pushes whose
// values are known (counts, pointers, return addresses) are written; the
// saved registers (the caller's esi / edi) and the frames under vf +0x14
// are not.
const RD = {
  0x009741a0: { n: 1, wrap: false, ret: 0x009741ac },
  0x009741b0: { n: 2, wrap: true, ret: 0x009741c0 },
  0x009741e0: { n: 2, wrap: true, ret: 0x009741f0 },
  0x00974210: { n: 4, wrap: true, ret: 0x00974220 },
};
function readFrames(R) {
  for (const [a, d] of Object.entries(RD)) {
    const g = R.port(+a);
    R.register({
      [a]: (R2, s, p) => {
        const m = R2.m, X = R2.sp, w = (q, v) => m.w32((X - q) >>> 0, v >>> 0);
        // the read's own pushes: (esi, edi saved,) n, p, the return address
        const o = d.wrap ? 8 : 0;
        w(o + 4, d.n); w(o + 8, p); w(o + 0xc, d.ret);
        // 009746d0 entered at Y = X - o - 0xc: esi saved (the stream in the
        // wrapped reads), the address of its n slot, n, p, return address
        if (m.u32((m.u32(s >>> 0) + 0x18) >>> 0) === 0x009746d0) {
          const y = o + 0xc;
          if (d.wrap) w(y + 4, s);
          w(y + 8, (X - y + 8) >>> 0); w(y + 0xc, d.n); w(y + 0x10, p); w(y + 0x14, 0x009746e5);
        }
        return g(R2, s, p);
      },
    });
  }
}

function register(R, extra) {
  J3L.register(R);
  keepStack(R);
  readFrames(R);
  R.register(J4.PORTS);
  if (extra) R.register(extra);
  return R;
}
module.exports = { register };
