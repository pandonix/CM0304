// W1-H: the TEAM table 00746a40 (cm0304.exe 4.1.5) and its classes:
// TEAM_BASE (type 0, constructor 0044bab0, read 0074d760), TEAM (type 10,
// 00752240 / 007501d0), NATIONAL_TEAM (type 11, 0078c840 / 0078c380), the
// fixture-block record 007a5490 and the small arrays a TEAM fills.
//
// Read methods are (this, stream, a2, database, table +8, index, a6) as in
// game-db-club.js; they return 1, or 0 when a checked read fails.
//
// Locals the original may read before writing them (a failed read leaves a
// temporary as it was) sit at the original's offsets from the entry esp
// (`frame`); a read method that calls another one does so at the original's
// stack depth (`at`), so that the callee's locals land where the original's
// do. Counts read into the stream argument's own slot start as the stream
// pointer (`argSlot`, as in game-db-club.js).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const u32 = v => v >>> 0;
  const s8 = v => (v << 24) >> 24;
  const s16 = v => (v << 16) >> 16;

  const VERSION = 0x00d54f76;               // the global DATABASE +0xae
  const VT_STRING_CLIENT = 0x00ab53ac, VT_SHORT_DATE = 0x00ab53bc;
  const NEW_HANDLER_THIS = 0x00eecc70;
  const ONE = 0x00ab62b8, ZERO = 0x00ab5ee0;   // .rdata doubles 1.0 and 0.0

  const r8 = (R, s, p) => R.call(0x009741a0, s, u32(p)) & 0xff;
  const r16 = (R, s, p) => R.call(0x009741b0, s, u32(p)) & 0xff;
  const r16b = (R, s, p) => R.call(0x009741e0, s, u32(p)) & 0xff;
  const r32 = (R, s, p) => R.call(0x00974210, s, u32(p)) & 0xff;
  const rdbl = (R, s, p) => R.call(0x009742f0, s, u32(p)) & 0xff;
  const dbv = (R, db) => R.m.u16(u32(db + 0xae));
  const newMem = (R, n) => u32(R.call(0x009740c0, 0, n));

  // the original's frame below the entry esp (R.sp): `size` bytes, not
  // filled; returns the entry esp
  function frame(R, size) { const e = R.sp; R.sp = u32(e - size); return e; }
  function argSlot(R, s) { const p = R.alloca(4); R.m.w32(p, s); return p; }
  // run f with the callee's entry esp at E - d (E: this port's entry esp)
  function at(R, E, d, f) {
    const sp = R.sp;
    R.sp = u32(E - d);
    try { return f(); } finally { R.sp = sp; }
  }
  // fld qword / fstp qword of an .rdata double (1.0 or 0.0: no NaN)
  function copyF64(R, dst, src) { R.m.w32(dst, R.m.u32(src)); R.m.w32(dst + 4, R.m.u32(src + 4)); }
  // the double at p compared (fucompp) with the one at q: equal and ordered
  function f64Equal(R, p, q) {
    const dv = new DataView(new ArrayBuffer(16));
    dv.setUint32(0, R.m.u32(p), true); dv.setUint32(4, R.m.u32(p + 4), true);
    dv.setUint32(8, R.m.u32(q), true); dv.setUint32(12, R.m.u32(q + 4), true);
    return dv.getFloat64(0, true) === dv.getFloat64(8, true);
  }

  // -- constructors -------------------------------------------------------------
  // 0044bab0 TEAM_BASE (0x28): a string at +0x10, fields 0074d220
  function teamBaseNew(R, o) {
    const m = R.m;
    m.w32(o + 0xc, VT_STRING_CLIENT);
    m.w32(o, 0x00ae281c);
    m.w32(o + 0xc, 0x00ae280c);
    R.call(0x0097ac30, u32(o + 0x10));
    R.call(0x0074d220, o);
    return o;
  }
  // 0074d220: +0x1c, +0x20 and the bytes +0x24..+0x26 cleared
  function teamBaseClear(R, o) {
    const m = R.m;
    m.w32(o + 0x1c, 0); m.w32(o + 0x20, 0);
    m.w8(o + 0x24, 0); m.w8(o + 0x25, 0); m.w8(o + 0x26, 0);
  }
  // 00752240 TEAM (0xd0): a TEAM_BASE and five arrays
  function teamNew(R, o) {
    const m = R.m;
    R.call(0x0044bab0, o);
    m.w32(o, 0x00c120d4);
    m.w32(o + 0xc, 0x00c120c4);
    m.w32(o + 0x54, 0); m.w8(o + 0x58, 0);
    m.w32(o + 0x50, 0x00adb57c);
    m.w32(o + 0x60, 0); m.w16(o + 0x64, 0); m.w16(o + 0x68, 0);
    m.w32(o + 0x5c, 0x00c11f50);
    m.w32(o + 0x70, 0); m.w8(o + 0x74, 0);
    m.w32(o + 0x6c, 0x00adb57c);
    m.w32(o + 0x7c, 0); m.w8(o + 0x80, 0); m.w8(o + 0x84, 0);
    m.w32(o + 0x78, 0x00c11fd8);
    m.w32(o + 0xac, 0); m.w16(o + 0xb0, 0); m.w16(o + 0xb4, 0);
    m.w32(o + 0xa8, 0x00c12094);
    m.w32(o + 0xc4, 0); m.w8(o + 0xc8, 0);
    m.w32(o + 0xc0, 0x00c11e90);
    copyF64(R, u32(o + 0x28), ONE);
    m.w32(o + 0x34, 0);
    return o;
  }
  // 0078c840 NATIONAL_TEAM (0xe8): a TEAM, two short dates, six bytes
  function nationalNew(R, o) {
    const m = R.m;
    R.call(0x00752240, o);
    m.w32(o, 0x00c1b490);
    m.w32(o + 0xc, 0x00c1b480);
    m.w16(o + 0xd4, 0); m.w32(o + 0xd0, VT_SHORT_DATE); m.w16(o + 0xd6, 0x76c);
    m.w16(o + 0xdc, 0); m.w32(o + 0xd8, VT_SHORT_DATE); m.w16(o + 0xde, 0x76c);
    m.w8(o + 0xe2, 0); m.w8(o + 0xe1, 0); m.w8(o + 0xe3, 0); m.w8(o + 0xe4, 0); m.w8(o + 0xe5, 0);
    m.w8(o + 0xe0, 0x1a);
    return o;
  }

  // -- arrays ---------------------------------------------------------------------
  // 005cdab0 / 006702b0: append with a word capacity at +0xc grown by 10 / 5
  // (realloc through 00401050); returns the new count - 1
  function appendWCap(R, a, v, step) {
    const m = R.m;
    const cap = m.u16(a + 0xc);
    if (m.u16(a + 8) === cap) {
      const c = (cap + step) & 0xffff;
      m.w16(a + 0xc, c);
      at(R, R.sp, 0x10, () => m.w32(a + 4, u32(R.call(0x00401050, NEW_HANDLER_THIS, m.u32(a + 4), u32(s16(c) * 4)))));
    }
    m.w32(u32(m.u32(a + 4) + s16(m.u16(a + 8)) * 4), v);
    m.w16(a + 8, (m.u16(a + 8) + 1) & 0xffff);
    return u32(s16(m.u16(a + 8)) - 1);
  }
  // 004df600: the same with byte count and capacity, grown by 5; returns the
  // new count (as an unsigned byte) - 1
  function appendBCap(R, a, v) {
    const m = R.m;
    const cap = m.u8(a + 0xc);
    if (m.u8(a + 8) === cap) {
      const c = (cap + 5) & 0xff;
      m.w8(a + 0xc, c);
      m.w32(a + 4, u32(R.call(0x00401050, NEW_HANDLER_THIS, m.u32(a + 4), u32(s8(c) * 4))));
    }
    m.w32(u32(m.u32(a + 4) + s8(m.u8(a + 8)) * 4), v);
    const n = (m.u8(a + 8) + 1) & 0xff;
    m.w8(a + 8, n);
    return u32(n - 1);
  }
  // 007d6d00 (vf6): with `release` the data freed and +4 cleared; count 0;
  // with `cap` the capacity 0 too
  function clearW(R, a, release, cap) {
    const m = R.m;
    if ((release & 0xff) && m.u32(a + 4) !== 0) { R.free(m.u32(a + 4)); m.w32(a + 4, 0); }
    m.w16(a + 8, 0);
    if (cap & 0xff) m.w16(a + 0xc, 0);
  }

  // -- reads ----------------------------------------------------------------------
  // 007a5490: two short dates, u16 +0x10, u8 +0x12, u8 +0x13 (version
  // >= 0x86 of the global DATABASE, else 9); 0 at the first failed read
  function fixtureBlockRead(R, o, s) {
    const m = R.m;
    if (!(R.vcall(o, 0x10, s) & 0xff)) return 0;
    if (!(R.vcall(u32(o + 8), 0x10, s) & 0xff)) return 0;
    if (!r16(R, s, o + 0x10)) return 0;
    if (!r8(R, s, o + 0x12)) return 0;
    if (m.u16(VERSION) >= 0x86) { if (!r8(R, s, o + 0x13)) return 0; } else m.w8(o + 0x13, 9);
    return 1;
  }

  // 0074d760 TEAM_BASE vf3: s8 -> +0x20, u8 +0x24, +0x25 (version >= 0x20,
  // else 0; before 0x40 anything but 0 / 1 made 0), u32 +0x1c, +0x26 = 0,
  // the record header, then the database's team array gets it at i; 1
  function teamBaseRead(R, o, s, _a2, db, a4, i, a6) {
    const m = R.m;
    const b = argSlot(R, s);
    r8(R, s, b);
    m.w32(o + 0x20, s8(m.u8(b)));
    r8(R, s, b);
    m.w8(o + 0x24, m.u8(b));
    if (dbv(R, db) >= 0x20) r8(R, s, o + 0x25); else m.w8(o + 0x25, 0);
    r32(R, s, o + 0x1c);
    if (dbv(R, db) < 0x40) {
      const v = m.u8(o + 0x25);
      if (v !== 1 && v !== 0) m.w8(o + 0x25, 0);
    }
    m.w8(o + 0x26, 0);
    R.call(0x0071d0b0, o, s, 0, db, a4, i, a6);
    R.vcall(m.u32(m.u32(u32(db + 0x64))), 0xc, o, i, 1);
    m.w32(o + 8, i);
    return 1;
  }

  // 007501d0 TEAM vf3: with a6, the team's own fields and arrays; with a2,
  // then the TEAM_BASE read
  function teamRead(R, o, s, a2, db, a4, i, a6) {
    const m = R.m;
    const E = frame(R, 0x20);
    const L = k => u32(E - 0x20 + k);
    const cnt = argSlot(R, s);                 // [esp+0x24]
    try {
      if (a6 & 0xff) {
        r8(R, s, o + 0x3c);
        r16(R, s, o + 0x48);
        if (s16(m.u16(o + 0x48)) < 1) m.w16(o + 0x48, 1);
        r32(R, s, o + 0x30);
        r32(R, s, o + 0x38);
        if (dbv(R, db) >= 0x89) {
          r32(R, s, o + 0x34);
          if (dbv(R, db) < 0x8d) m.w32(o + 0x34, 0xffffffff);
        } else m.w32(o + 0x34, 0xffffffff);
        r32(R, s, o + 0x44);
        r32(R, s, o + 0x4c);
        if (dbv(R, db) < 0x38) {
          r32(R, s, L(0x1c));
          R.vcall(u32(o + 0x6c), 4, m.u32(L(0x1c)));
        }
        r32(R, s, o + 0x88);
        r8(R, s, o + 0x8c);
        r8(R, s, o + 0x4a);
        r32(R, s, o + 0x90);
        r8(R, s, L(0x13));
        m.w8(o + 0x94, m.u8(L(0x13)));
        if (dbv(R, db) > 0x35) { r16b(R, s, o + 0xb8); r16b(R, s, o + 0xba); }
        if (dbv(R, db) < 0x3e) { m.w16(o + 0xb8, 0x2710); m.w16(o + 0xba, 0); }
        if (dbv(R, db) >= 0x41) { r16(R, s, o + 0xbc); r16b(R, s, o + 0xbe); } else { m.w16(o + 0xbc, 0); m.w16(o + 0xbe, 0); }
        // three arrays of ids with a byte count, one with a word count
        const ids = arr => {
          r8(R, s, cnt);
          for (let k = 0; s8(k) < s8(m.u8(cnt)); k = (k + 1) & 0xff) {
            r32(R, s, L(0x18));
            R.vcall(u32(o + arr), 4, m.u32(L(0x18)));
          }
        };
        ids(0x50);
        r16(R, s, L(0x14));
        const n = m.u16(L(0x14));
        if (!(s16(m.u16(o + 0x64)) > s16(n))) {
          if (n === 0) R.vcall(u32(o + 0x5c), 0x18, 1, 1);
          else {
            m.w16(o + 0x68, n);
            m.w32(o + 0x60, u32(R.call(0x00401050, NEW_HANDLER_THIS, m.u32(o + 0x60), u32(s16(n) * 4))));
          }
        }
        for (let k = 0; s16(k) < s16(m.u16(L(0x14))); k = (k + 1) & 0xffff) {
          r32(R, s, L(0x18));
          R.vcall(u32(o + 0x5c), 4, m.u32(L(0x18)));
        }
        ids(0x6c);
        ids(0x78);
        if (dbv(R, db) >= 0x27) { if (!r8(R, s, o + 0xa4)) return 0; }
        if (dbv(R, db) >= 0x29) {
          r16(R, s, L(0x14));
          for (let k = 0; s16(s8(k)) < s16(m.u16(L(0x14))); k = (k + 1) & 0xff) {
            const p = newMem(R, 0x14);
            if (p === 0) return 0;
            m.w16(p + 4, 0); m.w32(p, VT_SHORT_DATE); m.w16(p + 6, 0x76c);
            m.w16(p + 0xc, 0); m.w32(p + 8, VT_SHORT_DATE); m.w16(p + 0xe, 0x76c);
            if (!(R.call(0x007a5490, p, s) & 0xff)) return 0;
            R.vcall(u32(o + 0xa8), 4, p);
          }
        }
        if (dbv(R, db) >= 0x44) { if (!r32(R, s, o + 0x40)) return 0; } else m.w32(o + 0x40, 0xffffffff);
        if (dbv(R, db) >= 0x88) { if (!rdbl(R, s, o + 0x28)) return 0; } else copyF64(R, u32(o + 0x28), ONE);
        if (dbv(R, db) < 0x8b && f64Equal(R, u32(o + 0x28), ZERO)) copyF64(R, u32(o + 0x28), ONE);
      }
      if (a2 & 0xff) at(R, E, 0x3c, () => R.call(0x0074d760, o, s, 0, db, a4, i, a6));
      return 1;
    } finally { R.sp = E; }
  }

  // 0078c380 NATIONAL_TEAM vf3: with a6, two short dates and up to six
  // bytes (by version); with a2, the TEAM and TEAM_BASE reads
  function nationalRead(R, o, s, a2, db, a4, i, a6) {
    const m = R.m;
    const E = R.sp;
    if (a6 & 0xff) {
      if (!(R.vcall(u32(o + 0xd0), 0x10, s) & 0xff)) return 0;
      if (!(R.vcall(u32(o + 0xd8), 0x10, s) & 0xff)) return 0;
      if (!r8(R, s, o + 0xe0)) return 0;
      if (!r8(R, s, o + 0xe1)) return 0;
      m.w8(o + 0xe2, 0);
      if (dbv(R, db) >= 0x1f && !r8(R, s, o + 0xe2)) return 0;
      m.w8(o + 0xe3, 0);
      if (dbv(R, db) >= 0x5d && !r8(R, s, o + 0xe3)) return 0;
      m.w8(o + 0xe4, 0);
      if (dbv(R, db) >= 0x69 && !r8(R, s, o + 0xe4)) return 0;
      if (dbv(R, db) >= 0x7c && !r8(R, s, o + 0xe5)) return 0;
    }
    if (a2 & 0xff) {
      if (!(at(R, E, 0x2c, () => R.call(0x007501d0, o, s, 0, db, a4, i, a6)) & 0xff)) return 0;
      if (!(at(R, E, 0x2c, () => R.call(0x0074d760, o, s, 0, db, a4, i, a6)) & 0xff)) return 0;
    }
    return 1;
  }

  // -- the TEAM table instance ------------------------------------------------------
  // The W1-E template (game-db-table.js; tools/game-oracle/
  // w1h_template_check.py checks it in the exe) with the type-0 case TEAM_BASE
  // (0x28, 0044bab0), run at the original's stack depths as in
  // game-db-club.js tableLoadF. game-db-people.js tableLoadH is the shared
  // body.

  const PORTS = {
    0x0044bab0: (R, p) => teamBaseNew(R, p),
    0x0074d220: (R, p) => { teamBaseClear(R, p); },
    0x00752240: (R, p) => teamNew(R, p),
    0x0078c840: (R, p) => nationalNew(R, p),
    0x005cdab0: (R, a, v) => appendWCap(R, a, v, 10),
    0x006702b0: (R, a, v) => appendWCap(R, a, v, 5),
    0x004df600: (R, a, v) => appendBCap(R, a, v),
    0x007d6d00: (R, a, r, c) => { clearW(R, a, r, c); },
    0x007a5490: (R, o, s) => fixtureBlockRead(R, o, s),
    0x0074d760: (R, o, ...a) => teamBaseRead(R, o, ...a),
    0x007501d0: (R, o, ...a) => teamRead(R, o, ...a),
    0x0078c380: (R, o, ...a) => nationalRead(R, o, ...a),
  };

  const api = { PORTS, frame, argSlot, at, copyF64, f64Equal };
  if (node && module.exports) module.exports = api;
  else root.CMGameDbTeam = api;
})(this);
