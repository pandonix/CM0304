// A side's kick-off positions during the match (P3-E2, the 4d subtrees):
// 00961ea0 (4.1.0 00955b40, the same code), thiscall on a MATCH_TEAM.
// Ported from cm0304.exe 4.1.5 (the target, plan D3) and compared with it
// (tools/match-oracle/groups_p3e2.py). It is start.js kickoffPositions'
// sibling for a kick-off after a goal or the break: the players walk to
// their spots (008f5b80 / 008c8340) instead of being put there, and players
// off the pitch are left alone.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const ST = node ? require('./start.js') : root.CMStart;
  const PO = node ? require('./positioning.js') : root.CMPositioning;
  const Mv = node ? require('./movement.js') : root.CMMovement;
  const PA = node ? require('./pathing.js') : root.CMPathing;
  const SH = node ? require('./squad-helpers.js') : root.CMSquadHelpers;
  const { div } = C;

  const DEBUG = 0x00ea5a8c;      // the original's abs() scratch global
  const WEIGHT = 0x00dbf11c;     // the kick-off weight scratch global
  const NONE = -1000;

  // The original hands 00910860 the addresses of two stack locals; the
  // port gives it a view of memory in which they live outside the match
  // memory (nothing of them is written to the heap or the globals).
  const LOCALS = 0xfffff3c0;
  function withLocals(m) {
    const cells = new Int32Array(2);
    const slot = a => {
      const o = ((a >>> 0) - LOCALS) >>> 0;
      return o < 8 && (o & 3) === 0 ? o >> 2 : -1;
    };
    const mm = Object.create(m);
    mm.w32 = (a, v) => { const k = slot(a); if (k < 0) m.w32(a, v); else cells[k] = v | 0; };
    mm.i32 = a => { const k = slot(a); return k < 0 ? m.i32(a) : cells[k]; };
    mm.u32 = a => { const k = slot(a); return k < 0 ? m.u32(a) : cells[k] >>> 0; };
    return { mm, cells };
  }

  const abs = v => (v < 1 ? -v | 0 : v);

  // A draw in [0, n) from the MATCH's RANDOM shifted by `lo`; a set
  // logger (+0x427a8) is told the shifted value (0095e5a0, and the
  // original's inline 00982790 + logger pairs).
  function draw(m, match, n, lo) {
    const v = (R.randomBelow(m, match + R.MATCH_RANDOM, n) + lo) | 0;
    if (m.u32(match + R.MATCH_RANDOM_LOG) !== 0) {
      if (!m.hooks.randLog) throw new Error('random logger set but no hook installed');
      m.hooks.randLog(v);
    }
    return v;
  }
  // 0095e5a0 on the team: a value in [lo, hi) (bounds ordered).
  function teamRange(m, team, lo, hi) {
    if (hi < lo) { const t = hi; hi = lo; lo = t; }
    return draw(m, m.u32(team + 0x62c), (hi - lo) | 0, lo);
  }

  // A walk at about the player's pace (008c69b0 between pace - 20 and
  // pace, the second pace read first).
  function strollSpeed(m, p) {
    const hi = Mv.paceC(m, p);
    const lo = (Mv.paceC(m, p) - 0x14) | 0;
    return Mv.randRangeHundredths(m, p, lo, hi);
  }

  function restartPositions(m, team) {
    const match0 = m.u32(team + 0x62c);
    if (m.u8(match0 + 8) !== 0) return match0;
    const st = m.u32(match0 + 0x7c);
    const cx = m.i32(st + 0x10), cy = m.i32(st + 0x14);
    const match = () => m.u32(team + 0x62c);
    const { mm, cells } = withLocals(m);
    let best = 0, second = 0, bestW = 0, secondW = 0;
    let sx = NONE, sy = 0;
    const n = m.u8(team + 0x528);
    for (let k = 0; k < n; k++) {
      const p = m.u32(team + 0x4cc + 4 * k);
      if (m.u8(p + 0x8a6) !== 1) continue;
      const flip = m.u8(p + 0x5b);
      m.w32(p + 0x8f4, 0x192);
      const u = () => m.u16(p + 0x882);
      const kicking = team === m.u32(match() + 0x5eb4);
      PO.formationPoint(mm, p, cx, flip === 0 ? m.i32(p + 0x78) : 0, LOCALS, LOCALS + 4, 1, 0);
      let x = cells[0], y = cells[1];
      y = (u() & 1) === 0 ? div((cy + Math.imul(y, 2)) | 0, 3) : div((cy + Math.imul(y, 5)) | 0, 6);
      let up, near;
      const far = () => {
        const dx = abs((cx - x) | 0);
        m.w32(DEBUG, (cy - y) | 0);
        const dy = abs((cy - y) | 0);
        return ((Math.imul(dy, dy) + Math.imul(dx, dx)) | 0) >= 10000;
      };
      // close to the centre spot: a spot by the position's line and side
      // (sgn towards the side's own half); returns false for the 0x40 wide
      // players, who stand level with the spot instead
      const spot = sgn => {
        const f = u();
        if ((f & 0x40) && (f & 0x700)) {
          y = cy;
          x = x > cx ? cx + 100 : cx - 100;
          return false;
        }
        const dy = (f & 0x20) ? 0x32 : (f & 8) ? 0x96 : 100;
        if (ST.posFlag(m, p, 0x400)) { y = cy + sgn * dy; x = cx - sgn * 100; }
        else {
          const r = ST.posFlag(m, p, 0x100);
          y = cy + sgn * dy;
          x = r ? cx + sgn * 100 : cx;
        }
        return true;
      };
      if (kicking) {
        m.w32(DEBUG, (x - cx) | 0);
        up = team === m.u32(match() + 0x5ebc);
        const d = abs((x - cx) | 0);
        if (up) { const lim = d < 200 ? cy - 100 : cy; if (lim < y) y = lim; }
        else { const lim = d < 200 ? cy + 100 : cy; if (y < lim) y = lim; }
        x = (x + teamRange(m, team, -0x1e, 0x1e)) | 0;
        y = (y + teamRange(m, team, -0x1e, 0x1e)) | 0;
        near = !far();
        let clamp = true;
        if (near) clamp = spot(up ? -1 : 1);
        if (clamp) { if (up ? cy < y : y < cy) y = cy; }
        const w = ST.kickoffWeight(m.i16(p + 0x882));
        m.w32(WEIGHT, w);
        if ((m.u8(p + 0x882) & 1) === 0) {
          if (best === 0 || w > bestW) { second = best; secondW = bestW; bestW = w; best = p; }
          else if (second === 0 || w > secondW) { secondW = w; second = p; }
        }
      } else {
        x = div((cx + Math.imul(x, 4)) | 0, 5);
        x = (x + draw(m, match(), 0x3c, -0x1e)) | 0;
        y = (y + draw(m, match(), 0x3c, -0x1e)) | 0;
        up = team === m.u32(match() + 0x5ebc);
        if (up) { if (cy - 0x14 < y) y = cy - 0x14; } else if (y < cy + 0x14) y = cy + 0x14;
        if (!far()) spot(up ? -1 : 1);
      }
      const f = m.u16(p + 0x882);
      if ((f & 0x30) && (f & 0x880) && team !== m.u32(match() + 0x5eb4)) {
        x = div((cx + Math.imul(x, 9)) | 0, 10);
      }
      if (p !== m.u32(match() + 0x4269c)) {
        PA.runTo(m, p, x, y, strollSpeed(m, p), 0x4010);
      } else {
        sx = x; sy = y;
      }
      if (m.u8(p + 0x882) & 1) m.w32(match() + 0x423e8 + 4 * m.i8(p + 0x74), p);
    }
    if (team === m.u32(match() + 0x5eb4)) {
      if (sx > NONE) {
        let s = m.u32(match() + 0x4269c);
        if (s === best) {
          SH.planPathAt(m, best, cx, cy, Mv.paceC(m, best), 0x10, 0);
          s = 0;
        } else {
          PA.runTo(m, best, cx, cy, Mv.paceC(m, best), 0x10);
        }
        m.w32(match() + 0x42424, best);
        if (s === second) {
          SH.planPathAt(m, second, (cx - 0x14) | 0, cy, Mv.paceC(m, second), 0x10, 0);
        } else {
          PA.runTo(m, second, (cx - 0x14) | 0, cy, Mv.paceC(m, second), 0x10);
          if (s !== 0) SH.planPathAt(m, s, sx, sy, strollSpeed(m, s), 0x10, 0);
        }
      } else {
        PA.runTo(m, best, cx, cy, Mv.paceC(m, best), 0x10);
        PA.runTo(m, second, (cx - 0x14) | 0, cy, Mv.paceC(m, second), 0x10);
        const t = m.u32(match() + 0x42424);
        if (t === 0 || m.u8(t + 0x8a6) !== 1) m.w32(match() + 0x42424, best);
      }
    }
    if (sx > NONE) {
      const s = m.u32(match() + 0x4269c);
      SH.planPathAt(m, s, sx, sy, strollSpeed(m, s), 0x10, 0);
    }
    if (best) m.w16(best + 0x42, 0x10e);
    if (second) m.w16(second + 0x42, 0x5a);
    return second;
  }

  const api = { restartPositions };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMRestartKickoff = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
