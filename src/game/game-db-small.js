// W1-E: the small database tables' classes (cm0304.exe 4.1.5): each
// class's constructor (the template's type-0 case, game-db-table.js) and
// its read method (vftable +0xc, "vf3"), with the helpers only they use.
//
// A read method is (this, stream, 1, database, table +8, index, a3) and
// returns 1, or 0 when a field read fails (the classes that check; others
// ignore failures). Most end the same way: the record's ids
// (DATABASE_RECORD vf3, 0071d0b0), then the database's array for the
// class (a fixed offset in the database) gets the object at its id-order
// index (array vf3 with (obj, index, 1)) and the object +8 the index.
//
// Records start with the DATABASE_RECORD part: +0 vftable, +4 / +8 ids,
// +0xc the STRING_CLIENT vftable; names are RAW_STRINGs (3 words) at
// +0x10, +0x20, ... read through their vf2 (0097f010).
//
// The database's version is DATABASE +0xae (u16; .data 0x00d54f76 for the
// global DATABASE): read methods test it against fixed versions (the
// version gates listed in the ledger).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  // looked up when called: in a browser game-db-names.js loads later
  const stringsNew = (...a) => (node ? require('./game-db-names.js') : root.CMGameDbNames).stringsNew(...a);
  const u32 = v => v >>> 0;
  const s8 = v => (v << 24) >> 24;

  const VERSION = 0x00d54f76;               // the global DATABASE +0xae
  const VT_STRING_CLIENT = 0x00ab53ac, VT_SHORT_DATE = 0x00ab53bc;

  // stream reads (W1-D's ports or stand-ins): the result in al
  const r8 = (R, s, p) => R.call(0x009741a0, s, u32(p)) & 0xff;
  const r16 = (R, s, p) => R.call(0x009741b0, s, u32(p)) & 0xff;
  const r16b = (R, s, p) => R.call(0x009741e0, s, u32(p)) & 0xff;
  const r32 = (R, s, p) => R.call(0x00974210, s, u32(p)) & 0xff;
  const r32b = (R, s, p) => R.call(0x009742a0, s, u32(p)) & 0xff;
  const rstr = (R, s, p) => R.vcall(u32(p), 8, s) & 0xff;      // RAW_STRING vf2: read
  const version = R => R.m.u16(VERSION);
  const dbVersion = (R, db) => R.m.u16(u32(db + 0xae));
  const streamVersion = (R, s) => R.vcall(s, 0x10) & 0xffff;   // DATA_STREAM vf4

  // the common end: ids, then the database's array at db+off gets the
  // object at index i (array vf3 (obj, i, 1)), and obj +8 = i
  function recordEnd(R, obj, s, db, a4, i, a6, off) {
    R.call(0x0071d0b0, obj, s, 0, db, a4, i, a6);
    const arr = R.m.u32(R.m.u32(u32(db + off)));
    R.vcall(arr, 0xc, obj, i, 1);
    if (obj !== 0) R.m.w32(obj + 8, i);
    return 1;
  }

  // 00775af0: the array held at ecx gets p at index i (array vf3 (p, i, c));
  // p +8 = i. Returns 1.
  function holderPut(R, holder, p, i, c) {
    R.vcall(R.m.u32(holder), 0xc, p, i, c);
    if (p !== 0) R.m.w32(p + 8, i);
    return 1;
  }

  // 009ad9f0: a 15-bit colour (u16 read with 009741e0) as 0xff rrrrr000
  // ggggg000 bbbbb000 at ecx; 0 (and ecx untouched) when the read fails
  function colour(R, dst, s) {
    const m = R.m;
    const sp = R.sp, t = R.alloca(4);
    try {
      const ok = r16b(R, s, t);
      if (!ok) return 0;
      const v = m.u16(t);
      const hi = ((((v >>> 7) & 0xff) & 0xf8) | 0xffffff00) << 8;
      const mid = (v >>> 2) & 0xf8;
      m.w32(dst, u32(((hi | mid) << 8) | ((v << 3) & 0xff)));
      return 1;
    } finally { R.sp = sp; }
  }

  // 0079cb90: two colours (version < 0x5a: the third is a copy of the
  // first) or three, at ecx, +4, +8
  function colours(R, dst, s) {
    if (version(R) < 0x5a) {
      if (!colour(R, dst, s) || !colour(R, u32(dst + 4), s)) return 0;
      R.m.w32(dst + 8, R.m.u32(dst));
      return 1;
    }
    if (!colour(R, dst, s) || !colour(R, u32(dst + 4), s) || !colour(R, u32(dst + 8), s)) return 0;
    return 1;
  }

  // the record head every constructor writes first: STRING_CLIENT, then the
  // class's two vftables
  function head(R, p, vt0, vt12) {
    R.m.w32(p + 0xc, VT_STRING_CLIENT);
    R.m.w32(p, vt0);
    R.m.w32(p + 0xc, vt12);
  }
  const rawNew = (R, p) => R.call(0x0097ac30, u32(p));

  // -- AWARD (0x60) -------------------------------------------------------
  // 0074c1e0
  function awardNew(R, p) {
    const m = R.m;
    head(R, p, 0x00c0cbcc, 0x00c0cbbc);
    rawNew(R, p + 0x10);
    rawNew(R, p + 0x20);
    m.w32(p + 0x3c, 0); m.w32(p + 0x40, 0); m.w32(p + 0x44, 0);
    m.w16(p + 0x54, 0);
    m.w32(p + 0x50, VT_SHORT_DATE);
    m.w16(p + 0x56, 0x76c);
    m.w32(p + 0x34, 0); m.w32(p + 0x38, 0); m.w32(p + 0x30, 0);
    m.w8(p + 0x4a, 0); m.w8(p + 0x2d, 0); m.w8(p + 0x4b, 0); m.w8(p + 0x4d, 0);
    m.w8(p + 0x4c, 2);
    return p;
  }
  // 0074c280
  function awardRead(R, o, s, _a2, db, a4, i, a6) {
    const sp = R.sp, junk = R.alloca(4);
    R.m.w8(junk, 0);
    try {
      if (!r8(R, s, o + 0x1c) || !r8(R, s, o + 0x2c) || !r8(R, s, o + 0x2d)) return 0;
      if (!(R.call(0x0079cb90, u32(o + 0x3c), s) & 0xff)) return 0;
      if (!r16(R, s, o + 0x48) || !r8(R, s, o + 0x4a) || !r8(R, s, o + 0x4b)) return 0;
      if (!(R.vcall(u32(o + 0x50), 0x10, s) & 0xff)) return 0;
      if (!r32(R, s, o + 0x30) || !r32(R, s, o + 0x34)) return 0;
      if (dbVersion(R, db) >= 0x3c) {
        if (!r8(R, s, o + 0x58)) return 0;
        if (dbVersion(R, db) < 0x5a && !(R.call(0x009ad9f0, u32(o + 0x44), s) & 0xff)) return 0;
        if (!r8(R, s, o + 0x59) || !r8(R, s, o + 0x5a) || !r8(R, s, o + 0x5b) || !r8(R, s, o + 0x5c)) return 0;
        if (dbVersion(R, db) < 0x50 && !r8(R, s, junk)) return 0;
      }
      if (streamVersion(R, s) < 0x2d) R.m.w32(o + 0x38, 0xffffffff);
      else if (!r32(R, s, o + 0x38)) return 0;
      if (dbVersion(R, db) >= 0x83) {
        if (!r8(R, s, o + 0x4c) || !r8(R, s, o + 0x4d)) return 0;
      }
      if (!(R.call(0x0071d0b0, o, s, 0, db, a4, i, a6) & 0xff)) return 0;
      R.call(0x00775af0, R.m.u32(db + 0xc), o, i, 1);
      return 1;
    } finally { R.sp = sp; }
  }

  // -- CONTINENT (0x74) ---------------------------------------------------
  // 00775d90
  function continentNew(R, p) {
    const m = R.m;
    head(R, p, 0x00c173bc, 0x00c173ac);
    stringsNew(R, p, 0x00a770f4, true, [0x10, 0x20, 0x2c, 0x38, 0x48], [0x00775dd0, 0x00775ddd, 0x00775dea, 0x00775df7, 0x00775e04]);
    m.w32(p + 0x64, 0); m.w8(p + 0x68, 0); m.w8(p + 0x6c, 0);
    m.w32(p + 0x60, 0x00adc720);
    m.w8(p + 0x5c, 0);
    return p;
  }
  // 00775b20
  function continentRead(R, o, s, _a2, db, a4, i, a6) {
    const m = R.m;
    if (!r8(R, s, o + 0x1c) || !r8(R, s, o + 0x44) || !r8(R, s, o + 0x54) || !r32b(R, s, o + 0x58)) return 0;
    if (version(R) > 0x4d) {
      if (!r8(R, s, o + 0x5c)) return 0;
      if (version(R) < 0x5c) {
        const b = m.u8(o + 0x5c);
        if (b !== 0 && b !== 1) m.w8(o + 0x5c, 0);
      }
    } else m.w8(o + 0x5c, 0);
    if (a6 & 0xff) m.w32(o + 0x70, 0);
    R.call(0x0071d0b0, o, s, 0, db, a4, i, a6);
    R.call(0x00775af0, m.u32(db + 0x1c), o, i, 1);
    return 1;
  }

  // -- INJURY (0x38) ------------------------------------------------------
  // 0042e2a0
  function injuryNew(R, p) {
    head(R, p, 0x00adbf10, 0x00adbf00);
    rawNew(R, p + 0x10);
    rawNew(R, p + 0x20);
    return p;
  }
  // 00772b50 (read failures ignored)
  function injuryRead(R, o, s, _a2, db, a4, i, a6) {
    rstr(R, s, o + 0x10);
    r8(R, s, o + 0x1c);
    r8(R, s, o + 0x2d);
    if (dbVersion(R, db) >= 0x2f) {
      rstr(R, s, o + 0x20);
      r8(R, s, o + 0x2c);
    }
    if (a6 & 0xff) {
      r8(R, s, o + 0x2e); r16(R, s, o + 0x30); r16(R, s, o + 0x32);
      r8(R, s, o + 0x34); r8(R, s, o + 0x35); r8(R, s, o + 0x36);
    }
    return recordEnd(R, o, s, db, a4, i, a6, 0x20);
  }

  // -- MEDIA_SOURCE (0x40) ------------------------------------------------
  // 00552220
  function mediaNew(R, p) {
    const m = R.m;
    head(R, p, 0x00b11124, 0x00b11114);
    rawNew(R, p + 0x10);
    rawNew(R, p + 0x20);
    m.w32(p + 0x34, 0x00ae2990);
    m.w32(p + 0x38, 0);
    m.w8(p + 0x3c, 0);
    return p;
  }
  // 007e5dc0: the byte-counted pointer list at ecx (+4 block, +8 count)
  // resized to n entries (n a signed byte); with `clear` the new entries
  // past the old count are 0.
  // W1-Z4 (docs/game-heap.md 48): 0074ff40 / 007e5dc0 / 00401050 keep their
  // frames when the register shadow (R.regs, docs 37) knows ebx, i.e. under
  // 007b0730's group setups (game-rules-groups.js), whose callers place
  // them: 007e5dc0 pushes ebx, esi, edi (E-4 .. E-0xc) and the size and the
  // block (E-0x10, E-0x14), and enters 00401050 at E-0x18 with esi = n
  // and edi = the list; 0074ff40 pushes esi (E-4), 0 and n (E-8, E-0xc)
  // and enters 007e5dc0 at E-0x10 with esi = the list. 007d6d40's
  // by-value fixture-group record picks up three bytes of 00401050's ebx
  // slot (2007-205). Elsewhere these are reached by R.call / R.vcall at the
  // caller's own esp, where frame writes would land in the caller's frame:
  // there nothing is written, as before.
  const regOf = (R, r) => {
    const v = R.regs ? R.regs[r] : undefined;
    return v === undefined || v === null ? null : u32(v);
  };
  function placed(R, sp, regs, f) {
    const s = R.sp, old = R.regs;
    R.sp = u32(sp);
    R.regs = Object.assign({}, old, regs);
    try { return f(); } finally { R.sp = s; R.regs = old; }
  }
  function saveRegs(R, E, list) {
    for (const [o, r] of list) if (regOf(R, r) !== null) R.m.w32(u32(E - o), regOf(R, r));
  }
  function smallResize(R, list, n, clear) {
    const m = R.m;
    const k = s8(n);
    let blk;
    if (regOf(R, 'ebx') !== null) {
      const E = R.sp;
      saveRegs(R, E, [[4, 'ebx'], [8, 'esi'], [0xc, 'edi']]);
      m.w32(u32(E - 0x10), u32(k * 4)); m.w32(u32(E - 0x14), m.u32(list + 4));
      blk = placed(R, E - 0x18, { esi: u32(k), edi: u32(list) },
        () => R.call(0x00401050, 0x00eecc70, m.u32(list + 4), u32(k * 4)));
    } else blk = R.call(0x00401050, 0x00eecc70, m.u32(list + 4), u32(k * 4));
    m.w32(list + 4, blk);
    if (clear & 0xff) {
      const old = s8(m.u8(list + 8));
      for (let c = u32(k - old), q = u32(blk + 4 * old); c !== 0; c = u32(c - 1), q = u32(q + 4)) m.w32(q, 0);
    }
  }
  // 0074ff40: append p to that list; its index
  function smallAdd(R, list, p) {
    const m = R.m;
    const n = (m.u8(list + 8) + 1) & 0xff;
    if (regOf(R, 'ebx') !== null) {
      const E = R.sp;
      saveRegs(R, E, [[4, 'esi']]);
      m.w32(u32(E - 8), 0); m.w32(u32(E - 0xc), n);
      placed(R, E - 0x10, { esi: u32(list) }, () => R.call(0x007e5dc0, list, n, 0));
    } else R.call(0x007e5dc0, list, n, 0);
    m.w32(u32(m.u32(list + 4) + 4 * s8(m.u8(list + 8))), p);
    const c = (m.u8(list + 8) + 1) & 0xff;
    m.w8(list + 8, c);
    return u32(c - 1);
  }
  // 00793890
  function mediaRead(R, o, s, _a2, db, a4, i, a6) {
    const m = R.m;
    rstr(R, s, o + 0x10);
    r8(R, s, o + 0x1c);
    rstr(R, s, o + 0x20);
    r8(R, s, o + 0x2c);
    r8(R, s, o + 0x2d);
    if (dbVersion(R, db) >= 0x56) {
      const sp = R.sp, loc = R.alloca(8), N = u32(loc + 4), V = loc;
      try {
        if (!r8(R, s, N)) return 0;
        for (let k = 0; s8(k) < s8(m.u8(N)); k = (k + 1) & 0xff) {
          if (!r32(R, s, V)) return 0;
          R.vcall(u32(o + 0x34), 4, m.u32(V));
        }
      } finally { R.sp = sp; }
    }
    if (a6 & 0xff) {
      r8(R, s, o + 0x2e); r8(R, s, o + 0x2f); r32(R, s, o + 0x30);
    }
    return recordEnd(R, o, s, db, a4, i, a6, 0x24);
  }

  // -- LANGUAGE (0x2c) ----------------------------------------------------
  // 00401370
  function languageNew(R, p) {
    head(R, p, 0x00ab5430, 0x00ab5420);
    rawNew(R, p + 0x10);
    R.m.w32(p + 0x20, 0xffffffff);
    return p;
  }
  // 00721a20 (failures ignored)
  function languageRead(R, o, s, _a2, db, a4, i, a6) {
    rstr(R, s, o + 0x10);
    r8(R, s, o + 0x1c);
    r32(R, s, o + 0x20);
    if (dbVersion(R, db) >= 0x3c) {
      r8(R, s, o + 0x24); r8(R, s, o + 0x25);
      r16(R, s, o + 0x26); r16(R, s, o + 0x28); r16(R, s, o + 0x2a);
    }
    return recordEnd(R, o, s, db, a4, i, a6, 0x28);
  }

  // -- REGION (0x30) ------------------------------------------------------
  // 004e08a0
  function regionNew(R, p) {
    const m = R.m;
    head(R, p, 0x00af4bf4, 0x00af4be4);
    rawNew(R, p + 0x10);
    m.w32(p + 0x24, 0); m.w8(p + 0x28, 0); m.w8(p + 0x2c, 0);
    m.w32(p + 0x20, 0x00af4ae0);
    return p;
  }
  // 0078bfa0: the ids only
  function regionRead(R, o, s, _a2, db, a4, i, a6) {
    return recordEnd(R, o, s, db, a4, i, a6, 0x50);
  }

  // -- SPONSOR (0x30) -----------------------------------------------------
  // 0072bd60
  function sponsorNew(R, p) {
    head(R, p, 0x00c0c60c, 0x00c0c5fc);
    rawNew(R, p + 0x10);
    rawNew(R, p + 0x20);
    return p;
  }
  // 0079d5b0
  function sponsorRead(R, o, s, _a2, db, a4, i, a6) {
    if (!rstr(R, s, o + 0x10) || !r8(R, s, o + 0x1c) || !rstr(R, s, o + 0x20) || !r8(R, s, o + 0x2c)) return 0;
    if (version(R) > 0x4d && !r8(R, s, o + 0x2d)) return 0;
    R.call(0x0071d0b0, o, s, 0, db, a4, i, a6);
    R.call(0x00775af0, R.m.u32(db + 0x54), o, i, 1);
    return 1;
  }

  // -- STADIUM_CHANGE (0x34) ----------------------------------------------
  // 007a1a40 (no name: no STRING_CLIENT part)
  function stadiumChangeNew(R, p) {
    const m = R.m;
    m.w32(p, 0x00c1e2ec);
    m.w32(p + 0x18, VT_SHORT_DATE);
    m.w16(p + 0x1c, 0);
    m.w16(p + 0x1e, 0x76c);
    m.w32(p + 0x20, VT_SHORT_DATE);
    m.w16(p + 0x26, 0x76c);
    m.w16(p + 0x24, 0);
    m.w32(p + 0xc, 0); m.w32(p + 0x10, 0); m.w32(p + 0x14, 0);
    m.w32(p + 0x28, 0xffffffff);
    m.w8(p + 0x2c, 0);
    m.w32(p + 0x30, 0);
    return p;
  }
  // 007a1ad0 (failures ignored)
  function stadiumChangeRead(R, o, s, _a2, db, a4, i, a6) {
    if (a6 & 0xff) {
      r32(R, s, o + 0xc); r32(R, s, o + 0x10); r32(R, s, o + 0x14);
      R.vcall(u32(o + 0x18), 0x10, s);
      R.vcall(u32(o + 0x20), 0x10, s);
      r32(R, s, o + 0x28); r8(R, s, o + 0x2c); r32(R, s, o + 0x30);
    }
    return recordEnd(R, o, s, db, a4, i, a6, 0x5c);
  }

  // -- STAGE_NAME (0x40) --------------------------------------------------
  // 00461440
  function stageNameNew(R, p) {
    head(R, p, 0x00ae4b34, 0x00ae4b24);
    stringsNew(R, p, 0x00a46eee, false, [0x10, 0x20, 0x30], [0x00461481, 0x0046148e, 0x0046149b]);
    return p;
  }
  // 007762a0 (failures ignored)
  function stageNameRead(R, o, s, _a2, db, a4, i, a6) {
    rstr(R, s, o + 0x10); r8(R, s, o + 0x1c);
    rstr(R, s, o + 0x20); r8(R, s, o + 0x2c);
    rstr(R, s, o + 0x30); r8(R, s, o + 0x3c);
    return recordEnd(R, o, s, db, a4, i, a6, 0x60);
  }

  // -- WEATHER (0x70) -----------------------------------------------------
  // 0072bcf0
  function weatherNew(R, p) {
    head(R, p, 0x00c0c5e0, 0x00c0c5d0);
    rawNew(R, p + 0x10);
    return p;
  }
  // 0079c1e0: name, three bytes, then four 20-byte blocks (a u16 and 17
  // bytes each). If (a == b) - c == d over the blocks' first words, taken as
  // ((u16 +0x1c == u16 +0x30) - s16 +0x44 == 0) == s16 +0x58, the four words
  // get fixed values.
  function weatherRead(R, o, s, _a2, db, a4, i, a6) {
    const m = R.m;
    if (!rstr(R, s, o + 0x10) || !r8(R, s, o + 0x6c) || !r8(R, s, o + 0x6d) || !r8(R, s, o + 0x6e)) return 0;
    for (let k = 0; k < 4; k = (k + 1) & 0xff) {
      const e = u32(o + 20 * k);
      if (!r16(R, s, e + 0x1c)) return 0;
      for (let f = 0x1e; f <= 0x2e; f++) if (!r8(R, s, e + f)) return 0;
    }
    const a = m.u16(o + 0x1c) === m.u16(o + 0x30) ? 1 : 0;
    const b = ((a - ((m.u16(o + 0x44) << 16) >> 16)) | 0) === 0 ? 1 : 0;
    if (b === ((m.u16(o + 0x58) << 16) >> 16)) {
      m.w16(o + 0x1c, 0x37); m.w16(o + 0x30, 0x91); m.w16(o + 0x44, 0xe6); m.w16(o + 0x58, 0x12c);
    }
    R.call(0x0071d0b0, o, s, 0, db, a4, i, a6);
    R.vcall(m.u32(m.u32(db + 0x68)), 0xc, o, i, 1);
    m.w32(o + 8, i);
    return 1;
  }

  // -- PLAYER_TYPE (0x20; constructor inlined in its table) ---------------
  // 00772dd0
  function playerTypeRead(R, o, s, _a2, db, a4, i, a6) {
    if (!r8(R, s, o + 0x1c)) return 0;
    if (!(R.call(0x0071d0b0, o, s, 0, db, a4, i, a6) & 0xff)) return 0;
    return recordTail(R, o, db, i, 0x48);
  }
  // the end of recordEnd without the ids
  function recordTail(R, obj, db, i, off) {
    R.vcall(R.m.u32(R.m.u32(u32(db + off))), 0xc, obj, i, 1);
    if (obj !== 0) R.m.w32(obj + 8, i);
    return 1;
  }

  // -- PERSON_DATA (0x14; inlined) ----------------------------------------
  // 00798c20 (failures ignored)
  function personDataRead(R, o, s, _a2, db, a4, i, a6) {
    if (a6 & 0xff) {
      for (let f = 0xc; f <= 0x12; f++) r8(R, s, o + f);
      if (streamVersion(R, s) >= 0x3c) r8(R, s, o + 0x13);
    }
    return recordEnd(R, o, s, db, a4, i, a6, 0x38);
  }

  // -- PLAYING_DATA (0x50; inlined) ---------------------------------------
  // fields +0xc + j (j = 0..0x40) that version < 0x3c files do not have
  // (set to 0 instead of read): j = 24..28, 35, 43..46
  const PLAYING_OLD_ZERO = new Set([24, 25, 26, 27, 28, 35, 43, 44, 45, 46]);
  // 0071ec90
  function playingDataRead(R, o, s, _a2, db, a4, i, a6) {
    const m = R.m;
    if (a6 & 0xff) {
      if (dbVersion(R, db) < 0x3c) {
        for (let j = 0; j < 0x41; j++) {
          if (PLAYING_OLD_ZERO.has(j)) m.w8(o + 0xc + j, 0);
          else r8(R, s, o + 0xc + j);
        }
      } else for (let j = 0; j < 0x41; j++) r8(R, s, o + 0xc + j);
      m.w8(o + 0x4d, 0);
      if (dbVersion(R, db) < 0x66) {
        // an older order of eight bytes
        const b = m.read(u32(o + 0x2f), 8);
        const to = [0x36, 0x33, 0x2f, 0x30, 0x31, 0x32, 0x34, 0x35];   // new +0x2f..+0x36 from old
        to.forEach((f, k) => m.w8(o + 0x2f + k, b[f - 0x2f]));
      }
      if (dbVersion(R, db) >= 0x7e) {
        if (!r8(R, s, o + 0x4e)) return 0;
      } else m.w8(o + 0x4e, 0);
    }
    return recordEnd(R, o, s, db, a4, i, a6, 0x4c);
  }

  // -- NON_PLAYING_DATA (0x28; inlined) -----------------------------------
  // 00788a70: 0x1c bytes from +0xc; version < 0x3c files lack k = 14..19
  function nonPlayingDataRead(R, o, s, _a2, db, a4, i, a6) {
    if (a6 & 0xff) {
      const old = dbVersion(R, db) < 0x3c;
      for (let k = 0; k < 0x1c; k++) {
        if (old && k >= 0xe && k <= 0x13) R.m.w8(o + 0xc + k, 0);
        else r8(R, s, o + 0xc + k);
      }
    }
    return recordEnd(R, o, s, db, a4, i, a6, 0x30);
  }

  // -- COMP_HISTORY (0x28; inlined) ---------------------------------------
  // 0079d040 (failures ignored)
  function compHistoryRead(R, o, s, _a2, db, a4, i, a6) {
    if (a6 & 0xff) {
      r32(R, s, o + 0x10); r16(R, s, o + 0x14);
      r32(R, s, o + 0x18); r32(R, s, o + 0x1c); r32(R, s, o + 0x20); r32(R, s, o + 0x24);
    }
    return recordEnd(R, o, s, db, a4, i, a6, 0x6c);
  }

  // -- STARTING_INJURY (0x28) ---------------------------------------------
  // 0072cd60 (no name part)
  function startingInjuryNew(R, p) {
    const m = R.m;
    m.w32(p, 0x00c0cc04);
    m.w32(p + 0x14, VT_SHORT_DATE); m.w16(p + 0x1a, 0x76c); m.w16(p + 0x18, 0);
    m.w32(p + 0x1c, VT_SHORT_DATE); m.w16(p + 0x22, 0x76c); m.w16(p + 0x20, 0);
    return p;
  }
  // 007a16a0
  function startingInjuryRead(R, o, s, _a2, db, a4, i, a6) {
    if (!r32(R, s, o + 0xc) || !r32(R, s, o + 0x10)) return 0;
    if (!(R.vcall(u32(o + 0x14), 0x10, s) & 0xff) || !(R.vcall(u32(o + 0x1c), 0x10, s) & 0xff)) return 0;
    if (!r8(R, s, o + 0x24) || !r8(R, s, o + 0x25) || !r8(R, s, o + 0x26)) return 0;
    if (!(R.call(0x0071d0b0, o, s, 0, db, a4, i, a6) & 0xff)) return 0;
    R.call(0x00775af0, R.m.u32(db + 0x7c), o, i, 1);
    return 1;
  }

  // -- STARTING_CONFIDENCE (0x14; inlined) --------------------------------
  // 0079d6e0
  function startingConfidenceRead(R, o, s, _a2, db, a4, i, a6) {
    if (!r32(R, s, o + 0xc) || !r16(R, s, o + 0x10) || !r16(R, s, o + 0x12)) return 0;
    if (!(R.call(0x0071d0b0, o, s, 0, db, a4, i, a6) & 0xff)) return 0;
    R.call(0x00775af0, R.m.u32(db + 0x80), o, i, 1);
    return 1;
  }

  // ---- the database's person holder (00749b69: built after the pool) ----
  // Classes with virtual bases: +4 is the virtual-base table (rdata); its
  // +4 / +8 are the offsets of the two virtual bases from +4... each store
  // below re-reads the table as the original does.
  const vb = (R, o, k) => R.m.i32(u32(R.m.u32(o + 4) + k));

  // 0075eba0: an ACTUAL_PERSON part's fields to 0
  function personClear(R, o) {
    const m = R.m;
    for (const k of [8, 0xc, 0x10, 0x20, 0x1c]) m.w32(o + k, 0);
    for (const k of [0x24, 0x26, 0x25, 0x27]) m.w8(o + k, 0);
    m.w32(o + 0x28, 0); m.w8(o + 0x2c, 0); m.w32(o + 0x38, 0); m.w8(o + 0x3c, 0);
    m.w32(o + 0x7c, 0); m.w32(o + 0x80, 0); m.w8(o + 0x94, 0); m.w32(o + 0x64, 0);
    return 0;
  }

  // 00726270 (this, most-derived): with the flag the virtual-base table
  // and the virtual base's STRING_CLIENT part first; then the class's
  // vftables, three SHORT_DATEs (year 1900), the rest 0 / -1, and 0075eba0
  function personPart(R, o, top) {
    const m = R.m;
    if (top) {
      m.w32(o + 4, 0x00c0c0c0);
      m.w32(o + 0xc0, VT_STRING_CLIENT);
      m.w32(o + 0xb4, 0x00ab545c);
      m.w32(o + 0xc0, 0x00ab544c);
      m.w8(o + 0xc4, 0);
    }
    let d = vb(R, o, 4);
    m.w32(o, 0x00c0c0b8);
    m.w32(u32(d + o + 4), 0x00c0bec4);
    d = vb(R, o, 4);
    m.w32(u32(d + o + 0x10), 0x00c0beb4);
    d = vb(R, o, 4);
    m.w32(u32(d + o), u32(d - 0xb0));
    for (const k of [0x14, 0x30, 0x40]) { m.w32(o + k, VT_SHORT_DATE); m.w16(o + k + 6, 0x76c); m.w16(o + k + 4, 0); }
    m.w32(o + 0x4c, 0); m.w8(o + 0x50, 0); m.w32(o + 0x48, 0x00c0bd94);
    m.w32(o + 0x58, 0); m.w32(o + 0x5c, 0); m.w32(o + 0x60, 0); m.w8(o + 0x54, 0);
    m.w32(o + 0x6c, 0); m.w16(o + 0x70, 0); m.w32(o + 0x68, 0x00af5de0); m.w16(o + 0x74, 0);
    m.w32(o + 0x88, 0); m.w32(o + 0x8c, 0); m.w32(o + 0x90, 0); m.w8(o + 0x84, 0);
    m.w32(o + 0x98, 0xffffffff); m.w32(o + 0xa0, 0); m.w8(o + 0xa4, 0); m.w8(o + 0xa8, 0);
    m.w32(o + 0x9c, 0x00c0be84); m.w32(o + 0xac, 0xffffffff);
    R.call(0x0075eba0, o);
    return o;
  }

  // 00791550 (this, most-derived): the holder object (0x100 bytes from the
  // pool) the database keeps at +0xcc
  function holderCtor(R, o, top) {
    const m = R.m;
    if (top) {
      m.w32(o + 4, 0x00c1bb94);
      m.w32(o + 0x54, 0x00c1bb8c);
      m.w32(o + 0x44, VT_STRING_CLIENT);
      m.w32(o + 0x38, 0x00ab545c);
      m.w32(o + 0x44, 0x00ab544c);
      m.w8(o + 0x48, 0);
      R.call(0x00726270, u32(o + 0x50), 0);
    }
    let d = vb(R, o, 4);
    m.w32(o, 0x00c0b3c4);
    m.w32(u32(d + o + 4), 0x00c0b1cc);
    d = vb(R, o, 4);
    m.w32(u32(d + o + 0x10), 0x00c0b1bc);
    d = vb(R, o, 4);
    m.w32(u32(o + d), 0);
    d = vb(R, o, 4);
    m.w32(o, 0x00c1babc);
    m.w32(u32(d + o + 4), 0x00c1b8c4);
    d = vb(R, o, 4);
    m.w32(u32(d + o + 0x10), 0x00c1b8b0);
    let d2 = vb(R, o, 8);
    m.w32(u32(d2 + o + 4), 0x00c1b8a4);
    d = vb(R, o, 4);
    m.w32(u32(d + o), u32(d - 0x34));
    d2 = vb(R, o, 8);
    m.w32(u32(d2 + o), u32(d2 - 0x4c));
    m.w32(o + 0x30, 0);
    m.w32(o + 0x2c, 0);
    return o;
  }

  const PORTS = {
    0x0075eba0: (R, c) => personClear(R, c),
    0x00726270: (R, c, top) => personPart(R, c, top),
    0x00791550: (R, c, top) => holderCtor(R, c, top),
    0x0074c1e0: (R, c) => awardNew(R, c),
    0x0074c280: (R, c, ...a) => awardRead(R, c, ...a),
    0x009ad9f0: (R, c, s) => colour(R, c, s),
    0x0079cb90: (R, c, s) => colours(R, c, s),
    0x00775af0: (R, c, p, i, k) => holderPut(R, c, p, i, k),
    0x00775d90: (R, c) => continentNew(R, c),
    0x00775b20: (R, c, ...a) => continentRead(R, c, ...a),
    0x0042e2a0: (R, c) => injuryNew(R, c),
    0x00772b50: (R, c, ...a) => injuryRead(R, c, ...a),
    0x00552220: (R, c) => mediaNew(R, c),
    0x00793890: (R, c, ...a) => mediaRead(R, c, ...a),
    0x007e5dc0: (R, c, n, clear) => { smallResize(R, c, n, clear); },
    0x0074ff40: (R, c, p) => smallAdd(R, c, p),
    0x00401370: (R, c) => languageNew(R, c),
    0x00721a20: (R, c, ...a) => languageRead(R, c, ...a),
    0x004e08a0: (R, c) => regionNew(R, c),
    0x0078bfa0: (R, c, ...a) => regionRead(R, c, ...a),
    0x0072bd60: (R, c) => sponsorNew(R, c),
    0x0079d5b0: (R, c, ...a) => sponsorRead(R, c, ...a),
    0x007a1a40: (R, c) => stadiumChangeNew(R, c),
    0x007a1ad0: (R, c, ...a) => stadiumChangeRead(R, c, ...a),
    0x00461440: (R, c) => stageNameNew(R, c),
    0x007762a0: (R, c, ...a) => stageNameRead(R, c, ...a),
    0x0072bcf0: (R, c) => weatherNew(R, c),
    0x0079c1e0: (R, c, ...a) => weatherRead(R, c, ...a),
    0x00772dd0: (R, c, ...a) => playerTypeRead(R, c, ...a),
    0x00798c20: (R, c, ...a) => personDataRead(R, c, ...a),
    0x0071ec90: (R, c, ...a) => playingDataRead(R, c, ...a),
    0x00788a70: (R, c, ...a) => nonPlayingDataRead(R, c, ...a),
    0x0079d040: (R, c, ...a) => compHistoryRead(R, c, ...a),
    0x0072cd60: (R, c) => startingInjuryNew(R, c),
    0x007a16a0: (R, c, ...a) => startingInjuryRead(R, c, ...a),
    0x0079d6e0: (R, c, ...a) => startingConfidenceRead(R, c, ...a),
  };

  const api = { PORTS, recordEnd, holderPut, colour, colours };
  if (node && module.exports) module.exports = api;
  else root.CMGameDbSmall = api;
})(this);
