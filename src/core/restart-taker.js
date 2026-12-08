// 00963090 (4.1.0 00956d30) MATCH_TEAM::pick_restart_taker, ported from
// cm0304.exe 4.1.5 (phase P3, stream D2) and compared with it on fixtures
// and real samples (tools/match-oracle/groups_p3d2.py).
//
// 4.1.0 -> 4.1.5: the same code; the player's record pointer moved from
// +0x7ac to +0x788 and the manager's TACTIC_ROLES from +0xcb4 to +0xcb8
// (layout only).
//
// Fields used here:
//   MATCH_TEAM +0x4cc the squad (+0x528 how many, a byte), +0x444 the
//     manager (+0x878 flag byte: bit 0 penalty taker set, bits 0..1 any set
//     piece taker set; +0xcb8 its TACTIC_ROLES, see start.js roleIndex),
//     +0x62c the MATCH.
//   MATCH +0x5ec4 the restart kind, +0x5ebc / +0x5ec0 the attacking side and
//     the side that has the restart, +0x6e0 / +0x6e4 the restart spot, +0x7c
//     the stadium (+0xc pitch length, +0x10 halfway).
//   MATCH_PLAYER +0x8a6 on the pitch (1), +0x788 his person record (+8 its
//     id), +0xa94 a flag byte, +0x882 role bits (bit 0 the keeper), +0xc04
//     / +0xbe8 / +0xc08 / +0xc10 / +0xc14 the set-piece figures, +0xc70 /
//     +0xc74 instruction words, +0xc60 the match record (+0x10 / +0x11).
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const ST = node ? require('./start.js') : root.CMStart;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const Q = node ? require('./query.js') : root.CMQuery;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const SK = node ? require('./sort-keys.js') : root.CMSortKeys;
  const G = node ? require('./fourc-gates.js') : root.CMFourCGates;
  const { div } = C;
  const i16 = v => (v << 16) >> 16;

  // A draw in [0, n) from the MATCH's RANDOM shifted by `lo`; a set logger
  // (+0x427a8) is told the shifted value.
  function draw(m, mt, n, lo) {
    const v = (R.randomBelow(m, mt + R.MATCH_RANDOM, n) + lo) | 0;
    if (m.u32(mt + R.MATCH_RANDOM_LOG) !== 0) {
      if (!m.hooks.randLog) throw new Error('random logger set but no hook installed');
      m.hooks.randLog(v);
    }
    return v;
  }

  // The player's slot in role list k of the manager's TACTIC_ROLES
  // (008bfb50), -1 when he has none.
  function roleSlot(m, t, k, r) {
    const mg = m.u32(t + 0x444);
    return i16(ST.roleIndex(m, (mg + 0xcb8) >>> 0, k & 0xff, m.i32(r + 8)));
  }
  const setPieceTakers = (m, t, bits) => (m.u8(m.u32(t + 0x444) + 0x878) & bits) !== 0;
  const keeper = (m, p) => (m.u8(p + 0x882) & 1) !== 0;
  // 00928c40 at the restart spot for both points.
  function spotDistance(m, p, mt) {
    const y = m.i32(mt + 0x6e4), x = m.i32(mt + 0x6e0);
    return G.distanceToTarget(m, p, x, y, x, y);
  }
  const recordEdge = (m, p) => {
    const rec = m.u32(p + 0xc60);
    const d = (m.u8(rec + 0x11) - m.u8(rec + 0x10)) | 0;
    return Math.imul(d, 3);
  };

  // The squad man best placed to take the restart under way (MATCH
  // +0x5ec4), or the penalty when `penalty` is set: the first man the
  // manager listed for the kind wins outright (1000 less his slot), a few
  // kinds take the first man whose role bits suit the side of the pitch
  // the spot is in, the others are scored from the set-piece figures (some
  // times a draw of 75 .. 124 per cent) and a draw of -5 .. 4 unless the
  // restart is held (008d1df0). The best score wins, the first of equals.
  // 0 when nobody qualifies.
  function pickRestartTaker(m, t, penalty) {
    let mt = m.u32(t + 0x62c);
    let near, mask;
    const len = () => m.i32(m.u32(mt + 0x7c) + 0xc);
    if (m.i32(mt + 0x5ec0) === m.i32(mt + 0x5ebc)) {
      if (m.i32(mt + 0x6e0) < div(len(), 3)) {
        near = true; mask = 0x80;
      } else {
        mt = m.u32(t + 0x62c);
        if (m.i32(mt + 0x6e0) >= div(Math.imul(len(), 2), 3)) {
          near = false; mask = 0x800;
        } else {
          near = m.i32(mt + 0x6e0) < m.i32(m.u32(mt + 0x7c) + 0x10); mask = 0x200;
        }
      }
    } else if (m.i32(mt + 0x6e0) < div(len(), 3)) {
      near = false; mask = 0x800;
    } else {
      mt = m.u32(t + 0x62c);
      if (m.i32(mt + 0x6e0) >= div(Math.imul(len(), 2), 3)) {
        near = true; mask = 0x80;
      } else {
        near = m.i32(mt + 0x6e0) > m.i32(m.u32(mt + 0x7c) + 0x10); mask = 0x200;
      }
    }
    const far = near ? 0 : 1;
    const first = (t + 0x4cc) >>> 0;
    const end = (first + 4 * m.u8(t + 0x528)) >>> 0;
    let best = 0, bestScore = 0;
    for (let at = first; at < end; at = (at + 4) >>> 0) {
      const p = m.u32(at);
      if (m.u8(p + 0x8a6) !== 1) continue;
      const r = m.u32(p + 0x788);
      if (r === 0) continue;
      const out = (penalty & 0xff) !== 0 ? scorePenalty(m, t, p, r) : scoreRestart(m, t, p, r, far, mask);
      if (out === null) continue;
      if (out.take) return p;
      let score = out.score;
      let step = out.step;
      if (step === 'scale') {
        const k = draw(m, m.u32(t + 0x62c), 0x32, 0x4b);
        score = div(Math.imul(k, score), 100);
        step = 'plain';
      }
      if (step === 'plain') step = Q.queryDF0(m, m.u32(t + 0x62c)) ? 'direct' : 'noise';
      if (step === 'noise') score = (score + draw(m, m.u32(t + 0x62c), 10, -5)) | 0;
      if (best === 0 || score > bestScore) { best = p; bestScore = score; }
    }
    return best;
  }

  function scorePenalty(m, t, p, r) {
    if (m.u8(p + 0xa94) !== 0) return null;
    if (setPieceTakers(m, t, 1)) {
      const k = roleSlot(m, t, 6, r);
      if (k > -1) return { score: (1000 - k) | 0, step: 'direct' };
    }
    const f = keeper(m, p);
    let v = m.i32(p + 0xc14);
    if (f) v = div(v, 2);
    return { score: (v + recordEdge(m, p)) | 0, step: 'noise' };
  }

  // One man for the restart kind of the MATCH; null to pass him over,
  // { take } to choose him at once, else his score and the step that
  // follows (see pickRestartTaker).
  function scoreRestart(m, t, p, r, far, mask) {
    const mt = m.u32(t + 0x62c);
    const kind = m.i32(mt + 0x5ec4);
    const listed = k => {
      const s = roleSlot(m, t, k, r);
      return s > -1 ? { score: (1000 - s) | 0, step: 'direct' } : null;
    };
    const lowFlags = () => SK.flag8(m, p, mask) || A.flag882Low(m, p, mask);
    const spot200 = () => ({ score: (200 - spotDistance(m, p, m.u32(t + 0x62c))) | 0, step: 'plain' });
    switch (kind) {
      case 1: case 10: {
        const set = setPieceTakers(m, t, 3);
        if (set) {
          const l = listed(far + 2);
          if (l) return l;
          if ((m.u32(p + 0xc70) & 0x6000000) !== 0) return null;
        }
        if (keeper(m, p)) return null;
        const f = Mv.flag882(m, p);
        const v = (m.i32(p + 0xc04) - m.i32(p + 0xbe8) - (f ? 10 : 0)) | 0;
        return { score: v, step: set ? 'scale' : 'plain' };
      }
      case 2: case 3:
        return sideRun(m, t, p, mask, lowFlags, spot200);
      case 4: {
        if (keeper(m, p)) return null;
        if (setPieceTakers(m, t, 3)) {
          const l = listed(far + 4);
          if (l) return l;
          let v = draw(m, m.u32(t + 0x62c), 10, -5);
          v = (v + m.i32(p + 0xc08)) | 0;
          if (lowFlags() || SK.flag30(m, p, mask)) v = (v + 10) | 0;
          return { score: v, step: 'plain' };
        }
        const m16 = mask & 0xffff;
        if (m16 === 0x80 || m16 === 0x800) {
          const bits = m.u32(p + 0xc74) & (m16 === 0x80 ? 0x400 : 0x20000);
          if (bits !== 0) return { take: true };
        }
        if (lowFlags() || SK.flag30(m, p, mask)) return { score: (m.i32(p + 0xc08) + 10) | 0, step: 'plain' };
        const v = m.i32(p + 0xc08);
        if (v > 15) return { score: v, step: 'plain' };
        return { score: -spotDistance(m, p, m.u32(t + 0x62c)) | 0, step: 'plain' };
      }
      case 5: {
        if (setPieceTakers(m, t, 3)) {
          const l = listed(6);
          if (l) return l;
          if (keeper(m, p)) return null;
          const e = recordEdge(m, p);
          return { score: (m.i32(p + 0xc14) + e) | 0, step: 'scale' };
        }
        let v;
        if (keeper(m, p)) v = div(m.i32(p + 0xc14), 3);
        else v = m.i32(p + 0xc14);
        return { score: (v + recordEdge(m, p)) | 0, step: 'plain' };
      }
      case 6:
        if (keeper(m, p)) return { take: true };
        return spot200();
      case 7: {
        if (setPieceTakers(m, t, 3)) {
          const l = listed(far);
          if (l) return l;
          if ((m.u32(p + 0xc70) & 0x300) !== 0) return null;
          const k = keeper(m, p);
          if (k) {
            if (m.u16(m.u32(t + 0x62c) + 6) < 0xce) return null;
            if (m.i32(p + 0xc10) < 0x1e) return null;
            return { score: div(m.i32(p + 0xc10), 3), step: 'scale' };
          }
          return { score: m.i32(p + 0xc10), step: 'scale' };
        }
        if (keeper(m, p)) return { score: div(m.i32(p + 0xc10), 3), step: 'plain' };
        return { score: m.i32(p + 0xc10), step: 'plain' };
      }
      case 8: {
        const set = setPieceTakers(m, t, 3);
        if (set) {
          const l = listed(far);
          if (l) return l;
          if (keeper(m, p)) {
            if (m.u16(m.u32(t + 0x62c) + 6) >= 0xce) return null;
            if (m.i32(p + 0xc10) < 0xf) return null;
          }
        } else if (keeper(m, p)) return null;
        const d = spotDistance(m, p, m.u32(t + 0x62c));
        return { score: (Math.imul(m.i32(p + 0xc10), 5) - d) | 0, step: set ? 'scale' : 'plain' };
      }
      case 9: {
        const set = setPieceTakers(m, t, 3);
        if (set) {
          const l = listed(far);
          if (l) return l;
          if ((m.u32(p + 0xc70) & 0x300) !== 0) return null;
          if (keeper(m, p)) {
            if (m.u16(m.u32(t + 0x62c) + 6) >= 0xce) return null;
            if (m.i32(p + 0xc10) < 0xf) return null;
          }
        } else if (keeper(m, p)) return null;
        const v = (m.i32(p + 0xc10) - m.i32(p + 0xbe8) + m.i32(p + 0xc04)) | 0;
        return { score: v, step: set ? 'scale' : 'plain' };
      }
      case 11: case 14:
        if (keeper(m, p)) return null;
        return lineOrSpot(m, t, p);
      case 12:
        if (!setPieceTakers(m, t, 3)) return sideRun(m, t, p, mask, lowFlags, spot200);
        {
          const l = listed(far);
          if (l) return l;
        }
        if (keeper(m, p)) return null;
        return spot200();
      case 13:
        if (keeper(m, p)) return null;
        if (A.flag882Low(m, p, mask)) return { take: true };
        return lineOrSpot(m, t, p);
      case 15:
        if (keeper(m, p)) return { take: true };
        return spot200();
      default:
        return { score: draw(m, mt, 100, 0), step: 'plain' };
    }
  }

  // Kinds 2, 3 (and 12 with no takers set): a man whose role bits suit the
  // side is taken at once, else 200 less his distance from his point.
  function sideRun(m, t, p, mask, lowFlags, spot200) {
    if (keeper(m, p)) return null;
    if (lowFlags()) return { take: true };
    return spot200();
  }

  // Kinds 11, 13, 14: 1000 less the distance for a man who keeps his line
  // (008f3df0), else 200 less it.
  function lineOrSpot(m, t, p) {
    const f = A.flagWithLine(m, p, 0x882, 6);
    const d = spotDistance(m, p, m.u32(t + 0x62c));
    return { score: ((f ? 1000 : 200) - d) | 0, step: 'plain' };
  }

  const api = { pickRestartTaker };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMRestartTaker = api;
})(this);
