// Phase P3, stream M1: small helpers of the match's outer layer (batch M5:
// the step driver around MATCH::simulate), ported from cm0304.exe 4.1.5 and
// compared with it function by function (tools/match-oracle/groups_p3m1.py).
// Addresses are 4.1.5 entry points; the 4.1.0 partner follows in brackets.
//
// Fields used here beyond those named in act-common.js:
//   MATCH_TEAM +0x4cc the squad (u8 count +0x528); +0x28 the opponents;
//     +0x4ac and +0x4 two signed bytes summed when the score is compared.
//   MATCH_PLAYER +0x8a6 on the pitch (1); +0x882 a word of position flags;
//     +0xaa4 a byte counter; +0x9c8 / +0x9cc / +0x9cd fields of the people
//     in the MATCH list.
//   MATCH +0x426a0 a list of people (signed byte count +0x42768);
//     +0x423f8 the ball player (0 when the ball is loose); +0x6c8 the flag word;
//     +0x3fee5 a byte table of 0x2d8-byte rows.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const B = node ? require('./ball.js') : root.CMBall;
  const Q = node ? require('./query.js') : root.CMQuery;
  const Ca = node ? require('./cached.js') : root.CMCached;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const AP = node ? require('./act-player.js') : root.CMActPlayer;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const O = node ? require('./positions.js') : root.CMPositions;
  const SH = node ? require('./squad-helpers.js') : root.CMSquadHelpers;
  const EV = node ? require('./events.js') : root.CMEvents;
  const SP = node ? require('./string-pool.js') : root.CMStringPool;
  const G = node ? require('./fourc-gates.js') : root.CMFourCGates;
  const FM = node ? require('./fourd-more.js') : root.CMFourDMore;

  const SQUAD = 0x4cc, SQUAD_N = 0x528;
  const LIST = 0x426a0, LIST_N = 0x42768;
  const b = v => (v ? 1 : 0);

  // Calls f on every squad member on the pitch; each pointer is read when
  // its turn comes.
  function eachOnPitch(m, t, f) {
    const n = m.u8(t + SQUAD_N);
    for (let k = 0; k < n; k++) {
      const p = m.u32(t + SQUAD + 4 * k);
      if (m.u8(p + 0x8a6) === 1) f(p);
    }
  }

  // 0095d850 (00951520): a checksum of the squad's positions: the xor of
  // every member's x, y and signed word +0x50.
  function squadChecksum(m, t) {
    const n = m.u8(t + SQUAD_N);
    let h = 0;
    for (let k = 0; k < n; k++) {
      const p = m.u32(t + SQUAD + 4 * k);
      h ^= m.i16(p + 0x50) ^ m.i32(p + 0x4c) ^ m.i32(p + 0x48);
    }
    return h | 0;
  }

  // 0095d460 (00951130), 0095d420 (009510f0), 0095dd30 (00951a00): one
  // player step for every squad member on the pitch.
  const updateRunners = (m, t) => { eachOnPitch(m, t, p => AP.updateRunner(m, p)); };
  const setDirections = (m, t) => { eachOnPitch(m, t, p => SH.setDirection(m, p)); };
  const applyTacticRoles = (m, t) => { eachOnPitch(m, t, p => O.applyTacticRole(m, p)); };

  // 0095e190 (00951e60): scale every squad member's +0xbcc: `skip` by pct,
  // the others on the pitch by pct / 2 + 50, the rest by pct / 6 + 83.
  function scaleSquadBcc(m, t, skip, pct) {
    const n = m.u8(t + SQUAD_N);
    for (let k = 0; k < n; k++) {
      const p = m.u32(t + SQUAD + 4 * k);
      if (p === (skip >>> 0)) A.scaleBcc(m, p, pct);
      else if (m.u8(p + 0x8a6) === 1) A.scaleBcc(m, p, (C.div(pct, 2) + 50) | 0);
      else A.scaleBcc(m, p, (C.div(pct, 6) + 0x53) | 0);
    }
  }

  // 0095e200 (00951ed0): a morale change for every member on the pitch;
  // with the flag (low byte), those with flag bits 6 in +0x882 count it
  // in +0xaa4.
  function squadMorale(m, t, v, flag) {
    const f = flag & 0xff;
    eachOnPitch(m, t, p => {
      A.moraleChange(m, p, v);
      if (f !== 0 && (m.u8(p + 0x882) & 6) !== 0) m.w8(p + 0xaa4, m.u8(p + 0xaa4) + 1);
    });
  }

  // 008cd630 (008c33b0): the position flags +0x882 have a bit of 0x30 and
  // one of 0x880.
  function flagsWideForward(m, p) {
    const f = m.u16(p + 0x882);
    return b((f & 0x30) !== 0 && (f & 0x880) !== 0);
  }

  // 008cd4c0 (008c3230): 008c6cf0 with four out pointers; the fifth is the
  // address of the original's own fourth argument slot (a scratch cell).
  function positionNow4(m0, p, x, y, h, a) {
    const m = G.sinkView(m0, 8);
    return FM.positionNow(m, p, x, y, h, a, G.SINK + 4);
  }

  // 008f90d0 (008ee920): the player's pace: 008c9990 when his manager's
  // byte +0x890 is set, else 008c6370.
  function managedPace(m, p) {
    const mg = m.u32(m.u32(p + 0x6c) + 0x444);
    return m.u8(mg + 0x890) !== 0 ? G.halfPaces(m, p) : Mv.paceC(m, p);
  }

  // 008d0c70 (008c6720): the MATCH's point (+0x6d0, +0x6d4) is off the
  // pitch of +0x7c (width +0xc, length +8).
  function pointOffPitch(m, mt) {
    const pitch = m.u32(mt + 0x7c);
    const x = m.i32(mt + 0x6d0);
    if (x > m.i32(pitch + 0xc) || x < 0) return 1;
    const y = m.i32(mt + 0x6d4);
    if (y > m.i32(pitch + 8) || y < 0) return 1;
    return 0;
  }

  // 008d17b0 (008c7260): every person in the MATCH list gets the tick in
  // +0x9c8 and the byte +0x9cc set.
  function stampList(m, mt) {
    if (m.i8(mt + LIST_N) <= 0) return;
    let k = 0;
    do {
      const q = m.u32(mt + LIST + 4 * k);
      if (q !== 0) {
        m.w32(q + 0x9c8, m.i32(mt + 0xb0));
        m.w8(q + 0x9cc, 1);
      }
      k = C.i8(k + 1);
    } while (k < m.i8(mt + LIST_N));
  }

  // 008d2210 (008c7cc0): a logged draw below n * 100, divided by 100.
  function randPercentScaled(m, mt, n) {
    const v = R.randomBelow(m, mt + R.MATCH_RANDOM, Math.imul(n, 100));
    if (m.u32(mt + R.MATCH_RANDOM_LOG) !== 0) {
      if (!m.hooks.randLog) throw new Error('random logger set but no hook installed');
      m.hooks.randLog(v);
    }
    return C.div(v, 100);
  }

  // 008cd980 (008c36f0): byte [b] of row a of the table at +0x3fee5.
  const tableByte = (m, mt, a, bb) => m.u8((mt + Math.imul(C.i8(a), 0x2d8) + C.i16(bb) + 0x3fee5) >>> 0);

  // 008d2630 (008c8090), 008d2610 (008c8070): 008d1fa0 with the person in
  // the second or the third place.
  const queueEventC = (m, mt, kind, c) => A.queueEvent(m, mt, kind, 0, c);
  const queueEventA = (m, mt, kind, a) => A.queueEvent(m, mt, kind, a, 0);

  // 008cda80 (008c37f0): flag 0x80 of +0x6c8 without 0x20.
  function flag80Only(m, mt) {
    const f = m.u32(mt + 0x6c8);
    return b((f & 0x20) === 0 && (f & 0x80) !== 0);
  }

  // 008cd560 (008c32e0): the player's action kind is 0x1df.
  const actionIs1df = (m, p) => b(m.i32(p + 0x8f4) === 0x1df);

  // 009663a0 (0095a080): -(x * x) kept within [-100, -20].
  function negSquareClamped(x) {
    const v = -Math.imul(x, x) | 0;
    if (v < -100) return -100;
    return v > -20 ? -20 : v;
  }

  // 008d2080 (008c7b30): with the byte +0x41da8 set, a match event of code
  // `code` by person a with the values v and e (008eecc0 on +0x5eec); else 0.
  function eventIfLive(m, mt, code, a, v) {
    if (m.u8(mt + 0x41da8) === 0) return 0;
    return EV.addEvent(m, mt + 0x5eec, code, -1, 0, -1, 1, a, v, 0, -1, -1);
  }

  // 008cdba0 (008c3910): takes a STRING by value and destroys it (the same
  // code as 00966470).
  const dropString = (m, vt, n, buf) => { SP.dropByValue(m, vt, n, buf); };

  // 008cd7c0 (008c3540): with the team's flag of 0095e580 set and the two
  // sides level once twice the low byte of x is added to the team's goals
  // (+0x4ac + +4), the team's tie score with x is higher than the
  // opponents' with 0. (The original loads x over the flag before it
  // doubles al: the flag only gates.)
  function winsTie(m, t, x) {
    if ((Ca.teamMatchFlag(m, t) & 0xff) === 0) return 0;
    const own = m.i8(t + 0x4ac);
    const opp = m.u32(t + 0x28);
    const mine = (own + C.i8(x) * 2 + m.i8(t + 4)) | 0;
    const theirs = (m.i8(opp + 0x4ac) + m.i8(opp + 4)) | 0;
    if (mine !== theirs) return 0;
    const s = Ca.teamTieScore(m, t, x) | 0;
    return b(s > (Ca.teamTieScore(m, opp, 0) | 0));
  }

  // 008d17f0 (008c72a0) MATCH::next_step_tick: the tick the next step
  // runs to: the next one, unless no one stopped play, no restart or
  // pause is pending, the ball's path goes on past it, the MATCH point and
  // the ball are out of both boxes and no event is queued for the coming
  // ticks; then two or three ticks on.
  function nextStepTick(m, mt) {
    const next = () => (m.i32(mt + 0xb0) + 1) | 0;
    if (m.u32(mt + 0x423f8) !== 0) return next();
    if (m.u32(mt + 0x42408) !== 0 && m.i32(mt + 0x1ec) <= ((m.i32(mt + 0xb0) + 1) | 0)) return next();
    if (m.u32(mt + 0x423dc) !== 0 && m.i32(mt + 0x423e0) <= ((m.i32(mt + 0xb0) + 1) | 0)) return next();
    if (m.u32(mt + 0x42414) !== 0) return next();
    const t1 = (m.i32(mt + 0xb0) + 1) | 0;
    if ((B.lastTick(m, m.u32(mt + 0x68)) | 0) <= t1) return next();
    let ball = m.u32(mt + 0x68);
    if (m.i32(ball + 4) === t1) return next();
    if (m.u32(ball + 0x3ef0) !== 0) return next();
    for (const side of [0x88, 0x8c]) {
      const y = m.i32(mt + 0x6d4), x = m.i32(mt + 0x6d0), team = m.i32(mt + side);
      if (B.nearGoal(m, m.u32(mt + 0x68), team, x, y, true) & 0xff) return next();
    }
    for (const side of [0x88, 0x8c]) {
      ball = m.u32(mt + 0x68);
      const y = m.i32(ball + 0x34), x = m.i32(ball + 0x30), team = m.i32(mt + side);
      if (B.nearGoal(m, ball, team, x, y, true) & 0xff) return next();
    }
    const tick = m.i32(mt + 0xb0);
    if (m.u32((mt + Math.imul(tick, 4) + 0x43194) >>> 0) !== 0) return next();
    const t2 = (tick + 2) | 0;
    if ((B.lastTick(m, m.u32(mt + 0x68)) | 0) === t2) return t2;
    if (m.u32((mt + Math.imul(tick, 4) + 0x43198) >>> 0) !== 0) return t2;
    return (tick + 3) | 0;
  }

  // 008d98b0 (008cf1a0): marks (+0x9cd) every person in the MATCH list,
  // unless the match is under way (+6 from 0xd0), the person's +0x8a1 is
  // set and the play is not at a stop that allows it (flag 0x200 without
  // 0x1400, the stopper's +0x9c4 not negative, none of the four restart
  // queries true).
  function markList(m, mt) {
    if (m.i8(mt + LIST_N) <= 0) return;
    let k = 0;
    do {
      const q = m.u32(mt + LIST + 4 * k);
      if (q !== 0) {
        let mark = true;
        if (m.u16(mt + 6) >= 0xd0 && m.u8(q + 0x8a1) !== 0) {
          const f = m.u32(mt + 0x6c8);
          if ((f & 0x200) === 0 || (f & 0x1400) !== 0) mark = false;
          else {
            const s = m.u32(mt + 0x423f8);
            if (s !== 0 && m.i8(s + 0x9c4) < 0) mark = false;
            else if (Q.queryD20(m, mt) & 0xff) mark = false;
            else if (Q.queryDA0(m, mt) & 0xff) mark = false;
            else if (Q.queryC40(m, mt) & 0xff) mark = false;
            else if (Q.queryDF0(m, mt) & 0xff) mark = false;
          }
        }
        if (mark) m.w8(q + 0x9cd, 1);
      }
      k++;
    } while (k < m.i8(mt + LIST_N));
  }

  // 008fdc00 (008f3450): the player's stamina +0xb4 goes up by a times the
  // MATCH's step +0xa0f40, capped at 100 times the word +0x800; the match
  // record's byte +0xd shows it in units of 10000. With the flag (low byte
  // of b) the byte is taken from the old value and the position penalty is
  // refreshed first. (4.1.0 reads the step at MATCH +0xa0f34.)
  function addStamina(m, p, a, flag) {
    const f = flag & 0xff;
    let v = m.i32(p + 0xb4);
    if (f !== 0) {
      m.w8(m.u32(p + 0xc60) + 0xd, C.div(v, 10000));
      O.updatePositionPenalty(m, p);
      const k = Math.imul(m.i32(m.u32(p + 0x68) + 0xa0f40), a);
      v = (m.i32(p + 0xb4) + k) | 0;
      const cap = Math.imul(m.i16(p + 0x800), 100);
      m.w32(p + 0xb4, cap < v ? cap : v);
      return;
    }
    const k = Math.imul(m.i32(m.u32(p + 0x68) + 0xa0f40), a);
    v = (v + k) | 0;
    const cap = Math.imul(m.i16(p + 0x800), 100);
    if (cap < v) v = cap;
    m.w32(p + 0xb4, v);
    m.w8(m.u32(p + 0xc60) + 0xd, C.div(v, 10000));
  }

  // 0095ddb0 (00951a80): 008fdc00 for every squad member on the pitch.
  const squadStamina = (m, t, a, flag) => { eachOnPitch(m, t, p => addStamina(m, p, a, flag)); };

  // 008d2560 (008c7fc0): queue an event of kind `kind` with no people
  // (both person bytes -1), at most 5 (the same record as 008d1fa0).
  function queueBare(m, mt, kind) {
    if (m.i8(mt + 0x41e24) >= 5) return 0;
    const at = () => Math.imul(m.i8(mt + 0x41e24), 0x18);
    m.w32((mt + 0x41dbc + at()) >>> 0, 0);
    m.w16((mt + 0x41dac + at()) >>> 0, kind);
    m.w8((mt + 0x41dc0 + at()) >>> 0, 0);
    m.w8((mt + 0x41db8 + at()) >>> 0, 0xff);
    m.w8((mt + 0x41db9 + at()) >>> 0, 0xff);
    m.w32((mt + 0x41db0 + at()) >>> 0, m.i32(mt + 0xb0));
    m.w32((mt + 0x41db4 + at()) >>> 0, m.i32(mt + 0xac));
    m.w8(mt + 0x41e24, m.u8(mt + 0x41e24) + 1);
    return 1;
  }

  // 0095e3e0 (009520b0): a goal for the team: +0x4ac, the team's and the
  // opponents' records (+0x628: +9 scored, +0xb conceded), the statistics
  // byte of the side (+0x27) in the half-dependent block (MATCH flag 0x20:
  // +0x6e, else +0x6c) of the MATCH's statistics +0x90 (6 bytes a side);
  // in extra time (+0x3c == 2) also +0x70.
  function scoreGoal(m, t) {
    m.w8(t + 0x4ac, m.u8(t + 0x4ac) + 1);
    let r = m.u32(t + 0x628);
    m.w8(r + 9, m.u8(r + 9) + 1);
    r = m.u32(m.u32(t + 0x28) + 0x628);
    m.w8(r + 0xb, m.u8(r + 0xb) + 1);
    let mt = m.u32(t + 0x62c);
    const f = m.u32(mt + 0x6c8);
    const st = m.u32(mt + 0x90);
    const side = m.i8(t + 0x27);
    const at = ((f >>> 5) & 1) ? (st + Math.imul(side, 6) + 0x6e) >>> 0 : (st + Math.imul(side + 0x12, 6)) >>> 0;
    m.w8(at, m.u8(at) + 1);
    mt = m.u32(t + 0x62c);
    if (m.u8(mt + 0x3c) === 2) {
      const a2 = (m.u32(mt + 0x90) + Math.imul(m.i8(t + 0x27), 6) + 0x70) >>> 0;
      m.w8(a2, m.u8(a2) + 1);
    }
  }

  // 008d0b70 (008c6620): a stop in play: the MATCH flags lose bit 0 and
  // bits 0x1fe00 and take the bits of `flags`; flag 0x400 on a match
  // already flagged 1 sets the byte +0x5ee8 to 3; per-stop fields of the MATCH, both teams and the referee
  // (+0x78) are reset, both teams run 00961390(0) and the event slots
  // from the tick on are cleared, up to the end tick +0xa0f3c (at most
  // 0x1e0 bytes). (4.1.0 keeps the end tick at +0xa0f30.)
  function stopPlay(m, mt, flags) {
    const left = (m.i32(mt + 0xa0f3c) - m.i32(mt + 0xb0) - 1) >>> 0;
    const n = left > 0x1e0 ? 0x1e0 : left;
    if ((flags & 0x400) && (m.u8(mt + 0x6c8) & 1)) m.w8(mt + 0x5ee8, 3);
    m.w32(mt + 0x6c8, ((m.u32(mt + 0x6c8) & 0xfffe01fe) | flags) >>> 0);
    m.w8(mt + 0xcc, 0);
    m.w8(m.u32(mt + 0x8c) + 0x570, 0);
    m.w8(m.u32(mt + 0x88) + 0x570, 0);
    const ref = m.u32(mt + 0x78);
    const tick = m.i32(mt + 0xb0);
    m.w32(mt + 0x4269c, 0);
    m.w32(mt + 0x42428, 0);
    m.w32(ref + 0xa0, tick);
    m.w8(mt + 0x1f5, 0);
    m.w32(mt + 0x48, 0);
    EV.pressingComment(m, m.u32(mt + 0x88), 0);
    EV.pressingComment(m, m.u32(mt + 0x8c), 0);
    m.w32(m.u32(mt + 0x8c) + 0x584, 0);
    m.w32(m.u32(mt + 0x88) + 0x584, 0);
    m.w32(m.u32(mt + 0x8c) + 0x580, 0);
    m.w32(m.u32(mt + 0x88) + 0x580, 0);
    const at = (mt + Math.imul(m.i32(mt + 0xb0), 4) + 0x43190) >>> 0;
    for (let k = 0; k < n; k++) m.w8((at + k) >>> 0, 0);
  }

  const api = {
    squadChecksum, updateRunners, setDirections, applyTacticRoles, scaleSquadBcc, squadMorale,
    flagsWideForward, positionNow4, managedPace, pointOffPitch, stampList, randPercentScaled, tableByte,
    queueEventC, queueEventA, flag80Only, actionIs1df, negSquareClamped, eventIfLive, dropString, winsTie,
    nextStepTick, markList, addStamina, squadStamina, queueBare, scoreGoal, stopPlay,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMOuterLeaves = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
