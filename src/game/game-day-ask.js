// W2-ASK: 00680150, the price a club asks for (or would pay for) a person,
// ported from cm0304.exe 4.1.5 by its disassembly (docs/game-day.md,
// W2-ASK).
//
//   00680150  thiscall on a person (a player or staff object, its virtual
//             base at +4); five stack arguments: the club that owns him,
//             the club that asks (or 0), a word of flags to set (or 0),
//             a flag byte (bit 2: no shortcut for a listed player), a byte
//             (the youth rule at the end); ret 0x14. Returns the price.
//
// Conventions as in game-day-shn.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; ebp = E-4, the frame is aligned to 8 below
// it (A = (E-4) & ~7) with the SEH record at A-0xc; S = A-0xe8 is esp after
// the prologue, and the locals are named by their offsets from S. Callees
// are entered at the original's esp for the call with the callee-saved
// registers the original holds then (R.regs); eax is followed in full. x87
// runs at 53-bit precision (JS doubles; the float at S+0x18 is rounded to
// single when stored); _ftol (00a40030) is inline; the compiler's
// multiply-and-shift divisions are done as the machine does them (mdiv).
// Constants are read from .rdata by address. h(...) labels a branch by its
// address; those no recorded call reaches are marked untested.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat, withRegs, saveReg } = B;

  const u32 = v => v >>> 0;
  const i32 = v => v | 0;
  const i16 = v => (v << 16) >> 16;
  const i8 = v => (v << 24) >> 24;
  const lo = (r, b) => u32((r & ~0xff) | (b & 0xff));
  const lo16 = (r, w) => u32((r & ~0xffff) | (w & 0xffff));
  // the high dword of the signed product, as imul r32 leaves it in edx
  const mulhi = (a, b) => Number(BigInt.asIntN(32, (BigInt(a | 0) * BigInt(b | 0)) >> 32n));
  // edx = hi(x * M) (+ x), sar sh, plus its sign bit
  const mdiv = (x, M, sh, add) => {
    let d = mulhi(x, M);
    if (add) d = (d + (x | 0)) | 0;
    d >>= sh;
    return (d + (d >>> 31)) | 0;
  };
  // signed division by 2 toward zero (cdq; sub eax, edx; sar eax, 1)
  const half2 = x => ((x | 0) - ((x | 0) >> 31)) >> 1;
  // max(x, 0) as sets/dec/and computes it
  const pos = x => ((x | 0) < 0 ? 0 : x | 0);

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  const C = (R, sp, regs, addr, ecx, ...args) => withRegs(R, regs, () => at(R, u32(sp), addr, ecx, ...args));
  const V = (R, sp, regs, obj, slot, ...args) => withRegs(R, regs, () => vat(R, u32(sp), u32(obj), slot, ...args));
  // the virtual base of x: x + 4 + [[x+4] + 4]
  const vb = (m, x) => u32(x + 4 + m.u32(u32(m.u32(u32(x + 4)) + 4)));

  const TEB = 0x0efe0000;
  const TODAY = 0x00d54f98;             // the date object; its words: day +4, year +6
  const DATE_VT = 0x00ab53bc;

  // the branches taken (labels; read by src/test/game-day-ask.test.js)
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
  function w32f(m, a, x) {
    dv.setFloat32(0, x, true);
    m.w32(u32(a), dv.getUint32(0, true));
  }
  function w64(m, a, x) {
    dv.setFloat64(0, x, true);
    const l = dv.getUint32(0, true), g = dv.getUint32(4, true);
    m.w32(u32(a), l);
    m.w32(u32(a + 4), g);
  }
  // _ftol (00a40030): toward zero, the low dword of the 64-bit integer
  function ftol(x) {
    if (!Number.isFinite(x) || Math.abs(x) >= 9223372036854775808) return 0;
    const t = Math.trunc(x);
    if (Math.abs(t) < 2147483648) return t | 0;
    return Number(BigInt.asIntN(32, BigInt(t)));
  }
  const eaxIn = R => (R.regs && R.regs.eax !== undefined && R.regs.eax !== null ? u32(R.regs.eax) : 0);

  // ---- 00680150 -------------------------------------------------------------

  // Locals (offsets from S): 0x10 the price (edi), 0x17 the club's standing
  // byte (00754400; -1, -2: the two lowest), 0x18 a float factor / scratch,
  // 0x1c the object registered under 00d0d310, 0x20 the club's +0xd0 object
  // / scratch, 0x2c his contract (vf 0xdc), 0x30 a factor (double), 0x3f his
  // age, 0x40 this, 0x44 his rating for the club (00756600), 0x4a / 0x4b /
  // 0x53 bytes, 0x4c scratch, 0x54 a figure of the +0xd0 object, 0x58 how
  // much the price is under his value, 0x5c / 0x70 / 0x7c the contract's
  // years and scratch, 0x60 / 0x80 / 0x88 / 0x98 / 0xa8 / 0xb0 / 0xc0 /
  // 0xc8 doubles, 0x6c his release fee (0067ff50), 0x94 the club's offer
  // record (0067b570), 0xa4 his value (0067e930), 0xbf / 0xd0 what 004027f0
  // and 006c6100 fill in, 0xd4 the object registered under 00d0d312.
  def(0x00680150, 5, 'u32', (R, t, club, other, out, flags, youth) => {
    const m = R.m, E = R.sp;
    t = u32(t); club = u32(club); other = u32(other); out = u32(out);
    const A0 = u32(u32(E - 4) & ~7);
    const S = u32(A0 - 0xe8);
    const s = o => u32(S + o);
    const d = o => i32(m.u32(s(o)));
    const wd = (o, v) => m.w32(s(o), u32(v));
    const b = o => m.u8(s(o));
    const wb = (o, v) => m.w8(s(o), v & 0xff);
    const g = o => f64(m, s(o));
    const wg = (o, x) => { w64(m, s(o), x); return x; };
    const K = a => f64(m, a);
    const one = 1.0;

    saveReg(R, u32(E - 4), 'ebp');
    const r = { ebp: u32(E - 4), ebx: R.regs ? R.regs.ebx : undefined, esi: R.regs ? R.regs.esi : undefined,
      edi: R.regs ? R.regs.edi : undefined, eax: eaxIn(R) };
    m.w32(u32(A0 - 4), 0xffffffff);
    m.w32(u32(A0 - 8), 0x00a6b2bf);
    const teb = m.segments.some(x => x.base === TEB);
    if (teb) { m.w32(u32(A0 - 0xc), m.u32(TEB)); m.w32(TEB, u32(A0 - 0xc)); }
    const done = v => { if (teb) m.w32(TEB, m.u32(u32(A0 - 0xc))); return u32(v); };
    saveReg(R, u32(A0 - 0xe0), 'ebx');
    saveReg(R, u32(A0 - 0xe4), 'esi');
    // calls: at esp = sp (the slot of the return address)
    const callAt = (sp, addr, ecx, ...a) => (r.eax = u32(C(R, sp, r, addr, ecx, ...a)));
    const A = (addr, ecx, ...a) => callAt(S - 4 - 4 * a.length, addr, ecx, ...a);
    const X = (obj, slot, ...a) => (r.eax = u32(V(R, S - 4 - 4 * a.length, r, obj, slot, ...a)));
    const al = () => r.eax & 0xff;

    r.esi = 0;
    wd(0x4c, 0);
    wg(0x80, K(0x00ab62b8));
    wg(0xc0, K(0x00ab62b8));
    saveReg(R, S, 'edi');
    r.edi = t;
    wg(0x30, K(0x00ab62b8));
    wd(0x40, t);
    wg(0xc8, K(0x00ab62b8));
    wb(0x53, 0);
    wb(0x17, 0xff);
    wd(0x54, 0x3e8);
    wd(0x58, 0);
    r.eax = m.u8(0x00d0d312);
    callAt(S - 8, 0x009824d0, null, m.u8(0x00d0d312));
    wd(0xd4, r.eax);
    wb(0xbf, 0xff);
    wd(0xd0, 0xffffffff);
    wb(0x18, 0);
    wb(0x4a, 0);
    callAt(S - 0xc, 0x009824d0, null, m.u8(0x00d0d310));
    r.ebx = club;
    wd(0x1c, r.eax);
    wd(0x94, 0);
    wd(0xa4, 0);
    wd(0x6c, 0);
    if (club === 0) { h('0209'); return done(0); }   // untested
    const x = X(vb(m, t), 0xdc);
    wd(0x2c, x);
    if (x === 0) { h('0241'); return done(0); }   // untested
    r.esi = m.u32(u32(club + 0xd0));
    wd(0x20, r.esi);
    if (r.esi !== 0) {
      h('0259');
      wb(0x17, A(0x00754400, club));
      if (i8(b(0x17)) < 0) {
        let up = false;
        if (X(club, 0x34) !== 0 && (X(X(club, 0x34), 0x60) & 0xff) === 0) {
          callAt(S - 8, 0x007a7360, club, s(0x98));
          wd(0xe4, 0);
          wd(0x4c, 1);
          if ((callAt(S - 8, 0x00677060, TODAY, r.eax) & 0xff) !== 0) {
            callAt(S - 8, 0x007a73c0, club, s(0xa8));
            up = (callAt(S - 8, 0x00607e40, TODAY, r.eax) & 0xff) !== 0;
          }
        }
        h('02de:' + up);   // untested
        r.eax = lo(r.eax, up ? 1 : 0);
        wd(0xe4, 0xffffffff);
        if (up) wb(0x17, b(0x17) + 1);
      }
      // 006802f1: the contract's kind, 1 .. 4 (else 4)
      let k = X(x, 0x20);
      if (i8(k) < 1) { h('02fe'); k = lo(k, 4); }
      else {
        // 00680306: eax holds the vtable at the call; vf 0x20 sets only al,
        // and the whole eax is pushed below
        r.eax = m.u32(x);
        k = X(x, 0x20);
        if (i8(k) > 4) { h('030f'); k = lo(k, 4); } else { h('0313'); k = X(x, 0x20); }
      }
      wd(0x54, X(r.esi, 0x20, vb(m, t), 1, k));
    } else h('0335');   // untested
    // 00680335
    if (A(0x00755950, club, 1) & 0xff && (flags & 2) === 0) {
      const c = m.u8(u32(x + 0x26));
      if ((c & 4) === 0) {
        h('0353');   // untested
        r.edi = A(0x0076aa90, t, 1);
        return tail412e();
      }
      if (c & 0x10) { h('0367'); wb(0x18, 1); } else h('0365');   // 0367 untested
    }
    // 0068036c: his club's level against the nation's
    let st;
    {
      const v = X(club, 0x34);
      const nat = m.u32(u32(club + 0x9c));
      r.eax = nat;
      if (nat === 0) { h('04fd'); st = K(0x00ab62b8); }   // untested
      else if (v !== 0) {
        h('0389');
        const n = i8(m.u8(u32(nat + 0xa4)));
        r.eax = u32(n);
        wd(0x6c, n);
        let z = n;
        if (z < one || z > K(0x00adb608)) z = K(0x00adb608);
        wg(0x60, (z + K(0x00ab62b8)) * K(0x00ab5ec8));
        const kind = i8(m.u8(u32(club + 0xa3)));
        if (kind === 2) { h('03e5'); wg(0x60, g(0x60) * K(0x00bfc7a8)); }
        else if (kind === 3) { h('03d9'); wg(0x60, g(0x60) * K(0x00beda50)); }
        r.esi = lo16(r.esi, m.u16(u32(X(club, 0x34) + 0x60)));
        r.edi = lo16(r.edi, m.u16(u32(X(club, 0x34) + 0x60)));
        const w = X(club, 0x38);
        const c = Math.imul(Math.imul(i16(r.edi), i16(r.esi)), 0x19);
        wd(0x6c, i16(w) + c);
        r.edi = t;
        st = d(0x6c) / (g(0x60) * K(0x00adb5e8));
      } else {
        h('0446');
        const n = i8(m.u8(u32(nat + 0xa4)));
        wd(0x6c, n);
        wg(0x88, n);
        if (n < one || n > K(0x00adb608)) wg(0x88, K(0x00adb608));
        const kind = i8(m.u8(u32(club + 0xa3)));
        if (kind === 2) { h('04a8'); wg(0x88, g(0x88) + g(0x88)); }   // untested
        else if (kind === 3) { h('0499'); wg(0x88, g(0x88) * K(0x00beda50)); }   // untested
        const dl = m.u8(u32(m.u32(u32(club + 0x9c)) + 0xa7));
        wb(0x4b, dl);
        const w = X(club, 0x38);
        wd(0x6c, i16(w) + Math.imul(Math.imul(i8(dl), i8(dl)), 0x19));
        st = d(0x6c) / (g(0x88) * K(0x00adb5e8));
      }
    }
    // 00680503: the factor S+0xa8, 0.1 .. 1.1
    {
      const z = K(0x00beda48) - st;
      st = K(0x00ab62b8) - z * z * K(0x00ab6eb0) * K(0x00bfdce8);
      if (st < K(0x00adb5f0)) { h('0533'); st = K(0x00adb5f0); }
      else if (st > K(0x00adc648)) { h('054a'); st = K(0x00adc648); }   // untested
      wg(0xa8, st);
    }
    // 00680557: his age; past 28 the factor S+0xc0 falls
    {
      const age = X(vb(m, t), 0x28, 0);
      wb(0x3f, age);
      if (i8(age) > 0x1c) {
        h('0572');
        const k = i8(age) - 0x1c;
        wd(0x6c, k);
        const base = K(0x00ab62b8) - k * K(0x00adb5f0);
        const v = K(0x00ab62b8) * (base * base);
        wg(0xb0, v);
        wg(0xc0, v);
      }
    }
    // 006805c9: the contract's years left S+0x5c and S+0x70
    r.edi = x;
    r.esi = lo16(r.esi, i8(m.u8(u32(x + 0x24))));
    wd(0x5c, r.esi);
    const yrs = () => i16(r.esi);
    if (b(0x18) !== 0) { h('05de'); wd(0x70, pos(0x4b - yrs())); }   // untested
    else {
      const k = i8(X(x, 0x20)) - 1;
      const low = (n, c) => {
        wd(0x70, pos(n - yrs()));
        if (g(0xc0) < K(c)) wg(0xc0, K(c));
      };
      switch (u32(k) > 6 ? -1 : k) {
        case 0: h('0617'); low(0x4b, 0x00ab5ec8); break;
        case 1: h('065a'); low(0x32, 0x00adb638); break;
        case 2: h('06bf'); low(0x28, 0x00ae5260); break;
        case 3: h('069d'); wd(0x70, pos(0x19 - yrs())); break;
        case 4: h('06a4'); wd(0x70, pos(0x32 - yrs())); break;
        case 5: h('06fb'); wd(0x70, pos(-yrs())); break;
        case 6: h('0711'); r.esi = 0xffffff9c; wd(0x5c, r.esi); wd(0x70, 0); break;
        default: h('071a'); wd(0x70, 0);
      }
    }
    // 00680722
    if ((X(vb(m, t), 0xcc) & 0xff) !== 0) {
      if (A(0x00755ab0, club) !== 0) {
        const y = A(0x00722010, vb(m, A(0x00755ab0, club)));
        r.edi = y;
        if (y === 0) { h('079f'); r.edi = x; wd(0x5c, 0xffffff9c); }   // untested
        else {
          r.esi = u32(i16(r.esi));
          const c = Math.imul(i8(X(y, 0x30)), -5);
          if (i32(r.esi) < c) { h('077d'); r.edi = x; wd(0x5c, r.esi); }   // untested
          else {
            h('0787');   // untested
            const v = X(y, 0x30);
            r.edi = x;
            wd(0x5c, Math.imul(lo16(v, i8(v)), -5));
          }
        }
      } else if (A(0x00753030, club) === 0) { h('07ae'); wd(0x5c, 0xffffff9c); }   // untested
      else h('07b6');   // untested
      wd(0x70, 0);
      wb(0x4a, 1);
    } else h('073c');
    // 006807c3: the contract's byte +0x30 S+0x88
    {
      const c = i8(m.u8(u32(x + 0x30)));
      let z;
      if (c > 0) { h('07ca'); wd(0x6c, c); z = c * K(0x00beda88); }
      else if ((X(t, 0x44) & 0xff) !== 0) { h('07e4'); wd(0x6c, c); z = c * K(0x00bf46e0); }   // untested
      else { h('07f8'); wd(0x6c, c); z = c * K(0x00beda88); }
      wg(0x88, z + K(0x00ab62b8));
      if (g(0x88) < K(0x00ab62b8)) {
        const none = (m.u32(u32(x + 0x28)) | m.u32(u32(x + 0x2c))) === 0;
        h('082b:' + none);
        wg(0x88, g(0x88) * K(none ? 0x00adb570 : 0x00bee8f8));
      }
    }
    // 0068084f: his rating for the club, his value and his release fee
    r.esi = t;
    {
      const w = X(t, 0x10);
      r.edi = u32(half2(i16(w)));
      const v8 = X(t, 8);
      r.edi = u32(r.edi + Math.imul(v8, 0x19));
      const rt = callAt(S - 0x10, 0x00756600, club, t, 1, r.edi);
      wd(0x44, rt);
      r.edi = callAt(S - 0x14, 0x0067e930, t, club, 1, rt, 0);
      wd(0x10, r.edi);
      callAt(S - 0xc, 0x0067ff50, t, club, 1);
      wd(0x6c, r.eax);
      wd(0xa4, r.edi);
      if (r.edi === 0 && r.eax === 0) { h('08ad'); return done(0); }   // untested
    }
    // 006808b3: the contract's length against the club's standing: S+0x80
    if (b(0x4a) === 0 && (A(0x00755950, club, 0) & 0xff) === 0 && (m.u8(u32(x + 0x26)) & 9) === 0
      && (X(x, 0x20) & 0xff) !== 7 && (X(x, 0x20) & 0xff) !== 8) {
      wd(0x7c, 0x16d);
      const k = i8(X(x, 0x20)) - 1;
      const F = [[0x40b00000, 0x447], [0x40800000, 0x447], [0x40600000, 0x221], null, [0x40600000, 0x447]];
      const e = u32(k) > 4 ? null : F[k];
      h('0918:' + k);
      if (e) { wd(0x18, e[0]); wd(0x7c, e[1]); } else wd(0x18, 0x40200000);
      let z = null;
      if (b(0x17) === 0xff) { h('0977'); z = f32(m, s(0x18)) * K(0x00ab5ec8); }   // untested
      else if (b(0x17) === 0xfe) { h('0987'); z = f32(m, s(0x18)) * K(0x00ab6c28); }   // untested
      else if (i16(X(club, 0x38)) < 0xea6) { h('09a0'); z = f32(m, s(0x18)) * K(0x00ab5ec8); }
      else if (i16(X(club, 0x38)) < 0x1676) { h('09b9'); z = f32(m, s(0x18)) * K(0x00ab6d28); }
      else h('09dc');
      if (z !== null) {
        w32f(m, s(0x18), z);
        if (z < K(0x00ab5ec0)) { h('09d4'); wd(0x18, 0x40000000); }
      }
      // 006809dc: the days he has been at the club, S+0x4c
      let ecx;
      if ((m.u32(u32(x + 0x28)) | m.u32(u32(x + 0x2c))) === 0 && i16(m.u16(u32(r.esi + 0x12))) > 0x1676
        && (r.esi = x, (X(x, 0x20) & 0xff) === 1 || (X(x, 0x20) & 0xff) === 2)) {
        h('0a08');
        ecx = i16(callAt(S - 8, 0x007628c0, x, TODAY));
      } else {
        h('0a19');
        r.esi = lo16(r.esi, m.u16(0x00d54f9e));
        const r1 = X(vb(m, t), 0xa0);
        r.ebx = lo16(r.ebx, m.u16(u32(r1 + 6)));
        wd(0x4c, m.u32(0x00d54f9c));
        const r2 = X(vb(m, t), 0xa0);
        const e2 = i16(m.u16(u32(r2 + 4)));
        const bx = r.ebx & 0xffff;
        r.ebx = club;
        ecx = i32(Math.imul((r.esi & 0xffff) - bx, 0x16d) - e2 + i16(m.u16(s(0x4c))));
      }
      wd(0x4c, ecx);
      if (ecx < 0) { h('0a82'); ecx = 0; wd(0x4c, 0); }   // untested
      else if (ecx > i16(m.u16(s(0x7c)))) { h('0a8f'); ecx = i16(m.u16(s(0x7c))); wd(0x4c, ecx); }
      const c7 = i16(m.u16(s(0x7c)));
      wd(0x7c, c7);
      const third = mdiv(c7, 0x55555556, 0, false);
      if (ecx <= third) { h('0ab0'); wd(0x4c, third); }
      const f = f32(m, s(0x18));
      let v = f - d(0x4c) / (d(0x7c) / (f - K(0x00ab62b8)));
      wg(0x80, v);
      const tail = () => {
        if (out === 0) return;
        if (v > K(0x00ab5ec0)) { h('0b0d'); m.w8(u32(out + 1), m.u8(u32(out + 1)) | 1); }   // untested
      };
      if (b(0x17) === 0xff) {
        if (v > K(0x00adb608)) { h('0aea'); v = wg(0x80, K(0x00adb608)); }   // untested
        tail();
      } else if (b(0x17) === 0xfe && v > K(0x00ab6d30)) {
        h('0b24');   // untested
        if (out !== 0 && v > K(0x00ab5ec0)) m.w8(u32(out + 1), m.u8(u32(out + 1)) | 1);
        v = wg(0x80, K(0x00ab6d30));
        tail();
      } else tail();
    } else h('0b5e');
    // 00680b5e: the years left S+0x4c and the factor S+0x60
    {
      const c = d(0x5c);
      const e = half2(i16(m.u16(s(0x70))));
      const y = i16(c);
      wd(0x7c, y);
      r.esi = u32(y + e);
      wd(0x4c, r.esi);
      wg(0x60, i32(r.esi) * K(0x00bfdce0) + K(0x00bfdcd8));
      if (y >= 0x32 && (A(0x00755950, club, 0) & 0xff) === 0) {
        h('0ba0');
        const q = mdiv(Math.imul(r.esi, r.esi), 0x51eb851f, 4, false);
        wd(0x4c, q);
        wg(0x60, (q * K(0x00bfdcd0) + K(0x00ae87d8)) * g(0x60));
      }
      if (out !== 0) {
        const w = i16(d(0x5c));
        if (w > 0x3c) { h('0be3'); m.w8(u32(out + 1), m.u8(u32(out + 1)) | 2); }   // untested
        else if (w > 0x14) { h('0bef'); m.w8(u32(out + 1), m.u8(u32(out + 1)) | 4); }   // untested
      }
    }
    // 00680bf3: the +0xd0 object's figure S+0x98; the standing's factor S+0x70
    {
      const o = d(0x20);
      if (o === 0) { h('0bfb'); wg(0x98, K(0x00ab5ee0)); }   // untested
      else { h('0c03'); wd(0x20, X(u32(o), 0x44)); wg(0x98, d(0x20)); }
      const k = i8(b(0x17)) + 2;
      const T = [0x00ab6c28, 0x00ab5ec8, 0x00ab62b8, 0x00bee868, 0x00adb650];
      if (u32(k) <= 4) wg(0x70, K(T[k]));
      else h('0c55:none');   // untested
      let a = X(vb(m, t), 0x20);
      if (i8(a) >= 5) { h('0c6c'); a = lo(a, 5); }
      wg(0xb0, d(0x7c));
      const sq = Math.imul(i8(a), i8(a));
      wd(0x20, sq);
      let z = sq * K(0x00adb640) + g(0x70) + g(0xb0) * K(0x00beeb90);
      if (z <= K(0x00ab62b8)) { h('0cbd'); z = z * K(0x00bfdcc8) + K(0x00bfdcc0); }
      else { h('0caf'); z = z * K(0x00ab6c28) + K(0x00ab6d28); }
      wg(0x70, z);
      const lim = g(0xb0) * K(0x00beeba8) + K(0x00ab5ec8);
      if (g(0x70) < lim) { h('0d06'); wg(0x70, lim); }   // untested
      else if (g(0x70) > K(0x00adb650)) { h('0d00'); wg(0x70, K(0x00adb650)); }   // untested
    }
    // 00680d0a: the asking club against his club: the factor S+0x30
    r.esi = other;
    const s18 = () => i16(m.u16(s(0x18)));
    // S+0x30 = max(st, c) and st with it
    const atLeast = (z, c) => { const v = K(c) > z ? K(c) : z; wg(0x30, v); return v; };
    let st30 = null;            // the value left on the x87 stack (null: none)
    let mark = 0;               // the flag bit of the asking-club case
    const ask = () => {
      if (other === 0) return false;
      let e = d(0x5c);
      if (i16(e) <= 0 && i8(b(0x3f)) >= 0x18) {
        if (i8(X(x, 0x20)) >= 6) { h('0d30'); return false; }
        e = d(0x5c);
      }
      if (i16(e) > 0x14 && (m.u32(u32(x + 0x28)) | m.u32(u32(x + 0x2c))) === 0) { h('0d4c'); e = ftol(g(0xb0) * K(0x00ab6d30)); }
      wd(0x18, e);
      const big = () => {
        const a = (X(club, 8) === 0x621 || X(club, 8) === 0x622);
        return a;
      };
      if ((X(other, 8) === 0x621 || X(other, 8) === 0x622) && big()) {
        // 00681560: both of the two biggest kinds
        h('1560');   // untested
        mark = 8;
        if (b(0x17) === 0xfe) { h('1567'); wd(0x20, s18()); st30 = atLeast(s18() * K(0x00becc50) + K(0x00ab6d30), 0x00ab6d30); }   // untested
        else {
          const e1 = i16(A(0x00754570, other));
          wd(0x20, e1); wg(0x30, e1);
          const e2 = i16(A(0x00754570, club));
          wd(0x20, e2);
          wd(0x20, s18());
          if (e2 * K(0x00bfdcb8) < g(0x30)) { h('15dd'); st30 = atLeast(s18() * K(0x00adb640) + K(0x00bfdcb0), 0x00bfdcb0); }   // untested
          else { h('1613'); st30 = atLeast(s18() * K(0x00becc50) + K(0x00bfdca8), 0x00bfdca8); }   // untested
        }
        return true;
      }
      const same4 = () => {
        if (A(0x00755a00, other) === 0 || A(0x00755a00, club) === 0) return false;
        const c3 = A(0x00755a00, club);
        wd(0x20, c3);
        const c4 = A(0x00755a00, other);
        r.esi = other;
        return c4 === c3;
      };
      if ((A(0x007558c0, other, club) & 0xff) !== 0) {
        // 00680db2
        mark = 8;
        if (b(0x17) === 0xfe) { h('0db9'); wd(0x20, s18()); st30 = atLeast(s18() * K(0x00beda90) + K(0x00ab62b8), 0x00ab62b8); return true; }   // untested
        if (same4()) {
          const ff = b(0x17) === 0xff;
          if ((A(0x00752d10, other, club) & 0xff) !== 0) {
            const e1 = i16(A(0x00754570, other));
            wd(0x20, e1); wg(0x30, e1);
            const e2 = i16(A(0x00754570, club));
            wd(0x20, e2);
            const more = e2 * K(0x00bfdcb8) < g(0x30);
            wd(0x20, s18());
            if (ff) {
              if (more) { h('0e5c'); st30 = atLeast(s18() * K(0x00becc50) + K(0x00bfdca8), 0x00bfdca8); }   // untested
              else { h('0e6e'); st30 = atLeast(s18() * K(0x00bf46e8) + K(0x00ab5ec0), 0x00ab5ec0); }   // untested
            } else if (more) { h('0ede'); st30 = atLeast(s18() * K(0x00adb640) + K(0x00bfdcb0), 0x00bfdcb0); }   // untested
            else { h('0f1b'); st30 = atLeast(s18() * K(0x00becc50) + K(0x00bfdca8), 0x00bfdca8); }   // untested
          } else {
            wd(0x20, s18());
            if (ff) { h('0e80'); st30 = atLeast(s18() * K(0x00bf46e8) + K(0x00bfdca0), 0x00bfdca0); }   // untested
            else { h('0f58'); st30 = atLeast(s18() * K(0x00bf46e8) + K(0x00ab5ec0), 0x00ab5ec0); }   // untested
          }
          return true;
        }
        // 00680f6a
        if (b(0x17) === 0xff) {
          const big2 = i16(A(0x00754570, club)) >= 0x1a5e;
          wd(0x20, s18());
          if (big2) { h('0fbf'); st30 = atLeast(s18() * K(0x00beda40) + K(0x00ae8850), 0x00ae8850); }   // untested
          else { h('0f82'); st30 = atLeast(s18() * K(0x00beda40) + K(0x00ab62b8), 0x00ab62b8); }   // untested
        } else if ((A(0x00752d10, other, club) & 0xff) !== 0) {
          h('1008'); wd(0x20, s18()); st30 = atLeast(s18() * K(0x00bf46e8) + K(0x00ab5ec0), 0x00ab5ec0);
        } else {
          const big2 = i16(A(0x00754570, club)) >= 0x1a5e;
          wd(0x20, s18());
          if (big2) { h('1085'); st30 = atLeast(s18() * K(0x00beda40) + K(0x00bfdca0), 0x00bfdca0); }   // untested
          else { h('104f'); st30 = atLeast(s18() * K(0x00beda40) + K(0x00adb570), 0x00adb570); }
        }
        return true;
      }
      if ((A(0x00752d10, other, club) & 0xff) !== 0) {
        // 006810f2
        mark = 8;
        if (b(0x17) === 0xfe) { h('10f9'); wd(0x20, s18()); st30 = atLeast(s18() * K(0x00beda90) + K(0x00ab62b8), 0x00ab62b8); return true; }   // untested
        if (same4()) {
          const ff = b(0x17) === 0xff;
          const big2 = i16(A(0x00754570, club)) >= 0x1a5e;
          wd(0x20, s18());
          if (ff) {
            if (!big2) { h('1167'); st30 = atLeast(s18() * K(0x00be8af8) + K(0x00ab62b8), 0x00ab62b8); }   // untested
            else { h('1185'); st30 = atLeast(s18() * K(0x00beda40) + K(0x00ae8850), 0x00ae8850); }   // untested
          } else if (!big2) { h('11a8'); st30 = atLeast(s18() * K(0x00be8af8) + K(0x00ae8850), 0x00ae8850); }   // untested
          else { h('11ba'); st30 = atLeast(s18() * K(0x00beda40) + K(0x00bfdca0), 0x00bfdca0); }
          return true;
        }
        // 006811f7
        const ff = b(0x17) === 0xff;
        r.esi = u32(d(0x18));
        const w = i16(r.esi);
        const big2 = i16(A(0x00754570, club)) >= 0x1a5e;
        wd(0x20, w);
        if (ff) {
          if (!big2) { h('120f'); st30 = atLeast(w * K(0x00be8af8) + K(0x00afbe08), 0x00ab62b8); }   // untested
          else { h('124a'); st30 = atLeast(w * K(0x00be8af8) + K(0x00adc648), 0x00adc648); }   // untested
        } else if (!big2) { h('1262'); st30 = atLeast(w * K(0x00be8af8) + K(0x00adc648), 0x00adc648); }   // untested
        else { h('1296'); st30 = atLeast(w * K(0x00be8af8) + K(0x00ae8850), 0x00ae8850); }
        return true;
      }
      // 006812f1: the same nation's competition
      const flagFree = () => (m.u32(u32(x + 0x28)) | m.u32(u32(x + 0x2c))) === 0;
      // S+0x30 = max(z, c), nothing left on the stack
      const atLeast2 = (z, c) => { wg(0x30, z); if (!(K(c) <= g(0x30))) wg(0x30, K(c)); };
      let pre = false;
      if (X(other, 0x34) !== 0 && X(club, 0x34) !== 0) {
        const c3 = X(club, 0x34);
        wd(0x20, c3);
        pre = true;
        if (X(other, 0x34) === c3 && i16(A(0x00754570, club)) > 0x1a5e && flagFree()) {
          h('134e');
          if (b(0x17) === 0xfe) { h('1355'); wd(0x20, s18()); atLeast2(s18() * K(0x00beda90) + K(0x00ab62b8), 0x00ab62b8); return true; }   // untested
          r.esi = other;
          if (same4()) {
            wd(0x20, s18());
            if (b(0x17) === 0xff) { h('13b0'); atLeast2(s18() * K(0x00be8af8) + K(0x00ab62b8), 0x00ab62b8); }   // untested
            else { h('13f1'); atLeast2(s18() * K(0x00be8af8) + K(0x00ae8850), 0x00ae8850); }
          } else {
            wd(0x20, s18());
            if (b(0x17) === 0xff) { h('1439'); atLeast2(s18() * K(0x00be8af8) + K(0x00afbe08), 0x00ab62b8); }   // untested
            else { h('1457'); atLeast2(s18() * K(0x00be8af8) + K(0x00adc648), 0x00adc648); }
          }
          return true;
        }
        r.esi = other;
      }
      h('149b:' + pre);
      if (X(other, 0x34) === 0) { h('14a4'); return true; }   // untested
      if (X(X(other, 0x34), 8) === 0x13dbb8) { h('14bd'); return true; }   // untested
      const c3 = X(club, 0x34);
      wd(0x20, c3);
      if (X(other, 0x34) !== c3) { h('14db'); return true; }
      wd(0x20, s18());
      let z = s18() * K(0x00beda90) + K(b(0x17) === 0xff ? 0x00beda10 : 0x00ab62b8);
      h('14e1:' + (b(0x17) === 0xff));   // untested
      z = atLeast(z, 0x00ab62b8);
      if (out !== 0 && z > K(0x00ae8850)) { h('1557'); m.w8(u32(out + 1), m.u8(u32(out + 1)) | 0x10); }   // untested
      return true;
    };
    if (ask()) {
      if (st30 !== null && out !== 0 && !(st30 < K(0x00ae8850))) { h('flag8'); m.w8(u32(out + 1), m.u8(u32(out + 1)) | mark); }   // untested
    } else {
      // 00681665: no asking club, or an old player near the end
      h('1665');
      if (i16(A(0x00754570, club)) > 0x1a5e && i16(m.u16(s(0x5c))) > 0x14) {
        if (i8(b(0x3f)) >= 0x19) { h('168d'); wg(0x30, K(0x00adb5f8)); }
        else { h('1681'); wg(0x30, K(0x00adc648)); }
      }
    }
    // 0068169b: the club's figure / 50 + 1 S+0x4c; the young player's rise
    {
      const q = i16(mdiv(i16(A(0x00754570, club)), 0x51eb851f, 4, false) + 1);
      wd(0x4c, q);
      r.esi = u32(mdiv(Math.imul(q, 17), 0x66666667, 3, false));
      const si = i16(r.esi);
      let flag = false;
      const run = () => {
        if (out !== 0 && (X(x, 0x20) & 0xff) === 5) { h('16e9'); flag = true; return; }   // untested
        if (i16(m.u16(s(0x44))) <= si) { h('16f4'); return; }
        const v = X(t, 0x84);
        wb(0x18, i8(v) >= 0xf ? 1 : 0);
        const age = i8(X(vb(m, t), 0x28, 0));
        if (age >= (b(0x18) !== 0 ? 0x1d : 0x19)) { h('1739'); return; }
        if (i8(X(x, 0x20)) >= 7) { h('174a'); return; }
        if (out !== 0 && (X(x, 0x20) & 0xff) === 6) { h('1762'); flag = true; return; }   // untested
        h('1768');
        const e = i16(m.u16(s(0x44))) - si;
        wd(0x20, e);
        const n = i16(ftol(e * (d(0x4c) * K(0x00beda90))));
        wd(0x20, n);
        const z = n * K(0x00becc50) + K(0x00ab62b8);
        wg(0xc8, z);
        if (z < K(0x00ab62b8)) { h('17b6'); wg(0xc8, K(0x00ab62b8)); }   // untested
        if ((X(x, 0x20) & 0xff) === 4) { h('17d0'); wg(0x60, g(0x60) * g(0xc8)); }
        if (out !== 0 && !(g(0xc8) < K(0x00ab6d30))) { h('17fa'); flag = true; }   // untested
      };
      run();
      if (flag) m.w8(u32(out + 1), m.u8(u32(out + 1)) | 0x20);
    }
    // 00681801: the factors together: S+0x60
    {
      const a = g(0x30);
      let q = a * a * g(0x80);
      if (!(K(0x00bfdc98) <= q)) { h('181f'); q = K(0x00bfdc98); }
      else if (K(0x00adb7d8) < q) { h('1838'); q = K(0x00adb7d8); }
      let p = g(0x70) * g(0x60);
      wg(0x20, p);
      p = p * g(0x88) * g(0xc8) * a * g(0x80);
      wg(0x60, p);
      if (!(q < g(0x60))) { h('1872'); q = g(0x60); }
      wg(0x60, q);
      let y = null;
      if (b(0x17) === 0xff) { h('1884'); y = a * (g(0x20) * g(0xc8)); }   // untested
      else if (b(0x17) === 0xfe) { h('1899'); y = g(0x70) * g(0xc8); }   // untested
      if (y !== null && g(0x60) > y) { h('18b1'); wg(0x60, y); }   // untested
    }
    // 006818b9: his ratings S+0x7c; the club's figure S+0x4c
    r.esi = t;
    {
      const a = i16(X(t, 0x10));
      wd(0x20, a);
      wg(0xc8, a);
      const c = i16(X(t, 0xc));
      wd(0x20, c);
      wg(0xc8, (c + g(0xc8)) * K(0x00bee850));
      const e = i16(X(t, 0x14));
      wd(0x20, e);
      wd(0x7c, i16(ftol(e * K(0x00ab6eb0) + g(0xc8))));
      const f = Math.imul(i16(A(0x00754570, club)) + d(0x7c), 0x64);
      wd(0x4c, f);
      if (f < 0x249f0) { h('1945'); wd(0x4c, 0x249f0); }
      else if (f > 0x1e8480) { h('1956'); wd(0x4c, 0x1e8480); }   // untested
      wg(0xc8, g(0xb0) * K(0x00ab5ec8) + K(0x00adc678));
      wg(0xb0, d(0x7c));
      const e2 = i16(A(0x00754570, club));
      wd(0x20, e2);
      let z = g(0xb0) - (e2 * K(0x00adb570) - K(0x00be8df8));
      z = z * (g(0xb0) * K(0x00bfdc90));
      z = ((z + K(0x00ab62b8)) * g(0xc8) + K(0x00adb7d0) - g(0xc8)) * K(0x00be8af8);
      wg(0x70, z);
      if (z > K(0x00ab62b8)) {
        h('19e8');
        wg(0xb0, K(0x00ab62b8));
        const b2 = z * z;
        z = wg(0xb0, (K(0x00ab62b8) * z) * (b2 * b2));
        wg(0x70, z);
      }
      if (z < K(0x00ab62b8)) { h('1a33'); z = wg(0x70, K(0x00ab62b8)); }
      else if (z > K(0x00adb608)) { h('1a4a'); z = wg(0x70, K(0x00adb608)); }
      var F = z;
    }
    // 00681a56: the price from the club's figure and his value
    {
      const p1 = ftol(d(0x4c) * g(0x60));
      const v = d(0x10);
      wd(0x18, p1);
      let e = ftol(g(0x60) * v - v);
      wd(0x5c, e);
      let skip = false;
      if (e < 0) {
        h('1a82');
        wd(0x20, -i32(r.edi));
        wg(0xb0, d(0x20) / (g(0x88) * K(0x00becc58)));
        let n = d(0x5c);
        if (!(n > g(0xb0))) n = g(0xb0);
        e = ftol(n);
        wd(0x5c, e);
        if (e < -3000000) { h('1acf'); e = -3000000; skip = true; }   // untested
      } else {
        h('1ad9');
        const g80 = g(0x80);
        const n = d(0x5c) * g80;
        wg(0xb0, d(0x18));
        e = ftol(n < g(0xb0) ? n : g(0xb0));
        let w = g80 * g80;
        wd(0x5c, e);
        if (K(0x00ab5ed0) < w) { h('1b24'); w = K(0x00ab5ed0); }   // untested
        e = ftol(w * g(0xa8) * g(0xc0) * d(0x5c));
        wd(0x5c, e);
      }
      if (!skip) {
        if (e > 0 && (m.u8(u32(x + 0x26)) & 9) !== 0) { h('1b55'); e = ftol(d(0x5c) * K(0x00ab5ec8)); }   // untested
        if (e > 0x2faf080) { h('1b6b'); e = 0x2faf080; }
      }
      r.edi = u32(i32(r.edi) + e);
      wd(0x10, r.edi);
      if (F > K(0x00ab62b8)) {
        h('1b83');
        const pv = d(0x10);
        let c = ftol(pv * F - pv);
        wd(0x4c, c);
        if (c > 0x4c4b40) { h('1ba1'); c = ftol(c * K(0x00beaea8) + K(0x00bfdc88)); wd(0x4c, c); }
        if (c > 0x989680) { h('1bc1'); c = ftol(d(0x4c) * K(0x00be8f98) + K(0x00bfdc80)); wd(0x4c, c); }
        r.edi = u32(i32(r.edi) + ftol(g(0xa8) * g(0xc0) * d(0x4c)));
        wd(0x10, r.edi);
      }
      if (i32(r.edi) < 0x3e8) { h('1c03'); r.edi = 0x3e8; wd(0x10, r.edi); }
    }
    // 00681c0c: a listed player: no more than what is asked for him
    if ((m.u8(u32(x + 0x26)) & 9) !== 0) {
      h('1c16');
      if (out !== 0) m.w16(out, m.u16(out) & 0x800);
      wg(0x80, d(0x10));
      const a = X(t, 0x1c);
      wd(0x20, a);
      let z;
      if (d(0x20) * g(0x70) * g(0x30) < g(0x80)) {
        h('1c58');
        const a2 = X(t, 0x1c);
        wd(0x20, a2);
        z = d(0x20) * g(0x70) * g(0x30);
      } else { h('1c71'); z = g(0x80); }
      r.edi = u32(ftol(z));
      wd(0x10, r.edi);
    }
    // 00681c83: a big club's young star
    if ((A(0x00755950, club, 0) & 0xff) === 0 && out !== 0 && (m.u8(u32(out + 1)) & 8) !== 0
      && i16(A(0x00754570, club)) > 0x109a && i8(X(vb(m, t), 0x28, 0)) > 0x12 && (X(x, 0x20) & 0xff) !== 7
      && b(0x17) !== 0xff && b(0x17) !== 0xfe
      && i32(r.edi) < Math.imul(i16(A(0x00754570, club)) + 0x61a8, 0x64)) {
      h('1cff');   // untested
      const o = X(vb(m, t), 0x98);
      r.edi = u32(Math.imul(i16(A(0x00754570, o)) + 0x61a8, 0x64));
      wd(0x10, r.edi);
    }
    // 00681d2a: no more than his value times the factor, nor 3 times it
    // plus 750000
    {
      const a = g(0x60);
      const c = a < K(0x00ab62b8) ? K(0x00ab62b8) : a > K(0x00bfdc98) ? K(0x00bfdc98) : a;
      r.esi = u32(Math.imul(d(0xa4), 3) + 0xb71b0);
      wg(0x80, d(0xa4));
      let lim = ftol(c * g(0x80));
      if (!(lim < i32(r.esi))) lim = i32(r.esi);
      else h('1d86');
      if (!(i32(r.edi) < lim)) {
        h('1de2:' + (lim === i32(r.esi)));
        r.edi = u32(lim);
        wd(0x10, r.edi);
      }
    }
    // 00681e78: over his value: a share of the excess, more for a
    // reputed club; a contract with a clause: by the days it has run
    r.esi = u32(d(0xa4));
    if (i32(r.edi) > i32(r.esi)) {
      h('1e87');
      const e = i16(A(0x00754570, club));
      wd(0x20, e);
      wg(0xa8, e * K(0x00beeb90));
      if (X(club, 0x34) !== 0) {
        const n = i16(m.u16(u32(X(club, 0x34) + 0x60)));
        wd(0x20, n);
        if (!(n < g(0xa8))) {
          h('1ed2');
          const n2 = i16(m.u16(u32(X(club, 0x34) + 0x60)));
          wd(0x20, n2);
          wg(0xa8, n2);
        }
      }
      let z = g(0xa8) + K(0x00adb608);
      if (z < K(0x00adb7d8)) { h('1f06'); z = K(0x00adb7d8); }
      else if (z > K(0x00beda48)) { h('1f1d'); z = K(0x00beda48); }
      r.edi = u32(i32(r.edi) - i32(r.esi));
      wd(0x20, r.edi);
      r.edi = u32(ftol(d(0x20) * (z * K(0x00adb640)) + g(0x80)));
      r.ebx = x;
      const fl = m.u32(u32(x + 0x28));
      wd(0xac, m.u32(u32(x + 0x2c)));
      wd(0x10, r.edi);
      if (fl & 0x16b) {
        h('1f9a');   // untested
        const p1 = callAt(S - 8, 0x00547b90, x, s(0xa8));
        r.edi = lo16(r.edi, m.u16(u32(p1 + 6)));
        r.esi = lo16(r.esi, m.u16(0x00d54f9e));
        const p2 = callAt(S - 8, 0x00547b90, x, s(0xa8));
        const c = i32(Math.imul((r.edi & 0xffff) - (r.esi & 0xffff), 0x16d) + i16(m.u16(u32(p2 + 4))) - i16(m.u16(0x00d54f9c)));
        wd(0x4c, c);
        if (c < 0x16d && c >= 0) { h('1ff0'); r.esi = u32(ftol(c * K(0x00b13100) * g(0x80))); }   // untested
        else { h('200a'); r.esi = u32(d(0xa4)); }   // untested
        wd(0x7c, r.esi);
        let z2 = d(0x4c) * K(0x00bfdc78) - K(0x00bfdc70);
        if (z2 < K(0x00ab5ee0)) { h('2032'); z2 = K(0x00ab5ee0); }   // untested
        else if (z2 > K(0x00ab62b8)) { h('2049'); z2 = K(0x00ab62b8); }   // untested
        wg(0xa8, d(0x7c));
        const ecx = ftol((K(0x00ab62b8) - z2) * g(0xa8) + d(0x10) * z2);
        wd(0x10, ecx);
        let y = g(0x98) * g(0x30);
        y = y + y;
        if (!(K(0x00ab62b8) <= y)) { h('209c'); y = K(0x00ab62b8); }   // untested
        wd(0x20, i32(ecx + i32(r.esi)));
        let w = d(0x20) / y;
        if (w < K(0x00ab62b8)) { h('20bd'); w = K(0x00ab62b8); }   // untested
        else if (w > K(0x00adb608)) { h('20d4'); w = K(0x00adb608); }   // untested
        w = K(0x00bfdc68) - w * K(0x00beaeb0);
        r.edi = u32(ftol((K(0x00ab62b8) - w) * g(0xa8) + d(0x10) * w));
        wd(0x10, r.edi);
      } else h('2090');
    }
    // 0068210c: the club's offer for him (0067b570): more when the asking
    // club is his
    const pid = () => m.u32(u32(vb(m, t) + 8));
    // st, or cap when st is not below it
    const below = (z, cap) => (z < cap ? z : cap);
    r.esi = u32(d(0x1c));
    let offer = false;          // the youth rule (00682726) is reached only with an offer record
    if (m.u8(u32(r.esi + 0x58)) !== 0 && (A(0x00755950, club, 0) & 0xff) === 0
      && (wd(0x94, callAt(S - 0x10, 0x0067b570, r.esi, club, vb(m, t), 0)), d(0x94) !== 0)) {
      h('2158');
      offer = true;
      r.esi = t;
      if ((X(t, 0x44) & 0xff) === 0) {
        if (g(0x88) < K(0x00ab62b8)) { h('217f'); wg(0x88, g(0x88) * g(0x88)); }
        const mine = m.u32(u32(d(0x94) + 0x14)) === pid();
        if (mine && i8(b(0x3f)) < 0x19 && (X(x, 0x20) & 0xff) !== 7 && (X(x, 0x20) & 0xff) !== 6) {
          r.esi = u32(i16(m.u16(s(0x44))));
          r.ebx = club;
          wd(0x1c, r.esi);
          r.esi = u32(Math.imul(r.esi, 0x32));
          if (i32(r.esi) > 0x1b58 || i32(r.esi) > i16(A(0x00754570, club))) {
            h('2204');
            const c = 0x7d - i8(m.u8(u32(x + 0x30)));
            const rt = d(0x1c);
            wd(0x1c, c);
            let e = ftol(rt / (c * K(0x00ab6c28)) * d(0x10));
            if (e < 0) { h('2236'); e = 0; }   // untested
            const a = i8(b(0x3f)) - 0x14;
            let lim = i32(i32(r.edi) - Math.imul(a < 0 ? -a : a, 0x145855) + 0x4c4b40);
            if (lim < 0) { h('2258'); lim = 0; }
            if (e >= lim) { h('225e'); e = lim; }
            r.esi = u32(e);
            const f = Math.imul(i16(A(0x00754570, club)), mdiv(e, 0x68db8bad, 12, false));
            if (i32(r.edi) < f) { h('2282'); r.edi = u32(f); wd(0x10, r.edi); }
          } else h('21fe');
        } else { h('228a'); r.ebx = club; }
        // 0068228d: by the contract's kind
        r.esi = x;
        const same = () => {
          r.esi = other;
          if (other === 0) return false;
          r.ebx = X(club, 0x34);
          return X(other, 0x34) === r.ebx;
        };
        const kind = () => X(x, 0x20) & 0xff;
        const mine2 = () => m.u32(u32(d(0x94) + 0x14));
        let k = kind();
        if (k !== 1) { k = kind(); if (k !== 2) k = kind() === 3 ? 3 : 0; }
        const p = mine2();
        const own = p === pid(), loose = p === 0xffffffff;
        h('2298:' + k + ':' + own + ':' + loose);
        // the second cap: the value / q (multiply-and-shift) plus the price,
        // and the price times c; the smaller
        const cap2 = (M, sh, c, at) => {
          const e = i32(mdiv(d(0x18), M, sh, false) + i32(r.edi));
          wd(0x1c, e);
          const w = wg(at, d(0x10) * K(c));
          r.edi = u32(ftol(below(e, w)));
          wd(0x10, r.edi);
        };
        if (k === 1 && own) {
          wd(0x1c, Math.imul(r.edi, 5));
          wb(0x53, 3);
          let z = d(0x18) * g(0x88) * g(0x30) * g(0xc0);
          z = z + z + d(0x10);
          const cap = wg(0x98, d(0x1c));
          r.edi = u32(ftol(below(z, cap)));
          wd(0x10, r.edi);
          if (same()) {
            h('2336');   // untested
            const a = i32(half2(d(0x18)) + i32(r.edi)), c = i32(r.edi + r.edi);
            r.edi = u32(a < c ? a : c);
            wd(0x10, r.edi);
          }
        } else if ((k === 1 && loose) || (k === 2 && own)) {
          wb(0x53, 2);
          wg(0x80, d(0x10));
          const z = d(0x10) + (k === 2 ? d(0x18) * g(0x88) * g(0x30) * g(0xc0) : d(0x18) * g(0x88) * g(0xc0));
          const cap = wg(0x80, g(0x80) * K(0x00adb650));
          r.edi = u32(ftol(below(z, cap)));
          wd(0x10, r.edi);
          if (same()) { h('23d6'); cap2(0x55555556, 0, 0x00bee868, 0x80); }
        } else if ((k === 2 && loose) || (k === 3 && (own || loose))) {
          wd(0x1c, r.edi + r.edi);
          wb(0x53, 1);
          const z = d(0x18) * g(0x88) * g(0xc0) * K(k === 3 && loose ? 0x00ab6c28 : 0x00ab5ec8) + d(0x10);
          const cap = wg(0x60, d(0x1c));
          r.edi = u32(ftol(below(z, cap)));
          wd(0x10, r.edi);
          if (same()) { h('2592'); cap2(0x66666667, 1, 0x00beebd8, 0x60); }
        }
      } else h('2165');   // untested
    } else h('2115');
    // 00682726: the youth rule: a young prospect's price from his
    // potential
    if (offer && i8(b(0x3f)) < 0x18 && (youth & 0xff) !== 0 && i16(m.u16(s(0x44))) > 0x6e
      && m.u32(u32(club + 0x9c)) !== 0 && (X(x, 0x20) & 0xff) !== 7) {
      h('276a');
      r.esi = u32(d(0x44));
      wd(0x4c, 0);
      if ((A(0x00411dd0, t) & 0xff) === 0) {
        h('2787');
        const age = i8(b(0x3f));
        wd(0x1c, age);
        wg(0xa8, K(0x00bfdcb0) - age * K(0x00bf8d30));
        let bl = X(t, 0x124) & 0xff;
        r.ebx = lo(r.ebx, bl);
        bl = (bl + (X(t, 0xb8) & 0xff)) & 0xff;
        r.ebx = lo(r.ebx, bl);
        const att = (slot) => { const v = i8(X(t, slot)); wd(0x1c, v); return v; };
        wg(0x98, att(0x13c) * K(0x00adb570));
        wg(0x98, (att(0x140) + g(0x98)) * g(0xa8));
        wg(0x98, att(0x148) * K(0x00beda10) + g(0x98));
        wg(0x98, att(0x15c) * K(0x00adb570) + g(0x98));
        wb(0x18, ftol(att(0x104) * K(0x00ab6d28) + g(0x98)));
        let e = ftol(att(0xe4) * g(0xa8));
        wb(0x4a, e);
        if (i8(e) >= 0x14) { h('28c1'); wb(0x4a, 0x14); }
        e = u32(ftol(att(0xe8) * g(0xa8)));
        let cl;
        if (i8(e) >= 0x14) { h('28f5'); wb(0x4b, 0x14); cl = 0x14; } else { cl = e & 0xff; wb(0x4b, cl); }
        let eax = e;                      // followed: the low word feeds esi
        const add = n => { r.esi = u32(r.esi + n); };
        const up = (steps) => {           // by the byte S+0x18: [limit, add]...
          const a = i8(b(0x18));
          eax = lo(eax, b(0x18));
          for (const [l, n] of steps) if (a > l) { r.esi = u32(d(0x44) + n); return; }
        };
        const sqw = (byte, k) => {        // movsx ax, byte; add eax, -k; esi += eax * eax
          eax = u32(lo16(lo(eax, byte), i8(byte)) - k);
          add(Math.imul(eax, eax));
        };
        const sqf = (byte, k, c) => {     // movsx eax, byte; add eax, -k; esi += ftol(sq * c)
          eax = u32(i8(byte) - k);
          const q = Math.imul(eax, eax);
          wd(0x1c, q);
          add(ftol(q * K(c)));
        };
        const b4a = () => b(0x4a);
        if (i8(bl) === 0x28) {
          h('2903');
          up([[0x55, 0xf], [0x4b, 0xa], [0x41, 8], [0x32, 5], [0x23, 3]]);
          eax = lo(eax, b4a());
          if (i8(b4a()) > 0xf) sqw(b4a(), 0xd);
          if (i8(cl) > 0xf) sqw(b(0x4b), 0xe);
        } else if (i8(bl) > 0x22) {
          h('297f');
          up([[0x4b, 8], [0x41, 5], [0x32, 3], [0x23, 1]]);
          eax = lo(eax, b4a());
          if (i8(b4a()) > 0xf) sqw(b4a(), 0xf);
          if (i8(cl) > 0xf) sqf(b(0x4b), 0xf, 0x00beda10);
        } else if (i8(bl) > 0x19) {
          h('2a02');
          const a = i8(b(0x18));
          eax = lo(eax, b(0x18));
          if (a > 0x4b) r.esi = u32(d(0x44) + 5);
          else if (a > 0x41) r.esi = u32(d(0x44) + 3);
          else if (a > 0x32) r.esi = u32(d(0x44) + 1);
          else if (a < 0x23) r.esi = u32(d(0x44) - 3);
          eax = lo(eax, b4a());
          if (i8(b4a()) > 0xf) { sqf(b4a(), 0xf, 0x00beda10); cl = b(0x4b); }
          if (i8(cl) > 0xf) sqf(b(0x4b), 0xf, 0x00ab5ec8);
        } else if (i8(bl) < 0xf) {
          h('2a90');
          const a = i8(b(0x18));
          r.esi = u32(d(0x44) + (a > 0x32 ? -5 : a > 0x23 ? -8 : -0xa));
        } else h('2a8e');
      } else h('2781');
      // 00682aad
      r.ebx = club;
      const fig = () => i16(A(0x00754570, club));
      r.esi = u32(r.esi + mdiv(fig(), 0x10624dd3, 6, false));
      const age = () => i8(X(vb(m, t), 0x28, 0));
      const k = X(x, 0x20) & 0xff;
      if (k === 1) {
        if (age() < 0x13 && i32(mdiv(fig(), 0x10624dd3, 5, false) + i16(r.esi)) < 0x79) { h('2b18'); r.esi = 0x79; }   // untested
        else { h('2b1f'); r.esi = u32(r.esi + mdiv(fig(), 0x10624dd3, 5, false)); }   // untested
      } else if ((X(x, 0x20) & 0xff) === 2 || (X(x, 0x20) & 0xff) === 3) {
        if (age() >= 0x13) { h('2cfb'); r.esi = u32(r.esi + mdiv(fig(), 0xc3a13de7 | 0, 9, true)); }
        else { h('2d01'); r.esi = u32(r.esi + mdiv(fig(), 0x10624dd3, 5, false)); }
      } else if (age() < 0x13 && (X(x, 0x20) & 0xff) === 4) {
        h('2b7d');
        r.esi = u32(r.esi + mdiv(fig(), 0xc3a13de7 | 0, 9, true));
      } else h('2b6e');
      // 00682b9c
      if (age() > 0x14 && i16(X(t, 4)) < 0x2d) { h('2bc4'); r.esi = u32(r.esi + mdiv(fig(), 0xef9db22d | 0, 6, false)); }   // untested
      if (i16(m.u16(s(0x44))) > 0x78 && i8(m.u8(u32(club + 0xa4))) > 0xa) {
        h('2bf3');
        // lea esi, [esi + ecx - 0xa] after movsx cx: ecx's high word is
        // whatever the call before left; only si is read afterwards
        r.esi = lo16(r.esi, r.esi + i8(m.u8(u32(club + 0xa4))) - 0xa);
      }
      if (A(0x00753030, club) !== 0) {
        h('2c0a');
        if ((A(0x00755950, club, 0) & 0xff) === 0) {
          const a = X(A(0x00753030, club), 0x50);
          r.esi = u32(r.esi + lo16(a, i8(a)) - 0xa);
        }
        const y = vb(m, A(0x00753030, club));
        const z = vb(m, t);
        wd(0x1c, z);
        const a1 = X(y, 0xa0);
        m.w32(s(-4), a1);
        const a2 = (r.eax = u32(V(R, S - 8, r, z, 0xa0)));
        if ((callAt(S - 8, 0x00420d80, a2, a1) & 0xff) !== 0 && i16(r.esi) < i16(X(t, 8))) {
          h('2c7e');
          const c = i16(X(t, 8)) - i16(r.esi);
          wd(0x1c, c);
          r.esi = u32(r.esi + ftol(c * K(0x00ab5ec8)));
        }
      }
      if (i16(r.esi) > 0x78) {
        h('2cae');
        const z = () => { const e = fig(); wd(0x1c, e); return e * K(0x00bfdc60) + K(0x00adb7d0); };
        let cap;
        if (z() < K(0x00adb7e8)) cap = K(0x00adb7e8);
        else if (z() > K(0x00bfdc58)) cap = K(0x00bfdc58);
        else cap = z();
        const c = ftol(cap);
        if (!(i16(r.esi) < i16(c))) r.esi = u32(c);
        if (i16(r.esi) > 0x96 && fig() >= 0x9c4 && i8(m.u8(u32(m.u32(u32(club + 0x9c)) + 0xa7))) > 0xa) {
          h('2da3');
          let e = i32(i16(r.esi) * 4 - 0x258);
          if (e >= 0xc8) e = 0xc8;
          wd(0x20, i16(e));
          const f = fig();
          const q = Math.imul(Math.imul(d(0x20), d(0x20)), 0xfa);
          wd(0x1c, f);
          const ff = f * K(0x00bfdc50);
          wd(0x1c, q);
          wd(0x4c, ftol(q * ff));
        }
        const sv = i16(r.esi);
        const q = Math.imul(Math.imul(sv, sv) - 0x3840, 0xfa);
        wd(0x1c, q);
        wd(0x44, ftol(q * K(0x00bfdc48) + d(0x4c)));
        if (i8(m.u8(u32(m.u32(u32(club + 0x9c)) + 0xa7))) < 0xd && fig() < 0xfa0) {
          h('2e45');   // untested
          const e = fig();
          wd(0x1c, e);
          wd(0x44, ftol(e * K(0x00bfdc40) * d(0x44)));
        }
        // 00682e6a: the contract's clauses
        const f28 = m.u32(u32(x + 0x28)), f2c = m.u32(u32(x + 0x2c));
        r.esi = f28;
        if ((f28 | f2c) !== 0) {
          h('2e7e');
          const by = c => { r.ebx = u32(ftol(d(0x44) * K(c))); wd(0x44, r.ebx); };
          if (i8(m.u8(u32(x + 0x30))) < -0x32) by(0x00ab6d28); else r.ebx = u32(d(0x44));
          if (f28 & 0x8000000) by(0x00beda10);
          if (f28 & 0x1000000) by(0x00bee8d0);
          if (f28 & 1) by(0x00afbe08);
          r.esi = f28 & 0x40;
          if (f28 & 0x40) by(0x00afbe08);
        } else r.ebx = u32(d(0x44));
        // 00682f27: his ambition and loyalty
        r.esi = t;
        if (i8(X(vb(m, t), 0x16c)) < 6 && i8(X(vb(m, t), 0x174)) < 0xa && i8(m.u8(u32(x + 0x30))) < 0) {
          h('2f66'); r.ebx = u32(ftol(d(0x44) * K(0x00afbe08)));   // untested
        } else if (i8(X(vb(m, t), 0x16c)) > 0xf && i8(m.u8(u32(x + 0x30))) >= 0) {
          h('2f95'); r.ebx = u32(ftol(d(0x44) * K(0x00adc648)));
        }
        if (i32(r.edi) < i32(r.ebx)) {
          h('2faa');
          r.edi = r.ebx;
          wd(0x10, r.edi);
          if (out !== 0) m.w8(u32(out + 1), m.u8(u32(out + 1)) | 0x20);
        }
      }
    }
    // 00682fbb: how far under his value; no more than his value plus a sum
    // by age
    r.esi = u32(d(0xa4));
    if (i32(r.esi) > i32(r.edi)) wd(0x58, r.esi - r.edi);
    r.ebx = t;
    if (i8(X(t, 0x84)) >= 0xf) { h('2fe0'); wb(0x3f, b(0x3f) + 0xfd); }
    {
      const e = i8(b(0x3f)) - i8(b(0x53));
      if (e > 0x1c && u32(e - 0x1d) <= 0x10) {
        const ADD = [0x4c4b40, 0x3d0900, 0x319750, 0x2625a0, 0x1ab3f0, 0xf4240, 0x7a120, 0x30d40, 0x186a0];
        const k = e - 0x1d;
        const cap = i32(i32(r.esi) + (k < ADD.length ? ADD[k] : 0));
        h('3006:' + k);
        if (i32(r.edi) >= cap) { h('3095'); r.edi = u32(cap); wd(0x10, r.edi); }
      }
    }
    // 00683099: the days left on his contract, by its kind
    const dateDays = (sp, out2, keep) => {
      const p1 = callAt(sp, 0x00547b90, x, s(0x98));
      r.esi = lo16(r.esi, m.u16(u32(p1 + 6)));
      const yr = m.u16(0x00d54f9e);
      m.w16(s(0x18), yr);
      const p2 = callAt(sp, 0x00547b90, x, s(out2));
      return i32(Math.imul((r.esi & 0xffff) - m.u16(s(0x18)), 0x16d) + i16(m.u16(u32(p2 + 4))) - i16(m.u16(0x00d54f9c)));
    };
    // 006834de and the like: less the time left times what he is worth over
    // the +0xd0 object's figure, a seventh, less half of S+0x58
    const less = cap => {
      r.ebx = u32(i32(m.u32(u32(x + 0x10))) - d(0x54));
      const e = pos(r.ebx);
      if (!(i32(r.esi) < cap)) r.esi = u32(cap);
      r.esi = u32(Math.imul(r.esi, e));
      let c = mdiv(r.esi, 0x92492493 | 0, 2, true);
      c = i32(c - half2(d(0x58)));
      const a = c <= 0 ? 0 : c;
      if (i32(i32(r.edi) - a) <= 0) { h('412c'); r.edi = 0; }   // untested
      else r.edi = u32(i32(r.edi) - a);
      wd(0x10, r.edi);
    };
    const CAP1 = [0x5a, 0x78, 0xb4, 0x168, 0xb4, 0x168], CAP2 = [0x96, 0x10e, 0x168, 0x2d0, 0x168, 0x2d0];
    r.ebx = t;
    if ((A(0x0076a020, t) & 0xff) !== 0 && d(0x6c) === 0) {
      h('30b4');
      r.ebx = x;
      callAt(S - 8, 0x00547b90, x, s(0x98));
      const p1 = r.eax;
      r.esi = lo16(r.esi, m.u16(u32(p1 + 6)));
      m.w16(s(0x18), m.u16(0x00d54f9e));
      const p2 = callAt(S - 8, 0x00547b90, x, s(0x98));
      r.esi = u32(Math.imul((r.esi & 0xffff) - m.u16(s(0x18)), 0x16d) + i16(m.u16(u32(p2 + 4))) - i16(m.u16(0x00d54f9c)));
      wd(0x5c, r.esi);
      if (i32(r.esi) < 1) { h('310d'); return done(0); }   // untested
      const k = i8(X(x, 0x20)) - 1;
      const f = () => { const z = g(0x70) * g(0x30); return K(0x00adb608) < z ? K(0x00adb608) : z; };
      const plus = n => { r.esi = u32(r.esi + n); wd(0x5c, r.esi); };
      const offer = () => d(0x94) !== 0 && (X(x, 0x1c) & 0xff) === 0 && (A(0x005237f0, x) & 0xff) === 0;
      if (u32(k) <= 2) {
        if (offer()) {
          const p = m.u32(u32(d(0x94) + 0x14));
          if (p === pid()) {
            const c = f();
            const n = pos(k === 0 ? Math.imul(i8(m.u8(u32(x + 0x24))), 7) + 0xc8
              : k === 1 ? Math.imul(i8(m.u8(u32(x + 0x24))) + 0x1e, 5) : i8(m.u8(u32(x + 0x24))) * 2 + 0x64);
            wd(0x1c, n);
            h('3188:' + k);
            plus(ftol(n * c));
          } else if (p === 0xffffffff) {
            const c = f();
            const v = i8(m.u8(u32(x + 0x24)));
            wd(0x1c, k === 2 ? pos(v + 0x32) : v);
            h('31dc:' + k);
            if (k === 2) plus(ftol(d(0x1c) * c));
            else {
              let z = v * K(k === 0 ? 0x00ab6d20 : 0x00adb650) + K(k === 0 ? 0x00adb7d0 : 0x00bfdc38);
              if (!(K(0x00ab5ee0) <= z)) z = K(0x00ab5ee0);
              plus(ftol(z * c));
            }
          } else h('3186:' + k);
        } else h('314a:' + k);
      } else if (u32(k) <= 4) {
        if (d(0x94) !== 0 && m.u32(u32(d(0x94) + 0x14)) === pid() && (X(x, 0x1c) & 0xff) === 0
          && (A(0x005237f0, x) & 0xff) === 0) { h('341b'); plus(pos(i8(m.u8(u32(x + 0x24))) + 0x32)); }
        else h('33f0');
      } else h('3432:none');
      // 00683432: under a year left: the price by the days
      if (i32(r.esi) < 0x15e) { h('343a'); r.edi = u32(ftol(d(0x5c) * K(0x00bfdc30) * d(0x10))); wd(0x10, r.edi); }
      else if (i32(r.esi) < 0x2bc) {
        h('3457');
        let z = K(0x00adb650) - d(0x5c) * K(0x00bfdc30);
        if (z < K(0x00ab62b8)) z = K(0x00ab62b8);
        else if (z > K(0x00ab5ec0)) z = K(0x00ab5ec0);
        r.edi = u32(ftol(d(0x10) / z));
        wd(0x10, r.edi);
      }
      if (b(0x17) === 0xff) {
        if (i32(m.u32(u32(x + 0x10))) > d(0x54)) {
          r.ebx = x;
          const kk = i8(X(x, 0x20)) - 1;
          h('34d7:' + kk);   // untested
          less(u32(kk) <= 5 ? CAP1[kk] : 0x2d0);
        } else h('34b9');   // untested
      } else if (b(0x17) === 0xfe) {
        r.ebx = x;
        const kk = i8(X(x, 0x20)) - 1;
        h('37c9:' + kk);   // untested
        less(u32(kk) <= 5 ? CAP2[kk] : 0x5a0);
      }
    } else {
      // 00683aa1
      if (b(0x17) === 0xff) {
        if (i32(m.u32(u32(x + 0x10))) > d(0x54)) {
          r.ebx = x;
          r.esi = u32(dateDays(S - 8, 0x98));
          const kk = i8(X(x, 0x20)) - 1;
          h('3b1e:' + kk);   // untested
          less(u32(kk) <= 5 ? CAP1[kk] : 0x2d0);
        } else h('3ab8');   // untested
      } else if (b(0x17) === 0xfe) {
        r.ebx = x;
        r.esi = u32(dateDays(S - 8, 0x60));
        wd(0x60, DATE_VT);
        const kk = i8(X(x, 0x20)) - 1;
        h('3e62:' + kk);   // untested
        less(u32(kk) <= 5 ? CAP2[kk] : 0x5a0);
      } else h('3aa1');
    }
    return tail4132();

    // 00684132: the nation's rules: a cap, a listed player's price; the
    // nation 0x314's curve, 0x301 less a fifth; no more than the asking
    // club's limit (006c6100) or the contract's clause; his release fee;
    // half when vf 0x50 says so
    function tail412e() { wd(0x10, r.edi); return tail4132(); }
    function tail4132() {
      r.esi = club;
      const rule = () => {
        if (A(0x00753030, club) === 0) return 0;
        const y = () => A(0x00722090, vb(m, A(0x00753030, club)));
        if (y() === 0) return 0;
        if ((A(0x00401a60, y()) & 0xff) === 0) return 0;
        return y();
      };
      {
        const w = rule();
        if (w !== 0 && (m.u8(u32(w + 0xb4)) & 2) !== 0 && i32(r.edi) <= 0x5f5e100) {
          h('41a2'); r.edi = 0x5f5e100; wd(0x10, r.edi);   // untested
        }
      }
      {
        const w = rule();
        r.ebx = x;
        if (w !== 0 && (m.u8(u32(w + 0xb5)) & 0x10) !== 0) {
          if ((m.u8(u32(x + 0x26)) & 9) !== 0) { h('421a'); r.edi = A(0x0076aa90, t, 1); wd(0x10, r.edi); }   // untested
        }
      }
      const nat = () => m.u32(u32(club + 0x9c));
      if (r.edi !== 0 && nat() !== 0 && X(nat(), 8) === 0x314) {
        if (i32(r.edi) > d(0xa4)) {
          const v = d(0xa4), e = d(0x10);
          let q;
          if (i32(r.edi) < 0x5b8d80) { h('4273'); q = (K(0x00beda18) * e * K(0x00af0f60) + K(0x00ae5260)) * e; }
          else { h('42ab'); q = e * K(0x00afbe08); }
          wg(0x98, q);
          r.edi = u32(ftol(v > g(0x98) ? v : g(0x98)));
        } else h('425a');
      } else if (nat() !== 0 && X(nat(), 8) === 0x301) { h('42e7'); r.edi = u32(ftol(d(0x10) * K(0x00beda10))); }   // untested
      if (other !== 0) {
        h('42ff');
        r.ebx = t;
        r.esi = vb(m, t);
        m.w32(s(-4), s(0xd0));
        m.w32(s(-8), s(0xbf));
        const team = callAt(S - 0xc, 0x004027f0, other);
        if ((callAt(S - 0x14, 0x006c6100, u32(d(0xd4)), r.esi, team, s(0xbf), s(0xd0)) & 0xff) !== 0) {
          if (i32(r.edi) >= d(0xd0)) { h('433f'); r.edi = u32(d(0xd0)); }
        }
      } else {
        const v = X(x, 0x54);
        if (v !== 0 && i32(r.edi) >= i32(m.u32(u32(v + 4)))) { h('4355'); r.edi = m.u32(u32(v + 4)); }
        r.ebx = t;
      }
      if (d(0x6c) !== 0 && i32(r.edi) >= d(0x6c)) { h('4367'); r.edi = u32(d(0x6c)); }
      if ((X(t, 0x50, 0, 0) & 0xff) !== 0) { h('4378'); r.edi = u32(half2(r.edi)); }
      return done(r.edi);
    }
  });

  // ---- 0079a4d0: a thunk (vf 0xcc of the person's virtual base): this
  // adjusted by the word before it and 0x38, then on to 0076dab0
  def(0x0079a4d0, 0, 'u32', (R, t) => u32(C(R, R.sp, {}, 0x0076dab0, u32(u32(t) - R.m.u32(u32(t - 4)) - 0x38))));

  const API = { PORTS: P, SPEC, HIT };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.CMGameDayAsk = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
