// W2-SHN: what the shortlist rebuild 0069de10 and the shortlist handler
// 006a3450 call next, ported from cm0304.exe 4.1.5 by its disassembly
// (docs/game-day.md, W2-SHN).
//
//   0067a890  moves a person inside a club to the group of a kind of
//             contract (thiscall; person, club, group; ret 0xc)
//   006772e0  the move itself, 00752ef0, 00753a20, 00753920, 007539a0
//   00755b70  the club's first group of certain kinds
//   0067d2e0  the clubs' lists of targets whose day has come
//   00685e10  what a club would pay for a person
//   00685080  the values and prices of a seventh of the clubs' players
//
// Conventions as in game-day-sco.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's
// esp for the call (`at` / `vat`) with the callee-saved registers the
// original holds then (R.regs); eax is followed in full. x87 runs at
// 53-bit precision (JS doubles); _ftol (00a40030) is inline. Branches the
// recorded calls do not take are marked "untested" (h(...) labels: the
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
  const lo16 = (r, w) => u32((r & ~0xffff) | (w & 0xffff));

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  const C = (R, sp, regs, addr, ecx, ...args) => withRegs(R, regs, () => at(R, u32(sp), addr, ecx, ...args));
  const V = (R, sp, regs, obj, slot, ...args) => withRegs(R, regs, () => vat(R, u32(sp), u32(obj), slot, ...args));
  // the virtual base of x at the k-th entry of its table: x + 4 + [[x+4] + k]
  const vb = (m, x, k = 4) => u32(x + 4 + m.u32(u32(m.u32(u32(x + 4)) + k)));

  const TODAY = 0x00d54f9c;             // the date's words: day, year
  const TEB = 0x0efe0000;
  const REG = 0x009824d0;               // an object registered under a key byte
  const DATE_VT = 0x00ab53bc;

  // the branches taken (labels; read by src/test/game-day-shn.test.js)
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
  // _ftol (00a40030): toward zero, the low dword of the 64-bit integer
  // (out of range or NaN: the integer indefinite, low dword 0)
  function ftol(x) {
    if (!Number.isFinite(x) || Math.abs(x) >= 9223372036854775808) return 0;
    const t = Math.trunc(x);
    if (Math.abs(t) < 2147483648) return u32(t);
    return Number(BigInt.asUintN(32, BigInt(t)));
  }

  const eaxIn = R => (R.regs && R.regs.eax !== undefined && R.regs.eax !== null ? u32(R.regs.eax) : 0);
  const regIn = (R, r) => (R.regs ? R.regs[r] : undefined);

  // the SEH frame: -1 at E-4, the handler at E-8, the old head at E-0xc
  function seh(R, E, handler) {
    const m = R.m;
    m.w32(u32(E - 4), 0xffffffff);
    m.w32(u32(E - 8), handler);
    if (!m.segments.some(g => g.base === TEB)) return () => {};
    m.w32(u32(E - 0xc), m.u32(TEB));
    m.w32(TEB, u32(E - 0xc));
    return () => m.w32(TEB, m.u32(u32(E - 0xc)));
  }

  // ---- 0067a890 and its callees --------------------------------------------

  // 00755b70 (thiscall on a club): its first group (list +0x58, count byte
  // +0x60) of the kinds (+0x20) 9..0xd, 0x11, 0x12, or 0. As 00755c40 in
  // game-day-slr.js: the index byte is kept at E-4, the whole dword is
  // passed; esi at E-8, ebx at E-0xc.
  def(0x00755b70, 0, 'u32', (R, c) => {
    const m = R.m, E = R.sp;
    c = u32(c);
    const ebx0 = regIn(R, 'ebx');
    m.w32(u32(E - 4), c);
    saveReg(R, u32(E - 8), 'esi');
    const n = m.u8(u32(c + 0x60));
    if (n === 0) { h('5b70:none'); return 0; }                     // untested
    saveReg(R, u32(E - 0xc), 'ebx');
    let bl = 0;
    m.w8(u32(E - 4), 0);
    if (i8(n) <= 0) { h('5b89'); return 0; }                       // untested
    const ebx = () => (ebx0 !== undefined && ebx0 !== null ? lo(ebx0, bl) : undefined);
    for (;;) {
      const it = u32(V(R, E - 0x14, { esi: c, ebx: ebx() }, u32(c + 0x58), 0x24, m.u32(u32(E - 4))));
      if (it !== 0) {
        const k = m.u32(u32(it + 0x20));
        if ((k >= 9 && k <= 0xd) || k === 0x11 || k === 0x12) { h('5bd6'); return it; }
      } else h('5b9f');                                            // untested
      bl = (bl + 1) & 0xff;
      m.w8(u32(E - 4), bl);
      if (!(i8(bl) < i8(m.u8(u32(c + 0x60))))) { h('5bd4'); return 0; } // untested
    }
  });

  // 00752ef0 (thiscall on a club; a person, a flag; ret 8): the group of
  // the club holding the person. With the flag, first the group the person
  // names: vf 0x90 of its base for a club with byte +0x10 0, vf 0x84 for
  // 1, when its +0x1c is the club. Else a search: the groups (list +0x58),
  // each one's list +0x5c (count word +0x64). ecx pushed at E-4, ebp, edi,
  // ebx, esi saved at E-8..E-0x14; the group index is the low byte of the
  // flag's slot E+8.
  def(0x00752ef0, 2, 'u32', (R, t, p, flag) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p);
    m.w32(u32(E - 4), t);
    saveReg(R, u32(E - 8), 'ebp');
    saveReg(R, u32(E - 0xc), 'edi');
    if (p === 0) { h('2f01'); return 0; }                          // untested
    const rg = { ebp: p, edi: t };
    if ((flag & 0xff) !== 0) {
      for (const [b, slot] of [[0, 0x90], [1, 0x84]]) {
        if (m.u8(u32(t + 0x10)) !== b) continue;
        const x = u32(V(R, E - 0x10, rg, vb(m, p), slot));
        if (x === 0) { h('2ef0:none-' + b); continue; }
        const y = u32(V(R, E - 0x10, rg, vb(m, p), slot));
        if (m.u32(u32(y + 0x1c)) !== t) { h('2ef0:other-' + b); continue; }
        h('2ef0:named-' + b);
        return u32(V(R, E - 0x10, rg, vb(m, p), slot));
      }
    }
    let cl = 0;
    saveReg(R, u32(E - 0x10), 'ebx');
    saveReg(R, u32(E - 0x14), 'esi');
    m.w8(u32(E + 8), 0);
    if (i8(m.u8(u32(t + 0x60))) <= 0) { h('2fc5'); return 0; }     // untested
    let ebx = regIn(R, 'ebx'), esi = regIn(R, 'esi');
    for (;;) {
      const g = ebx = u32(V(R, E - 0x1c, { ebp: p, edi: t, ebx, esi }, u32(t + 0x58), 0x24, m.u32(u32(E + 8))));
      esi = 0;
      if (m.i16(u32(g + 0x64)) > 0) {
        const l = u32(g + 0x5c);
        for (;;) {
          if (u32(V(R, E - 0x1c, { ebp: p, edi: l, ebx: g, esi }, l, 0x24, esi)) === p) { h('3022'); return g; }
          esi++;
          if (!(i16(esi) < m.i16(u32(g + 0x64)))) break;
        }
      } else h('2fe5');                                            // untested
      cl = (m.u8(u32(E + 8)) + 1) & 0xff;
      m.w8(u32(E + 8), cl);
      if (!(i8(cl) < i8(m.u8(u32(t + 0x60))))) { h('3018'); return 0; } // untested
    }
  });

  // 00753920 / 007539a0 (thiscall on a list; a value; ret 4): takes the
  // first entry equal to the value out of the list (its vf 0x10(i, 0, 1));
  // al 1 when there was one. The search goes through the comparer built at
  // E-8 (its table, then the value's address); ebx, esi, edi at
  // E-0xc..E-0x14. The two differ in the count's width.
  for (const [addr, table, wide] of [[0x00753920, 0x00afc6a4, true], [0x007539a0, 0x00c11f48, false]]) {
    const n = addr.toString(16).slice(-4);
    def(addr, 1, 'u32', (R, t) => {
      const m = R.m, E = R.sp;
      t = u32(t);
      saveReg(R, u32(E - 0xc), 'ebx');
      saveReg(R, u32(E - 0x10), 'esi');
      saveReg(R, u32(E - 0x14), 'edi');
      m.w32(u32(E - 4), u32(E + 4));
      let eax = m.u32(u32(t + 4));
      m.w32(u32(E - 8), table);
      if (eax === 0) { h(n + ':empty'); return 0; }
      const last = (wide ? m.i16(u32(t + 8)) : i8(m.u8(u32(t + 8)))) - 1;
      if (last < 0) { h(n + ':no-entries'); return lo(eax, 0); }
      for (let i = 0; i <= last; i++) {
        eax = u32(V(R, E - 0x1c, { ebx: u32(last), esi: i, edi: t }, u32(E - 8), 0, u32(m.u32(u32(t + 4)) + 4 * i)));
        if ((eax & 0xff) !== 0) {
          h(n + ':found');
          return lo(V(R, E - 0x24, { ebx: u32(last), esi: i, edi: t }, t, 0x10, i, 0, 1), 1);
        }
      }
      h(n + ':not-found');
      return lo(eax, 0);
    });
  }

  // 00753a20 (thiscall on a club; a person, a kind; ret 8): moves the
  // person from its group to the club's group of the kind (00752b10), and
  // its contract from the one group's list to the other's: +0x6c for a
  // position (vf 0x9c / 0x88 of its base) of 00722620 or 00722600, +0x50
  // for 00722650. ebx, ebp, esi, edi at E-4..E-0x10.
  def(0x00753a20, 2, 'u32', (R, t, p, kind) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p); kind = u32(kind);
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'ebp');
    saveReg(R, u32(E - 0xc), 'esi');
    saveReg(R, u32(E - 0x10), 'edi');
    let ebx = t, ebp = kind, edi = 0, eax = eaxIn(R);
    const rg = () => ({ ebx, ebp, esi: p, edi, eax });
    if (p !== 0) {
      edi = eax = u32(C(R, E - 0x14, rg(), 0x007220b0, vb(m, p)));
      if (edi !== 0 && kind !== 0) {
        eax = u32(V(R, E - 0x14, rg(), t, 0x18));
        if ((eax & 0xff) !== 0) {
          eax = u32(V(R, E - 0x14, rg(), vb(m, edi), 0x9c));
          eax = u32(C(R, E - 0x18, rg(), 0x007225c0, null, eax));
          if ((eax & 0xff) !== 0) { h('3a77'); return eax; }       // untested
        }
        eax = u32(V(R, E - 0x14, rg(), t, 0x18));
        if ((eax & 0xff) === 0) {
          eax = u32(V(R, E - 0x14, rg(), vb(m, edi), 0x88));
          eax = u32(C(R, E - 0x18, rg(), 0x007225c0, null, eax));
          if ((eax & 0xff) !== 0) { h('3aa7'); return eax; }       // untested
        }
      }
    }
    const to = eax = u32(C(R, E - 0x18, rg(), 0x00752b10, t, kind));
    ebp = to;
    const from = eax = u32(C(R, E - 0x1c, rg(), 0x00752ef0, t, p, 1));
    m.w32(u32(E + 4), from);
    if (from === to) { h('3ac7'); return eax; }
    if (from === 0) { h('3acf'); return eax; }                     // untested
    eax = u32(C(R, E - 0x18, rg(), 0x00753920, u32(from + 0x5c), p));
    if ((eax & 0xff) === 0) { h('3ae0'); return eax; }             // untested
    eax = u32(V(R, E - 0x18, rg(), u32(to + 0x5c), 4, p));
    const own = m.u8(u32(t + 0x10)) === 0;
    eax = u32(V(R, E - 0x14, rg(), vb(m, p), own ? 0x90 : 0x84));
    ebx = m.u32(u32(E + 4));
    if (eax === ebx) {
      h(own ? '3b13' : '3b79');
      eax = u32(V(R, E - 0x18, rg(), vb(m, p), own ? 0x1e4 : 0x1dc, to));
    }
    if (edi === 0) { h(own ? '3b2a' : '3b90'); return eax; }
    eax = u32(C(R, E - 0x14, rg(), 0x007ce5c0, vb(m, edi)));
    if (eax === 0) { h(own ? '3b41' : '3ba7'); return eax; }
    eax = u32(V(R, E - 0x14, rg(), vb(m, p), own ? 0x9c : 0x88));
    m.w8(u32(E + 4), eax);
    eax = u32(C(R, E - 0x14, rg(), 0x007ce5c0, vb(m, edi)));
    const pos = p = m.u32(u32(E + 4));
    const is = f => { eax = u32(C(R, E - 0x18, rg(), f, null, pos)); return (eax & 0xff) !== 0; };
    if (is(0x00722620) || is(0x00722600)) {
      h('3c1d');                                                   // untested
      eax = u32(C(R, E - 0x18, rg(), 0x007539a0, u32(ebx + 0x6c), edi));
      if ((eax & 0xff) === 0) { h('3c28'); return eax; }           // untested
      return u32(V(R, E - 0x18, rg(), u32(to + 0x6c), 4, edi));
    }
    if (!is(0x00722650)) { h('3bfd'); return eax; }                // untested
    h('3bff');                                                     // untested
    eax = u32(C(R, E - 0x18, rg(), 0x007539a0, u32(ebx + 0x50), edi));
    if ((eax & 0xff) === 0) { h('3c0a'); return eax; }             // untested
    return u32(V(R, E - 0x18, rg(), u32(to + 0x50), 4, edi));
  });

  // 006772e0 (thiscall; a club, a person, a kind; ret 0xc): 00753a20 for a
  // person with a group in the club and a kind the club has; around it,
  // for a person whose own club it is (vf 0x90 of its base, 0074d2e0) or
  // who has none, when either group's vf 0x18 is set, the season's history
  // entry (007cda50, 007cce40 on the object of 007caf70). The flag byte at
  // E-5, that object at E-4; edi, esi, ebp, ebx at E-0xc..E-0x18.
  def(0x006772e0, 3, 'u32', (R, t, club, p, kind) => {
    const m = R.m, E = R.sp;
    club = u32(club); p = u32(p); kind = u32(kind);
    saveReg(R, u32(E - 0xc), 'edi');
    m.w8(u32(E - 5), 1);
    let eax = u32(C(R, E - 0x10, {}, 0x007caf70, u32(t)));
    m.w32(u32(E - 4), eax);
    if (club === 0) { h('72f8'); return eax; }                     // untested
    saveReg(R, u32(E - 0x10), 'esi');
    let ebp = regIn(R, 'ebp'), ebx = regIn(R, 'ebx');
    const rg = () => ({ edi: club, esi: p, ebp, ebx, eax });
    eax = u32(V(R, E - 0x14, rg(), vb(m, p), 0x90));
    if (eax !== 0) {
      eax = u32(V(R, E - 0x14, rg(), vb(m, p), 0x90));
      eax = u32(C(R, E - 0x14, rg(), 0x0074d2e0, eax));
      if (eax !== club) { h('733a'); m.w8(u32(E - 5), 0); }
    } else h('7319');                                              // untested
    saveReg(R, u32(E - 0x14), 'ebp');
    ebp = eax = u32(C(R, E - 0x20, rg(), 0x00752ef0, club, p, 1));
    if (ebp === 0) { h('734e'); return eax; }                      // untested
    saveReg(R, u32(E - 0x18), 'ebx');
    ebx = eax = u32(C(R, E - 0x20, rg(), 0x00752b10, club, kind));
    if (ebx === 0) { h('7365'); return eax; }                      // untested
    // either group's vf 0x18
    const either = () => {
      eax = u32(V(R, E - 0x1c, rg(), ebp, 0x18));
      if ((eax & 0xff) !== 0) return true;
      eax = u32(V(R, E - 0x1c, rg(), ebx, 0x18));
      return (eax & 0xff) !== 0;
    };
    eax = lo(eax, m.u8(u32(E - 5)));
    if ((eax & 0xff) !== 0 && either()) {
      h('738a');                                                   // untested
      eax = u32(C(R, E - 0x3c, rg(), 0x007ce5c0, vb(m, p)));
      eax = u32(C(R, E - 0x40, rg(), 0x007cda50, m.u32(u32(E - 4)), eax, 0, 0xffffffff, 0, 0, 0, 0, 0, 0));
    }
    eax = u32(C(R, E - 0x24, rg(), 0x00753a20, club, p, kind));
    eax = lo(eax, m.u8(u32(E - 5)));
    if ((eax & 0xff) !== 0 && either()) {
      h('73df');                                                   // untested
      eax = u32(C(R, E - 0x1c, rg(), 0x007ce5c0, vb(m, p)));
      eax = u32(C(R, E - 0x20, rg(), 0x007cce40, m.u32(u32(E - 4)), eax));
    }
    return eax;
  });

  // 0067a890 (thiscall; a person, a club, a group k; ret 0xc): nothing
  // without a person or a club or when 00755950(0) of the club is set.
  // With k: a group of the club that is k and whose limit 0074f120 is
  // above the person's age (vf 0x28(0) of its base) is moved to
  // (006772e0). Else the first of 00755b70 (under the same limit), of
  // 00755c40, of 00755be0, or 004027f0 when the club has groups. ecx
  // pushed at E-4, ebp, esi, ebx, edi at E-8..E-0x14; the byte at E+4 says
  // a move was made, the one at E+8 is the index.
  def(0x0067a890, 3, 'u32', (R, t, p, club, k) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p); club = u32(club); k = u32(k);
    m.w32(u32(E - 4), t);
    saveReg(R, u32(E - 8), 'ebp');
    let eax = eaxIn(R), ebx = regIn(R, 'ebx'), edi = regIn(R, 'edi');
    if (p === 0) { h('a89c'); return eax; }                        // untested
    saveReg(R, u32(E - 0xc), 'esi');
    if (club === 0) { h('a8a9'); return eax; }                     // untested
    const rg = () => ({ ebp: p, esi: club, ebx, edi, eax });
    const setbl = v => { if (ebx !== undefined && ebx !== null) ebx = lo(ebx, v); };
    const move = kind => { eax = u32(C(R, E - 0x24, rg(), 0x006772e0, t, club, p, kind)); };
    // the person's age below the group's limit
    const young = g => {
      eax = u32(V(R, E - 0x1c, rg(), vb(m, p), 0x28, 0));
      const age = i8(eax);
      setbl(eax);
      eax = u32(C(R, E - 0x18, rg(), 0x0074f120, g));
      return age < i8(eax);
    };
    eax = u32(C(R, E - 0x14, rg(), 0x00755950, club, 0));
    if ((eax & 0xff) !== 0) { h('a8ba'); return eax; }             // untested
    m.w8(u32(E + 4), eax);
    eax = k;
    saveReg(R, u32(E - 0x10), 'ebx');
    saveReg(R, u32(E - 0x14), 'edi');
    if (k !== 0) {
      eax = lo(eax, m.u8(u32(club + 0x60)));
      m.w8(u32(E + 8), 0);
      if (i8(eax) > 0) {
        for (;;) {
          edi = eax = u32(V(R, E - 0x1c, rg(), u32(club + 0x58), 0x24, m.u32(u32(E + 8))));
          if (edi !== 0 && edi === k) {
            if (young(edi)) {
              h('a919');
              eax = m.u32(u32(edi + 0x20));
              move(eax);
              m.w8(u32(E + 4), 1);
            } else h('a917');
          }
          const cl = (m.u8(u32(E + 8)) + 1) & 0xff;
          eax = lo(eax, m.u8(u32(club + 0x60)));
          m.w8(u32(E + 8), cl);
          if (!(i8(cl) < i8(eax))) break;
        }
        eax = lo(eax, m.u8(u32(E + 4)));
        if ((eax & 0xff) !== 0) return eax;
      } else h('a8d9');                                            // untested
    } else h('a8cc');                                              // untested
    const first = f => {
      eax = u32(C(R, E - 0x18, rg(), f, club));
      if (eax !== 0) eax = u32(C(R, E - 0x18, rg(), f, club));
      return eax;
    };
    if (first(0x00755b70) !== 0) {
      edi = eax;
      if (young(edi)) { h('a982'); move(m.u32(u32(edi + 0x20))); return eax; } // untested
      h('a980');
    }
    if (first(0x00755c40) !== 0) {
      h('a9af');
      move(m.u32(u32(eax + 0x20)));
      return eax;
    }
    if (first(0x00755be0) === 0) {
      eax = lo(eax, m.u8(u32(club + 0x60)));
      if (i8(eax) <= 0) { h('a9e1'); return eax; }                 // untested
      eax = u32(V(R, E - 0x1c, rg(), u32(club + 0x58), 0x24, 0));
      if (eax === 0) { h('a9f0'); return eax; }                    // untested
      eax = u32(C(R, E - 0x18, rg(), 0x004027f0, club));
      if (eax === 0) { h('a9fb'); return eax; }                    // untested
      h('a9f2');                                                   // untested
    } else h('a9d3');                                              // untested
    eax = m.u32(u32(eax + 0x20));
    move(eax);
    return eax;
  });

  // ---- 0067d2e0 and its callees --------------------------------------------

  // 0078a580 (thiscall on a person's record; an object; ret 4): the index
  // in the list +0x1f4 (array +0x1f8, count +0x1fc) of the entry 00789f70
  // finds for the object, -1 without one. The comparer at E-8 (its table
  // 00c1b17c, the value's address E+4); edi, ebx, esi at E-0xc..E-0x14.
  def(0x0078a580, 1, 'u32', (R, t, a) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 0xc), 'edi');
    const x = u32(C(R, E - 0x14, { edi: t }, 0x00789f70, t, a));
    m.w32(u32(E + 4), x);
    if (x === 0) { h('a5f6'); return 0xffffffff; }                 // untested
    m.w32(u32(E - 8), 0x00c1b17c);
    m.w32(u32(E - 4), u32(E + 4));
    if (m.u32(u32(t + 0x1f8)) === 0) { h('a5b0'); return 0xffffffff; }     // untested
    saveReg(R, u32(E - 0x10), 'ebx');
    const last = i32(m.u32(u32(t + 0x1fc)) - 1);
    saveReg(R, u32(E - 0x14), 'esi');
    for (let i = 0; i <= last; i++) {
      const r = V(R, E - 0x1c, { edi: t, ebx: u32(last), esi: i }, u32(E - 8), 0, u32(m.u32(u32(t + 0x1f8)) + 4 * i));
      if ((r & 0xff) !== 0) { h('a5eb'); return i; }               // untested
    }
    h('a5df');                                                    // untested
    return 0xffffffff;
  });
  // 0078a680 (thiscall; an object; ret 4): takes that entry out of the list
  def(0x0078a680, 1, 'u32', (R, t, a) => {
    const E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    if (u32(a) === 0) { h('a689'); return 0; }                    // untested
    const i = u32(C(R, E - 0xc, { esi: t }, 0x0078a580, t, u32(a)));
    if (i32(i) < 0) { h('a693'); return i; }                       // untested
    h('a695');                                                     // untested
    return u32(V(R, E - 0x14, { esi: t }, u32(t + 0x1f4), 0x10, i, 1, 1));
  });

  // 0052a180 (thiscall; a kind byte, an owner; ret 8): the index (al) of
  // the entry of the list +0xc (count byte +0x14) whose byte +5 is the
  // kind; for kind 3 also whose +0x44 is the owner, when one is given.
  // al 0xff without one. The index byte is in ecx's slot E-4.
  def(0x0052a180, 2, 'u32', (R, t, kind, owner) => {
    const m = R.m, E = R.sp;
    t = u32(t); owner = u32(owner);
    m.w32(u32(E - 4), t);
    const ebx0 = regIn(R, 'ebx');
    for (const [r, o] of [['ebx', 8], ['ebp', 0xc], ['esi', 0x10], ['edi', 0x14]]) saveReg(R, u32(E - o), r);
    let eax = lo(eaxIn(R), m.u8(u32(t + 0x14)));
    m.w8(u32(E - 4), 0);
    if (i8(eax) <= 0) { h('a191'); return lo(eax, 0xff); }        // untested
    const rg = { edi: t, ebp: owner, esi: u32(t + 0xc),
      ebx: ebx0 !== undefined && ebx0 !== null ? lo(ebx0, kind) : undefined };
    for (;;) {
      eax = u32(V(R, E - 0x1c, rg, u32(t + 0xc), 0x24, m.u32(u32(E - 4))));
      if (m.u8(u32(eax + 5)) === (kind & 0xff)
        && ((kind & 0xff) !== 3 || owner === m.u32(u32(eax + 0x44)) || owner === 0)) {
        h('a1da');                                                 // untested
        return lo(eax, m.u8(u32(E - 4)));
      }
      const al = (m.u8(u32(E - 4)) + 1) & 0xff;
      eax = lo(eax, al);
      m.w8(u32(E - 4), al);
      if (!(i8(al) < i8(m.u8(u32(t + 0x14))))) break;
    }
    h('a1d0');                                                    // untested
    return lo(eax, 0xff);
  });
  // 0052a270 (thiscall; an object; ret 4): takes the object out of the
  // list of the entry of kind 0 (0078a680); al 1, and byte +0x41 cleared
  def(0x0052a270, 1, 'u32', (R, t, a) => {
    const m = R.m, E = R.sp;
    t = u32(t); a = u32(a);
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    if (a === 0) { h('a27a'); return lo(eaxIn(R), 0); }           // untested
    const rg = { esi: t, edi: a };
    let eax = u32(C(R, E - 0x14, rg, 0x0052a180, t, 0, 0));
    m.w8(u32(E + 4), eax);
    if (i8(eax) >= 0) {
      eax = u32(V(R, E - 0x10, rg, u32(t + 0xc), 0x24, m.u32(u32(E + 4))));
      if (eax !== 0) {
        h('a2b7');                                                 // untested
        eax = u32(C(R, E - 0x10, rg, 0x0078a680, eax, a));
        m.w8(u32(t + 0x41), 0);
        return lo(eax, 1);
      }
    }
    h('a29f');                                                    // untested
    return lo(C(R, E - 0x18, rg, 0x00981500, null, 1, 0x00afc148, 0), 0);
  });

  // 0076ef50 (thiscall on a person; a kind word, three values, a direction
  // byte; ret 0x14): the first entry of its list +0x50 (count word +0x58)
  // of the kind (its vf 4) whose vf 0xc takes the three values, from the
  // end with the byte; 0 without one. ebx, ebp, esi, edi at E-4..E-0x10.
  def(0x0076ef50, 5, 'u32', (R, t, kind, b, c, d, back) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    for (const [r, o] of [['ebx', 4], ['ebp', 8], ['esi', 0xc], ['edi', 0x10]]) saveReg(R, u32(E - o), r);
    let esi = regIn(R, 'esi');
    const l = u32(t + 0x50);
    const rev = (back & 0xff) !== 0;
    const n = m.i16(u32(t + 0x58));
    const rg = i => ({ ebx: l, ebp: rev ? u32(d) : t, esi, edi: u32(i) });
    const is = i => {
      const x = esi = u32(V(R, E - 0x18, rg(i), l, 0x24, u32(i)));
      if (((V(R, E - 0x14, rg(i), x, 4) ^ kind) & 0xffff) !== 0) { h('ef81'); return 0; } // untested
      return (V(R, E - 0x20, rg(i), x, 0xc, u32(b), u32(c), u32(d)) & 0xff) !== 0 ? x : 0;
    };
    if (!rev) {
      if (n > 0) for (let i = 0; ;) {
        const x = is(i);
        if (x) { h('f003'); return x; }                            // untested
        i++;
        if (!(i16(i) < m.i16(u32(t + 0x58)))) break;
      }
    } else {
      h('efb2');                                                  // untested
      for (let i = i16(n - 1); i > -1; i--) { const x = is(i); if (x) return x; }
    }
    h('efa9');                                                     // untested
    return 0;
  });
  // 005e0410 (a person, then those five; ret 0x18; ecx not read)
  def(0x005e0410, 6, 'u32', (R, _, p, ...a) => {
    if (u32(p) === 0) { h('0418'); return 0; }                    // untested
    return u32(C(R, R.sp - 0x18, {}, 0x0076ef50, u32(p), ...a.slice(0, 5)));
  });

  // 0066dec0 (thiscall, this not read; an object, a person; ret 8): takes
  // the object out of the person's record (0076f250, 0078a680) and out of
  // the entry of kind 0xc in its list (0052a270); al 1
  def(0x0066dec0, 2, 'u32', (R, _, a, p) => {
    const m = R.m, E = R.sp;
    a = u32(a); p = u32(p);
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    if (a === 0 || p === 0) { h('def1'); return lo(eaxIn(R), 0); }           // untested
    const rg = { esi: p, edi: a };
    let eax = u32(C(R, E - 0x14, rg, 0x0076f250, p, 0, 0));
    if (eax === 0) {
      h('dee1');                                                  // untested
      return lo(C(R, E - 0x18, rg, 0x00981500, null, 1, 0x00bfcff8, 0), 0);
    }
    C(R, E - 0x10, rg, 0x0078a680, eax, a);
    eax = u32(C(R, E - 0x10, rg, REG, null, m.u8(0x00d0d30a)));
    eax = u32(C(R, E - 0x24, rg, 0x005e0410, eax, p, 0xc, 0xffffffff, 0xffffffff, 0xffffffff, 0));
    if (eax !== 0) { h('df26'); eax = u32(C(R, E - 0x10, rg, 0x0052a270, eax, a)); } else h('df24'); // untested (df26, df24)
    return lo(eax, 1);
  });

  // 0067a3e0 (thiscall, this not read; a player, a team, a person; ret
  // 0xc): 0066dec0 on the object of the key 00d0d31e, then the team out of
  // the player's (00722030) list (00760b60) and 0075a350 on the team
  def(0x0067a3e0, 3, 'u32', (R, _, a, b, c) => {
    const m = R.m, E = R.sp;
    a = u32(a); b = u32(b); c = u32(c);
    let eax = u32(C(R, E - 8, {}, REG, null, m.u8(0x00d0d31e)));
    if (eax === 0) { h('a3f2'); return 0; }                       // untested
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    const edi0 = regIn(R, 'edi');
    eax = u32(C(R, E - 0x14, { esi: a, edi: edi0 }, 0x0066dec0, eax, a, c));
    if (b === 0) { h('a40d'); return eax; }                       // untested
    const rg = { esi: a, edi: b };
    eax = u32(C(R, E - 0xc, rg, 0x00722030, a));
    if (eax !== 0) {
      m.w32(u32(E - 0xc), b);
      eax = u32(C(R, E - 0x10, rg, 0x00722030, a));
      C(R, E - 0x10, rg, 0x00760b60, eax, b);
    } else h('a418');                                             // untested
    return u32(C(R, E - 0x10, rg, 0x0075a350, b, a));
  });

  // 0071e9d0 (thiscall on a player's ratings; a position set p; ret 4):
  // p = the positions (bits, word +4) by the bytes +0xc..+0x12 (0x14 the
  // best) and the sides +0x15..+0x17; returns p
  def(0x0071e9d0, 1, 'u32', (R, t, out) => {
    const m = R.m, E = R.sp;
    t = u32(t); out = u32(out);
    saveReg(R, u32(E - 0xc), 'ebx');
    const b = o => i8(m.u8(u32(t + o)));
    const put = v => { m.w16(u32(out + 4), v); m.w32(out, 0x00ab5410); return out; };
    if (b(0xc) === 0x14) { h('e9e3'); return put(1); }             // untested
    let dx = 0;
    if (b(0x16) === 0x14) dx = 0x80;
    if (b(0x15) === 0x14) dx |= 0x800;
    if (b(0x17) === 0x14) dx |= 0x700;
    const sw = b(0xd), dl = b(0xe), dc = b(0xf), am = b(0x10), a1 = b(0x11), a2 = b(0x12);
    m.w32(u32(E - 8), u32(sw));
    if (sw === 0x14) dx |= 2;
    saveReg(R, u32(E - 0x10), 'ebp');
    saveReg(R, u32(E - 0x14), 'esi');
    saveReg(R, u32(E - 0x18), 'edi');
    m.w32(u32(E - 4), u32(dl));
    if (dl === 0x14) dx |= 4;
    if (dc === 0x14) dx |= 0x18;
    if (am === 0x14) {
      if (dc >= 0xf) dx |= 8;
      dx |= 0x10;
      if (a1 >= 0xf) dx |= 0x20;
    }
    if (a1 === 0x14) dx |= 0x30;
    const none = a1 !== 0x14 && am !== 0x14 && dc !== 0x14 && dl !== 0x14 && sw !== 0x14;
    if (a2 === 0x14) { dx |= 0x40; if (none) dx |= 0x700; }
    if (dx === 0) {
      h('eaa2');                                                   // untested
      if (sw >= 0xf) dx = 2;
      else if (dl >= 0xf) dx = 4;
      else if (dc >= 0xf) dx = 0x18;
      else if (am >= 0xf) dx = 0x38;
      else if (a1 >= 0xf) dx = 0x30;
      else if (a2 >= 0xf) dx = none ? 0x740 : 0x40;
      else dx = 0x10;
    }
    return put(dx);
  });

  // 0064a580 (thiscall): the constructor of a target's news record (on
  // 0074b770's); returns it
  def(0x0064a580, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    C(R, E - 8, { esi: t }, 0x0074b770, t);
    const w = (o, v) => m.w32(u32(t + o), v);
    m.w8(u32(t + 0x20), 0);
    w(0, 0x00bfac94); w(4, 0x00bfac88);
    w(0x30, 0x00ab5e9c);
    w(0x48, 0x00ab5410);
    w(0x28, 0); w(0x24, 0); w(0x38, 0); w(0x3c, 0); w(0x40, 0);
    m.w16(u32(t + 0x4c), 0);
    m.w8(u32(t + 0x50), 0x63);
    return t;
  });

  // 0056c070 (thiscall on that record; a player, a team; ret 8): fills it:
  // the two, the positions (0071e9d0 of the player's vf 0x80), the
  // contract's terms (0042f0d0 on +0x30, for a player with a club, vf
  // 0x98), the byte of vf 0x28(0). esi saved at E-0xc, the set at E-8.
  def(0x0056c070, 2, 'u32', (R, t, a, b) => {
    const m = R.m, E = R.sp;
    t = u32(t); a = u32(a); b = u32(b);
    saveReg(R, u32(E - 0xc), 'esi');
    const rg = { esi: t };
    m.w32(u32(t + 0x24), a);
    m.w32(u32(t + 0x28), b);
    const player = () => u32(C(R, E - 0x10, rg, 0x007220f0, a));
    if (player() !== 0 && u32(V(R, E - 0x10, rg, player(), 0x80)) !== 0) {
      const x = player();
      m.w32(u32(E - 0x10), u32(E - 8));
      const s = u32(V(R, E - 0x14, rg, x, 0x80));
      const r = u32(C(R, E - 0x14, rg, 0x0071e9d0, s, u32(E - 8)));
      m.w16(u32(t + 0x4c), m.u16(u32(r + 4)));
    } else h('c08b');                                             // untested
    if (u32(V(R, E - 0x10, rg, a, 0x98)) !== 0) C(R, E - 0x14, rg, 0x0042f0d0, u32(t + 0x30), a);
    else h('c0d6');                                               // untested
    const eax = u32(V(R, E - 0x14, rg, a, 0x28, 0));
    m.w8(u32(t + 0x50), eax);
    return eax;
  });

  // 0067d2e0 (thiscall): for each person of the object of key 00d0d30d
  // (list +8, count word +0x10) with a record (0076f250), each entry of the
  // record's list +0x1f4 whose date (+0x1c) has come: 31 days more when
  // 006c6060 still knows the player for the person's team, else (for a
  // person with a club) the player is let go (0067a3e0) and reported
  // (0064a580, 0056c070, 0064fd50). SEH; S = E-0x98, the locals named by
  // their offsets from S; the news record at S+0x34.
  def(0x0067d2e0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x98);
    t = u32(t);
    const done = seh(R, E, 0x00a6b210);
    const s = o => u32(S + o);
    saveReg(R, s(8), 'ebx'); saveReg(R, s(4), 'ebp'); saveReg(R, s(0), 'edi');
    let ebp = regIn(R, 'ebp'), esi = regIn(R, 'esi'), edi = regIn(R, 'edi');
    const rg = () => ({ ebx: 0, ebp, esi, edi });
    m.w32(s(0x1c), t);
    m.w32(s(0xc), 0);
    const list = ebp = u32(C(R, S - 8, rg(), REG, null, m.u8(0x00d0d30d)));
    m.w32(s(0x28), list);
    m.w32(s(0x18), C(R, S - 8, rg(), 0x006c2d60, null));
    let eax = u32(C(R, S - 0xc, rg(), REG, null, m.u8(0x00d0d30e)));
    m.w32(s(0x20), eax);
    eax = lo16(eax, m.u16(TODAY + 2));
    m.w32(s(0x2c), DATE_VT);
    m.w16(s(0x30), m.u16(TODAY));
    m.w16(s(0x32), m.u16(TODAY + 2));
    edi = 0;
    m.w32(u32(E - 4), 0);
    m.w32(s(0x14), 0);
    if (m.i16(u32(list + 0x10)) <= 0) { h('d369'); done(); return eax; }     // untested
    saveReg(R, s(-4), 'esi');
    // an entry's date: +4 the day, +6 the year; has it come?
    const due = d => {
      const y = m.u16(s(0x32)), dy = m.u16(u32(d + 6));
      if (y < dy || (y === dy && m.i16(s(0x30)) < m.i16(u32(d + 4)))) return false;
      const f = m.u32(s(0xc)) | 1;
      m.w32(s(0xc), f);
      return !(m.u16(u32(d + 6)) === 0x76c && m.u16(u32(d + 4)) === 0);
    };
    const entry = it => {
      if (it === 0) { h('d3c2'); return; }                         // untested
      const d = ebp = u32(it + 0x1c);
      const ok = due(d);
      if (m.u8(s(0xc)) & 1) m.w32(s(0xc), m.u32(s(0xc)) & ~1);
      if (!ok) { h('d416'); return; }
      const pl = edi = m.u32(it);
      if (pl === 0) { h('d422'); return; }                        // untested
      m.w32(s(-8), 0);
      let x = u32(V(R, S - 0xc, rg(), vb(m, esi), 0x90));
      x = u32(C(R, S - 0x14, rg(), 0x006c6060, m.u32(s(0x18)), pl, x, 0));
      if (x !== 0) {
        h('d44c');                                                 // untested
        x = u32(C(R, S - 0xc, rg(), 0x009761a0, d, 0x1f));
        m.w16(u32(d + 6), m.u16(u32(x + 6)));
        m.w16(u32(d + 4), m.u16(u32(x + 4)));
        return;
      }
      if (u32(V(R, S - 8, rg(), vb(m, esi), 0x98)) === 0) { h('d480'); return; }          // untested
      h('d486');                                                   // untested
      m.w32(s(-8), esi);
      x = u32(V(R, S - 0xc, rg(), vb(m, esi), 0x98));
      C(R, S - 0x14, rg(), 0x0067a3e0, m.u32(s(0x1c)), pl, x, esi);
      C(R, S - 8, rg(), 0x0064a580, s(0x34));
      m.w8(u32(E - 4), 1);
      x = u32(C(R, S - 8, rg(), 0x00723c90, pl));
      C(R, S - 0x10, rg(), 0x0056c070, s(0x34), pl, x);
      m.w32(s(-8), 0);
      x = u32(V(R, S - 0xc, rg(), vb(m, esi), 0x90));
      C(R, S - 0x14, rg(), 0x0064fd50, m.u32(s(0x20)), s(0x34), x, 0);
      m.w8(u32(E - 4), 0);
      m.w32(s(0x40), DATE_VT);
      m.w32(s(0x38), 0x00ab5e84);
      m.w32(s(0x34), 0x00ab534c);
    };
    for (;;) {
      esi = eax = u32(V(R, S - 0xc, rg(), u32(ebp + 8), 0x24, edi));
      if (esi !== 0) {
        const rec = eax = u32(C(R, S - 0x10, rg(), 0x0076f250, esi, 0, 0));
        m.w32(s(0x24), rec);
        if (rec !== 0) {
          m.w32(s(0x10), 0);
          if (i32(m.u32(u32(rec + 0x1fc))) > 0) {
            eax = 0;
            for (;;) {
              const r = m.u32(s(0x24));
              entry(u32(V(R, S - 0xc, rg(), u32(r + 0x1f4), 0x24, eax)));
              const n = i32(m.u32(u32(m.u32(s(0x24)) + 0x1fc)));
              const j = u32(m.u32(s(0x10)) + 1);
              m.w32(s(0x10), j);
              eax = u32(i16(j));
              if (!(i32(eax) < n)) break;
            }
            ebp = m.u32(s(0x28));
            edi = m.u32(s(0x14));
          } else h('d3a5');                                        // untested
        } else h('d395');                                          // untested
      } else h('d37e');                                           // untested
      edi = u32(edi + 1);
      m.w32(s(0x14), edi);
      if (!(i16(edi) < m.i16(u32(ebp + 0x10)))) break;
    }
    done();
    return eax;
  });

  // 0064fd50 (thiscall on the news; a record, a team, a flag; ret 0xc):
  // sends the record (numbered from the counter +8 when it has none, +0x18)
  // to the team's manager (00753030 of the team's +0x1c): its text (vf 4,
  // into the 0x24-byte object at E-0x30), then 0064f3a0 with its vf 0x1c.
  // al 1 when sent; the number is taken back when nobody reads it.
  def(0x0064fd50, 3, 'u32', (R, t, a, team, flag) => {
    const m = R.m, E = R.sp, O = u32(E - 0x30);
    t = u32(t); a = u32(a); team = u32(team);
    const done = seh(R, E, 0x00a69648);
    const ebx0 = regIn(R, 'ebx');
    saveReg(R, u32(E - 0x34), 'ebx'); saveReg(R, u32(E - 0x38), 'esi'); saveReg(R, u32(E - 0x3c), 'edi');
    let bl = 0, esi = regIn(R, 'esi'), ebp = regIn(R, 'ebp');
    const rg = () => ({ edi: t, esi, ebp, ebx: ebx0 !== undefined && ebx0 !== null ? lo(ebx0, bl) : undefined });
    C(R, E - 0x40, rg(), 0x00981f20, O);
    esi = team;
    m.w32(u32(E - 4), 0);
    let eax;
    if (team === 0) {
      h('fd88');                                                  // untested
      m.w32(u32(E - 4), 0xffffffff);
      eax = u32(C(R, E - 0x40, rg(), 0x0097f180, O));
      done();
      return lo(eax, 0);
    }
    saveReg(R, u32(E - 0x40), 'ebp');
    ebp = a;
    if (m.u32(u32(a + 0x18)) === 0) {
      m.w32(u32(a + 0x18), m.u32(u32(t + 8)));
      m.w32(u32(t + 8), m.u32(u32(t + 8)) + 1);
      bl = 1;
    } else h('fdb9');                                             // untested
    const end = al => {
      m.w32(u32(E - 4), 0xffffffff);
      eax = u32(C(R, E - 0x44, rg(), 0x0097f180, O));
      done();
      return lo(eax, al);
    };
    if ((V(R, E - 0x48, rg(), a, 4, O) & 0xff) === 0) { h('fdd5'); return end(0); }        // untested
    esi = u32(C(R, E - 0x44, rg(), 0x00753030, m.u32(u32(team + 0x1c))));
    if (esi === 0 || (V(R, E - 0x44, rg(), vb(m, esi), 0x140) & 0xff) === 0) {
      h('fe53');
      if (bl !== 0) { m.w32(u32(a + 0x18), 0); m.w32(u32(t + 8), m.u32(u32(t + 8)) - 1); }
      return end(0);
    }
    h('fe01');                                                    // untested
    m.w32(u32(E - 0x44), flag);
    const y = u32(C(R, E - 0x48, rg(), 0x00722090, vb(m, esi)));
    m.w32(u32(E - 0x48), y);
    m.w32(u32(E - 0x4c), O);
    const z = u32(V(R, E - 0x50, rg(), a, 0x1c));
    C(R, E - 0x54, rg(), 0x0064f3a0, t, z, O, y, flag);
    return end(1);
  });

  // ---- 00685e10 ------------------------------------------------------------

  // 00685e10 (thiscall on a club; a person, a value; ret 8): what the club
  // would pay for the person: 00680150 (not ported), unless the limit by
  // the clubs' levels (250000 .. 12500000, times a factor from the
  // manager's ratings, the club's reputation and nation and the person's
  // contract) is negative and below it. ebp at E-4, esp aligned to 8 below
  // it; S = that - 0x28, the locals named by their offsets from S.
  const NATION_K = { 0: 0x00ab5ec8, 2: 0x00adb5c8, 4: 0x00becc58 };
  const KIND_K = { 1: 0x00adb570, 3: 0x00afbe08, 4: 0x00ab5ec8, 5: 0x00ab5ec8, 6: 0x00ab6eb0, 7: 0x00adb5f0 };
  def(0x00685e10, 2, 'u32', (R, t, p, value) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p);
    saveReg(R, u32(E - 4), 'ebp');
    const S = u32((u32(E - 4) & ~7) - 0x28);
    const s = o => u32(S + o);
    saveReg(R, s(8), 'ebx'); saveReg(R, s(4), 'esi'); saveReg(R, s(0), 'edi');
    if (p === 0) { h('5e27'); return 0; }                          // untested
    let ebx = p, esi = 0;
    const rg = () => ({ ebp: u32(E - 4), ebx, esi, edi: t });
    let eax = u32(V(R, S - 4, rg(), vb(m, p), 0xdc));
    m.w32(s(0x24), eax);
    eax = u32(C(R, S - 0x18, rg(), 0x00680150, p, t, value, 0, 1, 1));
    m.w32(s(0x14), eax);
    eax = u32(V(R, S - 4, rg(), t, 0x34));
    const club = ebx = m.u32(u32(t + 0x9c));
    const K = a => f64(m, a);
    if (eax !== 0) { h('5e71'); m.w16(s(0x10), m.u16(u32(eax + 0x60))); }
    else {
      h('5e7c');                                                   // untested
      const y = i16(C(R, S - 4, rg(), 0x00754570, t));
      m.w32(s(0x10), ftol(y * K(0x00adb640)));
    }
    let lv = 4;
    if (club !== 0) {
      const y = m.i16(u32(club + 0xbc));
      m.w32(s(0x18), u32(y));
      lv = ftol(y * f32(m, 0x00bfd314));
    } else h('5ebd');                                             // untested
    const a = m.i16(s(0x10)), b = i16(lv);
    m.w32(s(0x18), u32(a));
    const lvl = i32(ftol(b * a * K(0x00adb640)));
    const top = lvl < 2 ? 0x3d090 : lvl < 4 ? 0x55730 : lvl < 8 ? 0xf4240 : lvl < 0xc ? 0x2625a0
      : lvl < 0x10 ? u32(0xffb3b4c0 + 0xbebc20) : 0xbebc20;
    h('level:' + (lvl < 2 ? 2 : lvl < 4 ? 4 : lvl < 8 ? 8 : lvl < 0xc ? 0xc : lvl < 0x10 ? 0x10 : 0x11));
    m.w32(s(0x10), top);
    const o = m.u32(u32(t + 0xb4));
    if (o !== 0) esi = u32(C(R, S - 4, rg(), 0x00722010, vb(m, o)));
    const get = () => f64(m, s(0x18));
    const set = x => w64(m, s(0x18), x);
    set(K(0x00ab62b8));
    if (esi !== 0) {
      const q = slot => i8(V(R, S - 4, rg(), vb(m, esi), slot));
      const w = slot => i8(V(R, S - 4, rg(), esi, slot));
      if (q(0x164) > 0xf) { h('5f81'); set(K(0x00ab5ec0)); }
      else if (q(0x164) < 5) { h('5fa1'); set(K(0x00ab5ec8)); }    // untested
      if (q(0x16c) > 0xf) { h('5fc3'); set(get() * K(0x00ab6d30)); }
      else if (q(0x16c) < 5) { h('5fe7'); set(get() * K(0x00ab6d28)); }
      if (w(0x38) < 6) { h('6000'); set(get() + get()); }
      else if (w(0x38) < 0xa) { h('6013'); set(get() * K(0x00ab6d30)); }
      else if (w(0x38) < 0xf) { h('602a'); set(get() * K(0x00adb5c8)); }
      else if (w(0x38) > 0xf && w(0x24) > 0xf) { h('604c'); set(get() * K(0x00ab6d28)); }
    } else h('5f63');
    const rep = () => i16(C(R, S - 4, rg(), 0x00754570, t));
    if (rep() > 0x1c52) { h('6067'); set(get() * K(0x00adb650)); }
    else if (rep() > 0x186a) { h('6080'); set(get() * K(0x00adb5c8)); } // untested
    if (m.u32(u32(t + 0xd0)) !== 0) {
      const k = i8(C(R, S - 4, rg(), 0x00754400, t)) + 2;
      h('nation:' + k);
      if (k === 3) set(get() + get());
      else if (NATION_K[k] !== undefined) set(get() * K(NATION_K[k]));
    } else h('6096');                                              // untested
    const c = m.u32(s(0x24));
    let f;
    if (c !== 0) {
      const k = i8(V(R, S - 4, rg(), c, 0x20));
      h('kind:' + k);
      f = k === 2 ? get() : get() * K(KIND_K[k] !== undefined ? KIND_K[k] : 0x00ab6c28);
    } else { h('6150'); f = get() * K(0x00ab6c28); }               // untested
    const lim = i32(ftol(i32(m.u32(s(0x10))) * f));
    const v = i32(m.u32(s(0x14)));
    if (lim >= 0) { h('616f'); return u32(v); }
    if (v <= lim) { h('6173'); return u32(v); }                   // untested
    h('6175');                                                    // untested
    m.w32(s(0x24), u32(v - lim));
    return u32(lim - ftol(i32(u32(v - lim)) * K(0x00ab6e98)));
  });

  // ---- 00685080 ------------------------------------------------------------

  // 00685080 (thiscall): a seventh of the clubs (the list at [+0x64]) a
  // call: the bounds at 00d532b8 (made while 00d1cd94 is set), the part
  // taken at 00d532b4. For each player of the clubs' groups without 00754430
  // or vf 0x1c: the value of 0067e930 (not in this file) is stored
  // (00769f00), and the asking price of 00680150 (not ported) when bit 2
  // of the contract's byte +0x26 is set (007852e0); both 0 without a
  // contract (vf 0xe4 of its base). S = E-0x28, the locals named by their
  // offsets from S.
  def(0x00685080, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x28);
    t = u32(t);
    const s = o => u32(S + o);
    const PART = 0x00d532b4, BOUND = 0x00d532b8, FRESH = 0x00d1cd94;
    saveReg(R, s(0xc), 'ebx'); saveReg(R, s(8), 'ebp');
    let ebx = 0, ebp = t, esi = regIn(R, 'esi'), edi = regIn(R, 'edi');
    const rg = () => ({ ebx, ebp, esi, edi });
    m.w32(s(0x20), t);
    if (m.u32(FRESH) !== 0) {
      h('5096');                                                   // untested
      const n = i32(m.u32(u32(m.u32(m.u32(u32(t + 0x64))) + 8)));
      const q = Math.trunc(n / 7) | 0;
      for (let k = 0; k < 7; k++) m.w32(BOUND + 4 * k, u32(Math.imul(q, k)));
      m.w32(FRESH, 0);
      m.w32(BOUND + 0x1c, u32(n));
    }
    let eax = m.u32(u32(t + 0x64));
    if (eax === 0) { h('5108'); return 0; }                       // untested
    eax = m.u32(eax);
    if (m.u32(u32(eax + 8)) === 0) { h('5113'); return eax; }     // untested
    eax = m.u32(PART);
    saveReg(R, s(4), 'esi'); saveReg(R, s(0), 'edi');
    esi = m.u32(u32(BOUND + 4 * eax));
    edi = m.u32(u32(BOUND + 4 * eax + 4));
    m.w32(s(0x24), edi);
    m.w32(s(0x1c), esi);
    // the club's first group, when it has one, and its 0074ecf0(1)
    const first = () => {
      const b = m.u8(u32(ebx + 0x60));
      if (i8(b) <= 0) return false;                               // untested
      edi = u32(ebx + 0x58);
      if (u32(V(R, S - 8, rg(), edi, 0x24, 0)) === 0) return false;
      const g = i8(m.u8(u32(ebx + 0x60))) <= 0 ? 0 : u32(V(R, S - 8, rg(), edi, 0x24, 0));
      return (C(R, S - 8, rg(), 0x0074ecf0, g, 1) & 0xff) !== 0;
    };
    const player = g => {
      const x = u32(V(R, S - 8, rg(), u32(g + 0x5c), 0x24, m.u32(s(0x18))));
      const pl = esi = u32(C(R, S - 4, rg(), 0x00722050, vb(m, x)));
      if (pl === 0) { h('51ed'); return; }
      const c = ebp = u32(V(R, S - 8, rg(), vb(m, pl), 0xe4, g));
      if (c === 0) {
        h('520e');                                                // untested
        C(R, S - 8, rg(), 0x007852e0, pl, 0);
        C(R, S - 8, rg(), 0x00769f00, pl, 0);
        return;
      }
      if ((V(R, S - 4, rg(), c, 0x1c) & 0xff) === 1) { h('522d'); return; }
      if ((m.u8(u32(c + 0x26)) & 4) === 0 && first()) {
        h('5274');                                                 // untested
        C(R, S - 8, rg(), 0x00763e70, c, m.u8(u32(c + 0x26)) | 4);
      }
      const v = u32(C(R, S - 0x14, rg(), 0x0067e930, pl, ebx, 0, 0xffffffff, 0));
      C(R, S - 8, rg(), 0x00769f00, pl, v);
      if ((m.u8(u32(c + 0x26)) & 4) === 0) { h('529e'); return; }
      if (first()) { h('52dd'); return; }                          // untested
      let to = ebx;
      if ((C(R, S - 0x10, rg(), 0x007295b0, null, pl, ebx, 1) & 0xff) !== 0) {
        const team = () => u32(C(R, S - 4, rg(), 0x00723c90, vb(m, pl)));
        let y = team();
        if (y === 0) { h('5300'); return; }                       // untested
        y = team();
        if (u32(C(R, S - 4, rg(), 0x0074d2e0, y)) === 0) { h('531a'); return; }          // untested
        h('531c');                                                 // untested
        m.w32(s(-4), 1); m.w32(s(-8), 1); m.w32(s(-0xc), 0); m.w32(s(-0x10), 0);
        y = u32(C(R, S - 0x14, rg(), 0x00723c90, vb(m, pl)));
        to = u32(C(R, S - 0x14, rg(), 0x0074d2e0, y));
      } else h('533d');
      const w = u32(C(R, S - 0x18, rg(), 0x00680150, pl, to, 0, 0, 1, 1));
      C(R, S - 8, rg(), 0x007852e0, pl, w);
    };
    const club = () => {
      const l = m.u32(m.u32(u32(t + 0x64)));
      if (!(i32(esi) < i32(m.u32(u32(l + 8))))) { h('5148'); return; }       // untested
      ebx = u32(V(R, S - 8, rg(), l, 0x24, esi));
      if (ebx === 0) { h('5158'); return; }                       // untested
      if ((C(R, S - 4, rg(), 0x00754430, ebx) & 0xff) !== 0) { h('5167'); return; }
      if ((V(R, S - 4, rg(), ebx, 0x1c) & 0xff) !== 0) { h('5176'); return; } // untested
      m.w8(s(0x14), 0);
      if (i8(m.u8(u32(ebx + 0x60))) <= 0) { h('5187'); return; }   // untested
      for (;;) {
        const g = u32(V(R, S - 8, rg(), u32(ebx + 0x58), 0x24, m.u32(s(0x14))));
        m.w32(s(0x10), g);
        edi = g;
        m.w32(s(0x18), (m.u16(u32(g + 0x64)) - 1) & 0xffff);
        if (m.i16(s(0x18)) > -1) {
          do {
            edi = g;
            player(g);
            m.w32(s(0x18), m.u32(s(0x18)) - 1);
          } while (m.i16(s(0x18)) > -1);
          ebp = m.u32(s(0x20));
          esi = m.u32(s(0x1c));
        } else h('51c1');
        const cl = (m.u8(s(0x14)) + 1) & 0xff;
        m.w8(s(0x14), cl);
        if (!(i8(cl) < i8(m.u8(u32(ebx + 0x60))))) break;
      }
      edi = m.u32(s(0x24));
    };
    if (i32(esi) < i32(edi)) {
      do {
        club();
        esi = u32(esi + 1);
        m.w32(s(0x1c), esi);
      } while (i32(esi) < i32(edi));
      eax = m.u32(PART);
    } else h('5138');                                             // untested
    eax = u32(eax + 1);
    m.w32(PART, eax);
    if (i32(eax) > 6) { h('53aa'); m.w32(PART, 0); }               // untested
    return eax;
  });

  // ---- 006a18f0 ------------------------------------------------------------

  // 0067e410 (thiscall on the shortlists; a team, an item, a kind byte; ret
  // 0xc): the item's score +8: what its own person (+0x1c) is worth to the
  // team (0067c630, not ported; without one 00678810, 0 for the kinds 0x27
  // and 0xb) less what the person +0x14 is worth; a person gone is taken
  // out (0067b830) and gives 10000; -10000 without a team or manager. ecx
  // at E-4, esi, edi, ebp, ebx saved at E-8..E-0x14.
  def(0x0067e410, 3, 'u32', (R, t, team, item, kind) => {
    const m = R.m, E = R.sp, NONE = u32(-10000);
    t = u32(t); team = u32(team); item = u32(item);
    m.w32(u32(E - 4), t);
    saveReg(R, u32(E - 8), 'esi'); saveReg(R, u32(E - 0xc), 'edi');
    if (item === 0) { h('e421'); return NONE; }                   // untested
    saveReg(R, u32(E - 0x10), 'ebp');
    let edi = t, ebx = regIn(R, 'ebx');
    const rg = () => ({ esi: item, edi, ebp: team, ebx });
    const fail = l => { h(l); m.w32(u32(item + 0x1c), 0xffffffff); m.w32(u32(item + 8), NONE); return NONE; };
    if (team === 0) return fail('e435:team');                     // untested
    const club = u32(C(R, E - 0x14, rg(), 0x0074d2e0, team));
    m.w32(u32(E + 8), club);
    if (club === 0) return fail('e435:club');                     // untested
    const y = u32(C(R, E - 0x18, rg(), 0x00756af0, club, 1));
    if (y === 0) return fail('e435:manager');                     // untested
    if (u32(C(R, E - 0x14, rg(), 0x00722010, vb(m, y))) === 0) return fail('e435:man');  // untested
    saveReg(R, u32(E - 0x14), 'ebx');
    ebx = 0xffffffff;
    const get = id => { edi = u32(C(R, E - 0x1c, rg(), 0x00404730, m.u32(u32(t + 0x60)), id)); return edi; };
    const alive = () => edi !== 0 && (V(R, E - 0x18, rg(), edi, 0x144) & 0xff) === 0;
    const worth = z => u32(C(R, E - 0x24, rg(), 0x0067c630, z, team, m.u8(item), 0));
    const own = m.u32(u32(item + 0x1c));
    if (own !== 0xffffffff) {
      get(own);
      const z = alive() ? u32(C(R, E - 0x18, rg(), 0x00722010, edi)) : 0;
      if (z === 0) return fail('e4c0');                           // untested
      h('e4ad');                                                   // untested
      ebx = worth(z);
    } else if ((kind & 0xff) !== 0x27 && (kind & 0xff) !== 0xb) {
      h('e4df');                                                   // untested
      ebx = u32(C(R, E - 0x20, rg(), 0x00678810, team, m.u8(u32(item + 0x26)), 0));
    } else { h('e4f2'); ebx = 0; }
    const id = m.u32(u32(item + 0x14));
    let less = 0;
    if (id !== 0xffffffff && id !== m.u32(u32(item + 0x1c))) {
      get(id);
      const z = alive() ? u32(C(R, E - 0x18, rg(), 0x00722010, edi)) : 0;
      if (z === 0) {
        h('e57d');                                                 // untested
        m.w32(u32(item + 0x14), 0xffffffff);
        m.w32(u32(item + 8), 0x2710);
        C(R, E - 0x20, rg(), 0x0067b830, t, edi, m.u32(u32(E + 8)));
        return m.u32(u32(item + 8));
      }
      h('e55d');
      less = worth(z);
    } else h('e5a5');                                              // untested
    const r = u32(ebx - less);
    m.w32(u32(item + 8), r);
    return r;
  });

  // 006a18f0 (thiscall on the shortlists; an item, a club; ret 8): the
  // item's person +0x14: is the club still after it? When it may not be
  // bought, bit 2 of the club's byte +0xa5 is set; else the bid goes on:
  // 00697b00 (what the person would cost), 0067aee0, 0067c630, 00685440,
  // 0069c820 (another person instead), or, when the club has a human
  // manager, the news (0055efc0, 00650040, 0064ffd0); last 006da2c0 makes
  // the offer (+0x20). None of those is ported: the port stops there. SEH;
  // S = E-0x64, the locals named by their offsets from S.
  def(0x006a18f0, 2, 'u32', (R, t, item, club) => {
    const m = R.m, E = R.sp, S = u32(E - 0x64);
    t = u32(t); item = u32(item); club = u32(club);
    const s = o => u32(S + o);
    let eax = eaxIn(R);
    if (m.segments.some(g => g.base === TEB)) eax = m.u32(TEB);
    const done = seh(R, E, 0x00a6b648);
    saveReg(R, s(0xc), 'ebp'); saveReg(R, s(8), 'esi');
    const out = l => { h(l); done(); return eax; };
    if (club === 0) return out('1912');                           // untested
    let ebx = regIn(R, 'ebx'), edi = item, esi = club;
    const rg = () => ({ ebp: t, esi, edi, ebx, eax });
    const c = (o, f, ecx, ...a) => (eax = u32(C(R, S - o, rg(), f, ecx, ...a)));
    const v = (o, x, slot, ...a) => (eax = u32(V(R, S - o, rg(), x, slot, ...a)));
    const al = () => (eax & 0xff) !== 0;
    saveReg(R, s(4), 'edi');
    if (item === 0) return out('191f');                           // untested
    if (m.u8(item) === 1) return out('1928');                      // untested
    eax = m.u32(u32(t + 0x6c));
    if (eax === 0) return out('1933');                            // untested
    if (c(4, 0x00756af0, club, 1) === 0) { h('1946'); eax = m.u32(0x00d54f94); } // untested
    if (c(0, 0x00722010, vb(m, eax)) === 0) return out('195c');    // untested
    saveReg(R, s(0), 'ebx');
    const team = c(8, 0x004027d0, club, 0);
    ebx = team;
    m.w32(s(0x24), team);
    if (team === 0) return out('1974');                           // untested
    if (m.u32(u32(item + 0x20)) !== 0xffffffff) return out('197e'); // untested
    m.w32(u32(item + 8), c(0x10, 0x0067e410, t, team, item, 0x27));
    const bit = l => {
      eax = lo(eax, m.u8(u32(club + 0xa5)) | 4);
      m.w8(u32(club + 0xa5), eax);
      return out(l);
    };
    eax = m.u32(u32(item + 0x14));
    if (eax === 0xffffffff) return bit('1998');
    edi = c(8, 0x00404730, m.u32(u32(t + 0x60)), eax);
    m.w32(s(0x10), edi);
    if (edi === 0) return out('19ab');                            // untested
    v(4, edi, 0x144);
    if (al()) return out('19bd');                                 // untested
    const known = () => { c(8, 0x007225c0, null, m.u8(item)); return al(); };
    if (!known()) {
      v(4, edi, 0x140);
      if (al()) { m.w32(u32(item + 0x14), 0xffffffff); return bit('19e6'); }
    }
    if (c(4, 0x00722030, edi) === 0) return out('1a1d');          // untested
    const from = v(4, vb(m, eax), 0x98);
    m.w32(s(0x6c), from);
    if (from === club) return out('1a3d');                         // untested
    // the offer
    const offer = () => {
      c(0x10, 0x006c6060, m.u32(u32(t + 0x6c)), edi, ebx, 0);
      if (eax !== 0) return out('1d0b');                           // untested
      c(0x10, 0x006c23d0, null, edi, ebx, 0);
      if (al()) return out('1d1e');                                // untested
      if (edi !== 0 && c(4, 0x00722030, edi) !== 0) {
        eax = u32(c(4, 0x00722030, edi) + 0x54);
        if (eax !== 0 && i8(m.u8(eax)) >= 0xa) {
          edi = item;
          eax = m.u32(u32(item + 0x14));
          if (i32(eax) > -1) {
            c(8, 0x00404730, m.u32(u32(t + 0x60)), eax);
            c(0xc, 0x0067b830, t, eax, club);
          }
          m.w32(u32(item + 0x14), 0xffffffff);
          m.w16(u32(item + 0x10), 0x19);
          return out('1d62');                                      // untested
        }
      }
      h('1d84');
      esi = item;
      m.w32(u32(item + 0x20), c(0x14, 0x006da2c0, m.u32(u32(t + 0x6c)), edi, ebx, item, 0xffffffff));
      c(0x10, 0x006c6060, m.u32(u32(t + 0x6c)), edi, ebx, 0);
      return out('1d95');
    };
    if (!known()) { h('1a56'); return offer(); }
    const man = c(4, 0x00722010, edi);
    m.w32(s(0x20), man);
    if (man === 0) return out('1a69');                            // untested
    m.w8(s(0x1c), 0xff);
    m.w8(s(0x18), 0xff);
    if (from !== 0) {
      h('1a81');                                                   // untested
      const o = c(8, REG, null, m.u8(0x00d0d314));
      m.w32(s(0x14), o);
      for (const [slot, f, g] of [[0x1c, 0x00613be0, 0x00613c20], [0x18, 0x00613b60, 0x00613ba0]]) {
        c(8, f, o, from);
        if (al()) m.w8(s(slot), 1);
        else { c(8, g, o, from); m.w8(s(slot), al() ? 0 : 0xff); }
      }
    }
    m.w32(s(0x14), u32(-11));
    m.w32(s(0x6c), u32(-11));
    c(0x1c, 0x00697b00, man, club, 0x10, m.u32(s(0x1c)), m.u32(s(0x18)), s(0x14), s(0x6c));
    if (i32(eax) < 0x3e8) {
      m.w32(u32(item + 0x14), 0xffffffff);
      c(0xc, 0x0067b830, t, edi, club);
      return bit('1b2e');
    }
    h('1b63');                                                    // untested
    c(8, 0x0067aee0, t, team);
    m.w32(s(0x6c), c(0x10, 0x0067c630, m.u32(s(0x20)), team, m.u8(item), 0));
    m.w32(s(0x20), c(0xc, 0x00685440, m.u32(u32(team + 0x1c)), s(0x6c), 0));
    if (c(0x10, 0x0069c820, t, s(0x6c), team, 0) === 0) eax = m.u32(s(0x20));
    if (eax !== 0) { m.w32(s(0x10), eax); edi = eax; }
    const mgr = () => c(4, 0x00753030, club);
    if (mgr() !== 0) {
      v(4, vb(m, mgr()), 0x9c);
      c(8, 0x007225e0, null, eax);
      if (al()) {
        h('1bef');                                                // untested
        edi = c(4, 0x007ce5c0, vb(m, mgr()));
        c(8, REG, null, m.u8(0x00d0d314));
        c(8, 0x00615870, eax, club);
        m.w8(s(0x6c), eax);
        c(0xc, 0x006783f0, t, club, m.u32(s(0x6c)));
        if (!al()) { edi = m.u32(s(0x10)); return offer(); }
        ebx = m.u32(club);
        m.w32(s(-4), 1); m.w32(s(-8), 1); m.w32(s(-0xc), 0);
        v(0x10, edi, 0x9c);
        v(0x18, club, 0x30, edi, eax, 0, 1, 1);
        v(0x1c, club, 0x2c, edi, 0x10, 0, 0, 0xffffffff, 0);
        c(0x14, 0x006a1840, t, m.u32(u32(club + 8)), 0xffffffff, 0x12, 0xffffffff);
        const news = c(8, REG, null, m.u8(0x00d0d30e));
        ebx = news;
        c(4, 0x00523410, s(0x28));
        m.w32(s(0x60), 0);
        if (news === 0) return out('1c9a');                        // untested
        c(0x14, 0x0055efc0, s(0x28), club, edi, 3, 0);
        c(0x10, 0x00650040, news, s(0x28), m.u32(s(0x24)), 0xa);
        c(0x14, 0x0064ffd0, news, s(0x28), edi, 0xa, 0);
        return out('1ca0');                                        // untested
      }
      if (mgr() !== 0) return out('1cf1');                         // untested
    } else if (mgr() !== 0) return out('1cf1');                    // untested
    return offer();
  });

  // 007712b0 (a contract's vf 0x20): al the byte +0x12 of its +0x30
  def(0x007712b0, 0, 'u32', (R, t) => {
    const x = R.m.u32(u32(t + 0x30));
    return lo(x, R.m.u8(u32(x + 0x12)));
  });

  // ---- 006853c0 and its callees --------------------------------------------

  // 00677060 (thiscall on a date; a date; ret 4): al 1 when the other is
  // earlier (+6 the year, then +4 the day). esi saved at E-4.
  def(0x00677060, 1, 'u32', (R, t, o) => {
    const m = R.m;
    t = u32(t); o = u32(o);
    saveReg(R, u32(R.sp - 4), 'esi');
    const a = m.u16(u32(o + 6)), b = m.u16(u32(t + 6));
    if (a !== b) { h('7060:year'); return lo(lo16(eaxIn(R), a), a < b ? 1 : 0); }
    const d = m.u16(u32(o + 4));
    return lo(lo16(eaxIn(R), d), i16(d) < m.i16(u32(t + 4)) ? 1 : 0);
  });
  // 00435e90 (thiscall; a date with its byte +8; ret 4): a copy
  def(0x00435e90, 1, 'u32', (R, t, o) => {
    const m = R.m;
    t = u32(t); o = u32(o);
    m.w32(t, DATE_VT);
    m.w16(u32(t + 4), m.u16(u32(o + 4)));
    m.w16(u32(t + 6), m.u16(u32(o + 6)));
    m.w32(t, 0x00add61c);
    m.w8(u32(t + 8), m.u8(u32(o + 8)));
    return t;
  });

  // 0067aa90 (thiscall, this not read; a nation; ret 4): where today lies
  // in the transfer windows of the nation's rules (vf 0x20(1), +0x28,
  // +0x4c: the list +4, the count byte +0xc), al: with the byte +0xbf set 1
  // / 2 / 3 in a window (its last week, its second half, its first), 5
  // outside; without it 2 / 4 / 6 and 0xa. A window: its first and last
  // day (six bytes each, dated by 008069c0), the kind byte +0xc (5 is left
  // out). esp aligned to 8 below ebp (E-4); the SEH record there; S = that
  // - 0x58, the locals named by their offsets from S.
  def(0x0067aa90, 1, 'u32', (R, _, x) => {
    const m = R.m, E = R.sp;
    x = u32(x);
    saveReg(R, u32(E - 4), 'ebp');
    const A = u32(u32(E - 4) & ~7), S = u32(A - 0x58);
    const s = o => u32(S + o);
    const head = m.segments.some(g => g.base === TEB) ? m.u32(TEB) : 0;
    const done = seh(R, A, 0x00a6b198);
    saveReg(R, s(8), 'ebx'); saveReg(R, s(4), 'esi'); saveReg(R, s(0), 'edi');
    let eax = head, esi = x, edi = regIn(R, 'edi');
    const c = (o, f, ecx, ...a) => (eax = u32(C(R, S - o, { ebp: u32(E - 4), ebx: 0, esi, edi, eax }, f, ecx, ...a)));
    const v = (o, p, slot, ...a) => (eax = u32(V(R, S - o, { ebp: u32(E - 4), ebx: 0, esi, edi, eax }, p, slot, ...a)));
    const out = (l, al) => { h(l); done(); return lo(eax, al); };
    if (x === 0) return out('ae76:none', 0xa);                    // untested
    if (v(8, x, 0x20, 1) === 0) return out('ae76:league', 0xa);    // untested
    const own = m.u8(u32(x + 0xbf)) !== 0;
    eax = m.u32(u32(eax + 0x28));
    m.w8(s(0x13), own ? 1 : 0);
    if (eax === 0) return out('ae76:rules', 0xa);                 // untested
    const list = edi = m.u32(u32(eax + 0x4c));
    m.w32(s(0x18), list);
    if (list === 0) return out('ae76:list', 0xa);                 // untested
    c(8, 0x00435e90, s(0x3c), 0x00d54f98);
    m.w32(s(0x54), 0);
    m.w8(s(0x14), 0);
    const last = own ? 5 : 0xa;
    if (own) eax = lo(eax, m.u8(u32(list + 0xc)));
    if (i8(m.u8(u32(list + 0xc))) <= 0) return out('ac9e:empty', last); // untested
    // the two layouts of the four dates: from, to, the middle, the last week
    const from = own ? 0x24 : 0x1c, to = own ? 0x1c : 0x24, mid = own ? 0x34 : 0x2c, week = own ? 0x2c : 0x34;
    const date = (at0, p) => {
      m.w32(s(-4), s(at0));
      m.w32(s(-8), m.u16(TODAY + 2));
      m.w32(s(-0x10), m.u32(p));
      m.w16(s(-0xc), m.u16(u32(p + 4)));
      c(0x14, 0x008069c0, null, m.u32(s(-0x10)), m.u32(s(-0xc)), m.u16(TODAY + 2), s(at0));
    };
    const keep = (at0, p) => { m.w16(s(at0 + 6), m.u16(u32(p + 6))); m.w16(s(at0 + 4), m.u16(u32(p + 4))); };
    // is the date before today (00677060)? (its address passed in eax or ecx)
    const earlier = (o, inEax) => { if (inEax) eax = s(o); c(8, 0x00677060, s(0x3c), s(o)); };
    // today inside the window w?
    const inside = w => {
      if (w === 0) { h('ab42'); return false; }                   // untested
      if (own) {
        v(4, x, 8);
        if (eax === 0x2fd && i8(m.u8(u32(w + 0xd))) > 0) { h('ab5a'); return false; } // untested
      }
      if (m.u8(u32(w + 0xc)) === 5) { h('ab64'); return false; }
      for (const o of [from, to, mid, week]) {
        m.w32(s(o), DATE_VT); m.w16(s(o + 6), 0x76c); m.w16(s(o + 4), 0);
      }
      m.w8(s(0x54), own ? 4 : 8);
      date(from, w);
      edi = u32(w + 6);
      date(to, edi);
      c(8, 0x00975770, s(to), s(from));
      keep(mid, c(8, 0x009761a0, s(from), u32(Math.trunc(i32(eax) / 2))));
      keep(week, c(8, 0x009762d0, s(to), 7));
      earlier(from, true);
      if ((eax & 0xff) !== 0) {
        // 00607e40 (game-day-md1.js returns its al only) with eax in full
        const e = eax;
        const al = c(8, 0x00607e40, s(0x3c), s(to));
        eax = lo(lo16(e, m.u16(s(to + (m.u16(s(to + 6)) !== m.u16(s(0x42)) ? 6 : 4)))), al);
        if ((eax & 0xff) !== 0) return true;
        h('ac71:after');
      } else h('ac71:before');
      for (const o of [from, to, mid, week]) m.w32(s(o), DATE_VT);
      m.w8(s(0x54), 0);
      return false;
    };
    esi = DATE_VT;
    for (;;) {
      edi = m.u32(s(0x18));
      edi = v(8, u32(edi + 4), 0x24, m.u32(s(0x14)));
      if (inside(edi)) break;
      const al = (m.u8(s(0x14)) + 1) & 0xff;
      eax = lo(eax, al);
      m.w8(s(0x14), al);
      if (!(i8(al) < i8(m.u8(u32(m.u32(s(0x18)) + 0xc))))) return out('ac9e:none-' + last, last);
    }
    earlier(week, true);
    if ((eax & 0xff) !== 0) return out(own ? 'acc6' : 'ae9e', own ? 1 : 2);
    earlier(mid, false);
    const late = (eax & 0xff) !== 0;
    if (own) {
      h('acdc:' + late);
      done();
      return u32(lo(eax, late ? 0xff : 0) + 3);                   // (the sum carries out of al)
    }
    return out('aeb4:' + late, late ? 4 : 6);
  });

  // 006853c0 (thiscall): the byte +0x11d of each nation (the two lists of
  // [00d54ef4]) from 0067aa90. ebx, esi, edi at E-4..E-0xc.
  def(0x006853c0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, ALL = 0x00d54ef4;
    t = u32(t);
    saveReg(R, u32(E - 4), 'ebx');
    if (m.u32(ALL) === 0) { h('53cb'); return eaxIn(R); }         // untested
    let eax = m.u32(u32(m.u32(m.u32(ALL)) + 8)), edi = regIn(R, 'edi');
    saveReg(R, u32(E - 8), 'esi');
    if (i32(eax) <= 0) { h('53d7'); return eax; }                 // untested
    saveReg(R, u32(E - 0xc), 'edi');
    for (let i = 0; i < i32(eax); i++) {
      const a = m.u32(ALL), rg = () => ({ ebx: t, esi: i, edi });
      if (i < i32(m.u32(u32(a + 0x14)))) edi = u32(V(R, E - 0x14, rg(), u32(a + 0xc), 0x24, i));
      else { h('5400'); edi = u32(V(R, E - 0x14, rg(), m.u32(a), 0x24, i)); }
      if (edi !== 0) m.w8(u32(edi + 0x11d), C(R, E - 0x14, rg(), 0x0067aa90, t, edi));
      else h('5414');                                             // untested
      eax = m.u32(u32(m.u32(m.u32(ALL)) + 8));
    }
    return eax;
  });

  // 0074b440 (vf 4 of a news record; a stream; ret 4): the record's head
  // written to the stream (its kind byte +8, the date +0xc by its vf 0xc,
  // the number +0x18, the word +0x1e, the bytes +0x1c, +0x1d), then its vf
  // 0x58; al 0 at the first failure. esi, edi saved at E-4, E-8.
  def(0x0074b440, 1, 'u32', (R, t, st) => {
    const m = R.m, E = R.sp;
    t = u32(t); st = u32(st);
    saveReg(R, u32(E - 4), 'esi'); saveReg(R, u32(E - 8), 'edi');
    const rg = { esi: t, edi: st };
    let eax;
    const put = (f, v) => { eax = u32(C(R, E - 0x10, rg, f, st, v)); return (eax & 0xff) !== 0; };
    if (!put(0x00974400, m.u8(u32(t + 8)))
      || ((eax = u32(V(R, E - 0x10, rg, u32(t + 0xc), 0xc, st))) & 0xff) === 0
      || !put(0x00974440, m.u32(u32(t + 0x18))) || !put(0x00974410, m.u16(u32(t + 0x1e)))
      || !put(0x00974400, m.u8(u32(t + 0x1c))) || !put(0x00974400, m.u8(u32(t + 0x1d)))) {
      h('b4aa');                                                  // untested
      return lo(eax, 0);
    }
    return u32(V(R, E - 0x10, rg, t, 0x58, st));
  });

  const API = { PORTS: P, SPEC, HIT };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.CMGameDayShn = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
