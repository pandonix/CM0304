// W2-FX: the fixture's crowd function 007b31a0 (docs/game-day.md, W2-FX)
// and the functions under it, ported from cm0304.exe 4.1.5 by its
// disassembly. play_fixture 0061a7e0 reaches it through 00616980 ->
// 007b4840 (game-day-md2.js), which calls it on the fixture with the
// fixture's +0x54 as the out pointer.
//
// 007b31a0 (thiscall on the FIXTURE; out; ret 4) works out two numbers for
// the home side and the away side from the clubs (+0x10, +0x18), the
// competition (+4), the stadium (+8) and the two clubs' grounds
// (0074d2e0), with the two factors of 007b25c0 and 007b2350, then takes a
// random part off each (00982790 on 00eee510). When out is set it gets the
// sum and both numbers (+0, +4, +8). eax is the sum; 0x7530 when a club is
// missing (out not written).
//
// x87: the game runs with the precision control at 53 bits, so each
// operation rounds to a double as JS does. _ftol (00a40030) truncates
// toward zero and keeps the low dword of the 64-bit result. Comparisons
// follow fnstsw: `test ah, 5; jp` skips when st >= x (or unordered),
// `test ah, 0x41; jne` skips when st <= x (or unordered); so the clamps
// below are `x < K` and `x > K`, both false for a NaN. Constants are read
// from .rdata by address.
//
// Conventions as in game-day-md2.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp (R.sp when called: the return-address
// slot); callees are entered at the original's esp for the call. The
// frames' locals are kept in JS variables (nothing after these functions
// reads their dead stack); out pointers into the caller's frame are written
// to memory. Branches save 222's day does not take are ported from the
// disassembly and marked "untested". Registered through game-load.js's
// PORTS.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat } = B;

  const u32 = v => v >>> 0;
  const i8 = v => (v << 24) >> 24;
  const i16 = v => (v << 16) >> 16;
  const i32 = v => v | 0;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  // _ftol (00a40030): toward zero, the low dword of the 64-bit integer
  // (out of range or NaN: the integer indefinite, low dword 0)
  function ftol(x) {
    if (!Number.isFinite(x) || Math.abs(x) >= 9223372036854775808) return 0;
    const t = Math.trunc(x);
    if (Math.abs(t) < 2147483648) return t | 0;
    return Number(BigInt.asIntN(64, BigInt(t)) & 0xffffffffn) | 0;
  }
  const dv = new DataView(new ArrayBuffer(8));
  function f64(m, a) {
    dv.setUint32(0, m.u32(u32(a)), true);
    dv.setUint32(4, m.u32(u32(a + 4)), true);
    return dv.getFloat64(0, true);
  }
  function wf64(m, a, x) {
    dv.setFloat64(0, x, true);
    m.w32(u32(a), dv.getUint32(0, true));
    m.w32(u32(a + 4), dv.getUint32(4, true));
  }
  function f32(m, a) {
    dv.setUint32(0, m.u32(u32(a)), true);
    return dv.getFloat32(0, true);
  }
  const lohi = x => { dv.setFloat64(0, x, true); return [dv.getUint32(0, true), dv.getUint32(4, true)]; };
  // signed division of a word by 500 (the 0x10624dd3 multiply, sar 5),
  // its low byte signed
  const per500 = w => i8(Math.trunc(i16(w) / 500));

  const RNG = 0x00982790, RNG_OBJ = 0x00eee510;

  // ---------------------------------------------------------------------
  // small callees
  // ---------------------------------------------------------------------

  // 00423240, 00423290, 004232e0, 00414590 (thiscall; out; ret 4): a date
  // pair copied out of this at +o: [out] = dword +o, +4 and +0xc the
  // vftable 00ab53bc, the words +8, +0xa, +0x10, +0x12 from +o+8 ... ; eax =
  // out. 007b31a0 compares the first dword.
  for (const [addr, o] of [[0x00423240, 0x20], [0x00423290, 0x48], [0x004232e0, 0x5c], [0x00414590, 0x34]]) {
    def(addr, 1, 'u32', (R, t, out) => {
      const m = R.m;
      t = u32(t); out = u32(out);
      m.w32(out, m.u32(u32(t + o)));
      m.w32(u32(out + 4), 0x00ab53bc);
      m.w16(u32(out + 8), m.u16(u32(t + o + 8)));
      m.w16(u32(out + 0xa), m.u16(u32(t + o + 0xa)));
      m.w32(u32(out + 0xc), 0x00ab53bc);
      m.w16(u32(out + 0x10), m.u16(u32(t + o + 0x10)));
      m.w16(u32(out + 0x12), m.u16(u32(t + o + 0x12)));
      return out;
    });
  }

  // 00977160 (thiscall): 00976090 on this; al = 1 when its ax is 7 or 1
  // (the rest of eax is 00976090's)
  def(0x00977160, 0, 'u32', (R, t) => {
    const v = u32(at(R, u32(R.sp - 4), 0x00976090, t));
    const w = v & 0xffff;
    return u32((v & 0xffffff00) | (w === 7 || w === 1 ? 1 : 0));
  });

  // 00755a80 (thiscall on a club): the first item of the list +0x58 when
  // the count byte +0x60 is positive (vf +0x24 with 0), else 0; then a
  // tail jump to 0074f9c0 on it. eax = 0 when the count byte is 0.
  def(0x00755a80, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    const c = i8(m.u8(u32(t + 0x60)));
    if (c === 0) return 0;
    const first = c > 0 ? u32(vat(R, u32(E - 8), u32(t + 0x58), 0x24, 0)) : 0;     // c < 0 untested
    return u32(at(R, E, 0x0074f9c0, first));
  });

  // 007558c0 (thiscall on a club; other; ret 4): al = 0 unless both clubs'
  // vf +0x34 give the same non-zero object; then that object's vf +0x2c
  // with the first items of the two lists +0x58 (0 when a count byte +0x60
  // is not positive), the other's first
  def(0x007558c0, 1, 'u32', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    if (o === 0) return 0;                                                       // untested
    const X = u32(E - 0xc);
    const a = u32(vat(R, u32(X - 4), t, 0x34));
    const b = u32(vat(R, u32(X - 4), o, 0x34));
    if (a === 0 || b === 0 || a !== b) return 0;                                 // eax's high bytes: b's (only al is read)
    const first = c => (i8(m.u8(u32(c + 0x60))) > 0 ? u32(vat(R, u32(X - 8), u32(c + 0x58), 0x24, 0)) : 0);
    const st = first(t);
    const ot = first(o);
    return u32(vat(R, u32(X - 0xc), a, 0x2c, ot, st));
  });

  // 0074d3d0 (thiscall on a club): al = 1 when +0x20 is 3 or 13..17 (the
  // rest of eax is +0x20's)
  def(0x0074d3d0, 0, 'u32', (R, t) => {
    const v = R.m.u32(u32(t + 0x20));
    const k = v | 0;
    return u32((v & 0xffffff00) | (k === 3 || (k > 0xc && k <= 0x11) ? 1 : 0));
  });
  // 0074ec30 (thiscall on a club; its vf +0x18): al = 0 when +0x20 is 0;
  // 1 when the object +0x30 is set and its vf +0x30 says so; else a tail
  // jump to 0074d3d0
  def(0x0074ec30, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    if (m.u32(u32(t + 0x20)) === 0) return 0;
    const o = m.u32(u32(t + 0x30));
    if (o !== 0) {
      const v = u32(vat(R, u32(E - 8), o, 0x30));
      if ((v & 0xff) !== 0) return u32((v & 0xffffff00) | 1);
    }
    return u32(at(R, E, 0x0074d3d0, t));
  });

  // 007bb850 (ACTUAL_COMP, a virtual with one argument, ret 4): eax = +0x84
  def(0x007bb850, 1, 'u32', (R, t) => R.m.u32(u32(t + 0x84)));

  // 00752d10 (thiscall on a club; club; ret 4): over the entries of the
  // list +0x64 (count byte +0x6c, vf +0x1c with the index; the pushed dword
  // is this with its low byte the index), the first whose type byte is 5 or
  // 6 and whose +4 is the club: al = its byte +2 (the rest of eax the
  // entry's address); none: al = 0 over the last entry's address (W2-EAX)
  def(0x00752d10, 1, 'u32', (R, t, club) => {
    const m = R.m, E = R.sp;
    t = u32(t); club = u32(club);
    const X = u32(E - 0x14);
    let eax = (R.regs && R.regs.eax != null ? R.regs.eax >>> 0 : 0);
    for (let i = 0; i < i8(m.u8(u32(t + 0x6c))); i = i8(i + 1)) {
      const e = u32(vat(R, u32(X - 8), u32(t + 0x64), 0x1c, u32((t & 0xffffff00) | (i & 0xff))));
      eax = e;
      const k = m.u8(e);
      if ((k === 5 || k === 6) && m.u32(u32(e + 4)) === club) return u32((e & 0xffffff00) | m.u8(u32(e + 2)));
    }
    return u32(eax & ~0xff);           // xor al, al over the last entry's address (entry eax when the count is <= 0)
  });

  // ---------------------------------------------------------------------
  // Untested: v above the 00bf33a0 limit (007b2410), both grounds the same
  // (007b248f), a missing place (007b24c0).
  // 007b2350 (thiscall on the FIXTURE; place a, place b, double v;
  // ret 0x10): a factor from the distance between the two places (floats
  // +0x24, +0x28), returned in st(0) (here: a JS number)
  // ---------------------------------------------------------------------
  def(0x007b2350, 4, 'f64', (R, t, a, b, vlo, vhi) => {
    const m = R.m, E = R.sp;
    const K = addr => f64(m, addr);
    t = u32(t); a = u32(a); b = u32(b);
    if (a === 0 || b === 0) return K(0x00adb628);
    const X = u32(E - 0x24);
    const g = u32(at(R, u32(X - 4), 0x0074d2f0, m.u32(u32(t + 0x10))));
    const q14 = i8(m.u8(u32(g + 0xa4)));
    const dy = f32(m, u32(a + 0x28)) - f32(m, u32(b + 0x28));
    const dx = f32(m, u32(a + 0x24)) - f32(m, u32(b + 0x24));
    const d = Math.sqrt(dx * dx + dy * dy);
    const x = K(0x00ab62b8) - d * K(0x00c21418);
    let r = x * x;
    if (d > K(0x00ab5ee0) && q14 !== K(0x00ab62b8)) {
      const y = q14 + K(0x00ab62b8);
      r = r / (y * y);
    }
    dv.setUint32(0, u32(vlo), true);
    dv.setUint32(4, u32(vhi), true);
    let v = dv.getFloat64(0, true);
    if (v > K(0x00bf33a0)) {
      v = K(0x00ab62b8) - (K(0x00beda48) - v) * K(0x00adb5d8);
      wf64(m, u32(E + 0xc), v);                    // the argument slot holds it
      if (r < v) return v;
    }
    if (i8(m.u8(u32(t + 0x4f))) === 9 && r < K(0x00ab6eb0)) return K(0x00ab6eb0);
    if (r < K(0x00adb640)) {
      const a1 = u32(at(R, u32(X - 4), 0x0074d2f0, m.u32(u32(t + 0x18))));
      const a2 = u32(at(R, u32(X - 4), 0x0074d2f0, m.u32(u32(t + 0x10))));
      if (a1 === a2) return K(0x00adb640);
    }
    if (r < K(0x00bf8d40)) return K(0x00bf8d40);
    return r;
  });

  // ---------------------------------------------------------------------
  // Untested (not run by the original in any case): the level clamps to 1,
  // the away level 9..10 (007b2748), the competition word >= 0xa below
  // 0x10 (007b27d2) and its 0x14 rules (007b27e1..007b2808), some of the
  // level deductions (007b287e..007b28c9), the q clamps that bite
  // (007b28ee, 007b2907), the side ratio > 0x11 (007b297b), no ground
  // (007b29bb, 007b2a44), and the kind floors that need an object at +0x3c
  // / +0x40 of type 0x12, 0x14 or 0x15 (007b2a74..007b2e3c).
  // 007b25c0 (thiscall on the FIXTURE; home, away, out0, out1; ret
  // 0x10): one factor per side (doubles to out0, out1). Both 1.0 when
  // either club's +0x20 is set.
  // ---------------------------------------------------------------------
  def(0x007b25c0, 4, 'u32', (R, t, home, away, out0, out1) => {
    const m = R.m, E = R.sp;
    const K = addr => f64(m, addr);
    t = u32(t); home = u32(home); away = u32(away);
    const ONE = K(0x00ab62b8);
    if (m.u32(u32(home + 0x20)) !== 0 || m.u32(u32(away + 0x20)) !== 0) {
      wf64(m, out0, ONE);
      wf64(m, out1, ONE);
      return home;                                                              // eax still holds home
    }
    // the body's esp: ebp = E-4, aligned down to 8, then 0x2c and 3 pushes
    const X = u32((((E - 4) & ~7) - 0x2c - 0xc) >>> 0);
    const C = u32(X - 4);                                    // callee entry for calls without arguments
    const comp = m.u32(u32(t + 4));
    const g1 = m.u32(u32(away + 0x30));                     // s20
    const g0 = m.u32(u32(home + 0x30));                     // s24
    let s12 = per500(m.u16(u32(home + 0x48)));
    let s10 = per500(m.u16(u32(away + 0x48)));
    if (s12 < 1) s12 = 1;
    if (s10 < 1) s10 = 1;
    let f13 = 0;
    const slot = [0, 0];
    const kind = () => i8(m.u8(u32(t + 0x4f)));
    const id = p => u32(vat(R, C, p, 8));
    const is = (o, v) => { const p = m.u32(u32(t + o)); return p !== 0 && id(p) === v; };
    for (let dl = 0; dl < 2; dl++) {
      const cl = s10;
      // the competition's level word +0x60, at least 1.0
      if (comp !== 0) {
        slot[dl] = i16(m.u16(u32(comp + 0x60)));
        if (!(slot[dl] >= ONE)) slot[dl] = ONE;
      } else slot[dl] = ONE;
      if (cl > 8) {
        const go = s12 * K(0x00adb5c8) < cl || s10 > 0xf;
        if (go) {
          f13 = 1;
          if (dl === 0) {
            if (slot[0] < K(0x00aff000)) slot[0] = K(0x00aff000);
            else slot[0] = i8(ftol(slot[0] + K(0x00ab5ec0)));
          } else if (s10 > 0xa) {
            if (cl - 9 > slot[1]) slot[1] = i8(s10 - 9);
          } else slot[1] = i8(ftol(slot[1] + ONE));                              // untested (cl > 8 and <= 10)
        }
      }
      let q;
      if (comp === 0 || (u32(vat(R, C, comp, 0x30)) & 0xff) !== 0) q = K(0x00ab5ee0);
      else {
        q = i8(m.u8(u32(t + 0x4a))) - i8(m.u8(u32(comp + 0x78)));
        const k = m.u8(u32(t + 0x4f));
        if (k === 7 || k === 9 || k === 5) slot[dl] += K(0x00ab5ec0);
        const lv = i16(m.u16(u32(comp + 0x60)));
        if (lv < 0x10) {
          slot[dl] -= lv < 0xa ? K(0x00ab5ec0) : ONE;
          if (is(0x3c, 0x14) || is(0x40, 0x14)) slot[dl] += K(0x00ab5ec0);
          if (s10 + s12 < 0xe) slot[dl] -= ONE;
          if (dl === 1) {
            if (s10 < 0xc) slot[1] -= K(0x00ab5ec0);
            else if (s10 < 0x10) slot[1] -= ONE;
          }
        } else {
          if (s10 + s12 < 0x19) slot[dl] -= ONE;
          if (dl === 0) {
            if (s12 < 0xa && s10 < 6) slot[0] -= K(0x00bfc7a8);
            else if (s10 < 0xa) slot[0] -= K(0x00ab5ec0);
            else if (s10 < 0xe) slot[0] -= ONE;
          } else {
            if (s10 < 8) slot[1] -= K(0x00ab5ec0);
            else if (s10 < 0xe) slot[1] -= ONE;
          }
        }
        if (q < K(0x00c21428)) q = K(0x00c21428);
        else if (q > K(0x00becc58)) q = K(0x00becc58);
      }
      slot[dl] = q + slot[dl];
      if (slot[dl] < K(0x00ab6eb0)) slot[dl] = K(0x00ab6eb0);
      // the two sides' level ratio and the ground's capacity
      const [a, c, g, kf] = dl === 1 ? [s12, s10, g1, 0x00ab6eb0] : [s10, s12, g0, 0x00ab5ec8];
      if (c !== 0 && (c < 0xf || c < a)) slot[dl] = (a / c) * slot[dl];
      if (a > 0x11) slot[dl] *= K(0x00adc648);
      if (a > 0xc && c < 0xe) slot[dl] *= K(0x00adb5c8);
      const gw = g !== 0 ? i16(m.u16(u32(g + 0x60))) : 0;
      if (gw !== 0) slot[dl] = slot[dl] / gw;
      else slot[dl] = slot[dl] * (f13 ? K(kf) : K(0x00adb640));
      // floors by the fixture's kind +0x4f
      const k = kind();
      const lvl = () => i16(m.u16(u32((dl === 0 ? home : away) + 0x48)));
      const lo = c2 => { if (slot[dl] < K(c2)) slot[dl] = K(c2); };
      const L2a97 = () => lo(0x00bee8e8);
      const L2da0 = () => lo(0x00ab6d20);
      const L2bb3 = () => lo(0x00adb5c8);
      const L2b86 = () => lo(0x00adb5f8);
      const L2d78 = () => lo(0x00c01940);
      if (k === 7) {
        const p = m.u32(u32(t + 0x3c));
        if (p !== 0 && id(p) === 0x14) {
          if (lvl() < 0x1676) L2da0(); else L2a97();
        } else if (p !== 0 && id(p) === 0x12 && slot[dl] < K(0x00adb650)) {
          if (lvl() < 0x1676) lo(0x00adb608); else lo(0x00adb808);
        } else if (dl === 0) {
          const w = lvl();
          if (w < 0x109a) { if (slot[0] < K(0x00ab6d30)) slot[0] = K(0x00ab6d30); } else if (w >= 0x1676) L2b86(); else L2bb3();
        } else if (lvl() >= 0x109a) L2b86(); else L2bb3();
      } else if (k === 5) {
        if (is(0x3c, 0x14) || is(0x40, 0x14)) {
          const w = lvl();
          if (w < 0x109a) L2da0(); else if (w < 0x1a5e) lo(0x00c21420); else L2a97();
        } else if (is(0x3c, 0x12) || is(0x40, 0x12)) {
          if (slot[dl] < K(0x00adb650)) slot[dl] = K(0x00adb650); else L2bb3();
        } else L2bb3();
      } else {
        let done = false;
        if (k === 4 || k === 3) {
          if (is(0x3c, 0x15) || is(0x40, 0x15)) {
            const w = lvl();
            if (w < 0xabe) L2d78(); else if (w < 0x109a) L2da0(); else L2a97();
            done = true;
          }
        }
        if (!done && (k === 5 || k === 4 || k === 3)) {
          if (is(0x3c, 0x14) || is(0x40, 0x14)) {
            const w = lvl();
            if (w < 0xbb8) L2d78(); else if (w < 0x109a) L2da0(); else L2a97();
            done = true;
          }
        }
        if (!done) {
          const p = m.u32(u32(t + 0x3c));
          if (k === 4 && p !== 0 && id(p) === 0x12) {
            if (dl === 0) {
              if (i16(m.u16(u32(home + 0x48))) >= 0x109a) { if (slot[0] < K(0x00adb650)) slot[0] = K(0x00adb650); } else if (slot[0] < K(0x00c21420)) slot[0] = K(0x00c21420);
            } else lo(0x00adb650);
          } else if (k === 9 && slot[dl] < K(0x00adb5c8)) slot[dl] = K(0x00adb5c8);
          else if (k === 8 && slot[dl] < K(0x00beda10)) slot[dl] = K(0x00beda10);
          else lo(0x00adb5f0);
        }
      }
    }
    wf64(m, out0, slot[0]);
    wf64(m, out1, slot[1]);
    return u32(out1);
  });

  // ---------------------------------------------------------------------
  // 007b31a0 (thiscall on the FIXTURE; out; ret 4)
  //
  // Checked against the original (tools/game-oracle/w2fx_cases.py): the
  // day's four calls and 27 input variants of each. Code the original did
  // not run in any of them (untested here): the competition kinds that set
  // f12/f13 (007b32ee..007b33da) and 0x13db8b (007b34cc); s30 taken from
  // the clubs (007b3251) or 0 (007b322f); the stadium smaller than 0x5dc
  // and neither stadium nor ground (007b3421, 007b3437); the level clamps
  // to 1 (007b3578, 007b357e); in path A the clamps that set a factor
  // (007b3642..007b36a7), 00752d10 true (007b36e7, 007b38d3), f12
  // (007b371c, 007b3956), the away ground's +0xa7 (007b37b3), the away
  // +0x20 = 2 clamps under f12 or level <= 8 (007b37dd, 007b3851), the
  // derby's date rules (007b39f7..007b3c15), f15 = 0 (007b3c31..007b3cf5,
  // 007b3f0c..007b40f7), the ground limits that bite (007b3d1f, 007b3d5a);
  // in path B the cut above 1000 (007b3df9); the 0x6f rule (007b3ecc); the
  // stadium of neither club (007b4151); the sum 0 (007b4250); the 0x2e2 /
  // 0x282 rule (007b4341); a negative home number (007b43cb).
  // ---------------------------------------------------------------------
  def(0x007b31a0, 1, 'u32', (R, t, out) => {
    const m = R.m, E = R.sp;
    const K = addr => f64(m, addr);
    t = u32(t); out = u32(out);
    const B = u32(E - 0x7c);                                // the body's esp
    const C0 = u32(B - 4), C1 = u32(B - 8), C2 = u32(B - 0xc);
    const home = m.u32(u32(t + 0x10)), away = m.u32(u32(t + 0x18));
    if (home === 0 || away === 0) return 0x7530;
    const id = p => u32(vat(R, C0, p, 8));
    const lvlOf = c => i16(u32(at(R, C0, 0x00754570, c)));
    const s28 = u32(at(R, C0, 0x0074d2e0, home));
    const s2c = u32(at(R, C0, 0x0074d2e0, away));
    let s3c = 0;
    if (u32(at(R, C0, 0x0074f9c0, home)) !== 0) s3c = m.u32(u32(u32(at(R, C0, 0x0074f9c0, home)) + 0x20));
    let s44 = 0;
    if (u32(at(R, C0, 0x0074f9c0, away)) !== 0) s44 = m.u32(u32(u32(at(R, C0, 0x0074f9c0, away)) + 0x20));
    let s30 = 0;
    const stad = m.u32(u32(t + 8));
    if (stad !== 0) s30 = m.u32(u32(stad + 0x20));
    if (s30 === 0) {
      if (s3c !== 0) s30 = s3c;
      else if (s44 !== 0) s30 = s44;
    }
    // the competition's kind
    const s24 = m.u32(u32(t + 4));
    let f12 = 0, f13 = 0, f14 = 0, f15 = 0, f17 = 0;
    if (s24 !== 0) {
      const p3c = () => m.u32(u32(t + 0x3c)), p40 = () => m.u32(u32(t + 0x40));
      const is = (p, v) => p !== 0 && id(p) === v;
      let to = 'df';
      const v0 = id(s24);
      if (v0 === 0x13db8b) to = 'da';
      else if (id(s24) === 0x13dbb4 || id(s24) === 0x23865 || id(s24) === 0x200ea || id(s24) === 0x13db8d) to = 'cf';
      else if (id(s24) === 0x214db) to = 'd5';
      else {
        let skip3305 = false;
        if (id(s24) === 0x13db9c) {
          if (p3c() === 0) skip3305 = true;
          else if (id(p3c()) === 0x14) to = 'd5';
        }
        if (to === 'df') {
          if (!skip3305 && is(p3c(), 0x15)) to = 'cf';
          else if (is(p40(), 0x15) || is(p3c(), 0x18) || is(p40(), 0x18) || is(p3c(), 0x29) || is(p40(), 0x29)
            || is(p3c(), 0x75) || is(p40(), 0x75) || is(p3c(), 0x14) || is(p40(), 0x14)) to = 'cf';
        }
      }
      if (to === 'cf') to = i16(m.u16(u32(s24 + 0x60))) > 0xc ? 'd5' : 'da';
      if (to === 'd5') { f13 = 1; to = 'da'; }
      if (to === 'da') f12 = 1;
    }
    const fc = m.u8(u32(t + 0xc));
    // the home side's base (s1c)
    let s1c, s38, s48;
    if (s28 !== 0) {
      if (fc !== 0 || f12) s1c = m.i32(u32(s28 + 0xa8));
      else s1c = ftol(m.i32(u32(s28 + 0xa8)) * K(0x00ab6d10));
    } else if (stad !== 0) {
      const v = m.i32(u32(stad + 0x28));
      s1c = v < 0x5dc ? 0x5dc : ftol(v * K(0x00ab6d28));                        // v < 0x5dc untested
    } else {                                                                    // untested
      s48 = i16(m.u16(u32(home + 0x48)));
      s1c = ftol(s48 * K(0x00adb650));
    }
    // the away side's base (s38)
    if (s2c !== 0) {
      if (fc !== 0 || f12) s38 = m.i32(u32(s2c + 0xa8));
      else s38 = ftol(i32(m.u32(u32(s2c + 0xac)) + m.u32(u32(s2c + 0xa8))) * K(0x00ab6c28));
    } else {
      s38 = ftol(i16(m.u16(u32(away + 0x48))) * K(0x00adb5c8));
    }
    if (s24 !== 0 && id(s24) === 0x13db8b) f14 = 0;                             // untested (0x13db8b)
    else if (m.u32(u32(home + 0x20)) !== 0 || m.u32(u32(away + 0x20)) !== 0) {
      const al = u32(vat(R, C0, away, 0x18)) & 0xff;
      if (al === 0 && m.u32(u32(away + 0x20)) !== 1) {
        s1c = ftol(s1c * K(0x00bfddc8));
        s38 = 0;
      } else {
        s1c = ftol(s1c * K(0x00adb640));
        s38 = ftol(s38 * K(0x00b054f0));
      }
      f14 = 1;
    }
    s48 = m.u32(u32(home + 0x30));
    let bl = per500(m.u16(u32(home + 0x48)));
    let s16 = per500(m.u16(u32(away + 0x48)));
    if (bl < 1) bl = 1;
    if (s16 < 1) s16 = 1;
    if (s24 === 0 || (u32(vat(R, C0, s24, 0x58)) & 0xff) !== 0) {
      f15 = 1;
      if (!f14 && m.u32(u32(home + 0x20)) === 0 && m.u32(u32(away + 0x20)) === 0
        && m.u32(u32(home + 0x30)) !== m.u32(u32(away + 0x30))) {
        const aw = i16(m.u16(u32(away + 0x48)));
        if (aw > 0xcb2 && aw > i16(m.u16(u32(home + 0x48))) + 0x6d6) f17 = 1;
      }
    }
    at(R, u32(B - 0x14), 0x007b25c0, t, home, away, u32(B + 0x58), u32(B + 0x60));
    const d58 = f64(m, u32(B + 0x58)), d60 = f64(m, u32(B + 0x60));
    const r2350 = (a, b) => { const [lo, hi] = lohi(d60); return at(R, u32(B - 0x14), 0x007b2350, t, a, b, lo, hi); };
    let edi, d50;
    if (s30 !== 0 && fc === 0 && !f13) {
      // path A (007b3619)
      d50 = r2350(s30, s3c);
      if (m.u32(u32(home + 0x20)) === 2) {                                      // the clamps' setting untested
        if (bl > 0xc && d50 < K(0x00ab5ec8)) d50 = K(0x00ab5ec8);
        if (bl > 8) { if (d50 < K(0x00bee850)) d50 = K(0x00bee850); } else if (d50 < K(0x00ae5260)) d50 = K(0x00ae5260);
      } else if (d50 < K(0x00adb5d8)) d50 = K(0x00adb5d8);
      if (s28 !== 0) {
        if (m.u8(u32(s28 + 0xa3)) !== 1 && lvlOf(s28) < 0x109a) d50 *= K(0x00ab6d28);
        if ((u32(at(R, C1, 0x00752d10, s28, s2c)) & 0xff) !== 0 && s24 !== 0) {
          d50 *= K(0x00ab6d30);
          if (d50 > K(0x00ab62b8)) d50 = K(0x00ab62b8);
        }
      }
      if (f12) {
        d50 *= K(0x00bfc7a8);
        if (d50 > K(0x00ab62b8)) d50 = K(0x00ab62b8);
        else if (d50 < K(0x00af0f60)) d50 = K(0x00af0f60);
      }
      edi = ftol(s1c * d58 * d50);
      let q = r2350(s30, s44);
      if (s24 !== 0 && s2c !== 0) {
        const g = m.u32(u32(s2c + 0x9c));
        if (g !== 0 && i8(m.u8(u32(g + 0xa7))) < 0xc && i16(m.u16(u32(s24 + 0x60))) < 0xe) q *= K(0x00ab5ec8);
      }
      if (m.u32(u32(away + 0x20)) === 2) {                                      // f12 and s16 <= 8 untested
        if (f12) {
          if (s16 > 0xc && q < K(0x00ab5ec8)) q = K(0x00ab5ec8);
          if (s16 > 8) { if (q < K(0x00bee850)) q = K(0x00bee850); } else if (q < K(0x00ae5260)) q = K(0x00ae5260);
        } else if (s16 > 0xc && q < K(0x00ab6eb0)) q = K(0x00ab6eb0);
        if (s16 > 8) { if (q < K(0x00adb5d8)) q = K(0x00adb5d8); } else if (q < K(0x00adb5f0)) q = K(0x00adb5f0);
      } else if (q < K(0x00adb5d8)) q = K(0x00adb5d8);
      if (s2c !== 0) {
        let c = false;
        if (m.u8(u32(s2c + 0xa3)) !== 1 && lvlOf(s2c) < 0x109a) c = true;
        else if (lvlOf(s2c) < 0xabe) c = true;
        if (c) q *= K(0x00ab5ec8);
      }
      if (s28 !== 0 && (u32(at(R, C1, 0x00752d10, s28, s2c)) & 0xff) !== 0 && s24 !== 0) {
        q *= K(0x00ab6d30);
        if (q > K(0x00ab62b8)) q = K(0x00ab62b8);
      }
      let x = q;
      if (f12) {
        x = d50 * K(0x00bfc7a8);
        if (x > K(0x00ab62b8)) x = K(0x00ab62b8);
        else if (x < K(0x00af0f60)) x = K(0x00af0f60);
      } else if (s24 !== 0 && m.u32(u32(away + 0x30)) !== 0) {
        if (u32(at(R, C0, 0x0074d2f0, away)) !== 0 && m.u32(u32(away + 0x30)) !== s24) {
          const g = u32(at(R, C0, 0x0074d2f0, away));
          if (i8(m.u8(u32(g + 0xa7))) > i16(m.u16(u32(s24 + 0x60))) + 4) x = q * K(0x00ab5ec8);
        }
      }
      d50 = s38;
      s1c = ftol(s38 * x * d60 * K(0x00ab5ec8));
      // the derby part (the home club's ground is the competition)
      if (s48 !== 0 && (u32(vat(R, C1, s48, 0x1c, 1)) & 0xff) !== 0 && s24 === s48) {
        const o = u32(vat(R, C1, s24, 0x110, home));
        const esi = o !== 0 ? u32(at(R, C2, 0x007c3e50, o, home, 0)) : 0;
        if (esi !== 0) {
          const h = () => i16(m.u16(u32(s24 + 0x60)));
          const D = f => i32(m.u32(u32(at(R, C1, f, esi, u32(B + 0x68)))));
          let add = null;
          if (D(0x00423240) > 1) {
            if (D(0x00423240) < 4 || h() < 0xc) add = h() * 0x4b;
            else if (D(0x00423240) >= 7) add = h() * 0xfa;
            else add = h() * 0x7d;
          } else if (D(0x00423290) > 2) {
            if (D(0x00423290) < 4 || h() < 0xc) add = h() * 0x32;
            else if (D(0x00423290) >= 8) add = h() * 0x64;
            else add = h() * 0x4b;
          } else if (D(0x00414590) > 6) add = h() * -0x64;
          else if (D(0x00414590) > 4) add = h() * -0x4b;
          else if (D(0x00414590) > 2) add = h() * -0x32;
          else if (D(0x004232e0) > 5) add = h() * -0x32;
          else if (D(0x004232e0) > 2) add = h() * -0x19;
          if (add !== null) edi = i32(edi + add);
          const b6 = i8(m.u8(u32(esi + 6))), b7 = i8(m.u8(u32(esi + 7)));
          const b8 = i8(m.u8(u32(esi + 8))), b9 = i8(m.u8(u32(esi + 9)));
          if (b7 !== b8 && i8(m.u8(u32(esi + 0xa))) > 4) {
            let ax = i16(b6 - b9);
            let to3bd3 = false;
            if (b6 < 4 && ax <= 0) {
              if (b9 === 1) { ax = 4; to3bd3 = true; } else if (b9 < 4) ax = 2;
              else ax = i16(ftol(ax * K(0x00ab6c28)));
            }
            const cx = i16(m.u16(u32(s24 + 0x60)));
            let dd = i32(ax * cx);
            if ((to3bd3 || b9 < 4) && b7 === 1) dd = i32(dd * (cx < 0xc ? 0x23 : 0x32));
            else dd = i32(dd * (cx >= 0xc ? 0x23 : 0x19));
            edi = i32(edi + dd);
          }
        }
      }
      let s18 = edi;
      if (!f12) {
        let ebp = home;
        if (!f15 && s24 !== 0) {
          if (u32(at(R, C0, 0x0074d2f0, home)) !== 0
            && id(u32(at(R, C0, 0x0074d2f0, home))) === 0x2fd
            && (u32(at(R, C0, 0x00977160, 0x00d54f98)) & 0xff) === 0) {
            const g30 = m.u32(u32(home + 0x30));
            let near = false;
            if (g30 !== 0 && g30 !== s24) {
              const g = u32(at(R, C0, 0x0074d2f0, home));
              near = i8(m.u8(u32(g + 0xa7))) > i16(m.u16(u32(s24 + 0x60))) + 4;
            }
            if (near) { edi = ftol(s18 * K(0x00afbe08)); s1c = ftol(s1c * K(0x00beda10)); } else { edi = ftol(s18 * K(0x00bee8d0)); s1c = ftol(s1c * K(0x00beaea0)); }
            s18 = edi;
          }
        }
        if (s28 !== 0 && s30 === s3c) {
          const hi = m.i32(u32(s28 + 0xb0));
          if (edi > hi) edi = hi;
          else if (!f15 && !f14 && edi < m.i32(u32(u32(at(R, C0, 0x0074d2e0, ebp)) + 0xac))) edi = m.i32(u32(s28 + 0xac));
          s18 = edi;
        }
        if (s2c !== 0 && s30 === s44) {
          const hi = m.i32(u32(s2c + 0xb0));
          if (s1c > hi) s1c = hi;
          else if (!f15 && !f14 && s1c < m.i32(u32(s2c + 0xac))) s1c = m.i32(u32(s2c + 0xac));
        }
      }
    } else {
      // path B (007b3da4)
      edi = ftol(s1c * d58);
      d50 = s38;
      s1c = ftol(s38 * d60);
      const cut = c => (m.u8(u32(c + 0xa3)) !== 1 && lvlOf(c) < 0x109a) || lvlOf(c) < 0xabe;
      if (s2c !== 0 && cut(s2c) && s1c > 1000) s1c = ftol((s1c - 1000) * K(0x00ab5ec8) + K(0x00adb5e8));
      if (s28 === 0) return tail(R, B, t, out, edi, s1c, d50, d58, d60, s24, s28, s2c, s30, s3c, s44, s48, f14, f15, f17, home, away, true);
      if (cut(s28) && edi > 1000) edi = ftol((edi - 1000) * K(0x00ab5ec8) + K(0x00adb5e8));
    }
    return tail(R, B, t, out, edi, s1c, d50, d58, d60, s24, s28, s2c, s30, s3c, s44, s48, f14, f15, f17, home, away, false);
  });

  // 007b31a0 from 007b3e82: the ground's floor, the limits and the random
  // parts
  function tail(R, B, t, out, edi, s1c, d50, d58, d60, s24, s28, s2c, s30, s3c, s44, s48, f14, f15, f17, home, away, skip3e82) {
    const m = R.m;
    const K = addr => f64(m, addr);
    const C0 = u32(B - 4), C1 = u32(B - 8);
    const rng = n => i32(at(R, C1, RNG, RNG_OBJ, u32(n)));
    const lvlOf = c => i16(u32(at(R, C0, 0x00754570, c)));
    if (!skip3e82 && s28 !== 0) {
      const lo = ftol(m.i32(u32(s28 + 0xa8)) * K(0x00beda40));
      if (edi < lo) edi = lo;
      const g30 = m.u32(u32(home + 0x30));
      if (g30 !== 0 && g30 === s24) {
        const o = m.u32(u32(s28 + 0x9c));
        if (o !== 0 && u32(vat(R, C0, o, 8)) === 0x6f) {                       // untested
          edi = ftol(edi * K(0x00afbe08));
          s1c = ftol(s1c * K(0x00ab6d28));
        }
      }
    }
    let ebp;
    if (f14 || f15) {
      if (edi < 0x32) edi = i32(rng(0x32) + 0x32);
      if (s1c < 0x19) s1c = i32(rng(0x19) + 0x19);
      ebp = s1c;
    } else {
      if (edi < 0x32) edi = 0x32;
      if (s1c < 0x32) s1c = 0x32;
      const ebx = s28, esi = s2c;
      if (s28 !== 0 && s2c !== 0 && lvlOf(s28) > 0x109a && (u32(at(R, C1, 0x007558c0, s28, s2c)) & 0xff) !== 0) {
        edi = ftol(edi * (s3c === s44 ? K(0x00bfcdd0) : K(0x00ae8850)));
      } else if (s3c === s44) edi = ftol(edi * K(0x00adb570));
      if (ebx !== 0 && esi !== 0 && lvlOf(esi) > 0x109a && (u32(at(R, C1, 0x007558c0, esi, ebx)) & 0xff) !== 0) {
        ebp = ftol(s1c * (s3c === s44 ? K(0x00bfcdd0) : K(0x00ae8850)));
      } else ebp = s1c;
      if (s24 !== 0 && s48 !== 0 && s24 === s48) {
        const g = u32(at(R, C0, 0x0074d2f0, home));
        if (g !== 0 && m.u8(u32(u32(at(R, C0, 0x0074d2f0, home)) + 0xa4)) !== 1) {
          const v = i32(i16(m.u16(u32(s48 + 0x60))) * 0xfa);
          if (edi < v) edi = v;
        } else {
          const ax = i16(m.u16(u32(s48 + 0x60)));
          if (ax > 0xc) { const v = i32((i16(ax - 0xc) + 3) * 0x7d0); if (edi < v) edi = v; } else if (ax > 8) { const v = i32((i16(ax - 8) + 4) * 0x2ee); if (edi < v) edi = v; } else if (ax > 4) { const v = i32((i16(ax - 4) + 2) * 0x1f4); if (edi < v) edi = v; } else {
            const v = i32(ax * 0xfa);
            if (edi < v) edi = v;
            else if (edi > i32(ax * 0x5dc)) {
              const e = i32(i16(m.u16(u32(s48 + 0x60))) * 0x5dc);
              edi = i32(e - ftol(i32(edi - e) * K(0x00bf3398)));
            }
          }
        }
      }
    }
    // the limits
    if (i32(edi + ebp) === 0) {                                                 // untested
      edi = i32(rng(0x32) + 1);
      ebp = i32(rng(0xf) + 1);
    } else {
      const stad = m.u32(u32(t + 8));
      if (stad === 0) {
        if (edi > 0x9c40) edi = 0x9c40;
        if (ebp > 0x61a8) ebp = 0x61a8;
      } else {
        const A = m.i32(u32(stad + 0x28));
        let x;
        if (s30 === s3c || s30 === s44) {
          const Pq = d50 * d60;
          if (A < Pq) x = K(0x00adb5d8) * A;
          else if (A * K(0x00adb5d8) < A - Pq) x = K(0x00adb5d8) * A;
          else x = A - d50 * d58;                                               // 007b41f4: the other factor
        } else x = K(0x00ab5ec8) * A;                                          // untested
        let ecx = ftol(x);
        const am = A * K(0x00adb640);
        if (am > ecx) ecx = ftol(am);
        const lim = i32(A - ecx);
        if (edi > lim) edi = lim;
        if (ebp > ecx) ebp = ecx;
      }
    }
    if (f17) {
      const si = i16(m.u16(u32(away + 0x48)));
      if (si > 0x128e) {
        const hb = i16(m.u16(u32(home + 0x48)));
        if (i16(ftol(hb * K(0x00ab6d30))) < si) {
          const stad = m.u32(u32(t + 8));
          let esi;
          const c = i32(2 * (si - hb) + 0x9c4);
          if (stad !== 0) {
            const cap = m.i32(u32(stad + 0x28));
            esi = i32(c + ebp + edi);
            if (cap <= esi) esi = i32(cap - rng(0x64));
          } else esi = i32(rng(0x1f4) + 0x1388);
          if (i32(edi + ebp) < esi) {
            edi = ftol(esi * K(0x00afbe08));
            ebp = ftol(esi * K(0x00adb5f0));
          }
        }
      }
    }
    if (s28 !== 0 && u32(vat(R, C0, s28, 8)) === 0x2e2) {                      // untested
      if (u32(at(R, C0, 0x00755a80, s28)) !== 0) {
        const o = u32(at(R, C0, 0x00755a80, s28));
        if (u32(vat(R, C0, o, 8)) === 0x282 && s48 !== 0 && edi > 0x1f4) {
          edi = i32(0x1f4 - ftol(i32(edi - 0x1f4) * K(0x00bee828)));
        }
      }
    }
    edi = i32(edi - rng(edi < 0x19 ? edi : 0x19));
    ebp = i32(ebp - rng(ebp < 0x19 ? ebp : 0x19));
    if (edi < 0 || ebp < 0) ebp = 0;
    const sum = i32(edi + ebp);
    if (out !== 0) {
      m.w32(u32(out + 4), u32(edi));
      m.w32(u32(out + 8), u32(ebp));
      m.w32(out, u32(sum));
    }
    return u32(sum);
  }

  const api = { PORTS: P, SPEC, ftol };
  if (node && module.exports) module.exports = api;
  else root.CMGameDayFx = api;
})(this);
