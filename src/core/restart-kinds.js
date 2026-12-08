// The restart kinds of 00928d20 (4.1.0 00919f80), the switch on MATCH+0x5ec4
// at 00928fff (P3-G3). fourc-root.js holds the prologue (B0), the common
// tail (00931d51) and the three small kinds (5, 6, 15); this file holds the
// other case blocks (kinds 2, 3 and 4: P3-G4). Ported from cm0304.exe 4.1.5
// (the target, plan D3) and compared with the original kind by kind
// (groups_p3g3.py, groups_p3g4.py).
//
// The compiler merged equal code across the case blocks, so a block often
// finishes in another block's code: kinds 1 / 10 and 9 share most of their
// endings, 7, 8 and 12 share theirs, 2 and 3 end in kind 4's code, 11, 13
// and 14 share theirs. The shared pieces are functions here, named by what
// they do, with the 4.1.5 address they start at.
//
// The case blocks work on two locals of the frame: the target point
// (esp+0x18 x, esp+0x14 y at the switch) that the tail starts from. Callees
// that write through pointers to them get the frame as a small memory
// window (`frameView`), so the port passes the same pointers the original
// does. The blocks also write a global the original uses as scratch for
// absolute values (ABS_SCRATCH).
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const FR = node ? require('./fourc-root.js') : root.CMFourCRoot;
  const AP = node ? require('./act-player.js') : root.CMActPlayer;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const H = node ? require('./fourc-helpers.js') : root.CMFourCHelpers;
  const GT = node ? require('./fourc-gates.js') : root.CMFourCGates;
  const PO = node ? require('./positioning.js') : root.CMPositioning;
  const P = node ? require('./person.js') : root.CMPerson;
  const B = node ? require('./ball.js') : root.CMBall;
  const R = node ? require('./random.js') : root.CMRandom;
  const G = node ? require('./geometry.js') : root.CMGeometry;
  const Q = node ? require('./query.js') : root.CMQuery;
  const Q8 = node ? require('./cached.js') : root.CMCached;
  const PT = node ? require('./position-target.js') : root.CMPositionTarget;
  const RT = node ? require('./run-target.js') : root.CMRunTarget;
  const S = node ? require('./shared-leaves.js') : root.CMSharedLeaves;
  const SK = node ? require('./sort-keys.js') : root.CMSortKeys;
  const { div } = node ? require('./cint.js') : root.CInt;

  const ABS_SCRATCH = 0x00ea5a8c;
  const SCRATCH_A = 0x00dbf118;      // a draw kept in a global
  // The frame window: FRAME stands for esp at the switch.
  const FRAME = 0xfffff700;
  const FY = FRAME + 0x14, FX = FRAME + 0x18;
  // a second point some blocks keep (x esp+0x24, y esp+0x20), and a short
  // one callee answers into (esp+0x34)
  const FY2 = FRAME + 0x20, FX2 = FRAME + 0x24, FH = FRAME + 0x34;

  function frameView(m) {
    const dv = new DataView(new ArrayBuffer(0x40));
    const at = (a, n) => { const o = ((a >>> 0) - FRAME) >>> 0; return o <= 0x40 - n ? o : -1; };
    const mm = Object.create(m);
    mm.w8 = (a, v) => { const o = at(a, 1); if (o < 0) m.w8(a, v); else dv.setUint8(o, v & 0xff); };
    mm.w16 = (a, v) => { const o = at(a, 2); if (o < 0) m.w16(a, v); else dv.setUint16(o, v & 0xffff, true); };
    mm.w32 = (a, v) => { const o = at(a, 4); if (o < 0) m.w32(a, v); else dv.setInt32(o, v | 0, true); };
    mm.u8 = a => { const o = at(a, 1); return o < 0 ? m.u8(a) : dv.getUint8(o); };
    mm.i8 = a => { const o = at(a, 1); return o < 0 ? m.i8(a) : dv.getInt8(o); };
    mm.u16 = a => { const o = at(a, 2); return o < 0 ? m.u16(a) : dv.getUint16(o, true); };
    mm.i16 = a => { const o = at(a, 2); return o < 0 ? m.i16(a) : dv.getInt16(o, true); };
    mm.i32 = a => { const o = at(a, 4); return o < 0 ? m.i32(a) : dv.getInt32(o, true); };
    mm.u32 = a => { const o = at(a, 4); return o < 0 ? m.u32(a) : dv.getUint32(o, true); };
    return mm;
  }

  const b8 = v => v & 0xff;
  const abs = v => (v > 0 ? v : -v | 0);

  // One run of the case blocks: the memory (with the frame window), p, and
  // the MATCH as the switch read it.
  class Run {
    constructor(m0, p, mt) { this.m0 = m0; this.m = frameView(m0); this.p = p; this.mt = mt; }
    get x() { return this.m.i32(FX); }
    get y() { return this.m.i32(FY); }
    set x(v) { this.m.w32(FX, v); }
    set y(v) { this.m.w32(FY, v); }
    get x2() { return this.m.i32(FX2); }
    get y2() { return this.m.i32(FY2); }
    set y2(v) { this.m.w32(FY2, v); }
    // the restart spot, read through p's MATCH pointer
    spotX() { return this.m.i32(this.m.u32(this.p + 0x68) + 0x6e0); }
    spotY() { return this.m.i32(this.m.u32(this.p + 0x68) + 0x6e4); }
    act(code) { this.m.w32(this.p + 0x8cc, code); }
    state(v) { this.m.w32(this.p + 0x8d8, v); }
    // into the common tail at 00931d87 (or 00931d7d / 00931d51)
    tail(entry = 'd87', mt = this.mt) {
      FR.tail(this.m0, this.p, { x: this.x, y: this.y }, mt, entry);
    }
  }

  const rr = (c, lo, hi) => R.randRangeLogged(c.m, c.p, lo, hi);

  // A point between p's line (+0x84) and one end, drawn until it is not
  // more than 5 times as far across as it is deep: x within 100 of the goal
  // centre (+0x80), y `add` plus a draw below `n` thousandths of the way
  // from the line to the end `end` gives. Both absolute values pass
  // through the scratch global.
  function scatter(c, n, add, end) {
    const { m, p } = c;
    for (;;) {
      const cx = m.i32(p + 0x80);
      c.x = (rr(c, -0x64, 0x64) + cx) | 0;
      const w = (R.randLogged(m, p, n) + add) | 0;
      const e = end();
      const y = div((Math.imul(e, w) + Math.imul((0x3e8 - w) | 0, m.i32(p + 0x84))) | 0, 0x3e8);
      c.y = y;
      const dx = (c.x - m.i32(p + 0x80)) | 0;
      m.w32(ABS_SCRATCH, dx);
      const dy = (y - end()) | 0;
      m.w32(ABS_SCRATCH, dy);
      if (div(abs(dx), (abs(dy) + 1) | 0) <= 5) return;
    }
  }
  const endFlipped = c => () => Mv.endYFlipped(c.m, c.p);
  const endUnflipped = c => () => Mv.endYUnflipped(c.m, c.p);

  // The point beside man q (midway between his spot and his target), moved
  // `amount` along the line from there to the goal centre at p's own end.
  function besideMan(c, q, amount = 0x14) {
    const { m, p } = c;
    const x = (div(m.i32(q + 0x48), 2) + div(m.i32(q + 0x38), 2)) | 0;
    c.x = x;
    const q2 = m.u32(p + 0xaac);
    const y = (div(m.i32(q2 + 0x4c), 2) + div(m.i32(q2 + 0x3c), 2)) | 0;
    c.y = y;
    const cx = m.i32(p + 0x80);
    const a = P.angleTo(m, x, y, cx, Mv.endYUnflipped(m, p));
    c.x = (c.x + B.spinDriftX(m, a, amount)) | 0;
    c.y = (c.y + B.spinDriftY(m, a, amount)) | 0;
  }

  // p takes the side of the man he picks up (+0xaac): his byte +0x830
  // into +0x8de.
  function takeSide(c) {
    const { m, p } = c;
    m.w8(p + 0x8de, m.u8(m.u32(p + 0xaac) + 0x830));
  }

  // An angle kept in 0..359 as a 16-bit value.
  function wrapAngle(a) {
    if (((a << 16) >> 16) > 0x167) a = (a - 0x168) | 0;
    if (((a << 16) >> 16) < 0) a = (a + 0x168) | 0;
    return a;
  }

  // The point `amount` from the restart spot towards the goal centre at p's
  // own end, the angle turned by `turn` first.
  function offSpot(c, amount, turn) {
    const { m, p } = c;
    const cx = m.i32(p + 0x80);
    const e = Mv.endYUnflipped(m, p);
    const a0 = P.angleTo(m, m.i32(c.mt + 0x6e0), m.i32(c.mt + 0x6e4), cx, e);
    const a = wrapAngle((a0 + turn(m)) | 0);
    c.x = (B.spinDriftX(m, a, amount) + c.spotX()) | 0;
    c.y = (B.spinDriftY(m, a, amount) + c.spotY()) | 0;
  }

  // p's link to the set-piece taker: when he has none, 0090f140 picks one
  // for `order`; a taker without a partner gets p (008f66b0).
  function linkTaker(c, order) {
    const { m, p } = c;
    AP.linkTaker(m, p, order, 0);
    const q = m.u32(p + 0x890);
    if (q !== 0 && m.u32(p + 0x894) === 0) H.pairWith(m, q, p);
  }

  // 0092f53a: y kept 30 behind p's line (+0x84) towards his own end; a run
  // (0x10010) when the point is 100 or more away.
  function lineAndRun(c) {
    const { m, p } = c;
    const up = m.u8(p + 0x5b);
    const line = m.i32(p + 0x84);
    let y = c.y;
    if (up !== 0) {
      const lim = (line - 0x1e) | 0;
      if (y <= lim) { y = lim; c.y = y; }
    } else {
      const lim = (line + 0x1e) | 0;
      if (y >= lim) { y = lim; c.y = y; }
    }
    if (Mv.distanceTo(m, p, c.x, y, 1) >= 0x64) c.state(0x10010);
    return c.tail();
  }

  // 0092fce1: with the period more than 16 ticks old, the opponent who can
  // come for the ball nearest the point (00908c00) is picked up; p goes
  // beside him (`code`), with `ac0` not when that man already has one
  // (+0xac0).
  function pickChaser(c, code, ac0) {
    const { m, p } = c;
    const per = Mv.match78(m, p);
    if (((m.i32(m.u32(p + 0x68) + 0xb0) - m.i32(per + 0xa0)) | 0) > 0x10) {
      const q = H.nearestChaser(m, p, c.x, c.y);
      m.w32(p + 0xaac, q);
      if (q !== 0 && (!ac0 || m.u32(q + 0xac0) === 0)) {
        besideMan(c, q);
        c.act(code);
        takeSide(c);
      }
    }
    return lineAndRun(c);
  }

  // 0092fc46: x the opponents' mean (0095e0e0); y a quarter of the way from
  // their back line (+0x4c of their +0x530) to p's far end. 0x800.
  function opponentsLine(c, code) {
    const { m, p } = c;
    c.x = H.meanX(m, m.u32(p + 0x70));
    const e = Mv.endYFlipped(m, p);
    const t = m.u32(m.u32(p + 0x70) + 0x530);
    c.y = div((e + Math.imul(m.i32(t + 0x4c), 3)) | 0, 4);
    c.state(0x800);
    c.act(code);
    return c.tail();
  }

  // The attacking set-piece orders (+0xc70 bits 25-26 for kinds 1 / 10
  // and 9, bits 8-9 for 7, 8 and 12): the watched man's figure (00904d70)
  // against the team's +0x57c; above it `far` (it finishes the block);
  // else the taker's link for `order`, then the opponents' line
  // (opponentsLine) for a figure of 1 against a team figure above 1, or a
  // watched man of 1 against p's 2; else p's formation point (00910860)
  // pulled a third of the way to the goal centre and the chaser
  // (pickChaser, `chase` / `ac0`). The action is `code`; `early` writes it
  // and the state before the formation point (kinds 1 / 10), else after.
  function goalOrders(c, o) {
    const { m, p } = c;
    if ((AP.restartMarkTarget(m, p) | 0) > m.i32(m.u32(p + 0x6c) + 0x57c)) return o.far();
    if (m.u32(p + 0x890) === 0) linkTaker(c, o.order);
    if (AP.restartMarkTarget(m, p) === 1 && m.i32(m.u32(p + 0x6c) + 0x57c) > 1) return opponentsLine(c, o.code);
    const w = m.u32(p + 0xac4);
    if (w !== 0 && AP.restartMarkTarget(m, w) === 1 && AP.restartMarkTarget(m, p) === 2) return opponentsLine(c, o.code);
    if (o.early) { c.state(0x20000); c.act(o.code); }
    const sy = c.spotY();
    PO.formationPoint(m, p, m.i32(p + 0x80), sy, FX, FY, 1, 0);
    c.x = div((m.i32(p + 0x80) + c.x * 2) | 0, 3);
    if (!o.early) { c.state(0x20000); c.act(o.code); }
    return pickChaser(c, o.chase, o.ac0);
  }

  // A scattered point towards the far end (0x20000, `code`).
  function farScatter(c, n, add, code) {
    scatter(c, n, add, endFlipped(c));
    c.state(0x20000);
    c.act(code);
    return c.tail();
  }

  // 0092fe70: the remaining orders of +0xc70 (bits 28-31) and +0xc74 (bits
  // 0-3) for a restart p's side takes: fixed points beside the goal centre
  // at either end, by which side of p the spot is.
  function sideOrders(c, c70, c74) {
    const { m, p } = c;
    const mt = c.mt;
    const up = () => m.u8(p + 0x5b) !== 0;
    const nearX = (d, side) => { c.x = (m.i32(p + 0x80) + (side ? -d : d)) | 0; };
    if (c70 & 0x10000000) {
      nearX(0x28, m.i32(mt + 0x6e0) <= m.i32(p + 0x48));
      c.y = up() ? (m.i32(p + 0x78) - 0x78) | 0 : 0x78;
      c.state(2);
      c.act(0x44e);
      return c.tail();
    }
    if (c70 & 0x20000000) {
      nearX(0x28, m.i32(mt + 0x6e0) >= m.i32(p + 0x48));
      c.y = up() ? (m.i32(p + 0x78) - 0x78) | 0 : 0x78;
      c.state(2);
      c.act(0x44f);
      return c.tail();
    }
    if (c70 & 0x40000000) {
      nearX(0x3c, m.i32(mt + 0x6e0) <= m.i32(p + 0x48));
      c.y = up() ? (m.i32(p + 0x78) - 0x14) | 0 : 0x14;
      c.act(0x450);
      return c.tail();
    }
    if (c70 & 0x80000000) {
      nearX(0x3c, m.i32(mt + 0x6e0) >= m.i32(p + 0x48));
      c.y = up() ? (m.i32(p + 0x78) - 0x14) | 0 : 0x14;
      c.act(0x451);
      return c.tail();
    }
    // +0xc74 bits 0..2: x drawn near the goal centre, y a drawn depth (in
    // tens) from p's end
    const depth = (spread, lo, hi, state, code) => {
      c.x = (rr(c, -spread, spread) + m.i32(p + 0x80)) | 0;
      const r = rr(c, lo, hi);
      c.y = up() ? (m.i32(p + 0x78) - r * 10) | 0 : r * 10;
      if (state !== null) c.state(state);
      c.act(code);
      return c.tail();
    };
    if (c74 & 1) return depth(0x1e, 0x10, 0x14, 2, 0x452);
    if (c74 & 2) return depth(0x1e, 2, 6, 2, 0x453);
    if (c74 & 4) return depth(0x3c, 0x16, 0x1e, 2, 0x454);
    if (c74 & 8) {
      // x 50..120 from the spot, on p's side of it
      const left = m.i32(mt + 0x6e0) <= m.i32(p + 0x48);
      const r = rr(c, 5, 0xc);
      c.x = left ? (c.spotX() + r * 10) | 0 : (c.spotX() - r * 10) | 0;
      const r2 = rr(c, 6, 0xc);
      c.y = up() ? (m.i32(p + 0x78) - r2 * 10) | 0 : r2 * 10;
      c.act(0x455);
      return c.tail();
    }
    // p's formation point at the spot, at a drawn speed
    PO.formationPoint(m, p, m.i32(mt + 0x6e0), m.i32(mt + 0x6e4), FX, FY, 1, 0);
    paceDraw(c);
    c.act(0x456);
    return c.tail();
  }

  // +0x8c4: a speed drawn between p's paces (008c69b0).
  function paceDraw(c) {
    const { m, p } = c;
    const hi = Mv.paceA(m, p);
    const lo = Mv.paceC(m, p);
    m.w32(p + 0x8c4, Mv.randRangeHundredths(m, p, lo, hi));
  }

  // 00930476: p's target point for the spot (009201d0). 0x4b8.
  function spotPoint(c) {
    const { m, p } = c;
    const sy = c.spotY(), sx = c.spotX();
    GT.targetWithSide(m, p, sx, sy, FX, FY, 0);
    c.act(0x4b8);
    return c.tail();
  }

  // 00930553: beside the man picked up (q, already in +0xaac). 0x4b4.
  function besidePicked(c, q) {
    besideMan(c, q);
    c.act(0x4b4);
    takeSide(c);
    return c.tail();
  }

  // 0093053a / 00929b52: a man picked up (00926620) to stand beside, else
  // p's formation point at the spot at a drawn speed (0x4b8).
  function pickOrFormation(c, state) {
    const { m, p } = c;
    const q = H.pickMan(m, p, 1);
    m.w32(p + 0xaac, q);
    if (q !== 0) return besidePicked(c, q);
    const sy = c.spotY(), sx = c.spotX();
    PO.formationPoint(m, p, sx, sy, FX, FY, 0, 0);
    paceDraw(c);
    c.state(state);
    c.act(0x4b8);
    return c.tail();
  }

  // The defending orders of +0xc70 (kinds 1 / 10 and 9, the restart not
  // p's side's): bits 19 / 20 stand 30 off the goal centre on the spot's
  // side or the other, at p's own end; bits 16, 18, 21, 22 mark the man
  // picked up. `near` is the test on that man (far box for kinds 1 / 10,
  // near the far end for 9); `clamp` keeps the point of a fresh pick
  // within 160 of p's end (kinds 1 / 10). `none` handles no fresh pick.
  function markOrders(c, c70, near, clamp, none) {
    const { m, p } = c;
    const mt = c.mt;
    if (c70 & 0x80000) {
      const cx = m.i32(p + 0x80);
      c.x = m.i32(mt + 0x6e0) >= cx ? (cx + 0x1e) | 0 : (cx - 0x1e) | 0;
      c.y = Mv.endYUnflipped(m, p);
      c.state(0x10010);
      c.act(0x4b0);
      return c.tail();
    }
    if (c70 & 0x100000) {
      const cx = m.i32(p + 0x80);
      c.x = m.i32(mt + 0x6e0) >= cx ? (cx - 0x1e) | 0 : (cx + 0x1e) | 0;
      c.y = Mv.endYUnflipped(m, p);
      c.state(0x10010);
      c.act(0x4b1);
      return c.tail();
    }
    if ((c70 & 0x650000) === 0) return null;
    if (m.u32(p + 0xaac) === 0) {
      const q = H.pickMan(m, p, 1);
      m.w32(p + 0xaac, q);
      if (q === 0) return spotPoint(c);
    }
    const q = m.u32(p + 0xaac);
    const per = Mv.match78(m, p);
    if (m.i32(q + 0x24) < m.i32(per + 0xa0)) return spotPoint(c);
    if (b8(near(q, m.i32(q + 0x38), m.i32(q + 0x3c)))) return besidePicked(c, q);
    const q2 = H.pickMan(m, p, 1);
    m.w32(p + 0xaac, q2);
    if (q2 === 0) return none();
    besideMan(c, q2);
    if (clamp) {
      const y = c.y;
      if (m.u8(p + 0x5b) !== 0) {
        if (y >= 0xa0) c.y = 0xa0;
      } else {
        const lim = (m.i32(p + 0x78) - 0xa0) | 0;
        if (y <= lim) c.y = lim;
      }
    }
    c.act(0x4b4);
    takeSide(c);
    return c.tail();
  }

  // 0092fb00 / 00929181: the scattered point of the +0xc70 bit 27 order.
  function bit27(c, n, add) {
    const { m, p } = c;
    const end = () => (m.u8(p + 0x5b) !== 0 ? m.i32(p + 0x78) : 0);
    scatter(c, n, add, end);
    c.state(0x20000);
    c.act(0x44c);
    return c.tail();
  }

  // K1 / K10 (00929155): goal kick (1) and kind 10.
  function kindGoalKick(c) {
    const { m, p } = c;
    const own = m.u8(p + 0xaa7);
    const c70 = m.u32(p + 0xc70);
    if (own !== 0) {
      const c74 = m.u32(p + 0xc74);
      if (c70 & 0x8000000) return bit27(c, 0xf0, 0x2ee);
      if ((c70 & 0x6000000) === 0) return sideOrders(c, c70, c74);
      return goalOrders(c, { far: () => farScatter(c, 0xf0, 0x2ee, 0x44c), order: 0x6000000, code: 0x44d,
                             early: true, chase: 0x457, ac0: true });
    }
    const near = (q, x, y) => A.farBox(m, q, x, y, 0xb4, 0xdc);
    const none = () => {
      // 009297bf: with +0xafc not negative and nobody at MATCH+0x42428,
      // p stands 100 off the spot towards his goal and takes that place
      if (m.i32(p + 0xafc) > -1) {
        const mt = m.u32(p + 0x68);
        if (m.u32(mt + 0x42428) === 0) {
          const e = Mv.endYUnflipped(m, p);
          const cx = m.i32(p + 0x80);
          const a = P.angleTo(m, m.i32(mt + 0x6e0), m.i32(mt + 0x6e4), cx, e);
          c.x = (B.spinDriftX(m, a, 0x64) + c.spotX()) | 0;
          return spotWall(c, a, 0x64);
        }
      }
      scatter(c, 0xf0, 0x2ee, endUnflipped(c));
      c.act(0x4b7);
      return c.tail();
    };
    const r = markOrders(c, c70, near, true, none);
    if (r !== null) return r;
    if (c70 & 0x800000) {
      const e = Mv.endYUnflipped(m, p);
      const sy = m.i32(c.mt + 0x6e4), sx = m.i32(c.mt + 0x6e0);
      const a = P.angleTo(m, sx, sy, m.i32(p + 0x80), e);
      c.x = (B.spinDriftX(m, a, 0x6e) + c.spotX()) | 0;
      return spotWall(c, a, 0x6e);
    }
    if (c70 & 0x20000) return zonePoint(c, 0x20000, 0x4b6, false);
    if (m.i32(p + 0x8f4) !== 0x4b5) {
      const q = H.nearestByTarget(m, m.u32(p + 0x6c), m.i32(c.mt + 0x6e0), m.i32(c.mt + 0x6e4), 0, 0, 0);
      if (q !== p) return pickOrFormation(c, 0x20000);
    }
    // 00929acd: 100 off the spot towards his goal (0x4b5)
    const cx = m.i32(p + 0x80);
    const mt = m.u32(p + 0x68);
    const e = Mv.endYUnflipped(m, p);
    const a = wrapAngle(P.angleTo(m, m.i32(mt + 0x6e0), m.i32(mt + 0x6e4), cx, e));
    c.x = (B.spinDriftX(m, a, 0x64) + c.spotX()) | 0;
    c.y = (B.spinDriftY(m, a, 0x64) + c.spotY()) | 0;
    c.state(0x40010);
    c.act(0x4b5);
    return c.tail();
  }

  // A zone order (`order`, action `code`): the taker's link unless p has
  // one or 008c54f0 holds; the zone table (008cdcc0); a player already on
  // that action (+0x8f4) whose zone byte of MATCH+0x748 is below 2 (and,
  // with `fit`, +0x64 above 100) stays within 20 of his point +0x8e4 /
  // +0x8e8; else his formation point at the spot's y, y a tenth of the way
  // from his line to his end.
  function zonePoint(c, order, code, fit) {
    const { m, p } = c;
    if (m.u32(p + 0x890) === 0 && (Mv.flag882(m, p) & 0xffff) === 0) linkTaker(c, order);
    AP.refreshZones(m, m.u32(p + 0x68));
    if (m.i32(p + 0x8f4) === code) {
      const zone = (Math.imul((Math.imul(m.i8(p + 0x8aa), 18) + m.i8(p + 0x8ab)) | 0, 0x68) + m.i8(p + 0x74)) | 0;
      if (m.i8((m.u32(p + 0x68) + 0x748 + zone) >>> 0) < 2 && (!fit || m.i32(p + 0x64) > 0x64)) {
        c.x = (rr(c, -0x14, 0x14) + m.i32(p + 0x8e4)) | 0;
        c.y = (rr(c, -0x14, 0x14) + m.i32(p + 0x8e8)) | 0;
        c.state(0x20000);
        c.act(code);
        return c.tail();
      }
    }
    PO.formationPoint(m, p, m.i32(p + 0x80), c.spotY(), FX, FY, 1, 0);
    c.y = div((Mv.endYUnflipped(m, p) + Math.imul(m.i32(p + 0x84), 9)) | 0, 10);
    c.state(0x20000);
    c.act(code);
    return c.tail();
  }

  // 00929948: y `amount` off the spot along angle a, kept 30 inside both
  // ends; p takes the wall place MATCH+0x42428 (0x4b5).
  function spotWall(c, a, amount) {
    const { m, p } = c;
    let y = (B.spinDriftY(m, a, amount) + c.spotY()) | 0;
    c.y = y;
    if (y >= 0x1e) {
      const lim = (m.i32(p + 0x78) - 0x1e) | 0;
      if (y > lim) c.y = lim;
    } else {
      c.y = 0x1e;
    }
    c.act(0x4b5);
    m.w32(m.u32(p + 0x68) + 0x42428, p);
    return c.tail();
  }

  // K9 (0092facb): kind 9.
  function kind9(c) {
    const { m, p } = c;
    const own = m.u8(p + 0xaa7);
    const c70 = m.u32(p + 0xc70);
    if (own !== 0) {
      const c74 = m.u32(p + 0xc74);
      if (c70 & 0x8000000) return bit27(c, 0x12c, 0x258);
      if ((c70 & 0x6000000) === 0) return sideOrders(c, c70, c74);
      return goalOrders(c, { far: () => farScatter(c, 0x12c, 0x1f4, 0x44c), order: 0x6000000, code: 0x44d,
                             early: false, chase: 0x457, ac0: true });
    }
    if ((c70 & 0x10) !== 0 && m.i32(p + 0xafc) % 2 === 1) {
      // 100 off the spot towards his goal, turned by five times +0xafc - 2
      offSpot(c, 0x64, mm => Math.imul((mm.u16(p + 0xafc) - 2) & 0xffff, 5));
      c.state(2);
      c.act(0x57b);
      return c.tail();
    }
    const near = (q, x, y) => A.nearFarEnd(m, q, y, 300);
    const none = () => {
      scatter(c, 0xf0, 0x2ee, endUnflipped(c));
      c.act(0x4b7);
      return c.tail();
    };
    const r = markOrders(c, c70, near, false, none);
    if (r !== null) return r;
    if (c70 & 0x20000) {
      if (m.u32(p + 0x890) === 0) linkTaker(c, 0x20000);
      c.x = (rr(c, -0x64, 0x64) + m.i32(p + 0x80)) | 0;
      c.y = div((Mv.endYUnflipped(m, p) + Math.imul(m.i32(p + 0x84), 9)) | 0, 10);
      c.state(0x20000);
      c.act(0x4b6);
      return c.tail();
    }
    return pickOrFormation(c, 0x20000);
  }

  // --- kinds 7, 8 and 12 ------------------------------------------------------

  // 0092ebb2: from the point halfway between the goal centre and p's
  // target point (already in the frame), y halfway between the spot and
  // p's far end; x is moved 30 at a time away from the spot while the
  // point is within 100 of the spot and its heading from the spot is
  // within 45 degrees of the far goal's (0x20000, 0x515).
  function alongSpot(c) {
    const { m, p } = c;
    const x0 = (div(m.i32(p + 0x80), 2) + div(c.x, 2)) | 0;
    c.x = x0;
    c.y = div((Mv.endYFlipped(m, p) + c.spotY()) | 0, 2);
    const apart = () => {
      const mt = m.u32(p + 0x68);
      const cx = m.i32(p + 0x80);
      const h1 = P.angleTo(m, m.i32(mt + 0x6e0), m.i32(mt + 0x6e4), c.x, c.y);
      const h2 = P.angleTo(m, m.i32(mt + 0x6e0), m.i32(mt + 0x6e4), cx, Mv.endYFlipped(m, p));
      return ((B.headingDifference(m, h2, h1) << 16) >> 16) > 0x2d;
    };
    if (!apart()) {
      do {
        const mt = m.u32(p + 0x68);
        if (B.distanceBetween(m.i32(mt + 0x6e0), m.i32(mt + 0x6e4), c.x, c.y) >= 0x64) break;
        const x = c.x;
        c.x = x > c.spotX() ? (x + 0x1e) | 0 : (x - 0x1e) | 0;
      } while (!apart());
    }
    c.state(0x20000);
    c.act(0x515);
    return c.tail();
  }

  // p's target point (009201d0) for (bx, by) into the frame's point
  function targetInto(c, bx, by, ox, oy) {
    GT.targetWithSide(c.m, c.p, bx, by, ox, oy, 0);
  }

  // 0092e7ac: two draws (+0xc4c, the first kept in SCRATCH_A, +0xc50)
  // pick which side of the spot p stands, 30 across and 10 deep (`code`).
  function coinSide(c, code) {
    const { m, p } = c;
    m.w32(SCRATCH_A, R.randLogged(m, p, m.i32(p + 0xc4c)));
    const b = R.randLogged(m, p, m.i32(p + 0xc50));
    const first = m.i32(SCRATCH_A) > b;
    const up = m.u8(p + 0x5b) !== 0;
    const dx = first === up ? -0x1e : 0x1e;
    c.x = (c.spotX() + dx) | 0;
    c.y = (c.spotY() + (up ? -0xa : 0xa)) | 0;
    c.act(code);
    return c.tail();
  }

  // K7 (0092e5fe): kind 7.
  function kind7(c) {
    const { m, p } = c;
    if (m.u8(p + 0xaa7) === 0) return kind7Free(c);
    const c70 = m.u32(p + 0xc70);
    if (c70 & 0x800) {
      // near the spot: x halfway between it and the goal centre (+ a draw)
      const up = m.u8(p + 0x5b) !== 0;
      const cx = m.i32(p + 0x80);
      const r = rr(c, -0x32, 0x32);
      c.x = (r + div(c.spotX(), 2) + div(cx, 2)) | 0;
      if (!up) {
        const v = (c.spotY() - 0x64) | 0;
        c.y = v < 0 ? 0 : v;
      } else {
        const v = (c.spotY() + 0x64) | 0;
        const l = m.i32(p + 0x78);
        c.y = l < v ? l : v;
      }
      c.act(0x516);
      return c.tail();
    }
    if (c70 & 0x1000) {
      const up = m.u8(p + 0x5b) !== 0;
      const sx = m.i32(c.mt + 0x6e0);
      c.x = div((Math.imul(sx, 9) + m.i32(p + 0x80)) | 0, 10);
      const t = m.i32(m.u32(m.u32(p + 0x70) + 0x52c) + 0x4c);
      if (up) {
        const lim = (m.i32(p + 0x78) - 0x32) | 0;
        c.y = t < lim ? t : lim;
      } else {
        c.y = t > 0x32 ? t : 0x32;
      }
      c.act(0x518);
      return c.tail();
    }
    if (c70 & 0x2000) return coinSide(c, 0x519);
    if (c70 & 0x4000) return coinSide(c, 0x51a);
    if (c70 & 0x300) {
      return goalOrders(c, {
        far: () => { targetInto(c, m.i32(p + 0x80), Mv.endYFlipped(m, p), FX, FY); return alongSpot(c); },
        order: 0x300, code: 0x514, early: false, chase: 0x51b, ac0: false,
      });
    }
    const wide = A.flag882Any(m, p, 6) & 0xffff;
    const e = Mv.endYFlipped(m, p);
    targetInto(c, m.i32(p + 0x80), e, FX, FY);
    if (wide) return alongSpot(c);
    c.act(0x517);
    return c.tail();
  }

  // 0092ee8b: kind 7, the other side's restart.
  function kind7Free(c) {
    const { m, p } = c;
    targetInto(c, m.i32(c.mt + 0x6e0), m.i32(c.mt + 0x6e4), FX2, FY2);
    c.x = c.x2;
    c.y = c.y2;
    const c70 = m.u32(p + 0xc70);
    if (c70 & 0x60) {
      const up = m.u8(p + 0x5b) !== 0;
      const right = (c70 & 0x20) ? up : !up;
      c.x = (m.i32(p + 0x80) + (right ? 0x1e : -0x1e)) | 0;
      c.y = Mv.endYUnflipped(m, p);
      c.state(0x20000);
      c.act((c70 & 0x20) ? 0x57d : 0x57e);
      return c.tail();
    }
    if (c70 & 0x10) {
      const k = m.i32(p + 0xafc);
      if ((k >= 1 && k <= 3) ||
          b8(A.farBox(m, p, m.i32(m.u32(p + 0x68) + 0x6e0), Mv.endYFlipped(m, p), 0x3c, 100))) return nudgedSpot(c);
    }
    if (c70 & 4) { c.act(0x57c); return c.tail(); }
    const q = H.pickMan(m, p, 1);
    m.w32(p + 0xaac, q);
    if (q === 0) { c.act(0x57c); return c.tail(); }
    const per = Mv.match78(m, p);
    if (m.i32(q + 0x24) < m.i32(per + 0xa0)) { c.act(0x57c); return c.tail(); }
    if (!b8(A.nearFarEnd(m, q, m.i32(q + 0x3c), 300))) return c.tail();
    besideMan(c, q);
    c.act(0x57a);
    takeSide(c);
    // at most 40 nearer his far end, and not past the second point's y
    const y = c.y, y2 = c.y2;
    if (m.u8(p + 0x5b) !== 0) {
      const a = (y + 0x28) | 0;
      if (y <= (a < y2 ? a : y2)) c.y = a < y2 ? a : y2;
    } else {
      const a = (y - 0x28) | 0;
      if (y >= (a > y2 ? a : y2)) c.y = a > y2 ? a : y2;
    }
    return c.tail();
  }

  // 0092efb0: off the spot towards p's goal, as far as the goal centre is
  // (at most 100), on the nudged heading (008d0750, bisected with its
  // second answer), turned by 7 times +0xafc - 2; y kept on the pitch.
  // 2, 0x57b.
  function nudgedSpot(c) {
    const { m, p } = c;
    m.w32(FH, -1);
    const cx = m.i32(p + 0x80);
    const mt = m.u32(p + 0x68);
    const e = Mv.behindEndY(m, p);
    let a = G.angleToNudged(m, m.i32(mt + 0x6e0), m.i32(mt + 0x6e4), cx, e, FH);
    const h = m.i32(FH);
    if ((h & 0xffff) !== 0xffff && (h & 0xffff) !== (a & 0xffff)) a = Q.bisect(m, a, h, 0);
    a = wrapAngle((a + Math.imul((m.u16(p + 0xafc) - 2) & 0xffff, 7)) | 0);
    const mt2 = m.u32(p + 0x68);
    const e2 = Mv.endYUnflipped(m, p);
    const d = B.distanceBetween(m.i32(mt2 + 0x6e0), m.i32(mt2 + 0x6e4), m.i32(p + 0x80), e2);
    const amt = d < 0x64 ? d : 0x64;
    c.x = (B.spinDriftX(m, a, amt) + c.spotX()) | 0;
    const y = (B.spinDriftY(m, a, amt) + c.spotY()) | 0;
    c.y = y;
    if (y < 0) c.y = 0;
    else if (y > m.i32(p + 0x78)) c.y = m.i32(p + 0x78);
    c.state(2);
    c.act(0x57b);
    return c.tail();
  }

  // 0092f291: the +0xc70 bit 10 order: a scattered point towards the far
  // end, then 100 towards the spot's side (0x20000, 0x5dd).
  function bit10(c) {
    const { m, p } = c;
    scatter(c, 0x12c, 0x258, endFlipped(c));
    c.state(0x20000);
    c.act(0x5dd);
    const sx = m.i32(m.u32(p + 0x68) + 0x6e0);
    c.x = sx <= m.i32(p + 0x80) ? (c.x + 0x64) | 0 : (c.x - 0x64) | 0;
    return c.tail();
  }

  // 0092f610: p's target point for the far end's centre line, on the
  // spot's side (x 0 or the pitch width).
  function farSide(c) {
    const { m, p } = c;
    const bx = m.i32(c.mt + 0x6e0) <= m.i32(p + 0x80) ? 0 : m.i32(p + 0x7c);
    targetInto(c, bx, Mv.endYFlipped(m, p), FX, FY);
    return c.tail();
  }

  // Kinds 8 and 12 with p's side taking it (0092f26c / 00930652).
  function cornerOwn(c) {
    const { m, p } = c;
    if ((Q8.hasFlag60(m, p) & 0xffff) === 0 && (m.u32(p + 0xc70) & 0x400)) return bit10(c);
    if ((m.u32(p + 0xc70) & 0x300) === 0) return farSide(c);
    return goalOrders(c, { far: () => farScatter(c, 0x12c, 0x1f4, 0x5dd), order: 0x300, code: 0x5dc,
                           early: false, chase: 0x5df, ac0: false });
  }

  // The +0xc70 bit 3 order turns into bit 2 (the 64-bit order word
  // +0xc70 / +0xc74 less 8, then bit 2 set) while the manager's count
  // +0x8b8 is below 2 and 008c54f0 holds; else the second point's y is
  // kept within 100 of the spot towards p's own end.
  function bit3(c, c70, c74) {
    const { m, p } = c;
    if ((Mv.flag882(m, p) & 0xffff) && m.i32(m.u32(m.u32(p + 0x6c) + 0x444) + 0x8b8) < 2) {
      m.w32(p + 0xc70, (c70 - 8) >>> 0);
      m.w32(p + 0xc74, (c74 - ((c70 >>> 0) < 8 ? 1 : 0)) >>> 0);
      m.w32(p + 0xc70, m.u32(p + 0xc70) | 4);
      m.w32(p + 0xc74, m.u32(p + 0xc74));
      const g = m.u32(m.u32(p + 0x6c) + 0x444);
      m.w32(g + 0x8b8, (m.i32(g + 0x8b8) + 1) | 0);
      return true;
    }
    if (m.u8(p + 0x5b) !== 0) {
      const lim = (c.spotY() - 0x64) | 0;
      if (c.y2 >= lim) c.y2 = lim;
    } else {
      const lim = (c.spotY() + 0x64) | 0;
      if (c.y2 <= lim) c.y2 = lim;
    }
    return false;
  }

  // 0092f80c: beside the man p picks up, kept within 10 of his y, within 30
  // of the second point's y, and outside a box between 200 from the spot
  // and 180 from p's end (0x643).
  function besideKept(c, q) {
    const { m, p } = c;
    besideMan(c, q);
    let y = c.y;
    const up = () => m.u8(p + 0x5b) !== 0;
    if (up()) {
      const lim = (m.i32(m.u32(p + 0xaac) + 0x3c) - 0xa) | 0;
      if (y > lim) { y = lim; c.y = y; }
    } else {
      const lim = (m.i32(m.u32(p + 0xaac) + 0x3c) + 0xa) | 0;
      if (y < lim) { y = lim; c.y = y; }
    }
    if (up()) {
      const lim = (c.y2 + 0x1e) | 0;
      if (y >= lim) { y = lim; c.y = y; }
    } else {
      const lim = (c.y2 - 0x1e) | 0;
      if (y <= lim) { y = lim; c.y = y; }
    }
    const end = () => Mv.endYUnflipped(m, p);
    if (up()) {
      const edge = (c.spotY() - 0xc8) | 0;
      const lo = ((end() + 0xb4) | 0) < edge ? (end() + 0xb4) | 0 : edge;
      if (y <= lo) {
        const e = (end() + 0xb4) | 0;
        c.y = e >= edge ? edge : (end() + 0xb4) | 0;
      }
    } else {
      const edge = (c.spotY() + 0xc8) | 0;
      const hi = ((end() - 0xb4) | 0) > edge ? (end() - 0xb4) | 0 : edge;
      if (y >= hi) {
        const e = (end() - 0xb4) | 0;
        c.y = e <= edge ? edge : (end() - 0xb4) | 0;
      }
    }
    c.act(0x643);
    takeSide(c);
    return c.tail();
  }

  // K8 (0092f1ff): kind 8.
  function kind8(c) {
    const { m, p } = c;
    const own = m.u8(p + 0xaa7);
    if (own === 0 && (m.u32(p + 0xc70) & 0x10)) {
      const k = m.i32(p + 0xafc);
      if (k >= 1 && k <= 2) {
        offSpot(c, 0x64, mm => Math.imul((mm.u16(p + 0xafc) - 2) & 0xffff, 10));
        c.state(2);
        c.act(0x57b);
        return c.tail();
      }
    }
    if (own !== 0) return cornerOwn(c);
    // the other side's corner: the second point, the man picked up
    const bx = m.i32(c.mt + 0x6e0) <= m.i32(p + 0x80) ? 0 : m.i32(p + 0x7c);
    targetInto(c, bx, Mv.endYUnflipped(m, p), FX2, FY2);
    const q = H.pickMan(m, p, 1);
    m.w32(p + 0xaac, q);
    const c70 = m.u32(p + 0xc70), c74 = m.u32(p + 0xc74);
    if ((c70 & 8) && q === 0) bit3(c, c70, c74);
    if (m.u32(p + 0xc70) & 4) return zonePoint(c, 4, 0x642, true);
    const a = m.u32(p + 0xaac);
    if (a !== 0) {
      const per = Mv.match78(m, p);
      if (m.i32(a + 0x24) >= m.i32(per + 0xa0)) return besideKept(c, a);
    }
    const c70b = m.u32(p + 0xc70), c74b = m.u32(p + 0xc74);
    if (c70b & 8) bit3(c, c70b, c74b);
    // halfway between the spot and the second point, y not beyond the
    // opponents' back line (+0x4c of their +0x530)
    c.x = c.x2;
    const y2 = c.y2;
    c.y = y2;
    c.x = (div(c.spotX(), 2) + div(c.x2, 2)) | 0;
    const t = m.i32(m.u32(m.u32(p + 0x70) + 0x530) + 0x4c);
    if (m.u8(p + 0x5b) !== 0) { if (!(y2 > t)) c.y = t; } else if (!(y2 < t)) c.y = t;
    return c.tail();
  }

  // K12 (00930644): kind 12.
  function kind12(c) {
    const { m, p } = c;
    if (m.u8(p + 0xaa7) !== 0) return cornerOwn(c);
    targetInto(c, m.i32(p + 0x80), Mv.endYUnflipped(m, p), FX2, FY2);
    const q = H.pickMan(m, p, 1);
    m.w32(p + 0xaac, q);
    const c70 = m.u32(p + 0xc70), c74 = m.u32(p + 0xc74);
    if ((c70 & 8) && q === 0) bit3(c, c70, c74);
    if (m.u32(p + 0xc70) & 4) return zonePoint(c, 4, 0x642, true);
    const a = m.u32(p + 0xaac);
    if (a !== 0) {
      const per = Mv.match78(m, p);
      if (m.i32(a + 0x24) >= m.i32(per + 0xa0) && b8(A.nearFarEnd(m, a, m.i32(a + 0x3c), 0x1c2))) return besideKept(c, a);
    }
    // 00930c83: the wall place, for a player on action 0x645 / 0x646, or
    // (the other side's kick, nobody at MATCH+0x42428, 008cd600) the man of
    // his team nearest the spot
    const f4 = m.i32(p + 0x8f4);
    let wall = f4 === 0x645 || f4 === 0x646;
    if (!wall && m.u8(p + 0xaa7) === 0) {
      const mt = m.u32(p + 0x68);
      if (m.u32(mt + 0x42428) === 0 && (Q8.hasFlag60(m, p) & 0xffff) &&
          H.nearestByTarget(m, m.u32(p + 0x6c), m.i32(mt + 0x6e0), m.i32(mt + 0x6e4), 0, 0, 0) === p) wall = true;
    }
    if (wall) {
      const cx = m.i32(p + 0x80);
      const mt = m.u32(p + 0x68);
      const e = Mv.endYUnflipped(m, p);
      const ang = wrapAngle(P.angleTo(m, m.i32(mt + 0x6e0), m.i32(mt + 0x6e4), cx, e));
      c.x = (B.spinDriftX(m, ang, 0x64) + c.spotX()) | 0;
      c.y = (B.spinDriftY(m, ang, 0x64) + c.spotY()) | 0;
      c.state(0x40010);
      c.act(0x57b);
      m.w32(m.u32(p + 0x68) + 0x42428, p);
      return c.tail();
    }
    const c70b = m.u32(p + 0xc70), c74b = m.u32(p + 0xc74);
    if (c70b & 8) bit3(c, c70b, c74b);
    c.y = c.y2;
    c.x = c.x2;
    return c.tail();
  }

  // --- kinds 11, 13 and 14 ----------------------------------------------------

  // The wall place (00931390 / 00931758): 100 off the spot towards p's
  // goal; p takes MATCH+0x42428 (0x40010, 0x646).
  function wallPlace(c) {
    const { m, p } = c;
    const cx = m.i32(p + 0x80);
    const mt = m.u32(p + 0x68);
    const e = Mv.endYUnflipped(m, p);
    const a = wrapAngle(P.angleTo(m, m.i32(mt + 0x6e0), m.i32(mt + 0x6e4), cx, e));
    c.x = (B.spinDriftX(m, a, 0x64) + c.spotX()) | 0;
    c.y = (B.spinDriftY(m, a, 0x64) + c.spotY()) | 0;
    c.state(0x40010);
    c.act(0x646);
    m.w32(m.u32(p + 0x68) + 0x42428, p);
    return c.tail();
  }

  // 00931c92: p marks q (one of the opponents' two set-piece men) from 40
  // goalwards of him (0x645; the tail's state 0x40010).
  function markSetMan(c, q) {
    c.m.w32(c.p + 0xaac, q);
    besideMan(c, q, 0x28);
    c.act(0x645);
    return c.tail('d7d');
  }

  // 009312a7 / 00931659: a draw on +0xb90 (kept in SCRATCH_A); with it, or
  // for a player already on 0x645 / 0x646, p marks one of the opponents'
  // set-piece men (+0x538, then +0x53c: not p's watched man, no +0x9ba,
  // +0x64 below 200, and 008cd5a0 below 20 or p on 0x645) unless the spot
  // is near his far end (with `far`, kinds 13 / 14) or within 450 of his
  // own, or the MATCH's +0x42424 man has +0x64 of 30 or more; else the wall.
  function wallOrMark(c, far) {
    const { m, p } = c;
    const v = A.roll(m, p, 0xb90, 5);
    m.w32(SCRATCH_A, v);
    if (v === 0) {
      const f4 = m.i32(p + 0x8f4);
      if (f4 !== 0x645 && f4 !== 0x646) return wallPlace(c);
    }
    const mt = m.u32(p + 0x68);
    const sy = m.i32(mt + 0x6e4);
    if (far && b8(A.nearFarEnd(m, p, sy, 300))) return wallPlace(c);
    if (b8(A.nearOwnEnd(m, p, sy, 0x1c2))) return wallPlace(c);
    const r = m.u32(mt + 0x42424);
    if (r !== 0 && m.i32(r + 0x64) >= 0x1e) return wallPlace(c);
    for (const off of [0x538, 0x53c]) {
      const k = m.u32(m.u32(p + 0x70) + off);
      if (k === 0 || k === m.u32(p + 0xac4) || m.u8(k + 0x9ba) !== 0 || m.i32(k + 0x64) >= 0xc8) continue;
      if (A.pressureField(m, k, 0x8b0, false) < 0x14 || m.i32(p + 0x8f4) === 0x645) {
        return markSetMan(c, m.u32(m.u32(p + 0x70) + off));
      }
    }
    return wallPlace(c);
  }

  // 00930e43 / 00931d1c: the second point.
  function secondPoint(c) {
    c.y = c.y2;
    c.x = c.x2;
    return c.tail();
  }

  // 0093123e / 00931605: the wall or the set-piece men for a player on
  // 0x645 / 0x646, or (the other side's kick, nobody at MATCH+0x42428,
  // `flag60` 008cd600 for kind 11) the man of his team nearest the spot;
  // else the second point.
  function wallTest(c, flag60, far) {
    const { m, p } = c;
    const f4 = m.i32(p + 0x8f4);
    if (f4 !== 0x645 && f4 !== 0x646) {
      if (m.u8(p + 0xaa7) !== 0) return secondPoint(c);
      const mt = m.u32(p + 0x68);
      if (m.u32(mt + 0x42428) !== 0) return secondPoint(c);
      if (flag60 && (Q8.hasFlag60(m, p) & 0xffff) === 0) return secondPoint(c);
      if (H.nearestByTarget(m, m.u32(p + 0x6c), m.i32(mt + 0x6e0), m.i32(mt + 0x6e4), 0, 0, 0) !== p) return secondPoint(c);
    }
    return wallOrMark(c, far);
  }

  // Beside man q from 40 goalwards; with 008f3df0 and more than 60 from
  // the second point p stays at that point (returns its y), else the
  // midpoint of the two (0x643, 0x20000) and p takes q's side.
  function besideOrSecond(c, q) {
    const { m, p } = c;
    besideMan(c, q, 0x28);
    const wide = A.flagWithLine(m, p, 0x882, 6) & 0xffff;
    const x2 = c.x2, y2 = c.y2;
    if (wide && B.distanceBetween(c.x, c.y, x2, y2) > 0x3c) {
      c.y = y2;
      c.x = x2;
      return y2;
    }
    c.x = (div(x2, 2) + div(c.x, 2)) | 0;
    c.y = (div(y2, 2) + div(c.y, 2)) | 0;
    c.act(0x643);
    c.state(0x20000);
    takeSide(c);
    return c.y;
  }

  // y kept within 20 of q's y on p's side (00931148 / 00931a4d).
  function nearManY(c, y) {
    const { m, p } = c;
    if (m.u8(p + 0x5b) !== 0) {
      const lim = (m.i32(m.u32(p + 0xaac) + 0x3c) - 0x14) | 0;
      if (y > lim) { c.y = lim; return lim; }
    } else {
      const lim = (m.i32(m.u32(p + 0xaac) + 0x3c) + 0x14) | 0;
      if (y < lim) { c.y = lim; return lim; }
    }
    return y;
  }

  // K11 (00930e58): kind 11.
  function kind11(c) {
    const { m, p } = c;
    if (m.u8(p + 0xaa7) !== 0) {
      // halfway between p's line and his far end; a watched man with no
      // partner who keeps his line (008f3df0) when p does not, whose own
      // such point is more than 120 (half by x, half by distance) from the
      // spot and within 200 of p's, becomes p's partner
      const halfway = () => div((Mv.endYFlipped(m, p) + m.i32(p + 0x84)) | 0, 2);
      targetInto(c, m.i32(p + 0x80), halfway(), FX, FY);
      const w = m.u32(p + 0xac4);
      if (w === 0 || m.u32(w + 0x894) !== 0) return c.tail();
      if ((A.flagWithLine(m, w, 0x882, 6) & 0xffff) === 0) return c.tail();
      if ((A.flagWithLine(m, p, 0x882, 6) & 0xffff) !== 0) return c.tail();
      GT.targetWithSide(m, w, m.i32(p + 0x80), halfway(), FX2, FY2, 0);
      const y2 = c.y2, x2 = c.x2;
      const mt = m.u32(p + 0x68);
      const d = B.distanceBetween(m.i32(mt + 0x6e0), m.i32(mt + 0x6e4), x2, y2);
      const dx = (m.i32(m.u32(p + 0x68) + 0x6e0) - x2) | 0;
      m.w32(ABS_SCRATCH, dx);
      if (((div(abs(dx), 2) + div(d, 2)) | 0) <= 0x78) return c.tail();
      if (B.distanceBetween(c.x, c.y, x2, y2) >= 0xc8) return c.tail();
      H.pairWith(m, p, m.u32(p + 0xac4));
      targetInto(c, m.i32(p + 0x80), halfway(), FX, FY);
      return c.tail();
    }
    GT.targetWithSide(m, p, m.i32(p + 0x80), div((Mv.endYUnflipped(m, p) + m.i32(p + 0x84)) | 0, 2), FX2, FY2, 0);
    const per = Mv.match78(m, p);
    if (m.i32(m.u32(p + 0x68) + 0xb0) > ((m.i32(per + 0xa0) + 0x10) | 0)) {
      const f4 = m.i32(p + 0x8f4);
      if (f4 !== 0x645 && f4 !== 0x646 && b8(A.nearOwnEnd(m, p, m.i32(p + 0x4c), 0x1c2))) {
        const q = H.pickMan(m, p, 1);
        m.w32(p + 0xaac, q);
        if (q !== 0) {
          const y = nearManY(c, besideOrSecond(c, q));
          // outside the box between 200 from the spot and 180 from p's end
          const end = () => Mv.endYUnflipped(m, p);
          if (m.u8(p + 0x5b) !== 0) {
            const edge = (c.spotY() - 0xc8) | 0;
            const lo = ((end() + 0xb4) | 0) < edge ? (end() + 0xb4) | 0 : edge;
            if (y <= lo) c.y = ((end() + 0xb4) | 0) >= edge ? edge : (end() + 0xb4) | 0;
          } else {
            const edge = (c.spotY() + 0xc8) | 0;
            const hi = ((end() - 0xb4) | 0) > edge ? (end() - 0xb4) | 0 : edge;
            if (y >= hi) c.y = ((end() - 0xb4) | 0) <= edge ? edge : (end() - 0xb4) | 0;
          }
          return c.tail();
        }
      }
    }
    return wallTest(c, true, false);
  }

  // Kinds 13 and 14: the second point halfway between the spot and p's
  // end (his far end when his side takes it); `shift` (kind 14) moves it
  // 120 goalwards for p's side without 0x700 in +0x882. The other side's
  // man p marks (+0xaa8) is picked up when the period is older than 16
  // ticks and p is free (no 0x645 / 0x646, version 0xd1 and the score
  // margin +0x8cc of the manager with 008cd600), else wallTest.
  function kindMark(c, shift) {
    const { m, p } = c;
    const own = m.u8(p + 0xaa7) !== 0;
    const e = own ? Mv.endYFlipped(m, p) : Mv.endYUnflipped(m, p);
    const by = (div(m.i32(c.mt + 0x6e4), 2) + div(e, 2)) | 0;
    GT.targetWithSide(m, p, m.i32(p + 0x80), by, FX2, FY2, 0);
    if (shift && m.u8(p + 0xaa7) !== 0 && (H.flag882Mask(m, p, 0x700) & 0xffff) === 0) {
      c.y2 = (c.y2 + (m.u8(p + 0x5b) !== 0 ? 0x78 : -0x78)) | 0;
    }
    const mt = m.u32(p + 0x68);
    const per = Mv.match78(m, p);
    const pick = () => {
      if (m.i32(mt + 0xb0) <= ((m.i32(per + 0xa0) + 0x10) | 0)) return 0;
      if (m.u8(p + 0xaa7) !== 0) return 0;
      const f4 = m.i32(p + 0x8f4);
      if (f4 === 0x645 || f4 === 0x646) return 0;
      if (Q8.hasFlag60(m, p) & 0xffff) {
        if (m.u16(mt + 6) < 0xd1) return 0;
        const theirs = H.byteSum(m, m.u32(p + 0x70), 0);
        const team = m.u32(p + 0x6c);
        const ours = H.byteSum(m, team, 0);
        if (((ours - theirs) | 0) < m.i32(m.u32(team + 0x444) + 0x8cc)) return 0;
      }
      if (A.flagWithLine(m, p, 0x882, 6) & 0xffff) return 0;
      const w = m.u32(p + 0xaa8);
      if (w === 0) return 0;
      if (shift) {
        if (w === m.u32(p + 0xac4) || m.u8(w + 0x8a6) !== 1) return 0;
        if (A.flag882Any(m, w, 6) & 0xffff) return 0;
      } else {
        if (A.flag882Any(m, w, 6) & 0xffff) return 0;
        if (w === m.u32(p + 0xac4) || m.u8(w + 0x8a6) !== 1) return 0;
      }
      return w;
    };
    const w = pick();
    if (w === 0) return wallTest(c, false, true);
    m.w32(p + 0xaac, w);
    nearManY(c, besideOrSecond(c, w));
    return c.tail();
  }

  // --- kinds 2, 3 and 4 -------------------------------------------------------
  //
  // Kinds 2 and 3 share their structure: a man of the other side to follow
  // (+0xaa8, on action 0x19b or set to run, 0x197 / 0x199), the spot shot for
  // the manager's two set-piece men (+0x8dc / +0x8e0 of the manager, 0x1b1),
  // a man picked up (0x197), else p's target point moved by the +0x882 role
  // bits; then (0092a521 / 0092bb07) runs of p's own side on 0x19b. Their
  // runs end in kind 4's code (0092d696, 0092d854, 0092dcd3).

  const SCRATCH_B = 0x00dbf11c;      // a second global the original keeps draws in
  const F1C = FRAME + 0x1c, F2C = FRAME + 0x2c, F30 = FRAME + 0x30;
  const RUN = 0x19b;

  // Which side of the goal centre (+0x80) the spot is, as seen from p's end
  // (the byte the original keeps in bl / esp+0x13).
  function spotSide(c) {
    const { m, p } = c;
    if (m.u8(p + 0x5b) !== 0) return m.i32(c.mt + 0x6e0) < m.i32(p + 0x80);
    return m.i32(c.mt + 0x6e0) > m.i32(p + 0x80);
  }

  // p on action 0x19b less than halfway through it (+0x24 start, +0x34 end).
  function midRun(c) {
    const { m, p } = c;
    if (m.i32(p + 0x8f4) !== RUN) return false;
    const t0 = m.i32(p + 0x24);
    const half = div((m.i32(p + 0x34) - t0) | 0, 2);
    return ((m.i32(m.u32(p + 0x68) + 0xb0) - t0) | 0) < half;
  }

  // 0092d696: p keeps his plan: the ten dwords from +0x8e4 back over
  // +0x8bc; the function returns without the tail.
  function keepPlan(c) {
    const { m, p } = c;
    for (let i = 0; i < 0x28; i += 4) m.w32(p + 0x8bc + i, m.u32(p + 0x8e4 + i));
  }

  // The man at MATCH+0x423f8 (the one who has the ball's run): from version
  // 0xd2 while his +0x988 is more than 16 ticks old the distance and the
  // angle get a further draw, else his action 0xcc takes up to 100 off the
  // distance; from 0xd2 the distance is at least 60.
  function chaserAdjust(c, d, a) {
    const { m, p } = c;
    const mt = m.u32(p + 0x68);
    const r = m.u32(mt + 0x423f8);
    if (r === 0) return [d, a];
    let fresh = false;
    if (m.u16(mt + 6) >= 0xd2) {
      const now = m.i32(mt + 0xb0);
      fresh = m.i32(r + 0x988) < ((now - 0x10) | 0);
    }
    if (fresh) {
      d = (d + rr(c, -0x64, 0x64)) | 0;
      a = wrapAngle((a + rr(c, -0x14, 0x14)) | 0);
    } else if (m.i32(r + 0x8f4) === 0xcc) d = (d - R.randLogged(m, p, 0x64)) | 0;
    if (m.u16(m.u32(p + 0x68) + 6) >= 0xd2 && d <= 0x3c) d = 0x3c;
    return [d, a];
  }

  // p's own target point (+0x8bc / +0x8c0) `d` along angle a from the spot,
  // y kept `margin` inside both ends; beyond 200 a run at paceA (state
  // 0x10), else 40 and 0x20000; action `code`. No tail.
  function runTo(c, a, d, margin, code) {
    const { m, p } = c;
    m.w32(p + 0x8bc, (B.spinDriftX(m, a, d) + m.i32(m.u32(p + 0x68) + 0x6e0)) | 0);
    let y = (B.spinDriftY(m, a, d) + m.i32(m.u32(p + 0x68) + 0x6e4)) | 0;
    m.w32(p + 0x8c0, y);
    if (y < margin) y = margin;
    else {
      const l = (m.i32(p + 0x78) - margin) | 0;
      if (y > l) y = l;
    }
    m.w32(p + 0x8c0, y);
    if (Mv.distanceTo(m, p, m.i32(p + 0x8bc), y, 1) > 0xc8) {
      m.w32(p + 0x8c4, Mv.paceA(m, p));
      m.w32(p + 0x8d8, 0x10);
    } else {
      m.w32(p + 0x8c4, 0x28);
      m.w32(p + 0x8d8, 0x20000);
    }
    m.w32(p + 0x8cc, code);
  }

  // The spot shot of a manager's set-piece man (0x1b1): `base` turned by a
  // draw of 10, 80..120 from the spot.
  function spotShot(c, base, margin) {
    const a = wrapAngle((base + rr(c, -0xa, 0xa)) | 0);
    const d = rr(c, 0x50, 0x78);
    return runTo(c, a, d, margin, 0x1b1);
  }

  // The cap of a wide run: half the watched man's +0xc08 (1 with none) plus
  // 9, in tens.
  function capC08(c, d) {
    const { m, p } = c;
    const w = m.u32(p + 0xac4);
    const lim = () => Math.imul((div(w !== 0 ? m.i32(w + 0xc08) : 1, 2) + 9) | 0, 10);
    return d < lim() ? d : lim();
  }

  // A run of p's own side for kinds 2 and 3: the angle (`up` / `down` by
  // p's end) turned by a draw of `spread`, the distance drawn lo..hi
  // (capped, `cap`), the 0x423f8 man's adjustments (`adjust`); 0x19b.
  function sideShot(c, up, down, spread, lo, hi, cap, adjust = true) {
    const base = c.m.u8(c.p + 0x5b) !== 0 ? up : down;
    let a = wrapAngle((base + rr(c, -spread, spread)) | 0);
    let d = rr(c, lo, hi);
    if (cap) d = capC08(c, d);
    if (adjust) [d, a] = chaserAdjust(c, d, a);
    return runTo(c, a, d, 0, RUN);
  }

  // The man w's position two ticks ahead (008c6af0) into the frame, and the
  // angle from there to the goal centre at p's own end.
  function runnerAngle(c, w) {
    const { m, p } = c;
    const t = (m.i32(m.u32(p + 0x68) + 0xb0) + 2) | 0;
    S.positionNoByte(m, w, FX, FY, F1C, F30, F2C, t);
    const cx = m.i32(p + 0x80);
    const e = Mv.endYUnflipped(m, p);
    return P.angleTo(m, c.x, c.y, cx, e);
  }

  function driftBy(c, a, amount) {
    c.x = (c.x + B.spinDriftX(c.m, a, amount)) | 0;
    c.y = (c.y + B.spinDriftY(c.m, a, amount)) | 0;
  }

  // The follower's step towards his goal: a third of +0xaa8's distance to
  // goal (00905080, kept in SCRATCH_B) below 180, else 60.
  function goalDrift(c, a) {
    const { m, p } = c;
    const tg = A.toGoal(m, m.u32(p + 0xaa8), false);
    m.w32(SCRATCH_B, tg);
    if (tg < 0xb4) {
      c.x = (c.x + B.spinDriftX(m, a, div(Math.imul(tg, 20), 60))) | 0;
      c.y = (c.y + B.spinDriftY(m, a, div(Math.imul(m.i32(SCRATCH_B), 20), 60))) | 0;
    } else driftBy(c, a, 0x3c);
  }

  // p follows +0xaa8 (`code`): his side byte, and he becomes the man picked up.
  function markRunner(c, code) {
    const { m, p } = c;
    c.act(code);
    m.w8(p + 0x8de, m.u8(m.u32(p + 0xaa8) + 0x830));
    m.w32(p + 0xaac, m.u32(p + 0xaa8));
  }

  // The manager's two counts +0x8c4 / +0x8c8 out of order.
  function managerBusy(c) {
    const g = c.m.u32(c.m.u32(c.p + 0x6c) + 0x444);
    return c.m.i32(g + 0x8c4) > c.m.i32(g + 0x8c8);
  }

  // A man picked up (00926620) when the period is more than 16 ticks old and
  // p's side does not take the kick (`pre`), not newer than the period and
  // passing `post`: p goes 40 goalwards of him (0x197).
  function pickBeside(c, pre, post) {
    const { m, p } = c;
    const per = Mv.match78(m, p);
    const lim = (m.i32(per + 0xa0) + 0x10) | 0;
    if (!(m.i32(m.u32(p + 0x68) + 0xb0) > lim) || m.u8(p + 0xaa7) !== 0 || !pre()) return false;
    const q = H.pickMan(m, p, 1);
    m.w32(p + 0xaac, q);
    if (q === 0) return false;
    const per2 = Mv.match78(m, p);
    if (m.i32(q + 0x24) < m.i32(per2 + 0xa0) || !post(q)) return false;
    besideMan(c, q, 0x28);
    c.act(0x197);
    return true;
  }

  // 0092a423 / 0092b86f / 0092e2d1: with the period more than 16 ticks old
  // and p wide (008f3dd0), +0xaa8 absent or more than 200 off the point, and
  // the man p presses (+0x8b4) more than 150 off: y moved 200 towards p's
  // end but not past 150 short of the spot nor 60 short of +0xaa8, and not
  // back past where it was. False when it does not apply.
  function wideClamp(c) {
    const { m, p } = c;
    const per = Mv.match78(m, p);
    const lim = (m.i32(per + 0xa0) + 0x10) | 0;
    if (!(m.i32(m.u32(p + 0x68) + 0xb0) > lim)) return false;
    if (!(A.flag882Wide(m, p) & 0xffff)) return false;
    const w = m.u32(p + 0xaa8);
    if (w !== 0) {
      const wy = m.i32(w + 0x4c), wx = m.i32(w + 0x48);
      if (B.distanceBetween(c.x, c.y, wx, wy) <= 0xc8) return false;
    }
    const py = m.i32((A.pressureField(m, p, 0x8b4, false) + 0x4c) >>> 0);
    const px = m.i32((A.pressureField(m, p, 0x8b4, false) + 0x48) >>> 0);
    if (B.distanceBetween(c.x, c.y, px, py) <= 0x96) return false;
    const y0 = c.y;
    if (m.u8(p + 0x5b) !== 0) {
      let y = (y0 + 0xc8) | 0;
      c.y = y;
      const s = (m.i32(m.u32(p + 0x68) + 0x6e4) - 0x96) | 0;
      if (y0 > (y < s ? y : s)) { y = y0; c.y = y; } else if (y >= s) { y = s; c.y = y; }
      const q = m.u32(p + 0xaa8);
      if (q === 0) return true;
      const s2 = (m.i32(q + 0x4c) - 0x3c) | 0;
      if (y0 > (y < s2 ? y : s2)) c.y = y0;
      else if (y >= s2) c.y = s2;
    } else {
      let y = (y0 - 0xc8) | 0;
      c.y = y;
      const s = (m.i32(m.u32(p + 0x68) + 0x6e4) + 0x96) | 0;
      if (y0 < (y > s ? y : s)) { y = y0; c.y = y; } else if (!(y > s)) { y = s; c.y = y; }
      const q = m.u32(p + 0xaa8);
      if (q === 0) return true;
      const s2 = (m.i32(q + 0x4c) + 0x3c) | 0;
      if (y0 < (y > s2 ? y : s2)) c.y = y0;
      else if (!(y > s2)) c.y = s2;
    }
    return true;
  }

  // The run target's y kept at least 180 from the end p faces: from y 0
  // up when +0x5b is set, else from the length (+0x78) down.
  function farInside(c) {
    const { m, p } = c;
    if (m.u8(p + 0x5b) !== 0) {
      if (c.y < 0xb4) c.y = 0xb4;
    } else {
      const l = (m.i32(p + 0x78) - 0xb4) | 0;
      if (l < c.y) c.y = l;
    }
  }

  // x and y each moved by a draw of 20, x kept 60 inside the touchlines
  // (+0x7c), y on the pitch.
  function jitter(c) {
    const { m, p } = c;
    c.x = (c.x + rr(c, -0x14, 0x14)) | 0;
    const y = (c.y + rr(c, -0x14, 0x14)) | 0;
    c.y = y;
    const x = c.x;
    if (x < 0x3c) c.x = 0x3c;
    else {
      const l = (m.i32(p + 0x7c) - 0x3c) | 0;
      if (x > l) c.x = l;
    }
    if (y < 0) c.y = 0;
    else if (y > m.i32(p + 0x78)) c.y = m.i32(p + 0x78);
  }

  // 0092a521 / 0092bb07, the start: x pulled a third of the way to the spot
  // for p with the +0x882 high bit of his side (008f3e90); the tail unless
  // his side takes it; his plan kept in the middle of a 0x19b run. True
  // when the block is over.
  function runPrefix(c, bl) {
    const { m, p } = c;
    if (A.flag882High(m, p, bl ? 0x100 : 0x400) & 0xffff) {
      if (m.u8(p + 0xaa7) === 0) { c.tail(); return true; }
      c.x = div((m.i32(m.u32(p + 0x68) + 0x6e0) + Math.imul(c.x, 2)) | 0, 3);
    }
    if (m.u8(p + 0xaa7) === 0) { c.tail(); return true; }
    if (midRun(c)) { keepPlan(c); return true; }
    return false;
  }

  // 0092a521 (kind 2): p's run on his side's restart: wide (008f3e10 for
  // his side, or the watched man's with 0x200) a long run, else for the
  // manager's man of that side (or the watched man who is, with 008f3e60)
  // a run near the spot.
  function after2(c, bl) {
    const { m, p } = c;
    if (runPrefix(c, bl)) return;
    const mask = bl ? 0x100 : 0x400;
    const wide = () => (bl ? sideShot(c, 0x5a, 0x10e, 0x1e, 0x78, 0xc8, true)
                           : sideShot(c, 0x10e, 0x5a, 0x1e, 0x78, 0xc8, true));
    if (H.wideLineMask(m, p, mask) & 0xffff) return wide();
    const w = m.u32(p + 0xac4);
    if (w !== 0 && (H.wideLineMask(m, w, mask) & 0xffff) && (H.wideLineMask(m, p, 0x200) & 0xffff)) return wide();
    const g = m.u32(m.u32(p + 0x6c) + 0x444);
    const v = m.u32(g + (bl ? 0x8dc : 0x8e0));
    if (v !== p) {
      if (w !== v) return c.tail();
      if (!(SK.flag38Line(m, p, mask) & 0xffff)) return c.tail();
    }
    return bl ? sideShot(c, 0x0a, 0xbe, 0xa, 0x96, 0xb4, false, false)
              : sideShot(c, 0x15e, 0xaa, 0xa, 0x96, 0xb4, false, false);
  }

  // K2 (00929bc1): kind 2.
  function kind2(c) {
    const { m, p } = c;
    const mt = c.mt;
    if (m.u8(mt + 0x1fc) !== 0) {
      // p's own target point straight into +0x8bc / +0x8c0, no tail: for
      // the other side's kick near p's own end, for the spot's x at his
      // end's y as the side taking it
      if (m.u8(p + 0xaa7) === 0) {
        const sy = m.i32(mt + 0x6e4), sx = m.i32(mt + 0x6e0);
        if (b8(A.nearOwnEnd(m, p, sy, 300))) {
          PT.positionTarget(m, p, sx, Mv.endYUnflipped(m, p), p + 0x8bc, p + 0x8c0, 1, 0);
          return;
        }
      }
      const sy = m.i32(mt + 0x6e4), sx = m.i32(mt + 0x6e0);
      PT.positionTarget(m, p, sx, sy, p + 0x8bc, p + 0x8c0, 0, 0);
      return;
    }
    const bl = spotSide(c);
    const up = () => m.u8(p + 0x5b) !== 0;
    const w = m.u32(p + 0xaa8);
    if (w !== 0 && m.u32(w + 0xac0) === 0 && m.i32(w + 0x8f4) === RUN) {
      let go = true;
      if ((A.flagWithLine(m, p, 0x882, 6) & 0xffff) || b8(A.nearFarEnd(m, p, m.i32(mt + 0x6e4), 300))) {
        const sy = m.i32(mt + 0x6e4), sx = m.i32(mt + 0x6e0);
        go = GT.distanceToTarget(m, p, m.i32(w + 0x48), m.i32(w + 0x4c), sx, sy) <= 0xfa;
      }
      if (go) {
        driftBy(c, runnerAngle(c, m.u32(p + 0xaa8)), 0x14);
        markRunner(c, 0x197);
        return after2(c, bl);
      }
    }
    if (m.u8(p + 0xaa7) === 0 && b8(Q.queryDA0(m, m.u32(p + 0x68)))) {
      const g = m.u32(m.u32(p + 0x6c) + 0x444);
      if (m.u32(g + (bl ? 0x8dc : 0x8e0)) === p) {
        // the base angle by whether the other manager's man of that side
        // is p's watched man
        const u = up();
        const g2 = m.u32(m.u32(p + 0x70) + 0x444);
        const w2 = m.u32(p + 0xac4);
        const same = m.u32(g2 + (bl ? 0x8e0 : 0x8dc)) === w2;
        const base = bl ? (u ? (same ? 0x78 : 0xa0) : (same ? 0x12c : 0x154))
                        : (u ? (same ? 0xf0 : 0xc8) : (same ? 0x3c : 0x14));
        return spotShot(c, base, 0);
      }
    }
    {
      const q = m.u32(p + 0xaa8);
      if (q !== 0 && m.u32(q + 0xac0) === 0) {
        const per = Mv.match78(m, p);
        if (m.i32(q + 0x24) >= m.i32(per + 0xa0) && m.u8(q + 0x8a6) === 1 && m.i32(q + 0x8f4) !== RUN &&
            q !== m.u32(p + 0xac4) && !managerBusy(c) &&
            (m.u8(p + 0xaa7) === 0 ||
             ((A.flagWithLine(m, p, 0x882, 6) & 0xffff) && b8(A.nearFarEnd(m, q, m.i32(q + 0x4c), 0x1c2))))) {
          goalDrift(c, runnerAngle(c, q));
          markRunner(c, 0x199);
          if (m.u8(p + 0xaa7) !== 0) farInside(c);
          else if (up()) {
            const l = (m.i32(p + 0x78) - 0x190) | 0;
            if (l < c.y) c.y = l;
          } else if (c.y < 0x190) c.y = 0x190;
          return after2(c, bl);
        }
      }
    }
    if (pickBeside(c, () => !(A.flagWithLine(m, p, 0x882, 6) & 0xffff), () => true)) {
      c.state(0x20000);
      takeSide(c);
      return after2(c, bl);
    }
    const mt2 = m.u32(p + 0x68);
    PT.positionTarget(m, p, m.i32(mt2 + 0x6e0), m.i32(mt2 + 0x6e4), FX, FY, 0, 0);
    const sy = () => m.i32(m.u32(p + 0x68) + 0x6e4);
    if (m.u8(p + 0xaa7) !== 0) {
      // the depth by p's role bits, then out of the box in front of the
      // goal he attacks (008f6b80)
      if (A.flag882Any(m, p, 6) & 0xffff) c.y = sy();
      else if ((Q8.hasFlag60(m, p) & 0xffff) && !(Mv.flag882(m, p) & 0xffff)) c.y = ((up() ? 0xc8 : -0xc8) + sy()) | 0;
      else if (Mv.flag882(m, p) & 0xffff) c.y = ((up() ? 0xfa : -0xfa) + sy()) | 0;
      else {
        const f = m.u16(p + 0x882);
        if (f & 8) c.y = ((up() ? 0x50 : -0x96) + sy()) | 0;
        else if (f & 0x38) c.y = ((up() ? 0x96 : -0x96) + sy()) | 0;
      }
      const s = sy();
      if (b8(G.inAttackedBox(m, p, m.i32(p + 0x80), s))) {
        if (up()) c.y = (c.y + ((0xb4 - s) | 0)) | 0;
        else c.y = (c.y + ((m.i32(p + 0x78) - s) | 0) - 0xb4) | 0;
      }
      jitter(c);
      return after2(c, bl);
    }
    if (wideClamp(c)) return after2(c, bl);
    const any = A.flag882Any(m, p, 6) & 0xffff;
    const u = up();
    if (any) {
      // within the team's line (+0x578), 250 off the spot and 30 off p's
      // line, all towards p's end
      const y = c.y;
      const s0 = sy();
      if (u) {
        const v = (s0 - 0xfa) | 0, l = (m.i32(p + 0x84) - 0x1e) | 0;
        let mn = v < y ? v : y;
        if (l < mn) mn = l;
        const t = m.i32(m.u32(p + 0x6c) + 0x578);
        c.y = t > mn ? t : mn;
      } else {
        const v = (s0 + 0xfa) | 0, l = (m.i32(p + 0x84) + 0x1e) | 0;
        let mx = v > y ? v : y;
        if (l > mx) mx = l;
        const t = m.i32(m.u32(p + 0x6c) + 0x578);
        c.y = t < mx ? t : mx;
      }
    } else {
      const t = m.i32(m.u32(p + 0x6c) + 0x578);
      if (u) {
        const v = (sy() - 0x12c) | 0, k = (t + 0x78) | 0;
        const mx = v > k ? v : k;
        if (mx > c.y) c.y = mx;
      } else {
        const v = (sy() + 0x12c) | 0, k = (t - 0x78) | 0;
        const mn = v < k ? v : k;
        if (mn < c.y) c.y = mn;
      }
    }
    return after2(c, bl);
  }

  // 0092bb07 (kind 3): p's run on his side's restart by the first of his
  // role tests that holds (008f3e10, 008f3e60, 008f3ee0, 008f3e90 for his
  // side of the spot).
  function after3(c, bl) {
    const { m, p } = c;
    if (runPrefix(c, bl)) return;
    if (bl) {
      if (H.wideLineMask(m, p, 0x100) & 0xffff) return sideShot(c, 0x7d, 0x131, 0xa, 0x78, 0xb4, true);
      if (SK.flag38Line(m, p, 0x100) & 0xffff) return sideShot(c, 0x5a, 0x10e, 0xa, 0x96, 0xc8, false);
      if (SK.flag30(m, p, 0x80) & 0xffff) return sideShot(c, 0x14, 0xc8, 0xa, 0x96, 0xc8, false);
      if (A.flag882High(m, p, 0x100) & 0xffff) return sideShot(c, 0x37, 0xeb, 0xa, 0x96, 0xc8, false);
    } else {
      if (H.wideLineMask(m, p, 0x400) & 0xffff) return sideShot(c, 0xeb, 0x37, 0xa, 0x78, 0xb4, true);
      if (SK.flag38Line(m, p, 0x400) & 0xffff) return sideShot(c, 0x10e, 0x5a, 0xa, 0x96, 0xc8, false);
      if (SK.flag30(m, p, 0x800) & 0xffff) return sideShot(c, 0x154, 0xa0, 0xa, 0x96, 0xc8, false);
      if (A.flag882High(m, p, 0x400) & 0xffff) return sideShot(c, 0x131, 0x7d, 0xa, 0x96, 0xc8, false);
    }
    return c.tail();
  }

  // Kind 3's y for a wide player of the other side's restart: not beyond
  // p's line less 30, the point (min / max by end) or the farther of 250
  // short of the spot and 200 from p's own end.
  function clampEnds3(c) {
    const { m, p } = c;
    const E = () => Mv.endYUnflipped(m, p);
    const y0 = c.y;
    if (m.u8(p + 0x5b) !== 0) {
      const s = (m.i32(m.u32(p + 0x68) + 0x6e4) - 0xfa) | 0;
      const e = (E() + 0xc8) | 0;
      const a = s > e ? s : e;
      let v = a < y0 ? a : y0;
      const l = (m.i32(p + 0x84) - 0x1e) | 0;
      if (l < v) v = l;
      c.y = v;
    } else {
      const s = (m.i32(m.u32(p + 0x68) + 0x6e4) + 0xfa) | 0;
      const e = (E() - 0xc8) | 0;
      const a = s < e ? s : e;
      let v = a > y0 ? a : y0;
      const l = (m.i32(p + 0x84) + 0x1e) | 0;
      if (l > v) v = l;
      c.y = v;
    }
  }

  // K3 (0092ae0a): kind 3.
  function kind3(c) {
    const { m, p } = c;
    const mt = c.mt;
    const bl = spotSide(c);
    const up = () => m.u8(p + 0x5b) !== 0;
    const w = m.u32(p + 0xaa8);
    if (w !== 0 && m.u32(w + 0xac0) === 0 && m.i32(w + 0x8f4) === RUN) {
      let go = true;
      if ((A.flagWithLine(m, p, 0x882, 6) & 0xffff) && !b8(A.nearFarEnd(m, w, m.i32(w + 0x4c), 300)) &&
          !((Mv.flag882(m, w) & 0xffff) && b8(A.nearFarEnd(m, w, m.i32(w + 0x4c), 0x1c2)))) {
        const mt2 = m.u32(p + 0x68);
        const sy = m.i32(mt2 + 0x6e4), sx = m.i32(mt2 + 0x6e0);
        const d = GT.distanceToTarget(m, p, m.i32(w + 0x48), m.i32(w + 0x4c), sx, sy);
        // the original hands 008f6e00 the spot's x where it takes a y
        const lim = b8(A.nearOwnEnd(m, p, sx, 0x1c2)) ? 0x96 : 0x3c;
        go = !(d > lim);
      }
      if (go) {
        const a = runnerAngle(c, m.u32(p + 0xaa8));
        let amt = 0x14;
        if (A.flag882Any(m, p, 6) & 0xffff) {
          // half the distance to the own side's back man (+0x52c) in y, 20
          // at least, 40 at most with a draw on +0xba4
          const y = c.y;
          const back = () => m.i32(m.u32(m.u32(p + 0x6c) + 0x52c) + 0x4c);
          const t = back();
          if (up() ? y > t : y < t) {
            const d1 = (y - t) | 0;
            m.w32(ABS_SCRATCH, d1);
            if (div(abs(d1), 2) < 0x14) m.w32(SCRATCH_B, 0x14);
            else {
              const d2 = (y - back()) | 0;
              m.w32(ABS_SCRATCH, d2);
              m.w32(SCRATCH_B, div(abs(d2), 2));
            }
            if (A.roll(m, p, 0xba4, 10) !== 0 && m.i32(SCRATCH_B) >= 0x28) m.w32(SCRATCH_B, 0x28);
            amt = -1;
          }
        }
        if (amt < 0) {
          c.x = (c.x + B.spinDriftX(m, a, m.i32(SCRATCH_B))) | 0;
          c.y = (c.y + B.spinDriftY(m, a, m.i32(SCRATCH_B))) | 0;
        } else driftBy(c, a, amt);
        markRunner(c, 0x197);
        return after3(c, bl);
      }
    }
    if (m.u8(p + 0xaa7) === 0 && b8(Q.queryDA0(m, mt))) {
      const g = m.u32(m.u32(p + 0x6c) + 0x444);
      if (m.u32(g + (bl ? 0x8dc : 0x8e0)) === p) {
        const cx = m.i32(p + 0x80);
        const mt2 = m.u32(p + 0x68);
        const e = Mv.endYUnflipped(m, p);
        return spotShot(c, P.angleTo(m, m.i32(mt2 + 0x6e0), m.i32(mt2 + 0x6e4), cx, e), 0);
      }
    }
    {
      const q = m.u32(p + 0xaa8);
      if (q !== 0 && m.u32(q + 0xac0) === 0) {
        const per = Mv.match78(m, p);
        if (m.i32(q + 0x24) >= m.i32(per + 0xa0) && m.u8(q + 0x8a6) === 1 && m.i32(q + 0x8f4) !== RUN &&
            q !== m.u32(p + 0xac4) && !b8(A.nearOwnEnd(m, q, m.i32(q + 0x4c), 0x1c2)) && !managerBusy(c)) {
          const mt2 = m.u32(p + 0x68);
          const sy = m.i32(mt2 + 0x6e4), sx = m.i32(mt2 + 0x6e0);
          if (GT.distanceToTarget(m, p, m.i32(q + 0x48), m.i32(q + 0x4c), sx, sy) < 0xc8) {
            goalDrift(c, runnerAngle(c, m.u32(p + 0xaa8)));
            markRunner(c, 0x199);
            if (m.u8(p + 0xaa7) !== 0) farInside(c);
            else if (A.flag882Any(m, p, 6) & 0xffff) clampEnds3(c);
            return after3(c, bl);
          }
        }
      }
    }
    if (pickBeside(c, () => (m.u8(p + 0x882) & 0x38) !== 0, () => true)) {
      c.state(0x20000);
      takeSide(c);
      return after3(c, bl);
    }
    {
      const mt2 = m.u32(p + 0x68);
      const kick = m.u8(p + 0xaa7);
      PT.positionTarget(m, p, m.i32(mt2 + 0x6e0), m.i32(mt2 + 0x6e4), FX, FY, kick, 0);
    }
    if (m.u8(p + 0xaa7) !== 0) {
      if (m.u8(p + 0x882) & 0x38) {
        // the original points this call's y at the second point's slot
        const mt2 = m.u32(p + 0x68);
        PT.positionTarget(m, p, m.i32(mt2 + 0x6e0), m.i32(mt2 + 0x6e4), FX, FY2, 1, 0);
      }
      const mt2 = m.u32(p + 0x68);
      const sx = m.i32(mt2 + 0x6e0), sy = m.i32(mt2 + 0x6e4);
      const spotY = () => m.i32(m.u32(p + 0x68) + 0x6e4);
      const far = () => {
        const d = (c.x - sx) | 0;
        m.w32(ABS_SCRATCH, d);
        return abs(d) > 0xc8;
      };
      const roles = (n8, n38) => {
        const f = m.u16(p + 0x882);
        if (f & 8) c.y = (n8 + spotY()) | 0;
        else if (f & 0x38) c.y = (n38 + spotY()) | 0;
      };
      if (b8(A.nearFarEnd(m, p, sy, 0x1c2)) && !(Mv.flag882(m, p) & 0xffff)) {
        if ((A.flag882Wide(m, p) & 0xffff) && far()) c.y = ((up() ? -0x64 : 0x64) + spotY()) | 0;
        else if (Q8.hasFlag60(m, p) & 0xffff) c.y = ((up() ? 0x32 : -0x32) + spotY()) | 0;
        else roles(up() ? -0x78 : -0x96, up() ? -0x50 : 0x50);
      } else if ((A.flag882Wide(m, p) & 0xffff) && far()) c.y = ((up() ? 0x50 : -0x50) + spotY()) | 0;
      else if (A.flag882Any(m, p, 6) & 0xffff) c.y = spotY();
      else if (Q8.hasFlag60(m, p) & 0xffff) c.y = ((up() ? 0xc8 : -0xc8) + spotY()) | 0;
      else roles(up() ? 0x50 : -0x96, up() ? 0x96 : -0x96);
      if (m.u8(m.u32(m.u32(p + 0x6c) + 0x444) + 0x880) !== 0) c.y = (c.y + (up() ? -0x78 : 0x78)) | 0;
      jitter(c);
      return after3(c, bl);
    }
    if (wideClamp(c)) return after3(c, bl);
    if (A.flag882Any(m, p, 6) & 0xffff) clampEnds3(c);
    return after3(c, bl);
  }

  // Kind 4's orders of p's side (+0xc74), for the spot on his side of the
  // goal centre (bl, first) or the other: [up, down, lo, hi] runs by
  // +0xb10 / +0xb14.
  const OWN4 = [
    { b1: 0x80, a1: 0x6a6, b2: 0x100, a2: 0x6a7, link: 0x20, code: 0x6a8, chase: 0x6aa, b3: 0x220, a3: 0x6a9,
      b4: 0x40, sel: 0xb10, shots: { 1: [0x32, 0xe6, 0x78, 0x96], 2: [0x96, 0x14a, 0x96, 0xc8], 3: [0x50, 0x104, 0x78, 0xb4] } },
    { b1: 0x4000, a1: 0x70a, b2: 0x8000, a2: 0x70b, link: 0x1000, code: 0x70c, chase: 0x70e, b3: 0x11000, a3: 0x70d,
      b4: 0x2000, sel: 0xb14, shots: { 1: [0x136, 0x82, 0x78, 0xb4], 2: [0xd2, 0x1e, 0x78, 0x96], 3: [0x118, 0x64, 0x96, 0xc8] } },
  ];

  // A kind 4 run of p's side: the distance drawn, the 0x423f8 man's
  // adjustments, the angle turned by a draw of 10; 0x19b.
  function ownShot(c, s) {
    const up = c.m.u8(c.p + 0x5b) !== 0;
    let a = up ? s[0] : s[1];
    let d = rr(c, s[2], s[3]);
    [d, a] = chaserAdjust(c, d, a);
    a = wrapAngle((a + rr(c, -0xa, 0xa)) | 0);
    return runTo(c, a, d, 0x28, RUN);
  }

  // Kind 4 with p's side taking it.
  function ownOrders4(c, team, o) {
    const { m, p } = c;
    const c74 = m.u32(p + 0xc74);
    if (c74 & o.b1) {
      const cx = m.i32(p + 0x80);
      c.x = (rr(c, -0x3c, 0x3c) + cx) | 0;
      const up = m.u8(p + 0x5b) !== 0;
      const r = rr(c, 0x16, 0x1e);
      c.y = up ? (m.i32(p + 0x78) - Math.imul(r, 10)) | 0 : Math.imul(r, 10);
      c.state(2);
      c.act(o.a1);
      return c.tail();
    }
    if (c74 & o.b2) {
      const sx = m.i32(m.u32(p + 0x68) + 0x6e0);
      c.x = sx > m.i32(p + 0x48) ? (m.i32(p + 0x80) + 0x3c) | 0 : (m.i32(p + 0x80) - 0x3c) | 0;
      c.y = m.u8(p + 0x5b) !== 0 ? (m.i32(p + 0x78) - 0x28) | 0 : 0x28;
      c.state(2);
      c.act(o.a2);
      return c.tail();
    }
    const mark = () => AP.restartMarkTarget(m, p) | 0;
    let orders;
    if (mark() > 0 && mark() <= m.i32(team + 0x57c)) orders = true;
    else orders = (c74 & o.link) !== 0 && mark() <= m.i32(team + 0x57c);
    if (orders) {
      if (m.u32(p + 0x890) === 0) {
        AP.linkTaker(m, p, 0, o.link);
        const q = m.u32(p + 0x890);
        if (q !== 0 && m.u32(p + 0x894) === 0) H.pairWith(m, q, p);
      }
      if (mark() === 1 && m.i32(m.u32(p + 0x6c) + 0x57c) > 1) {
        // the opponents' mean x; y a quarter of the way from their back
        // man (at most 120 past p's line) to p's far end
        c.x = H.meanX(m, m.u32(p + 0x70));
        const up = m.u8(p + 0x5b) !== 0;
        const line = m.i32(p + 0x84);
        let t = m.i32(m.u32(m.u32(p + 0x70) + 0x530) + 0x4c);
        if (up) {
          const l = (line + 0x78) | 0;
          if (!(t < l)) t = l;
        } else {
          const l = (line - 0x78) | 0;
          if (!(t > l)) t = l;
        }
        c.y = div((Mv.endYFlipped(m, p) + Math.imul(t, 3)) | 0, 4);
        c.state(0x800);
        c.act(o.code);
        return c.tail();
      }
      c.state(0x20000);
      c.act(o.code);
      const mt = m.u32(p + 0x68);
      PO.formationPoint(m, p, m.i32(mt + 0x6e0), m.i32(mt + 0x6e4), FX, FY, 1, 0);
      c.x = div((m.i32(p + 0x80) + Math.imul(c.x, 2)) | 0, 3);
      return pickChaser(c, o.chase, false);
    }
    if (c74 & o.b3) {
      const cx = m.i32(p + 0x80);
      c.x = (rr(c, -0x3c, 0x3c) + cx) | 0;
      c.y = m.u8(p + 0x5b) !== 0 ? (m.i32(p + 0x78) - 0xb4) | 0 : 0xb4;
      c.state(2);
      c.act(o.a3);
      return c.tail();
    }
    if (!b8(Q.queryDA0(m, m.u32(p + 0x68)))) return c.tail();
    if ((m.u32(p + 0xc74) & o.b4) === 0) return c.tail();
    if (midRun(c)) return keepPlan(c);
    const s = o.shots[m.i32(p + o.sel)];
    if (!s) return c.tail();
    return ownShot(c, s);
  }

  // Kind 4 with the other side taking it.
  function otherSide4(c, bl, team) {
    const { m, p } = c;
    const g = m.u32(team + 0x444);
    if (m.u32(g + (bl ? 0x8dc : 0x8e0)) === p && b8(Q.queryDA0(m, m.u32(p + 0x68)))) {
      const up = m.u8(p + 0x5b) !== 0;
      return spotShot(c, bl ? (up ? 0x73 : 0x127) : (up ? 0xf5 : 0x41), 0x28);
    }
    // the team's set-piece runner (+0x59c) with no partner becomes p's
    // partner when p is within 250 (350 for a p with 008cd5c0 and a runner
    // with 008f3f10) of the runner's target point; p then takes his place
    {
      const q = m.u32(m.u32(p + 0x6c) + 0x59c);
      if (q !== 0 && m.u32(p + 0x890) === 0 && q !== p && m.u32(q + 0x894) === 0) {
        const f4 = m.i32(p + 0x8f4);
        if (f4 !== RUN && f4 !== 0x19c && A.roll(m, p, 0xbf4, 2) !== 0) {
          RT.targetPoint(m, m.u32(m.u32(p + 0x6c) + 0x59c), FX, FY, 1);
          const d = Mv.distanceTo(m, p, c.x, c.y, 1);
          let lim = 0xfa;
          if ((A.flag882Any(m, p, 0xf) & 0xffff) &&
              (A.flagWithLine(m, m.u32(m.u32(p + 0x6c) + 0x59c), 0x898, 6) & 0xffff)) lim = 0x15e;
          m.w32(SCRATCH_B, lim);
          if (d < lim) {
            H.pairWith(m, p, m.u32(m.u32(p + 0x6c) + 0x59c));
            m.w8(p + 0xa95, 0);
            m.w32(p + 0xaac, 0);
            if (A.flag882Any(m, p, 0xf) & 0xffff) m.w32(m.u32(p + 0x6c) + 0x59c, p);
          }
        }
      }
    }
    const boxed = w => b8(A.farBox(m, w, m.i32(p + 0x80), m.i32(w + 0x3c), 0xb4, 0xdc));
    if (m.u32(p + 0xaa8) !== 0) {
      // follow +0xaa8 on his 0x19b run (0x197)
      const per = Mv.match78(m, p);
      if (m.i32(m.u32(p + 0xaa8) + 0x24) >= m.i32(per + 0xa0) && b8(Q.queryDA0(m, m.u32(p + 0x68)))) {
        const w = m.u32(p + 0xaa8);
        if (m.i32(w + 0x8f4) === RUN && boxed(w) && m.u32(w + 0xac0) === 0) {
          let go = true;
          if (A.flagWithLine(m, p, 0x882, 6) & 0xffff) {
            const mt = m.u32(p + 0x68);
            const sy = m.i32(mt + 0x6e4), sx = m.i32(mt + 0x6e0);
            go = GT.distanceToTarget(m, p, m.i32(w + 0x48), m.i32(w + 0x4c), sx, sy) < 0xc8;
          }
          if (go) {
            driftBy(c, runnerAngle(c, m.u32(p + 0xaa8)), 0x14);
            markRunner(c, 0x197);
            return c.tail();
          }
        }
      }
    }
    if (m.u32(p + 0xaa8) !== 0) {
      // or stay with him goalwards (0x199)
      const per = Mv.match78(m, p);
      if (m.i32(m.u32(p + 0xaa8) + 0x24) >= m.i32(per + 0xa0) && b8(Q.queryDA0(m, m.u32(p + 0x68)))) {
        const w = m.u32(p + 0xaa8);
        if (m.u8(w + 0x8a6) === 1 && m.i32(w + 0x8f4) !== RUN && w !== m.u32(p + 0xac4) && boxed(w) &&
            m.u32(w + 0xac0) === 0 && !b8(A.nearOwnEnd(m, w, m.i32(w + 0x4c), 0x1c2)) && !managerBusy(c) &&
            (A.flag882Any(m, p, 6) & 0xffff)) {
          goalDrift(c, runnerAngle(c, w));
          markRunner(c, 0x199);
          if (m.u8(p + 0x5b) !== 0) {
            const s = (c.spotY() - 0xfa) | 0, l = (m.i32(p + 0x84) - 0x1e) | 0;
            const lo = s < l ? s : l;
            if (lo > c.y) c.y = lo;
          } else {
            const s = (c.spotY() + 0xfa) | 0, l = (m.i32(p + 0x84) + 0x1e) | 0;
            const hi = s > l ? s : l;
            if (hi < c.y) c.y = hi;
          }
          if (m.u8(p + 0xaa7) !== 0) farInside(c);
          return c.tail();
        }
      }
    }
    if (pickBeside(c, () => true, q => {
      if (!(A.flagWithLine(m, p, 0x882, 6) & 0xffff)) return true;
      const f = m.i32(q + 0x8f4);
      return f === 0x70d || f === 0x6a9;
    })) {
      c.state(b8(Q.queryDA0(m, m.u32(p + 0x68))) ? 0x10 : 0x20000);
      takeSide(c);
      return c.tail();
    }
    if (wideClamp(c)) return c.tail();
    if (!(H.wideNoLine(m, p) & 0xffff)) return c.tail();
    // a wide man stays 250 off the spot and 300 off p's own end
    if (m.u8(p + 0x5b) !== 0) {
      const v = (c.spotY() - 0xfa) | 0;
      const mn = v < 0x12c ? v : 0x12c;
      if (mn > c.y) c.y = mn;
    } else {
      const v = (c.spotY() + 0xfa) | 0;
      const l = (m.i32(p + 0x78) - 0x12c) | 0;
      const mx = v > l ? v : l;
      if (mx < c.y) c.y = mx;
    }
    return c.tail();
  }

  // K4 (0092c91a): kind 4.
  function kind4(c) {
    const { m, p } = c;
    const bl = spotSide(c);
    const kick = m.u8(p + 0xaa7);
    PT.positionTarget(m, p, m.i32(c.mt + 0x6e0), m.i32(c.mt + 0x6e4), FX, FY, kick, 0);
    // a sixth of the way to the spot, a third with the +0x882 high bit of
    // his side when his side takes it
    const x = div((Math.imul(c.x, 5) + c.spotX()) | 0, 6);
    c.x = x;
    if ((A.flag882High(m, p, bl ? 0x100 : 0x400) & 0xffff) && m.u8(p + 0xaa7) !== 0) {
      c.x = div((c.spotX() + Math.imul(x, 2)) | 0, 3);
    }
    const taker = m.u32(m.u32(p + 0x68) + 0x5ec0);
    const team = m.u32(p + 0x6c);
    if (taker === team) return ownOrders4(c, team, OWN4[bl ? 0 : 1]);
    return otherSide4(c, bl, team);
  }

  // The case block for `kind` (1..15 but 5, 6, 15), from the switch; false
  // for a kind not ported yet.
  function runKind(m0, p, mt, kind) {
    const c = new Run(m0, p, mt);
    switch (kind) {
      case 1: case 10: kindGoalKick(c); return true;
      case 9: kind9(c); return true;
      case 7: kind7(c); return true;
      case 8: kind8(c); return true;
      case 12: kind12(c); return true;
      case 11: kind11(c); return true;
      case 13: kindMark(c, false); return true;
      case 14: kindMark(c, true); return true;
      case 2: kind2(c); return true;
      case 3: kind3(c); return true;
      case 4: kind4(c); return true;
      default: return false;
    }
  }

  const api = { runKind, FRAME, ABS_SCRATCH };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMRestartKinds = api;
})(this);
