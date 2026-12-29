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
  def(0x00656a20, 20, 'u32', (R, t) => fileObject(R, t, 0x006543f0));
  // the template itself; sizeFn gives +0x94 (entered at S-4, no arguments)
  function fileObject(R, t, sizeFn) {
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
    m.w32(u32(t + 0x94), at(R, u32(S - 4), sizeFn, null));
    at(R, u32(S - 4), 0x0097acb0, L);
    return t;
  }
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
  // W1-DS2: all three push esi, edi first (005024d0's saved edi is later
  // copied by 00806a10 into the period entries); the caller's values come
  // from the register shadow R.regs, unknown ones are not written (as
  // game-rules-files.js's 005024d0, which this registration replaces).
  const dropSlot = dtor => (R, a, pp) => {
    const m = R.m, E = R.sp, S = u32(E - 8);
    for (const [o, r] of [[4, 'esi'], [8, 'edi']]) {
      const v = R.regs ? R.regs[r] : undefined;
      if (v !== undefined && v !== null) m.w32(u32(E - o), v);
    }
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
  def(0x004f00a0, 3, 'u32', (R, a, v0, v1, v2) => {
    const m = R.m, E = R.sp, S = u32(E - 4);
    a = u32(a);
    at(R, u32(S - 0xc), 0x004f00f0, a, (m.u8(u32(a + 8)) + 1) & 0xff, 0);
    const k = (m.u8(u32(a + 8)) << 24) >> 24;
    const p = u32(m.u32(u32(a + 4)) + k * 0xc);
    m.w32(p, u32(v0));
    m.w32(u32(p + 4), u32(v1));
    m.w32(u32(p + 8), u32(v2));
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

  // W1-Z2: the list add the transfer load reaches on saves past version 2
  // (not on 222).
  // 006c31b0 (a 0xc-byte node; value, own): +4, +8 = 0; with own, a
  // 0x14-byte copy of the value (operator new entered at E-0xc, after its
  // push esi) at +0, else the value itself. Returns the node.
  def(0x006c31b0, 2, 'u32', (R, t, p, own) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p);
    m.w32(u32(t + 8), 0);
    m.w32(u32(t + 4), 0);
    if ((own & 0xff) === 0) { m.w32(t, p); return t; }
    const q = newAt(R, u32(E - 0xc), 0x14, { esi: t });
    m.w32(t, q);
    if (q !== 0) for (let i = 0; i < 0x14; i += 4) m.w32(u32(q + i), m.u32(u32(p + i)));
    return t;
  });
  // 006c5a80 (list: u16 count +0, head +4, tail +8; value, own): a new
  // node (operator new at E-0x1c, 006c31b0 at E-0x20) linked at the tail
  // (the first one also as the head; a later one's +8 back to the old
  // tail). The count goes up and the tail moves only when the node was
  // built. Returns the node's value word, or 0. The caller's esi is saved
  // at E-0x14, the new block kept at E-0x10.
  def(0x006c5a80, 2, 'u32', (R, l, p, own) => {
    const m = R.m, E = R.sp;
    l = u32(l);
    B.saveReg(R, u32(E - 0x14), 'esi');
    const first = m.u16(l) === 0;
    const q = newAt(R, u32(E - 0x1c), 0xc, { esi: l });
    m.w32(u32(E - 0x10), q);
    const nn = q === 0 ? 0 : u32(at(R, u32(E - 0x20), 0x006c31b0, q, p, own));
    let node;
    if (first) {
      m.w32(u32(l + 4), nn);
      if (nn === 0) return 0;
      node = nn;
    } else {
      m.w32(u32(m.u32(u32(l + 8)) + 4), nn);
      const tail = m.u32(u32(l + 8));
      const nx = m.u32(u32(tail + 4));
      if (nx === 0) return 0;
      m.w32(u32(nx + 8), tail);
      node = m.u32(u32(m.u32(u32(l + 8)) + 4));
    }
    m.w16(l, (m.u16(l) + 1) & 0xffff);
    m.w32(u32(l + 8), node);
    return m.u32(node);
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

  // -- AWARD_MANAGER::load (005d5550) and the awards -----------------------------
  // fld qword / fstp qword: the 8 bytes unchanged, except that a signalling
  // NaN comes out quiet (bit 51 set). Returns [lo, hi].
  function fldFstp(lo, hi) {
    if ((hi & 0x7ff00000) === 0x7ff00000 && ((hi & 0xfffff) !== 0 || lo !== 0) && (hi & 0x80000) === 0) hi = (hi | 0x80000) >>> 0;
    return [u32(lo), u32(hi)];
  }
  // a double copied from src to dst with fld / fstp
  function copyDbl(m, dst, src) {
    const [lo, hi] = fldFstp(m.u32(src), m.u32(u32(src + 4)));
    m.w32(dst, lo); m.w32(u32(dst + 4), hi);
  }
  const AWARD_DBL = 0x00ab5ee0;          // the double an award entry starts from
  // an AWARD_PERSON entry (0x30 bytes) at p, as 00402dc0 builds it: the
  // double +0x28 from 00ab5ee0, vftable 00ab60bc, +4..+0xc = 0, u8 +0x10 /
  // +0x11 = 0, nine u16 +0x12..+0x22 = 0 (+0x24 not written). vt: false
  // leaves the vftable alone (00402090).
  function awardEntry(m, p, vt) {
    copyDbl(m, u32(p + 0x28), AWARD_DBL);
    if (vt !== false) m.w32(p, 0x00ab60bc);
    m.w32(u32(p + 4), 0); m.w32(u32(p + 8), 0); m.w32(u32(p + 0xc), 0);
    m.w8(u32(p + 0x10), 0); m.w8(u32(p + 0x11), 0);
    for (let k = 0x12; k <= 0x22; k += 2) m.w16(u32(p + k), 0);
  }
  const ok8 = v => (v & 0xff) !== 0;
  // 00402dc0 AWARD_PERSON constructor (also the element constructor of
  // the 0x17-entry arrays). Returns this.
  def(0x00402dc0, 0, 'u32', (R, t) => { awardEntry(R.m, u32(t)); return u32(t); });
  // 00402090 (no arguments): the 0x17 entries at +0x30 (0x30 bytes each)
  // reset as above but for their vftables. Returns nothing used.
  def(0x00402090, 0, null, (R, t) => {
    for (let i = 0; i < 0x17; i++) awardEntry(R.m, u32(t + 0x30 + 0x30 * i), false);
  });
  // 00403580 TEAM_AWARD_DATA vf +0xc: a tail jump to 00402090.
  def(0x00403580, 0, null, (R, t) => { at(R, R.sp, 0x00402090, t); });
  // 00403070 (base award constructor; kind byte, word): vftable 00ab60cc,
  // +4 = the word, u8 +8 = the kind, +0xc = -1, two dates (+0x10, +0x18:
  // vftable 00ab53bc, 0, 1900). Returns this.
  def(0x00403070, 2, 'u32', (R, t, kind, w) => {
    const m = R.m;
    t = u32(t);
    m.w32(t, 0x00ab60cc); m.w32(u32(t + 0xc), 0xffffffff);
    m.w32(u32(t + 0x10), VT_DATE0); m.w16(u32(t + 0x16), 0x76c); m.w16(u32(t + 0x14), 0);
    m.w16(u32(t + 0x1e), 0x76c); m.w16(u32(t + 0x1c), 0); m.w32(u32(t + 0x18), VT_DATE0);
    m.w8(u32(t + 8), kind & 0xff); m.w32(u32(t + 4), u32(w));
    return t;
  });
  // 0040ae20 (an array object): +4 = 0, u16 +8 / +0xc = 0, vftable
  // 00ab6960, then its vf +0x18 (1, 1) called through the vftable's slot in
  // memory (00ab6978), u16 +0x10 = -1. Returns this.
  def(0x0040ae20, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(t + 4), 0); m.w16(u32(t + 8), 0); m.w16(u32(t + 0xc), 0);
    m.w32(t, 0x00ab6960);
    at(R, u32(E - 0x20), m.u32(0x00ab6978), t, 1, 1);
    m.w16(u32(t + 0x10), 0xffff);
    return t;
  });
  // 0040bff0 YEAR_AWARD_DATA constructor (kind 1, 0x38 bytes): +0xc = -1,
  // two dates (+0x10, +0x18), u8 +8 = 1, +4 = 0, vftable 00ab6af0, the array
  // at +0x20 (0040ae20), +0x34 = 0. Returns this.
  def(0x0040bff0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(t + 0xc), 0xffffffff); m.w16(u32(t + 0x14), 0);
    m.w32(u32(t + 0x10), VT_DATE0); m.w16(u32(t + 0x16), 0x76c);
    m.w32(u32(t + 0x18), VT_DATE0); m.w16(u32(t + 0x1e), 0x76c); m.w16(u32(t + 0x1c), 0);
    m.w8(u32(t + 8), 1); m.w32(u32(t + 4), 0);
    m.w32(t, 0x00ab6af0);
    at(R, u32(E - 0x1c), 0x0040ae20, u32(t + 0x20));
    m.w32(u32(t + 0x34), 0);
    return t;
  });
  // 00402360 GOAL_AWARD_DATA vf +0xc: vf +0x18 (1, 1) of the arrays at
  // +0x20 and +0x30.
  def(0x00402360, 0, null, (R, t) => {
    const E = R.sp;
    vat(R, u32(E - 0x10), u32(t + 0x20), 0x18, 1, 1);
    vat(R, u32(E - 0x10), u32(t + 0x30), 0x18, 1, 1);
  });
  // 0095b240 YEAR_GOAL_AWARD_DATA vf +0xc: vf +0x18 (1, 1) of the array at
  // +0x20 only.
  def(0x0095b240, 0, null, (R, t) => { vat(R, u32(R.sp - 0xc), u32(t + 0x20), 0x18, 1, 1); });
  // 005d5090 / 005d51d0 (kinds 3 and 4, 0x40 bytes): the base (00403070
  // with the kind and 0), vftable 00bed1c0 / 00bed1ec, two arrays (+0x20
  // vftable 00bed00c, +0x30 vftable 00bed03c; +4 = 0, u16 +8 / +0xc = 0),
  // then the reset vf +0xc called directly (00402360 / 0095b240). Returns
  // this.
  function goalAward(kind, vt, reset) {
    return (R, t) => {
      const m = R.m, E = R.sp, S = u32(E - 0x18);
      t = u32(t);
      at(R, u32(S - 0xc), 0x00403070, t, kind, 0);
      m.w32(t, vt);
      m.w32(u32(t + 0x24), 0); m.w16(u32(t + 0x28), 0); m.w16(u32(t + 0x2c), 0); m.w32(u32(t + 0x20), 0x00bed00c);
      m.w32(u32(t + 0x34), 0); m.w16(u32(t + 0x38), 0); m.w16(u32(t + 0x3c), 0); m.w32(u32(t + 0x30), 0x00bed03c);
      at(R, u32(S - 4), reset, t);
      return t;
    };
  }
  def(0x005d5090, 0, 'u32', goalAward(3, 0x00bed1c0, 0x00402360));
  def(0x005d51d0, 0, 'u32', goalAward(4, 0x00bed1ec, 0x0095b240));
  // 00459740 TEAM_AWARD_DATA constructor (kind 2, 0x498 bytes): the base
  // (00403070 with 2 and 0), vftable 00ae3ddc, two dates (+0x20, +0x28),
  // 0x17 AWARD_PERSON entries at +0x30 (vector constructor 00a400ac with
  // 00402dc0), the array at +0x480 (0040ae20), then the reset 00403580.
  // Returns this.
  def(0x00459740, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14);
    t = u32(t);
    at(R, u32(S - 0xc), 0x00403070, t, 2, 0);
    m.w32(t, 0x00ae3ddc);
    m.w32(u32(t + 0x20), VT_DATE0); m.w16(u32(t + 0x26), 0x76c); m.w16(u32(t + 0x24), 0);
    m.w32(u32(t + 0x28), VT_DATE0); m.w16(u32(t + 0x2e), 0x76c); m.w16(u32(t + 0x2c), 0);
    at(R, u32(S - 0x18), 0x00a400ac, 0, u32(t + 0x30), 0x30, 0x17, 0x00402dc0, 0x0081afc0);
    at(R, u32(S - 4), 0x0040ae20, u32(t + 0x480));
    at(R, u32(S - 4), 0x00403580, t);
    return t;
  });
  // W1-Z2: the award of kind 0 (0x278 bytes) and the 0x24-byte goal award
  // entry read, reached on saves past 222.
  // 004020f0 (no arguments): the 12 AWARD_PERSON entries at +0x20 (0x30
  // bytes each) reset as 00402090 does (vftables kept).
  def(0x004020f0, 0, null, (R, t) => {
    for (let i = 0; i < 0xc; i++) awardEntry(R.m, u32(t + 0x20 + 0x30 * i), false);
  });
  // 004035d0 (kind 0's vf +0xc): 004020f0 (entered at E-8), then vf +0x18
  // (1, 1) of the array at +0x260 (E-0x10).
  def(0x004035d0, 0, null, (R, t) => {
    const E = R.sp;
    t = u32(t);
    at(R, u32(E - 8), 0x004020f0, t);
    vat(R, u32(E - 0x10), u32(t + 0x260), 0x18, 1, 1);
  });
  // 005d4ae0 (the kind 0 constructor, 0x278 bytes): the base (00403070
  // with 0 and 0, entered at E-0x20), vftable 00becfe0, 12 AWARD_PERSON
  // entries at +0x20 (00a400ac with 00402dc0, E-0x2c), the array at +0x260
  // (0040ae20, E-0x18), then the reset 004035d0 called directly (E-0x18).
  // The frame keeps this at E-0x10. Returns this.
  def(0x005d4ae0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(E - 0x10), t);
    at(R, u32(E - 0x20), 0x00403070, t, 0, 0);
    m.w32(t, 0x00becfe0);
    at(R, u32(E - 0x2c), 0x00a400ac, 0, u32(t + 0x20), 0x30, 0xc, 0x00402dc0, 0x0081afc0);
    at(R, u32(E - 0x18), 0x0040ae20, u32(t + 0x260));
    at(R, u32(E - 0x18), 0x004035d0, t);
    return t;
  });
  // 00404ca0 (kind 0's vf +8; stream): the reset vf +0xc (entered at
  // E-0xc), the base read 00402020 (E-0x10; a failure returns its al),
  // the list at +0x260 (004036f0, E-0x14; its result not looked at), then
  // the 12 entries' vf +8 (E-0x14). True; false at the first failed entry.
  def(0x00404ca0, 1, 'u8', (R, t, s) => {
    const E = R.sp;
    t = u32(t); s = u32(s);
    vat(R, u32(E - 0xc), t, 0xc);
    const r = at(R, u32(E - 0x10), 0x00402020, t, s);
    if (!ok8(r)) return r & 0xff;
    at(R, u32(E - 0x14), 0x004036f0, u32(t + 0x260), s);
    for (let i = 0; i < 0xc; i++) if (!ok8(vat(R, u32(E - 0x14), u32(t + 0x20 + 0x30 * i), 8, s))) return 0;
    return 1;
  });
  // 0041b020 (the 0x14-byte entry of a goal award's second list):
  // vftable 00acedc0, three 0x24-byte goal award entries (operator new
  // entered at E-0x24; built inline as 00403da0 does, or 0) at +4, +8,
  // +0xc, u8 +0x10 = 0, u16 +0x12 = 2000. The frame keeps this at E-0x10;
  // edi is 1900 from the second new on. Returns this.
  def(0x0041b020, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(E - 0x10), t);
    m.w32(t, 0x00acedc0);
    for (let i = 0; i < 3; i++) {
      const p = u32(newAt(R, u32(E - 0x24), 0x24, i ? { esi: t, edi: 0x76c } : { esi: t }));
      if (p) {
        m.w32(u32(p + 0x1c), VT_DATE0);
        for (const k of [8, 0x14, 0]) m.w32(u32(p + k), 0);
        m.w8(u32(p + 4), 0);
        for (const k of [0xc, 0x10, 0x18]) m.w32(u32(p + k), 0);
        m.w16(u32(p + 0x22), 0x76c); m.w16(u32(p + 0x20), 0);
      }
      m.w32(u32(t + 4 + 4 * i), p);
    }
    m.w8(u32(t + 0x10), 0);
    m.w16(u32(t + 0x12), 0x7d0);
    return t;
  });
  // 0041ae60 (its vf +8; stream): the three entries read (004022a0,
  // entered at E-0x10), u8 +0x10, u16 +0x12 (009741e0). False at the
  // first failure.
  def(0x0041ae60, 1, 'u8', (R, t, s) => {
    const m = R.m, sp = u32(R.sp - 0x10);
    t = u32(t); s = u32(s);
    for (const k of [4, 8, 0xc]) if (!ok8(at(R, sp, 0x004022a0, m.u32(u32(t + k)), s))) return 0;
    if (!ok8(at(R, sp, RD_U8, s, u32(t + 0x10)))) return 0;
    return ok8(at(R, sp, 0x009741e0, s, u32(t + 0x12))) ? 1 : 0;
  });
  // 004022a0 (stream): read of a 0x24-byte goal award entry: u32 +0x14,
  // u32 +0, u8 +4 (entered at E-0x10), clubs +0xc and +0x10 (0073bf10),
  // a person +8 (00741360) (E-0x14), the date +0x1c (vf +0x10), u32 +0x18
  // (E-0x10). False at the first failure.
  def(0x004022a0, 1, 'u8', (R, t, s) => {
    const E = R.sp, a = u32(E - 0x10), b = u32(E - 0x14);
    t = u32(t); s = u32(s);
    if (!ok8(at(R, a, RD_U32, s, u32(t + 0x14)))) return 0;
    if (!ok8(at(R, a, RD_U32, s, t))) return 0;
    if (!ok8(at(R, a, RD_U8, s, u32(t + 4)))) return 0;
    if (!ok8(at(R, b, REF_DB, DB, u32(t + 0xc), s))) return 0;
    if (!ok8(at(R, b, REF_DB, DB, u32(t + 0x10), s))) return 0;
    if (!ok8(at(R, b, REF_PERSON, DB, u32(t + 8), s))) return 0;
    if (!ok8(vat(R, a, u32(t + 0x1c), 0x10, s))) return 0;
    return ok8(at(R, a, RD_U32, s, u32(t + 0x18))) ? 1 : 0;
  });

  // 00458790 (pointer array: data +4, u16 count +8, u16 room +0xc; value):
  // full: room + 10, the block resized with msvcr71 realloc (retrying
  // through the new handler 00973fe0 while it gives 0 for a size above 0).
  // The value stored at the count, which goes up by one. Returns the old
  // count (sign-extended).
  def(0x00458790, 1, 'u32', (R, a, v) => {
    const m = R.m, E = R.sp;
    a = u32(a);
    const c = m.u16(u32(a + 0xc));
    if (m.u16(u32(a + 8)) === c) {
      const old = m.u32(u32(a + 4));
      const n = (c + 10) & 0xffff;
      const bytes = u32(((n << 16) >> 16) << 2);
      m.w16(u32(a + 0xc), n);
      let q = u32(at(R, u32(E - 0x18), 0x00a3ff4c, null, old, bytes));
      while (q === 0 && bytes !== 0) {
        at(R, u32(E - 0x10), 0x00973fe0, 0x00eecc70);
        q = u32(at(R, u32(E - 0x18), 0x00a3ff4c, null, old, bytes));
      }
      m.w32(u32(a + 4), q);
    }
    const k = (m.u16(u32(a + 8)) << 16) >> 16;
    m.w32(u32(m.u32(u32(a + 4)) + k * 4), u32(v));
    m.w16(u32(a + 8), (m.u16(u32(a + 8)) + 1) & 0xffff);
    return u32(((m.u16(u32(a + 8)) << 16) >> 16) - 1);
  });

  // 00734ff0 (database; out, stream, table): out = 0; a text stream goes
  // to 0072fb10 (not reached: unported). Else a u16 index read into the
  // out argument's own stack slot (its high half stays): -1 is none (true),
  // below -1 false, at or past the table's count (+8 of the table's first
  // word) false, else out = 00404730 (the table's record). True (al).
  def(0x00734ff0, 3, 'u8', (R, db, out, s, tbl) => {
    const m = R.m, E = R.sp;
    out = u32(out); s = u32(s); tbl = u32(tbl);
    m.w32(out, 0);
    if (m.u8(u32(s + 8)) === 0) return at(R, u32(E - 0x14), 0x0072fb10, db, out, s, tbl);
    const r = at(R, u32(E - 0xc), RD_U16, s, u32(E + 4));
    if (!ok8(r)) return r & 0xffffff00;
    const v = (m.u16(u32(E + 4)) << 16) >> 16;
    if (v === -1) return 1;
    if (v < 0 || v >= (m.u32(u32(m.u32(tbl) + 8)) | 0)) return 0;
    m.w32(out, u32(at(R, u32(E - 0xc), 0x00404730, tbl, v)));
    return 1;
  });
  // 0073e660 (database; out, stream): out = 0; a binary stream (byte +8
  // set) reads through 00734ff0 with the table at the database's +0xc;
  // else the tail jump to 0073bc60 (the text form, not reached: unported).
  def(0x0073e660, 2, 'u8', (R, db, out, s) => {
    const m = R.m, E = R.sp;
    out = u32(out); s = u32(s);
    m.w32(out, 0);
    if (m.u8(u32(s + 8)) === 0) return at(R, E, 0x0073bc60, db, out, s);
    return at(R, u32(E - 0x14), 0x00734ff0, db, out, s, m.u32(u32(db + 0xc)));
  });
  // 0072c4a0 (database; object, stream): the object's +8 (-1 for none)
  // written as a u32.
  def(0x0072c4a0, 2, 'u8', (R, db, o, s) => {
    o = u32(o);
    return at(R, u32(R.sp - 8), W32, u32(s), o ? R.m.u32(u32(o + 8)) : 0xffffffff);
  });
  // 009744e0 (stream; a double by value): written as 8 bytes through the
  // stream's vf +0x20 from the argument's own slots. A stream whose +4 is
  // not 1 swaps the bytes first (009740f0, not reached: unported).
  def(0x009744e0, 2, 'u8', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    if (m.u32(u32(s + 4)) !== 1) throw new Error('009744e0: byte-swapped double (009740f0) not ported');
    return vat(R, u32(E - 0x10), s, 0x20, u32(E + 4), 8);
  });

  // 004047f0 AWARD_PERSON read (stream): a u32 read into the slot the
  // constructor's ecx was pushed to (-1 first). -2: the person reference
  // (00741360), club (0073bf10), +0xc (0073e660), u8 +0x10 / +0x11, nine
  // u16 +0x12..+0x22, the double +0x28 (009742f0); al. Other values: the
  // older form (004047b0 for an index of 0 or more, else 0, into +4;
  // 00731520 / 00731590 / 00731600 reading into the stream argument's own
  // slot; then +8, +0xc and the same plain fields; eax 1): not reached on
  // the saves seen, its callees unported.
  def(0x004047f0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0xc);
    t = u32(t); s = u32(s);
    const L = u32(E - 4);
    m.w32(L, 0xffffffff);
    let r = at(R, u32(S - 8), RD_U32, s, L);
    if (!ok8(r)) return r & 0xffffff00;
    const v = m.u32(L) | 0;
    const tail = () => {
      for (const k of [0x10, 0x11]) { r = at(R, u32(S - 8), RD_U8, s, u32(t + k)); if (!ok8(r)) return false; }
      for (let k = 0x12; k <= 0x22; k += 2) { r = at(R, u32(S - 8), RD_U16, s, u32(t + k)); if (!ok8(r)) return false; }
      r = at(R, u32(S - 8), 0x009742f0, s, u32(t + 0x28));
      return ok8(r);
    };
    if (v === -2) {
      for (const [fn, k] of [[REF_PERSON, 4], [REF_DB, 8], [0x0073e660, 0xc]]) {
        r = at(R, u32(S - 0xc), fn, DB, u32(t + k), s);
        if (!ok8(r)) return r & 0xffffff00;
      }
      return tail() ? (r & 0xffffff00 | 1) >>> 0 : r & 0xffffff00;
    }
    const p = v >= 0 ? u32(at(R, u32(S - 8), 0x004047b0, DB, v)) : 0;
    m.w32(u32(t + 4), p);
    for (const fn of [0x00731520, 0x00731590, 0x00731600]) {
      if (!ok8(at(R, u32(S - 0xc), fn, DB, u32(E + 4), s))) return 0;
    }
    if (!ok8(at(R, u32(S - 0xc), REF_DB, DB, u32(t + 8), s))) return 0;
    if (!ok8(at(R, u32(S - 0xc), 0x0073e660, DB, u32(t + 0xc), s))) return 0;
    return tail() ? 1 : 0;
  });
  // 004036f0 (a list of award entries; stream): u16 +0x10, then a u16
  // count into the slot of the pushed ecx (cleared first); per entry a new
  // AWARD_PERSON (0x30 bytes, built inline as 00402dc0), read by its vf +8
  // and appended by the list's vf +4. A failed read leaks the entry: false.
  def(0x004036f0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    const L = u32(E - 4), sp = u32(E - 0x18), sp2 = u32(E - 0x1c);
    m.w32(L, 0);
    let r = at(R, sp, RD_U16, s, u32(t + 0x10));
    if (!ok8(r)) return r & 0xffffff00;
    r = at(R, sp, RD_U16, s, L);
    if (!ok8(r)) return r & 0xffffff00;
    for (let i = 0; ((i << 16) >> 16) < ((m.u16(L) << 16) >> 16); i = (i + 1) & 0xffff) {
      const p = u32(newAt(R, sp2, 0x30));
      if (!p) throw new Error('004036f0: operator new gave 0 (the original crashes)');
      awardEntry(m, p);
      r = vat(R, sp2, p, 8, s);
      if (!ok8(r)) return r & 0xffffff00;
      vat(R, sp2, t, 4, p);
    }
    return 1;
  });
  // 00402020 AWARD_DATA read (stream): +4 (0073e660), u8 +8, u32 +0xc, the
  // dates +0x10 and +0x18 (their vf +0x10). eax 1, or 0 at the first
  // failure.
  def(0x00402020, 1, 'u32', (R, t, s) => {
    const E = R.sp, S = u32(E - 8);
    t = u32(t); s = u32(s);
    if (!ok8(at(R, u32(S - 0xc), 0x0073e660, DB, u32(t + 4), s))) return 0;
    if (!ok8(at(R, u32(S - 8), RD_U8, s, u32(t + 8)))) return 0;
    if (!ok8(at(R, u32(S - 8), RD_U32, s, u32(t + 0xc)))) return 0;
    if (!ok8(vat(R, u32(S - 8), u32(t + 0x10), 0x10, s))) return 0;
    if (!ok8(vat(R, u32(S - 8), u32(t + 0x18), 0x10, s))) return 0;
    return 1;
  });
  // 004021a0 YEAR_AWARD_DATA vf +0xc: the history at +0x34, if any, has its
  // two arrays reset (vf +0x18 (1, 1)), u16 +0x24 and +0x28 cleared, and is
  // deleted (vf +0 with 1); +0x34 = 0.
  def(0x004021a0, 0, null, (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 8);
    t = u32(t);
    const h = m.u32(u32(t + 0x34));
    if (h === 0) return;
    vat(R, u32(S - 0xc), u32(h + 4), 0x18, 1, 1);
    vat(R, u32(S - 0xc), u32(h + 0x14), 0x18, 1, 1);
    m.w16(u32(h + 0x24), 0); m.w32(u32(h + 0x28), 0);
    const c = m.u32(u32(t + 0x34));
    if (c) vat(R, u32(S - 8), c, 0, 1);
    m.w32(u32(t + 0x34), 0);
  });
  // 0040cb30 YEAR_AWARD_HISTORY constructor (0x2c bytes; word, u16):
  // vftable 00ab6b1c, two arrays (+4 vftable 00ab6a20, +0x14 vftable
  // 00ab6a50; +4 = 0, u16 +8 / +0xc = 0) reset (vf +0x18 (1, 1)), u16 +0x24
  // = the second argument, +0x28 = the first. Returns this.
  def(0x0040cb30, 2, 'u32', (R, t, a, b) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18);
    t = u32(t);
    m.w32(t, 0x00ab6b1c);
    m.w32(u32(t + 8), 0); m.w16(u32(t + 0xc), 0); m.w16(u32(t + 0x10), 0); m.w32(u32(t + 4), 0x00ab6a20);
    m.w32(u32(t + 0x18), 0); m.w16(u32(t + 0x1c), 0); m.w16(u32(t + 0x20), 0); m.w32(u32(t + 0x14), 0x00ab6a50);
    vat(R, u32(S - 0xc), u32(t + 4), 0x18, 1, 1);
    vat(R, u32(S - 0xc), u32(t + 0x14), 0x18, 1, 1);
    m.w16(u32(t + 0x24), b & 0xffff);
    m.w32(u32(t + 0x28), u32(a));
    return t;
  });
  // 004038d0 YEAR_AWARD_HISTORY read (stream): both arrays reset, u16 +0x24
  // and +0x28 cleared, then read: u16 +0x24, +0x28 (0073e660), a u16 count
  // (the frame's E-8, cleared first) of AWARD_PERSON entries (00402dc0, vf
  // +8; a failed one deleted, vf +0 with 1) appended to +0x14, then a u16
  // count of 0xc-byte triples (person 00741360, +4 0073e660, person +8;
  // a failed one freed) appended to +4. al.
  def(0x004038d0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18);
    t = u32(t); s = u32(s);
    const A = u32(t + 4), B = u32(t + 0x14), N = u32(E - 8);
    m.w32(u32(E - 4), A);
    vat(R, u32(S - 0xc), A, 0x18, 1, 1);
    vat(R, u32(S - 0xc), B, 0x18, 1, 1);
    m.w16(u32(t + 0x24), 0); m.w32(u32(t + 0x28), 0);
    let r = at(R, u32(S - 8), RD_U16, s, u32(t + 0x24));
    if (!ok8(r)) return r & 0xffffff00;
    r = at(R, u32(S - 0xc), 0x0073e660, DB, u32(t + 0x28), s);
    if (!ok8(r)) return r & 0xffffff00;
    m.w32(N, 0);
    r = at(R, u32(S - 8), RD_U16, s, N);
    if (!ok8(r)) return r & 0xffffff00;
    for (let i = 0; ((i << 16) >> 16) < ((m.u16(N) << 16) >> 16); i = (i + 1) & 0xffff) {
      const p0 = u32(newAt(R, u32(S - 8), 0x30));
      const p = p0 ? u32(at(R, u32(S - 4), 0x00402dc0, p0)) : 0;
      r = vat(R, u32(S - 8), p, 8, s);
      if (!ok8(r)) { r = vat(R, u32(S - 8), p, 0, 1); return r & 0xffffff00; }
      vat(R, u32(S - 8), B, 4, p);
    }
    r = at(R, u32(S - 8), RD_U16, s, N);
    if (!ok8(r)) return r & 0xffffff00;
    for (let i = 0; ((i << 16) >> 16) < ((m.u16(N) << 16) >> 16); i = (i + 1) & 0xffff) {
      const p = u32(newAt(R, u32(S - 8), 0xc));
      if (p) { m.w32(p, 0); m.w32(u32(p + 4), 0); m.w32(u32(p + 8), 0); }
      const fail = () => { const x = at(R, u32(S - 8), FREE, null, p); return x & 0xffffff00; };
      r = at(R, u32(S - 0xc), REF_PERSON, DB, p, s);
      if (!ok8(r)) return fail();
      r = at(R, u32(S - 0xc), 0x0073e660, DB, u32(p + 4), s);
      if (!ok8(r)) return fail();
      r = at(R, u32(S - 0xc), REF_PERSON, DB, u32(p + 8), s);
      if (!ok8(r)) return fail();
      vat(R, u32(S - 8), m.u32(u32(E - 4)), 4, p);
    }
    return 1;
  });
  // 0040cd70 YEAR_AWARD_DATA read (stream): its reset (vf +0xc), the base
  // read (00402020), a flag byte (the frame's E-0xd, cleared first); set: a
  // history at +0x34 (a new 0x2c-byte 0040cb30 with +4 and 10, its pointer
  // kept in the stream argument's slot; one already there goes to
  // 00401560, not reached: unported) read by its vf +8. al.
  def(0x0040cd70, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18);
    t = u32(t); s = u32(s);
    vat(R, u32(S - 4), t, 0xc);
    let r = at(R, u32(S - 8), 0x00402020, t, s);
    if (!ok8(r)) return r & 0xffffff00;
    const F = u32(S + 0xb);
    m.w8(F, 0);
    r = at(R, u32(S - 8), RD_U8, s, F);
    if (!ok8(r)) return r & 0xffffff00;
    if (m.u8(F) === 0) return (r & 0xffffff00 | 1) >>> 0;
    if (m.u32(u32(t + 0x34)) === 0) {
      const p = u32(newAt(R, u32(S - 8), 0x2c));
      m.w32(u32(E + 4), p);
      m.w32(u32(t + 0x34), p ? u32(at(R, u32(S - 0xc), 0x0040cb30, p, m.u32(u32(t + 4)), 0xa)) : 0);
    } else at(R, u32(S - 4), 0x00401560, m.u32(u32(t + 0x34)));
    r = vat(R, u32(S - 8), m.u32(u32(t + 0x34)), 8, s);
    return ok8(r) ? (r & 0xffffff00 | 1) >>> 0 : r & 0xffffff00;
  });
  // 00404ba0 TEAM_AWARD_DATA read (stream): its reset (vf +0xc), the base
  // read (00402020), the dates +0x20 / +0x28 (vf +0x10), the 0x17 entries
  // at +0x30 (each its vf +8), then the list at +0x480 (004036f0), whose
  // answer is not looked at. al.
  def(0x00404ba0, 1, 'u8', (R, t, s) => {
    const E = R.sp, S = u32(E - 8);
    t = u32(t); s = u32(s);
    vat(R, u32(S - 4), t, 0xc);
    let r = at(R, u32(S - 8), 0x00402020, t, s);
    if (!ok8(r)) return r & 0xffffff00;
    for (const k of [0x20, 0x28]) {
      r = vat(R, u32(S - 8), u32(t + k), 0x10, s);
      if (!ok8(r)) return r & 0xffffff00;
    }
    for (let i = 0; i < 0x17; i++) {
      r = vat(R, u32(S - 0x14), u32(t + 0x30 * (i + 1)), 8, s);
      if (!ok8(r)) return r & 0xffffff00;
    }
    r = at(R, u32(S - 0x14), 0x004036f0, u32(t + 0x480), s);
    return (r & 0xffffff00 | 1) >>> 0;
  });
  // 00403da0 GOAL_AWARD_DATA read (stream; kinds 3 and 4): the base read
  // (00402020), then a u16 count (the frame's E-0x18, cleared first) of
  // 0x24-byte entries (built inline, read by 004022a0) appended to +0x20,
  // and a u16 count of 0x14-byte entries (0041b020, read by vf +8) appended
  // to +0x30. al. The entry reads are not reached on the saves seen
  // (counts 0): unported.
  def(0x00403da0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c);
    t = u32(t); s = u32(s);
    m.w32(u32(S + 8), t);
    let r = at(R, u32(S - 8), 0x00402020, t, s);
    if (!ok8(r)) return r & 0xffffff00;
    const N = u32(E - 0x18), S2 = u32(S - 0xc);
    m.w32(N, 0);
    r = at(R, u32(S - 0xc), RD_U16, s, N);
    if (!ok8(r)) return r & 0xffffff00;
    for (let i = 0; ((i << 16) >> 16) < ((m.u16(N) << 16) >> 16); i = (i + 1) & 0xffff) {
      const p = u32(newAt(R, u32(S2 - 8), 0x24));
      if (p) {
        m.w32(u32(p + 0x1c), VT_DATE0);
        for (const k of [8, 0x14, 0, 0xc, 0x10, 0x18]) m.w32(u32(p + k), 0);
        m.w8(u32(p + 4), 0); m.w16(u32(p + 0x22), 0x76c); m.w16(u32(p + 0x20), 0);
      }
      r = at(R, u32(S2 - 8), 0x004022a0, p, s);
      if (!ok8(r)) return r & 0xffffff00;
      vat(R, u32(S2 - 8), u32(t + 0x20), 4, p);
    }
    r = at(R, u32(S2 - 8), RD_U16, s, N);
    if (!ok8(r)) return r & 0xffffff00;
    for (let i = 0; ((i << 16) >> 16) < ((m.u16(N) << 16) >> 16); i = (i + 1) & 0xffff) {
      const p0 = u32(newAt(R, u32(S2 - 8), 0x14));
      const p = p0 ? u32(at(R, u32(S2 - 4), 0x0041b020, p0)) : 0;
      r = vat(R, u32(S2 - 8), p, 8, s);
      if (!ok8(r)) return r & 0xffffff00;
      vat(R, u32(S2 - 8), u32(t + 0x30), 4, p);
    }
    return 1;
  });

  // -- the record sizes of the two award files (worked out once) ------------------
  // The three size functions write a blank record to a member of the folder
  // 009800e0 makes from 00eee4e0 (file type 00ab6258, version 1, mode 4),
  // keep the stream position after the write in a global (-1 until then),
  // close the stream, remove the member and clean up. Cannot open: an error
  // line, the clean-up, 0 (the global stays -1).
  // the open: 0, 1, 4 pushed at S-4..S-0xc, a FILE_TYPE (type 00ab6258) at
  // S-0x1c (its address kept at ftPtr), 009750a0 entered at S-0x28. al.
  function openSized(R, S, FS, NAME, F, ftPtr) {
    const m = R.m;
    m.w32(u32(S - 4), 0); m.w32(u32(S - 8), 1); m.w32(u32(S - 0xc), 4);
    const ft = u32(S - 0x1c);
    m.w32(ftPtr, ft);
    m.w32(ft, VT_FILE_TYPE0);
    m.w32(ft, VT_FILE_TYPE);
    at(R, u32(S - 0x24), FT_INIT, ft, 0x00ab6258);
    m.w32(u32(S - 0x20), NAME); m.w32(u32(S - 0x24), F);
    const sp = R.sp;
    R.sp = u32(S - 0x28);
    try { return R.call(FS_OPEN, FS, F, NAME, ft, 4, 1, 0) & 0xff; } finally { R.sp = sp; }
  }
  // after the write: the position kept at G, the stream closed, a FILE_TYPE
  // at FT2 (00401090 entered at S-8) and the member removed (00980720 at
  // S-0xc)
  function sizedDone(R, S, FS, NAME, F, FT2, G) {
    const m = R.m;
    m.w32(G, at(R, u32(S - 4), FS_POS, FS));
    at(R, u32(S - 4), FS_CLOSE, FS);
    m.w32(FT2, VT_FILE_TYPE);
    at(R, u32(S - 8), FT_INIT, FT2, 0x00ab6258);
    at(R, u32(S - 0xc), MEMBER_REMOVE, F, NAME, FT2);
  }
  // 00402e10 (no arguments): an AWARD_PERSON entry's size, kept at
  // 00d0baac. The blank entry (as 00402dc0, at S+8) is written by its vf +4
  // after its fields are cleared again; the clean-up sets the vftables of
  // the FILE_TYPE, the name and the entry to 00ab534c.
  def(0x00402e10, 0, 'u32', (R) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4dc), G = 0x00d0baac;
    if (m.u32(G) !== 0xffffffff) return m.u32(G);
    const F = u32(S + 0x38), FS = u32(S + 0x94), NAME = u32(S + 0x58), REC = u32(S + 8), FT2 = u32(S + 0x44);
    at(R, u32(S - 8), FOLDER_OF, F, 0x00eee4e0);
    at(R, u32(S - 4), FS_CTOR, FS);
    awardEntry(m, REC);
    at(R, u32(S - 8), SET_NAME, NAME, 0x00ab6260);
    const ok = openSized(R, S, FS, NAME, F, u32(S + 0x54));
    if (!ok) {
      at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00ab6224, 0);
      m.w32(NAME, VT_FILE_TYPE0); m.w32(REC, VT_FILE_TYPE0);
      at(R, u32(S - 4), FS_DTOR, FS);
      at(R, u32(S - 4), TEXT_FREE, F);
      return 0;
    }
    awardEntry(m, REC, false);
    vat(R, u32(S - 8), REC, 4, FS);
    sizedDone(R, S, FS, NAME, F, FT2, G);
    m.w32(FT2, VT_FILE_TYPE0); m.w32(NAME, VT_FILE_TYPE0); m.w32(REC, VT_FILE_TYPE0);
    at(R, u32(S - 4), FS_DTOR, FS);
    at(R, u32(S - 4), TEXT_FREE, F);
    return m.u32(G);
  });
  // 004030c0 (no arguments): a base award's size, kept at 00d0bab0. The
  // blank record at S+0x10 (vftable 00ab60cc, +0xc = -1, two dates, +4 = 0,
  // u8 +8 = -1; the kind and word set again before the write) is written by
  // its vf +4; the clean-up sets the dates' vftables back too.
  def(0x004030c0, 0, 'u32', (R) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4d4), G = 0x00d0bab0;
    if (m.u32(G) !== 0xffffffff) return m.u32(G);
    const F = u32(S + 0x30), FS = u32(S + 0x8c), NAME = u32(S + 0x50), REC = u32(S + 0x10), FT2 = u32(S + 0x3c);
    at(R, u32(S - 8), FOLDER_OF, F, 0x00eee4e0);
    at(R, u32(S - 4), FS_CTOR, FS);
    m.w32(REC, 0x00ab60cc); m.w32(u32(REC + 0xc), 0xffffffff);
    m.w32(u32(REC + 0x10), VT_DATE0); m.w16(u32(REC + 0x16), 0x76c); m.w16(u32(REC + 0x14), 0);
    m.w32(u32(REC + 0x18), VT_DATE0); m.w16(u32(REC + 0x1e), 0x76c); m.w16(u32(REC + 0x1c), 0);
    m.w32(u32(REC + 4), 0); m.w8(u32(REC + 8), 0xff);
    at(R, u32(S - 8), SET_NAME, NAME, 0x00ab626c);
    const ok = openSized(R, S, FS, NAME, F, u32(S + 0x4c));
    const cleanUp = () => {
      m.w32(NAME, VT_FILE_TYPE0);
      m.w32(u32(REC + 0x18), VT_DATE0); m.w32(u32(REC + 0x10), VT_DATE0); m.w32(REC, VT_FILE_TYPE0);
      at(R, u32(S - 4), FS_DTOR, FS);
      at(R, u32(S - 4), TEXT_FREE, F);
    };
    if (!ok) {
      at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00ab6224, 0);
      cleanUp();
      return 0;
    }
    m.w32(u32(REC + 4), 0); m.w8(u32(REC + 8), 0xff);
    vat(R, u32(S - 8), REC, 4, FS);
    sizedDone(R, S, FS, NAME, F, FT2, G);
    m.w32(FT2, VT_FILE_TYPE0);
    cleanUp();
    return m.u32(G);
  });
  // 00403560 (no arguments): a TEAM_AWARD_DATA record's size: 0x17 entry
  // sizes (00402e10) + 8 + the base size (004030c0).
  def(0x00403560, 0, 'u32', (R) => {
    const sp = u32(R.sp - 8);
    const a = u32(at(R, sp, 0x00402e10, null));
    const b = u32(at(R, sp, 0x004030c0, null));
    return u32(Math.imul(a, 0x17) + 8 + b);
  });
  // 00402b00 (an entry of the history's three: 0x1c bytes; reached only
  // through 00a400ac): vftable 00ab6218, +4..+0x18 = 0. Returns this.
  def(0x00402b00, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w32(t, 0x00ab6218);
    for (let k = 4; k <= 0x18; k += 4) m.w32(u32(t + k), 0);
    return t;
  });
  // 0040cff0 (the 0x60-byte year-award history record): the three
  // entries' fields (+4..+0x18 of each, from +4, 0x1c apart) cleared, u16
  // +0x58 and +0x5c = 0. eax is this + 0x60.
  def(0x0040cff0, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    for (let i = 0; i < 3; i++) for (let k = 0; k < 0x18; k += 4) m.w32(u32(t + 8 + 0x1c * i + k), 0);
    m.w16(u32(t + 0x58), 0); m.w32(u32(t + 0x5c), 0);
    return u32(t + 0x60);
  });
  // 00402b20 (constructor of that record): vftable 00ab5eac, the three
  // entries at +4 (vector constructor 00a400ac with 00402b00), cleared
  // (0040cff0). Returns this.
  // Both keep the frame of the original (the exception record in fs:[0], esi):
  // the library's own frame below copies fs:[0], and later messages have
  // bytes of it that they never set.
  function framed(R, t, handler, f) {
    const m = R.m, E = R.sp, TEB = 0x0efe0000, was = R.regs;
    const fs = !!m.segments && m.segments.some(g => g.base === TEB);
    if (!E) return f(E);
    m.w32(u32(E - 4), 0xffffffff); m.w32(u32(E - 8), handler);
    if (fs) { m.w32(u32(E - 0xc), m.u32(TEB)); m.w32(TEB, u32(E - 0xc)); }
    B.saveReg(R, u32(E - 0x14), 'esi');
    m.w32(u32(E - 0x10), t); m.w32(u32(E - 4), 0);
    R.regs = Object.assign({}, was, { esi: t });
    try { return f(E); } finally { R.regs = was; if (fs) m.w32(TEB, m.u32(u32(E - 0xc))); }
  }
  def(0x00402b20, 0, 'u32', (R, t) => framed(R, t = u32(t), 0x00a407de, E => {
    const S = u32(E - 0x14);
    R.m.w32(t, 0x00ab5eac);
    at(R, u32(S - 0x18), 0x00a400ac, 0, u32(t + 4), 0x1c, 3, 0x00402b00, 0x0081afc0);
    if (E) R.m.w8(u32(E - 4), 1);
    at(R, u32(S - 4), 0x0040cff0, t);
    return t;
  }));
  // 004019e0 (its destructor): vftable 00ab5eac, the entries destroyed
  // (00a3ffce with 0081afc0), vftable 00ab534c.
  def(0x004019e0, 0, null, (R, t) => { framed(R, t = u32(t), 0x00a407a8, E => {
    const S = u32(E - 0x14);
    R.m.w32(t, 0x00ab5eac);
    at(R, u32(S - 0x14), 0x00a3ffce, 0, u32(t + 4), 0x1c, 3, 0x0081afc0);
    R.m.w32(t, VT_FILE_TYPE0);
  }); });
  // 0040ce50 (an entry written; stream): +4's +8 (-1 for none) as a u32,
  // +8 / +0xc / +0x10 (0072c4a0), +0x14 (007388a0 with 0, 0), u32 +0x18.
  // eax 1, or 0 at the first failure.
  def(0x0040ce50, 1, 'u32', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 8);
    t = u32(t); s = u32(s);
    const p = m.u32(u32(t + 4));
    if (!ok8(at(R, u32(S - 8), W32, s, p ? m.u32(u32(p + 8)) : 0xffffffff))) return 0;
    for (const k of [8, 0xc, 0x10]) if (!ok8(at(R, u32(S - 0xc), 0x0072c4a0, DB, m.u32(u32(t + k)), s))) return 0;
    if (!ok8(at(R, u32(S - 0x14), 0x007388a0, DB, m.u32(u32(t + 0x14)), s, 0, 0))) return 0;
    if (!ok8(at(R, u32(S - 8), W32, s, m.u32(u32(t + 0x18))))) return 0;
    return 1;
  });
  // 0040cef0 (the history record written; stream): u16 +0x58, +0x5c
  // (0073bc20), the three entries (vf +4). al.
  def(0x0040cef0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 8);
    t = u32(t); s = u32(s);
    let r = at(R, u32(S - 8), W16, s, m.u16(u32(t + 0x58)));
    if (!ok8(r)) return r & 0xffffff00;
    r = at(R, u32(S - 0xc), 0x0073bc20, DB, m.u32(u32(t + 0x5c)), s);
    if (!ok8(r)) return r & 0xffffff00;
    for (let i = 0; i < 3; i++) {
      r = vat(R, u32(S - 0xc), u32(t + 4 + 0x1c * i), 4, s);
      if (!ok8(r)) return r & 0xffffff00;
    }
    return (r & 0xffffff00 | 1) >>> 0;
  });
  // 0040d020 (no arguments): the year-award history record's size, kept
  // at 00d0bf1c (the record 00402b20 at S+0x5c, cleared again by 0040cff0
  // before its vf +4 write, destroyed by 004019e0).
  def(0x0040d020, 0, 'u32', (R) => {
    const m = R.m, E = R.sp, S = u32(E - 0x504), G = 0x00d0bf1c;
    if (m.u32(G) !== 0xffffffff) return m.u32(G);
    const F = S, FS = u32(S + 0xbc), REC = u32(S + 0x5c), NAME = u32(S + 0x20), FT2 = u32(S + 0xc);
    at(R, u32(S - 8), FOLDER_OF, F, 0x00eee4e0);
    at(R, u32(S - 4), FS_CTOR, FS);
    at(R, u32(S - 4), 0x00402b20, REC);
    at(R, u32(S - 8), SET_NAME, NAME, 0x00ab6b30);
    const ok = openSized(R, S, FS, NAME, F, u32(S + 0x1c));
    if (!ok) {
      at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00ab6224, 0);
      m.w32(NAME, VT_FILE_TYPE0);
      at(R, u32(S - 4), 0x004019e0, REC);
      at(R, u32(S - 4), FS_DTOR, FS);
      at(R, u32(S - 4), TEXT_FREE, F);
      return 0;
    }
    at(R, u32(S - 4), 0x0040cff0, REC);
    vat(R, u32(S - 8), REC, 4, FS);
    sizedDone(R, S, FS, NAME, F, FT2, G);
    m.w32(FT2, VT_FILE_TYPE0); m.w32(NAME, VT_FILE_TYPE0);
    at(R, u32(S - 4), 0x004019e0, REC);
    at(R, u32(S - 4), FS_DTOR, FS);
    at(R, u32(S - 4), TEXT_FREE, F);
    return m.u32(G);
  });
  // 00401c40 AWARD_PERSON write (stream): -2, the person (0072c4d0 with
  // 0), the club (007388a0 with 0, 0), +0xc (0073bc20), u8 +0x10 / +0x11,
  // nine u16, then the double +0x28 pushed with fld / fstp and written by
  // 009744e0. al.
  def(0x00401c40, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 8);
    t = u32(t); s = u32(s);
    let r = at(R, u32(S - 8), W32, s, 0xfffffffe);
    if (!ok8(r)) return r & 0xffffff00;
    r = at(R, u32(S - 0x10), 0x0072c4d0, DB, m.u32(u32(t + 4)), s, 0);
    if (!ok8(r)) return r & 0xffffff00;
    r = at(R, u32(S - 0x14), 0x007388a0, DB, m.u32(u32(t + 8)), s, 0, 0);
    if (!ok8(r)) return r & 0xffffff00;
    r = at(R, u32(S - 0xc), 0x0073bc20, DB, m.u32(u32(t + 0xc)), s);
    if (!ok8(r)) return r & 0xffffff00;
    for (const k of [0x10, 0x11]) { r = at(R, u32(S - 8), W8, s, m.u8(u32(t + k))); if (!ok8(r)) return r & 0xffffff00; }
    for (let k = 0x12; k <= 0x22; k += 2) { r = at(R, u32(S - 8), W16, s, m.u16(u32(t + k))); if (!ok8(r)) return r & 0xffffff00; }
    const [lo, hi] = fldFstp(m.u32(u32(t + 0x28)), m.u32(u32(t + 0x2c)));
    r = at(R, u32(S - 0xc), 0x009744e0, s, lo, hi);
    return ok8(r) ? 1 : 0;
  });
  // 00401fb0 base award write (stream): +4 (0073bc20), u8 +8, u32 +0xc,
  // the dates +0x10 / +0x18 (vf +0xc). eax 1, or 0 at the first failure.
  def(0x00401fb0, 1, 'u32', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 8);
    t = u32(t); s = u32(s);
    if (!ok8(at(R, u32(S - 0xc), 0x0073bc20, DB, m.u32(u32(t + 4)), s))) return 0;
    if (!ok8(at(R, u32(S - 8), W8, s, m.u8(u32(t + 8))))) return 0;
    if (!ok8(at(R, u32(S - 8), W32, s, m.u32(u32(t + 0xc))))) return 0;
    if (!ok8(vat(R, u32(S - 8), u32(t + 0x10), 0xc, s))) return 0;
    if (!ok8(vat(R, u32(S - 8), u32(t + 0x18), 0xc, s))) return 0;
    return 1;
  });
  // 005d3940 / 005d3af0 (the award files' objects; 20 stack words): the
  // template of 00656a20 with the record size from 0040d020 (the history
  // file) / 00403560 (the team award file).
  def(0x005d3940, 20, 'u32', (R, t) => fileObject(R, t, 0x0040d020));
  def(0x005d3af0, 20, 'u32', (R, t) => fileObject(R, t, 0x00403560));

  // 005d5550 AWARD_MANAGER::load (folder). The member named at 00becdb8
  // opened (as the other manager loads; cannot open: an error line, the
  // stream closed again, false). From version 2 (the stream's u16 at
  // S+0x45a): the list at +8 reset (vf +0x18 (1, 1)); a u16 count (S+0x20,
  // cleared first) of awards, each a kind byte (S+0x13, -1 first) choosing
  // the object: 0 0x278 bytes (005d4ae0, not reached: unported), 1 0x38
  // (0040bff0), 2 0x498 (00459740), 3 / 4 0x40 (005d5090 / 005d51d0), other
  // kinds nothing; each read by its vf +8 (failed: deleted, vf +0 with 1,
  // false) and appended (vf +4 of the list). Then the two shortlists at
  // +0x18 and +0x2c (004036f0); the stream closed. A failure: the stream
  // destroyed, false. Before version 2 nothing is read and the stream is
  // not closed before it is destroyed. Then the two file objects: +0x40 a
  // new 0xac-byte 005d3940 (name 00bed2b0), +0x44 a new 005d3af0 (name
  // 00bed2a0), each with the folder text from 009800e0 on 00eee4e0 (freed
  // after; the flags word S+0x14) and a FILE_TYPE of type 00ab6258 by
  // value. The stream destroyed; true (al).
  def(0x005d5550, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4b4);
    t = u32(t);
    const FS = u32(S + 0x30), NAME = u32(S + 0x46c), FL = u32(S + 0x14);
    m.w32(FL, 0);
    at(R, u32(S - 4), FS_CTOR, FS);
    if (!openMember(R, S, FS, NAME, folder, 0x00becdb8)) {
      at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00bed2c0, 0);
      closeAgain(R, u32(S - 4), FS);
      return 0;
    }
    const fail = () => { const r = at(R, u32(S - 4), FS_DTOR, FS); return r & 0xffffff00; };
    if (m.u16(u32(S + 0x45a)) >= 2) {
      const LIST = u32(t + 8), N = u32(S + 0x20), K = u32(S + 0x13), I = u32(S + 0x1c);
      m.w8(K, 0xff);
      vat(R, u32(S - 0xc), LIST, 0x18, 1, 1);
      m.w32(N, 0);
      if (!ok8(at(R, u32(S - 8), RD_U16, FS, N))) return fail();
      m.w32(I, 0);
      if (((m.u16(N) << 16) >> 16) > 0) {
        do {
          if (!ok8(at(R, u32(S - 8), RD_U8, FS, K))) return fail();
          const kind = m.u8(K);
          const make = { 0: [0x278, 0x005d4ae0], 1: [0x38, 0x0040bff0], 2: [0x498, 0x00459740], 3: [0x40, 0x005d5090], 4: [0x40, 0x005d51d0] }[kind];
          if (make) {
            const o = u32(newAt(R, u32(S - 8), make[0]));
            m.w32(u32(S + 0x18), o);
            const p = o ? u32(at(R, u32(S - 4), make[1], o)) : 0;
            if (!ok8(vat(R, u32(S - 8), p, 8, FS))) {
              vat(R, u32(S - 8), p, 0, 1);
              return fail();
            }
            vat(R, u32(S - 8), LIST, 4, p);
          }
          m.w32(I, u32(m.u32(I) + 1));
        } while (((m.u16(I) << 16) >> 16) < ((m.u16(N) << 16) >> 16));
      }
      if (!ok8(at(R, u32(S - 8), 0x004036f0, u32(t + 0x18), FS))) return fail();
      if (!ok8(at(R, u32(S - 8), 0x004036f0, u32(t + 0x2c), FS))) return fail();
      at(R, u32(S - 4), FS_CLOSE, FS);
    }
    const TXT = u32(S + 0x24);
    for (const [k, fn, name, bit] of [[0x40, 0x005d3940, 0x00bed2b0, 1], [0x44, 0x005d3af0, 0x00bed2a0, 2]]) {
      const o = u32(newAt(R, u32(S - 8), 0xac));
      m.w32(u32(S + 0x18), o);
      let r = 0;
      if (o) {
        const ft = u32(S - 0x10);
        m.w32(u32(S + 0x1c), ft);
        m.w32(ft, VT_FILE_TYPE0);
        m.w32(ft, VT_FILE_TYPE);
        at(R, u32(S - 0x18), FT_INIT, ft, 0x00ab6258);
        const nm = u32(S - 0x4c);
        m.w32(u32(S + 0x20), nm);
        at(R, u32(S - 0x54), SET_NAME, nm, name);
        const txt = at(R, u32(S - 0x54), FOLDER_OF, TXT, 0x00eee4e0);
        m.w32(FL, bit === 1 ? 1 : (m.u32(FL) | 2) >>> 0);
        r = u32(at(R, u32(S - 0x54), fn, o, txt));
      }
      m.w32(u32(t + k), r);
      if (m.u32(FL) & bit) {
        if (bit === 1) m.w32(FL, (m.u32(FL) & ~1) >>> 0);
        at(R, u32(S - 4), TEXT_FREE, TXT);
      }
    }
    const r = at(R, u32(S - 4), FS_DTOR, FS);
    return (r & 0xffffff00 | 1) >>> 0;
  });

  // -- tactics (006a88d0): the leaf ports so far ----------------------------------
  // 005b78e0 (cdecl; a 64-bit mask lo, hi): the index of its lowest set bit
  // (0..63) in al, 0xff when none; the rest of eax is the caller's.
  def(0x005b78e0, 2, 'u8', (R, _, lo, hi) => {
    lo = u32(lo); hi = u32(hi);
    for (let i = 0; i < 32; i++) if ((lo >>> i) & 1) return i;
    for (let i = 0; i < 32; i++) if ((hi >>> i) & 1) return 32 + i;
    return 0xff;
  });
  // 008bf960 (cdecl; a 64-bit word at p, masks a / b / c (lo, hi each),
  // a byte flag): with ia, ib, ic the lowest-bit indexes (005b78e0, as
  // signed bytes), `inside` = ia <= ic <= ib, kept in the low byte of the
  // stack slot of a's lo (which held ib before). ia > ib: c's bits set.
  // Else the mask walks from a for ib - ia + 1 bits (a u8 count in the
  // frame's E-4): while a byte (E-5, 1 at first) is set, the flag is 0 and
  // the bit is set in p, that byte is cleared when `inside`; otherwise,
  // when `inside`, the bit is cleared in p. After: the byte still set, or
  // `inside` and the flag set: c's bits set in p.
  def(0x008bf960, 8, null, (R, _, p, aLo, aHi, bLo, bHi, cLo, cHi, flag) => {
    const m = R.m, E = R.sp;
    p = u32(p);
    const idx = (lo, hi, sp) => (at(R, u32(sp), 0x005b78e0, null, u32(lo), u32(hi)) << 24) >> 24;
    const ia = idx(aLo, aHi, E - 0x20);
    const ib = idx(bLo, bHi, E - 0x28);
    m.w8(u32(E + 8), ib & 0xff);
    m.w8(u32(E - 5), 1);
    const ic = idx(cLo, cHi, E - 0x30);
    const inside = ic >= ia && ic <= ib ? 1 : 0;
    m.w8(u32(E + 8), inside);
    const set = () => {
      m.w32(p, u32(m.u32(p) | u32(cLo)));
      m.w32(u32(p + 4), u32(m.u32(u32(p + 4)) | u32(cHi)));
    };
    if (ia > ib) { set(); return; }
    m.w32(u32(E - 4), (ib - ia + 1) & 0xff);
    let lo = u32(aLo), hi = u32(aHi);
    do {
      const w0 = m.u32(p), w1 = m.u32(u32(p + 4));
      if ((w0 & lo) >>> 0 === lo && (w1 & hi) >>> 0 === hi && m.u8(u32(E - 5)) !== 0 && (flag & 0xff) === 0) {
        if (m.u8(u32(E + 8)) !== 0) m.w8(u32(E - 5), 0);
      } else if (m.u8(u32(E + 8)) !== 0) {
        m.w32(p, u32(~lo & w0)); m.w32(u32(p + 4), u32(~hi & w1));
      }
      hi = u32((hi << 1) | (lo >>> 31)); lo = u32(lo << 1);
      m.w32(u32(E - 4), u32(m.u32(u32(E - 4)) - 1));
    } while (m.u32(u32(E - 4)) !== 0);
    if (m.u8(u32(E - 5)) !== 0 || (m.u8(u32(E + 8)) !== 0 && (flag & 0xff) !== 0)) set();
  });
  // 008c00b0 (no arguments): for each of the 11 player entries (from +0x6c,
  // 0x52 bytes apart) fifteen 008bf960 calls on its 64-bit word, with fixed
  // masks (the table below, in argument order after p), entered alternately
  // at E-0x2c and E-0x4c.
  const TAC_RULES = [
    [1, 0, 0x10, 0, 1, 0, 0], [0x800, 0, 0x4000, 0, 0x800, 0, 0],
    [0x1000000, 0, 0x2000000, 0, 0x1000000, 0, 0], [0x4000000, 0, 0x10000000, 0, 0x4000000, 0, 0],
    [0x20000000, 0, 0, 2, 0x20000000, 0, 0], [0, 0x100, 0, 0x200, 0, 0x100, 0],
    [0x80, 0, 0x400, 0, 0x80, 0, 0], [0, 4, 0, 8, 0, 4, 0],
    [0, 0x400, 0, 0x800, 0, 0x400, 0], [0, 0x10, 0, 0x20, 0, 0x10, 0],
    [0, 0x40, 0, 0x80, 0, 0x40, 0], [0x20, 0, 0x40, 0, 0x20, 0, 0],
    [0x40000, 0, 0x800000, 0, 0x800000, 0, 0], [0x8000, 0, 0x20000, 0, 0x8000, 0, 0],
    [0, 0x1000, 0, 0x8000, 0, 0x1000, 0],
  ];
  def(0x008c00b0, 0, null, (R, t) => {
    const E = R.sp;
    for (let i = 0; i < 11; i++) {
      const p = u32(t + 0x6c + 0x52 * i);
      TAC_RULES.forEach((a, k) => at(R, u32(E - (k & 1 ? 0x4c : 0x2c)), 0x008bf960, null, p, ...a));
    }
  });
  // 008be6c0 PLAYER_TACTICS constructor (0x52 bytes): vftable 00c41ab0,
  // +4..+0x33 cleared, u16 +0x34 / +0x36 / +0x38 and u8 +0x3a / +0x3b = 0,
  // +0x3c..+0x48 = 0, u8 +0x4c / +0x4d / +0x4e / +0x4f = -1, u8 +0x50 = 1
  // (+0x51 not written). Returns this.
  def(0x008be6c0, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w32(t, 0x00c41ab0);
    for (let k = 4; k < 0x34; k += 4) m.w32(u32(t + k), 0);
    for (const k of [0x34, 0x36, 0x38]) m.w16(u32(t + k), 0);
    m.w8(u32(t + 0x3a), 0); m.w8(u32(t + 0x3b), 0);
    for (const k of [0x3c, 0x40, 0x44, 0x48]) m.w32(u32(t + k), 0);
    for (const k of [0x4c, 0x4d, 0x4e, 0x4f]) m.w8(u32(t + k), 0xff);
    m.w8(u32(t + 0x50), 1);
    return t;
  });
  // 008bc2d0 PLAYER_TACTICS::read (stream): 2 x 3 x 4 byte pairs (+4 on,
  // counters in the frame: E-5, E-6 and E-4 = 3 x the first), u16 +0x34 /
  // +0x36, u8 +0x3b, 8 bytes +0x3c (00974330), u8 +0x4d / +0x4c, 8 bytes
  // +0x44, u8 +0x4e / +0x4f / +0x50. al.
  def(0x008bc2d0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18), sp = u32(S - 8);
    t = u32(t); s = u32(s);
    let r;
    const rd = (fn, k) => { r = at(R, sp, fn, s, u32(t + k)); return ok8(r); };
    m.w8(u32(E - 5), 0);
    for (let i = 0; i < 2; i++) {
      m.w8(u32(E - 5), i);
      m.w8(u32(E - 6), 0);
      m.w32(u32(E - 4), i * 3);
      for (let j = 0; j < 3; j++) {
        m.w8(u32(E - 6), j);
        for (let k = 0; k < 4; k++) {
          const x = (i * 3 + j) * 4 + k;
          if (!rd(RD_U8, x * 2 + 4) || !rd(RD_U8, x * 2 + 5)) return r & 0xffffff00;
        }
      }
      m.w8(u32(E - 6), 3);
    }
    m.w8(u32(E - 5), 2);
    for (const [fn, k] of [[RD_U16, 0x34], [RD_U16, 0x36], [RD_U8, 0x3b], [0x00974330, 0x3c], [RD_U8, 0x4d], [RD_U8, 0x4c],
      [0x00974330, 0x44], [RD_U8, 0x4e], [RD_U8, 0x4f]]) {
      if (!rd(fn, k)) return r & 0xffffff00;
    }
    rd(RD_U8, 0x50);
    return ((r & 0xffffff00) | (ok8(r) ? 1 : 0)) >>> 0;
  });
  // 008bc8c0 TEAM_TACTICS vf +8 (stream): u32 +4, then 8 bytes +8
  // (00974330). al.
  def(0x008bc8c0, 1, 'u8', (R, t, s) => {
    const E = R.sp, S = u32(E - 8);
    t = u32(t); s = u32(s);
    const r = at(R, u32(S - 8), RD_U32, s, u32(t + 4));
    if (!ok8(r)) return r;
    const r2 = at(R, u32(S - 8), 0x00974330, s, u32(t + 8));
    return ((r2 & 0xffffff00) | (ok8(r2) ? 1 : 0)) >>> 0;
  });
  // 008bc7e0 (no arguments): the eight arrays at +4 (0xc bytes apart)
  // reset (vf +0x18 (1, 1)); +0x64, +0x68, +0x6c = -1, u16 +0x70 = -1, u8
  // +0x72 = -1.
  def(0x008bc7e0, 0, null, (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    for (let i = 0; i < 8; i++) vat(R, u32(E - 0x18), u32(t + 4 + 0xc * i), 0x18, 1, 1);
    m.w32(u32(t + 0x64), 0xffffffff);
    m.w32(u32(t + 0x68), 0xffffffff); m.w32(u32(t + 0x6c), 0xffffffff);
    m.w16(u32(t + 0x70), 0xffff); m.w8(u32(t + 0x72), 0xff);
  });
  // 00977690 (text; narrow text, pick): 0097d920 with the same two
  // arguments. Returns this.
  def(0x00977690, 2, 'u32', (R, t, a, b) => {
    at(R, u32(R.sp - 0x10), 0x0097d920, u32(t), u32(a), u32(b));
    return u32(t);
  });


  // -- tactics (006a88d0): W1-L3, the rest of the step ---------------------------
  const { i16, i8 } = B;
  const REF_PERSON_DB = (R, sp, out, s) => at(R, sp, REF_PERSON, DB, u32(out), u32(s));
  const ARR_CTOR = 0x00a400ac, ARR_DTOR = 0x00a3ffce, TEXT_CTOR = 0x0097ac30, TEXT_DTOR = 0x00401290;
  const TEXT_COPY = 0x0097ab00, TEXT_SET = 0x0097cef0, FREE_DATA = 0x00a3ff52;
  const REALLOC = 0x00a3ff4c, REALLOC_WAIT = 0x00973fe0, REALLOC_HEAP = 0x00eecc70;
  // the address of the virtual base of the object at p (+4: the offset
  // table, its +4 the base's offset from p + 4)
  const VT_BASE = 0x00ab534c;                 // the common base vftable
  const vbase = (m, p) => u32(p + m.u32(u32(m.u32(u32(p + 4)) + 4)) + 4);

  // 008c0270 (no arguments): for each of the 11 player entries (from +0x74,
  // 0x52 bytes apart) six 008bf960 calls on its 64-bit word, entered
  // alternately at E-0x2c and E-0x4c (masks in argument order after p).
  const TAC_RULES2 = [
    [0x8000, 0, 0x800000, 0, 0x8000, 0, 0], [1, 0, 0x40, 0, 1, 0, 0],
    [0x1000000, 0, 0, 8, 0x1000000, 0, 0], [0x80, 0, 0x4000, 0, 0x80, 0, 0],
    [0, 0x10, 0, 0x400, 0, 0x10, 0], [0, 0x800, 0, 0x20000, 0, 0x800, 0],
  ];
  def(0x008c0270, 0, null, (R, t) => {
    const E = R.sp;
    for (let i = 0; i < 11; i++) {
      const p = u32(t + 0x74 + 0x52 * i);
      TAC_RULES2.forEach((a, k) => at(R, u32(E - (k & 1 ? 0x4c : 0x2c)), 0x008bf960, null, p, ...a));
    }
  });
  // 008bfa70 (cdecl; a u32 word at p, masks a, b, c, a byte flag): the
  // 32-bit form of 008bf960. ia, ib, ic are the lowest set bits (-1 when
  // none, as signed bytes); the low byte of b's stack slot is set to 1 (the
  // "still" byte, kept in a register after). ia > ib: c's bits set. Else
  // the mask walks from a for ib - ia + 1 bits over a copy of *p: when all
  // its bits are set, the still byte is set and the flag is 0, the still
  // byte is cleared if `inside`; otherwise the bits are cleared if
  // `inside`. *p written back; then c's bits set when the still byte is
  // set, or `inside` with the flag.
  const low32 = v => { for (let i = 0; i < 32; i++) if ((v >>> i) & 1) return i; return -1; };
  def(0x008bfa70, 5, null, (R, _, p, a, b, c, flag) => {
    const m = R.m, E = R.sp;
    p = u32(p); a = u32(a); c = u32(c);
    const ia = low32(a), ib = low32(u32(b));
    m.w8(u32(E + 8), 1);
    const ic = low32(c);
    const inside = ic >= ia && ic <= ib;
    const set = () => m.w32(p, u32(m.u32(p) | c));
    if (ia > ib) { set(); return; }
    let n = (ib - ia + 1) & 0xff, w = m.u32(p), still = 1, lo = a;
    do {
      if (u32(w & lo) === lo && still && (flag & 0xff) === 0) {
        if (inside) still = 0;
      } else if (inside) w = u32(w & ~lo);
      lo = u32(lo << 1);
      n = (n - 1) | 0;
    } while (n !== 0);
    m.w32(p, w);
    if (still || (inside && (flag & 0xff))) set();
  });
  // 008c0400 (no arguments): nine 008bfa70 calls on the u32 at +0x3ba,
  // entered at E-0x1c, E-0x30, E-0x44, E-0x58 in turn.
  const TAC_RULES3 = [
    [1, 8, 1, 0], [0x200, 0x800, 0x200, 0], [0x1000, 0x4000, 0x1000, 0], [0x8000, 0x10000, 0x8000, 0],
    [0x20000, 0x40000, 0x20000, 0], [0x80000, 0x100000, 0x80000, 0], [0x200000, 0x2000000, 0x200000, 0],
    [0x10, 0x100, 0x10, 0], [0x4000000, 0x8000000, 0x4000000, 0],
  ];
  def(0x008c0400, 0, null, (R, t) => {
    const E = R.sp, p = u32(t + 0x3ba);
    TAC_RULES3.forEach((a, k) => at(R, u32(E - 0x1c - 0x14 * (k & 3)), 0x008bfa70, null, p, ...a));
  });
  // 008c04e0 (no arguments): six 008bf960 calls on the 64-bit word at
  // +0x3be, entered alternately at E-0x28 and E-0x48.
  const TAC_RULES4 = [
    [1, 0, 0x20, 0, 1, 0, 0], [0x40, 0, 0x800, 0, 0x40, 0, 0], [0x1000, 0, 0x40000, 0, 0x1000, 0, 0],
    [0x80000, 0, 0x2000000, 0, 0x80000, 0, 0], [0x4000000, 0, 0x20000000, 0, 0x4000000, 0, 0],
    [0x40000000, 0, 0, 2, 0x40000000, 0, 0],
  ];
  def(0x008c04e0, 0, null, (R, t) => {
    const E = R.sp, p = u32(t + 0x3be);
    TAC_RULES4.forEach((a, k) => at(R, u32(E - (k & 1 ? 0x48 : 0x28)), 0x008bf960, null, p, ...a));
  });
  // 008beab0 TACTICS constructor (0x3c8 bytes): vftable 00ab5650; three
  // texts at +6, +0x12, +0x1e (0097ac30, then vftable 00ab53f8); 11
  // PLAYER_TACTICS from +0x30 (00a400ac, 0x52 bytes, 008be6c0 / 0081afc0,
  // entered at S-0x18); the team part at +0x3b6 (vftable 00beaf7c, +0x3ba =
  // 0); the texts set (+6 by 00977690, +0x12 and +0x1e by 0097cef0); u32
  // +0x2a, u8 +0x2e, u16 +4 = 0, u8 +0x3c6 = 1, u8 +0x2f = 10. Returns this.
  def(0x008beab0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20);
    t = u32(t);
    m.w32(u32(E - 0x10), t);
    m.w32(t, 0x00ab5650);
    for (const k of [6, 0x12, 0x1e]) {
      at(R, u32(S - 4), TEXT_CTOR, u32(t + k));
      m.w32(u32(t + k), 0x00ab53f8);
    }
    at(R, u32(S - 0x18), ARR_CTOR, 0, u32(t + 0x30), 0x52, 0xb, 0x008be6c0, 0x0081afc0);
    m.w32(u32(t + 0x3b6), 0x00beaf7c);
    m.w32(u32(t + 0x3ba), 0);
    at(R, u32(S - 0xc), 0x00977690, u32(t + 6), 0x00c41aa4, 0);
    at(R, u32(S - 8), TEXT_SET, u32(t + 0x12), 0x00c41aa0);
    at(R, u32(S - 8), TEXT_SET, u32(t + 0x1e), 0x00ab6849);
    m.w32(u32(t + 0x2a), 0);
    m.w8(u32(t + 0x2e), 0);
    m.w16(u32(t + 4), 0);
    m.w8(u32(t + 0x3c6), 1);
    m.w8(u32(t + 0x2f), 0xa);
    return t;
  });
  // 008c0790 TACTICS::read (stream): the three texts (vf +8), u32 +0x2a, u8
  // +0x2e, the 11 PLAYER_TACTICS (vf +8, entered at S-0x14), the team part
  // +0x3b6 (vf +8); then each player's u16 +0x36 (+0x66 + 0x52 i) that is
  // 0 takes its u16 +0x34; when u8 +0x3c6 is set, 008c00b0, 008c0270,
  // 008c0400, 008c04e0. A failed read: al 0, the rest of eax the reader's.
  def(0x008c0790, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 8);
    t = u32(t); s = u32(s);
    let r;
    const bad = () => !ok8(r);
    for (const k of [6, 0x12, 0x1e]) { r = vat(R, u32(S - 8), u32(t + k), 8, s); if (bad()) return r & 0xffffff00; }
    r = at(R, u32(S - 8), RD_U32, s, u32(t + 0x2a)); if (bad()) return r & 0xffffff00;
    r = at(R, u32(S - 8), RD_U8, s, u32(t + 0x2e)); if (bad()) return r & 0xffffff00;
    for (let i = 0; i < 11; i++) { r = vat(R, u32(S - 0x14), u32(t + 0x30 + 0x52 * i), 8, s); if (bad()) return r & 0xffffff00; }
    r = vat(R, u32(S - 0x14), u32(t + 0x3b6), 8, s); if (bad()) return r & 0xffffff00;
    for (let i = 0; i < 11; i++) {
      const a = u32(t + 0x66 + 0x52 * i);
      if (m.u16(a) === 0) m.w16(a, m.u16(u32(a - 2)));
    }
    if (m.u8(u32(t + 0x3c6)) !== 0) {
      for (const f of [0x008c00b0, 0x008c0270, 0x008c0400, 0x008c04e0]) r = at(R, u32(S - 0x10), f, t);
      return (u32(r) & 0xffffff00 | 1) >>> 0;
    }
    return 1;
  });
  // 008bfcf0 TACTIC_ROLES vf +8 (stream): 008bc7e0 first. A u16 (E-0x14,
  // its result not looked at): not negative, it is the first list's count
  // and 7 lists are read, else 8 lists each with its own u16 count (E-0x18;
  // also not checked). Each list: u32 values (E-0x10, copied to E-4), each
  // appended to the list at +4 + 0xc i (vf +4); when that gives an index
  // (not -1), the first other entry equal to the value is removed (vf +0x10
  // (k, 1, 1)). Counters in the frame: the list (E-0x1b), its value (E-0xc,
  // a dword), the number of lists E-0x1a, the "first count read" flag
  // E-0x19. Then u32 +0x64 and 11 bytes +0x68. al.
  def(0x008bfcf0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x2c);
    t = u32(t); s = u32(s);
    const NL = u32(E - 0x1a), F = u32(E - 0x19), BL = u32(E - 0x1b), C = u32(E - 0x18), C0 = u32(E - 0x14);
    const V = u32(E - 0x10), J = u32(E - 0xc), X = u32(E - 4);
    m.w32(u32(E - 8), t);
    m.w32(C, 0);
    m.w32(V, 0);
    m.w8(F, 0);
    m.w8(NL, 8);
    at(R, u32(S - 4), 0x008bc7e0, t);
    at(R, u32(S - 8), RD_U16, s, C0);
    if (i16(m.u16(C0)) >= 0) { m.w8(F, 1); m.w8(NL, 7); }
    let bl = 0, r;
    m.w8(BL, 0);
    if (i8(m.u8(NL)) > 0) {
      do {
        if (m.u8(F) !== 0 && bl === 0) m.w32(C, m.u32(C0));
        else at(R, u32(S - 8), RD_U16, s, C);
        m.w32(J, 0);
        if (i16(m.u16(C)) > 0) {
          let j = 0;
          do {
            r = at(R, u32(S - 8), RD_U32, s, V);
            if (!ok8(r)) return r & 0xffffff00;
            const v = m.u32(V);
            m.w32(X, v);
            if (i8(bl) >= 0 && i8(bl) < 8) {
              const L = u32(t + 4 + 0xc * i8(bl));
              const ix = vat(R, u32(S - 8), L, 4, v) & 0xffff;
              if (ix !== 0xffff && i16(m.u16(u32(L + 8))) > 0) {
                let k = 0;
                do {
                  if (u32(vat(R, u32(S - 8), L, 0x24, k)) === m.u32(X) && (k & 0xffff) !== ix) {
                    vat(R, u32(S - 0x10), L, 0x10, k, 1, 1);
                    break;
                  }
                  k++;
                } while (i16(k) < i16(m.u16(u32(L + 8))));
              }
            }
            j = u32(m.u32(J) + 1);
            m.w32(J, j);
          } while (i16(j) < i16(m.u16(C)));
        }
        bl = (bl + 1) & 0xff;
        m.w8(BL, bl);
      } while (i8(bl) < i8(m.u8(NL)));
    }
    r = at(R, u32(S - 8), RD_U32, s, u32(t + 0x64));
    if (!ok8(r)) return r & 0xffffff00;
    for (let k = 0; k < 11; k++) {
      r = at(R, u32(S - 8), RD_U8, s, u32(t + 0x68 + k));
      if (!ok8(r)) return r & 0xffffff00;
    }
    return (u32(r) & 0xffffff00 | 1) >>> 0;
  });
  // 008bfe80 (source): TACTIC_ROLES copied from another: 008bc7e0 first,
  // u32 +0x64 and the 11 bytes +0x68 copied; then each of the 8 lists
  // (+4 + 0xc i) reset (vf +0x18 (1, 1)) and the source's values appended
  // one by one (vf +0x24 of the source list, vf +4), with the same
  // duplicate removal as the read. The list number is kept in the low byte
  // of the argument's stack slot (E+4), source - this at E-8, the value
  // number at E-0xc. Returns this.
  def(0x008bfe80, 1, 'u32', (R, t, src) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c);
    t = u32(t); src = u32(src);
    m.w32(u32(E - 4), t);
    at(R, u32(S - 4), 0x008bc7e0, t);
    m.w32(u32(t + 0x64), m.u32(u32(src + 0x64)));
    m.w32(u32(E - 8), u32(src - t));
    for (let k = 0; k < 11; k++) m.w8(u32(t + 0x68 + k), m.u8(u32(src + 0x68 + k)));
    for (let bl = 0; bl < 8; bl++) {
      m.w8(u32(E + 4), bl);
      const L = u32(t + 4 + 0xc * bl), SL = u32(src + 4 + 0xc * bl);
      vat(R, u32(S - 0xc), L, 0x18, 1, 1);
      let j = 0;
      for (;;) {
        m.w32(u32(E - 0xc), j);
        if (!(i16(j) < i16(m.u16(u32(SL + 8))))) break;
        const v = u32(vat(R, u32(S - 8), SL, 0x24, j));
        const ix = vat(R, u32(S - 8), L, 4, v) & 0xffff;
        if (ix !== 0xffff && i16(m.u16(u32(L + 8))) > 0) {
          let k = 0;
          do {
            if (u32(vat(R, u32(S - 8), L, 0x24, k)) === v && (k & 0xffff) !== ix) {
              vat(R, u32(S - 0x10), L, 0x10, k, 1, 1);
              break;
            }
            k++;
          } while (i16(k) < i16(m.u16(u32(L + 8))));
        }
        j = u32(m.u32(u32(E - 0xc)) + 1);
      }
    }
    return t;
  });
  // 008c06e0 TACTIC_ROLES constructor: vftable 00c423b4, the 8 lists at +4
  // (00a400ac: 0xc bytes, 0061cf90 / 0041b850, entered at S-0x18), then
  // 008bc7e0. Returns this.
  def(0x008c06e0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14);
    t = u32(t);
    m.w32(u32(E - 0x10), t);
    m.w32(t, 0x00c423b4);
    at(R, u32(S - 0x18), ARR_CTOR, 0, u32(t + 4), 0xc, 8, 0x0061cf90, 0x0041b850);
    at(R, u32(S - 4), 0x008bc7e0, t);
    return t;
  });
  // 008c50a0 TACTICS_INFO vf +8 (stream): 23 u32 from +4, the roles +0x60,
  // the text +0x49c and the TACTICS +0xd4 (vf +8 each), the person
  // reference +0x4a8 (00741360) and the database reference +0x4ac
  // (0073bf10). al: the last one's result.
  def(0x008c50a0, 1, 'u8', (R, t, s) => {
    const E = R.sp, S = u32(E - 0xc);
    t = u32(t); s = u32(s);
    let r;
    for (let i = 0; i < 0x17; i++) {
      r = at(R, u32(S - 8), RD_U32, s, u32(t + 4 + 4 * i));
      if (!ok8(r)) return r & 0xffffff00;
    }
    for (const k of [0x60, 0x49c, 0xd4]) {
      r = vat(R, u32(S - 8), u32(t + k), 8, s);
      if (!ok8(r)) return r & 0xffffff00;
    }
    r = REF_PERSON_DB(R, u32(S - 0xc), u32(t + 0x4a8), s);
    if (!ok8(r)) return r & 0xffffff00;
    r = at(R, u32(S - 0xc), REF_DB, DB, u32(t + 0x4ac), s);
    return (u32(r) & 0xffffff00 | (ok8(r) ? 1 : 0)) >>> 0;
  });
  // 008c52d0 (no arguments): the TACTICS +0xd4 given formation 3 (008bef10
  // with a byte 3 at E-1, the low... top byte of the pushed ecx), the roles
  // +0x60 reset (008bc7e0), +4..+0x5c and +0xc4 = -1, the text +0x49c set
  // (00977690), +0x4a8 = +0x4ac = 0.
  def(0x008c52d0, 0, null, (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 8);
    t = u32(t);
    m.w32(u32(E - 4), t);
    m.w8(u32(E - 1), 3);
    at(R, u32(S - 8), 0x008bef10, u32(t + 0xd4), u32(E - 1));
    at(R, u32(S - 4), 0x008bc7e0, u32(t + 0x60));
    for (let k = 4; k <= 0x5c; k += 4) m.w32(u32(t + k), 0xffffffff);
    m.w32(u32(t + 0xc4), 0xffffffff);
    at(R, u32(S - 0xc), 0x00977690, u32(t + 0x49c), 0x00c4275c, 0);
    m.w32(u32(t + 0x4a8), 0);
    m.w32(u32(t + 0x4ac), 0);
  });
  // 008c5410 TACTICS_INFO constructor (0x4b0 bytes): vftable 00acee84, the
  // roles +0x60 (008c06e0), the TACTICS +0xd4 (008beab0), the text +0x49c
  // (0097ac30, vftable 00ab53f8), then 008c52d0. Returns this.
  def(0x008c5410, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18);
    t = u32(t);
    m.w32(u32(E - 0x10), t);
    m.w32(t, 0x00acee84);
    at(R, u32(S - 4), 0x008c06e0, u32(t + 0x60));
    at(R, u32(S - 4), 0x008beab0, u32(t + 0xd4));
    at(R, u32(S - 4), TEXT_CTOR, u32(t + 0x49c));
    m.w32(u32(t + 0x49c), 0x00ab53f8);
    at(R, u32(S - 4), 0x008c52d0, t);
    return t;
  });
  // 008bd1b0 (cdecl; TACTICS, pointer to a formation byte): the u16 +0x34
  // of players 1..10 (+0xb6 + 0x52 (i - 1)) from the formation's row below
  // (formation 0: all 0); u16 +0x64 = 0 for formation 0, else 1; then each
  // player's u16 +0x36 takes its +0x34. Another formation byte (10, or
  // above 12): the low byte of the pointer's own stack slot (E+8) set to 3
  // and the function run again on it (entered at E-0xc).
  const FORMATIONS = {
    0: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    1: [0x202, 0x104, 0x404, 0x88, 0x808, 0x110, 0x210, 0x410, 0x140, 0x440],
    2: [0x204, 0x104, 0x404, 0x88, 0x808, 0x110, 0x210, 0x410, 0x140, 0x440],
    3: [0x104, 0x404, 0x84, 0x804, 0x90, 0x810, 0x110, 0x410, 0x140, 0x440],
    4: [0x104, 0x404, 0x84, 0x804, 0x110, 0x410, 0x210, 0x240, 0x140, 0x440],
    5: [0x104, 0x404, 0x84, 0x804, 0x110, 0x410, 0xc0, 0x840, 0x140, 0x440],
    6: [0x104, 0x404, 0x204, 0x210, 0x110, 0x410, 0x90, 0x810, 0x140, 0x440],
    7: [0x104, 0x404, 0x84, 0x804, 0x208, 0x410, 0x110, 0x220, 0x140, 0x440],
    8: [0x104, 0x404, 0x84, 0x804, 0x90, 0x810, 0x110, 0x410, 0x210, 0x240],
    9: [0x104, 0x404, 0x204, 0x810, 0x90, 0x410, 0x110, 0x140, 0x440, 0x240],
    11: [0x104, 0x404, 0x204, 0x810, 0x90, 0x410, 0x110, 0x120, 0x420, 0x240],
    12: [0x104, 0x404, 0x84, 0x804, 0x210, 0x410, 0x110, 0x120, 0x420, 0x240],
  };
  def(0x008bd1b0, 2, null, (R, _, t, p) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const f = m.u8(u32(p));
    const row = FORMATIONS[f];
    if (!row) {
      m.w8(u32(E + 8), 3);
      at(R, u32(E - 0xc), 0x008bd1b0, null, t, u32(E + 8));
      return;
    }
    row.forEach((v, i) => m.w16(u32(t + 0xb6 + 0x52 * i), v));
    m.w16(u32(t + 0x64), f === 0 ? 0 : 1);
    for (let i = 0; i < 11; i++) m.w16(u32(t + 0x66 + 0x52 * i), m.u16(u32(t + 0x64 + 0x52 * i)));
  });
  // 008bef10 (pointer to a formation byte): 008bd1b0 (this, pointer),
  // entered at E-0xc.
  def(0x008bef10, 1, null, (R, t, p) => { at(R, u32(R.sp - 0xc), 0x008bd1b0, null, u32(t), u32(p)); });
  // 008bc720 PLAYER_TACTICS copy (source): the 24 byte pairs +4..+0x33
  // (a pass counter 2..0 in the frame's E-4), u16 +0x34 / +0x36 / +0x38,
  // u8 +0x3a / +0x3b, +0x3c..+0x48, u8 +0x4c..+0x50. Returns this.
  def(0x008bc720, 1, 'u32', (R, t, src) => {
    const m = R.m, E = R.sp;
    t = u32(t); src = u32(src);
    for (let i = 4; i < 0x34; i++) m.w8(u32(t + i), m.u8(u32(src + i)));
    m.w32(u32(E - 4), 0);
    for (const k of [0x34, 0x36, 0x38]) m.w16(u32(t + k), m.u16(u32(src + k)));
    for (const k of [0x3a, 0x3b]) m.w8(u32(t + k), m.u8(u32(src + k)));
    for (const k of [0x3c, 0x40, 0x44, 0x48]) m.w32(u32(t + k), m.u32(u32(src + k)));
    for (const k of [0x4c, 0x4d, 0x4e, 0x4f, 0x50]) m.w8(u32(t + k), m.u8(u32(src + k)));
    return t;
  });
  // 008bd120 TACTICS copy (source): the three texts (0097ab00, entered at
  // S-8), u32 +0x2a, u8 +0x2e / +0x2f, +0x3ba, +0x3be, +0x3c2, then the 11
  // players (008bc720). Returns this.
  def(0x008bd120, 1, 'u32', (R, t, src) => {
    const m = R.m, E = R.sp, S = u32(E - 0x10);
    t = u32(t); src = u32(src);
    for (const k of [6, 0x12, 0x1e]) at(R, u32(S - 8), TEXT_COPY, u32(t + k), u32(src + k));
    m.w32(u32(t + 0x2a), m.u32(u32(src + 0x2a)));
    m.w8(u32(t + 0x2e), m.u8(u32(src + 0x2e)));
    m.w8(u32(t + 0x2f), m.u8(u32(src + 0x2f)));
    for (const k of [0x3ba, 0x3be, 0x3c2]) m.w32(u32(t + k), m.u32(u32(src + k)));
    for (let i = 0; i < 11; i++) at(R, u32(S - 8), 0x008bc720, u32(t + 0x30 + 0x52 * i), u32(src + 0x30 + 0x52 * i));
    return t;
  });
  // 004014b0 TACTICS destructor: vftable 00ab5650, +0x3b6's set back to the
  // base one (00ab534c), the 11 players destroyed (00a3ffce, entered at
  // S-0x14), the texts +0x1e, +0x12, +6 (00401290), vftable 00ab534c.
  def(0x004014b0, 0, null, (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14);
    t = u32(t);
    m.w32(u32(E - 0x10), t);
    m.w32(t, 0x00ab5650);
    m.w32(u32(t + 0x3b6), VT_BASE);
    at(R, u32(S - 0x14), ARR_DTOR, 0, u32(t + 0x30), 0x52, 0xb, 0x0081afc0);
    for (const k of [0x1e, 0x12, 6]) at(R, u32(S - 4), TEXT_DTOR, u32(t + k));
    m.w32(t, VT_BASE);
  });
  // 0041b9e0 TACTIC_ROLES destructor: the 8 lists (00a3ffce with 0041b850),
  // vftable 00ab534c.
  def(0x0041b9e0, 0, null, (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14);
    t = u32(t);
    m.w32(u32(E - 0x10), t);
    at(R, u32(S - 0x14), ARR_DTOR, 0, u32(t + 4), 0xc, 8, 0x0041b850);
    m.w32(t, VT_BASE);
  });
  // 0041b850 (the roles' list destructor): vftable 00acee28, the data (+4)
  // freed (00a3ff52) and cleared, u16 +8 = 0.
  def(0x0041b850, 0, null, (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(t, 0x00acee28);
    const d = m.u32(u32(t + 4));
    if (d) {
      at(R, u32(E - 0xc), FREE_DATA, null, d);
      m.w32(u32(t + 4), 0);
    }
    m.w16(u32(t + 8), 0);
  });
  // 0041bba0 TACTICS_INFO destructor: vftable 00acee84, the text +0x49c
  // (00401290), the TACTICS +0xd4 (004014b0), the roles +0x60 (0041b9e0),
  // vftable 00ab534c.
  def(0x0041bba0, 0, null, (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14);
    t = u32(t);
    m.w32(u32(E - 0x10), t);
    m.w32(t, 0x00acee84);
    at(R, u32(S - 4), TEXT_DTOR, u32(t + 0x49c));
    at(R, u32(S - 4), 0x004014b0, u32(t + 0xd4));
    at(R, u32(S - 4), 0x0041b9e0, u32(t + 0x60));
    m.w32(t, VT_BASE);
  });
  // 0041bc10 TACTICS_INFO vf +0 (flags): destroyed (0041bba0), freed
  // (009740b0) when bit 0 is set. Returns this.
  def(0x0041bc10, 1, 'u32', (R, t, fl) => {
    const E = R.sp;
    t = u32(t);
    at(R, u32(E - 8), 0x0041bba0, t);
    if (fl & 1) at(R, u32(E - 0xc), FREE, null, t);
    return t;
  });
  // 008c4f90 (value): +0x4ac = value.
  def(0x008c4f90, 1, null, (R, t, v) => { R.m.w32(u32(t + 0x4ac), u32(v)); });
  // 008c5260 TACTICS_INFO copy (source): +4..+0x5c, the roles (008bfe80),
  // the TACTICS (008bd120), the text (0097ab00), +0x4a8, +0x4ac. Returns
  // this.
  def(0x008c5260, 1, 'u32', (R, t, src) => {
    const m = R.m, E = R.sp, S = u32(E - 0xc);
    t = u32(t); src = u32(src);
    for (let k = 4; k <= 0x5c; k += 4) m.w32(u32(t + k), m.u32(u32(src + k)));
    at(R, u32(S - 8), 0x008bfe80, u32(t + 0x60), u32(src + 0x60));
    at(R, u32(S - 8), 0x008bd120, u32(t + 0xd4), u32(src + 0xd4));
    at(R, u32(S - 8), TEXT_COPY, u32(t + 0x49c), u32(src + 0x49c));
    m.w32(u32(t + 0x4a8), m.u32(u32(src + 0x4a8)));
    m.w32(u32(t + 0x4ac), m.u32(u32(src + 0x4ac)));
    return t;
  });
  // 006a6000 (cdecl, no arguments): 009824d0 on the byte at 00d0d317
  // (entered at E-8).
  def(0x006a6000, 0, 'u32', (R) => u32(at(R, u32(R.sp - 8), 0x009824d0, null, R.m.u8(0x00d0d317))));
  // 006a6350 (index): an index in 0..u16 +0x10 (signed) goes on to vf +0x24
  // of +8 (a jump: entered at E, the index rewritten in its slot); else 0.
  def(0x006a6350, 1, 'u32', (R, t, ix) => {
    t = u32(t); ix = u32(ix);
    if (i16(ix) < 0 || i16(ix) >= i16(R.m.u16(u32(t + 0x10)))) return 0;
    return u32(vat(R, R.sp, u32(t + 8), 0x24, ix));
  });
  // 0041b2a0 (source TACTICS_INFO): a new 0x4b0-byte TACTICS_INFO (008c5410,
  // operator new entered at S-8, its pointer at E-0x10), copied from the
  // source (008c5260) and appended to +4 (vf +4). eax: the append's.
  def(0x0041b2a0, 1, 'u32', (R, t, src) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18);
    t = u32(t);
    const p = u32(newAt(R, u32(S - 8), 0x4b0, { edi: t }));
    m.w32(u32(E - 0x10), p);
    const o = p ? u32(at(R, u32(S - 4), 0x008c5410, p)) : 0;
    at(R, u32(S - 8), 0x008c5260, o, u32(src));
    return u32(vat(R, u32(S - 8), u32(t + 4), 4, o));
  });
  // 0041b310 HUMAN_TACTICS_DATA vf +8 (stream): the u16 global 00d0c170, a
  // person reference (E-0x14) whose 00722090 cast goes to +0x14 (0 when
  // none); +4 reset and a u16 count (E-0x18) of new TACTICS_INFO (008c5410,
  // each read by its vf +8, appended by vf +4; the new block's pointer is
  // kept in the stream argument's own slot, E+4); +0x18 reset and a u16
  // count of u16 values, each read into E+4 (cleared first) and appended as
  // a dword. Then the global 00d0c170 = 1; al. A failed read: al 0 (a
  // TACTICS_INFO whose read failed is not freed).
  def(0x0041b310, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x24);
    t = u32(t); s = u32(s);
    const C = u32(E - 0x18), PR = u32(E - 0x14);
    m.w32(u32(E - 0x10), t);
    m.w32(C, 0);
    m.w32(PR, 0);
    let r = at(R, u32(S - 8), RD_U16, s, 0x00d0c170);
    if (!ok8(r)) return r & 0xffffff00;
    r = REF_PERSON_DB(R, u32(S - 0xc), PR, s);
    if (!ok8(r)) return r & 0xffffff00;
    const pp = m.u32(PR);
    m.w32(u32(t + 0x14), pp ? u32(at(R, u32(S - 4), 0x00722090, pp)) : 0);
    const L4 = u32(t + 4), L18 = u32(t + 0x18);
    vat(R, u32(S - 0x10), L4, 0x18, 1, 1);
    r = at(R, u32(S - 0xc), RD_U16, s, C);
    if (!ok8(r)) return r & 0xffffff00;
    if (i16(m.u16(C)) > 0) {
      let i = 0, esi = t;
      do {
        const p = u32(newAt(R, u32(S - 0xc), 0x4b0, { esi, edi: L4 }));
        m.w32(u32(E + 4), p);
        esi = p ? u32(at(R, u32(S - 8), 0x008c5410, p)) : 0;
        r = vat(R, u32(S - 0xc), esi, 8, s);
        if (!ok8(r)) return r & 0xffffff00;
        vat(R, u32(S - 0xc), L4, 4, esi);
        i++;
      } while (i16(i) < i16(m.u16(C)));
    }
    vat(R, u32(S - 0x10), L18, 0x18, 1, 1);
    r = at(R, u32(S - 0xc), RD_U16, s, C);
    if (!ok8(r)) return r & 0xffffff00;
    if (i16(m.u16(C)) > 0) {
      let i = 0;
      do {
        m.w32(u32(E + 4), 0);
        r = at(R, u32(S - 0xc), RD_U16, s, u32(E + 4));
        if (!ok8(r)) return r & 0xffffff00;
        r = vat(R, u32(S - 0xc), L18, 4, m.u32(u32(E + 4)));
        i++;
      } while (i16(i) < i16(m.u16(C)));
    }
    m.w16(0x00d0c170, 1);
    return (u32(r) & 0xffffff00 | 1) >>> 0;
  });
  // 0041b4a0 (key object): with a key and +0x14 set, the first entry of +4
  // (vf +0x24) whose +0x4ac object has the same vf +8 value as the key's;
  // else 0. The result (E-8) and the count (E-4) are kept in the frame.
  def(0x0041b4a0, 1, 'u32', (R, t, a) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18);
    t = u32(t); a = u32(a);
    if (!a || !m.u32(u32(t + 0x14))) return 0;
    const n = m.u16(u32(t + 0xc));
    m.w32(u32(E - 8), 0);
    m.w32(u32(E - 4), n);
    if (i16(n) <= 0) return 0;
    let i = 0;
    do {
      const e = u32(vat(R, u32(S - 8), u32(t + 4), 0x24, i));
      if (e) {
        const c = m.u32(u32(e + 0x4ac));
        if (c) {
          const k = u32(vat(R, u32(S - 4), c, 8));
          if (k === u32(vat(R, u32(S - 4), a, 8))) { m.w32(u32(E - 8), e); return e; }
        }
      }
      i++;
    } while (i16(i) < i16(n));
    return m.u32(u32(E - 8));
  });
  // 0041bd60 (key object): with a key and +0x14 set, 0041b4a0's entry when
  // there is one; else a TACTICS_INFO built in the frame (E-0x4bc: 008c5410,
  // +0x4a8 = the +0x14 object's virtual base or 0, +0x4ac = the key, the
  // TACTICS copied from 006a6350 (006a6000 (), 0)), added (0041b2a0, then
  // 0041bc30, not ported) and destroyed (0041bba0).
  def(0x0041bd60, 1, 'u32', (R, t, a) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4c4);
    t = u32(t); a = u32(a);
    if (!a || !m.u32(u32(t + 0x14))) return 0;
    const f = u32(at(R, u32(S - 8), 0x0041b4a0, t, a));
    if (f) return f;
    const L = u32(S + 8);
    m.w32(u32(S - 8), 0);
    const o = u32(at(R, u32(S - 0xc), 0x006a6000, null));
    const x = u32(at(R, u32(S - 0xc), 0x006a6350, o, 0));
    at(R, u32(S - 8), 0x008c5410, L);
    const q = m.u32(u32(t + 0x14));
    m.w32(u32(L + 0x4a8), q ? vbase(m, q) : 0);
    at(R, u32(S - 0xc), 0x008c4f90, L, a);
    at(R, u32(S - 0xc), 0x008bd120, u32(L + 0xd4), x);
    const r = u32(at(R, u32(S - 0xc), 0x0041b2a0, t, L));
    const e = u32(at(R, u32(S - 0xc), 0x0041bc30, t, r));
    at(R, u32(S - 8), 0x0041bba0, L);
    return e;
  });
  // 0041c0d0 (object): with +0x14 set and an object, for each of its u8
  // +0x60 (signed) entries of +0x58 (vf +0x24; the index is the frame's
  // E-4 dword: the pushed ecx with the counter in its low byte) 0041bd60.
  // The count is kept in the low byte of the argument's slot (E+4).
  def(0x0041c0d0, 1, null, (R, t, p) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p);
    m.w32(u32(E - 4), t);
    if (!m.u32(u32(t + 0x14)) || !p) return;
    const n = m.u8(u32(p + 0x60));
    m.w8(u32(E + 4), n);
    m.w8(u32(E - 4), 0);
    if (i8(n) <= 0) return;
    let bl = 0;
    do {
      let a = 0;
      if (i8(bl) < i8(m.u8(u32(p + 0x60)))) a = u32(vat(R, u32(E - 0x18), u32(p + 0x58), 0x24, m.u32(u32(E - 4))));
      at(R, u32(E - 0x18), 0x0041bd60, t, a);
      bl = (bl + 1) & 0xff;
      m.w8(u32(E - 4), bl);
    } while (i8(bl) < i8(m.u8(u32(E + 4))));
  });
  // 0041c480 (no arguments): with +0x14 set, its virtual base's vf +0x84;
  // non-zero: 0041c0d0 with that result's +0x1c; else vf +0x98, non-zero:
  // 0041c0d0 with it. Each vf called again for the value.
  def(0x0041c480, 0, null, (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    if (!m.u32(u32(t + 0x14))) return;
    const vb = () => vbase(m, m.u32(u32(t + 0x14)));
    if (u32(vat(R, u32(E - 8), vb(), 0x84))) {
      const r = u32(vat(R, u32(E - 8), vb(), 0x84));
      at(R, u32(E - 0xc), 0x0041c0d0, t, m.u32(u32(r + 0x1c)));
      return;
    }
    if (u32(vat(R, u32(E - 8), vb(), 0x98))) {
      const r = u32(vat(R, u32(E - 8), vb(), 0x98));
      at(R, u32(E - 0xc), 0x0041c0d0, t, r);
    }
  });
  // 0041c1d0 HUMAN_TACTICS_DATA constructor (0x24 bytes): vftable 00aceef4,
  // the list +4 (vftable 00aceec4, +8 = 0, u16 +0xc / +0x10 = 0), +0x14 =
  // 0, the list +0x18 (vftable 00acedd0, +0x1c = 0, u16 +0x20 = 0) reset
  // (vf +0x18 (1, 1)). Then one default entry: a TACTICS_INFO in the frame
  // (S+0x10 = E-0x4bc: 008c5410, +0x4a8 = 0, 008c4f90 (0)) whose TACTICS
  // is copied from 006a6350 (006a6000 (), 0), added by 0041b2a0; 0 appended
  // to +0x18; the frame's TACTICS_INFO destroyed. Returns this.
  def(0x0041c1d0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4cc);
    t = u32(t);
    m.w32(u32(S + 0xc), t);
    m.w32(t, 0x00aceef4);
    m.w32(u32(t + 8), 0);
    m.w16(u32(t + 0xc), 0);
    m.w16(u32(t + 0x10), 0);
    m.w32(u32(t + 4), 0x00aceec4);
    const L18 = u32(t + 0x18);
    m.w32(L18, 0x00acedd0);
    m.w32(u32(L18 + 4), 0);
    m.w16(u32(L18 + 8), 0);
    m.w32(u32(t + 0x14), 0);
    vat(R, u32(S - 0xc), L18, 0x18, 1, 1);
    const L = u32(S + 0x10);
    at(R, u32(S - 4), 0x008c5410, L);
    m.w32(u32(L + 0x4a8), 0);
    at(R, u32(S - 8), 0x008c4f90, L, 0);
    m.w32(u32(S - 4), 0);
    const o = u32(at(R, u32(S - 8), 0x006a6000, null));
    const x = u32(at(R, u32(S - 8), 0x006a6350, o, 0));
    at(R, u32(S - 8), 0x008bd120, u32(L + 0xd4), x);
    at(R, u32(S - 8), 0x0041b2a0, t, L);
    vat(R, u32(S - 8), L18, 4, 0);
    at(R, u32(S - 4), 0x0041bba0, L);
    return t;
  });
  // 006a7c50 TEAM_LAST_TACTICS constructor (0x4bc bytes; value): vftable
  // 00bfe974, a TACTICS_INFO at +0xc (008c5410), +4 = value, +8 = 0, u8
  // +0x4a6 = 0. Returns this.
  def(0x006a7c50, 1, 'u32', (R, t, v) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14);
    t = u32(t);
    m.w32(u32(E - 0x10), t);
    m.w32(t, 0x00bfe974);
    at(R, u32(S - 4), 0x008c5410, u32(t + 0xc));
    m.w32(u32(t + 4), u32(v));
    m.w32(u32(t + 8), 0);
    m.w8(u32(t + 0x4a6), 0);
    return t;
  });
  // 006a5e10 TEAM_LAST_TACTICS vf +8 (stream): the u32 global 00d1cf80, two
  // database references +4, +8 (0073bf10), the TACTICS_INFO +0xc (vf +8);
  // then the global = 1 and eax = 1. A failure: al 0.
  def(0x006a5e10, 1, 'u8', (R, t, s) => {
    const E = R.sp, S = u32(E - 8);
    t = u32(t); s = u32(s);
    let r = at(R, u32(S - 8), RD_U32, s, 0x00d1cf80);
    if (!ok8(r)) return r & 0xffffff00;
    for (const k of [4, 8]) {
      r = at(R, u32(S - 0xc), REF_DB, DB, u32(t + k), s);
      if (!ok8(r)) return r & 0xffffff00;
    }
    r = vat(R, u32(S - 8), u32(t + 0xc), 8, s);
    if (!ok8(r)) return r & 0xffffff00;
    R.m.w32(0x00d1cf80, 1);
    return 1;
  });
  // A grow-on-full reallocation of the data at +4 to size bytes (00a3ff4c,
  // cdecl, entered at rsp; while it fails and size is not 0, 00973fe0 on
  // 00eecc70 entered at wsp, then again).
  function regrow(R, rsp, wsp, d, size) {
    let p = u32(at(R, rsp, REALLOC, null, d, size));
    while (p === 0 && size !== 0) {
      at(R, wsp, REALLOC_WAIT, REALLOC_HEAP);
      p = u32(at(R, rsp, REALLOC, null, d, size));
    }
    return p;
  }
  // 0047a2a0 (value; pointer array with i16 count +8 and u16 capacity +0xc):
  // when full the capacity grows by 5 (reallocated, entered at E-0x18 /
  // E-0x10). The value stored, the count incremented; returns it - 1.
  // 0065d500 (no export entry) is the same with a growth of 2.
  const ptrAppend = grow => (R, t, v) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const cap = m.u16(u32(t + 0xc));
    if (m.u16(u32(t + 8)) === cap) {
      const nc = (cap + grow) & 0xffff, size = u32(i16(nc) << 2);
      m.w16(u32(t + 0xc), nc);
      m.w32(u32(t + 4), regrow(R, u32(E - 0x18), u32(E - 0x10), m.u32(u32(t + 4)), size));
    }
    const n = i16(m.u16(u32(t + 8)));
    m.w32(u32(m.u32(u32(t + 4)) + 4 * n), u32(v));
    m.w16(u32(t + 8), (n + 1) & 0xffff);
    return u32(i16((n + 1) & 0xffff) - 1);
  };
  def(0x0047a2a0, 1, 'u32', ptrAppend(5));
  def(0x0065d500, 1, 'u32', ptrAppend(2));
  // 007115c0 (count, clear flag; u16 array): the data at +4 reallocated to
  // 2 x count bytes (entered at E-0x1c / E-0x14); with the flag, the new
  // entries past u16 +8 cleared.
  def(0x007115c0, 2, null, (R, t, n, flag) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const c = i16(n), size = u32(c + c);
    const d = regrow(R, u32(E - 0x1c), u32(E - 0x14), m.u32(u32(t + 4)), size);
    m.w32(u32(t + 4), d);
    if ((flag & 0xff) !== 0) {
      const k = i16(m.u16(u32(t + 8)));
      const bytes = u32((c - k) * 2);
      if (bytes) for (let i = 0; i < bytes; i++) m.w8(u32(d + 2 * k + i), 0);
    }
  });
  // 00711580 (value; u16 array, i16 count +8): grown to count + 1 (007115c0,
  // no clearing, entered at E-0x10), the value's low half stored, the count
  // incremented; returns it - 1.
  def(0x00711580, 1, 'u32', (R, t, v) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    at(R, u32(E - 0x10), 0x007115c0, t, (m.u16(u32(t + 8)) + 1) & 0xffff, 0);
    const n = i16(m.u16(u32(t + 8)));
    m.w16(u32(m.u32(u32(t + 4)) + 2 * n), u32(v) & 0xffff);
    m.w16(u32(t + 8), (n + 1) & 0xffff);
    return u32(i16((n + 1) & 0xffff) - 1);
  });
  // 0061cf90 (the roles' list constructor; no export entry): vftable
  // 00acee28, +4 = 0, u16 +8 = 0. Returns this.
  def(0x0061cf90, 0, 'u32', (R, t) => {
    t = u32(t);
    R.m.w32(t, 0x00acee28);
    R.m.w32(u32(t + 4), 0);
    R.m.w16(u32(t + 8), 0);
    return t;
  });
  // 0076d980 (a this-adjusting thunk; no export entry): this moved back by
  // the dword before it and on by 0xcc, then a jump to 00726690 (entered
  // at E).
  def(0x0076d980, 0, 'u32', (R, t) => {
    t = u32(t);
    return u32(at(R, R.sp, 0x00726690, u32(t - R.m.u32(u32(t - 4)) + 0xcc)));
  });
  // 0076d9d0 (the same kind of thunk, the virtual base's vf +0x98): on to
  // 0075f010 (entered at E).
  def(0x0076d9d0, 0, 'u32', (R, t) => {
    t = u32(t);
    return u32(at(R, R.sp, 0x0075f010, u32(t - R.m.u32(u32(t - 4)) + 0xcc)));
  });
  // 00726690 (a virtual base's vf +0x84): the dword 0x8c bytes before it.
  def(0x00726690, 0, 'u32', (R, t) => R.m.u32(u32(t - 0x8c)));
  // 0074d2e0: 0 when u8 +0x24 is set, else +0x1c.
  def(0x0074d2e0, 0, 'u32', (R, t) => (R.m.u8(u32(t + 0x24)) ? 0 : R.m.u32(u32(t + 0x1c))));
  // 0075f010 (a virtual base's vf +0x98): the object 0x7c bytes before it;
  // none: 0, else a jump to 0074d2e0 on it (entered at E).
  def(0x0075f010, 0, 'u32', (R, t) => {
    const c = R.m.u32(u32(t - 0x7c));
    return c ? u32(at(R, R.sp, 0x0074d2e0, c)) : 0;
  });

  // 006a88d0 (tactics load; folder). With E the entry esp, S = E-0x4a8:
  // this at S+0x20, the FILE_STREAM at S+0x24 (its version u16 at S+0x44e),
  // the name text at S+0x460. The stream built; the global 00d54f2c 0: the
  // stream closed again, false; its table's count (+8) not positive:
  // destroyed (not closed), false. The lists +8 and +0x18 reset; the member
  // 00bfe8d4 opened (openMember; the FILE_TYPE's address kept at S+0x14);
  // not opened: destroyed, false (no error line). A u16 count (S+0x1c) of
  // 0x3c8-byte TACTICS (008beab0, read by vf +8, appended to +8; the
  // counter at S+0x14, the new block at S+0x10). Version 8 on: u8 +0x38
  // read; before: +0x38 = 0, at version 7 it is 1 when 008bd080 (7) of the
  // first TACTICS gives 0x220, then 006a8590. Before versions 6 and 7 with
  // fewer than 0x1d TACTICS, three / two named defaults (006a5e90 with a
  // text by value at S-0x3c). A u16 count (S+0x18): from version 4 that many
  // 0x24-byte HUMAN_TACTICS_DATA (0041c1d0, vf +8, 0041c480, appended to
  // +0x18); before, the other loop (009824d0, 0041c2e0; a null entry: the
  // stream closed again, false). Version 5 on: a u16 count (S+0x14) of
  // 0x4bc-byte TEAM_LAST_TACTICS (006a7c50 (0), vf +8, appended to +0x28
  // after it is reset); before, 006a7de0. Then closed twice; true. Any
  // failed read: destroyed, false. Not ported (save 222 does not reach
  // them): 008bd080, 006a8590, 006a5e90, 0041c2e0, 006a7de0.
  def(0x006a88d0, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4a8);
    t = u32(t);
    const FS = u32(S + 0x24), NAME = u32(S + 0x460), N = u32(S + 0x1c), I = u32(S + 0x14), P = u32(S + 0x10);
    const C = u32(S + 0x18);
    m.w32(u32(S + 0x20), t);
    m.w32(N, 0);
    at(R, u32(S - 4), FS_CTOR, FS);
    const fail = () => at(R, u32(S - 4), FS_DTOR, FS) & 0xffffff00;
    const shut = () => { m.w32(FS, VT_FILE_STREAM); return at(R, u32(S - 4), FS_CLOSE, FS) & 0xffffff00; };
    const g = m.u32(0x00d54f2c);
    if (g === 0) return shut();
    if ((m.u32(u32(m.u32(g) + 8)) | 0) <= 0) return fail();
    const L8 = u32(t + 8), L18 = u32(t + 0x18), L28 = u32(t + 0x28);
    vat(R, u32(S - 0xc), L8, 0x18, 1, 1);
    vat(R, u32(S - 0xc), L18, 0x18, 1, 1);
    m.w32(I, u32(S - 0x1c));
    if (!openMember(R, S, FS, NAME, folder, 0x00bfe8d4)) return fail();
    if (!ok8(at(R, u32(S - 8), RD_U16, FS, N))) return fail();
    m.w32(I, 0);
    let edi = 0;
    if (i16(m.u16(N)) > 0) {
      let i = 0;
      do {
        const p = u32(newAt(R, u32(S - 8), 0x3c8, { esi: L8, edi }));
        m.w32(P, p);
        edi = p ? u32(at(R, u32(S - 4), 0x008beab0, p)) : 0;
        if (!edi) return fail();
        if (!ok8(vat(R, u32(S - 8), edi, 8, FS))) return fail();
        vat(R, u32(S - 8), L8, 4, edi);
        i = u32(m.u32(I) + 1);
        m.w32(I, i);
      } while (i16(i) < i16(m.u16(N)));
    }
    const ver = () => m.u16(u32(S + 0x44e));
    if (ver() >= 8) {
      if (!ok8(at(R, u32(S - 8), RD_U8, FS, u32(t + 0x38)))) return fail();
    } else {
      const v = ver();
      m.w8(u32(t + 0x38), 0);
      if (v === 7) {
        const a = u32(vat(R, u32(S - 8), L8, 0x24, 1));
        if ((at(R, u32(S - 8), 0x008bd080, a, 7) & 0xffff) === 0x220) m.w8(u32(t + 0x38), 1);
      }
      at(R, u32(S - 4), 0x006a8590, t);
    }
    const named = nm => {
      const T = u32(S - 0x3c);
      m.w32(P, T);
      at(R, u32(S - 0x44), SET_NAME, T, nm);
      at(R, u32(S - 0x40), 0x006a5e90, t);
    };
    if (ver() < 6 && i16(m.u16(N)) < 0x1d) for (const nm of [0x00bfeb10, 0x00bfeb08, 0x00bfeb00]) named(nm);
    if (ver() < 7 && i16(m.u16(N)) < 0x1d) for (const nm of [0x00bfeaf4, 0x00bfeaec]) named(nm);
    m.w32(C, 0);
    if (!ok8(at(R, u32(S - 8), RD_U16, FS, C))) return fail();
    let esi = 0x1d;
    if (ver() >= 4) {
      vat(R, u32(S - 0xc), L18, 0x18, 1, 1);
      if (i16(m.u16(C)) > 0) {
        let i = 0;
        do {
          const p = u32(newAt(R, u32(S - 8), 0x24, { esi, edi: i }));
          m.w32(P, p);
          esi = p ? u32(at(R, u32(S - 4), 0x0041c1d0, p)) : 0;
          if (!esi) return fail();
          if (!ok8(vat(R, u32(S - 8), esi, 8, FS))) return fail();
          at(R, u32(S - 4), 0x0041c480, esi);
          vat(R, u32(S - 8), L18, 4, esi);
          i++;
        } while (i < i16(m.u16(C)));
      }
    } else if (i16(m.u16(C)) > 0) {
      let i, n;
      do {
        const tbl = u32(at(R, u32(S - 8), 0x009824d0, null, m.u8(0x00d0d30d)));
        n = m.u32(C);
        i = 0;
        if (i16(n) > 0) {
          do {
            const p = u32(newAt(R, u32(S - 8), 0x24, { esi, edi: i }));
            m.w32(P, p);
            let o = 0;
            if (p) {
              const a = u32(vat(R, u32(S - 8), u32(tbl + 8), 0x24, i));
              o = u32(at(R, u32(S - 8), 0x0041c2e0, p, a));
            }
            esi = o;
            if (!o) return shut();
            at(R, u32(S - 4), 0x0041c480, o);
            vat(R, u32(S - 8), L18, 4, o);
            n = m.u32(C);
            i++;
          } while (i < i16(n));
        }
        i++;
      } while (i < i16(n));
    }
    if (ver() < 5) {
      at(R, u32(S - 4), 0x006a7de0, t);
    } else {
      const K = u32(S + 0x14);
      m.w32(K, 0);
      if (!ok8(at(R, u32(S - 8), RD_U16, FS, K))) return fail();
      vat(R, u32(S - 0xc), L28, 0x18, 1, 1);
      if (i16(m.u16(K)) > 0) {
        let i = 0;
        do {
          const p = u32(newAt(R, u32(S - 8), 0x4bc, { esi, edi: L28 }));
          m.w32(P, p);
          esi = p ? u32(at(R, u32(S - 8), 0x006a7c50, p, 0)) : 0;
          if (!esi) return fail();
          if (!ok8(vat(R, u32(S - 8), esi, 8, FS))) return fail();
          vat(R, u32(S - 8), L28, 4, esi);
          i++;
        } while (i16(i) < i16(m.u16(K)));
      }
    }
    at(R, u32(S - 4), FS_CLOSE, FS);
    m.w32(FS, VT_FILE_STREAM);
    const r = at(R, u32(S - 4), FS_CLOSE, FS);
    return (u32(r) & 0xffffff00 | 1) >>> 0;
  });

  // -- TEAM_CONTAINER_RECORD_MANAGER::load (006b4980): W1-L3 started it -----------
  // The four 0xac-byte file objects it builds (from version 3) are the same
  // template as 00656a20 (instruction for instruction); their record sizes
  // come from 006abd40, 006b2910, 006aa4d0 and 006b02a0 (not ported yet).
  def(0x006b0640, 20, 'u32', (R, t) => fileObject(R, t, 0x006abd40));
  def(0x006b33a0, 20, 'u32', (R, t) => fileObject(R, t, 0x006b2910));
  def(0x006b07f0, 20, 'u32', (R, t) => fileObject(R, t, 0x006aa4d0));
  def(0x006b0cc0, 20, 'u32', (R, t) => fileObject(R, t, 0x006b02a0));

  // -- W1-L4: the rest of the tcr step ------------------------------------------------
  const FT0 = VT_FILE_TYPE0, DATE0 = VT_DATE0;
  const lowByte = (r, b) => (u32(r) & 0xffffff00 | b) >>> 0;
  const i32 = v => v | 0;
  // a record of a database table (TAB: the global holding it) by index, as
  // personAt: the array at +0xc while below +0x14, else the array at *+0
  // while below its +8; past the end 0. Entered at sp.
  function recordAt(R, sp, TAB, i) {
    const m = R.m;
    const c = m.u32(TAB);
    if (i32(i) < i32(m.u32(u32(c + 0x14)))) return u32(vat(R, sp, u32(c + 0xc), 0x24, i));
    const c2 = m.u32(c);
    if (i32(i) < i32(m.u32(u32(c2 + 8)))) return u32(vat(R, sp, c2, 0x24, i));
    return 0;
  }
  // the same with -1 for none (006ac420, 006ac470)
  const recordOrNone = (R, sp, TAB, i) => (u32(i) === 0xffffffff ? 0 : recordAt(R, sp, TAB, i));
  // a reference read into the stream argument's own slot (E+8) by `reader`
  // (DB, slot, stream[, extra]), entered at sp; the record's +8 (or -1)
  // stored at out. The reader's failure returned as it is.
  function idInto(R, sp, reader, out, s, extra) {
    const m = R.m, E = R.sp;
    const r = extra === undefined ? at(R, sp, reader, DB, u32(E + 8), s) : at(R, sp, reader, DB, u32(E + 8), s, extra);
    if (!ok8(r)) return r;
    const o = m.u32(u32(E + 8));
    const id = o ? m.u32(u32(o + 8)) : 0xffffffff;
    m.w32(u32(out), id);
    return lowByte(id, 1);
  }
  // 006a9260 (out, stream): a club or nation reference (0073bbe0) whose id
  // goes to out. ecx not read.
  def(0x006a9260, 2, 'u8', (R, _, out, s) => idInto(R, u32(R.sp - 0xc), 0x0073bbe0, out, s));
  // 006ac4e0 (out, stream): the same through 0040fb70 with the nations
  // table (00d54edc) as the third argument.
  def(0x006ac4e0, 2, 'u8', (R, _, out, s) => {
    const tab = R.m.u32(0x00d54edc);
    return idInto(R, u32(R.sp - 0x10), 0x0040fb70, out, s, tab);
  });
  // 006ac420 (index, stream): the record of the table at 00d54ee0 by index
  // (-1 or past the end: none) put into the index's slot, then a tail jump
  // to 00738360 (the reference written).
  def(0x006ac420, 2, 'u8', (R, _, i, s) => {
    const E = R.sp;
    const o = recordOrNone(R, u32(E - 8), 0x00d54ee0, i);
    R.m.w32(u32(E + 4), o);
    return at(R, E, 0x00738360, DB, o, s);
  });
  // 006ac470 (index, stream): the nation by index (00d54edc); a binary
  // stream (byte +8 set) gets its +8 (or -1) as a u32 (00974440, ecx the
  // stream); else a tail jump to 0040e1a0 (the text form, not reached on
  // the saves seen: unported).
  def(0x006ac470, 2, 'u8', (R, _, i, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    const o = recordOrNone(R, u32(E - 8), 0x00d54edc, i);
    if (m.u8(u32(s + 8)) === 0) {
      m.w32(u32(E + 8), s); m.w32(u32(E + 4), o);
      return at(R, E, 0x0040e1a0, DB, o, s);
    }
    return at(R, u32(E - 8), W32, s, o ? m.u32(u32(o + 8)) : 0xffffffff);
  });

  // 006a9110 (the 0x3d8-byte team container's fields reset): 55 fields to
  // -1 (bytes, words and dwords; +0x2c4 is the float -1.0). eax -1.
  const TC_RESET = [
    [1, 0], [4, 4], [2, 8], [1, 0xc], [4, 0x10], [2, 0x14], [4, 0x18], [4, 0x58], [4, 0x98], [4, 0xd8], [2, 0xdc],
    [1, 0x25c], [4, 0x260], [2, 0x264], [1, 0x268], [4, 0x26c], [2, 0x270], [1, 0x274], [4, 0x278],
    [1, 0x2b8], [4, 0x2bc], [2, 0x2c0], [4, 0x2c8], [1, 0x2cc], [2, 0x2ce], [1, 0x2d0], [4, 0x2d4], [2, 0x2d8],
    [1, 0x2dc], [1, 0x2dd], [4, 0x2e0], [2, 0x2e4], [2, 0x2e8], [4, 0x2ec], [2, 0x2f0], [4, 0x2f4], [4, 0x300],
    [4, 0x348], [2, 0x388], [4, 0x38c], [4, 0x390], [4, 0x394], [4, 0x398], [1, 0x3a4], [4, 0x3a8], [4, 0x3ac],
    [4, 0x3b0], [1, 0x3bc], [4, 0x3c0], [2, 0x3c4], [4, 0x3c8], [2, 0x3cc], [4, 0x3d0], [2, 0x3d4]];
  def(0x006a9110, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    for (const [n, o] of TC_RESET) {
      if (n === 1) m.w8(u32(t + o), 0xff); else if (n === 2) m.w16(u32(t + o), 0xffff); else m.w32(u32(t + o), 0xffffffff);
    }
    m.w32(u32(t + 0x2c4), 0xbf800000);
    return 0xffffffff;
  });
  // the team container's nine history blocks (base o): vftable 00af2e54,
  // a date at +4 (00ab53bc, 0, 1900), a list at +0x10 (00ae0f88 /
  // 00ae0f78 over 00ab534c), +0xc = +0x18 = -1, +0x1c .. +0x24, +0x2c,
  // +0x30 = 0
  const TC_BLOCKS = [0x1c, 0x5c, 0x9c, 0xe0, 0x11c, 0x158, 0x194, 0x1d0, 0x27c];
  const TC_DATES = [0x210, 0x218, 0x224, 0x22c, 0x238, 0x240, 0x24c, 0x254];
  function date0(m, p) { m.w32(p, DATE0); m.w16(u32(p + 6), 0x76c); m.w16(u32(p + 4), 0); }
  // 006aa9b0 (the 0x3d8-byte team container's constructor): the nine
  // blocks, four date pairs (+0x210 .. +0x254) each with the -1 before it
  // (+0x20c, +0x220, +0x234, +0x248), two 006a9e10 parts (+0x2f8, +0x340),
  // dates +0x39c and +0x3b4, then 006a9110. Returns this.
  def(0x006aa9b0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x10);
    t = u32(t);
    for (const b of TC_BLOCKS) {
      const o = u32(t + b);
      m.w32(o, 0x00af2e54);
      date0(m, u32(o + 4));
      m.w32(u32(o + 0x14), FT0); m.w32(u32(o + 0x10), 0x00ae0f88); m.w32(u32(o + 0x14), 0x00ae0f78);
      for (const k of [0x1c, 0x20, 0x24, 0x2c, 0x30]) m.w32(u32(o + k), 0);
      m.w32(u32(o + 0x18), 0xffffffff); m.w32(u32(o + 0xc), 0xffffffff);
    }
    for (const d of TC_DATES) date0(m, u32(t + d));
    for (const k of [0x20c, 0x220, 0x234, 0x248]) m.w32(u32(t + k), 0xffffffff);
    at(R, u32(S - 4), 0x006a9e10, u32(t + 0x2f8));
    at(R, u32(S - 4), 0x006a9e10, u32(t + 0x340));
    date0(m, u32(t + 0x39c)); date0(m, u32(t + 0x3b4));
    at(R, u32(S - 4), 0x006a9110, t);
    return t;
  });
  // 00579740 (the team container's destructor, as far as it goes): the
  // vftables of its dates, lists and blocks set back to the base ones
  // (00ab53bc, 00ab534c). Returns 00ab53bc. (The original tests each list's
  // address for 0 first; it never is.)
  def(0x00579740, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    for (const b of TC_BLOCKS) { m.w32(u32(t + b), FT0); m.w32(u32(t + b + 4), DATE0); m.w32(u32(t + b + 0x14), FT0); }
    for (const d of TC_DATES) m.w32(u32(t + d), DATE0);
    for (const p of [0x2f8, 0x340]) {
      m.w32(u32(t + p), DATE0); m.w32(u32(t + p + 0xc), FT0); m.w32(u32(t + p + 0x10), DATE0); m.w32(u32(t + p + 0x20), FT0);
    }
    m.w32(u32(t + 0x39c), DATE0); m.w32(u32(t + 0x3b4), DATE0);
    return DATE0;
  });
  // 006a9e70 (the 0x6c-byte record's constructor): +0 .. +0xc = -1, eight
  // dates (+0x1c, +0x24, +0x30, +0x38, +0x44, +0x4c, +0x58, +0x60), the
  // bytes +0x10, +0x11, u16 +0x12, +0x14, the four ids +0x18, +0x2c, +0x40,
  // +0x54 (-1 first, then 0) and u16 +0x68 = 0. Returns this.
  def(0x006a9e70, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    for (const k of [0, 4, 8, 0xc]) m.w32(u32(t + k), 0xffffffff);
    for (const d of [0x1c, 0x24, 0x30, 0x38, 0x44, 0x4c, 0x58, 0x60]) date0(m, u32(t + d));
    m.w8(u32(t + 0x10), 0); m.w8(u32(t + 0x11), 0); m.w16(u32(t + 0x12), 0);
    for (const k of [0x14, 0x18, 0x2c, 0x40, 0x54]) m.w32(u32(t + k), 0);
    m.w16(u32(t + 0x68), 0);
    return t;
  });
  // 006a9730 (stream): the 0x6c-byte record read: u32 +0 .. +0xc, u8 +0x10,
  // +0x11, u16 +0x12, u32 +0x14, four id-and-dates parts (0054db60: +0x18,
  // +0x2c, +0x40, +0x54), u16 +0x68. False at the first failure.
  def(0x006a9730, 1, 'u8', (R, t, s) => {
    const S = u32(R.sp - 8);
    t = u32(t); s = u32(s);
    const ops = [[RD_U32, 0], [RD_U32, 4], [RD_U32, 8], [RD_U32, 0xc], [RD_U8, 0x10], [RD_U8, 0x11], [RD_U16, 0x12],
      [RD_U32, 0x14], [0, 0x18], [0, 0x2c], [0, 0x40], [0, 0x54], [RD_U16, 0x68]];
    let r = 0;
    for (const [fn, o] of ops) {
      r = fn ? at(R, u32(S - 8), fn, s, u32(t + o)) : at(R, u32(S - 8), 0x0054db60, u32(t + o), s);
      if (!ok8(r)) return lowByte(r, 0);
    }
    return lowByte(r, 1);
  });

  // The team container's 32 parts, read by 006b1c10 and written by
  // 006b1410 (a kind byte: 0xff all of them, else only part k). Each op is
  // [kind, offset]: b / w / d a u8 / u16 / u32, f the float (009742a0 /
  // 00974490), r a club or nation reference (006a9260 / 006ac420), p a
  // person reference (007bd0a0 / 007c1710), n a nation reference (006ac4e0
  // / 006ac470), T a history block (00783550 / 00783a00), P an id and two
  // dates (0054db60 / 0054db30), v a date's own read / write (vf +0x10 /
  // vf +0xc).
  const TC_PARTS = [
    'b0 r4 w8', 'bc r10 w14', 'd18 T1c', 'd58 T5c', 'd98 T9c', 'dd8 wdc', 'Te0', 'T11c', 'T158', 'T194', 'T1d0',
    'P20c', 'P220', 'P234', 'P248', 'b25c p260 w264', 'b268 p26c w270', 'b274 p278 T27c', 'b2b8 p2bc w2c0',
    'f2c4 p2c8 b2cc w2ce', 'b2d0 p2d4 w2d8', 'b2dc b2dd p2e0 w2e4', 'w2e8 p2ec', 'w2f0 p2f4', 'v2f8 p300 T304',
    'v340 p348 T34c', 'w388 p38c', 'd390 p394 n398 b3a4 v39c', 'd3a8 p3ac n3b0 b3bc v3b4', 'd3c0 w3c4',
    'd3c8 w3cc', 'p3d0 w3d4'].map(x => x.split(' ').map(op => [op[0], parseInt(op.slice(1), 16)]));
  // 006b1c10 (stream): the kind byte read into the stream argument's own
  // slot (E+4); then each part k (1 .. 32) when the kind is 0xff or k, in
  // order. False (al) at the first failure, else true.
  def(0x006b1c10, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    let r = at(R, u32(E - 0x10), RD_U8, s, u32(E + 4));
    if (!ok8(r)) return r;
    const S = u32(E - 0xc);
    const K = m.u8(u32(E + 4)), all = K === 0xff;
    const RD = { b: RD_U8, w: RD_U16, d: RD_U32, f: 0x009742a0 };
    const TWO = { r: 0x006a9260, p: 0x007bd0a0, n: 0x006ac4e0 };
    for (let k = 1; k <= TC_PARTS.length; k++) {
      if (!all && K !== k) continue;
      for (const [c, o] of TC_PARTS[k - 1]) {
        const p = u32(t + o);
        if (RD[c]) r = at(R, u32(S - 8), RD[c], s, p);
        else if (TWO[c]) r = at(R, u32(S - 0xc), TWO[c], t, p, s);
        else if (c === 'T') r = at(R, u32(S - 8), 0x00783550, p, s);
        else if (c === 'P') r = at(R, u32(S - 8), 0x0054db60, p, s);
        else r = vat(R, u32(S - 8), p, 0x10, s);
        if (!ok8(r)) return lowByte(r, 0);
      }
    }
    return lowByte(r, 1);
  });
  // 006b1410 (stream, kind): the write: the kind (its whole stack word to
  // 00974400), then the parts as above with the values (references: the
  // field's word). False (al) at the first failure, else true.
  def(0x006b1410, 2, 'u8', (R, t, s, kind) => {
    const m = R.m, E = R.sp, S = u32(E - 0xc);
    t = u32(t); s = u32(s);
    const all = (kind & 0xff) === 0xff;
    let r = at(R, u32(S - 8), W8, s, kind);
    if (!ok8(r)) return lowByte(r, 0);
    const WR = { b: [W8, m.u8], w: [W16, m.u16], d: [W32, m.u32], f: [0x00974490, m.u32] };
    const TWO = { r: 0x006ac420, p: 0x007c1710, n: 0x006ac470 };
    for (let k = 1; k <= TC_PARTS.length; k++) {
      if (!all && (kind & 0xff) !== k) continue;
      for (const [c, o] of TC_PARTS[k - 1]) {
        const p = u32(t + o);
        if (WR[c]) r = at(R, u32(S - 8), WR[c][0], s, WR[c][1].call(m, p));
        else if (TWO[c]) r = at(R, u32(S - 0xc), TWO[c], t, m.u32(p), s);
        else if (c === 'T') r = at(R, u32(S - 8), 0x00783a00, p, s);
        else if (c === 'P') r = at(R, u32(S - 8), 0x0054db30, p, s);
        else r = vat(R, u32(S - 8), p, 0xc, s);
        if (!ok8(r)) return lowByte(r, 0);
      }
    }
    return lowByte(r, 1);
  });

  // The size records' writes (each stream, al; false at the first failed
  // check):
  // 006a9980 TEAM_CONTAINER_HISTORY: the date at +4 (vf +0xc), u8 +0x10,
  // +0x14 (0072c4d0 with 0), +0x18 (00738360), then one u32 (+0x1c).
  def(0x006a9980, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 8);
    t = u32(t); s = u32(s);
    let r = vat(R, u32(S - 8), u32(t + 4), 0xc, s);
    if (!ok8(r)) return lowByte(r, 0);
    r = at(R, u32(S - 8), W8, s, m.u8(u32(t + 0x10)));
    if (!ok8(r)) return lowByte(r, 0);
    r = at(R, u32(S - 0x10), 0x0072c4d0, DB, m.u32(u32(t + 0x14)), s, 0);
    if (!ok8(r)) return lowByte(r, 0);
    r = at(R, u32(S - 0xc), 0x00738360, DB, m.u32(u32(t + 0x18)), s);
    if (!ok8(r)) return lowByte(r, 0);
    r = at(R, u32(E - 0x14), W32, s, m.u32(u32(t + 0x1c)));
    return lowByte(r, ok8(r) ? 1 : 0);
  });
  // 006a9c90 TC_LEAGUE_HISTORY: +4 (00738360), u16 +8, u8 +0xa, the part
  // at +0xc (007e1c90).
  def(0x006a9c90, 1, 'u8', (R, t, s) => {
    const m = R.m, S = u32(R.sp - 8);
    t = u32(t); s = u32(s);
    let r = at(R, u32(S - 0xc), 0x00738360, DB, m.u32(u32(t + 4)), s);
    if (!ok8(r)) return lowByte(r, 0);
    r = at(R, u32(S - 8), W16, s, m.u16(u32(t + 8)));
    if (!ok8(r)) return lowByte(r, 0);
    r = at(R, u32(S - 8), W8, s, m.u8(u32(t + 0xa)));
    if (!ok8(r)) return lowByte(r, 0);
    r = at(R, u32(S - 8), 0x007e1c90, u32(t + 0xc), s);
    return lowByte(r, ok8(r) ? 1 : 0);
  });
  // 006abf30 TC_CUP_HISTORY: +4 (00738360), u16 +8, u8 +0xa, u8 +0xb, +0xc
  // and +0x10 (00548270).
  def(0x006abf30, 1, 'u8', (R, t, s) => {
    const m = R.m, S = u32(R.sp - 8);
    t = u32(t); s = u32(s);
    let r = at(R, u32(S - 0xc), 0x00738360, DB, m.u32(u32(t + 4)), s);
    if (!ok8(r)) return lowByte(r, 0);
    for (const [fn, v] of [[W16, () => m.u16(u32(t + 8))], [W8, () => m.u8(u32(t + 0xa))], [W8, () => m.u8(u32(t + 0xb))]]) {
      r = at(R, u32(S - 8), fn, s, v());
      if (!ok8(r)) return lowByte(r, 0);
    }
    for (const o of [0xc, 0x10]) {
      r = at(R, u32(S - 0xc), 0x00548270, DB, m.u32(u32(t + o)), s);
      if (!ok8(r)) return lowByte(r, 0);
    }
    return lowByte(r, 1);
  });
  // 007e1c90 (stream): +0 (007388a0 with 0, 1), u8 +4 .. +8, u16 +0xa,
  // +0xc, +0xe; no answer is looked at. True.
  def(0x007e1c90, 1, 'u8', (R, t, s) => {
    const m = R.m, S = u32(R.sp - 8);
    t = u32(t); s = u32(s);
    at(R, u32(S - 0x14), 0x007388a0, DB, m.u32(t), s, 0, 1);
    let r = 0;
    for (let k = 4; k <= 8; k++) r = at(R, u32(S - 8), W8, s, m.u8(u32(t + k)));
    for (const k of [0xa, 0xc, 0xe]) r = at(R, u32(S - 8), W16, s, m.u16(u32(t + k)));
    return lowByte(r, 1);
  });

  // The four record sizes (no arguments), each worked out once and kept in
  // a global (0 until then), as 006543f0: a blank record written to a
  // member (named at 00bfbba4, file type 00bfbb9c, version 1, mode 4) of
  // the folder from 00eee4e0, the size the difference of the stream's
  // positions around the write; the member removed, the record dropped,
  // the folder text freed, the FILE_TYPE and the name set back to 00ab534c
  // and the stream destroyed (not closed first). Cannot open: the same
  // clean-up, 0. c: the frame (E - S) and the locals (offsets from S),
  // the record's set-up, write and drop.
  function tcrSize(R, c) {
    const m = R.m, E = R.sp, S = u32(E - c.frame);
    if (m.u32(c.G) !== 0) return m.u32(c.G);
    const o = k => u32(S + k);
    const FS = o(c.FS), NAME = o(c.NAME), FT2 = o(c.FT2), F = o(c.F);
    at(R, u32(S - 4), FS_CTOR, FS);
    at(R, u32(S - 8), SET_NAME, NAME, 0x00bfbba4);
    m.w32(FT2, VT_FILE_TYPE);
    at(R, u32(S - 8), FT_INIT, FT2, 0x00bfbb9c);
    at(R, u32(S - 8), FOLDER_OF, F, 0x00eee4e0);
    c.init(R, S);
    m.w32(u32(S - 4), 0); m.w32(u32(S - 8), 1); m.w32(u32(S - 0xc), 4);
    const ft = u32(S - 0x1c);
    m.w32(ft, FT0);
    m.w32(ft, VT_FILE_TYPE);
    m.w32(u32(ft + 4), m.u32(u32(FT2 + 4)));
    m.w32(u32(ft + 8), m.u32(u32(FT2 + 8)));
    m.w32(o(c.FTP), ft);
    m.w16(u32(ft + 0xc), m.u16(u32(FT2 + 0xc)));
    m.w32(u32(S - 0x20), NAME); m.w32(u32(S - 0x24), F);
    const sp = R.sp;
    R.sp = u32(S - 0x28);
    let ok;
    try { ok = R.call(FS_OPEN, FS, F, NAME, ft, 4, 1, 0) & 0xff; } finally { R.sp = sp; }
    const cleanUp = () => {
      if (c.drop) c.drop(R, S);
      at(R, u32(S - 4), TEXT_FREE, F);
      m.w32(FT2, FT0);
      m.w32(NAME, FT0);
      at(R, u32(S - 4), FS_DTOR, FS);
    };
    if (!ok) { cleanUp(); return 0; }
    const p0 = u32(at(R, u32(S - 4), FS_POS, FS));
    c.write(R, S, FS);
    const p1 = u32(at(R, u32(S - 4), FS_POS, FS));
    m.w32(c.G, u32(p1 - p0));
    at(R, u32(S - 0xc), MEMBER_REMOVE, F, NAME, FT2);
    cleanUp();
    return m.u32(c.G);
  }
  // 006abd40: a TEAM_CONTAINER_HISTORY's size (00d53824). The record at
  // S+0x28: vftable 00bff034, a date at +4 (00add61c, 0, 1900, u8 +8 = 0),
  // +0x14 = +0x18 = 0 (its +0x10 and +0x1c are not set: the write takes
  // what the stack holds); 006a9980 writes it; the drop sets the date's and
  // the record's vftables back.
  def(0x006abd40, 0, 'u32', (R) => tcrSize(R, {
    frame: 0x4d0, G: 0x00d53824, FS: 0x88, NAME: 0x4c, FT2: 0xc, F: 0x1c, FTP: 0x48,
    init: (R2, S) => {
      const m = R2.m;
      m.w32(u32(S + 0x28), 0x00bff034);
      m.w16(u32(S + 0x32), 0x76c); m.w16(u32(S + 0x30), 0); m.w32(u32(S + 0x2c), VT_DATE); m.w8(u32(S + 0x34), 0);
      m.w32(u32(S + 0x3c), 0); m.w32(u32(S + 0x40), 0);
    },
    write: (R2, S, FS) => at(R2, u32(S - 8), 0x006a9980, u32(S + 0x28), FS),
    drop: (R2, S) => { R2.m.w32(u32(S + 0x2c), DATE0); R2.m.w32(u32(S + 0x28), FT0); },
  }));
  // 006b2910: a team container record's size (00d5382c). The record at
  // S+0x64: vftable 00bff054, u16 +4 = -1, the team container at +8
  // (006aa9b0); written as the u16 (its whole stack word to 00974410) and,
  // when that worked, the container with every part (006b1410, kind -1);
  // dropped by 00579740 and the vftable set back.
  def(0x006b2910, 0, 'u32', (R) => tcrSize(R, {
    frame: 0x88c, G: 0x00d5382c, FS: 0x444, NAME: 0x28, FT2: 8, F: 0x18, FTP: 0x24,
    init: (R2, S) => {
      R2.m.w32(u32(S + 0x64), 0x00bff054);
      at(R2, u32(S - 4), 0x006aa9b0, u32(S + 0x6c));
      R2.m.w16(u32(S + 0x68), 0xffff);
    },
    write: (R2, S, FS) => {
      if (ok8(at(R2, u32(S - 8), W16, FS, R2.m.u32(u32(S + 0x68))))) at(R2, u32(S - 0xc), 0x006b1410, u32(S + 0x6c), FS, 0xffffffff);
    },
    drop: (R2, S) => { at(R2, u32(S - 4), 0x00579740, u32(S + 0x6c)); R2.m.w32(u32(S + 0x64), FT0); },
  }));
  // 006aa4d0: a TC_LEAGUE_HISTORY's size (00d5381c). The record at S+0x1c:
  // vftable 00bf3ce0, +4 = +0xc = 0, bytes +0x10 .. +0x14 and u16 +0x16 ..
  // +0x1a = 0 (u16 +8 and u8 +0xa not set); 006a9c90 writes it; the drop
  // sets the vftable back.
  def(0x006aa4d0, 0, 'u32', (R) => tcrSize(R, {
    frame: 0x4cc, G: 0x00d5381c, FS: 0x84, NAME: 0x48, FT2: 0xc, F: 0x38, FTP: 0x44,
    init: (R2, S) => {
      const m = R2.m;
      m.w32(u32(S + 0x1c), 0x00bf3ce0); m.w32(u32(S + 0x20), 0); m.w32(u32(S + 0x28), 0);
      for (const k of [0x30, 0x2f, 0x2e, 0x2d, 0x2c]) m.w8(u32(S + k), 0);
      for (const k of [0x36, 0x34, 0x32]) m.w16(u32(S + k), 0);
    },
    write: (R2, S, FS) => at(R2, u32(S - 8), 0x006a9c90, u32(S + 0x1c), FS),
    drop: (R2, S) => R2.m.w32(u32(S + 0x1c), FT0),
  }));
  // 006b02a0: a TC_CUP_HISTORY's size (00d53828). The record at S+0x28:
  // vftable 00bf3cf0, +4 = +0xc = +0x10 = 0, u8 +0xb = -1 (u16 +8 and u8
  // +0xa not set); 006abf30 writes it; nothing to drop.
  def(0x006b02a0, 0, 'u32', (R) => tcrSize(R, {
    frame: 0x4c4, G: 0x00d53828, FS: 0x7c, NAME: 0x40, FT2: 0xc, F: 0x1c, FTP: 0x3c,
    init: (R2, S) => {
      const m = R2.m;
      m.w32(u32(S + 0x28), 0x00bf3cf0); m.w32(u32(S + 0x2c), 0); m.w32(u32(S + 0x38), 0); m.w32(u32(S + 0x34), 0);
      m.w8(u32(S + 0x33), 0xff);
    },
    write: (R2, S, FS) => at(R2, u32(S - 8), 0x006abf30, u32(S + 0x28), FS),
  }));

  // The size records leave fields unset (006abd40: +0x10, +0x1c; 006aa4d0
  // and 006b02a0: u16 +8, u8 +0xa; 006b2910: each history block's +0x28),
  // so the bytes written to the temporary member are what the stack held:
  // their calls (and the file objects' that make them) are compared with
  // the original's dead stack kept.
  for (const a of [0x006abd40, 0x006b2910, 0x006aa4d0, 0x006b02a0, 0x006b0640, 0x006b33a0, 0x006b07f0, 0x006b0cc0]) {
    SPEC[a].keepDead = true;
  }

  // 006b4980 TEAM_CONTAINER_RECORD_MANAGER::load (folder). Every team's
  // records dropped first (006b3870). The member named at 00bff96c opened
  // (as openMember); cannot open: an error line, the stream closed again,
  // false. A save before version 3 (u16 at S+0x456): 006b3a50 (not reached
  // on the saves seen: unported), the stream destroyed without the close,
  // true. Else four 0xac-byte file objects (006b0640, 006b33a0, 006b07f0,
  // 006b0cc0 with the names 00bffa14, 00bffa00, 00bff9ec, 00bff9dc, a
  // FILE_TYPE of type 00ab6258 and the folder text, which is freed after;
  // operator new giving 0 leaves the slot 0) into +0x18 .. +0x24. Then for
  // each record of the nations (00d54edc), then the clubs (00d54ef4): two
  // new team containers (0x3d8 bytes, 006aa9b0) and a 0x6c-byte record
  // (006a9e70) into the record's +0x50, +0x4c and +0x54, read in that order
  // (006b1c10, 006b1c10, 006a9730). Then for each entry of the array at +8
  // (u16 count +0x10) u32 +0, u8 +4, u8 +5. A failed read: 006b3870 and
  // 006b3a50, then the stream closed (vftable set back first) except after
  // the nations' second or third read, where it is destroyed without the
  // close; true either way. Done: closed, vftable set back, closed again,
  // true (al; the rest of eax is the last close's).
  def(0x006b4980, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4b0);
    t = u32(t);
    const FS = u32(S + 0x2c), NAME = u32(S + 0x468);
    m.w32(u32(S + 0x14), t); m.w32(u32(S + 0x10), 0);
    at(R, u32(S - 4), FS_CTOR, FS);
    at(R, u32(S - 4), 0x006b3870, t);
    m.w32(u32(S + 0x10), u32(S - 0x1c));
    const ok = openMember(R, S, FS, NAME, folder, 0x00bff96c);
    if (!ok) {
      at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00bffa44, 0);
      m.w32(FS, VT_FILE_STREAM);
      return lowByte(at(R, u32(S - 4), FS_CLOSE, FS), 0);
    }
    const dropBoth = () => {
      at(R, u32(S - 4), 0x006b3870, t);
      at(R, u32(S - 4), 0x006b3a50, t);
    };
    const failClose = () => {
      dropBoth();
      m.w32(FS, VT_FILE_STREAM);
      return lowByte(at(R, u32(S - 4), FS_CLOSE, FS), 1);
    };
    const failDtor = () => { dropBoth(); return lowByte(at(R, u32(S - 4), FS_DTOR, FS), 1); };
    if (m.u16(u32(S + 0x456)) < 3) {
      at(R, u32(S - 4), 0x006b3a50, t);
      return lowByte(at(R, u32(S - 4), FS_DTOR, FS), 1);
    }
    let flags = 0;
    const FILES = [[0x006b0640, 0x00bffa14, 0x18], [0x006b33a0, 0x00bffa00, 0x1c], [0x006b07f0, 0x00bff9ec, 0x20],
      [0x006b0cc0, 0x00bff9dc, 0x24]];
    FILES.forEach(([ctor, name, slot], k) => {
      const o = u32(newAt(R, u32(S - 8), 0xac));
      m.w32(u32(S + (k ? 0x18 : 0x1c)), o);
      let r = 0;
      if (o) {
        const ft = u32(S - 0x10);
        m.w32(u32(S + (k ? 0x1c : 0x10)), ft);
        m.w32(ft, FT0);
        m.w32(ft, VT_FILE_TYPE);
        at(R, u32(S - 0x18), FT_INIT, ft, 0x00ab6258);
        const nm = u32(S - 0x4c);
        m.w32(u32(S + (k ? 0x10 : 0x18)), nm);
        at(R, u32(S - 0x54), SET_NAME, nm, name);
        const txt = at(R, u32(S - 0x54), FOLDER_OF, u32(S + 0x20), 0x00eee4e0);
        flags |= 1 << k;
        m.w32(u32(S + 0xc), flags);
        r = u32(at(R, u32(S - 0x54), ctor, o, txt));
      }
      m.w32(u32(t + slot), r);
      if (flags & (1 << k)) {
        if (k < 3) flags &= ~(1 << k);
        at(R, u32(S - 4), TEXT_FREE, u32(S + 0x20));
      }
    });
    const count = TAB => i32(m.u32(u32(m.u32(m.u32(TAB)) + 8)));
    for (const TAB of [0x00d54edc, 0x00d54ef4]) {
      const nations = TAB === 0x00d54edc;
      if (count(TAB) <= 0) continue;
      let i = 0;
      do {
        let p = u32(newAt(R, u32(S - 8), 0x3d8));
        const a = p ? u32(at(R, u32(S - 4), 0x006aa9b0, p)) : 0;
        p = u32(newAt(R, u32(S - 8), 0x3d8));
        const b = p ? u32(at(R, u32(S - 4), 0x006aa9b0, p)) : 0;
        m.w32(u32(S + 0x10), b);
        p = u32(newAt(R, u32(S - 8), 0x6c));
        const c = p ? u32(at(R, u32(S - 4), 0x006a9e70, p)) : 0;
        const e = recordAt(R, u32(S - 8), TAB, i);
        m.w32(u32(e + 0x50), a); m.w32(u32(e + 0x4c), b); m.w32(u32(e + 0x54), c);
        if (!ok8(at(R, u32(S - 8), 0x006b1c10, a, FS))) return failClose();
        if (!ok8(at(R, u32(S - 8), 0x006b1c10, m.u32(u32(e + 0x4c)), FS))) return nations ? failDtor() : failClose();
        if (!ok8(at(R, u32(S - 8), 0x006a9730, m.u32(u32(e + 0x54)), FS))) return nations ? failDtor() : failClose();
        i++;
      } while (i < count(TAB));
    }
    if (i16(m.u16(u32(t + 0x10))) > 0) {
      let i = 0;
      do {
        const e = u32(vat(R, u32(S - 8), u32(t + 8), 0x24, i));
        if (!ok8(at(R, u32(S - 8), RD_U32, FS, e))) return failClose();
        if (!ok8(at(R, u32(S - 8), RD_U8, FS, u32(e + 4)))) return failClose();
        if (!ok8(at(R, u32(S - 8), RD_U8, FS, u32(e + 5)))) return failClose();
        i++;
      } while (i < i16(m.u16(u32(t + 0x10))));
    }
    at(R, u32(S - 4), FS_CLOSE, FS);
    m.w32(FS, VT_FILE_STREAM);
    return lowByte(at(R, u32(S - 4), FS_CLOSE, FS), 1);
  });

  const api = { PORTS: P, SPEC, openMember, closeAgain };
  if (node && module.exports) module.exports = api;
  else root.CMGameDbManagers = api;
})(this);
