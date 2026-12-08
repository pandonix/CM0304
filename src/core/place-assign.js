// Putting players on places (P3-E2, the 4d subtrees): 00968300, the team
// selection's assignment by place rating (008f9510, selection-rating.js).
// Ported from cm0304.exe 4.1.5 (the target, plan D3) and compared with it
// (tools/match-oracle/groups_p3e2.py). 4.1.0 (0095be30) runs the same code.
//
// Thiscall on a MATCH_MANAGER g. Arguments, in the original's order:
//   list   the players (u32 each), n of them (u16, signed)
//   pos    u16 position flags per place
//   k1     places to fill (signed byte), k2 reserve places after them
//   out    u32 per place: the player put there (cleared first)
//   pos2   u16 second flags per place (allocated, zeroed, when null)
//   dutyA, dutyB  8 bytes per place, the rating's duty words (allocated,
//          zeroed, when null)
//   duty2  passed to every rating
// Every rating is 008f9510 of a player at place k: (pos[k], g +0x808,
// dutyA[k], dutyB[k], duty2, pos2[k]).
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const SR = node ? require('./selection-rating.js') : root.CMSelectionRating;

  const b8 = v => (v << 24) >> 24;
  const s16 = v => (v << 16) >> 16;

  // 005df5a0 with the zero flag: the game's calloc that retries.
  const calloc = (m, n) => { const p = m.malloc(n); m.fill(p, n, 0); return p; };

  // `list` is an accessor (j => player j): the recursion for the reserve
  // places passes a list in the original's own stack frame.
  function assign(m, g, list, n, pos, k1, k2, out, pos2, dutyA, dutyB, duty2) {
    k1 = b8(k1); k2 = b8(k2);
    const total = k1 + k2;
    let ownA = false, ownB = false, ownC = false;
    if (!dutyA) { dutyA = calloc(m, total << 3); ownA = true; }
    if (!dutyB) { dutyB = calloc(m, total << 3); ownB = true; }
    if (!pos2) { pos2 = calloc(m, total << 1); ownC = true; }
    const release = () => {
      if (ownB) m.free(dutyB);
      if (ownA) m.free(dutyA);
      if (ownC) m.free(pos2);
    };
    n = s16(n);
    if (n < 1) {
      m.fill(out, total * 4, 0);
      release();
      return 0;
    }
    const used = calloc(m, n);
    m.fill(out, total * 4, 0);
    if (k1 === 0 && k2 === 0) {
      m.free(used);
      release();
      return 0;
    }
    const rate = (p, k) => SR.rating(m, p, m.u16(pos + 2 * k), m.u32(g + 0x808),
      m.u32(dutyA + 8 * k), m.u32(dutyA + 8 * k + 4), m.u32(dutyB + 8 * k), m.u32(dutyB + 8 * k + 4),
      duty2, m.u16(pos2 + 2 * k));
    const ub = j => b8(m.u8(used + j));
    const slot = k => (out + 4 * k) >>> 0;
    let best = 0;          // the original keeps one "best" across the passes
    let q2 = 0;            // and the last replacement's index across rounds
    let crowd = 0;         // places holding a player more than once
    if (n < k1) {
      // fewer players than places: each free player takes the place he
      // rates best at where he beats the holder
      let placed = 0;
      for (let round = 0; b8(placed) < n && round < 10000;) {
        round++;
        for (let j = 0; j < n; j++) {
          if (m.u8(used + j) !== 0) continue;
          const p = list(j);
          let at = -1;
          for (let k = 0; k < k1; k++) {
            const r = rate(p, k);
            if (s16(at) !== -1 && r <= best) continue;
            const cur = m.u32(slot(k));
            if (cur !== 0 && rate(cur, k) >= r) continue;
            at = k;
            best = r;
          }
          if (s16(at) <= -1) continue;
          const b = slot(s16(at));
          if (m.u32(b) !== 0) {
            for (let q = 0; q < n; q++) {
              if (list(q) === m.u32(b)) {
                placed--;
                m.w8(used + q, 0);
              }
            }
          }
          m.w32(b, p);
          placed++;
          m.w8(used + j, 1);
        }
      }
    } else {
      // each place takes the best rated player (from the running best of
      // all places before it)
      let pick = 0;
      for (let k = 0; k < k1; k++) {
        let who = 0;
        for (let j = 0; j < n; j++) {
          const p = list(j);
          if (!p) continue;
          const r = rate(p, k);
          if (who === 0 || r > best) { best = r; who = p; pick = j; }
        }
        if (who !== 0) {
          const u = (b8(m.u8(used + s16(pick))) + 1) & 0xff;
          m.w8(used + s16(pick), u);
          if (b8(u) > 1) crowd = (crowd + 1) & 0xff;
        }
        m.w32(slot(k), who);
      }
      // players on more than one place give one up, where it costs least
      let loss = 10000;    // never reset in the original
      for (let round = 0; b8(crowd) > 0 && round < 10000;) {
        round++;
        let at = -1, from = -1;
        for (let j = 0; j < n; j++) {
          const p = list(j);
          let who = 0;
          for (let k = 0; k < k1; k++) {
            if (p === 0 || ub(j) <= 1) break;
            if (p !== m.u32(slot(k))) continue;
            const here = rate(p, k);
            let rep = 0, top = 0;
            for (let q = 0; q < n; q++) {
              const o = list(q);
              if (o === 0 || o === p) continue;
              const r = rate(o, k);
              if (rep !== 0 && r <= top) continue;
              if (r >= here && m.u8(used + q) !== 0) continue;
              top = r; rep = o; q2 = q;
            }
            if (who === 0 || ((here - top) | 0) < loss) {
              at = k; who = rep; from = q2; loss = (here - top) | 0;
            }
          }
          if (who !== 0) {
            const e = s16(from);
            const u = (b8(m.u8(used + e)) + 1) & 0xff;
            m.w8(used + e, u);
            if (b8(u) > 1) crowd = (crowd + 1) & 0xff;
            m.w32(slot(s16(at)), who);
            m.w8(used + j, m.u8(used + j) - 1);
            crowd = (crowd - 1) & 0xff;
          }
        }
      }
    }
    if (k2 !== 0) {
      // the reserve places from the players left, with this manager's
      // +0x808 carrying 0x200 meanwhile; the original does not move dutyA
      // and dutyB on to the reserve places
      const rest = [];
      for (let j = 0; j < n; j++) if (m.u8(used + j) === 0) rest.push(list(j));
      m.w32(g + 0x808, (m.u32(g + 0x808) | 0x200) >>> 0);
      assign(m, g, j => rest[j] >>> 0, s16(b8(rest.length)), (pos + 2 * k1) >>> 0, k2, 0, (out + 4 * k1) >>> 0,
        (pos2 + 2 * k1) >>> 0, dutyA, dutyB, duty2);
      m.w32(g + 0x808, (m.u32(g + 0x808) - 0x200) >>> 0);
    }
    let keep = false;
    {
      const f = m.u32(g + 0x808);
      if (f & 0x4000000) { m.w32(g + 0x808, (f - 0x4000000) >>> 0); keep = true; }
    }
    // swap two places' players while that helps
    for (let round = 0; ;) {
      let swapped = false;
      for (let k = 0; k < k1 && !swapped; k++) {
        const P = m.u32(slot(k));
        if (!P) continue;
        const pk = rate(P, k);
        for (let l = b8(k + 1); l < total && !swapped; l++) {
          const Q = m.u32(slot(l));
          if (!Q) continue;
          const qk = rate(Q, k);
          let swap;
          if (l >= k1) {
            swap = pk < qk;
          } else {
            const pl = rate(P, l), ql = rate(Q, l);
            const lo1 = Math.min(pk, ql), lo2 = Math.min(pl, qk);
            if (lo1 < lo2 && lo1 < 0) swap = true;
            else if (((pk + ql) | 0) >= ((qk + pl) | 0)) swap = false;
            else swap = lo1 <= lo2 || lo2 >= 0;
          }
          if (swap) {
            const a = m.u32(slot(l)), b = m.u32(slot(k));
            m.w32(slot(k), a);
            swapped = true;
            m.w32(slot(l), b);
          }
        }
      }
      round++;
      if (!swapped || round >= 100) break;
    }
    if (keep) m.w32(g + 0x808, (m.u32(g + 0x808) | 0x4000000) >>> 0);
    m.free(used);
    release();
    return 1;
  }

  // The original's entry: list is a u32 array in memory.
  function assignAt(m, g, list, n, pos, k1, k2, out, pos2, dutyA, dutyB, duty2) {
    return assign(m, g, j => m.u32((list + 4 * j) >>> 0), n, pos, k1, k2, out, pos2, dutyA, dutyB, duty2);
  }

  const api = { assign, assignAt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMPlaceAssign = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
