// W1-J3: the competition manager's load (COMP_MANAGER::load 007d0dd0) and
// the part loads it runs, ported from cm0304.exe 4.1.5. Compared with the
// original part by part on save 222: each part load is called once, so
// its in/out records in the call-level trace of the step
// (tools/game-oracle/w1j3_trace.py) are a whole sub-step, compared with
// every live block (src/test/game-dbj3.test.js).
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
  const CRT = node ? require('../core/crt.js') : root.CMCrt;

  const u32 = v => v >>> 0;
  const i8 = v => (v << 24) >> 24;
  const i16 = v => (v << 16) >> 16;

  const P = {};
  const SPEC = {};
  // def(addr, stack args, return width, fn): SPEC feeds the trace checks
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  // a call of fn inside the SEH frame of a function entered at E: state -1,
  // the handler, the old fs:[0] (E - 0xc); `last` is the state left at the
  // end. Without a thread block only the state and the handler are written.
  const TEB = 0x0efe0000;
  function inFrame(R, handler, last, fn) {
    const m = R.m, E = R.sp, reg = u32(E - 0xc), on = m.segments.some(g => g.base === TEB);
    m.w32(u32(reg + 8), 0xffffffff); m.w32(u32(reg + 4), handler);
    if (on) { m.w32(reg, m.u32(TEB)); m.w32(TEB, reg); }
    try { return fn(); } finally {
      m.w32(u32(reg + 8), last);
      if (on) m.w32(TEB, m.u32(reg));
    }
  }
  const NO_REGS = { ebx: null, ebp: null, esi: null, edi: null };

  const DB = 0x00d54ec8;                 // the database object
  const VT_FILE_TYPE0 = 0x00ab534c, VT_FILE_TYPE = 0x00ab60ac, TYPE_DAT = 0x00adda74;
  const VT_FILE_STREAM = 0x00ab5384;
  const NEW = 0x009740c0, RD_U8 = 0x009741a0, RD_U16 = 0x009741b0, RD_U16B = 0x009741e0, RD_U32 = 0x00974210;
  const FS_CTOR = 0x00401110, FS_DTOR = 0x00401170, FS_CLOSE = 0x00975390, FS_OPEN = 0x009750a0;
  const LOG_ERROR = 0x00981500, SET_NAME = 0x00981770, FT_INIT = 0x00401090;

  // The part loads open their member of the save the same way: with S the
  // esp after the prologue, the arguments 0, 0, 3 are pushed (S-4..S-0xc),
  // (the middle one is the wanted version, 0 or 1) a FILE_TYPE is built in the next 0x10 bytes (S-0x1c, by value), its
  // type set (00401090, entered at S-0x24), the file name set (00981770 on
  // NAME, entered at S-0x24), and 009750a0 is entered at S-0x28 with the
  // folder and NAME pushed over the two slots below the FILE_TYPE.
  // Returns the open's al.
  function openMember(R, S, FS, NAME, folder, name, type, ver) {
    ver = ver || 0;
    const m = R.m;
    m.w32(u32(S - 4), 0); m.w32(u32(S - 8), ver); m.w32(u32(S - 0xc), 3);
    const ft = u32(S - 0x1c);
    m.w32(ft, VT_FILE_TYPE0);
    m.w32(ft, VT_FILE_TYPE);
    at(R, u32(S - 0x24), FT_INIT, ft, type || TYPE_DAT);
    at(R, u32(S - 0x24), SET_NAME, NAME, name);
    m.w32(u32(S - 0x24), folder); m.w32(u32(S - 0x20), NAME);
    const sp = R.sp;
    R.sp = u32(S - 0x28);
    try { return R.call(FS_OPEN, FS, folder, NAME, ft, 3, ver, 0) & 0xff; } finally { R.sp = sp; }
  }
  // the stream's vftable set back to FILE_STREAM's, then closed
  function closeAgain(R, sp, FS) {
    R.m.w32(FS, VT_FILE_STREAM);
    at(R, sp, FS_CLOSE, FS);
  }
  function newObj(R, sp, n) {
    const p = u32(at(R, sp, NEW, 0, n));
    return p;
  }
  const notNull = (p, where) => {
    if (p === 0) throw new Error(where + ': operator new gave 0 (the original faults)');
    return p;
  };

  // -- COMP_HOSTS::load (007f03a0) and its records ------------------------------------
  // 00419130 and 00548860 (thiscall on the database, ecx not read: out,
  // stream, container): a reference by index. [out] = 0; when the stream's
  // byte +8 is 0 the reading is another function's (00418370 / 00548160,
  // not reached on the saves seen: unported). Else a u16 is read into the
  // low half of out's own argument slot: -1 gives true (out stays 0);
  // below -1, or at or past the count of the array (*container +8,
  // signed), false; else [out] = 00404730(container, i).
  const refByIndex = other => (R, ecx, out, s, cont) => {
    const m = R.m, E = R.sp;
    out = u32(out); s = u32(s); cont = u32(cont);
    m.w32(out, 0);
    if (m.u8(u32(s + 8)) === 0) return at(R, u32(E - 0x14), other, ecx, out, s, cont);
    if ((at(R, u32(E - 0xc), RD_U16, s, u32(E + 4)) & 0xff) === 0) return 0;
    const v = i16(m.u16(u32(E + 4)));
    if (v === -1) return 1;
    if (v < -1) return 0;
    if (v >= (m.u32(u32(m.u32(cont) + 8)) | 0)) return 0;
    m.w32(out, at(R, u32(E - 0xc), 0x00404730, cont, v));
    return 1;
  };
  def(0x00419130, 3, 'u8', refByIndex(0x00418370));
  def(0x00548860, 3, 'u8', refByIndex(0x00548160));
  // 007ee940 (HOST_COMP_CHOICE vf2, stream): two references by index into
  // the container at 00d54ef4 (+4, +8; 00419130), then a u8 at +0xc.
  // Returns 1.
  def(0x007ee940, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    at(R, u32(E - 0x18), 0x00419130, DB, u32(t + 4), s, m.u32(0x00d54ef4));
    at(R, u32(E - 0x18), 0x00419130, DB, u32(t + 8), s, m.u32(0x00d54ef4));
    at(R, u32(E - 0x10), RD_U8, s, u32(t + 0xc));
    return 1;
  });
  // 007edf10 (HOST_COMP_INFO_YEAR vf2, stream): u16 at +4, then the choice
  // at +8 reads itself (vf +8). Returns 1.
  def(0x007edf10, 1, 'u8', (R, t, s) => {
    const E = R.sp;
    t = u32(t);
    at(R, u32(E - 0x10), RD_U16B, s, u32(t + 4));
    vat(R, u32(E - 0x10), u32(t + 8), 8, s);
    return 1;
  });
  // 007edff0 (POSSIBLE_HOST vf2, stream): u8 at +4, the choice at +8 (vf
  // +8), two u16 at +0x18 and +0x1a. Returns 1.
  def(0x007edff0, 1, 'u8', (R, t, s) => {
    const E = R.sp;
    t = u32(t);
    at(R, u32(E - 0x14), RD_U8, s, u32(t + 4));
    vat(R, u32(E - 0x14), u32(t + 8), 8, s);
    at(R, u32(E - 0x14), RD_U16B, s, u32(t + 0x18));
    at(R, u32(E - 0x14), RD_U16B, s, u32(t + 0x1a));
    return 1;
  });
  // 007ee170 (HOST_COMP_INFO vf2, stream): a database reference at +0x10
  // (0073bbe0), u16 +0x14, u8 +0x16, u8 +0x17, u16 +0x18, u8 +0x1a, then a
  // count byte read into the low byte of the stream argument's own slot;
  // that many (signed) years: a 0x18-byte HOST_COMP_INFO_YEAR (choice at
  // +8 with no references, flag +0x14 = 1) reads itself (vf +8) and is
  // appended to the array at +4 (vf +4). Returns 1.
  def(0x007ee170, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    at(R, u32(E - 0x18), 0x0073bbe0, DB, u32(t + 0x10), s);
    at(R, u32(E - 0x14), RD_U16B, s, u32(t + 0x14));
    at(R, u32(E - 0x14), RD_U8, s, u32(t + 0x16));
    at(R, u32(E - 0x14), RD_U8, s, u32(t + 0x17));
    at(R, u32(E - 0x14), RD_U16, s, u32(t + 0x18));
    at(R, u32(E - 0x14), RD_U8, s, u32(t + 0x1a));
    at(R, u32(E - 0x14), RD_U8, s, u32(E + 4));
    for (let k = 0; i8(k) < i8(m.u8(u32(E + 4))); k = (k + 1) & 0xff) {
      let y = newObj(R, u32(E - 0x18), 0x18);
      if (y) {
        m.w32(y, 0x00c26ffc);
        m.w32(u32(y + 0x10), 0);
        m.w32(u32(y + 0xc), 0);
        m.w32(u32(y + 8), 0x00ae4b14);
        m.w8(u32(y + 0x14), 1);
      }
      notNull(y, '007ee170');
      vat(R, u32(E - 0x18), y, 8, s);
      vat(R, u32(E - 0x18), u32(t + 4), 4, y);
    }
    return 1;
  });
  // 007f03a0 COMP_HOSTS::load (folder): the member named at 00c27060. Cannot
  // open: an error line (00981500), the stream closed, false. Else a u16
  // count of 0x1c-byte HOST_COMP_INFO (array of years at +4) read (vf +8,
  // the result not looked at) and appended to the array at this (vf +4);
  // a u16 count of 0x1c-byte POSSIBLE_HOST (choice at +8, flag +0x14 = 1)
  // appended to the array at +0x10; a u16 at +0x20; the stream closed
  // twice. True.
  def(0x007f03a0, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4a0);
    t = u32(t);
    const FS = u32(S + 0x58), NAME = u32(S + 0x1c), N = u32(S + 0x10);
    m.w32(u32(S + 0x14), t);
    at(R, u32(S - 4), FS_CTOR, FS);
    if (!openMember(R, S, FS, NAME, folder, 0x00c27060)) {
      at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00c270dc, 0);
      closeAgain(R, u32(S - 4), FS);
      return 0;
    }
    at(R, u32(S - 8), RD_U16, FS, N);
    for (let k = 0; i16(k) < i16(m.u16(N)); k = (k + 1) & 0xffff) {
      let o = newObj(R, u32(S - 8), 0x1c);
      if (o) {
        m.w32(o, 0x00c270d0);
        m.w32(u32(o + 8), 0);
        m.w8(u32(o + 0xc), 0);
        m.w32(u32(o + 4), 0x00c270a0);
      }
      notNull(o, '007f03a0');
      vat(R, u32(S - 8), o, 8, FS);
      vat(R, u32(S - 8), t, 4, o);
    }
    at(R, u32(S - 8), RD_U16, FS, N);
    for (let k = 0; i16(k) < i16(m.u16(N)); k = (k + 1) & 0xffff) {
      let o = newObj(R, u32(S - 8), 0x1c);
      if (o) {
        m.w32(o, 0x00c26fec);
        m.w32(u32(o + 8), 0x00ae4b14);
        m.w32(u32(o + 0x10), 0);
        m.w32(u32(o + 0xc), 0);
        m.w8(u32(o + 0x14), 1);
      }
      notNull(o, '007f03a0');
      vat(R, u32(S - 8), o, 8, FS);
      vat(R, u32(S - 8), u32(t + 0x10), 4, o);
    }
    at(R, u32(S - 8), RD_U16, FS, u32(t + 0x20));
    at(R, u32(S - 4), FS_CLOSE, FS);
    closeAgain(R, u32(S - 4), FS);
    return 1;
  });

  // -- DISCIPLINE::load (007f9970) -------------------------------------------------------
  // (folder): first 009824d0 with the byte at 00d0d30c (the answer is not
  // used), then the member named at 00c2791c. Cannot open: an error line, the
  // stream closed, and TRUE (the original's failure path joins the
  // success path's last close). A u16 count of 0x18-byte BAN_APPEAL
  // records (vf +8 reads one; false ends the load) appended to the array
  // at +0x10; a u16 count of 0x14-byte records read by 007f8540 and
  // appended to the array at +0x20. Neither count is above 0 on the saves
  // seen: the record readers (007f7e40, 007f8540) are not ported.
  def(0x007f9970, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x49c);
    t = u32(t);
    const FS = u32(S + 0x54), NAME = u32(S + 0x18), N = u32(S + 0x10);
    at(R, u32(S - 4), FS_CTOR, FS);
    at(R, u32(S - 8), 0x009824d0, 0, m.u8(0x00d0d30c));
    if (!openMember(R, S, FS, NAME, folder, 0x00c2791c)) {
      at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00c278f0, 0);
      closeAgain(R, u32(S - 4), FS);
      return 1;
    }
    if ((at(R, u32(S - 8), RD_U16, FS, N) & 0xff) === 0) {
      at(R, u32(S - 4), FS_DTOR, FS);
      return 0;
    }
    for (let k = 0; i16(k) < i16(m.u16(N)); k = (k + 1) & 0xffff) {
      const o = newObj(R, u32(S - 8), 0x18);
      if (!o) continue;
      m.w32(o, 0x00c278e4);
      m.w32(u32(o + 0xc), 0x00ab53bc);
      m.w16(u32(o + 0x12), 0x76c);
      m.w16(u32(o + 0x10), 0);
      m.w32(u32(o + 4), 0xffffffff);
      m.w8(u32(o + 8), 0xff);
      m.w8(u32(o + 0x14), 0);
      m.w16(u32(o + 0x16), 0xffff);
      if ((vat(R, u32(S - 8), o, 8, FS) & 0xff) === 0) {
        at(R, u32(S - 4), FS_DTOR, FS);
        return 0;
      }
      vat(R, u32(S - 8), u32(t + 0x10), 4, o);
    }
    if ((at(R, u32(S - 8), RD_U16, FS, N) & 0xff) === 0) {
      closeAgain(R, u32(S - 4), FS);
      return 0;
    }
    for (let k = 0; i16(k) < i16(m.u16(N)); k = (k + 1) & 0xffff) {
      const o = newObj(R, u32(S - 8), 0x14);
      if (!o) continue;
      m.w32(u32(o + 0xc), 0x00ab53bc);
      m.w16(u32(o + 0x12), 0x76c);
      m.w16(u32(o + 0x10), 0);
      m.w32(u32(o + 4), 0);
      if ((at(R, u32(S - 8), 0x007f8540, o, FS) & 0xff) === 0) {
        closeAgain(R, u32(S - 4), FS);
        return 0;
      }
      vat(R, u32(S - 8), u32(t + 0x20), 4, o);
    }
    at(R, u32(S - 4), FS_CLOSE, FS);
    closeAgain(R, u32(S - 4), FS);
    return 1;
  });

  // -- SQUAD_MANAGER::load (007db990) ---------------------------------------------------
  // 007db700 (this: a stream helper in the caller's frame whose +4 points
  // at the array; stream): a u16 count read into the stream argument's own
  // slot (false when the read fails); that many 0xc-byte records: [+0] a
  // database reference (0073bbe0), a date at +4 (vf +0x10 reads it); then
  // appended to the array (vf +4). Any failure (new gave 0 included)
  // gives false at once.
  def(0x007db700, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    m.w32(u32(E - 4), t);
    if ((at(R, u32(E - 0x10), RD_U16, s, u32(E + 4)) & 0xff) === 0) return 0;
    for (let k = 0; i16(k) < i16(m.u16(u32(E + 4))); k = (k + 1) & 0xffff) {
      const o = newObj(R, u32(E - 0x18), 0xc);
      if (!o) return 0;
      m.w32(u32(o + 4), 0x00ab53bc);
      m.w16(u32(o + 0xa), 0x76c);
      m.w16(u32(o + 8), 0);
      m.w32(o, 0);
      if ((at(R, u32(E - 0x1c), 0x0073bbe0, DB, o, s) & 0xff) === 0) return 0;
      if ((vat(R, u32(E - 0x18), u32(o + 4), 0x10, s) & 0xff) === 0) return 0;
      vat(R, u32(E - 0x18), m.u32(u32(t + 4)), 4, o);
    }
    return 1;
  });
  // 007db990 SQUAD_MANAGER::load (folder): the member named at 00c265f4, version
  // 1. Cannot open: an error line, the stream closed, false. A u16 count
  // (read failure: the stream destroyed, false) of records u8, u8, u16
  // (009741b0), u16 (009741e0) read into a frame buffer at S+0xc; for each
  // the first dword and the last u16 are passed as two stack words (the
  // upper half of the second is what the last read's push left there) to
  // this's vf +4 (007cf520). Then the arrays at +0x1c and +0x24 read
  // themselves (vf +0x10; the first's failure closes, the second's
  // destroys), then 007db700 on a helper in the frame (vftable 00c265a8,
  // pointing at +0xc); the stream closed and destroyed. True.
  def(0x007db990, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4a4);
    t = u32(t);
    const FS = u32(S + 0x5c), NAME = u32(S + 0x20), N = u32(S + 8), REC = u32(S + 0xc);
    const H = u32(S + 0x14);
    at(R, u32(S - 4), FS_CTOR, FS);
    m.w32(H, 0x00c265a8);
    m.w32(u32(H + 4), u32(t + 0xc));
    const ok = openMember(R, S, FS, NAME, folder, 0x00c265f4, TYPE_DAT, 1);
    m.w32(u32(S + 0x20), VT_FILE_TYPE0);
    if (!ok) {
      at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00c265c4, 0);
      closeAgain(R, u32(S - 4), FS);
      return 0;
    }
    const destroy = () => { at(R, u32(S - 4), FS_DTOR, FS); return 0; };
    if ((at(R, u32(S - 8), RD_U16, FS, N) & 0xff) === 0) return destroy();
    for (let k = 0; i16(k) < i16(m.u16(N)); k = (k + 1) & 0xffff) {
      at(R, u32(S - 8), RD_U8, FS, REC);
      at(R, u32(S - 8), RD_U8, FS, u32(REC + 1));
      at(R, u32(S - 8), RD_U16, FS, u32(REC + 2));
      at(R, u32(S - 8), RD_U16B, FS, u32(S + 0x10));
      m.w32(u32(S - 8), m.u32(REC));
      m.w16(u32(S - 4), m.u16(u32(S + 0x10)));
      const sp = R.sp;
      R.sp = u32(S - 0xc);
      try { R.vcall(t, 4, m.u32(u32(S - 8)), m.u32(u32(S - 4))); } finally { R.sp = sp; }
    }
    if ((vat(R, u32(S - 8), u32(t + 0x1c), 0x10, FS) & 0xff) === 0) {
      closeAgain(R, u32(S - 4), FS);
      return 0;
    }
    if ((vat(R, u32(S - 8), u32(t + 0x24), 0x10, FS) & 0xff) === 0) return destroy();
    if ((at(R, u32(S - 8), 0x007db700, H, FS) & 0xff) === 0) return destroy();
    at(R, u32(S - 4), FS_CLOSE, FS);
    at(R, u32(S - 4), FS_DTOR, FS);
    return 1;
  });

  // -- STADIUM_MANAGER::load (008b3f60) -------------------------------------------------
  // 008b32e0 (STADIUM_CHOICE vf2, stream): references by index at +4 (the
  // container at 00d54f20, 00548860) and +8 (00d54ef4, 00419130); eax 0 as
  // soon as one fails, else 1.
  def(0x008b32e0, 1, 'u32', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    if ((at(R, u32(E - 0x18), 0x00548860, DB, u32(t + 4), s, m.u32(0x00d54f20)) & 0xff) === 0) return 0;
    if ((at(R, u32(E - 0x18), 0x00419130, DB, u32(t + 8), s, m.u32(0x00d54ef4)) & 0xff) === 0) return 0;
    return 1;
  });
  // 008b3f60 STADIUM_MANAGER::load (folder): the member named at 00c1bbb4 (its own
  // file type 00ab6258). Cannot open: an error line, the stream closed,
  // false. A u32 count (signed) of 0xc-byte STADIUM_CHOICE (vf +8 reads
  // one) appended to this (vf +4); the array at +0x10 reads itself (vf
  // +0x10). Only when the stream's version (+0x42a) is 2 or more: a u32
  // count of 0xc-byte records, a reference by index at +0 (00548860 on
  // the container at 00d54f20) and a date at +4 (vf +0x10), appended to
  // the array at +0x18. A failed u32 read, reference or date destroys the
  // stream (false); a failed record or array read closes it (false). The
  // end: closed twice, true.
  def(0x008b3f60, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x49c);
    t = u32(t);
    const FS = u32(S + 0x18), NAME = u32(S + 0x454), N = u32(S + 0x10);
    at(R, u32(S - 4), FS_CTOR, FS);
    if (!openMember(R, S, FS, NAME, folder, 0x00c1bbb4, 0x00ab6258)) {
      at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00c40eb0, 0);
      closeAgain(R, u32(S - 4), FS);
      return 0;
    }
    const destroy = () => { at(R, u32(S - 4), FS_DTOR, FS); return 0; };
    const close = () => { closeAgain(R, u32(S - 4), FS); return 0; };
    if ((at(R, u32(S - 8), RD_U32, FS, N) & 0xff) === 0) return destroy();
    for (let k = 0; k < (m.u32(N) | 0); k++) {
      const o = newObj(R, u32(S - 8), 0xc);
      if (o) m.w32(o, 0x00c40e68);
      notNull(o, '008b3f60');
      if ((vat(R, u32(S - 8), o, 8, FS) & 0xff) === 0) return close();
      vat(R, u32(S - 8), t, 4, o);
    }
    if ((vat(R, u32(S - 8), u32(t + 0x10), 0x10, FS) & 0xff) === 0) return close();
    if (m.u16(u32(FS + 0x42a)) >= 2) {
      if ((at(R, u32(S - 8), RD_U32, FS, N) & 0xff) === 0) return destroy();
      for (let k = 0; k < (m.u32(N) | 0); k++) {
        const o = newObj(R, u32(S - 8), 0xc);
        if (o) {
          m.w32(u32(o + 4), 0x00ab53bc);
          m.w16(u32(o + 0xa), 0x76c);
          m.w16(u32(o + 8), 0);
        }
        if ((at(R, u32(S - 0x10), 0x00548860, DB, o, FS, m.u32(0x00d54f20)) & 0xff) === 0) return destroy();
        if ((vat(R, u32(S - 8), u32(o + 4), 0x10, FS) & 0xff) === 0) return destroy();
        vat(R, u32(S - 8), u32(t + 0x18), 4, o);
      }
    }
    at(R, u32(S - 4), FS_CLOSE, FS);
    closeAgain(R, u32(S - 4), FS);
    return 1;
  });

  // -- 007d0b80: the fixture-day lists of three seasons ----------------------------------
  // 00402610: a SI_SHORT_DATE built (vftable 00ab53bc, day 0, year 1900)
  def(0x00402610, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w32(t, 0x00ab53bc);
    m.w16(u32(t + 6), 0x76c);
    m.w16(u32(t + 4), 0);
    return t;
  });
  // 0066e100: its destructor (the vftable set back)
  def(0x0066e100, 0, null, (R, t) => { R.m.w32(u32(t), 0x00ab53bc); });
  // 007cf450 (pp, flag): append a 0xc-byte node (007ced80 on pp, flag) to
  // the list this (+0 count byte, +4 head, +8 tail); the first node becomes
  // the head, later ones are linked after the tail (tail +4, node +8). A
  // node of 0 (new gave 0) gives eax 0, the count unchanged. Else eax is
  // the node's first word.
  def(0x007cf450, 2, 'u32', (R, t, pp, flag) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const first = m.u8(t) === 0;
    const raw = newObj(R, u32(E - 0x1c), 0xc);
    m.w32(u32(E - 0x10), raw);
    const node = raw ? u32(at(R, u32(E - 0x20), 0x007ced80, raw, pp, flag)) : 0;
    if (first) {
      m.w32(u32(t + 4), node);
      if (node === 0) return 0;
    } else {
      m.w32(u32(m.u32(u32(t + 8)) + 4), node);
      const n = m.u32(u32(m.u32(u32(t + 8)) + 4));
      if (n === 0) return 0;
      m.w32(u32(n + 8), m.u32(u32(t + 8)));
    }
    m.w32(u32(t + 8), node);
    m.w8(t, (m.u8(t) + 1) & 0xff);
    return m.u32(node);
  });
  // 007d0b80 (year, a u16): three dates in the frame (S+0x38, 8 bytes
  // each; 00a400ac with 00402610) set to 007cee40's answers for year - 1,
  // year, year + 1. When the u16 at +0x33d4 is not 0 the 2 x 0x16e day
  // lists at +0x614 are emptied first (007d09e0; not reached on the saves
  // seen: unported). Then for each of the +0x60c (i16) items of the array
  // at +0x604 (vf +0x24) and each of the three years Y: when (Y - item's
  // rules u16 +0x8a) is a multiple of the rules' i8 +0x89 (at least 1)
  // and (Y - item's u16 +0) a multiple of its i8 +2 (at least 1), the date
  // Y-date + item's u16 +4 days (009761a0) is taken; when its year is year
  // or year + 1 the item is appended (007cf450, flag 1) to the day list
  // +0x614 + 0x10 * ((date year - year) * 0x16e + date day). Last, +0x33d4
  // = year and the dates destroyed (00a3ffce with 0066e100).
  def(0x007d0b80, 1, null, (R, t, year) => {
    const m = R.m, E = R.sp, S = u32(E - 0x5c);
    t = u32(t);
    const D = u32(S + 0x38), Y = u32(S + 0x20), TMP = u32(S + 0x28), OUT = u32(S + 0x30);
    m.w32(u32(S + 0x10), t);
    at(R, u32(S - 0x18), 0x00a400ac, 0, D, 8, 3, 0x00402610, 0x0066e100);
    m.w16(u32(S + 0x22), year);
    m.w16(u32(S + 0x20), u32(year - 1));
    m.w16(u32(S + 0x24), u32(year + 1));
    m.w32(TMP, 0x00ab53bc);
    m.w16(u32(TMP + 6), 0x76c);
    m.w16(u32(TMP + 4), 0);
    for (let k = 0; k < 3; k++) {
      const r = u32(at(R, u32(S - 0xc), 0x007cee40, 0, OUT, m.u16(u32(Y + 2 * k))));
      const e = u32(D + 8 * k + 4);
      m.w16(u32(e + 2), m.u16(u32(r + 6)));
      m.w16(e, m.u16(u32(r + 4)));
      m.w32(OUT, 0x00ab53bc);
    }
    if (m.u16(u32(t + 0x33d4)) !== 0) {
      for (let j = 0, q = u32(t + 0x614); j < 2; j++) {
        for (let d = 0; d < 0x16e; d++, q = u32(q + 0x10)) at(R, u32(S - 4), 0x007d09e0, q);
      }
    }
    m.w32(u32(S + 0x18), 0);
    for (let i = 0; i < i16(m.u16(u32(t + 0x60c))); i = (i + 1) & 0xffff) {
      m.w32(u32(S + 0x18), i);
      const p = u32(vat(R, u32(S - 8), u32(t + 0x604), 0x24, i));
      m.w32(u32(S + 0x14), p);
      for (let k = 0; k < 3; k++) {
        m.w32(u32(S + 0x1c), 3 - k);
        const rules = m.u32(u32(p + 8));
        const per1 = Math.max(i8(m.u8(u32(rules + 0x89))), 1);
        const y = m.u16(u32(Y + 2 * k));
        if (((y - m.u16(u32(rules + 0x8a))) | 0) % per1 !== 0) continue;
        const per2 = Math.max(i8(m.u8(u32(p + 2))), 1);
        if (((y - m.u16(p)) | 0) % per2 !== 0) continue;
        const r = u32(at(R, u32(S - 8), 0x009761a0, u32(D + 8 * k), m.u16(u32(p + 4))));
        const dy = m.u16(u32(r + 6)), dd = m.u16(u32(r + 4));
        m.w16(u32(TMP + 6), dy);
        m.w16(u32(TMP + 4), dd);
        const yr = year & 0xffff;
        if (dy < yr || dy >= yr + 2) continue;
        const slot = u32(((((dy - yr) * 0x16e + i16(dd)) << 4) + t + 0x614));
        at(R, u32(S - 0xc), 0x007cf450, slot, u32(S + 0x14), 1);
      }
    }
    m.w16(u32(t + 0x33d4), year);
    at(R, u32(S - 0x14), 0x00a3ffce, 0, D, 8, 3, 0x0066e100);
  });

  // -- NATIONAL_TEAMS::load (0080cd50) --------------------------------------------------
  // 00789fc0 (n): make room for n pointers in the array this (+4 block,
  // +8 count, +0xc room): nothing when the count is above n (signed); n 0
  // clears it (vf +0x18 with 1, 1); else room = n and the block grown
  // (00401050, n * 4 bytes).
  def(0x00789fc0, 1, null, (R, t, n) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    if ((m.u32(u32(t + 8)) | 0) > (n | 0)) return;
    if (n === 0) { vat(R, u32(E - 0x10), t, 0x18, 1, 1); return; }
    m.w32(u32(t + 0xc), n);
    m.w32(u32(t + 4), at(R, u32(E - 0x10), 0x00401050, 0x00eecc70, m.u32(u32(t + 4)), u32(n * 4)));
  });
  // 008b8c60 (folder; ecx not read): the member named at 00c41578 opened (version
  // 1) and closed again, nothing read. Cannot open: an error line, the
  // stream closed, false. Else closed twice, true.
  def(0x008b8c60, 1, 'u8', (R, _t, folder) => {
    const E = R.sp, S = u32(E - 0x488);
    const FS = u32(S + 0x40), NAME = u32(S + 4);
    at(R, u32(S - 4), FS_CTOR, FS);
    if (!openMember(R, S, FS, NAME, folder, 0x00c41578, TYPE_DAT, 1)) {
      at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00c41548, 0);
      closeAgain(R, u32(S - 4), FS);
      return 0;
    }
    at(R, u32(S - 4), FS_CLOSE, FS);
    closeAgain(R, u32(S - 4), FS);
    return 1;
  });
  // 0080cd50 NATIONAL_TEAMS::load (folder): the member named at 00c288cc.
  // Cannot open: an error line, the stream closed, false. A u32 count
  // (00789fc0 makes room in this's array): 0xc-byte records u16 (009741e0)
  // and two team references +4, +8 (0073bf10), appended to this (vf +4).
  // A u16 count: the array at +0x14 cleared when it is 0, else given room
  // for it, unless its count (+8, i16) is above it; then 0xc-byte records
  // of a database reference (0073bbe0) and a date at +4 (vf +0x10),
  // appended to +0x14. Version 2 or more (stream +0x42a): a u8 count of
  // dates (8 bytes, vf +0x10) appended to the array at +0x28. The stream
  // closed; 008b8c60 on +0x24 with the folder; +0x10 = the competition with
  // id 0x1bf7a (00404230 on the container at 00d54ee0); closed again, true.
  // A failed u32 / u16 record read or team reference destroys the stream;
  // any other failure (new gave 0 included) closes it again; both false.
  def(0x0080cd50, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4a8);
    t = u32(t);
    const FS = u32(S + 0x24), NAME = u32(S + 0x460), N = u32(S + 0x18), N2 = u32(S + 0x14), N3 = u32(S + 0x13);
    m.w32(u32(S + 0x1c), t);
    at(R, u32(S - 4), FS_CTOR, FS);
    if (!openMember(R, S, FS, NAME, folder, 0x00c288cc)) {
      at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00c288dc, 0);
      closeAgain(R, u32(S - 4), FS);
      return 0;
    }
    const destroy = () => { at(R, u32(S - 4), FS_DTOR, FS); return 0; };
    const close = () => { closeAgain(R, u32(S - 4), FS); return 0; };
    if ((at(R, u32(S - 8), RD_U32, FS, N) & 0xff) === 0) return destroy();
    at(R, u32(S - 8), 0x00789fc0, t, m.u32(N));
    for (let k = 0; k < (m.u32(N) | 0); k++) {
      const o = newObj(R, u32(S - 8), 0xc);
      if (!o) return close();
      if ((at(R, u32(S - 8), RD_U16B, FS, o) & 0xff) === 0) return destroy();
      if ((at(R, u32(S - 0xc), 0x0073bf10, DB, u32(o + 4), FS) & 0xff) === 0) return destroy();
      if ((at(R, u32(S - 0xc), 0x0073bf10, DB, u32(o + 8), FS) & 0xff) === 0) return destroy();
      vat(R, u32(S - 8), t, 4, o);
    }
    if ((at(R, u32(S - 8), RD_U16, FS, N2) & 0xff) === 0) return close();
    const a = u32(t + 0x14);
    let n2 = i16(m.u16(N2));
    if (!(i16(m.u16(u32(a + 8))) > n2)) {
      if (n2 === 0) vat(R, u32(S - 0xc), a, 0x18, 1, 1);
      else {
        m.w16(u32(a + 0xc), n2);
        m.w32(u32(a + 4), at(R, u32(S - 0xc), 0x00401050, 0x00eecc70, m.u32(u32(a + 4)), u32(n2 * 4)));
      }
    }
    for (let k = 0; i16(k) < i16(m.u16(N2)); k = (k + 1) & 0xffff) {
      const o = newObj(R, u32(S - 8), 0xc);
      if (!o) return close();
      m.w32(u32(o + 4), 0x00ab53bc);
      m.w16(u32(o + 0xa), 0x76c);
      m.w16(u32(o + 8), 0);
      if ((at(R, u32(S - 0xc), 0x0073bbe0, DB, o, FS) & 0xff) === 0) return close();
      if ((vat(R, u32(S - 8), u32(o + 4), 0x10, FS) & 0xff) === 0) return close();
      vat(R, u32(S - 8), a, 4, o);
    }
    if (m.u16(u32(FS + 0x42a)) >= 2) {
      at(R, u32(S - 8), RD_U8, FS, N3);
      for (let k = 0; i8(k) < i8(m.u8(N3)); k = (k + 1) & 0xff) {
        const o = newObj(R, u32(S - 8), 8);
        if (!o) return close();
        m.w32(o, 0x00ab53bc);
        m.w16(u32(o + 6), 0x76c);
        m.w16(u32(o + 4), 0);
        if ((vat(R, u32(S - 8), o, 0x10, FS) & 0xff) === 0) return close();
        vat(R, u32(S - 8), u32(t + 0x28), 4, o);
      }
    }
    at(R, u32(S - 4), FS_CLOSE, FS);
    if ((at(R, u32(S - 8), 0x008b8c60, u32(t + 0x24), folder) & 0xff) === 0) return close();
    m.w32(u32(t + 0x10), at(R, u32(S - 8), 0x00404230, m.u32(0x00d54ee0), 0x1bf7a));
    closeAgain(R, u32(S - 4), FS);
    return 1;
  });

  // -- small arrays used by the part loads -----------------------------------------------
  const grow = (R, sp, a, bytes) => R.m.w32(u32(a + 4), at(R, sp, 0x00401050, 0x00eecc70, R.m.u32(u32(a + 4)), u32(bytes)));
  // 007c3f20 (item): append to a pointer array with u16 count (+8) and
  // room (+0xc), grown by 0x14 when full. Returns the new count - 1.
  def(0x007c3f20, 1, 'u32', (R, a, item) => {
    const m = R.m, E = R.sp;
    a = u32(a);
    const room = m.u16(u32(a + 0xc));
    if (m.u16(u32(a + 8)) === room) {
      m.w16(u32(a + 0xc), room + 0x14);
      grow(R, u32(E - 0x10), a, i16(room + 0x14) * 4);
    }
    m.w32(u32(m.u32(u32(a + 4)) + 4 * i16(m.u16(u32(a + 8)))), item);
    m.w16(u32(a + 8), m.u16(u32(a + 8)) + 1);
    return u32(i16(m.u16(u32(a + 8))) - 1);
  });
  // 0073a7f0 (item): the same with u32 count (+8) and room (+0xc), grown
  // by 0x32.
  def(0x0073a7f0, 1, 'u32', (R, a, item) => {
    const m = R.m, E = R.sp;
    a = u32(a);
    const room = m.u32(u32(a + 0xc));
    if (m.u32(u32(a + 8)) === room) {
      m.w32(u32(a + 0xc), u32(room + 0x32));
      grow(R, u32(E - 0x10), a, u32((room + 0x32) * 4));
    }
    m.w32(u32(m.u32(u32(a + 4)) + 4 * m.u32(u32(a + 8))), item);
    const n = u32(m.u32(u32(a + 8)) + 1);
    m.w32(u32(a + 8), n);
    return u32(n - 1);
  });
  // 007cf560 (n, clear): resize an array of 6-byte items (+4 block, +8
  // i16 count) to n items (00401050); with clear set, the items from the
  // count to n are zeroed (a negative difference would make the
  // original's rep stos run away: not modelled, it throws).
  def(0x007cf560, 2, null, (R, a, n, clear) => {
    const m = R.m, E = R.sp;
    a = u32(a);
    const k = i16(n);
    grow(R, u32(E - 0x18), a, k * 6);
    if (clear & 0xff) {
      const c = i16(m.u16(u32(a + 8)));
      const d = k - c;
      if (d < 0) throw new Error('007cf560: shrinking with clear (the original runs away)');
      if (d) m.fill(u32(m.u32(u32(a + 4)) + c * 6), d * 6, 0);
    }
  });
  // 007cf520 (dword, word): append a 6-byte item to such an array
  // (room for count + 1 first, 007cf560 without clearing). Returns the
  // new count - 1.
  def(0x007cf520, 2, 'u32', (R, a, w, h) => {
    const m = R.m, E = R.sp;
    a = u32(a);
    at(R, u32(E - 0x10), 0x007cf560, a, (m.u16(u32(a + 8)) + 1) & 0xffff, 0);
    const e = u32(m.u32(u32(a + 4)) + 6 * i16(m.u16(u32(a + 8))));
    m.w32(e, w);
    m.w16(u32(e + 4), h);
    m.w16(u32(a + 8), m.u16(u32(a + 8)) + 1);
    return u32(i16(m.u16(u32(a + 8))) - 1);
  });
  // 00985780 (a, flag): 007ffc20 (a, flag); with flag's low byte set the
  // u16 at +0xc is cleared too.
  def(0x00985780, 2, null, (R, t, x, flag) => {
    const E = R.sp;
    at(R, u32(E - 0x14), 0x007ffc20, t, x, flag);
    if (flag & 0xff) R.m.w16(u32(t + 0xc), 0);
  });

  // -- the head of COMP_MANAGER::load: the major fixture dates (007ced10) ----------------
  // 007ce6e0 (stream): one 0x18-byte record: u16 +0 (009741e0), u8 +2,
  // u16 +4, u16 +6, a database reference +8 (0073bbe0), u32 +0xc, u32
  // +0x10, u8 +0x14. Returns 1.
  def(0x007ce6e0, 1, 'u8', (R, t, s) => {
    const E = R.sp, sp = u32(E - 0x10);
    t = u32(t);
    at(R, sp, RD_U16B, s, t);
    at(R, sp, RD_U8, s, u32(t + 2));
    at(R, sp, RD_U16, s, u32(t + 4));
    at(R, sp, RD_U16, s, u32(t + 6));
    at(R, u32(E - 0x14), 0x0073bbe0, DB, u32(t + 8), s);
    at(R, sp, RD_U32, s, u32(t + 0xc));
    at(R, sp, RD_U32, s, u32(t + 0x10));
    at(R, sp, RD_U8, s, u32(t + 0x14));
    return 1;
  });
  // 007ced10 (stream; this: a stream helper whose +4 is the array): a u16
  // count read into the stream argument's own slot (false when it fails),
  // then that many 0x18-byte records (007ce6e0) appended to the array (vf
  // +4). new giving 0 or a failed record: false at once.
  def(0x007ced10, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    if ((at(R, u32(E - 0x10), RD_U16, s, u32(E + 4)) & 0xff) === 0) return 0;
    for (let k = 0; i16(k) < i16(m.u16(u32(E + 4))); k = (k + 1) & 0xffff) {
      const o = newObj(R, u32(E - 0x18), 0x18);
      if (!o) return 0;
      if ((at(R, u32(E - 0x18), 0x007ce6e0, o, s) & 0xff) === 0) return 0;
      vat(R, u32(E - 0x18), m.u32(u32(t + 4)), 4, o);
    }
    return 1;
  });

  // -- the fixtures: 007da1e0 and what it runs -----------------------------------------------
  // msvcr71 sprintf (narrow) for the formats used here: literal bytes
  // and plain %d / %ld / %u conversions (anything else is not modelled: it throws, as
  // tools/game-oracle/crtfmt.py does for an unmodelled conversion). In
  // the oracle sprintf is a Python stand-in whose reads the read check
  // does not see, so the format is read here through GameMem.read, which
  // the read log (src/test/game-trace.js) does not count either.
  function sprintfD(R, buf, fmt, ...args) {
    const m = R.m;
    const out = [];
    let k = 0;
    const b = a => m.read(u32(a), 1)[0];
    for (let p = u32(fmt), c; (c = b(p)); p = u32(p + 1)) {
      if (c !== 0x25) { out.push(c); continue; }
      // %d, or %ld (the same on this target)
      const l = b(u32(p + 1)) === 0x6c ? 1 : 0;
      const d = b(u32(p + 1 + l));
      if (d !== 0x64 && d !== 0x75) throw new Error('sprintf: conversion %' + String.fromCharCode(d) + ' not modelled');
      const v = args[k++];
      for (const ch of String(d === 0x75 ? u32(v) : v | 0)) out.push(ch.charCodeAt(0));
      p = u32(p + 1 + l);
    }
    out.forEach((x, i) => m.w8(u32(buf + i), x));
    m.w8(u32(buf + out.length), 0);
    return out.length;
  }
  // 007b24f0 (+J2: FIXTURE's constructor): vftable 00ae4b00, a SI_DATE at
  // +0x24 (vftable 00add61c, day 0 year 1900, flag +0x2c 0), a short date
  // at +0x30, three money words +0x54 / +0x58 / +0x5c (7500, 6250, 1250),
  // the references cleared and the five "none" bytes 0xff. Returns this.
  def(0x007b24f0, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w32(t, 0x00ae4b00);
    m.w16(u32(t + 0x28), 0);
    m.w32(u32(t + 0x24), 0x00add61c);
    m.w8(u32(t + 0x2c), 0);
    m.w16(u32(t + 0x2a), 0x76c);
    m.w16(u32(t + 0x36), 0x76c);
    m.w32(u32(t + 0x30), 0x00ab53bc);
    m.w16(u32(t + 0x34), 0);
    m.w32(u32(t + 0x54), 0x1d4c);
    m.w32(u32(t + 0x58), 0x186a);
    m.w32(u32(t + 0x5c), 0x4e2);
    for (const o of [4, 8, 0x10, 0x18, 0x20, 0x3c, 0x40, 0x44]) m.w32(u32(t + o), 0);
    for (const o of [0xc, 0x15, 0x1d, 0x4e, 0x4f, 0x51]) m.w8(u32(t + o), 0);
    for (const o of [0x14, 0x1c, 0x48, 0x49, 0x4a]) m.w8(u32(t + o), 0xff);
    m.w16(u32(t + 0x38), 0);
    m.w16(u32(t + 0x4c), 0);
    m.w8(u32(t + 0x50), 1);
    return t;
  });
  // 007d7600 (+J2: a fixture list's constructor; parent): counters +0x5c8
  // / +0x5cc / +0x5d0 / u16 +0x5c4 cleared. With a parent: +0x5c0 =
  // parent, +0x5bc = 0, u16 +0x5ba = 0, +0x5b8 = 0. Without: +0x5bc = 1,
  // +0x5c0 = 0, the global byte 00d55468 = 0, the block at 00d25c3c freed
  // (msvcr71 free) and cleared, 00d25c40 = 0, 00d25c34 / 00d25c35 = 0xff,
  // u16 +0x5ba = 0, +0x5b8 = 0. Returns this.
  def(0x007d7600, 1, 'u32', (R, t, parent) => {
    const m = R.m;
    t = u32(t); parent = u32(parent);
    m.w32(u32(t + 0x5c8), 0); m.w32(u32(t + 0x5cc), 0); m.w32(u32(t + 0x5d0), 0);
    m.w16(u32(t + 0x5c4), 0);
    if (parent) {
      m.w32(u32(t + 0x5c0), parent);
      m.w8(u32(t + 0x5bc), 0);
    } else {
      m.w8(u32(t + 0x5bc), 1);
      m.w32(u32(t + 0x5c0), 0);
      m.w8(0x00d55468, 0);
      const b = m.u32(0x00d25c3c);
      if (b) { R.free(b); m.w32(0x00d25c3c, 0); }
      m.w8(0x00d25c40, 0);
      m.w8(0x00d25c34, 0xff);
      m.w8(0x00d25c35, 0xff);
    }
    m.w16(u32(t + 0x5ba), 0);
    m.w8(u32(t + 0x5b8), 0);
    return t;
  });
  // 007b4600 (FIXTURE vf2, stream): the fixture's fields in file order:
  // a database reference +4 (0073bbe0; 0 when it fails), a reference by
  // index +8 (00548860, container 00d54f20), u8 +0xc, a team +0x10
  // (0073bf10), u8 +0x14, u8 +0x15, a team +0x18, u8 +0x1c, u8 +0x1d, the
  // dates +0x24 and +0x30 (vf +0x10), u16 +0x38 (009741e0), a person +0x20
  // (00741360), three references by index +0x3c / +0x40 / +0x44 (00468500,
  // container 00d54f28), u8 +0x48 / +0x49 / +0x4a, u16 +0x4c (009741e0),
  // u8 +0x4e / +0x4f / +0x50 / +0x51, u16 +0x60, u32 +0x54 / +0x58 /
  // +0x5c. The answers are not looked at; returns 1.
  def(0x007b4600, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, sp = u32(E - 0x14);
    t = u32(t);
    if ((at(R, u32(E - 0x18), 0x0073bbe0, DB, u32(t + 4), s) & 0xff) === 0) m.w32(u32(t + 4), 0);
    at(R, u32(E - 0x1c), 0x00548860, DB, u32(t + 8), s, m.u32(0x00d54f20));
    at(R, sp, RD_U8, s, u32(t + 0xc));
    at(R, u32(E - 0x18), 0x0073bf10, DB, u32(t + 0x10), s);
    at(R, sp, RD_U8, s, u32(t + 0x14));
    at(R, sp, RD_U8, s, u32(t + 0x15));
    at(R, u32(E - 0x18), 0x0073bf10, DB, u32(t + 0x18), s);
    at(R, sp, RD_U8, s, u32(t + 0x1c));
    at(R, sp, RD_U8, s, u32(t + 0x1d));
    vat(R, sp, u32(t + 0x24), 0x10, s);
    vat(R, sp, u32(t + 0x30), 0x10, s);
    at(R, sp, RD_U16B, s, u32(t + 0x38));
    at(R, u32(E - 0x18), 0x00741360, DB, u32(t + 0x20), s);
    for (const o of [0x3c, 0x40, 0x44]) at(R, u32(E - 0x1c), 0x00468500, DB, u32(t + o), s, m.u32(0x00d54f28));
    for (const o of [0x48, 0x49, 0x4a]) at(R, sp, RD_U8, s, u32(t + o));
    at(R, sp, RD_U16B, s, u32(t + 0x4c));
    for (const o of [0x4e, 0x4f, 0x50, 0x51]) at(R, sp, RD_U8, s, u32(t + o));
    at(R, sp, RD_U16, s, u32(t + 0x60));
    for (const o of [0x54, 0x58, 0x5c]) at(R, sp, RD_U32, s, u32(t + o));
    return 1;
  });
  // 007b4790 (RESULT vf2, stream): u32 +0x64, twelve u8 +0x68..+0x6d and
  // +0x6e..+0x73, then the fixture part (007b4600). Returns its al.
  def(0x007b4790, 1, 'u8', (R, t, s) => {
    const E = R.sp, sp = u32(E - 0x14);
    t = u32(t);
    at(R, sp, RD_U32, s, u32(t + 0x64));
    for (let k = 0; k < 12; k++) at(R, sp, RD_U8, s, u32(t + 0x68 + k));
    return at(R, sp, 0x007b4600, t, s);
  });
  // 007da030 (n): this's u16 +0x5ba = n. When +0x5bc is set (the top
  // list): 00d55468 = 00d25c40, a 0x5d4-byte child list (007d7600 with
  // this as parent) at +0x5c0 and 007da030 on it with u16(n + 1). Then
  // 0x16e day slots from this: each a block of i8(00d55468) pointers, each
  // pointing at a 0x10-byte entry (vftable 00c26578, fields cleared).
  def(0x007da030, 1, null, (R, t, n) => {
    const m = R.m, E = R.sp, sp = u32(E - 0x18);
    t = u32(t);
    m.w16(u32(t + 0x5ba), n);
    if (m.u8(u32(t + 0x5bc)) !== 0) {
      m.w8(0x00d55468, m.u8(0x00d25c40));
      const raw = newObj(R, sp, 0x5d4);
      const c = raw ? u32(at(R, sp, 0x007d7600, raw, t)) : 0;
      m.w32(u32(t + 0x5c0), c);
      notNull(c, '007da030');
      at(R, sp, 0x007da030, c, (m.u16(u32(t + 0x5ba)) + 1) & 0xffff);
    }
    for (let d = 0, q = t; d < 0x16e; d++, q = u32(q + 4)) {
      m.w32(q, newObj(R, sp, u32(i8(m.u8(0x00d55468)) << 2)));
      for (let k = 0; i16(k) < i8(m.u8(0x00d55468)); k = (k + 1) & 0xffff) {
        const o = newObj(R, sp, 0x10);
        if (o) {
          m.w32(u32(o + 4), 0);
          m.w16(u32(o + 8), 0);
          m.w16(u32(o + 0xc), 0);
          m.w32(o, 0x00c26578);
        }
        m.w32(u32(m.u32(q) + 4 * i16(k)), o);
      }
    }
  });
  // 007d5c20 (nested): read this fixture list's member (a FOLDER from
  // 00eee4e0, the name printed by sprintf from the format at 00c263f0 and
  // u16 +0x5ba, file type 00ab6258). Cannot open: TRUE (the folder freed,
  // the stream closed). Version 2 or more: a u8 and a u32 skipped (either
  // failing: false). Then tagged records until the tag byte 0xff: tag <
  // 0 or >= 00d25c40 sets a "bad tag" flag; a u8 kind: non-zero a
  // 0x74-byte RESULT (007b24f0 then the RESULT fields), zero a 0x64-byte
  // FIXTURE; its vf +8 reads it (false ends the load). With the bad-tag
  // flag the tag is recomputed (the two teams' vf +0x18 through +0x10 /
  // +0x18 -> +0x1c; 007af630's byte +0x2c, else 00d25c34; not reached on
  // the saves seen). A tag below 00d25c40 files the record when its
  // competition (+4) answers vf +0x1c(0): appended (vf +4) to the slot
  // this[i16 +0x28][tag], and counted; else a "lost" flag is set. A failed
  // tag read ends the loop as if the stream ended (true path). After the
  // 0xff tag, a u32 must equal the count (else an error line; false).
  // +0x5b8 = 1; the stream closed; with nested set and a child list
  // (+0x5bc, +0x5c0) that is read too (007d5c20(0)). The folder freed and
  // the stream destroyed; true.
  def(0x007d5c20, 1, 'u8', (R, t, nested) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4c4);
    t = u32(t);
    const FS = u32(S + 0x7c), FOLDER = u32(S + 0x18), NAME = u32(S + 0x2c), BUF = u32(S + 0x68), TAG = u32(S + 0x10);
    at(R, u32(S - 4), FS_CTOR, FS);
    at(R, u32(S - 8), 0x009800e0, FOLDER, 0x00eee4e0);
    at(R, u32(S - 8), SET_NAME, NAME, 0x00ab6849);
    m.w8(u32(S + 0x11), 0);
    at(R, u32(S - 8), 0x009824d0, 0, m.u8(0x00d0d309));
    m.w32(u32(S - 8), m.u16(u32(t + 0x5ba)));
    m.w32(u32(S - 0xc), 0x00c263f0);
    m.w32(u32(S - 0x10), BUF);
    m.w8(u32(S + 0x12), 0);
    sprintfD(R, BUF, 0x00c263f0, m.u16(u32(t + 0x5ba)));
    at(R, u32(S - 8), 0x00981560, NAME, BUF);
    m.w32(u32(S - 4), 0); m.w32(u32(S - 8), 0); m.w32(u32(S - 0xc), 3);
    const ft = u32(S - 0x1c);
    m.w8(u32(t + 0x5b8), 0);
    m.w32(u32(S + 0x14), ft);
    m.w32(ft, VT_FILE_TYPE0);
    m.w32(ft, VT_FILE_TYPE);
    at(R, u32(S - 0x24), FT_INIT, ft, 0x00ab6258);
    m.w32(u32(S - 0x24), FOLDER); m.w32(u32(S - 0x20), NAME);
    let ok;
    { const sp = R.sp; R.sp = u32(S - 0x28); try { ok = R.call(FS_OPEN, FS, FOLDER, NAME, ft, 3, 0, 0) & 0xff; } finally { R.sp = sp; } }
    const freeFolder = () => { m.w32(NAME, VT_FILE_TYPE0); at(R, u32(S - 4), 0x0097f700, FOLDER); };
    if (!ok) {
      freeFolder();
      closeAgain(R, u32(S - 4), FS);
      return 1;
    }
    const fail = () => { freeFolder(); at(R, u32(S - 4), FS_DTOR, FS); return 0; };
    if (m.u16(u32(FS + 0x42a)) >= 2) {
      if ((at(R, u32(S - 8), RD_U8, FS, u32(S + 0x27)) & 0xff) === 0) return fail();
      if ((at(R, u32(S - 8), RD_U32, FS, u32(S + 0x28)) & 0xff) === 0) return fail();
    }
    let count = 0, tag;
    if ((at(R, u32(S - 8), RD_U8, FS, TAG) & 0xff) === 0) { tag = 0; m.w8(TAG, 0); } else {
      for (;;) {
        tag = m.u8(TAG);
        if (tag === 0xff) break;
        if (!(i8(tag) >= 0 && i8(tag) < i8(m.u8(0x00d25c40))) && m.u8(u32(S + 0x11)) === 0) m.w8(u32(S + 0x11), 1);
        if ((at(R, u32(S - 8), RD_U8, FS, u32(S + 0x13)) & 0xff) === 0) return fail();
        let o;
        if (m.u8(u32(S + 0x13)) !== 0) {
          o = newObj(R, u32(S - 8), 0x74);
          m.w32(u32(S + 0x14), o);
          if (o) {
            at(R, u32(S - 4), 0x007b24f0, o);
            m.w32(o, 0x00beeff8);
            for (const k of [0x6c, 0x6b, 0x6a, 0x69, 0x68]) m.w8(u32(o + k), 0xff);
            m.w8(u32(o + 0x6d), 0);
            for (const k of [0x72, 0x71, 0x70, 0x6f, 0x6e]) m.w8(u32(o + k), 0xff);
            m.w8(u32(o + 0x73), 0);
            m.w32(u32(o + 0x64), 0xffffffff);
          }
        } else {
          o = newObj(R, u32(S - 8), 0x64);
          m.w32(u32(S + 0x14), o);
          if (o) at(R, u32(S - 4), 0x007b24f0, o);
        }
        notNull(o, '007d5c20');
        if ((vat(R, u32(S - 8), o, 8, FS) & 0xff) === 0) return fail();
        if (m.u8(u32(S + 0x11)) !== 0) {
          let v = m.u8(0x00d25c34);
          if ((vat(R, u32(S - 4), m.u32(u32(m.u32(u32(o + 0x10)) + 0x1c)), 0x18) & 0xff) !== 0 &&
              (vat(R, u32(S - 4), m.u32(u32(m.u32(u32(o + 0x18)) + 0x1c)), 0x18) & 0xff) !== 0) {
            v = m.u8(u32(u32(at(R, u32(S - 4), 0x007af630, o)) + 0x2c));
          }
          m.w8(TAG, v);
        }
        if (i8(m.u8(TAG)) < i8(m.u8(0x00d25c40))) {
          const c = m.u32(u32(o + 4));
          if (c !== 0 && (vat(R, u32(S - 8), c, 0x1c, 0) & 0xff) !== 0) {
            const row = m.u32(u32(t + 4 * i16(m.u16(u32(o + 0x28)))));
            const slot = m.u32(u32(row + 4 * i8(m.u8(TAG))));
            vat(R, u32(S - 8), slot, 4, o);
            count++;
          } else if (m.u8(u32(S + 0x12)) === 0) m.w8(u32(S + 0x12), 1);
        }
        if ((at(R, u32(S - 8), RD_U8, FS, TAG) & 0xff) === 0) { tag = 0; m.w8(TAG, 0); break; }
      }
    }
    m.w8(u32(t + 0x5b8), 1);
    if (tag === 0xff) {
      if ((at(R, u32(S - 8), RD_U32, FS, u32(S + 0x14)) & 0xff) === 0) return fail();
      if (m.u32(u32(S + 0x14)) !== u32(count)) {
        at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00c263d4, 0);
        return fail();
      }
    }
    at(R, u32(S - 4), FS_CLOSE, FS);
    if ((nested & 0xff) && m.u8(u32(t + 0x5bc)) && m.u32(u32(t + 0x5c0))) {
      if ((at(R, u32(S - 8), 0x007d5c20, m.u32(u32(t + 0x5c0)), 0) & 0xff) === 0) return fail();
    }
    freeFolder();
    at(R, u32(S - 4), FS_DTOR, FS);
    return 1;
  });
  // 007da1e0 (folder): the member named at 00c2650c. Cannot open: the
  // stream closed, false. Else the counts: 00d55468 = 00d25c40, u8
  // 00d25c34, u8 00d25c35, u16 00d5546c; the stream closed; the day slots
  // built (007da030 with the u16 at 00d54f9e); the fixture list read
  // (007d5c20(0)) and, when there is a child list (+0x5c0), that one too.
  // A failed list read destroys the stream: false. True.
  def(0x007da1e0, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4a4);
    t = u32(t);
    const FS = u32(S + 0x5c), NAME = u32(S + 0x20);
    at(R, u32(S - 4), FS_CTOR, FS);
    m.w32(u32(S + 0x10), 0x00c2638c);
    m.w32(u32(S + 8), 0x00c263c8);
    m.w32(u32(S + 0xc), 0x00d25c38);
    const ok = openMember(R, S, FS, NAME, folder, 0x00c2650c);
    m.w32(NAME, VT_FILE_TYPE0);
    if (!ok) { closeAgain(R, u32(S - 4), FS); return 0; }
    m.w8(0x00d55468, m.u8(0x00d25c40));
    at(R, u32(S - 8), RD_U8, FS, 0x00d25c34);
    at(R, u32(S - 8), RD_U8, FS, 0x00d25c35);
    at(R, u32(S - 8), RD_U16, FS, 0x00d5546c);
    at(R, u32(S - 4), FS_CLOSE, FS);
    at(R, u32(S - 8), 0x007da030, t, m.u16(0x00d54f9e));
    const destroy = () => { at(R, u32(S - 4), FS_DTOR, FS); return 0; };
    if ((at(R, u32(S - 8), 0x007d5c20, t, 0) & 0xff) === 0) return destroy();
    const c = m.u32(u32(t + 0x5c0));
    if (c !== 0 && (at(R, u32(S - 8), 0x007d5c20, c, 0) & 0xff) === 0) return destroy();
    at(R, u32(S - 4), FS_DTOR, FS);
    return 1;
  });

  // -- 007cd5a0: the player stats part load -------------------------------------------
  // 007c88c0: a constant size (0x160)
  def(0x007c88c0, 0, 'u32', () => 0x160);
  // 00722050 (ecx: object): a dynamic cast (00a40114, cdecl) of the object
  // to the type described at 00d1f900, from 00d0b6d4.
  def(0x00722050, 0, 'u32', (R, o) => u32(at(R, u32(R.sp - 0x18), 0x00a40114, null, u32(o), 0, 0x00d0b6d4, 0x00d1f900, 0)));
  // 007d0a30 (pointer array vf +4, item): full (count +8 equals capacity
  // +0xc) -> capacity + 100 and the block resized (00401050 on the
  // allocator object 00eecc70, to capacity * 4 bytes); the item stored at
  // the count, which goes up by one. Returns the item's index.
  def(0x007d0a30, 1, 'u32', (R, a, item) => {
    const m = R.m, E = R.sp;
    a = u32(a);
    const cap = m.u32(u32(a + 0xc));
    if (m.u32(u32(a + 8)) === cap) {
      const c = u32(cap + 0x64);
      m.w32(u32(a + 0xc), c);
      m.w32(u32(a + 4), at(R, u32(E - 0x10), 0x00401050, 0x00eecc70, m.u32(u32(a + 4)), u32(c << 2)));
    }
    const n = m.u32(u32(a + 8));
    m.w32(u32(m.u32(u32(a + 4)) + n * 4), item);
    m.w32(u32(a + 8), u32(n + 1));
    return n;
  });
  // 007c8830 (PLAYER_STATS_INFO, clear): the six stats pointers at +0xc
  // deleted (vf +0 with 1) and cleared; u32 +0x24 and u8 +0x28 cleared.
  def(0x007c8830, 0, null, (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    for (let k = 0; k < 6; k++) {
      const q = u32(t + 0xc + 4 * k), o = m.u32(q);
      if (o) vat(R, u32(E - 0x14), o, 0, 1);
      m.w32(q, 0);
    }
    m.w32(u32(t + 0x24), 0);
    m.w8(u32(t + 0x28), 0);
  });
  // 007ca740 (PLAYER_STATS_INFO constructor, source): ids +4 and +8 = -1,
  // the six pointers +0xc..+0x20 cleared (any set one deleted first), the
  // five bytes +0x24..+0x28 cleared. With a source: when its virtual base
  // (+4) has a 007ce5c0 object, +4 = that object's +8. Returns this.
  def(0x007ca740, 1, 'u32', (R, t, src) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c);
    t = u32(t); src = u32(src);
    m.w32(t, 0x00c24c80);
    m.w32(u32(t + 8), 0xffffffff);
    for (let k = 0; k < 6; k++) m.w32(u32(t + 0xc + 4 * k), 0);
    m.w32(u32(t + 0x24), 0xffffffff);
    m.w8(u32(t + 0x28), 0xff);
    m.w32(u32(t + 4), 0xffffffff);
    m.w32(u32(t + 8), 0xffffffff);
    for (let k = 0; k < 6; k++) {
      const q = u32(t + 0xc + 4 * k), o = m.u32(q);
      if (o) vat(R, u32(S - 8), o, 0, 1);
      m.w32(q, 0);
    }
    m.w32(u32(t + 0x24), 0);
    m.w8(u32(t + 0x28), 0);
    if (src) {
      const vb = () => u32(src + 4 + m.u32(u32(m.u32(u32(src + 4)) + 4)));
      if (at(R, u32(S - 4), 0x007ce5c0, vb())) {
        const o = u32(at(R, u32(S - 4), 0x007ce5c0, vb()));
        m.w32(u32(t + 4), m.u32(u32(o + 8)));
      }
    }
    return t;
  });
  // 007c7d00 (stats record vf +8, stream): 28 u16 at +4..+0x3a; before
  // save version 3 (00d24fbc) the last is not read but cleared. False on a
  // failed read.
  def(0x007c7d00, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    for (let k = 0; k < 0x1c; k++) {
      if (m.u16(0x00d24fbc) < 3 && k === 0x1b) { m.w16(u32(t + 0x3a), 0); continue; }
      if ((at(R, u32(E - 0x14), RD_U16, s, u32(t + 4 + 2 * k)) & 0xff) === 0) return 0;
    }
    return 1;
  });
  // 007ca810 (PLAYER_STATS_INFO vf +8, stream): ids +4 / +8 = -1, cleared
  // (007c8830), u32 +4, u32 +8; six times a u32 flag (into the slot of the
  // pushed ecx): non-zero -> a 0x3c-byte stats record (vftable 00c25594,
  // the rest 0) at +0xc + 4k reads itself (vf +8); five u8 at +0x24;
  // before save version 2, eight u16 read into the stream argument's own
  // slot and dropped. False on any failed read.
  def(0x007ca810, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14);
    t = u32(t); s = u32(s);
    m.w32(u32(t + 4), 0xffffffff);
    m.w32(u32(t + 8), 0xffffffff);
    at(R, u32(S - 4), 0x007c8830, t);
    if ((at(R, u32(S - 8), RD_U32, s, u32(t + 4)) & 0xff) === 0) return 0;
    if ((at(R, u32(S - 8), RD_U32, s, u32(t + 8)) & 0xff) === 0) return 0;
    for (let k = 0; k < 6; k++) {
      if ((at(R, u32(S - 8), RD_U32, s, u32(E - 4)) & 0xff) === 0) return 0;
      if (m.u32(u32(E - 4)) === 0) continue;
      let o = newObj(R, u32(S - 8), 0x3c);
      if (o) {
        m.w32(o, 0x00c25594);
        for (let q = 4; q < 0x3c; q += 4) m.w32(u32(o + q), 0);
      }
      m.w32(u32(t + 0xc + 4 * k), o);
      notNull(o, '007ca810');
      if ((vat(R, u32(S - 8), o, 8, s) & 0xff) === 0) return 0;
    }
    for (let k = 0; k < 5; k++) {
      if ((at(R, u32(S - 8), RD_U8, s, u32(t + 0x24 + k)) & 0xff) === 0) return 0;
    }
    if (m.u16(0x00d24fbc) < 2) {
      for (let k = 0; k < 8; k++) {
        if ((at(R, u32(S - 8), RD_U16, s, u32(E + 4)) & 0xff) === 0) return 0;
      }
    }
    return 1;
  });
  // 007cc3a0 (constructor, 20 stack words: a text pointer, then a 0x3c-
  // byte name and a FILE_TYPE passed by value): the base (00980d00), two
  // names at +0xc and +0x48 (empty at first), a FILE_TYPE at +0x84 (type
  // 00aced9c), +0x98 vftable 00af49a8 with +0x9c, +0xa0, +0xa4 cleared;
  // the text set (0097f770), the file type copied from the argument's +4
  // (0048c9c0), both names set from the name argument, u8 +0xa8 = 0; each
  // name then gets a suffix (the text at 00becf48 / 00becf44 run through
  // 0097cd70 / 0097bb70 on a local text at S+0x14, the result set back,
  // 009817b0); +0x94 = 007c88c0(). The by-value arguments are not
  // destroyed here. Returns this. 007def60 is the same with 008c4690 for
  // the size.
  const statsFile = size => (R, t) => {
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
    m.w32(u32(t + 0x94), at(R, u32(S - 4), size, null));
    at(R, u32(S - 4), 0x0097acb0, L);
    return t;
  };
  def(0x007cc3a0, 20, 'u32', statsFile(0x007c88c0));
  def(0x007def60, 20, 'u32', statsFile(0x008c4690));
  // 007cd5a0 (folder): the member named at 00c256b4. Cannot open: an error
  // line, the stream closed, false. Else the save version (the stream's
  // u16 at S+0x492) set as the current one (00d24fbc); a u32 count (a
  // failed read destroys the stream: false); the array at +0 deleted (vf
  // +0) and a new one made (0x10 bytes, vftable 00c25800); count times a
  // 0x2c-byte PLAYER_STATS_INFO (007ca740(0)) reads itself (vf +8; failed:
  // it is deleted, the stream closed again, false), is appended (vf +4)
  // and fetched back (vf +0x24); its id (+4), unless -1, is looked up in
  // the people container (00d54efc: below its +0x14 in the array at +0xc,
  // else, below the count, in the array at *+0), cast (00722050), and the
  // person's +0x3c = the record. Four u32 at +8..+0x14 (failed: closed
  // again, false). The object at +4 is destroyed (007deec0) and freed;
  // +4 = a new 0xac-byte object (007cc3a0 with the text from 009800e0 on
  // 00eee4e0, a name at 00c2582c and a FILE_TYPE of type 00ab6258, by
  // value), the text freed (0097f700) when it was made (flag S+0x10);
  // version back to 3; the stream closed. True.
  def(0x007cd5a0, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4b0);
    t = u32(t);
    const FS = u32(S + 0x68), NAME = u32(S + 0x2c), N = u32(S + 0x14);
    m.w32(u32(S + 0x10), 0);
    at(R, u32(S - 4), FS_CTOR, FS);
    if (!openMember(R, S, FS, NAME, folder, 0x00c256b4)) {
      at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00c25848, 0);
      closeAgain(R, u32(S - 4), FS);
      return 0;
    }
    m.w16(0x00d24fbc, m.u16(u32(S + 0x492)));
    if ((at(R, u32(S - 8), RD_U32, FS, N) & 0xff) === 0) { at(R, u32(S - 4), FS_DTOR, FS); return 0; }
    if (m.u32(t)) vat(R, u32(S - 8), m.u32(t), 0, 1);
    let a = newObj(R, u32(S - 8), 0x10);
    if (a) {
      m.w32(u32(a + 4), 0); m.w32(u32(a + 8), 0); m.w32(u32(a + 0xc), 0);
      m.w32(a, 0x00c25800);
    }
    m.w32(t, a);
    for (let k = 0; (k | 0) < (m.u32(N) | 0); k++) {
      let o = newObj(R, u32(S - 8), 0x2c);
      m.w32(u32(S + 0x18), o);
      if (o) o = u32(at(R, u32(S - 8), 0x007ca740, o, 0));
      notNull(o, '007cd5a0');
      if ((vat(R, u32(S - 8), o, 8, FS) & 0xff) === 0) {
        vat(R, u32(S - 8), o, 0, 1);
        closeAgain(R, u32(S - 4), FS);
        return 0;
      }
      const ix = vat(R, u32(S - 8), notNull(m.u32(t), '007cd5a0'), 4, o);
      const rec = u32(vat(R, u32(S - 8), m.u32(t), 0x24, ix));
      const id = m.u32(u32(rec + 4));
      let p = 0;
      if (id !== 0xffffffff) {
        let c = m.u32(0x00d54efc);
        if ((id | 0) < (m.u32(u32(c + 0x14)) | 0)) p = vat(R, u32(S - 8), u32(c + 0xc), 0x24, id);
        else {
          c = m.u32(c);
          if ((id | 0) < (m.u32(u32(c + 8)) | 0)) p = vat(R, u32(S - 8), c, 0x24, id);
        }
      }
      const q = u32(at(R, u32(S - 4), 0x00722050, u32(p)));
      if (q) m.w32(u32(q + 0x3c), o);
    }
    for (let k = 0; k < 4; k++) {
      if ((at(R, u32(S - 8), RD_U32, FS, u32(t + 8 + 4 * k)) & 0xff) === 0) {
        closeAgain(R, u32(S - 4), FS);
        return 0;
      }
    }
    const old = m.u32(u32(t + 4));
    if (old) {
      at(R, u32(S - 4), 0x007deec0, old);
      at(R, u32(S - 8), 0x009740b0, null, old);
    }
    const o = newObj(R, u32(S - 8), 0xac);
    m.w32(u32(S + 0x18), o);
    let r = 0;
    if (o) {
      const FT = u32(S - 0x10);
      m.w32(u32(S + 0x10), FT);
      m.w32(FT, VT_FILE_TYPE0);
      m.w32(FT, VT_FILE_TYPE);
      at(R, u32(S - 0x18), FT_INIT, FT, 0x00ab6258);
      const NM = u32(S - 0x4c);
      m.w32(u32(S + 0x1c), NM);
      at(R, u32(S - 0x54), SET_NAME, NM, 0x00c2582c);
      const txt = at(R, u32(S - 0x54), 0x009800e0, u32(S + 0x20), 0x00eee4e0);
      m.w32(u32(S + 0x10), 1);
      r = at(R, u32(S - 0x54), 0x007cc3a0, o, txt);
    }
    m.w32(u32(t + 4), r);
    if (m.u8(u32(S + 0x10)) & 1) at(R, u32(S - 4), 0x0097f700, u32(S + 0x20));
    m.w16(0x00d24fbc, 3);
    closeAgain(R, u32(S - 4), FS);
    return 1;
  });

  // -- 007dfa40: the match stats part load ------------------------------------------
  // The writers below put fields to a stream with 00974400 / 00974410 /
  // 00974440 (u8 / u16 / u32; false on failure). `wr(R, sp, s)` returns a
  // writer whose calls are entered at sp.
  const W8 = 0x00974400, W16 = 0x00974410, W32 = 0x00974440;
  const wr = (R, sp, s) => ({
    b: v => at(R, sp, W8, s, v & 0xff) & 0xff,
    w: v => at(R, sp, W16, s, v & 0xffff) & 0xff,
    d: v => at(R, sp, W32, s, u32(v)) & 0xff,
  });
  // a person by id in the people container (00d54efc): below its +0x14
  // from the array at +0xc, else, below the count, from the array at *+0
  // (vf +0x24); -1 or past the end: 0. Entered at sp.
  function personById(R, sp, id) {
    const m = R.m;
    if (u32(id) === 0xffffffff) return 0;
    let c = m.u32(0x00d54efc);
    if ((id | 0) < (m.u32(u32(c + 0x14)) | 0)) return u32(vat(R, sp, u32(c + 0xc), 0x24, id));
    c = m.u32(c);
    if ((id | 0) < (m.u32(u32(c + 8)) | 0)) return u32(vat(R, sp, c, 0x24, id));
    return 0;
  }
  // a database object reference written (as in 007b2ee0): when the
  // stream's byte +8 is 0, 00414530 on the database; else the object's
  // +8 as a u16, or -1 for none. Entered at sp.
  function refOut(R, sp, s, o) {
    const m = R.m;
    if (m.u8(u32(s + 8)) === 0) return at(R, sp, 0x00414530, DB, o, s);
    return at(R, sp, W16, s, o ? m.u16(u32(o + 8)) : 0xffff);
  }
  // 005ca220 (stream): four u8 at +0..+3, unchecked. True.
  def(0x005ca220, 1, 'u8', (R, t, s) => {
    const w = wr(R, u32(R.sp - 0x10), s), m = R.m;
    for (let k = 0; k < 4; k++) w.b(m.u8(u32(t + k)));
    return 1;
  });
  // 007b1d50 (stream): six u8 at +0..+5, unchecked. True.
  def(0x007b1d50, 1, 'u8', (R, t, s) => {
    const w = wr(R, u32(R.sp - 0x10), s), m = R.m;
    for (let k = 0; k < 6; k++) w.b(m.u8(u32(t + k)));
    return 1;
  });
  // 009ad430 (stream): the three bytes +0..+2 packed into a u16 (the top
  // five bits of each: +2 high, +1, +0 low) and written; its result.
  def(0x009ad430, 1, 'u8', (R, t, s) => {
    const m = R.m;
    t = u32(t);
    const v = ((m.u8(u32(t + 2)) & 0xf8) << 7) | ((m.u8(u32(t + 1)) & 0xf8) << 2) | (m.u8(t) >> 3);
    return at(R, u32(R.sp - 8), W16, s, v & 0xffff) & 0xff;
  });
  // 00995a50 (SI_DATE vf +0xc, stream): u8 +8, then 00975820. Its result.
  def(0x00995a50, 1, 'u8', (R, t, s) => {
    const E = R.sp;
    at(R, u32(E - 0x10), W8, s, R.m.u8(u32(t + 8)));
    return at(R, u32(E - 0x10), 0x00975820, t, s);
  });
  // 007b2ee0 (FIXTURE vf1, stream, flag): writes the fixture, results not
  // looked at: the competition (00738360), the reference +8 (refOut), u8
  // +0xc, team +0x10 and +0x18 (007388a0 with 2 when flag, else 0) each
  // followed by its two u8, the dates +0x24 and +0x30 (vf +0xc), u16 +0x38,
  // a person (+0x20, 0072c4d0), references +0x3c, +0x40, +0x44, u8
  // +0x48..+0x4a, u16 +0x4c, u8 +0x4e..+0x51, u16 +0x60, u32 +0x54..+0x5c.
  // True.
  def(0x007b2ee0, 2, 'u8', (R, t, s, flag) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    const w = wr(R, u32(E - 0x10), s), w2 = wr(R, u32(E - 0x14), s);
    at(R, u32(E - 0x10), 0x00738360, DB, m.u32(u32(t + 4)), s);
    refOut(R, u32(E - 0x10), s, m.u32(u32(t + 8)));
    w2.b(m.u8(u32(t + 0xc)));
    const b = (flag & 0xff) ? 2 : 0;
    at(R, u32(E - 0x20), 0x007388a0, DB, m.u32(u32(t + 0x10)), s, b, 0);
    w2.b(m.u8(u32(t + 0x14)));
    w2.b(m.u8(u32(t + 0x15)));
    at(R, u32(E - 0x20), 0x007388a0, DB, m.u32(u32(t + 0x18)), s, b, 0);
    w2.b(m.u8(u32(t + 0x1c)));
    w2.b(m.u8(u32(t + 0x1d)));
    vat(R, u32(E - 0x14), u32(t + 0x24), 0xc, s);
    vat(R, u32(E - 0x14), u32(t + 0x30), 0xc, s);
    w2.w(m.u16(u32(t + 0x38)));
    at(R, u32(E - 0x1c), 0x0072c4d0, DB, m.u32(u32(t + 0x20)), s, 0);
    for (const q of [0x3c, 0x40, 0x44]) refOut(R, u32(E - 0x10), s, m.u32(u32(t + q)));
    for (const q of [0x48, 0x49, 0x4a]) w.b(m.u8(u32(t + q)));
    w.w(m.u16(u32(t + 0x4c)));
    for (const q of [0x4e, 0x4f, 0x50, 0x51]) w.b(m.u8(u32(t + q)));
    w.w(m.u16(u32(t + 0x60)));
    for (const q of [0x54, 0x58, 0x5c]) w.d(m.u32(u32(t + q)));
    return 1;
  });
  // 007b3160 (RESULT vf1, stream, flag): u32 +0x64, the scores +0x68 and
  // +0x6e (007b1d50), then the fixture part (007b2ee0); its result.
  def(0x007b3160, 2, 'u8', (R, t, s, flag) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    at(R, u32(E - 0x10), W32, s, m.u32(u32(t + 0x64)));
    at(R, u32(E - 0x10), 0x007b1d50, u32(t + 0x68), s);
    at(R, u32(E - 0x10), 0x007b1d50, u32(t + 0x6e), s);
    return at(R, u32(E - 0x14), 0x007b2ee0, t, s, flag);
  });
  // 008c3290 (MATCH_INCIDENT vf1, stream): u8 +4, +5, +6, u32 +8, u8 +0xc,
  // u32 +0x10, +0x14; false at the first failed write.
  def(0x008c3290, 1, 'u8', (R, t, s) => {
    const m = R.m, w = wr(R, u32(R.sp - 0x10), s);
    t = u32(t);
    const ok = w.b(m.u8(u32(t + 4))) && w.b(m.u8(u32(t + 5))) && w.b(m.u8(u32(t + 6))) &&
      w.d(m.u32(u32(t + 8))) && w.b(m.u8(u32(t + 0xc))) && w.d(m.u32(u32(t + 0x10))) && w.d(m.u32(u32(t + 0x14)));
    return ok ? 1 : 0;
  });
  // 008c3f30 (MATCH_PLAYER_STATS vf1, stream): when the stream's byte +8 is
  // 0, the person (id +4) written first (0072c4d0); then u32 +4, u8 +8,
  // +9, u16 +0xa, u8 +0xc..+0x22, u32 +0x2c, u16 +0x24, +0x26, +0x28, u8
  // +0x32, +0x33, +0x34, +0x30, +0x31, +0x35..+0x3b; false at the first
  // failed write (the last one's result).
  def(0x008c3f30, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, w = wr(R, u32(E - 0x10), s);
    t = u32(t); s = u32(s);
    if (m.u8(u32(s + 8)) === 0) {
      const p = personById(R, u32(E - 0x10), m.u32(u32(t + 4)));
      at(R, u32(E - 0x14), 0x0072c4d0, DB, p, s, 0);
    }
    const seq = [['d', 4], ['b', 8], ['b', 9], ['w', 0xa]];
    for (let q = 0xc; q <= 0x22; q++) seq.push(['b', q]);
    seq.push(['d', 0x2c], ['w', 0x24], ['w', 0x26], ['w', 0x28]);
    for (const q of [0x32, 0x33, 0x34, 0x30, 0x31, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x3b]) seq.push(['b', q]);
    for (const [k, q] of seq) {
      const v = k === 'b' ? m.u8(u32(t + q)) : k === 'w' ? m.u16(u32(t + q)) : m.u32(u32(t + q));
      if (!w[k](v)) return 0;
    }
    return 1;
  });
  // 008c27b0 (MATCH_TEAM_STATS vf1, stream): u32 +4, u8 +8..+0x19, u16
  // +0x1e..+0x2a; five rows of four u32 (+0x2c, +0x40, +0x54, +0x68 + 4k);
  // two colours (009ad430: +0x7c, +0x84); u8 +0x88; eleven pairs of u16
  // (+0x8a, +0xa0 + 2k); u32 +0xb8, +0xbc; u16 +0xc0..+0xc6; 23 player
  // stats (+0xc8 + 0x40k, vf +4). False at the first failure. True.
  def(0x008c27b0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const w = wr(R, u32(E - 0x10), s), w2 = wr(R, u32(E - 0x18), s);
    if (!w.d(m.u32(u32(t + 4)))) return 0;
    for (let q = 8; q <= 0x19; q++) if (!w.b(m.u8(u32(t + q)))) return 0;
    for (let q = 0x1e; q <= 0x2a; q += 2) if (!w.w(m.u16(u32(t + q)))) return 0;
    for (let k = 0; k < 5; k++) {
      for (const q of [0x2c, 0x40, 0x54, 0x68]) if (!w2.d(m.u32(u32(t + q + 4 * k)))) return 0;
    }
    if (!(at(R, u32(E - 0x18), 0x009ad430, u32(t + 0x7c), s) & 0xff)) return 0;
    if (!(at(R, u32(E - 0x18), 0x009ad430, u32(t + 0x84), s) & 0xff)) return 0;
    if (!w2.b(m.u8(u32(t + 0x88)))) return 0;
    for (let k = 0; k < 0xb; k++) {
      if (!w2.w(m.u16(u32(t + 0x8a + 2 * k)))) return 0;
      if (!w2.w(m.u16(u32(t + 0xa0 + 2 * k)))) return 0;
    }
    if (!w2.d(m.u32(u32(t + 0xb8)))) return 0;
    if (!w2.d(m.u32(u32(t + 0xbc)))) return 0;
    for (let q = 0xc0; q <= 0xc6; q += 2) if (!w2.w(m.u16(u32(t + q)))) return 0;
    for (let k = 0; k < 0x17; k++) {
      if (!(vat(R, u32(E - 0x18), u32(t + 0xc8 + 0x40 * k), 4, s) & 0xff)) return 0;
    }
    return 1;
  });
  // 008c20e0 (MATCH_STATS vf1, stream): u8 +0xe9; the result at +4 (vf +4
  // with flag 0); five rows of four u32 (+0x78, +0x8c, +0xa0, +0xb4 + 4k);
  // u32 +0xc8, +0xcc, +0xd0, +0xd4..+0xdc; u8 +0xe0; u16 +0xe2, +0xe4,
  // +0xe6; u8 +0xe8, +0x59c; 50 incidents (+0xec + 0x18k, vf +4); two team
  // stats (+0x5a0 + 0x688k, vf +4); u32 +0x12b8; 005ca220 on +0x12b0; u16
  // +0x12b4, +0x12b6. False at the first failure.
  def(0x008c20e0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const w = wr(R, u32(E - 0x10), s), w2 = wr(R, u32(E - 0x18), s);
    if (!w.b(m.u8(u32(t + 0xe9)))) return 0;
    if (!(vat(R, u32(E - 0x14), u32(t + 4), 4, s, 0) & 0xff)) return 0;
    for (let k = 0; k < 5; k++) {
      for (const q of [0x78, 0x8c, 0xa0, 0xb4]) if (!w2.d(m.u32(u32(t + q + 4 * k)))) return 0;
    }
    for (const q of [0xc8, 0xcc, 0xd0, 0xd4, 0xd8, 0xdc]) if (!w2.d(m.u32(u32(t + q)))) return 0;
    if (!w2.b(m.u8(u32(t + 0xe0)))) return 0;
    for (const q of [0xe2, 0xe4, 0xe6]) if (!w2.w(m.u16(u32(t + q)))) return 0;
    if (!w2.b(m.u8(u32(t + 0xe8)))) return 0;
    if (!w2.b(m.u8(u32(t + 0x59c)))) return 0;
    for (let k = 0; k < 0x32; k++) if (!(vat(R, u32(E - 0x18), u32(t + 0xec + 0x18 * k), 4, s) & 0xff)) return 0;
    for (let k = 0; k < 2; k++) if (!(vat(R, u32(E - 0x18), u32(t + 0x5a0 + 0x688 * k), 4, s) & 0xff)) return 0;
    if (!w2.d(m.u32(u32(t + 0x12b8)))) return 0;
    if (!(at(R, u32(E - 0x18), 0x005ca220, u32(t + 0x12b0), s) & 0xff)) return 0;
    if (!w2.w(m.u16(u32(t + 0x12b4)))) return 0;
    return w2.w(m.u16(u32(t + 0x12b6))) ? 1 : 0;
  });
  // 007b1650 (FIXTURE, reset): the fields cleared, the team-slot bytes
  // +0x14, +0x1c, +0x48, +0x49, +0x4a = 0xff, +0x50 = 1.
  def(0x007b1650, 0, null, (R, t) => {
    const m = R.m;
    t = u32(t);
    for (const q of [4, 8, 0x10, 0x18, 0x20, 0x3c, 0x40, 0x44]) m.w32(u32(t + q), 0);
    for (const q of [0xc, 0x15, 0x1d, 0x4e, 0x4f, 0x51]) m.w8(u32(t + q), 0);
    for (const q of [0x14, 0x1c, 0x48, 0x49, 0x4a]) m.w8(u32(t + q), 0xff);
    m.w16(u32(t + 0x38), 0);
    m.w16(u32(t + 0x4c), 0);
    m.w8(u32(t + 0x50), 1);
  });
  // 008c2750 (MATCH_TEAM_STATS destructor): vftable 00c425d8, the 23
  // player stats (+0xc8, 0x40 each, 0081afc0) destroyed (00a3ffce), then
  // the base vftable 00ab534c.
  // Its frame and the library's (00a3ffce, entered at e: 00a40578 sets it
  // up) keep the callers' registers: they are written, because 0069de10
  // reads two of these slots four passes later (a list shorter than the 11
  // it hands on).
  const linked = R => R.m.segments.some(g => g.base === TEB);
  function destroyAll(R, e, p, size, n, dtor) {
    const m = R.m, w = (o, v) => m.w32(u32(e + o), v), fs = linked(R), slots = [p, size, n, dtor];
    slots.forEach((v, i) => w(4 + 4 * i, v));
    saveReg(R, u32(e - 4), 'ebp');
    w(-8, 0xffffffff); w(-0xc, 0x00c5b168); w(-0x10, 0x00a405c4);
    if (fs) { w(-0x14, m.u32(TEB)); m.w32(TEB, u32(e - 0x14)); }
    w(-0x1c, u32(e - 0x2c));
    saveReg(R, u32(e - 0x24), 'ebx'); saveReg(R, u32(e - 0x28), 'esi'); saveReg(R, u32(e - 0x2c), 'edi');
    w(-0x30, 0x00a3ffda);
    w(-0x20, 0); w(-8, 0);
    withRegs(R, { esi: size, ebp: u32(e - 4) }, () => {
      for (let i = n - 1; i >= 0; i--) {
        w(0xc, i); w(4, u32(p + size * i)); w(-0x30, 0x00a3fffc);
        at(R, u32(e - 0x30), dtor, u32(p + size * i));
      }
    });
    w(0xc, 0xffffffff);
    w(-0x20, 1); w(-8, 0xffffffff); w(-0x30, 0x00a40013); w(-4, 0x00a40013);
    if (fs) m.w32(TEB, m.u32(u32(e - 0x14)));
  }
  // the frame of the two destructors: SEH, this, esi
  function dtorFrame(R, t, handler, f) {
    const m = R.m, E = R.sp, fs = linked(R);
    m.w32(u32(E - 4), 0xffffffff); m.w32(u32(E - 8), handler);
    if (fs) { m.w32(u32(E - 0xc), m.u32(TEB)); m.w32(TEB, u32(E - 0xc)); }
    m.w32(u32(E - 0x10), t);
    saveReg(R, u32(E - 0x14), 'esi');
    withRegs(R, { esi: t }, f);
    if (fs) m.w32(TEB, m.u32(u32(E - 0xc)));
  }
  def(0x008c2750, 0, null, (R, t) => {
    const E = R.sp;
    t = u32(t);
    dtorFrame(R, t, 0x00a867e8, () => {
      R.m.w32(t, 0x00c425d8);
      R.m.w32(u32(E - 4), 0);
      R.m.w32(u32(E - 0x28), 0x008c2790);
      destroyAll(R, u32(E - 0x28), u32(t + 0xc8), 0x40, 0x17, 0x0081afc0);
    });
    R.m.w32(t, VT_FILE_TYPE0);
  });
  // 008c3660 (MATCH_STATS destructor): vftable 00c42614, the two team
  // stats (+0x5a0, 0x688 each, 008c2750) and the 50 incidents (+0xec, 0x18
  // each, 0081afc0) destroyed (00a3ffce), then the base vftables: +4 =
  // 00ae4b00, +0x34 and +0x28 = 00ab53bc, +0 = 00ab534c.
  def(0x008c3660, 0, null, (R, t) => {
    const m = R.m, E = R.sp, e = u32(E - 0x28);
    t = u32(t);
    dtorFrame(R, t, 0x00a867cb, () => {
      m.w32(t, 0x00c42614);
      m.w32(u32(E - 4), 2);
      m.w32(e, 0x008c36a3);
      destroyAll(R, e, u32(t + 0x5a0), 0x688, 2, 0x008c2750);
      m.w8(u32(E - 4), 1);
      m.w32(e, 0x008c36bd);
      destroyAll(R, e, u32(t + 0xec), 0x18, 0x32, 0x0081afc0);
    });
    m.w32(u32(t + 4), 0x00ae4b00);
    m.w32(u32(t + 0x34), 0x00ab53bc);
    m.w32(u32(t + 0x28), 0x00ab53bc);
    m.w32(t, VT_FILE_TYPE0);
  });
  // 008c4690 MATCH_STATS::initialise (no arguments): the size of a match
  // stats record in a save, worked out once and kept at 00d55980 (-1
  // while working). An empty MATCH_STATS (008c4360, 008c3ba0(1, 0)) is
  // written to a member (named at 00c42680, version 1, mode 4) of the
  // folder 009800e0 makes from 00eee4e0; the size is the stream's
  // position after it (00975490). The member is removed again (00980720).
  // Cannot open: an error line, 0 (00d55980 stays -1). Frame 0x1760 (the
  // stack probe 00a40180 only touches it).
  def(0x008c4690, 0, 'u32', (R) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1760);
    if (m.u32(0x00d55980) !== 0) return m.u32(0x00d55980);
    const F = S, FS = u32(S + 0x5c), MS = u32(S + 0x498), NAME = u32(S + 0x20), FT2 = u32(S + 0xc);
    m.w32(0x00d55980, 0xffffffff);
    at(R, u32(S - 8), 0x009800e0, F, 0x00eee4e0);
    at(R, u32(S - 4), FS_CTOR, FS);
    at(R, u32(S - 4), 0x008c4360, MS);
    at(R, u32(S - 0xc), 0x008c3ba0, MS, 1, 0);
    at(R, u32(S - 8), SET_NAME, NAME, 0x00c42680);
    m.w32(u32(S - 4), 0); m.w32(u32(S - 8), 1); m.w32(u32(S - 0xc), 4);
    const ft = u32(S - 0x1c);
    m.w32(u32(S + 0x1c), ft);
    m.w32(ft, VT_FILE_TYPE0);
    m.w32(ft, VT_FILE_TYPE);
    at(R, u32(S - 0x24), FT_INIT, ft, 0x00ab6258);
    m.w32(u32(S - 0x20), NAME); m.w32(u32(S - 0x24), F);
    const sp = R.sp;
    R.sp = u32(S - 0x28);
    let ok;
    try { ok = R.call(FS_OPEN, FS, F, NAME, ft, 4, 1, 0) & 0xff; } finally { R.sp = sp; }
    if (!ok) {
      at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00c42650, 0);
      m.w32(NAME, VT_FILE_TYPE0);
      at(R, u32(S - 4), 0x008c3660, MS);
      at(R, u32(S - 4), FS_DTOR, FS);
      at(R, u32(S - 4), 0x0097f700, F);
      return 0;
    }
    vat(R, u32(S - 8), MS, 4, FS);
    m.w32(0x00d55980, at(R, u32(S - 4), 0x00975490, FS));
    at(R, u32(S - 4), FS_CLOSE, FS);
    m.w32(FT2, VT_FILE_TYPE);
    at(R, u32(S - 8), FT_INIT, FT2, 0x00ab6258);
    at(R, u32(S - 0xc), 0x00980720, F, NAME, FT2);
    m.w32(FT2, VT_FILE_TYPE0);
    m.w32(NAME, VT_FILE_TYPE0);
    at(R, u32(S - 4), 0x008c3660, MS);
    at(R, u32(S - 4), FS_DTOR, FS);
    at(R, u32(S - 4), 0x0097f700, F);
    return m.u32(0x00d55980);
  });
  // 007ded10 (pointer array vf +4, item): as 007d0a30 but the block grown
  // with msvcr71 realloc directly (retrying through the new handler
  // 00973fe0 while it gives 0: the stand-in never does). Returns the
  // item's index.
  def(0x007ded10, 1, 'u32', (R, a, item) => {
    const m = R.m;
    a = u32(a);
    const cap = m.u32(u32(a + 0xc));
    if (m.u32(u32(a + 8)) === cap) {
      const c = u32(cap + 0x64), n = u32(c << 2);
      m.w32(u32(a + 0xc), c);
      let q = m.realloc(m.u32(u32(a + 4)), n);
      if (q === 0 && n !== 0) throw new Error('007ded10: realloc gave 0 (the stand-in never does)');
      m.w32(u32(a + 4), q);
    }
    const k = m.u32(u32(a + 8));
    m.w32(u32(m.u32(u32(a + 4)) + k * 4), item);
    m.w32(u32(a + 8), u32(k + 1));
    return k;
  });
  // 007dfa40 (folder): the member named at 00c26758 (version 3, type
  // 00ab6258). Cannot open: 007df790 (defaults), the stream closed again,
  // TRUE. Else u16 +0, u32 +4, four rows of three u32 (+8, +0xc, +0x10 +
  // 0xc k); any failure destroys the stream: false. The id array at
  // +0x12f8 emptied (vf +0x18 (1, 1)), a u32 count and that many u32 ids
  // appended (vf +4); then the four arrays at +0x1308 + 0x10 k the same
  // (a failed read here closes again: false). The stream closed; the
  // object at +0x12f4 destroyed (007deec0) and freed, +0x12f4 = a new
  // 0xac-byte object (007def60, as in 007cd5a0 with the name at 00bf4c38);
  // the text freed when made (flag S+0x14); closed again. True.
  def(0x007dfa40, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4b8);
    t = u32(t);
    const FS = u32(S + 0x34), NAME = u32(S + 0x470), N = u32(S + 0x10);
    m.w32(u32(S + 0x14), 0);
    at(R, u32(S - 4), FS_CTOR, FS);
    if (!openMember(R, S, FS, NAME, folder, 0x00c26758, 0x00ab6258, 3)) {
      at(R, u32(S - 4), 0x007df790, t);
      closeAgain(R, u32(S - 4), FS);
      return 1;
    }
    const destroy = () => { at(R, u32(S - 4), FS_DTOR, FS); return 0; };
    const rd = p => at(R, u32(S - 8), RD_U32, FS, p) & 0xff;
    if (!(at(R, u32(S - 8), RD_U16B, FS, t) & 0xff)) return destroy();
    if (!rd(u32(t + 4))) return destroy();
    for (let k = 0; k < 4; k++) {
      const q = u32(t + 0xc + 0xc * k);
      if (!rd(u32(q - 4)) || !rd(q) || !rd(u32(q + 4))) return destroy();
    }
    let A = u32(t + 0x12f8);
    m.w32(u32(S + 0x18), 0xffffffff);
    vat(R, u32(S - 0xc), A, 0x18, 1, 1);
    if (!rd(N)) return destroy();
    for (let k = 0; (k | 0) < (m.u32(N) | 0); k++) {
      if (!rd(u32(S + 0x18))) { closeAgain(R, u32(S - 4), FS); return 0; }
      vat(R, u32(S - 8), A, 4, m.u32(u32(S + 0x18)));
    }
    for (let j = 0; j < 4; j++) {
      A = u32(t + 0x1308 + 0x10 * j);
      vat(R, u32(S - 0xc), A, 0x18, 1, 1);
      if (!rd(N)) { closeAgain(R, u32(S - 4), FS); return 0; }
      for (let k = 0; (k | 0) < (m.u32(N) | 0); k++) {
        if (!rd(u32(S + 0x20))) { closeAgain(R, u32(S - 4), FS); return 0; }
        vat(R, u32(S - 8), A, 4, m.u32(u32(S + 0x20)));
      }
    }
    at(R, u32(S - 4), FS_CLOSE, FS);
    const old = m.u32(u32(t + 0x12f4));
    if (old) {
      at(R, u32(S - 4), 0x007deec0, old);
      at(R, u32(S - 8), 0x009740b0, null, old);
    }
    const o = newObj(R, u32(S - 8), 0xac);
    m.w32(u32(S + 0x1c), o);
    let r = 0;
    if (o) {
      const FT = u32(S - 0x10);
      m.w32(u32(S + 0x14), FT);
      m.w32(FT, VT_FILE_TYPE0);
      m.w32(FT, VT_FILE_TYPE);
      at(R, u32(S - 0x18), FT_INIT, FT, 0x00ab6258);
      const NM = u32(S - 0x4c);
      m.w32(u32(S + 0x24), NM);
      at(R, u32(S - 0x54), SET_NAME, NM, 0x00bf4c38);
      const txt = at(R, u32(S - 0x54), 0x009800e0, u32(S + 0x28), 0x00eee4e0);
      m.w32(u32(S + 0x14), 1);
      r = at(R, u32(S - 0x54), 0x007def60, o, txt);
    }
    m.w32(u32(t + 0x12f4), r);
    if (m.u8(u32(S + 0x14)) & 1) at(R, u32(S - 4), 0x0097f700, u32(S + 0x28));
    closeAgain(R, u32(S - 4), FS);
    return 1;
  });

  // -- 007f6490 FRIENDLY_MANAGER::load ------------------------------------------------
  // 006ddf90 (pointer array with i16 count +8 and capacity +0xc, item):
  // full -> capacity + 100, the block resized (00401050); the item stored;
  // returns the new count - 1 (sign-extended).
  def(0x006ddf90, 1, 'u32', (R, a, item) => {
    const m = R.m, E = R.sp;
    a = u32(a);
    const cap = m.u16(u32(a + 0xc));
    if (m.u16(u32(a + 8)) === cap) {
      const c = (cap + 0x64) & 0xffff;
      m.w16(u32(a + 0xc), c);
      m.w32(u32(a + 4), at(R, u32(E - 0x10), 0x00401050, 0x00eecc70, m.u32(u32(a + 4)), u32(i16(c) << 2)));
    }
    m.w32(u32(m.u32(u32(a + 4)) + i16(m.u16(u32(a + 8))) * 4), item);
    m.w16(u32(a + 8), (m.u16(u32(a + 8)) + 1) & 0xffff);
    return u32(i16(m.u16(u32(a + 8))) - 1);
  });
  // 007f2aa0 (pointer array with u8 count +8 and capacity +0xc, item):
  // as 006ddf90 with a step of 3; returns the new count (unsigned) - 1.
  def(0x007f2aa0, 1, 'u32', (R, a, item) => {
    const m = R.m, E = R.sp;
    a = u32(a);
    const cap = m.u8(u32(a + 0xc));
    if (m.u8(u32(a + 8)) === cap) {
      const c = (cap + 3) & 0xff;
      m.w8(u32(a + 0xc), c);
      m.w32(u32(a + 4), at(R, u32(E - 0x10), 0x00401050, 0x00eecc70, m.u32(u32(a + 4)), u32(i8(c) << 2)));
    }
    m.w32(u32(m.u32(u32(a + 4)) + i8(m.u8(u32(a + 8))) * 4), item);
    const n = (m.u8(u32(a + 8)) + 1) & 0xff;
    m.w8(u32(a + 8), n);
    return u32(n - 1);
  });
  // 007f23d0 (list node, date, copy): next +8 and prev +4 cleared; with
  // copy, the node owns a new 8-byte date (vftable 00ab53bc, first 0 /
  // 1900) that then gets the date's u16 +6 and +4 (no copy when new gave
  // 0); else it points at the date. Returns this.
  def(0x007f23d0, 2, 'u32', (R, t, d, copy) => {
    const m = R.m, E = R.sp;
    t = u32(t); d = u32(d);
    m.w32(u32(t + 8), 0);
    m.w32(u32(t + 4), 0);
    if ((copy & 0xff) === 0) { m.w32(t, d); return t; }
    const o = newObj(R, u32(E - 0xc), 8);
    if (o) { m.w32(o, 0x00ab53bc); m.w16(u32(o + 6), 0x76c); m.w16(u32(o + 4), 0); }
    m.w32(t, o);
    if (o) { m.w16(u32(o + 6), m.u16(u32(d + 6))); m.w16(u32(o + 4), m.u16(u32(d + 4))); }
    return t;
  });
  // 007f3060 (date list: u8 count +0, head +4, tail +8; date, copy): a new
  // 0xc-byte node (007f23d0) becomes the head of an empty list or is linked
  // after the tail; new giving 0 (or no node after the tail): 0. The count
  // goes up by one; returns the tail node's date pointer.
  def(0x007f3060, 2, 'u32', (R, t, d, copy) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const empty = m.u8(t) === 0;
    let o = newObj(R, u32(E - 0x1c), 0xc);
    m.w32(u32(E - 0x10), o);
    if (o) o = u32(at(R, u32(E - 0x20), 0x007f23d0, o, d, copy));
    let tail;
    if (empty) {
      m.w32(u32(t + 4), o);
      if (!o) return 0;
      tail = o;
    } else {
      m.w32(u32(m.u32(u32(t + 8)) + 4), o);
      const last = m.u32(u32(t + 8)), nx = m.u32(u32(last + 4));
      if (!nx) return 0;
      m.w32(u32(nx + 8), last);
      tail = m.u32(u32(m.u32(u32(t + 8)) + 4));
    }
    m.w32(u32(t + 8), tail);
    m.w8(t, (m.u8(t) + 1) & 0xff);
    return m.u32(m.u32(u32(t + 8)));
  });
  // 007f43f0 (AVAILABLE_FRIENDLY_TEAM constructor): two dates (+8, +0x10:
  // vftable 00ab53bc, 0 / 1900), the rest cleared, the team list at +0x2c
  // (vftable 00c27450). Returns this.
  def(0x007f43f0, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w32(u32(t + 8), 0x00ab53bc);
    m.w16(u32(t + 0xc), 0);
    m.w16(u32(t + 0xe), 0x76c);
    m.w32(u32(t + 0x10), 0x00ab53bc);
    m.w16(u32(t + 0x16), 0x76c);
    m.w16(u32(t + 0x14), 0);
    m.w32(u32(t + 0x1c), 0);
    m.w32(u32(t + 0x20), 0);
    m.w32(u32(t + 0x24), 0);
    m.w8(u32(t + 0x18), 0);
    m.w32(u32(t + 0x30), 0);
    m.w8(u32(t + 0x34), 0);
    m.w32(u32(t + 0x2c), 0x00c27450);
    m.w8(u32(t + 0x38), 0);
    m.w32(t, 0);
    m.w32(u32(t + 0x28), 0);
    return t;
  });
  // 007f3cd0 (AVAILABLE_FRIENDLY_TEAM read, stream; frame aligned to 8): a
  // team reference into the local at S+0x14 (0073bf10, result ignored when
  // it works), u8 +4, the dates +8 and +0x10 (vf +0x10). If any of these
  // fails, a reference by index into +0x28 (00419130): true here is a
  // FAILURE (false returned), false goes on. Then a u8 count of dates (read
  // into the local date at S+0x18 by 009757f0, appended to the list at
  // +0x18 as copies, 007f3060; a failed date read: false) and a u8 count of
  // team references (0073bf10, appended to +0x2c, vf +4; failed: false).
  // True.
  def(0x007f3cd0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, A = u32((E - 4) & ~7), S = u32(A - 0x30);
    t = u32(t); s = u32(s);
    const D = u32(S + 0x18);
    m.w32(D, 0x00ab53bc);
    m.w16(u32(S + 0x1e), 0x76c);
    m.w16(u32(S + 0x1c), 0);
    const ok = (at(R, u32(S - 0xc), 0x0073bf10, DB, u32(S + 0x14), s) & 0xff) &&
      (at(R, u32(S - 8), RD_U8, s, u32(t + 4)) & 0xff) &&
      (vat(R, u32(S - 8), u32(t + 8), 0x10, s) & 0xff) &&
      (vat(R, u32(S - 8), u32(t + 0x10), 0x10, s) & 0xff);
    if (!ok && (at(R, u32(S - 0x10), 0x00419130, DB, u32(t + 0x28), s, m.u32(0x00d54ef4)) & 0xff)) return 0;
    at(R, u32(S - 8), RD_U8, s, u32(S + 0x12));
    for (let k = 0; i8(k) < i8(m.u8(u32(S + 0x12))); k = (k + 1) & 0xff) {
      if ((at(R, u32(S - 8), 0x009757f0, D, s) & 0xff) === 0) return 0;
      at(R, u32(S - 0xc), 0x007f3060, u32(t + 0x18), D, 1);
    }
    at(R, u32(S - 8), RD_U8, s, u32(S + 0x13));
    for (let k = 0; i8(k) < i8(m.u8(u32(S + 0x13))); k = (k + 1) & 0xff) {
      if ((at(R, u32(S - 0xc), 0x0073bf10, DB, u32(S + 0x14), s) & 0xff) === 0) return 0;
      vat(R, u32(S - 8), u32(t + 0x2c), 4, m.u32(u32(S + 0x14)));
    }
    return 1;
  });
  // 007f4310 (stream array of AVAILABLE_FRIENDLY_TEAM vf +8, stream): a
  // u32 count (into a local); that many 0x3c-byte teams (007f43f0) read
  // (007f3cd0) and appended to the array at *(this+4) (vf +4). False on a
  // failed read (the team is not freed) or when new gives 0.
  def(0x007f4310, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, N = u32(E - 0x14);
    t = u32(t);
    if ((at(R, u32(E - 0x20), RD_U32, s, N) & 0xff) === 0) return 0;
    for (let k = 0; (k | 0) < (m.u32(N) | 0); k++) {
      let o = newObj(R, u32(E - 0x28), 0x3c);
      m.w32(u32(E - 0x10), o);
      if (o) o = u32(at(R, u32(E - 0x24), 0x007f43f0, o));
      if (!o) return 0;
      if ((at(R, u32(E - 0x28), 0x007f3cd0, o, u32(s)) & 0xff) === 0) return 0;
      vat(R, u32(E - 0x28), m.u32(u32(t + 4)), 4, o);
    }
    return 1;
  });
  // 007f6490 FRIENDLY_MANAGER::load (folder). Locals: a pointer array at
  // S+0x10 (vftable 00c2747c, data +4, count +8, capacity +0xc) and a
  // stream-array reader at S+0x20 (vftable 00c272c4) over the array at
  // +0x14. +0 = the competition with id 0x19867 (00404230 on 00d54ee0).
  // The member named at 00c27440. On every way out after the open the
  // local array is freed (msvcr71 free) and its vftables put back
  // (dropLocal); failures before the friendlies' second loop instead run
  // 007f2d00 on it and destroy the stream. Reads: the reader (vf +8), u8
  // +0x24, +0x25; an i16 count of friendlies (u8 kind -> 007f5b10, vf
  // +0x2c read, appended to +4); a u32 count of teams (u8 kind ->
  // 007f17b0, u32 +4, from version 2 two references to +0x4c / +0x48)
  // appended to +0x28; the local array sized to the count and filled with
  // the teams (vf +0x24); 00730ae0 on it; each team's vf +0xf8 with the
  // folder (false: fail). From version 3: an i16 count of bytes (new 1
  // byte each, appended to +0x38), then +0x48 reads itself (vf +0x10).
  // From version 4: an i16 count of 0xc-byte records (u16, u32, u32)
  // appended to +0x50, u8 +0x60 = 1. The stream closed. True.
  def(0x007f6490, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4d0);
    t = u32(t);
    const FS = u32(S + 0x4c), NAME = u32(S + 0x488);
    const AR = u32(S + 0x10), LD = u32(S + 0x20);
    at(R, u32(S - 4), FS_CTOR, FS);
    m.w32(LD, 0x00c272c4);
    m.w32(u32(S + 0x24), u32(t + 0x14));
    m.w32(u32(S + 0x14), 0);
    m.w32(u32(S + 0x18), 0);
    m.w32(AR, 0x00c2747c);
    m.w32(u32(S + 0x1c), 0);
    const c = at(R, u32(S - 8), 0x00404230, m.u32(0x00d54ee0), 0x19867);
    const ok = openMember(R, S, FS, NAME, folder, 0x00c27440);
    m.w32(t, c);
    m.w32(u32(S + 0x38), u32(S - 0x1c));
    const dropLocal = () => {
      let p = m.u32(u32(S + 0x14));
      m.w32(AR, 0x00c2747c);
      if (p) { m.w32(u32(S - 4), p); R.free(p); p = 0; m.w32(u32(S + 0x14), 0); }
      m.w32(u32(S + 0x18), 0);
      m.w32(u32(S + 0x1c), 0);
      m.w32(AR, 0x00aeb9f0);
      m.w32(u32(S + 0x18), 0);
      m.w32(LD, VT_FILE_TYPE0);
    };
    if (!ok) {
      at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00c278ac, 0);
      dropLocal();
      closeAgain(R, u32(S - 4), FS);
      return 0;
    }
    const fail = () => {
      at(R, u32(S - 4), 0x007f2d00, AR);
      m.w32(LD, VT_FILE_TYPE0);
      at(R, u32(S - 4), FS_DTOR, FS);
      return 0;
    };
    const failClose = () => { dropLocal(); closeAgain(R, u32(S - 4), FS); return 0; };
    const r8 = p => at(R, u32(S - 8), RD_U8, FS, p) & 0xff;
    const r16 = p => at(R, u32(S - 8), RD_U16, FS, p) & 0xff;
    const r32 = p => at(R, u32(S - 8), RD_U32, FS, p) & 0xff;
    const ver = () => m.u16(u32(S + 0x476));
    if (!(vat(R, u32(S - 8), LD, 8, FS) & 0xff)) return fail();
    if (!r8(u32(t + 0x24)) || !r8(u32(t + 0x25)) || !r16(u32(S + 0x2c))) return fail();
    for (let k = 0; i16(k) < i16(m.u16(u32(S + 0x2c))); k = (k + 1) & 0xffff) {
      if (!r8(u32(S + 0x48))) return fail();
      const o = u32(at(R, u32(S - 8), 0x007f5b10, null, m.u32(u32(S + 0x48))));
      if (!o || !(vat(R, u32(S - 8), o, 0x2c, FS) & 0xff)) return fail();
      vat(R, u32(S - 8), u32(t + 4), 4, o);
    }
    if (!r32(u32(S + 0x28))) return fail();
    const N2 = u32(S + 0x28);
    for (let k = 0; (k | 0) < (m.u32(N2) | 0); k++) {
      if (!r8(u32(S + 0x44))) return fail();
      const o = u32(at(R, u32(S - 8), 0x007f17b0, null, m.u32(u32(S + 0x44))));
      if (!o) return fail();
      if (!r32(u32(S + 0x3c))) return fail();
      m.w32(u32(o + 4), m.u32(u32(S + 0x3c)));
      if (ver() >= 2) {
        if (!(at(R, u32(S - 0x10), 0x00419130, DB, u32(S + 0x40), FS, m.u32(0x00d54ef4)) & 0xff)) return fail();
        if (!(at(R, u32(S - 0x10), 0x00457ec0, DB, u32(S + 0x38), FS, m.u32(0x00d54ee4)) & 0xff)) return fail();
        m.w32(u32(o + 0x4c), m.u32(u32(S + 0x40)));
        m.w32(u32(o + 0x48), m.u32(u32(S + 0x38)));
      }
      vat(R, u32(S - 8), u32(t + 0x28), 4, o);
    }
    const n2 = m.u32(N2) | 0;
    if (!((m.u32(u32(S + 0x18)) | 0) > n2)) {
      if (n2 === 0) vat(R, u32(S - 0xc), AR, 0x18, 1, 1);
      else {
        m.w32(u32(S + 0x1c), u32(n2));
        m.w32(u32(S + 0x14), at(R, u32(S - 0xc), 0x00401050, 0x00eecc70, m.u32(u32(S + 0x14)), u32(n2 << 2)));
      }
    }
    for (let k = 0; k < (m.u32(N2) | 0); k++) {
      const o = vat(R, u32(S - 8), u32(t + 0x28), 0x24, k);
      if (m.u32(u32(S + 0x18)) === m.u32(u32(S + 0x1c))) {
        const c2 = u32(m.u32(u32(S + 0x1c)) + 1);
        m.w32(u32(S + 0x1c), c2);
        m.w32(u32(S + 0x14), at(R, u32(S - 0xc), 0x00401050, 0x00eecc70, m.u32(u32(S + 0x14)), u32(c2 << 2)));
      }
      m.w32(u32(m.u32(u32(S + 0x14)) + m.u32(u32(S + 0x18)) * 4), o);
      m.w32(u32(S + 0x18), u32(m.u32(u32(S + 0x18)) + 1));
    }
    at(R, u32(S - 0xc), 0x00730ae0, DB, AR, 1);
    for (let k = 0; k < (m.u32(u32(t + 0x30)) | 0); k++) {
      const o = u32(vat(R, u32(S - 8), u32(t + 0x28), 0x24, k));
      if (!(vat(R, u32(S - 8), o, 0xf8, u32(folder)) & 0xff)) return failClose();
    }
    if (ver() >= 3) {
      if (!r16(u32(S + 0x34))) return failClose();
      for (let k = 0; i16(k) < i16(m.u16(u32(S + 0x34))); k = (k + 1) & 0xffff) {
        const b = newObj(R, u32(S - 8), 1);
        if (!r8(b)) return failClose();
        vat(R, u32(S - 8), u32(t + 0x38), 4, b);
      }
      if (!(vat(R, u32(S - 8), u32(t + 0x48), 0x10, FS) & 0xff)) return failClose();
    }
    if (ver() >= 4) {
      if (!r16(u32(S + 0x30))) return failClose();
      for (let k = 0; i16(k) < i16(m.u16(u32(S + 0x30))); k = (k + 1) & 0xffff) {
        const o = newObj(R, u32(S - 8), 0xc);
        if (!o) return failClose();
        if (!(at(R, u32(S - 8), RD_U16B, FS, o) & 0xff) || !r32(u32(o + 4)) || !r32(u32(o + 8))) return failClose();
        vat(R, u32(S - 8), u32(t + 0x50), 4, o);
      }
      m.w8(u32(t + 0x60), 1);
    }
    at(R, u32(S - 4), FS_CLOSE, FS);
    dropLocal();
    closeAgain(R, u32(S - 4), FS);
    return 1;
  });

  // -- 00820430 RESERVES::load: the leaves ported so far (W1-J3b) ---------------------
  // Each is compared at its sampled calls in the step trace; the part load
  // itself and its large callees (007bba00, 007e5200, 007eda80, the text
  // functions 0097xxxx, 009e19e0, 009df3a0) are not ported yet.
  // 007e64f0 (LEAGUE_DATE constructor): date (vftable 00add61c, 0 / 1900),
  // u8 +8 and u32 +0xc cleared, u8 +0x13 = 5. Returns this.
  def(0x007e64f0, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w16(u32(t + 6), 0x76c);
    m.w16(u32(t + 4), 0);
    m.w32(t, 0x00add61c);
    m.w8(u32(t + 8), 0);
    m.w32(u32(t + 0xc), 0);
    m.w8(u32(t + 0x13), 5);
    return t;
  });
  // 007f1690 (STAGE_SETTINGS vf +0x28, stream): 00468500 on the database
  // with this+4, the stream and the container at 00d54f28; its result.
  def(0x007f1690, 1, 'u8', (R, t, s) => at(R, u32(R.sp - 0x10), 0x00468500, DB, u32(t + 4), s, R.m.u32(0x00d54f28)));
  // 0042a400 (byte array: data +4, i8 count +8; value): the block always
  // resized to count + 1 bytes (00401050), the value stored, the count up
  // by one. Returns the new count (unsigned byte) - 1.
  def(0x0042a400, 1, 'u32', (R, a, v) => {
    const m = R.m;
    a = u32(a);
    const n = i8((m.u8(u32(a + 8)) + 1) & 0xff);
    const q = u32(at(R, u32(R.sp - 0x10), 0x00401050, 0x00eecc70, m.u32(u32(a + 4)), u32(n)));
    m.w32(u32(a + 4), q);
    m.w8(u32(q + i8(m.u8(u32(a + 8)))), v & 0xff);
    const c = (m.u8(u32(a + 8)) + 1) & 0xff;
    m.w8(u32(a + 8), c);
    return u32(c - 1);
  });
  // 007e2800 (stream array of bytes vf +8, stream): a u8 count read into
  // the stream argument's own slot (result not looked at); that many u8
  // read into the slot of the pushed ecx (its upper bytes are this's) and
  // appended to the array at *(this+4) (vf +4, the whole word pushed).
  // False on a failed item read. True.
  def(0x007e2800, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(E - 4), t);
    at(R, u32(E - 0x18), RD_U8, s, u32(E + 4));
    for (let k = 0; i8(k) < i8(m.u8(u32(E + 4))); k = (k + 1) & 0xff) {
      if ((at(R, u32(E - 0x18), RD_U8, s, u32(E - 4)) & 0xff) === 0) return 0;
      vat(R, u32(E - 0x18), m.u32(u32(t + 4)), 4, m.u32(u32(E - 4)));
    }
    return 1;
  });
  // 00985730: the u16 at +0xc
  def(0x00985730, 0, 'u16', (R, t) => R.m.u16(u32(t + 0xc)));
  // 0075dbb0 (NATION vf +8, one unused argument): +0x108 when set; else
  // the +0x70 of the object at +0x88, or when there is none, of the
  // object 004570d0(3) gives on 00d54ee4.
  def(0x0075dbb0, 1, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    const a = m.u32(u32(t + 0x108));
    if (a) return a;
    const o = m.u32(u32(t + 0x88));
    if (o) return m.u32(u32(o + 0x70));
    const c = u32(at(R, u32(R.sp - 8), 0x004570d0, m.u32(0x00d54ee4), 3));
    return m.u32(u32(c + 0x70));
  });
  // 007f16b0 (STAGE constructor, kind, parent): vftables 00ae56bc / +0xc
  // 00ae54b0, +0x10 and +0x14 cleared, u8 +8 = kind, +9 / +0xa cleared,
  // +4 = parent, +0x18 = the parent's +0x18 (0 without one). Returns this.
  def(0x007f16b0, 2, 'u32', (R, t, kind, par) => {
    const m = R.m;
    t = u32(t); par = u32(par);
    m.w32(t, 0x00ae56bc);
    m.w32(u32(t + 0xc), 0x00ae54b0);
    m.w32(u32(t + 0x10), 0);
    m.w8(u32(t + 0x14), 0);
    m.w8(u32(t + 8), kind & 0xff);
    m.w8(u32(t + 9), 0);
    m.w8(u32(t + 0xa), 0);
    m.w32(u32(t + 4), par);
    m.w32(u32(t + 0x18), par ? m.u32(u32(par + 0x18)) : 0);
    return t;
  });
  // 0081f420 (cdecl, code): 0 -> 2, 1 -> 3, 4 -> 7, 2 -> 5, 3 -> 6, else
  // 2 (al)
  def(0x0081f420, 1, 'u8', (R, _c, b) => {
    b &= 0xff;
    return b === 0 ? 2 : b === 1 ? 3 : b === 4 ? 7 : b === 2 ? 5 : b === 3 ? 6 : 2;
  });
  // 00976160 (date: day +4, year +6): the month (0..11) whose first day
  // (the table at 00d44288 in a leap year, 00d44270 otherwise, by
  // 00975bd0) is below the day, searching down from 11; 0 when none.
  def(0x00976160, 0, 'u8', (R, t) => {
    const m = R.m;
    t = u32(t);
    const leap = at(R, u32(R.sp - 0xc), 0x00975bd0, null, m.u16(u32(t + 6))) & 0xff;
    const tab = leap ? 0x00d44288 : 0x00d44270;
    const day = i16(m.u16(u32(t + 4)));
    for (let k = 0xb; k >= 0; k--) if (i16(m.u16(u32(tab + 2 * k))) < day) return k;
    return 0;
  });
  // 0046de10 (STAGE-derived constructor): 007f16b0(0, 0), then vftables
  // 00ae5e6c (+0), 00ae5c8c (+0x30), 00ab53bc (+0x40, a date 0 / 1900),
  // 00ae4f44 (+0x48), the rest cleared. Returns this.
  def(0x0046de10, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    at(R, u32(R.sp - 0x14), 0x007f16b0, t, 0, 0);
    m.w32(t, 0x00ae5e6c);
    m.w32(u32(t + 0x34), 0);
    m.w16(u32(t + 0x38), 0);
    m.w16(u32(t + 0x3c), 0);
    m.w32(u32(t + 0x30), 0x00ae5c8c);
    m.w16(u32(t + 0x44), 0);
    m.w32(u32(t + 0x40), 0x00ab53bc);
    m.w16(u32(t + 0x46), 0x76c);
    m.w32(u32(t + 0x4c), 0);
    m.w8(u32(t + 0x50), 0);
    m.w32(u32(t + 0x48), 0x00ae4f44);
    m.w32(u32(t + 0x24), 0);
    m.w32(u32(t + 0x1c), 0);
    m.w8(u32(t + 0x20), 0);
    return t;
  });

  // 007e1d20 (stream): a team reference into +0 (0073bf10), u8 +4..+8,
  // u16 +0xa, +0xc, +0xe; results not looked at. True.
  def(0x007e1d20, 1, 'u8', (R, t, s) => {
    const E = R.sp;
    t = u32(t);
    at(R, u32(E - 0x14), 0x0073bf10, DB, t, s);
    for (let q = 4; q <= 8; q++) at(R, u32(E - 0x10), RD_U8, s, u32(t + q));
    for (const q of [0xa, 0xc, 0xe]) at(R, u32(E - 0x10), RD_U16, s, u32(t + q));
    return 1;
  });
  // 007e44d0 (stream): a team reference into +0 (0073bf10), u8 +4,
  // +0x40, +0x42, +0x43, u16 +0x44; three 0x10-byte rows at +0x10
  // (007e1d20); +0x46 = 0; a u8 flag into the stream argument's own slot:
  // set -> (i8 00d55508 - 1) more rows in a new block at +0xc. From game
  // version 15 (i8 00d247f4) u8 +0x47, from 20 u8 +0x41 (unchecked).
  // False at the first failure before that. True.
  def(0x007e44d0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    if (!(at(R, u32(E - 0x14), 0x0073bf10, DB, t, s) & 0xff)) return 0;
    for (const q of [4, 0x40, 0x42, 0x43]) if (!(at(R, u32(E - 0x10), RD_U8, s, u32(t + q)) & 0xff)) return 0;
    if (!(at(R, u32(E - 0x10), RD_U16B, s, u32(t + 0x44)) & 0xff)) return 0;
    for (let k = 0; k < 3; k++) if (!(at(R, u32(E - 0x14), 0x007e1d20, u32(t + (k + 1) * 16), s) & 0xff)) return 0;
    m.w8(u32(t + 0x46), 0);
    if (!(at(R, u32(E - 0x14), RD_U8, s, u32(E + 4)) & 0xff)) return 0;
    if (m.u8(u32(E + 4))) {
      m.w32(u32(t + 0xc), newObj(R, u32(E - 0x14), u32((i8(m.u8(0x00d55508)) - 1) << 4)));
      for (let k = 0; i8(k) < i8(m.u8(0x00d55508)) - 1; k = (k + 1) & 0xff) {
        if (!(at(R, u32(E - 0x14), 0x007e1d20, u32(m.u32(u32(t + 0xc)) + i8(k) * 16), s) & 0xff)) return 0;
      }
    }
    if (i8(m.u8(0x00d247f4)) >= 0xf) at(R, u32(E - 0x14), RD_U8, s, u32(t + 0x47));
    if (i8(m.u8(0x00d247f4)) >= 0x14) at(R, u32(E - 0x14), RD_U8, s, u32(t + 0x41));
    return 1;
  });
  // 007e80d0 (stream): 007e44d0 on this; a u8 flag into the stream
  // argument's own slot; set -> a new block of i8 00d55508 bytes at +8,
  // read byte by byte. False on a failure. True.
  def(0x007e80d0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    if (!(at(R, u32(E - 0x10), 0x007e44d0, t, s) & 0xff)) return 0;
    if (!(at(R, u32(E - 0x10), RD_U8, s, u32(E + 4)) & 0xff)) return 0;
    if (m.u8(u32(E + 4))) {
      m.w32(u32(t + 8), newObj(R, u32(E - 0x14), u32(i8(m.u8(0x00d55509)))));
      for (let k = 0; i8(k) < i8(m.u8(0x00d55509)); k = (k + 1) & 0xff) {
        if (!(at(R, u32(E - 0x14), RD_U8, s, u32(m.u32(u32(t + 8)) + i8(k))) & 0xff)) return 0;
      }
    }
    return 1;
  });
  // 007e1b40 (LEAGUE_DATE read, stream): the date (vf +0x10), u8 +0x10,
  // +0x11, +0x12 (unchecked); a count at +0x10: a new block of that many
  // words at +0xc, each read by 007f12b0 (false on a failure). True.
  def(0x007e1b40, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    vat(R, u32(E - 0x18), t, 0x10, s);
    for (const q of [0x10, 0x11, 0x12]) at(R, u32(E - 0x18), RD_U8, s, u32(t + q));
    if (m.u8(u32(t + 0x10))) {
      m.w32(u32(t + 0xc), newObj(R, u32(E - 0x18), u32(i8(m.u8(u32(t + 0x10))) << 2)));
      for (let k = 0; i8(k) < i8(m.u8(u32(t + 0x10))); k = (k + 1) & 0xff) {
        if (!(at(R, u32(E - 0x18), 0x007f12b0, u32(m.u32(u32(t + 0xc)) + i8(k) * 4), s) & 0xff)) return 0;
      }
    }
    return 1;
  });
  // 007f13f0 (STAGE vf +0x58, stream): a reference into +0x18 (0073bbe0),
  // u8 +8, +9, +0xa (unchecked). True.
  def(0x007f13f0, 1, 'u8', (R, t, s) => {
    const E = R.sp;
    t = u32(t);
    at(R, u32(E - 0x14), 0x0073bbe0, DB, u32(t + 0x18), s);
    for (const q of [8, 9, 0xa]) at(R, u32(E - 0x10), RD_U8, s, u32(t + q));
    return 1;
  });

  // 008bbb10 (stream): four reads with 009742a0 into +0x120, +0x124,
  // +0x128, +0x12c; false at the first failure.
  def(0x008bbb10, 1, 'u8', (R, t, s) => {
    t = u32(t);
    for (const q of [0x120, 0x124, 0x128, 0x12c]) {
      if (!(at(R, u32(R.sp - 0x10), 0x009742a0, s, u32(t + q)) & 0xff)) return 0;
    }
    return 1;
  });
  // 007e6420 (stream array of LEAGUE_DATE vf +8, stream): a u8 count into
  // the stream argument's own slot; that many 0x14-byte dates (007e64f0)
  // read (007e1b40) and appended to the array at *(this+4) (vf +4). False
  // on a failed read or when new gives 0.
  def(0x007e6420, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    if (!(at(R, u32(E - 0x20), RD_U8, s, u32(E + 4)) & 0xff)) return 0;
    for (let k = 0; i8(k) < i8(m.u8(u32(E + 4))); k = (k + 1) & 0xff) {
      let o = newObj(R, u32(E - 0x28), 0x14);
      m.w32(u32(E - 0x10), o);
      if (o) o = u32(at(R, u32(E - 0x24), 0x007e64f0, o));
      if (!o) return 0;
      if (!(at(R, u32(E - 0x28), 0x007e1b40, o, s) & 0xff)) return 0;
      vat(R, u32(E - 0x28), m.u32(u32(t + 4)), 4, o);
    }
    return 1;
  });
  // 007ed870 (LEAGUE_STAGE settings constructor): vftables at +0 (00c26f8c),
  // +0x1c (00adb898), +0x38 (00c26a08), +0x48 (00c26f5c), +0x58 (00c26e6c);
  // the defaults written in the original's order (bytes 2 at +0xa, +0x29,
  // +0x46; 0xff at +0x35, +0x44, +0xe, +0xf; 1 at +0x2a, +0x45, +0x28,
  // +0x18; 3 at +0x15 and the u16 +0xc), the rest cleared. Returns this.
  def(0x007ed870, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    const d = (q, v) => m.w32(u32(t + q), v), b = (q, v) => m.w8(u32(t + q), v), w = (q, v) => m.w16(u32(t + q), v);
    d(4, 0); d(0, 0x00c26f8c); d(0x1c, 0x00adb898); d(0x20, 0); b(0x24, 0);
    d(0x38, 0x00c26a08); d(0x3c, 0); b(0x40, 0); d(0x4c, 0); b(0x50, 0); b(0x54, 0);
    d(0x48, 0x00c26f5c); d(0x5c, 0); b(0x60, 0); d(0x58, 0x00c26e6c);
    b(0xa, 2); b(0x29, 2); b(0x46, 2); b(0x35, 0xff); b(0x44, 0xff);
    w(8, 0); b(0xb, 0); b(0x11, 0); b(0x12, 0); b(0x13, 0); b(0x14, 0);
    b(0x2a, 1); b(0x2b, 0); b(0x34, 0); b(0x45, 1);
    for (let q = 0x64; q <= 0x78; q += 4) d(q, 0);
    b(0x7c, 0); b(0x28, 1); d(0x80, 0); d(0x2c, 0); d(0x30, 0); b(0x47, 0);
    d(0x15, 0); w(0x19, 0);
    b(0xe, 0xff); b(0xf, 0xff); b(0x15, 3); b(0x18, 1); b(0x10, 0); w(0xc, 3);
    return t;
  });

  // 0097cf80 (cdecl: text, format, one value): msvcr71 _vsnprintf (import
  // 00ab5134) into a 0x400-byte stack buffer (E-0x400; only %d / %ld
  // formats are modelled, the result is far below the limit), then the
  // text set from it (0097cbb0).
  def(0x0097cf80, 3, null, (R, _c, str, fmt, v) => {
    const E = R.sp, buf = u32(E - 0x400);
    sprintfD(R, buf, fmt, v);
    return at(R, u32(E - 0x408), 0x0097cbb0, u32(str), buf);
  });
  // 0097d840 (text, number): -99..99 and 1950..2010 come from the tables
  // of ready texts at 00eed77c / 00eecff8 (12 bytes each; a tail jump to
  // 0097ab00 with the argument slot replaced); any other number is
  // formatted with "%ld" (0097cf80).
  def(0x0097d840, 1, null, (R, t, v) => {
    const E = R.sp;
    v |= 0;
    if (v >= -0x63 && v <= 0x63) return at(R, E, 0x0097ab00, t, u32(0x00eed77c + v * 12));
    if (v >= 0x79e && v <= 0x7da) return at(R, E, 0x0097ab00, t, u32(0x00eecff8 + (v * 3 - 0x16da) * 4));
    return at(R, u32(E - 0x10), 0x0097cf80, null, u32(t), 0x00aced94, u32(v));
  });
  // 00977f10 (text pointer at +0; start, unit): the first index from start
  // whose unit equals the given one, or the length.
  def(0x00977f10, 2, 'u32', (R, t, from, unit) => {
    const m = R.m;
    const node = m.u32(u32(t));
    const n = m.u16(u32(node + 4));
    let k = from | 0;
    if (k >= n) return n;
    const data = m.u32(u32(node + 8));
    for (; k < n; k++) if (m.u16(u32(data + k * 2)) === (unit & 0xffff)) return u32(k);
    return n;
  });

  // 00979e30 (interned-text pool; bytes, length): the hash (rotate left
  // by 5, xor each byte) picks a chain (+0x10, 0x2000 buckets); the first
  // node with that hash (+0) whose units at +0x10 equal the bytes and the
  // terminator. 0 when none.
  def(0x00979e30, 2, 'u32', (R, pool, src, len) => {
    const m = R.m;
    src = u32(src); len |= 0;
    let h = 0;
    for (let k = 0; k < len; k++) h = u32(((h << 5) | ((h >>> 26) & 0x1f)) ^ m.u8(u32(src + k)));
    for (let n = m.u32(u32(m.u32(u32(pool + 0x10)) + (h & 0x1fff) * 4)); n; n = m.u32(u32(n + 4))) {
      if (m.u32(n) !== h) continue;
      let k = 0;
      for (; k < len + 1; k++) if (m.u16(u32(n + 0x10 + 2 * k)) !== m.u8(u32(src + k))) break;
      if (k >= len + 1) return n;
    }
    return 0;
  });
  // 00977180 (text node: length +4, units +8; start, set of bytes): the
  // first index from start whose unit is one of the set's bytes, or the
  // length. A one-byte set goes to 00975ea0.
  def(0x00977180, 2, 'u32', (R, node, from, set) => {
    const m = R.m;
    node = u32(node); set = u32(set);
    let len = 0;
    while (m.u8(u32(set + len))) len++;
    if (len === 1) return at(R, u32(R.sp - 0x14), 0x00975ea0, node, from, m.u8(set));
    const n = m.u16(u32(node + 4));
    let k = from | 0;
    if (k >= n) return n;
    const data = m.u32(u32(node + 8));
    const cs = [];
    for (let j = 0; j < len; j++) cs.push(m.u8(u32(set + j)));
    for (; k < n; k++) if (cs.includes(m.u16(u32(data + k * 2)))) return u32(k);
    return n;
  });

  // -- 00820430 RESERVES::load and its own callees (W1-J3c) --------------------------
  const TIDY = (R, sp) => {
    const m = R.m, o = m.u32(0x00d4bd14), Y = u32(sp);
    let f = null;
    if (m.u32(u32(m.u32(o) + 8)) === 0x009c68d0 && m.u32(u32(o + 0x501c)) === 0) {
      const node = m.u32(u32(o + 4)), next = m.u32(u32(o + 0x5028));
      if (m.u32(u32(m.u32(next) + 0x10)) === 0x009c6410 && m.u32(u32(next + 0x10)) !== 0) {
        f = { node, next, len: m.u16(u32(node + 4)), cap: m.u16(u32(node + 6)), text: m.u32(u32(node + 8)), part: m.u32(u32(next + 0x10)), to: m.u32(u32(m.u32(u32(next + 0x10)) + 0x28)) };
      }
    }
    const r = vat(R, sp, o, 8);
    if (f !== null) {
      const w = (k, v) => m.w32(u32(Y - k), v), args = [f.next, f.text, f.len, u32(f.node + 8), u32(f.node + 6)];
      let fs = null;
      try { fs = m.u32(0x0efe0000); } catch (e) { /* no thread block */ }
      w(8, f.len + 1); w(0xc, f.next); w(0x10, 0x009c68f2);
      w(0x14, f.cap); w(0x20, o); w(0x28, f.cap); w(0x2c, f.text); w(0x30, 0x0047b098);
      args[0] = f.len + 1;
      const Z = 0x3c, X = Z + 0x2c;                         // 009c6410, 009c63a0
      args.forEach((v, i) => { w(Z - 4 - 4 * i, v); w(Z + 0x28 - 4 * i, v); });
      w(Z, 0x0047b083);
      w(Z + 4, 0xffffffff); w(Z + 8, 0x00a8fb5b); if (fs !== null) w(Z + 0xc, fs); w(Z + 0x10, f.next); w(Z + 0x14, f.node);
      w(X, 0x009c64a7);
      w(X + 4, f.node + 8); w(X + 8, f.text); w(X + 0xc, f.next);
      w(X + 0x14, f.len); w(X + 0x18, f.text); w(X + 0x1c, f.to); w(X + 0x20, 0x009c63cc); w(X + 0x24, f.part);
      if (m.u32(u32(m.u32(f.next) + 8)) === 0x009c60e0) {   // then that pool's own
        w(4, 0xffffffff); w(8, 0x00a8fb5b); if (fs !== null) w(0xc, fs); w(0x10, f.next); w(0x18, 0x009c6101);
      }
    }
    return r;
  };
  // drop one reference of a text node (u16 +0; 0xffff: static); at 0 it
  // is released (0047f480 with 1, entered at sp)
  function dropNode(R, sp, n) {
    const m = R.m;
    const c = m.u16(n);
    if (c >= 0xffff) return;
    m.w16(n, (c - 1) & 0xffff);
    if (((c - 1) & 0xffff) === 0) at(R, sp, 0x0047f480, n, 1);
  }
  function strlen(m, p) { let n = 0; while (m.u8(u32(p + n))) n++; return n; }
  // 0047b6f0 (pointer array destructor): vftable 00aeb9f0, the block freed
  // (00a3ff52) and cleared, the count cleared.
  def(0x0047b6f0, 0, null, (R, a) => {
    const m = R.m, E = R.sp;
    a = u32(a);
    const p = m.u32(u32(a + 4));
    m.w32(a, 0x00aeb9f0);
    if (p) {
      at(R, u32(E - 0xc), 0x00a3ff52, null, p);
      m.w32(u32(a + 4), 0);
    }
    m.w32(u32(a + 8), 0);
  });
  // 00481400 (text node; from, to): the units from..to (inclusive) cut
  // out; nothing when to < from (signed). The new length (length - to +
  // from - 1) is kept in to's own slot. Held only by the caller (u16 +0 is
  // 1): in place (room made first, 0047bd50; the tail moved down, 0047a710;
  // terminated; the length set; the pools tidied). Else a new node
  // (00480da0, 0047aff0 with the first `from` units and room for the new
  // length + 1) takes the tail, the old node loses a reference, the pools
  // are tidied, and the new node is returned (its address replaces to's
  // slot first).
  def(0x00481400, 2, 'u32', (R, n, from, to) => {
    const m = R.m, E = R.sp;
    n = u32(n); from |= 0; to |= 0;
    if (to < from) return n;
    const len = m.u16(u32(n + 4));
    m.w32(u32(E + 8), u32(len - to + from - 1));
    if (m.u16(n) === 1) {
      at(R, u32(E - 0x24), 0x0047bd50, n, len);
      const k = u32(m.u16(u32(n + 4)) - to - 1);
      const d = m.u32(u32(n + 8));
      const dst = u32(d + from * 2);
      at(R, u32(E - 0x2c), 0x0047a710, null, dst, u32(d + to * 2 + 2), k);
      m.w16(u32(dst + k * 2), 0);
      m.w16(u32(n + 4), m.u16(u32(E + 8)));
      TIDY(R, u32(E - 0x20));
      return n;
    }
    const nn = u32(at(R, u32(E - 0x24), 0x00480da0, null, 0x14));
    m.w32(u32(E + 8), nn);
    if (!nn) throw new Error('00481400: new node gave 0 (the original faults)');
    const r = u32(at(R, u32(E - 0x2c), 0x0047aff0, nn, m.u32(u32(n + 8)), u32(from), u32(len - to + from)));
    const k = u32(m.u16(u32(n + 4)) - to - 1);
    const dst = u32(m.u32(u32(r + 8)) + m.u16(u32(r + 4)) * 2);
    m.w32(u32(E + 8), dst);
    at(R, u32(E - 0x2c), 0x0047a710, null, dst, u32(m.u32(u32(n + 8)) + to * 2 + 2), k);
    m.w16(u32(m.u32(u32(E + 8)) + k * 2), 0);
    m.w16(u32(r + 4), (m.u16(u32(r + 4)) + k) & 0xffff);
    dropNode(R, u32(E - 0x24), n);
    TIDY(R, u32(E - 0x20));
    return r;
  });
  // 0097b650 (interned-text pool; bytes, length, pick): the node for the
  // narrow text. When the pool has an entry for it (00979e30) with a list
  // of variants (+0xc: count +0, first +4, linked at +8), variant pick %
  // count is taken: with the flag at 00f8e6a7 set, its number (+4) is
  // formatted ("%ld" at 00aced94) and set on the shared empty node
  // (0097b4b0); else the variant's entry's owner node (+8 of [variant])
  // gains a reference and is returned, or, with no owner yet, a new node
  // (00480da0, 00979df0) over the entry's text becomes its owner. With no
  // such entry: the pools made (009c6b20), the shared empty node gains a
  // reference and is set to the bytes (0097b4b0).
  def(0x0097b650, 3, 'u32', (R, pool, src, len, pick) => {
    const m = R.m, E = R.sp;
    pool = u32(pool); src = u32(src); len |= 0;
    const e = u32(at(R, u32(E - 0x34), 0x00979e30, pool, src, u32(len)));
    const c = e ? m.u32(u32(e + 0xc)) : 0;
    const fromEmpty = (s, l) => {
      at(R, u32(E - 0x2c), 0x009c6b20, null);
      const z = m.u32(0x00eedc64);
      if (m.u16(z) < 0xffff) m.w16(z, m.u16(z) + 1);
      return u32(at(R, u32(E - 0x34), 0x0097b4b0, m.u32(0x00eedc64), s, u32(l)));
    };
    if (!(e && c && (m.u32(c) | 0) > 0)) return fromEmpty(src, len);
    let idx = u32(pick) % m.u32(c);
    let v = m.u32(u32(c + 4));
    while (idx-- > 0) v = m.u32(u32(v + 8));
    if (m.u8(0x00f8e6a7)) {
      const buf = u32(E - 0x18);
      sprintfD(R, buf, 0x00aced94, m.u32(u32(v + 4)));
      return fromEmpty(buf, strlen(m, buf));
    }
    const ent = m.u32(v);
    const o = m.u32(u32(ent + 8));
    if (o) {
      if (m.u16(o) < 0xffff) m.w16(o, m.u16(o) + 1);
      return o;
    }
    let k = 0;
    while (m.u16(u32(ent + 0x10 + 2 * k))) k++;
    const nn = u32(at(R, u32(E - 0x30), 0x00480da0, null, 0x14));
    m.w32(u32(E + 4), nn);
    const r = nn ? u32(at(R, u32(E - 0x38), 0x00979df0, nn, pool, u32(ent + 0x10), u32(k))) : 0;
    m.w32(u32(ent + 8), r);
    return r;
  });
  // 0097bd50 (text node; narrow text, pick): the node for the text
  // (0097b650 on the pool at 00eedc6c); this node loses a reference; the
  // pools tidied. Returns the new node.
  def(0x0097bd50, 2, 'u32', (R, n, s, pick) => {
    const m = R.m, E = R.sp;
    n = u32(n); s = u32(s);
    const r = u32(at(R, u32(E - 0x18), 0x0097b650, m.u32(0x00eedc6c), s, u32(strlen(m, s)), u32(pick)));
    dropNode(R, u32(E - 0x10), n);
    TIDY(R, u32(E - 0xc));
    return r;
  });
  // 0097d920 (STRING; narrow text, pick): an empty text gives the shared
  // empty STRING (0097ab00 with 00eedc3c). A text ending in a space is set
  // as it is (0097cbb0) and then 0097c730(pick). Else the leading spaces
  // are skipped (their count kept in the slot of the pushed ecx), the rest
  // goes through 0097bd50; the length is kept in pick's slot. Then each
  // marker unit of the set at 00c45ce8 from the start: doubled -> one
  // copy cut (00481400) and the search goes on after it; followed by '%'
  // -> left; else cut up to its closing unit ('>' for '<', else ']'; the
  // end when none), the length adjusted. Last, the skipped spaces are put
  // back in front (0097b350). Returns this.
  def(0x0097d920, 2, 'u32', (R, t, s, pick) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    if (m.u8(s) === 0) { at(R, u32(E - 0x14), 0x0097ab00, t, 0x00eedc3c); return t; }
    const len0 = strlen(m, s);
    if (m.u8(u32(s + len0 - 1)) === 0x20) {
      at(R, u32(E - 0x18), 0x0097cbb0, t, s);
      at(R, u32(E - 0x18), 0x0097c730, t, m.u32(u32(E + 8)));
      return t;
    }
    let lead = 0;
    m.w32(u32(E - 4), 0);
    if (m.u8(s) === 0x20) {
      while (m.u8(u32(s + lead + 1)) === 0x20) lead++;
      lead++;
      m.w32(u32(E - 4), lead);
    }
    const r = u32(at(R, u32(E - 0x20), 0x0097bd50, m.u32(u32(t + 4)), u32(s + lead), m.u32(u32(E + 8))));
    m.w32(u32(t + 4), r);
    m.w32(u32(E + 8), m.u16(u32(r + 4)));
    const find = from => at(R, u32(E - 0x20), 0x00977180, m.u32(u32(t + 4)), u32(from), 0x00c45ce8) | 0;
    let i = find(0);
    while (i < (m.u32(u32(E + 8)) | 0)) {
      const node = m.u32(u32(t + 4));
      const n = m.u16(u32(node + 4));
      const unit = q => (u32(q) <= n ? m.u16(u32(m.u32(u32(node + 8)) + q * 2)) : 0);
      const bp = unit(i), j = i + 1, ax = unit(j);
      if (ax === bp) {
        m.w32(u32(t + 4), at(R, u32(E - 0x20), 0x00481400, node, u32(i), u32(i)));
        m.w32(u32(E + 8), u32(m.u32(u32(E + 8)) - 1));
        i = j;
      } else if (ax === 0x25) {
        i = j;
      } else {
        const close = bp === 0x3c ? 0x3e : 0x5d;
        let q = j;
        for (; q < n; q++) if (m.u16(u32(m.u32(u32(node + 8)) + q * 2)) === close) break;
        if (q >= n) q = n;
        m.w32(u32(t + 4), at(R, u32(E - 0x20), 0x00481400, node, u32(i), u32(q)));
        m.w32(u32(E + 8), u32(m.u32(u32(E + 8)) + i - q - 1));
      }
      i = find(i);
    }
    lead = m.u32(u32(E - 4));
    if (lead) m.w32(u32(t + 4), at(R, u32(E - 0x24), 0x0097b350, m.u32(u32(t + 4)), 0, s, lead));
    return t;
  });
  // 008b9bb0 / 008ba260 (reserve competition constructors): the base
  // (008bbac0(a, 8) / 007bb480(a, 8, 0)), vftables (00c4163c, +0xc
  // 00c4162c / 00c417a4, +0xc 00c41794), two names from the narrow texts
  // at 00c0c530 (+0x18, copied to +0x28) and 00c41610 (+0x38) (0097d920),
  // flags +0x24 / +0x34 cleared, +0x4c = the parent, +0x48 = its +0x88 (0
  // without one), u16 +0x60 = 1, +0x10 = 0, the code byte (+0x134 /
  // +0x128) and +0x80 = the parent's vf +0x20(1), u8 +0x63 = 0081f420(the
  // code). 008ba260 also sets +0x11c (vftable 00c2914c, +0x120 = 0, u8
  // +0x124 = 0) and +8 = its first argument. Returns this.
  function resCtor(R, t, E, base, vt, code, parent, codeAt) {
    const m = R.m;
    m.w32(u32(t), vt[0]);
    m.w32(u32(t + 0xc), vt[1]);
    at(R, u32(E - 0x28), 0x0097d920, u32(t + 0x18), 0x00c0c530, 0);
    m.w8(u32(t + 0x24), 0);
    at(R, u32(E - 0x24), 0x0097ab00, u32(t + 0x28), u32(t + 0x18));
    m.w8(u32(t + 0x34), 0);
    at(R, u32(E - 0x28), 0x0097d920, u32(t + 0x38), 0x00c41610, 0);
    m.w32(u32(t + 0x4c), parent);
    m.w32(u32(t + 0x48), parent ? m.u32(u32(parent + 0x88)) : 0);
    m.w16(u32(t + 0x60), 1);
    m.w32(u32(t + 0x10), 0);
    m.w8(u32(t + codeAt), code & 0xff);
    if (!parent) throw new Error('reserve constructor: no parent competition (the original faults)');
    m.w32(u32(t + 0x80), vat(R, u32(E - 0x24), parent, 0x20, 1));
    m.w8(u32(t + 0x63), at(R, u32(E - 0x24), 0x0081f420, null, m.u8(u32(t + codeAt))) & 0xff);
    return t;
  }
  def(0x008ba260, 4, 'u32', (R, t, a, b, parent, code) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(E - 0x10), t);
    at(R, u32(E - 0x2c), 0x007bb480, t, b, 8, 0);
    m.w32(u32(t + 0x11c), 0x00c2914c);
    m.w32(u32(t + 0x120), 0);
    m.w8(u32(t + 0x124), 0);
    m.w32(u32(t + 8), a);
    return resCtor(R, t, E, null, [0x00c417a4, 0x00c41794], u32(code), u32(parent), 0x128);
  });
  def(0x008b9bb0, 3, 'u32', (R, t, a, parent, code) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    at(R, u32(E - 0x28), 0x008bbac0, t, a, 8);
    m.w32(u32(E - 0x10), t);
    return resCtor(R, t, E, null, [0x00c4163c, 0x00c4162c], u32(code), u32(parent), 0x134);
  });
  // 008b9cb0 (reserve group, the parent's stage record r): +0x130 = r; a
  // local date (00ab53bc, 0 / 1900) set (009773e0) to day i8 r+0x15 of
  // month u8 r+0x16, year 2000, and moved on 8 (009762d0): +0x6b = its
  // month (00976160), +0x6c = 0; then to day i8 r+0x17 of month u8 r+0x18,
  // year 2000 when that month is after r+0x16's (signed), else 2001, moved
  // on 8 (009761a0): +0x6d = its month, +0x6e = '0' + its year's low byte;
  // +0x69 = r's u8 +3. The pushed day words keep the upper halves the
  // original's registers had (this's; 0; 00d4 from 00976160's table).
  def(0x008b9cb0, 1, null, (R, t, r) => {
    const m = R.m, E = R.sp;
    t = u32(t); r = u32(r);
    const D = u32(E - 0x14);
    m.w32(D, 0x00ab53bc);
    m.w16(u32(D + 6), 0x76c);
    m.w16(u32(D + 4), 0);
    m.w32(u32(t + 0x130), r);
    at(R, u32(E - 0x30), 0x009773e0, D, u32((t & 0xffff0000) | (i8(m.u8(u32(r + 0x15))) & 0xffff)), m.u8(u32(r + 0x16)), 0x7d0, 0);
    let p = u32(at(R, u32(E - 0x24), 0x009762d0, D, 8));
    m.w16(u32(D + 6), m.u16(u32(p + 6)));
    m.w16(u32(D + 4), m.u16(u32(p + 4)));
    m.w8(u32(t + 0x6b), at(R, u32(E - 0x20), 0x00976160, D) & 0xff);
    const q = m.u32(u32(t + 0x130));
    m.w8(u32(t + 0x6c), 0);
    const mo1 = m.u8(u32(q + 0x16)), mo2 = m.u8(u32(q + 0x18));
    const day2 = i8(m.u8(u32(q + 0x17))) & 0xffff;
    m.w32(u32(E - 0x20), 0);
    if (i8(mo2) > i8(mo1)) at(R, u32(E - 0x30), 0x009773e0, D, day2, mo2, 0x7d0, 0);
    else at(R, u32(E - 0x30), 0x009773e0, D, u32(0x00d40000 | day2), mo2, 0x7d1, 0);
    p = u32(at(R, u32(E - 0x24), 0x009761a0, D, 8));
    m.w16(u32(D + 6), m.u16(u32(p + 6)));
    m.w16(u32(D + 4), m.u16(u32(p + 4)));
    m.w8(u32(t + 0x6d), at(R, u32(E - 0x20), 0x00976160, D) & 0xff);
    m.w8(u32(t + 0x6e), (m.u8(u32(D + 6)) + 0x30) & 0xff);
    m.w8(u32(t + 0x69), m.u8(u32(r + 3)));
  });
  // 00820430 RESERVES::load (folder): 009824d0 with the byte at 00d0d30c
  // gives the competition list L; the member named at 00c291a0. Cannot
  // open: an error line, the local array dropped, the stream closed, false.
  // For each item of L (i8 count +0x14, vf +0x24 on +0xc, the index a
  // stack byte whose upper bytes are what was there) whose +0xc is set and
  // u8 +0x14 not 0, with R the object at [item +0x28] +0x30: for k = 0..4
  // (4 only from stream version 2): a u32 id (-1: none); a u8 code; the
  // competition with that id (00d54ee0: below its +0x14 in the array at
  // +0xc, else below the count of the array at [+0]); a 0x12c-byte reserve
  // competition (008ba260 with the id, the found competition's vf +8, its
  // +0x4c and the code word) into R +0x10 + 4k and the local array
  // (00453180); then for each of R's i8 +0xc groups (vf +0x24 on +4, the
  // index again a stack byte) whose u8 +0x19 is k: a u8 count of u32 ids,
  // each a 0x138-byte reserve child (008b9bb0 with the id, the list item's
  // +0xc and the group's +0x19), dated (008b9cb0), +0x11c = the k-th
  // reserve competition, appended to that one's +0x11c (vf +4), to the
  // group's +4 (vf +4) and to the local array. Then 00730ae0 on the local
  // array, and each item not done yet (vf +0x20) loads itself (vf +0xf8
  // with the folder). Closed, the array dropped, closed again: true.
  // Failures: a failed id read closes (false); a failed code read, an id
  // of -1 there or not found destroys the stream (false); a constructor
  // giving 0 or a failed group read destroys the array (0047b6f0) and the
  // stream (false); a failed item load closes (false).
  def(0x00820430, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4dc);
    const FS = u32(S + 0x94), NAME = u32(S + 0x58), AR = u32(S + 0x14);
    folder = u32(folder);
    at(R, u32(S - 4), FS_CTOR, FS);
    const L = u32(at(R, u32(S - 8), 0x009824d0, 0, m.u8(0x00d0d30c)));
    m.w32(u32(S + 0x40), L);
    m.w32(AR, 0x00aeb9f0);
    m.w32(u32(S + 0x18), 0);
    m.w32(u32(S + 0x1c), 0);
    m.w32(u32(S + 0x2c), u32(S - 0x1c));
    const ok = openMember(R, S, FS, NAME, folder, 0x00c291a0);
    m.w32(NAME, VT_FILE_TYPE0);
    const dropLocal = () => {
      const p = m.u32(u32(S + 0x18));
      m.w32(AR, 0x00aeb9f0);
      if (p) { m.w32(u32(S - 4), p); R.free(p); m.w32(u32(S + 0x18), 0); }
      m.w32(u32(S + 0x1c), 0);
    };
    const failClose = () => { dropLocal(); closeAgain(R, u32(S - 4), FS); return 0; };
    const failDestroy = () => { dropLocal(); at(R, u32(S - 4), FS_DTOR, FS); return 0; };
    const failArray = () => { at(R, u32(S - 4), 0x0047b6f0, AR); at(R, u32(S - 4), FS_DTOR, FS); return 0; };
    if (!ok) {
      at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00c291ac, 0);
      return failClose();
    }
    const ver = () => m.u16(u32(S + 0x4be));
    m.w8(u32(S + 0x28), 0);
    if (i8(m.u8(u32(L + 0x14))) > 0) {
      do {
        const item = u32(vat(R, u32(S - 8), u32(L + 0xc), 0x24, m.u32(u32(S + 0x28))));
        m.w32(u32(S + 0x2c), item);
        if (m.u32(u32(item + 0xc)) !== 0 && m.u8(u32(item + 0x14)) !== 0) {
          const res = m.u32(u32(m.u32(u32(item + 0x28)) + 0x30));
          for (let k = 0; k < 5; k++) {
            m.w8(u32(S + 0x13), k);
            if (k > 3 && ver() < 2) continue;
            m.w32(u32(S + 0x30), k);
            const slot = u32(S + 0x44 + 4 * k);
            if (!(at(R, u32(S - 8), RD_U32, FS, slot) & 0xff)) return failClose();
            if (m.u32(slot) === 0xffffffff) continue;
            if (!(at(R, u32(S - 8), RD_U8, FS, u32(S + 0x38)) & 0xff)) return failDestroy();
            const id = m.u32(slot);
            if (id === 0xffffffff) return failDestroy();
            let c = m.u32(0x00d54ee0), comp = 0;
            if ((id | 0) < (m.u32(u32(c + 0x14)) | 0)) comp = vat(R, u32(S - 8), u32(c + 0xc), 0x24, id);
            else {
              c = m.u32(c);
              if ((id | 0) < (m.u32(u32(c + 8)) | 0)) comp = vat(R, u32(S - 8), c, 0x24, id);
            }
            comp = u32(comp);
            if (!comp) return failDestroy();
            const o = u32(at(R, u32(S - 8), 0x0071d440, 0, 0x12c));
            m.w32(u32(S + 0x34), o);
            let rc = 0;
            if (o) {
              m.w32(u32(S - 4), m.u32(u32(S + 0x38)));
              m.w32(u32(S - 8), m.u32(u32(comp + 0x4c)));
              const v = vat(R, u32(S - 0xc), comp, 8);
              rc = u32(at(R, u32(S - 0x14), 0x008ba260, o, id, v, m.u32(u32(comp + 0x4c)), m.u32(u32(S + 0x38))));
            }
            m.w32(u32(res + m.u32(u32(S + 0x30)) * 4 + 0x10), rc);
            if (!rc) return failArray();
            at(R, u32(S - 8), 0x00453180, AR, rc);
            m.w8(u32(S + 0x24), 0);
            if (i8(m.u8(u32(res + 0xc))) > 0) {
              do {
                const g = u32(vat(R, u32(S - 8), u32(res + 4), 0x24, m.u32(u32(S + 0x24))));
                if (m.u8(u32(g + 0x19)) === m.u8(u32(S + 0x13))) {
                  if (!(at(R, u32(S - 8), RD_U8, FS, u32(S + 0x23)) & 0xff)) return failArray();
                  if (i8(m.u8(u32(S + 0x23))) > 0) {
                    let b = 0;
                    do {
                      if (!(at(R, u32(S - 8), RD_U32, FS, u32(S + 0x3c)) & 0xff)) return failDestroy();
                      const o2 = u32(at(R, u32(S - 8), 0x0071d440, 0, 0x138));
                      m.w32(u32(S + 0x34), o2);
                      const q = o2 ? u32(at(R, u32(S - 0x10), 0x008b9bb0, o2, m.u32(u32(S + 0x3c)),
                        m.u32(u32(m.u32(u32(S + 0x2c)) + 0xc)), m.u8(u32(g + 0x19)))) : 0;
                      if (!q) return failArray();
                      at(R, u32(S - 8), 0x008b9cb0, q, g);
                      const kk = m.u32(u32(S + 0x30));
                      m.w32(u32(q + 0x11c), m.u32(u32(res + kk * 4 + 0x10)));
                      vat(R, u32(S - 8), u32(m.u32(u32(res + kk * 4 + 0x10)) + 0x11c), 4, q);
                      vat(R, u32(S - 8), u32(g + 4), 4, q);
                      at(R, u32(S - 8), 0x00453180, AR, q);
                      b = (b + 1) & 0xff;
                    } while (i8(b) < i8(m.u8(u32(S + 0x23))));
                  }
                }
                m.w8(u32(S + 0x24), (m.u8(u32(S + 0x24)) + 1) & 0xff);
              } while (i8(m.u8(u32(S + 0x24))) < i8(m.u8(u32(res + 0xc))));
            }
          }
        }
        m.w8(u32(S + 0x28), (m.u8(u32(S + 0x28)) + 1) & 0xff);
      } while (i8(m.u8(u32(S + 0x28))) < i8(m.u8(u32(L + 0x14))));
    }
    at(R, u32(S - 0xc), 0x00730ae0, DB, AR, 1);
    for (let i = 0; i < (m.u32(u32(S + 0x1c)) | 0); i++) {
      const e = u32(vat(R, u32(S - 8), AR, 0x24, i));
      if (vat(R, u32(S - 4), e, 0x20) & 0xff) continue;
      const e2 = u32(vat(R, u32(S - 8), AR, 0x24, i));
      if (!(vat(R, u32(S - 8), e2, 0xf8, folder) & 0xff)) return failClose();
    }
    at(R, u32(S - 4), FS_CLOSE, FS);
    failClose();
    return 1;
  }, { keepDead: true });

  // -- ACTUAL_COMP::load (007bba00) and the league stage it reads (W1-J3c) -------------
  // 007e1450 (element constructor of 007eda80's array; no ledger row):
  // the fields of a 0x48-byte record cleared in the original's order.
  def(0x007e1450, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w32(u32(t + 8), 0); m.w32(u32(t + 0xc), 0); m.w16(u32(t + 0x44), 0); m.w8(u32(t + 0x47), 0);
    for (const b of [0x10, 0x20, 0x30]) {
      m.w32(u32(t + b), 0);
      for (const q of [8, 7, 6, 5, 4]) m.w8(u32(t + b + q), 0);
      for (const q of [0xe, 0xc, 0xa]) m.w16(u32(t + b + q), 0);
    }
    return t;
  });
  // 007e5200 (LEAGUE_SETTINGS vf +0x28, stream; no read is checked except
  // where said): u16 +8 (009741e0), u8 +0xa, +0xb; +0xc a u16, or before
  // game version 5 (i8 00d247f4) a u8 widened; u8 +0x29, +0x2a, +0x2b,
  // +0x35, +0x34, +0xe, +0xf, +0x28, +0x7c, +0x10, +0x44, +0x45; u32
  // +0x2c, +0x30; u8 +0x11..+0x14; u8 +0x15..+0x1a, except +0x19 cleared
  // before version 6 and +0x1a before 11; +0x46 = 2; from 10 u8 +0x47. Two
  // stream helpers in the frame (vftables 00c26a34 on +0x1c, 00c26a44 on
  // +0x48) read their arrays (vf +8). A u8 count (into the stream
  // argument's slot) of 10-byte records (u16, u8, u16, u16, u8, u8, read
  // into the frame) passed by value to +0x38's vf +4. A u8 flag: three
  // blocks of i8 +0xb bytes at +0x64, +0x68, +0x6c read byte by byte; the
  // same for +0x70, +0x74, +0x78. A u8 count of objects made by 008b5f40
  // from a byte (the whole frame word is passed) that read themselves (vf
  // +8; failure or none made: false) and go to +0x58 (vf +4). A u8 flag: a
  // 0x10-byte record at +0x80 (defaults) read by 007e17d0. Last 007f1690.
  // True.
  def(0x007e5200, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x40);
    t = u32(t); s = u32(s);
    const gv = () => i8(m.u8(0x00d247f4));
    const r8 = p => at(R, u32(S - 8), RD_U8, s, u32(p)) & 0xff;
    const r16 = p => at(R, u32(S - 8), RD_U16, s, u32(p)) & 0xff;
    m.w32(u32(S + 0x18), 0x00c26a34); m.w32(u32(S + 0x1c), u32(t + 0x1c));
    m.w32(u32(S + 0x20), 0x00c26a44); m.w32(u32(S + 0x24), u32(t + 0x48));
    at(R, u32(S - 8), RD_U16B, s, u32(t + 8));
    r8(t + 0xa); r8(t + 0xb);
    if (gv() >= 5) r16(t + 0xc);
    else { r8(S + 0x13); m.w16(u32(t + 0xc), m.u8(u32(S + 0x13))); }
    for (const q of [0x29, 0x2a, 0x2b, 0x35, 0x34, 0xe, 0xf, 0x28, 0x7c, 0x10, 0x44, 0x45]) r8(t + q);
    at(R, u32(S - 8), RD_U32, s, u32(t + 0x2c));
    at(R, u32(S - 8), RD_U32, s, u32(t + 0x30));
    for (let q = 0x11; q <= 0x14; q++) r8(t + q);
    for (let b = 0; b < 6; b++) {
      if (gv() < 6 && b === 4) m.w8(u32(t + 0x19), 0);
      else if (gv() < 0xb && b === 5) m.w8(u32(t + 0x1a), 0);
      else r8(t + 0x15 + b);
    }
    m.w8(u32(t + 0x46), 2);
    if (gv() >= 0xa) r8(t + 0x47);
    vat(R, u32(S - 8), u32(S + 0x18), 8, s);
    vat(R, u32(S - 8), u32(S + 0x20), 8, s);
    r8(S + 0x44);
    for (let b = 0; i8(b) < i8(m.u8(u32(S + 0x44))); b = (b + 1) & 0xff) {
      r16(S + 0x28); r8(S + 0x2a); r16(S + 0x2c); r16(S + 0x2e); r8(S + 0x30); r8(S + 0x31);
      const w2 = u32((m.u32(u32(S - 4)) & 0xffff0000) | m.u16(u32(S + 0x30)));
      vat(R, u32(S - 0x10), u32(t + 0x38), 4, m.u32(u32(S + 0x28)), m.u32(u32(S + 0x2c)), w2);
    }
    for (const base of [0x64, 0x70]) {
      r8(S + 0x12);
      if (!m.u8(u32(S + 0x12))) continue;
      for (let k = 0; k < 3; k++) {
        m.w32(u32(t + base + 4 * k), u32(at(R, u32(S - 8 - 4 * k), NEW, 0, u32(i8(m.u8(u32(t + 0xb)))))));
      }
      for (let b = 0; i8(b) < i8(m.u8(u32(t + 0xb))); b = (b + 1) & 0xff) {
        for (let k = 0; k < 3; k++) r8(u32(m.u32(u32(t + base + 4 * k)) + i8(b)));
      }
    }
    r8(S + 0x44);
    for (let b = 0; i8(b) < i8(m.u8(u32(S + 0x44))); b = (b + 1) & 0xff) {
      r8(S + 0x14);
      const o = u32(at(R, u32(S - 8), 0x008b5f40, null, m.u32(u32(S + 0x14))));
      if (!o || !(vat(R, u32(S - 8), o, 8, s) & 0xff)) return 0;
      vat(R, u32(S - 8), u32(t + 0x58), 4, o);
    }
    r8(S + 0x12);
    if (m.u8(u32(S + 0x12))) {
      const o = newObj(R, u32(S - 8), 0x10);
      if (o) {
        for (const q of [0, 1, 2, 3, 4, 5]) m.w8(u32(o + q), 0);
        m.w8(u32(o + 0xe), 0xff); m.w8(u32(o + 0xd), 0xff); m.w8(u32(o + 8), 0); m.w8(u32(o + 7), 1);
        m.w8(u32(o + 6), 0); m.w8(u32(o + 0xc), 0); m.w16(u32(o + 0xa), 3); m.w8(u32(o + 9), 1);
      }
      m.w32(u32(t + 0x80), o);
      at(R, u32(S - 8), 0x007e17d0, o, s);
    }
    at(R, u32(S - 8), 0x007f1690, t, s);
    return 1;
  });
  // 007eda80 (LEAGUE_STAGE vf +0x58, stream): u8 +0x28, +0x2a, u16 +0x2c,
  // +0x2e, u8 +0x29; a u8 flag: a 0x84-byte settings object (007ed870) at
  // +0x24 reads itself (vf +0x28). A u8 count at +0x20 (the read's al is
  // returned when it fails): when not 0 it is stored at 00d55508 and the
  // settings' u8 +0xe (0 without settings) at 00d55509; a block of count
  // 0x48-byte records (the count in front; 00a400ac with 007e1450 /
  // 007e14c0) at +0x1c, each read by 007e80d0. A u16 count of 0x14-byte
  // objects (007e28e0) read by 007e0660 and appended to +0x30. From game
  // version 16 a u8 count (into the stream argument's slot) of references
  // by index (00548860 on the container at 00d54f20) appended to +0x48.
  // Last 007f13f0: its result as a bool. A failed read, new giving 0 or a
  // failed record: false.
  def(0x007eda80, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20);
    t = u32(t); s = u32(s);
    const r8 = (p, sp) => at(R, u32(sp || S - 8), RD_U8, s, u32(p)) & 0xff;
    if (!r8(t + 0x28) || !r8(t + 0x2a)) return 0;
    if (!(at(R, u32(S - 8), RD_U16, s, u32(t + 0x2c)) & 0xff)) return 0;
    if (!(at(R, u32(S - 8), RD_U16, s, u32(t + 0x2e)) & 0xff)) return 0;
    if (!r8(t + 0x29) || !r8(S + 0xb)) return 0;
    if (m.u8(u32(S + 0xb))) {
      let o = newObj(R, u32(S - 8), 0x84);
      if (o) o = u32(at(R, u32(S - 4), 0x007ed870, o));
      m.w32(u32(t + 0x24), o);
      notNull(o, '007eda80');
      if (!(vat(R, u32(S - 8), o, 0x28, s) & 0xff)) return 0;
    }
    if (!r8(t + 0x20, E - 0x2c)) return 0;
    const cnt = () => m.u8(u32(t + 0x20));
    if (cnt()) {
      m.w8(0x00d55508, cnt());
      const st = m.u32(u32(t + 0x24));
      m.w8(0x00d55509, st ? m.u8(u32(st + 0xe)) : 0);
      const n = i8(cnt());
      const o = u32(at(R, u32(E - 0x30), NEW, 0, u32(n * 0x48 + 4)));
      m.w32(u32(E - 0x10), o);
      let blk = 0;
      if (o) {
        m.w32(o, u32(n));
        blk = u32(o + 4);
        at(R, u32(E - 0x40), 0x00a400ac, 0, blk, 0x48, u32(n), 0x007e1450, 0x007e14c0);
      }
      m.w32(u32(t + 0x1c), blk);
      for (let b = 0; i8(b) < i8(cnt()); b = (b + 1) & 0xff) {
        if (!(at(R, u32(E - 0x30), 0x007e80d0, u32(m.u32(u32(t + 0x1c)) + i8(b) * 0x48), s) & 0xff)) return 0;
      }
    }
    const N = u32(E - 0x14);
    if (!(at(R, u32(E - 0x30), RD_U16, s, N) & 0xff)) return 0;
    for (let b = 0; i16(b) < i16(m.u16(N)); b = (b + 1) & 0xffff) {
      let o = newObj(R, u32(E - 0x30), 0x14);
      if (!o) return 0;
      o = u32(at(R, u32(E - 0x2c), 0x007e28e0, o));
      if (!o) return 0;
      if (!(at(R, u32(E - 0x30), 0x007e0660, o, s) & 0xff)) return 0;
      vat(R, u32(E - 0x30), u32(t + 0x30), 4, o);
    }
    if (i8(m.u8(0x00d247f4)) >= 0x10) {
      if (!(at(R, u32(E - 0x30), RD_U8, s, u32(E + 4)) & 0xff)) return 0;
      for (let b = 0; i8(b) < i8(m.u8(u32(E + 4))); b = (b + 1) & 0xff) {
        if (!(at(R, u32(E - 0x38), 0x00548860, DB, u32(E - 0x10), s, m.u32(0x00d54f20)) & 0xff)) return 0;
        vat(R, u32(E - 0x30), u32(t + 0x48), 4, m.u32(u32(E - 0x10)));
      }
    }
    return (at(R, u32(E - 0x30), 0x007f13f0, t, s) & 0xff) ? 1 : 0;
  });
  // msvcr71 swprintf (wide) for a format of literal units and %d (the
  // oracle's stand-in, crtfmt.py, models no more for it either)
  function swprintfD(R, buf, fmt, ...args) {
    const m = R.m;
    const out = [];
    let k = 0;
    const w = a => m.read(u32(a), 2);
    const unit = a => { const b = w(a); return b[0] | (b[1] << 8); };
    for (let p = u32(fmt), c; (c = unit(p)); p = u32(p + 2)) {
      if (c !== 0x25) { out.push(c); continue; }
      const d = unit(u32(p + 2));
      if (d !== 0x64) throw new Error('swprintf: conversion %' + String.fromCharCode(d) + ' not modelled');
      for (const ch of String(args[k++] | 0)) out.push(ch.charCodeAt(0));
      p = u32(p + 2);
    }
    out.forEach((x, i) => m.w16(u32(buf + 2 * i), x));
    m.w16(u32(buf + 2 * out.length), 0);
    return out.length;
  }
  // 00979560 (text; i16 n, value, extra): the key "number#n" (the wide
  // format at 00c459cc into a 0x64-byte frame buffer, swprintf import
  // 00ab514c), then 00978b90(value, 1, key, extra) on this.
  def(0x00979560, 3, null, (R, t, n, v, x) => {
    const E = R.sp, buf = u32(E - 0x64);
    swprintfD(R, buf, 0x00c459cc, i16(n));
    return at(R, u32(E - 0x7c), 0x00978b90, t, v, 1, buf, x);
  });
  // 007b4c80 (ACTUAL_COMP; out name): a local RAW_STRING (0097ac30, vftable
  // 00ab53f8) set to the narrow text at 00c21430 (0097cef0); this's vf +8
  // (no stack argument: the 00eeefe4 pushed first is 00979560's third)
  // gives the number filled in (00979560 with 1); out takes the text
  // (009817b0); the local dropped (009c58d0, 0097acb0).
  def(0x007b4c80, 1, null, (R, t, out) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c), L = u32(S + 4);
    t = u32(t);
    at(R, u32(S - 4), 0x0097ac30, L);
    m.w32(L, 0x00ab53f8);
    at(R, u32(S - 8), 0x0097cef0, L, 0x00c21430);
    m.w32(u32(S - 4), 0x00eeefe4);
    const v = vat(R, u32(S - 8), t, 8);
    at(R, u32(S - 0x10), 0x00979560, L, 1, v, 0x00eeefe4);
    at(R, u32(S - 8), 0x009817b0, u32(out), L);
    m.w32(L, 0x00ab53f8);
    at(R, u32(S - 4), 0x009c58d0, L);
    at(R, u32(S - 4), 0x0097acb0, L);
  });
  // 007bba00 ACTUAL_COMP::load (folder): the comp's member name (a name
  // object at S+0x480 made empty, 00981770, then 007b4c80); 009824d0 with
  // the byte at 00d0d30c gives the competition list L. The member opened
  // (version 0): cannot -> a message with this+0xc (0097cd70 on the text
  // at 00c21a44, 00979650, 00401290), closed again, false. The save's
  // version byte goes to 00d247f4. Then (any failed read destroys the
  // stream: false) u8 +0x97, +0xd4, +0x6b, +0x6c, +0x6d, +0x6e, u16 +0x7c
  // (009741e0); a u8 index (its frame word, upper bytes as found, goes to
  // L+0xc's vf +0x24) -> +0x80; u8 +0x88, +0x89, u16 +0x8a (009741e0), u8
  // +0x8c, +0x8d; a u8 flag -> a 0x20-byte object (007bb270) at +0x90
  // reads itself (vf +8); u16 +0x94 twice, u8 +0x96, +0x98, +0x99, +0xb4,
  // +0xd0, u16 +0xd2; a u8 flag -> a 0x10-byte array (vftable 00ae4b14,
  // u8 +0xc = 1) at +0x9c reads itself; a database reference at +0xb0
  // (0073bbe0). Version 2+: +0xec emptied (vf +0x18 with 1, 1) and a u16
  // count of 8-byte records (007b48a0) appended to it. Version 0x13+: u8
  // +0xd5. Version 0xd+: +0xe4 reads itself (vf +0x10). Version 0x15+: u8
  // +0x69, +0x68. A u8 flag (not checked) -> 00d24b30 = 1 / 2 / 3 by
  // version (below 2, below 0xe, else), a 0x644-byte object (007c5190 with
  // this) at +0x84 reads itself, 00d24b30 = 3. A u8 count of stages: a u8
  // kind 0..5 makes one (sizes 0x30 / 0x54 / 0x34 / 0x3c / 0x60 / 0x40,
  // constructors 007b8c40 / 0046de10 / 0081dd20 / 008b4d10 / 008b4a10 /
  // 008b4540) whose +0x18 = this and which reads itself (vf +0x58); kind 7
  // appends none (0); any other kind: an error line, closed, destroyed,
  // false; each appended to +0x70 (vf +4). A u16 count of 0x74-byte
  // objects (005ea110) that read themselves (vf +8), added to this+0xa0
  // (007b04b0 with 0). Two u16 counts of team references (0073bf10): the
  // first appended to +0xb8 (vf +4), the second given to 007b9d40; a
  // failed reference is skipped. vf +0x98 and vf +0x130 with the stream
  // (false: fail), vf +0x7c; closed, 00d247f4 = 0x15, destroyed. True.
  def(0x007bba00, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4c8);
    t = u32(t); folder = u32(folder);
    const FS = u32(S + 0x44), NM = u32(S + 0x480);
    m.w32(u32(S + 0x34), t);
    at(R, u32(S - 8), SET_NAME, NM, 0x00ab6849);
    at(R, u32(S - 4), FS_CTOR, FS);
    const L = u32(at(R, u32(S - 8), 0x009824d0, 0, m.u8(0x00d0d30c)));
    at(R, u32(S - 8), 0x007b4c80, t, NM);
    m.w32(u32(S - 4), 0); m.w32(u32(S - 8), 0); m.w32(u32(S - 0xc), 3);
    const ft = u32(S - 0x1c);
    m.w32(u32(S + 0x14), ft);
    m.w32(ft, VT_FILE_TYPE0);
    m.w32(ft, VT_FILE_TYPE);
    at(R, u32(S - 0x24), FT_INIT, ft, TYPE_DAT);
    m.w32(u32(S - 0x24), folder); m.w32(u32(S - 0x20), NM);
    const sp = R.sp;
    R.sp = u32(S - 0x28);
    let opened;
    try { opened = R.call(FS_OPEN, FS, folder, NM, ft, 3, 0, 0) & 0xff; } finally { R.sp = sp; }
    if (!opened) {
      const T = u32(S + 0x38);
      at(R, u32(S - 8), 0x0097cd70, T, 0x00c21a44);
      m.w32(T, 0x00ab53f8);
      at(R, u32(S - 0x10), 0x00979650, T, 1, t ? u32(t + 0xc) : 0, 0xffffffff);
      at(R, u32(S - 4), 0x00401290, T);
      closeAgain(R, u32(S - 4), FS);
      return 0;
    }
    const fail = () => { at(R, u32(S - 4), FS_DTOR, FS); return 0; };
    const ver = () => m.u16(u32(S + 0x46e));
    m.w8(0x00d247f4, m.u8(u32(S + 0x46e)));
    const r8 = p => at(R, u32(S - 8), RD_U8, FS, u32(p)) & 0xff;
    const r16 = p => at(R, u32(S - 8), RD_U16, FS, u32(p)) & 0xff;
    const r16b = p => at(R, u32(S - 8), RD_U16B, FS, u32(p)) & 0xff;
    for (const q of [0x97, 0xd4, 0x6b, 0x6c, 0x6d, 0x6e]) if (!r8(t + q)) return fail();
    if (!r16b(t + 0x7c) || !r8(S + 0x1b)) return fail();
    m.w32(u32(t + 0x80), vat(R, u32(S - 8), u32(L + 0xc), 0x24, m.u32(u32(S + 0x1b))));
    if (!r8(t + 0x88) || !r8(t + 0x89) || !r16b(t + 0x8a) || !r8(t + 0x8c) || !r8(t + 0x8d) || !r8(S + 0x1b)) return fail();
    if (m.u8(u32(S + 0x1b))) {
      let o = newObj(R, u32(S - 8), 0x20);
      if (o) o = u32(at(R, u32(S - 4), 0x007bb270, o));
      m.w32(u32(t + 0x90), o);
      if (!(vat(R, u32(S - 8), notNull(o, '007bba00'), 8, FS) & 0xff)) return fail();
    }
    if (!r16(t + 0x94) || !r16(t + 0x94)) return fail();
    for (const q of [0x96, 0x98, 0x99, 0xb4, 0xd0]) if (!r8(t + q)) return fail();
    if (!r16(t + 0xd2) || !r8(S + 0x1b)) return fail();
    if (m.u8(u32(S + 0x1b))) {
      const o = newObj(R, u32(S - 8), 0x10);
      if (o) { m.w32(o, 0x00ae4b14); m.w32(u32(o + 8), 0); m.w32(u32(o + 4), 0); m.w8(u32(o + 0xc), 1); }
      m.w32(u32(t + 0x9c), o);
      if (!(vat(R, u32(S - 8), notNull(o, '007bba00'), 8, FS) & 0xff)) return fail();
    }
    if (!(at(R, u32(S - 0xc), 0x0073bbe0, DB, u32(t + 0xb0), FS) & 0xff)) return fail();
    if (ver() >= 2) {
      vat(R, u32(S - 0xc), u32(t + 0xec), 0x18, 1, 1);
      if (!r16(S + 0x28)) return fail();
      for (let k = 0; i16(k) < i16(m.u16(u32(S + 0x28))); k = (k + 1) & 0xffff) {
        const o = newObj(R, u32(S - 8), 8);
        if (!o) return fail();
        m.w32(o, 0); m.w8(u32(o + 4), 0); m.w8(u32(o + 5), 0);
        if (!(at(R, u32(S - 8), 0x007b48a0, o, FS) & 0xff)) return fail();
        vat(R, u32(S - 8), u32(t + 0xec), 4, o);
      }
    }
    if (ver() >= 0x13 && !r8(t + 0xd5)) return fail();
    if (ver() >= 0xd && !(vat(R, u32(S - 8), u32(t + 0xe4), 0x10, FS) & 0xff)) return fail();
    if (ver() >= 0x15 && (!r8(t + 0x69) || !r8(t + 0x68))) return fail();
    r8(S + 0x1b);
    if (m.u8(u32(S + 0x1b))) {
      m.w32(0x00d24b30, ver() < 2 ? 1 : ver() < 0xe ? 2 : 3);
      let o = newObj(R, u32(S - 8), 0x644);
      m.w32(u32(S + 0x14), o);
      if (o) o = u32(at(R, u32(S - 8), 0x007c5190, o, t));
      m.w32(u32(t + 0x84), o);
      const r = vat(R, u32(S - 8), notNull(o, '007bba00'), 8, FS) & 0xff;
      m.w32(0x00d24b30, 3);
      if (!r) return fail();
    }
    if (!r8(S + 0x13)) return fail();
    const KINDS = [[0x30, 0x007b8c40], [0x54, 0x0046de10], [0x34, 0x0081dd20], [0x3c, 0x008b4d10], [0x60, 0x008b4a10], [0x40, 0x008b4540]];
    for (let k = 0; i16(k) < i8(m.u8(u32(S + 0x13))); k = (k + 1) & 0xffff) {
      if (!r8(S + 0x1f)) return fail();
      const kind = i8(m.u8(u32(S + 0x1f)));
      let o = 0;
      if (kind === 7) o = 0;
      else if (kind >= 0 && kind <= 5) {
        o = newObj(R, u32(S - 8), KINDS[kind][0]);
        m.w32(u32(S + 0x14), o);
        if (o) o = u32(at(R, u32(S - 4), KINDS[kind][1], o));
        if (o) {
          m.w32(u32(o + 0x18), t);
          if (!(vat(R, u32(S - 8), o, 0x58, FS) & 0xff)) return fail();
        }
      } else {
        at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00c21a18, 0);
        at(R, u32(S - 4), FS_CLOSE, FS);
        return fail();
      }
      vat(R, u32(S - 8), u32(t + 0x70), 4, o);
    }
    if (!r16(S + 0x2c)) return fail();
    for (let k = 0; i16(k) < i16(m.u16(u32(S + 0x2c))); k = (k + 1) & 0xffff) {
      let o = newObj(R, u32(S - 8), 0x74);
      m.w32(u32(S + 0x14), o);
      if (o) o = u32(at(R, u32(S - 4), 0x005ea110, o));
      if (!(vat(R, u32(S - 8), notNull(o, '007bba00'), 8, FS) & 0xff)) return fail();
      at(R, u32(S - 0xc), 0x007b04b0, u32(t + 0xa0), o, 0);
    }
    for (const second of [false, true]) {
      const N = u32(S + (second ? 0x20 : 0x24));
      if (!r16(N)) return fail();
      for (let k = 0; i16(k) < i16(m.u16(N)); k = (k + 1) & 0xffff) {
        if (!(at(R, u32(S - 0xc), 0x0073bf10, DB, u32(S + 0x30), FS) & 0xff)) continue;
        if (second) at(R, u32(S - 8), 0x007b9d40, t, m.u32(u32(S + 0x30)));
        else vat(R, u32(S - 8), u32(t + 0xb8), 4, m.u32(u32(S + 0x30)));
      }
    }
    if (!(vat(R, u32(S - 8), t, 0x98, FS) & 0xff)) return fail();
    if (!(vat(R, u32(S - 8), t, 0x130, FS) & 0xff)) return fail();
    vat(R, u32(S - 4), t, 0x7c);
    at(R, u32(S - 4), FS_CLOSE, FS);
    m.w8(0x00d247f4, 0x15);
    at(R, u32(S - 4), FS_DTOR, FS);
    return 1;
  }, { keepDead: true });

  // -- text helpers of the grammar pass 009e19e0 (W1-J3c) --------------------------
  // 0097a3f0 (STRING; other STRING): wcscoll (import 00ab5140; the oracle's
  // stand-in, "C" locale) of the two texts cut to the shorter length (the
  // original writes terminators there and puts the units back); equal and
  // this shorter gives -1. The other's unit at the cut is left in the low
  // half of the argument's slot; the lengths in the frame.
  def(0x0097a3f0, 1, 'u32', (R, t, o) => {
    const m = R.m, E = R.sp;
    const na = m.u32(u32(t + 4)), nb = m.u32(u32(m.u32(u32(E + 4)) + 4));
    const la = m.u16(u32(na + 4)), lb = m.u16(u32(nb + 4));
    m.w32(u32(E - 4), la); m.w32(u32(E - 8), lb);
    const k = la < lb ? la : lb;
    const a = m.u32(u32(na + 8)), b = m.u32(u32(nb + 8));
    m.w16(u32(E + 4), m.u16(u32(b + 2 * k)));
    let r = 0;
    for (let q = 0; ; q++) {
      const x = q === k ? 0 : m.u16(u32(a + 2 * q)), y = q === k ? 0 : m.u16(u32(b + 2 * q));
      if (x !== y) { r = x < y ? -1 : 1; break; }
      if (y === 0) break;
    }
    if (r === 0 && (la | 0) < (lb | 0)) r = -1;
    return u32(r);
  });
  // 0097aeb0 (index i, a STRING by value, out1, out2): both outs emptied
  // (0097ab00 with 00eedc3c). With the pair table at 00eecfe0 (rows of
  // [00eecfdc] entries of 0x24 bytes, 00eecfd8 rows) and 0 <= i < rows and
  // the text not empty: the first entry of row i whose STRING at +4 equals
  // the text (wcscoll) gives out1 (+0xc) and out2 (+0x18); the by-value
  // STRING destroyed (0097acb0). Without the table or i out of range: its
  // scratch buffer freed and its node released in place.
  def(0x0097aeb0, 6, null, (R, _c, i, _vt, nd, buf, o1, o2) => {
    const m = R.m, E = R.sp;
    at(R, u32(E - 0x24), 0x0097ab00, u32(o2), 0x00eedc3c);
    at(R, u32(E - 0x24), 0x0097ab00, u32(o1), u32(o2));
    const tab = m.u32(0x00eecfe0);
    i |= 0;
    if (!tab || i < 0 || i >= (m.u32(0x00eecfd8) | 0)) {
      const p = m.u32(u32(E + 0x10));
      if (p) { m.w32(u32(E - 0x20), p); R.free(p); }
      dropNode(R, u32(E - 0x24), m.u32(u32(E + 0xc)));
      return;
    }
    const node = m.u32(u32(E + 0xc));
    if (m.u16(u32(node + 4)) !== 0) {
      const n = m.u32(0x00eecfdc) | 0;
      const base = n * i;
      for (let j = 0; j < (m.u32(0x00eecfdc) | 0); j++) {
        const row = u32(m.u32(0x00eecfe0) + (base + j) * 0x24);
        if (CRT.wcscoll(m, m.u32(u32(m.u32(u32(row + 4)) + 8)), m.u32(u32(node + 8))) !== 0) continue;
        at(R, u32(E - 0x24), 0x0097ab00, u32(o1), u32(m.u32(0x00eecfe0) + (base + j) * 0x24 + 0xc));
        at(R, u32(E - 0x24), 0x0097ab00, u32(o2), u32(m.u32(0x00eecfe0) + (base + j) * 0x24 + 0x18));
        break;
      }
    }
    at(R, u32(E - 0x20), 0x0097acb0, u32(E + 8));
  });

  // -- the template engine 00978b90 and its grammar pass (W1-J3d) ---------------------
  // A STRING is 0xc bytes: vftable +0, text node +4, scratch +8; a node
  // has the u16 length at +4 and the units at +8.
  const EMPTY = 0x00eedc3c;               // the shared empty STRING
  const S_SET = 0x0097ab00, S_DTOR = 0x0097acb0, S_COPY = 0x0097ac50, S_NEW = 0x0097ac30;
  const S_FROM_C = 0x0097cd70, S_SET_C = 0x0097cef0, S_EQ = 0x0097a7e0, S_SUB = 0x0097cb50;
  const S_ADD = 0x0097bb70, S_ADD_UNIT = 0x0097bb50;
  // the "C" locale stand-ins of the imports isupper (00ab50f0) and isdigit
  // (00ab5148), as gamevm.py has them
  const isupper = c => (u32(c) >= 0x41 && u32(c) <= 0x5a ? 1 : 0);
  const isdigit = c => (u32(c) >= 0x30 && u32(c) <= 0x39 ? 4 : 0);
  // the unit at index i of a node, 0 past its length (an unsigned i above
  // the length; i == length reads the terminator); the loaded dword keeps
  // the upper half of the units pointer, as the original's 16-bit load does
  function unitAt(m, node, i) {
    if (u32(i) > m.u16(u32(node + 4))) return 0;
    const d = m.u32(u32(node + 8));
    return u32((d & 0xffff0000) | m.u16(u32(d + 2 * i)));
  }
  // the byte-wise strcmp the compiler inlines (two bytes per round; 0 when
  // equal)
  function strcmp8(m, a, b) {
    for (let k = 0; ; k++) {
      const x = m.u8(u32(a + k)), y = m.u8(u32(b + k));
      if (x !== y) return x < y ? -1 : 1;
      if (!x) return 0;
    }
  }
  // the vowels of the article rule's byte tables (009df854 / 009df894)
  const vowel = c => [0x41, 0x45, 0x49, 0x4f, 0x55, 0x61, 0x65, 0x69, 0x6f, 0x75].includes(c & 0xffff);

  // 009df3a0 (cdecl; word STRING, next word STRING, suffix STRING): the
  // grammar rules of language 0 (00eecca8). With S = esp after the
  // prologue (E - 0x48), a temporary at S+0x18. The word against four
  // keywords (texts at 00c529e8, 00c529dc, 00c529d0, 00c529cc; 0097a7e0):
  //  - the first two pick an article from the next word: its first unit a
  //    vowel, or one of F, H, L (the second: F, H) or one of the units
  //    0050b1d0 gives (M, N, R, S, X; L too for the second) followed by a
  //    '.' or an upper-case unit (isupper import 00ab50f0, unit 1 or 0 for
  //    an empty word) -> the texts at 00c529e4 / 00c529d8, else 00c529e0 /
  //    00c529d4 (0097cef0 on the word);
  //  - the other two ask 0097d1d0(next word, the text at 00c120fc, 1): 0
  //    gives 00c120fc / 00c529c4, else the word is emptied;
  //  - none: the word is emptied (0097ab00 with the empty STRING).
  // Then the suffix against two keywords (00c529b8, temporary at S+0x30;
  // 00c529c0 at S+0x24; flags at S+0x14, the match byte at S+0x13): a
  // match gives it 00c47f54 when the next word ends in S or s, else
  // 00c529bc; no match empties it.
  def(0x009df3a0, 3, null, (R, _c, A, B, C) => {
    const m = R.m, E = R.sp, S = u32(E - 0x48);
    A = u32(A); B = u32(B); C = u32(C);
    const T = u32(S + 0x18);
    const kw = (s, txt) => {
      at(R, u32(S - 8), S_FROM_C, s, txt);
      const r = at(R, u32(S - 8), S_EQ, A, s) & 0xff;
      at(R, u32(S - 4), S_DTOR, s);
      return r;
    };
    m.w32(u32(S + 0x14), 0);
    const article = (second, an, a) => {
      const node = m.u32(u32(B + 4));
      const c = m.u16(m.u32(u32(node + 8)));
      let yes = false;
      if (c - 0x41 >>> 0 <= 0x34 && vowel(c)) yes = true;
      else {
        const first = m.u16(m.u32(u32(node + 8)));
        let hit = first === 0x46 || first === 0x48 || (!second && first === 0x4c);
        for (const u of second ? [0x4c, 0x4d, 0x4e, 0x52, 0x53, 0x58] : [0x4d, 0x4e, 0x52, 0x53, 0x58]) {
          if (hit) break;
          hit = (at(R, u32(S - 8), 0x0050b1d0, u32(B + 4), 0) & 0xffff) === u;
        }
        if (hit) {
          if (m.u16(u32(node + 4)) >= 1 && m.u16(u32(m.u32(u32(node + 8)) + 2)) === 0x2e) yes = true;
          else yes = isupper(m.u16(u32(node + 4)) >= 1 ? m.u16(u32(m.u32(u32(node + 8)) + 2)) : 0) !== 0;
        }
      }
      at(R, u32(S - 8), S_SET_C, A, yes ? an : a);
    };
    const ask = txt => {
      at(R, u32(S - 8), S_FROM_C, T, 0x00c120fc);
      const r = at(R, u32(S - 0xc), 0x0097d1d0, B, T, 1) & 0xff;
      at(R, u32(S - 4), S_DTOR, T);
      if (r === 0) at(R, u32(S - 8), S_SET_C, A, txt);
      else at(R, u32(S - 8), S_SET, A, EMPTY);
    };
    if (kw(T, 0x00c529e8)) article(false, 0x00c529e4, 0x00c529e0);
    else if (kw(T, 0x00c529dc)) article(true, 0x00c529d8, 0x00c529d4);
    else if (kw(T, 0x00c529d0)) ask(0x00c120fc);
    else if (kw(T, 0x00c529cc)) ask(0x00c529c4);
    else at(R, u32(S - 8), S_SET, A, EMPTY);
    at(R, u32(S - 8), S_FROM_C, u32(S + 0x30), 0x00c529b8);
    let fl = 1;
    m.w32(u32(S + 0x14), fl);
    let hit = at(R, u32(S - 8), S_EQ, C, u32(S + 0x30)) & 0xff;
    if (!hit) {
      at(R, u32(S - 8), S_FROM_C, u32(S + 0x24), 0x00c529c0);
      fl = 3;
      m.w32(u32(S + 0x14), fl);
      hit = at(R, u32(S - 8), S_EQ, C, u32(S + 0x24)) & 0xff;
    }
    m.w8(u32(S + 0x13), hit ? 1 : 0);
    if (fl & 2) { fl &= ~2; m.w32(u32(S + 0x14), fl); at(R, u32(S - 4), S_DTOR, u32(S + 0x24)); }
    if (fl & 1) at(R, u32(S - 4), S_DTOR, u32(S + 0x30));
    if (!m.u8(u32(S + 0x13))) { at(R, u32(S - 8), S_SET, C, EMPTY); return; }
    const node = m.u32(u32(B + 4));
    const c = unitAt(m, node, u32(m.u16(u32(node + 4)) - 1)) & 0xffff;
    at(R, u32(S - 8), S_SET_C, C, c === 0x53 || c === 0x73 ? 0x00c47f54 : 0x00c529bc);
  });

  // 009e19e0 (thiscall on the template's text; out STRING, three STRINGs
  // by value: word A, next word B, suffix C, then an i16 n): the grammar
  // pass. With S = esp after the prologue (E - 0x58): A at S+0x60, B at
  // S+0x6c, C at S+0x78, n at S+0x84; locals STRINGs at S+0x28, S+0x1c,
  // S+0x34, a temporary at S+0x40, flags at S+0x14, two bytes at S+0x12 /
  // S+0x13. The static STRING at 00f91930 is made on first use (guard
  // 00f9193c bit 0; atexit). A equal (0097a3f0) to the text at 00c52d74:
  // A cut to its units from 6 on, byte S+0x12 = 1; the same with 00c52d6c
  // and S+0x13. Two look-ups in the pair table (0097aeb0 with the low half
  // of n): A -> S+0x28, S+0x34; C -> S+0x34, S+0x1c (the second one's
  // copy leaves its address in n's own slot). A equal to 00c52d64 or byte
  // S+0x12 set: 0097c030(B, 0); else A equal to 00c52d5c or byte S+0x13
  // set: 0097bf70(B, -1); either way, when the matching byte is 0, A is
  // emptied. Then the language's rules (byte 00eecca8, 0..10: 009df3a0,
  // 009df320 twice, none twice, 009df8d0, 009e05d0, 009df0b0, 009e0e50,
  // 009e1570, 009e08f0). The static takes S+0x28 (the empty STRING when it
  // equals the text at 00c52d54) or A when S+0x28 is empty, and gets B
  // appended, then S+0x1c (the same test) or C. Language 4 also inserts
  // marks (0097c380 for the texts at 00c52d4c, 00c52d44, 00c52d3c,
  // 00c52d34; 0097bd00, 0097bc80). out is copied from the static.
  // Returns out.
  // Frame: SEH (handler 00a9201b, state 0 at the end), then ebx, ebp, esi,
  // edi saved at E-0x4c .. E-0x58 (where the caller's are known).
  def(0x009e19e0, 11, 'u32', (R, t, out) => inFrame(R, 0x00a9201b, 0, () => {
    const E = R.sp;
    ['ebx', 'ebp', 'esi', 'edi'].forEach((r, k) => saveReg(R, u32(E - 0x4c - 4 * k), r));
    return withRegs(R, NO_REGS, () => grammarPass(R, t, out));
  }));
  function grammarPass(R, t, out) {
    const m = R.m, E = R.sp, S = u32(E - 0x58);
    t = u32(t); out = u32(out);
    const A = u32(S + 0x60), B = u32(S + 0x6c), C = u32(S + 0x78), TMP = u32(S + 0x40), ST = 0x00f91930;
    m.w32(u32(S + 0x14), 0);
    if (!(m.u8(0x00f9193c) & 1)) {
      m.w32(0x00f9193c, m.u32(0x00f9193c) | 1);
      at(R, u32(S - 4), S_NEW, ST);
      // 00a40140 atexit (as game-util.js: the stand-ins keep nothing)
      m.u32(0x00f94ea8);
    }
    at(R, u32(S - 4), S_NEW, u32(S + 0x28));
    at(R, u32(S - 4), S_NEW, u32(S + 0x1c));
    at(R, u32(S - 4), S_NEW, u32(S + 0x34));
    m.w8(u32(S + 0x12), 0); m.w8(u32(S + 0x13), 0);
    for (const [txt, flag] of [[0x00c52d74, 0x12], [0x00c52d6c, 0x13]]) {
      at(R, u32(S - 8), S_FROM_C, TMP, txt);
      const same = at(R, u32(S - 8), 0x0097a3f0, A, TMP) === 0;
      at(R, u32(S - 4), S_DTOR, TMP);
      if (!same) continue;
      const len = m.u16(u32(m.u32(u32(S + 0x64)) + 4));
      m.w8(u32(S + flag), 1);
      const r = at(R, u32(S - 0x10), S_SUB, A, TMP, 6, len);
      at(R, u32(S - 8), S_SET, A, r);
      at(R, u32(S - 4), S_DTOR, TMP);
    }
    // the two look-ups, the STRING copied into the argument slots
    const n = m.u32(u32(S + 0x84));
    const i = n & 0xffff;
    const lookUp = (src, o1, o2) => {
      const V = u32(S - 0x14);
      at(R, u32(S - 0x1c), S_COPY, V, src);
      at(R, u32(S - 0x1c), 0x0097aeb0, t, i, m.u32(V), m.u32(u32(V + 4)), m.u32(u32(V + 8)), o1, o2);
    };
    m.w32(u32(S + 0x18), u32(S - 0x14));
    lookUp(A, u32(S + 0x28), u32(S + 0x34));
    m.w32(u32(S + 0x84), u32(S - 0x14));
    lookUp(C, u32(S + 0x34), u32(S + 0x1c));
    const test = (txt, fl, flag) => {
      at(R, u32(S - 8), S_FROM_C, TMP, txt);
      m.w32(u32(S + 0x14), fl);
      const r = (at(R, u32(S - 8), S_EQ, A, TMP) & 0xff) !== 0 || m.u8(u32(S + flag)) !== 0;
      m.w32(u32(S + 0x14), 0);
      at(R, u32(S - 4), S_DTOR, TMP);
      return r;
    };
    let al = -1;
    if (test(0x00c52d64, 1, 0x12)) { at(R, u32(S - 8), 0x0097c030, B, 0); al = m.u8(u32(S + 0x12)); }
    else if (test(0x00c52d5c, 2, 0x13)) { at(R, u32(S - 8), 0x0097bf70, B, 0xffffffff); al = m.u8(u32(S + 0x13)); }
    if (al === 0) at(R, u32(S - 8), S_SET, A, EMPTY);
    // the language's rules (the ones other than 009df3a0 take register
    // arguments too: not ported, they stop here)
    switch (m.u8(0x00eecca8)) {
      case 0: at(R, u32(S - 0x10), 0x009df3a0, null, A, B, C); break;
      case 1: case 8: at(R, u32(S - 4), 0x009df320, A); break;
      case 4: at(R, u32(S - 0x10), 0x009df8d0, B, A, C, n); break;
      case 5: at(R, u32(S - 8), 0x009e05d0, B, C); break;
      case 6: at(R, u32(S - 8), 0x009df0b0, A, B); break;
      case 7: at(R, u32(S - 0xc), 0x009e0e50, A, C, n); break;
      case 9: at(R, u32(S - 8), 0x009e1570, A, C); break;
      case 10: at(R, u32(S - 8), 0x009e08f0, A, B); break;
      default: break;
    }
    // the static: S+0x28 (or A), B, S+0x1c (or C)
    let fl = m.u32(u32(S + 0x14));
    const pick = (s, bit) => {
      at(R, u32(S - 8), S_FROM_C, TMP, 0x00c52d54);
      fl |= bit;
      m.w32(u32(S + 0x14), fl);
      return (at(R, u32(S - 8), S_EQ, s, TMP) & 0xff) ? EMPTY : s;
    };
    const dropTmp = bit => { if (fl & bit) { fl &= ~bit; m.w32(u32(S + 0x14), fl); at(R, u32(S - 4), S_DTOR, TMP); } };
    const first = m.u16(u32(m.u32(u32(S + 0x2c)) + 4)) ? pick(u32(S + 0x28), 4) : A;
    at(R, u32(S - 8), S_SET, ST, first);
    dropTmp(4);
    at(R, u32(S - 8), S_ADD, ST, u32(B + 4));
    const last = m.u16(u32(m.u32(u32(S + 0x20)) + 4)) ? pick(u32(S + 0x1c), 8) : C;
    at(R, u32(S - 8), S_ADD, ST, u32(last + 4));
    dropTmp(8);
    if (m.u8(0x00eecca8) === 4) {
      // found among the first two: three marks; the last two: an extra
      // mark first and two; none: nothing
      let r = -1, j = 0;
      for (const txt of [0x00c52d4c, 0x00c52d44, 0x00c52d3c, 0x00c52d34]) {
        at(R, u32(S - 8), S_FROM_C, TMP, txt);
        r = at(R, u32(S - 0x10), 0x0097c380, ST, TMP, 0, 1) | 0;
        at(R, u32(S - 4), S_DTOR, TMP);
        if (r !== -1) break;
        j++;
      }
      const k = j < 2 ? 3 : 2;
      if (r !== -1) {
        if (k === 2) at(R, u32(S - 0xc), 0x0097bd00, u32(ST + 4), u32(r), 0x61);
        at(R, u32(S - 0xc), 0x0097bd00, u32(ST + 4), u32(r + 1), 0x75);
        for (let j = 0; j < k; j++) at(R, u32(S - 8), 0x0097bc80, ST, u32(r + 2));
      }
    }
    // esi = out; ebx = the flags, ebp = n and edi = 0 but for the languages
    // whose rules take edi or change them after
    const lang = m.u8(0x00eecca8);
    withRegs(R, { esi: out, ebp: n, ebx: lang === 4 ? null : fl, edi: lang === 4 || lang === 7 || lang === 9 ? null : 0 },
      () => at(R, u32(S - 8), S_COPY, out, ST));
    m.w32(u32(S + 0x14), m.u32(u32(S + 0x14)) | 0x10);
    for (const s of [S + 0x34, S + 0x1c, S + 0x28, A, B, C]) at(R, u32(S - 4), S_DTOR, u32(s));
    return out;
  }

  // 00978b90 (text; value, i8 kind, wide key, extra): the template engine.
  // The text is scanned unit by unit; a field is '<' or '[' followed by
  // '%', the key and a non-digit (isdigit import 00ab5148); it ends at a
  // space or the matching '>' / ']' (00977f10), a space starting a
  // narrow type name (up to " >" or " ]", 00977180, copied by 0097a610
  // into S+0x80). The value is rendered by kind into S+0x14: 1, by the
  // type name (texts at 00d44314, 00d44318, 00d44320, 00d44328, 00d44330:
  // 00977a60, 00977b20 with 1 / 0, 00979720, a printf format built by
  // 00978940 / 00978450 for 0097cf80) or, with no type name matching, the
  // number (0097d840); 2, a double (with a type name: a format through
  // 00978940 / 00978b60 / 00978450 for 0097cf80; else 0097cc80); 3, a
  // STRING (0097ab00); 4, a C string (0097cef0); 5, an object whose vf +0
  // renders it (its i8 result goes to the word S+0x3c); other kinds, the
  // text at 00c45bbc (0097cbb0). A '{..}' right before the field names the
  // word before it (S+0x68), one right after it the suffix (S+0x50,
  // 00977ed0); the grammar pass 009e19e0 (word, the rendered value,
  // suffix, the word S+0x3c) gives S+0x5c, appended to the output S+0x28,
  // wrapped in marks (0097bb30 with 1 / 2, and 00985910's text) when the
  // extra object's u16 +0xc (00985730) is not 0. A field whose key does
  // not match appends the units from the field's start up to it
  // (0097cb50); other units are appended one by one (0097bb50). The text
  // takes the output. With S = esp after the prologue (E - 0x1128).
  // SEH frame: handler 00a88266, state -1 at the end.
  def(0x00978b90, 4, null, (R, ...a) => inFrame(R, 0x00a88266, 0xffffffff, () => KEEP(template)(R, ...a)));
  const KEEP = f => (R, ...a) => { const old = R.regs; try { return f(R, ...a); } finally { R.regs = old; } };
  function template(R, t, v, kind, key, extra) {
    const m = R.m, E = R.sp, S = u32(E - 0x1128);
    t = u32(t); v = u32(v); key = u32(key); extra = u32(extra);
    const OUT = u32(S + 0x28), VAL = u32(S + 0x14), WORD = u32(S + 0x68), SUF = u32(S + 0x50), PIECE = u32(S + 0x5c);
    const RAW = 0x00ab53f8;
    const len16 = () => m.u16(u32(m.u32(u32(t + 4)) + 4));
    m.w32(u32(S + 0x10), t);
    m.w32(u32(S + 0x3c), 0);
    [['ebx', 0xc], ['ebp', 8], ['esi', 4], ['edi', 0]].forEach(([r, o]) => { const x = R.regs && R.regs[r]; if (x !== undefined && x !== null) m.w32(u32(S + o), x); });
    const g = R.regs = Object.assign({}, R.regs, { ebp: 0, edi: t });
    at(R, u32(S - 4), S_NEW, PIECE);
    at(R, u32(S - 4), S_NEW, VAL);
    m.w32(VAL, RAW);
    g.ebx = RAW;
    at(R, u32(S - 4), S_NEW, u32(S + 0x44));
    m.w32(u32(S + 0x44), RAW);
    at(R, u32(S - 4), S_NEW, WORD);
    at(R, u32(S - 4), S_NEW, SUF);
    const len = len16();
    g.esi = len; g.edi = u32(t + 4);
    m.w32(u32(S + 0x34), len);
    // wcslen (import 00ab5214, msvcr71's own code in the oracle)
    m.w32(u32(S - 4), key);
    const klen = R.wcslen(key);
    m.w32(u32(S + 0x38), klen);
    at(R, u32(S - 4), S_NEW, OUT);
    m.w32(OUT, RAW);
    at(R, u32(S - 4), S_NEW, u32(S + 0xc0));
    at(R, u32(S - 4), S_NEW, u32(S + 0xe4));
    const sub = (tmp, from, to) => at(R, u32(S - 0x10), S_SUB, t, tmp, u32(from), u32(to));
    for (let i = 0; (i | 0) < (m.u32(u32(S + 0x34)) | 0); i = u32(i + 1)) {
      g.ebp = i;
      at(R, u32(S - 8), S_SET, WORD, EMPTY);
      at(R, u32(S - 8), S_SET, SUF, EMPTY);
      const i0 = i;
      let node = m.u32(u32(t + 4));
      const c0 = unitAt(m, node, i);
      let c = c0 & 0xffff;
      g.ebx = i; g.esi = u32(c0);
      // kind of step: 'field' (a field may start here), 'unit' (append the
      // unit at i), 'miss' (append i0..i-1, then the unit at i)
      let step = 'field';
      if (c === 0x7b) {
        if (i !== 0 && ((unitAt(m, node, u32(i - 1)) & 0xffff) === 0x3e || (unitAt(m, node, u32(i - 1)) & 0xffff) === 0x5d)) step = 'unit';
        else {
          let end = m.u16(u32(node + 4));
          for (let k = i + 1; (k | 0) < (end | 0); k++) {
            if (m.u16(u32(m.u32(u32(node + 8)) + 2 * k)) === 0x7d) { end = k; break; }
          }
          g.esi = u32(end);
          if ((end | 0) >= (m.u32(u32(S + 0x34)) | 0)) step = 'unit';
          else {
            const r = sub(u32(S + 0xd8), i + 1, end - 1);
            at(R, u32(S - 8), S_SET, WORD, r);
            at(R, u32(S - 4), S_DTOR, u32(S + 0xd8));
            node = m.u32(u32(t + 4));
            i = u32(end + 1);
            const c1 = unitAt(m, node, i);
            c = c1 & 0xffff;
            g.ebp = i; g.esi = u32(c1);
          }
        }
      }
      let close = 0, at0 = 0;
      if (step === 'field') {
        if (c !== 0x3c && c !== 0x5b) step = 'unit';
        else if (u32(i + 1) > m.u16(u32(node + 4)) || m.u16(u32(m.u32(u32(node + 8)) + 2 * (i + 1))) !== 0x25) step = 'unit';
        else {
          const kl = m.u32(u32(S + 0x38)) | 0;
          const d = m.u32(u32(node + 8));
          for (let k = 0; k < kl; k++) {
            if (m.u16(u32(key + 2 * k)) !== m.u16(u32(d + 2 * (i + 2 + k)))) { step = 'miss'; break; }
          }
          at0 = u32(kl + i + 2);
          if (step === 'field' && isdigit(unitAt(m, node, at0) & 0xffff)) step = 'miss';
        }
      }
      if (step === 'field') {
        close = c === 0x3c ? 0x3e : 0x5d;
        const ebx = u32((i0 & 0xffff0000) | close);
        node = m.u32(u32(t + 4));
        const c3 = unitAt(m, node, at0) & 0xffff;
        let pos;
        if (c3 === 0x20 || c3 === close) {
          m.w8(u32(S + 0x80), 0);
          pos = at0;
        } else {
          m.w8(u32(S + 0x20), 0x20); m.w8(u32(S + 0x21), close); m.w8(u32(S + 0x22), 0);
          const e1 = u32(at0 + 1);
          pos = u32(at(R, u32(S - 0xc), 0x00977180, node, e1, u32(S + 0x20)));
          const n = u32(pos - e1);
          g.ebp = pos; g.esi = n; g.edi = t;
          at(R, u32(S - 0x10), 0x0097a610, t, e1, u32(S + 0x80), n);
          m.w8(u32(S + 0x80 + n), 0);
        }
        g.ebx = ebx;
        i = u32(at(R, u32(S - 0xc), 0x00977f10, u32(t + 4), pos, ebx));
        const T = u32(S + 0x80);
        switch (u32(i8(kind & 0xff) - 1)) {
          case 0:
            if (strcmp8(m, T, 0x00d44314) === 0) at(R, u32(S - 0xc), 0x00977a60, null, VAL, v);
            else if (strcmp8(m, T, 0x00d44318) === 0) at(R, u32(S - 0x10), 0x00977b20, null, VAL, v, 1);
            else if (strcmp8(m, T, 0x00d44320) === 0) at(R, u32(S - 0x10), 0x00977b20, null, VAL, v, 0);
            else if (strcmp8(m, T, 0x00d44328) === 0) at(R, u32(S - 0xc), 0x00979720, null, VAL, v);
            else if (strcmp8(m, T, 0x00d44330) === 0) {
              const F = u32(S + 0x40), B = u32(S + 0xfc);
              at(R, u32(S - 8), 0x00978940, F, 0x00c45bcc);
              at(R, u32(S - 8), 0x00978450, B, F);
              const p = m.u32(u32(B + 0x808)) || u32(B + 4);
              at(R, u32(S - 0x10), 0x0097cf80, null, VAL, u32(p + 1), v);
              if (m.u32(u32(B + 0x808))) at(R, u32(S - 8), 0x009740b0, null, m.u32(u32(B + 0x808)));
              at(R, u32(S - 4), 0x009786d0, F);
            } else at(R, u32(S - 8), 0x0097d840, VAL, v);
            break;
          case 1: {
            const lo = m.u32(v), hi = m.u32(u32(v + 4));
            if (m.u8(T)) {
              const F = u32(S + 0x24), B = u32(S + 0x90c);
              at(R, u32(S - 8), 0x00978940, F, 0x00c45bc8);
              at(R, u32(S - 8), 0x00978b60, F, T);
              at(R, u32(S - 8), 0x00978b60, F, 0x00c45bc4);
              at(R, u32(S - 8), 0x00978450, B, F);
              const p = m.u32(u32(B + 0x808)) || u32(B + 4);
              at(R, u32(S - 0x14), 0x0097cf80, null, VAL, u32(p + 1), lo, hi);
              if (m.u32(u32(B + 0x808))) at(R, u32(S - 8), 0x009740b0, null, m.u32(u32(B + 0x808)));
              at(R, u32(S - 4), 0x009786d0, F);
            } else at(R, u32(S - 0xc), 0x0097cc80, VAL, lo, hi);
            break;
          }
          case 2: at(R, u32(S - 8), S_SET, VAL, v); break;
          case 3: at(R, u32(S - 8), S_SET_C, VAL, v); break;
          case 4: {
            const r = vat(R, u32(S - 0xc), v, 0, VAL, T);
            m.w16(u32(S + 0x3c), i8(r & 0xff) & 0xffff);
            break;
          }
          default: at(R, u32(S - 8), 0x0097cbb0, VAL, 0x00c45bbc);
        }
        // a suffix name right after the field
        node = m.u32(u32(t + 4));
        const e1 = u32(i + 1);
        // ebx, esi at the grammar pass's call, known after a suffix look-up
        let rb = null, rs = null;
        if (e1 <= m.u16(u32(node + 4)) && m.u16(u32(m.u32(u32(node + 8)) + 2 * e1)) === 0x7b) {
          const b = u32(e1 + 1);
          const end = u32(at(R, u32(S - 0xc), 0x00977ed0, u32(t + 4), b, 0x7d));
          rb = b; rs = end;
          if ((end | 0) < (m.u32(u32(S + 0x34)) | 0)) {
            const r = sub(u32(S + 0xb4), b, end - 1);
            at(R, u32(S - 8), S_SET, SUF, r);
            at(R, u32(S - 4), S_DTOR, u32(S + 0xb4));
            i = end;
          }
        }
        // the grammar pass: the word S+0x3c, then the suffix, the value and
        // the word name copied into the argument slots
        m.w32(u32(S - 4), m.u32(u32(S + 0x3c)));
        const held = { ebx: rb, ebp: i, esi: rs, edi: u32(t + 4) };
        for (const [V, src, slot] of [[S - 0x10, SUF, S + 0x7c], [S - 0x1c, VAL, S + 0x74], [S - 0x28, WORD, S + 0x78]]) {
          m.w32(u32(slot), u32(V));
          withRegs(R, held, () => at(R, u32(V - 8), S_COPY, u32(V), src));
        }
        const w = k => m.u32(u32(S - 0x28 + 4 * k));
        const r = withRegs(R, held, () => at(R, u32(S - 0x30), 0x009e19e0, t, u32(S + 0xcc), w(0), w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9)));
        at(R, u32(S - 8), S_SET, PIECE, r);
        at(R, u32(S - 4), S_DTOR, u32(S + 0xcc));
        if (at(R, u32(S - 4), 0x00985730, extra) & 0xffff) {
          at(R, u32(S - 0xc), 0x00985910, extra, u32(S + 0x44), 0x4e554c4c);
          at(R, u32(S - 8), 0x0097bb30, OUT, 1);
          at(R, u32(S - 8), S_ADD, OUT, u32(S + 0x48));
          at(R, u32(S - 8), 0x0097bb30, OUT, 2);
          at(R, u32(S - 8), S_ADD, OUT, u32(PIECE + 4));
          at(R, u32(S - 8), 0x0097bb30, OUT, 1);
        } else at(R, u32(S - 8), S_ADD, OUT, u32(PIECE + 4));
        continue;
      }
      if (step === 'miss') {
        const r = u32(sub(u32(S + 0xf0), i0, i - 1));
        at(R, u32(S - 8), S_ADD, OUT, r ? u32(r + 4) : 0);
        at(R, u32(S - 4), S_DTOR, u32(S + 0xf0));
      }
      // the unit at i (the loaded dword keeps the node pointer's upper half)
      node = m.u32(u32(t + 4));
      const x = u32(i) > m.u16(u32(node + 4)) ? 0 : u32((node & 0xffff0000) | m.u16(u32(m.u32(u32(node + 8)) + 2 * i)));
      g.edi = u32(t + 4); g.ebp = i;
      at(R, u32(S - 8), S_ADD_UNIT, OUT, x);
    }
    at(R, u32(S - 8), S_SET, t, OUT);
    at(R, u32(S - 4), S_DTOR, u32(S + 0xe4));
    at(R, u32(S - 4), S_DTOR, u32(S + 0xc0));
    m.w32(OUT, RAW);
    at(R, u32(S - 4), S_DTOR, OUT);
    at(R, u32(S - 4), S_DTOR, SUF);
    at(R, u32(S - 4), S_DTOR, WORD);
    m.w32(u32(S + 0x44), RAW);
    at(R, u32(S - 4), S_DTOR, u32(S + 0x44));
    m.w32(VAL, RAW);
    at(R, u32(S - 4), S_DTOR, VAL);
    return u32(at(R, u32(S - 4), S_DTOR, PIECE));
  }

  // -- COMP_MANAGER::load (007d0dd0), the whole J3 step (W1-J3d) -----------------------
  // 007d0dd0 (folder): with S = esp after the prologue (E - 0x49c), a
  // FILE_STREAM at S+0x54, a reader at S+0xc (vftable 00c25a28, +4 this +
  // 0x604) and the member name at S+0x18. The member (text at 00c25bf0,
  // version 1) opened as the part loads open theirs (the FILE_TYPE's
  // address kept at S+0x14; the name's vftable set back to FILE_TYPE's
  // after). Cannot: an error line (00c25e58), the reader's vftable set
  // back, the stream closed again, false. Else the header (vf +0x10 of the
  // object at +0x5f8), a u16 at +0x600 (009741e0) and the reader (vf +8)
  // read from it, the stream closed; 007d0b80 with the u16 at 00d54f9e;
  // then the part loads in order, each with the folder: RESERVES (+0x5e4),
  // FRIENDLY (+0x5f0), the fixtures (this), match stats (+0x5d4), player
  // stats (+0x5d8), COMP_HOSTS (+0x5dc), STADIUM (+0x5e0), SQUAD (+0x5e8),
  // NATIONAL_TEAMS (+0x5ec); the first that fails: false. Last DISCIPLINE
  // (+0x5f4) gives the result. The reader's vftable set back and the
  // stream destroyed on the way out.
  def(0x007d0dd0, 1, 'u8', (R, t, folder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x49c);
    t = u32(t); folder = u32(folder);
    const FS = u32(S + 0x54), NAME = u32(S + 0x18), H = u32(S + 0xc);
    at(R, u32(S - 4), FS_CTOR, FS);
    m.w32(H, 0x00c25a28);
    m.w32(u32(S + 0x10), u32(t + 0x604));
    m.w32(u32(S + 0x14), u32(S - 0x1c));
    const ok = openMember(R, S, FS, NAME, folder, 0x00c25bf0, TYPE_DAT, 1);
    m.w32(NAME, VT_FILE_TYPE0);
    if (!ok) {
      at(R, u32(S - 0x10), LOG_ERROR, 0, 1, 0x00c25e58, 0);
      m.w32(H, VT_FILE_TYPE0);
      closeAgain(R, u32(S - 4), FS);
      return 0;
    }
    vat(R, u32(S - 8), u32(t + 0x5f8), 0x10, FS);
    at(R, u32(S - 8), RD_U16B, FS, u32(t + 0x600));
    vat(R, u32(S - 8), H, 8, FS);
    at(R, u32(S - 4), FS_CLOSE, FS);
    at(R, u32(S - 8), 0x007d0b80, t, m.u16(0x00d54f9e));
    const PARTS = [[0x00820430, 0x5e4], [0x007f6490, 0x5f0], [0x007da1e0, -1], [0x007dfa40, 0x5d4], [0x007cd5a0, 0x5d8],
      [0x007f03a0, 0x5dc], [0x008b3f60, 0x5e0], [0x007db990, 0x5e8], [0x0080cd50, 0x5ec]];
    for (const [f, o] of PARTS) {
      if (at(R, u32(S - 8), f, o < 0 ? t : m.u32(u32(t + o)), folder) & 0xff) continue;
      m.w32(H, VT_FILE_TYPE0);
      at(R, u32(S - 4), FS_DTOR, FS);
      return 0;
    }
    const r = at(R, u32(S - 8), 0x007f9970, m.u32(u32(t + 0x5f4)), folder) & 0xff;
    m.w32(H, VT_FILE_TYPE0);
    at(R, u32(S - 4), FS_DTOR, FS);
    return r ? 1 : 0;
  }, { keepDead: true });

  // 007bb800 (+J2: ACTUAL_COMP vf7, flag): flag 0 -> 1; else whether the
  // i16 at +0x94 is not -3 (al)
  def(0x007bb800, 1, 'u8', (R, t, flag) => ((flag & 0xff) === 0 ? 1 : (i16(R.m.u16(u32(t + 0x94))) !== -3 ? 1 : 0)));

  const api = { PORTS: P, SPEC, openMember, closeAgain };
  if (node && module.exports) module.exports = api;
  else root.CMGameRulesComps = api;
})(this);
