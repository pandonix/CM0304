// 0096c760 (4.1.0 00960000) MATCH_MANAGER: pick the side's eleven again
// (P3-D5). Ported from cm0304.exe 4.1.5 and compared with it in Unicorn
// (tools/match-oracle/groups_p3d5.py).
//
// The men of the squad list (+0x44c, count byte +0x564) who may play go
// into a list on the stack: status +0x8a6 1 or 7, or 4 (sent on) when the
// manager's flag +0xd48 is set or the man's +0x8a7 is not 1 or 2. With
// fewer than eleven the tactic is loaded again (outside a replay). Then
// 00968300 puts the list on the eleven places (+0x80c) into a second
// stack array. A place marked 1 that got nobody takes the leftover with
// the lowest selection rating. Each man whose place byte +0x831 changed is
// moved to his new place (and, on the pitch, sent off on his way at once);
// every man of the eleven gets his attributes refreshed.
//
// The frame is a byte image addressed as the original addresses it from
// esp with the four registers pushed: 0x2c the saved +0x808, 0x30 the
// eleven, 0x5c the list. The search for a leftover starts at index -1, so
// with no leftover at all it takes the saved +0x808 word (and clears it),
// as the original does. 4.1.0 -> 4.1.5: the manager's flag moved from
// +0xd44 to +0xd48.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const LT = node ? require('./load-tactics.js') : root.CMLoadTactics;
  const LB = node ? require('./line-balance.js') : root.CMLineBalance;
  const PA = node ? require('./place-assign.js') : root.CMPlaceAssign;
  const SR = node ? require('./selection-rating.js') : root.CMSelectionRating;
  const PT = node ? require('./pathing.js') : root.CMPathing;
  const O = node ? require('./positions.js') : root.CMPositions;
  const Q = node ? require('./cached.js') : root.CMCached;
  const PH = node ? require('./player-hub.js') : root.CMPlayerHub;

  const FBASE = 0xfffff700;   // where callees given a local's address see the frame
  const SIZE = 0x88;          // up to the return address
  const SAVED = 0x2c, ELEVEN = 0x30, LIST = 0x5c;

  class Frame {
    constructor() { this.b = new DataView(new ArrayBuffer(SIZE)); }
    own(a, n) { const o = ((a >>> 0) - FBASE) >>> 0; return o + n <= SIZE ? o : -1; }
  }

  // Memory as callees see it: the frame at FBASE, the rest m. The
  // allocator stays m's (00968300 allocates).
  function frameMem(m, F) {
    const fm = Object.create(m);
    const at = (a, n) => {
      const o = F.own(a, n);
      if (o < 0 && ((a >>> 0) - FBASE) >>> 0 < 0x100) throw new Error('0096c760: write past the frame');
      return o;
    };
    fm.u8 = a => { const o = at(a, 1); return o < 0 ? m.u8(a) : F.b.getUint8(o); };
    fm.i8 = a => { const o = at(a, 1); return o < 0 ? m.i8(a) : F.b.getInt8(o); };
    fm.u16 = a => { const o = at(a, 2); return o < 0 ? m.u16(a) : F.b.getUint16(o, true); };
    fm.i16 = a => { const o = at(a, 2); return o < 0 ? m.i16(a) : F.b.getInt16(o, true); };
    fm.u32 = a => { const o = at(a, 4); return o < 0 ? m.u32(a) : F.b.getUint32(o, true); };
    fm.i32 = a => { const o = at(a, 4); return o < 0 ? m.i32(a) : F.b.getInt32(o, true); };
    fm.w8 = (a, v) => { const o = at(a, 1); if (o < 0) m.w8(a, v); else F.b.setUint8(o, v & 0xff); };
    fm.w16 = (a, v) => { const o = at(a, 2); if (o < 0) m.w16(a, v); else F.b.setUint16(o, v & 0xffff, true); };
    fm.w32 = (a, v) => { const o = at(a, 4); if (o < 0) m.w32(a, v); else F.b.setUint32(o, v >>> 0, true); };
    fm.malloc = n => m.malloc(n);
    fm.alloc = n => m.malloc(n);
    fm.realloc = (p, n) => m.realloc(p, n);
    fm.free = p => m.free(p);
    return fm;
  }

  // +0x8a6 4 (sent on) counts only with +0x8a7 0, 3 or 4.
  const mayMove = (m, q) => {
    if (m.u8(q + 0x8a6) !== 4) return true;
    const c = m.u8(q + 0x8a7);
    return c === 3 || c === 4 || c === 0;
  };

  function reselect(m, g, rateStub = null) {
    g >>>= 0;
    const F = new Frame();
    const fm = frameMem(m, F);
    const L = (o) => F.b.getUint32(o, true);
    const setL = (o, v) => F.b.setUint32(o, v >>> 0, true);
    const mt = () => m.u32(g + 0x68);
    setL(SAVED, m.u32(g + 0x808));
    const t = m.u32(g + 0x6c);
    let n = 0;                  // bl: a signed byte
    if (m.i8(t + 0x564) > 0) {
      const count = m.u8(t + 0x564);
      for (let j = 0; j < count; j++) {
        const q = m.u32(t + 0x44c + 4 * j);
        const c = m.u8(q + 0x8a6);
        let take;
        if (c === 1) take = true;
        else if (c === 4) {
          if (m.u8(g + 0xd48)) take = true;
          else { const c2 = m.u8(q + 0x8a7); take = c2 !== 2 && c2 !== 1; }
        } else take = c === 7;
        if (take) {
          // past eleven the list runs over the return address: the
          // original does not come back from such a call
          if (n >= 11) throw new Error('0096c760: more than eleven men in the list');
          setL(LIST + 4 * n, q);
          n = ((n + 1) << 24) >> 24;
        }
      }
    }
    if (n < 11 && m.u8(mt() + 8) === 0) LT.load(m, g, 0);
    m.w32(g + 0x808, n >= 11 ? 0x8800 : 0x4008800);
    PA.assignAt(fm, g, FBASE + LIST, n & 0xffff, g + 0x80c, 0xb, 0, FBASE + ELEVEN, g + 0x83a, 0, 0, 0);
    if (n < 11) {
      for (let k = 0; k < 11; k++) {
        if (m.u16(g + 0x80c + 2 * k) === 1 && L(ELEVEN + 4 * k) === 0) {
          let best = -1, low = 0;
          for (let j = 0; j < 11; j++) {
            const c = L(ELEVEN + 4 * j);
            if (c === 0) continue;
            const opt = m.u32(g + 0x808);
            const r = (rateStub ? rateStub(m, c) : SR.rating(m, c, m.u16(g + 0x80c + 2 * j), opt, 0, 0, 0, 0, 0, 0)) | 0;
            if (best === -1 || low > r) { best = j; low = r; }
          }
          const from = ELEVEN + 4 * best;
          const v = L(from);
          const M = mt();
          setL(ELEVEN + 4 * k, v);
          setL(from, 0);
          const due = (m.i32(M + 0xb0) + 0xa0) | 0;
          const cur = m.i32(M + 0x5ee4);
          m.w32(M + 0x5ee4, cur > due ? cur : due);
        }
        m.w8(g + 0x868 + k, L(ELEVEN + 4 * k) !== 0 ? 1 : 0);
      }
      if (m.u8(mt() + 8) === 0) LB.balanceLines(m, g);
    }
    const send = q => {
      PT.runTo(m, q, m.u32(q + 0x8bc), m.u32(q + 0x8c0), m.u32(q + 0x8c4), m.u32(q + 0x8d8));
    };
    for (let k = 0; k < 11; k++) {
      const q = L(ELEVEN + 4 * k);
      if (q === 0) {
        m.w8(g + 0x868 + k, 0);
        continue;
      }
      if (m.u8(q + 0x831) !== k) {
        if (m.u8(q + 0x882) & 1) {
          const M = mt();
          if (m.u8(M + 8) === 0 && mayMove(m, q)) {
            if (!(m.u32(M + 0x6c8) & 1)) PH.hub(m, q);
            send(q);
          }
        }
        m.w8(q + 0x831, k);
        O.applyTacticRole(m, q);
        if (m.u8(q + 0x882) & 1) {
          const M = mt();
          if (m.u8(M + 8) === 0 && mayMove(m, q)) {
            const due = (m.i32(M + 0xb0) + 0xa0) | 0;
            const cur = m.i32(M + 0x5ee4);
            m.w32(M + 0x5ee4, cur > due ? cur : due);
            if (!(m.u32(mt() + 0x6c8) & 1)) PH.hub(m, q);
            send(q);
          }
        }
      }
      Q.refreshCachedAttributes(m, q, 0);
      m.w8(g + 0x868 + k, 1);
      if (m.u8(q + 0x882) & 1) m.w32(mt() + 0x423e8 + 4 * m.i8(g + 0x74), q);
    }
    m.w32(g + 0x808, L(SAVED));
  }

  const api = { reselect };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMTeamReselect = api;
})(this);
