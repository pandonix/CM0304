// W2-WAG: 0077d910 and 0077e0d0, the club finance objects' vf 0x20 (the
// most a club would pay a person a week), ported from cm0304.exe 4.1.5 by
// their disassembly (docs/game-day.md, W2-WAG).
//
//   0077d910, 0077e0d0  (thiscall on the finance object: +8 the club, +4
//             the balance, +0x6c the wage budget; a person, a kind byte's
//             dword, a status byte's dword; ret 0xc)
//   00764fd0  the same limit for one of the staff, from the club's level
//   small callees: 00411df0, 00411e30, 00411e50, 0052f080, 005e1ef0,
//             00755b40, 0077a4c0, 00771300, 00755630.
//   Not ported: 00777320 and 00776b30 (they correct the limit by the
//   nation and the competition): the port stops there.
//
// Conventions as in game-day-ctr.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's
// esp for the call (`at` / `vat`) with the callee-saved registers the
// original holds then (R.regs). x87 runs at 53-bit precision (JS doubles);
// _ftol (00a40030) is inline; constants are read from .rdata by address.
// Branches neither the recorded calls nor those with varied arguments take
// are marked untested and listed in the docs section (h(...) labels: the
// block's address).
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
  // signed division toward zero (idiv, and the multiply-and-shift forms)
  const div = (a, n) => Math.trunc((a | 0) / n) | 0;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  const C = (R, sp, regs, addr, ecx, ...args) => withRegs(R, regs, () => at(R, u32(sp), addr, ecx, ...args));
  const V = (R, sp, regs, obj, slot, ...args) => withRegs(R, regs, () => vat(R, u32(sp), u32(obj), slot, ...args));
  // the virtual base of x at the k-th entry of its table: x + 4 + [[x+4] + k]
  const vb = (m, x, k) => u32(x + 4 + m.u32(u32(m.u32(u32(x + 4)) + k)));

  // the branches taken (labels; read by src/test/game-day-wag.test.js)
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
    m.w32(u32(a), dv.getUint32(0, true));
    m.w32(u32(a + 4), dv.getUint32(4, true));
  }
  // _ftol (00a40030): toward zero, the low dword of the 64-bit integer
  // (out of range or NaN: the integer indefinite, low dword 0)
  function ftol(x) {
    if (!Number.isFinite(x) || Math.abs(x) >= 9223372036854775808) return 0;
    const t = Math.trunc(x);
    if (Math.abs(t) < 2147483648) return t | 0;
    return Number(BigInt.asIntN(32, BigInt(t)));
  }

  const eaxIn = R => (R.regs && R.regs.eax !== undefined && R.regs.eax !== null ? u32(R.regs.eax) : 0);

  // One port's calls: o.esp is where the original's stack pointer is before
  // the pushes; r the registers it holds; r.eax is kept up to date. A / X:
  // a call by address / by vtable slot.
  function caller(R, esp, r) {
    const o = { r, esp };
    o.A = (addr, ecx, ...a) => (r.eax = u32(C(R, o.esp - 4 - 4 * a.length, r, addr, ecx, ...a)));
    o.X = (obj, slot, ...a) => (r.eax = u32(V(R, o.esp - 4 - 4 * a.length, r, obj, slot, ...a)));
    return o;
  }
  const regs = (R, v) => {
    const r0 = R.regs || {};
    return Object.assign({ eax: eaxIn(R), ebx: r0.ebx, ebp: r0.ebp, esi: r0.esi, edi: r0.edi }, v);
  };

  // ---- small callees -------------------------------------------------------

  // 0052f080 / 00411df0 / 00411e30 / 00411e50 (thiscall on a player): al =
  // 1 when the rating vf 0x88 / 0x8c / 0x94 / 0x98 is 15 or more
  for (const [addr, slot] of [[0x0052f080, 0x88], [0x00411df0, 0x8c], [0x00411e30, 0x94], [0x00411e50, 0x98]]) {
    def(addr, 0, 'u32', (R, t) => {
      const r = u32(V(R, R.sp - 4, {}, u32(t), slot));
      return lo(r, i8(r) >= 0xf ? 1 : 0);
    });
  }

  // 00771300 (vf, thiscall on a manager): the byte +0x17 of +0x30 (eax's
  // upper bytes that pointer's)
  def(0x00771300, 0, 'u32', (R, o) => { const q = R.m.u32(u32(o + 0x30)); return lo(q, R.m.u8(u32(q + 0x17))); });

  // 00755630 (thiscall on a finance object, 0077e0d0's vf 0xe8): al = the
  // byte +0x92
  def(0x00755630, 0, 'u32', (R, t) => lo(eaxIn(R), R.m.u8(u32(t + 0x92))));

  // 005e1ef0 (thiscall on a year's figures): the dwords +0x2c .. +0x50 less
  // the ten +4 .. +0x28
  def(0x005e1ef0, 0, 'u32', (R, t) => {
    let s = 0;
    for (let k = 4; k <= 0x50; k += 4) s = i32(k <= 0x28 ? s - R.m.u32(u32(t + k)) : s + R.m.u32(u32(t + k)));
    return u32(s);
  });

  // 0077a4c0 (thiscall on a finance object, 0077e0d0's vf 0xcc): al = 2 /
  // 1 / 0 / -1 / -2 as the wages +0x74 are over 1.25, 1.05, 0.95, 0.75 of
  // the budget +0x6c or not; 0 without a budget, a club or a competition
  // (or one whose vf 0x1c(1) says no). esi saved at E-4. (ah: the FPU's
  // condition codes, with its top of stack.)
  def(0x0077a4c0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    const r = regs(R, { esi: t });
    const { X } = caller(R, E - 4, r);
    const bud = i32(m.u32(u32(t + 0x6c))), club = m.u32(u32(t + 8));
    if (bud === 0) { h('a52c:budget'); return 0; }
    if (club === 0) { h('a52c:club'); return 0; }                      // untested
    if (X(club, 0x34) === 0) { h('a52c:competition'); return 0; }
    const eax = X(X(club, 0x34), 0x1c, 1);
    if ((eax & 0xff) === 0) { h('a52c:no'); return eax; }
    const x = i32(m.u32(u32(t + 0x74))) / bud;
    const K = [0x00adb5c8, 0x00adb5f8, 0x00bee8d0, 0x00ab6d28].map(a => f64(m, a));
    const k = K.findIndex(v => x > v);
    h('a4f1:' + k);
    const top = k < 0 || k === 3 ? 0 : 0x38;                           // the last compare pops
    const ah = k >= 0 ? top : x === K[3] ? 0x40 : 1;
    return u32((eax & ~0xffff) | (ah << 8) | (k < 0 ? 0xfe : (2 - k) & 0xff));
  });

  // 00755b40 (thiscall on a club): the dword +0x88 of its first team
  // (+0x58's vf 0x24(0)); 0 when it has none. (A count below 0 reads
  // address 0x88 in the original.)
  def(0x00755b40, 0, 'u32', (R, t) => {
    const m = R.m;
    const n = i8(m.u8(u32(t + 0x60)));
    if (n === 0) { h('755b40:none'); return 0; }
    if (n < 0) { h('755b40:neg'); return m.u32(0x88); }                // untested
    const x = u32(V(R, R.sp - 8, {}, u32(t + 0x58), 0x24, 0));
    return m.u32(u32(x + 0x88));
  });

  // 00764fd0 (cdecl; a kind byte's dword, a team or 0, a club or 0, a
  // word): the most paid to one of the staff, a whole number in st0. From
  // four bytes: the level's 200th (E-5), the club's team's (over arg 2's
  // low byte), the competition's (over arg 4's) and the nations' (bl, al).
  // esi, edi saved at E-0xc, E-0x10; ebx at E-0x14.
  def(0x00764fd0, 4, 'f64', (R, _, kind, team, club, level) => {
    const m = R.m, E = R.sp;
    kind = u32(kind); team = u32(team); club = u32(club);
    saveReg(R, u32(E - 0xc), 'esi');
    saveReg(R, u32(E - 0x10), 'edi');
    const edi = i16(level);
    const r = regs(R, { edi: u32(edi) });
    const o = caller(R, E - 0x10, r);
    const { A, X } = o;
    const w = (n, v) => m.w32(u32(E + n), v);
    const b = (n, v) => m.w8(u32(E + n), v);
    const g8 = n => i8(m.u8(u32(E + n)));
    b(-6, 1);
    const l200 = i8(div(edi, 200));
    b(-5, l200 > 1 ? l200 : 1);
    r.esi = team;
    const clubOf = () => A(0x0074d2e0, team);
    const nation = () => A(0x0074d2f0, team);
    // the competition of the club's first team (+0x34, else +0x30), or 0
    const first = () => {
      const c = clubOf();
      return i8(m.u8(u32(c + 0x60))) > 0 ? X(u32(c + 0x58), 0x24, 0) : (h('65096:none'), 0);  // untested
    };
    const comp = () => { const t = first(), x = m.u32(u32(t + 0x34)); return x !== 0 ? x : m.u32(u32(t + 0x30)); };
    const hasComp = () => {
      if (clubOf() === 0) return false;
      const c = clubOf();
      if (i8(m.u8(u32(c + 0x60))) <= 0) return false;
      if (X(u32(c + 0x58), 0x24, 0) === 0) return false;
      return comp() !== 0;
    };
    const K = a => f64(m, a);

    if (team !== 0 && clubOf() !== 0) b(8, div(i16(A(0x00754570, clubOf())), 200));
    else { h('6502d'); b(8, div(edi, 250)); }

    if (team === 0) { h('6515c'); b(0x10, div(edi, 500)); }
    else if (hasComp()) { h('650aa'); b(0x10, m.u8(u32(comp() + 0x60))); }
    else if (clubOf() === 0) { h('6515c:club'); b(0x10, div(edi, 500)); }  // untested
    else {
      h('650f7');
      const v = i16(A(0x00754570, clubOf()));
      w(0x10, v);
      b(0x10, ftol(v * K(0x00beeb90)));
      if (nation() !== 0) {
        h('6512a');
        const x = i8(m.u8(u32(nation() + 0xa7))), y = g8(0x10);
        w(-4, x);
        w(0x10, y);
        b(0x10, ftol(x * y * K(0x00adb640)));
      }
    }

    saveReg(R, u32(E - 0x14), 'ebx');
    o.esp = u32(E - 0x14);
    let bl = 1;
    if (team !== 0) {
      let k = 0;
      if (nation() !== 0 && i8(m.u8(u32(nation() + 0xa4))) > 1) { h('65195'); k = 2; }
      else if (nation() !== 0 && m.u8(u32(nation() + 0xa4)) === 1) { h('651f4'); k = 1; }
      if (k !== 0) {
        bl = (m.u8(u32(nation() + 0xa4)) * k) & 0xff;
        r.ebx = lo(r.ebx || 0, bl);
        const n = i8(m.u8(u32(nation() + 0xa4)));
        b(-6, n);
        const own = club !== 0 ? m.u32(u32(club + 0x9c)) : 0;
        if (own !== 0) {
          const v = i8(m.u8(u32(own + 0xa4)));
          b(-6, v < n ? v : n);
        }
      } else h('65238');  // untested
    }
    r.ebx = lo(r.ebx || 0, bl);
    let al = 1;
    if (team !== 0 && hasComp() && (X(comp(), 0x1c, 1) & 0xff) !== 0) {
      h('652df');
      const t = A(0x004027f0, clubOf()), x = m.u32(u32(t + 0x34));
      al = i8(X(x !== 0 ? x : m.u32(u32(t + 0x30)), 0x60) + 1);
    }

    const p = Math.imul(g8(8), g8(-5));
    w(8, p);
    const c = g8(0x10);
    w(0x10, c);
    let f = p * c;
    w(0x10, i8(bl));
    f /= i8(bl);
    w(0x10, al);
    f /= al;
    w32f(m, E + 8, f);
    f = f32(m, E + 8);
    const n2 = Math.imul(g8(-6), g8(-6));
    // the least: `top` over the nations' product; where: the slot it is
    // kept in
    const least = (top, where, num) => {
      w(0x10, n2);
      const lim = div(top, n2);
      w(where, lim);
      if (f < lim) f = num / n2;
      const x = ftol(f);
      w(0x10, x);
      return x;
    };
    const is = addr => (A(addr, null, kind) & 0xff) !== 0;
    r.esi = kind;
    o.esp = u32(E - 0x14);
    if (is(0x007225c0)) { h('65350'); return least(0x3e8, -4, K(0x00adb5e8)); }
    o.esp = u32(E - 0x10);
    if (is(0x00722600)) { h('653ab'); f *= f32(m, 0x00beea74); return least(0x1f4, 8, f32(m, 0x00adb6e0)); }
    if (is(0x00722620)) { h('6540c'); f *= f32(m, 0x00aea7f4); return least(0x190, 8, f32(m, 0x00c13a94)); }
    if (is(0x00722650)) { h('6547d'); f *= f32(m, 0x00adc664); return least(0x12c, 8, f32(m, 0x00bfcb9c)); }
    h('654bd');
    f *= f32(m, 0x00bfddf8);
    return least(0xc8, 8, f32(m, 0x00c13a90));
  }, { cdecl: true });

  // ---- 0077d910 ------------------------------------------------------------

  // The frame: ebp = E-4; S0 = (E-4 & ~7) - 0xc, ebx, esi, edi below it; S
  // = S0-0xc is esp in the body. S+0xc a dword, S+0x10 the limit (double).
  def(0x0077d910, 3, 'u32', (R, t, person, kind, status) => {
    const m = R.m, E = R.sp;
    t = u32(t); person = u32(person); kind = u32(kind);
    saveReg(R, u32(E - 4), 'ebp');
    const S = u32(((E - 4) & ~7) - 0x18);
    saveReg(R, u32(S + 8), 'ebx');
    const K = a => f64(m, a);
    const lim = () => f64(m, S + 0x10);
    const wl = x => w64(m, S + 0x10, x);
    const w = (n, v) => m.w32(u32(S + n), v);
    const g = n => m.u32(u32(S + n));
    wl(K(0x00ab5ee0));
    saveReg(R, u32(S + 4), 'esi');
    saveReg(R, S, 'edi');
    if (person === 0) { h('d92f'); return 0; }
    const r = regs(R, { ebx: person, ebp: u32(E - 4), edi: t });
    const { A, X } = caller(R, S, r);
    const club = () => m.u32(u32(t + 8));
    const level = () => A(0x00754570, club());
    w(0xc, A(0x00722010, person));
    let esi = r.esi = A(0x00722050, person);
    if (club() === 0) {
      if (esi !== 0) { h('d959'); return u32(i16(X(esi, 0x10)) * 5); }
      if (g(0xc) !== 0) { h('d977'); return u32(i16(X(g(0xc), 0xc)) * 2); }  // untested
      h('d98a');  // untested
      return 0x1388;
    }
    if ((A(0x00722530, null, kind) & 0xff) !== 0) {
      esi = r.esi = 0;
      if (X(person, 0x98) !== 0) {
        const c = X(person, 0x98);
        if (i8(m.u8(u32(c + 0x60))) > 0) esi = r.esi = X(u32(c + 0x58), 0x24, esi);
      }
      const lv = level();
      r.eax = club();
      wl(C(R, S - 0x14, r, 0x00764fd0, null, kind, esi, club(), lv));
      const al = i8(A(0x00754400, club()));
      const f = { '-2': 0x00beda10, '-1': 0x00afbe08, 1: 0x00adc648, 2: 0x00adb570 }[al];
      h('da14:' + (f === undefined ? 'as-is' : al));
      if (f === undefined) return u32(ftol(lim()));
      const x = ftol(lim() * K(f));
      w(0xc, x);
      return u32(x);
    }
    const st = () => i8(m.u8(u32(E + 0xc)));
    if (esi !== 0 || g(0xc) !== 0) {
      if (esi !== 0 && X(club(), 0x34) !== 0 && X(X(club(), 0x34), 8) === 0x28) {
        h('daed:' + st());
        return { 1: 0x9c4, 2: 0x8ca, 3: 0x7d0, 4: 0x6d6, 5: 0x5dc }[st()] || 0x2ee;
      }
    } else { h('db5a'); return 0xc80; }                                // untested
    if ((kind & 1) === 0 || esi === 0) {
      const al = (kind & 1) !== 0 ? (kind ^ 1) & 0xff : kind & 0xff;
      if (al !== 0 && g(0xc) !== 0) {
        const k = kind & 0xfe;
        if (k === 0xe || k === 0xc) { h('e013'); return u32(ftol(K(0x00c17450) * K(0x00ab5ec8))); }  // untested
        if (k === 0x14) { h('e035'); return u32(ftol(K(0x00bfccf8) * K(0x00ab5ec8))); }  // untested
        if (k === 2) { h('e053'); return u32(ftol(K(0x00c175e0) * K(0x00ab5ec8))); }  // untested
      }
      h('e06d');
      return u32(ftol(lim() * K(0x00ab5ec8)));
    }

    // by the club's level
    let x;
    if (i16(level()) < 0x5dc) {
      h('db8f');
      x = i16(level());
      w(0xc, x);
      x = x * K(0x00ab6c28) + K(0x00bf46b8);
    } else if (i16(level()) < 0xea6) { h('dbbb'); w(0xc, x = i16(level()) - 0x36b); }
    else if (i16(level()) < 0x1676) { h('dbe1'); w(0xc, x = (i16(level() - 0xea6) + 0x23f) * 5); }
    else { h('dc00'); w(0xc, x = i16(level() - 0x1676) * 7 + 0x324b); }
    wl(x);
    // his age
    const base = () => vb(m, esi, 4);
    const age = () => i8(X(base(), 0x28, 0));
    const close = () => {
      const v = i16(X(esi, 0x10)) + 0x2ee;
      r.ebx = u32(v);
      return v < i16(level());
    };
    if (age() < 0x14) {
      if (i16(X(esi, 0x10)) >= 0xea6 && i16(X(esi, 8)) >= 0x8c && st() !== 6) {
        if (i16(X(esi, 0xc)) < 0x109a && close()) { h('dcd8:young'); wl(lim() * K(0x00ab6d28)); } else h('dce6:young');
      } else { h('dc65'); wl(lim() * K(0x00ab5ec8)); }
    } else if (age() < 0x17 || age() > 0x22) {
      if (i16(X(esi, 0x10)) < 0xea6) { h('dcd8'); wl(lim() * K(0x00ab6d28)); }
      else if (i16(X(esi, 0xc)) < 0x1676 && close()) { h('dcd8:close'); wl(lim() * K(0x00ab6d28)); } else h('dce6');
    }
    // a quarter of what is over a cap by position
    const over = (x, cap) => (x - K(cap)) * K(0x00ab6c28) + K(cap);
    const is = addr => (A(addr, esi) & 0xff) !== 0;
    if (!is(0x00411e70)) {
      const cap = is(0x00411e10) ? 0x00bee880 : is(0x00411e30) || is(0x00411e50) ? 0x00c175e8
        : is(0x00411df0) || is(0x0052f080) || is(0x00411dd0) ? 0x00bee878 : 0;
      if (cap !== 0 && lim() > K(cap)) { h('over:' + cap.toString(16)); wl(over(lim(), cap)); }
    }
    if (m.u8(u32(club() + 0xa3)) !== 1) { h('ddc7'); wl(lim() * K(0x00ab6d28)); }
    if (i16(X(esi, 0x10)) > 0x1c52) { h('dde2'); x = lim() * K(0x00adb5c8); }
    else {
      const v = i16(X(esi, 0x10));
      x = lim();
      if (v > 0x128e) { h('ddff'); x *= K(0x00adc648); }
    }
    // his status: a factor, and a cap (1 .. 3 only when he is far below the
    // club's level)
    const s = st();
    h('de13:' + s);
    if (s >= 1 && s <= 3) {
      const [f, cap, d] = [[0x00adb5c8, 0x00bee880, 0x4e2], [0x00adc648, 0x00bfdbc0, 0x5dc], [0x00adb5f8, 0x00bee878, 0x6d6]][s - 1];
      x *= K(f);
      wl(x);
      if (x > K(cap)) {
        const v = i16(X(esi, 0x10)) + d;
        r.esi = u32(v);
        if (v < i16(level())) { h('de5a:' + s); x = over(lim(), cap); } else { h('df9d:' + s); x = lim(); }
      }
    } else if (s === 4 || s === 5) {
      const [f, cap] = [[0x00afbe08, 0x00bee870], [0x00ab6d10, 0x00beda28]][s - 4];
      x *= K(f);
      if (x > K(cap)) { h('df3b:' + s); x = over(x, cap); }
    } else if (s === 6) {
      x *= K(0x00ab6d28);
      if (x > K(0x00c17468)) { h('df89'); x = (x - K(0x00c17468)) * K(0x00ab6eb0) + K(0x00c17468); }
    }
    const c = club();
    const nat = m.u32(u32(c + 0x9c));
    m.w8(u32(S + 0x10), m.u8(u32(c + 0xa3)));
    w(0xc, ftol(x));
    correct(R, S, r, t, c, nat, g(0x10), u32(S + 0xc), 0x00777320);
    return u32(ftol(i32(g(0xc)) * K(0x00ab5ec8)));
  });

  // The call of 00777320 / 00776b30 (thiscall on the finance object; the
  // limit's address, the club's vf 0x34, its nation, its level, a dword
  // whose low byte is the club's +0xa3; ret 0x14): the arguments are pushed
  // between the calls that make them (esp S before the first)
  function correct(R, S, r, t, club, nat, last, out, fn) {
    const m = R.m;
    const o = caller(R, S - 4, r);
    r.ebx = nat; r.esi = club;
    m.w32(u32(S - 4), last);
    const lv = o.A(0x00754570, club);
    m.w32(u32(S - 8), lv);
    m.w32(u32(S - 0xc), nat);
    o.esp = u32(S - 0xc);
    const x = o.X(club, 0x34);
    o.esp = S;
    return o.A(fn, t, out, x, nat, lv, last);
  }

  // ---- 0077e0d0 ------------------------------------------------------------

  const TPLAYER = 0x00d22cc8, TSTAFF = 0x00d22c50;   // the wage of each level

  // The frame: ebp = E-4; S = (E-4 & ~7) - 0x60 is esp in the body, edi,
  // esi, ebx saved at S, S+4, S+8. S+0xe his age (byte), S+0xf a flag, then
  // a level (byte), S+0x10 the limit, S+0x14 the player object, S+0x18 his
  // club, S+0x1c the nation, S+0x20 the person's base, S+0x24 his contract,
  // S+0x28 .. S+0x4c figures and dwords for the FPU, S+0x40 the level being
  // built (double), S+0x50 the competition or a dword / double, S+0x58 a
  // double. The status byte at E+0xc is written over.
  def(0x0077e0d0, 3, 'u32', (R, t, person, kind, status) => {
    const m = R.m, E = R.sp;
    t = u32(t); person = u32(person); kind = u32(kind);
    saveReg(R, u32(E - 4), 'ebp');
    const S = u32(((E - 4) & ~7) - 0x60);
    const K = a => f64(m, a);
    const w = (n, v) => m.w32(u32(S + n), v);
    const g = n => i32(m.u32(u32(S + n)));
    const wb = (n, v) => m.w8(u32(S + n), v);
    const gb = n => i8(m.u8(u32(S + n)));
    const wq = (n, v) => w64(m, S + n, v);
    const gq = n => f64(m, S + n);
    const f32t = n => m.u32(u32(t + n));
    saveReg(R, u32(S + 8), 'ebx');
    saveReg(R, u32(S + 4), 'esi');
    wq(0x58, K(0x00adb650));
    saveReg(R, S, 'edi');
    const r = regs(R, { ebp: u32(E - 4), edi: t });
    const { A, X } = caller(R, S, r);
    const club = () => f32t(8);
    const cd = n => m.u32(u32(club() + n));
    const cb = n => i8(m.u8(u32(club() + n)));
    const level = () => i16(A(0x00754570, club()));
    const al = v => (v & 0xff) !== 0;
    const isPlayer = () => al(A(0x00722520, null, kind));
    const isStaff = () => al(A(0x00722530, null, kind));
    const age = () => gb(0xe);
    const st = () => i8(m.u8(u32(E + 0xc)));
    const setSt = v => m.w8(u32(E + 0xc), v);

    r.eax = club();
    w(0x20, 0); w(0x24, 0); w(0x18, 0);
    wb(0xf, 0);
    if (club() === 0 || cb(0xa3) === 3 || cd(0x9c) === 0) { h('e112'); return 0; }

    const team = () => (cb(0x60) > 0 ? X(u32(club() + 0x58), 0x24, 0) : 0);
    r.ebx = person;
    let b = 0;
    if (person !== 0) b = r.esi = A(0x00722030, person);
    if (person !== 0) w(0x20, b);
    if (b !== 0) {
      w(0x14, A(0x00722050, vb(m, b, 4)));
      w(0x10, A(0x00722010, vb(m, b, 4)));
      const k = team();
      w(0x24, X(vb(m, b, 4), 0xe4, k));
    } else { h('e191'); w(0x14, 0); w(0x10, 0); }
    if (person !== 0) {
      wb(0xe, X(person, 0x28, 0));
      w(0x18, X(person, 0x98));
    }

    r.ebx = kind;
    if (isStaff()) {
      let x = r.esi = 0;
      if (g(0x18) !== 0) x = r.esi = A(0x004027f0, u32(g(0x18)));
      const lv = A(0x00754570, club());
      r.eax = club();
      wq(0x58, C(R, S - 0x14, r, 0x00764fd0, null, kind, x, club(), lv));
      const k = i8(A(0x00754400, club()));
      const f = { '-2': 0x00beda10, '-1': 0x00afbe08, 1: 0x00adc648, 2: 0x00adb570 }[k];
      h('e210:' + (f === undefined ? 'as-is' : k));
      if (f === undefined) return u32(ftol(gq(0x58)));
      const v = ftol(gq(0x58) * K(f));
      w(0x30, v);
      return u32(v);
    }

    w(0x1c, cd(0x9c));
    w(0x50, X(club(), 0x34));
    let esi = r.esi = team();
    let ebx = r.ebx = u32(g(0x14));
    if ((ebx !== 0 || g(0x10) === 0) && X(club(), 0x34) !== 0 && X(X(club(), 0x34), 8) === 0x28) {
      h('e324:' + st());
      return { 1: 0x9c4, 2: 0x8ca, 3: 0x7d0, 4: 0x6d6, 5: 0x5dc }[st()] || 0x2ee;
    }

    let kept = false;
    // his place in the team by its needs: the status byte put right
    if (al(A(0x00755950, club(), 0)) && esi !== 0 && ebx !== 0) {
      h('e3ab');
      const need = (k, tmp, to) => {
        const v = i32(A(0x00678810, esi, k, 0));
        w(tmp, v);
        w(to, ftol(v * K(0x00adb628)));
      };
      need(1, 0x30, 0x4c); need(2, 0x30, 0x34); need(3, 0x30, 0x40);
      need(4, 0x30, 0x38); need(5, 0x30, 0x30); need(6, 0x2c, 0x3c);
      // (the first team of another list, 00756af0: untested)
      const value = flags => {
        const x = A(0x0074f5b0, esi, 1) !== 0 ? A(0x0074f5b0, esi, 1) : A(0x00756af0, club(), 1);
        return i32(A(0x006861d0, u32(g(0x14)), 0, flags, esi, x, 0, 0, 0, 0, 0, 0, 0, 0, 0));
      };
      w(0x10, value(0x5c82));
      let v2 = value(0x5d02);
      w(0x28, v2);
      if (v2 <= g(0x10)) { h('e50f'); v2 = g(0x10); w(0x28, v2); }
      r.ebx = u32(v2);
      const v3 = value(0x1005d82);
      w(0x2c, v3);
      if (v3 <= v2) { h('e561'); w(0x2c, v2); }
      const o = u32(g(0x14));
      r.esi = o;
      const l1 = A(0x00752d70, club(), vb(m, o, 4));
      r.ebx = lo(r.ebx, l1);
      r.esi = vb(m, o, 4);
      const l2 = A(0x00752dd0, club(), r.esi);
      const d = i8(l1 - l2) * 20;
      const x1 = i32(g(0x10) + d), x2 = i32(g(0x28) + d), x3 = i32(g(0x2c) + d);
      r.esi = u32(x2); r.ebx = u32(x3);
      const top = Math.max(g(0x34), 0x3a98);
      if (x1 > top || x2 > top || x3 > top) { h('e6c1'); wb(0xf, 1); }
      else if (x2 < g(0x30) && age() < 0x14) { h('e603'); setSt(6); }
      else if (age() < 0x18 && x3 < g(0x38)) {
        h('e617');
        if (![6, 4, 5, 7].includes(st())) {
          if (age() > 0x17) { h('e644'); setSt(7); }                   // never: the age is below 0x18
          else if (x2 >= g(0x30)) { h('e64f'); setSt(5); }
          else if (x2 >= g(0x3c)) { h('e65b'); setSt(6); }
        }
      } else if (x1 < g(0x40)) {
        if (st() >= 1 && st() <= 3) {
          if (age() < 0x19 && x3 >= g(0x40)) { h('e683'); setSt(3); } else { h('e689'); setSt(4); }
        }
      } else if (x1 < g(0x34)) {
        if (st() === 2 || st() === 1 || (age() < 0x19 && x3 >= g(0x40))) { h('e6a9'); setSt(3); }  // untested
      } else if (x1 < g(0x4c) && st() === 1) { h('e6bb'); setSt(2); }  // untested
      if (u32(g(0x18)) === club() && gb(0xf) === 0) {
        if (age() < 0x12 || age() > 0x22) {
          if (st() === 2) { h('e6fa'); setSt(3); kept = true; }  // untested
          else if (st() === 1) { h('e704'); setSt(age() <= 0x22 ? 3 : 2); kept = true; }  // untested
        } else if (age() < 0x14 && st() === 1) { h('e6ed'); setSt(2); kept = true; }  // untested
      }
    }
    if (!kept && (st() < 1 || st() > 6)) {
      const young = person !== 0 && g(0x14) !== 0 && age() <= 0x16;
      h(young ? 'e732' : 'e738');
      setSt(young ? 6 : 4);
    }

    // the club's level, halved, with the competition's and the nation's
    const lv0 = level();
    const half = lv0 < 0 ? lv0 + 1 : lv0;
    const cp = u32(g(0x50));
    if (cp !== 0) {
      const n7 = i8(m.u8(u32(u32(g(0x1c)) + 0xa7))), c6 = m.u16(u32(cp + 0x60));
      const cx = (cp & ~0xffff) | c6;
      if (i16(c6) < n7 - 3) {
        h('e76b');
        esi = i32((half >> 1) + Math.imul((half & ~0xffff) | (n7 & 0xffff), 0x4b) + Math.imul(cx, 0xaf));
      } else {
        h('e784');
        esi = i32(Math.imul(i32(((esi & ~0xffff) | (n7 & 0xffff)) + cx), 0x7d) + (half >> 1));
      }
    } else { h('e795'); esi = half >> 1; }
    if (i32(f32t(4)) > 0x989680 && i16(esi) < 0x128e) { h('e7ac'); esi = 0x128e; }
    if (i16(esi) >= 0x5dc) w(0x30, i16(esi));
    else { h('e803'); w(0x30, 0x5dc); }
    const lvl = i16(esi);
    r.esi = u32(esi);

    // x: the level on the wage tables' scale (S+0x40)
    let x = g(0x30) * K(0x00beeb90);
    const put = v => { x = v; wq(0x40, v); };
    const add = a => put(x + K(a));
    const less = a => x < K(a);
    const TEN = 0x00adb7d8, FIFTEEN = 0x00ab5ed8, ONE = 0x00ab62b8, HALF = 0x00ab5ec8, Q1 = 0x00ab6c28, Q3 = 0x00ab6d28,
      X15 = 0x00ab6d30, TWO = 0x00ab5ec0, X125 = 0x00adb5c8, X175 = 0x00bee868, X25 = 0x00adb650, EIGHTH = 0x00be8f98;
    const cls = i8(m.u8(u32(cd(0x9c) + 0x114)));
    ebx = r.ebx = u32(cls);
    w(0x4c, cls);
    wq(0x40, x);
    const gate = () => i32(cd(0xa8));                                  // the club's average crowd
    h('e7e5:' + (cls === 0 || cls === 2 || cls === 3 ? cls : 'else'));
    if (cls === 0) {
      if (x > K(TEN) && gate() < 0x3a98) { h('e894'); add(X15); }
      else if (x > K(FIFTEEN) && gate() < 0x61a8) { h('e8b9'); add(X175); }
      else { h('e8c5'); add(TWO); }
    } else if (cls === 2) { if (less(TEN)) { h('e856'); add(ONE); } else if (less(FIFTEEN)) { h('e86f'); add(Q3); } }
    else if (cls === 3) { if (less(TEN)) { h('e81a'); add(Q3); } else if (less(FIFTEEN)) { h('e83a'); add(HALF); } }
    else add(ONE);

    const rich = i8(A(0x00754400, club()));
    wb(0xf, rich);
    w(0x2c, rich);
    w(0x30, rich + 2);
    h('e8f3:' + rich);
    if (rich === 2) { if (less(FIFTEEN) || gate() > 0x88b8) { h('e92a'); add(TWO); } else { h('e91a'); add(X15); } }
    else if (rich === 1) { if (less(FIFTEEN)) { h('e94f'); add(X15); } else { h('e95b'); add(ONE); } }
    else if (rich === 0) { if (less(FIFTEEN)) { h('e978'); add(HALF); } }
    else if (rich === -1) put(x * K(0x00afbe08));
    else if (rich === -2) put(x * K(0x00beda10));

    // too much for the crowd: the higher the wage at this level, the more off
    let y = K(HALF) + x;
    wq(0x50, y);
    y = y < K(0x00ab5ee0) ? K(0x00ab5ee0) : y > K(0x00bea578) ? K(0x00bea578) : y;
    const wage = i32(m.u32(u32(TPLAYER + 4 * i8(ftol(y)))));
    const above = () => lvl > i16(Math.imul(i8(m.u8(u32(u32(g(0x1c)) + 0xa7))), 0x1f4));
    if (wage > 0xfde8) { h('e9f6'); put(x - (K(0x00ab6e90) - gate() * K(0x00bede48))); }
    else if (wage > 0x9c40) { h('ea17'); put(x - (K(0x00c17548) - gate() * K(0x00bf66c0))); }
    else if (wage > 0x4e20) {
      h('ea38');
      if (above()) { h('ea4f'); x += K(ONE); }
      put(x - (K(0x00bfc7a8) - gate() * K(0x00bede48)));
    } else if (wage > 0x1f40) {
      if (lvl > 0x128e && above()) { h('ea91'); put(gq(0x50)); }
      if (cls === 0) {
        const c = gate();
        w(0x50, c);
        if (c < 0x4e20) { h('eab3'); put(x - (K(TWO) - c * K(0x00bede48))); }
      }
    }

    const nat = cd(0x9c);
    if (nat !== 0) {
      const k = i8(m.u8(u32(nat + 0xa4)));
      if (k === 2) { if (x > K(FIFTEEN)) { h('eb1c:2'); put(x - K(HALF)); } else { h('eb24'); put(x - K(Q1)); } }
      else if (k === 3) { if (x > K(FIFTEEN)) { h('eb07'); put(x - K(ONE)); } else { h('eb1c:3'); put(x - K(HALF)); } }
      else if (less(TEN)) { h('eaf2'); add(Q1); }
    }

    const type = cb(0xa3);
    if (type === 2) {
      if (isPlayer()) {
        if (x > K(TEN)) { h('ec2d'); put(x - K(ONE)); } else { h('ec35'); put(x - K(HALF)); }
        if (x > K(FIFTEEN)) { h('ec4c'); put(K(FIFTEEN)); }
        else if (less(0x00ab6eb8)) { h('ec6e'); put(K(0x00ab6eb8)); }
      } else if (less(0x00ab6eb8)) { h('ec8e'); put(K(0x00ab6eb8)); }
    } else if (type === 3) {                                           // never: 0 at the entry
      h('ebe0');
      put(x - K(0x00adb608));
      if (x > K(0x00ab6eb8)) put(K(0x00ab6eb8));
    } else if (less(0x00c17628)) { h('eb52'); put(K(0x00c17628)); }
    else if (less(FIFTEEN)) { h('ebd4'); add(Q1); }

    r.ebx = kind;
    if (isPlayer()) {
      if (st() === 1 && A(0x00755b40, club()) !== 0 && i16(m.u16(u32(A(0x00755b40, club()) + 0x60))) > 0xa &&
        level() < 0x1c52) { h('ebb1'); add(ONE); }
    } else if (isStaff()) {                                            // never: the staff left at e1c7
      h('ecb1');
      const k = kind & 0xfe;
      if (k === 0xe || k === 0xc) add(less(TEN) ? HALF : Q1);
      else if (k === 0x14) add(less(TEN) ? ONE : Q3);
      else if (k === 2) add(less(TEN) ? X15 : ONE);
    }

    // his status in the contract he has: q the worth of it
    const con = u32(g(0x24));
    if (con !== 0) {
      const k = i8(X(con, 0x20));
      h('ed44:' + k);
      const c = { 1: 0x00ab5ee0, 2: HALF, 3: ONE, 4: X15, 5: X15 }[k];
      if (c !== undefined) wq(0x58, K(c));
    }
    const mood = i8(X(t, 0xcc));
    h('ed86:' + mood);
    const q = gq(0x58);
    const least = a => put(x - (q < K(a) ? q : K(a)));
    const most = a => put(x - (q > K(a) ? q : K(a)));
    const twelve = a => { if (x > K(0x00bfdde0)) { h('edd3'); most(a); } else { h('eed9'); least(a); } };
    if (mood === 2) {
      if (isPlayer()) {
        const k = g(0x30);
        h('edab:' + k);
        if (k === 4) twelve(Q1);
        else if (k === 3) twelve(HALF);
        else if (k === 2) twelve(Q3);
        else if (k === 1) put(x - (q + K(ONE) + (q + K(ONE))));
        else if (k === 0) put(x - (q * K(0x00adb608) + K(X25)));
      }
    } else if (mood === 1) {
      if (isPlayer()) {
        const k = g(0x30);
        h('eec6:' + k);
        if (k === 3) least(Q1);
        else if (k === 2) least(HALF);
        else if (k === 1) put(x - (q + K(ONE)));
        else if (k === 0) put(x - (q + K(ONE) + (q + K(ONE))));
      }
    } else if (mood === 0) {
      if (isPlayer()) {
        const k = gb(0xf);
        h('ef41:' + k);
        if (k === -2) least(Q3);
        else if (k === -1) least(HALF);
        else if (k === 0) least(Q1);
      }
    } else if (mood === -1 || mood === -2) {
      const k = g(0x2c), lt = less(FIFTEEN);
      h((mood === -1 ? 'efc3:' : 'f02b:') + (k === 1 || k === 2 ? k : 'else') + (lt ? '<' : ''));
      if (k === 1) add(mood === -1 ? (lt ? HALF : Q1) : (lt ? ONE : HALF));
      else if (k === 2) add(mood === -1 ? (lt ? ONE : HALF) : (lt ? X15 : Q3));
      else if (lt) add(Q1);
    }

    // the balance and two years' figures against the wage budget
    const bud = i32(f32t(0x6c));
    r.esi = u32(bud);
    if (bud !== 0 && x < K(0x00ab5ed0)) {
      const bal = i32(f32t(4));
      if (Math.imul(bud, 0x9c) < bal) { h('f0ae'); add(less(TEN) ? TWO : less(FIFTEEN) ? X15 : ONE); }
      else if (Math.imul(bud, 0x68) < bal) { h('f0e1'); add(less(FIFTEEN) ? ONE : HALF); }
      else if (Math.imul(bud, 0x34) < bal) { h('f0ff'); add(less(FIFTEEN) ? HALF : Q1); }
      if (bal > 0) {
        const year = n => { r.ebx = u32(t + n); return i32(A(0x005e1ef0, u32(t + n))); };
        if (year(0x190) > Math.imul(bud, 0x1a)) { h('f13e'); add(less(FIFTEEN) ? ONE : HALF); }
        else if (year(0x190) > Math.imul(bud, 10)) { h('f16b'); add(less(FIFTEEN) ? HALF : Q1); }
        else if (year(0x190) > 0) { h('f193'); add(less(FIFTEEN) ? Q1 : EIGHTH); }
        if (year(0x13c) > Math.imul(bud, 0x19)) { h('f1d0'); add(less(FIFTEEN) ? HALF : Q1); }
        else if (year(0x13c) > Math.imul(bud, 10)) { h('f201'); add(less(FIFTEEN) ? Q1 : EIGHTH); }
      }
    }

    // some nations (x is no longer stored from here, but for f564)
    if (cd(0x9c) !== 0) {
      const id = () => X(cd(0x9c), 8);
      const up = a => { x += K(a); };
      if (id() === 0x671) {
        h('f247');
        up(HALF);
        const c = gate();
        if (c > 0x7ef4) { h('f261'); up(less(FIFTEEN) ? X25 : X125); }
        else if (c > 0x61a8) { h('f284'); up(less(FIFTEEN) ? TWO : ONE); }
        else if (c > 0x445c) { h('f2ab'); up(less(FIFTEEN) ? HALF : Q1); }
      } else if (id() === 0x87 || id() === 0x81) {
        if (cb(0xa3) === 1) {
          h('f55e');
          add(0x00c17620);
          if (level() > 0x186a) { h('f573'); up(0x00bee8e8); }
          else if (level() > 0x1676) { h('f58d'); up(0x00adb808); }
          else if (level() > 0x1482) { h('f5a7'); up(X175); }
          else if (level() > 0x128e) { h('f5c5'); up(X125); }
          else { h('f5cd'); up(Q3); }
          if (less(0x00bfdde0)) { h('f5e0'); up(0x00adb608); }
          else if (less(FIFTEEN)) { h('f5f5'); up(X25); }
          else if (less(0x00beda48)) { h('f60a'); up(TWO); }
          else if (less(0x00ab5ed0)) { h('f61f'); up(X175); }
          else if (less(0x00c17558)) { h('f634'); up(X125); }
        } else { h('f63c'); if (less(FIFTEEN)) up(HALF); }
      } else if (id() === 0x319) {
        const c = gate();
        h('f30e');
        if (c > 0xc350) up(X125);
        else if (c > 0x88b8) up(Q3);
      } else if (id() === 0x2fd || id() === 0x31c || id() === 0x314 || id() === 0x308) h('f651');
      else if (id() === 0x2f9) { h('f3c0'); up(Q3); }
      else if (id() === 0x2f5) { h('f3e4'); up(cb(0xa3) === 1 ? ONE : HALF); }
      else if (id() === 0x6e) {
        h('f416');
        if (cb(0xa3) === 1) { if (less(TEN)) up(ONE); else if (less(FIFTEEN)) up(Q3); }
      } else if (id() === 0x2d) {
        h('f471');
        if (cb(0xa3) === 1) { if (less(TEN)) up(TWO); else if (less(FIFTEEN)) up(X15); }
      } else if (id() === 0x300) {
        h('f4d2');
        if (cb(0xa3) === 1) { if (less(0x00bfdde0)) up(X125); else if (less(FIFTEEN)) up(ONE); }
      } else { h('f516'); if (less(TEN)) up(HALF); else if (less(FIFTEEN)) up(Q1); }
    }

    // the wage of that level, between two whole ones
    const n = ftol(K(TEN) * x);
    const i0 = div(n, 10), rem = n - i0 * 10;
    w(0x1c, i0);
    w(0x50, i0 + 1);
    r.esi = u32(rem);
    const clamp = (v, a, b2) => (v < K(a) ? K(a) : v > K(b2) ? K(b2) : v);
    w(0x1c, ftol(clamp(i0, 0x00ab5ee0, 0x00c0a140)));
    const i1 = ftol(clamp(i32(i0 + 1), ONE, 0x00c17618));
    r.ebx = u32(i1);
    wb(0xf, ftol(clamp(x, 0x00ab5ee0, 0x00bea578)));
    const T = (a, i) => i32(m.u32(u32(a + 4 * i)));
    const both = isPlayer() && isStaff();
    if (both) { h('f73a'); w(0x10, ftol(T(TSTAFF, gb(0xf)) * K(Q1) + T(TPLAYER, gb(0xf)) * K(Q3))); }   // never: the same
    else if (isPlayer()) {
      h('f777');
      w(0x10, div(i32(Math.imul(10 - rem, T(TPLAYER, g(0x1c))) + Math.imul(T(TPLAYER, i1), rem)), 10));
    } else if (isStaff()) { h('f7b9'); w(0x10, T(TSTAFF, gb(0xf))); }  // never

    // the manager, and who the club likes
    const mgr = cd(0xb4);
    if (mgr !== 0) {
      const o = r.esi = A(0x00722010, vb(m, mgr, 4));
      if (o !== 0) {
        h('f7ef');
        let v = i8(X(vb(m, o, 4), 0x164));
        w(0x50, v);
        wq(0x58, v);
        v = i8(X(o, 0x4c));
        w(0x50, v);
        wq(0x58, v + gq(0x58));
        v = i8(X(o, 0x24));
        w(0x50, v);
        w(0x10, ftol(((gq(0x58) - v) * K(0x00b054f0) + K(ONE)) * g(0x10)));
      } else h('f7eb:none');  // untested
    } else h('f7d4:none');
    if (g(0x20) !== 0) {
      const o = r.esi = u32(g(0x20));
      let v = i8(A(0x00752d70, club(), vb(m, o, 4)));
      if (v !== 0) h('f876');
      w(0x50, v);
      w(0x10, ftol((v * K(0x00beeb90) + K(ONE)) * g(0x10)));
      v = i8(A(0x00752dd0, club(), vb(m, o, 4)));
      if (v !== 0) h('f8ad');  // untested
      w(0x50, v);
      w(0x10, ftol((K(ONE) - v * K(0x00beeb90)) * g(0x10)));
    }
    const pl = isPlayer();
    const c0 = club(), n0 = m.u32(u32(c0 + 0x9c));
    wb(0x50, m.u8(u32(c0 + 0xa3)));
    if (!pl) h('f918');
    correct(R, S, r, t, c0, n0, u32(g(0x50)), u32(S + 0x10), pl ? 0x00777320 : 0x00776b30);

    const budget = () => i32(f32t(0x6c));
    if (g(0x4c) === 0) {
      const v = budget();
      w(0x14, v);
      if (v > 0x7d00) {
        const c = ftol(v * K(0x00adb5f0));
        if (g(0x10) > c) { h('f964'); w(0x10, c); } else h('f962');
      } else if (v !== 0 && g(0x10) > 0xc80) { h('f978'); w(0x10, 0xc80); }
    }
    if (st() === 1) {
      const v = div(budget(), 50);
      if (g(0x10) < v) { h('f9a5'); w(0x10, v); }
    }
    esi = g(0x10);
    r.esi = u32(esi);
    if (al(X(t, 0xe8))) {
      h('f9b9');
      let v;
      if (club() !== 0) {
        if (level() < 0xcb2) { h('f9cb'); w(0x10, ftol(g(0x10) * K(X125))); }
        const l = level();
        v = g(0x10) * K(l < 0x1482 ? 0x00bfdcb8 : 0x00adc648);
      } else v = g(0x10) * K(0x00adc648);                              // never
      esi = ftol(v);
      r.esi = u32(esi);
      w(0x10, esi);
    }

    r.ebx = kind;
    let factor = 0x00adb5f0;
    if (isPlayer()) {
      // the status: k a factor; above each step only a part
      wq(0x58, K(ONE));
      let k;
      if (i32(budget() - i32(f32t(0x74))) > 0xf4240) { h('fa3a'); k = K(TWO); }
      else if ((A(0x00754400, club()) & 0xff) === 2) { h('fa4e'); k = K(X15); }
      else k = gq(0x58);
      const s = st();
      w(0x4c, s);
      h('fa6c:' + s);
      const v = g(0x10);
      const rest = (from, f, base) => { w(0x50, esi - from); return ftol((esi - from) * k * K(f) + K(base)); };
      if (s === 1) {
        if (esi < 0x3e8) { h('fa7b'); esi = ftol(v * k * K(X125)); }
        else if (esi < 0x2710) { h('fa9b'); esi = 0x4e2 - ftol((v - K(0x00adb5e8)) * k * K(0x00c17610)); }
        else if (esi < 0x11170) { h('fac6'); esi = ftol((v - K(0x00bede38)) * k) + 0x2b8e; }
        else { h('fae4'); esi = rest(0x11170, 0x00adb628, 0x00c17608); }
      } else if (s === 2) {
        if (esi < 0x2710) { h('fb14'); esi = ftol(v * k * K(0x00bee8d0)); }
        else if (esi < 0xd6d8) { h('fb34'); esi = 0x251c - ftol((v - K(0x00bede38)) * k * K(0x00c17600)); }
        else { h('fb57'); esi = rest(0xd6d8, Q1, 0x00c175f8); }
      } else if (s === 3) {
        if (esi < 0x9c40) { h('fb87'); esi = ftol(v * k * K(Q3)); }
        else { h('fb9f'); esi = rest(0x9c40, Q1, 0x00bd76c8); }
      } else if (s === 4) {
        if (esi < 0x3e8) { h('fbd3'); esi = ftol(v * k * K(0x00adb628)); }
        else { h('fbdd'); esi = ftol((v - K(0x00adb5e8)) * k * K(Q1) + K(0x00c174d8)); }
        w(0x10, esi);
        if (esi > 0x2710) { h('fc08'); esi = ftol((esi - K(0x00bede38)) * k * K(Q1) + K(0x00bede38)); }
      } else if (s === 5) {
        if (esi > 0x96) { h('fc34'); esi = rest(0x96, Q1, 0x00adb7e8); }
        if (esi > 0x1388) { h('fc67'); esi = rest(0x1388, Q1, 0x00beda28); }
      } else if (s === 6) {
        if (esi > 0x64) { h('fc91'); esi = rest(0x64, 0x00ab6eb0, 0x00adb7d0); }
        if (esi > 0x1f4) { h('fcbd'); esi = rest(0x1f4, 0x00adb5f0, 0x00adb6e8); }
      } else esi = 0x32;                                               // never: 1 .. 6 from e73c on
      w(0x10, esi);
      r.esi = u32(esi);

      // up to the wage he has here now, when he is of the first two kinds
      const o = r.ebx = u32(g(0x20));
      const here = () => o !== 0 && X(vb(m, o, 4), 0x90) !== 0 && A(0x0074d2e0, X(vb(m, o, 4), 0x90)) === club();
      if (here() && con !== 0 && age() < 0x20) {
        r.ebx = con;
        if ((X(con, 0x20) & 0xff) === 1 || (X(con, 0x20) & 0xff) === 2) {
          const now = i32(m.u32(u32(con + 0x10)));
          if (esi < now) {
            if (esi < 0xc80) { h('fd75'); esi = ftol(g(0x10) * K(X15)); }
            else if (esi < 0x2710) { h('fd90'); const d = esi - 0xc80; w(0x50, d); esi = 0x12c0 - ftol(d * K(0x00beddc0)); }
            else { h('fdb0'); const d = esi - 0x2710; w(0x50, d); esi = 0x33f4 - ftol(d * K(0x00c17578)); }
            if (esi > now) { h('fdd4'); esi = now; }
          } else h('fd6b');
        }
      }
      if (g(0x4c) !== 1) factor = g(0x4c) === 2 ? 0x00c175f0 : 0x00adb5e0;
    } else if (isStaff()) {                                            // never
      h('fe32');
      const is = a => al(A(a, null, kind));
      let f = 0;
      if (!is(0x00722620)) f = is(0x00722600) ? X125 : is(0x007225c0) ? X175 : is(0x00722650) || is(0x00722640) ? HALF : 0;
      if (f !== 0) esi = ftol(g(0x10) * K(f));
    } else { h('fe2c'); return u32(esi); }
    const v = budget();
    w(0x14, v);
    if (v > 0x1388) {
      const c = ftol(v * K(factor));
      if (esi > c) { h('febe'); esi = c; }
    }
    return u32(esi);
  });

  const API = { PORTS: P, SPEC, HIT };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.CMGameDayWag = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
