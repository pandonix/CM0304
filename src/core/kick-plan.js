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
// Every label is ported (P3-B3). The run loop still throws "not ported"
// for a label without a case, so a gap shows as uncovered in the shadow.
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
  const FL = node ? require('./fourd-leaves.js') : root.CMFourDLeaves;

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
    return ((tenthsHigh(x0, y0, x1, y1) & 0xffff0000) | h) | 0;
  }
  // The y offset in tenths the heading table is read with (008d05d0 and
  // 008c6410 work it out the same way), for the high word of their eax.
  function tenthsHigh(x0, y0, x1, y1) {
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
    return b;
  }

  // 008c6410 (Mv.headingTo) as the full eax: the heading (its table
  // column is clamped to 0..400, so the high word is 0), or on the
  // person's spot +0x50 over the high word of y.
  function headingToFull(m, p, x, y) {
    x |= 0; y |= 0;
    const px = m.i32(p + 0x48), py = m.i32(p + 0x4c);
    const h = Mv.headingTo(m, p, x, y);
    if (x === px && y === py) return ((y & 0xffff0000) | h) | 0;
    return h;
  }

  // 008d0750 (G.angleToNudged) as the full eax: the plain heading in ax;
  // above it the high word of the table index (a * 400 + b), or, when the
  // nudged answer was written, of the `out` pointer: a stack address in
  // the original, the test machine's stack (STACK_HI) here. Only the frame
  // keeps the high word (its users take the heading as a short). On equal
  // points ax is 0 over the high word of x0.
  const STACK_HI = 0x300f0000;
  function nudge(d) {
    switch (d % 10) {
      case -6: case -5: case 4: return true;
      case -4: case 5: case 6: return true;
      default: return false;
    }
  }
  function nudgedFull(m, x0, y0, x1, y1, out) {
    x0 |= 0; y0 |= 0; x1 |= 0; y1 |= 0;
    const h = G.angleToNudged(m, x0, y0, x1, y1, out) & 0xffff;
    if (x0 === x1 && y0 === y1) return (x0 & 0xffff0000) | 0;
    const dx = (x1 - x0) | 0, dy = (y1 - y0) | 0;
    let nudged = nudge(dx) || nudge(dy);
    let a = tenths(dx), b = tenths(dy);
    let scale = false;
    if (a !== 0) {
      if (b === 0 && y0 !== y1 && (a > 0 ? a : -a | 0) < 0x14) scale = true;
    } else {
      let loop = true;
      if (b !== 0 && x0 !== x1 && (b > 0 ? b : -b | 0) < 0x14) { scale = true; loop = false; }
      if (loop) {
        let sx = 0, sy = 0;
        while (b === 0) {
          sx = (sx + Math.imul(dx, 5)) | 0;
          sy = (sy + Math.imul(dy, 5)) | 0;
          a = tenths(sx);
          b = tenths(sy);
          nudged = false;
          if (a !== 0) break;
        }
      }
    }
    if (scale) {
      a = tenths(Math.imul(dx, 5));
      b = tenths(Math.imul(dy, 5));
      nudged = false;
    }
    if (nudged) return (STACK_HI | h) | 0;
    // eax still holds b (the rounded tenths of dy) when 008d0750 writes the
    // heading into ax (8d0950: ecx = a * 400 + b is only the table index),
    // so the high word is b's.
    return ((b & 0xffff0000) | h) | 0;
  }

  // 008d1a70 (Q.bisect, side 0) as the full eax: half the difference
  // added to the full dword of the heading it starts from.
  function bisectFull(m, a, b) {
    Q.bisect(m, a, b, 0);
    let s = (i16(a) - i16(b)) | 0;
    if (!(s > 0)) s = -s | 0;
    let base;
    if (i16(s) > 0xb4) { s = (0x168 - s) | 0; base = i16(a) > i16(b) ? a : b; }
    else base = i16(a) < i16(b) ? a : b;
    let r = (div(i16(s), 2) + base) | 0;
    if (i16(r) < 0) r = (r + 0x168) | 0;
    if (i16(r) > 0x167) r = (r - 0x168) | 0;
    return r;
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
  // With dump+0xfc's top bit set it also stops at the first of the labels
  // in dump+4/+8/+0xc it reaches (0 = none) and writes the whole frame
  // (0x10..0xd3), the label to dump+0xe0 and, by the mask in dump+0xfc's
  // low bits (1 ebx, 2 ebp, 4 edi), those registers to dump+0xe4.. (the
  // tools/match-oracle/groups_p3k1.py stop probes).
  function resumePlan(m, p, arg, probe) {
    const F = new Frame();
    const d = probe.dump >>> 0;
    for (let o = 0x10; o < 0xd4; o++) F.b.setUint8(o, m.u8((d + o) >>> 0));
    F.b.setInt32(0xd8, arg | 0, true);
    const r = k => m.i32((d + 0xe4 + 4 * k) >>> 0);
    const flags = m.u32((d + 0xfc) >>> 0);
    const stops = (flags & 0x80000000) ? [4, 8, 0xc].map(o => m.u32((d + o) >>> 0)).filter(a => a !== 0) : null;
    const regs = { ebx: r(0), ebp: r(1), edi: r(2), eax: r(3), ecx: r(4) };
    const at = run(m, p, F, m.u32((d + 0xe0) >>> 0), regs, stops);
    if (at === 0) return;
    if (stops && stops.includes(at)) {
      for (let o = 0x10; o < 0xd4; o++) m.w8((d + o) >>> 0, F.u8(o));
      m.w32((d + 0xe0) >>> 0, at);
      ['ebx', 'ebp', 'edi'].forEach((n, k) => { if (flags & (1 << k)) m.w32((d + 0xe4 + 4 * k) >>> 0, regs[n]); });
      return;
    }
    return frontierStop(m, F, probe, at);
  }

  // The code after P0 as a loop over labels (original addresses); a label
  // without code is not ported yet: run returns it (0 when the function
  // returned).
  function run(m, p, F, start, regs, stops) {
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
    // 00937db1-00937e3a: the hold (F+0x58) and dribble (ebx, F+0x60)
    // figures capped at lim, then at 1000 (no receiver, no room) or 500
    // less the run-up squared.
    const capRun = lim => {
      const plain = ebp === 0 && F.u8(0x21) === 0;
      const r = F.i32(0x1c), sq = (0x1f4 - Math.imul(r, r)) | 0;
      const lim2 = plain ? 0x3e8 : sq;
      if (F.i32(0x58) >= lim) F.w32(0x58, lim2);
      if (ebx >= lim2) { ebx = lim2; F.w32(0x60, ebx); }
      return ebp !== 0 ? 0x937f0c : 0x937e42;
    };
    // Stand still on the ball and shield it (+0x8cc 0xd0) from this tick.
    const holdStill = () => {
      m.w32(p + 0x8cc, 0xd0);
      m.w32(p + 0x8bc, m.i32(p + 0x48));
      m.w32(p + 0x8c0, m.i32(p + 0x4c));
      m.w32(p + 0x8c4, -1);
      m.w32(p + 0x8c8, -1000);
      m.w32(p + 0x8d4, m.i32(mt() + 0xb0));
      return 0;
    };
    // 0093861b-00938796: the direction flag +0x8d8 of a run with the ball.
    const runDirection = () => {
      if (m.u8(p + 0x882) & 1) return 0x80;
      if (A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) return 0x200000;
      const offGoal = () => {
        const x = m.i32(p + 0x80);
        const h = Mv.headingTo(m, p, x, Mv.endYUnflipped(m, p));
        return i16(B.headingDifference(m, m.u16(p + 0x50), h)) > 0x28;
      };
      if (!(A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) && KH.instrHigh800(m, p) !== 0 && offGoal()) return 0x100;
      if ((Mv.flag882(m, p) & 0xffff) && !(A.shortOf84(m, p, m.i32(p + 0x4c)) & 0xff) && offGoal()) return 0x100;
      if (m.u8(p + 0xb28) !== 0) return 0x80000;
      {
        const y = m.i32(p + 0x84), x = m.i32(p + 0x80);
        const h = Mv.headingTo(m, p, x, y);
        if (!(i16(B.headingDifference(m, m.u16(p + 0x50), h)) > 0x28)) return 0x80;
      }
      m.w32(TEMP_B, A.rollBa0(m, p));
      m.w32(TEMP_A, roll(m, p, 0x14));
      if (A.nearOwnEnd(m, p, m.i32(p + 0x4c), 0x1c2) & 0xff) return 0x80000;
      if (!(i16(B.headingDifference(m, m.u16(p + 0x50), fl() ? 0 : 0xb4)) > 0x14)) return 0x80000;
      if (m.u8(m.u32(m.u32(p + 0x6c) + 0x444) + 0x880) === 0) return 0x80;
      return m.i32(TEMP_B) > m.i32(TEMP_A) ? 0x80 : 0x80000;
    };
    // 00938c56 / 00938df1: the point (F+0xb8, F+0xbc) within 10 of
    // (ebp, y) on both axes (abs() through the scratch global).
    const nearSpot = y => absd((F.i32(0xb8) - ebp) | 0) < 0xa && absd((F.i32(0xbc) - y) | 0) < 0xa;
    // 0093a038: the urgency +0x8c8 from a figure v; the function returns.
    const tail8c8 = v => {
      m.w32(p + 0x8c8, (div(m.i32(p + 0x9bc), 2) + Math.imul(v, 10)) | 0);
      return 0;
    };
    const finBec5 = () => {
      m.w32(p + 0x8c4, KH.paceWithBec(m, p));
      m.w32(p + 0x8c8, (Math.imul((F.i32(0x40) - 5) | 0, 0xf) + m.i32(p + 0x9bc)) | 0);
      return 0;
    };
    const fin25 = () => {
      const e = A.pressureField(m, p, 0x8b0, false);
      m.w32(p + 0x8c8, (Math.imul((F.i32(0x40) - 0x19) | 0, 0xf) + m.i32(p + 0x9bc) - e) | 0);
      return 0;
    };
    // Run with the ball (+0x8cc 0xca) in direction d8; the urgency +0x8c8
    // from three rolls, the error and the pressure squared.
    const runTail = d8 => {
      m.w32(p + 0x8bc, m.i32(p + 0x48));
      m.w32(p + 0x8c0, m.i32(p + 0x4c));
      m.w32(p + 0x8c4, -1);
      m.w32(p + 0x8d8, d8);
      m.w32(p + 0x8cc, 0xca);
      m.w32(p + 0x8c8, (Math.imul(A.roll(m, p, 0xbb8, 2), 10) + m.i32(p + 0x9bc)) | 0);
      { const r = A.roll(m, p, 0xbd0, 2); m.w32(p + 0x8c8, (m.i32(p + 0x8c8) + Math.imul(r, 10)) | 0); }
      { const r = A.roll(m, p, 0x34c, 2); m.w32(p + 0x8c8, (m.i32(p + 0x8c8) + Math.imul(r, 10)) | 0); }
      const e1 = A.pressureField(m, p, 0x8b0, false), e2 = A.pressureField(m, p, 0x8b0, false);
      m.w32(p + 0x8c8, (m.i32(p + 0x8c8) + div(Math.imul(e1, e2), -10)) | 0);
      return 0;
    };
    // Keep the ball (+0x8cc 0xcb; 0xd4 dropping a hold-up +0x8ad).
    const keepTail = () => {
      m.w32(p + 0x8bc, m.i32(p + 0x48));
      m.w32(p + 0x8c0, m.i32(p + 0x4c));
      m.w32(p + 0x8c4, -1);
      m.w32(p + 0x8d8, 0x10);
      m.w32(p + 0x8cc, 0xcb);
      if ((m.u8(p + 0x882) & 1) && m.u8(p + 0x8ad) !== 0) {
        m.w8(p + 0x8ad, 0);
        m.w32(p + 0x8cc, 0xd4);
      }
      return tail8c8((A.roll(m, p, 0xbb8, 2) - 0xa) | 0);
    };
    // 00939e17 / 0093a559: the kick record's last fields (+0x180 the
    // power r180, +0x184 a draw lo..hi or the value given) and the kick
    // (+0x8cc the kind MATCH+0x15c).
    const kickTail = (r180, lo, hi) => {
      m.w32(mt() + 0x180, r180);
      m.w32(mt() + 0x184, R.randRangeLogged(m, p, lo, hi));
      return kickEnd();
    };
    const kickEnd = () => {
      m.w8(mt() + 0x188, 0);
      m.w32(mt() + 0x18c, (m.i32(p + 0x9bc) + 0x64) | 0);
      m.w32(p + 0x8bc, -1);
      m.w32(p + 0x8c0, -1);
      m.w32(p + 0x8c4, -1);
      m.w32(p + 0x8d8, 0x10);
      m.w32(p + 0x8cc, m.i32(mt() + 0x15c));
      m.w32(p + 0x8c8, (m.i32(p + 0x9bc) + 0x64) | 0);
      return 0;
    };
    // The flight distance +0x1b0 to (x, y): from the ball's spot (+0x6d0)
    // from 0xca, else `old()` (the player's distance in the older code).
    const dist1b0 = (x, y, old) => {
      const t = mt();
      m.w32(mt() + 0x1b0, ver() >= 0xca ? B.distanceBetween(m.i32(t + 0x6d0), m.i32(t + 0x6d4), x, y) : old());
    };
    // A curler (+0x1c0) from the bend rating when 1 in 10 against +0xba0
    // allows it and the weather figure +0x6d8 is under 3.
    const curl1c0 = f => {
      m.w32(TEMP_A, roll(m, p, 0xa));
      if (A.rollBa0(m, p) < m.i32(TEMP_A)) return;
      if (!(m.i32(mt() + 0x6d8) < 3)) return;
      const r = A.roll(m, p, 0xbd0, 2);
      m.w32(mt() + 0x1c0, f(r));
    };
    const minus = (v, k) => { const d = (v - k) | 0; return d < 0 ? 0 : d; };
    // Aim beside the goal's middle (off either way): the side whose
    // heading from the ball (a for minus, b for plus) is nearer the side
    // player's, ties to the side nearer the player; if he cannot see it,
    // the other side unless his flair +0xc54 tips it.
    const aimSide = (a, b, off, fa4) => {
      a = i16(a); b = i16(b);
      let minusFirst = a > b;
      if (a === b) {
        const d1 = absd((m.i32(p + 0x48) - m.i32(p + 0x80) + off) | 0);
        const d2 = absd((m.i32(p + 0x48) - m.i32(p + 0x80) - off) | 0);
        minusFirst = d1 < d2;
      }
      const s = minusFirst ? -off : off;
      if (minusFirst && fa4) F.w32(0xa4, m.i32(p + 0x80));
      if (A.canSee(m, p, (m.i32(p + 0x80) + s) | 0, Mv.endYFlipped(m, p), 0) & 0xff) return (m.i32(p + 0x80) + s) | 0;
      const first = minusFirst ? a : b, other = minusFirst ? b : a;
      const keep = (first + m.i32(p + 0xc54)) > (other + 0x14);
      return (m.i32(p + 0x80) + (keep ? s : -s)) | 0;
    };
    // The pace F+0x34 of a pass-like shot against the receiver's figure c
    // (from +0x6dc): from 0xdb halfway to it (at least `floor`), before
    // that raised to it; at most `top`.
    const paceCap = (v, c, floor, top) => {
      F.w32(0x34, v);
      if (ver() >= 0xdb) {
        const h = div(v, 2);
        const mm = c < floor ? floor : c;
        v = (h + div(mm >= 2 * h ? 2 * h : mm, 2)) | 0;
        F.w32(0x34, v);
      } else {
        const mm = c < floor ? floor : c;
        if (mm < v) {
          if (c < floor) { F.w32(0x34, floor); return; }
          v = c;
          F.w32(0x34, v);
        }
      }
      if (v > top) F.w32(0x34, top);
    };
    // Along heading F+0x18 for at most 0x96: F+0x24/0x44 and +0x1c0.
    const along = () => {
      const d = F.i32(0x30) < 0x96 ? F.i32(0x30) : 0x96;
      const x = (B.spinDriftX(m, F.i32(0x18), d) + m.i32(p + 0x48)) | 0;
      F.w32(0x24, x);
      const d2 = F.i32(0x30) < 0x96 ? F.i32(0x30) : 0x96;
      const y = (B.spinDriftY(m, F.i32(0x18), d2) + m.i32(p + 0x4c)) | 0;
      return [x, y];
    };
    let at = start || 0x933c3d;
    for (;;) {
      if (stops && at !== start && stops.includes(at)) {
        Object.assign(regs, { ebx, ebp, edi });
        return at;
      }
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
        // 009374b5-00937544: the pass figure F+0x38 halved (twice without
        // a receiver or with one short of 120 on the pass line), unless a
        // cross from the crossing point is on (4.1.5 0xd3).
        case 0x9374b5: {
          if (ver() >= 0xd3 && F.i32(0xc4) !== 0 && m.u8(p + 0x9c0) === 0 && (KH.atCrossingPoint(m, p) & 0xff) &&
              F.u16(0x90) !== 0) { at = 0x937544; continue; }
          edi = div(edi, 2);
          F.w32(0x38, edi);
          if (ebx !== 0 && !(m.i32(mt() + 0x16c) > 0x78)) { at = 0x937544; continue; }
          edi = div(edi, 2);
          F.w32(0x38, edi);
          at = 0x937544; continue;
        }
        case 0x937540:
          ebx = F.i32(0x78);
          at = 0x937544; continue;
        // 00937544-00937732: a through ball on a draw (MATCH+0x189); the
        // keeper's (+0x9c0) and the defender's (+0x9c1) pass figure capped
        // by the receiver's distance to goal against the range.
        case 0x937544: {
          if (F.u8(0x17) !== 0 && edi > F.i32(0x2c) && m.u8(mt() + 0x189) !== 0) {
            m.w32(TEMP_A, roll(m, p, 5));
            if (A.rollBa0(m, p) > m.i32(TEMP_A) && Mv.randBa8(m, p) > m.i32(TEMP_A)) {
              F.w32(0x80, m.i32(mt() + 0x16c));
              F.w8(0x4b, 1);
              F.w32(0x28, 0x1e);
            }
          }
          let cap = 0;
          if (m.u8(p + 0x9c0) !== 0) cap = 0x64;
          else if (m.u8(p + 0x9c1) !== 0) cap = 0x1f4;
          if (cap === 0) { at = 0x937732; continue; }
          if (ebx === 0) {
            if (edi >= cap) F.w32(0x38, cap);
            at = 0x937732; continue;
          }
          ebp = A.toGoal(m, ebx, false);
          ebx = F.i32(0x30);
          const f = F.i32(0x38);
          if (ebp < ebx && cap === 0x64) {
            const a = div(f, 2), c = (f - 0x7d0) | 0;
            F.w32(0x38, a > c ? a : c);
          } else if (ebp < ebx) {
            const a = div(Math.imul(f, 2), 3), c = (f - 0x5dc) | 0;
            F.w32(0x38, a > c ? a : c);
          } else {
            const a = div(Math.imul(f, 2), 3), c = (f - 0x5dc) | 0;
            edi = a < c ? a : c;
            const k = Math.imul((ebx - ebp + (cap === 0x64 ? 0x12c : 0x1f4)) | 0, 10);
            F.w32(0x38, k < edi ? k : edi);
          }
          at = 0x937732; continue;
        }
        // 009376dc: no pass searched (MATCH+0x6c8 bit 17 clear).
        case 0x9376dc: {
          const off = ((~m.u32(mt() + 0x6c8)) >>> 17) & 1;
          F.w32(0x80, F.i32(0x30));
          F.w32(0x2c, off ? 100000 : 0);
          F.w32(0x38, 0);
          F.w32(0x10, 0);
          at = 0x937732; continue;
        }
        case 0x937705: {
          if (PC.choosePass(m, p, (mt() + 0x15c) >>> 0, 0) & 0xff) F.w32(0x78, m.u32(mt() + 0x190));
          F.w32(0x38, m.i32(mt() + 0x18c));
          at = 0x937732; continue;
        }
        // 00937732-00937940: the hold figure F+0x58 (holding the ball up
        // in the far half, the error +0x9bc and draws).
        case 0x937732: {
          if (m.u8(p + 0x8ad) !== 0 && F.i32(0x38) < 0x3e8 && (edi = F.i32(0x78)) === 0) {
            ebp = F.i32(0x1c);
            if (ebp === 0 && F.u8(0x5f) === 0) { F.w32(0x58, 0x3e8); at = 0x93797e; continue; }
          } else ebp = F.i32(0x1c);
          if (m.u8(p + 0x8af) !== 0 || m.u8(p + 0x9c1) !== 0 || !((m.u32(mt() + 0x6c8) >>> 17) & 1) ||
              ((m.u8(p + 0x882) & 1) && ebp !== 0) || F.u8(0x77) !== 0 ||
              (!(Math.imul(m.i32(p + 0x54), m.i32(p + 0x9bc)) > -50000) && ebp >= 10) ||
              !(m.u8(p + 0x9c4) & 1)) { at = 0x937940; continue; }
          if ((Mv.flag882(m, p) & 0xffff) && (A.pastOf84(m, p, m.i32(p + 0x4c)) & 0xff) &&
              !(A.facing(m, p, m.i32(p + 0x80), Mv.endYFlipped(m, p), 0xfa, 0) & 0xff)) {
            m.w32(TEMP_A, A.roll(m, p, 0xbb8, 2));
            ebx = (Math.imul(A.roll(m, p, 0xbb8, 2), m.i32(TEMP_A)) + m.i32(p + 0x9bc) - 0xc8) | 0;
            F.w32(0x58, ebx);
            if (A.roll(m, p, 0xbf4, 2) !== 0 && KH.instrHigh800(m, p) !== 0) {
              const a = (ebx + 0x1f4) | 0;
              ebx = a > 0x1f4 ? a : 0x1f4;
              F.w32(0x58, ebx);
            }
          } else ebx = F.i32(0x58);
          if (A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) {
            const v = A.pressureField(m, p, 0x8b0, false) > ebp ? A.pressureField(m, p, 0x8b0, false) : ebp;
            if (v !== 0) { at = 0x937940; continue; }
          }
          if (ebp === 0) {
            const r = roll(m, p, 0x1f4);
            ebx = (m.i32(p + 0x9bc) + ebx + r - 0x64) | 0;
            F.w32(0x58, ebx);
          }
          if (m.u8(m.u32(m.u32(p + 0x6c) + 0x444) + 0x890) !== 0) { at = 0x937940; continue; }
          edi = roll(m, p, 0x14);
          m.w32(TEMP_A, edi);
          if (A.closingDistance(m, p) < edi) {
            const c = m.i32(p + 0x9bc);
            const r = roll(m, p, div(c > 0x14 ? c : 0x14, 3));
            m.w32(TEMP_A, r);
            if (ebp < r && ebx < 0x3e8) F.w32(0x58, 0x3e8);
          }
          at = 0x937940; continue;
        }
        // 00937940-00937c08: the dribble figure F+0x60 (a floor of 100
        // facing the goal, limited by the pressure and the pass figure).
        case 0x937940:
          edi = F.i32(0x78);
          if (edi !== 0 && m.i32(mt() + 0x194) === 0 &&
              (F.i32(0x38) >= 0x7d0 || F.i32(0x10) >= 0x7d0 || !(F.i32(0x30) > 0xc8))) { at = 0x937c7a; continue; }
          at = 0x93797e; continue;
        case 0x93797e: {
          if ((!(Math.imul(m.i32(p + 0x54), m.i32(p + 0x9bc)) > -50000) && ebp >= 10) || F.u8(0x77) !== 0 ||
              (F.u8(0x3e) !== 0 && F.i32(0x38) >= 0x3e8) || m.u8(p + 0x9c1) !== 0 ||
              (((~m.u32(mt() + 0x6c8)) >>> 17) & 1) || !(m.u8(p + 0x9c4) & 1)) { at = 0x937c7a; continue; }
          const opp64 = () => m.i32((A.pressureField(m, p, 0x8b4, false) + 0x64) >>> 0);
          ebx = F.i32(0x60);
          if (ebp < 0x32 && opp64() > 0x32 &&
              (A.toGoal(m, p, true) >= 0x12c || edi === 0 || opp64() >= 0x96) && m.u8(p + 0x8af) === 0) {
            let ok = true;
            if ((m.u8(p + 0x882) & 1) && m.u8(p + 0x8ad) === 0 && ebp !== 0)
              ok = !(A.facing(m, p, m.i32(p + 0x80), Mv.endYFlipped(m, p), 0xdc, 0) & 0xff);
            if (ok && !(A.facing(m, p, m.i32(p + 0x80), Mv.endYFlipped(m, p), 0x5a, 0) & 0xff)) {
              ebx = 0x64;
              F.w32(0x60, ebx);
            }
          }
          if (((m.u8(p + 0x882) & 1) && ebp !== 0) || m.u8(p + 0x8af) !== 0 || m.u8(p + 0x8ad) !== 0 ||
              F.u8(0x21) !== 0) { at = 0x937c7e; continue; }
          {
            const v = A.pressureField(m, p, 0x8b0, false) > ebp ? A.pressureField(m, p, 0x8b0, false) : ebp;
            if (v !== 0 && (JC.inAttackedBoxHere(m, p) & 0xff)) { at = 0x937c7e; continue; }
          }
          if (Mv.randBa8(m, p) === 0 || F.i32(0x78) !== 0 || F.i32(0x2c) > 0) { at = 0x937c6a; continue; }
          if (ver() >= 0xdc && m.u8(m.u32(p + 0x6c) + 0x570) !== 0) { at = 0x937c6a; continue; }
          if (F.i32(0x10) > Math.imul(i8(A.pressureField(m, p, 0x8b9, true)), 0x1f4)) {
            if (ver() >= 0xd1 && !(A.managerInstruction(m, p, 0x40000, 0x400000) & 0xff)) { at = 0x937c6a; continue; }
            if (m.u8(p + 0xb28) === 0) { at = 0x937c6a; continue; }
          }
          ebp = div(F.i32(0x10), 500);
          ebx = F.i32(0x40) > ebp ? F.i32(0x40) : ebp;
          edi = Math.imul((0x12c - F.i32(0x1c)) | 0, 10);
          {
            let q = div(Math.imul(ebx, F.i32(0x10)), (Math.imul(i8(A.pressureField(m, p, 0x8b9, true)), 10) + 5) | 0);
            if (!(F.i32(0x60) > ((edi - q - F.i32(0x38)) | 0))) {
              if (F.i32(0x40) > ebp) ebp = F.i32(0x40);
              q = div(Math.imul(ebp, F.i32(0x10)), (Math.imul(i8(A.pressureField(m, p, 0x8b9, true)), 10) + 5) | 0);
              edi = (edi - q - F.i32(0x38)) | 0;
              F.w32(0x60, edi);
            }
          }
          ebx = F.i32(0x60);
          ebp = F.i32(0x78);
          at = 0x937c08; continue;
        }
        // 00937c08-00937f0c: the instructions (+0xc68 bits 4/2) raise the
        // hold and dribble figures; in his own end both are capped by the
        // run-up F+0x1c; with a receiver the pass's weight MATCH+0x194.
        case 0x937c08: {
          if ((A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) && (F.i32(0x1c) !== 0 || (m.u8(p + 0x882) & 1))) {
            at = 0x937cef; continue;
          }
          if (A.instruction(m, p, 4, 2) && F.i32(0x1c) === 0) {
            if (F.i32(0x58) > 0) F.w32(0x58, F.i32(0x58) + 0x64);
            if (ebx > 0) { ebx = (ebx + 0x64) | 0; F.w32(0x60, ebx); }
            at = 0x937e42; continue;
          }
          if (!A.instruction(m, p, 2, 1)) { at = 0x937d4c; continue; }
          if (F.i32(0x1c) !== 0) { at = capRun(0x3e8); continue; }
          if (F.i32(0x58) > 0) F.w32(0x58, F.i32(0x58) + 0x32);
          if (ebx > 0) { ebx = (ebx + 0x32) | 0; F.w32(0x60, ebx); }
          at = 0x937e42; continue;
        }
        case 0x937c6a:
          if (!(ebx > 0x64)) { ebx = 0x64; F.w32(0x60, ebx); }
          at = 0x937c7e; continue;
        case 0x937c7a:
          ebx = F.i32(0x60);
          at = 0x937c7e; continue;
        case 0x937c7e: {
          ebp = F.i32(0x78);
          if (ebp === 0) {
            if (F.u8(0x21) === 0) { at = 0x937c08; continue; }
            at = 0x937cef; continue;
          }
          edi = Math.imul(m.i32(mt() + 0x194), 0x32);
          if (F.i32(0x58) >= ((edi + 0x19) | 0)) F.w32(0x58, (edi + 0x19) | 0);
          if (ebx >= ((edi + 0x32) | 0)) { ebx = (edi + 0x32) | 0; F.w32(0x60, ebx); }
          if ((A.nearOwnEnd(m, p, m.i32(p + 0x4c), 0x1c2) & 0xff) && !(m.u32(p + 0xc6c) & 0x80)) {
            edi = (edi + F.i32(0x40) + 0x28) | 0;
            if (F.i32(0x10) >= edi) F.w32(0x10, edi);
          }
          at = 0x937d4c; continue;
        }
        case 0x937cef: {
          if (F.i32(0x58) >= 1) F.w32(0x58, 1);
          if (ebx >= 2) { ebx = 2; F.w32(0x60, ebx); }
          if (F.u8(0x49) === 0) {
            const a = div(F.i32(0x10), 100);
            if (F.i32(0x10) >= (a > 3 ? a : 3)) F.w32(0x10, a > 3 ? a : 3);
          }
          at = 0x937d4c; continue;
        }
        case 0x937d4c: {
          if (F.i32(0x1c) === 0) { at = 0x937e3a; continue; }
          if (ebp !== 0 || F.u8(0x21) !== 0) {
            const r = F.i32(0x1c);
            at = capRun((0x1f4 - Math.imul(r, r)) | 0); continue;
          }
          at = capRun(0x3e8); continue;
        }
        case 0x937e3a:
          if (ebp !== 0) { at = 0x937f0c; continue; }
          at = 0x937e42; continue;
        // 00937e42-00937fc0: a long ball on a draw (F+0x17) gets its
        // figure F+0x2c from the ball-winning roll; a forward pass from
        // the crossing point is cut on a draw.
        case 0x937e42: {
          if (F.u8(0x17) !== 0 && !(ver() >= 0xd2 && m.u8(p + 0x9c1) !== 0)) {
            const k = Math.imul(F.i32(0x30), F.i32(0x30));
            m.w32(TEMP_B, roll(m, p, div(k, 400)));
            const r = roll(m, p, Math.imul(Math.imul(m.i8(p + 0x818), m.i32(p + 0xba0)), F.i32(0x28)));
            if (r > m.i32(TEMP_B)) {
              const e = Math.imul(A.rollBa0(m, p), 0x64);
              m.w32(TEMP_B, e);
              if (!(F.i32(0x2c) > e)) F.w32(0x2c, e);
            }
          } else if (F.i32(0x10) <= 0 && !(F.i32(0x58) > F.i32(0x38)) &&
                     !(A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) && !(KH.atCrossingPoint(m, p) & 0xff) &&
                     F.u8(0x21) === 0 && (m.u8(p + 0x9c4) & 1) && !(ebx > 0xc8)) {
            ebx = 0xc8;
            F.w32(0x60, ebx);
          }
          at = 0x937f0c; continue;
        }
        case 0x937f0c: {
          if (F.i32(0x2c) > 0) {
            if (F.i32(0x30) > 0x12c && F.u8(0x22) === 0) {
              const v = div(Math.imul((0x190 - F.i32(0x30)) | 0, F.i32(0x2c)), 100);
              F.w32(0x2c, v < 1 ? 1 : v);
            }
            if (F.i32(0x2c) > 0) {
              edi = F.i32(0x2c);
              const v = ver();
              if (!(v >= 0xd2 && m.u8(p + 0x9c1) !== 0) && !(v >= 0xd3 && (KH.atCrossingPoint(m, p) & 0xff)) &&
                  (KH.rollByte818(m, p) & 0xff)) {
                F.w32(0x10, F.i32(0x10) - edi);
                F.w32(0x38, F.i32(0x38) - edi);
                ebx = (ebx - edi) | 0;
                F.w32(0x60, ebx);
                F.w32(0x58, F.i32(0x58) - edi);
              }
            }
          }
          at = 0x937fc0; continue;
        }
        // 00937fc0-00938230: all figures low on draws: stand still and
        // shield (+0x8cc 0xd0), unless the error or the box says no.
        case 0x937fc0: {
          if (!(m.u8(p + 0x9c4) & 1) || (KH.holderFlag8ad(m, mt()) & 0xff) || m.i32(p + 0x988) >= m.i32(mt() + 0xb0) ||
              !(F.i32(0x2c) < roll(m, p, 0x1388)) || !(F.i32(0x10) < roll(m, p, 0x1388)) ||
              !(F.i32(0x38) < roll(m, p, 0x1388))) { at = 0x938230; continue; }
          m.w32(TEMP_A, roll(m, p, 0xc8));
          if (!(roll(m, p, (m.i32(p + 0x54) + 0x32) | 0) > m.i32(TEMP_A))) { at = 0x938230; continue; }
          {
            const c = m.i32(p + 0x35c);
            let t = roll(m, p, (div(Math.imul(Math.imul(c, c), c), 25) + 5) | 0);
            m.w32(TEMP_A, t);
            if (m.u8(m.u32(p + 0xc60) + 0x19) !== 0) { t = (t + F.i32(0x54)) | 0; m.w32(TEMP_A, t); }
            const team = m.u32(p + 0x6c);
            if (m.u8(m.u32(team + 0x444) + 0x890) !== 0 && !(QC.teamCompare(m, team, 0, true) & 0xff) &&
                FL.rollC38(m, p) < 5) m.w32(TEMP_A, roll(m, p, m.i32(TEMP_A)));
          }
          if (m.i32(TEMP_A) !== 0 || m.i32((A.pressureField(m, p, 0x8b4, false) + 0x64) >>> 0) >= 0x14) { at = 0x938230; continue; }
          {
            const r = roll(m, p, 0x64);
            ebp = F.i32(0x1c);
            if (ebp > r) return holdStill();
            edi = m.i32(p + 0x9bc);
            if (edi < R.randRangeLogged(m, p, -0xc8, 0x64)) return holdStill();
            if ((A.farBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c), 0xb4, 0xdc) & 0xff) && ((edi - 2 * ebp) | 0) < 0x64) return holdStill();
            if ((A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) && ((edi - ebp) | 0) < 0) return holdStill();
          }
          at = 0x938230; continue;
        }
        // 00938230-00938553: a defender (+0x9c1) under no long ball may
        // turn and run the ball out (F+0x10 20000, the point at F+0x50/
        // F+0x4c beside the side player), the old values kept in F+0x90,
        // F+0xb4, F+0xa0 to go back to.
        case 0x938230: {
          if (m.u8(p + 0x9c1) === 0 || F.u8(0x23) !== 0 || F.i32(0x1c) >= 0x3c) { at = 0x93854f; continue; }
          F.w32(0xb4, F.i32(0x4c));
          ebp = F.i32(0x50);
          edi = F.i32(0x10);
          F.w32(0x90, ebp);
          F.w32(0xa0, edi);
          m.w32(TEMP_A, roll(m, p, 0x61a8));
          {
            const e = A.rollBa0(m, p);
            m.w32(TEMP_B, e);
            m.w32(TEMP_A, div(m.i32(TEMP_A), e < 1 ? 1 : e));
            const s8 = m.i8(p + 0x818);
            const k = Math.imul(Math.imul(div(Math.imul(s8, s8), 20), m.i32(p + 0xbd0)), m.i32(p + 0x348));
            m.w32(TEMP_B, k);
            if (!(roll(m, p, k) > m.i32(TEMP_A)) || F.i16(0x6c) >= 0x14) { at = 0x938553; continue; }
          }
          const a8 = F.i32(0xa8);
          if (a8 > (m.u8(p + 0x9c0) !== 0 ? 0x50 : 0x32)) {
            if (edi > 0) {
              const c = ((F.i32(0x2c) < 0xbb8 ? F.i32(0x2c) : 0xbb8) + 1) | 0;
              if (!(edi > c)) F.w32(0x10, c);
            }
            at = 0x938553; continue;
          }
          if (!(a8 > 0x1e)) { at = 0x938553; continue; }
          ebx = a8 < 0x32 ? 0x32 : a8;
          edi = (F.i32(0xa4) - F.i32(0x9c)) | 0;
          ebp = 0x32;
          if (i16(edi) < -0xb4) edi = (edi + 0x168) | 0;
          else if (i16(edi) > 0xb4) edi = (edi - 0x168) | 0;
          if (fl()) edi = (edi + u16(m.u16(side() + 0x48) - m.u16(p + 0x48))) | 0;
          else edi = (edi + u16(m.u16(p + 0x48) - m.u16(side() + 0x48))) | 0;
          {
            const c4c = m.i32(p + 0xc4c);
            if (i16(edi) > ((m.i32(p + 0xc50) - c4c) | 0)) ebp = -0x32;
          }
          F.w32(0x10, 0x4e20);
          {
            let h = (headingFull(m, p, side()) + ebp) | 0;
            F.w32(0x18, h);
            if (i16(h) > 0x167) { h = (h - 0x168) | 0; F.w32(0x18, h); }
            if (i16(h) < 0) { h = (h + 0x168) | 0; F.w32(0x18, h); }
            const x = (B.spinDriftX(m, h, ebx) + m.i32(p + 0x48)) | 0;
            F.w32(0x50, x);
            const y = (B.spinDriftY(m, F.i32(0x18), ebx) + m.i32(p + 0x4c)) | 0;
            F.w32(0x4c, y);
            const back = () => { F.w32(0x50, F.i32(0x90)); F.w32(0x4c, F.i32(0xb4)); F.w32(0x10, F.i32(0xa0)); };
            if (y > ((L() - 0x14) | 0) || y < 0x14) {
              ebx = F.i32(0x60);
              if (ver() >= 0xda) back();
              else F.w32(0x10, 0);
            } else {
              const a = PE.angleTo(m, x, y, m.i32(p + 0x80), Mv.endYFlipped(m, p));
              const d = B.distanceBetween(x, y, m.i32(p + 0x80), Mv.endYFlipped(m, p));
              ebx = F.i32(0x60);
              if (ver() >= 0xda && F.i32(0x54) !== 0 &&
                  i16(B.headingDifference(m, a, fl() ? 0 : 0xb4)) > ((0x3c - div(d, 10)) | 0)) back();
              else F.w8(0x8f, 1);
            }
          }
          at = 0x93854f; continue;
        }
        case 0x93854f:
          ebp = F.i32(0x50);
          at = 0x938553; continue;
        // 00938553-0093882c: noise on the figures; the dribble (ebx) above
        // all the others: run with the ball (+0x8cc 0xca) in the direction
        // +0x8d8 picks.
        case 0x938553: {
          if (ebx > 5) ebx = (ebx + R.randRangeLogged(m, p, -5, 5)) | 0;
          if (F.i32(0x10) > 5) { const r = R.randRangeLogged(m, p, -5, 5); F.w32(0x10, F.i32(0x10) + r); }
          edi = F.i32(0x58);
          if (edi > 5) edi = (edi + R.randRangeLogged(m, p, -5, 5)) | 0;
          if (F.i32(0x2c) > 5) { const r = R.randRangeLogged(m, p, -5, 5); F.w32(0x2c, F.i32(0x2c) + r); }
          if (F.i32(0x38) > 5) { const r = R.randRangeLogged(m, p, -5, 5); F.w32(0x38, F.i32(0x38) + r); }
          if (!(ebx > 0) || !(ebx > F.i32(0x10)) || !(ebx > edi) || !(ebx > F.i32(0x2c)) || ebx < F.i32(0x38)) {
            at = 0x93882c; continue;
          }
          m.w32(p + 0x8bc, m.i32(p + 0x48));
          m.w32(p + 0x8c0, m.i32(p + 0x4c));
          m.w32(p + 0x8c4, -1);
          m.w32(p + 0x8d8, runDirection());
          m.w32(p + 0x8cc, 0xca);
          m.w32(p + 0x8c8, (Math.imul(A.roll(m, p, 0xbb8, 2), 10) + m.i32(p + 0x9bc)) | 0);
          { const r = A.roll(m, p, 0xbd0, 2); m.w32(p + 0x8c8, (m.i32(p + 0x8c8) + Math.imul(r, 10)) | 0); }
          { const r = A.roll(m, p, 0x34c, 2); m.w32(p + 0x8c8, (m.i32(p + 0x8c8) + Math.imul(r, 10)) | 0); }
          {
            const e1 = A.pressureField(m, p, 0x8b0, false), e2 = A.pressureField(m, p, 0x8b0, false);
            m.w32(p + 0x8c8, (m.i32(p + 0x8c8) + div(Math.imul(e1, e2), -10)) | 0);
          }
          return 0;
        }
        // 0093882c-009388a7: the hold figure (edi) highest: keep the ball
        // (+0x8cc 0xcb, or 0xd4 dropping the hold-up flag +0x8ad).
        case 0x93882c: {
          const f10 = F.i32(0x10), f2c = F.i32(0x2c), f38 = F.i32(0x38);
          if (edi > 0 && edi > f10 && edi > f2c && !(edi < f38)) {
            m.w32(p + 0x8bc, m.i32(p + 0x48));
            m.w32(p + 0x8c0, m.i32(p + 0x4c));
            m.w32(p + 0x8c4, -1);
            m.w32(p + 0x8d8, 0x10);
            m.w32(p + 0x8cc, 0xcb);
            if ((m.u8(p + 0x882) & 1) && F.u8(0x5f) === 0 && m.u8(p + 0x8ad) !== 0) {
              m.w8(p + 0x8ad, 0);
              m.w32(p + 0x8cc, 0xd4);
            }
            return tail8c8((A.roll(m, p, 0xbb8, 2) + 0xa) | 0);
          }
          if (f10 > 0 && f10 > f38 && f10 > f2c) { at = 0x9388bf; continue; }
          at = 0x93930c; continue;
        }
        // 009388bf-00938a6e: the dribble (F+0x10) highest: run at F+0x50/
        // F+0x4c (F+0x18 the heading); with F+0x8f set (the defender's
        // run-out) at once (+0x8cc 0xd5); else the man to look at (+0x8de).
        case 0x9388bf: {
          edi = F.i32(0x4c);
          m.w32(p + 0x8d8, 0x10);
          F.w32(0x18, headingToFull(m, p, ebp, edi));
          if (F.u8(0x8f) !== 0) {
            m.w32(p + 0x8bc, ebp);
            m.w32(p + 0x8c0, edi);
            m.w32(p + 0x8cc, 0xd5);
            m.w32(p + 0x8c8, (Math.imul((F.i32(0x40) - 0x14) | 0, 0xf) + m.i32(p + 0x9bc)) | 0);
            m.w32(p + 0x8c4, Mv.paceA(m, p));
            m.w32(p + 0x8d8, m.u32(p + 0x8d8) | 0x400);
            if (side() === 0) { at = 0x93df88; continue; }
            m.w8(p + 0x8de, m.u8(side() + 0x830));
            return 0;
          }
          if (ver() >= 0xd2 && m.u8(p + 0x8de) === 0xff) {
            const near = q => m.i32(q + 0x64) < 0x50 && (m.u8(q + 0x9ba) !== 0 || A.toGoal(m, q, true) < A.toGoal(m, p, false));
            const q = m.u32(p + 0xab0);
            if (q !== 0 && near(q)) m.w8(p + 0x8de, m.u8(m.u32(p + 0xab0) + 0x830));
            else {
              const c = m.u32(p + 0x8b4);
              if (c !== 0 && c !== m.u32(p + 0xab0) && near(c)) m.w8(p + 0x8de, m.u8(m.u32(p + 0x8b4) + 0x830));
            }
          }
          ebx = (ebx & ~0xff) | F.u8(0x49);
          if ((ebx & 0xff) !== 0 || !(Math.imul(m.i32(p + 0x9bc), m.i32(p + 0x54)) > -50000)) { at = 0x939057; continue; }
          const lowShot = () => F.i32(0x40) < 0x14 && (A.shortOf84(m, p, m.i32(p + 0x4c)) & 0xff) &&
            m.u8(m.u32(p + 0x6c) + 0x570) === 0 && KH.instrHigh80(m, p) === 0;
          if (!(A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) && !lowShot() &&
              !(P.reachLanding(m, p, F.i32(0x18), 0, 0, 0x3c) & 0xff)) { at = 0x939057; continue; }
          // 00938a6e: dribble into space when the run is worth it
          if ((A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) &&
              m.i32((A.pressureField(m, p, 0x8b4, false) + 0x64) >>> 0) < 0xb4 && F.i32(0x54) !== 0) { at = 0x938df1; continue; }
          if (lowShot()) { at = 0x938df1; continue; }
          if (!(F.i32(0x1c) < roll(m, p, Math.imul(m.i32(p + 0x348), m.i32(p + 0x348))))) { at = 0x938df1; continue; }
          {
            const r = Mv.randBa8(m, p);
            m.w32(TEMP_A, r);
            if (!(A.facing(m, p, ebp, F.i32(0x4c), (2 * r + 0x2d) | 0, 0) & 0xff) && F.i32(0x40) !== 0) { at = 0x938df1; continue; }
          }
          if (!(F.i32(0x30) > 0xc8) && !(P.notInOwnEndBox(m, p) & 0xff)) { at = 0x938df1; continue; }
          ebx = F.i32(0x4c);
          {
            const x80 = m.i32(p + 0x80);
            const d1 = B.distanceBetween(ebp, ebx, x80, Mv.endYFlipped(m, p));
            if (!(((d1 - Mv.distanceTo(m, p, ebp, ebx, 1)) | 0) > 0x78)) { at = 0x938df1; continue; }
          }
          if (m.u8(p + 0x9c1) !== 0) {
            const y = m.i32(side() + 0x4c);
            if (Mv.distanceTo(m, p, m.i32(side() + 0x48), y, 1) < 0xb4) { at = 0x938df1; continue; }
          }
          if ((A.nearOwnEnd(m, p, m.i32(p + 0x4c), 0x1c2) & 0xff) ||
              !(A.facing(m, p, m.i32(p + 0x80), Mv.endYFlipped(m, p), 0x3c, 0) & 0xff)) {
            if (F.i32(0x54) !== 0 && !(QC.hasFlag60(m, p) & 0xffff)) { at = 0x938df1; continue; }
          }
          if (Mv.distanceTo(m, p, ebp, ebx, 1) > 0x46 &&
              ((A.farBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c), 0xb4, 0xdc) & 0xff) || F.i32(0x1c) !== 0)) {
            m.w32(p + 0x8bc, div((m.i32(p + 0x48) + ebp) | 0, 2));
            m.w32(p + 0x8c0, div((m.i32(p + 0x4c) + ebx) | 0, 2));
          } else {
            m.w32(p + 0x8bc, ebp);
            m.w32(p + 0x8c0, ebx);
          }
          {
            const newer = ver() >= 0xd1;
            const y = m.i32(p + 0x8c0);
            const h = headingToFull(m, p, m.i32(p + 0x8bc), y);
            const reach = (P.reachLanding(m, p, h, 0, 0, 0x3c) & 0xff) !== 0;
            // 4.1.5 0xd1 turned the test round: a landing he reaches now
            // means a run into space (0xcd).
            let v;
            if (reach === newer) {
              m.w32(p + 0x8cc, 0xcd);
              v = A.paceBonus(m, p);
            } else {
              m.w32(p + 0x8cc, nearSpot(ebx) ? 0xc9 : 0xc8);
              v = KH.paceWithBec(m, p);
              if (m.u8(m.u32(p + 0x6c) + 0x570) !== 0 || m.u8(p + 0x9c1) !== 0) v = A.paceBonus(m, p);
              if (m.i32(p + 0x54) > v) v = m.i32(p + 0x54);
            }
            m.w32(p + 0x8c4, v);
            return fin25();
          }
        }
        // 00938df1-00939057: dribble on (+0x8cc 0xc8/0xc9) to F+0x50/F+0x4c.
        case 0x938df1: {
          m.w32(p + 0x8cc, nearSpot(F.i32(0x4c)) ? 0xc9 : 0xc8);
          m.w32(p + 0x8bc, ebp);
          m.w32(p + 0x8c0, F.i32(0x4c));
          const newer = ver() >= 0xd1;
          if (m.u8(p + 0x882) & 1) {
            // 4.1.5 0xd1: a landing he cannot reach (was: can) means the
            // short pace.
            let short = !!(A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff);
            if (!short) short = ((P.reachLanding(m, p, -1, 0, 0, 0x3c) & 0xff) !== 0) !== newer;
            if (short) return finBec5();
          }
          const team = m.u32(p + 0x6c);
          if (m.u8(team + 0x570) !== 0 || m.u8(p + 0x9c1) !== 0) {
            m.w32(p + 0x8c4, A.paceBonus(m, p));
            return fin25();
          }
          const mgr = m.u32(team + 0x444);
          if (m.u8(mgr + 0x890) === 0) {
            if (A.shortOf84(m, p, m.i32(p + 0x4c)) & 0xff) return finBec5();
            if (!(QC.hasFlag60(m, p) & 0xffff) && !(A.nearOwnEnd(m, p, m.i32(p + 0x4c), 0x1c2) & 0xff)) return finBec5();
            if (F.i32(0x1c) === 0 && m.u8(mgr + 0x880) !== 0) return finBec5();
          }
          // bl is +0x9c1 here, 0 on every path: the test at 00938fd7
          // always passes.
          edi = F.i32(0x40);
          let bec = m.i32(p + 0x9bc) < -0xc8 && edi > 0xa;
          if (!bec && F.i32(0x1c) > roll(m, p, 0xc)) {
            ebx = roll(m, p, 0x14);
            if (((div(m.i32(p + 0x9bc), 10) + edi) | 0) < ebx) bec = true;
          }
          let v;
          if (bec) { v = KH.paceWithBec(m, p); edi = (edi - 5) | 0; }
          else { v = A.paceBonus(m, p); edi = (edi - 0x14) | 0; }
          m.w32(p + 0x8c4, v);
          m.w32(p + 0x8c8, (Math.imul(edi, 0xf) + m.i32(p + 0x9bc)) | 0);
          return 0;
        }
        // 00939057-0093930c: a pass into his own path (+0x8cc 0xcd) at the
        // ball's spot plus a drift; the pace by the instructions.
        case 0x939057: {
          if ((m.u8(p + 0x882) & 1) || (F.u8(0x21) !== 0 && (A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff))) {
            if ((P.reachLanding(m, p, F.i32(0x18), 0, 0, 0x3c) & 0xff) &&
                !(Math.imul(m.i32(p + 0x54), m.i32(p + 0x9bc)) > -50000) &&
                (F.i32(0x54) !== 0 || F.i32(0xcc) !== 0)) { at = 0x93a7d0; continue; }
          }
          {
            const hd = i16(B.headingDifference(m, F.i32(0x18), fl() ? 0 : 0xb4));
            edi = (0x3c - div(hd, 2)) | 0;
            if (!(edi > 0x1e)) edi = 0x1e;
            const x = B.spinDriftX(m, F.i32(0x18), edi);
            m.w32(p + 0x8bc, (x + m.i32(mt() + 0x6d0)) | 0);
            const y = B.spinDriftY(m, F.i32(0x18), edi);
            m.w32(p + 0x8c0, (y + m.i32(mt() + 0x6d4)) | 0);
          }
          m.w32(p + 0x8cc, 0xcd);
          {
            const e = A.pressureField(m, p, 0x8b0, false);
            ebp = m.i32(p + 0x9bc);
            m.w32(p + 0x8c8, (Math.imul((F.i32(0x40) - 0x19) | 0, 0xf) + ebp - e) | 0);
          }
          const newer = ver() >= 0xd1;
          const team = m.u32(p + 0x6c);
          let slow = false;
          // bl holds F+0x49 on every path in (read at 009389ff)
          if (m.u8(p + 0x9c1) === 0 && (ebx & 0xff) === 0 && m.u8(m.u32(team + 0x444) + 0x890) === 0) {
            let test = true;
            if (!(A.shortOf84(m, p, m.i32(p + 0x4c)) & 0xff) &&
                ((QC.hasFlag60(m, p) & 0xffff) || (A.nearOwnEnd(m, p, m.i32(p + 0x4c), 0x1c2) & 0xff))) {
              if (A.pressureField(m, p, 0x8b0, false) !== 0 ||
                  m.u8(m.u32(m.u32(p + 0x6c) + 0x444) + 0x880) === 0) test = false;
            }
            // 4.1.5 0xd1 turned the test round (no landing: the slow pace).
            if (test) slow = ((P.reachLanding(m, p, F.i32(0x18), 0, 0, 0x64) & 0xff) !== 0) !== newer;
          }
          if (slow) {
            const v = KH.paceWithC0(m, p);
            m.w32(p + 0x8c4, v);
            const c = (m.i32(p + 0x54) - 0x64) | 0;
            if (v >= c) { at = 0x93df88; continue; }
            m.w32(p + 0x8c4, c);
            return 0;
          }
          m.w32(p + 0x8c4, A.paceBonus(m, p));
          if (ver() >= 0xd2 || m.u8(p + 0x8de) !== 0xff) { at = 0x93df88; continue; }
          {
            const q = m.u32(p + 0xab0);
            if (q === 0 || m.i32(q + 0x64) >= 0x50) { at = 0x93df88; continue; }
            if (m.u8(q + 0x9ba) === 0 && !(A.toGoal(m, q, true) < A.toGoal(m, p, false))) { at = 0x93df88; continue; }
            m.w8(p + 0x8de, m.u8(m.u32(p + 0xab0) + 0x830));
            return 0;
          }
        }
        // 0093930c-009393a4: the pass figure highest (or a through ball):
        // play it on unless the play is stopped or he is pressed.
        case 0x93930c: {
          const f2c = F.i32(0x2c), f38 = F.i32(0x38);
          if (F.u8(0x4b) !== 0 || (f2c > 0 && f2c > f38)) { at = 0x93ab8c; continue; }
          if (!(f38 > 0)) { at = 0x939d32; continue; }
          if (ver() >= 0xc9 && (A.restartPending(m, mt(), 1) & 0xff)) { at = 0x9393a4; continue; }
          if (F.i32(0x78) === 0 && !(A.stopsPlay(m, mt(), m.i32(mt() + 0x15c)) & 0xff) &&
              m.u8(mt() + 0x1fc) === 0) { at = 0x939d32; continue; }
          if ((m.u8(p + 0x882) & 1) && !(Q.queryC00(m, mt()) & 0xff) && F.i32(0x54) !== 0 && F.i32(0x38) < 0x1f4 &&
              A.pressureField(m, p, 0x8b0, false) === 0) { at = 0x939d32; continue; }
          at = 0x9393a4; continue;
        }
        // 009394b8-00939d32: the pass is played: the accuracy F+0x70 (a
        // rating roll, sight, the error), the spread edi from it and the
        // pass kind MATCH+0x15c, the heading F+0x18 to the target
        // (MATCH+0x160/0x164) nudged and spread; the record's target,
        // speed (+0x168) and range (+0x16c) set; the player kicks
        // (+0x8cc the kind).
        case 0x9394b8: {
          let t = mt();
          F.w32(0xa4, m.i32(t + 0x168));
          const kind = m.i32(t + 0x15c);
          ebx = m.i32(t + 0x160);
          ebp = m.i32(t + 0x164);
          edi = AT.rollByRating(m, p, 1, kind);
          F.w32(0x70, edi);
          if (!(A.canSee(fm, p, ebx, ebp, FBASE + 0x7f) & 0xff)) {
            const c = m.i32(p + 0xc54);
            edi = (edi + 2 * c - 0x28) | 0;
            F.w32(0x70, edi);
            if (edi < 0) { edi = 0; F.w32(0x70, 0); }
            F.w32(0x84, c);
          }
          if (!(edi < roll(m, p, (F.i32(0x1c) + 2) | 0))) {
            edi = (edi + div(AT.rollByRating(m, p, 1, m.i32(mt() + 0x15c)), 2)) | 0;
            F.w32(0x70, edi);
          }
          m.w32(TEMP_A, roll(m, p, 0x12c));
          if (roll(m, p, m.i32(p + 0x9bc)) > m.i32(TEMP_A)) { edi = (edi + 5) | 0; F.w32(0x70, edi); }
          F.w32(0xac, -1);
          t = mt();
          {
            const by = m.i32(t + 0x6d4), bx = m.i32(t + 0x6d0);
            F.w32(0x18, nudgedFull(fm, bx, by, ebx, ebp, FBASE + 0xac));
          }
          if (i16(B.headingDifference(m, F.i32(0x18), F.i32(0xac))) > 1) {
            const h = bisectFull(m, F.i32(0x18), F.i32(0xac));
            F.w32(0xac, -1);
            F.w32(0x18, h);
          }
          ebx = F.i32(0x1c);
          {
            let k = (div((m.i32(p + 0x9bc) - 0x12c) | 0, 10) + Math.imul((edi - ebx) | 0, 4) + 0x64) | 0;
            k = div(k, 8);
            if (k < 0) k = 0;
            else if (k > 0x14) k = 0x14;
            edi = (0x14 - k) | 0;
          }
          ebx = div(ebx, 2);
          F.w32(0x98, ebx);
          if (((ebx + 0xa) | 0) < edi) edi = (ebx + 0xa) | 0;
          ebp = mt();
          {
            const k15c = m.i32(ebp + 0x15c);
            if (k15c === 0x72 || k15c === 0x69 || k15c === 0x6a) {
              const c = m.i32(ebp + 0x16c);
              ebx = (ebx + div(c, 20)) | 0;
              F.w32(0x90, ebx < edi ? ebx : edi);
              const e = div((c - Math.imul((m.i32(p + 0xbc0) + F.i32(0x84)) | 0, 10)) | 0, 10);
              if (e > F.i32(0x90)) edi = e;
              else if (ebx < edi) edi = ebx;
            } else if (m.u8(p + 0x8ad) === 0) {
              const a = (div(m.i32(ebp + 0x16c), 20) + F.i32(0x98)) | 0;
              F.w32(0x90, a < edi ? a : edi);
              ebp = mt();
              ebx = m.i32(ebp + 0x16c);
              const r = AT.rollByRating(m, p, 0, k15c);
              const c = div((ebx - Math.imul((r + F.i32(0x84)) | 0, 10)) | 0, 10);
              if (c > F.i32(0x90)) {
                ebp = mt();
                const r2 = AT.rollByRating(m, p, 0, m.i32(ebp + 0x15c));
                edi = div((m.i32(ebp + 0x16c) - Math.imul((r2 + F.i32(0x84)) | 0, 10)) | 0, 10);
              } else {
                const a2 = (div(ebx, 20) + F.i32(0x98)) | 0;
                if (a2 < edi) edi = a2;
              }
            }
          }
          if (edi < 0) edi = 0;
          else if (edi > 0x23) edi = 0x23;
          {
            const f70 = F.i32(0x70);
            if (f70 < 2) {
              const c = div(F.i32(0x30), Math.imul((f70 + 1) | 0, 0x19));
              let a = div(edi, 2);
              if (!(a < c)) a = c;
              edi = (edi + a) | 0;
              if (edi < 0) edi = 0;
              else if (edi > 0x23) edi = 0x23;
            }
          }
          if (m.u8(p + 0x8af) === 0) {
            m.w32(TEMP_A, roll(m, p, m.i32(ebp + 0x16c)));
            m.w32(TEMP_B, roll(m, p, (m.i32(p + 0xbd0) + 2) | 0));
            if (m.i32(mt() + 0x180) > 0x12c) {
              const r = R.randRangeLogged(m, p, F.i32(0x84), 0x15);
              const sq = div(Math.imul(r, r), 20);
              ebp = mt();
              m.w32(ebp + 0x180, (div(Math.imul(sq, (m.i32(ebp + 0x180) - 0x12c) | 0), 20) + 0x12c) | 0);
              ebx = m.i32(p + 0xbbc);
              ebp = roll(m, p, 0x3e8);
              const s = m.i16(p + 0x80c);
              let v;
              if (roll(m, p, div(Math.imul(s, s), 200)) > ebp) { ebx = div(ebx, 2); v = (roll(m, p, ebx) + ebx) | 0; }
              else v = roll(m, p, ebx);
              if (m.i32(TEMP_A) < Math.imul((v + 5) | 0, m.i32(TEMP_B))) {
                const a = (0x16 - F.i32(0x84)) | 0;
                edi = (edi - 5) | 0;
                if ((a < edi ? a : edi) < 0) edi = 0;
                else if (a < edi) edi = a;
              }
            } else {
              ebp = m.i32(p + 0xbbc);
              ebx = roll(m, p, 0x3e8);
              const s = m.i16(p + 0x80c);
              let v;
              if (roll(m, p, div(Math.imul(s, s), 200)) > ebx) { ebx = div(ebp, 2); v = (roll(m, p, ebx) + ebx) | 0; }
              else v = roll(m, p, ebp);
              if (v >= div(m.i32(mt() + 0x180), 100)) edi = div(edi, 2);
            }
          }
          ebx = mt();
          if (m.u16(ebx + 6) >= 0xdf && F.i32(0x54) > 2) {
            const q = m.u32(ebx + 0x190);
            if (q !== 0 && (m.u8(q + 0x882) & 1) && (JC.inAttackedBoxHere(m, q) & 0xff)) edi = div(edi, 2);
          }
          if (edi !== 0) {
            const k15c = m.i32(ebx + 0x15c);
            const d3 = div(edi, 3);
            let lo, hi;
            if ((k15c === 0x72 || k15c === 0x69 || k15c === 0x6a) && F.i32(0x84) < 0x14) {
              if (F.u8(0x7f) !== 0) { lo = (-1 - edi) | 0; hi = (d3 + 1) | 0; }
              else { lo = (-1 - d3) | 0; hi = (edi + 1) | 0; }
            } else if (F.u8(0x7f) !== 0) { lo = (-1 - d3) | 0; hi = (edi + 1) | 0; }
            else if (m.u8(p + 0x8af) === 0) { lo = (-1 - edi) | 0; hi = (d3 + 1) | 0; }
            else { const d2 = div(edi, 2); lo = (-1 - d2) | 0; hi = (d2 + 1) | 0; }
            let h = (F.i32(0x18) + R.randRangeLogged(m, p, lo, hi)) | 0;
            F.w32(0x18, h);
            if (i16(h) >= 0x168) {
              h = (h - Math.imul(Math.floor(u16(h) / 360), 0x168)) | 0;
              F.w32(0x18, h);
            }
            if (i16(h) < 0) F.w32(0x18, (h + Math.imul(Math.floor(u16(0xffff - h) / 360), 0x168) + 0x168) | 0);
          }
          if (m.i32(mt() + 0x16c) > 0xc8) {
            m.w32(TEMP_A, roll(m, p, 0x4b));
            if (roll(m, p, F.i32(0x70)) < m.i32(TEMP_A)) {
              ebp = mt();
              let c = m.i32(ebp + 0x16c);
              if (m.u16(ebp + 6) >= 0xde) c = (c - 0xc8) | 0;
              const r = R.randRangeLogged(m, p, div(c, -5), div(c, 5));
              m.w32(ebp + 0x16c, (m.i32(ebp + 0x16c) + r) | 0);
            }
          }
          {
            const ac = F.i32(0xac), h = F.i32(0x18);
            if (i16(ac) !== i16(h) && edi === 0 && !(i16(ac) <= -1)) {
              // Between the two headings (the plain and the nudged one).
              ebx = mt();
              ebp = div(B.spinDriftX(m, h, m.i32(ebx + 0x16c)), 2);
              ebp = (ebp + div(B.spinDriftX(m, F.i32(0xac), m.i32(mt() + 0x16c)), 2) + m.i32(ebx + 0x6d0)) | 0;
              m.w32(ebx + 0x160, ebp);
              ebx = mt();
              ebp = div(B.spinDriftY(m, F.i32(0x18), m.i32(ebx + 0x16c)), 2);
              ebp = (ebp + div(B.spinDriftY(m, F.i32(0xac), m.i32(mt() + 0x16c)), 2) + m.i32(ebx + 0x6d4)) | 0;
              m.w32(ebx + 0x164, ebp);
            } else {
              ebx = mt();
              m.w32(ebx + 0x160, (B.spinDriftX(m, h, m.i32(ebx + 0x16c)) + m.i32(ebx + 0x6d0)) | 0);
              ebx = mt();
              const y = B.spinDriftY(m, F.i32(0x18), m.i32(ebx + 0x16c));
              m.w32(ebx + 0x164, (y + m.i32(ebx + 0x6d4)) | 0);
            }
          }
          {
            const d2 = div(edi, 2);
            const r = R.randRangeLogged(m, p, (-1 - d2) | 0, (d2 + 1) | 0);
            ebx = F.i32(0xa4);
            m.w32(mt() + 0x168, (r + ebx) | 0);
            t = mt();
            let v = m.i32(t + 0x168);
            if (v < 0) v = 0;
            else if (v > 0x32) v = 0x32;
            m.w32(t + 0x168, v);
            t = mt();
            const y = m.i32(t + 0x164);
            m.w32(mt() + 0x16c, Mv.distanceTo(m, p, m.i32(t + 0x160), y, 1));
          }
          m.w32(p + 0x8bc, -1);
          m.w32(p + 0x8c0, -1);
          m.w32(p + 0x8c4, -1);
          m.w32(p + 0x8d8, 0x10);
          m.w32(p + 0x8cc, m.i32(mt() + 0x15c));
          m.w32(p + 0x8c8, (m.i32(p + 0x9bc) + 0x64) | 0);
          return 0;
        }
        // 00939d32-00939f1b: nothing worth a kick. With F+0x5e a hoof
        // upfield (kind 0x7c, 200 out at a heading near his own); else the
        // set-piece wait (to 0093a8a8) or the hold of the position.
        case 0x939d32: {
          if (F.u8(0x5e) !== 0) {
            const r = R.randRangeLogged(m, p, -0x2d, 0x2d);
            let h = (((r & 0xffff0000) | ((r + m.u16(p + 0x50)) & 0xffff)) + 0xb4) | 0;
            F.w32(0x18, h);
            if (i16(h) > 0x167) { h = (h - 0x168) | 0; F.w32(0x18, h); }
            edi = 0;
            if (i16(h) < 0) { h = (h + 0x168) | 0; F.w32(0x18, h); }
            m.w32(mt() + 0x160, (B.spinDriftX(m, h, 0xc8) + m.i32(p + 0x48)) | 0);
            m.w32(mt() + 0x164, (B.spinDriftY(m, F.i32(0x18), 0xc8) + m.i32(p + 0x4c)) | 0);
            m.w32(mt() + 0x168, 0);
            m.w32(mt() + 0x190, 0);
            m.w32(mt() + 0x17c, R.randRangeLogged(m, p, 2, 0x12));
            m.w32(mt() + 0x15c, 0x7c);
            {
              const t = mt(), y = m.i32(t + 0x164);
              m.w32(mt() + 0x16c, Mv.distanceTo(m, p, m.i32(t + 0x160), y, 1));
            }
            return kickTail(Mv.randRangeHundredths(m, p, 0xfa, 0x190), -2, 2);
          }
          {
            const t = mt();
            ebx = 0x100;
            const draw = (m.i32(t + 0x42680) !== 0 && !(m.u32(p + 0x9c4) & 0x800)) || (m.u32(p + 0x9c4) & 0x100);
            if (draw) {
              m.w32(TEMP_A, roll(m, p, 5));
              const t2 = mt();
              if (((m.i32(t2 + 0x423d8) + Math.imul(m.i32(TEMP_A), 8) + 0x60) | 0) > m.i32(t2 + 0xb0)) { at = 0x93a8a8; continue; }
            }
          }
          if (F.u8(0x5f) !== 0) {
            m.w32(p + 0x8bc, m.i32(p + 0x80));
            if (F.i32(0x1c) === 0 && m.i32(m.u32(m.u32(p + 0x6c) + 0x538) + 0x64) >= 0x32) {
              return holdTail(fl() ? 0x96 : (L() - 0x96) | 0);
            }
            return holdTail(fl() ? 0x3c : (L() - 0x3c) | 0);
          }
          at = 0x939f1b; continue;
        }
        // 00939f1b-0093a291: keep the ball (+0x8cc 0xcb) on a quiet,
        // plain hold (+0x9c4 == 1) with draws left, or run with it.
        case 0x939f1b: {
          if (m.u8(p + 0x8af) !== 0) { at = 0x93aaef; continue; }
          if (m.u8(p + 0x882) & 1) {
            edi = (A.pressureField(m, p, 0x8b0, false) + 0x3c) | 0;
            if (A.toGoal(m, p, true) < edi) { at = 0x93aaef; continue; }
            if (m.u8(p + 0x882) & 1) { at = 0x93a28f; continue; }
          }
          if (A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) { at = 0x93a28f; continue; }
          {
            const deep = A.nearOwnEnd(m, p, m.i32(p + 0x4c), 0x1c2) & 0xff;
            edi = 0;
            if (deep && F.i32(0x1c) > 0x32 && F.i32(0x54) !== 0) { at = 0x93a291; continue; }
          }
          if (F.u8(0x21) !== 0) {
            if (ver() < 0xdc) { at = 0x93a291; continue; }
            const team = m.u32(p + 0x6c);
            if (m.u8(team + 0x570) === 0 && m.u32(team + 0x530) !== p) { at = 0x93a291; continue; }
          }
          if (m.i32(p + 0x9c4) !== 1) { at = 0x93a291; continue; }
          if (!(m.i32(mt() + 0x6d8) > F.i32(0x98))) { at = 0x93a05c; continue; }
          return keepTail();
        }
        case 0x93a05c:
          if (F.u8(0x3e) === 0 && !(A.facing(m, p, m.i32(p + 0x80), Mv.endYFlipped(m, p), 0x78, 0) & 0xff)) return runTail(0x80);
          if (m.i32(p + 0x8f4) !== 0xcb || (m.u8(p + 0x882) & 1)) return keepTail();
          if ((A.flag882Any(m, p, 6) & 0xffff) && F.i32(0x1c) !== 0) return keepTail();
          if ((A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) || F.u8(0x3e) !== 0 || m.i32(TEMP_B) === 0) return keepTail();
          return runTail(ebx);
        // 0093a291-0093a5bf: a clearance or a punt: in the attacked box
        // (kind 0x6c, at the goal mouth), or deep in the far end with a
        // cross order (+0x9c4 & 0xc0: kinds 0x6a / 0x72).
        case 0x93a28f:
          edi = 0;
          at = 0x93a291; continue;
        case 0x93a291: {
          if ((m.u32(p + 0x9c4) & 0x400) || m.u8(p + 0x8ad) !== 0) { at = 0x93aa7b; continue; }
          if (!(JC.inAttackedBoxHere(m, p) & 0xff)) { at = 0x93a37e; continue; }
          if (F.i32(0x1c) !== edi && (A.pressureField(m, p, 0x8b8, true) & 0xff)) { at = 0x93a37e; continue; }
          m.w32(mt() + 0x160, (R.randRangeLogged(m, p, -0xc8, 0xc8) + m.i32(p + 0x80)) | 0);
          m.w32(mt() + 0x164, m.i32(p + 0x84));
          m.w32(mt() + 0x168, R.randRangeLogged(m, p, 0x14, 0x32));
          m.w32(mt() + 0x190, edi);
          m.w32(mt() + 0x17c, R.randRangeLogged(m, p, 6, 0x12));
          m.w32(mt() + 0x15c, 0x6c);
          {
            const t = mt(), y = m.i32(t + 0x164);
            m.w32(mt() + 0x16c, Mv.distanceTo(m, p, m.i32(t + 0x160), y, 1));
          }
          return kickTail(Mv.randRangeHundredths(m, p, 0x15e, 0x1f4), -5, 5);
        }
        case 0x93a37e: {
          if (!(A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) || !(m.u32(p + 0x9c4) & 0xc0)) { at = 0x93a5bf; continue; }
          m.w32(mt() + 0x160, (R.randRangeLogged(m, p, -0x32, 0x32) + m.i32(p + 0x80)) | 0);
          if (fl()) {
            ebx = roll(m, p, 0xb4);
            m.w32(mt() + 0x164, (Mv.endYFlipped(m, p) - ebx) | 0);
          } else {
            ebx = roll(m, p, 0xb4);
            m.w32(mt() + 0x164, (ebx + Mv.endYFlipped(m, p)) | 0);
          }
          m.w32(mt() + 0x168, R.randRangeLogged(m, p, 0xa, 0x1e));
          m.w32(mt() + 0x17c, R.randRangeLogged(m, p, 2, 0xf));
          m.w32(mt() + 0x190, edi);
          m.w32(mt() + 0x15c, (m.u32(p + 0x9c4) & 0x40) ? 0x72 : 0x6a);
          {
            const t = mt(), y = m.i32(t + 0x164);
            m.w32(mt() + 0x16c, Mv.distanceTo(m, p, m.i32(t + 0x160), y, 1));
          }
          m.w32(mt() + 0x180, Mv.randRangeHundredths(m, p, 0x15e, 0x1f4));
          {
            const c4c = m.i32(p + 0xc4c);
            if (m.i32(p + 0xc50) > c4c) {
              const r = A.roll(m, p, 0xbd0, 2);
              m.w32(mt() + 0x184, div(r, 4));
            } else {
              const r = A.roll(m, p, 0xbd0, 2);
              m.w32(mt() + 0x184, -div(r, 4) | 0);
            }
          }
          if (m.u8(p + 0x9c4) & 0x40) {
            const x = m.i32(p + 0x48), x80 = m.i32(p + 0x80);
            const t = mt();
            if ((x > x80 && fl()) || (x < x80 && !fl())) {
              const c = m.i32(t + 0x184);
              m.w32(t + 0x184, c < 2 ? c : 2);
              const t2 = mt();
              // 4.1.5 reads +0x120 here (the other side reads +0x164).
              let y = m.i32(t2 + 0x120);
              if (y < 0x5a) y = 0x5a;
              else if (y > ((L() - 0x5a) | 0)) y = (L() - 0x5a) | 0;
              m.w32(t2 + 0x164, y);
            } else {
              const c = m.i32(t + 0x184);
              m.w32(t + 0x184, c > -2 ? c : -2);
              const t2 = mt();
              let y = m.i32(t2 + 0x164);
              if (y < 0x5a) y = 0x5a;
              else if (y > ((L() - 0x5a) | 0)) y = (L() - 0x5a) | 0;
              m.w32(t2 + 0x164, y);
            }
          }
          return kickEnd();
        }
        // 0093a5bf-0093a8cc: a throw-in / kick from the line (+0x9c4 &
        // 0x100: kind 0x76 towards the far post), else a shot on sight of
        // the goal (on to 0093a8cc), else pass or clear (00920200) or keep
        // the ball against a close marker.
        case 0x93a5bf: {
          // ebx is 0x100 on every path here (+0x8d8 takes the register)
          if (!(m.u32(p + 0x9c4) & ebx)) { at = 0x93a723; continue; }
          const amt = () => { const a = (m.i32(p + 0xc08) + 5) | 0; return Math.imul(a > 0x19 ? 0x19 : a, 10); };
          {
            const a = amt(), gy = Mv.endYFlipped(m, p), gx = Mv.goalSideFar(m, p);
            m.w32(mt() + 0x160, (B.spinDriftX(m, Mv.headingTo(m, p, gx, gy), a) + m.i32(p + 0x48)) | 0);
          }
          {
            const a = amt(), gy = Mv.endYFlipped(m, p), gx = Mv.goalSideFar(m, p);
            m.w32(mt() + 0x164, (B.spinDriftY(m, Mv.headingTo(m, p, gx, gy), a) + m.i32(p + 0x4c)) | 0);
          }
          { const t = mt(); m.w32(t + 0x168, m.i32(t + 0x6d8)); }
          { const t = mt(); m.w32(t + 0x17c, m.u16(t + 6) < 0xe0 ? 0xa : 6); }
          m.w32(mt() + 0x190, edi);
          m.w32(mt() + 0x15c, 0x76);
          {
            const t = mt(), y = m.i32(t + 0x164);
            m.w32(mt() + 0x16c, Mv.distanceTo(m, p, m.i32(t + 0x160), y, 1));
          }
          {
            const t = mt(), v = m.u16(t + 6);
            if (v >= 0xe0) m.w32(t + 0x180, (m.i32(p + 0xc08) + 0x113) | 0);
            else if (v >= 0xdb) m.w32(t + 0x180, (m.i32(p + 0xc08) + 0xfa) | 0);
            else m.w32(t + 0x180, 0xc8);
            m.w32(mt() + 0x184, edi);
          }
          return kickEnd();
        }
        case 0x93a723: {
          if (A.facing(m, p, m.i32(p + 0x80), Mv.endYFlipped(m, p), 0x6e, 0) & 0xff) { at = 0x93a8cc; continue; }
          edi = F.i32(0x54);
          if (edi === 0 || !(A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff)) { ebp = F.i32(0x1c); at = 0x93a7ea; continue; }
          const inBox = JC.inAttackedBoxHere(m, p) & 0xff;
          ebp = F.i32(0x1c);
          const oppDist = () => {
            const y = m.i32((A.pressureField(m, p, 0x8b4, false) + 0x4c) >>> 0);
            const x = m.i32((A.pressureField(m, p, 0x8b4, false) + 0x48) >>> 0);
            return Mv.distanceTo(m, p, x, y, 1);
          };
          if (inBox && ebp !== 0 && !(oppDist() > 0x32)) { at = 0x93a7d0; continue; }
          m.w32(TEMP_A, roll(m, p, 0x14));
          if (!(ebp > ((m.i32(TEMP_A) + 0x1e) | 0))) { at = 0x93a7ea; continue; }
          if (oppDist() > 0x28) { at = 0x93a7ea; continue; }
          at = 0x93a7d0; continue;
        }
        case 0x93a7d0:
          PO.passOrClear(m, p, 1);
          return 0;
        case 0x93a7ea: {
          if (F.u8(0x3e) !== 0) { at = 0x93a8d0; continue; }
          edi = (edi !== 0 || F.i32(0xcc) !== 0 || F.i32(0xd0) !== 0) ? 3 : 2;
          if (!(m.i32((A.pressureField(m, p, 0x8b4, false) + 0x64) >>> 0) > Math.imul(edi, 10))) { at = 0x93a8d0; continue; }
          m.w32(TEMP_A, roll(m, p, 0x1e));
          if (ebp >= ((m.i32(TEMP_A) + 0x1e) | 0)) { at = 0x93a8d0; continue; }
          if (m.u8(p + 0x9c4) & 1) return runTail(0x80);
          m.w32(TEMP_A, roll(m, p, 5));
          {
            const t = mt();
            if (!(((m.i32(t + 0x423d8) + Math.imul(m.i32(TEMP_A), 8) + 0xa0) | 0) > m.i32(t + 0xb0))) { at = 0x93a7d0; continue; }
          }
          at = 0x93a8a8; continue;
        }
        case 0x93a8a8:
          m.w32(p + 0x8cc, 0xcc);
          m.w32(p + 0x9bc, F.i32(0xc8));
          return 0;
        // 0093a8cc-0093aaef: no shot on: run with the ball (+0x8cc 0xca),
        // or pass or clear (00920200), or keep it.
        case 0x93a8cc:
          ebp = F.i32(0x1c);
          at = 0x93a8d0; continue;
        case 0x93a8d0: {
          // ebx is 0x100 on every path here (+0x8d8 takes the register)
          let low = ebp < 0x64 && F.u8(0x3e) === 0 && !(A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) &&
            A.roll(m, p, 0xbd0, 2) !== 0;
          if (!low && ebp >= 0x14) { at = 0x93a7d0; continue; }
          if (F.u8(0x21) !== 0 || !(m.u8(p + 0x9c4) & 1)) { at = 0x93a7d0; continue; }
          m.w32(TEMP_A, A.roll(m, p, 0xbb8, 2));
          m.w32(TEMP_B, A.roll(m, p, 0xbd0, 2));
          if (m.u8(p + 0x882) & 1) { at = 0x93aa65; continue; }
          if (!(A.facing(m, p, m.i32(p + 0x80), Mv.endYFlipped(m, p), 0x6e, 0) & 0xff) &&
              m.i32(TEMP_B) > m.i32(TEMP_A)) return runTail(0x80);
          if (m.u8(p + 0x882) & 1) { at = 0x93aa65; continue; }
          if ((A.flag882Any(m, p, 6) & 0xffff) && ebp !== 0) { at = 0x93aa65; continue; }
          if (A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) { at = 0x93aa65; continue; }
          return runTail(ebx);
        }
        case 0x93aa65:
          if (roll(m, p, 0x14) === 0) { at = 0x93a7d0; continue; }
          return keepTail();
        // 0093aa7b: in the box with a set piece order (+0x9c4 & 0x400) or
        // the hold-up: a clearance (kind 0x74) at the goal mouth.
        case 0x93aa7b: {
          m.w32(mt() + 0x160, (R.randRangeLogged(m, p, -0xc8, 0xc8) + m.i32(p + 0x80)) | 0);
          m.w32(mt() + 0x164, m.i32(p + 0x84));
          m.w32(mt() + 0x168, R.randRangeLogged(m, p, 0x14, 0x32));
          m.w32(mt() + 0x190, edi);
          m.w32(mt() + 0x17c, R.randRangeLogged(m, p, 6, 0x12));
          m.w32(mt() + 0x15c, 0x74);
          {
            const t = mt(), y = m.i32(t + 0x164);
            m.w32(mt() + 0x16c, Mv.distanceTo(m, p, m.i32(t + 0x160), y, 1));
          }
          return kickTail(Mv.randRangeHundredths(m, p, 0x15e, 0x1f4), -5, 5);
        }
        // 0093aaef: the keeper (+0x8af) facing upfield runs it out (+0x8cc
        // 0xca), else pass or clear.
        case 0x93aaef: {
          edi = 0xca;
          if (ver() >= 0xca && m.u8(p + 0x8af) !== 0) { at = 0x93a7d0; continue; }
          {
            const y = Mv.behindEndY(m, p);
            if (!(A.facing(m, p, m.i32(p + 0x80), y, 0xb4, 0) & 0xff)) { at = 0x93a7d0; continue; }
          }
          if (ver() >= 0xca) {
            const y = Mv.endYFlipped(m, p);
            if (A.facing(m, p, m.i32(p + 0x80), y, 0x5a, 0) & 0xff) { at = 0x93a7d0; continue; }
          }
          return runTail(0x80);
        }
        // 0093ab8c-0093b5ee: the shot. The figure F+0x28 (a direct order
        // +0x9c4 bit 7 on the rating draw, the run-up, the error, the
        // keeper's distance), then the kind of kick +0x1a0 (300..316).
        case 0x93ab8c: {
          let al = 0;
          if (m.u8(p + 0x9c4) & 0x80) {
            m.w32(TEMP_A, roll(m, p, ver() < 0xdc ? 0x14 : 0xa));
            al = KH.rating(m, p, F.i32(0x30), 1) > m.i32(TEMP_A) ? 1 : 0;
          }
          edi = F.i32(0x1c);
          if (!((m.u8(p + 0x9c4) & 0x80) && !al) && edi < 0xa && F.i32(0x28) > roll(m, p, edi)) {
            const r = roll(m, p, edi);
            F.w32(0x28, F.i32(0x28) + (0xa - div(r, 2)));
          }
          m.w32(TEMP_A, roll(m, p, 0x1f4));
          if (roll(m, p, m.i32(p + 0x9bc)) > m.i32(TEMP_A)) F.w32(0x28, F.i32(0x28) + 5);
          if (m.u8(p + 0x9c0) !== 0) {
            let a = (-div(F.i32(0x30), 16) - div(edi, 2) + 0x12) | 0;
            if (a < 3) a = 3;
            else if (a > 0xf) a = 0xf;
            const c = (F.i32(0x28) + a) | 0;
            m.w32(TEMP_B, a);
            F.w32(0x28, c);
            if (!(c > 2 * a)) F.w32(0x28, 2 * a);
          }
          const f9c4 = m.u32(p + 0x9c4);
          ebp = 0x136;
          const kind = v => { m.w32(mt() + 0x1a0, v); return 0x93b5ee; };
          if (f9c4 & 0x200) {
            if (F.i32(0x28) > roll(m, p, 0xa)) {
              const k = roll(m, p, 3);
              at = kind(k === 0 ? 0x138 : k === 1 ? 0x139 : 0x13a); continue;
            }
            at = kind(0x13b); continue;
          }
          if (f9c4 & 0x80) { at = kind(0x130); continue; }
          if (m.i32(p + 0x8f4) === 0x2c1) { at = kind(0x135); continue; }
          if (F.u8(0x5e) !== 0) { at = kind(0x131); continue; }
          {
            const a8 = F.i32(0xa8);
            edi = a8 < 0x64 ? (div(Math.imul((0x64 - a8) | 0, 0x4b), 100) + 0x32) | 0 : 0x32;
          }
          const keeper = m.u8(p + 0x8af) !== 0;
          const edx = F.i32(0x30);
          if (keeper && !(edx > 0x64) &&
              (F.u8(0x23) !== 0 || F.i16(0x6c) > div(Math.imul(edi, edx), 100))) { at = kind(0x137); continue; }
          if (!keeper) {
            let c = 0;
            if (ver() >= 0xdc && ((0x28 - absd((m.i32(p + 0x48) - m.i32(p + 0x80)) | 0)) | 0) >= 0) {
              c = (0x28 - absd((m.i32(p + 0x48) - m.i32(p + 0x80)) | 0)) | 0;
            }
            if (edx < ((F.i16(0x6c) + c + F.i32(0x28) + 0x28) | 0)) { at = kind(ebp); continue; }
          }
          if (m.u8(p + 0x8af) === 0) {
            let test = true;
            if (edx > 0xb4 && F.u8(0x22) === 0) {
              if (ver() < 0xd2 || F.u8(0x95) === 0 || edx > Math.imul((F.i16(0x6c) + 6) | 0, 10)) test = false;
            }
            if (test) {
              if (F.u8(0x23) !== 0) { at = kind(ebp); continue; }
              edi = Math.imul(edi, edx);
              const c = F.i16(0x6c);
              if (c > div(edi, 300) || c > div(edx, 10)) { at = kind(ebp); continue; }
            }
          }
          m.w32(TEMP_B, F.u8(0x3f) !== 0 ? -0xa : F.u8(0x22) !== 0 ? 0 : (F.u8(0x4a) !== 0 ? 2 : 5));
          edi = F.i32(0x28);
          m.w32(TEMP_A, roll(m, p, edi));
          m.w32(TEMP_B, roll(m, p, m.i32(TEMP_B)));
          if (ver() >= 0xdd) {
            if (F.u8(0x3f) === 0) {
              if (edi === 0) { at = 0x93b5ee; continue; }
              if (F.i32(0x54) === 0 && !(F.i32(0x1c) < 2 * m.i32(p + 0xbd0))) { at = 0x93b5ee; continue; }
            }
          } else {
            if (!(m.i32(TEMP_A) > m.i32(TEMP_B))) { at = 0x93b5ee; continue; }
            if (F.i32(0x54) === 0 && !(F.i32(0x1c) < 2 * m.i32(p + 0xbd0))) { at = 0x93b5ee; continue; }
            if (F.u8(0x4b) !== 0) { at = 0x93b5ee; continue; }
          }
          at = 0x93afa1; continue;
        }
        // 0093afa1-0093b20c: a cross-shot to a free side player (bl: he is
        // between the player and the goal's middle, or near it).
        case 0x93afa1: {
          let bl = 0;
          let go = true;
          if (F.u8(0x4a) !== 0) {
            if (F.u8(0x4b) !== 0 || F.u8(0x23) !== 0) go = false;
          } else {
            if (F.u8(0x4b) !== 0 || F.u8(0x23) !== 0 || m.u8(p + 0x8af) !== 0 || side() === 0) go = false;
            if (go) {
              m.w32(TEMP_A, Mv.randBa8(m, p));
              edi = (m.i32(TEMP_A) + A.rollBa0(m, p)) | 0;
              m.w32(TEMP_A, edi);
              if (!(m.i32(TEMP_A) > roll(m, p, 0x32))) go = false;
            }
            if (go) {
              let gy = Mv.endYFlipped(m, p);
              edi = Mv.distanceTo(m, side(), (m.i32(p + 0x80) - 0x28) | 0, gy, 1);
              gy = Mv.endYFlipped(m, p);
              ebp = Mv.distanceTo(m, side(), (m.i32(p + 0x80) + 0x28) | 0, gy, 1);
              const e = div((F.i32(0x30) - m.i32(p + 0xba0)) | 0, 3);
              const hi = e >= 0x3c ? e : 0x3c, lo = e < 0x28 ? 0x28 : e;
              const r = R.randRangeLogged(m, p, lo, hi);
              m.w32(TEMP_A, r);
              if (edi > ebp) {
                if (!(edi > r)) go = false;
                else { F.w8(0x4a, 1); F.w8(0x96, 1); }
              } else if (!(ebp > r)) go = false;
              else { F.w8(0x4a, 1); F.w8(0x97, 1); }
            }
          }
          if (go && m.u8(p + 0x8af) === 0) {
            const e = A.rollBa0(m, p);
            m.w32(TEMP_A, e);
            let a = (0x14 - div(e, 2)) | 0;
            if (a < 0xa) a = 0xa;
            if (!(F.i32(0x30) < Math.imul(a, 10))) {
              const x80 = m.i32(p + 0x80);
              const sy = m.i32(side() + 0x4c), sx = m.i32(side() + 0x48);
              const d = B.distanceBetween(x80, Mv.endYFlipped(m, p), sx, sy);
              edi = div(Math.imul(d, 2), 3);
              const s = side();
              const c = (Math.imul(m.i32(mt() + 0x6d8), 3) + m.i32(s + 0x64)) | 0;
              if (c > edi || m.i32(side() + 0x64) >= 0x32) {
                const d2 = (m.i32(side() + 0x48) - m.i32(p + 0x80)) | 0;
                if (absd(d2) < 0x1e) bl = 1;
                else {
                  edi = m.i32(p + 0x48);
                  if (edi > m.i32(side() + 0x48) && m.i32(side() + 0x48) > m.i32(p + 0x80)) bl = 1;
                  else if (edi < m.i32(side() + 0x48) && m.i32(side() + 0x48) < m.i32(p + 0x80)) bl = 1;
                }
              }
            }
          }
          ebx = (ebx & ~0xff) | bl;
          at = 0x93b20c; continue;
        }
        // 0093b20c-0093b5ee: a volley (F+0x3f), a header or a lob decide
        // the kind; a powerful shot (0x12f) needs the pace over F+0xc0.
        case 0x93b20c: {
          let bl = ebx & 0xff;
          const lift = F.u8(0x3f) !== 0 ? (div(m.i32(p + 0xbd0), 2) + 0xb4) | 0 : (F.u8(0x22) !== 0 ? 0xb4 : 0);
          {
            const c = m.i32(mt() + 0x6d8);
            edi = roll(m, p, (Math.imul((0x32 - Math.imul(Math.imul(c, c), c)) | 0, 4) - lift) | 0);
            m.w32(TEMP_A, edi);
          }
          bl = bl && (F.i32(0x54) !== 0 || F.u8(0x3f) !== 0) ? 1 : 0;
          let al = 0;
          {
            let draw;
            if (F.u8(0x3f) !== 0) draw = bl !== 0;
            else if (A.toGoal(m, side(), true) > 0xb4) { edi = m.i32(TEMP_A); draw = bl !== 0; }
            else draw = bl !== 0 && A.rollBa0(m, p) !== 0;
            if (draw) {
              const r = A.roll(m, p, 0xbd0, 2);
              edi = m.i32(TEMP_A);
              if (r > edi) al = 1;
            } else edi = m.i32(TEMP_A);
          }
          {
            const v = ver();
            if (v >= 0xdd) {
              if (al) al = m.i8(p + 0x818) > (F.u8(0x3f) !== 0 ? div(edi, 2) : edi) ? 1 : 0;
            } else if (v >= 0xd3) {
              if (al) {
                if (F.u8(0x3f) !== 0) edi = div(edi, 2);
                al = i8(KH.rollByte818(m, p)) > edi ? 1 : 0;
              }
            }
          }
          let power;
          if (F.u8(0x3f) !== 0) power = al !== 0;
          else power = al !== 0 && A.roll(m, p, 0xb8c, 2) !== 0;
          if (power) {
            edi = F.i32(0xc0);
            let ok = true;
            if (m.i32(p + 0x54) > edi) {
              if (ver() >= 0xdd) {
                m.w32(TEMP_A, A.roll(m, p, 0xbd0, 2));
                const r = A.roll(m, p, 0xbd0, 2);
                m.w32(TEMP_A, (m.i32(TEMP_A) + r) | 0);
              } else m.w32(TEMP_A, A.roll(m, p, 0xbd0, 2));
              if (roll(m, p, (m.i32(p + 0x54) - edi) | 0) > m.i32(TEMP_A)) ok = false;
            }
            if (ok) { m.w32(mt() + 0x1a0, 0x12f); at = 0x93b5ee; continue; }
          }
          edi = F.i32(0x6c);
          al = (F.u8(0x22) !== 0 || i16(edi) > 0x2d) ? 1 : 0;
          F.w8(0x22, al);
          const kind = v => { m.w32(mt() + 0x1a0, v); return 0x93b5ee; };
          if (m.u8(p + 0x8af) !== 0) {
            if (al && F.i32(0x28) !== 0) { at = kind(0x134); continue; }
            const sq = Math.imul(F.i32(0x28), F.i32(0x28));
            ebp = (0x3e8 - sq) | 0;
            m.w32(TEMP_A, roll(m, p, ebp));
            if (Mv.randHundredths(m, p, m.i32(mt() + 0x6dc)) > m.i32(TEMP_A)) {
              m.w32(TEMP_A, roll(m, p, 0x14));
              if (roll(m, p, F.i16(0x6c)) < m.i32(TEMP_A)) { at = kind(0x133); continue; }
              m.w32(TEMP_A, roll(m, p, ebp));
              if (roll(m, p, F.i32(0x70)) >= m.i32(TEMP_A)) { at = 0x93b5ee; continue; }
            } else if (F.i32(0x1c) >= roll(m, p, (div(sq, 5) + F.i16(0x6c)) | 0)) { at = 0x93b5ee; continue; }
            at = kind(0x134); continue;
          }
          ebx = F.i32(0x28);
          if (al && ebx !== 0) { at = kind(0x12e); continue; }
          ebp = F.i32(0x1c);
          if (F.u8(0x4a) !== 0 && ebx !== 0 && F.i32(0x54) !== 0 && ebp < i16(edi)) { at = kind(0x12e); continue; }
          m.w32(TEMP_A, A.roll(m, p, 0xbd0, 2));
          m.w32(TEMP_A, Math.imul(A.rollBa0(m, p), m.i32(TEMP_A)));
          m.w32(TEMP_B, roll(m, p, 0xc8));
          if (F.i32(0x30) > 0x78 && m.i32(TEMP_A) > m.i32(TEMP_B) &&
              (KH.cornerChoice(fm, p, FBASE + 0x24, (mt() + 0x1c5) >>> 0) & 0xff)) { at = kind(0x13c); continue; }
          m.w32(TEMP_A, roll(m, p, 0x14));
          edi = i16(edi);
          if (roll(m, p, edi) < m.i32(TEMP_A)) {
            m.w32(TEMP_A, Math.imul(A.roll(m, p, 0xbb8, 2), ebx));
            if (m.i32(TEMP_A) > roll(m, p, 0xc8)) { at = kind(0x12d); continue; }
          }
          if (ebp >= roll(m, p, (div(Math.imul(ebx, ebx), 5) + edi) | 0)) { at = 0x93b5ee; continue; }
          at = kind(0x12e); continue;
        }
        // 0093b5ee: by the kind of kick (+0x1a0, jump table 0093df98).
        case 0x93b5ee: {
          edi = mt();
          switch ((m.i32(edi + 0x1a0) - 300) | 0) {
            case 0: at = 0x93b60c; continue;
            case 1: at = 0x93b81d; continue;
            case 2: at = 0x93bb61; continue;
            case 3: at = 0x93bf84; continue;
            case 4: at = 0x93c683; continue;
            case 5: at = 0x93c870; continue;
            case 6: at = 0x93c9ee; continue;
            case 7: at = 0x93cded; continue;
            case 8: at = 0x93cbcc; continue;
            case 9: at = 0x93cbc1; continue;
            case 10: case 11: at = 0x93cf94; continue;
            case 12: at = 0x93c2cb; continue;
            case 13: at = 0x93c374; continue;
            case 14: at = 0x93c47b; continue;
            case 15: at = 0x93c55c; continue;
            case 16: at = 0x93be90; continue;
            default: at = 0x93d38b; continue;
          }
        }
        // 0093b60c (+0x1a0 300): a placed kick at the order's target (F+0x4b
        // set: +0x160..+0x184 hold it), else a driven shot past the keeper.
        case 0x93b60c: {
          if (F.u8(0x4b) !== 0) {
            const t = mt();
            const a = m.i32(t + 0x184), x = m.i32(t + 0x160), y = m.i32(t + 0x164), h = m.i32(t + 0x168);
            m.w32(t + 0x1c0, a);
            F.w32(0x24, x); F.w32(0x44, y); F.w32(0x68, h);
            dist1b0(x, y, () => Mv.distanceTo(m, p, x, Mv.endYFlipped(m, p), 1));
            m.w32(mt() + 0x1b4, m.i32(mt() + 0x17c));
            F.w32(0x34, m.i32(mt() + 0x180));
            at = 0x93d38b; continue;
          }
          edi = (B.spinDriftX(m, m.u16(p + 0x50), F.i32(0x30)) + m.i32(p + 0x48)) | 0;
          {
            const x80 = m.i32(p + 0x80);
            F.w32(0x24, edi);
            if (edi < ((x80 - 0x1e) | 0)) { edi = (x80 - 0x1e) | 0; F.w32(0x24, edi); }
            else if (edi > ((x80 + 0x1e) | 0)) { edi = (x80 + 0x1e) | 0; F.w32(0x24, edi); }
          }
          ebp = Mv.endYFlipped(m, p);
          F.w32(0x44, ebp);
          F.w32(0x68, roll(m, p, 0x14));
          m.w32(mt() + 0x1c0, R.randRangeLogged(m, p, -2, 2));
          curl1c0(r => div(Math.imul(r, 0xb), 30));
          dist1b0(edi, ebp, () => Mv.distanceTo(m, p, edi, Mv.endYFlipped(m, p), 1));
          m.w32(mt() + 0x1b4, (roll(m, p, 6) - 1) | 0);
          {
            let v = (Mv.randRangeHundredths(m, p, 0x12c, 0x190) + Math.imul(F.i32(0x28), 20)) | 0;
            if (v < 0x1f4) v = 0x1f4;
            else if (v > 0x258) v = 0x258;
            F.w32(0x34, v);
          }
          at = 0x93d38b; continue;
        }
        // 0093b81d (+0x1a0 301): placed inside a post (off 0x1e, 0x26 for a
        // good finisher), or a mishit near the middle.
        case 0x93b81d: {
          const r = roll(m, p, 0x2d);
          ebp = F.i32(0x1c);
          ebx = F.i32(0x28);
          let tx;
          if (((ebx + 2 * (0xa - ebp)) | 0) < r) {
            edi = ebx;
            tx = m.i32(p + 0x80);
          } else {
            edi = 0x1e;
            if (ebx > roll(m, p, 0x19) && ebp < roll(m, p, 0x14) &&
                m.i32(p + 0x9bc) > R.randRangeLogged(m, p, -0xc8, 0xc8)) edi = 0x26;
            {
              const t = mt();
              const sy = m.i32(side() + 0x4c), sx = m.i32(side() + 0x48);
              F.w32(0x18, angleFull(m, m.i32(t + 0x6d0), m.i32(t + 0x6d4), sx, sy));
            }
            const x80 = m.i32(p + 0x80);
            let t = mt(), gy = Mv.endYFlipped(m, p);
            const hMinus = angleFull(m, m.i32(t + 0x6d0), m.i32(t + 0x6d4), (x80 - edi) | 0, gy);
            t = mt(); gy = Mv.endYFlipped(m, p);
            const hPlus = angleFull(m, m.i32(t + 0x6d0), m.i32(t + 0x6d4), (m.i32(p + 0x80) + edi) | 0, gy);
            const a = B.headingDifference(m, hMinus, F.i32(0x18));
            const b = B.headingDifference(m, hPlus, F.i32(0x18));
            ebx = aimSide(a, b, edi, true);
            F.w32(0x24, ebx);
            edi = F.i32(0x28);
            if (roll(m, p, edi) >= 5) { at = 0x93ba47; continue; }
            const x = m.i32(p + 0x80);
            const lo = ebx > x ? x : ebx, hi = ebx > x ? ebx : x;
            tx = R.randRangeLogged(m, p, (lo - 1) | 0, (hi + 1) | 0);
          }
          F.w32(0x24, tx);
          at = 0x93ba47; continue;
        }
        case 0x93ba47: {
          ebx = Mv.endYFlipped(m, p);
          F.w32(0x44, ebx);
          F.w32(0x68, (roll(m, p, 0xf) + 5) | 0);
          m.w32(mt() + 0x1c0, R.randRangeLogged(m, p, -2, 2));
          curl1c0(r => div(Math.imul(r, 0xb), 30));
          dist1b0(F.i32(0x24), ebx, () => {
            const x = m.i32(p + 0x80);
            return Mv.distanceTo(m, p, x, Mv.endYFlipped(m, p), 1);
          });
          m.w32(mt() + 0x1b4, 0);
          F.w32(0x34, Mv.randRangeHundredths(m, p, (Math.imul(edi, 3) + 0x28a) | 0, 0x352));
          F.w32(0x28, minus(edi, 2));
          at = 0x93d38b; continue;
        }
        // 0093bb61 (+0x1a0 302): a curler inside a post (off 0x23, before
        // 0xdb sometimes off by up to 20), its pull by the angle.
        case 0x93bb61: {
          ebp = 0x23;
          if (ver() < 0xdb) {
            const r = roll(m, p, 0x2d);
            if (((F.i32(0x28) + 2 * (0xa - F.i32(0x1c))) | 0) < r &&
                m.i32(p + 0x9bc) > R.randRangeLogged(m, p, -0xc8, 0xc8)) {
              ebp = (R.randRangeLogged(m, p, -0x14, 0x14) + 0x23) | 0;
            }
          }
          {
            const t = mt();
            const sy = m.i32(side() + 0x4c), sx = m.i32(side() + 0x48);
            F.w32(0x18, angleFull(m, m.i32(t + 0x6d0), m.i32(t + 0x6d4), sx, sy));
          }
          const x80 = m.i32(p + 0x80);
          let t = mt(), gy = Mv.endYFlipped(m, p);
          const hMinus = angleFull(m, m.i32(t + 0x6d0), m.i32(t + 0x6d4), (x80 - ebp) | 0, gy);
          t = mt(); gy = Mv.endYFlipped(m, p);
          const hPlus = angleFull(m, m.i32(t + 0x6d0), m.i32(t + 0x6d4), (m.i32(p + 0x80) + ebp) | 0, gy);
          let a = B.headingDifference(m, hMinus, F.i32(0x18));
          F.w32(0x84, u16(B.headingDifference(m, hPlus, F.i32(0x18))));
          {
            let q = div(F.i32(0x30), 10);
            if (q < 2) q = 1;
            a = (u16(a) + div((m.i32(p + 0x80) - m.i32(p + 0x48)) | 0, q)) | 0;
          }
          F.w32(0x24, aimSide(a, F.i32(0x84), ebp, false));
          edi = Mv.endYFlipped(m, p);
          F.w32(0x44, edi);
          F.w32(0x68, 0);
          m.w32(mt() + 0x1c0, R.randRangeLogged(m, p, -2, 2));
          curl1c0(r => div(r, 2));
          dist1b0(F.i32(0x24), edi, () => Mv.distanceTo(m, p, F.i32(0x24), Mv.endYFlipped(m, p), 1));
          m.w32(mt() + 0x1b4, (roll(m, p, 3) - 1) | 0);
          {
            const v = (Mv.randRangeHundredths(m, p, 0x12c, 0x190) + Math.imul(F.i32(0x28), 12)) | 0;
            const half = (div(m.i32(mt() + 0x1b0), 2) + 0xfa) | 0;
            F.w32(0x34, v);
            if (v < half) F.w32(0x34, half);
            else if (v > 0x28a) F.w32(0x34, 0x28a);
          }
          F.w32(0x28, minus(F.i32(0x28), 2));
          at = 0x93d38b; continue;
        }
        // 0093be90 (+0x1a0 316): the shot along F+0x24, kept within 0x27 of
        // the goal's middle.
        case 0x93be90: {
          {
            const x80 = m.i32(p + 0x80);
            ebp = F.i32(0x24);
            if (ebp < ((x80 - 0x27) | 0)) { ebp = (x80 - 0x27) | 0; F.w32(0x24, ebp); }
            else if (ebp > ((x80 + 0x27) | 0)) { ebp = (x80 + 0x27) | 0; F.w32(0x24, ebp); }
          }
          edi = Mv.endYFlipped(m, p);
          F.w32(0x44, edi);
          F.w32(0x68, (roll(m, p, 0xa) + 0xa) | 0);
          m.w32(mt() + 0x1c0, (div(m.i32(p + 0xbd0), 3) + 5) | 0);
          dist1b0(ebp, edi, () => Mv.distanceTo(m, p, ebp, edi, 1));
          m.w32(mt() + 0x1b4, (roll(m, p, 6) + 1) | 0);
          edi = F.i32(0x28);
          {
            const v = Mv.randRangeHundredths(m, p, (Math.imul(edi, 3) + 0x1f4) | 0, 0x2ee);
            F.w32(0x34, v >= 0x258 ? 0x258 : v);
          }
          F.w32(0x28, minus(edi, 2));
          at = 0x93d38b; continue;
        }
        // 0093bf84 (+0x1a0 303): a chip over the keeper, aimed at the open
        // side (the side runs F+0x96/0x97), its height by his reach +0xbd0.
        case 0x93bf84: {
          edi = m.i32(p + 0x80);
          F.w32(0x24, edi);
          ebx = Mv.endYFlipped(m, p);
          F.w32(0x44, ebx);
          F.w32(0x68, 0xa);
          if (F.u8(0x96) !== 0) F.w32(0x24, (edi - 0x23) | 0);
          else if (F.u8(0x97) !== 0) F.w32(0x24, (edi + 0x23) | 0);
          else {
            let look = true;
            if (F.i32(0x54) !== 0 && F.i32(0x70) < Math.imul(A.roll(m, p, 0xbc4, 2), 5)) look = false;
            if (!look || !(A.canSee(m, p, edi, ebx, 0) & 0xff)) {
              const x = m.i32(p + 0x80);
              let done = false;
              if (m.i32(side() + 0x48) > x &&
                  (A.canSee(m, p, (x - 0x1e) | 0, Mv.endYFlipped(m, p), 0) & 0xff)) {
                F.w32(0x24, (m.i32(p + 0x80) - 0x1e) | 0);
                done = true;
              }
              if (!done) {
                const x2 = m.i32(p + 0x80);
                if (A.canSee(m, p, (x2 + 0x1e) | 0, Mv.endYFlipped(m, p), 0) & 0xff) {
                  F.w32(0x24, (m.i32(p + 0x80) + 0x1e) | 0);
                }
              }
            }
          }
          dist1b0(F.i32(0x24), ebx, () => Mv.distanceTo(m, p, F.i32(0x24), Mv.endYFlipped(m, p), 1));
          m.w32(mt() + 0x1b4, R.randRangeLogged(m, p, 0xa, 0xf));
          {
            let cap = null;
            const quick = (m.u8(p + 0x9c0) !== 0 && F.i32(0x1c) < 2 * m.i32(p + 0xbd0)) ||
              (m.u8(p + 0x9c1) !== 0 && F.i32(0x1c) < m.i32(p + 0xbd0));
            const late = () => ver() >= 0xd3 ? (div(F.i32(0x98), 4) + 8) | 0 : (div(m.i32(p + 0xbd0), 4) + 7) | 0;
            if (quick) {
              if (ver() >= 0xd3 && m.i32(mt() + 0x6d8) === 0) cap = (div(F.i32(0x98), 4) + 8) | 0;
            } else if (roll(m, p, m.i32(mt() + 0x6d8)) === 0) {
              m.w32(TEMP_A, roll(m, p, 0x186a0));
              let fix = true;
              if (A.rollBa0(m, p) > m.i32(TEMP_A)) {
                m.w32(TEMP_A, roll(m, p, 0x64));
                const e = roll(m, p, 0x64);
                if (A.roll(m, p, 0xbd0, 2) > e) fix = false;
              }
              if (fix) {
                const t = mt();
                const r = A.roll(m, p, 0xbd0, 2);
                let v = div(Math.imul(r, m.i32(t + 0x1b4)), 30);
                m.w32(t + 0x1b4, v);
                const t2 = mt();
                v = m.i32(t2 + 0x1b4);
                m.w32(t2 + 0x1b4, v > 6 ? v : 6);
              }
              if (m.i32(mt() + 0x6d8) === 0) cap = late();
            }
            if (cap !== null) {
              const t = mt(), v = m.i32(t + 0x1b4);
              m.w32(t + 0x1b4, v >= cap ? cap : v);
            }
          }
          m.w32(mt() + 0x1c0, R.randRangeLogged(m, p, -2, 2));
          curl1c0(r => div(r, 3));
          {
            const v = Mv.randRangeHundredths(m, p, -0x64, 0x64);
            F.w32(0x34, (v + div(F.i32(0x80), 4) + 0x118) | 0);
          }
          F.w32(0x28, minus(F.i32(0x28), 0xa));
          at = 0x93d38b; continue;
        }
        // 0093c2cb (+0x1a0 312): a scuffed shot, wide by up to 40.
        case 0x93c2cb: {
          ebp = (R.randRangeLogged(m, p, -0x28, 0x28) + m.i32(p + 0x80)) | 0;
          F.w32(0x24, ebp);
          edi = Mv.endYFlipped(m, p);
          F.w32(0x44, edi);
          F.w32(0x68, (R.randRangeLogged(m, p, -5, 5) + 0x14) | 0);
          F.w32(0x34, (Math.imul(F.i32(0x28), 3) + 0x2ee) | 0);
          dist1b0(ebp, edi, () => Mv.distanceTo(m, p, ebp, Mv.endYFlipped(m, p), 1));
          m.w32(mt() + 0x1b4, 0);
          m.w32(mt() + 0x1c0, 0);
          at = 0x93d38b; continue;
        }
        // 0093c374 (+0x1a0 313): just wide of a post (0x26).
        case 0x93c374: {
          edi = roll(m, p, 2) !== 0 ? (m.i32(p + 0x80) - 0x26) | 0 : (m.i32(p + 0x80) + 0x26) | 0;
          F.w32(0x24, edi);
          ebp = Mv.endYFlipped(m, p);
          F.w32(0x44, ebp);
          F.w32(0x68, roll(m, p, 0xa));
          dist1b0(edi, ebp, () => Mv.distanceTo(m, p, edi, Mv.endYFlipped(m, p), 1));
          m.w32(mt() + 0x1c0, div(A.roll(m, p, 0xbd0, 2), 4));
          m.w32(mt() + 0x1b4, (roll(m, p, 6) - 1) | 0);
          {
            let v = (Mv.randRangeHundredths(m, p, 0x12c, 0x190) + Math.imul((F.i32(0x28) + 0xa) | 0, 0xe)) | 0;
            if (v < 0x1c2) v = 0x1c2;
            else if (v > 0x28a) v = 0x28a;
            F.w32(0x34, v);
          }
          at = 0x93d38b; continue;
        }
        // 0093c47b (+0x1a0 314): a hard shot wide by up to 40.
        case 0x93c47b: {
          edi = (R.randRangeLogged(m, p, -0x28, 0x28) + m.i32(p + 0x80)) | 0;
          F.w32(0x24, edi);
          ebp = Mv.endYFlipped(m, p);
          F.w32(0x44, ebp);
          F.w32(0x68, roll(m, p, 0x14));
          dist1b0(edi, ebp, () => Mv.distanceTo(m, p, edi, Mv.endYFlipped(m, p), 1));
          m.w32(mt() + 0x1c0, div(A.roll(m, p, 0xbd0, 2), 4));
          m.w32(mt() + 0x1b4, (roll(m, p, 6) - 1) | 0);
          {
            let v = (Mv.randRangeHundredths(m, p, 0x12c, 0x190) + Math.imul((F.i32(0x28) + 0xa) | 0, 0xe)) | 0;
            if (v < 0x1f4) v = 0x1f4;
            else if (v > 0x28a) v = 0x28a;
            F.w32(0x34, v);
          }
          at = 0x93d38b; continue;
        }
        // 0093c55c (+0x1a0 315): 1 in 5 anywhere within 30, else off a post
        // (0x1e) either side (jump table 0093dfdc).
        case 0x93c55c: {
          const k = roll(m, p, 5);
          if (k === 0 || k === 1) { edi = (m.i32(p + 0x80) - 0x1e) | 0; F.w32(0x24, edi); }
          else if (k === 2 || k === 3) { edi = (m.i32(p + 0x80) + 0x1e) | 0; F.w32(0x24, edi); }
          else {
            const x = m.i32(p + 0x80);
            edi = (R.randRangeLogged(m, p, -0x1e, 0x1e) + x) | 0;
            F.w32(0x24, edi);
          }
          ebp = Mv.endYFlipped(m, p);
          F.w32(0x44, ebp);
          F.w32(0x68, roll(m, p, 0x14));
          dist1b0(edi, ebp, () => Mv.distanceTo(m, p, edi, Mv.endYFlipped(m, p), 1));
          {
            let v = (Mv.randRangeHundredths(m, p, 0x12c, 0x190) + Math.imul((Math.imul(F.i32(0x28), 5) + 0x32) | 0, 4)) | 0;
            if (v < 0x1f4) v = 0x1f4;
            else if (v > 0x2bc) v = 0x2bc;
            F.w32(0x34, v);
          }
          m.w32(mt() + 0x1b4, (roll(m, p, 3) + 6) | 0);
          m.w32(mt() + 0x1c0, div(A.roll(m, p, 0xbd0, 2), 5));
          at = 0x93d38b; continue;
        }
        // 0093c683 (+0x1a0 304): a cross-shot towards the far (2 in 3) or
        // near post, its swerve by the reach +0xbd0 and +0xc10.
        case 0x93c683: {
          const k = roll(m, p, 3);
          const x = m.i32(p + 0x80);
          const g = k !== 0 ? Mv.goalSideFar(m, p) : Mv.goalSideNear(m, p);
          ebp = div((x + Math.imul(g, 9)) | 0, 10);
          F.w32(0x24, ebp);
          ebx = Mv.endYFlipped(m, p);
          F.w32(0x44, ebx);
          F.w32(0x68, roll(m, p, 0x14));
          m.w32(TEMP_A, KH.rollC10(m, p));
          edi = m.i32(p + 0xbd0);
          if (edi > 0xf && m.i32(TEMP_A) > 5) {
            const r = A.roll(m, p, 0xbd0, 2);
            m.w32(mt() + 0x1c0, (div(r, 4) + div(edi, 4)) | 0);
          } else if (edi > 0xa && m.i32(p + 0xc10) > 0xa) {
            m.w32(mt() + 0x1c0, div(A.roll(m, p, 0xbd0, 2), 2));
          } else m.w32(mt() + 0x1c0, div(A.roll(m, p, 0xbd0, 2), 4));
          m.w32(TEMP_A, KH.rollC10(m, p));
          let v;
          if (m.i32(TEMP_A) > 5 || (A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) & 0xff)) v = Mv.randRangeHundredths(m, p, 0x190, 0x226);
          else if (m.i32(mt() + 0x1c0) < 5 && m.i32(p + 0xc10) > 0xa) v = Mv.randRangeHundredths(m, p, 0x15e, 0x226);
          else v = Mv.randRangeHundredths(m, p, 0x145, 0x1db);
          edi = F.i32(0x28);
          v = (v + Math.imul(edi, 20)) | 0;
          F.w32(0x34, v < 0x320 ? v : 0x320);
          dist1b0(ebp, ebx, () => Mv.distanceTo(m, p, ebp, Mv.endYFlipped(m, p), 1));
          m.w32(mt() + 0x1b4, (roll(m, p, (div(edi, 3) + 2) | 0) + 1) | 0);
          at = 0x93d38b; continue;
        }
        // 0093c870 (+0x1a0 305): a back-heel: the ball goes the other way
        // (+0x50 turned 180), within 30 of the goal's middle, at most 200.
        case 0x93c870: {
          let h = (m.u16(p + 0x50) + 0xb4) & 0xffff;
          if (i16(h) > 0x167) h = (h - 0x168) | 0;
          F.w32(0x18, h);
          edi = (B.spinDriftX(m, h, F.i32(0x30)) + m.i32(p + 0x48)) | 0;
          {
            const x80 = m.i32(p + 0x80);
            if (edi < ((x80 - 0x1e) | 0)) edi = (x80 - 0x1e) | 0;
            else if (edi > ((x80 + 0x1e) | 0)) edi = (x80 + 0x1e) | 0;
          }
          ebp = Mv.endYFlipped(m, p);
          F.w32(0x68, roll(m, p, 0x14));
          {
            const t = mt();
            F.w32(0x18, angleFull(m, m.i32(t + 0x6d0), m.i32(t + 0x6d4), edi, ebp));
          }
          const d = F.i32(0x30) < 0xc8 ? F.i32(0x30) : 0xc8;
          ebp = (B.spinDriftX(m, F.i32(0x18), d) + m.i32(p + 0x48)) | 0;
          F.w32(0x24, ebp);
          edi = (B.spinDriftY(m, F.i32(0x18), d) + m.i32(p + 0x4c)) | 0;
          F.w32(0x44, edi);
          m.w32(mt() + 0x1b4, (roll(m, p, 6) - 1) | 0);
          m.w32(mt() + 0x1c0, R.randRangeLogged(m, p, -2, 2));
          dist1b0(ebp, edi, () => Mv.distanceTo(m, p, ebp, Mv.endYFlipped(m, p), 1));
          {
            const v = (Mv.randRangeHundredths(m, p, 0x12c, 0x1f4) + Math.imul(F.i32(0x28), 10)) | 0;
            F.w32(0x34, v > 0x258 ? 0x258 : v);
          }
          F.w32(0x28, minus(F.i32(0x28), 0xf));
          at = 0x93d38b; continue;
        }
        // 0093c9ee (+0x1a0 306): a pass into the net along the facing,
        // within 30 of the goal's middle.
        case 0x93c9ee: {
          edi = (B.spinDriftX(m, m.u16(p + 0x50), F.i32(0x30)) + m.i32(p + 0x48)) | 0;
          {
            const x80 = m.i32(p + 0x80);
            if (edi < ((x80 - 0x1e) | 0)) edi = (x80 - 0x1e) | 0;
            else if (edi > ((x80 + 0x1e) | 0)) edi = (x80 + 0x1e) | 0;
          }
          {
            const gy = Mv.endYFlipped(m, p), t = mt();
            F.w32(0x68, 0);
            F.w32(0x18, angleFull(m, m.i32(t + 0x6d0), m.i32(t + 0x6d4), edi, gy));
          }
          const [x, y] = along();
          ebp = x; edi = y;
          F.w32(0x44, edi);
          m.w32(mt() + 0x1b4, (roll(m, p, 6) - 1) | 0);
          m.w32(mt() + 0x1c0, R.randRangeLogged(m, p, -2, 2));
          dist1b0(ebp, edi, () => Mv.distanceTo(m, p, ebp, Mv.endYFlipped(m, p), 1));
          edi = (Mv.randRangeHundredths(m, p, 0x12c, 0x190) + Math.imul(F.i32(0x28), 10)) | 0;
          paceCap(edi, (m.i32(mt() + 0x6dc) - 0x64) | 0, 0xc8, 0x1f4);
          at = 0x93d38b; continue;
        }
        // 0093cbc1 (+0x1a0 309): placed (as 308) when F+0x28 is over 20.
        case 0x93cbc1:
          if (F.i32(0x28) > 0x14) { at = 0x93cbcc; continue; }
          at = 0x93cded; continue;
        // 0093cbcc (+0x1a0 308): passed inside the post nearer the side
        // player's line (off 0x23).
        case 0x93cbcc: {
          ebp = 0x23;
          if (ver() < 0xdb) {
            const r = roll(m, p, 0x2d);
            if (((F.i32(0x28) + 2 * (0xa - F.i32(0x1c))) | 0) < r &&
                m.i32(p + 0x9bc) > R.randRangeLogged(m, p, -0xc8, 0xc8)) {
              ebp = (R.randRangeLogged(m, p, -0x14, 0x14) + 0x23) | 0;
            }
          }
          {
            const t = mt();
            const sy = m.i32(side() + 0x4c), sx = m.i32(side() + 0x48);
            F.w32(0x18, angleFull(m, m.i32(t + 0x6d0), m.i32(t + 0x6d4), sx, sy));
          }
          const x80 = m.i32(p + 0x80);
          let t = mt(), gy = Mv.endYFlipped(m, p);
          const hMinus = angleFull(m, m.i32(t + 0x6d0), m.i32(t + 0x6d4), (x80 - ebp) | 0, gy);
          t = mt(); gy = Mv.endYFlipped(m, p);
          const hPlus = angleFull(m, m.i32(t + 0x6d0), m.i32(t + 0x6d4), (m.i32(p + 0x80) + ebp) | 0, gy);
          const a = B.headingDifference(m, hMinus, F.i32(0x18));
          const b = B.headingDifference(m, hPlus, F.i32(0x18));
          edi = i16(a) > i16(b) ? (m.i32(p + 0x80) - ebp) | 0 : (m.i32(p + 0x80) + ebp) | 0;
          {
            const gy2 = Mv.endYFlipped(m, p), t2 = mt();
            F.w32(0x68, 0);
            F.w32(0x18, angleFull(m, m.i32(t2 + 0x6d0), m.i32(t2 + 0x6d4), edi, gy2));
          }
          const [x, y] = along();
          edi = x; ebx = y;
          F.w32(0x44, ebx);
          m.w32(mt() + 0x1c0, R.randRangeLogged(m, p, -2, 2));
          dist1b0(edi, ebx, () => Mv.distanceTo(m, p, edi, Mv.endYFlipped(m, p), 1));
          m.w32(mt() + 0x1b4, (roll(m, p, 6) - 1) | 0);
          edi = (Mv.randRangeHundredths(m, p, 0x12c, 0x190) + Math.imul(F.i32(0x28), 10)) | 0;
          paceCap(edi, (m.i32(mt() + 0x6dc) - 0x64) | 0, 0xc8, 0x1f4);
          at = 0x93d38b; continue;
        }
        // 0093cded (+0x1a0 307): passed at the goal's middle, its pace from
        // the receiver's figure +0x6dc.
        case 0x93cded: {
          {
            ebp = m.i32(p + 0x80);
            const gy = Mv.endYFlipped(m, p), t = mt();
            F.w32(0x68, 0);
            F.w32(0x18, angleFull(m, m.i32(t + 0x6d0), m.i32(t + 0x6d4), ebp, gy));
          }
          const [x, y] = along();
          ebp = x; edi = y;
          F.w32(0x44, edi);
          m.w32(mt() + 0x1c0, R.randRangeLogged(m, p, -2, 2));
          dist1b0(ebp, edi, () => Mv.distanceTo(m, p, ebp, Mv.endYFlipped(m, p), 1));
          m.w32(mt() + 0x1b4, -1);
          {
            const a = m.i32(mt() + 0x6dc);
            edi = (Mv.randRangeHundredths(m, p, a, (a + 0x64) | 0) + Math.imul(F.i32(0x28), 10)) | 0;
          }
          paceCap(edi, (m.i32(mt() + 0x6dc) + 0x64) | 0, 0x12c, 0x258);
          at = 0x93d38b; continue;
        }
        // 0093cf94 (+0x1a0 310, 311): a header: at the goal's middle, the
        // height F+0x44 off the line by the distance and the turn of the
        // ball's heading F+0x9c; a good header (the rating draw) aims
        // inside the post nearer the side player's line.
        case 0x93cf94: {
          const up = m.u8(p + 0x5b) !== 0;
          ebx = m.i32(p + 0x80);
          ebp = F.i32(0x30);
          F.w32(0x24, ebx);
          if (!up) {
            if (ebp < 0x3c) {
              edi = (absd((ebx - m.i32(p + 0x48)) | 0) - 0x46) | 0;
              F.w32(0x44, edi);
              if (edi >= -0x1e) { edi = -0x1e; F.w32(0x44, edi); }
            } else { edi = -0x14; F.w32(0x44, edi); }
            const hd = i16(B.headingDifference(m, F.i32(0x9c), 0xb4));
            if (hd > 0x3c) {
              edi = (edi + hd - 0x3c) | 0;
              F.w32(0x44, edi);
              if (edi >= -5) { edi = -5; F.w32(0x44, edi); }
            }
          } else {
            if (ebp < 0x3c) {
              const d = absd((ebx - m.i32(p + 0x48)) | 0);
              const c = m.i32(p + 0x78);
              edi = (c - d + 0x46) | 0;
              F.w32(0x44, edi);
              if (!(edi > ((c + 0x1e) | 0))) { edi = (c + 0x1e) | 0; F.w32(0x44, edi); }
            } else { edi = (m.i32(p + 0x78) + 0x14) | 0; F.w32(0x44, edi); }
            const hd = i16(B.headingDifference(m, F.i32(0x9c), 0));
            if (hd > 0x3c) {
              edi = (edi + 0x3c - hd) | 0;
              F.w32(0x44, edi);
              const lim = (m.i32(p + 0x78) + 5) | 0;
              if (!(edi > lim)) { edi = lim; F.w32(0x44, edi); }
            }
          }
          F.w32(0x68, roll(m, p, 0xa));
          m.w32(mt() + 0x1c0, R.randRangeLogged(m, p, -2, 2));
          dist1b0(ebx, edi, () => Mv.distanceTo(m, p, ebx, edi, 1));
          m.w32(mt() + 0x1b4, (roll(m, p, 3) - 1) | 0);
          edi = F.i32(0x28);
          if (edi <= 0x14) { edi = 0x14; F.w32(0x28, edi); }
          edi = (Mv.randRangeHundredths(m, p, 0x96, 0x12c) + Math.imul(edi, 10)) | 0;
          F.w32(0x34, edi);
          m.w32(TEMP_A, roll(m, p, 0xa));
          if (KH.rating(m, p, ebp, 1) > m.i32(TEMP_A)) {
            let lim;
            if (m.u8(p + 0x8af) !== 0) lim = Math.imul((0x32 - F.i16(0x6c)) | 0, 10);
            else lim = Math.imul((0x36 - F.i16(0x6c)) | 0, 10);
            if (!(edi > lim) && lim > edi) {
              F.w32(0x28, (F.i32(0x28) + div((lim - edi) | 0, -20)) | 0);
              edi = lim;
              F.w32(0x34, edi);
            }
          }
          {
            const hd = i16(B.headingDifference(m, F.i32(0x9c), m.u8(p + 0x5b) !== 0 ? 0 : 0xb4));
            if (hd > 0x2d) { at = 0x93d38b; continue; }
          }
          m.w32(TEMP_A, (roll(m, p, 0xa) - F.i32(0x54)) | 0);
          if (!(KH.rating(m, p, F.i32(0x30), 1) > m.i32(TEMP_A))) { at = 0x93d38b; continue; }
          ebx = (div((0x226 - edi) | 0, 5) - div(F.i16(0x6c), 2) + 0x23) | 0;
          if (ebx < 0x14) ebx = 0x14;
          else if (ebx > 0x23) ebx = 0x23;
          {
            const t = mt();
            const sy = m.i32(side() + 0x4c), sx = m.i32(side() + 0x48);
            F.w32(0x18, angleFull(m, m.i32(t + 0x6d0), m.i32(t + 0x6d4), sx, sy));
          }
          {
            const x80 = m.i32(p + 0x80);
            let t = mt(), gy = Mv.endYFlipped(m, p);
            const hMinus = angleFull(m, m.i32(t + 0x6d0), m.i32(t + 0x6d4), (x80 - ebx) | 0, gy);
            t = mt(); gy = Mv.endYFlipped(m, p);
            const hPlus = angleFull(m, m.i32(t + 0x6d0), m.i32(t + 0x6d4), (m.i32(p + 0x80) + ebx) | 0, gy);
            ebp = B.headingDifference(m, hMinus, F.i32(0x18));
            F.w32(0x84, u16(B.headingDifference(m, hPlus, F.i32(0x18))));
            let q = div(F.i32(0x30), 10);
            if (q < 2) q = 1;
            const x = m.i32(p + 0x80);
            const a = (div((x - m.i32(p + 0x48)) | 0, q) + u16(ebp)) | 0;
            edi = i16(a) > F.i16(0x84) ? (x - ebx) | 0 : (x + ebx) | 0;
            F.w32(0x24, edi);
          }
          if (ver() >= 0xca) {
            const t = mt();
            m.w32(mt() + 0x1b0, B.distanceBetween(m.i32(t + 0x6d0), m.i32(t + 0x6d4), edi, F.i32(0x44)));
          }
          F.w32(0x28, (F.i32(0x28) + div((edi - m.i32(p + 0x80)) | 0, -10)) | 0);
          at = 0x93d38b; continue;
        }
        // 0093d38b-0093df88: the shared end of a shot. Spin +0x1b4 at least
        // a 300th of the distance; a turn on the ball (+0x1c0) the player
        // cannot see the target for is pulled by his flair +0xc54.
        case 0x93d38b: {
          {
            const t = mt();
            const a = div(m.i32(t + 0x1b0), 300), b = m.i32(t + 0x1b4);
            m.w32(t + 0x1b4, b > a ? b : a);
          }
          ebx = 0x13c;
          const t = mt();
          const pull = c => {
            ebp = (F.i32(0x28) + 2 * m.i32(p + 0xc54) - 0x28) | 0;
            F.w32(0x28, ebp);
            if (ebp < 0) { ebp = 0; F.w32(0x28, 0); }
            const v = m.i32(mt() + 0x1c0);
            return [v, div(Math.imul(v, c), 20)];
          };
          if (m.i32(t + 0x1a0) === 0x13c) {
            const dl = m.u8(t + 0x1c5);
            let go, c;
            if (dl !== 0) { c = m.i32(p + 0xc4c); go = c < m.i32(p + 0xc50); }
            else { c = m.i32(p + 0xc50); go = m.i32(p + 0xc4c) > c; }
            if (go) {
              const [v, lim] = pull(c);
              m.w32(mt() + 0x1c0, R.randRangeLogged(m, p, lim, v));
            } else ebp = F.i32(0x28);
            edi = F.i32(0x34);
          } else if (A.canSee(m, p, F.i32(0x24), F.i32(0x44), (t + 0x1c5) >>> 0) & 0xff) {
            ebp = F.i32(0x28);
            edi = F.i32(0x34);
          } else {
            const c54 = m.i32(p + 0xc54);
            const [v, lim] = pull(c54);
            const r = R.randRangeLogged(m, p, (lim - 1) | 0, v);
            edi = F.i32(0x34);
            m.w32(mt() + 0x1c0, r);
            m.w32(TEMP_B, div(Math.imul((div(m.i32(p + 0xc54), 4) + 5) | 0, edi), 10));
            if (edi > 0x1f4) {
              const h = Mv.randHundredths(m, p, (edi - m.i32(TEMP_B)) | 0);
              edi = (div(h, 2) + div(m.i32(TEMP_B), 2) + 0xfa) | 0;
              F.w32(0x34, edi);
              if (edi <= 0x1f4) { edi = 0x1f4; F.w32(0x34, edi); }
            }
          }
          {
            const t2 = mt();
            const c = (m.i32(t2 + 0x6dc) - 0x64) | 0;
            if (!(edi > c)) { edi = c; F.w32(0x34, edi); }
            if (m.u8(t2 + 0x1c5) !== 0) m.w32(t2 + 0x1c0, -m.i32(t2 + 0x1c0) | 0);
          }
          {
            const t3 = mt();
            let v = m.i32(t3 + 0x1c0);
            if (v !== 0 && F.u8(0x22) === 0 && edi < 0x2ee && m.i32(t3 + 0x1a0) !== ebx) {
              const up = m.u8(p + 0x5b) !== 0;
              const x = m.i32(p + 0x80), tx = F.i32(0x24);
              const cap = up ? !(tx > x) : tx >= x;
              if (cap) { if (v > 2) v = 2; }
              else if (v < -2) v = -2;
              m.w32(t3 + 0x1c0, v);
            }
            const t4 = mt();
            v = m.i32(t4 + 0x1c0);
            if (v < -0xc) v = -0xc;
            else if (v > 0xc) v = 0xc;
            m.w32(t4 + 0x1c0, v);
          }
          edi = -1;
          F.w32(0x64, -1);
          {
            const t5 = mt();
            const by = m.i32(t5 + 0x6d4), bx = m.i32(t5 + 0x6d0);
            F.w32(0x18, nudgedFull(fm, bx, by, F.i32(0x24), F.i32(0x44), FBASE + 0x64));
          }
          F.w32(0x98, F.i32(0x18));
          if (i16(B.headingDifference(m, F.i32(0x18), F.i32(0x64))) > 1) {
            const h = bisectFull(m, F.i32(0x18), F.i32(0x64));
            F.w32(0x64, -1);
            F.w32(0x98, h);
            F.w32(0x18, h);
          }
          at = 0x93d651; continue;
        }
        // 0093d651: the error: the miss figure from the composure +0x9bc,
        // the pressure F+0x1c and F+0x28, capped by the keeper's or the
        // kind's limits, then a draw of the angle and height errors.
        case 0x93d651: {
          const t = mt();
          ebx = F.i32(0x1c);
          const c9bc = m.i32(p + 0x9bc);
          F.w32(0xc0, t);
          const v = m.u16(t + 6);
          let eax;
          if (v >= 0xdb) eax = (div((c9bc - 0x1f4) | 0, 10) + Math.imul((0x14 - ebx) | 0, 5) + Math.imul(ebp, 4)) | 0;
          else if (v >= 0xd1) eax = (div((c9bc - 0x190) | 0, 10) + Math.imul((ebp - ebx + 0x14) | 0, 5)) | 0;
          else eax = (div((c9bc - 0x12c) | 0, 10) + Math.imul((ebp - ebx) | 0, 4) + 0x64) | 0;
          let ecx = div(eax, 8);
          let top = 0x23;
          if (F.u8(0x48) === 0 && ebx !== 0 && !(m.u8(p + 0x9c1) !== 0 && ebx < div(ebp, 2))) top = 0x1e;
          if (ecx < 0) ecx = 0;
          else if (ecx > top) ecx = top;
          if (m.u8(p + 0x8af) !== 0) {
            const a = div(F.i32(0x80), 10);
            edi = ((a < 0x23 ? 0x23 : a > 0x46 ? 0x46 : a) - ecx) | 0;
          } else edi = (0x23 - ecx) | 0;
          ecx = (div(ebx, 2) + div(F.i32(0x30), 20)) | 0;
          ebp = ecx < edi ? ecx : edi;
          {
            const c8 = (F.i32(0x30) - 0x12c) | 0;
            F.w32(0xc8, c8);
            const a = div(c8, 20);
            if (a > ebp) edi = a;
            else if (ecx < edi) edi = ecx;
          }
          if (F.i32(0x28) < 2) {
            let c = Math.imul((F.i32(0x28) + 1) | 0, 0x19);
            if (c <= 1) c = 1;
            ebp = F.i32(0x30);
            edi = (edi + div(ebp, c)) | 0;
            if (edi < 0) edi = 0;
            else if (edi > 0x23) edi = 0x23;
          } else ebp = F.i32(0x30);
          {
            const k = m.i32(F.u32(0xc0) + 0x1a0);
            if (k === 0x136 || k === 0x137) {
              let lim;
              if (ebp > 0xc8) lim = (div((ebp - 0xc8) | 0, 10) + div(ebx, 10) + 5) | 0;
              else {
                const e = (div(ebx, 10) + 5) | 0;
                if (edi >= e) edi = e;
                lim = div(Math.imul(Math.imul(ebp, ebp), ebp), 72000);
              }
              if (edi >= lim) edi = lim;
            }
          }
          if (edi === 0) { at = 0x93de21; continue; }
          {
            const n = 2 * edi > ((edi + 0xa) | 0) ? 2 * edi : (edi + 0xa) | 0;
            ebp = roll(m, p, n);
          }
          ebx = F.i32(0x30);
          F.w32(0x9c, ebp);
          F.w32(0xa4, m.u16(mt() + 6));
          if (F.u16(0xa4) >= 0xdc) {
            const c = (ebx - 0x96) | 0;
            const lim = div((ebx + 2 * (c > 0 ? c : 0)) | 0, 10);
            if (!(ebp < lim)) { ebp = lim; F.w32(0x9c, ebp); }
          } else {
            const lim = (div(ebx, 10) + 0xa) | 0;
            if (!(ebp < lim)) { ebp = lim; F.w32(0x9c, ebp); }
          }
          if (F.u16(0xa4) >= 0xd1 && roll(m, p, 2) !== 0) {
            ebp = roll(m, p, ebp);
            F.w32(0x9c, ebp);
          }
          if (F.i32(0x28) !== 0) {
            const a = (0x32 - div(Math.imul(F.i32(0x28), 5), 2)) | 0;
            const c = a < 1 ? 1 : a;
            if (edi >= c) edi = c;
          }
          {
            const t2 = mt();
            let lim = 0xc8;
            if (m.u16(t2 + 6) >= 0xdb && m.i32(t2 + 0x1a0) === 0x130) lim = Math.imul((Math.imul(F.i32(0x28), 5) + 0x64) | 0, 2);
            if (ebx > lim) {
              const q = F.i32(0x28) > 1 ? F.i32(0x28) : 1;
              const d = div((F.i32(0x30) - lim) | 0, q);
              let c = 0;
              if (((ebp - d) | 0) >= 0) {
                const q2 = F.i32(0x28) > 1 ? F.i32(0x28) : 1;
                c = (ebp - div((F.i32(0x30) - lim) | 0, q2)) | 0;
              }
              edi = (edi - c) | 0;
              if (edi <= 0) edi = 0;
            } else {
              edi = (edi - ebp) | 0;
              if (edi < 0) { F.w32(0xa8, 0); at = 0x93da52; continue; }
            }
          }
          F.w32(0xa8, edi);
          if (edi === 0) { at = 0x93da52; continue; }
          {
            let lo, hi;
            if (m.u8(mt() + 0x1c5) !== 0) { lo = (-1 - div(edi, 3)) | 0; hi = (edi + 1) | 0; }
            else if (m.u8(p + 0x8af) === 0) { lo = (-1 - edi) | 0; hi = (div(edi, 3) + 1) | 0; }
            else { lo = (-1 - div(edi, 2)) | 0; hi = (div(edi, 2) + 1) | 0; }
            const r = R.randRangeLogged(m, p, lo, hi);
            F.w32(0x18, (F.i32(0x18) + r) | 0);
            if (F.i16(0x64) > -1) F.w32(0x64, (F.i32(0x64) + r) | 0);
          }
          at = 0x93da52; continue;
        }
        // 0093da52: both headings kept within 25 of the plain one F+0x98
        // (a header's by the half-turn), into 0..359; then the aim point
        // +0x1a4/0x1a8 at the flight distance (between the two headings).
        case 0x93da52: {
          const up = m.u8(p + 0x5b) !== 0;
          const keep = o => {
            let v = F.i32(o);
            const bp = F.i32(0x98);
            if (up) {
              if (i16(v) > 0xb4) { v = (v - 0x168) | 0; F.w32(o, v); }
              let dx = (bp - 0x19) | 0;
              if (i16(dx) > 0xb4) dx = (dx - 0x168) | 0;
              let ax = (bp + 0x19) | 0;
              if (i16(ax) > 0xb4) ax = (ax - 0x168) | 0;
              if (i16(v) < i16(dx)) { v = dx; F.w32(o, v); }
              if (i16(v) > i16(ax)) { v = ax; F.w32(o, v); }
            } else {
              const e = i16(bp), s = i16(v);
              if (s < ((e - 0x19) | 0)) v = (e - 0x19) | 0;
              else if (s > ((e + 0x19) | 0)) v = (e + 0x19) | 0;
              else v = s;
              F.w32(o, v);
            }
          };
          const wrap = o => {
            let v = F.i32(o);
            if (i16(v) >= 0x168) {
              v = (v + Math.imul(Math.floor(u16(v) / 360), -0x168)) | 0;
              F.w32(o, v);
            }
            if (i16(v) < 0) {
              v = (v + Math.imul(Math.floor(((0xffff - v) & 0xffff) / 360), 0x168) + 0x168) | 0;
              F.w32(o, v);
            }
          };
          keep(0x18);
          if (F.i16(0x64) > -1) { keep(0x64); wrap(0x64); }
          wrap(0x18);
          {
            const t = mt();
            if (m.u16(t + 6) >= 0xca && F.i32(0xa8) === 0) {
              m.w32(t + 0x1a4, F.i32(0x24));
              m.w32(mt() + 0x1a8, F.i32(0x44));
            } else if (F.i16(0x64) !== F.i16(0x18) && F.i16(0x64) > -1) {
              let e = mt();
              let a = div(B.spinDriftX(m, F.i32(0x64), m.i32(e + 0x1b0)), 2);
              a = (a + div(B.spinDriftX(m, F.i32(0x18), m.i32(e + 0x1b0)), 2) + m.i32(e + 0x6d0)) | 0;
              m.w32(e + 0x1a4, a);
              e = mt();
              a = div(B.spinDriftY(m, F.i32(0x18), m.i32(e + 0x1b0)), 2);
              a = (a + div(B.spinDriftY(m, F.i32(0x64), m.i32(mt() + 0x1b0)), 2) + m.i32(e + 0x6d4)) | 0;
              m.w32(e + 0x1a8, a);
            } else {
              let e = mt();
              m.w32(e + 0x1a4, (B.spinDriftX(m, F.i32(0x18), m.i32(e + 0x1b0)) + m.i32(e + 0x6d0)) | 0);
              e = mt();
              m.w32(e + 0x1a8, (B.spinDriftY(m, F.i32(0x18), m.i32(e + 0x1b0)) + m.i32(e + 0x6d4)) | 0);
            }
          }
          at = 0x93dd62; continue;
        }
        // 0093dd62: the height +0x1ac (F+0x68 and the error F+0x9c, at most
        // a fifth of the distance on, 0..50) and a sideways error on +0x1a8.
        case 0x93dd62: {
          if (F.i32(0x9c) === 0) { at = 0x93de3f; continue; }
          {
            const r = roll(m, p, (2 * F.i32(0x9c) + 5) | 0);
            ebx = F.i32(0x68);
            m.w32(mt() + 0x1ac, (r + ebx) | 0);
            const t = mt();
            const e = m.i32(t + 0x1ac);
            let v = 0;
            if (e >= 0) {
              const lim = (div(m.i32(t + 0x1b0), 5) + ebx) | 0;
              v = e > lim ? lim : e;
            }
            m.w32(t + 0x1ac, v);
            const t2 = mt();
            let w = m.i32(t2 + 0x1ac);
            if (w < 0) w = 0;
            else if (w > 0x32) w = 0x32;
            m.w32(t2 + 0x1ac, w);
            const c = m.i32(mt() + 0x1b0);
            const e2 = mt();
            const s = R.randRangeLogged(m, p, div(c, -10), div(c, 10));
            m.w32(e2 + 0x1a8, (m.i32(e2 + 0x1a8) + s) | 0);
          }
          at = 0x93de4c; continue;
        }
        case 0x93de21:
          m.w32(F.u32(0xc0) + 0x1a4, F.i32(0x24));
          m.w32(mt() + 0x1a8, F.i32(0x44));
          at = 0x93de3f; continue;
        case 0x93de3f:
          m.w32(mt() + 0x1ac, F.i32(0x68));
          at = 0x93de4c; continue;
        // 0093de4c: the pace +0x1bc (over 300 of distance a blend towards
        // F+0x28's cap), the flight heading +0x1c6, the side player's spot
        // +0x1e0/0x1e4 and the order flags; then the player's own fields.
        case 0x93de4c: {
          let pace;
          if (F.i32(0x30) > 0x12c) {
            ebx = F.i32(0x34);
            const cap = Math.imul((Math.imul(F.i32(0x28), 5) + 0xe1) | 0, 2);
            const lo = ebx >= cap ? cap : ebx;
            edi = (ebx - 0x12c) | 0;
            if (!(edi > lo)) edi = lo;
            let w = div(F.i32(0xc8), 2);
            if (w < 0) w = 0;
            else if (w > 0x64) w = 0x64;
            pace = div((Math.imul((0x64 - w) | 0, ebx) + Math.imul(edi, w)) | 0, 100);
          } else pace = F.i32(0x34);
          m.w32(mt() + 0x1bc, pace);
          {
            const t = mt();
            const y = m.i32(t + 0x1a8), x = m.i32(t + 0x1a4);
            m.w16(mt() + 0x1c6, PE.angleTo(m, m.i32(t + 0x6d0), m.i32(t + 0x6d4), x, y));
          }
          if (side() !== 0) {
            m.w32(mt() + 0x1e0, m.i32(side() + 0x48));
            m.w32(mt() + 0x1e4, m.i32(side() + 0x4c));
          }
          m.w8(mt() + 0x1e8, m.u8(p + 0x9c0));
          m.w8(mt() + 0x1e9, m.u8(p + 0x9c1));
          m.w32(p + 0x8bc, -1);
          m.w32(p + 0x8c0, -1);
          m.w32(p + 0x8c4, -1);
          m.w32(p + 0x8d8, 0x10);
          m.w32(p + 0x8cc, m.i32(mt() + 0x1a0));
          m.w32(p + 0x8c8, (m.i32(p + 0x9bc) + 0x64) | 0);
          return 0;
        }
        case 0x93df88:
          return 0;
        default:
          return at;
      }
    }
  }

  const api = { kickPlan, blockP0, Frame, NotPorted, angleFull, headingToFull, nudgedFull, bisectFull };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMKickPlan = api;
})(this);
