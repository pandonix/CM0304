// W1-D2: folder listings, FILE_DESC and the rest of the folder and
// file-system wrappers the load-game uses (cleaning and moving the
// temporary save folder, the exe's folder), ported from cm0304.exe 4.1.5
// and compared with it call by call (tools/game-oracle/w1d_load.py,
// src/test/game-w1d.test.js). Layouts of FOLDER, FILE_NAME and FILE_TYPE:
// game-files.js.
//
//   FILE_DESC (0x64 bytes): +0 FILE_TYPE, +0x10 FILE_NAME, +0x4c FOLDER,
//     +0x58 SI_DATE (the file's write time)
//   FILE_DESC_LIST (on the caller's stack): +0 vftable, +4 buffer, +8 count,
//     +0xc capacity; grows by 0x28 entries (0043a280)
//   the wide find data (a copy of _finddata_t with the name widened):
//     +0 attributes, +4 three times, +0x10 size, +0x14 name[260] (UTF-16)
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';

  const u32 = v => v >>> 0;
  const i16 = v => (v << 16) >> 16;

  const VT_FOLDER = 0x00c46344, VT_FILE_TYPE = 0x00ab60ac, VT_SI_DATE = 0x00add61c, VT_SHORT_DATE = 0x00ab53bc;
  const VT_STREAM_CLIENT = 0x00ab534c;
  const TYPE_ANY = 0x00aced9c, TYPE_DIR = 0x00c463b4, TYPE_ALL = 0x00c463ac;
  const NARROW_EMPTY = 0x00ab6849, WIDE_BACKSLASH = 0x00c45c80;
  const EXE_DIR = 0x00eedca0;               // the exe's folder, found once (UTF-16)
  const FOLDER_FLAG = 0x00eee4c8;           // set once 00981b40 has run

  // a UTF-16 text as a malloc'd narrow copy (low bytes), as 009866a0 /
  // 00986710 / 009868b0 make them (wcslen read again at every unit); 0 when
  // the allocation fails
  function narrow(R, w) {
    const m = R.m;
    const p = R.newMem(u32(R.wcslen(w) + 1));
    if (!p) return 0;
    let i = 0;
    for (; i < R.wcslen(w); i++) m.w8(u32(p + i), m.u8(u32(w + 2 * i)));
    m.w8(u32(p + i), 0);
    return p;
  }
  // 009866a0: remove() of a UTF-16 path
  function removeW(R, w) {
    const p = narrow(R, w);
    if (!p) return 0xffffffff;
    const r = R.remove(p);
    R.free(p);
    return r;
  }
  // 00986710: rename() of UTF-16 paths
  function renameW(R, a, b) {
    const m = R.m;
    const pa = R.newMem(u32(R.wcslen(a) + 1));
    if (!pa) return 0xffffffff;
    const pb = R.newMem(u32(R.wcslen(b) + 1));
    if (!pb) { R.free(pa); return 0xffffffff; }
    let i = 0;
    for (; i < R.wcslen(a); i++) m.w8(u32(pa + i), m.u8(u32(a + 2 * i)));
    m.w8(u32(pa + i), 0);
    for (i = 0; i < R.wcslen(b); i++) m.w8(u32(pb + i), m.u8(u32(b + 2 * i)));
    m.w8(u32(pb + i), 0);
    const r = R.rename(pa, pb);
    R.free(pa);
    R.free(pb);
    return r;
  }
  // the narrow find data at fd (from the stand-in, or whatever was there
  // when it failed) widened into out: five words, then 260 name bytes
  // sign-extended to UTF-16
  function widenFind(R, fd, out) {
    const m = R.m;
    for (let i = 0; i < 5; i++) m.w32(u32(out + 4 * i), m.u32(u32(fd + 4 * i)));
    for (let i = 0; i < 0x104; i++) m.w16(u32(out + 0x14 + 2 * i), (m.u8(u32(fd + 0x14 + i)) << 24 >> 24) & 0xffff);
  }
  // 009868b0: _findfirst of a UTF-16 pattern; the find data is the
  // original's local 0x118 bytes below its entry (not cleared: when the find
  // fails the widened copy carries what was on the stack)
  function findFirstW(R, w, out) {
    const p = narrow(R, w);
    if (!p) return 0xffffffff;
    const fd = u32(R.sp - 0x118);
    const sp = R.sp;
    R.sp = u32(fd - 0x10);
    const h = R.findfirst(p, fd);
    // what its calls leave below the local
    [0x009740d3, u32(R.wcslen(w) + 1), 0x0098691c, p, p, fd].forEach((x, i) => R.m.w32(u32(fd - 0x28 + 4 * i), x));
    R.free(p);
    widenFind(R, fd, out);
    R.sp = sp;
    return h;
  }
  // 00986980: _findnext, the same way
  function findNextW(R, h, out, esi) {
    const fd = u32(R.sp - 0x118);
    const sp = R.sp;
    R.sp = u32(fd - 0x10);
    const r = R.findnext(h, fd);
    [0x00986995, h].forEach((x, i) => R.m.w32(u32(fd - 0xc + 4 * i), x));
    if (esi !== undefined) R.m.w32(u32(fd - 4), esi);
    widenFind(R, fd, out);
    R.sp = sp;
    return r;
  }
  // 009869f0: the last error code kept at 00eef0f0
  function lastError(R) { return R.m.u32(0x00eef0f0); }

  // 0097f770: FOLDER = FOLDER (path copied when both have buffers)
  function folderAssign(R, f, src) {
    const m = R.m;
    const p = m.u32(f + 4);
    if (p !== 0) { const q = m.u32(src + 4); if (q !== 0) R.wcscpy(p, q); }
    return f;
  }
  // 0097f7a0: FOLDER vf8: set the path from a FOLDER (same as above, no result)
  function folderSet(R, f, src) { folderAssign(R, f, src); }
  // a call entered at sp (arguments a, return address ret) with the given
  // registers; a saved register's slot when its value is known
  function callIn(R, sp, ret, regs, addr, ecx, ...a) {
    const s = R.sp, old = R.regs;
    sp = u32(sp);
    a.forEach((v, i) => R.m.w32(u32(sp + 4 + 4 * i), v));
    R.m.w32(sp, ret);
    R.sp = sp; if (old) R.regs = Object.assign({}, old, regs);
    try { return R.call(addr, ecx, ...a); } finally { R.sp = s; R.regs = old; }
  }
  function saveReg(R, a, r) {
    const v = R.regs ? R.regs[r] : undefined;
    if (v !== undefined && v !== null) R.m.w32(u32(a), v);
  }
  // 00981d00: FOLDER from a property table: its 'colf' entry's value
  // (through 00983190) set by vf8 (+0x20). esi, edi and later ebx saved
  function folderFromProps(R, f, props) {
    const m = R.m, E = R.sp, KEY = 0x666c6f63, rg = { esi: u32(f), edi: u32(props) };
    saveReg(R, E - 4, 'esi'); saveReg(R, E - 8, 'edi');
    if (m.u8(FOLDER_FLAG) === 0) { callIn(R, E - 0xc, 0x00981d12, { esi: u32(f) }, 0x00981b40, 0); m.w8(FOLDER_FLAG, 1); }
    if ((callIn(R, E - 0x10, 0x00981d29, rg, 0x00992c00, props, KEY) & 0xff) === 0) return 0;
    saveReg(R, E - 0xc, 'ebx');
    rg.ebx = m.u32(f);
    const v = callIn(R, E - 0x14, 0x00981d41, rg, 0x00992c40, props, KEY);
    const x = callIn(R, E - 0x10, 0x00981d48, rg, 0x00983190, v);
    callIn(R, E - 0x14, 0x00981d4e, rg, m.u32(u32(rg.ebx + 0x20)), f, x);
    return 1;
  }
  // a FOLDER's base: vftable, a zeroed 1000-byte path, +8 = 0
  function folderBase(R, f) {
    const m = R.m;
    R.call(0x00981880, f);
    m.w32(f, VT_FOLDER);
    return f;
  }
  function pathBuffer(R) {
    const p = R.newMem(1000);
    if (p) for (let i = 0; i < 1000; i += 4) R.m.w32(p + i, 0);
    return p;
  }
  // 009800e0: FOLDER from a property table (an exception record, the
  // folder, esi)
  function folderNew(R, f, props) {
    const m = R.m, E = R.sp, TEB = 0x0efe0000, w = (o, v) => m.w32(u32(E - o), v), rg = { esi: u32(f) };
    const teb = m.segments && m.segments.some(g => g.base === TEB);
    w(4, 0xffffffff); w(8, 0x00a8a728);
    if (teb) { w(0xc, m.u32(TEB)); m.w32(TEB, u32(E - 0xc)); }
    w(0x10, f); saveReg(R, E - 0x14, 'esi');
    callIn(R, E - 0x18, 0x00980102, rg, 0x00981880, f);
    m.w32(f, VT_FOLDER);
    w(4, 0);
    if (m.u8(FOLDER_FLAG) === 0) { callIn(R, E - 0x18, 0x0098011e, rg, 0x00981b40, 0); m.w8(FOLDER_FLAG, 1); }
    w(0x18, 0x3e8); w(0x1c, 0x0098012f);
    const p = pathBuffer(R);
    if (p) saveReg(R, E - 0x18, 'edi');
    m.w32(f + 4, p);
    m.w8(f + 8, 0);
    callIn(R, E - 0x1c, 0x0098015c, rg, 0x00981d00, f, props);
    if (teb) m.w32(TEB, m.u32(u32(E - 0xc)));
    return f;
  }
  // 00980a70: the exe's folder into buf (register argument esi): found once
  // from GetModuleFileNameA (up to the last \ or /), then kept at 00eedca0
  function exeDir(R, buf) {
    const m = R.m;
    if (m.u16(EXE_DIR) !== 0) { R.wcscpy(buf, EXE_DIR); return; }
    const sp = R.sp;
    const name = R.alloca(0x200), str = R.alloca(0x10);
    for (let i = 0; i < 500; i++) m.w8(name + i, 0);
    R.getModuleFileName(name, 500);
    R.call(0x0097cd70, str, name);
    R.wcscpy(buf, m.u32(m.u32(str + 4) + 8));
    let i = i16(R.wcslen(buf));
    for (; i >= 0; i = i16(i - 1)) {
      const c = m.u16(u32(buf + 2 * i));
      if (c === 0x5c || c === 0x2f) break;
    }
    if (i >= 0) m.w16(u32(buf + 2 * i), 0);
    R.wcscpy(EXE_DIR, buf);
    R.call(0x0097acb0, str);
    R.sp = sp;
  }
  // 00980d00: FOLDER of the exe's folder
  function folderExe(R, f) {
    const m = R.m;
    folderBase(R, f);
    const p = pathBuffer(R);
    m.w32(f + 4, p);
    m.w8(f + 8, 0);
    exeDir(R, p);
    return f;
  }
  // 00981eb0: is this FOLDER (ecx) inside the exe's folder (00981d60)
  function underExe(R, f) {
    const sp = R.sp;
    // the frame as the stack held it (later frames copy what is left there): no 0xcd fill
    const S = u32(sp - 0x20), e = u32(S + 8);
    R.sp = u32(S - 4);
    folderExe(R, e);
    folderSet(R, e, f);
    R.sp = u32(S - 8);
    const r = R.call(0x00981d60, f, e) & 0xff;
    R.call(0x0097f700, e);
    R.sp = sp;
    return r;
  }
  // 0097f940: FOLDER vf4: enter the subfolder `name` when it exists (the
  // current path must be an existing folder or empty)
  function folderEnter(R, f, name) {
    const m = R.m;
    const p = m.u32(f + 4);
    if (p === 0) return 0;
    const sp = R.sp;
    // the frame (8-aligned) as the stack held it: no 0xcd fill
    const S = u32((u32(sp - 4) & ~7) - 0x418), st = u32(S + 0xc), loc = u32(S + 0x30);
    R.sp = u32(S - 8);
    try {
      if (m.u16(p) !== 0) {
        if ((R.call(0x00986630, 0, p, st) | 0) === -1) return 0;
        if ((m.u32(st + 6) & 0x4000) === 0) return 0;
      }
      for (let i = 0; i < 1000; i += 4) m.w32(loc + i, m.u32(p + i));
      R.call(0x0097f690, loc, name);
      if (m.u16(loc) !== 0) {
        if ((R.call(0x00986630, 0, loc, st) | 0) === -1) return 0;
        if ((m.u32(st + 6) & 0x4000) === 0) return 0;
      }
      R.wcscpy(p, loc);
      return 1;
    } finally { R.sp = sp; }
  }
  // 0097fb60: FOLDER vf7: remove the subfolder `name` (a FILE_NAME)
  function folderRemoveSub(R, f, name) {
    const m = R.m;
    const p = m.u32(f + 4);
    if (p === 0) return 0;
    const sp = R.sp;
    const st = R.alloca(0x40), buf = R.alloca(0x800);
    try {
      if (m.u16(p) !== 0) {
        if ((R.call(0x00986630, 0, p, st) | 0) === -1) return 0;
        if ((m.u32(st + 6) & 0x4000) === 0) return 0;
      }
      const sep = m.u16(u32(p + 2 * R.wcslen(p) - 2)) === 0x5c ? NARROW_EMPTY : WIDE_BACKSLASH;
      R.swprintf(buf, 0x00c4637c, p, sep, u32(name + 4));
      return R.wrmdir(buf) === 0 ? 1 : 0;
    } finally { R.sp = sp; }
  }
  // 0097fa80: write this FOLDER's path to the registry (00994f90) under
  // key / value
  function folderToRegistry(R, f, key, val) {
    const sp = R.sp;
    const s = R.alloca(0x10);
    R.call(0x0097cdd0, s, R.m.u32(f + 4));
    const r = R.call(0x00994f90, 0, key, val, s) & 0xff;
    R.call(0x0097acb0, s);
    R.sp = sp;
    return r ? 1 : 0;
  }
  // 00980720: FOLDER vf6: delete the file name+type in this folder
  function folderDelete(R, f, name, type) {
    return removeW(R, R.call(0x0097fc00, f, name, type)) === 0 ? 1 : 0;
  }
  // 00980740: move a file from this folder (name, type) to folder `to` as
  // name2 + type2 (type2 passed by value: its address here)
  function folderMove(R, f, name, type, name2, type2, to) {
    const sp = R.sp;
    // the frame as the stack held it: no 0xcd fill
    const a = u32(sp - 0x3f4), b = u32(sp - 0x7dc);
    R.sp = u32(sp - 0x7ec);
    R.wcscpy(a, R.call(0x0097fc00, f, name, type));
    R.wcscpy(b, R.call(0x0097fc00, to, name2, type2));
    const r = renameW(R, a, b);
    R.sp = sp;
    return r === 0 ? 1 : 0;
  }
  // 0097f590: FILE_TYPE differs from FILE_TYPE (00986450, case folded)
  function typeDiffers(R, t, u) { return wcsicmp(R, u32(t + 4), u32(u + 4)) !== 0 ? 1 : 0; }
  // 00986450: compare UTF-16 texts through towlower; -1 / 0 / 1
  function wcsicmp(R, a, b) {
    const m = R.m;
    let x = R.towlower(m.u16(a)) & 0xffff, y = R.towlower(m.u16(b)) & 0xffff;
    while (x === y) {
      if (m.u16(a) === 0) return 0;
      a = u32(a + 2); b = u32(b + 2);
      x = R.towlower(m.u16(a)) & 0xffff;
      y = R.towlower(m.u16(b)) & 0xffff;
    }
    x = R.towlower(m.u16(a)) & 0xffff; y = R.towlower(m.u16(b)) & 0xffff;
    return x < y ? 0xffffffff : 1;
  }
  // 00981600: FILE_NAME from a UTF-16 text (0x1a units at most, trailing
  // spaces cut); returns the name's text
  function nameFromWide(R, fn, w) {
    const m = R.m;
    const t = u32(fn + 4);
    if (w === 0) { m.w16(t, 0); return t; }
    R.wcsncpy(t, w, 0x1a);
    m.w16(fn + 0x38, 0);
    let i = i16(R.wcslen(t) - 1);
    while (i >= 0) {
      const a = u32(t + 2 * i);
      if (m.u16(a) !== 0x20) break;
      i = i16(i - 1);
      m.w16(a, 0);
    }
    return t;
  }
  // 00981660: from another FILE_NAME's text; 009817b0: from a STRING
  function nameFromName(R, fn, src) { return nameFromWide(R, fn, u32(src + 4)); }
  function nameFromString(R, fn, s) { return nameFromWide(R, fn, R.m.u32(u32(R.m.u32(s + 4) + 8))); }

  // 00981a50: split a STRING file name at its last dot: the name before it
  // into `base`, up to three units after it (lower case) into the FILE_TYPE
  // (TYPE_ALL when there is no dot)
  function splitName(R, src, base, type) {
    const m = R.m;
    R.call(0x00401090, type, TYPE_ALL);
    const nd = m.u32(src + 4);
    const last = m.u16(nd + 4) - 1;
    let i = last;
    if (i >= 0) {
      const t = m.u32(nd + 8);
      while (i >= 0 && m.u16(u32(t + 2 * i)) !== 0x2e) i--;
    }
    if (i < 0) { R.call(0x0097ab00, base, src); return; }
    const sp = R.sp;
    const l1 = R.alloca(0x10), l2 = R.alloca(0x10);
    const to = last >= i + 3 ? i + 3 : last;
    const s = R.call(0x0097cb50, src, l1, i, to);
    R.call(0x0048c9c0, type, m.u32(u32(m.u32(s + 4) + 8)));
    R.call(0x0097acb0, l1);
    const left = R.call(0x0097d810, src, l2, i - 1);
    R.call(0x0097ab00, base, left);
    R.call(0x0097acb0, l2);
    R.sp = sp;
  }
  // 009c7630: FILE_DESC constructor
  function descNew(R, d) {
    const m = R.m;
    m.w32(d, VT_FILE_TYPE);
    R.call(0x00401090, d, TYPE_ANY);
    R.call(0x00981770, u32(d + 0x10), NARROW_EMPTY);
    folderExe(R, u32(d + 0x4c));
    const dt = u32(d + 0x58);
    m.w16(dt + 6, 0x76c); m.w16(dt + 4, 0); m.w32(dt, VT_SI_DATE); m.w8(dt + 8, 0);
    const sp = R.sp;
    const tmp = R.alloca(8);
    m.w32(tmp, VT_SHORT_DATE); m.w16(tmp + 4, 0); m.w16(tmp + 6, 0x76c);
    R.call(0x009957d0, dt, tmp);
    R.sp = sp;
    return d;
  }
  // 0043a670: FILE_DESC destructor
  function descFree(R, d) {
    const m = R.m;
    m.w32(d + 0x58, VT_SHORT_DATE);
    R.call(0x0097f700, u32(d + 0x4c));
    m.w32(d + 0x10, VT_STREAM_CLIENT);
    m.w32(d, VT_STREAM_CLIENT);
  }
  // 0097ff20: a date (register argument esi) from a time_t: localtime, then
  // 00995770 (code = hour*100 + minute); 1900-01-01 when the time is 0
  function dateFromTime(R, dt, t) {
    const m = R.m;
    if (m.u32(t) === 0) {
      const sp = R.sp;
      const tmp = R.alloca(8);
      m.w32(tmp, VT_SHORT_DATE); m.w16(tmp + 4, 0); m.w16(tmp + 6, 0x76c);
      R.call(0x009957d0, dt, tmp);
      R.sp = sp;
      return;
    }
    const tm = R.localtime(t);
    const code = (Math.imul(m.u16(tm + 8), 100) + m.u16(tm + 4)) & 0xffff;
    R.call(0x00995770, dt, code, m.u16(tm + 0xc), m.u8(tm + 0x10), (m.u16(tm + 0x14) + 0x76c) & 0xffff, 0);
  }
  // 0043a280: FILE_DESC_LIST vf1: append (grows by 0x28); returns the index
  function listAdd(R, l, x) {
    const m = R.m;
    if (m.u32(l + 8) === m.u32(l + 0xc)) {
      const cap = u32(m.u32(l + 0xc) + 0x28);
      m.w32(l + 0xc, cap);
      m.w32(l + 4, R.realloc(m.u32(l + 4), u32(cap * 4)));
    }
    m.w32(u32(m.u32(l + 4) + 4 * m.u32(l + 8)), x);
    const n = u32(m.u32(l + 8) + 1);
    m.w32(l + 8, n);
    return u32(n - 1);
  }
  // 0043a640: FILE_DESC_LIST vf10: destroy the FILE_DESC in a slot
  function listDestroy(R, l, slot) {
    const d = R.m.u32(slot);
    if (d !== 0) { descFree(R, d); R.free(d); R.m.w32(slot, 0); }
  }
  // the list destructors: 0043ab80 -> 0043a3e0 -> 00439a40, each setting its
  // vftable, destroying the elements through vf +0x28 and freeing the buffer
  function listEmpty(R, l) {
    const m = R.m;
    if (m.u32(l + 4) !== 0) {
      for (let i = 0; i < m.i32(l + 8); i++) {
        R.vcall(l, 0x28, u32(m.u32(l + 4) + 4 * i));
        m.w32(u32(m.u32(l + 4) + 4 * i), 0);
      }
      const b = m.u32(l + 4);
      if (b !== 0) { R.free(b); m.w32(l + 4, 0); }
    }
  }
  function listFree(R, l) {
    const m = R.m;
    m.w32(l, 0x00add9c0);
    listEmpty(R, l);
    m.w32(l + 8, 0); m.w32(l + 0xc, 0);
    listFreeBase(R, l);
  }
  function listFreeBase(R, l) {
    const m = R.m;
    m.w32(l, 0x00add990);
    listEmpty(R, l);
    m.w32(l + 8, 0); m.w32(l + 0xc, 0);
    listFreeArray(R, l);
  }
  function listFreeArray(R, l) {
    const m = R.m;
    m.w32(l, 0x00add8a0);
    listEmpty(R, l);
    m.w32(l + 8, 0);
    m.w32(l, 0x00add6fc);
    const b = m.u32(l + 4);
    if (b !== 0) { R.free(b); m.w32(l + 4, 0); }
    m.w32(l + 8, 0);
  }

  // 00980200: FOLDER vf5: list this folder's entries of a type into a
  // FILE_DESC_LIST (cleared first unless `keep`); hidden entries only with
  // `hidden`. The type TYPE_ANY or TYPE_DIR lists every name ("*"), folders
  // as TYPE_DIR when asked for them; TYPE_ALL lists "*" too, others
  // "*.<type>". True when the list is not empty.
  function list(R, f, want, lst, keep, hidden) {
    const m = R.m;
    const sp = R.sp;
    // the original's frame, as the stack held it (no 0xcd fill: what a search
    // leaves in it, later frames copy into a file)
    const S = u32(sp - 0x654), s1 = u32(S + 0x10), t1 = u32(S + 0x1c), s2 = u32(S + 0x34), fd = u32(S + 0x44), pat = u32(S + 0x260);
    const type = v => { R.sp = u32(S - 8); R.call(0x00401090, t1, v); R.sp = u32(S - 4); };
    // what its calls leave below the frame
    const left = (o, ...v) => v.forEach((x, i) => m.w32(u32(S + o + 4 * i), x));
    R.sp = u32(S - 4);
    try {
      m.w32(t1, VT_FILE_TYPE);
      type(TYPE_ANY);
      R.call(0x0097ac30, s1);
      const path = m.u32(f + 4);
      if (path === 0) { R.call(0x0097acb0, s1); return 0; }
      if (lst === 0) { R.call(0x0097acb0, s1); return 0; }
      if ((keep & 0xff) === 0) R.vcall(lst, 0x18, 1, 1);
      if (m.u16(path) === 0) {
        if ((R.call(0x00981670, want, TYPE_DIR) & 0xff) !== 0 || (R.call(0x00981670, want, TYPE_ANY) & 0xff) !== 0) {
          R.call(0x0097ffd0, path, lst, f);
        }
        return end();
      }
      if ((R.call(0x0097f5d0, path) & 0xff) === 0) { R.call(0x0097acb0, s1); return 0; }
      const sep = m.u16(u32(path + 2 * R.wcslen(path) - 2)) === 0x5c ? NARROW_EMPTY : WIDE_BACKSLASH;
      if ((R.call(0x00981670, want, TYPE_ANY) & 0xff) !== 0 || (R.call(0x00981670, want, TYPE_DIR) & 0xff) !== 0 ||
          (R.call(0x00981670, want, TYPE_ALL) & 0xff) !== 0) {
        R.swprintf(pat, 0x00c463dc, path, sep);
      } else {
        R.swprintf(pat, 0x00c463ec, path, sep, u32(want + 4));
      }
      R.sp = u32(S - 0xc);
      const h = findFirstW(R, pat, fd);
      R.sp = u32(S - 4);
      if (h === 0xffffffff) { R.call(0x0097acb0, s1); return 0; }
      let esi = path;
      for (;;) {
        type(TYPE_ANY);
        left(-0x20, 0x004010d2, 0x2a, esi, h, want);
        const attr = m.u8(fd);
        const name = u32(fd + 0x14);
        let skip = (hidden & 0xff) === 0 && (attr & 2) !== 0;
        if (!skip) {
          if (attr & 0x10) {
            esi = m.u32(0x00ab5130);
            left(-0x10, esi);                         // the import's own frame
            if (R.wcscmp(name, 0x00c463d8) === 0 || R.wcscmp(name, 0x00c463d0) === 0) skip = 'next';
            else if ((R.call(0x00981670, want, TYPE_ANY) & 0xff) !== 0 || (R.call(0x00981670, want, TYPE_DIR) & 0xff) !== 0) {
              type(TYPE_DIR);
              R.call(0x0097cf10, s1, name);
            }
          } else {
            R.call(0x0097cdd0, s2, name);
            splitName(R, s2, s1, t1);
            if ((R.call(0x00981670, want, TYPE_DIR) & 0xff) !== 0) type(TYPE_ANY);
            else if ((R.call(0x00981670, want, TYPE_ANY) & 0xff) === 0 && (R.call(0x00981670, want, TYPE_ALL) & 0xff) === 0 &&
                     typeDiffers(R, want, t1)) type(TYPE_ANY);
            R.call(0x0097acb0, s2);
          }
        }
        if (skip !== 'next' && (R.call(0x00981670, t1, TYPE_ANY) & 0xff) === 0) {
          let d = R.newMem(0x64);
          if (d !== 0) d = descNew(R, d);
          if (d === 0) { R.call(0x0097acb0, s1); return 0; }
          const dp = m.u32(d + 0x50);
          if (dp !== 0 && m.u32(f + 4) !== 0) R.wcscpy(dp, m.u32(f + 4));
          R.call(0x0048c9c0, d, u32(t1 + 4));
          nameFromString(R, u32(d + 0x10), s1);
          dateFromTime(R, u32(d + 0x58), u32(fd + 0xc));
          R.vcall(lst, 4, d);
        }
        R.sp = u32(S - 0xc);
        const more = findNextW(R, h, fd, esi);
        left(-0xc, 0x009805b2, h, fd);
        R.sp = u32(S - 4);
        if (more !== 0) break;
      }
      R.findclose(h);
      left(-8, esi, 0x009805e7);
      return end();
    } finally { R.sp = sp; }
    function end() {
      const r = m.i32(lst + 8) > 0 ? 1 : 0;
      R.call(0x0097acb0, s1);
      return r;
    }
  }

  // 00981d60 (thiscall, this unused): empty folder f: every subfolder
  // (pattern 00c463b4) entered, emptied the same way, left and removed;
  // then every file (pattern 00c463ac) deleted. One FILE_DESC_LIST
  // (vftable 00adda04, on the stack) is filled by both listings.
  function emptyFolder(R, self, f) {
    const m = R.m;
    const E = R.sp;
    const S = u32(E - 0x3c);   // the frame as the stack held it: no 0xcd fill
    R.sp = u32(S - 8);
    m.w32(E - 0x30, self);
    const lst = u32(E - 0x2c), type = u32(E - 0x1c);
    m.w32(lst + 4, 0); m.w32(lst + 8, 0); m.w32(lst + 0xc, 0); m.w32(lst, 0x00adda04);
    m.w32(type, 0x00ab60ac);
    R.call(0x00401090, type, 0x00c463b4);
    R.sp = u32(S - 0x14);
    R.vcall(f, 0x14, type, lst, 0, 0);
    R.sp = u32(S - 8);
    for (let i = 0; i < m.i32(lst + 8); i++) {
      const d = R.vcall(lst, 0x24, i);
      if ((R.vcall(f, 0x10, u32(d + 0x10)) & 0xff) !== 0) {
        R.call(0x00981d60, m.u32(E - 0x30), f);
        R.vcall(f, 0xc);
      }
      R.vcall(f, 0x1c, u32(d + 0x10));
    }
    m.w32(type, 0x00ab60ac);
    R.call(0x00401090, type, 0x00c463ac);
    R.sp = u32(S - 0x14);
    R.vcall(f, 0x14, type, lst, 0, 0);
    R.sp = u32(S - 8);
    m.w32(type, 0x00ab534c);
    for (let i = 0; i < m.i32(lst + 8); i++) {
      const d = R.vcall(lst, 0x24, i);
      R.vcall(f, 0x18, u32(d + 0x10), d);
    }
    R.call(0x0043ab80, lst);
    R.sp = E;
    return 1;
  }

  const PORTS = {
    0x00981d60: (R, self, f) => emptyFolder(R, self, f),
    0x009866a0: (R, _, w) => removeW(R, w),
    0x00986710: (R, _, a, b) => renameW(R, a, b),
    0x009868b0: (R, _, w, out) => findFirstW(R, w, out),
    0x00986980: (R, _, h, out) => findNextW(R, h, out),
    0x009869f0: (R) => lastError(R),
    0x0097f770: (R, f, src) => folderAssign(R, f, src),
    0x0097f7a0: (R, f, src) => folderSet(R, f, src),
    0x00981d00: (R, f, props) => folderFromProps(R, f, props),
    0x009800e0: (R, f, props) => folderNew(R, f, props),
    0x00980a70: (R, _ecx, esi) => exeDir(R, esi),
    0x00980d00: (R, f) => folderExe(R, f),
    0x00981eb0: (R, f) => underExe(R, f),
    0x0097f940: (R, f, name) => folderEnter(R, f, name),
    0x0097fb60: (R, f, name) => folderRemoveSub(R, f, name),
    0x0097fa80: (R, f, key, val) => folderToRegistry(R, f, key, val),
    0x00980720: (R, f, name, type) => folderDelete(R, f, name, type),
    0x00980740: (R, f, n1, t1, n2, t2, to) => folderMove(R, f, n1, t1, n2, t2, to),
    0x0097f590: (R, t, u) => typeDiffers(R, t, u),
    0x00986450: (R, _, a, b) => wcsicmp(R, a, b),
    0x00981600: (R, fn, w) => nameFromWide(R, fn, w),
    0x00981660: (R, fn, src) => nameFromName(R, fn, src),
    0x009817b0: (R, fn, s) => nameFromString(R, fn, s),
    0x00981a50: (R, _, src, base, type) => splitName(R, src, base, type),
    0x009c7630: (R, d) => descNew(R, d),
    0x0043a670: (R, d) => descFree(R, d),
    0x0097ff20: (R, _ecx, esi, t) => dateFromTime(R, esi, t),
    0x0043a280: (R, l, x) => listAdd(R, l, x),
    0x0043a640: (R, l, slot) => listDestroy(R, l, slot),
    0x0043ab80: (R, l) => listFree(R, l),
    0x0043a3e0: (R, l) => listFreeBase(R, l),
    0x00439a40: (R, l) => listFreeArray(R, l),
    0x00980200: (R, f, want, lst, keep, hidden) => list(R, f, want, lst, keep, hidden),
    // 0099b4d0: free the .cm4 unpacker's copy buffer (+0) and clear it
    0x0099b4d0: (R, b) => { const p = R.m.u32(b); if (p !== 0) { R.free(p); R.m.w32(b, 0); } },
  };

  const api = { PORTS, list, descNew, descFree, folderExe, folderNew, exeDir, splitName, renameW, removeW, wcsicmp };
  if (node && module.exports) module.exports = api;
  else root.CMGameFolders = api;
})(this);
