// 0091cd80 (4.1.0 00911840) MATCH_PLAYER: the player going for the ball
// picks how to challenge for it (P3-D, the batch 4d root). The result is
// an action code (0x259 too far / no chance, 0x2bc .. 0x2c4 tackles and
// blocks, 0x321 .. 0x326 and 0x384 .. 0x386 challenges on the holder,
// 0x1f4 and the foul kinds 0x1f5 .. 0x1fa of 0090efb0); the score of the
// choice goes to *out. Ported from cm0304.exe 4.1.5 (the target, plan D3)
// block by block; each block is compared with the original on its own
// (probe hooks, tools/match-oracle/groups_p3d.py), then the whole function.
//
// The locals live in a byte image of the 0x24-byte frame, addressed as the
// original addresses them from esp once its four registers are pushed
// (0x10 .. 0x37, the argument slot 0x38 is reused as a local). Callees that
// get the address of a local (the ball's point at a tick) see the frame at
// FBASE through a view of memory (`fm`). Frame offsets:
//   0x11 byte  the restart spot is in the attacked box (008f6b80)
//   0x12 byte  the player may attack the box from the spot (0090cbf0)
//   0x13 byte  a block in the box is on (the ball heads at the goal)
//   0x14       the spot's distance figure MATCH+0x6dc, adjusted for the
//              ball's arrival tick
//   0x18       the lateness penalty, 0x1c the reach limit, 0x20 the
//              squared tick gap times 4 (reused for a draw later)
//   0x24 / 0x28 / 0x2c / 0x30  the ball's point (height, y, x, tag)
//   0x38       a figure of the spot's height (the argument slot)
// Fields beyond those named in act-common.js: MATCH +0x6d8 the spot's
// height, +0x42408 / +0x42414 / +0x42410 the ball's recent players, +0x59
// the pitch kind (0..6), +0x43190 per-tick counters, +0xa0e00 the morale
// step; MATCH_BALL +4 the arrival tick, +0x3ef8 / +0x3f10 / +0x3eec the
// next bounce's tick, its figure and the flight heading; MATCH_PLAYER
// +0x8af the "lunge" flag this sets, +0x8cc the action, +0x8de the foul's
// victim slot, +0xac4 the man he goes for.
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
  const JC = node ? require('./challenge.js') : root.CMChallenge;
  const PC = node ? require('./pass-choice.js') : root.CMPassChoice;
  const L = node ? require('./fourd-leaves.js') : root.CMFourDLeaves;
  const { div, i16 } = C;

  const TEMP_A = 0x00dbf118;    // scratch globals the engine leaves draws in (4.1.0 00da9e70)
  const TEMP_B = 0x00dbf11c;    // (4.1.0 00da9e74)
  const POW_SCALE = 0x00adb5f0; // double 0.1 (4.1.0 00acb5b8)
  const LIM_BASE = 0x00ab5ed8;  // double 15.0 (4.1.0 00aa5ea0)
  const HIGH_25 = 0x00ab5ed0;   // double 25.0 (4.1.0 00aa5e98)
  const HIGH_18 = 0x00be8af0;   // double 18.0
  const FBASE = 0x0e200000;     // where callees see the frame (not match memory)
  const FSIZE = 0x3c;
  const i8 = v => (v << 24) >> 24;
  const b = v => (v ? 1 : 0);
  // the actions after which the arrival tick alone counts (0x196 from 4.1.5's 0xdb on)
  const LATE5 = new Set([0x1c4, 0x19e, 0x19f, 0x190, 0x191]);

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

  // Block tests: with `probe` ({at, dump}) the port stops where label `at`
  // starts and writes the frame bytes it has set (0x10..0x3b) to dump +
  // offset and the live registers of that label (ebx at +0x40, edi at
  // +0x44), as the generator does with the original's stack.
  class Stop extends Error {
    constructor(regs) { super('probe stop'); this.regs = regs; }
  }
  const PROBE_REGS = {
    0x91cf9b: [], 0x91d14b: [], 0x91d269: [], 0x91d4a2: ['ebx'], 0x91d652: ['ebx', 'edi'],
    0x91dc9f: ['ebx', 'edi'], 0x91dcfb: ['edi'], 0x91dde3: ['edi'], 0x91df60: ['edi'], 0x91e0f2: ['edi'],
    0x91e3ca: ['edi'], 0x91e518: ['edi'], 0x91e975: ['edi'], 0x91ec28: ['edi'], 0x91efba: ['edi'],
    0x91f1ab: [],
  };

  function chooseChallenge(m, p, out, probe) {
    const F = new Frame();
    const fm = frameMem(m, F);
    F.b.setInt32(0x38, out | 0, true);
    try {
      return run(m, fm, F, p, out >>> 0, probe);
    } catch (e) {
      if (!(e instanceof Stop)) throw e;
      for (let o = 0x10; o < FSIZE; o++) if (F.seen[o]) m.w8((probe.dump + o) >>> 0, F.u8(o));
      if ('ebx' in e.regs) m.w32((probe.dump + 0x40) >>> 0, e.regs.ebx);
      if ('edi' in e.regs) m.w32((probe.dump + 0x44) >>> 0, e.regs.edi);
      return 0;
    }
  }

  function run(m, fm, F, p, out, probe) {
    const at0 = probe ? probe.at : -1;
    const lab = (a, regs) => {
      if (a !== at0) return;
      const keep = {};
      for (const k of PROBE_REGS[a]) keep[k] = regs[k];
      throw new Stop(keep);
    };
    const mt = () => m.u32(p + 0x68);
    const f64 = a => A.f64(m, a);
    const roll = (off, add) => R.randLogged(m, p, (m.i32(p + off) + add) | 0);
    const draw = n => R.randLogged(m, p, n | 0);
    const setA = v => m.w32(TEMP_A, v);
    const setB = v => m.w32(TEMP_B, v);
    const getA = () => m.i32(TEMP_A);
    const getB = () => m.i32(TEMP_B);
    const holder = () => m.u32(mt() + 0x423f8);
    const pressure = q => A.pressureField(m, q, 0x8b0, false);
    const ownEnd300 = () => A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300);
    const press = () => F.i32(0x14);

    // ---- B0: out of reach or the ball already ours -> 0 --------------------------
    {
      const m0 = m.u32(p + 0x68);
      const sy = m.i32(m0 + 0x6d4), sx = m.i32(m0 + 0x6d0);
      const d0 = m.i32(m0 + 0x6dc);
      F.w32(0x1c, 0xf);
      F.w32(0x14, d0);
      F.w32(0x18, 0);
      F.w8(0x12, 0);
      F.w8(0x11, G.inAttackedBox(m, p, sx, sy));
      const now = m.i32(m0 + 0xb0);
      const ball = m.u32(m0 + 0x68);
      F.w8(0x13, 0);
      if (now === m.i32(ball + 0x3ef8)) return 0;
      if (m.i32(ball + 4) > ((now + 2) | 0) && m.u32(m0 + 0x42420) !== p) return 0;
      const h = m.u32(m0 + 0x423f8);
      if (h !== 0 && m.u32(h + 0x6c) === m.u32(p + 0x6c)) return 0;
    }
    m.w32(out, 0);
    m.w8(p + 0x8af, 0);
    if (!A.winningBall(m, p)) m.w8(p + 0x8de, 0xff);
    {
      const act = m.i32(p + 0x8f4);
      const M = m.u32(p + 0x68);
      const ball = m.u32(M + 0x68);
      const bt = m.i32(ball + 4);
      let gap;
      if (LATE5.has(act) || act === 0x196) {
        gap = (m.i32(M + 0xb0) - bt) | 0;
      } else {
        const t24 = m.i32(p + 0x24);
        gap = (m.i32(M + 0xb0) - (bt > t24 ? bt : t24)) | 0;
      }
      F.w32(0x20, Math.imul(Math.imul(gap, gap), 4));
      let done = false;
      if (m.i32(ball + 8) > m.i32(ball + 0x3f20)) {
        const e = m.i32(ball + 0x3ef8);
        if (e > -1) {
          const n = m.i32(M + 0xb0);
          if (e >= ((n - 4) | 0) && e < n) {
            const k = Math.imul((e - n + 5) | 0, (m.i32(p + 0x64) + 0x14) | 0);
            F.w32(0x14, (F.i32(0x14) + Math.imul(k, 5)) | 0);
            done = true;
          }
        }
      }
      if (!done && m.u32(M + 0x423f8) === 0) {
        const q = m.u32(p + 0xac4);
        if (!(q !== 0 && A.winningBall(m, q))) {
          const last = m.u32(M + 0x42408);
          if (!(p === last && m.i32(last + 0x24) > bt) && !A.winningBall(m, p)) {
            const n = m.i32(M + 0xb0);
            if (bt > ((n - 8) | 0)) {
              const g = (bt - n + 8) | 0;
              const pw = Math.imul(g, g);
              const d = F.i32(0x14);
              F.w32(0x38, (div(d, 3) + 0x32) | 0);
              const v = (d + Mv.ftol(pw * F.i32(0x38) * f64(POW_SCALE))) | 0;
              const d2 = Math.imul(m.i32(M + 0x6dc), 2);
              F.w32(0x14, v);
              const cap = d2 < 0x2ee ? 0x2ee : d2;
              if (!(v < cap)) F.w32(0x14, d2 < 0x2ee ? 0x2ee : d2);
            }
          }
        }
      }
    }

    // ---- B1: the height figure (F+0x38) --------------------------------------------
    lab(0x91cf9b, {});
    {
      const M = m.u32(p + 0x68);
      const sy = m.i32(M + 0x6d4), sx = m.i32(M + 0x6d0);
      if (P.mayAttackBox(m, p, sx, sy)) {
        F.w8(0x12, 1);
        const r = draw(m.i32(p + 0x344));
        F.w32(0x38, div(r, 2));
        F.w32(0x1c, Mv.ftol(F.i32(0x38) + f64(LIM_BASE)));
        const h = m.i32(m.u32(p + 0x68) + 0x6d8);
        let e;
        if (h > 0xf) {
          e = (h - 0xf) | 0;
          m.w8(p + 0x8af, 1);
        } else {
          e = div(h, 3);
        }
        setA(roll(0xbe4, 2));
        const r2 = roll(0xbb0, 2);
        e = (e - ((r2 + getA()) | 0)) | 0;
        F.w32(0x38, e < 0 ? 0 : e);
      } else {
        const t = div((m.i32(p + 0xbb0) + 2) | 0, 3);
        const h = m.i32(M + 0x6d8);
        const p64 = m.i32(p + 0x64);
        if (h > ((t - p64 + 0x13) | 0)) {
          F.w32(0x38, 100);
        } else if (h < 0xf) {
          F.w32(0x38, div(h, 3));
        } else {
          const v = (Math.imul((h - t + p64) | 0, 2) - 0x1c) | 0;
          F.w32(0x38, v);
          if (v < 0) F.w32(0x38, 0);
          m.w8(p + 0x8af, 1);
          if (m.i32(M + 0x6d8) < 0x12 && p64 !== 0 && m.i32(M + 0x6dc) < ((F.i32(0x20) + 0x190) | 0)) {
            const fl = m.u8(p + 0x5b);
            const y = fl !== 0 ? m.i32(p + 0x78) : 0;
            if (!A.facing(m, p, m.i32(p + 0x80), y, 0xeb, 0)) {
              const ball = m.u32(m.u32(p + 0x68) + 0x68);
              const fl2 = m.u8(p + 0x5b);
              const hd = B.headingDifference(m, m.u16(ball + 0x3eec), fl2 !== 0 ? 0 : 0xb4);
              if (i16(hd) > 0x2d) {
                F.w8(0x13, 1);
                F.w32(0x38, 0);
              }
            }
          }
        }
      }
    }

    // ---- B2: the lateness penalty (F+0x18) --------------------------------------------
    lab(0x91d14b, {});
    {
      const M = m.u32(p + 0x68);
      const old = m.u16(M + 6) < 0xdb;
      const act = m.i32(p + 0x8f4);
      let lim = 300;
      if (LATE5.has(act) || (!old && act === 0x196)) {
        lim = Math.imul((m.i32(M + 0xb0) - m.i32(p + 0x24) + 6) | 0, 0x32);
        if (!(lim < 0x1f4)) lim = 0x1f4;
      }
      if (F.i32(0x14) > lim && !A.winningBall(m, p)) {
        const q = div((F.i32(0x14) - lim) | 0, 0x4b);
        let v = Math.imul(q, q);
        F.w32(0x18, v);
        if (v > 10) {
          v = (div(v, 3) + 10) | 0;
          F.w32(0x18, v);
        }
        const v0 = v;
        if (m.u8(p + 0x8af) === 0) {
          v = (v - roll(F.u8(0x12) !== 0 ? 0xbe4 : 0xbd4, 2)) | 0;
          F.w32(0x18, v);
        }
        const f = div(v0, 5);
        if (!(v > f)) F.w32(0x18, f);
      }
    }

    // ---- B3: the turn the player needs (ebx) ------------------------------------------
    lab(0x91d269, {});
    let ebx;
    if (F.u8(0x12) !== 0) {
      ebx = 0;
    } else if (m.u32(p + 0xac4) !== 0 && m.u8(p + 0x8af) === 0 && m.u8(p + 0x8a2) === 0) {
      ebx = 0;
    } else if (A.winningBall(m, p)) {
      ebx = 0;
    } else {
      const lunge = m.u8(p + 0x8af);
      const M = m.u32(p + 0x68);
      const hp = m.u16(p + 0x50);
      const hb = m.i16(m.u32(M + 0x68) + 0x3eec);
      const hd = i16(B.headingDifference(m, hb, hp));
      if (lunge === 0) {
        const c = (div((0xb4 - hd) | 0, 8) - div(F.i32(0x20), 50)) | 0;
        ebx = c <= 0 ? 0 : c;
        setA(draw(Math.imul((m.i32(p + 0x64) + 10) | 0, 10)));
        const r = roll(A.winningBall(m, p) ? 0xbd0 : 0xbd4, 2);
        if (r > getA()) {
          ebx = 0;
        } else if (m.u8(p + 0x8a2) !== 0 && m.i32(p + 0x8f4) === 0xcd) {
          ebx = div(ebx, (roll(0xbec, 2) + 1) | 0);
        } else {
          ebx = div(ebx, 2);
        }
        const cap = div(m.i32(m.u32(p + 0x68) + 0x6dc), 20);
        if (!(cap >= ebx)) ebx = cap;
      } else {
        setB(hd);
        const r = draw(m.i32(p + 0x344));
        const hd2 = getB();
        const dv = Math.imul((0x1e - r) | 0, 10);
        const a = (0x78 - hd2) | 0;
        ebx = a <= 0 ? 0 : a;
        setA(dv);
        const q = div(F.i32(0x20), dv);
        const e = (div(ebx, 4) - q) | 0;
        const M2 = m.u32(p + 0x68);
        ebx = e <= 0 ? 0 : e;
        if (m.u16(M2 + 6) < 0xdb && ebx > 0xf) return 0;
        if (ebx !== 0) {
          setA(roll(0xbb0, 2));
          setA(Math.imul(roll(0xbb0, 2), getA()));
          const r3 = draw(Math.imul((m.i32(p + 0x64) + 10) | 0, 100));
          if (getA() > r3) {
            ebx = (ebx - div(roll(0xbb0, 2), 2)) | 0;
            if (ebx < 0) ebx = 0;
          }
        }
      }
    }

    // ---- B4: the total cost (edi); too much -> 0x259; a header at the next ticks ----------
    lab(0x91d4a2, { ebx });
    let edi;
    {
      const t = (F.i32(0x18) + ((m.i32(p + 0x64) + ebx + F.i32(0x38)) | 0)) | 0;
      edi = t <= 0 ? 0 : t;
    }
    if (edi > F.i32(0x1c)) return 0x259;
    if (press() > 0x12c) {
      const y = m.i32(p + 0x4c), x = m.i32(p + 0x48);
      if (G.inAttackedBox(m, p, x, y)) {
        setA(draw(0x14));
        if (draw(edi) > getA() && roll(0xb90, 5) !== 0 && pressure(p) === 0) {
          const pt = { x: FBASE + 0x2c, y: FBASE + 0x28, h: FBASE + 0x24, tag: FBASE + 0x30 };
          const bump = k => {
            const M = m.u32(p + 0x68);
            const a = (M + 0x43190 + 4 * ((m.i32(M + 0xb0) + k) | 0)) >>> 0;
            m.w32(a, (m.i32(a) + 1) | 0);
          };
          let M = m.u32(p + 0x68);
          B.pointAt(fm, m.u32(M + 0x68), (m.i32(M + 0xb0) + 1) | 0, pt);
          const py = F.i32(0x28);
          if (py >= 0 && py <= m.i32(p + 0x78)) {
            if (F.i32(0x24) < f64(HIGH_25) && Mv.distanceTo(m, p, F.i32(0x2c), py, 1) < edi) {
              bump(1);
              return 0x259;
            }
            if (roll(0xb90, 5) !== 0) {
              M = m.u32(p + 0x68);
              B.pointAt(fm, m.u32(M + 0x68), (m.i32(M + 0xb0) + 2) | 0, pt);
              if (F.i32(0x24) < f64(HIGH_25) && Mv.distanceTo(m, p, F.i32(0x2c), F.i32(0x28), 1) < edi) {
                bump(2);
                return 0x259;
              }
            }
          }
        }
      }
    }

    lab(0x91d652, { ebx, edi });
    // the shared tails
    const tail500 = () => {
      m.w32(out, (0x190 - Math.imul(edi, 12)) | 0);
      return 0x1f4;
    };
    const tail2c4 = () => {
      setA(draw(m.i32(p + 0x344)));
      setA(Math.imul(roll(0xbd0, 2), getA()));
      setA(Math.imul(roll(0x34c, 2), getA()));
      m.w32(out, (getA() - 400) | 0);
      return 0x2c4;
    };
    // 0091eb76: the man he goes for is the victim if near (from 4.1.5's 0xd2)
    const tail2c3 = () => {
      const q = m.u32(p + 0xac4);
      if (q !== 0 && (m.u16(mt() + 6) < 0xd2 || S.distanceToPerson(m, p, q, 1) <= 10)) {
        m.w8(p + 0x8de, m.u8(m.u32(p + 0xac4) + 0x830));
      }
      return 0x2c3;
    };
    const lungeAdd = n => (m.u8(p + 0x8af) !== 0 ? n : 0);

    if (F.u8(0x12) !== 0) {
      // ---- B5: attacking the box from the spot ---------------------------------------
      if (m.u8(p + 0x8a2) !== 0) {
        let k;
        if (!A.winningBall(m, p)) {
          setA(roll(0xbd4, 2));
          k = m.i32(p + 0xbd4);
        } else {
          setA(roll(0xbd0, 2));
          k = m.i32(p + 0xbd0);
        }
        const r = draw((k + 2) | 0);
        m.w32(out, (Math.imul(r, getA()) - Math.imul(edi, 6)) | 0);
        const h = Mv.randHundredths(m, p, div(press(), 10));
        if (h > ((getA() + 0x14) | 0)) {
          const r2 = (draw(200) + 0x1e) | 0;
          if (A.toGoal(m, p, true) > r2) return 0x2bc;
        }
        return 0x2bd;
      }
      if (holder() !== 0) {
        if (roll(0xb90, 5) === 0) {
          setB(roll(0xb90, 5));
          const v = JC.clearOrFlagged(m, p, holder()) ? Math.imul(getB(), 10) : 0;
          setA(draw((v + 0x28) | 0));
          if (A.stopFigure(m, p, holder()) > getA()) {
            setA(roll(0xbb8, 2));
            const s = A.stopFigure(m, p, 0);
            m.w32(out, (Math.imul(s, getA()) - Math.imul(edi, 6) + 0x1f4) | 0);
            m.w8(p + 0x8de, m.u8(holder() + 0x830));
            return L.chooseFoulType(m, p, holder());
          }
        }
      } else if (m.u16(mt() + 6) >= 0xd2) {
        const q = m.u32(p + 0xac4);
        if (q !== 0 && q !== p && m.u32(q + 0x6c) !== m.u32(p + 0x6c) && m.i32(q + 0x64) < 0x14
            && ((m.i32(q + 0x64) - m.i32(p + 0x64)) | 0) < 10
            && S.distanceToPerson(m, p, q, 1) <= 10 && roll(0xb90, 5) === 0) {
          setB(roll(0xb90, 5));
          const v = JC.clearOrFlagged(m, p, m.u32(p + 0xac4)) ? Math.imul(getB(), 10) : 0;
          setA(draw((v + 0x28) | 0));
          if (A.stopFigure(m, p, m.u32(p + 0xac4)) > getA()) {
            setA(roll(0xbb8, 2));
            const s = A.stopFigure(m, p, 0);
            m.w32(out, (Math.imul(s, getA()) - Math.imul(edi, 6) + 0x1f4) | 0);
            const q2 = m.u32(p + 0xac4);
            m.w8(p + 0x8de, m.u8(q2 + 0x830));
            return L.chooseFoulType(m, p, q2);
          }
        }
      }
      // 0091d93d: the block's score by version
      setA(roll(0xbe0, 2));
      const r0 = getA();
      const ver = m.u16(mt() + 6);
      if (ver >= 0xdb) {
        const r = draw(m.i32(p + 0x344));
        const c = edi > 2 ? edi : 2;
        F.w32(0x38, (r + 1) | 0);
        const q = div(Math.imul(edi, 0x19), (r + 1) | 0);
        let v = (Math.imul((m.i32(p + 0x344) + Math.imul(r0, 4)) | 0, 3) - q) | 0;
        v = (v + div(300, c)) | 0;
        m.w32(out, v);
        m.w32(out, (m.i32(out) - pressure(p)) | 0);
      } else {
        // 4.1.5 0xd2 .. 0xda: 3 x, before 0xd2: 2 x + 500 (both start from -pressure)
        m.w32(out, -pressure(p) | 0);
        F.w32(0x38, edi);
        if (!(edi > 2)) F.w32(0x38, 2);
        const b344 = m.i32(p + 0x344);
        const r = draw(b344);
        const q = div(Math.imul(edi, 0x19), (r + 1) | 0);
        const base = (b344 + Math.imul(getA(), 4)) | 0;
        const c = ver >= 0xd2 ? (Math.imul(base, 3) - q) | 0 : (Math.imul(base, 2) + 0x1f4 - q) | 0;
        const e = div(300, F.i32(0x38));
        m.w32(out, (m.i32(out) + ((c + e) | 0)) | 0);
      }
      {
        const k = i8(m.u8(mt() + 0x59));
        const K = { 1: 200, 2: 100, 3: 300, 4: 400, 5: 800, 6: 300 }[k];
        if (K !== undefined) {
          const r = roll(0xbe0, 2);
          const n = draw(div(K, (r + 1) | 0));
          m.w32(out, (m.i32(out) - n) | 0);
        }
      }
      A.pressureField(m, p, 0x8b8, true);
      setA(roll(0xb90, 5));
      {
        let a = Math.imul(m.i8(p + 0x8b8), 100);
        const c = (m.i32(p + 0x8b0) << 1) | 0;
        if (!(a > c)) a = c;
        if (m.i32(out) < a && m.i32(A.teamList(m, m.u32(p + 0x70), 0) + 0x64) <= 0x14 && getA() !== 0) {
          m.w32(out, (m.i32(out) + 0xc8) | 0);
          return 0x326 - (m.u8(p + 0x8af) !== 0 ? 1 : 0);
        }
      }
      {
        const d = press();
        if (d < 0x96 || (pressure(p) < 0x14 && d < 0x258)) {
          if (roll(0xbe0, 2) !== 0) return 0x321 + lungeAdd(3);
        }
        if (m.i32(out) > 0x3c) return 0x321 + lungeAdd(3);
        const r = roll(0xb90, 5);
        setA(r);
        if (r !== 0) {
          const h = holder();
          if (h !== 0 && m.i32(out) < m.i32(h + 0x9bc)) return 0;
        }
        return 0x322 + lungeAdd(3);
      }
    }

    // ---- B6: a tackle from behind, a block, a long reach ------------------------------
    lab(0x91dc9f, { ebx, edi });
    if (m.u8(p + 0x8af) === 0) {
      const r = roll(0xbd0, 2);
      const thr = (r + Math.imul((0x50 - ebx) | 0, 10)) | 0;
      ebx = press();
      if (((Math.imul(edi, edi) + ebx) | 0) > thr && holder() === 0) return edi >= 4 ? 0 : 0x2bc;
    }
    lab(0x91dcfb, { edi });
    if (holder() === 0 && !A.winningBall(m, p)) {
      const g = A.toGoal(m, p, false);
      if (g < 0x78) {
        const y = m.u8(p + 0x5b) !== 0 ? m.i32(p + 0x78) : 0;
        if (A.facing(m, p, m.i32(p + 0x80), y, 0x3c, 0)) {
          setA(draw(100));
          if (draw(g) < getA()) {
            const h = m.i32(mt() + 0x6d8);
            const k = (0xf - div(Math.imul(div(m.i32(p + 0xbf0), 2), 10), 10)) | 0;
            F.w32(0x38, h);
            if (h > k && h < f64(HIGH_18)) {
              m.w32(out, (Math.imul(m.i32(p + 0xbe8), m.i32(p + 0x344)) - Math.imul(edi, 12)) | 0);
              return 0x2c1;
            }
          }
        }
      }
    }
    lab(0x91dde3, { edi });
    if (m.u8(p + 0x8af) === 0 && press() > 0x2bc) {
      const pr = pressure(p);
      setB(pr);
      const r = draw(pr);
      F.w32(0x38, r);
      const c = (0x258 - div(Math.imul(edi, 10), 10) - r) | 0;
      if (div(press(), 10) > c) {
        let k;
        if (!A.winningBall(m, p)) {
          setA(roll(0xbd4, 2));
          k = 0xbd4;
        } else {
          setA(roll(0xbd0, 2));
          k = 0xbd0;
        }
        const v = Math.imul(roll(k, 2), getA());
        setA(v);
        m.w32(out, (v - Math.imul(edi, edi)) | 0);
        const h = holder();
        if (h !== 0 && m.u32(h + 0x6c) !== m.u32(p + 0x6c)) {
          A.moraleChange(m, p, m.i32(mt() + 0xa0e00));
          return 0x385 - (edi !== 0 ? 1 : 0);
        }
        const y = m.i32(p + 0x4c), x = m.i32(p + 0x48);
        if (!G.inAttackedBox(m, p, x, y) || m.i32(p + 0x64) >= 10 || roll(0xb90, 5) === 0
            || roll(0xbd0, 2) === 0) return 0x2bc;
        m.w32(out, -1000);
        return 0x2c3;
      }
    }

    // ---- B7: the block in the box -------------------------------------------------------
    lab(0x91df60, { edi });
    if (F.u8(0x13) !== 0) {
      setA(A.rollBa0(m, p));
      if (A.toGoal(m, p, false) < Math.imul(getA(), 10)) return tail2c4();
      if (P.closesDown(m, p, 0) || S.ownBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c))) {
        if (getA() > roll(0xbb0, 2)) {
          setB(draw(100));
          if (roll(0xba8, 2) > getB()) {
            const M = m.u32(p + 0x68);
            const x = m.i32(p + 0x48);
            m.w32(p + 0x9c4, 1);
            m.w32(p + 0x988, m.i32(M + 0xb0));
            const y = m.i32(p + 0x4c);
            m.w32(p + 0x98c, x);
            m.w32(p + 0x990, y);
            if ((PC.choosePass(m, p, (M + 0x15c) >>> 0, 0) & 0xff) === 0) return tail2c4();
          } else {
            return tail2c4();
          }
        }
      }
    }

    // ---- B8: the lunge: an opponent near enough to foul, else a long tackle -------------
    lab(0x91e0f2, { edi });
    if (m.u8(p + 0x8af) !== 0) {
      const t = m.u32(p + 0x70);
      const n = m.i32(t + 0x568);
      const end = (t + 0x534 + 4 * n) >>> 0;
      F.w32(0x20, end);
      for (let a = (t + 0x534) >>> 0; a < end; a = (a + 4) >>> 0) {
        if (m.i32(m.u32(a) + 0x64) >= 0x14) break;
        setA(R.randRangeLogged(m, p, -10, 10));
        setB(R.randRangeLogged(m, p, -10, 10));
        const q = m.u32(a);
        const qb = m.i32(q + 0xbb0);
        const q64 = m.i32(q + 0x64);
        F.w32(0x38, qb);
        const lhs = (q64 - div((qb + 2) | 0, 3) - qb - getB() - 0x13) | 0;
        F.w32(0x38, lhs);
        const pb = div((m.i32(p + 0xbb0) + 2) | 0, 3);
        const rhs = (edi - pb - m.i32(p + 0xbb0) - getA() - 0x13) | 0;
        if (rhs < lhs) continue;
        if (F.u8(0x11) !== 0 && roll(0xb90, 5) !== 0) continue;
        setA(draw(0x28));
        if (A.stopFigure(m, p, m.u32(a)) > getA()) {
          setA(Math.imul(roll(0xbb8, 2), 10));
          m.w32(out, (getA() - Math.imul(edi, 6) + 0x1f4) | 0);
          m.w8(p + 0x8de, m.u8(m.u32(a) + 0x830));
          return L.chooseFoulType(m, p, m.u32(a));
        }
      }
      if (F.u8(0x11) !== 0) {
        if (L.rollC38(m, p) === 0 && roll(0xb90, 5) === 0) {
          setA(draw(0x5dc));
          if (pressure(p) > getA()) return tail500();
        }
      } else if (L.rollC38(m, p) === 0) {
        setA(draw(Math.imul(m.u8(m.u32(p + 0xc60) + 0x19) + 1, 0x1388)));
        if (pressure(p) > getA()) return tail500();
      }
      const r = roll(0xbb0, 2);
      const v = (div(m.i32(p + 0xbb0), 2) + r + 5) | 0;
      setA(v);
      const e = (v - edi) | 0;
      m.w32(out, Math.imul(Math.imul(e >= 0 ? 1 : -1, e), e));
      return 0x2be;
    }

    // ---- B9: the player is set to win the ball back (+0x8a2) ------------------------------
    lab(0x91e3ca, { edi });
    if (m.u8(p + 0x8a2) !== 0) {
      if (m.i32(mt() + 0x6d8) > 5) {
        if (F.u8(0x11) !== 0) {
          if (L.rollC38(m, p) === 0 && roll(0xb90, 5) === 0) {
            setA(draw(0x5dc));
            if (pressure(p) > getA()) return tail500();
          }
        } else if (L.rollC38(m, p) === 0) {
          setA(draw(0x1388));
          if (pressure(p) > getA()) return tail500();
        }
      }
      const k = A.winningBall(m, p) ? m.i32(p + 0xbd0) : m.i32(p + 0xbd4);
      const r = draw(Math.imul(k, k));
      setA(r);
      m.w32(out, (r - Math.imul(edi, edi)) | 0);
      pressure(p);
      const c = (pressure(p) * 2 - m.i32(p + 0xbb8)) | 0;
      if (c > 0) {
        const c2 = (pressure(p) * 2 - m.i32(p + 0xbb8)) | 0;
        m.w32(out, (m.i32(out) - c2) | 0);
      } else {
        m.w32(out, m.i32(out));
      }
      return 0x2bd;
    }

    // ---- B10: an opponent holds the ball ------------------------------------------------
    lab(0x91e518, { edi });
    {
      const h0 = holder();
      if (h0 !== 0 && m.u32(h0 + 0x6c) !== m.u32(p + 0x6c)) {
        m.w32(out, roll(0xbdc, 2));
        m.w32(out, Math.imul(Math.imul(draw(m.i32(p + 0x344)), m.i32(out)), edi));
        let h = holder();
        setA(R.randLogged(m, h, (m.i32(h + 0xbb8) + 2) | 0));
        h = holder();
        setA(Math.imul(R.randLogged(m, h, (m.i32(h + 0x34c) + 2) | 0), getA()));
        setA(Math.imul(draw(edi), getA()));
        m.w32(out, (m.i32(out) - getA()) | 0);
        m.w32(p + 0x8cc, 0x385 - (edi !== 0 ? 1 : 0));
        h = holder();
        const r = R.randRangeLogged(m, p, -200, 500);
        if (m.i32(h + 0x9bc) > r) {
          let v;
          if (JC.clearOrFlagged(m, p, holder())) v = Math.imul(roll(0xb90, 5), 10);
          else if (F.u8(0x11) !== 0) v = Math.imul(roll(0xb90, 5), 10);
          else v = 0;
          setB(v);
          setA(draw((v + 0x28) | 0));
          if (A.stopFigure(m, p, holder()) > getA()) {
            setB(roll(0xbb8, 2));
            m.w32(out, (Math.imul(A.stopFigure(m, p, 0), getB()) + 0x1f4) | 0);
            setA(draw(edi));
            h = holder();
            setA(Math.imul(R.randLogged(m, h, (m.i32(h + 0xbb8) + 2) | 0), getA()));
            h = holder();
            setA(Math.imul(R.randLogged(m, h, (m.i32(h + 0x34c) + 2) | 0), getA()));
            m.w32(out, (m.i32(out) - getA()) | 0);
          }
        }
        setA(draw(0x28));
        if (roll(0xbb8, 2) > getA()) {
          h = holder();
          const hq = m.u16(h + 0x50), hp = m.u16(p + 0x50);
          if (i16(B.headingDifference(m, hp, hq)) < 0x14) {
            h = holder();
            const hy = m.i32(h + 0x4c), hx = m.i32(h + 0x48), py = m.i32(p + 0x4c), px = m.i32(p + 0x48);
            if (B.distanceBetween(px, py, hx, hy) === 10) {
              m.w32(out, roll(0xbb8, 2));
              m.w32(out, (Math.imul(roll(0xbb8, 2), m.i32(out)) - 0xc8) | 0);
              m.w32(p + 0x8cc, 0x386);
            }
          }
        }
        if (A.toGoal(m, p, true) > ((div(m.i32(out), 8) + 0x78) | 0)) {
          setA(roll(0xb90, 5));
          ebx = L.rollBb4(m, p);
          setB(ebx);
          if (L.instruction64(m, p, 0x1000, 0x400)) {
            ebx = (ebx - 0x14) | 0;
            setB(ebx);
          } else if (L.instruction64(m, p, 0x4000, 0x800)) {
            ebx = (ebx + 0x14) | 0;
            setB(ebx);
          }
          const f = A.flag882Any(m, p, 6);
          const t = getA();
          if (f !== 0 && t !== 0) {
            ebx = div(ebx, 3);
            setB(ebx);
          } else if ((m.u8(p + 0x882) & 0x38) !== 0 && ebx > 5) {
            ebx = (ebx * 2) | 0;
            setB(ebx);
          }
          const c = (Math.imul(t, 4) - div(m.i32(out), 3) + div(edi, 2)) | 0;
          if (!(ebx > c)) {
            // 0091e878
            let far;
            if (A.flag882Any(m, p, 6) === 0 && m.i32(out) >= 0x12c) {
              far = F.u8(0x11) !== 0;
            } else if (F.u8(0x11) !== 0) {
              far = true;
            } else {
              far = false;
              if (edi !== 0) {
                if (m.i32(out) < ((m.i32(holder() + 0x9bc) + 0xc8) | 0)) return 0;
                if (i8(A.pressureField(m, holder(), 0x8b8, true)) > 2) return 0;
                if (pressure(holder()) > 100) return 0;
              }
            }
            if (far && m.i32(out) < 0x32) {
              const q = holder();
              const g = A.toGoal(m, q, false);
              if (m.i32(out) < ((m.i32(q + 0x9bc) + Math.imul(g, 20) - 0x1c2) | 0)) return 0;
            }
            if (roll(0xb90, 5) !== 0 && m.i32(out) < ((m.i32(holder() + 0x9bc) + 0x96) | 0)) return 0;
          }
        }
        A.moraleChange(m, p, m.i32(mt() + 0xa0e00));
        const v = m.u8(holder() + 0x830);
        const code = m.i32(p + 0x8cc);
        m.w8(p + 0x8de, v);
        return code;
      }
    }

    // ---- B11: going for an opponent near enough (+0xac4) ---------------------------------
    lab(0x91e975, { edi });
    {
      const q = m.u32(p + 0xac4);
      if (q !== 0 && q !== p && m.u32(q + 0x6c) !== m.u32(p + 0x6c) && m.i32(q + 0x64) < 0x14
          && ((m.i32(q + 0x64) - m.i32(p + 0x64)) | 0) < 10) {
        m.w32(out, roll(0xbdc, 2));
        m.w32(out, Math.imul(Math.imul(draw(m.i32(p + 0x344)), m.i32(out)), edi));
        let q1 = m.u32(p + 0xac4);
        setA(R.randLogged(m, q1, (m.i32(q1 + 0xbb8) + 2) | 0));
        q1 = m.u32(p + 0xac4);
        setA(Math.imul(R.randLogged(m, q1, (m.i32(q1 + 0x34c) + 2) | 0), getA()));
        setA(Math.imul(draw(edi), getA()));
        {
          let d = m.i32(m.u32(p + 0xac4) + 0x64);
          if (d < 1) d = 1;
          setA(div(getA(), d));
        }
        m.w32(out, (m.i32(out) - getA()) | 0);
        let to = 0;  // 1: 0091eb5f, 2: 0091f194, 3: 0091eb76 after an early score
        if ((edi !== 0 || (m.u8(p + 0x882) & 1) !== 0) && m.i32(p + 0x64) < 10) {
          F.w32(0x38, roll(0xb90, 5));
          F.w32(0x20, roll(0xbd0, 2));
          setA(Mv.randHundredths(m, p, div(press(), 10)));
          const o = m.i32(out);
          if (o < -0x96 && press() > 0x15e && ownEnd300() && getA() > ((F.i32(0x20) + 0x14) | 0)) {
            m.w32(out, (o - Math.imul(m.i32(p + 0x64), m.i32(p + 0x64)) + 0xc8) | 0);
            return tail2c3();
          }
          to = afterScore();
        }
        if (to === 1) return toEb5f();
        if (to === 2) return toF194();
        // 0091ec28
        lab(0x91ec28, { edi });
        {
          const q2 = m.u32(p + 0xac4);
          m.w32(p + 0x8cc, 0x385 - (edi !== 0 ? 1 : 0));
          const r = R.randRangeLogged(m, p, -200, 500);
          if (m.i32(q2 + 0x9bc) > r) {
            let v;
            if (JC.clearOrFlagged(m, p, q2)) v = Math.imul(roll(0xb90, 5), 10);
            else if (F.u8(0x11) !== 0) v = Math.imul(roll(0xb90, 5), 10);
            else v = 0;
            setB(v);
            setA(draw((v + 0x28) | 0));
            if (A.stopFigure(m, p, m.u32(p + 0xac4)) > getA()) {
              setB(roll(0xbb8, 2));
              m.w32(out, (Math.imul(A.stopFigure(m, p, 0), getB()) + 0x1f4) | 0);
              setA(draw(edi));
              let q3 = m.u32(p + 0xac4);
              setA(Math.imul(R.randLogged(m, q3, (m.i32(q3 + 0xbb8) + 2) | 0), getA()));
              q3 = m.u32(p + 0xac4);
              setA(Math.imul(R.randLogged(m, q3, (m.i32(q3 + 0x34c) + 2) | 0), getA()));
              m.w32(out, (m.i32(out) - getA()) | 0);
              m.w32(p + 0x8cc, L.chooseFoulType(m, p, m.u32(p + 0xac4)));
            }
          }
        }
        setA(draw(0xc8));
        if (roll(0xbb8, 2) > getA()) {
          const q4 = m.u32(p + 0xac4);
          const hq = m.u16(q4 + 0x50), hp = m.u16(p + 0x50);
          if (i16(B.headingDifference(m, hp, hq)) < 0x14) {
            const q5 = m.u32(p + 0xac4);
            const qy = m.i32(q5 + 0x4c), qx = m.i32(q5 + 0x48), py = m.i32(p + 0x4c), px = m.i32(p + 0x48);
            if (B.distanceBetween(px, py, qx, qy) === 10) {
              m.w32(out, roll(0xbb8, 2));
              m.w32(out, (Math.imul(roll(0xbb8, 2), m.i32(out)) - 0xc8) | 0);
              m.w32(p + 0x8cc, 0x386);
            }
          }
        }
        if (A.toGoal(m, p, true) > ((div(m.i32(out), 8) + 0x78) | 0) && (m.u8(p + 0x882) & 1) === 0
            && !LATE5.has(m.i32(p + 0x8f4))) {
          setA(roll(0xb90, 5));
          setA(Math.imul(roll(0xb90, 5), getA()));
          ebx = L.rollBb4(m, p);
          setB(ebx);
          if (L.instruction64(m, p, 0x1000, 0x400)) {
            ebx = div(ebx, 2);
            setB(ebx);
          } else if (L.instruction64(m, p, 0x4000, 0x800)) {
            ebx = (ebx + 10) | 0;
            setB(ebx);
          }
          if (!(ebx > ((Math.imul(getA(), 3) + 0xf) | 0))) {
            let far;
            if (A.flag882Any(m, p, 6) === 0 && m.i32(out) >= 0x12c) {
              far = F.u8(0x11) !== 0;
            } else if (F.u8(0x11) !== 0) {
              far = true;
            } else {
              far = false;
              if (edi !== 0) {
                if (i8(A.pressureField(m, m.u32(p + 0xac4), 0x8b8, true)) > 2) return 0;
                if (pressure(m.u32(p + 0xac4)) > 100) return 0;
              }
            }
            if (far && m.i32(out) < Math.imul((A.toGoal(m, m.u32(p + 0xac4), false) - 0x14) | 0, 20)) return 0;
            if (roll(0xb90, 5) !== 0) return 0;
          }
        }
        A.moraleChange(m, p, m.i32(mt() + 0xa0e00));
        const v = m.u8(m.u32(p + 0xac4) + 0x830);
        const code = m.i32(p + 0x8cc);
        m.w8(p + 0x8de, v);
        return code;
      }
    }

    // ---- B12: nobody to go for: a plain tackle ---------------------------------------------
    lab(0x91efba, { edi });
    if (F.u8(0x11) !== 0 && m.i32(mt() + 0x6d8) > 5 && L.rollC38(m, p) < 2 && roll(0xb90, 5) === 0) {
      setA(draw(0x5dc));
      if (pressure(p) > getA()) return tail500();
    }
    {
      const k = A.winningBall(m, p) ? m.i32(p + 0xbd0) : m.i32(p + 0xbd4);
      const r = draw(Math.imul(k, k));
      setA(r);
      m.w32(out, (r - Math.imul(edi, edi)) | 0);
    }
    if ((edi !== 0 || (m.u8(p + 0x882) & 1) !== 0) && m.i32(p + 0x64) < 10) {
      F.w32(0x38, roll(0xb90, 5));
      F.w32(0x20, roll(0xbd0, 2));
      const h = Mv.randHundredths(m, p, div(press(), 10));
      setA(h);
      const o = m.i32(out);
      if (o < -0x96 && press() > 0x15e && ownEnd300() && h > ((F.i32(0x20) + 0x14) | 0)) {
        m.w32(out, (o - Math.imul(m.i32(p + 0x64), m.i32(p + 0x64)) + 0xc8) | 0);
        return tail2c3();
      }
      const to = afterScore();
      if (to === 1) return toEb5f();
      if (to === 2) return toF194();
    }
    lab(0x91f1ab, {});
    {
      const q = m.u32(p + 0xac4);
      if (q !== 0 && (A.winningBall(m, p) || m.u8(q + 0x8a2) !== 0)
          && ((Math.imul(m.i32(q + 0x64), m.i32(q + 0x64)) + m.i32(out)) | 0) < 0 && roll(0xbdc, 2) !== 0) return 0;
    }
    {
      const M = m.u32(p + 0x68);
      const ball = m.u32(M + 0x68);
      if (m.i32(ball + 8) > m.i32(ball + 0x3f20)) {
        const s = m.u32(M + 0x42414);
        if (s !== 0 && m.u32(M + 0x42420) === s && m.u32(s + 0x6c) === m.u32(p + 0x70)) return 0x2bf;
        const t = m.u32(M + 0x42410);
        if (t !== 0 && m.u32(M + 0x14c) !== 0 && m.u32(t + 0x6c) === m.u32(p + 0x70)) return 0x2bf;
      }
      return 0x2c0;
    }

    // 0091eb3e / 0091f0f3 .. : after the early score, which tail (0: none)
    function afterScore() {
      if (ownEnd300() && pressure(p) > ((0x3c - F.i32(0x38)) | 0)) return 1;
      if (P.closesDown(m, p, 0) && m.i32(out) < 0x12c && A.nearOwnEnd(m, p, m.i32(p + 0x4c), 0x1c2)
          && m.i32(A.pressureField(m, p, 0x8b4, false) + 0x64) <= 0x14 && F.i32(0x38) !== 0) return 1;
      if (ownEnd300() && m.i32(out) < ((Math.imul(F.i32(0x1c), 5) - 0x64) | 0)
          && press() > Math.imul((Math.imul(F.i32(0x20), 5) + 0xaf) | 0, 2)) return 2;
      return 0;
    }
    function toEb5f() {
      const k = m.i32(p + 0x64);
      edi = m.i32(out);
      edi = (edi + ((0xc8 - Math.imul(k, k)) | 0)) | 0;
      m.w32(out, edi);
      return tail2c3();
    }
    function toF194() {
      const k = m.i32(p + 0x64);
      m.w32(out, (m.i32(out) - Math.imul(k, k) + 0xc8) | 0);
      return tail2c3();
    }
  }

  const api = { chooseChallenge, Frame, FBASE, PROBE_REGS };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMFourDRoot = api;
})(this);
