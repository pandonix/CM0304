// W1-F: the CITY, STADIUM, COMP and NATION tables' classes (cm0304.exe
// 4.1.5): constructors (the table template's type-0 case, game-db-table.js)
// and read methods (vftable +0xc), as in game-db-small.js. NATION shares
// the TEAM_CONTAINER base, the arrays and the factory with CLUB
// (game-db-club.js); they are reached through the runtime.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const Club = node ? require('./game-db-club.js') : root.CMGameDbClub;
  const u32 = v => v >>> 0;
  const s8 = v => (v << 24) >> 24;
  const s16 = v => (v << 16) >> 16;

  const VERSION = 0x00d54f76;
  const VT_STRING_CLIENT = 0x00ab53ac;

  const r8 = (R, s, p) => R.call(0x009741a0, s, u32(p)) & 0xff;
  const r16 = (R, s, p) => R.call(0x009741b0, s, u32(p)) & 0xff;
  const r32 = (R, s, p) => R.call(0x00974210, s, u32(p)) & 0xff;
  const r32s = (R, s, p) => R.call(0x009742a0, s, u32(p)) & 0xff;
  const dbv = (R, db) => R.m.u16(u32(db + 0xae));
  const rawNew = (R, p) => R.call(0x0097ac30, u32(p));
  // a constructor's frame at its entry esp E: the exception record (state
  // -1), the object, then the registers `saved`; call(o, ret, ...) enters a
  // callee at E - o with esi = the object and the registers `held`
  const TEB = 0x0efe0000;
  function ctorFrame(R, p, handler, saved, held) {
    const m = R.m, E = R.sp, old = R.regs, w = (o, v) => m.w32(u32(E - o), v);
    const teb = m.segments && m.segments.some(g => g.base === TEB);
    w(4, 0xffffffff); w(8, handler);
    if (teb) { w(0xc, m.u32(TEB)); m.w32(TEB, u32(E - 0xc)); }
    w(0x10, p);
    if (old) saved.forEach((k, i) => { if (old[k] !== undefined && old[k] !== null) w(0x14 + 4 * i, old[k]); });
    const inner = Object.assign({}, old, { esi: u32(p) }, held);
    return {
      w, held: inner,
      call(o, ret, addr, ecx, ...a) {
        a.forEach((v, i) => m.w32(u32(E - o + 4 + 4 * i), v));
        w(o, ret);
        R.sp = u32(E - o); R.regs = inner;
        try { return R.call(addr, ecx, ...a); } finally { R.sp = E; R.regs = old; }
      },
      end() { if (teb) m.w32(TEB, m.u32(u32(E - 0xc))); },
    };
  }
  const head = (R, p, vt0, vt12) => { R.m.w32(p + 0xc, VT_STRING_CLIENT); R.m.w32(p, vt0); R.m.w32(p + 0xc, vt12); };

  // -- CITY (0x44) ------------------------------------------------------------
  // 004b32c0
  function cityNew(R, p) {
    head(R, p, 0x00af05b0, 0x00af05a0);
    rawNew(R, p + 0x10);
    rawNew(R, p + 0x34);
    return p;
  }
  // 007819d0 (failures ignored): u8 +0x1c, two swapped u32 +0x24 +0x28,
  // u8 +0x2c, u32 +0x20 +0x30; from version 0x3c a string +0x34, u8 +0x40,
  // u16 +0x42; then the ids and the database's array at +0x10
  function cityRead(R, o, s, _a2, db, a4, i, a6) {
    const m = R.m;
    r8(R, s, o + 0x1c); r32s(R, s, o + 0x24); r32s(R, s, o + 0x28); r8(R, s, o + 0x2c);
    r32(R, s, o + 0x20); r32(R, s, o + 0x30);
    if (dbv(R, db) >= 0x3c) {
      R.vcall(u32(o + 0x34), 8, s);
      r8(R, s, o + 0x40); r16(R, s, o + 0x42);
    }
    R.call(0x0071d0b0, o, s, 0, db, a4, i, a6);
    R.vcall(m.u32(m.u32(u32(db + 0x10))), 0xc, o, i, 1);
    if (o !== 0) m.w32(o + 8, i);
    return 1;
  }

  // -- STADIUM (0x4c) ---------------------------------------------------------
  // 00793310
  function stadiumNew(R, p) {
    head(R, p, 0x00c1bbd0, 0x00c1bbc0);
    rawNew(R, p + 0x10);
    R.m.w8(p + 0x40, 5); R.m.w8(p + 0x48, 0);
    return p;
  }
  // 00793620: with a6 the capacity fields (+0x28 raised to +0x2c, the sum
  // to at least 750), +0x34, +0x38, +0x3c, +0x40, from version 0x3c five
  // more (before: defaults), from 0x83 +0x48; then +0x1c, +0x20, +0x24,
  // ids, and the holder at database +0x58
  function stadiumRead(R, o, s, _a2, db, a4, i, a6) {
    const m = R.m;
    if (a6 & 0xff) {
      if (!r32(R, s, o + 0x28) || !r32(R, s, o + 0x2c)) return 0;
      const b = m.i32(o + 0x2c);
      if (m.i32(o + 0x28) < b) m.w32(o + 0x28, b);
      if (((m.i32(o + 0x28) + b) | 0) < 0x2ee) m.w32(o + 0x28, 0x2ee);
      if (!r32(R, s, o + 0x34) || !r8(R, s, o + 0x38) || !r32(R, s, o + 0x3c) || !r8(R, s, o + 0x40)) return 0;
      if (dbv(R, db) >= 0x3c) {
        if (!r32(R, s, o + 0x30) || !r16(R, s, o + 0x42) || !r16(R, s, o + 0x44) || !r8(R, s, o + 0x46) ||
          !r8(R, s, o + 0x47) || !r8(R, s, o + 0x41)) return 0;
      } else {
        m.w32(o + 0x30, m.u32(o + 0x28));
        m.w16(o + 0x42, 0x78); m.w16(o + 0x44, 0x46);
        m.w8(o + 0x46, 1); m.w8(o + 0x47, 2); m.w8(o + 0x41, 0);
      }
      if (dbv(R, db) >= 0x83 && !r8(R, s, o + 0x48)) return 0;
    }
    if (!r8(R, s, o + 0x1c) || !r32(R, s, o + 0x20) || !r32(R, s, o + 0x24)) return 0;
    if (!(R.call(0x0071d0b0, o, s, 0, db, a4, i, a6) & 0xff)) return 0;
    R.call(0x00775af0, m.u32(u32(db + 0x58)), o, i, 1);
    return 1;
  }

  // -- COMP (0x68) ------------------------------------------------------------
  // 0072aa40: the competition's counters
  function compClear(R, p) {
    const m = R.m;
    m.w32(p + 0x10, 0); m.w8(p + 0x62, 0); m.w32(p + 0x50, 0); m.w8(p + 0x63, 0);
    m.w32(p + 0x4c, 0); m.w32(p + 0x48, 0); m.w16(p + 0x60, 1);
  }
  // 00401760
  function compNew(R, p) {
    const m = R.m, F = ctorFrame(R, p, 0x00a40759, ['esi', 'edi'], { edi: 0 });
    head(R, p, 0x00ab5e0c, 0x00ab5df8);
    F.w(4, 0);
    m.w32(p + 0x14, 0xffffffff);
    F.call(0x1c, 0x004017a7, 0x0097ac30, u32(p + 0x18)); F.w(4, 1);
    F.call(0x1c, 0x004017b4, 0x0097ac30, u32(p + 0x28)); F.w(4, 2);
    F.call(0x1c, 0x004017c1, 0x0097ac30, u32(p + 0x38)); F.w(4, 3);
    m.w32(p + 0x54, 0); m.w32(p + 0x58, 0); m.w32(p + 0x5c, 0);
    F.call(0x1c, 0x004017d6, 0x0072aa40, p);
    F.end();
    return p;
  }
  // 0072af80
  function compRead(R, o, s, _a2, db, a4, i, a6) {
    const m = R.m;
    if (!r8(R, s, o + 0x24) || !r8(R, s, o + 0x34) || !r8(R, s, o + 0x44)) return 0;
    if (!(R.call(0x0079cb90, u32(o + 0x54), s) & 0xff)) return 0;
    if (!r16(R, s, o + 0x60)) return 0;
    if (dbv(R, db) < 0x21) m.w8(o + 0x63, 0);
    else if (!r8(R, s, o + 0x63)) return 0;
    if (dbv(R, db) >= 0x3c) {
      if (!r8(R, s, o + 0x64)) return 0;
      if (dbv(R, db) < 0x5a && !(R.call(0x009ad9f0, u32(o + 0x5c), s) & 0xff)) return 0;
    }
    if (m.u8(o + 0x63) === 4) {
      if (!(R.vcall(u32(o + 0x28), 8, s) & 0xff)) return 0;
      if (!(R.vcall(u32(o + 0x18), 8, s) & 0xff)) return 0;
    }
    if (!r32(R, s, o + 0x48) || !r32(R, s, o + 0x4c) || !r32(R, s, o + 0x50)) return 0;
    if (a6 & 0xff) {
      if (!r32(R, s, o + 0x10) || !r32(R, s, o + 0x14)) return 0;
      if (dbv(R, db) >= 0x55 && !r8(R, s, o + 0x65)) return 0;
    }
    if (!(R.call(0x0071d0b0, o, s, 0, db, a4, i, a6) & 0xff)) return 0;
    R.call(0x00775af0, m.u32(u32(db + 0x18)), o, i, 1);
    return 1;
  }

  // -- NATION (0x1ec) ---------------------------------------------------------
  // 0075e630 (no ledger row: not a function of its own in the export): an
  // element of the eight +0x14c arrays
  function nationArrNew(R, p) {
    const m = R.m;
    m.w32(p + 4, 0); m.w8(p + 8, 0); m.w32(p, 0x00c12c80); m.w8(p + 0xc, 0);
    return p;
  }
  // 0075e720
  function nationNew(R, p) {
    const m = R.m, F = ctorFrame(R, p, 0x00a76800, ['ebx', 'esi'], {});
    F.call(0x20, 0x0075e745, 0x00759a40, p, 1);
    m.w32(p, 0x00c12d74); m.w32(p + 0xc, 0x00c12d64);
    F.held.ebx = 0; F.w(4, 0);
    F.call(0x1c, 0x0075e760, 0x0097ac30, u32(p + 0x70)); F.w(4, 1);
    F.call(0x1c, 0x0075e76d, 0x0097ac30, u32(p + 0x7c));
    m.w32(p + 0x94, 0x00c12b44); m.w32(p + 0x98, 0); m.w8(p + 0x9c, 0);
    m.w32(p + 0xb0, 0); m.w8(p + 0xb4, 0); m.w8(p + 0xb8, 0); m.w32(p + 0xac, 0x00adc720);
    m.w32(p + 0xd8, 0); m.w8(p + 0xdc, 0); m.w32(p + 0xd4, 0x00c12cac); m.w8(p + 0xe0, 0);
    m.w32(p + 0xe8, 0); m.w8(p + 0xec, 0); m.w32(p + 0xe4, 0x00c12d34);
    m.w32(p + 0xf4, 0); m.w16(p + 0xf8, 0); m.w32(p + 0xf0, 0x00c12a14);
    m.w32(p + 0xfc, 0x00c12b70); m.w32(p + 0x100, 0); m.w8(p + 0x104, 0);
    m.w32(p + 0x13c, 0); m.w16(p + 0x140, 0); m.w32(p + 0x138, 0x00c12d08);
    m.w16(p + 0x144, 0);
    F.w(4, 9);
    F.call(0x30, 0x0075e83b, 0x00a400ac, 0, u32(p + 0x14c), 0x14, 8, 0x0075e630, 0x0075e240);
    F.end();
    m.w8(p + 0x10c, 0); m.w32(p + 0x108, 0); m.w32(p + 0x118, 0); m.w32(p + 0xcc, 0);
    m.w32(p + 0xc8, 0); m.w8(p + 0x11e, 0); m.w8(p + 0x114, 0xff);
    return p;
  }

  // 0075c250 NATION vf3. The frame's locals at the original's offsets
  // (game-db-club.js `frame`). [esp+0x24] is read as a u16 and pushed as a
  // dword (upper half: whatever the stack held), but the +0xd4 ring
  // (0075e290) keeps only the low word.
  function nationRead(R, o, s, _a2, db, a4, i, a6) {
    const m = R.m;
    const e = Club.frame(R, 0x2c);
    const L = k => u32(e - 0x2c + k);
    const cnt = Club.argSlot(R, s);            // [esp+0x30]
    const fail = () => 0;
    try {
      if (a6 & 0xff) {
        r16(R, s, o + 0xc4);
        r32(R, s, o + 0xc8);
        if (dbv(R, db) >= 0x33) {
          r32(R, s, o + 0xcc);
          if (dbv(R, db) < 0x92 && m.i32(o + 0xcc) > 0x186a0) m.w32(o + 0xcc, 0);
        } else m.w32(o + 0xcc, 0);
        r16(R, s, o + 0xbc);
        if (dbv(R, db) >= 0x22) {
          if (!r16(R, s, o + 0xd0) || !r16(R, s, o + 0xd2)) return fail();
        } else {
          R.call(0x009742a0, s, L(0x18));
          m.w16(o + 0xd2, Club.ftol(Club.asFloat(m.u32(L(0x18)))) & 0xffff);
          m.w16(o + 0xd0, 0);
        }
        r32(R, s, o + 0xc0);
        r8(R, s, o + 0x114);
        m.w8(o + 0x114, 0xff);
        R.call(0x009742a0, s, u32(o + 0x118));
        r16(R, s, o + 0x148);
        for (const k of [0x120, 0x124, 0x128, 0x12c, 0x130, 0x134]) if (!r32(R, s, o + k)) return fail();
        m.w32(o + 0x108, 0);
        if (dbv(R, db) >= 0x22) {
          r8(R, s, cnt);
          for (let k = 0; k < s8(m.u8(cnt)); k++) {
            r16(R, s, L(0x24));
            R.vcall(u32(o + 0xd4), 4, m.u32(L(0x24)));
          }
          r8(R, s, cnt);
          for (let k = 0; k < s8(m.u8(cnt)); k++) {
            const p = u32(R.call(0x009740c0, 0, 4));
            if (p === 0) return fail();
            if (!(R.call(0x0075b780, p, s) & 0xff)) return fail();
            R.vcall(u32(o + 0xe4), 4, p);
          }
        } else {
          r8(R, s, cnt);
          for (let k = 0; k < s8(m.u8(cnt)); k++) {
            R.call(0x009742a0, s, L(0x18));
            R.vcall(u32(o + 0xd4), 4, Club.ftol(Club.asFloat(m.u32(L(0x18)))) >>> 0);
          }
        }
        r8(R, s, cnt);
        for (let k = 0; k < s8(m.u8(cnt)); k++) {
          R.call(0x009742a0, s, L(0x18));
          R.vcall(u32(o + 0xfc), 4, m.u32(L(0x18)));
        }
        r16(R, s, L(0x10));
        for (let k = 0; k < s16(m.u16(L(0x10))); k++) {
          r32(R, s, L(0x1c));
          R.vcall(u32(o + 0x138), 4, m.u32(L(0x1c)));
        }
        for (let a = 0; a < 2; a++) {
          for (let b = 0; b < 4; b++) {
            const el = u32(o + 0x14c + 0x14 * (4 * a + b));
            r16(R, s, el + 0x10);
            r8(R, s, cnt);
            for (let k = 0; k < s8(m.u8(cnt)); k++) {
              r32(R, s, L(0x1c));
              R.vcall(el, 4, m.u32(L(0x1c)));
            }
          }
        }
        m.w32(L(0x20), 0); m.w32(L(0x14), 0);   // the loop counters' last values
        if (dbv(R, db) >= 0x91) {
          if (!r16(R, s, L(0x14))) return fail();
          m.w32(L(0x20), 0);
          for (let k = 0; s16(k) < s16(m.u16(L(0x14))); k++) {
            if (!r8(R, s, L(0x28))) return fail();
            const p = u32(R.call(0x00796830, 0, m.u32(L(0x28))));
            if (p === 0) return fail();
            if (R.vcall(p, 4, s) & 0xff) R.vcall(u32(o + 0xf0), 4, p);
            m.w32(L(0x20), k + 1);
          }
        }
        if (dbv(R, db) < 0x6d) { m.w8(o + 0x114, 0xff); m.w32(o + 0x118, 0); }
      } else r16(R, s, o + 0xbc);
      for (const k of [0x90, 0xa4, 0xa5, 0xa6, 0xa7]) r8(R, s, o + k);
      if (a6 & 0xff) {
        r8(R, s, o + 0xbf);
        if (dbv(R, db) >= 0x39) r8(R, s, o + 0x10c);
      }
      if (dbv(R, db) >= 0x41 && !r8(R, s, o + 0xa8)) return fail();
      m.w8(o + 0xbe, 0);
      if (dbv(R, db) >= 0x8c) r8(R, s, o + 0xbe);
      r32(R, s, o + 0x88); r32(R, s, o + 0x8c); r32(R, s, o + 0xa0);
      r8(R, s, cnt);
      for (let k = 0; k < s8(m.u8(cnt)); k++) {
        r32(R, s, L(0x1c));
        R.vcall(u32(o + 0x94), 4, m.u32(L(0x1c)));
      }
      if (m.u16(VERSION) >= 0x6c) r8(R, s, o + 0x11d);
      else m.w8(o + 0x11d, 5);
      if (a6 & 0xff) {
        if (dbv(R, db) >= 0x93) r8(R, s, o + 0x11e);
        else m.w8(o + 0x11e, 0);
      }
      R.call(0x00752470, o, s, 0, db, a4, i, a6);
      R.vcall(m.u32(m.u32(u32(db + 0x2c))), 0xc, o, i, 1);
      m.w32(o + 8, i);
      return 1;
    } finally { R.sp = e; }
  }

  const PORTS = {
    0x004b32c0: (R, p) => cityNew(R, p),
    0x007819d0: (R, o, ...a) => cityRead(R, o, ...a),
    0x00793310: (R, p) => stadiumNew(R, p),
    0x00793620: (R, o, ...a) => stadiumRead(R, o, ...a),
    0x0072aa40: (R, p) => { compClear(R, p); },
    0x00401760: (R, p) => compNew(R, p),
    0x0072af80: (R, o, ...a) => compRead(R, o, ...a),
    0x0075e630: (R, p) => nationArrNew(R, p),
    0x0075e720: (R, p) => nationNew(R, p),
    0x0075c250: (R, o, ...a) => nationRead(R, o, ...a),
  };

  const api = { PORTS };
  if (node && module.exports) module.exports = api;
  else root.CMGameDbGeo = api;
})(this);
