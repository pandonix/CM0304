// 00933990 (4.1.0 009234a0) MATCH_PLAYER: the player on the ball decides
// what to do with it and, for a kick, plans it (P3-B, batch 4b root).
// Ported from cm0304.exe 4.1.5 (the target, plan D3) block by block; each
// block is compared with the original on its own (probe hooks,
// tools/match-oracle/groups_p3b.py), the whole function once its callees
// 00912020 and 00920200 are ported.
//
// The function is 42.5 KB with one 0xd4-byte frame. To keep blocks
// comparable with the original, the port keeps the locals in a byte image
// of that frame (`F`), addressed as the original addresses them from esp
// once its four registers are pushed (offset 0 = saved edi, 0x10 the
// lowest local, 0xd8 the argument). Blocks hand over the frame and the
// registers that stay live (named after them).
//
// Block map and status: see the P3-B hand-back; blocks not ported yet
// throw "not ported", which the shadow counts as uncovered.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const R = node ? require('./random.js') : root.CMRandom;
  const P = node ? require('./act-player.js') : root.CMActPlayer;

  const DEBUG = 0x00ea5a8c;   // the original's abs() scratch global (4.1.0 00e907e4)
  const i8 = v => (v << 24) >> 24;
  const roll = (m, p, n) => R.randLogged(m, p, n | 0);

  // The frame image. `seen` marks the bytes a block wrote (the block tests
  // compare exactly those with the original's stack).
  class Frame {
    constructor() { this.b = new DataView(new ArrayBuffer(0xdc)); this.seen = new Uint8Array(0xdc); }
    w32(o, v) { this.b.setInt32(o, v | 0, true); this.seen.fill(1, o, o + 4); }
    w8(o, v) { this.b.setUint8(o, v & 0xff); this.seen[o] = 1; }
    i32(o) { return this.b.getInt32(o, true); }
    u8(o) { return this.b.getUint8(o); }
  }

  class NotPorted extends Error {
    constructor(at) { super(`00933990: block ${at.toString(16)} not ported`); this.at = at; }
  }

  // Block P0 (00933990-00933c3d): initial locals, draws on the player's
  // figures, the opponents' line player's distance from the attacked goal
  // line against a draw, the closing-down test, the "late" flag; the player
  // is marked busy (+0x8de 0xff, +0x944 the tick). A player held by a set
  // piece order (+0x9c4 & 0x780) until a later tick (+0x9c8) only waits
  // (+0x8cc 0xcc): returns true (done).
  function blockP0(m, p, F) {
    const mt = () => m.u32(p + 0x68);
    F.w32(0xb8, -1);
    F.w32(0xbc, -1);
    F.w32(0x18, 0);
    F.w32(0x58, -100);
    F.w32(0x60, -100);
    for (const o of [0x50, 0x4c, 0x24, 0x44, 0x68, 0x80]) F.w32(o, 0);
    F.w32(0xa8, 10000);
    F.w8(0x17, 0);
    F.w32(0x70, 10);
    F.w32(0x78, 0);
    F.w32(0x34, 0);
    F.w8(0x49, 0);
    F.w8(0x8f, 0);
    F.w32(0x10, 0);
    F.w32(0x2c, 0);
    F.w32(0x38, 0);
    F.w8(0x23, 0);
    F.w8(0x7f, 0);
    F.w32(0xb4, roll(m, p, m.i32(p + 0x348)));
    F.w32(0x54, roll(m, p, m.i32(p + 0xb90) + 5));
    F.w32(0x98, roll(m, p, m.i32(p + 0xbd0) + 2));
    roll(m, p, m.i32(p + 0xbe8) + 2);          // drawn and not used
    F.w32(0x40, roll(m, p, m.i32(p + 0xbec) + 2));
    F.w32(0xcc, roll(m, p, m.i32(p + 0xb8c) + 2));
    F.w32(0xd0, roll(m, p, m.i32(p + 0xba8) + 2));
    F.w32(0xc4, m.u16(mt() + 6) >= 0xd3 ? roll(m, p, m.i32(p + 0xbf4) + 2) : 0);
    const keep9bc = m.i32(p + 0x9bc);
    F.w8(0x5e, (m.u32(p + 0x9c4) & 0x2000) ? 1 : 0);
    const q = m.u32((mt() + 4 * (0x108fb - i8(m.u8(p + 0x74)))) >>> 0);
    F.w32(0xc8, keep9bc);
    F.w8(0x4b, 0);
    F.w8(0x22, 0);
    F.w8(0x5f, 0);
    F.w32(0x28, 0);
    if (q !== 0) {
      const gy = m.u8(p + 0x5b) ? m.i32(p + 0x78) : 0;
      const d = (m.i32(q + 0x4c) - gy) | 0;
      m.w32(DEBUG, d);
      const ad = d > 0 ? d : -d | 0;
      const r = R.randRangeLogged(m, p, (0x28 - m.i32(p + 0xba0)) | 0, 0x3c);
      F.w8(0x4a, ad > r ? 1 : 0);
    } else {
      F.w8(0x4a, 0);
    }
    F.w8(0x77, 0);
    F.w8(0x21, P.closesDown(m, p, 0));
    F.w8(0x3f, 0);
    F.w8(0x3e, 0);
    F.w8(0x96, 0);
    F.w8(0x97, 0);
    F.w32(0x84, 0x14);
    if (m.u8(mt() + 0x1f5) !== 0) F.w8(0x95, 1);
    else F.w8(0x95, m.i32(p + 0x948) > ((m.i32(mt() + 0xb0) - 8) | 0) ? 1 : 0);
    const r = roll(m, p, m.i32(p + 0xbd0) + 2);
    m.w8(p + 0x8de, 0xff);
    F.w32(0xc0, Math.imul((r + 12) | 0, 5));
    m.w32(p + 0x944, m.i32(mt() + 0xb0));
    if ((m.u32(p + 0x9c4) & 0x780) && m.i32(p + 0x9c8) > m.i32(mt() + 0xb0)) {
      m.w32(p + 0x8cc, 0xcc);
      m.w32(p + 0x9bc, keep9bc);
      return true;
    }
    return false;
  }

  // Block tests: with `probe` ({at, dump}) the port stops where block `at`
  // starts and writes the frame bytes it has set (0x10..0xd3) to dump +
  // offset and the live ebx to dump + 0xdc, as the generator does with the
  // original's stack (tools/match-oracle/groups_p3b.py).
  function stop(m, F, probe, regs) {
    for (let o = 0x10; o < 0xd4; o++) if (F.seen[o]) m.w8((probe.dump + o) >>> 0, F.u8(o));
    m.w32((probe.dump + 0xdc) >>> 0, regs.ebx | 0);
  }

  // The whole function (thiscall, one argument). Blocks after P0 are not
  // ported yet.
  function kickPlan(m, p, arg, probe) {
    const F = new Frame();
    F.w32(0xd8, arg);
    if (blockP0(m, p, F)) return;
    if (probe && probe.at === 0x933c3d) return stop(m, F, probe, { ebx: 0 });
    throw new NotPorted(0x933c3d);
  }

  const api = { kickPlan, blockP0, Frame, NotPorted };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMKickPlan = api;
})(this);
