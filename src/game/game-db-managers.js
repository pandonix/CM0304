// W1-L: the big manager loads the load-game function 0043bb30 runs after
// the rule groups (transfers 006d5600, team container records 006b4980,
// tactics 006a88d0, awards 005d5550, person records 006578a0), ported from
// cm0304.exe 4.1.5. Compared with the original step by step on save 222:
// each manager load is called once, so its in/out records in the
// call-level trace of the step (tools/game-oracle/w1l_trace.py) are the
// whole step, compared with every live block (src/test/game-dbl.test.js).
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

  const u32 = v => v >>> 0;

  const P = {};
  const SPEC = {};
  // def(addr, stack args, return width, fn): SPEC feeds the trace checks
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  const DB = 0x00d54ec8;                 // the database object
  const PEOPLE = 0x00d54efc;             // the people table
  const VT_FILE_TYPE0 = 0x00ab534c, VT_FILE_TYPE = 0x00ab60ac, TYPE_DAT = 0x00adda74;
  const VT_FILE_STREAM = 0x00ab5384, VT_DATE0 = 0x00ab53bc, VT_DATE = 0x00add61c;
  const NEW = 0x009740c0, FREE = 0x009740b0;
  const RD_U8 = 0x009741a0, RD_U16 = 0x009741b0, RD_U32 = 0x00974210;
  const W8 = 0x00974400, W16 = 0x00974410, W32 = 0x00974440;
  const FS_CTOR = 0x00401110, FS_DTOR = 0x00401170, FS_CLOSE = 0x00975390, FS_OPEN = 0x009750a0;
  const FS_POS = 0x00975490;
  const LOG_ERROR = 0x00981500, SET_NAME = 0x00981770, FT_INIT = 0x00401090;
  const TEXT_FREE = 0x0097f700, FOLDER_OF = 0x009800e0, MEMBER_REMOVE = 0x00980720;
  const DATE_SET = 0x009957d0;
  const REF_PERSON = 0x00741360, REF_DB = 0x0073bf10, REF_INDEX = 0x00419130;

  // The manager loads open their member of the save the same way (as
  // leg J3's part loads, game-rules-comps.js): with S the esp after the
  // prologue, 0, the wanted version and the mode are pushed (S-4..S-0xc),
  // a FILE_TYPE is built in the next 0x10 bytes (S-0x1c, by value), its
  // type set (00401090, entered at S-0x24), the file name set (00981770 on
  // NAME, entered at S-0x24), and 009750a0 is entered at S-0x28 with the
  // folder and NAME pushed over the two slots below the FILE_TYPE.
  // Returns the open's al.
  function openMember(R, S, FS, NAME, folder, name, type, ver, mode) {
    ver = ver || 0;
    mode = mode || 3;
    const m = R.m;
    m.w32(u32(S - 4), 0); m.w32(u32(S - 8), ver); m.w32(u32(S - 0xc), mode);
    const ft = u32(S - 0x1c);
    m.w32(ft, VT_FILE_TYPE0);
    m.w32(ft, VT_FILE_TYPE);
    at(R, u32(S - 0x24), FT_INIT, ft, type || TYPE_DAT);
    at(R, u32(S - 0x24), SET_NAME, NAME, name);
    m.w32(u32(S - 0x24), folder); m.w32(u32(S - 0x20), NAME);
    const sp = R.sp;
    R.sp = u32(S - 0x28);
    try { return R.call(FS_OPEN, FS, folder, NAME, ft, mode, ver, 0) & 0xff; } finally { R.sp = sp; }
  }
  // the stream's vftable set back to FILE_STREAM's, then closed
  function closeAgain(R, sp, FS) {
    R.m.w32(FS, VT_FILE_STREAM);
    at(R, sp, FS_CLOSE, FS);
  }
  // operator new (009740c0) entered at sp, and what its frame leaves below
  // sp, which later code can read back as stack residue (the transfer
  // offers' 0xc-byte values take three of their bytes from there): the
  // caller's esi and edi it saves (sp-4, sp-8; written when the caller
  // passes them), the size it pushes (sp-0xc) and the return address of
  // its malloc call (sp-0x10).
  function newAt(R, sp, n, regs) {
    const p = u32(at(R, sp, NEW, 0, n));
    const m = R.m;
    if (regs && regs.esi !== undefined) m.w32(u32(sp - 4), regs.esi);
    if (regs && regs.edi !== undefined) m.w32(u32(sp - 8), regs.edi);
    m.w32(u32(sp - 0xc), n);
    m.w32(u32(sp - 0x10), 0x009740d3);
    return p;
  }
  // a record of the people table by index (vf +0x24 of the array at +0xc
  // below its +0x14, else of the array at *+0 below its count); past the
  // end 0. The index is not -1 here. Entered at sp.
  function personAt(R, sp, i) {
    const m = R.m;
    let c = m.u32(PEOPLE);
    if ((i | 0) < (m.u32(u32(c + 0x14)) | 0)) return u32(vat(R, sp, u32(c + 0xc), 0x24, i));
    c = m.u32(c);
    if ((i | 0) < (m.u32(u32(c + 8)) | 0)) return u32(vat(R, sp, c, 0x24, i));
    return 0;
  }
  // a date (vftable 00add61c, u16 +4 = 0, u16 +6 = 1900, u8 +8 = 0) built
  // in place at p
  function newDate(m, p) {
    m.w16(u32(p + 6), 0x76c);
    m.w16(u32(p + 4), 0);
    m.w32(p, VT_DATE);
    m.w8(u32(p + 8), 0);
  }
  // a by-value date local at L (vftable 00ab53bc, 0, 1900) copied into the
  // date at p (009957d0, entered at sp)
  function setDate(R, sp, p, L) {
    const m = R.m;
    m.w32(L, VT_DATE0);
    m.w16(u32(L + 4), 0);
    m.w16(u32(L + 6), 0x76c);
    at(R, sp, DATE_SET, p, L);
  }

  // -- PERSON_RECORD_MANAGER::load (006578a0) and the person history -------------
  // 00722010 (person): __RTDynamicCast to the class at 00d1f8c4 (from the
  // one at 00d0b6d4), cdecl, entered at E-0x18.
  def(0x00722010, 0, 'u32', (R, o) => u32(at(R, u32(R.sp - 0x18), 0x00a40114, null, u32(o), 0, 0x00d0b6d4, 0x00d1f8c4, 0)));
  // 004c4890 (destructor): the eight dates' vftables at +4, +0x24, +0x44,
  // +0x50, +0x60, +0x6c, +0x7c, +0x88 set back to the base one (00ab53bc).
  // eax is that vftable.
  def(0x004c4890, 0, 'u32', (R, t) => {
    for (const k of [0x88, 0x7c, 0x6c, 0x60, 0x50, 0x44, 0x24, 4]) R.m.w32(u32(t + k), VT_DATE0);
    return VT_DATE0;
  });
  // 00654960 PERSON_HISTORY constructor (0xf0 bytes): eight dates (+4,
  // +0x24, +0x44, +0x50, +0x60, +0x6c, +0x7c, +0x88) built in place, +0 =
  // 0, each date then set from a by-value date local (009957d0) with the
  // fields after it: +0x10 = -1, u16 +0x14 = -1, +0x18..+0x20 = 0 after the
  // first; the same at +0x30 / +0x34 / +0x38..+0x40 after the second; +0x5c,
  // +0x78 = 0; then the rest cleared (+0x94, six u16 +0x98..+0xa2, +0xa4,
  // +0xa8, three u16 +0xac..+0xb0, +0xb8..+0xc4, u8 +0xc8 / +0xc9,
  // +0xcc..+0xe4, u8 +0xe8 / +0xe9; the bytes between are not written).
  // Returns this.
  def(0x00654960, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x28);
    t = u32(t);
    for (const k of [4, 0x24, 0x44, 0x50, 0x60, 0x6c, 0x7c, 0x88]) newDate(m, u32(t + k));
    m.w32(t, 0);
    const L = u32(S + 0x14), sp = u32(S - 8);
    setDate(R, sp, u32(t + 4), L);
    m.w32(u32(t + 0x10), 0xffffffff); m.w16(u32(t + 0x14), 0xffff);
    m.w32(u32(t + 0x18), 0); m.w32(u32(t + 0x1c), 0); m.w32(u32(t + 0x20), 0);
    setDate(R, sp, u32(t + 0x24), L);
    m.w32(u32(t + 0x30), 0xffffffff); m.w16(u32(t + 0x34), 0xffff);
    m.w32(u32(t + 0x38), 0); m.w32(u32(t + 0x3c), 0); m.w32(u32(t + 0x40), 0);
    setDate(R, sp, u32(t + 0x44), L);
    setDate(R, sp, u32(t + 0x50), L);
    m.w32(u32(t + 0x5c), 0);
    setDate(R, sp, u32(t + 0x60), L);
    setDate(R, sp, u32(t + 0x6c), L);
    m.w32(u32(t + 0x78), 0);
    setDate(R, sp, u32(t + 0x7c), L);
    setDate(R, sp, u32(t + 0x88), L);
    m.w32(u32(t + 0x94), 0);
    for (let k = 0x98; k <= 0xa2; k += 2) m.w16(u32(t + k), 0);
    m.w32(u32(t + 0xa4), 0); m.w32(u32(t + 0xa8), 0);
    for (const k of [0xac, 0xae, 0xb0]) m.w16(u32(t + k), 0);
    for (const k of [0xb8, 0xbc, 0xc0, 0xc4]) m.w32(u32(t + k), 0);
    m.w8(u32(t + 0xc8), 0); m.w8(u32(t + 0xc9), 0);
    for (let k = 0xcc; k <= 0xe4; k += 4) m.w32(u32(t + k), 0);
    m.w8(u32(t + 0xe8), 0); m.w8(u32(t + 0xe9), 0);
    return t;
  });
  // 00654f30 (person part): its history at +0x2c, made when there is none
  // (0xf0 bytes, 00654960; operator new giving 0 leaves +0x2c 0).
  def(0x00654f30, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14);
    t = u32(t);
    const h = m.u32(u32(t + 0x2c));
    if (h !== 0) return h;
    const o = u32(newAt(R, u32(S - 8), 0xf0));
    m.w32(u32(S + 4), o);
    const r = o ? u32(at(R, u32(S - 4), 0x00654960, o)) : 0;
    m.w32(u32(t + 0x2c), r);
    return r;
  });
  // 00655960 PERSON_HISTORY read (stream, version): dates read by their vf
  // +0x10, references through the database (00741360 a person, 0073bf10
  // a club, 00419130 by index into 00d54ef4), plain fields by the stream's
  // readers, in the record's order; u8 +0xe8 / +0xe9 only from version 3.
  // The answers are not looked at. Returns 1.
  def(0x00655960, 2, 'u8', (R, t, s, ver) => {
    const m = R.m, E = R.sp, S = u32(E - 8);
    t = u32(t); s = u32(s);
    const sp2 = u32(S - 0xc), sp1 = u32(S - 8);
    const ref = (fn, k) => at(R, sp2, fn, DB, u32(t + k), s);
    const date = k => vat(R, sp1, u32(t + k), 0x10, s);
    const rd = (fn, k) => at(R, sp1, fn, s, u32(t + k));
    ref(REF_PERSON, 0);
    date(4);
    rd(RD_U32, 0x10); rd(RD_U16, 0x14);
    ref(REF_DB, 0x18); ref(REF_DB, 0x1c); ref(REF_PERSON, 0x20);
    date(0x24);
    rd(RD_U32, 0x30); rd(RD_U16, 0x34);
    ref(REF_DB, 0x38); ref(REF_DB, 0x3c); ref(REF_DB, 0x40);
    date(0x44); date(0x50);
    ref(REF_DB, 0x5c);
    date(0x60); date(0x6c);
    ref(REF_DB, 0x78);
    date(0x7c); date(0x88);
    ref(REF_PERSON, 0x94);
    for (let k = 0x98; k <= 0xa2; k += 2) rd(RD_U16, k);
    rd(RD_U32, 0xa4); rd(RD_U32, 0xa8);
    rd(RD_U16, 0xac); rd(RD_U16, 0xae); rd(RD_U16, 0xb0);
    rd(0x00974330, 0xb8); rd(0x00974330, 0xc0);
    rd(RD_U8, 0xc8); rd(RD_U8, 0xc9);
    rd(RD_U32, 0xcc); rd(RD_U32, 0xd0); rd(RD_U32, 0xd4);
    at(R, u32(S - 0x10), REF_INDEX, DB, u32(t + 0xd8), s, m.u32(0x00d54ef4));
    at(R, u32(S - 0x10), REF_INDEX, DB, u32(t + 0xdc), s, m.u32(0x00d54ef4));
    rd(RD_U32, 0xe0); rd(RD_U32, 0xe4);
    if ((ver & 0xffff) >= 3) { rd(RD_U8, 0xe8); rd(RD_U8, 0xe9); }
    return 1;
  });
  // 00654280 (constructor of the 0x34-byte record the size is measured
  // with): vftable 00bfbb54, a date at +4 built in place and set from a
  // by-value date local (009957d0), +0x14..+0x24 = 0, u8 +0x10 = -1,
  // +0x28..+0x30 = 0. Returns this.
  def(0x00654280, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20);
    t = u32(t);
    m.w32(t, 0x00bfbb54);
    newDate(m, u32(t + 4));
    setDate(R, u32(S - 8), u32(t + 4), u32(S + 0xc));
    for (const k of [0x14, 0x18, 0x1c, 0x20, 0x24]) m.w32(u32(t + k), 0);
    m.w8(u32(t + 0x10), 0xff);
    for (const k of [0x28, 0x2c, 0x30]) m.w32(u32(t + k), 0);
    return t;
  });
  // 0073bc20 (database; object, stream): a reference written as the
  // object's +8 (-1 for none) with 00974410 when the stream's byte +8 is
  // set; else the tail jump to 007387f0 (the text form, not reached on the
  // saves seen: unported).
  def(0x0073bc20, 2, 'u8', (R, db, o, s) => {
    const m = R.m, E = R.sp;
    o = u32(o); s = u32(s);
    if (m.u8(u32(s + 8)) === 0) return at(R, E, 0x007387f0, db, o, s);
    return at(R, u32(E - 8), W16, s, o ? m.u32(u32(o + 8)) : 0xffffffff);
  });
  // 00653ee0 (the record above written to a stream): the date (vf +0xc),
  // u8 +0x10, references +0x14 and +0x18 (007388a0 with 0, 0), +0x1c
  // (0072c4d0 with 0), +0x20 (00738360), +0x24 (0073bc20), then the three
  // u32 at +0x28..+0x30. False at the first failure, else true.
  def(0x00653ee0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 8);
    t = u32(t); s = u32(s);
    if ((vat(R, u32(S - 8), u32(t + 4), 0xc, s) & 0xff) === 0) return 0;
    if ((at(R, u32(S - 8), W8, s, m.u8(u32(t + 0x10))) & 0xff) === 0) return 0;
    if ((at(R, u32(S - 0x14), 0x007388a0, DB, m.u32(u32(t + 0x14)), s, 0, 0) & 0xff) === 0) return 0;
    if ((at(R, u32(S - 0x14), 0x007388a0, DB, m.u32(u32(t + 0x18)), s, 0, 0) & 0xff) === 0) return 0;
    if ((at(R, u32(S - 0x10), 0x0072c4d0, DB, m.u32(u32(t + 0x1c)), s, 0) & 0xff) === 0) return 0;
    if ((at(R, u32(S - 0xc), 0x00738360, DB, m.u32(u32(t + 0x20)), s) & 0xff) === 0) return 0;
    if ((at(R, u32(S - 0xc), 0x0073bc20, DB, m.u32(u32(t + 0x24)), s) & 0xff) === 0) return 0;
    for (let k = 0; k < 3; k++) {
      if ((at(R, u32(S - 0xc), W32, s, m.u32(u32(t + 0x28 + 4 * k))) & 0xff) === 0) return 0;
    }
    return 1;
  });
  // 006543f0 (no arguments): the size of a person record in a save, worked
  // out once and kept at 00d51c58 (0 until then). The record above
  // (00654280) is written to a member (named at 00bfbba4, file type
  // 00bfbb9c, version 1, mode 4) of the folder 009800e0 makes from
  // 00eee4e0; the size is the difference of the stream's positions
  // (00975490) around the write. The member is removed (00980720) with the
  // stream still open; the record's vftables are set back by hand, the
  // folder text freed, the stream destroyed. Cannot open: the same
  // clean-up, 0 (00d51c58 stays 0).
  def(0x006543f0, 0, 'u32', (R) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4e0);
    if (m.u32(0x00d51c58) !== 0) return m.u32(0x00d51c58);
    const FS = u32(S + 0x98), NAME = u32(S + 0x5c), FT2 = u32(S + 8), F = u32(S + 0x18), REC = u32(S + 0x28);
    at(R, u32(S - 4), FS_CTOR, FS);
    at(R, u32(S - 8), SET_NAME, NAME, 0x00bfbba4);
    m.w32(FT2, VT_FILE_TYPE);
    at(R, u32(S - 8), FT_INIT, FT2, 0x00bfbb9c);
    at(R, u32(S - 8), FOLDER_OF, F, 0x00eee4e0);
    at(R, u32(S - 4), 0x00654280, REC);
    m.w32(u32(S - 4), 0); m.w32(u32(S - 8), 1); m.w32(u32(S - 0xc), 4);
    const ft = u32(S - 0x1c);
    m.w32(ft, VT_FILE_TYPE0);
    m.w32(ft, VT_FILE_TYPE);
    m.w32(u32(ft + 4), m.u32(u32(S + 0xc)));
    m.w32(u32(ft + 8), m.u32(u32(S + 0x10)));
    m.w16(u32(ft + 0xc), m.u16(u32(S + 0x14)));
    m.w32(u32(S + 0x24), ft);
    m.w32(u32(S - 0x20), NAME); m.w32(u32(S - 0x24), F);
    const sp = R.sp;
    R.sp = u32(S - 0x28);
    let ok;
    try { ok = R.call(FS_OPEN, FS, F, NAME, ft, 4, 1, 0) & 0xff; } finally { R.sp = sp; }
    const cleanUp = () => {
      m.w32(u32(REC + 4), VT_DATE0);
      m.w32(REC, VT_FILE_TYPE0);
      at(R, u32(S - 4), TEXT_FREE, F);
      m.w32(FT2, VT_FILE_TYPE0);
      m.w32(NAME, VT_FILE_TYPE0);
      at(R, u32(S - 4), FS_DTOR, FS);
    };
    if (!ok) { cleanUp(); return 0; }
    const p0 = u32(at(R, u32(S - 4), FS_POS, FS));
    at(R, u32(S - 8), 0x00653ee0, REC, FS);
    const p1 = u32(at(R, u32(S - 4), FS_POS, FS));
    m.w32(0x00d51c58, u32(p1 - p0));
    at(R, u32(S - 0xc), MEMBER_REMOVE, F, NAME, FT2);
    cleanUp();
    return m.u32(0x00d51c58);
  });
  // 00656a20 (constructor, 20 stack words: a text pointer, then a 0x3c-
  // byte name and a FILE_TYPE passed by value): the same template as leg
  // J3's 007cc3a0 (game-rules-comps.js), with the size from 006543f0. The
  // base (00980d00), two names at +0xc and +0x48 (empty at first), a
  // FILE_TYPE at +0x84 (type 00aced9c), +0x98 vftable 00af49a8 with +0x9c,
  // +0xa0, +0xa4 cleared; the text set (0097f770), the file type copied
  // from the argument's +4 (0048c9c0), both names set from the name
  // argument, u8 +0xa8 = 0; each name then gets a suffix (the text at
  // 00becf48 / 00becf44 run through 0097cd70 / 0097bb70 on a local text at
  // S+0x14, the result set back, 009817b0); +0x94 = 006543f0(). Returns
  // this.
  def(0x00656a20, 20, 'u32', (R, t) => {
    const E = R.sp, S = u32(E - 0x38);
    t = u32(t);
    const m = R.m;
    at(R, u32(S - 4), 0x00980d00, t);
    const N1 = u32(t + 0xc), N2 = u32(t + 0x48), FT = u32(t + 0x84);
    at(R, u32(S - 8), SET_NAME, N1, 0x00ab6849);
    at(R, u32(S - 8), SET_NAME, N2, 0x00ab6849);
    m.w32(FT, VT_FILE_TYPE);
    at(R, u32(S - 8), FT_INIT, FT, 0x00aced9c);
    m.w32(u32(t + 0x9c), 0);
    m.w32(u32(t + 0xa0), 0);
    m.w32(u32(t + 0x98), 0x00af49a8);
    m.w32(u32(t + 0xa4), 0);
    const L = u32(S + 0x14), TMP = u32(S + 0x20);
    at(R, u32(S - 4), 0x0097ac30, L);
    at(R, u32(S - 8), 0x0097f770, t, m.u32(u32(E + 4)));
    at(R, u32(S - 8), 0x0048c9c0, FT, u32(E + 0x48));
    at(R, u32(S - 8), 0x00981660, N1, u32(E + 8));
    at(R, u32(S - 8), 0x00981660, N2, u32(E + 8));
    m.w8(u32(t + 0xa8), 0);
    for (const [N, sfx] of [[N1, 0x00becf48], [N2, 0x00becf44]]) {
      at(R, u32(S - 8), 0x0097cf50, L, N);
      const r = u32(at(R, u32(S - 8), 0x0097cd70, TMP, sfx));
      at(R, u32(S - 8), 0x0097bb70, L, r ? u32(r + 4) : 0);
      at(R, u32(S - 4), 0x0097acb0, TMP);
      at(R, u32(S - 8), 0x009817b0, N, L);
    }
    m.w32(u32(t + 0x94), at(R, u32(S - 4), 0x006543f0, null));
    at(R, u32(S - 4), 0x0097acb0, L);
    return t;
  });
  // 006578a0 PERSON_RECORD_MANAGER::load (folder). Every person's history
  // dropped first (00657780). The manager's file object at +8: a new
  // 0xac-byte object (00656a20 with the text from 009800e0 on 00eee4e0, a
  // name at 00bfbc30 and a FILE_TYPE of type 00ab6258, by value; operator
  // new giving 0 leaves +8 0), the text freed (0097f700) when it was made
  // (flag S+0x14). Then the member named at 00bfbc30 opened. Cannot open:
  // an error line, the stream closed again, false. A save before version 4
  // (the stream's u16 at S+0x48e) goes to 00656e30 (not reached on the
  // saves seen: unported); else u32 person ids until a failed read or -1:
  // the person (people table), its part (00722010), a new 0xf0-byte
  // history (00654960) at the part's +0x2c, which reads itself (00655960
  // with the stream and the version's whole stack word). Any of these
  // missing or the read false: everyone's history dropped again
  // (00657780) and 00656e30, and the stream destroyed without the close.
  // Else the stream closed and destroyed. True (al;
  // the rest of eax is what 00401170 left).
  def(0x006578a0, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4ac);
    t = u32(t);
    const FS = u32(S + 0x64), NAME = u32(S + 0x28), ID = u32(S + 0x10);
    m.w32(u32(S + 0x14), 0);
    at(R, u32(S - 4), FS_CTOR, FS);
    at(R, u32(S - 4), 0x00657780, t);
    const o = u32(newAt(R, u32(S - 8), 0xac));
    m.w32(u32(S + 0x18), o);
    let made = 0, r = 0;
    if (o) {
      const ft = u32(S - 0x10);
      m.w32(u32(S + 0x14), ft);
      m.w32(ft, VT_FILE_TYPE0);
      m.w32(ft, VT_FILE_TYPE);
      at(R, u32(S - 0x18), FT_INIT, ft, 0x00ab6258);
      const nm = u32(S - 0x4c);
      m.w32(u32(S + 0xc), nm);
      at(R, u32(S - 0x54), SET_NAME, nm, 0x00bfbc30);
      const txt = at(R, u32(S - 0x54), FOLDER_OF, u32(S + 0x1c), 0x00eee4e0);
      made = 1;
      m.w32(u32(S + 0x14), 1);
      r = u32(at(R, u32(S - 0x54), 0x00656a20, o, txt));
    }
    m.w32(u32(t + 8), r);
    if (made) at(R, u32(S - 4), TEXT_FREE, u32(S + 0x1c));
    const ok = openMember(R, S, FS, NAME, folder, 0x00bfbc30);
    m.w32(NAME, VT_FILE_TYPE0);
    if (!ok) {
      at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00bfc620, 0);
      closeAgain(R, u32(S - 4), FS);
      return 0;
    }
    // the failure path (00657b2c) joins the success path after its close
    let failed = false;
    const fail = () => {
      at(R, u32(S - 4), 0x00657780, t);
      at(R, u32(S - 4), 0x00656e30, t);
      failed = true;
    };
    if (m.u16(u32(S + 0x48e)) < 4) at(R, u32(S - 4), 0x00656e30, t);
    else if (at(R, u32(S - 8), RD_U32, FS, ID) & 0xff) {
      for (;;) {
        const id = m.u32(ID);
        if (id === 0xffffffff) break;
        const p = personAt(R, u32(S - 8), id);
        if (!p) { fail(); break; }
        const part = u32(at(R, u32(S - 4), 0x00722010, p));
        if (!part) { fail(); break; }
        const h = u32(newAt(R, u32(S - 8), 0xf0));
        m.w32(u32(S + 0xc), h);
        const hh = h ? u32(at(R, u32(S - 4), 0x00654960, h)) : 0;
        m.w32(u32(part + 0x2c), hh);
        if (!hh) { fail(); break; }
        if ((at(R, u32(S - 0xc), 0x00655960, hh, FS, m.u32(u32(S + 0x48e))) & 0xff) === 0) { fail(); break; }
        if ((at(R, u32(S - 8), RD_U32, FS, ID) & 0xff) === 0) break;
      }
    }
    if (!failed) at(R, u32(S - 4), FS_CLOSE, FS);
    at(R, u32(S - 4), FS_DTOR, FS);
    return 1;
  });


  // -- the transfer manager's load (006d5600) and the offers ------------------------
  // The offers' version byte (00d1f63c) is read by 00719770, each time.
  const OFFER_VER = 0x00d1f63c;
  // 00719e40 TRANSFER_OFFER constructor (no frame): vftable 00c0a47c, a
  // date at +0x30 built in place, a by-value-looking date at +0x44
  // (vftable 00ab53bc, 0, 1900), the fields cleared, +0x1c and +0x28 = -1,
  // u8 +0x3e = 1, +0x3f = 2. Returns this.
  def(0x00719e40, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w32(t, 0x00c0a47c);
    m.w16(u32(t + 0x34), 0);
    m.w32(u32(t + 0x30), VT_DATE);
    m.w8(u32(t + 0x38), 0);
    m.w16(u32(t + 0x36), 0x76c);
    m.w16(u32(t + 0x4a), 0x76c);
    m.w32(u32(t + 0x44), VT_DATE0);
    m.w16(u32(t + 0x48), 0);
    m.w32(u32(t + 4), 0); m.w32(u32(t + 8), 0); m.w32(u32(t + 0x14), 0);
    m.w8(u32(t + 0x18), 0);
    m.w32(u32(t + 0x1c), 0xffffffff); m.w32(u32(t + 0x20), 0); m.w32(u32(t + 0x28), 0xffffffff);
    m.w8(u32(t + 0x24), 0); m.w8(u32(t + 0x2c), 0);
    m.w8(u32(t + 0x3c), 0); m.w8(u32(t + 0x3d), 0); m.w8(u32(t + 0x3e), 1); m.w8(u32(t + 0x3f), 2);
    m.w8(u32(t + 0x40), 0); m.w8(u32(t + 0x41), 0); m.w8(u32(t + 0x4c), 0); m.w8(u32(t + 0x4d), 0);
    m.w32(u32(t + 0x50), 0); m.w32(u32(t + 0xc), 0); m.w8(u32(t + 0x10), 0);
    return t;
  });
  // 00715560 FULL_TRANSFER_OFFER constructor: the base (00719e40), vftable
  // 00afcc4c, an array object at +0x54 (vftable 00afcc20: +0x58 = 0, u8
  // +0x5c = 0), then pairs of u32 / u8 cleared up to +0x94. Returns this.
  def(0x00715560, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    at(R, u32(E - 8), 0x00719e40, t);
    m.w32(t, 0x00afcc4c);
    m.w32(u32(t + 0x58), 0); m.w8(u32(t + 0x5c), 0);
    m.w32(u32(t + 0x54), 0x00afcc20);
    for (const k of [0x60, 0x68, 0x70, 0x78]) { m.w32(u32(t + k), 0); m.w8(u32(t + k + 4), 0); }
    m.w8(u32(t + 0x80), 0);
    m.w32(u32(t + 0x84), 0); m.w8(u32(t + 0x88), 0);
    m.w32(u32(t + 0x8c), 0); m.w8(u32(t + 0x90), 0); m.w8(u32(t + 0x91), 0);
    m.w32(u32(t + 0x94), 0);
    return t;
  });
  // 00531a40, 00532120, 00532170: the base (00719e40) with another vftable
  // (00afc81c, 00afc96c, 00afcabc); the last also clears u8 +0x54.
  const offerKind = (vt, extra) => (R, t) => {
    t = u32(t);
    at(R, u32(R.sp - 8), 0x00719e40, t);
    R.m.w32(t, vt);
    if (extra) R.m.w8(u32(t + 0x54), 0);
    return t;
  };
  def(0x00531a40, 0, 'u32', offerKind(0x00afc81c));
  def(0x00532120, 0, 'u32', offerKind(0x00afc96c));
  def(0x00532170, 0, 'u32', offerKind(0x00afcabc, true));
  // 00719770 TRANSFER_OFFER read (vf +0x10; stream, manager not used):
  // the version byte (00d1f63c); a person (00741360) at +4, a club
  // (0073bf10) at +8, then u32 / u8 fields, the two dates (vf +0x10),
  // u8 +0x41 / +0x4d; from version 3 u32 +0x50 (else 0); from version 4 a
  // club at +0xc (else +0xc = 00723c90 of the person, not reached on the
  // saves seen); from version 5 u8 +0x10. False at the first failure (al
  // of the failing call); true.
  def(0x00719770, 2, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 8);
    t = u32(t); s = u32(s);
    if ((at(R, u32(S - 8), RD_U8, s, OFFER_VER) & 0xff) === 0) return 0;
    const sp = u32(S - 0x14);
    const rd = (fn, k) => (at(R, sp, fn, s, u32(t + k)) & 0xff) !== 0;
    if ((at(R, u32(S - 0x18), REF_PERSON, DB, u32(t + 4), s) & 0xff) === 0) return 0;
    if ((at(R, u32(S - 0x18), REF_DB, DB, u32(t + 8), s) & 0xff) === 0) return 0;
    if (!rd(RD_U32, 0x14) || !rd(RD_U8, 0x18) || !rd(RD_U32, 0x1c) || !rd(RD_U32, 0x20) || !rd(RD_U8, 0x24) ||
      !rd(RD_U32, 0x28) || !rd(RD_U8, 0x2c) || !rd(RD_U8, 0x3c) || !rd(RD_U8, 0x3d) || !rd(RD_U8, 0x3e) ||
      !rd(RD_U8, 0x3f) || !rd(RD_U8, 0x4c) || !rd(RD_U8, 0x40)) return 0;
    if ((vat(R, sp, u32(t + 0x30), 0x10, s) & 0xff) === 0) return 0;
    if (!rd(RD_U8, 0x41)) return 0;
    if ((vat(R, sp, u32(t + 0x44), 0x10, s) & 0xff) === 0) return 0;
    if (!rd(RD_U8, 0x4d)) return 0;
    const ver = () => (m.u8(OFFER_VER) << 24) >> 24;
    if (ver() >= 3) { if (!rd(RD_U32, 0x50)) return 0; } else m.w32(u32(t + 0x50), 0);
    if (ver() >= 4) {
      const r = at(R, u32(S - 0x18), REF_DB, DB, u32(t + 0xc), s);
      if ((r & 0xff) === 0) return r;
    } else m.w32(u32(t + 0xc), at(R, u32(S - 0x10), 0x00723c90, m.u32(u32(t + 4))));
    if (ver() >= 5 && !rd(RD_U8, 0x10)) return 0;
    return 1;
  });
  // 00713db0 FULL_TRANSFER_OFFER read (vf +0x10; stream, manager): the
  // base read (00719770); u32 / u8 pairs +0x60..+0x7c, u32 +0x84, u8
  // +0x80, u8 +0x88, u32 +0x8c, u8 +0x90, +0x91, u32 +0x94 (answers not
  // looked at); a count byte read into the manager argument's own slot;
  // that many: a u8 (E-4) and a u32 (E-8) and a person (00741360 into
  // E-0xc); a person that casts (00722050) is appended to the array at
  // +0x54 (vf +4) as a 0xc-byte value (person, the u32, the byte's whole
  // stack word: its upper three bytes are what was on the stack). True.
  def(0x00713db0, 2, 'u8', (R, t, s, mgr) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c);
    t = u32(t); s = u32(s);
    m.w32(u32(S + 0x10), 0);
    m.w8(u32(S + 0x18), 0);
    m.w32(u32(S + 0x14), 0);
    const r0 = at(R, u32(S - 0xc), 0x00719770, t, s, mgr);
    if ((r0 & 0xff) === 0) return r0;
    const sp = u32(S - 8);
    const rd = (fn, k) => at(R, sp, fn, s, u32(t + k));
    rd(RD_U32, 0x60); rd(RD_U8, 0x64); rd(RD_U32, 0x68); rd(RD_U8, 0x6c); rd(RD_U32, 0x70); rd(RD_U8, 0x74);
    rd(RD_U32, 0x78); rd(RD_U8, 0x7c); rd(RD_U32, 0x84); rd(RD_U8, 0x80); rd(RD_U8, 0x88); rd(RD_U32, 0x8c);
    rd(RD_U8, 0x90); rd(RD_U8, 0x91); rd(RD_U32, 0x94);
    at(R, sp, RD_U8, s, u32(S + 0x24));
    for (let k = 0; ((k << 24) >> 24) < ((m.u8(u32(S + 0x24)) << 24) >> 24); k = (k + 1) & 0xff) {
      at(R, sp, RD_U8, s, u32(S + 0x18));
      at(R, sp, RD_U32, s, u32(S + 0x14));
      at(R, u32(S - 0xc), REF_PERSON, DB, u32(S + 0x10), s);
      const p = m.u32(u32(S + 0x10));
      if (p === 0) continue;
      if (u32(at(R, u32(S - 4), 0x00722050, p)) === 0) continue;
      vat(R, u32(S - 0x10), u32(t + 0x54), 4, p, m.u32(u32(S + 0x14)), m.u32(u32(S + 0x18)));
    }
    return 1;
  }, { keepDead: true });
  // 00713840 (offer kind 6, vf +0x10; stream, manager): the base read,
  // u8 +0x54, u32 +0x58, u8 +0x5c. Whether all went well (al).
  def(0x00713840, 2, 'u8', (R, t, s, mgr) => {
    const E = R.sp, S = u32(E - 8);
    t = u32(t); s = u32(s);
    if ((at(R, u32(S - 0xc), 0x00719770, t, s, mgr) & 0xff) === 0) return 0;
    if ((at(R, u32(S - 8), RD_U8, s, u32(t + 0x54)) & 0xff) === 0) return 0;
    if ((at(R, u32(S - 8), RD_U32, s, u32(t + 0x58)) & 0xff) === 0) return 0;
    return (at(R, u32(S - 8), RD_U8, s, u32(t + 0x5c)) & 0xff) !== 0 ? 1 : 0;
  });
  // 007191f0 (offer kind 3, vf +0x10; stream, manager): the base read, u16
  // +0x54, u32 +0x58, u8 +0x5c; u8 +0x5d after version 1 (else 0). False
  // at the first failure; true.
  def(0x007191f0, 2, 'u8', (R, t, s, mgr) => {
    const m = R.m, E = R.sp, S = u32(E - 8);
    t = u32(t); s = u32(s);
    if ((at(R, u32(S - 0xc), 0x00719770, t, s, mgr) & 0xff) === 0) return 0;
    if ((at(R, u32(S - 8), RD_U16, s, u32(t + 0x54)) & 0xff) === 0) return 0;
    if ((at(R, u32(S - 8), RD_U32, s, u32(t + 0x58)) & 0xff) === 0) return 0;
    if ((at(R, u32(S - 8), RD_U8, s, u32(t + 0x5c)) & 0xff) === 0) return 0;
    if (((m.u8(OFFER_VER) << 24) >> 24) <= 1) { m.w8(u32(t + 0x5d), 0); return 1; }
    return (at(R, u32(S - 8), RD_U8, s, u32(t + 0x5d)) & 0xff) === 0 ? 0 : 1;
  });
  // 0071a270 (offer kind 7, vf +0x10; stream, manager): the base read,
  // then u8 +0x54. Whether all went well (al; the base read's al when it
  // fails). No export entry (reached through the vftable 00afcabc only).
  def(0x0071a270, 2, 'u8', (R, t, s, mgr) => {
    const E = R.sp, S = u32(E - 8);
    t = u32(t); s = u32(s);
    const r = at(R, u32(S - 0xc), 0x00719770, t, s, mgr);
    if ((r & 0xff) === 0) return r;
    return (at(R, u32(S - 8), RD_U8, s, u32(t + 0x54)) & 0xff) !== 0 ? 1 : 0;
  });
  // 006c2950 (a 0x20-byte record; stream): a person read into the stream
  // argument's own slot (00741360), +0 = that person's +8; clubs at +4,
  // +8 (0073bf10), u32 +0xc, u8 +0x10, the date at +0x14 (vf +0x10), u8
  // +0x1c. Whether all went well (al).
  def(0x006c2950, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 8);
    t = u32(t); s = u32(s);
    if ((at(R, u32(S - 0xc), REF_PERSON, DB, u32(E + 4), s) & 0xff) === 0) return 0;
    m.w32(t, m.u32(u32(m.u32(u32(E + 4)) + 8)));
    if ((at(R, u32(S - 0xc), REF_DB, DB, u32(t + 4), s) & 0xff) === 0) return 0;
    if ((at(R, u32(S - 0xc), REF_DB, DB, u32(t + 8), s) & 0xff) === 0) return 0;
    if ((at(R, u32(S - 8), RD_U32, s, u32(t + 0xc)) & 0xff) === 0) return 0;
    if ((at(R, u32(S - 8), RD_U8, s, u32(t + 0x10)) & 0xff) === 0) return 0;
    if ((vat(R, u32(S - 8), u32(t + 0x14), 0x10, s) & 0xff) === 0) return 0;
    return (at(R, u32(S - 8), RD_U8, s, u32(t + 0x1c)) & 0xff) !== 0 ? 1 : 0;
  });
  // 006c30a0 (a 0x20-byte record; stream): u32 +0, u8 +4, u32 +0x10, the
  // date at +8 (vf +0x10), clubs at +0x18, +0x1c, u8 +0x14. Whether all
  // went well (al).
  def(0x006c30a0, 1, 'u8', (R, t, s) => {
    const E = R.sp, S = u32(E - 8);
    t = u32(t); s = u32(s);
    if ((at(R, u32(S - 8), RD_U32, s, t) & 0xff) === 0) return 0;
    if ((at(R, u32(S - 8), RD_U8, s, u32(t + 4)) & 0xff) === 0) return 0;
    if ((at(R, u32(S - 8), RD_U32, s, u32(t + 0x10)) & 0xff) === 0) return 0;
    if ((vat(R, u32(S - 8), u32(t + 8), 0x10, s) & 0xff) === 0) return 0;
    if ((at(R, u32(S - 0xc), REF_DB, DB, u32(t + 0x18), s) & 0xff) === 0) return 0;
    if ((at(R, u32(S - 0xc), REF_DB, DB, u32(t + 0x1c), s) & 0xff) === 0) return 0;
    return (at(R, u32(S - 8), RD_U8, s, u32(t + 0x14)) & 0xff) !== 0 ? 1 : 0;
  });
  // 0052b9d0 (pointer array; item, index, flag): index below the count:
  // with the flag, the old slot is deleted first (vf +0x28 on the slot's
  // address), then the slot = item; else grown to index + 1 (00457030
  // with 1), slot = item, count = index + 1. eax: the block, or the item.
  def(0x0052b9d0, 3, null, (R, a, item, ix, flag) => {
    const m = R.m, E = R.sp, S = u32(E - 8);
    a = u32(a); ix |= 0;
    if (ix < (m.u32(u32(a + 8)) | 0)) {
      if (flag & 0xff) vat(R, u32(S - 8), a, 0x28, u32(m.u32(u32(a + 4)) + ix * 4));
      const b = m.u32(u32(a + 4));
      m.w32(u32(b + ix * 4), item);
      return b;
    }
    at(R, u32(S - 0x10), 0x00457030, a, u32(ix + 1), 1);
    m.w32(u32(m.u32(u32(a + 4)) + ix * 4), item);
    m.w32(u32(a + 8), u32(ix + 1));
    return u32(item);
  });
  // 0051ed30 (pointer array vf +0xc; item, index, flag): index below the
  // count -> 0052b9d0; else the capacity (+0xc), when index reaches it,
  // goes up by 50 until past index and the block grows (00457030 with 1);
  // slot = item, count = index + 1. eax: the item (or 0052b9d0's).
  def(0x0051ed30, 3, null, (R, a, item, ix, flag) => {
    const m = R.m, E = R.sp, S = u32(E - 8);
    a = u32(a); ix |= 0;
    if (ix < (m.u32(u32(a + 8)) | 0)) return at(R, u32(S - 0x10), 0x0052b9d0, a, item, ix, flag);
    let cap = m.u32(u32(a + 0xc)) | 0;
    if (ix >= cap) {
      do cap = (cap + 0x32) | 0; while (ix >= cap);
      m.w32(u32(a + 0xc), u32(cap));
      at(R, u32(S - 0xc), 0x00457030, a, u32(cap), 1);
    }
    m.w32(u32(m.u32(u32(a + 4)) + ix * 4), item);
    m.w32(u32(a + 8), u32(ix + 1));
    return u32(item);
  });
  // 006d0ea0, 0066ba00, 005024d0 (+J4) (a slot's address): the object in
  // the slot, if any, destroyed (00719570 / 004f6860 / 0066e100), freed,
  // the slot cleared.
  const dropSlot = dtor => (R, a, pp) => {
    const m = R.m, E = R.sp, S = u32(E - 8);
    pp = u32(pp);
    const o = m.u32(pp);
    if (o === 0) return 0;
    at(R, u32(S - 4), dtor, o);
    at(R, u32(S - 8), FREE, null, o);
    m.w32(pp, 0);
    return o;
  };
  def(0x006d0ea0, 1, null, dropSlot(0x00719570));
  def(0x0066ba00, 1, null, dropSlot(0x004f6860));
  def(0x005024d0, 1, null, dropSlot(0x0066e100));
  // 006d0960 (pointer array vf +4, item): full (count +8 equals capacity
  // +0xc) -> capacity + 30 and the block resized (00401050 on the
  // allocator object 00eecc70, to capacity * 4 bytes); the item stored at
  // the count, which goes up by one. Returns the item's index.
  def(0x006d0960, 1, 'u32', (R, a, item) => {
    const m = R.m, E = R.sp, S = u32(E - 4);
    a = u32(a);
    const cap = m.u32(u32(a + 0xc));
    if (m.u32(u32(a + 8)) === cap) {
      const c = u32(cap + 0x1e);
      m.w32(u32(a + 0xc), c);
      m.w32(u32(a + 4), u32(at(R, u32(S - 0xc), 0x00401050, 0x00eecc70, m.u32(u32(a + 4)), u32(c << 2))));
    }
    const k = m.u32(u32(a + 8));
    m.w32(u32(m.u32(u32(a + 4)) + k * 4), item);
    m.w32(u32(a + 8), u32(k + 1));
    return k;
  });
  // 004f00a0 (array of 0xc-byte values vf +4; the value by value, three
  // stack words): the block grown to count + 1 (004f00f0 without
  // clearing), the value stored at the count (u8 +8), which goes up by
  // one. Returns the value's index (al zero-extended, less one). No
  // export entry (reached through the vftable 00afcc20 only).
  def(0x004f00a0, 3, 'u32', (R, a) => {
    const m = R.m, E = R.sp, S = u32(E - 4);
    a = u32(a);
    at(R, u32(S - 0xc), 0x004f00f0, a, (m.u8(u32(a + 8)) + 1) & 0xff, 0);
    const k = (m.u8(u32(a + 8)) << 24) >> 24;
    const p = u32(m.u32(u32(a + 4)) + k * 0xc);
    m.w32(p, m.u32(u32(E + 4)));
    m.w32(u32(p + 4), m.u32(u32(E + 8)));
    m.w32(u32(p + 8), m.u32(u32(E + 0xc)));
    const n = (m.u8(u32(a + 8)) + 1) & 0xff;
    m.w8(u32(a + 8), n);
    return u32(n - 1);
  });
  // 004f00f0 (array of 0xc-byte values; n (i8), flag): the block at +4
  // resized to n * 0xc bytes with msvcr71 realloc (retrying through the
  // new handler 00973fe0 while it gives 0); with the flag, the values from
  // the old count (i8 at +8, not changed here) to n cleared.
  def(0x004f00f0, 2, null, (R, a, n, flag) => {
    const m = R.m, E = R.sp, S = u32(E - 0x10);
    a = u32(a);
    const k = (n << 24) >> 24, bytes = u32(k * 0xc), old = m.u32(u32(a + 4));
    let q = u32(at(R, u32(S - 0xc), 0x00a3ff4c, null, old, bytes));
    while (q === 0 && bytes !== 0) {
      at(R, u32(S - 4), 0x00973fe0, 0x00eecc70);
      q = u32(at(R, u32(S - 0xc), 0x00a3ff4c, null, old, bytes));
    }
    m.w32(u32(a + 4), q);
    if (flag & 0xff) {
      const o = (m.u8(u32(a + 8)) << 24) >> 24, d = k - o;
      if (d !== 0) {
        if (d < 0) throw new Error('004f00f0: shrinking with the flag (the original clears 4 GB)');
        for (let i = 0; i < d * 0xc; i++) m.w8(u32(q + o * 0xc + i), 0);
      }
    }
    return q;
  });


  // 006d5600 (transfer manager load; folder): the member named at 00c02604
  // (version 0, mode 3). Cannot open: an error line, the stream closed
  // again, false. The save version's stack word (S+0x466) kept at S+0x30.
  // Then, every failure ending the load false (the early ones destroy the
  // stream, 00401170; the later ones only close it again):
  //  - u32 +0x6c, the date at +0x434 (vf +0x10), u8 +0x430, u32 +0x44c,
  //    u8 +0x48;
  //  - two offer lists, the array at +8 and at +0x18: a u32 count (the
  //    array sized by setting slot count-1 to 0, vf +0xc), then per offer
  //    a kind byte (S+0x1b) choosing a constructor (1..9 for the first
  //    list, 1..7 for the second; others skipped), the offer reads itself
  //    (vf +0x10 with the stream and the manager) and is set at its slot
  //    (+0x1c in the first list; +0x28 in the second, only when > -1);
  //  - 60 lists at +0x70 + 0x10 k: a u16 count (S+0x28), then u32 values
  //    (S+0x38) added (006c5840 with 1);
  //  - a u32 count of indexes into the first list (-1, or out of range:
  //    0) appended to the array at +0x43c (vf +4);
  //  - a u32 count of 0x20-byte records (006c2950) set at their slots of
  //    the array at +0x28; a u32 count of 0xc-byte dates with a u32 (vf
  //    +0x10, then +8) set at the array at +0x38;
  //  - a u16 count (S+0x2c; the slot index is the whole stack word less
  //    one) of 0x10-byte records (u16, u16, u16, a person, a 007382f0
  //    reference) set at the array at +0x454;
  //  - a u8 count (S+0x23) of 0x230-byte objects (006d0060 reads them)
  //    appended to +0x464; a u32 count of 0x10-byte records (u32, three
  //    u16, a club reference: 00418370 for a text stream, else a u16
  //    index into 00d54ef4) appended to +0x470;
  //  - from version 2 a u16 count (S+0x24) of 0x14-byte records (u32, two
  //    nation references: 0040f510 for a text stream, else a u32 index
  //    into 00d54edc read at S+0x14 / S+0x34, u8, u32) added to +0x5c
  //    (006c5a80 with 0);
  //  - from version 3 a u32 count of 0x20-byte records (006c30a0)
  //    appended to +0x490.
  // The stream closed, then closed again. True.
  def(0x006d5600, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4c0);
    t = u32(t);
    const FS = u32(S + 0x3c), NAME = u32(S + 0x478), N = u32(S + 0x10), KIND = u32(S + 0x1b);
    const sp8 = u32(S - 8), sp10 = u32(S - 0x10);
    m.w32(u32(S + 0x1c), t);
    at(R, u32(S - 4), FS_CTOR, FS);
    m.w32(u32(S + 0x30), u32(S - 0x1c));
    if (!openMember(R, S, FS, NAME, folder, 0x00c02604)) {
      at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00c02ac8, 0);
      closeAgain(R, u32(S - 4), FS);
      return 0;
    }
    const destroyed = () => { at(R, u32(S - 4), FS_DTOR, FS); return 0; };
    const closed = () => { closeAgain(R, u32(S - 4), FS); return 0; };
    const ok = r => (r & 0xff) !== 0;
    const rd = (fn, p) => ok(at(R, sp8, fn, FS, u32(p)));
    m.w32(u32(S + 0x30), m.u32(u32(S + 0x466)));
    if (!rd(RD_U32, t + 0x6c)) return destroyed();
    if (!ok(vat(R, sp8, u32(t + 0x434), 0x10, FS))) return destroyed();
    if (!rd(RD_U8, t + 0x430)) return destroyed();
    if (!rd(RD_U32, t + 0x44c)) return destroyed();
    if (!rd(RD_U8, t + 0x48)) return destroyed();
    const presize = arr => {
      const n = m.u32(N);
      if (n !== 0) vat(R, sp10, arr, 0xc, 0, u32(n - 1), 1);
    };
    const KINDS = { 1: [0x54, 0x00719e40], 2: [0x98, 0x00715560], 3: [0x60, 0x00531a40], 4: [0x58, 0x00532100],
      5: [0x5c, 0x00532140], 6: [0x60, 0x00532120], 7: [0x58, 0x00532170], 8: [0x5c, 0x00532190], 9: [0x6c, 0x00719060] };
    // edi: 0 in the first list's loop, the offer's number in the second's
    const newOffer = (maxKind, edi) => {
      const k = m.u8(KIND);
      if (k < 1 || k > maxKind) return null;
      const [size, ctor] = KINDS[k];
      const o = u32(newAt(R, sp8, size, { edi }));
      m.w32(u32(S + 0x14), o);
      return o ? u32(at(R, u32(S - 4), ctor, o)) : 0;
    };
    // the first offer list (+8)
    if (!rd(RD_U32, N)) return destroyed();
    presize(u32(t + 8));
    for (let k = 0; k < (m.u32(N) | 0); k++) {
      if (!rd(RD_U8, KIND)) return destroyed();
      const o = newOffer(9, 0);
      if (!o) continue;
      if (!ok(vat(R, u32(S - 0xc), o, 0x10, FS, t))) return destroyed();
      vat(R, sp10, u32(t + 8), 0xc, o, m.u32(u32(o + 0x1c)), 1);
    }
    // the second offer list (+0x18)
    if (!rd(RD_U32, N)) return destroyed();
    presize(u32(t + 0x18));
    for (let k = 0; k < (m.u32(N) | 0); k++) {
      if (!rd(RD_U8, KIND)) return destroyed();
      const o = newOffer(7, k);
      if (!o) continue;
      if (!ok(vat(R, u32(S - 0xc), o, 0x10, FS, m.u32(u32(S + 0x1c))))) return destroyed();
      const ix = m.u32(u32(o + 0x28));
      if ((ix | 0) > -1) vat(R, sp10, u32(m.u32(u32(S + 0x1c)) + 0x18), 0xc, o, ix, 1);
    }
    // 60 value lists
    for (let j = 0; j < 0x3c; j++) {
      const l = u32(t + 0x70 + 0x10 * j);
      if (!rd(RD_U16, S + 0x28)) return destroyed();
      for (let i = 0; ((i << 16) >> 16) < ((m.u16(u32(S + 0x28)) << 16) >> 16); i = (i + 1) & 0xffff) {
        if (!rd(RD_U32, S + 0x38)) return closed();
        at(R, u32(S - 0xc), 0x006c5840, l, u32(S + 0x38), 1);
      }
    }
    // indexes into the first list
    if (!rd(RD_U32, N)) return destroyed();
    for (let k = 0; k < (m.u32(N) | 0); k++) {
      if (!rd(RD_U32, S + 0x38)) return closed();
      const v = m.u32(u32(S + 0x38)) | 0;
      let p = 0;
      if (v > -1 && v >= 0 && v < (m.u32(u32(t + 0x10)) | 0)) p = u32(vat(R, sp8, u32(t + 8), 0x24, v));
      vat(R, sp8, u32(t + 0x43c), 4, p);
    }
    // 0x20-byte records at +0x28
    if (!rd(RD_U32, N)) return closed();
    presize(u32(t + 0x28));
    for (let k = 0; k < (m.u32(N) | 0); k++) {
      const o = u32(newAt(R, sp8, 0x20));
      if (!o) continue;
      m.w32(u32(o + 0x14), VT_DATE0);
      m.w16(u32(o + 0x1a), 0x76c);
      m.w16(u32(o + 0x18), 0);
      if (!ok(at(R, sp8, 0x006c2950, o, FS))) return closed();
      const tt = m.u32(u32(S + 0x1c));
      vat(R, sp10, u32(tt + 0x28), 0xc, o, k, 1);
    }
    // dates with a u32 at +0x38
    if (!rd(RD_U32, N)) return closed();
    {
      const n = m.u32(N);
      if (n !== 0) vat(R, sp10, u32(m.u32(u32(S + 0x1c)) + 0x38), 0xc, 0, u32(n - 1), 1);
    }
    for (let k = 0; k < (m.u32(N) | 0); k++) {
      const o = u32(newAt(R, sp8, 0xc));
      if (!o) continue;
      m.w32(o, VT_DATE0);
      m.w16(u32(o + 6), 0x76c);
      m.w16(u32(o + 4), 0);
      // called through the vftable in the register, not read back from o
      if (!ok(at(R, sp8, m.u32(VT_DATE0 + 0x10), o, FS))) return closed();
      if (!rd(RD_U32, o + 8)) return closed();
      vat(R, sp10, u32(m.u32(u32(S + 0x1c)) + 0x38), 0xc, o, k, 1);
    }
    // 0x10-byte records at +0x454 (a u16 count)
    if (!rd(RD_U16, S + 0x2c)) return closed();
    {
      const w = m.u32(u32(S + 0x2c));
      if ((w & 0xffff) !== 0) vat(R, sp10, u32(m.u32(u32(S + 0x1c)) + 0x454), 0xc, 0, u32(w - 1), 1);
    }
    for (let k = 0; k < ((m.u16(u32(S + 0x2c)) << 16) >> 16); k++) {
      const tt = m.u32(u32(S + 0x1c));
      const o = u32(newAt(R, sp8, 0x10));
      if (!o) continue;
      if (!rd(RD_U16, o) || !rd(RD_U16, o + 2) || !rd(0x009741e0, o + 4)) return closed();
      if (!ok(at(R, u32(S - 0xc), REF_PERSON, DB, u32(o + 8), FS))) return closed();
      if (!ok(at(R, u32(S - 0xc), 0x007382f0, DB, u32(o + 0xc), FS))) return closed();
      vat(R, sp10, u32(tt + 0x454), 0xc, o, k, 1);
    }
    // 0x230-byte objects appended to +0x464 (a u8 count)
    if (!rd(RD_U8, S + 0x23)) return closed();
    for (let k = 0; ((k << 24) >> 24) < ((m.u8(u32(S + 0x23)) << 24) >> 24); k = (k + 1) & 0xff) {
      let o = u32(newAt(R, sp8, 0x230));
      m.w32(u32(S + 0x14), o);
      if (o) {
        m.w32(u32(o + 0x18), 0); m.w16(u32(o + 0x1c), 0); m.w16(u32(o + 0x20), 0);
        m.w32(u32(o + 0x14), 0x00c02898);
        at(R, u32(S - 0xc), 0x0078b9c0, u32(o + 0x28), 3, 0);
      }
      if (!ok(at(R, sp8, 0x006d0060, o, FS))) return closed();
      vat(R, sp8, u32(t + 0x464), 4, o);
    }
    // 0x10-byte records appended to +0x470
    if (!rd(RD_U32, N)) return closed();
    m.w32(u32(S + 0x14), 0);
    if ((m.u32(N) | 0) > 0) {
      for (;;) {
        const o = u32(newAt(R, sp8, 0x10));
        if (!o) return closed();
        m.w32(u32(o + 0xc), 0); m.w32(o, 0xffffffff);
        m.w16(u32(o + 6), 0); m.w16(u32(o + 4), 0); m.w16(u32(o + 8), 0);
        if (!rd(RD_U32, o) || !rd(0x009741e0, o + 4) || !rd(0x009741e0, o + 6) || !rd(0x009741e0, o + 8)) return closed();
        const tbl = m.u32(0x00d54ef4);
        m.w32(u32(o + 0xc), 0);
        if (m.u8(u32(S + 0x44)) === 0) {
          if (!ok(at(R, u32(S - 0x10), 0x00418370, DB, u32(o + 0xc), FS, tbl))) return closed();
        } else {
          if (!rd(RD_U16, S + 0x34)) return closed();
          const v = m.u16(u32(S + 0x34));
          if (v !== 0xffff) {
            const i = (v << 16) >> 16;
            if (i <= -1) return closed();
            const c = m.u32(tbl);
            if (i >= (m.u32(u32(c + 8)) | 0)) return closed();
            m.w32(u32(o + 0xc), u32(vat(R, sp8, c, 0x24, i)));
          }
        }
        vat(R, sp8, u32(m.u32(u32(S + 0x1c)) + 0x470), 4, o);
        const k = u32(m.u32(u32(S + 0x14)) + 1);
        m.w32(u32(S + 0x14), k);
        if ((k | 0) >= (m.u32(N) | 0)) break;
      }
    }
    // from version 2: 0x14-byte records added to +0x5c
    if (m.u16(u32(S + 0x30)) >= 2) {
      if (!rd(RD_U16, S + 0x24)) return closed();
      for (let k = 0; ((k << 16) >> 16) < ((m.u16(u32(S + 0x24)) << 16) >> 16); k = (k + 1) & 0xffff) {
        const o = u32(newAt(R, sp8, 0x14));
        if (!o) return closed();
        if (!rd(RD_U32, o)) return closed();
        for (const [off, tmp] of [[4, 0x14], [8, 0x34]]) {
          const tbl = m.u32(0x00d54edc);
          m.w32(u32(o + off), 0);
          if (m.u8(u32(S + 0x44)) === 0) {
            if (!ok(at(R, u32(S - 0x10), 0x0040f510, DB, u32(o + off), FS, tbl))) return closed();
          } else {
            if (!rd(RD_U32, S + tmp)) return closed();
            const v = m.u32(u32(S + tmp)) | 0;
            if (v !== -1) {
              if (v <= -1) return closed();
              const c = m.u32(tbl);
              if (v >= (m.u32(u32(c + 8)) | 0)) return closed();
              m.w32(u32(o + off), u32(vat(R, sp8, c, 0x24, v)));
            }
          }
        }
        if (!rd(RD_U8, o + 0xc) || !rd(RD_U32, o + 0x10)) return closed();
        at(R, u32(S - 0xc), 0x006c5a80, u32(m.u32(u32(S + 0x1c)) + 0x5c), o, 0);
      }
    }
    // from version 3: 0x20-byte records appended to +0x490
    if (m.u16(u32(S + 0x30)) >= 3) {
      if (!rd(RD_U32, N)) return closed();
      for (let k = 0; k < (m.u32(N) | 0); k++) {
        const o = u32(newAt(R, sp8, 0x20));
        if (!o) return closed();
        m.w16(u32(o + 0xc), 0); m.w32(u32(o + 8), VT_DATE0); m.w16(u32(o + 0xe), 0x76c);
        m.w32(u32(o + 0x1c), 0); m.w32(u32(o + 0x18), 0); m.w8(u32(o + 0x14), 0);
        if (!ok(at(R, sp8, 0x006c30a0, o, FS))) return closed();
        vat(R, sp8, u32(m.u32(u32(S + 0x1c)) + 0x490), 4, o);
      }
    }
    at(R, u32(S - 4), FS_CLOSE, FS);
    closeAgain(R, u32(S - 4), FS);
    return 1;
  });

  const api = { PORTS: P, SPEC, openMember, closeAgain };
  if (node && module.exports) module.exports = api;
  else root.CMGameDbManagers = api;
})(this);
