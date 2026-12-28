// W1-M1: the small manager loads the load-game function 0043bb30 runs
// (news 0064f630, regeneration 0066d250, scouts 00674d30, training
// 006bf870), ported from cm0304.exe 4.1.5. Compared with the original step
// by step on save 222: each manager load is called once, so its in/out
// records in the call-level trace of the step (tools/game-oracle/
// w1m1_trace.py) are the whole step, compared with every live block
// (src/test/game-dbm1.test.js).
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
  const { at, vat, withRegs, saveReg } = B;

  const u32 = v => v >>> 0;
  const i16 = v => (v << 16) >> 16;
  const i8 = v => (v << 24) >> 24;

  const P = {};
  const SPEC = {};
  // def(addr, stack args, return width, fn): SPEC feeds the trace checks
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  const VT_FILE_TYPE0 = 0x00ab534c, VT_FILE_TYPE = 0x00ab60ac, TYPE_DAT = 0x00adda74;
  const VT_FILE_STREAM = 0x00ab5384, VT_DATE0 = 0x00ab53bc;
  const NEW = 0x009740c0, FREE_DATA = 0x00a3ff52, REALLOC = 0x00401050, REALLOC_HEAP = 0x00eecc70;
  const RD_U8 = 0x009741a0, RD_U16 = 0x009741b0, RD_U32 = 0x00974210;
  const FS_CTOR = 0x00401110, FS_DTOR = 0x00401170, FS_CLOSE = 0x00975390, FS_OPEN = 0x009750a0;
  const LOG_ERROR = 0x00981500, SET_NAME = 0x00981770, FT_INIT = 0x00401090;
  const REGISTRY = 0x009824d0, DATE_INIT = 0x009773e0;
  const FOLDER_OF = 0x009800e0, TEXT_FREE = 0x0097f700;

  // The manager loads open their member of the save as leg L's do
  // (game-db-managers.js openMember): with S the esp after the prologue,
  // 0, the wanted version and the mode pushed (S-4..S-0xc), a FILE_TYPE
  // built by value in the next 0x10 bytes (S-0x1c), its type set
  // (00401090, entered at S-0x24), the file name set (00981770 on NAME,
  // entered at S-0x24), and 009750a0 entered at S-0x28 with the folder
  // and NAME pushed over the two slots below the FILE_TYPE. Returns the
  // open's al.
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
  // openMember with a flag local: 1 is written to `flag` after the name
  // is set (the training load keeps its destructor state there)
  function openMemberFlag(R, S, FS, NAME, folder, name, ver, flag) {
    const m = R.m;
    m.w32(u32(S - 4), 0); m.w32(u32(S - 8), ver); m.w32(u32(S - 0xc), 3);
    const ft = u32(S - 0x1c);
    m.w32(ft, VT_FILE_TYPE0);
    m.w32(ft, VT_FILE_TYPE);
    at(R, u32(S - 0x24), FT_INIT, ft, TYPE_DAT);
    at(R, u32(S - 0x24), SET_NAME, NAME, name);
    m.w32(flag, 1);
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
  // operator new (009740c0) entered at sp, and what its frame leaves below
  // sp (see game-db-managers.js newAt): the caller's esi and edi it saves
  // (sp-4, sp-8; when the caller gives them), the size (sp-0xc) and the
  // return address of its malloc call (sp-0x10).
  function newAt(R, sp, n, regs) {
    const p = u32(at(R, sp, NEW, 0, n));
    const m = R.m;
    if (regs && regs.esi !== undefined) m.w32(u32(sp - 4), regs.esi);
    if (regs && regs.edi !== undefined) m.w32(u32(sp - 8), regs.edi);
    m.w32(u32(sp - 0xc), n);
    m.w32(u32(sp - 0x10), 0x009740d3);
    return p;
  }

  // The pointer-array destructors (the same template instance code at
  // several addresses): vftable set, each element given to vf +0x28 (with
  // the address of its slot, entered at E-0x28) and its slot cleared, the
  // data freed (00a3ff52, entered at E-0x20), count and capacity cleared,
  // then the base class's destructor (entered at E-0x1c).
  function ptrArrayDtor(R, t, vt, base) {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(t, vt);
    if (m.u32(u32(t + 4)) !== 0) {
      for (let i = 0; i < (m.i32(u32(t + 8))); i++) {
        vat(R, u32(E - 0x28), t, 0x28, u32(m.u32(u32(t + 4)) + 4 * i));
        m.w32(u32(m.u32(u32(t + 4)) + 4 * i), 0);
      }
      const d = m.u32(u32(t + 4));
      if (d !== 0) { at(R, u32(E - 0x20), FREE_DATA, null, d); m.w32(u32(t + 4), 0); }
    }
    m.w32(u32(t + 8), 0);
    m.w32(u32(t + 0xc), 0);
    return at(R, u32(E - 0x1c), base, t);
  }

  // -- NEWS::load (0064f630) ------------------------------------------------------
  // -- the news items ------------------------------------------------------------
  // 0074b760: u16 00d21de8 = 0x49.
  def(0x0074b760, 0, null, R => { R.m.w16(0x00d21de8, 0x49); return null; });
  // 0074b770 (NEWS_ITEM constructor): vftables 00c10a94 (+0), 00ab5e84
  // then 00ab5e90 (+4), a date at +0xc (vftable 00add61c, 0, 1900), u8 +8 /
  // +0x14 = 0, u16 +0x1e = 0x18, +0x18 = 0, u8 +0x1c = 0xff. Returns this.
  def(0x0074b770, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w32(u32(t + 4), 0x00ab5e84);
    m.w32(t, 0x00c10a94);
    m.w32(u32(t + 4), 0x00ab5e90);
    m.w16(u32(t + 0x12), 0x76c); m.w16(u32(t + 0x10), 0);
    m.w32(u32(t + 0xc), 0x00add61c);
    m.w8(u32(t + 0x14), 0);
    m.w16(u32(t + 0x1e), 0x18);
    m.w8(u32(t + 8), 0);
    m.w32(u32(t + 0x18), 0);
    m.w8(u32(t + 0x1c), 0xff);
    return t;
  });
  // 0074b4c0 NEWS_ITEM vf +8 (stream): u8 +8, the date +0xc (vf +0x10),
  // u32 +0x18, u16 +0x1e (009741e0), u8 +0x1c / +0x1d (entered at E-0x10),
  // then the item's own part: vf +0x5c (stream) (E-0x10), whose al is
  // returned. False at the first failure.
  def(0x0074b4c0, 1, 'u8', (R, t, s) => {
    const sp = u32(R.sp - 0x10);
    t = u32(t); s = u32(s);
    if (!(at(R, sp, RD_U8, s, u32(t + 8)) & 0xff)) return 0;
    if (!(vat(R, sp, u32(t + 0xc), 0x10, s) & 0xff)) return 0;
    if (!(at(R, sp, RD_U32, s, u32(t + 0x18)) & 0xff)) return 0;
    if (!(at(R, sp, 0x009741e0, s, u32(t + 0x1e)) & 0xff)) return 0;
    if (!(at(R, sp, RD_U8, s, u32(t + 0x1c)) & 0xff)) return 0;
    if (!(at(R, sp, RD_U8, s, u32(t + 0x1d)) & 0xff)) return 0;
    return vat(R, sp, t, 0x5c, s);
  });
  // 00402a60 NEWS_ITEM vf +0x34: u8 +0x1c.
  def(0x00402a60, 0, 'u8', (R, t) => R.m.u8(u32(t + 0x1c)));
  // 0042f0b0 (stream): an 8-byte value at +8 (00974330, entered at E-8).
  def(0x0042f0b0, 1, 'u8', (R, t, s) => ((at(R, u32(R.sp - 8), 0x00974330, u32(s), u32(t + 8)) & 0xff) ? 1 : 0));
  // 0076f1f0 (item, flag): the item is added to the box's list +0x38 (vf
  // +4) when its u32 +0x18 is above the last listed item's (vf +0x24 by
  // index, count u16 +0x40; -1 for none), and u16 +0x34 counts it when the
  // flag byte is set: true. Equal: the item is deleted (vf +0 (1)); below:
  // it is left alone; false. Calls entered at E-0x14.
  def(0x0076f1f0, 2, 'u8', (R, t, it, flag) => {
    const m = R.m, E = R.sp, sp = u32(E - 0x14);
    t = u32(t); it = u32(it);
    const n = m.u16(u32(t + 0x40));
    const mine = m.i32(u32(it + 0x18));
    const last = n ? m.i32(u32(u32(vat(R, sp, u32(t + 0x38), 0x24, n - 1)) + 0x18)) : -1;
    if (mine === last) { vat(R, sp, it, 0, 1); return 0; }
    if (mine < last) return 0;
    vat(R, sp, u32(t + 0x38), 4, it);
    if (flag & 0xff) m.w16(u32(t + 0x34), (m.u16(u32(t + 0x34)) + 1) & 0xffff);
    return 1;
  });

  // 00435240 (date): u16 +6, u16 +4 and u8 +8 copied from the argument (no
  // vftable). Returns this.
  def(0x00435240, 1, 'u32', (R, t, d) => {
    const m = R.m;
    t = u32(t); d = u32(d);
    m.w16(u32(t + 6), m.u16(u32(d + 6)));
    m.w16(u32(t + 4), m.u16(u32(d + 4)));
    m.w8(u32(t + 8), m.u8(u32(d + 8)));
    return t;
  });
  // 0074b7b0 (out): the item's date (+0xc) as a local (S+0xc, S = E-0x3c),
  // one day on (00995c20 (out local S+0x24, 1), entered at S-0xc) when the
  // signed byte +0x1d is 0 or 1, two (out local S+0x18) when it is 2; the
  // result stored by value at out (vftable 00add61c). Returns out.
  def(0x0074b7b0, 1, 'u32', (R, t, out) => {
    const m = R.m, E = R.sp, S = u32(E - 0x3c), L = u32(S + 0xc);
    t = u32(t); out = u32(out);
    let dx = m.u16(u32(t + 0x12)), bl = m.u8(u32(t + 0x14)), si = m.u16(u32(t + 0x10));
    m.w32(u32(S + 8), 0);
    m.w16(u32(S + 0x10), si); m.w16(u32(S + 0x12), dx);
    m.w32(L, 0x00add61c);
    m.w8(u32(S + 0x14), bl);
    const c = i8(m.u8(u32(t + 0x1d)));
    if (c >= 0 && c <= 2) {
      const r = u32(c <= 1 ? at(R, u32(S - 0xc), 0x00995c20, L, u32(S + 0x24), 1)
        : at(R, u32(S - 0xc), 0x00995c20, L, u32(S + 0x18), 2));
      dx = m.u16(u32(r + 6)); si = m.u16(u32(r + 4)); bl = m.u8(u32(r + 8));
      m.w16(u32(S + 0x12), dx); m.w16(u32(S + 0x10), si);
    }
    m.w16(u32(out + 4), si);
    m.w8(u32(out + 8), bl);
    m.w16(u32(out + 6), dx);
    m.w32(out, 0x00add61c);
    return out;
  });
  // 0064c5c0 (item, box): an unanswered-news record built by value below
  // the frame (S-0x14, S = E-0x3c): the item, the box, and the item's
  // reply date (0074b7b0 into S+0x10, entered at S-8) as a date (vftable
  // 00add61c; the record's last three bytes are what the stack held); the
  // item argument's slot E+4 then holds that record's address; appended
  // to +0x10 (vf +4, entered at S-0x18). u8 +0x20 = 1.
  def(0x0064c5c0, 2, null, (R, t, it, box) => {
    const m = R.m, E = R.sp, S = u32(E - 0x3c);
    t = u32(t); it = u32(it); box = u32(box);
    m.w16(u32(S + 0x2a), 0x76c); m.w16(u32(S + 0x28), 0);
    m.w32(u32(S + 0x24), 0x00add61c);
    m.w8(u32(S + 0x2c), 0);
    m.w32(u32(S + 0x1c), it);
    const d = u32(at(R, u32(S - 8), 0x0074b7b0, it, u32(S + 0x10)));
    const cx = m.u16(u32(d + 6)), dx = m.u16(u32(d + 4)), bl = m.u8(u32(d + 8));
    const A = u32(S - 0x14);
    m.w32(A, it); m.w32(u32(A + 4), box);
    m.w16(u32(A + 0xe), cx); m.w16(u32(S + 0x2a), cx);
    m.w16(u32(S + 0x28), dx); m.w16(u32(A + 0xc), dx);
    m.w32(u32(A + 8), 0x00add61c);
    m.w8(u32(A + 0x10), bl);
    m.w8(u32(S + 0x2c), bl);
    m.w32(u32(S + 0x20), box);
    m.w32(u32(E + 4), A);
    const w = k => m.u32(u32(A + 4 * k));
    vat(R, u32(S - 0x18), u32(t + 0x10), 4, w(0), w(1), w(2), w(3), w(4));
    m.w8(u32(t + 0x20), 1);
    return null;
  });
  // 0064c680 (record of 0x14 bytes by value: item, box, date): vf +4 of the
  // unanswered-news array (count +8, capacity +0xc, data +4): when full the
  // capacity grows by 50 and the data is reallocated (00a3ff4c, entered at
  // E-0x24; retried after 00973fe0 (E-0x1c)); the item and box stored, the
  // date copied (00435240, E-0x20). Returns the new count - 1.
  def(0x0064c680, 5, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const cap = m.u32(u32(t + 0xc));
    if (m.u32(u32(t + 8)) === cap) {
      const nc = u32(cap + 50), size = u32(nc * 20), d = m.u32(u32(t + 4));
      m.w32(u32(t + 0xc), nc);
      let p = u32(at(R, u32(E - 0x24), 0x00a3ff4c, null, d, size));
      while (p === 0 && size !== 0) {
        at(R, u32(E - 0x1c), 0x00973fe0, 0x00eecc70);
        p = u32(at(R, u32(E - 0x24), 0x00a3ff4c, null, d, size));
      }
      m.w32(u32(t + 4), p);
    }
    const n = m.u32(u32(t + 8));
    const e = u32(m.u32(u32(t + 4)) + 20 * n);
    m.w32(e, m.u32(u32(E + 4)));
    m.w32(u32(e + 4), m.u32(u32(E + 8)));
    at(R, u32(E - 0x20), 0x00435240, u32(e + 8), u32(E + 0xc));
    m.w32(u32(t + 8), u32(n + 1));
    return n;
  });

  // The news item constructors: NEWS_ITEM's (0074b770, entered at E-8),
  // then the kind's fields, in the original's order ([width, offset,
  // value]). Return this.
  function itemCtor(addr, writes) {
    def(addr, 0, 'u32', (R, t) => {
      const m = R.m;
      t = u32(t);
      at(R, u32(R.sp - 8), 0x0074b770, t);
      for (const [w, k, v] of writes) (w === 1 ? m.w8 : w === 2 ? m.w16 : m.w32).call(m, u32(t + k), v);
      return t;
    });
  }
  const D0 = VT_DATE0, YR = 0x76c;
  itemCtor(0x0064bf40, [[4, 0, 0x00bfb154], [4, 4, 0x00bfb148], [2, 0x50, 0], [4, 0x4c, D0], [2, 0x52, YR], [4, 0x58, 0],
    [1, 0x5c, 0], [4, 0x54, 0x00ab6028], [4, 0x24, 0], [4, 0x2c, 0], [4, 0x28, 0], [1, 0x70, 0], [1, 0x71, 0], [4, 0x64, 0]]);
  itemCtor(0x0064c250, [[4, 0, 0x00bfb334], [4, 4, 0x00bfb324], [4, 0x40, 0], [1, 0x44, 0], [4, 0x3c, 0x00ab6028], [4, 0x58, 0],
    [4, 0x5c, 0], [4, 0x60, 0], [4, 0x50, 0x00ab5e9c], [2, 0x6c, 0], [4, 0x68, 0x00ab5410], [4, 0x20, 0], [4, 0x28, 0], [4, 0x24, 0]]);
  itemCtor(0x0064c160, [[4, 0, 0x00bfb2bc], [4, 4, 0x00bfb2ac], [1, 0x40, 0], [1, 0x41, 0], [4, 0x44, 0], [2, 0x58, 0], [4, 0x54, D0],
    [2, 0x5a, YR], [4, 0x60, 0], [1, 0x64, 0], [4, 0x5c, 0x00ab6028], [4, 0x20, 0], [4, 0x2c, 0], [4, 0x28, 0], [4, 0x24, 0]]);
  itemCtor(0x0064c100, [[4, 0, 0x00bfb244], [4, 4, 0x00bfb234], [4, 0x28, 0], [1, 0x2c, 0], [4, 0x24, 0x00aca3f8], [4, 0x6c, 0],
    [1, 0x70, 0], [1, 0x71, 0], [1, 0x79, 0], [1, 0x7a, 0], [1, 0x72, 3], [1, 0x78, 1]]);
  itemCtor(0x00648c60, [[4, 0x20, 0], [4, 0x28, 0], [4, 0x24, 0], [1, 0x34, 0], [4, 0, 0x00bf998c], [4, 4, 0x00bf9980]]);
  itemCtor(0x00648d20, [[4, 0x20, 0], [4, 0x28, 0], [4, 0x24, 0], [1, 0x3c, 0], [1, 0x3d, 0], [4, 0, 0x00bf9af4], [4, 4, 0x00bf9ae4]]);
  itemCtor(0x00648ca0, [[4, 0x20, 0], [4, 0x28, 0], [4, 0x24, 0], [4, 0x30, 0], [1, 0x40, 0], [4, 0, 0x00bf9a04], [4, 4, 0x00bf99f4]]);
  itemCtor(0x00648b60, [[4, 0, 0x00bf9794], [4, 4, 0x00bf9788], [4, 0x20, 0]]);
  itemCtor(0x0064a4a0, [[4, 0, 0x00bfac24], [4, 4, 0x00bfac14], [2, 0x30, 0], [4, 0x2c, D0], [2, 0x32, YR], [2, 0x60, 0],
    [4, 0x5c, D0], [2, 0x62, YR], [2, 0x74, 0], [4, 0x70, 0x00ab5410]]);
  // 005cf410 (value; pointer array with i16 count +8 and u16 capacity
  // +0xc): when full the capacity grows by 50 and the data is reallocated
  // (00a3ff4c, entered at E-0x18; retried after 00973fe0 (E-0x10)). The
  // value is stored, the count incremented. Returns the new count - 1.
  def(0x005cf410, 1, 'u32', (R, t, v) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const cap = m.u16(u32(t + 0xc));
    if (m.u16(u32(t + 8)) === cap) {
      const nc = (cap + 50) & 0xffff, size = u32(i16(nc) * 4), d = m.u32(u32(t + 4));
      m.w16(u32(t + 0xc), nc);
      let p = u32(at(R, u32(E - 0x18), 0x00a3ff4c, null, d, size));
      while (p === 0 && size !== 0) {
        at(R, u32(E - 0x10), 0x00973fe0, 0x00eecc70);
        p = u32(at(R, u32(E - 0x18), 0x00a3ff4c, null, d, size));
      }
      m.w32(u32(t + 4), p);
    }
    const n = i16(m.u16(u32(t + 8)));
    m.w32(u32(m.u32(u32(t + 4)) + 4 * n), u32(v));
    m.w16(u32(t + 8), (n + 1) & 0xffff);
    return u32(i16((n + 1) & 0xffff) - 1);
  });
  // 0040fb70 (out, stream, table; ecx unused): as 004e2ad0 with a u32
  // index: *out = 0; a text stream goes to 0040f510 (entered at E-0x14);
  // else the index read into E+4 (E-0xc): -1 true, negative or not below
  // the table's count false, else *out = 00404730 (table, index) (E-0xc).
  def(0x0040fb70, 3, 'u8', (R, _, out, s, tbl) => {
    const m = R.m, E = R.sp;
    out = u32(out); s = u32(s); tbl = u32(tbl);
    m.w32(out, 0);
    if (m.u8(u32(s + 8)) === 0) return at(R, u32(E - 0x14), 0x0040f510, null, out, s, tbl);
    if (!(at(R, u32(E - 0xc), RD_U32, s, u32(E + 4)) & 0xff)) return 0;
    const v = m.i32(u32(E + 4));
    if (v === -1) return 1;
    if (v < 0) return 0;
    if (v >= m.i32(u32(m.u32(tbl) + 8))) return 0;
    m.w32(out, u32(at(R, u32(E - 0xc), 0x00404730, tbl, v)));
    return 1;
  });

  // A run of reads with every call entered at sp; false at the first
  // failure. Steps: [reader, offset] for the stream's readers, or
  // ['vf', offset, slot] for a part's own virtual read.
  function reads(R, sp, t, s, steps) {
    for (const st of steps) {
      const r = st[0] === 'vf' ? vat(R, sp, u32(t + st[1]), st[2], s) : at(R, sp, st[0], s, u32(t + st[1]));
      if (!(r & 0xff)) return 0;
    }
    return 1;
  }
  const RD_U16B = 0x009741e0, RD_U64 = 0x00974330;
  // The u16 index references (004e2ad0's pattern, ecx unused; args out,
  // stream, table) with their text-stream readers.
  function refU16(addr, text) {
    def(addr, 3, 'u8', (R, _, out, s, tbl) => {
      const m = R.m, E = R.sp;
      out = u32(out); s = u32(s); tbl = u32(tbl);
      m.w32(out, 0);
      if (m.u8(u32(s + 8)) === 0) return at(R, u32(E - 0x14), text, null, out, s, tbl);
      if (!(at(R, u32(E - 0xc), RD_U16, s, u32(E + 4)) & 0xff)) return 0;
      const v = i16(m.u16(u32(E + 4)));
      if (v === -1) return 1;
      if (v < 0) return 0;
      if (v >= m.i32(u32(m.u32(tbl) + 8))) return 0;
      m.w32(out, u32(at(R, u32(E - 0xc), 0x00404730, tbl, v)));
      return 1;
    });
  }
  refU16(0x004b9c30, 0x004b7920);
  refU16(0x005529a0, 0x00552870);
  // 0054dbb0 SQUAD_NUMBERS_NEWS vf +0x5c (stream): a club reference +0x20
  // (0073bf10, entered at E-0xc).
  def(0x0054dbb0, 1, 'u8', (R, t, s) => at(R, u32(R.sp - 0xc), 0x0073bf10, 0x00d54ec8, u32(t + 0x20), u32(s)));
  // 0055e930 MANAGER_APPOINTED_NEWS vf +0x5c (stream): 0041f740 on +0x20,
  // u16 +0x10a, u8 +0x108, +0x10d, +0x10c, +0x10e (entered at E-0x10).
  def(0x0055e930, 1, 'u8', (R, t, s) => {
    const sp = u32(R.sp - 0x10);
    t = u32(t); s = u32(s);
    if (!(at(R, sp, 0x0041f740, u32(t + 0x20), s) & 0xff)) return 0;
    return reads(R, sp, t, s, [[RD_U16, 0x10a], [RD_U8, 0x108], [RD_U8, 0x10d], [RD_U8, 0x10c], [RD_U8, 0x10e]]);
  });
  // 004b3270 (stream): u8 +0, u8 +1, u32 +4 (entered at E-0x10). 1 / 0.
  def(0x004b3270, 1, 'u32', (R, t, s) => reads(R, u32(R.sp - 0x10), u32(t), u32(s), [[RD_U8, 0], [RD_U8, 1], [RD_U32, 4]]));
  // 0041df00 (stream): u8 +0, u32 +4 / +0x10 / +0x14, u8 +0x18 / +0x19, the
  // date +0x1c (vf +0x10) (entered at E-0x10).
  def(0x0041df00, 1, 'u8', (R, t, s) => reads(R, u32(R.sp - 0x10), u32(t), u32(s),
    [[RD_U8, 0], [RD_U32, 4], [RD_U32, 0x10], [RD_U32, 0x14], [RD_U8, 0x18], [RD_U8, 0x19], ['vf', 0x1c, 0x10]]));
  // 00420fe0 (news item constructor, kind 502): NEWS_ITEM's (entered at
  // E-0x18), vftables 00adb3bc / 00adb3b0, then 0041e050 on +0x20 (E-0x18).
  // Returns this.
  def(0x00420fe0, 0, 'u32', (R, t) => {
    const m = R.m, sp = u32(R.sp - 0x18);
    t = u32(t);
    at(R, sp, 0x0074b770, t);
    m.w32(t, 0x00adb3bc); m.w32(u32(t + 4), 0x00adb3b0);
    at(R, sp, 0x0041e050, u32(t + 0x20));
    return t;
  });

  // 0041e010 (no export entry; the 0x24-byte element constructor of
  // 0041e050's two arrays): +8 = 00ab5410, u16 +0xc = 0, a date at +0x1c
  // (base vftable, 0, 1900), u8 +0 = 0, +4 / +0x10 / +0x14 = -1, u8 +0x18 =
  // 0, u8 +0x19 = 3. Returns this.
  def(0x0041e010, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w32(u32(t + 8), 0x00ab5410); m.w16(u32(t + 0xc), 0);
    m.w32(u32(t + 0x1c), VT_DATE0); m.w16(u32(t + 0x22), 0x76c); m.w16(u32(t + 0x20), 0);
    m.w8(t, 0);
    m.w32(u32(t + 4), 0xffffffff); m.w32(u32(t + 0x10), 0xffffffff); m.w32(u32(t + 0x14), 0xffffffff);
    m.w8(u32(t + 0x18), 0); m.w8(u32(t + 0x19), 3);
    return t;
  });
  // 0041e050: two arrays of 2 x 0x24 bytes at +0x58 and +0xa0 built (the
  // vector constructor 00a400ac with 0041e010 / 0041c5b0, entered at
  // E-0x30), then the fixed fields cleared (+4 .. +0x55 as below), u8 +0x3d
  // = 3, +0x3e = 2, +0 = 1. Returns this.
  def(0x0041e050, 0, 'u32', (R, t) => {
    const m = R.m, sp = u32(R.sp - 0x30);
    t = u32(t);
    at(R, sp, 0x00a400ac, 0, u32(t + 0x58), 0x24, 2, 0x0041e010, 0x0041c5b0);
    at(R, sp, 0x00a400ac, 0, u32(t + 0xa0), 0x24, 2, 0x0041e010, 0x0041c5b0);
    for (const k of [8, 4, 0xc, 0x10]) m.w32(u32(t + k), 0);
    for (const k of [0x14, 0x15, 0x20, 0x18, 0x28, 0x30, 0x3c]) m.w8(u32(t + k), 0);
    m.w16(u32(t + 0x40), 0); m.w16(u32(t + 0x42), 0);
    for (const k of [0x44, 0x45, 0x4b, 0x3b, 0x38, 0x39, 0x3a]) m.w8(u32(t + k), 0);
    for (const k of [0x1c, 0x2c, 0x34, 0x24]) m.w32(u32(t + k), 0);
    m.w16(u32(t + 0x46), 0);
    for (const k of [0x48, 0x49, 0x4a]) m.w8(u32(t + k), 0);
    m.w32(u32(t + 0x50), 0); m.w32(u32(t + 0x4c), 0);
    for (const k of [0x54, 0x55, 0x16, 0x17]) m.w8(u32(t + k), 0);
    m.w8(u32(t + 0x3d), 3); m.w8(u32(t + 0x3e), 2); m.w8(t, 1);
    return t;
  });
  itemCtor(0x00621780, [[1, 0x20, 0], [4, 0, 0x00bf5f04], [4, 4, 0x00bf5ef8], [2, 0x64, 0], [4, 0x60, 0x00ab5410],
    [4, 0x80, 0], [4, 0x84, 0], [4, 0x88, 0], [4, 0x78, 0x00ab5e9c], [4, 0xc8, 0], [4, 0xcc, 0], [4, 0xd0, 0], [4, 0xc0, 0x00ab5e9c],
    ...[0x24, 0x28, 0x2c, 0x30, 0x34, 0x38, 0x3c, 0x40, 0x48, 0x4c, 0x58, 0x5c].map(k => [4, k, 0]), [2, 0x64, 0], [4, 0x68, 0],
    [1, 0x6c, 0], [4, 0x70, 0], [4, 0x80, 0], [4, 0x84, 0], [4, 0x88, 0], [4, 0x90, 0], [4, 0x94, 0], [1, 0x98, 0], [4, 0x9c, 0],
    [4, 0xa0, 0], [4, 0xa4, 0], [1, 0xa8, 0], [1, 0xa9, 0], [1, 0xaa, 0], ...[0xac, 0xb0, 0xb4, 0xb8, 0xc8, 0xcc, 0xd0].map(k => [4, k, 0])]);
  // 00582410 TRANSFER_OFFER_ACCEPTED_NEWS vf +0x5c (stream): a person +0x20
  // (00741360), clubs +0x24 / +0x28 (0073bf10) (entered at E-0x14), u8
  // +0x2c, u16 +0x2e (E-0x10), 0073bbe0 on +0x30 (E-0x14), and u8 +0x34
  // when the news version (00d21de8) is 0x1d or more. False at the first
  // failure.
  def(0x00582410, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, DB = 0x00d54ec8, a = u32(E - 0x14), b = u32(E - 0x10);
    t = u32(t); s = u32(s);
    if (!(at(R, a, 0x00741360, DB, u32(t + 0x20), s) & 0xff)) return 0;
    if (!(at(R, a, 0x0073bf10, DB, u32(t + 0x24), s) & 0xff)) return 0;
    if (!(at(R, a, 0x0073bf10, DB, u32(t + 0x28), s) & 0xff)) return 0;
    if (!reads(R, b, t, s, [[RD_U8, 0x2c], [RD_U16, 0x2e]])) return 0;
    if (!(at(R, a, 0x0073bbe0, DB, u32(t + 0x30), s) & 0xff)) return 0;
    if (m.u16(0x00d21de8) < 0x1d) return 1;
    return (at(R, b, RD_U8, s, u32(t + 0x34)) & 0xff) ? 1 : 0;
  });
  // 00583ac0 TRANSFER_OFFER_CONTRACT_NEWS vf +0x5c (stream): the answers
  // are not looked at: a person +0x20, clubs +0x24 / +0x28 (entered at
  // E-0x14), u32 +0x2c / +0x30, u8 +0x34, u32 +0x38, and from news version
  // 5 u8 +0x3c / +0x3d (E-0x10). True.
  def(0x00583ac0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, DB = 0x00d54ec8, a = u32(E - 0x14), b = u32(E - 0x10);
    t = u32(t); s = u32(s);
    at(R, a, 0x00741360, DB, u32(t + 0x20), s);
    at(R, a, 0x0073bf10, DB, u32(t + 0x24), s);
    at(R, a, 0x0073bf10, DB, u32(t + 0x28), s);
    for (const [f, k] of [[RD_U32, 0x2c], [RD_U32, 0x30], [RD_U8, 0x34], [RD_U32, 0x38]]) at(R, b, f, s, u32(t + k));
    if (m.u16(0x00d21de8) >= 5) { at(R, b, RD_U8, s, u32(t + 0x3c)); at(R, b, RD_U8, s, u32(t + 0x3d)); }
    return 1;
  });

  // The news items' own reads (vf +0x5c): two pushes for the database
  // references (00741360 a person, 0073bf10 a club, 0073bbe0; entered at
  // E-0x14), one for the stream's readers and the parts' reads (E-0x10).
  // Each returns whether the read worked.
  const NEWS_VER = 0x00d21de8;
  function newsReads(R, t, s, deeper) {
    const E = u32(R.sp - (deeper || 0)), a = u32(E - 0x14), b = u32(E - 0x10), DB = 0x00d54ec8;
    const ok = v => (v & 0xff) !== 0;
    return {
      P: k => ok(at(R, a, 0x00741360, DB, u32(t + k), s)),
      C: k => ok(at(R, a, 0x0073bf10, DB, u32(t + k), s)),
      B: k => ok(at(R, a, 0x0073bbe0, DB, u32(t + k), s)),
      b: k => ok(at(R, b, RD_U8, s, u32(t + k))),
      w: k => ok(at(R, b, RD_U16, s, u32(t + k))),
      d: k => ok(at(R, b, RD_U32, s, u32(t + k))),
      f: (fn, k) => ok(at(R, b, fn, u32(t + k), s)),
      rd: (fn, k) => ok(at(R, b, fn, s, u32(t + k))),
      // 00419130 with the table 00d54ef4 (three pushes)
      I: k => ok(at(R, u32(a - 4), 0x00419130, DB, u32(t + k), s, R.m.u32(0x00d54ef4))),
      vf: (k, slot) => ok(vat(R, b, u32(t + k), slot, s)),
      ver: () => R.m.u16(NEWS_VER),
    };
  }
  // 00583120 TRANSFER_OFFER_REJECTED_NEWS vf +0x5c: person +0x20, clubs
  // +0x24 / +0x28, 0073bbe0 +0x30, u8 +0x3d / +0x3e / +0x3c, u16 +0x38, u32
  // +0x2c, u8 +0x3a / +0x3b, 0073bbe0 +0x34; u8 +0x3f from news version 0x10
  // (before it 0); u8 +0x40 from 0x1d.
  def(0x00583120, 1, 'u8', (R, t, s) => {
    t = u32(t); s = u32(s);
    const r = newsReads(R, t, s);
    if (!(r.P(0x20) && r.C(0x24) && r.C(0x28) && r.B(0x30) && r.b(0x3d) && r.b(0x3e) && r.b(0x3c) && r.w(0x38) &&
      r.d(0x2c) && r.b(0x3a) && r.b(0x3b) && r.B(0x34))) return 0;
    if (r.ver() < 0x10) R.m.w8(u32(t + 0x3f), 0);
    else if (!r.b(0x3f)) return 0;
    if (r.ver() >= 0x1d && !r.b(0x40)) return 0;
    return 1;
  });
  // 00584190 TRANSFER_OFFER_CONFIRMATION_NEWS vf +0x5c: person +0x20, clubs
  // +0x24 / +0x28 / +0x2c, u32 +0x30 / +0x34 / +0x38, u8 +0x3c, u16 +0x3e,
  // 004b3270 on +0x40, u8 +0x48, u32 +0x4c, u8 +0x50; u8 +0x51 = 0, read
  // from news version 0x11; the date +0x54 set to (0, 1900), read (vf
  // +0x10) from 0x26; u8 +0x3d = 0, read from 0x3e.
  def(0x00584190, 1, 'u8', (R, t, s) => {
    const m = R.m;
    t = u32(t); s = u32(s);
    const r = newsReads(R, t, s);
    if (!(r.P(0x20) && r.C(0x24) && r.C(0x28) && r.C(0x2c) && r.d(0x30) && r.d(0x34) && r.d(0x38) && r.b(0x3c) &&
      r.w(0x3e) && r.f(0x004b3270, 0x40) && r.b(0x48) && r.d(0x4c) && r.b(0x50))) return 0;
    m.w8(u32(t + 0x51), 0);
    if (r.ver() >= 0x11 && !r.b(0x51)) return 0;
    m.w16(u32(t + 0x5a), 0x76c); m.w16(u32(t + 0x58), 0);
    if (r.ver() >= 0x26 && !r.vf(0x54, 0x10)) return 0;
    m.w8(u32(t + 0x3d), 0);
    if (r.ver() >= 0x3e && !r.b(0x3d)) return 0;
    return 1;
  });

  // A byte count (local E-5; before news version 0x3e at most 3) of
  // person references (local E-4, entered at E-0x24) appended to the list
  // L (vf +4, E-0x20): the frame of 00584340 and 0058bfe0.
  function newsPersons(R, s, L) {
    const m = R.m, E = R.sp, N = u32(E - 5), REF = u32(E - 4);
    if (!(at(R, u32(E - 0x1c), RD_U8, s, N) & 0xff)) return 0;
    if (m.u16(NEWS_VER) < 0x3e && i8(m.u8(N)) >= 3) m.w8(N, 3);
    for (let bl = 0; i8(bl) < i8(m.u8(N)); bl = (bl + 1) & 0xff) {
      if (!(at(R, u32(E - 0x24), 0x00741360, 0x00d54ec8, REF, s) & 0xff)) return 0;
      vat(R, u32(E - 0x20), L, 4, m.u32(REF));
    }
    return 1;
  }
  // 0058bfe0 TRANSFER_OFFER_NEWS vf +0x5c (as 00584340's frame): the list
  // +0x54 emptied; u8 +0x20, person +0x24, clubs +0x28 / +0x2c, 0073bbe0
  // +0x30, u32 +0x34 .. +0x40, u8 +0x44 .. +0x48, the date +0x4c (vf +0x10);
  // the persons list +0x54; u8 +0x60, 00419130 +0x64, u8 +0x68, u16 +0x6a /
  // +0x6c; u8 +0x6e = 0, read above news version 0x10; u8 +0x6f = 0, read
  // from 0x2a; u8 +0x71 / +0x70 = 0, both read from 0x29; +0x74 = 0, a club
  // read into it from 0x32.
  def(0x0058bfe0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, L = u32(t + 0x54);
    t = u32(t); s = u32(s);
    vat(R, u32(E - 0x20), L, 0x18, 1, 1);
    const r = newsReads(R, t, s, 0xc), r2 = newsReads(R, t, s, 0x10);
    if (!(r.b(0x20) && r.P(0x24) && r.C(0x28) && r.C(0x2c) && r.B(0x30) && r.d(0x34) && r.d(0x38) && r.d(0x3c) &&
      r.d(0x40) && r.b(0x44) && r.b(0x45) && r.b(0x46) && r.b(0x47) && r.b(0x48) && r.vf(0x4c, 0x10))) return 0;
    if (!newsPersons(R, s, L)) return 0;
    if (!(r2.b(0x60) && r2.I(0x64) && r2.b(0x68) && r2.w(0x6a) && r2.w(0x6c))) return 0;
    m.w8(u32(t + 0x6e), 0);
    if (r.ver() > 0x10 && !r2.b(0x6e)) return 0;
    m.w8(u32(t + 0x6f), 0);
    if (r.ver() >= 0x2a && !r2.b(0x6f)) return 0;
    m.w8(u32(t + 0x71), 0); m.w8(u32(t + 0x70), 0);
    if (r.ver() >= 0x29 && !(r2.b(0x70) && r2.b(0x71))) return 0;
    m.w32(u32(t + 0x74), 0);
    if (r.ver() >= 0x32 && !r2.C(0x74)) return 0;
    return 1;
  });

  // 0058c290 TRANSFER_CONTRACT_DECISION_NEWS vf +0x5c (pushes ecx, esi,
  // edi; then ebx, then ebp: the calls go 4 bytes deeper each time):
  // person +0x20, clubs +0x30 / +0x34, u8 +0x38 / +0x39, u32 +0x3c / +0x40,
  // person +0x44, club +0x48, u8 +0x4c, persons +0x50 / +0x54, u32 +0x5c /
  // +0x60; 009742a0 on +0x58, u32 +0x64, 009742a0 on +0x58 again, u8 +0x68,
  // 0073bbe0 +0x6c; the list +0x24 emptied (vf +0x18 (1, 1)) and a byte
  // count (read into the stream argument's slot E+4) of club references
  // (local E-4) appended to it; from news version 5 u8 +0x70 .. +0x72; from
  // 7 004b9c30 on +0x74 with 00d54ed8 (before it +0x74 = 0); from 0x25 u8
  // +0x78; from 0x29 u8 +0x79 / +0x7a (before it both 0).
  def(0x0058c290, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, DB = 0x00d54ec8, L = u32(t + 0x24), N = u32(E + 4), REF = u32(E - 4);
    t = u32(t); s = u32(s);
    const r = newsReads(R, t, s, 4), r8 = newsReads(R, t, s, 8), rc = newsReads(R, t, s, 0xc);
    if (!(r.P(0x20) && r.C(0x30) && r.C(0x34) && r.b(0x38) && r.b(0x39) && r.d(0x3c) && r.d(0x40) && r.P(0x44) &&
      r.C(0x48) && r.b(0x4c) && r.P(0x50) && r.P(0x54) && r.d(0x5c) && r.d(0x60))) return 0;
    if (!(r8.rd(0x009742a0, 0x58) && r8.d(0x64) && r8.rd(0x009742a0, 0x58) && r8.b(0x68) && r8.B(0x6c))) return 0;
    vat(R, u32(E - 0x20), L, 0x18, 1, 1);
    if (!(at(R, u32(E - 0x1c), RD_U8, s, N) & 0xff)) return 0;
    for (let bl = 0; i8(bl) < i8(m.u8(N)); bl = (bl + 1) & 0xff) {
      if (!(at(R, u32(E - 0x20), 0x0073bf10, DB, REF, s) & 0xff)) return 0;
      vat(R, u32(E - 0x1c), L, 4, m.u32(REF));
    }
    if (r.ver() >= 5 && !(rc.b(0x70) && rc.b(0x71) && rc.b(0x72))) return 0;
    if (r.ver() >= 7) {
      if (!(at(R, u32(E - 0x24), 0x004b9c30, DB, u32(t + 0x74), s, m.u32(0x00d54ed8)) & 0xff)) return 0;
    } else m.w32(u32(t + 0x74), 0);
    if (r.ver() >= 0x25 && !rc.b(0x78)) return 0;
    if (r.ver() >= 0x29) { if (!(rc.b(0x79) && rc.b(0x7a))) return 0; } else { m.w8(u32(t + 0x7a), 0); m.w8(u32(t + 0x79), 0); }
    return 1;
  });

  // 0056f830 MEDIA_TRANSFER_SPECULATION_NEWS vf +0x5c (pushes ebx, esi,
  // edi: the calls 4 bytes deeper than newsReads' default); the answers
  // are not looked at: club +0x24, persons +0x28 / +0x2c, club +0x30,
  // persons +0x34 .. +0x40, u16 +0x44, clubs +0x48 / +0x4c, 00419130 +0x58 /
  // +0x5c (00d54ef4), 00548860 +0x50 / +0x54 (00d54f20), u16 +0x64, u32
  // +0x68, 005529a0 +0x70 (00d54eec), u8 +0x6c, 0042f0b0 on +0x78, 0073bbe0
  // +0x90, person +0x94, u8 +0x98, 0073bbe0 +0x9c, person +0xa0, u32 +0xa4;
  // u8 +0xa8 / +0xa9 / +0xaa read from news version 0xd / 0x15 / 0x3b
  // (else 0); from 0x3f u32 +0xb4 / +0xb8 / +0xb0 and person +0xac (else
  // all 0); from 0x42 0042f0b0 on +0xc0. True.
  def(0x0056f830, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, DB = 0x00d54ec8;
    t = u32(t); s = u32(s);
    const r = newsReads(R, t, s, 4);
    const three = (fn, k, tbl) => at(R, u32(E - 0x1c), fn, DB, u32(t + k), s, m.u32(tbl));
    r.C(0x24); r.P(0x28); r.P(0x2c); r.C(0x30); r.P(0x34); r.P(0x38); r.P(0x3c); r.P(0x40); r.w(0x44);
    r.C(0x48); r.C(0x4c);
    three(0x00419130, 0x58, 0x00d54ef4); three(0x00419130, 0x5c, 0x00d54ef4);
    three(0x00548860, 0x50, 0x00d54f20); three(0x00548860, 0x54, 0x00d54f20);
    r.w(0x64); r.d(0x68);
    three(0x005529a0, 0x70, 0x00d54eec);
    r.b(0x6c); r.f(0x0042f0b0, 0x78); r.B(0x90); r.P(0x94); r.b(0x98); r.B(0x9c); r.P(0xa0); r.d(0xa4);
    for (const [k, v] of [[0xa8, 0xd], [0xa9, 0x15], [0xaa, 0x3b]]) { if (r.ver() >= v) r.b(k); else m.w8(u32(t + k), 0); }
    if (r.ver() >= 0x3f) { r.d(0xb4); r.d(0xb8); r.d(0xb0); r.P(0xac); } else for (const k of [0xb4, 0xb8, 0xb0, 0xac]) m.w32(u32(t + k), 0);
    if (r.ver() >= 0x42) r.f(0x0042f0b0, 0xc0);
    return 1;
  });

  // 0041f740 (this, stream; the part +0x20 of 0055e930's item; pushes
  // esi, edi, later ebx, then ebp): club +8, 0040fb70 +4 (00d54edc), 0073bbe0
  // +0xc / +0x4c, person +0x10 (database references entered at E-0x14 / the
  // three-push one E-0x18); u8 +0x14 / +0x15, u16 +0x42, u8 +0x44 / +0x18 /
  // +0x28 / +0x30 (E-0x10); then (E-0x14) u8 +0x45, +0x3c .. +0x3e, u16 +0x40
  // / +0x46, u8 +0x48 .. +0x4a, u32 +0x50, u8 +0x45 again, +0x3a, +0x38,
  // +0x39, +0x3b, u32 +0x1c / +0x2c / +0x34 / +0x24, u8 +0x4b; then (E-0x18)
  // above database version 0x3a (u16 00d54f76) u8 +0x54 / +0x55 and
  // 0041df00 on +0x58 + 0x24 i and +0xa0 + 0x24 i (i = 0, 1) (else +0x54 /
  // +0x55 = 0); u8 +0x16 / +0x17; above database version 0x58 u8 +0, else
  // +0 = 1. False at the first failure.
  def(0x0041f740, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, DB = 0x00d54ec8;
    t = u32(t); s = u32(s);
    const ok = v => (v & 0xff) !== 0, rd = (sp, f, k) => ok(at(R, sp, f, s, u32(t + k)));
    const e10 = u32(E - 0x10), e14 = u32(E - 0x14), e18 = u32(E - 0x18);
    if (!ok(at(R, e14, 0x0073bf10, DB, u32(t + 8), s))) return 0;
    if (!ok(at(R, e18, 0x0040fb70, DB, u32(t + 4), s, m.u32(0x00d54edc)))) return 0;
    if (!ok(at(R, e14, 0x0073bbe0, DB, u32(t + 0xc), s))) return 0;
    if (!ok(at(R, e14, 0x0073bbe0, DB, u32(t + 0x4c), s))) return 0;
    if (!ok(at(R, e14, 0x00741360, DB, u32(t + 0x10), s))) return 0;
    for (const [f, k] of [[RD_U8, 0x14], [RD_U8, 0x15], [RD_U16, 0x42], [RD_U8, 0x44], [RD_U8, 0x18], [RD_U8, 0x28], [RD_U8, 0x30]])
      if (!rd(e10, f, k)) return 0;
    for (const [f, k] of [[RD_U8, 0x45], [RD_U8, 0x3c], [RD_U8, 0x3d], [RD_U8, 0x3e], [RD_U16, 0x40], [RD_U16, 0x46],
      [RD_U8, 0x48], [RD_U8, 0x49], [RD_U8, 0x4a], [RD_U32, 0x50], [RD_U8, 0x45], [RD_U8, 0x3a], [RD_U8, 0x38], [RD_U8, 0x39],
      [RD_U8, 0x3b], [RD_U32, 0x1c], [RD_U32, 0x2c], [RD_U32, 0x34], [RD_U32, 0x24], [RD_U8, 0x4b]])
      if (!rd(e14, f, k)) return 0;
    const dbv = m.u16(0x00d54f76);
    if (dbv > 0x3a) {
      if (!(rd(e18, RD_U8, 0x54) && rd(e18, RD_U8, 0x55))) return 0;
      for (let i = 0; i < 2; i++) {
        if (!ok(at(R, e18, 0x0041df00, u32(t + 0x58 + 0x24 * i), s))) return 0;
        if (!ok(at(R, e18, 0x0041df00, u32(t + 0xa0 + 0x24 * i), s))) return 0;
      }
    } else { m.w8(u32(t + 0x54), 0); m.w8(u32(t + 0x55), 0); }
    if (!(rd(e18, RD_U8, 0x16) && rd(e18, RD_U8, 0x17))) return 0;
    if (dbv > 0x58) return rd(e18, RD_U8, 0) ? 1 : 0;
    m.w8(t, 1);
    return 1;
  });

  // 00584340 TRANSFER_COMPLETED_NEWS vf +0x5c (S = E-0x14): the list +0x3c
  // emptied (vf +0x18 (1, 1), entered at E-0x20); person +0x20, clubs +0x24
  // / +0x28 (E-0x20), u32 +0x2c, u8 +0x30, u16 +0x32, u32 +0x34 (E-0x1c),
  // 0073bbe0 +0x38; a byte count (local E-5; before news version 0x3e at
  // most 3) of person references (local E-4, E-0x24) appended to +0x3c
  // (E-0x20); 0042f0b0 on +0x50, u16 +0x6c (not looked at), u8 +0x70 /
  // +0x71, u32 +0x74 (E-0x20); u8 +0x48 / +0x78 / +0x79 = 0, each read from
  // news version 2 / 0xc / 0x29.
  def(0x00584340, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, L = u32(t + 0x3c);
    t = u32(t); s = u32(s);
    vat(R, u32(E - 0x20), L, 0x18, 1, 1);
    const r = newsReads(R, t, s, 0xc), r2 = newsReads(R, t, s, 0x10);
    if (!(r.P(0x20) && r.C(0x24) && r.C(0x28) && r.d(0x2c) && r.b(0x30) && r.w(0x32) && r.d(0x34) && r.B(0x38))) return 0;
    if (!newsPersons(R, s, L)) return 0;
    if (!r2.f(0x0042f0b0, 0x50)) return 0;
    r2.w(0x6c);
    if (!(r2.b(0x70) && r2.b(0x71) && r2.d(0x74))) return 0;
    for (const [k, v] of [[0x48, 2], [0x78, 0xc], [0x79, 0x29]]) {
      m.w8(u32(t + k), 0);
      if (r.ver() >= v && !r2.b(k)) return 0;
    }
    return 1;
  });
  // 005536a0 CONTRACT_DECISION_NEWS vf +0x5c: persons +0x20, clubs +0x24 /
  // +0x28, person +0x4c, the dates +0x5c / +0x2c (vf +0x10), u8 +0x66, u32
  // +0x34 / +0x38, an 8-byte value +0x40 (009742f0), u32 +0x48 / +0x50 /
  // +0x54, u8 +0x58, +0x59, +0x64, +0x65, +0x67 .. +0x6c; u8 +0x6d from news
  // version 8; u16 +0x74 (not looked at) from 0x46.
  def(0x005536a0, 1, 'u8', (R, t, s) => {
    t = u32(t); s = u32(s);
    const r = newsReads(R, t, s);
    if (!(r.P(0x20) && r.C(0x24) && r.C(0x28) && r.P(0x4c) && r.vf(0x5c, 0x10) && r.vf(0x2c, 0x10) && r.b(0x66) &&
      r.d(0x34) && r.d(0x38) && r.rd(0x009742f0, 0x40) && r.d(0x48) && r.d(0x50) && r.d(0x54) && r.b(0x58) && r.b(0x59) &&
      r.b(0x64) && r.b(0x65) && r.b(0x67) && r.b(0x68) && r.b(0x69) && r.b(0x6a) && r.b(0x6b) && r.b(0x6c))) return 0;
    if (r.ver() >= 8 && !r.b(0x6d)) return 0;
    if (r.ver() >= 0x46) r.w(0x74);
    return 1;
  });

  // -- training: small members ----------------------------------------------------------
  // The u16 pointer arrays' insert (value, index): +4 data, u16 +8 count,
  // u16 +0xc capacity; value goes in at index (its low 16 bits; eax keeps
  // the whole argument): grown by `grow` (00401050 on 00eecc70, entered at
  // E-0x10) when full, the tail moved up one slot when the count is above
  // the index (signed u16 compare), count + 1. 007257e0 grows by 1,
  // 004c98b0 by 5.
  function insertU16(addr, grow) {
    def(addr, 2, 'u32', (R, t, v, i) => {
      const m = R.m, E = R.sp;
      t = u32(t);
      let c = m.u16(u32(t + 0xc));
      if (m.u16(u32(t + 8)) === c) {
        c = (c + grow) & 0xffff;
        m.w16(u32(t + 0xc), c);
        m.w32(u32(t + 4), u32(at(R, u32(E - 0x10), REALLOC, REALLOC_HEAP, m.u32(u32(t + 4)), u32(i16(c) * 4))));
      }
      const n = m.u16(u32(t + 8)), ax = i | 0;
      if (i16(n) > i16(ax)) {
        let off = i16(n) * 4;
        // edi counts the u16 difference down (never 0 here)
        for (let k = (n - ax) & 0xffff; k !== 0; k = (k - 1) & 0xffff) {
          const d = m.u32(u32(t + 4));
          m.w32(u32(d + off), m.u32(u32(d + off - 4)));
          off -= 4;
        }
      }
      m.w16(u32(t + 8), (m.u16(u32(t + 8)) + 1) & 0xffff);
      m.w32(u32(m.u32(u32(t + 4)) + i16(ax) * 4), u32(v));
      return u32(i);
    });
  }
  insertU16(0x007257e0, 1);
  insertU16(0x004c98b0, 5);
  // 0066b810: leg J4's row (claimed, not ported there); the same insert
  // grown by 0x32
  insertU16(0x0066b810, 0x32);
  // 006b89e0 (cdecl; two pointers to items; S = E-0x2c): the qsort
  // comparison of the training files: 0 when either item is 0; else the
  // difference of their kinds (0071a7d0 of a's minus b's, entered at
  // E-0x34); with equal kinds their names (0050b2e0: b's into E-0x18, a's
  // into E-0x24, E-0x34) compared (0097a3d0 (a's name, b's), E-0x34) and
  // both freed (00401290, E-0x30).
  def(0x006b89e0, 2, 'u32', (R, _, pa, pb) => {
    const m = R.m, E = R.sp, sp = u32(E - 0x34);
    const a = m.u32(u32(pa)), b = m.u32(u32(pb));
    if (!a || !b) return 0;
    const kb = at(R, sp, 0x0071a7d0, b) | 0;
    const d = u32((at(R, sp, 0x0071a7d0, a) | 0) - kb);
    if (d) return d;
    const NB = u32(E - 0x18), NA = u32(E - 0x24);
    at(R, sp, 0x0050b2e0, b, NB);
    m.w32(u32(E - 4), 0);
    const ta = u32(at(R, sp, 0x0050b2e0, a, NA));
    m.w8(u32(E - 4), 1);
    const r = at(R, sp, 0x0097a3d0, ta, NB);
    m.w8(u32(E - 4), 0);
    at(R, u32(E - 0x30), 0x00401290, NA);
    m.w32(u32(E - 4), 0xffffffff);
    at(R, u32(E - 0x30), 0x00401290, NB);
    return u32(r);
  });
  // 00733cc0 (value, index): the same with u32 count +8 and capacity +0xc,
  // grown by 0x32, signed compares. Returns index.
  def(0x00733cc0, 2, 'u32', (R, t, v, i) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let c = m.u32(u32(t + 0xc));
    if (m.u32(u32(t + 8)) === c) {
      c = u32(c + 0x32);
      m.w32(u32(t + 0xc), c);
      m.w32(u32(t + 4), u32(at(R, u32(E - 0x10), REALLOC, REALLOC_HEAP, m.u32(u32(t + 4)), u32(c << 2))));
    }
    let n = m.i32(u32(t + 8));
    const ix = i | 0;
    if (n > ix) {
      do {
        const d = m.u32(u32(t + 4));
        m.w32(u32(d + n * 4), m.u32(u32(d + n * 4 - 4)));
        n--;
      } while (n > ix);
    }
    m.w32(u32(t + 8), u32(m.u32(u32(t + 8)) + 1));
    m.w32(u32(m.u32(u32(t + 4)) + ix * 4), u32(v));
    return u32(i);
  });
  // 0050b2e0 (out; S = E-0x20): a text local at E-0x18 made by 0097cdd0
  // from +0x10's +8 (entered at E-0x28); 0097c730 (0) on its result
  // (E-0x28), out built from that (0097ac50, E-0x28) and given vftable
  // 00ab53f8; the flags local E-0x1c = 1; the local freed (0097acb0,
  // E-0x24). Returns out.
  def(0x0050b2e0, 1, 'u32', (R, t, out) => {
    const m = R.m, E = R.sp, TX = u32(E - 0x18), sp = u32(E - 0x28);
    t = u32(t); out = u32(out);
    m.w32(u32(E - 0x1c), 0);
    const a = u32(at(R, sp, 0x0097cdd0, TX, m.u32(u32(m.u32(u32(t + 0x10)) + 8))));
    const b = u32(at(R, sp, 0x0097c730, a, 0));
    at(R, sp, 0x0097ac50, out, b);
    m.w32(out, 0x00ab53f8);
    m.w32(u32(E - 0x1c), 1);
    at(R, u32(E - 0x24), 0x0097acb0, TX);
    return out;
  });
  // 0071b090 (value, index): u8 +0x10 = 1, then 007257e0 (a tail jump)
  def(0x0071b090, 2, 'u32', (R, t, v, i) => {
    R.m.w8(u32(t + 0x10), 1);
    return at(R, R.sp, 0x007257e0, u32(t), v, i);
  });
  // 00874dc0: an empty method with one stack argument
  def(0x00874dc0, 1, null, () => 0);
  // 0071a7d0: 2 / 3 / 1 when +8 is 00d54cf4's / 00d54cfc's / 00d54d04's
  // value, else 0
  def(0x0071a7d0, 0, 'u32', (R, t) => {
    const m = R.m, v = m.u32(u32(t + 8));
    if (v === m.u32(0x00d54cf4)) return 2;
    if (v === m.u32(0x00d54cfc)) return 3;
    return v === m.u32(0x00d54d04) ? 1 : 0;
  });
  // 00509070 (destructor body): +0x24 = 00ab534c, the strings +0x18 and +0xc
  // freed (00401290, entered at E-0x18), +0 = 00ab534c. eax is left from
  // the last call (a destructor's leftover); its one caller, 00509050,
  // does not use it, so it is not compared.
  def(0x00509070, 0, null, (R, t) => {
    const m = R.m, sp = u32(R.sp - 0x18);
    t = u32(t);
    m.w32(u32(t + 0x24), VT_FILE_TYPE0);
    at(R, sp, 0x00401290, u32(t + 0x18));
    const r = at(R, sp, 0x00401290, u32(t + 0xc));
    m.w32(t, VT_FILE_TYPE0);
    return r;
  });
  // 00509050 (flags): 00509070 (entered at E-8), freed (009740b0, E-0xc)
  // when bit 0 of flags is set. Returns this.
  def(0x00509050, 1, 'u32', (R, t, f) => {
    const E = R.sp;
    t = u32(t);
    at(R, u32(E - 8), 0x00509070, t);
    if (f & 1) { R.m.w32(u32(E - 8), t); at(R, u32(E - 0xc), 0x009740b0, null, t); }
    return t;
  });
  // 0071bee0 (stream; pushes ebx, esi, edi): 00974250 on +4, and on +8
  // when +4 is above 1 (entered at E-0x14); the parts +0xc and +0x18 read
  // (vf +8); the list +0x24 emptied (vf +0x18 (1, 1), E-0x18) and read
  // (005081e0, E-0x14). False at the first failure.
  def(0x0071bee0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, a = u32(E - 0x14);
    t = u32(t); s = u32(s);
    const ok = v => (v & 0xff) !== 0;
    if (!ok(at(R, a, 0x00974250, s, u32(t + 4)))) return 0;
    if (m.u32(u32(t + 4)) > 1 && !ok(at(R, a, 0x00974250, s, u32(t + 8)))) return 0;
    if (!ok(vat(R, a, u32(t + 0xc), 8, s))) return 0;
    if (!ok(vat(R, a, u32(t + 0x18), 8, s))) return 0;
    vat(R, u32(E - 0x18), u32(t + 0x24), 0x18, 1, 1);
    return ok(at(R, a, 0x005081e0, u32(t + 0x24), s)) ? 1 : 0;
  });
  // 00982be0 (a): 00982aa0 (this, a) with ecx = 00eeeee8's value (entered
  // at E-0x10). Returns this.
  def(0x00982be0, 1, 'u32', (R, t, a) => {
    at(R, u32(R.sp - 0x10), 0x00982aa0, R.m.u32(0x00eeeee8), u32(t), a);
    return u32(t);
  });
  // 00992850 (a): 009927c0 (this, a) with ecx = 00eef374's value, as above
  def(0x00992850, 1, 'u32', (R, t, a) => {
    at(R, u32(R.sp - 0x10), 0x009927c0, R.m.u32(0x00eef374), u32(t), a);
    return u32(t);
  });

  // 0071b220 (stream; S = E-0x14, the count in the pushed-ecx slot E-4):
  // a u16 count (E-4 zeroed first; entered at E-0x1c), then while the
  // count's u16 is not negative: a 0x1c-byte object (operator new, E-0x1c;
  // +0 = 0, u8 +4 = 0, +0xc = 0, u16 +0x10 / +0x14 = 0, +8 = 00c0a5dc, u8
  // +0x18 = 0) read by 0071ae30 (E-0x1c); when that worked it is added
  // (vf +8 (object, 0), E-0x20); the count (as a u32) less one; the loop
  // stops at the first failed read. Returns the last read's al (1 with no
  // objects).
  def(0x0071b220, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, N = u32(E - 4), sp = u32(E - 0x1c);
    t = u32(t); s = u32(s);
    m.w32(N, 0);
    at(R, sp, RD_U16, s, N);
    let bl = 1;
    while (i16(m.u16(N)) >= 0) {
      const o = newAt(R, sp, 0x1c);
      if (o) {
        m.w32(o, 0); m.w8(u32(o + 4), 0); m.w32(u32(o + 0xc), 0); m.w16(u32(o + 0x10), 0); m.w16(u32(o + 0x14), 0);
        m.w32(u32(o + 8), 0x00c0a5dc); m.w8(u32(o + 0x18), 0);
      }
      bl = at(R, sp, 0x0071ae30, o, s) & 0xff;
      if (bl) vat(R, u32(E - 0x20), t, 8, o, 0);
      m.w32(N, u32(m.u32(N) - 1));
      if (!bl) break;
    }
    return bl;
  });
  // 0071b360 (stream; pushes ebx, esi, edi): every read is done and the
  // answers and-ed: person +4 (00741360), 007382f0 on +8 (entered at
  // E-0x18), 0071b220 on +0xc, the part +0x2c (vf +8) (E-0x14), and when
  // u16 +0x58 is above 1, 00508280 on +0x1c.
  def(0x0071b360, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, DB = 0x00d54ec8, a = u32(E - 0x18), b = u32(E - 0x14);
    t = u32(t); s = u32(s);
    let bl = at(R, a, 0x00741360, DB, u32(t + 4), s) & 1;
    bl &= at(R, a, 0x007382f0, DB, u32(t + 8), s) & 0xff;
    bl &= at(R, b, 0x0071b220, u32(t + 0xc), s) & 0xff;
    bl &= vat(R, b, u32(t + 0x2c), 8, s) & 0xff;
    if (m.u16(u32(t + 0x58)) > 1) bl &= at(R, b, 0x00508280, u32(t + 0x1c), s) & 0xff;
    return bl;
  });
  // 0071bbd0 (stream; pushes ebx, esi, edi; all entered at E-0x14): every
  // read done, the answers and-ed: u8 +4 / +5 / +6, the dates +8 / +0x10
  // (vf +0x10), u8 +0x18, the dates +0x1c / +0x24.
  def(0x0071bbd0, 1, 'u8', (R, t, s) => {
    const sp = u32(R.sp - 0x14);
    t = u32(t); s = u32(s);
    let bl = at(R, sp, RD_U8, s, u32(t + 4)) & 1;
    bl &= at(R, sp, RD_U8, s, u32(t + 5)) & 0xff;
    bl &= at(R, sp, RD_U8, s, u32(t + 6)) & 0xff;
    bl &= vat(R, sp, u32(t + 8), 0x10, s) & 0xff;
    bl &= vat(R, sp, u32(t + 0x10), 0x10, s) & 0xff;
    bl &= at(R, sp, RD_U8, s, u32(t + 0x18)) & 0xff;
    bl &= vat(R, sp, u32(t + 0x1c), 0x10, s) & 0xff;
    return vat(R, sp, u32(t + 0x24), 0x10, s) & bl & 0xff;
  });

  // 0071ae30 (stream; pushes ecx, ebx, esi, edi): person +0 (00741360,
  // entered at E-0x18), u8 +4 (E-0x14), a u16 count read into the stream
  // argument's slot E+4; while both worked and the count's u16 is not
  // negative: a u32 read into the pushed-ecx slot E-4, and-ed in; when it
  // is not in -5 .. -1, added to the list +8 (vf +8 (value, 0), E-0x18);
  // the count (as a u32) less one; the loop stops once a read failed. u8
  // +0x18 = 0. Returns the and-ed al.
  def(0x0071ae30, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, N = u32(E + 4), V = u32(E - 4), b = u32(E - 0x14);
    t = u32(t); s = u32(s);
    let bl = at(R, u32(E - 0x18), 0x00741360, 0x00d54ec8, t, s) & 1;
    bl &= at(R, b, RD_U8, s, u32(t + 4)) & 0xff;
    bl &= at(R, b, RD_U16, s, N) & 0xff;
    while (bl && i16(m.u16(N)) >= 0) {
      bl &= at(R, b, 0x00974250, s, V) & 0xff;
      const v = m.u32(V);
      if ((v | 0) >= 0 || u32(-v) >= 6) vat(R, u32(E - 0x18), u32(t + 8), 8, v, 0);
      m.w32(N, u32(m.u32(N) - 1));
    }
    m.w8(u32(t + 0x18), 0);
    return bl;
  });
  // 007382f0 (database; out, stream; pushes esi, edi): a u8 read into the
  // stream argument's slot E+8 (entered at E-0x10); 0xff: out = 0, 1; 0:
  // 0040fb70 (out, stream, +0x14), else 00419130 (out, stream, +0x2c)
  // (entered at E-0x18); then whether out is not 0.
  def(0x007382f0, 2, 'u32', (R, t, out, s) => {
    const m = R.m, E = R.sp, K = u32(E + 8);
    t = u32(t); out = u32(out); s = u32(s);
    at(R, u32(E - 0x10), RD_U8, s, K);
    const k = m.u8(K);
    if (k === 0xff) { m.w32(out, 0); return 1; }
    if (k === 0) at(R, u32(E - 0x18), 0x0040fb70, t, out, s, m.u32(u32(t + 0x14)));
    else at(R, u32(E - 0x18), 0x00419130, t, out, s, m.u32(u32(t + 0x2c)));
    return m.u32(out) !== 0 ? 1 : 0;
  });

  // 0071a450 (stream; S = E-0x24): a text local at E-0x18 built (0097ac30,
  // entered at E-0x28); 00974250 on +4, the text's vf +8, the parts +0xc /
  // +0x18 / +0x24 (vf +8) (entered at E-0x2c); on a failure the text freed
  // (0097acb0, E-0x28) and 0. Then 0097bf70 (-1) on the text, 00982be0 on
  // the stream argument's slot E+4 with the text, 00992850 on the slot
  // E-0x1c with E+4 (all E-0x2c), +8 = the u32 at E-0x1c, the text freed;
  // 1.
  def(0x0071a450, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, TX = u32(E - 0x18), a = u32(E - 0x2c), d = u32(E - 0x28);
    t = u32(t); s = u32(s);
    at(R, d, 0x0097ac30, TX);
    const ok = v => (v & 0xff) !== 0;
    if (!(ok(at(R, a, 0x00974250, s, u32(t + 4))) && ok(vat(R, a, TX, 8, s)) && ok(vat(R, a, u32(t + 0xc), 8, s)) &&
      ok(vat(R, a, u32(t + 0x18), 8, s)) && ok(vat(R, a, u32(t + 0x24), 8, s)))) {
      at(R, d, 0x0097acb0, TX);
      return 0;
    }
    at(R, a, 0x0097bf70, TX, 0xffffffff);
    at(R, a, 0x00982be0, u32(E + 4), TX);
    at(R, a, 0x00992850, u32(E - 0x1c), u32(E + 4));
    m.w32(u32(t + 8), m.u32(u32(E - 0x1c)));
    at(R, d, 0x0097acb0, TX);
    return 1;
  });

  // -- the interned-text tables (00eeeee8 / 00eef374) ---------------------------------------
  // 00979fe0 (a text): the hash of its u16 characters (+4's data at +8,
  // length u16 +4): each step rotates the 32-bit value left by 5 and xors
  // in the character; the top bit cleared at the end
  def(0x00979fe0, 0, 'u32', (R, t) => {
    const m = R.m, d = m.u32(u32(t + 4)), n = m.u16(u32(d + 4)), p = m.u32(u32(d + 8));
    let h = 0;
    for (let i = 0; i < n; i++) h = u32(((h << 5) | ((h >> 26) & 0x1f)) ^ m.u16(u32(p + i * 2)));
    return (h & 0x7fffffff) >>> 0;
  });
  // 00982a40 (text, hash unused; a 0xc-byte node): a text copy (0097aa90
  // (0xc), entered at E-0x1c; 0097ac50 on it with the text, E-0x1c) at +8,
  // +0 = 0. Returns this.
  def(0x00982a40, 2, 'u32', (R, t, tx) => {
    const m = R.m, sp = u32(R.sp - 0x1c);
    t = u32(t);
    const o = u32(at(R, sp, 0x0097aa90, null, 0xc));
    m.w32(u32(R.sp - 0x10), o);
    m.w32(u32(t + 8), o ? u32(at(R, sp, 0x0097ac50, o, u32(tx))) : 0);
    m.w32(t, 0);
    return t;
  });
  // 00982aa0 (out, text; this the table, S = E-0x1c): the text's hash
  // (00979fe0, entered at E-0x20) picks bucket hash % 0x3c21 of the array
  // +0; a node (next +0, hash +4, text +8) with the same hash whose text
  // equals (0097a7e0, E-0x24) is put in out; else a new node (operator new
  // 0xc, E-0x24, its pointer kept in the text argument's slot E+8;
  // 00982a40 (text, hash), E-0x28) gets the hash, goes to the bucket's
  // head and into out.
  def(0x00982aa0, 2, 'u32', (R, t, out, tx) => {
    const m = R.m, E = R.sp;
    t = u32(t); out = u32(out); tx = u32(tx);
    const h = u32(at(R, u32(E - 0x20), 0x00979fe0, tx));
    const slot = u32(m.u32(t) + ((h | 0) % 0x3c21) * 4);
    for (let n = m.u32(slot); n; n = m.u32(n)) {
      if (m.u32(u32(n + 4)) !== h) continue;
      const r = at(R, u32(E - 0x24), 0x0097a7e0, tx, m.u32(u32(n + 8)));
      if (r & 0xff) { m.w32(out, n); return r; }
    }
    const o = newAt(R, u32(E - 0x24), 0xc, { esi: 0, edi: h });
    m.w32(u32(E + 8), o);
    m.w32(u32(E - 4), 0);
    if (!o) throw new Error('00982aa0: allocation failed');
    at(R, u32(E - 0x28), 0x00982a40, o, tx, h);
    m.w32(u32(o + 4), h);
    m.w32(o, m.u32(slot));
    m.w32(slot, o);
    m.w32(out, o);
    return o;
  });
  // 009927c0 (out, key pointer; this the table): the key node's hash (+4)
  // picks bucket % 0x3c21 of the array +0; an entry (key +0, +4, next +8)
  // with this key is put in out; else a new one (operator new 0xc, entered
  // at E-0x14; key, +4 = 0) goes to the bucket's head and into out.
  def(0x009927c0, 2, 'u32', (R, t, out, kp) => {
    const m = R.m, E = R.sp;
    t = u32(t); out = u32(out); kp = u32(kp);
    const key = m.u32(kp), h = m.u32(u32(key + 4));
    const slot = u32(m.u32(t) + ((h | 0) % 0x3c21) * 4);
    for (let e = m.u32(slot); e; e = m.u32(u32(e + 8))) if (m.u32(e) === key) { m.w32(out, e); return e; }
    const o = newAt(R, u32(E - 0x14), 0xc, { esi: key, edi: slot });
    if (!o) throw new Error('009927c0: allocation failed');
    m.w32(o, m.u32(m.u32(0x00eeeee4)));
    m.w32(o, m.u32(kp));
    m.w32(u32(o + 4), 0); m.w32(u32(o + 8), 0);
    m.w32(u32(o + 8), m.u32(slot));
    m.w32(slot, o);
    m.w32(out, o);
    return o;
  });

  // 0053e370 (a, b; a list's empty method, vf +0x18 of many vftables; not
  // in the W1 ledger): when a, the data +4 freed (00a3ff52, entered at
  // E-0xc) and cleared; u8 +8 = 0; when b, u8 +0xc = 0. al = b.
  def(0x0053e370, 2, 'u8', (R, t, a, b) => {
    const m = R.m;
    t = u32(t);
    if (a & 0xff) {
      const d = m.u32(u32(t + 4));
      if (d) { at(R, u32(R.sp - 0xc), FREE_DATA, null, d); m.w32(u32(t + 4), 0); }
    }
    m.w8(u32(t + 8), 0);
    if (b & 0xff) m.w8(u32(t + 0xc), 0);
    return b & 0xff;
  });

  // 00977690 (leg L's row; text, pick): 0097d920 (this, text, pick),
  // entered at E-0x10. Returns this.
  def(0x00977690, 2, 'u32', (R, t, a, b) => {
    at(R, u32(R.sp - 0x10), 0x0097d920, u32(t), a, b);
    return u32(t);
  });

  // -- the text nodes (+0 references u16, +4 length u16, +8 the units) ----------------------
  // 00979eb0 (pool; units, length): the pool's entry for the wide text:
  // the hash (rotate left 5, xor each unit) picks chain h & 0x1fff of +0x10
  // (entries: hash +0, next +4, units +0x10); the entry whose hash matches
  // and whose first length + 1 units equal is returned; else 0.
  def(0x00979eb0, 2, 'u32', (R, pool, src, len) => {
    const m = R.m;
    src = u32(src); len |= 0;
    let h = 0;
    for (let i = 0; i < len; i++) h = u32(((h << 5) | ((h >>> 26) & 0x1f)) ^ m.u16(u32(src + i * 2)));
    for (let e = m.u32(u32(m.u32(u32(pool + 0x10)) + (h & 0x1fff) * 4)); e; e = m.u32(u32(e + 4))) {
      if (m.u32(e) !== h) continue;
      let k = 0;
      while (k < len + 1 && m.u16(u32(e + 0x10 + k * 2)) === m.u16(u32(src + k * 2))) k++;
      if (k >= len + 1) return e;
    }
    return 0;
  });
  // 0097b7f0 (pool; units, length, pick): 0097b650's wide twin (see
  // game-rules-comps.js): the entry from 00979eb0 (entered at E-0x34); a
  // variant list (+0xc) -> variant pick % count; its entry's owner node
  // (+8) gains a reference, or a new node (00480da0 (0x14), E-0x30, kept in
  // the length slot E+8; 00979df0 over the entry's units, E-0x38) becomes
  // the owner. With no entry: the pools made (009c6b20, E-0x2c), the shared
  // empty node (00eedc64) gains a reference and is set to the units
  // (0097b580, E-0x34). The branch with the flag at 00f8e6a7 set (the
  // variant's number formatted) is not ported.
  def(0x0097b7f0, 3, 'u32', (R, pool, src, len, pick) => {
    const m = R.m, E = R.sp;
    pool = u32(pool); src = u32(src);
    const e = u32(at(R, u32(E - 0x34), 0x00979eb0, pool, src, u32(len)));
    const c = e ? m.u32(u32(e + 0xc)) : 0;
    if (!(e && c && (m.u32(c) | 0) > 0)) {
      at(R, u32(E - 0x2c), 0x009c6b20, null);
      const z = m.u32(0x00eedc64);
      if (m.u16(z) < 0xffff) m.w16(z, m.u16(z) + 1);
      return u32(at(R, u32(E - 0x34), 0x0097b580, m.u32(0x00eedc64), src, u32(len)));
    }
    let idx = u32(pick) % m.u32(c);
    let v = m.u32(u32(c + 4));
    while (idx-- > 0) v = m.u32(u32(v + 8));
    if (m.u8(0x00f8e6a7)) throw new Error('0097b7f0: the numbered-variant branch (00f8e6a7 set) is not ported');
    const ent = m.u32(v);
    const o = m.u32(u32(ent + 8));
    if (o) {
      if (m.u16(o) < 0xffff) m.w16(o, m.u16(o) + 1);
      return o;
    }
    let k = 0;
    while (m.u16(u32(ent + 0x10 + 2 * k))) k++;
    const nn = u32(at(R, u32(E - 0x30), 0x00480da0, null, 0x14));
    m.w32(u32(E + 8), nn);
    m.w32(u32(E - 4), 0);
    const r = nn ? u32(at(R, u32(E - 0x38), 0x00979df0, nn, pool, u32(ent + 0x10), u32(k))) : 0;
    m.w32(u32(ent + 8), r);
    return r;
  });
  // 0097c320 (the slot of a node; pick): the node's units looked up again
  // (0097b7f0 on the pool at 00eedc6c, entered at E-0x1c); the old node
  // loses a reference (u16 +0 below 0xffff; at 0, 0047f480 (1), E-0x14);
  // the pools tidied (00d4bd14's vf +8, E-0x10); the slot = the new node.
  // eax is left from the tidy call (no value); its caller 0097c730 does
  // not use it, so it is not compared.
  def(0x0097c320, 1, null, (R, slot, pick) => {
    const m = R.m, E = R.sp;
    slot = u32(slot);
    const n = m.u32(slot);
    const r = u32(at(R, u32(E - 0x1c), 0x0097b7f0, m.u32(0x00eedc6c), m.u32(u32(n + 8)), m.u16(u32(n + 4)), pick));
    const c = m.u16(n);
    if (c < 0xffff) {
      m.w16(n, (c - 1) & 0xffff);
      if (((c - 1) & 0xffff) === 0) at(R, u32(E - 0x14), 0x0047f480, n, 1);
    }
    const ret = vat(R, u32(E - 0x10), m.u32(0x00d4bd14), 8);
    m.w32(slot, r);
    return ret;
  });
  // 00979c80 (node; from, narrow set): the last index from `from` down to
  // 0 whose unit is not one of the set's bytes; -1 when none (or from is
  // negative, or the set is empty).
  def(0x00979c80, 2, 'u32', (R, n, from, set) => {
    const m = R.m;
    set = u32(set); from |= 0;
    const cs = [];
    for (let i = 0; m.u8(u32(set + i)); i++) cs.push(m.u8(u32(set + i)));
    if (!cs.length) return 0xffffffff;
    const d = m.u32(u32(n + 8));
    for (let q = from; q >= 0; q--) if (!cs.includes(m.u16(u32(d + q * 2)))) return u32(q);
    return 0xffffffff;
  });
  // 0097c730 (STRING; pick; S = E-0x1c): the leading spaces counted (E-0xc)
  // and the trailing ones (E-8); the leading cut (00481400 (0, lead - 1),
  // entered at E-0x28), the text cut after its last unit not in 00c45ce0
  // (00979c80 from length - 1, E-0x28; 0097b030, E-0x24); 0097c320 (pick)
  // on the node slot +4 (E-0x24); the length kept in pick's slot E+4; then
  // the marker units (00c45ce8) as in 0097d920 (00977180 / 00481400 at
  // E-0x28); last the leading spaces put back one at a time (004b19f0 (0,
  // E+4 = ' ', 1), E-0x28) and the trailing ones appended (0097b1d0 with
  // the narrow text 00ae2d84, E-0x24). Returns this.
  def(0x0097c730, 1, 'u32', (R, t, pick) => {
    const m = R.m, E = R.sp, SL = u32(t + 4), a = u32(E - 0x28), b = u32(E - 0x24);
    t = u32(t);
    const node = () => m.u32(SL);
    const unit = (nd, q) => (u32(q) <= m.u16(u32(nd + 4)) ? m.u16(u32(m.u32(u32(nd + 8)) + q * 2)) : 0);
    m.w32(u32(E - 4), t);
    let lead = 0;
    { const nd = node(); while (u32(lead) <= m.u16(u32(nd + 4)) && m.u16(u32(m.u32(u32(nd + 8)) + lead * 2)) === 0x20) lead++; }
    m.w32(u32(E - 8), 0);
    m.w32(u32(E - 0xc), lead);
    {
      const nd = node(), len = m.u16(u32(nd + 4));
      for (let q = len - 1; u32(q) <= len && m.u16(u32(m.u32(u32(nd + 8)) + q * 2)) === 0x20; q--) m.w32(u32(E - 8), u32(m.u32(u32(E - 8)) + 1));
    }
    m.w32(SL, u32(at(R, a, 0x00481400, node(), 0, u32(lead - 1))));
    const last = at(R, a, 0x00979c80, node(), u32(m.u16(u32(node() + 4)) - 1), 0x00c45ce0);
    m.w32(SL, u32(at(R, b, 0x0097b030, node(), u32(last + 1))));
    at(R, b, 0x0097c320, SL, pick);
    m.w32(u32(E + 4), m.u16(u32(node() + 4)));
    const find = from => at(R, a, 0x00977180, node(), u32(from), 0x00c45ce8) | 0;
    let i = find(0);
    while (i < (m.u32(u32(E + 4)) | 0)) {
      const nd = node(), n = m.u16(u32(nd + 4));
      const bp = unit(nd, i), j = i + 1, ax = unit(nd, j);
      if (ax === bp) {
        m.w32(SL, u32(at(R, a, 0x00481400, nd, u32(i), u32(i))));
        m.w32(u32(E + 4), u32(m.u32(u32(E + 4)) - 1));
        i = j;
      } else if (ax === 0x25) {
        i = j;
      } else {
        const close = bp === 0x3c ? 0x3e : 0x5d;
        let q = j;
        for (; q < n; q++) if (m.u16(u32(m.u32(u32(nd + 8)) + q * 2)) === close) break;
        if (q >= n) q = n;
        m.w32(SL, u32(at(R, a, 0x00481400, nd, u32(i), u32(q))));
        m.w32(u32(E + 4), u32(m.u32(u32(E + 4)) + i - q - 1));
      }
      i = find(i);
    }
    for (let k = m.u32(u32(E - 0xc)); k; k = u32(k - 1)) {
      m.w32(u32(E + 4), 0x20);
      m.w32(SL, u32(at(R, a, 0x004b19f0, node(), 0, u32(E + 4), 1)));
    }
    for (let k = m.u32(u32(E - 8)); k; k = u32(k - 1)) {
      // the length is counted each time, from the second byte (1 + its
      // strlen)
      let nl = 1;
      while (m.u8(u32(0x00ae2d85 + nl - 1))) nl++;
      m.w32(SL, u32(at(R, b, 0x0097b1d0, node(), 0x00ae2d84, nl)));
    }
    return m.u32(u32(E - 4));
  });

  // 005d4010 (value, index): 004c98b0's insert (grown by 5) with the CRT
  // realloc 00a3ff4c (entered at E-0x18) retried after 00973fe0 (on
  // 00eecc70, E-0x10) while it gives 0 for a nonzero size.
  def(0x005d4010, 2, 'u32', (R, t, v, i) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let c = m.u16(u32(t + 0xc));
    if (m.u16(u32(t + 8)) === c) {
      const old = m.u32(u32(t + 4));
      c = (c + 5) & 0xffff;
      const size = u32(i16(c) * 4);
      m.w16(u32(t + 0xc), c);
      let p = u32(at(R, u32(E - 0x18), 0x00a3ff4c, null, old, size));
      while (!p && size) {
        at(R, u32(E - 0x10), 0x00973fe0, REALLOC_HEAP);
        p = u32(at(R, u32(E - 0x18), 0x00a3ff4c, null, old, size));
      }
      m.w32(u32(t + 4), p);
    }
    const n = m.u16(u32(t + 8)), ax = i | 0;
    if (i16(n) > i16(ax)) {
      let off = i16(n) * 4;
      for (let k = (n - ax) & 0xffff; k !== 0; k = (k - 1) & 0xffff) {
        const d = m.u32(u32(t + 4));
        m.w32(u32(d + off), m.u32(u32(d + off - 4)));
        off -= 4;
      }
    }
    m.w16(u32(t + 8), (m.u16(u32(t + 8)) + 1) & 0xffff);
    m.w32(u32(m.u32(u32(t + 4)) + i16(ax) * 4), u32(v));
    return u32(i);
  });
  // 006bedf0 (a folder text; S = E-0x54): the training files listed. A
  // list at E-0x2c (vftable 00adda04, +4 .. +0xc = 0), a path text at
  // E-0x38 made from the argument (00980170, entered at E-0x5c) and
  // 0097f9e0 (00d53928, 1) (E-0x60); 00980200 (00d54d90, the list, 0, 0)
  // (E-0x68) lists the files. For each (index i from the last down, kept
  // in the argument's slot E+4; the count in E-0x48): the list's vf +0x20
  // (i) (E-0x64) gives a file whose name (+0x10) 006b5fe0 (name, 0)
  // (E-0x68) loads; a loaded item is added to +0x1c (vf +4, E-0x64) when
  // +0x24 is 0; else its name (0050b2e0 into E-0x44, E-0x64) is set on the
  // text at E-0x1c (006b6f40, E-0x64; the temporary given vftable 00ab53f8,
  // 009c58d0 and 0097acb0 at E-0x60), and the item is added unless +0x20
  // is set and one of the +0x1c items equals that text (its vf +0, E-0x64),
  // in which case it is deleted (vf +0 (1), E-0x64); the text freed. Then
  // with +0x20 set and +0x24 at least 2, qsort (00a4010e: +0x20, +0x24, 4,
  // 006b89e0; E-0x68). The path text (0097f700) and the list (0043ab80)
  // freed (E-0x58). On save 222 no file is listed, so the loop body and
  // the sort are not covered.
  def(0x006bedf0, 1, 'u32', (R, t, folder) => {
    const m = R.m, E = R.sp, L = u32(E - 0x2c), PT = u32(E - 0x38), TX = u32(E - 0x1c), TMP = u32(E - 0x44);
    t = u32(t);
    const ok = v => (v & 0xff) !== 0;
    m.w32(u32(E - 0x4c), t);
    m.w32(u32(E - 0x28), 0); m.w32(u32(E - 0x24), 0); m.w32(u32(E - 0x20), 0);
    m.w32(L, 0x00adda04);
    m.w32(u32(E - 4), 0);
    at(R, u32(E - 0x5c), 0x00980170, PT, folder);
    at(R, u32(E - 0x60), 0x0097f9e0, PT, 0x00d53928, 1);
    if (ok(at(R, u32(E - 0x68), 0x00980200, PT, 0x00d54d90, L, 0, 0))) {
      const cnt = u32(m.u32(u32(E - 0x24)) - 1);
      if (i16(cnt) >= 0) {
        m.w32(u32(E + 4), u32(i16(cnt)));
        m.w32(u32(E - 0x48), (cnt + 1) & 0xffff);
        do {
          const f = m.u32(u32(vat(R, u32(E - 0x64), L, 0x20, m.u32(u32(E + 4)))));
          let it = u32(at(R, u32(E - 0x68), 0x006b5fe0, t, u32(f + 0x10), 0));
          if (it) {
            if (m.u32(u32(t + 0x24)) === 0) vat(R, u32(E - 0x64), u32(t + 0x1c), 4, it);
            else {
              const nm = u32(at(R, u32(E - 0x64), 0x0050b2e0, it, TMP));
              at(R, u32(E - 0x64), 0x006b6f40, TX, nm);
              m.w32(TMP, 0x00ab53f8);
              at(R, u32(E - 0x60), 0x009c58d0, TMP);
              at(R, u32(E - 0x60), 0x0097acb0, TMP);
              const A = u32(t + 0x1c);
              let found = false;
              if (m.u32(u32(t + 0x20))) {
                const last = (m.u32(u32(A + 8)) - 1) | 0;
                for (let k = 0; k <= last; k++) {
                  if (ok(vat(R, u32(E - 0x64), TX, 0, u32(m.u32(u32(A + 4)) + k * 4)))) { found = true; break; }
                }
              }
              if (!found) { vat(R, u32(E - 0x64), A, 4, it); it = 0; }
              at(R, u32(E - 0x60), 0x0097acb0, u32(TX + 4));
              if (it) vat(R, u32(E - 0x64), it, 0, 1);
            }
          }
          m.w32(u32(E + 4), u32(m.u32(u32(E + 4)) - 1));
          m.w32(u32(E - 0x48), u32(m.u32(u32(E - 0x48)) - 1));
        } while (m.u32(u32(E - 0x48)) !== 0);
      }
    }
    const arr = m.u32(u32(t + 0x20)), n = m.i32(u32(t + 0x24));
    if (arr && n >= 2) at(R, u32(E - 0x68), 0x00a4010e, null, arr, u32(n), 4, 0x006b89e0);
    m.w8(u32(E - 4), 0);
    at(R, u32(E - 0x58), TEXT_FREE, PT);
    m.w32(u32(E - 4), 0xffffffff);
    return at(R, u32(E - 0x58), 0x0043ab80, L);
  });

  // 0064ce90 (kind; cdecl): the news item factory: by the kind (signed
  // word) a block of the given size from operator new (entered at E-0x14;
  // its address also stored into the kind argument's slot E+4) and the
  // kind's constructor (E-0x10), whose eax is returned; an unknown kind or
  // no memory gives 0. The kinds, as the original's switch: [kind, size,
  // constructor].
  const NEWS_KINDS = new Map([
    [1, 0x58, 0x00649e70], [2, 0x30, 0x006489b0], [3, 0x3c, 0x006489e0], [4, 0x44, 0x0064bc50], [5, 0x64, 0x00648a10],
    [6, 0x8c, 0x00649f60], [7, 0x90, 0x0064a300], [8, 0x44, 0x0064cdf0], [9, 0x38, 0x0064c500], [10, 0x4c, 0x0064ae20],
    [11, 0x48, 0x0064a200], [12, 0x3c, 0x00648c00], [13, 0x40, 0x0064bd30], [14, 0x48, 0x00648b00], [15, 0x24, 0x00648b60],
    [16, 0x60, 0x0064a0d0], [17, 0x3c, 0x00648b90], [18, 0x40, 0x0064be00], [19, 0x44, 0x0064bed0], [100, 0x3c, 0x004e9fa0],
    [101, 0x28, 0x00648c30], [200, 0x78, 0x0064bf40], [201, 0x38, 0x00648c60], [202, 0x40, 0x00648d20], [203, 0x80, 0x0064c250],
    [204, 0x68, 0x0064c160], [205, 0x44, 0x00648ca0], [206, 0x54, 0x0064c030], [207, 0x54, 0x0064c330], [208, 0x34, 0x0064a420],
    [209, 0x30, 0x00648da0], [210, 0x7c, 0x0064c100], [211, 0x28, 0x00648de0], [212, 0x2c, 0x00648e10], [213, 0x30, 0x00648e40],
    [214, 0x80, 0x005d5dc0], [215, 0x70, 0x005d5e50], [216, 0x40, 0x00648ce0], [217, 0x34, 0x00649e10], [218, 0x3c, 0x00648e70],
    [219, 0x38, 0x00648ed0], [220, 0x38, 0x00648d60], [221, 0x34, 0x00648ef0], [300, 0x78, 0x0064a4a0], [301, 0x5c, 0x005dc130],
    [302, 0x2c, 0x005d8540], [303, 0x2c, 0x005d8510], [304, 0x30, 0x00648f50], [305, 0x34, 0x00648f20], [306, 0x44, 0x005db9c0],
    [307, 0x34, 0x00648f80], [308, 0x30, 0x005d84e0], [400, 0x1b8, 0x00627840], [401, 0x58, 0x0062c810], [402, 0x88, 0x00624ae0],
    [403, 0x50, 0x00621720], [407, 0x48, 0x0061e320], [408, 0xd8, 0x00621780], [409, 0x150, 0x00627a90], [410, 0x80, 0x00627c20],
    [411, 0x60, 0x00631610], [412, 0x9c, 0x006218d0], [413, 0x30, 0x0061e470], [414, 0x3c, 0x006219d0], [415, 0x44, 0x00627e70],
    [416, 0x50, 0x00627f30], [417, 0x128, 0x00627960], [418, 0x54, 0x0061e370], [419, 0x8c, 0x00621a20], [420, 0x3c, 0x0061e530],
    [421, 0x58, 0x00627d20], [422, 0x30, 0x006492a0], [434, 0x34, 0x005282f0], [435, 0x58, 0x0064a580], [436, 0x38, 0x00649390],
    [437, 0x40, 0x006493d0], [438, 0x28, 0x006492d0], [439, 0x34, 0x00648fc0], [501, 0x30, 0x00420fa0], [502, 0x110, 0x00420fe0],
    [503, 0x2c, 0x004210e0], [504, 0x30, 0x006118a0], [505, 0x10c, 0x00421120], [506, 0x34, 0x0040d400], [507, 0x30, 0x00523410],
    [508, 0x34, 0x006118e0], [509, 0x34, 0x00649000], [510, 0x38, 0x00649080], [511, 0x3c, 0x005227f0], [512, 0x34, 0x00611960],
    [513, 0x34, 0x00611990], [514, 0x34, 0x0040d440], [515, 0x2c, 0x005df5f0], [516, 0x50, 0x006490c0], [602, 0x38, 0x005e1f60],
    [603, 0x34, 0x005e1ff0], [604, 0x34, 0x005e2030], [605, 0x34, 0x005e2070], [606, 0x24, 0x005e20b0], [607, 0x24, 0x005e20e0],
    [608, 0x20, 0x005e2110], [609, 0x24, 0x005e21a0], [610, 0x24, 0x005e21d0], [611, 0x10c, 0x00421220], [612, 0x40, 0x005e2170],
    [613, 0x30, 0x005e2140], [614, 0x40, 0x005e1fa0], [615, 0x30, 0x00611920], [616, 0x2c, 0x00649040], [617, 0x28, 0x005e2200],
    [618, 0x2c, 0x005e2230], [700, 0x3c, 0x006491b0], [701, 0x34, 0x004352b0], [702, 0x44, 0x0064c430], [703, 0x28, 0x00649180],
    [704, 0x28, 0x00649150], [705, 0x28, 0x00649110], [706, 0x28, 0x006491f0], [800, 0x74, 0x0064a5e0], [801, 0xd8, 0x0064a680],
    [802, 0x38, 0x00649220], [803, 0x38, 0x00649260], [901, 0xc8, 0x00609360], [902, 0x78, 0x00609450], [903, 0x2c, 0x00608020],
    [1000, 0x38, 0x00649300], [1001, 0x3c, 0x00649330], [1002, 0x3c, 0x00649360], [1003, 0xe8, 0x0064a7f0], [1004, 0x90, 0x0064cb60],
    [1101, 0x7c, 0x004b3500], [1102, 0xc0, 0x004b3440], [1200, 0x54, 0x0064a8b0], [1301, 0x6c, 0x005ea160], [1302, 0x5c, 0x005e9cf0],
    [1303, 0x64, 0x005e9d60], [1400, 0x70, 0x0040aeb0], [1401, 0x34, 0x00402a20], [1402, 0x120, 0x00402a80],
  ].map(([k, n, c]) => [k, [n, c]]));
  def(0x0064ce90, 1, 'u32', (R, _, kind) => {
    const m = R.m, E = R.sp;
    const e = NEWS_KINDS.get(i16(kind));
    if (!e) return 0;
    const p = newAt(R, u32(E - 0x14), e[0]);
    m.w32(u32(E + 4), p);
    if (!p) return 0;
    return u32(at(R, u32(E - 0x10), e[1], p));
  });

  // 0064f630 NEWS::load (folder): S = E-0x4a4; the stream at S+0x5c
  // (version u16 at S+0x486), the name at S+0x20. The list +0x10 emptied
  // (vf +0x18 (1, 1), entered at S-0xc). A failed open is logged and the
  // stream closed: true. Else u16 00d21de8 = the version, u32 +8, then per
  // entry of the list at +8 of *(+0xc) (vf +0x24 by index; count i16 +0x10)
  // a news box: a u16 count (S+0x10), and per item a u16 kind (S+0x18; the
  // whole dword goes to the factory 0064ce90, cdecl): -1 ends the items
  // early; an item is read by its vf +8 (a failure deletes it: false),
  // gets bit 8 in u8 +0x1e, is counted (S+0x14) unless bit 1 is set there,
  // is handed to 0064c5c0 (item, box) when its vf +0x34 is 0xfe or 0xfd,
  // and is added to the box (0076f1f0 (item, 0)). After the items (or an
  // early -1 when items remained) the position is taken (00975490) and a
  // u16 read: unless it is -1 the stream is put back (00975440). The box's
  // u16 +0x34 = the count. At the end 0074b760, the stream closed, closed
  // again: true. A failed read: 0074b760, the stream closed, false.
  def(0x0064f630, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4a4);
    t = u32(t); folder = u32(folder);
    const FS = u32(S + 0x5c), NAME = u32(S + 0x20);
    const sp4 = u32(S - 4), sp8 = u32(S - 8), spc = u32(S - 0xc);
    const NB = u32(S + 0x10), CNT = u32(S + 0x14), KIND = u32(S + 0x18), I = u32(S + 0x1c);
    at(R, sp4, FS_CTOR, FS);
    vat(R, spc, u32(t + 0x10), 0x18, 1, 1);
    m.w32(u32(S + 0x14), u32(S - 0x1c));
    if (!openMember(R, S, FS, NAME, folder, 0x00aefb4c)) {
      at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00bfb6dc, 0);
      closeAgain(R, sp4, FS);
      return 1;
    }
    const fail = () => { at(R, sp4, 0x0074b760, null); closeAgain(R, sp4, FS); return 0; };
    m.w16(0x00d21de8, m.u16(u32(S + 0x486)));
    if (!(at(R, sp8, RD_U32, FS, u32(t + 8)) & 0xff)) return fail();
    const boxes = () => m.u32(u32(t + 0xc));
    if (i16(m.u16(u32(boxes() + 0x10))) > 0) {
      let ebx = 0;
      do {
        const box = u32(vat(R, sp8, u32(boxes() + 8), 0x24, ebx));
        if (!(at(R, sp8, RD_U16, FS, NB) & 0xff)) return fail();
        m.w32(CNT, 0);
        m.w32(I, 0);
        let early = false;
        while (i16(m.u16(I)) < i16(m.u16(NB))) {
          if (!(at(R, sp8, RD_U16, FS, KIND) & 0xff)) return fail();
          const kind = m.u32(KIND);
          if ((kind & 0xffff) === 0xffff) { early = true; break; }
          const o = u32(at(R, sp8, 0x0064ce90, null, kind));
          if (o) {
            if (!(vat(R, sp8, o, 8, FS) & 0xff)) { vat(R, sp8, o, 0, 1); return fail(); }
            m.w8(u32(o + 0x1e), m.u8(u32(o + 0x1e)) | 8);
            if (!(m.u8(u32(o + 0x1e)) & 1)) m.w32(CNT, u32(m.u32(CNT) + 1));
            let k = vat(R, sp4, o, 0x34) & 0xff;
            if (k !== 0xfe) k = vat(R, sp4, o, 0x34) & 0xff;
            if (k === 0xfe || k === 0xfd) at(R, spc, 0x0064c5c0, t, o, box);
            at(R, spc, 0x0076f1f0, box, o, 0);
          }
          m.w32(I, u32(m.u32(I) + 1));
        }
        if (!early || i16(m.u16(I)) >= i16(m.u16(NB))) {
          const pos = at(R, sp4, 0x00975490, FS);
          const ok = at(R, sp8, RD_U16, FS, KIND) & 0xff;
          if (!(ok && m.u16(KIND) === 0xffff)) at(R, sp8, 0x00975440, FS, u32(pos));
        }
        m.w16(u32(box + 0x34), m.u16(CNT));
        ebx = u32(ebx + 1);
      } while (i16(ebx) < i16(m.u16(u32(boxes() + 0x10))));
    }
    at(R, sp4, 0x0074b760, null);
    at(R, sp4, FS_CLOSE, FS);
    closeAgain(R, sp4, FS);
    return 1;
  });

  // -- W1-Z2: news kinds the other saves hold (not on 222) ------------------------
  const NDB = 0x00d54ec8;
  const ok = v => (v & 0xff) !== 0;
  // kinds 511, 219: NEWS_ITEM's constructor and the two vftables only
  itemCtor(0x005227f0, [[4, 0, 0x00afbbfc], [4, 4, 0x00afbbec]]);
  itemCtor(0x00648ed0, [[4, 0, 0x00bdb804], [4, 4, 0x00bdb7f8]]);
  // kind 19: a sub-object at +0x20 (vftables 00ab534c then 00ae0f88 /
  // 00ae0f78 at +0x24, +0x28 = -1, +0x2c..+0x34 = 0) and a list at +0x38
  // (vftable 00aca3f8, +0x3c = 0, u8 +0x40 = 0)
  itemCtor(0x0064bed0, [[4, 0, 0x00bfb0e4], [4, 4, 0x00bfb0d8], [4, 0x24, 0x00ab534c], [4, 0x2c, 0], [4, 0x30, 0],
    [4, 0x34, 0], [4, 0x20, 0x00ae0f88], [4, 0x24, 0x00ae0f78], [4, 0x28, 0xffffffff], [4, 0x3c, 0], [1, 0x40, 0],
    [4, 0x38, 0x00aca3f8]]);
  // 0042d110: +0 = -1, a text at +4 (0097ac30, entered at E-8), two dates
  // +0x10 / +0x18 (base vftable, 0, 1900), u8 +0x2c..+0x2e = 0, and the
  // twelve bytes +0x20..+0x2b set from three immediate words. Returns this.
  def(0x0042d110, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w32(t, 0xffffffff);
    // esi (this) saved by 0097ac30, whose port has no frame: a later message
    // copies a byte of it (0040c470's, its +0x1d)
    saveReg(R, u32(R.sp - 4), 'esi'); m.w32(u32(R.sp - 8), 0x0042d121); m.w32(u32(R.sp - 0xc), t);
    at(R, u32(R.sp - 8), 0x0097ac30, u32(t + 4));
    m.w16(u32(t + 0x14), 0); m.w32(u32(t + 0x10), VT_DATE0); m.w16(u32(t + 0x16), 0x76c);
    m.w16(u32(t + 0x1c), 0); m.w32(u32(t + 0x18), VT_DATE0); m.w16(u32(t + 0x1e), 0x76c);
    m.w8(u32(t + 0x2c), 0); m.w8(u32(t + 0x2d), 0); m.w8(u32(t + 0x2e), 0);
    m.w32(u32(t + 0x20), 0x6e6f6e65); m.w32(u32(t + 0x24), 0x67656e72); m.w32(u32(t + 0x28), 0x6f6e6365);
    return t;
  });
  // 0042e170: +0 = 0, 0042d110 on +4 (entered at E-8), u8 +0x34 / +0x35 =
  // 0, +0x36 = 0xff. Returns this.
  def(0x0042e170, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w32(t, 0);
    saveReg(R, u32(R.sp - 4), 'esi'); m.w32(u32(R.sp - 8), 0x0042e181);
    withRegs(R, { esi: t }, () => at(R, u32(R.sp - 8), 0x0042d110, u32(t + 4)));
    m.w8(u32(t + 0x34), 0); m.w8(u32(t + 0x35), 0); m.w8(u32(t + 0x36), 0xff);
    return t;
  });
  // 004b3380: NEWS_ITEM's constructor (entered at E-0x18), vftables
  // 00af05ec / 00af05dc, 0042e170 on +0x20 (E-0x18); this kept at E-0x10.
  // Returns this.
  def(0x004b3380, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(E - 0x10), t);
    saveReg(R, u32(E - 0x14), 'esi');
    at(R, u32(E - 0x18), 0x0074b770, t);
    m.w32(t, 0x00af05ec); m.w32(u32(t + 4), 0x00af05dc);
    m.w32(u32(E - 0x18), 0x004b33bf);
    withRegs(R, { esi: t }, () => at(R, u32(E - 0x18), 0x0042e170, u32(t + 0x20)));
    return t;
  });
  // kind 901 (0xc8 bytes): 004b3380 (entered at E-8), vftables 00bf3124 /
  // 00bf3118, then its fields in the original's order. Returns this.
  def(0x00609360, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    at(R, u32(R.sp - 8), 0x004b3380, t);
    const W = [[4, 0, 0x00bf3124], [4, 4, 0x00bf3118], [2, 0x6c, 0], [4, 0x68, 0x00ab5410], [4, 0x90, 0], [4, 0x94, 0],
      [4, 0x98, 0], [4, 0x88, 0x00ab5e9c], [2, 0xac, 0], [4, 0xa8, VT_DATE0], [2, 0xae, 0x76c], [4, 0xa0, 0], [1, 0xa4, 0],
      [1, 0xb0, 0], [1, 0xb1, 0], [4, 0xb4, 0], [4, 0x60, 0], [4, 0x58, 0], [4, 0x5c, 0], [2, 0x64, 0xffff], [1, 0x66, 1],
      [2, 0x6c, 0], [1, 0x74, 0], [1, 0x73, 0], [1, 0x72, 0], [1, 0x71, 0], [1, 0x70, 0], [4, 0x78, 0], [4, 0x7c, 0],
      [4, 0x80, 0], [4, 0x84, 0], [4, 0x90, 0], [4, 0x94, 0], [4, 0x98, 0], [4, 0xb8, 0], [1, 0xbd, 0], [1, 0xbc, 0],
      [1, 0xc0, 0], [1, 0xbe, 1], [1, 0xbf, 0x63]];
    for (const [w, k, v] of W) (w === 1 ? m.w8 : w === 2 ? m.w16 : m.w32).call(m, u32(t + k), v);
    return t;
  });
  // 005619b0 kind 511 vf +0x5c (stream): a person +0x20 (00741360), a club
  // +0x24 (0073bf10), +0x28 / +0x2c (0073bbe0) (entered at E-0x14), u32
  // +0x30 (E-0x10), 00468500 on +0x34 with the table 00d54f28 (E-0x18),
  // u16 +0x38, u8 +0x3a (E-0x10); u8 +0x3b = 0, read from news version
  // 0x49. False at the first failure.
  def(0x005619b0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, a = u32(E - 0x10), b = u32(E - 0x14);
    t = u32(t); s = u32(s);
    if (!ok(at(R, b, 0x00741360, NDB, u32(t + 0x20), s))) return 0;
    if (!ok(at(R, b, 0x0073bf10, NDB, u32(t + 0x24), s))) return 0;
    if (!ok(at(R, b, 0x0073bbe0, NDB, u32(t + 0x28), s))) return 0;
    if (!ok(at(R, b, 0x0073bbe0, NDB, u32(t + 0x2c), s))) return 0;
    if (!ok(at(R, a, RD_U32, s, u32(t + 0x30)))) return 0;
    if (!ok(at(R, u32(E - 0x18), 0x00468500, NDB, u32(t + 0x34), s, m.u32(0x00d54f28)))) return 0;
    if (!ok(at(R, a, RD_U16, s, u32(t + 0x38)))) return 0;
    if (!ok(at(R, a, RD_U8, s, u32(t + 0x3a)))) return 0;
    m.w8(u32(t + 0x3b), 0);
    if (m.u16(0x00d21de8) < 0x49) return 1;
    return ok(at(R, a, RD_U8, s, u32(t + 0x3b))) ? 1 : 0;
  });
  // 0058c5c0 kind 219 vf +0x5c (stream): nations +0x20, +0x24, +0x28
  // (0040fb70 with the table 00d54edc, entered at E-0x18), u32 +0x2c, u8
  // +0x34 (E-0x10), a person +0x30 (00741360, E-0x14), u8 +0x35 (E-0x10).
  // False at the first failure.
  def(0x0058c5c0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, a = u32(E - 0x10);
    t = u32(t); s = u32(s);
    for (const k of [0x20, 0x24, 0x28]) {
      if (!ok(at(R, u32(E - 0x18), 0x0040fb70, NDB, u32(t + k), s, m.u32(0x00d54edc)))) return 0;
    }
    if (!ok(at(R, a, RD_U32, s, u32(t + 0x2c)))) return 0;
    if (!ok(at(R, a, RD_U8, s, u32(t + 0x34)))) return 0;
    if (!ok(at(R, u32(E - 0x14), 0x00741360, NDB, u32(t + 0x30), s))) return 0;
    return ok(at(R, a, RD_U8, s, u32(t + 0x35))) ? 1 : 0;
  });
  // 0054fdf0 kind 19 vf +0x5c (stream): the list +0x38 reset (vf +0x18
  // (1, 1), entered at E-0x1c), the sub-object +0x24 read (vf +8, E-0x18),
  // a byte count (E-5, E-0x18); per entry (signed bytes) a club read into
  // the local E-4 (0073bf10, E-0x20) and appended to the list (vf +4,
  // E-0x1c). False at the first failure.
  def(0x0054fdf0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, N = u32(E - 5), C = u32(E - 4);
    t = u32(t); s = u32(s);
    vat(R, u32(E - 0x1c), u32(t + 0x38), 0x18, 1, 1);
    if (!ok(vat(R, u32(E - 0x18), u32(t + 0x24), 8, s))) return 0;
    if (!ok(at(R, u32(E - 0x18), RD_U8, s, N))) return 0;
    if (i8(m.u8(N)) > 0) {
      let k = 0;
      do {
        if (!ok(at(R, u32(E - 0x20), 0x0073bf10, NDB, C, s))) return 0;
        vat(R, u32(E - 0x1c), u32(t + 0x38), 4, m.u32(C));
        k = (k + 1) & 0xff;
      } while (i8(k) < i8(m.u8(N)));
    }
    return 1;
  });

  // 0042ef60 (out, stream, table; ecx unused): the u16 index reference
  // with its text-stream reader 0042eca0
  refU16(0x0042ef60, 0x0042eca0);
  // 0042cf40 (stream): no result looked at: an i32 at +0 (00974250), the
  // text +4 (vf +8), the dates +0x10, +0x18 (vf +0x10), i32 +0x20, +0x24,
  // +0x28, u8 +0x2e (all entered at E-0x10); u8 +0x2d = +0x2c = 0. True.
  def(0x0042cf40, 1, 'u8', (R, t, s) => {
    const m = R.m, sp = u32(R.sp - 0x10);
    t = u32(t); s = u32(s);
    at(R, sp, 0x00974250, s, t);
    vat(R, sp, u32(t + 4), 8, s);
    vat(R, sp, u32(t + 0x10), 0x10, s);
    vat(R, sp, u32(t + 0x18), 0x10, s);
    for (const k of [0x20, 0x24, 0x28]) at(R, sp, 0x00974250, s, u32(t + k));
    at(R, sp, RD_U8, s, u32(t + 0x2e));
    m.w8(u32(t + 0x2d), 0); m.w8(u32(t + 0x2c), 0);
    return 1;
  });
  // 0042dfb0 (stream): every read made, the low bytes and-ed: a person +0
  // (00741360, entered at E-0x18; its al & 1), 0042cf40 on +4 (E-0x14),
  // u8 +0x34, +0x35, +0x36 (E-0x14).
  def(0x0042dfb0, 1, 'u8', (R, t, s) => {
    const E = R.sp, sp = u32(E - 0x14);
    t = u32(t); s = u32(s);
    let bl = at(R, u32(E - 0x18), 0x00741360, NDB, t, s) & 1;
    bl &= at(R, sp, 0x0042cf40, u32(t + 4), s) & 0xff;
    bl &= at(R, sp, RD_U8, s, u32(t + 0x34)) & 0xff;
    bl &= at(R, sp, RD_U8, s, u32(t + 0x35)) & 0xff;
    return (at(R, sp, RD_U8, s, u32(t + 0x36)) & 0xff) & bl;
  });
  // 005765b0 (stream): 0042dfb0 on +0x20 (entered at E-8); 1 when its al
  // is set, else 0.
  def(0x005765b0, 1, 'u8', (R, t, s) => (ok(at(R, u32(R.sp - 8), 0x0042dfb0, u32(u32(t) + 0x20), u32(s))) ? 1 : 0));
  // 0062bca0 (stream, version): a club +0 (0073bf10, entered at E-0x14),
  // the date +8 (vf +0x10), u8 +4, +0x10, +0x11 (E-0x10), and from version
  // 0x35 00548860 on +0x14 with the table 00d54f20 (E-0x18). False at the
  // first failure.
  def(0x0062bca0, 2, 'u8', (R, t, s, ver) => {
    const m = R.m, E = R.sp, a = u32(E - 0x10);
    t = u32(t); s = u32(s);
    if (!ok(at(R, u32(E - 0x14), 0x0073bf10, NDB, t, s))) return 0;
    if (!ok(vat(R, a, u32(t + 8), 0x10, s))) return 0;
    for (const k of [4, 0x10, 0x11]) if (!ok(at(R, a, RD_U8, s, u32(t + k)))) return 0;
    if ((ver & 0xffff) < 0x35) return 1;
    return ok(at(R, u32(E - 0x18), 0x00548860, NDB, u32(t + 0x14), s, m.u32(0x00d54f20))) ? 1 : 0;
  });
  // 0055d8e0 kind 901 vf +0x5c (stream), with v the news version (u16
  // 00d21de8): a person +0x58 (00741360, entered at E-0x14), a nation
  // +0x5c (0040fb70, table 00d54edc, E-0x18), 0042ef60 on +0x60 (table
  // 00d54ee8, E-0x18), u16 +0x64, u8 +0x66 (E-0x10), from v 0x17 u16 +0x6c
  // (its result not looked at), 005765b0 (E-0x10); from v 0x2c u8 +0x70 ..
  // +0x74, a person +0x78, clubs +0x7c, +0x80, 00548860 on +0x84 (table
  // 00d54f20), 0042f0b0 on +0x88, 0062bca0 on +0xa0 (with v), 0073bbe0 on
  // +0xb8, u8 +0xbd, +0xbe; from v 0x33 u8 +0xbf; from v 0x34 u8 +0xc0.
  // False at the first failure.
  def(0x0055d8e0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, a = u32(E - 0x10), b = u32(E - 0x14), c = u32(E - 0x18);
    t = u32(t); s = u32(s);
    const v = () => m.u16(0x00d21de8);
    const rd = (f, k) => ok(at(R, a, f, s, u32(t + k)));
    if (!ok(at(R, b, 0x00741360, NDB, u32(t + 0x58), s))) return 0;
    if (!ok(at(R, c, 0x0040fb70, NDB, u32(t + 0x5c), s, m.u32(0x00d54edc)))) return 0;
    if (!ok(at(R, c, 0x0042ef60, NDB, u32(t + 0x60), s, m.u32(0x00d54ee8)))) return 0;
    if (!rd(RD_U16, 0x64) || !rd(RD_U8, 0x66)) return 0;
    if (v() >= 0x17) at(R, a, RD_U16, s, u32(t + 0x6c));
    if (!ok(at(R, a, 0x005765b0, t, s))) return 0;
    if (v() >= 0x2c) {
      for (const k of [0x70, 0x71, 0x72, 0x73, 0x74]) if (!rd(RD_U8, k)) return 0;
      if (!ok(at(R, b, 0x00741360, NDB, u32(t + 0x78), s))) return 0;
      if (!ok(at(R, b, 0x0073bf10, NDB, u32(t + 0x7c), s))) return 0;
      if (!ok(at(R, b, 0x0073bf10, NDB, u32(t + 0x80), s))) return 0;
      if (!ok(at(R, c, 0x00548860, NDB, u32(t + 0x84), s, m.u32(0x00d54f20)))) return 0;
      if (!ok(at(R, a, 0x0042f0b0, u32(t + 0x88), s))) return 0;
      if (!ok(at(R, b, 0x0062bca0, u32(t + 0xa0), s, v()))) return 0;
      if (!ok(at(R, b, 0x0073bbe0, NDB, u32(t + 0xb8), s))) return 0;
      if (!rd(RD_U8, 0xbd) || !rd(RD_U8, 0xbe)) return 0;
    }
    if (v() >= 0x33 && !rd(RD_U8, 0xbf)) return 0;
    if (v() >= 0x34 && !rd(RD_U8, 0xc0)) return 0;
    return 1;
  });

  // 004095e0 (pointer array: data +4, i16 count +8, u16 room +0xc; value):
  // full: room + 3 and the block resized (00401050 on the allocator
  // 00eecc70, entered at E-0x10); the value stored at the count, which
  // goes up. Returns the new count less one.
  def(0x004095e0, 1, 'u32', (R, a, v) => {
    const m = R.m, E = R.sp;
    a = u32(a);
    const c = m.u16(u32(a + 0xc));
    if (m.u16(u32(a + 8)) === c) {
      const n = (c + 3) & 0xffff;
      m.w16(u32(a + 0xc), n);
      m.w32(u32(a + 4), u32(at(R, u32(E - 0x10), 0x00401050, 0x00eecc70, m.u32(u32(a + 4)), u32(i16(n) << 2))));
    }
    m.w32(u32(m.u32(u32(a + 4)) + i16(m.u16(u32(a + 8))) * 4), u32(v));
    m.w16(u32(a + 8), (m.u16(u32(a + 8)) + 1) & 0xffff);
    return u32(i16(m.u16(u32(a + 8))) - 1);
  });
  // 004191a0: a 0xac-byte part built in place: the double +0x48 from
  // 00ab5ee0 (fld / fstp), +0x40 the float word 0x40d9999a, three 0xc-byte
  // values (vftable 00ab6028, +4 = 0, u8 +8 = 0) at +0x54, +0x60, +0x6c, a
  // list at +0x88 (vftable 00aca3f8), the bytes and words as below.
  // Returns this.
  def(0x004191a0, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    let lo = m.u32(0x00ab5ee0), hi = m.u32(0x00ab5ee4);
    if ((hi & 0x7ff00000) === 0x7ff00000 && ((hi & 0xfffff) !== 0 || lo !== 0) && (hi & 0x80000) === 0) hi = (hi | 0x80000) >>> 0;
    m.w32(t, 0); m.w32(u32(t + 4), 0); m.w32(u32(t + 0x58), 0); m.w8(u32(t + 0x5c), 0);
    m.w32(u32(t + 0x54), 0x00ab6028); m.w32(u32(t + 0x60), 0x00ab6028); m.w32(u32(t + 0x64), 0); m.w8(u32(t + 0x68), 0);
    m.w32(u32(t + 0x6c), 0x00ab6028); m.w32(u32(t + 0x70), 0); m.w8(u32(t + 0x74), 0);
    m.w32(u32(t + 0x78), 0x00ab6028); m.w32(u32(t + 0x7c), 0); m.w8(u32(t + 0x80), 0);
    m.w32(u32(t + 0x88), 0x00aca3f8); m.w32(u32(t + 0x8c), 0); m.w8(u32(t + 0x90), 0);
    m.w32(u32(t + 0x48), lo); m.w32(u32(t + 0x4c), hi);
    for (const k of [0x19, 0x1b, 0x1a, 0x1c, 0x1e, 0x1f, 0x21, 0x22, 0x23, 0x24, 0x25, 0x20, 0x26, 0x27, 0x28, 0x29]) m.w8(u32(t + k), 0);
    m.w16(u32(t + 0x10), 0x64); m.w8(u32(t + 0x2a), 2);
    for (const k of [0x2b, 0x2c, 0x2d]) m.w8(u32(t + k), 0);
    m.w16(u32(t + 0x12), 0);
    for (const k of [0x16, 0x17, 0x18]) m.w8(u32(t + k), 0);
    m.w16(u32(t + 0x14), 0);
    for (const k of [0x30, 0x34, 0x36]) m.w8(u32(t + k), 0);
    m.w8(u32(t + 0x37), 1); m.w32(u32(t + 0xc), 0);
    for (const k of [0x31, 0x32, 0x38]) m.w8(u32(t + k), 0);
    m.w8(u32(t + 0x3a), 0xff); m.w8(u32(t + 0x39), 0xff);
    for (const k of [0x3b, 0x3c, 0x1d]) m.w8(u32(t + k), 0);
    m.w8(u32(t + 0x3e), 0x23); m.w32(u32(t + 0x40), 0x40d9999a); m.w8(u32(t + 0x44), 0); m.w8(u32(t + 0x45), 0x4b);
    m.w32(u32(t + 8), 0);
    for (const k of [0x50, 0x51, 0x2e, 0x33, 0x86, 0xa9, 0x84, 0x85, 0x3d, 0x87, 0x2f, 0x94, 0x95]) m.w8(u32(t + k), 0);
    for (const k of [0x98, 0x9c, 0xa0, 0xa4]) m.w32(u32(t + k), 0);
    m.w8(u32(t + 0x35), 0); m.w8(u32(t + 0xa8), 0);
    return t;
  });
  // 004192f0 (stream): the 004191a0 part's read (E-8 two locals, esi /
  // edi saved below). Bytes and words in the original's order (entered at
  // E-0x18, the table references at E-0x20); then four lists of people
  // (+0x6c, +0x54, +0x60, +0x78): each reset (vf +0x18 (1, 1)), a byte
  // count read into the stream argument's slot E+4 (its low byte cleared
  // first for the first list), and per entry (signed bytes) a person read
  // into the local E-4 (cleared first; 00741360 entered at E-0x24) and
  // appended (vf +4, E-0x20); then more fields, and the version byte +0x45
  // gates the tail: from 0x46 (or 0) a list of clubs at +0x88 (count at
  // E-5) and u8 +0x94; from 0x47 u8 +0x95; 0x48 a person +0x98, u32 +0x9c,
  // u8 +0x35; 0x49 a person +0xa0, u32 +0xa4; 0x4a u8 +0xa8; 0x4b u8
  // +0xa9. False at the first failure.
  def(0x004192f0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, C = u32(E + 4), L = u32(E - 4);
    t = u32(t); s = u32(s);
    const rd = (f, k, sp) => ok(at(R, u32(sp || E - 0x18), f, s, u32(t + k)));
    const seq = [[RD_U8, 0x19], [RD_U8, 0x1b], [RD_U8, 0x1a], [RD_U8, 0x1c], [RD_U8, 0x1e], [RD_U8, 0x1f], [RD_U8, 0x20],
      [RD_U8, 0x21], [RD_U8, 0x22], [RD_U8, 0x23], [RD_U8, 0x24], [RD_U8, 0x25], [RD_U8, 0x26], [RD_U8, 0x27], [RD_U8, 0x28],
      [RD_U8, 0x29], [RD_U16, 0x10], [RD_U8, 0x2a], [RD_U8, 0x2b], [RD_U8, 0x2c], [RD_U8, 0x2d], [RD_U16, 0x12], [RD_U8, 0x16],
      [RD_U8, 0x17], [RD_U8, 0x18], [RD_U16, 0x14], [RD_U8, 0x30], [RD_U8, 0x34], [RD_U8, 0x36], [RD_U8, 0x37]];
    for (const [f, k] of seq) if (!rd(f, k)) return 0;
    if (!ok(at(R, u32(E - 0x20), 0x0040fb70, NDB, u32(t + 0xc), s, m.u32(0x00d54edc)))) return 0;
    for (const k of [0x31, 0x32, 0x38, 0x3a, 0x39, 0x3b, 0x1d, 0x3e]) if (!rd(RD_U8, k)) return 0;
    if (!ok(at(R, u32(E - 0x20), 0x00419130, NDB, u32(t + 8), s, m.u32(0x00d54ef4)))) return 0;
    if (!rd(RD_U8, 0x51) || !rd(RD_U8, 0x50)) return 0;
    // the lists (ebp, ebx pushed: E-0x14, E-0x18)
    const list = (k, ref, N, first) => {
      const l = u32(t + k);
      if (first) { m.w8(C, 0); m.w8(u32(E - 5), 0); }
      vat(R, u32(first ? E - 0x20 : E - 0x24), l, 0x18, 1, 1);
      if (!ok(at(R, u32(first ? E - 0x1c : E - 0x20), RD_U8, s, N))) return false;
      for (let b = 0; i8(b) < i8(m.u8(N)) && i8(m.u8(N)) > 0; b = (b + 1) & 0xff) {
        m.w32(L, 0);
        if (!ok(at(R, u32(E - 0x24), ref, NDB, L, s))) return false;
        vat(R, u32(E - 0x20), l, 4, m.u32(L));
      }
      return true;
    };
    if (!list(0x6c, 0x00741360, C, true)) return 0;
    for (const k of [0x54, 0x60, 0x78]) if (!list(k, 0x00741360, C, false)) return 0;
    const S2 = E - 0x20;
    if (!rd(RD_U8, 0x84, S2)) return 0;
    if (!ok(at(R, u32(S2), 0x00974330, s, t))) return 0;
    for (const [f, k] of [[RD_U8, 0x2e], [RD_U8, 0x33], [0x009742a0, 0x40], [0x009742f0, 0x48], [RD_U8, 0x3c], [RD_U8, 0x44],
      [RD_U8, 0x85], [RD_U8, 0x45], [RD_U8, 0x3d], [RD_U8, 0x86], [RD_U8, 0x87], [RD_U8, 0x2f]]) if (!rd(f, k, S2)) return 0;
    const g = () => i8(m.u8(u32(t + 0x45)));
    if (g() >= 0x46 || g() === 0) {
      if (!list(0x88, 0x0073bf10, u32(E - 5), false)) return 0;
      if (!rd(RD_U8, 0x94, S2)) return 0;
    }
    if (g() >= 0x47 && !rd(RD_U8, 0x95, S2)) return 0;
    if (g() >= 0x48) {
      if (!ok(at(R, u32(E - 0x24), 0x00741360, NDB, u32(t + 0x98), s))) return 0;
      if (!rd(RD_U32, 0x9c, S2) || !rd(RD_U8, 0x35, S2)) return 0;
    }
    if (g() >= 0x49) {
      if (!ok(at(R, u32(E - 0x24), 0x00741360, NDB, u32(t + 0xa0), s))) return 0;
      if (!rd(RD_U32, 0xa4, S2)) return 0;
    }
    if (g() >= 0x4a && !rd(RD_U8, 0xa8, S2)) return 0;
    if (g() >= 0x4b && !rd(RD_U8, 0xa9, S2)) return 0;
    return 1;
  });
  // 00547ae0 (stream): the reference +0x20 (0073e660, entered at E-0x18),
  // false when it fails or stays 0; then the reads (vf +8) of the parts at
  // +0x28, +0x7c, +0xd0 (E-0x14). False at the first failure.
  def(0x00547ae0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    if (!ok(at(R, u32(E - 0x18), 0x0073e660, NDB, u32(t + 0x20), s))) return 0;
    if (m.u32(u32(t + 0x20)) === 0) return 0;
    for (const k of [0x28, 0x7c, 0xd0]) if (!ok(vat(R, u32(E - 0x14), u32(t + k), 8, s))) return 0;
    return 1;
  });
  // 00549530 (stream): the reference +0x30 (0073e660, entered at E-0x2c),
  // u8 +0x40 (E-0x28), false when the reference stays 0; the list +0x20
  // reset (vf +0x18 (1, 1), E-0x30); a u16 count read into the stream
  // argument's slot E+4 (cleared first; E-0x2c); per entry (the counter
  // at E-0x14) a new AWARD_PERSON entry (0x30 bytes, 00402dc0; new at
  // E-0x2c, kept at E-0x10), read by its vf +8 (a failure deletes it, vf
  // +0 (1): false) and appended (vf +4). From news version 0x22 u8 +0x41,
  // +0x42 (else both 0); from 0x2b 0055df90 on +0x34 (with 0) and u8 +0x43;
  // from 0x2d u8 +0x44 and u16 +0x4c (its result not looked at); from
  // 0x30 0042f0b0 on +0x58 and 00548860 on +0x50 (table 00d54f20). False at
  // the first failure.
  def(0x00549530, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, N = u32(E + 4), I = u32(E - 0x14), sp = u32(E - 0x2c);
    t = u32(t); s = u32(s);
    const v = () => m.u16(0x00d21de8);
    const rd = (f, k) => ok(at(R, u32(E - 0x28), f, s, u32(t + k)));
    if (!ok(at(R, sp, 0x0073e660, NDB, u32(t + 0x30), s))) return 0;
    if (!rd(RD_U8, 0x40) || m.u32(u32(t + 0x30)) === 0) return 0;
    const L = u32(t + 0x20);
    vat(R, u32(E - 0x30), L, 0x18, 1, 1);
    m.w32(N, 0);
    if (!ok(at(R, sp, RD_U16, s, N))) return 0;
    m.w32(I, 0);
    let esi = 0;
    if (i16(m.u16(N)) > 0) {
      do {
        const p = newAt(R, sp, 0x30, { esi, edi: t });
        m.w32(u32(E - 0x10), p);
        esi = p ? u32(at(R, u32(E - 0x28), 0x00402dc0, p)) : 0;
        if (!ok(vat(R, sp, esi, 8, s))) { vat(R, sp, esi, 0, 1); return 0; }
        vat(R, sp, L, 4, esi);
        m.w32(I, u32(m.u32(I) + 1));
      } while (i16(m.u16(I)) < i16(m.u16(N)));
    }
    // ebx pushed: one-word calls at E-0x2c, two at E-0x30, three at E-0x34
    const sp3 = u32(E - 0x2c), rd3 = k => ok(at(R, sp3, RD_U8, s, u32(t + k)));
    if (v() >= 0x22) {
      if (!rd3(0x41) || !rd3(0x42)) return 0;
    } else { m.w8(u32(t + 0x41), 0); m.w8(u32(t + 0x42), 0); }
    if (v() >= 0x2b) {
      if (!ok(at(R, u32(E - 0x30), 0x0055df90, u32(t + 0x34), s, 0))) return 0;
      if (!rd3(0x43)) return 0;
    }
    if (v() >= 0x2d) {
      if (!rd3(0x44)) return 0;
      at(R, sp3, RD_U16, s, u32(t + 0x4c));
    }
    if (v() >= 0x30) {
      if (!ok(at(R, sp3, 0x0042f0b0, u32(t + 0x58), s))) return 0;
      if (!ok(at(R, u32(E - 0x34), 0x00548860, NDB, u32(t + 0x50), s, m.u32(0x00d54f20)))) return 0;
    }
    return 1;
  });
  // 005524b0 (stream): clubs +0x20, +0x24 (0073bf10, entered at E-0x14),
  // the parts +0x2c and +0x44 (vf +8), u8 +0x58 .. +0x5b (E-0x10), 00548860
  // on +0x5c (table 00d54f20, E-0x18); before news version 0x39 a byte read
  // into the stream argument's slot E+4 gives u8 +0x60 (set or not) and
  // +0x61 = 0, from it u8 +0x60, +0x61 are read; then u8 +0x62. False at
  // the first failure.
  def(0x005524b0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, a = u32(E - 0x10);
    t = u32(t); s = u32(s);
    const rd = k => ok(at(R, a, RD_U8, s, u32(t + k)));
    if (!ok(at(R, u32(E - 0x14), 0x0073bf10, NDB, u32(t + 0x20), s))) return 0;
    if (!ok(at(R, u32(E - 0x14), 0x0073bf10, NDB, u32(t + 0x24), s))) return 0;
    if (!ok(vat(R, a, u32(t + 0x2c), 8, s)) || !ok(vat(R, a, u32(t + 0x44), 8, s))) return 0;
    for (const k of [0x58, 0x59, 0x5a, 0x5b]) if (!rd(k)) return 0;
    if (!ok(at(R, u32(E - 0x18), 0x00548860, NDB, u32(t + 0x5c), s, m.u32(0x00d54f20)))) return 0;
    if (m.u16(0x00d21de8) < 0x39) {
      if (!ok(at(R, a, RD_U8, s, u32(E + 4)))) return 0;
      m.w8(u32(t + 0x60), m.u8(u32(E + 4)) !== 0 ? 1 : 0);
      m.w8(u32(t + 0x61), 0);
    } else if (!rd(0x60) || !rd(0x61)) return 0;
    return rd(0x62) ? 1 : 0;
  });
  // 00573e30 (stream): the list +0x64 reset (vf +0x18 (1, 1), entered at
  // E-0x1c); nations, people, clubs and reads as below (one-word calls at
  // E-0x18, two at E-0x1c, three at E-0x20; 005529a0 and the u16 +0x4c
  // results not looked at); a byte count into the local E-1 (cleared
  // first), per entry (i16 counter) a person read into the stream
  // argument's slot E+4 (cleared first; E-0x20) appended to the list (vf
  // +4, E-0x1c); then by news version u8 +0x70 (0xa), u8 +0x71 (0xb), the
  // part +0x78 (004192f0), u8 +0x128 (0x12; else 0), a club +0x12c (0x15;
  // else 0), 0042f0b0 on +0x130 (0x38), u8 +0x148 (0x3a). False at the
  // first failure.
  def(0x00573e30, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, a = u32(E - 0x18), b = u32(E - 0x1c), c = u32(E - 0x20);
    t = u32(t); s = u32(s);
    const v = () => m.u16(0x00d21de8);
    const L = u32(t + 0x64);
    vat(R, b, L, 0x18, 1, 1);
    const ref3 = (f, k, tbl) => ok(at(R, c, f, NDB, u32(t + k), s, m.u32(tbl)));
    const ref2 = (f, k) => ok(at(R, b, f, NDB, u32(t + k), s));
    const rd = (f, k) => ok(at(R, a, f, s, u32(t + k)));
    if (!ref3(0x0040fb70, 0x24, 0x00d54edc) || !ref2(0x00741360, 0x28) || !ref2(0x00741360, 0x2c)) return 0;
    if (!ref3(0x00419130, 0x30, 0x00d54ef4) || !ref2(0x00741360, 0x34) || !ref3(0x0040fb70, 0x38, 0x00d54edc)) return 0;
    if (!ref3(0x004b9c30, 0x3c, 0x00d54ed8) || !rd(RD_U8, 0x20) || !rd(RD_U16, 0x40)) return 0;
    ref3(0x005529a0, 0x44, 0x00d54eec);
    at(R, a, RD_U16, s, u32(t + 0x4c));
    if (!rd(RD_U8, 0x42) || !ref3(0x00419130, 0x50, 0x00d54ef4) || !rd(0x00974330, 0x58)) return 0;
    if (!ref3(0x00548860, 0x60, 0x00d54f20)) return 0;
    const N = u32(E - 1);
    m.w8(N, 0);
    if (!ok(at(R, a, RD_U8, s, N))) return 0;
    if (i8(m.u8(N)) > 0) {
      let k = 0;
      do {
        m.w32(u32(E + 4), 0);
        if (!ok(at(R, c, 0x00741360, NDB, u32(E + 4), s))) return 0;
        vat(R, b, L, 4, m.u32(u32(E + 4)));
        k = (k + 1) & 0xffff;
      } while (i16(k) < i8(m.u8(N)));
    }
    if (v() >= 0xa && !ok(at(R, b, RD_U8, s, u32(t + 0x70)))) return 0;
    if (v() >= 0xb && !ok(at(R, b, RD_U8, s, u32(t + 0x71)))) return 0;
    if (!ok(at(R, b, 0x004192f0, u32(t + 0x78), s))) return 0;
    if (v() >= 0x12) { if (!ok(at(R, b, RD_U8, s, u32(t + 0x128)))) return 0; } else m.w8(u32(t + 0x128), 0);
    if (v() >= 0x15) { if (!ok(at(R, c, 0x0073bf10, NDB, u32(t + 0x12c), s))) return 0; } else m.w32(u32(t + 0x12c), 0);
    if (v() >= 0x38 && !ok(at(R, b, 0x0042f0b0, u32(t + 0x130), s))) return 0;
    if (v() >= 0x3a && !ok(at(R, b, RD_U8, s, u32(t + 0x148)))) return 0;
    return 1;
  });
  // 005845b0 (stream): the list +0x44 reset (vf +0x18 (1, 1), entered at
  // E-0x20); a person +0x20, clubs +0x24, +0x28 (E-0x20), u32 +0x2c, u8
  // +0x30, u32 +0x34, u8 +0x40, the date +0x38 (vf +0x10) (E-0x1c), a byte
  // count into the local E-5 (E-0x1c; before news version 0x3e at most 3);
  // per entry (signed bytes) a person read into the local E-4 (00741360,
  // E-0x24) appended to the list (vf +4, E-0x20); above version 0x10 u8
  // +0x50 (else 0). False at the first failure.
  def(0x005845b0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, a = u32(E - 0x1c), b = u32(E - 0x20), N = u32(E - 5);
    t = u32(t); s = u32(s);
    const L = u32(t + 0x44);
    vat(R, b, L, 0x18, 1, 1);
    if (!ok(at(R, b, 0x00741360, NDB, u32(t + 0x20), s))) return 0;
    if (!ok(at(R, b, 0x0073bf10, NDB, u32(t + 0x24), s)) || !ok(at(R, b, 0x0073bf10, NDB, u32(t + 0x28), s))) return 0;
    for (const [f, k] of [[RD_U32, 0x2c], [RD_U8, 0x30], [RD_U32, 0x34], [RD_U8, 0x40]]) {
      if (!ok(at(R, a, f, s, u32(t + k)))) return 0;
    }
    if (!ok(vat(R, a, u32(t + 0x38), 0x10, s))) return 0;
    if (!ok(at(R, a, RD_U8, s, N))) return 0;
    if (m.u16(0x00d21de8) < 0x3e && i8(m.u8(N)) >= 3) m.w8(N, 3);
    if (i8(m.u8(N)) > 0) {
      let k = 0;
      do {
        if (!ok(at(R, u32(E - 0x24), 0x00741360, NDB, u32(E - 4), s))) return 0;
        vat(R, b, L, 4, m.u32(u32(E - 4)));
        k = (k + 1) & 0xff;
      } while (i8(k) < i8(m.u8(N)));
    }
    if (m.u16(0x00d21de8) <= 0x10) { m.w8(u32(t + 0x50), 0); return 1; }
    return ok(at(R, b, RD_U8, s, u32(t + 0x50))) ? 1 : 0;
  });
  // 0074b2b0 (stream): u32 +0x18 (entered at E-0x10); u8 +0x1c (E-0x14),
  // clubs +8, +0xc, a person +4 (E-0x18), the date +0x10 (vf +0x10), u32
  // +0x20, +0x24, u8 +0x28, the part +0x30 (vf +8) (E-0x14); when the
  // signed byte +0x1c is negative it is negated and a byte read into the
  // stream argument's slot E+4, else that byte is 1; u8 +0x29, +0x2a,
  // +0x2b; when that byte is 3 or more u16 +0x4c (its result not looked
  // at). False at the first failure.
  def(0x0074b2b0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, a = u32(E - 0x14), b = u32(E - 0x18), F = u32(E + 4);
    t = u32(t); s = u32(s);
    if (!ok(at(R, u32(E - 0x10), RD_U32, s, u32(t + 0x18)))) return 0;
    if (!ok(at(R, a, RD_U8, s, u32(t + 0x1c)))) return 0;
    if (!ok(at(R, b, 0x0073bf10, NDB, u32(t + 8), s)) || !ok(at(R, b, 0x0073bf10, NDB, u32(t + 0xc), s))) return 0;
    if (!ok(at(R, b, 0x00741360, NDB, u32(t + 4), s))) return 0;
    if (!ok(vat(R, a, u32(t + 0x10), 0x10, s))) return 0;
    for (const [f, k] of [[RD_U32, 0x20], [RD_U32, 0x24], [RD_U8, 0x28]]) if (!ok(at(R, a, f, s, u32(t + k)))) return 0;
    if (!ok(vat(R, a, u32(t + 0x30), 8, s))) return 0;
    const g = i8(m.u8(u32(t + 0x1c)));
    if (g > -1) m.w8(F, 1);
    else {
      m.w8(u32(t + 0x1c), (-g) & 0xff);
      if (!ok(at(R, a, RD_U8, s, F))) return 0;
    }
    for (const k of [0x29, 0x2a, 0x2b]) if (!ok(at(R, a, RD_U8, s, u32(t + k)))) return 0;
    if (i8(m.u8(F)) >= 3) at(R, a, RD_U16, s, u32(t + 0x4c));
    return 1;
  });
  // 004c72b0 (u16 array: data +4, i8 count +8; value): the block resized
  // to count + 1 words (00401050 on 00eecc70, entered at E-0x10), the
  // value's low word stored at the count, which goes up. Returns the new
  // count (u8) less one.
  def(0x004c72b0, 1, 'u32', (R, t, v) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const n = i8((m.u8(u32(t + 8)) + 1) & 0xff);
    const p = u32(at(R, u32(E - 0x10), 0x00401050, 0x00eecc70, m.u32(u32(t + 4)), u32(n << 1)));
    m.w32(u32(t + 4), p);
    m.w16(u32(p + i8(m.u8(u32(t + 8))) * 2), v & 0xffff);
    const c = (m.u8(u32(t + 8)) + 1) & 0xff;
    m.w8(u32(t + 8), c);
    return u32(c - 1);
  });
  // 00782de0 (stream): +0 = -1; a kind byte +4 (entered at E-0x14); by the
  // kind a reference read into the stream argument's slot E+4: 1 a record
  // (0073bbe0, E-0x18), 5 / 6 / 0xa a club by index (00419130, table
  // 00d54ef4, E-0x1c), 0xf 00457ec0 (table 00d54ee4, E-0x1c); other kinds
  // nothing. A reference found: +0 = its +8 (none: -1). False when a read
  // fails.
  def(0x00782de0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, P = u32(E + 4);
    t = u32(t); s = u32(s);
    m.w32(t, 0xffffffff);
    if (!ok(at(R, u32(E - 0x14), RD_U8, s, u32(t + 4)))) return 0;
    const k = m.u8(u32(t + 4));
    let r;
    if (k === 1) r = at(R, u32(E - 0x18), 0x0073bbe0, NDB, P, s);
    else if (k === 0xa || k === 5 || k === 6) r = at(R, u32(E - 0x1c), 0x00419130, NDB, P, s, m.u32(0x00d54ef4));
    else if (k === 0xf) r = at(R, u32(E - 0x1c), 0x00457ec0, NDB, P, s, m.u32(0x00d54ee4));
    else return 1;
    if (!ok(r)) return 0;
    const p = m.u32(P);
    m.w32(t, p === 0 ? 0xffffffff : m.u32(u32(p + 8)));
    return 1;
  });
  // 0055dcc0 (stream): four lists reset (+0x20, +0x2c, +0x38, +0x44: vf
  // +0x18 (1, 1), entered at E-0x28; this kept at E-0xc, the count byte
  // E-0xd cleared first); each list has a byte count read into E-0xd
  // (E-0x24 for the first, E-0x28 after); per entry (i16 counters):
  // +0x20 people (00741360 into the stream argument's slot E+4, cleared
  // first, E-0x2c), +0x2c a record by u16 index into the table 00d54ee8
  // (vf +0x24 of its first word; -1 none; a text stream reads it with
  // 0042eca0 into E-8, E-0x30), +0x38 u16 values (read into E+4, cleared
  // first), +0x44 people; each appended (vf +4, E-0x28); then a person
  // +0x50 and a club +0x54 (E-0x2c). False at the first failure.
  def(0x0055dcc0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, N = u32(E - 0xd), P = u32(E + 4), sp = u32(E - 0x28), sp2 = u32(E - 0x2c);
    t = u32(t); s = u32(s);
    m.w32(u32(E - 0xc), t);
    m.w8(N, 0);
    for (const k of [0x20, 0x2c, 0x38, 0x44]) vat(R, sp, u32(t + k), 0x18, 1, 1);
    if (!ok(at(R, u32(E - 0x24), RD_U8, s, N))) return 0;
    const n = () => i8(m.u8(N));
    for (let k = 0; i16(k) < n(); k = (k + 1) & 0xffff) {
      m.w32(P, 0);
      if (!ok(at(R, sp2, 0x00741360, NDB, P, s))) return 0;
      vat(R, sp, u32(t + 0x20), 4, m.u32(P));
    }
    if (!ok(at(R, sp, RD_U8, s, N))) return 0;
    m.w32(u32(E - 4), 0);
    while (i16(m.u16(u32(E - 4))) < n()) {
      const tbl = m.u32(0x00d54ee8);
      let o = 0;
      m.w32(u32(E - 8), 0);
      if (m.u8(u32(s + 8)) === 0) {
        if (!ok(at(R, u32(E - 0x30), 0x0042eca0, NDB, u32(E - 8), s, tbl))) return 0;
        o = m.u32(u32(E - 8));
      } else {
        if (!ok(at(R, sp, RD_U16, s, P))) return 0;
        const v = i16(m.u16(P));
        if (v !== -1) {
          if (v <= -1) return 0;
          const c = m.u32(tbl);
          if (v >= m.i32(u32(c + 8))) return 0;
          o = u32(vat(R, sp, c, 0x24, v));
        }
      }
      vat(R, sp, u32(t + 0x2c), 4, o);
      m.w32(u32(E - 4), u32(m.u32(u32(E - 4)) + 1));
    }
    if (!ok(at(R, sp, RD_U8, s, N))) return 0;
    for (let k = 0; i16(k) < n(); k = (k + 1) & 0xffff) {
      m.w32(P, 0);
      if (!ok(at(R, sp, RD_U16, s, P))) return 0;
      vat(R, sp, u32(t + 0x38), 4, m.u32(P));
    }
    if (!ok(at(R, sp, RD_U8, s, N))) return 0;
    for (let k = 0; i16(k) < n(); k = (k + 1) & 0xffff) {
      m.w32(P, 0);
      if (!ok(at(R, sp2, 0x00741360, NDB, P, s))) return 0;
      vat(R, sp, u32(t + 0x44), 4, m.u32(P));
    }
    if (!ok(at(R, sp2, 0x00741360, NDB, u32(t + 0x50), s))) return 0;
    return ok(at(R, sp2, 0x0073bf10, NDB, u32(t + 0x54), s)) ? 1 : 0;
  });
  // kind 301: three lists at +0x2c (vftable 00af1238: words), +0x3c
  // (00af3040: words), +0x4c (00aeb528: bytes), each with data +4 = 0 and
  // the count and capacity bytes = 0
  itemCtor(0x005dc130, [[4, 0, 0x00bedd54], [4, 4, 0x00bedd48], [4, 0x30, 0], [1, 0x34, 0], [1, 0x38, 0],
    [4, 0x2c, 0x00af1238], [4, 0x40, 0], [1, 0x44, 0], [1, 0x48, 0], [4, 0x3c, 0x00af3040], [4, 0x50, 0],
    [1, 0x54, 0], [1, 0x58, 0], [4, 0x4c, 0x00aeb528]]);
  // kind 16: a sub-object at +0x28 (vftables 00ae0f88 /
  // 00ae0f78, +0x30 = -1, +0x34..+0x3c = 0) and two dates +0x40, +0x54
  // (base vftable, 0, 1900)
  itemCtor(0x0064a0d0, [[4, 0, 0x00bfaa5c], [4, 4, 0x00bfaa50], [4, 0x2c, 0x00ab534c], [4, 0x34, 0], [4, 0x38, 0],
    [4, 0x3c, 0], [4, 0x28, 0x00ae0f88], [4, 0x2c, 0x00ae0f78], [4, 0x30, 0xffffffff], [2, 0x44, 0],
    [4, 0x40, 0x00ab53bc], [2, 0x46, YR], [2, 0x58, 0], [4, 0x54, 0x00ab53bc], [2, 0x5a, YR]]);
  // 004bca40 (words) / 00478be0 (bytes): append with a byte count +8 and
  // capacity +0xc, grown by 5 (realloc, retried through the new handler
  // 00973fe0 while it fails); returns the new count (u8) less one
  function appendCap5(R, a, v, size) {
    const m = R.m;
    a = u32(a);
    const cap = m.u8(u32(a + 0xc));
    if (m.u8(u32(a + 8)) === cap) {
      const c = (cap + 5) & 0xff, n = u32(i8(c) * size), p = m.u32(u32(a + 4));
      m.w8(u32(a + 0xc), c);
      let q = R.realloc(p, n);
      while (q === 0 && n !== 0) { R.call(0x00973fe0, 0x00eecc70); q = R.realloc(p, n); }
      m.w32(u32(a + 4), q);
    }
    const at = u32(m.u32(u32(a + 4)) + i8(m.u8(u32(a + 8))) * size);
    if (size === 4) m.w32(at, v); else m.w8(at, v & 0xff);
    const k = (m.u8(u32(a + 8)) + 1) & 0xff;
    m.w8(u32(a + 8), k);
    return u32(k - 1);
  }
  def(0x004bca40, 1, 'u32', (R, a, v) => appendCap5(R, a, v, 4));
  def(0x00478be0, 1, 'u32', (R, a, v) => appendCap5(R, a, v, 1));
  // 00553ab0 (stream; kind 301): a person +0x20, a club +0x24 (00741360 /
  // 0073bf10, entered at E-0x24), u8 +0x28 (E-0x20; the stream argument's
  // slot E+4 then holds this + 0x28); the lists +0x2c, +0x3c, +0x4c reset
  // (vf +0x18 (1, 1), E-0x2c). Only when that byte is 6: people read into
  // E-0xc and appended to +0x2c until a read fails or gives none; from
  // news version 0x16 clubs into E-8 the same way to +0x3c, then a byte
  // count (E-0xd) and that many bytes read into E-4 (its whole word
  // appended to +0x4c; the counter is the byte at E+4). Reads at E-0x2c,
  // appends and byte reads at E-0x28. False when a byte read fails.
  def(0x00553ab0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, a = u32(E - 0x2c), b = u32(E - 0x28);
    t = u32(t); s = u32(s);
    m.w8(u32(E - 4), 0);
    m.w8(u32(E - 0xd), 0);
    if (!ok(at(R, u32(E - 0x24), 0x00741360, NDB, u32(t + 0x20), s))) return 0;
    if (!ok(at(R, u32(E - 0x24), 0x0073bf10, NDB, u32(t + 0x24), s))) return 0;
    m.w32(u32(E + 4), u32(t + 0x28));
    if (!ok(at(R, u32(E - 0x20), RD_U8, s, u32(t + 0x28)))) return 0;
    for (const k of [0x2c, 0x3c, 0x4c]) vat(R, a, u32(t + k), 0x18, 1, 1);
    if (m.u8(u32(t + 0x28)) !== 6) return 1;
    while (ok(at(R, a, 0x00741360, NDB, u32(E - 0xc), s)) && m.u32(u32(E - 0xc)) !== 0) {
      vat(R, b, u32(t + 0x2c), 4, m.u32(u32(E - 0xc)));
    }
    if (m.u16(0x00d21de8) < 0x16) return 1;
    while (ok(at(R, a, 0x0073bf10, NDB, u32(E - 8), s)) && m.u32(u32(E - 8)) !== 0) {
      vat(R, b, u32(t + 0x3c), 4, m.u32(u32(E - 8)));
    }
    if (!ok(at(R, b, RD_U8, s, u32(E - 0xd)))) return 0;
    m.w8(u32(E + 4), 0);
    if (i8(m.u8(u32(E - 0xd))) <= 0) return 1;
    do {
      if (!ok(at(R, b, RD_U8, s, u32(E - 4)))) return 0;
      vat(R, b, u32(t + 0x4c), 4, m.u32(u32(E - 4)));
      m.w8(u32(E + 4), (m.u8(u32(E + 4)) + 1) & 0xff);
    } while (i8(m.u8(u32(E + 4))) < i8(m.u8(u32(E - 0xd))));
    return 1;
  });
  // 0054faf0 (kind 16 read) is translated from the disassembly as below.
  def(0x0054faf0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    let r;
    r = at(R, u32(E - 0x14), 0x0073bf10, NDB, u32(t + 0x20), s);
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x14), 0x0073bf10, NDB, u32(t + 0x24), s);
    if (!ok(r)) return 0;
    r = vat(R, u32(E - 0x10), u32(t + 0x2c), 0x8, s);
    if (!ok(r)) return 0;
    r = vat(R, u32(E - 0x10), u32(t + 0x40), 0x10, s);
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x14), 0x0073bf10, NDB, u32(t + 0x48), s);
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x14), 0x0073bf10, NDB, u32(t + 0x4c), s);
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x14), 0x0073bbe0, NDB, u32(t + 0x50), s);
    if (!ok(r)) return 0;
    r = vat(R, u32(E - 0x10), u32(t + 0x54), 0x10, s);
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x5c));
    return ok(r) ? 1 : 0;
  });
  // W1-Z2: news item constructors and reads that are straight-line code
  // (no loops), written from the disassembly call by call: each callee is
  // entered at the original's esp for that call (E less the pushes before
  // it), the fields written in the original's order, a read whose result
  // the original tests ends the read false when it fails, and v() is the
  // news version (u16 00d21de8) where the original compares it.
  def(0x00402940, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let r;
    m.w32(u32(t + 0x4), 0xab534c);
    m.w32(t, 0xab6128);
    m.w32(u32(t + 0x4), 0xab6118);
    m.w32(u32(t + 0x14), 0xab53bc);
    m.w16(u32(t + 0x18), 0);
    m.w16(u32(t + 0x1a), 0x76c);
    m.w32(u32(t + 0x34), 0xab534c);
    m.w32(u32(t + 0x30), 0xab6108);
    m.w32(u32(t + 0x34), 0xab60f8);
    m.w32(u32(t + 0x3c), 0xab53bc);
    m.w16(u32(t + 0x42), 0x76c);
    m.w16(u32(t + 0x40), 0);
    m.w32(u32(t + 0x38), 0);
    m.w16(u32(t + 0x42), 0x76c);
    m.w16(u32(t + 0x40), 0);
    m.w32(u32(t + 0x44), 0);
    m.w32(u32(t + 0x48), 0);
    m.w32(u32(t + 0x4c), 0xab5410);
    m.w16(u32(t + 0x50), 0);
    m.w32(u32(t + 0x8), 0);
    m.w32(u32(t + 0xc), 0);
    m.w32(u32(t + 0x10), 0);
    m.w16(u32(t + 0x1a), 0x76c);
    m.w16(u32(t + 0x18), 0);
    m.w32(u32(t + 0x1c), 0);
    m.w8(u32(t + 0x20), 0x1);
    m.w32(u32(t + 0x24), 0);
    m.w32(u32(t + 0x28), 0);
    m.w8(u32(t + 0x2d), 0);
    m.w8(u32(t + 0x2e), 0);
    m.w8(u32(t + 0x2f), 0);
    return t;
  });
  def(0x00402a80, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let r;
    at(R, u32(E - 0x8), 0x0074b770, t);
    m.w32(t, 0xab61b4);
    m.w32(u32(t + 0x4), 0xab61a8);
    at(R, u32(E - 0x8), 0x00402940, u32(t + 0x24));
    at(R, u32(E - 0x8), 0x00402940, u32(t + 0x78));
    at(R, u32(E - 0x8), 0x00402940, u32(t + 0xcc));
    m.w32(u32(t + 0x20), 0x0);
    return t;
  });
  def(0x0040aeb0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let r;
    m.w32(u32(E - 0x10), t);
    at(R, u32(E - 0x1c), 0x0074b770, t);
    m.w32(t, 0xab6a8c);
    m.w32(u32(t + 0x4), 0xab6a80);
    m.w32(u32(E - 0x4), 0);
    m.w32(u32(t + 0x24), 0);
    m.w16(u32(t + 0x28), 0);
    m.w16(u32(t + 0x2c), 0);
    m.w32(u32(t + 0x20), 0xab6990);
    m.w32(u32(t + 0x34), 0);
    m.w32(u32(t + 0x38), 0);
    m.w8(u32(t + 0x3c), 0xff);
    m.w8(u32(t + 0x3d), 0xff);
    m.w8(u32(t + 0x3e), 0xff);
    m.w32(u32(t + 0x48), 0xab5410);
    m.w16(u32(t + 0x4c), 0);
    m.w32(u32(t + 0x58), 0xab5e9c);
    m.w32(u32(t + 0x60), 0);
    m.w32(u32(t + 0x64), 0);
    m.w32(u32(t + 0x68), 0);
    m.w8(u32(E - 0x4), 0x1);
    m.w32(u32(t + 0x30), 0);
    m.w8(u32(t + 0x40), 0x1);
    vat(R, u32(E - 0x24), u32(t + 0x20), 0x18, 0x1, 0x1);
    m.w8(u32(t + 0x41), 0);
    m.w8(u32(t + 0x42), 0);
    m.w8(u32(t + 0x43), 0);
    m.w8(u32(t + 0x44), 0);
    m.w16(u32(t + 0x4c), 0);
    m.w32(u32(t + 0x60), 0);
    m.w32(u32(t + 0x64), 0);
    m.w32(u32(t + 0x68), 0);
    m.w32(u32(t + 0x50), 0);
    return t;
  });
  def(0x00421120, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let r;
    m.w32(u32(E - 0x10), t);
    at(R, u32(E - 0x18), 0x0074b770, t);
    m.w32(u32(E - 0x4), 0x0);
    m.w32(t, 0xadb49c);
    m.w32(u32(t + 0x4), 0xadb490);
    at(R, u32(E - 0x18), 0x0041e050, u32(t + 0x20));
    return t;
  });
  def(0x0054f630, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    let r;
    r = at(R, u32(E - 0x14), 0x0073bf10, NDB, u32(t + 0x20), s);
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x14), 0x0073bf10, NDB, u32(t + 0x24), s);
    if (!ok(r)) return 0;
    r = vat(R, u32(E - 0x10), u32(t + 0x2c), 0x8, s);
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x00974210, s, u32(t + 0x40));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x44));
    return ok(r) ? 1 : 0;
  });
  def(0x00552330, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    const v = () => m.u16(0x00d21de8);
    let r;
    r = vat(R, u32(E - 0x10), u32(t + 0x24), 0x8, s);
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x18), 0x00548860, NDB, u32(t + 0x38), s, m.u32(0xd54f20));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x3c));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x14), 0x0073bf10, NDB, u32(t + 0x40), s);
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x14), 0x0073bf10, NDB, u32(t + 0x44), s);
    if (!ok(r)) return 0;
    r = vat(R, u32(E - 0x10), u32(t + 0x48), 0x10, s);
    if (!ok(r)) return 0;
    if (v() >= 0x6) {
      r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x54));
      if (!ok(r)) return 0;
    } else {
      m.w8(u32(t + 0xa8), 0x0);
    }
    return 0x1;
  });
  def(0x0055db30, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    let r;
    r = at(R, u32(E - 0x14), 0x00741360, NDB, u32(t + 0x20), s);
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x18), 0x0042ef60, NDB, u32(t + 0x24), s, m.u32(0xd54ee8));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x28));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x29));
    return ok(r) ? 1 : 0;
  });
  def(0x0055df90, 2, 'u8', (R, t, s, a2) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    let r;
    r = at(R, u32(E - 0x14), 0x00741360, NDB, t, s);
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x14), 0x0073bf10, NDB, u32(t + 0x4), s);
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x8));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x9));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0xa));
    return ok(r) ? 1 : 0;
  });
  def(0x0055edb0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    const v = () => m.u16(0x00d21de8);
    let r;
    r = at(R, u32(E - 0x10), 0x0041f740, u32(t + 0x20), s);
    if (!ok(r)) return 0;
    if (v() >= 0x48) {
      r = at(R, u32(E - 0x10), 0x00974210, s, u32(t + 0x108));
      if (!ok(r)) return 0;
    } else {
      m.w32(u32(t + 0x210), 0x0);
    }
    return 0x1;
  });
  def(0x00566110, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    const v = () => m.u16(0x00d21de8);
    let r;
    at(R, u32(E - 0x14), 0x0073bf10, NDB, u32(t + 0x24), s);
    at(R, u32(E - 0x14), 0x0073bf10, NDB, u32(t + 0x28), s);
    at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x2c));
    at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x2d));
    at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x2e));
    at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x2f));
    at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x30));
    at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x31));
    at(R, u32(E - 0x18), 0x005529a0, NDB, u32(t + 0x34), s, m.u32(0xd54eec));
    at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x32));
    at(R, u32(E - 0x18), 0x00548860, NDB, u32(t + 0x38), s, m.u32(0xd54f20));
    vat(R, u32(E - 0x10), u32(t + 0x40), 0x8, s);
    at(R, u32(E - 0x14), 0x00741360, NDB, u32(t + 0x70), s);
    at(R, u32(E - 0x14), 0x00741360, NDB, u32(t + 0x58), s);
    at(R, u32(E - 0x14), 0x0073bf10, NDB, u32(t + 0x5c), s);
    at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x60));
    at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x61));
    at(R, u32(E - 0x10), 0x00974210, s, u32(t + 0x64));
    at(R, u32(E - 0x10), 0x00974210, s, u32(t + 0x68));
    at(R, u32(E - 0x14), 0x00741360, NDB, u32(t + 0x6c), s);
    vat(R, u32(E - 0x10), u32(t + 0x78), 0x8, s);
    at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x8c));
    at(R, u32(E - 0x14), 0x00741360, NDB, u32(t + 0x90), s);
    at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x94));
    at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x95));
    at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x96));
    if (v() >= 0xa) {
      at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x97));
    }
    if (v() >= 0x29) {
      at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x98));
      at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x99));
    }
    return 0x1;
  });
  def(0x0056f460, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    let r;
    at(R, u32(E - 0x18), 0x0040fb70, NDB, u32(t + 0x24), s, m.u32(0xd54edc));
    at(R, u32(E - 0x14), 0x00741360, NDB, u32(t + 0x28), s);
    at(R, u32(E - 0x14), 0x00741360, NDB, u32(t + 0x2c), s);
    at(R, u32(E - 0x14), 0x00741360, NDB, u32(t + 0x30), s);
    at(R, u32(E - 0x18), 0x00548860, NDB, u32(t + 0x38), s, m.u32(0xd54f20));
    at(R, u32(E - 0x10), 0x009741b0, s, u32(t + 0x34));
    at(R, u32(E - 0x10), 0x00974210, s, u32(t + 0x3c));
    at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x20));
    at(R, u32(E - 0x10), 0x004192f0, u32(t + 0x48), s);
    at(R, u32(E - 0x18), 0x005529a0, NDB, u32(t + 0xfc), s, m.u32(0xd54eec));
    at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0xf8));
    at(R, u32(E - 0x10), 0x009741b0, s, u32(t + 0x104));
    at(R, u32(E - 0x10), 0x004192f0, u32(t + 0x108), s);
    return 0x1;
  });
  def(0x0056fac0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    let r;
    at(R, u32(E - 0x14), 0x0073bf10, NDB, u32(t + 0x24), s);
    at(R, u32(E - 0x14), 0x00741360, NDB, u32(t + 0x28), s);
    at(R, u32(E - 0x14), 0x00741360, NDB, u32(t + 0x2c), s);
    at(R, u32(E - 0x14), 0x00741360, NDB, u32(t + 0x30), s);
    at(R, u32(E - 0x10), 0x009741b0, s, u32(t + 0x34));
    at(R, u32(E - 0x18), 0x00419130, NDB, u32(t + 0x38), s, m.u32(0xd54ef4));
    at(R, u32(E - 0x18), 0x00419130, NDB, u32(t + 0x3c), s, m.u32(0xd54ef4));
    at(R, u32(E - 0x10), 0x009741b0, s, u32(t + 0x44));
    at(R, u32(E - 0x18), 0x005529a0, NDB, u32(t + 0x4c), s, m.u32(0xd54eec));
    at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x48));
    at(R, u32(E - 0x10), 0x0042f0b0, u32(t + 0x50), s);
    at(R, u32(E - 0x14), 0x00741360, NDB, u32(t + 0x68), s);
    at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x6c));
    at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x6d));
    at(R, u32(E - 0x18), 0x00548860, NDB, u32(t + 0x70), s, m.u32(0xd54f20));
    at(R, u32(E - 0x14), 0x00741360, NDB, u32(t + 0x74), s);
    at(R, u32(E - 0x10), 0x004192f0, u32(t + 0x78), s);
    return 0x1;
  });
  def(0x0057fed0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    const v = () => m.u16(0x00d21de8);
    let r;
    at(R, u32(E - 0x14), 0x0073bf10, NDB, u32(t + 0x24), s);
    at(R, u32(E - 0x14), 0x0073bf10, NDB, u32(t + 0x28), s);
    at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x2c));
    at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x2d));
    at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x2e));
    at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x2f));
    at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x30));
    at(R, u32(E - 0x10), 0x00974210, s, u32(t + 0x34));
    at(R, u32(E - 0x18), 0x005529a0, NDB, u32(t + 0x3c), s, m.u32(0xd54eec));
    at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x74));
    at(R, u32(E - 0x18), 0x00548860, NDB, u32(t + 0x40), s, m.u32(0xd54f20));
    vat(R, u32(E - 0x10), u32(t + 0x48), 0x8, s);
    vat(R, u32(E - 0x10), u32(t + 0x60), 0x8, s);
    at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x75));
    at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x38));
    at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x39));
    if (v() >= 0xc) {
      at(R, u32(E - 0x10), 0x009741b0, s, u32(t + 0x76));
      at(R, u32(E - 0x14), 0x00741360, NDB, u32(t + 0x78), s);
      at(R, u32(E - 0x10), 0x00974210, s, u32(t + 0x7c));
      at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x80));
    }
    if (v() >= 0xe) {
      at(R, u32(E - 0x14), 0x00741360, NDB, u32(t + 0x84), s);
    }
    if (v() >= 0xf) {
      at(R, u32(E - 0x14), 0x00741360, NDB, u32(t + 0x88), s);
    }
    return 0x1;
  });
  def(0x0058bf00, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    let r;
    r = at(R, u32(E - 0x18), 0x00419130, NDB, u32(t + 0x20), s, m.u32(0xd54ef4));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x24));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x25));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x26));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x27));
    if (!ok(r)) return 0;
    return 0x1;
  });
  def(0x00608020, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let r;
    at(R, u32(E - 0x8), 0x0074b770, t);
    m.w32(u32(t + 0x24), 0);
    m.w32(u32(t + 0x20), 0);
    m.w8(u32(t + 0x28), 0);
    m.w8(u32(t + 0x29), 0);
    m.w32(t, 0xbf3204);
    m.w32(u32(t + 0x4), 0xbf31f8);
    return t;
  });
  def(0x006218d0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let r;
    at(R, u32(E - 0x8), 0x0074b770, t);
    m.w8(u32(t + 0x20), 0);
    m.w32(t, 0xbf4fb4);
    m.w32(u32(t + 0x4), 0xbf4fa8);
    m.w32(u32(t + 0x40), 0xab534c);
    m.w32(u32(t + 0x48), 0);
    m.w32(u32(t + 0x4c), 0);
    m.w32(u32(t + 0x50), 0);
    m.w32(u32(t + 0x3c), 0xae0f88);
    m.w32(u32(t + 0x40), 0xae0f78);
    m.w32(u32(t + 0x44), 0xffffffff);
    m.w32(u32(t + 0x78), 0xab534c);
    m.w32(u32(t + 0x74), 0xbf5f78);
    m.w32(u32(t + 0x78), 0xbf5f68);
    m.w16(u32(t + 0x88), 0);
    m.w32(u32(t + 0x84), 0xab53bc);
    m.w16(u32(t + 0x8a), 0x76c);
    m.w32(u32(t + 0x80), 0);
    m.w8(u32(t + 0x7c), 0xffffffff);
    m.w8(u32(t + 0x7d), 0xffffffff);
    m.w16(u32(t + 0x88), 0);
    m.w16(u32(t + 0x8a), 0x76c);
    m.w32(u32(t + 0x24), 0);
    m.w32(u32(t + 0x28), 0);
    m.w8(u32(t + 0x2f), 0);
    m.w8(u32(t + 0x30), 0);
    m.w8(u32(t + 0x31), 0);
    m.w8(u32(t + 0x32), 0);
    m.w32(u32(t + 0x34), 0);
    m.w32(u32(t + 0x38), 0);
    m.w8(u32(t + 0x54), 0);
    m.w32(u32(t + 0x58), 0);
    m.w32(u32(t + 0x5c), 0);
    m.w8(u32(t + 0x60), 0);
    m.w8(u32(t + 0x61), 0);
    m.w32(u32(t + 0x64), 0);
    m.w32(u32(t + 0x68), 0);
    m.w32(u32(t + 0x6c), 0);
    m.w32(u32(t + 0x70), 0);
    m.w8(u32(t + 0x8c), 0);
    m.w32(u32(t + 0x90), 0);
    m.w8(u32(t + 0x94), 0);
    m.w8(u32(t + 0x95), 0);
    m.w8(u32(t + 0x96), 0);
    m.w8(u32(t + 0x97), 0);
    m.w8(u32(t + 0x2c), 0xffffffff);
    m.w8(u32(t + 0x2d), 0xffffffff);
    m.w8(u32(t + 0x2e), 0xffffffff);
    m.w8(u32(t + 0x98), 0xffffffff);
    m.w8(u32(t + 0x99), 0xffffffff);
    return t;
  });
  def(0x00621a20, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let r;
    at(R, u32(E - 0x8), 0x0074b770, t);
    m.w8(u32(t + 0x20), 0);
    m.w32(t, 0xbf5094);
    m.w32(u32(t + 0x4), 0xbf5088);
    m.w32(u32(t + 0x48), 0xab534c);
    m.w32(u32(t + 0x50), 0);
    m.w32(u32(t + 0x54), 0);
    m.w32(u32(t + 0x58), 0);
    m.w32(u32(t + 0x44), 0xae0f88);
    m.w32(u32(t + 0x48), 0xae0f78);
    m.w32(u32(t + 0x4c), 0xffffffff);
    m.w32(u32(t + 0x60), 0xab534c);
    m.w32(u32(t + 0x5c), 0xbf5f78);
    m.w32(u32(t + 0x60), 0xbf5f68);
    m.w16(u32(t + 0x70), 0);
    m.w32(u32(t + 0x6c), 0xab53bc);
    m.w16(u32(t + 0x72), 0x76c);
    m.w32(u32(t + 0x68), 0);
    m.w8(u32(t + 0x64), 0xffffffff);
    m.w8(u32(t + 0x65), 0xffffffff);
    m.w16(u32(t + 0x70), 0);
    m.w16(u32(t + 0x72), 0x76c);
    m.w32(u32(t + 0x24), 0);
    m.w32(u32(t + 0x28), 0);
    m.w8(u32(t + 0x2f), 0);
    m.w8(u32(t + 0x74), 0);
    m.w32(u32(t + 0x3c), 0);
    m.w32(u32(t + 0x40), 0);
    m.w8(u32(t + 0x30), 0);
    m.w32(u32(t + 0x34), 0);
    m.w8(u32(t + 0x38), 0);
    m.w8(u32(t + 0x39), 0);
    m.w8(u32(t + 0x75), 0);
    m.w16(u32(t + 0x76), 0);
    m.w32(u32(t + 0x78), 0);
    m.w32(u32(t + 0x7c), 0);
    m.w8(u32(t + 0x80), 0);
    m.w32(u32(t + 0x84), 0);
    m.w32(u32(t + 0x88), 0);
    m.w8(u32(t + 0x2c), 0xffffffff);
    m.w8(u32(t + 0x2d), 0xffffffff);
    m.w8(u32(t + 0x2e), 0xffffffff);
    return t;
  });
  def(0x00627840, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let r;
    m.w32(u32(E - 0x10), t);
    at(R, u32(E - 0x1c), 0x0074b770, t);
    m.w8(u32(t + 0x20), 0);
    m.w32(u32(E - 0x4), 0);
    m.w32(t, 0xbf63bc);
    m.w32(u32(t + 0x4), 0xbf63ac);
    at(R, u32(E - 0x1c), 0x004191a0, u32(t + 0x48));
    m.w8(u32(E - 0x4), 0x1);
    m.w32(u32(t + 0x100), 0xab5410);
    m.w16(u32(t + 0x104), 0);
    at(R, u32(E - 0x1c), 0x004191a0, u32(t + 0x108));
    m.w32(u32(t + 0x24), 0);
    m.w32(u32(t + 0x28), 0);
    m.w32(u32(t + 0x2c), 0);
    m.w32(u32(t + 0x30), 0);
    m.w8(u32(t + 0x40), 0);
    m.w32(u32(t + 0x3c), 0);
    m.w8(u32(t + 0xf8), 0);
    m.w32(u32(t + 0xfc), 0);
    m.w16(u32(t + 0x104), 0);
    return t;
  });
  def(0x00627960, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let r;
    m.w32(u32(E - 0x10), t);
    at(R, u32(E - 0x1c), 0x0074b770, t);
    m.w8(u32(t + 0x20), 0);
    m.w32(t, 0xbf642c);
    m.w32(u32(t + 0x4), 0xbf6420);
    m.w32(u32(t + 0x40), 0xab5410);
    m.w16(u32(t + 0x44), 0);
    m.w32(u32(E - 0x4), 0);
    m.w32(u32(t + 0x50), 0xab5e9c);
    m.w32(u32(t + 0x58), 0);
    m.w32(u32(t + 0x5c), 0);
    m.w32(u32(t + 0x60), 0);
    at(R, u32(E - 0x1c), 0x004191a0, u32(t + 0x78));
    m.w32(u32(t + 0x24), 0);
    m.w32(u32(t + 0x28), 0);
    m.w32(u32(t + 0x2c), 0);
    m.w32(u32(t + 0x30), 0);
    m.w32(u32(t + 0x38), 0);
    m.w32(u32(t + 0x3c), 0);
    m.w16(u32(t + 0x44), 0);
    m.w8(u32(t + 0x48), 0);
    m.w32(u32(t + 0x4c), 0);
    m.w32(u32(t + 0x58), 0);
    m.w32(u32(t + 0x5c), 0);
    m.w32(u32(t + 0x60), 0);
    m.w32(u32(t + 0x68), 0);
    m.w8(u32(t + 0x6c), 0);
    m.w8(u32(t + 0x6d), 0);
    m.w32(u32(t + 0x70), 0);
    m.w32(u32(t + 0x74), 0);
    return t;
  });
  def(0x00627a90, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let r;
    m.w32(u32(E - 0x10), t);
    at(R, u32(E - 0x1c), 0x0074b770, t);
    m.w8(u32(t + 0x20), 0);
    m.w32(t, 0xbf649c);
    m.w32(u32(t + 0x4), 0xbf6490);
    m.w32(u32(t + 0x48), 0xab5410);
    m.w16(u32(t + 0x4c), 0);
    m.w32(u32(E - 0x4), 0);
    m.w32(u32(t + 0x64), 0xab6028);
    m.w32(u32(t + 0x68), 0);
    m.w8(u32(t + 0x6c), 0);
    m.w8(u32(E - 0x4), 0x1);
    at(R, u32(E - 0x1c), 0x004191a0, u32(t + 0x78));
    m.w32(u32(t + 0x138), 0);
    m.w32(u32(t + 0x13c), 0);
    m.w32(u32(t + 0x140), 0);
    m.w32(u32(t + 0x130), 0xab5e9c);
    m.w32(u32(t + 0x24), 0);
    m.w32(u32(t + 0x28), 0);
    m.w32(u32(t + 0x2c), 0);
    m.w32(u32(t + 0x30), 0);
    m.w32(u32(t + 0x34), 0);
    m.w32(u32(t + 0x38), 0);
    m.w32(u32(t + 0x3c), 0);
    m.w8(u32(t + 0x42), 0);
    m.w32(u32(t + 0x44), 0);
    m.w16(u32(t + 0x4c), 0);
    m.w32(u32(t + 0x50), 0);
    m.w32(u32(t + 0x58), 0);
    m.w32(u32(t + 0x5c), 0);
    m.w32(u32(t + 0x60), 0);
    m.w8(u32(t + 0x70), 0);
    m.w8(u32(t + 0x71), 0);
    m.w8(u32(t + 0x128), 0);
    m.w32(u32(t + 0x12c), 0);
    m.w32(u32(t + 0x138), 0);
    m.w32(u32(t + 0x13c), 0);
    m.w32(u32(t + 0x140), 0);
    m.w8(u32(t + 0x148), 0x63);
    return t;
  });
  def(0x00648a10, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let r;
    at(R, u32(E - 0x8), 0x0074b770, t);
    m.w32(t, 0xbf96b4);
    m.w32(u32(t + 0x4), 0xbf96a8);
    m.w32(u32(t + 0x2c), 0xab534c);
    m.w32(u32(t + 0x34), 0);
    m.w32(u32(t + 0x38), 0);
    m.w32(u32(t + 0x3c), 0);
    m.w32(u32(t + 0x28), 0xae0f88);
    m.w32(u32(t + 0x2c), 0xae0f78);
    m.w32(u32(t + 0x30), 0xffffffff);
    m.w32(u32(t + 0x44), 0xab534c);
    m.w32(u32(t + 0x4c), 0);
    m.w32(u32(t + 0x50), 0);
    m.w32(u32(t + 0x54), 0);
    m.w32(u32(t + 0x40), 0xae0f88);
    m.w32(u32(t + 0x44), 0xae0f78);
    m.w32(u32(t + 0x48), 0xffffffff);
    return t;
  });
  def(0x00648b00, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let r;
    at(R, u32(E - 0x8), 0x0074b770, t);
    m.w32(t, 0xbf9724);
    m.w32(u32(t + 0x4), 0xbf9718);
    m.w32(u32(t + 0x2c), 0xab534c);
    m.w32(u32(t + 0x34), 0);
    m.w32(u32(t + 0x38), 0);
    m.w32(u32(t + 0x3c), 0);
    m.w32(u32(t + 0x28), 0xae0f88);
    m.w32(u32(t + 0x2c), 0xae0f78);
    m.w32(u32(t + 0x30), 0xffffffff);
    m.w32(u32(t + 0x20), 0);
    m.w32(u32(t + 0x24), 0);
    return t;
  });
  def(0x00648de0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let r;
    at(R, u32(E - 0x8), 0x0074b770, t);
    m.w32(t, 0xbf9c5c);
    m.w32(u32(t + 0x4), 0xbf9c4c);
    m.w32(u32(t + 0x20), 0x0);
    return t;
  });
  def(0x00649e70, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let r;
    at(R, u32(E - 0x8), 0x0074b770, t);
    m.w32(t, 0xbfa97c);
    m.w32(u32(t + 0x4), 0xbfa96c);
    m.w32(u32(t + 0x24), 0xab534c);
    m.w32(u32(t + 0x2c), 0);
    m.w32(u32(t + 0x30), 0);
    m.w32(u32(t + 0x34), 0);
    m.w32(u32(t + 0x20), 0xae0f88);
    m.w32(u32(t + 0x24), 0xae0f78);
    m.w32(u32(t + 0x28), 0xffffffff);
    m.w16(u32(t + 0x4c), 0);
    m.w8(u32(t + 0x50), 0);
    m.w16(u32(t + 0x4e), 0x76c);
    m.w32(u32(t + 0x48), 0xadd61c);
    return t;
  });
  def(0x0064c330, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let r;
    at(R, u32(E - 0x8), 0x0074b770, t);
    m.w32(t, 0xbfb3ac);
    m.w32(u32(t + 0x4), 0xbfb39c);
    m.w16(u32(t + 0x3c), 0);
    m.w32(u32(t + 0x38), 0xab53bc);
    m.w16(u32(t + 0x3e), 0x76c);
    m.w32(u32(t + 0x48), 0);
    m.w8(u32(t + 0x4c), 0);
    m.w32(u32(t + 0x44), 0xab6028);
    m.w32(u32(t + 0x20), 0);
    m.w32(u32(t + 0x28), 0);
    m.w32(u32(t + 0x24), 0);
    return t;
  });
  def(0x0074adc0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    let r;
    r = at(R, u32(E - 0x10), 0x00974210, s, u32(t + 0x10));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x14), 0x0073bf10, NDB, u32(t + 0x4), s);
    if (!ok(r)) return 0;
    r = vat(R, u32(E - 0x10), u32(t + 0x8), 0x10, s);
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x00974210, s, u32(t + 0x14));
    return ok(r) ? 1 : 0;
  });
  def(0x00797a70, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    let r;
    at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x4));
    at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x5));
    at(R, u32(E - 0x14), 0x0073bf10, NDB, u32(t + 0x8), s);
    vat(R, u32(E - 0x10), u32(t + 0xc), 0x10, s);
    return 0x1;
  });

  def(0x00420fa0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let r;
    at(R, u32(E - 0x8), 0x0074b770, t);
    m.w32(u32(t + 0x20), 0);
    m.w32(u32(t + 0x24), 0);
    m.w32(u32(t + 0x28), 0);
    m.w32(t, 0xadb34c);
    m.w32(u32(t + 0x4), 0xadb33c);
    return t;
  });
  def(0x005570f0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    let r;
    at(R, u32(E - 0x10), 0x005765b0, t, s);
    r = at(R, u32(E - 0x14), 0x00741360, NDB, u32(t + 0x58), s);
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x5c));
    if (!ok(r)) return 0;
    r = vat(R, u32(E - 0x10), u32(t + 0x60), 0x10, s);
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x68));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741b0, s, u32(t + 0x6a));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x00782de0, u32(t + 0x6c), s);
    return ok(r) ? 1 : 0;
  });
  def(0x00557270, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    const v = () => m.u16(0x00d21de8);
    let r;
    at(R, u32(E - 0x10), 0x005765b0, t, s);
    r = at(R, u32(E - 0x14), 0x00741360, NDB, u32(t + 0x58), s);
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x60));
    if (!ok(r)) return 0;
    r = vat(R, u32(E - 0x10), u32(t + 0x64), 0x10, s);
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x00782de0, u32(t + 0x6c), s);
    if (!ok(r)) return 0;
    r = vat(R, u32(E - 0x10), u32(t + 0x74), 0x8, s);
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0xb0));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0xb1));
    if (!ok(r)) return 0;
    m.w16(u32(t + 0x62), 0xffff);
    m.w16(u32(t + 0xba), 0x76c);
    m.w16(u32(t + 0xb8), 0x0);
    m.w8(u32(t + 0xbc), 0x0);
    m.w32(u32(t + 0x5c), 0x0);
    if (v() >= 0x20) {
      at(R, u32(E - 0x1c), 0x0073bf10, NDB, u32(t + 0x5c), s);
    }
    if (v() >= 0x2e) {
      r = at(R, u32(E - 0x18), 0x009741b0, s, u32(t + 0x62));
      if (!ok(r)) return 0;
    }
    if (v() >= 0x2f) {
      r = vat(R, u32(E - 0x18), u32(t + 0xb4), 0x10, s);
      if (!ok(r)) return 0;
      r = at(R, u32(E - 0x18), 0x009741a0, s, u32(t + 0xbc));
      if (!ok(r)) return 0;
    }
    if (v() >= 0x36) {
      r = at(R, u32(E - 0x18), 0x0042f0b0, u32(t + 0xc0), s);
      if (!ok(r)) return 0;
    }
    return 0x1;
  });
  def(0x0055db90, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    const v = () => m.u16(0x00d21de8);
    let r;
    r = at(R, u32(E - 0x14), 0x00741360, NDB, u32(t + 0x20), s);
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x18), 0x0040fb70, NDB, u32(t + 0x24), s, m.u32(0xd54edc));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x18), 0x0042ef60, NDB, u32(t + 0x28), s, m.u32(0xd54ee8));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x2c));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x2d));
    if (!ok(r)) return 0;
    if (v() >= 0x45) {
      at(R, u32(E - 0x10), 0x009741b0, s, u32(t + 0x34));
      r = at(R, u32(E - 0x18), 0x00548860, NDB, u32(t + 0x38), s, m.u32(0xd54f20));
      if (!ok(r)) return 0;
    }
    return 0x1;
  });
  def(0x00561540, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    let r;
    r = at(R, u32(E - 0x18), 0x0040fb70, NDB, u32(t + 0x20), s, m.u32(0xd54edc));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x14), 0x00741360, NDB, u32(t + 0x24), s);
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x14), 0x00741360, NDB, u32(t + 0x28), s);
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x2c));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x2d));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x2e));
    return ok(r) ? 1 : 0;
  });
  def(0x0058c530, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    let r;
    r = at(R, u32(E - 0x14), 0x00741360, NDB, u32(t + 0x20), s);
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x18), 0x0040fb70, NDB, u32(t + 0x24), s, m.u32(0xd54edc));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x18), 0x0040fb70, NDB, u32(t + 0x28), s, m.u32(0xd54edc));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x00974210, s, u32(t + 0x2c));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x30));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x31));
    return ok(r) ? 1 : 0;
  });
  def(0x006219d0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let r;
    at(R, u32(E - 0x8), 0x0074b770, t);
    m.w32(t, 0xbf5f94);
    m.w32(u32(t + 0x4), 0xbf5f88);
    m.w16(u32(t + 0x34), 0);
    m.w32(u32(t + 0x30), 0xab5410);
    m.w32(u32(t + 0x28), 0);
    m.w32(u32(t + 0x20), 0);
    m.w32(u32(t + 0x24), 0);
    m.w32(u32(t + 0x38), 0);
    m.w8(u32(t + 0x2c), 0);
    m.w8(u32(t + 0x2d), 0x1);
    m.w16(u32(t + 0x34), 0);
    return t;
  });
  def(0x00627d20, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let r;
    at(R, u32(E - 0x8), 0x0074b770, t);
    m.w32(t, 0xbf657c);
    m.w32(u32(t + 0x4), 0xbf6570);
    m.w32(u32(t + 0x24), 0);
    m.w8(u32(t + 0x28), 0);
    m.w32(u32(t + 0x20), 0xab6028);
    m.w32(u32(t + 0x30), 0);
    m.w8(u32(t + 0x34), 0);
    m.w32(u32(t + 0x2c), 0xaf6e68);
    m.w32(u32(t + 0x3c), 0);
    m.w8(u32(t + 0x40), 0);
    m.w32(u32(t + 0x38), 0xab5fa4);
    m.w32(u32(t + 0x48), 0);
    m.w8(u32(t + 0x4c), 0);
    m.w32(u32(t + 0x44), 0xab6028);
    m.w32(u32(t + 0x50), 0);
    m.w32(u32(t + 0x54), 0);
    return t;
  });
  def(0x00649e10, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let r;
    at(R, u32(E - 0x8), 0x0074b770, t);
    m.w32(t, 0xbfa854);
    m.w32(u32(t + 0x4), 0xbfa848);
    return t;
  });
  def(0x0064a5e0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let r;
    at(R, u32(E - 0x8), 0x004b3380, t);
    m.w32(t, 0xbfad04);
    m.w32(u32(t + 0x4), 0xbfacf8);
    m.w16(u32(t + 0x64), 0);
    m.w32(u32(t + 0x60), 0xab53bc);
    m.w16(u32(t + 0x66), 0x76c);
    m.w32(u32(t + 0x6c), 0xffffffff);
    m.w32(u32(t + 0x58), 0);
    return t;
  });
  def(0x0064a680, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let r;
    at(R, u32(E - 0x8), 0x004b3380, t);
    m.w32(t, 0xbfad74);
    m.w32(u32(t + 0x4), 0xbfad68);
    m.w32(u32(t + 0x64), 0xab53bc);
    m.w16(u32(t + 0x68), 0);
    m.w16(u32(t + 0x6a), 0x76c);
    m.w32(u32(t + 0x6c), 0xffffffff);
    m.w32(u32(t + 0x74), 0xaf2e54);
    m.w16(u32(t + 0x7c), 0);
    m.w32(u32(t + 0x78), 0xab53bc);
    m.w16(u32(t + 0x7e), 0x76c);
    m.w32(u32(t + 0x88), 0xab534c);
    m.w32(u32(t + 0x90), 0);
    m.w32(u32(t + 0x94), 0);
    m.w32(u32(t + 0x98), 0);
    m.w32(u32(t + 0x84), 0xae0f88);
    m.w32(u32(t + 0x88), 0xae0f78);
    m.w32(u32(t + 0x8c), 0xffffffff);
    m.w32(u32(t + 0xa4), 0);
    m.w32(u32(t + 0xa0), 0);
    m.w32(u32(t + 0x80), 0xffffffff);
    m.w16(u32(t + 0xb8), 0);
    m.w32(u32(t + 0xb4), 0xab53bc);
    m.w16(u32(t + 0xba), 0x76c);
    m.w32(u32(t + 0xc8), 0);
    m.w32(u32(t + 0xcc), 0);
    m.w32(u32(t + 0xd0), 0);
    m.w32(u32(t + 0xc0), 0xab5e9c);
    m.w32(u32(t + 0x58), 0);
    return t;
  });

  def(0x0054f340, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    let r;
    r = at(R, u32(E - 0x14), 0x0073bf10, NDB, u32(t + 0x20), s);
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x14), 0x0073bbe0, NDB, u32(t + 0x24), s);
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x28));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x29));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x2a));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x2b));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x2c));
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x00774c10, u32(t + 0x30), s);
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x40));
    return ok(r) ? 1 : 0;
  });
  def(0x00574880, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    let r;
    r = at(R, u32(E - 0x14), 0x0073bf10, NDB, u32(t + 0x20), s);
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x14), 0x00741360, NDB, u32(t + 0x24), s);
    return ok(r) ? 1 : 0;
  });
  def(0x0058bf70, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    const v = () => m.u16(0x00d21de8);
    let r;
    r = at(R, u32(E - 0x14), 0x00741360, NDB, u32(t + 0x20), s);
    if (!ok(r)) return 0;
    r = at(R, u32(E - 0x18), 0x0040fb70, NDB, u32(t + 0x24), s, m.u32(0xd54edc));
    if (!ok(r)) return 0;
    r = vat(R, u32(E - 0x10), u32(t + 0x28), 0x10, s);
    if (!ok(r)) return 0;
    if (v() >= 0x29) {
      r = at(R, u32(E - 0x10), 0x009741a0, s, u32(t + 0x30));
      if (!ok(r)) return 0;
    }
    return 0x1;
  });
  def(0x00627f30, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let r;
    at(R, u32(E - 0x8), 0x0074b770, t);
    m.w32(t, 0xbf665c);
    m.w32(u32(t + 0x4), 0xbf6650);
    m.w32(u32(t + 0x2c), 0);
    m.w8(u32(t + 0x30), 0);
    m.w32(u32(t + 0x28), 0xbf5e5c);
    m.w32(u32(t + 0x3c), 0);
    m.w8(u32(t + 0x40), 0);
    m.w32(u32(t + 0x38), 0xab6028);
    m.w32(u32(t + 0x48), 0);
    m.w8(u32(t + 0x4c), 0);
    m.w32(u32(t + 0x44), 0xab6028);
    m.w32(u32(t + 0x24), 0);
    m.w32(u32(t + 0x20), 0);
    m.w8(u32(t + 0x34), 0);
    return t;
  });
  def(0x006492d0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let r;
    at(R, u32(E - 0x8), 0x0074b770, t);
    m.w32(t, 0xbfa5b4);
    m.w32(u32(t + 0x4), 0xbfa5a8);
    return t;
  });
  def(0x0064a420, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let r;
    at(R, u32(E - 0x8), 0x0074b770, t);
    m.w32(t, 0xbfabac);
    m.w32(u32(t + 0x4), 0xbfaba0);
    m.w16(u32(t + 0x2c), 0);
    m.w32(u32(t + 0x28), 0xab53bc);
    m.w16(u32(t + 0x2e), 0x76c);
    m.w32(u32(t + 0x20), 0);
    m.w32(u32(t + 0x24), 0);
    m.w8(u32(t + 0x30), 0x1);
    return t;
  });
  def(0x0064bc50, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let r;
    at(R, u32(E - 0x8), 0x0074b770, t);
    m.w32(t, 0xbfaf94);
    m.w32(u32(t + 0x4), 0xbfaf84);
    m.w32(u32(t + 0x28), 0);
    m.w8(u32(t + 0x2c), 0);
    m.w32(u32(t + 0x24), 0xaca3f8);
    m.w16(u32(t + 0x34), 0);
    m.w32(u32(t + 0x30), 0xab53bc);
    m.w16(u32(t + 0x36), 0x76c);
    return t;
  });
  def(0x0064bd30, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let r;
    at(R, u32(E - 0x8), 0x0074b770, t);
    m.w32(t, 0xbfb004);
    m.w32(u32(t + 0x4), 0xbfaff8);
    m.w32(u32(t + 0x28), 0);
    m.w8(u32(t + 0x2c), 0);
    m.w32(u32(t + 0x24), 0xbfa8bc);
    m.w32(u32(t + 0x20), 0);
    m.w16(u32(t + 0x30), 0);
    m.w8(u32(t + 0x39), 0);
    m.w32(u32(t + 0x3c), 0);
    m.w32(u32(t + 0x34), 0x3f800000);
    m.w8(u32(t + 0x38), 0xa);
    return t;
  });
  def(0x0064cdf0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let r;
    m.w32(u32(E - 0x10), t);
    at(R, u32(E - 0x18), 0x0074b770, t);
    m.w32(u32(E - 0x4), 0x0);
    m.w32(t, 0xbfb5f4);
    m.w32(u32(t + 0x4), 0xbfb5e8);
    at(R, u32(E - 0x18), 0x00434a50, u32(t + 0x30));
    return t;
  });

  // -- W1-Z4: the rest of the news reads on 2003-240 (hand-ported) ---------------------
  // 00552a10 (a news item's vf +0x5c; stream): the list +0x24 reset (vf
  // +0x18 (1, 1), entered at E-0x2c), a club +0x20 (0073bbe0, E-0x2c), a
  // byte count (local E-0x11, E-0x28); per entry (signed byte count, bl) a
  // club into E-0x10 (0073bf10, E-0x30) and an i32 into E-0xc (009742a0,
  // E-0x2c), the i32 copied to E-4, and (club, i32) appended (vf +4,
  // E-0x30). Then u16 +0x30, i32 +0x34, u8 +0x38 (E-0x2c); from news
  // version 0x1b u8 +0x39 and 005529a0 on +0x3c with the table 00d54eec
  // (E-0x34; its result not looked at). False at the first failure.
  def(0x00552a10, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, N = u32(E - 0x11), C = u32(E - 0x10), V = u32(E - 0xc);
    t = u32(t); s = u32(s);
    const L = u32(t + 0x24);
    vat(R, u32(E - 0x2c), L, 0x18, 1, 1);
    if (!ok(at(R, u32(E - 0x2c), 0x0073bbe0, NDB, u32(t + 0x20), s))) return 0;
    if (!ok(at(R, u32(E - 0x28), RD_U8, s, N))) return 0;
    if (i8(m.u8(N)) > 0) {
      let k = 0;
      do {
        if (!ok(at(R, u32(E - 0x30), 0x0073bf10, NDB, C, s))) return 0;
        if (!ok(at(R, u32(E - 0x2c), 0x009742a0, s, V))) return 0;
        m.w32(u32(E - 4), m.u32(V));
        vat(R, u32(E - 0x30), L, 4, m.u32(C), m.u32(u32(E - 4)));
        k = (k + 1) & 0xff;
      } while (i8(k) < i8(m.u8(N)));
    }
    const sp = u32(E - 0x2c);
    if (!ok(at(R, sp, RD_U16, s, u32(t + 0x30)))) return 0;
    if (!ok(at(R, sp, 0x009742a0, s, u32(t + 0x34)))) return 0;
    if (!ok(at(R, sp, RD_U8, s, u32(t + 0x38)))) return 0;
    if (m.u16(NEWS_VER) < 0x1b) return 1;
    if (!ok(at(R, sp, RD_U8, s, u32(t + 0x39)))) return 0;
    at(R, u32(E - 0x34), 0x005529a0, NDB, u32(t + 0x3c), s, m.u32(0x00d54eec));
    return 1;
  });
  // 005525e0 GROUP_DRAW_NEWS vf +0x5c (stream): a club +0x20 (0073bf10,
  // entered at E-0x18), the date +0x30 (vf +0x10, E-0x14), a club +0x38
  // (0073bbe0, E-0x18), 00468500 on +0x3c and +0x40 with the table
  // 00d54f28 (E-0x1c); the list +0x24 reset (vf +0x18 (1, 1), E-0x18), a
  // byte count read into the stream argument's own slot (E+4, E-0x14); per
  // entry (signed, bl) a club into E-4 (0073bf10, E-0x1c), appended (vf +4,
  // E-0x18). False at the first failure.
  def(0x005525e0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, N = u32(E + 4), C = u32(E - 4);
    t = u32(t); s = u32(s);
    if (!ok(at(R, u32(E - 0x18), 0x0073bf10, NDB, u32(t + 0x20), s))) return 0;
    if (!ok(vat(R, u32(E - 0x14), u32(t + 0x30), 0x10, s))) return 0;
    if (!ok(at(R, u32(E - 0x18), 0x0073bbe0, NDB, u32(t + 0x38), s))) return 0;
    if (!ok(at(R, u32(E - 0x1c), 0x00468500, NDB, u32(t + 0x3c), s, m.u32(0x00d54f28)))) return 0;
    if (!ok(at(R, u32(E - 0x1c), 0x00468500, NDB, u32(t + 0x40), s, m.u32(0x00d54f28)))) return 0;
    const L = u32(t + 0x24);
    vat(R, u32(E - 0x18), L, 0x18, 1, 1);
    if (!ok(at(R, u32(E - 0x14), RD_U8, s, N))) return 0;
    if (i8(m.u8(N)) > 0) {
      let k = 0;
      do {
        if (!ok(at(R, u32(E - 0x1c), 0x0073bf10, NDB, C, s))) return 0;
        vat(R, u32(E - 0x18), L, 4, m.u32(C));
        k = (k + 1) & 0xff;
      } while (i8(k) < i8(m.u8(N)));
    }
    return 1;
  });
  // 006211c0 (stream, version; a player-in-squad entry): locals E-0xa,
  // E-9 (bytes), E-8, E-4 cleared; a club +0 (0073bf10, entered at
  // E-0x20), a person +4 (00741360, E-0x20); a byte count into E-0xa
  // (E-0x1c), per entry (signed, bl) a person into E-8 (00741360, E-0x24)
  // appended to the list +8 (vf +4, E-0x20); a byte count into E-9
  // (E-0x20), per entry a club into E-4 (0073bf10, E-0x24) appended to the
  // list +0x14 (vf +4, E-0x20); from version 0x21 (the argument's low
  // word) u8 +0x20 (E-0x20), else u8 +0x20 = 0. False at the first failure.
  def(0x006211c0, 2, 'u8', (R, t, s, ver) => {
    const m = R.m, E = R.sp, N1 = u32(E - 0xa), N2 = u32(E - 9), P = u32(E - 8), C = u32(E - 4);
    t = u32(t); s = u32(s);
    m.w8(N1, 0); m.w8(N2, 0); m.w32(P, 0); m.w32(C, 0);
    if (!ok(at(R, u32(E - 0x20), 0x0073bf10, NDB, t, s))) return 0;
    if (!ok(at(R, u32(E - 0x20), 0x00741360, NDB, u32(t + 4), s))) return 0;
    if (!ok(at(R, u32(E - 0x1c), RD_U8, s, N1))) return 0;
    if (i8(m.u8(N1)) > 0) {
      let k = 0;
      do {
        if (!ok(at(R, u32(E - 0x24), 0x00741360, NDB, P, s))) return 0;
        vat(R, u32(E - 0x20), u32(t + 8), 4, m.u32(P));
        k = (k + 1) & 0xff;
      } while (i8(k) < i8(m.u8(N1)));
    }
    if (!ok(at(R, u32(E - 0x20), RD_U8, s, N2))) return 0;
    if (i8(m.u8(N2)) > 0) {
      let k = 0;
      do {
        if (!ok(at(R, u32(E - 0x24), 0x0073bf10, NDB, C, s))) return 0;
        vat(R, u32(E - 0x20), u32(t + 0x14), 4, m.u32(C));
        k = (k + 1) & 0xff;
      } while (i8(k) < i8(m.u8(N2)));
    }
    if ((ver & 0xffff) < 0x21) { m.w8(u32(t + 0x20), 0); return 1; }
    return ok(at(R, u32(E - 0x20), RD_U8, s, u32(t + 0x20))) ? 1 : 0;
  });
  // 005761d0 PLAYER_IN_NATIONAL_SQUAD_NEWS vf +0x5c (stream): this kept at
  // E-4, bytes E-9 / E-0xa cleared; the list +0x28 reset (vf +0x18 (1, 1),
  // entered at E-0x28), a club +0x24 (0073bf10, E-0x28), a club +0x20
  // (0073bbe0, E-0x28), a byte count into E-9 (E-0x24). Per entry (the
  // counter a byte in the stream argument's slot E+4): a 0x24-byte entry
  // from operator new (cdecl, entered at E-0x24; newAt) set up in place (+8
  // vftable 00ab6028, +0xc = 0, u8 +0x10 = 0, +0x14 vftable 00aca3f8, +0x18
  // = 0, u8 +0x1c = 0, +0, +4 = 0, u8 +0x20 = 0), read by 006211c0 with the
  // news version (E-0x28; called on 0 too, its result not looked at), and
  // appended (vf +4, E-0x24). Then u8 +0x34 (E-0x24); below news version
  // 0x14 true. Else two lists, +0x38 and +0x44: a byte count into E-0xa
  // (E-0x24), the list reset (vf +0x18 (1, 1), E-0x28), per entry a person
  // (00741360, E-0x28; result not looked at) into a cleared local (E-8 for
  // +0x38, E-4 for +0x44) appended (vf +4, E-0x24). False at the first
  // failed read.
  def(0x005761d0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, N = u32(E - 9), N2 = u32(E - 0xa), K = u32(E + 4);
    const s24 = u32(E - 0x24), s28 = u32(E - 0x28);
    t = u32(t); s = u32(s);
    const L = u32(t + 0x28);
    m.w32(u32(E - 4), t);
    m.w8(N, 0); m.w8(N2, 0);
    vat(R, s28, L, 0x18, 1, 1);
    if (!ok(at(R, s28, 0x0073bf10, NDB, u32(t + 0x24), s))) return 0;
    if (!ok(at(R, s28, 0x0073bbe0, NDB, u32(t + 0x20), s))) return 0;
    if (!ok(at(R, s24, RD_U8, s, N))) return 0;
    m.w8(K, 0);
    if (i8(m.u8(N)) > 0) {
      let esi = t;
      do {
        const o = newAt(R, s24, 0x24, { esi, edi: s });
        esi = o;
        if (o) {
          m.w32(u32(o + 8), 0x00ab6028); m.w32(u32(o + 0xc), 0); m.w8(u32(o + 0x10), 0);
          m.w32(u32(o + 0x14), 0x00aca3f8); m.w32(u32(o + 0x18), 0); m.w8(u32(o + 0x1c), 0);
          m.w32(o, 0); m.w32(u32(o + 4), 0); m.w8(u32(o + 0x20), 0);
        }
        at(R, s28, 0x006211c0, o, s, m.u16(NEWS_VER));
        vat(R, s24, L, 4, o);
        m.w8(K, (m.u8(K) + 1) & 0xff);
      } while (i8(m.u8(K)) < i8(m.u8(N)));
    }
    if (!ok(at(R, s24, RD_U8, s, u32(t + 0x34)))) return 0;
    if (m.u16(NEWS_VER) < 0x14) return 1;
    for (const [off, loc] of [[0x38, u32(E - 8)], [0x44, u32(E - 4)]]) {
      if (!ok(at(R, s24, RD_U8, s, N2))) return 0;
      const L2 = u32(t + off);
      vat(R, s28, L2, 0x18, 1, 1);
      m.w8(K, 0);
      if (i8(m.u8(N2)) > 0) {
        do {
          m.w32(loc, 0);
          at(R, s28, 0x00741360, NDB, loc, s);
          vat(R, s24, L2, 4, m.u32(loc));
          m.w8(K, (m.u8(K) + 1) & 0xff);
        } while (i8(m.u8(K)) < i8(m.u8(N2)));
      }
    }
    return 1;
  });
  // 00774c10 (stream; a SQUAD_SELECTION_RULE list): a stream-array view
  // built on the stack (E-0x14: vftable 00afbdf8, E-0x10: this; the frame's
  // state E-4 = 0), the list reset (vf +0x18 (1, 1), entered at E-0x28),
  // the view's vf +8 (stream; E-0x24): false when it fails; else u8 +0xc
  // (E-0x24), true when read. SEH frame not written.
  def(0x00774c10, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, VIEW = u32(E - 0x14);
    t = u32(t); s = u32(s);
    m.w32(VIEW, 0x00afbdf8);
    m.w32(u32(E - 0x10), t);
    m.w32(u32(E - 4), 0);
    vat(R, u32(E - 0x28), t, 0x18, 1, 1);
    if (!ok(vat(R, u32(E - 0x24), VIEW, 8, s))) return 0;
    return ok(at(R, u32(E - 0x24), RD_U8, s, u32(t + 0xc))) ? 1 : 0;
  });
  // 005240e0 (stream; the view's vf +8): the view kept at E-4, a byte count
  // into E-5 (entered at E-0x14); per entry (the counter a byte in the
  // stream argument's slot E+4) an 8-byte rule from operator new (entered
  // at E-0x20, newAt; 0 gives false), u8 +0, u8 +1 cleared and read, +4 cleared
  // and read as u32 (E-0x20), and appended to the view's list (vf +4 on
  // *(view + 4), E-0x20). False at the first failure (the rule not freed).
  def(0x005240e0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, N = u32(E - 5), K = u32(E + 4);
    t = u32(t); s = u32(s);
    m.w32(u32(E - 4), t);
    if (!ok(at(R, u32(E - 0x14), RD_U8, s, N))) return 0;
    m.w8(K, 0);
    if (i8(m.u8(N)) > 0) {
      let regs = { esi: m.u32(u32(t + 4)), edi: s };
      do {
        const o = newAt(R, u32(E - 0x20), 8, regs);
        regs = { esi: o, edi: u32(o + 1) };
        if (!o) return 0;
        m.w8(o, 0); m.w8(u32(o + 1), 0); m.w32(u32(o + 4), 0);
        if (!ok(at(R, u32(E - 0x20), RD_U8, s, o))) return 0;
        if (!ok(at(R, u32(E - 0x20), RD_U8, s, u32(o + 1)))) return 0;
        if (!ok(at(R, u32(E - 0x20), RD_U32, s, u32(o + 4)))) return 0;
        vat(R, u32(E - 0x20), m.u32(u32(m.u32(u32(E - 4)) + 4)), 4, o);
        m.w8(K, (m.u8(K) + 1) & 0xff);
      } while (i8(m.u8(K)) < i8(m.u8(N)));
    }
    return 1;
  });
  // 00476670 (n, fill): an 8-byte step array's data (+4) resized to n
  // (signed byte) entries (00a3ff4c, entered at E-0x1c; while it gives 0
  // for a nonzero size, 00973fe0 on 00eecc70 at E-0x14 and again); with
  // fill set, the entries from the count (signed byte +8) up to n cleared.
  def(0x00476670, 2, null, (R, t, n, fill) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const ebx = i8(n);
    const old = m.u32(u32(t + 4)), size = u32(ebx * 8);
    let p = u32(at(R, u32(E - 0x1c), 0x00a3ff4c, null, old, size));
    while (!p && size) {
      at(R, u32(E - 0x14), 0x00973fe0, REALLOC_HEAP);
      p = u32(at(R, u32(E - 0x1c), 0x00a3ff4c, null, old, size));
    }
    m.w32(u32(t + 4), p);
    if ((fill & 0xff) === 0) return;
    const c = i8(m.u8(u32(t + 8)));
    for (let i = 0; i < 2 * (ebx - c); i++) m.w32(u32(p + c * 8 + 4 * i), 0);
  });
  // 0064aed0 (a, b; the 8-byte step array's vf +4; not a function in the
  // Ghidra export, so not in the call lists): 00476670 (count + 1 as a
  // byte, 0; entered at E-0x10), (a, b) stored at the old count (signed
  // byte), the count (u8 +8) raised. Returns the new count (zero-extended)
  // - 1.
  def(0x0064aed0, 2, 'u32', (R, t, a, b) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    at(R, u32(E - 0x10), 0x00476670, t, (m.u8(u32(t + 8)) + 1) & 0xff, 0);
    const c = i8(m.u8(u32(t + 8))), d = m.u32(u32(t + 4));
    m.w32(u32(d + c * 8), u32(a)); m.w32(u32(d + c * 8 + 4), u32(b));
    const n = (m.u8(u32(t + 8)) + 1) & 0xff;
    m.w8(u32(t + 8), n);
    return u32(n - 1);
  });

  // -- REGENERATION_MANAGER::load (0066d250) ----------------------------------------
  // 0066b520 / 0066c950 / 0066b480 / 00667ac0: pointer-array destructors
  // (vftables 00bfcda4, 00bfceac, 00bfcdec, 00bfcd1c), bases 00667ac0,
  // 0066b480, 006679c0, 006679c0.
  def(0x0066b520, 0, null, (R, t) => ptrArrayDtor(R, t, 0x00bfcda4, 0x00667ac0));
  def(0x0066c950, 0, null, (R, t) => ptrArrayDtor(R, t, 0x00bfceac, 0x0066b480));
  def(0x0066b480, 0, null, (R, t) => ptrArrayDtor(R, t, 0x00bfcdec, 0x006679c0));
  def(0x00667ac0, 0, null, (R, t) => ptrArrayDtor(R, t, 0x00bfcd1c, 0x006679c0));
  // 006679c0: the base of those: as above with vftable 00bfcc28, then the
  // vftable 00bfcae4, the data freed again if any (entered at E-0x20) and
  // the count cleared (the capacity is left).
  def(0x006679c0, 0, null, (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(t, 0x00bfcc28);
    if (m.u32(u32(t + 4)) !== 0) {
      for (let i = 0; i < (m.i32(u32(t + 8))); i++) {
        vat(R, u32(E - 0x28), t, 0x28, u32(m.u32(u32(t + 4)) + 4 * i));
        m.w32(u32(m.u32(u32(t + 4)) + 4 * i), 0);
      }
      const d = m.u32(u32(t + 4));
      if (d !== 0) { at(R, u32(E - 0x20), FREE_DATA, null, d); m.w32(u32(t + 4), 0); }
    }
    m.w32(u32(t + 8), 0);
    m.w32(t, 0x00bfcae4);
    const d = m.u32(u32(t + 4));
    if (d !== 0) { at(R, u32(E - 0x20), FREE_DATA, null, d); m.w32(u32(t + 4), 0); }
    m.w32(u32(t + 8), 0);
    return null;
  });
  // 0065e630: the first 0x3dc bytes cleared. eax 0.
  def(0x0065e630, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    for (let k = 0; k < 0x3dc; k += 4) m.w32(u32(t + k), 0);
    return 0;
  });
  // 0066cbd0 (constructor of the load's local work object): two empty
  // pointer arrays at +0x3e4 (vftable 00bfceac) and +0x3f4 (00bfcda4),
  // the rest cleared (0065e630, entered at E-0xc), +0x3dc / +0x3e0 = 0.
  // Returns this.
  def(0x0066cbd0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    for (const k of [0x3e8, 0x3ec, 0x3f0]) m.w32(u32(t + k), 0);
    m.w32(u32(t + 0x3e4), 0x00bfceac);
    for (const k of [0x3f8, 0x3fc, 0x400]) m.w32(u32(t + k), 0);
    m.w32(u32(t + 0x3f4), 0x00bfcda4);
    at(R, u32(E - 0xc), 0x0065e630, t);
    m.w32(u32(t + 0x3dc), 0); m.w32(u32(t + 0x3e0), 0);
    return t;
  });
  // 0065ed40 (0x20-byte record constructor): dates at +8 and +0x10 (base
  // vftable, 0, 1900), +0 = +4 = -1, the dates set (009773e0, entered at
  // E-0x30) to (1, 0, 0, 0) and (1, 1, 1, 0), u8 +0x18 = 0, +0x1c = -1.
  // Returns this.
  def(0x0065ed40, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    for (const k of [8, 0x10]) {
      m.w32(u32(t + k), VT_DATE0); m.w16(u32(t + k + 6), 0x76c); m.w16(u32(t + k + 4), 0);
    }
    m.w32(t, 0xffffffff); m.w32(u32(t + 4), 0xffffffff);
    at(R, u32(E - 0x30), DATE_INIT, u32(t + 8), 1, 0, 0, 0);
    at(R, u32(E - 0x30), DATE_INIT, u32(t + 0x10), 1, 1, 1, 0);
    m.w8(u32(t + 0x18), 0);
    m.w32(u32(t + 0x1c), 0xffffffff);
    return t;
  });
  // 0065e380 (stream, version): read of that record: u32 +0, u32 +4, the
  // dates +8 and +0x10 (vf +0x10), u8 +0x18, and u32 +0x1c from version 4
  // (before it +0x1c = -1). Stops at the first failure: false.
  def(0x0065e380, 2, 'u8', (R, t, s, ver) => {
    const m = R.m, E = R.sp, sp = u32(E - 0x10);
    t = u32(t); s = u32(s);
    if (!(at(R, sp, RD_U32, s, t) & 0xff)) return 0;
    if (!(at(R, sp, RD_U32, s, u32(t + 4)) & 0xff)) return 0;
    if (!(vat(R, sp, u32(t + 8), 0x10, s) & 0xff)) return 0;
    if (!(vat(R, sp, u32(t + 0x10), 0x10, s) & 0xff)) return 0;
    if (!(at(R, sp, RD_U8, s, u32(t + 0x18)) & 0xff)) return 0;
    if ((ver & 0xffff) < 4) { m.w32(u32(t + 0x1c), 0xffffffff); return 1; }
    return (at(R, sp, RD_U32, s, u32(t + 0x1c)) & 0xff) ? 1 : 0;
  });
  // W1-Z2 (not reached on 222: no 0x24-byte records there).
  // 0065e490 (stream, version): read of the 0x24-byte record: u32 +0, +4,
  // +8, +0xc, u8 +0x10, the date +0x14 (vf +0x10) (entered at E-0x10);
  // then (after push ebx, entered at E-0x18) u16 +0x1c from version 2
  // (before it 0x78), u32 +0x20 from version 4 (before it -1). False at
  // the first failure.
  def(0x0065e490, 2, 'u8', (R, t, s, ver) => {
    const m = R.m, E = R.sp, sp = u32(E - 0x10), sp2 = u32(E - 0x18);
    t = u32(t); s = u32(s); ver &= 0xffff;
    for (const k of [0, 4, 8, 0xc]) if (!(at(R, sp, RD_U32, s, u32(t + k)) & 0xff)) return 0;
    if (!(at(R, sp, RD_U8, s, u32(t + 0x10)) & 0xff)) return 0;
    if (!(vat(R, sp, u32(t + 0x14), 0x10, s) & 0xff)) return 0;
    if (ver < 2) m.w16(u32(t + 0x1c), 0x78);
    else if (!(at(R, sp2, RD_U16, s, u32(t + 0x1c)) & 0xff)) return 0;
    if (ver < 4) { m.w32(u32(t + 0x20), 0xffffffff); return 1; }
    return (at(R, sp2, RD_U32, s, u32(t + 0x20)) & 0xff) ? 1 : 0;
  });
  // 0065e2c0 RETIREMENT_CONSIDERATION vf +8 (stream): u32 +4, the date +8
  // (vf +0x10), u8 +0x10. False at the first failure.
  def(0x0065e2c0, 1, 'u8', (R, t, s) => {
    const E = R.sp, sp = u32(E - 0x10);
    t = u32(t); s = u32(s);
    if (!(at(R, sp, RD_U32, s, u32(t + 4)) & 0xff)) return 0;
    if (!(vat(R, sp, u32(t + 8), 0x10, s) & 0xff)) return 0;
    return (at(R, sp, RD_U8, s, u32(t + 0x10)) & 0xff) ? 1 : 0;
  });
  // 0065e120 (stream): a u16 read into its own frame (E-4, first set to
  // 1; not used), then a byte count read into the stream argument's own
  // slot (E+4, its low byte first set to 2), then per row i (signed bytes)
  // twelve u32 at +4i + 8k (k = 0..11). Calls entered at E-0x14 (the
  // first two) and E-0x1c. False at the first failure.
  def(0x0065e120, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    m.w32(u32(E - 4), 1);
    if (!(at(R, u32(E - 0x14), RD_U16, s, u32(E - 4)) & 0xff)) return 0;
    m.w8(u32(E + 4), 2);
    if (!(at(R, u32(E - 0x14), RD_U8, s, u32(E + 4)) & 0xff)) return 0;
    for (let b = 0; i8(b) < i8(m.u8(u32(E + 4))); b = (b + 1) & 0xff) {
      const row = u32(t + 4 * i8(b));
      for (let k = 0; k < 12; k++) if (!(at(R, u32(E - 0x1c), RD_U32, s, u32(row + 8 * k)) & 0xff)) return 0;
    }
    return 1;
  });
  // 00667dc0 (u16 array append, vf +4 of the arrays with vftable
  // T_STEP_ARRAY_FF_00): when the count (i16 +8) reaches the capacity (u16
  // +0xc) the capacity grows by one and the data (+4) is reallocated
  // (00401050 on 00eecc70, entered at E-0x10); the low word of the
  // argument is stored, the count incremented. Returns the new index.
  def(0x00667dc0, 1, 'u32', (R, t, v) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const cap = m.u16(u32(t + 0xc));
    if (m.u16(u32(t + 8)) === cap) {
      const nc = (cap + 1) & 0xffff;
      m.w16(u32(t + 0xc), nc);
      m.w32(u32(t + 4), u32(at(R, u32(E - 0x10), REALLOC, REALLOC_HEAP, m.u32(u32(t + 4)), u32(i16(nc) * 2))));
    }
    const n = i16(m.u16(u32(t + 8)));
    m.w16(u32(u32(m.u32(u32(t + 4))) + 2 * n), v & 0xffff);
    m.w16(u32(t + 8), (n + 1) & 0xffff);
    return u32(i16((n + 1) & 0xffff) - 1);
  });
  // 004359e0: u8 +0x110.
  def(0x004359e0, 0, 'u8', (R, t) => R.m.u8(u32(t + 0x110)));

  // 0066d250 REGENERATION_MANAGER::load (folder): S = E-0x8a8; the stream
  // at S+0x20 (version u16 at S+0x44a), the count local S+0x10 (dword, 0
  // first), the u32 local S+0x14 (-1 first), the u16 local S+0x1c (only
  // its low word is read; the high word is what the stack held), the work
  // object at S+0x45c (0066cbd0; its arrays at S+0x840, S+0x850) and the
  // name at S+0x860. After the reset (0065e820) and the open of
  // "regeneration_manager": u16-counted lists:
  //   0x14-byte RETIREMENT_CONSIDERATIONs (vftable 00bfcb2c, a date at
  //   +8), read by their vf +8, appended to +0x3c, then to +0x4c;
  //   0x20-byte records (0065ed40 / 0065e380 with the version), to +0xc,
  //   then to +0x1c;
  //   0x24-byte records (built here, 0065e490 with the version), to +0x2c;
  //   u32 values to +0x5c, then +0x6c;
  // a u16 into +0x8c; a u16-counted list of u16 values (read into S+0x1c,
  // the whole dword passed) to +0x7c; from version 3 0065e120 on +0x90
  // and +0xf0 (else 0065ee50 on both); the stream closed; u8 +8 =
  // 004359e0 of the registry entry of byte 00d0d309; the work object's
  // arrays destroyed and the stream closed again. True.
  // A failed read takes one of several exits (all false): which objects
  // are destroyed (0066cf30, or its two array destructors) and whether
  // the stream is destroyed (00401170) or only closed follow the
  // original's code exactly.
  def(0x0066d250, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x8a8);
    t = u32(t); folder = u32(folder);
    const FS = u32(S + 0x20), CNT = u32(S + 0x10), V32 = u32(S + 0x14), V16 = u32(S + 0x1c);
    const OBJ = u32(S + 0x45c), NAME = u32(S + 0x860);
    const sp4 = u32(S - 4), sp8 = u32(S - 8), spc = u32(S - 0xc);
    at(R, sp4, FS_CTOR, FS);
    m.w32(CNT, 0);
    m.w32(V32, 0xffffffff);
    at(R, sp4, 0x0065e820, t);
    if (!openMember(R, S, FS, NAME, folder, 0x00bfcb74)) {
      at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00bfcf8c, 0);
      closeAgain(R, sp4, FS);
      return 0;
    }
    at(R, sp4, 0x0066cbd0, OBJ);
    const ver = () => m.u16(u32(S + 0x44a));
    if (ver() < 3) at(R, sp8, 0x0065e550, OBJ, FS);
    // the exits
    const objDtorDestroy = () => { at(R, sp4, 0x0066cf30, OBJ); at(R, sp4, FS_DTOR, FS); return 0; };
    const objDtorClose = () => { at(R, sp4, 0x0066cf30, OBJ); closeAgain(R, sp4, FS); return 0; };
    const arraysClose = () => {
      at(R, sp4, 0x0066b520, u32(S + 0x850));
      at(R, sp4, 0x0066c950, u32(S + 0x840));
      closeAgain(R, sp4, FS);
      return 0;
    };
    const count = () => at(R, sp8, RD_U16, FS, CNT) & 0xff;
    const n = () => i16(m.u16(CNT));
    let esi = 0xffffffff;
    // RETIREMENT_CONSIDERATION lists
    const retirements = (k, fail) => {
      for (let i = 0; i < n(); i = i16(i + 1)) {
        const o = newAt(R, sp8, 0x14, { esi, edi: t });
        esi = o;
        if (!o) continue;
        m.w32(o, 0x00bfcb2c);
        m.w32(u32(o + 8), VT_DATE0);
        m.w16(u32(o + 0xe), 0x76c);
        m.w16(u32(o + 0xc), 0);
        if (!(vat(R, sp8, o, 8, FS) & 0xff)) {
          vat(R, sp8, o, 0, 1);
          return fail();
        }
        vat(R, sp8, u32(t + k), 4, o);
      }
      return null;
    };
    if (!count()) return objDtorDestroy();
    if (retirements(0x3c, objDtorDestroy) !== null) return 0;
    if (!count()) return objDtorClose();
    if (retirements(0x4c, objDtorClose) !== null) return 0;
    // 0x20-byte records
    const records = k => {
      for (let i = 0; i < n(); i = i16(i + 1)) {
        const p = newAt(R, sp8, 0x20, { esi, edi: t });
        m.w32(u32(S + 0x18), p);
        const q = p ? u32(at(R, sp4, 0x0065ed40, p)) : 0;
        esi = q;
        if (!q) continue;
        if (!(at(R, spc, 0x0065e380, q, FS, m.u32(u32(S + 0x44a))) & 0xff)) return arraysClose();
        vat(R, sp8, u32(t + k), 4, q);
      }
      return null;
    };
    if (!count()) return arraysClose();
    if (records(0xc) !== null) return 0;
    if (!count()) return arraysClose();
    if (records(0x1c) !== null) return 0;
    // 0x24-byte records
    if (!count()) return arraysClose();
    for (let i = 0; i < n(); i = i16(i + 1)) {
      const p = newAt(R, sp8, 0x24, { esi, edi: t });
      esi = p;
      if (!p) continue;
      m.w32(u32(p + 0x14), VT_DATE0);
      m.w16(u32(p + 0x1a), 0x76c);
      m.w16(u32(p + 0x18), 0);
      for (const k of [0, 4, 8, 0xc, 0x20]) m.w32(u32(p + k), 0xffffffff);
      m.w8(u32(p + 0x10), 0);
      m.w16(u32(p + 0x1c), 0);
      if (!(at(R, spc, 0x0065e490, p, FS, m.u32(u32(S + 0x44a))) & 0xff)) return arraysClose();
      vat(R, sp8, u32(t + 0x2c), 4, p);
    }
    // u32 values
    for (const k of [0x5c, 0x6c]) {
      if (!count()) return arraysClose();
      for (let i = 0; i < n(); i = i16(i + 1)) {
        if (!(at(R, sp8, RD_U32, FS, V32) & 0xff)) return arraysClose();
        vat(R, sp8, u32(t + k), 4, m.u32(V32));
      }
    }
    if (!(at(R, sp8, RD_U16, FS, u32(t + 0x8c)) & 0xff)) return arraysClose();
    if (!count()) return arraysClose();
    for (let i = 0; i < n(); i = i16(i + 1)) {
      if (!(at(R, sp8, RD_U16, FS, V16) & 0xff)) return arraysClose();
      vat(R, sp8, u32(t + 0x7c), 4, m.u32(V16));
    }
    if (ver() >= 3) {
      at(R, sp8, 0x0065e120, u32(t + 0x90), FS);
      at(R, sp8, 0x0065e120, u32(t + 0xf0), FS);
    } else {
      at(R, sp4, 0x0065ee50, u32(t + 0x90));
      at(R, sp4, 0x0065ee50, u32(t + 0xf0));
    }
    at(R, sp4, FS_CLOSE, FS);
    const g = at(R, sp8, REGISTRY, null, m.u8(0x00d0d309));
    m.w8(u32(t + 8), at(R, sp4, 0x004359e0, u32(g)) & 0xff);
    at(R, sp4, 0x0066b520, u32(S + 0x850));
    at(R, sp4, 0x0066c950, u32(S + 0x840));
    closeAgain(R, sp4, FS);
    return 1;
  });

  // 0078b9c0 (kind, first word; 0x208-byte scouting assignment
  // constructor; S = E-0x18, callees entered at S-4): 00789bb0 on +4,
  // 0078b960 on +0x4c, 005cc8d0 on +0x68, six dates +0xd4 .. +0xfc (base
  // vftable, 0, 1900), 004d1a80 on +0x108, then the fixed fields: u8 +0x1ea
  // = 0, +0x1ec = 0, +0x1e0 = 0x81, +0x1e4 = 0x100, u8 +0x1e8 / +0x1e9 =
  // 0xff, u8 +0x1f0 = 1, an empty list at +0x1f4 (vftable 00afc364), u8
  // +0x48 = 1, u8 +5 = kind, +0x30 .. +0x3c = 0, u8 +0x40 .. +0x42 = 0,
  // +0x44 = 0, +0 = the first word. Returns this.
  def(0x0078b9c0, 2, 'u32', (R, t, kind, w) => {
    const m = R.m, E = R.sp, sp = u32(E - 0x1c);
    t = u32(t);
    at(R, sp, 0x00789bb0, u32(t + 4));
    at(R, sp, 0x0078b960, u32(t + 0x4c));
    at(R, sp, 0x005cc8d0, u32(t + 0x68));
    for (let k = 0xd4; k <= 0xfc; k += 8) {
      m.w32(u32(t + k), VT_DATE0); m.w16(u32(t + k + 6), 0x76c); m.w16(u32(t + k + 4), 0);
    }
    at(R, sp, 0x004d1a80, u32(t + 0x108));
    m.w8(u32(t + 0x1ea), 0);
    m.w32(u32(t + 0x1ec), 0);
    m.w32(u32(t + 0x1e0), 0x81);
    m.w32(u32(t + 0x1e4), 0x100);
    m.w8(u32(t + 0x1e8), 0xff); m.w8(u32(t + 0x1e9), 0xff);
    m.w8(u32(t + 0x1f0), 1);
    m.w32(u32(t + 0x1f8), 0); m.w32(u32(t + 0x1fc), 0); m.w32(u32(t + 0x200), 0);
    m.w32(u32(t + 0x1f4), 0x00afc364);
    m.w8(u32(t + 0x48), 1);
    m.w8(u32(t + 5), kind & 0xff);
    for (const k of [0x30, 0x34, 0x38, 0x3c]) m.w32(u32(t + k), 0);
    m.w8(u32(t + 0x40), 0); m.w8(u32(t + 0x41), 0); m.w8(u32(t + 0x42), 0);
    m.w32(u32(t + 0x44), 0);
    m.w32(t, u32(w));
    return t;
  });
  // 0078bb20 (stream): read of that assignment (S = E-0x1c): a u16 into
  // 00d22f58; a person reference (00741360) into the stream argument's own
  // slot E+4, +0 = that person's 00722090 (0 for none); 00789b40 on +4;
  // references +0x30 (00419130 with 00d54ef4), +0x34 (0073bf10), +0x38
  // (004e2ad0 with 00d54f18), +0x3c (0073bbe0); u8 +0x40 .. +0x42; again a
  // person into E+4, +0x44 = its 007220b0; u8 +0x48; 00787710 on +0x4c;
  // +0x68 vf +8; the six dates (vf +0x10); u32 +0x104; 00786f60 on +0x108;
  // 00789e00 on +0x1e0. Unless u8 +5 is 1 or 2: a u32 count (local S+8),
  // 00789fc0 (count) on the list +0x1f4, and that many 0x60-byte objects
  // (007925b0, read by 00791750) appended to it (vf +4); an object whose
  // read fails has its dates' vftables reset and is freed (009740b0).
  // Then u16 00d22f58 = 1. False at the first failure.
  def(0x0078bb20, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c);
    t = u32(t); s = u32(s);
    const s4 = u32(S - 4), s8 = u32(S - 8), sc = u32(S - 0xc), s10 = u32(S - 0x10);
    const REF = u32(S + 0x20), DB = 0x00d54ec8;
    const ok = v => (v & 0xff) !== 0;
    if (!ok(at(R, s8, RD_U16, s, 0x00d22f58))) return 0;
    if (!ok(at(R, sc, 0x00741360, DB, REF, s))) return 0;
    let p = m.u32(REF);
    m.w32(t, p ? u32(at(R, s4, 0x00722090, p)) : 0);
    if (!ok(at(R, s8, 0x00789b40, u32(t + 4), s))) return 0;
    if (!ok(at(R, s10, 0x00419130, DB, u32(t + 0x30), s, m.u32(0x00d54ef4)))) return 0;
    if (!ok(at(R, sc, 0x0073bf10, DB, u32(t + 0x34), s))) return 0;
    if (!ok(at(R, s10, 0x004e2ad0, DB, u32(t + 0x38), s, m.u32(0x00d54f18)))) return 0;
    if (!ok(at(R, sc, 0x0073bbe0, DB, u32(t + 0x3c), s))) return 0;
    for (const k of [0x40, 0x41, 0x42]) if (!ok(at(R, s8, RD_U8, s, u32(t + k)))) return 0;
    if (!ok(at(R, sc, 0x00741360, DB, REF, s))) return 0;
    p = m.u32(REF);
    m.w32(u32(t + 0x44), p ? u32(at(R, s4, 0x007220b0, p)) : 0);
    if (!ok(at(R, s8, RD_U8, s, u32(t + 0x48)))) return 0;
    if (!ok(at(R, s8, 0x00787710, u32(t + 0x4c), s))) return 0;
    if (!ok(vat(R, s8, u32(t + 0x68), 8, s))) return 0;
    for (let k = 0xd4; k <= 0xfc; k += 8) if (!ok(vat(R, s8, u32(t + k), 0x10, s))) return 0;
    if (!ok(at(R, s8, RD_U32, s, u32(t + 0x104)))) return 0;
    if (!ok(at(R, s8, 0x00786f60, u32(t + 0x108), s))) return 0;
    if (!ok(at(R, s8, 0x00789e00, u32(t + 0x1e0), s))) return 0;
    const kind = m.u8(u32(t + 5));
    if (kind !== 1 && kind !== 2) {
      const S2 = u32(S - 8), N = u32(S + 8), L = u32(t + 0x1f4);
      if (!ok(at(R, u32(S2 - 8), RD_U32, s, N))) return 0;
      at(R, u32(S2 - 8), 0x00789fc0, L, m.u32(N));
      for (let i = 0; i < m.i32(N); i++) {
        const q = newAt(R, u32(S2 - 8), 0x60);
        m.w32(u32(S + 0xc), q);
        const o = q ? u32(at(R, u32(S2 - 4), 0x007925b0, q)) : 0;
        if (!o) return 0;
        if (!ok(at(R, u32(S2 - 8), 0x00791750, o, s))) {
          m.w32(u32(o + 0x38), 0x00ab534c);
          m.w32(u32(o + 0x28), VT_DATE0);
          m.w32(u32(o + 0x24), 0x00ab534c);
          m.w32(u32(o + 0x1c), VT_DATE0);
          m.w32(u32(o + 4), VT_DATE0);
          at(R, u32(S2 - 8), 0x009740b0, null, o);
          return 0;
        }
        vat(R, u32(S2 - 8), L, 4, o);
      }
    }
    m.w16(0x00d22f58, 1);
    return 1;
  });

  // -- the scouting assignment's parts ----------------------------------------------
  // 00722090 (+M2): __RTDynamicCast of a person to the class at 00d1d638
  // (from the one at 00d0b6d4), cdecl, entered at E-0x18.
  def(0x00722090, 0, 'u32', (R, o) => u32(at(R, u32(R.sp - 0x18), 0x00a40114, null, u32(o), 0, 0x00d0b6d4, 0x00d1d638, 0)));
  // 00789bb0: three texts at +4, +0x10, +0x1c (0097ac30, entered at
  // E-0x18). Returns this.
  def(0x00789bb0, 0, 'u32', (R, t) => {
    const sp = u32(R.sp - 0x18);
    t = u32(t);
    for (const k of [4, 0x10, 0x1c]) at(R, sp, 0x0097ac30, u32(t + k));
    return t;
  });
  // 0078b960: an empty list at +0xc (vftable 00afc2a8), +0 .. +8 = 0, the
  // list's vf +0x18 (1, 1) (entered at E-0x20). Returns this.
  def(0x0078b960, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(t + 0x10), 0); m.w16(u32(t + 0x14), 0); m.w16(u32(t + 0x18), 0);
    m.w32(u32(t + 0xc), 0x00afc2a8);
    m.w32(t, 0); m.w32(u32(t + 4), 0); m.w32(u32(t + 8), 0);
    vat(R, u32(E - 0x20), u32(t + 0xc), 0x18, 1, 1);
    return t;
  });
  // 005cc8d0: vftable 00bec9c0, two dates at +0x1c / +0x24 (base vftable,
  // 0, 1900), four empty lists at +0x2c, +0x3c, +0x4c, +0x5c (vftable
  // 00afc250), +4 .. +0x10 and +0x18 = 0, u8 +0x14 = 0, u8 +0x15 = 0xff.
  // Returns this.
  def(0x005cc8d0, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w32(t, 0x00bec9c0);
    for (const k of [0x1c, 0x24]) { m.w32(u32(t + k), VT_DATE0); m.w16(u32(t + k + 4), 0); m.w16(u32(t + k + 6), 0x76c); }
    for (const k of [0x2c, 0x3c, 0x4c, 0x5c]) {
      m.w32(u32(t + k + 4), 0); m.w16(u32(t + k + 8), 0); m.w16(u32(t + k + 0xc), 0); m.w32(u32(t + k), 0x00afc250);
    }
    for (const k of [0xc, 4, 0x10, 8, 0x18]) m.w32(u32(t + k), 0);
    m.w8(u32(t + 0x15), 0xff); m.w8(u32(t + 0x14), 0);
    return t;
  });
  // 007860d0: fixed fields (+0 .. +0x2c, u8 +0xc4 / +0xc5, +0xc8, u8 +0xd0
  // / +0xd1) and two texts at +0xac / +0xb8 set from 00ab6849 (0097cef0,
  // entered at E-0xc).
  def(0x007860d0, 0, null, (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(t, 0xa2250502); m.w32(u32(t + 4), 0x28a02aaa); m.w32(u32(t + 8), 0x20);
    m.w32(u32(t + 0xc), 0); m.w32(u32(t + 0x10), 0x2000);
    for (const k of [0x14, 0x18, 0x1c]) m.w32(u32(t + k), 0);
    m.w8(u32(t + 0x20), 0);
    m.w32(u32(t + 0x24), 0); m.w32(u32(t + 0x28), 0);
    m.w8(u32(t + 0xc4), 1); m.w8(u32(t + 0xc5), 0x63);
    m.w32(u32(t + 0xc8), 0x3d090);
    m.w8(u32(t + 0x2c), 4);
    at(R, u32(E - 0xc), 0x0097cef0, u32(t + 0xac), 0x00ab6849);
    at(R, u32(E - 0xc), 0x0097cef0, u32(t + 0xb8), 0x00ab6849);
    m.w8(u32(t + 0xd0), 0xc); m.w8(u32(t + 0xd1), 0x4b);
    return null;
  });
  // 00786160: bytes +0x2d .. +0x56 = 1 and +0x57 .. +0x80 = 20, +0x81 /
  // +0x82 = 0, +0x83 .. +0x94 = 1 and +0x95 .. +0xa6 = 20, +0xa7 / +0xa8 =
  // 0.
  def(0x00786160, 0, null, (R, t) => {
    const m = R.m;
    t = u32(t);
    for (let k = 0; k < 0x2a; k++) { m.w8(u32(t + 0x2d + k), 1); m.w8(u32(t + 0x57 + k), 0x14); }
    m.w8(u32(t + 0x81), 0); m.w8(u32(t + 0x82), 0);
    for (let k = 0; k < 0x12; k++) { m.w8(u32(t + 0x83 + k), 1); m.w8(u32(t + 0x95 + k), 0x14); }
    m.w8(u32(t + 0xa7), 0); m.w8(u32(t + 0xa8), 0);
    return null;
  });
  // 00786340: 007860d0 (entered at E-8), then 00786160 (a tail jump).
  def(0x00786340, 0, null, (R, t) => {
    const E = R.sp;
    at(R, u32(E - 8), 0x007860d0, u32(t));
    return at(R, E, 0x00786160, u32(t));
  });
  // 004d1a80: texts at +0xac and +0xb8 (0097ac30, vftable 00ab53f8;
  // entered at E-0x1c), then 00786340. Returns this.
  def(0x004d1a80, 0, 'u32', (R, t) => {
    const m = R.m, sp = u32(R.sp - 0x1c);
    t = u32(t);
    at(R, sp, 0x0097ac30, u32(t + 0xac)); m.w32(u32(t + 0xac), 0x00ab53f8);
    at(R, sp, 0x0097ac30, u32(t + 0xb8)); m.w32(u32(t + 0xb8), 0x00ab53f8);
    at(R, sp, 0x00786340, t);
    return t;
  });
  // 00789b40 (stream): u8 +0, u8 +1, the texts +4, +0x10, +0x1c (vf +8),
  // u32 +0x28 (entered at E-0x10). 1, or 0 at the first failure.
  def(0x00789b40, 1, 'u32', (R, t, s) => {
    const sp = u32(R.sp - 0x10);
    t = u32(t); s = u32(s);
    if (!(at(R, sp, RD_U8, s, t) & 0xff)) return 0;
    if (!(at(R, sp, RD_U8, s, u32(t + 1)) & 0xff)) return 0;
    for (const k of [4, 0x10, 0x1c]) if (!(vat(R, sp, u32(t + k), 8, s) & 0xff)) return 0;
    return (at(R, sp, RD_U32, s, u32(t + 0x28)) & 0xff) ? 1 : 0;
  });
  // 004e2ad0 (out, stream, table; ecx unused): *out = 0; a text stream
  // (u8 stream +8 = 0) goes to 004e1e20 (entered at E-0x14). Else a u16
  // index read into the out argument's own slot (E+4, entered at E-0xc):
  // -1 is "none" (true); a negative one or one not below the table's
  // count (+8 of *table) false; else *out = 00404730 (table, index)
  // (E-0xc). Returns al.
  def(0x004e2ad0, 3, 'u8', (R, _, out, s, tbl) => {
    const m = R.m, E = R.sp;
    out = u32(out); s = u32(s); tbl = u32(tbl);
    m.w32(out, 0);
    if (m.u8(u32(s + 8)) === 0) return at(R, u32(E - 0x14), 0x004e1e20, null, out, s, tbl);
    if (!(at(R, u32(E - 0xc), RD_U16, s, u32(E + 4)) & 0xff)) return 0;
    const v = i16(m.u16(u32(E + 4)));
    if (v === -1) return 1;
    if (v < 0) return 0;
    if (v >= m.i32(u32(m.u32(tbl) + 8))) return 0;
    m.w32(out, u32(at(R, u32(E - 0xc), 0x00404730, tbl, v)));
    return 1;
  });
  // 00787710 (stream): references +0 (0073bf10), +4 and +8 (00741360)
  // (entered at E-0x18), then a u16 count read into the pushed-ecx slot
  // E-4 (0 first) and that many 0x18-byte objects (vftable 00c1a9b8, a list
  // at +8 (vftable 00c1a988)) read by their vf +8 and appended to +0xc
  // (E-0x1c); an object whose read fails is deleted (vf +0 (1)), false.
  def(0x00787710, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, DB = 0x00d54ec8;
    t = u32(t); s = u32(s);
    const C = u32(E - 4), sp = u32(E - 0x1c);
    if (!(at(R, u32(E - 0x18), 0x0073bf10, DB, t, s) & 0xff)) return 0;
    if (!(at(R, u32(E - 0x18), 0x00741360, DB, u32(t + 4), s) & 0xff)) return 0;
    if (!(at(R, u32(E - 0x18), 0x00741360, DB, u32(t + 8), s) & 0xff)) return 0;
    m.w32(C, 0);
    if (!(at(R, u32(E - 0x18), RD_U16, s, C) & 0xff)) return 0;
    for (let i = 0; i16(i) < i16(m.u16(C)); i = (i + 1) & 0xffff) {
      const p = newAt(R, sp, 0x18);
      let o = 0;
      if (p) {
        m.w32(p, 0x00c1a9b8); m.w32(u32(p + 0xc), 0); m.w16(u32(p + 0x10), 0); m.w16(u32(p + 0x14), 0);
        m.w32(u32(p + 8), 0x00c1a988); m.w32(u32(p + 4), 0);
        o = p;
      }
      if (!(vat(R, sp, o, 8, u32(s)) & 0xff)) { vat(R, sp, o, 0, 1); return 0; }
      vat(R, sp, u32(t + 0xc), 4, o);
    }
    return 1;
  });
  // 00789e00 (stream): u32 +0, u32 +4, u8 +8 / +9 / +0xa, u32 +0xc, u8 +0x10
  // (entered at E-0x10). 1, or 0 at the first failure.
  def(0x00789e00, 1, 'u32', (R, t, s) => {
    const sp = u32(R.sp - 0x10);
    t = u32(t); s = u32(s);
    for (const [f, k] of [[RD_U32, 0], [RD_U32, 4], [RD_U8, 8], [RD_U8, 9], [RD_U8, 0xa], [RD_U32, 0xc], [RD_U8, 0x10]]) {
      if (!(at(R, sp, f, s, u32(t + k)) & 0xff)) return 0;
    }
    return 1;
  });

  // 00786f60 (stream): the scout's attributes: a u16 version read into the
  // pushed-ecx slot E-4 (0 first; 009741e0, entered at E-0x14), three
  // 8-byte values +0 / +8 / +0x10 (00974330), references +0x18 / +0x24
  // (00419130 with 00d54ef4) and +0x1c / +0x28 (004e2ad0 with 00d54f18)
  // with u8 +0x20 between, u8 +0xc4 / +0xc5, u32 +0xc8 / +0xcc, u8 +0x2c,
  // then (entered at E-0x1c) the byte pairs +0x2d+k / +0x57+k (k < 0x2a),
  // u8 +0x81 / +0x82, pairs +0x83+k / +0x95+k (k < 0x12), u8 +0xa7 / +0xa8,
  // the text +0xac (vf +8), u8 +0xd0 / +0xd1, and the text +0xb8: read (vf
  // +8) from version 2, else set from 00ab6849 (0097cef0; true).
  def(0x00786f60, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, DB = 0x00d54ec8, V = u32(E - 4);
    t = u32(t); s = u32(s);
    const a = u32(E - 0x14), b = u32(E - 0x1c);
    const ok = v => (v & 0xff) !== 0;
    m.w32(V, 0);
    if (!ok(at(R, a, 0x009741e0, s, V))) return 0;
    for (const k of [0, 8, 0x10]) if (!ok(at(R, a, 0x00974330, s, u32(t + k)))) return 0;
    if (!ok(at(R, b, 0x00419130, DB, u32(t + 0x18), s, m.u32(0x00d54ef4)))) return 0;
    if (!ok(at(R, b, 0x004e2ad0, DB, u32(t + 0x1c), s, m.u32(0x00d54f18)))) return 0;
    if (!ok(at(R, a, RD_U8, s, u32(t + 0x20)))) return 0;
    if (!ok(at(R, b, 0x00419130, DB, u32(t + 0x24), s, m.u32(0x00d54ef4)))) return 0;
    if (!ok(at(R, b, 0x004e2ad0, DB, u32(t + 0x28), s, m.u32(0x00d54f18)))) return 0;
    for (const [f, k] of [[RD_U8, 0xc4], [RD_U8, 0xc5], [RD_U32, 0xc8], [RD_U32, 0xcc], [RD_U8, 0x2c]]) {
      if (!ok(at(R, a, f, s, u32(t + k)))) return 0;
    }
    for (let k = 0; k < 0x2a; k++) {
      if (!ok(at(R, b, RD_U8, s, u32(t + 0x2d + k)))) return 0;
      if (!ok(at(R, b, RD_U8, s, u32(t + 0x57 + k)))) return 0;
    }
    if (!ok(at(R, b, RD_U8, s, u32(t + 0x81)))) return 0;
    if (!ok(at(R, b, RD_U8, s, u32(t + 0x82)))) return 0;
    for (let k = 0; k < 0x12; k++) {
      if (!ok(at(R, b, RD_U8, s, u32(t + 0x83 + k)))) return 0;
      if (!ok(at(R, b, RD_U8, s, u32(t + 0x95 + k)))) return 0;
    }
    if (!ok(at(R, b, RD_U8, s, u32(t + 0xa7)))) return 0;
    if (!ok(at(R, b, RD_U8, s, u32(t + 0xa8)))) return 0;
    if (!ok(vat(R, b, u32(t + 0xac), 8, s))) return 0;
    if (!ok(at(R, b, RD_U8, s, u32(t + 0xd0)))) return 0;
    if (!ok(at(R, b, RD_U8, s, u32(t + 0xd1)))) return 0;
    if (m.u16(V) > 1) return ok(vat(R, b, u32(t + 0xb8), 8, s)) ? 1 : 0;
    at(R, b, 0x0097cef0, u32(t + 0xb8), 0x00ab6849);
    return 1;
  });
  // 007925b0 (0x60-byte scouting report constructor): dates at +4, +0x1c
  // and +0x28 (base vftable, 0, 1900), +0x24 = 00af2e54, +0x34 = 00ae0f88,
  // +0x38 = 00ab534c then 00ae0f78, +0x30 = +0x3c = -1, +0x40 .. +0x48,
  // +0x50, +0x54 and +0 = 0. Returns this.
  def(0x007925b0, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w32(u32(t + 4), VT_DATE0); m.w16(u32(t + 8), 0); m.w16(u32(t + 0xa), 0x76c);
    m.w16(u32(t + 0x22), 0x76c); m.w32(u32(t + 0x1c), VT_DATE0); m.w16(u32(t + 0x20), 0);
    m.w32(u32(t + 0x24), 0x00af2e54);
    m.w16(u32(t + 0x2e), 0x76c); m.w32(u32(t + 0x28), VT_DATE0); m.w16(u32(t + 0x2c), 0);
    m.w32(u32(t + 0x38), 0x00ab534c); m.w32(u32(t + 0x34), 0x00ae0f88); m.w32(u32(t + 0x38), 0x00ae0f78);
    m.w32(u32(t + 0x3c), 0xffffffff);
    for (const k of [0x40, 0x44, 0x48, 0x54, 0x50]) m.w32(u32(t + k), 0);
    m.w32(u32(t + 0x30), 0xffffffff);
    m.w32(t, 0);
    return t;
  });
  // 00791750 (stream): a person reference +0 (00741360, entered at
  // E-0x14), the date +4 (vf +0x10), u8 +0xc, u32 +0x10 / +0x14, u8 +0x18 ..
  // +0x1b, the date +0x1c (vf +0x10), +0x24 vf +8 (entered at E-0x10). 1,
  // or 0 at the first failure.
  def(0x00791750, 1, 'u32', (R, t, s) => {
    const E = R.sp, sp = u32(E - 0x10);
    t = u32(t); s = u32(s);
    const ok = v => (v & 0xff) !== 0;
    if (!ok(at(R, u32(E - 0x14), 0x00741360, 0x00d54ec8, t, s))) return 0;
    if (!ok(vat(R, sp, u32(t + 4), 0x10, s))) return 0;
    for (const [f, k] of [[RD_U8, 0xc], [RD_U32, 0x10], [RD_U32, 0x14], [RD_U8, 0x18], [RD_U8, 0x19], [RD_U8, 0x1a], [RD_U8, 0x1b]]) {
      if (!ok(at(R, sp, f, s, u32(t + k)))) return 0;
    }
    if (!ok(vat(R, sp, u32(t + 0x1c), 0x10, s))) return 0;
    return ok(vat(R, sp, u32(t + 0x24), 8, s)) ? 1 : 0;
  });
  // 00770960 (value; pointer array with byte count +8 and capacity +0xc):
  // when full the capacity grows by one and the data is reallocated
  // through the import at 00ab51d8 (entered at E-0x1c; while it gives 0
  // and the size is not 0, 00973fe0 on 00eecc70 (E-0x14) and again). The
  // value is stored, the count incremented. Returns the new count - 1.
  def(0x00770960, 1, 'u32', (R, t, v) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let al = m.u8(u32(t + 0xc));
    if (m.u8(u32(t + 8)) === al) {
      al = (al + 1) & 0xff;
      const size = u32(i8(al) * 4), d = m.u32(u32(t + 4));
      m.w8(u32(t + 0xc), al);
      // the import is the CRT's realloc (a stand-in here)
      let p = u32(R.realloc(d, size));
      while (p === 0 && size !== 0) {
        at(R, u32(E - 0x14), 0x00973fe0, 0x00eecc70);
        p = u32(R.realloc(d, size));
      }
      m.w32(u32(t + 4), p);
    }
    const n = m.u8(u32(t + 8));
    m.w32(u32(m.u32(u32(t + 4)) + 4 * i8(n)), u32(v));
    m.w8(u32(t + 8), (n + 1) & 0xff);
    return u32(((n + 1) & 0xff) - 1);
  });
  // 0052b900 (value; pointer array with u32 count +8 and capacity +0xc):
  // when full the capacity grows by 1000 and the data is reallocated
  // (00a3ff4c, entered at E-0x18; retried after 00973fe0 (E-0x10) while it
  // gives 0). The value is stored, the count incremented. Returns the new
  // count - 1.
  def(0x0052b900, 1, 'u32', (R, t, v) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const cap = m.u32(u32(t + 0xc));
    if (m.u32(u32(t + 8)) === cap) {
      const nc = u32(cap + 1000), size = u32(nc * 4), d = m.u32(u32(t + 4));
      m.w32(u32(t + 0xc), nc);
      let p = u32(at(R, u32(E - 0x18), 0x00a3ff4c, null, d, size));
      while (p === 0 && size !== 0) {
        at(R, u32(E - 0x10), 0x00973fe0, 0x00eecc70);
        p = u32(at(R, u32(E - 0x18), 0x00a3ff4c, null, d, size));
      }
      m.w32(u32(t + 4), p);
    }
    const n = m.u32(u32(t + 8));
    m.w32(u32(m.u32(u32(t + 4)) + 4 * n), u32(v));
    m.w32(u32(t + 8), u32(n + 1));
    return n;
  });

  // 0079b900 SCOUT_ATTRIBUTES vf +8 (stream): a person reference +4
  // (00741360, entered at E-0x18), the date +0x1c (vf +0x10, E-0x14), the
  // list +8 emptied (vf +0x18 (1, 1), E-0x20), then a u16 count read into
  // the pushed-ecx slot E-4 (0 first) and that many 0x14-byte objects
  // (vftable 00c1d660, read by their vf +8) appended to +8 (E-0x1c). False
  // at the first failure.
  def(0x0079b900, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, C = u32(E - 4), sp = u32(E - 0x1c);
    t = u32(t); s = u32(s);
    if (!(at(R, u32(E - 0x18), 0x00741360, 0x00d54ec8, u32(t + 4), s) & 0xff)) return 0;
    if (!(vat(R, u32(E - 0x14), u32(t + 0x1c), 0x10, s) & 0xff)) return 0;
    m.w32(C, 0);
    vat(R, u32(E - 0x20), u32(t + 8), 0x18, 1, 1);
    if (!(at(R, sp, RD_U16, s, C) & 0xff)) return 0;
    for (let i = 0; i16(i) < i16(m.u16(C)); i = (i + 1) & 0xffff) {
      const o = newAt(R, sp, 0x14);
      if (o) {
        m.w32(o, 0x00c1d660); m.w32(u32(o + 4), 0); m.w32(u32(o + 0xc), 0); m.w32(u32(o + 8), 0);
        m.w8(u32(o + 0x10), 0); m.w8(u32(o + 0x11), 0); m.w8(u32(o + 0x12), 0);
      }
      if (!(vat(R, sp, o, 8, u32(s)) & 0xff)) return 0;
      vat(R, sp, u32(t + 8), 4, o);
    }
    return 1;
  });
  // 0079bbd0 SCOUT_DATA vf +8 (stream): a person reference +4 (00741360,
  // entered at E-0x14), references +8 (004e2ad0 with 00d54f18) and +0xc
  // (00419130 with 00d54ef4) (E-0x18), u8 +0x10 .. +0x12 (E-0x10). 1, or 0
  // at the first failure.
  def(0x0079bbd0, 1, 'u32', (R, t, s) => {
    const m = R.m, E = R.sp, DB = 0x00d54ec8;
    t = u32(t); s = u32(s);
    if (!(at(R, u32(E - 0x14), 0x00741360, DB, u32(t + 4), s) & 0xff)) return 0;
    if (!(at(R, u32(E - 0x18), 0x004e2ad0, DB, u32(t + 8), s, m.u32(0x00d54f18)) & 0xff)) return 0;
    if (!(at(R, u32(E - 0x18), 0x00419130, DB, u32(t + 0xc), s, m.u32(0x00d54ef4)) & 0xff)) return 0;
    for (const k of [0x10, 0x11, 0x12]) if (!(at(R, u32(E - 0x10), RD_U8, s, u32(t + k)) & 0xff)) return 0;
    return 1;
  });
  // 00674280 (u16 array with byte count +8 and capacity +0xc, vf +4): when
  // full the capacity grows by two and the data is reallocated (00401050
  // on 00eecc70, entered at E-0x10); the low word of the value stored, the
  // count incremented. Returns the new count - 1.
  def(0x00674280, 1, 'u32', (R, t, v) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const cap = m.u8(u32(t + 0xc));
    if (m.u8(u32(t + 8)) === cap) {
      const nc = (cap + 2) & 0xff;
      m.w8(u32(t + 0xc), nc);
      m.w32(u32(t + 4), u32(at(R, u32(E - 0x10), REALLOC, REALLOC_HEAP, m.u32(u32(t + 4)), u32(i8(nc) * 2))));
    }
    const n = m.u8(u32(t + 8));
    m.w16(u32(m.u32(u32(t + 4)) + 2 * i8(n)), v & 0xffff);
    m.w8(u32(t + 8), (n + 1) & 0xff);
    return u32(((n + 1) & 0xff) - 1);
  });

  // 00793af0 (vf +8 of the assignment's part +0x68; stream): a u16 into
  // 00d23020 (009741e0, entered at E-0x18), then four u16-counted lists of
  // person references (00741360 into the local E-4, entered at E-0x20;
  // the count in E-8, both 0 first) appended to +0x2c, +0x3c, +0x4c, +0x5c
  // (vf +4, E-0x1c); references +4, +8 (person), +0xc (0073bf10), +0x10
  // (person); u8 +0x14 / +0x15, u32 +0x18, the dates +0x1c and +0x24 (vf
  // +0x10). Then u16 00d23020 = 1, true. False at the first failure.
  def(0x00793af0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, DB = 0x00d54ec8, C = u32(E - 8), REF = u32(E - 4);
    t = u32(t); s = u32(s);
    const sp = u32(E - 0x1c), sp20 = u32(E - 0x20);
    m.w32(REF, 0); m.w32(C, 0);
    if (!(at(R, u32(E - 0x18), 0x009741e0, s, 0x00d23020) & 0xff)) return 0;
    if (!(at(R, u32(E - 0x18), RD_U16, s, C) & 0xff)) return 0;
    for (const k of [0x2c, 0x3c, 0x4c, 0x5c]) {
      if (k !== 0x2c && !(at(R, sp, RD_U16, s, C) & 0xff)) return 0;
      for (let i = 0; i16(i) < i16(m.u16(C)); i = (i + 1) & 0xffff) {
        if (!(at(R, sp20, 0x00741360, DB, REF, s) & 0xff)) return 0;
        vat(R, sp, u32(t + k), 4, m.u32(REF));
      }
    }
    if (!(at(R, sp20, 0x00741360, DB, u32(t + 4), s) & 0xff)) return 0;
    if (!(at(R, sp20, 0x00741360, DB, u32(t + 8), s) & 0xff)) return 0;
    if (!(at(R, sp20, 0x0073bf10, DB, u32(t + 0xc), s) & 0xff)) return 0;
    if (!(at(R, sp20, 0x00741360, DB, u32(t + 0x10), s) & 0xff)) return 0;
    if (!(at(R, sp, RD_U8, s, u32(t + 0x14)) & 0xff)) return 0;
    if (!(at(R, sp, RD_U8, s, u32(t + 0x15)) & 0xff)) return 0;
    if (!(at(R, sp, RD_U32, s, u32(t + 0x18)) & 0xff)) return 0;
    if (!(vat(R, sp, u32(t + 0x1c), 0x10, s) & 0xff)) return 0;
    if (!(vat(R, sp, u32(t + 0x24), 0x10, s) & 0xff)) return 0;
    m.w16(0x00d23020, 1);
    return 1;
  });

  // -- SCOUT_MANAGER::load (00674d30) -----------------------------------------------
  // 00674d30 SCOUT_MANAGER::load (folder): S = E-0x4c4; the stream at
  // S+0x40 (version u16 at S+0x46a), the name at S+0x47c. u16 +8 = 5, the
  // five lists +0xc .. +0x4c emptied (vf +0x18 (1, 1), entered at
  // S-0xc); the registry entry of byte 00d0d30d kept (S+0x20). After the
  // open of "scout_man": before version 5 the stream is destroyed and the
  // load is true. Else u16 +8 is read; per club of the registry entry's
  // list (+8 vf +0x24 by index, count i16 +0x10) a byte count of 0x208-byte
  // objects (0078b9c0 (3, 0), read by 0078bb20) appended to the club's
  // +0x70; a byte count of u16 values (read into the dword S+0x24, whole
  // dword passed) to +0x4c; two u16-counted lists of 0x24-byte objects
  // (vftable 00bfd5c4, read by their vf +8) to +0xc and +0x1c; a u32 count
  // of 0x88-byte objects (004c46b0, vf +8) to +0x2c; a u16-counted list of
  // 0x18-byte objects (vftable 00bfd130, vf +8) to +0x3c; the stream closed,
  // u16 +8 = 5 again, the stream closed again. True.
  // A failed read or allocation: the stream closed (or, in the club part
  // and after the version read, destroyed: 00401170), false; an object
  // whose own read failed is deleted first (vf +0 (1)).
  def(0x00674d30, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4c4);
    t = u32(t); folder = u32(folder);
    const FS = u32(S + 0x40), NAME = u32(S + 0x47c);
    const sp4 = u32(S - 4), sp8 = u32(S - 8), spc = u32(S - 0xc);
    const L4C = u32(t + 0x4c);
    m.w32(u32(S + 0x2c), u32(t + 8));
    m.w16(u32(t + 8), 5);
    m.w32(u32(S + 0x34), u32(t + 0xc));
    vat(R, spc, u32(t + 0xc), 0x18, 1, 1);
    m.w32(u32(S + 0x30), u32(t + 0x1c));
    vat(R, spc, u32(t + 0x1c), 0x18, 1, 1);
    m.w32(u32(S + 0x38), u32(t + 0x2c));
    vat(R, spc, u32(t + 0x2c), 0x18, 1, 1);
    m.w32(u32(S + 0x28), u32(t + 0x3c));
    vat(R, spc, u32(t + 0x3c), 0x18, 1, 1);
    vat(R, spc, L4C, 0x18, 1, 1);
    at(R, sp4, FS_CTOR, FS);
    const g = u32(at(R, sp8, REGISTRY, null, m.u8(0x00d0d30d)));
    m.w32(u32(S + 0x18), u32(S - 0x1c));
    m.w32(u32(S + 0x20), g);
    if (!openMember(R, S, FS, NAME, folder, 0x00bfd184)) {
      at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00bfd5f4, 0);
      closeAgain(R, sp4, FS);
      return 0;
    }
    if (m.u16(u32(S + 0x46a)) < 5) { at(R, sp4, FS_DTOR, FS); return 1; }
    const destroy = () => { at(R, sp4, FS_DTOR, FS); return 0; };
    const close = () => { closeAgain(R, sp4, FS); return 0; };
    if (!(at(R, sp8, RD_U16, FS, u32(t + 8)) & 0xff)) return destroy();
    let esi = L4C, edi = 0;
    m.w32(u32(S + 0x18), 0);
    if (i16(m.u16(u32(g + 0x10))) > 0) {
      do {
        const club = u32(vat(R, sp8, u32(g + 8), 0x24, edi));
        if (!(at(R, sp8, RD_U8, FS, u32(S + 0x13)) & 0xff)) return destroy();
        m.w8(u32(S + 0x11), 0);
        while (i8(m.u8(u32(S + 0x11))) < i8(m.u8(u32(S + 0x13)))) {
          const p = newAt(R, sp8, 0x208, { esi, edi });
          m.w32(u32(S + 0x3c), p);
          edi = p ? u32(at(R, spc, 0x0078b9c0, p, 3, 0)) : 0;
          if (!edi) return close();
          if (!(at(R, sp8, 0x0078bb20, edi, FS) & 0xff)) return destroy();
          vat(R, sp8, u32(club + 0x70), 4, edi);
          m.w8(u32(S + 0x11), (m.u8(u32(S + 0x11)) + 1) & 0xff);
        }
        edi = u32(m.u32(u32(S + 0x18)) + 1);
        m.w32(u32(S + 0x18), edi);
      } while (i16(edi) < i16(m.u16(u32(m.u32(u32(S + 0x20)) + 0x10))));
    }
    m.w32(u32(S + 0x1c), 0);
    m.w32(u32(S + 0x14), 0);
    m.w8(u32(S + 0x12), 0);
    if (!(at(R, sp8, RD_U8, FS, u32(S + 0x12)) & 0xff)) return destroy();
    m.w8(u32(S + 0x11), 0);
    while (i8(m.u8(u32(S + 0x11))) < i8(m.u8(u32(S + 0x12)))) {
      if (!(at(R, sp8, RD_U16, FS, u32(S + 0x24)) & 0xff)) return close();
      vat(R, sp8, L4C, 4, m.u32(u32(S + 0x24)));
      m.w8(u32(S + 0x11), (m.u8(u32(S + 0x11)) + 1) & 0xff);
    }
    const cnt = u32(S + 0x14);
    // the two lists of 0x24-byte objects
    for (const slot of [0x34, 0x30]) {
      if (!(at(R, sp8, RD_U16, FS, cnt) & 0xff)) return close();
      for (edi = 0; i16(edi) < i16(m.u16(cnt)); edi = u32(edi + 1)) {
        const o = newAt(R, sp8, 0x24, { esi, edi });
        esi = o;
        if (!o) return close();
        m.w32(o, 0x00bfd5c4);
        m.w32(u32(o + 0xc), 0);
        m.w16(u32(o + 0x10), 0);
        m.w16(u32(o + 0x14), 0);
        m.w32(u32(o + 8), 0x00bfd504);
        m.w32(u32(o + 0x1c), VT_DATE0);
        m.w16(u32(o + 0x22), 0x76c);
        m.w16(u32(o + 0x20), 0);
        m.w32(u32(o + 4), 0);
        m.w32(u32(o + 0x18), 0);
        if (!(vat(R, sp8, o, 8, FS) & 0xff)) { vat(R, sp8, o, 0, 1); return close(); }
        vat(R, sp8, m.u32(u32(S + slot)), 4, o);
      }
    }
    // the 0x88-byte objects
    if (!(at(R, sp8, RD_U32, FS, u32(S + 0x1c)) & 0xff)) return close();
    for (edi = 0; (edi | 0) < m.i32(u32(S + 0x1c)); edi = u32(edi + 1)) {
      const p = newAt(R, sp8, 0x88, { esi, edi });
      if (!p) return close();
      const q = u32(at(R, sp4, 0x004c46b0, p));
      esi = q;
      if (!q) return close();
      if (!(vat(R, sp8, q, 8, FS) & 0xff)) { vat(R, sp8, q, 0, 1); return close(); }
      vat(R, sp8, m.u32(u32(S + 0x38)), 4, q);
    }
    // the 0x18-byte objects
    if (!(at(R, sp8, RD_U16, FS, cnt) & 0xff)) return close();
    for (edi = 0; i16(edi) < i16(m.u16(cnt)); edi = u32(edi + 1)) {
      const o = newAt(R, sp8, 0x18, { esi, edi });
      esi = o;
      if (!o) return close();
      m.w32(o, 0x00bfd130);
      m.w32(u32(o + 0xc), VT_DATE0);
      m.w16(u32(o + 0x12), 0x76c);
      m.w16(u32(o + 0x10), 0);
      m.w32(u32(o + 4), 0);
      m.w32(u32(o + 8), 0);
      m.w8(u32(o + 0x14), 0);
      if (!(vat(R, sp8, o, 8, FS) & 0xff)) { vat(R, sp8, o, 0, 1); return close(); }
      vat(R, sp8, m.u32(u32(S + 0x28)), 4, o);
    }
    at(R, sp4, FS_CLOSE, FS);
    m.w16(m.u32(u32(S + 0x2c)), 5);
    closeAgain(R, sp4, FS);
    return 1;
  });

  // -- the training manager's load (006bf870) ----------------------------------------
  // The training lists' readers: with S = E-0x20, a count read into the
  // pushed-ecx slot E-0x10 (dword, 0 first; read entered at S-8), then per
  // object: operator new (S-8; its address also stored into the stream
  // argument's slot E+4), the constructor (S-8 / S-4), the object's vf +8
  // (stream, S-8) and, when that read worked, the list's vf +8 (object, 0;
  // S-0xc). Return the last read's al.
  // 00508280 (stream): u16 count of 0x38-byte objects (0071cad0); runs
  // while the low word before the decrement is not 0; al is and-ed.
  def(0x00508280, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20), C = u32(E - 0x10);
    t = u32(t); s = u32(s);
    let bl = 1;
    m.w32(C, 0);
    at(R, u32(S - 8), RD_U16, s, C);
    for (;;) {
      const c = m.u32(C);
      m.w32(C, u32(c - 1));
      if ((c & 0xffff) === 0) break;
      const p = newAt(R, u32(S - 8), 0x38);
      m.w32(u32(E + 4), p);
      const o = p ? u32(at(R, u32(S - 4), 0x0071cad0, p)) : 0;
      bl &= vat(R, u32(S - 8), o, 8, s) & 0xff;
      if (!bl) break;
      vat(R, u32(S - 0xc), t, 8, o, 0);
    }
    return bl;
  });
  // 005081e0 (stream): u32 count of 0x34-byte objects (0071a800 (0));
  // runs while the count before the decrement is not 0.
  def(0x005081e0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20), C = u32(E - 0x10);
    t = u32(t); s = u32(s);
    let bl = 1;
    m.w32(C, 0);
    at(R, u32(S - 8), RD_U32, s, C);
    for (;;) {
      const c = m.u32(C);
      m.w32(C, u32(c - 1));
      if (c === 0) break;
      const p = newAt(R, u32(S - 8), 0x34);
      m.w32(u32(E + 4), p);
      const o = p ? u32(at(R, u32(S - 8), 0x0071a800, p, 0)) : 0;
      bl = vat(R, u32(S - 8), o, 8, s) & 0xff;
      if (!bl) break;
      vat(R, u32(S - 0xc), t, 8, o, 0);
    }
    return bl;
  });
  // 0071baa0 (stream, x): u16 count; the body runs while the count, as a
  // signed word, is not negative, so one more object than the count
  // (0x5c bytes, 0071b990 (x); the original reads x from its slot E+8 each
  // time, which the port takes from the argument: W1-X2).
  def(0x0071baa0, 2, 'u8', (R, t, s, x) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20), C = u32(E - 0x10);
    t = u32(t); s = u32(s);
    let bl = 1;
    m.w32(C, 0);
    at(R, u32(S - 8), RD_U16, s, C);
    while (i16(m.u16(C)) >= 0) {
      const p = newAt(R, u32(S - 8), 0x5c);
      m.w32(u32(E + 4), p);
      const o = p ? u32(at(R, u32(S - 8), 0x0071b990, p, u32(x))) : 0;
      bl = vat(R, u32(S - 8), o, 8, s) & 0xff;
      if (bl) vat(R, u32(S - 0xc), t, 8, o, 0);
      m.w32(C, u32(m.u32(C) - 1));
      if (!bl) break;
    }
    return bl;
  });
  // 0071cad0 (0x38-byte training object constructor): +0 = 00af8e08, +4 =
  // 3, +8 a four-character tag; two texts at +0xc and +0x18 (0097ac30,
  // vftable 00ab53f8), an empty list at +0x24 (vftable 00af8ca4), u8 +0x35
  // = 0; then a local text (S+0x10, S = E-0x28) set from 00ae2f54
  // (00977690 (00ae2f54, 0), entered at S-0xc) is passed to 0071c010
  // (S-8) and destroyed (009c58d0, 0097acb0). Returns this.
  def(0x0071cad0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x28), L = u32(S + 0x10);
    t = u32(t);
    m.w32(t, 0x00af8e08); m.w32(u32(t + 4), 3); m.w32(u32(t + 8), 0x64667473);
    at(R, u32(S - 4), 0x0097ac30, u32(t + 0xc));
    m.w32(u32(t + 0xc), 0x00ab53f8);
    at(R, u32(S - 4), 0x0097ac30, u32(t + 0x18));
    m.w32(u32(t + 0x18), 0x00ab53f8);
    m.w32(u32(t + 0x28), 0); m.w32(u32(t + 0x2c), 0); m.w32(u32(t + 0x30), 0);
    m.w32(u32(t + 0x24), 0x00af8ca4);
    m.w8(u32(t + 0x35), 0);
    at(R, u32(S - 4), 0x0097ac30, L);
    m.w32(L, 0x00ab53f8);
    const r = at(R, u32(S - 0xc), 0x00977690, L, 0x00ae2f54, 0);
    at(R, u32(S - 8), 0x0071c010, t, u32(r));
    m.w32(L, 0x00ab53f8);
    at(R, u32(S - 4), 0x009c58d0, L);
    at(R, u32(S - 4), 0x0097acb0, L);
    return t;
  });
  // 0071a800 (x; 0x34-byte training object constructor): +0 = 00af829c,
  // +4 = 1, +8 = the word at *00eef378; texts at +0xc and +0x18 (0097ac30,
  // vftable 00ab53f8; S = E-0x18, entered at S-4), 0078c9e0 on +0x24, then
  // 0071a6f0 (x) (S-8). Returns this.
  def(0x0071a800, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18);
    t = u32(t);
    m.w32(t, 0x00af829c); m.w32(u32(t + 4), 1);
    m.w32(u32(t + 8), m.u32(m.u32(0x00eef378)));
    at(R, u32(S - 4), 0x0097ac30, u32(t + 0xc));
    m.w32(u32(t + 0xc), 0x00ab53f8);
    at(R, u32(S - 4), 0x0097ac30, u32(t + 0x18));
    m.w32(u32(t + 0x18), 0x00ab53f8);
    at(R, u32(S - 4), 0x0078c9e0, u32(t + 0x24));
    at(R, u32(S - 8), 0x0071a6f0, t, u32(x));
    return t;
  });
  // 0071b990 (x; 0x5c-byte object constructor): +0 = 00c0a610, two empty
  // lists at +0xc (vftable 00af8cd4) and +0x1c (00af8d04), +4 / +8 = 0,
  // 0071be60 on +0x2c (entered at E-0x18), u16 +0x58 = x. Returns this.
  def(0x0071b990, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(t, 0x00c0a610);
    m.w32(u32(t + 4), 0); m.w32(u32(t + 8), 0);
    m.w32(u32(t + 0x10), 0); m.w16(u32(t + 0x14), 0); m.w16(u32(t + 0x18), 0);
    m.w32(u32(t + 0xc), 0x00af8cd4);
    m.w32(u32(t + 0x20), 0); m.w16(u32(t + 0x24), 0); m.w16(u32(t + 0x28), 0);
    m.w32(u32(t + 0x1c), 0x00af8d04);
    at(R, u32(E - 0x18), 0x0071be60, u32(t + 0x2c));
    m.w16(u32(t + 0x58), x & 0xffff);
    return t;
  });

  // 0071c010 (text): the list +0x24 emptied (vf +0x18 (1, 1); S = E-0x20,
  // entered at S-0xc), the text +0xc set from the argument (0097ab00, S-8);
  // then 7 x 3 objects of 0x34 bytes (0071a800 with the words at 00d54d1c
  // + 4k, k = 3 .. 23; S-8) appended to +0x24 (vf +4). The outer counter
  // lives in the text argument's slot E+4 (7 down to 0).
  def(0x0071c010, 1, null, (R, t, x) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20), L = u32(t + 0x24);
    t = u32(t);
    vat(R, u32(S - 0xc), L, 0x18, 1, 1);
    at(R, u32(S - 8), 0x0097ab00, u32(t + 0xc), m.u32(u32(E + 4)));
    let ebp = 3;
    m.w32(u32(E + 4), 7);
    do {
      for (let esi = 0; esi < 3; esi++) {
        const p = newAt(R, u32(S - 8), 0x34);
        m.w32(u32(S + 0x10), p);
        const o = p ? u32(at(R, u32(S - 8), 0x0071a800, p, m.u32(u32(0x00d54d1c + 4 * (esi + ebp))))) : 0;
        vat(R, u32(S - 8), L, 4, o);
      }
      ebp += 3;
      m.w32(u32(E + 4), u32(m.u32(u32(E + 4)) - 1));
    } while (m.u32(u32(E + 4)) !== 0);
    return null;
  });
  // 0078c970 (index): the address of byte +4 + index (signed word).
  def(0x0078c970, 1, 'u32', (R, t, k) => u32(t + 4 + i16(k)));
  // 0071a6f0 (unused argument): the texts +0xc and +0x18 set from 00c01b18
  // and 00c0a594 (00977690 (.., 0), entered at E-0x10), +8 = the word at
  // 00d54d08 (between them), then the bytes of the table +0x24 at indexes
  // 0 .. 10 (0078c970, E-0xc): index 0 = 2, the rest 0 (in the order 0..4,
  // 6, 7, 8, 5, 9, 10).
  def(0x0071a6f0, 1, null, (R, t) => {
    const m = R.m, E = R.sp, sp = u32(E - 0x10);
    t = u32(t);
    at(R, sp, 0x00977690, u32(t + 0xc), 0x00c01b18, 0);
    m.w32(u32(t + 8), m.u32(0x00d54d08));
    at(R, sp, 0x00977690, u32(t + 0x18), 0x00c0a594, 0);
    for (const k of [0, 1, 2, 3, 4, 6, 7, 8, 5, 9, 10]) {
      m.w8(u32(at(R, u32(E - 0xc), 0x0078c970, u32(t + 0x24), k)), k === 0 ? 2 : 0);
    }
    return null;
  });
  // 0071be60: vftable 00c0a620, u8 +4 .. +6 = 0, four dates at +8, +0x10,
  // +0x1c, +0x24 (base vftable, 0, 1900), u8 +0x18 = 0. Returns this.
  def(0x0071be60, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w32(t, 0x00c0a620);
    m.w8(u32(t + 4), 0); m.w8(u32(t + 5), 0); m.w8(u32(t + 6), 0);
    for (const k of [8, 0x10, 0x1c, 0x24]) { m.w32(u32(t + k), VT_DATE0); m.w16(u32(t + k + 4), 0); m.w16(u32(t + k + 6), 0x76c); }
    m.w8(u32(t + 0x18), 0);
    return t;
  });

  // 006bf6f0: the folder text of 00eee4e4 made in a local (S+4, 009800e0
  // entered at S-8; S = E-0x1c), given to 006bedf0 (S-8), freed
  // (0097f700, S-4).
  def(0x006bf6f0, 0, null, (R, t) => {
    const E = R.sp, S = u32(E - 0x1c);
    t = u32(t);
    const txt = at(R, u32(S - 8), FOLDER_OF, u32(S + 4), 0x00eee4e4);
    at(R, u32(S - 8), 0x006bedf0, t, u32(txt));
    at(R, u32(S - 4), TEXT_FREE, u32(S + 4));
    return null;
  });

  // 006bf870 (folder): S = E-0x498; the stream at S+0x50, the name at
  // S+0x14. +8 = 0, the lists +0xc and +0x1c emptied (vf +0x18 (1, 1),
  // entered at S-0xc), +0x44 / +0x48 / +0x4c = 0. The member is opened
  // wanting version 2, then, while that fails, the next lower one: the
  // counter is a dword to which 0xffff is added (only its low word is
  // tested, the whole dword is pushed as the version). None: logged,
  // stream closed, false. Then u32 +8, 00508280 on +0xc, 005081e0 on +0x1c,
  // 0071baa0 on +0x2c (with the counter), +0x3c = the people table
  // (00d54efc) and +0x40 = 00d54edc, each failing (or 0) logged with the
  // stream destroyed, false; the stream closed, 006bf6f0, the stream
  // destroyed. True.
  def(0x006bf870, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x498);
    t = u32(t); folder = u32(folder);
    const FS = u32(S + 0x50), NAME = u32(S + 0x14);
    const sp4 = u32(S - 4), sp8 = u32(S - 8), spc = u32(S - 0xc), sp10 = u32(S - 0x10);
    m.w32(u32(S + 0x10), 0);
    at(R, sp4, FS_CTOR, FS);
    m.w32(u32(t + 8), 0);
    vat(R, spc, u32(t + 0xc), 0x18, 1, 1);
    vat(R, spc, u32(t + 0x1c), 0x18, 1, 1);
    m.w32(u32(t + 0x48), 0); m.w32(u32(t + 0x4c), 0); m.w32(u32(t + 0x44), 0);
    let edi = 2;
    for (;;) {
      if ((edi & 0xffff) === 0) break;
      m.w32(u32(S + 0x10), u32(S - 0x1c));
      // openMember writes S+0x10 only through this (the FILE_TYPE address
      // first, then the flag 1 once the name is set)
      const ok = openMemberFlag(R, S, FS, NAME, folder, 0x00bffbe4, edi, u32(S + 0x10));
      m.w32(NAME, VT_FILE_TYPE0);
      if (ok) break;
      edi = u32(edi + 0xffff);
    }
    if ((edi & 0xffff) === 0) {
      at(R, sp10, LOG_ERROR, 0, 1, 0x00c01bf0, 0);
      closeAgain(R, sp4, FS);
      return 0;
    }
    const fail = msg => { at(R, sp10, LOG_ERROR, 0, 1, msg, 0); at(R, sp4, FS_DTOR, FS); return 0; };
    if (!(at(R, sp8, RD_U32, FS, u32(t + 8)) & 0xff)) return fail(0x00c01bbc);
    if (!(at(R, sp8, 0x00508280, u32(t + 0xc), FS) & 0xff)) return fail(0x00c01bbc);
    if (!(at(R, sp8, 0x005081e0, u32(t + 0x1c), FS) & 0xff)) return fail(0x00c01bbc);
    if (!(at(R, spc, 0x0071baa0, u32(t + 0x2c), FS, edi) & 0xff)) return fail(0x00c01bbc);
    const people = m.u32(0x00d54efc);
    m.w32(u32(t + 0x3c), people);
    if (!people) return fail(0x00c01b70);
    const x = m.u32(0x00d54edc);
    m.w32(u32(t + 0x40), x);
    if (!x) return fail(0x00c01b20);
    at(R, sp4, FS_CLOSE, FS);
    at(R, sp4, 0x006bf6f0, t);
    at(R, sp4, FS_DTOR, FS);
    return 1;
  });

  const api = { PORTS: P, SPEC };
  if (node && module.exports) module.exports = api;
  else root.CMGameDbSmallMgrs = api;
})(this);
