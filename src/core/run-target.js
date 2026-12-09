// A player's target point for the tick and the team's runner (P2-L5f, batch
// 4a). Ported from cm0304.exe 4.1.5 (the target, plan D3) and compared with
// it function by function (tools/match-oracle/groups_p2l5f.py). Addresses
// are 4.1.5 entry points; the 4.1.0 partner follows in brackets.
//
// 4.1.0 -> 4.1.5: 009260a0 and 00928c90 are the same code. 00927200 reads
// the manager's field +0x8c8 where 4.1.0 reads +0x8c4 (the manager record
// grew by four bytes before it, as in 00919f20).
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const B = node ? require('./ball.js') : root.CMBall;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const P = node ? require('./act-player.js') : root.CMActPlayer;
  const PS = node ? require('./person.js') : root.CMPerson;
  const PT = node ? require('./position-target.js') : root.CMPositionTarget;
  const { div } = C;

  // The original keeps a few values in stack locals and passes their
  // addresses on (to point_at, and from 00927200 to 009260a0). The port maps
  // them at fixed addresses outside the match memory in a view of memory,
  // so none of their bytes reach the heap or the globals.
  function withLocals(m, at, n) {
    const cells = new Int32Array(n);
    const slot = a => {
      const o = ((a >>> 0) - at) >>> 0;
      return o < 4 * n && (o & 3) === 0 ? o >> 2 : -1;
    };
    const mm = Object.create(m);
    mm.w32 = (a, v) => { const k = slot(a); if (k < 0) m.w32(a, v); else cells[k] = v | 0; };
    mm.i32 = a => { const k = slot(a); return k < 0 ? m.i32(a) : cells[k]; };
    mm.u32 = a => { const k = slot(a); return k < 0 ? m.u32(a) : cells[k] >>> 0; };
    return mm;
  }
  const POINT = 0xfffff300;        // x, y, height, tag of a ball point (009260a0)
  const TARGET = 0xfffff340;       // x, y of 00927200

  const b = v => (v ? 1 : 0);
  const half = v => div(v, 2);
  // the restart kinds (+0x8f4 / +0x8cc) of a set piece taken by the side
  const SET_PIECE = new Set([0x1c4, 0x19e, 0x19f, 0x190, 0x191]);

  // 009260a0 (00917400): the point (*outX, *outY) player `p` heads for this
  // tick. Worked out once per tick (+0xa95 set, the point kept at +0xa98 /
  // +0xa9c) from a reference point: the end or restart spot when the man he
  // marks (+0xac4) is about to take a set piece, the ball's landing point
  // when the ball is in the air, else the ball's point a little ahead in
  // time. The reference goes to the positioning of 00919f20 with the flag
  // +0xaa7 (the player's side is on the ball) and `own`.
  function targetPoint(m0, p, outX, outY, own) {
    if (m0.u8(p + 0xa95) === 0) {
      const m = withLocals(m0, POINT, 4);
      const lx = POINT, ly = POINT + 4;
      const out = { x: POINT, y: POINT + 4, h: POINT + 8, tag: POINT + 12 };
      let x = 0, y = 0;
      const setAa7 = v => m.w8(p + 0xaa7, v);
      P.watchTarget(m, p);
      const q = m.u32(p + 0xac4);
      const done = (() => {
        if (q === 0) return false;
        if (m.u32(q + 0x6c) === m.u32(p + 0x70) && m.u8(q + 0x9c0) !== 0) {
          // their taker at a set piece: our own end, on the goal line
          x = m.i32(p + 0x80);
          setAa7(0);
          y = m.u8(p + 0x5b) !== 0 ? 0 : m.i32(p + 0x78);
          return true;
        }
        if (m.u32(q + 0x6c) === m.u32(p + 0x70) && m.u8(q + 0x9c1) !== 0) {
          const mt = m.u32(p + 0x68);
          setAa7(0);
          x = half((m.i32(mt + 0x6d0) + m.i32(p + 0x80)) | 0);
          y = half((m.i32(mt + 0x6d4) + (m.u8(p + 0x5b) !== 0 ? 0 : m.i32(p + 0x78))) | 0);
          return true;
        }
        if (m.u32(q + 0x6c) === m.u32(p + 0x6c) && m.u8(q + 0x9c0) !== 0) {
          x = m.i32(p + 0x80);
          setAa7(1);
          y = m.u8(p + 0x5b) !== 0 ? m.i32(p + 0x78) : 0;
          return true;
        }
        if (m.u32(q + 0x6c) === m.u32(p + 0x6c) && m.u8(q + 0x9c1) !== 0) {
          const mt = m.u32(p + 0x68);
          setAa7(1);
          x = half((m.i32(mt + 0x6d0) + m.i32(p + 0x80)) | 0);
          y = half((m.i32(mt + 0x6d4) + (m.u8(p + 0x5b) !== 0 ? m.i32(p + 0x78) : 0)) | 0);
          return true;
        }
        if (m.u32(q + 0x6c) === m.u32(p + 0x6c) && A.winningBall(m, q)) {
          const mt = m.u32(p + 0x68);
          const old = m.u16(mt + 6) < 0xd1;
          x = old ? m.i32(mt + 0x6d0) : m.i32(q + 0x38);
          y = old ? m.i32(mt + 0x6d4) : m.i32(q + 0x3c);
          setAa7(1);
          return true;
        }
        return false;
      })();

      if (!done) {
        const mt = m.u32(p + 0x68);
        let ball = m.u32(mt + 0x68);
        if (A.managerInstruction(m, p, 0x400000, 0x2000000) && m.u8(p + 0xaa7) !== 0 &&
            m.u32(mt + 0x42410) !== 0 && m.i32(ball + 8) > m.i32(ball + 0x3f20)) {
          // the ball is in the air towards us: its landing point, inside the
          // pitch and not past the player's line (+0x48 / +0x84) towards the end
          x = m.i32(ball + 0x30);
          y = m.i32(ball + 0x34);
          setAa7(1);
          if (x < 0) x = 0;
          else if (x > m.i32(p + 0x7c)) x = m.i32(p + 0x7c);
          // +0x48 / +0x84 are read only on the paths that clamp to them: a
          // landing short of the line (+0x5b clear, y < 0) reads neither.
          if (m.u8(p + 0x5b) !== 0) {
            const a = m.i32(p + 0x48), c = m.i32(p + 0x84);
            if (y < (a > c ? a : c)) y = a > c ? a : c;
            else if (y > m.i32(p + 0x78)) y = m.i32(p + 0x78);
          } else if (y < 0) {
            y = 0;
          } else {
            const a = m.i32(p + 0x48), c = m.i32(p + 0x84);
            if (y > (a < c ? a : c)) y = a >= c ? c : a;
          }
        } else {
          // MATCH +0x1ec, +0x423e0 and +0xb0 are read only on the paths that
          // test them, as the original does.
          const pass = m.u32(mt + 0x42408);
          let aim = false;      // the pass of +0x42408 is the reference
          if (pass !== 0) {
            const e = m.i32(mt + 0x1ec);
            if (e > -1) {
              const d = m.i32(mt + 0x423e0);
              if (e < d && m.i32(pass + 0x34) <= e) aim = true;
              else if (d === -1) aim = true;
              else if (!(m.i32(pass + 0x34) > d) && ((e - 4) | 0) < d) aim = true;
            }
          }
          const now = () => m.i32(mt + 0xb0);
          // the tail of both pass cases: the player of our side on the ball
          // and our first player (+0x534) not well past the pass, with
          // +0x6dc under 100: the flag is set unless he is near his own end
          const tail = (field) => {
            const team = m.u32(p + 0x6c);
            const hd = m.u32(mt + 0x42410);
            if (hd === 0 || m.u32(hd + 0x6c) !== team) return;
            const k = m.u32(team + 0x534);
            if (k === 0) return;
            if (!(m.i32(k + 0x64) < ((m.i32(m.u32(mt + field) + 0x64) + 0x18) | 0))) return;
            if (m.i32(mt + 0x6dc) >= 0x64) return;
            if (!A.nearOwnEnd(m, p, y, 0x1c2)) setAa7(1);
          };
          if (aim) {
            const t34 = m.i32(pass + 0x34), t = (now() + 0x10) | 0;
            B.pointAt(m, ball, t34 < t ? t34 : t, out);
            const pass2 = m.u32(mt + 0x42408);
            const same = m.u32(pass2 + 0x6c) === m.u32(p + 0x6c);
            setAa7(b(same));
            x = m.i32(lx); y = m.i32(ly);
            if (!same) tail(0x42408);
          } else {
            const g = m.u32(mt + 0x423dc);
            let d = -1, nw = 0, ok = false;
            if (g !== 0) {
              d = m.i32(mt + 0x423e0);
              if (d > -1) {
                nw = now();
                if (d >= nw && d <= ((nw + 7) | 0)) {
                  const f = m.i32(mt + 0x1ec);
                  ok = f === -1 || (d < f && !(m.i32(g + 0x34) > d));
                }
              }
            }
            if (ok) {
              const t = (nw + 0x10) | 0;
              B.pointAt(m, ball, d < t ? d : t, out);
              const g2 = m.u32(mt + 0x423dc);
              const team = m.u32(p + 0x6c);
              x = m.i32(lx); y = m.i32(ly);
              let v;
              if (m.u32(g2 + 0x6c) === team) v = 1;
              else {
                const c = m.u32(mt + 0x42408);
                if (c !== 0 && m.u32(c + 0x6c) === team) {
                  if (A.nearFarEnd(m, p, y, 300)) v = 1;
                  else v = b(A.pastOf84(m, p, y) &&
                             (A.flag882Any(m, p, 0xf) === 0 || A.closingDistance(m, p) > 0xf));
                } else v = 0;
              }
              setAa7(v);
              if (v === 0) tail(0x423dc);
            } else {
              ball = m.u32(mt + 0x68);
              const t = (now() + 8) | 0, bt = m.i32(ball + 0xc);
              B.pointAt(m, ball, t > bt ? t : bt, out);
              x = m.i32(lx); y = m.i32(ly);
            }
          }
        }
      }
      PT.positionTarget(m, p, x, y, (p + 0xa98) >>> 0, (p + 0xa9c) >>> 0, m.u8(p + 0xaa7), own);
      m.w8(p + 0xa95, 1);
    }
    m0.w32(outX, m0.i32(p + 0xa98));
    m0.w32(outY, m0.i32(p + 0xa9c));
  }

  // 00927200 (00918460): whether player `p` becomes his team's runner
  // (+0x59c of the team): a player who is not on the ball side (+0xaa7),
  // not already busy (+0x894) and free of the hold bits 0x60 of +0x882 /
  // +0x884, with a forward role, who is far enough from his target point
  // (009260a0; the team's line +0x578 instead of its y for the deep roles),
  // or close to it at a set piece of his own side.
  function claimRun(m0, p) {
    if (m0.u8(p + 0xaa7) !== 0 || m0.i32(p + 0x894) !== 0) return;
    const team0 = m0.u32(p + 0x6c);
    const cur = m0.u32(team0 + 0x59c);
    if (cur === p) return;
    const f = m0.u16(p + 0x882);
    if (f & 0x60) return;
    if (m0.u8(p + 0x884) & 0x60) return;
    if ((f & 6) === 0 || (f & 0x700) === 0) {
      if (A.flag882Any(m0, p, 6) === 0 && A.flag882Wide(m0, p) === 0) return;
      if (cur !== 0 && A.flagWithLine(m0, cur, 0x882, 6) !== 0) return;
    }
    if (m0.i32(p + 0x890) !== 0 && A.flagWithLine(m0, p, 0x898, 6) !== 0) {
      m0.w32(team0 + 0x59c, p);
      return;
    }
    const m = withLocals(m0, TARGET, 2);
    m.w32(TARGET, 0); m.w32(TARGET + 4, 0);
    targetPoint(m, p, TARGET, TARGET + 4, 0);
    const x = m.i32(TARGET), y = m.i32(TARGET + 4);
    const claim = () => m.w32(m.u32(p + 0x6c) + 0x59c, p);
    let d = B.distanceBetween(x, (m.u8(p + 0x882) & 6) ? m.i32(m.u32(p + 0x6c) + 0x578) : y,
                              m.i32(p + 0x48), m.i32(p + 0x4c));
    if (m.i32(p + 0x890) !== 0) d = (d - 0x64) | 0;
    if (SET_PIECE.has(m.i32(p + 0x8f4))) {
      const mt = m.u32(p + 0x68);
      const now = m.i32(mt + 0xb0);
      if (((m.i32(p + 0x34) - now) | 0) <= ((now - m.i32(m.u32(mt + 0x68) + 4)) | 0)) {
        const yy = A.flag882Any(m, p, 6) !== 0 ? m.i32(m.u32(p + 0x6c) + 0x578) : y;
        const d2 = B.distanceBetween(x, yy, m.i32(p + 0x38), m.i32(p + 0x3c));
        d = (half(d2) + half(d)) | 0;
      }
    }
    if (A.ticksUntil(m, p) !== 0 && d > 0x96) { claim(); return; }
    if (d > 0x12c) { claim(); return; }
    if (m.u8(p + 0x9ba) === 0 && d > 0xc8) { claim(); return; }
    if (A.flagWithLine(m, p, 0x882, 6) !== 0) {
      const team = m.u32(p + 0x6c);
      if ((m.i32(m.u32(team + 0x444) + 0x8c8) < 3 || (m.u8(p + 0x883) & 2) !== 0) &&
          P.notInOwnEndBox(m, p)) {
        // The order is tested first; +0xac4 is read only when it is in the set.
        if (A.actionInSet(m.i32(p + 0x8f4))) {
          const q = m.u32(p + 0xac4);
          if (q !== 0 && m.u8(p + 0x906) === m.u8(q + 0x830) &&
              d >= 0x64 && m.u32(team + 0x59c) === 0) {
            m.w32(team + 0x59c, p);
            return;
          }
        }
      }
    }
    if (m.i32(p + 0x890) !== 0) return;
    if (A.flagWithLine(m, p, 0x882, 6) === 0) return;
    if (!SET_PIECE.has(m.i32(p + 0x8f4))) return;
    if (!P.xNotInOwnEndBox(m, p, m.i32(p + 0x38))) return;
    if (d < 0x96) return;
    claim();
  }

  // 00928c90 (00919ef0): the player's next decision `ticks` from now
  // (+0x9c8, +0x9cc cleared), then 00927200. Bit 0 of `how` first stops him
  // where he stands (place_at, 0090f700), bit 1 sets +0x40 to 0xff. The
  // match's held player (+0x1f8) keeps a later decision tick already set.
  function scheduleDecision(m, p, ticks, how) {
    const mt = m.u32(p + 0x68);
    if (m.u32(mt + 0x1f8) === p) {
      const now = m.i32(mt + 0xb0);
      const t = m.i32(p + 0x9c8);
      // (t - now - 1 cannot be 0 once t > now + 1: the original's third test is dead)
      if (t > ((now + 1) | 0) && m.u8(p + 0x9cc) === 0 && ((t - now - 1) | 0) !== 0) return;
    }
    if (how & 1) {
      PS.placeAt(m, p, m.i32(p + 0x48), m.i32(p + 0x4c), m.u16(p + 0x50));
      P.updateRunner(m, p);
    }
    if (how & 2) m.w8(p + 0x40, 0xff);
    m.w32(p + 0x9c8, (m.i32(m.u32(p + 0x68) + 0xb0) + ticks) | 0);
    m.w8(p + 0x9cc, 0);
    claimRun(m, p);
  }

  const api = { targetPoint, claimRun, scheduleDecision };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMRunTarget = api;
})(this);
