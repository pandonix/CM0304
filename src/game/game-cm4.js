// W1-D: unpacking a saved game (.cm4) into the temporary folder, ported
// from cm0304.exe 4.1.5 (the load-game's call at 0043bf63) and compared
// with it call by call (tools/game-oracle/w1d_trace.py,
// src/test/game-w1d.test.js).
//
// A .cm4 is a FILE_STREAM file (header: byte order, signature, version)
// followed by entries, each: a u32 magic (version 2 and up), a type byte,
//   0  a folder: its FILE_NAME; made under the current folder and entered
//   1  back to the parent folder
//   2  a file: FILE_NAME, FILE_TYPE, u32 length, the bytes
// until the stream ends. Files are copied through one buffer whose size
// comes from the free physical memory (half of it in KB, 100 KB to 2 MB),
// so the machine's memory moves every later heap address
// (docs/game-heap.md 4.1).
//
// The unpacker object: +0 the buffer, +4 its size.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const S = node ? require('./game-stream.js') : root.CMGameStream;
  const F = node ? require('./game-files.js') : root.CMGameFiles;

  const VT_FILE_TYPE = 0x00ab60ac, VT_DATA_STREAM_CLIENT = 0x00ab534c;
  const ENTRY_MAGIC = 0x075bcd15;
  const NARROW_EMPTY = 0x00ab6849, TYPE_ANY = 0x00aced9c;
  const FS_SIZE = 0x43c;

  const u32 = v => v >>> 0;

  // 009b06d0: free physical and virtual memory in MB
  function memoryMb(R, phys, virt) {
    const m = R.m;
    m.w32(phys, 0); m.w32(virt, 0);
    const sp = R.sp;
    const ms = R.alloca(0x20);
    R.globalMemoryStatus(ms);
    m.w32(phys, m.u32(ms + 0xc) >>> 20);
    m.w32(virt, m.u32(ms + 0x1c) >>> 20);
    R.sp = sp;
    return 1;
  }

  // 0099b350: the copy buffer, once
  function buffer(R, b) {
    const m = R.m;
    if (m.u32(b) !== 0) return;
    const sp = R.sp;
    const phys = R.alloca(4), virt = R.alloca(4);
    memoryMb(R, phys, virt);
    let size = (m.i32(phys) << 10) / 2 | 0;
    if (size >= 0x200000) size = 0x200000;
    m.w32(b + 4, size);
    if (u32(size) < 0x19000) size = 0x19000;
    m.w32(b + 4, size);
    m.w32(b, R.newMem(size));
    R.sp = sp;
  }

  // 0099b450: copy a u32-counted run of bytes from one stream to another
  function copyRun(R, b, src, dst) {
    const m = R.m;
    if (m.u32(b) === 0) return 0;
    const sp = R.sp;
    const cnt = R.alloca(4);
    const r = S.readU32(R, src, cnt);
    let left = m.i32(cnt);
    R.sp = sp;
    if ((r & 0xff) === 0) return r;
    while (left !== 0) {
      const cap = m.i32(b + 4);
      const k = left >= cap ? cap : left;
      if (!(R.vcall(src, 0x18, m.u32(b), k) & 0xff)) return 0;
      if (!(R.vcall(dst, 0x20, m.u32(b), k) & 0xff)) return 0;
      left = (left - k) | 0;
    }
    return 1;
  }

  // 0099b4f0: unpack the entries of an open .cm4 stream into a folder
  // (by value: the callee destroys its copy)
  function entries(R, b, src, folder) {
    const m = R.m;
    const sp = R.sp;
    const name = R.alloca(0x3c), type = R.alloca(0x10), fs = R.alloca(FS_SIZE);
    const kind = R.alloca(4), magic = R.alloca(4), ft = R.alloca(0x10);
    F.nameNew(R, name, NARROW_EMPTY);
    m.w32(type, VT_FILE_TYPE);
    F.typeSet(R, type, TYPE_ANY);
    S.construct(R, fs);
    const end = ok => {
      S.destruct(R, fs);
      m.w32(type, VT_DATA_STREAM_CLIENT);
      m.w32(name, VT_DATA_STREAM_CLIENT);
      F.folderFree(R, folder);
      R.sp = sp;
      return ok;
    };
    while (!(R.vcall(src, 4) & 0xff)) {
      if ((R.vcall(src, 0x10) & 0xffff) > 1) {
        if (!(S.readU32(R, src, magic) & 0xff) || m.u32(magic) !== ENTRY_MAGIC) return end(0);
      }
      if (!(S.readU8(R, src, kind) & 0xff)) return end(0);
      const k = m.u8(kind);
      if (k === 0) {
        if (!(R.vcall(name, 8, src) & 0xff)) return end(0);
        if (!(F.folderSub(R, folder, name, 1) & 0xff)) return end(0);
      } else if (k === 1) {
        if (!(F.folderUp(R, folder) & 0xff)) return end(0);
      } else if (k === 2) {
        if (!(R.vcall(name, 8, src) & 0xff)) return end(0);
        if (!(R.vcall(type, 8, src) & 0xff)) return end(0);
        // the type by value: the vftable and the 5 units (14 bytes)
        m.w32(ft, VT_FILE_TYPE);
        m.w32(ft + 4, m.u32(type + 4));
        m.w32(ft + 8, m.u32(type + 8));
        m.w16(ft + 0xc, m.u16(type + 0xc));
        if (S.openPlain(R, fs, folder, name, ft, 0, 4) & 0xff) {
          if (!(copyRun(R, b, src, fs) & 0xff)) return end(0);
          S.close(R, fs);
        }
      } else return end(0);
    }
    return end(1);
  }

  // 0099b730: unpack the .cm4 file (in folder `from`, FILE_NAME and
  // FILE_TYPE by value) into folder `to`; frees the buffer afterwards
  function unpack(R, b, to, from, name, type) {
    const m = R.m;
    const sp = R.sp;
    const fs = R.alloca(FS_SIZE), ft = R.alloca(0x10);
    S.construct(R, fs);
    buffer(R, b);
    m.w32(ft, VT_FILE_TYPE);
    m.w32(ft + 4, m.u32(type + 4));
    m.w32(ft + 8, m.u32(type + 8));
    m.w16(ft + 0xc, m.u16(type + 0xc));
    if (!(S.open(R, fs, from, name, ft, 3, 0, 0) & 0xff)) {
      m.w32(fs, S.VT_FILE_STREAM);
      S.close(R, fs);
      R.sp = sp;
      return 0;
    }
    const folder = R.alloca(0xc);
    F.folderCopy(R, folder, to);
    const r = entries(R, b, fs, folder) & 0xff;
    S.close(R, fs);
    if (m.u32(b)) { R.free(m.u32(b)); m.w32(b, 0); }
    m.w32(fs, S.VT_FILE_STREAM);
    S.close(R, fs);
    R.sp = sp;
    return r;
  }

  const PORTS = {
    0x009b06d0: (R, _, phys, virt) => memoryMb(R, phys, virt),
    0x0099b350: (R, b) => buffer(R, b),
    0x0099b450: (R, b, src, dst) => copyRun(R, b, src, dst),
    0x0099b4f0: (R, b, src, folder) => entries(R, b, src, folder),
    0x0099b730: (R, b, to, from, name, type) => unpack(R, b, to, from, name, type),
  };

  const api = { PORTS, memoryMb, buffer, copyRun, entries, unpack };
  if (node && module.exports) module.exports = api;
  else root.CMGameCm4 = api;
})(this);
