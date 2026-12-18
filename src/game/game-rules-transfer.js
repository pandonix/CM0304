// W1-J1: transfer rules of a rule group (TRANSFER_RULES: windows, loan
// and registration entries), the dates they use, and the continental
// seeding objects. Ported from cm0304.exe 4.1.5; conventions in
// game-rules-base.js. Locals whose address the original passes on sit at
// the original's frame offsets (E = entry esp).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat, u32, i16, i8, withRegs } = B;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, thiscall, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ fn, args, ret, thiscall }, extra || {});
  }
  const DATE_VT = 0x00ab53bc;          // SI_SHORT_DATE vftable
  const WINDOW = 0x00d55744;           // the cached window date (+4 day, +6 year); its year key at 00d55740

  // the window for `year` (007cee40) cached at 00d55744 when the year
  // changes; out: a SI_SHORT_DATE in the caller's frame
  function cacheWindow(R, sp, out, year) {
    const m = R.m;
    if ((year & 0xffff) === m.u16(0x00d55740)) return;
    m.w16(0x00d55740, year);
    const d = at(R, sp, 0x007cee40, null, out, year);
    m.w16(0x00d5574a, m.u16(d + 6));
    m.w16(0x00d55748, m.u16(d + 4));
  }

  // 00806120: cache the window for a year (the year in the low half)
  def(0x00806120, 1, null, false, (R, _, year) => {
    const E = R.sp;
    cacheWindow(R, E - 0x14, E - 8, year);
  });

  // 007cee40: the transfer window date of a year into out: from three
  // dates made by 009773e0 (1 Jul of year and of year-1, 29 Dec of
  // year-2, 30 Dec of year-2 when the two differ) and a leap-year test
  // (00975bd0), seven days back (009762d0) or not
  def(0x007cee40, 2, 'u32', false, (R, _, out, year) => {
    const m = R.m, E = R.sp;
    // W1-DS: the caller's ebx, ebp, esi, edi saved below the SEH frame and
    // the locals, where known (the register shadow)
    B.saveReg(R, E - 0x30, 'ebx'); B.saveReg(R, E - 0x34, 'ebp');
    B.saveReg(R, E - 0x38, 'esi'); B.saveReg(R, E - 0x3c, 'edi');
    const A = E - 0x24, Bd = E - 0x1c, C = E - 0x2c, D = E - 0x14;
    m.w32(E - 0x2c, 0);
    m.w32(A, DATE_VT); m.w16(A + 6, 0x76c); m.w16(A + 4, 0);
    m.w32(E - 4, 0);
    m.w32(Bd, DATE_VT); m.w16(Bd + 6, 0x76c); m.w16(Bd + 4, 0);
    m.w8(E - 4, 1);
    at(R, E - 0x50, 0x009773e0, A, 1, 0, year, 7);
    const y1 = u32(year - 1);
    at(R, E - 0x50, 0x009773e0, Bd, 1, 0, y1, 7);
    const y2 = u32(year - 2);
    m.w32(C, DATE_VT);
    at(R, E - 0x50, 0x009773e0, C, 0x1d, 0xb, y2, 0);
    let back;
    if (m.u16(Bd + 6) === m.u16(C + 6) && m.u16(Bd + 4) === m.u16(C + 4)) back = true;
    else {
      m.w32(D, DATE_VT);
      at(R, E - 0x50, 0x009773e0, D, 0x1e, 0xb, y2, 0);
      m.w8(E - 4, 2);
      m.w32(E - 0x2c, 1);
      let leap = false;
      if (m.u16(Bd + 6) === m.u16(D + 6) && m.u16(Bd + 4) === m.u16(D + 4)) {
        leap = (at(R, E - 0x44, 0x00975bd0, null, y1) & 0xff) !== 0;
      }
      m.w32(E - 4, 1);
      back = leap;
    }
    let day;
    if (back) {
      const r = at(R, E - 0x44, 0x009762d0, A, 7);
      m.w16(A + 6, m.u16(r + 6));
      day = m.u16(r + 4);
    } else day = m.u16(A + 4);
    m.w16(out + 4, day);
    m.w32(out, DATE_VT);
    m.w16(out + 6, m.u16(A + 6));
    return u32(out);
  });

  // 00806190: an entry (0xc bytes: kind 0, +0xa u16 a, +8 b) added to the
  // array at +0x1c
  def(0x00806190, 2, null, true, (R, ecx, a, b) => {
    const m = R.m, E = R.sp;
    const p = at(R, E - 0xc, 0x009740c0, null, 0xc);
    if (!p) return;
    m.w8(p, 0);
    m.w8(p + 8, b);
    m.w16(p + 0xa, a);
    vat(R, E - 0xc, ecx + 0x1c, 4, p);
  });
  // 008061d0: an entry (0xc bytes: a, b, c bytes, +4 d, +8 e) added to the
  // array at +0x3c
  def(0x008061d0, 5, null, true, (R, ecx, a, b, c, d, e) => {
    const m = R.m, E = R.sp;
    const p = at(R, E - 0xc, 0x009740c0, null, 0xc);
    if (!p) return;
    m.w8(p, a);
    m.w8(p + 2, c);
    m.w8(p + 1, b);
    m.w8(p + 8, e);
    m.w32(p + 4, d);
    vat(R, E - 0xc, ecx + 0x3c, 4, p);
  });
  // 00808b70 / 00808bb0 / 00808c00: entries naming a comp (00404230 on the
  // comp container at 00d54ee0), added to the array at +0x1c / +0x1c / +0x10
  def(0x00808b70, 2, null, true, (R, ecx, a, comp) => {
    const m = R.m, E = R.sp;
    const p = at(R, E - 0x10, 0x009740c0, null, 0xc);
    if (!p) return;
    m.w8(p, 1);
    m.w8(p + 8, a);
    m.w32(p + 4, at(R, E - 0x10, 0x00404230, m.u32(0x00d54ee0), comp));
    vat(R, E - 0x10, ecx + 0x1c, 4, p);
  });
  def(0x00808bb0, 4, null, true, (R, ecx, a, b, comp, c) => {
    const m = R.m, E = R.sp;
    const p = at(R, E - 0x10, 0x009740c0, null, 0xc);
    if (!p) return;
    m.w8(p, 2);
    m.w8(p + 8, a);
    m.w8(p + 0xa, b);
    m.w32(p + 4, at(R, E - 0x10, 0x00404230, m.u32(0x00d54ee0), comp));
    m.w8(p + 9, c);
    vat(R, E - 0x10, ecx + 0x1c, 4, p);
  });
  def(0x00808c00, 3, null, true, (R, ecx, a, b, comp) => {
    const m = R.m, E = R.sp;
    const p = at(R, E - 0x10, 0x009740c0, null, 0xc);
    if (!p) return;
    m.w8(p, 0);
    m.w8(p + 4, a);
    m.w8(p + 5, b);
    m.w32(p + 8, at(R, E - 0x10, 0x00404230, m.u32(0x00d54ee0), comp));
    vat(R, E - 0x10, ecx + 0x10, 4, p);
  });

  // 00806a10: a (day-of-year, year, byte) triple into out: given directly
  // when `a` is 0, else from a date (009773e0) as days after the window
  // (00975ee0 against 00d55744), wrapped below 365. The byte after the
  // flag byte is never written: the original copies whatever its frame
  // held there (an uninitialised stack byte).
  def(0x00806a10, 5, 'u32', true, (R, ecx, out, a, b, c, d) => {
    const m = R.m, E = R.sp;
    const X = E - 0x1c, D = E - 0x14;
    m.w32(D, DATE_VT); m.w16(D + 6, 0x76c); m.w16(D + 4, 0);
    m.w32(E - 4, 0);
    m.w16(X + 2, 0);
    m.w8(X + 4, 0xff);
    if ((a & 0xffff) === 0) {
      m.w16(X, 0);
      m.w16(X + 2, b);
      m.w8(X + 4, c);
    } else {
      at(R, E - 0x34, 0x009773e0, D, b, c, d, a);
      let si = at(R, E - 0x28, 0x00975ee0, D, WINDOW) & 0xffff;
      m.w16(X, si);
      if (i16(si) > 0x16c) {
        const n = (m.u32(X) + 0xfffffe93) & 0xffff;
        const hi = Math.floor(n * 0x68168169 / 0x100000000);
        const q = ((((n - hi) >>> 1) + hi) >>> 8);
        const ax = u32(0xfffffe94 - q * 0x16c) & 0xffff;
        si = (si + ax) & 0xffff;
        m.w16(X, si);
      }
    }
    m.w32(out, m.u32(X));
    m.w16(out + 4, m.u16(X + 4));
    return u32(out);
  }, { rawStack: true });

  // 008069c0: into the date at d4: day-of-year x from the window when the
  // high half y of the first argument is 0, else 009773e0 (cdecl)
  def(0x008069c0, 4, 'u32', false, (R, _, xy, b, c, d) => {
    const m = R.m, E = R.sp;
    const y = (xy >>> 16) & 0xffff;
    if (y) {
      const w = u32(y | (b & 0xffff) << 16);
      return at(R, E - 0x14, 0x009773e0, d, w, b, c, 0);
    }
    const r = at(R, E - 8, 0x009761a0, WINDOW, xy);
    m.w16(d + 6, m.u16(r + 6));
    m.w16(d + 4, m.u16(r + 4));
    return u32((r & 0xffff0000) | m.u16(r + 4));
  });

  // 00808c50: a period entry (0x10 bytes): two triples from 00806a10 (from
  // arguments 1-4 and 5-8), the two flag bytes 0xff
  def(0x00808c50, 8, 'u32', true, (R, ecx, a1, a2, a3, a4, a5, a6, a7, a8) => {
    const m = R.m, E = R.sp;
    m.w32(E - 0x14, DATE_VT);
    m.w16(E - 0xe, 0x76c);
    m.w16(E - 0x10, 0);
    m.w32(E - 4, 0);
    const p = at(R, E - 0x34, 0x009740c0, null, 0x10);
    if (!p) return 0;
    m.w16(p, 0);
    m.w16(p + 2, 0);
    m.w8(p + 4, 0xff);
    m.w16(p + 6, 0);
    m.w16(p + 8, 0);
    m.w8(p + 0xa, 0xff);
    let r = at(R, E - 0x48, 0x00806a10, ecx, E - 0x20, a1, a2, a3, a4);
    m.w32(p, m.u32(r));
    m.w16(p + 4, m.u16(r + 4));
    r = at(R, E - 0x48, 0x00806a10, ecx, E - 0x1a, a5, a6, a7, a8);
    m.w32(p + 6, m.u32(r));
    m.w8(p + 0xd, 0xff);
    m.w8(p + 0xe, 0xff);
    m.w16(p + 0xa, m.u16(r + 4));
    return u32(p);
  });
  // 008098e0: a period entry with three more bytes, added at +4
  def(0x008098e0, 11, null, true, (R, ecx, a1, a2, a3, a4, a5, a6, a7, a8, a9, a10, a11) => {
    const m = R.m, E = R.sp;
    const p = at(R, E - 0x28, 0x00808c50, ecx, a1, a2, a3, a4, a5, a6, a7, a8);
    if (!p) return;
    m.w8(p + 0xc, a9);
    m.w8(p + 0xd, a10);
    m.w8(p + 0xe, a11);
    vat(R, E - 0xc, ecx + 4, 4, p);
  });
  // 00809940: a period entry of kind 5, added at +4
  def(0x00809940, 8, null, true, (R, ecx, a1, a2, a3, a4, a5, a6, a7, a8) => {
    const m = R.m, E = R.sp;
    const p = at(R, E - 0x28, 0x00808c50, ecx, a1, a2, a3, a4, a5, a6, a7, a8);
    if (!p) return;
    m.w8(p + 0xc, 5);
    vat(R, E - 0xc, ecx + 4, 4, p);
  });

  // 008088a0 / 008089d0: the season's first / last transfer date for a
  // year into out: 20 Jul (20 Apr of year+1) unless a period of kind 5
  // among the +4 entries gives it (from the window, 009761a0 / 009762d0)
  function window(R, ecx, out, year, last) {
    const m = R.m, E = R.sp;
    const D = E - 0x1c;
    const k = last ? E - 0x24 : E - 0x20;
    let y = year;
    m.w32(k, 0);
    m.w32(D, DATE_VT);
    if (last) {
      y = u32(year + 1);
      at(R, E - 0x48, 0x009773e0, D, 0x14, 4, y, 0);
    } else at(R, E - 0x44, 0x009773e0, D, 0x14, 7, year, 0);
    m.w32(E - 4, 0);
    m.w8(k, 0);
    let hit = 0;
    for (let b = 0; i8(b) < m.i8(ecx + 0xc);) {
      const e = vat(R, last ? E - 0x3c : E - 0x38, ecx + 4, 0x24, m.u32(k));
      if (m.u8(e + 0xc) === 5) { hit = e; break; }
      b = (b + 1) & 0xff;
      m.w8(k, b);
    }
    if (hit) {
      if (!last) {
        cacheWindow(R, E - 0x3c, E - 0x14, year);
        const r = at(R, E - 0x38, 0x009761a0, WINDOW, m.u16(hit + 6));
        m.w16(D + 6, m.u16(r + 6));
        m.w16(D + 4, m.u16(r + 4));
        const r2 = at(R, E - 0x38, 0x009761a0, D, 1);
        m.w16(D + 6, m.u16(r2 + 6));
        m.w16(out + 4, m.u16(r2 + 4));
        m.w16(out + 6, m.u16(r2 + 6));
      } else {
        if (m.i16(hit) < m.i16(hit + 6)) cacheWindow(R, E - 0x40, E - 0x24, y);
        else cacheWindow(R, E - 0x40, E - 0x14, year);
        const r = at(R, E - 0x3c, 0x009761a0, WINDOW, m.u16(hit));
        m.w16(D + 6, m.u16(r + 6));
        m.w16(D + 4, m.u16(r + 4));
        const r2 = at(R, E - 0x3c, 0x009762d0, D, 1);
        m.w16(D + 6, m.u16(r2 + 6));
        m.w16(out + 4, m.u16(r2 + 4));
        m.w16(out + 6, m.u16(r2 + 6));
      }
    } else {
      m.w16(out + 4, m.u16(D + 4));
      m.w16(out + 6, m.u16(D + 6));
    }
    m.w32(out, DATE_VT);
    return u32(out);
  }
  def(0x008088a0, 2, 'u32', true, (R, ecx, out, year) => window(R, ecx, out, year, false));
  def(0x008089d0, 2, 'u32', true, (R, ecx, out, year) => window(R, ecx, out, year, true));

  // 00808d50: set up a TRANSFER_RULES for a year: its five arrays cleared,
  // the kind's own setup (vftable slot 0), the rule group's first and last
  // transfer dates (+0x40, +0x48), then 006cb590 on the language object
  def(0x00808d50, 1, null, true, (R, ecx, year) => {
    const m = R.m, E = R.sp, s = ecx;
    const lang = at(R, E - 0x1c, 0x009824d0, null, m.u8(0x00d0d312));
    for (const o of [4, 0x10, 0x1c, 0x28, 0x3c]) vat(R, E - 0x20, s + o, 0x18, 1, 1);
    m.w16(s + 0x48, year);
    vat(R, E - 0x1c, s, 0, year);
    const L = E - 8;
    at(R, E - 0x20, 0x008088a0, s, L, year);
    let g = u32(m.u32(s + 0x34) + 0x40);
    m.w16(g + 6, m.u16(L + 6));
    m.w16(g + 4, m.u16(L + 4));
    at(R, E - 0x20, 0x008089d0, s, L, year);
    g = u32(m.u32(s + 0x34) + 0x48);
    m.w16(g + 6, m.u16(L + 6));
    m.w16(g + 4, m.u16(L + 4));
    return at(R, E - 0x1c, 0x006cb590, lang, s);
  });

  // 006cb590 (this: the language object, tr: a TRANSFER_RULES): the
  // object's list of transfer dates (+0x4c, count +0x54) is redone for
  // tr: its entries for tr (+0xc == tr+0x34) are first emptied (slot 3,
  // a counter at S+0xe of them), then for each year from the current one
  // (00d54f9e) less one to one more, each window date of tr (two per
  // period of the +4 array other than kind 5 via 008069c0; two per entry
  // of the +0x28 array via the unnamed helper at 00806160, here inline)
  // that falls in [today+1 day, 600 days on) fills an emptied place (the
  // first one the 0xc02118 functor finds) or is added (slot 1). The list
  // is sorted (qsort, 006c2b50) and its first place found from the end
  // is closed up (slot 5). The frame is 8-aligned: S is esp after the
  // prologue. The dword pushes of the period index carry three stack
  // bytes above it that the original never writes.
  def(0x006cb590, 1, 'u32', true, (R, ecx, tr) => {
    const m = R.m, E = R.sp;
    const S = u32(((E - 4) & ~7) - 0x68);
    const self = ecx, L = u32(self + 0x4c);
    const DT = 0x00ab53bc;
    m.w32(S + 0x14, self);
    m.w8(S + 0xe, 0);
    const d1 = at(R, S - 0xc, 0x00995c20, 0x00d54f98, S + 0x38, 0x258);
    m.w32(S + 0x30, DT);
    m.w16(S + 0x34, m.u16(d1 + 4));
    m.w16(S + 0x36, m.u16(d1 + 6));
    m.w32(S + 0x64, 0);
    m.w32(S + 0x38, DT);
    const d2 = at(R, S - 0xc, 0x00995b80, 0x00d54f98, S + 0x4c, 1);
    m.w32(S + 0x28, DT);
    m.w16(S + 0x2c, m.u16(d2 + 4));
    m.w16(S + 0x2e, m.u16(d2 + 6));
    m.w32(S + 0x4c, DT);
    m.w8(S + 0x64, 1);
    m.w32(S + 0x1c, 0);
    if (m.i16(self + 0x54) > 0) {
      for (let k = 0; ; ) {
        const e = vat(R, S - 8, L, 0x24, k);
        if (m.u32(e + 0xc) === m.u32(tr + 0x34)) {
          // W1-DS: ebx = this, esi = k, edi = the list, ebp = the frame
          withRegs(R, { ebx: self, esi: k, edi: L, ebp: u32(E - 4) }, () => vat(R, S - 0x10, L, 0xc, 0, k, 1));
          m.w8(S + 0xe, m.u8(S + 0xe) + 1);
        }
        k++;
        if (!(i16(k) < m.i16(self + 0x54))) break;
      }
    }
    // the date d (a new or reused 0x14-byte SI_SHORT_DATE) in range?
    const inRange = d => {
      const yr = m.u16(d + 6), dy = m.i16(d + 4);
      if (yr < m.u16(S + 0x2e)) return false;
      if (yr === m.u16(S + 0x2e) && dy < m.i16(S + 0x2c)) return false;
      if (yr > m.u16(S + 0x36)) return false;
      if (yr === m.u16(S + 0x36) && !(dy < m.i16(S + 0x34))) return false;
      return true;
    };
    let d = 0;
    const fresh = () => {
      const p = at(R, S - 8, 0x009740c0, null, 0x14);
      if (!p) return 0;
      m.w32(p, DT); m.w16(p + 6, 0x76c); m.w16(p + 4, 0);
      return p;
    };
    // place d: an emptied place the functor at F accepts, else added
    const place = F => {
      if (m.u8(S + 0xe)) {
        m.w32(F + 4, S + 0x1c);
        m.w32(F, 0x00c02118);
        const base = m.u32(L + 4);
        if (base) {
          const last = m.i16(L + 8) - 1;
          m.w32(F === S + 0x38 ? S + 0x24 : S + 0x20, u32(last));
          for (let k = 0; k <= last; k++) {
            if (at(R, S - 8, m.u32(m.u32(F)), F, u32(m.u32(L + 4) + k * 4)) & 0xff) {
              if ((k & 0xffff) === 0xffff) break;
              // W1-DS: ebx = k, esi = d, edi = the list, ebp = the frame
              withRegs(R, { ebx: k, esi: d, edi: L, ebp: u32(E - 4) }, () => vat(R, S - 0x10, L, 0xc, d, k, 1));
              m.w8(S + 0xe, m.u8(S + 0xe) - 1);
              d = 0;
              return;
            }
          }
        }
      }
      vat(R, S - 8, L, 4, d);
      d = 0;
    };
    let y = (m.u16(0x00d54f9e) - 1) & 0xffff;
    m.w32(S + 0x18, y);
    if (y < m.u16(0x00d54f9e) + 2) {
      do {
        // W1-DS: ebx = the year, esi = 0, ebp = the frame (007cee40 under
        // 00806120 saves them)
        withRegs(R, { ebx: u32(y), esi: 0, ebp: u32(E - 4) }, () => at(R, S - 8, 0x00806120, null, y));
        m.w8(S + 0x10, 0);
        if (m.i8(tr + 0xc) > 0) {
          do {
            const p = vat(R, S - 8, u32(tr + 4), 0x24, m.u32(S + 0x10));
            m.w32(S + 0x20, p);
            if (m.u8(p + 0xc) !== 5) {
              m.w8(S + 0xf, 0);
              do {
                if (!d) { d = fresh(); if (!d) return 0; }
                const h = m.u8(S + 0xf);
                const src = h ? p + 6 : p;
                m.w32(S - 4, d);
                m.w32(S - 8, y);
                m.w32(S - 0x10, m.u32(src));
                m.w16(S - 0xc, m.u16(src + 4));
                at(R, S - 0x14, 0x008069c0, null, m.u32(S - 0x10), m.u32(S - 0xc), y, d);
                m.w8(d + 8, h ? 1 : 0);
                m.w8(d + 0x10, m.u8(S + 0x10));
                m.w32(d + 0xc, m.u32(tr + 0x34));
                if (inRange(d)) place(S + 0x38);
                y = m.u32(S + 0x18);
                m.w8(S + 0xf, h + 1);
              } while (i8(m.u8(S + 0xf)) < 2);
            }
            m.w8(S + 0x10, m.u8(S + 0x10) + 1);
          } while (m.i8(S + 0x10) < m.i8(tr + 0xc));
        }
        m.w8(S + 0x10, 0);
        if (m.i8(tr + 0x30) > 0) {
          do {
            const q = vat(R, S - 8, u32(tr + 0x28), 0x24, m.u32(S + 0x10));
            m.w32(S + 0x24, q);
            m.w8(S + 0xf, 0);
            do {
              if (!d) { d = fresh(); if (!d) return 0; }
              const h = m.u8(S + 0xf);
              const v = m.u16(q + (h ? 0xa : 6));
              const r = at(R, S - 0x14, 0x009761a0, 0x00d55744, v);
              m.w16(d + 6, m.u16(r + 6));
              m.w16(d + 4, m.u16(r + 4));
              m.w8(d + 8, h ? 3 : 2);
              m.w32(d + 0xc, m.u32(tr + 0x34));
              m.w8(d + 0x10, m.u8(S + 0x10));
              if (inRange(d)) place(S + 0x44);
              m.w8(S + 0xf, h + 1);
            } while (i8(m.u8(S + 0xf)) < 2);
            m.w8(S + 0x10, m.u8(S + 0x10) + 1);
          } while (m.i8(S + 0x10) < m.i8(tr + 0x30));
          y = m.u32(S + 0x18);
        }
        y = u32(y + 1);
        m.w32(S + 0x18, y);
      } while ((y & 0xffff) < m.u16(0x00d54f9e) + 2);
      if (d) {
        m.w32(d, DT);
        R.free(d);
      }
    }
    let ret = m.u32(self + 0x50);
    if (ret && m.i16(L + 8) >= 2) {
      at(R, S - 0x14, 0x00a4010e, null, ret, u32(m.i16(L + 8)), 4, 0x006c2b50);
    }
    let k = (m.u16(self + 0x54) - 1) & 0xffff;
    if (i16(k) < 0) return ret;
    for (;;) {
      ret = vat(R, S - 8, L, 0x24, k);
      if (ret) break;
      k = (k - 1) & 0xffff;
      if (i16(k) < 0) return 0;
    }
    const n = m.u16(self + 0x54);
    if (i16(k) + 1 >= i16(n)) return n;
    return vat(R, S - 0x10, L, 0x14, u32(k + 1), u32(n - 1), 1);
  }, { rawStack: true });

  // 008b7ea0: the base of a continental seeding object (+0x14 a comp from
  // 004570d0 on 00d54ee4, or 0 for id -1)
  def(0x008b7ea0, 1, 'u32', true, (R, ecx, id) => {
    const m = R.m, E = R.sp, s = ecx;
    m.w32(s, 0x00c4122c);
    m.w32(E - 0x10, s);
    m.w32(s + 8, 0);
    m.w16(s + 0xc, 0);
    m.w16(s + 0x10, 0);
    m.w32(s + 4, 0x00c2882c);
    m.w32(E - 4, 0);
    let r = 0;
    if (u32(id) !== 0xffffffff) r = at(R, E - 0x1c, 0x004570d0, m.u32(0x00d54ee4), id);
    m.w32(s + 0x14, r);
    return u32(s);
  });

  // constructors of the TRANSFER_RULES base (00809db0) and of two
  // continental seeding kinds (00804fa0, 0089acb0, over 008b7ea0);
  // generated by w1j1_xlate.py
  def(0x00809db0, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, esi = 0, edx = 0;
    eax = ecx;
    m.w32(eax + 0, 0xc02888);
    m.w32(eax + 4, 0xc02618);
    ecx = 0;
    m.w32(eax + 8, ecx);
    m.w8(eax + 0xc, (ecx & 0xff));
    m.w32(eax + 0x14, ecx);
    m.w8(eax + 0x18, (ecx & 0xff));
    m.w32(eax + 0x10, 0xc02648);
    m.w32(eax + 0x20, ecx);
    m.w8(eax + 0x24, (ecx & 0xff));
    m.w32(eax + 0x1c, 0xc02678);
    m.w32(eax + 0x2c, ecx);
    m.w8(eax + 0x30, (ecx & 0xff));
    m.w32(eax + 0x28, 0xc026a8);
    m.w32(eax + 0x40, ecx);
    m.w8(eax + 0x44, (ecx & 0xff));
    m.w32(eax + 0x3c, 0xc026d8);
    m.w8(eax + 0x38, 0xff);
    m.w32(eax + 0x34, ecx);
    m.w8(eax + 0x4a, 1);
    return eax;
  });
  def(0x00804fa0, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, esi = 0, edx = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x008b7ea0, ecx, 3);
    m.w32(esi + 0, 0xc2885c);
    eax = 0;
    m.w16(esi + 0x1c, (eax & 0xffff));
    m.w8(esi + 0x20, (eax & 0xff));
    edx = 0x76c;
    m.w16(esi + 0x1e, (edx & 0xffff));
    ecx = 0xadd61c;
    m.w32(esi + 0x18, ecx);
    m.w16(esi + 0x28, (eax & 0xffff));
    m.w8(esi + 0x2c, (eax & 0xff));
    m.w16(esi + 0x2a, (edx & 0xffff));
    m.w32(esi + 0x24, ecx);
    m.w32(esi + 0x34, eax);
    m.w16(esi + 0x38, (eax & 0xffff));
    m.w16(esi + 0x3c, (eax & 0xffff));
    m.w32(esi + 0x30, 0xc287cc);
    m.w32(esi + 0x44, eax);
    m.w16(esi + 0x48, (eax & 0xffff));
    m.w16(esi + 0x4c, (eax & 0xffff));
    m.w32(esi + 0x40, 0xc287fc);
    m.w32(esi + 0x58, eax);
    m.w32(esi + 0x54, eax);
    m.w32(esi + 0x50, eax);
    eax = esi;
    return eax;
  });
  def(0x0089acb0, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, esi = 0, edx = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x008b7ea0, ecx, 1);
    eax = 0;
    m.w32(esi + 0, 0xc3f0b0);
    m.w16(esi + 0x1c, (eax & 0xffff));
    m.w8(esi + 0x20, (eax & 0xff));
    m.w16(esi + 0x1e, 0x76c);
    m.w32(esi + 0x18, 0xadd61c);
    m.w32(esi + 0x34, eax);
    m.w16(esi + 0x38, (eax & 0xffff));
    m.w16(esi + 0x3c, (eax & 0xffff));
    m.w32(esi + 0x30, 0xc3f084);
    m.w32(esi + 0x2c, eax);
    m.w32(esi + 0x28, eax);
    m.w32(esi + 0x24, eax);
    eax = esi;
    return eax;
  });

  B.withSeh(P, SPEC);
  const api = { PORTS: P, SPEC };
  if (node && module.exports) module.exports = api;
  else root.CMGameRulesTransfer = api;
})(this);
