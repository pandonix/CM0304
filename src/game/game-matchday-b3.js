// W1-Z6: block b3 of the match-day set-up's handling of today's fixtures
// (tools/game-oracle/w1z5-blocks.tsv): root 006dd820, a player's state for
// one fixture (seeded random draws: the fixture's date, two clubs, a form
// value), ported from cm0304.exe 4.1.5. Only save 2007-205 reaches it.
//
// Conventions as in game-matchday.js (blocks b1, b2): a port is fn(R, ecx,
// ...stack arguments); `E` is the port's entry esp (R.sp when called);
// callees are entered with R.sp at the original's esp for that call (`at` /
// `vat` of game-rules-base.js). Compared call by call in
// src/test/game-matchday-b3.test.js. Registered through game-load.js.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const Rt = node ? require('./game-rt.js') : root.CMGameRt;
  const { at, vat } = B;

  const u32 = v => v >>> 0;
  const i8 = v => (v << 24) >> 24;
  const i16 = v => (v << 16) >> 16;
  // signed division truncated toward zero (the compiler's magic multiplies
  // are exact for every i32)
  const tdiv = (x, d) => Math.trunc((x | 0) / d) | 0;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }
  // the secondary base of an object with a virtual base: this + 4 plus the
  // offset at [[this + 4] + 4] (read again at each use, as the original)
  const vbase = (m, p) => u32(p + 4 + (m.u32(u32(m.u32(u32(p + 4)) + 4)) | 0));
  // vtordisp thunks: this moved back by [this - 4], plus k, then a tail
  // jump to f
  function thunk(addr, k, f, args, ret) {
    def(addr, args, ret, (R, t, ...a) => R.call(f, u32(t - R.m.u32(u32(t - 4)) + k), ...a));
  }

  const RANDOM_BELOW = 0x00982790;
  const TEB = 0x0efe0000;

  // ---------------------------------------------------------------------
  // ACTUAL_PLAYER setters and getters (through the virtual base, +0xcc)
  // ---------------------------------------------------------------------

  // 0065db20 / 0075eff0 / 0075f000 / 007268f0 / 00726910 / 00726930: the
  // u32 at this - 0x94 / - 0x7c / - 0x8c / - 0xac / - 0xa8 / - 0xa4 = a;
  // eax = a
  [[0x0065db20, 0x94], [0x0075eff0, 0x7c], [0x0075f000, 0x8c], [0x007268f0, 0xac], [0x00726910, 0xa8],
    [0x00726930, 0xa4]].forEach(([addr, off]) => def(addr, 1, 'u32', (R, t, a) => {
    R.m.w32(u32(t - off), a);
    return u32(a);
  }));
  // 00726bf0: the byte at this - 0x78 = a (al = a; the rest of eax is the
  // caller's)
  def(0x00726bf0, 1, 'u8', (R, t, a) => { R.m.w8(u32(t - 0x78), a & 0xff); return a & 0xff; });
  // 00726950: the two u16 of the date at a (+4, +6) to this - 0x9c, - 0x9a;
  // eax = a with its low half replaced by the first
  def(0x00726950, 1, 'u32', (R, t, a) => {
    const m = R.m;
    m.w16(u32(t - 0x9a), m.u16(u32(a + 6)));
    const lo = m.u16(u32(a + 4));
    m.w16(u32(t - 0x9c), lo);
    return u32((a & 0xffff0000) | lo);
  });
  // 0075f8f0: the byte +8 of the object at this - 0x34, 0 without one (al;
  // eax's upper bytes are the pointer's)
  def(0x0075f8f0, 0, 'u32', (R, t) => {
    const p = R.m.u32(u32(t - 0x34));
    return p === 0 ? 0 : u32((p & 0xffffff00) | R.m.u8(u32(p + 8)));
  });
  // 0075f400: the byte +0xc of the record at this - 0x38, when there is
  // one, = a; eax = the pointer
  def(0x0075f400, 1, 'u32', (R, t, a) => {
    const p = R.m.u32(u32(t - 0x38));
    if (p !== 0) R.m.w8(u32(p + 0xc), a & 0xff);
    return p;
  });
  // 007266f0: the u32 at this - 0x7c
  def(0x007266f0, 0, 'u32', (R, t) => R.m.u32(u32(t - 0x7c)));
  thunk(0x0076dbd0, 0xcc, 0x0065db20, 1, 'u32');
  thunk(0x0076dec0, 0xcc, 0x0075eff0, 1, 'u32');
  thunk(0x0076ded0, 0xcc, 0x00726bf0, 1, 'u8');
  thunk(0x0076dea0, 0xcc, 0x0075f000, 1, 'u32');
  thunk(0x0076db90, 0xcc, 0x007268f0, 1, 'u32');
  thunk(0x0076dba0, 0xcc, 0x00726910, 1, 'u32');
  thunk(0x0076dbb0, 0xcc, 0x00726930, 1, 'u32');
  thunk(0x0076dbc0, 0xcc, 0x00726950, 1, 'u32');
  thunk(0x0076da10, 0xcc, 0x0075f8f0, 0, 'u32');
  thunk(0x0076dcf0, 0xcc, 0x0075f400, 1, 'u32');
  thunk(0x0076d9b0, 0xcc, 0x007266f0, 0, 'u32');
  // 0076d360: the u32 at +0x90
  def(0x0076d360, 0, 'u32', (R, t) => R.m.u32(u32(t + 0x90)));
  // 0076d700: the i16 at +0x16 = a (i16) clamped to 0..200; eax = 0, 0xc8
  // or the sign-extended a
  def(0x0076d700, 1, 'u32', (R, t, a) => {
    const v = i16(a);
    const r = v < 0 ? 0 : v > 0xc8 ? 0xc8 : v;
    R.m.w16(u32(t + 0x16), r & 0xffff);
    return u32(r);
  });

  // ---------------------------------------------------------------------
  // Club / person helpers
  // ---------------------------------------------------------------------

  // 0074f9c0: up the chain of owners (+0x1c, each owner's first item of the
  // list at +0x58 when its count byte +0x60 is positive) to the first with
  // a value at +0x44; 0 when an owner's item is the object itself. Calls
  // entered at E-0xc.
  def(0x0074f9c0, 0, 'u32', (R, t) => {
    const m = R.m;
    const sp = u32(R.sp - 0xc);
    const first = o => (i8(m.u8(u32(o + 0x60))) > 0 ? u32(vat(R, sp, u32(o + 0x58), 0x24, 0)) : 0);
    let esi = u32(t);
    if (m.u32(u32(esi + 0x44)) !== 0) return m.u32(u32(esi + 0x44));
    for (;;) {
      if (esi === first(m.u32(u32(esi + 0x1c)))) return 0;
      esi = first(m.u32(u32(esi + 0x1c)));
      if (m.u32(u32(esi + 0x44)) !== 0) return m.u32(u32(esi + 0x44));
    }
  });
  // 007597d0: the club's value: the first item of +0x58 (count byte +0x60)
  // and its 0074f9c0; when the club's type (vf +8) is 0055de9f, 00418180
  // with 0x6e on [00d54ef4]; else that object's +0x20's +0x20 when both
  // are set; else this +0x9c
  def(0x007597d0, 0, 'u32', (R, t) => {
    const m = R.m;
    const E = R.sp;
    // 007597d0 push esi; push edi: the caller's registers sit at E-4 and E-8 (a later table entry copies those bytes)
    if (R.regs && R.regs.esi != null) m.w32(u32(E - 4), R.regs.esi);
    if (R.regs && R.regs.edi != null) m.w32(u32(E - 8), R.regs.edi);
    let esi = 0;
    const c = i8(m.u8(u32(t + 0x60)));
    if (c !== 0) {
      const a = c > 0 ? u32(vat(R, u32(E - 0x10), u32(t + 0x58), 0x24, 0)) : 0;
      esi = u32(at(R, u32(E - 0xc), 0x0074f9c0, a));
    }
    if (u32(vat(R, u32(E - 0xc), t, 8)) === 0x0055de9f) {
      return u32(at(R, u32(E - 0x10), 0x00418180, m.u32(0x00d54ef4), 0x6e));
    }
    if (esi !== 0) {
      esi = m.u32(u32(esi + 0x20));
      if (esi !== 0) return m.u32(u32(esi + 0x20));
    }
    return m.u32(u32(t + 0x9c));
  });
  // 00754570: the u16 +0x48 of the club's team 0 (00752b10), else team 2,
  // else 0x5dc (eax's upper half: the team pointer's)
  def(0x00754570, 0, 'u32', (R, t) => {
    const m = R.m;
    const sp = u32(R.sp - 0xc);
    B.saveReg(R, u32(R.sp - 4), 'esi');
    const team = (k, ra) => { m.w32(sp, ra); return u32(B.withRegs(R, { esi: u32(t) }, () => at(R, sp, 0x00752b10, t, k))); };
    let r = team(0, 0x0075457a);
    if (r === 0) r = team(2, 0x00754587);
    if (r === 0) return 0x5dc;
    return u32((r & 0xffff0000) | m.u16(u32(r + 0x48)));
  });
  // 0071e9b0: whether the byte this + 0xc + i (i the signed low byte of a)
  // is at least 15 (signed); al only, the rest of eax is the sign-extended i
  def(0x0071e9b0, 1, 'u32', (R, t, a) => {
    B.saveReg(R, u32(R.sp - 4), 'ebx');
    const i = i8(a);
    const b = i8(R.m.u8(u32(t + i + 0xc)));
    return u32((i & 0xffffff00) | (b >= 0xf ? 1 : 0));
  });
  // 006dce50 (thiscall; fixture a, random source src): a random person from
  // the list at [00d54f14] (up to 1000 tries) whose byte for the fixture's
  // first slot (0, 2, 6 or 4 by a's byte +8 bits 2..4) is at least 15, and,
  // unless those bits are 4, also for the second slot (10, 11 or 9 by bits
  // 0..1). The first slot is kept in the low byte of a's argument slot, the
  // second in the low byte of the pushed ecx at E-4 (ebx's low byte: its
  // other bytes are the caller's, unused). Calls entered at E-0x1c.
  def(0x006dce50, 2, 'u32', B.keepRegs((R, t, a, src) => {
    const m = R.m;
    const E = R.sp;
    const sp = u32(E - 0x1c);
    const cl = m.u8(u32(a + 8));
    const al = cl & 0x1c;
    m.w8(u32(E + 4), al === 4 ? 0 : al === 8 ? 2 : al !== 0xc ? 6 : 4);
    let bl;
    if (al === 4) bl = 0xff;
    else if ((cl & 3) === 1) bl = 0xa;
    else bl = (cl & 3) !== 3 ? 0xb : 9;
    m.w32(u32(E - 4), u32((t & 0xffffff00) | bl));
    ['ebx', 'ebp', 'esi', 'edi'].forEach((r, j) => B.saveReg(R, u32(E - 8 - 4 * j), r));
    const g = R.regs = Object.assign({}, R.regs, { ebp: 0, edi: u32(src) });
    // (or bl, 0xff; mov bl, 0xa; or ebx = 2 ebx + 9 after setne bl)
    if (g.ebx !== undefined && g.ebx !== null) {
      g.ebx = bl === 0xff || bl === 0xa ? u32((g.ebx & 0xffffff00) | bl) : u32(2 * u32((g.ebx & 0xffffff00) | (bl === 0xb ? 1 : 0)) + 9);
    }
    let esi = 0;
    for (let n = 0; n < 0x3e8; n++) {
      g.ebp = n;
      const r = u32(at(R, sp, RANDOM_BELOW, src, m.u32(u32(m.u32(m.u32(0x00d54f14)) + 8)))) | 0;
      if (r === -1) esi = 0;
      else {
        const l = m.u32(0x00d54f14);
        if (r < m.i32(u32(l + 0x14))) esi = u32(vat(R, sp, u32(l + 0xc), 0x24, r));
        else {
          const o = m.u32(l);
          esi = r < m.i32(u32(o + 8)) ? u32(vat(R, sp, o, 0x24, r)) : 0;
        }
      }
      g.esi = esi;
      if ((at(R, sp, 0x0071e9b0, esi, m.u32(u32(E + 4))) & 0xff) === 0) continue;
      if (bl === 0xff) break;
      if ((at(R, sp, 0x0071e9b0, esi, m.u32(u32(E - 4))) & 0xff) !== 0) break;
    }
    return esi;
  }));

  // ---------------------------------------------------------------------
  // 006dd820 (thiscall: the player's match-day state p, the fixture f): the
  // root. Frame: SEH record E-0xc .. E-4 (state 0 after the set-up), the
  // date local at E-0x14 (vftable 00ab53bc, day E-0x10, year E-0xe), the
  // period at E-0x1c, this at E-0x18; four registers, so calls are entered
  // at E-0x30 (no argument) minus 4 per argument.
  //   - seed the random source at this + 0x1c (00982980 with f's two
  //     virtual-base vf +8 products) and draw 100 once;
  //   - p's base +4 = f's vf +8; p's vf +0x124 with the club's value
  //     (007597d0), f's +0xc's 0074d2f0 or 0; again when vf +0x60 gives 0;
  //   - vf +0x1e4 / +0x1e8 / +0x1dc / +0x1e0 by f's +0xc's byte +0x24;
  //   - two clubs (00732280, kinds 15 and 16) to vf +0x114 / +0x118;
  //     vf +0x11c with 0;
  //   - the date: day random(365), year from the period minus 19, 16 or
  //     17 + random(14) by f's byte +8 bits 5 and 6; vf +0x120;
  //   - vf +0x180 with random(10) + 1; 006dce50's person, whose 0x42
  //     bytes from +0xc go to p's vf +0x80 object;
  //   - a form value from the club's level (00754570) or the person's
  //     +0xbc, random(40) - 20 (and a random half), minus 30 + random(41)
  //     twice by f's bits; +0x14 = it capped at 200; p's own vf +0x180.
  // The arguments' slots are reused: f's slot holds this + 0x1c from the
  // seeding on, p's slot's low byte the count from vf +0xa8 minus 1, then
  // the whole slot 006dce50's result.
  // Not reached on the saves: the club type 0x31c with 007541e0.
  // ---------------------------------------------------------------------
  def(0x006dd820, 2, 'u32', B.keepRegs((R, t, p, f) => {
    const m = R.m;
    const E = R.sp;
    const S0 = u32(E - 0x30), S1 = u32(E - 0x34);
    const vb = () => vbase(m, p);
    const V0 = slot => vat(R, S0, vb(), slot);
    const V1 = (slot, a) => vat(R, S1, vb(), slot, a);
    m.w32(u32(E - 4), 0xffffffff);
    for (const [a, r] of [[0x20, 'ebx'], [0x24, 'ebp'], [0x28, 'esi'], [0x2c, 'edi']]) B.saveReg(R, u32(E - a), r);
    m.w32(u32(E - 8), 0x00a6dfe8);
    const teb = m.segments.some(g => g.base === TEB);
    if (teb) { m.w32(u32(E - 0xc), m.u32(TEB)); m.w32(TEB, u32(E - 0xc)); }
    m.w32(u32(E - 0x18), t);
    m.w32(u32(E - 0x14), 0x00ab53bc);
    m.w16(u32(E - 0xe), 0x76c);
    m.w16(u32(E - 0x10), 0);
    m.w32(u32(E - 4), 0);
    let per = m.u16(u32(f + 0x14));
    if (per === 0) per = 3 * tdiv(m.u16(0x00d54f9e), 3);
    const fb = vbase(m, f);
    const k1 = m.u32(u32(fb + 8));
    const g = R.regs = Object.assign({}, R.regs, { ebx: u32(f), ebp: k1, esi: per });
    const a1 = Math.imul(u32(vat(R, S0, fb, 8)), k1);
    g.edi = u32(a1);
    m.w32(u32(E - 0x1c), per);
    const a2 = Math.imul(u32(vat(R, S0, vbase(m, f), 8)), per & 0xffff);
    const rng = u32(t + 0x1c);
    m.w32(u32(E + 8), rng);
    g.esi = rng;
    at(R, u32(E - 0x3c), 0x00982980, rng, 0x00add728, u32(a2), u32(a1));
    at(R, S1, RANDOM_BELOW, rng, 0x64);
    const rnd = n => u32(at(R, S1, RANDOM_BELOW, rng, n));
    m.w32(u32(vb() + 4), vat(R, S0, vbase(m, f), 8));
    const fc = () => m.u32(u32(f + 0xc));
    g.ebp = u32(p);
    const vt = () => { g.edi = m.u32(vb()); };           // edi: the vftable of p's virtual base
    if (u32(at(R, S0, 0x0074d2e0, fc())) !== 0) {
      vt();
      const c = u32(at(R, S0, 0x0074d2e0, fc()));
      V1(0x124, at(R, S0, 0x007597d0, c));
    } else if (fc() !== 0) {
      vt();
      V1(0x124, at(R, S0, 0x0074d2f0, fc()));
    } else V1(0x124, 0);
    if (u32(V0(0x60)) === 0) vt(), V1(0x124, at(R, S0, 0x0074d2f0, fc()));
    if (m.u8(u32(fc() + 0x24)) === 0) {
      V1(0x1e4, fc());
      V1(0x1e8, 1);
      V1(0x1dc, 0);
    } else {
      V1(0x1e4, 0);
      V1(0x1dc, fc());
      V1(0x1e0, 1);
    }
    const S4 = u32(E - 0x40);
    let c = at(R, S0, 0x0074d2f0, fc());
    vt();
    V1(0x114, at(R, S4, 0x00732280, 0x00d54ec8, c, 0xf, 1, rng));
    c = at(R, S0, 0x0074d2f0, fc());
    vt();
    V1(0x118, at(R, S4, 0x00732280, 0x00d54ec8, c, 0x10, 1, rng));
    V1(0x11c, 0);
    // the date
    const fl = i8(m.u8(u32(f + 8)));
    if ((fl >> 5) & 1) {
      const r = rnd(0x16d);
      m.w16(u32(E - 0xe), (m.u32(u32(E - 0x1c)) - 0x13) & 0xffff);
      m.w16(u32(E - 0x10), r & 0xffff);
    } else if ((fl >> 6) & 1) {
      const r = rnd(0x16d);
      m.w16(u32(E - 0x10), r & 0xffff);
      m.w16(u32(E - 0xe), (m.u32(u32(E - 0x1c)) - 0x10) & 0xffff);
    } else {
      const r1 = rnd(0xe);
      const y = g.edi = u32(m.u32(u32(E - 0x1c)) - r1 - 0x11);
      const r2 = rnd(0x16d);
      m.w16(u32(E - 0xe), y & 0xffff);
      m.w16(u32(E - 0x10), r2 & 0xffff);
    }
    V1(0x120, u32(E - 0x14));
    const cnt = (u32(V0(0xa8)) - 1) & 0xff;
    m.w8(u32(E + 4), cnt);
    const K = u32(E + 4);
    if (cnt < 0x80) {
      do {
        at(R, S1, 0x007616d0, u32(p + 4 + m.u32(u32(m.u32(u32(p + 4)) + 8))), m.u32(K));
        m.w8(K, m.u8(K) - 1);
      } while (m.u8(K) < 0x80);
    }
    const club = g.edi = u32(at(R, S0, 0x0074d2e0, fc()));
    if (club !== 0) {
      const o = m.u32(u32(club + 0x9c));
      if (o !== 0 && u32(vat(R, S0, o, 8)) === 0x31c && (at(R, S1, 0x007541e0, club, 1) & 0xff) !== 0) {
        const n = u32(at(R, u32(E - 0x3c), 0x00418180, m.u32(0x00d54ef4), 0x1bf46));
        at(R, u32(E - 0x3c), 0x00761d90, u32(p + 4 + m.u32(u32(m.u32(u32(p + 4)) + 8))), n, 9, 0xf);
      }
    }
    {
      vt();
      const r = rnd(0xa);
      V1(0x180, u32((r & 0xffffff00) | ((r + 1) & 0xff)));
    }
    const per1 = u32(at(R, u32(E - 0x38), 0x006dce50, m.u32(u32(E - 0x18)), f, rng));
    m.w32(u32(E + 4), per1);
    g.esi = per1;
    const dst = u32(vat(R, S0, p, 0x80));
    g.esi = u32(per1 + 0x4d); g.edi = u32(dst + 0x4d);         // (after the copy)
    for (let i = 0xc; i < 0x4d; i++) m.w8(u32(dst + i), m.u8(u32(per1 + i)));
    m.w8(u32(dst + 0x4d), m.u8(u32(m.u32(u32(E + 4)) + 0x4d)));
    // the form value
    const rS = n => u32(at(R, S1, RANDOM_BELOW, m.u32(u32(E + 8)), n));
    let esi;
    if (u32(V0(0x90)) !== 0 && u32(at(R, S0, 0x0074d2e0, V0(0x90))) !== 0) {
      const lv = u32(at(R, S0, 0x00754570, at(R, S0, 0x0074d2e0, V0(0x90))));
      esi = (tdiv(i16(lv), 40) - 0x1e) | 0;
      const o = u32(V0(0x90));
      if (m.u32(u32(o + 0x88)) !== 0) {
        if (i16(esi) > 0x64) esi = (tdiv(i16(esi) - 0x64, 2) + 0x64) | 0;
      } else if (i16(esi) > 0x5a) esi = (tdiv(i16(esi) - 0x5a, 2) + 0x5a) | 0;
      else if (i16(esi) < 0x32) {
        const d = (0x32 - i16(esi)) | 0;
        esi = (0x32 - tdiv(Math.imul(d, d), 3)) | 0;
        if (i16(esi) < -0x32) {
          esi = (tdiv(i16(esi) + 0x32, 4) - 0x32) | 0;
          if (i16(esi) < -0x96) esi = (tdiv(i16(esi) + 0x96, 4) - 0x96) | 0;
        }
      }
      let plain = m.u32(u32(u32(V0(0x90)) + 0x20)) === 2;
      if (!plain) plain = m.u32(u32(u32(V0(0x90)) + 0x20)) === 0;
      if (!plain) plain = m.u32(u32(u32(V0(0x90)) + 0x20)) === 1;
      if (!plain && i16(esi) > 0) {
        esi = tdiv(i16(esi), 2);
        esi = (esi + rS(u32(i16(esi)))) | 0;
        esi = (esi + rS(0x28) - 0x14) | 0;
      } else {
        if (!plain) esi = (esi - 0xa) | 0;
        esi = (esi + rS(0x28) - 0x14) | 0;
      }
    } else if (u32(V0(0x84)) !== 0 && u32(at(R, S0, 0x0074d2f0, V0(0x84))) !== 0) {
      const q = u32(at(R, S0, 0x0074d2f0, V0(0x84)));
      esi = tdiv(m.i16(u32(q + 0xbc)), 60);
      if (i16(esi) > 0x64) {
        esi = (tdiv(2 * i16(esi) - 0xc8, 3) + 0x64) | 0;
      } else if (i16(esi) < 0x2d) {
        const d = (0x2d - i16(esi)) | 0;
        esi = (0x2d - tdiv(Math.imul(d, d), 3)) | 0;
        if (i16(esi) < -0x32) {
          esi = (tdiv(i16(esi) + 0x32, 4) - 0x32) | 0;
          if (i16(esi) < -0x64) esi = (tdiv(i16(esi) + 0x64, 4) - 0x64) | 0;
        }
      }
      esi = (esi + rS(0x28) - 0x14) | 0;
    } else esi = -100;
    if ((m.u8(u32(f + 8)) >> 5) & 1) esi = (esi - 0x1e - rS(0x29)) | 0;
    if (m.u32(u32(fc() + 0x20)) !== 0) esi = (esi - 0x1e - rS(0x29)) | 0;
    m.w16(u32(p + 0x14), (i16(esi) >= 0xc8 ? 0xc8 : i16(esi)) & 0xffff);
    const r = u32(vat(R, S1, p, 0x180, u32(esi)));
    if (teb) m.w32(TEB, m.u32(u32(E - 0xc)));
    return r;
  }));

  const api = { PORTS: P, SPEC };
  if (node && module.exports) module.exports = api;
  else root.CMGameMatchdayB3 = api;
})(this);
