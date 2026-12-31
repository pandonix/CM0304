// W2-VAL: 006861d0, what a person is worth to a team in a slot (called 9
// times from the slot search 00727600 and once from 0068b4b0), ported from
// cm0304.exe 4.1.5 by its disassembly (docs/game-day.md, W2-VAL).
//
//   006861d0  the value (thiscall on the person; 13 stack arguments; ret
//             0x34)
//   007c97a0, 007cb100, 007cb1f0, 007c96c0: season figures (in part)
//   00723970, 00722b50: another's guess at a person's ability
//   007237a0, 00722960, 007595b0: the ability a club's manager sees
//   0071edd0  the slots a person can fill
//   004c47a0, 006c7c00, 006c2cc0, 0066df40, 0076f250, 00789f70, 0075baa0, 00411dd0,
//   00411e70: small callees
//
// Conventions as in game-day-sco.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's
// esp for the call. x87 runs at 53-bit precision (JS doubles); _ftol
// (00a40030) is inline (toward zero, the low dword); constants are read
// from .rdata by address. Labels h(...) are the addresses of the blocks;
// blocks the recorded calls do not take are marked "untested".
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat, withRegs, saveReg } = B;

  const u32 = v => v >>> 0;
  const i16 = v => (v << 16) >> 16;
  const i8 = v => (v << 24) >> 24;
  const lo = (r, b) => u32((r & ~0xff) | (b & 0xff));
  const lo16 = (r, w) => u32((r & ~0xffff) | (w & 0xffff));
  // signed division toward zero (the compiler's multiply-and-shift forms
  // and idiv; n may be negative)
  const div = (a, n) => Math.trunc((a | 0) / n) | 0;
  const rem = (a, n) => ((a | 0) % (n | 0)) | 0;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  // __RTDynamicCast (00a40114): its prolog (7c35a28f, 7c34230b in
  // msvcr71.dll) leaves an SEH record below its entry sp: the head of the
  // chain (fs:[0]) at -0x14, the handler, the scope table, the state.
  // 00609ae0 stores three bytes of such a leftover, from a local it never
  // set, at 00d516e1. The functions of CASTS do nothing but cast.
  const TEB = 0x0efe0000;
  const CASTS = { 0x00a40114: 0, 0x00722010: 0x18, 0x00722050: 0x18, 0x00722090: 0x18,
    0x007220b0: 0x18, 0x007220d0: 0x18, 0x00722110: 0x18, 0x00722130: 0x18 };
  function castRecord(R, t) {
    const m = R.m;
    if (!m.segments.some(g => g.base === TEB)) return;
    m.w32(u32(t - 8), 0xffffffff);
    m.w32(u32(t - 0xc), 0x7c380f78);
    m.w32(u32(t - 0x10), 0x7c34240d);
    m.w32(u32(t - 0x14), m.u32(TEB));
  }
  const C = (R, sp, regs, addr, ecx, ...args) => {
    if (CASTS[addr] !== undefined) castRecord(R, sp - CASTS[addr]);
    return withRegs(R, regs, () => at(R, u32(sp), addr, ecx, ...args));
  };
  const V = (R, sp, regs, obj, slot, ...args) => withRegs(R, regs, () => vat(R, u32(sp), u32(obj), slot, ...args));
  // the virtual base of x at the k-th entry of its table: x + 4 + [[x+4] + k]
  const vb = (m, x, k) => u32(x + 4 + m.u32(u32(m.u32(u32(x + 4)) + k)));

  const REG = 0x009824d0, CAST = 0x00a40114;
  const CAST_FROM = 0x00d0b6d4;

  // the blocks taken (labels; read by src/test/game-day-val.test.js)
  const HIT = new Set();
  const h = k => { HIT.add(k); };

  const dv = new DataView(new ArrayBuffer(8));
  function f64(m, a) {
    dv.setUint32(0, m.u32(u32(a)), true);
    dv.setUint32(4, m.u32(u32(a + 4)), true);
    return dv.getFloat64(0, true);
  }
  function f32(m, a) {
    dv.setUint32(0, m.u32(u32(a)), true);
    return dv.getFloat32(0, true);
  }
  function w64(m, a, x) {
    dv.setFloat64(0, x, true);
    m.w32(u32(a), dv.getUint32(0, true));
    m.w32(u32(a + 4), dv.getUint32(4, true));
  }
  const words = x => { dv.setFloat64(0, x, true); return [dv.getUint32(0, true), dv.getUint32(4, true)]; };
  // _ftol (00a40030): toward zero, the low dword of the 64-bit integer
  // (out of range or NaN: the integer indefinite, low dword 0)
  function ftol(x) {
    if (!Number.isFinite(x) || Math.abs(x) >= 9223372036854775808) return 0;
    const t = Math.trunc(x);
    if (Math.abs(t) < 2147483648) return t | 0;
    return Number(BigInt.asIntN(32, BigInt(t)));
  }
  const eaxIn = R => (R.regs && R.regs.eax !== undefined && R.regs.eax !== null ? u32(R.regs.eax) : 0);

  // __RTDynamicCast (cdecl; the callers leave the five words on the stack)
  const cast = (R, sp, regs, p, to) => u32(C(R, sp, regs, CAST, null, p, 0, CAST_FROM, to, 0));

  // ---- small callees -------------------------------------------------------

  // 00411dd0 / 00411e70 (thiscall on a person): al = 1 when the rating vf
  // 0x84 / vf 0x9c is 15 or more (eax zero-extended otherwise from ecx)
  for (const [addr, slot] of [[0x00411dd0, 0x84], [0x00411e70, 0x9c]]) {
    def(addr, 0, 'u32', (R, t) => {
      const r = u32(V(R, R.sp - 4, {}, u32(t), slot));
      return lo(r, i8(r) >= 0xf ? 1 : 0);
    });
  }

  // 007c96c0 (cdecl; an address): the five bytes there times 4, 0 counted
  // as 0x1b / 4, summed and divided by 4: esi saved at E-4
  def(0x007c96c0, 1, 'u32', (R, _, p) => {
    const m = R.m;
    saveReg(R, u32(R.sp - 4), 'esi');
    let s = 0;
    for (let i = 0; i < 5; i++) {
      const v = i8(m.u8(u32(u32(p) + i)));
      s = (s + (v === 0 ? 0x1b : v * 4)) | 0;
    }
    return u32(div(i16(s), 4));
  });

  // 007cb100 (thiscall on a season's figures; a flag; ret 4): the average
  // +0x10 / +0x14 with the flag, +8 / +0xc without (the other when its
  // count is not above 500), 6.8 without either; in st0
  def(0x007cb100, 1, 'f64', (R, t, flag) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const a = [0x14, 0x10], b = [0xc, 8];
    for (const [n, s] of (flag & 0xff) !== 0 ? [a, b] : [b, a]) {
      const k = m.u32(u32(t + n)) | 0;
      m.w32(u32(E + 4), k);
      if (k > 0x1f4) { h('b100:' + n.toString(16)); return (m.u32(u32(t + s)) | 0) / k; }
    }
    h('b100:none');                                             // untested
    return f64(m, 0x00ab6ea0);
  });

  // 007cb1f0 (thiscall on a person): the season's record at +0x3c, made
  // (007cb160, not ported) when there is none. esi, edi at E-4, E-8.
  def(0x007cb1f0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    if (m.u32(u32(t + 0x3c)) === 0) {
      h('b1f0:new');                                            // untested
      saveReg(R, u32(E - 8), 'edi');
      const r = u32(C(R, E - 0x10, { esi: t }, REG, null, m.u8(0x00d0d30c)));
      const s = u32(C(R, E - 0xc, { esi: t }, 0x007ce5f0, m.u32(u32(r + 8))));
      const p = u32(C(R, E - 0xc, { esi: t, edi: s }, 0x00722050, vb(m, t, 4)));
      C(R, E - 0x10, { esi: t, edi: s }, 0x007cb160, s, p);
    }
    return m.u32(u32(t + 0x3c));
  });

  // 007c97a0 (thiscall on a season's record; a figure 0 .. 0x38; which
  // competitions 0 .. 9; a default double; ret 0x10): the figure, in st0.
  // The record of the competitions' matches is [t + 4 * which + 0xc]: the
  // words +4 and +6 are the matches started and as a substitute. Ported:
  // the figures below 0x1c (the record's own words: 007c7d50), 0x1d (the
  // matches), 0x1f, 0x20 and 0x32, for one record, and any of them for the
  // records 1 .. 3 together (which 6); the others stop.
  def(0x007c97a0, 4, 'f64', (R, t, kind, which, dlo, dhi) => {
    const m = R.m;
    t = u32(t);
    const k = i8(kind), w = i8(which);
    if (w < 0 || w >= 0xa || k < 0 || k >= 0x39) { h('97a0:out'); return f64(m, 0x00ae4f30); }  // untested
    if (w < 6 && k < 0x1c) {
      const x = m.u32(u32(t + 4 * w + 0xc)), A = u32((u32(R.sp) - 4) & ~7);
      if (x === 0) { h('97a0:no-own'); return 0; }
      h('97a0:own');
      const v = i16(C(R, A - 0x70, { ebx: u32(kind), esi: t }, 0x007c7d50, x, kind));
      m.w32(u32(A - 0x58), v);
      return v;
    }
    if (w === 6) {
      const S = u32(((u32(R.sp) - 4) & ~7) - 0x68);
      const one = n => C(R, u32(S - 0x14), { ebx: u32(kind), esi: t }, 0x007c97a0, t, k, n, dlo, dhi);
      const keep = (o, v) => {
        dv.setFloat64(0, v, true);
        m.w32(u32(S + o), dv.getUint32(0, true)); m.w32(u32(S + o + 4), dv.getUint32(4, true));
        return v;
      };
      if (k !== 0x1f) {
        h('97a0:6');
        const a = keep(0x28, one(1)), b = keep(0x30, one(2));
        return one(3) + b + a;
      }
      // the average is weighted by itself, not by the matches
      h('97a0:6-1f');
      const a = keep(0x18, one(1)), b = keep(0x10, one(2)), d = keep(0x30, one(3));
      const x = keep(0x20, one(1)), y = keep(0x28, one(2)), z = one(3);
      return (x * a + y * b + z * d) / (z + y + x);
    }
    if (k !== 0x1d && k !== 0x1f && k !== 0x20 && k !== 0x32) {
      throw new Error('0x007c97a0 not ported (figure 0x' + k.toString(16) + ', ' + w + ')');
    }
    const e = m.u32(u32(t + 4 * w + 0xc));
    if (e === 0) { h('97a0:no-record'); return 0; }
    const g = i16(m.u16(u32(e + 4))) + i16(m.u16(u32(e + 6)));
    if (k === 0x1d) { h('97a0:1d'); return g; }
    dv.setUint32(0, u32(dlo), true);
    dv.setUint32(4, u32(dhi), true);
    const x = dv.getFloat64(0, true);
    if (k === 0x1f) {
      if (!(g > 0)) { h('97a0:1f-none'); return 0; }            // untested
      h('97a0:1f');
      return i16(m.u16(u32(e + 0x38))) / g;
    }
    if (k === 0x20) {
      const v = i16(m.u16(u32(e + 0x38)));
      if (!(g < 20)) { h('97a0:20-all'); return v / g; }        // untested
      h('97a0:20');
      return ((20 - g) * x + v) * f64(m, 0x00adb640);
    }
    if (g === 0) { h('97a0:32-none'); return f64(m, 0x00ab6d30); }  // untested
    const a = i16(m.u16(u32(e + 0x16))), b = i16(m.u16(u32(e + 0x18)));
    if (g < 20) { h('97a0:32'); return ((20 - g) * f64(m, 0x00ab6d30) + (g - b) + (a + a)) * f64(m, 0x00adb640); }
    h('97a0:32-all');                                           // untested
    return ((g - b) + (a + a)) * f64(m, 0x00adb640);
  });

  // 0071edd0 (thiscall on a person's ratings; a record p; ret 4): p = the
  // slots the person can fill: the best of the eight positions' ratings
  // (bytes +0xc .. +0x14) from 15 down to 10 (all of the first level that
  // has one), the byte +0x4d, and the best sides (+0x15 .. +0x17); returns
  // p. ebx, ebp, esi, edi at E-4 .. E-0x10.
  def(0x0071edd0, 1, 'u32', (R, t, p) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p);
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'ebp');
    saveReg(R, u32(E - 0xc), 'esi');
    saveReg(R, u32(E - 0x10), 'edi');
    let s = 0;
    const best = set => {
      for (let l = 0xf; l >= 0xa; l--) {
        let n = 0;
        for (const [o, bit] of set) if (i8(m.u8(u32(t + o))) >= l) { s |= bit; n++; }
        if (n !== 0) return;
      }
      h('edd0:none');
    };
    best([[0xc, 1], [0xd, 2], [0xe, 4], [0xf, 8], [0x11, 0x20], [0x10, 0x10], [0x12, 0x40], [0x14, 0x1000]]);
    if (m.u8(u32(t + 0x4d)) !== 0) { h('edd0:4d'); s |= 0x2000; }  // untested
    best([[0x15, 0x800], [0x16, 0x80], [0x17, 0x200]]);
    m.w16(u32(p + 4), s);
    m.w32(p, 0x00ab5410);
    return p;
  });

  // 0075baa0 (thiscall on a nation; a person's base p; ret 4): 00723440
  // of p there with both flags
  def(0x0075baa0, 1, 'u32', (R, n, p) => u32(C(R, R.sp - 0x10, {}, 0x00723440, u32(p), u32(n), 1, 1)));

  // 00722960 (thiscall on a person's base t; a manager's base o; ret 4):
  // how near t is to o: al = 1 none, 2 the same club or club nation, 3 the
  // same nation (or no foreigner there), 4 the club's nation, or a manager
  // with a wide reach, or a much capped player. ebx, esi, edi, ebp at E-4 ..
  // E-0x10.
  def(0x00722960, 1, 'u32', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'esi');
    saveReg(R, u32(E - 0xc), 'edi');
    let eax = eaxIn(R), bx = 0, ebp = R.regs ? R.regs.ebp : undefined;
    if (o === 0) { h('2960:none'); return lo(o, 1); }
    const rg = () => ({ ebx: u32(bx), esi: t, edi: o, ebp });
    let S = E - 0xc;
    const X = (obj, slot, ...a) => (eax = u32(V(R, S - 4 - 4 * a.length, rg(), obj, slot, ...a)));
    const A = (addr, ecx, ...a) => (eax = u32(C(R, S - 4 - 4 * a.length, rg(), addr, ecx, ...a)));
    // two casts to one class: their return addresses kept by hand
    const twice = ra => { R.m.w32(u32(S - 0x18), ra); return cast(R, S - 0x18, rg(), o, 0x00d1d4ec); };
    if (twice(0x0072298b) !== 0) {
      eax = twice(0x007229a6);
      bx = X(eax, 0x10);
    } else h('2960:no-staff');                                  // untested
    saveReg(R, u32(E - 0x10), 'ebp');
    S = E - 0x10;
    if (X(t, 0x90) !== 0 && X(o, 0x90) !== 0) {
      const a = A(0x0074d2e0, X(o, 0x90));
      ebp = a;
      if (A(0x0074d2e0, X(t, 0x90)) === a) { h('2960:club'); return lo(eax, 2); }
    }
    if (X(t, 0x90) !== 0 && X(o, 0x90) !== 0) {
      const a = A(0x0074d2f0, X(o, 0x90));
      ebp = a;
      if (A(0x0074d2f0, X(t, 0x90)) === a) { h('2960:club-nation'); return lo(eax, 2); }
    }
    {
      const a = X(o, 0x60);
      ebp = a;
      if (X(t, 0x60) === a) { h('2960:nation'); return lo(eax, 3); }
    }
    if (X(t, 0x60) !== 0) {
      const n = u32(V(R, S - 8, rg(), t, 0x60));
      if ((A(0x0075baa0, n, o) & 0xff) === 0) { h('2960:home'); return lo(eax, 3); }
    } else h('2960:t-no-nation');                               // untested
    if (X(t, 0x90) !== 0) {
      const x = u32(V(R, S - 8, rg(), t, 0x90));
      const n = u32(C(R, S - 8, rg(), 0x0074d2f0, x));
      if ((A(0x0075baa0, n, o) & 0xff) === 0) { h('2960:club-home'); return lo(eax, 4); }
    }
    if ((X(o, 0x140) & 0xff) === 0 && X(o, 0x90) !== 0) {
      const x = X(o, 0x90);
      if (i16(m.u16(u32(x + 0x48))) + i16(bx) > 0x36b0) { h('2960:known'); return lo(eax, 4); }
    }
    if (X(t, 0x60) !== 0 && (X(t, 0x68) & 0xff) !== 0) {
      const w = i16(m.u16(u32(X(t, 0x60) + 0xbc)));
      const caps = X(t, 0x68) & 0xff;
      const l = (0x64 - div(w, 75)) | 0;
      eax = u32(div(w, 75));
      if (caps > l) { h('2960:capped'); return lo(eax, 4); }
    }
    h('2960:1');
    return lo(eax, 1);
  });

  // 007237a0 (thiscall on a person's base t; a manager's base o; a flag;
  // ret 8): the reputation or ability o sees in t, by how near it is
  // (00722960): of a player (flag: vf 0xc, 0x10, 0x14) or of a member of
  // staff (vf 8, 0xc, 0x10); 0 when t is not one. ebx, esi, edi at E-4 ..
  // E-0xc.
  def(0x007237a0, 2, 'u32', (R, t, o, flag) => {
    const E = R.sp, S = E - 0xc;
    t = u32(t);
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'esi');
    saveReg(R, u32(E - 0xc), 'edi');
    const esi = cast(R, S - 0x18, { ebx: t }, t, 0x00d0b704);
    const edi = cast(R, S - 0x2c, { ebx: t, esi }, t, 0x00d1d4ec);
    const rg = { ebx: t, esi, edi };
    const k = i8(C(R, S - 8, rg, 0x00722960, t, u32(o)));
    const X = (x, slot) => i16(V(R, S - 4, rg, x, slot));
    const f = (flag & 0xff) !== 0;
    const x = f ? esi : edi;
    h('37a0:' + (k >= 1 && k <= 4 ? k : 'x') + (f ? 'p' : 's') + (x === 0 ? '0' : ''));
    if (x === 0) return 0;
    if (k === 1) return u32(X(x, f ? 0xc : 8));
    if (k === 2) return u32(X(x, f ? 0x10 : 0xc));
    if (k === 3) return u32(X(x, f ? 0x14 : 0x10));
    const a = X(x, f ? 0x14 : 0x10);
    const b = X(x, k === 4 ? (f ? 0xc : 8) : (f ? 0x10 : 0xc));
    return u32(div(a + b, 2));
  });

  // 007595b0 (thiscall on a club t; a person's base p; a flag; ret 8):
  // 007237a0 of p by the club's manager (00756af0, or the first team's
  // 0074f6c0, or +0xb4); ax = 1500 without one. ecx at E-4 (its low byte
  // then the index), ebx, esi, edi at E-8 .. E-0x10.
  def(0x007595b0, 2, 'u32', (R, t, p, flag) => {
    const m = R.m, E = R.sp, S = E - 0x10;
    t = u32(t);
    m.w32(u32(E - 4), t);
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'esi');
    saveReg(R, u32(E - 0x10), 'edi');
    let eax = 0, esi = R.regs ? R.regs.esi : undefined;
    const rg = () => ({ edi: t, esi });
    const A = (addr, ecx, ...a) => (eax = u32(C(R, S - 4 - 4 * a.length, rg(), addr, ecx, ...a)));
    const X = (obj, slot, ...a) => (eax = u32(V(R, S - 4 - 4 * a.length, rg(), obj, slot, ...a)));
    const n = i8(m.u8(u32(t + 0x60)));
    const L = u32(t + 0x58);
    let found = false;
    if (n > 0 && X(L, 0x24, 0) !== 0) found = A(0x0074f5b0, eax, 1) !== 0;
    if (!found) {
      h('95b0:no-5b0');
      m.w8(u32(E - 4), 0);
      for (let i = 0; i < n && !found; i++) {
        esi = L;
        if (X(L, 0x24, m.u32(u32(E - 4))) !== 0) found = A(0x0074f6c0, eax) !== 0;
        if (!found) m.w8(u32(E - 4), i + 1);
      }
    }
    if (!found && m.u32(u32(t + 0xb4)) !== 0) found = true;
    if (!found) {
      const g = m.u32(0x00d54f94);
      if (g !== 0) {
        h('95b0:other');
        esi = g;
        X(vb(m, g, 4), 0x124, m.u32(u32(t + 0x9c)));
        const x = i8(m.u8(u32(t + 0x60))) > 0 ? X(L, 0x24, 0) : 0;
        X(vb(m, g, 4), 0x1e4, x);
        found = A(0x007220b0, vb(m, g, 4)) !== 0;
      }
    }
    let man = 0;
    if (found) {
      const x = A(0x00756af0, t, 1);
      if (x !== 0) man = vb(m, x, 4);
      else h('95b0:no-manager');                                // untested
    } else {
      const c = i8(m.u8(u32(t + 0x60)));
      const first = () => A(0x0074f6c0, c > 0 ? X(L, 0x24, 0) : 0);
      if (c !== 0 && first() !== 0) {
        h('95b0:6c0');                                          // untested
        const x = first();
        if (x !== 0) man = vb(m, x, 4);
      } else {
        const x = m.u32(u32(t + 0xb4));
        h('95b0:b4');                                           // untested
        if (x !== 0) man = vb(m, x, 4);
      }
    }
    if (man === 0) { h('95b0:1500'); return lo16(eax, 0x5dc); }  // untested
    return A(0x007237a0, u32(p), man, u32(flag));
  });

  // 00722b50 (thiscall on a person's base t; a flag; ret 4): how good a
  // judge t is: of staff (vf 0x13c set) the cast's vf 0x5c / 0x60, else a
  // mean of the attributes. Two double scratch words at E-8; esi at E-0xc.
  def(0x00722b50, 1, 'u32', (R, t, flag) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const K = a => f64(m, a);
    saveReg(R, u32(E - 0xc), 'esi');
    if ((V(R, E - 0x10, { esi: t }, t, 0x13c) & 0xff) !== 0) {
      const c = cast(R, E - 0x24, { esi: t }, t, 0x00d1d4ec);
      h('2b50:' + ((flag & 0xff) !== 0 ? '5c' : '60'));
      return u32(V(R, E - 0x10, { esi: t }, c, (flag & 0xff) !== 0 ? 0x5c : 0x60));
    }
    saveReg(R, u32(E - 0x10), 'edi');
    const c = cast(R, E - 0x28, { esi: t }, t, 0x00d0b704);
    const rg = { esi: t, edi: c };
    V(R, E - 0x18, rg, t, 0x28, 0);
    const X = (o, slot) => i8(V(R, E - 0x14, rg, o, slot));
    let x;
    if (c !== 0) {
      h('2b50:player');                                         // untested
      x = X(c, 0xdc) * K(0x00bfc7a8);
      const a = X(t, 0x174); x = (a + a) + x;
      x = X(t, 0x170) * K(0x00ab6d30) + x;
      x = X(t, 0x16c) * K(0x00ab5ec8) + x;
      x = X(t, 0x160) + x;
    } else {
      h('2b50:other');                                          // untested
      x = X(t, 0x170);
      x = (X(t, 0x160) + x) * K(0x00adb650);
      x = X(t, 0x174) * K(0x00bfc7a8) + x;
      x = X(t, 0x16c) + x;
    }
    const v = ftol(x * K(0x00bfe178));
    if (i8(v) <= 5) { h('2b50:low'); return u32(v); }           // untested
    return u32(ftol(i8(v) * K(0x00ab5ec8) + K(0x00becc58)));
  });

  // 00723970 (thiscall on a judge's base t; a person p; kind, 1 ability or
  // 2 potential; the value to start from, -1 for vf 0x10; ret 0xc): the
  // judge's guess, 1 .. 200, off by an error fixed by the two ids and the
  // judge's quality (00722b50). Frame: t at E-4, the value E-8, products
  // of the ids E-0x10, E-0xc; esi, ebp, edi, ebx at E-0x14 .. E-0x20.
  def(0x00723970, 3, 'u32', (R, t, p, kind, val) => {
    const m = R.m, E = R.sp, S = E - 0x20;
    t = u32(t); p = u32(p); val = u32(val);
    const K = a => f64(m, a);
    ['ebp', 'esi', 'edi'].forEach((k, i) => saveReg(R, u32(E - 0x14 - 4 * i), k));
    m.w32(u32(E - 4), t);
    m.w32(u32(E - 8), val);
    if (p === 0) { h('3970:none'); return lo16(val, 0); }       // untested
    saveReg(R, u32(S), 'ebx');
    const pot = (kind & 0xff) === 2;
    const pb = vb(m, p, 4);
    let edi = t, ebx = pb;
    const X = (o, slot, ...a) => u32(V(R, S - 4 - 4 * a.length, { ebx, ebp: 0, esi: p, edi }, o, slot, ...a));
    const a = X(t, 8);
    m.w32(u32(E + 4), a);
    const s = (a + X(pb, 8)) | 0;
    m.w32(u32(S + 0x10), s);
    const x2 = X(pb, 8) >> 2;
    const s2 = Math.imul(x2, X(t, 8) >> 3);
    m.w32(u32(S + 0x14), s2);
    let bl = i8(C(R, S - 8, { ebx: u32(s2), ebp: 0, esi: p, edi: t }, 0x00722b50, t, pot ? 1 : 0));
    m.w8(u32(E + 4), bl);
    const v = i16(val) > -1 ? val : (h('3970:own'), X(p, 0x10));  // untested
    let q = div(i16(v), 50);
    edi = u32(q);
    let off = 0;
    if (pot) {
      m.w8(u32(S + 0x2c), 0);
      if (i16(q) > 0x32) {
        const w = Math.imul((bl + i16(q) - 0xa) | 0, 10) | 0;
        if (w > rem(s, 0xc8)) {
          // (vf 4 loads ax only: the rest of eax is the quotient's)
          h('3970:exact');
          return u32(V(R, S - 4, { ebx, esi: p, edi, eax: u32(div(s, 0xc8)) }, p, 4));
        }
        h('3970:not-exact');                                    // untested
      }
    } else {
      const g = i8(X(p, 0x84)) < 0xf;
      off = i8(X(pb, 0x28, 0) - (g ? 0x17 : 0x1a));
      m.w8(u32(S + 0x2c), off);
      h('3970:' + (g ? 'field' : 'goal'));
    }
    m.w32(u32(E + 4), bl);
    bl = i8(B.withRegs(R, { ebp: 0 }, () => B.ftolAt(R, S, 0x00723ad0, rem(s, 0x65) * K(0x00be8af8) * bl + K(0x00ab5ec8))));
    if (bl > 0x14) { h('3970:20'); bl = 0x14; }                 // untested
    const err = i16(rem(s, (0x15 - bl) << 1) + bl - 0x15);
    const k = i8(div(bl, 2) + 0xa);
    if (pot) {
      let bp = 0;
      if (cast(R, S - 0x18, { esi: p, edi }, pb, 0x00d1f900) !== 0) {
        const c = cast(R, S - 0x18, { esi: p, edi }, pb, 0x00d1f900);
        const x = i16(Math.imul((rem(s2, 0x28) + bl * 3) | 0, i8(m.u8(u32(c + 0x85)))));
        bp = div(x, 100);
      } else h('3970:no-cast');                                 // untested
      ebx = k;
      m.w32(u32(E + 4), bl);
      m.w32(u32(S + 0x2c), rem(s, (0x15 - bl) << 1) + bl - 0x15);
      const x = (i16(X(p, 4)) + err + i16(bp)) | 0;
      q = div((Math.imul(x, k) + Math.imul(0x14 - k, i16(q))) | 0, 20);
    } else {
      if (off > 0) { h('3970:old'); q = (q - Math.imul(off, off)) | 0; }
      ebx = k;
      const x = (i16(X(p, 8)) + err) | 0;
      q = div((Math.imul(x, k) + Math.imul(0x14 - k, i16(q))) | 0, 20);
      m.w32(u32(S - 0x10), 0x00723c4c);     // (0060a704 copies its upper bytes)
      const r = u32(C(R, S - 0x10, { ebx, ebp: undefined, esi: p, edi: u32(q) }, 0x00723970, t, p, 2, val));
      if (i16(q) > i16(r)) h('3970:above');
      else { h('3970:capped'); q = r | 0; }
    }
    if (i16(q) < 1) { h('3970:1'); return 1; }
    if (i16(q) > 0xc8) { h('3970:200'); return 0xc8; }
    return u32(i16(q));
  });

  // 0076f250 (thiscall; a key byte; an address for the index or 0; ret 8):
  // the entry of the list +0x70 (count byte +0x78) whose byte +5 is the
  // key, or 0. ebx, ebp, esi, edi at E-4 .. E-0x10.
  def(0x0076f250, 2, 'u32', (R, t, key, out) => {
    const m = R.m, E = R.sp;
    t = u32(t); out = u32(out); key = m.u8(u32(E + 4));
    if (out !== 0) { h('f250:out'); m.w8(out, 0xff); }          // untested
    m.w8(u32(E + 8), 0);
    for (let i = 0; i < i8(m.u8(u32(t + 0x78))); i++) {
      const e = u32(V(R, E - 0x18, { edi: t, esi: u32(t + 0x70), ebp: out }, u32(t + 0x70), 0x24, m.u32(u32(E + 8))));
      if (m.u8(u32(e + 5)) === key) {
        if (out !== 0) m.w8(out, i);
        return e;
      }
      m.w8(u32(E + 8), i + 1);
    }
    h('f250:none');                                             // untested
    return 0;
  });

  // 00789f70 (thiscall; x; ret 4): the entry of the list +0x1f4 (count
  // +0x1fc) that points at x, or 0
  def(0x00789f70, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x);
    const L = u32(t + 0x1f4);
    for (let i = 0; i < (m.u32(u32(t + 0x1fc)) | 0); i++) {
      const rg = { ebx: t, ebp: x, esi: i, edi: L };
      if (m.u32(u32(V(R, E - 0x18, rg, L, 0x24, i))) === x) return u32(V(R, E - 0x18, rg, L, 0x24, i));
    }
    h('9f70:none');
    return 0;
  });

  // 0066df40 (a person's base p; a nation team's object q; ret 8): al = 1
  // when p is in the list (00789f70) of q's entry 0 (0076f250), else 0.
  def(0x0066df40, 2, 'u32', (R, _, p, q) => {
    const m = R.m, E = R.sp;
    p = u32(p); q = u32(q);
    saveReg(R, u32(E - 4), 'esi');
    if (p === 0 || q === 0 || m.u8(0x00d54fb0) === 0) { h('df40:none'); return 0; }  // untested
    const r = u32(C(R, E - 0x10, { esi: p }, 0x0076f250, q, 0, 0));
    if (r === 0) { h('df40:no-entry'); return 0; }              // untested
    const s = u32(C(R, E - 0xc, { esi: p }, 0x00789f70, r, p));
    return lo(s, s !== 0 ? 1 : 0);
  });

  // 006c2cc0 (the comparator of 006c7c00): the first dwords of what two
  // pointers point at
  def(0x006c2cc0, 2, 'u32', (R, _, a, b) => {
    const m = R.m, id = x => m.u32(u32(m.u32(u32(x))));
    return u32(id(a) - id(b));
  });

  // 006c7c00 (thiscall on the deals; a person's base p; ret 4): the index of
  // p's entry in the array at +0x474 (count +0x478), by bsearch over the
  // person's id with a key object built at E-0x10; -1 without one (or
  // without bit 2 of the byte +0x10). esi, edi at E-0x18, E-0x1c.
  def(0x006c7c00, 1, 'u32', (R, t, p) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p);
    saveReg(R, u32(E - 0x18), 'esi');
    m.w32(u32(E - 0x14), u32(E - 0x10));
    saveReg(R, u32(E - 0x1c), 'edi');
    m.w32(u32(E - 4), 0);
    m.w32(u32(E - 0x10), 0xffffffff);
    m.w16(u32(E - 0xa), 0);
    m.w16(u32(E - 0xc), 0);
    m.w16(u32(E - 8), 0);
    if ((m.u8(u32(p + 0x10)) & 4) !== 0) {
      const base = m.u32(u32(t + 0x474));
      m.w32(u32(E - 0x10), m.u32(u32(p + 8)));
      if (base !== 0) {
        const e = u32(C(R, E - 0x34, { esi: t, edi: 0 }, 0x00a400a6, null, u32(E - 0x14), base, m.u32(u32(t + 0x478)), 4, 0x006c2cc0));
        if (e !== 0) return u32(e - base) >>> 2;
      }
    }
    return 0xffffffff;
  });

  // 004c47a0 (thiscall on the deals; a person's base; ret 4): that entry
  // (vf 0x24 of the list +0x470), or 0
  def(0x004c47a0, 1, 'u32', (R, t, p) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    const i = u32(C(R, E - 0xc, { esi: t }, 0x006c7c00, t, u32(p)));
    if ((i | 0) <= -1) return 0;
    return u32(V(R, E, {}, u32(t + 0x470), 0x24, i));
  });

  // ---- virtual methods first reached from here ------------------------------

  // the player's attributes that are vf 0x18 of an index
  for (const [addr, k] of [[0x0076d430, 8], [0x0076d470, 0x1d], [0x0076d4e0, 0x36], [0x0076d4f0, 0xd], [0x0076d500, 0xe],
    [0x0076d510, 0x27], [0x0076d540, 0xf], [0x0076d590, 0x10], [0x0076d5a0, 0x11], [0x0076d5b0, 0x12], [0x0076d5f0, 0x13],
    [0x0076d610, 0x20], [0x0076d650, 0x31], [0x0076d680, 0x24], [0x0076d6b0, 0x16]]) {
    def(addr, 0, 'u32', (R, t) => u32(V(R, R.sp - 8, {}, u32(t), 0x18, k)));
  }

  // 0046de70: the byte +0x28
  def(0x0046de70, 0, 'u32', (R, t) => lo(eaxIn(R), R.m.u8(u32(u32(t) + 0x28))));

  // a manager's preferences: a byte of the record at +0x30 (al; the rest of
  // eax the record's address), and vf 0x14 of 0x18
  for (const [addr, o] of [[0x00771250, 0xc], [0x00771280, 0xf], [0x00771290, 0x10], [0x007712c0, 0x13], [0x007712d0, 0x14],
    [0x007712e0, 0x15], [0x007712f0, 0x16]]) {
    def(addr, 0, 'u32', (R, t) => { const q = R.m.u32(u32(u32(t) + 0x30)); return lo(q, R.m.u8(u32(q + o))); });
  }
  def(0x00771360, 0, 'u32', (R, t) => u32(V(R, R.sp - 8, {}, u32(t), 0x14, 0x18)));

  // 00769e10 / 00769e50 (the player's vf 0x160 / 0x164; a flag; ret 4): the
  // word +8 / +0xa (after 00609ae0 of 1), with the flag as a percentage of
  // 10000. The argument's slot is scratch; esi at E-4.
  for (const [addr, o] of [[0x00769e10, 8], [0x00769e50, 0xa]]) {
    def(addr, 1, 'u32', (R, t, flag) => {
      const m = R.m, E = R.sp;
      t = u32(t);
      saveReg(R, u32(E - 4), 'esi');
      const r = u32(C(R, E - 0xc, { esi: t }, 0x00609ae0, t, 1));
      const w = m.u16(u32(t + o));
      if ((flag & 0xff) === 0) return lo16(r, w);
      m.w32(u32(E + 4), i16(w));
      return u32(ftol(i16(w) * f64(m, 0x00bede48) * f64(m, 0x00adb7d0)));
    });
  }

  // 00768e50 (the player's vf 0x100; a flag; ret 4): vf 0x18 of 0x3d, with
  // the flag a point more for every 1000 vf 0x160 is short of 10000 (al; ebx
  // the sum)
  def(0x00768e50, 1, 'u32', (R, t, flag) => {
    const E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    if ((flag & 0xff) === 0) return u32(V(R, E - 0xc, { esi: t }, t, 0x18, 0x3d));
    saveReg(R, u32(E - 8), 'ebx');
    const n = div(0x2710 - i16(V(R, E - 0x10, { esi: t }, t, 0x160, 0)), 1000);
    const r = u32(V(R, E - 0x10, { esi: t, ebx: u32(n) }, t, 0x18, 0x3d));
    return lo(r, n + r);
  });

  // 00769390 (the player's vf 0x24): the greatest word 007723d0 gives over
  // the entries of the list +0x2c (at least 0), or ax = -1 when vf 0x20 is
  // not set. ecx at E-4 (its low byte then the index), edi, ebx, ebp, esi at
  // E-8 .. E-0x14.
  def(0x00769390, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = E - 0x14;
    t = u32(t);
    m.w32(u32(E - 4), t);
    saveReg(R, u32(E - 8), 'edi');
    let eax = u32(V(R, E - 0xc, { edi: t }, t, 0x20));
    if ((eax & 0xff) === 0) return lo16(eax, 0xffff);
    saveReg(R, u32(E - 0xc), 'ebx');
    saveReg(R, u32(E - 0x10), 'ebp');
    saveReg(R, S, 'esi');
    let best = 0, e = 0;
    const list = () => m.u32(u32(t + 0x2c));
    if (list() !== 0) e = u32(C(R, S - 8, { edi: t, ebp: 0 }, 0x00797330, list(), 0));
    for (let i = 0; ; i++) {
      const rg = { edi: t, ebx: i, ebp: u32(best), esi: e };
      m.w8(u32(E - 4), i);
      eax = u32(V(R, S - 4, rg, t, 0x20));
      const n = (eax & 0xff) !== 0 ? i8(C(R, S - 4, rg, 0x00522880, list())) : 0;
      eax = u32(n);
      if (!(i8(i) < i8(n))) break;
      if (list() === 0) continue;
      e = u32(C(R, S - 8, rg, 0x00797330, list(), m.u32(u32(E - 4))));
      if (e === 0) continue;
      rg.esi = e;
      if (i16(C(R, S - 8, rg, 0x007723d0, e, 0)) > i16(best)) best = u32(C(R, S - 8, rg, 0x007723d0, e, 0));
    }
    return lo16(eax, best);
  });

  // 00755a30 (a club's vf 0x38): the first team's word +0x48 (without a
  // team the original reads address 0x48 and faults)
  def(0x00755a30, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    const e = i8(m.u8(u32(t + 0x60))) > 0 ? u32(V(R, R.sp - 8, {}, u32(t + 0x58), 0x24, 0)) : 0;
    return lo16(e, m.u16(u32(e + 0x48)));
  });

  // 0075f200, 0075f0f0 (a person, this at the part of the base +0xb0; an
  // argument; ret 4): vf 0xb0 of the argument's vf 8 (-1 without it), in
  // the argument's slot; vf 0x20 of the contract with the club (vf 0xe4),
  // 7 without one. 0076da40, 0076dc30: the base's vf 0xb4 and 0x158, this
  // adjusted, then these.
  const whole = (m, t) => u32(t - 0xb0 + m.u32(u32(m.u32(u32(t - 0xb0)) + 4)));
  def(0x0075f200, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x);
    saveReg(R, u32(E - 4), 'esi');
    const v = x !== 0 ? u32(V(R, E - 8, { esi: t }, x, 8)) : 0xffffffff;
    return u32(V(R, E, {}, whole(m, t), 0xb0, v));
  });
  def(0x0075f0f0, 1, 'u32', (R, t, club) => {
    const E = R.sp;
    if (u32(club) === 0) { h('f0f0:none'); return lo(0, 7); }
    const k = u32(V(R, E - 8, {}, whole(R.m, u32(t)), 0xe4, u32(club)));
    if (k === 0) { h('f0f0:none'); return 7; }
    return u32(V(R, E - 4, {}, k, 0x20));
  });
  for (const [addr, to] of [[0x0076da40, 0x0075f200], [0x0076dc30, 0x0075f0f0]]) {
    def(addr, 1, 'u32', (R, t, x) => u32(at(R, R.sp, to, u32(t - (R.m.u32(u32(t - 4)) | 0) + 0xcc), u32(x))));
  }
  // 0079ab70 (thiscall on a list of a person's favourites; an id; ret 4):
  // al = 1 when an entry (of the kinds 00787aa0 allows) points at an object
  // whose vf 8 is the id. ecx at E-4 (its low byte then the index), ebx, ebp,
  // esi, edi at E-8 .. E-0x14.
  def(0x0079ab70, 1, 'u32', (R, t, id) => {
    const m = R.m, E = R.sp, S = E - 0x14;
    t = u32(t); id = u32(id);
    m.w32(u32(E - 4), t);
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'ebp');
    saveReg(R, u32(E - 0x10), 'esi');
    saveReg(R, S, 'edi');
    m.w8(u32(E - 4), 0);
    let e = 0;
    for (let i = 0; i < i8(m.u8(u32(t + 8))); i++) {
      m.w8(u32(E - 4), i);
      const rg = { ebx: i, ebp: id, esi: e, edi: t };
      e = u32(V(R, S - 8, rg, t, 0x1c, m.u32(u32(E - 4))));
      rg.esi = e;
      if (m.u32(u32(e + 4)) !== 0 && (C(R, S - 4, rg, 0x00787aa0, e) & 0xff) !== 0) {
        const v = u32(V(R, S - 4, rg, m.u32(u32(e + 4)), 8));
        if (v === id) { h('ab70:found'); return lo(v, 1); }     // untested
      }
      m.w8(u32(E - 4), i + 1);
    }
    return lo(eaxIn(R), 0);
  });

  // 0075f240 (a person, this at the part of the base +0xb0; an id; ret 4):
  // al = 1 when the object at -0x94 has that id (vf 8), else 0079ab70 of
  // the favourites at -0x34; 0076da30, the base's vf 0xb0: this adjusted
  def(0x0075f240, 1, 'u32', (R, t, id) => {
    const m = R.m, E = R.sp;
    t = u32(t); id = u32(id);
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    const o = m.u32(u32(t - 0x94));
    if (o !== 0) {
      const v = u32(V(R, E - 0xc, { esi: t, edi: id }, o, 8));
      if (v === id) { h('f240:own'); return lo(v, 1); }         // untested
    }
    const f = m.u32(u32(t - 0x34));
    if (f === 0) { h('f240:none'); return 0; }
    return u32(C(R, E - 0x10, { esi: t, edi: id }, 0x0079ab70, f, id));
  });
  def(0x0076da30, 1, 'u32', (R, t, x) => u32(at(R, R.sp, 0x0075f240, u32(t - (R.m.u32(u32(t - 4)) | 0) + 0xcc), u32(x))));

  // 00768ec0 (a player, this at the base; a byte k; ret 4): a rating's points
  // on the 1 .. 20 scale by the word at -0x90 (as 00790950 of a member of
  // staff: x = (word + 2 k) / 20 + 10; (x + x x / 10) / 3 + 1/2 between 1 and
  // 20, toward zero; al = 1 for x below 1). The word at E-4, k in its slot.
  // 0076de40: the base's vf 0x1c8, this adjusted; 00771530: 00790950's for
  // another class
  def(0x00768ec0, 1, 'u32', (R, t, k) => {
    const m = R.m, E = R.sp;
    const a = i16(m.u16(u32(u32(t) - 0x90))), b = i8(k);
    const K = x => f64(m, x);
    m.w32(u32(E - 4), u32(a));
    m.w32(u32(E + 4), u32(b));
    const x = (a + (b + b)) * K(0x00adb640) + K(0x00adb7d8);
    const one = K(0x00ab62b8), top = K(0x00beda48);
    if (x < one) { h('8ec0:1'); return u32((a & ~0xffff) | 0x3901); }  // untested
    const y = (x + x * x * K(0x00adb5f0)) * K(0x00bfdc18) + K(0x00ab5ec8);
    return u32(B.ftolAt(R, u32(E - 4), y > one ? 0x00768f5d : 0x00768f4c, y > one ? (y < top ? y : top) : one));
  });
  def(0x0076de40, 1, 'u32', (R, t, k) => u32(at(R, R.sp, 0x00768ec0, u32(t - (R.m.u32(u32(t - 4)) | 0)), u32(k))));
  // (0079a560 through 0079a570: the same, 0x38 further down)
  def(0x0079a560, 1, 'u32', (R, t, k) => u32(at(R, R.sp, 0x00768ec0, u32(t - (R.m.u32(u32(t - 4)) | 0) - 0x38), u32(k))));
  def(0x00771530, 1, 'u32', (R, t, k) => u32(at(R, R.sp, 0x00790950, u32(t - (R.m.u32(u32(t - 4)) | 0) - 0x1a4), u32(k))));

  // 00790ac0, 00771500 (a manager's base's vf 0x13c): 007ed390 (al = 1),
  // this adjusted
  for (const [addr, d] of [[0x00790ac0, 0x2c], [0x00771500, 0x1d0]]) {
    def(addr, 0, 'u32', (R, t) => u32(at(R, R.sp, 0x007ed390, u32(t - (R.m.u32(u32(t - 4)) | 0) - d))));
  }

  // ---- 006861d0 --------------------------------------------------------------

  // 006861d0 (thiscall on a person c (a player); ret 0x34): slot, the word
  // of position and side bits; flags; the club; its manager or 0; a list of
  // the persons already chosen or 0; the least value asked for (-1 none);
  // two 64-bit sets of role bits; a word of role bits; a second slot; a
  // flag. Returns the value, or -10000 (nothing), -1000000 (not wanted for
  // the nation), a value less 500000 (too poor).
  // ebx, ebp, esi, edi at E-0x68 .. E-0x74 (= S). Locals (S + n):
  //   10..13 bytes (11 the age, 12 a least value is asked for), 14 the
  //   value, 18 the fit for the slot (then for both), 1c the table that
  //   turns a rating into points, 20 the club +0x1c when it plays (vf
  //   0x18), 24 the person's team (vf 0x90), 28 a mean ability, 2c the
  //   season's record (007cb1f0), 30 / 54 vf 0x160 / 0x164, 34 days (vf
  //   0x1cc), 38 the contract with the club (vf 0xe4), 3c the slots the
  //   person fills (0071edd0), 40 a percentage, 44 the current club, 48,
  //   4c, 50 scratch, 58 / 60 / 6c doubles (6c the season's mean mark), 68
  //   00723c90; the argument slots 78 .. a8 are scratch as well.
  def(0x006861d0, 13, 'u32', (R, c) => {
    const m = R.m, E = R.sp, S = u32(E - 0x74);
    c = u32(c);
    saveReg(R, u32(E - 0x68), 'ebx');
    saveReg(R, u32(E - 0x6c), 'ebp');
    saveReg(R, u32(E - 0x70), 'esi');
    saveReg(R, S, 'edi');
    // the registers the original holds; from `lowB` on ebx's low byte is bl
    let ebp = 0, edi = 0, ebx = 0, bl = 0, lowB = false;
    const rg = () => ({ ebp: u32(ebp), edi: u32(edi), ebx: lowB ? u32((ebx & ~0xff) | (bl & 0xff)) : u32(ebx), esi: c });
    const A = (addr, ecx, ...a) => u32(C(R, S - 4 - 4 * a.length, rg(), addr, ecx, ...a));
    const X = (obj, slot, ...a) => u32(V(R, S - 4 - 4 * a.length, rg(), obj, slot, ...a));
    const cb = vb(m, c, 4);                      // the person's base
    const cv = (slot, ...a) => X(c, slot, ...a);
    const bv = (slot, ...a) => X(cb, slot, ...a);
    const r = (slot, ...a) => i8(cv(slot, ...a));       // a rating or attribute byte
    const w = (slot, ...a) => i16(cv(slot, ...a));      // a word
    const d = n => m.u32(u32(S + n)) | 0;
    const p = n => m.u32(u32(S + n));
    const wd = (n, v) => m.w32(u32(S + n), u32(v));
    const b = n => i8(m.u8(u32(S + n)));
    const wb = (n, v) => m.w8(u32(S + n), v & 0xff);
    const K = a => f64(m, a);
    const D = n => f64(m, S + n);
    const wD = (n, x) => w64(m, S + n, x);
    const reg = key => u32(C(R, S - 8, rg(), REG, null, m.u8(key)));
    // an integer put in a scratch slot and loaded from it
    const st = (n, v) => { wd(n, v); return v | 0; };
    const NONE = 0xffffd8f0;
    const fl = () => p(0x7c);
    // the least value cannot be reached any more
    const below = n => m.u8(u32(S + 0x12)) !== 0 && div(Math.imul(ebp, 0xc8), n) < d(0x8c);

    for (const n of [0x30, 0x54]) wd(n, 0x2710);
    wd(0x14, 0); wd(0x18, 0); wd(0x48, 0); wb(0x13, 0); wd(0x58, 0);
    wd(0x50, 0xffffffff); wd(0x28, 0); wb(0x12, 0); wd(0x40, 0x64);
    wd(0x68, u32(C(R, S - 4, Object.assign({}, R.regs, { esi: c, ebx: 0 }), 0x00723c90, cb)));
    ebp = fl(); edi = ebp & 0x4000;
    wd(0x4c, 0);
    wd(0x1c, (fl() & 0x4000) !== 0 ? 0x00d1cdc4 : 0x00d1cd98);
    wd(0x3c, cv(0x80));
    if (p(0x3c) === 0) { h('6259'); return NONE; }              // untested

    // 0068625f: the season's mark
    {
      const o = ebx = reg(0x00d0d30c);
      const s = o !== 0 ? m.u32(u32(o + 8)) : 0;
      let x;
      if (s !== 0 && A(0x007ce5f0, s) !== 0) {
        const y = u32(C(R, S - 8, rg(), 0x007ce5f0, s));
        x = C(R, S - 8, rg(), 0x007cb100, y, 0);
      } else { h('6298'); x = K(0x00ab6ea0); }                  // untested
      wD(0x6c, x);
    }
    {
      const s = A(0x00722050, cb);
      if (s === 0) h('62c2');                                   // untested
      wd(0x2c, s !== 0 ? A(0x007cb1f0, s) : 0);
    }
    const club = ebx = p(0x80);
    {
      const o = club !== 0 ? m.u32(u32(club + 0x1c)) : 0;
      const on = o !== 0 && (X(o, 0x18) & 0xff) !== 0;
      if (!on) h('62ee');                                       // untested
      wd(0x20, on ? m.u32(u32(club + 0x1c)) : 0);
    }
    wd(0x38, bv(0xe4, club));
    if (p(0x84) === 0 && club !== 0 && A(0x0074d2e0, club) !== 0) {
      h('6329');
      const x = u32(C(R, S - 8, rg(), 0x0074d2e0, club));
      wd(0x84, A(0x00756af0, x, 1));
    }
    const man = p(0x84);
    const age = i8(bv(0x28, 0x00d54f98));
    wb(0x11, age);
    bl = age;
    ebx = (club & 0xffffff00) | (age & 0xff);
    const team = bv(0x90);
    wd(0x24, team);
    if (team === 0) h('6385');
    const cur = team !== 0 ? A(0x0074d2e0, team) : 0;
    wd(0x44, cur);
    const home = p(0x20);

    // 0068638d: for a nation's team
    if ((fl() & 0x4000) !== 0) {
      const NOT = 0xfff0bdc0;
      if (age > 0x2a) { h('6448'); return NOT; }                // untested
      edi = club;
      const nat = () => A(0x00722090, vb(m, A(0x0074f5b0, club, 1), 4));
      if (A(0x0074f5b0, club, 1) !== 0 && nat() !== 0 && (m.u8(u32(nat() + 0xb4)) & 0x10) !== 0 && cur !== home) {
        const o = reg(0x00d0d31e);
        edi = o;
        const q = nat();
        if ((A(0x0066df40, o, cb, q) & 0xff) === 0) { h('6448:list'); return NOT; }  // untested
        h('6457');                                              // untested
        wd(0x4c, 0x64);
      } else h('6463:nation');
    }
    if ((fl() & 0x2000000) !== 0) {
      h('646b');
      if (age > 0x17) { h('6471'); return NONE; }
    }
    if ((fl() & 0x40000000) !== 0 && age < 0x18) { h('6481'); wd(0x14, 0x32); }
    const slot = ebx = p(0x78);
    if ((slot & 0xffff) === 0) { h('6492'); wd(0x7c, fl() | 0x400); }
    const flags = ebp = fl();
    if ((flags & 0x200800) === 0) {
      wd(0x30, edi = cv(0x160, 0));
      wd(0x54, cv(0x164, 0));
      wd(0x40, div(i16(p(0x30)), 100));
    } else h('649c:no');
    if (p(0xa8) !== 0) { h('64e9'); wd(0x8c, 0); wb(0x12, 1); }
    else if (d(0x8c) > -1) { h('6500'); wb(0x12, 1); }
    if (home !== 0 && home === cur) { h('6513'); wd(0x28, cv(0x10)); }
    else if (man !== 0) {
      h('6527');
      const x = u32(C(R, S - 8, rg(), 0x007ce5c0, vb(m, man, 4)));
      wd(0x28, A(0x007237a0, cb, x, 1));
    } else if (home !== 0) { h('654e'); wd(0x28, A(0x007595b0, home, cb, 1)); }  // untested
    else h('654c');                                             // untested
    wd(0x3c, i16(m.u16(u32(A(0x0071edd0, p(0x3c), u32(S + 0x60)) + 4))));
    if ((p(0x3c) & 0xffff) === 0) { h('657f'); wd(0x18, 0xffffff9c); }  // untested
    wd(0x34, bv(0x1cc, 1));
    const noSlot = (flags & 0x400) !== 0;
    wd(0x60, flags & 0x400);
    ebp = flags & 0x400;

    // 006865b1 / 00686c43: the points of the rating(s) for the position of a
    // slot (the first adds them to the fit; the second gives them)
    const pts = v => i16(m.u16(u32(p(0x1c) + 2 * i8(v))));
    const less5 = v => i8(v - 5);
    // the larger of two ratings, as the original asks for them (again when
    // it is above the best so far)
    // the original keeps the best so far in bl
    const low = v => { ebx = (ebx & ~0xff) | (v & 0xff); return v; };
    const more = (best, slot2) => { low(best); return r(slot2) > best ? low(r(slot2)) : best; };
    // the smaller of two ratings (x asked for first, then y; the smaller
    // one again)
    const least = (x, y) => { const v = r(x); return r(y) < v ? r(y) : r(x); };
    function position(sl, second) {
      const tag = second ? '2:' : '1:';
      const hh = k => h(tag + k);
      if ((sl & 1) !== 0) { hh('goal'); const x = r(0x84); return (Math.imul(x, r(0x84)) - 0x12c) | 0; }
      if ((d(0x3c) & 1) !== 0) { hh('keeper'); return -0xc8; }
      if ((sl & 2) !== 0) { hh('2'); return pts(r(0x88)); }
      if ((sl & 4) !== 0) { hh('4'); return pts(r(0x8c)); }
      if ((sl & 0xffff) === 8) {
        hh('8');
        let v = low(r(0xa0));
        v = more(v, 0x8c); v = more(v, 0x90); v = more(v, 0x94);
        return pts(i8(ftol(st(0xa8, r(0x90) + v) * K(0x00ab5ec8))));
      }
      const side = (sl & 0x80) !== 0, both = (sl & 0x800) !== 0;
      if ((sl & 0x70) !== 0) edi = sl & 0x800;
      if ((sl & 8) !== 0) { hh(!both && !side ? '8w' : '8s'); return pts(r(!both && !side ? 0x90 : 0xa0)); }
      if ((sl & 0x10) !== 0) {
        if (!both && !side) {
          let v;
          if ((sl & 0xffff) === 0x10) {
            hh('10');
            v = low(r(0x98)); v = more(v, 0x94); v = more(v, 0x90);
          } else {
            hh('10w');
            v = low(r(0x94));
            if (r(0x98) > v + 5) { hh('10w-98'); v = less5(r(0x94)); }
            if (r(0x90) > v + 5) { hh('10w-90'); v = less5(r(0x90)); }
          }
          return pts(v);
        }
        hh('10s');
        let v = low(r(0x94));
        wb(0xa8, v);
        if (r(0x98) > v) { v = low(r(0x98)); wb(0xa8, v); }
        if (both && least(0xa4, 0x9c) - 5 > v) { hh('10s-a4'); return pts(less5(least(0xa4, 0x9c))); }
        if (side && least(0xa8, 0x9c) - 5 > v) { hh('10s-a8'); return pts(less5(least(0xa8, 0x9c))); }
        return pts(v);
      }
      if ((sl & 0x20) !== 0) {
        if (!both && !side) {
          hh('20');
          const a = r(0xb4);
          let v = i8(ftol(st(0xa8, a + r(0x98)) * K(0x00ab5ec8)));
          v = more(v, 0x98);
          return pts(v);
        }
        hh('20s');
        let v = low(r(0x98));
        wb(0xa8, v);
        if (second && r(0x94) > v) { v = low(r(0x94)); wb(0xa8, v); }
        if (both && least(0xa4, 0x9c) > v) { hh('20s-a4'); v = least(0xa4, 0x9c); if (second) return pts(v); }
        else if (side && least(0xa8, 0x9c) > v) { hh('20s-a8'); v = least(0xa8, 0x9c); if (second) return pts(v); }
        if (!second) v = more(v, 0x94);
        return pts(v);
      }
      if ((sl & 0x40) !== 0) {
        if (!both && !side) { hh('40'); return pts(r(0x9c)); }
        hh('40s');
        let v = low(r(0x9c));
        wb(0xa8, v);
        if (second && r(0x98) > v) { v = low(r(0x98)); wb(0xa8, v); }
        // (the original takes nothing off here, as it does everywhere else)
        if (both && least(0xa4, 0x94) - 5 > v) { hh('40s-a4'); v = least(0xa4, 0x94); if (second) return pts(v); }
        else if (side && least(0xa8, 0x94) - 5 > v) { hh('40s-a8'); v = less5(least(0xa8, 0x94)); if (second) return pts(v); }
        if (!second) v = more(v, 0x98);
        return pts(v);
      }
      hh('none');
      return 0x64;
    }
    // 00687383 / 00687541: 5 times the rating for the side of a slot (or
    // two ratings mixed), 100 for none
    const mixed = (x, y) => {
      const v = more(i8(ebx = div(r(x), 2)), 0xac);
      const q = div(r(y), 4);
      return (v * 5 + q - 5) | 0;
    };
    const slot2 = p(0xa4);
    const two = (slot2 & 0xffff) !== 0 && (slot2 & 0xffff) !== (slot & 0xffff);
    if (noSlot) { h('736a'); wd(0x18, d(0x18) + 0x96); ebp = d(0x48); }
    else {
      wd(0x18, d(0x18) + position(slot, false));
      ebp = two ? position(slot2, true) : d(0x48);
    }
    if ((flags & 0x600) === 0) {
      edi = d(0x18);
      wd(0xa8, edi);
      const first = edi;
      let pace = false;
      if ((slot & 0x1000) !== 0) { h('7397'); edi = (edi + 10 * (r(0xb4) - 0xa)) | 0; }
      else if ((slot & 0x80) !== 0) { h('73b6'); edi = (edi + 5 * r(0xa8)) | 0; }
      else if ((slot & 0x100) !== 0) { h('73d3'); edi = (edi + mixed(0xa8, 0x10c)) | 0; pace = true; }
      else if ((slot & 0x200) !== 0) { h('7415'); edi = (edi + 5 * r(0xac)) | 0; pace = true; }
      else if ((slot & 0x400) !== 0) { h('7461'); edi = (edi + mixed(0xa4, 0x138)) | 0; pace = true; }
      else if ((slot & 0x800) !== 0) { h('751e'); edi = (edi + 5 * r(0xa4)) | 0; }
      else { h('7533'); edi = (edi + 0x64) | 0; }
      wd(0x18, edi);
      if (pace && (slot & 4) !== 0) {
        ebx = r(0x124);
        ebx = (ebx + r(0x104)) | 0;
        if (ebx < 0xf) {
          h('74e0');
          let y = edi = 0xf - r(0x104);
          y = (y - r(0x124)) | 0;
          edi = (d(0x18) - 2 * Math.imul(y, y)) | 0;
          wd(0x18, edi);
        } else h('74db');
      }
      if (two) {
        if ((slot2 & 0x1000) !== 0) { h('755a'); ebp = (ebp + 5 * r(0xb4)) | 0; }
        else if ((slot2 & 0x80) !== 0) { h('7576'); ebp = (ebp + 5 * r(0xa8)) | 0; }
        else if ((slot2 & 0x100) !== 0) { h('7593'); ebp = (ebp + mixed(0xa8, 0x10c)) | 0; }
        else if ((slot2 & 0x200) !== 0) { h('75ed'); ebp = (ebp + 5 * r(0xac)) | 0; }
        else if ((slot2 & 0x400) !== 0) { h('7607'); ebp = (ebp + mixed(0xa4, 0x138)) | 0; }
        else if ((slot2 & 0x800) !== 0) { h('7646'); ebp = (ebp + 5 * r(0xa4)) | 0; }
        else { h('765b'); ebp = (ebp + 0x64) | 0; }
        edi = div((ebp + 2 * edi) | 0, 3);
        wd(0x18, edi);
      }
      edi = (edi - first) | 0;
      if (first < edi) { h('7683'); wd(0x18, 2 * first); }
    } else { h('768c'); wd(0x18, d(0x18) + 0x32); }

    // 00687691: the mean (ebp over bl) of the abilities the flags ask for
    lowB = true;
    if ((flags & 0x40) !== 0) {
      h('7698');
      bl = 1;
      ebp = div(w(0x10), 50);
      if (m.u8(u32(S + 0x12)) !== 0 && Math.imul(ebp, 0xc8) < d(0x8c)) { h('76d0'); return NONE; }
    } else { h('76df'); bl = b(0x13); ebp = d(0x58); }
    if ((flags & 0x10) !== 0 && bv(0x60) !== 0) {
      h('770b');
      bl = i8(bl + 1);
      const n = i16(m.u16(u32(bv(0x60) + 0xbc)));
      const x = st(0xa4, w(0x14));
      wd(0xa4, n);
      ebp = (ebp + ftol(x / ((K(0x00ab5ec0) - n * K(0x00bede48)) * K(0x00adc678)))) | 0;
      if (below(bl)) { h('7786'); return NONE; }
    }
    if ((flags & 0x20) !== 0) {
      h('7793');
      bl = i8(bl + 1);
      ebp = (ebp + div(w(0xc), 50)) | 0;
      if (below(bl)) { h('77cf'); return NONE; }
    }
    const season = p(0x2c);
    // a figure of the season's record (007c97a0) with its default
    const figure = (kind, which, x) => C(R, S - 0x14, rg(), 0x007c97a0, season, kind, which, ...words(x));
    wd(0xa8, flags & 4);
    if ((flags & 4) !== 0) edi = season;
    if ((flags & 4) !== 0 && season !== 0 && (bv(0x144) & 0xff) === 0) {
      const v = ftol(figure(0x1f, 4, K(0x00ab6e90)) * K(0x00beda48));
      h('7805');
      if (v !== 0) { h('782b'); bl = i8(bl + 1); ebp = (ebp + v) | 0; }  // untested
    }
    if (man !== 0) {
      edi = man;
      const guess = kind => A(0x00723970, vb(m, man, 4), c, kind, p(0x28));
      if ((flags & 0x80) !== 0) {
        h('7846');
        if (bl !== 0) wd(0x28, div(Math.imul(ebp, 0x32), bl));
        const v = guess(2);
        bl = i8(bl + 1);
        ebp = (ebp + i16(v)) | 0;
        wd(0x50, v);
        if (below(bl)) { h('7898'); return NONE; }
      }
      if ((flags & 0x100) !== 0) {
        if (bl !== 0) {
          if (cur === home) {
            h('78b9');
            const x = cv(8) & 0xffff;
            edi = bl;
            wd(0x28, x * 0x19 + div(Math.imul(ebp, 0x19), bl));
          } else { h('78db'); wd(0x28, div(Math.imul(ebp, 0x32), bl)); }
        } else h('78ea');
        edi = guess(1) | 0;
        if (age > 0x22) { h('7911'); edi = (edi - 0x19) | 0; }
        else if (age > 0x1f) { h('791d'); edi = (edi - 0xa) | 0; }
        if (r(0xb8) < 6) { h('792e'); edi = (edi - 0xa) | 0; }
        else if (r(0xb8) < 0xa) { h('7941'); edi = (edi - 5) | 0; }
        if (r(0x124) < 6) { h('7952'); edi = (edi - 0xf) | 0; }
        else if (r(0x124) < 0xa) { h('7965'); edi = (edi - 0xa) | 0; }
        const v = d(0x50);
        if (i16(v) > -1 && i16(edi) < i16(v)) { h('7977'); edi = v; }
        ebp = (ebp + i16(edi)) | 0;
        bl = i8(bl + 1);
        if (below(bl)) { h('799d'); return NONE; }
      }
      edi = man | 0;
    } else edi = 0;

    // 006879aa: how he has played this season, weighed by the days
    const mark = () => D(0x6c);
    // a mean of x and 7.5 by the days out of 365
    const byDays = x => { const n = d(0x34); return ((K(0x00bfde00) - n) * K(0x00beda50) + n * x) * K(0x00b13100); };
    const lessOne = () => { const v = i8(bl - 1); wb(0x8c, v < 0 ? 0 : v); };
    const recent = () => club === team && man !== 0 && d(0x34) < 0x16d;
    if ((flags & 0x40000) !== 0 && season !== 0 && (bv(0x144) & 0xff) === 0) {
      wb(0x8c, bl);
      let x = st(0xa4, i8(C(R, S - 8, rg(), 0x007c96c0, null, u32(season + 0x24)))) * K(0x00ab6eb0);
      h('79e0');
      if (recent()) {
        h('7a2b');
        x = byDays(x);
        if ((flags & 0x100) !== 0) lessOne();
      }
      if (x > 0) {
        h('7a81');
        const n = st(0x8c, b(0x8c));
        ebp = (ebp + i8(ftol((x * (K(0x00beda48) / mark()) - K(0x00beda48)) * n))) | 0;
      } else h('7ab7');                                         // untested
    }
    if ((flags & 2) !== 0 && season !== 0 && (bv(0x144) & 0xff) === 0) {
      let x = mark();
      wb(0x8c, bl);
      const q = bl !== 0 ? div(ebp, bl) : 0;
      const up = n => {
        x = mark() + K(0x00ab5ec8);
        const y = st(0xa4, n) * f32(m, 0x00bfddf8) + mark();
        wD(0x58, y);
        if (!(x < y)) x = y;
      };
      if (bl !== 0 && q > 0x96) { h('7b0a'); up(q - 0x96); }
      else if (i16(d(0x28)) > 0x1d4c) { h('7b54'); up(i16(d(0x28)) - 0x96); }
      else h('7b96');
      x = figure(0x20, 5, x);
      if (x === 0) { h('7bba'); x = mark(); }
      if (age > 0x21) {
        const y = mark() + K(0x00be8f98);
        wD(0x58, y);
        h('7bc7');
        if (x > y) { h('7be0'); x = y; }
      }
      if (recent()) {
        h('7c0d');
        wD(0x58, byDays(x));
        const old = (A(0x00411dd0, c) & 0xff) !== 0 ? 0x23 : (A(0x00411e70, c) & 0xff) !== 0 ? 0x21 : 0x22;
        x = D(0x58);
        if (age > old && x > mark()) { h('7c65'); x = mark() * f32(m, 0x00adb630) + x * K(0x00ab5ec8); }
        if ((flags & 0x100) !== 0) { h('7c82'); lessOne(); }
      }
      wD(0x58, K(0x00bfddf0) / mark());
      if (x > 0) {
        h('7cbb');
        const y = x * D(0x58);
        const n = st(0x8c, b(0x8c));
        ebp = (ebp + i8(ftol((y - K(0x00bfddf0)) * n))) | 0;
      } else h('7ce9');                                         // untested
      if (team === club) {
        edi = season;
        x = figure(0x20, 0, mark());
        if (x === 0) { h('7d26'); x = mark(); }
        if (x > 0) {
          h('7d39');
          const y = x * D(0x58);
          ebp = (ebp + i8(ftol((y * K(0x00ab5ec8) - K(0x00bfdde8)) * st(0x8c, bl)))) | 0;
        } else h('7d68');                                       // untested
        x = figure(0x32, 5, K(0x00bfcdd0));
        if (x !== 0) {
          h('7d92');
          ebp = (ebp + ftol((x * K(0x00bfdde0) - K(0x00be8af0)) * st(0x8c, bl))) | 0;
        } else h('7db8');
      }
    }
    const list = p(0x88);
    if (bl !== 0) {
      ebp = (d(0x14) + div(ebp, bl)) | 0;
      if (ebp > 0x96) {
        h('7dd8');
        const x = st(0x8c, ebp - 0x96);
        ebp = ftol((x + x) + K(0x00adb7e8)) | 0;
      }
      if (list !== 0 && m.u32(u32(list + 0x10)) !== 0) {
        if (bv(8) !== 0xffffffff) {
          h('7e25');                                            // untested
          const n = rem(bv(8), 0x14);
          ebp = (rem(m.u32(u32(list + 0x10)), n + 1) + ebp - 0xa) | 0;
        }
      }
    } else { h('7e54'); ebp = d(0x14); }
    if ((flags & 8) !== 0 && (bv(0x144) & 0xff) === 0) {
      h('7e77');
      ebp = (ebp + ftol(st(0x8c, r(0x174) - 0xa) * K(0x00beda10))) | 0;
    }

    // 00687ea2: the attributes
    const contract = p(0x38);
    // |x - n| (x - n), the value asked for twice
    const signedSquare = (slot3, n) => { const x = edi = Math.abs(r(slot3) - n); return (edi = Math.imul(x, r(slot3) - n)); };
    if ((flags | 0) < 0) {
      h('7eae');
      if (contract !== 0 && (X(contract, 0x1c) & 0xff) === 2) {
        h('7ebf');                                              // untested
        ebp = (ebp + (d(0x18) >= 0x19 ? d(0x18) : 0x19)) | 0;
      }
      ebp = (ebp + div(signedSquare(0x108, 0xa), 20)) | 0;
      if ((slot & 1) === 0) { h('7f14'); ebp = (ebp + div(signedSquare(0x124, 0xa), 10)) | 0; }
    }
    edi = d(0x4c);
    if ((flags & 0x400000) !== 0) {
      if ((flags & 0x4000) !== 0) {
        h('7f69');                                              // untested
        wd(0x8c, 1);
        A(0x006a72a0, c, club, u32(S + 0x8c));
        if (d(0x8c) > -1) edi = 0x64;
      } else if ((slot & 0xffff) !== 0 && p(0x60) === 0) {
        h('7fbb');                                              // untested
        if ((A(0x006a72a0, c, club, 0) & 0xffff) === (slot & 0xffff)) {
          const x = w(0x16c) > 0x3e8 ? w(0x16c) : 0;
          edi = (2 * i16(d(0x40)) - div(x, (flags & 0x10000000) !== 0 ? 25 : 10)) | 0;
        }
      }
    }
    ebp = (ebp + edi) | 0;
    wd(0x14, ebp);
    lowB = false;
    const roles = ebx = p(0x90), roles2 = p(0x94), more3 = p(0xa0);
    // an attribute less n times a factor, toward zero
    const part = (slot3, n, k) => { ebp = (ebp + ftol(st(0x8c, r(slot3) - n) * K(k))) | 0; };
    const over = (slot3, n, by) => { ebp = (ebp + div((r(slot3) - n) | 0, by)) | 0; };
    const setPiece = () => (roles & 0x400) !== 0 || ((roles & 0x80) !== 0 && (more3 & 0x4000) !== 0);
    if ((flags & 0x8000) !== 0) {
      const any = (roles & 1) !== 0;
      if ((roles & 4) !== 0 || (any && (more3 & 2) !== 0)) {
        h('81db');
        part(0x14c, 0xa, 0x00bee8f8);
        if (r(0x94) === 0x14) { h('8216'); over(0x128, 0xa, 5); } else { h('8238'); over(0x128, 0, 5); }
        wd(0x14, ebp);
      } else if ((roles & 8) !== 0 || (any && (more3 & 4) !== 0)) {
        h('815a');
        for (const s of [0x104, 0x124, 0x13c]) part(s, 0xa, 0x00bee850);
        wd(0x14, ebp);
      } else if ((roles & 0x10) !== 0 || (any && (more3 & 8) !== 0)) {
        h('80d6');
        for (const s of [0x104, 0x124, 0x13c]) part(s, 0xa, 0x00bee8f8);
        wd(0x14, ebp);
      } else h('8259');
      if (setPiece()) {
        h('8285');
        for (const s of [0x13c, 0x15c]) ebp = (ebp + ftol(st(0x8c, signedSquare(s, 0xf)) * K(0x00bee850))) | 0;
        over(0xc4, 0, 10);
        wd(0x14, ebp);
      }
      if ((roles & 0x10000) !== 0) { h('8340'); over(0x130, 0, 7); wd(0x14, ebp); }
      else if ((roles & 0x20000) !== 0) { h('8359'); over(0x114, 0, 7); wd(0x14, ebp); }
      if ((roles2 & 8) !== 0) {
        h('8391');
        ebp = (ebp + r(0xb4) - 0x14) | 0;
        over(0x118, 0, 9); over(0x158, 0, 10);
        wd(0x14, ebp);
      }
      if ((roles2 & 0x20) !== 0) { h('83f0'); over(0x13c, 0xa, 2); over(0x158, 0, 15); over(0xe8, 0, 15); wd(0x14, ebp); }
      if ((roles2 & 0x80) !== 0) { h('845d'); over(0xe4, 0, 7); wd(0x14, ebp); }
      if ((roles2 & 0x800) !== 0) { h('848f'); over(0x14c, 0xa, 3); over(0x140, 0xa, 2); wd(0x14, ebp); }
      if ((roles & 0x40) !== 0) { h('84d5'); over(0x110, 0, 14); over(0xe8, 0, 14); over(0xec, 0xa, 2); wd(0x14, ebp); }
    }

    // 00688534: settling in another country
    if (home !== 0 && m.u32(u32(home + 0x9c)) !== 0 && bv(0x60) !== 0 && m.u32(u32(bv(0x60) + 0x8c)) !== 0) {
      const n = m.u32(u32(home + 0x9c));
      edi = n | 0;
      const own = A(0x0053e400, bv(0x60));
      wd(0x8c, own);
      if (A(0x0053e400, n) !== own) {
        h('85b9');
        A(0x006844a0, c, home, u32(S + 0x14), flags);
        ebp = d(0x14);
      }
    } else h('85d3');

    // 006885d3: tiredness and the condition
    if ((flags & 0x800) === 0) {
      edi = d(0x30);
      if ((flags & 0x200000) === 0) {
        if (w(0x16c) > 0x1f4) {
          if ((flags & 0x10000000) !== 0) {
            h('860b');                                          // untested
            edi = (edi + div(w(0x16c) - 0x1f4, -3)) | 0;
          } else {
            h('8639');                                          // untested
            edi = (edi + 0x1f4 - (cv(0x16c) | 0)) | 0;
            wd(0x30, edi);
            if (w(0x16c) > 0x384) {
              h('8662');                                        // untested
              const x = w(0x16c) - 0x384;
              const y = Math.imul(x, w(0x16c) - 0x384);
              edi = (edi + div(y, div(Math.imul(age, age), -12))) | 0;
            }
          }
        } else h('86b5');
        if (age < 0x14 && (flags & 0x10000100) === 0 && w(0x16c) > 0) {
          h('86d9');                                            // untested
          ebp = (ebp + div(Math.imul(Math.imul(w(0x16c), 0x14 - age), -5), 500)) | 0;
        }
      } else h('870d');
      let di = i16(edi);
      if (di < 0x1676) {
        const x = (Math.imul((d(0x18) - 0xfa) | 0, 0x64) + di) | 0;
        if (di >= 0xdac) { h('b462'); return u32(x); }
        h('8734');
        return u32(x - 0x7a120);
      }
      if (setPiece()) {
        h('8768');
        wD(0x90, st(0x8c, di));
        const x = i16(r(0x13c));
        di = i16(Math.imul(x - 0xf, 0x32) + ftol(D(0x90) * K(0x00bede48) * D(0x90)));
      }
      if (di < 0x2328) { h('87b6'); ebp = (ebp + div(di * 3, 100) - 0x118) | 0; }
      else { h('87d6'); ebp = (ebp + div(0x2710 - di, -100)) | 0; }
      if ((flags & 0x8000000) === 0) { h('87fd'); ebp = (ebp + div(0x2710 - i16(d(0x54)), -400)) | 0; }
      if ((cv(0x20) & 0xff) !== 0) {
        if ((flags & 0x20000000) !== 0) { h('8831'); ebp = (ebp - 0xc8) | 0; }
        else { h('8839'); ebp = (ebp - 0x14 - w(0x24)) | 0; }
      }
    } else {
      h('884e');
      if ((flags & 0x20000000) !== 0 && (cv(0x20) & 0xff) !== 0) { h('8860'); ebp = (ebp - 0x14 - w(0x24)) | 0; }
    }
    // _CIpow(x, 2.0) (00a40170) on a real PC is x * x exactly for these
    // integers (src/core/crt-pow.js; decision D5)
    const squareLeft = () => { const x = st(0x8c, 0x64 - i16(cv(0x164, 1))); return ftol(x * x); };
    const spare = (flags & 0x8000000) !== 0;
    wd(0xa4, flags & 0x8000000);
    if (spare && (flags & 0x200000) === 0 && w(0x164, 0) < 0x2710) {
      let by = 0;
      if (m.u32(u32(club + 0x20)) !== 0) { h('88bb'); by = 10; }
      else if (contract !== 0) {
        const k = i8(X(contract, 0x20)) - 1;
        by = [10, 10, 10, 30, 30, 0, 0, 10][k >>> 0] || 0;    // table 0068b478
        h('88ed-' + by);
      }
      if (by !== 0) {
        ebp = (ebp + div(squareLeft(), by)) | 0;
        if ((slot & 1) === 0 && (d(0x3c) & 1) === 0) {
          h('89a8');
          const x = d(0x18);
          wd(0x18, div(x < 0xc8 ? 0xc8 : x, 2) + div(x, 2));
        }
      }
    }
    ebx = fl();
    if ((flags & 0x200000) !== 0) {
      edi = d(0x40);
      const x = i16(d(0x40));
      if (x >= 0x63 && r(0x13c) > 0xe && r(0x100, 0) < 8 && w(0x16c) < 0x1f4) { h('8a17'); ebp = (ebp - 0xc8) | 0; }
      else if (spare) { h('8a2a'); ebp = (ebp + div(squareLeft(), -10)) | 0; }
      else { h('8a75'); ebp = (ebp + 0x64 - x) | 0; }
    }

    // 00688a81: the person's and the managers' opinions
    const nation = (flags & 0x4000) !== 0;
    wd(0x50, flags & 0x4000);
    ebx = home;
    ebp = (ebp + div(i8(bv(0x1ac, home)), nation ? -10 : -20)) | 0;
    ebp = (ebp + div(i8(bv(0x1b0, home)), nation ? 10 : 20)) | 0;
    wd(0x14, ebp);
    if (nation) {
      edi = club;
      const rep = () => i16(m.u16(u32(bv(0x60) + 0xbc)));
      if (club !== 0 && (bv(0x68) & 0xff) !== 0 && bv(0x60) !== 0) {
        h('8b2f');
        const a = rep(), e = rep();
        wd(0x8c, a); wd(0x8c, e);
        wD(0x90, a * K(0x00bede48) * e * K(0x00bede48));
        const own = i16(m.u16(u32(club + 0x48)));
        if (own > rep()) {
          h('8bbc');
          const x = rep(), y = i16(m.u16(u32(club + 0x48))), z = rep();
          const q = x / y * D(0x90);
          wd(0x8c, own);
          wD(0x90, z / own * q);
        }
        ebp = (ebp + ftol(st(0x8c, bv(0x68) & 0xff) * D(0x90))) | 0;
        wd(0x14, ebp);
      }
      if (team !== 0 && club !== 0 && m.u32(u32(team + 0x1c)) !== m.u32(u32(club + 0x1c)) &&
          i16(m.u16(u32(team + 0x48))) > i16(m.u16(u32(club + 0x48)))) {
        h('8cc1');
        const x = st(0xa4, i16(m.u16(u32(team + 0x48))));
        const y = st(0x8c, x - i16(m.u16(u32(club + 0x48)))) * K(0x00be8af8) * x * K(0x00bede48);
        wD(0x90, st(0x8c, div(i16(d(0x28)), 50)));
        ebp = (ebp + ftol(y < D(0x90) ? y : D(0x90))) | 0;
        wd(0x14, ebp);
      }
    }
    if (man !== 0) {
      const mb = vb(m, man, 4);
      edi = man;
      ebp = (ebp - div(i8(X(mb, 0x1a4, cb)), 2)) | 0;
      ebp = (ebp + div(i8(X(mb, 0x1a8, cb)), 2)) | 0;
      wd(0x14, ebp);
    } else h('8df5');                                           // untested
    edi = list;
    if ((flags & 0x2000) !== 0) {
      const q = v => (v < 1 ? 1 : v);
      if (list !== 0 && m.u32(list) === c) {
        h('8e11');                                              // untested
        const x = div(ebp, 20);
        ebp = (ebp + (x < 5 ? 5 : x)) | 0;
        wd(0x14, ebp);
      } else {
        const x = st(0xa4, div(cv(0x1a4), 1000));
        const y = 0x28 - div(ebp, 10);
        let v = ftol(Math.sqrt(x) / st(0x8c, y < 5 ? 5 : y)) | 0;
        h('8e33');
        if (v !== 0) {
          if (v < 0) { h('8ea3'); v = 0; }                      // untested
          else if (v > q(div(ebp, 20))) { h('8ec8'); v = q(div(ebp, 20)); }  // untested
          ebp = (ebp + v) | 0;
          wd(0x14, ebp);
        }
      }
    }
    if ((flags & 0x1000000) !== 0 && home !== 0 && (A(0x00723690, cb, home, 1, 1) & 0xff) !== 0) {
      const hn = m.u32(u32(home + 0x9c));
      if ((bv(0xb4, hn) & 0xff) === 0) {
        // a foreigner there: by the club's reputation (vf 0x38)
        let by;
        if (bv(0x98) !== 0 && m.u32(u32(bv(0x98) + 0x9c)) === hn) { h('8f67'); by = -1000; }
        else if ((A(0x00723690, cb, home, 1, 1) & 0xff) !== 0) { h('8fa0'); by = -250; }
        else { h('8fb9'); by = -500; }                          // untested
        ebp = (ebp + div(0x2af8 - i16(X(home, 0x38)), by)) | 0;
        wd(0x14, ebp);
      } else h('8f27');                                         // untested
    }
    if ((flags & 0x80000) !== 0 && list !== 0) {
      const add = m.u32(u32(list + 4)) === c ? 0x1e : m.u32(u32(list + 8)) === c ? 0x14 : m.u32(u32(list + 0xc)) === c ? 0xa : 0;
      h('8fe7-' + add);
      if (add !== 0) { ebp = (ebp + add) | 0; wd(0x14, ebp); }
    }

    // 0068900b: a transfer or loan listing, or a kind of contract
    const plus = v => wd(0x14, d(0x14) + v);
    // the share of the bids (004c47a0, for the club 006c20e0) that failed;
    // -1 when there is nothing to go by, `none` when there are no bids
    const share = (deals, none) => {
      const e = A(0x004c47a0, deals, cb);
      if (e === 0) { h('share:no-entry'); return -1; }
      if ((A(0x006c20e0, deals, cb, club) & 0xff) === 0) { h('share:not'); return -1; }  // untested
      const a = m.u16(u32(e + 4)), n = a + m.u16(u32(e + 6));
      if (n === 0) { h('share:none'); return none; }            // untested
      const v = i8(div(a * 100, n));
      h('share:' + (v < 0x46 ? 'low' : 'high'));
      return v < 0x46 ? v : -1;
    };
    ebp = contract;
    if (contract !== 0) {
      const k = contract;
      if ((flags & 0x10000) !== 0) {
        wb(0x8c, 0);
        const deals = reg(0x00d0d312);
        wd(0xa4, deals);
        const a = m.u32(u32(k + 0x28)), e = m.u32(u32(k + 0x2c));
        let v = 0, F = null;
        if ((a & 0x2808) !== 0) { h('9062'); F = [0x00bee8f8, 0x00beda10, 0x00ab5ec8, 0x00bee8f8]; }  // untested
        else if ((a & 0x41) !== 0 || (e & 0x20008) !== 0) { h('9117'); F = [0x00ab5ec8, 0x00bee8f8, 0x00bee850, 0x00ab5ec8]; }  // untested
        else if ((a | e) !== 0) { h('91b9'); F = [0x00bee850, 0x00ab5ec8, 0x00bfdc18, 0x00bee850]; }  // untested
        else h('9263');
        if (F !== null) {
          let f;
          if (man === 0) f = F[0];
          else if (i8(X(man, 0x44)) < 6 && i8(X(man, 0x64)) < 0xa) f = F[1];
          else if (i8(X(man, 0x44)) > 0xf) f = F[2];
          else f = F[3];
          const x = st(0xa0, i8(m.u8(u32(k + 0x30)))) * K(f);
          v = ftol(K(0x00bfddd8) < x ? K(0x00bfddd8) : x) | 0;
        }
        const kind = i8(X(k, 0x20));
        h('9278-' + kind);
        const other = (flags & 0x800000) !== 0;
        let s = -1;
        if (kind === 1) {
          v = (v + 0x19) | 0;
          if (!other) s = share(deals, -1);
        } else if (kind === 2) {
          v = (v + 0xf) | 0;
          if (!other) s = share(deals, b(0x8c));
        } else if (kind === 3) {
          if (other) v = (v + 0xa) | 0;
          else {
            const x = st(0xa0, Math.imul(i8(m.u8(u32(k + 0x33))) - i8(m.u8(u32(k + 0x32))), 5));
            const y = st(0xa0, i16(d(0x40)));
            v = (v + ftol(x + (y * K(0x00adb650) - K(0x00bfddd0)))) | 0;
            s = share(deals, b(0x8c));
          }
        } else if (kind === 7) v = (v - 0x14) | 0;
        if (s !== -1) v = (v + 0x32 - div(s, 2)) | 0;
        plus(v);
      } else if ((flags & 0x20000) !== 0) {
        wb(0x8c, 0);
        const deals = reg(0x00d0d312);
        const kind = i8(X(k, 0x20));
        h('949f-' + kind);
        let v = 0;
        if (kind >= 1 && kind <= 3) {
          v = -0x19;
          if ((flags & 0x800000) === 0) {
            const s = share(deals, b(0x8c));
            if (s !== -1) v = (div(s, 2) - 0x4b) | 0;
          }
        } else if (kind === 4 || kind === 5 || kind === 8) v = 0x19;
        plus(v);
        if ((flags & 0x10000800) === 0) {
          if (w(0x16c) < -0x3e8) { h('9570'); plus(-ftol(st(0x8c, w(0x16c)) * K(0x00bfddc8) + K(0x00bfcb90))); }  // untested
          else if (w(0x16c) > 0x1f4) { h('95b0'); plus(ftol(K(0x00ab5ed0) - st(0x8c, w(0x16c)) * K(0x00adb640))); }  // untested
        }
      }
    }

    // 006895e6: caps, and an older player with few of them
    const caps = () => bv(0x68) & 0xff;
    if ((flags & 0x100000) !== 0) {
      h('95f0');
      plus(caps() * 5 < 0x32 ? -caps() * 5 : -0x32);
    } else if (d(0xa8) !== 0 && (bv(0x144) & 0xff) === 0) {
      let f = 0;
      const x = [];
      if (age > 0x26) x.push([0x19, 0x00ab6c28], [0x28, 0x00ab5ec8], [0x100, 0x00ab6d10]);
      else if (age > 0x22) x.push([1, 0x00ab6c28], [0xa, 0x00ab5ec8], [0x19, 0x00adb628], [0x28, 0x00ab6d10]);
      else if (age > 0x1e) x.push([1, 0x00ab5ec8], [0xa, 0x00adb628], [0x19, 0x00ab6d10]);
      else if (age > 0x19) x.push([1, 0x00ab6d10], [5, 0x00afbe08], [0xa, 0x00bee8d0]);
      for (const [n, k] of x) if (n === 0x100 || caps() < n) { f = k; break; }
      h('9671-' + (age > 0x26 ? 27 : age > 0x22 ? 23 : age > 0x1e ? 'f' : age > 0x19 ? 'a' : 0) + '-' + f.toString(16));
      if (f !== 0) wd(0x14, ftol(d(0x14) * K(f)));
      if (team === 0) {
        if (w(0x14) < 0x1388) { h('98c7'); plus(-0x1e); }
      } else {
        const o = m.u32(u32(team + 0x30));
        if (o !== 0) { h('98d7'); plus(ftol(st(0x8c, i16(m.u16(u32(o + 0x60))) - 0x10) * K(0x00becc58))); }
      }
    }
    if ((bv(0x144) & 0xff) !== 0 && home !== 0) {
      const n = m.u32(u32(home + 0x9c));
      if (n !== 0 && m.u8(u32(n + 0xbf)) !== 0) { h('9937'); plus(-0x46); wd(0x18, d(0x18) - 0x78); }  // untested
    }

    // 00689949: at the club for a short time
    let val = ebx = d(0x14);
    const atLeast = (n, k) => {
      const x = st(0x8c, (val + n) | 0);
      wD(0x90, d(0x14) * K(k));
      val = ebx = ftol(x > D(0x90) ? x : D(0x90)) | 0;
    };
    if (cur !== 0 && club !== 0 && cur === home) {
      ebp = club; edi = 0;
      const y = edi = man !== 0 ? (i8(X(man, 0x44)) - 0xa) * 10 : 0;
      const status = () => i8(bv(0x158, club));
      if (d(0x34) < y + 0x5a && (status() === 3 || status() === 2 || status() === 1)) { h('99e5'); atLeast(0xa, 0x00adc648); }
      else if (d(0x34) < y * 5 + 0x21c && age < 0x18) {
        if ((flags & 0x100) !== 0) { h('9a4e'); atLeast(0xa, 0x00adb570); }
        else if (status() === 3 || status() === 2 || status() === 1 || status() === 4) { h('9b86'); atLeast(0xa, 0x00adc648); }
        else if (man !== 0 && i8(X(man, 0x50)) > 0xe && status() === 5) { h('9b31'); atLeast(0xa, 0x00adc648); }
        else { h('9b73'); atLeast(5, 0x00adb5f8); }
      } else { h('9bc1'); atLeast(5, 0x00adb5f8); }
      wd(0x14, val);
      if ((A(0x00411dd0, c) & 0xff) !== 0) { h('9c10'); atLeast(5, 0x00adb5f8); }
    }

    // 00689c50: the value times the fit
    const fit = d(0x18);
    if (flags === 0x800) { h('9c5c'); val = fit; }
    else if (fit < 0) { h('9c6a'); val = Math.imul(0x1f4 - val, fit); }
    else if (val < 1) { h('9c7d'); val = (val + fit) | 0; }
    else { h('9c81'); val = Math.imul(fit, val); }
    wd(0x14, val);
    if ((flags & 0x5000) === 0) { h('b460'); return u32(val); }
    if (val <= 0) { h('b460:low'); return u32(val); }

    // 00689c9b: what the manager looks for
    wD(0x6c, val);
    const part400 = ftol(val * K(0x00beeba8)) | 0;
    ebx = part400;
    let sum = Math.imul(part400, -0x1e);
    const young = (flags & 0x100) !== 0;
    wd(0x54, flags & 0x100);
    wd(0xa8, part400);
    wd(0x88, 0); wd(0x90, 0); wb(0x8c, 0); wb(0xa4, 0);
    const keeper = slot & 1;
    wd(0x4c, keeper);
    // the age to stay at
    if (keeper !== 0) wb(0x7c, young ? 0x19 : 0x1c);
    else wb(0x7c, ((slot & 4) | (young ? 0x2a : 0x32)) >> 1);
    if (club !== 0) wd(0x88, m.u32(u32(club + 0x34)) || m.u32(u32(club + 0x30)));
    if (team !== 0) {
      const o = m.u32(u32(team + 0x34)) || m.u32(u32(team + 0x30));
      if (o !== 0) wd(0x90, o);
    }
    if (club !== 0 && A(0x0074d2f0, club) !== 0) wb(0xa4, m.u8(u32(A(0x0074d2f0, club) + 0xa4)));
    if (team !== 0 && A(0x0074d2f0, team) !== 0) wb(0x8c, m.u8(u32(A(0x0074d2f0, team) + 0xa4)));
    else if (bv(0x60) !== 0) wb(0x8c, m.u8(u32(bv(0x60) + 0xa4)));
    wd(0xa0, val);
    if (man !== 0) {
      // the manager's preference (a byte times a factor) in the double +90,
      // then each attribute (less a middle value) times it and the 400th
      // part of the value
      const pref = (slot3, k) => wD(0x90, st(0x78, i8(X(man, slot3))) * K(k));
      const byInt = v => { sum = (sum + ftol(st(0x78, Math.imul(v, part400)) * D(0x90))) | 0; };
      const byDbl = (slot3, n) => { sum = (sum + ftol(st(0x78, r(slot3) - n) * D(0x60) * D(0x90))) | 0; };
      const nature = () => {
        byInt(i8(bv(0x17c)) - 0xa);
        byInt(0xa - r(0xe0));
        byInt(i8(bv(0x174)) - 0xa);
      };
      if ((keeper & 0xffff) !== 0) {
        h('9e1b');
        pref(0x30, 0x00adb5f0);
        nature();
      } else if ((slot & 4) !== 0) {
        h('9ed1');
        pref(0x20, 0x00adb640);
        for (const s of [0xec, 0x158, 0x14c]) byInt(r(s));
        pref(0x2c, 0x00adb5f0); byInt(r(0x15c) - 0xa);
        pref(0x30, 0x00adb5f0); nature();
        pref(0x3c, 0x00adb5f0); byInt(r(0x114) - 0x14);
        pref(0x40, 0x00adb5f0); wD(0x60, part400);
        byDbl(0xc4, 0xf); byDbl(0x130, 0xf);
        pref(0x48, 0x00b054f0);
        for (const s of [0x15c, 0x148, 0x13c]) byDbl(s, 0xf);
      } else {
        const wide = (slot & 0x38) !== 0, front = !wide && (slot & 0x40) !== 0;
        h(wide ? 'a1c4' : front ? 'a4b9' : 'a77c');
        sum = (sum + Math.imul(r(0xec), part400)) | 0;
        pref(0x20, 0x00adb5f0);
        wD(0x60, part400);
        for (const s of front ? [0x158, 0x14c, 0xe4] : [0x158, 0x14c, 0x128, 0xe4]) byDbl(s, 0xa);
        pref(0x2c, 0x00adb5f0);
        for (const s of [0xf8, 0x104, 0x140, 0x15c]) byDbl(s, front ? 0xf : 0xa);
        pref(0x30, 0x00adb5f0); nature();
        pref(0x48, 0x00adb5f0);
        for (const s of [0x15c, 0x148, 0x13c]) byDbl(s, 0xf);
      }
      const top = ftol(D(0x6c) * K(0x00adb5f0)) | 0;
      if (sum > top) { h('aaa6:top'); sum = top; }
      else {
        const least2 = ftol(st(0x78, -d(0x14)) * K(0x00adb5f0)) | 0;
        if (sum < least2) { h('aaa6:low'); sum = least2; }
      }
      wd(0xa0, sum + d(0x14));
      if (nation) {
        if (club !== 0) {
          const o = p(0x68);
          const same = o !== 0 && m.u32(u32(o + 0x1c)) === m.u32(u32(club + 0x1c));
          h(same ? 'aadd' : 'ab0c');
          const x = (i8(X(man, 0x14, same ? 0x10 : 0xe)) - 0xa) | 0;
          wd(0xa0, d(0xa0) + div(Math.imul(x, d(0xa0)), same ? -200 : 200));
        }
        const mb = vb(m, man, 4);
        if (X(mb, 0x60) !== 0 && bv(0x60) !== 0) {
          const n = bv(0x60);
          const y = u32(V(R, S - 8, rg(), mb, 0x60));
          if ((A(0x0075bb10, y, n) & 0xff) !== 0) {
            wd(0x78, bv(0x60));
            if (X(mb, 0x60) === p(0x78)) { h('abc8'); wd(0xa0, d(0xa0) + ftol(d(0xa0) * K(0x00adb5f0))); }  // untested
          }
        }
      }
      // 0068abe1: too old, or young (for a nation only: 0068aabc)
      if (nation && age > b(0x7c) && young) {
        h('abfd');
        const n = i8(age - b(0x7c));
        const f = i8(X(man, 0x50)) > 0xa ? 0x96 : Math.imul(i8(X(man, 0x50)) - 5, 0x1e);
        let q = i16(Math.imul(n, f));
        const by = k => { q = ftol(st(0x7c, q) * K(k)) | 0; };
        if (q < 0) {
          if (age > 0x1f) { h('ac38'); q = 0; }
          else if (age > 0x1c) { h('ac47'); by(0x00ab5ec8); }
        } else if ((A(0x00411dd0, c) & 0xff) === 0 && age > 0x23) { h('ac6c'); by(0x00ab6d20); }
        else if ((i8(bv(0x158, team)) === 3 || i8(bv(0x158, team)) === 2) && age > 0x1f) { h('acbc'); by(0x00adb650); }
        else h('acd4');
        const x = ftol(st(0x7c, -d(0x14)) * K(0x00adb640)) | 0;
        if (i16(q) < i16(x)) { h('acf2'); q = x; }
        wd(0xa0, d(0xa0) - i16(q));
      } else if (nation && young) {
        h('ad18');
        wb(0x7c, age - 0x12);
        if (b(0x7c) < 1) wb(0x7c, 1);
        let q = i16(Math.imul(Math.imul(0xa - i8(X(man, 0x50)), b(0x7c)), 0x1e));
        if (q < 0) {
          if (age < 0x12) { h('ad57'); q = 0; }
          else if (age < 0x14) { h('ad5f'); q = ftol(st(0x7c, q) * K(0x00ab5ec8)) | 0; }
        }
        // (compared with the sum of the attributes above, as the original does)
        const x = ftol(st(0x7c, -d(0x14)) * K(0x00ab5ec8)) | 0;
        if (sum < i16(x)) { h('ad97'); q = x; }
        wd(0xa0, d(0xa0) - i16(q));
      }
    } else if (p(0x88) !== 0 && (X(p(0x88), 0x1c, 1) & 0xff) === 0 && p(0x88) !== p(0x90)) {
      // 0068add1: no manager: by the two teams' divisions
      h('add1');                                                // untested
      const own = p(0x88), o = p(0x90);
      const more5 = k => wd(0xa0, d(0xa0) + ftol(d(0xa0) * K(k)));
      if (o !== 0) {
        h('adeb');                                              // untested
        const x = i8(m.u8(u32(own + 0x60)) - m.u8(u32(o + 0x60)));
        wd(0xa0, d(0x14) - i16(Math.imul(x, 0x3e8)));
      }
      if (club !== 0 && team !== 0) {
        const group = x => m.u32(u32(A(0x0074d2f0, x) + 0x88));
        const differ = () => { const a = group(club); return a !== group(team); };
        if (b(0x8c) > 1 && b(0xa4) > 1 && differ()) { h('ae57'); more5(0x00bfddc0); }  // untested
        else if (differ()) { h('ae82'); more5(0x00bf8d28); }    // untested
      }
      const n = i16(m.u16(u32(club + 0x48)));
      const x = st(0x7c, w(0x10));
      if (st(0x7c, n) * K(0x00beebd8) < x) { h('aecb'); more5(0x00bfddc0); }  // untested
    }

    // 0068aee4: for a nation: the reach of the person, and his mood
    if (nation) {
      const o = reg(0x00d0d310);
      const busy = home !== 0 && A(0x0067b570, o, home, cb, 0) !== 0;
      if (busy) h('b188');
      const clubRep = () => i16(m.u16(u32(club + 0x48)));
      const less = v => {
        let x = Math.imul(v, 0xbb8);
        const y = clubRep();
        if (y > 0x2328) { h('b06f'); x = div(Math.imul(0x2710 - y, x), 1000); }  // untested
        wd(0xa0, d(0xa0) - x);
      };
      const grade = () => i8(bv(0x20));
      let done = busy;
      if (!done && team === 0) {
        if (club !== 0) {
          const n = clubRep();
          const x = st(0x7c, w(0x10)) * K(0x00beda10);
          if (st(0x7c, n) < x) { h('af6d'); less(grade() + 1); }
          else h('af64');
          done = true;
        }
      } else if (!done && club !== 0 && (A(0x0074ecf0, club, 0) & 0xff) !== 0) { h('af94'); done = true; }
      if (!done) {
        // the club's reputation times 0.8 below the person's (as a player
        // at home vf 0xc, else vf 0x10)
        const above = () => {
          const abroad = club !== 0 && A(0x0074d2f0, club) !== 0 && (A(0x00723610, cb, club, 1, 1) & 0xff) !== 0;
          h(abroad ? 'afdc' : 'b01c');
          const n = clubRep();
          const x = st(0x7c, w(abroad ? 0xc : 0x10));
          return st(0x7c, n) * K(0x00beda10) < x;
        };
        if (grade() >= 8) {
          if (above()) { h('b056'); less(grade()); } else { h('b099'); less(grade() - 4); }
        } else if (grade() >= 4 && above()) { h('b168'); wd(0xa0, d(0xa0) + Math.imul(grade(), -0xbb8)); }
      }
      let v = d(0xa0);
      if (contract !== 0 && (m.u8(u32(contract + 0x26)) & 9) !== 0 && team !== 0 && club !== 0 &&
          m.u32(u32(club + 0x1c)) !== m.u32(u32(team + 0x1c))) { h('b1b1'); v = (v + ftol(v * K(0x00adb640))) | 0; }
      if ((cv(0x20) & 0xff) !== 0) {
        const same = bv(0x98) === home;
        if (w(0x24) > 0x64) {
          if (same) { h('b231'); v = (v + (0x64 - w(0x24)) * 10) | 0; }
          else { h('b205'); const x = w(0x24) - 0x64; v = (v - Math.imul(x, w(0x24) - 0x64)) | 0; }
        }
      }
      if (r(0x100, 0) < 0xa) { h('b25e'); v = (v + (0xa - r(0x100, 0)) * 0x32) | 0; }
      else {
        h('b273');
        const x = 0xa - r(0x100, 0);
        v = (v + div(Math.imul(Math.imul(x, r(0x100, 0) - 0xa), 0x96), 10)) | 0;
      }
      wd(0xa0, v);
    }

    // 0068b2b8: an all-round field player under 30
    if (age < 0x1e && (keeper & 0xffff) === 0) {
      let n = div(r(0x88), 2);
      n += div(r(0x8c), 2);
      let v;
      if (r(0x90) === 0x14) v = r(0x90);
      else if (r(0x94) === 0x14) v = r(0x94);
      else if (r(0x98) === 0x14) v = r(0x98);
      else {
        const x = r(0x94);
        let first = r(0x90) > x;
        if (first) { const y = r(0x98); first = r(0x90) > y; }
        if (first) v = r(0x90);
        else { const y = r(0x98); v = r(0x94) > y ? r(0x94) : r(0x98); }
      }
      n += div(v, 2);
      for (const s of [0xa0, 0x9c, 0xa8, 0xa4, 0xac]) n += div(r(s), 2);
      if (n > 0x23) {
        h('b426');
        wd(0xa0, d(0xa0) + Math.imul(div(Math.imul(n - 0x14, n - 0x14), 250), 0xc8));
      } else h('b421');
    }
    val = d(0xa0);
    wd(0x14, val);
    h('b460:end');
    return u32(val);
  });

  const api = { PORTS: P, SPEC, HIT };
  if (node && module.exports) module.exports = api;
  else root.CMGameDayVal = api;
})(this);
