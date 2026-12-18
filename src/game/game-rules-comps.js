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
  const { at, vat } = B;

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
  // and plain %d / %ld conversions (anything else is not modelled: it throws, as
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
      if (d !== 0x64) throw new Error('sprintf: conversion %' + String.fromCharCode(d) + ' not modelled');
      for (const ch of String(args[k++] | 0)) out.push(ch.charCodeAt(0));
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
  def(0x008c2750, 0, null, (R, t) => {
    const E = R.sp;
    t = u32(t);
    R.m.w32(t, 0x00c425d8);
    at(R, u32(E - 0x28), 0x00a3ffce, null, u32(t + 0xc8), 0x40, 0x17, 0x0081afc0);
    R.m.w32(t, VT_FILE_TYPE0);
  });
  // 008c3660 (MATCH_STATS destructor): vftable 00c42614, the two team
  // stats (+0x5a0, 0x688 each, 008c2750) and the 50 incidents (+0xec, 0x18
  // each, 0081afc0) destroyed (00a3ffce), then the base vftables: +4 =
  // 00ae4b00, +0x34 and +0x28 = 00ab53bc, +0 = 00ab534c.
  def(0x008c3660, 0, null, (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14);
    t = u32(t);
    m.w32(t, 0x00c42614);
    at(R, u32(S - 0x14), 0x00a3ffce, null, u32(t + 0x5a0), 0x688, 2, 0x008c2750);
    at(R, u32(S - 0x14), 0x00a3ffce, null, u32(t + 0xec), 0x18, 0x32, 0x0081afc0);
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
      if ((at(R, u32(E - 0x28), 0x007f3cd0, o, m.u32(u32(E + 4))) & 0xff) === 0) return 0;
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
      if (!(vat(R, u32(S - 8), o, 0xf8, m.u32(u32(E + 4))) & 0xff)) return failClose();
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

  // 007bb800 (+J2: ACTUAL_COMP vf7, flag): flag 0 -> 1; else whether the
  // i16 at +0x94 is not -3 (al)
  def(0x007bb800, 1, 'u8', (R, t, flag) => ((flag & 0xff) === 0 ? 1 : (i16(R.m.u16(u32(t + 0x94))) !== -3 ? 1 : 0)));

  const api = { PORTS: P, SPEC, openMember, closeAgain };
  if (node && module.exports) module.exports = api;
  else root.CMGameRulesComps = api;
})(this);
