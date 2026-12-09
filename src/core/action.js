// 0093e8a0 (4.1.0 0092df20) MATCH_PLAYER: the player's action for this
// tick (P3-A, batch 4a root). A head settles fouls on and by the player
// (the marks +0x8de/+0x8df, the referee's and the managers' view of the
// challenge), shirt pulls, time wasting and the keeper's run-out; then a
// switch on the action code +0x8cc runs the action.
//
// Ported from cm0304.exe 4.1.5 (the target, plan D3) label by label; each
// block is compared with the original on its own (frontier and resume
// probes, tools/match-oracle/groups_p3a.py).
//
// The function has a 0x40-byte frame and no arguments. The port keeps the
// locals in a byte image of the frame (`F`), addressed as the original
// addresses them from esp once its four registers are pushed (0x10 the
// lowest local). Blocks hand over the frame and the registers that stay
// live (named after them). The function calls itself (after a kick plan,
// for the action that follows at once).
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const R = node ? require('./random.js') : root.CMRandom;
  const P = node ? require('./act-player.js') : root.CMActPlayer;
  const PE = node ? require('./person.js') : root.CMPerson;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const B = node ? require('./ball.js') : root.CMBall;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const RF = node ? require('./referee.js') : root.CMReferee;
  const PD = node ? require('./player-down.js') : root.CMPlayerDown;
  const JC = node ? require('./challenge.js') : root.CMChallenge;
  const PA = node ? require('./pathing.js') : root.CMPathing;
  const EV = node ? require('./events.js') : root.CMEvents;
  const RT = node ? require('./run-target.js') : root.CMRunTarget;
  const TK = node ? require('./take-kick.js') : root.CMTakeKick;
  const Q = node ? require('./cached.js') : root.CMCached;

  const DEBUG = 0x00ea5a8c;   // the original's abs() scratch global
  const TEMP_A = 0x00dbf118;  // scratch globals the engine leaves draws in
  const TEMP_B = 0x00dbf11c;
  const OFFSETS = 0x00dbf120; // per heading: x, y offsets (0x3c-byte rows)
  const FRONTIER = 0xffffffff;
  const RESUME = 0xfffffffe;
  const FSIZE = 0x50;
  const i8 = v => (v << 24) >> 24;
  const i16 = v => (v << 16) >> 16;
  const u16 = v => v & 0xffff;
  const b = v => (v ? 1 : 0);
  const div = (a, c) => {
    if ((c | 0) === 0) throw new RangeError('integer division by zero');
    if ((a | 0) === -0x80000000 && (c | 0) === -1) throw new RangeError('integer division overflow');
    return ((a | 0) / (c | 0)) | 0;
  };
  const roll = (m, p, n) => R.randLogged(m, p, n | 0);

  class Frame {
    constructor() { this.b = new DataView(new ArrayBuffer(FSIZE)); this.seen = new Uint8Array(FSIZE); }
    w32(o, v) { this.b.setInt32(o, v | 0, true); this.seen.fill(1, o, o + 4); }
    w16(o, v) { this.b.setUint16(o, v & 0xffff, true); this.seen.fill(1, o, o + 2); }
    w8(o, v) { this.b.setUint8(o, v & 0xff); this.seen[o] = 1; }
    i32(o) { return this.b.getInt32(o, true); }
    u32(o) { return this.b.getUint32(o, true); }
    i16(o) { return this.b.getInt16(o, true); }
    u16(o) { return this.b.getUint16(o, true); }
    u8(o) { return this.b.getUint8(o); }
    i8(o) { return this.b.getInt8(o); }
  }

  // Memory as callees see it: the frame at FBASE (callees that get the
  // address of a local), the rest the match memory.
  const FBASE = 0x0e300000;
  function frameMem(m, F) {
    const fm = Object.create(m);
    const own = (a, n) => { const o = ((a >>> 0) - FBASE) >>> 0; return o + n <= FSIZE ? o : -1; };
    fm.u8 = a => { const o = own(a, 1); return o < 0 ? m.u8(a) : F.u8(o); };
    fm.i8 = a => { const o = own(a, 1); return o < 0 ? m.i8(a) : F.i8(o); };
    fm.u16 = a => { const o = own(a, 2); return o < 0 ? m.u16(a) : F.u16(o); };
    fm.i16 = a => { const o = own(a, 2); return o < 0 ? m.i16(a) : F.i16(o); };
    fm.u32 = a => { const o = own(a, 4); return o < 0 ? m.u32(a) : F.u32(o); };
    fm.i32 = a => { const o = own(a, 4); return o < 0 ? m.i32(a) : F.i32(o); };
    fm.w8 = (a, v) => { const o = own(a, 1); if (o < 0) m.w8(a, v); else F.w8(o, v); };
    fm.w16 = (a, v) => { const o = own(a, 2); if (o < 0) m.w16(a, v); else F.w16(o, v); };
    fm.w32 = (a, v) => { const o = own(a, 4); if (o < 0) m.w32(a, v); else F.w32(o, v); };
    return fm;
  }

  class NotPorted extends Error {
    constructor(at) { super(`0093e8a0: block ${at.toString(16)} not ported`); this.at = at; }
  }

  // A probe stop: the frame bytes the run wrote (0x10..0x4f) to the dump,
  // the label to dump + 0x80, the recursion depth to dump + 0x9c.
  function frontierStop(m, F, probe, at, depth) {
    for (let o = 0x10; o < FSIZE; o++) if (F.seen[o]) m.w8((probe.dump + o) >>> 0, F.u8(o));
    m.w32((probe.dump + 0x80) >>> 0, at);
    m.w32((probe.dump + 0x9c) >>> 0, depth);
  }

  // The whole function (thiscall, no arguments). `probe` ({dump}) is a
  // test harness hook: with FRONTIER in the dump the run stops at the
  // first label not ported yet (in a call of its own too); with RESUME it
  // enters at the dump's label with its frame and registers.
  function action(m, p, probe) {
    const F = new Frame();
    const mode = probe ? m.u32(probe.dump) >>> 0 : 0;
    let start = 0, regs = null;
    if (mode === RESUME) {
      for (let o = 0x10; o < FSIZE; o++) F.b.setUint8(o, m.u8((probe.dump + o) >>> 0));
      const r = k => m.i32((probe.dump + 0x84 + 4 * k) >>> 0);
      start = m.u32((probe.dump + 0x80) >>> 0);
      regs = { ebx: r(0), esi: r(1), edi: r(2), eax: r(3), ecx: r(4), edx: r(5) };
    }
    if (mode !== FRONTIER && mode !== RESUME) {
      const at = run(m, p, F, 0, null);
      if (at !== 0) throw new NotPorted(at);
      return;
    }
    let at;
    try {
      at = run(m, p, F, start, regs);
    } catch (e) {
      if (!(e instanceof NotPorted) || e.depth === undefined) throw e;
      return frontierStop(m, F, probe, e.at, e.depth);
    }
    if (at !== 0) frontierStop(m, F, probe, at, 0);
  }

  // The function calling itself: a label not ported yet in the inner call
  // stops the outer probe there (depth counted).
  function again(m, p) {
    try {
      action(m, p);
    } catch (e) {
      if (e instanceof NotPorted) e.depth = (e.depth === undefined ? 0 : e.depth) + 1;
      throw e;
    }
  }

  // The head (0093e8a0-0093f786) up to the switch; returns 0 when the
  // function returned, else the label to go on at.
  function head(m, p, F, st) {
    const mt = () => m.u32(p + 0x68);
    const fm = frameMem(m, F);
    const opp = () => m.u32(p + 0x70);
    const oppMgr = () => m.u32(opp() + 0x444);
    const ownMgr = () => m.u32(m.u32(p + 0x6c) + 0x444);
    const clampA = (v, hi) => {
      m.w32(TEMP_A, v);
      if (v < 1) v = 1;
      else if (v > hi) v = hi;
      m.w32(TEMP_A, v);
      return v;
    };
    let ebx, esi, edi;
    {
      const g = mt();
      const c414 = m.i32(g + 0x42414), c420 = m.i32(g + 0x42420);
      F.w32(0x18, 0);
      F.w32(0x1c, 0);
      F.w32(0x30, c414);
      F.w32(0x38, c420);
      F.w8(0x24, 0);
      F.w8(0x13, 0);
      F.w8(0x12, 0);
      F.w32(0x2c, 0);
      const r = roll(m, p, m.i32(p + 0xb90) + 5);
      F.w8(0x14, 0);
      F.w32(0x40, 0);
      F.w32(0x44, 0);
      F.w32(0x4c, 0);
      F.w32(0x48, 0);
      F.w32(0x20, r);
      m.w32(p + 0x8d4, m.i32(mt() + 0xb0));
    }
    esi = m.i32(p + 0x8cc);
    ebx = esi;
    F.w32(0x28, ebx);
    F.w8(0x11, A.foulSeverity(fm, ebx, FBASE + 0x2c));
    // The referee's and both managers' view of a challenge (judged with
    // the code in the frame); a 0x1f4 verdict notes a foul (kind 0x1f4).
    const noteF4 = r => P.noteFoul(m, r, p, m.i32(mt() + 0x6d0), m.i32(mt() + 0x6d4), 0x1f4, ebx, 0,
      F.i32(0x1c), F.i32(0x14), 0);
    if (!(m.i32(p + 0x64) >= 0x32 && F.u8(0x11) === 0)) {
      let al = m.i8(p + 0x8df);
      if (!(al > -1)) {
        if (!(m.i8(p + 0x8de) > -1)) {
          // No foul mark: the referee judges the player's own action.
          const ref = Mv.match78(m, p);
          m.w32(p + 0x8cc, RF.judgeFoul(fm, ref, p, 0, esi, FBASE + 0x18, FBASE + 0x14, 0));
          if (RF.judgeChallenge(fm, p, p, FBASE + 0x1c, 0, 1) === 0x1f4) noteF4(p);
          if (RF.judgeChallenge(fm, ownMgr(), p, FBASE + 0x1c, 0, 1) === 0x1f4) noteF4(ownMgr());
          if (RF.judgeChallenge(fm, oppMgr(), p, FBASE + 0x1c, 0, 1) === 0x1f4) noteF4(oppMgr());
          st.ebx = ebx;
    return 0x93f1ec;
        }
        al = m.i8(p + 0x8de);
      }
      // Fouled by the opponent in slot al.
      const q = m.u32((opp() + 4 * al + 0x4cc) >>> 0);
      esi = q;
      if (!(A.bccTest(m, q, 3, 0) & 0xff)) m.w32(q + 0x998, 0);
      edi = A.foulInjury(m, p);
      if (edi !== 0) {
        PD.goDown(m, q, edi, p, F.i32(0x28), -1);
        m.w32(p + 0x77c, (m.i32(p + 0x77c) - edi) | 0);
        const rel = PE.teamRelation(m, opp(), q, 1);
        edi = Math.imul(edi, F.i32(0x2c));
        m.w32(p + 0x77c, (m.i32(p + 0x77c) + div(rel, -10)) | 0);
        ebx = div(edi, 10);
        const cap = () => (ebx >= 0x384 ? 0x384 : ebx);
        if (roll(m, p, 1000 - cap()) === 0) {
          const v = clampA(roll(m, p, ebx), 100);
          P.maybeRelate(m, q, 2, 3, v, m.u32(p + 0xc), 0x3f);
        }
        if (!(m.u8(oppMgr() + 0x878) & 1) && roll(m, p, m.i32(oppMgr() + 0x354)) === 0 &&
            roll(m, p, m.i32(oppMgr() + 0x364)) === 0 && roll(m, p, 1000 - cap()) === 0) {
          const v = clampA(roll(m, p, div(edi, 20)), 100);
          P.maybeRelate(m, oppMgr(), 2, 3, v, m.u32(p + 0xc), 0x43);
        }
        // The fouler's team-mates on the pitch may take it badly.
        {
          const t = opp();
          let c = (t + 0x4cc) | 0;
          const end = (c + 4 * m.u8(t + 0x528)) | 0;
          F.w32(0x3c, c);
          F.w32(0x34, end);
          while ((c >>> 0) < (end >>> 0)) {
            const o = m.u32(c);
            if (o !== q) {
              const ok = m.u8(o + 0x8a6) === 1 ? A.bccTest(m, o, 2, p) : A.bccTest(m, o, 4, p);
              if ((ok & 0xff) && roll(m, p, 1000 - cap()) === 0) {
                const v = clampA(roll(m, p, ebx), 100);
                P.maybeRelate(m, o, 2, 3, v, m.u32(p + 0xc), 0x41);
              }
            }
            c = (F.i32(0x3c) + 4) | 0;
            F.w32(0x3c, c);
          }
        }
      }
      // 0093ecf2: the referee's verdict on the fouler's challenge.
      m.w32(p + 0x8cc, RF.judgeFoul(fm, Mv.match78(m, p), p, q, m.i32(p + 0x8cc), FBASE + 0x18, FBASE + 0x14, 0));
      if (m.i32(q + 0x8f4) === 0xd0 && !(A.restartPending(m, mt(), 1) & 0xff)) {
        if (!(A.foulSeverity(fm, m.i32(p + 0x8cc), FBASE + 0x34) & 0xff)) {
          if ((A.farBox(m, q, m.i32(q + 0x48), m.i32(q + 0x4c), 0xb4, 0xdc) & 0xff) ||
              ((A.nearFarEnd(m, q, m.i32(q + 0x4c), 300) & 0xff) && m.u8(q + 0x9c1) !== 0) ||
              m.u8(q + 0x9c0) !== 0) {
            const x = m.i32(q + 0x48), y = m.i32(q + 0x4c);
            P.noteFoul(m, Mv.match78(m, p), q, x, y, 0xd0, 0xd0, 0, 2, 5, 0);
          }
        }
        // 0093eda7: the fouler's morale drops (at least 10).
        {
          const c = m.i32(q + 0x77c);
          let d = -div(c, 2) | 0;
          if (d < 10) d = 10;
          m.w32(q + 0x77c, (c - d) | 0);
        }
        const rel = PE.teamRelation(m, m.u32(p + 0x6c), p, 1);
        const v77c = (m.i32(q + 0x77c) + div(rel, -10)) | 0;
        m.w32(q + 0x77c, v77c);
        if (v77c < 0) {
          let s = div(Math.imul(v77c, v77c), 10);
          if (s >= 1000) s = 1000;
          if (roll(m, p, 0x5dc - s) === 0) {
            const v = clampA(roll(m, p, Math.imul(-m.i32(q + 0x77c) | 0, 2)), 100);
            P.maybeRelate(m, p, 2, 3, v, m.u32(q + 0xc), 0x40);
          }
        }
      }
      // 0093ee6e: the fouler's own view of the challenge.
      {
        const v = RF.judgeChallenge(fm, q, p, FBASE + 0x1c, q, 1);
        F.w32(0x3c, v);
        if (A.foulSeverity(fm, v, FBASE + 0x2c) & 0xff) {
          edi = F.i32(0x2c);
          m.w32(p + 0x77c, (m.i32(p + 0x77c) + div(edi, -5)) | 0);
          const rel = PE.teamRelation(m, opp(), q, 1);
          m.w32(p + 0x77c, (m.i32(p + 0x77c) + div(rel, -10)) | 0);
          A.scaleBcc(m, q, edi);
          if (A.bccTest(m, q, 4, p) & 0xff) {
            m.w32(q + 0x998, p);
            if (roll(m, p, 1000 - edi) === 0) {
              const w = clampA((roll(m, p, 100) + 1) | 0, 100);
              P.maybeRelate(m, q, 2, 3, w, m.u32(p + 0xc), 0x45);
            }
          } else if (A.bccTest(m, q, 2, p) & 0xff) m.w32(q + 0x998, p);
          ebx = F.i32(0x28);
          const noteQ = () => P.noteFoul(m, q, p, m.i32(mt() + 0x6d0), m.i32(mt() + 0x6d4), F.i32(0x3c), ebx, q,
            F.i32(0x1c), F.i32(0x14), 0);
          noteQ();
          if (edi < 0x190) {
            A.scaleBcc(m, q, edi);
            if (A.bccTest(m, q, 2, p) & 0xff) m.w32(q + 0x998, p);
            noteQ();
          } else {
            if (!(m.u8(oppMgr() + 0x878) & 1) && roll(m, p, m.i32(oppMgr() + 0x354)) === 0 &&
                roll(m, p, m.i32(oppMgr() + 0x364)) === 0 && roll(m, p, 1000) === 0) {
              const w = clampA(roll(m, p, 0x32), 0x32);
              P.maybeRelate(m, oppMgr(), 2, 3, w, m.u32(p + 0xc), 0x47);
            }
            const t = opp();
            let c = (t + 0x4cc) | 0;
            const end = (c + 4 * m.u8(t + 0x528)) | 0;
            F.w32(0x34, end);
            while ((c >>> 0) < (F.u32(0x34) >>> 0)) {
              const o = m.u32(c);
              if (o !== q && m.u8(o + 0x8a6) === 1 && (A.bccTest(m, o, 4, p) & 0xff) && roll(m, p, 1000) === 0) {
                const w = clampA(roll(m, p, 0x1e), 0x1e);
                P.maybeRelate(m, o, 2, 3, w, m.u32(p + 0xc), 0x46);
              }
              c = (c + 4) | 0;
            }
            ebx = F.i32(0x28);
          }
        } else ebx = F.i32(0x28);
      }
      // 0093f0c8: the player's, his manager's and the other manager's view
      // of the challenge with the fouler.
      const noteQ8 = (r, kind) => P.noteFoul(m, r, p, m.i32(mt() + 0x6d0), m.i32(mt() + 0x6d4), kind, ebx, q,
        F.i32(0x1c), F.i32(0x14), b(m.i32(q + 0x8f4) === 0xd0));
      {
        const k1 = RF.judgeChallenge(fm, p, p, FBASE + 0x1c, q, 1);
        if (A.foulSeverity(fm, k1, FBASE + 0x34) & 0xff) noteQ8(p, k1);
        const k2 = RF.judgeChallenge(fm, ownMgr(), p, FBASE + 0x1c, q, 1);
        if (A.foulSeverity(fm, k2, FBASE + 0x34) & 0xff) noteQ8(ownMgr(), k2);
        const k3 = RF.judgeChallenge(fm, oppMgr(), p, FBASE + 0x1c, q, 1);
        if (A.foulSeverity(fm, k3, FBASE + 0x34) & 0xff) noteQ8(oppMgr(), k3);
      }
    }
    st.ebx = ebx;
    return 0x93f1ec;
  }

  // 0093f4dc onwards as a loop over labels (original addresses); a label
  // without code is not ported yet: run returns it (0 when the function
  // returned).
  function run(m, p, F, start, regs) {
    const mt = () => m.u32(p + 0x68);
    let ebx = 0, esi = 0, edi = 0, eax = 0, ecx = 0, edx = 0;
    if (regs) ({ ebx, esi, edi, eax, ecx, edx } = regs);
    const fm = frameMem(m, F);
    const ver = () => m.u16(mt() + 6);
    // The order +0x8bc..+0x8e3 copied to +0x8e4 (rep movsd, 10 dwords).
    const copyOrder = () => { for (let k = 0; k < 0x28; k += 4) m.w32(p + 0x8e4 + k, m.i32(p + 0x8bc + k)); };
    // A stat byte / word of the player's records +0xc60 / +0xc64 up by one.
    const inc8 = (o, k) => { const r = m.u32(p + o); m.w8(r + k, m.u8(r + k) + 1); };
    const inc16 = (o, k) => { const r = m.u32(p + o); m.w16(r + k, m.u16(r + k) + 1); };
    // The player's last-touch record +0x9a0 (kind, his shirt, the marked
    // player's shirt or -1, the ball's spot and its target in tenths);
    // leaves edi (the shirt) and esi (the ball) as the original does.
    const rec9a0 = code => {
      const g = mt();
      const q = m.u32(g + 0x42408);
      edi = q !== 0 ? m.i8(q + 0x830) : -1;
      esi = m.u32(g + 0x68);
      const b34 = div(m.i32(esi + 0x34), 10), b30 = div(m.i32(esi + 0x30), 10);
      const y = div(m.i32(g + 0x6d4), 10), x = div(m.i32(g + 0x6d0), 10);
      PE.setBytes8(m, p + 0x9a0, [code, m.u8(p + 0x830), edi, 0, x, y, b30, b34]);
    };
    // |+0x4c - the team's line +0x578| (DEBUG keeps the difference).
    const offLine = t => {
      const d = (m.i32(p + 0x4c) - m.i32(m.u32(p + t) + 0x578)) | 0;
      m.w32(DEBUG, d);
      return d > 0 ? d : -d | 0;
    };
    const recent = (code, age) => (A.recentEvent(m, mt(), code, age) & 0xff) !== 0;
    const x8bc = () => m.i32(p + 0x8bc), y8c0 = () => m.i32(p + 0x8c0);
    // The pull marks against the opponent in slot +0x8df: false when one of
    // the last two pulls (+0x980/+0x978, +0x984/+0x97c) by the same shirt
    // is under 40 ticks old.
    const freshPull = () => {
      for (const [o, t] of [[0x980, 0x978], [0x984, 0x97c]]) {
        const q = m.u32(p + o);
        if (q !== 0 && m.u8(q + 0x830) === m.u8(p + 0x8df) && m.i32(p + t) > ((m.i32(mt() + 0xb0) - 0x28) | 0)) return false;
      }
      return true;
    };
    // A pull by the opponent in slot +0x8df seen: the event (on the
    // opponents' side player `side` names it), the counts and marks.
    const pullSeen = side => {
      esi = m.u32((m.u32(p + 0x70) + 4 * m.i8(p + 0x8df) + 0x4cc) >>> 0);
      if (esi === A.sidePlayer(m, p)) {
        EV.pairEvent(m, p, side(), esi, 0, 0);
        const g = mt();
        m.w32(g + 0xd8, m.i32(g + 0xb0));
      } else EV.pairEvent(m, p, 0x1f4a, esi, 0, 0);
      inc8(0xc60, 0x15);
      m.w32(p + 0x93c, (m.i32(p + 0x93c) + 1) | 0);
      m.w32(p + 0x97c, m.i32(p + 0x978));
      m.w32(p + 0x984, m.i32(p + 0x980));
      m.w32(p + 0x978, m.i32(mt() + 0xb0));
      m.w32(p + 0x980, m.u32((m.u32(p + 0x70) + 4 * m.i8(p + 0x8df) + 0x4cc) >>> 0));
      A.moraleChange(m, p, m.i32(mt() + 0xa0df0));
    };
    // The keeper's distribution comment (MATCH+0x41da8): the first of a
    // list of situations that holds; null when none of the first part does
    // (0094002a..009402d7 / 009404d2..00940781).
    const keeperComment = () => {
      if ((A.nearFarEnd(m, p, m.i32(p + 0x4c), 0x1c2) & 0xff) && (P.notInOwnEndBox(m, p) & 0xff) &&
          !(P.xNotInOwnEndBox(m, p, x8bc()) & 0xff)) return 0x1f4e;
      edi = y8c0();
      if (P.xNotInOwnEndBox(m, p, x8bc()) & 0xff) {
        esi = m.i32(p + 0x80);
        if (!(A.farBox(m, p, esi, m.i32(p + 0x4c), 0x3c, 100) & 0xff) && (A.farBox(m, p, esi, edi, 0x3c, 100) & 0xff) &&
            !recent(0x1f4f, 0x10)) return 0x1f4f;
      }
      if ((A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) && (A.flag882Any(m, p, 0xf) & 0xffff) &&
          !(A.nearOwnEnd(m, p, y8c0(), 300) & 0xff) && !recent(0x20d3, 0x10)) return 0x20d3;
      if (!(A.farBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c), 0xb4, 0xdc) & 0xff) &&
          (A.farBox(m, p, x8bc(), y8c0(), 0xb4, 0xdc) & 0xff)) return 0x1f50;
      if ((A.shortOf84(m, p, m.i32(p + 0x4c)) & 0xff) && (A.pastOf84(m, p, y8c0()) & 0xff)) return 0x1f51;
      if (!(P.besidePost(m, p, m.i32(p + 0x48), 1) & 0xff) && (P.besidePost(m, p, x8bc(), 1) & 0xff)) return 0x1f52;
      if (!(P.besidePost(m, p, m.i32(p + 0x48), 0) & 0xff) && (P.besidePost(m, p, x8bc(), 0) & 0xff)) return 0x1f53;
      if (m.u8(p + 0x5b) !== 0) {
        if (((y8c0() + 0x1e) | 0) < m.i32(p + 0x4c)) return 0x1f54;
      } else if (((y8c0() - 0x1e) | 0) > m.i32(p + 0x4c)) return 0x1f54;
      return null;
    };
    // The second list (00940781..00940b46 and the throw's 00940bb9..):
    // [code, v] or null.
    const keeperComment2 = (withRun) => {
      if (withRun && m.u8(p + 0x9c1) !== 0 && (A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) & 0xff)) return [0x20d1, 0];
      if ((A.flag882Any(m, p, 6) & 0xffff) && (A.wideAttacking(m, p, m.i32(p + 0x48)) & 0xff) &&
          (A.nearOwnEnd(m, p, m.i32(p + 0x4c), 0x1c2) & 0xff) && offLine(0x6c) < 0x64 && !recent(0x215a, 0xa0)) return [0x215a, 0];
      if ((A.flagWithLine(m, p, 0x882, 6) & 0xffff) && !(P.notInOwnEndBox(m, p) & 0xff) &&
          (A.nearOwnEnd(m, p, m.i32(p + 0x4c), 0x1c2) & 0xff) && offLine(0x6c) < 0x64 && !recent(0x215b, 0xa0)) return [0x215b, 0];
      if ((A.flag882Any(m, p, 6) & 0xffff) && (A.wideDefending(m, p, m.i32(p + 0x48)) & 0xff) &&
          (A.nearOwnEnd(m, p, m.i32(p + 0x4c), 0x1c2) & 0xff) && offLine(0x6c) < 0x64 && !recent(0x215c, 0xa0)) return [0x215c, 0];
      ebx = (ebx & ~0xff) | 0x38;
      if ((m.u8(p + 0x882) & 0x38) && (A.wideAttacking(m, p, m.i32(p + 0x48)) & 0xff) && (A.outsideMiddleThird(m, p) & 0xff) &&
          offLine(0x6c) > 0x96 && offLine(0x70) > 0x96 && !recent(0x215d, 0xa0)) return [0x215d, 0];
      if ((A.flagWithLine(m, p, 0x882, 0x38) & 0xffff) && !(P.notInOwnEndBox(m, p) & 0xff) && (A.outsideMiddleThird(m, p) & 0xff) &&
          offLine(0x6c) > 0x96 && offLine(0x70) > 0x96 && !recent(0x215e, 0xa0)) return [0x215e, 0];
      if ((m.u8(p + 0x882) & 0x38) && (A.wideDefending(m, p, m.i32(p + 0x48)) & 0xff) && (A.outsideMiddleThird(m, p) & 0xff) &&
          offLine(0x6c) > 0x96 && offLine(0x70) > 0x96 && !recent(0x215f, 0xa0)) return [0x215f, 0];
      if ((Q.hasFlag60(m, p) & 0xffff) && (A.wideAttacking(m, p, m.i32(p + 0x48)) & 0xff) &&
          (A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) && !recent(0x2160, 0xa0)) return [0x2160, 0];
      if ((Q.hasFlag60(m, p) & 0xffff) && !(P.notInOwnEndBox(m, p) & 0xff) && (A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) &&
          !(A.farBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c), 0xb4, 0xdc) & 0xff) && !recent(0x2161, 0xa0)) {
        return [0x2161, Math.imul(div((A.toGoal(m, p, false) + 0x19) | 0, 50), 5)];
      }
      if ((Q.hasFlag60(m, p) & 0xffff) && (A.wideDefending(m, p, m.i32(p + 0x48)) & 0xff) &&
          (A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) && !recent(0x2162, 0xa0)) return [0x2162, 0];
      return null;
    };
    // The keeper's long-ball check of 0x93fe9b / 0x940312 / 0x941217: with
    // pace +0x8c4 above 200 less +0x54, a draw (+0xc00 roll + MATCH+0x64,
    // in TEMP_A) against a spread from the pace ratio; esi keeps a draw
    // below 10. True: the keeper fumbles (0x94129f).
    const fumbles = paceFn => {
      if (!(m.i32(p + 0x8c4) > ((0xc8 - m.i32(p + 0x54)) | 0))) return false;
      m.w32(TEMP_A, (A.roll(m, p, 0xc00, 2) + m.i32(mt() + 0x64)) | 0);
      const pc = paceFn();
      let v = div(Math.imul(m.i32(p + 0x8c4), 0x64), pc);
      m.w32(TEMP_B, v);
      if (v >= 0x64) v = 0x64;
      else if (!(v > 0x5a)) return false;
      const w = Math.imul((0x7d - v) | 0, 0xfa0);
      m.w32(TEMP_B, w);
      esi = roll(m, p, 10);
      return m.i32(TEMP_A) > roll(m, p, m.i32(TEMP_B));
    };
    // A fall: 0093e250 with a draw in esi, the action code last.
    const fall = (chance, code) => PD.goDown(m, p, chance, 0, -1, code);
    let at = start;
    if (!start) {
      const st = {};
      at = head(m, p, F, st);
      ebx = st.ebx;
    }
    for (;;) {
      switch (at) {
        // 0093f1ec: a shirt pull on the player by the opponent in slot
        // +0x906 (+0x907 0xff): seen (an event, the referee notes it, the
        // marks cleared) when the player faces away from him and the pull
        // is not the same as one of the last two.
        case 0x93f1ec: {
          edi = mt();
          const ver = m.u16(edi + 6);
          edx = ver;
          if (ver < 0xd2 && m.u8(p + 0x8a1) === 0) { at = 0x93f4dc; continue; }
          if (ver >= 0xd9 && (~m.u32(edi + 0x6c8) & 0x200) !== 0) { at = 0x93f4dc; continue; }
          if (!(A.winningBall(m, p) & 0xff)) { at = 0x93f4dc; continue; }
          if (!(m.i8(p + 0x906) > -1) || m.u8(p + 0x907) !== 0xff) { at = 0x93f4dc; continue; }
          esi = m.u32((m.u32(p + 0x70) + 4 * m.i8(p + 0x906) + 0x4cc) >>> 0);
          if (ver >= 0xdb && esi !== 0 && m.u8(esi + 0x8a6) !== 1) {
            m.w8(p + 0x906, 0xff);
            at = 0x93f4dc; continue;
          }
          at = 0x93f2c4; continue;
        }
        case 0x93f2c4: {
          const q = esi;
          if (m.u32(p + 0x980) === q && m.i32(p + 0x978) > ((m.i32(edi + 0xb0) - 0x28) | 0)) { at = 0x93f4dc; continue; }
          if (m.u32(p + 0x984) === q && m.i32(p + 0x97c) > ((m.i32(edi + 0xb0) - 0x28) | 0)) { at = 0x93f4dc; continue; }
          const h = Mv.headingTo(m, p, m.i32(q + 0x48), m.i32(q + 0x4c));
          if (!(i16(B.headingDifference(m, m.u16(p + 0x58), h)) > 0x78)) {
            if (m.u8(p + 0x8de) === 0xff) m.w8(p + 0x8de, m.u8(p + 0x906));
            at = 0x93f4dc; continue;
          }
          let d = (m.i32(p + 0x4c) - Mv.endYFlipped(m, p)) | 0;
          m.w32(DEBUG, d);
          edi = d > 0 ? d : -d | 0;
          d = (m.i32(q + 0x4c) - Mv.endYFlipped(m, p)) | 0;
          m.w32(DEBUG, d);
          if (edi > (d > 0 ? d : -d | 0)) {
            edi = A.toGoal(m, q, true);
            if (edi < A.toGoal(m, p, false)) { at = 0x93f4dc; continue; }
          }
          if (q === A.sidePlayer(m, p)) {
            const code = (JC.inAttackedBoxHere(m, q) & 0xff) ? 0x1f55 : 0x2158;
            EV.pairEvent(m, p, code, q, 0, 0);
            const t = mt();
            m.w32(t + 0xd8, m.i32(t + 0xb0));
          } else EV.pairEvent(m, p, 0x1f4a, q, 0, 0);
          if (m.u32(Mv.match78(m, p) + 0x88) === 0) {
            const c60 = m.u32(p + 0xc60);
            m.w8(c60 + 0x15, m.u8(c60 + 0x15) + 1);
            m.w32(p + 0x93c, (m.i32(p + 0x93c) + 1) | 0);
            m.w32(p + 0x97c, m.i32(p + 0x978));
            m.w32(p + 0x984, m.i32(p + 0x980));
            m.w32(p + 0x978, m.i32(mt() + 0xb0));
            m.w32(p + 0x980, q);
            A.moraleChange(m, p, m.i32(mt() + 0xa0df0));
            const y8c0 = div(m.i32(p + 0x8c0), 10), x8bc = div(m.i32(p + 0x8bc), 10);
            const t = mt();
            const by = div(m.i32(t + 0x6d4), 10), bx = div(m.i32(t + 0x6d0), 10);
            PE.setBytes8(m, p + 0x9a0, [0xa, m.u8(p + 0x830), m.u8(q + 0x830), 0, bx, by, x8bc, y8c0]);
          }
          m.w8(p + 0x8df, 0xff);
          m.w8(p + 0x8de, 0xff);
          m.w8(p + 0x907, 0xff);
          m.w8(p + 0x906, 0xff);
          at = 0x93f4dc; continue;
        }
        // 0093f4dc: time wasting (MATCH+0x41da8): +0xb20 set with its tick
        // +0xb24 while the player keeps the ball far up the pitch, cleared
        // when he no longer has it.
        case 0x93f4dc: {
          edx = mt();
          if (m.u8(edx + 0x41da8) !== 0 && m.i32(p + 0xb24) < ((m.i32(edx + 0xb0) - 0x10) | 0)) {
            if (m.u8(p + 0xb20) !== 0 && m.u32(edx + 0x42424) !== p && m.u8(p + 0x8a1) === 0 &&
                !(A.winningBall(m, p) & 0xff) && m.u8(p + 0x8a2) === 0 && m.u32(edx + 0x423e4) !== p) {
              m.w8(p + 0xb20, 0);
              m.w32(p + 0xb24, m.i32(mt() + 0xb0));
            } else if (A.toGoal(m, p, false) > 0xb4 && A.toGoal(m, p, true) > 0xb4) {
              let set = false;
              if (m.u8(p + 0x8a2) !== 0) {
                esi = mt();
                if (m.i32(esi + 0x1ec) > -1) set = true;
              }
              if (!set) {
                esi = mt();
                if (m.u32(esi + 0x423dc) === p && m.i32(esi + 0x423e0) > -1 && m.i32(p + 0x64) < 0x64) set = true;
                else if (m.u8(p + 0x8a1) !== 0 || (A.winningBall(m, p) & 0xff) || (A.isMatch42424(m, p) & 0xff) ||
                         m.u32(esi + 0x423e4) === p) set = true;
              }
              if (set) {
                if (m.u8(p + 0xb20) === 0) m.w32(p + 0xb24, m.i32(esi + 0xb0));
                m.w8(p + 0xb20, 1);
              }
            }
          }
          at = 0x93f5eb; continue;
        }
        // 0093f5eb: a keeper sent out (+0x8f4 0x1c2 with +0x9c4 & 0x6c0)
        // runs to the spot off the ball's line once his tick +0x34 is due;
        // the function returns.
        case 0x93f5eb: {
          edi = 0x1c2;
          if (m.u8(p + 0x8a1) !== 0 && (m.u32(p + 0x9c4) & 0x6c0) !== 0 && m.i32(p + 0x8f4) === 0x1c2 &&
              m.i32(p + 0x8cc) !== 0xcc && m.i32(mt() + 0xb0) >= m.i32(p + 0x34)) {
            const g = mt();
            const a = PE.angleTo(m, m.i32(p + 0x48), m.i32(p + 0x4c), m.i32(g + 0x6d0), m.i32(g + 0x6d4));
            const row = Math.imul(i16(a), 0x3c);
            m.w32(p + 0x8e4, (m.i32(mt() + 0x6d0) - m.i32((OFFSETS + row) >>> 0)) | 0);
            m.w32(p + 0x8e8, (m.i32(mt() + 0x6d4) - m.i32((OFFSETS + 4 + row) >>> 0)) | 0);
            m.w32(p + 0x8f4, 0x1c3);
            const pace = Mv.paceB(m, p);
            PA.runTo(m, p, m.i32(p + 0x8e4), m.i32(p + 0x8e8), pace, 4);
            m.w32(p + 0x9c8, m.i32(p + 0x34));
            m.w8(p + 0x9cc, 0);
            m.w32(p + 0x988, m.i32(mt() + 0xb0));
            m.w32(p + 0x98c, m.i32(p + 0x8e4));
            m.w32(p + 0x990, m.i32(p + 0x8e8));
            A.setMarks(m, p, m.i32(p + 0x34), 0);
            return 0;
          }
          // 0093f6fc: the player's marker claim (MATCH+0x423dc) ends unless
          // he still takes a throw or a free kick; the marks go unless the
          // action keeps them.
          {
            const g = mt();
            const c = m.i32(p + 0x8cc);
            if (m.u32(g + 0x423dc) === p && c !== 0x1c4 && c !== 0x19e && c !== 0x19f) {
              m.w32(g + 0x423e0, -1);
              m.w32(g + 0x423dc, 0);
            }
            esi = -1;
          }
          switch (m.i32(p + 0x8cc)) {
            case 0x19f: case 0x1a8: case 0x191: case 0xce: case 0x195: case 0x1ae: case 0x1b0: case 0: case 0xd3:
              break;
            default:
              A.clearMarks(m, p);
          }
          at = 0x93f786; continue;
        }
        // 0093f786: the switch on the action code.
        // (The registers each case finds are noted at its label.)
        case 0x93f786: {
          const c = m.i32(p + 0x8cc);
          eax = ecx = c;
          if (c === 0x0 || c === 0x3 || c === 0xcc || c === 0xcf || (c >= 0x1db && c <= 0x1e0) || (c >= 0x76c && c <= 0x771)) { at = 0x949212; continue; }
          if (c === 0x1) { at = 0x93f7fc; continue; }
          if (c === 0x2) { at = 0x93f7c5; continue; }
          if (c === 0x4) { at = 0x93f7ad; continue; }
          if (c === 0x64 || (c >= 0x66 && c <= 0x68) || (c >= 0x6b && c <= 0x6d) || (c >= 0x73 && c <= 0x74) || (c >= 0x78 && c <= 0x7d)) { at = 0x93f8cc; continue; }
          if (c >= 0x69 && c <= 0x6a) { at = 0x93fc22; continue; }
          if (c >= 0x6e && c <= 0x71) { at = 0x93fd9c; continue; }
          if (c === 0x72) { at = 0x93fb0e; continue; }
          if (c >= 0x75 && c <= 0x77) { at = 0x93fd0c; continue; }
          if (c === 0xc8) { at = 0x940312; continue; }
          if (c === 0xc9) { at = 0x93fe9b; continue; }
          if (c === 0xca) { at = 0x940fbd; continue; }
          if (c === 0xcb) { at = 0x940b9b; continue; }
          if (c === 0xcd || c === 0xd6) { at = 0x9415b1; continue; }
          if (c === 0xce || c === 0xd3 || c === 0x195 || c === 0x1a8 || c === 0x1ae || c === 0x1b0) { at = 0x94811c; continue; }
          if (c === 0xd0 || c === 0xd1 || c === 0x7d0) { at = 0x949109; continue; }
          if (c === 0xd2 || c === 0x196) { at = 0x943751; continue; }
          if (c === 0xd4) { at = 0x941f01; continue; }
          if (c === 0xd5) { at = 0x941217; continue; }
          if ((c >= 0x12c && c <= 0x137) || c === 0x13c) { at = 0x9421aa; continue; }
          if (c >= 0x138 && c <= 0x13b) { at = 0x941f2c; continue; }
          if (c === 0x190) { at = 0x9427d9; continue; }
          if (c === 0x191) { at = 0x9411cf; continue; }
          if (c === 0x192) { at = 0x9429bf; continue; }
          if (c === 0x193) { at = 0x943059; continue; }
          if (c === 0x194 || c === 0x1ab || c === 0x1ad || c === 0x1af) { at = 0x942fc0; continue; }
          if ((c >= 0x197 && c <= 0x19a) || c === 0x1a0 || c === 0x1a2 || c === 0x1aa) { at = 0x9433e8; continue; }
          if (c === 0x19b) { at = 0x943657; continue; }
          if (c === 0x19c) { at = 0x942ddd; continue; }
          if (c === 0x19d) { at = 0x9435ae; continue; }
          if (c === 0x19e || c === 0x1c4) { at = 0x943cb3; continue; }
          if (c === 0x19f) { at = 0x942cdd; continue; }
          if (c === 0x1a1 || c === 0x1a3 || c === 0x1a5 || c === 0x1a9) { at = 0x94327a; continue; }
          if (c === 0x1a4) { at = 0x942e07; continue; }
          if (c === 0x1a6) { at = 0x942e99; continue; }
          if (c === 0x1a7) { at = 0x943090; continue; }
          if (c === 0x1ac) { at = 0x942e46; continue; }
          if (c === 0x1b1) { at = 0x943b06; continue; }
          if (c === 0x1e1) { at = 0x943b97; continue; }
          if (c === 0x1f4) { at = 0x944587; continue; }
          if (c === 0x1f5 || c === 0x1fa) { at = 0x9444b4; continue; }
          if (c === 0x1f6) { at = 0x94404d; continue; }
          if (c === 0x1f7) { at = 0x94413d; continue; }
          if (c === 0x1f8) { at = 0x944319; continue; }
          if (c === 0x1f9) { at = 0x9443c4; continue; }
          if (c >= 0x1fb && c <= 0x1ff) { at = 0x944538; continue; }
          if (c === 0x201) { at = 0x944258; continue; }
          if (c === 0x258) { at = 0x943c1b; continue; }
          if (c === 0x259) { at = 0x9445f0; continue; }
          if (c === 0x25a) { at = 0x944642; continue; }
          if (c === 0x25c) { at = 0x944756; continue; }
          if (c === 0x25d) { at = 0x9447b2; continue; }
          if (c === 0x2bc) { at = 0x9471fc; continue; }
          if (c === 0x2bd || c === 0x2bf || c === 0x2c0) { at = 0x944bbd; continue; }
          if (c === 0x2be) { at = 0x9467c3; continue; }
          if (c === 0x2c1) { at = 0x946b21; continue; }
          if (c === 0x2c2) { at = 0x946b7f; continue; }
          if (c === 0x2c3) { at = 0x94487d; continue; }
          if (c === 0x2c4) { at = 0x94679b; continue; }
          if (c === 0x320 || c === 0x321 || c === 0x324) { at = 0x94852a; continue; }
          if (c === 0x322) { at = 0x946bd9; continue; }
          if (c === 0x323) { at = 0x947569; continue; }
          if (c === 0x325) { at = 0x948a87; continue; }
          if (c === 0x326) { at = 0x94898d; continue; }
          if (c === 0x384) { at = 0x947cf0; continue; }
          if (c === 0x385) { at = 0x948137; continue; }
          if (c === 0x386) { at = 0x947b4f; continue; }
          if (c === 0x387) { at = 0x948bcd; continue; }
          if (c === 0x3e8) { at = 0x948ec9; continue; }
          if (c === 0x3e9 || c === 0x3ea) { at = 0x948d88; continue; }
          if (c === 0x3eb) { at = 0x948d5f; continue; }
          if ((c >= 0x44c && c <= 0x457) || (c >= 0x514 && c <= 0x51b) || (c >= 0x5dc && c <= 0x5df) ||
              (c >= 0x6a4 && c <= 0x6aa) || (c >= 0x708 && c <= 0x70e)) { at = 0x94905c; continue; }
          if ((c >= 0x4b0 && c <= 0x4b8) || (c >= 0x578 && c <= 0x57e) || (c >= 0x641 && c <= 0x646)) { at = 0x948f97; continue; }
          // Any other code: the error log (00981500, not ported).
          at = 0x9491e6; continue;
        }
        // 0093f7ad (code 4): the run to his place (0x911410, heading esi).
        case 0x93f7ad:
          P.placeRunner(m, p, m.i32(p + 0x48), m.i32(p + 0x4c), esi);
          return 0;
        // 0093f7c5 (code 2): a decision in 16 ticks, the order kept, morale.
        case 0x93f7c5:
          RT.scheduleDecision(m, p, 0x10, 1);
          copyOrder();
          A.moraleChange(m, p, m.i32(mt() + 0xa0ee0));
          return 0;
        // 0093f7fc (code 1): as code 2, sooner and with a third of the
        // morale when the +0xbac roll is not 0.
        case 0x93f7fc:
          if (A.rollBac(m, p) === 0) {
            RT.scheduleDecision(m, p, 0x10, 1);
            A.moraleChange(m, p, m.i32(mt() + 0xa0ee4));
          } else {
            RT.scheduleDecision(m, p, 4, 1);
            A.moraleChange(m, p, div(m.i32(mt() + 0xa0ee4), 3));
          }
          copyOrder();
          return 0;
        // 0093f8cc (codes 0x64, 0x66..0x68, 0x6b..0x6d, 0x73, 0x74,
        // 0x78..0x7d): a set-piece kick taken (0090e7c0); MATCH+0x1fc a
        // free kick (0x7b) whose ball is still live, +0x154 a restart the
        // referee has not stopped (not 0x79, 0x74, 0x7b, 0x6b, 0x7d): the
        // counts, morale and the touch record.
        case 0x93f8cc: {
          Mv.spendEnergy(m, p, m.i32(mt() + 0xa0ef0));
          TK.takeKick(m, p);
          m.w8(mt() + 0x1fc, b(m.i32(p + 0x8cc) === 0x7b && m.i32(m.u32(mt() + 0x68) + 0x10) > esi));
          let v = 0;
          if (m.u32(Mv.match78(m, p) + 0x88) === 0) {
            const c = m.i32(p + 0x8cc);
            v = b(c !== 0x79 && c !== 0x74 && c !== 0x7b && c !== 0x6b && c !== 0x7d);
          }
          m.w8(mt() + 0x154, v);
          if (m.u8(mt() + 0x154) !== 0) {
            inc8(0xc60, 0x32);
            inc16(0xc64, 0x1e);
            A.moraleChange(m, p, m.i32(mt() + 0xa0dd8));
            rec9a0(m.i8(p + 0x9c4) < 0 ? 0xe : 0);
          }
          at = 0x93fa9e; continue;
        }
        // 0093fa9e: unless a short corner (0x78) or a draw product of 100
        // or more, or the captain (team +0x52c) with F+0x20 set, the next
        // decision in 2 ticks.
        case 0x93fa9e: {
          m.w32(TEMP_A, roll(m, p, m.i32(p + 0xbd0) + 2));
          const v = Math.imul(roll(m, p, m.i32(p + 0xb8c) + 2), m.i32(TEMP_A));
          m.w32(TEMP_A, v);
          if (m.i32(p + 0x8cc) === 0x78 || v >= 0x64) { at = 0x9437f9; continue; }
          if (p === m.u32(m.u32(p + 0x6c) + 0x52c) && F.i32(0x20) !== 0) { at = 0x9437f9; continue; }
          RT.scheduleDecision(m, p, 2, 0);
          at = 0x9437f9; continue;
        }
        // 0093fb0e (code 0x72): a throw-in taken.
        case 0x93fb0e:
          Mv.spendEnergy(m, p, m.i32(mt() + 0xa0ef0));
          EV.playerEvent(m, p, 0x1f80, 0, 0);
          TK.takeKick(m, p);
          m.w8(mt() + 0x154, b(m.u32(Mv.match78(m, p) + 0x88) === 0));
          if (m.u8(mt() + 0x154) !== 0) {
            A.moraleChange(m, p, m.i32(mt() + 0xa0ddc));
            inc8(0xc60, 0x30);
            inc16(0xc64, 0x1a);
            rec9a0(0x13);
          }
          at = 0x93fc12; continue;
        case 0x93fc12:
          RT.scheduleDecision(m, p, 2, 0);
          at = 0x9437f9; continue;
        // 0093fc22 (codes 0x69, 0x6a): a corner taken.
        case 0x93fc22:
          Mv.spendEnergy(m, p, m.i32(mt() + 0xa0ef0));
          TK.takeKick(m, p);
          m.w8(mt() + 0x154, b(m.u32(Mv.match78(m, p) + 0x88) === 0));
          if (m.u8(mt() + 0x154) !== 0) {
            A.moraleChange(m, p, m.i32(mt() + 0xa0ddc));
            inc8(0xc60, 0x30);
            inc16(0xc64, 0x1a);
            rec9a0(0x1a);
          }
          at = 0x93fc12; continue;
        // 0093fd0c (codes 0x75..0x77): a penalty taken.
        case 0x93fd0c:
          TK.takeKick(m, p);
          rec9a0(0x11);
          at = 0x93fc12; continue;
        // 0093fd9c (codes 0x6e..0x71): a goal kick taken (0x6e not counted).
        case 0x93fd9c: {
          Mv.spendEnergy(m, p, m.i32(mt() + 0xa0f00));
          TK.takeKick(m, p);
          m.w8(mt() + 0x154, b(m.u32(Mv.match78(m, p) + 0x88) === 0 && m.i32(p + 0x8cc) !== 0x6e));
          if (m.u8(mt() + 0x154) !== 0) {
            A.moraleChange(m, p, m.i32(mt() + 0xa0dd8));
            inc8(0xc60, 0x32);
            inc16(0xc64, 0x1e);
            rec9a0(0);
          }
          at = 0x93fc12; continue;
        }
        // 0093fe9b (code 0xc9): the keeper kicks the ball out of his hands
        // (a fumble first, or a punt when he is slow to it), the comment.
        case 0x93fe9b:
          if (fumbles(() => A.paceBonus(m, p))) { at = 0x94129f; continue; }
          Mv.spendEnergy(m, p, m.i32(mt() + 0xa0f08));
          m.w32(TEMP_A, R.randRangeLogged(m, p, -2000, -400));
          if (m.i32(p + 0x8c8) < m.i32(TEMP_A) && m.i32(p + 0x54) > 0x64 && m.i32(mt() + 0x6dc) > 0x64) {
            P.punt(m, p);
            A.moraleChange(m, p, m.i32(mt() + 0xa0e40));
            m.w32(mt() + 0xd0, B.nextBounceTick(m, m.u32(mt() + 0x68)));
            at = 0x940438; continue;
          }
          if (m.u32(Mv.match78(m, p) + 0x88) !== 0 || !freshPull()) { at = 0x9402e7; continue; }
          if (m.i8(p + 0x8df) > -1) {
            pullSeen(() => ((JC.inAttackedBoxHere(m, A.sidePlayer(m, p)) & 0xff) ? 0x1f55 : 0x2158));
            at = 0x9402e7; continue;
          }
          ebx = mt();
          if (m.u8(ebx + 0x41da8) === 0) { at = 0x9402e7; continue; }
          EV.playerEvent(m, p, keeperComment() || 0x1f4c, 0, 0);
          at = 0x9402e7; continue;
        case 0x9402e7:
          P.stunOpponents(m, p);
          at = 0x9402ee; continue;
        case 0x9402ee:
          m.w32(p + 0x9bc, m.i32(p + 0x8c8));
          copyOrder();
          at = 0x9484f2; continue;
        // 00940312 (code 0xc8): the keeper throws or rolls the ball out.
        case 0x940312:
          if (fumbles(() => A.paceBonus(m, p))) { at = 0x94129f; continue; }
          Mv.spendEnergy(m, p, m.i32(mt() + 0xa0f08));
          m.w32(TEMP_A, R.randRangeLogged(m, p, -1000, -400));
          if (m.i32(p + 0x8c8) < m.i32(TEMP_A) && m.i32(p + 0x54) > 0x64 && m.i32(mt() + 0x6dc) > 0x64) {
            P.punt(m, p);
            A.moraleChange(m, p, m.i32(mt() + 0xa0e40));
            m.w32(mt() + 0xd0, B.nextBounceTick(m, m.u32(mt() + 0x68)));
            PA.runTo(m, p, x8bc(), y8c0(), m.i32(p + 0x8c4), 0x10);
            at = 0x940438; continue;
          }
          if (m.u32(Mv.match78(m, p) + 0x88) !== 0 || !freshPull()) { at = 0x940b52; continue; }
          if (m.i8(p + 0x8df) > -1) {
            pullSeen(() => 0x1f55);
            at = 0x940b52; continue;
          }
          ebx = mt();
          if (m.u8(ebx + 0x41da8) === 0) { at = 0x940b52; continue; }
          {
            const c = keeperComment();
            if (c !== null) EV.playerEvent(m, p, c, 0, 0);
            else {
              const c2 = keeperComment2(true);
              if (c2) EV.playerEvent(m, p, c2[0], c2[1], 0);
              else EV.playerEvent(m, p, 0x1f4b, 0, 0);
            }
          }
          at = 0x940b52; continue;
        case 0x940b52:
          P.stunOpponents(m, p);
          PA.runTo(m, p, x8bc(), y8c0(), m.i32(p + 0x8c4), 0x10);
          m.w32(p + 0x9bc, m.i32(p + 0x8c8));
          copyOrder();
          at = 0x9484f2; continue;
        // 00940438: the next decision in 3 ticks.
        case 0x940438:
          m.w32(p + 0x9c8, (m.i32(mt() + 0xb0) + 3) | 0);
          m.w8(p + 0x9cc, 0);
          return 0;
        // 00940b9b (code 0xcb): a throw-out, with the comment list unless
        // the player is in possession (+0x882 & 1) or comments are off.
        case 0x940b9b: {
          if ((m.u8(p + 0x882) & 1) || m.u8(mt() + 0x41da8) === 0) { at = 0x9402ee; continue; }
          const c2 = keeperComment2(false);
          if (c2) EV.playerEvent(m, p, c2[0], c2[1], 0);
          else EV.playerEvent(m, p, 0x1f40, 0, 0);
          at = 0x9402ee; continue;
        }
        // 00940fbd (code 0xca): the keeper runs with the ball in his hands:
        // a fumble (draw against 10^6), else the events and the run, the
        // ball kept in the pitch (5 from the lines) over the ticks to +0x34.
        case 0x940fbd: {
          m.w32(TEMP_B, (A.roll(m, p, 0xc00, 2) + m.i32(mt() + 0x64)) | 0);
          if (m.i32(TEMP_B) > roll(m, p, 0xf4240)) {
            P.punt(m, p);
            m.w32(mt() + 0xd0, B.nextBounceTick(m, m.u32(mt() + 0x68)));
            fall(roll(m, p, 10), m.i32(p + 0x8cc));
            at = 0x9437f9; continue;
          }
          Mv.spendEnergy(m, p, m.i32(mt() + 0xa0f08));
          if (m.u32(Mv.match78(m, p) + 0x88) === 0 && m.u8(p + 0x8ad) === 0) {
            if (m.i8(p + 0x8df) > -1) {
              const q = m.u32((m.u32(p + 0x70) + 4 * m.i8(p + 0x8df) + 0x4cc) >>> 0);
              EV.pairEvent(m, p, 0x1f49, q, 0, 0);
              A.moraleChange(m, p, m.i32(mt() + 0xa0df4));
            } else EV.playerEvent(m, p, 0x1f48, 0, 0);
          }
          esi = p + 0x8bc;
          PA.runTo(m, p, x8bc(), y8c0(), m.i32(p + 0x8c4), m.i32(p + 0x8d8));
          edi = (m.i32(mt() + 0xb0) + 1) | 0;
          if (!(edi > m.i32(p + 0x34))) {
            while (m.u8(p + 0x8ad) === 0) {
              B.pointAt(fm, m.u32(mt() + 0x68), edi, { x: FBASE + 0x40, y: FBASE + 0x44, h: FBASE + 0x4c, tag: FBASE + 0x48 });
              const x = F.i32(0x40), y = F.i32(0x44);
              if (x < 5 || x > ((m.i32(p + 0x7c) - 5) | 0) || y < 5 || y > ((m.i32(p + 0x78) - 5) | 0)) {
                PA.runTo(m, p, m.i32(esi), y8c0(), m.i32(p + 0x8c4), m.i32(p + 0x8d8) | 0x400000);
                break;
              }
              edi = (edi + 1) | 0;
              if (!(edi <= m.i32(p + 0x34))) break;
            }
          }
          m.w32(p + 0x9bc, m.i32(p + 0x8c8));
          copyOrder();
          esi = (p + 0x8e4) | 0;
          edi = (p + 0x90c) | 0;
          if ((A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) && F.i32(0x20) !== 0 &&
              A.pressureField(m, p, 0x8b0, false) !== 0) { at = 0x9484f2; continue; }
          {
            let v = (m.i32(p + 0x24) + 3) | 0;
            const c = m.i32(p + 0x34);
            if (!(v < c)) v = c;
            m.w32(p + 0x9c8, v);
            m.w8(p + 0x9cc, 0);
          }
          return 0;
        }
        // 009411cf (code 0x191): an opponent who holds the player
        // (+0xac4, the other team) becomes his marker +0xaac.
        case 0x9411cf: {
          if (m.u8(p + 0x882) & 1) { at = 0x94811c; continue; }
          const q = m.u32(p + 0xac4);
          if (q === 0 || m.u32(q + 0x6c) === m.u32(p + 0x6c)) { at = 0x94811c; continue; }
          m.w32(p + 0xaac, q);
          copyOrder();
          return 0;
        }
        // 00941217 (code 0xd5): the keeper's kick from his hands into
        // the order's target (a fumble first).
        case 0x941217:
          if (fumbles(() => Mv.paceA(m, p))) { at = 0x94129f; continue; }
          at = 0x9412d0; continue;
        case 0x9412d0: {
          Mv.spendEnergy(m, p, m.i32(mt() + 0xa0f08));
          A.setCoordsToBallPlayer(m, m.u32(mt() + 0x68), m.i32(mt() + 0x6d8), 0);
          let v = (Mv.paceA(m, p) + 0x64) | 0;
          m.w32(TEMP_B, v);
          const cap = (m.i32(p + 0x54) + 0x64) | 0;
          if (!(v < cap)) { v = cap; m.w32(TEMP_B, v); }
          v = (v + div(m.i32(p + 0x9bc), -5)) | 0;
          m.w32(TEMP_B, v);
          if (!(v > 0xc8)) v = 0xc8;
          esi = (p + 0x8bc) | 0;
          B.plotPath(m, m.u32(mt() + 0x68), x8bc(), y8c0(), 0, v, -1, 0, m.i32(p + 0x8cc), 0, -1, 0, -1);
          PA.runTo(m, p, m.i32(esi), y8c0(), m.i32(p + 0x8c4), 0x10);
          A.setMarked(m, mt(), p, -1);
          A.clearHolder(m, mt());
          m.w32(mt() + 0x42680, 0);
          m.w32(mt() + 0xd0, B.nextBounceTick(m, m.u32(mt() + 0x68)));
          m.w32(p + 0x9c8, (m.i32(mt() + 0xb0) + 3) | 0);
          m.w8(p + 0x9cc, 0);
          if (m.i32(p + 0x8f4) !== 0xd5) {
            const side = A.sidePlayer(m, p);
            const code = (JC.inAttackedBoxHere(m, A.sidePlayer(m, p)) & 0xff) ? 0x1f55 : 0x2158;
            EV.pairEvent(m, p, code, side, 0, 0);
          }
          {
            const g = mt();
            m.w32(g + 0xd8, m.i32(g + 0xb0));
          }
          if (m.u32(Mv.match78(m, p) + 0x88) === 0) {
            if (freshPull() && m.i8(p + 0x8df) > -1) {
              inc8(0xc60, 0x15);
              m.w32(p + 0x93c, (m.i32(p + 0x93c) + 1) | 0);
              m.w32(p + 0x97c, m.i32(p + 0x978));
              m.w32(p + 0x984, m.i32(p + 0x980));
              m.w32(p + 0x978, m.i32(mt() + 0xb0));
              m.w32(p + 0x980, m.u32((m.u32(p + 0x70) + 4 * m.i8(p + 0x8df) + 0x4cc) >>> 0));
              A.moraleChange(m, p, m.i32(mt() + 0xa0df0));
              const y = div(y8c0(), 10), x = div(m.i32(esi), 10);
              const g = mt();
              const by = div(m.i32(g + 0x6d4), 10), bx = div(m.i32(g + 0x6d0), 10);
              const side = A.sidePlayer(m, p);
              PE.setBytes8(m, p + 0x9a0, [0xa, m.u8(p + 0x830), m.u8(side + 0x830), 0, bx, by, x, y]);
            }
            A.moraleChange(m, p, m.i32(mt() + 0xa0df8));
          }
          P.stunOpponents(m, p);
          at = 0x9437ff; continue;
        }
        // 009415b1 (codes 0xcd, 0xd6): the keeper's kick from the ground
        // or a drop kick (a fumble first): its pace (edi) from the order,
        // the ball's height and the distance, an error on the heading and
        // the length, a long one for 0xcd (towards the attacking goal), the
        // ball's path, the run and the comment.
        case 0x9415b1:
          if (fumbles(() => Mv.paceA(m, p))) { at = 0x94129f; continue; }
          at = 0x941639; continue;
        case 0x941639: {
          Mv.spendEnergy(m, p, m.i32(mt() + 0xa0f08));
          A.setCoordsToBallPlayer(m, m.u32(mt() + 0x68), m.i32(mt() + 0x6d8), 0);
          const newer = ver() >= 0xd1;
          {
            const q = div(m.i32(mt() + 0x6dc), 4);
            edi = ((newer ? m.i32(p + 0x8c4) : Mv.paceA(m, p)) + 0x64) | 0;
            const c = m.i32(p + 0x54);
            const hi = q > c ? q : c;
            if (!(edi < ((hi + 0x64) | 0))) edi = (hi + 0x64) | 0;
          }
          esi = m.i32(mt() + 0x6d8);
          {
            const r = A.roll(m, p, 0xbd0, 2);
            edi = (edi + div(Math.imul(Math.imul(esi, esi), esi), (r + 1) | 0)) | 0;
          }
          const low = newer ? (m.i32(p + 0x8c4) + 0x32) | 0 : (Mv.paceA(m, p) + 0x32) | 0;
          if (edi < low) edi = newer ? low : (Mv.paceA(m, p) + 0x32) | 0;
          else if (edi > 0x190) edi = 0x190;
          esi = Mv.headingTo(m, p, x8bc(), y8c0());
          ebx = Mv.distanceTo(m, p, x8bc(), y8c0(), 1);
          m.w32(TEMP_A, roll(m, p, (div(A.pressureField(m, p, 0x8b0, false), 5) + 5) | 0));
          if (!(A.canSee(m, p, x8bc(), y8c0(), 0) & 0xff)) {
            m.w32(TEMP_A, (m.i32(TEMP_A) + roll(m, p, 0x14 - m.i32(p + 0xc54))) | 0);
          }
          {
            const r = roll(m, p, div((m.i32(p + 0x9bc) - 0x64) | 0, 20));
            const c = (m.i32(TEMP_A) - r) | 0;
            const h = div(c, 2);
            m.w32(TEMP_A, c);
            m.w32(TEMP_B, h < 5 ? 5 : (h > 0x2d ? 0x2d : h));
          }
          if (A.roll(m, p, 0xbec, 2) < m.i32(TEMP_A)) {
            const sp = m.i32(TEMP_B);
            esi = (esi + R.randRangeLogged(m, p, -sp | 0, sp)) | 0;
            if (i16(esi) > 0x167) esi = (esi - 0x168) | 0;
            if (i16(esi) < 0) esi = (esi + 0x168) | 0;
            m.w32(TEMP_A, roll(m, p, 0x14));
            if (A.roll(m, p, 0xbd0, 2) < m.i32(TEMP_A)) {
              ebx = (ebx + R.randRangeLogged(m, p, div(ebx, -5), div(ebx, 5))) | 0;
            }
            m.w32(p + 0x8bc, (B.spinDriftX(m, esi, ebx) + m.i32(mt() + 0x6d0)) | 0);
            m.w32(p + 0x8c0, (B.spinDriftY(m, esi, ebx) + m.i32(mt() + 0x6d4)) | 0);
          }
          at = 0x9418fa; continue;
        }
        case 0x9418fa: {
          if (m.i32(p + 0x8cc) !== 0xcd) { at = 0x941a40; continue; }
          if (ver() >= 0xd1 && m.i32(p + 0x8c4) < Mv.paceA(m, p)) { at = 0x941a40; continue; }
          ebx = (ebx & ~0xff) | m.u8(p + 0x5b);
          if (i16(B.headingDifference(m, esi, m.u8(p + 0x5b) !== 0 ? 0 : 0xb4)) > 0x2d) { at = 0x941a40; continue; }
          if (!(i16(B.headingDifference(m, esi, m.u16(p + 0x50))) < 0x2d)) { at = 0x941a40; continue; }
          {
            const a = div(m.i32(p + 0x350), 2);
            const c = m.i8(p + 0x818);
            ebx = Math.imul((((-a - c) | 0) - div(m.i32(p + 0x348), 2) + 0x1e) | 0, 0x64);
          }
          m.w32(TEMP_A, roll(m, p, ebx));
          if (!(m.i32(p + 0x348) > roll(m, p, m.i32(TEMP_A)))) { at = 0x941a40; continue; }
          if (!(A.toGoal(m, p, false) > 0xb4)) { at = 0x941a40; continue; }
          ebx = R.randRangeLogged(m, p, 0x64, 0x96);
          if (P.reachLanding(m, p, esi, 0, 0, ebx) & 0xff) { at = 0x941a40; continue; }
          m.w32(p + 0x8bc, (B.spinDriftX(m, esi, ebx) + m.i32(mt() + 0x6d0)) | 0);
          m.w32(p + 0x8c0, (B.spinDriftY(m, esi, ebx) + m.i32(mt() + 0x6d4)) | 0);
          {
            const e = (div(Math.imul(ebx, 3), 4) + edi) | 0;
            const c = edi > e ? edi : e;
            if (c > 0x190) edi = 0x190;
            else if (!(edi > e)) edi = e;
          }
          at = 0x941a40; continue;
        }
        case 0x941a40: {
          const hgt = m.i32(mt() + 0x6d8) !== 0 ? -1 : 0;
          ebx = (p + 0x8bc) | 0;
          B.plotPath(m, m.u32(mt() + 0x68), x8bc(), y8c0(), 0, edi, -1, 0, m.i32(p + 0x8cc), 0, -1, 0, hgt);
          PA.runTo(m, p, m.i32(ebx), y8c0(), m.i32(p + 0x8c4), 0x10);
          A.setMarked(m, mt(), p, -1);
          A.clearHolder(m, mt());
          m.w32(mt() + 0x42680, 0);
          m.w32(mt() + 0xd0, B.nextBounceTick(m, m.u32(mt() + 0x68)));
          {
            const g = mt();
            const ball = m.u32(g + 0x68);
            const k10 = m.i32(ball + 0x10), kc = m.i32(ball + 0xc);
            let v = (m.i32(g + 0xb0) + 3) | 0;
            let done = false;
            if (k10 > -1) {
              esi = kc < v ? kc : v;
              if (((k10 - 1) | 0) < esi) { v = (k10 - 1) | 0; done = true; }
            }
            if (!done && kc < v) v = kc;
            m.w32(p + 0x9c8, v);
          }
          m.w8(p + 0x9cc, 0);
          if (m.u32(Mv.match78(m, p) + 0x88) !== 0 || !freshPull()) { at = 0x941ef3; continue; }
          if (m.i8(p + 0x8df) > -1) {
            edi = m.u32((m.u32(p + 0x70) + 4 * m.i8(p + 0x8df) + 0x4cc) >>> 0);
            if (edi === A.sidePlayer(m, p)) {
              const code = (JC.inAttackedBoxHere(m, A.sidePlayer(m, p)) & 0xff) ? 0x1f55 : 0x2158;
              EV.pairEvent(m, p, code, edi, 0, 0);
              const g = mt();
              m.w32(g + 0xd8, m.i32(g + 0xb0));
            } else EV.pairEvent(m, p, 0x1f4a, edi, 0, 0);
            inc8(0xc60, 0x15);
            m.w32(p + 0x93c, (m.i32(p + 0x93c) + 1) | 0);
            m.w32(p + 0x97c, m.i32(p + 0x978));
            m.w32(p + 0x984, m.i32(p + 0x980));
            m.w32(p + 0x978, m.i32(mt() + 0xb0));
            m.w32(p + 0x980, m.u32((m.u32(p + 0x70) + 4 * m.i8(p + 0x8df) + 0x4cc) >>> 0));
            A.moraleChange(m, p, m.i32(mt() + 0xa0df0));
            const y = div(y8c0(), 10), x = div(m.i32(ebx), 10);
            const g = mt();
            const by = div(m.i32(g + 0x6d4), 10), bx = div(m.i32(g + 0x6d0), 10);
            PE.setBytes8(m, p + 0x9a0, [0xa, m.u8(p + 0x830), m.u8(p + 0x8df), 0, bx, by, x, y]);
            P.stunOpponents(m, p);
            esi = ebx;
            at = 0x9437ff; continue;
          }
          if (m.u8(mt() + 0x41da8) !== 0) {
            let c = keeperComment();
            if (c === null) c = (m.u8(p + 0x9c1) !== 0 && (A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) & 0xff)) ? 0x20d1 : 0x1f4b;
            EV.playerEvent(m, p, c, 0, 0);
          }
          A.moraleChange(m, p, m.i32(mt() + 0xa0df8));
          at = 0x941ef3; continue;
        }
        case 0x941ef3:
          P.stunOpponents(m, p);
          esi = ebx;
          at = 0x9437ff; continue;
        // 00941f01 (code 0xd4): the player holds the ball (+0x8ae).
        case 0x941f01:
          m.w8(p + 0x8ae, 1);
          m.w32(p + 0x9bc, m.i32(p + 0x8c8));
          copyOrder();
          esi = (p + 0x8e4) | 0;
          edi = (p + 0x90c) | 0;
          at = 0x948461; continue;
        // 0094129f: the keeper fumbles: the ball spills (punt), he falls
        // (the draw in esi).
        case 0x94129f:
          P.punt(m, p);
          m.w32(mt() + 0xd0, B.nextBounceTick(m, m.u32(mt() + 0x68)));
          fall(esi, m.i32(p + 0x8cc));
          at = 0x9437f9; continue;
        // 009437f9: the order kept (+0x9bc cleared); the function returns.
        // 009437ff copies the ten dwords at esi (the order, as every path
        // here has it) to +0x8e4.
        case 0x9437f9:
          esi = (p + 0x8bc) | 0;
          at = 0x9437ff; continue;
        case 0x9437ff:
          for (let k = 0; k < 0x28; k += 4) m.w32(p + 0x8e4 + k, m.i32((esi + k) | 0));
          m.w32(p + 0x9bc, 0);
          return 0;
        // 009484f2: the next decision next tick.
        case 0x9484f2:
          m.w32(p + 0x9c8, (m.i32(mt() + 0xb0) + 1) | 0);
          m.w8(p + 0x9cc, 1);
          return 0;
        // 00949212: the epilogue.
        case 0x949212:
          return 0;
        default:
          return at;
      }
    }
  }

  const api = { action, Frame, NotPorted };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMAction = api;
})(this);
