// P3-UI5: the engine's own rules for what makes a highlight, ported from
// cm0304.exe 4.1.5. The session's list builder (005aec90, src/io/
// highlights.js) and the commentary bar (0059a880) ask them; the match
// itself never does, so they read engine memory and only write the abs()
// scratch global, as every engine helper does.
//
//   goalEvent(id)       008ea8f0  the commentary codes of a goal
//   mergeStop(id)       008ea810  codes a highlight is never merged across
//   importance(...)     008eadd0  an event's level (0..7), how many events
//                                 before it the highlight starts (delta) and
//                                 its kind (1 commentary only, 2 card-like,
//                                 3 play)
//   stoppageKind(m, mt) 008d6a00  why play is held up now (0 none); the
//                                 builder closes its open highlights then
//
// Event records are the commentary list's 24-byte records (MATCH +0x5eec,
// src/core/events.js): +0 code (8000 + id), +4 tick, +0xc..+0xf the two
// (slot, side) pairs. The match-event table (m.eventTable, events.js) gives
// each code's record bytes (table.bytes(id), src/io/engine-world.js);
// importance reads byte +4, the fifth number after the id on the events.cfg
// '=' line, as the loader 008ef950 stores them.
//
// The code switch of 008eadd0 (codes 8000..8720, 13 outcomes) is written
// out below as code ranges per outcome.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const Q = node ? require('./query.js') : root.CMQuery;
  const FM = node ? require('./fourd-more.js') : root.CMFourDMore;
  const JC = node ? require('./challenge.js') : root.CMChallenge;

  const ABS_SCRATCH = 0x00ea5a8c;   // the abs() scratch global
  const BASE = 8000;
  const b = v => (v ? 1 : 0);
  const scale = (m, mt) => A.f64(m, mt + 0xa0f48);

  // 008ea8f0
  const GOALS = new Set([0x1fce, 0x1fcf, 0x1fd5, 0x2011, 0x201a, 0x201b, 0x2114, 0x21ef, 0x2212, 0x2214]);
  function goalEvent(code) { return b(GOALS.has(code << 16 >> 16)); }
  // 008ea810 (a method of the commentary list; `this` is not read)
  function mergeStop(code) {
    const c = code << 16 >> 16;
    if (c < 0x2005) return b(c > 0x2001 || c === 0x1fd4);
    return b(c > 0x20f0 && c < 0x20f4);
  }

  // 008eadd0's outcome per code (codes outside 8000..8720 and codes not
  // listed: outcome 12). Ranges are inclusive [from, to] of codes - 8000.
  const R = (...xs) => xs.map(x => (Array.isArray(x) ? x : [x, x]));
  const OUTCOMES = [
    [0, R(0, 2, 4, [7, 8], [14, 15], [17, 20], 29, [39, 50], [226, 376], [402, 403], 406, [461, 462], [473, 474],
      492, 510, 515, [519, 520], 522, 524, 526, 528, 530, 535, [537, 546], [548, 549], 553, [557, 558], [562, 563],
      [567, 568], [572, 577], [579, 583], [590, 595], 599, 603, [635, 638], 640, [642, 658], [661, 662], 664,
      [667, 670], [676, 677], 682, 696, 703, 716)],
    [1, R(1, 3, 16, 51, 225, [377, 401], 470, 511, 679)],
    [2, R(5, [37, 38], 53, [127, 130], 161, 163, 165, 414, [424, 428], 467, 471, [531, 533], 559, 588, 602,
      [694, 695], 720)],
    [3, R(21, 93, [131, 137], 140, 158, 160, 164, [166, 167], [189, 190], [220, 221], [223, 224], [439, 440], 464,
      472, [475, 476], 514, 517, 521, 523, 527, 536, [600, 601], [713, 714], 719)],
    [4, R([22, 23], [25, 28], [186, 188], 199, 407, [430, 431], 438, 641, 693, [711, 712])],
    [5, R(24)],
    [6, R(52, 148, [194, 195], [433, 435], 495, 688, 701, [704, 705], [709, 710], 715)],
    [7, R(58, 63, [138, 139], 157, 159, [181, 182], [197, 198], 222, 429, 463, [465, 466], 493, 512, [597, 598],
      [684, 686], [689, 692], [697, 700], 702, [706, 708])],
    [8, R([144, 145], 193, 196, [482, 486])],
    [9, R([183, 184], [410, 411])],
    [10, R(185)],
    [11, R(458)],
  ];

  let OUTCOME = null;
  function table() {
    if (OUTCOME) return OUTCOME;
    const t = new Uint8Array(0x2d1).fill(12);
    const put = (k, list) => { for (const [a, z] of list) for (let i = a; i <= z; i++) t[i] = k; };
    for (const [k, list] of OUTCOMES) put(k, list);
    OUTCOME = t;
    return t;
  }

  // The highlight rules' view of the event table: byte k of code's record.
  function recordByte(m, code, k) {
    const t = m.eventTable;
    const bs = t && t.bytes ? t.bytes((code << 16 >> 16) - BASE) : null;
    return bs ? bs[k] << 24 >> 24 : 0;
  }

  // 008eadd0(mt, ev, &delta, &kind, last, prev): ev and prev are event
  // record addresses (prev 0 for the first); last the tick of the previous
  // highlight. Returns { level, delta, kind }; delta is null when the
  // original leaves its out-parameter alone (only on level 0 paths).
  function importance(m, mt, ev, last, prev) {
    const code = m.i16(ev);
    const lvl4 = recordByte(m, code, 4);
    let kind = 3, delta = null;
    const home = m.u32(mt + 0x88), away = m.u32(mt + 0x8c);
    let tight = false;
    if ((A.minutesLeft(m, mt, 0) & 0xff) <= 5) {
      const diff = (m.i8(home + 0x4ac) - m.i8(away + 0x4ac) - m.i8(away + 4) + m.i8(home + 4)) | 0;
      m.w32(ABS_SCRATCH, diff);
      if (Math.abs(diff) < 2) {
        if (m.u8(m.u32(home + 0x444) + 0x890) || m.u8(m.u32(away + 0x444) + 0x890)) tight = true;
        else if ((A.minutesLeft(m, mt, 0) & 0xff) <= 3) {
          const a = m.i32(m.u32(away + 0x444) + 0x884), h = m.i32(m.u32(home + 0x444) + 0x884);
          if ((h + a) > 0x19 && (h >= 0x12 || a >= 0x12)) tight = true;
        }
      }
    }
    const out = level => ({ level, delta, kind });
    if (goalEvent(code)) { delta = lvl4; return out(7); }
    if (prev && m.i16(prev) === 0x20ed) { delta = 5; return out(6); }
    const k = (code - BASE) >>> 0;
    const late = () => ((m.i32(mt + 0xb0) - last) | 0) > scale(m, mt) * 3360 ? 5 : 3;
    if (k > 0x2d0) { delta = 0; return out(1); }
    switch (table()[k]) {
      case 0: return out(0);
      case 1:
        if (!tight) return out(0);
        delta = -1;
        return out((A.minutesLeft(m, mt, 1) & 0xff) < 3 ? 5 : 3);
      case 2:
        delta = lvl4;
        if (tight) return out(5);
        return out(late());
      case 3: delta = lvl4; return out(5);
      case 4: delta = 0; kind = 1; return out(5);
      case 5: delta = 0; kind = 1; return out(late());
      case 6: delta = 0; kind = 1; return out(6);
      case 7: delta = lvl4; return out(6);
      case 8: delta = lvl4; return out(7);
      case 9: delta = 3; kind = 2; return out(6);
      case 10: delta = 3; kind = 2; return out(5);
      case 11: {
        // a booking: kind 2 when the man named already has one
        const slot = m.i8(ev + 0xc);
        delta = Math.max(lvl4, 4);
        if (slot > -1) {
          const p = m.u32(m.u32(mt + 0x88 + 4 * m.i8(ev + 0xd)) + 0x4cc + 4 * slot);
          const st = p ? m.u32(p + 0xc60) : 0;
          if (st && m.u8(st + 0x19)) { kind = 2; return out(5); }
        }
        kind = 1;
        return out(5);
      }
      default: delta = 0; return out(1);
    }
  }

  // 008d6a00: why play is held up (0: it is not).
  function stoppageKind(m, mt) {
    const f = m.u32(mt + 0x6c8);
    const ok = (() => {
      if (f & 0x400) return true;
      if (f & 0x18000000) return 0x65;
      if (!((f >>> 17) & 1)) return 0x63;
      if ((A.minutesLeft(m, mt, 1) & 0xff) < 2 && m.u8(mt + 0x5ee8) !== 1) return false;
      if (A.restartPending(m, mt, 1) & 0xff) {
        if (Q.queryD50(m, mt) & 0xff) return false;
        if (Q.queryCE0(m, mt) & 0xff) return false;
        if (Q.queryDF0(m, mt) & 0xff) return false;
        return m.u8(mt + 0x5ee8) !== 3;
      }
      if (m.u8(m.u32(mt + 0x88) + 0x570) || m.u8(m.u32(mt + 0x8c) + 0x570)) return false;
      if (m.u32(m.u32(mt + 0x68) + 0x3ef0)) return false;
      const w = m.u32(mt + 0x42420);
      if (w && (A.winningBall(m, w) & 0xff) && m.u32(w + 0x93c)) return false;
      if (w && m.u8(w + 0x9c1)) return false;
      const x = m.u32(mt + 0x42408);
      if (x) {
        if (m.u8(x + 0x9c1)) return false;
        const e = m.i32(mt + 0x1ec);
        if (e > -1 && m.i32(x + 0x34) <= e) return false;
      }
      if (w && (A.winningBall(m, w) & 0xff) && m.u32(w + 0x8b0) === 0 && (A.pastOf84(m, w, m.i32(w + 0x4c)) & 0xff)) return false;
      return m.u32(m.u32(mt + 0x78) + 0x88) === 0;
    })();
    if (ok === false) return 0;
    if (ok !== true) return ok;
    if (m.u8(mt + 0x5ee8)) return 1;
    if (!(m.u32(mt + 0x6c8) & 0x200) && m.i32(m.u32(mt + 0x78) + 0xa0) < ((m.i32(mt + 0xb0) - 0x18) | 0)) return 2;
    const h = m.u32(mt + 0x423f8);
    if (h) {
      if (m.u8(h + 0x8ad)) {
        const any = m.u8(m.u32(m.u32(mt + 0x88) + 0x444) + 0x890) || m.u8(m.u32(m.u32(mt + 0x8c) + 0x444) + 0x890);
        if (!any || (A.minutesLeft(m, mt, 0) & 0xff) >= 0xf) return 3;
      }
      if (!(JC.inAttackedBoxHere(m, h) & 0xff)) {
        const h2 = m.u32(mt + 0x423f8);
        const wide = (A.flag882Any(m, h2, 6) & 0xffff) !== 0;
        if ((wide && !(A.nearFarEnd(m, h2, m.i32(h2 + 0x4c), 0x1c2) & 0xff)) ||
            (A.shortOf84(m, m.u32(mt + 0x423f8), m.i32(m.u32(mt + 0x423f8) + 0x4c)) & 0xff)) return 4;
      }
    }
    const sw = m.u32(mt + 0x42410);
    const ball = m.u32(mt + 0x68);
    if (sw && m.i32(mt + 0x6d8) > 0x28 && (FM.stateInSet(m, mt) & 0xff) &&
        !(Q.ballInLast30(m, ball, m.u32(sw + 0x6c), true) & 0xff) && !m.u8(ball + 0x3f06) &&
        m.i32(ball + 4) < ((m.i32(mt + 0xb0) - 4) | 0)) return 5;
    if (sw && m.i32(ball + 4) < ((m.i32(mt + 0xb0) - 4) | 0) && (A.shortOf84(m, sw, m.i32(sw + 0x4c)) & 0xff) &&
        m.u32(mt + 0x14c) === 0 && m.u32(mt + 0x42408) === 0) {
      const e = m.i32(ball + 0x10);
      if (e === -1 || e > ((m.i32(mt + 0xb0) + 0x18) | 0)) return 6;
    }
    return 0;
  }

  // the outcome of 008eadd0's switch for code (tests)
  const outcome = code => { const k = (code - BASE) >>> 0; return k > 0x2d0 ? 12 : table()[k]; };
  const api = { goalEvent, mergeStop, importance, stoppageKind, recordByte, outcome };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMIncidents = api;
})(this);
