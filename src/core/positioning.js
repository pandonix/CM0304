// Where a player stands in his team's shape (P2-L3, batch 4a). Ported from
// cm0304.exe 4.1.5 (the target, plan D3) and compared with it function by
// function (tools/match-oracle/groups_p2l.py). Addresses are 4.1.5 entry
// points; the 4.1.0 partner follows in brackets.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const B = node ? require('./ball.js') : root.CMBall;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const P = node ? require('./act-player.js') : root.CMActPlayer;
  const U = node ? require('./unpack.js') : root.CMUnpack;
  const Q = node ? require('./query.js') : root.CMQuery;
  const QC = node ? require('./cached.js') : root.CMCached;
  const { div } = C;

  const DEBUG = 0x00ea5a8c;        // the original's abs() scratch global (4.1.0 00e907e4)
  const ROLE = 0x00eecbd0;         // the function's static PLAYER_TACTICS (a role record copy)
  const ROLE_INIT = 0x00eecc24;    // its first-use flag (bit 0)

  // 008bc900 (008bc720 in 4.1.0 naming of start.js): copy role record `i`
  // (record 0 past 10) of the player's manager's tactics into `dst`, all but
  // the vtable.
  function roleRecord(m, p, i, dst) {
    const t = m.u32(m.u32(p + 0x6c) + 0x444) + 0x8f0;
    const src = t + 0x30 + 0x52 * ((i & 0xff) > 10 ? 0 : i & 0xff);
    for (let k = 4; k <= 0x50; k++) m.w8(dst + k, m.u8(src + k));
  }

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  // ebp += min(max(ebp - 15, 0), 15)
  const pushUp = v => (v + clamp((v - 0xf) | 0, 0, 0xf)) | 0;

  // 00910860 (00905710): the point (*outX, *outY) where player `p` should
  // stand for the ball at (bx, by). The ball's place on a 20 x 30 grid of
  // the pitch (seen from his own end) picks cells of his role record (the
  // manager's tactics, or the role of the man he marks, +0x890), between
  // which the point is interpolated. While the match runs, the depth is
  // moved by the gap between the two defensive lines (+0x578 of the teams),
  // the manager's settings (+0x880 / +0x884 / +0x890, the d5c / d60 / d68
  // figures) and the player's instructions (+0xc6c / +0xc78); then it is
  // kept within 10 of the plain grid depth. `kickoff` (also set for the
  // restarts that use the other table) and `own` (ignore the marked man).
  // Afterwards the manager's +0x888 nudge, the back line's hold on a ball
  // near his own goal (008d1cb0), and for set pieces the post-cover moves
  // of the player at +0xac4.
  function formationPoint(m, p, bx, by, outX, outY, kickoff, own) {
    bx |= 0; by |= 0; kickoff &= 0xff; own &= 0xff;
    if ((m.u8(ROLE_INIT) & 1) === 0) {
      m.w32(ROLE_INIT, m.u32(ROLE_INIT) | 1);
      U.playerTacticsCtor(m, ROLE);
      // the _atexit registration has no effect on the match state
    }
    let held = 0;                                  // local_18
    const pending = A.restartPending(m, m.u32(p + 0x68), 1);
    let ax, ay;
    if (m.u8(p + 0x5b) === 0) {
      ax = (m.i32(p + 0x7c) - bx + 1) | 0;
      ay = (m.i32(p + 0x78) - by + 1) | 0;
    } else {
      ax = bx; ay = by;
    }
    let gx = div(Math.imul((div(m.i32(p + 0x7c), 100) + ax) | 0, 0x1e), (m.i32(p + 0x7c) + 1) | 0);
    const gy0 = div(Math.imul((div(m.i32(p + 0x78), 100) + ay) | 0, 0x28), (m.i32(p + 0x78) + 1) | 0);
    let gy = gy0;
    let mt = m.u32(p + 0x68);
    const team = () => m.u32(p + 0x6c);
    const mgr = () => m.u32(team() + 0x444);
    if (m.i32(mt + 0xb0) !== 0 && pending === 0) {
      let moved = false;                           // local_13
      const lines = () => {
        const d = (m.i32(team() + 0x578) - m.i32(m.u32(p + 0x70) + 0x578)) | 0;
        m.w32(DEBUG, d);
        return d < 1 ? -d | 0 : d;
      };
      let skip = kickoff !== 0 && m.u8(mgr() + 0x880) === 0;
      if (!skip) {
        if (lines() < 400) {
          const gap = lines();
          const v = (Math.imul(A.closingDistance(m, p), 0x1e) + gap + ay - 0x2bc) | 0;
          moved = true;
          gy = div(Math.imul(v, 0x28), m.i32(p + 0x78));
        } else if ((kickoff !== 0 && A.nearFarEnd(m, p, by, 300) !== 0) ||
                   m.u8(team() + 0x570) !== 0 || (m.u8(p + 0x882) & 0xf) === 0 ||
                   A.managerInstruction(m, p, 0x400000, 0x2000000) !== 0) {
          const v = (Math.imul((A.closingDistance(m, p) - 10) | 0, 0x1e) + ay) | 0;
          gy = div(Math.imul(v, 0x28), m.i32(p + 0x78));
        } else {
          const line = m.i32(team() + 0x578), y = m.i32(p + 0x4c);
          if (m.u8(p + 0x5b) !== 0) {
            if (line < y) { gy = (gy0 - div((y - line) | 0, 0x28)) | 0; moved = true; }
          } else if (line > y) { gy = (gy0 - div((line - y) | 0, 0x28)) | 0; moved = true; }
        }
      }
      if (kickoff === 0) {
        const g = mgr();
        if (m.u8(g + 0x880) !== 0 && A.shortOf84(m, p, by) !== 0) gy = clamp(gy, 0, 10);
        if ((m.u32(p + 0xc78) & 0x10000) === 0 && m.u8(g + 0x890) === 0 &&
            (QC.teamCompare(m, team(), 0, false) === 0 || m.i32(mgr() + 0x884) < 0xf)) {
          const d60 = m.i32(m.u32(m.u32(p + 0x70) + 0x444) + 0xd60);
          const gm = mgr();
          if (m.i32(gm + 0xd5c) < ((m.i32(gm + 0xd68) + d60) | 0)) {
            const k = () => { const g2 = mgr(); return div(Math.imul((m.i32(g2 + 0xd68) - m.i32(g2 + 0xd5c) + d60) | 0, 10), 0xf); };
            if (k() < 0) {
              held = 0;
            } else {
              let e;
              let go = true;
              if (k() > 0x14) { e = 0x14; held = e; } else { e = k(); held = e; if (e === 0) go = false; }
              if (go) {
                if ((m.i32(mgr() + 0x884) > 5 || QC.teamCompare(m, team(), 0, true) !== 0) && e >= 10) {
                  e = 10; held = 10;
                }
                const v = (gy - e) | 0;
                gy = v < 1 ? 0 : v;
              }
            }
          }
        }
        if (m.u8(mgr() + 0x880) === 0 && !moved && gy >= 5) {
          const f = m.u32(p + 0xc78);
          if ((f & 0x4000) !== 0 || (gy <= 0xf && (f & 0x2000) !== 0)) {
            gy = (gy + 10) | 0;
            if (gy >= 0x1e) gy = 0x1e;
          }
        }
      } else {
        const g = mgr();
        if (m.u8(g + 0x890) !== 0) gy = (gy + 0x14) | 0;
        else if ((m.u32(p + 0xc6c) & 0x20) !== 0) gy = pushUp(gy);
        else if (m.i32(g + 0x884) > 0x12) gy = pushUp(gy);
      }
      mt = m.u32(p + 0x68);
      if (m.u16(mt + 6) < 0xd1 && held === 0 && m.u8(p + 0xb28) !== 0 && kickoff !== 0 && gy >= 0x14) gy = 0x14;
    }
    if (m.u8(mt + 0x1fc) === 0 || kickoff !== 0) {
      gx = clamp(gx, 0, 0x14);
      gy = clamp(gy, 0, 0x1e);
    } else {
      gx = clamp(gx, 0, 0x14);
      gy = clamp(gy, 10, 0x14);
    }
    if (gy < ((gy0 - 10) | 0)) gy = (gy0 - 10) | 0;
    else if (gy > ((gy0 + 10) | 0)) gy = (gy0 + 10) | 0;

    let role;
    const mark = m.u32(p + 0x890);
    if (mark === 0 || own !== 0) {
      role = m.u8(p + 0x831);
    } else {
      const s = m.u8(mark + 0x8a6);
      if (s === 1 || s === 4 || s === 7) {
        role = m.u8(mark + 0x831);
      } else {
        const kind = m.i32(mt + 0x5ec4);
        A.dropLink(m, p);
        P.linkTaker(m, p, kind === 1 || kind === 9 ? 0x6000000 : 0x300, 0);
        const q = m.u32(p + 0x890);
        role = q === 0 ? m.u8(p + 0x831) : m.u8(q + 0x831);
      }
    }
    roleRecord(m, p, role, ROLE);

    const kx = gx - 5 > 0 ? gx - 5 : 0, fx = 10 - kx % 10, ix = div(kx, 10);
    const cx = ix + 1 < 0 ? 0 : ix + 1 < 3 ? ix + 1 : 2;
    const ky = gy - 5 > 0 ? gy - 5 : 0, fy = 10 - ky % 10, iy = div(ky, 10);
    const cy = iy + 1 < 0 ? 0 : iy + 1 < 4 ? iy + 1 : 3;
    const hi = (cy + cx * 4) * 2, lo = (iy + ix * 4) * 2;
    const Ta = k => m.u8(ROLE + 4 + k), Tb = k => m.u8(ROLE + 0x1c + k);
    const L = (m.i32(p + 0x7c) + 1) | 0, W = (m.i32(p + 0x78) + 1) | 0;
    let both;
    if (m.u32(m.u32(p + 0x68) + 0x5ed4) === 0) {
      both = kickoff === 0;
    } else {
      const side = m.u8(p + 0x5b) === 0 ? 0 : m.i32(p + 0x78);
      both = B.distanceBetween(bx, by, m.i32(p + 0x80), side) < 200 && kickoff === 0;
    }
    if (both) {
      m.w32(outX, div(Math.imul(div((Math.imul(Tb(hi) + Ta(hi), 10 - fx) + Math.imul(Tb(lo) + Ta(lo), fx)) | 0, 0x14), m.i32(p + 0x7c) + 1), 0x78));
      m.w32(outY, div(Math.imul(div((Math.imul(Tb(hi + 1) + Ta(hi + 1), 10 - fy) + Math.imul(Tb(lo + 1) + Ta(lo + 1), fy)) | 0, 0x14), m.i32(p + 0x78) + 1), 0x78));
    } else {
      let t;
      if (m.u8(p + 0x88a) === 0) {
        const T = kickoff !== 0 ? Tb : Ta;
        t = div((Math.imul(T(hi), 10 - fx) + Math.imul(T(lo), fx)) | 0, 10);
      } else {
        t = div((Math.imul(Tb(hi) + Ta(hi), 10 - fx) + Math.imul(Tb(lo) + Ta(lo), fx)) | 0, 0x14);
      }
      m.w32(outX, div(Math.imul(L, t), 0x78));
      const T = kickoff !== 0 ? Tb : Ta;
      m.w32(outY, div(Math.imul(W, div((Math.imul(T(hi + 1), 10 - fy) + Math.imul(T(lo + 1), fy)) | 0, 10)), 0x78));
    }
    if (kickoff === 0) {
      if (m.u8(mgr() + 0x880) !== 0 && m.u32(m.u32(p + 0x68) + 0x5ed4) === m.u32(p + 0x70)) {
        const f = m.u16(p + 0x888);
        let d = null;
        if ((f & 0x80) !== 0) d = 0x14;
        else if ((f & 0x100) !== 0) d = 10;
        else if ((f & 0x400) !== 0) d = -10;
        else if ((f & 0x800) !== 0) d = -0x14;
        if (d !== null) m.w32(outX, (m.i32(outX) + d) | 0);
      }
      if (gy >= 1 && gy <= 2 && (m.u8(p + 0x882) & 1) === 0 && Q.queryCB0(m, m.u32(p + 0x68)) !== 0) {
        const lim = (ay - 400) | 0, cur = m.i32(outY);
        m.w32(outY, lim > cur ? lim : cur);
      }
    }
    if (m.u8(p + 0x5b) === 0) {
      m.w32(outX, (m.i32(p + 0x7c) - m.i32(outX) + 1) | 0);
      m.w32(outY, (m.i32(p + 0x78) - m.i32(outY) + 1) | 0);
    }
    if (kickoff === 0 || gy <= 1) return;
    const f = m.u16(p + 0x886);
    if ((f & 0x60) === 0 || (m.u8(p + 0x883) & 7) === 0) return;
    const q = m.u32(p + 0xac4);
    if (q === 0 || P.notInOwnEndBox(m, q) === 0) return;
    const c = m.i32(p + 0x80), s = m.u8(p + 0x5b) === 0;
    const toward = s ? 1 : -1;
    m.w32(outX, (f & 0x100) !== 0 ? c + 0x28 * toward : (f & 0x200) !== 0 ? c : c - 0x28 * toward);
    const left = () => P.besidePost(m, q, m.i32(q + 0x48), 1);
    const right = () => P.besidePost(m, q, m.i32(q + 0x48), 0);
    let x0, step, bit;
    if (s) {
      if (left() !== 0) { step = 0x28; bit = 0x100; } else if (right() !== 0) { step = -0x28; bit = 0x400; } else return;
    } else if (left() === 0) {
      if (right() === 0) return;
      step = 0x28; bit = 0x400;
    } else { step = -0x28; bit = 0x100; }
    x0 = m.i32(outX);
    m.w32(outX, (x0 + step) | 0);
    if (A.flag882High(m, q, bit) === 0) return;
    m.w32(outX, (x0 + 2 * step) | 0);
  }

  const api = { formationPoint, roleRecord };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMPositioning = api;
})(this);
