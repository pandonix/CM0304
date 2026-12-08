// 00933990 (4.1.0 009234a0) MATCH_PLAYER: the player on the ball decides
// what to do with it and, for a kick, plans it (P3-B, batch 4b root).
// Ported from cm0304.exe 4.1.5 (the target, plan D3) block by block; each
// block is compared with the original on its own (probe hooks,
// tools/match-oracle/groups_p3b.py), the whole function once its callees
// 00912020 and 00920200 are ported.
//
// The function is 42.5 KB with one 0xd4-byte frame. To keep blocks
// comparable with the original, the port keeps the locals in a byte image
// of that frame (`F`), addressed as the original addresses them from esp
// once its four registers are pushed (offset 0 = saved edi, 0x10 the
// lowest local, 0xd8 the argument). Blocks hand over the frame and the
// registers that stay live (named after them).
//
// Block map and status: see the P3-B hand-back; blocks not ported yet
// throw "not ported", which the shadow counts as uncovered.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const R = node ? require('./random.js') : root.CMRandom;
  const P = node ? require('./act-player.js') : root.CMActPlayer;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const B = node ? require('./ball.js') : root.CMBall;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const S = node ? require('./shared-leaves.js') : root.CMSharedLeaves;
  const Q = node ? require('./query.js') : root.CMQuery;
  const PE = node ? require('./person.js') : root.CMPerson;
  const G = node ? require('./geometry.js') : root.CMGeometry;
  const KH = node ? require('./kick-helpers.js') : root.CMKickHelpers;
  const PC = node ? require('./pass-choice.js') : root.CMPassChoice;
  const PO = node ? require('./pass-or-clear.js') : root.CMPassOrClear;
  const JC = node ? require('./challenge.js') : root.CMChallenge;
  const OC = node ? require('./open-cell.js') : root.CMOpenCell;
  const QC = node ? require('./cached.js') : root.CMCached;
  const AT = node ? require('./attributes.js') : root.CMAttributes;

  const DEBUG = 0x00ea5a8c;   // the original's abs() scratch global (4.1.0 00e907e4)
  const TEMP_A = 0x00dbf118;  // scratch globals the engine leaves draws in
  const TEMP_B = 0x00dbf11c;
  const FRONTIER = 0xffffffff;
  const RESUME = 0xfffffffe;
  const i8 = v => (v << 24) >> 24;
  const i16 = v => (v << 16) >> 16;
  const u16 = v => v & 0xffff;
  const div = (a, b) => {
    if ((b | 0) === 0) throw new RangeError('integer division by zero');
    if ((a | 0) === -0x80000000 && (b | 0) === -1) throw new RangeError('integer division overflow');
    return ((a | 0) / (b | 0)) | 0;
  };
  const roll = (m, p, n) => R.randLogged(m, p, n | 0);

  // The frame image. `seen` marks the bytes a block wrote (the block tests
  // compare exactly those with the original's stack).
  class Frame {
    constructor() { this.b = new DataView(new ArrayBuffer(0xdc)); this.seen = new Uint8Array(0xdc); }
    w32(o, v) { this.b.setInt32(o, v | 0, true); this.seen.fill(1, o, o + 4); }
    w8(o, v) { this.b.setUint8(o, v & 0xff); this.seen[o] = 1; }
    i32(o) { return this.b.getInt32(o, true); }
    w16(o, v) { this.b.setUint16(o, v & 0xffff, true); this.seen.fill(1, o, o + 2); }
    u8(o) { return this.b.getUint8(o); }
    i8(o) { return this.b.getInt8(o); }
    u16(o) { return this.b.getUint16(o, true); }
    i16(o) { return this.b.getInt16(o, true); }
    u32(o) { return this.b.getUint32(o, true); }
  }

  // 008d05d0 (P.angleTo) as the full eax the original leaves: the heading
  // in the low word, above it the high word of the y offset in tenths the
  // table was read with (0xffff when it is negative), or of y0 when the
  // points are the same. The frame keeps the whole dword.
  const tenths = v => div(v < 0 ? v - 5 : (v !== 0 ? v + 5 : 0), 10);
  function angleFull(m, x0, y0, x1, y1) {
    x0 |= 0; y0 |= 0; x1 |= 0; y1 |= 0;
    const h = PE.angleTo(m, x0, y0, x1, y1);
    if (x0 === x1 && y0 === y1) return ((y0 & 0xffff0000) | h) | 0;
    const dx = (x1 - x0) | 0, dy = (y1 - y0) | 0;
    let a = tenths(dx), b = tenths(dy);
    let scale = false;
    if (a === 0) {
      if (b !== 0 && x0 !== x1 && Math.abs(b) < 20) scale = true;
      if (!scale) {
        let sx = 0, sy = 0;
        while (b === 0) {
          sx = (sx + dx * 5) | 0;
          sy = (sy + dy * 5) | 0;
          a = tenths(sx);
          b = tenths(sy);
          if (a !== 0) break;
        }
      }
    } else if (b === 0 && y0 !== y1 && Math.abs(a) <= 19) scale = true;
    if (scale) b = tenths(Math.imul(dy, 5));
    return ((b & 0xffff0000) | h) | 0;
  }

  // Memory as callees see it: the frame at FBASE (callees that get the
  // address of a local), the rest the match memory.
  const FBASE = 0x0e200000;
  function frameMem(m, F) {
    const fm = Object.create(m);
    const own = (a, n) => { const o = ((a >>> 0) - FBASE) >>> 0; return o + n <= 0xdc ? o : -1; };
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

  // 008cd510 (S.headingToPerson) as the full eax: the heading, above it
  // the high word of q's y when q stands on the person (008c6410 then
  // returns +0x50 in ax over the y it was given).
  function headingFull(m, p, q) {
    const h = S.headingToPerson(m, p, q);
    const x = m.i32(q + 0x48), y = m.i32(q + 0x4c);
    if (x === m.i32(p + 0x48) && y === m.i32(p + 0x4c)) return ((y & 0xffff0000) | h) | 0;
    return h;
  }

  class NotPorted extends Error {
    constructor(at) { super(`00933990: block ${at.toString(16)} not ported`); this.at = at; }
  }

  // Block P0 (00933990-00933c3d): initial locals, draws on the player's
  // figures, the opponents' line player's distance from the attacked goal
  // line against a draw, the closing-down test, the "late" flag; the player
  // is marked busy (+0x8de 0xff, +0x944 the tick). A player held by a set
  // piece order (+0x9c4 & 0x780) until a later tick (+0x9c8) only waits
  // (+0x8cc 0xcc): returns true (done).
  function blockP0(m, p, F) {
    const mt = () => m.u32(p + 0x68);
    F.w32(0xb8, -1);
    F.w32(0xbc, -1);
    F.w32(0x18, 0);
    F.w32(0x58, -100);
    F.w32(0x60, -100);
    for (const o of [0x50, 0x4c, 0x24, 0x44, 0x68, 0x80]) F.w32(o, 0);
    F.w32(0xa8, 10000);
    F.w8(0x17, 0);
    F.w32(0x70, 10);
    F.w32(0x78, 0);
    F.w32(0x34, 0);
    F.w8(0x49, 0);
    F.w8(0x8f, 0);
    F.w32(0x10, 0);
    F.w32(0x2c, 0);
    F.w32(0x38, 0);
    F.w8(0x23, 0);
    F.w8(0x7f, 0);
    F.w32(0xb4, roll(m, p, m.i32(p + 0x348)));
    F.w32(0x54, roll(m, p, m.i32(p + 0xb90) + 5));
    F.w32(0x98, roll(m, p, m.i32(p + 0xbd0) + 2));
    roll(m, p, m.i32(p + 0xbe8) + 2);          // drawn and not used
    F.w32(0x40, roll(m, p, m.i32(p + 0xbec) + 2));
    F.w32(0xcc, roll(m, p, m.i32(p + 0xb8c) + 2));
    F.w32(0xd0, roll(m, p, m.i32(p + 0xba8) + 2));
    F.w32(0xc4, m.u16(mt() + 6) >= 0xd3 ? roll(m, p, m.i32(p + 0xbf4) + 2) : 0);
    const keep9bc = m.i32(p + 0x9bc);
    F.w8(0x5e, (m.u32(p + 0x9c4) & 0x2000) ? 1 : 0);
    const q = m.u32((mt() + 4 * (0x108fb - i8(m.u8(p + 0x74)))) >>> 0);
    F.w32(0xc8, keep9bc);
    F.w8(0x4b, 0);
    F.w8(0x22, 0);
    F.w8(0x5f, 0);
    F.w32(0x28, 0);
    if (q !== 0) {
      const gy = m.u8(p + 0x5b) ? m.i32(p + 0x78) : 0;
      const d = (m.i32(q + 0x4c) - gy) | 0;
      m.w32(DEBUG, d);
      const ad = d > 0 ? d : -d | 0;
      const r = R.randRangeLogged(m, p, (0x28 - m.i32(p + 0xba0)) | 0, 0x3c);
      F.w8(0x4a, ad > r ? 1 : 0);
    } else {
      F.w8(0x4a, 0);
    }
    F.w8(0x77, 0);
    F.w8(0x21, P.closesDown(m, p, 0));
    F.w8(0x3f, 0);
    F.w8(0x3e, 0);
    F.w8(0x96, 0);
    F.w8(0x97, 0);
    F.w32(0x84, 0x14);
    if (m.u8(mt() + 0x1f5) !== 0) F.w8(0x95, 1);
    else F.w8(0x95, m.i32(p + 0x948) > ((m.i32(mt() + 0xb0) - 8) | 0) ? 1 : 0);
    const r = roll(m, p, m.i32(p + 0xbd0) + 2);
    m.w8(p + 0x8de, 0xff);
    F.w32(0xc0, Math.imul((r + 12) | 0, 5));
    m.w32(p + 0x944, m.i32(mt() + 0xb0));
    if ((m.u32(p + 0x9c4) & 0x780) && m.i32(p + 0x9c8) > m.i32(mt() + 0xb0)) {
      m.w32(p + 0x8cc, 0xcc);
      m.w32(p + 0x9bc, keep9bc);
      return true;
    }
    return false;
  }

  // Block tests: with `probe` ({at, dump}) the port stops where block `at`
  // starts and writes the frame bytes it has set (0x10..0xd3) to dump +
  // offset and the live ebx to dump + 0xdc, as the generator does with the
  // original's stack (tools/match-oracle/groups_p3b.py). With at FRONTIER
  // it stops at the first label that is not ported yet, writes the frame
  // bytes the same way and the label to dump + 0xe0
  // (tools/match-oracle/groups_p3b2.py).
  function stop(m, F, probe, regs) {
    for (let o = 0x10; o < 0xd4; o++) if (F.seen[o]) m.w8((probe.dump + o) >>> 0, F.u8(o));
    m.w32((probe.dump + 0xdc) >>> 0, regs.ebx | 0);
  }
  function frontierStop(m, F, probe, at) {
    for (let o = 0x10; o < 0xd4; o++) if (F.seen[o]) m.w8((probe.dump + o) >>> 0, F.u8(o));
    m.w32((probe.dump + 0xe0) >>> 0, at);
  }

  // The whole function (thiscall, one argument).
  function kickPlan(m, p, arg, probe) {
    const F = new Frame();
    F.w32(0xd8, arg);
    if (probe && (probe.at >>> 0) === RESUME) return resumePlan(m, p, arg, probe);
    if (blockP0(m, p, F)) return;
    if (probe && probe.at === 0x933c3d) return stop(m, F, probe, { ebx: 0 });
    const front = probe && (probe.at >>> 0) === FRONTIER;
    const at = run(m, p, F);
    if (at === 0) return;
    if (front) return frontierStop(m, F, probe, at);
    throw new NotPorted(at);
  }

  // A resume probe (test harness only): enter at the label in dump+0xe0
  // with the frame (0x10..0xd3) and ebx, ebp, edi, eax, ecx from the dump,
  // skipping everything before; then run to the frontier.
  function resumePlan(m, p, arg, probe) {
    const F = new Frame();
    for (let o = 0x10; o < 0xd4; o++) F.b.setUint8(o, m.u8((probe.dump + o) >>> 0));
    F.b.setInt32(0xd8, arg | 0, true);
    const r = k => m.i32((probe.dump + 0xe4 + 4 * k) >>> 0);
    const at = run(m, p, F, m.u32((probe.dump + 0xe0) >>> 0), { ebx: r(0), ebp: r(1), edi: r(2), eax: r(3), ecx: r(4) });
    if (at === 0) return;
    return frontierStop(m, F, probe, at);
  }

  // The code after P0 as a loop over labels (original addresses); a label
  // without code is not ported yet: run returns it (0 when the function
  // returned).
  function run(m, p, F, start, regs) {
    const mt = () => m.u32(p + 0x68);
    const fl = () => m.u8(p + 0x5b) !== 0;
    const L = () => m.i32(p + 0x78);
    const side = () => A.sidePlayer(m, p);
    const ver = () => m.u16(mt() + 6);
    const absd = v => { m.w32(DEBUG, v | 0); return v > 0 ? v | 0 : -v | 0; };
    let ebx = 0, ebp = 0, edi = 0, eax = 0, ecx = 0;
    if (regs) ({ ebx, ebp, edi, eax, ecx } = regs);
    const fm = frameMem(m, F);
    // The order to hold the ball up: towards (+0x80, y) at the pace
    // 008c6370 gives, kept 0x30 ticks from MATCH+0x423d8.
    const holdTail = y => {
      m.w32(p + 0x8c0, y);
      m.w32(p + 0x8c4, Mv.paceC(m, p));
      m.w32(p + 0x8d8, 2);
      m.w32(p + 0x8cc, 1000);
      m.w32(p + 0x8d0, (m.i32(mt() + 0x423d8) + 0x30) | 0);
      m.w32(p + 0x8c8, 0xc8);
      return 0;
    };
    // The heading of a one-two (into F+0x18) from base heading h0 (also
    // in F+0x18): towards the wide team-mate +0xac8, turned by his pace edge
    // over the player (ebx, 16-bit with the instruction or the pressure)
    // to the side his position and the footedness favour; edi gets +-30.
    const oneTwoAngle = h0 => {
      edi = 0x1e;
      let q;
      if (m.u16(mt() + 6) >= 0xd2) {
        ebp = A.roll(m, p, 0xbf4, 2);
        F.w32(0xc4, ebp);
        ebx = A.rollBa0(m, p);
        const wide = !(i8(A.pressureField(m, p, 0x8b8, true)) >= 2 && ebx <= ebp) &&
          (F.i32(0x40) > 0x14 || KH.instrHigh80(m, p) !== 0);
        q = m.u32(p + 0xac8);           // read again: the pressure above may move it
        if (wide) ebx = (Math.imul(u16(m.u16(q + 0x348) - m.u16(p + 0x348)), 2) + 0x4b) | 0;
        else ebx = (div(Math.imul((m.i32(q + 0x348) - m.i32(p + 0x348)) | 0, 3), 2) + 0x5a) | 0;
      } else {
        q = m.u32(p + 0xac8);
        ebx = (div(Math.imul((m.i32(q + 0x348) - m.i32(p + 0x348)) | 0, 3), 2) + 0x5a) | 0;
      }
      let e = (S.headingToPerson(m, p, q) - h0) | 0;
      if (i16(e) < -0xb4) e = (e + 0x168) | 0;
      else if (i16(e) > 0xb4) e = (e - 0x168) | 0;
      const q2 = m.u32(p + 0xac8);
      const dx = fl() ? u16(m.u16(q2 + 0x48) - m.u16(p + 0x48)) : u16(m.u16(p + 0x48) - m.u16(q2 + 0x48));
      ebp = m.i32(p + 0xc4c);
      if (i16(e + dx) > ((m.i32(p + 0xc50) - ebp) | 0)) { ebx = -ebx | 0; edi = -0x1e; }
      let h = (headingFull(m, p, m.u32(p + 0xac8)) + ebx) | 0;
      F.w32(0x18, h);
      if (i16(h) > 0x167) { h = (h - 0x168) | 0; F.w32(0x18, h); }
      if (i16(h) < 0) { h = (h + 0x168) | 0; F.w32(0x18, h); }
    };
    // The "alone" argument of 009093f0: a forward with room (F+0x21, not
    // in his own end, 008cd600) or a drive figure v over the draw in TEMP_A.
    const fastRun = v => {
      if (F.u8(0x21) !== 0 && !(A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) && (QC.hasFlag60(m, p) & 0xffff)) return 1;
      return v > m.i32(TEMP_A) ? 1 : 0;
    };
    // The tail of a one-two, after oneTwoAngle: with pace to spare (F+0x40
    // > 5) the ball into the mate's path (narrowed by bisecting towards
    // F+0x18 while he faces it), else the plain pass point F+0x38/F+0x88;
    // either needs sight (or a nerve roll), the pitch and 009093f0 to
    // fail. x and y go to ebx/ebp, or ebp/ebx when swap.
    const oneTwoTail = (failAt, swap) => {
      const r = oneTwoBody(failAt, swap);
      if (swap) { const t = ebx; ebx = ebp; ebp = t; }
      return r;
    };
    const oneTwoBody = (failAt, swap) => {
      if (F.i32(0x40) > 5) {
        edi = (edi + S.headingToPerson(m, p, m.u32(p + 0xac8))) | 0;
        if (i16(edi) > 0x167) edi = (edi - 0x168) | 0;
        if (i16(edi) < 0) edi = (edi + 0x168) | 0;
        ebx = (B.spinDriftX(m, edi, 0x4b) + m.i32(p + 0x48)) | 0;
        ebp = (B.spinDriftY(m, edi, 0x4b) + m.i32(p + 0x4c)) | 0;
        if (i16(B.headingDifference(m, edi, F.i32(0x18))) > 0xa) {
          for (;;) {
            const qq = m.u32(p + 0xac8);
            let x, y;
            if (m.u16(mt() + 6) >= 0xd2) { x = ebx; y = ebp; } else { x = F.i32(0x38); y = F.i32(0x88); }
            if (!(A.facing(m, qq, x, y, 0xb4, 0) & 0xff)) break;
            edi = Q.bisect(m, edi, F.i32(0x18), 0);
            ebx = (B.spinDriftX(m, edi, 0x4b) + m.i32(p + 0x48)) | 0;
            ebp = (B.spinDriftY(m, edi, 0x4b) + m.i32(p + 0x4c)) | 0;
            if (!(i16(B.headingDifference(m, edi, F.i32(0x18))) > 0xa)) break;
          }
        }
        let ok = true;
        if (!(A.canSee(m, p, ebx, ebp, 0) & 0xff)) {
          m.w32(TEMP_A, R.randLogged(m, p, (0x14 - m.i32(p + 0xc54)) | 0));
          if (i8(KH.rollByte818(m, p)) < m.i32(p + 0xc54)) ok = false;
        }
        if (ok && !(ebp > ((L() - 0x14) | 0)) && !(ebp < 0x14) && !(ebx > ((m.i32(p + 0x7c) - 0xa) | 0)) && !(ebx < 0xa)) {
          F.w32(0xa0, KH.driveFigure(m, p));
          const fast = fastRun(F.i32(0xa0));
          if (!(P.reachLanding(m, p, edi, m.u32(p + 0xac8), fast, 0x3c) & 0xff)) {
            const qq = m.u32(p + 0xac8);
            const v = F.i32(0xb0);
            F.w8(0x49, 1);
            m.w8(p + 0x8de, m.u8(qq + 0x830));
            F.w32(0x10, v);
            if (!(v > 0x1f4)) F.w32(0x10, 0x1f4);
            F.w32(0x50, ebx);
            F.w32(0x4c, ebp);
            return 0x935af4;
          }
        }
      }
      {
        let ok = true;
        if (!(A.canSee(m, p, F.i32(0x38), F.i32(0x88), 0) & 0xff)) {
          const c = m.i32(p + 0xc54);
          if (swap) ebp = c; else ebx = c;
          m.w32(TEMP_A, R.randLogged(m, p, (0x14 - c) | 0));
          if (i8(KH.rollByte818(m, p)) < m.i32(p + 0xc54)) ok = false;
        }
        if (ok) {
          const y = F.i32(0x88), x = F.i32(0x38);
          if (!(y > ((L() - 0x14) | 0)) && !(y < 0x14) && !(x > ((m.i32(p + 0x7c) - 0xa) | 0)) && !(x < 0xa)) {
            edi = KH.driveFigure(m, p);
            const fast = fastRun(edi);
            if (!(P.reachLanding(m, p, F.i32(0x18), m.u32(p + 0xac8), fast, 0x3c) & 0xff)) return 0x935ab0;
          }
        }
      }
      return failAt;
    };
    let at = start || 0x933c3d;
    for (;;) {
      switch (at) {
        // Block P1 (00933c3d-0093465d): the keeper's clearance check, the
        // ball's distance and angle to the goal, the "late" pressure from
        // +0x8b0, the event when the ball is played into the box late, the
        // +0x9bc error draw, a ball near the touch or goal lines (+0x1000),
        // the long-shot figure, then the kick record set up (+0x1a0 300..306)
        // and the hold-up of a player met by a team-mate's run (+0x1f8).
        case 0x933c3d: {
          P.keeperClears(m, p);
          F.w8(0x48, (m.u32(p + 0x9c4) & 0x200) ? 1 : 0);
          {
            const g = mt();
            ebp = B.distanceBetween(m.i32(g + 0x6d0), m.i32(g + 0x6d4), m.i32(p + 0x80), fl() ? L() : 0);
          }
          F.w32(0xb0, ebp);
          F.w32(0x30, ebp);
          {
            const g = mt();
            edi = angleFull(m, m.i32(g + 0x6d0), m.i32(g + 0x6d4), m.i32(p + 0x80), fl() ? L() : 0);
          }
          {
            const g = mt();
            const q = m.u32((g + 4 * (0x108fb - m.i8(p + 0x74))) >>> 0);
            const qy = m.i32(q + 0x4c), qx = m.i32(q + 0x48);
            F.w32(0x9c, edi);
            const a = angleFull(m, m.i32(g + 0x6d0), m.i32(g + 0x6d4), qx, qy);
            F.w32(0xa4, a);
            const hd = u16(B.headingDifference(m, edi, a));
            F.w32(0x6c, hd);
            if (ebp < 0x12c) {
              const half = div(i16(hd), 2);
              const g2 = mt();
              const q2 = m.u32((g2 + 4 * (0x108fb - m.i8(p + 0x74))) >>> 0);
              let near;
              if (fl()) near = !(m.i32(q2 + 0x4c) > ((half + m.i32(p + 0x4c)) | 0));
              else near = !(m.i32(q2 + 0x4c) < ((m.i32(p + 0x4c) - half) | 0));
              if (near) {
                if (m.u16(g2 + 6) < 0xd2) F.w8(0x23, 1);
                else {
                  const t = A.toGoal(m, side(), true);
                  F.w8(0x23, 0);
                  if (ebp < ((t + 0x14) | 0)) F.w8(0x23, 1);
                }
              }
              ebx = 0;
            }
          }
          {
            const hd2 = u16(B.headingDifference(m, edi, fl() ? 0 : 0xb4));
            const c = ebp < 0x78 ? (0xa0 - ebp) | 0 : 0x28;
            const e = (hd2 - c) | 0;
            F.w32(0x90, e);
            if (i16(e) > i16(ebx)) {
              ebx = (ebp + Math.imul(i16(e), 4)) | 0;
              F.w32(0x30, ebx);
              if ((F.u8(0x23) !== 0 || m.u8(p + 0x9c1) !== 0) && i16(e) < ((0x58 - i16(c)) | 0)) {
                const gy = fl() ? L() : 0;
                let g = mt();
                ebp = B.distanceBetween(m.i32(g + 0x6d0), m.i32(g + 0x6d4), Mv.goalSideFar(m, p), gy);
                const gy2 = fl() ? L() : 0;
                g = mt();
                const d2 = B.distanceBetween(m.i32(g + 0x6d0), m.i32(g + 0x6d4), Mv.goalSideNear(m, p), gy2);
                const mn = ebp < d2 ? ebp : d2;
                if (ebx >= ((mn + 0x3c) | 0)) F.w32(0x30, ((ebp < d2 ? ebp : d2) + 0x3c) | 0);
              }
            }
          }
          if (F.u8(0x48) !== 0) {
            ebp = 0;
            F.w32(0x1c, ebp);
          } else {
            if (m.u8(p + 0x9bb) === 0) Mv.pressure(m, p);
            const t882 = m.u8(p + 0x882) & 1;
            ebp = m.i32(p + 0x8b0);
            F.w32(0x1c, ebp);
            if (t882 &&
                (m.u16(mt() + 6) < 0xd7 || m.i32((A.pressureField(m, p, 0x8b4, false) + 0x64) >>> 0) < 0xc8) &&
                ((S.ownBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c)) & 0xff) ||
                 m.i32((A.pressureField(m, p, 0x8b4, false) + 0x64) >>> 0) < 0x78) &&
                ebp <= 1) {
              ebp = 1;
              F.w32(0x1c, ebp);
            }
          }
          // The ball played into the box late: an event (0x2166), at most
          // every 80 ticks.
          if (m.i32(p + 0x94c) < ((m.i32(mt() + 0xb0) - 0x50) | 0) && !(Q.queryDF0(m, mt()) & 0xff)) {
            const far = () => A.farBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c), 0xb4, 0xdc) & 0xff;
            let fire;
            if (m.u8(p + 0x9c1) !== 0) fire = true;
            else if (ebp === 0 && far()) fire = true;
            else if (far() && side() !== 0 && m.i32(side() + 0x8f4) === 0x19d &&
                     A.toGoal(m, side(), true) > 0x28) fire = true;
            else if (!(A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) || ebp >= 0xa) fire = false;
            else if (m.i32(p + 0x948) > ((m.i32(mt() + 0xb0) - 8) | 0)) fire = true;
            else fire = F.i16(0x6c) > 0x2d;
            if (fire) {
              m.w32(p + 0x94c, m.i32(mt() + 0xb0));
              A.queueEvent(m, mt(), 0x2166, m.u32(p + 0x6c), 0);
            }
          }
          if ((m.u32(p + 0x9c4) & 0xfc0) === 0) {
            m.w32(TEMP_A, R.randLogged(m, p, (m.i32(p + 0xbd0) + 2) | 0));
            const r = R.randLogged(m, p, (m.i32(p + 0xbd0) + 2) | 0);
            const v = (Math.imul(r, m.i32(TEMP_A)) + div(m.i32(p + 0x9bc), 2) - ebp) | 0;
            m.w32(p + 0x9bc, v);
            edi = m.i32(mt() + 0xa0d90);
            if (v > edi) m.w32(p + 0x9bc, (div(v, 10) + edi) | 0);
          }
          ebx = 0x1000;
          if (m.u8(p + 0x8ad) === 0 && m.u8(p + 0x8af) === 0 &&
              R.randLogged(m, p, (m.i32(p + 0xbd0) + 2) | 0) !== 0) {
            // The ball near a touch or goal line and the player facing out.
            edi = mt();
            const x = m.i32(edi + 0x6d0);
            const h = () => m.i16(p + 0x50);
            let hit = false;
            if (x < 0xa && h() >= 0xd2 && h() <= 0x14a) {
              F.w8(0x3e, 1);
              hit = x < 5;
            } else if (x > ((m.i32(p + 0x7c) - 0xa) | 0) && h() >= 0x1e && h() <= 0x96) {
              F.w8(0x3e, 1);
              hit = x > ((m.i32(p + 0x7c) - 5) | 0);
            } else {
              const y = m.i32(edi + 0x6d4);
              if (y < 0xa && h() >= 0x78 && h() <= 0xf0) {
                F.w8(0x3e, 1);
                hit = y < 5;
              } else if (y > ((L() - 0xa) | 0) && !(h() >= 0x3d && h() <= 0x12b)) {
                F.w8(0x3e, 1);
                hit = y > ((L() - 5) | 0);
              }
            }
            if (hit && ((A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) || ebp !== 0)) {
              m.w32(p + 0x9c4, m.u32(p + 0x9c4) | ebx);
            }
          }
          {
            let beyond;
            if (m.u8(p + 0x9c0) !== 0) beyond = true;
            else if (fl()) beyond = m.i32(p + 0x4c) > m.i32(m.u32(p + 0x70) + 0x578);
            else beyond = m.i32(p + 0x4c) < m.i32(m.u32(p + 0x70) + 0x578);
            if (!beyond) {
              if (A.winningBall(m, p) & 0xff) {
                const a = div(m.i32(p + 0xbec), 2);
                if (!(F.i32(0x40) > (a > 5 ? a : 5))) F.w32(0x40, a > 5 ? a : 5);
              }
            } else {
              const a = div(m.i32(p + 0xbec), 2);
              if (!(F.i32(0x40) > (a > 5 ? a : 5))) {
                F.w32(0x40, a);
                if (!(a > 5)) F.w32(0x40, 5);
              }
              if (R.randLogged(m, p, (m.i32(p + 0xbd0) + 2) | 0) !== 0) F.w32(0x1c, div(ebp, 2));
            }
          }
          if (F.u8(0xd8) !== 0) { at = 0x9393a4; continue; }
          if (m.u32(p + 0x9c4) & 0x4000) {
            if (m.i32(p + 0x988) > ((m.i32(mt() + 0xb0) - 2) | 0)) { at = 0x93df88; continue; }
            m.w32(p + 0x9c4, 1);
          }
          if (m.u16(mt() + 6) >= 0xdc) {
            m.w32(mt() + 0x1a0, m.u8(p + 0x8af) ? 0x132 : 0x12c);
          } else {
            const k = m.u8(p + 0x8af) ? 0x132 : (R.randLogged(m, p, 2) !== 0 ? 0x12d : 0x12c);
            m.w32(mt() + 0x1a0, k);
          }
          m.w8(mt() + 0x1c4, 0);
          m.w8(mt() + 0x1d8, 0);
          if (m.u8(p + 0x9bb) === 0) Mv.pressure(m, p);
          m.w32(mt() + 0x1b8, m.i32(p + 0x8b0));
          m.w32(mt() + 0x1dc, p);
          m.w8(mt() + 0x189, 0);
          m.w8(mt() + 0x198, 0);
          if (m.u32(mt() + 0x1f8) === 0) { at = 0x93465d; continue; }
          if (!(m.u8(p + 0x9c4) & 1)) { at = 0x934841; continue; }
          // A team-mate (+0x1f8) runs onto the ball: the player may hold it
          // up at the touch line (kind 0x7b) instead.
          const w0 = (R.randLogged(m, p, 0xd2) + 0x96) | 0;
          m.w32(TEMP_B, w0);
          if (absd((m.i32(p + 0x4c) - (fl() ? 0 : L())) | 0) < 0x28) { at = 0x93465d; continue; }
          let w = w0;
          if (F.i32(0x30) < 0xfa || m.u8(p + 0x9c1) !== 0) {
            if (m.u32(m.u32(mt() + 0x1f8) + 0x6c) === m.u32(p + 0x6c)) {
              if (A.facing(m, p, m.i32(p + 0x80), Mv.endYFlipped(m, p), 0x5a, 0) & 0xff) { at = 0x93465d; continue; }
              w = m.i32(TEMP_B);
            }
          }
          {
            const q = m.u32(mt() + 0x1f8);
            if (!(A.facing(m, p, m.i32(q + 0x48), m.i32(q + 0x4c), w, 0) & 0xff)) { at = 0x93465d; continue; }
          }
          ebp = m.u32(mt() + 0x1f8);
          {
            const f = m.u16(ebp + 0x882) & 1;
            F.w16(0x88, f);
            edi = m.i32(p + 0xc38);
            F.w32(0xa0, edi);
            if (f || m.u8(p + 0x8ad) !== 0) edi = Math.imul(edi, 0x2710);
          }
          if (ebp === side()) edi = (edi + 0x7d0) | 0;
          else if (m.u8(p + 0x9c0) !== 0) edi = (edi - 0xbb8) | 0;
          else if (m.u8(p + 0x9c1) !== 0 || (A.farBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c), 0xb4, 0xdc) & 0xff) ||
                   ((A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) && (A.winningBall(m, p) & 0xff))) {
            edi = (edi - 0x7d0) | 0;
          } else if (m.u32(ebp + 0x6c) === m.u32(p + 0x6c)) edi = (edi + 0x7d0) | 0;
          {
            const k = m.i8(ebp + 0x8a7);
            if (k === 1) {
              if (m.u32(ebp + 0x6c) === m.u32(p + 0x6c) && A.toGoal(m, p, false) > 0xc8) edi = (edi + 0x320) | 0;
              else edi = (edi + Math.imul((m.i32(p + 0xc38) + 0x19) | 0, 20)) | 0;
            } else if (k > 1 && k <= 4) {
              ebx = m.u32(ebp + 0x6c);
              if (ebx === m.u32(p + 0x70) && (F.u16(0x88) !== 0 || (A.flag882Any(m, ebp, 0xf) & 0xffff))) {
                edi = (edi + Math.imul(F.i32(0xa0), 0x32)) | 0;
              } else if (ebx === m.u32(p + 0x6c) && A.toGoal(m, p, false) > 0xc8) edi = (edi + 0xc8) | 0;
            } else {
              edi = (edi - 0x96) | 0;
              let chk;
              if (A.facing(m, p, m.i32(ebp + 0x48), m.i32(ebp + 0x4c), 0x64, 0) & 0xff) {
                chk = A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) & 0xff;
              } else if (A.nearFarEnd(m, p, m.i32(p + 0x4c), 0x1c2) & 0xff) chk = 1;
              else chk = A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) & 0xff;
              if (chk && m.u32(mt() + 0x1f8) !== side()) edi = -10000;
            }
          }
          {
            const g = mt();
            const q = m.u32(g + 0x1f8);
            const v = Math.imul((m.i32(q + 0x9c8) - m.i32(g + 0xb0) + 0xc8) | 0, 5);
            m.w32(TEMP_A, R.randLogged(m, p, v));
            if (!(R.randLogged(m, p, edi) > m.i32(TEMP_A))) { at = 0x93465d; continue; }
          }
          m.w32(mt() + 0x184, R.randRangeLogged(m, p, -2, 2));
          m.w32(mt() + 0x168, R.randLogged(m, p, 0x14));
          m.w32(mt() + 0x160, m.i32(p + 0x48) > m.i32(p + 0x80) ? m.i32(p + 0x7c) : 0);
          m.w32(mt() + 0x164, m.i32(p + 0x4c));
          {
            const g = mt();
            let y = m.i32(g + 0x164);
            if (y < 0x64) y = 0x64;
            else if (y > ((L() - 0x64) | 0)) y = (L() - 0x64) | 0;
            m.w32(g + 0x164, y);
          }
          {
            const g = mt();
            m.w32(mt() + 0x16c, Mv.distanceTo(m, p, m.i32(g + 0x160), m.i32(g + 0x164), 1));
          }
          m.w32(mt() + 0x17c, 5);
          m.w32(mt() + 0x194, 0);
          m.w8(mt() + 0x189, 0);
          m.w32(mt() + 0x19c, p);
          m.w8(mt() + 0x198, 0);
          m.w32(mt() + 0x18c, 1000);
          m.w32(mt() + 0x180, 0x12c);
          m.w32(mt() + 0x190, 0);
          m.w8(mt() + 0x188, 0);
          m.w32(mt() + 0x15c, 0x7b);
          m.w32(p + 0x8c8, 1000);
          m.w32(p + 0x8cc, 0x7b);
          return 0;
        }
        // 0093465d-009348cf: a player whose team-mate is on a run (+0x9c4
        // bit 0, +0x882 bit 0) may hold the ball up (order 1000 towards
        // a point short of the goal line, kept 0x30 ticks) instead of
        // kicking; then the box and the long-run tests, and with +0x9c4
        // 0x1000 far from goal a pass or a clearance (00920200).
        case 0x93465d: {
          if (!(m.u8(p + 0x9c4) & 1) || !(m.u8(p + 0x882) & 1)) { at = 0x934841; continue; }
          edi = mt();
          if (!(KH.holderFlag8ad(m, edi) & 0xff)) { at = 0x934841; continue; }
          if (!(((m.i32(edi + 0x423d8) + 0x30) | 0) > m.i32(edi + 0xb0))) { F.w8(0x77, 1); at = 0x934841; continue; }
          F.w8(0x5f, 1);
          if (m.u8(m.u32(p + 0x6c) + 0x570) !== 0) { at = 0x934841; continue; }
          const r = R.randLogged(m, p, 0x14);
          const c = F.i32(0x1c);
          let zero;
          if (c > r) {
            m.w32(p + 0x8bc, m.i32(p + 0x80));
            zero = c === 0;
          } else {
            m.w32(TEMP_A, R.randLogged(m, p, 5));
            let held = KH.matesNear(m, p, m.i32(p + 0x48), m.i32(p + 0x4c)) > m.i32(TEMP_A);
            if (!held) {
              const y = m.i32((A.pressureField(m, p, 0x8b4, false) + 0x4c) >>> 0);
              const x = m.i32((A.pressureField(m, p, 0x8b4, false) + 0x48) >>> 0);
              const d = B.distanceBetween(m.i32(p + 0x48), m.i32(p + 0x4c), x, y);
              edi = F.i32(0x54);
              held = d < 0x64 && edi !== 0;
            }
            if (held) {
              m.w32(p + 0x8bc, m.i32(p + 0x80));
              if (A.pressureField(m, p, 0x8b0, false) === 0 && m.i32(m.u32(m.u32(p + 0x6c) + 0x538) + 0x64) >= 0x32) {
                eax = fl() ? 0x96 : (L() - 0x96) | 0;
              } else {
                eax = fl() ? 0x3c : (L() - 0x3c) | 0;
              }
              return holdTail(eax);
            }
            if (R.randLogged(m, p, 3) === 0) { at = 0x934845; continue; }
            m.w32(p + 0x8bc, m.i32(p + 0x80));
            zero = A.pressureField(m, p, 0x8b0, false) === 0;
          }
          if (zero && m.i32(m.u32(m.u32(p + 0x6c) + 0x538) + 0x64) >= 0x32) {
            eax = fl() ? 0x96 : (L() - 0x96) | 0;
            at = 0x939ecb; continue;
          }
          if (fl()) { eax = 0x3c; at = 0x939ecb; continue; }
          at = 0x939ec5; continue;
        }
        case 0x934841:
          edi = F.i32(0x54);
          at = 0x934845; continue;
        case 0x934845: {
          if (!(m.u8(p + 0x882) & 1) && !(m.u32(p + 0x9c4) & 0x400) &&
              (G.inAttackedBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c)) & 0xff) &&
              m.u8(p + 0x8af) === 0 && edi !== 0 &&
              A.pressureField(m, p, 0x8b0, false) >= 0xa &&
              A.toGoal(m, p, true) < 0x64) { at = 0x93a7d0; continue; }
          if (!(m.u32(p + 0x9c4) & 0x1000) || !(A.toGoal(m, p, false) > 0x12c)) { at = 0x9348fa; continue; }
          if (m.u32(p + 0x9c4) & 0x8000) {
            PO.passOrClear(m, p, 1);
            return 0;
          }
          at = 0x9348cf; continue;
        }
        // 009348cf-00934acf: a pass if choose_pass finds one; a player short
        // of the +0x84 line goes on to 0093a7d0; with no long-shot cover a
        // player on a run past his target keeps running (order 0xc9).
        case 0x9348cf: {
          if (PC.choosePass(m, p, (mt() + 0x15c) >>> 0, 0) & 0xff) { at = 0x9393a4; continue; }
          if (A.shortOf84(m, p, m.i32(p + 0x4c)) & 0xff) { at = 0x93a7d0; continue; }
          edi = F.i32(0x54);
          at = 0x9348fa; continue;
        }
        case 0x9348fa: {
          ebp = F.i32(0x30);
          if (!((m.u32(mt() + 0x6c8) >>> 17) & 1) || m.u8(p + 0x8af) !== 0 || m.u8(p + 0x8ad) !== 0 ||
              F.u8(0x3e) !== 0) { at = 0x935c3f; continue; }
          if (Math.imul(m.i32(p + 0x54), m.i32(p + 0x9bc)) <= -50000 && ebp > 0x15e &&
              (P.reachLanding(m, p, 0xffffffff, 0, 0, 0x3c) & 0xff) && edi !== 0) { at = 0x935c3f; continue; }
          if ((m.u8(p + 0x882) & 1) && A.pressureField(m, p, 0x8b0, false) !== 0 && edi !== 0) { at = 0x935c3f; continue; }
          if (ebp < 0xc8 && m.u8(p + 0x9c0) === 0 &&
              Math.imul(m.i32(p + 0x350), m.i32(p + 0x348)) < F.i32(0x1c) && edi !== 0) { at = 0x935c3f; continue; }
          if (!(m.u32(p + 0x9c4) & 1) || (m.u32(p + 0x9c4) & 0x1000)) { at = 0x935c3f; continue; }
          {
            const k = m.i32(p + 0x8f4);
            if (k !== 0xc8 && k !== 0xc9) { at = 0x934acf; continue; }
          }
          if (F.u8(0x23) !== 0) { at = 0x934acf; continue; }
          if (!(m.i32((A.pressureField(m, p, 0x8b4, false) + 0x64) >>> 0) > 0x1e)) { at = 0x934acf; continue; }
          if (!(m.i32(p + 0x9bc) > 0) && (edi !== 0 || F.i32(0x1c) !== 0)) { at = 0x934acf; continue; }
          if (!(m.i32(p + 0x24) > ((m.i32(mt() + 0xb0) - 4) | 0))) { at = 0x934acf; continue; }
          if (Mv.target(fm, p, FBASE + 0xb8, FBASE + 0xbc) & 0xff) { at = 0x934acf; continue; }
          if (A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) { at = 0x934acf; continue; }
          if (A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) { at = 0x934acf; continue; }
          ebx = F.i32(0x40);
          if (F.i32(0x1c) >= ebx) { at = 0x934ad3; continue; }
          m.w32(p + 0x8bc, F.i32(0xb8));
          m.w32(p + 0x8c0, F.i32(0xbc));
          ebx = Math.imul((ebx - 0x14) | 0, 0xf);
          m.w32(p + 0x8c4, m.i32(p + 0x8ec));
          m.w32(p + 0x8d8, 0x10);
          m.w32(p + 0x8cc, 0xc9);
          m.w32(p + 0x8c8, (ebx + m.i32(p + 0x9bc)) | 0);
          return 0;
        }
        case 0x934acf:
          ebx = F.i32(0x40);
          at = 0x934ad3; continue;
        // 009393a4-009394b8: after a pass (or with the argument set) a
        // player on a run may hold up instead; with the team's flag
        // +0x570 set it is refreshed from the man difference.
        case 0x9393a4: {
          if (m.u8(p + 0x8af) !== 0 || F.i32(0x38) >= 0xbb8 || F.u8(0x5f) === 0 ||
              R.randLogged(m, p, Math.imul((Math.imul(F.i32(0x54), 5) + 0x32) | 0, 2)) === 0) { at = 0x9394b8; continue; }
          const c = F.i32(0x1c);
          m.w32(p + 0x8bc, m.i32(p + 0x80));
          if (c === 0 && m.i32(m.u32(m.u32(p + 0x6c) + 0x538) + 0x64) >= 0x32) eax = fl() ? 0x96 : (L() - 0x96) | 0;
          else eax = fl() ? 0x3c : (L() - 0x3c) | 0;
          m.w32(p + 0x8c0, eax);
          m.w32(p + 0x8c4, Mv.paceC(m, p));
          m.w32(p + 0x8d8, 2);
          m.w32(p + 0x8cc, 1000);
          m.w32(p + 0x8d0, (m.i32(mt() + 0x423d8) + 0x30) | 0);
          m.w32(p + 0x8c8, 0xc8);
          const t = m.u32(p + 0x6c);
          if (m.u8(t + 0x570) === 0) { at = 0x93df88; continue; }
          const v = A.manDifference(m, m.u32(t + 0x444));
          m.w8(m.u32(p + 0x6c) + 0x570, m.i32(m.u32(p + 0x70) + 0x574) > v ? 1 : 0);
          return 0;
        }
        case 0x939ec5:
          eax = (L() - 0x3c) | 0;
          return holdTail(eax);
        case 0x939ecb:
          return holdTail(eax);
        // 00934ad3-00935694: the dribble. The run's figure (F+0x10) from the
        // best open cell ahead (00909a90, flags in edi) or a fixed 3000 with
        // a short step towards the goal; then corrections by +0x9bc,
        // pressure, the box and the instructions. A wide team-mate (+0xac8)
        // may get a one-two: the ball played past the marker into his run
        // (F+0x49 set, order kept by 0093db..), else on to 00935694.
        case 0x934ad3: {
          if (ebp <= 0x96 || m.u8(p + 0x8ad) !== 0) { at = 0x935c3f; continue; }
          if (ebx === 0 && !(m.i32(p + 0x9bc) > 0) && F.i32(0x1c) >= 0x32 && m.u8(p + 0x9c1) === 0) { at = 0x935c3f; continue; }
          edi = 0;
          const far300 = () => A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) & 0xff;
          if (!far300() && m.u8(m.u32(p + 0x6c) + 0x570) === 0) {
            if (A.teamList(m, m.u32(p + 0x70), 1) === 0 ||
                m.i32(A.teamList(m, m.u32(p + 0x70), 1) + 0x64) > 0x64) edi = 0x80;
          }
          if (far300() || F.i32(0x1c) === 0) edi |= 3;
          else if (((A.shortOf84(m, p, m.i32(p + 0x4c)) & 0xff) && (P.notInOwnEndBox(m, p) & 0xff)) ||
                   m.u8(m.u32(p + 0x6c) + 0x570) !== 0) edi |= 2;
          m.w32(TEMP_A, R.randLogged(m, p, 0x14));
          if (i8(KH.rollByte818(m, p)) < m.i32(TEMP_A)) edi |= 1;
          {
            let f400;
            if (m.u8(p + 0x9c0) !== 0 && far300()) f400 = true;
            else if (m.u8(p + 0x9c1) !== 0 && ebp < 0xb4) f400 = true;
            else if (A.farBox(m, p, m.i32(p + 0x80), m.i32(mt() + 0x6d4), 0x3c, 100) & 0xff) f400 = true;
            else f400 = (KH.atCrossingPoint(m, p) & 0xff) !== 0 && F.i32(0xb0) < 0x12c;
            if (f400) edi |= 0x400;
          }
          if ((m.u16(mt() + 6) < 0xd1 || (A.managerInstruction(m, p, 0x40000, 0x400000) & 0xff)) &&
              m.u8(p + 0xb28) !== 0 && !(A.nearFarEnd(m, p, m.i32(p + 0x4c), 0x1c2) & 0xff)) edi &= ~2;
          if (OC.bestCell(fm, p, FBASE + 0x50, FBASE + 0x4c, FBASE + 0x10, edi, 0xffffffff, 0xffffffff) & 0xff) {
            edi = Math.imul(Math.imul((ebx + 1) | 0, F.i32(0x10)), 20);
            F.w32(0x10, edi);
            let c;
            if (A.roll(m, p, 0xbf4, 2) === 0) {
              c = R.randLogged(m, p, i8(A.pressureField(m, p, 0x8b8, true)));
            } else {
              m.w32(TEMP_A, R.randLogged(m, p, 0x14));
              if (!(A.rollBa0(m, p) > m.i32(TEMP_A)) || !(A.pastOf84(m, p, m.i32(p + 0x4c)) & 0xff)) {
                ebp = F.i32(0x50);
                at = 0x934f24; continue;
              }
              c = i8(A.pressureField(m, p, 0x8b8, true));
            }
            edi = (edi + div(Math.imul(Math.imul(ebx, ebx), ebx), (c + 3) | 0)) | 0;
            F.w32(0x10, edi);
            ebp = F.i32(0x50);
            at = 0x934f24; continue;
          }
          let short = false;
          if (m.u8(p + 0x9c1) === 0) {
            if (!(A.nearFarEnd(m, p, m.i32(p + 0x4c), 0x1c2) & 0xff)) short = true;
            else {
              const n = (far300() || KH.instrHigh80(m, p) !== 0) ? 0xa : 0x19;
              if (!(ebx > R.randLogged(m, p, n))) short = true;
            }
          }
          if (!short && !(absd((m.i32(p + 0x4c) - Mv.endYFlipped(m, p)) | 0) > 0x32)) short = true;
          if (short) {
            edi = F.i32(0x10);
            ebp = F.i32(0x50);
            at = 0x934f24; continue;
          }
          {
            const t = (0x14 - R.randLogged(m, p, m.i8(p + 0x818))) | 0;
            m.w32(TEMP_A, t);
            let step = false;
            if (ebp < 0xb4 && m.i32(p + 0xc54) < t &&
                (m.u8(p + 0x9c0) !== 0 || (m.u8(p + 0x9c1) !== 0 && F.i32(0x1c) < 0xa))) {
              const x = m.i32(p + 0x80);
              step = !(A.canSee(m, p, x, Mv.endYFlipped(m, p), 0) & 0xff);
            }
            if (step) {
              // A step aside (towards the stronger foot) and 20 on.
              const plus = (m.i32(p + 0xc50) === 0x14 && fl()) || (m.i32(p + 0xc4c) === 0x14 && !fl());
              ebp = plus ? (m.i32(p + 0x48) + 0x28) | 0 : (m.i32(p + 0x48) - 0x28) | 0;
              F.w32(0x50, ebp);
              eax = fl() ? (m.i32(p + 0x4c) + 0x14) | 0 : (m.i32(p + 0x4c) - 0x14) | 0;
            } else if (m.u16(mt() + 6) >= 0xda && m.u8(p + 0x9c0) !== 0) {
              const h = Mv.headingTo(m, p, m.i32(p + 0x80), Mv.endYFlipped(m, p));
              ebp = (B.spinDriftX(m, h, 0x1e) + m.i32(p + 0x48)) | 0;
              F.w32(0x50, ebp);
              const h2 = Mv.headingTo(m, p, m.i32(p + 0x80), Mv.endYFlipped(m, p));
              eax = (B.spinDriftY(m, h2, 0x1e) + m.i32(p + 0x4c)) | 0;
            } else {
              ebp = m.i32(p + 0x48);
              F.w32(0x50, ebp);
              eax = fl() ? (m.i32(p + 0x4c) + 0x3c) | 0 : (m.i32(p + 0x4c) - 0x3c) | 0;
            }
          }
          edi = 0xbb8;
          F.w32(0x4c, eax);
          F.w32(0x10, edi);
          if (A.roll(m, p, 0xbf4, 2) === 0) {
            const v = i8(A.pressureField(m, p, 0x8b8, true));
            m.w32(TEMP_B, v);
            const c = R.randLogged(m, p, v);
            m.w32(TEMP_A, c);
            edi = (div(Math.imul(Math.imul(ebx, ebx), ebx), (c + 3) | 0) + 0xbb8) | 0;
            F.w32(0x10, edi);
          } else {
            m.w32(TEMP_A, R.randLogged(m, p, 0x14));
            if (A.rollBa0(m, p) > m.i32(TEMP_A)) {
              const c = i8(A.pressureField(m, p, 0x8b8, true));
              edi = (div(Math.imul(Math.imul(ebx, ebx), ebx), (c + 3) | 0) + 0xbb8) | 0;
              F.w32(0x10, edi);
            }
          }
          at = 0x934f24; continue;
        }
        case 0x934f24: {
          F.w32(0xb0, edi);
          if (edi === 0) { at = 0x935c3f; continue; }
          const bl = m.u8(p + 0x9c1);
          if (bl === 0) {
            const q = m.u32(p + 0x890);
            if (q !== 0 && (A.flag882Any(m, q, 0xf) & 0xffff) && F.i32(0x54) !== 0 &&
                (A.pastOf84(m, p, F.i32(0x4c)) & 0xff)) {
              edi = (edi - 0x1388) | 0;
              F.w32(0x10, edi);
            }
            const v = m.i32(p + 0x9bc);
            if (v < 0) {
              edi = (edi + div(Math.imul(v, F.i32(0x1c)), 10)) | 0;
              F.w32(0x10, edi);
              if (!(A.pastOf84(m, p, m.i32(p + 0x4c)) & 0xff) && (A.flag882Any(m, p, 6) & 0xffff)) {
                ebp = (Math.imul(F.i32(0x54), 12) + 0xfa) | 0;
                edi = (edi - Math.imul(i8(A.pressureField(m, p, 0x8b8, true)), ebp)) | 0;
                F.w32(0x10, edi);
                if (!(m.i32((A.pressureField(m, p, 0x8b4, false) + 0x64) >>> 0) > 0x1e) &&
                    (A.nearOwnEnd(m, p, m.i32(p + 0x4c), 0x1c2) & 0xff)) {
                  edi = (edi + ((-500 - Math.imul(i8(A.pressureField(m, p, 0x8b8, true)), ebp)) | 0)) | 0;
                  F.w32(0x10, edi);
                }
              }
            } else {
              edi = (edi + div(Math.imul(v, F.i32(0x40)), 4)) | 0;
              F.w32(0x10, edi);
            }
          }
          if (JC.inAttackedBoxHere(m, p) & 0xff) {
            ebx = F.i32(0x1c);
            const a = (-200 - Math.imul(ebx, ebx)) | 0;
            edi = (a + edi + Math.imul(a, 4)) | 0;
            F.w32(0x10, edi);
            if (!(edi < 0xc8)) { edi = 0xc8; F.w32(0x10, edi); }
          } else if (m.u8(p + 0x9c1) === 0) {
            const a = div(F.i32(0x40), 2);
            const c = a < 1 ? 1 : a;
            ebx = F.i32(0x1c);
            edi = (edi - div(Math.imul(ebx, ebx), c)) | 0;
            F.w32(0x10, edi);
          } else ebx = F.i32(0x1c);
          if (!(A.pressureField(m, p, 0x8b9, true) & 0xff) && m.u32(p + 0x890) === 0 && F.u8(0x21) === 0) {
            const h = () => m.i16(p + 0x50);
            const cap = fl() ? (h() < 0x5b || h() > 0x10d) : (h() >= 0x5a && h() <= 0x10e);
            if (cap) {
              const c = Math.imul((F.i32(0xb4) + F.i32(0x40)) | 0, 0x64);
              if (!(edi > c)) { edi = c; F.w32(0x10, edi); }
            }
          }
          if ((A.pastOf84(m, p, m.i32(p + 0x4c)) & 0xff) && m.u32(p + 0x890) === 0 && m.u8(p + 0x9c1) === 0 &&
              A.roll(m, p, 0xbf4, 2) !== 0 && KH.instrHigh80(m, p) !== 0) {
            const c = (0x64 - Math.imul(ebx, 3)) | 0;
            edi = (edi + 0x3e8) | 0;
            if (!(edi > c)) edi = c;
            F.w32(0x10, edi);
          }
          {
            const ahead = fl() ? F.i32(0x4c) < m.i32(p + 0x4c) : F.i32(0x4c) > m.i32(p + 0x4c);
            let next = 0x93517b;
            if (ahead && (A.nearOwnEnd(m, p, m.i32(p + 0x4c), 0x1c2) & 0xff)) {
              if (ebx === 0) { edi = (edi - 0x7d0) | 0; F.w32(0x10, edi); next = 0x9351ae; } else next = 0x93517f;
            }
            if (next === 0x93517b && ebx === 0) next = 0x9351ae;
            if (next !== 0x9351ae) {
              if (!(A.nearFarEnd(m, p, m.i32(p + 0x4c), 0x1c2) & 0xff) && m.u8(m.u32(p + 0x6c) + 0x570) === 0) {
                const c = (Math.imul(F.i32(0x40), 0x96) + 0x1f4) | 0;
                if (!(edi < c)) F.w32(0x10, c);
              }
            }
          }
          m.w32(TEMP_A, A.rollBa0(m, p));
          if ((A.pressureField(m, p, 0x8b9, true) & 0xff) !== 1) { at = 0x935af4; continue; }
          if (F.u8(0x21) !== 0) {
            const sum = (F.i32(0xd0) + F.i32(0xcc) + F.i32(0x54)) | 0;
            if (sum !== 0 && !(m.i32(TEMP_A) > F.i32(0x54)) && KH.instrHigh80(m, p) === 0) { at = 0x935af4; continue; }
          }
          m.w32(TEMP_A, A.rollBa0(m, p));
          {
            const r = R.randLogged(m, p, 0x14);
            const keep = m.i32(TEMP_A) > r;
            m.w32(TEMP_B, r);
            if (!keep) {
              edi = m.i32(p + 0x80);
              const w = (div(Math.imul(F.i32(0x40), F.i32(0x40)), 2) + 0x5a) | 0;
              if (!(A.facing(m, p, edi, Mv.endYFlipped(m, p), w, 0) & 0xff)) { at = 0x935af4; continue; }
            }
          }
          // A one-two with the wide team-mate +0xac8.
          F.w32(0x18, fl() ? 0 : 0xb4);
          {
            const hd = i16(B.headingDifference(m, m.u16(p + 0x50), F.i32(0x18)));
            if (hd >= ((m.i32(p + 0x350) + m.i32(p + 0x344) + 0x1e) | 0)) { at = 0x935694; continue; }
          }
          oneTwoAngle(F.i32(0x18));
          F.w32(0x38, (B.spinDriftX(m, F.i32(0x18), 0x4b) + m.i32(p + 0x48)) | 0);
          F.w32(0x88, (B.spinDriftY(m, F.i32(0x18), 0x4b) + m.i32(p + 0x4c)) | 0);
          at = oneTwoTail(0x935694, false); continue;
        }
        // 00935694-00935ab0: the same one-two from the player's own
        // heading (no facing test first).
        case 0x935694: {
          F.w32(0x18, m.u16(p + 0x50));
          oneTwoAngle(F.i32(0x18));
          F.w32(0x38, (B.spinDriftX(m, F.i32(0x18), 0x4b) + m.i32(p + 0x48)) | 0);
          F.w32(0x88, (B.spinDriftY(m, F.i32(0x18), 0x4b) + m.i32(p + 0x4c)) | 0);
          at = oneTwoTail(0x935af4, true); continue;
        }
        case 0x935ab0: {
          m.w8(p + 0x8de, m.u8(m.u32(p + 0xac8) + 0x830));
          const v = F.i32(0xb0);
          F.w8(0x49, 1);
          F.w32(0x10, v);
          if (!(v > 0x1f4)) F.w32(0x10, 0x1f4);
          F.w32(0x50, F.i32(0x38));
          F.w32(0x4c, F.i32(0x88));
          at = 0x935af4; continue;
        }
        // 00935af4-00935c3f: when the ball is won and the player is not in
        // the far box, cap the figure by how far the target turns away from
        // the line forward (ebp) and from the goal (edi).
        case 0x935af4: {
          if (!(A.winningBall(m, p) & 0xff)) { at = 0x935c3f; continue; }
          if (A.farBox(m, p, m.i32(p + 0x80), m.i32(p + 0x4c), 0xb4, 0xdc) & 0xff) { at = 0x935c3f; continue; }
          ebx = F.i32(0x4c);
          edi = F.i32(0x50);
          const toT = Mv.headingTo(m, p, edi, ebx);
          ebp = B.headingDifference(m, toT, fl() ? 0 : 0xb4);
          const toG = Mv.headingTo(m, p, m.i32(p + 0x80), Mv.endYFlipped(m, p));
          edi = B.headingDifference(m, Mv.headingTo(m, p, F.i32(0x50), ebx), toG);
          const bp = i16(ebp), di = i16(edi);
          let cap = 0;
          if (m.u16(mt() + 6) >= 0xd4 && F.u8(0x21) !== 0 && F.i32(0x54) !== 0) cap = 1;
          else {
            let wide;
            if (bp > 0x5a && di > 0x5a) wide = true;
            else wide = !(A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) && bp > 0x3c && di > 0x3c && (di + bp) >= 0xb4;
            if (wide) cap = KH.instrHigh80(m, p) !== 0 ? 0x64 : 1;
            else if (KH.instrHigh80(m, p) === 0 && bp > 0x3c && di > 0x3c) cap = 0x64;
            else if (KH.instrHigh80(m, p) === 0 && !(A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) &&
                     bp > 0x2d && di > 0x2d && (di + bp) >= 0x78) cap = 0x64;
          }
          if (cap !== 0 && !(F.i32(0x10) < cap)) F.w32(0x10, cap);
          at = 0x935c3f; continue;
        }
        // 00935c3f-00935f64: halve the figure for F+0x23, cap it by the
        // +0xc30 draw and the instruction mix; without the 0x3025 bits of
        // +0x9c4 go on at 00937705. Then decide whether a long ball over
        // the top (F+0x17/F+0x22, to 00936245) or the shot rating (from
        // 00935f00) follows; else to 00936240 with ebp = F+0x30.
        case 0x935c3f: {
          ebx = F.u8(0x23);
          if (ebx !== 0) {
            const v = div(F.i32(0x10), 2);
            F.w32(0x10, v);
            if (!(v < 0x3e8)) F.w32(0x10, 0x3e8);
          }
          edi = F.i32(0x10);
          if (m.u8(p + 0x882) & 1) {
            m.w32(TEMP_A, R.randLogged(m, p, m.i32(p + 0xc30)));
            const r = R.randLogged(m, p, 0x14);
            const t = m.i32(TEMP_A);
            if (t < r) {
              const c = Math.imul(t, 10);
              if (!(edi < c)) { edi = c; F.w32(0x10, edi); }
            }
          }
          if ((m.u16(mt() + 6) < 0xd1 || (A.managerInstruction(m, p, 0x40000, 0x400000) & 0xff)) &&
              m.u8(p + 0xb28) !== 0 && m.u8(p + 0x9c1) === 0 && edi > 0 &&
              KH.instrHigh80(m, p) === 0 && F.i32(0x1c) !== 0) {
            m.w32(TEMP_A, A.rollBa0(m, p));
            const c = (A.roll(m, p, 0xbf4, 2) + 2) | 0;
            const q = div(edi, c);
            m.w32(TEMP_B, c);
            let sq = Math.imul(m.i32(TEMP_A), m.i32(TEMP_A));
            if (q < sq) sq = q;
            F.w32(0x10, (div(edi, 3) + sq) | 0);
          }
          if ((m.u32(p + 0x9c4) & 0x3025) === 0) { at = 0x937705; continue; }
          if (m.u16(mt() + 6) >= 0xd5) {
            const q = m.u32((mt() + Math.imul((0x108fb - m.i8(p + 0x74)) | 0, 4)) >>> 0);
            edi = A.toGoal(m, q, true);
            const e = A.toGoal(m, p, false);
            if (edi > 0x78 && e < ((edi - 0x1e) | 0)) F.w8(0x22, 1);
          }
          ebp = F.i32(0x30);
          if (F.u8(0x48) !== 0 || (ebx & 0xff) !== 0 || (m.u32(p + 0x9c4) & 0x1000)) { at = 0x936240; continue; }
          if (F.u8(0x5e) !== 0 && ebp < 0xfa) { at = 0x936240; continue; }
          if (m.u8(p + 0x8af) === 0 && ebp <= 0xb4) { at = 0x936240; continue; }
          if ((m.u32(p + 0x9c4) & 0x80) && m.i32(mt() + 0x5ec4) === 7) { at = 0x936240; continue; }
          if (A.toGoal(m, A.sidePlayer(m, p), true) > 0x78 && ebp < 0xfa) { at = 0x935edc; continue; }
          if (m.u8(p + 0x8af) !== 0) { at = 0x93621e; continue; }
          {
            const c = Mv.randBa8(m, p);
            ebx = F.i32(0x6c);
            m.w32(TEMP_A, c);
            const a = (div(i16(ebx), 10) + c + 0x23) | 0;
            if (ebp < Math.imul(a, 10)) {
              const d = div(Math.imul(ebp, 2), 5);
              edi = d < 0x78 ? 0x78 : d;
              if (A.toGoal(m, A.sidePlayer(m, p), true) > edi) { at = 0x935edc; continue; }
              if (m.u8(A.sidePlayer(m, p) + 0x8a6) !== 1) { at = 0x935edc; continue; }
            }
          }
          if (ebp < Math.imul((m.i32(p + 0xba8) + 0x28) | 0, 10)) {
            const d = div(Math.imul(ebp, 2), 5);
            edi = d < 0x78 ? 0x78 : d;
            if (A.toGoal(m, A.sidePlayer(m, p), true) > edi && i16(ebx) > 0x14) { at = 0x935edc; continue; }
          }
          if (ebp < ((0xc8 - A.pressureField(m, p, 0x8b0, false)) | 0)) { at = 0x936240; continue; }
          m.w32(TEMP_B, KH.rating(m, p, ebp, 1));
          edi = (m.i32(TEMP_B) + R.randLogged(m, p, m.i8(p + 0x818))) | 0;
          m.w32(TEMP_B, edi);
          m.w32(TEMP_B, (m.i32(TEMP_B) - A.roll(m, p, 0xbf4, 2)) | 0);
          m.w32(TEMP_B, (m.i32(TEMP_B) + A.rollBa0(m, p)) | 0);
          at = 0x935f64; continue;
        }
        case 0x935edc: {
          F.w8(0x17, 1);
          F.w8(0x22, 1);
          if (F.i32(0x10) > 0x3e8) F.w32(0x10, 0x3e8);
          at = 0x936245; continue;
        }
        // 00935f64-00936240: the shot rating in TEMP_B, moved by the role
        // (+0x9c0 / +0x9c1), the distance and the instructions, then turned
        // into a range: beyond it a long ball (F+0x17).
        case 0x935f64: {
          const addB = v => m.w32(TEMP_B, (m.i32(TEMP_B) + v) | 0);
          if (m.u8(p + 0x9c0) !== 0) {
            addB((-0x14 - R.randLogged(m, p, 0xa)) | 0);
          } else if (m.u8(p + 0x9c1) !== 0) {
            addB((-0xa - R.randLogged(m, p, 0x14)) | 0);
            ebx = m.i32(TEMP_B);
            if (m.u32(p + 0xc68) & 0x40) addB(R.randLogged(m, p, 0xa));
            else if (m.i32(p + 0x948) > ((m.i32(mt() + 0xb0) - 0x10) | 0)) addB(R.randLogged(m, p, 0xa));
          } else {
            ebx = mt();
            edi = m.u16(mt() + 6);
            let far = (edi < 0xd1 || (A.managerInstruction(m, p, 0x40000, 0x400000) & 0xff)) && m.u8(p + 0xb28) !== 0;
            if (!far) {
              const k = edi >= 0xd2 ? m.i8(p + 0x818) : 0x14;
              far = ebp > Math.imul((div(m.i32(p + 0xc0c), 2) + k) | 0, 10);
            }
            if (!far) {
              const sq = Math.imul(ebp, ebp);
              const a = (0x32 - div(sq, 2500)) | 0;
              edi = a < 0 ? 0 : a;
              const r = R.randLogged(m, p, (m.i32(p + 0xba0) + m.i32(p + 0xb98) + m.i8(p + 0x818) + 0xa) | 0);
              addB((r + edi) | 0);
              m.w32(TEMP_A, R.randLogged(m, p, 0x64));
              if (A.rollBa0(m, p) < m.i32(TEMP_A) && F.i16(0x90) > 0) {
                const v = F.i16(0x90);
                addB(div(Math.imul(v, v), -20));
              }
            } else if ((m.u32(p + 0xc68) & 0x40) ||
                       ((edi & 0xffff) >= 0xdb && (A.managerInstruction(m, p, 0x400000, 0x2000000) & 0xff))) {
              addB(R.randLogged(m, p, 0x14));
            } else if (m.i32(p + 0x948) > ((m.i32(ebx + 0xb0) - 0x10) | 0)) {
              addB(R.randLogged(m, p, 0x14));
            } else {
              addB(-R.randLogged(m, p, 0x14) | 0);
            }
          }
          ebx = m.i32(TEMP_B);
          let c = (0x23 - ebx) | 0;
          m.w32(TEMP_B, c);
          const n = -div(m.i32(p + 0xba0), 2) | 0;
          if (n > c) { c = n; m.w32(TEMP_B, c); }
          let lim;
          const ver = m.u16(mt() + 6);
          if (ver >= 0xd5) {
            edi = (m.u32(p + 0xc68) & 0x40) ? 0x1c : 0x19;
            edi = (edi - R.randLogged(m, p, c)) | 0;
            lim = Math.imul(edi, 10);
          } else {
            const r = R.randLogged(m, p, c);
            lim = Math.imul(((ver >= 0xd2 ? 0x1c : 0x1e) - r) | 0, 10);
          }
          if (ebp < lim) { at = 0x936240; continue; }
          if (!(m.u8(p + 0x9c4) & 0x80)) { at = 0x936245; continue; }
          if (ebp > ((Math.imul(m.i32(p + 0xc10), 2) + 0xfa) | 0)) { at = 0x936245; continue; }
          at = 0x936240; continue;
        }
        // 0093621e: the keeper's range.
        case 0x93621e: {
          m.w32(TEMP_A, AT.rollHeading(m, p));
          const e = A.roll(m, p, 0xbb0, 2);
          if (ebp >= ((e + m.i32(TEMP_A) + 0xc8) | 0)) { at = 0x936245; continue; }
          at = 0x936240; continue;
        }
        case 0x936240:
          F.w8(0x17, 1);
          at = 0x936245; continue;
        // 00936245-00936327: the distance to the mate in the side slot
        // (F+0xa8) scales F+0x6c and, short of 0xdc, the range F+0x30; the
        // pass lead goes to TEMP_B. Without F+0x17 on at 0093727f.
        case 0x936245: {
          const q = m.u32((mt() + Math.imul((0x108fb - m.i8(p + 0x74)) | 0, 4)) >>> 0);
          ebx = Mv.distanceTo(m, p, m.i32(q + 0x48), m.i32(q + 0x4c), 1);
          const h = div(ebp, 2);
          F.w32(0xa8, ebx);
          if (ebx < h && !(F.i32(0x10) < 0xbb8)) F.w32(0x10, 0xbb8);
          edi = ebp < 0xa ? 0xa : ebp;
          F.w32(0x6c, div(Math.imul(F.i16(0x6c), ebx), edi));
          if (F.u8(0x23) === 0 && (m.u8(p + 0x9c1) !== 0 || (ebp < 0xdc && F.i32(0x1c) < 0x14))) {
            ebp = (div(ebx, 2) + h) | 0;
            F.w32(0x30, ebp);
          }
          edi = F.i32(0x1c);
          let lead = 0x12;
          if (m.u16(mt() + 6) >= 0xd2 && m.u8(p + 0x9c1) !== 0) {
            const v = (div(edi, 10) + 0xc) | 0;
            if (!(v > 0x12)) lead = v;
          }
          m.w32(TEMP_B, lead);
          if (F.u8(0x17) === 0) { at = 0x93727f; continue; }
          at = 0x936327; continue;
        }
        // 00936327-009366a2: a long ball (F+0x17) past the lead (TEMP_B)
        // weighs against a run to the far post (+0x52c's y): two draws, the
        // angle to goal under 55, then F+0x10 moves by the range and the
        // pressure; mirrored by the side the team attacks (+0x5b).
        case 0x936327: {
          if (!(ebp > Math.imul(m.i32(TEMP_B), 10)) || F.u8(0x5e) !== 0 || m.u8(p + 0x8af) !== 0 ||
              F.u8(0x22) !== 0 || F.u8(0x48) !== 0) { at = 0x9366a2; continue; }
          const up = m.u8(p + 0x5b) !== 0;
          m.w32(TEMP_A, R.randLogged(m, p, (Math.imul(Math.imul(edi, edi), 2) + 0x3e8) | 0));
          if (!(F.i32(0x10) > m.i32(TEMP_A))) { at = 0x9366a2; continue; }
          if (!(ebx > R.randLogged(m, p, 0xc8))) { at = 0x9366a2; continue; }
          const near = up ? 0x28 : 0x14;
          const pressed = k => (A.pressureField(m, p, 0x8b8, true) & 0xff) !== 0 &&
            !(m.i32((A.pressureField(m, p, 0x8b4, false) + 0x64) >>> 0) > 0x1e) && k >= near;
          if (m.u8(p + 0x9c1) !== 0) {
            if (ebp > 0xb4) { at = 0x93726d; continue; }
            if (pressed(edi)) { at = 0x9366a2; continue; }
            F.w32(0x10, (F.i32(0x10) + Math.imul((ebp - 0x69) | 0, 0x64)) | 0);
            at = 0x9366a2; continue;
          }
          edi = m.i32(p + 0x80);
          const gy = Mv.endYFlipped(m, p);
          const h = PE.angleTo(m, m.i32(p + 0x48), m.i32(p + 0x4c), edi, gy);
          if (!(i16(B.headingDifference(m, up ? 0 : 0xb4, h)) < 0x37)) { at = 0x9366a2; continue; }
          ebx = F.i32(0x1c);
          const post = () => m.i32(m.u32(m.u32(p + 0x70) + 0x52c) + 0x4c);
          let v;
          if (up) {
            edi = (m.i32(p + 0x4c) + Math.imul((0xa - div(ebx, 10)) | 0, 10)) | 0;
            if (!(edi > post())) { at = 0x936691; continue; }
            m.w32(TEMP_A, A.roll(m, m.u32(m.u32(p + 0x70) + 0x52c), 0x348, 0));
            v = (div((edi - post()) | 0, 10) + F.i32(0xb4)) | 0;
          } else {
            edi = (m.i32(p + 0x4c) + Math.imul((div(ebx, 10) - 0xa) | 0, 10)) | 0;
            if (!(edi < post())) { at = 0x936691; continue; }
            m.w32(TEMP_A, A.roll(m, m.u32(m.u32(p + 0x70) + 0x52c), 0x348, 0));
            v = (F.i32(0xb4) - div((edi - post()) | 0, 10)) | 0;
          }
          if (!(v > m.i32(TEMP_A))) { at = 0x936691; continue; }
          if (ebp > 0xb4) {
            F.w32(0x10, (F.i32(0x10) + 0x1388) | 0);
            F.w8(0x17, ebx > 0 && ebp < 0x12c ? 1 : 0);
            at = 0x936691; continue;
          }
          if (pressed(ebx)) { at = 0x936691; continue; }
          F.w32(0x10, (F.i32(0x10) + Math.imul(ebp, 0x50) - 0x2328) | 0);
          at = 0x936691; continue;
        }
        case 0x936691:
          if (!(F.i32(0x10) < 0x1d4c)) F.w32(0x10, 0x1d4c);
          at = 0x9366a2; continue;
        // 009366a2-0093698c: the long ball. Its rating (F+0x28) sets the
        // width of the facing test on goal (angle off into F+0x18); a
        // header (F+0x48), a volley (F+0x5e), a shot when facing or the
        // keeper, else run on (9367d5) or a drilled clearance at
        // (+0x48, +0x4c) that returns here.
        case 0x9366a2: {
          if (F.u8(0x17) === 0) { at = 0x93727f; continue; }
          ebx = KH.rating(m, p, ebp, 1);
          F.w32(0x28, ebx);
          if (m.u16(mt() + 6) >= 0xd9) {
            eax = (Math.imul((Mv.randBa8(m, p) + ebx) | 0, 2) + 0x64) | 0;
            if (F.u8(0x23) !== 0 && !(i16(eax) > 0xb4)) eax = 0xb4;
          } else {
            eax = F.u8(0x23) !== 0 ? 0xb4 : (Math.imul(ebx, 2) + 0x64) | 0;
          }
          edi = m.i32(p + 0x80);
          const facing = A.facing(fm, p, edi, Mv.endYFlipped(m, p), eax, FBASE + 0x18) & 0xff;
          if (F.u8(0x48) !== 0) {
            const c = Math.imul(m.i32(p + 0xc14), 20);
            F.w32(0x80, 0xb4);
            ecx = c > 0x14 ? c : 0x14;
            eax = 0x1950;
            at = 0x93698c; continue;
          }
          const off = () => { const f = F.i16(0x18); return (div(Math.imul(f, f), 30) + ebp) | 0; };
          let tail;
          if (F.u8(0x5e) !== 0) { edi = ebp; tail = 0x936757; }
          else if (facing !== 0) {
            edi = off();
            F.w32(0x80, edi);
            if (!(P.inFarCorner(m, p) & 0xff) || F.u8(0x22) !== 0 || !(edi > R.randLogged(m, p, 0x15e))) tail = 0x93675e;
            else tail = 0x9367d5;
          } else if (m.u8(p + 0x8af) !== 0) { edi = off(); tail = 0x936757; }
          else if (ebp < 0xb4 || (m.u32(p + 0x9c4) & 0x1000) || F.u8(0x22) !== 0) {
            // A clearance from where he stands, at full force.
            m.w32(p + 0x8bc, m.i32(p + 0x48));
            m.w32(p + 0x8c0, m.i32(p + 0x4c));
            m.w32(p + 0x8c4, -1);
            m.w32(p + 0x8d8, 0x80);
            m.w32(p + 0x8cc, 0xca);
            m.w32(p + 0x8c8, m.i32(p + 0x9bc));
            m.w32(p + 0x8c8, (m.i32(p + 0x8c8) + Math.imul(A.roll(m, p, 0xbb8, 2), 10)) | 0);
            m.w32(p + 0x8c8, (m.i32(p + 0x8c8) + Math.imul(A.roll(m, p, 0xbd0, 2), 10)) | 0);
            m.w32(p + 0x8c8, (m.i32(p + 0x8c8) + Math.imul(A.roll(m, p, 0x34c, 2), 10)) | 0);
            const a = A.pressureField(m, p, 0x8b0, false);
            const b = A.pressureField(m, p, 0x8b0, false);
            m.w32(p + 0x8c8, (m.i32(p + 0x8c8) + div(Math.imul(a, b), -10)) | 0);
            return 0;
          } else tail = 0x9367d5;
          if (tail === 0x936757) { F.w32(0x80, edi); tail = 0x93675e; }
          if (tail === 0x93675e) {
            if ((m.u32(p + 0x9c4) & 0x280) === 0) { at = 0x93692c; continue; }
            const sq = Math.imul(ebx, ebx);
            ecx = sq > 1 ? sq : 1;
            at = 0x936972; continue;
          }
          F.w8(0x17, 0);
          if (ebp >= 0xb4 || F.i32(0x10) >= 0x7d0) { at = 0x93727f; continue; }
          F.w32(0x50, m.i32(p + 0x80));
          F.w32(0x4c, Mv.endYFlipped(m, p));
          eax = Math.imul((0x23 - ebp) | 0, 0x64);
          at = 0x93727b; continue;
        }
        case 0x93726d:
          eax = (F.i32(0x10) + 0x1d4c) | 0;
          F.w8(0x17, 0);
          at = 0x93727b; continue;
        case 0x93727b:
          F.w32(0x10, eax);
          at = 0x93727f; continue;
        // 0093692c-00936972: the divisor of the long ball's power from the
        // run-up (F+0x1c), the distance (edi) and the rating (ebx).
        case 0x93692c: {
          ebp = F.i32(0x1c);
          let a = (div(edi, -10) - div(ebp, 20) + 0x15) | 0;
          if (!(a > 1)) a = 1;
          ecx = (Math.imul(ebx, 8) - ebp) | 0;
          if (!(ecx > a)) ecx = a;
          at = 0x936972; continue;
        }
        // 00936972-00936cf2: the power F+0x70 (scaled down by the range
        // F+0x30 and a draw) and the figure F+0x2c of the long ball.
        case 0x936972:
          edi = F.i32(0x80);
          eax = Math.imul(div(edi, 5), edi);
          at = 0x93698c; continue;
        case 0x93698c: {
          ebp = div(eax, ecx);
          ebp = (ebp - div((m.i32(p + 0x9bc) - 0x64) | 0, 2)) | 0;
          ebp = (ebp + R.randRangeLogged(m, p, -0x14, 0x14)) | 0;
          ebx = F.i32(0x30);
          F.w32(0x70, ebp);
          if (m.u8(p + 0x8af) !== 0) {
            if (ebx < 0x64) { ebp = div(Math.imul(ebp, ebx), 100); F.w32(0x70, ebp); }
          } else if (ebx < 0xb4) {
            ebp = div(Math.imul(ebp, ebx), 0xb4);
            F.w32(0x70, ebp);
            const c = Math.imul(ebx, 10);
            if (!(ebp < c)) { ebp = c; F.w32(0x70, ebp); }
          }
          if (F.i32(0x28) > R.randLogged(m, p, 0x3c)) {
            ebp = R.randLogged(m, p, ebp);
            F.w32(0x70, ebp);
          }
          if (F.u8(0x48) !== 0) edi = 0x1388;
          else if (F.u8(0x23) !== 0) {
            const q = div(ebp, 4);
            if (!(ebp < q)) { ebp = q; F.w32(0x70, ebp); }
            edi = (0x1388 - Math.imul(ebp, 0x1e)) | 0;
          } else {
            m.w32(TEMP_A, Mv.randBa8(m, p));
            const c = F.i32(0xc0), h = m.i32(p + 0x54);
            if (h > c) {
              const r = R.randLogged(m, p, (h - c) | 0);
              const t = (m.i32(TEMP_A) + div(r, -3)) | 0;
              m.w32(TEMP_A, t < 0 ? 0 : t);
            }
            let r2 = 0;
            if (m.u16(mt() + 6) >= 0xd2) {
              let k = (0xc8 - Math.imul(m.i32(mt() + 0x6d8), 0x1e)) | 0;
              if (k < 0xa) k = 0xa;
              r2 = R.randLogged(m, p, k);
            }
            m.w32(TEMP_B, r2);
            if (F.u8(0x22) !== 0 && m.i32(TEMP_A) > r2) {
              const b0 = m.u8(p + 0x9c0);
              const parts = () => b0 !== 0 ? 3 : (m.u8(p + 0x9c1) !== 0 ? 2 : 1);
              const c2 = Math.imul((m.i32(p + 0xba0) + 0x19) | 0, 0x64);
              if (div(c2, parts()) >= 0) F.w32(0x2c, div(c2, parts()));
              edi = F.i32(0x2c);
              ebx = F.i32(0x30);
              F.w8(0x3f, 1);
              at = 0x936bf4; continue;
            }
            m.w32(TEMP_A, R.randLogged(m, p, 0x14));
            let wild = A.rollBa0(m, p) > m.i32(TEMP_A);
            if (!wild) {
              m.w32(TEMP_A, R.randLogged(m, p, 0x28));
              wild = KH.rating(m, p, ebx, 1) > m.i32(TEMP_A);
            }
            edi = (0xfa0 - Math.imul(wild ? R.randLogged(m, p, ebp) : ebp, 0x1e)) | 0;
            F.w32(0x2c, edi);
            at = 0x936bf4; continue;
          }
          F.w32(0x2c, edi);
          if (F.u8(0x23) === 0) { at = 0x936bf4; continue; }
          {
            const c = Math.imul((0xc8 - F.i32(0x1c)) | 0, 0x19);
            const e = (edi + 0x7d0) | 0;
            edi = e > c ? e : c;
            F.w32(0x2c, edi);
          }
          at = 0x936cf2; continue;
        }
        case 0x936bf4: {
          if (ebx > Math.imul((Math.imul(F.i32(0x28), 5) + 0x5a) | 0, 2)) {
            if (!(F.i32(0x80) < 0xfa)) { at = 0x936cf2; continue; }
            m.w32(TEMP_A, R.randLogged(m, p, 0xa));
            const r = R.randLogged(m, p, (F.i32(0x1c) - m.i32(p + 0x9bc)) | 0);
            m.w32(TEMP_B, r);
            if (!(r < m.i32(TEMP_A))) { at = 0x936cf2; continue; }
            const a = (0x1388 - div(Math.imul(F.i32(0x80), 0xc8), 10)) | 0;
            if (edi > a) { at = 0x936cf2; continue; }
            edi = a;
            F.w32(0x2c, edi);
            at = 0x936cf2; continue;
          }
          const c = Math.imul(F.i32(0x1c), 0x19);
          const e = (edi + 0x7d0) | 0;
          const b0 = m.u8(p + 0x9c0);
          if (e > ((b0 !== 0 ? 0x7d0 : (m.u8(p + 0x9c1) !== 0 ? 0xdac : 0x1388)) - c | 0)) {
            ebx = F.i32(0x30);
            edi = e;
          } else {
            ebx = F.i32(0x30);
            edi = (b0 !== 0 ? 0x7d0 - c : ((m.u8(p + 0x9c1) !== 0 ? 0xdac : 0x1388) - c)) | 0;
          }
          F.w32(0x2c, edi);
          at = 0x936cf2; continue;
        }
        // 00936cf2-00936d72: outside his own box, short of 350 and on a
        // draw, the figure is at least what the distance left gives.
        case 0x936cf2: {
          if (!(P.notInOwnEndBox(m, p) & 0xff) && m.u8(p + 0x8af) === 0 && !(F.i32(0x80) > 0x15e)) {
            m.w32(TEMP_A, R.randLogged(m, p, 5));
            const r = R.randLogged(m, p, (F.i32(0x1c) - F.i32(0x28)) | 0);
            m.w32(TEMP_B, r);
            if (r < m.i32(TEMP_A)) {
              const d = (0x15e - F.i32(0x80)) | 0;
              const a = m.u8(p + 0x9c0) !== 0 ? div(Math.imul(d, 0x19), 2) : Math.imul(d, 0x19);
              if (!(edi > a)) { edi = a; F.w32(0x2c, edi); }
            }
          }
          at = 0x936d72; continue;
        }
        // 00936d72-00936f5b: the figure of the long ball (edi = F+0x2c):
        // a floor of 10000 on a good draw (and MATCH+0x1c4 noted), scaled by
        // +0xc54 when neither post is in sight, a floor for the side's
        // set-piece taker (+0x444), 8000 in the last kind-7 phase; then
        // by the range (ebx) and the instructions.
        case 0x936d72: {
          m.w32(TEMP_A, R.randLogged(m, p, (Math.imul((m.i32(p + 0xbf4) + 4) | 0, 0x32) + ebp) | 0));
          if (A.rollBa0(m, p) > m.i32(TEMP_A)) {
            m.w8(mt() + 0x1c4, 1);
            if (!(edi > 0x2710)) { edi = 0x2710; F.w32(0x2c, edi); }
          }
          if (m.u8(p + 0x8af) === 0) {
            let gy = Mv.endYFlipped(m, p);
            if (!(A.canSee(m, p, Mv.goalSideNear(m, p), gy, 0) & 0xff)) {
              gy = Mv.endYFlipped(m, p);
              if (!(A.canSee(m, p, Mv.goalSideFar(m, p), gy, 0) & 0xff)) {
                edi = div(Math.imul(m.i32(p + 0xc54), edi), 20);
                F.w32(0x2c, edi);
              }
            }
          }
          ebp = 0x64;
          if (m.u8(m.u32(m.u32(p + 0x6c) + 0x444) + 0x890) !== 0 && !(edi > ebp)) { edi = ebp; F.w32(0x2c, edi); }
          if ((m.u8(p + 0x9c4) & 0x80) && m.i32(mt() + 0x5ec4) === 7) {
            if (!(edi > 0x1f40)) F.w32(0x2c, 0x1f40);
            at = 0x936eab; continue;
          }
          if (ebx < 0xc8 || F.u8(0x22) !== 0) { at = 0x936eab; continue; }
          if (A.roll(m, p, 0xbf4, 2) === 0) { at = 0x937041; continue; }
          if (!(m.u32(p + 0xc68) & 0x40)) {
            const t = mt();
            if (!(m.i32(p + 0x948) > ((m.i32(t + 0xb0) - 0x10) | 0)) &&
                !(m.u16(t + 6) >= 0xdb && (A.managerInstruction(m, p, 0x400000, 0x2000000) & 0xff))) {
              if (ebx > 0x12c) { at = 0x936eab; continue; }
              at = 0x937031; continue;
            }
          }
          if (ebx < 0x15e) { at = 0x93706e; continue; }
          if (!(edi > ebp)) F.w32(0x2c, ebp);
          at = 0x936eab; continue;
        }
        case 0x936eab: {
          m.w32(TEMP_A, R.randRangeLogged(m, p, 5, 0xa));
          m.w32(TEMP_B, R.randLogged(m, p, m.i8(p + 0x818)));
          if (F.i32(0x1c) === 0 || F.i32(0x10) >= 0x7d0 || m.u8(p + 0x9c1) !== 0) { at = 0x937176; continue; }
          let late = false;
          if (m.u8(m.u32(m.u32(p + 0x6c) + 0x444) + 0x880) === 0 && F.i32(0x30) > 0xb4) {
            const a = div(A.minuteByte(m, mt()) & 0xff, m.i32(TEMP_A));
            late = m.u8(m.u32(p + 0xc64) + 0x11) < a;
          }
          if (!late) {
            if (m.i32(p + 0x988) !== m.i32(mt() + 0xb0)) { at = 0x937176; continue; }
            if (!(m.i32(TEMP_B) > m.i32(TEMP_A))) { at = 0x937176; continue; }
          }
          edi = A.rollBa0(m, p);
          ebx = F.i32(0x30);
          ebp = (Math.imul(edi, 0x32) - ebx) | 0;
          m.w32(TEMP_A, edi);
          m.w32(TEMP_B, ebp);
          if (!(m.u32(p + 0xc68) & 0x40) || edi === 0 || ebx > 0x12c) { at = 0x9370f0; continue; }
          const f = F.i32(0x10);
          let hi = Math.imul((0x7d0 - (f < 0 ? 0 : f)) | 0, 5);
          const lo = F.i32(0x2c);
          if (((lo + 1) | 0) > hi) hi = (lo + 1) | 0;
          const v = R.randRangeLogged(m, p, lo, hi);
          F.w32(0x2c, v);
          if (m.i32(TEMP_B) > v) F.w32(0x2c, m.i32(TEMP_B));
          at = 0x937176; continue;
        }
        // 00937031-00937176: the long-shot draws that move the figure.
        case 0x937031:
          m.w32(TEMP_A, R.randLogged(m, p, 0xf));
          at = 0x93705b; continue;
        case 0x937041:
          m.w32(TEMP_A, R.randLogged(m, p, 0xf));
          if (ebx > 0x12c) { at = 0x936eab; continue; }
          at = 0x93705b; continue;
        case 0x93705b:
          if (!(AT.rollLongShots(m, p) > m.i32(TEMP_A))) { at = 0x936eab; continue; }
          at = 0x93706e; continue;
        case 0x93706e: {
          let floor = m.u8(p + 0x9c1) !== 0;
          if (!floor) {
            m.w32(TEMP_A, A.roll(m, p, 0xbf4, 2));
            const e = A.rollBa0(m, p);
            m.w32(TEMP_B, e);
            floor = !(e > m.i32(TEMP_A));
            if (!floor) {
              const d = (e - m.i32(TEMP_A)) | 0, c0c = m.i32(p + 0xc0c);
              const t = R.randLogged(m, p, Math.imul(Math.imul(Math.imul(d, d), c0c), c0c));
              m.w32(TEMP_A, t);
              const c = t > 0x1388 ? 0x1388 : t;
              if (edi > c) { at = 0x936eab; continue; }
              F.w32(0x2c, c);
              at = 0x936eab; continue;
            }
          }
          if (!(edi > ebp)) F.w32(0x2c, ebp);
          at = 0x936eab; continue;
        }
        case 0x9370f0: {
          const t = mt();
          const fast = m.i32(p + 0x948) > ((m.i32(t + 0xb0) - 0x10) | 0) ||
            (m.u16(t + 6) >= 0xdb && (A.managerInstruction(m, p, 0x400000, 0x2000000) & 0xff) !== 0);
          if (fast && edi !== 0 && !(ebx > 0x12c)) {
            const f = F.i32(0x10);
            const lo = F.i32(0x2c);
            let hi = Math.imul((0x7d0 - (f < 0 ? 0 : f)) | 0, 5);
            if (((lo + 1) | 0) > hi) hi = (lo + 1) | 0;
            const v = R.randRangeLogged(m, p, lo, hi);
            F.w32(0x2c, v);
            if (m.i32(TEMP_B) > v) F.w32(0x2c, m.i32(TEMP_B));
          } else if (ebp > F.i32(0x2c)) F.w32(0x2c, m.i32(TEMP_B));
          at = 0x937176; continue;
        }
        // 00937176-0093727f: floors and caps of F+0x2c by the run-up
        // (F+0x1c), the role and, for the keeper, the distance F+0x80.
        case 0x937176: {
          if ((m.u32(p + 0x9c4) & 0x3000) && !(F.i32(0x2c) > 1)) F.w32(0x2c, 1);
          const run = F.i32(0x1c);
          if (run > 0xf) {
            edi = F.i32(0x30);
            let t = Math.imul((Math.imul((m.i8(p + 0x818) + 0x14) | 0, (run - 0xf) | 0) +
                               Math.imul((0xfa - edi) | 0, 2)) | 0, 5);
            m.w32(TEMP_B, t);
            if (m.u8(p + 0x9c0) !== 0) { t = div(t, 3); m.w32(TEMP_B, t); }
            else if (m.u8(p + 0x9c1) !== 0) { t = div(t, 5); m.w32(TEMP_B, t); }
            const c = t < 0xbb8 ? t : 0xbb8;
            if (c > F.i32(0x2c)) F.w32(0x2c, c);
          }
          if (m.u8(p + 0x8af) !== 0 && F.i32(0x80) > 0x78) {
            const a = (0x3e8 - F.i32(0x80)) | 0;
            const c = a < 1 ? 1 : a;
            if (!(F.i32(0x2c) < c)) F.w32(0x2c, a < 1 ? 1 : a);
          }
          at = 0x93727f; continue;
        }
        // 0093727f-009374b5: with a pass on (00912020 with MATCH+0x15c), the
        // dribble figure F+0x10 gives way when the receiver (MATCH+0x190)
        // is ahead on the line of the run, and loses the run-up's square;
        // the pass figure F+0x38 is MATCH+0x18c, less a third of the
        // dribble per MATCH+0x194.
        case 0x93727f: {
          if (m.u32(p + 0x9c4) & 0x2200) { F.w32(0x38, 0); at = 0x937732; continue; }
          if (!((m.u32(mt() + 0x6c8) >>> 17) & 1)) { at = 0x9376dc; continue; }
          if (PC.choosePass(m, p, (mt() + 0x15c) >>> 0, 0) & 0xff) {
            edi = mt();
            const rcv = m.u32(edi + 0x190);
            F.w32(0x78, rcv);
            if (rcv !== 0) {
              if (F.i32(0x10) > 0 && m.u8(p + 0x9c1) === 0 && (P.notInOwnEndBox(m, p) & 0xff)) {
                const d1 = Mv.distanceTo(m, p, m.i32(edi + 0x160), m.i32(edi + 0x164), 1);
                ebx = F.i32(0x4c);
                const d2 = Mv.distanceTo(m, p, ebx, ebx, 1);
                edi = (d1 - d2) | 0;
                ebp = mt();
                const h1 = Mv.headingTo(m, p, ebx, ebx);
                const h2 = Mv.headingTo(m, p, m.i32(ebp + 0x160), m.i32(ebp + 0x164));
                const hd = B.headingDifference(m, h2, h1);
                if (!(edi > 0x64) && i16(hd) < ((0x14 - div(edi, 10)) | 0)) F.w32(0x10, 0);
              }
              if (F.i32(0x1c) !== 0) {
                const f = F.i32(0x10);
                let skip = false;
                if (f < 0 || f > 0x3e8) skip = KH.instrHigh80(m, p) !== 0;
                if (!skip) skip = A.roll(m, p, 0xbf4, 2) === 0 || KH.instrHigh80(m, p) !== 0;
                if (!skip) {
                  if (m.u8(m.u32(p + 0x6c) + 0x570) !== 0 && m.u8(mt() + 0x188) !== 0) {
                    let h = div(F.i32(0x10), 2);
                    if (h > 0x7d0) h = 0x7d0;
                    F.w32(0x10, (F.i32(0x10) - h) | 0);
                  }
                  if (m.u8(p + 0x9c0) === 0) {
                    const r = F.i32(0x1c);
                    let sq = m.u8(p + 0x9c1) !== 0 ? div(Math.imul(r, r), 2) : Math.imul(r, r);
                    if (sq > 0x7d0) sq = 0x7d0;
                    F.w32(0x10, (F.i32(0x10) - sq) | 0);
                  }
                }
              }
            }
          }
          const t = mt();
          edi = m.i32(t + 0x18c);
          F.w32(0x38, edi);
          if (!(edi > 0)) { at = 0x937540; continue; }
          {
            const k = m.i32(t + 0x194);
            ebx = F.i32(0x10);
            if (k !== 0 && ebx > 0 && (m.u16(t + 6) < 0xd4 || F.u8(0x21) === 0)) {
              edi = (edi + Math.imul(div(ebx, -3), k)) | 0;
              F.w32(0x38, edi);
            }
          }
          ebx = F.i32(0x78);
          if (F.u8(0x23) !== 0) { at = 0x9374b5; continue; }
          if (!(F.i32(0x2c) > 0xbb8)) { at = 0x937544; continue; }
          if (ebx !== 0 && !(A.pressureField(m, ebx, 0x8b0, false) > 0x1e) && F.i32(0x30) >= 0x96) { at = 0x937544; continue; }
          at = 0x9374b5; continue;
        }
        default:
          return at;
      }
    }
  }

  const api = { kickPlan, blockP0, Frame, NotPorted };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMKickPlan = api;
})(this);
