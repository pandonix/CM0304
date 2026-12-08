// Small player helpers of the kick code (P3-B, batch 4b; most are shared
// with 4a). Ported from cm0304.exe 4.1.5 (the target, plan D3) and compared
// with it function by function (tools/match-oracle/groups_p3b.py).
// Addresses are 4.1.5 entry points; the 4.1.0 partner follows in brackets.
// 4.1.0 and 4.1.5 run the same code here (only addresses moved).
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const Mv = node ? require('./movement.js') : root.CMMovement;
  const P = node ? require('./act-player.js') : root.CMActPlayer;
  const Q = node ? require('./query.js') : root.CMQuery;
  const { div } = C;

  const LAST_DRAW = 0x00dbf118;  // a draw the original leaves in a global (4.1.0 00da9e70)

  const i8 = v => (v << 24) >> 24;
  const i16 = v => (v << 16) >> 16;
  const half = v => div(v | 0, 2);
  const roll = (m, p, n) => R.randLogged(m, p, n | 0);
  const pos = v => (v > 0 ? v : 0);

  // 008f4100 (008e9a40): a draw below the signed byte +0x818.
  const rollByte818 = (m, p) => roll(m, p, i8(m.u8(p + 0x818)));

  // 00901b00 (008f7350): is the player's own spot a crossing position?
  const atCrossingPoint = (m, p) => P.crossingPoint(m, p, m.i32(p + 0x48), m.i32(p + 0x4c));

  // 008f4310 / 008f4320 (008e9c50 / 008e9c60): tests of the 64-bit
  // instruction word at +0xc68. The original returns the masked value in
  // edx:eax, so eax is always 0 and the answer is the high half (edx), which
  // these return.
  const instrHigh80 = (m, p) => m.u32(p + 0xc6c) & 0x80;
  const instrHigh800 = (m, p) => m.u32(p + 0xc6c) & 0x800;

  // 008f40a0 (008e99e0): a draw below +0xc10 + 2.
  const rollC10 = (m, p) => roll(m, p, (m.i32(p + 0xc10) + 2) | 0);

  // 005ac620 (005ab230) MATCH: is there a player at +0x423f8 with +0x8ad set?
  function holderFlag8ad(m, mt) {
    const q = m.u32(mt + 0x423f8);
    return q !== 0 && m.u8(q + 0x8ad) !== 0 ? 1 : 0;
  }

  // 008f9130 (008ee980): the pace figure 008c6280, less the shortfall of
  // +0xbec below 70 (nothing when it is above).
  function paceWithBec(m, p) {
    const d = (m.i32(p + 0xbec) - 0x46) | 0;
    const extra = d > 0 ? 0 : d;
    return (Mv.paceA(m, p) + extra) | 0;
  }

  // 008c99c0 (008bfa90): half of 70 less a tenth of +0xc0 above 1600 (at
  // most 10 off), plus half the pace figure 008c6300.
  function paceWithC0(m, p) {
    const e = div(Math.imul((m.i32(p + 0xc0) - 0x640) | 0, 10), 200);
    const s = e > 0 ? (0x46 - (e < 10 ? e : 10)) | 0 : 0x46;
    const b = Mv.paceB(m, p);
    return (half(s) + half(b)) | 0;
  }

  // 008f8ea0 (008ee6f0): team-mates within 120 of (x, y) that are not
  // down (+0x8f4 0x1df) and not out (+0x882 bit 0). The original walks the
  // list twice, so each counts double.
  function matesNear(m, p, x, y) {
    let n = 0;
    for (let pass = 0; pass < 2; pass++) {
      const t = m.u32(p + 0x6c);
      const cnt = m.i32(t + 0x568);
      const base = (t + 0x534) >>> 0;
      const end = (t + 0x534 + 4 * cnt) >>> 0;
      for (let a = base; a < end; a = (a + 4) >>> 0) {
        const q = m.u32(a);
        if (m.i32(q + 0x8f4) === 0x1df) continue;
        if (m.u8(q + 0x882) & 1) continue;
        if (Mv.distanceTo(m, q, x | 0, y | 0, 1) <= 0x78) n++;
      }
    }
    return n | 0;
  }

  // 008f85b0 (008ede60): a rating of the player, drawn on when `draw` (a
  // byte) is set. +0x9c4 bit 0x200: +0xc14 (drawn: half of it plus a draw
  // below half, or a draw below it); bit 0x80: +0xc10; +0x8af: +0xbe8 (as
  // for +0xc14); otherwise by the distance d: +0xbc4 up to 180, +0xc0c
  // beyond 220 and a blend between.
  function rating(m, p, d, draw) {
    d |= 0;
    draw &= 0xff;
    const f = m.u32(p + 0x9c4);
    let v;
    if (f & 0x200) {
      v = m.i32(p + 0xc14);
      if (!draw) return v;
      if (roll(m, p, v)) {
        const h = half(v);
        return (roll(m, p, h) + h) | 0;
      }
      return roll(m, p, v);
    }
    if (f & 0x80) {
      v = m.i32(p + 0xc10);
    } else if (m.u8(p + 0x8af)) {
      v = m.i32(p + 0xbe8);
      if (!draw) return v;
      if (roll(m, p, v)) {
        const r = roll(m, p, half(m.i32(p + 0xbe8)));
        return (half(m.i32(p + 0xbe8)) + r) | 0;
      }
      return roll(m, p, m.i32(p + 0xbe8));
    } else if (d <= 0xb4) {
      v = m.i32(p + 0xbc4);
    } else if (d <= 0xdc) {
      const k = div((d * 5 - 0x384) | 0, 2);
      const sum = (Math.imul(0x64 - k, m.i32(p + 0xbc4)) + Math.imul(m.i32(p + 0xc0c), k)) | 0;
      v = div(sum, 100);
    } else {
      v = m.i32(p + 0xc0c);
    }
    return draw ? roll(m, p, v) : v;
  }

  // 00909910 (008fedb0): a product of draws on the player's figures, with
  // the pressure (+0x8b0, worked out first if not yet, 00905270) three
  // times; then a draw below +0xb90 + 5 may cut it to a tenth near the
  // keeper and to a fifth away from the far end. A draw below 5000 is left
  // in a global.
  function driveFigure(m, p) {
    const base = () => pos((i8(m.u8(p + 0x818)) + m.i32(p + 0xba0) - 8) | 0);
    let a = roll(m, p, base());
    let v = Math.imul(roll(m, p, base()), a);
    let w = Math.imul(roll(m, p, m.i32(p + 0x348)), v);
    m.w32(LAST_DRAW, roll(m, p, 0x1388));
    if (roll(m, p, (m.i32(p + 0xbf4) + 2) | 0) !== 0 && (m.u32(p + 0xc6c) & 0x80)) w = (w + w) | 0;
    v = Math.imul(roll(m, p, (m.i32(p + 0xbec) + 2) | 0), w);
    w = Math.imul(roll(m, p, (m.i32(p + 0xbec) + 2) | 0), v);
    if (m.u8(p + 0x9bb) === 0) Mv.pressure(m, p);
    const pr = m.i32(p + 0x8b0);
    let r = (pr + w + pr * 2) | 0;
    if (roll(m, p, (m.i32(p + 0xb90) + 5) | 0) === 0) return r;
    const y = m.i32(p + 0x4c);
    const team = m.u32(p + 0x6c);
    const ky = m.i32(m.u32(team + 0x52c) + 0x4c);
    if (m.u8(p + 0x5b) ? ((y - 0x96) | 0) < ky : ((y + 0x96) | 0) > ky) r = div(r, 10);
    const own = m.u32(m.u32(p + 0x68) + 0x5ebc) === team;
    if (own ? y > ((m.i32(p + 0x78) - 0x1c2) | 0) : y < 0x1c2) return r;
    return div(r, 5);
  }

  // 00904050 (008f97c0): of the four corners beside the goal (the two
  // goal-side points 008c61e0 / 008c6200 at the attacked end, each on its
  // left or right), the one with the largest positive rating (+0xc4c for a
  // left corner, +0xc50 for a right one) the player faces and can reach on
  // the open side of the opponent's line player (MATCH +0x423ec - 4 *
  // side). Writes its x to *xOut (also on the way: the x of every
  // corner whose arc the heading is in) and 1 / 0 (left / right) to
  // *leftOut; returns 1, or 0 if none.
  function wrap360(v) {
    v = i16(v);
    if (v > 0x167) v = i16(v - 0x168);
    if (v < 0) v = i16(v + 0x168);
    return v;
  }
  function cornerChoice(m, p, xOut, leftOut) {
    const gy = m.u8(p + 0x5b) ? m.i32(p + 0x78) : 0;
    const hFar = Mv.headingTo(m, p, Mv.goalSideFar(m, p), gy);
    const hNear = Mv.headingTo(m, p, Mv.goalSideNear(m, p), gy);
    const flip = () => m.u8(p + 0x5b) !== 0;
    const lineX = () => m.i32(m.u32((m.u32(p + 0x68) + 4 * (0x108fb - i8(m.u8(p + 0x74)))) >>> 0) + 0x48);
    const heading = () => m.u16(p + 0x50);

    // One corner: `left` picks the arcs (0x118..10 or 100..0xbe with the
    // facing arc h-90..h-15) or (0x15e..0x50 or 0xaa..0x104 with h+15..h+90).
    // `ahead(v, ox)` true when the corner's x v lies past the line x ox.
    function corner(h, x, left) {
      const arcs = left ? [[0x118, 10], [100, 0xbe]] : [[0x15e, 0x50], [0xaa, 0x104]];
      if (!Q.inArc(h, arcs[0][0], arcs[0][1]) && !Q.inArc(h, arcs[1][0], arcs[1][1])) return -1;
      const lo = left ? wrap360(h - 0x5a) : wrap360(h + 0xf);
      const hi = left ? wrap360(h - 0xf) : wrap360(h + 0x5a);
      if (!Q.inArc(heading(), lo, hi)) return -1;
      const v = x();
      m.w32(xOut, v);
      const ox = lineX();
      // the rating is read only where it is returned (as the original does)
      const rate = () => (left ? m.i32(p + 0xc4c) : m.i32(p + 0xc50));
      // left with flip, or right without: beyond the line player towards
      // larger x; otherwise towards smaller x.
      const up = left === flip();
      if (up) {
        if (ox > v) return rate();
        if (ox === v) return -1;
        return v < m.i32(p + 0x48) ? rate() : -1;
      }
      if (ox < v) return rate();
      if (ox === v) return -1;
      return v > m.i32(p + 0x48) ? rate() : -1;
    }
    const far = () => Mv.goalSideFar(m, p), near = () => Mv.goalSideNear(m, p);
    const a = corner(hFar, far, true);
    const b = corner(hFar, far, false);
    const c = corner(hNear, near, true);
    const d = corner(hNear, near, false);
    const best = (v, o1, o2, o3) => v > 0 && v > o1 && v > o2 && v > o3;
    let x, left;
    if (best(a, b, c, d)) { x = far(); left = 1; }
    else if (best(b, a, c, d)) { x = far(); left = 0; }
    else if (best(c, a, b, d)) { x = near(); left = 1; }
    else if (best(d, a, b, c)) { x = near(); left = 0; }
    else return 0;
    m.w32(xOut, x);
    m.w8(leftOut, left);
    return 1;
  }

  const api = {
    rollByte818, atCrossingPoint, instrHigh80, instrHigh800, rollC10, holderFlag8ad,
    paceWithBec, paceWithC0, matesNear, rating, driveFigure, cornerChoice,
  };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMKickHelpers = api;
})(this);
