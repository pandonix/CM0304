// W2-AI1: piece 1 of the AI squad selection 0096f380 (docs/game-day.md,
// W2-WG2 block plan and the W2-AI1 section): the candidate rating
// 00729ab0 and its small helpers, ported from cm0304.exe 4.1.5 by its
// disassembly.
//
//   00729ab0  a candidate's rating for a match (jump table 00729fe4)
//   00752dd0 / 00752d70  a club record's relationship of kind 2 / 1 with
//             a club (its byte +2)
//   0079aad0  an attribute list's entry of a kind and key (its byte +2)
//   0075f280 / 0075f2a0 / 0075f2c0 / 0075f2e0  0079aad0 of the list -0x34
//             with kind 3 / 4 / 1 / 2, sign-extended
//   0075ecf0  one of two look-ups of the global 00d54f98 by a flag
//   0075f7f0  a person's link to a club (a list below this)
//   0076db20, 0076ddb0 .. 0076dde0, 0076de50  ACTUAL_PLAYER's +0xcc thunks
//   0072a7c0, 0072a8a0, 0072a9a0, 0072a9f0  VIRTUAL_PLAYER's 15-byte thunks
//   005227e0  CONTRACT vf 8 (byte +0x25); 00401470  PERSON vf 115 (400)
//
// Conventions as in game-day-wg2.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's
// esp for the call (`at` / `vat`) with the callee-saved registers the
// original holds then (R.regs); this function's own saves are written
// from the register shadow. A result set in al only keeps the high bytes
// eax held (keepHi: R.regs.eax at entry). Branches the day of save 222
// does not take are ported from the disassembly and marked "untested".
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat, withRegs, saveReg } = B;

  const u32 = v => v >>> 0;
  const i8 = v => (v << 24) >> 24;
  const lo = (r, b) => u32((r & ~0xff) | (b & 0xff));
  const entryEax = R => (R.regs && R.regs.eax !== undefined && R.regs.eax !== null ? u32(R.regs.eax) : 0);
  // signed division truncated toward zero (the compiler's magic-number
  // divisions and the cdq / sar halvings)
  const sdiv = (x, n) => Math.trunc((x | 0) / n) | 0;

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

  // ---- 00752dd0 / 00752d70 ---------------------------------------------------
  // (thiscall on a club record; club; ret 4). ecx pushed (E-4: the loop
  // byte lives in its low byte, so the index passed to the list keeps the
  // record address's high bytes), ebx, ebp, esi, edi saved (E-8 .. E-0x14).
  // For i below the count byte +0x6c (signed), the list +0x64's vf +0x1c
  // (i) (pushed at E-0x18, entered at E-0x1c); an entry of the kind (byte
  // +0) whose +4 is the club gives its byte +2. Otherwise al 0, the rest
  // of eax the last entry's (or eax at entry).
  for (const [a, kind] of [[0x00752dd0, 2], [0x00752d70, 1]]) {
    def(a, 1, 1, (R, c, club) => {
      const m = R.m, E = R.sp;
      c = u32(c); club = u32(club);
      m.w32(u32(E - 4), c);
      saveReg(R, u32(E - 8), 'ebx');
      saveReg(R, u32(E - 0xc), 'ebp');
      saveReg(R, u32(E - 0x10), 'esi');
      saveReg(R, u32(E - 0x14), 'edi');
      let eax = lo(entryEax(R), m.u8(u32(c + 0x6c)));
      let bl = 0;
      m.w8(u32(E - 4), 0);
      if (i8(eax) <= 0) return lo(eax, 0);  // untested
      const ebx0 = R.regs && R.regs.ebx !== undefined && R.regs.ebx !== null ? u32(R.regs.ebx) : 0;
      do {
        const arg = m.u32(u32(E - 4));
        const rg = Object.assign({}, R.regs, { ebx: lo(ebx0, bl), ebp: club, esi: u32(c + 0x64), edi: c });
        eax = u32(V(R, u32(E - 0x1c), rg, u32(c + 0x64), 0x1c, arg));
        // (kind 2: the hit untested)
        if (m.u8(eax) === kind && m.u32(u32(eax + 4)) === club) return lo(eax, m.u8(u32(eax + 2)));
        eax = lo(eax, m.u8(u32(c + 0x6c)));
        bl = (bl + 1) & 0xff;
        m.w8(u32(E - 4), bl);
      } while (i8(bl) < i8(eax));
      return lo(eax, 0);
    });
  }

  // ---- 0079aad0 --------------------------------------------------------------
  // (thiscall on an attribute list: +8 count byte; kind (byte), key; ret 8).
  // ecx pushed (E-4: the loop byte in its low byte), ebx, esi saved (E-8,
  // E-0xc), edi after the count test (E-0x10). For i below the count
  // (signed), this's vf +0x1c (i) (pushed at E-0x14, entered at E-0x18);
  // an entry whose +4 is the key and byte +0 the kind gives its byte +2;
  // else al 0 (the rest of eax the last entry's, or eax at entry).
  def(0x0079aad0, 2, 1, (R, s, kind, key) => {
    const m = R.m, E = R.sp;
    s = u32(s); key = u32(key);
    m.w32(u32(E - 4), s);
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'esi');
    let eax = lo(entryEax(R), m.u8(u32(s + 8)));
    let bl = 0;
    saveReg(R, u32(E - 0x10), 'edi');
    m.w8(u32(E - 4), 0);
    if (i8(eax) <= 0) return lo(eax, 0);  // untested
    const ebx0 = R.regs && R.regs.ebx !== undefined && R.regs.ebx !== null ? u32(R.regs.ebx) : 0;
    do {
      const rg = Object.assign({}, R.regs, { ebx: lo(ebx0, bl), esi: s, edi: key });
      eax = u32(V(R, u32(E - 0x18), rg, s, 0x1c, m.u32(u32(E - 4))));
      if (m.u32(u32(eax + 4)) === key && m.u8(eax) === (kind & 0xff)) return lo(eax, m.u8(u32(eax + 2)));
      eax = lo(eax, m.u8(u32(s + 8)));
      bl = (bl + 1) & 0xff;
      m.w8(u32(E - 4), bl);
    } while (i8(bl) < i8(eax));
    return lo(eax, 0);
  });

  // ---- 0075f280 / 0075f2a0 / 0075f2c0 / 0075f2e0 ------------------------------
  // (thiscall; key; ret 4): with the list at this - 0x34, its 0079aad0
  // (kind, key) (pushed at E-4, E-8; entered at E-0xc; eax the key),
  // sign-extended; else 0
  for (const [a, kind] of [[0x0075f280, 3], [0x0075f2a0, 4], [0x0075f2c0, 1], [0x0075f2e0, 2]]) {
    def(a, 1, 4, (R, c, key) => {
      const l = R.m.u32(u32(c - 0x34));
      if (l === 0) return 0;
      return u32(i8(C(R, u32(R.sp - 0xc), { eax: u32(key) }, 0x0079aad0, l, kind, u32(key))));
    });
  }

  // ---- 0075ecf0 --------------------------------------------------------------
  // (thiscall; flag (byte); ret 4): the argument slot becomes this - 0x74
  // and a tail jump (same stack) to the global 00d54f98's 00975770 with
  // the flag, else its 00975ee0 (al the flag)
  def(0x0075ecf0, 1, 4, (R, c, f) => {
    const E = R.sp;
    const o = u32(c - 0x74);
    R.m.w32(u32(E + 4), o);
    const rg = { eax: lo(entryEax(R), f) };
    if ((f & 0xff) !== 0) return withRegs(R, rg, () => R.call(0x00975770, 0x00d54f98, o));
    return withRegs(R, rg, () => R.call(0x00975ee0, 0x00d54f98, o));  // untested
  });

  // ---- 0075f7f0 --------------------------------------------------------------
  // (thiscall; club object; ret 4). ecx pushed (E-4, then overwritten with
  // this; its low byte becomes the loop byte), ebp (E-8), edi (E-0xc);
  // without the object 0. Then ebx, esi (E-0x10, E-0x14); for i below the
  // count byte at edi - 0x64 (signed), the list this - 0x6c's vf +0x24 (i)
  // (pushed at E-0x18, entered at E-0x1c): an entry whose +8 is the
  // object's +0x1c, or whose vf +0x1c gives 5 and whose 00781d60 is that
  // +0x1c, is the result; else 0. After a kind-5 entry that does not
  // match, edi is reloaded from E-4, i.e. this with its low byte replaced
  // by the loop byte: the original then reads the count at that address
  // (kept as is).
  def(0x0075f7f0, 1, 4, (R, c, o) => {
    const m = R.m, E = R.sp;
    c = u32(c); o = u32(o);
    m.w32(u32(E - 4), c);
    saveReg(R, u32(E - 8), 'ebp');
    saveReg(R, u32(E - 0xc), 'edi');
    let edi = c;
    m.w32(u32(E - 4), edi);
    if (o === 0) return 0;                                                   // untested
    const cnt = m.u8(u32(edi - 0x64));
    saveReg(R, u32(E - 0x10), 'ebx');
    saveReg(R, u32(E - 0x14), 'esi');
    m.w8(u32(E - 4), 0);
    if (i8(cnt) <= 0) return 0;  // untested
    const ebx = u32(c - 0x6c);
    let esi = R.regs ? R.regs.esi : undefined;
    for (;;) {
      const rg = Object.assign({}, R.regs, { ebp: o, edi, ebx, esi });
      esi = u32(V(R, u32(E - 0x1c), rg, ebx, 0x24, m.u32(u32(E - 4))));
      if (m.u32(u32(esi + 8)) === m.u32(u32(o + 0x1c))) return esi;
      const rg2 = Object.assign({}, rg, { esi });                         // untested from here (the first entry always matched)
      const k = V(R, u32(E - 0x18), rg2, esi, 0x1c) & 0xff;
      if (k === 5) {
        edi = m.u32(u32(o + 0x1c));
        const t = u32(C(R, u32(E - 0x18), Object.assign({}, rg2, { edi }), 0x00781d60, esi));
        if (edi === t) return esi;
        edi = m.u32(u32(E - 4));
      }
      const al = (m.u8(u32(E - 4)) + 1) & 0xff;
      const cl = m.u8(u32(edi - 0x64));
      m.w8(u32(E - 4), al);
      if (!(i8(al) < i8(cl))) return 0;
    }
  });

  // ---- ACTUAL_PLAYER's +0xcc thunks -------------------------------------------
  for (const [a, to] of [[0x0076db20, 0x0075f7f0], [0x0076ddb0, 0x0075f2e0], [0x0076ddc0, 0x0075f2c0],
    [0x0076ddd0, 0x0075f2a0], [0x0076dde0, 0x0075f280], [0x0076de50, 0x0075ecf0]]) offThunk(a, 1, 4, -0xcc, to);

  // ---- VIRTUAL_PLAYER's 15-byte thunks ----------------------------------------
  // 006de350 on this (entered at E-4), then a tail jump (same stack) to the
  // result's vf at the same slot; eax at the jump is the result
  for (const [a, slot] of [[0x0072a7c0, 0xd0], [0x0072a8a0, 0x108], [0x0072a9a0, 0x148], [0x0072a9f0, 0x15c]]) {
    def(a, 0, 4, (R, c) => {
      const E = R.sp;
      const o = u32(at(R, u32(E - 4), 0x006de350, u32(c)));
      return withRegs(R, { eax: o }, () => vat(R, E, o, slot));
    });
  }

  // ---- small virtual methods 00729ab0 reaches ------------------------------
  // 005227e0 CONTRACT vf 8: the byte +0x25 (al; eax's high bytes as at entry)
  def(0x005227e0, 0, 1, (R, c) => lo(entryEax(R), R.m.u8(u32(c + 0x25))));
  // 00401470 PERSON vf 115 (one argument, ret 4): 400
  def(0x00401470, 1, 4, () => 0x190);

  // ---- 00729ab0 --------------------------------------------------------------
  // (thiscall on a VIRTUAL_PLAYER; a fixture-side object F (+0x1c club
  // side, +0x24 byte, +0x48 short), an opponent O; ret 8). Locals: A at
  // E-0x14 (0x4b), B at E-0x10, C at E-0xc, a date at E-8; ebx, ebp, esi,
  // edi saved at E-0x18 .. E-0x24. vb = this's virtual base (this + 4 +
  // the offset at [this + 4] + 4); calls with no argument are entered at
  // E-0x28, with one at E-0x2c, with two at E-0x30.
  //  - the side: F +0x1c when its vf +0x18 gives al != 0 (else 0); B is
  //    10 + 9 * (vb's vf +0x1c (the side's club group's entry 0, 1))
  //    with a side, else 100;
  //  - C = (this's vf +0xc - F +0x48 (shorts)) / 200 + 80;
  //  - with vb's 00722050: its vf +0xe4 (F): A = (byte +0x30 + 100) / 2 +
  //    50 adjusted by its vf +0x20 (jump table 00729fe4); then the
  //    standing ebx from 100 by vf +0x1a4 / +0x1a8 (O), +0x1ac / +0x1b0
  //    (side), the side's 00752dd0 / 00752d70 (vb) and O's vf +0x1a4 /
  //    +0x1a8 (vb);
  //  - ebp = 75 * vb's vf +0x68 when F's byte +0x24 is 1, else vb's vf
  //    +0x1cc (1); above 1000 adds (ebp - 1000) / 100;
  //  - a fixture (0074d2e0) not 0074ecf0 (0), with F +0x20 0 and its +0xd8
  //    this: its date (007a73c0 into E-8) year up to 2003 returns
  //    100000000 when A > 0, else adds 10000; a later year adds
  //    max(0, (2005 - year) * 500);
  //  - the result from this's vf +0x108 (twice), +0x15c, +0x148, +0xd0,
  //    vb's vf +0x28 (0) (age bands), +0x16c and +0x174.
  def(0x00729ab0, 2, 4, (R, s, F, O) => {
    const m = R.m, E = R.sp;
    s = u32(s); F = u32(F); O = u32(O);
    saveReg(R, u32(E - 0x18), 'ebx');
    saveReg(R, u32(E - 0x1c), 'ebp');
    saveReg(R, u32(E - 0x20), 'esi');
    saveReg(R, u32(E - 0x24), 'edi');
    const vb = () => u32(s + 4 + m.u32(u32(m.u32(u32(s + 4)) + 4)));
    const S0 = u32(E - 0x28), S1 = u32(E - 0x2c), S2 = u32(E - 0x30);
    let ebx = 0x64, ebp = R.regs ? R.regs.ebp : undefined, edi = F;
    const rg = () => Object.assign({}, R.regs, { ebx, ebp, esi: s, edi });
    let A = 0x4b;
    m.w32(u32(E - 0x14), A);
    // the side
    const c1c = m.u32(u32(F + 0x1c));
    if (c1c !== 0 && (V(R, S0, rg(), c1c, 0x18) & 0xff) !== 0) ebp = m.u32(u32(F + 0x1c));
    else ebp = 0;  // untested
    let Bv;
    if (ebp !== 0) {
      const g = m.u32(u32(ebp + 0x9c));
      // (a count byte 0: untested)
      const club = m.u8(u32(g + 0x9c)) !== 0 ? u32(V(R, S1, rg(), u32(g + 0x94), 0x24, 0)) : 0;
      const al = V(R, S2, rg(), vb(), 0x1c, club, 1);
      Bv = u32(i8(al) * 9 + 0xa);
    } else Bv = ebx;  // untested
    m.w32(u32(E - 0x10), Bv);
    edi = u32((F & 0xffff0000) | m.u16(u32(F + 0x48)));
    const ax = V(R, S0, rg(), s, 0xc);
    const Cv = u32(sdiv(((ax << 16) >> 16) - ((edi << 16) >> 16), 200) + 0x50);
    m.w32(u32(E - 0xc), Cv);
    const pv = () => u32(C(R, S0, rg(), 0x00722050, vb()));
    // the vbase of an object returned by 00722050
    const ovb = o => u32(o + 4 + m.u32(u32(m.u32(u32(o + 4)) + 4)));
    if (pv() !== 0) {
      const r = u32(V(R, S1, rg(), ovb(pv()), 0xe4, F));
      if (r !== 0) {
        edi = 0x64;
        A = sdiv(i8(m.u8(u32(r + 0x30))) + 100, 2) + 0x32;
        m.w32(u32(E - 0x14), u32(A));
        const k = i8(V(R, S0, rg(), r, 0x20));
        if (u32(k) <= 8) {
          // (k 0, 6, 7, 8 and above 8 untested)
          const adj = [-100, 150, 100, 0, -50, -100, -250, -500, -500][k];
          if (k !== 3) { A = (A + adj) | 0; m.w32(u32(E - 0x14), u32(A)); }
        }
      }
      const p1 = pv();
      edi = O;
      let al = i8(V(R, S1, rg(), ovb(p1), 0x1a4, O));
      if (al !== 0) ebx = (0x64 - al) | 0;  // untested
      else {
        al = i8(V(R, S1, rg(), ovb(pv()), 0x1a8, O));
        if (al !== 0) ebx = (sdiv(al, 5) + 0x64) | 0;  // untested
      }
      al = i8(V(R, S1, rg(), ovb(pv()), 0x1ac, ebp));
      if (al !== 0) ebx = (ebx - al) | 0;  // untested
      else {
        al = i8(V(R, S1, rg(), ovb(pv()), 0x1b0, ebp));
        if (al !== 0) ebx = (ebx + sdiv(al, 3)) | 0;  // untested
      }
      if (ebp !== 0) {
        al = i8(C(R, S1, rg(), 0x00752dd0, ebp, vb()));
        if (al !== 0) ebx = (ebx - al) | 0;  // untested
        else {
          al = i8(C(R, S1, rg(), 0x00752d70, ebp, vb()));
          if (al !== 0) ebx = (ebx + al) | 0;
        }
      }
      if (edi !== 0) {                                                      // (no O: untested)
        al = i8(V(R, S1, rg(), edi, 0x1a4, vb()));
        if (al !== 0) ebx = (ebx - al) | 0;  // untested
        else {
          al = i8(V(R, S1, rg(), edi, 0x1a8, vb()));
          if (al !== 0) ebx = (ebx + al) | 0;
        }
      }
    }
    if (m.u8(u32(F + 0x24)) === 1) {
      ebp = Math.imul(V(R, S0, rg(), vb(), 0x68) & 0xff, 0x4b);  // untested
    } else {
      ebp = V(R, S1, rg(), vb(), 0x1cc, 1) | 0;
    }
    ebp |= 0;
    if (ebp > 0x3e8) ebx = (ebx + sdiv(ebp - 0x3e8, 100)) | 0;
    ebp = u32(ebp);
    edi = F;
    if (u32(C(R, S0, rg(), 0x0074d2e0, F)) !== 0
      && (C(R, S1, rg(), 0x0074ecf0, F, 0) & 0xff) === 0
      && m.u32(u32(F + 0x20)) === 0
      && m.u32(u32(u32(C(R, S0, rg(), 0x0074d2e0, F)) + 0xd8)) === s) {
      const fx = u32(C(R, S1, rg(), 0x0074d2e0, F));
      const d = u32(C(R, S1, rg(), 0x007a73c0, fx, u32(E - 8)));
      const yr = m.u16(u32(d + 6));
      if (yr <= 0x7d3) {                                                    // untested
        if ((A | 0) > 0) return 0x5f5e100;
        ebx = (ebx + 0x2710) | 0;                                            // untested
      } else {
        const v = Math.imul(0x7d5 - yr, 0x1f4);
        ebx = (ebx + (v < 0 ? 0 : v)) | 0;                                 // (v < 0 untested)
      }
    }
    // the result
    let al = i8(V(R, S0, rg(), s, 0x108));
    edi = sdiv(Math.imul(Math.imul(al, Cv), ebx), 1000);
    al = i8(V(R, S0, rg(), s, 0x108));
    ebx = sdiv(Math.imul(Math.imul(al, Bv), A), 1000);
    ebx = Math.imul(ebx, edi);
    edi = sdiv(i8(V(R, S0, rg(), s, 0x15c)) + 0xa, 2);
    edi = Math.imul(edi, sdiv(i8(V(R, S0, rg(), s, 0x148)) + 0xa, 2));
    edi = Math.imul(edi, sdiv(i8(V(R, S0, rg(), s, 0xd0)) + 0xa, 2));
    edi = Math.imul(sdiv(edi, 100), ebx);
    const age = i8(V(R, S1, rg(), vb(), 0x28, 0));
    if (age < 0x12) edi = sdiv(edi, 2);  // untested
    else if (age < 0x15) edi = sdiv(Math.imul(edi, 3), 4);
    else if (age < 0x18) edi = sdiv(Math.imul(edi, 9), 10);
    else if (age > 0x19) edi = sdiv(Math.imul(edi, 0xb), 10);
    const t = i8(V(R, S0, rg(), vb(), 0x16c));
    if ((ebp | 0) < Math.imul(0x32 - t, 10)) edi = sdiv(Math.imul(edi, 9), 10);
    if (i8(V(R, S0, rg(), vb(), 0x174)) < 0xa) {
      edi = sdiv(Math.imul(i8(V(R, S0, rg(), vb(), 0x174)), edi), 10);
    }
    return u32(edi);
  });

  const api = { PORTS: P, SPEC };
  if (node && module.exports) module.exports = api;
  else root.CMGameDayAi1 = api;
})(this);
