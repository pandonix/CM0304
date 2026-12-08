// 00920200 (4.1.0 009160f0) MATCH_PLAYER: the player on the ball passes if
// choose_pass (00912020) finds a pass worth making; otherwise he plays the
// ball away himself into the kick record at MATCH+0x15c (P3-B2, batch 4b).
//   - a keeper (+0x8af) kicks or throws it out (kind 0x6e, or 0x70 when
//     the out-ball goes back towards his own half's centre): a heading
//     searched over an arc for room near the touch lines, retried while
//     path_risk (008dca40) objects and draws are left;
//   - an outfield player clears it (kind 0x6b, 0x7d for a bad slice): the
//     heading with the best room inside an arc around his heading, the arc
//     widened step by step when nothing safe is found, then a skill-based
//     error on heading and length.
// Either way the person's own order is set from the record (+0x8cc) to
// last 100 ticks after his +0x9bc.
// Ported from cm0304.exe 4.1.5 (the target, plan D3); 4.1.0 is the same.
// Headings are 16-bit as in the original: sums wrap at 360 by testing the
// low word only.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const R = node ? require('./random.js') : root.CMRandom;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const B = node ? require('./ball.js') : root.CMBall;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const G = node ? require('./geometry.js') : root.CMGeometry;
  const Q = node ? require('./query.js') : root.CMQuery;
  const S = node ? require('./shared-leaves.js') : root.CMSharedLeaves;
  const PR = node ? require('./path-risk.js') : root.CMPathRisk;
  const PC = node ? require('./pass-choice.js') : root.CMPassChoice;

  const DEBUG = 0x00ea5a8c;     // the original's abs() scratch global
  const TEMP_A = 0x00dbf118;    // a scratch global the engine leaves a draw in
  const i16 = v => (v << 16) >> 16;
  const u16 = v => v & 0xffff;
  const div = (a, b) => {
    if ((b | 0) === 0) throw new RangeError('integer division by zero');
    if ((a | 0) === -0x80000000 && (b | 0) === -1) throw new RangeError('integer division overflow');
    return ((a | 0) / (b | 0)) | 0;
  };
  // abs() as the original does it: the signed difference goes to DEBUG.
  const absd = (m, v) => { m.w32(DEBUG, v | 0); return v > 0 ? v | 0 : -v | 0; };
  // A heading brought back into 0..359 by its low word.
  const wrap = v => {
    if (i16(v) < 0) v = (v + 0x168) | 0;
    if (i16(v) > 0x167) v = (v - 0x168) | 0;
    return v;
  };

  function passOrClear(m, p, arg) {
    const mt = () => m.u32(p + 0x68);
    const fl = () => m.u8(p + 0x5b) !== 0;
    const L = () => m.i32(p + 0x78);
    // Towards the goal the player attacks (y 0 when +0x5b is set).
    const goalHeading = () => Mv.headingTo(m, p, m.i32(p + 0x80), fl() ? 0 : L());
    const H = goalHeading();
    let cnt = R.randLogged(m, p, (m.i32(p + 0xb90) + 5) | 0);
    R.randLogged(m, p, (m.i32(p + 0xbe8) + 2) | 0);              // drawn and not used
    let lim = 4;
    let back = 0;
    if (PC.choosePass(m, p, (mt() + 0x15c) >>> 0, arg) & 0xff) return finish(m, p);
    const t = R.randLogged(m, p, (m.i32(p + (m.u8(p + 0x8af) ? 0xbe8 : 0xbbc)) + 2) | 0);
    m.w32(TEMP_A, t);
    if (t !== 0 && cnt < 1) cnt = 1;
    const rec = () => (mt() + 0x15c) >>> 0;
    const toward = () => (fl() ? 0 : 0xb4);
    // Halfway between the heading and the line along the pitch, +- spread.
    const midTurn = spread => {
      const h = Q.bisect(m, m.u16(p + 0x50), toward(), 0);
      return wrap((h + R.randRangeLogged(m, p, -spread, spread)) | 0);
    };
    const place = (h, d) => {
      m.w32(mt() + 0x160, (B.spinDriftX(m, h, d) + m.i32(p + 0x48)) | 0);
      m.w32(mt() + 0x164, (B.spinDriftY(m, h, d) + m.i32(p + 0x4c)) | 0);
      m.w32(mt() + 0x16c, Mv.distanceTo(m, p, m.i32(mt() + 0x160), m.i32(mt() + 0x164), 1));
    };

    if (m.u8(p + 0x8af)) {
      // The keeper.
      for (;;) {
        {
          const g = mt();
          const r = Mv.randRangeHundredths(m, p, -100, 0);
          m.w32(g + 0x180, (r + m.i32(g + 0x6dc)) | 0);
        }
        {
          let v = m.i32(mt() + 0x180);
          if (v < 0xc8) v = 0xc8; else if (v > 0x1f4) v = 0x1f4;
          m.w32(mt() + 0x180, v);
        }
        m.w32(mt() + 0x17c, R.randRangeLogged(m, p, 5, 0xf));
        m.w32(mt() + 0x168, R.randRangeLogged(m, p, 0x1e, 0x32));
        m.w32(mt() + 0x190, 0);
        m.w32(mt() + 0x15c, back ? 0x70 : 0x6e);
        m.w32(mt() + 0x16c, Mv.distanceTo(m, p, m.i32(mt() + 0x160), m.i32(mt() + 0x164), 1));
        m.w32(mt() + 0x184, 0);
        m.w8(mt() + 0x188, 0);
        m.w32(mt() + 0x18c, (m.i32(p + 0x9bc) + 0x64) | 0);
        let dist = Math.imul(div(R.randLogged(m, p, (m.i32(p + 0xbe8) + 2) | 0), 2), 10);
        dist = (dist + R.randRangeLogged(m, p, 0x3c, 0x78)) | 0;
        let h;                     // edi
        let len = dist;            // ebp at 0092086f
        if (i16(B.headingDifference(m, toward(), m.u16(p + 0x50))) < 0x78) {
          h = midTurn(0x14);
        } else {
          const ours = m.u32(mt() + 0x5ebc) === m.u32(p + 0x6c);
          const y = m.i32(p + 0x4c), c = m.i32(p + 0x84);
          let wide;                // 0092047e: turned towards the long axis
          if (ours ? y > c : y < c) wide = true;
          else {
            const f = m.u16(p + 0x882);
            if ((f & 0x40) && (f & 0x700)) wide = !(ours ? y < 0x12c : y > ((L() - 0x12c) | 0));
            else wide = false;
          }
          if (wide) {
            h = midTurn(0x3c);
            m.w32(mt() + 0x168, 0);
            {
              let v = m.i32(mt() + 0x17c);
              if (!(v < 6)) v = 6;
              m.w32(mt() + 0x17c, v);
            }
            back = 1;
          } else if (cnt !== 0) {
            // An arc around the heading, searched in tenths of its width
            // for the point 200 out with the most room.
            let w = Math.imul((R.randLogged(m, p, (m.i32(p + 0xbe8) + 2) | 0) + 0x12) | 0, 5);
            if (!(i16(w) < 0x12c)) w = 0x12c;
            const ww = i16(w);
            const half = div(ww, 2);
            const h50 = m.u16(p + 0x50);
            let lo = (h50 - half) | 0;
            if (i16(lo) < 0) lo = (lo + 0x168) | 0;
            let hi = (half + h50) | 0;
            if (i16(hi) > 0x167) hi = (hi - 0x168) | 0;
            const step = i16(div(ww, 10));
            let best = -1, bestScore = -1000;
            h = lo;
            let found = false;
            if (Q.inArc(lo, lo, hi)) {
              do {
                m.w32(mt() + 0x160, (B.spinDriftX(m, h, 0xc8) + m.i32(p + 0x48)) | 0);
                m.w32(mt() + 0x164, (B.spinDriftY(m, h, 0xc8) + m.i32(p + 0x4c)) | 0);
                const g = mt();
                const x = m.i32(g + 0x160);
                let score, rate = true;
                if (x < 0 || x > m.i32(p + 0x7c)) {
                  score = ((fl() ? m.i32(g + 0x164) : (L() - m.i32(g + 0x164)) | 0) + 0x64) | 0;
                } else {
                  const yy = m.i32(g + 0x164);
                  if (yy < 0 || yy > L()) {
                    if (PR.pathRisk(m, g, (g + 0x15c) >>> 0, p, 0x11) !== 0) rate = false;
                    else score = div(absd(m, (m.i32(mt() + 0x160) - m.i32(p + 0x80)) | 0), 4);
                  } else {
                    const gh = goalHeading();
                    score = i16(B.headingDifference(m, gh, h)) < 0x2d
                      ? R.randLogged(m, p, -200) : R.randLogged(m, p, -100);
                  }
                }
                if (rate && (i16(best) === -1 || score > bestScore)) { bestScore = score; best = h; }
                let s = step;
                if (((i16(h) + s) | 0) > 0x167) s = (s - 0x168) | 0;
                h = (h + s) | 0;
              } while (Q.inArc(h, lo, hi));
              if (bestScore >= 0 && i16(best) !== -1) { h = best; found = true; }
            }
            if (!found) h = midTurn(0x14);
          } else if (R.randLogged(m, p, 0xa) !== 0) {
            h = midTurn(0x14);
          } else {
            h = R.randLogged(m, p, 0x168);
            {
              let v = m.i32(mt() + 0x180);
              if (!(v < 0x64)) v = 0x64;
              m.w32(mt() + 0x180, v);
            }
            dist = 0x3c;
            len = dist;
            m.w32(mt() + 0x168, (m.i32(mt() + 0x6d8) + 0x32) | 0);
            m.w32(mt() + 0x17c, 0x12);
          }
        }
        // 009204eb: a poor +0x9bc spoils heading and length.
        if (m.i32(p + 0x9bc) < R.randRangeLogged(m, p, -500, 0xc8)) {
          h = (h + R.randRangeLogged(m, p, -0x32, 0x32)) | 0;
          h = wrap(h);
          len = (dist + R.randRangeLogged(m, p, -0x3c, 0x3c)) | 0;
          if (!(len > 0x14)) len = 0x14;
        } else {
          len = dist;
        }
        place(h, len);
        const c = cnt;
        cnt = (cnt - 1) | 0;
        if (c === 0) break;
        const g = mt();
        if (PR.pathRisk(m, g, (g + 0x15c) >>> 0, p, 0x1d) === 0) break;
      }
      return finish(m, p);
    }

    // An outfield player clears it.
    const sV = u16(m.i32(p + 0xc4c) > m.i32(p + 0xc50)
      ? (0x14 - m.u16(p + 0xc54)) : (m.u16(p + 0xc54) - 0x14));
    m.w32(mt() + 0x180, Mv.randRangeHundredths(m, p, 0x15e, 0x1f4));
    m.w32(mt() + 0x168, 0x1e);
    const t2 = R.randLogged(m, p, (m.i32(p + 0xbbc) + 2) | 0);
    m.w32(TEMP_A, t2);
    {
      const ours = m.u32(mt() + 0x5ebc) === m.u32(p + 0x6c);
      const y = m.i32(p + 0x4c);
      const deep = ours ? y < 0x12c : y > ((L() - 0x12c) | 0);
      if (deep && cnt !== 0 && t2 !== 0) {
        m.w32(mt() + 0x17c, 0x12);
      } else if (R.randLogged(m, p, (m.i32(p + 0xbd0) + 2) | 0) !== 0) {
        m.w32(mt() + 0x17c, R.randRangeLogged(m, p, 6, 0x12));
      } else {
        m.w32(mt() + 0x17c, R.randRangeLogged(m, p, 1, 6));
      }
    }
    m.w32(mt() + 0x190, 0);
    m.w32(mt() + 0x15c, 0x6b);
    m.w32(mt() + 0x184, R.randRangeLogged(m, p, -5, 5));
    m.w8(mt() + 0x188, 0);
    m.w32(mt() + 0x18c, (m.i32(p + 0x9bc) + 0x64) | 0);
    m.w32(mt() + 0x184, 0);
    m.w8(mt() + 0x188, 0);
    m.w32(mt() + 0x18c, (m.i32(p + 0x9bc) + 0x64) | 0);
    let dist = R.randRangeLogged(m, p, 0x12c, 0x1f4);
    {
      let q = div(m.i32(p + 0x9bc), 5);
      if (q < -200) q = -200; else if (q > 0xc8) q = 0xc8;
      dist = (dist + R.randLogged(m, p, q)) | 0;
      if (dist < 0x96) dist = 0x96; else if (dist > 0x258) dist = 0x258;
    }
    let h;                         // edi at 009211b2
    if (A.restartPending(m, mt(), 1) & 0xff) {
      h = Mv.headingTo(m, p, m.i32(p + 0x80), fl() ? L() : 0);
    } else if (cnt === 0) {
      h = Q.bisect(m, m.u16(p + 0x50), toward(), 0);
      h = wrap((h + R.randRangeLogged(m, p, -0x14, 0x14)) | 0);
    } else {
      h = searchClear(m, p, H, sV, dist, lim);
    }

    // 009211b2: turning away from the heading costs the player's +0x9bc
    // (unless the turn is to his stronger side within +0xbd0).
    {
      const h50 = m.u16(p + 0x50);
      const turn = turnTo(m, p, h50);
      if (!(m.u32(p + 0x9c4) & 0x100) && !m.u8(p + 0x8af)) {
        const c4c = m.i32(p + 0xc4c), c50 = m.i32(p + 0xc50), bd0 = m.i32(p + 0xbd0);
        if ((c50 < c4c || turn <= (-bd0 | 0)) && (c4c < c50 || turn >= bd0)) {
          const e = (0x14 - m.i32(p + 0xc54)) | 0;
          m.w32(p + 0x9bc, (m.i32(p + 0x9bc) - Math.imul(e, e)) | 0);
        }
      }
      const d = i16(B.headingDifference(m, h, h50));
      const v = (m.i32(p + 0x9bc) - Math.imul(d, 5)) | 0;
      if (v < R.randRangeLogged(m, p, -1000, 0xc8)) {
        const d2 = i16(B.headingDifference(m, h, m.u16(p + 0x50)));
        dist = (dist - R.randLogged(m, p, Math.imul(d2, 3))) | 0;
        if (dist < 0x96) dist = 0x96; else if (dist > 0x258) dist = 0x258;
        const ours = m.u32(mt() + 0x5ebc) === m.u32(p + 0x6c);
        const y = m.i32(p + 0x4c), x = m.i32(p + 0x48), cx = m.i32(p + 0x80);
        const inMouth = (ours ? y < 0x3c : y > ((L() - 0x3c) | 0)) && x > ((cx - 0x64) | 0) && x < ((cx + 0x64) | 0);
        if (!(inMouth && cnt !== 0)) {
          let w = (0xf - div(m.i32(p + 0x9bc), 0x28)) | 0;
          if (i16(w) < 0xa) w = 0xa; else if (i16(w) > 0x3c) w = 0x3c;
          w = i16(w);
          const r = R.randRangeLogged(m, p, -w | 0, w);
          const sr = i16(r);
          h = (h + r) | 0;
          if (absd(m, sr) >= 0x14) m.w32(mt() + 0x15c, 0x7d);
          h = wrap(h);
          if (sr === 0) {
            dist = (dist + R.randRangeLogged(m, p, -0x3c, 0x3c)) | 0;
            if (!(dist > 0x14)) dist = 0x14;
          } else {
            const a = i16(absd(m, sr));
            dist = (dist + R.randRangeLogged(m, p, Math.imul((-0x14 - a) | 0, 3), Math.imul((0x14 - a) | 0, 3))) | 0;
            if (!(dist > 0x14)) dist = 0x14;
            const g = mt();
            const r3 = R.randRangeLogged(m, p, -a | 0, a);
            m.w32(g + 0x17c, (m.i32(g + 0x17c) + r3) | 0);
            const g2 = mt();
            let v2 = m.i32(g2 + 0x17c);
            if (v2 < 2) v2 = 2; else if (v2 > 0x14) v2 = 0x14;
            m.w32(g2 + 0x17c, v2);
          }
        }
        const cap = (div(Math.imul(dist, 5), 12) + 0xfa) | 0;
        const g = mt();
        let v3 = m.i32(g + 0x180);
        if (cap < v3) v3 = cap;
        m.w32(g + 0x180, v3);
      }
    }
    place(h, dist);
    return finish(m, p);
  }

  // The signed turn (16 bits, -180..180) from heading h50 to the record's
  // target point.
  function turnTo(m, p, h50) {
    const mt = m.u32(p + 0x68);
    let c = (h50 - Mv.headingTo(m, p, m.i32(mt + 0x160), m.i32(mt + 0x164))) | 0;
    if (i16(c) < -0xb4) c = (c + 0x168) | 0;
    else if (i16(c) > 0xb4) c = (c - 0x168) | 0;
    return i16(c);
  }

  // 00920b25-009211b2: the clearance heading. The arc around the heading
  // is +-half of a width from the ball's speed (MATCH+0x6d8), the player's
  // +0xbd0 draw and the box he stands in, moved by sV; it is searched in
  // tenths for the target 'dist' out with the most room. Headings closer
  // than (7 - lim) * 30 to the goal heading H are skipped outside the
  // attacked box; a target must pass path_risk (at most lim). With no
  // target the search is repeated up to lim 6 from the same arc.
  function searchClear(m, p, H, sV, dist, lim) {
    const mt = () => m.u32(p + 0x68);
    const fl = () => m.u8(p + 0x5b) !== 0;
    const L = () => m.i32(p + 0x78);
    let w;
    {
      const g = mt();
      const s = m.u16(g + 0x6d8);
      const r = R.randLogged(m, p, (m.i32(p + 0xbd0) + 2) | 0);
      w = (Math.imul((r + 0x18) | 0, 5) + Math.imul(s, s)) | 0;
      if (!(i16(w) < 0xfa)) w = 0xfa;
      const y = m.i32(g + 0x6d4), x = m.i32(g + 0x6d0);
      let clamp = true;
      if (S.ownBox(m, p, x, y) & 0xff) {
        const k = m.i32(g + 0x6d8), e = m.i32(p + 0x344);
        const v = (div(Math.imul(Math.imul(e, k), k), 0x14) + 0xdc) | 0;
        w = i16(w);
        if (w <= v) {
          const k2 = m.i32(g + 0x6d8);
          w = (div(Math.imul(Math.imul(k2, k2), e), 0x14) + 0xdc) | 0;
        }
      } else if ((G.inAttackedBox(m, p, x, y) & 0xff) || (S.ownBox(m, p, m.i32(p + 0x80), y) & 0xff)) {
        if (!(i16(w) > 0x96)) { w = 0x96; clamp = false; }
      }
      if (clamp && !(i16(w) < 0x14a)) w = 0x14a;
    }
    const h50 = m.u16(p + 0x50);
    const half = div(i16(w), 2);
    let start = ((i16(sV) > 0 ? i16(sV) : 0) - half + h50) | 0;
    if (i16(start) < 0) start = (start + 0x168) | 0;
    let end = (half + (i16(sV) < 0 ? i16(sV) : 0) + h50) | 0;
    if (i16(end) > 0x167) end = (end - 0x168) | 0;
    let n;
    if (i16(end) > i16(start)) n = div((i16(end) - i16(start)) | 0, 10);
    else n = div((i16(end) - i16(start) + 0x168) | 0, 10);
    let last = (start + Math.imul(n, 10)) | 0;
    if (i16(last) > 0x167) last = (last - 0x168) | 0;
    const step = i16(n);
    for (;;) {
      let best = -1, bestScore = 0;
      let h = start;
      for (;;) {
        let rate = true;
        if (!(G.inAttackedBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c)) & 0xff)) {
          const d = i16(B.headingDifference(m, h, H));
          if (d < Math.imul((7 - lim) | 0, 0x1e)) rate = false;
        }
        if (rate) {
          m.w32(mt() + 0x160, (B.spinDriftX(m, h, dist) + m.i32(p + 0x48)) | 0);
          m.w32(mt() + 0x164, (B.spinDriftY(m, h, dist) + m.i32(p + 0x4c)) | 0);
          let score = room(m, p);
          const gh = Mv.headingTo(m, p, m.i32(p + 0x80), fl() ? 0 : L());
          if (i16(B.headingDifference(m, gh, h)) > 0x2d) {
            const turn = turnTo(m, p, m.u16(p + 0x50));
            if (!(m.u32(p + 0x9c4) & 0x100) && !m.u8(p + 0x8af)) {
              const c50 = m.i32(p + 0xc50), c4c = m.i32(p + 0xc4c);
              let add;
              if (c4c > c50) add = turn >= m.i32(p + 0xbd0);
              else if (turn > (-m.i32(p + 0xbd0) | 0)) add = false;
              else if (c4c < c50) add = true;
              else add = turn >= m.i32(p + 0xbd0);
              if (add) {
                const e = (0x14 - m.i32(p + 0xc54)) | 0;
                const c = Math.imul(e, e);
                let d = (mulhi(c, 0x77777777) - c) | 0;
                d >>= 3;
                score = (score + d + (d >>> 31)) | 0;
              }
            }
          }
          if (i16(best) === -1 || score > bestScore) {
            let flags = 0x1d;
            const gy = fl() ? 0 : L();
            if (B.distanceBetween(m.i32(p + 0x48), m.i32(p + 0x4c), m.i32(p + 0x80), gy) < 0x3c &&
                !(A.facing(m, p, m.i32(p + 0x80), fl() ? L() : 0, 0xb4, 0) & 0xff)) flags = 0x9d;
            const g = mt();
            const risk = PR.pathRisk(m, g, (g + 0x15c) >>> 0, p, flags);
            let keep = risk <= lim;
            if (keep && (G.inAttackedBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c)) & 0xff) && lim < 6) {
              const d = i16(B.headingDifference(m, h, H));
              if (d < (risk !== 0 ? 0x3c : 0x1e)) keep = false;
            }
            if (keep) { bestScore = score; best = h; }
          }
        }
        if (u16(h) === u16(last)) break;
        let s = step;
        if (((i16(h) + s) | 0) > 0x167) s = (s - 0x168) | 0;
        h = (h + s) | 0;
      }
      if (i16(best) > -1) return best;
      const ours = m.u32(mt() + 0x5ebc) === m.u32(p + 0x6c);
      const y = m.i32(p + 0x4c), x = m.i32(p + 0x48);
      const nearLine = ours ? y < 0x3c : y > ((L() - 0x3c) | 0);
      const cx = m.i32(p + 0x80);
      const inMouth = nearLine && x > ((cx - 0x64) | 0) && x < ((cx + 0x64) | 0);
      if (!inMouth && i16(B.headingDifference(m, m.u16(p + 0x50), H)) >= 0x2d) return m.u16(p + 0x50);
      if (lim >= 6) return m.u16(p + 0x50);
      lim++;
    }
  }

  // The room at the record's target point (MATCH+0x160/0x164): beyond a
  // touch line (100 in) or a goal line the distance left along the line,
  // otherwise how much nearer the goal it is than the player.
  function room(m, p) {
    const g = m.u32(p + 0x68);
    const fl = m.u8(p + 0x5b) !== 0;
    const L = m.i32(p + 0x78);
    const px = m.i32(p + 0x48);
    const x = m.i32(g + 0x160);
    if ((x < 0x64 || x > ((m.i32(p + 0x7c) - 0x64) | 0)) && x !== px) {
      const a = absd(m, (px - (x < 0x64 ? 0 : m.i32(p + 0x7c))) | 0);
      const b = absd(m, (px - m.i32(g + 0x160)) | 0);
      const py = m.i32(p + 0x4c);
      const yl = (py - div(Math.imul((py - m.i32(g + 0x164)) | 0, a), b)) | 0;
      let s = ((fl ? yl : (L - yl) | 0) + 0x64) | 0;
      if (yl < 0 || yl > m.i32(p + 0x78)) s = (s - absd(m, (py - (fl ? 0 : m.i32(p + 0x78))) | 0)) | 0;
      return s;
    }
    const y = m.i32(g + 0x164);
    const py = m.i32(p + 0x4c);
    if ((y < 0 || y > L) && y !== py) {
      const a = absd(m, (py - (y < 0 ? 0 : m.i32(p + 0x78))) | 0);
      const b = absd(m, (py - m.i32(g + 0x164)) | 0);
      const pxx = m.i32(p + 0x48);
      const xl = (pxx - div(Math.imul((pxx - m.i32(g + 0x160)) | 0, a), b)) | 0;
      const off = absd(m, (xl - m.i32(p + 0x80)) | 0);
      const s = div(off, 4);
      return (s - absd(m, (m.i32(p + 0x4c) - (fl ? 0 : m.i32(p + 0x78))) | 0)) | 0;
    }
    const gy = fl ? 0 : L;
    const cx = m.i32(p + 0x80);
    const d1 = B.distanceBetween(px, py, cx, gy);
    const d2 = B.distanceBetween(cx, gy, m.i32(g + 0x160), m.i32(g + 0x164));
    return (d2 - d1) | 0;
  }

  // High dword of the signed 64-bit product (imul with edx:eax).
  function mulhi(a, b) {
    return Number((BigInt(a | 0) * BigInt(b | 0)) >> 32n) | 0;
  }

  // The order taken from the record: no targets (+0x8bc..+0x8c4 -1),
  // kind +0x8cc, kept until +0x9bc + 100.
  function finish(m, p) {
    const g = m.u32(p + 0x68);
    m.w32(p + 0x8bc, -1);
    m.w32(p + 0x8c0, -1);
    m.w32(p + 0x8c4, -1);
    m.w32(p + 0x8d8, 0x10);
    m.w32(p + 0x8cc, m.i32(g + 0x15c));
    m.w32(p + 0x8c8, (m.i32(p + 0x9bc) + 0x64) | 0);
  }

  const api = { passOrClear };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMPassOrClear = api;
})(this);
