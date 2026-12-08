// 0090c0f0 (4.1.0 00901170): a player leaves the pitch. Ported from cm0304.exe 4.1.5 (phase P3, stream D2) and
// compared with it on fixtures and real samples
// (tools/match-oracle/groups_p3d2.py).
//
// 4.1.0 -> 4.1.5: the same code; 0090c0f0 reads the MATCH's fitness rate at
// +0xa0f40 where 4.1.0 reads +0xa0f34 (layout only).
//
// Fields used here:
//   MATCH_PLAYER +0xc60 the player's match record (+0xd a rating byte,
//     +0x19 cautions, +0x1a sent off, +0x1b / +0x1c the reasons, +0x1d /
//     +0x20 / +0x21 the minutes he went off, was replaced, was sent off),
//     +0xc64 the team's record (+0x18 cautions, +0x19 dismissals), +0x8a6
//     on the pitch (1; 2 sent off, 3 hurt, 5 replaced), +0x831 a slot byte,
//     +0x890 the man he is paired with (whose +0x894 points back; +0x898 /
//     +0x89c the role and target kept for then), +0x8aa / +0x8ab / +0x8ac
//     his place in the MATCH's grid of 0x68-byte cells at +0x6f0 (a count
//     byte per side at +0x58 of a cell, 11 dwords per side), +0x800 a
//     condition figure, +0xb4 energy.
//   MATCH_TEAM +0x568 players on the pitch, +0x59c a player it keeps,
//     +0x5a0 a flag byte, +0x444 the manager (+0x880 a flag byte).
//   MATCH +8 a "result only" flag, +0x6b4 the minute then, +0x42424 the
//     restart taker, +0x423e8 a player per side, +0x5ee0 the latest tick,
//     +0xa0ed4 / +0xa0ed8 morale changes, +0xa0f40 a fitness rate.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const P = node ? require('./act-player.js') : root.CMActPlayer;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const O = node ? require('./positions.js') : root.CMPositions;
  const SH = node ? require('./squad-helpers.js') : root.CMSquadHelpers;
  const PA = node ? require('./pathing.js') : root.CMPathing;
  const EV = node ? require('./events.js') : root.CMEvents;
  const G = node ? require('./fourc-gates.js') : root.CMFourCGates;
  const D = node ? require('./fourd-more.js') : root.CMFourDMore;
  const RT = node ? require('./restart-taker.js') : root.CMRestartTaker;
  const { div } = C;
  const i8 = v => (v << 24) >> 24;
  const i16 = v => (v << 16) >> 16;

  // MATCH::display_minute of the clock now (a byte).
  const minute = (m, p) => {
    const mt = m.u32(p + 0x68);
    return P.periodMinute(m, mt, m.i32(mt + 0xac)) & 0xff;
  };
  // The record's rating byte from +0x800 when only the result is played,
  // a draw near 90 when it comes out above 95 (the minute byte at `at` of
  // the record decides 88 .. 91 or 92 .. 95).
  function resultRating(m, p, at) {
    m.w8(m.u32(p + 0xc60) + 0xd, div(m.i16(p + 0x800), 100));
    const rec = m.u32(p + 0xc60);
    if (m.i8(rec + 0xd) <= 0x5f) return;
    const late = m.i8(rec + at) > 0x41;
    const v = R.randLogged(m, p, 4);
    m.w8(m.u32(p + 0xc60) + 0xd, v + (late ? 0x58 : 0x5c));
  }
  const log = (m, p, kind, b4, d1) => {
    const mt = m.u32(p + 0x68);
    A.appendRecord18(m, m.u32(mt + 0x90), m.u8(p + 0x74), m.u8(p + 0x830), kind, b4, d1, -1, -1);
  };

  // `how` (a byte): 2 sent off, 3 hurt, 5 replaced, 6 hurt and replaced;
  // other values only tidy up. `code` (a short) is the event raised when
  // not negative, `reason` the byte kept in the record of a dismissal.
  function leavePitch(m0, p, how, code, reason) {
    const m = G.sinkView(m0, 8);
    D.dropMark(m, p);
    const pair = m.u32(p + 0x890);
    if (pair !== 0) {
      m.w32(pair + 0x894, 0);
      const role = m.u16(p + 0x898), target = m.u32(p + 0x89c);
      m.w32(p + 0x890, 0);
      m.w16(p + 0x882, role);
      m.w32(p + 0xaa8, target);
    }
    let t = m.u32(p + 0x6c);
    m.w8(p + 0xb20, 0);
    if (m.u32(t + 0x59c) === p) m.w32(t + 0x59c, 0);
    const kind = i8(how);
    switch (kind) {
      case 2: {
        const mt = m.u32(p + 0x68);
        const v = R.randLogged(m, p, 0xa0);
        m.w32(mt + 0xb4, m.i32(mt + 0xb4) + v);
        m.w8(m.u32(p + 0xc60) + 0x1a, 1);
        const tr = m.u32(p + 0xc64);
        m.w8(tr + 0x19, m.u8(tr + 0x19) + 1);
        m.w8(m.u32(p + 0xc60) + 0x21, minute(m, p));
        const mt2 = m.u32(p + 0x68);
        m.w8(p + 0x8a6, 2);
        m.w8(p + 0x831, 0xff);
        if (m.u8(mt2 + 8) === 0) {
          A.moraleChange(m, p, m.i32(mt2 + 0xa0ed4));
          PA.planPath(m, p, -0x64, m.u32(p + 0x84), 0x32, 0x10, -1, 0);
          m.w32(p + 0x8f4, 0x1dc);
          const mn = minute(m, p);
          log(m, p, 5, mn, m.i32(m.u32(p + 0x68) + 0xb0));
        } else {
          const at = m.i32(mt2 + 0x6b4);
          log(m, p, 5, m.u8(mt2 + 0x6b4), Math.imul(at, 0x1e0));
          resultRating(m, p, 0x21);
        }
        t = m.u32(p + 0x6c);
        m.w32(t + 0x568, m.i32(t + 0x568) - 1);
        if ((reason & 0xff) !== 0) {
          const rec = m.u32(p + 0xc60);
          if (m.u8(rec + 0x19) !== 0) m.w8(rec + 0x1c, reason);
          else m.w8(rec + 0x1b, reason);
        }
        m.w8(m.u32(p + 0x6c) + 0x5a0, 1);
        break;
      }
      case 3: {
        m.w8(m.u32(p + 0xc60) + 0x1d, minute(m, p));
        const mt = m.u32(p + 0x68);
        m.w8(p + 0x8a6, 3);
        m.w8(p + 0x831, 0xff);
        if (m.u8(mt + 8) !== 0) {
          resultRating(m, p, 0x1d);
          break;
        }
        let sp;
        if (m.u8(m.u32(m.u32(p + 0x6c) + 0x444) + 0x880) !== 0) sp = 0x32;
        else sp = Mv.paceC(m, p);
        PA.planPath(m, p, -0x64, m.u32(p + 0x84), sp, 0x10, -1, 0);
        m.w32(p + 0x8f4, 0x1dc);
        break;
      }
      case 5: case 6: {
        m.w8(m.u32(p + 0xc60) + 0x20, minute(m, p));
        if (kind === 6) m.w8(m.u32(p + 0xc60) + 0x1d, minute(m, p));
        const mt = m.u32(p + 0x68);
        if (m.u8(mt + 8) !== 0) {
          const mn = minute(m, p);
          log(m, p, 6, mn, Math.imul(m.i32(m.u32(p + 0x68) + 0x6b4), 0x1e0));
        } else {
          const mn = minute(m, p);
          log(m, p, 6, mn, m.i32(m.u32(p + 0x68) + 0xb0));
        }
        m.w8(p + 0x8a6, 5);
        m.w8(p + 0x831, 0xff);
        if (m.u8(m.u32(p + 0x68) + 8) !== 0) {
          resultRating(m, p, 0x20);
          break;
        }
        // the byte output goes to a stack cell, the last one to the
        // argument slot of `how`
        D.positionNow(m, p, p + 0x48, p + 0x4c, p + 0x50, p + 0x54, G.SINK + 4);
        PA.planPath(m, p, -0x64, m.u32(p + 0x84), 0x1e, 0x10, -1, 0);
        m.w32(p + 0x8f4, 0x1dc);
        break;
      }
      default:
        break;
    }
    if (m.u8(m.u32(p + 0x68) + 8) !== 0) return;
    if (i16(code) > -1) EV.playerEvent(m, p, code, 0, 0);
    SH.listRemove(m, p);
    const ga = m.i8(p + 0x8aa);
    if (ga > -1) {
      const gb = m.i8(p + 0x8ab);
      if (gb > -1) {
        const cell = (Math.imul((gb + 18 * ga) | 0, 0x68) + m.u32(p + 0x68) + 0x6f0) >>> 0;
        const slot = m.i8(p + 0x8ac);
        let side = m.i8(p + 0x74);
        const n = m.i8((side + cell + 0x58) >>> 0);
        const row = Math.imul(side, 0xb);
        m.w32((cell + 4 * (slot + row)) >>> 0, m.u32((cell + 4 * (n + row) - 4) >>> 0));
        side = m.i8(p + 0x74);
        const cnt = (side + cell + 0x58) >>> 0;
        m.w8(cnt, m.u8(cnt) - 1);
        side = m.i8(p + 0x74);
        const s2 = m.u8(p + 0x8ac);
        const q = m.u32((cell + 4 * (Math.imul(side, 0xb) + i8(s2))) >>> 0);
        if (q !== 0) m.w8(q + 0x8ac, s2);
        m.w8(p + 0x8ab, 0xff);
        m.w8(p + 0x8aa, 0xff);
      }
    }
    if (m.u32(m.u32(p + 0x68) + 0x42424) === p) {
      const taker = RT.pickRestartTaker(m, m.u32(p + 0x6c), 0);
      m.w32(m.u32(p + 0x68) + 0x42424, taker);
      const q = m.u32(m.u32(p + 0x68) + 0x42424);
      const sp = Mv.paceC(m, q);
      const mt = m.u32(p + 0x68);
      const y = m.i32(mt + 0x6e4);
      PA.planPath(m, q, m.i32(mt + 0x6e0), y, sp, 0x10, -1, 0);
    }
    {
      const side = m.i8(p + 0x74);
      const at = (m.u32(p + 0x68) + 0x423e8 + 4 * side) >>> 0;
      if (m.u32(at) === p) m.w32(at, 0);
    }
    {
      const mt = m.u32(p + 0x68);
      const tick = m.i32(p + 0x34), last = m.i32(mt + 0x5ee0);
      m.w32(mt + 0x5ee0, tick > last ? tick : last);
    }
    m.w8(m.u32(p + 0xc60) + 0xd, div(m.i32(p + 0xb4), 10000));
    O.updatePositionPenalty(m, p);
    const rate = m.i32(m.u32(p + 0x68) + 0xa0f40);
    const sum = (m.i32(p + 0xb4) + Math.imul(rate, 20)) | 0;
    const cap = Math.imul(m.i16(p + 0x800), 100);
    m.w32(p + 0xb4, cap < sum ? cap : sum);
  }

  const api = { leavePitch };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMDismiss = api;
})(this);
