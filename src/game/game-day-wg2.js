// W2-WG2: the world-side getters on the way from create_squad (00964720)
// to the AI squad selection (0096f380) (docs/game-day.md, W2-WG2 section),
// ported from cm0304.exe 4.1.5 by its disassembly.
//
//   0076d7f0  ACTUAL_PLAYER thunk (+0xcc-based) to 00760410
//   00760410  a person's standing at a club (its first entry, the person's
//             club, the contract list 00d54fb4)
//   00785670  the contract list's entry for (person id, club) (bsearch,
//             comparator 00785520)
//   0053e400 / 0053e420 / 0053e440  a club group's entry 0 / 1 / 2
//   00771220 .. 00771430  ACTUAL_NON_PLAYER's small getters (the match
//             manager's attributes)
//   00612b90 / 00612bd0  two shorts of a table row by the club's id
//   00535bd0, 007530c0  a club record's relationships (count, element)
//
// Conventions as in game-day-wg.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's
// esp for the call (`at` / `vat` of game-rules-base.js) with the
// callee-saved registers the original holds then (R.regs); this
// function's own saves are written from the register shadow. Branches the
// day of save 222 does not take are ported from the disassembly and marked
// "untested".
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat, withRegs, saveReg } = B;

  const u32 = v => v >>> 0;
  const lo = (r, b) => u32((r & ~0xff) | (b & 0xff));
  // a result set in al / ax only: the rest of eax is what it held at entry
  // (R.regs.eax, when the caller knows it; else 0)
  const keepHi = (R, mask, v) => {
    const e = R.regs && R.regs.eax !== undefined && R.regs.eax !== null ? R.regs.eax : 0;
    return u32((e & ~mask) | (v & mask));
  };

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  const C = (R, sp, regs, addr, ecx, ...args) => withRegs(R, regs, () => at(R, u32(sp), addr, ecx, ...args));
  const V = (R, sp, regs, obj, slot, ...args) => withRegs(R, regs, () => vat(R, u32(sp), u32(obj), slot, ...args));

  // a thunk: this minus its offset (the dword at this - 4) minus k, then a
  // tail jump to `to` with the same stack
  function offThunk(a, args, ret, k, to) {
    def(a, args, ret, (R, c, ...x) => R.call(to, u32(c - R.m.u32(u32(c - 4)) - k), ...x));
  }

  // ---- 0053e400 / 0053e420 / 0053e440 ----------------------------------------
  // (thiscall on a club group): with more than k entries (the count byte
  // +0x9c, unsigned), the entry k of the list +0x94 (its vf +0x24 (k), a
  // call: the argument pushed at E-4, the callee entered at E-8); else 0
  for (const [a, k] of [[0x0053e400, 0], [0x0053e420, 1], [0x0053e440, 2]]) {
    def(a, 0, 4, (R, g) => {
      if (!(R.m.u8(u32(g + 0x9c)) > k)) return 0;
      return u32(vat(R, u32(R.sp - 8), u32(g + 0x94), 0x24, k));
    });
  }

  // ---- 00785670 and its comparator 00785520 ----------------------------------
  // 00785520 (cdecl; &key pointer, &element pointer): both point to records
  // { +0 dword a, +4 object b, +8 signed byte c }. Different a: 1 when the
  // key's a is 0 (setne: eax was 0), -1 when the element's is, else the
  // difference of their +8 dwords. Same a: with both b set, the difference
  // of the b's +8 dwords when not 0; then with both c >= 1, element c - key
  // c; else 0.
  def(0x00785520, 2, 4, (R, _, pk, pe) => {
    const m = R.m;
    const k = m.u32(u32(pk)), e = m.u32(u32(pe));
    const ka = m.u32(k), ea = m.u32(e);
    if (ka !== ea) {
      if (ka === 0) return ea !== 0 ? 1 : 0;                                // untested
      if (ea === 0) return 0xffffffff;                                       // untested
      return u32(m.u32(u32(ka + 8)) - m.u32(u32(ea + 8)));
    }
    const kb = m.u32(u32(k + 4));
    if (kb === 0) return 0;                                                  // untested
    const eb = m.u32(u32(e + 4));
    if (eb === 0) return 0;                                                  // untested
    const d = u32(m.u32(u32(kb + 8)) - m.u32(u32(eb + 8)));
    if (d !== 0) return d;
    const kc = m.i8(u32(k + 8));
    if (kc < 1) return 0;
    const ec = m.i8(u32(e + 8));                                             // untested from here
    if (ec < 1) return 0;
    return u32(ec - kc);
  });
  // 00785670 (thiscall on a sorted pointer list: +4 base, +8 count; a, b;
  // ret 8): the record { a, b, c = -1 } in the frame (E-0xc .. E-4, its
  // address at E-0x10), msvcr71 bsearch over the list (width 4, 00785520;
  // called from E-0x28) and the pointer found, or 0
  def(0x00785670, 2, 4, (R, l, a, b) => {
    const m = R.m, E = R.sp;
    l = u32(l);
    m.w32(u32(E - 0x10), u32(E - 0xc));
    m.w32(u32(E - 0xc), u32(a));
    m.w32(u32(E - 8), u32(b));
    m.w8(u32(E - 4), 0xff);
    const base = m.u32(u32(l + 4));
    if (base === 0) return 0;                                                // untested
    const hit = u32(at(R, u32(E - 0x28), 0x00a400a6, null, u32(E - 0x10), base, m.u32(u32(l + 8)), 4, 0x00785520));
    if (hit === 0) return 0;                                                 // untested
    return m.u32(hit);
  });

  // ---- 00760410 --------------------------------------------------------------
  // (thiscall on an ACTUAL_PLAYER's +0xcc part; club, flag; ret 8). ebx, esi
  // saved (E-4, E-8); ebx the club, esi this. The person is the virtual
  // base seen through this - 0xb0 (P), its vf +0x60 the person's club.
  //  - no club: 0;
  //  - with the flag and this - 0x7c's club group's (0074d2f0) first entry
  //    (0053e400) the club: the byte this - 0x3c;
  //  - the person's club's (vf +0x60) first entry (entry 0 of its +0x94
  //    list, count byte +0x9c) is the club: 10;
  //  - then edi saved (E-0xc) and the contract list 00d54fb4's entry for
  //    (the person's id (007ce5c0), club) (00785670). Without one: with
  //    vf +0x140 set and a club whose entry 1 or 2 (0053e420 / 0053e440)
  //    is the club, 10; else 5 when its entry 1 is the club, else 0. With
  //    one: 5 when the person's club's entry 1 is the club and the
  //    contract's byte +8 is below 5, its byte +8 (sign-extended) when
  //    it is the club, else the byte +8 (al).
  // eax keeps the original's high bytes where al alone is set.
  def(0x00760410, 2, 1, (R, s, club, flag) => {
    const m = R.m, E = R.sp;
    s = u32(s); club = u32(club);
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'esi');
    if (club === 0) return keepHi(R, 0xff, 0);                               // untested
    const r1 = Object.assign({}, R.regs, { ebx: club, esi: s });
    let eax;
    if ((flag & 0xff) !== 0 && m.u32(u32(s - 0x7c)) !== 0) {
      eax = u32(C(R, u32(E - 0xc), r1, 0x0074d2f0, m.u32(u32(s - 0x7c))));
      if (eax !== 0) {
        const g = u32(C(R, u32(E - 0xc), r1, 0x0074d2f0, m.u32(u32(s - 0x7c))));
        eax = u32(C(R, u32(E - 0xc), r1, 0x0053e400, g));
        if (eax === club) return lo(eax, m.u8(u32(s - 0x3c)));
      }
    }
    const pb = () => u32(s - 0xb0 + m.u32(u32(m.u32(u32(s - 0xb0)) + 4)));
    const pclub = (sp, rg) => u32(V(R, sp, rg, pb(), 0x60));
    eax = pclub(u32(E - 0xc), r1);
    if (eax !== 0) {
      const c = pclub(u32(E - 0xc), r1);
      eax = m.u8(u32(c + 0x9c)) !== 0 ? u32(V(R, u32(E - 0x10), r1, u32(c + 0x94), 0x24, 0)) : 0;
      if (eax === club) return lo(eax, 0xa);
    }
    saveReg(R, u32(E - 0xc), 'edi');
    const list = m.u32(0x00d54fb4);
    const r2 = Object.assign({}, r1, { edi: list });
    m.w32(u32(E - 0x10), club);
    const id = u32(C(R, u32(E - 0x14), r2, 0x007ce5c0, pb()));
    const ct = u32(C(R, u32(E - 0x18), r2, 0x00785670, list, id, club));
    const r3 = Object.assign({}, r1, { edi: ct });
    if (ct === 0) {
      eax = u32(V(R, u32(E - 0x10), r3, pb(), 0x140));                      // untested from here
      if ((eax & 0xff) !== 0) {
        eax = pclub(u32(E - 0x10), r3);
        if (eax !== 0) {
          eax = u32(C(R, u32(E - 0x10), r3, 0x0053e420, pclub(u32(E - 0x10), r3)));
          if (eax === club) return lo(eax, 0xa);
          eax = u32(C(R, u32(E - 0x10), r3, 0x0053e440, pclub(u32(E - 0x10), r3)));
          if (eax === club) return lo(eax, 0xa);
        }
      }
      eax = pclub(u32(E - 0x10), r3);
      if (eax !== 0) {
        eax = u32(C(R, u32(E - 0x10), r3, 0x0053e420, pclub(u32(E - 0x10), r3)));
        if (eax === club) return lo(eax, 5);
      }
      return lo(eax, 0);
    }
    eax = pclub(u32(E - 0x10), r3);
    if (eax !== 0) {
      const c = pclub(u32(E - 0x10), r3);
      eax = m.u8(u32(c + 0x9c)) > 1 ? u32(V(R, u32(E - 0x14), r3, u32(c + 0x94), 0x24, 1)) : 0;
      if (eax === club) {
        const b = m.i8(u32(ct + 8));
        return b < 5 ? 5 : u32(b);
      }
    }
    return lo(eax, m.u8(u32(ct + 8)));
  });
  // 0076d7f0: ACTUAL_PLAYER's thunk (this minus its offset plus 0xcc) to
  // 00760410
  offThunk(0x0076d7f0, 2, 1, -0xcc, 0x00760410);

  // ---- ACTUAL_PLAYER's +0xcc part: small getters and their thunks ----------
  // (thiscall on the +0xcc part; the fields are below it). al-only results
  // keep eax's high bytes as at entry (keepHi).
  for (const [a, off] of [[0x00726440, 0x20], [0x00726630, 0x8e], [0x00726650, 0x8f], [0x00726670, 0x8d],
    [0x007266b0, 0x88], [0x00726720, 0x78]]) {
    def(a, 0, 1, (R, c) => keepHi(R, 0xff, R.m.u8(u32(c - off))));
  }
  // lea eax / mov eax
  def(0x00726560, 0, 4, (R, c) => u32(c - 0x18));
  def(0x007266d0, 0, 4, (R, c) => u32(c - 0x84));
  def(0x00726740, 0, 4, (R, c) => u32(c - 0x74));
  def(0x00726780, 0, 4, (R, c) => R.m.u32(u32(c - 0x38)));
  // the thunks: this minus its offset plus 0xcc, a tail jump
  for (const [a, args, ret, to] of [
    [0x0076d800, 0, 1, 0x00726440], [0x0076d8b0, 0, 4, 0x00726560], [0x0076d900, 0, 4, 0x0075f0d0],
    [0x0076d910, 0, 1, 0x00726610], [0x0076d920, 0, 1, 0x00726630], [0x0076d930, 0, 1, 0x00726650],
    [0x0076d940, 0, 1, 0x00726670], [0x0076d990, 0, 1, 0x007266b0], [0x0076d9a0, 0, 4, 0x007266d0],
    [0x0076d9e0, 0, 1, 0x00726720], [0x0076d9f0, 0, 4, 0x00726740], [0x0076da00, 1, 4, 0x0075f8d0],
    [0x0076da20, 0, 4, 0x00726780]]) offThunk(a, args, ret, -0xcc, to);

  // ACTUAL_PLAYER's own getters: 0076d310 .. 0076d350 the shorts +0x14,
  // +0x16, +0x12, +0xe (ax only); 0076d3d0 .. 0076d6c0 this's vf +0x18
  // with a constant (pushed at E-4, the callee entered at E-8), as
  // game-matchday-b5.js ports their neighbours
  for (const [a, off] of [[0x0076d310, 0x14], [0x0076d320, 0x16], [0x0076d340, 0x12], [0x0076d350, 0xe]]) {
    def(a, 0, 2, (R, c) => keepHi(R, 0xffff, R.m.u16(u32(c + off))));
  }
  for (const [a, k] of [[0x0076d3d0, 6], [0x0076d3e0, 7], [0x0076d440, 0x2f], [0x0076d4a0, 0x39],
    [0x0076d560, 0x34], [0x0076d570, 0x35], [0x0076d580, 0x25], [0x0076d5e0, 0x33], [0x0076d630, 0x26],
    [0x0076d640, 0x32], [0x0076d670, 0x29], [0x0076d6c0, 0x2a]]) {
    def(a, 0, 4, (R, c) => u32(vat(R, u32(R.sp - 8), u32(c), 0x18, k)));
  }
  // 0076dab0: 1 when the byte at -0x60 has bit 0 or 2 set, else 0 (al)
  def(0x0076dab0, 0, 1, (R, c) => keepHi(R, 0xff, (R.m.u8(u32(c - 0x60)) & 5) !== 0 ? 1 : 0));

  // ---- ACTUAL_NON_PLAYER's small getters (vf 3, 4, 7, 39) ---------------------
  // mov ax / mov al: the high bytes are what eax held before the call
  // (R.regs.eax when the caller knows it; else 0: the callers use the low
  // part only)
  def(0x00771220, 0, 2, (R, c) => keepHi(R, 0xffff, R.m.u16(u32(c + 0xa))));
  def(0x00771230, 0, 2, (R, c) => keepHi(R, 0xffff, R.m.u16(u32(c + 8))));
  def(0x00771240, 0, 4, (R, c) => R.m.u32(u32(c + 0x30)));
  def(0x00771430, 0, 1, (R, c) => keepHi(R, 0xff, R.m.u8(u32(c + 0x12))));

  // ---- 00612b90 / 00612bd0 ---------------------------------------------------
  // (thiscall on a table: +8 rows of 0x44 bytes, +0x14 -> a pointer to
  // the object whose +8 is the highest index; club; ret 4): the short +8 /
  // +0x18 of the row by the club's id (+8, 0 .. highest); 0x128e (4750)
  // otherwise. ax only: the high half is the row address's, else the id's
  // (0 without a club)
  for (const [a, off] of [[0x00612b90, 8], [0x00612bd0, 0x18]]) {
    def(a, 1, 2, (R, t, club) => {
      const m = R.m;
      club = u32(club);
      const dflt = v => u32((v & 0xffff0000) | 0x128e);
      if (club === 0) return dflt(0);                                        // untested
      const id = m.u32(u32(club + 8));
      if ((id | 0) < 0) return dflt(id);                                     // untested
      if ((id | 0) > m.i32(u32(m.u32(m.u32(u32(t + 0x14))) + 8))) return dflt(id);   // untested
      const rows = m.u32(u32(t + 8));
      if (rows === 0) return dflt(id);                                       // untested
      const r = u32(Math.imul(id, 0x44) + rows);
      if (r === 0) return dflt(0);                                           // untested
      return u32((r & 0xffff0000) | m.u16(u32(r + off)));
    });
  }

  // ---- a club record's relationships -----------------------------------------
  // 00535bd0: the count byte +0x6c (al; eax's high bytes as at entry)
  def(0x00535bd0, 0, 1, (R, c) => keepHi(R, 0xff, R.m.u8(u32(c + 0x6c))));
  // 007530c0 (ret 4): the list +0x64's vf +0x1c (a tail jump, same stack)
  def(0x007530c0, 1, 4, (R, c, i) => vat(R, R.sp, u32(c + 0x64), 0x1c, i));

  // ---- small leaves of the AI squad selection 0096f380 (piece 0) ------------
  // 00a401f6: msvcr71 calloc through its import thunk (the oracle's
  // stand-in: zeroed bytes from the game heap)
  def(0x00a401f6, 2, 4, (R, _, k, n) => u32(R.m.calloc(u32(k), u32(n))));
  // 005df5a0 (thiscall; size, zero flag (byte); ret 8): calloc(size, 1)
  // with the flag, else malloc(size); on failure with size not 0 the
  // object's 00973fe0 and again. ebx, esi, edi saved (E-4 .. E-0xc).
  def(0x005df5a0, 2, 4, (R, o, n, z) => {
    const E = R.sp;
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'esi');
    saveReg(R, u32(E - 0xc), 'edi');
    n = u32(n);
    const rg = Object.assign({}, R.regs, { esi: n, edi: u32(o) });
    if (R.regs && R.regs.ebx !== undefined && R.regs.ebx !== null) rg.ebx = lo(R.regs.ebx, z);
    for (;;) {
      const p = (z & 0xff) !== 0
        ? u32(C(R, u32(E - 0x18), rg, 0x00a401f6, null, n, 1))
        : u32(C(R, u32(E - 0x14), rg, 0x00a401f0, null, n));
      if (p !== 0 || n === 0) return p;
      C(R, u32(E - 0x10), rg, 0x00973fe0, u32(o));                          // untested
    }
  });
  // 008c6910 MATCH::rand_range_logged (thiscall on a MATCH_PERSON; a, b;
  // ret 8): lo + a draw below hi - lo of its match's RANDOM (+0x68), lo /
  // hi the smaller / larger argument; logged (vf +4) when the logger is on.
  // ebx (the match), esi, edi (lo) saved at E-4, E-8, E-0xc.
  def(0x008c6910, 2, 4, (R, p, a, b) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'ebx');
    const mt = m.u32(u32(p + 0x68));
    saveReg(R, u32(E - 8), 'esi');
    saveReg(R, u32(E - 0xc), 'edi');
    let hi = b | 0, low = a | 0;
    if (hi < low) { const t = hi; hi = low; low = t; }
    const rg = Object.assign({}, R.regs, { ebx: mt, edi: u32(low) });
    const v = u32(C(R, u32(E - 0x14), rg, 0x00982790, u32(mt + 0x427b8), u32(hi - low)) + low);
    const log = m.u32(u32(mt + 0x427a8));
    if (log !== 0) V(R, u32(E - 0x14), Object.assign({}, rg, { esi: v }), log, 4, v);   // untested
    return v;
  });
  // 00428140 (stdcall; fixtures, a, b, c; ret 0x10): the fixtures' 007d71c0
  // (a, b, c, 0, 0, 1), entered at E-0x1c
  def(0x00428140, 4, 4, (R, _, f, a, b, c) => u32(at(R, u32(R.sp - 0x1c), 0x007d71c0, u32(f), a, b, c, 0, 0, 1)));
  // 00428170 (stdcall; key, object; ret 8): the object's vf +0x110 (key),
  // its 007c3e50 (key, 0), and that entry's signed byte +6 when above 0;
  // -1 otherwise. esi (the key) saved at E-4.
  def(0x00428170, 2, 4, (R, _, k, o) => {
    const m = R.m, E = R.sp;
    o = u32(o);
    if (o === 0) return 0xffffffff;                                          // untested
    saveReg(R, u32(E - 4), 'esi');
    const rg = Object.assign({}, R.regs, { esi: u32(k) });
    const t = u32(V(R, u32(E - 0xc), rg, o, 0x110, k));
    if (t === 0) return 0xffffffff;                                          // untested
    const e = u32(C(R, u32(E - 0x10), rg, 0x007c3e50, t, k, 0));
    if (e === 0) return 0xffffffff;                                          // untested
    const v = m.i8(u32(e + 6));
    return v > 0 ? u32(v) : 0xffffffff;
  });
  // 00401200 (thiscall on a date; other; ret 4): 1 when the shorts +6 and
  // +4 are equal, else 0
  def(0x00401200, 1, 4, (R, d, o) => {
    const m = R.m;
    if (m.u16(u32(d + 6)) !== m.u16(u32(o + 6))) return 0;
    return m.u16(u32(d + 4)) === m.u16(u32(o + 4)) ? 1 : 0;
  });

  // the SEH record of a frame (handler at E-8, state E-4, the old head at
  // E-0xc), as game-day-mb.js writes it
  const TEB = 0x0efe0000;
  function seh(R, E, handler) {
    const m = R.m;
    m.w32(u32(E - 4), 0xffffffff);
    m.w32(u32(E - 8), handler);
    if (!m.segments.some(g => g.base === TEB)) return () => {};
    m.w32(u32(E - 0xc), m.u32(TEB));
    m.w32(TEB, u32(E - 0xc));
    return () => m.w32(TEB, m.u32(u32(E - 0xc)));
  }
  const vbase = (m, o) => u32(o + 4 + m.u32(u32(m.u32(u32(o + 4)) + 4)));
  const div0 = (a, b) => { const q = a / b; return (q < 0 ? Math.ceil(q) : Math.floor(q)) | 0; };
  const s16 = v => (v << 16) >> 16;

  // 00967fc0 (thiscall on the MATCH_MANAGER; list, check, -, out, skip,
  // nskip (byte), n (short), rating out; ret 0x20): the players of list[0
  // .. n) that are set, fit (a person (00722050) with vf +0x168(0) below
  // 3000 only when the manager's +0x878 bit 0 is set), are not among
  // skip[0 .. nskip) and, with `check`, pass their vf +0x74 (club, check +
  // 0x24, check, &flag, 0) are appended to out; with a rating out, the
  // appended persons' (vf +0xd0) * 10 + vf +0x10 / 50 + vf +0xc / 50 + vf
  // +4, over 4, is summed into it, then averaged over them plus 10 for each
  // above 150. ax: how many were appended. Frame: the SEH record (handler
  // 00a87df0, state E-4), a local STRING at E-0x18 (0097ac30 ... 0097acb0),
  // this at E-0x20, the count above 150 at E-0x24, the flag byte at E-0x25;
  // ebp, edi, ebx, esi saved (E-0x2c, E-0x30, E-0x34, E-0x38). The argument
  // slots are reused: E+4 the countdown, E+0x1c the cursor, E+0x20 the
  // count appended.
  def(0x00967fc0, 8, 2, (R, g, list, check, _a3, out, skip, nskip, n, rate) => {
    const m = R.m, E = R.sp;
    g = u32(g); out = u32(out); skip = u32(skip); rate = u32(rate);
    const done = seh(R, E, 0x00a87df0);
    saveReg(R, u32(E - 0x2c), 'ebp');
    m.w32(u32(E - 0x20), g);
    saveReg(R, u32(E - 0x30), 'edi');
    const L = u32(E - 0x18);
    C(R, u32(E - 0x34), {}, 0x0097ac30, L);
    m.w32(L, 0x00ab53f8);
    let ebp = 0;
    m.w32(u32(E - 4), 0);
    m.w32(u32(E - 0x24), 0);
    m.w8(u32(E - 0x25), 0);
    if (rate !== 0) m.w32(rate, 0);
    const cnt = s16(n);
    m.w32(u32(E + 0x20), 0);
    if (cnt > 0) {
      saveReg(R, u32(E - 0x34), 'ebx');
      saveReg(R, u32(E - 0x38), 'esi');
      m.w32(u32(E + 0x1c), u32(list));
      m.w32(u32(E + 4), cnt & 0xffff);
      for (;;) {
        const esi = m.u32(m.u32(u32(E + 0x1c)));
        const rg = (ebx, ex) => Object.assign({}, R.regs, { ebp, edi: rate, ebx, esi }, ex || {});
        const take = () => {
          if (esi === 0) return;                                             // untested
          if (u32(C(R, u32(E - 0x3c), rg(skip), 0x00722050, vbase(m, esi))) !== 0) {
            const v = s16(V(R, u32(E - 0x40), rg(skip), esi, 0x168, 0));
            if (v < 0xbb8 && (m.u8(u32(g + 0x878)) & 1) === 0) return;
          }
          if (skip !== 0) {
            const k = s16(m.i8(u32(E + 0x18)));
            for (let i = 0; i < k; i = s16(i + 1)) if (esi === m.u32(u32(skip + 4 * i))) return;
          }
          if (u32(check) !== 0) {
            const club = m.u32(u32(m.u32(u32(g + 0x6c)) + 0x4a8));
            const ok = V(R, u32(E - 0x50), rg(skip), esi, 0x74, club, u32(check + 0x24), u32(check), u32(E - 0x25), 0);
            if ((ok & 0xff) === 0) return;
          }
          const k = m.i16(u32(E + 0x20));
          m.w32(u32(out + 4 * k), m.u32(m.u32(u32(E + 0x1c))));
          m.w32(u32(E + 0x20), u32(m.u32(u32(E + 0x20)) + 1));
          if (rate === 0) return;
          if (u32(C(R, u32(E - 0x3c), rg(skip), 0x00722050, vbase(m, esi))) === 0) return;   // untested
          ebp++;
          let s = Math.imul((V(R, u32(E - 0x3c), rg(skip), esi, 0xd0) << 24) >> 24, 5);
          s = (div0(s16(V(R, u32(E - 0x3c), rg(s), esi, 0x10)), 50) + s * 2) | 0;
          s = (s + div0(s16(V(R, u32(E - 0x3c), rg(s), esi, 0xc)), 50)) | 0;
          const q = div0((s16(V(R, u32(E - 0x3c), rg(s), esi, 4)) + s) | 0, 4);
          m.w32(rate, u32(m.i32(rate) + q));
          if (q > 0x96) m.w32(u32(E - 0x24), u32(m.u32(u32(E - 0x24)) + 1));
        };
        take();
        m.w32(u32(E + 0x1c), u32(m.u32(u32(E + 0x1c)) + 4));
        const left = u32(m.u32(u32(E + 4)) - 1);
        m.w32(u32(E + 4), left);
        if (left === 0) break;
      }
    }
    if (rate !== 0 && ebp !== 0) {
      m.w32(rate, u32(div0(m.i32(rate), ebp) + Math.imul(m.i32(u32(E - 0x24)), 10)));
    }
    m.w32(L, 0x00ab53f8);
    m.w32(u32(E - 4), 1);
    const r1 = Object.assign({}, R.regs, { ebp, edi: rate });
    C(R, u32(E - 0x34), r1, 0x009c58d0, L);
    m.w32(u32(E - 4), 0xffffffff);
    const r = u32(C(R, u32(E - 0x34), r1, 0x0097acb0, L));
    done();
    return u32((r & 0xffff0000) | m.u16(u32(E + 0x20)));
  });

  // 009670c0 (thiscall on the MATCH_MANAGER; list, n (short); ret 8): for k
  // = 0, 1, 2 the player of list[0 .. n) with the highest vf +0x10 + vf
  // +0xc (16 bits, signed, above -10000), not one picked for a smaller k:
  // +0xd38 + 4k the player (0 when none), +0x7ec + 4k its person's vf +8
  // (the id; -1 when none). Frame: this at E-0x18, the best values (shorts
  // E-0x14 ..) and indices (E-0xc ..); ebx (k), ebp (the player), esi
  // (i), edi saved at E-0x1c .. E-0x28. di takes vf +0x10's ax and then
  // the whole eax of vf +0xc is added to edi.
  def(0x009670c0, 2, 4, (R, g, list, n) => {
    const m = R.m, E = R.sp;
    g = u32(g); list = u32(list);
    for (const [k, r] of [[0x1c, 'ebx'], [0x20, 'ebp'], [0x24, 'esi'], [0x28, 'edi']]) saveReg(R, u32(E - k), r);
    m.w32(u32(E - 0x18), g);
    const N = s16(n);
    let ebp = R.regs ? R.regs.ebp : undefined, esi = 0, eax = 0;
    const BV = k => u32(E - 0x14 + 2 * k), BI = k => u32(E - 0xc + 4 * k);
    for (let k = 0; k < 3; k++) {
      esi = 0;
      m.w16(BV(k), 0xd8f0);
      m.w32(BI(k), 0xffffffff);
      for (; esi < N; esi++) {
        ebp = m.u32(u32(list + 4 * esi));
        if (ebp === 0) continue;
        if (k === 1 && m.u32(BI(0)) === esi) continue;
        if (k === 2 && (m.u32(BI(0)) === esi || m.u32(BI(1)) === esi)) continue;
        const rg = Object.assign({}, R.regs, { ebx: k, ebp, esi, edi: u32(N) });
        const a = u32(V(R, u32(E - 0x2c), rg, ebp, 0x10));
        let edi = u32((N & 0xffff0000) | (a & 0xffff));
        rg.edi = edi;
        eax = u32(V(R, u32(E - 0x2c), rg, ebp, 0xc));
        edi = u32(edi + eax);
        if (s16(edi) > m.i16(BV(k))) {
          m.w32(BI(k), esi);
          m.w16(BV(k), edi & 0xffff);
        }
      }
      const i = m.i32(BI(k));
      if (i > -1) {
        const p = m.u32(u32(list + 4 * i));
        m.w32(u32(g + 0xd38 + 4 * k), p);
        const rg = Object.assign({}, R.regs, { ebx: k, ebp, esi, edi: u32(N) });
        eax = u32(V(R, u32(E - 0x2c), rg, vbase(m, p), 8));
        m.w32(u32(g + 0x7ec + 4 * k), eax);
      } else {
        m.w32(u32(g + 0xd38 + 4 * k), 0);                                     // untested
        m.w32(u32(g + 0x7ec + 4 * k), 0xffffffff);
        eax = i;
      }
    }
    return u32(eax);
  });

  // 009671c0 (thiscall on the MATCH_MANAGER; list, -, n (short); ret 0xc):
  // the player of list[0 .. n) with the highest vf +0x1a4, plus a draw in
  // -5 .. 5 (008c6910) for each whose person's +8 % 20 is above the
  // manager's record's (007220b0 of +0x788) vf +0x5c (al); the first
  // wins ties; 0 when none. Frame: the best (E-0xc), its value (E-8), i
  // (E-4); ebp (this), ebx, esi (the player), edi (its value) saved at
  // E-0x10 .. E-0x1c.
  def(0x009671c0, 3, 4, (R, g, list, _a2, n) => {
    const m = R.m, E = R.sp;
    g = u32(g); list = u32(list);
    const N = s16(n);
    saveReg(R, u32(E - 0x10), 'ebp');
    m.w32(u32(E - 0xc), 0);
    m.w32(u32(E - 8), 0);
    m.w32(u32(E - 4), 0);
    if (N <= 0) return 0;                                                    // untested
    saveReg(R, u32(E - 0x14), 'ebx');
    saveReg(R, u32(E - 0x18), 'esi');
    saveReg(R, u32(E - 0x1c), 'edi');
    let ebx = R.regs ? R.regs.ebx : undefined;
    for (;;) {
      const i = m.i32(u32(E - 4));
      const esi = m.u32(u32(list + 4 * i));
      if (esi !== 0) {
        const rg = () => Object.assign({}, R.regs, { ebp: g, ebx, esi });
        let edi = u32(V(R, u32(E - 0x20), rg(), esi, 0x1a4));
        const r2 = () => Object.assign(rg(), { edi });
        const who = m.u32(u32(g + 0x788));
        if (who !== 0 && u32(C(R, u32(E - 0x20), r2(), 0x007220b0, who)) !== 0) {
          const rec = u32(C(R, u32(E - 0x20), r2(), 0x007220b0, m.u32(u32(g + 0x788))));
          ebx = m.u32(u32(vbase(m, esi) + 8));
          const a = (V(R, u32(E - 0x20), r2(), rec, 0x5c) << 24) >> 24;
          const rem = (m.i32(u32(vbase(m, esi) + 8)) % 20) | 0;
          ebx = 0x14;
          if (a < rem) edi = u32(edi + C(R, u32(E - 0x28), r2(), 0x008c6910, g, 0xfffffffb, 5));
        }
        if (m.u32(u32(E - 0xc)) === 0 || (edi | 0) > m.i32(u32(E - 8))) {
          m.w32(u32(E - 8), edi);
          m.w32(u32(E - 0xc), esi);
        }
      }
      const j = u32(m.u32(u32(E - 4)) + 1);
      m.w32(u32(E - 4), j);
      if (!((j | 0) < N)) break;
    }
    return m.u32(u32(E - 0xc));
  });

  // 00968200 (stdcall; drop, ndrop (short), list, &count (short); ret
  // 0x10): the entries of list[0 .. count) found in drop[0 .. ndrop) are
  // removed, each replaced by the last entry (count - 1; the replacement is
  // checked again). esi, ebx, ebp, edi saved at E-4 .. E-0x10.
  def(0x00968200, 4, 4, (R, _, drop, nd, list, cnt) => {
    const m = R.m, E = R.sp;
    drop = u32(drop); list = u32(list); cnt = u32(cnt);
    saveReg(R, u32(E - 4), 'esi');
    let ecx = 0;
    if (!(m.i16(cnt) > 0)) return keepHi(R, 0, 0);                           // untested (eax as at entry)
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'ebp');
    saveReg(R, u32(E - 0x10), 'edi');
    const K = s16(nd);
    let eax = 0;
    do {
      eax = 0;
      if (K > 0) {
        const v = m.u32(u32(list + 4 * ecx));
        for (; eax < K; eax++) {
          if (v === m.u32(u32(drop + 4 * eax))) {
            const c = m.i16(cnt);
            m.w32(u32(list + 4 * ecx), m.u32(u32(list + 4 * (c - 1))));
            m.w16(cnt, (c - 1) & 0xffff);
            ecx--;
            break;
          }
        }
      }
      eax = m.i16(cnt);
      ecx++;
    } while (ecx < eax);
    return u32(eax);
  });

  // ---- the leaves' own callees ------------------------------------------------
  // 005dc180: the dword +0x24
  def(0x005dc180, 0, 4, (R, c) => R.m.u32(u32(c + 0x24)));
  // 0072a460 VIRTUAL_PLAYER vf 4: 006de350 on this (entered at E-4), then a
  // tail jump to the result's vf +0x10 with the same stack
  def(0x0072a460, 0, 4, (R, c) => {
    const E = R.sp;
    const o = u32(at(R, u32(E - 4), 0x006de350, u32(c)));
    return vat(R, E, o, 0x10);
  });
  // 0072a440 / 0072a450 VIRTUAL_PLAYER vf 2 / 3: the same with vf +8 / +0xc
  for (const [a, slot] of [[0x0072a440, 8], [0x0072a450, 0xc]]) {
    def(a, 0, 4, (R, c) => {
      const E = R.sp;
      const o = u32(at(R, u32(E - 4), 0x006de350, u32(c)));
      return vat(R, E, o, slot);
    });
  }
  // 00401630 PLAYER vf 29 (five arguments, ret 0x14): al 1
  def(0x00401630, 5, 1, R => keepHi(R, 0xff, 1));
  // 00771340 / 00771350 ACTUAL_NON_PLAYER vf 23 / 24: this's vf +0x14 with
  // 0x16 / 0x17 (pushed at E-4, the callee entered at E-8)
  for (const [a, k] of [[0x00771340, 0x16], [0x00771350, 0x17]]) {
    def(a, 0, 4, (R, c) => u32(vat(R, u32(R.sp - 8), u32(c), 0x14, k)));
  }
  // 00790100 ACTUAL_NON_PLAYER vf 5 (thiscall; k (byte); ret 4): below 20
  // the byte +0xc + k of the record +0x30 (al; the rest of eax is this's);
  // else that byte sign-extended to the virtual base's vf +0x1c8 (esi
  // saved at E-4 holds the base's vftable; the argument at E-8, the callee
  // entered at E-0xc)
  def(0x00790100, 1, 4, (R, c, k) => {
    const m = R.m, E = R.sp;
    c = u32(c);
    const j = (k << 24) >> 24;
    const b = m.u8(u32(m.u32(u32(c + 0x30)) + j + 0xc));
    if (j < 0x14) return lo(c, b);
    const vb = vbase(m, c);
    saveReg(R, u32(E - 4), 'esi');
    return u32(V(R, u32(E - 0xc), { esi: m.u32(vb) }, vb, 0x1c8, u32((b << 24) >> 24)));
  });
  // _ftol (00a40030) as game-day-fx.js has it: toward zero, the low dword
  // of the 64-bit integer (out of range or NaN: 0)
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
  // 00769dc0 ACTUAL_PLAYER vf 90 (thiscall; flag (byte); ret 4): 00609ae0
  // (1) first (esi saved at E-4, 1 pushed at E-8, the callee entered at
  // E-0xc); with the flag (i16 +0xa + i16 +8) * the doubles 00beebc8 and
  // 00adb7d0 (x87 at 53 bits: two rounded products; the sum is stored in
  // the argument slot for fild), _ftol, sign-extended from ax; else (i16
  // +0xa + i16 +8) / 2 toward zero
  def(0x00769dc0, 1, 4, (R, c, flag) => {
    const m = R.m, E = R.sp;
    c = u32(c);
    saveReg(R, u32(E - 4), 'esi');
    C(R, u32(E - 0xc), { esi: c }, 0x00609ae0, c, 1);
    const s = (m.i16(u32(c + 0xa)) + m.i16(u32(c + 8))) | 0;
    if ((flag & 0xff) === 0) return u32(div0(s, 2));
    m.w32(u32(E + 4), u32(s));
    const x = (s * f64(m, 0x00beebc8)) * f64(m, 0x00adb7d0);
    return u32(s16(ftol(x)));
  });

  // 00790950 (thiscall on an ACTUAL_NON_PLAYER part; k (byte); ret 4): x =
  // (i16 at -0x2a + 2 * k) * K1 + K2; y = x * (K3 * x + K4) * K5 + K6
  // (K1 .. K6 the doubles 00adb640, 00adb7d8, 00adb5f0, 00ab62b8, 00bfdc18,
  // 00ab5ec8; x87 at 53 bits, each step rounded as JS does), clamped to
  // K4 .. 00beda48 (fcom: y <= K4 or unordered gives K4, y >= the top the
  // top), then _ftol. The short goes to the local at E-4 and k to its
  // argument slot (fild from memory).
  def(0x00790950, 1, 4, (R, c, k) => {
    const m = R.m, E = R.sp;
    const a = m.i16(u32(c - 0x2a)), b = (k << 24) >> 24;
    m.w32(u32(E - 4), u32(a));
    m.w32(u32(E + 4), u32(b));
    const K = x => f64(m, x);
    const x = (a + (b + b)) * K(0x00adb640) + K(0x00adb7d8);
    const y = x * (K(0x00adb5f0) * x + K(0x00ab62b8)) * K(0x00bfdc18) + K(0x00ab5ec8);
    const lo4 = K(0x00ab62b8), hi = K(0x00beda48);
    let v;
    if (y > lo4 && !(y < hi)) v = hi;
    else if (y > lo4) v = y;
    else v = lo4;
    return u32(B.ftolAt(R, u32(E - 4), v === lo4 ? 0x007909c8 : 0x007909d9, v));
  });
  // 00790ae0: ACTUAL_NON_PLAYER thunk (this minus its offset) to 00790950
  offThunk(0x00790ae0, 1, 4, 0, 0x00790950);

  const api = { PORTS: P, SPEC };
  if (node && module.exports) module.exports = api;
  else root.CMGameDayWg2 = api;
})(this);
