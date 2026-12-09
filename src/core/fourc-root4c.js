// 0094a690 (4.1.0 00939d40) MATCH_PLAYER: what a player does about the ball
// this tick (P3-C3, the second 4c root, 52,974 bytes). Ported from
// cm0304.exe 4.1.5 (the target, plan D3) label by label: each jump target
// of the original is a case of the run loop, written as `at = 0x...;
// continue;` so tools/match-oracle/groups_p3c3.py can read the frontier
// (jump targets without a case) from this file.
//
// The frame is 0x60 bytes of locals under four saved registers. The port
// keeps them in a byte image (`F`) addressed as the original addresses
// them from esp once esi and edi are pushed (0 = saved edi, 0x10 the
// lowest local, 0x70 the return address). The prologue stores some locals
// before those two pushes; their offsets here are already moved by 8.
//
// Probe cases (test harness only) pass (PROBE, dump): with FRONTIER in the
// dump's first dword the port runs to the first label without a case and
// writes the frame bytes it set (0x10..0x6f) to dump + offset and the
// label to dump + 0x80, as the generator's hook does with the original.
// Without a probe a missing label throws NotPorted, which the shadow
// counts as uncovered.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const R = node ? require('./random.js') : root.CMRandom;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const AP = node ? require('./act-player.js') : root.CMActPlayer;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const B = node ? require('./ball.js') : root.CMBall;
  const G = node ? require('./geometry.js') : root.CMGeometry;
  const Q = node ? require('./query.js') : root.CMQuery;
  const PT = node ? require('./position-target.js') : root.CMPositionTarget;
  const KH = node ? require('./kick-helpers.js') : root.CMKickHelpers;
  const H = node ? require('./fourc-helpers.js') : root.CMFourCHelpers;
  const GT = node ? require('./fourc-gates.js') : root.CMFourCGates;
  const FM = node ? require('./fourd-more.js') : root.CMFourDMore;
  const CY = node ? require('./fourc-cycle.js') : root.CMFourCCycle;
  const DL = node ? require('./fourd-leaves.js') : root.CMFourDLeaves;
  const CHASE_DUMP = 0x90;  // where a probe case's chase_ball stop is noted
  const L4 = node ? require('./fourc-leaves.js') : root.CMFourCLeaves;
  const S = node ? require('./shared-leaves.js') : root.CMSharedLeaves;
  const RT = node ? require('./run-target.js') : root.CMRunTarget;
  const IP = node ? require('./intercept-point.js') : root.CMInterceptPoint;
  const KP = node ? require('./kick-plan.js') : root.CMKickPlan;
  const CH = node ? require('./fourd-root.js') : root.CMFourDRoot;
  const FD = node ? require('./feet-distance.js') : root.CMFeetDistance;
  const SL = S;
  const QC = node ? require('./cached.js') : root.CMCached;
  const FR = node ? require('./fourc-root.js') : root.CMFourCRoot;
  const BN = node ? require('./ball-nearest.js') : root.CMBallNearest;
  const JC = node ? require('./challenge.js') : root.CMChallenge;
  const EV = node ? require('./events.js') : root.CMEvents;
  const OC = node ? require('./open-cell.js') : root.CMOpenCell;
  const { div } = node ? require('./cint.js') : root.CInt;

  const DEBUG = 0x00ea5a8c;   // the original's abs() scratch global
  // Doubles the original loads at 0094cf1e..0094cf31 (read from memory as
  // it does): a factor by the toucher's world flag, times a scale.
  const F_FLAGGED = 0x00ab5ed8, F_PLAIN = 0x00beda50, F_SCALE = 0x00adb7d8;
  const TEMP_A = 0x00dbf118;  // scratch globals the engine leaves draws in
  const TEMP_B = 0x00dbf11c;
  const FEET = 0x00dbf120;    // ball-at-feet offsets: (x, y) at +0, +4 of 0x3c bytes per degree
  const FBASE = 0x0e200000;   // where callees given a local's address see the frame
  const SIZE = 0x7c;
  const i16 = v => (v << 16) >> 16;
  const absd = (m, v) => { m.w32(DEBUG, v | 0); return v > 0 ? v | 0 : -v | 0; };
  const roll = (m, p, off, add) => R.randLogged(m, p, (m.i32(p + off) + add) | 0);
  const LATE3 = v => v === 0x1c4 || v === 0x19e || v === 0x19f;
  const LATE5 = v => LATE3(v) || v === 0x190 || v === 0x191;
  const LATE6 = v => LATE3(v) || v === 0x190 || v === 0x191 || v === 0x196;
  // the marking orders (0x198, 0x19a, 0x1a0..0x1a3, 0x1a6)
  const SET7 = v => v === 0x198 || v === 0x1a2 || v === 0x1a6 || v === 0x1a3 || v === 0x19a || v === 0x1a0 || v === 0x1a1;

  class Frame {
    constructor() { this.b = new DataView(new ArrayBuffer(SIZE)); this.seen = new Uint8Array(SIZE); }
    w32(o, v) { this.b.setInt32(o, v | 0, true); this.seen.fill(1, o, o + 4); }
    w8(o, v) { this.b.setUint8(o, v & 0xff); this.seen[o] = 1; }
    i32(o) { return this.b.getInt32(o, true); }
    u8(o) { return this.b.getUint8(o); }
  }

  // Memory as callees see it: the frame at FBASE (callees that get the
  // address of a local), the rest the match memory.
  function frameMem(m, F) {
    const fm = Object.create(m);
    const own = (a, n) => { const o = ((a >>> 0) - FBASE) >>> 0; return o + n <= SIZE ? o : -1; };
    fm.u8 = a => { const o = own(a, 1); return o < 0 ? m.u8(a) : F.u8(o); };
    fm.i8 = a => { const o = own(a, 1); return o < 0 ? m.i8(a) : F.b.getInt8(o); };
    fm.u16 = a => { const o = own(a, 2); return o < 0 ? m.u16(a) : F.b.getUint16(o, true); };
    fm.i16 = a => { const o = own(a, 2); return o < 0 ? m.i16(a) : F.b.getInt16(o, true); };
    fm.u32 = a => { const o = own(a, 4); return o < 0 ? m.u32(a) : F.b.getUint32(o, true); };
    fm.i32 = a => { const o = own(a, 4); return o < 0 ? m.i32(a) : F.i32(o); };
    fm.w8 = (a, v) => { const o = own(a, 1); if (o < 0) m.w8(a, v); else F.w8(o, v); };
    fm.w16 = (a, v) => { const o = own(a, 2); if (o < 0) m.w16(a, v); else { F.b.setUint16(o, v & 0xffff, true); F.seen.fill(1, o, o + 2); } };
    fm.w32 = (a, v) => { const o = own(a, 4); if (o < 0) m.w32(a, v); else F.w32(o, v); };
    return fm;
  }

  class NotPorted extends Error {
    constructor(at) { super(`0094a690: label ${at.toString(16)} not ported`); this.at = at; }
  }

  function frontierStop(m, F, dump, at) {
    for (let o = 0x10; o < 0x70; o++) if (F.seen[o]) m.w8((dump + o) >>> 0, F.u8(o));
    m.w32((dump + 0x80) >>> 0, at);
  }

  // The whole function (thiscall, no arguments; `dump` only in probe cases).
  function root4c(m, p, dump) {
    const F = new Frame();
    const front = !!dump;   // the dump is always a frontier probe (not read: see readcheck)
    const at = run(m, p, F, dump);
    if (at === 0) return 0;
    if (front) { frontierStop(m, F, dump, at); return 0; }
    throw new NotPorted(at);
  }

  // The code as a loop over labels (original addresses); a label without a
  // case is not ported yet: run returns it (0 when the function returned).
  function run(m, p, F, dump) {
    // 00932250 (chase_ball, fourc-cycle.js). In a probe case its own stop
    // at the call of 00921510 writes to dump + CHASE_DUMP.
    const chase = () => CY.chaseBall(m, p, dump ? { dump: (dump + CHASE_DUMP) >>> 0 } : undefined);
    const mt = () => m.u32(p + 0x68);
    const ball = () => m.u32(mt() + 0x68);
    const team = () => m.u32(p + 0x6c);
    const fl = () => m.u8(p + 0x5b) !== 0;
    const ver = () => m.u16(mt() + 6);
    // 0094aa80..: the target point for the ball's spot +0x30/+0x34 (kick
    // flag +0xaa7) into +0x8bc/+0x8c0, y kept 0xb4 inside the attacked
    // end; with the F+0x24 draw kept within 0x3c of the team's line.
    const lineTarget = () => {
      const b = ball();
      PT.positionTarget(m, p, m.i32(b + 0x30), m.i32(b + 0x34), p + 0x8bc, p + 0x8c0, m.u8(p + 0xaa7), 0);
    };
    const clampEnd = () => {
      let y = m.i32(p + 0x8c0);
      if (fl()) { if (!(y > 0xb4)) y = 0xb4; } else {
        const lim = (m.i32(p + 0x78) - 0xb4) | 0;
        if (y >= lim) y = lim;
      }
      m.w32(p + 0x8c0, y);
    };
    const clampLine = () => {
      if (F.i32(0x24) === 0) return;
      const c = m.i32(team() + 0x578);
      let y = m.i32(p + 0x8c0);
      if (y < ((c - 0x3c) | 0)) y = (c - 0x3c) | 0;
      else if (y > ((c + 0x3c) | 0)) y = (c + 0x3c) | 0;
      m.w32(p + 0x8c0, y);
    };
    // y +0x8c0 at least 0x14 ahead of the player (towards the end +0x5b names).
    const ahead = () => {
      const y = m.i32(p + 0x8c0);
      return fl() ? !(y < ((m.i32(p + 0x4c) + 0x14) | 0)) : !(y > ((m.i32(p + 0x4c) - 0x14) | 0));
    };
    const fm = frameMem(m, F);
    // the ball-at-feet offset for heading h (its low word)
    const feetX = h => m.i32((FEET + Math.imul(i16(h), 0x3c)) >>> 0);
    const feetY = h => m.i32((FEET + 4 + Math.imul(i16(h), 0x3c)) >>> 0);
    // 0094b3cb / 0094cb39: stand off the point +0x8bc/+0x8c0 by the
    // ball-at-feet offset of the heading to it (of the new heading when
    // that turns by more than 0x14); F+0x1c, F+0x44, F+0x3c as the original.
    const standOff = () => {
      const h = KP.headingToFull(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0));
      F.w32(0x1c, h);
      const y0 = m.i32(p + 0x8c0), x0 = m.i32(p + 0x8bc);
      F.w32(0x44, h);
      F.w32(0x3c, y0);
      m.w32(p + 0x8bc, (x0 - feetX(h)) | 0);
      m.w32(p + 0x8c0, (m.i32(p + 0x8c0) - feetY(F.i32(0x1c))) | 0);
      const h2 = KP.headingToFull(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0));
      F.w32(0x1c, h2);
      if (i16(B.headingDifference(m, h2, F.i32(0x44))) > 0x14) {
        m.w32(p + 0x8bc, (x0 - feetX(F.i32(0x1c))) | 0);
        m.w32(p + 0x8c0, (F.i32(0x3c) - feetY(F.i32(0x1c))) | 0);
      }
    };
    // 008c6280 / 008c6300 / 008c6370 by the distance d (over 0x190 / 0xc8).
    const paceBy = d => (d > 0x190 ? Mv.paceA(m, p) : d > 0xc8 ? Mv.paceB(m, p) : Mv.paceC(m, p));
    // The ball at rest: to the spot +0x6d0/+0x6d4 less the ball-at-feet
    // offset of the heading to it, at pace +0x8ec (0x190).
    const toSpot = () => {
      const t = mt();
      const y1 = m.i32(t + 0x6d4), y0 = m.i32(p + 0x4c), x1 = m.i32(t + 0x6d0), x0 = m.i32(p + 0x48);
      const a = KP.angleFull(m, x0, y0, x1, y1);
      F.w32(0x1c, a);
      const fx = feetX(a);
      m.w32(p + 0x8bc, (m.i32(mt() + 0x6d0) - fx) | 0);
      m.w32(p + 0x8c0, (m.i32(mt() + 0x6d4) - feetY(F.i32(0x1c))) | 0);
      m.w32(p + 0x8c4, m.i32(p + 0x8ec));
      m.w32(p + 0x8d8, 4);
      m.w32(p + 0x8cc, 0x190);
    };
    // 0094e593..: his man +0xac4 (from 0xc9) not winning the ball
    // (008fc2c0), not on it, on a late order: the tick he can make it
    // (manTick: +0x34, no earlier than MATCH+0x1ec with +0x8a2, the
    // claimer's +0x423e0 when he is the claimer, else his +0x9c8).
    const manLate = c => m.u16(mt() + 6) >= 0xc9 && !(A.winningBall(m, c) & 0xff) &&
      m.u8(c + 0x8a1) === 0 && LATE6(m.i32(c + 0x8f4));
    const manTick = c => {
      const t = mt();
      let a, e;
      if (m.u8(c + 0x8a2) !== 0) { a = m.i32(c + 0x34); e = m.i32(t + 0x1ec); }
      else if (c === m.u32(t + 0x423dc)) { a = m.i32(c + 0x34); e = m.i32(t + 0x423e0); }
      else { a = m.i32(c + 0x34); e = m.i32(c + 0x9c8); }
      return a > e ? a : e;
    };
    const OUT4 = { x: FBASE + 0x18, y: FBASE + 0x14, h: FBASE + 0x34, tag: FBASE + 0x30 };
    // With F+0x2c, a draw on +0xbdc * +0xbb4 * +0xbac less 20 times the
    // +0xc60 byte 0x19 under the 0xc8 draw in TEMP_A: the spin offset.
    const spun = () => {
      if (F.i32(0x2c) === 0) return false;
      const r = R.randLogged(m, p, Math.imul(Math.imul(m.i32(p + 0xbdc), m.i32(p + 0xbb4)), m.i32(p + 0xbac)));
      return ((r - m.u8(m.u32(p + 0xc60) + 0x19) * 20) | 0) < m.i32(TEMP_A);
    };
    const cap1e = () => { const v = m.i32(p + 0x64); return v < 0x1e ? v : 0x1e; };
    // 0094e5ee..0094e8ed (and 0094ee50..0094f0e3): meet his man +0xac4
    // where he is when he can make the ball (late order) or at tick + 8
    // (pushed on towards where he heads when due before tick + 4); with
    // F+0x24 kept 0..0x3c goal-side of him; the point the heading to our
    // end gives less the ball-at-feet (or spin) offset; paced by k over
    // a draw of 20; 0x1a6 with his +0x830, from the next tick.
    const meetMan = k => {
      const c = m.u32(p + 0xac4);
      if (manLate(c)) B.pointAt(fm, ball(), manTick(c), OUT4);
      else {
        S.positionNoByte(fm, c, FBASE + 0x18, FBASE + 0x14, FBASE + 0x1c, FBASE + 0x30, FBASE + 0x4c,
          (m.i32(mt() + 0xb0) + 8) | 0);
        const now = m.i32(mt() + 0xb0);
        const c1 = m.u32(p + 0xac4);
        const a = m.i32(c1 + 0x34);
        if (a < ((now + 4) | 0)) {
          let dt = (a - now) | 0;
          if (!(dt > 1)) dt = 1;
          const cx = m.i32(c1 + 0x48);
          F.w32(0x18, (div(Math.imul((F.i32(0x18) - cx) | 0, 8), (dt + dt) | 0) + cx) | 0);
          const c2 = m.u32(p + 0xac4);
          let dt2 = (m.i32(c2 + 0x34) - m.i32(mt() + 0xb0)) | 0;
          if (!(dt2 > 1)) dt2 = 1;
          const cy = m.i32(c2 + 0x4c);
          F.w32(0x14, (div(Math.imul((F.i32(0x14) - cy) | 0, 8), (dt2 + dt2) | 0) + cy) | 0);
        }
      }
      let y = F.i32(0x14);
      if (F.i32(0x24) !== 0) {
        const c1 = m.u32(p + 0xac4);
        if (fl()) {
          let v = (m.i32(p + 0x4c) - m.i32(c1 + 0x4c) + 0x50) | 0;
          v = v < 0 ? 0 : v > 0x3c ? 0x3c : v;
          m.w32(TEMP_B, v);
          const lim = (m.i32(m.u32(p + 0xac4) + 0x4c) - v) | 0;
          if (!(y < lim)) { y = lim; F.w32(0x14, y); }
        } else {
          let v = (m.i32(c1 + 0x4c) - m.i32(p + 0x4c) + 0x50) | 0;
          v = v < 0 ? 0 : v > 0x3c ? 0x3c : v;
          m.w32(TEMP_B, v);
          const lim = (v + m.i32(m.u32(p + 0xac4) + 0x4c)) | 0;
          if (!(y > lim)) { y = lim; F.w32(0x14, y); }
        }
      }
      const ey = Mv.endYUnflipped(m, p);
      F.w32(0x1c, KP.angleFull(m, F.i32(0x18), y, m.i32(p + 0x80), ey));
      m.w32(TEMP_A, R.randLogged(m, p, 0xc8));
      if (spun()) {
        m.w32(p + 0x8bc, (B.spinDriftX(m, F.i32(0x1c), cap1e()) + F.i32(0x18)) | 0);
        m.w32(p + 0x8c0, (B.spinDriftY(m, F.i32(0x1c), cap1e()) + F.i32(0x14)) | 0);
      } else {
        m.w32(p + 0x8bc, (feetX(F.i32(0x1c)) + F.i32(0x18)) | 0);
        m.w32(p + 0x8c0, (feetY(F.i32(0x1c)) + F.i32(0x14)) | 0);
      }
      const r = R.randLogged(m, p, 0x14);
      m.w32(TEMP_A, r);
      m.w32(p + 0x8c4, k > r ? Mv.paceA(m, p) : Mv.paceB(m, p));
      m.w32(p + 0x8d8, 4);
      m.w32(p + 0x8cc, 0x1a6);
      m.w8(p + 0x8de, m.u8(m.u32(p + 0xac4) + 0x830));
      m.w32(p + 0x8d0, (m.i32(mt() + 0xb0) + 1) | 0);
    };
    const spotExtrap = () => {
      B.pointAt(fm, ball(), tick, OUT4);
      const t = mt();
      const now = m.i32(t + 0xb0);
      const a = m.i32(m.u32(p + 0xac4) + 0x34);
      if (a >= ((now + 4) | 0)) { esi = F.i32(0x14); edi = F.i32(0x18); return false; }
      let dt = (a - now) | 0;
      if (!(dt > 1)) dt = 1;
      const sx = m.i32(t + 0x6d0);
      edi = F.i32(0x18);
      edi = (edi + div(Math.imul((edi - sx) | 0, 8), (dt + dt) | 0)) | 0;
      F.w32(0x18, edi);
      const t2 = mt();
      let dt2 = (m.i32(m.u32(p + 0xac4) + 0x34) - m.i32(t2 + 0xb0)) | 0;
      if (!(dt2 > 1)) dt2 = 1;
      esi = F.i32(0x14);
      // (0094f37e leaves the spot y in ebx; nothing reads it after)
      const sy = m.i32(t2 + 0x6d4);
      esi = (esi + div(Math.imul((esi - sy) | 0, 8), (dt2 + dt2) | 0)) | 0;
      F.w32(0x14, esi);
      const v = m.u16(mt() + 6);
      if (v < 0xcb) return false;
      if (edi >= 0 && !(edi > m.i32(p + 0x7c)) && esi >= 0 && !(esi > m.i32(p + 0x78))) return false;
      if (v < 0xdb) return true;
      const c = m.u32(p + 0xac4);
      if (!(A.winningBall(m, c) & 0xff) && m.u8(c + 0x8a1) === 0) return true;
      if (!H.runAllowed(m, p)) return true;
      if (edi < 0) { edi = 0; F.w32(0x18, edi); } else if (edi > m.i32(p + 0x7c)) { edi = m.i32(p + 0x7c); F.w32(0x18, edi); }
      if (esi < 0) { esi = 0; F.w32(0x14, esi); } else if (esi > m.i32(p + 0x78)) { esi = m.i32(p + 0x78); F.w32(0x14, esi); }
      return false;
    };
    // F+0x24: y (esi) brought 0..0x3c towards the ball spot y (TEMP_B).
    const towardSpot = () => {
      if (F.i32(0x24) === 0) return;
      let v;
      if (fl()) {
        v = (m.i32(p + 0x4c) - m.i32(mt() + 0x6d4) + 0x50) | 0;
        v = v < 0 ? 0 : v > 0x3c ? 0x3c : v;
        esi = (esi - v) | 0;
      } else {
        v = (m.i32(mt() + 0x6d4) - m.i32(p + 0x4c) + 0x50) | 0;
        v = v < 0 ? 0 : v > 0x3c ? 0x3c : v;
        esi = (esi + v) | 0;
      }
      F.w32(0x14, esi);
      m.w32(TEMP_B, v);
    };
    let edi = 0, tick = 0;  // live from 0094f218 / 0094f4ca into 0094f312 / 0094f604
    let ebx = 0;        // live across labels from 0094c30a (a flags word)
    let bl = 0;          // +0x9b8 as read at 0094d269, live into 0094d3b6
    let esi = 0, ecx = 0;  // the tick and MATCH, live from 0094c5d2 into 0094cc82
    // The match's grid of cells (+0x6e8 / +0x6ec wide, 18 a column, 0x68
    // bytes each): the tick into the cell's +0x74c (a cell just taken).
    const markCell = (x, y) => {
      const t = mt();
      const i = (Math.imul(div(x, m.i32(t + 0x6e8)), 18) + div(y, m.i32(t + 0x6ec))) | 0;
      m.w32((t + 0x74c + Math.imul(i, 0x68)) >>> 0, m.i32(t + 0xb0));
    };
    // 009520de / 00952264: with the line flag pressing someone (+0xaac in
    // ebx) on an action of the set or his +0xaa8, not his man +0xac4, and
    // that man pressed over 20.
    const pressOver20 = () => {
      if (!(A.flagWithLine(m, p, 0x882, 6) & 0xffff) || ebx === 0) return false;
      if (!(A.actionInSet(m.i32(p + 0x8f4)) & 0xff) && ebx !== m.u32(p + 0xaa8)) return false;
      const c = m.u32(p + 0xac4);
      if (ebx === c) return false;
      return (A.pressureField(m, c, 0x8b0, false) | 0) > 0x14;
    };
    // 0095212d / 009522b3 (the same code): his man +0xac4 beside the post
    // of a wing his bits name (+0x883 0xc, or +0x889 0xc without +0x890;
    // +0x882 / +0x888 0x180 the other post), or outside his own end box
    // with the 2 bit of +0x883 / +0x889, +0xac0 under 2 and the man less
    // than 0x96 to his left: out to him (00952524).
    const postsOut = () => {
      esi = m.u32(p + 0xac4);
      const post = side => (AP.besidePost(m, esi, m.i32(esi + 0x48), side) & 0xff) !== 0;
      if (post(1) && (m.u8(p + 0x883) & 0xc)) return true;
      if (post(1) && m.i32(p + 0x890) === 0 && (m.u8(p + 0x889) & 0xc)) return true;
      if (post(0) && (m.u16(p + 0x882) & 0x180)) return true;
      if (post(0) && m.i32(p + 0x890) === 0 && (m.u16(p + 0x888) & 0x180)) return true;
      const near = () => m.i32(esi + 0xac0) < 2 && ((m.i32(p + 0x48) - m.i32(esi + 0x48)) | 0) < 0x96;
      if ((AP.notInOwnEndBox(m, esi) & 0xff) && (m.u8(p + 0x883) & 2) && near()) return true;
      if ((AP.notInOwnEndBox(m, esi) & 0xff) && m.i32(p + 0x890) === 0 && (m.u8(p + 0x889) & 2) && near()) return true;
      return false;
    };
    let eax = 0;        // +0x8f4 from 00950759 into 0094cc1a
    let pushed = 0;     // an argument pushed before a jump to the call that takes it
    // ---- 0095399d..009573fd: the man he presses (+0xaac) -------------------
    // The original repeats these pieces (his man / not his man, the line
    // flag, the restart orders); each copy's own differences stay in its case.
    //
    // The tick to place him at: the ball's last tick (00958740) or his
    // +0x34, the later; where he is then (008c6af0) into F+0x28 / F+0x20.
    const lateTick = () => {
      const s34 = m.i32(m.u32(p + 0xaac) + 0x34);
      return (B.lastTick(m, ball()) | 0) > s34 ? B.lastTick(m, ball()) | 0 : s34;
    };
    const manPoint = t => S.positionNoByte(fm, m.u32(p + 0xaac), FBASE + 0x28, FBASE + 0x20, FBASE + 0x60,
      FBASE + 0x30, FBASE + 0x4c, t);
    // y (esi, F+0x20) drawn towards his own y when he is goal-side of it
    // (the +0xb9c draw: all the way), then with him near the far end kept
    // short of our y and of the spot / 0xb4 from the end.
    const manY = () => {
      const a = m.u32(p + 0xaac);
      esi = F.i32(0x20);
      const ay = m.i32(a + 0x4c);
      if (m.u8(a + 0x5b) !== 0) {
        if (ay > esi) {
          if (H.rollField(m, p, 0xb9c, 2) !== 0) esi = m.i32(m.u32(p + 0xaac) + 0x4c);
          else {
            const r = R.randLogged(m, p, (m.i32(m.u32(p + 0xaac) + 0x4c) - F.i32(0x20)) | 0);
            esi = (F.i32(0x20) + r) | 0;
          }
          F.w32(0x20, esi);
        }
        edi = m.i32(p + 0x4c);
        if (esi < edi && (A.nearFarEnd(m, m.u32(p + 0xaac), m.i32(m.u32(p + 0xaac) + 0x4c), 300) & 0xff)) {
          const sy = m.i32(mt() + 0x6d4), e = (m.i32(p + 0x78) - 0xb4) | 0;
          const hi = sy > e ? sy : e;
          const lim = edi < hi ? edi : hi;
          if (!(esi > lim)) { esi = lim; F.w32(0x20, esi); }
        }
      } else {
        if (ay < esi) {
          if (H.rollField(m, p, 0xb9c, 2) !== 0) esi = m.i32(m.u32(p + 0xaac) + 0x4c);
          else {
            const y = m.i32(m.u32(p + 0xaac) + 0x4c);
            const r = R.randLogged(m, p, (F.i32(0x20) - y) | 0);
            esi = (F.i32(0x20) - r) | 0;
          }
          F.w32(0x20, esi);
        }
        edi = m.i32(p + 0x4c);
        if (esi > edi && (A.nearFarEnd(m, m.u32(p + 0xaac), m.i32(m.u32(p + 0xaac) + 0x4c), 300) & 0xff)) {
          const sy = m.i32(mt() + 0x6d4);
          const lo = sy > 0xb4 ? 0xb4 : sy;
          const lim = edi > lo ? edi : lo;
          if (!(esi < lim)) { esi = lim; F.w32(0x20, esi); }
        }
      }
    };
    // ebx = F+0x28. On 0x199 F+0x24 at least 1; else without F+0x24 he
    // goes to the point itself (true) when it is in the attacked box or
    // without F+0x2c.
    const manPick = () => {
      ebx = F.i32(0x28);
      if (m.i32(p + 0x8f4) === 0x199 && !(F.i32(0x24) > 1)) { F.w32(0x24, 1); return false; }
      if (F.i32(0x24) !== 0) return false;
      return (G.inAttackedBox(m, p, ebx, esi) & 0xff) !== 0 || F.i32(0x2c) === 0;
    };
    // The share of 100 for his point (ebx, esi) against a goal-side one:
    // within 0xb4 of our goal 0x55 with our man of theirs at the crossing
    // point (else 0x5f); farther 0x5f (with the +0xba4 draw, more as he
    // faces our goal) less four times the pace he lacks with F+0x24.
    const manShare = () => {
      const x80 = m.i32(p + 0x80);
      const d = B.distanceBetween(ebx, esi, x80, Mv.endYUnflipped(m, p)) | 0;
      if (d < 0xb4) {
        const c = m.u32(p + 0xac4);
        return c !== 0 && m.u32(c + 0x6c) === m.u32(p + 0x70) && (KH.atCrossingPoint(m, c) & 0xff) ? 0x55 : 0x5f;
      }
      let v = 0x5f;
      if (A.roll(m, p, 0xba4, 10) !== 0) {
        const ey = Mv.endYUnflipped(m, p);
        const h = Mv.headingTo(m, m.u32(p + 0xaac), m.i32(p + 0x80), ey);
        const hd = i16(B.headingDifference(m, m.u16(m.u32(p + 0xaac) + 0x50), h));
        v = (div((0xb4 - hd) | 0, 40) + 0x5f) | 0;
      }
      const a = m.u32(p + 0xaac);
      const ps = m.i32(p + 0x348), as = m.i32(a + 0x348);
      if (ps < as && F.i32(0x24) !== 0) v = (v + Math.imul((ps - as) | 0, 4)) | 0;
      return v;
    };
    // Over 0x3c from him: 0xc - a fifth of the distance more.
    const shareNear = v => {
      const dd = S.distanceToPerson(m, p, m.u32(p + 0xaac), 1) | 0;
      return dd > 0x3c ? (v + 0xc - div(dd, 5)) | 0 : v;
    };
    // The other side's +0x570 with his point outside the attacked box and
    // a draw (F+0x24 or F+0x2c): 10 less.
    const shareBox = v => {
      ebx = m.u32(p + 0x70);
      if (m.u8(ebx + 0x570) !== 0 && !(G.inAttackedBox(m, p, F.i32(0x28), F.i32(0x20)) & 0xff) &&
          ((F.i32(0x24) + F.i32(0x2c)) | 0) !== 0) return (v - 0xa) | 0;
      return v;
    };
    // At least 0x5a for his man (008f6660) or our +0xaa8 with the +0xc68
    // 0x20000 bit, else at least 0x50.
    const shareFloor = v => {
      const a = m.u32(p + 0xaac);
      if (H.isMyMan(m, p, a) & 0xff) return v > 0x5a ? v : 0x5a;
      if (H.c68Bit20000(m, p) !== 0 && a === m.u32(p + 0xaa8)) return v > 0x5a ? v : 0x5a;
      return v > 0x50 ? v : 0x50;
    };
    // The goal-side x (F+0x3c the end y): between him and the goal middle
    // (half way when he is near the far end over 0x64 from it, else a
    // third), with `wide` over 1 the spin drift 0x28 towards the spot, else
    // the middle (with `cross` moved 0x28 to the spot's side for our man of
    // theirs at the crossing point).
    const manGoalX = (wide, cross) => {
      F.w32(0x3c, Mv.endYUnflipped(m, p));
      const a = m.u32(p + 0xaac);
      if (AP.notInOwnEndBox(m, a) & 0xff) {
        if ((A.nearFarEnd(m, a, m.i32(a + 0x4c), 300) & 0xff) &&
            absd(m, (m.i32(a + 0x4c) - Mv.endYFlipped(m, a)) | 0) > 0x64) {
          return div((m.i32(m.u32(p + 0xaac) + 0x48) + m.i32(p + 0x80)) | 0, 2);
        }
        const ax = m.i32(m.u32(p + 0xaac) + 0x48);
        return div((ax + m.i32(p + 0x80) * 2) | 0, 3);
      }
      if (wide > 1) {
        const t = mt();
        const sy = m.i32(t + 0x6d4), sx = m.i32(t + 0x6d0);
        ebx = m.i32(p + 0x80);
        return (B.spinDriftX(m, KP.angleFull(m, ebx, F.i32(0x3c), sx, sy), 0x28) + ebx) | 0;
      }
      if (!cross) return m.i32(p + 0x80);
      const c = m.u32(p + 0xac4);
      let x = m.i32(p + 0x80);
      if (c !== 0 && m.u32(c + 0x6c) === m.u32(p + 0x70) && (KH.atCrossingPoint(m, c) & 0xff)) {
        const sx = m.i32(mt() + 0x6d0);
        ebx = m.i32(p + 0x80);
        x = (x + (sx >= ebx ? 0x28 : -0x28)) | 0;
      }
      return x;
    };
    // The mix of his point and the goal-side one by `share` into +0x8bc /
    // +0x8c0 (returned).
    const manMix = (share, x) => {
      const ec = (0x64 - share) | 0;
      m.w32(p + 0x8bc, div((Math.imul(ec, x) + Math.imul(share, F.i32(0x28))) | 0, 100));
      const y = div((Math.imul(ec, F.i32(0x3c)) + Math.imul(share, F.i32(0x20))) | 0, 100);
      m.w32(p + 0x8c0, y);
      return y;
    };
    // Half way to the run target (009260a0 into F+0x28 / F+0x20).
    const halfway = () => {
      RT.targetPoint(fm, p, FBASE + 0x28, FBASE + 0x20, 0);
      m.w32(p + 0x8bc, (div(m.i32(p + 0x8bc), 2) + div(F.i32(0x28), 2)) | 0);
      m.w32(p + 0x8c0, (div(F.i32(0x20), 2) + div(m.i32(p + 0x8c0), 2)) | 0);
    };
    // y +0x8c0 kept k (0x3c, 0x78 without +0xc78 0x10000) behind the spot
    // (or the spot and the ball's +0x34 with the ball's 0x3f20 flag) and,
    // from 0xd5, ahead of the run target's y (F+0x5c, 009260a0 into F+0x6c
    // / F+0x5c), before 0xd5 within 0xc8 of the end.
    const clampD5 = () => {
      const k = (m.u32(p + 0xc78) & 0x10000) ? 0x3c : 0x78;
      const late = m.u16(mt() + 6) >= 0xd5;
      if (late) RT.targetPoint(fm, p, FBASE + 0x6c, FBASE + 0x5c, 0);
      const t = mt();
      const b = m.u32(t + 0x68);
      let y = m.i32(p + 0x8c0);
      if (fl()) {
        let e;
        if (Q.ballFlag3f20(m, b) & 0xff) {
          const sy = m.i32(t + 0x6d4), by = m.i32(b + 0x34);
          e = ((sy < by ? sy : by) - k) | 0;
        } else e = (m.i32(t + 0x6d4) - k) | 0;
        const c = late ? F.i32(0x5c) : 0xc8;
        const lim = e < c ? e : c;
        y = m.i32(p + 0x8c0);
        if (!(y > lim)) y = lim;
      } else {
        let e;
        if (Q.ballFlag3f20(m, b) & 0xff) {
          const sy = m.i32(t + 0x6d4), by = m.i32(b + 0x34);
          e = ((sy > by ? sy : by) + k) | 0;
        } else e = (m.i32(t + 0x6d4) + k) | 0;
        const c = late ? F.i32(0x5c) : (m.i32(p + 0x78) - 0xc8) | 0;
        const lim = e > c ? e : c;
        y = m.i32(p + 0x8c0);
        if (!(y < lim)) y = lim;
      }
      m.w32(p + 0x8c0, y);
    };
    // 00954408 / 0095620b: with the line flag, the man's x half way to
    // his +0x38 outside his own end box, or that point 0x12c or more from
    // the spot in x and farther from our middle than the spot (with
    // F+0x2c): he is dropped (true) beyond 0x78 of our run target, or (the
    // man he presses not us) pressed by someone pressed by him back, or
    // within 0x14 of him, or pressed over 0x14, with +0x9b8 over 1.
    const reachOut = () => {
      if (!(A.flagWithLine(m, p, 0x882, 6) & 0xffff)) return false;
      const c = m.u32(p + 0xaac);
      const hx = (div(m.i32(c + 0x48), 2) + div(m.i32(c + 0x38), 2)) | 0;
      if (!(AP.xNotInOwnEndBox(m, c, hx) & 0xff)) {
        if (absd(m, (hx - m.i32(mt() + 0x6d0)) | 0) < 0x12c) return false;
        const c1 = m.u32(p + 0xaac);
        const h1 = (div(m.i32(c1 + 0x48), 2) + div(m.i32(c1 + 0x38), 2)) | 0;
        const a = absd(m, (h1 - m.i32(p + 0x80)) | 0);
        const b = absd(m, (m.i32(mt() + 0x6d0) - m.i32(p + 0x80)) | 0);
        if (!(a > b) || F.i32(0x2c) === 0) return false;
      }
      {
        const a = m.u32(p + 0xaac);
        if ((H.targetDistance(m, p, m.i32(a + 0x48), m.i32(a + 0x4c)) | 0) > 0x78) return true;
      }
      if ((A.pressureField(m, m.u32(p + 0xaac), 0x8b4, false) >>> 0) === p) return false;
      const e = m.u32(p + 0xaac);
      const f = A.pressureField(m, e, 0x8b4, false) >>> 0;
      if ((A.pressureField(m, f, 0x8b4, false) >>> 0) !== e) {
        const g = A.pressureField(m, e, 0x8b4, false) >>> 0;
        if (!((S.distanceToPerson(m, m.u32(p + 0xaac), g, 1) | 0) < 0x14) &&
            !((A.pressureField(m, m.u32(p + 0xaac), 0x8b0, false) | 0) > 0x14)) return false;
      }
      return m.i8(m.u32(p + 0xaac) + 0x9b8) > 1;
    };
    // 00954570 / 00956344: he stays on the man a (true) when a is the
    // other side's +0x530 past his +0x84 with our +0x56c under 5, or we act
    // on him (the set, +0x906), or a restart order is pending; else only
    // with the other side's +0x570, a not near his own end, within 0xb4
    // of us (and in y).
    const stayOn = a => {
      if (a === m.u32(m.u32(p + 0x70) + 0x530) && (A.pastOf84(m, a, m.i32(a + 0x4c)) & 0xff) &&
          m.i32(team() + 0x56c) < 5) return true;
      if ((A.actionInSet(m.i32(p + 0x8f4)) & 0xff) && m.u8(p + 0x906) === m.u8(a + 0x830)) return true;
      if (m.i32(mt() + 0x5ec0) !== 0) {
        const v = m.i32(p + 0x8f4);
        if (v === 0x70e || v === 0x6aa || v === 0x5df || v === 0x51b || v === 0x457) return true;
      }
      if (m.u8(m.u32(p + 0x70) + 0x570) === 0) return false;
      if (A.nearOwnEnd(m, a, m.i32(a + 0x4c), 0x1c2) & 0xff) return false;
      if ((S.distanceToPerson(m, p, a, 1) | 0) > 0xb4) return false;
      return !(absd(m, (m.i32(m.u32(p + 0xaac) + 0x4c) - m.i32(p + 0x4c)) | 0) > 0xb4);
    };
    // 00954661 / 00956438 (without the line flag): the spot not short of
    // his +0x84 (without the 0x60 flag) nor near our end, no F+0x44 act on
    // him, and no other side's +0x570: false (drop him).
    const spotOn = () => {
      if (!(QC.hasFlag60(m, p) & 0xffff) && (A.shortOf84(m, p, m.i32(mt() + 0x6d4)) & 0xff)) return true;
      if (A.nearOwnEnd(m, p, m.i32(mt() + 0x6d4), 0x1c2) & 0xff) return true;
      if (F.i32(0x44) !== 0 && (A.actionInSet(m.i32(p + 0x8f4)) & 0xff) &&
          m.u8(p + 0x906) === m.u8(m.u32(p + 0xaac) + 0x830)) return true;
      return m.u8(m.u32(p + 0x70) + 0x570) !== 0;
    };
    // 009546fb / 009564c6: the offside judgement on him (008ca8c0 into
    // F+0x38): dropped (true) over 10 facing him within 0x4b, or over -10
    // with him 10 past our line.
    const offsideOut = () => {
      S.judgeOffside(fm, p, m.u32(p + 0xaac), FBASE + 0x38, 0);
      const a = m.u32(p + 0xaac);
      const f = A.facing(m, p, m.i32(a + 0x48), m.i32(a + 0x4c), 0x4b, 0) & 0xff;
      const g = F.i32(0x38);
      if (f && g > 0xa) return true;
      if (!(g > -0xa)) return false;
      if (fl()) return m.i32(m.u32(p + 0xaac) + 0x4c) < ((m.i32(team() + 0x578) - 0xa) | 0);
      return m.i32(m.u32(p + 0xaac) + 0x4c) > ((m.i32(team() + 0x578) + 0xa) | 0);
    };
    // 009547ee / 009565a1: dropped (true) when, his +0x3c near the far end
    // with F+0x24, he faces over 0x5a away from our goal (+0x58) without
    // the 0x60 flag or without our man near the far end; when his +0x38 is
    // over 0x78 from his x and ours; or with the spot's y and our middle in
    // the attacked box, the spot outside our end box, a man of ours, he
    // over 0xfa from his goal, outside the far box at +0x38 / +0x3c, with
    // the line flag.
    const turnedOut = () => {
      {
        const a = m.u32(p + 0xaac);
        if ((A.nearFarEnd(m, p, m.i32(a + 0x3c), 300) & 0xff) && F.i32(0x24) !== 0) {
          const x80 = m.i32(p + 0x80);
          const h = Mv.headingTo(m, a, x80, Mv.endYUnflipped(m, p));
          if (i16(B.headingDifference(m, m.u16(m.u32(p + 0xaac) + 0x58), h)) > 0x5a) {
            if (!(QC.hasFlag60(m, m.u32(p + 0xaac)) & 0xffff)) return true;
            const c = m.u32(p + 0xac4);
            if (c === 0 || !(A.nearFarEnd(m, c, m.i32(c + 0x4c), 300) & 0xff)) return true;
          }
        }
      }
      {
        const b = m.u32(p + 0xaac);
        if (absd(m, (m.i32(b + 0x38) - m.i32(b + 0x48)) | 0) > 0x78) {
          const b1 = m.u32(p + 0xaac);
          if (absd(m, (m.i32(b1 + 0x38) - m.i32(p + 0x48)) | 0) > 0x78) return true;
        }
      }
      const t = mt();
      const sy = m.i32(t + 0x6d4);
      if (!(G.inAttackedBox(m, p, m.i32(p + 0x80), sy) & 0xff)) return false;
      if (!(AP.xNotInOwnEndBox(m, p, m.i32(t + 0x6d0)) & 0xff)) return false;
      if (m.u32(p + 0xac4) === 0) return false;
      if (!((A.toGoal(m, m.u32(p + 0xaac), false) | 0) > 0xfa)) return false;
      const a2 = m.u32(p + 0xaac);
      if (A.farBox(m, a2, m.i32(a2 + 0x38), m.i32(a2 + 0x3c), 0xb4, 0xdc) & 0xff) return false;
      return (A.flag882Any(m, p, 6) & 0xffff) !== 0;
    };
    // 00955235 / 00956d8f: our keeper k (F+0x6c) to the line (true):
    // without the kick flag, the spot near our end, k out of his box, the
    // ball in our box, k over 0x64 nearer his goal than we are to ours, or
    // our man of theirs farther from his goal than we (under 0x96) are.
    const keeperGo = k => {
      if (m.u8(p + 0xaa7) !== 0) return false;
      if (!(A.nearOwnEnd(m, p, m.i32(mt() + 0x6d4), 0x1c2) & 0xff)) return false;
      const g = A.toGoal(m, p, true) | 0;
      if (S.ownBox(m, k, m.i32(k + 0x48), m.i32(k + 0x4c)) & 0xff) return false;
      if (!(Q.ballInBox(m, ball(), m.u32(p + 0x6c), true) & 0xff)) return false;
      if (((g - 0x64) | 0) < (A.toGoal(m, k, true) | 0)) return true;
      const c = m.u32(p + 0xac4);
      if (c === 0 || m.u32(c + 0x6c) !== m.u32(p + 0x70)) return false;
      return g < (A.toGoal(m, c, false) | 0) && g < 0x96;
    };
    // To the line in front of the keeper: x scaled 0x3c over the width
    // less 0x1e, y our end.
    const keeperLine = () => {
      m.w32(p + 0x8bc, (div(Math.imul(F.i32(0x28), 0x3c), m.i32(p + 0x7c)) + m.i32(p + 0x80) - 0x1e) | 0);
      m.w32(p + 0x8c0, Mv.endYUnflipped(m, p));
    };
    // 009552ff / 00956e48: the pace to the point F+0x28 / F+0x20: full
    // (008c6280) on the 0x400000 instruction with the kick flag, the other
    // side's +0x570 near the far end, the far box, the attacked box, with
    // the line flag nearer our goal than we are (F+0x3c), over 0x12c away,
    // or with F+0x2c past us and the other side's +0x530 with our +0x52c
    // within 0x32 of us in y; else 008c6300.
    const pickPace = () => {
      if ((A.managerInstruction(m, p, 0x400000, 0x2000000) & 0xff) && m.u8(p + 0xaa7) !== 0) return Mv.paceA(m, p);
      const y = F.i32(0x20);
      if (m.u8(team() + 0x570) !== 0 && (A.nearFarEnd(m, p, y, 0x1c2) & 0xff)) return Mv.paceA(m, p);
      const x = m.i32(p + 0x8bc);
      if (A.farBox(m, p, x, y, 0xb4, 0xdc) & 0xff) return Mv.paceA(m, p);
      if (G.inAttackedBox(m, p, x, y) & 0xff) return Mv.paceA(m, p);
      if ((A.flag882Any(m, p, 6) & 0xffff) && m.u8(p + 0xaa7) === 0 && F.i32(0x3c) !== 0) {
        const x80 = m.i32(p + 0x80);
        const d = B.distanceBetween(x, y, x80, Mv.endYUnflipped(m, p)) | 0;
        if (d < (A.toGoal(m, p, true) | 0)) return Mv.paceA(m, p);
      }
      if ((Mv.distanceTo(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0), 1) | 0) > 0x12c) return Mv.paceA(m, p);
      const k = m.u32(team() + 0x52c);
      if (absd(m, (m.i32(k + 0x4c) - m.i32(p + 0x4c)) | 0) < 0x32) {
        const yy = m.i32(p + 0x8c0);
        const past = fl()
          ? yy > m.i32(p + 0x4c) && yy > m.i32(m.u32(m.u32(p + 0x70) + 0x530) + 0x4c)
          : yy < m.i32(p + 0x4c) && yy < m.i32(m.u32(m.u32(p + 0x70) + 0x530) + 0x4c);
        if (past && F.i32(0x2c) !== 0) return Mv.paceA(m, p);
      }
      return Mv.paceB(m, p);
    };
    // 00955485 / 00956fce: the distance d to the point (F+0x44, returned):
    // the pace eased by d under 0xb4 with the kick flag (else under 0x78),
    // from 0xd1 at most two thirds of d, at least 0x32, at most full.
    const paceNear = () => {
      const d = Mv.distanceTo(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0), 1) | 0;
      F.w32(0x44, d);
      if (m.u8(p + 0xaa7) !== 0 && d < 0xb4) {
        const s = m.i32(p + 0x8c4);
        m.w32(p + 0x8c4, div((div(Math.imul(s, d), 180) + s) | 0, 2));
      } else if (d < 0x78) {
        const s = (m.i32(p + 0x8c4) << 1) | 0;
        m.w32(p + 0x8c4, div((div(Math.imul(s, d), 120) + s) | 0, 3));
      }
      if (m.u16(mt() + 6) >= 0xd1) {
        const e = div((d + d) | 0, 3);
        let v = m.i32(p + 0x8c4);
        if (v >= e) v = e;
        m.w32(p + 0x8c4, v);
        if (!(v > 0x32)) v = 0x32;
        m.w32(p + 0x8c4, v);
        const pa = Mv.paceA(m, p) | 0;
        const c = m.i32(p + 0x8c4);
        m.w32(p + 0x8c4, c >= pa ? pa : c);
      }
      return d;
    };
    // 009557ea / 00957235: order 0x192; with the +0xb94 draw and the point
    // past his +0x84, the margin to our line (008ccfc0, F+0x38) capped at
    // 0xc8 (0x64 with our +0x570, or our man of theirs outside his end box
    // near the far end), over -10: where the ball comes down from tick + 8
    // (F+0x18 / F+0x14, 009581a0) and the heading to the point (F+0x1c,
    // returned); the gap from the point to the line (or the ball, the
    // farther) plus 10 in TEMP_B, at most the larger of F+0x38 and F+0x44;
    // `pushed` the gap (0 under 0). null: to 00957562.
    const lineDrift = () => {
      m.w32(p + 0x8cc, 0x192);
      if (A.roll(m, p, 0xb94, 2) === 0) return null;
      if (!(A.pastOf84(m, p, m.i32(p + 0x8c0)) & 0xff)) return null;
      const g = H.lineMargin(m, p, m.u32(p + 0x6c), p + 0x8c0, 0) | 0;
      F.w32(0x38, g);
      let tight = m.u8(team() + 0x570) !== 0;
      if (!tight) {
        const c = m.u32(p + 0xac4);
        tight = c !== 0 && (AP.notInOwnEndBox(m, c) & 0xff) !== 0 &&
          (A.nearFarEnd(m, c, m.i32(c + 0x4c), 0x1c2) & 0xff) !== 0;
      }
      const cap = tight ? 0x64 : 0xc8;
      if (g >= cap) F.w32(0x38, cap);
      else if (!(g > -0xa)) return null;
      const t = mt();
      const now8 = (m.i32(t + 0xb0) + 8) | 0;
      const b = m.u32(t + 0x68);
      const e = m.i32(b + 8);
      B.pointAt(fm, b, now8 > e ? now8 : e, { x: FBASE + 0x18, y: FBASE + 0x14, h: FBASE + 0x34, tag: FBASE + 0x50 });
      const h = Mv.headingTo(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0));
      F.w32(0x1c, h);
      const line = m.i32(m.u32(p + 0x70) + 0x578);
      const f14 = F.i32(0x14);
      let v;
      if (fl()) v = (m.i32(p + 0x8c0) - (f14 > line ? f14 : line) + 0xa) | 0;
      else v = ((f14 >= line ? line : f14) - m.i32(p + 0x8c0) + 0xa) | 0;
      m.w32(TEMP_B, v);
      const f38 = F.i32(0x38), f44 = F.i32(0x44);
      const mx = f38 > f44 ? f38 : f44;
      if (!(v < mx)) { v = mx; m.w32(TEMP_B, v); }
      pushed = v < 0 ? 0 : v;
      return h;
    };
    let at = 0x94a690;
    for (;;) {
      switch (at) {
        // Prologue: the locals, the opponent +0xaa8 dropped unless on the
        // pitch (+0x8a6 1, 4 or 7), five draws on the player's figures.
        case 0x94a690: {
          for (const o of [0x18, 0x14, 0x34, 0x54, 0x58, 0x28, 0x20, 0x38, 0x50, 0x30, 0x4c, 0x60, 0x1c]) F.w32(o, 0);
          F.w32(0x6c, m.u32((mt() + 0x423e8 + 4 * m.i8(p + 0x74)) >>> 0));
          F.w8(0x13, m.u8(team() + 0x570));
          const q = m.u32(p + 0xaa8);
          F.w32(0x48, 0);
          F.w32(0x68, -1);
          F.w32(0x5c, 0);
          F.w8(0x11, 0);
          F.w8(0x12, 0);
          if (q !== 0) {
            const s = m.u8(q + 0x8a6);
            if (s !== 1 && s !== 4 && s !== 7) m.w32(p + 0xaa8, 0);
          }
          F.w32(0x2c, roll(m, p, 0xb90, 5));
          F.w32(0x24, roll(m, p, 0xba4, 10));
          F.w32(0x40, roll(m, p, 0xb8c, 2));
          F.w32(0x3c, A.rollBac(m, p));
          F.w32(0x44, roll(m, p, 0xb9c, 2));
          // A ball in flight (+0x3f06) and still going (+8 past +0x3f20):
          // a player of the other side than the last kicker (+0x42420),
          // behind the other side's first man, may wait for it (+0x8cc
          // 0x1a4) after a draw on the closing distance.
          const t = mt(), b = m.u32(t + 0x68);
          if (m.u8(b + 0x3f06) === 0 || !(m.i32(b + 8) > m.i32(b + 0x3f20))) { at = 0x94a8f2; continue; }
          const v = m.u16(t + 6);
          if (v >= 0xd2) {
            const q2 = m.u32(p + 0xac4);
            if (q2 !== 0 && (A.winningBall(m, q2) & 0xff)) { at = 0x94a8f2; continue; }
          }
          if (L4.ballPastLine(m, p, m.u32(p + 0x70)) & 0xff) { at = 0x94a8f2; continue; }
          if (v >= 0xd2) {
            let d = (m.i32(b + 0x10) - m.i32(t + 0xb0)) | 0;
            if (d < 1) d = 1;
            if (div(m.i32(t + 0x6dc), d) < 0x14) { at = 0x94a8f2; continue; }
          }
          if (m.u32(m.u32(t + 0x42420) + 0x6c) === team()) { at = 0x94a8f2; continue; }
          const lst = A.teamList(m, m.u32((t + 0x88 + 4 * (m.u8(p + 0x74) === 0 ? 1 : 0)) >>> 0), 0);
          if (!(m.i32(lst + 0x64) > m.i32(p + 0x64))) { at = 0x94a8f2; continue; }
          const g = mt();
          if (m.i32(g + 0x1ec) === -1) {
            if (F.i32(0x2c) === 0) { at = 0x94a8b2; continue; }
            if (!LATE3(m.i32(p + 0x8f4))) { at = 0x94a8b2; continue; }
            const now8 = (m.i32(g + 0xb0) + 8) | 0;
            if (!(m.i32(m.u32(g + 0x68) + 0x10) > now8)) { at = 0x94a8b2; continue; }
            if (m.u32(g + 0x42408) === 0) { at = 0x94a8b2; continue; }
          }
          {
            const q3 = m.u32(g + 0x42408);
            if (q3 === 0) { at = 0x94a8f2; continue; }
            const e = (m.i32(m.u32(g + 0x68) + 0x10) + 2) | 0;
            if (m.i32(q3 + 0x34) < e) { at = 0x94a8f2; continue; }
            if (F.i32(0x2c) === 0) { at = 0x94a8f2; continue; }
          }
          at = 0x94a8b2; continue;
        }
        case 0x94a8b2: {
          m.w32(TEMP_A, R.randLogged(m, p, 10));
          if (m.i32(p + 0x64) < 0x32 && A.pressureField(m, p, 0x8b0, false) === 0 &&
              A.closingDistance(m, p) > m.i32(TEMP_A)) { at = 0x94a8f2; continue; }
          m.w32(p + 0x8cc, 0x1a4);
          return 0;
        }
        // The keeper of the player's side late in a restart (+0x8f4 one of
        // three, +0x8f8 at least his tick - 2) and both still slow: wait
        // (0x1ac). Else a loose ball still to come down is left alone.
        case 0x94a8f2: {
          const t = mt();
          const k = m.u32((t + 0x423e8 + 4 * m.i8(p + 0x74)) >>> 0);
          if (LATE3(m.i32(k + 0x8f4)) && m.i32(k + 0x8f8) >= ((m.i32(k + 0x34) - 2) | 0) &&
              m.i32(k + 0x64) < 0x32 && m.i32(p + 0x64) < 0x64) {
            m.w32(p + 0x8cc, 0x1ac);
            return 0;
          }
          if (m.u32(t + 0x423f8) === 0) {
            const e = (m.i32(t + 0xb0) + div(F.i32(0x40), 2) - 8) | 0;
            if (m.i32(m.u32(t + 0x68) + 4) >= e) { at = 0x94aebc; continue; }
          }
          if (m.u16(t + 6) >= 0xdc && LATE6(m.i32(p + 0x8f4))) { at = 0x94aebc; continue; }
          const b = m.u32(t + 0x68);
          if (!(m.i32(b + 8) > m.i32(b + 0x3f20))) { at = 0x94ace5; continue; }
          if (F.i32(0x24) === 0 && F.i32(0x2c) === 0) { at = 0x94ace5; continue; }
          const f = fl();
          if (G.inAttackedBox(m, p, m.i32(p + 0x80), (m.i32(b + 0x34) + (f ? -0x32 : 0x32)) | 0) & 0xff) { at = 0x94ace5; continue; }
          if (!(i16(B.headingDifference(m, m.i16(b + 0x3eec), f ? 0xb4 : 0)) > 0x64)) { at = 0x94ace5; continue; }
          if (!(Q.ballInLast30(m, ball(), team(), true) & 0xff)) { at = 0x94ab81; continue; }
          if (!(G.inAttackedBox(m, p, m.i32(p + 0x80), m.i32(p + 0x4c)) & 0xff)) { at = 0x94ab81; continue; }
          // A cross coming down in the box he attacks: run to the target
          // point, x a third of the way to the goal centre.
          lineTarget();
          m.w32(p + 0x8bc, div((m.i32(p + 0x80) + 2 * m.i32(p + 0x8bc)) | 0, 3));
          clampEnd();
          if (!ahead()) { at = 0x94aebc; continue; }
          at = 0x94ab0a; continue;
        }
        // Run (+0x8cc 0x1a9) at pace 008c6280; from version 0xd1 no faster
        // than two thirds of the distance, at least 0x32.
        case 0x94ab0a: {
          m.w32(p + 0x8c4, Mv.paceA(m, p));
          m.w32(p + 0x8d8, 0x10);
          m.w32(p + 0x8cc, 0x1a9);
          if (ver() < 0xd1) { at = 0x957562; continue; }
          at = 0x94ab3c; continue;
        }
        case 0x94ab3c: {
          const d = Mv.distanceTo(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0), 1);
          let v = div(Math.imul(d, 2), 3);
          const c = m.i32(p + 0x8c4);
          if (!(c >= v)) v = c;
          if (!(v > 0x32)) v = 0x32;
          m.w32(p + 0x8c4, v);
          at = 0x957562; continue;
        }
        // A ball deep in his own half (within 0x1c2 of his end): a defender
        // near his line (or with +0x882 & 6) runs back to the target point
        // when the ball is far from the line (0xc8, or 0x190 without the
        // +0xc78 bit).
        case 0x94ab81: {
          if (!(A.nearOwnEnd(m, p, m.i32(p + 0x4c), 0x1c2) & 0xff)) { at = 0x94aebc; continue; }
          if ((A.flag882Any(m, p, 6) & 0xffff) === 0) {
            if (absd(m, m.i32(team() + 0x578) - m.i32(p + 0x4c)) >= 0xc8) { at = 0x94aebc; continue; }
          }
          const d = absd(m, m.i32(team() + 0x578) - m.i32(ball() + 0x34));
          const lim = (m.u32(p + 0xc78) & 0x10000) ? 200 : 400;
          if (d <= lim) { at = 0x94aebc; continue; }
          lineTarget();
          clampEnd();
          clampLine();
          if (!ahead()) { at = 0x94aebc; continue; }
          at = 0x94ab0a; continue;
        }
        // Ahead of the line +0x84 with the +0xc78 bit and the F+0x40 draw:
        // a player not on an action of the set (008f5860) and with
        // +0x9ba, while nobody holds the ball with +0x8ad, follows the
        // opponent he watches (another side's man on +0x8a1 or winning
        // it) when the ball is far from his line.
        case 0x94ace5: {
          if (!(A.shortOf84(m, p, m.i32(p + 0x4c)) & 0xff)) { at = 0x94b04e; continue; }
          if (!(m.u32(p + 0xc78) & 0x10000)) { at = 0x94b04e; continue; }
          if (F.i32(0x40) === 0) { at = 0x94b04e; continue; }
          if (A.actionInSet(m.i32(p + 0x8f4)) & 0xff) { at = 0x94b04e; continue; }
          if (m.u8(p + 0x9ba) === 0) { at = 0x94b04e; continue; }
          if (KH.holderFlag8ad(m, mt()) & 0xff) { at = 0x94b04e; continue; }
          if (AP.watchTarget(m, p) === 0) { at = 0x94b04e; continue; }
          const q = m.u32(p + 0xac4);
          const tm = team();
          if (m.u32(q + 0x6c) === tm) { at = 0x94b04e; continue; }
          if (m.u8(q + 0x8a1) === 0 && !(A.winningBall(m, q) & 0xff)) { at = 0x94b04e; continue; }
          if ((A.flag882Any(m, p, 6) & 0xffff) === 0) {
            if (absd(m, m.i32(tm + 0x578) - m.i32(p + 0x4c)) >= 0xc8) { at = 0x94b04e; continue; }
          }
          {
            const b = ball();
            if (absd(m, m.i32(team() + 0x578) - m.i32(b + 0x34)) <= 0x12c) { at = 0x94b04e; continue; }
          }
          {
            const t = mt();
            PT.positionTarget(m, p, m.i32(t + 0x6d0), m.i32(t + 0x6d4), p + 0x8bc, p + 0x8c0, 0, 0);
          }
          let y;
          const c = m.i32(p + 0x8c0);
          if (fl()) {
            if (c >= m.i32(p + 0x4c)) {
              y = (m.i32(mt() + 0x6d4) - 0x64) | 0;
              if (!(c > y)) y = c;
            } else y = m.i32(p + 0x4c);
            if (!(y > 0xb4)) y = 0xb4;
          } else {
            y = (m.i32(mt() + 0x6d4) + 0x64) | 0;
            if (!(c < y)) {
              y = m.i32(p + 0x4c);
              if (!(c > y)) y = c;
            }
            const lim = (m.i32(p + 0x78) - 0xb4) | 0;
            if (y >= lim) y = lim;
          }
          m.w32(p + 0x8c0, y);
          clampLine();
          if (!ahead()) { at = 0x94aebc; continue; }
          at = 0x94ab0a; continue;
        }
        // With the ball-side flag +0xaa7 (and not +0x882 & 2, the F+0x24
        // draw, +0x9ba, someone to watch, short of +0x84): to the run
        // target (from 0xdc no further up than the ball's y +0x6d4), kept
        // within 0xb4 of himself, short of the other side's line +0x578 by
        // 0x64 and at least 0x3c ahead of him; else on to 0094aebc.
        case 0x94b04e: {
          if (m.u8(p + 0xaa7) === 0) { at = 0x94aebc; continue; }
          if (m.u8(p + 0x882) & 2) { at = 0x94aebc; continue; }
          if (F.i32(0x24) === 0) { at = 0x94aebc; continue; }
          if (m.u8(p + 0x9ba) === 0) { at = 0x94aebc; continue; }
          if (AP.watchTarget(m, p) === 0) { at = 0x94aebc; continue; }
          if (!(A.shortOf84(m, p, m.i32(p + 0x4c)) & 0xff)) { at = 0x94aebc; continue; }
          RT.targetPoint(m, p, p + 0x8bc, p + 0x8c0, 0);
          if (ver() >= 0xdc) {
            const f = fl();
            const e = m.i32(mt() + 0x6d4), c = m.i32(p + 0x8c0);
            m.w32(p + 0x8c0, f ? (c >= e ? e : c) : (c <= e ? e : c));
          }
          const f = fl();
          let y = m.i32(p + 0x8c0);
          if (f) {
            if (m.i32(p + 0x4c) >= ((y - 0x3c) | 0)) { at = 0x94aebc; continue; }
            if (y < m.i32(p + 0x4c)) y = m.i32(p + 0x4c);
            else {
              const e = (m.i32(mt() + 0x6d4) - 0x64) | 0;
              if (!(y <= e)) y = e;
            }
            if (!(y > 0xb4)) y = 0xb4;
          } else {
            const py = m.i32(p + 0x4c);
            if (py <= ((y + 0x3c) | 0)) { at = 0x94aebc; continue; }
            const e = (m.i32(mt() + 0x6d4) + 0x64) | 0;
            if (y < e) y = e;
            else if (y > py) y = py;
            const lim = (m.i32(p + 0x78) - 0xb4) | 0;
            if (y >= lim) y = lim;
          }
          {
            const py = m.i32(p + 0x4c);
            if (y < ((py - 0xb4) | 0)) y = (py - 0xb4) | 0;
            else if (y > ((py + 0xb4) | 0)) y = (py + 0xb4) | 0;
          }
          m.w32(p + 0x8c0, y);
          if (f) {
            if (y >= ((m.i32(m.u32(p + 0x70) + 0x578) - 0x64) | 0)) { at = 0x94aebc; continue; }
            if (y <= ((m.i32(p + 0x4c) + 0x3c) | 0)) { at = 0x94aebc; continue; }
          } else {
            if (y <= ((m.i32(m.u32(p + 0x70) + 0x578) + 0x64) | 0)) { at = 0x94aebc; continue; }
            if (y >= ((m.i32(p + 0x4c) - 0x3c) | 0)) { at = 0x94aebc; continue; }
          }
          at = 0x94ab0a; continue;
        }
        // Nothing yet: unless the MATCH stops play (+0x1f5), the last kicker
        // (+0x42420) with no man to watch, slow and not one of the other
        // two touches goes on to the run-on test; so does a player on a
        // restart order (0x384..0x387, 0x1f4..0x257) while the ball is in
        // flight. Everybody else goes to 0094b59f.
        case 0x94aebc: {
          const t = mt();
          if (m.u8(t + 0x1f5) === 0) {
            const last = m.u32(t + 0x42420) === p && m.u32(p + 0xac4) === 0 && m.i32(p + 0x64) < 0x64 &&
              m.u32(t + 0x42410) !== p && m.u32(t + 0x42414) !== p;
            if (!last) {
              const v = m.i32(p + 0x8f4);
              if (!((v >= 0x384 && v <= 0x387) || (v >= 0x1f4 && v < 0x258))) { at = 0x94b59f; continue; }
              const b = m.u32(t + 0x68);
              if (!(m.i32(b + 8) > m.i32(b + 0x3f20))) { at = 0x94b59f; continue; }
            }
          }
          at = 0x94af3b; continue;
        }
        // Running on to a ball (+0x8f4 0x1a7 / 0x1a8): while the ball is
        // high enough for him (+0x6d8 over a third of +0xbb0 + 0x13), his
        // meeting tick +0x8d0 still to come and before his +0x24, keep
        // going (0x1a8), or from the tick he meets it go to the ball's
        // point one tick later (0x1a7).
        case 0x94af3b: {
          const t = mt();
          const v = m.i32(p + 0x8f4);
          if (v !== 0x1a7 && v !== 0x1a8) { at = 0x94b35e; continue; }
          const sp = m.i32(p + 0x64);
          if (sp <= 0xf) {
            const lim = (div((m.i32(p + 0xbb0) + 2) | 0, 3) + 0x13) | 0;
            if (!(m.i32(t + 0x6d8) > lim)) { at = 0x94b35e; continue; }
          }
          if (sp === 0 && !(m.i32(t + 0x6d8) > S.bb0Third(m, p))) { at = 0x94b35e; continue; }
          const now = m.i32(t + 0xb0);
          if (m.i32(p + 0x8d0) < now) { at = 0x94b35e; continue; }
          const b = m.u32(t + 0x68);
          if (m.i32(b + 4) >= m.i32(p + 0x24)) { at = 0x94b35e; continue; }
          let e = m.i32(t + 0x1ec);
          if (e >= 0) {
            const c = m.i32(m.u32(t + 0x42408) + 0x34);
            if (!(e > c)) e = c;
            if (e < m.i32(p + 0x8d0)) { at = 0x94b35e; continue; }
          }
          const r = m.i32(p + 0x34);
          if (r > now) {
            if (((r - 1) | 0) > now) { at = 0x94b03f; continue; }
            const hd = B.headingDifference(m, m.u16(p + 0x58), m.u16(b + 0x3eec));
            if (!(sp > ((div(i16(hd), 6) + 0x32) | 0))) { at = 0x94b03f; continue; }
          }
          const n2 = m.i32(mt() + 0xb0), d0 = m.i32(p + 0x8d0);
          if (n2 > d0) { at = 0x94b25e; continue; }
          if (n2 !== d0) { at = 0x94b03f; continue; }
          if (sp > 0x14) { at = 0x94b25e; continue; }
          at = 0x94b03f; continue;
        }
        case 0x94b03f:
          m.w32(p + 0x8cc, 0x1a8);
          at = 0x957562; continue;
        case 0x94b25e: {
          const t = mt();
          m.w32(p + 0x8d0, (m.i32(t + 0xb0) + 1) | 0);
          B.pointAt(fm, m.u32(t + 0x68), (m.i32(t + 0xb0) + 1) | 0,
            { x: FBASE + 0x18, y: FBASE + 0x14, h: FBASE + 0x34, tag: FBASE + 0x50 });
          if (F.i32(0x34) < 0xf) {
            const a = KP.angleFull(m, m.i32(p + 0x48), m.i32(p + 0x4c), F.i32(0x18), F.i32(0x14));
            F.w32(0x1c, a);
            m.w32(p + 0x8bc, (F.i32(0x18) - feetX(a)) | 0);
            m.w32(p + 0x8c0, (F.i32(0x14) - feetY(F.i32(0x1c))) | 0);
            const h = KP.headingToFull(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0));
            F.w32(0x1c, h);
            if (i16(B.headingDifference(m, h, a)) > 0x14) {
              m.w32(p + 0x8bc, (F.i32(0x18) - feetX(F.i32(0x1c))) | 0);
              m.w32(p + 0x8c0, (F.i32(0x14) - feetY(F.i32(0x1c))) | 0);
            }
          }
          m.w32(p + 0x8c4, Mv.paceA(m, p));
          m.w32(p + 0x8d8, 0x10);
          m.w32(p + 0x8cc, 0x1a7);
          at = 0x957562; continue;
        }
        // A ball in the air he can meet (+0x9b8 at most 2, high enough when
        // slow, the F+0x40 draw): where and when (0090f900, flags 0x1a).
        case 0x94b35e: {
          if (m.i8(p + 0x9b8) > 2) { at = 0x94b59f; continue; }
          if (m.i32(p + 0x64) <= 0xf && !(m.i32(mt() + 0x6d8) > S.bb0Third(m, p))) { at = 0x94b59f; continue; }
          if (F.i32(0x40) === 0) { at = 0x94b59f; continue; }
          const r = IP.interceptPoint(fm, p, p + 0x8bc, p + 0x8c0, FBASE + 0x48, 0x1a);
          m.w32(p + 0x8d0, r);
          if (r <= -1) { at = 0x94b490; continue; }
          if (F.i32(0x48) >= 0xf) { at = 0x94b459; continue; }
          at = 0x94b3cb; continue;
        }
        // Met in good time (F+0x48 under 0xf): stand off the point by the
        // ball-at-feet offset of the heading to it, of the new heading when
        // that turns by more than 0x14.
        case 0x94b3cb:
          standOff();
          at = 0x94b459; continue;
        // Go to meet it: 0x1a7 while the MATCH stops play (+0x1f5), else 0x190.
        case 0x94b459:
          m.w32(p + 0x8c4, Mv.paceA(m, p));
          m.w32(p + 0x8d8, 0x10);
          m.w32(p + 0x8cc, m.u8(mt() + 0x1f5) !== 0 ? 0x1a7 : 0x190);
          at = 0x957562; continue;
        // No meeting point: the ball's point one tick on, when it is low
        // (under 0xf), less the ball-at-feet offset; the correction for a
        // turn starts again from the point 0090f900 left.
        case 0x94b490: {
          m.w32(p + 0x8d0, (m.i32(mt() + 0xb0) + 1) | 0);
          const t = mt();
          B.pointAt(fm, m.u32(t + 0x68), (m.i32(t + 0xb0) + 1) | 0,
            { x: FBASE + 0x18, y: FBASE + 0x14, h: FBASE + 0x34, tag: FBASE + 0x50 });
          if (F.i32(0x34) >= 0xf) { at = 0x94b59f; continue; }
          const a = KP.angleFull(m, m.i32(p + 0x48), m.i32(p + 0x4c), F.i32(0x18), F.i32(0x14));
          F.w32(0x1c, a);
          const y0 = m.i32(p + 0x8c0), x0 = m.i32(p + 0x8bc);
          F.w32(0x44, a);
          F.w32(0x3c, y0);
          m.w32(p + 0x8bc, (F.i32(0x18) - feetX(a)) | 0);
          m.w32(p + 0x8c0, (F.i32(0x14) - feetY(F.i32(0x1c))) | 0);
          const h = KP.headingToFull(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0));
          F.w32(0x1c, h);
          if (i16(B.headingDifference(m, h, F.i32(0x44))) > 0x14) {
            m.w32(p + 0x8bc, (x0 - feetX(F.i32(0x1c))) | 0);
            m.w32(p + 0x8c0, (F.i32(0x3c) - feetY(F.i32(0x1c))) | 0);
          }
          at = 0x94b459; continue;
        }
        // The man to watch is worked out again. Without a restart pending
        // (MATCH+0x5ec0) the marking target (0093dff0) follows; a ball in
        // flight that the other side's toucher +0x42408 is pressing him
        // over (008cd580), or that he is first to (+0x9b8 1, not too fast)
        // gives it a fresh pick.
        case 0x94b59f: {
          AP.watchTarget(m, p);
          const t = mt();
          if (m.u32(t + 0x5ec0) === 0) { at = 0x94bb7a; continue; }
          const b = m.u32(t + 0x68);
          if (m.i32(b + 8) > m.i32(b + 0x3f20)) {
            const q = m.u32(t + 0x42408);
            if ((q !== 0 && (A.pressureField(m, q, 0x8b4, false) >>> 0) === p) ||
                (m.i8(p + 0x9b8) === 1 && m.i32(p + 0x64) < 0xb4)) { pushed = 1; at = 0x94bb7b; continue; }
          }
          at = 0x94b5f5; continue;
        }
        case 0x94bb7a:
          pushed = 0;
          at = 0x94bb7b; continue;
        // The marking target (0093dff0, a fresh pick when pushed is 1) to
        // +0xaac. A ball in flight towards him (the other side's toucher
        // +0x42414 of his opponents' team, past their line, or a cross of
        // kind 0x69 / 0x6a / 0x72 outside his own box): a slow player
        // (+0x64 under 0x14) tries a challenge (0091cd80, 0x259 = none).
        case 0x94bb7b: {
          m.w32(p + 0xaac, H.markTarget(m, p, pushed));
          at = 0x94bb88; continue;
        }
        case 0x94bb88: {
          const t = mt(), b = m.u32(t + 0x68);
          if (!(m.i32(b + 8) > m.i32(b + 0x3f20))) { at = 0x94bcbb; continue; }
          const q = m.u32(t + 0x42414);
          if (!(q !== 0 && m.u32(q + 0x6c) === m.u32(p + 0x70))) {
            if (!(L4.ballPastLine(m, p, m.u32(p + 0x70)) & 0xff)) {
              const k = m.i32(b + 0x3f10);
              if (k !== 0x72 && k !== 0x69 && k !== 0x6a) { at = 0x94bcbb; continue; }
              if (!(AP.notInOwnEndBox(m, p) & 0xff)) { at = 0x94bcbb; continue; }
            }
          }
          if (m.i32(p + 0x64) < 0x14) {
            m.w32(p + 0x8d8, 0x10);
            const r = CH.chooseChallenge(m, p, p + 0x8c8);
            m.w32(p + 0x8cc, r);
            if (r !== 0x259 && r !== 0) { at = 0x957562; continue; }
          }
          // The ball low (+0x6d8 under 0x14) and far (+0x6dc over 300) on
          // its way down to him (a late-restart taker only past the line):
          // within 5 of the spot he takes it (0x2bc).
          const t2 = mt();
          if (m.i32(t2 + 0x6d8) >= 0x14) { at = 0x94bcbb; continue; }
          if (LATE5(m.i32(p + 0x8f4)) && !(L4.ballPastLine(m, p, m.u32(p + 0x70)) & 0xff)) { at = 0x94bcbb; continue; }
          if (!(Q.ballFlag3f20(m, m.u32(t2 + 0x68)) & 0xff)) { at = 0x94bcbb; continue; }
          if (!(m.i32(t2 + 0x6dc) > 0x12c)) { at = 0x94bcbb; continue; }
          m.w32(TEMP_B, 5);
          {
            const t3 = mt();
            if (Mv.distanceTo(m, p, m.i32(t3 + 0x6d0), m.i32(t3 + 0x6d4), 0) >= m.i32(TEMP_B)) { at = 0x94bcbb; continue; }
          }
          at = 0x94bca6; continue;
        }
        case 0x94bca6:
          m.w32(p + 0x8c8, 0);
          m.w32(p + 0x8cc, 0x2bc);
          at = 0x957562; continue;
        // A middling player (+0x64 10..40) under a low ball coming far
        // (+0x6dc over ten times +0x64), not on a late restart and not its
        // kicker: the ball's point a tick ago against his own then
        // (008c6af0); when it was low enough for him, take it (0x2bc) if he
        // was, or is half way, within a few (TEMP_B: 3..10 by draws).
        case 0x94bcbb: {
          const e = m.i32(p + 0x64);
          if (e < 0xa || e > 0x28) { at = 0x94bec5; continue; }
          const t = mt();
          if (m.i32(t + 0x6d8) >= 0x1e) { at = 0x94bec5; continue; }
          if (!(m.i32(t + 0x6dc) > Math.imul(e, 10))) { at = 0x94bec5; continue; }
          const b = m.u32(t + 0x68);
          if (!(Q.ballFlag3f20(m, b) & 0xff)) { at = 0x94bec5; continue; }
          if (LATE5(m.i32(p + 0x8f4))) { at = 0x94bec5; continue; }
          if (m.u32(t + 0x42420) === p) { at = 0x94bec5; continue; }
          B.pointAt(fm, b, (m.i32(t + 0xb0) - 1) | 0,
            { x: FBASE + 0x18, y: FBASE + 0x14, h: FBASE + 0x34, tag: FBASE + 0x50 });
          S.positionNoByte(fm, p, FBASE + 0x54, FBASE + 0x58, FBASE + 0x1c, FBASE + 0x30, FBASE + 0x4c,
            (m.i32(mt() + 0xb0) - 1) | 0);
          if (!(F.i32(0x34) < ((S.bb0Third(m, p) - 5) | 0))) { at = 0x94bec5; continue; }
          m.w32(TEMP_B, R.randLogged(m, p, 4));
          if (m.u8(p + 0xaa7) === 0) {
            m.w32(TEMP_A, R.randLogged(m, p, 0x14));
            const a = H.rollField(m, p, 0xbf0, 2);
            const c = m.i32(TEMP_A);
            if (a > c) m.w32(TEMP_B, 10);
            else m.w32(TEMP_B, F.i32(0x40) > div(c, 2) ? 5 : 3);
          }
          if (B.tableDistance(m, F.i32(0x54), F.i32(0x58), F.i32(0x18), F.i32(0x14)) < m.i32(TEMP_B)) { at = 0x94bca6; continue; }
          F.w32(0x18, div((m.i32(mt() + 0x6d0) + F.i32(0x18)) | 0, 2));
          F.w32(0x14, div((m.i32(mt() + 0x6d4) + F.i32(0x14)) | 0, 2));
          F.w32(0x34, div((m.i32(mt() + 0x6d8) + F.i32(0x34)) | 0, 2));
          F.w32(0x54, div((m.i32(p + 0x48) + F.i32(0x54)) | 0, 2));
          F.w32(0x58, div((m.i32(p + 0x4c) + F.i32(0x58)) | 0, 2));
          if (B.tableDistance(m, F.i32(0x54), F.i32(0x58), F.i32(0x18), F.i32(0x14)) < m.i32(TEMP_B)) { at = 0x94bca6; continue; }
          at = 0x94bec5; continue;
        }
        // Nobody on the ball (+0x423f8), and the ball high enough for a
        // slow player: a late-restart taker (0x1c4 / 0x19e / 0x19f) who
        // meets it later (+0x8d0) and before his +0x24 holds on (0x19f)
        // unless a team-mate claimed it first (+0x423dc, +0x423e0) or the
        // other side's toucher +0x42408 gets there sooner (0090f5c0).
        case 0x94bec5: {
          const t = mt();
          if (m.u32(t + 0x423f8) !== 0) { at = 0x94cdaa; continue; }
          const sp = m.i32(p + 0x64);
          if (sp <= 0xa && !(m.i32(t + 0x6d8) > S.bb0Third(m, p))) { at = 0x94cdaa; continue; }
          if (!LATE3(m.i32(p + 0x8f4))) { at = 0x94c017; continue; }
          if (sp < 0xa && !(m.i32(t + 0x6d8) > 0x14)) { at = 0x94c017; continue; }
          if (sp === 0 && !(m.i32(t + 0x6d8) > S.bb0Third(m, p))) { at = 0x94c017; continue; }
          const meet = m.i32(p + 0x8d0);
          if (meet <= m.i32(t + 0xb0)) { at = 0x94c017; continue; }
          if (m.i32(m.u32(t + 0x68) + 4) >= m.i32(p + 0x24)) { at = 0x94c017; continue; }
          const c = m.u32(t + 0x423dc);
          if (c !== 0 && c !== p && m.u32(c + 0x6c) === m.u32(p + 0x6c)) {
            const e = m.u32(c + 0xaac);
            if (e !== 0 && e !== m.u32(t + 0x42408)) {
              const a = m.i32(c + 0x8d0);
              if (a > meet || m.i32(c + 0x34) > a || F.i32(0x2c) <= 2) { at = 0x94bfb5; continue; }
            }
            const s2 = m.i32(t + 0x423e0);
            if (s2 > -1) {
              if (s2 >= m.i32(c + 0x34)) { at = 0x94c017; continue; }
              if (FD.feetDistance(m, c, s2) <= 0xa) { at = 0x94c017; continue; }
            }
          }
          at = 0x94bfb5; continue;
        }
        case 0x94bfb5: {
          const t = mt();
          const s1 = m.i32(t + 0x1ec);
          if (s1 >= 0) {
            const q = m.u32(t + 0x42408);
            const d = m.i32(q + 0x34);
            const e = s1 > d ? s1 : d;
            if (e < m.i32(p + 0x8d0) && d < ((s1 + 4) | 0)) {
              if (F.i32(0x40) <= 5) { at = 0x94c017; continue; }
              const a = FD.feetDistance(m, q, m.i32(mt() + 0x1ec));
              if (a < FD.feetDistance(m, p, s1)) { at = 0x94c017; continue; }
            }
          }
          m.w32(p + 0x8cc, 0x19f);
          at = 0x957562; continue;
        }
        // A late-restart taker who meets the ball now goes to 0094c5d2. So
        // do the others unless the other side's last kicker +0x42410 is
        // on a ball still going (with +0x14c for his own team), or the
        // ball is a cross (MATCH+0x118 0x69 / 0x6a / 0x72) near the far end.
        case 0x94c017: {
          if (LATE3(m.i32(p + 0x8f4)) && m.i32(p + 0x64) <= 0xa && m.i32(p + 0x8d0) === m.i32(mt() + 0xb0)) { at = 0x94c5d2; continue; }
          const t = mt();
          const k = m.u32(t + 0x42410);
          if (k !== 0 && m.i32(p + 0x64) <= 0x258 && (Q.ballFlag3f20(m, m.u32(t + 0x68)) & 0xff)) {
            const q = m.u32(t + 0x42408);
            if (!(q !== 0 && m.u32(q + 0x6c) === m.u32(p + 0x6c))) {
              if (m.u32(k + 0x6c) !== m.u32(p + 0x6c)) { at = 0x94c0bb; continue; }
              if (m.u32(t + 0x14c) === 0) { at = 0x94c0bb; continue; }
            }
          }
          const v = m.i32(t + 0x118);
          if (v !== 0x72 && v !== 0x69 && v !== 0x6a) { at = 0x94c5d2; continue; }
          if (!(A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) & 0xff)) { at = 0x94c5d2; continue; }
          at = 0x94c0bb; continue;
        }
        // Should he go for the ball (F+0x11 set, on to 0094c30a)? The
        // nearest of his side (008f7250); one close by (under 0xb4) turned
        // to it within 0x78; in the attacked box near the ball (or on a
        // cross) when it just bounced and no team-mate (+0x423dc) is
        // clearly better in the air (+0xbb0); the man he marks has it and
        // it is close; or, past 0x190 ticks of MATCH+0x128 with a line
        // order, close to it and nobody of his own side claiming it.
        case 0x94c0bb: {
          if (BN.nearestToBall(m, p) & 0xff) { at = 0x94c234; continue; }
          {
            const b = ball();
            if (Mv.distanceTo(m, p, m.i32(b + 0x3c), m.i32(b + 0x40), 1) < 0xb4) {
              const hd = B.headingDifference(m, m.u16(p + 0x50), m.i16(ball() + 0x3eec));
              if (i16(hd) > 0x78) { at = 0x94c234; continue; }
            }
          }
          {
            const k = m.i32(ball() + 0x3f10);
            if ((k === 0x75 || k === 0x76) && F.i32(0x2c) !== 0 && (H.flag882Mask(m, p, 0x700) & 0xffff) &&
                !(BN.nearestToBall(m, p) & 0xff)) { at = 0x94c5cd; continue; }
          }
          if (!(JC.inAttackedBoxHere(m, p) & 0xff)) { at = 0x94c206; continue; }
          {
            const t = mt();
            const v = m.i32(t + 0x118);
            if (v !== 0x6a && v !== 0x69 && v !== 0x72) {
              const b = m.u32(t + 0x68);
              const by = m.i32(b + 0x34), bx = m.i32(b + 0x30), x = m.i32(p + 0x80);
              if (B.distanceBetween(x, Mv.endYUnflipped(m, p), bx, by) >= 0xb4) { at = 0x94c206; continue; }
            }
          }
          {
            const t = mt();
            if (m.i32(m.u32(t + 0x68) + 4) === ((m.i32(t + 0xb0) - 1) | 0) && !(BN.nearestToBall(m, p) & 0xff) &&
                !(A.flagWithLine(m, p, 0x882, 6) & 0xffff) && !(m.i32(p + 0xbb0) > 0x14)) {
              if (!(JC.inAttackedBoxHere(m, p) & 0xff)) { at = 0x94c206; continue; }
              if (F.i32(0x40) === 0) { at = 0x94c206; continue; }
            }
          }
          {
            const c = m.u32(mt() + 0x423dc);
            if (c !== 0 && !(m.i32(p + 0xbb0) > ((m.i32(c + 0xbb0) - 3) | 0))) { at = 0x94c206; continue; }
          }
          F.w8(0x11, 1);
          at = 0x94c30a; continue;
        }
        case 0x94c206: {
          const a = m.u32(p + 0xaac);
          if (a !== 0 && m.u32(mt() + 0x42408) === a) {
            const b = ball();
            if (Mv.distanceTo(m, p, m.i32(b + 0x30), m.i32(b + 0x34), 1) < 0x78) { at = 0x94c234; continue; }
          }
          const t = mt();
          if (!(m.i32(t + 0x128) > 0x190)) { at = 0x94c384; continue; }
          if (!(A.flagWithLine(m, p, 0x882, 6) & 0xffff)) { at = 0x94c384; continue; }
          {
            const b = m.u32(t + 0x68);
            if (Mv.distanceTo(m, p, m.i32(b + 0x30), m.i32(b + 0x34), 1) >= 0xc8) { at = 0x94c384; continue; }
          }
          const t2 = mt();
          const c = m.u32(t2 + 0x423dc);
          if (c !== 0 && m.u32(c + 0x6c) !== m.u32(p + 0x70)) { at = 0x94c384; continue; }
          if (m.u16(t2 + 6) < 0xe0 || F.i32(0x2c) === 0) { at = 0x94c234; continue; }
          const q = m.u32(t2 + 0x42408);
          if (q === 0 || q === m.u32(p + 0xaac)) { at = 0x94c234; continue; }
          if (m.u32(q + 0xac0) === 0) {
            const b = m.u32(t2 + 0x68);
            if (!(AP.xNotInOwnEndBox(m, p, m.i32(b + 0x30)) & 0xff)) { at = 0x94c234; continue; }
          }
          if (Mv.flag882(m, q) & 0xffff) { at = 0x94c234; continue; }
          at = 0x94c2f3; continue;
        }
        // F+0x11 from 008f7250 (only its al counts); without it on to 0094c5d2.
        case 0x94c2f3:
          F.w8(0x11, BN.nearestToBall(m, p));
          at = 0x94c2fe; continue;
        case 0x94c2fe:
          if (F.u8(0x11) === 0) { at = 0x94c5d2; continue; }
          at = 0x94c30a; continue;
        case 0x94c234:
          F.w8(0x11, 1);
          at = 0x94c30a; continue;
        // Near his last man (+0x52c of his team, within 0x3c in y), nobody
        // of his own side claiming the ball and the ball not coming from
        // behind (heading within 0x96): F+0x11 when he has no man to watch.
        // With the F+0x2c draw his wing order (+0x882 bit 7, +0x883 bits
        // 0..2 against the thirds of +0x7c, the goal centre +0x80) says
        // which side of the ball he takes, else the post orders of +0x888.
        case 0x94c384: {
          const k = m.u32(team() + 0x52c);
          if (k !== p && absd(m, m.i32(p + 0x4c) - m.i32(k + 0x4c)) >= 0x3c) { at = 0x94c5d2; continue; }
          const t = mt();
          const c = m.u32(t + 0x423dc);
          if (c !== 0 && m.u32(c + 0x6c) !== m.u32(p + 0x70)) { at = 0x94c5d2; continue; }
          const f0 = fl();
          if (!(i16(B.headingDifference(m, m.i16(m.u32(t + 0x68) + 0x3eec), f0 ? 0xb4 : 0)) < 0x96)) { at = 0x94c5d2; continue; }
          F.w8(0x11, m.u32(p + 0xac4) === 0 ? 1 : 0);
          if (F.i32(0x2c) === 0) { at = 0x94c565; continue; }
          const w = m.u16(p + 0x882);
          const third = n => div(Math.imul(m.i32(p + 0x7c), n), 3);
          let take;    // true: 0094c2f3, false: 0094c2fe
          if (w & 0x80) {
            const f = fl();
            const x = m.i32(ball() + 0x30);
            take = f ? x > m.i32(p + 0x80) : !(x >= m.i32(p + 0x80));
          } else if (w & 0x100) {
            const f = fl();
            if (f) { const l = third(2); take = m.i32(ball() + 0x30) > l; } else {
              const b = ball(), l = third(1);
              take = !(m.i32(b + 0x30) >= l);
            }
          } else if (w & 0x200) {
            const x = m.i32(ball() + 0x30);
            take = (H.shortOfLine(m, p, x) & 0xff) !== 0 || (A.wideAttacking(m, p, x) & 0xff) !== 0;
          } else if (w & 0x400) {
            const f = fl();
            if (f) { const b = ball(), l = third(1); take = m.i32(b + 0x30) < l; } else {
              const l = third(2);
              take = !(m.i32(ball() + 0x30) <= l);
            }
          } else {
            const f = fl();
            const x = m.i32(ball() + 0x30);
            take = f ? x < m.i32(p + 0x80) : !(x <= m.i32(p + 0x80));
          }
          at = take ? 0x94c2f3 : 0x94c2fe; continue;
        }
        case 0x94c565: {
          if (m.u16(p + 0x888) & 0x180) {
            const b = ball();
            if ((AP.besidePost(m, p, m.i32(b + 0x30), 0) & 0xff) && !(BN.nearestToBall(m, p) & 0xff)) { at = 0x94c5cd; continue; }
          }
          if (!(m.u8(p + 0x889) & 0xc)) { at = 0x94c2fe; continue; }
          {
            const b = ball();
            if (!(AP.besidePost(m, p, m.i32(b + 0x30), 1) & 0xff)) { at = 0x94c2fe; continue; }
          }
          if (BN.nearestToBall(m, p) & 0xff) { at = 0x94c2fe; continue; }
          at = 0x94c5cd; continue;
        }
        case 0x94c5cd:
          F.w8(0x11, 0);
          at = 0x94c5d2; continue;
        // Going for it: flags 0x1a, or with no opponent's toucher
        // (+0x42408) and little pressure (+0x8b0 under a draw below 0x32)
        // in the attacked half or near the far end 0x8a (0x108a from
        // version 0xcc).
        case 0x94c30a: {
          ebx = 0x1a;
          m.w32(TEMP_A, R.randLogged(m, p, 0x32));
          const t = mt();
          const b = m.u32(t + 0x68);
          if (!(AP.xNotInOwnEndBox(m, p, m.i32(b + 0x30)) & 0xff) &&
              !(A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) & 0xff)) { at = 0x94c765; continue; }
          if (m.u32(t + 0x42408) !== 0) { at = 0x94c765; continue; }
          if (A.pressureField(m, p, 0x8b0, false) >= m.i32(TEMP_A)) { at = 0x94c765; continue; }
          ebx = ver() >= 0xcc ? 0x108a : 0x8a;
          at = 0x94c7a6; continue;
        }
        // On a chase (+0x8f4 0x190 / 0x191), the ball high enough for a
        // slow player, meeting it (+0x8d0) not before now and before his
        // +0x24: unless his man (+0xac4, near goal or on +0x9c0) has the
        // ball or is much quicker, or the other side's toucher +0x42408
        // gets there first, he keeps on (0x191) while his +0x34 is still
        // to come, or goes on to 0094cc82 to take it.
        case 0x94c5d2: {
          const v = m.i32(p + 0x8f4);
          if (v !== 0x190 && v !== 0x191) { at = 0x94cd9a; continue; }
          const sp = m.i32(p + 0x64);
          ebx = 0xf;
          if (sp <= 0xf && !(m.i32(mt() + 0x6d8) > S.bb0Third(m, p))) { at = 0x94cd9a; continue; }
          if (sp === 0 && !(m.i32(mt() + 0x6d8) > S.bb0Third(m, p))) { at = 0x94cd9a; continue; }
          {
            const t = mt();
            if (m.i32(p + 0x8d0) < m.i32(t + 0xb0)) { at = 0x94cd9a; continue; }
            if (m.i32(m.u32(t + 0x68) + 4) >= m.i32(p + 0x24)) { at = 0x94cd9a; continue; }
          }
          const c = m.u32(p + 0xac4);
          if (c !== 0 && !(m.u8(c + 0x9c0) === 0 && A.toGoal(m, c, false) >= 0xb4)) {
            const c2 = m.u32(p + 0xac4);
            if (c2 === m.u32(mt() + 0x423f8)) { at = 0x94cd9a; continue; }
            if (m.i32(c2 + 0x64) < ((m.i32(p + 0x64) - 0x14) | 0)) { at = 0x94cd9a; continue; }
          }
          const t = mt();
          const e = m.i32(t + 0x1ec);
          if (e >= 0) {
            const q = m.u32(t + 0x42408);
            const d = m.i32(q + 0x34);
            if (!(d > ((e + 2) | 0))) {
              const d2 = (d - 2) | 0;
              if ((e > d2 ? e : d2) < m.i32(p + 0x8d0)) { at = 0x94cd9a; continue; }
              if (m.u32(q + 0x6c) === m.u32(p + 0x6c)) { at = 0x94cd9a; continue; }
            }
          }
          {
            const a = m.i32(p + 0x34), now = m.i32(t + 0xb0);
            if (a > now) {
              if (((a - 1) | 0) > now) { at = 0x94c744; continue; }
              const hd = B.headingDifference(m, m.u16(p + 0x58), m.u16(m.u32(t + 0x68) + 0x3eec));
              if (!(m.i32(p + 0x64) > ((div(i16(hd), 6) + 0x32) | 0))) { at = 0x94c744; continue; }
            }
          }
          {
            const t2 = mt(), now = m.i32(t2 + 0xb0), d0 = m.i32(p + 0x8d0);
            esi = now; ecx = t2;
            if (now > d0) { at = 0x94cc82; continue; }
            if (now === d0 && m.i32(p + 0x64) > 0x14) { at = 0x94cc82; continue; }
            if (!(m.i32(p + 0x34) > now) && m.i32(p + 0x64) > ebx) { at = 0x94cc82; continue; }
          }
          at = 0x94c744; continue;
        }
        case 0x94c744:
          if (!(m.i32(p + 0x34) > m.i32(mt() + 0xb0))) { at = 0x94cdaa; continue; }
          m.w32(p + 0x8cc, 0x191);
          at = 0x957562; continue;
        // Flags for 0090f900 when not going for it: pressed, 0x100a near
        // the far end (else 0x1a); unpressed, 0x109a far (over 0xc8) from
        // the man pressing, else 0x100a.
        case 0x94c765:
          if (A.pressureField(m, p, 0x8b0, false) !== 0) {
            if (A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) ebx = 0x100a;
          } else {
            const q = A.pressureField(m, p, 0x8b4, false);
            if (S.distanceToPerson(m, p, q >>> 0, 1) > 0xc8) ebx = 0x9a;
            ebx = (ebx & ~0x10) | 0x1000;
          }
          at = 0x94c7a6; continue;
        // The meeting point (0090f900 with the flags; 0x1000 for a fast
        // player away from both boxes, 0x2000 when the other side's
        // toucher +0x42408 will be late or near the ball then). None: on
        // to 0094c5d2.
        case 0x94c7a6: {
          const t = mt();
          const q = m.u32(t + 0x42408);
          let skip = false;
          if (q !== m.u32(p + 0xaac)) {
            const e = m.i32(t + 0x1ec);
            if (e !== -1 && (q === 0 || e >= m.i32(q + 0x34))) skip = true;
          }
          if (!skip && m.i32(p + 0x64) > 0x50 && !(JC.inAttackedBoxHere(m, p) & 0xff) &&
              !(A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff)) {
            if (!((A.flagWithLine(m, p, 0x882, 6) & 0xffff) && q === m.u32(p + 0xaac))) ebx = (ebx & ~0x10) | 0x1000;
          }
          const e = m.i32(t + 0x1ec);
          if (e > -1 && q !== 0 && !(e < m.i32(q + 0x34)) && F.i32(0x40) !== 0) ebx |= 0x2000;
          else if (m.u16(t + 6) >= 0xdc && e > -1 && q !== 0 && FD.feetDistance(m, q, e) < 0x1e) ebx |= 0x2000;
          const r = IP.interceptPoint(fm, p, p + 0x8bc, p + 0x8c0, FBASE + 0x48, ebx);
          m.w32(p + 0x8d0, r);
          if (r <= -1) { at = 0x94c5d2; continue; }
          at = 0x94c86e; continue;
        }
        // A meeting point: the two draws' product F+0x64 (0 = none). With a
        // line order, a point far behind the goal (008c54d0 to 00905040)
        // is given up when it is far from his target (00928bc0: 150 / 300).
        // A team-mate claiming it first (+0x423dc, +0x423e0) or marking the
        // other side's toucher also gives it up, as does having no draws
        // left (+0xabc the tick).
        case 0x94c86e: {
          const a1 = A.roll(m, p, 0xb8c, 2);
          F.w32(0x64, Math.imul(A.roll(m, p, 0xb90, 5), a1));
          if (A.flagWithLine(m, p, 0x882, 6) & 0xffff) {
            let near = false;
            const a = m.u32(p + 0xaac);
            if (a !== 0 && a === m.u32(mt() + 0x42408) &&
                Mv.distanceTo(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0), 1) < 0x64) near = true;
            if (!near && m.u32(team() + 0x52c) !== p) {
              const x1 = m.i32(p + 0x80), y1 = Mv.endYUnflipped(m, p);
              const d = B.distanceBetween(m.i32(p + 0x8bc), m.i32(p + 0x8c0), x1, y1);
              if (A.toGoal(m, p, true) < d) {
                const t = H.targetDistance(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0));
                if (t > (F.i32(0x64) !== 0 ? 150 : 300)) { at = 0x94c5d2; continue; }
              }
            }
          }
          if (F.i32(0x64) !== 0) {
            if (m.u8(p + 0xaa7) === 0) {
              const t = mt(), c = m.u32(t + 0x423dc);
              if (c !== 0 && c !== p && !(m.i32(t + 0x423e0) > m.i32(p + 0x8d0)) &&
                  m.u32(c + 0x6c) === m.u32(p + 0x6c)) { at = 0x94c5d2; continue; }
            }
            const t = mt(), c = m.u32(t + 0x423dc);
            if (c !== 0 && c !== p && m.u32(c + 0x6c) === m.u32(p + 0x6c)) {
              const a = m.u32(c + 0xaac);
              if (a !== 0 && a === m.u32(t + 0x42408)) { at = 0x94c5d2; continue; }
            }
          }
          if (F.i32(0x40) === 0 && F.i32(0x2c) === 0) {
            m.w32(p + 0xabc, m.i32(mt() + 0xb0));
            at = 0x94c5d2; continue;
          }
          // His pace, when he gets there (008ca350, a tick or more earlier
          // for each turn past 0x5a / 0x82 / 0xaa when the ball is low) at
          // most +0x8d0. A point he can reach (008c6e10) facing the goal
          // (within 0x2d), in time with the draws, is taken 0x19e (low
          // ball, standing off it) or 0x1c4; else the plain point.
          const v = Mv.paceA(m, p);
          F.w32(0x30, v);
          m.w32(p + 0x8c4, v);
          F.w32(0x64, L4.arrivalTick(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0), F.i32(0x30), 0));
          const bh = m.u16(ball() + 0x3eec);
          const h = Mv.headingTo(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0));
          let e = absd(m, i16(h) - i16(bh));
          F.w32(0x1c, e);
          if (i16(e) > 0xb4) { e = (0x168 - e) | 0; F.w32(0x1c, e); }
          let k = i16(e) > 0x5a ? 1 : 0;
          if (i16(e) > 0x82 && F.i32(0x48) < 0xf) k++;
          if (i16(e) > 0xaa && F.i32(0x48) < 0xf) k++;
          let ok = false;
          if (!(((F.i32(0x64) - k) | 0) > m.i32(p + 0x8d0))) {
            if ((A.reachable(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0), m.i32(p + 0x8d0), 0) & 0xff)) {
              const h1 = Mv.headingTo(m, p, m.i32(p + 0x80), Mv.endYFlipped(m, p));
              const h2 = Mv.headingTo(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0));
              if (i16(B.headingDifference(m, h2, h1)) < 0x2d) {
                ok = true;
                const fast = (F.i32(0x2c) === 0 && m.i32(p + 0x64) > 0x64) || (F.i32(0x24) === 0 && m.i32(p + 0x64) > 0x64);
                if (!fast && L4.arrivalTick(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0), F.i32(0x30), 2) > m.i32(p + 0x8d0)) ok = false;
              }
            }
          } else { at = 0x94c5d2; continue; }
          if (ok) {
            if (F.i32(0x48) < 0xf) {
              const hh = KP.headingToFull(m, p, m.i32(p + 0x80), Mv.endYFlipped(m, p));
              F.w32(0x1c, hh);
              m.w32(p + 0x8bc, (m.i32(p + 0x8bc) - feetX(hh)) | 0);
              m.w32(p + 0x8c0, (m.i32(p + 0x8c0) - feetY(F.i32(0x1c))) | 0);
            }
            m.w32(p + 0x8d8, 2);
          } else {
            if (F.i32(0x48) < 0xf) standOff();
            m.w32(p + 0x8d8, 0x10);
          }
          // 0094cbd1: 0x19e / 0x1c4 unless the other side's toucher is an
          // opponent; then 0x190 while he or the draws are ahead of
          // MATCH+0x1ec, else 0x196 (marked, +0x9c8 the tick).
          let q = 0;
          let mine = false;
          if (m.u8(p + 0xaa7) === 0) {
            const k2 = m.u32(mt() + 0x42410);
            if (k2 === 0 || m.u32(k2 + 0x6c) !== m.u32(p + 0x6c)) mine = true;
          }
          let t = 0;
          if (!mine) {
            t = mt();
            q = m.u32(t + 0x42408);
            if (q !== 0 && m.u32(q + 0x6c) === m.u32(p + 0x70)) mine = true;
          }
          if (mine) {
            m.w32(p + 0x8cc, F.i32(0x48) >= 0xf ? 0x1c4 : 0x19e);
            at = 0x957562; continue;
          }
          const e1 = m.i32(t + 0x1ec);
          if (e1 > -1 && (F.i32(0x64) >= e1 || m.i32(p + 0x8d0) >= e1)) {
            m.w32(p + 0x8cc, 0x190);
            at = 0x957562; continue;
          }
          m.w32(p + 0x8cc, 0x196);
          A.setMarked(m, mt(), p, -1);
          m.w32(p + 0x9c8, m.i32(mt() + 0xb0));
          at = 0x957562; continue;
        }
        // Take the ball now (+0x8d0 the tick, 0x190): a ball at rest goes
        // to the spot +0x6d0/+0x6d4 less the ball-at-feet offset of the
        // heading to it (pace +0x8ec); a moving one to where 0090f900
        // (flags 0x52) meets it, standing off it when it is low.
        case 0x94cc82: {
          const now = esi;
          if (Q.ballFlag3f20(m, m.u32(ecx + 0x68)) & 0xff) {
            const r = IP.interceptPoint(fm, p, p + 0x8bc, p + 0x8c0, FBASE + 0x48, 0x52);
            m.w32(p + 0x8d0, r);
            if (F.i32(0x48) < ebx) {
              const h = KP.headingToFull(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0));
              F.w32(0x1c, h);
              m.w32(p + 0x8bc, (m.i32(p + 0x8bc) - feetX(h)) | 0);
              m.w32(p + 0x8c0, (m.i32(p + 0x8c0) - feetY(F.i32(0x1c))) | 0);
            }
            m.w32(p + 0x8c4, Mv.paceA(m, p));
          } else {
            m.w32(p + 0x8d0, now);
            toSpot();
            at = 0x957562; continue;
          }
          m.w32(p + 0x8d8, 4);
          m.w32(p + 0x8cc, 0x190);
          at = 0x957562; continue;
        }
        case 0x94cd9a: {
          const t = mt();
          if (m.u32(t + 0x423dc) === p) H.clearPair(m, t);
          at = 0x94cdaa; continue;
        }
        // A team-mate on the ball (+0x42408, not too slow or not the last
        // one +0x14c, the ball not out of play): unless he is slow or it is
        // his kick, when that mate is far from the ball at the next touch
        // (0090f5c0 over 0x1e) and he is near (or 0x64 nearer), mark
        // himself free (-1, +0x9c8 the tick) and chase it (00932250).
        case 0x94cdaa: {
          if (F.i32(0x40) === 0) { at = 0x94d18c; continue; }
          const t = mt();
          const q = m.u32(t + 0x42408);
          if (q === 0 || m.u32(q + 0x6c) !== m.u32(p + 0x6c)) { at = 0x94d18c; continue; }
          const sq = m.i32(q + 0x64);
          if (!(sq > 0x64) && (sq <= 0x1e || m.u32(t + 0x14c) === q)) { at = 0x94d18c; continue; }
          if (m.i32(m.u32(t + 0x68) + 0x3ef0) !== 0 && m.i32(t + 0x1ec) > -1) { at = 0x94d18c; continue; }
          const sp = m.i32(p + 0x64);
          if (sp === 0) { const b3 = SL.bb0Third(m, p); if (m.i32(t + 0x6d8) > b3) { at = 0x94d18c; continue; } }
          if ((SL.isMatch42410(m, p) & 0xff) && sp <= 0x1e && (Q.ballFlag3f20(m, m.u32(t + 0x68)) & 0xff)) { at = 0x94d18c; continue; }
          const e = m.i32(t + 0x1ec);
          if (e > -1) {
            const a = FD.feetDistance(m, q, e);
            if (!(a > 0x1e)) { at = 0x94cea4; continue; }
            const b = FD.feetDistance(m, p, m.i32(mt() + 0x1ec));
            if (!(b < 0x1e) && ((b + 0x64) | 0) >= a) { at = 0x94cea4; continue; }
          } else { at = 0x94cea4; continue; }
          A.setMarked(m, mt(), p, -1);
          m.w32(p + 0x9c8, m.i32(mt() + 0xb0));
          chase();
          return 0;
        }
        // A restart: kind 6 (MATCH+0x5ec4) for the side not on the ball:
        // a winger with a man (+0xaa8) and +0x883 orders goes half way to
        // that man's position (0x1aa); a line player (+0x882 & 6 or the
        // 008c54f0 flags) to the run target kept by the other keeper's y
        // (0x192). Kind 5 with a holder: stand (0).
        case 0x94b5f5: {
          const t = mt();
          const k = m.i32(t + 0x5ec4);
          if (k === 6 && m.u8(p + 0xaa7) === 0) {
            if ((m.u8(p + 0x883) & 7) && !(QC.hasFlag60(m, p) & 0xffff) && m.u32(p + 0xaa8) !== 0) {
              RT.targetPoint(fm, p, FBASE + 0x28, FBASE + 0x20, 0);
              const q = m.u32(p + 0xaa8);
              S.positionNoByte(fm, q, p + 0x8bc, p + 0x8c0, FBASE + 0x1c, FBASE + 0x30, FBASE + 0x4c, m.i32(q + 0x34));
              const f6 = fl();
              m.w32(p + 0x8c0, (m.i32(p + 0x8c0) + (f6 ? -0x1e : 0x1e)) | 0);
              m.w32(p + 0x8c0, (div(F.i32(0x20), 2) + div(m.i32(p + 0x8c0), 2)) | 0);
              const d = Mv.distanceTo(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0), 1);
              m.w32(p + 0x8c4, paceBy(d));
              m.w32(p + 0x8d8, 2);
              m.w32(p + 0x8cc, 0x1aa);
              m.w8(p + 0x8de, m.u8(m.u32(p + 0xaa8) + 0x830));
              at = 0x957562; continue;
            }
            const wide = (A.flag882Any(m, p, 6) & 0xffff) !== 0;
            if (wide || (Mv.flag882(m, p) & 0xffff)) {
              RT.targetPoint(m, p, p + 0x8bc, p + 0x8c0, 0);
              const f = fl();
              const g = m.i32(m.u32(m.u32(p + 0x70) + 0x530) + 0x4c);
              let y = m.i32(p + 0x8c0);
              if (wide) {
                if (f) { if (y <= ((g - 0x1e) | 0)) y = (g - 0x1e) | 0; } else if (y >= ((g + 0x1e) | 0)) y = (g + 0x1e) | 0;
              } else if (f) { if (!(y > g)) y = g; } else if (!(y < g)) y = g;
              m.w32(p + 0x8c0, y);
              const d = Mv.distanceTo(m, p, m.i32(p + 0x8bc), y, 1);
              m.w32(p + 0x8c4, paceBy(d));
              m.w32(p + 0x8d8, 2);
              m.w32(p + 0x8cc, 0x192);
              at = 0x957562; continue;
            }
          }
          if (k === 5 && (m.u32(t + 0x42424) !== 0 || m.u32(t + 0x423f8) !== 0)) {
            m.w32(p + 0x8cc, 0);
            at = 0x957562; continue;
          }
          // An opponent holding the ball in the far box: a slow player tries
          // a challenge, else goes to the ball (0x190).
          const h = m.u8(p + 0xaa7) === 0 ? m.u32(t + 0x423f8) : 0;
          if (h !== 0 &&
              (A.farBox(m, h, m.i32(h + 0x48), m.i32(h + 0x4c), 0xb4, 0xdc) & 0xff) &&
              m.u32(h + 0x6c) !== m.u32(p + 0x6c) && !(m.i8(p + 0x9b8) >= 3 && m.i32(p + 0x64) >= 0x78)) {
            if (m.i32(p + 0x64) < 0x14) {
              m.w32(p + 0x8d8, 0x10);
              const r = CH.chooseChallenge(m, p, p + 0x8c8);
              m.w32(p + 0x8cc, r);
              if (r !== 0x259 && r !== 0) { at = 0x957562; continue; }
            }
            m.w32(p + 0x8d0, m.i32(mt() + 0xb0));
            toSpot();
            at = 0x957562; continue;
          }
          // The marking target (fresh). On a free kick order (0x4b0, 0x57d,
          // 0x57e) with the ball in flight, a quick player meets it in time
          // (0x19e / 0x1c4) or keeps his old orders (+0x8e4.. copied back).
          m.w32(p + 0xaac, H.markTarget(m, p, 1));
          {
            const v = m.i32(p + 0x8f4);
            const b = ball();
            if (!((v === 0x4b0 || v === 0x57d || v === 0x57e) && m.i32(b + 8) > m.i32(b + 0x3f20) &&
                  m.i32(p + 0x64) > 0x28 && F.i32(0x40) !== 0 && A.roll(m, p, 0xbb0, 2) !== 0)) { at = 0x94baae; continue; }
          }
          {
            const r = IP.interceptPoint(fm, p, p + 0x8bc, p + 0x8c0, FBASE + 0x48, 0x100a);
            m.w32(p + 0x8d0, r);
            let late = r <= -1;
            if (!late) {
              const sp = Mv.paceA(m, p);
              let a = L4.arrivalTick(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0), sp, 4);
              if (L4.ballPastLine(m, p, m.u32(p + 0x70)) & 0xff) a = (a - 2) | 0;
              if (a > m.i32(p + 0x8d0)) late = true;
              else {
                const e = m.i32(mt() + 0x1ec);
                if (e !== -1 && a > e) late = true;
              }
            }
            if (late) {
              for (let o = 0; o < 0x28; o += 4) m.w32(p + 0x8bc + o, m.i32(p + 0x8e4 + o));
              at = 0x957562; continue;
            }
            if (F.i32(0x48) < 0xf) {
              const hh = KP.headingToFull(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0));
              F.w32(0x1c, hh);
              m.w32(p + 0x8bc, (m.i32(p + 0x8bc) - feetX(hh)) | 0);
              m.w32(p + 0x8c0, (m.i32(p + 0x8c0) - feetY(F.i32(0x1c))) | 0);
              m.w32(p + 0x8cc, 0x19e);
            } else m.w32(p + 0x8cc, 0x1c4);
            m.w32(p + 0x8c4, Mv.paceA(m, p));
            m.w32(p + 0x8d8, 4);
            at = 0x957562; continue;
          }
        }
        // Past his line +0x84: hold the offside line (008ca8c0 into F+0x38)
        // 0x28 behind it (0x193). Else a set-piece holder (+0x9c4 & 0x5c0)
        // sends him to his restart move (00928d20); 0x19b / 0x19c wait.
        case 0x94baae: {
          if (A.pastOf84(m, p, m.i32(p + 0x4c)) & 0xff) {
            S.judgeOffside(fm, p, p, FBASE + 0x38, 0);
            const g = F.i32(0x38);
            if (g > -0x28) {
              m.w32(p + 0x8bc, m.i32(p + 0x48));
              const f = fl(), y = m.i32(p + 0x4c);
              m.w32(p + 0x8c0, f ? ((y - g - 0x28) | 0) : ((y + g + 0x28) | 0));
              m.w32(p + 0x8c4, g > 0xa ? Mv.paceB(m, p) : Mv.paceC(m, p));
              m.w32(p + 0x8d8, 0x10);
              m.w32(p + 0x8cc, 0x193);
              at = 0x957562; continue;
            }
          }
          const v = m.i32(p + 0x8f4);
          if (v === 0x19b || v === 0x19c) { m.w32(p + 0x8cc, 0x19c); at = 0x957562; continue; }
          const h = m.u32(mt() + 0x423f8);
          if (h === 0 || !(m.u32(h + 0x9c4) & 0x5c0)) { at = 0x94bb88; continue; }
          FR.restartMove(m, p, 0);
          at = 0x957562; continue;
        }
        // A team-mate on the ball, his speed within 0xc8 of ours: near a
        // box, a slow player (under 0x14, or under 0x1e with the mate much
        // slower: +0x64 over the factor (15 / 7.5 by his +0x882 bit) times
        // 10, x87 as the original) marks himself free and chases.
        case 0x94cea4: {
          const q = m.u32(mt() + 0x42408);
          const c = m.i32(q + 0x64), a = m.i32(p + 0x64);
          if (a >= c) { at = 0x94d0dc; continue; }
          if (absd(m, a - c) >= 0xc8) { at = 0x94d0dc; continue; }
          if (!(A.farBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c), 0xb4, 0xdc) & 0xff) &&
              !(JC.inAttackedBoxHere(m, p) & 0xff)) { at = 0x94cf6d; continue; }
          const t = mt(), q2 = m.u32(t + 0x42408);
          if ((m.u8(q2 + 0x882) & 1) && F.i32(0x2c) !== 0) { at = 0x94cf6d; continue; }
          const sp = m.i32(p + 0x64);
          let go = false;
          if (sp < 0x1e) {
            const k = A.f64(m, (m.u8(q2 + 0x882) & 1) ? F_FLAGGED : F_PLAIN);
            const v = m.i32(q2 + 0x64);
            go = k * A.f64(m, F_SCALE) < v;
          }
          if (!go && sp >= 0x14) { at = 0x94cf6d; continue; }
          A.setMarked(m, t, p, -1);
          m.w32(p + 0x9c8, m.i32(mt() + 0xb0));
          chase(); return 0;  // 00932250, then return (not by 00957562)
        }
        // The ball low (008c5510): unless he is quick, the mate slower than
        // twice him, the ball not long gone ((tick - +4 + 4) * 25 over
        // +0x6dc), he is not the toucher, and a next touch is set, mark free
        // and chase. From 0xc9 on, a slow player away from the toucher's
        // spot (+0x6dc under 300; from 0xcc the ball at most 4 ticks old)
        // chases when no touch is due within 8 ticks. Else he chases when
        // the ball's heading to the mate turns within a draw of 0x5a.
        case 0x94cf6d: {
          const t = mt(), b = m.u32(t + 0x68);
          if (!(Q.ballFlag3f20(m, b) & 0xff)) { at = 0x94d0b4; continue; }
          const sp = m.i32(p + 0x64);
          let mark = false;
          if (sp < 0x32) {
            const sq = m.i32(m.u32(t + 0x42408) + 0x64);
            if (sq > ((sp + sp) | 0)) {
              const b4 = m.i32(b + 4), now = m.i32(t + 0xb0);
              const lim = Math.imul((now - b4 + 4) | 0, 0x19);
              if (m.i32(t + 0x6dc) < lim && m.u32(t + 0x42410) !== p &&
                  m.i32(t + 0x1ec) === -1) mark = true;
            }
          }
          if (mark) { at = 0x94d0b4; continue; }
          const v = m.u16(t + 6);
          let go = false;
          if (v >= 0xc9 && sp < 0x3c && m.u32(t + 0x42410) !== p && m.i32(t + 0x6dc) < 0x12c) {
            let ok = true;
            if (v >= 0xcc) {
              const lim = (m.i32(t + 0xb0) - 4) | 0;
              if (m.i32(b + 4) >= lim) ok = false;
            }
            if (ok) {
              const e = m.i32(t + 0x1ec);
              if (e === -1 || e > ((m.i32(t + 0xb0) + 8) | 0)) go = true;
            }
          }
          if (go) {
            A.setMarked(m, t, p, -1);
            m.w32(p + 0x9c8, m.i32(mt() + 0xb0));
            chase(); return 0;  // 00932250, then return (not by 00957562)
          }
          const y0 = m.i32(p + 0x4c), q = m.u32(t + 0x42408), x0 = m.i32(p + 0x48);
          const bh = m.u16(b + 0x3eec);
          const ang = KP.angleFull(m, m.i32(q + 0x48), m.i32(q + 0x4c), x0, y0);
          const d = B.headingDifference(m, bh, ang);
          F.w32(0x1c, d & 0xffff);
          const r = R.randLogged(m, p, 0x5a);
          if (i16(F.i32(0x1c)) >= r) { at = 0x94d18c; continue; }
          A.setMarked(m, mt(), p, -1);
          m.w32(p + 0x9c8, m.i32(mt() + 0xb0));
          chase(); return 0;  // 00932250, then return (not by 00957562)
        }
        case 0x94d0b4:
          A.setMarked(m, mt(), p, -1);
          at = 0x94d0be; continue;
        case 0x94d0be:
          m.w32(p + 0x9c8, m.i32(mt() + 0xb0));
          chase(); return 0;  // 00932250, then return (not by 00957562)
        // He is the quicker: before the ball lands (+0xc), when he is 1.5
        // times nearer its landing spot than the mate, the mate not there
        // before the next touch, and the turn to it is within a draw of 0x1e
        // (left in TEMP_A) plus 0x1e, he chases it.
        case 0x94d0dc: {
          const t = mt();
          { const b0 = m.u32(t + 0x68), now = m.i32(t + 0xb0); if (now >= m.i32(b0 + 0xc)) { at = 0x94d18c; continue; } }
          const b = m.u32(t + 0x68);
          const by = m.i32(b + 0x34), bx = m.i32(b + 0x30), q = m.u32(t + 0x42408);
          const dp = Mv.distanceTo(m, p, bx, by, 1);
          const k = div(Math.imul(dp, 3), 2);
          const dq = Mv.distanceTo(m, q, m.i32(b + 0x30), m.i32(b + 0x34), 1);
          if (k >= dq) { at = 0x94d18c; continue; }
          {
            const t2 = mt(), e = m.i32(t2 + 0x1ec);
            if (e !== -1 && e >= ((m.i32(m.u32(t2 + 0x42408) + 0x34) - 1) | 0)) { at = 0x94d18c; continue; }
          }
          m.w32(TEMP_A, R.randLogged(m, p, 0x1e));
          const b2 = m.u32(mt() + 0x68);
          const h = Mv.headingTo(m, p, m.i32(b2 + 0x30), m.i32(b2 + 0x34));
          const hd = i16(B.headingDifference(m, m.u16(p + 0x58), h));
          if (hd < ((m.i32(TEMP_A) + 0x1e) | 0)) { at = 0x94d0be; continue; }
          at = 0x94d18c; continue;
        }
        // A holder with +0x8ad set goes to 0094d488. First to the ball
        // (+0x9b8 1) with a man +0xac4: when the man's heading to where the
        // ball comes down (+0x3c/+0x40, F+0x5c) and his own (F+0x68) are
        // within 0x5a, he wins the race when half his turn plus his speed
        // less twice +0x348 beats the man's: F+0x12 set, on to 0094d643.
        case 0x94d18c: {
          const t = mt();
          const h = m.u32(t + 0x423f8);
          if (h !== 0 && m.u8(h + 0x8ad) !== 0) { at = 0x94d488; continue; }
          if (m.i8(p + 0x9b8) !== 1) { at = 0x94d269; continue; }
          const c = m.u32(p + 0xac4);
          if (c === 0) { at = 0x94d269; continue; }
          {
            const b = m.u32(t + 0x68);
            const y = m.i32(b + 0x40), x = m.i32(b + 0x3c);
            const h1 = KP.headingToFull(m, c, x, y);
            F.w32(0x5c, h1);
            const b2 = m.u32(mt() + 0x68);
            const y2 = m.i32(b2 + 0x40), x2 = m.i32(b2 + 0x3c);
            const h2 = KP.headingToFull(m, p, x2, y2);
            F.w32(0x68, h2);
            if (i16(B.headingDifference(m, h2, h1)) >= 0x5a) { at = 0x94d269; continue; }
            const q = m.u32(p + 0xac4);
            const c50 = m.u16(q + 0x50);
            const d1 = div(i16(B.headingDifference(m, c50, h1)), 2);
            const a = (d1 + ((m.i32(q + 0x64) - (m.i32(q + 0x348) << 1)) | 0)) | 0;
            const p50 = m.u16(p + 0x50);
            const d2 = div(i16(B.headingDifference(m, p50, h2)), 2);
            const k = m.i32(p + 0x348);
            const v = (((d2 - (k << 1)) | 0) + m.i32(p + 0x64)) | 0;
            if (v >= a) { at = 0x94d269; continue; }
            F.w8(0x12, 1);
            at = 0x94d643; continue;
          }
        }
        // First to the ball (+0x9b8 1) with MATCH+0x1f8 set, the ball not
        // low and no man: a slow player tries a challenge, else he goes to
        // the spot +0x6d0/+0x6d4 less the ball-at-feet offset (again for
        // the new heading when it turns over 0x14), 0x190.
        case 0x94d269: {
          bl = m.i8(p + 0x9b8);
          const t = bl === 1 ? mt() : 0;
          if (bl === 1 && m.u32(t + 0x1f8) !== 0 && !(Q.ballFlag3f20(m, m.u32(t + 0x68)) & 0xff) &&
              m.u32(p + 0xac4) === 0) {
            if (m.i32(p + 0x64) < 0x14) {
              const r = CH.chooseChallenge(m, p, p + 0x8c8);
              m.w32(p + 0x8cc, r);
              if (r !== 0x259 && r !== 0) { at = 0x957562; continue; }
            }
            m.w32(p + 0x8d0, m.i32(mt() + 0xb0));
            m.w32(p + 0x8bc, m.i32(mt() + 0x6d0));
            const y = m.i32(mt() + 0x6d4);
            m.w32(p + 0x8c0, y);
            const h = KP.headingToFull(m, p, m.i32(p + 0x8bc), y);
            F.w32(0x1c, h);
            const x0 = m.i32(p + 0x8bc), y0 = m.i32(p + 0x8c0);
            m.w32(p + 0x8bc, (x0 - feetX(h)) | 0);
            const fy = feetY(F.i32(0x1c));
            const y1 = (m.i32(p + 0x8c0) - fy) | 0;
            m.w32(p + 0x8c0, y1);
            const h2 = KP.headingToFull(m, p, m.i32(p + 0x8bc), y1);
            F.w32(0x1c, h2);
            if (i16(B.headingDifference(m, h2, h)) > 0x14) {
              m.w32(p + 0x8bc, (x0 - feetX(F.i32(0x1c))) | 0);
              m.w32(p + 0x8c0, (y0 - feetY(F.i32(0x1c))) | 0);
            }
            m.w32(p + 0x8d8, 0x10);
            m.w32(p + 0x8cc, 0x190);
            at = 0x957562; continue;
          }
          at = 0x94d3b6; continue;
        }
        // No man: unless F+0x11 is clear or he was first to the ball, the
        // player nearest the ball (008f7250) off a chase or meeting order
        // stays on (0094d643) when the ball comes down well short of
        // his goal distance less 0xc8, or outside his own corner, or away
        // from his own end; else 0094d488.
        case 0x94d3b6: {
          if (m.u32(p + 0xac4) !== 0) { at = 0x94d5bb; continue; }
          if (F.u8(0x11) === 0 || bl === 1) { at = 0x94d643; continue; }
          if (!(BN.nearestToBall(m, p) & 0xff)) { at = 0x94d488; continue; }
          const v = m.i32(p + 0x8f4);
          if (v === 0x1c4 || v === 0x19e || v === 0x19f || v === 0x190 || v === 0x191) { at = 0x94d643; continue; }
          const b = m.u32(mt() + 0x68);
          const ey = Mv.endYUnflipped(m, p);
          const x1 = m.i32(p + 0x80);
          const d = B.distanceBetween(m.i32(b + 0x3c), m.i32(b + 0x40), x1, ey);
          if (((A.toGoal(m, p, true) - 0xc8) | 0) > d) { at = 0x94d643; continue; }
          const b2 = m.u32(mt() + 0x68);
          const by = m.i32(b2 + 0x40), bx = m.i32(b2 + 0x3c);
          if (!(S.ownCorner(m, p, bx, by) & 0xff)) { at = 0x94d488; continue; }
          if (!(A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff)) { at = 0x94d643; continue; }
          at = 0x94d488; continue;
        }
        // A man +0xac4: on a chase or meeting order he stays on (0094d643)
        // when the man is slow (to 0x3c) and he is not 0x14 quicker; else
        // with an action of the set (008f5860), the man's +0x830 matching
        // his +0x906 and a speed of 0x10..0x1e he stays on too.
        case 0x94d5bb: {
          const c = m.u32(p + 0xac4);
          const v = m.i32(p + 0x8f4);
          if (v === 0x1c4 || v === 0x19e || v === 0x19f || v === 0x190 || v === 0x191) {
            const cs = m.i32(c + 0x64);
            if (cs > 0x3c) { at = 0x94d643; continue; }
            const sp = m.i32(p + 0x64);
            if (sp > 0xa && sp < ((cs + 0x14) | 0)) { at = 0x94d643; continue; }
          }
          if (!(A.actionInSet(m.i32(p + 0x8f4)) & 0xff)) { at = 0x94d488; continue; }
          if (m.u8(p + 0x906) !== m.u8(c + 0x830)) { at = 0x94d488; continue; }
          const sp = m.i32(p + 0x64);
          if (sp < 0x10 || sp > 0x1e) { at = 0x94d488; continue; }
          at = 0x94d643; continue;
        }
        // Marking the other side's toucher (+0xaac = +0x42408) who is
        // still to touch it (+0x34 past the tick + 4), F+0x12 clear: the
        // two headings to where the ball comes down (F+0x68 his, unless
        // -1; F+0x5c the man's). Turned away (0x1e or more) with a touch
        // due: 0094d488. Else the race to the ball spot +0x30/+0x34 (half
        // the turn less twice +0x348, plus the distance): the man ahead,
        // 0094d488; else F+0x12 set.
        case 0x94d643: {
          const a = m.u32(p + 0xaac);
          if (a === 0 || F.u8(0x12) !== 0) { at = 0x94d77e; continue; }
          {
            const t = mt();
            if (a !== m.u32(t + 0x42408)) { at = 0x94d77e; continue; }
            const now4 = (m.i32(t + 0xb0) + 4) | 0;
            if (!(m.i32(p + 0x34) > now4)) { at = 0x94d77e; continue; }
            let hb = F.i32(0x68);
            if ((hb & 0xffff) === 0xffff) {
              const b = m.u32(t + 0x68);
              const y = m.i32(b + 0x40), x = m.i32(b + 0x3c);
              hb = KP.headingToFull(m, p, x, y);
              const b2 = m.u32(mt() + 0x68);
              const y2 = m.i32(b2 + 0x40), x2 = m.i32(b2 + 0x3c);
              F.w32(0x5c, KP.headingToFull(m, m.u32(p + 0xaac), x2, y2));
            }
            if (i16(B.headingDifference(m, hb, F.i32(0x5c))) >= 0x1e &&
                m.i32(mt() + 0x1ec) !== -1) { at = 0x94d488; continue; }
            const t2 = mt();
            F.w32(0x68, m.u32(t2 + 0x68));
            const q = m.u32(p + 0xaac);
            const b = m.u32(t2 + 0x68);
            const p50 = m.u16(p + 0x50);
            const d1 = div(i16(B.headingDifference(m, p50, hb)), 2);
            let mine = (d1 - (m.i32(p + 0x348) << 1)) | 0;
            mine = (mine + Mv.distanceTo(m, p, m.i32(b + 0x30), m.i32(b + 0x34), 1)) | 0;
            const q50 = m.u16(m.u32(p + 0xaac) + 0x50);
            const d2 = div(i16(B.headingDifference(m, q50, F.i32(0x5c))), 2);
            F.w32(0x68, (d2 - (m.i32(q + 0x348) << 1)) | 0);
            const his = (F.i32(0x68) + Mv.distanceTo(m, q, m.i32(b + 0x30), m.i32(b + 0x34), 1)) | 0;
            if (mine >= his) { at = 0x94d488; continue; }
            F.w8(0x12, 1);
          }
          at = 0x94d77e; continue;
        }
        // Not slow (+0x64 0xa on): with the ball low, near the spot
        // (+0x6dc under 300 less his speed) and off a chase or meeting
        // order, a ball heading across the pitch (0x5a..0x10e, one less on
        // the flipped side) that he reaches (0090f5c0 under 0x3c for a slow
        // one) and that heads within 0x2d of the spot's line to him goes
        // on to 0094d87a; else 0094d488.
        case 0x94d77e: {
          const sp = m.i32(p + 0x64);
          if (sp < 0xa) { at = 0x94d488; continue; }
          const t = mt(), b = m.u32(t + 0x68);
          if (!(Q.ballFlag3f20(m, b) & 0xff)) { at = 0x94d87a; continue; }
          if (m.i32(t + 0x6dc) < ((0x12c - sp) | 0)) { at = 0x94d87a; continue; }
          const v = m.i32(p + 0x8f4);
          if (v === 0x1c4 || v === 0x19e || v === 0x19f || v === 0x190 || v === 0x191) { at = 0x94d87a; continue; }
          if (m.u8(p + 0x5b) !== 0) {
            const h = m.i16(b + 0x3eec);
            if (!(h < 0x5b) && h <= 0x10d) { at = 0x94d87a; continue; }
          } else {
            const h = m.i16(b + 0x3eec);
            if (h < 0x5a || h > 0x10e) { at = 0x94d87a; continue; }
          }
          if (sp < 0x3c && FD.feetDistance(m, p, (m.i32(t + 0xb0) + 2) | 0) < 0x3c) { at = 0x94d87a; continue; }
          {
            const t2 = mt();
            const y1 = m.i32(p + 0x4c), bh = m.u16(m.u32(t2 + 0x68) + 0x3eec), sy = m.i32(t2 + 0x6d4);
            const x1 = m.i32(p + 0x48), sx = m.i32(t2 + 0x6d0);
            const ang = KP.angleFull(m, sx, sy, x1, y1);
            if (i16(B.headingDifference(m, bh, ang)) >= 0x2d) { at = 0x94d488; continue; }
          }
          at = 0x94d87a; continue;
        }
        // Near where the ball comes down (under 150, or 200 when first to
        // it), or under 350 on a chase or meeting order or nearest to it,
        // on; else 0094d488.
        case 0x94d87a: {
          const b = m.u32(mt() + 0x68);
          const d = Mv.distanceTo(m, p, m.i32(b + 0x3c), m.i32(b + 0x40), 1);
          const lim = m.u8(p + 0x9b8) === 1 ? 200 : 150;
          if (!(d < lim)) {
            if (d >= 0x15e) { at = 0x94d488; continue; }
            const v = m.i32(p + 0x8f4);
            if (!(v === 0x1c4 || v === 0x19e || v === 0x19f || v === 0x190 || v === 0x191) &&
                !(BN.nearestToBall(m, p) & 0xff)) { at = 0x94d488; continue; }
          }
          at = 0x94d8ef; continue;
        }
        // Nobody on the ball (+0x42408), the ball low and near the spot
        // (+0x6dc under 300; from 0xdc not a kind 0x77 restart of the other
        // side): when he gets to it in time (008ca350 by the ball's +8
        // plus 8 ticks for each 100 of +0x6dc short of 400) he marks
        // himself free and chases it (00932250).
        case 0x94d8ef: {
          const t = mt();
          if (m.u32(t + 0x42408) !== 0) { at = 0x94d9b4; continue; }
          const b = m.u32(t + 0x68);
          if (!(Q.ballFlag3f20(m, b) & 0xff)) { at = 0x94d9b4; continue; }
          if (m.u16(t + 6) >= 0xdc && m.i32(b + 0x3f10) === 0x77 && m.u32(t + 0x5ec0) === m.u32(p + 0x70)) { at = 0x94d9b4; continue; }
          if (m.i32(t + 0x6dc) >= 0x12c) { at = 0x94d9b4; continue; }
          const t2 = mt(), b2 = m.u32(t2 + 0x68);
          const sp = Mv.paceA(m, p);
          const y = m.i32(b2 + 0x40), x = m.i32(b2 + 0x3c);
          const a = L4.arrivalTick(m, p, x, y, sp, 0);
          const h = div(m.i32(t2 + 0x6dc), 100);
          const lim = (m.i32(m.u32(t2 + 0x68) + 8) + Math.imul((4 - h) | 0, 8)) | 0;
          if (a > lim) { at = 0x94d9b4; continue; }
          A.setMarked(m, t2, p, -1);
          m.w32(p + 0x9c8, m.i32(mt() + 0xb0));
          chase(); return 0;  // 00932250, then return (not by 00957562)
        }
        // The team's pair man (+0x59c, not him, neither of the two paired
        // already): with a line order he must share the man +0xaa8 he
        // marks (or the toucher's); with +0xaa7 the pair man needs a line
        // order too. With enough draws (008f4060 + F+0x3c + F+0x24 over
        // 0xa) the distance to the pair man's run target (F+0x28/F+0x20,
        // plus the x gap, less 0x64) against 0xc8 (both line players, or
        // with F+0x24 clear) else 0x64 (TEMP_B): beyond it, a line player
        // or one not nearest to that point keeps to the team's line
        // (+0x578) and tries again; within it he pairs (008f66b0) and
        // drops +0xaac unless on an action of the set. Then the marking
        // target (0093dff0) again.
        case 0x94d488: {
          const team = m.u32(p + 0x6c);
          const k = m.u32(team + 0x59c);
          if (k === 0 || m.u32(p + 0x890) !== 0 || k === p || m.u32(k + 0x894) !== 0) { at = 0x94df9e; continue; }
          if (A.flagWithLine(m, p, 0x882, 6) & 0xffff) {
            const a = m.u32(p + 0xac4);
            if (!(a !== 0 && a === m.u32(k + 0xaa8))) {
              const q = m.u32(mt() + 0x42408);
              if (q === 0 || q !== m.u32(k + 0xaa8)) { at = 0x94df9e; continue; }
            }
          }
          if (m.u8(p + 0xaa7) !== 0 && !(A.flagWithLine(m, k, 0x882, 6) & 0xffff)) { at = 0x94df9e; continue; }
          const rr = A.roll(m, p, 0xbf4, 2);
          const f24 = F.i32(0x24);
          if (((rr + F.i32(0x3c) + f24) | 0) <= 0xa) { at = 0x94e1a7; continue; }
          RT.targetPoint(fm, m.u32(m.u32(p + 0x6c) + 0x59c), FBASE + 0x28, FBASE + 0x20, 0);
          const dd = Mv.distanceTo(m, p, F.i32(0x28), F.i32(0x20), 1);
          const tx = F.i32(0x28);
          const near = (dd + absd(m, tx - m.i32(p + 0x48)) - 0x64) | 0;
          let lim = 0x64;
          if ((A.flag882Any(m, p, 0xf) & 0xffff) &&
              (A.flagWithLine(m, m.u32(m.u32(p + 0x6c) + 0x59c), 0x882, 6) & 0xffff) &&
              !((A.flagWithLine(m, p, 0x882, 6) & 0xffff) && f24 !== 0)) lim = 0xc8;
          m.w32(TEMP_B, lim);
          let pair = near < lim;
          if (!pair) {
            if (!(A.flagWithLine(m, p, 0x882, 6) & 0xffff) && (GT.nearestIsMe(m, p, tx, F.i32(0x20)) & 0xff)) pair = true;
          }
          if (pair) {
            H.pairWith(m, p, m.u32(m.u32(p + 0x6c) + 0x59c));
            m.w8(p + 0xa95, 0);
            if (!(A.actionInSet(m.i32(p + 0x8f4)) & 0xff)) m.w32(p + 0xaac, 0);
            at = 0x94e198; continue;
          }
          // 0094ded7: keep the point to his side of the team's line.
          {
            const f = m.u8(p + 0x5b) !== 0;
            const line = m.i32(m.u32(p + 0x6c) + 0x578);
            let y = F.i32(0x20);
            if (f ? !(y > line) : !(y < line)) { y = line; F.w32(0x20, y); }
            const d2 = Mv.distanceTo(m, p, tx, y, 1);
            const x2 = F.i32(0x28);
            const v = (absd(m, x2 - m.i32(p + 0x48)) + d2 - 0x64) | 0;
            if (!(v < m.i32(TEMP_B))) {
              if (A.flagWithLine(m, p, 0x882, 6) & 0xffff) { at = 0x94e1a7; continue; }
              if (!(GT.nearestIsMe(m, p, x2, F.i32(0x20)) & 0xff)) { at = 0x94e1a7; continue; }
            }
            H.pairWith(m, p, m.u32(m.u32(p + 0x6c) + 0x59c));
            m.w8(p + 0xa95, 0);
            if (!(A.actionInSet(m.i32(p + 0x8f4)) & 0xff)) m.w32(p + 0xaac, 0);
            at = 0x94e198; continue;
          }
        }
        case 0x94e198:
          m.w32(p + 0xaac, H.markTarget(m, p, 0));
          at = 0x94e1a7; continue;
        // The toucher +0x42408: an opponent quicker than him (with no touch
        // due) or touching first (+0x34 - 2 by MATCH+0x1ec), or one 0x3c
        // quicker, or F+0x12: on; else 0094d488. A claimer +0x423dc who
        // gets there by +0x423e0 (at most his +0x8f8) leaves only a quick
        // chaser (under 0x3c) on a chase or meeting order. Then, nearest to
        // the ball or on such an order, he goes to where the ball is at
        // the tick he can make (its +0x10 less 1 but after now, or MATCH
        // +0xd0 when it has none), standing off it (always without +0x10,
        // with it when the ball is low there), at pace 008c6280; too late
        // for it (from 0xdb; before, only with the three draws, no +0x10, a
        // toucher and a touch due) he goes to where it comes down at its
        // +8. 0x190 with 0x10.
        case 0x94d9b4: {
          const t = mt();
          const q = m.u32(t + 0x42408);
          let on = false;
          if (q !== 0) {
            const same = m.u32(q + 0x6c) === m.u32(p + 0x6c);
            if (!same) {
              if (m.i32(t + 0x1ec) === -1 && m.i32(p + 0x64) < m.i32(q + 0x64)) on = true;
              else if (((m.i32(q + 0x34) - 2) | 0) > m.i32(t + 0x1ec)) on = true;
            }
            if (!on) {
              if (m.i32(p + 0x64) < ((m.i32(q + 0x64) - 0x3c) | 0)) on = true;
              else if (F.u8(0x12) === 0) { at = 0x94d488; continue; }
            }
          }
          const c = m.u32(t + 0x423dc);
          if (c !== 0) {
            const e = m.i32(t + 0x423e0);
            if (e !== -1 && !(((m.i32(c + 0x34) - 2) | 0) > e) && !(e > m.i32(p + 0x8f8))) {
              const v = m.i32(p + 0x8f4);
              if (!(v === 0x1c4 || v === 0x19e || v === 0x19f || v === 0x190 || v === 0x191)) { at = 0x94d488; continue; }
              if (m.i32(p + 0x64) >= 0x3c) { at = 0x94d488; continue; }
            }
          }
          if (!(BN.nearestToBall(m, p) & 0xff)) {
            const v = m.i32(p + 0x8f4);
            if (!(v === 0x1c4 || v === 0x19e || v === 0x19f || v === 0x190 || v === 0x191)) { at = 0x94d488; continue; }
          }
          const t2 = mt(), b = m.u32(t2 + 0x68);
          const a = m.i32(b + 0x10);
          const out = { x: p + 0x8bc, y: p + 0x8c0, h: FBASE + 0x34, tag: FBASE + 0x50 };
          if (a > -1 && !(a > m.i32(t2 + 0xd0))) {
            const n1 = (m.i32(t2 + 0xb0) + 1) | 0;
            const tk = ((a - 1) | 0) > n1 ? (a - 1) | 0 : n1;
            m.w32(p + 0x8d0, tk);
            B.pointAt(fm, m.u32(mt() + 0x68), tk, out);
            const y0 = m.i32(p + 0x8c0), x0 = m.i32(p + 0x8bc);
            const h = KP.headingToFull(m, p, x0, y0);
            const low = F.i32(0x34) < 0xf;
            F.w32(0x1c, h);
            const y1 = m.i32(p + 0x8c0), x1 = m.i32(p + 0x8bc);
            F.w32(0x44, h);
            F.w32(0x3c, y1);
            if (low) {
              m.w32(p + 0x8bc, (x1 - feetX(h)) | 0);
              const fy = feetY(F.i32(0x1c));
              const y2 = (m.i32(p + 0x8c0) - fy) | 0;
              m.w32(p + 0x8c0, y2);
              const h2 = KP.headingToFull(m, p, m.i32(p + 0x8bc), y2);
              F.w32(0x1c, h2);
              if (i16(B.headingDifference(m, h2, F.i32(0x44))) > 0x14) {
                m.w32(p + 0x8bc, (x1 - feetX(F.i32(0x1c))) | 0);
                m.w32(p + 0x8c0, (F.i32(0x3c) - feetY(F.i32(0x1c))) | 0);
              }
            }
          } else {
            const n1 = (m.i32(t2 + 0xb0) + 1) | 0, d0 = m.i32(t2 + 0xd0);
            const tk = d0 > n1 ? d0 : n1;
            m.w32(p + 0x8d0, tk);
            B.pointAt(fm, m.u32(mt() + 0x68), tk, out);
            standOff();
          }
          m.w32(p + 0x8c4, Mv.paceA(m, p));
          let late = false;
          const t3 = mt();
          if (m.u16(t3 + 6) >= 0xdb) {
            late = L4.arrivalTick(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0), m.i32(p + 0x8c4), 0) > ((m.i32(p + 0x8d0) + 1) | 0);
          } else if (F.i32(0x2c) !== 0 && F.i32(0x24) !== 0 && F.i32(0x40) !== 0 &&
                     m.i32(m.u32(t3 + 0x68) + 0x10) === -1 && m.u32(t3 + 0x42408) !== 0 && m.i32(t3 + 0x1ec) > -1) {
            const sp = m.i32(p + 0x8c4);
            late = L4.arrivalTick(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0), sp, 0) > ((m.i32(p + 0x8d0) + 1) | 0);
          }
          if (late) {
            m.w32(p + 0x8d0, m.i32(m.u32(mt() + 0x68) + 8));
            m.w32(p + 0x8bc, m.i32(m.u32(mt() + 0x68) + 0x3c));
            const y = m.i32(m.u32(mt() + 0x68) + 0x40);
            m.w32(p + 0x8c0, y);
            standOff();
          }
          m.w32(p + 0x8d8, 0x10);
          m.w32(p + 0x8cc, 0x190);
          at = 0x957562; continue;
        }
        // No pair man: his man +0xac4, a team-mate (+0x6c the team read
        // at 0094d488) without the +0x882 bit, neither paired, the man not
        // in his own end box (009050c0), with draws (from 0xdb two, before
        // one): when half way between his run target and the man's y is
        // near (008c63b0 from the man, plus half the y gap, at most 0x78)
        // and the man is far from his own run target (0093e860 over 0xb4),
        // he pairs with the man (008f66b0) and takes a fresh marking
        // target; from 0xdb the man (if still unpaired, with a draw) pairs
        // back.
        case 0x94df9e: {
          const c = m.u32(p + 0xac4);
          if (c === 0 || (m.u8(c + 0x882) & 1) || m.u32(c + 0x6c) !== m.u32(p + 0x6c) ||
              m.u32(p + 0x890) !== 0 || (A.flagWithLine(m, p, 0x882, 6) & 0xffff) ||
              !(AP.notInOwnEndBox(m, c) & 0xff)) { at = 0x94e1a7; continue; }
          if (m.u16(mt() + 6) >= 0xdb) {
            if (A.roll(m, p, 0xb94, 2) === 0) { at = 0x94e1a7; continue; }
            if (A.roll(m, p, 0xbf4, 2) === 0) { at = 0x94e1a7; continue; }
            RT.targetPoint(fm, p, FBASE + 0x28, FBASE + 0x20, 0);
            const c1 = m.u32(p + 0xac4);
            const y = (div(m.i32(c1 + 0x4c), 2) + div(F.i32(0x20), 2)) | 0;
            const d = Mv.distanceTo(m, c1, F.i32(0x28), y, 1);
            const g = absd(m, m.i32(p + 0x4c) - m.i32(m.u32(p + 0xac4) + 0x4c));
            if (((div(g, 2) + d) | 0) > 0x78) { at = 0x94e1a7; continue; }
            if (!(FM.distanceToRunTarget(m, m.u32(p + 0xac4)) > 0xb4)) { at = 0x94e1a7; continue; }
            const c2 = m.u32(p + 0xac4);
            if (m.u32(c2 + 0x894) !== 0 || m.u32(c2 + 0x890) !== 0) { at = 0x94e1a7; continue; }
            H.pairWith(m, p, c2);
            m.w8(p + 0xa95, 0);
            m.w32(p + 0xaac, H.markTarget(m, p, 0));
            const c3 = m.u32(p + 0xac4);
            if (A.roll(m, c3, 0xbf4, 2) === 0) { at = 0x94e1a7; continue; }
            H.pairWith(m, m.u32(p + 0xac4), p);
            at = 0x94e1a7; continue;
          }
          if (A.roll(m, p, 0xb94, 2) === 0) { at = 0x94e1a7; continue; }
          RT.targetPoint(fm, p, FBASE + 0x28, FBASE + 0x20, 0);
          const c1 = m.u32(p + 0xac4);
          const y = (div(m.i32(c1 + 0x4c), 2) + div(F.i32(0x20), 2)) | 0;
          const d = Mv.distanceTo(m, c1, F.i32(0x28), y, 1);
          const c2 = m.u32(p + 0xac4);
          let gap;
          if (m.u8(p + 0x5b) !== 0) { const a = m.i32(p + 0x4c); gap = (a - m.i32(c2 + 0x4c)) | 0; }
          else { const a = m.i32(p + 0x4c); gap = (m.i32(c2 + 0x4c) - a) | 0; }
          if (((d + div(gap, 2)) | 0) > 0x78) { at = 0x94e1a7; continue; }
          if (!(FM.distanceToRunTarget(m, c2) > 0xb4)) { at = 0x94e1a7; continue; }
          if (m.u32(m.u32(p + 0xac4) + 0x894) !== 0) { at = 0x94e1a7; continue; }
          H.pairWith(m, p, m.u32(p + 0xac4));
          m.w8(p + 0xa95, 0);
          at = 0x94e198; continue;
        }
        // The holder +0x423f8 with +0x8ad: 009573fd. Ahead of the ball spot
        // and past his line +0x84 with the +0x60 bits (from 0xd1 unless his
        // man +0xac4 wins the ball, or it is not running at the end he
        // faces within 0x3c, or it comes no nearer the end in 8 ticks), on
        // a draw: hold the offside line (F+0x38 from 008ca8c0) 0x3c behind
        // the ball spot or the other side's line (0x28 with +0xaa7; 0 / 0x14
        // when his man is a team-mate past his line out of his own end box
        // and he is in it), 0x193.
        case 0x94e1a7: {
          const t = mt();
          const h = m.u32(t + 0x423f8);
          if (h !== 0 && m.u8(h + 0x8ad) !== 0) { at = 0x9573fd; continue; }
          const f = fl();
          if (!f) { if (m.i32(t + 0x6d4) < m.i32(p + 0x4c)) { at = 0x94e3d3; continue; } }
          else if (m.i32(t + 0x6d4) > m.i32(p + 0x4c)) { at = 0x94e3d3; continue; }
          if (!(A.pastOf84(m, p, m.i32(p + 0x4c)) & 0xff)) { at = 0x94e3d3; continue; }
          if (!(QC.hasFlag60(m, p) & 0xffff)) { at = 0x94e3d3; continue; }
          if (m.u16(t + 6) >= 0xd1) {
            const c = m.u32(p + 0xac4);
            if (c !== 0 && (A.winningBall(m, c) & 0xff)) { at = 0x94e2ab; continue; }
            const b = m.u32(t + 0x68);
            if (!(Q.ballFlag3f20(m, b) & 0xff)) { at = 0x94e2ab; continue; }
            if (i16(B.headingDifference(m, m.u16(b + 0x3eec), f ? 0 : 0xb4)) > 0x3c) { at = 0x94e2ab; continue; }
            const y8 = B.yAt(m, ball(), (m.i32(mt() + 0xb0) + 8) | 0);
            const a = absd(m, y8 - Mv.endYFlipped(m, p));
            const e = absd(m, m.i32(p + 0x4c) - Mv.endYFlipped(m, p));
            if (a < e) { at = 0x94e3d3; continue; }
          }
          at = 0x94e2ab; continue;
        }
        case 0x94e2ab: {
          if (A.roll(m, p, 0xb94, 2) === 0) { at = 0x94e3d3; continue; }
          S.judgeOffside(fm, p, p, FBASE + 0x38, 0);
          let k = m.u8(p + 0xaa7) !== 0 ? 0x28 : 0x3c;
          const c = m.u32(p + 0xac4);
          if (c !== 0 && m.u32(c + 0x6c) === m.u32(p + 0x6c) && (A.pastOf84(m, c, m.i32(c + 0x4c)) & 0xff) &&
              (AP.notInOwnEndBox(m, c) & 0xff) && !(AP.notInOwnEndBox(m, p) & 0xff))
            k = (A.nearFarEnd(m, c, m.i32(c + 0x4c), 300) & 0xff) ? 0 : 0x14;
          if (!(F.i32(0x38) > (-k | 0))) { at = 0x94e3d3; continue; }
          m.w32(p + 0x8bc, m.i32(p + 0x48));
          const f = fl();
          const line = m.i32(m.u32(p + 0x70) + 0x578);
          let y = m.i32(mt() + 0x6d4);
          if (f) { if (!(y > line)) y = line; y = (y - k) | 0; } else { if (!(y < line)) y = line; y = (y + k) | 0; }
          m.w32(p + 0x8c0, y);
          const g = F.i32(0x38);
          let sp;
          if (m.u8(p + 0xaa7) === 0 && !(g > 0x32)) sp = g > 0xa && F.i32(0x3c) !== 0 ? Mv.paceB(m, p) : Mv.paceC(m, p);
          else sp = F.i32(0x3c) !== 0 ? GT.halfPaces(m, p) : Mv.paceB(m, p);
          m.w32(p + 0x8c4, sp);
          m.w32(p + 0x8d8, m.u8(p + 0xaa7) !== 0 ? 2 : 0x10);
          m.w32(p + 0x8cc, 0x193);
          at = 0x957562; continue;
        }
        // Nobody's game (+0x570 of both teams clear, +0x54 0) for a fast
        // player (+0x64 over 300) near the far end (or with +0xaa7), his
        // man not a team-mate past his line out of his own end box (or he
        // has the 0xf bits) and his target not his man or the toucher
        // short of the line: with no F+0x3c draw he stops (-1, 1); with a
        // draw on +0xc0 beyond F+0x3c * 300 + 800 he stops (-1, 2).
        case 0x94e3d3: {
          if (m.u8(p + 0xaa7) === 0 && !(A.nearFarEnd(m, p, m.i32(mt() + 0x6d4), 300) & 0xff)) { at = 0x94e4f6; continue; }
          if (!(m.i32(p + 0x64) > 0x12c)) { at = 0x94e4f6; continue; }
          const team = m.u32(p + 0x6c);
          if (m.u8(team + 0x570) !== 0) { at = 0x94e4f6; continue; }
          if (m.u8(m.u32(p + 0x70) + 0x570) !== 0) { at = 0x94e4f6; continue; }
          if (m.i32(p + 0x54) !== 0) { at = 0x94e4f6; continue; }
          const c = m.u32(p + 0xac4);
          if (c !== 0 && m.u32(c + 0x6c) === team && (AP.notInOwnEndBox(m, c) & 0xff) &&
              (A.pastOf84(m, c, m.i32(c + 0x4c)) & 0xff) && !(A.flag882Any(m, p, 0xf) & 0xffff)) { at = 0x94e4f6; continue; }
          const a = m.u32(p + 0xaac);
          if (a !== 0 && (a === c || a === m.u32(mt() + 0x42408)) &&
              (A.shortOf84(m, p, m.i32(p + 0x4c)) & 0xff)) { at = 0x94e4f6; continue; }
          const k = F.i32(0x3c);
          let s = 1;
          if (k !== 0) {
            const v = (R.randLogged(m, p, m.i32(p + 0xc0)) - 0x320) | 0;
            m.w32(TEMP_A, v);
            if (!(v > Math.imul(k, 0x12c))) { at = 0x94e4f6; continue; }
            s = 2;
          }
          m.w32(p + 0x8bc, -1);
          m.w32(p + 0x8c0, -1);
          m.w32(p + 0x8cc, s);
          at = 0x957562; continue;
        }
        // With F+0x3c and no holder flag (005ac620), his man an opponent
        // whose +0x988 is not before our +0x8fc, we on a late order (or
        // 0x25a / 0x25c) since 8 ticks ago: meet the man (meetMan).
        case 0x94e4f6: {
          ebx = F.i32(0x3c);
          if (ebx === 0) { at = 0x94e8f2; continue; }
          const t = mt();
          if (KH.holderFlag8ad(m, t) & 0xff) { at = 0x94e8f2; continue; }
          const c = m.u32(p + 0xac4);
          if (c === 0 || m.u32(c + 0x6c) !== m.u32(p + 0x70)) { at = 0x94e8f2; continue; }
          const e = m.i32(p + 0x8fc);
          if (m.i32(c + 0x988) < e) { at = 0x94e8f2; continue; }
          const v = m.i32(p + 0x8f4);
          if (!(LATE6(v) || v === 0x25a || v === 0x25c)) { at = 0x94e8f2; continue; }
          if (!(e > ((m.i32(t + 0xb0) - 8) | 0))) { at = 0x94e8f2; continue; }
          meetMan(ebx);
          at = 0x957562; continue;
        }
        // The other side's man on the ball is the toucher +0x42408: with
        // our +0x906 his +0x830 on 0x1a6, or (F+0x3c over 3, +0x9b8 under 3)
        // near him (under his +0x64 + 100) near the far end, go to where
        // he is at tick + 8 less the ball-at-feet (or spin) offset, 0x1a6.
        case 0x94e8f2: {
          if (A.sidePlayer(m, p) !== m.u32(mt() + 0x42408)) { at = 0x94eb09; continue; }
          if (!(m.i32(p + 0x8f4) === 0x1a6 && m.u8(p + 0x906) === m.u8(A.sidePlayer(m, p) + 0x830))) {
            if (!(ebx > 3)) { at = 0x94eb09; continue; }
            if (m.i8(p + 0x9b8) >= 3) { at = 0x94eb09; continue; }
            const d = S.distanceToPerson(m, p, A.sidePlayer(m, p) >>> 0, 1);
            const s = A.sidePlayer(m, p);
            ebx = 0x64;
            if (d >= ((m.i32(s + 0x64) + 0x64) | 0)) { at = 0x94eb0e; continue; }
            if (!(A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) & 0xff)) { at = 0x94eb0e; continue; }
          }
          const now8 = (m.i32(mt() + 0xb0) + 8) | 0;
          S.positionNoByte(fm, A.sidePlayer(m, p), FBASE + 0x18, FBASE + 0x14, FBASE + 0x1c, FBASE + 0x30, FBASE + 0x4c, now8);
          F.w32(0x1c, KP.angleFull(m, m.i32(p + 0x48), m.i32(p + 0x4c), F.i32(0x18), F.i32(0x14)));
          m.w32(TEMP_A, R.randLogged(m, p, 0xc8));
          if (spun()) {
            m.w32(p + 0x8bc, (F.i32(0x18) - B.spinDriftX(m, F.i32(0x1c), cap1e())) | 0);
            m.w32(p + 0x8c0, (F.i32(0x14) - B.spinDriftY(m, F.i32(0x1c), cap1e())) | 0);
          } else {
            m.w32(p + 0x8bc, (F.i32(0x18) - feetX(F.i32(0x1c))) | 0);
            m.w32(p + 0x8c0, (F.i32(0x14) - feetY(F.i32(0x1c))) | 0);
          }
          const r = R.randLogged(m, p, 0x14);
          m.w32(TEMP_A, r);
          m.w32(p + 0x8c4, F.i32(0x3c) > r ? Mv.paceA(m, p) : Mv.paceB(m, p));
          m.w32(p + 0x8d8, 4);
          m.w32(p + 0x8cc, 0x1a6);
          m.w8(p + 0x8de, m.u8(A.sidePlayer(m, p) + 0x830));
          m.w32(p + 0x8d0, (m.i32(mt() + 0xb0) + 1) | 0);
          at = 0x957562; continue;
        }
        // Marking an opponent +0xac4 (speed 0xf..0x78, 0xfa when on him):
        // he not marked twice unless by our +0xaa8, on the ball or quicker
        // than 100, we not tired (008c54e0 over 0x51615); his heading not
        // off the ball spot by 0x78 when he is on it and moving (+0x54
        // over 0x4b) unless we may run (0xdb, +0x9b8 under 3) or are on a
        // late order (or 0x1a6 since 8 ticks); he no quicker than us; no
        // 0x198 / 0x1a2 without a run allowed and +0x9ba; the ball low.
        // A slow player on 0x1a6 with a holder tries a challenge first.
        case 0x94eb09:
          ebx = 0x64;
          at = 0x94eb0e; continue;
        case 0x94eb0e: {
          let lim = 0x78;
          if (m.u8(p + 0x9b8) === 1 || m.u8(p + 0x9b9) === 1 || m.u32(p + 0xaac) === m.u32(p + 0xac4)) lim = 0xfa;
          else if (m.i32(p + 0x8f4) === 0x1a6 && m.i32(p + 0x8fc) > ((m.i32(mt() + 0xb0) - 4) | 0)) lim = 0xfa;
          if (m.u8(p + 0xaa7) !== 0) { at = 0x950100; continue; }
          const sp = m.i32(p + 0x64);
          if (sp < 0xf || sp > lim) { at = 0x950100; continue; }
          const c = m.u32(p + 0xac4);
          if (c === 0 || m.u32(c + 0x6c) === m.u32(p + 0x6c)) { at = 0x950100; continue; }
          if (m.i32(c + 0xac0) >= 2 && c !== m.u32(p + 0xaa8) && m.u8(p + 0x9b9) !== 1) { at = 0x950100; continue; }
          if (m.u8(c + 0x8a1) === 0 && !(A.winningBall(m, c) & 0xff) && m.i32(c + 0x64) >= ebx) { at = 0x950100; continue; }
          if (!(Mv.energyMargin(m, p) > 0x51615)) { at = 0x950100; continue; }
          if ((A.winningBall(m, c) & 0xff) && m.i32(c + 0x54) > 0x4b) {
            const t = mt();
            const c58 = m.u16(c + 0x58);
            const hd = KP.headingToFull(m, p, m.i32(t + 0x6d0), m.i32(t + 0x6d4));
            if (i16(B.headingDifference(m, hd, c58)) < 0x78) {
              const t2 = mt();
              const run = m.u16(t2 + 6) >= 0xdb && H.runAllowed(m, p) && m.i8(p + 0x9b8) < 3;
              if (!run && !LATE6(m.i32(p + 0x8f4))) {
                if (m.i32(p + 0x8f4) !== 0x1a6) { at = 0x950100; continue; }
                if (m.i32(p + 0x8fc) < ((m.i32(t2 + 0xb0) - 8) | 0)) { at = 0x950100; continue; }
              }
            }
          }
          const sp2 = m.i32(p + 0x64);
          if (m.i32(m.u32(p + 0xac4) + 0x64) > sp2) { at = 0x950100; continue; }
          const v = m.i32(p + 0x8f4);
          if (v === 0x198 || v === 0x1a2) {
            if (!H.runAllowed(m, p)) { at = 0x950100; continue; }
            if (m.u8(p + 0x9ba) === 0) { at = 0x950100; continue; }
          }
          const t = mt();
          if (m.i32(t + 0x6d8) >= 0xf) { at = 0x950100; continue; }
          if (m.u32(t + 0x423f8) !== 0 && v === 0x1a6 && m.i32(p + 0x8fc) > ((m.i32(t + 0xb0) - 4) | 0) && sp2 < 0x14) {
            const r = CH.chooseChallenge(m, p, p + 0x8c8);
            m.w32(p + 0x8cc, r);
            if (r !== 0x259 && r !== 0) { at = 0x957562; continue; }
          }
          // a draw of 10 (halved on 0x1a6 or with the man away from his own end)
          let r = R.randLogged(m, p, 10);
          m.w32(TEMP_A, r);
          if (m.i32(p + 0x8f4) === 0x1a6 || !(A.nearOwnEnd(m, m.u32(p + 0xac4), m.i32(m.u32(p + 0xac4) + 0x4c), 300) & 0xff)) {
            r = div(r, 2);
            m.w32(TEMP_A, r);
          }
          // +0x9b9 1, F+0x3c over it, the man slow (+0x54 under 100), no
          // line flag with a target, not on 0x1a2 / 0x1a0 / 0x198 / 0x19a:
          // meet him.
          if (m.u8(p + 0x9b9) !== 1) { at = 0x94f0ed; continue; }
          if (!(F.i32(0x3c) > r)) { at = 0x94f0e8; continue; }
          if (m.i32(m.u32(p + 0xac4) + 0x54) >= ebx) { at = 0x94f0e8; continue; }
          if ((A.flagWithLine(m, p, 0x882, 6) & 0xffff) && m.u32(p + 0xaac) !== 0) { at = 0x94f0e8; continue; }
          const v2 = m.i32(p + 0x8f4);
          if (v2 === 0x1a2 || v2 === 0x1a0 || v2 === 0x198 || v2 === 0x19a) { at = 0x94f0e8; continue; }
          meetMan(F.i32(0x3c));
          at = 0x957562; continue;
        }
        // Energy: a draw on +0xc0 (times 200, plus 600000) less 5000 per
        // point of two draws (with a run allowed less 10 more each): tired
        // players only on 0x1a6 within 16 ticks; unpaired (+0x890); with
        // +0x9b8 and +0x9b9 at least 3, the 6 bits or not slow only on
        // 0x1a6 within 4 ticks.
        case 0x94f0e8:
        case 0x94f0ed: {
          m.w32(TEMP_B, (R.randLogged(m, p, Math.imul((m.i32(p + 0xc0) + 0xbb8) | 0, 0xc8)) + 0x927c0) | 0);
          if (H.runAllowed(m, p)) {
            const a = DL.rollBb4(m, p);
            m.w32(TEMP_B, (m.i32(TEMP_B) + Math.imul((-10 - a) | 0, 0x1388)) | 0);
            const b = A.rollBac(m, p);
            m.w32(TEMP_B, (m.i32(TEMP_B) + Math.imul((-10 - b) | 0, 0x1388)) | 0);
          } else {
            const a = DL.rollBb4(m, p);
            m.w32(TEMP_B, (m.i32(TEMP_B) + Math.imul(a, -0x1388)) | 0);
            const b = A.rollBac(m, p);
            m.w32(TEMP_B, (m.i32(TEMP_B) + Math.imul(b, -0x1388)) | 0);
          }
          if (!(Mv.energyMargin(m, p) > m.i32(TEMP_B))) {
            if (m.i32(p + 0x8f4) !== 0x1a6) { at = 0x950100; continue; }
            if (!(m.i32(p + 0x8fc) > ((m.i32(mt() + 0xb0) - 0x10) | 0))) { at = 0x950100; continue; }
          }
          if (m.i32(p + 0x890) !== 0) { at = 0x950100; continue; }
          if (m.i8(p + 0x9b8) >= 3 && m.i8(p + 0x9b9) >= 3 &&
              ((A.flag882Any(m, p, 6) & 0xffff) || !(m.i32(p + 0x64) < ebx))) {
            if (m.i32(p + 0x8f4) !== 0x1a6) { at = 0x950100; continue; }
            if (!(m.i32(p + 0x8fc) > ((m.i32(mt() + 0xb0) - 4) | 0))) { at = 0x950100; continue; }
          }
          at = 0x94f218; continue;
        }
        // On 0x1a6 within 4 ticks: where the ball is when his man can
        // reach it (late order) or at tick + 8, pushed on along its way
        // from the spot when the man is due before tick + 4 (0094f312);
        // from 0xcb kept on the pitch (from 0xdb only with the man on the
        // ball and a run allowed; else 00950100).
        case 0x94f218: {
          if (m.i32(p + 0x8f4) !== 0x1a6) { at = 0x94f4ca; continue; }
          const now = m.i32(mt() + 0xb0);
          if (!(m.i32(p + 0x8fc) > ((now - 4) | 0))) { at = 0x94f4ca; continue; }
          const c = m.u32(p + 0xac4);
          if (manLate(c)) {
            B.pointAt(fm, ball(), manTick(c), OUT4);
            esi = F.i32(0x14); edi = F.i32(0x18);
            at = 0x94f604; continue;
          }
          tick = (now + 8) | 0;
          at = 0x94f312; continue;
        }
        case 0x94f312:
          if (spotExtrap()) { at = 0x950100; continue; }
          at = 0x94f604; continue;
        // (0094f9ac and 0094ff27: the same code, going on to 0094f959 / 0094fed1.)
        case 0x94f9ac:
          if (spotExtrap()) { at = 0x950100; continue; }
          at = 0x94f959; continue;
        case 0x94ff27:
          if (spotExtrap()) { at = 0x950100; continue; }
          at = 0x94fed1; continue;
        // F+0x24: y (esi) brought 0..0x3c towards the ball spot; then the
        // heading from there (edi, esi) to his end, and the point less the
        // ball-at-feet (or spin) offset; pace by a draw on +0x9ba (0
        // without), then 009500db, or the +0x8d8 by the distance to it.
        // (0094f959 is the same code.)
        case 0x94f604:
        case 0x94f959: {
          towardSpot();
          const ey = Mv.endYUnflipped(m, p);
          F.w32(0x1c, KP.angleFull(m, edi, esi, m.i32(p + 0x80), ey));
          m.w32(TEMP_A, R.randLogged(m, p, 0xc8));
          if (spun()) {
            m.w32(p + 0x8bc, (B.spinDriftX(m, F.i32(0x1c), cap1e()) + F.i32(0x18)) | 0);
            m.w32(p + 0x8c0, (B.spinDriftY(m, F.i32(0x1c), cap1e()) + F.i32(0x14)) | 0);
          } else {
            m.w32(p + 0x8bc, (feetX(F.i32(0x1c)) + F.i32(0x18)) | 0);
            m.w32(p + 0x8c0, (feetY(F.i32(0x1c)) + F.i32(0x14)) | 0);
          }
          at = 0x94f460; continue;
        }
        // (0094faf7 is the same code; it compares ebx, F+0x3c as read at
        // 0094f82b.)
        case 0x94f460:
        case 0x94faf7: {
          const r = m.u8(p + 0x9ba) !== 0 ? R.randLogged(m, p, 0x14) : 0;
          m.w32(TEMP_A, r);
          m.w32(p + 0x8c4, F.i32(0x3c) > r ? Mv.paceA(m, p) : Mv.paceB(m, p));
          if (m.u8(p + 0x9ba) !== 0) { at = 0x9500db; continue; }
          const d = Mv.distanceTo(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0), 1);
          m.w32(TEMP_B, d);
          m.w32(p + 0x8d8, d <= 0x3c ? 0x1000 : 0x410);
          at = 0x9500e5; continue;
        }
        // His man on the ball (+0x8a1) with his +0x988 before now less
        // 0x18 and the product of his two 0x8b0 fields / 20, we (with the
        // 6 bits, +0x9b8 under 3) with F+0x3c over a tenth of the gap / 8
        // + 10: as 0094f218 from the tick F+0x5c.
        case 0x94f4ca: {
          const c = m.u32(p + 0xac4);
          esi = c;
          if (m.u8(c + 0x8a1) === 0) { at = 0x94f7cc; continue; }
          const e = m.i32(c + 0x988);
          ebx = mt();
          const now = m.i32(ebx + 0xb0);
          F.w32(0x68, e);
          F.w32(0x5c, now);
          const a1 = A.pressureField(m, c, 0x8b0, false);
          const a2 = A.pressureField(m, c, 0x8b0, false);
          const q = div(Math.imul(a1, a2), 20);
          if (!(F.i32(0x68) < ((F.i32(0x5c) - q - 0x18) | 0))) { at = 0x94f7cc; continue; }
          if ((A.flag882Any(m, p, 6) & 0xffff) && m.i8(p + 0x9b8) >= 3) { at = 0x94f7cc; continue; }
          const v = (div((F.i32(0x68) - F.i32(0x5c)) | 0, 8) + 10) | 0;
          if (!(F.i32(0x3c) > v)) { at = 0x94f7cc; continue; }
          if (manLate(c)) {
            B.pointAt(fm, ball(), manTick(c), OUT4);
            esi = F.i32(0x14); edi = F.i32(0x18);
            at = 0x94f604; continue;
          }
          tick = (F.i32(0x5c) + 8) | 0;
          at = 0x94f312; continue;
        }
        // The holder with +0x8ad: to the target 009201d0 makes of the ball
        // spot, paced by the distance (0x410, 0x4010 with +0xaa7; near: 4
        // or 0x40 by 008c54f0), from 0xd4 with +0xaa7 near his own end
        // and under 0x78 away 4; 0x192; beyond 0x3c inside the line
        // (008ccfc0), 0x3c behind the ball spot or the other side's line.
        case 0x9573fd: {
          const t = mt();
          GT.targetWithSide(m, p, m.i32(t + 0x6d0), m.i32(t + 0x6d4), p + 0x8bc, p + 0x8c0, 0);
          const d = Mv.distanceTo(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0), 1);
          if (d > 0x190) {
            m.w32(p + 0x8c4, GT.halfPaces(m, p));
            m.w32(p + 0x8d8, m.u8(p + 0xaa7) !== 0 ? 0x4010 : 0x410);
          } else if (d > 0xc8) {
            m.w32(p + 0x8c4, Mv.paceB(m, p));
            m.w32(p + 0x8d8, m.u8(p + 0xaa7) !== 0 ? 0x4010 : 0x410);
          } else {
            m.w32(p + 0x8c4, Mv.paceC(m, p));
            m.w32(p + 0x8d8, m.u8(p + 0xaa7) !== 0 ? ((Mv.flag882(m, p) & 0xffff) ? 4 : 0x40) : 0x410);
          }
          if (m.u16(mt() + 6) >= 0xd4 && m.u8(p + 0xaa7) !== 0 &&
              (A.nearOwnEnd(m, p, m.i32(p + 0x8c0), 300) & 0xff) && d < 0x78) m.w32(p + 0x8d8, 4);
          m.w32(p + 0x8cc, 0x192);
          const g = H.lineMargin(m, p, m.u32(p + 0x6c), p + 0x8c0, 0);
          F.w32(0x38, g);
          if (g > -0x3c) {
            let y;
            if (fl()) {
              y = m.i32(mt() + 0x6d4);
              const line = m.i32(m.u32(p + 0x70) + 0x578);
              if (!(y > line)) y = line;
              y = (y - 0x3c) | 0;
            } else {
              y = m.i32(mt() + 0x6d4);
              const line = m.i32(m.u32(p + 0x70) + 0x578);
              if (!(y < line)) y = line;
              y = (y + 0x3c) | 0;
            }
            m.w32(p + 0x8c0, y);
          }
          at = 0x957562; continue;
        }
        // Not on 0x1a6 nor on his man on the ball: in the attacked box only
        // after his man or nobody; with a run allowed, not too fast (0xc8),
        // F+0x3c plus a draw on +0xbf4 over a tenth-speed draw and (before
        // 0xdb) the ball spot within 20 * F+0x3c + 500 of his end: as
        // 0094f218. Else 0094fb0c.
        case 0x94f7cc: {
          if (m.u8(p + 0x9b8) !== 1 && (JC.inAttackedBoxHere(m, p) & 0xff)) {
            const a = m.u32(p + 0xaac);
            if (a !== 0 && a !== esi) { at = 0x950100; continue; }
          }
          m.w32(TEMP_A, R.randLogged(m, p, div(m.i32(p + 0x64), 10)));
          const k = A.roll(m, p, 0xbf4, 2);
          m.w32(TEMP_B, k);
          ebx = F.i32(0x3c);
          if (!H.runAllowed(m, p)) { at = 0x94fb0c; continue; }
          if (m.i32(p + 0x64) > 0xc8) { at = 0x94fb0c; continue; }
          if (!(((ebx + k) | 0) > m.i32(TEMP_A))) { at = 0x94fb0c; continue; }
          const t = mt();
          if (m.u16(t + 6) < 0xdb) {
            const x1 = m.i32(p + 0x80);
            const ey = Mv.endYUnflipped(m, p);
            const d = B.distanceBetween(m.i32(t + 0x6d0), m.i32(t + 0x6d4), x1, ey);
            if (d >= ((Math.imul(ebx, 5) + 0x7d) * 4 | 0)) { at = 0x94fb0c; continue; }
          }
          at = 0x94f891; continue;
        }
        // (0094fb4d is the same code as 0094f891.)
        case 0x94f891:
        case 0x94fb4d: {
          const c = m.u32(p + 0xac4);
          if (manLate(c)) {
            B.pointAt(fm, ball(), manTick(c), OUT4);
            esi = F.i32(0x14); edi = F.i32(0x18);
            at = 0x94f959; continue;
          }
          tick = (m.i32(mt() + 0xb0) + 8) | 0;
          at = 0x94f9ac; continue;
        }
        // A draw of 0xc8 under F+0x3c, speed at most 10 * F+0x3c, not the 6
        // bits with F+0x24: as 0094f891. Else 0094fd1d.
        case 0x94fb0c: {
          const r = R.randLogged(m, p, 0xc8);
          m.w32(TEMP_A, r);
          if (!(ebx > r)) { at = 0x94fd1d; continue; }
          if (m.i32(p + 0x64) > Math.imul(ebx, 10)) { at = 0x94fd1d; continue; }
          if ((A.flag882Any(m, p, 6) & 0xffff) && F.i32(0x24) !== 0) { at = 0x94fd1d; continue; }
          at = 0x94fb4d; continue;
        }
        // F+0x3c; not on 0x198 / 0x19a; his man ours by +0xaa8 (+0x9b9
        // under 3, speed under 0xc8) or +0x9b9 1; a fast player (0x3c) at
        // least half his speed away in y; no line flag; the man not due
        // now; our target (his man, or any without +0x9ba) not out of his
        // own end box near the far end; the man nearer his goal than we
        // are to ours (00905080 / 00905040): towards where he is, spun
        // 0x32 (0094fed1).
        case 0x94fd1d: {
          if (ebx === 0) { at = 0x950100; continue; }
          const v = m.i32(p + 0x8f4);
          if (v === 0x198 || v === 0x19a) { at = 0x950100; continue; }
          const c = m.u32(p + 0xac4);
          if (!(m.u32(p + 0xaa8) === c && m.i8(p + 0x9b9) < 3 && m.i32(p + 0x64) < 0xc8) &&
              m.u8(p + 0x9b9) !== 1) { at = 0x950100; continue; }
          if (m.i32(p + 0x64) >= 0x3c) {
            const g = absd(m, m.i32(p + 0x4c) - m.i32(c + 0x4c));
            if (!(g > div(m.i32(p + 0x64), 2))) { at = 0x950100; continue; }
          }
          if (A.flagWithLine(m, p, 0x882, 6) & 0xffff) { at = 0x950100; continue; }
          const c2 = m.u32(p + 0xac4);
          if (m.i32(c2 + 0x34) === m.i32(mt() + 0xb0)) { at = 0x950100; continue; }
          const a = m.u32(p + 0xaac);
          if ((a === c2 || m.u8(p + 0x9ba) === 0) && a !== 0 && (AP.notInOwnEndBox(m, a) & 0xff) &&
              (A.nearFarEnd(m, a, m.i32(a + 0x4c), 300) & 0xff)) { at = 0x950100; continue; }
          const g1 = A.toGoal(m, c2, false);
          if (A.toGoal(m, p, true) >= g1) { at = 0x950100; continue; }
          const c3 = m.u32(p + 0xac4);
          if (manLate(c3)) {
            B.pointAt(fm, ball(), manTick(c3), OUT4);
            edi = F.i32(0x18); esi = F.i32(0x14);
            at = 0x94fed1; continue;
          }
          tick = (m.i32(mt() + 0xb0) + 8) | 0;
          at = 0x94ff27; continue;
        }
        case 0x94fed1: {
          towardSpot();
          const ey = Mv.endYUnflipped(m, p);
          const h = KP.angleFull(m, edi, esi, m.i32(p + 0x80), ey);
          F.w32(0x1c, h);
          m.w32(p + 0x8bc, (B.spinDriftX(m, h, 0x32) + F.i32(0x18)) | 0);
          m.w32(p + 0x8c0, (B.spinDriftY(m, F.i32(0x1c), 0x32) + F.i32(0x14)) | 0);
          at = 0x94faf7; continue;
        }
        case 0x9500db:
          m.w32(p + 0x8d8, 4);
          at = 0x9500e5; continue;
        case 0x9500e5:
          m.w32(p + 0x8cc, 0x1a6);
          m.w8(p + 0x8de, m.u8(m.u32(p + 0xac4) + 0x830));
          m.w32(p + 0x8d0, (m.i32(mt() + 0xb0) + 1) | 0);
          at = 0x957562; continue;
        // ---- P3-C7: 00950100 onwards ----
        // A fast player (0xc8) not on +0x9b8 1, with the ball in flight to
        // the spot (no 6 bits, or the spot or the ball in the attacked box)
        // more than 8 ticks off and him within 0xc8 of where it lands:
        // 009501ce. Else 00950192.
        case 0x950100: {
          if (m.i32(p + 0x64) < 0xc8 || m.u8(p + 0x9b8) === 1) { at = 0x9501ce; continue; }
          const t = mt();
          const b = m.u32(t + 0x68);
          if (Q.ballFlag3f20(m, b) & 0xff) {
            let go = !(A.flag882Any(m, p, 6) & 0xffff);
            if (!go) go = !!(G.inAttackedBox(m, p, m.i32(t + 0x6d0), m.i32(t + 0x6d4)) & 0xff);
            if (!go) go = !!(G.inAttackedBox(m, p, m.i32(b + 0x30), m.i32(b + 0x34)) & 0xff);
            if (go) {
              const e = m.i32(b + 4);
              if (((B.lastTick(m, b) - e) | 0) > 8) {
                const b2 = ball();
                if ((Mv.distanceTo(m, p, m.i32(b2 + 0x3c), m.i32(b2 + 0x40), 1) | 0) < 0xc8) { at = 0x9501ce; continue; }
              }
            }
          }
          at = 0x950192; continue;
        }
        // Who he presses (+0xaac, else his pressure man) the toucher: on;
        // else not nearest to the ball: 00950795.
        case 0x950192: {
          const a = m.u32(p + 0xaac);
          if (a !== 0) {
            if (a === m.u32(mt() + 0x42408)) { at = 0x9501ce; continue; }
          } else {
            const s = m.u32(mt() + 0x42408);
            if ((A.pressureField(m, p, 0x8b4, false) >>> 0) === s) { at = 0x9501ce; continue; }
          }
          if (!(BN.nearestToBall(m, p) & 0xff)) { at = 0x950795; continue; }
          at = 0x9501ce; continue;
        }
        // 00950795 when: the 6 bits away from his own end, over 0xc8 from
        // the team's +0x52c man in y, speed over 0x32, F+0x2c, the team's
        // +0x444 man without +0x890; his own man +0xac4 with a holder or
        // speed; a wall to form; in the attacked box not facing the far
        // end (0xb4), not late, not on an action of the set, speed, and
        // +0x9b8 over 1 (or 1 with +0xaa7 and the spot nearer his end
        // than the ball's landing point).
        case 0x9501ce: {
          if ((A.flag882Any(m, p, 6) & 0xffff) && !(A.nearOwnEnd(m, p, m.i32(p + 0x4c), 0x1c2) & 0xff)) {
            const k = m.u32(team() + 0x52c);
            const g = absd(m, (m.i32(p + 0x4c) - m.i32(k + 0x4c)) | 0);
            if (g > 0xc8 && m.i32(p + 0x64) > 0x32 && F.i32(0x2c) !== 0 &&
                m.u8(m.u32(team() + 0x444) + 0x890) === 0) { at = 0x950795; continue; }
          }
          const c = m.u32(p + 0xac4);
          if (c !== 0 && m.u32(c + 0x6c) === team()) {
            if (m.u32(mt() + 0x423f8) !== 0) { at = 0x950795; continue; }
            if (m.i32(p + 0x64) !== 0) { at = 0x950795; continue; }
          }
          if (m.u32(mt() + 0x42680) !== 0) { at = 0x950795; continue; }
          if (!(JC.inAttackedBoxHere(m, p) & 0xff)) { at = 0x95036b; continue; }
          const x = m.i32(p + 0x80);
          if (A.facing(m, p, x, Mv.endYFlipped(m, p), 0xb4, 0) & 0xff) { at = 0x95036b; continue; }
          if (LATE5(m.i32(p + 0x8f4))) { at = 0x95036b; continue; }
          if (A.actionInSet(m.i32(p + 0x8f4)) & 0xff) { at = 0x95036b; continue; }
          if (m.i32(p + 0x64) === 0) { at = 0x95036b; continue; }
          const v = m.i8(p + 0x9b8);
          if (v > 1) { at = 0x950795; continue; }
          if (v !== 1) { at = 0x95036b; continue; }
          if (m.u8(p + 0xaa7) === 0) { at = 0x9503f9; continue; }
          const t = mt();
          const x1 = m.i32(p + 0x80);
          const b = m.u32(t + 0x68);
          const d1 = B.distanceBetween(m.i32(t + 0x6d0), m.i32(t + 0x6d4), x1, Mv.endYUnflipped(m, p));
          const d2 = B.distanceBetween(m.i32(b + 0x3c), m.i32(b + 0x40), x1, Mv.endYUnflipped(m, p));
          if ((d1 | 0) < (d2 | 0)) { at = 0x950795; continue; }
          at = 0x95036b; continue;
        }
        // With +0xaa7 (and speed, or outside the far box): 00950795 unless
        // the toucher is theirs (or none with +0x9b8 under 3), he is in
        // the attacked box or the team's +0x52c man, or late at speed
        // 0x1e at most.
        case 0x95036b: {
          if (m.u8(p + 0xaa7) !== 0) {
            const e = m.i32(p + 0x64);
            if (e !== 0 || !(A.farBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c), 0xb4, 0xdc) & 0xff)) {
              const q = m.u32(mt() + 0x42408);
              let on = false;
              if (q !== 0 && m.u32(q + 0x6c) === m.u32(p + 0x70)) on = true;
              else if (q === 0 && m.i8(p + 0x9b8) < 3) on = true;
              if (!on && !(JC.inAttackedBoxHere(m, p) & 0xff) && m.u32(team() + 0x52c) !== p) {
                if (!LATE5(m.i32(p + 0x8f4))) { at = 0x950795; continue; }
                if (e > 0x1e) { at = 0x950795; continue; }
              }
            }
          }
          at = 0x9503f9; continue;
        }
        // Our +0x42414 man with the ball past the line, he the +0x42410 man
        // of a restart (not late), our +0x42410 man with the ball due over
        // 0x10 ticks on (he not in the attacked box) or the box with the
        // +0x11c spot outside it and +0x6d8 over 0xf: 00950795.
        case 0x9503f9: {
          const t = mt();
          const q = m.u32(t + 0x42414);
          if (q !== 0 && m.u32(q + 0x6c) === team()) {
            if (L4.ballPastLine(m, p, team()) & 0xff) { at = 0x950795; continue; }
          }
          const c = m.u32(t + 0x42410);
          if (c === p && m.u32(t + 0x14c) !== 0 && !LATE5(m.i32(p + 0x8f4))) { at = 0x950795; continue; }
          if (c !== 0 && m.u32(c + 0x6c) === team()) {
            if (m.i32(p + 0x64) !== 0) {
              const t2 = mt();
              if ((B.lastTick(m, m.u32(t2 + 0x68)) | 0) > ((m.i32(t2 + 0xb0) + 0x10) | 0) &&
                  !(JC.inAttackedBoxHere(m, p) & 0xff)) { at = 0x950795; continue; }
            }
            if ((JC.inAttackedBoxHere(m, p) & 0xff) &&
                !(G.inAttackedBox(m, p, m.i32(t + 0x11c), m.i32(t + 0x120)) & 0xff) &&
                m.i32(t + 0x6d8) > 0xf) { at = 0x950795; continue; }
          }
          at = 0x9504ca; continue;
        }
        // Slow (0xf), +0x6d8 under 0x1e, the +0x42410 man not slow with bit
        // 1: the challenge unless (with speed, +0x6d8 over 10, not late)
        // the ball heads within 0x28 of him or he faces the far end (0x4b)
        // short of +0x84: then 0095060f.
        case 0x9504ca: {
          const t = mt();
          ebx = m.i32(p + 0x64);
          if (ebx > 0xf) { at = 0x95060f; continue; }
          if (m.i32(t + 0x6d8) >= 0x1e) { at = 0x95060f; continue; }
          edi = m.u32(t + 0x42410);
          if (edi !== 0 && (m.u8(edi + 0x882) & 1) && m.i32(edi + 0x64) < 0x1e) { at = 0x95060f; continue; }
          if (ebx !== 0 && m.i32(t + 0x6d8) > 0xa && !LATE5(m.i32(p + 0x8f4))) {
            const bh = m.u16(m.u32(t + 0x68) + 0x3eec);
            if (i16(B.headingDifference(m, m.u16(p + 0x50), bh)) < 0x28) { at = 0x95060f; continue; }
            const x = m.i32(p + 0x80);
            if ((A.facing(m, p, x, Mv.endYUnflipped(m, p), 0x4b, 0) & 0xff) &&
                (A.shortOf84(m, p, m.i32(p + 0x4c)) & 0xff)) { at = 0x95060f; continue; }
          }
          at = 0x95058f; continue;
        }
        // The challenge (0091cd80, 0x10): its order unless none, 0x259 or
        // 0x2bc; then 0x19f for a late player (0xf) not due yet with the
        // ball's tick before his +0x24.
        case 0x95058f: {
          m.w32(p + 0x8d8, 0x10);
          const r = CH.chooseChallenge(m, p, p + 0x8c8);
          m.w32(p + 0x8cc, r);
          if (r !== 0x259 && r !== 0 && r !== 0x2bc) { at = 0x957562; continue; }
          if (LATE3(m.i32(p + 0x8f4)) && m.i32(p + 0x64) > 0xf) {
            const t = mt();
            if (m.i32(p + 0x8d0) > m.i32(t + 0xb0) && m.i32(m.u32(t + 0x68) + 4) < m.i32(p + 0x24)) {
              m.w32(p + 0x8cc, 0x19f);
              at = 0x957562; continue;
            }
          }
          at = 0x950619; continue;
        }
        case 0x95060f:
          m.w32(p + 0x8cc, 0);
          at = 0x950619; continue;
        // The ball in flight to the spot (+0x6d8 under 0x14, +0x6dc over
        // 300): on the spot 0x2bc, or kept on 0x2bc.
        case 0x950619: {
          const t = mt();
          if (m.i32(t + 0x6d8) < 0x14 && (Q.ballFlag3f20(m, m.u32(t + 0x68)) & 0xff) && m.i32(t + 0x6dc) > 0x12c) {
            edi = 0;
            if (Mv.distanceTo(m, p, m.i32(t + 0x6d0), m.i32(t + 0x6d4), 0) === 0) {
              m.w32(p + 0x8c8, 0);
              m.w32(p + 0x8cc, 0x2bc);
              at = 0x957562; continue;
            }
            if (m.i32(p + 0x8cc) === 0x2bc) { m.w32(p + 0x8c8, 0); at = 0x957562; continue; }
          }
          at = 0x950685; continue;
        }
        // Late (3), due, a toucher, MATCH+0x1ec ahead: beaten to it by more
        // than 0xf and his speed (0090f5c0): morale, the event 0x211d (with
        // +0x6d8 over 0xf; from 0xca also +0xc60 byte 0x38) or 0x211e, and
        // the last touch.
        case 0x950685: {
          if (LATE3(m.i32(p + 0x8f4))) {
            const t = mt();
            const now = m.i32(t + 0xb0);
            if (!(m.i32(p + 0x8d0) > now) && m.u32(t + 0x42408) !== 0 && m.i32(t + 0x1ec) > now) {
              const fd = FD.feetDistance(m, p, (now + 1) | 0) | 0;
              m.w32(TEMP_B, fd);
              if (fd > 0xf && fd > m.i32(p + 0x64)) {
                A.moraleChange(m, p, (-m.i32(mt() + 0xa0e2c)) | 0);
                if (m.i32(mt() + 0x6d8) > 0xf) {
                  EV.playerEvent(m, p, 0x211d, 0, 0);
                  if (m.u16(mt() + 6) >= 0xca) {
                    const g = m.u32(p + 0xc60);
                    m.w8(g + 0x38, (m.u8(g + 0x38) + 1) & 0xff);
                  }
                } else EV.playerEvent(m, p, 0x211e, 0, 0);
                const v = m.i32(p + 0x8f4);
                A.setLastTouch(m, mt(), p, v);
              }
            }
          }
          at = 0x950748; continue;
        }
        // A restart pending (+0x5ec0) on 0x4b0 / 0x4b1: before 0xcc the
        // order is that action (0094cc1a); from 0xcc the 40 bytes from
        // +0x8e4 go to +0x8bc.
        case 0x950748: {
          const t = mt();
          if (m.u32(t + 0x5ec0) === 0) { at = 0x951487; continue; }
          eax = m.i32(p + 0x8f4);
          if (eax !== 0x4b0 && eax !== 0x4b1) { at = 0x951487; continue; }
          if (m.u16(t + 6) < 0xcc) { at = 0x94cc1a; continue; }
          for (let k = 0; k < 40; k += 4) m.w32(p + 0x8bc + k, m.i32(p + 0x8e4 + k));
          at = 0x957562; continue;
        }
        case 0x94cc1a:
          m.w32(p + 0x8cc, eax);
          at = 0x957562; continue;
        // A draw on +0xbf4 (TEMP_A); with his man +0xac4 (and no +0x890
        // unless F+0x2c plus the draw is 0) and pressure +0x8b0: 00950748
        // when the man he presses is far (0x96, with the draw) and better
        // (+0x808, +0xa8c over 6000) and the gap closing under 0xf, or
        // with bit 1. With the line flag and +0xaa7, the spot not near the
        // far end, (from 0xd5) within 0x78 of their line and the spot
        // 0x96 short of it: a draw of 20 less +0xbac's under +0x348 and
        // a wing to go down (+0x887 3: not wide defending, no corner, from
        // 0xd5 the spot not short of the line; else +0x887 6: not wide,
        // no corner, from 0xd5 the spot not wide) by +0xb94 * +0xbf4 over
        // a draw of 20: out to the wing 0x78 in, on their line, if more
        // than 0xc8 from the spot (0x1ad). Else 00950ad1.
        case 0x950795: {
          const k = A.roll(m, p, 0xbf4, 2);
          m.w32(TEMP_A, k);
          if (m.u32(p + 0xac4) === 0) { at = 0x950748; continue; }
          if (m.i32(p + 0x890) !== 0 && ((F.i32(0x2c) + k) | 0) !== 0) { at = 0x950748; continue; }
          if (A.pressureField(m, p, 0x8b0, false) === 0) { at = 0x950748; continue; }
          const a = m.u32(p + 0xaac);
          if (a !== 0 && m.i32(TEMP_A) !== 0 && (Mv.distanceTo(m, p, m.i32(a + 0x48), m.i32(a + 0x4c), 1) | 0) > 0x96) {
            const a2 = m.u32(p + 0xaac);
            if (m.i16(a2 + 0x808) > m.i16(team() + 0x24) && m.i32(a2 + 0xa8c) > 0x1770 &&
                (A.closingDistance(m, p) | 0) < 0xf) { at = 0x950748; continue; }
          }
          if (m.u8(p + 0x882) & 1) { at = 0x950748; continue; }
          edi = 0xd5;
          if (!(Mv.flag882(m, p) & 0xffff)) { at = 0x950ad1; continue; }
          if (m.u8(p + 0xaa7) === 0) { at = 0x950ad1; continue; }
          const t = mt();
          if (A.nearFarEnd(m, p, m.i32(t + 0x6d4), 300) & 0xff) { at = 0x950ad1; continue; }
          if (m.u16(t + 6) >= 0xd5) {
            const g = absd(m, (m.i32(p + 0x4c) - m.i32(m.u32(p + 0x70) + 0x578)) | 0);
            if (g >= 0x78) { at = 0x950ad1; continue; }
          }
          if (fl()) {
            if (!(((m.i32(mt() + 0x6d4) + 0x96) | 0) < m.i32(m.u32(p + 0x70) + 0x578))) { at = 0x950ad1; continue; }
          } else if (!(((m.i32(mt() + 0x6d4) - 0x96) | 0) > m.i32(m.u32(p + 0x70) + 0x578))) { at = 0x950ad1; continue; }
          m.w32(TEMP_A, R.randLogged(m, p, 0x14));
          const kb = A.rollBac(m, p);
          m.w32(TEMP_A, (m.i32(TEMP_A) - kb) | 0);
          if (!((A.roll(m, p, 0x348, 0) | 0) > m.i32(TEMP_A))) { at = 0x950ad1; continue; }
          let x;
          if ((m.u8(p + 0x887) & 3) && !(A.wideDefending(m, p, m.i32(p + 0x48)) & 0xff) &&
              S.cornerCount(m, p, 1, false) === 0 &&
              !(m.u16(mt() + 6) >= 0xd5 && (H.shortOfLine(m, p, m.i32(mt() + 0x6d0)) & 0xff))) {
            m.w32(TEMP_A, A.roll(m, p, 0xb94, 2));
            m.w32(TEMP_A, Math.imul(A.roll(m, p, 0xbf4, 2), m.i32(TEMP_A)));
            if (!(m.i32(TEMP_A) > (R.randLogged(m, p, 0x14) | 0))) { at = 0x950ad1; continue; }
            x = fl() ? 0x78 : (m.i32(p + 0x7c) - 0x78) | 0;
          } else {
            if (!(m.u8(p + 0x887) & 6)) { at = 0x950ad1; continue; }
            if (A.wideAttacking(m, p, m.i32(p + 0x48)) & 0xff) { at = 0x950ad1; continue; }
            if (S.cornerCount(m, p, 1, true) !== 0) { at = 0x950ad1; continue; }
            if (m.u16(mt() + 6) >= 0xd5 && (A.wideAttacking(m, p, m.i32(mt() + 0x6d0)) & 0xff)) { at = 0x950ad1; continue; }
            m.w32(TEMP_A, A.roll(m, p, 0xb94, 2));
            m.w32(TEMP_A, Math.imul(A.roll(m, p, 0xbf4, 2), m.i32(TEMP_A)));
            if (!(m.i32(TEMP_A) > (R.randLogged(m, p, 0x14) | 0))) { at = 0x950ad1; continue; }
            x = fl() ? (m.i32(p + 0x7c) - 0x78) | 0 : 0x78;
          }
          m.w32(p + 0x8bc, x);
          const line = m.i32(m.u32(p + 0x70) + 0x578);
          m.w32(p + 0x8c0, line);
          const t2 = mt();
          if (!((B.distanceBetween(m.i32(p + 0x8bc), line, m.i32(t2 + 0x6d0), m.i32(t2 + 0x6d4)) | 0) > 0xc8)) { at = 0x950ad1; continue; }
          m.w32(p + 0x8c4, Mv.paceA(m, p));
          m.w32(p + 0x8d8, 0x10);
          m.w32(p + 0x8cc, 0x1ad);
          at = 0x957562; continue;
        }
        // Before 0xd5 (di), no 0x700 bits, +0x9ba, not too fast (0xc8),
        // the 0xf bits, +0xaa7, the spot not near the far end, his man
        // +0xac4 outside his own end box, the spot 0x96 short of their
        // line, and a draw of 20 less +0xbac (less 5 and +0xb94 with the
        // 0x20 bit of +0xc6c) under +0x348: out to the wing the 0x80 bit
        // and his man beside the post name (no corner), or the 0x800 bit
        // (the other wing), 0x1af. Else 00950cd0.
        case 0x950ad1: {
          const t = mt();
          if (m.u16(t + 6) >= (edi & 0xffff)) { at = 0x950cd0; continue; }
          if (H.flag882Mask(m, p, 0x700) & 0xffff) { at = 0x950cd0; continue; }
          if (m.u8(p + 0x9ba) === 0) { at = 0x950cd0; continue; }
          if (m.i32(p + 0x64) > 0xc8) { at = 0x950cd0; continue; }
          if (!(A.flag882Any(m, p, 0xf) & 0xffff)) { at = 0x950cd0; continue; }
          if (m.u8(p + 0xaa7) === 0) { at = 0x950cd0; continue; }
          edi = m.i32(t + 0x6d4);
          if (A.nearFarEnd(m, p, edi, 300) & 0xff) { at = 0x950cd0; continue; }
          if (m.u32(p + 0xac4) === 0) { at = 0x950cd0; continue; }
          if (!(AP.notInOwnEndBox(m, m.u32(p + 0xac4)) & 0xff)) { at = 0x950cd0; continue; }
          if (fl()) {
            if (!(((edi + 0x96) | 0) < m.i32(m.u32(p + 0x70) + 0x578))) { at = 0x950cd0; continue; }
          } else if (!(((edi - 0x96) | 0) > m.i32(m.u32(p + 0x70) + 0x578))) { at = 0x950cd0; continue; }
          m.w32(TEMP_A, R.randLogged(m, p, 0x14));
          const kb = A.rollBac(m, p);
          m.w32(TEMP_A, (m.i32(TEMP_A) - kb) | 0);
          if (m.u32(p + 0xc6c) & 0x20) {
            const k = A.roll(m, p, 0xb94, 2);
            m.w32(TEMP_A, (m.i32(TEMP_A) + ((-5 - k) | 0)) | 0);
          }
          if (!((A.roll(m, p, 0x348, 0) | 0) > m.i32(TEMP_A))) { at = 0x950cd0; continue; }
          let x;
          if ((H.flag882Bit80(m, p) & 0xffff) && (A.wideAttacking(m, p, m.i32(p + 0x48)) & 0xff) &&
              (AP.besidePost(m, m.u32(p + 0xac4), m.i32(m.u32(p + 0xac4) + 0x48), 1) & 0xff) &&
              S.cornerCount(m, p, 0, false) === 0) {
            x = fl() ? 0x78 : (m.i32(p + 0x7c) - 0x78) | 0;
          } else {
            if (!(H.flag882Mask(m, p, 0x800) & 0xffff)) { at = 0x950cd0; continue; }
            if (!(A.wideDefending(m, p, m.i32(p + 0x48)) & 0xff)) { at = 0x950cd0; continue; }
            const c = m.u32(p + 0xac4);
            if (!(AP.besidePost(m, c, m.i32(c + 0x48), 0) & 0xff)) { at = 0x950cd0; continue; }
            if (S.cornerCount(m, p, 0, true) !== 0) { at = 0x950cd0; continue; }
            x = fl() ? (m.i32(p + 0x7c) - 0x78) | 0 : 0x78;
          }
          m.w32(p + 0x8bc, x);
          m.w32(p + 0x8c0, m.i32(m.u32(p + 0x70) + 0x578));
          m.w32(p + 0x8c4, Mv.paceA(m, p));
          m.w32(p + 0x8d8, 0x10);
          m.w32(p + 0x8cc, 0x1af);
          at = 0x957562; continue;
        }
        // The open-cell flags (esi): 0x212, 0xa12 from 0xd1 near the far
        // end (0x1c2). His man +0xac4 with +0x9c0 and he near the far end:
        // F+0x13 set, 00951105. From 0xd5 the 6 bits short of +0x84: out
        // (00951487). From 0xca with +0xaa7 and the 8 bit of +0xc6c:
        // 00951105 (with 0x400 from 0xd1 near the far end). His man ours,
        // outside his end box, near the far end, with the line flag:
        // 00950dc8 after 00905080; else 00950f49.
        case 0x950cd0: {
          const v = m.u16(mt() + 6);
          ebx = ((ebx & ~0xffff) | v) | 0;
          esi = 0x212;
          if (v >= 0xd1 && (A.nearFarEnd(m, p, m.i32(p + 0x4c), 0x1c2) & 0xff)) esi = 0xa12;
          edi = m.u32(p + 0xac4);
          if (edi !== 0 && m.u8(edi + 0x9c0) !== 0 && (A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) & 0xff)) {
            F.w8(0x13, 1);
            at = 0x951105; continue;
          }
          if (v >= 0xd5 && (A.flag882Any(m, p, 6) & 0xffff) && (A.shortOf84(m, p, m.i32(p + 0x4c)) & 0xff)) { at = 0x951487; continue; }
          if (v >= 0xca && m.u8(p + 0xaa7) !== 0 && (m.u32(p + 0xc6c) & 8)) {
            if (v >= 0xd1 && (A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) & 0xff)) esi |= 0x400;
            at = 0x951105; continue;
          }
          if (edi === 0 || m.u32(edi + 0x6c) !== team()) { at = 0x950f49; continue; }
          if (!(AP.notInOwnEndBox(m, edi) & 0xff)) { at = 0x950f49; continue; }
          if (!(A.nearFarEnd(m, edi, m.i32(edi + 0x4c), 300) & 0xff)) { at = 0x950f49; continue; }
          if (!(Mv.flag882(m, p) & 0xffff)) { at = 0x950f49; continue; }
          A.toGoal(m, p, false);
          at = 0x950dc8; continue;
        }
        // A draw of 20 + 12 against the closing distance plus +0xb94 (esi);
        // with +0xaa7, not the team's +0x52c man, no line flag, and ahead
        // of the draw (or the team's +0x444 man's +0x890, or +0x570):
        // 0095136a on a zero draw of 10 plus twice +0xbf4, or with the 0x20
        // bit a draw of esi + 5 over one of 20; else a draw on 0x1c2 less
        // 20 times the closing distance against its square less 12 plus
        // +0xba0 * +0xb94: 009512d6 at most; without the 6 bits with the
        // line 00951269; else past +0x84 at the spot and a zero draw of
        // 0xc8: 0095136a. Else 00950748.
        case 0x950dc8: {
          m.w32(TEMP_A, (R.randLogged(m, p, 0x14) + 0xc) | 0);
          esi = A.closingDistance(m, p) | 0;
          esi = (esi + A.roll(m, p, 0xb94, 2)) | 0;
          if (m.u8(p + 0xaa7) === 0) { at = 0x950748; continue; }
          edi = team();
          if (m.u32(edi + 0x52c) === p) { at = 0x950748; continue; }
          if (Mv.flag882(m, p) & 0xffff) { at = 0x950748; continue; }
          if (!(esi > m.i32(TEMP_A)) && m.u8(m.u32(edi + 0x444) + 0x890) === 0 &&
              m.u8(edi + 0x570) === 0) { at = 0x950748; continue; }
          m.w32(TEMP_A, R.randLogged(m, p, 0xa));
          m.w32(TEMP_A, (m.i32(TEMP_A) + A.roll(m, p, 0xbf4, 2)) | 0);
          m.w32(TEMP_A, (m.i32(TEMP_A) + A.roll(m, p, 0xbf4, 2)) | 0);
          if (m.i32(TEMP_A) === 0) { at = 0x95136a; continue; }
          m.w32(TEMP_A, R.randLogged(m, p, (esi + 5) | 0));
          esi = R.randLogged(m, p, 0x14) | 0;
          m.w32(TEMP_B, esi);
          if ((m.u32(p + 0xc6c) & 0x20) && m.i32(TEMP_A) > esi) { at = 0x95136a; continue; }
          esi = A.closingDistance(m, p) | 0;
          m.w32(TEMP_A, R.randLogged(m, p, (0x1c2 - Math.imul(esi, 20)) | 0));
          edi = A.rollBa0(m, p) | 0;
          const q = Math.imul(A.roll(m, p, 0xb94, 2), edi);
          const s12 = (esi - 0xc) | 0;
          if (!(((Math.imul(s12, s12) + q) | 0) > m.i32(TEMP_A))) { at = 0x9512d6; continue; }
          if (!(A.flagWithLine(m, p, 0x882, 6) & 0xffff)) { at = 0x951269; continue; }
          esi = R.randLogged(m, p, 0xc8) | 0;
          m.w32(TEMP_A, esi);
          const t = mt();
          if (!(A.pastOf84(m, p, m.i32(t + 0x6d4)) & 0xff)) { at = 0x950748; continue; }
          if (esi !== 0) { at = 0x950748; continue; }
          at = 0x95136a; continue;
        }
        // Before 0xd1 TEMP_A = +0xb94 * +0xbf4. With +0xaa7 and no bit 1:
        // a draw on +0xb94 (with the 8 bit of +0xc6c nonzero: 00951105;
        // no 0xf bits nor line flag and over 10 less half the closing
        // distance: 00951105), +0xbf4 with the line far from the far end
        // (0x1c2) and F+0x24 + F+0x2c over 5: 00950dc8; with the 0xf bits
        // the spot near the far end (0x1c2) with his man, or on 0x194
        // before his +0x34; a draw of 0x32 under +0x8b0, one of 20 under
        // +0xb94; with the 0x60 flag, away from the far end, the spot no
        // nearer the far end than he: 00951105. Else 00950dc8.
        case 0x950f49: {
          if ((ebx & 0xffff) < 0xd1) {
            m.w32(TEMP_A, A.roll(m, p, 0xb94, 2));
            m.w32(TEMP_A, Math.imul(A.roll(m, p, 0xbf4, 2), m.i32(TEMP_A)));
          }
          if (m.u8(p + 0xaa7) === 0) { at = 0x950dc8; continue; }
          if (m.u8(p + 0x882) & 1) { at = 0x950dc8; continue; }
          edi = A.roll(m, p, 0xb94, 2) | 0;
          m.w32(TEMP_A, edi);
          if ((m.u32(p + 0xc6c) & 8) && edi !== 0) { at = 0x951105; continue; }
          if (!(A.flag882Any(m, p, 0xf) & 0xffff) && !(Mv.flag882(m, p) & 0xffff)) {
            if (edi > ((10 - div(A.closingDistance(m, p) | 0, 2)) | 0)) { at = 0x951105; continue; }
          }
          edi = A.roll(m, p, 0xbf4, 2) | 0;
          m.w32(TEMP_A, edi);
          if ((A.flagWithLine(m, p, 0x882, 6) & 0xffff) && !(A.nearFarEnd(m, p, m.i32(p + 0x4c), 0x1c2) & 0xff) &&
              ((F.i32(0x24) + F.i32(0x2c) + edi) | 0) > 5) { at = 0x950dc8; continue; }
          if (A.flag882Any(m, p, 0xf) & 0xffff) {
            edi = mt();
            if (!((A.nearFarEnd(m, p, m.i32(edi + 0x6d4), 0x1c2) & 0xff) && m.u32(p + 0xac4) !== 0)) {
              if (m.i32(p + 0x8f4) !== 0x194) { at = 0x950dc8; continue; }
              if (m.i32(edi + 0xb0) >= m.i32(p + 0x34)) { at = 0x950dc8; continue; }
            }
          }
          m.w32(TEMP_A, R.randLogged(m, p, 0x32));
          if (!((A.pressureField(m, p, 0x8b0, false) | 0) > m.i32(TEMP_A))) { at = 0x950dc8; continue; }
          m.w32(TEMP_A, R.randLogged(m, p, 0x14));
          if (!((A.roll(m, p, 0xb94, 2) | 0) > m.i32(TEMP_A))) { at = 0x950dc8; continue; }
          if (!(QC.hasFlag60(m, p) & 0xffff)) { at = 0x951105; continue; }
          if (A.nearFarEnd(m, p, m.i32(p + 0x4c), 0x1c2) & 0xff) { at = 0x951105; continue; }
          ebx = m.i32(p + 0x80);
          edi = mt();
          const ey = Mv.endYFlipped(m, p);
          edi = B.distanceBetween(m.i32(edi + 0x6d0), m.i32(edi + 0x6d4), ebx, ey) | 0;
          if ((A.toGoal(m, p, false) | 0) > edi) { at = 0x950dc8; continue; }
          at = 0x951105; continue;
        }
        // An open cell (00909a90, flags esi) into F+0x28 / F+0x20, marked
        // with the tick in the match's grid (+0x74c, 0x68 a cell): with
        // F+0x13 there at pace, 0x194 (0x40 with the 0x100 flag, else
        // 0x10), y beyond 0x3c inside the line brought back; else short of
        // +0x84 there, or (00950dc8 unless) 0x28 inside the line.
        case 0x951105: {
          if (!(OC.bestCell(fm, p, FBASE + 0x28, FBASE + 0x20, 0, esi, 0xffffffff, 0xffffffff) & 0xff)) { at = 0x950dc8; continue; }
          markCell(F.i32(0x28), F.i32(0x20));
          if (F.u8(0x13) !== 0) {
            m.w32(p + 0x8bc, F.i32(0x28));
            edi = p + 0x8c0;
            m.w32(edi, F.i32(0x20));
            m.w32(p + 0x8c4, Mv.paceA(m, p));
            esi = (esi & 0x100) ? 0x40 : 0x10;
            m.w32(p + 0x8d8, esi);
            m.w32(p + 0x8cc, 0x194);
            const g = H.lineMargin(m, p, team(), edi, 0);
            F.w32(0x38, g);
            if (!(g > 0x3c)) { at = 0x957562; continue; }
            if (fl()) m.w32(edi, (m.i32(edi) + ((0x3c - g) | 0)) | 0);
            else m.w32(edi, (m.i32(edi) + ((g - 0x3c) | 0)) | 0);
            at = 0x957562; continue;
          }
          edi = F.i32(0x28);
          if (A.shortOf84(m, p, F.i32(0x20)) & 0xff) {
            m.w32(p + 0x8bc, edi);
            m.w32(p + 0x8c0, F.i32(0x20));
            at = 0x951206; continue;
          }
          if (!((H.lineMargin(fm, p, team(), FBASE + 0x20, 0) | 0) < -0x28)) { at = 0x950dc8; continue; }
          m.w32(p + 0x8bc, F.i32(0x28));
          m.w32(p + 0x8c0, F.i32(0x20));
          at = 0x951206; continue;
        }
        case 0x951206:
          m.w32(p + 0x8c4, Mv.paceA(m, p));
          esi = (esi & 0x100) ? 0x40 : 0x10;
          m.w32(p + 0x8d8, esi);
          m.w32(p + 0x8cc, 0x194);
          at = 0x957562; continue;
        // No line flag: with the 6 bits a zero draw of 10 (a holder and
        // speed 300 at most) or of 0xc8, without them of 2 * (0x19 less
        // the closing distance esi): 0095136a. Else 00950748.
        case 0x951269: {
          let r;
          if (A.flag882Any(m, p, 6) & 0xffff) {
            if (m.u32(mt() + 0x423f8) !== 0 && !(m.i32(p + 0x64) > 0x12c)) r = R.randLogged(m, p, 0xa);
            else r = R.randLogged(m, p, 0xc8);
          } else r = R.randLogged(m, p, ((0x19 - esi) << 1) | 0);
          at = r !== 0 ? 0x950748 : 0x95136a; continue;
        }
        // The team's +0x444 man with +0x890 or +0x570: with the line flag a
        // zero draw of 0x1e away from his own end at the spot; else with
        // the 6 bits a zero draw of 3, without a draw of 2 not zero:
        // 0095136a. Else 00950748.
        case 0x9512d6: {
          const tm = team();
          if (m.u8(m.u32(tm + 0x444) + 0x890) === 0 && m.u8(tm + 0x570) === 0) { at = 0x950748; continue; }
          if (A.flagWithLine(m, p, 0x882, 6) & 0xffff) {
            esi = R.randLogged(m, p, 0x1e) | 0;
            m.w32(TEMP_A, esi);
            const t = mt();
            if (A.nearOwnEnd(m, p, m.i32(t + 0x6d4), 300) & 0xff) { at = 0x950748; continue; }
            if (esi !== 0) { at = 0x950748; continue; }
            at = 0x95136a; continue;
          }
          if (A.flag882Any(m, p, 6) & 0xffff) {
            if (R.randLogged(m, p, 3) !== 0) { at = 0x950748; continue; }
          } else if (R.randLogged(m, p, 2) === 0) { at = 0x950748; continue; }
          at = 0x95136a; continue;
        }
        // An open cell (0x202) into +0x8bc / +0x8c0 no farther from goal
        // than the far end is (00905080), marked in the grid, at pace,
        // 0x194 (0x10); past +0x84 there and (less 0x64 with +0x570) over
        // -0x28 inside the line: y 10 behind the spot or their line.
        case 0x95136a: {
          edi = p + 0x8c0; esi = p + 0x8bc;
          if (!(OC.bestCell(m, p, esi, edi, 0, 0x202, 0xffffffff, 0xffffffff) & 0xff)) { at = 0x951487; continue; }
          const ey = Mv.endYFlipped(m, p);
          ebx = B.distanceBetween(m.i32(esi), m.i32(edi), m.i32(p + 0x80), ey) | 0;
          if ((A.toGoal(m, p, false) | 0) < ebx) { at = 0x951487; continue; }
          markCell(m.i32(esi), m.i32(edi));
          m.w32(p + 0x8c4, Mv.paceA(m, p));
          m.w32(p + 0x8d8, 0x10);
          m.w32(p + 0x8cc, 0x194);
          if (!(A.pastOf84(m, p, m.i32(edi)) & 0xff)) { at = 0x957562; continue; }
          let g = H.lineMargin(m, p, team(), edi, 0);
          F.w32(0x38, g);
          if (m.u8(team() + 0x570) !== 0) { g = (g - 0x64) | 0; F.w32(0x38, g); }
          if (!(g > -0x28)) { at = 0x957562; continue; }
          const line = m.i32(m.u32(p + 0x70) + 0x578);
          let y = m.i32(mt() + 0x6d4);
          if (fl()) { if (!(y > line)) y = line; y = (y - 10) | 0; }
          else { if (!(y < line)) y = line; y = (y + 10) | 0; }
          m.w32(edi, y);
          at = 0x957562; continue;
        }
        // A draw of 5 under +0xb8c (cl) with F+0x24 or F+0x2c, his man
        // +0xac4, the toucher on 0xcd / 0xcf, or him on an order of the
        // marking set (SET7): 0095152c; else with cl 0095152c, without
        // 00955943.
        case 0x951487: {
          m.w32(TEMP_A, R.randLogged(m, p, 5));
          let cl = (A.roll(m, p, 0xb8c, 2) | 0) > m.i32(TEMP_A);
          if (cl) {
            if (F.i32(0x24) !== 0 || F.i32(0x2c) !== 0) { at = 0x95152c; continue; }
            cl = false;
          }
          if (m.u32(p + 0xac4) !== 0) { at = 0x95152c; continue; }
          edi = mt();
          const q = m.u32(edi + 0x42408);
          if (q !== 0) {
            const v = m.i32(q + 0x8f4);
            if (v === 0xcd || v === 0xcf) { at = 0x95152c; continue; }
          }
          esi = m.i32(p + 0x8f4);
          if (SET7(esi)) { at = 0x95152c; continue; }
          if (!cl) { at = 0x955943; continue; }
          at = 0x95152c; continue;
        }
        // A restart pending (+0x5ec0, edi): without +0x9ba on 0x57b / 0x646
        // 00951636; else within 0x50 ticks of the restart (unless
        // MATCH+0x42424), his man (if any) of the restart's side: the
        // restart move (00928d20). None pending: on 0x4b6 / 0x642 / 0x579
        // (or with the line flag 0x57c / 0x644 / 0x4b8), no +0x570 nor
        // +0x9ba, within 0x50 ticks: the target jittered by -20..20.
        case 0x95152c: {
          ebx = mt();
          edi = m.u32(ebx + 0x5ec0);
          if (edi !== 0) {
            if (m.u8(p + 0x9ba) === 0) {
              const v = m.i32(p + 0x8f4);
              if (v === 0x57b || v === 0x646) { at = 0x951636; continue; }
            }
            if (m.u32(ebx + 0x42424) === 0) {
              if (((m.i32(ebx + 0xb0) - m.i32(ebx + 0x5ed0)) | 0) >= 0x50) { at = 0x951636; continue; }
              const c = m.u32(p + 0xac4);
              if (c !== 0 && edi !== m.u32(c + 0x6c)) { at = 0x951636; continue; }
            }
            FR.restartMove(m, p, 0);
            at = 0x957562; continue;
          }
          esi = m.i32(p + 0x8f4);
          if (!(esi === 0x4b6 || esi === 0x642 || esi === 0x579)) {
            if (!(Mv.flag882(m, p) & 0xffff)) { at = 0x951636; continue; }
            if (!(esi === 0x57c || esi === 0x644 || esi === 0x4b8)) { at = 0x951636; continue; }
          }
          if (m.u8(team() + 0x570) !== 0) { at = 0x951636; continue; }
          if (m.u8(p + 0x9ba) !== 0) { at = 0x951636; continue; }
          if (((m.i32(ebx + 0xb0) - m.i32(ebx + 0x5ed0)) | 0) >= 0x50) { at = 0x951636; continue; }
          at = 0x951607; continue;
        }
        // The target jittered by -20..20 (also from 009559d6).
        case 0x951607: {
          const r = R.randRangeLogged(m, p, -0x14, 0x14);
          edi = (m.i32(p + 0x8bc) + r) | 0;
          m.w32(p + 0x8bc, edi);
          const r2 = R.randRangeLogged(m, p, -0x14, 0x14);
          m.w32(p + 0x8c0, (m.i32(p + 0x8c0) + r2) | 0);
          at = 0x957562; continue;
        }
        // Without F+0x2c, F+0x40 nor a marking order: 00955208. Without
        // +0xaa7 the spot near the far end; restart orders 0x70e / 0x6aa /
        // 0x5df / 0x51b / 0x457 pending; who he presses near the far end,
        // with the line flag, or the toucher not winning it: 00951774.
        // Else the spot outside the attacked box, our +0x42410 man with
        // bit 1, or his man ours: 00955208.
        case 0x951636: {
          if (F.i32(0x2c) === 0 && F.i32(0x40) === 0 && !SET7(m.i32(p + 0x8f4))) { at = 0x955208; continue; }
          if (m.u8(p + 0xaa7) === 0 && !(A.nearFarEnd(m, p, m.i32(ebx + 0x6d4), 300) & 0xff)) { at = 0x951774; continue; }
          if (edi !== 0) {
            const v = m.i32(p + 0x8f4);
            if (v === 0x70e || v === 0x6aa || v === 0x5df || v === 0x51b || v === 0x457) { at = 0x951774; continue; }
          }
          esi = m.u32(p + 0xaac);
          if (esi !== 0) {
            if (A.nearFarEnd(m, esi, m.i32(esi + 0x4c), 300) & 0xff) { at = 0x951774; continue; }
            if (Mv.flag882(m, esi) & 0xffff) { at = 0x951774; continue; }
            if (esi === m.u32(ebx + 0x42408) && !(A.winningBall(m, esi) & 0xff)) { at = 0x951774; continue; }
          }
          if (!(G.inAttackedBox(m, p, m.i32(ebx + 0x6d0), m.i32(ebx + 0x6d4)) & 0xff)) { at = 0x955208; continue; }
          const c = m.u32(ebx + 0x42410);
          if (c !== 0 && m.u32(c + 0x6c) === team() && (m.u8(c + 0x882) & 1)) { at = 0x955208; continue; }
          const a = m.u32(p + 0xac4);
          if (a !== 0 && m.u32(a + 0x6c) === team()) { at = 0x955208; continue; }
          at = 0x951774; continue;
        }
        // His man +0xac4 an opponent (else 00953121); F+0x12 whether he is
        // on a marking or late order. Out of it (00953121) when: the man
        // outside his own end box at the spot, the team's +0x56c, +0x9b8
        // over 1, the man without +0x9c1, and (+0x9b9 over 1, or F+0x24
        // with the man's +0xac0 and +0xab0 slower than he, or from 0xdb
        // he over 0x64) without F+0x12; or +0x9b9 and +0x9b8 over 1 with
        // the man's +0xac0 (unless F+0x12 with +0x9c1, or without +0x9c1
        // F+0x12 under 2 on him) and no +0x9ba, or he slower than 0x32
        // per +0x9b9 short of 4 with (+0x9ba on him, +0x9b9 + +0xac0 to 6,
        // under 0xfa, within 0x64 of him in x) not all so.
        case 0x951774: {
          esi = m.u32(p + 0xac4);
          if (esi === 0) { at = 0x953121; continue; }
          edi = team();
          if (m.u32(esi + 0x6c) === edi) { at = 0x953121; continue; }
          const v = m.i32(p + 0x8f4);
          F.w8(0x12, SET7(v) || LATE5(v) ? 1 : 0);
          let chk = false;
          if ((AP.xNotInOwnEndBox(m, esi, m.i32(ebx + 0x6d0)) & 0xff) && m.u32(edi + 0x56c) !== 0 &&
              m.i8(p + 0x9b8) > 1 && m.u8(esi + 0x9c1) === 0) {
            if (m.i8(p + 0x9b9) > 1) chk = true;
            else if (F.i32(0x24) !== 0 && m.u32(esi + 0xac0) !== 0 && m.u32(esi + 0xab0) !== 0) {
              const e = m.u32(esi + 0xab0);
              const sp = m.i32(p + 0x64);
              if (sp > m.i32(e + 0x64)) chk = true;
              else if (m.u16(ebx + 6) >= 0xdb && sp > 0x64) chk = true;
            }
          }
          if (chk && F.u8(0x12) === 0) { at = 0x953121; continue; }
          const dl = m.i8(p + 0x9b9);
          if (dl > 1 && m.i8(p + 0x9b8) > 1) {
            const ec = m.i32(esi + 0xac0);
            if (ec !== 0) {
              const al = F.u8(0x12);
              let skip;
              if (m.u8(esi + 0x9c1) !== 0) skip = al !== 0;
              else skip = al !== 0 && ec < 2 && m.u32(p + 0xaac) === esi;
              if (!skip) {
                if (m.u8(p + 0x9ba) === 0) { at = 0x953121; continue; }
                ebx = Math.imul((4 - dl) | 0, 0x32);
                edi = m.i32(p + 0x64);
                if (edi > ebx) {
                  if (m.u32(p + 0xaac) !== esi) { at = 0x953121; continue; }
                  if (((dl + ec) | 0) > 6) { at = 0x953121; continue; }
                  if (edi >= 0xfa) { at = 0x953121; continue; }
                  if (absd(m, (m.i32(p + 0x48) - m.i32(esi + 0x48)) | 0) > 0x64) { at = 0x953121; continue; }
                }
              }
            }
          }
          at = 0x951928; continue;
        }
        // From 0xd9 with F+0x2c and a different man pressed, on an action
        // of the set, over 0x3c, +0x9b9 over 1, his man within 0xb4 of his
        // goal and pressed by 20 or more: 00953121. His man's +0xac0 with
        // his pressure man within 0x3c of him, +0x9b8 at least 3 less it,
        // (+0x9b9 over 1 or over 0x78), the man without +0x9c0 and that
        // pressure man's +0x9b9 under ours, the man over 0xb4 from his
        // goal: 00953121.
        case 0x951928: {
          if (m.u16(mt() + 6) >= 0xd9 && F.i32(0x2c) !== 0) {
            const a = m.u32(p + 0xaac);
            const c = m.u32(p + 0xac4);
            if (a !== 0 && a !== c && (A.actionInSet(m.i32(p + 0x8f4)) & 0xff) && m.i32(p + 0x64) > 0x3c &&
                m.i8(p + 0x9b9) > 1 && (A.toGoal(m, c, false) | 0) < 0xb4 &&
                (A.pressureField(m, m.u32(p + 0xac4), 0x8b0, false) | 0) >= 0x14) { at = 0x953121; continue; }
          }
          const c = m.u32(p + 0xac4);
          if (m.u32(c + 0xac0) !== 0) {
            const q = A.pressureField(m, c, 0x8b4, false);
            if ((S.distanceToPerson(m, m.u32(p + 0xac4), q >>> 0, 1) | 0) < 0x3c) {
              const c1 = m.u32(p + 0xac4);
              edi = m.i32(c1 + 0xac0);
              if (m.i8(p + 0x9b8) >= ((3 - edi) | 0) && (m.i8(p + 0x9b9) > 1 || m.i32(p + 0x64) > 0x78) &&
                  m.u8(c1 + 0x9c0) === 0) {
                const q2 = A.pressureField(m, c1, 0x8b4, false);
                if (m.i8(q2 + 0x9b9) < m.i8(p + 0x9b9) && (A.toGoal(m, m.u32(p + 0xac4), false) | 0) > 0xb4) { at = 0x953121; continue; }
              }
            }
          }
          at = 0x951a25; continue;
        }
        // His man the one he presses: 00952524. From 0xdb with +0x9b8 over
        // 2, speed 0x96 and the man without +0x9c0: 00953121. +0x9b8 1
        // (or from 0xd2 +0x9b9 1) under 0x3c with F+0x2c: 00952524. With
        // F+0x12 (unless from 0xdc the man and not the pressed one has
        // +0xac0, +0x9b9 and +0x9b8 not 1): due within 0x10 ticks, his +0x34
        // ahead, +0x906 the man's +0x830; or the man's +0x8a2 not winning
        // it: 00952524.
        case 0x951a25: {
          esi = m.u32(p + 0xac4);
          const a = m.u32(p + 0xaac);
          if (esi === a) { at = 0x952524; continue; }
          edi = mt();
          const v = m.u16(edi + 6);
          if (v >= 0xdb && m.i8(p + 0x9b8) > 2 && m.i32(p + 0x64) >= 0x96 && m.u8(esi + 0x9c0) === 0) { at = 0x953121; continue; }
          const dl = m.i8(p + 0x9b8);
          if (dl === 1 || (v >= 0xd2 && m.i8(p + 0x9b9) === 1)) {
            if (m.i32(p + 0x64) < 0x3c) {
              ebx = F.i32(0x2c);
              if (ebx !== 0) { at = 0x952524; continue; }
            }
          }
          ebx = (ebx & ~0xff) | F.u8(0x12);
          if (F.u8(0x12) !== 0) {
            const skip = v >= 0xdc && m.u32(esi + 0xac0) !== 0 && m.i8(p + 0x9b9) !== 1 && dl !== 1 &&
              a !== 0 && m.u32(a + 0xac0) === 0;
            if (!skip) {
              const now = m.i32(edi + 0xb0);
              if (m.i32(p + 0x8fc) > ((now - 0x10) | 0) && m.i32(p + 0x34) > now &&
                  m.u8(p + 0x906) === m.u8(esi + 0x830)) { at = 0x952524; continue; }
              if (m.u8(esi + 0x8a2) !== 0 && !(A.winningBall(m, esi) & 0xff)) { at = 0x952524; continue; }
            }
          }
          at = 0x951b09; continue;
        }
        // His man the one pressing him (his pressure man +0x8b4) and the
        // one he presses (or none, +0x9b9 under 3, under 0x78), his +0xac0
        // only with +0x9ba, +0x9b9 plus it to 3 (or under 0x3c): with the
        // line flag, the man outside the attacked box and over 0x96 from
        // the target: 00951b9e; else 00952524.
        case 0x951b09: {
          edi = m.u32(p + 0xac4);
          if ((A.pressureField(m, p, 0x8b4, false) >>> 0) !== edi) { at = 0x951b9e; continue; }
          const a = m.u32(p + 0xaac);
          if (!(a === 0 && m.i8(p + 0x9b9) < 3 && m.i32(p + 0x64) < 0x78) && a !== edi) { at = 0x951b9e; continue; }
          const e = m.i32(edi + 0xac0);
          if (e !== 0 && m.u8(p + 0x9ba) === 0) { at = 0x951b9e; continue; }
          if (((m.i8(p + 0x9b9) + e) | 0) > 3 && m.i32(p + 0x64) >= 0x3c) { at = 0x951b9e; continue; }
          if (!(A.flagWithLine(m, p, 0x882, 6) & 0xffff)) { at = 0x952524; continue; }
          esi = m.i32(edi + 0x4c);
          edi = m.i32(edi + 0x48);
          if (G.inAttackedBox(m, p, edi, esi) & 0xff) { at = 0x952524; continue; }
          if (!((H.targetDistance(m, p, edi, esi) | 0) > 0x96)) { at = 0x952524; continue; }
          at = 0x951b9e; continue;
        }
        // His man their +0x530 and he our +0x52c (+0x9b9 under 3, the
        // claimer not ours, the man's +0xab0 not nearer his goal than the
        // man is to ours): unless (+0x9b8 over 2) the line flag with the
        // man outside his end box or the 0x80 / 0x800 wing bits with him
        // beside that post; or the pressed man under 0x32 less pressed;
        // from 0xc9 with F+0x24, the man not the pressed one, his +0xac0
        // and (with +0x9c0) near the far end under 2 or in the far box, or
        // (+0x9c1) in the far box under 2: 00952524.
        case 0x951b9e: {
          esi = m.u32(p + 0xac4);
          if (esi !== m.u32(m.u32(p + 0x70) + 0x530)) { at = 0x951d2d; continue; }
          const tm = team();
          if (p !== m.u32(tm + 0x52c)) { at = 0x951d2d; continue; }
          const cl = m.i8(p + 0x9b9);
          if (cl >= 3) { at = 0x951d2d; continue; }
          const q = m.u32(mt() + 0x423dc);
          if (q !== 0 && m.u32(q + 0x6c) === tm) { at = 0x951d2d; continue; }
          if (cl > 1) {
            const s = m.u32(esi + 0xab0);
            if (s !== 0 && s !== p) {
              edi = A.toGoal(m, m.u32(p + 0xac4), false) | 0;
              if ((A.toGoal(m, s, true) | 0) < edi) { at = 0x951d2d; continue; }
              esi = s;
            }
          }
          if (m.i8(p + 0x9b8) > 2) {
            if ((A.flagWithLine(m, p, 0x882, 6) & 0xffff) && (AP.notInOwnEndBox(m, m.u32(p + 0xac4)) & 0xff)) { at = 0x951d2d; continue; }
            const bx = m.u16(p + 0x882);
            ebx = ((ebx & ~0xffff) | bx) | 0;
            if (bx & 0x80) {
              const c = m.u32(p + 0xac4);
              if (AP.besidePost(m, c, m.i32(c + 0x48), 1) & 0xff) { at = 0x951d2d; continue; }
            }
            if (bx & 0x800) {
              const c = m.u32(p + 0xac4);
              if (AP.besidePost(m, c, m.i32(c + 0x48), 0) & 0xff) { at = 0x951d2d; continue; }
            }
          }
          const a = m.u32(p + 0xaac);
          if (a !== 0) {
            esi = m.u32(p + 0xac4);
            if (a !== esi) {
              edi = A.pressureField(m, a, 0x8b0, false) | 0;
              if ((((A.pressureField(m, esi, 0x8b0, false) | 0) - edi) | 0) > 0x32) { at = 0x951d2d; continue; }
            }
          }
          if (m.u16(mt() + 6) < 0xc9) { at = 0x952524; continue; }
          if (F.i32(0x24) === 0) { at = 0x952524; continue; }
          esi = m.u32(p + 0xac4);
          if (m.u32(p + 0xaac) === esi) { at = 0x952524; continue; }
          edi = m.i32(esi + 0xac0);
          if (edi === 0) { at = 0x952524; continue; }
          const b9c0 = m.u8(esi + 0x9c0);
          ebx = (ebx & ~0xff) | b9c0;
          if (b9c0 !== 0) {
            if ((A.nearFarEnd(m, esi, m.i32(esi + 0x4c), 300) & 0xff) && edi < 2) { at = 0x952524; continue; }
            if (A.farBox(m, esi, m.i32(esi + 0x48), m.i32(esi + 0x4c), 0xb4, 0xdc) & 0xff) { at = 0x952524; continue; }
          }
          if (m.u8(esi + 0x9c1) !== 0 && (A.farBox(m, esi, m.i32(esi + 0x48), m.i32(esi + 0x4c), 0xb4, 0xdc) & 0xff) &&
              edi < 2) { at = 0x952524; continue; }
          at = 0x951d2d; continue;
        }
        // +0x9b9 1 and his man neither (outside his end box) pressed hard
        // (+0x8b8), in the far corner, short of +0x84 under the 6 bits,
        // nor (line flag, +0x9b8 over 1) pressed 10 or more or farther from
        // goal than the pressed man: with +0x9b8 3 at most or within 0xc8
        // of him in x, 00952524.
        case 0x951d2d: {
          if (m.i8(p + 0x9b9) !== 1) { at = 0x951dfc; continue; }
          esi = m.u32(p + 0xac4);
          if ((AP.notInOwnEndBox(m, esi) & 0xff) && (A.pressureField(m, esi, 0x8b8, true) & 0xff)) { at = 0x951dfc; continue; }
          esi = m.u32(p + 0xac4);
          if (AP.inFarCorner(m, esi) & 0xff) { at = 0x951dfc; continue; }
          if ((A.flag882Any(m, p, 6) & 0xffff) && (A.shortOf84(m, esi, m.i32(esi + 0x4c)) & 0xff)) { at = 0x951dfc; continue; }
          if ((A.flagWithLine(m, p, 0x882, 6) & 0xffff) && m.i8(p + 0x9b8) > 1) {
            if ((A.pressureField(m, esi, 0x8b0, false) | 0) >= 0xa) { at = 0x951dfc; continue; }
            if (m.u32(p + 0xaac) !== 0) {
              esi = A.toGoal(m, m.u32(p + 0xac4), false) | 0;
              if (esi > (A.toGoal(m, m.u32(p + 0xaac), false) | 0)) { at = 0x951dfc; continue; }
            }
          }
          if (!(m.i8(p + 0x9b8) > 3)) { at = 0x952524; continue; }
          if (absd(m, (m.i32(p + 0x48) - m.i32(m.u32(p + 0xac4) + 0x48)) | 0) < 0xc8) { at = 0x952524; continue; }
          at = 0x951dfc; continue;
        }
        // His man near the far end (by +0x3c) and (+0x9b8 1 or his pressure
        // man's +0x9b9 over 1), he slower than 0x96 less 40 per +0xac0, on
        // +0x9b9 1, (under 0x3c or over half his speed from him in y), the
        // man not in the far corner: without the line flag, the man in his
        // end box, pressed 0x32 at most or the pressed one: 00952524.
        case 0x951dfc: {
          esi = m.u32(p + 0xac4);
          if (!(A.nearFarEnd(m, esi, m.i32(esi + 0x3c), 300) & 0xff)) { at = 0x951ed5; continue; }
          if (m.i8(p + 0x9b8) !== 1) {
            const q = A.pressureField(m, esi, 0x8b4, false);
            if (!(m.i8(q + 0x9b9) > 1)) { at = 0x951ed5; continue; }
          }
          const c = m.u32(p + 0xac4);
          const sp = m.i32(p + 0x64);
          esi = (0x96 - Math.imul(m.i32(c + 0xac0), 40)) | 0;
          if (sp >= esi) { at = 0x951ed5; continue; }
          if (m.i8(p + 0x9b9) !== 1) { at = 0x951ed5; continue; }
          if (sp >= 0x3c) {
            const g = absd(m, (m.i32(p + 0x4c) - m.i32(c + 0x4c)) | 0);
            if (!(g > div(m.i32(p + 0x64), 2))) { at = 0x951ed5; continue; }
          }
          esi = m.u32(p + 0xac4);
          if (AP.inFarCorner(m, esi) & 0xff) { at = 0x951ed5; continue; }
          if (!(A.flagWithLine(m, p, 0x882, 6) & 0xffff)) { at = 0x952524; continue; }
          if (!(AP.notInOwnEndBox(m, esi) & 0xff)) { at = 0x952524; continue; }
          if (!((A.pressureField(m, esi, 0x8b0, false) | 0) > 0x32)) { at = 0x952524; continue; }
          if (m.u32(p + 0xac4) === m.u32(p + 0xaac)) { at = 0x952524; continue; }
          at = 0x951ed5; continue;
        }
        // His man near the far end and in his own end box, nearer his goal
        // than we are to ours, he no faster than 0xb4: none pressed, the
        // pressed man is he, or pressed no more than 20 more than he with
        // +0x9b8 to 2 and the man without +0xac0: 00952524.
        case 0x951ed5: {
          esi = m.u32(p + 0xac4);
          if ((A.nearFarEnd(m, esi, m.i32(esi + 0x4c), 300) & 0xff) && !(AP.notInOwnEndBox(m, esi) & 0xff)) {
            esi = A.toGoal(m, esi, false) | 0;
            if ((A.toGoal(m, p, true) | 0) < esi && !(m.i32(p + 0x64) > 0xb4)) {
              const a = m.u32(p + 0xaac);
              if (a === 0) { at = 0x952524; continue; }
              esi = m.u32(p + 0xac4);
              if (a === esi) { at = 0x952524; continue; }
              edi = A.pressureField(m, a, 0x8b0, false) | 0;
              if (!((((A.pressureField(m, esi, 0x8b0, false) | 0) - edi) | 0) > 0x14) && !(m.i8(p + 0x9b8) > 2) &&
                  m.i32(m.u32(p + 0xac4) + 0xac0) === 0) { at = 0x952524; continue; }
            }
          }
          at = 0x951f5e; continue;
        }
        // His man near the far end (0x1c2) with +0x9ba: (with the 6 bits,
        // or without the 0x60 flag nearer his goal than we are to ours),
        // the pressed man not near the far end, within 0x78 of him or he
        // the man's pressure man, the man within 0x64 of our +0x52c in y
        // or with +0x9c0; without +0x9c0 none of the line flag outside his
        // end box and the wing posts; pressed under 0x32: 00952524.
        case 0x951f5e: {
          esi = m.u32(p + 0xac4);
          if (!(A.nearFarEnd(m, esi, m.i32(esi + 0x4c), 0x1c2) & 0xff)) { at = 0x95208d; continue; }
          if (m.u8(p + 0x9ba) === 0) { at = 0x95208d; continue; }
          if (!(A.flag882Any(m, esi, 6) & 0xffff)) {
            if (QC.hasFlag60(m, esi) & 0xffff) { at = 0x95208d; continue; }
            esi = A.toGoal(m, esi, false) | 0;
            if ((A.toGoal(m, p, true) | 0) >= esi) { at = 0x95208d; continue; }
          }
          const a = m.u32(p + 0xaac);
          if (a !== 0 && (A.nearFarEnd(m, a, m.i32(a + 0x4c), 0x1c2) & 0xff)) { at = 0x95208d; continue; }
          const c = m.u32(p + 0xac4);
          if ((Mv.distanceTo(m, p, m.i32(c + 0x48), m.i32(c + 0x4c), 1) | 0) >= 0x78) {
            if ((A.pressureField(m, m.u32(p + 0xac4), 0x8b4, false) >>> 0) !== p) { at = 0x95208d; continue; }
          }
          const k = m.u32(team() + 0x52c);
          const c2 = m.u32(p + 0xac4);
          if (absd(m, (m.i32(c2 + 0x4c) - m.i32(k + 0x4c)) | 0) >= 0x64 &&
              m.u8(m.u32(p + 0xac4) + 0x9c0) === 0) { at = 0x95208d; continue; }
          esi = m.u32(p + 0xac4);
          if (m.u8(esi + 0x9c0) === 0) {
            if ((A.flagWithLine(m, p, 0x882, 6) & 0xffff) && (AP.notInOwnEndBox(m, esi) & 0xff)) { at = 0x95208d; continue; }
            const bx = m.u16(p + 0x882);
            ebx = ((ebx & ~0xffff) | bx) | 0;
            if ((bx & 0x80) && (AP.besidePost(m, esi, m.i32(esi + 0x48), 1) & 0xff)) { at = 0x95208d; continue; }
            if ((bx & 0x800) && (AP.besidePost(m, esi, m.i32(esi + 0x48), 0) & 0xff)) { at = 0x95208d; continue; }
          }
          if ((A.pressureField(m, esi, 0x8b0, false) | 0) < 0x32) { at = 0x952524; continue; }
          at = 0x95208d; continue;
        }
        // From 0xd2 on +0x9b9 1, his man away from his own end (0x1c2) with
        // +0xac0 under 1 (2 when he is the pressed man), not (line flag,
        // pressing an action-set man or +0xaa8, the man pressed over 20):
        // the wing posts (postsOut) to 00952524.
        case 0x95208d: {
          if (m.u16(mt() + 6) < 0xd2) { at = 0x952212; continue; }
          if (m.i8(p + 0x9b9) !== 1) { at = 0x952212; continue; }
          const c = m.u32(p + 0xac4);
          if (A.nearOwnEnd(m, c, m.i32(c + 0x4c), 0x1c2) & 0xff) { at = 0x952212; continue; }
          const c1 = m.u32(p + 0xac4);
          ebx = m.u32(p + 0xaac);
          if (m.i32(c1 + 0xac0) >= (ebx === c1 ? 2 : 1)) { at = 0x952212; continue; }
          if (pressOver20()) { at = 0x952212; continue; }
          at = 0x95212d; continue;
        }
        case 0x95212d:
          if (postsOut()) { at = 0x952524; continue; }
          at = 0x952212; continue;
        // Before 0xd2 the same with +0xac0 under 2 (3 with none pressed).
        case 0x952212: {
          if (m.u16(mt() + 6) >= 0xd2) { at = 0x952398; continue; }
          if (m.i8(p + 0x9b9) !== 1) { at = 0x952398; continue; }
          const c = m.u32(p + 0xac4);
          if (A.nearOwnEnd(m, c, m.i32(c + 0x4c), 0x1c2) & 0xff) { at = 0x952398; continue; }
          ebx = m.u32(p + 0xaac);
          if (m.i32(m.u32(p + 0xac4) + 0xac0) >= (ebx !== 0 ? 2 : 3)) { at = 0x952398; continue; }
          if (pressOver20()) { at = 0x952398; continue; }
          if (postsOut()) { at = 0x952524; continue; }
          at = 0x952398; continue;
        }
        // F+0x24 with the man's +0x9c1, he nearer the goal line's middle
        // in x than the man, within 0x3c of him in y, the man without
        // +0xac0: +0x9b8 under 4 less +0x56c or under 0xb4: 00952524. Our
        // +0x52c man without +0x56c under 0x96 with the man's +0x9c0;
        // +0x9ba pressing his man (+0xaa8 too), +0x9b9 plus +0xac0 under
        // 6, under 0xc8 within 0x4b in x: 00952524. From 0xdb on +0x9b9 1
        // his man not pressed now (00907160), to 0x78, within 0x3c of the
        // spot in x: 00952524. Else 00953121.
        case 0x952398: {
          if (F.i32(0x24) !== 0 && m.u8(m.u32(p + 0xac4) + 0x9c1) !== 0) {
            const g1 = absd(m, (m.i32(p + 0x48) - m.i32(p + 0x80)) | 0);
            const c = m.u32(p + 0xac4);
            esi = m.i32(p + 0x80);
            const g2 = absd(m, (m.i32(c + 0x48) - esi) | 0);
            if (g1 < g2) {
              const c1 = m.u32(p + 0xac4);
              if (!(absd(m, (m.i32(p + 0x4c) - m.i32(c1 + 0x4c)) | 0) > 0x3c) &&
                  m.i32(m.u32(p + 0xac4) + 0xac0) === 0) {
                if (m.i8(p + 0x9b8) < ((4 - m.i32(team() + 0x56c)) | 0)) { at = 0x952524; continue; }
                if (m.i32(p + 0x64) < 0xb4) { at = 0x952524; continue; }
              }
            }
          }
          const tm = team();
          if (m.u32(tm + 0x52c) === p && m.i32(tm + 0x56c) === 0 && m.i32(p + 0x64) < 0x96 &&
              m.u8(m.u32(p + 0xac4) + 0x9c0) !== 0) { at = 0x952524; continue; }
          if (m.u8(p + 0x9ba) !== 0) {
            const a = m.u32(p + 0xaac), c = m.u32(p + 0xac4);
            if (a === c && a === m.u32(p + 0xaa8) && ((m.i8(p + 0x9b9) + m.i32(c + 0xac0)) | 0) < 6 &&
                m.i32(p + 0x64) < 0xc8 && !(absd(m, (m.i32(p + 0x48) - m.i32(c + 0x48)) | 0) > 0x4b)) { at = 0x952524; continue; }
          }
          if (m.u16(mt() + 6) < 0xdb) { at = 0x953121; continue; }
          if (m.i8(p + 0x9b9) !== 1) { at = 0x953121; continue; }
          if (H.pressureNow(m, m.u32(p + 0xac4)) & 0xff) { at = 0x953121; continue; }
          if (m.i32(p + 0x64) > 0x78) { at = 0x953121; continue; }
          if (absd(m, (m.i32(p + 0x48) - m.i32(mt() + 0x6d0)) | 0) >= 0x3c) { at = 0x953121; continue; }
          at = 0x952524; continue;
        }
        // He presses his man (+0xaac = +0xac4). The target x: the goal
        // middle +0x80, or (the man out of his end box) a mix of it and
        // the spot MATCH+0x6d0 by how far the man is from the end (or a
        // third of the way without the near-far-end check); a draw of
        // +-0x3c without the F+0x24 draw, else (+0x9ba) moved by ten times
        // the man's +0xc4c / +0xc50 gap and kept between +0x80 and the
        // spot. The y: our end (008c54d0); over 0x12c from the man, 0x12c
        // towards it from him. In the attacked box (or near our end out
        // of ours) with +0x9ba and the man turned over 0x82 from that
        // point: where he is in 0 ticks... (0095280f) less the feet offset;
        // else where he is at tick + 8 at least. Then (0095290b..) a share
        // ebx of 100 for his own point against that target, by toGoal,
        // pace +0x348, the spot and the corner; the point at that share,
        // run there by the arrival tick (0x1a2 / 0x198 by the share), or
        // to the near-end / out-of-box / goal-side point.
        case 0x952524: {
          m.w32(p + 0xaac, m.u32(p + 0xac4));
          esi = m.u32(p + 0xac4);
          F.w8(0x12, 0);
          if (!(AP.notInOwnEndBox(m, esi) & 0xff)) edi = m.i32(p + 0x80);
          else if (!(A.nearFarEnd(m, esi, m.i32(esi + 0x4c), 0x1c2) & 0xff)) {
            edi = div((m.i32(mt() + 0x6d0) + Math.imul(m.i32(p + 0x80), 2)) | 0, 3);
          } else {
            const g = absd(m, (m.i32(esi + 0x4c) - Mv.endYFlipped(m, esi)) | 0);
            m.w32(TEMP_B, g);
            const sx = () => m.i32(mt() + 0x6d0);
            if (g > 0x12c) edi = div((sx() + m.i32(p + 0x80)) | 0, 2);
            else if (g > 0xf0) { const s = sx(); edi = div((m.i32(p + 0x80) + s * 2) | 0, 3); }
            else if (g > 0xb4) { const s = sx(); edi = div((s * 3 + m.i32(p + 0x80)) | 0, 4); }
            else if (g > 0x78) { const s = sx(); edi = div((m.i32(p + 0x80) + s * 4) | 0, 5); }
            else if (g > 0x3c) { const s = sx(); edi = div((s * 5 + m.i32(p + 0x80)) | 0, 6); }
            else { const s = sx(); edi = div((m.i32(p + 0x80) + s * 6) | 0, 7); }
          }
          if (A.roll(m, p, 0xba4, 10) === 0) edi = (edi + R.randRangeLogged(m, p, -0x3c, 0x3c)) | 0;
          else if (m.u8(p + 0x9ba) !== 0) {
            const c = m.u32(p + 0xac4);
            if (m.u8(p + 0x5b) !== 0) edi = (edi + Math.imul((m.i32(c + 0xc4c) - m.i32(c + 0xc50)) | 0, 10)) | 0;
            else edi = (edi + Math.imul((m.i32(c + 0xc50) - m.i32(c + 0xc4c)) | 0, 10)) | 0;
            const x0 = m.i32(p + 0x80), x1 = m.i32(mt() + 0x6d0);
            const lo = x0 < x1 ? x0 : x1, hi = x0 > x1 ? x0 : x1;
            if (edi < lo) edi = lo; else if (edi > hi) edi = hi;
          }
          esi = Mv.endYUnflipped(m, p);
          F.w32(0x3c, esi);
          if ((Mv.distanceTo(m, m.u32(p + 0xac4), edi, esi, 1) | 0) > 0x12c) {
            const c = m.u32(p + 0xac4);
            const h = KP.headingToFull(m, c, edi, esi);
            F.w32(0x1c, h);
            edi = (B.spinDriftX(m, h, 0x12c) + m.i32(m.u32(p + 0xac4) + 0x48)) | 0;
            esi = (B.spinDriftY(m, F.i32(0x1c), 0x12c) + m.i32(m.u32(p + 0xac4) + 0x4c)) | 0;
            F.w32(0x3c, esi);
          }
          let near = !!(JC.inAttackedBoxHere(m, p) & 0xff);
          if (!near) near = !!(AP.notInOwnEndBox(m, p) & 0xff) && !!(A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff);
          let turned = false;
          if (near && m.u8(p + 0x9ba) !== 0) {
            const c = m.u32(p + 0xac4);
            const h = KP.headingToFull(m, p, m.i32(c + 0x48), m.i32(c + 0x4c));
            turned = i16(B.headingDifference(m, h, m.u16(c + 0x50))) > 0x82;
          }
          if (turned) {
            const c = m.u32(p + 0xac4);
            let t = (m.i32(mt() + 0xb0) + 2) | 0;
            const a = m.i32(c + 0x34);
            if (a > t) t = a;
            S.positionNoByte(fm, c, FBASE + 0x18, FBASE + 0x14, FBASE + 0x1c, FBASE + 0x30, FBASE + 0x4c, t);
            const h = KP.headingToFull(m, p, F.i32(0x18), F.i32(0x14));
            F.w32(0x1c, h);
            F.w32(0x18, (F.i32(0x18) - feetX(h)) | 0);
            F.w32(0x14, (F.i32(0x14) - feetY(h)) | 0);
          } else {
            const now = m.i32(mt() + 0xb0);
            const c = m.u32(p + 0xac4);
            let t = (now + 8) | 0;
            const a = m.i32(c + 0x34);
            if (a > t) t = a;
            S.positionNoByte(fm, c, FBASE + 0x18, FBASE + 0x14, FBASE + 0x1c, FBASE + 0x30, FBASE + 0x4c, t);
          }
          m.w32(p + 0x8d8, 0x10);
          {
            const y = m.i32(mt() + 0x6d4);
            if (m.u8(p + 0x5b) === 0) { if (!(F.i32(0x14) > y)) F.w32(0x14, y); } else if (!(F.i32(0x14) < y)) F.w32(0x14, y);
          }
          // the share
          let bx;
          const tg = A.toGoal(m, m.u32(p + 0xac4), false) | 0;
          F.w32(0x44, tg);
          // 00952a09 / 00952b4b: four times the pace gap less half his y
          // gap to the spot, taken off the share when not negative
          const paceOff = () => {
            const a = absd(m, (m.i32(p + 0x4c) - m.i32(mt() + 0x6d4)) | 0);
            const c = m.u32(p + 0xac4);
            const v = ((Math.imul((m.i32(c + 0x348) - m.i32(p + 0x348)) | 0, 4)) - div(a, 2)) | 0;
            if (v < 0) return;
            const a2 = absd(m, (m.i32(p + 0x4c) - m.i32(mt() + 0x6d4)) | 0);
            const c2 = m.u32(p + 0xac4);
            bx = (bx - ((Math.imul((m.i32(c2 + 0x348) - m.i32(p + 0x348)) | 0, 4) - div(a2, 2)) | 0)) | 0;
          };
          if (tg < 0x78) bx = 0x62;
          else {
            bx = 0x5f;
            if (A.roll(m, p, 0xba4, 10) !== 0) {
              const c = m.u32(p + 0xac4);
              const h = Mv.headingTo(m, c, edi, esi);
              const hd = i16(B.headingDifference(m, m.u16(m.u32(p + 0xac4) + 0x50), h));
              bx = (div((0xb4 - hd) | 0, 40) + 0x5f) | 0;
            }
            esi = F.i32(0x14);
            let far = false;
            if (!(A.nearFarEnd(m, m.u32(p + 0xac4), esi, 300) & 0xff) || (AP.notInOwnEndBox(m, p) & 0xff)) {
              far = absd(m, (esi - Mv.endYUnflipped(m, p)) | 0) > 0x78;
            }
            esi = m.u32(p + 0xac4);
            if (far) {
              bx = (bx - 5) | 0;
              if (m.i32(p + 0x348) < m.i32(esi + 0x348) && F.i32(0x24) !== 0) {
                if (m.u8(p + 0x9ba) !== 0) paceOff();
                else bx = (bx + Math.imul((m.i32(p + 0x348) - m.i32(esi + 0x348)) | 0, 4)) | 0;
              }
            } else if (m.i32(p + 0x348) < m.i32(esi + 0x348) && F.i32(0x24) !== 0) {
              if (m.u8(p + 0x9ba) !== 0) paceOff();
              else {
                let ahead = false;
                if (m.u16(mt() + 6) >= 0xdb) {
                  const a = absd(m, (m.i32(p + 0x48) - m.i32(esi + 0x48)) | 0);
                  F.w32(0x6c, (Mv.distanceTo(m, p, F.i32(0x18), F.i32(0x14), 1) + a) | 0);
                  ahead = F.i32(0x6c) < ((Mv.distanceTo(m, m.u32(p + 0xac4), F.i32(0x18), F.i32(0x14), 1) + 0x14) | 0);
                }
                const c = m.u32(p + 0xac4);
                if (ahead) {
                  const e = (m.i32(c + 0x348) - m.i32(p + 0x348) - 5) | 0;
                  F.w8(0x12, 1);
                  bx = (bx - 2 * (e < 0 ? 0 : e)) | 0;
                } else bx = (bx + Math.imul((m.i32(p + 0x348) - m.i32(c + 0x348)) | 0, 4)) | 0;
              }
            }
            esi = m.u32(p + 0xac4);
            let to50 = false;
            if ((H.isMyMan(m, p, esi) & 0xff) || ((H.c68Bit20000(m, p) !== 0) && esi === m.u32(p + 0xaa8))) {
              if (!(bx > 0x5a)) bx = 0x5a;
            } else {
              const t = mt();
              const sy = m.i32(t + 0x6d4), sx = m.i32(t + 0x6d0);
              F.w32(0x68, sy);
              F.w32(0x64, sx);
              if (A.nearOwnEnd(m, p, sy, 300) & 0xff) to50 = true;
              else if (m.u8(p + 0x9ba) !== 0 && (A.nearOwnEnd(m, p, F.i32(0x68), 0x1c2) & 0xff)) to50 = true;
              else if (G.inAttackedBox(m, p, F.i32(0x64), F.i32(0x68)) & 0xff) to50 = true;
              else if (F.i32(0x24) !== 0 && F.i32(0x44) < 0xa0) {
                const v = (0x104 - F.i32(0x44)) | 0;
                const cap = v > 0x5a ? 0x5a : v;
                if (!(bx > cap)) bx = cap;
              } else {
                let late = m.u8(p + 0x9ba) !== 0;
                if (!late) {
                  if (m.i32(p + 0x64) > 0x3c && F.u8(0x12) === 0 &&
                      (!(AP.inFarCorner(m, esi) & 0xff) || !(absd(m, (m.i32(p + 0x4c) - m.i32(esi + 0x4c)) | 0) < 0x32))) {
                    bx = (bx + 0xc - div(m.i32(p + 0x64), 5)) | 0;
                    if (!(bx > 0x28)) bx = 0x28;
                  }
                } else if (AP.inFarCorner(m, m.u32(p + 0xac4)) & 0xff) to50 = true;
              }
            }
            if (to50 && !(bx > 0x50)) bx = 0x50;
          }
          // 00952cdc: less for the man turned from the target
          {
            const c = m.u32(p + 0xac4);
            const h1 = S.headingToPerson(m, c, p);
            const h2 = Mv.headingTo(m, m.u32(p + 0xac4), edi, F.i32(0x3c));
            const hd = B.headingDifference(m, h2, h1) & 0xffff;
            F.w32(0x1c, hd);
            if (i16(hd) > 0xa) {
              if (m.u8(p + 0x9ba) === 0 && F.u8(0x12) === 0) {
                let e = (i16(hd) - 0xa) | 0;
                if (!(e < 0x1e)) e = 0x1e;
                bx = (bx - e) | 0;
                if (!(bx > 0x28)) bx = 0x28;
              } else {
                let e = (i16(hd) - 0x1e) | 0;
                if (e < 0) e = 0; else if (e >= 0xa) e = 0xa;
                bx = (bx - e) | 0;
                if (!(bx > 0x4b)) bx = 0x4b;
              }
            }
          }
          let ex, ec;
          ec = (0x64 - bx) | 0;
          if (F.i32(0x24) !== 0 && m.u8(p + 0x9ba) !== 0 && bx > 0x50) {
            const c = m.u32(p + 0xac4);
            let lead;
            if (m.u8(p + 0x5b) !== 0) lead = m.i32(c + 0xc4c) > m.i32(c + 0xc50);
            else { const c1 = m.u32(p + 0xac4); lead = m.i32(c1 + 0xc4c) < m.i32(c1 + 0xc50); }
            const c2 = m.u32(p + 0xac4);
            const k = lead ? (0x14 - m.i32(c2 + 0xc54)) | 0 : (m.i32(c2 + 0xc54) - 0x14) | 0;
            ex = Math.imul((edi + Math.imul(k, 10)) | 0, ec);
          } else ex = Math.imul(ec, edi);
          edi = div((ex + Math.imul(bx, F.i32(0x18))) | 0, 100);
          esi = div((Math.imul(ec, F.i32(0x3c)) + Math.imul(bx, F.i32(0x14))) | 0, 100);
          F.w32(0x18, edi);
          F.w32(0x14, esi);
          if (H.farEndWide(m, m.u32(p + 0xac4)) & 0xff) {
            let go;
            const c = m.u32(p + 0xac4);
            if ((AP.inFarCorner(m, c) & 0xff) || (A.farBox(m, m.u32(p + 0xac4), m.i32(p + 0x80), esi, 0x3c, 100) & 0xff)) go = m.u8(p + 0x9ba) === 0;
            else go = true;
            if (go) {
              const y = m.i32(p + 0x4c), sy = m.i32(mt() + 0x6d4);
              go = m.u8(p + 0x5b) !== 0 ? y > sy : y < sy;
            }
            if (go) {
              F.w32(0x64, m.i32(p + 0x348));
              F.w32(0x68, m.u32(p + 0xac4));
              F.w32(0x6c, Mv.distanceTo(m, p, edi, esi, 1));
              const ps = F.i32(0x64), c2 = F.i32(0x68) >>> 0;
              F.w32(0x6c, (F.i32(0x6c) - div(m.i32(p + 0x54), 10) - ps) | 0);
              const lim = (m.i32(c2 + 0x64) - div(m.i32(c2 + 0x54), 10) - ps) | 0;
              if (F.i32(0x6c) > lim) {
                const tc = A.toGoal(m, c2, false) | 0;
                if ((A.toGoal(m, p, true) | 0) < tc) F.w32(0x18, (div(m.i32(p + 0x48), 2) + div(F.i32(0x18), 2)) | 0);
              }
            }
          }
          // 00952f53: there in time for the man (+0x34), with a +-3 draw
          // when neither F+0x2c nor F+0x40 drew
          const fl8 = m.i32(p + 0x8d8);
          esi = L4.arrivalTick(m, p, F.i32(0x18), F.i32(0x14), Mv.paceA(m, p), fl8) | 0;
          if (F.i32(0x2c) === 0 && F.i32(0x40) === 0) esi = (esi + R.randRangeLogged(m, p, -3, 3)) | 0;
          edi = m.u32(p + 0xac4);
          if (!(esi > m.i32(edi + 0x34))) {
            m.w32(p + 0x8bc, F.i32(0x18));
            m.w32(p + 0x8c0, F.i32(0x14));
            m.w32(p + 0x8c4, Mv.paceA(m, p));
            m.w32(p + 0x8cc, 0x1a2);
            m.w8(p + 0x8de, m.u8(m.u32(p + 0xac4) + 0x830));
            at = 0x957562; continue;
          }
          {
            const x = F.i32(0x18);
            if (A.nearOwnEnd(m, p, F.i32(0x14), 300) & 0xff) {
              m.w32(p + 0x8bc, x);
              m.w32(p + 0x8c0, F.i32(0x14));
            } else if (AP.xNotInOwnEndBox(m, p, x) & 0xff) {
              m.w32(p + 0x8bc, x);
              let y = ((m.u8(p + 0x5b) !== 0 ? -0x14 : 0x14) + F.i32(0x14)) | 0;
              m.w32(p + 0x8c0, y);
              if (y < 0) y = 0;
              else { const L = m.i32(p + 0x78); if (y > L) y = L; }
              m.w32(p + 0x8c0, y);
            } else {
              const sp = m.i32(p + 0x64);
              let k = A.toGoal(m, edi, false) | 0;
              if (k < sp) k = sp;
              const dv = k > 1 ? k : 1;
              m.w32(p + 0x8bc, div((Math.imul((k - sp) | 0, F.i32(0x18)) + Math.imul(m.i32(p + 0x80), sp)) | 0, dv));
              F.w32(0x68, k > 1 ? k : 1);
              const sp2 = m.i32(p + 0x64);
              const iy = Mv.insideEndY(m, p);
              m.w32(p + 0x8c0, div((Math.imul(iy, sp2) + Math.imul((k - sp2) | 0, F.i32(0x14))) | 0, F.i32(0x68)));
            }
          }
          if (m.u8(p + 0x9ba) !== 0 && (Mv.distanceTo(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0), 1) | 0) < 0x3c) m.w32(p + 0x8d8, 0x1000);
          m.w32(p + 0x8c4, Mv.paceA(m, p));
          m.w32(p + 0x8cc, bx >= 0x64 ? 0x1a2 : 0x198);
          m.w8(p + 0x8de, m.u8(m.u32(p + 0xac4) + 0x830));
          at = 0x957562; continue;
        }
        // The claimer MATCH+0x42408 (not his man): press him instead when he
        // presses us (without both F+0x24 and F+0x2c), or (already pressed
        // by us, no F+0x2c) on an action of the set at his +0x830, a late
        // order on his man, or short of +0x84 (line flag or +0x9b9 over 1)
        // out of the attacked box over 0x96 from the target. Else not
        // when he is pressed 20 or more, in the far corner, (pressing us
        // or with +0xac0) with F+0x44; near the far end (unless with the
        // line flag out of our end box) with neither the other side's
        // +0x570 nor his +0x9c0; or 200 (100 without the 6 bits) from us.
        case 0x953121: {
          const q0 = m.u32(mt() + 0x42408);
          if (q0 === 0 || q0 === m.u32(p + 0xac4)) { at = 0x95399d; continue; }
          let take = false;
          if ((F.i32(0x24) === 0 || F.i32(0x2c) === 0) && (A.pressureField(m, q0, 0x8b4, false) >>> 0) === p) take = true;
          if (!take) {
            ebx = m.u32(mt() + 0x42408);
            const a = m.u32(p + 0xaac);
            if (a === ebx) {
              if (F.i32(0x2c) !== 0) take = true;
              else if ((A.actionInSet(m.i32(p + 0x8f4)) & 0xff) && m.u8(p + 0x906) === m.u8(a + 0x830)) take = true;
              else if (LATE5(m.i32(p + 0x8f4)) && a === m.u32(p + 0xac4)) take = true;
              else {
                esi = m.i32(ebx + 0x4c);
                edi = m.i32(ebx + 0x48);
                if (A.shortOf84(m, p, esi) & 0xff) {
                  if (!(A.flagWithLine(m, p, 0x882, 6) & 0xffff) && !(m.i8(p + 0x9b9) > 1)) take = true;
                  else if (G.inAttackedBox(m, p, edi, esi) & 0xff) take = true;
                  else if (!((H.targetDistance(m, p, m.i32(ebx + 0x48), m.i32(ebx + 0x4c)) | 0) > 0x96)) take = true;
                }
              }
            }
          }
          if (!take) {
            if ((A.pressureField(m, m.u32(mt() + 0x42408), 0x8b0, false) | 0) >= 0x14) { at = 0x95399d; continue; }
            esi = m.u32(mt() + 0x42408);
            if (AP.inFarCorner(m, esi) & 0xff) { at = 0x95399d; continue; }
            if ((A.pressureField(m, esi, 0x8b4, false) >>> 0) !== p || m.i32(m.u32(mt() + 0x42408) + 0xac0) !== 0) {
              if (F.i32(0x44) !== 0) { at = 0x95399d; continue; }
            }
            esi = m.u32(mt() + 0x42408);
            let lone = true;
            if (A.nearFarEnd(m, esi, m.i32(esi + 0x4c), 300) & 0xff) {
              lone = !!(A.flagWithLine(m, p, 0x882, 6) & 0xffff) && !!(AP.notInOwnEndBox(m, p) & 0xff);
            }
            if (lone && m.u8(m.u32(p + 0x70) + 0x570) === 0 && m.u8(esi + 0x9c0) === 0) { at = 0x95399d; continue; }
            const d = Mv.distanceTo(m, p, m.i32(esi + 0x48), m.i32(esi + 0x4c), 1) | 0;
            const lim = (A.flag882Any(m, p, 6) & 0xffff) ? 200 : 100;
            if (d >= lim) { at = 0x95399d; continue; }
          }
          at = 0x95330c; continue;
        }
        // Press the claimer (+0xaac): where the ball is when he gets there
        // (F+0x40: no earlier than MATCH+0x1ec) if he is not there yet,
        // else between him and the ball (F+0x40: the ball); F+0x24 keeps
        // the point 0xb4 off the end, moved up to 0x32.
        case 0x95330c: {
          m.w32(p + 0xaac, m.u32(mt() + 0x42408));
          const t = mt();
          const q = m.u32(t + 0x42408);
          const b = m.u32(t + 0x68);
          if (m.i32(b + 4) < m.i32(q + 0x24)) {
            let tk;
            if (F.i32(0x40) === 0) tk = (m.i32(t + 0xb0) + 8) | 0;
            else {
              tk = (m.i32(t + 0xb0) + 8) | 0;
              const e = m.i32(t + 0x1ec);
              if (!(tk > e)) tk = e;
            }
            B.pointAt(fm, b, tk, OUT4);
            edi = F.i32(0x18);
            esi = F.i32(0x14);
          } else {
            if (F.i32(0x40) === 0) {
              edi = (div(m.i32(q + 0x48), 2) + div(m.i32(b + 0x30), 2)) | 0;
              F.w32(0x18, edi);
              const t2 = mt();
              esi = (div(m.i32(m.u32(t2 + 0x42408) + 0x4c), 2) + div(m.i32(m.u32(t2 + 0x68) + 0x34), 2)) | 0;
            } else {
              edi = m.i32(b + 0x30);
              F.w32(0x18, edi);
              esi = m.i32(m.u32(mt() + 0x68) + 0x34);
            }
            F.w32(0x14, esi);
          }
          if (F.i32(0x24) !== 0) {
            if (m.u8(p + 0x5b) !== 0) {
              let e = (esi - 0xb4) | 0;
              if (e >= 0 && e > 0x32) e = 0x32;
              if (e >= 0) esi = (esi - e) | 0;
              if (esi < 0) esi = 0;
            } else {
              const L = m.i32(p + 0x78);
              let e = (L - esi - 0xb4) | 0;
              if (e < 0) e = 0; else if (e > 0x32) e = 0x32;
              esi = (esi + e) | 0;
              if (L < esi) esi = L;
            }
            F.w32(0x14, esi);
          }
          if ((A.flag882Any(m, p, 6) & 0xffff) && F.i32(0x2c) !== 0 && (A.pastOf84(m, p, esi) & 0xff)) { at = 0x95399d; continue; }
          {
            const a = m.u32(p + 0xaac);
            if (a !== 0) {
              const t2 = mt();
              ebx = m.u32(t2 + 0x42408);
              if (a !== ebx && m.i32(t2 + 0x118) !== 0x75) {
                const g1 = A.toGoal(m, a, false) | 0;
                if (!(g1 > (A.toGoal(m, ebx, false) | 0))) { at = 0x95399d; continue; }
                edi = F.i32(0x18);
                esi = F.i32(0x14);
              }
            }
          }
          if (m.i32(p + 0x8f4) === 0x19a && !(F.i32(0x24) > 1)) F.w32(0x24, 1);
          else if (F.i32(0x24) === 0) {
            // 00953922: straight to the point
            m.w32(p + 0x8bc, edi);
            m.w32(p + 0x8c0, F.i32(0x14));
            m.w32(p + 0x8c4, Mv.paceA(m, p));
            const v = m.i32(p + 0x8f4);
            m.w32(p + 0x8d8, v === 0x1a0 || v === 0x19a ? m.i32(p + 0x900) : F.i32(0x2c) !== 0 ? 0x410 : 0x1000);
            m.w32(p + 0x8cc, 0x1a0);
            m.w8(p + 0x8de, m.u8(m.u32(mt() + 0x42408) + 0x830));
            at = 0x957562; continue;
          }
          // the share edi of 100 for that point against a goal-side one
          {
            const x80 = m.i32(p + 0x80);
            const d = B.distanceBetween(edi, esi, x80, Mv.endYUnflipped(m, p)) | 0;
            if (d < 0x78) edi = 0x62;
            else {
              edi = 0x5f;
              if (A.roll(m, p, 0xba4, 10) !== 0) {
                const q = m.u32(mt() + 0x42408);
                const ey = Mv.endYUnflipped(m, p);
                const h = Mv.headingTo(m, q, m.i32(p + 0x80), ey);
                const hd = i16(B.headingDifference(m, m.u16(q + 0x50), h));
                edi = (div((0xb4 - hd) | 0, 40) + 0x5f) | 0;
              }
              const q = m.u32(mt() + 0x42408);
              const qs = m.i32(q + 0x348), ps = m.i32(p + 0x348);
              if (ps < qs) edi = (edi + Math.imul((ps - qs) | 0, 4)) | 0;
            }
            const dq = S.distanceToPerson(m, p, m.u32(mt() + 0x42408), 1) | 0;
            if (dq > 0x3c) edi = (edi + 2 * ((0xc - div(dq, 5)) | 0)) | 0;
            const t = mt();
            if (m.u32(t + 0x42410) !== 0 && m.u8(t + 0x144) === 0) { if (!(edi > 0x5f)) edi = 0x5f; }
            else {
              esi = m.u32(t + 0x42408);
              if ((H.isMyMan(m, p, esi) & 0xff) || (H.c68Bit20000(m, p) !== 0 && esi === m.u32(p + 0xaa8))) { if (!(edi > 0x5a)) edi = 0x5a; }
              else if (!(G.inAttackedBox(m, p, m.i32(esi + 0x48), m.i32(esi + 0x4c)) & 0xff) && m.u8(esi + 0x9c0) !== 0) { if (!(edi > 0x28)) edi = 0x28; }
              else if (!(edi > 0x50)) edi = 0x50;
            }
          }
          // the goal-side point (esi, ebx): our end, x towards the goal
          // middle from him by how far he is from the end (as 00952524)
          ebx = Mv.endYUnflipped(m, p);
          esi = m.u32(mt() + 0x42408);
          F.w32(0x3c, ebx);
          {
            const q = esi;
            const qx = () => m.i32(m.u32(mt() + 0x42408) + 0x48);
            if (AP.notInOwnEndBox(m, q) & 0xff) {
              if (A.nearFarEnd(m, q, m.i32(q + 0x4c), 0x1c2) & 0xff) {
                const g = absd(m, (m.i32(q + 0x4c) - Mv.endYFlipped(m, q)) | 0);
                m.w32(TEMP_B, g);
                if (g > 0x12c) esi = div((qx() + m.i32(p + 0x80)) | 0, 2);
                else if (g > 0xf0) { const x = qx(); esi = div((m.i32(p + 0x80) + x * 2) | 0, 3); }
                else if (g > 0xb4) { const x = qx(); esi = div((x * 3 + m.i32(p + 0x80)) | 0, 4); }
                else if (g > 0x78) { const x = qx(); esi = div((m.i32(p + 0x80) + x * 4) | 0, 5); }
                else if (g > 0x3c) { const x = qx(); esi = div((x * 5 + m.i32(p + 0x80)) | 0, 6); }
                else { const x = qx(); esi = div((m.i32(p + 0x80) + x * 6) | 0, 7); }
              } else esi = div((m.i32(q + 0x48) + m.i32(p + 0x80)) | 0, 2);
            } else if (A.shortOf84(m, q, m.i32(q + 0x4c)) & 0xff) esi = m.i32(q + 0x48);
            else if (F.i32(0x24) > 1) {
              const t = mt();
              const sy = m.i32(t + 0x6d4), sx = m.i32(t + 0x6d0);
              const x80 = m.i32(p + 0x80);
              const a = KP.angleFull(m, x80, F.i32(0x3c), sx, sy);
              esi = (B.spinDriftX(m, a, 0x28) + x80) | 0;
              ebx = F.i32(0x3c);
            } else esi = m.i32(p + 0x80);
          }
          if (A.roll(m, p, 0xba4, 10) === 0) esi = (esi + R.randRangeLogged(m, p, -0x3c, 0x3c)) | 0;
          if ((Mv.distanceTo(m, m.u32(mt() + 0x42408), esi, ebx, 1) | 0) > 0x12c) {
            const h = KP.headingToFull(m, m.u32(mt() + 0x42408), esi, ebx);
            F.w32(0x1c, h);
            esi = (B.spinDriftX(m, h, 0x12c) + m.i32(m.u32(mt() + 0x42408) + 0x48)) | 0;
            const q = m.u32(mt() + 0x42408);
            ebx = (B.spinDriftY(m, F.i32(0x1c), 0x12c) + m.i32(q + 0x4c)) | 0;
          }
          {
            const ec = (0x64 - edi) | 0;
            m.w32(p + 0x8bc, div((Math.imul(ec, esi) + Math.imul(edi, F.i32(0x18))) | 0, 100));
            m.w32(p + 0x8c0, div((Math.imul(ec, ebx) + Math.imul(edi, F.i32(0x14))) | 0, 100));
          }
          m.w32(p + 0x8c4, Mv.paceA(m, p));
          m.w32(p + 0x8d8, m.i32(p + 0x8f4) === 0x19a ? m.i32(p + 0x900) : F.i32(0x2c) !== 0 ? 0x410 : 0x1000);
          m.w32(p + 0x8cc, 0x19a);
          m.w8(p + 0x8de, m.u8(m.u32(mt() + 0x42408) + 0x830));
          at = 0x957562; continue;
        }
        // The +0x882 bit 1 (005950c0): 00955208.
        case 0x95399d: {
          if (m.u8(p + 0x882) & 1) { at = 0x955208; continue; }
          at = 0x9539ad; continue;
        }
        // The man he presses (+0xaac, none: 00955208) is his man (008f6660),
        // and (unless on the 0x400000 instruction with the kick flag, or
        // from 0xd2 with the kick flag and the man over 20 times 0x1e less
        // the closing distance) with F+0x44 or an action of the set at his
        // +0x830: where the man is when the ball comes down (or at his
        // +0x34), y drawn towards the man's own (+0xb9c draw) and kept
        // short of our line by the spot / 0xb4; else 00954118.
        case 0x9539ad: {
          ebx = m.u32(p + 0xaac);
          F.w8(0x11, 0);
          F.w8(0x12, 0);
          F.w8(0x13, 0);
          if (ebx === 0) { at = 0x955208; continue; }
          if (!(H.isMyMan(m, p, ebx) & 0xff)) { at = 0x954118; continue; }
          if ((A.managerInstruction(m, p, 0x400000, 0x2000000) & 0xff) && m.u8(p + 0xaa7) !== 0) { at = 0x954118; continue; }
          if (m.u16(mt() + 6) >= 0xd2) {
            const cd = A.closingDistance(m, p) | 0;
            if (m.i32(ebx + 0x64) > Math.imul((0x1e - cd) | 0, 20) && m.u8(p + 0xaa7) !== 0) { at = 0x954118; continue; }
          }
          if (F.i32(0x44) === 0) {
            if (!(A.actionInSet(m.i32(p + 0x8f4)) & 0xff)) { at = 0x954118; continue; }
            if (m.u8(p + 0x906) !== m.u8(ebx + 0x830)) { at = 0x954118; continue; }
          }
          manPoint(lateTick());
          manY();
          if (manPick()) { m.w32(p + 0x8bc, ebx); at = 0x956d2d; continue; }
          at = 0x953c36; continue;
        }
        // The share edi of 100 for the man's point (F+0x28, esi) against a
        // goal-side one (manShare).
        case 0x953c36:
          edi = manShare();
          at = 0x953d2d; continue;
        // Then the goal-side point: x between the goal middle and him (by
        // his gap to his end over 0x64), or the spin drift towards the spot
        // (F+0x24 over 1), or the middle moved 0x28 to the spot's side for
        // our man of theirs at the crossing point; a +-0x14 draw without
        // the F+0x24 draw. The mix into +0x8bc / +0x8c0, y kept 0x3c (0x78
        // without +0xc78 0x10000) behind the spot or ball, within 0xc8 of
        // the end; without F+0x24 009560e3, without the kick flag 0095607a,
        // else 00954074. (00955d37 is the same code.)
        case 0x953d2d:
        case 0x955d37: {
          edi = shareNear(edi);
          edi = shareBox(edi);
          if (!(edi > 0x5a)) edi = 0x5a;
          esi = manGoalX(F.i32(0x24), true);
          if (A.roll(m, p, 0xba4, 10) === 0) esi = (esi + R.randRangeLogged(m, p, -0x14, 0x14)) | 0;
          esi = manMix(edi, esi);
          if (m.u8(m.u32(p + 0xaac) + 0x8a2) === 0) {
            F.w32(0x48, 0x3c);
            if (!(m.u32(p + 0xc78) & 0x10000)) F.w32(0x48, 0x78);
            const t = mt();
            const b = m.u32(t + 0x68);
            const k = F.i32(0x48);
            if (m.u8(p + 0x5b) !== 0) {
              let lo;
              if (Q.ballFlag3f20(m, b) & 0xff) {
                const sy = m.i32(t + 0x6d4), by = m.i32(b + 0x34);
                lo = ((sy < by ? sy : by) - k) | 0;
              } else lo = (m.i32(t + 0x6d4) - k) | 0;
              const lim = lo < 0xc8 ? lo : 0xc8;
              if (!(esi > lim)) esi = lim;
            } else {
              let hi;
              if (Q.ballFlag3f20(m, b) & 0xff) {
                const sy = m.i32(t + 0x6d4), by = m.i32(b + 0x34);
                hi = ((sy > by ? sy : by) + k) | 0;
              } else hi = (k + m.i32(t + 0x6d4)) | 0;
              const e = (m.i32(p + 0x78) - 0xc8) | 0;
              const lim = hi > e ? hi : e;
              if (!(esi < lim)) esi = lim;
            }
            m.w32(p + 0x8c0, esi);
          }
          if (F.i32(0x24) === 0) { at = 0x9560e3; continue; }
          if (m.u8(p + 0xaa7) === 0) { at = 0x95607a; continue; }
          at = 0x954074; continue;
        }
        // With the man near the far end 009560e3; else half way to the run
        // target.
        case 0x954074: {
          const a = m.u32(p + 0xaac);
          if (A.nearFarEnd(m, a, m.i32(a + 0x4c), 300) & 0xff) { at = 0x9560e3; continue; }
          halfway();
          at = 0x9560e3; continue;
        }
        // (from 0095610a) 0x199 at 4 with +0x9ba (0x1400 without), his
        // +0x830.
        case 0x9540db:
          m.w32(p + 0x8d8, m.u8(p + 0x9ba) !== 0 ? 4 : 0x1400);
          at = 0x9540f7; continue;
        case 0x9540f7:
          m.w32(p + 0x8cc, 0x199);
          at = 0x954101; continue;
        case 0x954101:
          m.w8(p + 0x8de, m.u8(m.u32(p + 0xaac) + 0x830));
          at = 0x957562; continue;
        // The man he presses (+0xaac in ebx) not his man: none, his man
        // or the claimer: 00955208. F+0x11 (he may leave him): on 0x194
        // with the +0xbac and +0xba4 draws; else with F+0x2c and both
        // draws, the man not pressed by the other side's +0x570, or near
        // the far end pressed under 0x1e (0x1c2: under 0x14), or past his
        // +0x84 pressed under 10. F+0x12: the 6 bits with the man within
        // 0x64 of our line (+0x578) in y. F+0x13: the +0xb9c draw with the
        // +0xc68 0x20000 bit. Then (00954273..00954402) the exits to
        // 00955208: his man +0xac4 with +0x9c1 and the pressed man not
        // near the far end; the pressed man past our line with +0x9ba,
        // F+0x24 and F+0x2c, he out of the attacked box (not from 0xdb with
        // the other side's +0x570 and F+0x12), behind the line by 0x3c (or
        // +0xc78 0x10000), his man 0x3c past it; with F+0x2c the man not
        // near the far end with +0xac0 and not our +0xaa8 (or not near
        // 0x1c2); the 6 bits without F+0x12, the man with the 0x60 flag,
        // not his man, not on the ball, over 0x3c from our target and past
        // our run target, nearer his goal than we (less 0x32) are to ours.
        case 0x954118: {
          if (ebx === 0 || ebx === m.u32(p + 0xac4) || ebx === m.u32(mt() + 0x42408)) { at = 0x955208; continue; }
          let f11 = false;
          if (m.i32(ebx + 0x8f4) === 0x194) {
            f11 = A.rollBac(m, p) !== 0 && A.roll(m, p, 0xba4, 10) !== 0;
          } else if (F.i32(0x2c) !== 0 && A.rollBac(m, p) !== 0 && A.roll(m, p, 0xba4, 10) !== 0) {
            const a = m.u32(p + 0xaac);
            if (m.u8(m.u32(a + 0x6c) + 0x570) !== 0 && (A.pressureField(m, a, 0x8b0, false) | 0) === 0) f11 = true;
            if (!f11) {
              const a1 = m.u32(p + 0xaac);
              if ((A.nearFarEnd(m, a1, m.i32(a1 + 0x4c), 300) & 0xff) && (A.pressureField(m, a1, 0x8b0, false) | 0) < 0x1e) f11 = true;
            }
            if (!f11) {
              const a2 = m.u32(p + 0xaac);
              if ((A.nearFarEnd(m, a2, m.i32(a2 + 0x4c), 0x1c2) & 0xff) && (A.pressureField(m, a2, 0x8b0, false) | 0) < 0x14) f11 = true;
            }
            if (!f11) {
              const a3 = m.u32(p + 0xaac);
              if ((A.pastOf84(m, a3, m.i32(a3 + 0x4c)) & 0xff) && (A.pressureField(m, a3, 0x8b0, false) | 0) < 0xa) f11 = true;
            }
          }
          if (f11) F.w8(0x11, 1);
          if ((A.flag882Any(m, p, 6) & 0xffff) &&
              absd(m, (m.i32(m.u32(p + 0xaac) + 0x4c) - m.i32(team() + 0x578)) | 0) < 0x64) F.w8(0x12, 1);
          if (H.c68Bit20000(m, p) !== 0) F.w8(0x13, (H.rollField(m, p, 0xb9c, 2) | 0) > 0 ? 1 : 0);
          edi = m.u32(p + 0xac4);
          if (edi !== 0 && m.u8(edi + 0x9c1) !== 0) {
            const a = m.u32(p + 0xaac);
            if (!(A.nearFarEnd(m, a, m.i32(a + 0x4c), 300) & 0xff)) { at = 0x955208; continue; }
          }
          const fl5b = m.u8(p + 0x5b) !== 0;
          const line = m.i32(team() + 0x578);
          const ay = m.i32(m.u32(p + 0xaac) + 0x4c);
          let skip2c = false;
          if ((fl5b ? ay < line : ay > line) && m.u8(p + 0x9ba) !== 0 && F.i32(0x24) !== 0) {
            if (F.i32(0x2c) === 0) skip2c = true;
            else if (!(JC.inAttackedBoxHere(m, p) & 0xff) &&
                     !(m.u16(mt() + 6) >= 0xdb && m.u8(m.u32(p + 0x70) + 0x570) !== 0 && F.u8(0x12) !== 0)) {
              let behind = (m.u32(p + 0xc78) & 0x10000) !== 0;
              if (!behind) behind = fl5b ? m.i32(p + 0x4c) < ((line - 0x3c) | 0) : m.i32(p + 0x4c) > ((line + 0x3c) | 0);
              if (behind && edi !== 0) {
                if (fl5b ? m.i32(edi + 0x4c) > ((line + 0x3c) | 0) : m.i32(edi + 0x4c) < ((line - 0x3c) | 0)) { at = 0x955208; continue; }
              }
            }
          }
          if (!skip2c && F.i32(0x2c) !== 0) {
            const a = m.u32(p + 0xaac);
            if (!(A.nearFarEnd(m, a, m.i32(a + 0x4c), 300) & 0xff) && m.i32(a + 0xac0) !== 0) {
              if (a !== m.u32(p + 0xaa8)) { at = 0x955208; continue; }
              if (!(A.nearFarEnd(m, a, m.i32(a + 0x4c), 0x1c2) & 0xff)) { at = 0x955208; continue; }
            }
          }
          if ((A.flag882Any(m, p, 6) & 0xffff) && F.u8(0x12) === 0) {
            const a = m.u32(p + 0xaac);
            if ((QC.hasFlag60(m, a) & 0xffff) && a !== edi && m.u8(a + 0x8a2) === 0 &&
                (H.targetDistance(m, p, m.i32(a + 0x48), m.i32(a + 0x4c)) | 0) > 0x3c) {
              const a1 = m.u32(p + 0xaac);
              const t1 = H.targetDistance(m, p, m.i32(a1 + 0x48), m.i32(a1 + 0x4c)) | 0;
              if (t1 > (FM.distanceToRunTarget(m, p) | 0)) {
                const g = ((A.toGoal(m, p, true) | 0) - 0x32) | 0;
                if (g > (A.toGoal(m, m.u32(p + 0xaac), false) | 0)) { at = 0x955208; continue; }
              }
            }
          }
          at = 0x954408; continue;
        }
        // The man he presses (not his man, F+0x11..0x13 set): out of reach
        // with the line flag (reachOut): 00955208.
        case 0x954408:
          if (reachOut()) { at = 0x955208; continue; }
          at = 0x954534; continue;
        // He stays on him near the far end, with F+0x11 / 0x12 / 0x13, or
        // as stayOn says; else 00955208.
        case 0x954534: {
          ebx = m.u32(p + 0xaac);
          if (A.nearFarEnd(m, ebx, m.i32(ebx + 0x4c), 300) & 0xff) { at = 0x954651; continue; }
          if (F.u8(0x11) !== 0 || F.u8(0x12) !== 0 || F.u8(0x13) !== 0) { at = 0x954651; continue; }
          if (!stayOn(ebx)) { at = 0x955208; continue; }
          at = 0x954651; continue;
        }
        // Without the line flag nor F+0x11, spotOn; then offsideOut; on
        // 0x192 (the man not near the far end, no other side's +0x570, no
        // F+0x11..0x13) only with the line flag and he nearer his goal than
        // we are to ours; then turnedOut. Each drops him: 00955208.
        case 0x954651: {
          if (!(A.flag882Any(m, p, 6) & 0xffff) && F.u8(0x11) === 0 && !spotOn()) { at = 0x955208; continue; }
          if (offsideOut()) { at = 0x955208; continue; }
          esi = m.u32(p + 0xaac);
          if (!(A.nearFarEnd(m, esi, m.i32(esi + 0x4c), 300) & 0xff) && m.i32(p + 0x8f4) === 0x192 &&
              m.u8(m.u32(p + 0x70) + 0x570) === 0 && F.u8(0x11) === 0 && F.u8(0x13) === 0 && F.u8(0x12) === 0) {
            if (!(A.flag882Any(m, p, 6) & 0xffff)) { at = 0x955208; continue; }
            const tg = A.toGoal(m, esi, false) | 0;
            if (!((A.toGoal(m, p, true) | 0) > tg)) { at = 0x955208; continue; }
          }
          if (turnedOut()) { at = 0x955208; continue; }
          // where he is when the ball comes down, the y draw (as 009539ad)
          manPoint(lateTick());
          manY();
          if (manPick()) { at = 0x954b5f; continue; }
          at = 0x954af5; continue;
        }
        // The share (esi) as at 00953c36, the distance and +0x570 terms,
        // at least 0x5a (his man, or our +0xaa8 with +0xc68 0x20000) or
        // 0x50; the goal-side x (edi) with a +-0x14 draw; the mix; with
        // F+0x24 (and without the +0xc68 bit or with the kick flag) the
        // point not near the far end for him, and not from 0xdb with the
        // other side's +0x570 and F+0x12: half way to the run target. Then
        // without his +0x8a2 the y bounds (clampD5): 009560e3.
        case 0x954af5: {
          esi = manShare();
          esi = shareNear(esi);
          esi = shareBox(esi);
          esi = shareFloor(esi);
          edi = manGoalX(F.i32(0x24), true);
          if (A.roll(m, p, 0xba4, 10) === 0) edi = (edi + R.randRangeLogged(m, p, -0x14, 0x14)) | 0;
          esi = manMix(esi, edi);
          if (F.i32(0x24) !== 0 && (H.c68Bit20000(m, p) === 0 || m.u8(p + 0xaa7) !== 0) &&
              !(A.nearFarEnd(m, m.u32(p + 0xaac), esi, 300) & 0xff) &&
              !(m.u16(mt() + 6) >= 0xdb && m.u8(m.u32(p + 0x70) + 0x570) !== 0 && F.u8(0x12) !== 0)) halfway();
          if (m.u8(m.u32(p + 0xaac) + 0x8a2) !== 0) { at = 0x9560e3; continue; }
          clampD5();
          at = 0x9560e3; continue;
        }
        // To his point (ebx, F+0x20) at full pace, 0x197 at 0x10.
        case 0x954b5f:
          m.w32(p + 0x8bc, ebx);
          m.w32(p + 0x8c0, F.i32(0x20));
          m.w32(p + 0x8c4, Mv.paceA(m, p));
          m.w32(p + 0x8d8, 0x10);
          m.w32(p + 0x8cc, 0x197);
          at = 0x954b90; continue;
        case 0x954b90:
          m.w8(p + 0x8de, m.u8(m.u32(p + 0xaac) + 0x830));
          at = 0x957562; continue;
        // No man to press: to the run target (F+0x28 / F+0x20); our keeper
        // (F+0x6c) out with the ball in our box: to the line in front of
        // him, 0x1ab.
        case 0x955208: {
          RT.targetPoint(fm, p, FBASE + 0x28, FBASE + 0x20, 0);
          edi = F.i32(0x6c);
          if (edi !== 0 && keeperGo(edi >>> 0)) {
            keeperLine();
            m.w32(p + 0x8cc, 0x1ab);
            at = 0x9552e3; continue;
          }
          m.w32(p + 0x8bc, F.i32(0x28));
          m.w32(p + 0x8c0, F.i32(0x20));
          m.w32(p + 0x8c4, pickPace());
          edi = paceNear();
          at = 0x95557c; continue;
        }
        case 0x9552e3:
          m.w32(p + 0x8c4, Mv.paceA(m, p));
          m.w32(p + 0x8d8, 0x1000);
          at = 0x957562; continue;
        // +0x8d8 (edi the distance): near the far end (with the other
        // side's +0x570, or the 0x60 flag and the kick flag) 0x1000 within
        // 0x78, else 0x4010.
        case 0x95557c:
          if (m.u8(team() + 0x570) === 0) {
            if (!(QC.hasFlag60(m, p) & 0xffff)) { at = 0x9555d4; continue; }
            if (m.u8(p + 0xaa7) === 0) { at = 0x9555de; continue; }
          }
          if (!(A.nearFarEnd(m, p, m.i32(p + 0x8c0), 0x1c2) & 0xff)) { at = 0x9555d4; continue; }
          m.w32(p + 0x8d8, edi <= 0x78 ? 0x1000 : 0x4010);
          at = 0x9557ea; continue;
        case 0x9555d4:
          if (m.u8(p + 0xaa7) !== 0) { at = 0x955621; continue; }
          at = 0x9555de; continue;
        // The wing flag, facing the point within 0x78 and under 0xc8 to it: 2.
        case 0x9555de:
          if ((Mv.flag882(m, p) & 0xffff) && (A.facing(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0), 0x78, 0) & 0xff) &&
              (Mv.distanceTo(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0), 1) | 0) < 0xc8) { at = 0x9557e0; continue; }
          at = 0x955621; continue;
        // With F+0x24, our +0x52c (or without the kick flag with the line
        // flag and +0x9b9 under 3): y kept 0x1e short of his +0x84, 2 with
        // the kick flag (0x1000 without).
        case 0x955621: {
          if (F.i32(0x24) !== 0) {
            let go = m.u32(team() + 0x52c) === p;
            if (!go && m.u8(p + 0xaa7) === 0 && (A.flag882Any(m, p, 6) & 0xffff) && m.i8(p + 0x9b9) < 3) go = true;
            if (go) {
              let y = m.i32(p + 0x8c0);
              const a = m.i32(p + 0x84);
              if (fl()) { const lim = (a - 0x1e) | 0; if (y >= lim) y = lim; }
              else { const lim = (a + 0x1e) | 0; if (y <= lim) y = lim; }
              m.w32(p + 0x8c0, y);
              m.w32(p + 0x8d8, m.u8(p + 0xaa7) !== 0 ? 2 : 0x1000);
              at = 0x9557ea; continue;
            }
          }
          at = 0x955697; continue;
        }
        // Without +0x882 bit 1 nor the kick flag: near the far end with the
        // spot near our line and under 0xc8 to the point 2; short of his
        // +0x84 with +0x9ba over 0xc8 from the spot and +0x9b8 over 2: 4;
        // else 0x1000.
        case 0x955697:
          if ((m.u8(p + 0x882) & 1) || m.u8(p + 0xaa7) !== 0) { at = 0x955778; continue; }
          if (A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) {
            const t = mt();
            if ((B.nearOwnLine(m, m.u32(t + 0x68), m.i32(p + 0x6c), m.i32(t + 0x6d4)) & 0xff) &&
                (Mv.distanceTo(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0), 1) | 0) < 0xc8) { at = 0x9557e0; continue; }
          }
          if ((A.shortOf84(m, p, m.i32(p + 0x4c)) & 0xff) && m.u8(p + 0x9ba) !== 0 &&
              absd(m, (m.i32(p + 0x4c) - m.i32(mt() + 0x6d4)) | 0) > 0xc8 && m.i8(p + 0x9b8) > 2) {
            m.w32(p + 0x8d8, 4);
            at = 0x9557ea; continue;
          }
          if (m.u8(p + 0xaa7) === 0) A.shortOf84(m, p, m.i32(mt() + 0x6d4));  // (its answer is not used)
          m.w32(p + 0x8d8, 0x1000);
          at = 0x9557ea; continue;
        // Over 0xc8 away with F+0x2c 0x5000; without +0xb28 (or from 0xd1
        // without the 0x40000 instruction) 2; else 4 under 0x64, 0x1000
        // under 0xc8, 2.
        case 0x955778:
          if (edi > 0xc8 && F.i32(0x2c) !== 0) { m.w32(p + 0x8d8, 0x5000); at = 0x9557ea; continue; }
          if (m.u16(mt() + 6) >= 0xd1 && !(A.managerInstruction(m, p, 0x40000, 0x400000) & 0xff)) { at = 0x9557e0; continue; }
          if (m.u8(p + 0xb28) === 0) { at = 0x9557e0; continue; }
          m.w32(p + 0x8d8, edi < 0x64 ? 4 : edi >= 0xc8 ? 2 : 0x1000);
          at = 0x9557ea; continue;
        case 0x9557e0:
          m.w32(p + 0x8d8, 2);
          at = 0x9557ea; continue;
        // 0x192 and the drift off the line (lineDrift).
        case 0x9557ea: {
          const h = lineDrift();
          if (h === null) { at = 0x957562; continue; }
          eax = h;
          at = 0x957376; continue;
        }
        // (eax the heading, `pushed` the gap) both spin drifts off the point.
        case 0x957375:
          eax = edi;
          at = 0x957376; continue;
        case 0x957376: {
          const dx = B.spinDriftX(m, eax, pushed);
          m.w32(p + 0x8bc, (m.i32(p + 0x8bc) - dx) | 0);
          const g = m.i32(TEMP_B);
          const dy = B.spinDriftY(m, F.i32(0x1c), g < 0 ? 0 : g);
          m.w32(p + 0x8c0, (m.i32(p + 0x8c0) - dy) | 0);
          at = 0x957562; continue;
        }
        // (from 00951526, edi MATCH, esi +0x8f4) a restart pending: the
        // restart move unless 0x50 ticks after it (without +0x42424): to
        // 009559dc. None: on 0x4b6 / 0x642 / 0x579 (or with the line flag
        // 0x57c / 0x644 / 0x4b8) without +0x570 nor +0x9ba within 0x50
        // ticks: 00951607 (the jitter).
        case 0x955943: {
          if (m.u32(edi + 0x5ec0) !== 0) {
            if (m.u32(edi + 0x42424) === 0 && ((m.i32(edi + 0xb0) - m.i32(edi + 0x5ed0)) | 0) >= 0x50) { at = 0x9559dc; continue; }
            FR.restartMove(m, p, 0);
            at = 0x957562; continue;
          }
          if (!(esi === 0x4b6 || esi === 0x642 || esi === 0x579)) {
            if (!(Mv.flag882(m, p) & 0xffff)) { at = 0x9559dc; continue; }
            if (!(esi === 0x57c || esi === 0x644 || esi === 0x4b8)) { at = 0x9559dc; continue; }
          }
          if (m.u8(team() + 0x570) !== 0 || m.u8(p + 0x9ba) !== 0) { at = 0x9559dc; continue; }
          if (((m.i32(edi + 0xb0) - m.i32(edi + 0x5ed0)) | 0) < 0x50) { at = 0x951607; continue; }
          at = 0x9559dc; continue;
        }
        // With the kick flag, without F+0x2c and F+0x40, with +0x882 bit 1
        // or no man pressed: 00956d5d. Not his man (or no act on him
        // without F+0x44): 0095611f. Else as 009539ad.
        case 0x9559dc:
          if (m.u8(p + 0xaa7) !== 0) { at = 0x956d5d; continue; }
          if (F.i32(0x2c) === 0 && F.i32(0x40) === 0) { at = 0x956d5d; continue; }
          if (m.u8(p + 0x882) & 1) { at = 0x956d5d; continue; }
          ebx = m.u32(p + 0xaac);
          if (ebx === 0) { at = 0x956d5d; continue; }
          if (!(H.isMyMan(m, p, ebx) & 0xff)) { at = 0x95611f; continue; }
          if (F.i32(0x44) === 0) {
            if (!(A.actionInSet(m.i32(p + 0x8f4)) & 0xff)) { at = 0x95611f; continue; }
            if (m.u8(p + 0x906) !== m.u8(ebx + 0x830)) { at = 0x95611f; continue; }
          }
          manPoint(lateTick());
          manY();
          if (manPick()) { m.w32(p + 0x8bc, ebx); at = 0x956d2d; continue; }
          at = 0x955c40; continue;
        case 0x955c40:
          edi = manShare();
          at = 0x955d37; continue;
        // 00954074's twin without the man near the far end test: with
        // 0xd9, F+0x2c, the point's x outside our end box and the line
        // flag, x half way to the run target.
        case 0x95607a: {
          if (m.u16(mt() + 6) >= 0xd9 && F.i32(0x2c) !== 0 &&
              (AP.xNotInOwnEndBox(m, p, m.i32(p + 0x8bc)) & 0xff) && (A.flagWithLine(m, p, 0x882, 6) & 0xffff)) {
            RT.targetPoint(fm, p, FBASE + 0x28, FBASE + 0x20, 0);
            m.w32(p + 0x8bc, (div(m.i32(p + 0x8bc), 2) + div(F.i32(0x28), 2)) | 0);
          }
          at = 0x9560e3; continue;
        }
        // Full pace; over 0x3c away 0x199 at 0x410, else 009540db.
        case 0x9560e3:
          m.w32(p + 0x8c4, Mv.paceA(m, p));
          if (!((Mv.distanceTo(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0), 1) | 0) > 0x3c)) { at = 0x9540db; continue; }
          m.w32(p + 0x8d8, 0x410);
          at = 0x9540f7; continue;
        // The man he presses (ebx) not his man: as 00954118 without
        // F+0x11..0x13 (the line test there only decides whether F+0x2c is
        // read again); then reachOut, stayOn, spotOn, offsideOut, the 0x192
        // test and turnedOut, each to 00956d5d.
        case 0x95611f: {
          if (ebx === 0) { at = 0x956d5d; continue; }
          {
            const y = m.i32(ebx + 0x4c), line = m.i32(team() + 0x578);
            if ((fl() ? y < line : y > line) && m.u8(p + 0x9ba) !== 0) F.i32(0x24);
          }
          if (F.i32(0x2c) !== 0 && !(A.nearFarEnd(m, ebx, m.i32(ebx + 0x4c), 300) & 0xff) && m.i32(ebx + 0xac0) !== 0) {
            if (ebx !== m.u32(p + 0xaa8)) { at = 0x956d5d; continue; }
            if (!(A.nearFarEnd(m, ebx, m.i32(ebx + 0x4c), 0x1c2) & 0xff)) { at = 0x956d5d; continue; }
          }
          if ((A.flag882Any(m, p, 6) & 0xffff) && (QC.hasFlag60(m, ebx) & 0xffff) && m.u8(ebx + 0x8a2) === 0 &&
              (H.targetDistance(m, p, m.i32(ebx + 0x48), m.i32(ebx + 0x4c)) | 0) > 0x3c) {
            const a1 = m.u32(p + 0xaac);
            const t1 = H.targetDistance(m, p, m.i32(a1 + 0x48), m.i32(a1 + 0x4c)) | 0;
            if (t1 > (FM.distanceToRunTarget(m, p) | 0)) {
              const g = ((A.toGoal(m, p, true) | 0) - 0x32) | 0;
              if (g > (A.toGoal(m, m.u32(p + 0xaac), false) | 0)) { at = 0x956d5d; continue; }
            }
          }
          at = 0x95620b; continue;
        }
        case 0x95620b:
          if (reachOut()) { at = 0x956d5d; continue; }
          at = 0x95632f; continue;
        case 0x95632f: {
          ebx = m.u32(p + 0xaac);
          if (!(A.nearFarEnd(m, ebx, m.i32(ebx + 0x4c), 300) & 0xff) && !stayOn(ebx)) { at = 0x956d5d; continue; }
          if (!(A.flag882Any(m, p, 6) & 0xffff) && !spotOn()) { at = 0x956d5d; continue; }
          if (offsideOut()) { at = 0x956d5d; continue; }
          esi = m.u32(p + 0xaac);
          if (!(A.nearFarEnd(m, esi, m.i32(esi + 0x4c), 300) & 0xff) && m.i32(p + 0x8f4) === 0x192 &&
              m.u8(m.u32(p + 0x70) + 0x570) === 0) {
            if (!(A.flag882Any(m, p, 6) & 0xffff)) { at = 0x956d5d; continue; }
            const tg = A.toGoal(m, esi, false) | 0;
            if (!((A.toGoal(m, p, true) | 0) > tg)) { at = 0x956d5d; continue; }
          }
          if (turnedOut()) { at = 0x956d5d; continue; }
          at = 0x9566d1; continue;
        }
        // Where he is at tick + 4; ebx F+0x24 (at least 1 on 0x199; none:
        // 00956d23). The share: 0x62 within 0xb4 of our goal, else 0x5f
        // (more as he faces our goal with the +0xba4 draw) less four times
        // the pace he lacks; the distance term; the floor; the goal-side x
        // (no crossing point) with a +-0x3c draw; the mix; half way to the
        // run target (without the +0xc68 bit or with the kick flag, the
        // point not near the far end for him); the y bounds without his
        // +0x8a2.
        case 0x9566d1: {
          manPoint((m.i32(mt() + 0xb0) + 4) | 0);
          ebx = F.i32(0x24);
          if (m.i32(p + 0x8f4) === 0x199 && !(ebx > 1)) ebx = 1;
          else if (ebx === 0) { at = 0x956d23; continue; }
          {
            const x80 = m.i32(p + 0x80);
            const ey = Mv.endYUnflipped(m, p);
            const d = B.distanceBetween(F.i32(0x28), F.i32(0x20), x80, ey) | 0;
            if (d < 0xb4) esi = 0x62;
            else {
              esi = 0x5f;
              if (A.roll(m, p, 0xba4, 10) !== 0) {
                const ey2 = Mv.endYUnflipped(m, p);
                const h = Mv.headingTo(m, m.u32(p + 0xaac), m.i32(p + 0x80), ey2);
                const hd = i16(B.headingDifference(m, m.u16(m.u32(p + 0xaac) + 0x50), h));
                esi = (div((0xb4 - hd) | 0, 40) + 0x5f) | 0;
              }
              const ps = m.i32(p + 0x348), as = m.i32(m.u32(p + 0xaac) + 0x348);
              if (ps < as) esi = (esi + Math.imul((ps - as) | 0, 4)) | 0;
            }
          }
          esi = shareNear(esi);
          esi = shareFloor(esi);
          edi = manGoalX(ebx, false);
          if (A.roll(m, p, 0xba4, 10) === 0) edi = (edi + R.randRangeLogged(m, p, -0x3c, 0x3c)) | 0;
          esi = manMix(esi, edi);
          if ((H.c68Bit20000(m, p) === 0 || m.u8(p + 0xaa7) !== 0) &&
              !(A.nearFarEnd(m, m.u32(p + 0xaac), esi, 300) & 0xff)) halfway();
          if (m.u8(m.u32(p + 0xaac) + 0x8a2) === 0) clampD5();
          at = 0x956cb8; continue;
        }
        // Full pace, 0x199: over 0x3c away at 0x410, else 4 with +0x9ba
        // (0x1400 without); his +0x830.
        case 0x956cb8:
          m.w32(p + 0x8c4, Mv.paceA(m, p));
          if ((Mv.distanceTo(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0), 1) | 0) > 0x3c) m.w32(p + 0x8d8, 0x410);
          else m.w32(p + 0x8d8, m.u8(p + 0x9ba) !== 0 ? 4 : 0x1400);
          m.w32(p + 0x8cc, 0x199);
          at = 0x954b90; continue;
        case 0x956d23:
          m.w32(p + 0x8bc, F.i32(0x28));
          at = 0x956d2d; continue;
        // To his point (+0x8bc, F+0x20) at full pace, 0x197 at 0x10.
        case 0x956d2d:
          m.w32(p + 0x8c0, F.i32(0x20));
          m.w32(p + 0x8c4, Mv.paceA(m, p));
          m.w32(p + 0x8d8, 0x10);
          m.w32(p + 0x8cc, 0x197);
          at = 0x954101; continue;
        // No man to press (the restart-order side): to the run target; on
        // 0x1ab our keeper out (keeperGo): the line in front of him; else
        // the pace, +0x8d8 and the drift as from 009552ff.
        case 0x956d5d: {
          RT.targetPoint(fm, p, FBASE + 0x28, FBASE + 0x20, 0);
          edi = F.i32(0x6c);
          if (edi !== 0 && m.i32(p + 0x8f4) === 0x1ab && keeperGo(edi >>> 0)) {
            keeperLine();
            m.w32(p + 0x8cc, 0x1ab);
            at = 0x9552e3; continue;
          }
          m.w32(p + 0x8bc, F.i32(0x28));
          m.w32(p + 0x8c0, F.i32(0x20));
          m.w32(p + 0x8c4, pickPace());
          edi = paceNear();
          at = 0x9570c2; continue;
        }
        // +0x8d8: as 0095557c; then the wing flag facing the point (2);
        // +0x882 bit 1 (2); near the far end with the spot near our line
        // and under 0xc8 to the point (2); short of his +0x84 with +0x9ba
        // and +0x9b8 over 2 (4); else 0x1000.
        case 0x9570c2:
          if (m.u8(team() + 0x570) === 0) {
            if (!(QC.hasFlag60(m, p) & 0xffff)) { at = 0x95711a; continue; }
            if (m.u8(p + 0xaa7) === 0) { at = 0x957124; continue; }
          }
          if (!(A.nearFarEnd(m, p, m.i32(p + 0x8c0), 0x1c2) & 0xff)) { at = 0x95711a; continue; }
          m.w32(p + 0x8d8, edi <= 0x78 ? 0x1000 : 0x4010);
          at = 0x957235; continue;
        case 0x95711a:
          if (m.u8(p + 0xaa7) !== 0) { at = 0x957172; continue; }
          at = 0x957124; continue;
        case 0x957124:
          if ((Mv.flag882(m, p) & 0xffff) && (A.facing(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0), 0x78, 0) & 0xff) &&
              (Mv.distanceTo(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0), 1) | 0) < 0xc8) {
            m.w32(p + 0x8d8, 2);
            at = 0x957235; continue;
          }
          at = 0x957172; continue;
        case 0x957172:
          if (m.u8(p + 0x882) & 1) { m.w32(p + 0x8d8, 2); at = 0x957235; continue; }
          if (A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) {
            const t = mt();
            if ((B.nearOwnLine(m, m.u32(t + 0x68), m.i32(p + 0x6c), m.i32(t + 0x6d4)) & 0xff) &&
                (Mv.distanceTo(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0), 1) | 0) < 0xc8) {
              m.w32(p + 0x8d8, 2);
              at = 0x957235; continue;
            }
          }
          if ((A.shortOf84(m, p, m.i32(p + 0x4c)) & 0xff) && m.u8(p + 0x9ba) !== 0 && m.i8(p + 0x9b8) > 2) {
            m.w32(p + 0x8d8, 4);
            at = 0x957235; continue;
          }
          if (m.u8(p + 0xaa7) === 0) A.shortOf84(m, p, m.i32(mt() + 0x6d4));  // (its answer is not used)
          m.w32(p + 0x8d8, 0x1000);
          at = 0x957235; continue;
        case 0x957235: {
          const h = lineDrift();
          if (h === null) { at = 0x957562; continue; }
          edi = h;
          at = 0x957375; continue;
        }
        // The common end: with a wall to form (MATCH+0x42680) the wall spot.
        case 0x957562:
          if (m.u32(mt() + 0x42680) !== 0) H.wallSpot(m, p);
          return 0;
        default:
          return at;
      }
    }
  }

  const api = { root4c, NotPorted, Frame };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMFourCRoot4c = api;
})(this);
