// Choice of a grid cell to move into (P2-L5a, batch 4a). Ported from
// cm0304.exe 4.1.5 (the target, plan D3) and compared with it function by
// function (tools/match-oracle/groups_p2l5a.py). Addresses are 4.1.5 entry
// points; the 4.1.0 partner follows in brackets.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const B = node ? require('./ball.js') : root.CMBall;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const G = node ? require('./geometry.js') : root.CMGeometry;
  const Pe = node ? require('./person.js') : root.CMPerson;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const P = node ? require('./act-player.js') : root.CMActPlayer;
  const { i16, div } = C;

  const DEBUG = 0x00ea5a8c;   // the original's abs() scratch global (4.1.0 00e907e4)

  // The original hands facing() the address of a stack local for the angle
  // it measures. The port gives it a view of memory in which that one cell
  // lives outside the match memory, so nothing of it reaches the heap.
  const LOCAL = 0xfffff000;

  const abs = v => (v > 0 ? v : -v | 0);
  const i8 = v => (v << 24) >> 24;

  // 00909a90 (008fef30): pick the best grid cell (MATCH+0x748, 12 x 18
  // cells of 0x68 bytes: own / other side counts, a tick, the cell's point)
  // around where the person `p` stands (or will stand at `tick`) and write
  // its point to *outX, *outY; with outScore, the winning score (0 if none).
  // Returns 1 when a cell was found. The neighbourhood is 3 x 3 cells, 5 x 5
  // with flag 4; each cell is scored from how far the person must turn,
  // crowding, the attacked end, a teammate (+0xac4), the ball, and the
  // options of `flags`:
  //   1 a view-turn malus, 2 forward progress and the ball's side,
  //   8 turning from +0x58, 0x10 close to the teammate, 0x20 near the ball,
  //   0x40 reachable before the ball (`reach`: a distance limit, -1 none),
  //   0x80 keep the current x when going forward, 0x100 any column,
  //   0x200 cells not visited lately, 0x400 not away from the run line,
  //   0x800 towards goal.
  // A far cell is pulled back to a third of the distance to the goal line;
  // a cell closer than 30 is pushed out to 30.
  function bestCell(m, p, outX, outY, outScore, flags, reach, tick) {
    outX >>>= 0; outY >>>= 0; outScore >>>= 0; flags >>>= 0; reach |= 0; tick |= 0;
    const mt = m.u32(p + 0x68);
    const fwd = () => m.u8(p + 0x5b) !== 0;
    const goalY = () => (fwd() ? m.i32(p + 0x78) : 0);     // the end the person attacks
    const backY = () => (fwd() ? 0 : m.i32(p + 0x78));
    const dbgAbs = v => { m.w32(DEBUG, v); return abs(v); };
    const farBox = (x, y) => A.farBox(m, p, x, y, 0xb4, 0xdc);
    const keeperY = () => m.i32(m.u32(m.u32(p + 0x70) + 0x52c) + 0x4c);

    let angle = 0;
    const mm = Object.create(m);
    mm.w16 = (a, v) => { if ((a >>> 0) === LOCAL) angle = v & 0xffff; else m.w16(a, v); };
    const facing = (x, y, w) => A.facing(mm, p, x, y, w, LOCAL);

    let bestD = 0;
    let found = false;
    let zone = 0;
    const roll = R.randLogged(m, p, (m.i32(p + 0xba8) + 2) | 0);
    let deep = false;
    P.refreshZones(m, mt);
    let best = m.u8(p + 0x8a1) === 0 ? 10 : 2;

    // a teammate on the ball far from the goal: which corner to run into
    if (m.u8(p + 0x8a1) === 0) {
      const q = m.u32(p + 0xac4);
      if (q !== 0 && q !== p && m.u32(q + 0x6c) === m.u32(p + 0x6c) &&
          dbgAbs((m.i32(mt + 0x6d4) - goalY()) | 0) > 400) {
        const f = m.u16(p + 0x886);
        const bx = () => m.i32(mt + 0x6d0), by = () => m.i32(mt + 0x6d4);
        if (f & 0x80) {
          if (fwd()) { if (bx() < m.i32(p + 0x80) && by() < ((m.i32(p + 0x4c) + 200) | 0)) zone = 1; }
          else if (bx() > m.i32(p + 0x80) && by() > ((m.i32(p + 0x4c) - 200) | 0)) zone = 2;
        } else if (f & 0x800) {
          if (fwd()) { if (bx() > m.i32(p + 0x80) && by() < ((m.i32(p + 0x4c) + 200) | 0)) zone = 4; }
          else if (bx() < m.i32(p + 0x80) && by() > ((m.i32(p + 0x4c) - 200) | 0)) zone = 8;
        }
      }
    }

    let x0, y0, cx0, cy0;
    if (tick === -1) {
      cx0 = m.i8(p + 0x8aa);
      x0 = m.i32(p + 0x48);
      y0 = m.i32(p + 0x4c);
      cy0 = m.i8(p + 0x8ab);
    } else {
      const v = Mv.positionValues(m, p, tick);
      x0 = v.x; y0 = v.y;
      cx0 = div(x0, m.i32(mt + 0x6e8));
      cx0 = cx0 < 0 ? 0 : cx0 > 11 ? 11 : cx0;
      cy0 = div(y0, m.i32(mt + 0x6ec));
      cy0 = cy0 < 0 ? 0 : cy0 > 17 ? 17 : cy0;
    }
    if (m.u8(p + 0x8a1) !== 0 && (fwd() ? cy0 >= 10 : cy0 <= 1)) deep = m.u8(p + 0x9c1) === 0;

    const wide = (flags & 4) !== 0;
    const r = wide ? 2 : 1;
    const xLo = (cx0 - r) | 0, xHi = (cx0 + r) | 0, yLo = (cy0 - r) | 0, yHi = (cy0 + r) | 0;

    // off the ball, outside the attacked box and pressed: run into the box
    let outside = false;
    if (m.u8(p + 0x9c1) === 0 && m.u8(p + 0x8a1) !== 0 && G.inAttackedBox(m, p, m.i32(p + 0x48), backY()) === 0) {
      if (m.u8(p + 0x9bb) === 0) Mv.pressure(m, p);
      if (m.i32(p + 0x8b0) !== 0 &&
          (farBox(x0, goalY()) === 0 || A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) === 0)) outside = true;
    }

    let turnDiv = 6;
    if (m.u8(p + 0x8a1) !== 0 && (flags & 2)) {
      if (facing(m.i32(p + 0x80), goalY(), 0x5a) === 0) turnDiv = (div(i16(angle), 5) - 3) | 0;
      if (deep) turnDiv = div(turnDiv, 2);
    }

    for (let cx = xLo; cx <= xHi; cx++) {
      if (cx < 0 || cx > 11) continue;
      for (let cy = yLo; cy <= yHi; cy++) {
        let keeperSpot = false, boxRun = false, nearer = false;
        if (cy < 0 || cy > 17) continue;
        const off = Math.imul(cx * 18 + cy, 0x68);
        const cell = (mt + off) >>> 0;
        if (cy === cy0 && cx === cx0 && !deep &&
            Mv.distanceTo(m, p, m.i32(cell + 0x750), m.i32(cell + 0x754), 1) < 0x32) continue;
        const any = flags & 0x100;
        if (any === 0 && dbgAbs((cx - cx0) | 0) > 1 && (fwd() ? cy <= cy0 : cy >= cy0)) continue;
        if ((flags & 0x200) && m.i32(cell + 0x74c) > ((m.i32(mt + 0xb0) - 0x10) | 0)) continue;
        let x = m.i32(cell + 0x750), y = m.i32(cell + 0x754);
        let score = 0;
        if (facing(x, y, 100) === 0) {
          const v = (i16(angle) - 0x32) | 0;
          score = zone === 0 && any === 0 ? div(v, -5) : div(v, -20);
        }
        // a teammate on the ball (+0xac4): do not cut across his line
        const q = m.u32(p + 0xac4);
        if (q !== 0 && q !== p && m.u8(q + 0x9c1) !== 0) {
          const qx = m.i32(q + 0x48), px = m.i32(p + 0x80);
          if ((qx > px && farBox(x, y) === 0 && (x > px || x > ((qx - 0x78) | 0))) ||
              (qx < px && farBox(x, y) === 0 && (x < px || x < ((qx + 0x78) | 0)))) score = (score - 10) | 0;
        }
        if (flags & 0x400) {
          const d = dbgAbs((x - m.i32(p + 0x80)) | 0);
          if (d > dbgAbs((m.i32(p + 0x48) - m.i32(p + 0x80)) | 0) && dbgAbs((x - m.i32(p + 0x80)) | 0) > 0x32) {
            if (cx !== cx0 || farBox(x, y) !== 0) continue;
          }
        }
        if (deep && cy === cy0 && cx === cx0) {
          keeperSpot = true;
          y = goalY();
        }
        if ((flags & 0x20) && B.distanceBetween(x, y, m.i32(mt + 0x6d0), m.i32(mt + 0x6d4)) > 0x78) continue;
        const reachable = flags & 0x40;
        if (reachable && reach > -1) {
          const h = div(reach, 2);
          if (Mv.distanceTo(m, p, x, y, 1) > (h >= 200 ? h : 200)) continue;
        }
        // crowding: own side's count (squared), the other side's below
        const side = m.i8(p + 0x74);
        const own = m.i8((mt + side + off + 0x748) >>> 0);
        const opp = m.i8((mt - side + off + 0x749) >>> 0);
        const twice = (own * 2) | 0;
        const sq = Math.imul(own, own);
        score = (score - (twice > sq ? twice : sq)) | 0;
        const head = Mv.headingTo(m, p, x, y);
        if (m.u8(p + 0x9c1) !== 0) {
          const hd = B.headingDifference(m, head, Mv.headingTo(m, p, m.i32(p + 0x80), goalY()));
          score = (score - div(i16(hd), 8)) | 0;
        }
        if (any !== 0 && zone === 0 && ((own + opp) | 0) < 2 && m.u32(p + 0xac4) !== 0) {
          // an empty cell the teammate on the ball sees, in passing range
          const d = Mv.distanceTo(m, m.u32(p + 0xac4), x, y, 1);
          if (d <= 100) continue;
          const lim = m.i32(p + 0x64) < 0xfa ? 0xfa : m.i32(p + 0x64);
          if (d >= lim) continue;
          if (A.facing(m, m.u32(p + 0xac4), x, y, 0xb4, 0) === 0) continue;
          score = (score + ((Math.imul((4 - opp) | 0, 5) - twice) | 0)) | 0;
        }
        if (opp === 0) score = (score + 5) | 0;
        else score = (score + (wide ? Math.imul(Math.imul(opp, opp), -5) : -Math.imul(opp, opp))) | 0;
        if (dbgAbs((y - goalY()) | 0) < dbgAbs((keeperY() - goalY()) | 0)) {
          score = (score + (wide ? 4 : 5)) | 0;
          nearer = true;
        }
        if (flags & 0x800) {
          const d = B.distanceBetween(x, y, m.i32(p + 0x80), goalY());
          const c = (A.toGoal(m, p, false) - d) | 0;
          score = (score + div(c, 10)) | 0;
          if (c > 0x32) score = (score + div((c + c - 0x64) | 0, 10)) | 0;
        }
        if (zone !== 0) {
          let bonus;
          if (zone & 1) bonus = (cx < cx0 || cx === 0) && cy > cy0;
          else if (zone & 4) bonus = (cx > cx0 || cx === 11) && cy > cy0;
          else if (zone & 2) bonus = (cx > cx0 || cx === 11) && cy < cy0;
          else bonus = (cx < cx0 || cx === 0) && cy < cy0;
          if (bonus) score = (score + 10) | 0;
        }
        if (outside && G.inAttackedBox(m, p, x, backY()) === 0) {
          score = (score + 4) | 0;
          boxRun = true;
          if ((m.u16(p + 0x882) & 0x880) || (m.u16(p + 0x884) & 0x880)) score = (score + 3) | 0;
        } else if (farBox(x, y) !== 0) {
          score = (score + 4) | 0;
        } else if (m.u32(mt + 0x5ebc) === m.u32(p + 0x6c) ? y > ((m.i32(p + 0x78) - 300) | 0) : y < 300) {
          score = (score + 2) | 0;
        } else if (G.inAttackedBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c)) !== 0) {
          score = (score - 4) | 0;
        }
        if ((flags & 0x80) && (fwd() ? y > y0 : y < y0)) {
          const d = (x - x0) | 0;
          if (dbgAbs(d) < 0x32) {
            score = (score + div((0x32 - dbgAbs(d)) << 1, 10)) | 0;
            x = x0;
          }
        }
        if (m.u8(p + 0x8a1) !== 0 && roll !== 0) {
          const k = i8(P.reachLanding(m, p, head, 0, 0, 0x3c));
          if (k === 0) {
            const d = i16(B.headingDifference(m, head, fwd() ? 0xb4 : 0));
            if (d < 0x2d) {
              if (farBox(m.i32(p + 0x80), y) !== 0 && P.notInOwnEndBox(m, p) !== 0) {
                score = (score + div((d * 2 + 0x5a) | 0, 9) - 10) | 0;
              }
            } else if (d < 0x5a) score = (score + div(d * 2, 9) - 10) | 0;
            else score = (score + 10) | 0;
          } else if (k === 1) score = (score - 5) | 0;
          else if (k === 2) score = (score - 15) | 0;
        }
        if (flags & 2) {
          const f = fwd();
          if (f ? cy > cy0 : cy < cy0) score = (score + 3) | 0;
          else if (cy === cy0 && (f ? y > y0 : y < y0)) score = (score - 1) | 0;
          else score = (score - 5) | 0;
          if (boxRun || keeperSpot) {
            const py = m.i32(p + 0x4c);
            if (m.u32(mt + 0x5ebc) === m.u32(p + 0x6c) ? py > ((m.i32(p + 0x78) - 300) | 0) : py < 300) {
              const px = m.i32(p + 0x80);
              if ((x0 > px && x > x0) || (x0 < px && x < x0)) {
                const a = Pe.angleTo(m, x, y, px, f ? m.i32(p + 0x78) : 0);
                const hd = B.headingDifference(m, fwd() ? 0 : 0xb4, a);
                score = (score - div(i16(hd), turnDiv)) | 0;
              }
            }
            if (dbgAbs((m.i32(p + 0x4c) - goalY()) | 0) >= dbgAbs((keeperY() - goalY()) | 0)) {
              const px = m.i32(p + 0x80);
              if ((x0 > px && x > ((x0 - 10) | 0)) || (x0 < px && x < ((x0 + 10) | 0))) score = (score + 3) | 0;
            }
          } else if (A.farBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c), 0xb4, 0xdc) !== 0) {
            const px = m.i32(p + 0x80);
            if (((x0 > px && ((x - 0x14) | 0) > x0) || (x0 < px && ((x + 0x14) | 0) < x0)) && deep) {
              score = (score - 10) | 0;
            }
          } else if (A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) !== 0) {
            const px = m.i32(p + 0x80);
            let back = false;
            if (x0 > px) {
              if (x > x0) { score = (score + div((x - x0) | 0, -10)) | 0; back = true; }
            } else if (x0 < px && x < x0) {
              score = (score + div((x0 - x) | 0, -10)) | 0; back = true;
            }
            if (back && deep) score = (score - 10) | 0;
          }
        }
        if (((score + 5) | 0) < best) continue;
        const n = P.cellsAhead(m, p, head);
        score = n !== 0 ? (score - div(Math.imul((n + 1) | 0, n), 2)) | 0 : (score + 5) | 0;
        if (flags & 8) {
          const hd = i16(B.headingDifference(m, m.u16(p + 0x58), Mv.headingTo(m, p, x, y)));
          if (hd > 0x2d) score = (score + div((hd - 0x2d) | 0, -20)) | 0;
        }
        if ((flags & 1) && A.viewTurn(m, p, x, y, m.i32(p + 0x80), goalY()) === 0) {
          score = (score + div((0x15 - m.i32(p + 0xc54)) | 0, -3)) | 0;
        }
        if ((flags & 0x10) && score > -1 && m.u32(p + 0xac4) !== 0) {
          const t = m.u32(p + 0xac4);
          const d = B.distanceBetween(m.i32(t + 0x48), m.i32(t + 0x4c), x, y);
          if (d < 0x96) score = (score + div(d, 10) - 15) | 0;
        }
        if (m.u8(p + 0x9c1) !== 0 && m.u8(p + 0x8a1) !== 0 &&
            A.farBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c), 0xb4, 0xdc) !== 0) {
          const a = Pe.angleTo(m, x, y, m.i32(p + 0x80), goalY());
          const hd = i16(B.headingDifference(m, fwd() ? 0 : 0xb4, a));
          if (hd > 0x2d) score = (score + div((hd - 0x2d) | 0, -3)) | 0;
        }
        // the tick by which the person must reach the cell before the ball
        const ballTick = () => {
          const db = B.distanceBetween(m.i32(mt + 0x6d0), m.i32(mt + 0x6d4), x, y);
          return (div(div(Math.imul(db, 8), 35), 10) + m.i32(mt + 0xb0) + 3) | 0;
        };
        const fits = () => x >= 0 && x <= m.i32(p + 0x7c) && y >= 0 && y <= m.i32(p + 0x78);
        if (score > best) {
          let d = B.distanceBetween(x0, y0, x, y);
          const lim = div(dbgAbs((y0 - goalY()) | 0), 3);
          if (d > lim) {
            const a = Pe.angleTo(m, m.i32(p + 0x48), m.i32(p + 0x4c), x, y);
            x = (B.spinDriftX(m, a, lim) + x0) | 0;
            y = (B.spinDriftY(m, a, lim) + y0) | 0;
            d = B.distanceBetween(x0, y0, x, y);
          }
          if (reachable && A.reachable(m, p, x, y, ballTick(), 0) === 0) {
            // too late for the ball: only on the near side of the keeper,
            // out of the box and out of the ball's two forward cones
            if (fwd() ? y < keeperY() : y > keeperY()) continue;
            if (farBox(x, y) !== 0) continue;
            const a = i16(Pe.angleTo(m, m.i32(mt + 0x6d0), m.i32(mt + 0x6d4), x, y));
            let s = 0;
            if (score > 0x14) {
              s = i16(div(Math.imul((score - 0x14) | 0, (score - 0x14) | 0), 2));
              if (s >= 0x28) s = 0x28;
            }
            if (a >= s + 0xe1 && a <= 0x13b - s) continue;
            if (a >= s + 0x2d && a <= 0x87 - s) continue;
          }
          if (d < 0x1e) {
            if (d === 0) continue;
            x = (x + div(Math.imul((x - x0) | 0, 0x1e), d)) | 0;
            y = (y + div(Math.imul((y - y0) | 0, 0x1e), d)) | 0;
          }
          if (fits()) {
            m.w32(outX, x);
            best = score;
            bestD = d;
            m.w32(outY, y);
            found = true;
          }
        } else if (found && score === best) {
          const d = B.distanceBetween(x0, y0, x, y);
          if (!(d < bestD || boxRun || nearer)) continue;
          if (d > div(dbgAbs((y0 - goalY()) | 0), 3)) continue;
          if (d < 0x1e) {
            if (d === 0) continue;
            x = (x + div(Math.imul((x - x0) | 0, 0x1e), d)) | 0;
            y = (y + div(Math.imul((y - y0) | 0, 0x1e), d)) | 0;
          }
          if (reachable && A.reachable(m, p, x, y, ballTick(), 0) === 0) continue;
          if (fits()) {
            m.w32(outX, x);
            best = score;
            bestD = d;
            m.w32(outY, y);
          }
        }
      }
    }
    if (outScore === 0) return found ? 1 : 0;
    if (!found) {
      m.w32(outScore, 0);
      return 0;
    }
    m.w32(outScore, best);
    return 1;
  }

  const api = { bestCell };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMOpenCell = api;
})(this);
