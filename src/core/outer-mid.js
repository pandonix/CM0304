// Phase P3, stream M2: functions of the match's outer layer (batch M5)
// one level above outer-leaves.js, ported from cm0304.exe 4.1.5 and
// compared with it function by function (tools/match-oracle/groups_p3m2.py).
// Addresses are 4.1.5 entry points; the 4.1.0 partner follows in brackets.
//
// Fields used here beyond those named in outer-leaves.js:
//   MATCH +0x4267c the fittest player of the match (by condition +0xa8c);
//     +0x4277c a byte the substitutes' record byte +0x1f is held against;
//     +0x90 the statistics block (+0xd0 a copy of the record dword +4).
//   MATCH_TEAM +0x564 the signed count of the squad looked at by 008d1e30;
//     +0x52c the front player; +0x444 the manager (+0x8cc a goal margin).
//   MATCH_PLAYER +0x818 a signed byte kept in 0..20 (raised or lowered by
//     the half-time talks 00963b40 / 00963d20).
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const Q = node ? require('./query.js') : root.CMQuery;
  const Ca = node ? require('./cached.js') : root.CMCached;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const FM = node ? require('./fourd-more.js') : root.CMFourDMore;
  const PA = node ? require('./pathing.js') : root.CMPathing;
  const G = node ? require('./fourc-gates.js') : root.CMFourCGates;
  const IP = node ? require('./intercept-point.js') : root.CMInterceptPoint;
  const SH = node ? require('./squad-helpers.js') : root.CMSquadHelpers;
  const OL = node ? require('./outer-leaves.js') : root.CMOuterLeaves;

  const { div } = C;
  const i8 = v => (v << 24) >> 24;
  const TEMP_A = 0x00dbf118, TEMP_D = 0x00ea5a8c;

  // A draw of the MATCH's RANDOM below n, handed to the random logger when
  // one is set (the original inlines 00982790 and the logger call).
  // `add` is added before the value is logged.
  function drawLogged(m, mt, n, add = 0) {
    const v = (R.randomBelow(m, mt + R.MATCH_RANDOM, n | 0) + add) | 0;
    if (m.u32(mt + R.MATCH_RANDOM_LOG) !== 0) {
      if (!m.hooks.randLog) throw new Error('random logger set but no hook installed');
      m.hooks.randLog(v);
    }
    return v;
  }

  // 008d1e30 (008c78e0): for both squads, the shown condition (record byte
  // +0x22, tenths of +0xa8c clamped to 1..10) of every one of the first
  // +0x564 members, and of those among the starting eleven or the
  // substitutes allowed by the record byte +0x1f, the fittest one is kept
  // at MATCH +0x4267c. (A manager object at +0xd34 would be asked through
  // its vtable; the kick-off clears that field and nothing in a match sets
  // it, so the port refuses it.)
  function shownCondition(m, mt) {
    let best = 0;
    for (let side = 0; side < 2; side++) {
      const slot = (mt + 0x88 + 4 * side) >>> 0;
      if (m.i8(m.u32(slot) + 0x564) <= 0) continue;
      let k = 0;
      do {
        const p = m.u32((m.u32(slot) + 0x4cc + 4 * k) >>> 0);
        let v = div((m.i32(p + 0xa8c) + 500) | 0, 1000);
        v = v < 1 ? 1 : (v > 10 ? 10 : v);
        m.w8(m.u32(p + 0xc60) + 0x22, v);
        let take = k < 11;
        if (!take) {
          const c = m.i8(m.u32(p + 0xc60) + 0x1f);
          take = c >= 1 && c <= ((m.u8(mt + 0x4277c) - 10) | 0);
        }
        if (take) {
          if (m.u32(m.u32(m.u32(p + 0x6c) + 0x444) + 0xd34) !== 0) {
            throw new Error('008d1e30: manager object +0xd34 set (virtual call not ported)');
          }
          if (m.u32(mt + 0x4267c) === 0 || m.i32(p + 0xa8c) > best) {
            best = m.i32(p + 0xa8c);
            const st = m.u32(mt + 0x90);
            m.w32(mt + 0x4267c, p);
            m.w32(st + 0xd0, m.u32(m.u32(p + 0xc60) + 4));
          }
        }
        k++;
      } while (k < m.i8(m.u32(slot) + 0x564));
    }
  }

  // The goal difference of the team as a signed byte (own goals +0x4ac and
  // +4 against the opponents').
  function margin(m, t) {
    const o = m.u32(t + 0x28);
    const a = m.u8(o + 0x4ac), b = m.u8(t + 0x4ac), c = m.u8(o + 4);
    return i8(b - a - c + m.u8(t + 4));
  }

  // Sets +0x818 to old + d (as a byte), kept in 0..20, and refreshes the
  // cached attributes.
  function addSpirit(m, p, d) {
    const v = i8(m.u8(p + 0x818) + d);
    m.w8(p + 0x818, v);
    m.w8(p + 0x818, v < 0 ? 0 : (v > 20 ? 20 : v));
    Ca.refreshCachedAttributes(m, p, 0);
  }

  // 00963b40 (009577e0): a lift for every squad member: a draw against the
  // player's +0x818 decides whether his +0xc44 / +0x368 make him respond
  // to the score (manager's margin +0x8cc); the draw (halved off the
  // pitch) is added to +0x818.
  function talkUp(m, t) {
    const diff = margin(m, t);
    const n = m.u8(t + 0x528);
    for (let k = 0; k < n; k++) {
      const p = m.u32(t + 0x4cc + 4 * k);
      const r0 = drawLogged(m, m.u32(t + 0x62c), 10);
      m.w32(TEMP_A, r0);
      let v;
      const own = i8(R.randLogged(m, p, m.i8(p + 0x818)));
      if (own < m.i32(TEMP_A) && (m.i32(p + 0xc44) > 6 || m.i32(p + 0x368) > 10)) {
        const g = m.i32(m.u32(t + 0x444) + 0x8cc);
        if (diff <= g) v = drawLogged(m, m.u32(t + 0x62c), 5);
        else {
          const d = (diff - m.i32(m.u32(t + 0x444) + 0x8cc)) | 0;
          v = drawLogged(m, m.u32(t + 0x62c), (Math.imul(d, d) + 10) | 0);
        }
      } else {
        const g = m.i32(m.u32(t + 0x444) + 0x8cc);
        if (g < diff) v = drawLogged(m, m.u32(t + 0x62c), Math.imul((diff - g) | 0, 5));
        else v = drawLogged(m, m.u32(t + 0x62c), 3);
      }
      let d = i8(v);
      if (d === 0) continue;
      if (m.u8(p + 0x8a6) !== 1) {
        d = i8((d / 2) | 0);
        if (d === 0) continue;
      }
      addSpirit(m, p, d);
    }
  }

  // 00963d20 (009579c0): the opposite talk: a draw of 10..19 against the
  // player's +0x818 and his +0xc3c (with the margin) decides how much
  // +0x818 drops; +0xc40 / +0x384 and one more draw can halve the drop.
  function talkDown(m, t) {
    const diff = margin(m, t);
    const n = m.u8(t + 0x528);
    for (let k = 0; k < n; k++) {
      const p = m.u32(t + 0x4cc + 4 * k);
      const r0 = drawLogged(m, m.u32(t + 0x62c), 10, 10);
      m.w32(TEMP_A, r0);
      let v;
      if (i8(R.randLogged(m, p, m.i8(p + 0x818))) > m.i32(TEMP_A)
        && ((R.randLogged(m, p, m.i32(p + 0xc3c)) + diff) | 0) < m.i32(TEMP_A)) {
        if (diff < m.i32(m.u32(t + 0x444) + 0x8cc)) {
          const d = (diff - m.i32(m.u32(t + 0x444) + 0x8cc)) | 0;
          v = drawLogged(m, m.u32(t + 0x62c), (Math.imul(d, d) + 10) | 0);
          const c40 = m.i32(p + 0xc40);
          if (c40 > 6 && m.i32(p + 0x384) > 0x16 && R.randLogged(m, p, c40) !== 0) v = (i8(v) / 2) | 0;
        } else v = drawLogged(m, m.u32(t + 0x62c), 5);
      } else {
        const g = m.i32(m.u32(t + 0x444) + 0x8cc);
        if (diff > g) {
          v = drawLogged(m, m.u32(t + 0x62c), Math.imul((g - diff) | 0, 5));
          const c40 = m.i32(p + 0xc40);
          if (c40 > 6 && R.randLogged(m, p, c40) !== 0) v = (i8(v) / 2) | 0;
        } else v = drawLogged(m, m.u32(t + 0x62c), 3);
      }
      let d = i8(v);
      if (d === 0) continue;
      if (m.u8(p + 0x8a6) !== 1) {
        d = i8((d / 2) | 0);
        if (d === 0) continue;
      }
      if (d < 0) d = i8(-d);
      addSpirit(m, p, -d);
    }
  }

  // The front player of the side not attacking upwards (+0x5ebc), read
  // through the two team slots the way the original does.
  const otherTeam = (m, mt) => (m.u32(mt + 0x5ebc) === m.u32(mt + 0x88) ? m.u32(mt + 0x8c) : m.u32(mt + 0x88));

  // 00972850 (00965f10): the linesman (this) at +0x48.. runs along his
  // touchline to the line of play: the deeper of the front player's two
  // y's (+0x4c / +0x3c) of the defending side, unless his own +0x84 is
  // past it (60 either way), or 40 off the MATCH's +0x6e4 at a stop of
  // kind 5 (008d1df0); x is the touchline (20 outside on the far side).
  function linesmanRun(m, p) {
    FM.positionNow(m, p, p + 0x48, p + 0x4c, p + 0x50, p + 0x54, p + 0xb8);
    let x, y;
    if (Mv.isMatch70(m, p)) {
      x = -0x14;
      if (Q.queryDF0(m, m.u32(p + 0x68))) y = (m.i32(m.u32(p + 0x68) + 0x6e4) - 0x28) | 0;
      else {
        const f = m.u32(m.u32(m.u32(p + 0x68) + 0x5ebc) + 0x52c);
        let line;
        if (m.i32(f + 0x4c) < m.i32(f + 0x3c)) line = m.i32(m.u32(m.u32(m.u32(p + 0x68) + 0x5ebc) + 0x52c) + 0x4c);
        else line = m.i32(m.u32(m.u32(m.u32(p + 0x68) + 0x5ebc) + 0x52c) + 0x3c);
        y = (m.i32(p + 0x84) - 0x3c) | 0;
        if (y >= line) {
          const g = m.u32(m.u32(m.u32(p + 0x68) + 0x5ebc) + 0x52c);
          y = m.i32(g + 0x4c) < m.i32(g + 0x3c) ? m.i32(f + 0x4c) : m.i32(f + 0x3c);
        }
      }
    } else {
      x = (m.i32(m.u32(m.u32(p + 0x68) + 0x7c) + 0xc) + 0x14) | 0;
      if (Q.queryDF0(m, m.u32(p + 0x68))) y = (m.i32(m.u32(p + 0x68) + 0x6e4) + 0x28) | 0;
      else {
        const mt = m.u32(p + 0x68);
        const front = () => {
          const a = otherTeam(m, mt), b = otherTeam(m, mt);
          const ya = m.i32(m.u32(a + 0x52c) + 0x4c), yb = m.i32(m.u32(b + 0x52c) + 0x3c);
          return ya > yb ? m.i32(m.u32(otherTeam(m, mt) + 0x52c) + 0x4c) : m.i32(m.u32(otherTeam(m, mt) + 0x52c) + 0x3c);
        };
        const line = front();
        y = (m.i32(p + 0x84) + 0x3c) | 0;
        if (y <= line) y = front();
      }
    }
    let d = (y - m.i32(p + 0x4c)) | 0;
    m.w32(TEMP_D, d);
    if (d <= 0) d = -d | 0;
    if (d > 0x78) {
      PA.planPath(m, p, x, y, Mv.paceA(m, p), 0x10, -1, 0);
      return;
    }
    d = (y - m.i32(p + 0x4c)) | 0;
    m.w32(TEMP_D, d);
    if (d <= 0) d = -d | 0;
    const sp = d > 0x50 ? Mv.paceA(m, p) : Mv.paceB(m, p);
    PA.planPath(m, p, x, y, sp, 0x2000, -1, 0);
  }

  // 00972ad0 (00966190): the referee (this) heads for a point between the
  // MATCH point (+0x6d0, +0x6d4) and the ball, or near his own spot on a
  // restart, weighted a third towards the MATCH's +0x4279c / +0x427a0,
  // kept 100 off the pitch edges (+0x7c width, +0x78 length). Before
  // phase 0xdd a loose ball's spot replaces x by the mean of the ball's
  // and the point's y (the original's own slip; 4.1.0 always did this,
  // 4.1.5 moves the point half way to the ball from phase 0xdd).
  function refereeRun(m, p) {
    FM.positionNow(m, p, p + 0x48, p + 0x4c, p + 0x50, p + 0x54, p + 0xb8);
    if (m.u8(m.u32(p + 0x68) + 0xec) !== 0) return;
    let mt = m.u32(p + 0x68);
    let x = m.i32(mt + 0x6d0), y = m.i32(mt + 0x6d4);
    let restart = Q.queryC00(m, mt) & 0xff;
    if (!restart) {
      const h = m.u32(m.u32(p + 0x68) + 0x423f8);
      if (h !== 0 && (m.u8(h + 0x882) & 1) && (A.nearOwnEnd(m, h, m.i32(h + 0x4c), 0x1c2) & 0xff)) restart = 1;
    }
    if (restart) {
      const a = m.i32(p + 0x84);
      x = m.i32(p + 0x80);
      y = m.i32(m.u32(p + 0x68) + 0x6d4) < a ? (a + 0xc8) | 0 : (a - 0xc8) | 0;
    } else if ((Q.queryCB0(m, m.u32(p + 0x68)) & 0xff) && m.u32(m.u32(p + 0x68) + 0x5ec0) !== 0
      && A.teamList(m, m.u32(m.u32(p + 0x68) + 0x5ec0), 0) !== 0) {
      x = m.i32(p + 0x80);
      y = m.i32(m.u32(p + 0x68) + 0x6e4);
    } else if (Q.queryD20(m, m.u32(p + 0x68)) & 0xff) {
      x = m.i32(p + 0x80);
      y = m.i32(m.u32(p + 0x68) + 0x6e4);
    } else if (Q.queryDA0(m, m.u32(p + 0x68)) & 0xff) {
      x = m.i32(p + 0x80);
      y = m.i32(m.u32(p + 0x68) + 0x6e4);
    } else {
      const ball = m.u32(m.u32(p + 0x68) + 0x68);
      if (m.i32(ball + 8) > m.i32(ball + 0x3f20)) {
        const bx = m.i32(m.u32(m.u32(p + 0x68) + 0x68) + 0x30);
        x = ((bx / 2) | 0) + ((x / 2) | 0) | 0;
        const late = m.u16(m.u32(p + 0x68) + 6) >= 0xdd;
        const by = m.i32(ball + 0x34);
        if (late) y = ((by / 2) | 0) + ((y / 2) | 0) | 0;
        else x = ((by / 2) | 0) + ((y / 2) | 0) | 0;
      }
    }
    mt = m.u32(p + 0x68);
    x = (div(m.i32(mt + 0x4279c), 3) + div((x + x) | 0, 3)) | 0;
    y = (div(m.i32(mt + 0x427a0), 3) + div((y + y) | 0, 3)) | 0;
    if (m.u32(mt + 0x5ed4) === m.u32(mt + 0x5ebc)) {
      if (Q.queryDF0(m, mt) & 0xff) {
        x = (m.i32(p + 0x80) + 0x64) | 0;
        y = (m.i32(p + 0x78) - 0xc8) | 0;
      } else {
        const c = m.i32(m.u32(p + 0x68) + 0x427a0);
        if (y <= c) y = c;
        if (y < m.i32(p + 0x84)) { x = (x + 0x64) | 0; y = (y - 0x64) | 0; }
        else { x = (x - 0x64) | 0; y = (y - 0x64) | 0; }
      }
    } else if (Q.queryDF0(m, mt) & 0xff) {
      x = (m.i32(p + 0x80) + 0x64) | 0;
      y = 0xc8;
    } else {
      const c = m.i32(m.u32(p + 0x68) + 0x427a0);
      if (y >= c) y = c;
      x = y < m.i32(p + 0x84) ? (x + 0x64) | 0 : (x - 0x64) | 0;
      y = (y + 0x64) | 0;
    }
    if (x < 0x64) x = 0x64;
    else { const e = (m.i32(p + 0x7c) - 0x64) | 0; if (x > e) x = e; }
    if (y < 0x64) y = 0x64;
    else { const e = (m.i32(p + 0x78) - 0x64) | 0; if (y > e) y = e; }
    PA.planPath(m, p, x, y, Mv.paceA(m, p), 0x100004, -1, 0);
  }

  // |ball x (+0x48) - goal centre x (pitch +0x10)|, left in TEMP_D signed.
  function offCentre(m, mt, ball) {
    const d = (m.i32(ball + 0x48) - m.i32(m.u32(mt + 0x7c) + 0x10)) | 0;
    m.w32(TEMP_D, d);
    return d > 0 ? d : -d | 0;
  }
  // The shooter's team (+0x1dc's +0x6c) books a share of the MATCH word at
  // `off` (0095dd70) when there is a shooter.
  function book(m, mt, off) {
    const q = m.u32(mt + 0x1dc);
    if (q !== 0) A.addTeam598(m, m.u32(q + 0x6c), m.i32(mt + off));
  }
  const PENALTY_KINDS = new Set([0x132, 0x133, 0x134, 0x135, 0x137]);

  // 008ce980 (008c4430): the commentary code of a shot's end by where the
  // ball (+0x68) went: with `saved` set, 0x2123/0x2124 (held or not, +0x3efc)
  // when a keeper got it (+0x3ef8 >= 0), else 0x2125/0x2126 (wide by more
  // than 40); without it, a goal (+0x3f10 == 700: 0x1f82, 0x1f83 after a
  // set piece +0x1a0), a post (+0x3f0c >= 0: 0x1fcc), or the miss by its
  // width and height (+0x50 against 27, 32 and 47). Some outcomes add a
  // share (MATCH +0xa0f54 / 58 / 60) to the shooter's team (+0x598).
  function shotOutcome(m, mt, saved) {
    const ball = m.u32(mt + 0x68);
    if (saved & 0xff) {
      if (m.i32(ball + 0x3ef8) > -1) return 0x2123 + (m.u32(ball + 0x3efc) !== 0 ? 1 : 0);
      return 0x2125 + (offCentre(m, mt, ball) > 0x28 ? 1 : 0);
    }
    if (m.i32(ball + 0x3f10) === 0x2bc) {
      book(m, mt, 0xa0f54);
      return PENALTY_KINDS.has(m.i32(mt + 0x1a0)) ? 0x1f83 : 0x1f82;
    }
    if (m.i32(ball + 0x3f0c) > -1) { book(m, mt, 0xa0f58); return 0x1fcc; }
    const wide = offCentre(m, mt, ball);
    const b2 = m.u32(mt + 0x68);
    if (wide > 0x64) return m.i32(b2 + 0x50) > 32 ? 0x1fc2 : 0x1fbf;
    if (m.i32(b2 + 0x3ef8) > -1) {
      book(m, mt, 0xa0f58);
      return 0x1fc8 + (m.u32(m.u32(mt + 0x68) + 0x3efc) !== 0 ? 1 : 0);
    }
    if (offCentre(m, mt, b2) > 0x32) {
      book(m, mt, 0xa0f60);
      const h = m.i32(m.u32(mt + 0x68) + 0x50);
      return h > 47 ? 0x1fc2 : (h > 32 ? 0x1fc5 : 0x1fc3);
    }
    book(m, mt, 0xa0f58);
    const b3 = m.u32(mt + 0x68);
    if (m.i32(b3 + 0x50) > 47) return PENALTY_KINDS.has(m.i32(mt + 0x1a0)) ? 0x1fc1 : 0x1fc0;
    const w = (offCentre(m, mt, b3) - 0x28) | 0;
    const h = m.i32(m.u32(mt + 0x68) + 0x50);
    if (w >= h - 27) return 0x1fc6;
    return h > 32 ? 0x1fc4 : 0x1fc7;
  }

  // 008cff50 (008c5a00): the player of either squad (on the pitch, not
  // sent off, not the referee's +0x88 while MATCH +0x100 is ahead of the
  // tick) with the lowest score (+0x64 and the manager's instructions,
  // +0xaa7 marks, a draw on +0xbac against +0xc0, the restart taker) is
  // sent after the ball: with `intercept`, to his interception point
  // (0090f900; none: 0 is returned), else to the MATCH point, at his pace
  // (008f90d0), action 0x1de. With the interception before phase 0xcc the
  // ball's path end (+8) is cut to his arrival tick, from 0xcc the event
  // slot of that tick is counted instead. Returns the player.
  function sendChaser(m, mt, intercept) {
    let best = 0, bestScore = 0;
    for (let side = 0; side < 2; side++) {
      const t = m.u32(mt + 0x88 + 4 * side);
      const n = m.u8(t + 0x528);
      for (let k = 0; k < n; k++) {
        const p = m.u32(t + 0x4cc + 4 * k);
        if (m.u8(p + 0x8a6) !== 1 || m.i32(p + 0x8f4) === 0x1df) continue;
        if (p === m.u32(m.u32(mt + 0x78) + 0x88) && m.i32(mt + 0x100) > m.i32(mt + 0xb0)) continue;
        const e = m.i32(p + 0x64);
        let s = e < 0x3c ? (e - 0x3c) | 0 : e;
        const mg = m.u32(t + 0x444);
        if (m.u8(mg + 0x890) !== 0) s = (s - 0xc8) | 0;
        else if (m.u8(mg + 0x880) !== 0) s = (s + Math.imul((0x28 - m.i32(p + 0xc38)) | 0, 10)) | 0;
        else s = (s + Math.imul((10 - m.i32(mg + 0x884)) | 0, 10)) | 0;
        if (m.u8(p + 0xaa7) !== 0) {
          if ((m.u32(mt + 0x6c8) & 0x400) === 0) s = (s - 0x32) | 0;
          else if ((m.u8(p + 0x882) & 1) && e < 0xc8) s = (s - 0x1f4) | 0;
          else s = (s - 0xc8) | 0;
        }
        const a = R.randLogged(m, p, m.i32(p + 0xbcc));
        const b = R.randLogged(m, p, 0xc8);
        const r = R.randLogged(m, p, a > b ? (m.i32(p + 0xbac) + 0x14) | 0 : (m.i32(p + 0xbac) + 2) | 0);
        m.w32(TEMP_A, r);
        if (m.u32(mt + R.MATCH_RANDOM_LOG) !== 0) {
          if (!m.hooks.randLog) throw new Error('random logger set but no hook installed');
          m.hooks.randLog(r);
        }
        if (A.teamList(m, m.u32(p + 0x6c), 0) !== p && m.i32(p + 0x8f4) !== 0x1de
          && m.i32(p + 0xc0) > Math.imul((m.i32(TEMP_A) + 8) | 0, 0x64)) s = (s + 0x64) | 0;
        if (p === m.u32(mt + 0x42424)) s = (s - 0x64) | 0;
        if (best === 0 || s < bestScore) { best = p; bestScore = s; }
      }
    }
    FM.dropMark(m, best);
    if (intercept & 0xff) {
      // the three out cells of 0090f900 are zeroed stack words of the original
      const sv = G.sinkView(m, 0xc);
      const X = G.SINK, Y = G.SINK + 4, H = G.SINK + 8;
      const tick = IP.interceptPoint(sv, best, X, Y, H, 0x19088) | 0;
      if (tick === -1) return 0;
      const sp = OL.managedPace(m, best);
      PA.runTo(m, best, sv.i32(X), sv.i32(Y), sp, 0x10);
      m.w32(best + 0x8f4, 0x1de);
      if (m.u16(mt + 6) < 0xcc) {
        const ball = m.u32(mt + 0x68);
        const at = m.i32(best + 0x34), end = m.i32(ball + 8);
        m.w32(ball + 8, at < end ? at : end);
      } else {
        const slot = (mt + Math.imul(tick, 4) + 0x43190) >>> 0;
        m.w32(slot, (m.i32(slot) + 1) | 0);
      }
      return best;
    }
    const sp = OL.managedPace(m, best);
    PA.runTo(m, best, m.i32(mt + 0x6d0), m.i32(mt + 0x6d4), sp, 0x10);
    m.w32(best + 0x8f4, 0x1de);
    return best;
  }

  // 00901600 (008f6e50): the player's mood shifts with the score (team
  // +0x24 words compared, own and opponents' goals +0x4ac): ahead or level
  // to win (008cd730 / 008cd7c0) his +0xb44 moves by +0xc40 and a few
  // attributes (+0xbac, +0xbf4, +0xb98, +0xb94, +0xb90, +0xbc4) may drop
  // by one (never below 1); behind (008cd830 / 008f4360) +0xbac, +0xb90
  // may rise and +0xc48 drop, on draws against his +0xc44 / +0xc3c /
  // +0xc40 / +0xc48.
  function moodShift(m, p) {
    const a = m.i16(m.u32(p + 0x70) + 0x24), e = m.i16(m.u32(p + 0x6c) + 0x24);
    let k = 0;
    if (e > ((a + 0x4e2) | 0)) k = 3;
    else if (e > ((a + 0x2ee) | 0)) k = 1;
    else if (e > ((a - 0x2ee) | 0)) k = -1;
    else if (e > ((a - 0x4e2) | 0)) k = -3;
    const sub1 = off => { const v = m.i32(p + off); if (v > 1) m.w32(p + off, (v - 1) | 0); };
    if (!((Ca.teamCompare(m, m.u32(p + 0x6c), 0, true) & 0xff) || (OL.winsTie(m, m.u32(p + 0x6c), 0) & 0xff))) {
      if (!((Ca.teamCompare(m, m.u32(p + 0x6c), 0, false) & 0xff) || (SH.behindOnTie(m, m.u32(p + 0x6c), 0) & 0xff))) return;
      const r = R.randLogged(m, p, m.i32(p + 0xc44));
      if (r > ((m.i8(m.u32(p + 0x6c) + 0x4ac) - m.i8(m.u32(p + 0x70) + 0x4ac) + k + 0xf) | 0)) {
        m.w32(p + 0xbac, (m.i32(p + 0xbac) + 1) | 0);
      }
      if ((m.u8(p + 0x882) & 1) && R.randLogged(m, p, m.i32(p + 0xc3c)) !== 0) {
        const v = m.i32(p + 0xb90);
        if (v < 0x14) m.w32(p + 0xb90, (v + 1) | 0);
      }
      if (m.i32(p + 0xc40) >= 0xf) return;
      const lim = (m.i8(m.u32(p + 0x70) + 0x4ac) + 0xa) | 0;
      const c48 = m.i32(p + 0xc48);
      if (c48 >= lim) return;
      if (R.randLogged(m, p, c48) !== 0) return;
      sub1(0xc48);
      return;
    }
    if (R.randLogged(m, p, m.i32(p + 0xc40)) === 0) {
      const add = v => { m.w32(p + 0xb44, (m.i32(p + 0xb44) + v) | 0); };
      const a384 = m.i32(p + 0x384);
      const wing = () => ((m.u8(p + 0x882) & 0x60) !== 0 || (m.u8(p + 0x884) & 0x60) !== 0)
        && ((m.i32(p + 0x850) << 1) | 0) > m.i32(p + 0x854);
      if (a384 < 0x15 && m.i32(p + 0x368) < ((m.i8(m.u32(p + 0x6c) + 0x4ac) + 0xa) | 0)) add((m.i32(p + 0xc40) - 0x1e) | 0);
      else if (a384 < 0x18 && (() => {
        const lim = (m.i8(m.u32(p + 0x6c) + 0x4ac) + 0xa) | 0;
        const v = m.i32(p + 0x368);
        return v < lim || m.i32(p + 0x854) > ((v + 0xa) | 0);
      })()) add((m.i32(p + 0xc40) - 0x19) | 0);
      else if (wing()) {
        const d = (m.i32(p + 0xc40) - 0x19) | 0;
        m.w32(p + 0xb44, (m.i32(p + 0xb44) + d) | 0);
      } else add((m.i32(p + 0xc40) - 0x14) | 0);
    }
    const g = m.i8(m.u32(p + 0x6c) + 0x4ac);
    if (g === 0) return;
    let rec = m.u32(p + 0xc60), own = m.u32(p + 0x6c);
    const c40 = m.i32(p + 0xc40);
    if (c40 < ((m.u8(rec + 0xe) + g + k + 0xf) | 0)) {
      rec = m.u32(p + 0xc60);
      own = m.u32(p + 0x6c);
      const r = R.randLogged(m, p, c40);
      if (r < ((m.i8(own + 0x4ac) + m.u8(rec + 0xe) + 5) | 0)) { sub1(0xbac); sub1(0xbf4); }
    }
    if (m.i32(p + 0xc44) < ((m.i8(own + 0x4ac) + k + m.u8(rec + 0xe) + 0xa) | 0)) sub1(0xb98);
    if (!(((m.u8(p + 0x882) & 0x60) !== 0 || (m.u8(p + 0x884) & 0x60) !== 0)
      && ((m.i32(p + 0x850) << 1) | 0) > m.i32(p + 0x854))) return;
    const r = R.randLogged(m, p, m.i32(p + 0xc40));
    if (r < ((m.u8(m.u32(p + 0xc60) + 0xe) + k + m.i8(m.u32(p + 0x6c) + 0x4ac) + 0xa) | 0)) {
      sub1(0xb94); sub1(0xbac); sub1(0xb90); sub1(0xbc4); sub1(0xb98);
    }
  }

  const api = { shownCondition, talkUp, talkDown, linesmanRun, refereeRun, shotOutcome, sendChaser, moodShift };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMOuterMid = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
