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
  const CM = node ? require('./commentary.js') : root.CMCommentary;
  const OF = node ? require('./offside.js') : root.CMOffside;
  const G = node ? require('./geometry.js') : root.CMGeometry;
  const AT = node ? require('./attributes.js') : root.CMAttributes;
  const OC = node ? require('./open-cell.js') : root.CMOpenCell;
  const KO = node ? require('./kickout.js') : root.CMKickout;
  const SH = node ? require('./act-shots.js') : root.CMActShots;
  const PS = node ? require('./possession.js') : root.CMPossession;
  const PC = node ? require('./pass-choice.js') : root.CMPassChoice;
  const KP = node ? require('./kick-plan.js') : root.CMKickPlan;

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
    // The touch record of a kick at goal or a played restart (kind, his
    // shirt, -1, the ball's spot and the order's x in tenths, the far end's
    // y in tenths).
    const recShot = code => {
      const ey = div(Mv.endYFlipped(m, p), 10), x = div(x8bc(), 10);
      const g = mt();
      const by = div(m.i32(g + 0x6d4), 10), bx = div(m.i32(g + 0x6d0), 10);
      PE.setBytes8(m, p + 0x9a0, [code, m.u8(p + 0x830), 0xff, 0, bx, by, x, ey]);
    };
    // +0x8bc / +0x8c0 moved by up to n either way, kept on the pitch.
    const jitter = n => {
      let v = (x8bc() + R.randRangeLogged(m, p, -n, n)) | 0;
      m.w32(p + 0x8bc, v);
      if (v < 0) v = 0;
      else if (v > m.i32(p + 0x7c)) v = m.i32(p + 0x7c);
      m.w32(p + 0x8bc, v);
      v = (y8c0() + R.randRangeLogged(m, p, -n, n)) | 0;
      m.w32(p + 0x8c0, v);
      if (v < 0) v = 0;
      else if (v > m.i32(p + 0x78)) v = m.i32(p + 0x78);
      m.w32(p + 0x8c0, v);
    };
    // A high, hard ball (MATCH+0x6d8 over 10..29, +0x6dc over 100..1099)
    // and a 0xb8c roll of 0: the target moved by up to 20.
    const highBallJitter = () => {
      const r = roll(m, p, 0x14);
      if (m.i32(mt() + 0x6d8) > ((r + 10) | 0)) {
        const r2 = roll(m, p, 1000);
        if (m.i32(mt() + 0x6dc) > ((r2 + 100) | 0) && A.roll(m, p, 0xb8c, 2) === 0) jitter(0x14);
      }
    };
    // |+0x4c - the team's line +0x578| (DEBUG keeps the difference).
    const offLine = t => {
      const d = (m.i32(p + 0x4c) - m.i32(m.u32(p + t) + 0x578)) | 0;
      m.w32(DEBUG, d);
      return d > 0 ? d : -d | 0;
    };
    // 005950d0: true unless MATCH+0x6c8 bit 17 is set (the counts are
    // kept only with it set).
    const statsOff = () => ((m.u32(mt() + 0x6c8) >>> 17) & 1) === 0;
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
    // The restart fouls' start (0094404d..): energy, to the spot; the
    // opponent: the ball's player when `ballFirst` and there is one, else
    // the one in slot +0x8de, or +0x8df (null when that is 0xff too).
    const foulStart = ballFirst => {
      Mv.spendEnergy(m, p, m.i32(mt() + 0xa0efc));
      A.moveToSpot(m, p, 1);
      if (ballFirst) {
        const h = m.u32(mt() + 0x423f8);
        if (h !== 0) return h;
      }
      let al = m.i8(p + 0x8de);
      if (!(al > -1)) {
        al = m.i8(p + 0x8df);
        if (al === -1) return null;
      }
      return m.u32((m.u32(p + 0x70) + 4 * al + 0x4cc) >>> 0);
    };
    // The referee notes the foul: on q (his spot, q itself, a flag for q's
    // +0x8f4 0xd0) or, with q 0, at the ball's spot.
    const foulNote = q => {
      let x, y, c, f;
      if (q !== 0) {
        f = b(m.i32(q + 0x8f4) === 0xd0);
        c = m.i32(p + 0x8cc);
        y = m.i32(q + 0x4c);
        x = m.i32(q + 0x48);
      } else {
        f = 0;
        c = m.i32(p + 0x8cc);
        y = m.i32(mt() + 0x6d4);
        x = m.i32(mt() + 0x6d0);
      }
      P.noteFoul(m, Mv.match78(m, p), p, x, y, c, ebx, q, F.i32(0x18), F.i32(0x14), f);
    };
    // 16 less the +0x34c and +0x344 rolls, 2 at least.
    const rollTicks = () => {
      let v = (0x10 - A.roll(m, p, 0x34c, 2)) | 0;
      v = (v - A.roll(m, p, 0x344, 0)) | 0;
      return v > 2 ? v : 2;
    };
    // The shot the last kicker (MATCH+0x42414) took off the restart
    // counted back (009449b7 / 00944bf3): when it is the shooter
    // (+0x42420), the restart has not been counted (+0x1d8), no foul is
    // pending, the ball's kick +0x3f10 is a shot (0x12c..0x13c) whose
    // frame tick +0x3ef8 is unset or this tick, and the restart spot is
    // further from the shot's target than half +0x1b0: his counts go down
    // (two more when the ball was touched, +0x3ef0); +0x1d8 set.
    const countBack = () => {
      let g = mt();
      if (m.u32(g + 0x42414) === 0) return;
      if (m.u8(g + 0x1d8) !== 0) return;
      if (m.u32(Mv.match78(m, p) + 0x88) !== 0) return;
      g = mt();
      if (m.u32(g + 0x42420) !== m.u32(g + 0x42414)) return;
      const ball = m.u32(g + 0x68);
      const k = m.i32(ball + 0x3f10);
      if (k < 0x12c || k > 0x13c) return;
      const t = m.i32(ball + 0x3ef8);
      if (t >= 0 && t <= ((m.i32(g + 0xb0) - 1) | 0)) return;
      esi = mt();
      const y1 = m.i32(esi + 0x1a8), x1 = m.i32(esi + 0x1a4), y0 = m.i32(esi + 0x6d4), x0 = m.i32(esi + 0x6d0);
      const d = B.distanceBetween(x0, y0, x1, y1);
      if (!(d > div(m.i32(esi + 0x1b0), 2))) return;
      const dec = (o, k2) => { const r = m.u32(m.u32(mt() + 0x42414) + o); m.w8(r + k2, m.u8(r + k2) - 1); };
      dec(0xc60, 0x12);
      dec(0xc64, 0x11);
      if (m.u32(m.u32(mt() + 0x68) + 0x3ef0) !== 0) {
        dec(0xc60, 0x13);
        dec(0xc64, 0x12);
      }
      m.w8(mt() + 0x1d8, 1);
    };
    // The keeper's morale after a save (00944d40 / 00944fe4): in the box
    // or the team's +0x52c, near his end or near +0x52c, else.
    const keeperMorale = () => {
      let v;
      if ((JC.inAttackedBoxHere(m, p) & 0xff) || (A.nearTeam52c(m, p, 0) & 0xff)) v = m.i32(mt() + 0xa0e28);
      else if ((A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) || (A.nearTeam52c(m, p, 1) & 0xff)) v = m.i32(mt() + 0xa0e24);
      else v = m.i32(mt() + 0xa0e20);
      A.moraleChange(m, p, v);
    };
    // A save that mattered (00944d99 / 00945047): the ball's holder
    // MATCH+0x42408 clear at the far end, or free in the box, or the
    // keeper near his goal, or the holder far out (or in hand): morale
    // and the mark +0x24 in the frame.
    const keeperMark = () => {
      let mark = false;
      if (A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) {
        esi = m.u32(mt() + 0x42408);
        if (esi !== 0 && (A.nearFarEnd(m, esi, m.i32(esi + 0x4c), 300) & 0xff) && A.pressureField(m, esi, 0x8b0, false) === 0) mark = true;
      }
      if (!mark && (JC.inAttackedBoxHere(m, p) & 0xff)) {
        esi = m.u32(mt() + 0x42408);
        if (esi !== 0 && (A.farBox(m, esi, m.i32(esi + 0x48), m.i32(esi + 0x4c), 0xb4, 0xdc) & 0xff) &&
            A.pressureField(m, esi, 0x8b0, false) < 0x32) mark = true;
      }
      if (!mark && A.toGoal(m, p, true) < 0x64) mark = true;
      if (!mark) {
        esi = m.u32(mt() + 0x42408);
        if (esi !== 0) {
          if ((A.farBox(m, esi, m.i32(esi + 0x48), m.i32(esi + 0x4c), 0xb4, 0xdc) & 0xff) && m.u8(esi + 0x9c1) !== 0) mark = true;
          else if (m.u8(esi + 0x9c0) !== 0) mark = true;
        }
      }
      if (mark) {
        const v = m.i32(mt() + 0xa0e2c);
        F.w8(0x24, 1);
        A.moraleChange(m, p, v);
      } else F.w8(0x24, 0);
    };
    // The save's counts and the touch record (kind 0xd, -1, the mark
    // +0x24 in the frame, the ball's spot and the order's in tenths).
    const saveRecord = () => {
      inc8(0xc60, 0x3b);
      inc16(0xc64, 0x2a);
      const ty = div(y8c0(), 10), tx = div(x8bc(), 10);
      const g = mt();
      const by = div(m.i32(g + 0x6d4), 10), bx = div(m.i32(g + 0x6d0), 10);
      PE.setBytes8(m, p + 0x9a0, [0xd, m.u8(p + 0x830), 0xff, F.i32(0x24), bx, by, tx, ty]);
    };
    // A set piece of the holder's side just now (MATCH+0x1ec within -4..8
    // ticks of now, +0x144 set).
    const freshSetPiece = () => {
      const g = mt();
      const t = m.i32(g + 0xb0), k = m.i32(g + 0x1ec);
      if (k < ((t - 4) | 0) || k > ((t + 8) | 0)) return false;
      return m.u8(g + 0x144) !== 0;
    };
    // 0x2113 when MATCH+0x1f5 is set and he is within 150 of his goal.
    const near1f5 = () => m.u8(mt() + 0x1f5) !== 0 && !(A.toGoal(m, p, false) > 0x96);
    // in his box with no pressure on him
    const freeInBox = () => (A.farBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c), 0xb4, 0xdc) & 0xff) &&
      A.pressureField(m, p, 0x8b0, false) === 0;
    // The dribble draw (00945681.. / 00945a46..): ebx (the keeper's base)
    // plus twice his pressure less 50 less the most of -+0x54, -+0x6dc
    // and +0x9bc / 10, capped at +0x28 in the frame, plus the ball's
    // height squared; a draw of it in TEMP_A. `low` (0x9483e4 unless the
    // caller names another) when ebx is not over 100 or the draw not over
    // +0xbd0 squared / 8; then (edi 0x4000) 0 without +0x9c4 & 0x4000,
    // 0x946b67 when a +0x34c * +0xbd0 draw beats a second draw of ebx
    // (TEMP_B), else 1.
    const dribble = (low = 0x9483e4) => {
      esi = -m.i32(p + 0x54) | 0;
      const c = -m.i32(mt() + 0x6dc) | 0;
      edi = esi > c ? esi : c;
      const t = div(m.i32(p + 0x9bc), 10);
      esi = edi > t ? edi : t;
      ebx = (ebx + ((Math.imul(A.pressureField(m, p, 0x8b0, false), 2) - 0x32 - esi) | 0)) | 0;
      if (!(ebx < F.i32(0x28))) ebx = F.i32(0x28);
      {
        const h = m.i32(mt() + 0x6d8);
        ebx = (ebx + Math.imul(h, h)) | 0;
      }
      const r = roll(m, p, ebx);
      m.w32(TEMP_A, r);
      if (!(ebx > 0x64)) return low;
      {
        const k = m.i32(p + 0xbd0);
        if (!(r > div(Math.imul(k, k), 8))) return low;
      }
      edi = 0x4000;
      if (!(m.u32(p + 0x9c4) & edi)) return 0;
      m.w32(TEMP_B, roll(m, p, ebx));
      if (roll(m, p, Math.imul(m.i32(p + 0x34c), m.i32(p + 0xbd0))) > m.i32(TEMP_B)) return 0x946b67;
      return 1;
    };
    // A roll of +0xb8c and the head's draw (+0x20 in the frame) both not 0.
    const b8cAndDraw = () => A.roll(m, p, 0xb8c, 2) !== 0 && F.i32(0x20) !== 0;
    // The team's +0x588 now; both teams' sums lose half their +0x580
    // (0x95e380; from 0xd5 only a loss), the opponents' with MATCH+0x42674
    // (0 with `last` false).
    const halveSums = (last = true) => {
      m.w32(m.u32(p + 0x6c) + 0x588, m.i32(mt() + 0xb0));
      const t = m.u32(p + 0x6c);
      const half = v => -div(v, 2) | 0;
      if (m.u16(mt() + 6) >= 0xd5) {
        const v = half(m.i32(t + 0x580));
        A.addTeamSum(m, t, v > 0 ? 0 : v, 0);
        const o = m.u32(p + 0x70);
        const v2 = half(m.i32(o + 0x580));
        A.addTeamSum(m, o, v2 > 0 ? 0 : v2, last ? m.u32(mt() + 0x42674) : 0);
      } else {
        A.addTeamSum(m, t, half(m.i32(t + 0x580)), 0);
        const k = last ? m.u32(mt() + 0x42674) : 0;
        const o = m.u32(p + 0x70);
        A.addTeamSum(m, o, half(m.i32(o + 0x580)), k);
      }
    };
    // The keeper's kicks (0x322 / 0x323) start: the order to +0x950 (its
    // address at +0x28 in the frame); the last kicker, when he is the
    // shooter, gains morale (0x966330) and, the ball untouched and the
    // restart not counted, a shot off target in his counts.
    // The order to +0x950, its address at +0x28 in the frame.
    const orderTo950 = () => {
      for (let k = 0; k < 0x28; k += 4) m.w32(p + 0x950 + k, m.i32(p + 0x8bc + k));
      F.w32(0x28, (p + 0x8bc) | 0);
    };
    const inc8At = a => m.w8(a, m.u8(a) + 1);
    const kickStart = () => {
      for (let k = 0; k < 0x28; k += 4) m.w32(p + 0x950 + k, m.i32(p + 0x8bc + k));
      F.w32(0x28, (p + 0x8bc) | 0);
      let g = mt();
      const k = m.u32(g + 0x42414);
      if (k !== 0 && m.u32(g + 0x42420) === k) {
        const v = A.halfPlusCapped(m, g, m.i32(g + 0x1b0), m.i32(g + 0x1b8));
        A.moraleChange(m, m.u32(mt() + 0x42414), v);
        g = mt();
        if (m.u32(m.u32(g + 0x68) + 0x3ef0) === 0 && m.u8(g + 0x1d8) === 0) {
          let r1 = m.u32(m.u32(g + 0x42414) + 0xc60);
          m.w8(r1 + 0x13, m.u8(r1 + 0x13) + 1);
          r1 = m.u32(m.u32(mt() + 0x42414) + 0xc64);
          m.w8(r1 + 0x12, m.u8(r1 + 0x12) + 1);
        }
      }
    };
    // The kick's comment (edi the head's kicker +0x30, `bl` the ball
    // player's flag): after his shot on goal (MATCH+0x1a0 0x138..0x13b)
    // unframed or framed by now, 0x2122 (with no foul pending and the
    // counts on: morale both ways, his record 0x17 and the 4-line
    // entry); with a ball player 0x1f61 then 0x1f41; else by the spot's
    // distance across (plus the height over 15, TEMP_B) times +0x6dc
    // over 7000 / 4000 or not, morale and the opponents' +0x598, the
    // line picked by the ball's +0x3f06 and +0x40 past an end by 120.
    // `kickBig` is set for the line 0x212a / 0x212b.
    let kickBig = false;
    const kickComment = bl0 => {
      kickBig = false;
      let g = mt();
      let shot = false;
      if (edi !== 0) {
        const c = m.i32(g + 0x1a0);
        if (c === 0x138 || c === 0x139 || c === 0x13a || c === 0x13b) {
          const t = m.i32(m.u32(g + 0x68) + 0x3ef8);
          shot = t === -1 || !(t < m.i32(g + 0xb0));
        }
      }
      if (shot) {
        if (m.u32(Mv.match78(m, p) + 0x88) === 0) {
          esi = mt();
          if (!statsOff()) {
            A.moraleChange(m, edi, m.i32(esi + 0xa0e50));
            A.moraleChange(m, p, m.i32(mt() + 0xa0e84));
            m.w8(edi + 0x9a4, 0x17);
            const now = m.i32(mt() + 0xb0);
            const t = P.periodMinuteNow(m, mt());
            A.appendRecord18(m, m.u32(mt() + 0x90), m.u8(edi + 0x74), m.u8(edi + 0x830), 4, t, now, 1, -1);
          }
        }
        return 0x2122;
      }
      if (bl0) {
        EV.playerEvent(m, p, 0x1f61, 0, 0);
        return 0x1f41;
      }
      let d = (m.i32(g + 0x6d0) - m.i32(p + 0x48)) | 0;
      m.w32(DEBUG, d);
      d = d > 0 ? d : -d | 0;
      m.w32(TEMP_B, d);
      const h = m.i32(mt() + 0x6d8);
      if (h > 0xf) { d = (d + h - 0xf) | 0; m.w32(TEMP_B, d); }
      g = mt();
      const bl = m.u8(m.u32(g + 0x68) + 0x3f06);
      ebx = (ebx & ~0xff) | bl;
      const v = Math.imul(m.i32(g + 0x6dc), d);
      const past = () => (m.u8(p + 0x5b) !== 0 ? m.i32(m.u32(mt() + 0x68) + 0x40) < -0x78
        : m.i32(m.u32(mt() + 0x68) + 0x40) > ((m.i32(p + 0x78) + 0x78) | 0));
      const hit = (mo, tv) => {
        A.moraleChange(m, p, m.i32(mt() + mo));
        A.addTeam598(m, m.u32(p + 0x70), m.i32(mt() + tv));
      };
      if (bl !== 0) {
        if (v > 0x1b58) { hit(0xa0ea8, 0xa0f68); kickBig = true; return past() ? 0x212a : 0x212b; }
        if (v > 0xfa0) { hit(0xa0ea4, 0xa0f6c); return past() ? 0x2128 : 0x2129; }
        hit(0xa0e94, 0xa0f70);
        return past() ? 0x220a : 0x1fe4;
      }
      if (v > 0x1b58) { hit(0xa0ea8, 0xa0f68); return 0x2111; }
      if (v > 0xfa0) { hit(0xa0ea4, 0xa0f6c); return 0x210f; }
      const far = m.i32(mt() + 0x1b0);
      hit(0xa0e8c, 0xa0f70);
      return far < 0x50 ? 0x1fe7 : 0x1fe6;
    };
    // The head's shooter (+0x38 in the frame) on a kick of a code other
    // than 0x324, with the counts on: 0x211b for a team-mate (not him),
    // 0x211c for an opponent.
    const shooterComment = () => {
      if (m.i32(p + 0x8cc) === 0x324 || statsOff()) return;
      const q = F.u32(0x38);
      if (q === 0) return;
      const t = m.u32(q + 0x6c);
      if (t === m.u32(p + 0x6c) && q !== p) EV.playerEvent(m, q, 0x211b, 0, 0);
      else if (t === m.u32(p + 0x70)) EV.playerEvent(m, q, 0x211c, 0, 0);
    };
    // The keeper's catch that mattered (00947b75.. and its copies): the
    // ball player `h` (MATCH+0x423f8) clear near the far end, or in his
    // box under 100 of pressure, or within 120 of his goal, or in hand.
    const holderMark = h => ((A.nearFarEnd(m, h, m.i32(h + 0x4c), 300) & 0xff) && A.pressureField(m, h, 0x8b0, false) === 0) ||
      ((A.farBox(m, h, m.i32(h + 0x48), m.i32(h + 0x4c), 0xb4, 0xdc) & 0xff) && A.pressureField(m, h, 0x8b0, false) < 0x64) ||
      !(A.toGoal(m, h, false) > 0x78) ||
      ((A.farBox(m, h, m.i32(h + 0x48), m.i32(h + 0x4c), 0xb4, 0xdc) & 0xff) && m.u8(h + 0x9c1) !== 0) ||
      m.u8(h + 0x9c0) !== 0;
    // The keeper's catch (0x384..0x386): with `h` and no foul pending,
    // a catch that mattered counts +0x37 and morale (bl 1); morale by
    // where he is (in the box or the team's +0x52c, near his end, else:
    // MATCH+`o`, `o` - 4, `o` - 8; 0xa0e0c for a catch, 0xa0e18 for a
    // parry) and the catch's counts. Returns bl.
    const catchCounts = (h, o) => {
      let bl = 0;
      if (holderMark(h)) {
        inc8(0xc60, 0x37);
        bl = 1;
        A.moraleChange(m, p, m.i32(mt() + 0xa0e1c));
      }
      ebx = (ebx & ~0xff) | bl;
      let v;
      if ((JC.inAttackedBoxHere(m, p) & 0xff) || (A.nearTeam52c(m, p, 0) & 0xff)) v = m.i32(mt() + o);
      else if ((A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) || (A.nearTeam52c(m, p, 1) & 0xff)) v = m.i32(mt() + o - 4);
      else v = m.i32(mt() + o - 8);
      A.moraleChange(m, p, v);
      inc8(0xc60, 0x35);
      inc16(0xc64, 0x22);
      inc8(0xc60, 0x36);
      inc16(0xc64, 0x24);
      return bl;
    };
    // The opponent in slot +0x8de (signed; -1 reads the slot before).
    const slot8de = () => m.u32((m.u32(p + 0x70) + 4 * m.i8(p + 0x8de) + 0x4cc) >>> 0);
    // energy, and none at all for a +0x9d0 of 6
    const catchEnergy = () => {
      Mv.spendEnergy(m, p, m.i32(mt() + 0xa0efc));
      if (m.i32(p + 0x9d0) === 6) Mv.spendEnergy(m, p, 0);
    };
    // After the dribble draw (00945cc2 and its copies): a +0xb8c roll in
    // TEMP_A (a +0xb90 roll when that is 0 and `b90`); a defender, or a
    // man near his end not facing the far end, who can reach the landing
    // with the roll (and the head's draw unless `b90`) passes.
    const landingPass = b90 => {
      m.w32(TEMP_A, A.roll(m, p, 0xb8c, 2));
      if (b90 && m.i32(TEMP_A) === 0) m.w32(TEMP_A, A.roll(m, p, 0xb90, 5));
      if (!(m.u8(p + 0x882) & 1)) {
        if (!(A.nearOwnEnd(m, p, m.i32(p + 0x4c), 0x1c2) & 0xff)) return false;
        esi = m.i32(p + 0x80);
        if (A.facing(m, p, esi, Mv.endYFlipped(m, p), 0x78, 0) & 0xff) return false;
      }
      if (!(P.reachLanding(m, p, -1, 0, 0, 0x3c) & 0xff)) return false;
      if (m.i32(TEMP_A) === 0) return false;
      return b90 || F.i32(0x20) !== 0;
    };
    // The run out with the ball (00945d5a and its copies): men about him
    // (+0x8b8), +0x54 over 100, a +0xbd0 roll under a draw of n (TEMP_A),
    // out of his box, `place` (where else he must not be), an open cell
    // (0x909a90 into the order) facing it.
    const runOut = (n, place) => {
      if (!(A.pressureField(m, p, 0x8b8, true) & 0xff)) return false;
      if (!(m.i32(p + 0x54) > 0x64)) return false;
      m.w32(TEMP_A, roll(m, p, n));
      if (!(A.roll(m, p, 0xbd0, 2) < m.i32(TEMP_A))) return false;
      if (A.farBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c), 0xb4, 0xdc) & 0xff) return false;
      if (!place()) return false;
      esi = (p + 0x8c0) | 0;
      edi = (p + 0x8bc) | 0;
      if (!(OC.bestCell(m, p, edi, esi, 0, 2, -1, -1) & 0xff)) return false;
      return (A.facing(m, p, m.i32(edi), m.i32(esi), 0x4b, 0) & 0xff) !== 0;
    };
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
        // 00941f2c (codes 0x138..0x13b): a free kick or restart played at
        // once (the ball's path from MATCH+0x1a4..), the restart cleared,
        // the counts unless 005950d0 says no (MATCH+0x6c8 bit 17 clear), the
        // touch record when the ball's +0x3ef0 is set; a decision in 4 or 8
        // ticks.
        case 0x941f2c: {
          {
            const g = mt();
            m.w32(g + 0xf8, m.i32(g + 0xb0));
          }
          if (ver() >= 0xd9) m.w32(p + 0x988, m.i32(mt() + 0xb0));
          Mv.spendEnergy(m, p, m.i32(mt() + 0xa0ef8));
          edi = 0;
          m.w32(mt() + 0x42424, 0);
          m.w32(mt() + 0x1cc, m.i32(mt() + 0x6d0));
          m.w32(mt() + 0x1d0, m.i32(mt() + 0x6d4));
          m.w32(mt() + 0x1d4, m.i32(mt() + 0x6d8));
          A.setCoordsToBallPlayer(m, m.u32(mt() + 0x68), m.i32(mt() + 0x6d8), 0);
          {
            const g = mt();
            B.plotPath(m, m.u32(g + 0x68), m.i32(g + 0x1a4), m.i32(g + 0x1a8), m.i32(g + 0x1ac), m.i32(g + 0x1bc),
              m.i32(g + 0x1b4), m.i32(g + 0x1c0), m.i32(p + 0x8cc), 0, esi, 0, esi);
          }
          A.clearHolder(m, mt());
          m.w32(mt() + 0x42680, 0);
          m.w32(mt() + 0x42414, p);
          m.w32(mt() + 0x5ec4, 0);
          m.w32(mt() + 0x5ec0, 0);
          if (!statsOff()) {
            inc8(0xc60, 0x12);
            inc8(0xc60, 0x10);
            inc8(0xc64, 0x11);
            inc8(0xc64, 0xc);
          }
          {
            const g = mt();
            m.w32(g + 0xf0, m.i32(g + 0xb0));
            const ball = m.u32(g + 0x68);
            if (m.i32(ball + 0x3efc) !== 0 || m.i32(ball + 0x3f00) !== 0) m.w32(g + 0xf4, m.i32(ball + 0x3ef8));
          }
          if (!statsOff() && m.i32(m.u32(mt() + 0x68) + 0x3ef0) !== 0) {
            inc8(0xc60, 0x13);
            inc8(0xc64, 0x12);
            A.moraleChange(m, p, m.i32(mt() + 0xa0e54));
            recShot(0x18);
          }
          m.w32(TEMP_A, roll(m, p, 0x14));
          RT.scheduleDecision(m, p, A.roll(m, p, 0xb8c, 2) > m.i32(TEMP_A) ? 4 : 8, 1);
          copyOrder();
          m.w32(p + 0x9bc, m.i32(p + 0x8c8));
          if (ver() >= 0xdb) m.w8(mt() + 0x1f5, 1);
          return 0;
        }
        // 009421aa (codes 0x12c..0x137, 0x13c): a shot. The second ball
        // (MATCH+0x6c) takes the shot's path (MATCH+0x1a4..); a shot that
        // goes nowhere (no touch, no target tick) becomes a goal kick or a
        // corner (0x70 / 0x66 with +0x8af) played at once (the function
        // calls itself). Else the ball follows it: the shot's comment, the
        // offside views of the player's keeper, the referee and the two
        // managers, the counts and the touch record; a decision in 2..16.
        case 0x9421aa: {
          {
            const g = mt();
            m.w32(g + 0x1cc, m.i32(g + 0x6d0));
            m.w32(g + 0x1d0, m.i32(g + 0x6d4));
            m.w32(g + 0x1d4, m.i32(g + 0x6d8));
          }
          A.moveToSpot(m, p, m.u8(p + 0x8af) !== 0 ? 0 : 2);
          {
            const g = mt();
            B.placeAt(m, m.u32(g + 0x6c), m.i32(g + 0x6d0), m.i32(g + 0x6d4), m.i32(g + 0x6d8));
          }
          edi = 0;
          {
            const g = mt();
            B.plotPath(m, m.u32(g + 0x6c), m.i32(g + 0x1a4), m.i32(g + 0x1a8), m.i32(g + 0x1ac), m.i32(g + 0x1bc),
              m.i32(g + 0x1b4), m.i32(g + 0x1c0), m.i32(p + 0x8cc), 0, esi, 0, esi);
          }
          {
            const b2 = m.u32(mt() + 0x6c);
            if (m.i32(b2 + 0x3ef0) !== 0 || m.i32(b2 + 0x3ef8) !== (esi | 0) || m.i32(b2 + 0x10) !== (esi | 0)) {
              at = 0x94237e; continue;
            }
          }
          {
            const c = m.u8(p + 0x8af) !== 0 ? 0x70 : 0x66;
            m.w32(p + 0x8cc, c);
            m.w32(mt() + 0x15c, c);
            const mv = (d, o) => { const g = mt(); m.w32(g + d, m.i32(g + o)); };
            mv(0x160, 0x1a4);
            mv(0x164, 0x1a8);
            mv(0x168, 0x1ac);
            mv(0x16c, 0x1b0);
            mv(0x17c, 0x1b4);
            mv(0x180, 0x1bc);
            mv(0x184, 0x1c0);
            m.w8(mt() + 0x188, 0);
            m.w8(mt() + 0x189, 0);
            mv(0x18c, 0x1c8);
            m.w32(mt() + 0x190, 0);
            m.w32(mt() + 0x194, 0);
            {
              const g = mt();
              m.w8(g + 0x198, m.u8(g + 0x1d8));
            }
            mv(0x19c, 0x1dc);
          }
          again(m, p);
          return 0;
        }
        case 0x94237e: {
          if (m.i32(p + 0x8cc) === 0x130) {
            const g = mt();
            m.w32(g + 0xf8, m.i32(g + 0xb0));
            if (ver() >= 0xd9) m.w32(p + 0x988, m.i32(mt() + 0xb0));
          }
          at = 0x9423ad; continue;
        }
        case 0x9423ad: {
          A.copyBall(m, m.u32(mt() + 0x68), m.u32(mt() + 0x6c));
          Mv.spendEnergy(m, p, m.i32(mt() + 0xa0ef8));
          {
            const v = Math.imul(div((m.i32(mt() + 0x1b0) + 0x19) | 0, 50), 5);
            edi = 0;
            const side = A.sidePlayer(m, p);
            EV.pairEvent(m, p, CM.shotLine(m, p), side, v, 0);
          }
          m.w32(mt() + 0x42424, 0);
          {
            const t = m.u32(p + 0x6c);
            esi = OF.offsidePlayer(m, A.teamPerson(m, t), t, p, 0, 1, 0, 0);
          }
          OF.offsidePlayer(m, Mv.match78(m, p), m.u32(p + 0x6c), p, 0, 1, 0, 0);
          {
            const t = m.u32(p + 0x6c);
            const r = OF.offsidePlayer(m, m.u32(t + 0x444), t, p, 0, 1, 0, 1);
            if (r !== 0) {
              P.noteFoul(m, m.u32(m.u32(p + 0x6c) + 0x444), r, m.i32(r + 0x48), m.i32(r + 0x4c), 0x200, 0x200, 0, 0, 0, 0);
            }
          }
          {
            const r = OF.offsidePlayer(m, m.u32(m.u32(p + 0x70) + 0x444), m.u32(p + 0x6c), p, 0, 1, 0, 1);
            if (r !== 0) {
              P.noteFoul(m, m.u32(m.u32(p + 0x70) + 0x444), r, m.i32(r + 0x48), m.i32(r + 0x4c), 0x200, 0x200, 0, 0, 0, 0);
            }
          }
          at = 0x9424c0; continue;
        }
        case 0x9424c0: {
          if (esi !== 0) {
            const r = OF.offsidePlayer(m, esi, m.u32(p + 0x6c), p, 0, 1, 0, 1);
            if (r !== 0) P.noteFoul(m, esi, r, m.i32(r + 0x48), m.i32(r + 0x4c), 0x200, 0x200, 0, 0, 0, 0);
            const x = m.i32(esi + 0x48), y = m.i32(esi + 0x4c);
            P.noteFoul(m, Mv.match78(m, p), esi, x, y, 0x200, 0x200, 0, 0, 0, 0);
          }
          at = 0x94251d; continue;
        }
        case 0x94251d: {
          A.clearHolder(m, mt());
          m.w32(mt() + 0x42680, 0);
          m.w32(mt() + 0x42414, p);
          {
            const g = mt();
            m.w32(g + 0xf0, m.i32(g + 0xb0));
            const ball = m.u32(g + 0x68);
            if (m.i32(ball + 0x3efc) !== 0 || m.i32(ball + 0x3f00) !== 0) m.w32(g + 0xf4, m.i32(ball + 0x3ef8));
          }
          if (esi !== 0) { at = 0x9426e8; continue; }
          inc8(0xc60, 0x12);
          inc8(0xc64, 0x11);
          if (m.i32(m.u32(mt() + 0x68) + 0x3ef0) !== 0) {
            const pf = A.pressureField(m, p, 0x8b0, false);
            const g = mt();
            A.moraleChange(m, p, A.halfPlusCapped(m, g, m.i32(g + 0x1b0), pf));
            inc8(0xc60, 0x13);
            inc8(0xc64, 0x12);
            recShot(3);
          } else {
            const pf = A.pressureField(m, p, 0x8b0, false);
            const g = mt();
            A.moraleChange(m, p, A.offsetCapped(m, g, m.i32(g + 0x1b0), pf));
            recShot(4);
          }
          at = 0x9426f2; continue;
        }
        case 0x9426e8:
          m.w8(mt() + 0x1d8, 1);
          at = 0x9426f2; continue;
        case 0x9426f2: {
          m.w32(TEMP_A, roll(m, p, 0x14));
          if (A.roll(m, p, 0xb8c, 2) > m.i32(TEMP_A)) eax = 4;
          else {
            const c = A.rollBac(m, p);
            eax = c <= div(m.i32(TEMP_A), 2) ? 16 : 8;
          }
          m.w32(TEMP_B, eax);
          if (ver() >= 0xd3) {
            const a = A.roll(m, p, 0xb8c, 2);
            const c = A.roll(m, p, 0x344, 0);
            esi = roll(m, p, Math.imul(c, a));
            if (esi > roll(m, p, 10)) {
              eax = roll(m, p, m.i32(TEMP_B));
              m.w32(TEMP_B, eax);
            } else eax = m.i32(TEMP_B);
          }
          if (!(eax > 2)) eax = 2;
          RT.scheduleDecision(m, p, eax, m.i32(p + 0x8cc) === 0x135 ? 3 : 0);
          copyOrder();
          m.w32(p + 0x9bc, m.i32(p + 0x8c8));
          return 0;
        }
        // 009427d9 (code 0x190): a run with the ball's restart noted (+0x882
        // & 1): a fumble first, the target moved a little now and then (a
        // high, hard ball), the run, the holder as marker, the marker claim
        // (from 0xdb), the next decision by +0x8d0 / +0x34 and the marks.
        case 0x9427d9:
          if (fumbles(() => Mv.paceA(m, p))) { at = 0x9437e6; continue; }
          at = 0x942861; continue;
        case 0x942861: {
          if (m.u8(p + 0x882) & 1) A.stampRestart(m, mt(), p);
          highBallJitter();
          PA.runTo(m, p, x8bc(), y8c0(), m.i32(p + 0x8c4), m.i32(p + 0x8d8));
          esi = (p + 0x8bc) | 0;
          if (!(m.u8(p + 0x882) & 1)) {
            const q = m.u32(p + 0xac4);
            if (q !== 0 && m.u32(q + 0x6c) !== m.u32(p + 0x6c)) m.w32(p + 0xaac, q);
          }
          {
            const g = mt();
            if (m.u16(g + 6) >= 0xdb && m.u32(g + 0x423dc) === 0) {
              m.w32(g + 0x423dc, p);
              m.w32(mt() + 0x423e0, m.i32(p + 0x8d0));
            }
          }
          at = 0x94298b; continue;
        }
        case 0x94298b: {
          eax = m.i32(p + 0x8d0);
          edx = m.i32(p + 0x34);
          edi = eax < edx ? eax : edx;
          ecx = (m.i32(mt() + 0xb0) + 0x10) | 0;
          if (ecx < edi) { at = 0x943244; continue; }
          if (!(eax < edx)) eax = edx;
          at = 0x943246; continue;
        }
        // 009429bf (code 0x192): a run (a fumble first), the target moved
        // now and then; the run kept as it is when the order and the last
        // one agree and the target is near (a decision soon), else the run
        // and a decision in 16 ticks at most.
        case 0x9429bf:
          if (fumbles(() => Mv.paceA(m, p))) { at = 0x9437e6; continue; }
          at = 0x942a47; continue;
        case 0x942a47: {
          if (m.u8(p + 0x882) & 1) { at = 0x942ad9; continue; }
          const r = m.u8(p + 0xaa7) !== 0 ? A.roll(m, p, 0xb94, 2) : A.roll(m, p, 0xba4, 10);
          if (r === 0) jitter(0x32);
          at = 0x942ad0; continue;
        }
        case 0x942ad0:
          if (!(m.u8(p + 0x882) & 1)) { at = 0x942b3d; continue; }
          at = 0x942ad9; continue;
        case 0x942ad9:
          if (m.u8(p + 0xaa7) !== 0) { at = 0x942b3d; continue; }
          if (m.i32(p + 0x8cc) !== m.i32(p + 0x8f4) || x8bc() !== m.i32(p + 0x8e4) || y8c0() !== m.i32(p + 0x8e8) ||
              m.i32(p + 0x8d8) !== m.i32(p + 0x900) || m.i32(p + 0x8c4) !== m.i32(p + 0x8ec)) { at = 0x942c31; continue; }
          at = 0x942b3d; continue;
        case 0x942b3d: {
          if (m.i32(p + 0x8f4) !== m.i32(p + 0x8cc)) { at = 0x942c31; continue; }
          if (m.i32(p + 0x8c4) > ((m.i32(p + 0x8ec) + 10) | 0)) { at = 0x942c31; continue; }
          if (((m.i32(mt() + 0xb0) - m.i32(p + 0x8fc)) | 0) > 0x20) { at = 0x942c31; continue; }
          esi = B.distanceBetween(x8bc(), y8c0(), m.i32(p + 0x38), m.i32(p + 0x3c));
          if (esi < 0x14) { at = 0x942c97; continue; }
          if (A.restartPending(m, mt(), 1) & 0xff) { at = 0x942c31; continue; }
          eax = m.i32(p + 0x34);
          edi = m.i32(mt() + 0xb0);
          if (!(((eax - edi) | 0) > 4)) { at = 0x942c31; continue; }
          if (esi > 0x64) { at = 0x942beb; continue; }
          m.w32(p + 0x9c8, (eax - 4) | 0);
          m.w8(p + 0x9cc, 1);
          return 0;
        }
        case 0x942beb: {
          const h = Mv.headingTo(m, p, x8bc(), y8c0());
          if (i16(B.headingDifference(m, m.u16(p + 0x58), h)) >= 3) { at = 0x942c31; continue; }
          m.w32(p + 0x9c8, (m.i32(p + 0x34) - 4) | 0);
          m.w8(p + 0x9cc, 1);
          return 0;
        }
        case 0x942c31: {
          PA.runTo(m, p, x8bc(), y8c0(), m.i32(p + 0x8c4), m.i32(p + 0x8d8) | 0x100000);
          esi = (p + 0x8bc) | 0;
          let v = (m.i32(mt() + 0xb0) + 0x10) | 0;
          const c = m.i32(p + 0x34);
          if (!(v < c)) v = c;
          m.w32(p + 0x9c8, v);
          m.w8(p + 0x9cc, 1);
          for (let k = 0; k < 0x28; k += 4) m.w32(p + 0x8e4 + k, m.i32((esi + k) | 0));
          return 0;
        }
        case 0x942c97: {
          let v = (m.i32(mt() + 0xb0) + 0x10) | 0;
          const c = m.i32(p + 0x34);
          if (!(v < c)) v = c;
          m.w32(p + 0x9c8, v);
          m.w8(p + 0x9cc, 1);
          return 0;
        }
        // 00942cdd (code 0x19f): the marker claim (MATCH+0x423dc / +0x423e0)
        // taken over when it is free, later than the player's +0x8d0, or the
        // holder +0x42408 is his marker and not the claimant's, or he is
        // nearer the target than the claimant; then 0x94811c unless an
        // opponent holds him (he becomes his marker, the order kept).
        case 0x942cdd: {
          const g = mt();
          esi = m.u32(g + 0x423dc);
          if (esi === 0) { at = 0x942cea; continue; }
          if (m.i32(g + 0x423e0) > m.i32(p + 0x8d0)) { at = 0x942cea; continue; }
          const c = m.u32(p + 0xaac);
          if (c !== 0 && m.u32(g + 0x42408) === c && c !== m.u32(esi + 0xaac)) {
            m.w32(g + 0x423dc, p);
            at = 0x942d86; continue;
          }
          edi = Mv.distanceTo(m, p, x8bc(), y8c0(), 1);
          if (!(Mv.distanceTo(m, esi, x8bc(), y8c0(), 1) > edi)) { at = 0x942d95; continue; }
          {
            const g2 = mt();
            const v = m.i32(p + 0x8d0);
            if (v > m.i32(g2 + 0x423e0)) { at = 0x942d95; continue; }
            if (m.i32(p + 0x34) > v) { at = 0x942d95; continue; }
            m.w32(g2 + 0x423dc, p);
          }
          at = 0x942d86; continue;
        }
        case 0x942cea:
          m.w32(mt() + 0x423dc, p);
          m.w32(mt() + 0x423e0, m.i32(p + 0x8d0));
          at = 0x942d95; continue;
        case 0x942d86:
          m.w32(mt() + 0x423e0, m.i32(p + 0x8d0));
          at = 0x942d95; continue;
        case 0x942d95: {
          if (m.u8(p + 0x882) & 1) { at = 0x94811c; continue; }
          const q = m.u32(p + 0xac4);
          if (q === 0) { at = 0x94811c; continue; }
          if (m.u32(q + 0x6c) === m.u32(p + 0x6c)) { at = 0x94811c; continue; }
          m.w32(p + 0xaac, q);
          copyOrder();
          return 0;
        }
        // 00942ddd (code 0x19c): MATCH+0xe0 stamped, the order kept.
        case 0x942ddd: {
          const g = mt();
          m.w32(g + 0xe0, m.i32(g + 0xb0));
          copyOrder();
          return 0;
        }
        // 00942e07 (code 0x1a4): a decision in 1 or 16 ticks (the +0xbac
        // roll), the order kept, MATCH+0xec set.
        case 0x942e07:
          RT.scheduleDecision(m, p, A.rollBac(m, p) !== 0 ? 1 : 0x10, 1);
          copyOrder();
          m.w8(mt() + 0xec, 1);
          return 0;
        // 00942e46 (code 0x1ac): the same without MATCH+0xec.
        case 0x942e46:
          RT.scheduleDecision(m, p, A.rollBac(m, p) !== 0 ? 1 : 0x10, 1);
          copyOrder();
          return 0;
        // 00942e99 (code 0x1a6): a run (a fumble first), a decision in 16
        // ticks at most, the order kept, the holder as marker, the marks.
        case 0x942e99:
          if (fumbles(() => Mv.paceA(m, p))) { at = 0x9437e6; continue; }
          at = 0x942f21; continue;
        case 0x942f21: {
          Mv.spendEnergy(m, p, m.i32(mt() + 0xa0f10));
          PA.runTo(m, p, x8bc(), y8c0(), m.i32(p + 0x8c4), m.i32(p + 0x8d8));
          esi = (p + 0x8bc) | 0;
          let v = (m.i32(mt() + 0xb0) + 0x10) | 0;
          const c = m.i32(p + 0x34);
          if (!(v < c)) v = c;
          m.w32(p + 0x9c8, v);
          m.w8(p + 0x9cc, 1);
          for (let k = 0; k < 0x28; k += 4) m.w32(p + 0x8e4 + k, m.i32((esi + k) | 0));
          if (!(m.u8(p + 0x882) & 1)) {
            const q = m.u32(p + 0xac4);
            if (q !== 0 && m.u32(q + 0x6c) !== m.u32(p + 0x6c)) m.w32(p + 0xaac, q);
          }
          A.setMarks(m, p, m.i32(p + 0x34), 0);
          return 0;
        }
        // 00942fc0 (codes 0x194, 0x1ab, 0x1ad, 0x1af): a fumble first, the
        // energy, then as 0x193.
        case 0x942fc0:
          if (fumbles(() => Mv.paceA(m, p))) { at = 0x9437e6; continue; }
          Mv.spendEnergy(m, p, m.i32(mt() + 0xa0f0c));
          at = 0x943059; continue;
        // 00943059 (code 0x193): the run, a decision in 16 ticks at most,
        // the order kept.
        case 0x943059:
          PA.runTo(m, p, x8bc(), y8c0(), m.i32(p + 0x8c4), m.i32(p + 0x8d8));
          esi = (p + 0x8bc) | 0;
          eax = m.i32(mt() + 0xb0);
          at = 0x9433ba; continue;
        case 0x9433ba:
          ecx = m.i32(p + 0x34);
          eax = (eax + 0x10) | 0;
          if (!(eax < ecx)) eax = ecx;
          m.w32(p + 0x9c8, eax);
          m.w8(p + 0x9cc, 1);
          for (let k = 0; k < 0x28; k += 4) m.w32(p + 0x8e4 + k, m.i32((esi + k) | 0));
          return 0;
        // 00943090 (code 0x1a7): a run to a restart (a fumble first): with
        // +0x882 & 1 and the target short of +0x84 the restart is stamped
        // and set (+0x8d0); the target moved for a high ball, the run, a
        // decision in 16 ticks at most and the marks.
        case 0x943090:
          if (fumbles(() => Mv.paceA(m, p))) { at = 0x9437e6; continue; }
          at = 0x943118; continue;
        case 0x943118:
          Mv.spendEnergy(m, p, m.i32(mt() + 0xa0f0c));
          if ((m.u8(p + 0x882) & 1) && (A.shortOf84(m, p, y8c0()) & 0xff)) {
            A.stampRestart(m, mt(), p);
            A.setRestart(m, mt(), m.i32(p + 0x8d0), p);
          }
          highBallJitter();
          PA.runTo(m, p, x8bc(), y8c0(), m.i32(p + 0x8c4), m.i32(p + 0x8d8));
          esi = (p + 0x8bc) | 0;
          eax = (m.i32(mt() + 0xb0) + 0x10) | 0;
          ecx = m.i32(p + 0x34);
          if (eax < ecx) { at = 0x943246; continue; }
          at = 0x943244; continue;
        // 0094327a (codes 0x1a1, 0x1a3, 0x1a5, 0x1a9): a run (a fumble
        // first), the target moved now and then on a new order, a decision
        // in 16 ticks at most, the order kept.
        case 0x94327a:
          if (fumbles(() => Mv.paceA(m, p))) { at = 0x9437e6; continue; }
          Mv.spendEnergy(m, p, m.i32(mt() + 0xa0f0c));
          if (m.i32(p + 0x8f4) !== m.i32(p + 0x8cc) && A.roll(m, p, 0xba4, 10) === 0) jitter(0x14);
          at = 0x94338c; continue;
        case 0x94338c:
          esi = (p + 0x8bc) | 0;
          at = 0x943392; continue;
        case 0x943392:
          PA.runTo(m, p, m.i32(esi), y8c0(), m.i32(p + 0x8c4), m.i32(p + 0x8d8));
          eax = m.i32(mt() + 0xb0);
          at = 0x9433ba; continue;
        // 009433e8 (codes 0x197..0x19a, 0x1a0, 0x1a2, 0x1aa): as 0x1a1;
        // then with F+0x20 set and a foul mark +0x8de on an opponent who
        // is due now (+0x24) or not waiting (+0x34), the count of the tick
        // (MATCH+0x43194) and +0x9cd.
        case 0x9433e8:
          if (fumbles(() => Mv.paceA(m, p))) { at = 0x9437e6; continue; }
          Mv.spendEnergy(m, p, m.i32(mt() + 0xa0f0c));
          if (m.i32(p + 0x8f4) !== m.i32(p + 0x8cc) && A.roll(m, p, 0xba4, 10) === 0) jitter(0x14);
          at = 0x9434fa; continue;
        case 0x9434fa: {
          PA.runTo(m, p, x8bc(), y8c0(), m.i32(p + 0x8c4), m.i32(p + 0x8d8));
          esi = (p + 0x8bc) | 0;
          let v = (m.i32(mt() + 0xb0) + 0x10) | 0;
          const c = m.i32(p + 0x34);
          if (!(v < c)) v = c;
          m.w32(p + 0x9c8, v);
          m.w8(p + 0x9cc, 1);
          for (let k = 0; k < 0x28; k += 4) m.w32(p + 0x8e4 + k, m.i32((esi + k) | 0));
          if (F.i32(0x20) === 0) { at = 0x949212; continue; }
          const al = m.i8(p + 0x8de);
          if (!(al > -1)) { at = 0x949212; continue; }
          const q = m.u32((m.u32(p + 0x70) + 4 * al + 0x4cc) >>> 0);
          const g = mt();
          const now = m.i32(g + 0xb0);
          if (m.i32(q + 0x24) !== now && m.i32(q + 0x34) > now) { at = 0x949212; continue; }
          const a = (g + 4 * now + 0x43194) | 0;
          m.w32(a, (m.i32(a) + 1) | 0);
          m.w8(p + 0x9cd, 1);
          return 0;
        }
        // 009435ae (code 0x19d): the target moved by up to 10 now and then;
        // the run (flags 4 when the target is within 20), a decision in 16
        // ticks at most, the order kept.
        case 0x9435ae:
          if (A.roll(m, p, 0xba4, 10) === 0) {
            let v = (x8bc() + R.randRangeLogged(m, p, -10, 10)) | 0;
            m.w32(p + 0x8bc, v);
            if (v < 0) v = 0;
            else if (v > m.i32(p + 0x7c)) v = m.i32(p + 0x7c);
            m.w32(p + 0x8bc, v);
            v = (y8c0() + R.randRangeLogged(m, p, -10, 10)) | 0;
            m.w32(p + 0x8c0, v);
            if (v < 0) v = 0;
            else if (v > m.i32(p + 0x78)) v = m.i32(p + 0x78);
            m.w32(p + 0x8c0, v);
          }
          esi = (p + 0x8bc) | 0;
          if (Mv.distanceTo(m, p, x8bc(), y8c0(), 1) > 0x14) { at = 0x943392; continue; }
          PA.runTo(m, p, m.i32(esi), y8c0(), m.i32(p + 0x8c4), 4);
          eax = m.i32(mt() + 0xb0);
          at = 0x9433ba; continue;
        // 00943657 (code 0x19b): his team's +0x59c when he is a set-piece
        // man (+0x882 & 0xf, +0x894 clear, MATCH+0x5ec4 4); the next
        // decision; the run unless he is within 20 of the target (and not
        // a restart taker); MATCH+0xe0 stamped.
        case 0x943657: {
          if ((A.flag882Any(m, p, 0xf) & 0xffff) && m.i32(p + 0x894) === 0 && m.i32(mt() + 0x5ec4) === 4) {
            m.w32(m.u32(p + 0x6c) + 0x59c, p);
          }
          {
            const g = mt();
            if (m.i32(p + 0xaf8) !== 0) m.w32(p + 0x9c8, (m.i32(g + 0xb0) + 8) | 0);
            else m.w32(p + 0x9c8, (m.i32(g + 0xc8) + m.i32(g + 0xb0)) | 0);
          }
          m.w8(p + 0x9cc, 1);
          let run = (m.u8(p + 0x882) & 1) !== 0 && m.u8(p + 0xaa7) === 0;
          if (!run) {
            let d = (x8bc() - m.i32(p + 0x38)) | 0;
            m.w32(DEBUG, d);
            const a1 = d > 0 ? d : -d | 0;
            d = (y8c0() - m.i32(p + 0x3c)) | 0;
            m.w32(DEBUG, d);
            run = ((a1 + (d > 0 ? d : -d | 0)) | 0) >= 0x14;
          }
          if (run) {
            PA.runTo(m, p, x8bc(), y8c0(), m.i32(p + 0x8c4), m.i32(p + 0x8d8));
            esi = (p + 0x8bc) | 0;
            for (let k = 0; k < 0x28; k += 4) m.w32(p + 0x8e4 + k, m.i32((esi + k) | 0));
          }
          {
            const g = mt();
            m.w32(g + 0xe0, m.i32(g + 0xb0));
          }
          return 0;
        }
        // 00943751 (codes 0xd2, 0x196): a run unless a restart (a fumble
        // first); the target moved for a high ball (the second draw is the
        // original's 10..10); for 0x196 from 0xdb flags 0x400 when the
        // ball is above 15 at +0x8d0; the run, MATCH+0x1ec, the decision at
        // +0x8d0; for 0x196 a new header duel comment and the count of the
        // next two ticks; the order kept and the marks.
        case 0x943751:
          if (m.u8(p + 0x882) & 1) { at = 0x94381e; continue; }
          if (fumbles(() => Mv.paceA(m, p))) { at = 0x9437e6; continue; }
          at = 0x94381e; continue;
        case 0x94381e: {
          Mv.spendEnergy(m, p, m.i32(mt() + 0xa0f0c));
          if (!(m.u8(p + 0x882) & 1)) {
            const r = roll(m, p, 0x14);
            if (m.i32(mt() + 0x6d8) > ((r + 10) | 0)) {
              const r2 = roll(m, p, 1000);
              if (m.i32(mt() + 0x6dc) > ((r2 + 100) | 0) && A.roll(m, p, 0xb94, 2) === 0) {
                let v = (x8bc() + R.randRangeLogged(m, p, -10, 10)) | 0;
                m.w32(p + 0x8bc, v);
                if (v < 0) v = 0;
                else if (v > m.i32(p + 0x7c)) v = m.i32(p + 0x7c);
                m.w32(p + 0x8bc, v);
                v = (y8c0() + R.randRangeLogged(m, p, 10, 10)) | 0;
                m.w32(p + 0x8c0, v);
                if (v < 0) v = 0;
                else if (v > m.i32(p + 0x78)) v = m.i32(p + 0x78);
                m.w32(p + 0x8c0, v);
              }
            }
          }
          at = 0x9438de; continue;
        }
        case 0x9438de: {
          const g = mt();
          ebx = 0x196;
          if (m.u16(g + 6) >= 0xdb && m.i32(p + 0x8cc) === ebx) {
            const ball = m.u32(g + 0x68);
            const t = m.i32(p + 0x8d0), t0 = m.i32(ball + 4);
            if (t >= t0 && !(t > m.i32(ball + 8))) {
              if (m.i32((ball + (((t - t0 + 6) | 0) << 4)) | 0) > 0xf) m.w32(p + 0x8d8, m.i32(p + 0x8d8) | 0x400);
            }
          }
          PA.runTo(m, p, x8bc(), y8c0(), m.i32(p + 0x8c4), m.i32(p + 0x8d8));
          esi = (p + 0x8bc) | 0;
          if (m.u8(p + 0x8a2) !== 0) m.w32(mt() + 0x1ec, m.i32(p + 0x8d0));
          m.w32(p + 0x9c8, m.i32(p + 0x8d0));
          m.w8(p + 0x9cc, 1);
          if (m.i32(p + 0x8cc) !== ebx) { at = 0x943adf; continue; }
          if (m.i32(p + 0x8f4) === ebx) { at = 0x943acb; continue; }
          {
            const h = mt();
            const q = m.u32(h + 0x42410);
            if (q === 0 || m.u32(q + 0x6c) !== m.u32(p + 0x6c)) { at = 0x943acb; continue; }
            if (!(m.i32(h + 0x1ec) > -1)) { at = 0x943acb; continue; }
            if (!(m.i32(h + 0x128) > edi)) { at = 0x943acb; continue; }
            const v = m.i32(h + 0x118);
            if (v !== m.i32(m.u32(h + 0x68) + 0x3f10)) { at = 0x943acb; continue; }
            if (!(A.stopsPlay(m, h, v) & 0xff)) { at = 0x943acb; continue; }
          }
          {
            const h = mt();
            if (m.i32(h + 0x14c) !== 0) { at = 0x943acb; continue; }
            const c = m.i32(h + 0x423e0);
            if (c === -1) { at = 0x943abb; continue; }
            const cl = m.u32(h + 0x423dc);
            if (cl === 0) { at = 0x943abb; continue; }
            if (m.u32(cl + 0x6c) === m.u32(p + 0x6c)) { at = 0x943acb; continue; }
            const t = m.i32(h + 0x1ec);
            if (c < ((t - 8) | 0)) { at = 0x943acb; continue; }
            if (c > ((t + 8) | 0)) { at = 0x943acb; continue; }
          }
          if (!(Mv.distanceTo(m, p, m.i32(esi), y8c0(), 1) > 0xc8)) { at = 0x943acb; continue; }
          {
            const cl = m.u32(mt() + 0x423dc);
            if (!(Mv.distanceTo(m, cl, m.i32(cl + 0x8e4), m.i32(cl + 0x8e8), 1) > 0xc8)) { at = 0x943acb; continue; }
          }
          {
            const h = mt();
            if (m.i32(h + 0x423e0) < m.i32(h + 0x1ec)) EV.pairEvent(m, m.u32(h + 0x423dc), 0x2215, p, 0, 0);
            else EV.pairEvent(m, p, 0x2215, m.u32(h + 0x423dc), 0, 0);
          }
          at = 0x943acb; continue;
        }
        case 0x943abb:
          EV.playerEvent(m, p, 0x2216, 0, 0);
          at = 0x943acb; continue;
        case 0x943acb: {
          const now = m.i32(mt() + 0xb0);
          A.countRange(m, mt(), (now + 1) | 0, (now + 2) | 0);
          at = 0x943adf; continue;
        }
        case 0x943adf:
          for (let k = 0; k < 0x28; k += 4) m.w32(p + 0x8e4 + k, m.i32((esi + k) | 0));
          A.setMarks(m, p, m.i32(p + 0x34), m.i32(p + 0x8d0));
          return 0;
        // 00943b06 (code 0x1b1): the path planned (008c6ef0, no tick), the
        // order kept, MATCH+0xe0 stamped.
        case 0x943b06: {
          PA.planPath(m, p, x8bc(), y8c0(), m.i32(p + 0x8c4), m.i32(p + 0x8d8), -1, 0);
          esi = (p + 0x8bc) | 0;
          for (let k = 0; k < 0x28; k += 4) m.w32(p + 0x8e4 + k, m.i32((esi + k) | 0));
          const g = mt();
          m.w32(g + 0xe0, m.i32(g + 0xb0));
          return 0;
        }
        // 00943b97 (code 0x1e1): the run (flags 0x10), the decision at +0x34,
        // the order kept, the marks; the player's +0xbcc scaled by 0x78 and
        // the marked opponent's (+0x8de) by 0x8c.
        case 0x943b97: {
          PA.runTo(m, p, x8bc(), y8c0(), m.i32(p + 0x8c4), 0x10);
          esi = (p + 0x8bc) | 0;
          m.w32(p + 0x9c8, m.i32(p + 0x34));
          m.w8(p + 0x9cc, 0);
          for (let k = 0; k < 0x28; k += 4) m.w32(p + 0x8e4 + k, m.i32((esi + k) | 0));
          A.setMarks(m, p, m.i32(p + 0x34), 0);
          A.scaleBcc(m, p, 0x78);
          const al = m.i8(p + 0x8de);
          if (!(al > -1)) { at = 0x949212; continue; }
          A.scaleBcc(m, m.u32((m.u32(p + 0x70) + 4 * al + 0x4cc) >>> 0), 0x8c);
          return 0;
        }
        // 00943c1b (code 0x258): a decision in 8 ticks; the comment 0x20d6
        // (the order kept) when the ball scores later than in 2 ticks, or
        // hits the frame later, and the last kicker (MATCH+0x42414) has
        // +0x64 over 80; else 0x94811c (esi 0x50).
        case 0x943c1b: {
          RT.scheduleDecision(m, p, 8, 3);
          const g = mt();
          const ball = m.u32(g + 0x68);
          esi = 0x50;
          if (m.i32(ball + 0x3ef0) !== 0) {
            edx = (m.i32(g + 0xb0) + 2) | 0;
            edi = m.i32(ball + 0x10);
            if (edi > edx) {
              edx = m.u32(g + 0x42414);
              if (edx !== 0 && m.i32(edx + 0x64) > esi) { at = 0x943c88; continue; }
            }
          }
          edx = (m.i32(g + 0xb0) + 2) | 0;
          edi = m.i32(ball + 0x3ef8);
          if (!(edi > edx)) { at = 0x94811c; continue; }
          eax = m.u32(g + 0x42414);
          if (eax === 0) { at = 0x94811c; continue; }
          if (!(m.i32(eax + 0x64) > esi)) { at = 0x94811c; continue; }
          at = 0x943c88; continue;
        }
        case 0x943c88:
          EV.playerEvent(m, p, 0x20d6, 0, 0);
          copyOrder();
          return 0;
        // 00943cb3 (codes 0x19e, 0x1c4): a run to a restart (a fumble
        // first): the restart stamped and set as for 0x1a7, the target moved
        // by up to 10 on a draw against two rolls, flags 0x400 for 0x1c4 or
        // a restart run into the box; the run, the marker claim as for
        // 0x19f, the holder as marker, a decision in 16 ticks at most, the
        // order kept, the marks; the ball's holder (MATCH+0x42408) not
        // winning it and with no decision due decides next tick on a draw.
        case 0x943cb3:
          if (fumbles(() => Mv.paceA(m, p))) { at = 0x9437e6; continue; }
          at = 0x943d3b; continue;
        case 0x943d3b: {
          Mv.spendEnergy(m, p, m.i32(mt() + 0xa0f0c));
          if ((m.u8(p + 0x882) & 1) && (A.shortOf84(m, p, y8c0()) & 0xff)) {
            A.stampRestart(m, mt(), p);
            A.setRestart(m, mt(), m.i32(p + 0x8d0), p);
          }
          m.w32(TEMP_A, A.roll(m, p, 0xb8c, 2));
          {
            const c = A.roll(m, p, 0xba4, 10);
            m.w32(TEMP_A, (m.i32(TEMP_A) + c) | 0);
          }
          if (roll(m, p, div(m.i32(p + 0x64), 50)) > m.i32(TEMP_A)) {
            const dx = R.randRangeLogged(m, p, -10, 10);
            edi = (x8bc() + dx) | 0;
            m.w32(p + 0x8bc, edi);
            const dy = R.randRangeLogged(m, p, -10, 10);
            m.w32(p + 0x8c0, (y8c0() + dy) | 0);
          }
          if (m.i32(p + 0x8cc) === 0x1c4 || ((m.u8(p + 0x882) & 1) && (P.mayAttackBox(m, p, x8bc(), y8c0()) & 0xff))) {
            m.w32(p + 0x8d8, m.i32(p + 0x8d8) | 0x400);
          }
          PA.runTo(m, p, x8bc(), y8c0(), m.i32(p + 0x8c4), m.i32(p + 0x8d8));
          esi = (p + 0x8bc) | 0;
          const g = mt();
          edi = m.u32(g + 0x423dc);
          if (edi === 0) { at = 0x943e5c; continue; }
          if (m.i32(g + 0x423e0) > m.i32(p + 0x8d0)) { at = 0x943e5c; continue; }
          const c = m.u32(p + 0xaac);
          if (c !== 0 && m.u32(g + 0x42408) === c && c !== m.u32(edi + 0xaac)) {
            m.w32(g + 0x423dc, p);
            at = 0x943ef0; continue;
          }
          ebx = Mv.distanceTo(m, p, m.i32(esi), y8c0(), 1);
          if (!(Mv.distanceTo(m, edi, m.i32(esi), y8c0(), 1) > ebx)) { at = 0x943eff; continue; }
          {
            const g2 = mt();
            const v = m.i32(p + 0x8d0);
            if (v > m.i32(g2 + 0x423e0)) { at = 0x943eff; continue; }
            if (m.i32(p + 0x34) > v) { at = 0x943eff; continue; }
            m.w32(g2 + 0x423dc, p);
          }
          at = 0x943ef0; continue;
        }
        case 0x943e5c:
          m.w32(mt() + 0x423dc, p);
          m.w32(mt() + 0x423e0, m.i32(p + 0x8d0));
          at = 0x943eff; continue;
        case 0x943ef0:
          m.w32(mt() + 0x423e0, m.i32(p + 0x8d0));
          at = 0x943eff; continue;
        case 0x943eff: {
          if (!(m.u8(p + 0x882) & 1)) {
            const q = m.u32(p + 0xac4);
            if (q !== 0 && m.u32(q + 0x6c) !== m.u32(p + 0x6c)) m.w32(p + 0xaac, q);
          }
          let v = (m.i32(mt() + 0xb0) + 0x10) | 0;
          const c = m.i32(p + 0x34);
          if (!(v < c)) v = c;
          m.w32(p + 0x9c8, v);
          m.w8(p + 0x9cc, 1);
          for (let k = 0; k < 0x28; k += 4) m.w32(p + 0x8e4 + k, m.i32((esi + k) | 0));
          A.setMarks(m, p, m.i32(p + 0x34), m.i32(p + 0x8d0));
          const h = m.u32(mt() + 0x42408);
          if (h === 0) { at = 0x949212; continue; }
          if (A.winningBall(m, h) & 0xff) { at = 0x949212; continue; }
          if (ver() >= 0xd2 && A.ticksUntil(m, h) !== 0) { at = 0x949212; continue; }
          m.w32(TEMP_A, roll(m, p, 10));
          if (!(A.roll(m, m.u32(mt() + 0x42408), 0xb8c, 2) > m.i32(TEMP_A))) { at = 0x949212; continue; }
          {
            const g = mt();
            const q = m.u32(g + 0x42408);
            m.w32(q + 0x9c8, (m.i32(g + 0xb0) + 1) | 0);
            m.w8(q + 0x9cc, 1);
          }
          return 0;
        }
        // The restart fouls (0x1f4..0x201): the player's foul noted by the
        // referee (MATCH+0x78), on the opponent he marks (the ball's player
        // MATCH+0x423f8 first for most codes, else the slot +0x8de or
        // +0x8df) or at the ball's spot; the ball's player loses it
        // (0x8d3f90) and a decision follows.
        // 0094404d (0x1f6), 009443c4 (0x1f9): a decision in 8 / 4 ticks.
        case 0x94404d:
        case 0x9443c4: {
          const t = at === 0x94404d ? 8 : 4;
          const q = foulStart(true);
          if (q === null) { at = 0x94811c; continue; }
          foulNote(q);
          if (m.u32(mt() + 0x423f8) !== 0) SH.deflect(m, mt(), 0, 0, 1, 0);
          RT.scheduleDecision(m, p, t, 1);
          copyOrder();
          return 0;
        }
        // 009444b4 (0x1f5, 0x1fa): with no ball player left, 0x94811c.
        case 0x9444b4: {
          const q = foulStart(true);
          if (q === null) { at = 0x94811c; continue; }
          foulNote(q);
          if (m.u32(mt() + 0x423f8) === 0) { at = 0x94811c; continue; }
          SH.deflect(m, mt(), 0, 0, 1, 0);
          copyOrder();
          return 0;
        }
        // 0094413d (0x1f7), 00944319 (0x1f8): the ball goes from the
        // opponent (from the player when +0x11 in the frame is clear).
        case 0x94413d:
        case 0x944319: {
          let q = foulStart(true);
          if (q === null) { at = 0x94811c; continue; }
          esi = q;
          foulNote(q);
          if (m.u32(mt() + 0x423f8) === 0) { at = 0x944212; continue; }
          if (F.u8(0x11) === 0) esi = p;
          SH.deflect(m, mt(), esi, 0, 1, 0);
          at = 0x944212; continue;
        }
        // 00944258 (0x201): the opponent from his slot only; the ball goes
        // from him (or the player) whoever has it.
        case 0x944258: {
          const q = foulStart(false);
          if (q === null) { at = 0x94811c; continue; }
          esi = q;
          foulNote(q);
          if (F.u8(0x11) === 0) esi = p;
          SH.deflect(m, mt(), esi, 0, 1, 0);
          at = 0x944212; continue;
        }
        // 00944212: a decision in 16 ticks less two rolls (2 at least),
        // the order kept.
        case 0x944212:
          RT.scheduleDecision(m, p, rollTicks(), 3);
          copyOrder();
          return 0;
        // 00944538 (0x1fb..0x1ff): the foul named (008fbf20, the mark at
        // +0x13 in the frame) as an event on the opponent in slot +0x8de.
        case 0x944538: {
          const q = m.u32((m.u32(p + 0x70) + 4 * m.i8(p + 0x8de) + 0x4cc) >>> 0);
          if (q === 0) { at = 0x94811c; continue; }
          const code = P.foulCode(fm, p, ecx, ebx, FBASE + 0x13);
          EV.pairEvent(m, p, code, q, 0, 0);
          copyOrder();
          return 0;
        }
        // 00944587 (0x1f4): to the spot, the ball from him, the foul at the
        // ball's spot.
        case 0x944587:
          A.moveToSpot(m, p, 0);
          SH.deflect(m, mt(), p, 0, 0, 0);
          foulNote(0);
          copyOrder();
          return 0;
        // 009445f0 (0x259): a decision in 16 ticks, the order kept.
        case 0x9445f0:
          m.w32(p + 0x9c8, (m.i32(mt() + 0xb0) + 0x10) | 0);
          m.w8(p + 0x9cc, 1);
          copyOrder();
          return 0;
        // 00944642 (0x25a): the order kept; morale by where he is; the last
        // touch (+0x8f4) when his +0x944 is within 8 ticks; a decision as
        // 0x944212 unless (0xd2 on) one is due.
        case 0x944642: {
          copyOrder();
          let touch = true;
          if (JC.inAttackedBoxHere(m, p) & 0xff) A.moraleChange(m, p, m.i32(mt() + 0xa0ec0));
          else if ((A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) || (A.nearTeam52c(m, p, 1) & 0xff)) {
            A.moraleChange(m, p, m.i32(mt() + 0xa0ec4));
          } else if (A.nearFarEnd(m, p, m.i32(p + 0x4c), 0x1c2) & 0xff) {
            A.moraleChange(m, p, m.i32(mt() + 0xa0ec8));
            touch = false;
          } else A.moraleChange(m, p, m.i32(mt() + 0xa0ebc));
          if (touch && m.i32(p + 0x944) > ((m.i32(mt() + 0xb0) - 8) | 0)) A.setLastTouch(m, mt(), p, m.i32(p + 0x8f4));
          if (ver() >= 0xd2 && A.ticksUntil(m, p) !== 0) return 0;
          RT.scheduleDecision(m, p, rollTicks(), 3);
          return 0;
        }
        // 00944756 (0x25c): with no foul pending and the ball held low
        // (MATCH+0x6d8 under 15) a count; then 0x944212.
        case 0x944756: {
          Mv.spendEnergy(m, p, m.i32(mt() + 0xa0efc));
          if (m.u32(Mv.match78(m, p) + 0x88) !== 0) { at = 0x944212; continue; }
          const g = mt();
          if (m.u32(g + 0x423f8) === 0) { at = 0x944212; continue; }
          if (m.i32(g + 0x6d8) >= 0xf) { at = 0x944212; continue; }
          inc8(0xc60, 0x35);
          inc16(0xc64, 0x22);
          at = 0x944212; continue;
        }
        // 009447b2 (0x25d): morale by where he is; placed off the player
        // MATCH+0x423e4 (20 ticks of drift along his heading to him) or
        // where he stands; then 0x944212.
        case 0x9447b2: {
          let v;
          if (JC.inAttackedBoxHere(m, p) & 0xff) v = m.i32(mt() + 0xa0ec0);
          else if ((A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) || (A.nearTeam52c(m, p, 1) & 0xff)) v = m.i32(mt() + 0xa0ec4);
          else if (A.nearFarEnd(m, p, m.i32(p + 0x4c), 0x1c2) & 0xff) v = m.i32(mt() + 0xa0ec8);
          else v = m.i32(mt() + 0xa0ebc);
          A.moraleChange(m, p, v);
          const q = m.u32(mt() + 0x423e4);
          if (q !== 0) {
            esi = PE.angleTo(m, m.i32(q + 0x48), m.i32(q + 0x4c), m.i32(p + 0x48), m.i32(p + 0x4c));
            const y = (B.spinDriftY(m, esi, 0x14) + m.i32(p + 0x4c)) | 0;
            const x = (B.spinDriftX(m, esi, 0x14) + m.i32(p + 0x48)) | 0;
            P.placeRunner(m, p, x, y, -1);
          } else P.placeRunner(m, p, m.i32(p + 0x48), m.i32(p + 0x4c), esi);
          at = 0x944212; continue;
        }
        // 0094487d (0x2c3): a keeper's save counted: with no foul pending,
        // the holder +0xac4 an opponent (+0x64 under 20) who had the ball
        // in hand (+0x8a1, winning it, +0x9c0) and was under no pressure
        // or far out: a count, morale and the mark +0x24 in the frame (the
        // comment 0x21f6 later); the counts and morale of the save; the
        // shot counted back; then 0x944ace.
        case 0x94487d: {
          Mv.spendEnergy(m, p, m.i32(mt() + 0xa0efc));
          if (m.u32(Mv.match78(m, p) + 0x88) !== 0) { at = 0x9449b7; continue; }
          esi = m.u32(p + 0xac4);
          if (esi === 0 || esi === p) { at = 0x9449b7; continue; }
          if (m.u32(esi + 0x6c) === m.u32(p + 0x6c)) { at = 0x9449b7; continue; }
          if (m.i32(esi + 0x64) >= 0x14) { at = 0x9449b7; continue; }
          if (m.u8(esi + 0x8a1) === 0 && !(A.winningBall(m, esi) & 0xff) && m.u8(esi + 0x9c0) === 0) { at = 0x9449b7; continue; }
          let mark = true;
          if (!((A.nearFarEnd(m, esi, m.i32(esi + 0x4c), 300) & 0xff) && A.pressureField(m, esi, 0x8b0, false) === 0)) {
            esi = m.u32(p + 0xac4);
            if (!((A.farBox(m, esi, m.i32(esi + 0x48), m.i32(esi + 0x4c), 0xb4, 0xdc) & 0xff) &&
                  A.pressureField(m, esi, 0x8b0, false) < 0x64) &&
                !(A.toGoal(m, m.u32(p + 0xac4), false) <= 0x78)) {
              esi = m.u32(p + 0xac4);
              if (!((A.farBox(m, esi, m.i32(esi + 0x48), m.i32(esi + 0x4c), 0xb4, 0xdc) & 0xff) && m.u8(esi + 0x9c1) !== 0) &&
                  m.u8(esi + 0x9c0) === 0) mark = false;
            }
          }
          if (mark) {
            inc8(0xc60, 0x37);
            const v = m.i32(mt() + 0xa0e1c);
            F.w8(0x24, 1);
            A.moraleChange(m, p, v);
          } else F.w8(0x24, 0);
          A.moraleChange(m, p, m.i32(mt() + 0xa0e10));
          inc8(0xc60, 0x35);
          inc16(0xc64, 0x22);
          inc8(0xc60, 0x36);
          inc16(0xc64, 0x24);
          at = 0x9449b7; continue;
        }
        case 0x9449b7:
          countBack();
          at = 0x944ace; continue;
        // 00944ace: to the spot; on a draw (+0xbd0 roll and 0x8c6b20 over
        // a roll of 20) he takes the ball (flags 1) and may pass at once
        // (0x912020 into MATCH+0x15c: 0x94837b), else under pressure he
        // is marked 0x1000 (unless +0x9c4 has 0x4000); without the draw he
        // takes it with 0x9000. Then the kick plan, the action again, and
        // the comment 0x21f6 when marked in the frame (+0x24) and the
        // ball untouched.
        case 0x944ace: {
          A.moveToSpot(m, p, 2);
          m.w32(TEMP_A, A.roll(m, p, 0xbd0, 2));
          const r2 = Mv.randBa8(m, p);
          esi = (m.i32(TEMP_A) + r2) | 0;
          m.w32(TEMP_A, esi);
          if (m.i32(TEMP_A) > roll(m, p, 0x14)) {
            PS.takeBall(m, p, (m.i32(p + 0x8c8) - 0x3e8) | 0, 1);
            if (PC.choosePass(m, p, (mt() + 0x15c) | 0, 1) & 0xff) { ecx = p; at = 0x94837b; continue; }
            if (A.pressureField(m, p, 0x8b0, false) > 0x1e && !(m.u32(p + 0x9c4) & 0x4000)) m.w32(p + 0x9c4, 0x1000);
          } else PS.takeBall(m, p, (m.i32(p + 0x8c8) - 0x3e8) | 0, 0x9000);
          at = 0x944b75; continue;
        }
        case 0x944b75:
          KP.kickPlan(m, p, 0);
          again(m, p);
          if (F.u8(0x24) === 0) return 0;
          if (m.u32(m.u32(mt() + 0x68) + 0x3ef0) !== 0) return 0;
          EV.playerEvent(m, p, 0x21f6, 0, 0);
          return 0;
        // 00944bbd (0x2bd, 0x2bf, 0x2c0): the keeper has the ball after a
        // save (0x2bf), a catch from a set piece (0x2c0) or a pick-up
        // (0x2bd). ebx: a quarter of the ball's pace +0x6dc and half his
        // +0x54, twice that at +0x28 in the frame; the shot counted back;
        // +0x13 in the frame when he wins the ball. Comments and morale,
        // then (0x9452b4) what he does with it.
        case 0x944bbd: {
          ebx = (div(m.i32(mt() + 0x6dc), 4) + div(m.i32(p + 0x54), 2)) | 0;
          F.w32(0x28, ebx + ebx);
          Mv.spendEnergy(m, p, A.minus4x25(m.i32(p + 0x64)));
          countBack();
          if (A.winningBall(m, p) & 0xff) F.w8(0x13, 1);
          if (m.u32(Mv.match78(m, p) + 0x88) !== 0) { at = 0x945240; continue; }
          const c = m.i32(p + 0x8cc);
          if (c === 0x2bf) {
            keeperMorale();
            keeperMark();
            saveRecord();
            const g = mt();
            const h = m.u32(g + 0x42408);
            if (h === 0 || m.u32(h + 0x6c) !== m.u32(p + 0x70) || m.u8(h + 0x9c1) === 0) { at = 0x945273; continue; }
            if (!freshSetPiece()) { at = 0x945273; continue; }
            EV.playerEvent(m, p, 0x1f60, 0, 0);
            at = 0x9452b4; continue;
          }
          if (c === 0x2c0) {
            if (near1f5()) {
              EV.playerEvent(m, p, 0x2113, 0, 0);
              A.moraleChange(m, p, m.i32(mt() + 0xa0e30));
              at = 0x9452b4; continue;
            }
            const h = m.u32(mt() + 0x42408);
            if (h === 0 || m.u32(h + 0x6c) !== m.u32(p + 0x70) || !freshSetPiece()) {
              EV.playerEvent(m, p, 0x21ea, 0, 0);
              A.moraleChange(m, p, m.i32(mt() + 0xa0e30));
              at = 0x9452b4; continue;
            }
            m.w32(p + 0x8cc, 0x2bf);
            keeperMorale();
            keeperMark();
            saveRecord();
            const h2 = m.u32(mt() + 0x42408);
            EV.playerEvent(m, p, m.u8(h2 + 0x9c1) !== 0 ? 0x1f60 : 0x1f5f, 0, 0);
            at = 0x9452b4; continue;
          }
          if (near1f5()) EV.playerEvent(m, p, 0x2113, 0, 0);
          else if (freeInBox()) EV.playerEvent(m, p, 0x1f43, 0, 0);
          A.moraleChange(m, p, m.i32(mt() + 0xa0e34));
          at = 0x9452b4; continue;
        }
        // 00945240: a foul pending: the comment only.
        case 0x945240: {
          if (near1f5()) { EV.playerEvent(m, p, 0x2113, 0, 0); at = 0x9452b4; continue; }
          const c = m.i32(p + 0x8cc);
          if (c === 0x2bf) { at = 0x945273; continue; }
          if (c === 0x2c0) EV.playerEvent(m, p, 0x21ea, 0, 0);
          else if (freeInBox()) EV.playerEvent(m, p, 0x1f43, 0, 0);
          at = 0x9452b4; continue;
        }
        case 0x945273:
          EV.playerEvent(m, p, 0x1f5f, 0, 0);
          at = 0x9452b4; continue;
        // 009452b4: a draw of 20 in TEMP_A. Winning the ball (+0x13 in the
        // frame) he keeps it; a quick throw (a draw over it, in play, far
        // from goal, no 0x1f5 or +0x9c1) when a pass is on (0x912020) and
        // MATCH+0x18c beats 10000 less his pressure squared (kick plan 1);
        // else he takes it on a draw of 1000 under his +0x8c8 (morale,
        // 0x1f44), or by how pressed he is (0x9453ff..).
        case 0x9452b4: {
          m.w32(TEMP_A, roll(m, p, 0x14));
          if (F.u8(0x13) !== 0) { PS.takeBall(m, p, m.i32(p + 0x8c8), 1); at = 0x946b67; continue; }
          if (!(Mv.randBa8(m, p) > m.i32(TEMP_A))) { at = 0x9453b9; continue; }
          if (m.u8(p + 0x882) & 1) { at = 0x9453b9; continue; }
          if (m.u8(mt() + 0x1f5) !== 0) { at = 0x9453b9; continue; }
          if (!(A.toGoal(m, p, false) > 0xb4)) { at = 0x9453b9; continue; }
          if (m.u8(p + 0x9c1) !== 0) { at = 0x9453b9; continue; }
          m.w32(p + 0x9c4, 1);
          m.w32(p + 0x988, m.i32(mt() + 0xb0));
          m.w32(p + 0x98c, m.i32(p + 0x48));
          m.w32(p + 0x990, m.i32(p + 0x4c));
          if (!(PC.choosePass(m, p, (mt() + 0x15c) | 0, 0) & 0xff)) { at = 0x9453b9; continue; }
          esi = A.pressureField(m, p, 0x8b0, false);
          esi = Math.imul(esi, A.pressureField(m, p, 0x8b0, false));
          if (!(m.i32(mt() + 0x18c) > ((0x2710 - esi) | 0))) { at = 0x9453b9; continue; }
          PS.takeBall(m, p, m.i32(p + 0x8c8), 1);
          KP.kickPlan(m, p, 1);
          again(m, p);
          return 0;
        }
        case 0x9453b9: {
          esi = m.i32(p + 0x8c8);
          if (esi > roll(m, p, 0x3e8)) {
            PS.takeBall(m, p, esi, 1);
            A.moraleChange(m, p, m.i32(mt() + 0xa0e38));
            EV.playerEvent(m, p, 0x1f44, 0, 0);
            at = 0x946b67; continue;
          }
          // 009453ff: near the far end facing it with a +0xbd0 roll: under
          // pressure, in the far box or with the nearest opponent (+0x8b4)
          // within 30, he takes it on (0x945470).
          if (A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) {
            esi = m.i32(p + 0x80);
            if ((A.facing(m, p, esi, Mv.endYFlipped(m, p), 0x4b, 0) & 0xff) && A.roll(m, p, 0xbd0, 2) !== 0) {
              if (A.pressureField(m, p, 0x8b0, false) > 0x4b ||
                  (A.farBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c), 0x3c, 100) & 0xff)) { at = 0x945470; continue; }
              const y = m.i32(A.pressureField(m, p, 0x8b4, false) + 0x4c);
              const x = m.i32(A.pressureField(m, p, 0x8b4, false) + 0x48);
              if (Mv.distanceTo(m, p, x, y, 1) < 0x1e) { at = 0x945470; continue; }
            }
          }
          at = 0x94548e; continue;
        }
        case 0x945470:
          PS.takeBall(m, p, (m.i32(p + 0x8c8) + Math.imul((A.roll(m, p, 0xbd0, 2) - 0x32) | 0, 10)) | 0, 1);
          at = 0x946b67; continue;
        // 0094548e: with the head's draw (+0x20 in the frame, edi) and
        // pressure on him near his end (or a defender's flag 0xf near the
        // 450 line): pressed hard, closing down or with a strong nearest
        // opponent (or as a defender +0x882 bit 0) he clears it unless
        // he is in the box, or not facing the line, or nearer the line than
        // the opponents' +0x530 (0x9455cf): long (0x1000) or plain.
        case 0x94548e: {
          edi = F.i32(0x20);
          if (edi === 0) { at = 0x9455cf; continue; }
          if (A.pressureField(m, p, 0x8b0, false) === 0) { at = 0x9455cf; continue; }
          if (!(A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff)) {
            if (!(A.flag882Any(m, p, 0xf) & 0xffff)) { at = 0x9455cf; continue; }
            if (!(A.nearOwnEnd(m, p, m.i32(p + 0x4c), 0x1c2) & 0xff)) { at = 0x9455cf; continue; }
          }
          if (!(A.pressureField(m, p, 0x8b0, false) > 0x4b) && !(P.closesDown(m, p, 0) & 0xff) &&
              !(i8(A.pressureField(m, p, 0x8b8, true)) > 1) &&
              !(m.i32(A.pressureField(m, p, 0x8b4, false) + 0x64) < 0x1e) && !(m.u8(p + 0x882) & 1)) { at = 0x9455cf; continue; }
          // 00945511
          esi = m.i32(p + 0x80);
          if (!(G.inAttackedBox(m, p, esi, m.i32(p + 0x4c)) & 0xff) &&
              (A.facing(m, p, esi, Mv.endYUnflipped(m, p), 0x4b, 0) & 0xff)) {
            let d = (m.i32(p + 0x4c) - Mv.endYUnflipped(m, p)) | 0;
            m.w32(DEBUG, d);
            esi = d > 0 ? d : -d | 0;
            const e = Mv.endYUnflipped(m, p);
            d = (m.i32(m.u32(m.u32(p + 0x70) + 0x530) + 0x4c) - e) | 0;
            m.w32(DEBUG, d);
            if (esi < (d > 0 ? d : -d | 0)) { at = 0x9455cf; continue; }
          }
          if (m.u8(p + 0x882) & 1) {
            if (A.roll(m, p, 0xb90, 5) !== 0) { at = 0x945592; continue; }
            PS.takeBall(m, p, (m.i32(p + 0x8c8) - 0x3e8) | 0, 1);
          } else PS.takeBall(m, p, (m.i32(p + 0x8c8) - 0x3e8) | 0, 1);
          at = 0x946b67; continue;
        }
        case 0x945592:
          PS.takeBall(m, p, (m.i32(p + 0x8c8) - 0x3e8) | 0, 0x1000);
          at = 0x946b67; continue;
        // 009455cf: an outfield player (+0x54 not 0): beaten by a roll of
        // his +0xbd0 he takes it on (a short way); in the box pressed with
        // the draw he clears long; pressed near goal facing it with a
        // finishing roll he shoots (4); else he takes it (a draw about the
        // order) and (0x9456de..) the dribble draw against his pace and
        // pressure (ebx).
        case 0x9455cf: {
          if (m.i32(p + 0x54) === 0) { at = 0x9459c7; continue; }
          m.w32(TEMP_A, A.roll(m, p, 0xbd0, 2));
          if (!(((m.i32(p + 0x64) - m.i32(TEMP_A)) | 0) > 0)) {
            const r2 = A.roll(m, p, 0xbd0, 2);
            PS.takeBall(m, p, (Math.imul((r2 - 0x28) | 0, 5) + m.i32(p + 0x8c8)) | 0, 1);
            at = 0x946b67; continue;
          }
          if ((JC.inAttackedBoxHere(m, p) & 0xff) && !(A.pressureField(m, p, 0x8b0, false) < 0xa) && edi !== 0) { at = 0x945592; continue; }
          if (!(A.pressureField(m, p, 0x8b0, false) < 0xa) && A.toGoal(m, p, false) < 0x64) {
            esi = m.i32(p + 0x80);
            if ((A.facing(m, p, esi, Mv.endYFlipped(m, p), 0xb4, 0) & 0xff) && AT.rollFinishing(m, p) !== 0) {
              PS.takeBall(m, p, (m.i32(p + 0x8c8) - 0x3e8) | 0, 4);
              at = 0x946b67; continue;
            }
          }
          PS.takeBall(m, p, (m.i32(p + 0x8c8) + Math.imul((A.roll(m, p, 0xbd0, 2) - 0x32) | 0, 10)) | 0, 1);
          {
            const d = dribble();
            if (d === 0x9483e4) { at = 0x9483e4; continue; }
            if (d === 0x946b67) { at = 0x946b67; continue; }
            if (d === 0) { at = 0x9457a6; continue; }
          }
          if (!(m.u8(p + 0x882) & 1) || !(JC.inAttackedBoxHere(m, p) & 0xff)) {
            if (A.toGoal(m, p, true) >= 0x78) { at = 0x9457a6; continue; }
          }
          m.w32(p + 0x9c4, 0x8000);
          at = 0x946b67; continue;
        }
        // 00946b67: the kick plan (0), the action again.
        case 0x946b67:
          KP.kickPlan(m, p, 0);
          again(m, p);
          return 0;
        // 009457a6: a defender (+0x882 bit 0) free near the far corner on
        // his side's attack who can reach the landing kicks it on
        // (0x945907); pressed with a +0xb8c roll and the draw he passes
        // (0x946730). Near goal facing it with the roll and the draw he
        // shoots (+0x9bc down 3000, +0x9c4 4 unless it has edi); else with
        // a +0xba0 roll over 5 and flag 0x60 away from his end, or not
        // closing down, the kick on; reaching the landing (1 or 2) with
        // the roll and the draw, the pass.
        case 0x9457a6: {
          if (m.u8(p + 0x882) & 1) {
            if (A.pressureField(m, p, 0x8b0, false) === 0 && m.u32(m.u32(mt() + 0x42420) + 0x6c) === m.u32(p + 0x6c) &&
                (P.inFarCorner(m, p) & 0xff) && i8(P.reachLanding(m, p, -1, 0, 0, 0x3c)) === 1) { at = 0x945907; continue; }
            if ((m.u8(p + 0x882) & 1) && A.pressureField(m, p, 0x8b0, false) !== 0) {
              if (!b8cAndDraw()) { at = 0x945907; continue; }
              at = 0x946730; continue;
            }
          }
          if (!(A.toGoal(m, p, false) > 0x78)) {
            const y = Mv.endYFlipped(m, p);
            if (A.facing(m, p, m.i32(p + 0x80), y, 0x78, 0) & 0xff) {
              if (!b8cAndDraw()) { at = 0x945907; continue; }
              m.w32(p + 0x9bc, (m.i32(p + 0x9bc) - 0xbb8) | 0);
              if (m.u32(p + 0x9c4) & edi) { at = 0x946b67; continue; }
              m.w32(p + 0x9c4, 4);
              at = 0x946b67; continue;
            }
          }
          const r = A.rollBa0(m, p);
          m.w32(TEMP_A, r);
          if (r > 5 && (Q.hasFlag60(m, p) & 0xffff) && !(A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff)) { at = 0x945907; continue; }
          if (!(P.closesDown(m, p, 0) & 0xff)) { at = 0x945907; continue; }
          const v = i8(P.reachLanding(m, p, -1, 0, 0, 0x3c));
          if (v !== 1 && v !== 2) { at = 0x945907; continue; }
          if (!b8cAndDraw()) { at = 0x945907; continue; }
          at = 0x946730; continue;
        }
        // 00945907: the kick on (0xcd) from the ball's spot (0x958390):
        // the target a quarter of the way along his facing +0x50 for
        // ebx / 10 steps from the ball's +0x58 / +0x5c; his pace (0x8f90f0)
        // and urgency (+0xbec roll less 25 times 15 plus +0x9bc less his
        // pressure); the action again.
        case 0x945907:
        case 0x945d28:
          A.setCoordsToBallPlayer(m, m.u32(mt() + 0x68), m.i32(mt() + 0x6d8), 0);
          esi = div(ebx, 10);
          at = 0x945934; continue;
        case 0x945934: {
          const ox = KO.offsetX(m, m.u16(p + 0x50), esi);
          edi = m.i32(m.u32(mt() + 0x68) + 0x58);
          m.w32(p + 0x8bc, (div(ox, 4) + edi) | 0);
          eax = div(KO.offsetY(m, m.u16(p + 0x50), esi), 4);
          at = 0x94596c; continue;
        }
        case 0x94596c:
          m.w32(p + 0x8c0, (eax + m.i32(m.u32(mt() + 0x68) + 0x5c)) | 0);
          at = 0x94597b; continue;
        case 0x94597b: {
          m.w32(p + 0x8cc, 0xcd);
          m.w32(p + 0x8c4, A.paceBonus(m, p));
          esi = (Math.imul((A.roll(m, p, 0xbec, 2) - 0x19) | 0, 0xf) + m.i32(p + 0x9bc)) | 0;
          esi = (esi - A.pressureField(m, p, 0x8b0, false)) | 0;
          m.w32(p + 0x8c8, esi);
          again(m, p);
          return 0;
        }
        // 009459c7: the keeper (+0x54 0). On a draw of 100 under his
        // +0x8c8, a fast keeper (+0x54 over 100) with men about him, a
        // +0xbd0 roll of 0, out of his box, who finds an open cell
        // (0x909a90 into the order) facing it runs it out (0x945dd6);
        // else he takes it and the dribble draw follows: with a +0xb8c
        // roll, a defender or a keeper near his end not facing the far
        // end who can reach the landing passes (0x946730), else 0x945d28.
        case 0x9459c7: {
          if (!(m.i32(p + 0x8c8) > roll(m, p, 0x64))) { at = 0x945ba7; continue; }
          if ((A.pressureField(m, p, 0x8b8, true) & 0xff) && m.i32(p + 0x54) > 0x64 && A.roll(m, p, 0xbd0, 2) === 0 &&
              !(A.farBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c), 0xb4, 0xdc) & 0xff) && !(JC.inAttackedBoxHere(m, p) & 0xff)) {
            esi = (p + 0x8c0) | 0;
            edi = (p + 0x8bc) | 0;
            if (OC.bestCell(m, p, edi, esi, 0, 2, -1, -1) & 0xff) {
              if (A.facing(m, p, m.i32(edi), m.i32(esi), 0x4b, 0) & 0xff) { at = 0x945dd6; continue; }
            }
          }
          PS.takeBall(m, p, m.i32(p + 0x8c8), 1);
          {
            const d = dribble();
            if (d === 0x9483e4) { at = 0x9483e4; continue; }
            if (d === 0x946b67) { at = 0x946b67; continue; }
          }
          m.w32(TEMP_A, A.roll(m, p, 0xb8c, 2));
          if (!(m.u8(p + 0x882) & 1)) {
            if (!(A.nearOwnEnd(m, p, m.i32(p + 0x4c), 0x1c2) & 0xff)) { at = 0x945d28; continue; }
            esi = m.i32(p + 0x80);
            if (A.facing(m, p, esi, Mv.endYFlipped(m, p), 0x78, 0) & 0xff) { at = 0x945d28; continue; }
          }
          if (!(P.reachLanding(m, p, -1, 0, 0, 0x3c) & 0xff)) { at = 0x945d28; continue; }
          if (m.i32(TEMP_A) === 0) { at = 0x945d28; continue; }
          if (F.i32(0x20) === 0) { at = 0x945d28; continue; }
          at = 0x946730; continue;
        }
        // 00945ba7: the keeper beaten by the draw of 100; on a draw of 50
        // under his +0x8c8 (else 0x945f45): with a draw of his pressure
        // (TEMP_B) he takes it (200 down), the dribble draw, the pass on
        // the landing (0x946730) or the kick on (0x945d28); with that draw
        // 0, the run out (a draw of 5) or he takes it (50 up), the dribble
        // draw (0x947cca when low), the pass or the kick on by a third.
        case 0x945ba7: {
          if (!(m.i32(p + 0x8c8) > roll(m, p, 0x32))) { at = 0x945f45; continue; }
          const pr = A.pressureField(m, p, 0x8b0, false);
          m.w32(TEMP_B, pr);
          if (roll(m, p, pr) === 0) { at = 0x945d5a; continue; }
          PS.takeBall(m, p, (m.i32(p + 0x8c8) - 0xc8) | 0, 1);
          {
            const d = dribble();
            if (d === 0x9483e4) { at = 0x9483e4; continue; }
            if (d === 0x946b67) { at = 0x946b67; continue; }
          }
          if (landingPass(false)) { at = 0x946730; continue; }
          at = 0x945d28; continue;
        }
        case 0x945d5a:
          if (runOut(5, () => !(JC.inAttackedBoxHere(m, p) & 0xff))) { at = 0x945dd6; continue; }
          PS.takeBall(m, p, (m.i32(p + 0x8c8) + 0x32) | 0, 1);
          {
            const d = dribble(0x947cca);
            if (d === 0x947cca) { at = 0x947cca; continue; }
            if (d === 0x946b67) { at = 0x946b67; continue; }
          }
          if (landingPass(false)) { at = 0x946730; continue; }
          at = 0x9460c8; continue;
        // 00945dd6: he runs it out (the order from the open cell): takes it
        // with +0x8c8 (less 50 or 100 from the later tiers), the event
        // 0x1f47, the kick on's order (0x94597b).
        case 0x945dd6:
          PS.takeBall(m, p, m.i32(p + 0x8c8), 1);
          EV.playerEvent(m, p, 0x1f47, 0, 0);
          at = 0x94597b; continue;
        // 00945f45: on a draw in -100..25 under +0x8c8 (else 0x946346) as
        // 0x945ba7 with 400 down, the run out on a draw of 10 (50 down),
        // else 100 up (0x948521 when low).
        case 0x945f45: {
          if (!(m.i32(p + 0x8c8) > R.randRangeLogged(m, p, -0x64, 0x19))) { at = 0x946346; continue; }
          const pr = A.pressureField(m, p, 0x8b0, false);
          m.w32(TEMP_B, pr);
          if (roll(m, p, pr) === 0) { at = 0x94614f; continue; }
          PS.takeBall(m, p, (m.i32(p + 0x8c8) - 0x190) | 0, 1);
          {
            const d = dribble(0x947cca);
            if (d === 0x947cca) { at = 0x947cca; continue; }
            if (d === 0x946b67) { at = 0x946b67; continue; }
          }
          if (landingPass(false)) { at = 0x946730; continue; }
          at = 0x9460c8; continue;
        }
        // 009460c8: the kick on a third of the way along his facing.
        case 0x9460c8: {
          A.setCoordsToBallPlayer(m, m.u32(mt() + 0x68), m.i32(mt() + 0x6d8), 0);
          esi = div(ebx, 10);
          const ox = div(KO.offsetX(m, m.u16(p + 0x50), esi), 3);
          m.w32(p + 0x8bc, (ox + m.i32(m.u32(mt() + 0x68) + 0x58)) | 0);
          const oy = div(KO.offsetY(m, m.u16(p + 0x50), esi), 3);
          ebx = m.i32(m.u32(mt() + 0x68) + 0x5c);
          m.w32(p + 0x8c0, (oy + ebx) | 0);
          at = 0x94597b; continue;
        }
        case 0x94614f:
          if (runOut(10, () => !(JC.inAttackedBoxHere(m, p) & 0xff))) {
            PS.takeBall(m, p, (m.i32(p + 0x8c8) - 0x32) | 0, 1);
            EV.playerEvent(m, p, 0x1f47, 0, 0);
            at = 0x94597b; continue;
          }
          PS.takeBall(m, p, (m.i32(p + 0x8c8) + 0x64) | 0, 1);
          {
            const d = dribble(0x948521);
            if (d === 0x948521) { at = 0x948521; continue; }
            if (d === 0x946b67) { at = 0x946b67; continue; }
          }
          if (landingPass(false)) { at = 0x946730; continue; }
          at = 0x9464b9; continue;
        // 00946346: the last tier: 600 down, the pass on a +0xb8c or +0xb90
        // roll without the head's draw, the kick on by half; the run out on
        // a draw of 20 also away from his end (and the 0x1c2 line for a
        // flag-6 man; 100 down), else 200 up (0x94448e when low).
        case 0x946346: {
          const pr = A.pressureField(m, p, 0x8b0, false);
          m.w32(TEMP_B, pr);
          if (roll(m, p, pr) === 0) { at = 0x94651b; continue; }
          PS.takeBall(m, p, (m.i32(p + 0x8c8) - 0x258) | 0, 1);
          {
            const d = dribble();
            if (d === 0x9483e4) { at = 0x9483e4; continue; }
            if (d === 0x946b67) { at = 0x946b67; continue; }
          }
          if (landingPass(true)) { at = 0x946730; continue; }
          at = 0x9464b9; continue;
        }
        // 009464b9: the kick on half the way along his facing.
        case 0x9464b9: {
          A.setCoordsToBallPlayer(m, m.u32(mt() + 0x68), m.i32(mt() + 0x6d8), 0);
          esi = div(ebx, 10);
          const ox = div(KO.offsetX(m, m.u16(p + 0x50), esi), 2);
          m.w32(p + 0x8bc, (ox + m.i32(m.u32(mt() + 0x68) + 0x58)) | 0);
          eax = div(KO.offsetY(m, m.u16(p + 0x50), esi), 2);
          at = 0x94596c; continue;
        }
        case 0x94651b: {
          const place = () => !(A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) &&
            (!(A.flag882Any(m, p, 6) & 0xffff) || !(A.nearOwnEnd(m, p, m.i32(p + 0x4c), 0x1c2) & 0xff));
          if (runOut(0x14, place)) {
            PS.takeBall(m, p, (m.i32(p + 0x8c8) - 0x64) | 0, 1);
            EV.playerEvent(m, p, 0x1f47, 0, 0);
            at = 0x94597b; continue;
          }
          PS.takeBall(m, p, (m.i32(p + 0x8c8) + 0xc8) | 0, 1);
          {
            const d = dribble(0x94448e);
            if (d === 0x94448e) { at = 0x94448e; continue; }
            if (d === 0x946b67) { at = 0x946b67; continue; }
          }
          if (landingPass(false)) { at = 0x946730; continue; }
          at = 0x946745; continue;
        }
        // 00946730: the pass: +0x9bc down 3000; +0x9c4 0x1000 unless it
        // has edi (0x9483a8); the kick plan (0x946b67).
        case 0x946730:
          m.w32(p + 0x9bc, (m.i32(p + 0x9bc) - 0xbb8) | 0);
          if (!(m.u32(p + 0x9c4) & edi)) m.w32(p + 0x9c4, 0x1000);
          at = 0x946b67; continue;
        // 00946745: the kick on the whole way along his facing.
        case 0x946745: {
          A.setCoordsToBallPlayer(m, m.u32(mt() + 0x68), m.i32(mt() + 0x6d8), 0);
          esi = div(ebx, 10);
          const ox = KO.offsetX(m, m.u16(p + 0x50), esi);
          m.w32(p + 0x8bc, (ox + m.i32(m.u32(mt() + 0x68) + 0x58)) | 0);
          eax = KO.offsetY(m, m.u16(p + 0x50), esi);
          at = 0x94596c; continue;
        }
        // 0094679b (0x2c4): energy (MATCH+0xa0ef4), he takes it (1000 down,
        // flag 0x2000), the kick plan.
        case 0x94679b:
          Mv.spendEnergy(m, p, m.i32(mt() + 0xa0ef4));
          PS.takeBall(m, p, (m.i32(p + 0x8c8) - 0x3e8) | 0, 0x2000);
          at = 0x946b67; continue;
        // 009467c3 (0x2be): energy, the shot counted back; with no foul
        // pending and the nearest opponent's +0x64 not over 30: a save that
        // mattered (as keeperMark, the holder an opponent) counts +0x3a and
        // morale; the save's counts and morale; the nearest opponent (+0x64
        // under 20) noted in +0x8df, or +0x8e0 when that is taken by
        // another; each noted (0x1f5d on the first) counts and loses
        // morale. To the spot (0), the ball (0x20), the kick plan.
        case 0x9467c3: {
          Mv.spendEnergy(m, p, m.i32(mt() + 0xa0ef4));
          countBack();
          if (m.u32(Mv.match78(m, p) + 0x88) !== 0) { at = 0x946b1d; continue; }
          if (m.i32(A.pressureField(m, p, 0x8b4, false) + 0x64) > 0x1e) { at = 0x946b1d; continue; }
          let mark = false;
          if (A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) {
            esi = m.u32(mt() + 0x42408);
            if (esi !== 0 && (A.nearFarEnd(m, esi, m.i32(esi + 0x4c), 300) & 0xff) &&
                m.u32(esi + 0x6c) !== m.u32(p + 0x6c) && A.pressureField(m, esi, 0x8b0, false) === 0) mark = true;
          }
          if (!mark && (JC.inAttackedBoxHere(m, p) & 0xff)) {
            esi = m.u32(mt() + 0x42408);
            if (esi !== 0 && (A.farBox(m, esi, m.i32(esi + 0x48), m.i32(esi + 0x4c), 0xb4, 0xdc) & 0xff) &&
                m.u32(esi + 0x6c) !== m.u32(p + 0x6c) && A.pressureField(m, esi, 0x8b0, false) < 0x32) mark = true;
          }
          if (!mark && A.toGoal(m, p, true) < 0x64) mark = true;
          if (!mark) {
            esi = m.u32(mt() + 0x42408);
            if (esi !== 0) {
              if ((A.farBox(m, esi, m.i32(esi + 0x48), m.i32(esi + 0x4c), 0xb4, 0xdc) & 0xff) && m.u8(esi + 0x9c1) !== 0) mark = true;
              else if (m.u8(esi + 0x9c0) !== 0) mark = true;
            }
          }
          if (mark) {
            inc8(0xc60, 0x3a);
            A.moraleChange(m, p, m.i32(mt() + 0xa0e4c));
          }
          inc8(0xc60, 0x38);
          inc16(0xc64, 0x26);
          A.moraleChange(m, p, m.i32(mt() + 0xa0e44));
          A.moraleChange(m, p, m.i32(mt() + 0xa0e48));
          inc8(0xc60, 0x39);
          inc16(0xc64, 0x28);
          if (m.u8(p + 0x8df) === 0xff) {
            if (m.i32(A.pressureField(m, p, 0x8b4, false) + 0x64) < 0x14) m.w8(p + 0x8df, m.u8(A.pressureField(m, p, 0x8b4, false) + 0x830));
          } else if (m.u8(p + 0x8e0) === 0xff) {
            if (m.u8(A.pressureField(m, p, 0x8b4, false) + 0x830) !== m.u8(p + 0x8df) &&
                m.i32(A.pressureField(m, p, 0x8b4, false) + 0x64) < 0x14) m.w8(p + 0x8e0, m.u8(A.pressureField(m, p, 0x8b4, false) + 0x830));
          }
          const slot = k => m.u32((m.u32(p + 0x70) + 4 * k + 0x4cc) >>> 0);
          const tally = q => {
            const r1 = m.u32(q + 0xc60);
            m.w8(r1 + 0x38, m.u8(r1 + 0x38) + 1);
            const r2 = m.u32(q + 0xc64);
            m.w16(r2 + 0x26, m.u16(r2 + 0x26) + 1);
            A.moraleChange(m, q, m.i32(mt() + 0xa0e44));
          };
          if (m.i8(p + 0x8df) > -1) {
            EV.pairEvent(m, p, 0x1f5d, slot(m.i8(p + 0x8df)), 0, 0);
            tally(slot(m.i8(p + 0x8df)));
            if (m.i8(p + 0x8e0) > -1) tally(slot(m.i8(p + 0x8e0)));
          }
          at = 0x946b1d; continue;
        }
        // 00946b1d: to the spot (0); 00946b21 (0x2c1): energy, the order
        // kept, to the spot (2). Then +0x40 set, he takes the ball (0x20),
        // the kick plan.
        case 0x946b1d:
          A.moveToSpot(m, p, 0);
          Mv.setByte40(m, p, 1);
          PS.takeBall(m, p, m.i32(p + 0x8c8), 0x20);
          at = 0x946b67; continue;
        case 0x946b21:
          Mv.spendEnergy(m, p, m.i32(mt() + 0xa0ef4));
          copyOrder();
          A.moveToSpot(m, p, 2);
          Mv.setByte40(m, p, 1);
          PS.takeBall(m, p, m.i32(p + 0x8c8), 0x20);
          at = 0x946b67; continue;
        // 00946b7f (0x2c2): energy for his +0x64, to the spot (2), the ball,
        // a speculative shot (0x90c6f0), a decision in 16 ticks (3), the
        // order kept.
        case 0x946b7f:
          Mv.spendEnergy(m, p, A.minus4x25(m.i32(p + 0x64)));
          A.moveToSpot(m, p, 2);
          PS.takeBall(m, p, m.i32(p + 0x8c8), 1);
          SH.speculativeShot(m, p);
          RT.scheduleDecision(m, p, 0x10, 3);
          at = 0x94811c; continue;
        // 0094837b: the kick plan (1) after a pass chosen, the action again.
        case 0x94837b:
          KP.kickPlan(m, p, 1);
          again(m, p);
          return 0;
        // 00946bd9 (0x322): the keeper's goal kick. The order to +0x950
        // (its address at +0x28 in the frame). The last kicker, when he is
        // the shooter, gains morale (0x966330) and, the ball untouched and
        // the restart not counted, a shot off target in his counts. The
        // team's +0x588 now; both teams' sums lose half their +0x580 (from
        // 0xd5 only a loss); +0x1d8 set. The kick (0x8f7b40, with the ball
        // player's flag in bl, +0x64 at +0x2c); out of his box the referee
        // notes it (0x1f4). With the ball untouched (+0x3ef0) the comment:
        // after the head's kicker (+0x30) shot on goal (MATCH+0x1a0
        // 0x138..0x13b) unframed or framed by now: 0x2122 (morale, the
        // record 0x17 and the 4-line entry with the counts on); else the
        // spot's distance across (plus the height over 15) times +0x6dc
        // over 7000 / 4000 or not (the ball's +0x3f06 and +0x40 past an end
        // pick the line, morale and the opponents' +0x598); then the shot
        // comment, or the head's shooter (+0x38) 0x211b / 0x211c; the
        // kicker to MATCH+0x42674. Morale, to the spot, the restart reset;
        // the next decision from the reflexes draws (before 0xd3 at +0x64
        // plus 2, 8 at most); the order kept from +0x28.
        case 0x946bd9: {
          kickStart();
          halveSums();
          m.w8(mt() + 0x1d8, 1);
          let bl = b(m.u32(mt() + 0x423f8) !== 0);
          ebx = (ebx & ~0xff) | bl;
          F.w32(0x2c, m.i32(p + 0x64));
          KO.kickAway(m, p, 0);
          esi = m.i32(mt() + 0x6d4);
          edi = m.i32(mt() + 0x6d0);
          if (!(G.inAttackedBox(m, p, edi, esi) & 0xff)) {
            P.noteFoul(m, Mv.match78(m, p), p, edi, esi, 0x1f4, 0x1f4, 0, F.i32(0x18), F.i32(0x14), 0);
          }
          if (m.u32(m.u32(mt() + 0x68) + 0x3ef0) === 0) {
            edi = F.i32(0x30);
            const code = kickComment(bl);
            // 009470ee
            EV.playerEvent(m, p, code, 0, 0);
            if (edi !== 0) {
              if (m.i32(m.u32(mt() + 0x68) + 0x10) > -1) EV.shotComment(m, edi, 1);
            } else shooterComment();
            m.w32(mt() + 0x42674, edi);
            m.w16(mt() + 0x42678, 0xffff);
          }
          // 0094716f
          A.moraleChange(m, p, m.i32(mt() + 0xa0e94));
          A.moveToSpot(m, p, 0);
          A.resetRestart(m, mt());
          let n;
          if (m.u16(mt() + 6) < 0xd3) {
            n = (F.i32(0x2c) + 2) | 0;
            if (!(n < 8)) n = 8;
          } else {
            esi = AT.rollReflexes(m, p);
            const r1 = roll(m, p, Math.imul(A.roll(m, p, 0x344, 0), esi));
            edi = F.i32(0x2c);
            esi = r1;
            const r2 = roll(m, p, edi);
            n = (edi + 2) | 0;
            if (!(n < 8)) n = 8;
            if (r1 > r2) {
              const r3 = roll(m, p, n);
              n = r3 > 4 ? r3 : 4;
            }
          }
          RT.scheduleDecision(m, p, n, 1);
          esi = F.i32(0x28);
          at = 0x948949; continue;
        }
        // 009471fc (0x2bc): the keeper's save went out for a corner:
        // the sums halved, to the spot (2); with no last kicker the one
        // before (+0x42410) to MATCH+0x42674 (+0x42678 si). With +0x8a2 the
        // ball deflects (stays) and 0x1f42. A save on his line from an
        // opponent's ball (within 50 across, 30 of his end): it deflects,
        // 0x1ffe and the opponents' +0x598 when untouched; +0x1f5 set and
        // the code 0x2c5. After the shooter's shot: it deflects; the
        // shot's heading against MATCH+0x1c6 (a header 0x132..0x135 / 0x137
        // by the unsigned heading) 50 or more and untouched: 0x1f65 /
        // 0x1f66; else unless the ball's +0x10 is 1..3 ticks ahead and
        // untouched 0x1f84 / 0x1f85; +0x1f5 set. Else it deflects: after a
        // run or a throw (+0x8f4) half the +0xa0e2c morale lost and
        // 0x213e, or 0x1f5e. A decision in 8 ticks, the order kept.
        case 0x9471fc: {
          halveSums();
          A.moveToSpot(m, p, 2);
          {
            const g = mt();
            if (m.u32(g + 0x42414) === 0 && m.u32(g + 0x42410) !== 0) {
              m.w32(g + 0x42674, m.u32(g + 0x42410));
              m.w16(mt() + 0x42678, esi);
            }
          }
          let code = 0;
          if (m.u8(p + 0x8a2) !== 0) {
            SH.deflect(m, mt(), p, 1, 0, 0);
            code = 0x1f42;
          } else {
            const g = mt();
            let ok = m.u32(m.u32(g + 0x68) + 0x3ef0) === m.u32(p + 0x70);
            if (ok) {
              let d = (m.i32(p + 0x48) - m.i32(p + 0x80)) | 0;
              m.w32(DEBUG, d);
              ok = !((d > 0 ? d : -d | 0) > 0x32);
            }
            if (ok) {
              const e = Mv.endYUnflipped(m, p);
              let d = (m.i32(p + 0x4c) - e) | 0;
              m.w32(DEBUG, d);
              ok = (d > 0 ? d : -d | 0) < 0x1e;
            }
            if (ok) {
              SH.deflect(m, mt(), p, 0, 0, 0);
              if (m.u32(m.u32(mt() + 0x68) + 0x3ef0) === 0) {
                EV.playerEvent(m, p, 0x1ffe, 0, 0);
                A.addTeam598(m, m.u32(p + 0x70), m.i32(mt() + 0xa0f5c));
              }
              m.w8(mt() + 0x1f5, 1);
              m.w32(p + 0x8cc, 0x2c5);
              code = -1;
            } else if (m.u32(g + 0x42414) !== 0 && m.u32(g + 0x42414) === m.u32(g + 0x42420)) {
              SH.deflect(m, mt(), p, 0, 0, 0);
              const g2 = mt();
              const c = m.i32(g2 + 0x1a0);
              const head = c === 0x132 || c === 0x133 || c === 0x134 || c === 0x135 || c === 0x137;
              const ball = m.u32(g2 + 0x68);
              const h = head ? m.u16(ball + 0x3eec) : m.i16(ball + 0x3eec);
              const hd = B.headingDifference(m, h, m.u16(g2 + 0x1c6));
              if (!(i16(hd) < 0x32) && m.u32(m.u32(mt() + 0x68) + 0x3ef0) === 0) code = head ? 0x1f66 : 0x1f65;
              else {
                const g3 = mt();
                const now = m.i32(g3 + 0xb0);
                const bl = m.u32(g3 + 0x68);
                const t = m.i32(bl + 0x10);
                esi = (now + 1) | 0;
                if (t < esi || t > ((now + 3) | 0) || m.u32(bl + 0x3ef0) !== 0) code = head ? 0x1f85 : 0x1f84;
              }
              if (code) EV.playerEvent(m, p, code, 0, 0);
              m.w8(mt() + 0x1f5, 1);
              code = -1;
            } else {
              SH.deflect(m, mt(), p, 0, 0, 0);
              const c = m.i32(p + 0x8f4);
              if (c === 0x1c4 || c === 0x19e || c === 0x19f || c === 0x190 || c === 0x191) {
                A.moraleChange(m, p, -div(m.i32(mt() + 0xa0e2c), 2) | 0);
                code = 0x213e;
              } else code = 0x1f5e;
            }
          }
          if (code > 0) EV.playerEvent(m, p, code, 0, 0);
          RT.scheduleDecision(m, p, 8, 1);
          at = 0x94811c; continue;
        }
        // 00947569 (0x323): the keeper's kick from his hands. As 0x322
        // without the sums; out of his box on a draw of 2 the referee notes
        // it; the 0x212a / 0x212b line may add 0x21fd from the kicker
        // (0x8fdcb0); the shot comment only for a ball untouched with
        // +0x3f06. To the spot (3), MATCH+0x1f0 -1, +0x42684 0, a decision
        // in +0x64 plus 2 ticks (8 at most), the order kept from +0x28.
        case 0x947569: {
          kickStart();
          m.w32(m.u32(p + 0x6c) + 0x588, m.i32(mt() + 0xb0));
          F.w32(0x2c, m.i32(p + 0x64));
          m.w8(mt() + 0x1d8, 1);
          const bl = b(m.u32(mt() + 0x423f8) !== 0);
          ebx = (ebx & ~0xff) | bl;
          KO.kickAway(m, p, 1);
          if (!(G.inAttackedBox(m, p, m.i32(mt() + 0x6d0), m.i32(mt() + 0x6d4)) & 0xff) && roll(m, p, 2) !== 0) {
            const g = mt();
            P.noteFoul(m, Mv.match78(m, p), p, m.i32(g + 0x6d0), m.i32(g + 0x6d4), 0x1f4, 0x1f4, 0, F.i32(0x18), F.i32(0x14), 0);
          }
          edi = F.i32(0x30);
          if (m.u32(m.u32(mt() + 0x68) + 0x3ef0) === 0) {
            const code = kickComment(bl);
            EV.playerEvent(m, p, code, 0, 0);
            if (kickBig && edi !== 0 && (CM.lineAllowed(m, edi, 0x21fd) & 0xff)) EV.playerEvent(m, edi, 0x21fd, 0, 0);
            m.w32(mt() + 0x42674, edi);
            m.w16(mt() + 0x42678, 0xffff);
          }
          {
            const ball = m.u32(mt() + 0x68);
            if (m.u32(ball + 0x3ef0) === 0 && m.u8(ball + 0x3f06) !== 0) {
              if (edi !== 0) EV.shotComment(m, edi, 1);
              else shooterComment();
            }
          }
          A.moveToSpot(m, p, 3);
          m.w32(mt() + 0x1f0, -1);
          m.w32(mt() + 0x42684, 0);
          let n = (F.i32(0x2c) + 2) | 0;
          if (!(n < 8)) n = 8;
          RT.scheduleDecision(m, p, n, 1);
          esi = F.i32(0x28);
          at = 0x948949; continue;
        }
        // 00947b4f (0x386): the keeper parries: with a ball player and no
        // foul pending, the catch's counts (0x947b75); 0x1f64 with the
        // opponent in +0x8de, to the spot (1), the ball deflects
        // (0x947cbb), a decision in 2 ticks, the order kept.
        case 0x947b4f: {
          Mv.spendEnergy(m, p, m.i32(mt() + 0xa0efc));
          if (m.u32(Mv.match78(m, p) + 0x88) === 0) {
            esi = m.u32(mt() + 0x423f8);
            if (esi !== 0) catchCounts(esi, 0xa0e18);
          }
          EV.pairEvent(m, p, 0x1f64, slot8de(), 0, 0);
          A.moveToSpot(m, p, 1);
          at = 0x947cbb; continue;
        }
        case 0x947cbb:
          SH.deflect(m, mt(), p, 0, 1, 0);
          at = 0x947cca; continue;
        // 00947cf0 (0x384): the keeper catches it. From 0xd1 the ball
        // player, else (from 0xdb only one at hand, +0x8a6 1, else +0x906
        // cleared) the opponent in +0x906, is `esi`; none: 0x9480f3. With
        // no foul pending (from 0xdb his clearing test 0x91c940) the catch's
        // counts, 0x2153 on him when it mattered, else 0x1f62 and 0x2200
        // when allowed; then his next decision: before 0xd2 on a draw of
        // 20 over his +0x344 and +0xbb8 rolls in 8 ticks, from 0xd2 in 8
        // when his +0xbb8 roll is not over a draw of our +0xbdc + +0xbb8,
        // else 4. Before 0xd1 as 0x385 with 0x2153 / 0x1f62 on +0x8de's
        // man. To the spot (2), the ball deflects (his tackling), a
        // decision in 2 ticks (3), the order kept.
        case 0x947cf0: {
          catchEnergy();
          const ver0 = m.u16(mt() + 6);
          if (ver0 < 0xd1) {
            let bl = 0;
            if (m.u32(Mv.match78(m, p) + 0x88) === 0) {
              esi = m.u32(mt() + 0x423f8);
              if (esi !== 0) bl = catchCounts(esi, 0xa0e0c);
            }
            if (bl) EV.pairEvent(m, p, 0x2153, slot8de(), 0, 0);
            else {
              EV.pairEvent(m, p, 0x1f62, slot8de(), 0, 0);
              if (CM.lineAllowed(m, p, 0x2200) & 0xff) EV.playerEvent(m, p, 0x2200, 0, 0);
            }
            at = 0x9480f3; continue;
          }
          esi = m.u32(mt() + 0x423f8);
          if (esi === 0) {
            const al = m.i8(p + 0x906);
            if (!(al > -1)) { at = 0x9480f3; continue; }
            esi = m.u32((m.u32(p + 0x70) + 4 * al + 0x4cc) >>> 0);
            if (ver0 >= 0xdb) {
              if (esi === 0) { at = 0x9480f3; continue; }
              if (m.u8(esi + 0x8a6) !== 1) {
                m.w8(p + 0x906, 0xff);
                at = 0x9480f3; continue;
              }
            }
            if (esi === 0) { at = 0x9480f3; continue; }
          }
          let bl = 0;
          if (m.u32(Mv.match78(m, p) + 0x88) === 0) {
            if (m.u16(mt() + 6) >= 0xdb) P.keeperClears(m, esi);
            bl = catchCounts(esi, 0xa0e0c);
          }
          if (bl) EV.pairEvent(m, p, 0x2153, esi, 0, 0);
          else {
            EV.pairEvent(m, p, 0x1f62, esi, 0, 0);
            if (CM.lineAllowed(m, p, 0x2200) & 0xff) EV.playerEvent(m, p, 0x2200, 0, 0);
          }
          if (m.u16(mt() + 6) < 0xd2) {
            edi = roll(m, p, 0x14);
            if (A.roll(m, esi, 0x344, 0) >= edi) { at = 0x9480f3; continue; }
            if (A.roll(m, esi, 0xbb8, 2) >= edi) { at = 0x9480f3; continue; }
            RT.scheduleDecision(m, esi, 8, 1);
          } else {
            edi = roll(m, p, (m.i32(p + 0xbdc) + m.i32(p + 0xbb8)) | 0);
            RT.scheduleDecision(m, esi, A.roll(m, esi, 0xbb8, 2) <= edi ? 8 : 4, 1);
          }
          at = 0x9480f3; continue;
        }
        case 0x9480f3:
          A.moveToSpot(m, p, 2);
          SH.deflect(m, mt(), p, 0, 1, AT.rollTackling(m, p));
          RT.scheduleDecision(m, p, 2, 3);
          at = 0x94811c; continue;
        // 00948137 (0x385): the keeper holds it: the catch's counts with a
        // ball player and no foul pending (0x21f7 when it mattered, else
        // 0x2150 on +0x8de's man), to the spot (2). On a draw of 500
        // under +0x8c8: a +0xbd0 roll of 0, MATCH+0x1f5, or facing the far
        // end unpressed (30) he takes it for the next tick (0x9483d4);
        // without the 0x8c6b20 draw he takes it with 0x9000; else 1000
        // down, a pass at once (0x94837b) or the pressure mark 0x1000. On a
        // draw of 300: as before but 300 down and the next tick, or
        // (0x948480) the ball and 2 ticks. On a draw of 100: 600 down, or
        // (0x948511) 3 ticks; else he parries (0x947cbb).
        case 0x948137: {
          catchEnergy();
          let bl = 0;
          if (m.u32(Mv.match78(m, p) + 0x88) === 0) {
            esi = m.u32(mt() + 0x423f8);
            if (esi !== 0) bl = catchCounts(esi, 0xa0e0c);
          }
          EV.pairEvent(m, p, bl ? 0x21f7 : 0x2150, slot8de(), 0, 0);
          A.moveToSpot(m, p, 2);
          // facing the far end with pressure over 30 (or not facing it)
          const pressedOrAway = () => {
            esi = m.i32(p + 0x80);
            if (!(A.facing(m, p, esi, Mv.endYFlipped(m, p), 0x78, 0) & 0xff)) return true;
            return A.pressureField(m, p, 0x8b0, false) > 0x1e;
          };
          if (m.i32(p + 0x8c8) > roll(m, p, 0x1f4)) {
            if (A.roll(m, p, 0xbd0, 2) === 0) { at = 0x9483d4; continue; }
            if (m.u8(mt() + 0x1f5) !== 0) { at = 0x9483d4; continue; }
            if (!pressedOrAway()) { at = 0x9483d4; continue; }
            if (Mv.randBa8(m, p) === 0) { at = 0x9483bd; continue; }
            PS.takeBall(m, p, (m.i32(p + 0x8c8) - 0x3e8) | 0, 1);
            if (PC.choosePass(m, p, (mt() + 0x15c) | 0, 0) & 0xff) { ecx = p; at = 0x94837b; continue; }
            at = 0x948391; continue;
          }
          if (m.i32(p + 0x8c8) > roll(m, p, 0x12c)) {
            if (A.roll(m, p, 0xbd0, 2) === 0) { at = 0x948480; continue; }
            if (!pressedOrAway()) { at = 0x948480; continue; }
            PS.takeBall(m, p, (m.i32(p + 0x8c8) - 0x12c) | 0, 1);
            at = 0x948461; continue;
          }
          if (!(m.i32(p + 0x8c8) > roll(m, p, 0x64))) { at = 0x947cbb; continue; }
          if (A.roll(m, p, 0xbd0, 2) === 0) { at = 0x948511; continue; }
          if (!pressedOrAway()) { at = 0x948511; continue; }
          PS.takeBall(m, p, (m.i32(p + 0x8c8) - 0x258) | 0, 1);
          at = 0x9484f2; continue;
        }
        case 0x948391:
          if (A.pressureField(m, p, 0x8b0, false) > 0x1e && !(m.u32(p + 0x9c4) & 0x4000)) m.w32(p + 0x9c4, 0x1000);
          at = 0x946b67; continue;
        case 0x9483bd:
          PS.takeBall(m, p, (m.i32(p + 0x8c8) - 0x3e8) | 0, 0x9000);
          at = 0x946b67; continue;
        case 0x9483d4:
          PS.takeBall(m, p, m.i32(p + 0x8c8), 1);
          at = 0x9483e4; continue;
        case 0x948480:
          PS.takeBall(m, p, m.i32(p + 0x8c8), 1);
          at = 0x947cca; continue;
        case 0x948511:
          PS.takeBall(m, p, m.i32(p + 0x8c8), 1);
          at = 0x948521; continue;
        // 0094852a (0x320 / 0x321 / 0x324): the order to +0x950 (its address
        // at +0x28), `bl` a ball player; the last kicker, when he is the
        // shooter, gets +0xb20 and, the ball untouched and the restart not
        // counted, a shot off target in his counts. His shot on goal
        // (MATCH+0x1a0 0x138..0x13b, unframed or framed by now, he the
        // shooter) is 0x2122 (with no foul pending and the counts on:
        // morale both ways, his record 0x17, the 4-line entry); else 0x1fe2
        // for 0x324, 0x1f61 with a ball player, 0x21ea with no last kicker
        // unless the ball flies over 400 restarted in the last 8 ticks;
        // else the spot's distance across (plus the height over 15) times
        // +0x6dc over 7000 / 4000 (before 0xd1 or in flight): morale, the
        // line and the opponents' +0x598, else a third of the morale and
        // 0x1fe5. The restart counted; 0x324 / 0x321 morale; the shot
        // comment (the head's kicker +0x30) or after a long one the head's
        // shooter's line; to the spot; in the attacked box the ball and a
        // decision in 16 ticks, else the free kick noted and 8 ticks.
        case 0x94852a: {
          orderTo950();
          let bl = b(m.u32(mt() + 0x423f8) !== 0);
          ebx = (ebx & ~0xff) | bl;
          let g = mt();
          let k = m.u32(g + 0x42414);
          if (k !== 0 && m.u32(g + 0x42420) === k) {
            m.w8(k + 0xb20, 1);
            g = mt();
            if (m.u32(m.u32(g + 0x68) + 0x3ef0) === 0 && m.u8(g + 0x1d8) === 0) {
              inc8At(m.u32(m.u32(g + 0x42414) + 0xc60) + 0x13);
              inc8At(m.u32(m.u32(mt() + 0x42414) + 0xc64) + 0x12);
            }
          }
          // 009485a6
          g = mt();
          k = m.u32(g + 0x42414);
          let code = -1;
          if (k !== 0) {
            const c = m.i32(g + 0x1a0);
            if (c === 0x138 || c === 0x139 || c === 0x13a || c === 0x13b) {
              const t = m.i32(m.u32(g + 0x68) + 0x3ef8);
              if ((t === -1 || !(t < m.i32(g + 0xb0))) && m.u32(g + 0x42420) === k) {
                if (m.u32(Mv.match78(m, p) + 0x88) === 0) {
                  esi = mt();
                  if (!statsOff()) {
                    A.moraleChange(m, m.u32(esi + 0x42414), m.i32(esi + 0xa0e50));
                    A.moraleChange(m, p, m.i32(mt() + 0xa0e88));
                    m.w8(m.u32(mt() + 0x42414) + 0x9a4, 0x17);
                    // (0x45fb70, a pool that keeps nothing, with the kicker and 4)
                    const now = m.i32(mt() + 0xb0);
                    esi = m.u32(mt() + 0x42414);
                    const t2 = P.periodMinuteNow(m, mt());
                    A.appendRecord18(m, m.u32(mt() + 0x90), m.u8(esi + 0x74), m.u8(esi + 0x830), 4, t2, now, 1, -1);
                  }
                }
                code = 0x2122;
              }
            }
          }
          if (code < 0) {
            g = mt();
            if (m.i32(p + 0x8cc) === 0x324) code = 0x1fe2;
            else if (bl) code = 0x1f61;
            else if (k === 0 && !(m.u32(m.u32(g + 0x68) + 0x3ef0) !== 0 && m.i32(g + 0x6dc) > 0x190 &&
                m.i32(g + 0x42688) > ((m.i32(g + 0xb0) - 8) | 0))) code = 0x21ea;
          }
          if (code >= 0) EV.playerEvent(m, p, code, 0, 0);
          else {
            // 00948723
            let d = (m.i32(mt() + 0x6d0) - m.i32(p + 0x48)) | 0;
            m.w32(DEBUG, d);
            d = d > 0 ? d : -d | 0;
            m.w32(TEMP_B, d);
            const h = m.i32(mt() + 0x6d8);
            if (h > 0xf) { d = (d + h - 0xf) | 0; m.w32(TEMP_B, d); }
            g = mt();
            const v = Math.imul(m.i32(g + 0x6dc), d);
            const loud = () => m.u16(mt() + 6) < 0xd1 || m.u32(m.u32(mt() + 0x68) + 0x3ef0) !== 0;
            const hit = (mo, line, tv) => {
              if (m.u32(Mv.match78(m, p) + 0x88) === 0) A.moraleChange(m, p, m.i32(mt() + mo));
              EV.playerEvent(m, p, line, 0, 0);
              A.addTeam598(m, m.u32(p + 0x70), m.i32(mt() + tv));
              F.w8(0x12, 1);
            };
            if (v > 0x1b58 && loud()) hit(0xa0ea8, 0x2112, 0xa0f68);
            else if (v > 0xfa0 && loud()) hit(0xa0ea4, 0x2110, 0xa0f6c);
            else {
              if (m.u32(Mv.match78(m, p) + 0x88) === 0) A.moraleChange(m, p, div(m.i32(mt() + 0xa0e98), 3));
              EV.playerEvent(m, p, 0x1fe5, 0, 0);
            }
          }
          // 00948873
          m.w8(mt() + 0x1d8, 1);
          if (m.i32(p + 0x8cc) === 0x324) A.moraleChange(m, p, m.i32(mt() + 0xa0eac));
          else if (m.i32(p + 0x8cc) === 0x321) A.moraleChange(m, p, m.i32(mt() + 0xa0eb0));
          if (F.u32(0x30) !== 0) EV.shotComment(m, F.u32(0x30), 0);
          else if (F.u8(0x12) !== 0 && !statsOff()) {
            const q = F.u32(0x38);
            if (q !== 0) {
              const t = m.u32(q + 0x6c);
              if (t === m.u32(p + 0x6c) && q !== (p >>> 0)) EV.playerEvent(m, q, 0x211b, 0, 0);
              else if (t === m.u32(p + 0x70)) EV.playerEvent(m, q, 0x211c, 0, 0);
            }
          }
          // 00948905
          A.moveToSpot(m, p, 0);
          esi = m.i32(mt() + 0x6d0);
          edi = m.i32(mt() + 0x6d4);
          ebx = esi;
          if (G.inAttackedBox(m, p, ebx, edi) & 0xff) {
            PS.takeBall(m, p, m.i32(mt() + 0xa0d90), 1);
            RT.scheduleDecision(m, p, 0x10, 1);
          } else {
            P.noteFoul(m, Mv.match78(m, p), p, ebx, edi, 0x1f4, 0x1f4, 0, F.i32(0x18), F.i32(0x14), 0);
            RT.scheduleDecision(m, p, 8, 1);
          }
          esi = F.i32(0x28);
          at = 0x948949; continue;
        }
        // 0094898d (0x326): the order to +0x950, the sums halved, to the
        // spot (2); +0x8c8 over a draw of 300 a long restart of 20, else a
        // short one; a decision in 16 ticks; the order kept.
        case 0x94898d:
          for (let k = 0; k < 0x28; k += 4) m.w32(p + 0x950 + k, m.i32(p + 0x8bc + k));
          ebx = (p + 0x8bc) | 0;
          halveSums();
          A.moveToSpot(m, p, 2);
          if (m.i32(p + 0x8c8) > roll(m, p, 0x12c)) P.longRestart(m, mt(), p, 0x14, 0);
          else P.shortRestart(m, mt(), p, 0);
          RT.scheduleDecision(m, p, 0x10, 1);
          esi = ebx;
          at = 0x948949; continue;
        // 00948a87 (0x325): the order to +0x950, the sums halved (no last
        // kicker), to the spot, the restart counted, the goal kick, morale
        // and 0x1fe3; outside the attacked box the free kick noted; from
        // 0xdb MATCH+0x5ec0 / +0x5ec4 cleared; a decision in 8 ticks.
        case 0x948a87:
          for (let k = 0; k < 0x28; k += 4) m.w32(p + 0x950 + k, m.i32(p + 0x8bc + k));
          ebx = (p + 0x8bc) | 0;
          halveSums(false);
          A.moveToSpot(m, p, 0);
          m.w8(mt() + 0x1d8, 1);
          P.goalKick(m, mt(), p, 0);
          A.moraleChange(m, p, m.i32(mt() + 0xa0e90));
          EV.playerEvent(m, p, 0x1fe3, 0, 0);
          esi = m.i32(mt() + 0x6d4);
          edi = m.i32(mt() + 0x6d0);
          if (!(G.inAttackedBox(m, p, edi, esi) & 0xff)) {
            P.noteFoul(m, Mv.match78(m, p), p, edi, esi, 0x1f4, 0x1f4, 0, F.i32(0x18), F.i32(0x14), 0);
          }
          if (m.u16(mt() + 6) >= 0xdb) {
            m.w32(mt() + 0x5ec0, 0);
            m.w32(mt() + 0x5ec4, 0);
          }
          RT.scheduleDecision(m, p, 8, 1);
          esi = ebx;
          at = 0x948949; continue;
        // 00948bcd (0x387): energy; with no foul pending, the ball player
        // (or, none, +0x906's man: from 0xdb one with +0x8a6 1, else
        // +0x906 cleared) gets keeperClears from 0xdb; the catch that
        // mattered is morale, then morale by where he is (0xa0e18 / 14 /
        // 10) and 0x21f7 (his, with the man) or 0x21f8 (the man's, with
        // him). To the spot (1), a short restart, a decision in 2 ticks.
        case 0x948bcd: {
          Mv.spendEnergy(m, p, m.i32(mt() + 0xa0efc));
          if (m.u32(Mv.match78(m, p) + 0x88) !== 0) { at = 0x948d40; continue; }
          edi = mt();
          esi = m.u32(edi + 0x423f8);
          if (esi === 0) {
            const al = m.i8(p + 0x906);
            if (!(al > -1)) { at = 0x948d40; continue; }
            esi = m.u32((m.u32(p + 0x70) + 4 * al + 0x4cc) >>> 0);
            if (m.u16(edi + 6) >= 0xdb) {
              if (esi === 0) { at = 0x948d40; continue; }
              if (m.u8(esi + 0x8a6) !== 1) {
                m.w8(p + 0x906, 0xff);
                at = 0x948d40; continue;
              }
            }
            if (esi === 0) { at = 0x948d40; continue; }
          }
          if (m.u16(edi + 6) >= 0xdb) P.keeperClears(m, esi);
          let bl = 0;
          if (holderMark(esi)) {
            bl = 1;
            A.moraleChange(m, p, m.i32(mt() + 0xa0e1c));
          }
          ebx = (ebx & ~0xff) | bl;
          let v;
          if ((JC.inAttackedBoxHere(m, p) & 0xff) || (A.nearTeam52c(m, p, 0) & 0xff)) v = m.i32(mt() + 0xa0e18);
          else if ((A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) || (A.nearTeam52c(m, p, 1) & 0xff)) v = m.i32(mt() + 0xa0e14);
          else v = m.i32(mt() + 0xa0e10);
          A.moraleChange(m, p, v);
          if (bl) EV.pairEvent(m, p, 0x21f7, esi, 0, 0);
          else EV.pairEvent(m, esi, 0x21f8, p, 0, 0);
          at = 0x948d40; continue;
        }
        case 0x948d40:
          A.moveToSpot(m, p, 1);
          P.shortRestart(m, mt(), p, 0);
          RT.scheduleDecision(m, p, 2, 1);
          at = 0x948d5f; continue;
        // 00948d5f (0x3eb and after 0x387): the order kept.
        case 0x948d5f:
          esi = (p + 0x8bc) | 0;
          at = 0x948949; continue;
        // 00948d88 (0x3e9 / 0x3ea): the restart stamped and set (+0x8d0);
        // with the height over a draw of 20, +0x6dc over a draw of 1000
        // plus 100 and a +0xba4 roll of 0, the target moves by -10..10 each
        // way (on the pitch). The run there, the next decision at 16 ticks
        // (not after his +0x34 nor past the ball's end tick), the order
        // kept, the marks (+0x34, +0x8d0); the function returns.
        case 0x948d88: {
          A.stampRestart(m, mt(), p);
          A.setRestart(m, mt(), m.i32(p + 0x8d0), p);
          if (m.i32(mt() + 0x6d8) > roll(m, p, 0x14) &&
              m.i32(mt() + 0x6dc) > ((roll(m, p, 0x3e8) + 0x64) | 0) &&
              A.roll(m, p, 0xba4, 10) === 0) {
            let x = (m.i32(p + 0x8bc) + R.randRangeLogged(m, p, -0xa, 0xa)) | 0;
            m.w32(p + 0x8bc, x);
            if (x < 0) x = 0;
            else if (x > m.i32(p + 0x7c)) x = m.i32(p + 0x7c);
            m.w32(p + 0x8bc, x);
            let y = (m.i32(p + 0x8c0) + R.randRangeLogged(m, p, -0xa, 0xa)) | 0;
            m.w32(p + 0x8c0, y);
            if (y < 0) y = 0;
            else if (y > m.i32(p + 0x78)) y = m.i32(p + 0x78);
            m.w32(p + 0x8c0, y);
          }
          // 00948e40
          PA.runTo(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0), m.i32(p + 0x8c4), m.i32(p + 0x8d8));
          const g = mt();
          const soon = (m.i32(g + 0xb0) + 0x10) | 0;
          const own = m.i32(p + 0x34);
          edi = soon < own ? soon : own;
          const end = (m.i32(m.u32(g + 0x68) + 0x10) - 1) | 0;
          m.w32(p + 0x9c8, end < edi ? end : edi);
          m.w8(p + 0x9cc, 1);
          for (let k = 0; k < 0x28; k += 4) m.w32(p + 0x8e4 + k, m.i32(p + 0x8bc + k));
          A.setMarks(m, p, m.i32(p + 0x34), m.i32(p + 0x8d0));
          return 0;
        }
        // 00948ec9 (0x3e8): the run to the target, the next decision at
        // +0x8d0, +0x9bc from +0x8c8, the order kept.
        case 0x948ec9:
          PA.runTo(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0), m.i32(p + 0x8c4), m.i32(p + 0x8d8));
          m.w32(p + 0x9c8, m.i32(p + 0x8d0));
          m.w8(p + 0x9cc, 1);
          m.w32(p + 0x9bc, m.i32(p + 0x8c8));
          esi = (p + 0x8bc) | 0;
          at = 0x948949; continue;
        // 00948f97 / 0094905c (the runs): the next decision in 8 plus a
        // draw of half MATCH+0xc8 ticks (0x948f97) or in MATCH+0xc8; within
        // 20 of the target (from his +0x38 / +0x3c) on the same order
        // (+0x8cc, and for 0x948f97 +0x8d8 and +0x8c4 not over +0x8ec plus
        // 20 as well) the function returns; else the run there and the
        // order kept.
        case 0x948f97:
        case 0x94905c: {
          const walk = at === 0x948f97;
          let n;
          if (walk) {
            n = (roll(m, p, div(m.i32(mt() + 0xc8), 2)) + 8) | 0;
            m.w32(TEMP_B, n);
          } else n = m.i32(mt() + 0xc8);
          m.w32(p + 0x9c8, (m.i32(mt() + 0xb0) + n) | 0);
          m.w8(p + 0x9cc, 1);
          let dx = (m.i32(p + 0x8bc) - m.i32(p + 0x38)) | 0;
          m.w32(DEBUG, dx);
          dx = dx > 0 ? dx : -dx | 0;
          let dy = (m.i32(p + 0x8c0) - m.i32(p + 0x3c)) | 0;
          m.w32(DEBUG, dy);
          dy = dy > 0 ? dy : -dy | 0;
          esi = (p + 0x8bc) | 0;
          if (((dx + dy) | 0) < 0x14 && m.i32(p + 0x8cc) === m.i32(p + 0x8f4) &&
              (!walk || (m.i32(p + 0x8d8) === m.i32(p + 0x900) &&
                !(m.i32(p + 0x8c4) > ((m.i32(p + 0x8ec) + 0x14) | 0))))) { at = 0x949212; continue; }
          PA.runTo(m, p, m.i32(esi), m.i32(p + 0x8c0), m.i32(p + 0x8c4), m.i32(p + 0x8d8));
          at = 0x948949; continue;
        }
        // 00949109 (0xd0 / 0xd1 / 0x7d0): energy; holding the ball (+0x8a1)
        // he puts it at his feet and plays it to +0x8bc (speed his +0x54,
        // 50 at least, kind 0x96, esi -1 for the rest), the holder cleared,
        // MATCH+0x42680 0; else with a ball player a decision in 40 ticks.
        // The ball's next bounce to MATCH+0xd0; a decision in a draw of 8
        // ticks for 0x7d0, else 40; the order kept.
        case 0x949109:
          Mv.spendEnergy(m, p, m.i32(mt() + 0xa0f04));
          if (m.u8(p + 0x8a1) !== 0) {
            A.setCoordsToBallPlayer(m, m.u32(mt() + 0x68), m.i32(mt() + 0x6d8), 0);
            let sp = m.i32(p + 0x54);
            if (!(sp > 0x32)) sp = 0x32;
            B.plotPath(m, m.u32(mt() + 0x68), m.i32(p + 0x8bc), m.i32(p + 0x8c0), 0, sp, esi, 0, 0x96, 0, esi, 0, esi);
            A.clearHolder(m, mt());
            m.w32(mt() + 0x42680, 0);
          } else if (m.u32(mt() + 0x423f8) !== 0) {
            RT.scheduleDecision(m, p, 0x28, 3);
            at = 0x9437f9; continue;
          }
          // 00949188
          m.w32(mt() + 0xd0, B.nextBounceTick(m, m.u32(mt() + 0x68)));
          if (m.i32(p + 0x8cc) === 0x7d0) RT.scheduleDecision(m, p, roll(m, p, 8), 3);
          else RT.scheduleDecision(m, p, 0x28, 3);
          at = 0x9437f9; continue;
        // 00948949: the ten dwords at esi kept (+0x8e4); the function returns.
        case 0x948949:
          for (let k = 0; k < 0x28; k += 4) m.w32(p + 0x8e4 + k, m.i32((esi + k) | 0));
          return 0;
        // A decision in 2, 3 or 4 ticks, the order kept (00947cca, 00948521,
        // 0094448e); 0094811c keeps the order and returns.
        case 0x947cca:
          RT.scheduleDecision(m, p, 2, 1);
          at = 0x94811c; continue;
        case 0x948521:
          RT.scheduleDecision(m, p, 3, 1);
          at = 0x94811c; continue;
        case 0x94448e:
          RT.scheduleDecision(m, p, 4, 1);
          at = 0x94811c; continue;
        // 009483e4: the next decision next tick, the order kept.
        case 0x9483e4:
          m.w32(p + 0x9c8, (m.i32(mt() + 0xb0) + 1) | 0);
          m.w8(p + 0x9cc, 1);
          at = 0x94811c; continue;
        case 0x94811c:
          copyOrder();
          return 0;
        case 0x943244:
          eax = ecx;
          at = 0x943246; continue;
        // 00943246: the next decision at eax, the ten dwords at esi kept
        // (+0x8e4), the marks from +0x34 / +0x8d0; the function returns.
        case 0x943246:
          m.w32(p + 0x9c8, eax);
          m.w8(p + 0x9cc, 1);
          for (let k = 0; k < 0x28; k += 4) m.w32(p + 0x8e4 + k, m.i32((esi + k) | 0));
          A.setMarks(m, p, m.i32(p + 0x34), m.i32(p + 0x8d0));
          return 0;
        // 009437e6: a fall (the fumble draw in esi), the order kept.
        case 0x9437e6:
          fall(esi, m.i32(p + 0x8cc));
          at = 0x9437f9; continue;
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
        case 0x948461:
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
