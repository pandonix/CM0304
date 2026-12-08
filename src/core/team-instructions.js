// A manager's instructions for its players (P3-E3): 0096cb00, called on a
// MATCH_MANAGER when the match is set up and again when the side changes
// (tactics, substitutions). It picks the captain, sets the TACTICS flags
// the situation asks for, gives each player on the pitch his marking,
// closing-down, tackling and passing instructions (+0xc68 / +0xc6c, a
// 64-bit set of bits), a man to mark, the throw-in, corner, free-kick and
// wall duties (+0xc70 / +0xc74 and the ranks at +0xafc .. +0xb14), and sums
// the side's attacking and defending weights (+0xd50 .. +0xd68). Ported
// from cm0304.exe 4.1.5 (the target, plan D3) and compared with it
// (tools/match-oracle/groups_p3e3.py).
//
// The original sorts arrays on its stack with qsort and builds ten debug
// STRINGs it destroys at once (their only lasting effect is on the STRING
// pools). Those locals live here in a small frame window (`frame`) at an
// address no real memory uses, so qsort and the STRING code get pointers
// as they do in the original.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const AT = node ? require('./attributes.js') : root.CMAttributes;
  const AC = node ? require('./act-common.js') : root.CMActCommon;
  const Q = node ? require('./cached.js') : root.CMCached;
  const PO = node ? require('./positions.js') : root.CMPositions;
  const SH = node ? require('./squad-helpers.js') : root.CMSquadHelpers;
  const TS = node ? require('./tactic-slots.js') : root.CMTacticSlots;
  const QS = node ? require('./qsort.js') : root.CMQsort;
  const SA = node ? require('./string-alloc.js') : root.CMStringAlloc;
  const SP = node ? require('./string-pool.js') : root.CMStringPool;
  const ST = node ? require('./start.js') : root.CMStart;

  const { div } = C;
  const TACTICS = 0x8f0;
  const SWAP = 0x00dbf11c;                     // a global the original swaps ranks through

  // -- the frame window ---------------------------------------------------
  const FRAME = 0xfffff000, FSIZE = 0x100;
  const STR = FRAME, LIST = FRAME + 0x10, OPP = FRAME + 0x80;   // 25 and 24 slots
  function frame(m) {
    const b = new DataView(new ArrayBuffer(FSIZE));
    const at = a => { const o = ((a >>> 0) - FRAME) >>> 0; return o < FSIZE ? o : -1; };
    const mm = Object.create(m);
    mm.u8 = a => { const o = at(a); return o < 0 ? m.u8(a) : b.getUint8(o); };
    mm.i8 = a => { const o = at(a); return o < 0 ? m.i8(a) : b.getInt8(o); };
    mm.u16 = a => { const o = at(a); return o < 0 ? m.u16(a) : b.getUint16(o, true); };
    mm.i16 = a => { const o = at(a); return o < 0 ? m.i16(a) : b.getInt16(o, true); };
    mm.u32 = a => { const o = at(a); return o < 0 ? m.u32(a) : b.getUint32(o, true); };
    mm.i32 = a => { const o = at(a); return o < 0 ? m.i32(a) : b.getInt32(o, true); };
    mm.w8 = (a, v) => { const o = at(a); if (o < 0) m.w8(a, v); else b.setUint8(o, v & 0xff); };
    mm.w16 = (a, v) => { const o = at(a); if (o < 0) m.w16(a, v); else b.setUint16(o, v & 0xffff, true); };
    mm.w32 = (a, v) => { const o = at(a); if (o < 0) m.w32(a, v); else b.setUint32(o, v >>> 0, true); };
    return mm;
  }

  // A debug STRING built and destroyed at once.
  const note = (f, text) => { SA.construct(f, STR, text); SP.destroy(f, STR); };
  const NOTES = {
    markers: 0xc45208, covering: 0xc451f0, adjusted: 0xc451d0, left: 0xc451b8, right: 0xc451a0,
    corners: 0xc45188, setPieces: 0xc45170, wall: 0xc45164, remaining: 0xc4514c, other: 0xc45138,
  };

  const attr = (m, p, i) => AT.attributeWithModifiers(m, p, i, 0);
  const or = (m, a, v) => m.w32(a, m.u32(a) | v);
  const andOr = (m, a, keep, v) => m.w32(a, (m.u32(a) & keep) | v);
  const b8 = (m, a) => m.u8(a);
  // goal difference seen from team t against o (+0x4ac goals, +4 the
  // first leg's)
  const lead = (m, t, o) => ((m.i8(t + 0x4ac) - m.i8(o + 0x4ac) - m.i8(o + 4) + m.i8(t + 4)) | 0);
  // the d2c tactic codes that weigh a player's pressing
  function byCode(code, v) {
    switch (code) {
      case 0x1c3: case 0x21d: return ((v * 2) | 0);
      case 0xeb: case 0xf4: case 0xfd: case 0x145: case 0x14e: return div(v, 2);
      case 0xd5d: case 0x1087: case 0x10e1: case 0xa15f: return div(((v * 3) | 0), 2);
      default: return v;
    }
  }
  const atLeast5 = v => ((v * 2) | 0) <= ((v + 5) | 0) ? ((v + 5) | 0) : ((v * 2) | 0);

  class Unported extends Error {}

  // 0096cb00 (009603a0)
  function instruct(m0, g) {
    const m = frame(m0);
    const match = m.u32(g + 0x68);
    if (m.i8(match + 8) !== 0) return;
    ST.chooseCaptain(m, g);
    m.w8(m.u32(g + 0xd6c) + 0x88, m.u8(g + 0x8e4));
    const team = m.u32(g + 0x6c), oppTeam = m.u32(g + 0x70);
    const T = g + TACTICS;
    for (const o of [0x8c4, 0x8c8, 0x8b8, 0x8b0, 0x8e0, 0x8dc]) m.w32(g + o, 0);

    // -- the squads: own outfield players on the pitch into LIST, the
    // opponents' into OPP; keeper-side counts and the best two of each kind
    let n = 0, bestA = 0, bestB = 0, wideBack = false;
    const squad = t => { const out = []; const base = t + 0x4cc; for (let i = 0; i < m.u8(t + 0x528); i++) out.push(base + 4 * i); return out; };
    for (const at of squad(team)) {
      const p = m.u32(at);
      if (m.i8(p + 0x8a6) !== 1) continue;
      let f = m.u16(p + 0x882);
      if ((f & 6) !== 0 && (f & 0x700) !== 0) {
        m.w32(g + 0x8c8, m.i32(g + 0x8c8) + 1);
        f = m.u16(p + 0x882);
        if ((f & 2) !== 0) wideBack = true;
      }
      if ((f & 1) === 0) { m.w32(LIST + 4 * n, p); n++; }
      const s = m.i16(p + 0x882);
      m.w32(p + 0xaf8, 0);
      let a, b;                                  // weights for +0x8e0 and +0x8dc
      if (s === 0x210 || s === 0x208 || s === 0x220) { a = 5; b = 5; }
      else if (s === 0x88 || s === 0x90 || s === 0xa0) { a = 0; b = 0xf; }
      else if (s === 0x108 || s === 0x110 || s === 0x120) { a = 1; b = 10; }
      else if (s === 0x408 || s === 0x410 || s === 0x420) { a = 10; b = 1; }
      else if (s === 0x808 || s === 0x810 || s === 0x820) { a = 0xf; b = 0; }
      else { a = 0; b = 0; }
      if (bestB < b) { m.w32(g + 0x8dc, p); bestB = b; }
      if (bestA < a) { m.w32(g + 0x8e0, p); bestA = a; }
    }
    let mark1 = 0, mark2 = 0, k = 0;
    for (const at of squad(oppTeam)) {
      const p = m.u32(at);
      if (m.i8(p + 0x8a6) !== 1) continue;
      const f = m.u16(p + 0x882);
      if ((f & 0x40) === 0) {
        if ((f & 0x20) === 0 || (m.u8(p + 0x884) & 0x60) === 0) {
          if ((m.u16(p + 0x884) & 0x20) !== 0 && (m.u16(p + 0x884) & 0x700) !== 0) {
            if (mark1 === 0) mark1 = p;
            else if (mark2 === 0) mark2 = p;
          }
        } else if ((f & 0x700) !== 0) {
          if (mark1 === 0) mark1 = p;
          else if (mark2 === 0) mark2 = p;
          m.w32(g + 0x8c4, m.i32(g + 0x8c4) + 1);
        }
      } else if ((f & 0x700) !== 0) {
        m.w32(g + 0x8c4, m.i32(g + 0x8c4) + 1);
      }
      if ((m.u8(m.u32(at) + 0x882) & 1) === 0) { m.w32(OPP + 4 * k, m.u32(at)); k++; }
    }
    const byForm = QS.COMPARATORS[0x0096a390];
    QS.qsort(m, LIST, n, 4, byForm);
    QS.qsort(m, OPP, k, 4, byForm);
    for (let i = 0, j = 0; i < n; i++) {
      if (j < k) {
        const p = m.u32(LIST + 4 * i), q = m.u32(OPP + 4 * j);
        m.w32(q + 0xaf4, p);
        m.w32(p + 0xaf8, q);
        j++;
      }
    }

    const human = m.u32(g + 0x878) & 3;
    if (human === 0) {
      const mine = m.i32(g + 0x8c8), theirs = m.i32(g + 0x8c4), c3 = m.i8(g + 0x7c3);
      let v;
      if (theirs < mine) {
        if (c3 < 0x12) v = ((theirs + 1) | 0) < mine ? 3 : mine === 2 && theirs === 1 ? 4 : 1;
        else v = 2;
      } else if (mine === theirs) v = c3 > 10 ? 2 : 1;
      else v = c3 > 0x13 ? 2 : 1;
      m.w32(g + 0x87c, v);

      const home = m.i32(match + 0x44) === 3 && m.u8(team + 0x630) === 0;
      const x94 = m.u8(match + 0x94) !== 0;
      TS.setRoleFlag(m, T, home ? (x94 ? 0x200 : 0x400) : (x94 ? 0x800 : 0x200));
      const oppMg = () => m.u32(oppTeam + 0x444);
      let d = div(((m.i32(g + 0x884) - m.i32(oppMg() + 0x884)) | 0), 2);
      const c6 = m.i8(g + 0x7c6);
      TS.setRoleFlag(m, T, ((d + 0xe) | 0) < c6 ? 0x4000 : ((d + 7) | 0) < c6 ? 0x2000 : 0x1000);
      TS.setRoleFlag(m, T, m.i8(g + 0x7c3) < 0xb ? 0x4000000 : 0x8000000);
      const om = oppMg();
      let e = div(((m.i32(om + 0xd60) - m.i32(g + 0xd5c)) | 0), 5);
      if (m.i32(g + 0x8c8) < m.i32(g + 0x8c4)) e = ((e + m.i32(g + 0x884) - m.i32(om + 0x884)) | 0);
      else if (m.i32(g + 0x8c4) === m.i32(g + 0x8c8)) e = ((e + div(((m.i32(g + 0x884) - m.i32(om + 0x884)) | 0), 2)) | 0);
      if (e < -9) e = -9;
      else if (e > 9) e = 9;
      TS.setRoleFlag(m, T, wideBack || m.i8(g + 0x7c4) <= ((e + 10) | 0) ? 0x8000 : 0x10000);
      const c4 = m.i32(g + 0x8c4);
      const w = (((m.u8(g + 0x880) !== 0 ? 5 : 0) - Math.imul(c4, c4) + div(m.i32(g + 0x884), 2)) | 0);
      TS.setRoleFlag(m, T, w < 0 || (m.i8(g + 0x7bc) > 0xf && m.i32(g + 0x8cc) < 1) ? 0x40000 : 0x20000);
      const bf = m.i8(g + 0x7bf), x = m.i32(g + 0x898);
      TS.setRoleFlag(m, T, ((x + 0x13) | 0) < bf ? 8 : ((x + 0xf) | 0) < bf ? 4 : ((x + 8) | 0) < bf ? 1 : 2);
    }
    note(m, NOTES.markers);
    note(m, NOTES.covering);

    // -- each player on the pitch
    let level = ((div(((m.i16(oppTeam + 0x24) + 500) | 0), 1000) + div(((m.i16(team + 0x24) + 500) | 0), 1000) + 0x19 +
      div(((m.i16(match + 0x3e) + 1) | 0), 2)) | 0);
    if (m.u8(g + 0x890) !== 0) level = ((level - 5) | 0);
    for (let o = 0xd50; o <= 0xd68; o += 4) m.w32(g + o, 0);
    let used1 = false, used2 = false;
    for (const at of squad(team)) {
      const p = m.u32(at);
      if (m.i8(p + 0x8a6) !== 1) continue;
      m.w32(p + 0xc78, m.u32(g + 0xcaa));
      if ((m.u8(g + 0x878) & 3) === 0) instructions(m, g, p, level);
      else if ((m.u8(p + 0x882) & 1) !== 0) m.w32((match + 0x423e8 + 4 * m.i8(g + 0x74)) >>> 0, p);
      const f = m.u16(p + 0x882);
      if (mark1 !== 0 && !used1 && (f & 0x18) !== 0 && (m.u16(p + 0x882) & 0x700) !== 0) {
        m.w32(p + 0xaa8, mark1); used1 = true;
      } else if (mark2 !== 0 && !used2 && (m.u16(p + 0x882) & 0x18) !== 0 && (m.u16(p + 0x882) & 0x700) !== 0) {
        m.w32(p + 0xaa8, mark2); used2 = true;
      } else {
        m.w32(p + 0xaa8, SH.pickMarker(m, p, 0));
      }
      weights(m, g, p);
      if ((m.u8(g + 0x878) & 3) === 0) { m.w32(p + 0xc70, 0x1008081); m.w32(p + 0xc74, 0x810); }
      for (const o of [0xb14, 0xb10, 0xb0c, 0xb08, 0xb00, 0xb04, 0xafc]) m.w32(p + o, -1);
    }
    m.w32(g + 0xd58, m.i32(g + 0xd50) + m.i32(g + 0xd54));
    m.w32(g + 0xd64, m.i32(g + 0xd60) + m.i32(g + 0xd5c));

    if ((m.u8(g + 0x878) & 3) === 0) {
      m.w32(g + 0xd68, -(m.i32(g + 0x884) + m.i8(g + 0x7c4)));
      sides(m, g, match, team);
      note(m, NOTES.adjusted);
      if (n === 0) throw new Unported('0096cb00: no outfield player on the pitch (the original reads a stale stack slot)');
      throws(m, g, team, n, [0x0096c300, 0x0096c420], 0xffffffef, 0x400, 0x40, 0xb10, 0x20, 0xb08, 0x100, 0x80);
      note(m, NOTES.left);
      throws(m, g, team, n, [0x0096c1e0, 0x0096c5d0], 0xfffff7ff, 0x20000, 0x2000, 0xb14, 0x1000, 0xb0c, 0x8000, 0x4000);
      note(m, NOTES.right);
      setPieces(m, g, n);
    } else {
      for (const o of [0xd68, 0x8ac, 0x8b0, 0x8b4, 0x8b8, 0x8bc, 0x8c0]) m.w32(g + o, 0);
      fromTactics(m, g, team);
    }
    tail(m, g, team, oppTeam, match);
  }

  // The instructions block (0096d288 ..): a computer manager's.
  function instructions(m, g, p, level) {
    const match = m.u32(g + 0x68);
    const c68 = p + 0xc68, c6c = p + 0xc6c;
    const sum4 = () => ((m.i32(p + 0xbec) + m.i32(p + 0xbbc) + m.i32(p + 0xba8) + m.i32(p + 0xba0)) | 0);
    const tight = () => { andOr(m, c6c, 0xfffffff3, 0); or(m, c6c, 8); };
    let f = m.u16(p + 0x882);
    if (m.u16(match + 6) < 0xca) {
      if ((f & 0x30) !== 0 && ((m.u8(p + 0x884) & 0x60) !== 0 || (f & 0x200) !== 0)) {
        if (((attr(m, p, 8) + sum4()) | 0) > 0x3c && attr(m, p, 8) > 8) tight();
      }
    } else if ((f & 0x30) === 0) {
      if ((f & 0x40) !== 0) {
        if (((attr(m, p, 8) + sum4()) | 0) > 0x78 && attr(m, p, 8) > 0xf) tight();
      }
    } else if ((m.u8(p + 0x884) & 0x60) !== 0 || (f & 0x200) !== 0) {
      if (((attr(m, p, 8) + sum4()) | 0) > 100 && attr(m, p, 8) > 0xf) {
        tight();
        if (m.u16(match + 6) > 0xdc) {
          const r = m.u16(p + 0x884);
          if ((r & 0x80) !== 0) {
            m.w16(p + 0x884, 0x120);
            TS.setSecond(m, g + TACTICS, m.u8(p + 0x831), m.u16(p + 0x884));
          } else if ((r & 0x800) !== 0) {
            m.w16(p + 0x884, 0x420);
            TS.setSecond(m, g + TACTICS, m.u8(p + 0x831), m.u16(p + 0x884));
          }
        }
      }
    }
    // closing down (bits 15-17 of +0xc68)
    f = m.u16(p + 0x882);
    andOr(m, c68, 0xfffc7fff, 0);
    if ((f & 6) === 0) or(m, c68, 0x8000);
    else {
      const s = m.i32(g + 0x87c);
      if (s === 2) or(m, c68, 0x20000);
      else if (s === 3) or(m, c68, 0x8000);
      else if (s !== 4) or(m, c68, 0x10000);
      else if ((f & 0x880) !== 0) or(m, c68, 0x8000);
      else or(m, c68, 0x10000);
    }
    if (((f & 0x60) !== 0 || ((f & 0x10) !== 0 && (f & 0x880) !== 0)) && m.i8(g + 0x7c6) > 0xf) {
      andOr(m, c68, 0xfffff87f, 0x80);
    }
    if ((f & 1) === 0) {
      andOr(m, c6c, 0xffffff3f, 0);
      const a = attr(m, p, 0xd), b = attr(m, p, 0x33);
      f = m.u16(p + 0x882);
      let v = div(Math.imul(((b + a * 2 + m.i32(g + 0x884)) | 0), 0x19), 100);
      const wide = (f & 2) !== 0 || (f & 4) !== 0;
      if (wide && (f & 0x700) !== 0) v = div(v, 3);
      else if (wide) v = div(((v * 2) | 0), 3);
      else if ((f & 0x20) !== 0 || ((f & 0x30) !== 0 && (f & 0x880) !== 0)) v = div(((v * 5) | 0), 4);
      else if ((((f & 8) !== 0 || (f & 0x10) !== 0) && (f & 0x700) !== 0) || ((f & 8) !== 0 && (f & 0x880) !== 0)) v = div(((v * 3) | 0), 4);
      or(m, c6c, level < v ? 0x80 : 0x40);
      const opp = m.u32(g + 0x70), team = m.u32(g + 0x6c);
      let skip = false;
      if ((f & 0x60) === 0 && (m.u8(p + 0x884) & 0x60) === 0) {
        if (m.i32(g + 0x884) > 0x13 && ((lead(m, opp, team) + m.i32(g + 0x8cc)) | 0) > 3 && (f & 8) === 0) {
          if ((f & 0x38) === 0) skip = true;
          else if (((m.i32(p + 0xb8c) + m.i32(p + 0xbdc) + m.i32(p + 0xba4)) | 0) <
                   ((m.i32(p + 0xb94) + m.i32(p + 0xbc4) + m.i32(p + 0xbec)) | 0)) andOr(m, c68, 0xff03ffff, 0x400000);
        }
      } else if (((lead(m, team, opp) - m.i32(g + 0x8cc) + 0x14) | 0) <= m.i32(g + 0x884)) {
        andOr(m, c68, 0xff03ffff, 0x400000);
      }
      if (!skip && (f & 0x38) !== 0 && (f & 0x700) !== 0 && m.u16(p + 0x884) === f &&
          ((AT.effectiveAttribute(m, p, 5, 0) + m.i32(g + 0x884)) | 0) > 0x1e) {
        m.w16(p + 0x884, (m.u16(p + 0x884) & 0xffe7) | 0x20);
      }
    }
    if ((m.u8(p + 0x882) & 1) === 0) {
      andOr(m, c68, 0xffffff9f, 0);
      const a = attr(m, p, 0x10);
      or(m, c68, level < ((m.i32(g + 0x884) + a * 2) | 0) ? 0x40 : 0x20);
    }
    // tackling (bits 4-5 of +0xc6c)
    f = m.u16(p + 0x882);
    const late = AC.minutesLeft;
    const notFull = () => (f & 6) === 0 || (f & 0x700) === 0 || (f & 4) === 0 ||
      (m.u8(g + 0x890) !== 0 && (late(m, match, 0) & 0xff) < 5);
    if (m.u16(match + 6) < 0xdc) {
      if ((f & 1) === 0 && notFull()) {
        andOr(m, c6c, 0xffffffcf, 0);
        let a, i2;
        if (((m.i32(p + 0xb4) - m.i32(p + 0xb8)) | 0) < 0xcb736) { a = attr(m, p, 0x32); i2 = 0x12; }
        else { a = attr(m, p, 0x12); i2 = 0xd; }
        const b = attr(m, p, i2);
        f = m.u16(p + 0x882);
        let v = ((a + b + m.i32(g + 0x884)) | 0);
        if ((f & 0x30) === 0 || (f & 0x880) === 0) {
          if ((f & 0x20) === 0) {
            if ((f & 6) !== 0 && (f & 0x700) !== 0) v = div(((v * 3) | 0), 5);
          } else {
            const t = div(((v * 3) | 0), 2);
            v = ((v + 5) | 0);
            if (v < t) v = t;
          }
        } else v = atLeast5(v);
        if (m.u16(match + 6) > 0xd5) v = byCode(m.i32(g + 0xd2c), v);
        if (((f & 6) !== 0 && (f & 0x700) === 0) || ((f & 8) !== 0 && (f & 0x880) !== 0)) v = atLeast5(v);
        const c = m.u32(c6c);
        if ((c & 0x80) !== 0) v = atLeast5(v);
        m.w32(c6c, c | (level < v ? 0x20 : 0x10));
      }
    } else {
      andOr(m, c6c, 0xffffffcf, 0);
      if ((f & 1) === 0 && m.u8(g + 0x880) === 0 && ((f & 0x40) === 0 || (f & 0x700) === 0) && notFull()) {
        if (m.u8(g + 0x890) === 0) {
          const base = m.i32(g + 0x884);
          const a = attr(m, p, 0x12), b = attr(m, p, 6), c = attr(m, p, 5);
          let v = byCode(m.i32(g + 0xd2c), ((c + b + base + a * 2) | 0));
          f = m.u16(p + 0x882);
          if (((f & 6) !== 0 && (f & 0x700) === 0) || ((f & 8) !== 0 && (f & 0x880) !== 0)) v = ((v + 10 + div(base, 2)) | 0);
          or(m, c6c, v <= level ? 0x10 : 0x20);
        } else or(m, c6c, 0x20);
      }
    }
    // passing (bits 8-9 of +0xc6c)
    if ((m.u8(p + 0x882) & 1) === 0) {
      andOr(m, c6c, 0xfffffcff, 0);
      const a = attr(m, p, 0x16), b = attr(m, p, 0x13);
      const c = m.u32(c6c);
      let v = ((a + b + m.i32(g + 0x884)) | 0);
      if ((c & 0x80) !== 0) v = div(((v * 4) | 0), 5);
      m.w32(c6c, c | (level < v ? 0x200 : 0x100));
    }
    // shooting (bits 10-11): forwards
    if ((m.u16(p + 0x882) & 0x40) !== 0 && (m.u16(p + 0x882) & 0x700) !== 0) {
      andOr(m, c6c, 0xfffff3ff, 0);
      const a = attr(m, p, 0x31);
      const base = m.i32(g + 0x884);
      const b = attr(m, p, 0x33);
      const c = m.u32(c6c);
      let v = (((base + a * 2) - b) | 0);
      if ((c & 0x80) === 0) {
        if (((m.i32(p + 0xb4) - m.i32(p + 0xb8)) | 0) < 0xd59f8) v = div(((v * 5) | 0), 4);
      } else v = div(((v * 4) | 0), 5);
      m.w32(c6c, c | (level < v ? 0x800 : 0x400));
    }
  }

  // The side's attacking and defending weights (0096e000 ..).
  function weights(m, g, p) {
    const f = m.u16(p + 0x882);
    const bb0 = () => m.i32(p + 0xbb0);
    const R = () => ((div(((m.i32(p + 0x350) - 10) | 0), 2) + m.i32(p + 0x348)) | 0);
    const add = (o, v) => m.w32(g + o, ((m.i32(g + o) + v) | 0));
    const fwd = (f & 0x40) !== 0 && (f & 0x700) !== 0;
    if (fwd) { add(0xd54, bb0()); add(0xd60, R()); return; }
    const f8 = f & 8;
    if ((f8 === 0 && (f & 0x30) === 0) || (f & 0x700) === 0) {
      if (f8 === 0 || (f & 0x880) === 0) {
        if ((f & 6) !== 0) {
          let x = bb0();
          if ((f & 0x700) === 0) x = div(x, 2);
          add(0xd50, x);
          add(0xd5c, R());
          return;
        }
        let v;
        if ((f & 0x60) === 0 && (m.u8(p + 0x884) & 0x60) === 0) {
          if ((f & 0x30) === 0 || (f & 0x880) === 0) return;
          v = div(((R() * 2) | 0), 3);
        } else {
          add(0xd54, div(bb0(), 2));
          v = R();
        }
        add(0xd60, v);
        return;
      }
      add(0xd50, div(bb0(), 4));
      add(0xd5c, R());
      add(0xd60, R());
      return;
    }
    if ((f & 1) === 0 && (f & 6) === 0 && f8 === 0 && (f & 0x60) === 0 && (m.u8(p + 0x884) & 0x60) === 0) {
      add(0xd54, div(bb0(), 2));
      add(0xd60, div(R(), 2));
      add(0xd50, div(bb0(), 2));
      add(0xd5c, div(R(), 4));
    } else if ((f & 1) === 0 && (f & 6) === 0 && f8 === 0) {
      if ((f & 0x60) !== 0 || (m.u8(p + 0x884) & 0x60) !== 0) {
        add(0xd54, div(((bb0() * 2) | 0), 3));
        add(0xd60, div(R(), 2));
      }
    } else {
      add(0xd50, div(((bb0() * 2) | 0), 3));
      add(0xd5c, div(R(), 4));
    }
  }

  // The throw-in takers' counts (+0x8ac .. +0x8b8) by the score (0096e179 ..).
  function sides(m, g, match, team) {
    const ahead = () => Q.teamCompare(m, team, 0, true) & 0xff;
    const behind = () => Q.teamCompare(m, team, 0, false) & 0xff;
    const left = () => AC.minutesLeft(m, match, 0) & 0xff;
    const both = (a, b) => { m.w32(g + 0x8b4, a); m.w32(g + 0x8ac, a); m.w32(g + 0x8b8, b); m.w32(g + 0x8b0, b); };
    if (m.u8(g + 0x890) === 0) {
      if (m.u8(g + 0x880) === 0) {
        if (ahead() === 0) both(2, 1);
        else both(3, m.i32(g + 0x884) > 8 ? 1 : 0);
      } else if (ahead() === 0) {
        if (behind() !== 0) both(2, 2);
        else both(3, 1);
      } else both(4, 0);
    } else if (behind() === 0 && left() < 6) both(2, 2);
    else if (left() === 0 && behind() !== 0) both(0, 3);
    else both(1, 2);
  }

  // One side's throw-ins (0096e2d0 .. / 0096e530 ..).
  function throws(m, g, team, n, [first, rest], keep, b0, b1, rank1, b2, rank2, b3, b4) {
    const A = i => m.u32(LIST + 4 * i);
    const set = (p, v) => andOr(m, p + 0xc74, keep, v);
    QS.qsort(m, LIST, n, 4, QS.comparator(first));
    set(A(0), b0);
    if (n <= 1) return;
    QS.qsort(m, LIST + 4, n - 1, 4, QS.comparator(rest));
    let i = 1;
    if (1 < ((m.i32(team + 0x568) - 7) | 0)) {
      do {
        if (n <= i) return;
        set(A(i), b1);
        m.w32(A(i) + rank1, i);
        i++;
      } while (i < ((m.i32(team + 0x568) - 7) | 0));
    }
    if (i >= n) return;
    let k = n - i;
    QS.qsort(m, LIST + 4 * i, k, 4, QS.comparator(0x0096c070));
    if (k > 5) k = 5;
    QS.qsort(m, LIST + 4 * i, k, 4, QS.comparator(0x0096a4a0));
    const end = i + 5;
    for (let j = 5; i < end; j--) {
      if (n <= i) return;
      const p = A(i);
      set(p, b2);
      i++;
      m.w32(p + rank2, j);
    }
    if (i >= n) return;
    QS.qsort(m, LIST + 4 * i, n - i, 4, QS.comparator(0x0096a390));
    set(A(i), b3);
    i++;
    if (i >= n) return;
    QS.qsort(m, LIST + 4 * i, n - i, 4, QS.comparator(0x0096a660));
    set(A(i), b4);
  }

  // Corners, set pieces, the wall and the rest (0096e7a0 ..).
  const CORNER = [[0x10000000, 0], [0x20000000, 0], [0x40000000, 0], [0x80000000, 0], [0, 1], [0, 2]];
  function setPieces(m, g, n) {
    const A = i => m.u32(LIST + 4 * i);
    const B = i => m.u32(LIST + 0x14 + 4 * i);
    QS.qsort(m, LIST, n, 4, QS.comparator(0x0096beb0));
    for (let i = 1; ; i++) {
      if (n <= i - 1) break;
      const q = A(i - 1);
      andOr(m, q + 0xc70, 0xfeffff7f, 0x4000200);
      for (const o of [0xb08, 0xb0c, 0xb04, 0xb00]) m.w32(q + o, i);
      if (!(i < 5)) break;
    }
    if (n > 5) QS.qsort(m, LIST + 0x14, n - 5, 4, QS.comparator(0x0096a530));
    const seen = [0, 0, 0, 0, 0];
    note(m, NOTES.corners);
    for (let i = 0; i < n - 5; i++) {
      if (n <= i) break;
      const q = B(i);
      andOr(m, q + 0xc70, 0xfeffff7f, 0x400);
      if (i < 4) {
        let r;
        do { r = R.randLogged(m, g, 5); } while (seen[r] !== 0);
        or(m, q + 0xc70, CORNER[r][0]);
        seen[r] = 1;
        or(m, q + 0xc74, CORNER[r][1]);
      } else if (R.randLogged(m, g, 100) < m.i32(q + 0xc0c)) {
        or(m, q + 0xc74, 4);
      } else if (R.randLogged(m, g, 100) < m.i32(q + 0xbc0)) {
        or(m, A(i) + 0xc74, 8);                  // the original marks A[i], not the player in hand
      } else if (R.randLogged(m, g, 0x14) < m.i32(g + 0x884)) {
        or(m, q + 0xc70, 0x8000000);
      } else {
        or(m, q + 0xc70, 0x1000000);
      }
      note(m, NOTES.setPieces);
    }
    QS.qsort(m, LIST, n, 4, QS.comparator(0x0096a590));
    for (let i = 0; i < 5; i++) {
      if (n <= i) break;
      const q = A(i);
      andOr(m, q + 0xc70, 0xfffffffe, 0x10);
      m.w32(q + 0xafc, i);
      note(m, NOTES.wall);
    }
    if (n > 5) QS.qsort(m, LIST + 0x14, n - 5, 4, QS.comparator(0x0096a530));
    for (let i = 0; i < n - 5; i++) {
      if (n <= i) break;
      const q = B(i);
      if (i < 5) andOr(m, q + 0xc70, 0xfffffffe, 8);
      else if ((m.u8(q + 0x882) & 0xf) === 0 &&
               R.randLogged(m, g, 0x14) < ((m.i32(q + 0x348) + m.i32(g + 0x884)) | 0)) andOr(m, q + 0xc70, 0xfffffffe, 4);
      note(m, NOTES.remaining);
    }
    QS.qsort(m, LIST, n, 4, QS.comparator(0x0096a530));
    if (n > 5) QS.qsort(m, LIST + 4 * (n - 6), 6, 4, QS.comparator(0x0096a3f0));
    const s8 = m.i32(g + 0x8b8), s0 = m.i32(g + 0x8b0);
    m.w32(g + 0x8b8, 0);
    m.w32(g + 0x8b0, 0);
    for (let i = 0; i < n; i++) {
      const q = A(i);
      const c70 = q + 0xc70;
      if (i < 10 - s0) {
        andOr(m, c70, 0xffff7fff, 0);
        if (i === 8 - s0) or(m, c70, 0x100000);
        else if (i === 9 - s0) or(m, c70, 0x80000);
        else if (i < 8 - s0) or(m, c70, 0x40000);
        else or(m, c70, 0x10000);
      } else {
        m.w32(g + 0x8b0, m.i32(g + 0x8b0) + 1);
        andOr(m, c70, 0xffff7fff, 0x20000);
      }
      if (i < 10 - s8) {
        andOr(m, c70, 0xfffffffe, 0);
        if (i === 8 - s8 || i === 9 - s8) or(m, c70, 8);
        else if (8 - s8 <= i) or(m, c70, 2);
        else or(m, c70, 8);
      } else {
        m.w32(g + 0x8b8, m.i32(g + 0x8b8) + 1);
        andOr(m, c70, 0xfffffffe, 4);
      }
      note(m, NOTES.other);
    }
  }

  // A human manager's side: the duties come from the TACTICS role records
  // (0096ee40 ..).
  function fromTactics(m, g, team) {
    const T = g + TACTICS;
    const rec = (p, o) => {
      const i = m.u8(p + 0x831);
      return m.u32(T + 0x30 + 0x52 * (i >= 0xb ? 0 : i) + o);
    };
    const takers = [], penalties = [];
    let wall = 0, near = 0, far = 0;
    const rank = (list, cnt, rk, any, own, other, p, f) => {
      if ((f & any) === 0) return;
      const c = ((m.i32(g + cnt) + 1) | 0);
      list[c] = p;
      m.w32(p + rk, c);
      m.w32(g + cnt, ((m.i32(g + cnt) + 1) | 0));
      for (let j = 0; j < m.i32(g + cnt); j++) {
        if ((f & own) === 0) break;
        if ((rec(list[j + 1], 0x44) & other) !== 0) {
          m.w32(SWAP, m.u32(p + rk));
          const q = list[j + 1];
          m.w32(p + rk, m.u32(q + rk));
          m.w32(q + rk, m.u32(SWAP));
        }
      }
    };
    for (const at of [...Array(m.u8(team + 0x528)).keys()].map(i => team + 0x4cc + 4 * i)) {
      const p = m.u32(at);
      if (m.i8(p + 0x8a6) !== 1 || (m.u8(p + 0x882) & 1) !== 0) continue;
      const f = rec(p, 0x44), h = rec(p, 0x48);
      rank(takers, 0x8ac, 0xb00, 0x6000000, 0x2000000, 0x4000000, p, f);
      rank(penalties, 0x8b4, 0xb04, 0x300, 0x100, 0x200, p, f);
      if ((h & 0x20) !== 0) { m.w32(p + 0xb08, m.i32(g + 0x8bc) + 1); m.w32(g + 0x8bc, m.i32(g + 0x8bc) + 1); }
      if ((h & 0x1000) !== 0) { m.w32(p + 0xb0c, m.i32(g + 0x8c0) + 1); m.w32(g + 0x8c0, m.i32(g + 0x8c0) + 1); }
      if ((f & 0x20000) !== 0) m.w32(g + 0x8b0, m.i32(g + 0x8b0) + 1);
      if ((f & 4) !== 0) m.w32(g + 0x8b8, m.i32(g + 0x8b8) + 1);
      if ((f & 0x10) !== 0) { wall = (wall + 1) << 24 >> 24; m.w32(p + 0xafc, wall); }
      if ((h & 0x40) !== 0) { near = (near + 1) << 24 >> 24; m.w32(p + 0xb10, near); }
      if ((h & 0x2000) !== 0) { far = (far + 1) << 24 >> 24; m.w32(p + 0xb14, far); }
      PO.applyTacticRole(m, p);
    }
  }

  // The closing test: should the side go for it (+0x891)? (0096f150 ..)
  function tail(m, g, team, oppTeam, match) {
    const f = m.u32(g + 0xcaa);
    const r = () => m.i32(g + 0x884), base = () => m.i32(g + 0x894);
    const up = () => { let k = m.i32(g + 0x8cc); if (k > 4) k = 4; return k <= lead(m, team, oppTeam); };
    const go = () => {
      m.w8(g + 0x891, 1);
      if (m.u8(g + 0x880) !== 0) return;
      if ((m.u8(g + 0x878) & 1) === 0) TS.setRoleFlag(m, g + TACTICS, 0x40000);
    };
    let thr;
    if ((f & 4) !== 0) {
      if (r() < ((base() + 5) | 0) && up()) return go();
      thr = ((base() + 3) | 0);
    } else if ((f & 1) !== 0) {
      if (r() < ((base() + 10) | 0) && up()) return go();
      thr = ((base() + 8) | 0);
    } else if ((f & 2) !== 0) {
      if (r() < ((base() + 0xf) | 0) && up()) return go();
      thr = ((base() + 0xd) | 0);
    } else return;
    if (m.i32(g + 0x884) < thr && (Q.teamCompare(m, team, 0, true) & 0xff) !== 0 &&
        (AC.minutesLeft(m, match, 0) & 0xff) < ((0xf - m.i32(g + 0x884)) | 0) && m.u8(g + 0x880) !== 0) {
      m.w8(g + 0x891, 1);
    }
  }

  const api = { instruct, Unported, FRAME };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMTeamInstructions = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
