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

  // Frames (W1-DS2): each function below takes R.sp at entry as the
  // original's entry esp E and keeps its locals where the original has
  // them (no 0xcd fill: what the stack held stays, as in the original);
  // every call is entered at the original's esp with the pushed arguments
  // and the return address written, and the saved registers come from the
  // register shadow R.regs (unknown ones are not written). A file opened
  // here leaves its path (009891b0's frame) in the dead stack that the
  // rule groups' 007c3660 later writes into a temporary file, so these
  // offsets show in the whole load (docs/game-heap.md 42).
  const { callAt, withRegs } = S;
  const TEB = 0x0efe0000;
  function regOf(R, r) {
    const v = R.regs ? R.regs[r] : undefined;
    return v === undefined || v === null ? null : u32(v);
  }
  function save(R, a, r) { const v = regOf(R, r); if (v !== null) R.m.w32(u32(a), v); }
  // an SEH frame at E-0xc (state E-4, handler E-8), linked into fs:[0]
  // when the TEB is mapped; unlink() restores the previous one
  function seh(R, E, handler) {
    const m = R.m;
    m.w32(u32(E - 4), 0xffffffff); m.w32(u32(E - 8), handler);
    const has = m.segments.some(g => g.base === TEB);
    if (has) { m.w32(u32(E - 0xc), m.u32(TEB)); m.w32(TEB, u32(E - 0xc)); }
    return () => { if (has) m.w32(TEB, m.u32(u32(E - 0xc))); };
  }

  // 009b06d0: free physical and virtual memory in MB. Frame: the status
  // block at E-0x20, esi, edi saved, GlobalMemoryStatus entered at E-0x30
  function memoryMb(R, phys, virt) {
    const m = R.m, E = u32(R.sp);
    save(R, E - 0x24, 'esi'); save(R, E - 0x28, 'edi');
    const ms = u32(E - 0x20);
    m.w32(phys, 0); m.w32(virt, 0);
    m.w32(u32(E - 0x2c), ms);
    callAt(R, E - 0x30, 0x009b06f4, () => R.globalMemoryStatus(ms));
    m.w32(phys, m.u32(ms + 0xc) >>> 20);
    m.w32(virt, m.u32(ms + 0x1c) >>> 20);
    return 1;
  }

  // 0099b350: the copy buffer, once. Frame: phys at E-8, virt at E-4,
  // ebx (then this) saved; esi, edi saved, 009b06d0 entered at E-0x20;
  // the allocation (size pushed, return 0099b3a5) at E-0x1c
  function buffer(R, b) {
    const m = R.m, E = u32(R.sp);
    save(R, E - 0xc, 'ebx');
    if (m.u32(b) !== 0) return;
    save(R, E - 0x10, 'esi'); save(R, E - 0x14, 'edi');
    const phys = u32(E - 8), virt = u32(E - 4);
    m.w32(u32(E - 0x18), virt); m.w32(u32(E - 0x1c), phys);
    callAt(R, E - 0x20, 0x0099b36c, () => withRegs(R, { ebx: u32(b) }, () => memoryMb(R, phys, virt)));
    let size = (m.i32(phys) << 10) / 2 | 0;
    if (size >= 0x200000) size = 0x200000;
    m.w32(b + 4, size);
    if (u32(size) < 0x19000) size = 0x19000;
    m.w32(b + 4, size);
    m.w32(u32(E - 0x18), size);
    m.w32(b, callAt(R, E - 0x1c, 0x0099b3a5, () => R.newMem(size)));
  }

  // 0099b450: copy a u32-counted run of bytes from one stream to another.
  // Frame: edi (then this), ebp (then src) saved; the count is read into
  // src's own argument slot (E+4: the caller pushed it, entries below)
  // and kept there; ebx (then dst), esi (then the run) saved; the reads
  // and writes (buffer, run pushed) entered at E-0x1c.
  function copyRun(R, b, src, dst) {
    const m = R.m, E0 = u32(R.sp);
    const E = S.entry(R, E0, src, dst);
    const sp0 = R.sp;
    R.sp = E;
    try {
      save(R, E - 4, 'edi');
      if (m.u32(b) === 0) return 0;
      save(R, E - 8, 'ebp');
      const cnt = u32(E + 4);
      m.w32(u32(E - 0xc), cnt);
      const regs = { edi: u32(b), ebp: u32(src) };
      const r = callAt(R, E - 0x10, 0x0099b46f, () => withRegs(R, regs, () => S.readU32(R, src, cnt)));
      if ((r & 0xff) === 0) return r;
      save(R, E - 0xc, 'ebx'); save(R, E - 0x10, 'esi');
      while (m.i32(cnt) !== 0) {
        const left = m.i32(cnt);
        const cap = m.i32(b + 4);
        const k = left >= cap ? cap : left;
        const rg = Object.assign({ ebx: u32(dst), esi: u32(k) }, regs);
        m.w32(u32(E - 0x14), k); m.w32(u32(E - 0x18), m.u32(b));
        if (!(callAt(R, E - 0x1c, 0x0099b49b, () => withRegs(R, rg, () => R.vcall(src, 0x18, m.u32(b), k))) & 0xff)) return 0;
        m.w32(u32(E - 0x14), k); m.w32(u32(E - 0x18), m.u32(b));
        if (!(callAt(R, E - 0x1c, 0x0099b4aa, () => withRegs(R, rg, () => R.vcall(dst, 0x20, m.u32(b), k))) & 0xff)) return 0;
        m.w32(cnt, u32(left - k));
      }
      return 1;
    } finally { R.sp = sp0; }
  }

  // 0099b4f0: unpack the entries of an open .cm4 stream into a folder
  // (by value: the callee destroys its copy). Frame: SEH (handler
  // 00a8c379), 0x494 bytes of locals, ebx, ebp, esi, edi saved; X =
  // E-0x4b0 is esp after the prologue. Locals: the kind byte X+0x13, the
  // file type X+0x14, the magic X+0x24, the name X+0x28, the file stream
  // X+0x68; the by-value type for 009748e0 at X-0x18. ebp = this, esi =
  // src, edi = 00ab534c from the first read on, bl = 2.
  function entries(R, b, src, folder) {
    const m = R.m, E = u32(R.sp), X = u32(E - 0x4b0);
    const unlink = seh(R, E, 0x00a8c379);
    save(R, E - 0x4a4, 'ebx'); save(R, E - 0x4a8, 'ebp'); save(R, E - 0x4ac, 'esi'); save(R, E - 0x4b0, 'edi');
    const kind = u32(X + 0x13), type = u32(X + 0x14), magic = u32(X + 0x24), name = u32(X + 0x28), fs = u32(X + 0x68);
    const ft = u32(X - 0x18);
    const cb = regOf(R, 'ebx');
    const regs = { ebp: u32(b), esi: u32(src), ebx: cb === null ? null : u32((cb & ~0xff) | 2) };
    const call = (sp, ret, f) => callAt(R, sp, ret, () => withRegs(R, regs, f));
    m.w32(u32(X - 4), NARROW_EMPTY);
    m.w32(u32(E - 4), 0);
    call(X - 8, 0x0099b52a, () => F.nameNew(R, name, NARROW_EMPTY));
    m.w32(u32(X - 4), TYPE_ANY);
    m.w32(type, VT_FILE_TYPE);
    call(X - 8, 0x0099b540, () => F.typeSet(R, type, TYPE_ANY));
    m.w8(u32(E - 4), 2);
    call(X - 4, 0x0099b552, () => S.construct(R, fs));
    m.w8(u32(E - 4), 3);
    const end = ok => {
      m.w8(u32(E - 4), 2);
      call(X - 4, ok ? 0x0099b6bb : 0x0099b707, () => S.destruct(R, fs));
      m.w32(type, VT_DATA_STREAM_CLIENT);
      m.w32(name, VT_DATA_STREAM_CLIENT);
      m.w32(u32(E - 4), 0xffffffff);
      call(X - 4, ok ? 0x0099b6da : 0x0099b726, () => F.folderFree(R, folder));
      unlink();
      return ok;
    };
    let ret = 0x0099b568;
    while (!(call(X - 4, ret, () => R.vcall(src, 4)) & 0xff)) {
      regs.edi = VT_DATA_STREAM_CLIENT;
      if ((call(X - 4, 0x0099b57c, () => R.vcall(src, 0x10)) & 0xffff) > 1) {
        m.w32(u32(X - 4), magic);
        if (!(call(X - 8, 0x0099b58e, () => S.readU32(R, src, magic)) & 0xff) || m.u32(magic) !== ENTRY_MAGIC) return end(0);
      }
      m.w32(u32(X - 4), kind);
      if (!(call(X - 8, 0x0099b5b0, () => S.readU8(R, src, kind)) & 0xff)) return end(0);
      const k = m.u8(kind);
      if (k === 0) {
        m.w32(u32(X - 4), src);
        if (!(call(X - 8, 0x0099b681, () => R.vcall(name, 8, src)) & 0xff)) return end(0);
        m.w32(u32(X - 4), 1); m.w32(u32(X - 8), name);
        if (!(call(X - 0xc, 0x0099b698, () => F.folderSub(R, folder, name, 1)) & 0xff)) return end(0);
      } else if (k === 1) {
        if (!(call(X - 4, 0x0099b673, () => F.folderUp(R, folder)) & 0xff)) return end(0);
      } else if (k === 2) {
        m.w32(u32(X - 4), src);
        if (!(call(X - 8, 0x0099b5e0, () => R.vcall(name, 8, src)) & 0xff)) return end(0);
        m.w32(u32(X - 4), src);
        if (!(call(X - 8, 0x0099b5f4, () => R.vcall(type, 8, src)) & 0xff)) return end(0);
        // pushed: mode 4, byte order 0, the type by value (the vftable and
        // the 5 units, 14 bytes), the name's and the folder's addresses
        m.w32(u32(X - 4), 4); m.w32(u32(X - 8), 0);
        m.w32(ft, VT_DATA_STREAM_CLIENT);
        m.w32(ft, VT_FILE_TYPE);
        m.w32(ft + 4, m.u32(type + 4));
        m.w32(ft + 8, m.u32(type + 8));
        m.w32(u32(X + 0x64), ft);
        m.w16(ft + 0xc, m.u16(type + 0xc));
        m.w32(u32(X - 0x1c), name); m.w32(u32(X - 0x20), folder);
        if (call(X - 0x24, 0x0099b643, () => S.openPlain(R, fs, folder, name, ft, 0, 4)) & 0xff) {
          m.w32(u32(X - 4), fs); m.w32(u32(X - 8), src);
          if (!(call(X - 0xc, 0x0099b654, () => copyRun(R, b, src, fs)) & 0xff)) return end(0);
          call(X - 4, 0x0099b665, () => S.close(R, fs));
        }
      } else return end(0);
      ret = 0x0099b6a3;
    }
    return end(1);
  }

  // 0099b730: unpack the .cm4 file (in folder `from`, FILE_NAME and
  // FILE_TYPE by value) into folder `to`; frees the buffer afterwards.
  // Frame: SEH (handler 00a8c3c1), 0x440 bytes of locals, ebx, esi
  // saved (esi = this): the file stream at E-0x448; 009750a0 entered at
  // E-0x47c with mode 3, version 0, 0 and the type by value (E-0x470)
  // pushed; the folder copy by value at E-0x460 for 0099b4f0 (entered at
  // E-0x468).
  function unpack(R, b, to, from, name, type) {
    const m = R.m, E = u32(R.sp);
    const unlink = seh(R, E, 0x00a8c3c1);
    save(R, E - 0x450, 'ebx'); save(R, E - 0x454, 'esi');
    const fs = u32(E - 0x448), ft = u32(E - 0x470), folder = u32(E - 0x460);
    const regs = { esi: u32(b) };
    const call = (sp, ret, f) => callAt(R, sp, ret, () => withRegs(R, regs, f));
    m.w32(u32(E - 4), 1);
    call(E - 0x458, 0x0099b763, () => S.construct(R, fs));
    m.w8(u32(E - 4), 2);
    call(E - 0x458, 0x0099b772, () => buffer(R, b));
    m.w32(u32(E - 0x458), 0); m.w32(u32(E - 0x45c), 0); m.w32(u32(E - 0x460), 3);
    m.w32(ft, VT_DATA_STREAM_CLIENT);
    m.w32(ft, VT_FILE_TYPE);
    m.w32(ft + 4, m.u32(type + 4));
    m.w32(ft + 8, m.u32(type + 8));
    m.w32(u32(E - 0x44c), ft);
    m.w16(ft + 0xc, m.u16(type + 0xc));
    m.w32(u32(E - 0x474), name); m.w32(u32(E - 0x478), from);
    if (!(call(E - 0x47c, 0x0099b7c8, () => S.open(R, fs, from, name, ft, 3, 0, 0)) & 0xff)) {
      m.w32(fs, S.VT_FILE_STREAM);
      m.w8(u32(E - 4), 3);
      call(E - 0x458, 0x0099b7e5, () => S.close(R, fs));
      unlink();
      return 0;
    }
    m.w32(u32(E - 0x44c), folder);
    m.w32(u32(E - 0x464), to);
    call(E - 0x468, 0x0099b7ff, () => F.folderCopy(R, folder, to));
    m.w32(u32(E - 0x464), fs);
    const r = call(E - 0x468, 0x0099b80b, () => entries(R, b, fs, folder)) & 0xff;
    regs.ebx = (() => { const v = regOf(R, 'ebx'); return v === null ? null : u32((v & ~0xff) | r); })();
    call(E - 0x458, 0x0099b816, () => S.close(R, fs));
    if (m.u32(b)) {
      m.w32(u32(E - 0x458), m.u32(b));
      callAt(R, E - 0x45c, 0x0099b823, () => R.free(m.u32(b)));
      m.w32(b, 0);
    }
    m.w32(fs, S.VT_FILE_STREAM);
    m.w8(u32(E - 4), 4);
    call(E - 0x458, 0x0099b845, () => S.close(R, fs));
    unlink();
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
