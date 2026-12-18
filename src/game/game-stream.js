// W1-D: the game's file streams (FILE_STREAM over DATA_STREAM), ported
// from cm0304.exe 4.1.5 and compared with it call by call
// (tools/game-oracle/w1d_trace.py, src/test/game-w1d.test.js).
//
// DATA_STREAM is the abstract stream: typed reads and writes go through
// its vftable (+0x14 raw read, +0x18 read, +0x1c raw write, +0x20 write,
// +4 end of stream, +0x10 version). FILE_STREAM is the buffered file
// behind it (layout from the code):
//   +0      vftable
//   +4      byte order: 1 = as stored, anything else = swap
//   +8      u8, set by the constructor
//   +0xc    FILE*
//   +0x10   u8, +0x11 u8: a pending bit-packed byte and its state (write side)
//   +0x12   buffer, 0x400 bytes
//   +0x414  position in the buffer, +0x418 bytes in the buffer
//   +0x41c  -1 after a reset
//   +0x420  header: byte-order byte, +0x422 four-unit signature, +0x42a
//           u16 version, +0x42c u8
//   +0x42e  u16, 0xc after a reset
//   +0x430  u8, +0x434 open mode (3 read, 4 write, 5 read/write), +0x438 u8
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const { Unported } = node ? require('./game-rt.js') : root.CMGameRt;

  const VT_FILE_STREAM = 0x00ab5384, VT_DATA_STREAM = 0x00ab535c;
  // fopen modes (C strings in .rdata) of the two open functions, by mode
  const MODE_OPEN_FILE = [0x00aced98, 0x00bf8dfc, 0x00c42b9c, 0x00c4550c, 0x00c45508, 0x00c45504];
  const MODE_OPEN_DATA = [0x00c4550c, 0x00c45508, 0x00c45510, 0x00c4550c, 0x00c45508, 0x00c45504];
  const MODE_CREATE = 0x00c45500;          // "w+b", when a shared-mode open finds no file
  const MODE_REOPEN = 0x00c4550c;          // "rb"
  const BUF = 0x12, POS = 0x414, LEN = 0x418, MODE = 0x434;

  const u32 = v => v >>> 0;
  const i32 = v => v | 0;

  // 00974e40: clear a stream (no file, empty buffer)
  function reset(R, s) {
    const m = R.m;
    m.w32(s + 0xc, 0); m.w8(s + 0x42c, 0); m.w32(s + MODE, 0);
    m.w8(s + 0x10, 0); m.w8(s + 0x11, 0); m.w8(s + 0x420, 0);
    m.w32(s + POS, 0); m.w32(s + LEN, 0);
    for (let i = 0; i < 0x400; i += 4) m.w32(s + BUF + i, 0);
    m.w32(s + 0x41c, 0xffffffff);
    m.w16(s + 0x42e, 0xc);
  }

  // 00401110: FILE_STREAM constructor
  function construct(R, s) {
    const m = R.m;
    m.w8(s + 8, 1);
    m.w32(s, VT_FILE_STREAM);
    m.w8(s + 0x438, 0);
    m.w16(s + 0x42a, 0);
    reset(R, s);
    return s;
  }

  // 00401170: FILE_STREAM destructor
  function destruct(R, s) {
    R.m.w32(s, VT_FILE_STREAM);
    close(R, s);
    R.m.w32(s, VT_DATA_STREAM);
  }

  // 004011c0: version (vf4)
  function version(R, s) { return R.m.u16(s + 0x42a); }

  // 00975020: flush the buffer: write it out (mode 4) or seek the file back
  // over what was read ahead (mode 3)
  function flush(R, s) {
    const m = R.m;
    const mode = m.u32(s + MODE);
    if (mode === 4 && m.u32(s + LEN) !== 0) {
      R.fwrite(s + BUF, 1, m.u32(s + LEN), m.u32(s + 0xc));
      m.w32(s + POS, 0); m.w32(s + LEN, 0);
      return;
    }
    if (mode === 3) {
      const len = m.i32(s + LEN), pos = m.i32(s + POS);
      if (i32(len - pos) > 0) R.fseek(m.u32(s + 0xc), i32(pos - len), 1);
    }
    m.w32(s + POS, 0); m.w32(s + LEN, 0);
  }

  // 00975390: close (write out a pending packed byte, flush, fclose, clear)
  function close(R, s) {
    const m = R.m;
    if (m.u32(s + MODE) === 4) {
      let b = m.u8(s + 0x11);
      if (b !== 0) {
        if (b > 1 || (m.u8(s + 0x10) & 0xc0) === 0xc0) {
          b |= 0xc0;
          m.w8(s + 0x11, b);
          writeU8(R, s, b);
        }
        writeU8(R, s, m.u8(s + 0x10));
      }
    }
    m.w8(s + 0x11, 0);
    flush(R, s);
    const f = m.u32(s + 0xc);
    if (f) R.fclose(f);
    m.w32(s + 0xc, 0); m.w8(s + 0x42c, 0); m.w32(s + MODE, 0);
    m.w8(s + 0x10, 0); m.w8(s + 0x11, 0); m.w8(s + 0x420, 0);
    m.w32(s + POS, 0); m.w32(s + LEN, 0);
    for (let i = 0; i < 0x400; i += 4) m.w32(s + BUF + i, 0);
    m.w32(s + 0x41c, 0xffffffff);
    m.w16(s + 0x42e, 0xc);
  }

  // 00974730: end of stream (vf1): no file, or the buffer is used up and
  // the file's end-of-file flag is set
  function eof(R, s) {
    const m = R.m;
    const f = m.u32(s + 0xc);
    if (f === 0) return 1;
    if (m.i32(s + POS) < m.i32(s + LEN)) return 0;
    return m.u8(f + 0xc) & 0x10 ? 1 : 0;           // a byte test (00974745)
  }

  // -- leaf frames (W1-DS) -------------------------------------------------------
  // The original's reads and writes leave their pushes in the dead stack
  // (arguments, counts, return addresses, the caller's saved registers),
  // and later code reads stack bytes it never wrote (00806a10's byte at
  // entry -0x17, 007e5200's by-value record): docs/game-heap.md 37. The
  // ports here write those frames where the original has them, taking R.sp
  // at a port's entry as the original's entry esp (the return-address
  // slot). Only bytes below the entry esp are written, unless the caller
  // pushed the arguments where the original has them (`at` / `vat` of the
  // J legs, and the ports here): then the callee's own writes to its
  // argument slots are done there too.
  //
  // R.regs is the register shadow: the values the original holds in the
  // callee-saved registers (ebx, ebp, esi, edi) at a call, where the
  // calling port knows them (unknown: absent or null, and the slot where
  // the original saves that register is not written).
  function reg(R, r) {
    const v = R.regs ? R.regs[r] : undefined;
    return v === undefined || v === null ? null : u32(v);
  }
  function withRegs(R, v, f) {
    const old = R.regs;
    R.regs = Object.assign({}, old, v);
    try { return f(); } finally { R.regs = old; }
  }
  // a saved register's slot (nothing when its value is unknown)
  function save(R, a, r) { const v = reg(R, r); if (v !== null) R.m.w32(u32(a), v); }
  // a call made with esp at sp (the callee's entry esp), the return
  // address written there
  function callAt(R, sp, ret, f) {
    const s = R.sp;
    sp = u32(sp);
    R.m.w32(sp, ret);
    R.sp = sp;
    try { return f(); } finally { R.sp = s; }
  }
  // The entry esp to model a frame from: E itself when the caller pushed
  // these stack arguments where the original has them (E + 4, E + 8, ...);
  // else a frame of its own just below E, with the arguments written there
  // (so a callee that uses an argument's slot as its own word has one).
  // The port then runs with R.sp at the returned esp (restore R.sp after).
  function entry(R, E, ...args) {
    let ok = true;
    for (let i = 0; i < args.length && ok; i++) ok = R.m.u32(u32(E + 4 + 4 * i)) === u32(args[i]);
    if (ok) return u32(E);
    const F = u32(E - 4 * args.length - 4);
    for (let i = 0; i < args.length; i++) R.m.w32(u32(F + 4 + 4 * i), args[i]);
    return F;
  }

  // 009741a0: read a byte: pushes 1 and p, calls vf +0x18 (the caller's
  // esi passes through)
  function readU8(R, s, p) {
    const m = R.m, X = R.sp;
    m.w32(u32(X - 4), 1); m.w32(u32(X - 8), p);
    return callAt(R, X - 0xc, 0x009741ac, () => R.vcall(s, 0x18, p, 1));
  }
  // 009741b0 / 009741e0 / 00974210: save esi, edi; push n and p; vf +0x18
  // with esi = the stream and edi = p
  function readWrapped(R, s, p, n, ret) {
    const m = R.m, X = R.sp;
    save(R, X - 4, 'esi'); save(R, X - 8, 'edi');
    m.w32(u32(X - 0xc), n); m.w32(u32(X - 0x10), p);
    return callAt(R, X - 0x14, ret, () => withRegs(R, { esi: s, edi: p }, () => R.vcall(s, 0x18, p, n)));
  }
  // 00974210: read a u32, swapped unless the stream is in stored order.
  // (The swap also stores the unswapped value in the p argument's slot,
  // X + 4; not written here: above the entry esp. No load seen so far
  // reads a swapped stream.)
  function readU32(R, s, p) {
    const m = R.m;
    const r = readWrapped(R, s, p, 4, 0x00974220);
    if (m.u32(s + 4) !== 1) {
      const v = m.u32(p);
      m.w32(p, u32(((v & 0xff) << 24) | ((v & 0xff00) << 8) | ((v >>> 8) & 0xff00) | (v >>> 24)));
    }
    return r;
  }
  // 009745f0: read n UTF-16 units, each swapped unless in stored order:
  // saves ebx, esi, edi; pushes 2n and p; vf +0x18 with ebx = n, esi = p,
  // edi = the stream
  function readUnits(R, s, p, n) {
    const m = R.m, X = R.sp;
    n = i32(n);
    save(R, X - 4, 'ebx'); save(R, X - 8, 'esi'); save(R, X - 0xc, 'edi');
    m.w32(u32(X - 0x10), i32(n * 2)); m.w32(u32(X - 0x14), p);
    const r = callAt(R, X - 0x18, 0x00974609,
      () => withRegs(R, { ebx: n, esi: p, edi: s }, () => R.vcall(s, 0x18, p, i32(n * 2))));
    if (m.u32(s + 4) !== 1) {
      for (let i = 0; i < n; i++) {
        const a = u32(p + 2 * i);
        const v = m.u16(a);
        m.w16(a, ((v & 0xff) << 8) | (v >>> 8));
      }
    }
    return r;
  }
  // 009741b0 / 009741e0: read a u16 (two copies of the same code, one
  // swapping with a byte move, the other with a word move), swapped unless
  // the stream is in stored order
  function readU16(R, s, p, ret = 0x009741c0) {
    const m = R.m;
    const r = readWrapped(R, s, p, 2, ret);
    if (m.u32(s + 4) !== 1) {
      const v = m.u16(p);
      m.w16(p, ((v & 0xff) << 8) | (v >>> 8));
    }
    return r;
  }
  // 00974400 / 00974410 / 00974440: write a byte / u16 unit / u32 from the
  // argument's own slot (X + 4; swapped there first unless in stored
  // order): pushes n and the slot's address, calls vf +0x20
  function writeFrom(R, s, v, val, n, ret) {
    const m = R.m, sp = R.sp;
    const X = entry(R, sp, v);
    R.sp = X;
    try {
      const p = u32(X + 4);
      m.w32(p, val);
      m.w32(u32(X - 4), n); m.w32(u32(X - 8), p);
      return callAt(R, X - 0xc, ret, () => R.vcall(s, 0x20, p, n));
    } finally { R.sp = sp; }
  }
  function writeU32(R, s, v) {
    v = u32(v);
    let x = v;
    if (R.m.u32(s + 4) !== 1) x = u32(((v & 0xff) << 24) | ((v & 0xff00) << 8) | ((v >>> 8) & 0xff00) | (v >>> 24));
    return writeFrom(R, s, v, x, 4, 0x00974480);
  }
  // (the swap stores edx, whose high half the original does not set: 0 here)
  function writeU16(R, s, v) {
    v = u32(v);
    let x = v;
    if (R.m.u32(s + 4) !== 1) x = ((v & 0xff) << 8) | ((v >>> 8) & 0xff);
    return writeFrom(R, s, v, x, 2, 0x00974430);
  }
  function writeU8(R, s, b) { return writeFrom(R, s, u32(b), u32(b), 1, 0x0097440c); }

  // 009746d0 (vf6) / 00974700 (vf8): read / write exactly n bytes through
  // the raw method (+0x14 / +0x1c); its count goes to the n argument's
  // slot. Frame: esi saved; pushes the n slot's address, n, p; the raw
  // method runs with esi = n.
  function exact(R, s, slot, p, n, ret) {
    const m = R.m, sp = R.sp;
    const Y = entry(R, sp, p, n);
    R.sp = Y;
    try {
      save(R, Y - 4, 'esi');
      const got = u32(Y + 8);
      m.w32(got, n);
      m.w32(u32(Y - 8), got); m.w32(u32(Y - 0xc), n); m.w32(u32(Y - 0x10), p);
      const r = callAt(R, Y - 0x14, ret, () => withRegs(R, { esi: n }, () => R.vcall(s, slot, p, n, got)));
      const k = m.u32(got);
      if ((r & 0xff) === 0) return r;
      return k === u32(n) ? 1 : 0;
    } finally { R.sp = sp; }
  }
  function read(R, s, p, n) { return exact(R, s, 0x14, p, n, 0x009746e5); }
  function write(R, s, p, n) { return exact(R, s, 0x1c, p, n, 0x00974715); }

  // 00974a30: raw read (vf5) of n bytes into p; *got = bytes read
  function rawRead(R, s, p, n, got) {
    const m = R.m;
    const mode = m.u32(s + MODE);
    if (mode !== 3 && mode !== 5) return mode & ~0xff;
    n = i32(n);
    if (n === 0) return 1;
    const file = () => m.u32(s + 0xc);
    if ((mode === 3 || mode === 4) && n <= 0x400) {
      let rest = n;
      m.w32(got, 0);
      if (n <= 0) return 1;
      for (;;) {
        if (m.i32(s + POS) >= m.i32(s + LEN)) {
          const k = R.fread(s + BUF, 1, 0x400, file());
          m.w32(s + LEN, k);
          m.w32(s + POS, 0);
          if (k === 0) {
            if ((m.u8(file() + 0xc) & 0x10) && m.i32(got) > 0) return 1;
            return 0;
          }
        }
        const pos = m.i32(s + POS);
        let k = i32(m.i32(s + LEN) - pos);
        if (k >= rest) k = rest;
        m.copy(p, u32(s + BUF + pos), k);
        m.w32(s + POS, i32(pos + k));
        const total = i32(m.i32(got) + k);
        m.w32(got, total);
        p = u32(p + k);
        rest = i32(rest - k);
        if (total >= n) return 1;
      }
    }
    const pos = m.i32(s + POS), len = m.i32(s + LEN);
    if (pos < len) {
      const k = i32(len - pos);
      m.copy(p, u32(s + BUF + pos), k);
      p = u32(p + k);
      n = i32(n - k);
      m.w32(s + LEN, 0); m.w32(s + POS, 0);
      m.w32(got, k);
    } else m.w32(got, 0);
    const r = R.fread(p, 1, u32(n), file());
    const total = i32(m.i32(got) + r);
    m.w32(got, total);
    return total > 0 ? 1 : 0;
  }

  // 00974bf0: raw write (vf7) of n bytes from p; *got = bytes written
  function rawWrite(R, s, p, n, got) {
    const m = R.m;
    const mode = m.u32(s + MODE);
    if (mode !== 4 && mode !== 5) return mode & ~0xff;
    n = i32(n);
    const file = () => m.u32(s + 0xc);
    if ((mode === 3 || mode === 4) && n <= 0x400) {
      let put = 0;
      const len0 = m.i32(s + LEN);
      if (len0 < 0x400) {
        put = 0x400 - len0;
        if (put >= n) put = n;
        const pos = m.i32(s + POS);
        m.copy(u32(s + BUF + pos), p, put);
        m.w32(s + POS, i32(pos + put));
        m.w32(s + LEN, i32(pos + put));
        m.w32(got, put);
      }
      if (m.i32(s + LEN) >= 0x400) {
        const k = R.fwrite(s + BUF, 1, 0x400, file());
        m.w32(s + POS, 0); m.w32(s + LEN, 0);
        if (k !== 0x400) return 0;
      }
      if (put < n) {
        const sp = R.sp;
        const slot = R.alloca(4);
        R.m.w32(slot, n);
        const r = R.vcall(s, 0x1c, u32(p + put), i32(n - put), slot);
        if (r & 0xff) m.w32(got, u32(m.u32(got) + m.u32(slot)));
        R.sp = sp;
        return r;
      }
      return 1;
    }
    const len = m.u32(s + LEN);
    if (len !== 0) {
      const k = R.fwrite(s + BUF, 1, len, file());
      if (k !== len) return 0;
      m.w32(s + POS, 0); m.w32(s + LEN, 0);
    }
    const k = R.fwrite(p, 1, u32(n), file());
    m.w32(got, k);
    return k === u32(n) ? 1 : 0;
  }

  // 00974e90: read the header (byte order, signature, version, one byte)
  // 00974f90: write the header (byte order 0 = as stored, signature,
  // version, a flag byte); the order field then reads as 'not swapped'
  function writeHeader(R, s) {
    const m = R.m;
    m.w8(s + 0x420, 0);
    if (R.fwrite(s + 0x420, 1, 1, m.u32(s + 0xc)) === 0) return 0;
    if (R.fwrite(s + 0x422, 8, 1, m.u32(s + 0xc)) === 0) return 0;
    if (R.fwrite(s + 0x42a, 2, 1, m.u32(s + 0xc)) === 0) return 0;
    if (R.fwrite(s + 0x42c, 1, 1, m.u32(s + 0xc)) === 0) return 0;
    m.w32(s + 4, m.u8(s + 0x420) !== 1 ? 1 : 0);
    return 1;
  }
  function readHeader(R, s) {
    const m = R.m;
    const f = m.u32(s + 0xc);
    R.fseek(f, 0, 0);
    if (R.fread(s + 0x420, 1, 1, m.u32(s + 0xc)) === 0) return 0;
    m.w32(s + 4, m.u8(s + 0x420) !== 1 ? 1 : 0);
    if (R.fread(s + 0x422, 8, 1, m.u32(s + 0xc)) === 0) return 0;
    if (R.fread(s + 0x42a, 2, 1, m.u32(s + 0xc)) === 0) return 0;
    if (R.fread(s + 0x42c, 1, 1, m.u32(s + 0xc)) === 0) return 0;
    if (m.u32(s + 4) !== 1) {
      for (let a = s + 0x422; a < s + 0x42c; a += 2) {
        const v = m.u16(a);
        m.w16(a, ((v & 0xff) << 8) | (v >>> 8));
      }
    }
    return 1;
  }

  // The open functions' file: 009891b0 (game-files.js) with the mode's
  // string, then once with "w+b" for the shared modes.
  // Frame (W1-DS2): 009748e0 and 009750a0 open alike: an SEH frame (state
  // E-4 = 0, handler 00a87ff8 at E-8, the previous fs:[0] at E-0xc when the
  // TEB is mapped; not linked: nothing below reads it), ebx, ebp, esi, edi
  // saved (register shadow), then 009891b0 entered at E-0x30 with its
  // pushes (folder, name, the by-value file type's address, the mode
  // string) and ebp = folder, edi = name, esi = the stream, bl = 1 for the
  // shared modes. The path object of 009891b0 sits 0x810 below that: a
  // file opened under 0099b730 leaves its path there for later frames.
  const TEB = 0x0efe0000;
  function openFrame(R, E) {
    const m = R.m;
    m.w32(u32(E - 4), 0); m.w32(u32(E - 8), 0x00a87ff8);
    if (m.segments.some(g => g.base === TEB)) m.w32(u32(E - 0xc), m.u32(TEB));
    save(R, E - 0x10, 'ebx'); save(R, E - 0x14, 'ebp'); save(R, E - 0x18, 'esi'); save(R, E - 0x1c, 'edi');
  }
  function fopenAt(R, E, sp, ret, folder, name, ftype, mstr, s, shared) {
    const m = R.m;
    m.w32(u32(sp + 4), folder); m.w32(u32(sp + 8), name); m.w32(u32(sp + 0xc), ftype); m.w32(u32(sp + 0x10), mstr);
    const b = reg(R, 'ebx');
    const regs = { ebp: u32(folder), edi: u32(name), esi: u32(s), ebx: b === null ? null : u32((b & ~0xff) | (shared ? 1 : 0)) };
    return callAt(R, sp, ret, () => withRegs(R, regs, () => R.call(0x009891b0, 0, folder, name, ftype, mstr)));
  }
  function openFile(R, folder, name, ftype, modes, mode, s, rets) {
    const E = u32(R.sp);
    const shared = mode === 2 || mode === 5;
    openFrame(R, E);
    let f = fopenAt(R, E, E - 0x30, rets[0], folder, name, ftype, modes[mode], s, shared);
    R.m.w32(s + 0xc, f);
    if (f) return [f, false];
    if (!shared) return [0, false];
    f = fopenAt(R, E, E - 0x30, rets[1], folder, name, ftype, MODE_CREATE, s, shared);
    R.m.w32(s + 0xc, f);
    return [f, true];
  }

  // 009748e0: open a file stream without a header: folder, name, the file
  // type by value (ftype: address of the copy), byte order, mode 0-5
  function openPlain(R, s, folder, name, ftype, order, mode) {
    const m = R.m;
    mode = u32(mode);
    if (mode > 5) return 0;
    m.w8(s + 0x42c, 0);
    const [f] = openFile(R, folder, name, ftype, MODE_OPEN_FILE, mode, s, [0x0097495f, 0x0097497e]);
    if (!f) return 0;
    order &= 0xff;
    m.w32(s + MODE, mode);
    m.w8(s + 0x430, 1);
    m.w8(s + 0x420, order);
    m.w32(s + 4, order !== 1 ? 1 : 0);
    if (order !== 0 && mode === 5) {
      R.fclose(m.u32(s + 0xc));
      m.w32(s + 0xc, 0);
      return 0;
    }
    m.w32(s + POS, 0); m.w32(s + LEN, 0);
    return 1;
  }

  // 009750a0: open a file stream with a header: folder, name, file type by
  // value, mode 0-5, wanted version (0: any), a number whose last decimal
  // digit goes to +0x42c
  function open(R, s, folder, name, ftype, mode, ver, extra) {
    const m = R.m;
    mode = u32(mode);
    if (mode > 5) return 0;
    let [f, created] = openFile(R, folder, name, ftype, MODE_OPEN_DATA, mode, s, [0x0097510a, 0x00975129]);
    if (!f) return 0;
    ver &= 0xffff;
    const ext = (extra << 16) >> 16;
    m.w32(s + MODE, mode);
    m.w8(s + 0x430, 0);
    m.w16(s + 0x42a, ver);
    m.w8(s + 0x42c, (ext % 10) & 0xff);
    const sig = u32(ftype + 4);
    R.wcsncpy(s + 0x422, sig, 4);
    const fail = () => { R.fclose(m.u32(s + 0xc)); m.w32(s + 0xc, 0); return 0; };
    const md = m.u32(s + MODE);
    if (md === 4 || created) {
      if (!(writeHeader(R, s) & 0xff)) return fail();
    } else if (md === 3) {
      if (!(readHeader(R, s) & 0xff)) return fail();
      if (ver !== 0 && m.u16(s + 0x42a) !== ver) return fail();
    } else if (md === 5) {
      if (!(readHeader(R, s) & 0xff)) return fail();
      R.fseek(m.u32(s + 0xc), 0, 2);
    }
    if (R.wcsncmp(s + 0x422, sig, 4) !== 0) return fail();
    const mode2 = m.u32(s + MODE);
    if (mode2 !== 0) {
      if (mode2 === 1) R.fputwc(0xfeff, m.u32(s + 0xc));
      m.w32(s + POS, 0); m.w32(s + LEN, 0);
      return 1;
    }
    const c = R.fgetwc(m.u32(s + 0xc)) & 0xffff;
    if (c === 0xfeff) m.w32(s + 4, 1);
    else if (c === 0xfffe) m.w32(s + 4, 0);
    else {
      // the fclose's argument stays pushed (E-0x20): 009891b0 at E-0x34
      const E = u32(R.sp);
      m.w32(u32(E - 0x20), m.u32(s + 0xc)); m.w32(u32(E - 0x24), 0x009752e8);
      R.fclose(m.u32(s + 0xc));
      m.w32(s + 0xc, fopenAt(R, E, E - 0x34, 0x00975301, folder, name, ftype, MODE_REOPEN, s, false));
      m.w32(s + 4, 0xffffffff);
    }
    m.w32(s + POS, 0); m.w32(s + LEN, 0);
    return 1;
  }

  // ports by address: (R, ecx, ...stack arguments)
  const PORTS = {
    0x00974f90: (R, s) => writeHeader(R, s),
    0x00974e40: (R, s) => reset(R, s),
    0x00401110: (R, s) => construct(R, s),
    0x00401170: (R, s) => destruct(R, s),
    0x004011c0: (R, s) => version(R, s),
    0x00975020: (R, s) => flush(R, s),
    0x00975390: (R, s) => close(R, s),
    0x00974730: (R, s) => eof(R, s),
    0x009741a0: (R, s, p) => readU8(R, s, p),
    0x00974210: (R, s, p) => readU32(R, s, p),
    0x009741b0: (R, s, p) => readU16(R, s, p),
    0x009741e0: (R, s, p) => readU16(R, s, p, 0x009741f0),
    0x00974440: (R, s, v) => writeU32(R, s, v),
    0x00974410: (R, s, v) => writeU16(R, s, v),
    0x009745f0: (R, s, p, n) => readUnits(R, s, p, n),
    0x00974400: (R, s, b) => writeU8(R, s, b),
    0x009746d0: (R, s, p, n) => read(R, s, p, n),
    0x00974700: (R, s, p, n) => write(R, s, p, n),
    0x00974a30: (R, s, p, n, got) => rawRead(R, s, p, n, got),
    0x00974bf0: (R, s, p, n, got) => rawWrite(R, s, p, n, got),
    0x00974e90: (R, s) => readHeader(R, s),
    0x009748e0: (R, s, folder, name, ftype, order, mode) => openPlain(R, s, folder, name, ftype, order, mode),
    0x009750a0: (R, s, folder, name, ftype, mode, ver, extra) => open(R, s, folder, name, ftype, mode, ver, extra),
  };

  const api = { PORTS, reset, construct, destruct, version, flush, close, eof, readU8, readU16, readU32, readUnits, writeU8, writeU16, writeU32,
    read, write, rawRead, rawWrite, readHeader, reg, withRegs, callAt, entry, writeHeader, openPlain, open, VT_FILE_STREAM, VT_DATA_STREAM, Unported };
  if (node && module.exports) module.exports = api;
  else root.CMGameStream = api;
})(this);
