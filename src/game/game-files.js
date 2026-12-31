// W1-D: folders, file names and file types, and the file-system wrappers
// under them, ported from cm0304.exe 4.1.5 and compared with it call by
// call (tools/game-oracle/w1d_trace.py, src/test/game-w1d.test.js).
//
// Layouts (from the code):
//   FOLDER     +0 vftable, +4 path (1000-byte UTF-16 buffer, malloc'd),
//              +8 u8; 0xc bytes, passed by value in places
//   FILE_NAME  +0 vftable, +4 name, 0x1b UTF-16 units (lower case is not
//              forced); 0x3c bytes
//   FILE_TYPE  +0 vftable, +4 type, up to 4 lower-case units and a 0;
//              0x10 bytes, passed by value to the open functions
//   the narrow path (009890e0): +0 length, +4 length byte then the bytes
//              (0x801 inline), +0x808 heap buffer when longer, +0x80c its
//              capacity; 0x810 bytes, on the stack
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';

  const VT_FOLDER = 0x00c46344, VT_BASE_FOLDER = 0x00c46478, VT_FILE_NAME = 0x00add63c;
  const VT_DATA_STREAM_CLIENT = 0x00ab534c;
  const PATH_BUF = 0x00eee098;              // the path builder's static result (UTF-16)
  const PATH_FMT = 0x00c46390;              // its swprintf format
  const NARROW_EMPTY = 0x00ab6849, WIDE_BACKSLASH = 0x00c45c80, WIDE_EMPTY = 0x00c45514;
  const WIDE_SEP = 0x00c4633c;
  const TYPE_ANY = [0x00aced9c, 0x00c463b4, 0x00c463ac];   // types that add no extension
  const S_IFDIR = 0x4000;

  const u32 = v => v >>> 0;
  const s16 = v => (v << 16) >> 16;

  // 00981880: BASE_FOLDER constructor
  function baseFolder(R, f) {
    R.m.w32(f, VT_BASE_FOLDER); R.m.w32(f + 4, 0); R.m.w8(f + 8, 0);
    return f;
  }
  // 0081afc0: back to the DATA_STREAM_CLIENT vftable (base destructor)
  function streamClient(R, o) { R.m.w32(o, VT_DATA_STREAM_CLIENT); }

  // 00980170: FOLDER copy constructor (a fresh 1000-byte path buffer)
  function folderCopy(R, f, src) {
    const m = R.m;
    baseFolder(R, f);
    m.w32(f, VT_FOLDER);
    let p = R.newMem(1000);
    if (p) for (let i = 0; i < 1000; i += 4) m.w32(p + i, 0);
    m.w32(f + 4, p);
    m.w8(f + 8, 0);
    if (p && m.u32(src + 4)) R.wcscpy(p, m.u32(src + 4));
    return f;
  }
  // 0097f700: FOLDER destructor
  function folderFree(R, f) {
    const m = R.m;
    m.w32(f, VT_FOLDER);
    const p = m.u32(f + 4);
    if (p) R.free(p);
    m.w32(f + 4, 0);
    streamClient(R, f);
  }

  // 00986630: _stat of a UTF-16 path (its low bytes)
  function narrowed(R, w, fn) {
    const m = R.m;
    const p = R.newMem(R.wcslen(w) + 1);
    if (!p) return -1;
    let i = 0;
    for (; i < R.wcslen(w); i++) m.w8(p + i, m.u8(u32(w + 2 * i)));
    m.w8(p + i, 0);
    const r = fn(p) | 0;
    R.free(p);
    return r;
  }
  function statW(R, w, buf) { return narrowed(R, w, p => R.stat(p, buf)); }
  // 009865c0: _mkdir of a UTF-16 path
  function mkdirW(R, w) { return narrowed(R, w, p => R.mkdir(p)); }

  // 0097f5d0: is the path a folder (an empty path counts as one)
  function isFolder(R, w) {
    if (R.m.u16(w) === 0) return 1;
    const sp = R.sp;
    const st = R.alloca(0x24);
    const r = statW(R, w, st);
    const ok = r !== -1 && (R.m.u16(st + 6) & S_IFDIR);
    R.sp = sp;
    return ok ? 1 : 0;
  }

  // 0097f610: cut the last component off a path (a trailing backslash
  // first); a cut within the first three units keeps the root's backslash
  function cutLast(R, w) {
    const m = R.m;
    let i = s16(R.wcslen(w) - 1);
    if (m.u16(u32(w + 2 * i)) === 0x5c) m.w16(u32(w + 2 * i), 0);
    i = s16(R.wcslen(w) - 1);
    while (i >= 0 && m.u16(u32(w + 2 * i)) !== 0x5c) i = s16(i - 1);
    if (i >= 3) { m.w16(u32(w + 2 * i), 0); return; }
    if (i >= 0) { m.w16(u32(w + 2 * i), 0x5c); m.w16(u32(w + 2 * i + 2), 0); return; }
    m.w16(w, 0);
  }

  // 0097f690: append a FILE_NAME to a path (with a backslash between);
  // false when the result would reach 500 units
  function appendName(R, w, name) {
    const n = s16(R.wcslen(w));
    const k = s16(R.wcslen(name + 4));
    if (k + n + 1 >= 0x1f4) return 0;
    if (n !== 0 && R.m.u16(u32(w + 2 * n - 2)) !== 0x5c) R.wcscat(w, WIDE_SEP);
    R.wcscat(w, name + 4);
    return 1;
  }

  // 0097f5b0: wcscpy into a path
  function setPath(R, w, src) { R.wcscpy(w, src); return w; }

  // 0097f8c0: FOLDER: go up one level, if the parent is a folder
  function folderUp(R, f) {
    const m = R.m;
    const w = m.u32(f + 4);
    if (w === 0 || m.u16(w) === 0) return 0;
    const sp = R.sp;
    const tmp = R.alloca(1000), st = R.alloca(0x24);
    m.copy(tmp, w, 1000);
    cutLast(R, tmp);
    let ok = true;
    if (m.u16(tmp) !== 0) ok = statW(R, tmp, st) !== -1 && !!(m.u16(st + 6) & S_IFDIR);
    if (ok) R.wcscpy(w, tmp);
    R.sp = sp;
    return ok ? 1 : 0;
  }

  // 0097f9e0: FOLDER: make the subfolder `name` (if missing) and, when
  // `enter`, make it the folder's path
  function folderSub(R, f, name, enter) {
    const m = R.m;
    const w = m.u32(f + 4);
    if (w === 0) return 0;
    const sp = R.sp;
    const tmp = R.alloca(1000), st = R.alloca(0x24);
    const done = r => { R.sp = sp; return r; };
    if (m.u16(w) !== 0) {
      if (statW(R, w, st) === -1 || !(m.u16(st + 6) & S_IFDIR)) return done(0);
    }
    m.copy(tmp, w, 1000);
    if (!appendName(R, tmp, name)) return done(0);
    mkdirW(R, tmp);
    if (!isFolder(R, tmp)) return done(0);
    if (enter & 0xff) setPath(R, w, tmp);
    return done(1);
  }

  // What the original leaves on the stack below an open (W2c): the pushes
  // of 0097fc00, 00981670, 009890e0, 009776f0 and 009777c0. An array on a
  // later frame that is read past what was put in it (00727600's list from
  // 0069de10) finds them. A register that isn't known is not written.
  const push = (R, a, v) => { if (v !== undefined && v !== null) R.m.w32(u32(a), u32(v)); };

  // 00981670: FILE_TYPE equals a C string, ignoring case. T: the entry esp
  // when its frame is to be laid, with the caller's registers g.
  function typeIs(R, t, s, T, g) {
    const m = R.m;
    if (T) { push(R, T - 4, g.ebx); push(R, T - 8, g.ebp); push(R, T - 0xc, g.esi); push(R, T - 0x10, g.edi); }
    let a = u32(t + 4);
    let c = m.u16(a);
    if (c !== 0) {
      for (;;) {
        const b = m.u8(s);
        if (b === 0) break;
        const x = R.towlower(c);
        if (T) m.w32(u32(T + 4), x & 0xffff);                 // the argument's place holds it
        const y = R.tolower((b << 24) >> 24);
        a = u32(a + 2); s = u32(s + 1);
        if (u32(y) !== x) return 0;
        c = m.u16(a);
        if (c === 0) break;
      }
    }
    const x = R.towlower(m.u16(a));
    const y = R.tolower((m.u8(s) << 24) >> 24);
    return u32(y) === x ? 1 : 0;
  }

  // 0097fc00: the full path of a file in a folder: folder path, a
  // backslash unless it ends in one, the name, the type (none for the
  // "any", folder and file types), in the static buffer
  function filePath(R, f, name, type, F) {
    const m = R.m;
    const w = m.u32(f + 4);
    const g0 = R.regs || {};
    if (F) push(R, F - 4, g0.esi);
    if (w === 0) { m.w16(PATH_BUF, 0); return PATH_BUF; }
    let ext = WIDE_EMPTY;
    if (F) push(R, F - 8, g0.edi);
    const g = { ebx: g0.ebx, ebp: g0.ebp, esi: w, edi: type };
    if (!TYPE_ANY.some((x, i) => {
      if (F) { push(R, F - 0xc, x); push(R, F - 0x10, [0x0097fc29, 0x0097fc39, 0x0097fc49][i]); }
      return typeIs(R, type, x, F ? u32(F - 0x10) : 0, g);
    })) ext = u32(type + 4);
    if (F) { push(R, F - 0xc, w); push(R, F - 0x10, 0x0097fc5e); }
    const n = R.wcslen(w);
    const sep = m.u16(u32(w + 2 * n - 2)) === 0x5c ? NARROW_EMPTY : WIDE_BACKSLASH;
    if (F) [ext, u32(name + 4), sep, w, PATH_FMT, PATH_BUF, 0x0097fc8e].forEach((v, i) => push(R, F - 0xc - 4 * i, v));
    R.swprintf(PATH_BUF, PATH_FMT, w, sep, u32(name + 4), ext);
    return PATH_BUF;
  }

  // 009776f0: the narrow path's buffer for n bytes (heap when the inline
  // one is too small)
  function narrowBuf(R, L, n) {
    const m = R.m;
    const need = (n + 2) | 0;
    if (m.i32(L + 0x80c) < need) {
      const old = m.u32(L + 0x808);
      if (old) R.free(old);
      m.w32(L + 0x808, R.newMem(need));
      m.w32(L + 0x80c, need);
    }
    return m.u32(L + 0x808) || u32(L + 4);
  }
  // 009777c0: n UTF-16 units to their low bytes, and a 0 (memmove order)
  function narrowCopy(R, d, s, n) {
    const m = R.m;
    n |= 0;
    if (u32(d) <= u32(s)) {
      for (let i = 0; i < n; i++) m.w8(u32(d + i), m.u8(u32(s + 2 * i)));
    } else {
      for (let i = n - 1; i >= 0; i--) m.w8(u32(d + i), m.u8(u32(s + 2 * i)));
    }
    m.w8(u32(d + n), 0);
  }
  // 009890e0: the narrow path of a UTF-16 path (length byte first)
  function narrowPath(R, L, w, G) {
    const m = R.m;
    const g = R.regs || {};
    if (G) { push(R, G - 4, g.ebx); push(R, G - 8, g.esi); push(R, G - 0xc, g.edi); }
    m.w32(L, 0); m.w32(L + 0x80c, 0x801); m.w32(L + 0x808, 0); m.w8(L + 4, 0);
    let n = 0;
    while (m.u16(u32(w + 2 * n))) n++;
    if (G) [n, 0x00989116, L, w].forEach((v, i) => push(R, G - 0x10 - 4 * i, v));
    const p = narrowBuf(R, L, n);
    m.w8(p, n > 0xff ? 0xff : n & 0xff);
    if (G) [n, w, u32(p + 1), 0x00989131, L, w].forEach((v, i) => push(R, G - 0x10 - 4 * i, v));
    narrowCopy(R, u32(p + 1), w, n);
    m.w32(L, n);
    return L;
  }
  // 009891b0: fopen a file of a folder (folder, FILE_NAME, FILE_TYPE, mode)
  // Frame (W1-DS2, as the original): the narrow path object L is at the
  // entry esp E - 0x810 and is not filled (its inline buffer past the path
  // keeps what the stack held: 007c3660 later writes such bytes into a
  // file, so a 0xcd fill there showed in the whole load). Below L the
  // pushes: type, name and the return 009891cc for 0097fc00 (ecx =
  // folder); the path and the return 009891d6 for 009890e0; the caller's
  // esi (register shadow; unknown is not written), the mode, the path and
  // the return 009891f6 for fopen. (The free of a heap path, paths over
  // 0x800 units, is not given a frame: no save reaches it.)
  function fopenIn(R, folder, name, type, mode) {
    const m = R.m, sp = R.sp, E = u32(sp);
    const L = u32(E - 0x810);
    R.sp = u32(E - 0x844);                                    // below the pushes laid here
    try {
      m.w32(u32(E - 0x814), type); m.w32(u32(E - 0x818), name); m.w32(u32(E - 0x81c), 0x009891cc);
      const w = filePath(R, folder, name, type, u32(E - 0x81c));
      m.w32(u32(E - 0x814), w); m.w32(u32(E - 0x818), 0x009891d6);
      narrowPath(R, L, w, u32(E - 0x818));
      const buf = m.u32(L + 0x808) || u32(L + 4);
      const esi = R.regs ? R.regs.esi : undefined;
      if (esi !== undefined && esi !== null) m.w32(u32(E - 0x814), esi);
      m.w32(u32(E - 0x818), mode); m.w32(u32(E - 0x81c), u32(buf + 1)); m.w32(u32(E - 0x820), 0x009891f6);
      const f = R.fopen(u32(buf + 1), mode);
      const heap = m.u32(L + 0x808);
      if (heap) R.free(heap);
      return f;
    } finally { R.sp = sp; }
  }

  // 00981560: FILE_NAME from a C string (at most 0x1a units, each byte
  // sign-extended), trailing spaces cut
  function nameSet(R, fn, s) {
    const m = R.m;
    const t = u32(fn + 4);
    if (s === 0) { m.w16(t, 0); return t; }
    let i = 0;
    for (; i < s16(R.strlen(s)) && i < 0x1a; i++) m.w16(t + 2 * i, ((m.u8(u32(s + i)) << 24) >> 24) & 0xffff);
    m.w16(t + 2 * i, 0);
    let j = s16(R.wcslen(t) - 1);
    while (j >= 0 && m.u16(t + 2 * j) === 0x20) {
      m.w16(t + 2 * j, 0);
      j = s16(j - 1);
    }
    return t;
  }
  // 00981770: FILE_NAME constructor from a C string
  function nameNew(R, fn, s) {
    R.m.w32(fn, VT_FILE_NAME);
    nameSet(R, fn, s);
    return fn;
  }
  // 00401090: FILE_TYPE from a C string: up to 4 units, lower case, a
  // space becomes 0
  function typeSet(R, ft, s) {
    const m = R.m;
    const t = u32(ft + 4);
    let i = 0;
    if (s16(R.strlen(s)) > 0) {
      while (i < 4) {
        const b = m.u8(u32(s + i));
        m.w16(t + 2 * i, b === 0x20 ? 0 : R.tolower((b << 24) >> 24) & 0xffff);
        i++;
        if (!(i < s16(R.strlen(s)))) break;
      }
    }
    m.w16(t + 2 * i, 0);
    return t;
  }
  // 004025f0 / 00981750: FILE_TYPE (5 units) / FILE_NAME (0x1b units) from a stream
  function typeRead(R, ft, s) { return R.call(0x009745f0, s, u32(ft + 4), 5); }
  function nameRead(R, fn, s) { return R.call(0x009745f0, s, u32(fn + 4), 0x1b); }

  const PORTS = {
    0x00981880: (R, f) => baseFolder(R, f),
    0x0081afc0: (R, o) => streamClient(R, o),
    0x00980170: (R, f, src) => folderCopy(R, f, src),
    0x0097f700: (R, f) => folderFree(R, f),
    0x00986630: (R, _, w, buf) => statW(R, w, buf),
    0x009865c0: (R, _, w) => mkdirW(R, w),
    0x0097f5d0: (R, w) => isFolder(R, w),
    0x0097f610: (R, w) => cutLast(R, w),
    0x0097f690: (R, w, name) => appendName(R, w, name),
    0x0097f5b0: (R, w, src) => setPath(R, w, src),
    0x0097f8c0: (R, f) => folderUp(R, f),
    0x0097f9e0: (R, f, name, enter) => folderSub(R, f, name, enter),
    0x00981670: (R, t, s) => typeIs(R, t, s),
    0x0097fc00: (R, f, name, type) => filePath(R, f, name, type),
    0x009776f0: (R, L, n) => narrowBuf(R, L, n),
    0x009777c0: (R, _, d, s, n) => narrowCopy(R, d, s, n),
    0x009890e0: (R, L, w) => narrowPath(R, L, w),
    0x009891b0: (R, _, folder, name, type, mode) => fopenIn(R, folder, name, type, mode),
    0x00981560: (R, fn, s) => nameSet(R, fn, s),
    0x00981770: (R, fn, s) => nameNew(R, fn, s),
    0x00401090: (R, ft, s) => typeSet(R, ft, s),
    0x004025f0: (R, ft, s) => typeRead(R, ft, s),
    0x00981750: (R, fn, s) => nameRead(R, fn, s),
  };

  const api = { PORTS, baseFolder, streamClient, folderCopy, folderFree, statW, mkdirW, isFolder, cutLast, appendName,
    setPath, folderUp, folderSub, typeIs, filePath, narrowBuf, narrowCopy, narrowPath, fopenIn, nameSet, nameNew,
    typeSet, typeRead, nameRead, VT_FOLDER, VT_FILE_NAME };
  if (node && module.exports) module.exports = api;
  else root.CMGameFiles = api;
})(this);
