// Batch 4a (P2-L4): player actions that start a kick (shots and clearances)
// and their larger helpers. Ported from cm0304.exe 4.1.5 and compared with
// it function by function (tools/match-oracle/groups_p2l4.py). Addresses
// are 4.1.5 entry points; the 4.1.0 partner follows in brackets.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const B = node ? require('./ball.js') : root.CMBall;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const KO = node ? require('./kickout.js') : root.CMKickout;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const P = node ? require('./act-player.js') : root.CMActPlayer;
  const Pe = node ? require('./person.js') : root.CMPerson;
  const OF = node ? require('./offside.js') : root.CMOffside;
  const Q = node ? require('./query.js') : root.CMQuery;
  const { i16, div } = C;

  const match = (m, p) => m.u32(p + 0x68);
  const goalY = (m, p) => (m.u8(p + 0x5b) !== 0 ? m.i32(p + 0x78) : 0);
  const keeperOf = (m, p) => m.u32((match(m, p) + Math.imul((0x108fb - m.i8(p + 0x74)) | 0, 4)) >>> 0);

  // The shot's record on the MATCH (+0x1a0..+0x1e9) and the player's
  // shot counters, as the shooting actions fill them.
  function recordShot(m, p, x, y, heading, power, curve) {
    const mt = () => match(m, p);
    m.w32(mt() + 0x1b8, m.i32(p + 0x8b0));
    m.w32(mt() + 0x1c0, 0);
    m.w32(mt() + 0x1ac, 0);
    m.w32(mt() + 0x1a4, x);
    m.w32(mt() + 0x1a8, y);
    m.w16(mt() + 0x1c6, heading);
    m.w32(mt() + 0x1b0, B.distanceBetween(m.i32(p + 0x48), m.i32(p + 0x4c), m.i32(p + 0x80), goalY(m, p)));
    m.w32(mt() + 0x1b4, curve);
    m.w8(mt() + 0x1c4, 0);
    A.canSee(m, p, x, y, mt() + 0x1c5);
    m.w32(mt() + 0x1dc, p);
    m.w32(mt() + 0x1c8, 0);
    m.w32(mt() + 0x1bc, power);
    m.w32(mt() + 0x1a0, 300);
    m.w8(mt() + 0x1e8, 0);
    m.w8(mt() + 0x1e9, 0);
    if (keeperOf(m, p) !== 0) {
      m.w32(mt() + 0x1e0, m.i32(keeperOf(m, p) + 0x48));
      m.w32(mt() + 0x1e4, m.i32(keeperOf(m, p) + 0x4c));
    }
    const inc = (a) => m.w8(a, m.u8(a) + 1);
    inc(m.u32(p + 0xc60) + 0x12);
    inc(m.u32(p + 0xc64) + 0x11);
  }

  // 0090c6f0 (00901770): a speculative shot from where the player stands:
  // power a draw around MATCH+0x6dc (at least 100), the heading within 60
  // degrees of his own, a random curve. Unless the ball's last touch was
  // by the other side and he is more than 12 yards from goal (then he is
  // only marked and the offside call checked), the shot is recorded and,
  // on target or not (ball +0x3ef0), changes his morale and logs a shot
  // entry (+0x9a0). A teammate the official sees offside is whistled when
  // between the shooter and the line +0x120 (within 30 yards). The second
  // ball (+0x68) takes over the kicked one (+0x6c).
  function speculativeShot(m, p) {
    const mt = () => match(m, p);
    let power = Mv.randRangeHundredths(m, p, (div(m.i32(mt() + 0x6dc), 2) - 10) | 0, (Math.imul(m.i32(mt() + 0x6dc), 2) + 100) | 0);
    const turn = R.randRangeLogged(m, p, -0x3c, 0x3c);
    let h = i16(turn + m.u16(p + 0x50));
    const curve = R.randRangeLogged(m, p, -1, 7);
    m.w32(mt() + 0x42420, p);
    if (power < 100) power = 100;
    if (h < 0) h = i16(h + 0x168);
    if (h > 0x167) h = i16(h - 0x168);
    const step = div(power, 10);
    const x = (KO.offsetX(m, h, step) + m.i32(p + 0x48)) | 0;
    const y = (KO.offsetY(m, h, step) + m.i32(p + 0x4c)) | 0;
    A.setCoordsToBallPlayer(m, m.u32(mt() + 0x6c), m.i32(mt() + 0x6d8), 0);
    B.plotPath(m, m.u32(mt() + 0x6c), x, y, 0, power, curve, 0, 0x2c2, 0, -1, 0, -1);
    let off;
    const lastSide = m.u32(m.u32(mt() + 0x6c) + 0x3ef0);
    if (lastSide !== m.u32(p + 0x6c) &&
        B.distanceBetween(m.i32(p + 0x48), m.i32(p + 0x4c), m.i32(p + 0x80), goalY(m, p)) > 0x78) {
      A.setMarked(m, mt(), p, -1);
      const team = m.u32(p + 0x6c);
      off = OF.offsidePlayer(m, A.teamPerson(m, team), team, p, 0, 0, 0, 0);
    } else {
      m.w32(mt() + 0x42414, p);
      const team = m.u32(p + 0x6c);
      m.w32(p + 0x8cc, 300);
      off = OF.offsidePlayer(m, A.teamPerson(m, team), team, p, 0, 1, 0, 0);
      m.w8(mt() + 0x1d8, 0);
      if (m.u8(p + 0x9bb) === 0) Mv.pressure(m, p);
      recordShot(m, p, x, y, h, power, curve);
      const onTarget = m.u32(m.u32(mt() + 0x6c) + 0x3ef0) !== 0;
      if (m.u8(p + 0x9bb) === 0) Mv.pressure(m, p);
      const d = m.i32(mt() + 0x1b0), f = m.i32(p + 0x8b0);
      A.moraleChange(m, p, onTarget ? A.halfPlusCapped(m, mt(), d, f) : A.offsetCapped(m, mt(), d, f));
      if (onTarget) {
        const inc = (a) => m.w8(a, m.u8(a) + 1);
        inc(m.u32(p + 0xc60) + 0x13);
        inc(m.u32(p + 0xc64) + 0x12);
      }
      Pe.setBytes8(m, p + 0x9a0, [onTarget ? 3 : 4, m.u8(p + 0x830), -1, 0, div(m.i32(mt() + 0x6d0), 10),
        div(m.i32(mt() + 0x6d4), 10), div(m.i32(p + 0x8bc), 10), div(goalY(m, p), 10)]);
    }
    const mk = m.u32(mt() + 0x423f8);
    if (mk !== 0) {
      m.w8(mk + 0x8a1, 0);
      m.w32(mt() + 0x423f8, 0);
    }
    m.w32(mt() + 0x42680, 0);
    if (off >>> 0) {
      const line = m.i32(mt() + 0x120);
      const oy = m.i32(off + 0x4c);
      const up = m.u8(p + 0x5b) !== 0;
      const caught = up ? (m.i32(p + 0x4c) < line && line > ((oy - 0x12c) | 0))
        : (m.i32(p + 0x4c) > line && line < ((oy + 0x12c) | 0));
      if (caught) P.noteFoul(m, Mv.match78(m, p), off, m.i32(off + 0x48), oy, 0x200, 0x200, 0, 0, 0, 0);
    }
    A.copyBall(m, m.u32(mt() + 0x68), m.u32(mt() + 0x6c));
    m.w32(mt() + 0xd0, B.nextBounceTick(m, m.u32(mt() + 0x68)));
  }

  // A draw from the MATCH's RANDOM; a set logger (+0x427a8) is told `shown`.
  function drawLogged(m, mt, n, shown = (v) => v) {
    const v = R.randomBelow(m, mt + R.MATCH_RANDOM, n);
    const out = shown(v) | 0;
    if (m.u32(mt + R.MATCH_RANDOM_LOG) !== 0) {
      if (!m.hooks.randLog) throw new Error('random logger set but no hook installed');
      m.hooks.randLog(out);
    }
    return out;
  }

  const DEFLECT_DIFF = 0x00ea5a8c;   // a global the original leaves the turn in
  const KICK_X = 0x00d55998;         // 12-byte entries: 100 a heading, x then y

  // 008d3f90 (008c98d0): the ball runs loose off `p` (0: off nobody) from
  // the ball's spot (+0x6d0..+0x6d8): a heading near the way from p to the
  // ball (or any), a distance from the speed MATCH+0x6dc, a random height.
  // When the new flight changes who touched it last against expectations
  // (`retries` > 0) it is redrawn. Then the touch's bookkeeping: the last
  // toucher (+0x42418), offside whistles, a marked player when the ball
  // stays at his feet (`stay`), the possession counters per tick, the set
  // plays that a sharp turn cancels, a shot taken back when the ball comes
  // back from a defender, the in-box flag +0x1f5.
  function deflect(m, mt, p, stay, low, retries) {
    p >>>= 0;
    retries &= 0xff;
    const touchedFirst = m.u32(m.u32(mt + 0x68) + 0x3ef0) !== 0;
    const shooter = m.u32(mt + 0x42420);
    m.w32(mt + 0x42688, -1);
    m.w32(mt + 0x42684, 0);
    if (m.u32(mt + 0x423f8) !== 0) {
      B.placeAt(m, m.u32(mt + 0x68), m.i32(mt + 0x6d0), m.i32(mt + 0x6d4), m.i32(mt + 0x6d8));
      if (m.u32(mt + 0x423f8) !== 0) {
        m.w8(m.u32(mt + 0x423f8) + 0x8a1, 0);
        m.w32(mt + 0x423f8, 0);
      }
    }
    const ball = () => m.u32(mt + 0x68);
    let heading, turn, x, y;
    for (;;) {
      if (p !== 0) {
        m.w32(mt + 0x42420, p);
        const d = drawLogged(m, mt, 0x5a, (v) => v - 0x2d);
        heading = ((Pe.angleTo(m, m.i32(p + 0x48), m.i32(p + 0x4c), m.i32(mt + 0x6d0), m.i32(mt + 0x6d4)) & 0xffff) + d) | 0;
        if (i16(heading) < 0) heading = (heading + 0x168) | 0;
        if (i16(heading) > 0x167) heading = (heading - 0x168) | 0;
        if (m.u32(p + 0x64) !== 0) heading = Q.bisect(m, heading, m.u16(ball() + 0x3eec), 0) | 0;
      } else {
        heading = drawLogged(m, mt, 0x167);
      }
      const h = i16(heading);
      const diff = (m.i16(ball() + 0x3eec) - h) | 0;
      m.w32(DEFLECT_DIFF, diff);
      turn = diff > 0 ? diff : -diff | 0;
      if (i16(turn) > 0xb4) turn = (0x168 - turn) | 0;
      let reach = Math.imul((div(m.i32(mt + 0x6dc), 20) + 3) | 0, 10);
      if (reach < 0x32) reach = 0x32;
      else if (reach > 0x63) reach = 0x63;
      const e = (KICK_X + Math.imul((Math.imul(h, 100) + reach) | 0, 12)) >>> 0;
      x = (m.i32(mt + 0x6d0) + m.i32(e)) | 0;
      y = (m.i32(mt + 0x6d4) + m.i32(e + 4)) | 0;
      const z = drawLogged(m, mt, m.i32(mt + 0x6d8));
      const vz = low & 0xff ? 2 : drawLogged(m, mt, 0xf, (v) => v + 2);
      let speed = (m.i32(mt + 0x6dc) - i16(turn)) | 0;
      if (speed <= 0xc8) speed = 0xc8;
      else if (speed >= 0x1f4) speed = 0x1f4;
      const spin = drawLogged(m, mt, 4, (v) => v - 2);
      B.plotPath(m, ball(), x, y, z, speed, vz, spin, 0x96, 0, -1, 0, -1);
      // Who touched it last now (+0x3ef0), against the side of p.
      const last = m.u32(ball() + 0x3ef0);
      const taker = m.u32(mt + 0x42414);
      let again = false;
      if (m.u32(ball() + 0x3efc) === 0 && m.u32(ball() + 0x3f00) === 0) {
        if (last === 0) break;
        if (taker === 0) {
          if (retries !== 0 && p !== 0 && last !== m.u32(p + 0x6c)) again = true;
          else {
            if (p !== 0 && m.u32(p + 0x6c) !== m.u32(ball() + 0x3ef0)) m.w32(mt + 0x42418, p);
            m.w32(mt + 0xf0, m.i32(mt + 0xb0));
            break;
          }
        } else {
          if (p === 0) return finish(m, mt, p, stay, x, y, turn, heading, shooter, touchedFirst, true);
          if (shooter === taker) break;
          if (retries !== 0 && last !== m.u32(p + 0x6c)) again = true;
          else {
            if (m.u32(p + 0x6c) !== m.u32(ball() + 0x3ef0)) m.w32(mt + 0x42418, p);
            m.w32(mt + 0xf0, m.i32(mt + 0xb0));
            break;
          }
        }
      } else {
        if (p !== 0) {
          if (last !== 0 && last !== m.u32(p + 0x6c) && taker === 0) {
            if (retries !== 0) again = true;
            else m.w32(mt + 0x42418, p);
          }
          if (!again) {
            const l2 = m.u32(ball() + 0x3ef0);
            if (l2 !== 0 && l2 !== m.u32(p + 0x6c) && shooter !== m.u32(mt + 0x42414)) {
              if (retries !== 0) again = true;
              else m.w32(mt + 0x42418, p);
            }
          }
        }
        if (!again) {
          m.w32(mt + 0xf4, m.i32(ball() + 0x3ef8));
          m.w32(mt + 0xf0, m.i32(mt + 0xb0));
          break;
        }
      }
      retries = (retries - 1) & 0xff;
    }
    return finish(m, mt, p, stay, x, y, turn, heading, shooter, touchedFirst, false);
  }

  function finish(m, mt, p, stay, x, y, turn, heading, shooter, touchedFirst, skipWhistle) {
    if (!skipWhistle && p !== 0 && m.u32(m.u32(mt + 0x78) + 0x88) === 0) {
      const team = m.u32(p + 0x6c);
      const off = OF.offsidePlayer(m, A.teamPerson(m, team), team, p, 0, 0, m.u32(mt + 0x68), 0) >>> 0;
      if (off !== 0) {
        const up = m.u8(p + 0x5b) !== 0;
        const oy = m.i32(off + 0x4c);
        const caught = up ? (m.i32(p + 0x4c) < y && y > ((oy - 0x12c) | 0))
          : (m.i32(p + 0x4c) > y && y < ((oy + 0x12c) | 0));
        if (caught) P.noteFoul(m, m.u32(mt + 0x78), off, m.i32(off + 0x48), oy, 0x200, 0x200, 0, 0, 0, 0);
      }
    }
    if ((stay & 0xff) !== 0 && p !== 0 && Mv.distanceTo(m, p, x, y, 1) < 0x32) {
      A.setMarked(m, mt, p, -1);
    } else {
      if (m.u32(mt + 0x5ed4) !== 0) m.w32(mt + 0xe8, m.i32(mt + 0xb0));
      const t = m.i32(mt + 0xb0);
      m.w32((mt + Math.imul(t + 1, 4) + 0x43190) >>> 0, (m.i32((mt + Math.imul(t, 4) + 0x43194) >>> 0) + 1) | 0);
      m.w32(mt + 0x5ed4, 0);
      const tn = i16(turn);
      if (tn > 0x78) {
        const k = m.u32(mt + 0x42408);
        if (k !== 0) m.w8(k + 0x8a2, 0);
        m.w32(mt + 0x42408, 0);
        m.w32(mt + 0x1ec, -1);
      }
      if (tn > 0x5a) {
        const h = i16(heading);
        if (h >= 100 && h <= 0x118) m.w8(m.u32(mt + 0x5ebc) + 0x570, 0);
        else if (h < 0x51 || h > 0x105) {
          const t0 = m.u32(mt + 0x88);
          m.w8((m.u32(mt + 0x5ebc) === t0 ? m.u32(mt + 0x8c) : t0) + 0x570, 0);
        }
      }
    }
    const lead = m.u32(mt + 0x5ec0);
    if (lead !== 0 && !B.nearGoal(m, m.u32(mt + 0x68), lead, x, y, false)) {
      m.w32(mt + 0x5ec0, 0);
      m.w32(mt + 0x5ec4, 0);
    }
    const taker = m.u32(mt + 0x42414);
    if (taker !== 0 && shooter === taker && p !== 0 && m.u32(m.u32(mt + 0x78) + 0x88) === 0 &&
        m.u32(m.u32(mt + 0x68) + 0x3ef0) === 0 && m.u8(mt + 0x1d8) === 0) {
      const d = B.distanceBetween(m.i32(mt + 0x6d0), m.i32(mt + 0x6d4), m.i32(mt + 0x1a4), m.i32(mt + 0x1a8));
      if (d > div(m.i32(mt + 0x1b0), 2) || m.u32(p + 0x6c) === m.u32(m.u32(mt + 0x42414) + 0x6c)) {
        const dec = (a) => m.w8(a, m.u8(a) - 1);
        dec(m.u32(m.u32(mt + 0x42414) + 0xc60) + 0x12);
        dec(m.u32(m.u32(mt + 0x42414) + 0xc64) + 0x11);
        if (touchedFirst) {
          dec(m.u32(m.u32(mt + 0x42414) + 0xc60) + 0x13);
          dec(m.u32(m.u32(mt + 0x42414) + 0xc64) + 0x12);
        }
      }
      m.w8(mt + 0x1d8, 1);
    }
    if ((Q.ballInBox(m, m.u32(mt + 0x68), m.u32(mt + 0x88), false) & 0xff) !== 0 ||
        (Q.ballInBox(m, m.u32(mt + 0x68), m.u32(mt + 0x8c), false) & 0xff) !== 0) m.w8(mt + 0x1f5, 1);
  }

  const api = { speculativeShot, recordShot, deflect };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMActShots = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
