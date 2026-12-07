// Offside judgement (P2-L3, batch 4a). Ported from cm0304.exe 4.1.5 (the
// target, plan D3) and compared with it function by function
// (tools/match-oracle/groups_p2l.py). Addresses are 4.1.5 entry points; the
// 4.1.0 partner follows in brackets.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const B = node ? require('./ball.js') : root.CMBall;
  const Mv = node ? require('./movement.js') : root.CMMovement;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const P = node ? require('./act-player.js') : root.CMActPlayer;
  const { i16, div } = C;

  const DEBUG = 0x00ea5a8c;   // the original's abs() scratch global (4.1.0 00e907e4)

  // The original passes the addresses of four stack locals to the ball's
  // point_at. The port gives the callee a view of memory in which four cells
  // at LOCALS live outside the match memory (so nothing of them is written to
  // the heap or the globals, as in the original).
  const LOCALS = 0xfffff000;
  function withLocals(m, f) {
    const cells = new DataView(new ArrayBuffer(16));
    const mine = a => (a >>> 0) >= LOCALS && (a >>> 0) < LOCALS + 16;
    const mm = Object.create(m);
    mm.w32 = (a, v) => (mine(a) ? cells.setInt32((a >>> 0) - LOCALS, v | 0, true) : m.w32(a, v));
    mm.i32 = a => (mine(a) ? cells.getInt32((a >>> 0) - LOCALS, true) : m.i32(a));
    mm.u32 = a => (mine(a) ? cells.getUint32((a >>> 0) - LOCALS, true) : m.u32(a));
    return f(mm, { x: LOCALS, y: LOCALS + 4, h: LOCALS + 8, tag: LOCALS + 12 });
  }

  const abs = v => (v < 1 ? -v | 0 : v);
  const goalY = (m, p) => (m.u8(p + 0x5b) !== 0 ? m.i32(p + 0x78) : 0);

  // 008cae40 (008c0f10): which player of `team` (if any) the official `p`
  // sees in an offside position. `p` is the referee (MATCH+0x70), one of the
  // linesmen (+0x78 or +0x74) or anybody else (a defender reading the line).
  // The line is the deeper of the ball spot (MATCH+0x6d4) and the defending
  // keeper (+0x52c of the other side), moved by a draw; with a ball, the
  // ball's flight (+0x34, +0x40) can move it further or end the test (0).
  // Each official gets the line wrong by up to 2 yards, more the further he
  // stands from it; the "anybody else" case adds a draw against each player
  // he does not face and, with `extra`, one more for the side. Players of
  // `team` (+0x4cc, count +0x528) other than `passer` are then tried in order;
  // the first one past the line far enough, or under the further conditions
  // (facing the ball, near the target, the second one found, ...) is
  // returned. `strict` (pass made) uses only the ones ahead of the passer.
  function offsidePlayer(m, p, team, passer, target, strict, ball, extra) {
    team >>>= 0; passer >>>= 0; target >>>= 0; ball >>>= 0;
    strict &= 0xff; extra &= 0xff;
    const mt = m.u32(p + 0x68);
    let r = R.randLogged(m, p, strict !== 0 ? 30 : 10);
    let localC = 0x96;
    const five = m.u32(mt + 0x5ebc);
    const otherOf = () => (five === m.u32(mt + 0x88) ? m.u32(mt + 0x8c) : m.u32(mt + 0x88));
    let line;
    if (team === five) {
      let v = m.i32(mt + 0x6d4);
      const ky = m.i32(m.u32(otherOf() + 0x52c) + 0x4c);
      if (ky > v) v = ky;
      const L = m.i32(p + 0x78);
      if (v > ((L - 200) | 0)) r = (r - div((L - v) | 0, 10) + 0x14) | 0;
      line = (v + r) | 0;
      if (ball !== 0) {
        const b40 = m.i32(ball + 0x40);
        if (b40 < ((line - 0x32) | 0)) return 0;
        let adj = 0;
        if (target !== 0 && m.i32(ball + 0x34) < line) adj = div((line - m.i32(ball + 0x34)) | 0, 3);
        if (b40 < ((line - 0x14) | 0)) adj = (adj + div((line - b40 - 0x14) | 0, 3)) | 0;
        line = (line + adj) | 0;
      }
    } else {
      let v = m.i32(mt + 0x6d4);
      const ky = m.i32(m.u32(five + 0x52c) + 0x4c);
      if (ky < v) v = ky;
      if (v < 200) r = (r - div(v, 10) + 0x14) | 0;
      line = (v - r) | 0;
      if (ball !== 0) {
        const b40 = m.i32(ball + 0x40);
        if (b40 > ((line + 0x32) | 0)) return 0;
        let adj = 0;
        if (target !== 0 && line < m.i32(ball + 0x34)) adj = div((m.i32(ball + 0x34) - line) | 0, 3);
        if (((line + 0x14) | 0) < b40) adj = (adj + div((b40 - line - 0x14) | 0, 3)) | 0;
        line = (line - adj) | 0;
      }
    }
    if (ball !== 0) {
      const d3 = Math.imul(B.distanceBetween(m.i32(ball + 0x58), m.i32(ball + 0x5c), m.i32(ball + 0x30),
        m.i32(ball + 0x34)), 3);
      if (d3 <= 0x96) localC = d3;
    }

    const ver = () => m.u16(mt + 6);
    // how far the official may misjudge the line
    const spread = () => {
      const y = m.i32(p + 0x4c), spot = m.i32(mt + 0x6d4);
      const a1 = abs((y - line) | 0);
      const a2 = abs((y - spot) | 0);
      const d3 = (spot - line) | 0;
      m.w32(DEBUG, d3);
      const a3 = abs(d3);
      return ver() < 0xdb ? (a3 + a2 + a1) | 0 : (div(a2, 5) + div(a3, 5) + a1) | 0;
    };
    const misjudge = s => (s === 0 ? 0 : div(R.randRangeLogged(m, p, -s | 0, s), 10));
    const clamp = e => (e > 0x14 ? 0x14 : e < -0x14 ? -0x14 : e);

    const ref = m.u32(mt + 0x70);
    let up;            // true: team attacks towards high y (it is MATCH+0x5ebc)
    let std = true;    // the officials' loop; false: anybody else's
    let err;
    if (p === ref) {
      if (team === five) return 0;
      up = false;
    } else if (p === m.u32(mt + 0x78)) {
      up = team === five;
    } else if (p === m.u32(mt + 0x74)) {
      if (team === otherOf()) return 0;
      up = true;
    } else {
      std = false;
      up = team === five;
    }
    if (std) {
      err = clamp(misjudge(spread()));
    } else {
      const p7 = extra !== 0 ? R.randLogged(m, p, team === m.u32(p + 0x6c) ? -0x1e : 0x1e) : 0;
      err = (misjudge(spread()) + p7) | 0;
      // the keeper of the side that defends this line
      const keeper = m.u32((up ? otherOf() : five) + 0x52c);
      if (p !== keeper) {
        if (A.facing(m, p, m.i32(keeper + 0x48), m.i32(keeper + 0x4c), 0x82, 0) === 0) {
          err = (err + R.randRangeLogged(m, p, -0x1e, 0x1e)) | 0;
        }
      }
      err = clamp(err);
    }

    const turnedAway = pl => i16(B.headingDifference(m, m.u16(pl + 0x58), m.u8(pl + 0x5b) !== 0 ? 0 : 0xb4)) > 0x6e;
    let found = 0;
    // the tests every candidate past the line goes on to; true: pl is the one
    const rest = (pl, d) => {
      if (m.i32(pl + 0x54) !== 0 && ball !== 0 &&
          i16(B.headingDifference(m, m.u16(pl + 0x58), m.u16(ball + 0x3eec))) < 0x4b &&
          Mv.distanceTo(m, pl, m.i32(ball + 0x30), m.i32(ball + 0x34), 1) < 400) return true;
      found++;
      if (found > 1) return true;
      if (pl === target) return true;
      if (strict === 0) {
        if (A.toGoal(m, pl, false) <= 0x96) return true;
        if (ball !== 0) {
          return withLocals(m, (mm, out) => {
            const t = B.nextBounceTick(mm, ball);
            B.pointAt(mm, ball, t, out);
            const x = mm.i32(out.x), y = mm.i32(out.y);
            const t2 = B.nextBounceTick(mm, ball);
            const v = (A.ballDistanceAt(mm, pl, x, y, t2) - div(Math.imul(d, d), 10)) | 0;
            if (v < localC && v < (Mv.distanceTo(mm, pl, x, y, 1) << 1)) return true;
            return v < 0x96 && Mv.distanceTo(mm, pl, x, y, 1) < 0x96;
          });
        }
        if (target !== 0) {
          return Mv.distanceTo(m, pl, m.i32(target + 0x80), goalY(m, target), 1) < 300 &&
            Mv.distanceTo(m, pl, m.i32(target + 0x48), m.i32(target + 0x4c), 1) < 300;
        }
        return false;
      }
      // ahead of the passer (towards the goal he attacks)
      const py = m.i32(passer + 0x4c), y = m.i32(pl + 0x4c);
      if (up ? !(py < y) : !(y < py)) return false;
      let dist = Mv.distanceTo(m, pl, m.i32(pl + 0x80), goalY(m, pl), 1);
      if (dist >= (((up ? y - py : py - y) | 0) + 100 | 0)) return false;
      const h1 = Mv.headingTo(m, pl, m.i32(pl + 0x80), goalY(m, pl));
      const h2 = Mv.headingTo(m, passer, m.i32(pl + 0x80), goalY(m, pl));
      const hd = B.headingDifference(m, h2, h1);
      const s = (d - 0x1e) | 0;
      const q = div(Math.imul(s, s < 1 ? 0 : s), 10);
      const turn = i16(hd - (q < 1 ? 0 : q));
      if (turn > 0x1e) {
        dist = (dist + turn * 4 - 0x78) | 0;
        if (dist >= 0xb4) return false;
      }
      if (dist < 0x78) return true;
      return Mv.distanceTo(m, pl, m.i32(passer + 0x48), m.i32(passer + 0x4c), 1) < ((d + 100) | 0);
    };

    const first = team + 0x4cc, end = first + m.u8(team + 0x528) * 4;
    for (let a = first; a < end; a += 4) {
      const pl = m.u32(a);
      if (m.u8(pl + 0x8a6) !== 1 || pl === passer) continue;
      if (A.shortOf84(m, pl, m.i32(pl + 0x4c)) !== 0) continue;
      if (m.i32(pl + 0x8f4) === 0x1df) continue;
      const y = m.i32(pl + 0x4c);
      if (std) {
        const d = up ? (y - line - err) | 0 : (line - y + err) | 0;
        if (d <= 0) continue;
        const away = turnedAway(pl);
        if (strict === 0 && d > 0x3c) return pl;
        if (ver() >= 0xdb && Mv.flag882(m, pl) !== 0 && d >= 0xf) return pl;
        if (strict === 0 && d > 0x1e && P.notInOwnEndBox(m, pl) === 0 && !away) return pl;
        if (d >= 10 && strict === 0 &&
            (A.nearFarEnd(m, pl, y, 300) !== 0 || (P.notInOwnEndBox(m, pl) === 0 && Mv.flag882(m, pl) !== 0)) &&
            !away) return pl;
        if (d <= 10 && away) continue;
        if (rest(pl, d)) return pl;
      } else {
        const rr = pl === p || A.facing(m, p, m.i32(pl + 0x48), y, 0x4b, 0) !== 0
          ? 0 : R.randRangeLogged(m, p, -0x1e, 0x1e);
        const d = up ? (y - line + rr + err) | 0 : (rr - y + line + err) | 0;
        if (strict === 0 && d > 0x3c) return pl;
        if (ver() >= 0xdb && Mv.flag882(m, pl) !== 0 && d >= 0xf) return pl;
        if (strict === 0 && d > 0x1e && P.notInOwnEndBox(m, pl) === 0) return pl;
        if (d >= 10 && strict === 0) {
          if (A.nearFarEnd(m, pl, y, 300) !== 0) return pl;
          if (P.notInOwnEndBox(m, pl) === 0 && Mv.flag882(m, pl) !== 0) return pl;
        }
        if (d > 0 && (d > 10 || !turnedAway(pl)) && rest(pl, d)) return pl;
      }
    }
    return 0;
  }

  const api = { offsidePlayer };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMOffside = api;
})(this);
