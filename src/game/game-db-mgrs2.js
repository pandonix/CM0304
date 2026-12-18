// W1-M2: the remaining small manager loads the load-game function 0043bb30
// runs (leg M2), ported from cm0304.exe 4.1.5. Compared with the original
// step by step on save 222: each manager load is called once, so its
// in/out records in the call-level trace of the step (tools/game-oracle/
// w1m2_trace.py) are the whole step, compared with every live block
// (src/test/game-dbm2.test.js).
//
// A port is fn(R, ecx, ...stack arguments), as in game-rt.js. `E` is the
// port's entry esp (R.sp when it is called: the return-address slot) and
// `S` its esp after the prologue; callees are entered with R.sp at the
// original's esp for that call (`at` / `vat` of game-rules-base.js), so
// stack locals whose address is passed sit where the original keeps them.
// SEH frames and the frame's state bytes are not written (the stack below
// the caller's arguments and the thread block are not compared).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat } = B;
  const Club = node ? require('./game-db-club.js') : root.CMGameDbClub;
  // _ftol (00a40030): truncation toward zero, low dword (game-db-club.js)
  const ftol = x => Club.ftol(x);

  const u32 = v => v >>> 0;
  const i16 = v => (v << 16) >> 16;
  const i32 = v => v | 0;

  const P = {};
  const SPEC = {};
  // def(addr, stack args, return width, fn): SPEC feeds the trace checks
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  const VT_FILE_TYPE0 = 0x00ab534c, VT_FILE_TYPE = 0x00ab60ac, TYPE_DAT = 0x00adda74;
  const VT_FILE_STREAM = 0x00ab5384, VT_DATE0 = 0x00ab53bc, VT_DATE = 0x00add61c;
  const NEW = 0x009740c0;
  const RD_U8 = 0x009741a0, RD_U16 = 0x009741b0, RD_U32 = 0x00974210;
  const FS_CTOR = 0x00401110, FS_DTOR = 0x00401170, FS_CLOSE = 0x00975390, FS_OPEN = 0x009750a0;
  const LOG_ERROR = 0x00981500, SET_NAME = 0x00981770, FT_INIT = 0x00401090;
  const PEOPLE = 0x00d54ec8, PERSON_REF = 0x00741360, AS_PERSON = 0x00722090, REGISTRY = 0x009824d0;

  // The open of a manager's member of the save, in the order most loads
  // use (as game-db-small-mgrs.js openMember): with S the esp after the
  // prologue, 0, the version and the mode pushed (S-4..S-0xc), a FILE_TYPE
  // built by value below them (S-0x1c), its type set (00401090, entered at
  // S-0x24), the name set (00981770 on NAME, entered at S-0x24), and
  // 009750a0 entered at S-0x28 with the folder and NAME pushed. Returns the
  // open's al. nameFirst: the name is set first (entered at S-8), as the
  // fog-of-war and 005eb600 loads do.
  function openMember(R, S, FS, NAME, folder, name, ver, nameFirst) {
    const m = R.m;
    if (nameFirst) at(R, u32(S - 8), SET_NAME, NAME, name);
    m.w32(u32(S - 4), 0); m.w32(u32(S - 8), ver); m.w32(u32(S - 0xc), 3);
    const ft = u32(S - 0x1c);
    m.w32(ft, VT_FILE_TYPE0);
    m.w32(ft, VT_FILE_TYPE);
    at(R, u32(S - 0x24), FT_INIT, ft, TYPE_DAT);
    if (!nameFirst) at(R, u32(S - 0x24), SET_NAME, NAME, name);
    m.w32(u32(S - 0x24), folder); m.w32(u32(S - 0x20), NAME);
    const sp = R.sp;
    R.sp = u32(S - 0x28);
    try { return R.call(FS_OPEN, FS, folder, NAME, ft, 3, ver, 0) & 0xff; } finally { R.sp = sp; }
  }
  // the stream's vftable set back to FILE_STREAM's, then closed (the
  // inlined stream destructor)
  function closeAgain(R, sp, FS) {
    R.m.w32(FS, VT_FILE_STREAM);
    at(R, sp, FS_CLOSE, FS);
  }
  // operator new (009740c0) entered at sp
  const newAt = (R, sp, n) => u32(at(R, sp, NEW, 0, n));
  // the save's version word of an open stream (FILE_STREAM +0x42a)
  const verOf = (R, FS) => R.m.u16(u32(FS + 0x42a));

  // -- NOTES_MANAGER::load (006508f0) ----------------------------------------------
  // 0042de70 (list; stream): a u16 count into the dword local S+0xc
  // (cleared first). While it is not negative (i16): an object of 0x14
  // bytes (vftable 00adbed0, +4 = 0, u16 +8 / +0xc = 0) whose person
  // reference +0x10 is read (00741360 on the people table) and whose body
  // is read by 0042dcf0, added with the list's vf +4 (a null when new
  // failed); then the dword count minus one, the loop going on while its
  // low word is not negative: count + 1 objects. The new object's pointer
  // is kept in the stream argument's own stack slot (E+4). True.
  def(0x0042de70, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c);
    t = u32(t); s = u32(s);
    const CNT = u32(S + 0xc);
    m.w32(CNT, 0);
    at(R, u32(S - 8), RD_U16, s, CNT);
    if (i16(m.u16(CNT)) < 0) return 1;
    for (;;) {
      const o = newAt(R, u32(S - 0xc), 0x14);
      m.w32(u32(E + 4), o);
      let esi = 0;
      if (o) {
        m.w32(u32(o + 4), 0);
        m.w16(u32(o + 8), 0);
        m.w16(u32(o + 0xc), 0);
        m.w32(o, 0x00adbed0);
        at(R, u32(S - 0x10), PERSON_REF, PEOPLE, u32(o + 0x10), s);
        at(R, u32(S - 0xc), 0x0042dcf0, o, s);
        esi = o;
      }
      vat(R, u32(S - 0xc), t, 4, esi);
      const c = u32(m.u32(CNT) - 1);
      m.w32(CNT, c);
      if (i16(c) < 0) break;
    }
    return 1;
  });
  // 006508f0 (NOTES_MANAGER::load; folder): the member at 00bfb768
  // (version 1). Cannot open: an error line, and the result is true. Else
  // a reference read into +0x20 (00974250) and the list +8 read by
  // 0042de70, whose al is the result. The stream is closed again (never
  // destroyed: 00401170 is not called).
  def(0x006508f0, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x490);
    t = u32(t); folder = u32(folder);
    const FS = u32(S + 0x48), NAME = u32(S + 0xc);
    at(R, u32(S - 4), FS_CTOR, FS);
    let bl;
    if (!openMember(R, S, FS, NAME, folder, 0x00bfb768, 1)) {
      at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00bfb730, 0);
      bl = 1;
    } else {
      at(R, u32(S - 8), 0x00974250, FS, u32(t + 0x20));
      bl = at(R, u32(S - 8), 0x0042de70, u32(t + 8), FS) & 0xff;
    }
    closeAgain(R, u32(S - 4), FS);
    void m;
    return bl;
  });

  // -- EDIT_SESSION_MANAGER::load (005e1d40) -----------------------------------------
  // 005e1d40 (folder): the member at 00bee064 (version 0). Cannot open: an
  // error line, the stream closed again. Save version below 0xf: the
  // stream destroyed. Else u16 values until a read fails: each is given
  // to 005e16d0, whose object (none: stop) gets a person reference
  // (00741360 into S+0xc, then 00722090 into +4), is read by its vf +0x24
  // and added to the person's list +0x60 or, with no person, to this +0xc
  // (vf +4). When the read fails the stream is closed, then destroyed.
  // The result is always true.
  def(0x005e1d40, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x490);
    t = u32(t); folder = u32(folder);
    const FS = u32(S + 0x50), NAME = u32(S + 0x14), V = u32(S + 8);
    const sp4 = u32(S - 4), sp8 = u32(S - 8);
    at(R, sp4, FS_CTOR, FS);
    const ok = openMember(R, S, FS, NAME, folder, 0x00bee064, 0);
    m.w32(NAME, VT_FILE_TYPE0);
    if (!ok) {
      at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00bee188, 0);
      closeAgain(R, sp4, FS);
      return 1;
    }
    if (verOf(R, FS) >= 0xf) {
      let read = at(R, sp8, RD_U16, FS, V) & 0xff;
      for (;;) {
        if (!read) { at(R, sp4, FS_CLOSE, FS); break; }
        const o = u32(at(R, sp8, 0x005e16d0, t, m.u32(V)));
        if (!o) break;
        if (!(at(R, u32(S - 0xc), PERSON_REF, PEOPLE, u32(S + 0xc), FS) & 0xff)) break;
        const c = m.u32(u32(S + 0xc));
        const p = c ? u32(at(R, sp4, AS_PERSON, c)) : 0;
        m.w32(u32(o + 4), p);
        if (!(vat(R, sp8, o, 0x24, FS) & 0xff)) break;
        const q = m.u32(u32(o + 4));
        if (q) vat(R, sp8, u32(q + 0x60), 4, o);
        else vat(R, sp8, u32(t + 0xc), 4, o);
        read = at(R, sp8, RD_U16, FS, V) & 0xff;
      }
    }
    at(R, sp4, FS_DTOR, FS);
    return 1;
  });

  // -- FOG_OF_WAR_MANAGER::load (005ecfa0) ---------------------------------------------
  // 005ecfa0 (folder): the member at 00bef254 (version 0; the name set
  // first). Cannot open: an error line, the stream closed again, false.
  // From save version 2 a byte into +8; a u32 count (S+0xc); a failed read
  // destroys the stream, false. Count 0: below version 2 the byte +8 is
  // cleared. Else count objects of 0x14 bytes, each built and read by
  // 00427f60 and added to the list +0xc (vf +4; a null when new failed).
  // The stream closed, then destroyed; true.
  def(0x005ecfa0, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x498);
    t = u32(t); folder = u32(folder);
    const FS = u32(S + 0x50), NAME = u32(S + 0x14), CNT = u32(S + 0xc);
    const sp4 = u32(S - 4), sp8 = u32(S - 8);
    at(R, sp4, FS_CTOR, FS);
    const ok = openMember(R, S, FS, NAME, folder, 0x00bef254, 0, true);
    m.w32(u32(S + 0x10), u32(S - 0x1c));
    m.w32(NAME, VT_FILE_TYPE0);
    if (!ok) {
      at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00bef220, 0);
      closeAgain(R, sp4, FS);
      return 0;
    }
    const fail = () => { at(R, sp4, FS_DTOR, FS); return 0; };
    if (verOf(R, FS) >= 2 && !(at(R, sp8, RD_U8, FS, u32(t + 8)) & 0xff)) return fail();
    m.w32(CNT, 0);
    if (!(at(R, sp8, RD_U32, FS, CNT) & 0xff)) return fail();
    const n = i32(m.u32(CNT));
    if (n === 0) {
      if (verOf(R, FS) < 2) m.w8(u32(t + 8), 0);
    } else {
      for (let i = 0; i < i32(m.u32(CNT)); i++) {
        const o = newAt(R, sp8, 0x14);
        m.w32(u32(S + 0x10), o);
        const p = o ? u32(at(R, sp8, 0x00427f60, o, FS)) : 0;
        vat(R, sp8, u32(t + 0xc), 4, p);
      }
    }
    at(R, sp4, FS_CLOSE, FS);
    at(R, sp4, FS_DTOR, FS);
    return 1;
  });

  // -- CONTRACT_MANAGER::load (005da650) -----------------------------------------------
  // 005da650 (folder): the list +8 reset (vf +0x18 (1, 1)), +0x18 = 0, the
  // member at 00bedb64 (version 1). Cannot open: an error line, the stream
  // closed again, false. Else a u32 into +0x18 and a u32 count (S+0x10;
  // the reads' results are not looked at); count objects of 0x10 bytes (a
  // date at +4), each a u32 at +0 and the date read (vf +0x10), added to
  // the list (vf +4). The stream closed, closed again; true.
  def(0x005da650, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x49c);
    t = u32(t); folder = u32(folder);
    const FS = u32(S + 0x54), NAME = u32(S + 0x18), CNT = u32(S + 0x10);
    const sp4 = u32(S - 4), sp8 = u32(S - 8);
    const L = u32(t + 8);
    at(R, sp4, FS_CTOR, FS);
    vat(R, u32(S - 0xc), L, 0x18, 1, 1);
    m.w32(u32(t + 0x18), 0);
    if (!openMember(R, S, FS, NAME, folder, 0x00bedb64, 1)) {
      at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00bedb74, 0);
      closeAgain(R, sp4, FS);
      return 0;
    }
    at(R, sp8, RD_U32, FS, u32(t + 0x18));
    at(R, sp8, RD_U32, FS, CNT);
    for (let i = 0; i < i32(m.u32(CNT)); i++) {
      const o = newAt(R, sp8, 0x10);
      if (o) {
        m.w16(u32(o + 0xa), 0x76c);
        m.w16(u32(o + 8), 0);
        m.w32(u32(o + 4), VT_DATE);
        m.w8(u32(o + 0xc), 0);
      }
      at(R, sp8, RD_U32, FS, o);
      vat(R, sp8, u32(o + 4), 0x10, FS);
      vat(R, sp8, L, 4, o);
    }
    at(R, sp4, FS_CLOSE, FS);
    closeAgain(R, sp4, FS);
    return 1;
  });

  // -- HUMAN_NON_PLAYER_MANAGER::load (006071b0) ---------------------------------------
  // 005d2e40 (pointer array; n (i16), clear): the block at +4 resized to
  // n pointers with msvcr71 realloc (retrying through the new handler
  // 00973fe0 while it gives 0); with the flag, the slots from the old
  // count (i16 at +8, not changed here) to n cleared.
  def(0x005d2e40, 2, null, (R, a, n, flag) => {
    const m = R.m, E = R.sp, S = u32(E - 0x10);
    a = u32(a);
    const k = i16(n), bytes = u32(k * 4), old = m.u32(u32(a + 4));
    let q = u32(at(R, u32(S - 0xc), 0x00a3ff4c, null, old, bytes));
    while (q === 0 && bytes !== 0) {
      at(R, u32(S - 4), 0x00973fe0, 0x00eecc70);
      q = u32(at(R, u32(S - 0xc), 0x00a3ff4c, null, old, bytes));
    }
    m.w32(u32(a + 4), q);
    if (flag & 0xff) {
      const o = i16(m.u16(u32(a + 8))), d = k - o;
      if (d !== 0) {
        if (d < 0) throw new Error('005d2e40: shrinking with the flag (the original clears 4 GB)');
        for (let i = 0; i < d; i++) m.w32(u32(q + 4 * (o + i)), 0);
      }
    }
    return null;
  });
  // 005ea270 (pointer array, i16 count; no ledger row: a vftable method
  // of the list +8): append. 005d2e40 (the u16 count plus one, zero
  // extended; no clearing, entered at E-0x10), the value stored at the
  // old count, the count raised. Returns the new count - 1 (i16).
  def(0x005ea270, 1, 'u32', (R, a, v) => {
    const m = R.m, E = R.sp;
    a = u32(a);
    at(R, u32(E - 0x10), 0x005d2e40, a, (m.u16(u32(a + 8)) + 1) & 0xffff, 0);
    m.w32(u32(m.u32(u32(a + 4)) + 4 * i16(m.u16(u32(a + 8)))), u32(v));
    m.w16(u32(a + 8), m.u16(u32(a + 8)) + 1);
    return u32(i16(m.u16(u32(a + 8))) - 1);
  });
  // 006071b0 (HUMAN_NON_PLAYER_MANAGER::load; folder): the list +8 reset
  // (vf +0x18 (1, 1)), the member at 00bf30d0 (version 1). Cannot open: an
  // error line, the stream closed again, false. Else a u16 count (S+0xc);
  // per entry a person reference (00741360 into S+0x10) cast by 00722090;
  // a person with byte +0xa6 set is added to the list (vf +4), and gets
  // byte +0xa3 = 1 when byte +0xa2 is set or i16 +0xa0 is -2. The stream
  // closed, closed again; true.
  def(0x006071b0, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x49c);
    t = u32(t); folder = u32(folder);
    const FS = u32(S + 0x54), NAME = u32(S + 0x18), CNT = u32(S + 0xc), REF = u32(S + 0x10);
    const sp4 = u32(S - 4), sp8 = u32(S - 8);
    const L = u32(t + 8);
    at(R, sp4, FS_CTOR, FS);
    vat(R, u32(S - 0xc), L, 0x18, 1, 1);
    if (!openMember(R, S, FS, NAME, folder, 0x00bf30d0, 1)) {
      at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00bf3094, 0);
      closeAgain(R, sp4, FS);
      return 0;
    }
    at(R, sp8, RD_U16, FS, CNT);
    for (let i = 0; i < i16(m.u16(CNT)); i = i16(i + 1)) {
      at(R, u32(S - 0xc), PERSON_REF, PEOPLE, REF, FS);
      const p = u32(at(R, sp4, AS_PERSON, m.u32(REF)));
      if (p && m.u8(u32(p + 0xa6))) {
        vat(R, sp8, L, 4, p);
        if (m.u8(u32(p + 0xa2)) || i16(m.u16(u32(p + 0xa0))) === -2) m.w8(u32(p + 0xa3), 1);
      }
    }
    at(R, sp4, FS_CLOSE, FS);
    closeAgain(R, sp4, FS);
    return 1;
  });

  // -- 005e00e0 --------------------------------------------------------------------------
  // 005e00e0 (folder): locals a date (S+0x14), two u32 = -1 (S+0xc, S+0x10)
  // and a byte 1 (S+0x1c); the member at 00bedf3c (version 1). Cannot open:
  // the stream closed again, false. Else the object at +8 deleted (vf +0
  // (1)) and a new empty list of 0x10 bytes (vftable 00bedfa8) put there;
  // a u32 count (failed: the stream destroyed, false); per entry two u32,
  // a date and a byte read into the locals and dropped (a failed read: the
  // stream closed, closed again, false). The stream closed, closed again;
  // true.
  def(0x005e00e0, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4a8);
    t = u32(t); folder = u32(folder);
    const FS = u32(S + 0x60), NAME = u32(S + 0x24), CNT = u32(S + 8);
    const sp4 = u32(S - 4), sp8 = u32(S - 8);
    m.w32(u32(S + 0x14), VT_DATE0);
    m.w16(u32(S + 0x1a), 0x76c);
    m.w16(u32(S + 0x18), 0);
    m.w32(u32(S + 0xc), 0xffffffff);
    m.w32(u32(S + 0x10), 0xffffffff);
    m.w8(u32(S + 0x1c), 1);
    at(R, sp4, FS_CTOR, FS);
    if (!openMember(R, S, FS, NAME, folder, 0x00bedf3c, 1)) {
      closeAgain(R, sp4, FS);
      return 0;
    }
    const o = m.u32(u32(t + 8));
    if (o) { vat(R, sp8, o, 0, 1); m.w32(u32(t + 8), 0); }
    const p = newAt(R, sp8, 0x10);
    if (p) {
      m.w32(u32(p + 4), 0); m.w32(u32(p + 8), 0); m.w32(u32(p + 0xc), 0);
      m.w32(p, 0x00bedfa8);
    }
    m.w32(u32(t + 8), p);
    if (!(at(R, sp8, RD_U32, FS, CNT) & 0xff)) { at(R, sp4, FS_DTOR, FS); return 0; }
    for (let i = 0; i < i32(m.u32(CNT)); i++) {
      if (!(at(R, sp8, RD_U32, FS, u32(S + 0xc)) & 0xff) ||
        !(at(R, sp8, RD_U32, FS, u32(S + 0x10)) & 0xff) ||
        !(vat(R, sp8, u32(S + 0x14), 0x10, FS) & 0xff) ||
        !(at(R, sp8, RD_U8, FS, u32(S + 0x1c)) & 0xff)) {
        at(R, sp4, FS_CLOSE, FS);
        closeAgain(R, sp4, FS);
        return 0;
      }
    }
    at(R, sp4, FS_CLOSE, FS);
    closeAgain(R, sp4, FS);
    return 1;
  });

  // -- 005eb600 --------------------------------------------------------------------------
  // 005eb600 (folder): empty lists of 0x10 bytes made at +0xc (vftable
  // 00bef14c) and +0x10 (00bef17c) when missing (new failed: the stream
  // destroyed, false); the member at 00bef07c (version 1; the name set
  // first). Cannot open, or the byte +0x18 cannot be read: the stream
  // destroyed, false. Then (a failed count read: destroyed, false):
  //   a u32 count n, a block of n bytes at +0x14 (operator new), n bytes
  //     read into it (results not looked at);
  //   a u32 count of 0x14-byte objects (a date at +8, +0 = -1, bytes +4 =
  //     0xff, +5 = 1, +0x10 = 0xff) read by 005e9eb0, added to +0xc;
  //   a u32 count (its dword local first set to the i16 count of the list
  //     +0x10) of 0x14-byte objects (a date at +0xc, +0 / +4 = -1, byte +8
  //     = 0xff): u32 +0, u32 +4, byte +8 and the date read, stopping at
  //     the first failure, each added to +0x10.
  // The byte +0x18 cleared; the stream closed again (once); true.
  def(0x005eb600, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x49c);
    t = u32(t); folder = u32(folder);
    const FS = u32(S + 0x54), NAME = u32(S + 0x18), CNT = u32(S + 0x10);
    const sp4 = u32(S - 4), sp8 = u32(S - 8);
    at(R, sp4, FS_CTOR, FS);
    const fail = () => { at(R, sp4, FS_DTOR, FS); return 0; };
    for (const [k, vt] of [[0xc, 0x00bef14c], [0x10, 0x00bef17c]]) {
      if (m.u32(u32(t + k)) !== 0) continue;
      const p = newAt(R, sp8, 0x10);
      if (p) { m.w32(u32(p + 4), 0); m.w16(u32(p + 8), 0); m.w16(u32(p + 0xc), 0); m.w32(p, vt); }
      m.w32(u32(t + k), p);
      if (!p) return fail();
    }
    if (!openMember(R, S, FS, NAME, folder, 0x00bef07c, 1, true)) return fail();
    m.w32(u32(S + 0x14), u32(t + 0x18));
    if (!(at(R, sp8, RD_U8, FS, u32(t + 0x18)) & 0xff)) return fail();
    if (!(at(R, sp8, RD_U32, FS, CNT) & 0xff)) return fail();
    const blk = newAt(R, sp8, m.u32(CNT));
    m.w32(u32(t + 0x14), blk);
    for (let i = 0; i < i32(m.u32(CNT)); i++) at(R, sp8, RD_U8, FS, u32(m.u32(u32(t + 0x14)) + i));
    if (!(at(R, sp8, RD_U32, FS, CNT) & 0xff)) return fail();
    for (let i = 0; i < i32(m.u32(CNT)); i++) {
      const o = newAt(R, sp8, 0x14);
      if (o) {
        m.w32(u32(o + 8), VT_DATE0); m.w16(u32(o + 0xe), 0x76c); m.w16(u32(o + 0xc), 0);
        m.w32(o, 0xffffffff); m.w8(u32(o + 4), 0xff); m.w8(u32(o + 5), 1); m.w8(u32(o + 0x10), 0xff);
      }
      at(R, sp8, 0x005e9eb0, o, FS);
      vat(R, sp8, m.u32(u32(t + 0xc)), 4, o);
    }
    m.w32(CNT, i16(m.u16(u32(m.u32(u32(t + 0x10)) + 8))));
    if (!(at(R, sp8, RD_U32, FS, CNT) & 0xff)) return fail();
    for (let i = 0; i < i32(m.u32(CNT)); i++) {
      const o = newAt(R, sp8, 0x14);
      if (o) {
        m.w32(u32(o + 0xc), VT_DATE0); m.w16(u32(o + 0x12), 0x76c); m.w16(u32(o + 0x10), 0);
        m.w32(o, 0xffffffff); m.w32(u32(o + 4), 0xffffffff); m.w8(u32(o + 8), 0xff);
      }
      if ((at(R, sp8, RD_U32, FS, o) & 0xff) && (at(R, sp8, RD_U32, FS, u32(o + 4)) & 0xff) &&
        (at(R, sp8, RD_U8, FS, u32(o + 8)) & 0xff)) vat(R, sp8, u32(o + 0xc), 0x10, FS);
      vat(R, sp8, m.u32(u32(t + 0x10)), 4, o);
    }
    m.w8(m.u32(u32(S + 0x14)), 0);
    closeAgain(R, sp4, FS);
    return 1;
  });

  // -- MEDIA_COMMENT_MANAGER::load (0061d240) ------------------------------------------
  // 0061d240 (folder): the member at 00bf4ca8 (version 0). Cannot open: an
  // error line, the stream closed again, and true. Else the save version
  // dword kept at S+0x18; then (a failed read: the stream closed again,
  // false; the first one destroys it instead):
  //   a u32 count; the array +0x28 sized (vf +0xc (0, n-1, 1)) when not 0;
  //     per entry an object of 0x64 bytes (004e9220) read by 0061cd70
  //     (stream, version) and put at its own index (vf +0xc (obj, +0, 1));
  //   a u32 count; the same for +8 with 0x20-byte objects (a date at
  //     +0x18, +0..+0x14 = 0) read by 0061cf00;
  //   a u16 count of u32 values added to the list +0x18 (vf +4).
  // The stream closed again; true.
  def(0x0061d240, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4a8);
    t = u32(t); folder = u32(folder);
    const FS = u32(S + 0x24), NAME = u32(S + 0x460), CNT = u32(S + 0x10), VER = u32(S + 0x18);
    const sp4 = u32(S - 4), sp8 = u32(S - 8), spc = u32(S - 0xc), sp10 = u32(S - 0x10);
    at(R, sp4, FS_CTOR, FS);
    m.w32(u32(S + 0x14), 0); m.w32(u32(S + 0x10), 0); m.w32(u32(S + 0x1c), 0);
    m.w32(VER, u32(S - 0x1c));
    if (!openMember(R, S, FS, NAME, folder, 0x00bf4ca8, 0)) {
      at(R, sp10, LOG_ERROR, 0, 1, 0x00bf4cc0, 0);
      closeAgain(R, sp4, FS);
      return 1;
    }
    const fail = () => { closeAgain(R, sp4, FS); return 0; };
    m.w32(VER, m.u32(u32(S + 0x44e)));
    if (!(at(R, sp8, RD_U32, FS, CNT) & 0xff)) { at(R, sp4, FS_DTOR, FS); return 0; }
    const table = (k, size, init, read) => {
      const A = u32(t + k);
      const n = m.u32(CNT);
      if (n) vat(R, sp10, A, 0xc, 0, u32(n - 1), 1);
      for (let i = 0; i < i32(m.u32(CNT)); i++) {
        const p = newAt(R, sp8, size);
        m.w32(u32(S + 0x20), p);
        const o = p ? init(p) : 0;
        if (!(at(R, spc, read, o, FS, m.u32(VER)) & 0xff)) return false;
        vat(R, sp10, A, 0xc, o, m.u32(o), 1);
      }
      return true;
    };
    if (!table(0x28, 0x64, p => u32(at(R, sp4, 0x004e9220, p)), 0x0061cd70)) return fail();
    if (!(at(R, sp8, RD_U32, FS, CNT) & 0xff)) return fail();
    const init20 = o => {
      m.w32(u32(o + 0x18), VT_DATE0); m.w16(u32(o + 0x1e), 0x76c); m.w16(u32(o + 0x1c), 0);
      for (const k of [4, 0, 8, 0xc, 0x10, 0x14]) m.w32(u32(o + k), 0);
      return o;
    };
    if (!table(8, 0x20, init20, 0x0061cf00)) return fail();
    if (!(at(R, sp8, RD_U16, FS, u32(S + 0x14)) & 0xff)) return fail();
    for (let i = 0; i < i16(m.u16(u32(S + 0x14))); i++) {
      if (!(at(R, sp8, RD_U32, FS, u32(S + 0x1c)) & 0xff)) return fail();
      vat(R, sp8, u32(t + 0x18), 4, m.u32(u32(S + 0x1c)));
    }
    closeAgain(R, sp4, FS);
    return 1;
  });

  // -- FINANCE_MANAGER::load (005e9270) -----------------------------------------------
  // 005e5a10 (0x18-byte entry; stream): a reference read by 0040fb70 (on
  // the people table, with the table at 00d54edc), u32 +4, u32 +8, the
  // date +0xc (vf +0x10) and the byte +0x14, stopping at the first
  // failure (false); the last read's result is the al.
  def(0x005e5a10, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 8);
    t = u32(t); s = u32(s);
    if (!(at(R, u32(S - 0x10), 0x0040fb70, PEOPLE, t, s, m.u32(0x00d54edc)) & 0xff)) return 0;
    if (!(at(R, u32(S - 8), RD_U32, s, u32(t + 4)) & 0xff)) return 0;
    if (!(at(R, u32(S - 8), RD_U32, s, u32(t + 8)) & 0xff)) return 0;
    if (!(vat(R, u32(S - 8), u32(t + 0xc), 0x10, s) & 0xff)) return 0;
    return (at(R, u32(S - 8), RD_U8, s, u32(t + 0x14)) & 0xff) ? 1 : 0;
  });
  // Pointer-array appends with u32 count +8 and capacity +0xc (vftable
  // methods without ledger rows; the same template at several addresses):
  // when full the capacity grows by `grow` and the block +4 is resized
  // (msvcr71 realloc entered at E-0x18, retried through the new handler
  // 00973fe0 while it gives 0). The value stored at the count, the count
  // raised. Returns the new count - 1.
  //   005c9e00: grow 1 (the finance lists' vf +4)
  //   0049bbc0: grow 10 (the hall-of-fame list's vf +4)
  function ptrAppend(addr, grow) {
    def(addr, 1, 'u32', (R, a, v) => {
      const m = R.m, E = R.sp;
      a = u32(a);
      let c = m.u32(u32(a + 0xc));
      if (m.u32(u32(a + 8)) === c) {
        const S = u32(E - 0xc), old = m.u32(u32(a + 4));
        c = u32(c + grow);
        const bytes = u32(c * 4);
        m.w32(u32(a + 0xc), c);
        let q = u32(at(R, u32(S - 0xc), 0x00a3ff4c, null, old, bytes));
        while (q === 0 && bytes !== 0) {
          at(R, u32(S - 4), 0x00973fe0, 0x00eecc70);
          q = u32(at(R, u32(S - 0xc), 0x00a3ff4c, null, old, bytes));
        }
        m.w32(u32(a + 4), q);
      }
      const n = m.u32(u32(a + 8));
      m.w32(u32(m.u32(u32(a + 4)) + 4 * n), u32(v));
      m.w32(u32(a + 8), u32(n + 1));
      return n;
    });
  }
  ptrAppend(0x005c9e00, 1);
  ptrAppend(0x0049bbc0, 10);
  // 005e9270 (FINANCE_MANAGER::load; folder): no list at +0x18: the stream
  // closed again, false; none at +0x1c: the stream destroyed, false. The
  // member at 00beea58 (version 1; the name set first); cannot open:
  // destroyed, false. Then (every failure: destroyed, false):
  //   a u32 count of 0x30-byte objects (005e3810) read by 005e5960, added
  //     to the list +0x18 (vf +4);
  //   a u32 count of 0x18-byte entries (a date at +0xc, +0..+8 = 0, byte
  //     +0x14 = 2) read by 005e5a10, added to the list +0x1c;
  //   +0xc = the table at 00d54ef4, +8 = the one at 00d54edc, +0x10 / +0x14
  //     = the registry entries (009824d0) of bytes 00d0d309 / 00d0d314;
  //     each missing one writes an error line (level 0).
  // The stream destroyed; true.
  def(0x005e9270, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4a0);
    t = u32(t); folder = u32(folder);
    const FS = u32(S + 0x58), NAME = u32(S + 0x1c);
    const sp4 = u32(S - 4), sp8 = u32(S - 8);
    at(R, sp4, FS_CTOR, FS);
    if (!m.u32(u32(t + 0x18))) { closeAgain(R, sp4, FS); return 0; }
    const fail = () => { at(R, sp4, FS_DTOR, FS); return 0; };
    if (!m.u32(u32(t + 0x1c))) return fail();
    if (!openMember(R, S, FS, NAME, folder, 0x00beea58, 1, true)) return fail();
    const CNT = u32(S + 0x10), CNT2 = u32(S + 0x14);
    if (!(at(R, sp8, RD_U32, FS, CNT) & 0xff)) return fail();
    for (let i = 0; i < i32(m.u32(CNT)); i++) {
      const p = newAt(R, sp8, 0x30);
      m.w32(u32(S + 0x18), p);
      const o = p ? u32(at(R, sp4, 0x005e3810, p)) : 0;
      if (!(at(R, sp8, 0x005e5960, o, FS) & 0xff)) return fail();
      vat(R, sp8, m.u32(u32(t + 0x18)), 4, o);
    }
    if (!(at(R, sp8, RD_U32, FS, CNT2) & 0xff)) return fail();
    for (let i = 0; i < i32(m.u32(CNT2)); i++) {
      const o = newAt(R, sp8, 0x18);
      if (o) {
        m.w32(u32(o + 0xc), VT_DATE0); m.w16(u32(o + 0x12), 0x76c); m.w16(u32(o + 0x10), 0);
        m.w32(o, 0); m.w32(u32(o + 4), 0); m.w32(u32(o + 8), 0); m.w8(u32(o + 0x14), 2);
      }
      if (!(at(R, sp8, 0x005e5a10, o, FS) & 0xff)) return fail();
      vat(R, sp8, m.u32(u32(t + 0x1c)), 4, o);
    }
    const need = (k, v, msg) => {
      m.w32(u32(t + k), v);
      if (v) return true;
      at(R, u32(S - 0x10), LOG_ERROR, 0, 0, msg, 0);
      return false;
    };
    if (!need(0xc, m.u32(0x00d54ef4), 0x00beecbc)) return fail();
    if (!need(8, m.u32(0x00d54edc), 0x00beec80)) return fail();
    if (!need(0x10, u32(at(R, sp8, REGISTRY, null, m.u8(0x00d0d309))), 0x00beec40)) return fail();
    if (!need(0x14, u32(at(R, sp8, REGISTRY, null, m.u8(0x00d0d314))), 0x00beebf0)) return fail();
    at(R, sp4, FS_DTOR, FS);
    return 1;
  });

  // -- WEATHER_MANAGER::load (006df250) -----------------------------------------------
  // 00a401f0: the msvcr71 malloc import thunk (cdecl).
  def(0x00a401f0, 1, 'u32', (R, _, n) => u32(R.malloc(u32(n))));
  // 006df250 (WEATHER_MANAGER::load; folder, not used): +0xc / +8 / +0x10
  // = the tables at 00d54edc / 00d54ed8 / 00d54f30, +0x14 = the registry
  // entry (009824d0) of byte 00d0d309; each missing one writes an error
  // line (level 0) and gives false. Then a block of 4 bytes per entry of
  // the table +8 (its count at [+8]+8; msvcr71 malloc, retried through
  // the new handler 00973fe0 while it gives 0) at +0x18, and per entry
  // three bytes, each the truncation (_ftol, 00a40030) of (two draws of
  // 0..99 from the game's generator 00982790, added) * 0.5 (the double at
  // 00ab5ec8), and a fourth byte a draw of 0..2. True (al; the upper bytes
  // of eax are what the loop's last load left: [+8]'s first dword).
  // The sum is stored at the slot of the pushed ecx (E-4) for the fild.
  def(0x006df250, 1, 'u8', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const need = (k, v, msg) => {
      m.w32(u32(t + k), v);
      if (v) return true;
      at(R, u32(E - 0x18), LOG_ERROR, 0, 0, msg, 0);
      return false;
    };
    if (!need(0xc, m.u32(0x00d54edc), 0x00c031cc)) return 0;
    if (!need(8, m.u32(0x00d54ed8), 0x00c03190)) return 0;
    if (!need(0x10, m.u32(0x00d54f30), 0x00c03150)) return 0;
    if (!need(0x14, u32(at(R, u32(E - 0x10), REGISTRY, null, m.u8(0x00d0d309))), 0x00c03110)) return 0;
    const count = () => i32(m.u32(u32(m.u32(m.u32(u32(t + 8))) + 8)));
    const bytes = u32(count() << 2);
    let q;
    for (;;) {
      q = u32(at(R, u32(E - 0x14), 0x00a401f0, null, bytes));
      if (q !== 0 || bytes === 0) break;
      at(R, u32(E - 0x10), 0x00973fe0, 0x00eecc70);
    }
    m.w32(u32(t + 0x18), q);
    const S = u32(E - 0x10);
    const draw = n => u32(at(R, u32(S - 8), 0x00982790, 0x00eee510, n));
    const half = () => {
      const a = draw(0x64);
      const x = i32(a + draw(0x64));
      m.w32(u32(S + 0xc), x);
      return ftol(x * 0.5) & 0xff;
    };
    for (let i = 0; i < count(); i++) {
      for (let k = 0; k < 3; k++) {
        const v = half();
        m.w8(u32(m.u32(u32(t + 0x18)) + 4 * i + k), v);
      }
      const v = draw(3) & 0xff;
      m.w8(u32(m.u32(u32(t + 0x18)) + 4 * i + 3), v);
    }
    return 1;
  });

  // -- AWOL_MANAGER::load (005d7d50) ---------------------------------------------------
  // 005d7d50 (folder): +8 = the people table (00d54efc) when not set (none:
  // an error line, level 0, the stream destroyed, false); the member at
  // 00bed718 (version 1); cannot open: an error line, destroyed, false.
  // Then three u16-counted lists (S+0x10; the dword's upper half is
  // whatever was there), each replacing the list object at +0xc / +0x10 /
  // +0x14 (the old one deleted, vf +0 (1); a new empty 0x10-byte list with
  // vftable 00bed7b4 / 00bed7e4 / 00bed814):
  //   +0xc: 0xc-byte entries (a date at +4): u32 +0, the date;
  //   +0x10: 0x10-byte entries (a date at +4): u32 +0, byte +0xc, the date;
  //   +0x14: 0x14-byte entries (a date at +8): u32 +0, u32 +4, byte +0x10,
  //     the date;
  // each added with the list's vf +4. A failed count read writes an error
  // line; the first one destroys the stream after closing it, the later
  // ones close it twice; a failed new or entry read closes it twice (the
  // first list: closed, then destroyed); all false. Else closed twice;
  // true.
  def(0x005d7d50, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4a0);
    t = u32(t); folder = u32(folder);
    const FS = u32(S + 0x1c), NAME = u32(S + 0x458), CNT = u32(S + 0x10);
    const sp4 = u32(S - 4), sp8 = u32(S - 8), sp10 = u32(S - 0x10);
    m.w32(u32(S + 0x14), t);
    at(R, sp4, FS_CTOR, FS);
    const destroy = () => { at(R, sp4, FS_DTOR, FS); return 0; };
    if (!m.u32(u32(t + 8))) {
      const p = m.u32(0x00d54efc);
      m.w32(u32(t + 8), p);
      if (!p) { at(R, sp10, LOG_ERROR, 0, 0, 0x00bed870, 0); return destroy(); }
    }
    if (!openMember(R, S, FS, NAME, folder, 0x00bed718, 1)) {
      at(R, sp10, LOG_ERROR, 0, 1, 0x00bed840, 0);
      return destroy();
    }
    const closeDestroy = () => { at(R, sp4, FS_CLOSE, FS); return destroy(); };
    const closeTwice = () => { at(R, sp4, FS_CLOSE, FS); closeAgain(R, sp4, FS); return 0; };
    const lists = [
      [0xc, 0x00bed7b4, 0xc, 4, [[RD_U32, 0]], closeDestroy],
      [0x10, 0x00bed7e4, 0x10, 4, [[RD_U32, 0], [RD_U8, 0xc]], closeTwice],
      [0x14, 0x00bed814, 0x14, 8, [[RD_U32, 0], [RD_U32, 4], [RD_U8, 0x10]], closeTwice],
    ];
    for (const [k, vt, size, d, reads, bad] of lists) {
      if (!(at(R, sp8, RD_U16, FS, CNT) & 0xff)) {
        at(R, sp10, LOG_ERROR, 0, 1, 0x00bed6e4, 0);
        return k === 0xc ? closeDestroy() : closeTwice();
      }
      const old = m.u32(u32(t + k));
      if (old) vat(R, sp8, old, 0, 1);
      const L = newAt(R, sp8, 0x10);
      if (L) { m.w32(u32(L + 4), 0); m.w16(u32(L + 8), 0); m.w16(u32(L + 0xc), 0); m.w32(L, vt); }
      m.w32(u32(t + k), L);
      for (let i = 0; i < i16(m.u16(CNT)); i = i16(i + 1)) {
        const o = newAt(R, sp8, size);
        if (!o) return bad();
        const D = u32(o + d);
        m.w32(D, VT_DATE0); m.w16(u32(D + 6), 0x76c); m.w16(u32(D + 4), 0);
        for (const [fn, off] of reads) if (!(at(R, sp8, fn, FS, u32(o + off)) & 0xff)) return bad();
        if (!(vat(R, sp8, D, 0x10, FS) & 0xff)) return bad();
        vat(R, sp8, m.u32(u32(m.u32(u32(S + 0x14)) + k)), 4, o);
      }
    }
    at(R, sp4, FS_CLOSE, FS);
    closeAgain(R, sp4, FS);
    return 1;
  });

  // -- SIMULATED_STATS_MANAGER::create (006a5920) ------------------------------------
  // 0081b4c0 (value; pointer array with byte count +8 and capacity +0xc):
  // append. When full the capacity grows by one (i8) and the block +4 is
  // resized by 00401050 (on the realloc heap 00eecc70, entered at E-0x10).
  // Returns the new count - 1 (from the zero-extended byte).
  // W1-X1: the value stored is the stack argument as passed to the port
  // (v), not re-read from the slot E+4: a caller port may call this
  // without pushing (game-db-people.js texts read, vf +4 of the list), and
  // the slot then holds another frame's bytes. The same holds for the other
  // appends below and above (005ea270, ptrAppend, 0060bcc0).
  def(0x0081b4c0, 1, 'u32', (R, a, v) => {
    const m = R.m, E = R.sp;
    a = u32(a);
    let c = m.u8(u32(a + 0xc));
    if (m.u8(u32(a + 8)) === c) {
      c = (c + 1) & 0xff;
      m.w8(u32(a + 0xc), c);
      const q = u32(at(R, u32(E - 0x10), 0x00401050, 0x00eecc70, m.u32(u32(a + 4)), u32(((c << 24) >> 24) * 4)));
      m.w32(u32(a + 4), q);
    }
    const n = m.u8(u32(a + 8));
    m.w32(u32(m.u32(u32(a + 4)) + 4 * ((n << 24) >> 24)), u32(v));
    const d = (n + 1) & 0xff;
    m.w8(u32(a + 8), d);
    return u32(d - 1);
  });
  // 006a3f90 (SIMULATED_LEAGUE::unpack; stream): a u16 count into the
  // dword S+0xc (the dword S+0x10 cleared too); a failed read: false;
  // below 1: an error line, false. Then count u32 values (into S+0x10),
  // each added with this's vf +4; a failed read: false. True.
  def(0x006a3f90, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14);
    t = u32(t); s = u32(s);
    const CNT = u32(S + 0xc), V = u32(S + 0x10);
    m.w32(V, 0); m.w32(CNT, 0);
    if (!(at(R, u32(S - 8), RD_U16, s, CNT) & 0xff)) return 0;
    if (i16(m.u16(CNT)) < 1) { at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00bfe3d4, 0); return 0; }
    for (let i = 0; i < i16(m.u16(CNT)); i = i16(i + 1)) {
      if (!(at(R, u32(S - 8), RD_U32, s, V) & 0xff)) return 0;
      vat(R, u32(S - 8), t, 4, m.u32(V));
    }
    return 1;
  });
  // 006a5920 (SIMULATED_STATS_MANAGER::create; folder): the lists +0x1c and
  // +0x20 reset when there (vf +0x18 (1, 1)); the member at 00bfe4c4
  // (version 0). Cannot open: 006a5330 on this, the stream closed again,
  // and true. Else twice (u32 +0x24 copied to +0x10, then u32 +0x28 copied
  // to +0xc): the count read, a new empty 0x10-byte list (vftable 00bfe560)
  // at +0x1c / +0x20 (new failed: an error line, level 0), and count
  // league objects of 0x10 bytes (vftable 00bfdd10, +4 = 0, bytes +8 /
  // +0xc = 0), the last one kept at +0x14 / +0x18, each read by 006a3f90
  // and added to the list (vf +4). Every failure destroys the stream,
  // false. The stream closed, closed again; true.
  def(0x006a5920, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x498);
    t = u32(t); folder = u32(folder);
    const FS = u32(S + 0x50), NAME = u32(S + 0x14);
    const sp4 = u32(S - 4), sp8 = u32(S - 8);
    at(R, sp4, FS_CTOR, FS);
    for (const k of [0x1c, 0x20]) {
      const L = m.u32(u32(t + k));
      if (L) vat(R, u32(S - 0xc), L, 0x18, 1, 1);
    }
    const ok = openMember(R, S, FS, NAME, folder, 0x00bfe4c4, 0);
    m.w32(NAME, VT_FILE_TYPE0);
    if (!ok) {
      at(R, sp4, 0x006a5330, t);
      closeAgain(R, sp4, FS);
      return 1;
    }
    const fail = () => { at(R, sp4, FS_DTOR, FS); return 0; };
    for (const [c, copy, list, last, msg] of [[0x24, 0x10, 0x1c, 0x14, 0x00bfe750], [0x28, 0xc, 0x20, 0x18, 0x00bfe6f0]]) {
      if (!(at(R, sp8, RD_U32, FS, u32(t + c)) & 0xff)) return fail();
      m.w32(u32(t + copy), m.u32(u32(t + c)));
      const L = newAt(R, sp8, 0x10);
      if (L) { m.w32(u32(L + 4), 0); m.w16(u32(L + 8), 0); m.w16(u32(L + 0xc), 0); m.w32(L, 0x00bfe560); }
      m.w32(u32(t + list), L);
      if (!L) { at(R, u32(S - 0x10), LOG_ERROR, 0, 0, msg, 0); return fail(); }
      for (let i = 0; i < i32(m.u32(u32(t + c))); i++) {
        const o = newAt(R, sp8, 0x10);
        if (o) { m.w32(u32(o + 4), 0); m.w8(u32(o + 8), 0); m.w32(o, 0x00bfdd10); m.w8(u32(o + 0xc), 0); }
        m.w32(u32(t + last), o);
        if (!(at(R, sp8, 0x006a3f90, o, FS) & 0xff)) return fail();
        vat(R, sp8, m.u32(u32(t + list)), 4, m.u32(u32(t + last)));
      }
    }
    at(R, sp4, FS_CLOSE, FS);
    closeAgain(R, sp4, FS);
    return 1;
  });

  // -- the hall of fame (00606530) ---------------------------------------------------------
  // 004b7a30 (people table; index): -1 gives 0; else a tail jump to
  // 00418180 on the table's +0x2c with the same arguments.
  // Its tail jump returns past the trace's exit hooks (00418180 is not
  // traced), so its out records are taken at its caller's return: no
  // per-call comparison (noTrace); the whole step checks it.
  def(0x004b7a30, 1, 'u32', (R, t, v) => {
    if (u32(v) === 0xffffffff) return 0;
    return R.call(0x00418180, R.m.u32(u32(t + 0x2c)), v);
  }, { noTrace: true });
  // 005edd80 (HALL_OF_FAME_ENTRY constructor): vftable 00bef3ac, two texts
  // at +4 and +0x10 (0097ac30, entered at S-4, then their vftable
  // 00ab53f8), a date at +0x20, +0x28 = +0x2c = 0. Returns this.
  def(0x005edd80, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c);
    t = u32(t);
    m.w32(u32(S + 0xc), t);
    m.w32(t, 0x00bef3ac);
    at(R, u32(S - 4), 0x0097ac30, u32(t + 4));
    m.w32(u32(t + 4), 0x00ab53f8);
    at(R, u32(S - 4), 0x0097ac30, u32(t + 0x10));
    m.w32(u32(t + 0x10), 0x00ab53f8);
    m.w16(u32(t + 0x24), 0);
    m.w32(u32(t + 0x20), VT_DATE0);
    m.w16(u32(t + 0x26), 0x76c);
    m.w32(u32(t + 0x28), 0);
    m.w32(u32(t + 0x2c), 0);
    return t;
  });
  // 005edf30 (HALL_OF_FAME_ENTRY vf +8: read; stream): the two texts (vf
  // +8), a u32 into the stream argument's own stack slot (E+4), the date
  // (vf +0x10), u32 +0x28 and +0x2c, stopping at the first failure
  // (false); then +0x1c = 004b7a30 of the people table with that u32.
  def(0x005edf30, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, sp = u32(E - 0x10);
    t = u32(t); s = u32(s);
    if (!(vat(R, sp, u32(t + 4), 8, s) & 0xff)) return 0;
    if (!(vat(R, sp, u32(t + 0x10), 8, s) & 0xff)) return 0;
    if (!(at(R, sp, RD_U32, s, u32(E + 4)) & 0xff)) return 0;
    if (!(vat(R, sp, u32(t + 0x20), 0x10, s) & 0xff)) return 0;
    if (!(at(R, sp, RD_U32, s, u32(t + 0x28)) & 0xff)) return 0;
    if (!(at(R, sp, RD_U32, s, u32(t + 0x2c)) & 0xff)) return 0;
    m.w32(u32(t + 0x1c), u32(at(R, sp, 0x004b7a30, PEOPLE, m.u32(u32(E + 4)))));
    return 1;
  });
  // 005edb90 (qsort comparator, cdecl; no ledger row): the u32 +0x2c of the
  // entry b points to minus a's (descending).
  def(0x005edb90, 2, 'u32', (R, _, pa, pb) => {
    const m = R.m;
    return u32(m.u32(u32(m.u32(u32(pb)) + 0x2c)) - m.u32(u32(m.u32(u32(pa)) + 0x2c)));
  });
  // 00606530 (hall of fame load; no arguments): the folder text (S+0x18)
  // of 00eee4cc (009800e0); the member at 00bef398 (version 2) in it.
  // Cannot open: 005ee280 and 005edbb0 on this, the stream closed again,
  // the text freed, true. Else the list +8 reset (vf +0x18 (1, 1)); a u32
  // count (S+0x14; failed: the stream destroyed, the text freed, false);
  // count entries of 0x30 bytes (005edd80), each read by its vf +8 and
  // added to the list (vf +4). New failed: the stream closed again, the
  // text freed, false; a read failed: 005ee280, 005edbb0, the stream
  // destroyed, the text freed, and true. Then with 2 or more entries the
  // list's data sorted (qsort, 005edb90); the stream closed, closed again,
  // the text freed; true.
  def(0x00606530, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4ac);
    t = u32(t);
    const FS = u32(S + 0x64), NAME = u32(S + 0x28), DIR = u32(S + 0x18);
    const sp4 = u32(S - 4), sp8 = u32(S - 8);
    at(R, sp8, 0x009800e0, DIR, 0x00eee4cc);
    at(R, sp4, FS_CTOR, FS);
    const ok = openMember(R, S, FS, NAME, DIR, 0x00bef398, 2);
    m.w32(NAME, VT_FILE_TYPE0);
    const freeText = r => {
      at(R, sp4, 0x0097f700, DIR);
      return r;
    };
    if (!ok) {
      at(R, sp4, 0x005ee280, t);
      at(R, sp4, 0x005edbb0, t);
      closeAgain(R, sp4, FS);
      m.w32(FS, 0x00ab535c);
      return freeText(1);
    }
    const L = u32(t + 8);
    vat(R, u32(S - 0xc), L, 0x18, 1, 1);
    const CNT = u32(S + 0x14), I = u32(S + 0x10);
    m.w32(CNT, 0);
    if (!(at(R, sp8, RD_U32, FS, CNT) & 0xff)) { at(R, sp4, FS_DTOR, FS); return freeText(0); }
    m.w32(I, 0);
    if (i32(m.u32(CNT)) > 0) {
      do {
        const p = newAt(R, sp8, 0x30);
        m.w32(u32(S + 0x24), p);
        const o = p ? u32(at(R, sp4, 0x005edd80, p)) : 0;
        if (!o) {
          closeAgain(R, sp4, FS);
          m.w32(FS, 0x00ab535c);
          return freeText(0);
        }
        if (!(vat(R, sp8, o, 8, FS) & 0xff)) {
          at(R, sp4, 0x005ee280, t);
          at(R, sp4, 0x005edbb0, t);
          at(R, sp4, FS_DTOR, FS);
          m.w32(FS, 0x00ab535c);
          return freeText(1);
        }
        vat(R, sp8, L, 4, o);
        m.w32(I, u32(m.u32(I) + 1));
      } while (i32(m.u32(I)) < i32(m.u32(CNT)));
    }
    const data = m.u32(u32(L + 4));
    if (data) {
      const n = m.u32(u32(L + 8));
      if (i32(n) >= 2) at(R, u32(S - 0x14), 0x00a4010e, null, data, n, 4, 0x005edb90);
    }
    at(R, sp4, FS_CLOSE, FS);
    closeAgain(R, sp4, FS);
    m.w32(FS, 0x00ab535c);
    return freeText(1);
  });

  // -- the shortlist manager load (006963a0) ------------------------------------------------
  // msvcr71 malloc entered at sp, retried through the new handler 00973fe0
  // (entered at sp+4) while it gives 0 and n is not 0.
  function mallocRetry(R, sp, n) {
    for (;;) {
      const q = u32(at(R, sp, 0x00a401f0, null, u32(n)));
      if (q !== 0 || u32(n) === 0) return q;
      at(R, u32(sp + 4), 0x00973fe0, 0x00eecc70);
    }
  }
  // 00679b20 (0x28-byte record; stream): u8 +0, u16 +2, u32 +4, +8, +0xc,
  // u16 +0x10, u32 +0x14, +0x18, +0x1c, +0x20, u8 +0x24 .. +0x27 (results
  // not looked at). True.
  def(0x00679b20, 1, 'u8', (R, t, s) => {
    const sp = u32(R.sp - 0x10);
    t = u32(t); s = u32(s);
    for (const [fn, k] of [[RD_U8, 0], [RD_U16, 2], [RD_U32, 4], [RD_U32, 8], [RD_U32, 0xc], [RD_U16, 0x10],
      [RD_U32, 0x14], [RD_U32, 0x18], [RD_U32, 0x1c], [RD_U32, 0x20], [RD_U8, 0x24], [RD_U8, 0x25], [RD_U8, 0x26], [RD_U8, 0x27]]) {
      at(R, sp, fn, s, u32(t + k));
    }
    return 1;
  });
  // 0067c560 (0x14-byte entry; stream): u8 +0, u8 +1 (a count), u32 +8, u8
  // +0xc, u16 +0xe, u16 +0x10 (results not looked at); with a count (i8)
  // a block of count 0x28-byte records (msvcr71 malloc) at +4, each read by
  // 00679b20; else +4 = 0. True.
  def(0x0067c560, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0xc);
    t = u32(t); s = u32(s);
    const sp8 = u32(S - 8);
    for (const [fn, k] of [[RD_U8, 0], [RD_U8, 1], [RD_U32, 8], [RD_U8, 0xc], [RD_U16, 0xe], [RD_U16, 0x10]]) at(R, sp8, fn, s, u32(t + k));
    const i8 = v => (v << 24) >> 24;
    if (!m.u8(u32(t + 1))) { m.w32(u32(t + 4), 0); return 1; }
    m.w32(u32(t + 4), mallocRetry(R, u32(S - 0xc), u32(i8(m.u8(u32(t + 1))) * 0x28)));
    for (let b = 0; b < i8(m.u8(u32(t + 1))); b = i8(b + 1)) {
      at(R, u32(S - 0xc), 0x00679b20, u32(m.u32(u32(t + 4)) + b * 0x28), s);
    }
    return 1;
  });
  // 0067d560 (pointer array, u32 count +8; lo, hi; -1 for lo: 0, for hi:
  // count - 1): (hi - lo + 1) times two draws of 0..hi-lo from the game's
  // generator (00982790), each plus lo, and the two slots swapped when
  // they differ. The loop counter lives in lo's own stack slot (E+4).
  def(0x0067d560, 2, null, (R, t, lo, hi) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let ebx = u32(lo) === 0xffffffff ? 0 : i32(lo);
    let edi = u32(hi) === 0xffffffff ? i32(m.u32(u32(t + 8)) - 1) : i32(hi);
    m.w32(u32(E - 4), t);
    edi = i32(edi - ebx);
    if (edi < 0) return null;
    m.w32(u32(E + 4), u32(edi + 1));
    const sp = u32(E - 0x1c);
    do {
      const a = i32(u32(at(R, sp, 0x00982790, 0x00eee510, edi)) + ebx);
      const b = i32(u32(at(R, sp, 0x00982790, 0x00eee510, edi)) + ebx);
      if (a !== b) {
        const d = m.u32(u32(t + 4));
        const x = m.u32(u32(d + 4 * b)), y = m.u32(u32(d + 4 * a));
        m.w32(u32(d + 4 * a), x);
        m.w32(u32(m.u32(u32(t + 4)) + 4 * b), y);
      }
      m.w32(u32(E + 4), u32(m.u32(u32(E + 4)) - 1));
    } while (m.u32(u32(E + 4)) !== 0);
    return null;
  });
  // 007cf920 (pointer array, u32 count +8; index; no ledger row: a
  // vftable slot +0x1c): the slot's address, or 0 out of range.
  def(0x007cf920, 1, 'u32', (R, a, i) => {
    const m = R.m;
    i = i32(i);
    if (i < 0 || i >= i32(m.u32(u32(a + 8)))) return 0;
    return u32(m.u32(u32(a + 4)) + 4 * i);
  });
  // 006963a0 (shortlist manager load; folder): the blocks +0x4c and +0x5c
  // freed, 006771b0 on this, byte +0x58 = 0; the member at 00bfdb88
  // (version 1; the name set first). Cannot open: an error line, the
  // stream closed again, false. Else (no read result is looked at):
  //   u32 +0x54 (a count), byte +0x59; a block of count 0x14-byte entries
  //     (msvcr71 malloc; none for 0) at +0x50, each read by 0067c560;
  //   16 u32 counts at +0xc..+0x48; one block (malloc) at +0x4c of 16
  //     pointers then all the 0x14-byte records, the k-th pointer at the
  //     start of list k; each record u32 +0, +4, +8, +0xc and a byte +0x10;
  //   when the list at [+0x64] has entries: a new 0x10-byte pointer array
  //     (vftable 00ae4614) reset (vf +0x18 (1, 1)) and filled with the
  //     first dword of each entry (vf +0x1c (i), then vf +4), kept at +0x68
  //     and shuffled (0067d560 (0, count - 1)); new failed: an error line
  //     (level 0), the stream closed again, false.
  // The stream closed, byte +0x58 = 1, closed again; true.
  def(0x006963a0, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4a4);
    t = u32(t); folder = u32(folder);
    const FS = u32(S + 0x5c), NAME = u32(S + 0x20);
    const sp4 = u32(S - 4), sp8 = u32(S - 8);
    at(R, sp4, FS_CTOR, FS);
    m.w32(u32(S + 0x10), 0);
    const freeAt = k => {
      const p = m.u32(u32(t + k));
      if (p) { at(R, sp8, 0x00a3ff52, null, p); m.w32(u32(t + k), 0); }
    };
    freeAt(0x4c);
    at(R, sp4, 0x006771b0, t);
    m.w8(u32(t + 0x58), 0);
    freeAt(0x5c);
    if (!openMember(R, S, FS, NAME, folder, 0x00bfdb88, 1, true)) {
      at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00bfe104, 0);
      closeAgain(R, sp4, FS);
      return 0;
    }
    at(R, sp8, RD_U32, FS, u32(t + 0x54));
    at(R, sp8, RD_U8, FS, u32(t + 0x59));
    const n = m.u32(u32(t + 0x54));
    m.w32(u32(t + 0x50), n ? mallocRetry(R, sp8, u32(n * 0x14)) : 0);
    for (let i = 0; i < i32(m.u32(u32(t + 0x54))); i++) at(R, sp8, 0x0067c560, u32(m.u32(u32(t + 0x50)) + 0x14 * i), FS);
    for (let k = 0; k < 16; k++) at(R, sp8, RD_U32, FS, u32(t + 0xc + 4 * k));
    let sum = 0;
    for (let k = 0; k < 16; k++) sum = u32(sum + m.u32(u32(t + 0xc + 4 * k)));
    m.w32(u32(t + 0x4c), mallocRetry(R, sp8, u32(sum * 0x14 + 0x40)));
    let acc = m.u32(u32(S + 0x10));
    for (let k = 0; k < 16; k++) {
      const q = m.u32(u32(t + 0x4c));
      m.w32(u32(q + 4 * k), u32(q + acc * 0x14 + 0x40));
      acc = u32(acc + m.u32(u32(t + 0xc + 4 * k)));
      m.w32(u32(S + 0x10), acc);
    }
    m.w32(u32(S + 0x18), u32(-0xc - t));
    for (let k = 0; k < 16; k++) {
      m.w32(u32(S + 0x10), u32(t + 0xc + 4 * k));
      m.w32(u32(S + 0x14), 16 - k);
      if (i32(m.u32(u32(t + 0xc + 4 * k))) > 0) {
        m.w32(u32(S + 0x1c), 4 * k);
        for (let j = 0; j < i32(m.u32(u32(t + 0xc + 4 * k))); j++) {
          const r = u32(m.u32(u32(m.u32(u32(t + 0x4c)) + 4 * k)) + 0x14 * j);
          for (const [fn, o] of [[RD_U32, 0], [RD_U32, 4], [RD_U32, 8], [RD_U32, 0xc], [RD_U8, 0x10]]) at(R, sp8, fn, FS, u32(r + o));
        }
      }
    }
    m.w32(u32(S + 0x10), u32(t + 0x4c));
    m.w32(u32(S + 0x14), 0);
    const src = m.u32(u32(t + 0x64));
    if (m.u32(u32(m.u32(src) + 8)) !== 0) {
      let o = newAt(R, sp8, 0x10);
      if (o) {
        m.w32(u32(o + 4), 0); m.w32(u32(o + 8), 0); m.w32(o, 0x00ae4614); m.w32(u32(o + 0xc), 0);
        const L = m.u32(src);
        vat(R, u32(S - 0xc), o, 0x18, 1, 1);
        for (let i = 0; i < i32(m.u32(u32(L + 8))); i++) {
          const r = u32(vat(R, sp8, L, 0x1c, i));
          vat(R, sp8, o, 4, m.u32(r));
        }
      }
      m.w32(u32(t + 0x68), o);
      if (!o) {
        at(R, u32(S - 0x10), LOG_ERROR, 0, 0, 0x00bfe0c0, 0);
        closeAgain(R, sp4, FS);
        return 0;
      }
      at(R, u32(S - 0xc), 0x0067d560, o, 0, u32(m.u32(u32(o + 8)) - 1));
      if (!m.u32(u32(t + 0x68))) {
        at(R, u32(S - 0x10), LOG_ERROR, 0, 0, 0x00bfe080, 0);
        closeAgain(R, sp4, FS);
        return 0;
      }
    }
    at(R, sp4, FS_CLOSE, FS);
    m.w8(u32(t + 0x58), 1);
    closeAgain(R, sp4, FS);
    return 1;
  });

  // -- the injury manager load (00610d40) ---------------------------------------------------
  // 0060bcc0 (value; pointer array with u32 count +8 and capacity +0xc):
  // append. When full the capacity grows by 10 and the block +4 is resized
  // by 00401050 (on the realloc heap 00eecc70, entered at E-0x10). Returns
  // the new count - 1.
  def(0x0060bcc0, 1, 'u32', (R, a, v) => {
    const m = R.m, E = R.sp;
    a = u32(a);
    const c = m.u32(u32(a + 0xc));
    if (m.u32(u32(a + 8)) === c) {
      const k = u32(c + 10);
      m.w32(u32(a + 0xc), k);
      m.w32(u32(a + 4), u32(at(R, u32(E - 0x10), 0x00401050, 0x00eecc70, m.u32(u32(a + 4)), u32(k << 2))));
    }
    const n = m.u32(u32(a + 8));
    m.w32(u32(m.u32(u32(a + 4)) + 4 * n), u32(v));
    m.w32(u32(a + 8), u32(n + 1));
    return n;
  });
  // 006081b0 (RECOVERY vf +8: read; stream): the dates +4 and +0xc (vf
  // +0x10), u32 +0x14, byte +0x18, stopping at the first failure. eax 1,
  // or 0.
  def(0x006081b0, 1, 'u32', (R, t, s) => {
    const sp = u32(R.sp - 0x10);
    t = u32(t); s = u32(s);
    if (!(vat(R, sp, u32(t + 4), 0x10, s) & 0xff)) return 0;
    if (!(vat(R, sp, u32(t + 0xc), 0x10, s) & 0xff)) return 0;
    if (!(at(R, sp, RD_U32, s, u32(t + 0x14)) & 0xff)) return 0;
    if (!(at(R, sp, RD_U8, s, u32(t + 0x18)) & 0xff)) return 0;
    return 1;
  });
  // 0060e770 (0xac-byte file object constructor; folder text, then a name
  // text (0x3c bytes) and a FILE_TYPE (0x10 bytes) passed by value at E+8
  // and E+0x44; ret 0x50): 00980d00 on this; texts +0xc and +0x48 made
  // from the empty string 00ab6849; the FILE_TYPE +0x84 (vftable 00ab60ac,
  // type 00aced9c); +0x98 = vftable 00af49a8, +0x9c / +0xa0 / +0xa4 = 0; a
  // local text (S+0x14); this's folder set from the argument (0097f770);
  // the FILE_TYPE copied from E+0x48 (0048c9c0); both texts +0xc and +0x48
  // set from the name argument (00981660); byte +0xa8 = 0; then for +0xc
  // and +0x48 in turn: the local text set from it (0097cf50), the part
  // after the marker text 00becf48 / 00becf44 (0097cd70 on a scratch text
  // at S+0x20; its +4, or none) given to 0097bb70, the scratch text freed
  // (0097acb0), and the text set back from the local (009817b0). +0x94 =
  // 0xb; the local freed. Returns this.
  def(0x0060e770, 20, 'u32', (R, t, dir) => {
    const m = R.m, E = R.sp, S = u32(E - 0x38);
    t = u32(t); dir = u32(dir);
    const sp4 = u32(S - 4), sp8 = u32(S - 8);
    const T1 = u32(S + 0x14), T2 = u32(S + 0x20);
    m.w32(u32(S + 0x10), t);
    at(R, sp4, 0x00980d00, t);
    at(R, sp8, SET_NAME, u32(t + 0xc), 0x00ab6849);
    at(R, sp8, SET_NAME, u32(t + 0x48), 0x00ab6849);
    m.w32(u32(t + 0x84), VT_FILE_TYPE);
    at(R, sp8, FT_INIT, u32(t + 0x84), 0x00aced9c);
    m.w32(u32(t + 0x9c), 0); m.w32(u32(t + 0xa0), 0);
    m.w32(u32(t + 0x98), 0x00af49a8); m.w32(u32(t + 0xa4), 0);
    at(R, sp4, 0x0097ac30, T1);
    at(R, sp8, 0x0097f770, t, dir);
    at(R, sp8, 0x0048c9c0, u32(t + 0x84), u32(E + 0x48));
    at(R, sp8, 0x00981660, u32(t + 0xc), u32(E + 8));
    at(R, sp8, 0x00981660, u32(t + 0x48), u32(E + 8));
    m.w8(u32(t + 0xa8), 0);
    for (const [k, mark] of [[0xc, 0x00becf48], [0x48, 0x00becf44]]) {
      at(R, sp8, 0x0097cf50, T1, u32(t + k));
      const r = u32(at(R, sp8, 0x0097cd70, T2, mark));
      at(R, sp8, 0x0097bb70, T1, r ? u32(r + 4) : 0);
      at(R, sp4, 0x0097acb0, T2);
      at(R, sp8, 0x009817b0, u32(t + k), T1);
    }
    m.w32(u32(t + 0x94), 0xb);
    at(R, sp4, 0x0097acb0, T1);
    return t;
  });
  // 00610d40 (injury manager load; folder): 00610620 on this; the member at
  // 00bf3378 (version 1). Cannot open: an error line, the stream closed
  // again, and true. Else three u32-counted lists (S+0x14; the counter at
  // S+0x10), each entry read by its vf +8 and added with the list's vf +4
  // (a failed new skips the entry):
  //   +8: 0x18-byte entries (vftable 00bf3334, a date at +4);
  //   +0x1c, +0x2c: 0x1c-byte entries (vftable 00bf3324, dates at +4 and
  //     +0xc, +0x14 = -1, byte +0x18 = 0xff).
  // The first count or entry read failing destroys the stream; later ones
  // close it again; false. Then a 0xac-byte file object (0060e770 with the
  // folder text of 00eee4e0 (009800e0, S+0x20), the name text of 00bf38bc
  // and a FILE_TYPE of type 00ab6258 built by value on the stack) at +0x18
  // (new failed: 0); the folder text freed when it was made (the flag
  // S+0x18, which first holds the FILE_TYPE's address, then 1). The stream
  // closed again; true when +0x18 is set.
  def(0x00610d40, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4b0);
    t = u32(t); folder = u32(folder);
    const FS = u32(S + 0x2c), NAME = u32(S + 0x468), CNT = u32(S + 0x14), I = u32(S + 0x10);
    const sp4 = u32(S - 4), sp8 = u32(S - 8);
    m.w32(u32(S + 0x18), 0);
    at(R, sp4, 0x00610620, t);
    at(R, sp4, FS_CTOR, FS);
    if (!openMember(R, S, FS, NAME, folder, 0x00bf3378, 1)) {
      at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00bf3340, 0);
      closeAgain(R, sp4, FS);
      return 1;
    }
    const lists = [
      [8, 0x18, o => {
        m.w32(o, 0x00bf3334); m.w32(u32(o + 4), VT_DATE0); m.w16(u32(o + 0xa), 0x76c); m.w16(u32(o + 8), 0);
      }],
      [0x1c, 0x1c, null], [0x2c, 0x1c, null],
    ];
    const init1c = o => {
      m.w32(o, 0x00bf3324); m.w16(u32(o + 0xa), 0x76c); m.w16(u32(o + 8), 0);
      m.w32(u32(o + 4), VT_DATE0); m.w32(u32(o + 0xc), VT_DATE0);
      m.w16(u32(o + 0x12), 0x76c); m.w16(u32(o + 0x10), 0);
      m.w32(u32(o + 0x14), 0xffffffff); m.w8(u32(o + 0x18), 0xff);
    };
    let first = true;
    for (const [k, size, init] of lists) {
      const bad = () => { if (first) at(R, sp4, FS_DTOR, FS); else closeAgain(R, sp4, FS); return 0; };
      if (first) m.w32(CNT, 0);
      if (!(at(R, sp8, RD_U32, FS, CNT) & 0xff)) return bad();
      m.w32(I, 0);
      while (i32(m.u32(I)) < i32(m.u32(CNT))) {
        const o = newAt(R, sp8, size);
        if (o) {
          (init || init1c)(o);
          if (!(vat(R, sp8, o, 8, FS) & 0xff)) return bad();
          vat(R, sp8, u32(t + k), 4, o);
        }
        m.w32(I, u32(m.u32(I) + 1));
      }
      first = false;
    }
    const p = newAt(R, sp8, 0xac);
    m.w32(I, p);
    let r = 0;
    if (p) {
      const FT = u32(S - 0x10), NAME2 = u32(S - 0x4c), DIR = u32(S + 0x20);
      m.w32(u32(S + 0x18), FT);
      m.w32(FT, VT_FILE_TYPE0);
      m.w32(FT, VT_FILE_TYPE);
      at(R, u32(S - 0x18), FT_INIT, FT, 0x00ab6258);
      m.w32(u32(S + 0x1c), NAME2);
      at(R, u32(S - 0x54), SET_NAME, NAME2, 0x00bf38bc);
      const d = u32(at(R, u32(S - 0x54), 0x009800e0, DIR, 0x00eee4e0));
      m.w32(u32(S + 0x18), 1);
      r = u32(at(R, u32(S - 0x54), 0x0060e770, p, d));
    }
    m.w32(u32(t + 0x18), r);
    if (m.u8(u32(S + 0x18)) & 1) at(R, sp4, 0x0097f700, u32(S + 0x20));
    closeAgain(R, sp4, FS);
    return m.u32(u32(t + 0x18)) ? 1 : 0;
  });

  // -- 006126b0 --------------------------------------------------------------------------
  // a chain of stream reads at sp, stopping at the first failure; the last
  // read's al (setne) or 0
  function readChain(R, sp, s, t, list) {
    for (const [fn, k] of list) if (!(at(R, sp, fn, s, u32(t + k)) & 0xff)) return 0;
    return 1;
  }
  // 00413d90 (stream): u16 +0, +2, +4, +6, +8, +0xa, bytes +0xc, +0xd,
  // +0xe, stopping at the first failure (false).
  def(0x00413d90, 1, 'u8', (R, t, s) => readChain(R, u32(R.sp - 0xc), u32(s), u32(t),
    [[RD_U16, 0], [RD_U16, 2], [RD_U16, 4], [RD_U16, 6], [RD_U16, 8], [RD_U16, 0xa], [RD_U8, 0xc], [RD_U8, 0xd], [RD_U8, 0xe]]));
  // 004213e0 (stream): u32 +0, byte +4, stopping at the first failure.
  def(0x004213e0, 1, 'u8', (R, t, s) => readChain(R, u32(R.sp - 0xc), u32(s), u32(t), [[RD_U32, 0], [RD_U8, 4]]));
  // 004235a0 (0x44-byte entry; stream, table): a u32 index read into the
  // stream argument's own stack slot (E+4); +0 = the table's ([arg2]) vf
  // +0x24 of it when below its count (+8, signed), else 0; byte +4, u16
  // +6, 00413d90 on +8 and +0x18, 004213e0 on +0x28 (a failure: false);
  // then bytes +0x30..+0x34, u32 +0x38, +0x3c and byte +0x40 (results not
  // looked at). True.
  def(0x004235a0, 2, 'u8', (R, t, s, tab) => {
    const m = R.m, E = R.sp, sp = u32(E - 0x10);
    t = u32(t); s = u32(s);
    if (!(at(R, sp, RD_U32, s, u32(E + 4)) & 0xff)) return 0;
    const c = m.u32(u32(tab));
    const i = m.u32(u32(E + 4));
    m.w32(t, i32(i) < i32(m.u32(u32(c + 8))) ? u32(vat(R, sp, c, 0x24, i)) : 0);
    if (!(at(R, sp, RD_U8, s, u32(t + 4)) & 0xff)) return 0;
    if (!(at(R, sp, RD_U16, s, u32(t + 6)) & 0xff)) return 0;
    if (!(at(R, sp, 0x00413d90, u32(t + 8), s) & 0xff)) return 0;
    if (!(at(R, sp, 0x00413d90, u32(t + 0x18), s) & 0xff)) return 0;
    if (!(at(R, sp, 0x004213e0, u32(t + 0x28), s) & 0xff)) return 0;
    for (const [fn, k] of [[RD_U8, 0x30], [RD_U8, 0x31], [RD_U8, 0x32], [RD_U8, 0x33], [RD_U8, 0x34], [RD_U32, 0x38], [RD_U32, 0x3c], [RD_U8, 0x40]]) {
      at(R, sp, fn, s, u32(t + k));
    }
    void tab;
    return 1;
  });
  // 00425a70 (0x44-byte entry constructor; person): the two 0x10-byte
  // parts +8 and +0x18 set to their start values (u16 0x1388, the rest 0),
  // +0 = the person, byte +4 = 0xff, u16 +6 = -1, +0x28 = -1, byte +0x2c
  // = 0, bytes +0x30..+0x33 = 0. With no person: byte +0x34 = 0, +0x38 =
  // 0, +0x3c = 1000000, byte +0x40 = 0. Returns this. With a person the
  // original derives +8 / +0x18 (x87), +0x34, +0x3c and +0x40 from it:
  // not ported (save 222 only builds empty entries, through 00611ac0).
  def(0x00425a70, 1, 'u32', (R, t, person) => {
    const m = R.m;
    t = u32(t); person = u32(person);
    for (const base of [8, 0x18]) {
      m.w16(u32(t + base), 0x1388);
      for (const k of [2, 4, 6, 8, 0xa]) m.w16(u32(t + base + k), 0);
      for (const k of [0xc, 0xd, 0xe, 0xf]) m.w8(u32(t + base + k), 0);
    }
    m.w32(u32(t + 0x28), 0xffffffff);
    m.w8(u32(t + 0x2c), 0);
    m.w32(t, person);
    m.w8(u32(t + 4), 0xff);
    m.w16(u32(t + 6), 0xffff);
    if (person) throw new Error('0x00425a70 not ported (the path with a person)');
    m.w32(u32(t + 0x28), 0xffffffff);
    m.w8(u32(t + 0x2c), 0);
    for (const k of [0x33, 0x32, 0x31, 0x30]) m.w8(u32(t + k), 0);
    m.w8(u32(t + 0x34), 0);
    m.w32(u32(t + 0x38), 0);
    m.w32(u32(t + 0x3c), 0xf4240);
    m.w8(u32(t + 0x40), 0);
    return t;
  });
  // 00611ac0 (no ledger row: the element constructor of 006126b0's array,
  // through 00a400ac): 00425a70 (no person), entered at E-8.
  def(0x00611ac0, 0, 'u32', (R, t) => u32(at(R, u32(R.sp - 8), 0x00425a70, u32(t), 0)));
  // 00611a60: +0x10 / +0x14 = the tables at 00d54efc / 00d54edc; with the
  // second, +0x18 / +0x1c = the registry entries (009824d0, entered at
  // E-0xc) of bytes 00d0d312 / 00d0d309, and with both +8 = 0.
  def(0x00611a60, 0, null, (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(t + 0x10), m.u32(0x00d54efc));
    const x = m.u32(0x00d54edc);
    m.w32(u32(t + 0x14), x);
    if (!x) return null;
    const a = u32(at(R, u32(E - 0xc), REGISTRY, null, m.u8(0x00d0d312)));
    m.w32(u32(t + 0x18), a);
    if (!a) return null;
    const b = u32(at(R, u32(E - 0xc), REGISTRY, null, m.u8(0x00d0d309)));
    m.w32(u32(t + 0x1c), b);
    if (!b) return null;
    m.w32(u32(t + 8), 0);
    return null;
  });
  // 00410060 (list holder; stream): a u32 count into S+0xc (the read's
  // result not looked at); count objects of 0x20 bytes (0040e6b0) read by
  // 0040fed0 and added to the list [this] (vf +4). A failed new or read:
  // false. True.
  def(0x00410060, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20);
    t = u32(t); s = u32(s);
    const CNT = u32(S + 0xc);
    at(R, u32(S - 8), RD_U32, s, CNT);
    for (let i = 0; i < i32(m.u32(CNT)); i++) {
      const p = newAt(R, u32(S - 8), 0x20);
      m.w32(u32(S + 0x10), p);
      const o = p ? u32(at(R, u32(S - 4), 0x0040e6b0, p)) : 0;
      if (!o) return 0;
      if (!(at(R, u32(S - 8), 0x0040fed0, o, s) & 0xff)) return 0;
      vat(R, u32(S - 8), m.u32(t), 4, o);
    }
    return 1;
  });
  // 006126b0 (folder): 00611a60 when +0x14 is not set; the member at
  // 00bf4304 (version 1; the name set first). Cannot open: the stream
  // closed again, false. Else a u32 count into +0xc (failed: the stream
  // destroyed, false); with a count, an array of count 0x44-byte entries
  // after a count dword (operator new; 00a400ac with 00611ac0, the
  // destructor 009c58d0) at +8, each read by 004235a0 (stream, +0x14); the
  // list +0x20 read by 00410060. Any failure: destroyed, false. Destroyed;
  // true.
  def(0x006126b0, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x498);
    t = u32(t); folder = u32(folder);
    const FS = u32(S + 0x50), NAME = u32(S + 0x14);
    const sp4 = u32(S - 4), sp8 = u32(S - 8);
    at(R, sp4, FS_CTOR, FS);
    if (!m.u32(u32(t + 0x14))) at(R, sp4, 0x00611a60, t);
    const ok = openMember(R, S, FS, NAME, folder, 0x00bf4304, 1, true);
    m.w32(NAME, VT_FILE_TYPE0);
    if (!ok) { closeAgain(R, sp4, FS); return 0; }
    const fail = () => { at(R, sp4, FS_DTOR, FS); return 0; };
    if (!(at(R, sp8, RD_U32, FS, u32(t + 0xc)) & 0xff)) return fail();
    const n = m.u32(u32(t + 0xc));
    if (n) {
      const p = newAt(R, sp8, u32(n * 0x44 + 4));
      m.w32(u32(S + 0x10), p);
      let arr = 0;
      if (p) {
        m.w32(p, n);
        arr = u32(p + 4);
        at(R, u32(S - 0x18), 0x00a400ac, null, arr, 0x44, n, 0x00611ac0, 0x009c58d0);
      }
      m.w32(u32(t + 8), arr);
      for (let i = 0; i < i32(m.u32(u32(t + 0xc))); i++) {
        if (!(at(R, u32(S - 0xc), 0x004235a0, u32(m.u32(u32(t + 8)) + 0x44 * i), FS, m.u32(u32(t + 0x14))) & 0xff)) return fail();
      }
    }
    if (!(at(R, sp8, 0x00410060, u32(t + 0x20), FS) & 0xff)) return fail();
    at(R, sp4, FS_DTOR, FS);
    return 1;
  });

  // -- the official manager (00653810) ------------------------------------------------------
  // Appends to arrays with u32 count +8 and capacity +0xc whose block +4 is
  // resized by 00401050 (on the realloc heap 00eecc70, entered at E-0x10)
  // when full, the capacity growing by `grow`; `pair`: 8-byte elements (the
  // two stack arguments), else 4-byte ones. Returns the new count - 1.
  //   0078a000: grow 1; 00652c30 (vf +4 of the official's pair list):
  //   grow 1, pairs.
  function reallocAppend(addr, grow, pair) {
    def(addr, pair ? 2 : 1, 'u32', (R, a) => {
      const m = R.m, E = R.sp;
      a = u32(a);
      const sh = pair ? 3 : 2;
      const c = m.u32(u32(a + 0xc));
      if (m.u32(u32(a + 8)) === c) {
        const k = u32(c + grow);
        m.w32(u32(a + 0xc), k);
        m.w32(u32(a + 4), u32(at(R, u32(E - 0x10), 0x00401050, 0x00eecc70, m.u32(u32(a + 4)), u32(k << sh))));
      }
      const n = m.u32(u32(a + 8)), d = m.u32(u32(a + 4));
      m.w32(u32(d + (n << sh)), m.u32(u32(E + 4)));
      if (pair) m.w32(u32(d + (n << sh) + 4), m.u32(u32(E + 8)));
      m.w32(u32(a + 8), u32(n + 1));
      return n;
    });
  }
  reallocAppend(0x0078a000, 1, false);
  reallocAppend(0x00652c30, 1, true);
  // 00651d90 / 00651df0 (pointer arrays, u32 count; index): the slot's
  // address; out of range an error line and the address of a static
  // spare slot (00d51b9c / 00d51ba0).
  for (const [addr, spare] of [[0x00651d90, 0x00d51b9c], [0x00651df0, 0x00d51ba0]]) {
    def(addr, 1, 'u32', (R, a, i) => {
      const m = R.m;
      i = i32(i);
      if (i >= 0 && i < i32(m.u32(u32(a + 8)))) return u32(m.u32(u32(a + 4)) + 4 * i);
      at(R, u32(R.sp - 0x10), LOG_ERROR, 0, 1, 0x00ab6298, 0);
      return spare;
    });
  }
  // 007220d0: __RTDynamicCast of the object to the class at 00d1f948 (from
  // the one at 00d0b6d4), entered at E-0x18.
  def(0x007220d0, 0, 'u32', (R, o) => u32(at(R, u32(R.sp - 0x18), 0x00a40114, null, u32(o), 0, 0x00d0b6d4, 0x00d1f948, 0)));
  // 007265e0: the u32 at this - 0x94.
  def(0x007265e0, 0, 'u32', (R, t) => R.m.u32(u32(t - 0x94)));
  // 00798260 (OFFICIAL vf +0x24 thunk): this moved back by its own offset
  // (this - [this-4] - 0x18), then a tail jump to 007265e0.
  def(0x00798260, 0, 'u32', (R, t) => R.call(0x007265e0, u32(t - R.m.u32(u32(t - 4)) - 0x18)));
  // 00797fe0: the u16 at +0xb8 (ax; the rest of eax is the caller's).
  def(0x00797fe0, 0, 'u16', (R, t) => R.m.u16(u32(t + 0xb8)));
  // 00797ff0: the nation of index +0xc4 (00404230 on the table at 00d54ee0,
  // entered at E-8), or 0 for -1.
  def(0x00797ff0, 0, 'u32', (R, t) => {
    const v = R.m.u32(u32(t + 0xc4));
    if (v === 0xffffffff) return 0;
    return u32(at(R, u32(R.sp - 8), 0x00404230, R.m.u32(0x00d54ee0), v));
  });
  // 0072adf0 (COMP vf +0x98): true when the competition's id (vf +8,
  // asked again for each) is one of seven listed ids.
  def(0x0072adf0, 0, 'u8', (R, t) => {
    const sp = u32(R.sp - 8);
    for (const id of [0x1bf79, 0x1a7f2, 0x1bf7a, 0x1c178, 0x14, 0x19867, 0x13dbb8]) {
      if (u32(vat(R, sp, u32(t), 8)) === id) return 1;
    }
    return 0;
  });
  // 007bb690 (ACTUAL_COMP vf +0x30): 1 when +0x4c is set and byte +0x8d is
  // 0, 1 or 0xe; else 0.
  def(0x007bb690, 0, 'u32', (R, t) => {
    const m = R.m;
    if (!m.u32(u32(t + 0x4c))) return 0;
    const b = m.u8(u32(t + 0x8d));
    return b === 0 || b === 1 || b === 0xe ? 1 : 0;
  });
  // the item i of a table with a front part (+0xc, count +0x14) and the
  // rest ([+0], count +8), each through its vf +0x24 (entered at sp);
  // -1 or past both: 0
  function tableItem(R, sp, tab, i) {
    const m = R.m;
    i = i32(i);
    if (i === -1) return 0;
    if (i < i32(m.u32(u32(tab + 0x14)))) return u32(vat(R, sp, u32(tab + 0xc), 0x24, i));
    const c = m.u32(tab);
    if (i < i32(m.u32(u32(c + 8)))) return u32(vat(R, sp, c, 0x24, i));
    return 0;
  }
  // the virtual-base subobject of an official (this + 4 + [[this+4]+4])
  const vbase = (m, o) => u32(o + 4 + m.u32(u32(m.u32(u32(o + 4)) + 4)));
  // 00651af0 (qsort comparator of 8-byte entries, cdecl; no ledger row):
  // by the u16 +0x60 of the objects at +4 (b's minus a's, i16), then
  // their u32 +8 (b's minus a's).
  def(0x00651af0, 2, 'u32', (R, _, pa, pb) => {
    const m = R.m;
    const b = m.u32(u32(pb + 4)), a = m.u32(u32(pa + 4));
    const cb = m.u16(u32(b + 0x60)), ca = m.u16(u32(a + 0x60));
    if (ca !== cb) return u32(i16(cb) - i16(ca));
    return u32(m.u32(u32(b + 8)) - m.u32(u32(a + 8)));
  });
  // 00651a80 (qsort comparator of official pointers, cdecl; no ledger row):
  // a null sorts after a non-null (a null a: b != 0; a null b: -1); else by
  // 00797fe0 of each (b's minus a's, i16), then the u32 +8 of their
  // virtual-base subobjects (b's minus a's).
  def(0x00651a80, 2, 'u32', (R, _, pa, pb) => {
    const m = R.m, E = R.sp;
    const a = m.u32(u32(pa)), b = m.u32(u32(pb));
    if (!a) return b ? 1 : 0;
    if (!b) return 0xffffffff;
    const sp = u32(E - 0x10);
    const esi = m.u32(a), edi = m.u32(b);
    const x = at(R, sp, 0x00797fe0, esi) & 0xffff;
    const y = at(R, sp, 0x00797fe0, edi) & 0xffff;
    if (x !== y) return u32(i16(y) - i16(x));
    return u32(m.u32(u32(vbase(m, edi) + 8)) - m.u32(u32(vbase(m, esi) + 8)));
  });
  // 006519c0 (qsort comparator of official pointers, cdecl; no ledger
  // row): nulls as 00651a80; else the body at 006519e0 (entered by falling
  // through, with ecx / eax = the two pointers: no per-call trace).
  // 006519e0: the nations of both (00797ff0): one missing sorts it after
  // (a's missing: 1, b's: -1; both: go on); both there: by their u16
  // +0x60, a's <= b's giving 1, else -1; equal: by 00797fe0 (b's minus
  // a's, i16; a's value kept in pa's stack slot E+4), then the u32 +8 of
  // the virtual-base subobjects (b's minus a's).
  function cmpBody(R, E, a, b) {
    const m = R.m, sp = u32(E - 0x14);
    const esi = m.u32(a), edi = m.u32(b);
    const n1 = u32(at(R, sp, 0x00797ff0, esi));
    const n2 = u32(at(R, sp, 0x00797ff0, edi));
    const y1 = at(R, sp, 0x00797fe0, esi) & 0xffff;
    m.w16(u32(E + 4), y1);
    const y2 = at(R, sp, 0x00797fe0, edi) & 0xffff;
    if (n1 === 0) { if (n2 !== 0) return 1; } else {
      if (n2 === 0) return 0xffffffff;
      const p = m.u16(u32(n1 + 0x60)), q = m.u16(u32(n2 + 0x60));
      if (p !== q) return i16(p) <= i16(q) ? 1 : 0xffffffff;
    }
    if (y1 !== y2) return u32(i16(y2) - i16(y1));
    return u32(m.u32(u32(vbase(m, edi) + 8)) - m.u32(u32(vbase(m, esi) + 8)));
  }
  def(0x006519c0, 2, 'u32', (R, _, pa, pb) => {
    const m = R.m;
    const a = m.u32(u32(pa)), b = m.u32(u32(pb));
    if (!a) return b ? 1 : 0;
    if (!b) return 0xffffffff;
    return cmpBody(R, R.sp, a, b);
  });
  def(0x006519e0, 0, 'u32', () => { throw new Error('006519e0 is entered only by falling through from 006519c0'); }, { noTrace: true });
  // 006532f0 (0x30-byte official-group constructor): two empty lists at
  // +0x10 (vftable 00bfb9f4) and +0x20 (00bfba20), +0 / +8 / +0xc = 0, u16
  // +4 / +6 = 0; both lists reset (vf +0x18 (1, 1), entered at S-0xc).
  // Returns this.
  def(0x006532f0, 0, 'u32', (R, t) => {
    const m = R.m, S = u32(R.sp - 0x18);
    t = u32(t);
    m.w32(u32(S + 8), t);
    for (const [k, vt] of [[0x10, 0x00bfb9f4], [0x20, 0x00bfba20]]) {
      m.w32(u32(t + k + 4), 0); m.w32(u32(t + k + 8), 0); m.w32(u32(t + k), vt); m.w32(u32(t + k + 0xc), 0);
    }
    m.w32(t, 0); m.w16(u32(t + 4), 0); m.w16(u32(t + 6), 0); m.w32(u32(t + 8), 0); m.w32(u32(t + 0xc), 0);
    vat(R, u32(S - 0xc), u32(t + 0x10), 0x18, 1, 1);
    vat(R, u32(S - 0xc), u32(t + 0x20), 0x18, 1, 1);
    return t;
  });
  // 00652a20: per competition of the table at 00d54ee0 (tableItem) that
  // passes vf +0x1c (1), not vf +0x68 and vf +0x30, and has a nation (+0x4c):
  // 10 + half (toward zero) of the i16 +0x20 of vf +0x114's object (0
  // without one) added to the u16 +4 of the nation's group (vf +0x20 of
  // the list +0x20 at the nation's index [+0x4c]+8), and the pair (the
  // dword local S+0x18, whose upper half is whatever the stack held, and
  // the competition) appended to that group's list +0x10. Then each group
  // with more than one pair has them sorted (qsort, 8 bytes, 00651af0).
  // True.
  def(0x00652a20, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20), S2 = u32(S - 4);
    t = u32(t);
    let tab = m.u32(0x00d54ee0);
    const n = m.u32(u32(m.u32(tab) + 8));
    m.w32(u32(S + 0x14), t);
    m.w16(u32(S + 0x18), 0);
    m.w32(u32(S + 0x1c), 0);
    m.w32(u32(S + 0x10), n);
    m.w32(u32(S + 0xc), 0);
    for (let i = 0; i < i32(n); i++, m.w32(u32(S + 0xc), i)) {
      if (i > 0) tab = m.u32(0x00d54ee0);
      const c = tableItem(R, u32(S2 - 8), tab, i);
      if (!c) continue;
      if (!(vat(R, u32(S2 - 8), c, 0x1c, 1) & 0xff)) continue;
      if (vat(R, u32(S2 - 4), c, 0x68) & 0xff) continue;
      if (!(vat(R, u32(S2 - 4), c, 0x30) & 0xff)) continue;
      const nat = m.u32(u32(c + 0x4c));
      if (!nat) continue;
      const k = m.u32(u32(nat + 8));
      let ax = 0;
      if (u32(vat(R, u32(S2 - 4), c, 0x114))) ax = i16(m.u16(u32(u32(vat(R, u32(S2 - 4), c, 0x114)) + 0x20)));
      const si = (((ax - (ax < 0 ? -1 : 0)) >> 1) + 0xa) | 0;
      m.w16(u32(S + 0x18), si);
      const g = m.u32(u32(vat(R, u32(S2 - 8), u32(t + 0x20), 0x20, k)));
      m.w16(u32(g + 4), m.u16(u32(g + 4)) + si);
      const g2 = m.u32(u32(vat(R, u32(S2 - 8), u32(t + 0x20), 0x20, k)));
      vat(R, u32(S2 - 0xc), u32(g2 + 0x10), 4, m.u32(u32(S + 0x18)), c);
    }
    for (let b = 0; b < i32(m.u32(u32(t + 0x28))); b++) {
      const g = m.u32(u32(vat(R, u32(S - 8), u32(t + 0x20), 0x20, b)));
      if (i32(m.u32(u32(g + 0x18))) <= 1) continue;
      const g2 = m.u32(u32(vat(R, u32(S - 8), u32(t + 0x20), 0x20, b)));
      const d = m.u32(u32(g2 + 0x14)), c = m.u32(u32(g2 + 0x18));
      if (d && i32(c) >= 2) at(R, u32(S - 0x14), 0x00a4010e, null, d, c, 8, 0x00651af0);
    }
    return 1;
  }, { keepDead: true });
  // 00652130 (OFFICIAL_MANAGER::update_nation_officials): each group's
  // list +0x20 reset (vf +0x18 (1, 1)) when it has entries; then each
  // entry of the list +0x10 (an official pointer at its +0, the entry
  // itself) is added (vf +4) to the list +0x20 of the group of the
  // official's nation (the virtual base's vf +0x60, its +8). A missing
  // official or nation: an error line (level 0), false. True.
  def(0x00652130, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18);
    t = u32(t);
    m.w32(u32(S + 0x10), t);
    const G = u32(t + 0x20), L = u32(t + 0x10);
    const nb = i32(m.u32(u32(t + 0x28)));
    for (let i = 0; i < nb; i++) {
      const g = m.u32(u32(vat(R, u32(S - 8), G, 0x20, i)));
      if (!m.u32(u32(g + 0x28))) continue;
      const g2 = m.u32(u32(vat(R, u32(S - 8), G, 0x20, i)));
      vat(R, u32(S - 0xc), u32(g2 + 0x20), 0x18, 1, 1);
    }
    const n = m.u32(u32(t + 0x18));
    m.w32(u32(S + 0x14), n);
    for (let i = 0; i < i32(n); i++) {
      const off = m.u32(m.u32(u32(vat(R, u32(S - 8), L, 0x20, i))));
      const e = m.u32(u32(vat(R, u32(S - 8), L, 0x20, i)));
      if (!off || !u32(vat(R, u32(S - 4), vbase(m, off), 0x60))) {
        at(R, u32(S - 0x10), LOG_ERROR, 0, 0, 0x00bfb918, 0);
        return 0;
      }
      const nat = m.u32(u32(u32(vat(R, u32(S - 4), vbase(m, off), 0x60)) + 8));
      const g = m.u32(u32(vat(R, u32(S - 8), u32(m.u32(u32(S + 0x10)) + 0x20), 0x20, nat)));
      vat(R, u32(S - 8), u32(g + 0x20), 4, e);
    }
    return 1;
  });
  // 00652220: per group with a nation object (its [+0] with +0x88 set):
  // the shortfall of u16 +6 against u16 +4 (when below), at least 3 when
  // +6 is below 3; that many new officials (00651760 on the nation, each
  // in a new 8-byte entry) added to the group's list +0x20 and this's
  // list +0x10, +6 raised for each. True.
  def(0x00652220, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c);
    t = u32(t);
    const n = m.u32(u32(t + 0x28));
    m.w32(u32(E - 4), n);
    m.w32(u32(E - 8), 0);
    for (let i = 0; i < i32(n); i++) {
      m.w32(u32(E - 8), i);
      const g = m.u32(u32(vat(R, u32(S - 8), u32(t + 0x20), 0x20, i)));
      if (!g) continue;
      const nat = m.u32(g);
      if (!nat || !m.u32(u32(nat + 0x88))) continue;
      const cx = m.u16(u32(g + 6)), ax = m.u16(u32(g + 4));
      let si = 0;
      if (i16(cx) < i16(ax)) si = u32(ax - cx);
      if (i16(cx) < 3) si = 3;
      else if (i16(si) <= 0) continue;
      m.w32(u32(S + 0x10), si & 0xffff);
      do {
        const q = newAt(R, u32(S - 8), 8);
        if (q) {
          m.w32(q, 0); m.w8(u32(q + 4), 0); m.w8(u32(q + 5), 0);
          const o = u32(at(R, u32(S - 8), 0x00651760, t, nat));
          m.w32(q, o);
          if (o) {
            vat(R, u32(S - 8), u32(g + 0x20), 4, q);
            vat(R, u32(S - 8), u32(t + 0x10), 4, q);
            m.w16(u32(g + 6), m.u16(u32(g + 6)) + 1);
          }
        }
        m.w32(u32(S + 0x10), u32(m.u32(u32(S + 0x10)) - 1));
      } while (m.u32(u32(S + 0x10)) !== 0);
    }
    return 1;
  });
  // 00652310: each group's list +0x20 with 2 or more officials sorted
  // (qsort, 4 bytes, 006519c0).
  def(0x00652310, 0, null, (R, t) => {
    const m = R.m, S = u32(R.sp - 0xc);
    t = u32(t);
    const n = i32(m.u32(u32(t + 0x28)));
    for (let i = 0; i < n; i++) {
      const g = m.u32(u32(vat(R, u32(S - 8), u32(t + 0x20), 0x20, i)));
      const d = m.u32(u32(g + 0x24));
      if (!d) continue;
      const c = m.u32(u32(g + 0x28));
      if (i32(c) >= 2) at(R, u32(S - 0x14), 0x00a4010e, null, d, c, 4, 0x006519c0);
    }
    return null;
  });
  // 006523b0: six lists (+0x34, +0x54, +0x64, +0x74, +0x84, +0x44) given
  // room for 50 (00401050, capacity 0x32) unless they hold more; then each
  // entry of the list +0x10 whose official has a nation object with a
  // kind (its +0x88's vf +8) of 1..6 is added to that kind's list
  // (1: +0x44, 2: +0x54, 3: +0x34, 4: +0x64, 5: +0x84, 6: +0x74) while it
  // holds fewer than 50, and gets byte +5 = 1. eax: the entry count (0 when
  // there are none).
  def(0x006523b0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S1 = u32(E - 0x10);
    t = u32(t);
    for (const k of [0x34, 0x54, 0x64, 0x74, 0x84, 0x44]) {
      if (i32(m.u32(u32(t + k + 8))) > 0x32) continue;
      m.w32(u32(t + k + 0xc), 0x32);
      m.w32(u32(t + k + 4), u32(at(R, u32(S1 - 0xc), 0x00401050, 0x00eecc70, m.u32(u32(t + k + 4)), 0xc8)));
    }
    const n = m.u32(u32(t + 0x18));
    m.w32(u32(E - 4), n);
    m.w32(u32(E - 8), 0);
    const S = u32(E - 0x18);
    const KIND = [0x44, 0x54, 0x34, 0x64, 0x84, 0x74];
    for (let i = 0; i < i32(n); i++) {
      m.w32(u32(E - 8), i);
      const e = m.u32(u32(vat(R, u32(S - 8), u32(t + 0x10), 0x20, i)));
      if (!e) continue;
      const off = m.u32(e);
      if (!off) continue;
      const vb = vbase(m, off);
      if (!u32(vat(R, u32(S - 4), vb, 0x60))) continue;
      if (!m.u32(u32(u32(vat(R, u32(S - 4), vb, 0x60)) + 0x88))) continue;
      const c = m.u32(u32(u32(vat(R, u32(S - 4), vb, 0x60)) + 0x88));
      const kind = u32(vat(R, u32(S - 4), c, 8));
      if (u32(kind - 1) > 5) continue;
      const L = u32(t + KIND[kind - 1]);
      if (i32(m.u32(u32(L + 8))) >= 0x32) continue;
      vat(R, u32(S - 8), L, 4, e);
      m.w8(u32(e + 5), 1);
    }
    return i32(n) > 0 ? n : 0;
  });
  // 006535e0 (no arguments): the list +0x20 sized for the nations (the
  // table at 00d54ef4: none: reset, vf +0x18 (1, 1); else capacity and
  // block (00401050) when it holds fewer), and one group (006532f0) per
  // nation holding it at +0, stored at the nation's index (vf +8); a
  // failed new ends here. Then per person of the table at 00d54efc that
  // passes vf +0x150, has no club (vf +0x60) or one whose +0x88 is set,
  // and is an official (007220d0) without byte +0xc3: a new 8-byte entry
  // (+0 the official) added to the list +0x10 (a failed new ends here) and
  // the u16 +6 of the group of the club's nation raised. Then 00652a20,
  // 00652130, 00652220, the list +0x10 sorted (qsort, 00651a80) when it
  // holds 2 or more, 00652310 and 006523b0, whose eax it returns (a failed
  // new: 0 here, not checked against the original: save 222 never fails
  // one).
  def(0x006535e0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x24);
    t = u32(t);
    const G = u32(t + 0x20);
    m.w32(u32(S + 0x10), t);
    const nn = m.u32(u32(m.u32(m.u32(0x00d54ef4)) + 8));
    if (!(i32(m.u32(u32(t + 0x28))) > i32(nn))) {
      if (nn === 0) vat(R, u32(S - 0xc), G, 0x18, 1, 1);
      else {
        m.w32(u32(G + 0xc), nn);
        m.w32(u32(G + 4), u32(at(R, u32(S - 0xc), 0x00401050, 0x00eecc70, m.u32(u32(G + 4)), u32(nn * 4))));
      }
    }
    for (let i = 0; i < i32(nn); i++) {
      const p = newAt(R, u32(S - 8), 0x30);
      m.w32(u32(S + 0x14), p);
      const g = p ? u32(at(R, u32(S - 4), 0x006532f0, p)) : 0;
      if (!g) return 0;
      const nat = tableItem(R, u32(S - 8), m.u32(0x00d54ef4), i);
      m.w32(g, nat);
      vat(R, u32(S - 0xc), G, 8, g, m.u32(u32(nat + 8)));
    }
    const np = m.u32(u32(m.u32(m.u32(0x00d54efc)) + 8));
    m.w32(u32(S + 0x14), np);
    for (let i = 0; i < i32(np); i++) {
      const o = tableItem(R, u32(S - 8), m.u32(0x00d54efc), i);
      if (!o) continue;
      if (!(vat(R, u32(S - 4), o, 0x150) & 0xff)) continue;
      const club = u32(vat(R, u32(S - 4), o, 0x60));
      if (club && !m.u32(u32(u32(vat(R, u32(S - 4), o, 0x60)) + 0x88))) continue;
      const off = u32(at(R, u32(S - 4), 0x007220d0, o));
      if (!off || m.u8(u32(off + 0xc3))) continue;
      const q = newAt(R, u32(S - 8), 8);
      if (!q) return 0;
      m.w32(q, 0); m.w8(u32(q + 4), 0); m.w8(u32(q + 5), 0);
      m.w32(q, off);
      vat(R, u32(S - 8), u32(t + 0x10), 4, q);
      // the append (0073a7f0 on save 222; 0078a000 alike) saves this
      // function's esi, the official, at its entry - 4 = S-0xc; 00652a20
      // later reads the upper half of that dword as left (its pair's first
      // dword), so the residue is kept
      const ap = m.u32(u32(m.u32(u32(t + 0x10)) + 4));
      if (ap === 0x0073a7f0 || ap === 0x0078a000) m.w32(u32(S - 0xc), off);
      const g = m.u32(u32(vat(R, u32(S - 8), G, 0x20, m.u32(u32(club + 8)))));
      m.w16(u32(g + 6), m.u16(u32(g + 6)) + 1);
    }
    at(R, u32(S - 4), 0x00652a20, t);
    at(R, u32(S - 4), 0x00652130, t);
    at(R, u32(S - 4), 0x00652220, t);
    const d = m.u32(u32(t + 0x14)), c = m.u32(u32(t + 0x18));
    if (d && i32(c) >= 2) at(R, u32(S - 0x14), 0x00a4010e, null, d, c, 4, 0x00651a80);
    at(R, u32(S - 4), 0x00652310, t);
    return u32(at(R, u32(S - 4), 0x006523b0, t));
  }, { keepDead: true });
  // 00723160 (a vf thunk; no ledger row): this moved back by [this-4],
  // then a tail jump to 007ed390, which sets al = 1 (the rest of eax is the
  // caller's).
  def(0x00723160, 0, 'u8', () => 1);
  // 008ba380 (no ledger row): the u32 at +0x84.
  def(0x008ba380, 0, 'u32', (R, t) => R.m.u32(u32(t + 0x84)));
  // 00653810 (the official manager's load step; folder, not used):
  // 006535e0, true.
  def(0x00653810, 1, 'u8', (R, t) => {
    at(R, u32(R.sp - 4), 0x006535e0, u32(t));
    return 1;
  }, { keepDead: true });

  const api = { PORTS: P, SPEC };
  if (node && module.exports) module.exports = api;
  else root.CMGameDbMgrs2 = api;
})(this);
