// Where a player heads for while the ball is elsewhere (P2-L5c, batch 4a).
// Ported from cm0304.exe 4.1.5 (the target, plan D3) and compared with it
// (tools/match-oracle/groups_p2l5c.py). Addresses are 4.1.5 entry points;
// the 4.1.0 partner follows in brackets.
//
// 4.1.5 differs from 4.1.0 in one place: the manager comparison of two
// tactics fields reads +0x8c4 < +0x8c8 (4.1.0: +0x8c0 < +0x8c4), the
// manager record having grown by four bytes before them.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const B = node ? require('./ball.js') : root.CMBall;
  const Mv = node ? require('./movement.js') : root.CMMovement;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const P = node ? require('./act-player.js') : root.CMActPlayer;
  const PS = node ? require('./person.js') : root.CMPerson;
  const Q = node ? require('./query.js') : root.CMQuery;
  const QC = node ? require('./cached.js') : root.CMCached;
  const PO = node ? require('./positioning.js') : root.CMPositioning;
  const { div, rem, mul } = C;

  const DEBUG = 0x00ea5a8c;   // the original's abs() scratch global (4.1.0 00e907e4)
  const SCRATCH_A = 0x00dbf118;   // two scratch globals the original leaves values in
  const SCRATCH_B = 0x00dbf11c;

  const abs = v => (v < 1 ? -v | 0 : v);
  const min = (a, b) => (b < a ? b : a);
  const max = (a, b) => (b > a ? b : a);
  const div4 = v => div(v, 4);

  // 00919f20 (0090eb30): the point (*outX, *outY) player `p` moves to for
  // the ball at (bx, by) while he is not on it. `kick` is set when the
  // ball is about to be played again (it is passed on to the formation
  // point, with `own`); bit 0 of +0x882 clear marks a player who is free to
  // roam, who also gets a random wobble and is kept inside the pitch.
  // The point starts from the formation point (positioning.js) and is then
  // pulled by the instructions (+0x882 / +0x886 / +0x888, +0xc6c, +0xc78),
  // the manager's settings, the two defensive lines (+0x578 of the teams),
  // the opposing keeper and the man he marks (+0xac4).
  function positionTarget(m, p, bx, by, outX, outY, kick, own) {
    bx |= 0; by |= 0; kick &= 0xff; own |= 0;
    const by0 = by;
    const X = () => m.i32(outX), Y = () => m.i32(outY);
    const setX = v => m.w32(outX, v), setY = v => m.w32(outY, v);
    const mt = m.u32(p + 0x68);
    const team = () => m.u32(p + 0x6c);
    const mgr = () => m.u32(team() + 0x444);
    const keeperY = () => m.i32(m.u32(m.u32(p + 0x70) + 0x530) + 0x4c);
    const theirLine = () => m.i32(m.u32(p + 0x70) + 0x578);
    const ourLine = () => m.i32(team() + 0x578);
    const flip = () => m.u8(p + 0x5b) !== 0;
    // the y of the far end (0 when +0x5b is set, else +0x78) and of the near end
    const yA = () => (flip() ? 0 : m.i32(p + 0x78));
    const yB = () => (flip() ? m.i32(p + 0x78) : 0);
    const f882 = () => m.u16(p + 0x882);
    const restart = () => A.restartPending(m, mt, 1);
    const roll = () => R.randLogged(m, p, (m.i32(p + 0xba4) + 10) | 0);
    const cd = () => A.closingDistance(m, p);
    const flag6 = () => A.flag882Any(m, p, 6);
    const formation = (x, y, k, o) => PO.formationPoint(m, p, x, y, outX, outY, k, o);
    const bit17 = () => (m.u32(mt + 0x6c8) & 0x20000) !== 0;
    const lines = () => A.managerInstruction(m, p, 0x400000, 0x2000000);
    const free = (m.u8(p + 0x882) & 1) === 0;
    let local19 = 0;

    // ---- a free player shortly after the restart: formation point, nudged ----
    if (free) {
      let roam = true;
      if (Q.queryC00(m, mt) === 0) {
        // each field read only once the tests before it pass (as the original)
        const h = m.u32(mt + 0x423f8);
        let ac4 = 0, m68 = 0;
        if ((h === 0 || m.u8(h + 0x8ad) === 0) &&
            ((ac4 = m.u32(p + 0xac4)) === 0 || (m.u8(ac4 + 0x882) & 1) === 0 ||
             A.nearOwnEnd(m, ac4, m.i32(ac4 + 0x4c), 300) === 0) &&
            (m68 = m.u32(mt + 0x68), m.i32(m68 + 8) <= m.i32(m68 + 0x3f20) ||
             m.u32(mt + 0x42410) === 0 || m.u32(mt + 0x42410) !== m.u32(mt + 0x42420) ||
             m.i32(mt + 0x118) !== 0x74 || m.i32(m68 + 4) <= ((m.i32(mt + 0xb0) - 8) | 0))) roam = false;
      }
      if (roam) {
        let v, h;
        if (kick === 0) {
          if (m.u16(mt + 6) < 0xd3 && (h = m.u32(mt + 0x423f8)) !== 0 && m.u8(h + 0x8ad) !== 0) {
            formation(m.i32(mt + 0x6d0), (div(m.i32(mt + 0x6d4), 2) + div(m.i32(p + 0x84), 2)) | 0, 1, 0);
          } else {
            formation(m.i32(mt + 0x6e0), m.i32(p + 0x84), 1, 0);
          }
          setX(div4((mul(X(), 3) + m.i32(p + 0x80)) | 0));
          const f = f882();
          if ((f & 6) === 0) {
            if ((f & 0x38) === 0) {
              setY(div(mul((mul(m.i32(p + 0x84), 3) + yA() + mul(Y(), 4)) | 0, 2), 16));
            } else {
              const w = div(mul((yA() + mul((m.i32(p + 0x84) + Y()) | 0, 3)) | 0, 2), 14);
              setY(w);
              const aa8 = m.u32(p + 0xaa8);
              if (aa8 !== 0) {
                const t = (m.i32(aa8 + 0x3c) + (flip() ? -20 : 20)) | 0;
                const d = (w - 60) | 0;
                setY(d > t ? d : min(t, (w + 60) | 0));
              }
            }
          } else {
            setY(div(mul((yA() + mul(m.i32(p + 0x84), 3) + mul(Y(), 2)) | 0, 2), 12));
          }
          if (!flip()) v = min(Y(), max(by, (m.i32(p + 0x78) - 0x15e) | 0));
          else v = max(Y(), min(by, 0x15e));
          setY(v);
        } else {
          if (((h = m.u32(mt + 0x423f8)) === 0 || m.u8(h + 0x8ad) === 0) && m.u16(mt + 6) < 0xda) {
            formation(m.i32(mt + 0x6e0), m.i32(p + 0x84), 1, 0);
          } else {
            formation(m.i32(mt + 0x6d0), (div(m.i32(mt + 0x6d4), 2) + div(m.i32(p + 0x84), 2)) | 0, 1, 0);
          }
          const f = f882();
          if ((f & 6) === 0) {
            if (((f & 0x30) === 0 || (f & 0x880) === 0) && (f & 0x38) === 0) {
              const w = (mul((yA() + mul(Y(), 3)) | 0, 3) + mul((yB() + mul(m.i32(p + 0x84), 2)) | 0, 2)) | 0;
              setY(div(w, 18));
            } else {
              setY(div((mul(yA(), 3) + mul(m.i32(p + 0x84), 5) + mul(Y(), 8)) | 0, 16));
            }
          } else {
            setY(div((mul(yA(), 3) + mul(m.i32(p + 0x84), 4) + mul(Y(), 7)) | 0, 14));
          }
          if ((f882() & 6) !== 0 && (f882() & 0x700) === 0 && m.u8(mgr() + 0x880) === 0) {
            const d = cd();
            setY((Y() + mul(flip() ? d : -d | 0, 2)) | 0);
          }
          if ((m.u8(p + 0x882) & 0xf) !== 0) {
            const y = Y();
            setY(flip() ? min(y, (m.i32(p + 0x4c) + 0x96) | 0) : max(y, (m.i32(p + 0x4c) - 0x96) | 0));
          }
          let skip = m.u16(mt + 6) < 0xd4 || (m.u8(p + 0x882) & 6) === 0;
          if (!skip) {
            const q = m.u32((mt + 0x423e8 + m.i8(p + 0x74) * 4) >>> 0);
            const sum = () => (m.i32(p + 0xbbc) + m.i32(p + 0xba8)) | 0;
            skip = q === 0 ||
              ((m.u32(q + 0xc6c) & 0x8000) === 0 &&
               ((m.u8(mgr() + 0x878) & 3) !== 0 ||
                ((A.instruction(m, p, 4, 2) === 0 || sum() < 0x29) &&
                 (A.instruction(m, p, 2, 1) === 0 || sum() < 0x3d))));
          }
          if (!skip) {
            const c = m.i32(mt + 0x6d0), x = X(), gx = m.i32(p + 0x80);
            if ((c > x && gx > c) || (x > c && c > gx)) setY(div((yA() + mul(Y(), 2)) | 0, 3));
          }
        }
        setX((X() + R.randRangeLogged(m, p, -20, 20)) | 0);
        setY((Y() + R.randRangeLogged(m, p, -20, 20)) | 0);
        return;
      }
    }

    // ---- the formation point for the ball (or the near end) -----------------
    if (kick !== 0 && m.u8(team() + 0x570) !== 0 && free) {
      const f = f882();
      if (((f & 2) === 0 && (f & 4) === 0) || (f & 0x700) === 0) {
        let keep = false;
        if (((f & 2) !== 0 || (f & 4) !== 0) && m.u8(mgr() + 0x890) === 0) {
          const d = (by - yB()) | 0;
          m.w32(DEBUG, d);
          if (abs(d) >= mul(cd(), 15)) keep = true;
        }
        if (!keep) by = yB();
      }
    }
    formation(bx, by, kick, own);

    if (kick !== 0) {
      const ac4 = m.u32(p + 0xac4);
      if (ac4 !== 0 && p !== ac4 && restart() === 0) {
        local19 = P.crossingPoint(m, ac4, m.i32(ac4 + 0x38), m.u8(ac4 + 0x5b) !== 0 ? m.i32(ac4 + 0x78) : 0) & 0xff;
        if (local19 !== 0) {
          if (A.nearFarEnd(m, ac4, m.i32(ac4 + 0x4c), 0x1c2) === 0 && m.u8(team() + 0x570) === 0) {
            local19 = 0;
          } else {
            local19 = 1;
            if (A.nearFarEnd(m, p, m.i32(p + 0x4c), 0x1c2) !== 0 ||
                (m.u16(mt + 6) > 0xd0 && A.pastOf84(m, p, m.i32(p + 0x4c)) !== 0 &&
                 (QC.hasFlag60(m, p) !== 0 || (m.u32(p + 0xc6c) & 0x20) !== 0))) {
              setX(div((X() + mul(m.i32(p + 0x80), 2)) | 0, 3));
              let v;
              if (!flip()) v = max((m.i32(p + 0x4c) - 300) | 0, 0x50);
              else v = min((m.i32(p + 0x4c) + 300) | 0, (m.i32(p + 0x78) - 0x50) | 0);
              setY(v);
            }
          }
        }
        const c6c20 = () => (m.u32(p + 0xc6c) & 0x20) === 0;
        if ((A.flagWithLine(m, p, 0x882, 0x38) !== 0 && A.nearFarEnd(m, p, by, 300) === 0 && local19 === 0 &&
             ((m.u8(p + 0xb28) !== 0 && A.nearFarEnd(m, p, by, 0x1c2) === 0) || c6c20())) ||
            (A.flagWithLine(m, p, 0x882, 0x38) !== 0 &&
             ((m.u8(p + 0xb28) !== 0 && A.nearFarEnd(m, p, by, 300) === 0) || c6c20()))) {
          const y = Y();
          const half = div((ourLine() + by) | 0, 2);
          if (!flip()) setY(max(y, min((half - 0x96) | 0, (y + 0x96) | 0)));
          else setY(min(y, max((y - 0x96) | 0, (half + 0x96) | 0)));
          if (restart() === 0) {
            const d = (by - m.i32(p + 0x84)) | 0;
            m.w32(DEBUG, d);
            if (abs(d) < 0x15e && m.u8(p + 0x9ba) === 0) {
              setX(((m.i32(p + 0x80) >> 1) + (X() >> 1)) | 0);
              const t = flip() ? max(ourLine(), m.i32(p + 0x84)) : min(ourLine(), m.i32(p + 0x84));
              setY((div4(mul(Y(), 3)) + div4(t)) | 0);
            }
          }
        }
      }
      if ((f882() & 6) !== 0 && (f882() & 0x700) === 0 && bit17()) {
        const g = mgr();
        if ((m.i32(g + 0x8c8) < m.i32(g + 0x8c4) && m.u8(mgr() + 0x890) === 0) || m.u8(mgr() + 0x880) !== 0) {
          const y = Y();
          setY(flip() ? min(y, (m.i32(p + 0x84) - 0x1e) | 0) : max(y, (m.i32(p + 0x84) + 0x1e) | 0));
        } else {
          let done = false;
          if (Q.queryDA0(m, mt) !== 0 && A.nearFarEnd(m, p, by, 0x1c2) !== 0) {
            const d = (X() - bx) | 0;
            m.w32(DEBUG, d);
            if (abs(d) < 200) {
              if (!flip()) setY(max((div((m.i32(p + 0x78) - by) | 0, 10) - 0xfa + Y()) | 0, by));
              else setY(min((Y() - div(by, 10) + 0xfa) | 0, by));
              done = true;
            }
          }
          if (!done) {
            const a = m.u32(p + 0xac4);
            if (a === 0 || a === p || P.notInOwnEndBox(m, a) === 0 ||
                (((m.u16(a + 0x882) & 0x800) === 0 || A.flag882Low(m, p, 0x800) === 0) &&
                 (m.i8(a + 0x882) >= 0 || A.flag882Low(m, p, 0x80) === 0))) {
              if (A.nearFarEnd(m, p, by, 300) !== 0) {
                const aa8 = m.u32(p + 0xaa8);
                if (aa8 === 0) {
                  setY(flip() ? max(Y(), (by - 200) | 0) : min(Y(), (by + 200) | 0));
                } else if (!flip()) {
                  setY(min(Y(), max((m.i32(aa8 + 0x4c) + 0x14) | 0, (by + 200) | 0)));
                } else {
                  setY(max(Y(), min((m.i32(aa8 + 0x4c) - 0x14) | 0, (by - 200) | 0)));
                }
              }
            } else {
              setY(flip() ? max(Y(), (m.i32(a + 0x4c) - 100) | 0) : min(Y(), (m.i32(a + 0x4c) + 100) | 0));
            }
          }
        }
      }
    }

    // ---- drift with the ball's spin, or go behind the end ---------------------
    if (free) {
      if (Q.queryDA0(m, mt) === 0) {
        const x = X();
        if (A.nearOwnEnd(m, p, Y(), 300) !== 0 && A.ownEndWide(m, p, bx, by) !== 0) {
          const c = m.i32(p + 0x80);
          if ((c < x && bx < c) || (x < c && c < bx)) setX((div(Mv.goalSideNear(m, p), 2) + div(X(), 2)) | 0);
        }
      }
    } else if (bit17() && Q.queryCE0(m, mt) === 0 && Q.queryDF0(m, mt) === 0 && Q.queryD50(m, mt) === 0) {
      if (kick === 0 || (A.nearOwnEnd(m, p, by, 300) !== 0 && m.u32(mt + 0x423f8) === 0)) {
        const hd = Mv.headingTo(m, p, bx, by);
        const ac4 = m.u32(p + 0xac4);
        if (ac4 === 0 || A.farCorner(m, ac4, m.i32(ac4 + 0x48), m.i32(ac4 + 0x4c)) === 0) {
          const d = div(Mv.distanceTo(m, p, bx, by, 1), 10);
          setX((X() + B.spinDriftX(m, hd, d)) | 0);
          setY((Y() + B.spinDriftY(m, hd, d)) | 0);
        } else {
          m.w32(SCRATCH_B, 0x19);
          const r = roll();
          if (r !== 0 && m.i32(p + 100) < 0xfa) {
            const v = (div(m.i32(p + 100), 5) - 0x19) | 0;
            m.w32(SCRATCH_B, v < 6 ? 5 : v);
          }
          setX((X() + B.spinDriftX(m, hd, div(m.i32(p + 100), m.i32(SCRATCH_B)))) | 0);
          setY((Y() + B.spinDriftY(m, hd, div(m.i32(p + 100), m.i32(SCRATCH_B)))) | 0);
          if (m.i32(p + 100) > 0xdc && roll() !== 0) {
            if (!flip()) setY(min(Y(), (m.i32(p + 0x78) - 0x14) | 0));
            else setY(Y() < 0x15 ? 0x14 : Y());
          }
        }
      } else {
        const hd = Mv.headingTo(m, p, m.i32(p + 0x80), yB());
        const d = div(mul(m.i32(p + 100), 0xf), 100);
        setX((X() + B.spinDriftX(m, hd, d)) | 0);
        setY((Y() + B.spinDriftY(m, hd, d)) | 0);
      }
      if (A.nearOwnEnd(m, p, by, 0x1c2) === 0) {
        let k = 200;
        if (A.shortOf84(m, p, by) !== 0 && m.u8(p + 0xaa7) === 0) k = 300;
        let g = mul((m.u8(p + 0xaa7) !== 0 ? 4 : 0) + 0x12, 10);
        if (!flip()) {
          let t = min(Y(), (ourLine() + k) | 0);
          setY(t);
          t = max(t, (k + 100 + by) | 0);
          setY(t);
          m.w32(SCRATCH_B, g);
          if (A.nearFarEnd(m, p, by, 0x1c2) === 0) { g = (g - 100) | 0; m.w32(SCRATCH_B, g); }
          setY(max((m.i32(p + 0x78) - g) | 0, Y()));
        } else {
          let t = max(Y(), (ourLine() - k) | 0);
          setY(t);
          t = min(t, (by - k - 100) | 0);
          setY(t);
          m.w32(SCRATCH_B, g);
          if (A.nearFarEnd(m, p, by, 0x1c2) === 0) { g = (g - 100) | 0; m.w32(SCRATCH_B, g); }
          setY(min(Y(), g));
        }
      }
    } else if (Q.queryCE0(m, mt) !== 0 && kick === 0) {
      const k = max(m.i32(p + 0xba4), 1);
      const ball = Mv.match78(m, p);
      if (rem(m.i32((ball + 0xa0) >>> 0), 5) < rem(bx, k)) {
        const hd = PS.angleTo(m, m.i32(p + 0x80), Mv.behindEndY(m, p), bx, by);
        const depth = m.i32(mt + 0xa0da0);
        setX((B.spinDriftX(m, hd, depth) + m.i32(p + 0x80)) | 0);
        const dy = B.spinDriftY(m, hd, depth);
        const v = (Mv.behindEndY(m, p) + dy) | 0;
        setY(v < 0 ? 0 : min(v, m.i32(p + 0x78)));
        return;
      }
    }

    // ---- depth bands from the closing-down distance -------------------------
    let l14;
    if (m.u8(mgr() + 0x890) === 0) {
      l14 = m.u8(mgr() + 0x880) === 0 ? (mul(cd(), 2) + 0x1e) | 0 : (cd() + 0x1e) | 0;
    } else {
      l14 = (mul(cd(), 2) + 0x3c) | 0;
    }
    const l14x3 = mul(l14, 3);
    const wide = (m.u32(p + 0xc78) & 0x10000) !== 0;
    let l18 = (!wide || ((l14x3 + 0x14) | 0) > 199) ? (l14x3 + 0x14) | 0 : 200;
    let lc = (mul(l14, 2) + l18) | 0;
    let l10 = (mul(l14, 2) + lc) | 0;
    const r0 = roll();
    let p7;
    if (restart() === 0 && r0 === 0) {
      p7 = wide ? 0x3c : 0x78;
    } else if (!wide) {
      p7 = 0x78;
      if (bx < 200) p7 = (div(mul((200 - bx) | 0, 3), 10) + 0x78) | 0;
      else if (((m.i32(p + 0x7c) - 200) | 0) < bx) p7 = (div(mul((bx - m.i32(p + 0x7c) + 200) | 0, 3), 10) + 0x78) | 0;
    } else {
      p7 = 0x3c;
      let q = null;
      if (bx < 200) q = -bx | 0;
      else if (bx > ((m.i32(p + 0x7c) - 200) | 0)) q = (bx - m.i32(p + 0x7c)) | 0;
      if (q !== null) p7 = (div(mul((q + 200) | 0, 3), 10) + 0x3c) | 0;
    }
    if (restart() !== 0) {
      l18 = (l18 - 0x50) | 0;
      lc = (lc - 0x50) | 0;
      l10 = (l10 - 0x50) | 0;
    }
    const band = () => (flag6() === 0 ? ((m.u8(p + 0x882) & 0x38) === 0 ? l10 : lc) : l18);
    // A draw that also picks the band: without bits 6 the band (l10 or lc)
    // replaces l18 for good. The original draws in each arm of its +0x882
    // test; the draw does not touch +0x882, so one draw here is the same.
    const bandRoll = () => {
      if (flag6() === 0) {
        const r = roll();
        l18 = (m.u8(p + 0x882) & 0x38) === 0 ? l10 : lc;
        return r;
      }
      return roll();
    };
    // +0x882 first: the original reads +0xb28 / +0xc6c only when it has bits 0x38.
    const marking = () => (m.u8(p + 0x882) & 0x38) !== 0 &&
      ((m.u8(p + 0xb28) !== 0 && A.shortOf84(m, p, m.i32(p + 0x4c)) !== 0) ||
       (m.u32(p + 0xc6c) & 0x20) === 0) &&
      m.u32(mt + 0x5ec0) === 0 && lines() === 0;
    // between the two defensive lines (+0x886 bits 0x10 / 8 / else)
    const betweenLines = () => {
      if (m.u8(team() + 0x570) !== 0 || local19 !== 0 || A.nearFarEnd(m, p, by, 300) !== 0) return;
      const f6 = m.u16(p + 0x886);
      let a, o, mid;
      if ((f6 & 0x20) === 0 &&
          ((m.u8(p + 0x882) & 0x38) === 0 || (m.u32(p + 0xc6c) & 0x20) === 0 ||
           A.nearFarEnd(m, p, by, 0x1c2) === 0 ||
           ((m.u16(mt + 6) < 0xd1 || A.managerInstruction(m, p, 0x40000, 0x400000) !== 0) && m.u8(p + 0xb28) !== 0))) {
        if ((f6 & 0x10) === 0) {
          if ((f6 & 8) === 0) return;
          a = ourLine(); o = theirLine();
          mid = div4((o + mul(a, 3)) | 0);
        } else {
          a = ourLine(); o = theirLine();
          mid = div((a + o) | 0, 2);
        }
      } else {
        o = theirLine(); a = ourLine();
        mid = div4((a + mul(o, 3)) | 0);
      }
      const d = (a - o) | 0;
      m.w32(DEBUG, d);
      const w = div(abs(d), 5);
      const y = Y();
      if (y < ((mid - w) | 0)) setY((mid - w) | 0);
      else setY(min(y, (w + mid) | 0));
    };
    // the closing-down test before the last pull towards the own line
    const pressing = () => {
      const tm = team();
      if (m.u32(tm + 0x52c) === p) return false;
      const f = f882();
      const set = (f & 2) !== 0 || (f & 4) !== 0;
      if (!(!set || (f & 0x700) === 0)) return false;
      if (!set || m.u8(tm + 0x570) !== 0) return true;
      if (m.u8(m.u32(tm + 0x444) + 0x880) !== 0) return false;
      const c20 = m.u32(p + 0xc6c) & 0x20;
      if (c20 === 0 && A.nearFarEnd(m, p, by, 0x1c2) === 0) return false;
      if (!(cd() > 9 || c20 !== 0)) return false;
      return cd() > 4 || QC.teamCompare(m, tm, 0, true) === 0;
    };

    if (flip()) {
      const s5 = m.u32(mt + 0x5ec0);
      if (s5 === 0 && free && kick === 0) {
        const ac4 = m.u32(p + 0xac4);
        if (ac4 !== 0 && A.nearFarEnd(m, ac4, m.i32(ac4 + 0x4c), 0x1c2) === 0) {
          const hd = B.headingDifference(m, m.u16(ac4 + 0x50), 0xb4);
          setY((Y() + mul(div(hd, 10), 10)) | 0);
        }
        const pull = k => {
          const v = min(Y(), (by0 + mul((cd() + k) | 0, 10)) | 0);
          setY(v < 0 ? 0 : v);
        };
        if ((m.u8(p + 0x882) & 6) === 0) {
          if (A.flagWithLine(m, p, 0x888, 0x40) === 0) {
            if (m.u8(mgr() + 0x880) === 0) {
              const r = R.randLogged(m, p, 100);
              m.w32(SCRATCH_A, r);
              if (QC.hasFlag60(m, p) === 0 && r < mul((0x32 - cd()) | 0, 2)) pull(-0x14);
              else if (cd() < 6) pull(-6);
            } else {
              const v = min(Y(), (by0 - 200) | 0);
              setY(v < 0 ? 0 : v);
            }
          }
        } else {
          pull(-0x14);
        }
      }
      if (free) {
        let r = roll();
        m.w32(SCRATCH_A, r);
        let tail = true;
        if (restart() === 0 || r > 1) {
          if (r === 0) {
            if (kick === 0) {
              tail = false;
              if (Q.queryDA0(m, mt) !== 0 && A.nearOwnEnd(m, p, m.i32(mt + 0x6e4), 300) !== 0) {
                const rr = bandRoll();
                let v = (l18 + mul((rr - 0x28) | 0, 5)) | 0;
                if (((l18 - 100) | 0) <= v) v = (l18 - 100) | 0;
                m.w32(SCRATCH_B, v);
                setY(max(Y(), min(m.i32(mt + 0x6d4), v)));
              } else {
                const rr = bandRoll();
                let v = (l18 + mul((rr - 0x14) | 0, 5)) | 0;
                if (l18 <= v) v = l18;
                m.w32(SCRATCH_B, v);
                p7 = (m.i32(mt + 0x6d4) - p7) | 0;
                setY(max(Y(), min(v, p7)));
              }
            }
          } else {
            r = null;
          }
        } else {
          m.w32(SCRATCH_A, 1);
          r = null;
        }
        if (r === null) {
          if (Q.queryDA0(m, mt) !== 0 && A.nearOwnEnd(m, p, by, 300) !== 0 && flag6() !== 0) {
            setX((div(m.i32(p + 0x80), 2) + div(X(), 2)) | 0);
          }
          if (((m.u8(p + 0x882) & 2) === 0 || restart() !== 0) && m.u8(p + 0x9ba) !== 0 &&
              A.shortOf84(m, p, Y()) !== 0) {
            const d = (ourLine() - m.i32(p + 0x4c)) | 0;
            m.w32(DEBUG, d);
            if (abs(d) < 100 || Y() < ourLine()) {
              const y0 = Y();
              if (kick === 0) {
                const a = (m.i32(p + 0x84) - 10) | 0, b = (by - 100) | 0;
                const e = (keeperY() - 10) | 0;
                const r1 = min(a, b) < max(y0, e) ? min(a, b) : max(y0, e);
                setY(r1);
                if (flag6() !== 0) {
                  const res = min(r1, max(y0, ourLine()));
                  if (m.u32(mt + 0x5ec0) === 0) setY(res);
                  else setY((div(res, 2) + div(r1, 2)) | 0);
                }
              } else {
                const e = (keeperY() - 10) | 0;
                setY(min((m.i32(p + 0x84) - 10) | 0, max(y0, e)));
              }
              const e = (keeperY() - 10) | 0;
              if (flag6() === 0) {
                setY(min(Y(), max(e, (y0 + 100) | 0)));
              } else {
                const u = (y0 + 0x96) | 0, v = (y0 + 100) | 0;
                setY(min(Y(), max(v, min(e, u))));
              }
            }
          }
          if (kick === 0) {
            tail = false;
            if ((m.u8(p + 0x882) & 6) === 0 && A.flag882Wide(m, p) === 0) {
              const f8 = m.u16(p + 0x888);
              const k = (f8 & 8) ? 1 : (f8 & 0x40) ? 4 : (f8 & 0x20) === 0 ? 2 : 3;
              const a = k === 3 ? (l14x3 + ourLine()) | 0 : (ourLine() + mul(l14, k)) | 0;
              setY(max((Y() - l14) | 0, min(a, by)));
            }
            if (Q.queryDA0(m, mt) === 0 || A.nearOwnEnd(m, p, m.i32(mt + 0x6e4), 300) === 0) {
              const sel = band();
              p7 = (m.i32(mt + 0x6d4) - p7) | 0;
              setY(max(Y(), min(sel, p7)));
            } else {
              const sel = (band() - 100) | 0;
              setY(max(Y(), min(m.i32(mt + 0x6d4), sel)));
            }
          } else if (marking()) {
            setY((div4(theirLine()) + div4(ourLine()) + div(Y(), 2)) | 0);
          }
        }
        if (tail) betweenLines();
      }
      // c775
      const v6 = m.u16(mt + 6);
      let go;
      if (v6 < 0xda) go = lines() === 0;
      else go = !(lines() !== 0 && (A.flagWithLine(m, p, 0x882, 6) === 0 || (m.u32(p + 0xc6c) & 8) !== 0));
      if (go && !pressing()) {
        const r = roll();
        if ((restart() !== 0 && r < 2) || r !== 0) {
          const a = (m.i32(p + 0x84) - 0x14) | 0;
          const v = max((m.i32(p + 0x84) - 0x3c) | 0, min(ourLine(), a));
          setY(min(Y(), v));
        }
      }
    } else {
      const s5 = m.u32(mt + 0x5ec0);
      if (s5 === 0 && free && kick === 0) {
        const ac4 = m.u32(p + 0xac4);
        if (ac4 !== 0 && A.nearFarEnd(m, ac4, m.i32(ac4 + 0x4c), 0x1c2) === 0) {
          const hd = B.headingDifference(m, m.u16(ac4 + 0x50), 0);
          setY((Y() + mul(div(hd, -10), 10)) | 0);
        }
        const push = k => {
          const v = max(Y(), (by0 + mul((k - cd()) | 0, 10)) | 0);
          setY(m.i32(p + 0x78) < v ? m.i32(p + 0x78) : v);
        };
        if ((m.u8(p + 0x882) & 6) === 0) {
          if (A.flagWithLine(m, p, 0x888, 0x40) === 0) {
            if (m.u8(mgr() + 0x880) === 0) {
              const r = R.randLogged(m, p, 100);
              m.w32(SCRATCH_A, r);
              if (QC.hasFlag60(m, p) === 0 && r < mul((0x32 - cd()) | 0, 2)) push(0x14);
              else if (cd() < 6) push(6);
            } else {
              const v = max(Y(), (by0 + 200) | 0);
              setY(m.i32(p + 0x78) < v ? m.i32(p + 0x78) : v);
            }
          }
        } else {
          push(0x14);
        }
      }
      if (free) {
        let r = roll();
        m.w32(SCRATCH_A, r);
        let tail = true;
        if (restart() === 0 || r > 1) {
          if (r === 0) {
            if (kick === 0) {
              tail = false;
              let v;
              if (Q.queryDA0(m, mt) === 0 || A.nearOwnEnd(m, p, m.i32(mt + 0x6e4), 300) === 0) {
                const rr = bandRoll();
                v = (l18 + mul((rr - 0x14) | 0, 5)) | 0;
                if (l18 <= v) v = l18;
              } else {
                const rr = bandRoll();
                v = (l18 + mul((rr - 0x28) | 0, 5)) | 0;
                l18 = (l18 - 100) | 0;
                if (l18 <= v) v = l18;
              }
              m.w32(SCRATCH_B, v);
              p7 = (p7 + m.i32(mt + 0x6d4)) | 0;
              setY(min(Y(), max(p7, (m.i32(p + 0x78) - v) | 0)));
            }
          } else {
            r = null;
          }
        } else {
          m.w32(SCRATCH_A, 1);
          r = null;
        }
        if (r === null) {
          if (Q.queryDA0(m, mt) !== 0 && A.nearOwnEnd(m, p, by, 300) !== 0 && flag6() !== 0) {
            setX((div(m.i32(p + 0x80), 2) + div(X(), 2)) | 0);
          }
          if (((m.u8(p + 0x882) & 2) === 0 || restart() !== 0) && m.u8(p + 0x9ba) !== 0 &&
              A.shortOf84(m, p, Y()) !== 0) {
            const d = (ourLine() - m.i32(p + 0x4c)) | 0;
            m.w32(DEBUG, d);
            if (abs(d) < 100 || ourLine() < Y()) {
              const y0 = Y();
              if (kick === 0) {
                const a = (m.i32(p + 0x84) + 10) | 0, b = (by + 100) | 0;
                const e = (keeperY() + 10) | 0;
                const r1 = max(max(a, b), min(y0, e));
                setY(r1);
                if (flag6() !== 0) {
                  const res = max(r1, min(y0, ourLine()));
                  if (m.u32(mt + 0x5ec0) === 0) setY(res);
                  else setY((div(res, 2) + div(r1, 2)) | 0);
                }
              } else {
                const e = (keeperY() + 10) | 0;
                setY(max((m.i32(p + 0x84) + 10) | 0, min(y0, e)));
              }
              const e = (keeperY() + 10) | 0;
              if (flag6() === 0) {
                setY(max(Y(), min(e, (y0 - 100) | 0)));
              } else {
                const u = (y0 - 0x96) | 0, v = (y0 - 100) | 0;
                setY(max(Y(), min(v, max(e, u))));
              }
            }
          }
          if (kick === 0) {
            tail = false;
            if ((m.u8(p + 0x882) & 6) === 0 && A.flag882Wide(m, p) === 0) {
              const f8 = m.u16(p + 0x888);
              const k = (f8 & 8) ? 1 : (f8 & 0x40) ? 4 : (f8 & 0x20) === 0 ? 2 : 3;
              const a = (ourLine() - mul(l14, k)) | 0;
              setY(min((Y() + l14) | 0, max(a, by)));
            }
            if (Q.queryDA0(m, mt) === 0 || A.nearOwnEnd(m, p, m.i32(mt + 0x6e4), 300) === 0) {
              const sel = band();
              p7 = (p7 + m.i32(mt + 0x6d4)) | 0;
              setY(min(Y(), max(p7, (m.i32(p + 0x78) - sel) | 0)));
            } else {
              const sel = band();
              setY(min(Y(), max(m.i32(mt + 0x6d4), (m.i32(p + 0x78) - sel + 100) | 0)));
            }
          } else if (marking()) {
            setY((div4(theirLine()) + div4(ourLine()) + div(Y(), 2)) | 0);
          }
        }
        if (tail) betweenLines();
      }
      // baf3
      const v6 = m.u16(mt + 6);
      const c1 = v6 > 0xd9 || lines() === 0 ||
        (v6 > 0xd7 && A.flagWithLine(m, p, 0x882, 6) !== 0 &&
         ((A.minutesLeft(m, mt, 0) & 0xff) > 0x1d || QC.teamCompare(m, team(), 0, false) === 0));
      const c2 = c1 && (m.u16(mt + 6) < 0xda || lines() === 0 ||
        (A.flagWithLine(m, p, 0x882, 6) !== 0 && (m.u32(p + 0xc6c) & 8) === 0));
      if (c2 && !pressing()) {
        const r = roll();
        if ((restart() !== 0 && r < 2) || r !== 0) {
          const a = (m.i32(p + 0x84) + 0x14) | 0;
          let v = min((m.i32(p + 0x84) + 0x3c) | 0, max(ourLine(), a));
          if (kick !== 0) {
            if (A.flagWithLine(m, p, 0x882, 6) === 0 || lines() !== 0) {
              const e = keeperY();
              v = min(v, (e + mul((0x14 - cd()) | 0, 10)) | 0);
            } else {
              v = min(v, (keeperY() + 200) | 0);
            }
          }
          setY(max(v, Y()));
        }
      }
    }

    // c8cc: a free player wobbles and stays on the pitch
    if (free) {
      setX((X() + R.randRangeLogged(m, p, -20, 20)) | 0);
      setY((Y() + R.randRangeLogged(m, p, -20, 20)) | 0);
      const x = X();
      setX(x < 0 ? 0 : min(x, m.i32(p + 0x7c)));
      const y = Y();
      if (y < 0x3c) { setY(0x3c); return; }
      setY(min(y, (m.i32(p + 0x78) - 0x3c) | 0));
    }
  }

  const api = { positionTarget };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMPositionTarget = api;
})(this);
