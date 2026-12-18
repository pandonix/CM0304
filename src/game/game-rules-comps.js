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
  // msvcr71 sprintf (narrow) for the one format used here: literal bytes
  // and plain %d conversions (anything else is not modelled: it throws, as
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
      const d = b(u32(p + 1));
      if (d !== 0x64) throw new Error('sprintf: conversion %' + String.fromCharCode(d) + ' not modelled');
      for (const ch of String(args[k++] | 0)) out.push(ch.charCodeAt(0));
      p = u32(p + 1);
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

  // 007bb800 (+J2: ACTUAL_COMP vf7, flag): flag 0 -> 1; else whether the
  // i16 at +0x94 is not -3 (al)
  def(0x007bb800, 1, 'u8', (R, t, flag) => ((flag & 0xff) === 0 ? 1 : (i16(R.m.u16(u32(t + 0x94))) !== -3 ? 1 : 0)));

  const api = { PORTS: P, SPEC, openMember, closeAgain };
  if (node && module.exports) module.exports = api;
  else root.CMGameRulesComps = api;
})(this);
