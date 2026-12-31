// W1-E4: the database load 00749ae0 itself (cm0304.exe 4.1.5) and the
// leg-E functions it runs between the table steps:
//   00749ae0: open the database file, check its version, read every table
//     (the table steps of legs E-K), pl_hist, the person languages, then
//     link the records (007350f0), the language indices (0072fce0), the
//     human manager's defaults (00790b10), the fixed-id pass (0072fec0) and
//     the current language (0072e070);
//   007350f0: each record of each table gets its "link" method (vftable
//     +0x10) called; the methods turn the indices read from the file into
//     record pointers through one resolver per table (the 00731xxx family);
//   00790b10 / 00761600: defaults of the human manager object, one random
//     draw (RANDOM::get, through __allmul);
//   00437c70: the progress callback 00749ae0 calls between groups.
//
// A port is fn(R, ecx, ...stack arguments), as in game-rt.js. Frame objects
// whose address the original passes on sit where the original keeps them
// (entry esp minus the same offset) and the callees that own such objects
// are entered with R.sp at the original's esp (`at`). Comments are in our
// own words; addresses only.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const GM = node ? require('./game-mem.js') : root.CMGameMem;
  const u32 = v => v >>> 0;
  const s8 = v => (v << 24) >> 24;
  const s16 = v => (v << 16) >> 16;
  const s32 = v => v | 0;

  function push(R, sp, args) {
    for (let i = 0; i < args.length; i++) if (args[i] !== undefined && args[i] !== null) R.m.w32(u32(sp + 4 + 4 * i), args[i]);
  }
  // a call whose entry esp (the return-address slot) is sp; the stack
  // arguments are stored where the original pushed them
  function at(R, sp, addr, ecx, ...args) {
    const s = R.sp;
    push(R, sp, args);
    R.sp = u32(sp);
    try { return R.call(addr, ecx, ...args); } finally { R.sp = s; }
  }
  // a stack slot for the ports that pass the address of one of their own
  // argument slots on (the slot is the original's; the address is not
  // compared, the stack is not part of the state comparison)
  function withSlot(R, v, f) {
    const s = R.sp;
    try { const p = R.alloca(4); R.m.w32(p, v); return f(p); } finally { R.sp = s; }
  }
  // the object at a virtual base: obj + 4 + the vbtable's entry k
  const vbase = (m, o, k) => u32(o + 4 + m.u32(u32(m.u32(u32(o + 4)) + 4 * k)));
  // an adjustor thunk: this minus the displacement stored just below it
  const adj = (m, o) => u32(o - m.u32(u32(o - 4)));

  // -- the resolvers (00731xxx family, 0072eb50) ----------------------------------
  // this: the database; slot: the address of a field holding an index read
  // from the file. In the database's mode 0 or the resolver's own mode
  // (+0xc8), the index becomes the table's record (its vf9, +0x24) or 0
  // (index -1, or past the table's count); in mode 3 a tagged pointer loses
  // its tag bit; any other mode: 0. The table is the container at the
  // database's +off (its +0: the array).
  function resolve(R, db, slot, mode, off) {
    const m = R.m;
    const md = m.u8(u32(db + 0xc8));
    if (md === mode || md === 0) {
      const v = m.u32(slot);
      if (v === 0xffffffff) { m.w32(slot, 0); return 0xffffff01; }
      const t = m.u32(m.u32(u32(db + off)));
      if (s32(v) < s32(m.u32(u32(t + 8)))) {
        const r = u32(R.vcall(t, 0x24, v));
        m.w32(slot, r);
        return u32((r & ~0xff) | 1);
      }
      m.w32(slot, 0);
      return 1;
    }
    if (md !== 3) return 0;                 // (007317ec: al = 0 in the other mode)
    const p = m.u32(slot);
    if (!p) return 0;
    const q = m.u32(p);
    if (!(q & 1)) return u32((q & ~0xff) | 1);
    const r = u32(q & 0xfffffffe);
    m.w32(slot, r);
    return u32((r & ~0xff) | 1);
  }
  // address: [mode the resolver accepts besides 0, the table's offset in
  // the database]
  const RESOLVERS = {
    0x007316e0: [1, 0x10], 0x00731750: [1, 0x14], 0x007317c0: [1, 0x18], 0x00731830: [1, 0x1c],
    0x007318a0: [1, 0x20], 0x00731910: [1, 0x28], 0x00731980: [1, 0x2c], 0x007319f0: [1, 0x50],
    0x00731a60: [1, 0x54], 0x00731ad0: [1, 0x58], 0x00731b40: [1, 0x60], 0x00731bb0: [1, 0x64],
    0x00731c20: [1, 0x68], 0x00731de0: [1, 0x6c],
    0x00731c90: [2, 0x3c], 0x00731d00: [2, 0x40], 0x00731d70: [2, 0x44], 0x00731e50: [2, 0x30],
    0x00731ec0: [2, 0x4c], 0x00731f30: [2, 0x38], 0x0072eb50: [2, 0x34],
  };
  const rs = (R, a, db, slot) => R.call(a, db, slot);

  // 00731fa0: the 00731bb0 resolver on a copy of the field (in the argument
  // slot); the field is written only when it succeeds
  function resolveCopy(R, db, field) {
    const m = R.m;
    return withSlot(R, m.u32(field), p => {
      const r = rs(R, 0x00731bb0, db, p);
      if (!(r & 0xff)) return r & ~0xff;
      m.w32(field, m.u32(p));
      return 1;
    });
  }
  // 0072ebc0 / 0072ec00: the 0072eb50 resolver on a copy, then the record
  // cast (007220f0 to PLAYER, 007220b0 to NON_PLAYER); 1 when resolved
  function resolveCast(R, db, field, cast) {
    const m = R.m;
    return withSlot(R, m.u32(field), p => {
      const r = rs(R, 0x0072eb50, db, p);
      if (!(r & 0xff)) return r & ~0xff;
      const v = m.u32(p);
      if (!v) { m.w32(field, 0); return 1; }
      m.w32(field, u32(R.call(cast, v)));
      return 1;
    });
  }
  // 007220f0 / 007220b0: dynamic_cast of a PERSON to PLAYER / NON_PLAYER
  const castTo = target => (R, o) => {
    const s = R.sp, a = u32(s - 0x18);
    [o, 0, 0x00d0b6d4, target, 0].forEach((v, i) => R.m.w32(u32(a + 4 + 4 * i), v));
    R.m.w32(a, target === 0x00d0b704 ? 0x00722104 : 0x007220c4);
    R.sp = a;
    try { return R.call(0x00a40114, null, o, 0, 0x00d0b6d4, target, 0); } finally { R.sp = s; }
  };

  // -- the record arrays' element access (vf8, +0x20) -----------------------------
  // index checked against the count (16-bit or 8-bit, signed), the
  // element's address; out of range: the error report and a static slot
  function elemAt(R, o, i, wide, bad) {
    const m = R.m;
    const k = wide ? s16(i) : s8(i);
    const n = wide ? s16(m.u16(u32(o + 8))) : s8(m.u8(u32(o + 8)));
    if (k < 0 || k >= n) {
      R.call(0x00981500, null, 1, 0x00ab6298, 0);
      return bad;
    }
    return u32(m.u32(u32(o + 4)) + 4 * k);
  }

  // -- 0072ca20: each record of a table gets its link method --------------------
  // this: the table; (database, flag dword, mode). The count is read once;
  // vf9 (+0x24) gives the record; in mode 3 a tagged record is first put
  // back untagged (the table's vf3, +0xc); the record's +0x10 gets
  // (1, database, flag).
  function linkTable(R, tbl, db, flag, mode) {
    const m = R.m;
    const arr = () => m.u32(tbl);
    const n = s32(m.u32(u32(arr() + 8)));
    for (let i = 0; i < n; i++) {
      let rec = u32(R.vcall(arr(), 0x24, i));
      if (!rec) continue;
      if ((mode & 0xff) === 3) {
        const q = m.u32(rec);
        if (q & 1) {
          rec = u32(q & 0xfffffffe);
          R.vcall(arr(), 0xc, rec, i, 0);
        }
      }
      R.vcall(rec, 0x10, 1, db, flag);
    }
    return u32((n & ~0xff) | 1);
  }

  // -- 007350f0: link all records ----------------------------------------------
  // this: the database; mode (0 on load). The flag passed on is the
  // database's +0xac in the low byte; the upper three bytes are those of
  // the database's own address (the original keeps the byte in the slot
  // where it saved ecx). The +0xa4 language index is resolved first; the
  // person languages (+0xec, 007855a0) are linked when the flag is set.
  const LINK_TABLES = [0x0c, 0x10, 0x14, 0x18, 0x1c, 0x24, 0x28, 0x2c, 0x30, 0x34, 0x38, 0x3c, 0x40, 0x44, 0x48,
    0x4c, 0x50, 0x54, 0x58, 0x5c, 0x60, 0x64, 0x68, 0x6c, 0x70, 0x74, 0x78, 0x7c, 0x80, 0x84, 0x88];
  function linkAll(R, db, mode) {
    const m = R.m;
    const f = m.u8(u32(db + 0xac));
    m.w8(u32(db + 0xc8), mode);
    rs(R, 0x00731910, db, u32(db + 0xa4));
    const flag = u32((db & 0xffffff00) | f);
    let r = 0;
    for (const o of LINK_TABLES) r = R.call(0x0072ca20, m.u32(u32(db + o)), db, flag, mode);
    if (!f) return u32(r & ~0xff);
    return R.call(0x007855a0, m.u32(u32(db + 0xec)), db);
  }
  // 007855a0: the person-language list (this): each item's person (+0,
  // 0072eb50) and language (+4, 00731910); always 1
  function linkPersonLangs(R, o, db) {
    const m = R.m;
    let i = 0;
    for (; i < s32(m.u32(u32(o + 8))); i++) {
      const it = u32(R.vcall(o, 0x24, i));
      rs(R, 0x0072eb50, db, it);
      rs(R, 0x00731910, db, u32(it + 4));
    }
    return u32((m.u32(u32(o + 8)) & ~0xff) | 1);
  }

  // -- the records' link methods (vftable +0x10: (base?, database, flag)) -----
  // `base` set: the class's bases are linked too (with base 0)
  const ok = () => 1;
  // 00796b80 PERSON_NAME
  const personName = (R, o, b, db) => { rs(R, 0x00731980, db, u32(o + 0x18)); return 1; };
  // 00781750 CITY
  const city = (R, o, b, db) => { rs(R, 0x00731980, db, u32(o + 0x20)); rs(R, 0x00731c20, db, u32(o + 0x30)); return 1; };
  // 00793380 STADIUM
  function stadium(R, o, b, db, flag) {
    rs(R, 0x007316e0, db, u32(o + 0x20));
    if (flag & 0xff) { rs(R, 0x00731ad0, db, u32(o + 0x24)); rs(R, 0x00731750, db, u32(o + 0x3c)); }
    return 1;
  }
  // 00762690 CONTRACT (vf2: one argument, the database): +8 by the flag at +0xc
  const contract = (R, o, db) => { rs(R, R.m.u8(u32(o + 0xc)) ? 0x00731980 : 0x00731750, db, u32(o + 8)); return 1; };
  // 0072a090 (VIRTUAL_PLAYER, through the 004023f0 thunk)
  function virtualPlayer(R, o, b, db, flag) {
    if (flag & 0xff) resolveCopy(R, db, u32(o - 0x10));
    if (b & 0xff) R.call(0x0072bdc0, u32(o - 0x10), 0, db, flag);
    return 1;
  }
  // 00768060 (ACTUAL_PLAYER, through the 0076d7d0 thunk)
  function actualPlayer(R, o, b, db, flag) {
    const m = R.m;
    if (flag & 0xff) {
      rs(R, 0x00731ec0, db, u32(o - 0x14));
      const h = m.u32(u32(o - 0x78));
      if (h) R.call(0x00797410, h, db);
    }
    if (b & 0xff) {
      R.call(0x0072bdc0, u32(o - 0x98), 0, db, flag);
      R.call(0x0075fd90, u32(m.u32(u32(m.u32(u32(o - 0xa0)) + 8)) + o + 0x14), 0, db, flag);
    }
    return 1;
  }
  // 00797410: two byte-counted lists (+4 / +0xc and +0x10 / +0x18); each
  // present item gets its link (007720e0, 007827c0); the item is fetched a
  // second time when the index is still below the (re-read) count
  function playerHistory(R, o, db) {
    const m = R.m;
    for (const [L, cnt, f] of [[4, 0xc, 0x007720e0], [0x10, 0x18, 0x007827c0]]) {
      const list = u32(o + L);
      for (let k = 0; k < s8(m.u8(u32(o + cnt))); k = s8(k + 1)) {
        if (k < 0 || k >= s8(m.u8(u32(o + cnt)))) continue;
        if (!R.vcall(list, 0x24, k)) continue;
        const it = k < s8(m.u8(u32(o + cnt))) ? u32(R.vcall(list, 0x24, k)) : 0;
        R.call(f, it, db);
      }
    }
    return 1;
  }
  // 007720e0 / 007a5550 / 007827c0 / 007837f0 / 00775080
  const histItem = (R, o, db) => { rs(R, 0x007318a0, db, u32(o + 4)); return 1; };
  const clubLink = (R, o, db) => { rs(R, 0x00731a60, db, o); return 1; };
  const histItem2 = (R, o, db) => { const p = R.m.u32(u32(o + 0x20)); if (p) R.call(0x007837f0, p, db); return 1; };
  function histDetail(R, o, db) {
    rs(R, 0x00731bb0, db, u32(o + 0x2c));
    rs(R, 0x00731bb0, db, u32(o + 0x30));
    R.call(0x00775080, u32(o + 0x10), db);
    return 1;
  }
  function histTriple(R, o, db) {
    for (const k of [0xc, 0x10, 0x14]) rs(R, 0x00731b40, db, u32(o + k));
    return 1;
  }
  // 0075fd90: the person part (this is the person base inside the object)
  function person(R, o, b, db, flag) {
    const m = R.m;
    if (!(flag & 0xff)) return 1;
    rs(R, 0x00731c90, db, u32(o - 0xac));
    rs(R, 0x00731d00, db, u32(o - 0xa8));
    rs(R, 0x00731d70, db, u32(o - 0xa4));
    rs(R, 0x00731980, db, u32(o - 0x94));
    resolveCopy(R, db, u32(o - 0x8c));
    resolveCopy(R, db, u32(o - 0x7c));
    rs(R, 0x00731f30, db, u32(o - 0x38));
    rs(R, 0x007316e0, db, u32(o - 0x98));
    // the contracts: vf2 (+8) of each item of the byte-counted list at -0x6c
    const L = u32(o - 0x6c);
    for (let k = 0; k < s8(m.u8(u32(o - 0x64))); k = s8(k + 1)) {
      const it = u32(R.vcall(L, 0x24, k));
      R.vcall(it, 8, db);
    }
    // the linked list at -0x5c (cursor kept at -0x54): vf1 (+4) of each
    m.w32(u32(o - 0x54), m.u32(u32(o - 0x5c)));
    for (;;) {
      const n = m.u32(u32(o - 0x54));
      if (!n) break;
      const it = m.u32(n);
      m.w32(u32(o - 0x54), m.u32(u32(n + 4)));
      if (!it) break;
      R.vcall(it, 4, db);
    }
    const rel = m.u32(u32(o - 0x34));
    if (rel) R.call(0x0079a780, rel, db);
    // the 16-bit counted array at -0x4c, from the end: 00731750 on each
    const A = u32(o - 0x4c);
    for (let k = s16(m.u16(u32(o - 0x44)) - 1); k > -1; k = s16(k - 1)) {
      rs(R, 0x00731750, db, u32(R.vcall(A, 0x20, k & 0xffff)));
    }
    return 1;
  }
  // 0079a780: a byte-counted list of 8-byte links, from the end; a link
  // that does not resolve (00787960) is removed (vf4 (+0x10): index, 1, 1)
  function relations(R, o, db) {
    const m = R.m;
    for (let k = s8(m.u8(u32(o + 8)) - 1); k > -1; k = s8(k - 1)) {
      const it = u32(R.vcall(o, 0x1c, k & 0xff));
      if (!(R.call(0x00787960, it, db) & 0xff)) R.vcall(o, 0x10, k & 0xff, 1, 1);
    }
    return 1;
  }
  // 00787960: a link by kind (+1): 1-5 pick the resolver for +4 (0 there:
  // 0); other kinds clear +4
  function relation(R, o, db) {
    const m = R.m;
    const k = s8(m.u8(u32(o + 1)));
    const f = { 1: 0x00731750, 2: 0x00731980, 3: 0x0072eb50, 5: 0x00731ad0 }[k];
    const slot = u32(o + 4);
    if (k === 4) resolveCopy(R, db, slot);
    else if (f) rs(R, f, db, slot);
    else { m.w32(slot, 0); return 1; }
    return m.u32(slot) ? 1 : 0;
  }
  // 0081b3d0: an 8-byte item of a byte-counted list (0 out of range)
  function item8(R, o, i) {
    const m = R.m;
    const k = s8(i);
    if (k < 0 || k >= s8(m.u8(u32(o + 8)))) return 0;
    return u32(m.u32(u32(o + 4)) + 8 * k);
  }
  // 0074d240 TEAM_BASE
  const teamBase = (R, o, b, db) => { rs(R, R.m.u8(u32(o + 0x24)) ? 0x00731980 : 0x00731750, db, u32(o + 0x1c)); return 1; };
  // 007508b0 TEAM
  function team(R, o, b, db, flag) {
    const m = R.m;
    let changed = false;
    if (flag & 0xff) {
      const p = u32(o + 0x30);
      if (rs(R, 0x007317c0, db, p) & 0xff) {
        const c = m.u32(p);
        if (c) {
          const id = s32(R.vcall(c, 8));
          if (id <= 0x4e0062 && (id >= 0x4e005e || (id >= 0x4de062 && id <= 0x4de064))) {
            m.w32(p, u32(R.call(0x00404230, m.u32(u32(db + 0x18)), 0x13dbb8)));
          }
        }
      }
      for (const k of [0x38, 0x34, 0x40]) rs(R, 0x007317c0, db, u32(o + k));
      rs(R, 0x00731ad0, db, u32(o + 0x44));
      resolveCast(R, db, u32(o + 0x4c), 0x007220b0);
      rs(R, 0x007317c0, db, u32(o + 0x88));
      rs(R, 0x007317c0, db, u32(o + 0x90));
      // four arrays of staff (NON_PLAYER) and players
      const byteArr = (A, C, cast) => {
        for (let k = 0; k < s8(m.u8(u32(o + C))); k = s8(k + 1)) {
          const e = u32(R.vcall(u32(o + A), 0x20, k & 0xff));
          if (resolveCast(R, db, e, cast) & 0xff) changed = true;
        }
      };
      byteArr(0x50, 0x58, 0x007220b0);
      for (let k = s16(m.u16(u32(o + 0x64)) - 1); k > -1; k = s16(k - 1)) {
        const e = u32(R.vcall(u32(o + 0x5c), 0x20, k & 0xffff));
        if (resolveCast(R, db, e, 0x007220f0) & 0xff) changed = true;
      }
      byteArr(0x6c, 0x74, 0x007220b0);
      byteArr(0x78, 0x80, 0x007220f0);
      if (changed) {
        // empty entries removed (vf4 (+0x10): index, 0, 0), from the end
        const sweep = (A, n) => {
          for (let k = n - 1; k > -1; k--) {
            if (m.u32(u32(m.u32(u32(o + A + 4)) + 4 * k)) === 0) R.vcall(u32(o + A), 0x10, k, 0, 0);
          }
        };
        sweep(0x50, s8(m.u8(u32(o + 0x58))));
        sweep(0x5c, s16(m.u16(u32(o + 0x64))));
        sweep(0x6c, s8(m.u8(u32(o + 0x74))));
        sweep(0x78, s8(m.u8(u32(o + 0x80))));
      }
    }
    if (b & 0xff) R.call(0x0074d240, o, 0, db, flag);
    return 1;
  }
  // 0078ffd0 (ACTUAL_NON_PLAYER, through the 00790a90 thunk)
  function actualNonPlayer(R, o, b, db, flag) {
    const m = R.m;
    if (flag & 0xff) rs(R, 0x00731e50, db, u32(o - 8));
    if (b & 0xff) {
      R.call(0x0072bdc0, u32(o - 0x2c), 0, db, flag);
      R.call(0x0075fd90, u32(m.u32(u32(m.u32(u32(o - 0x34)) + 8)) + o + 0x80), 0, db, flag);
    }
    return 1;
  }
  // 007527c0 TEAM_CONTAINER: the byte-counted club list (+0x58, count +0x60)
  // through 00731fa0; the 8-byte links (+0x64, count +0x6c) from the end
  function teamContainer(R, o, b, db, flag) {
    const m = R.m;
    if (!(flag & 0xff)) return 1;
    for (let k = 0; k < s8(m.u8(u32(o + 0x60))); k = s8(k + 1)) {
      resolveCopy(R, db, u32(R.vcall(u32(o + 0x58), 0x20, k & 0xff)));
    }
    const L = u32(o + 0x64);
    for (let k = s8(m.u8(u32(o + 0x6c)) - 1); k > -1; k = s8(k - 1)) {
      const it = u32(R.vcall(L, 0x1c, k & 0xff));
      if (!(R.call(0x00787960, it, db) & 0xff)) R.vcall(L, 0x10, k & 0xff, 1, 1);
    }
    return 1;
  }
  // 00797c30 (OFFICIAL, through the 00798140 thunk)
  function official(R, o, b, db, flag) {
    if (flag & 0xff) rs(R, 0x007316e0, db, u32(o - 0x1c));
    if (b & 0xff) R.call(0x0075fd90, u32(o - 0x18), 0, db, flag);
    return 1;
  }
  // 007a15b0 STARTING_INJURY
  const startingInjury = (R, o, b, db) => { rs(R, 0x0072eb50, db, u32(o + 0xc)); rs(R, 0x007318a0, db, u32(o + 0x10)); return 1; };
  // 0072aa60 COMP
  function comp(R, o, b, db, flag) {
    rs(R, 0x00731830, db, u32(o + 0x48));
    rs(R, 0x00731980, db, u32(o + 0x4c));
    rs(R, 0x00731750, db, u32(o + 0x50));
    if (flag & 0xff) rs(R, 0x00731de0, db, u32(o + 0x10));
    return 1;
  }
  // 0074b9f0 AWARD
  function award(R, o, b, db) {
    rs(R, 0x00731830, db, u32(o + 0x30));
    rs(R, 0x00731980, db, u32(o + 0x34));
    rs(R, 0x007317c0, db, u32(o + 0x38));
    return 1;
  }
  // 0078c4d0 NATIONAL_TEAM: TEAM, then TEAM_BASE; 0 when either fails
  function nationalTeam(R, o, b, db, flag) {
    if (!(b & 0xff)) return 1;
    if (!(R.call(0x007508b0, o, 0, db, flag) & 0xff)) return 0;
    if (!(R.call(0x0074d240, o, 0, db, flag) & 0xff)) return 0;
    return 1;
  }
  // 0079ce30 COMP_HISTORY
  function compHistory(R, o, b, db, flag) {
    if (!(flag & 0xff)) return 1;
    rs(R, 0x007317c0, db, u32(o + 0x10));
    for (const k of [0x18, 0x1c, 0x20, 0x24]) resolveCopy(R, db, u32(o + k));
    return 1;
  }
  // 0075c850 NATION
  function nation(R, o, b, db, flag) {
    const m = R.m;
    rs(R, 0x00731830, db, u32(o + 0x88));
    rs(R, 0x007319f0, db, u32(o + 0x8c));
    rs(R, 0x007316e0, db, u32(o + 0xa0));
    // the languages (+0x94, unsigned byte count +0x9c), the counter a
    // signed byte compared with the count
    for (let k = 0; k < m.u8(u32(o + 0x9c)); k = s8(k + 1)) {
      rs(R, 0x00731910, db, u32(R.vcall(u32(o + 0x94), 0x20, k & 0xff)));
    }
    if (flag & 0xff) rs(R, 0x00731ad0, db, u32(o + 0xc0));
    R.call(0x007527c0, o, 0, db, flag);
    return 1;
  }
  // 0079d650 STARTING_CONFIDENCE
  const startingConfidence = (R, o, b, db) => { rs(R, 0x0072eb50, db, u32(o + 0xc)); return 1; };
  // 0078fd10 CONTRACT_OFFER (vf1): vf2 of the object at +4, if any
  const contractOffer = (R, o, db) => { const p = R.m.u32(u32(o + 4)); if (p) R.vcall(p, 8, db); return 1; };
  // 007a1910 STADIUM_CHANGE
  function stadiumChange(R, o, b, db, flag) {
    if (!(flag & 0xff)) return 1;
    resolveCopy(R, db, u32(o + 0xc));
    for (const k of [0x10, 0x14, 0x30]) rs(R, 0x00731ad0, db, u32(o + k));
    return 1;
  }
  // 0079a0c0 (ACTUAL_PLAYER_AND_NON_PLAYER, through the 0079a440 thunk)
  function playerAndNonPlayer(R, o, b, db, flag) {
    const m = R.m;
    if (!(b & 0xff)) return 1;
    R.call(0x00768060, u32(o - 0x38), 0, db, flag);
    R.call(0x0078ffd0, u32(o - 4), 0, db, flag);
    R.call(0x0072bdc0, u32(o - 0xd0), 0, db, flag);
    R.call(0x0072bdc0, u32(o - 0x30), 0, db, flag);
    R.call(0x0075fd90, u32(m.u32(u32(m.u32(u32(o - 0xd8)) + 8)) + o - 0x24), 0, db, flag);
    return 1;
  }
  // 007a1ca0 LEAGUE_BODY_CLUB: +0x138, then CLUB and TEAM_CONTAINER
  function leagueBodyClub(R, o, b, db, flag) {
    rs(R, 0x007317c0, db, u32(o + 0x138));
    R.call(0x0075ac30, o, 0, db, flag);
    R.call(0x007527c0, o, 0, db, flag);
    return 1;
  }
  // 0076ec50 (HUMAN_NON_PLAYER, through the 007714d0 thunk)
  function humanNonPlayer(R, o, b, db, flag) {
    const m = R.m;
    if (!(b & 0xff)) return 1;
    R.call(0x0078ffd0, u32(o - 0x1a4), 0, db, flag);
    R.call(0x0072bdc0, u32(o - 0x1d0), 0, db, flag);
    R.call(0x0075fd90, u32(m.u32(u32(m.u32(u32(o - 0x1d8)) + 8)) + o - 0x124), 0, db, flag);
    return 1;
  }
  // 0075ac30 CLUB
  function club(R, o, b, db, flag) {
    const m = R.m;
    let changed = false;
    rs(R, 0x00731980, db, u32(o + 0x9c));
    if (flag & 0xff) {
      resolveCast(R, db, u32(o + 0xb4), 0x007220b0);
      resolveCast(R, db, u32(o + 0xd8), 0x007220f0);
      const fin = m.u32(u32(o + 0xd0));
      if (fin) m.w32(u32(fin + 8), o);
      for (const [A, C] of [[0xb8, 0xc0], [0xc4, 0xcc]]) {
        for (let k = 0; k < s8(m.u8(u32(o + C))); k = s8(k + 1)) {
          const e = u32(R.vcall(u32(o + A), 0x20, k & 0xff));
          if (resolveCast(R, db, e, 0x007220b0) & 0xff) changed = true;
        }
      }
      const f2 = m.u32(u32(o + 0xd0));
      if (f2) R.vcall(f2, 0xc, db);
      const cl = m.u32(u32(o + 0xd4));
      if (cl) R.call(0x007a5550, cl, db);
      // the 16-bit counted list at +0xdc, from the end: vf2 of each item's
      // object, then the element fetched once more (result unused)
      const A = u32(o + 0xdc);
      for (let k = s16(m.u16(u32(o + 0xe4)) - 1); k > -1; k = s16(k - 1)) {
        const e = u32(R.vcall(A, 0x20, k & 0xffff));
        R.vcall(m.u32(e), 8, db);
        R.vcall(A, 0x20, k & 0xffff);
      }
      // the byte-counted index list at +0xe8, from the end: each index
      // becomes a record of the database's +0x14 container (its second
      // array first, then the first), -1 or past both: 0
      const L = u32(o + 0xe8);
      for (let k = s8(m.u8(u32(o + 0xf0)) - 1); k > -1; k = s8(k - 1)) {
        const slot = u32(R.vcall(L, 0x24, k & 0xff));
        const v = m.u32(slot);
        let r = 0;
        if (v !== 0xffffffff) {
          const c = m.u32(u32(db + 0x14));
          if (s32(v) < s32(m.u32(u32(c + 0x14)))) r = u32(R.vcall(u32(c + 0xc), 0x24, v));
          else {
            const t = m.u32(c);
            if (s32(v) < s32(m.u32(u32(t + 8)))) r = u32(R.vcall(t, 0x24, v));
          }
        }
        m.w32(slot, r);
      }
      if (changed) {
        const sweep = (A2, C) => {
          for (let k = s8(m.u8(u32(o + C))) - 1; k > -1; k--) {
            if (m.u32(u32(m.u32(u32(o + A2 + 4)) + 4 * k)) === 0) R.vcall(u32(o + A2), 0x10, k, 0, 0);
          }
        };
        sweep(0xb8, 0xc0);
        sweep(0xc4, 0xcc);
      }
    }
    if (b & 0xff) R.call(0x007527c0, o, 0, db, flag);
    return 1;
  }

  // -- 00790b10 / 00761600: the human manager's defaults ----------------------
  // 00761600 (this: the manager's person part): a new 0x14-byte object of
  // vt 00bfcb10 at +0x7c (the old one deleted), seven bytes of 10; the date
  // at +0x40 set (009773e0: 1, 0, 0x7cc, 0); +0x20 a random record of the
  // container at 00d54ef4 (random_below of its count; the second array
  // first, as in CLUB's index list), +0x38 cleared
  function humanPerson(R, o) {
    const m = R.m;
    const old = m.u32(u32(o + 0x7c));
    if (old) R.vcall(old, 0, 1);
    let p = u32(R.call(0x0071d440, null, 0x14));
    if (p) {
      m.w32(p, 0x00bfcb10);
      for (let k = 0x13; k >= 0xc; k--) m.w8(u32(p + k), 0);
    } else p = 0;
    m.w32(u32(o + 0x7c), p);
    for (let k = 0xc; k <= 0x12; k++) m.w8(u32(m.u32(u32(o + 0x7c)) + k), 0xa);
    R.call(0x009773e0, u32(o + 0x40), 1, 0, 0x7cc, 0);
    const n = m.u32(u32(m.u32(m.u32(0x00d54ef4)) + 8));
    const v = u32(R.call(0x00982790, 0x00eee510, n));
    let r = 0;
    if (v !== 0xffffffff) {
      const c = m.u32(0x00d54ef4);
      if (s32(v) < s32(m.u32(u32(c + 0x14)))) r = u32(R.vcall(u32(c + 0xc), 0x24, v));
      else {
        const t = m.u32(c);
        if (s32(v) < s32(m.u32(u32(t + 8)))) r = u32(R.vcall(t, 0x24, v));
      }
    }
    m.w32(u32(o + 0x38), 0);
    m.w32(u32(o + 0x20), r);
  }
  // 00790b10 (this: the human manager, database +0xcc)
  function humanDefaults(R, o) {
    const m = R.m;
    R.call(0x00761600, vbase(m, o, 2));
    m.w16(u32(o + 0xa), 0x9c4);
    m.w16(u32(o + 0xc), 1);
    m.w16(u32(o + 8), 0x9c4);
    m.w16(u32(o + 0xe), 0x50);
    m.w16(u32(o + 0x10), 0xc8);
    const old = m.u32(u32(o + 0x30));
    if (old) R.vcall(old, 0, 1);
    let p = u32(R.call(0x0071d440, null, 0x28));
    if (p) m.w32(p, 0x00c0c660); else p = 0;
    m.w32(u32(o + 0x30), p);
    for (let k = 0; k < 0x1c; k++) m.w8(u32(m.u32(u32(o + 0x30)) + 0xc + k), 0xa);
    R.vcall(o, 0xb4, 3);
    const a = u32(m.u32(u32(m.u32(u32(o + 4)) + 4)) + o + 0x14);
    m.w8(a, m.u8(a) | 0x20);
  }

  // -- RANDOM ---------------------------------------------------------------------
  // __allmul: the low and high dwords of a 64-bit product
  function allmul(aLo, aHi, bLo, bHi) {
    const M = (1n << 64n) - 1n;
    const a = (BigInt(u32(aHi)) << 32n) | BigInt(u32(aLo));
    const b = (BigInt(u32(bHi)) << 32n) | BigInt(u32(bLo));
    const p = (a * b) & M;
    return [Number(p & 0xffffffffn), Number(p >> 32n)];
  }
  // 00982720 RANDOM::get (this: the generator; n): the next tempered word
  // (refilled by 00982670 when the index is 0), its low 31 bits times 2n as
  // a 64-bit product, the high dword: a value in [0, n)
  function randomGet(R, g, n) {
    const m = R.m;
    if (m.u32(u32(g + 0x9c0)) === 0) {
      const E = R.sp;
      R.sp = u32(E - 4); m.w32(R.sp, 0x0098272f);
      try { R.call(0x00982670, g); } finally { R.sp = E; }
    }
    const i = u32(m.u32(u32(g + 0x9c0)) - 1);
    m.w32(u32(g + 0x9c0), i);
    let y = m.u32(u32(g + 4 * i));
    y = u32(y ^ (y >>> 11));
    y = u32(y ^ ((y & 0xff3a58ad) << 7));
    y = u32(y ^ ((y & 0xffffdf8c) << 15));
    const r = u32((y ^ (y >>> 18)) & 0x7fffffff);
    const n2 = s32(u32(n) * 2);
    const [, hi] = allmul(r, 0, u32(n2), n2 < 0 ? 0xffffffff : 0);
    return hi;
  }

  // -- 0072fec0: the fixed-id pass ------------------------------------------------
  // The ids are immediate operands of the function's own code (a table the
  // original builds in its frame, ended by -1). They are read from the
  // user's exe at run time, not kept here: the instructions between
  // 0072fee4 and 007301ee are decoded (mov eax, imm32; mov [esp+d], eax;
  // mov dword [esp+d], imm32 with 8- or 32-bit d) and the slots sorted.
  let fixedIds = null;
  function readFixedIds(exe) {
    const secs = GM.peSections(exe || GM.readExe());
    const t = secs.find(s => s.va <= 0x0072fec0 && 0x0072fec0 < s.va + s.vsize);
    const b = t.bytes, at0 = 0x0072fee4 - t.va, end = 0x007301ee - t.va;
    const rd = o => u32(b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24);
    const slots = new Map();
    let eax = null;
    for (let o = at0; o < end;) {
      if (b[o] === 0xb8) { eax = rd(o + 1); o += 5; continue; }
      if (b[o] === 0x89 && b[o + 1] === 0x44 && b[o + 2] === 0x24) { slots.set(b[o + 3], eax); o += 4; continue; }
      if (b[o] === 0xc7 && b[o + 1] === 0x44 && b[o + 2] === 0x24) { slots.set(b[o + 3], rd(o + 4)); o += 8; continue; }
      if (b[o] === 0xc7 && b[o + 1] === 0x84 && b[o + 2] === 0x24) { slots.set(rd(o + 3), rd(o + 7)); o += 11; continue; }
      if (b[o] === 0x57) { o += 1; continue; }                                    // push edi
      if (b[o] === 0x83 && b[o + 1] === 0xf8) { o += 3; continue; }               // cmp eax, imm8
      if (b[o] === 0x8d && b[o + 1] === 0x4c && b[o + 2] === 0x24) { o += 4; continue; } // lea ecx, [esp+d]
      throw new Error('0072fec0: unexpected instruction at 0x' + (t.va + o).toString(16));
    }
    const ids = [];
    for (let d = 0x18; slots.has(d); d += 4) {
      const v = slots.get(d);
      if (v === 0xffffffff) return ids;
      ids.push(v);
    }
    throw new Error('0072fec0: id table without its end');
  }
  function setFixedIds(exe) { fixedIds = readFixedIds(exe); }
  // For each id: the person (004d48e0 on the people container 00d54efc);
  // skipped when absent, when its vf36 (+0x90) is non-zero, or when it is
  // not a NON_PLAYER (00722030). Otherwise a new 0x38-byte entry
  // (00796da0 with the names from the person's name part, vf13/vf12, or
  // an empty text) gets the vf39 byte (+0x34) and goes to the database's
  // list (0072e590 with the name part's +8). Returns the last id read (-1).
  function fixedIdPass(R, db) {
    const m = R.m;
    if (!fixedIds) setFixedIds();
    const E = R.sp, S = u32(E - 0x174);
    const T1 = u32(S + 0x150), T2 = u32(S + 0x15c);
    for (const id of fixedIds) {
      let p = u32(R.call(0x004d48e0, m.u32(0x00d54efc), id));
      if (!p) continue;
      if (R.vcall(p, 0x90)) continue;
      p = u32(R.call(0x00722030, p));
      if (!p) continue;
      const e = u32(R.call(0x0071d440, null, 0x38));
      let entry = 0;
      if (e) {
        const nm = () => vbase(m, p, 1);
        let flags = 0, first, second;
        if (R.vcall(nm(), 0x34, 0)) first = u32(u32(R.vcall(nm(), 0x34, 0)) + 0xc);
        else { first = u32(at(R, u32(S - 8), 0x0097cd70, T1, 0x00ab6849)); flags |= 1; }
        if (R.vcall(nm(), 0x30, 0)) second = u32(u32(R.vcall(nm(), 0x30, 0)) + 0xc);
        else { second = u32(at(R, u32(S - 8), 0x0097cd70, T2, 0x00ab6849)); flags |= 2; }
        const g = R.vcall(nm(), 8, second, first);
        entry = u32(R.call(0x00796da0, e, g));
        if (flags & 2) at(R, u32(S - 4), 0x0097acb0, T2);
        if (flags & 1) at(R, u32(S - 4), 0x0097acb0, T1);
      }
      m.w8(u32(entry + 0x34), R.vcall(vbase(m, p, 1), 0x9c) & 0xff);
      R.call(0x0072e590, 0x00d54ec8, entry, m.u32(u32(vbase(m, p, 1) + 8)));
    }
    return 0xffffffff;
  }

  // -- 00437c70: the load's progress callback -----------------------------------
  const progress = R => R.call(0x00437ba0, u32(at(R, u32(R.sp - 8), 0x009824d0, null, R.m.u8(0x00d0d309))));

  // -- 00749ae0: the database load ----------------------------------------------
  // this: the database; (folder, skip, pl_hist, counter, progress). With
  // skip set only the counter (a u16, if given) is stepped once per group.
  // Frame (B: esp after the prologue, entry esp - 0x4a4): the stream at
  // B+0x20, its file name at B+0x45c, a FOLDER at B+0x10.
  const VT_FILE_TYPE0 = 0x00ab534c, VT_FILE_TYPE = 0x00ab60ac, TYPE_DAT = 0x00adda74;
  function load(R, db, folder, skip, plHist, counter, cb) {
    const m = R.m, E = R.sp, B = u32(E - 0x4a4);
    const FS = u32(B + 0x20), NAME = u32(B + 0x45c), F = u32(B + 0x10);
    const c = (n, addr, ecx, ...a) => at(R, u32(B - 4 * n - 4), addr, ecx, ...a);
    skip &= 0xff;
    const state = v => m.w32(u32(E - 4), v);
    c(0, 0x00401110, FS);
    state(0);
    const fail = () => { state(0xffffffff); c(0, 0x00401170, FS); return 0; };
    const fix8 = () => { if (m.u8(u32(db + 8))) m.w8(u32(db + 8), 1); };
    const tick = () => { if (counter) m.w16(counter, m.u16(counter) + 1); };
    const step = () => { if (cb) c(0, cb, null); };
    if (!skip) {
      fix8();
      const old = m.u32(u32(db + 0xcc));
      if (old) R.vcall(vbase(m, old, 1), 0, 1);
      const h = u32(c(1, 0x0071d440, null, 0x100));
      m.w8(u32(E - 4), 1);
      const o = h ? u32(c(1, 0x00791550, h, 1)) : 0;
      m.w8(u32(E - 4), 0);
      m.w32(u32(db + 0xcc), o);
      c(0, 0x00740ef0, db);
      m.w8(u32(db + 0xac), 1);
      // open the file: name 00c0d86c, else 00c0e5b8; the FILE_TYPE passed by
      // value in the outgoing argument area (0x10 bytes at B-0x1c)
      const open = (name, st) => {
        c(1, 0x00981770, NAME, name);
        m.w32(u32(B - 4), 0); m.w32(u32(B - 8), 0); m.w32(u32(B - 0xc), 3);
        const ft = u32(B - 0x1c);
        m.w32(ft, VT_FILE_TYPE0);
        m.w8(u32(E - 4), st);
        m.w32(ft, VT_FILE_TYPE);
        m.w32(u32(B + 0xc), ft);
        at(R, u32(B - 0x24), 0x00401090, ft, TYPE_DAT);
        // folder and name pushed over the by-value FILE_TYPE's slots: only
        // those two are stored (the rest of the argument area is in place)
        m.w32(u32(B - 0x24), folder); m.w32(u32(B - 0x20), NAME);
        const sp = R.sp;
        R.sp = u32(B - 0x28);
        let r;
        try { r = R.call(0x009750a0, FS, folder, NAME, ft, 3, 0, 0) & 0xff; } finally { R.sp = sp; }
        m.w8(u32(E - 4), 0);
        return r;
      };
      if (!open(0x00c0d86c, 2)) {
        if (!open(0x00c0e5b8, 3)) {
          const t1 = u32(B - 0xc), t2 = u32(B - 0x18);
          at(R, u32(B - 0x14), 0x0097cd70, t1, 0x00c0e59c);
          m.w8(u32(E - 4), 4);
          at(R, u32(B - 0x20), 0x0097cd70, t2, 0x00add74c);
          m.w8(u32(E - 4), 0);
          at(R, u32(B - 0x1c), 0x00989390, null, t2, t1);
          return fail();
        }
      }
      const ver = m.u16(u32(B + 0x44a));
      m.w16(u32(db + 0xae), ver);
      if (ver < 0x78) return fail();
      if (!(c(2, 0x0072be60, db, FS, m.u8(u32(db + 0xac))) & 0xff)) return fail();
      step();
    }
    // the table groups: [version at least, [table offset, step function]...]
    const TABLE = (off, f) => [off, f];
    const groups = [
      [[TABLE(0x0c, 0x00742600), TABLE(0x10, 0x00743220)]],
      [[TABLE(0x14, 0x00742e10)]],
      [[TABLE(0x18, 0x00743620), TABLE(0x1c, 0x00743a20), TABLE(0x20, 0x00743e20), TABLE(0x24, 0x00744220, 0x25),
        TABLE(0x28, 0x00744620)]],
      [[TABLE(0x2c, 0x00744a20), TABLE(0x3c, 0x00744e30), TABLE(0x40, 0x00744e30), TABLE(0x44, 0x00744e30),
        TABLE(0x50, 0x00745640)]],
      [[TABLE(0x54, 0x00745a40), TABLE(0x58, 0x00745e40), TABLE(0x5c, 0x00747a40), TABLE(0x60, 0x00746240),
        TABLE(0x64, 0x00746a40), TABLE(0x68, 0x00747e40)]],
      [[TABLE(0x34, 0x00742a00), TABLE(0x38, 0x00747630), TABLE(0x4c, 0x00747230), TABLE(0x30, 0x00746e40),
        TABLE(0x6c, 0x00746640)]],
    ];
    // version gates inside the groups (00744220 from 0x25, 00745230 from 0x53)
    groups[2][0][3].push(0x25);
    groups[4][0].push([0x48, 0x00745230, 0x53]);
    for (const [tables] of groups) {
      tick();
      if (skip) continue;
      fix8();
      for (const [off, f, minVer] of tables) {
        if (minVer && m.u16(u32(db + 0xae)) < minVer) continue;
        if (!(c(4, f, m.u32(u32(db + off)), FS, db, 1, 0) & 0xff)) return fail();
      }
      step();
    }
    tick();
    if (m.u16(u32(db + 0xae)) >= 0x49) {
      fix8();
      if (!skip) {
        for (const off of [0x78, 0x7c, 0x80, 0x84, 0x88]) {
          const f = { 0x78: 0x00748630, 0x7c: 0x00748a20, 0x80: 0x00748e10, 0x84: 0x00749200, 0x88: 0x00749610 }[off];
          if (!(c(4, f, m.u32(u32(db + off)), FS, db, 1, 0) & 0xff)) return fail();
        }
        step();
      }
      tick();
    }
    if (!skip) {
      fix8();
      if (plHist & 0xff) {
        c(1, 0x009800e0, F, 0x00eee4f4);
        m.w8(u32(E - 4), 5);
        c(2, 0x007303c0, db, F, 1);
        m.w8(u32(E - 4), 0);
        c(0, 0x0097f700, F);
      }
      if (!(c(1, 0x007856d0, m.u32(u32(db + 0xec)), FS) & 0xff)) return fail();
      c(0, 0x00975390, FS);
      step();
    }
    tick();
    if (!skip) {
      fix8();
      c(1, 0x007350f0, db, 0);
      step();
    }
    tick();
    if (!skip) {
      fix8();
      c(1, 0x009800e0, F, 0x00eee4f4);
      m.w8(u32(E - 4), 6);
      const bad = !(c(1, 0x0072fce0, db, F) & 0xff);
      m.w8(u32(E - 4), 0);
      c(0, 0x0097f700, F);
      if (bad) return fail();
      c(0, 0x00790b10, m.u32(u32(db + 0xcc)));
      step();
    }
    tick();
    if (!skip) {
      c(0, 0x0072fec0, db);
      m.w16(u32(db + 0xae), 0x93);
      m.w32(u32(db + 0xa4), 0);
      const lang = u32(c(2, 0x004043e0, m.u32(u32(db + 0x28)), 8));
      c(2, 0x0072e070, db, lang, 0);
    }
    state(0xffffffff);
    c(0, 0x00401170, FS);
    return 1;
  }

  const PORTS = {
    0x00749ae0: (R, db, folder, skip, plHist, counter, cb) => load(R, db, folder, skip, plHist, counter, cb),
    0x00437c70: R => progress(R),
    0x007350f0: (R, db, mode) => linkAll(R, db, mode),
    0x0072ca20: (R, t, db, flag, mode) => linkTable(R, t, db, flag, mode),
    0x007855a0: (R, o, db) => linkPersonLangs(R, o, db),
    0x00731fa0: (R, db, f) => resolveCopy(R, db, f),
    0x0072ebc0: (R, db, f) => resolveCast(R, db, f, 0x007220f0),
    0x0072ec00: (R, db, f) => resolveCast(R, db, f, 0x007220b0),
    0x007220f0: castTo(0x00d0b704),
    0x007220b0: castTo(0x00d1d4ec),
    // element access (vf8): 16-bit and 8-bit counts, signed; 0075d800 unsigned 8-bit
    0x00403f50: (R, o, i) => elemAt(R, o, i, true, 0x00d4a20c),
    0x00404080: (R, o, i) => elemAt(R, o, i, true, 0x00d4a218),
    0x00758080: (R, o, i) => elemAt(R, o, i, true, 0x00d55024),
    0x00418140: (R, o, i) => elemAt(R, o, i, false, 0x00d4a278),
    0x00423200: (R, o, i) => elemAt(R, o, i, false, 0x00d4a304),
    0x0075d800: (R, o, i) => {
      const m = R.m, k = i & 0xff;
      if (k >= m.u8(u32(o + 8))) { R.call(0x00981500, null, 1, 0x00ab6298, 0); return 0x00d55038; }
      return u32(m.u32(u32(o + 4)) + 4 * k);
    },
    0x0081b3d0: (R, o, i) => item8(R, o, i),
    // the link methods
    0x0072bdc0: ok,
    0x004e55a0: ok,
    0x00796b80: personName,
    0x00781750: city,
    0x00793380: stadium,
    0x00762690: contract,
    0x004023f0: (R, o, ...a) => virtualPlayer(R, adj(R.m, o), ...a),
    0x00768060: actualPlayer,
    0x0076d7d0: (R, o, ...a) => R.call(0x00768060, adj(R.m, o), ...a),
    0x00797410: playerHistory,
    0x007720e0: histItem,
    0x007a5550: clubLink,
    0x007827c0: histItem2,
    0x007837f0: histDetail,
    0x00775080: histTriple,
    0x0075fd90: person,
    0x0079a780: relations,
    0x00787960: relation,
    0x0074d240: teamBase,
    0x007508b0: team,
    0x0078ffd0: actualNonPlayer,
    0x00790a90: (R, o, ...a) => R.call(0x0078ffd0, adj(R.m, o), ...a),
    0x007527c0: teamContainer,
    0x00798140: (R, o, ...a) => official(R, adj(R.m, o), ...a),
    0x007a15b0: startingInjury,
    0x0072aa60: comp,
    0x0074b9f0: award,
    0x0078c4d0: nationalTeam,
    0x0079ce30: compHistory,
    0x0075c850: nation,
    0x0079d650: startingConfidence,
    0x0078fd10: contractOffer,
    0x007a1910: stadiumChange,
    0x0079a440: (R, o, ...a) => playerAndNonPlayer(R, adj(R.m, o), ...a),
    0x007a1ca0: leagueBodyClub,
    0x007714d0: (R, o, ...a) => humanNonPlayer(R, adj(R.m, o), ...a),
    0x0075ac30: club,
    // W1-E4 additions found by running (no export entry, not in load-calls.tsv)
    0x00796320: (R, o, db) => { rs(R, 0x00731750, db, u32(o + 8)); return 1; },
    // W1-Z3: 007960a0 (vf2 of the club option types 4 and 7): the same on
    // +0xc; not run in save 222
    0x007960a0: (R, o, db) => { rs(R, 0x00731750, db, u32(o + 0xc)); return 1; },
    0x0079c450: (R, o, db) => { R.call(0x00762690, o, db); return 1; },
    // the human manager, RANDOM
    0x00790b10: (R, o) => humanDefaults(R, o),
    0x00761600: (R, o) => humanPerson(R, o),
    0x0076e8d0: (R, o, v) => { R.m.w8(u32(o + 0x12), v); return v & 0xff; },
    0x00982790: (R, g, n) => R.call(0x00982720, u32(g + 4), n),
    0x00982720: (R, g, n) => randomGet(R, g, n),
    0x00a40530: (R, _, aLo, aHi, bLo, bHi) => allmul(aLo, aHi, bLo, bHi)[0],
    0x0072fec0: (R, db) => fixedIdPass(R, db),
  };
  for (const [a, [mode, off]] of Object.entries(RESOLVERS)) PORTS[a] = (R, db, slot) => resolve(R, db, slot, mode, off);

  const api = { PORTS, RESOLVERS, setFixedIds, readFixedIds, allmul };
  if (node && module.exports) module.exports = api;
  else root.CMGameDbMain = api;
})(this);
