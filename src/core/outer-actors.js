// Phase P3, stream M5: 008e0f80 of the match's outer layer (batch M5), ported
// from cm0304.exe 4.1.5 and compared with it function by function
// (tools/match-oracle/groups_p3m3.py). The 4.1.0 partner follows in brackets.
//
// Fields used here beyond those of the callees:
//   MATCH +0x42768 the count of the action list (+0x426a0, filled by
//     squad-helpers listAdd); +0x4279c / +0x427a0 the mean x / y of the
//     players on the pitch; +0x423f8 a player whose actions 0x1c2/0x1c3 make
//     the others wait for every sixth tick; +0x145, +0x154, +0x1b0 the
//     credit of a shot's assist (+0x42414 the credited player).
//   GLOBALS 00dbf118 / 00dbf11c two scratch ints the original keeps draws in.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const B = node ? require('./ball.js') : root.CMBall;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const S = node ? require('./shared-leaves.js') : root.CMSharedLeaves;
  const SH = node ? require('./squad-helpers.js') : root.CMSquadHelpers;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const Q = node ? require('./query.js') : root.CMQuery;
  const QC = node ? require('./cached.js') : root.CMCached;
  const P = node ? require('./person.js') : root.CMPerson;
  const OL = node ? require('./outer-leaves.js') : root.CMOuterLeaves;

  const { div } = C;
  const G118 = 0x00dbf118, G11C = 0x00dbf11c;
  const SKIP = 0, LIST = 1;
  // the actions 0x190, 0x191, 0x19e, 0x19f and 0x1c4 (a player on his way)
  const isRun = s => s === 0x1c4 || s === 0x19e || s === 0x19f || s === 0x190 || s === 0x191;

  // 008e0f80 (008d59c0): one tick's pass over both squads (+0x4cc, count
  // +0x528) before the actions are settled. A player down with kind 0
  // (+0x8a6 == 4, +0x8a7 == 0) may get up (a draw below 480 under the
  // ticks since +0x9c8). Every player on the pitch (+0x8a6 == 1, not
  // still arriving with action 0x1de) adds his x/y to the means unless
  // flagged +0x882 bit 0, and is then either left alone, held back (his
  // +0x9c8/+0x9cc set to a later tick) or put on the action list; the
  // rules depend on his draws (+0xb8c, +0xb90, +0xb94, +0xb9c, +0xbe4),
  // the ball and its holders (MATCH +0x42408 / +0x42410 / +0x42414 /
  // +0x42420) and `hold` (the argument byte). The list is cleared first;
  // at the end, unless a player with +0x8a1 was listed alone, either every
  // listed player is marked (outer-leaves markList, return 0) or the
  // list's count byte is returned when some rule held a player back.
  function pickActors(m, mt, hold) {
    const log = v => {
      if (m.u32(mt + R.MATCH_RANDOM_LOG) !== 0) {
        if (!m.hooks.randLog) throw new Error('random logger set but no hook installed');
        m.hooks.randLog(v);
      }
    };
    const tick = () => m.i32(mt + 0xb0);
    const ball = () => m.u32(mt + 0x68);
    const bit9 = () => (~m.u32(mt + 0x6c8) & 0x200) === 0;
    let lim = 100, added = 0, ok = 1, every6 = 0;
    m.w8(mt + 0x42768, 0);
    const k = m.u32(mt + 0x423f8);
    if (k !== 0) {
      const s = m.i32(k + 0x8f4);
      if (s === 0x1c2 || s === 0x1c3) {
        const t = tick();
        if (t < m.i32(k + 0x34)) {
          if (t % 6 > 0) return 0;
          every6 = 1;
        }
      }
    }
    if (m.i32(ball() + 4) === m.i32(mt + 0xc0)) lim = 200;
    m.w32(mt + 0x427a0, 0);
    m.w32(mt + 0x4279c, 0);
    m.w8(mt + 0x42768, 0);
    let cnt = 0;

    // The tail shared by the drawn hold-backs (from 008e1a7c on): listed
    // and marked now.
    const now = p => {
      m.w32(p + 0x9c8, tick());
      m.w8(p + 0x9cc, 1);
      SH.listAdd(m, p);
      A.setMarks(m, p, tick(), 0);
    };
    const later = (p, d) => {
      m.w32(p + 0x9c8, (tick() + d) | 0);
      m.w8(p + 0x9cc, 1);
      A.setMarks(m, p, (tick() + d) | 0, 0);
    };

    // The assist credit of the player now at MATCH +0x42414 (counts in
    // his two records, and his +0x9a0 entry: kind 4 with the ball's +0x30,
    // or kind 3 with his +0x80 when the ball's +0x3ef0 is set).
    const credit = () => {
      const g = () => m.u32(mt + 0x42414);
      const inc = a => m.w8(a, (m.u8(a) + 1) & 0xff);
      m.w8(mt + 0x154, 0);
      inc(m.u32(g() + 0xc60) + 0x12);
      inc(m.u32(g() + 0xc64) + 0x11);
      const b = ball();
      if (m.i32(b + 0x3ef0) === 0) {
        const q = g();
        const v = m.u8(q + 0x5b) !== 0 ? m.i32(q + 0x78) : 0;
        P.setBytes8(m, (q + 0x9a0) >>> 0, [4, m.u8(q + 0x830), -1, 0, div(m.i32(b + 0x58), 10),
          div(m.i32(b + 0x5c), 10), div(m.i32(b + 0x30), 10), div(v, 10)]);
      } else {
        inc(m.u32(g() + 0xc60) + 0x13);
        inc(m.u32(g() + 0xc64) + 0x12);
        const q = g();
        const v = m.u8(q + 0x5b) !== 0 ? m.i32(q + 0x78) : 0;
        const b2 = ball();
        P.setBytes8(m, (q + 0x9a0) >>> 0, [3, m.u8(q + 0x830), -1, 0, div(m.i32(b2 + 0x58), 10),
          div(m.i32(b2 + 0x5c), 10), div(m.i32(q + 0x80), 10), div(v, 10)]);
      }
    };

    // The holder of the ball (or a player near the far end at a restart)
    // on a tick the ball is due: listed now, or held back 1..3 ticks.
    const onTheBall = (p, r) => {
      const t = R.randLogged(m, p, (m.i32(p + 0xb94) + 2) | 0);
      m.w32(G118, t);
      log(t);
      m.w32(G11C, Mv.matchRandRange(m, mt, 0x64, 0x12c));
      let go = false;
      if (r !== 0 && Mv.flag882(m, p) !== 0 && m.i32(G118) !== 0) {
        const f = m.u32(mt + 0x42410);
        if (f !== 0 && S.distanceToPerson(m, p, f, 1) < m.i32(G11C)) go = true;
      }
      if (!go) {
        const q = B.randomLogged(m, mt, 0x14);
        const t1 = m.i32(G118);
        if (((t1 + r) | 0) > q) go = true;
        else {
          let f = m.u32(mt + 0x42410);
          if (f !== 0 && A.facing(m, p, m.i32(f + 0x48), m.i32(f + 0x4c), (r + t1 + 0x3c) | 0, 0)) go = true;
          else {
            f = m.u32(mt + 0x42410);
            if (f !== 0) {
              const s = m.i32(mt + 0x118);
              if (s === 0x75 || s === 0x76 || s === 0x77) {
                m.w32(p + 0x9c8, tick());
                m.w8(p + 0x9cc, 1);
                SH.listAdd(m, p);
                A.setMarks(m, p, tick(), 0);
                return SKIP;
              }
              const q2 = B.randomLogged(m, mt, 0x28);
              if (((m.i32(m.u32(mt + 0x42410) + 0xbbc) + m.i32(G118)) | 0) > q2) go = true;
            }
          }
        }
      }
      if (go) { now(p); return SKIP; }
      const q3 = B.randomLogged(m, mt, 10);
      if (((m.i32(G118) + r) | 0) > q3) later(p, 1);
      else if (r !== 0) later(p, 2);
      else later(p, 3);
      return SKIP;
    };

    // A flagged player (+0x882 bit 0) when the ball is due and the assist
    // is open: held back 0..3 ticks by draws, listed, and maybe credited.
    const flaggedDue = p => {
      const r1 = R.randLogged(m, p, (m.i32(p + 0xbe4) + 2) | 0);
      log(r1);
      const r2 = R.randLogged(m, p, (m.i32(p + 0xbe4) + 2) | 0);
      let v = (div(Math.imul(r2, r1), 5) + 1) | 0;
      if (m.u32(mt + 0x42414) !== 0) {
        const s = m.i32(mt + 0x1a0);
        if (s === 0x138 || s === 0x139 || s === 0x13a || s === 0x13b) {
          v = B.randomLogged(m, mt, v);
          log(v);
        } else {
          const c0 = m.i32(mt + 0x1c0);
          m.w32(G11C, Math.imul(c0, c0));
          const t = B.randomLogged(m, mt, 0x4b);
          m.w32(G118, t);
          log(t);
          if (m.i32(G11C) > m.i32(G118)) { v = B.randomLogged(m, mt, v); log(v); }
          if (m.i32(mt + 0x1a0) === 0x12f) {
            const g = m.u32(mt + 0x42414);
            const t2 = R.randLogged(m, g, (m.i32(g + 0xbd0) + 2) | 0);
            m.w32(G11C, t2);
            log(t2);
            const t3 = B.randomLogged(m, mt, 0x64);
            m.w32(G118, t3);
            if (m.i32(G11C) > t3) { v = B.randomLogged(m, mt, v); log(v); }
          }
        }
      }
      if (v > B.randomLogged(m, mt, 0xf)) m.w32(p + 0x9c8, tick());
      else if (v > B.randomLogged(m, mt, 8)) m.w32(p + 0x9c8, (tick() + 1) | 0);
      else if (v > B.randomLogged(m, mt, 3)) m.w32(p + 0x9c8, (tick() + 2) | 0);
      else m.w32(p + 0x9c8, (tick() + 3) | 0);
      m.w8(p + 0x9cc, 1);
      SH.listAdd(m, p);
      if (m.u32(mt + 0x42414) !== 0) return SKIP;
      const f = m.u32(mt + 0x42410);
      if (f !== 0 && m.u32(f + 0x6c) !== m.u32(p + 0x6c)) {
        const c = m.u32(mt + 0x42420);
        if (c === f || m.u32(c + 0x6c) !== m.u32(f + 0x6c)) {
          if (m.u8(mt + 0x145) === 0) return SKIP;
          m.w32(mt + 0x42414, f);
          m.w32(mt + 0x1b0, A.toGoal(m, c, false));
          if (m.i32(m.u32(mt + 0x78) + 0x88) !== 0) return SKIP;
          credit();
          return SKIP;
        }
      }
      const c = m.u32(mt + 0x42420);
      if (c === 0 || m.u32(c + 0x6c) === m.u32(p + 0x6c)) return SKIP;
      if (A.winningBall(m, c)) return SKIP;
      const c2 = m.u32(mt + 0x42420);
      m.w32(mt + 0x42414, c2);
      m.w32(mt + 0x1b0, A.toGoal(m, c2, false));
      if (m.i32(m.u32(mt + 0x78) + 0x88) !== 0) return SKIP;
      credit();
      return SKIP;
    };

    // One player of squad `side`: SKIP (nothing more) or LIST (listAdd).
    const visit = (p, side) => {
      if (m.u8(p + 0x8a6) === 4 && m.u8(p + 0x8a7) === 0) {
        const r = R.randomBelow(m, mt + R.MATCH_RANDOM, 0x1e0);
        log(r);
        if (((tick() - m.i32(p + 0x9c8)) | 0) > r) {
          m.w32(mt + 0x1f8, 0);
          const t = m.u32(p + 0x6c);
          m.w8(p + 0x8a6, 1);
          m.w8(m.u32(t + 0x444) + 0x8a8, 0);
        }
      }
      if (m.u8(p + 0x8a6) !== 1) return SKIP;
      if (m.i32(p + 0x8f4) === 0x1de && m.i32(p + 0x34) > tick()) return SKIP;
      if ((m.u8(p + 0x882) & 1) === 0) {
        m.w32(mt + 0x4279c, (m.i32(mt + 0x4279c) + m.i32(p + 0x48)) | 0);
        m.w32(mt + 0x427a0, (m.i32(mt + 0x427a0) + m.i32(p + 0x4c)) | 0);
        cnt++;
      }
      if (every6 && m.u8(p + 0x8a1) !== 0) return SKIP;
      if (m.u32(mt + 0x42420) === p) {
        const s = m.i32(ball() + 0x3f10);
        if ((s === 0x138 || s === 0x139 || s === 0x13a || s === 0x13b) && m.u8(p + 0x8a1) === 0) return SKIP;
      }
      const was = m.u8(p + 0x9cd);
      m.w8(p + 0x9cd, 0);
      if (was !== 0) {
        ok = 0;
        if (m.u16(mt + 6) < 0xd1 || m.u8(p + 0x8a2) === 0 || m.i32(mt + 0x1ec) <= -1) {
          m.w32(p + 0x9c8, tick());
          m.w8(p + 0x9cc, 1);
          return LIST;
        }
      }
      const chase = SH.mayChase(m, p) & 0xff;
      if (m.u16(mt + 6) >= 0xd2 && m.i32(p + 0x8f4) === 0x1df && m.i32(p + 0x894) === 0) {
        m.w32(m.u32(p + 0x6c) + 0x59c, p);
      }
      if (hold === 0 || m.i32(p + 0x8f4) === 0x1df) {
        if (m.u8(p + 0x9cc) === 0 && m.i32(p + 0x9c8) > tick()) {
          if (m.u8(p + 0x8a1) === 0) return SKIP;
          const s = m.i32(p + 0x8f4);
          if (s === 0x1c2 || s === 0x1c3) return SKIP;
          SH.listAdd(m, p);
          added = 1;
          return SKIP;
        }
        if (m.i32(p + 0x8f4) === 0x1df && m.u8(p + 0x8a1) === 0) {
          const y = m.i32(p + 0x4c);
          if (chase === 0 ? A.nearOwnEnd(m, p, y, 0x1c2) : A.nearFarEnd(m, p, y, 0x1c2)) return SKIP;
        }
      }
      if (m.i32(p + 0x8cc) === 2000) {
        const t = tick();
        if (m.i32(p + 0x8d4) > ((t - 0x28) | 0)) {
          ok = 0;
          m.w32(p + 0x9c8, t);
          m.w8(p + 0x9cc, 1);
          return LIST;
        }
      }
      const r = R.randLogged(m, p, (m.i32(p + 0xb8c) + 2) | 0);
      log(r);
      if (isRun(m.i32(p + 0x8f4)) && ((m.i32(p + 0x34) - tick()) | 0) < 3) { ok = 0; return LIST; }

      // 008e131f .. 008e1b46: the ball's moment
      if (!bit9()) {
        if ((m.u8(p + 0x882) & 1) !== 0 && !S.ownBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c))) { ok = 0; return LIST; }
        if (A.actionInSet(m.i32(p + 0x8f4))) {
          const a = m.u32(p + 0xaac);
          if (a !== 0 && m.i32(a + 0xac0) > 1 && r > ((m.i32(p + 0x8fc) - tick() + 8) | 0)) { ok = 0; return LIST; }
        }
      } else if (m.i32(ball() + 4) === m.i32(mt + 0xc0)) {
        let skipTo = false;
        if (m.u32(mt + 0x42408) !== 0 && A.winningBall(m, m.u32(mt + 0x42408)) &&
            m.u32(mt + 0x42408) === m.u32(mt + 0x42420)) skipTo = true;
        if (!skipTo) {
          ok = 0;
          if (p === m.u32(mt + 0x42408)) return onTheBall(p, r);
          if (m.u32(mt + 0x42410) !== 0) {
            const s = m.i32(mt + 0x118);
            if ((s === 0x72 || s === 0x69 || s === 0x6a) && A.nearFarEnd(m, p, m.i32(p + 0x4c), 300)) return onTheBall(p, r);
          }
          if ((m.u8(p + 0x882) & 1) !== 0) {
            const g = m.u32(mt + 0x42414);
            if ((g !== 0 && m.u32(g + 0x6c) !== m.u32(p + 0x6c)) ||
                m.u32(ball() + 0x3ef0) === m.u32(p + 0x70)) return flaggedDue(p);
          }
          if (r !== 0 && A.actionInSet(m.i32(p + 0x8f4))) {
            const a = m.u32(p + 0xaac);
            if (a !== 0 && m.i32(p + 0x940) < m.i32(a + 0x24)) {
              const t = R.randLogged(m, a, (m.i32(a + 0xb94) + 2) | 0);
              m.w32(G118, t);
              log(t);
              const u = R.randLogged(m, p, (m.i32(p + 0xb9c) + 2) | 0);
              if (((u + r) | 0) > m.i32(G118)) { ok = 0; return LIST; }
            }
          }
        }
      }

      // 008e1b46: late to a ball in the air
      const fl = m.u16(p + 0x882);
      if ((fl & 6) !== 0) {
        const b = ball(), s24 = m.i32(p + 0x24);
        if (m.i32(b + 4) >= s24) {
          const late = m.u8(p + 0x5b) !== 0 ? m.i32(b + 0x34) < m.i32(p + 0x3c) : m.i32(b + 0x34) > m.i32(p + 0x3c);
          if (late && ((tick() - s24) | 0) > ((8 - r) | 0)) { ok = 0; return LIST; }
        }
      }
      if ((fl & 1) !== 0) {
        const b = ball();
        if (m.i32(b + 8) > m.i32(b + 0x3f20) && m.u32(mt + 0x42410) !== 0 && r > B.randomLogged(m, mt, 10)) {
          if (m.i32(p + 0x8f4) === 0x3eb) { ok = 0; return LIST; }
          if (m.i32(p + 0x940) <= m.i32(ball() + 4) && chase === 0) { ok = 0; return LIST; }
        }
      }

      // 008e1bfb: a player still on his way may wait
      if (waits(p, r)) return SKIP;

      // 008e1dae
      if (chase === 0 && (m.u8(p + 0x882) & 1) !== 0 && m.i32(mt + 0xe8) === ((tick() - 1) | 0)) { ok = 0; return LIST; }
      if (hold !== 0) { ok = 0; return LIST; }
      if (!bit9() && m.i32(mt + 0xc8) !== 0 && m.i32(p + 0xaf8) === 0 && ((tick() - m.i32(p + 0x940)) | 0) < 0x20) return SKIP;
      if (m.u8(p + 0x8a1) !== 0) {
        if (m.u32(mt + 0x42680) === 0 || m.i32(p + 0x9c8) <= tick()) { ok = 0; return LIST; }
      }
      if (m.u8(p + 0x8a2) !== 0) {
        const h = m.i32(mt + 0x1ec), t = tick();
        if (h === -1 || t === m.i32(p + 0x34) || t === h) ok = 0;
        return LIST;
      }
      if (m.i32(mt + 0xc8) === 0) {
        const v = nearGoal(p, r, chase);
        if (v !== undefined) return v;
      }
      return drawn(p, r, side, chase);
    };

    // 008e1bfb .. 008e1dae: true when the player is left alone this tick.
    const waits = (p, r) => {
      const t = tick();
      if (!(m.i32(p + 0x34) > t) || hold !== 0 || (m.u8(p + 0x882) & 1) !== 0) return false;
      if (p === m.u32(mt + 0x423dc)) {
        const e = m.i32(mt + 0x423e0);
        if (e > -1 && e <= ((t + 1) | 0)) return false;
      }
      if (p === m.u32(mt + 0x42408)) {
        const e = m.i32(mt + 0x1ec);
        if (e > -1 && e <= ((t + 1) | 0)) return false;
      }
      const s = m.i32(p + 0x8f4);
      if (isRun(s) && m.i32(p + 0x8f8) <= t) return false;
      if (s === 0x1a9 && m.i32(p + 0x940) < ((t + r - 8) | 0)) return false;
      m.w32(G118, R.randLogged(m, p, (m.i32(p + 0xb9c) + 2) | 0));
      if (A.actionInSet(m.i32(p + 0x8f4)) && m.i32(G118) > ((m.i32(p + 0x940) - tick() + 0x10) | 0)) return false;
      const lag = r === 0 ? 4 : r < 5 ? 3 : r < 10 ? 2 : r < 15 ? 1 : 0;
      const a = m.u32(p + 0xaac);
      if (a !== 0 && a === m.u32(mt + 0x42408) && ((m.i32(a + 0x24) + lag) | 0) <= tick()) {
        if (!A.actionInSet(m.i32(p + 0x8f4))) return false;
      }
      if (m.i32(p + 0x64) <= 0x64) return false;
      const e = m.i32(p + 0x8fc), h = div(r, 2);
      if (e <= ((tick() - 0x28) | 0)) return false;
      if (e <= ((m.i32(mt + 0xe8) + h - 4) | 0)) return false;
      return e > ((m.i32(ball() + 4) + h - 4) | 0);
    };

    // 008e1e8e .. 008e20c6: the distance rules (MATCH +0xc8 clear); SKIP,
    // LIST or undefined (on to the drawn rules).
    const nearGoal = (p, r, chase) => {
      if (p !== m.u32(mt + 0x423dc) && ((m.i32(p + 0xabc) + 4) | 0) > tick() && r > 3) { ok = 0; return LIST; }
      if (isRun(m.i32(p + 0x8f4))) {
        const t = tick();
        if (t === m.i32(p + 0x8d0) || t === m.i32(p + 0x34)) { ok = 0; return LIST; }
      }
      const dist = Mv.distanceTo(m, p, m.i32(mt + 0x6d0), m.i32(mt + 0x6d4), 1);
      let cap = lim;
      if (A.nearOwnEnd(m, p, m.i32(mt + 0x6d4), 300) ||
          (A.nearOwnEnd(m, p, m.i32(mt + 0x6d4), 0x1c2) && QC.hasFlag60(m, p) === 0)) {
        if (lim <= 0x96) cap = 0x96;
      }
      if (chase !== 0 && (dist > 0x32 || p === m.u32(mt + 0x42410))) {
        let check;
        if (m.i32(ball() + 4) !== m.i32(mt + 0xc0)) check = true;
        else check = m.u32(mt + 0x42408) !== 0 && A.winningBall(m, m.u32(mt + 0x42408));
        if (check) {
          const s = m.i32(p + 0x8f4);
          if ((s === 0x192 || s === 0x1ad || s === 0x1ae || s === 0x1af || s === 0x1b0 || s === 0x194 || s === 0x195)) {
            const t = tick();
            if (m.i32(p + 0x34) > t && t < ((m.i32(p + 0x24) + 8) | 0)) return SKIP;
          }
        }
      }
      if (dist <= cap && p !== m.u32(mt + 0x42410) && p !== m.u32(mt + 0x42414)) {
        const t = tick();
        const thr = (Math.imul((m.i32(p + 0x940) - t) | 0, 3) + 0x14) | 0;
        let far = false;
        if (r <= thr && (m.u8(p + 0x882) & 1) === 0 && dist > 0x1e && m.i32(p + 0x34) < t) {
          if (!S.ownBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c)) || dist > div(cap, 3)) far = true;
        }
        if (!far) {
          if (dist <= div(cap, 2)) ok = 0;
          return LIST;
        }
      }
      if (chase === 0 && dist < 0x12c) {
        const c = m.i32(p + 0x940), t = tick();
        const thr = (Math.imul((c - t) | 0, 3) + 0x14) | 0;
        if (r > thr && c <= ((t - 2) | 0)) {
          const a = m.u32(p + 0xaac);
          if (a !== 0 && (m.i32(a + 0x24) > m.i32(p + 0x24) || a === m.u32(mt + 0x42408))) { ok = 0; return LIST; }
        }
      }
      return undefined;
    };

    // 008e20c6 .. 008e2329: the drawn rules.
    const drawn = (p, r, side, chase) => {
      const a1 = R.randLogged(m, p, (m.i32(p + 0xb90) + 5) | 0);
      const a2 = R.randLogged(m, p, (m.i32(p + 0xb9c) + 2) | 0);
      log(a1);
      log(a2);
      const thr = (Math.imul((m.i32(p + 0x940) - tick()) | 0, 3) + 0x14) | 0;
      if (r > thr && m.u32(mt + 0x42408) !== 0) {
        const q = m.u32(mt + 0x42408);
        if ((m.u8(p + 0x882) & 1) !== 0 && m.i32(ball() + 4) === m.i32(mt + 0xc0)) { ok = 0; return LIST; }
        if (((a2 + a1) | 0) > thr) {
          if (S.distanceToPerson(m, p, q, 1) < 0x32 || m.u32(p + 0xaa8) === m.u32(mt + 0x42408)) { ok = 0; return LIST; }
        }
      }
      const b = ball();
      if (m.u32(b + 0x3ef0) === m.u32(p + 0x70) && (m.u8(p + 0x882) & 1) !== 0) { ok = 0; return LIST; }
      if (r === 0) return SKIP;
      const team = () => m.u32(mt + 0x88 + 4 * side);
      if (chase === 0 && A.flag882Any(m, p, 6)) {
        if (Q.ballInBox(m, b, team(), true) || ((tick() - m.i32(p + 0x940)) | 0) > div(0x1e, r)) { ok = 0; return LIST; }
      }
      if ((m.u8(p + 0x882) & 1) !== 0) {
        if (Q.ballInLast30(m, ball(), team(), true) || isRun(m.i32(p + 0x8f4))) { ok = 0; return LIST; }
      }
      if (m.i32(p + 0x24) <= m.i32(mt + 0xe8)) return LIST;
      const t = tick();
      if (!(m.i32(p + 0x9c8) > t)) {
        if (m.i32(p + 0x940) <= ((t - 8) | 0)) return LIST;
        if (m.i32(p + 0x34) <= t) return LIST;
      }
      if (m.u32(m.u32(p + 0x6c) + 0x52c) === p && m.i32(p + 0x940) <= ((t - 8) | 0)) { ok = 0; return LIST; }
      const q = R.randLogged(m, p, (m.i32(p + 0xb94) + 2) | 0);
      log(q);
      if (q === 0) return SKIP;
      if (m.i32(p + 0x8f4) !== 0x193) {
        const keeperY = () => m.i32(m.u32(m.u32(p + 0x70) + 0x52c) + 0x4c);
        if (m.u8(p + 0x5b) !== 0) {
          if (!(m.i32(p + 0x4c) > keeperY())) return SKIP;
        } else if (!(m.i32(p + 0x4c) < keeperY())) return SKIP;
      }
      if (!bit9()) return SKIP;
      if (((tick() - m.i32(p + 0x940)) | 0) > div(0x14, q)) return LIST;
      return SKIP;
    };

    for (let side = 0; side < 2; side++) {
      const t = m.u32(mt + 0x88 + 4 * side);
      const n = m.u8(t + 0x528);
      for (let j = 0; j < n; j++) {
        const p = m.u32((t + 0x4cc + 4 * j) >>> 0);
        if (visit(p, side) === LIST) SH.listAdd(m, p);
      }
    }
    m.w32(mt + 0x4279c, div(m.i32(mt + 0x4279c), cnt));
    m.w32(mt + 0x427a0, div(m.i32(mt + 0x427a0), cnt));
    if (added && m.u8(mt + 0x42768) === 1) return 0;
    if (ok) { OL.markList(m, mt); return 0; }
    return m.u8(mt + 0x42768);
  }

  const api = { pickActors };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMOuterActors = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
