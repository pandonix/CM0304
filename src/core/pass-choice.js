// 00912020 (4.1.0 00906ed0) MATCH_PLAYER: the player on the ball picks the
// kick to make (P3-F2, the batch 4f root). The candidate is a 0x44-byte
// record (kind, target x / y / z, length, ...); the best one goes to the
// first argument and the result says whether one scored above 0.
// Ported from cm0304.exe 4.1.5 (the target, plan D3) block by block; each
// block is compared with the original on its own (probe hooks,
// tools/match-oracle/groups_p3f2.py), then the whole function.
//
// The function is 31.7 KB with one 0xd8-byte frame and jumps between its
// parts freely. To keep the blocks comparable with the original, the port
// keeps the locals in a byte image of the frame, addressed as the original
// addresses them from esp once its four registers are pushed (offset 0x10
// the lowest local, 0xec / 0xf0 the arguments), and runs the code as a
// loop over labels (original addresses). Callees that get the address of
// a local see the frame at FBASE through a view of memory (`fm`): none of
// its bytes reach the match memory.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const B = node ? require('./ball.js') : root.CMBall;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const P = node ? require('./act-player.js') : root.CMActPlayer;
  const S = node ? require('./shared-leaves.js') : root.CMSharedLeaves;
  const G = node ? require('./geometry.js') : root.CMGeometry;
  const Q = node ? require('./query.js') : root.CMQuery;
  const QC = node ? require('./cached.js') : root.CMCached;
  const PR = node ? require('./path-risk.js') : root.CMPathRisk;
  const JC = node ? require('./challenge.js') : root.CMChallenge;
  const OC = node ? require('./open-cell.js') : root.CMOpenCell;
  const AT = node ? require('./attributes.js') : root.CMAttributes;
  const PE = node ? require('./person.js') : root.CMPerson;
  const { div, i16 } = C;

  const DEBUG = 0x00ea5a8c;     // the original's abs() scratch global
  const TEMP_A = 0x00dbf118;    // scratch globals the engine leaves draws in
  const TEMP_B = 0x00dbf11c;
  const FBASE = 0x0e100000;     // where callees see the frame (not match memory)
  const FSIZE = 0xf4;
  const i8 = v => (v << 24) >> 24;
  const u16 = v => v & 0xffff;
  const b = v => (v ? 1 : 0);

  // The frame image; `seen` marks the bytes written (the block tests
  // compare exactly those with the original's stack).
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

  // Memory as callees see it: the frame at FBASE, the rest the match memory.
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

  class Stop extends Error {
    constructor(at, regs) { super('probe stop'); this.at = at; this.regs = regs; }
  }

  // Resume probes (test harness only, P3-F4; tools/match-oracle/groups_p3f4.py):
  // with RESUME in the dump's first dword the call skips everything before
  // the label in dump+0xe8 and enters it with the frame 0x10..0xe7 from the
  // dump and ebx, esi, edi, eax, ecx from dump+0xec..0xfc (ebp is the player
  // throughout the original). It then runs on to the return, or stops at the
  // first label of dump+4 / dump+8 it reaches (0 = none): there the whole
  // frame goes back to the dump, the label to dump+0xe8 and, by the mask in
  // dump+0xc (1 ebx, 2 esi, 4 edi), those registers to dump+0xec.., and the
  // call returns 0. A real call never passes a probe.
  const RESUME = 0xfffffffe;

  // Block tests: with `probe` ({at, dump}) the port stops where label `at`
  // starts and writes the frame bytes it has set (0x10..0xe7) to dump +
  // offset, as the generator does with the original's stack.
  function dumpFrame(m, F, probe) {
    for (let o = 0x10; o < 0xe8; o++) if (F.seen[o]) m.w8((probe.dump + o) >>> 0, F.u8(o));
  }

  // The whole function (thiscall, two arguments: the record out, a flag).
  function choosePass(m, p, out, flag, probe) {
    const F = new Frame();
    const fm = frameMem(m, F);
    F.w32(0xec, out);
    F.w32(0xf0, flag);
    let resume = null;
    if (probe && (probe.at >>> 0) === RESUME) {
      const d = probe.dump >>> 0;
      for (let o = 0x10; o < 0xe8; o++) F.b.setUint8(o, m.u8((d + o) >>> 0));
      const r = k => m.i32((d + 0xec + 4 * k) >>> 0);
      resume = { at: m.u32((d + 0xe8) >>> 0), ebx: r(0), esi: r(1), edi: r(2), eax: r(3), ecx: r(4),
        stops: [m.u32((d + 4) >>> 0), m.u32((d + 8) >>> 0)].filter(a => a !== 0) };
    }
    try {
      return run(m, fm, F, p, out >>> 0, flag & 0xff, probe, resume);
    } catch (e) {
      if (!(e instanceof Stop)) throw e;
      if (!resume) {
        dumpFrame(m, F, probe);
        return 0;
      }
      const d = probe.dump >>> 0;
      for (let o = 0x10; o < 0xe8; o++) m.w8((d + o) >>> 0, F.u8(o));
      m.w32((d + 0xe8) >>> 0, e.at);
      const mask = m.u32((d + 0xc) >>> 0);
      ['ebx', 'esi', 'edi'].forEach((n, k) => { if (mask & (1 << k)) m.w32((d + 0xec + 4 * k) >>> 0, e.regs[n]); });
      return 0;
    }
  }

  function copyOut(m, F, out) {
    for (let k = 0; k < 0x44; k += 4) m.w32((out + k) >>> 0, F.i32(0x34 + k));
  }

  function run(m, fm, F, p, out, flag, probe, resume) {
    const at0 = probe ? probe.at : -1;
    const stops = resume ? resume.stops : [];
    const lab = a => {
      if (a === at0) throw new Stop();
      if (stops.length && stops.includes(a)) throw new Stop(a, { ebx, esi, edi });
    };
    const mt = () => m.u32(p + 0x68);
    const ver = () => m.u16(mt() + 6);
    // The width of the facing test of the crosses: F+0x9c (short), at
    // least 250 for a flagged call from 4.1.5's 0xd9 on.
    function crossWidth() {
      if (ver() >= 0xd9 && F.u8(0xf0) !== 0) {
        const v = F.i16(0x9c);
        return v > 0xfa ? v >>> 0 : 0xfa;
      }
      return F.i16(0x9c) >>> 0;
    }
    // The y of a cross from the corner of the box: the opponents' last
    // man (+0x52c) plus `off` towards the goal, held between the box edge
    // and the player's own x + 180 (as the original compares them).
    function crossY(off, flipped) {
      const ly = m.i32(m.u32(m.u32(p + 0x70) + 0x52c) + 0x4c);
      if (flipped) {
        const a = (ly + off) | 0;
        const L = m.i32(p + 0x78);
        esi = (L - 0x64) | 0;
        ebx = a < esi ? a : esi;
        const c = (L - 0xb4) | 0, d = (m.i32(p + 0x48) + 0xb4) | 0;
        edi = c > d ? c : d;
        if (ebx < edi) return a < esi ? a : esi;
        return c > d ? c : d;
      }
      const c = (ly - off) | 0;
      esi = c > 0x64 ? c : 0x64;
      const a = (m.i32(p + 0x48) - 0xb4) | 0;
      const d = a > 0xb4 ? 0xb4 : a;
      if (esi > d) return c > 0x64 ? c : 0x64;
      return a > 0xb4 ? 0xb4 : a;
    }
    // A cross (0x67) to (F+0x38, y): pulled in from beyond 600, scored on
    // the players in the box (F+0x7c), the risk and the instructions;
    // kept when it beats the best so far.
    function cross(y, mask) {
      F.w32(0x3c, y);
      esi = Mv.distanceTo(m, p, F.i32(0x38), y, 1);
      edi = F.i32(0x30);
      F.w32(0x44, esi);
      while (esi > 0x258) {
        F.w32(0x3c, (F.i32(0x3c) + (m.u8(p + 0x5b) ? -100 : 100)) | 0);
        esi = Mv.distanceTo(m, p, F.i32(0x38), F.i32(0x3c), 1);
        edi++;
        F.w32(0x44, esi);
        if (edi >= 5) break;
      }
      ebx = F.i32(0x3c);
      edi = F.i32(0x38);
      if (!A.nearFarEnd(m, p, ebx, 0x1c2)) return;
      if (esi >= 0x2bc) return;
      if (!A.facing(m, p, edi, ebx, crossWidth(), 0)) return;
      F.w32(0x54, R.randRangeLogged(m, p, 4, 0xf));
      {
        const r = Mv.randRangeHundredths(m, p, 0x15e, 0x226);
        const c = (div(F.i32(0x44), 2) + 0x12c) | 0;
        F.w32(0x58, r);
        if (!(r < c)) F.w32(0x58, c);
      }
      esi = 0;
      F.w32(0x68, esi);
      F.w8(0x60, 1);
      F.w32(0x34, 0x67);
      F.w32(0x5c, div(Math.imul(A.roll(m, p, 0xbd0, 2), 0xb), 0x1e));
      F.w32(0x64, esi);
      F.w8(0x13, A.canSee(fm, p, F.i32(0x38), F.i32(0x3c), FBASE + 0x1f));
      if (F.u8(0x1f)) F.w32(0x5c, -F.i32(0x5c) | 0);
      eax = PR.pathRisk(fm, mt(), FBASE + 0x34, p, 8);
      edi = F.i32(0xa0);
      F.w32(0x6c, eax);
      if (eax > edi && (eax > 0xa || F.u8(0x12) === 0)) return;
      {
        const r = R.randLogged(m, p, eax);
        esi = F.i32(0x7c);
        ebx = Math.imul((Math.imul(Math.imul(esi, esi), 3) - r) | 0, 0x96);
      }
      if (F.u8(0x13) === 0) ebx = div(Math.imul(m.i32(p + 0xc54), ebx), 20);
      if (F.u8(0x12) !== 0) {
        let a;
        if (A.instruction(m, p, 4, 2) || (Mv.flag882(m, p) & 0xffff)) a = (Math.imul(esi, 0x64) + 1) | 0;
        else if (A.instruction(m, p, 8, 4)) a = (Math.imul(esi, 0x1f4) + 0x64) | 0;
        else if (A.instruction(m, p, 0x10, 8)) a = (Math.imul(esi, 1000) + 0xc8) | 0;
        else a = (Math.imul(esi, 0xc8) + 0xa) | 0;
        if (!(ebx > a)) ebx = a;
        if (m.u8(p + 0xc78) & mask) ebx = (ebx + 1) | 0;
      } else if (A.roll(m, p, 0xbf4, 2)) {
        if (A.instruction(m, p, 4, 2) || (Mv.flag882(m, p) & 0xffff)) ebx = (ebx - 1000) | 0;
        else if (A.instruction(m, p, 8, 4)) {
          const c = (div(m.i32(m.u32(m.u32(p + 0x6c) + 0x444) + 0xd60), 3) + 0xa) | 0;
          ebx = div(Math.imul(c, (ebx - 0x1f4) | 0), 10);
        } else if (A.instruction(m, p, 0x10, 8)) ebx = (ebx + 1000) | 0;
        if (m.u8(p + 0xc78) & mask) ebx = (ebx + 0x1f4) | 0;
      } else if (!(ebx < 0x64)) ebx = 0x64;
      if (A.pressureField(m, p, 0x8b0, false) > 0x1e && !(ebx > 0xa)) ebx = 0xa;
      {
        const k = F.i32(0x6c);
        if (k > edi && F.u8(0xf0) === 0) {
          const c = (0xb - k) | 0;
          if (!(ebx < c)) ebx = c;
        }
      }
      if (!(ebx > F.i32(0x84))) return;
      if (S.offsideLine(m, p, m.u32(p + 0x6c)) > F.i32(0xb0)) return;
      copyOut(m, F, out);
      edi = out;
      F.w32(0x84, ebx);
      F.w32(0x98, 0);
      m.w32(out + 0x30, ebx);
    }
    // A cut-back (0x71) from the goal line at x = 0 or the width (`toW`):
    // the second of the pair counts the players at the other post.
    function cutback(toW, second) {
      const W = () => m.i32(p + 0x7c);
      esi = toW ? W() : 0;
      if (!A.facing(m, p, esi, Mv.endYFlipped(m, p), (F.i32(0x9c) * 2) >>> 0, edi)) return;
      F.w32(0x40, edi);
      const fl = m.u8(p + 0x5b) !== 0;
      ebx = (ebx & ~0xff) | m.u8(p + 0x5b);
      esi = toW ? (W() - 0xc) | 0 : 0xc;
      esi = Mv.headingTo(m, p, esi, (Mv.endYFlipped(m, p) + (fl ? -0x78 : 0x78)) | 0);
      ebx = toW ? W() : 0;
      if (!A.facing(m, p, ebx, Mv.endYFlipped(m, p), F.u32(0x9c), edi)) {
        esi = (esi + R.randRangeLogged(m, p, -0x5a, 0x5a)) | 0;
        if (i16(esi) < 0) esi = (esi + 0x168) | 0;
        if (i16(esi) > 0x167) esi = (esi - 0x168) | 0;
      }
      F.w32(0x38, (B.spinDriftX(m, esi >>> 0, 0x78) + m.i32(p + 0x48)) | 0);
      F.w32(0x3c, (B.spinDriftY(m, esi >>> 0, 0x78) + m.i32(p + 0x4c)) | 0);
      F.w32(0x44, Mv.distanceTo(m, p, F.i32(0x38), F.i32(0x3c), 1));
      F.w32(0x54, R.randRangeLogged(m, p, 2, 0xf));
      if (F.i32(0x44) >= Math.imul((div(m.i32(p + 0xbe8), 2) + 0xa) | 0, 10)) return;
      {
        const r = Mv.randRangeHundredths(m, p, 0x12c, 0x190);
        F.w32(0x58, r);
        const c = (m.i32(mt() + 0x6dc) - 0x64) | 0;
        if (!(r > c)) F.w32(0x58, c);
      }
      F.w32(0x68, edi);
      F.w8(0x60, 1);
      F.w32(0x34, 0x71);
      F.w32(0x5c, edi);
      F.w32(0x64, edi);
      eax = PR.pathRisk(fm, mt(), FBASE + 0x34, p, edi);
      F.w32(0x6c, eax);
      if (eax > F.i32(0xa0)) return;
      esi = S.cornerCount(m, p, 1, second);
      F.w32(0x7c, esi);
      ebx = Math.imul((Math.imul(Math.imul(esi, esi), 3) - R.randLogged(m, p, F.i32(0x6c))) | 0, 0x96);
      if (!(ebx < 0xa)) ebx = 0xa;
      if (!(ebx > F.i32(0x84))) return;
      if (S.offsideLine(m, p, m.u32(p + 0x6c)) > F.i32(0xb0)) return;
      copyOut(m, F, out);
      edi = out;
      F.w32(0x84, ebx);
      F.w32(0x98, 0);
      m.w32(out + 0x30, ebx);
      if (!second) edi = 0;
    }
    let at = 0x912020;
    let eax = 0, ebx = 0, esi = 0, edi = 0;
    // the run into space for receiver F+0x18: the open cell (F+0xc0/0xb8, score
    // F+0x8c) from bestCell, judged against his marker; false: give up the run
    const cellRun = (flags, tick, randAlways, nearCheck) => {
      if (!OC.bestCell(fm, F.u32(0x18), FBASE + 0xc0, FBASE + 0xb8, FBASE + 0x8c, flags, F.i32(0x30), tick)) return false;
      if (randAlways) {
        m.w32(TEMP_A, R.randLogged(m, p, m.i32(m.u32(m.u32(p + 0x6c) + 0x444) + 0x8a0)));
        if (F.u8(0x7a) && F.i32(0x8c) < m.i32(TEMP_A)) return false;
      } else if (F.u8(0x7a)) {
        if (F.i32(0x8c) < R.randLogged(m, p, m.i32(m.u32(m.u32(p + 0x6c) + 0x444) + 0x8a0))) return false;
      }
      edi = F.i32(0xb8);
      ebx = F.i32(0xc0);
      if (nearCheck && Mv.distanceTo(m, p, ebx, edi, 1) > 0x2bc) return false;
      esi = Mv.distanceTo(m, F.u32(0x18), ebx, edi, 1);
      F.w32(0x7c, esi);
      F.w32(0xa8, Mv.distanceTo(m, A.pressureField(m, F.u32(0x18), 0x8b4, false), ebx, edi, 1));
      if (div(Math.imul(esi, 2), 3) > F.i32(0xa8)) return false;
      {
        const x = m.i32(p + 0x80);
        const d = B.distanceBetween(ebx, edi, x, Mv.endYFlipped(m, p));
        if (d > A.toGoal(m, p, false) && !(F.i32(0x8c) < 8)) F.w32(0x8c, 8);
      }
      F.w32(0xa8, Math.imul(i8(A.pressureField(m, F.u32(0x18), 0x8b8, true)), (Math.imul(F.i32(0x94), 12) + 0xfa) | 0));
      esi = div(Math.imul(F.i32(0x7c), F.i32(0x7c)), 70);
      esi = (Math.imul(esi, F.i32(0x8c)) - F.i32(0xa8)) | 0;
      return true;
    };
    // a target point near (x, y) inside the pitch (10 in from each line)
    const clampX = x => (x < 0xa ? 0xa : (x > ((m.i32(p + 0x7c) - 0xa) | 0) ? (m.i32(p + 0x7c) - 0xa) | 0 : x));
    const clampY = y => (y < 0xa ? 0xa : (y > ((m.i32(p + 0x78) - 0xa) | 0) ? (m.i32(p + 0x78) - 0xa) | 0 : y));
    let ecx = 0;
    if (resume) ({ at, ebx, esi, edi, eax, ecx } = resume);
    for (;;) {
      switch (at) {
        case 0x912020: {
          // prologue: the draws, the cleared candidate, where the ball is
          F.w32(0xc4, 0);
          F.w32(0xb0, 0);
          F.w32(0x98, 0);
          F.w32(0xa0, 0);
          F.w32(0x94, R.randLogged(m, p, (m.i32(p + 0xb90) + 5) | 0));
          F.w32(0xdc, R.randLogged(m, p, (m.i32(p + 0xb8c) + 2) | 0));
          F.w32(0xcc, 0);
          F.w32(0xc8, 0);
          F.w32(0xe0, 0);
          F.w32(0xd0, 0);
          for (let k = 0; k < 0x44; k += 4) F.w32(0x34 + k, 0);
          F.w32(0x74, p);
          m.w32(out + 0x30, 0);
          m.w32(out, 0);
          esi = m.i32(mt() + 0x6d4);
          edi = m.i32(mt() + 0x6d0);
          F.w8(0x12, 0);
          F.w32(0x7c, 0);
          F.w32(0x8c, 0);
          F.w32(0xc0, 0);
          F.w32(0xb8, 0);
          F.w32(0x30, 0);
          F.w32(0x84, 0);
          if (A.farBox(m, p, edi, esi, 0xb4, 0xdc)) F.w8(0x82, 1);
          else {
            const r = A.farBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c), 0xb4, 0xdc);
            F.w8(0x82, 0);
            if (r) F.w8(0x82, 1);
          }
          F.w8(0x81, G.inAttackedBox(m, p, m.i32(p + 0x80), m.i32(p + 0x4c)));
          F.w8(0x88, A.nearFarEnd(m, p, esi, 300));
          let near = 0;
          if (F.u8(0x81) !== 0) near = 1;
          else {
            const r = A.nearOwnEnd(m, p, esi, 300);
            if (r) near = 1;
            else {
              F.w8(0x8b, r);
              const r2 = A.nearOwnEnd(m, p, esi, 0x1c2);
              F.w8(0xb7, 0);
              if (r2) F.w8(0xb7, 1);
            }
          }
          if (near) { F.w8(0x8b, 1); F.w8(0xb7, 1); }
          if (F.u8(0x88) !== 0) F.w8(0xa7, 1);
          else {
            const r = A.nearFarEnd(m, p, esi, 0x1c2);
            F.w8(0xa7, 0);
            if (r) F.w8(0xa7, 1);
          }
          F.w8(0xbf, S.ownCorner(m, p, edi, esi));
          F.w8(0x8a, P.crossingPoint(m, p, edi, esi) && m.u8(p + 0x8af) === 0 ? 1 : 0);
          {
            const v = S.ba8Product(m, p);
            const f = m.u32(p + 0x9c4);
            F.w32(0x9c, v);
            if ((f & 1) === 0) {
              F.w32(0x9c, v);
              if (i16(v) <= 0x64) F.w32(0x9c, 0x64);
            }
            if (m.u8(mt() + 0x1fc) === 0 || (f & 0x100) === 0) { at = 0x9123b0; continue; }
          }
          // a player told to (+0x9c4 & 0x100, MATCH +0x1fc): a kick 250
          // ahead of him, towards the far goal
          F.w32(0x34, 0x75);
          {
            const hd = B.headingDifference(m, m.u16(p + 0x50), m.u16(mt() + 0x5c));
            const gy = m.u8(p + 0x5b) ? m.i32(p + 0x78) : 0;
            let x;
            if (i16(hd) > 0x5a) x = (div(m.i32(p + 0x80), 2) + div(m.i32(p + 0x48), 2)) | 0;
            else x = (div(Math.imul(m.i32(p + 0x48), 7), 8) + div(m.i32(p + 0x80), 8)) | 0;
            const h = Mv.headingTo(m, p, x, gy);
            F.w32(0x38, (B.spinDriftX(m, h, 0xfa) + m.i32(p + 0x48)) | 0);
            F.w32(0x3c, (B.spinDriftY(m, h, 0xfa) + m.i32(p + 0x4c)) | 0);
            F.w32(0x40, 0x14);
            F.w32(0x44, Mv.distanceTo(m, p, F.i32(0x38), F.i32(0x3c), 1));
            F.w32(0x5c, 0);
            const v = ver();
            if (v >= 0xe0) {
              F.w32(0x58, (m.i32(p + 0xc08) + 0x113) | 0);
              F.w32(0x54, 6);
            } else {
              if (v >= 0xdb) F.w32(0x58, (m.i32(p + 0xc08) + 0xfa) | 0);
              else F.w32(0x58, (Mv.randRangeHundredths(m, p, 200, 400) + div(F.i32(0x44), 3)) | 0);
              F.w32(0x54, R.randRangeLogged(m, p, 6, 0xf));
            }
            F.w32(0x68, 0);
            F.w8(0x60, 0);
            F.w32(0x64, 1000);
            copyOut(m, F, out);
            return 1;
          }
        }
        case 0x9123b0: {
          lab(0x9123b0);
          // restarts: a kick-off / restart kind of the MATCH (+0x5ec4)
          const qa = Q.queryDA0(m, mt());
          edi = 0xd4;
          if (!qa) { at = 0x9128ea; continue; }
          esi = m.i32(mt() + 0x5ec4);
          if (esi !== 4) { at = 0x9125b6; continue; }
          F.w32(0x34, 0x77);
          {
            const gy = m.u8(p + 0x5b) ? m.i32(p + 0x78) : 0;
            const y = div((m.i32(p + 0x4c) + gy) | 0, 2);
            const h = Mv.headingTo(m, p, Mv.goalSideFar(m, p), y) >>> 0;
            F.w32(0x38, (B.spinDriftX(m, h, Math.imul(m.i32(p + 0xc08), 10)) + m.i32(p + 0x48)) | 0);
            F.w32(0x3c, (B.spinDriftY(m, h, Math.imul(m.i32(p + 0xc08), 10)) + m.i32(p + 0x4c)) | 0);
          }
          F.w32(0x40, R.randLogged(m, p, 0x14));
          F.w32(0x44, Mv.distanceTo(m, p, F.i32(0x38), F.i32(0x3c), 1));
          F.w32(0x5c, ebx);
          {
            const v = ver();
            if (v >= 0xe0) {
              F.w32(0x54, 6);
              F.w32(0x58, (m.i32(p + 0xc08) + 0x113) | 0);
            } else if (v >= 0xdb) {
              F.w32(0x54, R.randRangeLogged(m, p, 0xa, 0xf));
              F.w32(0x58, (m.i32(p + 0xc08) + 0xfa) | 0);
            } else {
              F.w32(0x54, R.randRangeLogged(m, p, 0xa, 0xf));
              const c = m.i32(p + 0xc08);
              const v2 = (Mv.randRangeHundredths(m, p, Math.imul(c, 10), Math.imul(c, 12)) + div(F.i32(0x44), 3)) | 0;
              F.w32(0x58, v2);
              if (v2 < 0xc8) F.w32(0x58, 0xc8);
              else if (v2 > 0x15e) F.w32(0x58, 0x15e);
            }
          }
          F.w32(0x68, ebx);
          F.w8(0x60, 0);
          {
            const wide = A.wideAttacking(m, p, m.i32(p + 0x48));
            const c84 = m.u32(p + 0xc84);
            let score;
            if (wide) {
              const c80 = m.u32(p + 0xc80);
              F.w32(0xac, c84);
              if (c80 & 0x10000000) score = 5000;
              else if (c80 & 0x8000000) score = 1000;
              else score = 3000;
            } else {
              const c80 = m.u32(p + 0xc80);
              if (c84 & 1) score = 5000;
              else if (c80 & 0x80000000) score = 1000;
              else score = 3000;
            }
            F.w32(0x64, score);
            F.w32(0x84, score);
            F.w32(0x98, ebx);
            copyOut(m, F, out);
          }
          at = 0x91541c; continue;
        }
        case 0x9125b6: {
          lab(0x9125b6);
          if (A.nearFarEnd(m, p, m.i32(p + 0x4c), 300)) { at = 0x91541c; continue; }
          // a long kick upfield, not before a delay after the restart
          if (esi === 2) esi = R.randLogged(m, p, 0x11);
          else esi = (R.randLogged(m, p, 5) + 0xc) | 0;
          m.w32(TEMP_A, esi);
          let dbl;
          if (A.wideAttacking(m, p, m.i32(p + 0x48))) {
            if (ver() >= 0xdb && m.u8(m.u32(m.u32(p + 0x6c) + 0x444) + 0x890) !== 0) {
              esi = R.randLogged(m, p, esi); dbl = -1;
            } else {
              const c80 = m.u32(p + 0xc80);
              F.w32(0xac, m.u32(p + 0xc84));
              if (c80 & 0x30000000) { esi = R.randLogged(m, p, esi); dbl = -1; } else dbl = (c80 & 0x8000000) !== 0;
            }
          } else if (ver() >= 0xdb && m.u8(m.u32(m.u32(p + 0x6c) + 0x444) + 0x890) !== 0) {
            esi = R.randLogged(m, p, esi); dbl = -1;
          } else {
            const c84 = m.u32(p + 0xc84);
            const c80 = m.u32(p + 0xc80);
            if (c84 & 3) { esi = R.randLogged(m, p, esi); dbl = -1; } else dbl = (c80 & 0x80000000) !== 0;
          }
          if (dbl === -1) m.w32(TEMP_A, esi);
          else if (dbl) { esi = (esi + esi) | 0; m.w32(TEMP_A, esi); }
          if (((m.i32(mt() + 0x423d8) + Math.imul(esi, 8)) | 0) > m.i32(mt() + 0xb0)) { at = 0x91541c; continue; }
          F.w32(0x34, 0x76);
          {
            const base = m.u8(p + 0x5b)
              ? (A.wideAttacking(m, p, m.i32(p + 0x48)) ? 0x11 : 0x157)
              : (A.wideAttacking(m, p, m.i32(p + 0x48)) ? 0xc5 : 0xa3);
            esi = (base + R.randRangeLogged(m, p, -0xf, 0xf)) | 0;
            if (i16(esi) > 0x167) esi = (esi - 0x168) | 0;
            edi = 0;
            if (i16(esi) < 0) esi = (esi + 0x168) | 0;
            const amt = Math.imul((div(m.i32(p + 0xc08), 2) + 0x12) | 0, 10);
            F.w32(0x38, (B.spinDriftX(m, esi >>> 0, amt) + m.i32(p + 0x48)) | 0);
            const amt2 = Math.imul((div(m.i32(p + 0xc08), 2) + 0x12) | 0, 10);
            F.w32(0x3c, (B.spinDriftY(m, esi >>> 0, amt2) + m.i32(p + 0x4c)) | 0);
          }
          F.w32(0x40, 0x14);
          F.w32(0x44, Mv.distanceTo(m, p, F.i32(0x38), F.i32(0x3c), 1));
          F.w32(0x5c, edi);
          {
            const v = ver();
            if (v >= 0xe0) {
              F.w32(0x54, 6);
              F.w32(0x58, (m.i32(p + 0xc08) + 0x113) | 0);
            } else if (v >= 0xdb) {
              F.w32(0x54, R.randRangeLogged(m, p, 0xa, 0xf));
              F.w32(0x58, (m.i32(p + 0xc08) + 0xfa) | 0);
            } else {
              F.w32(0x54, R.randRangeLogged(m, p, 0xa, 0xf));
              const c = m.i32(p + 0xc08);
              const v2 = (Mv.randRangeHundredths(m, p, Math.imul(c, 0xd), Math.imul(c, 0xf)) + div(F.i32(0x44), 3)) | 0;
              F.w32(0x58, v2);
              if (v2 < 0xdc) F.w32(0x58, 0xdc);
              else if (v2 > 0x15e) F.w32(0x58, 0x15e);
            }
          }
          F.w32(0x68, edi);
          F.w8(0x60, 0);
          {
            let score;
            if (A.wideAttacking(m, p, m.i32(p + 0x48))) {
              const c80 = m.u32(p + 0xc80);
              F.w32(0xac, m.u32(p + 0xc84));
              if (c80 & 0x10000000) score = 1000;
              else if (c80 & 0x8000000) score = 1;
              else score = 10;
            } else {
              const c84 = m.u32(p + 0xc84);
              const c80 = m.u32(p + 0xc80);
              if (c84 & 1) score = 1000;
              else if (c80 & 0x80000000) score = 1;
              else score = 10;
            }
            F.w32(0x98, edi);
            F.w32(0x64, score);
            F.w32(0x84, score);
            copyOut(m, F, out);
          }
          at = 0x91541c; continue;
        }
        case 0x9128ea: {
          lab(0x9128ea);
          // edi = 0xd4 (version test)
          if ((m.u8(p + 0x882) & 1) === 0 ||
              (m.u8(p + 0x8ad) === 0 && (ver() < edi || !Q.queryC00(m, mt())))) { at = 0x912ae0; continue; }
          // a player on a line (+0x882 & 1): a pass into the space ahead (0x74)
          {
            const gy = m.u8(p + 0x5b) ? m.i32(p + 0x78) : 0;
            const width = ver() < edi ? 0x2d : 0xb4;
            if (!A.facing(m, p, m.i32(p + 0x80), gy, width, ebx)) { at = 0x91541c; continue; }
          }
          {
            const v = ver();
            esi = (esi & 0xffff0000) | m.u16(p + 0x50);
            let a;
            if (v >= 0xda) a = A.roll(m, p, 0xc28, 0) ? (A.roll(m, p, 0xc28, 0) + 0x3c) | 0 : (A.roll(m, p, 0xc28, 0) + 0x32) | 0;
            else if (v >= 0xd5) {
              a = A.roll(m, p, 0xc28, 0)
                ? (2 * A.roll(m, p, 0xc28, 0) + 0x3c) | 0 : (2 * A.roll(m, p, 0xc28, 0) + 0x32) | 0;
            } else a = (A.roll(m, p, 0xc28, 0) + 0x32) | 0;
            m.w32(TEMP_B, a);
            if (a < 0x32) { a = 0x32; m.w32(TEMP_B, a); } else {
              const cap = ver() < 0xda ? 0x50 : 0x46;
              if (a > cap) { a = cap; m.w32(TEMP_B, a); }
            }
            if (ver() >= edi) {
              if (A.roll(m, p, 0xc28, 0)) {
                esi = Q.bisect(m, m.u16(p + 0x50), m.u8(p + 0x5b) ? 0 : 0xb4, 0);
              }
              a = m.i32(TEMP_B);
            }
            F.w32(0x38, (B.spinDriftX(m, esi >>> 0, Math.imul(a, 10)) + m.i32(p + 0x48)) | 0);
            a = m.i32(TEMP_B);
            F.w32(0x3c, (B.spinDriftY(m, esi >>> 0, Math.imul(a, 10)) + m.i32(p + 0x4c)) | 0);
          }
          esi = 0;
          F.w32(0x40, esi);
          F.w32(0x68, esi);
          F.w32(0x54, R.randRangeLogged(m, p, 0xa, 0x12));
          F.w32(0x34, 0x74);
          F.w32(0x44, Mv.distanceTo(m, p, F.i32(0x38), F.i32(0x3c), 1));
          F.w32(0x58, Mv.randRangeHundredths(m, p, 0x15e, 0x1f4));
          F.w32(0x5c, R.randRangeLogged(m, p, -5, 5));
          F.w8(0x60, 0);
          {
            const score = ver() < edi ? 0x64 : 1;
            edi = out;
            F.w32(0x98, esi);
            F.w32(0x64, score);
            F.w32(0x84, score);
            copyOut(m, F, out);
          }
          at = 0x91541c; continue;
        }
        case 0x912ae0: {
          lab(0x912ae0);
          if (m.u32(p + 0x9c4) & 0x100) { at = 0x91541c; continue; }
          if (m.u8(p + 0x9c0) !== 0) { at = 0x91541c; continue; }
          if (m.u8(p + 0x8af) === 0 && F.u8(0x82) !== 0 && F.u8(0x8a) === 0) { at = 0x91541c; continue; }
          edi = 0;
          F.w32(0xb0, edi);
          {
            const cd = P.closesDown(m, p, 1);
            ebx = 0x1000;
            if (cd || (m.u32(p + 0x9c4) & ebx)) {
              F.w8(0x12, 1);
              F.w32(0xb0, flag ? 0x1f4 : 0x64);
            } else {
              F.w8(0x12, 0);
              if (!Mv.randBa8(m, p)) F.w32(0xb0, 0x1e);
            }
          }
          esi = 4;
          F.w32(0xa0, esi);
          {
            let set = true;
            if (flag) {
              if (F.u8(0x81)) esi = 5;
              else esi = F.u8(0x8b) ? 0xc : 0x32;
            } else if (m.u8(p + 0xb28) !== 0) esi = 0;
            else if (m.u8(m.u32(m.u32(p + 0x6c) + 0x444) + 0x890) !== 0) esi = (R.randLogged(m, p, 0xa) + 4) | 0;
            else if (!A.roll(m, p, 0xbbc, 2) || (m.u32(p + 0x9c4) & ebx)) esi = (R.randLogged(m, p, 0xa) + 4) | 0;
            else set = false;
            if (set) F.w32(0xa0, esi);
          }
          // a set-piece taker told to go long (+0x9c4 & 0x80): a ball over
          // the opponents' line (0x7a)
          if ((m.u8(p + 0x9c4) & 0x80) === 0) { at = 0x912e36; continue; }
          ebx = mt();
          if (m.i32(ebx + 0x5ec4) === 7) { at = 0x912e36; continue; }
          if (A.nearFarEnd(m, p, m.i32(p + 0x4c), 300)) { at = 0x912e36; continue; }
          if (Q.queryC00(m, ebx)) { at = 0x912e36; continue; }
          if (!A.nearFarEnd(m, p, m.i32(m.u32(p + 0x70) + 0x578), 300) && m.i32(mt() + 0x5ec4) !== 0xc) {
            at = 0x912e36; continue;
          }
          F.w32(0x34, 0x7a);
          F.w32(0x38, (R.randLogged(m, p, m.i32(mt() + 0x6d0) > m.i32(p + 0x80) ? -200 : 200) + m.i32(p + 0x80)) | 0);
          esi = 0;
          F.w32(0x40, R.randLogged(m, p, 0x14));
          {
            let y;
            if (m.u8(p + 0x5b)) {
              y = (m.i32(m.u32(p + 0x70) + 0x578) + 0x3c) | 0;
              const c = (m.i32(p + 0x78) - 0x3c) | 0;
              if (c < y) y = c;
            } else {
              y = (m.i32(m.u32(p + 0x70) + 0x578) - 0x3c) | 0;
              if (y < 0x3c) y = 0x3c;
            }
            F.w32(0x3c, y);
          }
          F.w32(0x44, Mv.distanceTo(m, p, F.i32(0x38), F.i32(0x3c), 1));
          while (F.i32(0x44) > 0x258) {
            F.w32(0x3c, (F.i32(0x3c) + (m.u8(p + 0x5b) ? -100 : 100)) | 0);
            F.w32(0x44, Mv.distanceTo(m, p, F.i32(0x38), F.i32(0x3c), 1));
            esi++;
            if (esi >= 5) break;
          }
          if (m.i32(p + 0xc50) > m.i32(p + 0xc4c)) F.w32(0x5c, div(A.roll(m, p, 0xbd0, 2), 2));
          else F.w32(0x5c, -div(A.roll(m, p, 0xbd0, 2), 2) | 0);
          F.w32(0x54, R.randRangeLogged(m, p, 6, 0xf));
          F.w32(0x44, Mv.distanceTo(m, p, F.i32(0x38), F.i32(0x3c), 1));
          {
            const v = (Mv.randRangeHundredths(m, p, 200, 0x15e) + div(F.i32(0x44), 3)) | 0;
            F.w32(0x58, v);
            if (v < 0x177) F.w32(0x58, 0x177);
          }
          F.w32(0x68, edi);
          F.w8(0x60, 1);
          if (A.instruction(m, p, 4, 2)) eax = 0x64;
          else if (A.instruction(m, p, 2, 1)) eax = 0x1f4;
          else eax = A.instruction(m, p, 8, 4) ? 1000 : 0x5dc;
        }
        // falls through
        case 0x912e0d: {
          lab(0x912e0d);
          F.w32(0x98, edi);
          edi = out;
          F.w32(0x64, eax);
          F.w32(0x84, eax);
          copyOut(m, F, out);
          at = 0x913bf5; continue;
        }
        case 0x912e36: {
          lab(0x912e36);
          if (m.u8(p + 0x8ad) !== 0 || Q.queryC00(m, mt()) ||
              (Q.queryCB0(m, mt()) && A.nearOwnEnd(m, p, m.i32(p + 0x4c), 0x1c2))) { at = 0x9138ed; continue; }
          if (!Q.queryD50(m, mt())) { at = 0x913108; continue; }
          // a free kick in play: a ball into the area (0x73 / 0x72)
          F.w32(0x34, Q.queryD20(m, mt()) ? 0x72 : 0x73);
          {
            const wide = A.wideAttacking(m, p, m.i32(p + 0x48));
            const c80 = m.u32(p + 0xc80);
            const fl = m.u8(p + 0x5b) !== 0;
            let n;
            F.w32(0xac, m.u32(p + 0xc84));
            if (wide ? (c80 & 4) : (c80 & 0x100)) {
              F.w32(0x38, Mv.goalSideFar(m, p));
              n = fl ? -6 : 6;
            } else if (wide ? (c80 & 8) : (c80 & 0x200)) {
              F.w32(0x38, Mv.goalSideNear(m, p));
              n = fl ? -6 : 6;
            } else {
              const x = m.i32(p + 0x80);
              F.w32(0x38, (R.randRangeLogged(m, p, -0x32, 0x32) + x) | 0);
              n = fl ? -12 : 12;
            }
            esi = R.randLogged(m, p, Math.imul(n, 10));
          }
          esi = (esi + Mv.endYFlipped(m, p)) | 0;
          F.w32(0x3c, esi);
          if (m.i32(p + 0xc50) > m.i32(p + 0xc4c)) esi = div(A.roll(m, p, 0xbd0, 2), 2);
          else esi = -div(A.roll(m, p, 0xbd0, 2), 2) | 0;
          F.w32(0x5c, esi);
          {
            let d = (m.i32(mt() + 0x6e4) - Mv.endYFlipped(m, p)) | 0;
            m.w32(DEBUG, d);
            if (!(d > edi)) d = -d | 0;
            if (d < 0x3c) {
              const x = m.i32(p + 0x48), cx = m.i32(p + 0x80);
              let toA;
              if (x > cx) {
                ebx = (ebx & ~0xff) | m.u8(p + 0x5b);
                toA = (ebx & 0xff) !== 0;
              } else if (x >= cx) toA = false;
              else toA = m.u8(p + 0x5b) === 0;
              const y = F.i32(0x3c);
              if (y < 0x3c) F.w32(0x3c, 0x3c);
              else if (y > ((m.i32(p + 0x78) - 0x3c) | 0)) F.w32(0x3c, (m.i32(p + 0x78) - 0x3c) | 0);
              if (toA) { if (esi >= 2) F.w32(0x5c, 2); } else if (esi <= -2) F.w32(0x5c, -2);
            }
          }
          F.w32(0x54, R.randRangeLogged(m, p, 2, 0xf));
          F.w32(0x40, 0x14);
          F.w32(0x44, Mv.distanceTo(m, p, F.i32(0x38), F.i32(0x3c), 1));
          {
            const r = A.roll(m, p, 0xc04, 2);
            m.w32(TEMP_A, r);
            F.w32(0x58, Mv.randRangeHundredths(m, p, (Math.imul(r, 5) + 0x177) | 0, 0x258));
          }
          F.w32(0x68, edi);
          F.w8(0x60, 1);
          eax = 0x64;
          at = 0x912e0d; continue;
        }
        case 0x913108: {
          lab(0x913108);
          if (F.u8(0x8a) === 0) { at = 0x9136b6; continue; }
          // a cross from the wing (0x6a)
          {
            const w = F.u8(0x12) ? 0xfa : F.i16(0x9c);
            const x = m.i32(p + 0x80);
            if (!A.facing(m, p, x, Mv.endYFlipped(m, p), w >>> 0, edi)) { at = 0x913bf5; continue; }
          }
          ebx = S.wingCount(m, p, 0);
          {
            let n;
            if (Mv.randBa8(m, p)) {
              n = P.sideInEnd(fm, p, FBASE + 0x30);
              esi = F.i32(0x30);
            } else {
              n = P.sideInEnd(m, p, 0);
              esi = m.i32(m.u32(m.u32(p + 0x6c) + 0x444) + 0xd54);
            }
            edi = (n + ebx) | 0;
          }
          F.w32(0x34, 0x6a);
          F.w32(0x5c, div(A.roll(m, p, 0xbd0, 2), 2));
          m.w32(TEMP_A, R.randLogged(m, p, 0x1e));
          if (R.randLogged(m, p, esi) < m.i32(TEMP_A)) {
            F.w32(0x40, R.randLogged(m, p, 0x14));
            F.w32(0x54, R.randRangeLogged(m, p, 2, 6));
          } else {
            F.w32(0x40, 0x14);
            F.w32(0x54, R.randRangeLogged(m, p, 2, 0xf));
          }
          if (!A.roll(m, p, 0xbf4, 2)) {
            F.w32(0x38, (R.randRangeLogged(m, p, -0x1e, 0x1e) + m.i32(p + 0x80)) | 0);
          } else if (F.i32(0x40) < 0x14) {
            esi = R.randRangeLogged(m, p, -0x1e, 0x1e);
            F.w32(0x38, (esi + Mv.goalSideNear(m, p)) | 0);
          } else {
            const c68 = m.u32(p + 0xc68);
            F.w32(0xac, m.u32(p + 0xc6c));
            if (c68 & 0x20000000) {
              F.w32(0x38, (R.randRangeLogged(m, p, -0x46, 0x46) + m.i32(p + 0x80)) | 0);
            } else if (c68 & 0xa0000000) {
              esi = R.randRangeLogged(m, p, -0x1e, 0x1e);
              F.w32(0x38, (esi + Mv.goalSideNear(m, p)) | 0);
            } else if (c68 & 0x60000000) {
              esi = R.randRangeLogged(m, p, -0x1e, 0x1e);
              F.w32(0x38, (esi + Mv.goalSideFar(m, p)) | 0);
            } else {
              const i20 = S.instruction20Wide(m, p);
              esi = m.i32(p + 0x80);
              const r = i20 ? R.randRangeLogged(m, p, -0x1e, 0x1e) : R.randRangeLogged(m, p, -0x46, 0x46);
              F.w32(0x38, (r + esi) | 0);
            }
          }
          if (!A.roll(m, p, 0xbc0, 2)) {
            esi = R.randLogged(m, p, m.u8(p + 0x5b) ? -0x78 : 0x78);
            esi = (esi + Mv.endYFlipped(m, p)) | 0;
          } else {
            m.w32(TEMP_A, R.randLogged(m, p, (edi - ebx) | 0));
            const r = R.randLogged(m, p, ebx);
            m.w32(TEMP_B, r);
            if (r > m.i32(TEMP_A)) {
              esi = (Mv.endYFlipped(m, p) + (m.u8(p + 0x5b) ? -0x3c : 0x3c)) | 0;
            } else if (m.u8(p + 0x5b)) {
              esi = (m.i32(m.u32(m.u32(p + 0x6c) + 0x530) + 0x4c) + 0x1e) | 0;
              if (((Mv.endYFlipped(m, p) - 0x64) | 0) < esi) esi = (Mv.endYFlipped(m, p) - 0x64) | 0;
            } else {
              esi = (m.i32(m.u32(m.u32(p + 0x6c) + 0x530) + 0x4c) - 0x1e) | 0;
              if (esi < 0x64) esi = 0x64;
            }
          }
          F.w32(0x3c, esi);
          {
            let d = (esi - Mv.endYFlipped(m, p)) | 0;
            m.w32(DEBUG, d);
            if (!(d > 0)) d = -d | 0;
            if (d > 0xa0) { at = 0x913bf5; continue; }
          }
          F.w32(0x44, Mv.distanceTo(m, p, F.i32(0x38), esi, 1));
          {
            let r = A.roll(m, p, 0xbc0, 2);
            m.w32(TEMP_A, r);
            if (F.i32(0x40) < 0x14) { r = (r + 0xa) | 0; m.w32(TEMP_A, r); }
            F.w32(0x58, Mv.randRangeHundredths(m, p, (Math.imul(r, 4) + 0x12c) | 0, 0x258));
          }
          esi = 0;
          F.w32(0x68, esi);
          F.w8(0x60, 1);
          F.w32(0x64, esi);
          F.w8(0x13, A.canSee(fm, p, F.i32(0x38), F.i32(0x3c), FBASE + 0x1f));
          if (F.u8(0x1f)) F.w32(0x5c, -F.i32(0x5c) | 0);
          eax = PR.pathRisk(fm, mt(), FBASE + 0x34, p, esi);
          F.w32(0x6c, eax);
          if (eax > F.i32(0xa0) && F.u8(0x12) === 0) {
            if (!(A.pressureField(m, p, 0x8b0, false) > 0x14) && !(edi > 2) &&
                m.u8(m.u32(m.u32(p + 0x6c) + 0x444) + 0x890) === 0) {
              if (edi === esi) { at = 0x913bf5; continue; }
              if ((m.u32(p + 0xc68) & 0x2000000) === 0) { at = 0x913bf5; continue; }
            }
            eax = F.i32(0x6c);
          }
          ebx = (Math.imul(Math.imul(edi, edi), 3) - R.randLogged(m, p, eax)) | 0;
          ebx = Math.imul(ebx, 0xfa);
          if (A.roll(m, p, 0xbf4, 2)) {
            esi = m.u32(p + 0xc68);
            F.w32(0xac, m.u32(p + 0xc6c));
            if (esi & 0x2000000) {
              ebx = div(Math.imul((ebx - 0x1f4) | 0, 0xf), 10);
              if (ebx < 0xc8) ebx = 0xc8;
            }
            if (!A.farBox(m, p, m.i32(p + 0x80), m.i32(p + 0x4c), 0xb4, 0xdc)) {
              if (esi & 0x10000000) ebx = -10000;
              else if ((esi & 0x8000000) === 0) {
                const a = (ebx - 5000) | 0;
                const c = a > 0x64 ? a : 0x64;
                if (c < ebx) ebx = a > 0x64 ? a : 0x64;
              } else ebx = div(Math.imul((ebx - 0x1f4) | 0, 0xf), 10);
            }
          }
          if (F.u8(0x13) === 0) {
            if (F.u8(0x12) === 0 && !(A.pressureField(m, p, 0x8b0, false) > 0x14) && !(edi > 2)) {
              ebx = div(Math.imul(m.i32(p + 0xc54), ebx), 20);
            } else {
              let c = m.i32(p + 0xc54);
              if (c < 0xa) c = 0xa;
              ebx = div(Math.imul(c, ebx), 20);
            }
          }
          if (ebx >= 0x7d0) ebx = 0x7d0;
          {
            const st = m.u32(p + 0xc60);
            const n = m.u8(st + 0x30);
            if (n > 5) {
              const pct = div(Math.imul(m.u8(st + 0x31), 0x64), n);
              if (pct < Math.imul((5 - edi) | 0, 10) && F.i32(0x94) !== 0) ebx = (ebx - 1000) | 0;
            }
          }
          if (m.u8(m.u32(m.u32(p + 0x6c) + 0x444) + 0x890) !== 0) {
            let v = Math.imul((0xf - (A.minutesLeft(m, mt(), 0) & 0xff)) | 0, 200);
            if (v <= 0xfa) v = 0xfa;
            const c = Math.imul((edi + 1) | 0, v);
            m.w32(TEMP_B, c);
            if (!(ebx > c)) ebx = c;
          } else if (!(A.pressureField(m, p, 0x8b0, false) > 0x14) && F.u8(0x12) === 0) {
            // keeps ebx
          } else if (!(ebx > 0x64)) {
            ebx = 0x64;
            at = 0x913bbc; continue;
          }
          if (ebx <= 0) { at = 0x913bf5; continue; }
          at = 0x913bbc; continue;
        }
        case 0x9136b6: {
          lab(0x9136b6);
          // a ball over the top from deep (0x66)
          if (!A.nearFarEnd(m, p, m.i32(p + 0x4c), 0x1c2)) { at = 0x913bf5; continue; }
          if (A.nearFarEnd(m, p, m.i32(p + 0x4c), 300)) { at = 0x913bf5; continue; }
          if (m.u8(p + 0x8af) !== 0) { at = 0x913bf5; continue; }
          m.w32(TEMP_A, R.randLogged(m, p, 3));
          if (!(R.randLogged(m, p, (m.i32(mt() + 0xb0) - m.i32(p + 0x988)) | 0) > m.i32(TEMP_A))) { at = 0x913bf5; continue; }
          {
            const w = F.u32(0x9c);
            const x = m.i32(p + 0x80);
            if (!A.facing(m, p, x, Mv.endYFlipped(m, p), w, 0)) { at = 0x913bf5; continue; }
          }
          esi = P.sideInEnd(m, p, 0);
          if (esi === 0) { at = 0x913bf5; continue; }
          edi = 0;
          F.w32(0x40, edi);
          F.w32(0x38, m.i32(p + 0x80));
          F.w32(0x3c, (Mv.endYFlipped(m, p) + (m.u8(p + 0x5b) ? -0x78 : 0x78)) | 0);
          F.w32(0x54, R.randRangeLogged(m, p, 2, 0xf));
          F.w32(0x44, Mv.distanceTo(m, p, F.i32(0x38), F.i32(0x3c), 1));
          F.w32(0x58, Mv.randRangeHundredths(m, p, 0x15e, 0x1c2));
          F.w32(0x68, edi);
          F.w8(0x60, 1);
          F.w32(0x34, 0x66);
          F.w32(0x5c, div(Math.imul(A.roll(m, p, 0xbd0, 2), 0xb), 0x1e));
          F.w32(0x64, edi);
          F.w8(0x13, A.canSee(fm, p, F.i32(0x38), F.i32(0x3c), FBASE + 0x1f));
          if (F.u8(0x1f)) F.w32(0x5c, -F.i32(0x5c) | 0);
          eax = PR.pathRisk(fm, mt(), FBASE + 0x34, p, edi);
          F.w32(0x6c, eax);
          if (eax > F.i32(0xa0)) {
            if (m.u8(m.u32(m.u32(p + 0x6c) + 0x444) + 0x890) === 0) { at = 0x913bf5; continue; }
            edi = 0;
          }
          ebx = (Math.imul(Math.imul(esi, esi), 3) - R.randLogged(m, p, eax)) | 0;
          ebx = Math.imul(ebx, 0xfa);
          if (F.u8(0x13) === 0) ebx = div(Math.imul(m.i32(p + 0xc54), ebx), 20);
          if (ebx >= 0x64) ebx = 0x64;
          if (m.u8(m.u32(m.u32(p + 0x6c) + 0x444) + 0x890) !== 0) {
            if (!(ebx > 0x64)) { ebx = 0x64; at = 0x913bbc; continue; }
          } else if (A.pressureField(m, p, 0x8b0, false) > 0x1e && !(ebx > 0x64)) {
            ebx = 0x64; at = 0x913bbc; continue;
          }
          if (!(ebx > edi)) { at = 0x913bf5; continue; }
          at = 0x913bbc; continue;
        }
        case 0x9138ed: {
          lab(0x9138ed);
          // a throw / free kick deep in the own half: a long ball (0x74 / 0x73)
          F.w32(0x40, 0x14);
          F.w32(0x34, Q.queryCB0(m, mt()) ? 0x73 : 0x74);
          {
            const f = m.u32(p + 0xc78);
            let x, mode = 0;
            if (f & 0x100) mode = 100;
            else {
              const c = f & 0x60;
              let side = null;   // true: the near post side (0xc8 / +0x7c - 0xc8)
              if (c !== 0 && (f & 0xa0)) {
                const r = R.randLogged(m, p, 2);
                const fl = m.u8(p + 0x5b);
                if (r) side = fl !== 0; else side = fl === 0;
              } else if (c !== edi) side = m.u8(p + 0x5b) !== 0;
              else if (f & 0xa0) side = m.u8(p + 0x5b) === 0;
              else mode = 300;
              if (side !== null) x = side ? 0xc8 : (m.i32(p + 0x7c) - 0xc8) | 0;
            }
            if (mode) x = (R.randRangeLogged(m, p, -mode, mode) + m.i32(p + 0x80)) | 0;
            F.w32(0x38, x);
            const y = m.u8(p + 0x5b) ? (m.i32(p + 0x78) - 0x190) | 0 : 0x190;
            F.w32(0x3c, y);
            F.w32(0x44, Mv.distanceTo(m, p, x, y, 1));
            if (F.i32(0x44) > 0x2bc) {
              F.w32(0x44, 0x2bc);
              ebx = Mv.headingTo(m, p, F.i32(0x38), F.i32(0x3c));
              F.w32(0x38, (B.spinDriftX(m, ebx >>> 0, 0x2bc) + m.i32(p + 0x48)) | 0);
              F.w32(0x3c, (B.spinDriftY(m, ebx >>> 0, 0x2bc) + m.i32(p + 0x4c)) | 0);
            }
          }
          F.w32(0x54, R.randRangeLogged(m, p, 6, 0xf));
          {
            const r = Mv.randRangeHundredths(m, p, 0x15e, 0x1f4);
            const c = (div(F.i32(0x44), 2) + 0x12c) | 0;
            F.w32(0x58, r);
            if (!(r < c)) F.w32(0x58, c);
          }
          F.w32(0x68, edi);
          F.w8(0x60, 1);
          F.w32(0x5c, R.randLogged(m, p, 6));
          F.w32(0x64, edi);
          F.w8(0x13, A.canSee(fm, p, F.i32(0x38), F.i32(0x3c), FBASE + 0x1f));
          if (F.u8(0x1f)) F.w32(0x5c, -F.i32(0x5c) | 0);
          eax = PR.pathRisk(fm, mt(), FBASE + 0x34, p, 4);
          F.w32(0x6c, eax);
          if (eax > esi) { at = 0x913bf5; continue; }
          {
            const tm = m.u32(m.u32(p + 0x6c) + 0x444);
            const r = R.randLogged(m, p, eax);
            ebx = Math.imul((0xa - r) | 0, (m.i32(tm + 0xd58) + Math.imul(m.i32(tm + 0x884), 8) - 0x50) | 0);
            ebx = (ebx + 1000) | 0;
          }
          if (F.u8(0x13) === 0) ebx = div(Math.imul(m.i32(p + 0xc54), ebx), 20);
          {
            const r = A.roll(m, p, 0xbf4, 2);
            m.w32(TEMP_A, r);
            let low = true;
            if (r && A.closingDistance(m, p) < 0xf) {
              if (A.instruction(m, p, 4, 2)) {
                const c = (ebx - 1000) | 0;
                ebx = div(ebx, 3);
                if (c > ebx) ebx = c;
                low = false;
              } else if (!A.instruction(m, p, 8, 4)) {
                if (A.instruction(m, p, 0x10, 8) && !(ebx > 0xfa0)) ebx = 0xfa0;
                low = false;
              }
            }
            if (low && !(ebx > 0x9c4)) ebx = 0x9c4;
          }
        }
        // falls through
        case 0x913b65: {
          lab(0x913b65);
          if (A.pressureField(m, p, 0x8b0, false) > 0x1e || JC.inAttackedBoxHere(m, p) || (m.u8(p + 0x882) & 1)) {
            if (!(ebx > 0x64)) ebx = 0x64;
          }
          {
            const r = F.i32(0x6c);
            if (r > F.i32(0xa0) && F.u8(0xf0) === 0) {
              const c = (0xb - r) | 0;
              if (!(ebx < c)) ebx = c;
            }
          }
          if (ebx <= 0) { at = 0x913bf5; continue; }
        }
        // falls through
        case 0x913bbc: {
          lab(0x913bbc);
          if (S.offsideLine(m, p, m.u32(p + 0x6c)) > F.i32(0xb0)) { at = 0x913bf5; continue; }
          copyOut(m, F, out);
          edi = out;
          F.w32(0x84, ebx);
          F.w32(0x98, 0);
          m.w32(out + 0x30, ebx);
          at = 0x913bf5; continue;
        }
        case 0x913bf5: {
          lab(0x913bf5);
          // a near-goal player's square ball (0x70)
          if (F.u8(0xa7) === 0 || m.u8(p + 0x8af) === 0) { at = 0x913e00; continue; }
          edi = 0;
          F.w32(0x40, edi);
          esi = m.i32(p + 0x80);
          esi = Mv.headingTo(m, p, esi, (Mv.endYFlipped(m, p) + (m.u8(p + 0x5b) ? -0x78 : 0x78)) | 0);
          {
            const w = F.u32(0x9c);
            ebx = m.i32(p + 0x80);
            if (!A.facing(m, p, ebx, Mv.endYFlipped(m, p), w, edi)) {
              esi = (esi + R.randRangeLogged(m, p, -0x5a, 0x5a)) | 0;
              if (i16(esi) < 0) esi = (esi + 0x168) | 0;
              if (i16(esi) > 0x167) esi = (esi - 0x168) | 0;
            }
          }
          F.w32(0x38, (B.spinDriftX(m, esi >>> 0, 0x78) + m.i32(p + 0x48)) | 0);
          F.w32(0x3c, (B.spinDriftY(m, esi >>> 0, 0x78) + m.i32(p + 0x4c)) | 0);
          F.w32(0x44, Mv.distanceTo(m, p, F.i32(0x38), F.i32(0x3c), 1));
          F.w32(0x54, R.randRangeLogged(m, p, 2, 0xf));
          if (F.i32(0x44) >= Math.imul((div(m.i32(p + 0xbe8), 2) + 0xa) | 0, 10)) { at = 0x913e00; continue; }
          {
            const r = Mv.randRangeHundredths(m, p, 0x12c, 0x190);
            F.w32(0x58, r);
            const c = (m.i32(mt() + 0x6dc) - 0x64) | 0;
            if (!(r > c)) F.w32(0x58, c);
          }
          F.w32(0x68, edi);
          F.w8(0x60, 1);
          F.w32(0x34, 0x70);
          F.w32(0x5c, edi);
          F.w32(0x64, edi);
          eax = PR.pathRisk(fm, mt(), FBASE + 0x34, p, edi);
          F.w32(0x6c, eax);
          if (eax > F.i32(0xa0)) { at = 0x913e00; continue; }
          esi = P.sideInEnd(m, p, edi);
          {
            const r = R.randLogged(m, p, F.i32(0x6c));
            ebx = Math.imul((Math.imul(Math.imul(esi, esi), 3) - r) | 0, 0xfa);
            const k = F.i32(0x6c);
            const lo = (0x64 - Math.imul(k, k)) | 0;
            if (!(ebx > lo)) ebx = lo;
          }
          if (F.u8(0x82) !== 0 && !(ebx < 0x64)) ebx = 0x64;
          if (!(ebx > F.i32(0x84))) { at = 0x913e00; continue; }
          if (!(F.u8(0x88) !== 0 && F.u8(0xf0) !== 0)) {
            if (S.offsideLine(m, p, m.u32(p + 0x6c)) > F.i32(0xb0)) { at = 0x913e00; continue; }
          }
          copyOut(m, F, out);
          edi = out;
          F.w32(0x84, ebx);
          F.w32(0x98, 0);
          m.w32(out + 0x30, ebx);
        }
        // falls through
        case 0x913e00: {
          lab(0x913e00);
          edi = 0;
          m.w32(TEMP_A, R.randLogged(m, p, 3));
          {
            let bl;
            if (R.randLogged(m, p, (m.i32(mt() + 0xb0) - m.i32(p + 0x988)) | 0) > m.i32(TEMP_A)) bl = 1;
            else if (A.pressureField(m, p, 0x8b0, false) > 0x1e) bl = 1;
            else bl = F.u8(0x12) !== 0 ? 1 : 0;
            if (m.u8(p + 0xb28) !== 0 && F.u8(0x12) === 0) bl = 0;
            ebx = (ebx & ~0xff) | bl;
          }
          // crosses from the corner of the box (0x67), far post first
          esi = m.i32(p + 0x48);
          if (G.inAttackedBox(m, p, esi, m.i32(p + 0x4c))) { at = 0x914804; continue; }
          if (A.farBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c), 0xb4, 0xdc)) { at = 0x914804; continue; }
          if (m.u8(p + 0x8af) !== 0) { at = 0x914804; continue; }
          if (P.notInOwnEndBox(m, p) && F.u8(0x88) !== 0) { at = 0x914804; continue; }
          if (A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) && (m.u8(p + 0x9c4) & 0x80)) { at = 0x914804; continue; }
          if ((ebx & 0xff) === 0) { at = 0x914804; continue; }
          esi = m.u8(p + 0x5b) ? 0 : m.i32(p + 0x7c);
          {
            const w = crossWidth();
            if (!A.facing(m, p, esi, Mv.endYFlipped(m, p), w, edi)) { at = 0x91437c; continue; }
          }
          F.w32(0x7c, S.cornerCount(m, p, edi, false));
          if (F.i32(0x7c) === edi && F.u8(0x12) === 0) { at = 0x91437c; continue; }
          F.w32(0x40, edi);
          F.w32(0x30, edi);
          if (m.u8(p + 0x5b)) { F.w32(0x38, 0x64); eax = crossY(0x64, true); } else {
            F.w32(0x38, (m.i32(p + 0x7c) - 0x64) | 0);
            eax = crossY(0x64, false);
          }
          cross(eax, 0x60);
        }
        // falls through
        case 0x91437c: {
          lab(0x91437c);
          {
            const w = crossWidth();
            esi = m.u8(p + 0x5b) ? m.i32(p + 0x7c) : 0;
            if (!A.facing(m, p, esi, Mv.endYFlipped(m, p), w, 0)) { at = 0x914c96; continue; }
          }
          F.w32(0x7c, S.cornerCount(m, p, 0, true));
          if (F.i32(0x7c) === 0 && F.u8(0x12) === 0) { at = 0x914c96; continue; }
          F.w32(0x30, 0);
          F.w32(0x40, 0);
          if (m.u8(p + 0x5b)) {
            F.w32(0x38, (m.i32(p + 0x7c) - 0x64) | 0);
            eax = crossY(0x96, true);
          } else {
            F.w32(0x38, 0x64);
            eax = crossY(0x96, false);
          }
          cross(eax, 0xa0);
          at = 0x914c96; continue;
        }
        case 0x914804: {
          lab(0x914804);
          // cut-backs from the goal line (0x71), the side the player is on first
          if (!A.nearFarEnd(m, p, m.i32(p + 0x4c), 0x1c2)) { at = 0x914c96; continue; }
          if (A.farBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c), 0xb4, 0xdc)) { at = 0x914c96; continue; }
          if (m.u8(p + 0x8af) === 0) { at = 0x914c96; continue; }
          if (P.notInOwnEndBox(m, p) && F.u8(0x88) !== 0) { at = 0x914c96; continue; }
          {
            const fl = m.u8(p + 0x5b) !== 0;
            if (fl ? !(esi > m.i32(p + 0x80)) : !(esi < m.i32(p + 0x80))) {
              cutback(!fl, false);
            }
          }
          {
            const fl = m.u8(p + 0x5b) !== 0;
            if (fl ? m.i32(p + 0x48) < m.i32(p + 0x80) : m.i32(p + 0x48) > m.i32(p + 0x80)) { at = 0x914c96; continue; }
            cutback(fl, true);
          }
          at = 0x914c96; continue;
        }
        case 0x914c96: {
          lab(0x914c96);
          // a ball to the line player (+0x530) making a run (0x68)
          m.w32(TEMP_A, R.randLogged(m, p, 3));
          {
            let go;
            const r = R.randLogged(m, p, (m.i32(mt() + 0xb0) - m.i32(p + 0x988)) | 0);
            if (!(r > m.i32(TEMP_A)) && !(A.pressureField(m, p, 0x8b0, false) > 0x1e)) {
              ebx = (ebx & ~0xff) | F.u8(0x12);
              go = (ebx & 0xff) === 0 ? 0 : -1;
            } else {
              ebx = (ebx & ~0xff) | F.u8(0x12);
              go = -1;
            }
            if (go === -1) {
              if (m.u8(m.u32(p + 0x6c) + 0x570) === 0 || F.u8(0xbf) !== 0) go = 1;
              else if (F.u8(0xb7) === 0) go = 0;
              else go = (A.flag882Any(m, p, 6) & 0xffff) ? 1 : 0;
            }
            if (m.u8(p + 0xb28) !== 0 && (ebx & 0xff) === 0) { at = 0x91541c; continue; }
            if (!go) { at = 0x91541c; continue; }
          }
          if (A.nearFarEnd(m, p, m.i32(p + 0x4c), 0x1c2)) { at = 0x91523b; continue; }
          if (m.u8(p + 0x8af) !== 0) { at = 0x91523b; continue; }
          {
            const q = m.u32(m.u32(p + 0x6c) + 0x530);
            if (!A.nearFarEnd(m, q, m.i32(q + 0x4c), 0x1c2)) {
              if (A.nearFarEnd(m, p, m.i32(p + 0x4c), 300)) { at = 0x91523b; continue; }
              if (!(A.pressureField(m, p, 0x8b0, false) > 0x1e) && !JC.inAttackedBoxHere(m, p)) { at = 0x91523b; continue; }
            }
          }
          {
            let d = (m.i32(p + 0x4c) - m.i32(m.u32(m.u32(p + 0x6c) + 0x530) + 0x4c)) | 0;
            m.w32(DEBUG, d);
            if (!(d > 0)) d = -d | 0;
            if (!(d > 0xc8)) { at = 0x91523b; continue; }
          }
          esi = m.u32(m.u32(p + 0x6c) + 0x530);
          if (P.notInOwnEndBox(m, esi)) { at = 0x91523b; continue; }
          {
            const s64 = m.i32(esi + 0x64);
            if (s64 < 0xc8 || s64 > 0x2ee) { at = 0x91523b; continue; }
          }
          esi = m.i32(p + 0x80);
          if (!A.facing(m, p, esi, Mv.endYFlipped(m, p), 0xfa, 0)) { at = 0x91523b; continue; }
          F.w32(0x40, 0x14);
          {
            const r = R.randRangeLogged(m, p, -0x96, 0x96);
            let x = (r + m.i32(m.u32(m.u32(p + 0x6c) + 0x530) + 0x48)) | 0;
            F.w32(0x38, x);
            const cx = m.i32(p + 0x80);
            if (x < ((cx - 0x96) | 0)) { x = (cx - 0x96) | 0; F.w32(0x38, x); } else if (x > ((cx + 0x96) | 0)) {
              x = (cx + 0x96) | 0; F.w32(0x38, x);
            }
            const y = div((m.i32(m.u32(m.u32(p + 0x6c) + 0x530) + 0x4c) + m.i32(m.u32(p + 0x70) + 0x578)) | 0, 2);
            F.w32(0x3c, y);
            F.w32(0x44, Mv.distanceTo(m, p, x, y, 1));
          }
          if (F.i32(0x44) > 0x1f4) {
            esi = PE.angleTo(m, m.i32(p + 0x48) >>> 0, m.i32(p + 0x4c) >>> 0, F.u32(0x38), F.u32(0x3c));
            F.w32(0x38, (B.spinDriftX(m, esi >>> 0, 0x1f4) + m.i32(p + 0x48)) | 0);
            F.w32(0x3c, (B.spinDriftY(m, esi >>> 0, 0x1f4) + m.i32(p + 0x4c)) | 0);
            F.w32(0x44, 0x1f4);
          }
          F.w32(0x54, R.randRangeLogged(m, p, 0xa, 0x12));
          {
            const r = Mv.randRangeHundredths(m, p, 0x15e, 0x1f4);
            const c = (div(F.i32(0x44), 2) + 0x12c) | 0;
            F.w32(0x58, r);
            if (!(r < c)) F.w32(0x58, c);
          }
          edi = 0;
          F.w32(0x68, edi);
          F.w8(0x60, 1);
          F.w32(0x34, 0x68);
          F.w32(0x5c, div(Math.imul(A.roll(m, p, 0xbd0, 2), 0xb), 0x1e));
          F.w32(0x64, edi);
          F.w8(0x13, A.canSee(fm, p, F.i32(0x38), F.i32(0x3c), FBASE + 0x1f));
          if (F.u8(0x1f)) F.w32(0x5c, -F.i32(0x5c) | 0);
          eax = PR.pathRisk(fm, mt(), FBASE + 0x34, p, 8);
          F.w32(0x6c, eax);
          if (eax > F.i32(0xa0) && (eax > 0xa || (ebx & 0xff) === 0)) { at = 0x915030; continue; }
          ebx = (0xa - R.randLogged(m, p, eax)) | 0;
          if (F.u8(0x13) === 0) {
            ebx = div(Math.imul(m.i32(p + 0xc54), ebx), 20);
            if (ebx < 1) ebx = 1;
          }
          {
            const best = F.i32(0x84);
            if (ebx > best || (ebx === best && F.i32(0x7c) === edi)) {
              if (!(S.offsideLine(m, p, m.u32(p + 0x6c)) > F.i32(0xb0))) {
                copyOut(m, F, out);
                F.w32(0x84, ebx);
                F.w32(0x98, 0);
                m.w32(out + 0x30, ebx);
                edi = 0;
              }
            }
          }
          ebx = (ebx & ~0xff) | F.u8(0x12);
          at = 0x915030; continue;
        }
        case 0x91523b: {
          lab(0x91523b);
          edi = 0;
          at = 0x915030; continue;
        }
        case 0x915030: {
          lab(0x915030);
          // a ball inside to the far post side (0x6d)
          if (!A.nearOwnEnd(m, p, m.i32(p + 0x4c), 0x1c2)) {
            if (!A.shortOf84(m, p, m.i32(p + 0x4c))) { at = 0x91541c; continue; }
            if (!(A.flag882Any(m, p, 6) & 0xffff)) { at = 0x91541c; continue; }
          }
          if (m.u8(p + 0x8af) !== 0) { at = 0x91541c; continue; }
          if (m.u8(p + 0x9c4) & 0x80) { at = 0x91541c; continue; }
          {
            const right = m.i32(p + 0x48) > m.i32(p + 0x80);
            const y = (div(Mv.endYFlipped(m, p), 2) + div(m.i32(p + 0x4c), 2)) | 0;
            const x = right ? m.i32(p + 0x7c) : edi;
            if (!A.facing(m, p, x, y, 0xfa, edi)) { at = 0x91541c; continue; }
            esi = Mv.headingTo(m, p, right ? m.i32(p + 0x7c) : edi, Mv.endYFlipped(m, p));
          }
          F.w32(0x40, R.randLogged(m, p, 0x14));
          F.w32(0x38, (B.spinDriftX(m, esi >>> 0, 0x190) + m.i32(p + 0x48)) | 0);
          F.w32(0x3c, (B.spinDriftY(m, esi >>> 0, 0x190) + m.i32(p + 0x4c)) | 0);
          F.w32(0x44, Mv.distanceTo(m, p, F.i32(0x38), F.i32(0x3c), 1));
          F.w32(0x54, R.randRangeLogged(m, p, 7, 0xf));
          {
            const r = Mv.randRangeHundredths(m, p, 0x15e, 0x1f4);
            const c = (div(F.i32(0x44), 2) + 0x12c) | 0;
            F.w32(0x58, r);
            if (!(r < c)) F.w32(0x58, c);
          }
          F.w32(0x68, edi);
          F.w8(0x60, 1);
          F.w32(0x34, 0x6d);
          m.w32(TEMP_A, R.randRangeLogged(m, p, -4, 4));
          F.w32(0x5c, (div(A.roll(m, p, 0xbd0, 2), 4) + m.i32(TEMP_A)) | 0);
          F.w32(0x64, edi);
          F.w8(0x13, A.canSee(fm, p, F.i32(0x38), F.i32(0x3c), FBASE + 0x1f));
          if (F.u8(0x1f)) F.w32(0x5c, -F.i32(0x5c) | 0);
          eax = PR.pathRisk(fm, mt(), FBASE + 0x34, p, 8);
          F.w32(0x6c, eax);
          if (eax > F.i32(0xa0) && (eax > 0xa || (ebx & 0xff) === 0)) { at = 0x91541c; continue; }
          ebx = (0xa - R.randLogged(m, p, eax)) | 0;
          if (F.u8(0x13) === 0) {
            ebx = div(Math.imul(m.i32(p + 0xc54), ebx), 20);
            if (ebx < 1) ebx = 1;
          }
          if (!(ebx > F.i32(0x84))) { at = 0x91541c; continue; }
          if (S.offsideLine(m, p, m.u32(p + 0x6c)) > F.i32(0xb0)) { at = 0x91541c; continue; }
          copyOut(m, F, out);
          edi = out;
          F.w32(0x84, ebx);
          F.w32(0x98, 0);
          m.w32(out + 0x30, ebx);
          at = 0x91541c; continue;
        }
        case 0x91541c: {
          lab(0x91541c);
          // the loop over the player's contacts (+0xa30, ranked), team +0x528 of them
          esi = (p + 0xa30) >>> 0;
          if (m.u32(p + 0xa30) === 0) A.rankContacts(m, p, 0);
          F.w32(0xd8, (esi + 4 * m.u8(m.u32(p + 0x6c) + 0x528)) >>> 0);
          eax = esi;
        }
        // falls through
        case 0x91544b: {
          lab(0x91544b);
          F.w32(0xd4, eax);
          if ((eax >>> 0) >= F.u32(0xd8)) { at = 0x919ee9; continue; }
          if (F.u8(0xf0) !== 0) { at = 0x919ee9; continue; }
          ebx = m.u32(eax);
          F.w32(0x18, ebx);
          if (m.u8(ebx + 0x8a6) !== 1 || ebx === p || m.i32(ebx + 0x8f4) === 0x1df) { at = 0x919eda; continue; }
          edi = Mv.distanceTo(m, p, m.i32(ebx + 0x48), m.i32(ebx + 0x4c), 1);
          F.w32(0x30, edi);
          if (edi > 0x258 || edi < 0x1e) { at = 0x919eda; continue; }
          if (F.u8(0x81) !== 0) {
            let a = div(m.i32(p + 0x8b0), 2);
            if (a > 0xf) a = 0xf;
            if (edi < Math.imul((Math.imul(a, 5) + 0x1e) | 0, 2)) { at = 0x919eda; continue; }
          }
          if (m.u8(p + 0x8af) !== 0 && m.u8(p + 0x8ad) === 0) {
            if (edi > ((div(m.i32(mt() + 0x6dc), 2) + 0x64) | 0)) { at = 0x919eda; continue; }
          } else if ((m.u32(p + 0x9c4) & 0x900) && edi > 0xc8) { at = 0x919eda; continue; }
          if (m.u8(p + 0x882) & 1) {
            if (m.u8(p + 0x5b) ? m.i32(p + 0x4c) > m.i32(ebx + 0x4c) : m.i32(p + 0x4c) < m.i32(ebx + 0x4c)) {
              at = 0x919eda; continue;
            }
          }
          // the width of the facing test (esi, short)
          if (edi > 0x96) {
            let c = Mv.randBa8(m, p);
            m.w32(TEMP_B, c);
            const h = div(m.i32(p + 0xba8), 2);
            if (!(c > h)) { c = h; m.w32(TEMP_B, c); }
            let a = (0x32 - c) | 0;
            esi = a > 1 ? a : 1;
            a = div((0xc8 - A.pressureField(m, p, 0x8b0, false)) | 0, esi);
            const k = a < 1 ? 1 : a;
            a = div(i16(edi - 0x96), i16(k));
            esi = (F.i32(0x9c) - a) | 0;
            if (!(i16(esi) > 0x5a)) esi = 0x5a;
          } else {
            esi = F.i32(0x9c);
            if (edi < Math.imul(Mv.randBa8(m, p), 5)) esi = (esi + 0x64) | 0;
          }
          m.w32(TEMP_A, Mv.randBa8(m, p));
          m.w32(TEMP_B, A.roll(m, ebx, 0xb94, 2));
          {
            const pq = A.pressureField(m, ebx, 0x8b0, false);
            ebx = (Math.imul(m.i32(TEMP_B), m.i32(TEMP_A)) - pq) | 0;
            ebx = (ebx - A.pressureField(m, p, 0x8b0, false) + 0xc8) | 0;
          }
          if (edi < ebx) {
            if (!(i16(esi) > 0xfa)) esi = 0xfa;
          } else if (A.toGoal(m, F.u32(0x18), false) < Math.imul(m.i32(p + 0xba8), 10) && !(i16(esi) > 0xb4)) esi = 0xb4;
          if (m.i32(p + 0x988) < ((m.i32(mt() + 0xb0) - 8) | 0)) {
            const r = Mv.randBa8(m, p);
            const d = (((m.u16(mt() + 0xb0) - m.u16(p + 0x988)) & 0xffff) - 8) | 0;
            esi = (esi + Math.imul(r, d)) | 0;
          }
          {
            const a = (m.u16(p + 0xba8) + 0xb4) & 0xffff;
            if (!(i16(esi) < i16(a))) esi = a;
          }
          {
            const q = F.u32(0x18);
            F.w8(0x93, A.canSee(m, p, m.i32(q + 0x48), m.i32(q + 0x4c), 0));
          }
          if (edi < 0x12c) {
            let a = null;
            if (F.u8(0x93)) a = (0xfa - div(edi, 10)) | 0;
            else {
              ebx = m.i32(p + 0xc54);
              if (ebx > 0xf) a = div(Math.imul((0xfa - div(edi, 10)) | 0, ebx), 20);
            }
            if (a !== null) {
              esi = i16(esi);
              if (!(esi > a)) esi = a;
            }
          }
          {
            const r = Mv.randBa8(m, p);
            m.w32(TEMP_B, r);
            if (r !== 0) {
              if (P.reachLanding(m, p, 0xffffffff, 0, 0, 0x3c) && edi < 0xc8) {
                const a = Math.imul((Math.imul(m.i32(TEMP_B), 5) + 0x2d) | 0, 2);
                const c = a > 0xfa ? 0xfa : a;
                esi = i16(esi);
                if (!(esi > c)) esi = a > 0xfa ? 0xfa : a;
              } else if (!(i16(esi) > 0x5a)) esi = 0x5a;
            }
          }
          {
            const c = Math.imul(Math.imul((m.i32(p + 0xba8) + 2) | 0, (0x320 - edi) | 0), 10);
            let lim = div(c, edi > 0xa ? edi : 0xa);
            if (lim < 0x5a) lim = 0x5a;
            esi = i16(esi);
            if (!(esi < lim)) esi = lim;
          }
          edi = F.u32(0x18);
          if (F.u8(0x8a) !== 0 && A.farBox(m, edi, m.i32(edi + 0x48), m.i32(edi + 0x4c), 0xb4, 0xdc)) {
            const bq = A.toGoal(m, edi, false);
            if (bq < A.toGoal(m, p, false) && !(i16(esi) > 0xc8)) esi = 0xc8;
          }
          ebx = F.i32(0x94);
          if ((m.u8(edi + 0x882) & 1) && ebx !== 0) {
            esi = i16(esi);
            const a = (ebx + 0xb4) | 0;
            if (!(esi > a)) esi = a;
          }
          if (!A.facing(m, p, m.i32(edi + 0x48), m.i32(edi + 0x4c), esi >>> 0, 0)) { at = 0x919eda; continue; }
          {
            const y = (m.i32(edi + 0x4c) + (m.u8(p + 0x5b) ? 0x64 : -0x64)) | 0;
            if (A.canSee(m, p, m.i32(edi + 0x48), y, 0)) F.w8(0x78, 1);
            else {
              F.w8(0x78, 0);
              if (F.u8(0x93)) F.w8(0x78, 1);
            }
          }
          // 4.1.5 (0xdf): at a restart (queryC00), a wide receiver only on
          // the team's set-piece orders
          if (ver() >= 0xdf && Q.queryC00(m, mt()) && ebx !== 0 && (A.flag882Any(m, edi, 6) & 0xffff)) {
            if (m.u8(m.u32(m.u32(p + 0x6c) + 0x444) + 0x878) & 3) {
              if ((m.u32(p + 0xc6c) & 0x8000) === 0) { at = 0x919eda; continue; }
            } else {
              const sum = () => (m.i32(edi + 0xbbc) + m.i32(edi + 0xba8)) | 0;
              if (!(A.instruction(m, edi, 4, 2) && sum() > 0x28)) {
                if (!A.instruction(m, edi, 2, 1)) { at = 0x919eda; continue; }
                if (!(sum() > 0x3c)) { at = 0x919eda; continue; }
              }
            }
          }
          at = 0x915963; continue;
        }
        case 0x919eda: {
          lab(0x919eda);
          eax = (F.u32(0xd4) + 4) >>> 0;
          at = 0x91544b; continue;
        }
        case 0x919ee9: {
          lab(0x919ee9);
          m.w32(out + 0x34, F.i32(0x98));
          return m.i32(out + 0x30) > 0 ? 1 : 0;
        }
        case 0x915963: {
          lab(0x915963);
          // a ball into the path of a forward on the opponents' line (0x68)
          if (m.u8(p + 0xb28) !== 0) { at = 0x915d0b; continue; }
          if (!(QC.hasFlag60(m, F.u32(0x18)) & 0xffff)) { at = 0x915d0b; continue; }
          if (m.u8(p + 0x8af) !== 0) { at = 0x915d0b; continue; }
          {
            let d = (m.i32(F.u32(0x18) + 0x4c) - m.i32(m.u32(p + 0x70) + 0x578)) | 0;
            m.w32(DEBUG, d);
            if (!(d > 0)) d = -d | 0;
            if (!(d < 0x64)) { at = 0x915d0b; continue; }
            d = (m.i32(F.u32(0x18) + 0x4c) - m.i32(p + 0x4c)) | 0;
            m.w32(DEBUG, d);
            if (!(d > 0)) d = -d | 0;
            if (d < 0xfa) { at = 0x915d0b; continue; }
          }
          m.w32(TEMP_B, 0xf);
          if (A.instruction(m, p, 4, 2)) m.w32(TEMP_B, 0x12);
          else if (A.instruction(m, p, 8, 4)) m.w32(TEMP_B, 0xa);
          else if (A.instruction(m, p, 0x10, 8)) m.w32(TEMP_B, 5);
          {
            let t = (m.i32(TEMP_B) - R.randLogged(m, p, 5)) | 0;
            m.w32(TEMP_B, t);
            if (F.u8(0x12) !== 0) { t = (t - 0xa) | 0; m.w32(TEMP_B, t); }
            m.w32(TEMP_B, (m.i32(TEMP_B) + A.roll(m, p, 0xbbc, 2)) | 0);
            m.w32(TEMP_B, (m.i32(TEMP_B) + Mv.randBa8(m, p)) | 0);
            esi = F.u32(0x18);
            const st = m.u32(esi + 0xc60);
            const r = R.randLogged(m, p, (m.u8(st + 0x38) - m.u8(st + 0x39) - 5) | 0);
            m.w32(TEMP_B, (m.i32(TEMP_B) + r) | 0);
            if (!(m.i32(esi + 0xbb0) > m.i32(TEMP_B))) { at = 0x915d0b; continue; }
          }
          if (S.offsideLine(m, p, m.u32(p + 0x6c)) > F.i32(0xb0)) { at = 0x915d0b; continue; }
          F.w32(0x40, 0x14);
          F.w32(0x38, m.i32(esi + 0x48));
          F.w32(0x3c, m.i32(esi + 0x4c));
          F.w32(0x44, Mv.distanceTo(m, p, F.i32(0x38), F.i32(0x3c), 1));
          F.w32(0x54, R.randRangeLogged(m, p, 7, 0xf));
          F.w32(0x58, Mv.randRangeHundredths(m, p, 0x15e, 0x1c2));
          F.w32(0x68, esi);
          F.w8(0x60, 0);
          F.w32(0x34, 0x68);
          m.w32(TEMP_A, R.randRangeLogged(m, p, -4, 4));
          F.w32(0x5c, (div(A.roll(m, p, 0xbd0, 2), 4) + m.i32(TEMP_A)) | 0);
          F.w32(0x64, 0);
          F.w8(0x13, A.canSee(fm, p, F.i32(0x38), F.i32(0x3c), FBASE + 0x1f));
          if (F.u8(0x1f)) F.w32(0x5c, -F.i32(0x5c) | 0);
          eax = PR.pathRisk(fm, mt(), FBASE + 0x34, p, 8);
          F.w32(0x6c, eax);
          if (eax > F.i32(0xa0) && (eax > 0xa || F.u8(0x12) === 0)) { at = 0x915d0b; continue; }
          esi = F.u32(0x18);
          {
            const v = m.i32(esi + 0xbb0);
            ebx = (Math.imul(v, v) - Math.imul(eax, eax)) | 0;
          }
          if (F.u8(0x13) === 0) ebx = div(Math.imul(m.i32(p + 0xc54), ebx), 20);
          if (F.u8(0x12) !== 0) {
            if (!(ebx > 0x1f4)) ebx = 0x1f4;
          } else if (A.roll(m, p, 0xbf4, 2)) {
            if (A.instruction(m, p, 4, 2)) {
              const v = m.i32(esi + 0xbb0);
              if (!(ebx < v)) ebx = v;
            } else if (A.instruction(m, p, 8, 4)) ebx = (ebx + 0xc8) | 0;
            else if (A.instruction(m, p, 0x10, 8)) ebx = (ebx + 1000) | 0;
            if (P.besidePost(m, esi, m.i32(esi + 0x48), 1)) {
              if (m.u8(p + 0xc78) & 0x60) ebx = (ebx + 0x1f4) | 0;
            } else if (P.besidePost(m, esi, m.i32(esi + 0x48), 0)) {
              if (m.u8(p + 0xc78) & 0xa0) ebx = (ebx + 0x1f4) | 0;
            } else if (m.u32(p + 0xc78) & 0x100) ebx = (ebx + 0x1f4) | 0;
          } else if (!(ebx < 0x64)) ebx = 0x64;
        }
        // falls through
        case 0x915ca9: {
          lab(0x915ca9);
          if (A.pressureField(m, p, 0x8b0, false) > 0x1e && !(ebx > 0xa)) ebx = 0xa;
          {
            const k = F.i32(0x6c);
            if (k > F.i32(0xa0)) {
              const c = (0xb - k) | 0;
              if (!(ebx < c)) ebx = c;
            }
          }
          if (ebx > F.i32(0x84)) {
            F.w32(0x98, F.i32(0x18));
            copyOut(m, F, out);
            edi = out;
            F.w32(0x84, ebx);
            m.w32(out + 0x30, ebx);
          }
          at = 0x915d0b; continue;
        }
        case 0x915d0b: {
          lab(0x915d0b);
          // the receiver's value (F+0x14): his room, his position, the orders
          F.w8(0x7a, 0);
          F.w8(0x83, 0);
          F.w32(0x14, F.u8(0x12) ? 1000 : 0);
          if ((m.u8(p + 0x882) & 1) && A.shortOf84(m, p, m.i32(p + 0x4c)) && P.notInOwnEndBox(m, p) &&
              A.toGoal(m, p, true) > 0xc8) F.w32(0x14, (F.i32(0x14) - 4000) | 0);
          ebx = F.u32(0x18);
          F.w32(0xc4, -100);
          F.w8(0x26, A.farBox(m, ebx, m.i32(ebx + 0x48), m.i32(ebx + 0x4c), 0xb4, 0xdc) ? 1 : 0);
          if (F.u8(0x26)) F.w8(0x13, 1);
          else {
            const r = A.nearFarEnd(m, ebx, m.i32(ebx + 0x4c), 300);
            F.w8(0x13, 0);
            if (r) F.w8(0x13, 1);
          }
          {
            const k = Math.imul(m.i16(ebx + 0x50), 0x3c);
            const y = (m.i32((0xdbf124 + k) >>> 0) + m.i32(ebx + 0x4c)) | 0;
            const x = (m.i32((0xdbf120 + k) >>> 0) + m.i32(ebx + 0x48)) | 0;
            F.w8(0x89, G.inAttackedBox(m, ebx, x, y));
          }
          if (F.u8(0x89)) F.w8(0x2f, 1);
          else {
            const r = A.nearOwnEnd(m, ebx, m.i32(ebx + 0x4c), 300);
            F.w8(0x2f, 0);
            if (r) F.w8(0x2f, 1);
          }
          if (F.u8(0x26) || F.u8(0x13)) F.w8(0x79, 1);
          else {
            const r = A.nearFarEnd(m, ebx, m.i32(ebx + 0x4c), 0x1c2);
            F.w8(0x79, 0);
            if (r) F.w8(0x79, 1);
          }
          // his room: the opponents' pressure on him (F+0x28)
          edi = A.pressureField(m, ebx, 0x8b0, false);
          F.w32(0x28, edi);
          if (F.u8(0x2f) === 0) {
            let s = i8(A.pressureField(m, ebx, 0x8b8, true));
            s = Math.imul(s, i8(A.pressureField(m, ebx, 0x8b8, true)));
            s = Math.imul(s, i8(A.pressureField(m, ebx, 0x8b8, true)));
            const a = (2 * s + 0xa) | 0;
            const c = (edi - 0x14) | 0;
            m.w32(TEMP_B, a);
            if ((c > a ? c : a) < edi) {
              F.w32(0x28, c > a ? c : a);
              edi = F.i32(0x28);
            }
          }
          if (F.u8(0x26) && !(A.toGoal(m, ebx, false) > 0x78)) {
            F.w32(0x28, div(edi, 2));
            edi = F.i32(0x28);
          } else {
            let d = (m.i32(ebx + 0x4c) - m.i32(m.u32(p + 0x70) + 0x578)) | 0;
            m.w32(DEBUG, d);
            if (!(d > 0)) d = -d | 0;
            if (d < 0x3c) {
              F.w32(0x28, div(edi, 2));
              edi = F.i32(0x28);
            } else if ((m.u8(ebx + 0x882) & 1) && !(edi > 2)) {
              F.w32(0x28, 2);
              edi = F.i32(0x28);
            }
          }
          if ((m.u8(p + 0x9c4) & 0xc0) && !(edi < 0x4b)) {
            F.w32(0x28, 0x4b);
            edi = F.i32(0x28);
          }
          if (F.u8(0x26)) {
            const bq = A.toGoal(m, ebx, false);
            if (bq < A.toGoal(m, p, false)) {
              esi = S.distanceToPerson(m, ebx, A.pressureField(m, ebx, 0x8b4, false) >>> 0, 1);
              if (!(esi < 0x14)) {
                const c = S.distanceToPerson(m, ebx, A.pressureField(m, ebx, 0x8b4, false) >>> 0, 1);
                F.w32(0x28, div(Math.imul(edi, 10), (c - 0xa) | 0));
                edi = F.i32(0x28);
              }
              if (edi < 0x14) F.w32(0x14, (F.i32(0x14) + 2 * Math.imul((0x32 - edi) | 0, esi)) | 0);
            }
          }
          F.w8(0x93, 0);
          {
            let go;
            if (m.u32(p + 0x99c) === ebx) go = true;
            else if (m.u8(p + 0x8a1) !== 0) go = false;
            else go = !!S.isMatch42410(m, ebx);
            if (go && m.i32(mt() + 0x118) !== 0x75 && (A.flag882Any(m, ebx, 6) & 0xffff)) {
              F.w32(0x14, (F.i32(0x14) - 0x7d0) | 0);
              F.w8(0x93, 1);
            }
          }
          if (F.u8(0x88)) {
            if ((P.besidePost(m, p, m.i32(p + 0x48), 1) && P.besidePost(m, ebx, m.i32(ebx + 0x48), 0)) ||
                (P.besidePost(m, p, m.i32(p + 0x48), 0) && P.besidePost(m, ebx, m.i32(ebx + 0x48), 1))) {
              F.w32(0x14, (F.i32(0x14) - 5000) | 0);
            }
          }
          if ((m.u8(p + 0x9c4) & 1) === 0) { at = 0x916521; continue; }
          {
            const k = m.i32(ebx + 0x8f4);
            if ((k === 0x194 || k === 0x195 || k === 0x1ad || k === 0x1ae || k === 0x1af || k === 0x1b0) &&
                m.i32(ebx + 0x34) < ((m.i32(mt() + 0xb0) + 2) | 0) && edi < 0x14 && Mv.randBa8(m, p)) {
              const a = (edi - 3) | 0;
              const c = a > 1 ? a : 1;
              let n;
              if (F.u8(0x26)) n = 5000;
              else if (F.u8(0x13)) n = 4000;
              else if (F.u8(0x79)) n = 3000;
              else n = F.u8(0x2f) ? 1000 : 2000;
              F.w32(0x14, (F.i32(0x14) + div(n, c)) | 0);
            }
          }
          {
            const f = m.u16(p + 0x886);
            const ahead = q => {
              // the receiver's lead: how far he is ahead (5 per unit) plus 4 x the gap
              let d = (m.i32(ebx + 0x48) - m.i32(p + 0x48)) | 0;
              m.w32(DEBUG, d);
              if (!(d > 0)) d = -d | 0;
              const fwd = m.u8(p + 0x5b) ? (m.i32(p + 0x4c) - m.i32(ebx + 0x4c)) | 0 : (m.i32(ebx + 0x4c) - m.i32(p + 0x4c)) | 0;
              const v = (Math.imul((fwd + q) | 0, 5) + Math.imul(d, 4)) | 0;
              if (!(v > 0)) return 0;
              d = (m.i32(ebx + 0x48) - m.i32(p + 0x48)) | 0;
              m.w32(DEBUG, d);
              if (!(d > 0)) d = -d | 0;
              return (Math.imul((fwd + q) | 0, 5) + Math.imul(d, 4)) | 0;
            };
            if (((f & 0x80) && (m.u8(ebx + 0x887) & 8)) || ((f & 0x800) && (m.u8(ebx + 0x886) & 0x80))) {
              F.w32(0x14, (F.i32(0x14) - ahead(0)) | 0);
            } else if (F.u8(0xa7) && A.toGoal(m, ebx, false) > 0xc8) {
              let d = (m.i32(p + 0x48) - m.i32(ebx + 0x48)) | 0;
              m.w32(DEBUG, d);
              if (!(d > 0)) d = -d | 0;
              if (d > 0x190) F.w32(0x14, (F.i32(0x14) - ahead(0x64)) | 0);
            }
          }
          edi = F.i32(0x30);
          {
            let doIt;
            if (A.flag882Any(m, ebx, 6) & 0xffff) doIt = true;
            else if ((m.u8(ebx + 0x882) & 1) === 0) { at = 0x916453; doIt = null; } else doIt = edi > 0x12c;
            if (doIt !== null) {
              if (doIt && (m.u8(p + 0x882) & 1) === 0 && F.u8(0x79) === 0) {
                ebx = (ebx & ~0xff) | m.u8(p + 0xb28);
                const bl = ebx & 0xff;
                if (!(bl && !(edi > 0x190))) {
                  const fresh = () => F.i32(0x28) !== 0 && F.u8(0x12) === 0 && bl === 0 &&
                    m.u8(m.u32(m.u32(p + 0x6c) + 0x444) + 0x880) === 0 &&
                    !(((m.i32(mt() + 0xb0) - m.i32(p + 0x988)) | 0) > 0x10);
                  let k;
                  if (A.instruction(m, p, 4, 2)) { esi = fresh() ? 0x5dc : 0x1f4; k = 0x19; } else if (A.instruction(m, p, 2, 1)) {
                    esi = fresh() ? 0x7d0 : 0x3e8; k = 0x23;
                  } else if (A.instruction(m, p, 8, 4)) { esi = fresh() ? 0xbb8 : 0x5dc; k = 0x2d; } else {
                    esi = fresh() ? 0xfa0 : 0x7d0; k = 0x37;
                  }
                  const c = Math.imul(A.closingDistance(m, p), k);
                  F.w32(0x14, (F.i32(0x14) + ((-esi - c) | 0)) | 0);
                }
              }
              ebx = F.u32(0x18);
            }
          }
        }
        // falls through
        case 0x916453: {
          lab(0x916453);
          if (edi < 0x12c) { at = 0x916592; continue; }
          {
            const fl = m.u8(p + 0x5b) !== 0;
            if (fl ? !(m.i32(p + 0x4c) < ((m.i32(ebx + 0x4c) - 0x64) | 0)) : !(m.i32(p + 0x4c) > ((m.i32(ebx + 0x4c) + 0x64) | 0))) {
              at = 0x916592; continue;
            }
          }
          if (A.instruction(m, p, 0x10, 8)) F.w32(0x14, (F.i32(0x14) + 0x7d0) | 0);
          else if (A.instruction(m, p, 8, 4)) F.w32(0x14, (F.i32(0x14) + 0x3e8) | 0);
          else if (A.instruction(m, p, 4, 2)) F.w32(0x14, (F.i32(0x14) - 0x3e8) | 0);
          if (F.u8(0x79) && F.u8(0x81) === 0 && ((QC.hasFlag60(m, ebx) & 0xffff) || F.u8(0x26))) {
            m.w32(TEMP_A, R.randLogged(m, p, 0x64));
            if (A.roll(m, ebx, 0xbb0, 2) > m.i32(TEMP_A)) {
              F.w32(0x14, (F.i32(0x14) + 1000) | 0);
              F.w8(0x7a, 1);
            }
          }
          at = 0x916521; continue;
        }
        case 0x916521: {
          lab(0x916521);
          edi = F.i32(0x14);
        }
        // falls through
        case 0x916525: {
          lab(0x916525);
          // offside: a receiver offside now is skipped, one about to be is marked down
          if (A.shortOf84(m, ebx, m.i32(ebx + 0x4c))) { at = 0x91688a; continue; }
          if (m.u32(p + 0x9c4) & 0x140) { at = 0x91688a; continue; }
          if (S.judgeOffside(fm, p, ebx >>> 0, FBASE + 0xc4, 0)) {
            if (m.u8(p + 0x5b) ? m.i32(ebx + 0x4c) > m.i32(p + 0x4c) : m.i32(ebx + 0x4c) < m.i32(p + 0x4c)) {
              at = 0x919eda; continue;
            }
            ebx = F.u32(0x18);
            at = 0x91688a; continue;
          }
          esi = F.i32(0xc4);
          if (!(esi > -0x3c)) { at = 0x91688a; continue; }
          if (m.u8(p + 0x5b) ? m.i32(ebx + 0x4c) > m.i32(p + 0x4c) : m.i32(ebx + 0x4c) < m.i32(p + 0x4c)) {
            let v;
            if (m.u8(p + 0x9c0) !== 0) v = 0x186a0;
            else if (m.u8(p + 0x9c1) !== 0) {
              v = (0xbb8 - Math.imul(esi, esi)) | 0;
              if (!(v > 0)) v = 0;
            } else if (m.u32(p + 0xc6c) & 0x200) v = 0;
            else {
              m.w32(TEMP_A, R.randLogged(m, p, Math.imul(m.i32(p + 0xba0), m.i32(p + 0xba8))));
              const r = R.randLogged(m, p, Math.imul(m.i32(p + 0xbf4), m.i32(p + 0xb90)));
              esi = F.i32(0xc4);
              if (m.i32(TEMP_A) > r) v = 0;
              else {
                let c;
                if (esi < 0 && F.i32(0x28) < (-div(esi, 2) | 0)) {
                  const t = (esi + 0x3c) | 0;
                  c = div(Math.imul(t, t), 0x3c);
                } else c = (esi + 0x3c) | 0;
                v = Math.imul(Math.imul(c, c), c);
              }
            }
            if (m.u8(p + 0x9c1) === 0) {
              const lim = (0x9c4 - Math.imul(esi, esi)) | 0;
              if (lim < v) v = lim;
              if (!(v > 0)) v = 0;
            }
            edi = (edi - v) | 0;
          }
          if (F.u8(0x82) === 0 && F.u8(0x26) !== 0) edi = (edi + 0x9c4) | 0;
          at = 0x91688a; continue;
        }
        case 0x916592: {
          lab(0x916592);
          if (F.u8(0x13) || F.u8(0x2f) || edi > 0xc8) { at = 0x916521; continue; }
          if (!A.shortOf84(m, p, m.i32(p + 0x4c))) {
            if (A.instruction(m, p, 0x10, 8)) F.w32(0x14, (F.i32(0x14) - 0x7d0) | 0);
            else if (A.instruction(m, p, 8, 4)) F.w32(0x14, (F.i32(0x14) - 1000) | 0);
            else if (A.instruction(m, p, 4, 2)) F.w32(0x14, (F.i32(0x14) + 1000) | 0);
          }
          {
            const team = m.u32(p + 0x6c);
            if (m.u8(m.u32(team + 0x444) + 0x890) === 0 && m.u8(team + 0x570) === 0) { at = 0x916521; continue; }
          }
          {
            let d = (m.i32(ebx + 0x4c) - m.i32(m.u32(p + 0x70) + 0x578)) | 0;
            m.w32(DEBUG, d);
            if (!(d > 0)) d = -d | 0;
            if (d < 0x3c) { at = 0x916521; continue; }
          }
          if (m.i32(ebx + 0x54) > 0x64) {
            const x = m.i32(p + 0x80);
            const h = Mv.headingTo(m, ebx, x, Mv.endYFlipped(m, p));
            const hd = B.headingDifference(m, m.u16(ebx + 0x58), h);
            if (i16(hd) < 0x3c && F.i32(0x28) < 0x1e) {
              const fl = m.u8(p + 0x5b) !== 0;
              if (fl ? m.i32(p + 0x4c) < ((m.i32(ebx + 0x4c) + 0x96) | 0) : m.i32(p + 0x4c) > ((m.i32(ebx + 0x4c) - 0x96) | 0)) {
                const k = m.i32(ebx + 0x8f4);
                if (k === 0x194 || k === 0x195 || k === 0x1ad || k === 0x1ae || k === 0x1af || k === 0x1b0) {
                  at = 0x916521; continue;
                }
                edi = (F.i32(0x14) - 0x1f4) | 0;
                at = 0x916525; continue;
              }
            }
          }
          edi = (F.i32(0x14) - 0x5dc) | 0;
          if (m.u8(p + 0x5b) ? m.i32(p + 0x4c) > m.i32(ebx + 0x4c) : m.i32(p + 0x4c) < m.i32(ebx + 0x4c)) edi = (edi - 0x5dc) | 0;
          at = 0x916525; continue;
        }
        case 0x91688a: {
          lab(0x91688a);
          // a set piece (restart kinds 1 / 9) with routines (+0x9c4 & 0x1c0)
          {
            const k = m.i32(mt() + 0x5ec4);
            if ((k === 1 || k === 9) && (m.u32(p + 0x9c4) & 0x1c0)) {
              const f = m.u32(p + 0x9c4);
              if (m.i32(ebx + 0x8f4) === 0x450) edi = (edi + 0x1388) | 0;
              if (f & 0xc0) {
                const wide = A.wideAttacking(m, p, m.i32(p + 0x48));
                const c80 = m.u32(p + 0xc80);
                F.w32(0xac, m.u32(p + 0xc84));
                let kind;
                if (wide) kind = (c80 & 2) ? 'mark' : (c80 & 4) ? 'far' : (c80 & 8) ? 'near' : ((c80 & 0x10) ? 'box' : null);
                else kind = (c80 & 0x80) ? 'mark' : (c80 & 0x100) ? 'far' : (c80 & 0x200) ? 'near' : ((c80 & 0x400) ? 'box' : null);
                if (kind === 'mark') {
                  if (m.u32(ebx + 0xc74) & 8) { edi = (edi + 0x1d4c) | 0; F.w8(0x83, 1); } else if (m.i32(ebx + 0x64) < 0xc8) {
                    F.w8(0x83, 1);
                    edi = (edi + 0x1388) | 0;
                  } else edi = (edi - 0x1d4c) | 0;
                } else if (kind === 'far' || kind === 'near') {
                  const y = Mv.endYFlipped(m, p);
                  const x = kind === 'far' ? Mv.goalSideFar(m, p) : Mv.goalSideNear(m, p);
                  const d = Mv.distanceTo(m, ebx, x, y, 1);
                  if (!(d > 0x3c)) edi = (edi + ((0x1388 - div(Math.imul(d, 0x1f4), 10)) | 0)) | 0;
                } else if (kind === 'box') {
                  if (A.nearFarEnd(m, ebx, m.i32(ebx + 0x4c), 300) && !P.notInOwnEndBox(m, ebx) &&
                      !A.farBox(m, ebx, m.i32(ebx + 0x48), m.i32(ebx + 0x4c), 0xb4, 0xdc)) edi = (edi + 0x1388) | 0;
                }
              }
            }
          }
          at = 0x916a0e; continue;
        }
        case 0x916a0e: {
          lab(0x916a0e);
          // his room (F+0x28) and the marking around him
          esi = (edi + Math.imul((0x19 - F.i32(0x28)) | 0, 40)) | 0;
          let adj = null;
          if (F.i32(0x28) !== 0 && F.i32(0x94) !== 0) {
            let tight;
            if ((m.u8(p + 0x882) & 1) && A.nearOwnEnd(m, ebx, m.i32(ebx + 0x4c), 0x1c2)) tight = true;
            else tight = !!S.ownBox(m, ebx, m.i32(ebx + 0x48), m.i32(ebx + 0x4c)) && (m.u8(ebx + 0x882) & 1) === 0;
            if (tight) {
              let a = Math.imul(Math.imul(F.i32(0x28), F.i32(0x28)), 0x32);
              if (a < 1000) a = 1000;
              ebx = F.i32(0x28);
              esi = (esi - a) | 0;
              adj = true;
            }
          }
          if (!adj) {
            let far = false;
            if (F.u8(0x82) !== 0) {
              edi = A.toGoal(m, p, false);
              if (!(edi > 0xb4) && edi < div(Math.imul(A.toGoal(m, F.u32(0x18), false), 2), 3)) far = true;
              else if (edi < 0xfa && m.i32(F.u32(0x18) + 0x64) > 0xc8 && F.u8(0x13) === 0) far = true;
            }
            ebx = F.i32(0x28);
            if (far) esi = (esi - 0x7d0) | 0;
            else if (ebx < 0x14) {
              const t = (0x14 - ebx) | 0;
              const c = Math.imul(Math.imul(t, t), t);
              esi = (esi + (F.u8(0x13) && F.u8(0x82) === 0 ? div(c, 5) : div(c, 20))) | 0;
            }
          }
          edi = F.i32(0x30);
          if ((m.u8(p + 0x882) & 1) && edi < 0xc8) {
            const y = m.i32(A.pressureField(m, p, 0x8b4, false) + 0x4c);
            const x = m.i32(A.pressureField(m, p, 0x8b4, false) + 0x48);
            if (Mv.distanceTo(m, F.u32(0x18), x, y, 1) < 0x64 && F.i32(0x94) !== 0) { at = 0x919eda; continue; }
          }
          {
            const q = F.u32(0x18);
            const dl = F.u8(0x81);
            if ((m.u8(q + 0x882) & 1) && F.u8(0x12) === 0) {
              // a receiver up front
              let sub = false;
              if (edi < 0x64) {
                esi = (esi + Math.imul((Math.imul(edi, 5) - 0x36b) | 0, 4)) | 0;
                if (!F.u8(0x89)) sub = true;
              } else {
                const d = (m.i32(mt() + 0xb0) - m.i32(p + 0x988)) | 0;
                const c = Math.imul(d > 0x1e ? d : 0x1e, 10);
                if (edi > c) {
                  esi = (esi + Math.imul((c - edi) | 0, 0x19)) | 0;
                  if (d > 0x10 || A.pressureField(m, p, 0x8b0, false) > 0x32) {
                    const d2 = (m.i32(mt() + 0xb0) - m.i32(p + 0x988)) | 0;
                    const a = div(F.i32(0x84), 2), e = Math.imul(d2, 0x64);
                    const lim = a < e ? a : e;
                    if (!(esi > lim)) { esi = lim; F.w32(0x14, esi); }
                  }
                } else if (dl) sub = true;
              }
              if (sub) esi = (esi - 0x5dc) | 0;
              {
                let a = m.i32(p + 0x9bc);
                if (a < 0 && F.i32(0x94) !== 0) {
                  a = Math.imul(a, 2);
                  if (a < -0x2ee) a = -0x2ee;
                  esi = (esi + a) | 0;
                }
              }
              esi = (esi + Math.imul(Math.imul(div(ebx, -10), m.i32(p + 0xb90)), 0x64)) | 0;
              F.w32(0x14, esi);
              if (edi > 0x1c2) { esi = (esi + Math.imul((0x1c2 - edi) | 0, 5)) | 0; F.w32(0x14, esi); }
            } else if (F.u8(0x89)) {
              if (dl) esi = (esi + Math.imul(ebx, -0xfa)) | 0;
              let a = m.i32(p + 0x9bc);
              if (a < 0 && F.i32(0x94) !== 0) {
                a = Math.imul(a, 3);
                if (!(a > -1000)) a = -1000;
                esi = (esi + a) | 0;
              }
              esi = (esi + div(Math.imul((Math.imul(m.i32(p + 0xb90), 32) + 0xc8) | 0, ebx), -100)) | 0;
              F.w32(0x14, esi);
              if (edi > 0xfa) { esi = (esi + Math.imul((0xfa - edi) | 0, 10)) | 0; F.w32(0x14, esi); }
            } else if (F.u8(0x2f) && (m.u32(p + 0x9c4) & 0x100) === 0) {
              if (dl && edi < 0x64) esi = (esi - 1000) | 0;
              let a = m.i32(p + 0x9bc);
              if (a < 0 && F.i32(0x94) !== 0) {
                a = Math.imul(a, 2);
                if (a < -1000) a = -1000;
                esi = (esi + a) | 0;
              }
              esi = (esi + div(Math.imul((Math.imul(m.i32(p + 0xb90), 32) + 0x64) | 0, ebx), -10)) | 0;
              F.w32(0x14, esi);
              if (edi > 0xfa) { esi = (esi + Math.imul((0xfa - edi) | 0, 5)) | 0; F.w32(0x14, esi); }
            } else {
              esi = (esi + div(m.i32(p + 0x9bc), 2)) | 0;
              F.w32(0x14, esi);
            }
          }
          // a run past the full back on the side the orders favour (F+0x7b)
          if (m.u8(p + 0x9c4) & 0x40) { F.w8(0x7b, F.u8(0x26)); at = 0x916f4c; continue; }
          if (F.u8(0x8a) === 0 || F.u8(0x26) === 0) { F.w8(0x7b, 0); at = 0x916f4c; continue; }
          {
            const tq = A.toGoal(m, F.u32(0x18), false);
            if (!(tq < A.toGoal(m, p, false))) { F.w8(0x7b, 0); at = 0x916f4c; continue; }
          }
          F.w8(0x7b, 1);
          if (!A.roll(m, p, 0xbf4, 2)) { at = 0x916f4c; continue; }
          {
            F.w32(0xac, m.u32(p + 0xc6c));
            const c68 = m.u32(p + 0xc68);
            const q = F.u32(0x18);
            let add = false;
            if (c68 & 0x20000000) add = false;
            else if (c68 & 0xa0000000) {
              const x = m.i32(p + 0x80);
              if (m.i32(p + 0x48) < x) add = m.i32(q + 0x48) > ((x + 0x14) | 0);
              else add = m.i32(q + 0x48) < ((x - 0x14) | 0);
            } else if (c68 & 0x60000000) {
              const x = m.i32(p + 0x80);
              if (m.i32(p + 0x48) < x) add = m.i32(q + 0x48) < ((x - 0x14) | 0);
              else add = m.i32(q + 0x48) > ((x + 0x14) | 0);
            } else if (S.instruction20Wide(m, p)) {
              let d = (m.i32(q + 0x48) - m.i32(p + 0x80)) | 0;
              m.w32(DEBUG, d);
              if (!(d > 0)) d = -d | 0;
              add = !(d > 0x14);
            }
            if (add) esi = (esi + 1000) | 0;
          }
          {
            const q = F.u32(0x18);
            const t = A.toGoal(m, q, false);
            const c68 = m.u32(p + 0xc68);
            esi = (esi + Math.imul((0xfa - t) | 0, 20)) | 0;
            F.w32(0x14, esi);
            if (c68 & 0x2000000) {
              esi = (esi + Math.imul((0xfa - A.toGoal(m, q, false)) | 0, 20)) | 0;
              F.w32(0x14, esi);
            }
          }
        }
        // falls through
        case 0x916f4c: {
          lab(0x916f4c);
          // a ball back towards his own goal (behind the passer)
          const q = edi = F.u32(0x18);
          let go = true;
          if (m.u8(p + 0xb28) !== 0) {
            let d = (m.i32(p + 0x4c) - m.i32(q + 0x4c)) | 0;
            m.w32(DEBUG, d);
            if (!(d > 0)) d = -d | 0;
            if (!(d > 0x12c)) go = false;
          }
          if (go) {
            const f7b = F.u8(0x7b);
            let num = null;
            if (m.u8(p + 0x5b)) {
              if (f7b) {
                if (F.u8(0x13) === 0) {
                  const a = (m.i32(p + 0x4c) - m.i32(q + 0x4c)) | 0;
                  const c = (ebx + 3) | 0;
                  const v = Math.imul(c, a > 0x64 ? a : 0x64);
                  esi = (esi - (v > 1000 ? v : 1000)) | 0;
                  F.w32(0x14, esi);
                }
              } else if (m.i32(p + 0x4c) > m.i32(q + 0x4c)) {
                let a = (m.i32(p + 0x4c) - m.i32(q + 0x4c)) | 0;
                m.w32(DEBUG, a);
                if (!(a > 0)) a = -a | 0;
                let v;
                if (div(a, 10) < ebx) {
                  a = (m.i32(p + 0x4c) - m.i32(q + 0x4c)) | 0;
                  m.w32(DEBUG, a);
                  if (!(a > 0)) a = -a | 0;
                  v = div(a, 10);
                } else v = ebx;
                const d = (m.i32(p + 0x4c) - m.i32(q + 0x4c)) | 0;
                num = Math.imul(Math.imul((v + 3) | 0, d), d);
              }
            } else if (f7b) {
              if (F.u8(0x13) === 0) {
                const a = (m.i32(q + 0x4c) - m.i32(p + 0x4c)) | 0;
                const v = Math.imul(a > 0x64 ? a : 0x64, ebx);
                esi = (esi - (v > 1000 ? v : 1000)) | 0;
                F.w32(0x14, esi);
              }
            } else if (m.i32(p + 0x4c) < m.i32(q + 0x4c)) {
              const d = (m.i32(p + 0x4c) - m.i32(q + 0x4c)) | 0;
              num = Math.imul(Math.imul(d, d), ebx);
            }
            if (num !== null) {
              esi = (esi - div(num, F.u8(0x12) ? 1500 : 500)) | 0;
              F.w32(0x14, esi);
            }
          }
          // the box and the wings, by the passer's instincts (F+0x81 / +0x8b)
          if (F.u8(0x81) && (m.u8(p + 0x882) & 1) === 0) {
            if (F.u8(0x2f) === 0) { esi = (esi + Math.imul((0x1f4 - ebx) | 0, 2)) | 0; F.w32(0x14, esi); } else if (F.u8(0x89)) {
              esi = (esi + Math.imul(-Math.imul(Math.imul(m.i32(p + 0xb90), ebx), ebx) | 0, 2)) | 0;
              F.w32(0x14, esi);
            }
          } else if (F.u8(0x8b)) {
            if (F.u8(0x2f) === 0) { esi = (esi + ((0x1f4 - ebx) | 0)) | 0; F.w32(0x14, esi); } else if ((m.u8(p + 0x882) & 1) && ebx > 0x64) {
              esi = (esi - 0x7d0) | 0;
              F.w32(0x14, esi);
            } else if (F.u8(0x89)) {
              esi = (esi - Math.imul(Math.imul(m.i32(p + 0xb90), ebx), ebx)) | 0;
              F.w32(0x14, esi);
            }
          }
          {
            let r = null; // null: no change; true: -1000 unless F+0x79
            if (F.u8(0x82)) {
              if (F.u8(0x13) === 0) { esi = (esi - 0xbb8) | 0; F.w32(0x14, esi); } else if (F.u8(0x26) === 0) {
                if (!P.notInOwnEndBox(m, q)) { esi = (esi - 1000) | 0; F.w32(0x14, esi); }
              }
            } else if (F.u8(0x8a) && F.u8(0x79) === 0) { esi = (esi - 0xbb8) | 0; F.w32(0x14, esi); } else if (F.u8(0x88)) {
              if (F.u8(0x13) === 0 && m.i32(q + 0x64) > 0xc8) {
                esi = (esi + Math.imul((i8(A.pressureField(m, p, 0x8b9, true)) - 3) | 0, 1000)) | 0;
                F.w32(0x14, esi);
              } else r = true;
            }
            if (r && F.u8(0x79) === 0) { esi = (esi - 1000) | 0; F.w32(0x14, esi); }
          }
          if (m.u8(p + 0x9c0) && F.u8(0x13) === 0) { esi = (esi - 0xbb8) | 0; F.w32(0x14, esi); }
          edi = 0xca;
          if (m.u16(mt() + 6) < 0xca && !(A.flag882Any(m, q, 6) & 0xffff) && (m.u8(q + 0x882) & 1) === 0 && esi > 0) {
            const c = div(Math.imul(Math.imul(m.i32(q + 0xbbc), m.i32(q + 0xba8)), F.i32(0x94)), 5);
            let a = Math.imul((0x4b - ebx) | 0, 40);
            if (a > 0x7d0) a = 0x7d0;
            esi = (esi + (a < c ? a : c)) | 0;
            F.w32(0x14, esi);
          }
          if (F.u8(0xa7) === 0 && F.u8(0x79) === 0 && F.i32(0x30) < 0x12c && A.pressureField(m, p, 0x8b0, false) === 0 &&
              !(A.flagWithLine(m, q, 0x882, 0x38) & 0xffff)) {
            let go = true;
            if (A.instruction(m, p, 4, 2)) {
              const team = m.u32(p + 0x6c);
              if (m.u8(m.u32(team + 0x444) + 0x890) === 0 && m.u8(team + 0x570) === 0) go = false;
            }
            if (go) {
              const s = F.i32(0x14), a = (s - 0xbb8) | 0;
              if (!(s < (a > 0x64 ? a : 0x64))) {
                F.w32(0x14, a);
                if (!(a > 0x64)) F.w32(0x14, 0x64);
              }
            }
          }
          at = 0x91730b; continue;
        }
        case 0x91730b: {
          lab(0x91730b);
          // a runner who can get clear of his marker (F+0x27)
          ebx = F.i32(0x14);
          F.w8(0x27, 0);
          esi = F.u32(0x18);
          if (ebx > -5000 && m.u8(p + 0x9c0) === 0 && F.u8(0xbf) === 0) {
            let go = true;
            let a = (m.i32(p + 0x48) - m.i32(esi + 0x48)) | 0;
            m.w32(DEBUG, a);
            if (!(a > 0)) a = -a | 0;
            if (a > 0x1f4) {
              a = (m.i32(p + 0x4c) - m.i32(esi + 0x4c)) | 0;
              m.w32(DEBUG, a);
              if (!(a > 0)) a = -a | 0;
              if (a < 0xc8) go = false;
            }
            if (go) {
              m.w32(TEMP_A, R.randLogged(m, p, F.i32(0x28)));
              if (Mv.randBa8(m, p) > m.i32(TEMP_A)) {
                m.w32(TEMP_B, Math.imul(m.i32(esi + 0x348), 3));
                m.w32(TEMP_A, R.randLogged(m, p, 0xc8));
                if (A.roll(m, esi, 0x348, 0) > m.i32(TEMP_A)) {
                  m.w32(TEMP_B, (m.i32(TEMP_B) + div(Math.imul(m.i32(esi + 0x348), F.i32(0x30)), 100)) | 0);
                }
                if (JC.clearThrough(m, esi, m.i32(TEMP_B), 0, 1, 1)) {
                  ebx = (ebx + 5000) | 0;
                  F.w32(0x14, ebx);
                  F.w8(0x27, 1);
                }
              }
            }
          }
          if (!(A.flag882Any(m, esi, 6) & 0xffff) && (m.u8(esi + 0x882) & 1) === 0 &&
              (ebx > 0 || !(m.u16(mt() + 6) < (edi & 0xffff)))) {
            const c = div(Math.imul(Math.imul(m.i32(esi + 0xbbc), m.i32(esi + 0xba8)), F.i32(0x94)), 5);
            let a = Math.imul((0x4b - F.i32(0x28)) | 0, 40);
            if (a > 0x7d0) a = 0x7d0;
            ebx = (ebx + (a < c ? a : c)) | 0;
            F.w32(0x14, ebx);
          }
          if (m.u32(p + 0x9c4) & 0x100) {
            if ((A.flag882Any(m, esi, 6) & 0xffff) && F.u8(0x79) === 0) {
              edi = F.i32(0x28);
              ebx = (ebx + Math.imul(Math.imul(edi, edi), -10)) | 0;
              F.w32(0x14, ebx);
            } else edi = F.i32(0x28);
            if (m.i32(esi + 0x8f4) === 0x19b) { ebx = (ebx + 1000) | 0; F.w32(0x14, ebx); }
          } else edi = F.i32(0x28);
          // a long ball for a runner when time is short (F+0x14 above 3000 kept)
          {
            // the team (+0x6c) is read only once the player's own tests pass
            const team = () => m.u32(p + 0x6c);
            if (m.u8(p + 0x8ad) || !(ebx < 4000) || m.u8(p + 0x8af) || m.u8(m.u32(team() + 0x444) + 0x890) ||
                m.u8(team() + 0x570) || F.u8(0x12)) { at = 0x917649; continue; }
          }
          if (A.pressureField(m, p, 0x8b0, false) !== 0 && !(A.pressureField(m, p, 0x8b0, false) < edi)) { at = 0x917649; continue; }
          if ((A.flagWithLine(m, esi, 0x882, 0x38) & 0xffff) && edi < 0x1e && m.u8(p + 0xb28) === 0) { at = 0x917649; continue; }
          if (!(edi > 5) && !(ebx < 0x7d0) && m.u8(p + 0xb28) === 0) { at = 0x917649; continue; }
          if (!(ebx > 0)) { at = 0x917649; continue; }
          if (ebx > 0xbb8) { esi = (ebx - 0xbb8) | 0; ebx = 0xbb8; } else esi = 0;
          m.w32(TEMP_B, esi);
          {
            let c = null;
            const tb = () => m.i32(mt() + 0xb0), t9 = () => m.i32(p + 0x988);
            if (m.u8(p + 0xb28)) {
              const b0 = tb(), n = t9();
              if (((b0 - n) | 0) < 0x28) c = (n - b0 + 0x28) | 0;
            } else if (A.instruction(m, p, 4, 2)) {
              const d = (tb() - t9()) | 0;
              if (d < 0x10) c = (8 - div(d, 2)) | 0;
            } else if (A.instruction(m, p, 2, 1)) {
              const b0 = tb(), n = t9();
              if (((b0 - n) | 0) < 8) c = (n - b0 + 8) | 0;
            }
            if (c !== null) ebx = div(ebx, c);
          }
          ebx = (ebx + esi) | 0;
          F.w32(0x14, ebx);
          at = 0x917649; continue;
        }
        case 0x917649: {
          lab(0x917649);
          // a long pass to a runner in space, by the passer's vision (+0xc54)
          {
            let go = F.u8(0x78) === 0;
            if (go && A.restartPending(m, mt(), 1) && !(F.i32(0x30) > 0x12c)) go = false;
            if (go && F.u8(0x12) === 0 && A.pressureField(m, p, 0x8b0, false) < 0x32) {
              esi = (Math.imul(m.i8(p + 0x818), 4) + 0x3c) | 0;
              if (F.i32(0x30) > esi) {
                const b = (0x14 - m.i32(p + 0xc54)) | 0;
                const sq = Math.imul(b, b);
                ebx = (ebx + div(Math.imul(sq, (F.i32(0x30) - esi) | 0), -20)) | 0;
                F.w32(0x14, ebx);
              }
            }
          }
          esi = F.u32(0x18);
          if (ebx > 0) {
            let hit;
            if (P.besidePost(m, esi, m.i32(esi + 0x48), 1)) hit = m.u8(p + 0xc78) & 0x60;
            else if (P.besidePost(m, esi, m.i32(esi + 0x48), 0)) hit = m.u8(p + 0xc78) & 0xa0;
            else hit = m.u32(p + 0xc78) & 0x100;
            if (hit) {
              let a = div(ebx, 2);
              if (!(a < 0x1f4)) a = 0x1f4;
              ebx = (ebx + a) | 0;
              F.w32(0x14, ebx);
            }
          }
          // floors for a free man
          let tail = 0x91783d;
          {
            const f12 = F.u8(0x12);
            let skip = false;
            if (!f12 && F.u8(0x93)) {
              const lim = Math.imul(m.u8(p + 0xb28) ? 0xc : 0x12, 10);
              if (F.i32(0x44) < lim) skip = true;
            }
            if (!skip) {
              F.w8(0x93, 0);
              if (!f12) {
                edi = (A.toGoal(m, esi, false) - 0xc8) | 0;
                if (edi > A.toGoal(m, esi, true)) skip = true;
              }
            }
            if (skip) edi = F.i32(0x28);
            else {
              let full = true;
              if (F.u8(0x82) && F.u8(0x26) === 0) {
                edi = F.i32(0x28);
                if (edi !== 0) full = false;
              } else edi = F.i32(0x28);
              if (full) {
                let low = true;
                if (A.pressureField(m, p, 0x8b0, false) > edi) {
                  if (!(A.toGoal(m, esi, true) < 0x78) || (m.u8(esi + 0x882) & 1)) {
                    if (!(m.u16(mt() + 6) >= 0xdf && F.u8(0x78) === 0 && m.i32(p + 0xc54) < 0xa &&
                          (m.u8(esi + 0x882) & 1) && F.i32(0x94) !== 0)) {
                      if (!(ebx > 0x64)) { ebx = 0x64; F.w32(0x14, ebx); }
                      low = false;
                    }
                  }
                }
                if (low && F.i32(0x98) === 0 && edi < 0x14) {
                  if (m.u8(esi + 0x882) & 1) tail = 0x917846;
                  else {
                    const c = (0x1e - edi) | 0;
                    if (!(ebx > c)) { ebx = c; F.w32(0x14, ebx); }
                  }
                }
              }
            }
          }
          if (tail === 0x917846 || (m.u8(esi + 0x882) & 1)) {
            if ((F.u8(0x8b) || F.u8(0x12)) && edi < 5) {
              if (!(m.u16(mt() + 6) >= 0xdf && F.i32(0x94) !== 0 && F.u8(0x78) === 0 && !(m.i32(p + 0xc54) > 0xa))) {
                if (!(ebx > 0x64)) { ebx = 0x64; F.w32(0x14, ebx); }
              }
            }
          }
          // the best so far: raised to just above it when the passer is closed down
          {
            const r = m.u8(p + 0x8af) ? AT.rollHeading(m, p) : A.roll(m, p, 0xbbc, 2);
            m.w32(TEMP_A, r);
            let lift = false, chk = true;
            esi = F.i32(0x84);
            if (F.u8(0x12) && F.u8(0x93) === 0 && !(ebx < -0x5dc)) {
              if (!(ebx > esi) && r && F.i32(0x98) === 0) {
                if (JC.inAttackedBoxHere(m, p) && m.u8(p + 0x8af) && (m.u8(F.u32(0x18) + 0x882) & 1)) lift = false;
                else if (m.u16(mt() + 6) >= 0xdf && F.u8(0x78) === 0 && m.i32(p + 0xc54) < 0xa &&
                         (m.u8(F.u32(0x18) + 0x882) & 1) && F.i32(0x94) !== 0) lift = false;
                else lift = true;
              }
            }
            if (!lift) {
              if ((m.u32(p + 0x9c4) & 0x100) === 0 && A.pressureField(m, p, 0x8b0, false) > 0x1e &&
                  A.pressureField(m, p, 0x8b0, false) > edi && m.i32(TEMP_A) !== 0 && F.i32(0x98) === 0 &&
                  (m.u8(F.u32(0x18) + 0x882) & 1) === 0) lift = true;
            }
            if (lift) {
              const a = (esi + 0x64) | 0;
              if (!(ebx > a)) { ebx = a; F.w32(0x14, ebx); }
              chk = false;
            }
            if (chk && ebx < esi) { at = 0x919eda; continue; }
          }
          F.w32(0x20, ebx);
          esi = Mv.randBa8(m, p);
          m.w32(TEMP_A, esi);
          if (F.u8(0x83)) { at = 0x917aa4; continue; }
          if ((m.u32(p + 0x9c4) & 0x100) && F.u8(0x27) === 0) { at = 0x917aa4; continue; }
          if (m.u8(m.u32(p + 0x6c) + 0x570)) { at = 0x91816c; continue; }
          ebx = (ebx & ~0xff) | F.u8(0x79);
          if ((ebx & 0xff) && P.notInOwnEndBox(m, F.u32(0x18)) && esi !== 0) { at = 0x91816c; continue; }
          if (F.u8(0x89)) { at = 0x917aa4; continue; }
          {
            const n = A.nearOwnEnd(m, F.u32(0x18), m.i32(F.u32(0x18) + 0x4c), 0x1c2);
            edi = F.i32(0x94);
            if (n && (edi !== 0 || F.i32(0xdc) !== 0)) {
              if (A.pressureField(m, F.u32(0x18), 0x8b8, true) & 0xff) { at = 0x917aa4; continue; }
              if (F.i32(0x30) < 0xc8) { at = 0x917aa4; continue; }
              const x = m.i32(p + 0x80);
              if (!A.facing(m, p, x, Mv.endYFlipped(m, p), 0x4b, 0)) { at = 0x917aa4; continue; }
            }
          }
          if ((m.u8(p + 0x9c4) & 0x80) === 0 && !(edi > A.closingDistance(m, p))) { at = 0x917afb; continue; }
          esi = F.u32(0x18);
          if (P.notInOwnEndBox(m, esi)) { at = 0x917aff; continue; }
          if (ebx & 0xff) { at = 0x917aff; continue; }
          if (!(F.i32(0xc4) < -0x3c)) { at = 0x917aff; continue; }
          at = 0x917aa4; continue;
        }
        case 0x917aa4: {
          lab(0x917aa4);
          F.w8(0x60, 0);
        }
        // falls through
        case 0x917aa9: {
          lab(0x917aa9);
          // a pass to feet (F+0x60 = 0): the target is where he will be
          ebx = F.u32(0x18);
          const tab = k => m.i32((k + Math.imul(m.i16(ebx + 0x50), 0x3c)) >>> 0);
          if (F.u8(0x7b)) {
            if (A.roll(m, p, 0xbc0, 2)) {
              let y = div((m.i32(mt() + 0x6d4) + m.i32(ebx + 0x4c)) | 0, 2);
              F.w32(0xc8, y);
              const qy = m.i32(ebx + 0x4c);
              if (m.u8(p + 0x5b) ? !(y > qy) : !(y < qy)) { y = qy; F.w32(0xc8, y); }
              const t = tab(0xdbf120);
              const x = clampX((m.i32(ebx + 0x48) + t) | 0);
              F.w32(0x38, x);
              y = clampY((y + tab(0xdbf124)) | 0);
              F.w32(0x3c, y);
              ecx = Mv.distanceTo(m, p, x, y, 1);
            } else {
              const x = clampX((m.i32(ebx + 0x48) + tab(0xdbf120)) | 0);
              F.w32(0x38, x);
              const t = tab(0xdbf124);
              const y = clampY((t + m.i32(ebx + 0x4c)) | 0);
              F.w32(0x44, F.i32(0x30));
              F.w32(0x3c, y);
              ecx = Mv.distanceTo(m, p, x, y, 1);
            }
          } else if (A.roll(m, p, 0xbbc, 2)) {
            let y;
            if (R.randLogged(m, p, F.i32(0x28)) !== 0) {
              esi = div(F.i32(0x30), 5);
              const dx = B.spinDriftX(m, S.headingToPerson(m, p, ebx >>> 0), esi);
              F.w32(0x38, (m.i32(ebx + 0x48) - dx) | 0);
              const dy = B.spinDriftY(m, S.headingToPerson(m, p, ebx >>> 0), esi);
              y = (m.i32(ebx + 0x4c) - dy) | 0;
            } else {
              esi = div(div(Math.imul(F.i32(0x30), 8), 35), 10);
              if (Mv.randBa8(m, p) === 0) {
                const h = div(esi, 2);
                esi = (esi + R.randRangeLogged(m, p, (-1 - h) | 0, (h + 1) | 0)) | 0;
                if (esi < 0) esi = 0;
              }
              S.positionNoByte(fm, ebx, FBASE + 0xcc, FBASE + 0xc8, FBASE + 0xd0, FBASE + 0xe4, FBASE + 0xe0,
                (m.i32(mt() + 0xb0) + esi) | 0);
              const k = Math.imul(F.i16(0xd0), 0x3c);
              const x = (m.i32((0xdbf120 + k) >>> 0) + F.i32(0xcc)) | 0;
              if (x < 0xa) F.w32(0x38, 0xa);
              else {
                const lim = (m.i32(p + 0x7c) - 0xa) | 0;
                F.w32(0x38, x > lim ? lim : x);
              }
              y = clampY((m.i32((0xdbf124 + k) >>> 0) + F.i32(0xc8)) | 0);
            }
            F.w32(0x3c, y);
            ecx = Mv.distanceTo(m, p, F.i32(0x38), y, 1);
          } else {
            const qx = m.i32(ebx + 0x48);
            const x = (qx + tab(0xdbf120)) | 0;
            F.w32(0x38, x < 0xa ? 0xa : clampX(x));
            const t = tab(0xdbf124);
            const y = (t + m.i32(ebx + 0x4c)) | 0;
            F.w32(0x3c, y < 0xa ? 0xa : clampY(y));
            ecx = F.i32(0x30);
            F.w32(0x44, ecx);
            at = 0x918b0e; continue;
          }
          F.w32(0x44, ecx);
          if (m.u8(ebx + 0x882) & 1) {
            esi = F.i32(0x38);
            edi = m.i32(p + 0x80);
            const t = div(ecx, 3);
            if (esi > edi) {
              if (!(esi > ((t + edi) | 0))) { esi = (t + edi) | 0; F.w32(0x38, esi); }
            } else if (!(esi < ((edi - t) | 0))) { esi = (edi - t) | 0; F.w32(0x38, esi); }
            ecx = Mv.distanceTo(m, p, esi, F.i32(0x3c), 1);
            F.w32(0x44, ecx);
          } else if (m.u32(p + 0x9c4) & 0x100) {
            const x = div((m.i32(p + 0x48) + Math.imul(F.i32(0x38), 2)) | 0, 3);
            F.w32(0x38, x);
            const y = div((m.i32(p + 0x4c) + Math.imul(F.i32(0x3c), 2)) | 0, 3);
            F.w32(0x3c, y);
            ecx = Mv.distanceTo(m, p, x, y, 1);
            F.w32(0x44, ecx);
          }
          at = 0x918b0e; continue;
        }
        case 0x918b0e: {
          lab(0x918b0e);
          if (F.u8(0x27)) {
            const mg = m.u8(p + 0x5b) ? (F.i32(0x3c) - m.i32(ebx + 0x4c)) | 0 : (m.i32(ebx + 0x4c) - F.i32(0x3c)) | 0;
            m.w32(TEMP_B, mg);
            if (!JC.clearThrough(m, ebx, mg, 0, 1, 1)) {
              const v = (F.i32(0x14) - 5000) | 0;
              F.w32(0x20, v);
              F.w8(0x27, 0);
              if (v < 0) { at = 0x919eda; continue; }
            }
            ecx = F.i32(0x44);
          }
          F.w8(0x60, 0);
          at = 0x918b67; continue;
        }
        case 0x917afb: {
          lab(0x917afb);
          esi = F.u32(0x18);
        }
        // falls through
        case 0x917aff: {
          lab(0x917aff);
          if (F.u8(0x26) && A.toGoal(m, esi, false) < 0x82) { at = 0x917aa4; continue; }
          if ((ebx & 0xff) && m.u8(m.u32(m.u32(p + 0x6c) + 0x444) + 0x890)) {
            at = cellRun(0x4e, (m.i32(mt() + 0xb0) + 8) | 0, true, true) ? 0x9182ca : 0x917aa4;
            continue;
          }
          m.w32(TEMP_A, Mv.randBa8(m, p));
          m.w32(TEMP_A, Math.imul(A.roll(m, p, 0xbbc, 2), m.i32(TEMP_A)));
          {
            const pf = A.pressureField(m, p, 0x8b0, false);
            m.w32(TEMP_B, pf);
            m.w32(TEMP_B, R.randLogged(m, p, (div(pf, 5) + 0xa) | 0));
          }
          if (((m.i32(TEMP_A) + 0xa) | 0) > m.i32(TEMP_B) && F.i32(0x28) < ((ebx & 0xff) ? 0x32 : 0x1e)) {
            let go = m.u32(m.u32(p + 0x6c) + 0x530) === esi;
            if (!go) {
              const t = div(Math.imul(A.toGoal(m, m.u32(m.u32(p + 0x70) + 0x52c), true), 15), 10);
              ebx = t;
              go = A.toGoal(m, esi, false) < t;
            }
            if (go) {
              at = cellRun(0x4e, (m.i32(mt() + 0xb0) + 8) | 0, true, false) ? 0x9182ca : 0x917aa4;
              continue;
            }
          }
          // 917eac: a run chosen by the passer's view of the receiver
          {
            const n = (div(A.pressureField(m, p, 0x8b0, false), 3) + 0x14) | 0;
            m.w32(TEMP_A, R.randLogged(m, p, n));
            const r = Mv.randBa8(m, p);
            m.w32(TEMP_B, r);
            if (!(r > m.i32(TEMP_A))) { at = 0x917aa4; continue; }
            esi = (r === 0 && edi === 0) ? 0 : 8;
            esi |= 0x40;
          }
          m.w32(TEMP_A, R.randLogged(m, p, 0x64));
          {
            const r = Mv.randBa8(m, p);
            edi = F.u32(0x18);
            let tick;
            if (r > m.i32(TEMP_A)) {
              if (A.nearFarEnd(m, edi, m.i32(edi + 0x4c), 0x1c2)) {
                if (A.nearFarEnd(m, edi, m.i32(edi + 0x4c), 300)) esi |= 1;
                esi |= 2;
              }
              if (F.u8(0x2f) === 0) {
                m.w32(TEMP_A, R.randLogged(m, p, 0x14));
                if (A.roll(m, edi, 0x348, 0) > m.i32(TEMP_A)) esi |= 4;
              }
              tick = (m.i32(mt() + 0xb0) + 8) | 0;
            } else {
              let near = !!A.nearFarEnd(m, edi, m.i32(edi + 0x4c), 0x1c2);
              if (!near) {
                let d = (m.i32(edi + 0x4c) - m.i32(m.u32(m.u32(p + 0x70) + 0x52c) + 0x4c)) | 0;
                m.w32(DEBUG, d);
                if (!(d > 0)) d = -d | 0;
                near = d < 0x64;
              }
              if (near) {
                if (A.nearFarEnd(m, edi, m.i32(edi + 0x4c), 300)) esi |= 1;
                esi |= 2;
              }
              if (F.u8(0x2f) === 0) {
                m.w32(TEMP_A, R.randLogged(m, p, 0xa));
                if (Mv.randBa8(m, p) > m.i32(TEMP_A)) {
                  m.w32(TEMP_A, R.randLogged(m, p, 0x14));
                  if (A.roll(m, edi, 0x348, 0) > m.i32(TEMP_A)) esi |= 4;
                }
              }
              tick = -1;
            }
            at = cellRun(esi, tick, true, false) ? 0x9182ca : 0x917aa4;
            continue;
          }
        }
        case 0x91816c: {
          lab(0x91816c);
          at = cellRun(0xce, (m.i32(mt() + 0xb0) + 8) | 0, false, false) ? 0x9182ca : 0x917aa4;
          continue;
        }
        case 0x9182ca: {
          lab(0x9182ca);
          F.w32(0x8c, esi);
          // the run (F+0x60 = 1) to the open cell (ebx, edi), score F+0x8c (esi)
          if (F.u8(0x78) && !A.canSee(m, p, ebx, edi, 0)) { at = 0x917aa4; continue; }
          F.w8(0x60, 1);
          m.w32(TEMP_A, A.roll(m, p, 0xbf4, 2));
          if ((m.u32(p + 0xc6c) & 0x200) && A.nearFarEnd(m, p, edi, 0x1c2) && m.i32(TEMP_A) !== 0) {
            esi = (esi + 0x7d0) | 0;
            F.w32(0x8c, esi);
          }
          if (!A.facing(m, F.u32(0x18), ebx, edi, F.u32(0x9c), 0) || !(esi > 0)) { at = 0x917aa9; continue; }
          m.w32(TEMP_A, R.randLogged(m, p, 0xa));
          if (A.roll(m, F.u32(0x18), 0x348, 0) > m.i32(TEMP_A)) {
            // a timed run: hold the cell back level with the defence
            m.w32(TEMP_B, (0x19 - div(m.i32(F.u32(0x18) + 0x348), 2)) | 0);
            const oy = () => m.i32(m.u32(m.u32(p + 0x70) + 0x52c) + 0x4c);
            if (m.u8(p + 0x5b)) {
              if (edi > oy()) {
                ecx = (edi + 0x64) | 0;
                for (;;) {
                  F.w32(0x7c, ecx);
                  const ey = Mv.endYFlipped(m, p);
                  if (B.distanceBetween(ebx, F.i32(0x7c), m.i32(p + 0x80), ey) < 0xfa) { ecx = (F.i32(0x7c) - 0xa) | 0; continue; }
                  ecx = F.i32(0x7c);
                  { const tb = m.i32(TEMP_B); if (ecx > ((m.i32(p + 0x78) - Math.imul(tb, 10)) | 0)) { ecx = (ecx - 0xa) | 0; continue; } }
                  const r = F.i32(0x30);
                  if (r > 0x190 && ((ecx - m.i32(F.u32(0x18) + 0x4c)) | 0) > ((div(r, 2) - 0x64) | 0)) {
                    ecx = (F.i32(0x7c) - 0xa) | 0; continue;
                  }
                  ecx = F.i32(0x7c);
                  break;
                }
                if (!(edi > ecx)) { edi = ecx; F.w32(0xb8, edi); }
              }
            } else if (edi < oy()) {
              ecx = (edi - 0x64) | 0;
              F.w32(0x7c, ecx);
              for (;;) {
                const ey = Mv.endYFlipped(m, p);
                if (B.distanceBetween(ebx, F.i32(0x7c), m.i32(p + 0x80), ey) < 0xfa) {
                  ecx = (F.i32(0x7c) + 0xa) | 0; F.w32(0x7c, ecx); continue;
                }
                ecx = F.i32(0x7c);
                if (ecx < Math.imul(m.i32(TEMP_B), 10)) { ecx = (ecx + 0xa) | 0; F.w32(0x7c, ecx); continue; }
                const r = F.i32(0x30);
                if (r > 0x190 && ((m.i32(F.u32(0x18) + 0x4c) - ecx) | 0) > ((div(r, 2) - 0x64) | 0)) {
                  ecx = (F.i32(0x7c) + 0xa) | 0; F.w32(0x7c, ecx); continue;
                }
                ecx = F.i32(0x7c);
                break;
              }
              if (!(edi < ecx)) { edi = ecx; F.w32(0xb8, edi); }
            }
          }
          {
            const d = Mv.distanceTo(m, p, ebx, edi, 1);
            F.w32(0x44, d);
            let a = F.i32(0x30);
            const lead = a < d ? a : d;
            F.w32(0x7c, lead);
            if (Mv.distanceTo(m, F.u32(0x18), ebx, edi, 1) > F.i32(0x7c)) {
              const q = F.u32(0x18);
              const h = Mv.headingTo(m, q, ebx, edi);
              edi = h;
              a = F.i32(0x30) < F.i32(0x44) ? F.i32(0x30) : F.i32(0x44);
              ebx = (B.spinDriftX(m, h, a) + m.i32(q + 0x48)) | 0;
              F.w32(0xc0, ebx);
              a = F.i32(0x30) < F.i32(0x44) ? F.i32(0x30) : F.i32(0x44);
              edi = (B.spinDriftY(m, h, a) + m.i32(q + 0x4c)) | 0;
              F.w32(0xb8, edi);
              ecx = Mv.distanceTo(m, p, ebx, edi, 1);
              F.w32(0x44, ecx);
            } else ecx = F.i32(0x44);
          }
          F.w32(0x38, ebx);
          F.w32(0x3c, edi);
          let clear = false;
          if (F.u8(0x27)) {
            const q = F.u32(0x18);
            const mg = m.u8(p + 0x5b) ? (edi - m.i32(q + 0x4c)) | 0 : (m.i32(q + 0x4c) - edi) | 0;
            m.w32(TEMP_B, mg);
            if (JC.clearThrough(m, q, mg, 0, 1, 1)) clear = true;
            else {
              F.w32(0x20, (F.i32(0x14) - 5000) | 0);
              ecx = F.i32(0x44);
              F.w8(0x27, 0);
            }
          }
          const g = v => { const c = v < 0xbb8 ? v : 0xbb8; return ((c - 1000) | 0) > 0x1f4 ? (c - 1000) | 0 : 0x1f4; };
          if (!clear) {
            if (!(esi < 0x7d0)) { esi = 0x7d0; F.w32(0x8c, esi); }
            const e = F.i32(0x20);
            const c = (g(esi) + e) | 0;
            if (!(esi < c)) esi = c;
            const v = (e + esi) | 0;
            F.w32(0x20, v);
            if (v < 0) { at = 0x919eda; continue; }
          } else {
            const f14 = F.i32(0x14);
            const c = (g(esi) + f14 - 5000) | 0;
            const mn = esi < c ? esi : c;
            esi = mn < 0 ? 0 : mn;
            const v = (esi + f14) | 0;
            F.w32(0x20, v);
            if (v < 0) { at = 0x919eda; continue; }
            ecx = F.i32(0x44);
          }
          at = 0x918b67; continue;
        }
        case 0x918b67: {
          lab(0x918b67);
          // keep the pass in range: 600, or the restart range when the passer is on a set piece
          {
            let amt = null;
            if (ecx > 0x258) amt = 0x258;
            else if (m.u8(p + 0x8af)) {
              const lim = (div(m.i32(mt() + 0x6dc), 2) + 0x64) | 0;
              if (ecx > lim) { F.w32(0x44, lim); amt = -1; }
            }
            if (amt !== null) {
              const h = Mv.headingTo(m, p, F.i32(0x38), F.i32(0x3c));
              const a = amt === 0x258 ? 0x258 : F.i32(0x44);
              F.w32(0x38, (B.spinDriftX(m, h, a) + m.i32(p + 0x48)) | 0);
              const dy = B.spinDriftY(m, h, amt === 0x258 ? 0x258 : F.i32(0x44));
              const y0 = m.i32(p + 0x4c);
              if (amt === 0x258) F.w32(0x44, 0x258);
              F.w32(0x3c, (dy + y0) | 0);
            }
          }
          if (F.u8(0x7b) === 0 && F.u8(0x8a)) {
            const t = A.toGoal(m, p, false);
            m.w32(TEMP_B, t);
            edi = t > 0xb4 ? 0xb4 : t;
            const x = m.i32(p + 0x80);
            const d = B.distanceBetween(F.i32(0x38), F.i32(0x3c), x, Mv.endYFlipped(m, p));
            F.w8(0x7b, d <= edi ? 1 : 0);
          }
          ebx = (ebx & ~0xff) | (A.canSee(fm, p, F.i32(0x38), F.i32(0x3c), FBASE + 0x1f) & 0xff);
          // the curl on the ball (F+0x5c)
          if (m.i32(mt() + 0x6d8) < 3 && F.i32(0x44) > 0x78) {
            let v = div(Math.imul(A.roll(m, p, 0xbd0, 2), 0xb), 30);
            F.w32(0x5c, v);
            if (F.u8(0x1f)) { v = -v | 0; F.w32(0x5c, v); }
            if (v !== 0) {
              m.w32(TEMP_A, R.randLogged(m, p, 0x14));
              if (A.rollBa0(m, p) < m.i32(TEMP_A)) F.w32(0x5c, R.randLogged(m, p, F.i32(0x5c)));
              if ((ebx & 0xff) === 0) {
                m.w32(TEMP_A, R.randLogged(m, p, 0x64));
                if (R.randLogged(m, p, m.i32(p + 0xc54)) < m.i32(TEMP_A)) {
                  F.w32(0x5c, div(Math.imul(m.i32(p + 0xc54), F.i32(0x5c)), 20));
                }
              }
            }
          } else F.w32(0x5c, R.randRangeLogged(m, p, -2, 2));
          if ((m.u32(p + 0x9c4) & 0x100) === 0 && F.i32(0x44) < 0x32 && m.u8(p + 0x8af) === 0) {
            if (F.u8(0x88) === 0) { at = 0x919eda; continue; }
            F.w32(0x20, (F.i32(0x20) - 5000) | 0);
          }
          edi = F.i32(0x20);
          esi = F.u32(0x18);
          F.w32(0x64, edi);
          F.w32(0x68, esi);
          {
            const f = m.u32(p + 0x9c4);
            if (f & 0x100) { at = 0x919445; continue; }
            if ((f & 0x40) && F.u8(0x83) === 0) { at = 0x9194d6; continue; }
          }
          if (m.u8(p + 0x8af)) { at = 0x91963f; continue; }
          if (F.u8(0x7b)) { at = 0x9197ab; continue; }
          // a pass to the man (0x64), or to a set-piece target (0x72)
          F.w32(0x34, F.u8(0x83) ? 0x72 : 0x64);
          let bl;
          if ((m.u8(p + 0x882) & 1) && !(A.flag882Any(m, esi, 6) & 0xffff) && F.i32(0x28) !== 0 && F.i32(0x30) > 0xfa) {
            bl = 1;
            F.w8(0x7a, 1);
          } else bl = F.u8(0x7a);
          ebx = (ebx & ~0xff) | bl;
          if (bl) {
            F.w32(0x40, 0x14);
            if (F.u8(0x60)) F.w32(0x40, 0);
          } else F.w32(0x40, 0);
          let lo, hi;
          {
            const r = A.roll(m, p, 0xbbc, 2);
            m.w32(TEMP_A, r);
            if (!r) { lo = 2; hi = 0xa; } else if ((!bl && !F.u8(0x60)) || !(F.i32(0x44) > 0xc8)) { lo = 2; hi = 6; } else if (m.u16(mt() + 6) >= 0xd1) {
              if (bl || edi > Math.imul((0x5dc - F.i32(0x44)) | 0, 10)) { lo = 9; hi = 0xd; } else { lo = 6; hi = 0xa; }
            } else {
              // 4.1.0 (before 0xd1): a lofted ball over the top
              esi = Mv.headingTo(m, p, F.i32(0x38), F.i32(0x3c));
              edi = R.randLogged(m, p, 0x19);
              m.w32(TEMP_A, edi);
              ebx = F.i32(0x44);
              let loft = false;
              if (ebx > 0x12c && F.u8(0x60)) {
                if (A.closingDistance(m, p) < edi || m.u8(m.u32(m.u32(p + 0x6c) + 0x444) + 0x880)) loft = true;
                else if (F.i32(0xc4) > -0x1e && F.u8(0x13) === 0 && F.i32(0x28) > div(edi, 2)) loft = true;
                if (loft) {
                  const h = i16(esi), y = F.i32(0x3c);
                  if (m.u8(p + 0x5b)) loft = (h < 0x2d || h > 0x13b) && y > m.i32(m.u32(p + 0x70) + 0x578);
                  else loft = h >= 0x87 && h <= 0xe1 && y < m.i32(m.u32(p + 0x70) + 0x578);
                }
              }
              if (loft) {
                F.w32(0x54, R.randRangeLogged(m, p, 0xa, 0x13));
                let a = div(Math.imul(F.i32(0x44), 4), 3);
                if (!(a < 0x258)) a = 0x258;
                F.w32(0x44, a);
                const x = (B.spinDriftX(m, esi, a) + m.i32(p + 0x48)) | 0;
                F.w32(0x38, x);
                const y = (B.spinDriftY(m, esi, F.i32(0x44)) + m.i32(p + 0x4c)) | 0;
                F.w32(0x3c, y);
                if (x < 0) F.w32(0x38, 0);
                else if (x > m.i32(p + 0x7c)) F.w32(0x38, m.i32(p + 0x7c));
                if (y < 0) F.w32(0x3c, 0);
                else if (y > m.i32(p + 0x78)) F.w32(0x3c, m.i32(p + 0x78));
                at = 0x919033; continue;
              }
              if (F.u8(0x7a) || F.i32(0x20) > Math.imul((0x5dc - ebx) | 0, 10)) { lo = 9; hi = 0xd; } else { lo = 6; hi = 0xa; }
            }
          }
          F.w32(0x54, R.randRangeLogged(m, p, lo, hi));
          at = 0x919033; continue;
        }
        case 0x919033: {
          lab(0x919033);
          ebx = F.u32(0x18);
          let base, f54set = false;
          // the pace (F+0x58) and height (F+0x54) of the ball
          if (m.u8(ebx + 0x882) & 1) {
            esi = Mv.randRangeHundredths(m, p, 0xc8, 0xfa);
            F.w32(0x58, (div(F.i32(0x44), 10) + esi) | 0);
            F.w32(0x54, R.randRangeLogged(m, p, 1, 3));
            base = F.i32(0x58);
          } else {
            esi = F.i32(0x44);
            if (esi < 0x64) {
              base = div(Math.imul((div(esi, 10) + 0xc8) | 0, esi), 100);
              F.w32(0x54, 0);
              f54set = true;
            } else if (esi < 0xc8) {
              if (!(F.i32(0x54) < 0xa)) F.w32(0x54, 0xa);
              if (F.i32(0x40) === 0) F.w32(0x54, m.i32(mt() + 0x6d8) !== 0 ? -1 : 0);
              F.w32(0x58, (div(esi, 10) + 0xfa) | 0);
              if (A.roll(m, p, 0xbbc, 2)) base = F.i32(0x58);
              else {
                const t = div(F.i32(0x44), 3);
                base = (F.i32(0x58) + R.randRangeLogged(m, p, (-1 - t) | 0, (t + 1) | 0)) | 0;
              }
            } else {
              const r = Mv.randRangeHundredths(m, p, 0x96, 0xfa);
              F.w32(0x58, (div(Math.imul(F.i32(0x44), 6), 10) + r) | 0);
              base = A.roll(m, p, 0xbbc, 2) ? F.i32(0x58) : (F.i32(0x58) + 0x64) | 0;
            }
          }
          void f54set;
          esi = F.i32(0x44);
          edi = F.i32(0x30);
          ecx = (base - div((esi - edi) | 0, 2)) | 0;
          F.w32(0x58, ecx);
          if (F.u8(0x60)) {
            const d = Mv.distanceTo(m, ebx, F.i32(0x38), F.i32(0x3c), 1);
            esi = F.i32(0x44);
            ecx = (F.i32(0x58) + div((Math.imul(edi, 2) - d) | 0, -3)) | 0;
            F.w32(0x58, ecx);
          }
          {
            const t = div(Math.imul(esi, 3), 4);
            if (!(ecx > t)) { ecx = t; F.w32(0x58, ecx); }
          }
          {
            const a = (m.i32(p + 0x8b0) + F.i32(0x28) + 0xc8) | 0, b = Math.imul(F.i32(0x44), 2);
            edi = F.i32(0x28);
            const mx = a > b ? a : b;
            const lo = mx > 0x12c ? 0x12c : mx;
            if (ecx < lo) { ecx = lo; F.w32(0x58, ecx); } else if (ecx > 0x258) { ecx = 0x258; F.w32(0x58, ecx); }
          }
          esi = F.i32(0x54);
          if (esi > 0) {
            const lim = (div(ecx, 20) - 0xa) | 0;
            const v = esi < lim ? esi : lim;
            if (v < 0) F.w32(0x54, 0);
            else if (!(esi < lim)) F.w32(0x54, lim);
          }
          // how risky a ball the passer will try (flags for pathRisk)
          esi = F.u8(0x89) ? 2 : 0;
          F.w32(0x7c, esi);
          {
            const team444 = () => m.u32(m.u32(p + 0x6c) + 0x444);
            if (Mv.randBa8(m, p) === 0) {
              const lim = m.u8(team444() + 0x890) ? 0x9c4 : 0x1388;
              if (!(F.i32(0x20) < lim)) { esi |= 4; F.w32(0x7c, esi); } else if (F.u8(0x12)) { esi |= 8; F.w32(0x7c, esi); }
            } else if (!(m.u8(p + 0xb28) && F.u8(0x12) === 0)) {
              const al = m.u8(team444() + 0x890);
              const lim = al ? 0x1388 : (F.u8(0x27) ? 0x1388 : 0x2710);
              if (!(F.i32(0x20) < lim)) { esi |= 4; F.w32(0x7c, esi); } else if (F.u8(0x12)) { esi |= 8; F.w32(0x7c, esi); } else if (!(F.i32(0x20) < (al ? 0xfa0 : 0x1d4c))) {
                esi |= 8; F.w32(0x7c, esi);
              }
            }
          }
          esi = PR.pathRisk(fm, mt(), FBASE + 0x34, p, esi);
          F.w32(0x6c, esi);
          if (esi === 0) { at = 0x919854; continue; }
          if (A.roll(m, p, 0xbbc, 2)) {
            ebx = F.i32(0x58);
            ebx = (ebx + div(Math.imul((Math.imul(esi, 4) + 0xf) | 0, ebx), 100)) | 0;
            F.w32(0x58, ebx);
            if (ebx < 0xc8) F.w32(0x58, 0xc8);
            else if (ebx > 0x258) F.w32(0x58, 0x258);
          }
          esi = F.i32(0x6c);
          if (F.u8(0x60) === 0 || !(esi < 0xa)) { at = 0x919854; continue; }
          m.w32(TEMP_A, R.randLogged(m, p, 0x32));
          if (!(A.roll(m, p, 0xbbc, 2) > m.i32(TEMP_A))) { at = 0x919854; continue; }
          if (!(F.i32(0x14) > Math.imul((esi + 4) | 0, 0xfa))) { at = 0x919854; continue; }
          // a safe ball to a runner: try again as a pass to his feet
          F.w32(0x20, F.i32(0x14));
          at = 0x917aa9; continue;
        }
        case 0x919445: {
          lab(0x919445);
          // a long ball out of defence (0x75); its pace by version
          F.w32(0x34, 0x75);
          F.w32(0x40, 0);
          {
            const v = ver();
            if (v >= 0xe0) F.w32(0x58, (m.i32(p + 0xc08) + 0x113) | 0);
            else if (v >= 0xdb) F.w32(0x58, (m.i32(p + 0xc08) + 0xfa) | 0);
            else if (v >= 0xd7) F.w32(0x58, Mv.randRangeHundredths(m, p, 0x15e, 0x190));
            else if (v >= 0xd2) F.w32(0x58, Mv.randRangeHundredths(m, p, 0x12c, 0x15e));
            else F.w32(0x58, Mv.randRangeHundredths(m, p, 0xfa, 0x15e));
          }
          F.w32(0x54, R.randRangeLogged(m, p, 2, 0xa));
          F.w32(0x6c, PR.pathRisk(fm, mt(), FBASE + 0x34, p, 0));
          at = 0x9199d5; continue;
        }
        case 0x9194d6: {
          lab(0x9194d6);
          // a cross to the set-piece target (0x72), curled by the passer's range
          F.w32(0x34, 0x72);
          F.w32(0x40, A.farBox(m, esi, m.i32(esi + 0x48), m.i32(esi + 0x4c), 0xb4, 0xdc) ? 0x14 : 0);
          F.w32(0x58, Mv.randRangeHundredths(m, p, Math.imul((A.roll(m, p, 0xc04, 2) + 0x4b) | 0, 5), 0x258));
          F.w32(0x54, R.randRangeLogged(m, p, 4, 0xf));
          if (R.randLogged(m, p, m.i32(p + 0xc04)) !== 0) {
            const x = m.i32(p + 0x48), cx = m.i32(p + 0x80);
            let pos;
            if (x > cx) pos = m.u8(p + 0x5b) !== 0;
            else pos = x < cx && m.u8(p + 0x5b) === 0;
            const span = () => {
              const ey = Mv.endYFlipped(m, p);
              let d = (m.i32(mt() + 0x6d4) - ey) | 0;
              m.w32(DEBUG, d);
              if (!(d > 0)) d = -d | 0;
              return div(d, 30);
            };
            if (pos) {
              if (!(F.i32(0x5c) < span())) F.w32(0x5c, span());
            } else if (!(F.i32(0x5c) > -span())) F.w32(0x5c, -span() | 0);
          }
          F.w32(0x6c, PR.pathRisk(fm, mt(), FBASE + 0x34, p, 0));
          at = 0x9199d5; continue;
        }
        case 0x91963f: {
          lab(0x91963f);
          // a restart taken by the passer (0x6f)
          F.w32(0x34, 0x6f);
          {
            let v = ver() >= 0xd7 ? Mv.randRangeHundredths(m, p, 0x15e, 0x1c2) : Mv.randRangeHundredths(m, p, 0x12c, 0x190);
            F.w32(0x58, v);
            const lim = (m.i32(mt() + 0x6dc) - 0x64) | 0;
            if (!(v > lim)) { v = lim; F.w32(0x58, v); }
          }
          let draw = null;
          if (m.u8(esi + 0x882) & 1) {
            if (F.i32(0x94) === 0) draw = 0x14;
            else {
              esi = F.i32(0x44) > 0xc8 ? 0 : R.randLogged(m, p, 0xa);
              F.w32(0x40, esi);
              const lim = (m.i32(mt() + 0x6dc) - 0x64) | 0;
              const c = (F.i32(0x58) - 0x64) | 0;
              const v = c > lim ? c : lim;
              F.w32(0x58, v);
              if (F.i32(0x44) < 0x78 && v > ((div(F.i32(0x30), 2) + 0xe1) | 0)) { at = 0x919eda; continue; }
            }
          } else if (F.i32(0x94) === 0) draw = 0x14;
          else if (F.i32(0x30) < 0x64 && F.u8(0xb7)) {
            edi = (edi - 1000) | 0;
            F.w32(0x40, 0);
            F.w32(0x20, edi);
            F.w32(0x54, -1);
            esi = null;
          } else {
            m.w32(TEMP_A, A.roll(m, esi, 0xbb0, 2));
            draw = m.i32(TEMP_A) < A.roll(m, esi, 0xbd0, 2) ? 0xa : 0x14;
          }
          if (draw !== null) { esi = R.randLogged(m, p, draw); F.w32(0x40, esi); }
          if (esi !== null) {
            if (esi < 0xa) F.w32(0x54, -1);
            else F.w32(0x54, R.randRangeLogged(m, p, 2, 0xa));
          }
          F.w32(0x6c, PR.pathRisk(fm, mt(), FBASE + 0x34, p, F.u8(0x89) ? 2 : 0));
          at = 0x9199d5; continue;
        }
        case 0x9197ab: {
          lab(0x9197ab);
          // a ball into the box for a runner (0x69)
          F.w32(0x34, 0x69);
          if (F.u8(0x7a) && F.u8(0x60) === 0) F.w32(0x40, 0x14);
          else F.w32(0x40, R.randLogged(m, p, 0x14));
          {
            const r = A.roll(m, p, 0xbc0, 2);
            m.w32(TEMP_A, r);
            const v = Mv.randRangeHundredths(m, p, (Math.imul(r, 4) + 0x190) | 0, 0x258);
            F.w32(0x58, v);
            if (F.u8(0x60) && m.i32(TEMP_A) !== 0 && !(v < 0x15e)) F.w32(0x58, 0x15e);
          }
          F.w32(0x54, R.randRangeLogged(m, p, 2, 0xf));
          {
            const v = (PR.pathRisk(fm, mt(), FBASE + 0x34, p, 0) - 4) | 0;
            F.w32(0x6c, v > 0 ? v : 0);
          }
          at = 0x9199d5; continue;
        }
        case 0x919854: {
          lab(0x919854);
          if (F.u8(0x2f) === 0) {
            if (edi < A.pressureField(m, p, 0x8b0, false) && edi < 0x19 && m.u8(p + 0xb28) === 0 &&
                (A.flagWithLine(m, F.u32(0x18), 0x882, 0x38) & 0xffff)) {
              esi = (F.i32(0x6c) - 4) | 0;
              if (esi > 0) F.w32(0x6c, esi);
              else { F.w32(0x6c, 0); at = 0x9199d9; continue; }
            } else esi = F.i32(0x6c);
          }
          if (esi === 0) { at = 0x9199d9; continue; }
          {
            const b = F.i32(0x84);
            if (!(F.i32(0x20) > (b > 10000 ? b : 10000))) { at = 0x9199d9; continue; }
          }
          // a clear favourite: try a safer version of the same ball while it stays riskier
          ebx = F.i32(0x58);
          edi = F.i32(0x5c);
          m.w32(TEMP_A, Mv.randBa8(m, p));
          for (;;) {
            const pf = A.pressureField(m, p, 0x8b0, false) > 0xa ? A.pressureField(m, p, 0x8b0, false) : 0xa;
            if (!(m.i32(TEMP_A) > R.randLogged(m, p, Math.imul(pf, esi)))) {
              F.w32(0x58, ebx);
              F.w32(0x5c, edi);
              F.w32(0x6c, esi);
              break;
            }
            F.w32(0x58, (F.i32(0x58) + Mv.randHundredths(m, p, 0x32)) | 0);
            if (F.i32(0x44) < Math.imul(A.roll(m, p, 0xbd0, 2), 20)) {
              const v = R.randLogged(m, p, Math.imul(-F.i32(0x5c) | 0, 2));
              F.w32(0x5c, v);
              if (v < -0xf) F.w32(0x5c, -0xf);
              else if (v > 0xf) F.w32(0x5c, 0xf);
            }
            {
              const v = R.randRangeLogged(m, p, F.i32(0x54), 0x12);
              F.w32(0x54, v);
              const d = F.i32(0x44);
              if (d < 0x64) { if (!(v < 6)) F.w32(0x54, 6); } else if (d < 0xc8 && !(v < 0xa)) F.w32(0x54, 0xa);
            }
            const r = PR.pathRisk(fm, mt(), FBASE + 0x34, p, F.i32(0x7c));
            F.w32(0x6c, r);
            if (!(r >= esi)) break;
          }
        }
        // falls through
        case 0x9199d5: {
          lab(0x9199d5);
          edi = F.i32(0x28);
        }
        // falls through
        case 0x9199d9: {
          lab(0x9199d9);
          // the final value (F+0x20)
          if (!A.canSee(m, p, F.i32(0x38), F.i32(0x3c), 0)) {
            const pf = A.pressureField(m, p, 0x8b0, false);
            const c54 = m.i32(p + 0xc54);
            let v = div(Math.imul(Math.imul((F.i32(0x44) - pf) | 0, (0x14 - c54) | 0), 0x64),
              Math.imul((m.i8(p + 0x818) + 0xa) | 0, 20));
            if (v < 0) v = 0;
            const s = (F.i32(0x20) - v) | 0;
            F.w32(0x20, s);
            if (s < 0x64) F.w32(0x20, 0x64);
          }
          {
            const q = F.u32(0x18);
            if (A.shortOf84(m, q, m.i32(q + 0x4c))) {
              const t = A.toGoal(m, q, true);
              if (t < A.toGoal(m, p, true) && !m.u8(m.u32(m.u32(p + 0x6c) + 0x444) + 0x880) && !(F.i32(0x20) < 1000)) {
                F.w32(0x20, 1000);
              }
            }
          }
          const bl = F.u8(0x60);
          if (bl && m.u8(p + 0x9c0) === 0 && F.i32(0xc4) > -0x3c && edi < 0x19 && F.u8(0x27) === 0) {
            const s = edi > 1 ? edi : 1;
            const a = m.i32(F.u32(0x18) + 0x348);
            const c = Math.imul(Math.imul(a, a), a);
            let v = div(c, s);
            if (v > 5000) v = 5000;
            F.w32(0x20, (F.i32(0x20) + v) | 0);
            F.w8(0x27, 1);
          }
          esi = F.i32(0x6c);
          if (!(esi > 4)) {
            let go = true;
            if ((A.flag882Any(m, p, 6) & 0xffff) && F.u8(0x8b)) go = false;
            else if (!bl) go = false;
            else if (!A.pastOf84(m, F.u32(0x18), m.i32(F.u32(0x18) + 0x4c))) go = false;
            else if (!(F.i32(0x44) > 0xfa) || F.i32(0x54) < 6) go = false;
            if (go) {
              const x = m.i32(p + 0x80);
              const d = B.distanceBetween(F.i32(0x38), F.i32(0x3c), x, Mv.endYFlipped(m, p));
              if (d < A.toGoal(m, m.u32(m.u32(p + 0x70) + 0x52c), true)) {
                // a ball in behind the last defender
                const k = F.i32(0x6c);
                if (k !== 0 && F.u8(0x27) === 0) {
                  const v = Math.imul((0xa - Math.imul(k, k)) | 0, 10);
                  F.w32(0x20, v < 1 ? 1 : v);
                }
                at = 0x919ea2; continue;
              }
              esi = F.i32(0x6c);
            }
          }
          if (esi === 0) { at = 0x919ea2; continue; }
          if (F.u8(0x12) && !(esi > 4) && F.i32(0x44) > ((Math.imul(esi, 0x1e) + 0xc8) | 0)) { at = 0x919ea2; continue; }
          let risky = true;
          {
            const pf = A.pressureField(m, p, 0x8b0, false);
            m.w32(TEMP_B, pf);
            m.w32(TEMP_A, R.randLogged(m, p, pf));
            esi = F.i32(0x6c);
            edi = m.i32(p + 0xba8);
            if (!((!(edi > m.i32(TEMP_A)) && esi > 2) || esi > 4)) {
              const cd = A.closingDistance(m, p);
              const lim = Math.imul((((Math.imul(esi, 5) + 0x14) * 2 - edi - cd) | 0), 0x64);
              if (F.i32(0x20) > lim) {
                risky = false;
                if (m.u8(p + 0x9c0)) F.w32(0x20, (F.i32(0x20) + Math.imul(esi, -6000)) | 0);
                else if (F.u8(0x27)) { /* keep */ } else if (F.u8(0x83)) F.w32(0x20, (F.i32(0x20) + Math.imul(esi, -7500)) | 0);
                else {
                  const s = F.i32(0x20);
                  const a = (div(s, 100) + Math.imul((5 - esi) | 0, 20)) | 0;
                  if (!(s < a)) F.w32(0x20, a);
                }
              }
            }
          }
          if (risky) {
            let small;
            if (F.u8(0x7b)) small = !(esi > 4);
            else if (!(A.pressureField(m, p, 0x8b0, false) > 0x64)) small = false;
            else { esi = F.i32(0x6c); small = !(esi > 4); }
            if (small) F.w32(0x20, (F.i32(0x20) + Math.imul(esi, -0x64)) | 0);
            else {
              if (F.i32(0x34) === 0x75 && !A.nearFarEnd(m, p, m.i32(p + 0x4c), 300)) { at = 0x919eda; continue; }
              const team444 = m.u32(m.u32(p + 0x6c) + 0x444);
              if (!(m.u8(team444 + 0x890) && m.u8(p + 0x9c0) === 0) && F.u8(0x12) === 0) {
                let late = true;
                if (m.u32(p + 0x9c4) & 0xc0) {
                  if (ver() < 0xd4) late = false;
                  else if (A.farBox(m, F.u32(0x18), m.i32(F.u32(0x18) + 0x48), m.i32(F.u32(0x18) + 0x4c), 0xb4, 0xdc)) late = false;
                }
                if (late && F.i32(0x94) !== 0) { at = 0x919eda; continue; }
              }
            }
          }
          // 919d67: the risk itself
          {
            const r = A.roll(m, p, 0xbbc, 2);
            m.w32(TEMP_A, r);
            const t890 = () => m.u8(m.u32(m.u32(p + 0x6c) + 0x444) + 0x890);
            if ((!t890() || m.u8(p + 0x9c0)) && F.i32(0x6c) > 4 && r) F.w32(0x20, -10000);
            else if (!A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) && F.i32(0x44) < 0xc8) F.w32(0x20, (F.i32(0x20) - 0x7d0) | 0);
            const a = R.randLogged(m, p, 1000);
            m.w32(TEMP_A, a);
            const team = m.u32(p + 0x6c);
            const k = F.i32(0x6c);
            if ((m.u8(m.u32(team + 0x444) + 0x890) || m.u8(team + 0x570)) && F.u8(0x8b) === 0 && F.u8(0x13)) {
              F.w32(0x20, (F.i32(0x20) + Math.imul(k, -0x64)) | 0);
            } else if (F.i32(0x94) === 0 && a === 0) {
              const r2 = R.randLogged(m, p, 1000);
              F.w32(0x20, (F.i32(0x20) - Math.imul(r2, F.i32(0x6c))) | 0);
            } else if (F.u8(0x81)) {
              const c = (k + 1) | 0;
              F.w32(0x20, (F.i32(0x20) + Math.imul(Math.imul(Math.imul(c, c), c), -500)) | 0);
            } else if (F.u8(0x8b)) {
              const c = (k + 1) | 0;
              F.w32(0x20, (F.i32(0x20) + Math.imul(Math.imul(Math.imul(c, c), k), -500)) | 0);
            } else F.w32(0x20, (F.i32(0x20) + Math.imul(k, -500)) | 0);
          }
        }
        // falls through
        case 0x919ea2: {
          lab(0x919ea2);
          const v = F.i32(0x20);
          if (v > F.i32(0x84)) {
            F.w32(0x98, F.i32(0x18));
            copyOut(m, F, out);
            F.w32(0x84, v);
            m.w32(out + 0x30, v);
          }
          at = 0x919eda; continue;
        }
        default:
          throw new Error(`00912020: no block at ${at.toString(16)}`);
      }
    }
  }

  const api = { choosePass, Frame, FBASE };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMPassChoice = api;
})(this);
