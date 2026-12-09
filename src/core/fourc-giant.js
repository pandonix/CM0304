// 00921510 (4.1.0 009468f0) MATCH_PLAYER: the 4c giant, the tick of a
// player without the ball (P3-C4). It decides whether he challenges for a
// ball in the air (0091f280) or on the ground (0091cd80), chases it
// (00932250), hands over to the 4c root 0094a690, or runs somewhere: the
// run target goes to +0x8bc / +0x8c0, the pace to +0x8c4, the tick to
// +0x8d0, the run options to +0x8d8 and the action code to +0x8cc.
//
// Ported from cm0304.exe 4.1.5 label by label (the run loop below; every
// jump is `at = <label>; continue;`). Blocks are compared with the
// original through frontier probes (tools/match-oracle/groups_p3c4.py).
//
// The frame: 0x48 bytes of locals, addressed from the esp the function
// has right after `sub esp, 0x48` (offset 0 = the lowest local). The
// original pushes ebx/esi at once and edi/ebp later, so its esp offsets
// shift; the offsets here do not.
//
// Probe cases (test harness only) pass (PROBE_FRONT or PROBE_WHOLE, dump):
//   - a call of 0094a690 (the 4c root, being ported by P3-C3) writes
//     0x0094a690 and the player to dump + 0x90 and returns from the giant
//     (every such call is a tail call);
//   - a call of 00932250 runs chaseBall with its own probe at dump + 0x90
//     (it writes 0x00921510 and the player there where it would call this
//     function again);
//   - with PROBE_FRONT the run stops at the first label without a case:
//     the frame bytes set so far go to dump + 0x10 + offset, the label to
//     dump + 0x80.
// Without a probe those calls throw NotPorted.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const R = node ? require('./random.js') : root.CMRandom;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const B = node ? require('./ball.js') : root.CMBall;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const S = node ? require('./shared-leaves.js') : root.CMSharedLeaves;
  const Q = node ? require('./query.js') : root.CMQuery;
  const QC = node ? require('./cached.js') : root.CMCached;
  const PE = node ? require('./person.js') : root.CMPerson;
  const P = node ? require('./act-player.js') : root.CMActPlayer;
  const G = node ? require('./geometry.js') : root.CMGeometry;
  const KH = node ? require('./kick-helpers.js') : root.CMKickHelpers;
  const KP = node ? require('./kick-plan.js') : root.CMKickPlan;
  const L4C = node ? require('./fourc-leaves.js') : root.CMFourCLeaves;
  const L4D = node ? require('./fourd-leaves.js') : root.CMFourDLeaves;
  const GT = node ? require('./fourc-gates.js') : root.CMFourCGates;
  const BN = node ? require('./ball-nearest.js') : root.CMBallNearest;
  const FD = node ? require('./feet-distance.js') : root.CMFeetDistance;
  const IP = node ? require('./intercept-point.js') : root.CMInterceptPoint;
  const CY = node ? require('./fourc-cycle.js') : root.CMFourCCycle;
  const RT = node ? require('./fourd-root.js') : root.CMFourDRoot;

  const TEMP_A = 0x00dbf118;   // scratch globals the engine leaves draws in
  const TEMP_B = 0x00dbf11c;
  const DEBUG = 0x00ea5a8c;    // the original's abs() scratch global
  const FEET = 0x00dbf120;     // ball-at-feet offsets: (x, y) at +0, +4, 0x3c bytes a heading
  const ROOT4C = 0x0094a690;
  const SELF = 0x00921510;
  const MARK = 0x90;           // dump offset of the stop marker
  const FSIZE = 0x48;
  const i16 = v => (v << 16) >> 16;
  const u16 = v => v & 0xffff;
  const div = (a, b) => {
    if ((b | 0) === 0) throw new RangeError('integer division by zero');
    if ((a | 0) === -0x80000000 && (b | 0) === -1) throw new RangeError('integer division overflow');
    return ((a | 0) / (b | 0)) | 0;
  };
  const roll = (m, p, n) => R.randLogged(m, p, n | 0);
  const late3 = v => v === 0x1c4 || v === 0x19e || v === 0x19f;
  const late5 = v => late3(v) || v === 0x190 || v === 0x191;
  const special = v => v >= 0x138 && v <= 0x13b;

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

  // Memory as callees see it: the frame at FBASE (callees given the
  // address of a local), the rest the match memory.
  const FBASE = 0x0e300000;
  const fa = o => (FBASE + o) | 0;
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
    constructor(at) { super(`00921510: ${at.toString(16)} not ported`); this.at = at; }
  }

  // 008d1b60 as the full eax: the difference in the low word, 0 above.
  const hdFull = (m, a, b) => u16(B.headingDifference(m, a, b));

  // The whole function (fastcall on the player, no arguments).
  function giant(m, p, probe) {
    p >>>= 0;
    const F = new Frame();
    const at = run(m, p, F, probe);
    if (at === 0) return;
    if (probe && probe.front) {
      for (let o = 0; o < FSIZE; o++) if (F.seen[o]) m.w8((probe.dump + 0x10 + o) >>> 0, F.u8(o));
      m.w32((probe.dump + 0x80) >>> 0, at);
      return;
    }
    throw new NotPorted(at);
  }

  function run(m, p, F, probe) {
    const fm = frameMem(m, F);
    const mt = () => m.u32(p + 0x68);
    const ver = () => m.u16(mt() + 6);
    const pastLine = () => L4C.ballPastLine(m, p, m.u32(p + 0x70)) & 0xff;
    // The tail calls of the 4c cycle.
    const root4c = () => {
      if (probe) {
        m.w32((probe.dump + MARK) >>> 0, ROOT4C);
        m.w32((probe.dump + MARK + 4) >>> 0, p);
        return 0;
      }
      throw new NotPorted(ROOT4C);
    };
    const chase = () => {
      if (probe) CY.chaseBall(m, p, { dump: (probe.dump + MARK) >>> 0 });
      else CY.chaseBall(m, p);
      return 0;
    };
    const air = () => {
      m.w32(p + 0x8d8, 0x10);
      m.w32(p + 0x8cc, CY.airChallenge(m, p, (p + 0x8c8) >>> 0));
      return 0;
    };
    const noTarget = v => {
      m.w32(p + 0x8bc, v);
      m.w32(p + 0x8c0, v);
      m.w32(p + 0x8c4, v);
    };
    const intercept = (ox, oy, flags) => IP.interceptPoint(fm, p, ox >>> 0, oy >>> 0, fa(0xc), flags);
    // The turn from the ball's heading to the run target: 0..3 steps of
    // 45 / 105 / 165 degrees (F+4 keeps the difference).
    const turnSteps = () => {
      const b = m.u32(mt() + 0x68);
      const ty = m.i32(p + 0x8c0), tx = m.i32(p + 0x8bc);
      const hb = m.i16(b + 0x3eec);
      const h = Mv.headingTo(m, p, tx, ty);
      let d = (i16(h) - hb) | 0;
      m.w32(DEBUG, d);
      if (!(d > 0)) d = -d | 0;
      F.w32(4, d);
      if (i16(d) > 0xb4) { d = (0x168 - d) | 0; F.w32(4, d); }
      const a = i16(d);
      return (a > 0x2d ? 1 : 0) + (a > 0x69 ? 1 : 0) + (a > 0xa5 ? 1 : 0);
    };
    // The run in to (+0x8bc, +0x8c0) at his pace: 0x1c4 when the frame
    // figure at fo is 0xf or more, else 0x19e; short of the target by the
    // ball-at-feet step unless he may attack the box there, his goal line
    // the heading when he gets there in time (option 2).
    const runIn = fo => {
      m.w32(p + 0x8c4, Mv.paceA(m, p));
      const v = F.i32(fo);
      m.w32(p + 0x8d8, 0x10);
      if (v >= 0xf) { m.w32(p + 0x8cc, 0x1c4); return 0; }
      {
        const y = m.i32(p + 0x8c0), x = m.i32(p + 0x8bc);
        if (!(P.mayAttackBox(m, p, x, y) & 0xff)) {
          const t = m.i32(p + 0x8d0), yy = m.i32(p + 0x8c0), xx = m.i32(p + 0x8bc);
          let h;
          if (A.reachable(m, p, xx, yy, t, 1) & 0xff) {
            const ey = Mv.endYFlipped(m, p);
            h = PE.angleTo(m, m.i32(p + 0x48), m.i32(p + 0x4c), m.i32(p + 0x80), ey);
            m.w32(p + 0x8d8, 2);
          } else {
            const y2 = m.i32(p + 0x8c0), x2 = m.i32(p + 0x8bc);
            h = PE.angleTo(m, m.i32(p + 0x48), m.i32(p + 0x4c), x2, y2);
          }
          const k = Math.imul(i16(h), 0x3c);
          const x3 = m.i32(p + 0x8bc), y3 = m.i32(p + 0x8c0);
          m.w32(p + 0x8bc, (x3 - m.i32((FEET + k) >>> 0)) | 0);
          m.w32(p + 0x8c0, (y3 - m.i32((FEET + 4 + k) >>> 0)) | 0);
        }
      }
      m.w32(p + 0x8cc, F.i32(fo) >= 0xf ? 0x1c4 : 0x19e);
      return 0;
    };
    // The run to (F+0x14, F+0x18) as 0x190: F+4 the turn from the ball's
    // heading; with the ball loose (008c5510) and near enough the goal or
    // F+0x10, give up (null) when he cannot get there in time; else mark
    // him the last man (008cd9e0) unless someone holds the ball or an
    // opponent is the last man.
    const runToSpot = (big) => {
      m.w32(p + 0x8bc, F.i32(0x14));
      m.w32(p + 0x8c0, F.i32(0x18));
      m.w32(p + 0x8c4, Mv.paceA(m, p));
      m.w32(p + 0x8d8, 4);
      m.w32(p + 0x8cc, 0x190);
      return spotTail(big);
    };
    const spotTail = (big) => {
      const b = m.u32(mt() + 0x68);
      const ty = m.i32(p + 0x8c0), tx = m.i32(p + 0x8bc);
      const hb = m.u16(b + 0x3eec);
      const h = KP.headingToFull(m, p, tx, ty);
      F.w32(4, hdFull(m, hb, h));
      const test = big ? m.i32(mt() + 0x6dc) >= 0xc8 : (Q.ballFlag3f20(m, m.u32(mt() + 0x68)) & 0xff) !== 0;
      if (test && (F.i32(0x10) !== 0 || A.toGoal(m, p, true) > 0x3c)) {
        const t = L4C.arrivalTick(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0), m.i32(p + 0x8c4), m.i32(p + 0x8d8));
        if (((t - div(F.i16(4), 30)) | 0) > m.i32(p + 0x8d0)) return null;
      }
      const g = mt();
      if (m.u32(g + 0x423f8) !== 0) return 0;
      const q = m.u32(g + 0x42408);
      if (q !== 0 && m.u32(q + 0x6c) !== m.u32(p + 0x6c)) return 0;
      A.setMarked(m, g, p, m.i32(p + 0x8d0));
      return 0;
    };
    // A run of `amount` along heading F+4 from his goal-side spot (+0x80,
    // 008c6240), kept on the pitch.
    const sideRun = amount => {
      const x0 = m.i32(p + 0x80);
      m.w32(p + 0x8bc, (B.spinDriftX(m, F.i32(4), amount) + x0) | 0);
      const dy = B.spinDriftY(m, F.i32(4), amount);
      let y = (dy + Mv.behindEndY(m, p)) | 0;
      let x = m.i32(p + 0x8bc);
      m.w32(p + 0x8c0, y);
      if (x < 0) x = 0;
      else if (x > m.i32(p + 0x7c)) x = m.i32(p + 0x7c);
      m.w32(p + 0x8bc, x);
      if (y < 0) y = 0;
      else if (y > m.i32(p + 0x78)) y = m.i32(p + 0x78);
      return y;
    };
    // The heading from his goal-side spot to his own spot.
    const backAngle = () => {
      const py = m.i32(p + 0x4c), px = m.i32(p + 0x48);
      const x0 = m.i32(p + 0x80);
      const y0 = Mv.behindEndY(m, p);
      return KP.angleFull(m, x0, y0, px, py);
    };
    // Step back from (+0x8bc, +0x8c0) by the feet offset of the heading to
    // it (F+4, F+0x34); when that turns him more than 0x14 off, step back
    // from the first spot by the new heading's feet instead.
    const feetBack = () => {
      const bx = m.i32(p + 0x8bc), by = m.i32(p + 0x8c0);
      const h = KP.headingToFull(m, p, bx, by);
      F.w32(4, h);
      F.w32(0x34, h);
      F.w32(0x28, by);
      feetStep(bx);
    };
    const feetStep = (bx) => {
      const k = Math.imul(F.i16(4), 0x3c);
      m.w32(p + 0x8bc, (m.i32(p + 0x8bc) - m.i32((FEET + k) >>> 0)) | 0);
      m.w32(p + 0x8c0, (m.i32(p + 0x8c0) - m.i32((FEET + 4 + k) >>> 0)) | 0);
      const h2 = KP.headingToFull(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0));
      F.w32(4, h2);
      if (i16(hdFull(m, h2, F.i32(0x34))) <= 0x14) return;
      const k2 = Math.imul(F.i16(4), 0x3c);
      m.w32(p + 0x8bc, (bx - m.i32((FEET + k2) >>> 0)) | 0);
      m.w32(p + 0x8c0, (F.i32(0x28) - m.i32((FEET + 4 + k2) >>> 0)) | 0);
    };
    const flagsBy = (hi, lo) => (ver() >= 0xdc && m.i32(p + 0x64) >= 0x14 ? hi : lo);
    let ebx = 0, edi = 0, ebp = 0, eax = 0, ecx = 0, edx = 0, arg = 0, out = 0, x1 = 0, y1 = 0;
    let at = 0x921510;
    for (;;) {
      switch (at) {
        // The entry: draws on the player's figures; a player flagged
        // +0xaa7 without +0x886 bit 0 goes to the 4c root.
        case 0x921510: {
          ebx = 0;
          F.w8(3, 0);
          for (const o of [0x14, 0x18, 0x2c, 0x24, 0x40, 0x3c, 0x38, 0xc, 0x4, 0x44]) F.w32(o, 0);
          F.w32(8, roll(m, p, m.i32(p + 0xba4) + 0xa));
          F.w32(0x30, roll(m, p, m.i32(p + 0xb8c) + 2));
          F.w32(0x10, roll(m, p, m.i32(p + 0xb90) + 5));
          F.w32(0x34, roll(m, p, m.i32(p + 0xbe4) + 2));
          F.w32(0x1c, 0);
          F.w8(2, 0);
          F.w8(1, 0);
          if (m.u8(p + 0xaa7) !== 0 && !(m.u8(p + 0x886) & 1)) return root4c();
          at = 0x9215c3; continue;
        }
        // In his own end (+0x4c within 0x1c2 of his goal line) when his
        // side is the one +0x5ebc names, or +0x5ec0 is his side: the root.
        case 0x9215c3: {
          ecx = m.u32(p + 0x6c);
          eax = m.i32(p + 0x4c);
          edi = mt();
          if (m.u32(edi + 0x5ebc) === ecx) { at = 0x9216c3; continue; }
          if (eax < 0x1c2) { at = 0x9216d4; continue; }
          at = 0x9215e4; continue;
        }
        case 0x9216c3: {
          if (eax <= ((m.i32(p + 0x78) - 0x1c2) | 0)) { at = 0x9215e4; continue; }
          at = 0x9216d4; continue;
        }
        case 0x9216d4: {
          eax = m.u32(edi + 0x5ec0);
          if (eax === 0 || eax !== ecx) { at = 0x9215e4; continue; }
          return root4c();
        }
        // Action 0x325 waits (+0x8fc) unless the ball is past his line.
        case 0x9215e4: {
          const a = m.i32(p + 0x8f4);
          m.w32(p + 0x8cc, ebx);
          if (a !== 0x325) { at = 0x92161c; continue; }
          if (L4C.ballPastLine(m, p, m.u32(p + 0x70)) & 0xff) { at = 0x92161c; continue; }
          if (m.i32(p + 0x8fc) > ((m.i32(edi + 0xb0) + 8) | 0)) return 0;
          at = 0x92161c; continue;
        }
        // The opponents' keeper holds a ball in flight that lands late
        // enough: action 0x1a4.
        case 0x92161c: {
          eax = m.u32(m.u32(p + 0x70) + 0x534);
          if (eax === 0) { at = 0x9216f8; continue; }
          ebp = m.u32(edi + 0x68);
          if (m.u8(ebp + 0x3f06) === 0) { at = 0x9216f8; continue; }
          ebx = m.i32(eax + 0x64);
          edx = (div((m.i32(edi + 0x6dc) + Math.imul(ebx, 2) - 0x1f4) | 0, 100) + 2) | 0;
          if (edx < 2) edx = 2;
          at = 0x92166c; continue;
        }
        case 0x92166c: {
          eax = m.i32(edi + 0xb0);
          if (m.i32(ebp + 0x10) >= ((eax + edx) | 0)) { at = 0x9216f8; continue; }
          if (m.i32(ebp + 0x3ef0) !== 0) { at = 0x9216f8; continue; }
          if (m.i32(ebp + 0x3ef8) > eax && F.i32(0x10) !== 0) { at = 0x9216f8; continue; }
          at = 0x921694; continue;
        }
        case 0x921694: {
          if (m.u32(edi + 0x42408) !== 0) { at = 0x9216f8; continue; }
          edx = m.u32(edi + 0x42420);
          if (m.u32(edx + 0x6c) !== m.u32(p + 0x70)) { at = 0x9216f8; continue; }
          if (ebx <= 0x14) { at = 0x9216f8; continue; }
          at = 0x9216b1; continue;
        }
        case 0x9216b1:
          m.w32(p + 0x8cc, 0x1a4);
          return 0;
        // A ball in flight not yet past his line.
        case 0x9216f8: {
          ebx = m.u32(edi + 0x68);
          if (m.u8(ebx + 0x3f06) === 0) { at = 0x92188c; continue; }
          ebp = m.u32(p + 0x70);
          if (L4C.ballPastLine(m, p, ebp) & 0xff) { at = 0x92188c; continue; }
          ecx = m.i32(p + 0x64);
          if (ecx === 0 && m.i32(edi + 0x6d8) < 0x14) { at = 0x92188c; continue; }
          at = 0x921730; continue;
        }
        case 0x921730: {
          if (ecx <= 0xa && m.i32(ebx + 0x3ef4) > -1) { at = 0x92188c; continue; }
          at = 0x921742; continue;
        }
        case 0x921742: {
          eax = m.i32(p + 0x8f4);
          if (late3(eax)) { at = 0x92175d; continue; }
          at = 0x921792; continue;
        }
        case 0x92175d: {
          if (ecx < 0x3c) { at = 0x92188c; continue; }
          edi = m.i32(edi + 0xb0);
          eax = (edi + 4) | 0;
          if (m.i32(p + 0x34) <= eax) { at = 0x92188c; continue; }
          if (m.i32(ebx + 0x10) <= eax) { at = 0x921792; continue; }
          if (m.i32(A.teamList(m, ebp, 0) + 0x64) < 0x64) { at = 0x92188c; continue; }
          at = 0x921792; continue;
        }
        case 0x921792: {
          eax = mt();
          edx = m.u32(eax + 0x42420);
          ecx = m.u32(p + 0x70);
          if (m.u32(edx + 0x6c) !== ecx) { at = 0x92188c; continue; }
          if (m.i32(A.teamList(m, ecx, 0) + 0x64) <= m.i32(p + 0x64)) { at = 0x92188c; continue; }
          eax = mt();
          edx = m.i32(eax + 0x1ec);
          if (edx === -1) {
            if (m.i32(eax + 0x1f0) === edx) { at = 0x921815; continue; }
            at = 0x9217dc; continue;
          }
          at = 0x9217d2; continue;
        }
        case 0x9217d2: {
          // flags of `cmp edx, -1` with edx not -1
          if (edx < -1) { at = 0x9217dc; continue; }
          ecx = m.u32(eax + 0x68);
          if (edx > m.i32(ecx + 0x10)) { at = 0x921815; continue; }
          at = 0x9217dc; continue;
        }
        case 0x9217dc: {
          ecx = m.u32(eax + 0x42408);
          if (ecx === 0) { at = 0x92188c; continue; }
          edi = m.u32(eax + 0x68);
          ebx = m.i32(ecx + 0x34);
          if (ebx > m.i32(edi + 0x10)) { at = 0x921815; continue; }
          eax = (m.i32(eax + 0xb0) + 1) | 0;
          if (!(eax > edx)) eax = edx;
          at = 0x92180a; continue;
        }
        case 0x92180a: {
          if (FD.feetDistance(m, ecx, eax) <= 0x1e) { at = 0x92188c; continue; }
          at = 0x921815; continue;
        }
        case 0x921815: {
          eax = m.i32(p + 0x8f4);
          if (!late3(eax)) { at = 0x9216b1; continue; }
          at = 0x921834; continue;
        }
        case 0x921834: {
          edi = mt();
          if (m.i32(edi + 0x1ec) <= -1) { at = 0x9216b1; continue; }
          const y = m.i32(p + 0x8e8), x = m.i32(p + 0x8e4);
          if (!(G.inAttackedBox(m, p, x, y) & 0xff)) { at = 0x9216b1; continue; }
          ecx = m.i32(edi + 0xb0);
          if (m.i32(m.u32(edi + 0x68) + 0x10) <= ((ecx + 8) | 0)) { at = 0x9216b1; continue; }
          if (F.i32(0x30) !== 0) { at = 0x92188c; continue; }
          if (F.i32(0x10) === 0) { at = 0x9216b1; continue; }
          at = 0x92188c; continue;
        }
        // Late (one of the five late actions): no chase, the challenge in
        // the air when the ball comes down at his feet.
        case 0x92188c: {
          eax = m.i32(p + 0x8f4);
          if (late5(eax)) { at = 0x9218b5; continue; }
          at = 0x921926; continue;
        }
        case 0x9218b5: {
          eax = mt();
          ecx = m.i32(eax + 0xb0);
          if (m.i32(p + 0x8d0) !== ecx) { at = 0x9218d7; continue; }
          if (m.i32(p + 0x64) !== 0) { at = 0x9218d7; continue; }
          if (m.u32(eax + 0x423f8) === 0) { at = 0x9218eb; continue; }
          at = 0x9218d7; continue;
        }
        case 0x9218d7: {
          if (m.i32(p + 0x64) >= 0x14) { at = 0x921926; continue; }
          eax = FD.feetDistance(m, p, (ecx + 1) | 0);
          if (eax <= m.i32(p + 0x64)) { at = 0x921926; continue; }
          at = 0x9218eb; continue;
        }
        case 0x9218eb:
          noTarget(-1);
          at = 0x921900; continue;
        case 0x921900:
        case 0x921907:
        case 0x921909:
          return air();
        case 0x921926: {
          edi = m.i32(p + 0x64);
          if (edi > 0x190) {
            const g = mt();
            const b = m.u32(g + 0x68);
            if (m.i32(g + 0xd0) < m.i32(b + 0x10) && !pastLine()) { at = 0x9225cc; continue; }
          }
          at = 0x921955; continue;
        }
        case 0x921955: {
          if (edi > 0x258) { at = 0x9225cc; continue; }
          eax = m.i32(p + 0x8f4);
          if (late3(eax)) { at = 0x92197c; continue; }
          at = 0x9219ae; continue;
        }
        case 0x92197c: {
          ecx = mt();
          if (m.i32(ecx + 0xb0) >= m.i32(p + 0x8d0)) { at = 0x9219ae; continue; }
          if (edi === 0) { at = 0x9219ae; continue; }
          if (edi > 0x14) { at = 0x9225cc; continue; }
          if (m.i32(A.teamList(m, m.u32(p + 0x70), 0) + 0x64) > 0x1e) { at = 0x9225cc; continue; }
          at = 0x9219ae; continue;
        }
        // A ball that has just landed (+0x3ef8 a tick ago or soon): no
        // pace left (+0x64 0), the ball still rising and a low +0x6d8: 0x2bc.
        case 0x9219ae: {
          ecx = mt();
          edi = m.u32(ecx + 0x68);
          eax = m.i32(edi + 0x3ef8);
          ebx = -1;
          if (eax <= -1) { at = 0x921a1e; continue; }
          edx = m.i32(ecx + 0xb0);
          ebp = (eax + 1) | 0;
          if (edx < ebp) { at = 0x921a1e; continue; }
          if (edx > ((eax + 4) | 0) && m.i32(p + 0x64) <= 0x14) { at = 0x921a1e; continue; }
          at = 0x9219db; continue;
        }
        case 0x9219db: {
          eax = m.i32(p + 0x64);
          if (eax !== 0) { at = 0x9225cc; continue; }
          if (m.i32(edi + 8) <= m.i32(edi + 0x3f20)) { at = 0x9225cc; continue; }
          if (m.i32(ecx + 0x6d8) >= 0x14) { at = 0x9225cc; continue; }
          m.w32(p + 0x8c8, 0);
          m.w32(p + 0x8cc, 0x2bc);
          return 0;
        }
        case 0x921a1e: {
          eax = m.i32(p + 0x64);
          if (eax <= 0x1e && m.u32(ecx + 0x423f8) === 0 && m.u32(ecx + 0x42410) !== p) { at = 0x921cc0; continue; }
          at = 0x921a3c; continue;
        }
        case 0x921a3c: {
          edx = m.i32(ecx + 0x1f0);
          if (edx > m.i32(ecx + 0xb0) && m.i32(edi + 4) < edx && eax < 0x64) { at = 0x921cc0; continue; }
          at = 0x921a58; continue;
        }
        // The holder +0x423f8 on a special action (0x138..0x13b) in both
        // +0x8f4 and +0x8cc: a draw against his pace, then the dash in.
        case 0x921a58: {
          if (!(Q.queryDF0(m, ecx) & 0xff)) { at = 0x921afe; continue; }
          ecx = m.u32(mt() + 0x423f8);
          if (ecx === 0) { at = 0x921afe; continue; }
          if (special(m.i32(ecx + 0x8f4))) { at = 0x921afe; continue; }
          if (!special(m.i32(ecx + 0x8cc))) { at = 0x921afe; continue; }
          at = 0x921aba; continue;
        }
        case 0x921aba: {
          if (m.i32(p + 0x8f4) === 0x3ea) { at = 0x921afe; continue; }
          m.w32(TEMP_A, roll(m, p, 5));
          eax = roll(m, p, m.i32(m.u32(mt() + 0x423f8) + 0x64));
          if (eax >= m.i32(TEMP_A)) { at = 0x9225cc; continue; }
          F.w8(1, 1);
          at = 0x921cbd; continue;
        }
        // The last man +0x42408 still has the ball coming (+0x1ec): the
        // tick he may chase from (+0x9c8).
        case 0x921afe: {
          edi = mt();
          eax = m.u32(edi + 0x42408);
          if (eax === 0) { at = 0x921c4a; continue; }
          ebp = m.i32(edi + 0x1ec);
          if (ebp <= -1) { at = 0x921c4a; continue; }
          if (m.i32(p + 0x64) <= 0x1e) { at = 0x921c4a; continue; }
          if (F.i32(0x30) === 0 && !pastLine()) { at = 0x921c4a; continue; }
          at = 0x921b43; continue;
        }
        case 0x921b43: {
          if (!pastLine()) { at = 0x9225cc; continue; }
          ebx = m.i32(edi + 0xb0);
          if (ebp < ebx) { at = 0x921b6b; continue; }
          if (ebp >= m.i32(m.u32(edi + 0x42408) + 0x34)) { at = 0x921bd1; continue; }
          at = 0x921b6b; continue;
        }
        case 0x921b6b: {
          eax = (m.i32(m.u32(edi + 0x68) + 0x10) - 0x10) | 0;
          if (m.i32(edi + 0xd0) >= eax) { at = 0x921c36; continue; }
          if (ebx >= eax) { at = 0x921c36; continue; }
          const y = m.i32(edi + 0x6d4);
          m.i32(edi + 0x6d0);
          if (!(A.nearOwnEnd(m, p, y, 0x1c2) & 0xff)) { at = 0x921c36; continue; }
          if (m.u16(edi + 6) < 0xd9) { at = 0x921bd1; continue; }
          eax = m.i32(p + 0x8f4);
          if (late3(eax) || eax === 0x3e9) { at = 0x921c36; continue; }
          at = 0x921bd1; continue;
        }
        case 0x921bd1: {
          eax = m.i32(m.u32(edi + 0x42408) + 0x34);
          if (ebp > eax) eax = ebp;
          at = 0x921be0; continue;
        }
        case 0x921be0: {
          B.pointAt(fm, m.u32(edi + 0x68), eax, { x: fa(0x2c), y: fa(0x24), h: fa(0xc), tag: fa(0x1c) });
          if (!(S.ownBox(m, p, F.i32(0x2c), F.i32(0x24)) & 0xff)) { at = 0x9225cc; continue; }
          eax = m.i32(mt() + 0xb0);
          ecx = m.i32(p + 0x9c8);
          if (!(eax < ecx)) eax = ecx;
          at = 0x921c2b; continue;
        }
        case 0x921c2b:
          m.w32(p + 0x9c8, eax);
          at = 0x921cbd; continue;
        case 0x921c36: {
          eax = m.i32(p + 0x9c8);
          if (ebx < eax) eax = ebx;
          at = 0x921c42; continue;
        }
        case 0x921c42:
          m.w32(p + 0x9c8, eax);
          at = 0x921cbd; continue;
        case 0x921c4a: {
          eax = m.u32(edi + 0x42414);
          if (eax === 0) { at = 0x921c93; continue; }
          if (m.u32(eax + 0x6c) === m.u32(p + 0x6c)) { at = 0x921c93; continue; }
          if (pastLine()) { at = 0x921cbd; continue; }
          if (m.i32(p + 0x64) <= 0xa) { at = 0x921cbd; continue; }
          if (m.i32(p + 0x8f4) !== 0x3e9) { at = 0x9225cc; continue; }
          if (m.i32(m.u32(edi + 0x68) + 0x3ef4) <= -0x32) { at = 0x9225cc; continue; }
          at = 0x921cbd; continue;
        }
        case 0x921c93: {
          if (!pastLine()) { at = 0x9225cc; continue; }
          if (m.u32(edi + 0x42408) === 0) { at = 0x921cbd; continue; }
          if (m.i32(edi + 0x42688) === -1) { at = 0x9225cc; continue; }
          at = 0x921cbd; continue;
        }
        case 0x921cbd:
          ebx = -1;
          at = 0x921cc0; continue;
        // The run: action 4 (from 0xc9); with F+1 set the dash towards his
        // centre line (0x3ea).
        case 0x921cc0: {
          ecx = mt();
          if (m.u16(ecx + 6) >= 0xc9) m.w32(p + 0x8cc, 4);
          at = 0x921cd5; continue;
        }
        case 0x921cd5: {
          if (F.u8(1) !== 0) {
            const r = R.randRangeLogged(m, p, -0x1e, 0x1e);
            m.w32(p + 0x8bc, (r + m.i32(p + 0x80)) | 0);
            m.w32(p + 0x8c0, m.i32(p + 0x4c));
            m.w32(p + 0x8c4, Mv.paceA(m, p));
            m.w32(p + 0x8d8, 4);
            m.w32(p + 0x8cc, 0x3ea);
            return 0;
          }
          at = 0x921d28; continue;
        }
        case 0x921d28: {
          eax = m.i32(p + 0x8f4);
          if (eax === 3) { at = 0x921f2b; continue; }
          if (late5(eax) || eax === 0x196 || eax === 0x3e9) { at = 0x921d6c; continue; }
          at = 0x921ebb; continue;
        }
        case 0x921d6c: {
          if (m.i32(ecx + 0x1f0) <= m.i32(ecx + 0xb0)) { at = 0x921ebb; continue; }
          if (F.i32(0x10) === 0 && m.u16(ecx + 6) < 0xd9) { at = 0x921ebb; continue; }
          at = 0x921d92; continue;
        }
        case 0x921d92: {
          if (m.u16(ecx + 6) >= 0xdb && F.i32(0x30) !== 0 &&
            m.i32(m.u32(ecx + 0x68) + 4) >= m.i32(p + 0x24)) { at = 0x921ebb; continue; }
          at = 0x921db1; continue;
        }
        case 0x921db1: {
          if (m.i32(p + 0x64) > 0x14) { at = 0x921e32; continue; }
          eax = CY.airChallenge(m, p, (p + 0x8c8) >>> 0);
          m.w32(p + 0x8cc, eax);
          switch (eax) {
            case 0x320: case 0x324: case 0x2bf: case 0x384: case 0x2c3: case 0x385: case 0x2c0: case 0x2bd:
            case 0x321:
              at = 0x921e85; continue;
            default:
          }
          if (eax !== 0x322) { at = 0x921e72; continue; }
          if (m.u32(mt() + 0x42414) !== 0) { at = 0x921e85; continue; }
          at = 0x921e32; continue;
        }
        case 0x921e32: {
          eax = m.i32(p + 0x8f4);
          if (!late3(eax)) { at = 0x921ea9; continue; }
          at = 0x921e4d; continue;
        }
        case 0x921e4d: {
          eax = (roll(m, p, 0xa) + 0xa) | 0;
          if (m.i32(p + 0x64) <= eax) { at = 0x921ea9; continue; }
          at = 0x921e60; continue;
        }
        case 0x921e60:
          m.w32(p + 0x8cc, 0x19f);
          return 0;
        case 0x921e72: {
          if (eax !== 0x325) { at = 0x921e32; continue; }
          if (A.pressureField(m, p, 0x8b0, false) <= 0x32) { at = 0x921e32; continue; }
          at = 0x921e85; continue;
        }
        case 0x921e85:
          noTarget(ebx);
          m.w32(p + 0x8d8, 0x10);
          return 0;
        case 0x921ea9:
          m.w32(p + 0x8cc, 0);
          return 0;
        // The spot (+0x6d0 / +0x6d4) in the box he attacks.
        case 0x921ebb: {
          const y = m.i32(ecx + 0x6d4), x = m.i32(ecx + 0x6d0);
          const inBox = G.inAttackedBox(m, p, x, y) & 0xff;
          F.w8(1, inBox);
          if (!inBox) { at = 0x921f8c; continue; }
          if (m.i32(p + 0x64) < 0x14) {
            noTarget(ebx);
            at = 0x921907; continue;
          }
          at = 0x921f00; continue;
        }
        case 0x921f00: {
          eax = Mv.randHundredths(m, p, 0x1f4);
          m.w32(TEMP_A, eax);
          ecx = m.i32(p + 0x64);
          if (ecx > 0x1e) { at = 0x921f42; continue; }
          if (m.i32(mt() + 0x6dc) <= ((eax + 0x1f4) | 0)) { at = 0x921f42; continue; }
          at = 0x921f2b; continue;
        }
        case 0x921f2b:
          noTarget(ebx);
          at = 0x921900; continue;
        case 0x921f42: {
          if (ecx > 0x32) { at = 0x921f8c; continue; }
          if (m.u8(p + 0x5b) !== 0) {
            if (m.i32(mt() + 0x6d4) < m.i32(p + 0x4c)) { at = 0x921f6e; continue; }
            at = 0x921f8c; continue;
          }
          at = 0x921f60; continue;
        }
        case 0x921f60: {
          if (m.i32(mt() + 0x6d4) <= m.i32(p + 0x4c)) { at = 0x921f8c; continue; }
          at = 0x921f6e; continue;
        }
        case 0x921f6e:
          noTarget(ebx);
          at = 0x921907; continue;
        // Not late: run to where the ball can be met.
        case 0x921f8c: {
          ecx = mt();
          edx = m.i32(ecx + 0xb0);
          if (m.i32(ecx + 0x42688) >= edx) { at = 0x92231e; continue; }
          eax = m.i32(p + 0x8f4);
          if (late3(eax)) { at = 0x92231e; continue; }
          if (m.u16(ecx + 6) >= 0xd9 && eax === 0x3e9) { at = 0x92231e; continue; }
          at = 0x921fdb; continue;
        }
        case 0x921fdb: {
          if (m.i32(p + 0x9c8) > edx) { at = 0x92252e; continue; }
          m.w32(p + 0x8c4, Mv.paceA(m, p));
          eax = mt();
          m.w32(p + 0x8d8, 4);
          eax = m.u32(eax + 0x42414);
          if (eax !== 0) { eax = roll(m, p, m.i32(eax + 0xc14)); at = 0x92201d; continue; }
          at = 0x92201b; continue;
        }
        case 0x92201b:
          eax = 0;
          at = 0x92201d; continue;
        case 0x92201d: {
          m.w32(TEMP_B, eax);
          ebx = mt();
          ecx = m.u32(ebx + 0x42414);
          if (ecx === 0 || m.i32(ebx + 0x1a0) !== 0x13a || !(eax > F.i32(0x34))) { at = 0x922094; continue; }
          arg = m.u16(ebx + 6) >= 0xdc && m.i32(p + 0x64) >= 0x14 ? 0x2045 : 0x2065;
          at = 0x922059; continue;
        }
        case 0x922059: {
          ebp = (p + 0x8c0) | 0;
          edi = (p + 0x8bc) | 0;
          eax = intercept(edi, ebp, arg);
          ebx = m.i32(p + 0x80);
          m.w32(p + 0x8d0, eax);
          eax = R.randRangeLogged(m, p, -0x28, 0x28);
          m.w32(edi, (eax + ebx) | 0);
          at = 0x9221fb; continue;
        }
        case 0x922094: {
          if (Q.ballFlag3f20(m, m.u32(ebx + 0x68)) & 0xff) { at = 0x9220ca; continue; }
          F.w32(0xc, 0);
          edi = (p + 0x8bc) | 0;
          m.w32(edi, m.i32(ebx + 0x6d0));
          ebp = (p + 0x8c0) | 0;
          m.w32(ebp, m.i32(ebx + 0x6d4));
          at = 0x9221fb; continue;
        }
        case 0x9220ca: {
          ecx = m.u16(ebx + 6);
          if (ecx >= 0xce) {
            eax = m.u32(ebx + 0x42408);
            if (eax !== 0 && m.u32(eax + 0x6c) === m.u32(p + 0x70)) {
              arg = ecx >= 0xdc && m.i32(p + 0x64) >= 0x14 ? 0x304f : 0x306f;
              at = 0x9220fe; continue;
            }
          }
          at = 0x922109; continue;
        }
        case 0x9220fe:
          at = 0x9221e0; continue;
        case 0x922109: {
          if (ecx >= 0xcc) {
            ebx = m.u32(ebx + 0x42408);
            if (ebx !== 0 && m.u32(ebx + 0x6c) === m.u32(p + 0x70)) {
              arg = ecx >= 0xdc && m.i32(p + 0x64) >= 0x14 ? 0x3047 : 0x3067;
              at = 0x922139; continue;
            }
          }
          at = 0x922144; continue;
        }
        case 0x922139:
          at = 0x9221e0; continue;
        case 0x922144: {
          edi = m.i32(p + 0x80);
          const y = Mv.endYUnflipped(m, p);
          const ok = P.mayAttackBox(m, p, edi, y) & 0xff;
          ecx = mt();
          if (ok) { at = 0x9221c2; continue; }
          arg = m.u16(ecx + 6) >= 0xdc && m.i32(p + 0x64) >= 0x14 ? 0x208a : 0x20aa;
          at = 0x922179; continue;
        }
        case 0x922179: {
          ebp = (p + 0x8c0) | 0;
          edi = (p + 0x8bc) | 0;
          eax = intercept(edi, ebp, arg);
          m.w32(p + 0x8d0, eax);
          if (eax !== -1) { at = 0x9221fb; continue; }
          arg = flagsBy(0x2045, 0x2065);
          at = 0x9221ba; continue;
        }
        case 0x9221ba:
          at = 0x9221ec; continue;
        case 0x9221c2:
          arg = m.u16(ecx + 6) >= 0xdc && m.i32(p + 0x64) >= 0x14 ? 0x2047 : 0x2067;
          at = 0x9221da; continue;
        case 0x9221da:
          at = 0x9221e0; continue;
        case 0x9221e0:
          ebp = (p + 0x8c0) | 0;
          edi = (p + 0x8bc) | 0;
          at = 0x9221ec; continue;
        case 0x9221ec:
          m.w32(p + 0x8d0, intercept(edi, ebp, arg));
          at = 0x9221fb; continue;
        // The run target (edi -> x, ebp -> y): in the box he may attack he
        // goes for the ball (0x3e9 / 0x3ea), else short of it.
        case 0x9221fb: {
          const y = m.i32(ebp), x = m.i32(edi);
          if (P.mayAttackBox(m, p, x, y) & 0xff) { at = 0x9222de; continue; }
          m.w32(p + 0x8c4, Mv.paceA(m, p));
          eax = F.i32(0xc);
          ebx = 0xf;
          m.w32(p + 0x8d8, 0x10);
          if (eax >= ebx) { at = 0x9222cf; continue; }
          const t = m.i32(p + 0x8d0), yy = m.i32(ebp), xx = m.i32(edi);
          if (A.reachable(m, p, xx, yy, t, 1) & 0xff) {
            const ey = Mv.endYFlipped(m, p);
            eax = KP.angleFull(m, m.i32(p + 0x48), m.i32(p + 0x4c), m.i32(p + 0x80), ey);
            m.w32(p + 0x8d8, 2);
            at = 0x922296; continue;
          }
          at = 0x92227f; continue;
        }
        case 0x92227f: {
          const yy = m.i32(ebp), xx = m.i32(edi);
          eax = KP.angleFull(m, m.i32(p + 0x48), m.i32(p + 0x4c), xx, yy);
          at = 0x922296; continue;
        }
        case 0x922296: {
          edx = m.i32(edi);
          F.w32(4, eax);
          const k = Math.imul(i16(eax), 0x3c);
          m.w32(edi, (edx - m.i32((FEET + k) >>> 0)) | 0);
          m.w32(ebp, (m.i32(ebp) - m.i32((FEET + 4 + k) >>> 0)) | 0);
          at = 0x9222ba; continue;
        }
        case 0x9222ba: {
          if (F.i32(0xc) >= ebx) { at = 0x9222cf; continue; }
          m.w32(p + 0x8cc, 0x19e);
          at = 0x922519; continue;
        }
        case 0x9222cf:
          m.w32(p + 0x8cc, 0x1c4);
          at = 0x922519; continue;
        case 0x9222de: {
          const y = m.i32(ebp), x = m.i32(edi);
          if (Mv.distanceTo(m, p, x, y, 1) <= 0x3c) { at = 0x9224e4; continue; }
          if (F.i32(0x10) === 0) { at = 0x9224e4; continue; }
          edx = mt();
          m.w32(p + 0x8d8, 0x410);
          eax = m.i32(m.u32(edx + 0x68) + 0x3f10);
          at = 0x9224ed; continue;
        }
        // The ball comes to him: where he and it will be next tick.
        case 0x92231e: {
          if (m.i32(p + 0x64) <= 0x1e) { at = 0x922549; continue; }
          B.pointAt(fm, m.u32(ecx + 0x68), (edx + 1) | 0, { x: fa(0x2c), y: fa(0x24), h: fa(0xc), tag: fa(0x1c) });
          S.positionNoByte(fm, p, fa(0x40), fa(0x3c), fa(4), fa(0x1c), fa(0x44), (m.i32(mt() + 0xb0) + 1) | 0);
          eax = B.distanceBetween(F.i32(0x40), F.i32(0x3c), F.i32(0x2c), F.i32(0x24));
          if (eax <= m.i32(p + 0x64)) { at = 0x92252e; continue; }
          m.w32(p + 0x8c4, Mv.paceA(m, p));
          eax = mt();
          m.w32(p + 0x8d8, 4);
          if (!(Q.ballFlag3f20(m, m.u32(eax + 0x68)) & 0xff)) {
            ebp = (p + 0x8bc) | 0;
            edi = (p + 0x8c0) | 0;
            m.w32(ebp, F.i32(0x2c));
            m.w32(edi, F.i32(0x24));
            at = 0x922424; continue;
          }
          at = 0x9223d9; continue;
        }
        case 0x9223d9: {
          edi = m.i32(p + 0x80);
          const y = Mv.endYUnflipped(m, p);
          const ok = P.mayAttackBox(m, p, edi, y) & 0xff;
          ebp = (p + 0x8bc) | 0;
          edi = (p + 0x8c0) | 0;
          if (ok) { at = 0x92240b; continue; }
          arg = 0x20aa;
          at = 0x922415; continue;
        }
        case 0x92240b:
          arg = 0x2025;
          at = 0x922415; continue;
        case 0x922415:
          m.w32(p + 0x8d0, intercept(ebp, edi, arg));
          at = 0x922424; continue;
        // The same with ebp -> x, edi -> y.
        case 0x922424: {
          const y = m.i32(edi), x = m.i32(ebp);
          if (P.mayAttackBox(m, p, x, y) & 0xff) { at = 0x9224e4; continue; }
          m.w32(p + 0x8c4, Mv.paceA(m, p));
          eax = F.i32(0xc);
          ebx = 0xf;
          m.w32(p + 0x8d8, 0x10);
          if (eax >= ebx) { at = 0x9222cf; continue; }
          const t = m.i32(p + 0x8d0), yy = m.i32(edi), xx = m.i32(ebp);
          if (A.reachable(m, p, xx, yy, t, 1) & 0xff) {
            const ey = Mv.endYFlipped(m, p);
            eax = KP.angleFull(m, m.i32(p + 0x48), m.i32(p + 0x4c), m.i32(p + 0x80), ey);
            m.w32(p + 0x8d8, 2);
            at = 0x9224bf; continue;
          }
          at = 0x9224a8; continue;
        }
        case 0x9224a8: {
          const yy = m.i32(edi), xx = m.i32(ebp);
          eax = KP.angleFull(m, m.i32(p + 0x48), m.i32(p + 0x4c), xx, yy);
          at = 0x9224bf; continue;
        }
        case 0x9224bf: {
          ecx = m.i32(ebp);
          F.w32(4, eax);
          const k = Math.imul(i16(eax), 0x3c);
          m.w32(ebp, (ecx - m.i32((FEET + k) >>> 0)) | 0);
          m.w32(edi, (m.i32(edi) - m.i32((FEET + 4 + k) >>> 0)) | 0);
          at = 0x9222ba; continue;
        }
        case 0x9224e4:
          eax = m.i32(mt() + 0x1a0);
          at = 0x9224ed; continue;
        case 0x9224ed:
          m.w32(p + 0x8cc, special(eax) ? 0x3ea : 0x3e9);
          at = 0x922519; continue;
        case 0x922519: {
          if (m.i32(p + 0x8d0) > m.i32(mt() + 0xb0)) return 0;
          at = 0x92252e; continue;
        }
        case 0x92252e: {
          if (m.i32(p + 0x64) <= 0x1e) { at = 0x922549; continue; }
          F.w32(0x44, m.i32(mt() + 0x1f0));
          return 0;
        }
        case 0x922549: {
          if (F.u8(1) !== 0) {
            noTarget(-1);
            at = 0x921909; continue;
          }
          at = 0x922576; continue;
        }
        case 0x922576: {
          if (L4D.rollC38(m, p) === 0 && A.roll(m, p, 0xb90, 5) === 0) { at = 0x9218eb; continue; }
          at = 0x92258e; continue;
        }
        case 0x92258e: {
          noTarget(-1);
          m.w32(p + 0x8d8, 0x10);
          eax = RT.chooseChallenge(m, p, (p + 0x8c8) >>> 0);
          m.w32(p + 0x8cc, eax);
          if (eax !== 0x259) return 0;
          at = 0x9225cc; continue;
        }
        // A team-mate +0x42408 near the attacked goal and pressed: chase.
        case 0x9225cc: {
          eax = mt();
          ecx = m.u32(eax + 0x42408);
          if (ecx === 0 || m.u32(ecx + 0x6c) !== m.u32(p + 0x6c)) { at = 0x9226b4; continue; }
          edx = m.u8(p + 0x5b) !== 0 ? 0 : m.i32(p + 0x78);
          at = 0x9225f7; continue;
        }
        case 0x9225f7: {
          ecx = m.i32(p + 0x80);
          const b = m.u32(eax + 0x68);
          const by = m.i32(b + 0x34), bx = m.i32(b + 0x30);
          if (B.distanceBetween(bx, by, ecx, edx) >= 0x96) { at = 0x9226b4; continue; }
          const q = A.pressureField(m, p, 0x8b4, false);
          if (S.distanceToPerson(m, p, q >>> 0, 1) <= 0x96) { at = 0x9226b4; continue; }
          eax = mt();
          ecx = m.u32(eax + 0x68);
          edi = m.u32(p + 0x70);
          if (m.u32(ecx + 0x3ef0) !== edi) { at = 0x922661; continue; }
          at = 0x922646; continue;
        }
        case 0x922646:
          m.w32(p + 0x9c8, m.i32(eax + 0xb0));
          return chase();
        case 0x922661: {
          ecx = m.i32(eax + 0x1ec);
          if (ecx > -1 && ecx < m.i32(m.u32(eax + 0x42408) + 0x34)) {
            m.w32(p + 0x9c8, m.i32(eax + 0xb0));
            return chase();
          }
          at = 0x922692; continue;
        }
        case 0x922692: {
          edx = m.i32(eax + 0x423e0);
          if (edx <= -1 || edx > ecx) { at = 0x9226b4; continue; }
          if (m.u32(m.u32(eax + 0x423dc) + 0x6c) !== edi) { at = 0x9226b4; continue; }
          if (F.i32(0x10) !== 0) { at = 0x922646; continue; }
          at = 0x9226b4; continue;
        }
        // Late with no holder: keep the run while the ball is still on its
        // way to the last man (+0x42408 / +0x1ec).
        case 0x9226b4: {
          eax = m.i32(p + 0x8f4);
          if (!late3(eax)) { at = 0x922b0c; continue; }
          at = 0x9226d3; continue;
        }
        case 0x9226d3: {
          eax = mt();
          if (m.u32(eax + 0x423f8) !== 0) { at = 0x922b0c; continue; }
          edx = m.i32(p + 0x8d0);
          ecx = m.i32(p + 0x34);
          if (edx > ecx) ecx = edx;
          at = 0x9226f3; continue;
        }
        case 0x9226f3: {
          if (ecx <= m.i32(eax + 0xb0)) { at = 0x922b0c; continue; }
          if (m.i32(m.u32(eax + 0x68) + 4) >= m.i32(p + 0x24)) { at = 0x922b0c; continue; }
          ecx = m.u32(eax + 0x42408);
          if (ecx === 0) { at = 0x9229d1; continue; }
          eax = m.i32(eax + 0x1ec);
          if (eax <= -1 || eax > edx) { at = 0x9229d1; continue; }
          if (m.i32(p + 0x64) <= A.toGoal(m, p, true)) { at = 0x9229d1; continue; }
          ebx = m.i32(p + 0x80);
          edi = 8;
          const y = Mv.endYUnflipped(m, p);
          const ty = m.i32(p + 0x8c0), tx = m.i32(p + 0x8bc);
          ecx = B.distanceBetween(tx, ty, ebx, y);
          if (ecx >= 0xc8) { at = 0x922854; continue; }
          ebx = mt();
          const t = (div(ecx, 10) - 0x14) | 0;
          if (m.u8(m.u32(ebx + 0x42408) + 0x9c0) !== 0) { edi = div(Math.imul(t, 3), 4); at = 0x9227cd; continue; }
          at = 0x9227b1; continue;
        }
        case 0x9227b1: {
          const t = (div(ecx, 10) - 0x14) | 0;
          edi = div(Math.imul(t, 3), 8);
          at = 0x9227cd; continue;
        }
        case 0x9227cd: {
          ebp = m.u32(ebx + 0x42408);
          edi = (edi + 8) | 0;
          const qx = m.i32(ebp + 0x38);
          const y = Mv.endYUnflipped(m, p);
          const a1 = KP.angleFull(m, qx, m.i32(ebp + 0x3c), m.i32(p + 0x80), y);
          const y2 = Mv.endYUnflipped(m, p);
          const a2 = KP.angleFull(m, m.i32(p + 0x8bc), m.i32(p + 0x8c0), m.i32(p + 0x80), y2);
          eax = hdFull(m, a2, a1);
          F.w32(4, eax);
          eax = div(i16(eax), 6);
          ecx = eax > 8 ? 8 : eax;
          if (edi > ecx) { at = 0x922854; continue; }
          edi = eax > 8 ? 8 : eax;
          at = 0x922854; continue;
        }
        case 0x922854: {
          ebp = mt();
          ecx = m.u32(ebp + 0x42408);
          eax = m.i32(ebp + 0x1ec);
          edx = m.i32(ecx + 0x34);
          edi = (edi + eax) | 0;
          if (edi <= edx) { at = 0x9229ac; continue; }
          if (L4C.isPending(m, ebp, p) & 0xff) { ecx = ebp; at = 0x92287e; continue; }
          at = 0x92288b; continue;
        }
        case 0x92287e:
          A.resetRestart(m, ecx);
          L4C.clearPending(m, mt());
          at = 0x92288b; continue;
        case 0x9229ac: {
          if (FD.feetDistance(m, ecx, eax) >= 0x14) { at = 0x9229d1; continue; }
          edi = mt();
          if (L4C.isPending(m, edi, p) & 0xff) { ecx = edi; at = 0x92287e; continue; }
          at = 0x92288b; continue;
        }
        case 0x9229d1: {
          eax = mt();
          ecx = m.u32(eax + 0x42408);
          if (ecx !== 0) {
            edx = (m.i32(eax + 0xb0) + 2) | 0;
            edi = m.i32(eax + 0x1ec);
            if (edi > edx) FD.feetDistance(m, ecx, edx);
          }
          at = 0x9229f7; continue;
        }
        case 0x9229f7: {
          ecx = mt();
          edx = m.u32(ecx + 0x423dc);
          if (edx !== 0) {
            eax = m.i32(ecx + 0x423e0);
            if (eax > -1) {
              edx = m.i32(edx + 0x34);
              if (!(eax > edx)) eax = edx;
              at = 0x922a18; continue;
            }
          }
          at = 0x922a24; continue;
        }
        case 0x922a18: {
          if (m.i32(p + 0x8d0) > eax) { at = 0x922b0c; continue; }
          at = 0x922a24; continue;
        }
        case 0x922a24: {
          const b = m.u32(ecx + 0x68);
          const hb = m.u16(b + 0x3eec);
          const hp = m.u16(p + 0x58);
          eax = hdFull(m, hp, hb);
          ebp = m.i32(p + 0x80);
          F.w32(4, eax);
          edi = div(i16(eax), 75);
          const py = m.i32(p + 0x3c), px = m.i32(p + 0x38);
          const y = Mv.endYUnflipped(m, p);
          eax = KP.angleFull(m, ebp, y, px, py);
          F.w32(4, eax);
          eax = hdFull(m, eax, m.u8(p + 0x5b) !== 0 ? 0 : 0xb4);
          edx = mt();
          ecx = m.u32(edx + 0x42408);
          if (ecx === 0) { at = 0x921e60; continue; }
          ebx = m.i32(edx + 0x1ec);
          if (ebx > -1 && ((m.i32(ecx + 0x34) - ebx) | 0) > 2) { at = 0x921e60; continue; }
          at = 0x922abd; continue;
        }
        case 0x922abd: {
          if (ecx === 0) { at = 0x921e60; continue; }
          ebp = m.i32(edx + 0x1ec);
          if (ebp <= -1) { at = 0x921e60; continue; }
          ecx = m.i32(ecx + 0x34);
          eax = div(i16(eax), 5);
          if (((ecx - eax) | 0) > ebp) { at = 0x921e60; continue; }
          if (ebp > ecx) ecx = ebp;
          at = 0x922afc; continue;
        }
        case 0x922afc: {
          eax = m.i32(p + 0x8d0);
          edi = (edi + ecx) | 0;
          if (eax <= edi) { at = 0x921e60; continue; }
          at = 0x922b0c; continue;
        }
        // The ball is in play and nobody holds it (+0x6c8 bit 17, 008d1df0):
        // the 4c chase or the hold-off.
        case 0x92288b: {
          ecx = mt();
          if (!((m.u32(ecx + 0x6c8) >>> 17) & 1)) { at = 0x925f1c; continue; }
          if (Q.queryDF0(m, ecx) & 0xff) { at = 0x925f1c; continue; }
          edi = mt();
          if (!(Q.ballFlag3f20(m, m.u32(edi + 0x68)) & 0xff)) { at = 0x925e11; continue; }
          ebx = m.u32(edi + 0x42408);
          if (ebx === 0) { at = 0x925d75; continue; }
          if (!(A.farBox(m, ebx, m.i32(ebx + 0x48), m.i32(ebx + 0x4c), 0xb4, 0xdc) & 0xff)) { at = 0x925d75; continue; }
          if (m.u32(ebx + 0x6c) === m.u32(p + 0x6c)) { at = 0x925d75; continue; }
          const qy = m.i32(ebx + 0x3c), qx = m.i32(ebx + 0x38);
          const y = Mv.endYUnflipped(m, p);
          if (B.distanceBetween(m.i32(p + 0x80), y, qx, qy) <= 0x78) { at = 0x925d75; continue; }
          if (F.i32(8) === 0) { at = 0x925d2b; continue; }
          F.w32(0x34, -1);
          const q = m.u32(mt() + 0x42408);
          out = fa(0x34);
          y1 = m.i32(q + 0x4c);
          x1 = m.i32(q + 0x48);
          at = 0x92293f; continue;
        }
        // Heading from his goal-side spot (+0x80, 008c6240) to (x1, y1),
        // bisected with the second answer when there is one.
        case 0x92293f: {
          edi = m.i32(p + 0x80);
          const y0 = Mv.behindEndY(m, p);
          eax = KP.nudgedFull(fm, edi, y0, x1, y1, out);
          ecx = F.i32(0x34);
          F.w32(4, eax);
          if (i16(ecx) !== -1 && i16(ecx) !== i16(eax)) {
            eax = KP.bisectFull(m, eax, ecx);
            F.w32(4, eax);
          }
          at = 0x922979; continue;
        }
        case 0x922979: {
          ecx = mt();
          edx = Math.imul(m.i32(ecx + 0xa0da0), 2);
          edi = m.i32(p + 0x80);
          ebp = (p + 0x8bc) | 0;
          m.w32(ebp, (B.spinDriftX(m, eax, edx) + edi) | 0);
          eax = mt();
          ecx = Math.imul(m.i32(eax + 0xa0da0), 2);
          at = 0x925ec0; continue;
        }
        // Not late: draws for the challenge (F+1) and its reach (F+0x34).
        case 0x922b0c: {
          eax = mt();
          if (m.u32(eax + 0x42684) === p) {
            m.w32(eax + 0x1f0, -1);
            m.w32(eax + 0x42684, 0);
            eax = mt();
            m.w32(eax + 0x42688, -1);
            m.w32(eax + 0x42684, 0);
          }
          at = 0x922b37; continue;
        }
        case 0x922b37: {
          P.watchTarget(m, p);
          if (m.i32(p + 0x64) > 0x258) { at = 0x9258ff; continue; }
          const h = Q.queryDF0(m, mt());
          if (h & 0xff) { at = 0x9258ff; continue; }
          F.w8(1, h);
          eax = mt();
          ebx = 0xd7;
          if (m.u16(eax + 6) < ebx) { at = 0x922b8c; continue; }
          m.w32(TEMP_A, roll(m, p, 0x14));
          if (GT.rollC30(m, p) > m.i32(TEMP_A)) { at = 0x922bb2; continue; }
          at = 0x922b95; continue;
        }
        case 0x922b8c: {
          if (GT.rollC30(m, p) !== 0) { at = 0x922bb2; continue; }
          at = 0x922b95; continue;
        }
        case 0x922b95: {
          m.w32(TEMP_A, roll(m, p, 0xa));
          if (L4C.rollC18(m, p) <= m.i32(TEMP_A)) { at = 0x922bb7; continue; }
          at = 0x922bb2; continue;
        }
        case 0x922bb2:
          F.w8(1, 1);
          at = 0x922bb7; continue;
        case 0x922bb7: {
          const r = roll(m, p, m.i32(p + 0xc18));
          const v = Math.imul((r - 5) | 0, 10);
          edi = v > 0 ? v : 0;
          if (m.u16(mt() + 6) < ebx) { at = 0x922bf8; continue; }
          F.w32(0x34, (edi + Math.imul((GT.rollC30(m, p) - 5) | 0, 10)) | 0);
          at = 0x922c07; continue;
        }
        case 0x922bf8:
          F.w32(0x34, (edi + Math.imul(GT.rollC30(m, p), 10)) | 0);
          at = 0x922c07; continue;
        // The last man +0x42408 is an opponent: can he be beaten to the ball?
        case 0x922c07: {
          edi = mt();
          ebp = m.u32(edi + 0x42408);
          if (ebp === 0) { at = 0x92384e; continue; }
          if (m.u32(ebp + 0x6c) === m.u32(p + 0x6c)) { at = 0x92384e; continue; }
          if (A.winningBall(m, ebp) & 0xff) {
            if (m.u16(edi + 6) < 0xdb) { at = 0x92384e; continue; }
            if (!(m.i32(edi + 0x1ec) > -1) && m.i32(ebp + 0x64) <= 0x1e) { at = 0x92384e; continue; }
          }
          at = 0x922c4e; continue;
        }
        case 0x922c4e: {
          eax = m.i32(p + 0x8f4);
          if (!late3(eax)) { at = 0x922cc3; continue; }
          at = 0x922c69; continue;
        }
        case 0x922c69: {
          edx = m.i32(p + 0x8d0);
          if (edx <= m.i32(edi + 0xb0)) { at = 0x922cc3; continue; }
          if (m.i32(m.u32(edi + 0x68) + 4) >= m.i32(p + 0x24)) { at = 0x922cc3; continue; }
          eax = m.i32(edi + 0x423e0);
          if (eax <= -1) { at = 0x922ca0; continue; }
          ecx = m.i32(m.u32(edi + 0x423dc) + 0x34);
          if (!(eax > ecx)) eax = ecx;
          at = 0x922c9c; continue;
        }
        case 0x922c9c: {
          if (edx > eax) { at = 0x922cc3; continue; }
          at = 0x922ca0; continue;
        }
        case 0x922ca0: {
          eax = m.i32(edi + 0x1ec);
          if (eax <= -1) { at = 0x921e60; continue; }
          ecx = (m.i32(ebp + 0x34) - 2) | 0;
          if (!(eax > ecx)) eax = ecx;
          at = 0x922cbb; continue;
        }
        case 0x922cbb: {
          if (edx <= eax) { at = 0x921e60; continue; }
          at = 0x922cc3; continue;
        }
        case 0x922cc3: {
          const q = m.u32(edi + 0x42408);
          const qy = m.i32(q + 0x3c);
          m.i32(q + 0x38);
          if (!(A.nearFarEnd(m, q, qy, 300) & 0xff) && m.u8(ebp + 0x9c0) === 0) { at = 0x92384e; continue; }
          at = 0x922ce8; continue;
        }
        // The ball is still coming (+0xc of the path later than now): close
        // to where it lands, facing the right way.
        case 0x922ce8: {
          ecx = m.u32(edi + 0x68);
          if (m.i32(ecx + 0xc) <= m.i32(edi + 0xb0)) { at = 0x922ff8; continue; }
          if (F.i32(0x30) === 0) { at = 0x922ff8; continue; }
          edi = ecx;
          ebp = Mv.distanceTo(m, p, m.i32(edi + 0x30), m.i32(edi + 0x34), 1);
          if (ebp > 0xc8) { at = 0x922ff8; continue; }
          if (m.u8(p + 0x5b) === 0) {
            eax = mt();
            const h = m.i16(m.u32(eax + 0x68) + 0x3eec);
            if (h > 0x140 || h < 0x28) { at = 0x922d73; continue; }
            at = 0x922ff8; continue;
          }
          at = 0x922d50; continue;
        }
        case 0x922d50: {
          eax = mt();
          const h = m.i16(m.u32(eax + 0x68) + 0x3eec);
          if (h < 0x8c || h > 0xdc) { at = 0x922ff8; continue; }
          at = 0x922d73; continue;
        }
        case 0x922d73: {
          edi = 0xcc;
          F.w8(2, 1);
          if (m.u16(eax + 6) >= edi) ebp = (ebp - F.i32(0x34)) | 0;
          at = 0x922d87; continue;
        }
        case 0x922d87: {
          const q = m.u32(eax + 0x42408);
          const b = m.u32(eax + 0x68);
          if (ebp < Mv.distanceTo(m, q, m.i32(b + 0x30), m.i32(b + 0x34), 1)) { at = 0x922dd0; continue; }
          if (m.u16(mt() + 6) < edi) { at = 0x922ff8; continue; }
          if (ebp >= 0xa0) { at = 0x922ff8; continue; }
          if (!(L4C.rollC20(m, p) > 0)) { at = 0x922ff8; continue; }
          at = 0x922dd0; continue;
        }
        case 0x922dd0: {
          ecx = m.u16(mt() + 6);
          eax = 0x120a;
          if (ecx >= 0xd8 && F.i32(0x10) !== 0 && ebp > 0x78) eax = 0x130a;
          at = 0x922df5; continue;
        }
        case 0x922df5: {
          if (ecx >= 0xdb && F.i32(0x10) !== 0) eax |= 0x2000;
          at = 0x922e09; continue;
        }
        case 0x922e09: {
          ebx = (p + 0x8c0) | 0;
          eax = intercept(p + 0x8bc, ebx, eax);
          m.w32(p + 0x8d0, eax);
          if (eax <= -1) { at = 0x922ff8; continue; }
          const ty = m.i32(ebx), tx = m.i32(p + 0x8bc);
          edi = KH.matesNear(m, p, tx, ty);
          if (edi !== 0 && ebp < 0x64) {
            if (ebp < 0x1e) edi = 0;
            else if (ebp < 0x3c) edi = 1;
            else edi = (edi - 1) | 0;
          }
          at = 0x922e65; continue;
        }
        case 0x922e65: {
          m.w32(TEMP_A, roll(m, p, ebp));
          if (m.i32(TEMP_A) < L4C.rollC20(m, p)) {
            edi = (edi - 1) | 0;
            if (edi < 0) edi = 0;
            else if (edi > 2) edi = 2;
          }
          at = 0x922e92; continue;
        }
        case 0x922e92: {
          if (roll(m, p, Math.imul(Math.imul(edi, edi), 2)) !== 0) { at = 0x922ff8; continue; }
          const b = m.u32(mt() + 0x68);
          const ty = m.i32(ebx), tx = m.i32(p + 0x8bc);
          const hb = m.i16(b + 0x3eec);
          const h = Mv.headingTo(m, p, tx, ty);
          let d = (i16(h) - hb) | 0;
          m.w32(DEBUG, d);
          if (!(d > 0)) d = -d | 0;
          F.w32(4, d);
          if (i16(d) > 0xb4) { d = (0x168 - d) | 0; F.w32(4, d); }
          const a = i16(d);
          edi = (a > 0x2d ? 1 : 0) + (a > 0x69 ? 1 : 0) + (a > 0xa5 ? 1 : 0);
          F.w32(0x1c, Mv.paceA(m, p));
          if (F.i32(0x1c) < Mv.paceB(m, p)) { at = 0x922ff8; continue; }
          const y = m.i32(p + 0x8c0), x = m.i32(p + 0x8bc);
          ebx = (L4C.arrivalTick(m, p, x, y, F.i32(0x1c), 0) - edi) | 0;
          F.w32(0x28, ebx);
          if (F.i32(0x10) === 0 && A.roll(m, p, 0xb8c, 2) === 0) {
            ebx = (ebx + R.randRangeLogged(m, p, -3, 3)) | 0;
            F.w32(0x28, ebx);
          }
          at = 0x922f6e; continue;
        }
        case 0x922f6e: {
          ebp = mt();
          ecx = m.u32(ebp + 0x42408);
          if (ecx === 0) { at = 0x92311a; continue; }
          eax = m.i32(ebp + 0x1ec);
          if (eax <= -1 || eax <= m.i32(ebp + 0xb0)) { at = 0x92311a; continue; }
          edx = m.i32(ecx + 0x34);
          if (eax < edx) { at = 0x9230be; continue; }
          edi = eax > edx ? eax : edx;
          if (edi < F.i32(0x28)) { at = 0x922ff8; continue; }
          if (!(eax > edx)) eax = edx;
          if (eax < m.i32(p + 0x8d0)) { at = 0x922ff8; continue; }
          if (m.u16(ebp + 6) < 0xd2 || F.i32(0x10) === 0 || m.u8(ecx + 0x9c0) !== 0) { at = 0x923116; continue; }
          ebx = F.i32(0x28);
          if (FD.feetDistance(m, ecx, ebx) > 0xa) { at = 0x92311a; continue; }
          at = 0x922ff8; continue;
        }
        // Where the last man will be when he gets there (F+0x14 / F+0x18):
        // in the attacked box, his distance from goal (at most 0xb4).
        case 0x922ff8: {
          if (F.i32(0x10) === 0) { at = 0x92324a; continue; }
          eax = mt();
          const b = m.u32(eax + 0x68);
          if (m.i32(m.u32(eax + 0x42408) + 0x24) <= m.i32(b + 4)) { at = 0x92324a; continue; }
          const q = m.u32(eax + 0x42408);
          S.positionNoByte(fm, q, fa(0x14), fa(0x18), fa(4), fa(0x1c), fa(0x44), m.i32(q + 0x34));
          edi = m.i32(p + 0x80);
          const y = Mv.endYUnflipped(m, p);
          eax = B.distanceBetween(F.i32(0x14), F.i32(0x18), edi, y);
          edi = F.i32(0x18);
          ebp = F.i32(0x14);
          ebx = eax;
          F.w32(0x28, ebx);
          if (!(G.inAttackedBox(m, p, ebp, edi) & 0xff)) { at = 0x92325e; continue; }
          if (S.ownBox(m, p, m.i32(p + 0x80), edi) & 0xff) {
            if (P.xNotInOwnEndBox(m, p, ebp) & 0xff) { at = 0x92325e; continue; }
          }
          at = 0x9230a8; continue;
        }
        case 0x9230a8: {
          if (ebx < 0xb4) { at = 0x92325e; continue; }
          ebx = 0xb4;
          at = 0x92325a; continue;
        }
        case 0x9230be: {
          if (FD.feetDistance(m, ecx, eax) < 0x14) { at = 0x9230e0; continue; }
          const q = m.u32(mt() + 0x42408);
          if (FD.feetDistance(m, q, m.i32(q + 0x34)) >= 0x14) { at = 0x92311a; continue; }
          at = 0x9230e0; continue;
        }
        case 0x9230e0: {
          eax = mt();
          const q = m.u32(eax + 0x42408);
          eax = m.i32(eax + 0x1ec);
          ecx = m.i32(q + 0x34);
          edx = eax > ecx ? eax : ecx;
          if (edx < ebx) { at = 0x922ff8; continue; }
          if (!(eax > ecx)) eax = ecx;
          if (eax < m.i32(p + 0x8d0)) { at = 0x922ff8; continue; }
          at = 0x92311a; continue;
        }
        case 0x923116:
          ebx = F.i32(0x28);
          at = 0x92311a; continue;
        case 0x92311a: {
          eax = mt();
          ecx = m.u32(eax + 0x423dc);
          if (ecx !== 0) {
            eax = m.i32(eax + 0x423e0);
            ecx = m.i32(ecx + 0x34);
            if (!(eax < ecx)) {
              at = 0x923138; continue;
            }
          }
          at = 0x923144; continue;
        }
        case 0x923138: {
          if (eax < m.i32(p + 0x8d0)) { at = 0x922ff8; continue; }
          at = 0x923144; continue;
        }
        // He gets there first: run in (0x1c4), short of the ball unless he
        // may attack the box.
        case 0x923144: {
          if (ebx > m.i32(p + 0x8d0)) { at = 0x922ff8; continue; }
          m.w32(p + 0x8c4, Mv.paceA(m, p));
          eax = F.i32(0xc);
          edi = 0xf;
          m.w32(p + 0x8d8, 0x10);
          if (eax >= edi) { at = 0x923238; continue; }
          {
            const y = m.i32(p + 0x8c0), x = m.i32(p + 0x8bc);
            if (P.mayAttackBox(m, p, x, y) & 0xff) { at = 0x92322e; continue; }
          }
          const t = m.i32(p + 0x8d0), y = m.i32(p + 0x8c0), x = m.i32(p + 0x8bc);
          if (A.reachable(m, p, x, y, t, 1) & 0xff) {
            const ey = Mv.endYFlipped(m, p);
            eax = KP.angleFull(m, m.i32(p + 0x48), m.i32(p + 0x4c), m.i32(p + 0x80), ey);
            m.w32(p + 0x8d8, 2);
            at = 0x923200; continue;
          }
          at = 0x9231e2; continue;
        }
        case 0x9231e2: {
          const y = m.i32(p + 0x8c0), x = m.i32(p + 0x8bc);
          eax = KP.angleFull(m, m.i32(p + 0x48), m.i32(p + 0x4c), x, y);
          at = 0x923200; continue;
        }
        case 0x923200: {
          ebx = m.i32(p + 0x8bc);
          ecx = m.i32(p + 0x8c0);
          const k = Math.imul(i16(eax), 0x3c);
          ebx = (ebx - m.i32((FEET + k) >>> 0)) | 0;
          m.w32(p + 0x8bc, ebx);
          m.w32(p + 0x8c0, (ecx - m.i32((FEET + 4 + k) >>> 0)) | 0);
          at = 0x92322e; continue;
        }
        case 0x92322e: {
          if (F.i32(0xc) < edi) { at = 0x9245e5; continue; }
          at = 0x923238; continue;
        }
        case 0x923238:
          m.w32(p + 0x8cc, 0x1c4);
          return 0;
        case 0x92324a:
          ebx = A.toGoal(m, m.u32(mt() + 0x42408), false);
          at = 0x92325a; continue;
        case 0x92325a:
          F.w32(0x28, ebx);
          at = 0x92325e; continue;
        case 0x92325e: {
          ecx = (F.i32(0x34) + 0xb4) | 0;
          if (ebx <= ecx) { at = 0x923299; continue; }
          const q = m.u32(mt() + 0x42408);
          if (m.u8(q + 0x9c0) !== 0) { at = 0x923299; continue; }
          if (m.u8(q + 0x9c1) === 0) { at = 0x92384e; continue; }
          if (F.u8(1) === 0) { at = 0x92384e; continue; }
          at = 0x923299; continue;
        }
        // Racing the last man to the ball: the flags of the intercept,
        // team-mates near him, draws, then the run if he gets there first.
        case 0x923299: {
          eax = F.i32(0x30);
          F.w8(2, 1);
          if (eax === 0) { at = 0x92384e; continue; }
          const v = A.pressureField(m, m.u32(mt() + 0x42408), 0x8b0, false);
          if (v > 0x64 && ebx > 0x3c && F.i32(0x10) !== 0 && m.u8(m.u32(mt() + 0x42408) + 0x9c0) === 0) { at = 0x92384e; continue; }
          at = 0x9232e1; continue;
        }
        case 0x9232e1: {
          eax = mt();
          const y = m.i32(eax + 0x6d4), x = m.i32(eax + 0x6d0);
          if (!(A.facing(m, p, x, y, 0x96, 0) & 0xff) && m.i32(p + 0x64) >= 0x64) {
            const g = mt();
            if (m.i32(m.u32(g + 0x68) + 4) >= ((m.i32(g + 0xb0) - 8) | 0)) { at = 0x92384e; continue; }
          }
          at = 0x923324; continue;
        }
        case 0x923324: {
          eax = mt();
          ecx = m.i32(m.u32(eax + 0x42408) + 0x34) > m.i32(eax + 0x1ec) ? 0x20a : 0x120a;
          at = 0x923342; continue;
        }
        case 0x923342: {
          eax = m.u16(eax + 6);
          if (eax >= 0xdb && F.i32(0x10) !== 0) ecx |= 0x2000;
          at = 0x92335a; continue;
        }
        case 0x92335a: {
          if (eax >= 0xd8 && F.i32(0x10) !== 0 && ebx > 0x78) ecx |= 0x100;
          at = 0x923373; continue;
        }
        case 0x923373: {
          ebp = (p + 0x8c0) | 0;
          ebx = (p + 0x8bc) | 0;
          eax = intercept(ebx, ebp, ecx);
          m.w32(p + 0x8d0, eax);
          if (eax <= -1) { at = 0x92384e; continue; }
          const q = m.u32(mt() + 0x42408);
          const qy = m.i32(q + 0x4c), qx = m.i32(q + 0x48);
          edi = KH.matesNear(m, p, qx, qy);
          eax = mt();
          F.w32(0x20, edi);
          if (m.u16(eax + 6) < 0xdb) { at = 0x92342c; continue; }
          ecx = F.i32(0x34);
          if (!(ecx < 0x1e)) ecx = 0x1e;
          at = 0x9233d4; continue;
        }
        case 0x9233d4: {
          if (m.i32(m.u32(eax + 0x42408) + 0x64) < ((m.i32(p + 0x64) - ecx) | 0)) { at = 0x92342c; continue; }
          if (L4C.rollC20(m, p) === 0) { at = 0x92342c; continue; }
          const q = m.u32(mt() + 0x42408);
          if (m.u8(q + 0x9c0) !== 0) { at = 0x923428; continue; }
          if (m.u8(q + 0x9c1) !== 0 && m.i32(p + 0x64) < ((F.i32(0x34) + 0x78) | 0)) { at = 0x923428; continue; }
          at = 0x92341a; continue;
        }
        case 0x92341a: {
          if (m.i32(p + 0x64) >= ((F.i32(0x34) + 0x5a) | 0)) { at = 0x9234a0; continue; }
          at = 0x923428; continue;
        }
        case 0x923428:
          edi = 0;
          at = 0x92349c; continue;
        case 0x92342c: {
          if (m.u8(m.u32(mt() + 0x42408) + 0x9c0) !== 0) {
            const y = m.i32(ebp), x = m.i32(ebx);
            const v = (KH.matesNear(m, p, x, y) - 2) | 0;
            edi = v > 0 ? v : 0;
            at = 0x92349c; continue;
          }
          at = 0x92345e; continue;
        }
        case 0x92345e: {
          if (!(edi > 1)) {
            edi = 1;
            F.w32(0x20, edi);
            at = 0x923472; continue;
          }
          at = 0x92346e; continue;
        }
        case 0x92346e: {
          if (edi === 0) { at = 0x9234a0; continue; }
          at = 0x923472; continue;
        }
        case 0x923472: {
          eax = F.i32(0x28);
          if (eax >= 0x64) { at = 0x9234a0; continue; }
          if (eax < 0x1e) { edi = 0; at = 0x92349c; continue; }
          if (eax < 0x3c) { edi = div(edi, 3); at = 0x92349c; continue; }
          at = 0x92349b; continue;
        }
        case 0x92349b:
          edi = (edi - 1) | 0;
          at = 0x92349c; continue;
        case 0x92349c:
          F.w32(0x20, edi);
          at = 0x9234a0; continue;
        case 0x9234a0: {
          eax = F.i32(0x28);
          if (eax >= 0xb4) { at = 0x9234e0; continue; }
          m.w32(TEMP_A, roll(m, p, eax));
          if (m.i32(TEMP_A) >= L4C.rollC20(m, p)) { at = 0x9234d2; continue; }
          edi = (edi - 1) | 0;
          F.w32(0x20, edi);
          if (edi >= 0) { at = 0x923504; continue; }
          edi = 0;
          at = 0x92350e; continue;
        }
        case 0x9234d2: {
          if (L4C.rollC20(m, p) !== 0) { at = 0x923512; continue; }
          edi = (edi + 1) | 0;
          at = 0x92350e; continue;
        }
        case 0x9234e0: {
          m.w32(TEMP_A, roll(m, p, eax));
          if (m.i32(TEMP_A) >= GT.rollC30(m, p)) { at = 0x923512; continue; }
          edi = (edi - 1) | 0;
          F.w32(0x20, edi);
          if (edi >= 0) { at = 0x923504; continue; }
          edi = 0;
          at = 0x92350e; continue;
        }
        case 0x923504: {
          if (edi <= 2) { at = 0x923512; continue; }
          edi = 2;
          at = 0x92350e; continue;
        }
        case 0x92350e:
          F.w32(0x20, edi);
          at = 0x923512; continue;
        case 0x923512: {
          if (roll(m, p, Math.imul(Math.imul(edi, edi), 2)) !== 0) { at = 0x92384e; continue; }
          ebx = 0;
          if (F.i32(0x20) !== 0 && F.i32(0x28) > 0x3c) ebx = div((F.i32(0x28) - 0x3c) | 0, 10);
          at = 0x923550; continue;
        }
        case 0x923550: {
          const b = m.u32(mt() + 0x68);
          const ty = m.i32(p + 0x8c0), tx = m.i32(p + 0x8bc);
          const hb = m.i16(b + 0x3eec);
          const h = Mv.headingTo(m, p, tx, ty);
          let d = (i16(h) - hb) | 0;
          m.w32(DEBUG, d);
          if (!(d > 0)) d = -d | 0;
          F.w32(4, d);
          if (i16(d) > 0xb4) { d = (0x168 - d) | 0; F.w32(4, d); }
          const a = i16(d);
          edi = (a > 0x2d ? 1 : 0) + (a > 0x69 ? 1 : 0) + (a > 0xa5 ? 1 : 0);
          F.w32(0x1c, Mv.paceA(m, p));
          if (F.i32(0x1c) < Mv.paceB(m, p)) { at = 0x92384e; continue; }
          const y = m.i32(p + 0x8c0), x = m.i32(p + 0x8bc);
          ebp = (L4C.arrivalTick(m, p, x, y, F.i32(0x1c), 0) - edi) | 0;
          if (F.i32(0x10) === 0 && A.roll(m, p, 0xb8c, 2) === 0) ebp = (ebp + R.randRangeLogged(m, p, -3, 3)) | 0;
          at = 0x923611; continue;
        }
        case 0x923611: {
          edx = mt();
          ecx = m.u32(edx + 0x42408);
          if (ecx === 0) { at = 0x9236b6; continue; }
          eax = m.i32(edx + 0x1ec);
          if (eax <= -1 || eax <= m.i32(edx + 0xb0)) { at = 0x9236b6; continue; }
          edx = m.i32(ecx + 0x34);
          if (eax < edx) { at = 0x923659; continue; }
          ecx = eax > edx ? eax : edx;
          edi = (ebx + ebp) | 0;
          if (ecx < edi) { at = 0x92384e; continue; }
          if (!(eax > edx)) eax = edx;
          at = 0x9236a6; continue;
        }
        case 0x923659: {
          if (FD.feetDistance(m, ecx, eax) < 0x14) { at = 0x92367b; continue; }
          const q = m.u32(mt() + 0x42408);
          if (FD.feetDistance(m, q, m.i32(q + 0x34)) >= 0x14) { at = 0x9236b6; continue; }
          at = 0x92367b; continue;
        }
        case 0x92367b: {
          eax = mt();
          const q = m.u32(eax + 0x42408);
          eax = m.i32(eax + 0x1ec);
          ecx = m.i32(q + 0x34);
          edx = eax > ecx ? eax : ecx;
          edi = (ebx + ebp) | 0;
          if (edx < edi) { at = 0x92384e; continue; }
          if (!(eax > ecx)) eax = ecx;
          at = 0x9236a6; continue;
        }
        case 0x9236a6: {
          if (eax < ((m.i32(p + 0x8d0) + ebx) | 0)) { at = 0x92384e; continue; }
          at = 0x9236b6; continue;
        }
        case 0x9236b6: {
          edx = mt();
          ecx = m.u32(edx + 0x423dc);
          if (ecx !== 0) {
            eax = m.i32(edx + 0x423e0);
            ecx = m.i32(ecx + 0x34);
            if (!(eax < ecx)) { at = 0x9236d4; continue; }
          }
          at = 0x9236e0; continue;
        }
        case 0x9236d4: {
          if (eax < m.i32(p + 0x8d0)) { at = 0x92384e; continue; }
          at = 0x9236e0; continue;
        }
        case 0x9236e0: {
          ecx = m.i32(p + 0x8d0);
          if (ebp > ecx) { at = 0x92384e; continue; }
          if (F.i32(0x10) !== 0 && F.i32(0x28) > Math.imul((0xc - F.i32(0x20)) | 0, 10) && ebp > ((ecx - 2) | 0)) {
            const v = m.u8(m.u32(edx + 0x42408) + 0x9c0);
            ebx = (ebx & ~0xff) | v;
            if (v === 0) { at = 0x92384e; continue; }
          }
          at = 0x923729; continue;
        }
        case 0x923729: {
          if (F.i32(0x20) !== 0) {
            edi = m.i32(edx + 0xb0);
            eax = (ecx - edi) | 0;
            ecx = eax > 1 ? eax : 1;
            const q = m.u32(edx + 0x42408);
            if (div(m.i32(q + 0x64), ecx) < 0x14) { at = 0x92384e; continue; }
          }
          at = 0x92375c; continue;
        }
        case 0x92375c: {
          m.w32(p + 0x8c4, Mv.paceA(m, p));
          eax = F.i32(0xc);
          edi = 0xf;
          m.w32(p + 0x8d8, 0x10);
          if (eax >= edi) { at = 0x923238; continue; }
          {
            const y = m.i32(p + 0x8c0), x = m.i32(p + 0x8bc);
            if (P.mayAttackBox(m, p, x, y) & 0xff) { at = 0x923832; continue; }
          }
          const t = m.i32(p + 0x8d0), y = m.i32(p + 0x8c0), x = m.i32(p + 0x8bc);
          if (A.reachable(m, p, x, y, t, 1) & 0xff) {
            const ey = Mv.endYFlipped(m, p);
            eax = KP.angleFull(m, m.i32(p + 0x48), m.i32(p + 0x4c), m.i32(p + 0x80), ey);
            m.w32(p + 0x8d8, 2);
            at = 0x92380c; continue;
          }
          at = 0x9237ee; continue;
        }
        case 0x9237ee: {
          const y = m.i32(p + 0x8c0), x = m.i32(p + 0x8bc);
          eax = KP.angleFull(m, m.i32(p + 0x48), m.i32(p + 0x4c), x, y);
          at = 0x92380c; continue;
        }
        case 0x92380c: {
          edx = m.i32(p + 0x8bc);
          const k = Math.imul(i16(eax), 0x3c);
          m.w32(p + 0x8bc, (edx - m.i32((FEET + k) >>> 0)) | 0);
          edx = m.i32((FEET + 4 + k) >>> 0);
          m.w32(p + 0x8c0, (m.i32(p + 0x8c0) - edx) | 0);
          at = 0x923832; continue;
        }
        case 0x923832: {
          if (F.i32(0xc) >= edi) { at = 0x923238; continue; }
          m.w32(p + 0x8cc, 0x19e);
          return 0;
        }
        // The ball is loose (008c5510): a team-mate on it in the attacked
        // box, the late actions and the 0x190 / 0x191 runs to the spot.
        case 0x92384e: {
          edi = mt();
          ebp = m.u32(edi + 0x68);
          F.w32(0x28, ebp);
          if (!(Q.ballFlag3f20(m, ebp) & 0xff)) { at = 0x9244d5; continue; }
          ebx = m.u32(edi + 0x42408);
          if (ebx === 0 || m.u32(ebx + 0x6c) !== m.u32(p + 0x6c)) { at = 0x9238c8; continue; }
          const by = m.i32(ebp + 0x40), bx = m.i32(ebp + 0x3c);
          if (!(G.inAttackedBox(m, p, bx, by) & 0xff)) { at = 0x9244d5; continue; }
          const k = m.u32(m.u32(p + 0x70) + 0x534);
          eax = m.i32(ebx + 0x64);
          if (!(eax > m.i32(k + 0x64)) && eax <= 0x14) { at = 0x9244d5; continue; }
          at = 0x9238ac; continue;
        }
        case 0x9238ac: {
          if (m.u32(edi + 0x42410) === 0) { at = 0x9244d5; continue; }
          if (m.u8(edi + 0x144) === 0) { at = 0x9244d5; continue; }
          at = 0x9238c8; continue;
        }
        case 0x9238c8: {
          eax = m.i32(ebp + 4);
          ebx = m.u32(p + 0xac4);
          ebp = m.i32(edi + 0xb0);
          F.w8(2, ebx === 0 ? 1 : 0);
          if (eax > ((ebp - 4) | 0) && F.i32(0x30) <= 5) { at = 0x9244d5; continue; }
          at = 0x9238f0; continue;
        }
        case 0x9238f0: {
          edx = m.i32(p + 0x8f4);
          if (late3(edx)) { at = 0x92390e; continue; }
          at = 0x923979; continue;
        }
        case 0x92390e: {
          ebx = m.i32(p + 0x8d0);
          if (ebx <= ebp) { at = 0x923979; continue; }
          if (m.i32(F.u32(0x28) + 4) >= m.i32(p + 0x24)) { at = 0x923979; continue; }
          eax = m.i32(edi + 0x423e0);
          if (eax <= -1) { at = 0x923942; continue; }
          ecx = m.i32(m.u32(edi + 0x423dc) + 0x34);
          if (!(eax > ecx)) eax = ecx;
          at = 0x92393e; continue;
        }
        case 0x92393e: {
          if (ebx > eax) { at = 0x923979; continue; }
          at = 0x923942; continue;
        }
        case 0x923942: {
          if (m.u32(edi + 0x42408) === 0) { at = 0x921e60; continue; }
          eax = m.i32(edi + 0x1ec);
          if (eax <= -1) { at = 0x921e60; continue; }
          ecx = (m.i32(m.u32(edi + 0x42408) + 0x34) - 2) | 0;
          if (!(eax > ecx)) eax = ecx;
          at = 0x923971; continue;
        }
        case 0x923971: {
          if (ebx <= eax) { at = 0x921e60; continue; }
          at = 0x923979; continue;
        }
        case 0x923979: {
          if (edx !== 0x190 && edx !== 0x191) { at = 0x923b4e; continue; }
          at = 0x92398d; continue;
        }
        case 0x92398d: {
          eax = m.i32(p + 0x8d0);
          if (eax <= ebp) { at = 0x923b4e; continue; }
          ecx = m.i32(p + 0x34);
          if (((ecx - 2) | 0) < eax && m.i32(p + 0x64) >= 0x3c) { at = 0x923b4e; continue; }
          at = 0x9239af; continue;
        }
        case 0x9239af: {
          ebx = F.u32(0x28);
          if (m.i32(ebx + 4) >= m.i32(p + 0x24)) { at = 0x923b52; continue; }
          if (ecx > ebp) { at = 0x923b3c; continue; }
          if (Q.ballFlag3f20(m, ebx) & 0xff) { at = 0x923a83; continue; }
          {
            const y = m.i32(edi + 0x6d4), x = m.i32(edi + 0x6d0);
            if (P.mayAttackBox(m, p, x, y) & 0xff) { at = 0x923a40; continue; }
          }
          let g = mt();
          const y = m.i32(g + 0x6d4), x = m.i32(g + 0x6d0);
          eax = KP.angleFull(m, m.i32(p + 0x48), m.i32(p + 0x4c), x, y);
          g = mt();
          F.w32(4, eax);
          const k = Math.imul(i16(eax), 0x3c);
          m.w32(p + 0x8bc, (m.i32(g + 0x6d0) - m.i32((FEET + k) >>> 0)) | 0);
          m.w32(p + 0x8c0, (m.i32(g + 0x6d4) - m.i32((FEET + 4 + k) >>> 0)) | 0);
          at = 0x923a5b; continue;
        }
        case 0x923a40: {
          eax = mt();
          m.w32(p + 0x8bc, m.i32(eax + 0x6d0));
          m.w32(p + 0x8c0, m.i32(eax + 0x6d4));
          at = 0x923a5b; continue;
        }
        case 0x923a5b:
          m.w32(p + 0x8c4, m.i32(p + 0x8ec));
          m.w32(p + 0x8d8, 4);
          m.w32(p + 0x8cc, 0x190);
          return 0;
        case 0x923a83: {
          ebp = (ebp + 8) | 0;
          B.pointAt(fm, ebx, ebp, { x: fa(0x14), y: fa(0x18), h: fa(0xc), tag: fa(0x1c) });
          if (!(P.mayAttackBox(m, p, F.i32(0x14), F.i32(0x18)) & 0xff) && F.i32(0xc) < 0xf) {
            eax = PE.angleTo(m, m.i32(p + 0x48), m.i32(p + 0x4c), F.i32(0x14), F.i32(0x18));
            const k = Math.imul(i16(eax), 0x3c);
            m.w32(p + 0x8bc, (F.i32(0x14) - m.i32((FEET + k) >>> 0)) | 0);
            m.w32(p + 0x8c0, (F.i32(0x18) - m.i32((FEET + 4 + k) >>> 0)) | 0);
            at = 0x923b14; continue;
          }
          at = 0x923b00; continue;
        }
        case 0x923b00:
          m.w32(p + 0x8bc, F.i32(0x14));
          m.w32(p + 0x8c0, F.i32(0x18));
          at = 0x923b14; continue;
        case 0x923b14:
          m.w32(p + 0x8c4, m.i32(p + 0x8ec));
          m.w32(p + 0x8d8, 4);
          m.w32(p + 0x8cc, 0x190);
          return 0;
        case 0x923b3c:
          m.w32(p + 0x8cc, 0x191);
          return 0;
        case 0x923b4e:
          ebx = F.u32(0x28);
          at = 0x923b52; continue;
        case 0x923b52: {
          edi = m.i32(edi + 0xd0);
          eax = (ebp + 8) | 0;
          if (edi > eax) eax = edi;
          at = 0x923b61; continue;
        }
        // Where the ball will be (F+0x14 / F+0x18) by then: far from goal
        // or heading wide, or a strong last man, and no run.
        case 0x923b61: {
          B.pointAt(fm, ebx, eax, { x: fa(0x14), y: fa(0x18), h: fa(0xc), tag: fa(0x1c) });
          ecx = F.i32(0x14);
          edi = m.i32(p + 0x80);
          eax = (ecx - edi) | 0;
          m.w32(DEBUG, eax);
          if (!(eax > 0)) eax = -eax | 0;
          at = 0x923b96; continue;
        }
        case 0x923b96: {
          edi = m.i32(p + 0x80);
          ebp = eax;
          const y = Mv.endYUnflipped(m, p);
          ecx = B.distanceBetween(edi, y, F.i32(0x14), F.i32(0x18));
          edx = (F.i32(0x34) - div(ebp, 2) + 0x190) | 0;
          F.w32(0x28, ecx);
          if (ecx < edx) { at = 0x923c07; continue; }
          eax = m.u32(mt() + 0x42408);
          if (eax === 0) { at = 0x9240cd; continue; }
          if (m.u8(eax + 0x9c0) !== 0) { at = 0x923c07; continue; }
          if (F.u8(1) === 0) { at = 0x9240cd; continue; }
          if (m.u8(eax + 0x9c1) === 0) { at = 0x9240cd; continue; }
          at = 0x923c07; continue;
        }
        case 0x923c07: {
          if (ecx > 0x64) {
            const h = m.i16(m.u32(mt() + 0x68) + 0x3eec);
            if (h >= 0xf0 && h <= 0x12c) { at = 0x9240cd; continue; }
            if (h >= 0x3c && h <= 0x78) { at = 0x9240cd; continue; }
          }
          at = 0x923c39; continue;
        }
        case 0x923c39: {
          ecx = mt();
          eax = m.u32(ecx + 0x42408);
          if (eax !== 0 && m.i32(ecx + 0x6d8) < 0x1e && m.i32(eax + 0x64) < 0x46) { at = 0x9240cd; continue; }
          at = 0x923c59; continue;
        }
        case 0x923c59: {
          edi = 0x120b;
          if (eax !== 0 && m.u8(eax + 0x9c0) !== 0 && F.i32(0x28) > 0xc8) { at = 0x923c97; continue; }
          at = 0x923c76; continue;
        }
        case 0x923c76: {
          if (G.inAttackedBox(m, p, F.i32(0x14), F.i32(0x18)) & 0xff) { at = 0x923cb4; continue; }
          if (A.toGoal(m, p, true) <= 0x64) { at = 0x923cb4; continue; }
          at = 0x923c97; continue;
        }
        case 0x923c97: {
          edi = m.u16(mt() + 6) >= 0xd8 && F.i32(0x10) !== 0 ? 0x110a : 0x100a;
          at = 0x923cb4; continue;
        }
        case 0x923cb4: {
          eax = mt();
          if (m.u32(eax + 0x42410) === 0) {
            const q = m.u32(eax + 0x42408);
            if (q === 0 || m.i32(q + 0x34) > m.i32(eax + 0x1ec)) { at = 0x923cd6; continue; }
          }
          at = 0x923cdc; continue;
        }
        case 0x923cd6:
          edi &= ~0x1000;
          at = 0x923cdc; continue;
        case 0x923cdc: {
          ebx = (p + 0x8c0) | 0;
          eax = IP.interceptPoint(fm, p, (p + 0x8bc) >>> 0, ebx >>> 0, fa(0x38), edi);
          m.w32(p + 0x8d0, eax);
          if (eax <= -1) { at = 0x9240cd; continue; }
          const ty = m.i32(ebx), tx = m.i32(p + 0x8bc);
          edi = KH.matesNear(m, p, tx, ty);
          ebp = F.i32(0x28);
          if (edi !== 0 && ebp < 0x64) {
            if (ebp < 0x1e) edi = 0;
            else if (ebp < 0x3c) edi = 1;
            else edi = (edi - 1) | 0;
          }
          at = 0x923d3c; continue;
        }
        case 0x923d3c: {
          const y = Mv.endYUnflipped(m, p);
          const px = m.i32(p + 0x80), tx = m.i32(p + 0x8bc), ty = m.i32(ebx);
          eax = (B.distanceBetween(tx, ty, px, y) - F.i32(0x34)) | 0;
          if (eax < 0) { m.w32(TEMP_B, 0); at = 0x923d9f; continue; }
          ecx = eax;
          m.w32(TEMP_B, ecx);
          if (ecx > 0x78) {
            eax = (div((ecx - 0x78) | 0, 60) + edi) | 0;
            edi = Math.imul(edi, edi);
            if (eax < edi) edi = eax;
          }
          at = 0x923d9f; continue;
        }
        case 0x923d9f: {
          if (ebp > 0x78 && F.u8(1) === 0) edi = (edi + 1) | 0;
          at = 0x923dad; continue;
        }
        case 0x923dad: {
          if (ebp >= ((F.i32(0x34) + 0xb4) | 0)) { at = 0x923de5; continue; }
          m.w32(TEMP_A, roll(m, p, ebp));
          if (m.i32(TEMP_A) < L4C.rollC20(m, p)) { at = 0x923dfe; continue; }
          if (L4C.rollC20(m, p) !== 0) { at = 0x923e0f; continue; }
          edi = (edi + 1) | 0;
          at = 0x923e0f; continue;
        }
        case 0x923de5: {
          m.w32(TEMP_A, roll(m, p, ebp));
          if (m.i32(TEMP_A) >= GT.rollC30(m, p)) { at = 0x923e0f; continue; }
          at = 0x923dfe; continue;
        }
        case 0x923dfe: {
          edi = (edi - 1) | 0;
          if (edi < 0) { edi = 0; at = 0x923e0f; continue; }
          at = 0x923e05; continue;
        }
        case 0x923e05: {
          if (edi > 2) edi = 2;
          at = 0x923e0f; continue;
        }
        case 0x923e0f: {
          if (roll(m, p, Math.imul(Math.imul(edi, edi), 2)) !== 0) { at = 0x9240cd; continue; }
          edi = turnSteps();
          const sp = Mv.paceA(m, p);
          const x = m.i32(p + 0x8bc), y = m.i32(ebx);
          ebp = (L4C.arrivalTick(m, p, x, y, sp, 0) - edi) | 0;
          if (F.i32(0x10) === 0 && A.roll(m, p, 0xb8c, 2) === 0) ebp = (ebp + R.randRangeLogged(m, p, -3, 3)) | 0;
          at = 0x923ec8; continue;
        }
        case 0x923ec8: {
          const y = m.i32(ebx), x = m.i32(p + 0x8bc);
          if ((S.ownCorner(m, p, x, y) & 0xff) && F.i32(0x10) !== 0) { at = 0x9240cd; continue; }
          at = 0x923ee9; continue;
        }
        case 0x923ee9: {
          if (ebp > m.i32(p + 0x8d0)) { at = 0x9240cd; continue; }
          eax = mt();
          edi = m.u32(eax + 0x42408);
          if (edi !== 0) {
            ecx = m.i32(edi + 0x34);
            edx = m.i32(eax + 0x1ec);
            ebx = (ecx - 4) | 0;
            if (!(ebx > edx)) {
              if (edx > ecx) ecx = edx;
              if (ecx <= m.i32(p + 0x8d0)) { at = 0x9240cd; continue; }
            }
          }
          at = 0x923f24; continue;
        }
        case 0x923f24: {
          ecx = m.u32(eax + 0x423dc);
          if (ecx !== 0) {
            ecx = m.i32(ecx + 0x34);
            eax = m.i32(eax + 0x423e0);
            edx = (ecx - 4) | 0;
            if (!(edx > eax)) {
              if (!(eax > ecx)) eax = ecx;
              if (eax <= m.i32(p + 0x8d0)) { at = 0x9240cd; continue; }
            }
          }
          at = 0x923f50; continue;
        }
        // No last man and the man pressing him far from the spot: the
        // hold-off (0x3eb).
        case 0x923f50: {
          if (edi !== 0) { at = 0x923fd3; continue; }
          const q = A.pressureField(m, p, 0x8b4, false);
          if (Mv.distanceTo(m, q, F.i32(0x14), F.i32(0x18), 1) >= 0xc8) { at = 0x923fd3; continue; }
          if (ebp <= ((m.i32(mt() + 0xb0) + 0x10) | 0)) {
            let d = (m.i32(p + 0x8bc) - m.i32(p + 0x80)) | 0;
            m.w32(DEBUG, d);
            if (!(d > 0)) d = -d | 0;
            if (d <= 0x64 && ((m.i32(p + 0x8d0) - ebp) | 0) < 8) { at = 0x923fd3; continue; }
          }
          at = 0x923fae; continue;
        }
        case 0x923fae: {
          if (F.i32(0x10) === 0) { at = 0x923fd3; continue; }
          if (A.roll(m, p, 0xb90, 5) === 0) { at = 0x923fd3; continue; }
          m.w32(p + 0x8cc, 0x3eb);
          return 0;
        }
        case 0x923fd3:
          return runIn(0x38);
        // The spot short of his line and a strong man pressing: run to
        // where the ball stops.
        case 0x9240cd: {
          eax = mt();
          ecx = m.u32(eax + 0x42408);
          if (ecx !== 0 && m.u32(ecx + 0x6c) !== m.u32(p + 0x6c)) { at = 0x9244d5; continue; }
          at = 0x9240e6; continue;
        }
        case 0x9240e6: {
          const y = m.i32(eax + 0x6d4);
          m.i32(eax + 0x6d0);
          if (!(A.shortOf84(m, p, y) & 0xff)) { at = 0x9244d5; continue; }
          const q = A.pressureField(m, p, 0x8b4, false);
          const lim = div(Math.imul(m.i32(p + 0x64), 5), 4);
          if (m.i32(q + 0x64) <= lim) { at = 0x9244d5; continue; }
          eax = roll(m, p, 5);
          m.w32(TEMP_A, eax);
          if (F.i32(0x30) > eax) { at = 0x924157; continue; }
          if (!late3(m.i32(p + 0x8f4))) { at = 0x9244d5; continue; }
          at = 0x924157; continue;
        }
        case 0x924157: {
          const t = B.lastTick(m, m.u32(mt() + 0x68));
          B.pointAt(fm, m.u32(mt() + 0x68), t, { x: fa(0x14), y: fa(0x18), h: fa(0xc), tag: fa(0x1c) });
          if (Mv.distanceTo(m, p, F.i32(0x14), F.i32(0x18), 1) > 0xb4) { at = 0x9244d5; continue; }
          edi = m.i32(p + 0x8f4);
          if (late3(edi)) { at = 0x9241be; continue; }
          at = 0x9241fc; continue;
        }
        case 0x9241be: {
          ecx = mt();
          ebx = m.i32(p + 0x8d0);
          if (ebx <= m.i32(ecx + 0xb0)) { at = 0x9241fc; continue; }
          eax = m.i32(ecx + 0x423e0);
          if (eax <= -1) { at = 0x9241ed; continue; }
          edx = m.i32(m.u32(ecx + 0x423dc) + 0x34);
          if (!(eax > edx)) eax = edx;
          at = 0x9241e9; continue;
        }
        case 0x9241e9: {
          if (ebx > eax) { at = 0x9241fc; continue; }
          at = 0x9241ed; continue;
        }
        case 0x9241ed: {
          if (m.i32(m.u32(ecx + 0x68) + 4) < m.i32(p + 0x24)) { at = 0x921e60; continue; }
          at = 0x9241fc; continue;
        }
        case 0x9241fc: {
          if (edi !== 0x190 && edi !== 0x191) { at = 0x924229; continue; }
          at = 0x92420c; continue;
        }
        case 0x92420c: {
          eax = mt();
          if (m.i32(p + 0x34) > m.i32(eax + 0xb0) && m.i32(m.u32(eax + 0x68) + 4) < m.i32(p + 0x24)) { at = 0x923b3c; continue; }
          at = 0x924229; continue;
        }
        case 0x924229: {
          eax = mt();
          const y = m.i32(eax + 0x6d4), x = m.i32(eax + 0x6d0);
          if (!(A.facing(m, p, x, y, 0x5a, 0) & 0xff)) { at = 0x9244d5; continue; }
          ebx = (p + 0x8c0) | 0;
          eax = intercept(p + 0x8bc, ebx, 0x21b);
          m.w32(p + 0x8d0, eax);
          if (eax <= -1) { at = 0x9244d5; continue; }
          {
            const ty = m.i32(ebx), tx = m.i32(p + 0x8bc);
            edi = KH.matesNear(m, p, tx, ty);
          }
          eax = F.i32(0x28);
          if (eax >= 0xb4) { at = 0x9242c3; continue; }
          m.w32(TEMP_A, roll(m, p, eax));
          if (m.i32(TEMP_A) < L4C.rollC20(m, p)) { at = 0x9242dc; continue; }
          if (L4C.rollC20(m, p) !== 0) { at = 0x9242ed; continue; }
          edi = (edi + 1) | 0;
          at = 0x9242ed; continue;
        }
        case 0x9242c3: {
          m.w32(TEMP_A, roll(m, p, eax));
          if (m.i32(TEMP_A) >= GT.rollC30(m, p)) { at = 0x9242ed; continue; }
          at = 0x9242dc; continue;
        }
        case 0x9242dc: {
          edi = (edi - 1) | 0;
          if (edi < 0) { edi = 0; at = 0x9242ed; continue; }
          at = 0x9242e3; continue;
        }
        case 0x9242e3: {
          if (edi > 2) edi = 2;
          at = 0x9242ed; continue;
        }
        case 0x9242ed: {
          if (roll(m, p, Math.imul(Math.imul(edi, edi), 2)) !== 0) { at = 0x9244d5; continue; }
          ebp = turnSteps();
          F.w32(0x1c, Mv.paceA(m, p));
          if (F.i32(0x1c) < Mv.paceB(m, p)) { at = 0x9244d5; continue; }
          const y = m.i32(ebx), x = m.i32(p + 0x8bc);
          edi = (L4C.arrivalTick(m, p, x, y, F.i32(0x1c), 0) - ebp) | 0;
          if (F.i32(0x10) === 0 && A.roll(m, p, 0xb8c, 2) === 0) edi = (edi + R.randRangeLogged(m, p, -3, 3)) | 0;
          at = 0x9243bd; continue;
        }
        case 0x9243bd: {
          edx = m.i32(p + 0x8d0);
          if (edi > edx) { at = 0x9244d5; continue; }
          eax = mt();
          ecx = m.u32(eax + 0x423dc);
          if (ecx !== 0) {
            eax = m.i32(eax + 0x423e0);
            ecx = m.i32(ecx + 0x34);
            if (!(eax > ecx)) eax = ecx;
            if (eax < edx) { at = 0x9244d5; continue; }
          }
          at = 0x9243ef; continue;
        }
        case 0x9243ef:
          return runIn(0xc);
        // A loose ball in his own end that nobody chases, his keeper
        // strong: run to it (0x19e).
        case 0x9244d5: {
          edi = mt();
          ecx = m.u32(edi + 0x68);
          if (m.u8(ecx + 0x3f06) !== 0) { at = 0x9245f7; continue; }
          if (m.u32(edi + 0x42408) !== 0) { at = 0x9245f7; continue; }
          if (!(Q.ballFlag3f20(m, ecx) & 0xff)) { at = 0x9245f7; continue; }
          if (m.u32(edi + 0x423dc) !== 0) { at = 0x9245f7; continue; }
          edi = m.u32(edi + 0x68);
          {
            const y = m.i32(edi + 0x40);
            m.i32(edi + 0x3c);
            if (!(A.nearOwnEnd(m, p, y, 300) & 0xff)) { at = 0x9245f7; continue; }
          }
          if (m.i32(A.teamList(m, m.u32(p + 0x70), 0) + 0x64) <= 0xfa) { at = 0x9245f7; continue; }
          {
            const g = mt();
            m.w32(p + 0x8d0, m.i32(m.u32(g + 0x68) + 8));
            const b = m.u32(g + 0x68);
            const by = m.i32(b + 0x40), bx = m.i32(b + 0x3c);
            eax = KP.angleFull(m, m.i32(p + 0x48), m.i32(p + 0x4c), bx, by);
            F.w32(4, eax);
            const k = Math.imul(i16(eax), 0x3c);
            const g2 = mt();
            m.w32(p + 0x8bc, (m.i32(m.u32(g2 + 0x68) + 0x3c) - m.i32((FEET + k) >>> 0)) | 0);
            const y2 = m.i32(m.u32(g2 + 0x68) + 0x40);
            m.w32(p + 0x8c0, (y2 - m.i32((FEET + 4 + k) >>> 0)) | 0);
          }
          {
            const k = A.teamList(m, m.u32(p + 0x70), 0);
            const v = div(Math.imul(m.i32(p + 0x64), 0xf), 10);
            m.w32(p + 0x8c4, m.i32(k + 0x64) >= v ? Mv.paceB(m, p) : Mv.paceA(m, p));
          }
          m.w32(p + 0x8d8, 0x10);
          at = 0x9245e5; continue;
        }
        case 0x9245e5:
          m.w32(p + 0x8cc, 0x19e);
          return 0;
        // A ball he can get to first near his own goal (+0x64 over 0x1e).
        case 0x9245f7: {
          ebp = m.i32(p + 0x64);
          if (ebp <= 0x1e) { at = 0x924cae; continue; }
          edi = mt();
          if (m.u32(edi + 0x42410) === p) { at = 0x924cae; continue; }
          if (m.u32(edi + 0x42680) !== 0) { at = 0x924cae; continue; }
          ebx = m.u32(p + 0x70);
          if (L4C.ballPastLine(m, p, ebx) & 0xff) { at = 0x924cae; continue; }
          if (F.i32(8) === 0 && m.i32(p + 0x8f4) !== 0x190) { at = 0x924cae; continue; }
          at = 0x92464b; continue;
        }
        case 0x92464b: {
          eax = m.u32(p + 0xac4);
          if (eax !== 0) {
            if (m.u32(eax + 0x6c) === m.u32(p + 0x6c)) { at = 0x924cae; continue; }
            if (m.i32(p + 0x8f4) === 0x19d) { at = 0x924cae; continue; }
          }
          at = 0x924675; continue;
        }
        case 0x924675: {
          if (m.u8(p + 0xaa7) !== 0) {
            const y = m.i32(edi + 0x6d4), x = m.i32(edi + 0x6d0);
            if (!(G.inAttackedBox(m, p, x, y) & 0xff)) { at = 0x924cae; continue; }
          }
          at = 0x92469c; continue;
        }
        case 0x92469c: {
          if (ebp > 0x78) { at = 0x924b02; continue; }
          if (m.i32(edi + 0x6d8) >= 0x1e) { at = 0x924b02; continue; }
          eax = m.i32(edi + 0x1ec);
          ecx = m.i32(edi + 0xb0);
          if (eax >= ecx && eax < ((ecx + 4) | 0)) {
            m.w32(p + 0x8d0, eax);
            arg = eax;
            at = 0x924704; continue;
          }
          at = 0x9246e6; continue;
        }
        case 0x9246e6:
          arg = (ecx + 4) | 0;
          m.w32(p + 0x8d0, arg);
          at = 0x924704; continue;
        case 0x924704: {
          B.pointAt(fm, m.u32(edi + 0x68), arg, { x: fa(0x14), y: fa(0x18), h: fa(0xc), tag: fa(0x1c) });
          edi = m.i32(p + 0x80);
          const y = Mv.endYUnflipped(m, p);
          eax = B.distanceBetween(F.i32(0x14), F.i32(0x18), edi, y);
          ebx = 0xc8;
          if (eax <= 0x50) { at = 0x9249f7; continue; }
          if (eax <= 0x96 && m.i32(mt() + 0x6dc) < ebx) { at = 0x9249f7; continue; }
          at = 0x924751; continue;
        }
        case 0x924751: {
          if (eax <= 0x78) { at = 0x924899; continue; }
          if (eax <= ebx && m.i32(mt() + 0x6dc) < ebx) { at = 0x924899; continue; }
          at = 0x92476d; continue;
        }
        case 0x92476d: {
          eax = m.i32(p + 0x64);
          if (eax > ebx) { at = 0x924cae; continue; }
          if (m.i32(m.u32(m.u32(p + 0x70) + 0x534) + 0x64) <= eax) { at = 0x924cae; continue; }
          const r = runToSpot(false);
          if (r === null) { at = 0x924cae; continue; }
          return r;
        }
        case 0x924899: {
          eax = KH.matesNear(m, p, F.i32(0x14), F.i32(0x18));
          ecx = mt();
          if (m.u32(ecx + 0x42408) !== 0) {
            edx = m.i32(ecx + 0x1ec);
            if (edx > -1 && edx < ((m.i32(ecx + 0xb0) + 4) | 0) && !(eax > 1)) eax = 1;
          }
          at = 0x9248d9; continue;
        }
        case 0x9248d9: {
          if (roll(m, p, Math.imul(eax, 3)) !== 0) { at = 0x924cae; continue; }
          const r = runToSpot(true);
          if (r === null) { at = 0x924cae; continue; }
          return r;
        }
        case 0x9249f7: {
          const r = runToSpot(true);
          if (r === null) { at = 0x924cae; continue; }
          return r;
        }
        case 0x924b02: {
          if (ebp > 0xc8) { at = 0x924cae; continue; }
          if (m.i32(m.u32(ebx + 0x534) + 0x64) <= ebp) { at = 0x924cae; continue; }
          eax = m.i32(p + 0x8f4);
          if (late3(eax)) { at = 0x924b38; continue; }
          at = 0x924b59; continue;
        }
        case 0x924b38: {
          if (m.i32(p + 0x8d0) > m.i32(edi + 0xb0)) { at = 0x924cae; continue; }
          if (m.i32(m.u32(edi + 0x68) + 4) < m.i32(p + 0x24)) { at = 0x924cae; continue; }
          at = 0x924b59; continue;
        }
        case 0x924b59: {
          edi = mt();
          ebp = (m.i32(edi + 0xb0) + 4) | 0;
          eax = B.lastTick(m, m.u32(edi + 0x68));
          if (eax < ebp) eax = B.lastTick(m, m.u32(edi + 0x68));
          else eax = ebp;
          m.w32(p + 0x8d0, eax);
          B.pointAt(fm, m.u32(mt() + 0x68), eax, { x: fa(0x14), y: fa(0x18), h: fa(0xc), tag: fa(0x1c) });
          m.w32(p + 0x8bc, F.i32(0x14));
          m.w32(p + 0x8c0, F.i32(0x18));
          m.w32(p + 0x8c4, Mv.paceA(m, p));
          m.w32(p + 0x8d8, 4);
          m.w32(p + 0x8cc, 0x190);
          const r = spotTail(false);
          if (r === null) { at = 0x924cae; continue; }
          return r;
        }
        // The man he marks (+0xac4): stay goal-side of him.
        case 0x924cae: {
          ebp = m.i32(p + 0x80);
          edi = mt();
          const y = Mv.endYUnflipped(m, p);
          const sy = m.i32(edi + 0x6d4), sx = m.i32(edi + 0x6d0);
          ebx = KP.angleFull(m, sx, sy, ebp, y);
          ecx = m.u32(p + 0xac4);
          if (ecx === 0) { at = 0x9258ff; continue; }
          if (m.u32(ecx + 0x6c) === m.u32(p + 0x6c)) { at = 0x9258ff; continue; }
          if (A.winningBall(m, ecx) & 0xff) {
            eax = A.toGoal(m, ecx, false);
            ebp = m.i32(m.u32(p + 0x6c) + 0x56c);
            if (eax < Math.imul((0x19 - ebp) | 0, 10)) {
              const y2 = Mv.endYUnflipped(m, p);
              const q = m.u32(p + 0xac4);
              if (A.facing(m, q, m.i32(p + 0x80), y2, 0x5a, 0) & 0xff) { at = 0x924f3e; continue; }
            }
          }
          at = 0x924d3e; continue;
        }
        case 0x924d3e: {
          edi = m.u32(p + 0xac4);
          if (m.i32(edi + 0x64) > m.i32(p + 0x64)) { at = 0x9258ff; continue; }
          if (m.u32(mt() + 0x42680) !== 0) { at = 0x9258ff; continue; }
          {
            const y = Mv.endYUnflipped(m, p);
            if (!(A.facing(m, edi, m.i32(p + 0x80), y, 0xb4, 0) & 0xff)) { at = 0x9258ff; continue; }
          }
          eax = m.u32(p + 0xac4);
          if (m.u8(eax + 0x8a1) === 0 && m.i32(eax + 0x64) >= 0x1e && m.u8(eax + 0x9c1) === 0) {
            edi = eax;
            if (edi !== A.teamList(m, m.u32(p + 0x70), 0)) { at = 0x9258ff; continue; }
            if (FD.feetDistance(m, edi, m.i32(edi + 0x34)) >= 0x14) { at = 0x9258ff; continue; }
          }
          at = 0x924dce; continue;
        }
        case 0x924dce: {
          edi = 0x2d;
          if (ver() >= 0xdb) {
            const a = P.sideInEnd(m, m.u32(p + 0xac4), 0);
            edi = (edi - Math.imul(a, 10)) | 0;
            const w = S.wingCount(m, m.u32(p + 0xac4), 0);
            edi = (edi + Math.imul(w, -10)) | 0;
          }
          at = 0x924e04; continue;
        }
        case 0x924e04: {
          if (A.toGoal(m, m.u32(p + 0xac4), false) <= 0xb4) { at = 0x924e66; continue; }
          const hd = hdFull(m, ebx, m.u8(p + 0x5b) !== 0 ? 0xb4 : 0);
          if (i16(hd) <= i16(edi)) { at = 0x924e66; continue; }
          if (ver() >= 0xda && F.i32(0x10) !== 0) {
            eax = m.u8(m.u32(p + 0xac4) + 0x9c0);
            at = 0x924e5e; continue;
          }
          at = 0x924e52; continue;
        }
        case 0x924e52:
          eax = m.u8(m.u32(p + 0xac4) + 0x9c1);
          at = 0x924e5e; continue;
        case 0x924e5e: {
          if ((eax & 0xff) === 0) { at = 0x9258ff; continue; }
          at = 0x924e66; continue;
        }
        case 0x924e66: {
          edi = m.u32(p + 0xac4);
          if (A.nearFarEnd(m, edi, m.i32(edi + 0x4c), 300) & 0xff) {
            if (!(P.notInOwnEndBox(m, edi) & 0xff)) { at = 0x924ed9; continue; }
            if (A.toGoal(m, edi, false) <= 0xd2) { at = 0x924ed9; continue; }
          }
          at = 0x924e90; continue;
        }
        case 0x924e90: {
          edi = m.u32(p + 0xac4);
          if (A.farBox(m, edi, m.i32(edi + 0x48), m.i32(edi + 0x4c), 0xb4, 0xdc) & 0xff) { at = 0x924ed9; continue; }
          if (m.u8(edi + 0x9c1) !== 0) { at = 0x924ed9; continue; }
          if (!(A.nearFarEnd(m, edi, m.i32(edi + 0x4c), 0x1c2) & 0xff)) { at = 0x9258ff; continue; }
          if (P.notInOwnEndBox(m, edi) & 0xff) { at = 0x9258ff; continue; }
          if (A.pressureField(m, edi, 0x8b0, false) >= 0x1e) { at = 0x9258ff; continue; }
          at = 0x924ed9; continue;
        }
        case 0x924ed9: {
          if (m.i32(p + 0x8f4) === 0x19d) { at = 0x924efa; continue; }
          ebp = 0x14;
          if (m.u8(m.u32(p + 0xac4) + 0x9c1) === 0) { at = 0x924eff; continue; }
          at = 0x924efa; continue;
        }
        case 0x924efa:
          ebp = 0x28;
          at = 0x924eff; continue;
        case 0x924eff: {
          edi = m.i32(p + 0x80);
          const y = Mv.endYUnflipped(m, p);
          const h1 = KP.headingToFull(m, m.u32(p + 0xac4), edi, y);
          const y2 = Mv.endYUnflipped(m, p);
          const h2 = KP.headingToFull(m, p, edi, y2);
          if (i16(hdFull(m, h2, h1)) >= ebp) { at = 0x9258ff; continue; }
          at = 0x924f3e; continue;
        }
        case 0x924f3e: {
          edi = m.u32(p + 0xac4);
          if (m.u32(edi + 0x9c4) & 0x200) { at = 0x921ea9; continue; }
          ebx = 0x1e;
          edx = m.i32(p + 0x64);
          if (edx > (F.i32(0x10) !== 0 ? 0x14 : 0x1e)) { at = 0x924fbc; continue; }
          eax = mt();
          if (m.i32(eax + 0x6d8) >= ebx) { at = 0x924fbc; continue; }
          if (m.u32(eax + 0x42680) !== 0) { at = 0x924fbc; continue; }
          noTarget(-1);
          m.w32(p + 0x8d8, 0x10);
          m.w32(p + 0x8cc, RT.chooseChallenge(m, p, (p + 0x8c8) >>> 0));
          return 0;
        }
        // Mark the man (+0xac4): where to stand between him (or the ball)
        // and goal, and how far off.
        case 0x924fbc: {
          if (!(A.winningBall(m, edi) & 0xff)) { at = 0x925060; continue; }
          if (F.i32(8) === 0) { at = 0x925036; continue; }
          ebx = m.i32(p + 0x80);
          const y = Mv.endYUnflipped(m, p);
          const h = KP.headingToFull(m, edi, ebx, y);
          const hq = m.u16(m.u32(p + 0xac4) + 0x50);
          eax = KP.bisectFull(m, hq, h);
          F.w32(4, eax);
          const dx = B.spinDriftX(m, eax, 0x1e);
          F.w32(0x2c, (dx + m.i32(mt() + 0x6d0)) | 0);
          const dy = B.spinDriftY(m, F.i32(4), 0x1e);
          eax = (dy + m.i32(mt() + 0x6d4)) | 0;
          at = 0x925049; continue;
        }
        case 0x925036: {
          eax = mt();
          F.w32(0x2c, m.i32(m.u32(eax + 0x68) + 0x30));
          eax = m.i32(m.u32(eax + 0x68) + 0x34);
          at = 0x925049; continue;
        }
        case 0x925049:
          F.w32(0x24, eax);
          ebx = Mv.distanceTo(m, p, F.i32(0x2c), eax, 1);
          at = 0x9250ad; continue;
        case 0x925060: {
          eax = mt();
          if (m.u32(eax + 0x423f8) !== 0) { at = 0x925097; continue; }
          if (m.i32(edi + 0x64) < ebx && F.i32(8) !== 0) { at = 0x925097; continue; }
          at = 0x92507a; continue;
        }
        case 0x92507a: {
          eax = m.i32(edi + 0x38);
          F.w32(0x2c, eax);
          edi = m.i32(edi + 0x3c);
          F.w32(0x24, edi);
          ebx = Mv.distanceTo(m, p, eax, edi, 1);
          at = 0x9250ad; continue;
        }
        case 0x925097:
          F.w32(0x2c, m.i32(eax + 0x6d0));
          F.w32(0x24, m.i32(eax + 0x6d4));
          ebx = edx;
          at = 0x9250ad; continue;
        case 0x9250ad: {
          edi = m.i32(p + 0x80);
          F.w32(0x28, ebx);
          F.w32(0x20, -1);
          const y0 = Mv.behindEndY(m, p);
          eax = KP.nudgedFull(fm, F.i32(0x2c), F.i32(0x24), edi, y0, fa(0x20));
          ecx = F.i32(0x20);
          F.w32(4, eax);
          ebp = eax;
          if (i16(ecx) !== -1 && i16(ecx) !== i16(eax)) {
            eax = KP.bisectFull(m, ecx, eax);
            F.w32(4, eax);
            ebp = eax;
          }
          at = 0x925106; continue;
        }
        case 0x925106: {
          F.w32(0x34, i16(eax) >= 0xb4 ? (eax - 0xb4) | 0 : (eax + 0xb4) | 0);
          at = 0x925122; continue;
        }
        case 0x925122: {
          const a = i16(eax);
          if (F.i32(8) !== 0 && ((a >= 0x3c && a <= 0x78) || (a >= 0xf0 && a <= 0x12c))) {
            edi = 7;
            F.w8(3, 1);
            at = 0x9251f0; continue;
          }
          at = 0x925151; continue;
        }
        case 0x925151: {
          const q = m.u32(p + 0xac4);
          if (m.u8(q + 0x9c0) === 0) {
            const hd = hdFull(m, eax, m.i16(q + 0x50));
            if (i16(hd) > 0x3c && ebx > 0xb4) { edi = 7; at = 0x9251f0; continue; }
          }
          at = 0x925184; continue;
        }
        case 0x925184: {
          ebx = m.u32(p + 0xac4);
          if (P.notInOwnEndBox(m, ebx) & 0xff) {
            edi = m.u8(ebx + 0x9c0) !== 0 ? 10 : 7;
            at = 0x9251f0; continue;
          }
          at = 0x9251a9; continue;
        }
        case 0x9251a9: {
          if (!(A.nearFarEnd(m, ebx, m.i32(ebx + 0x4c), 300) & 0xff)) { at = 0x9251eb; continue; }
          edi = 0xf;
          if (A.pressureField(m, ebx, 0x8b0, false) >= 0x32) { at = 0x9251f0; continue; }
          const v = A.pressureField(m, m.u32(p + 0xac4), 0x8b0, false);
          edi = (div((0x32 - v) | 0, 5) + 0xf) | 0;
          at = 0x9251f0; continue;
        }
        case 0x9251eb:
          edi = 0xa;
          at = 0x9251f0; continue;
        case 0x9251f0: {
          ecx = m.u32(p + 0xac4);
          if (m.u8(ecx + 0x9c0) !== 0) { edi = (edi + 0xb) | 0; at = 0x925212; continue; }
          at = 0x925205; continue;
        }
        case 0x925205: {
          if (m.u8(ecx + 0x9c1) === 0) { at = 0x925250; continue; }
          edi = (edi + 5) | 0;
          at = 0x925212; continue;
        }
        case 0x925212: {
          if (m.u8(ecx + 0x9c1) === 0) { at = 0x925250; continue; }
          const v = (div(m.i32(mt() + 0xb0), 20) + m.i32(ecx + 8) + m.i32(p + 8)) | 0;
          const r = v % 20;
          if (m.i32(p + 0xba4) <= r) { at = 0x925282; continue; }
          at = 0x925250; continue;
        }
        case 0x925250: {
          if (A.toGoal(m, ecx, false) <= 0xb4) { at = 0x925282; continue; }
          const v = (A.toGoal(m, m.u32(p + 0xac4), false) - 0xb4) | 0;
          edi = (edi + div(v, -10)) | 0;
          at = 0x925282; continue;
        }
        case 0x925282: {
          const v = A.toGoal(m, m.u32(p + 0xac4), false);
          m.w32(TEMP_B, v);
          const d = (div(Math.imul(m.i32(p + 0xc18), 3), 4) + 5) | 0;
          eax = div(v, d);
          ecx = (0x23 - eax) | 0;
          m.w32(TEMP_B, eax);
          if (edi > ecx) {
            edi = (edi - 0xa) | 0;
            if (!(edi > ecx)) edi = ecx;
          }
          at = 0x9252ca; continue;
        }
        case 0x9252ca: {
          ebx = hdFull(m, ebp, m.u8(p + 0x5b) !== 0 ? 0xb4 : 0);
          if (ver() < 0xd4) { at = 0x925377; continue; }
          if (KH.atCrossingPoint(m, m.u32(p + 0xac4)) & 0xff) {
            edi = div(edi, 2);
            if (P.sideInEnd(m, m.u32(p + 0xac4), 0) !== 0) edi = div(edi, 2);
            at = 0x925377; continue;
          }
          at = 0x925326; continue;
        }
        case 0x925326: {
          if (ver() < 0xdb) { at = 0x925377; continue; }
          ebp = P.sideInEnd(m, m.u32(p + 0xac4), 0);
          if (ebp === 0) { at = 0x925377; continue; }
          edi = div(edi, (div(ebp, 2) + 2) | 0);
          if (i16(ebx) > 0x14) edi = (edi + div(Math.imul((i16(ebx) - 0x14) | 0, ebp), -10)) | 0;
          at = 0x925377; continue;
        }
        case 0x925377: {
          if (i16(ebx) > 0x2d) edi = (edi + 0x2d - i16(ebx)) | 0;
          at = 0x925389; continue;
        }
        case 0x925389: {
          edi = (edi + div((m.i32(p + 0xc18) - 0xa) | 0, 2)) | 0;
          if (!(edi > 5)) edi = 5;
          at = 0x9253a3; continue;
        }
        case 0x9253a3: {
          ebx = (F.i32(0x28) + A.toGoal(m, p, true)) | 0;
          ebp = A.toGoal(m, m.u32(p + 0xac4), false);
          const k = m.u32(m.u32(p + 0x6c) + 0x52c);
          F.w32(0x28, ebp);
          if (ebp < A.toGoal(m, k, true)) {
            const q = A.pressureField(m, m.u32(p + 0xac4), 0x8b4, false);
            if (ebp < A.toGoal(m, q, true)) {
              const r = m.u32(m.u32(p + 0xac4) + 0xaa8);
              if (r === 0) { at = 0x9256ab; continue; }
              if (ebp < A.toGoal(m, r, true)) { at = 0x9256ab; continue; }
            }
          }
          at = 0x92540a; continue;
        }
        case 0x92540a: {
          eax = A.toGoal(m, m.u32(p + 0xac4), false);
          ebp = F.i32(8);
          if (eax < 0x3c) { at = 0x9256af; continue; }
          if (ebp === 0 && F.i32(0x30) === 0) { at = 0x9256af; continue; }
          at = 0x925432; continue;
        }
        case 0x925432: {
          ebp = m.u32(p + 0xac4);
          if ((A.farBox(m, ebp, m.i32(ebp + 0x48), m.i32(ebp + 0x4c), 0xb4, 0xdc) & 0xff) && m.u8(p + 0x9b8) === 1) { at = 0x925485; continue; }
          at = 0x92544c; continue;
        }
        case 0x92544c: {
          const v = A.pressureField(m, ebp, 0x8b0, false);
          ebp = Math.imul((0x14 - div(v, 20)) | 0, 10);
          if (A.toGoal(m, m.u32(p + 0xac4), false) >= ebp) { at = 0x92550b; continue; }
          at = 0x925485; continue;
        }
        case 0x925485: {
          edi = Math.imul(edi, 3);
          eax = edi < 0x5a ? edi : 0x5a;
          F.w32(4, F.i32(0x34));
          edi = div(Math.imul(eax, ebx), 100);
          if (F.i32(8) === 0) { at = 0x9255f4; continue; }
          x1 = backAngle();
          at = 0x92558a; continue;
        }
        case 0x92550b: {
          if (m.u32(p + 0xac4) === m.u32(m.u32(p + 0x70) + 0x530)) { edi = Math.imul(edi, 3); at = 0x92552f; continue; }
          at = 0x925521; continue;
        }
        case 0x925521: {
          if (F.i32(0x30) === 0) { at = 0x9258ff; continue; }
          edi = (edi + edi) | 0;
          at = 0x92552f; continue;
        }
        case 0x92552f: {
          eax = edi < 0x5a ? edi : 0x5a;
          F.w32(4, F.i32(0x34));
          edi = div(Math.imul(eax, ebx), 100);
          if (F.i32(8) === 0) { at = 0x9255f4; continue; }
          x1 = backAngle();
          at = 0x92558a; continue;
        }
        case 0x92558a: {
          ebp = hdFull(m, F.i32(4), x1);
          if (i16(ebp) === 0) { at = 0x9255f4; continue; }
          ebx = A.toGoal(m, p, true);
          if (ebx < 0x3c) ebp = div(Math.imul(i16(ebp), ebx), 60);
          at = 0x9255c2; continue;
        }
        case 0x9255c2: {
          const e = i16(ebp);
          eax = (0xc8 - Math.imul(e, e)) | 0;
          if (eax <= 0) eax = 0;
          m.w32(TEMP_B, eax);
          ecx = ebx > eax ? ebx : eax;
          if (edi >= ecx) edi = ebx > eax ? ebx : eax;
          at = 0x9255f4; continue;
        }
        case 0x9255f4: {
          const amount = (edi + Math.imul(m.i32(mt() + 0xa0da0), 2)) | 0;
          ebx = F.i32(8);
          sideRun(amount);
          m.w32(p + 0x8c0, m.i32(p + 0x8c0) < 0 ? 0 : Math.min(m.i32(p + 0x8c0), m.i32(p + 0x78)));
          m.w32(p + 0x8c4, Mv.paceA(m, p));
          if (m.i32(p + 0x8f4) !== 0x19d) {
            m.w32(p + 0x8d8, ebx !== 0 ? 0x1400 : 4);
            m.w32(p + 0x8cc, 0x19d);
            return 0;
          }
          m.w32(p + 0x8d8, m.i32(p + 0x900));
          m.w32(p + 0x8cc, 0x19d);
          return 0;
        }
        case 0x9256ab:
          ebp = F.i32(8);
          at = 0x9256af; continue;
        case 0x9256af: {
          const a = m.i32(p + 0x8f4);
          m.w32(p + 0x8d0, m.i32(mt() + 0xb0));
          if (a !== 0x19d) { at = 0x925702; continue; }
          if (ebp > 1) { at = 0x925702; continue; }
          ebp = 1;
          F.w32(8, ebp);
          at = 0x9256d8; continue;
        }
        case 0x9256d8: {
          if (F.i32(0x28) >= 0x14) { at = 0x92572d; continue; }
          m.w32(p + 0x8bc, F.i32(0x2c));
          m.w32(p + 0x8c0, F.i32(0x24));
          m.w32(p + 0x8cc, 0x190);
          at = 0x9258b7; continue;
        }
        case 0x925702: {
          if (ebp !== 0) { at = 0x9256d8; continue; }
          if (F.i32(0x28) > 0x96) { at = 0x9256d8; continue; }
          ecx = F.i32(0x24);
          m.w32(p + 0x8bc, F.i32(0x2c));
          m.w32(p + 0x8cc, 0x190);
          at = 0x9258b1; continue;
        }
        case 0x92572d: {
          edi = Math.imul(edi, 3);
          eax = Math.imul(edi < 0x5a ? edi : 0x5a, ebx);
          const v = div(eax, 100);
          if (F.u8(3) !== 0) ebx = v > 0x32 ? v : 0x32;
          else ebx = v > 0x5a ? v : 0x5a;
          at = 0x925782; continue;
        }
        case 0x925782: {
          F.w32(4, F.i32(0x34));
          const a = backAngle();
          edi = hdFull(m, F.i32(4), a);
          if (i16(edi) === 0) { at = 0x925830; continue; }
          ebp = A.toGoal(m, p, true);
          if (ebp < 0x3c) edi = div(Math.imul(i16(edi), ebp), 60);
          at = 0x9257e7; continue;
        }
        case 0x9257e7: {
          const e = i16(edi);
          if (F.i32(8) !== 0) eax = (0xc8 - Math.imul(e, e)) | 0;
          else eax = Math.imul((0x28 - e) | 0, 5);
          if (eax <= 0) eax = 0;
          m.w32(TEMP_B, eax);
          ecx = ebp > eax ? ebp : eax;
          if (ebx >= ecx) ebx = ebp > eax ? ebp : eax;
          at = 0x925830; continue;
        }
        case 0x925830: {
          const amount = (ebx + Math.imul(m.i32(mt() + 0xa0da0), 2)) | 0;
          const y = sideRun(amount);
          ebp = F.i32(8);
          m.w32(p + 0x8cc, 0x19d);
          ecx = y;
          at = 0x9258b1; continue;
        }
        case 0x9258b1:
          m.w32(p + 0x8c0, ecx);
          at = 0x9258b7; continue;
        case 0x9258b7: {
          m.w32(p + 0x8c4, GT.halfPaces(m, p));
          if (m.i32(p + 0x8f4) === 0x19d) {
            m.w32(p + 0x8d8, m.i32(p + 0x900));
            return 0;
          }
          m.w32(p + 0x8d8, ebp !== 0 ? 0x1400 : 4);
          return 0;
        }
        // The ball in play and nobody on it: go for it himself (0x190) when
        // he is the man nearest it (008f7250) and nobody else is set to.
        case 0x9258ff: {
          ebx = mt();
          if (!((m.u32(ebx + 0x6c8) >>> 17) & 1)) { at = 0x92288b; continue; }
          eax = m.u32(p + 0xac4);
          ecx = m.i32(p + 0x64);
          if (eax !== 0) {
            edx = m.i32(eax + 0x64);
            if (edx < ((ecx - 0xa) | 0)) {
              const a = m.i32(p + 0x8f4);
              if (a !== 0x1c4 && a !== 0x19e && a !== 0x19f && a !== 0x190 && a !== 0x191) { at = 0x92288b; continue; }
              if (edx <= 0x3c) { at = 0x92288b; continue; }
            }
          }
          if (ecx > 0x12c) { at = 0x92288b; continue; }
          if (ecx < 0x14) { at = 0x92288b; continue; }
          edi = m.u32(ebx + 0x68);
          if (Q.ballFlag3f20(m, edi) & 0xff) {
            const h = m.i16(edi + 0x3eec);
            if (m.u8(p + 0x5b) !== 0) {
              if (!(h >= 0x5b && h <= 0x10d)) { at = 0x92288b; continue; }
            } else if (h >= 0x5a && h <= 0x10e) { at = 0x92288b; continue; }
          }
          at = 0x9259ca; continue;
        }
        case 0x9259ca: {
          eax = m.u32(ebx + 0x68);
          if (Mv.distanceTo(m, p, m.i32(eax + 0x3c), m.i32(eax + 0x40), 1) >= 0x12c) { at = 0x92288b; continue; }
          eax = mt();
          ecx = m.u32(eax + 0x42408);
          if (ecx !== 0) {
            if (m.i32(eax + 0x1ec) !== -1) { at = 0x92288b; continue; }
            if (m.i32(p + 0x64) >= m.i32(ecx + 0x64) && ((m.i32(ecx + 0x34) - 2) | 0) <= -1) { at = 0x92288b; continue; }
          }
          ecx = m.u32(eax + 0x423dc);
          if (ecx !== 0) {
            const t = m.i32(eax + 0x423e0);
            if (t !== -1 && ((m.i32(ecx + 0x34) - 2) | 0) <= t) { at = 0x92288b; continue; }
          }
          if (!(BN.nearestToBall(m, p) & 0xff)) { at = 0x92288b; continue; }
          eax = mt();
          ecx = m.i32(m.u32(eax + 0x68) + 0x10);
          if (ecx > -1 && ecx <= m.i32(eax + 0xd0)) {
            ecx = (ecx - 1) | 0;
            edx = (m.i32(eax + 0xb0) + 1) | 0;
            if (!(ecx > edx)) ecx = edx;
          } else {
            ecx = (m.i32(eax + 0xb0) + 1) | 0;
            edx = m.i32(eax + 0xd0);
            if (edx > ecx) ecx = edx;
          }
          const far = !(m.i32(m.u32(eax + 0x68) + 0x10) > -1 && m.i32(m.u32(eax + 0x68) + 0x10) <= m.i32(eax + 0xd0));
          m.w32(p + 0x8d0, ecx);
          B.pointAt(fm, m.u32(eax + 0x68), ecx, { x: (p + 0x8bc) >>> 0, y: (p + 0x8c0) >>> 0, h: fa(0x38), tag: fa(0x1c) });
          const bx = m.i32(p + 0x8bc), by = m.i32(p + 0x8c0);
          const h = KP.headingToFull(m, p, bx, by);
          F.w32(4, h);
          F.w32(0x34, h);
          F.w32(0x28, by);
          if (!far) {
            if (F.i32(0x38) >= 0xf) { at = 0x925bf4; continue; }
            if (P.mayAttackBox(m, p, bx, by) & 0xff) { at = 0x925bf4; continue; }
          }
          feetStep(bx);
          at = 0x925bf4; continue;
        }
        case 0x925bf4: {
          m.w32(p + 0x8c4, Mv.paceA(m, p));
          eax = mt();
          if (F.i32(0x10) !== 0 && F.i32(8) !== 0 && F.i32(0x30) !== 0 &&
              m.i32(m.u32(eax + 0x68) + 0x10) === -1 && m.u32(eax + 0x42408) !== 0 && m.i32(eax + 0x1ec) > -1) {
            const t = L4C.arrivalTick(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0), m.i32(p + 0x8c4), 0);
            if (t > ((m.i32(p + 0x8d0) + 1) | 0)) {
              const g = mt();
              m.w32(p + 0x8d0, m.i32(m.u32(g + 0x68) + 8));
              m.w32(p + 0x8bc, m.i32(m.u32(g + 0x68) + 0x3c));
              m.w32(p + 0x8c0, m.i32(m.u32(g + 0x68) + 0x40));
              feetBack();
            }
          }
          m.w32(p + 0x8d8, 0x10);
          m.w32(p + 0x8cc, 0x190);
          return 0;
        }
        // Hold off towards the last man (+0x42408) from his goal-side spot.
        case 0x925d2b: {
          eax = mt();
          F.w32(4, KP.headingToFull(m, p, m.i32(m.u32(eax + 0x42408) + 0x48), m.i32(m.u32(eax + 0x42408) + 0x4c)));
          edi = m.i32(p + 0x80);
          m.w32(p + 0x8bc, (B.spinDriftX(m, F.i32(4), m.i32(mt() + 0xa0da0)) + edi) | 0);
          ecx = m.i32(mt() + 0xa0da0);
          at = 0x925ec0; continue;
        }
        // Where the ball will be (at the last man's tick, else 8 ticks on or
        // its own), halfway to his end line for a deep team (+0x570).
        case 0x925d75: {
          eax = mt();
          ecx = m.u32(eax + 0x42408);
          if (ecx !== 0 && m.i32(eax + 0x1ec) > -1) ecx = m.i32(eax + 0x1ec);
          else {
            ecx = (m.i32(eax + 0xb0) + 8) | 0;
            edx = m.i32(m.u32(eax + 0x68) + 0xc);
            if (edx > ecx) ecx = edx;
          }
          B.pointAt(fm, m.u32(eax + 0x68), ecx, { x: fa(0x2c), y: fa(0x24), h: fa(0xc), tag: fa(0x1c) });
          if (m.u8(m.u32(p + 0x70) + 0x570) !== 0) {
            const y = Mv.endYUnflipped(m, p);
            ecx = (div(y, 2) + div(F.i32(0x24), 2)) | 0;
            F.w32(0x24, ecx);
          } else ecx = F.i32(0x24);
          GT.targetWithSide(m, p, F.i32(0x2c), ecx, (p + 0x8bc) >>> 0, (p + 0x8c0) >>> 0, 0);
          at = 0x925f4b; continue;
        }
        // The ball not loose: towards the man he marks when he is far
        // forward, else towards the ball's spot (+0x6d0).
        case 0x925e11: {
          edi = m.u32(p + 0xac4);
          if (edi === 0) { at = 0x925ef2; continue; }
          if (!(A.farBox(m, edi, m.i32(edi + 0x48), m.i32(edi + 0x4c), 0xb4, 0xdc) & 0xff)) { at = 0x925ef2; continue; }
          if (m.u32(edi + 0x6c) === m.u32(p + 0x6c)) { at = 0x925ef2; continue; }
          {
            const qy = m.i32(edi + 0x3c), qx = m.i32(edi + 0x38);
            const y = Mv.endYUnflipped(m, p);
            if (B.distanceBetween(m.i32(p + 0x80), y, qx, qy) <= 0x78) { at = 0x925ef2; continue; }
          }
          eax = m.u32(p + 0xac4);
          if (F.i32(8) !== 0) {
            F.w32(0x34, -1);
            out = fa(0x34);
            y1 = m.i32(eax + 0x4c);
            x1 = m.i32(eax + 0x48);
            at = 0x92293f; continue;
          }
          F.w32(4, KP.headingToFull(m, p, m.i32(eax + 0x48), m.i32(eax + 0x4c)));
          edi = m.i32(p + 0x80);
          m.w32(p + 0x8bc, (B.spinDriftX(m, F.i32(4), m.i32(mt() + 0xa0da0)) + edi) | 0);
          ecx = m.i32(mt() + 0xa0da0);
          at = 0x925ec0; continue;
        }
        case 0x925ec0: {
          edi = B.spinDriftY(m, F.i32(4), ecx);
          eax = (Mv.behindEndY(m, p) + edi) | 0;
          m.w32(p + 0x8c0, eax);
          if (eax < 0) eax = 0;
          else if (eax > m.i32(p + 0x78)) eax = m.i32(p + 0x78);
          m.w32(p + 0x8c0, eax);
          at = 0x925f4b; continue;
        }
        case 0x925ef2: {
          eax = mt();
          GT.targetWithSide(m, p, m.i32(eax + 0x6d0), m.i32(eax + 0x6d4), (p + 0x8bc) >>> 0, (p + 0x8c0) >>> 0, 0);
          at = 0x925f4b; continue;
        }
        // Not in play: stand on his line, at the end the ball is nearer.
        case 0x925f1c: {
          m.w32(p + 0x8bc, m.i32(p + 0x80));
          m.w32(p + 0x8c0, m.i32(mt() + 0x6d4) > m.i32(p + 0x84) ? m.i32(p + 0x78) : 0);
          at = 0x925f4b; continue;
        }
        // The pace (+0x8d8) by how far he has to go; 0x192.
        case 0x925f4b: {
          m.w32(p + 0x8c4, Mv.paceA(m, p));
          eax = Mv.distanceTo(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0), 1);
          edx = F.i32(0x10);
          ebx = F.i32(8);
          let slow = false;
          if (!(eax > 0xc8)) {
            if (!(edx !== 0 && ebx !== 0) && ((edx + ebx) | 0) <= 5) slow = true;
            else {
              const q = m.u32(p + 0xac4);
              if (q !== 0 && m.u32(q + 0x6c) === m.u32(p + 0x6c) && eax <= 0x64) slow = true;
            }
          }
          if (!slow) {
            if (F.u8(2) !== 0 && edx !== 0) {
              const c = m.u8(m.u32(p + 0x70) + 0x570) !== 0 && ebx !== 0 ? 8 : 0xc;
              if (eax < Math.imul(c, 10)) slow = true;
              else m.w32(p + 0x8d8, eax >= 0xfa ? 0x410 : 0x1400);
            } else {
              const v = (m.i32(m.u32(mt() + 0x68) + 0x40) - m.i32(p + 0x8c0)) | 0;
              m.w32(DEBUG, v);
              const deep = () => m.u8(m.u32(p + 0x70) + 0x570) !== 0 && ebx !== 0;
              if ((v > 0 ? v : -v | 0) < 0x12c && eax > Math.imul(deep() ? 0xa : 0x14, 10)) m.w32(p + 0x8d8, 0x410);
              else if (ebx !== 0 && eax > 0x64) m.w32(p + 0x8d8, 0x1400);
              else slow = true;
            }
          }
          if (slow) m.w32(p + 0x8d8, 0x40);
          if (m.u8(p + 0xaa7) !== 0 && eax < 0x3c) m.w32(p + 0x8c4, Mv.paceB(m, p));
          m.w32(p + 0x8cc, 0x192);
          return 0;
        }
        default:
          return at;
      }
    }
  }

  const api = { giant, NotPorted, Frame };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMFourCGiant = api;
})(this);
